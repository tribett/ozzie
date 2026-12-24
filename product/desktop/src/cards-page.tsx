// "Read visitor cards": a temporary review on this Mac, kept in memory until the leader discards it (owner decision
// 2026-11-16, audit item 20). Card photos, recognized text and typed fields live only in the CardReview lifecycle and in
// memory (the lines this Mac read sit beside it in a ref that is emptied whenever the review closes) for as long as Ozzie
// is open: switching to another app, going to another page or closing the window keeps them. They end at "Discard these
// cards" (asked once), when Ozzie closes, when Ozzie switches church or system, a key is replaced or a system disconnected
// (`KeptCards`); KEPT_ENDS says which of those ask first (review P, M1 and L4). After the window was off
// screen (closed or minimized, the screen locked, the Mac asleep) they wait behind "Show the cards", so they aren't on screen for
// whoever comes back to the Mac. Nothing is saved (no storage, files, recordings or logs), nothing goes to an AI model,
// and nothing is added to Planning Center; photos are revoked object URLs. App.tsx keeps this page mounted once opened,
// hidden when another page is shown, and hears only how many cards are open. On Android the same page runs in a phone's
// words (docs/planning/mobile-cards.md, slice 4): the photos come from Ozzie's own camera screen or Android's photo
// picker, and the checked list is copied through `copy_card_list`, marked sensitive. On an iPhone too (slice 5): the
// photos come from Apple's document camera or photo picker, and `copy_card_list` keeps the list on this phone's clipboard
// for ten minutes; the few sentences that differ there are the `_IPHONE` ones.
//
// One thing leaves this Mac, by the owner's decision of 2026-11-23: while the cards are being checked (open, on screen
// and on this page), the name on each card is looked up in the church's own Planning Center People, each distinct name
// once unless that lookup was stopped or couldn't finish, or the person asks again (card-lookup.ts; native card_lookup.rs
// reads only each match's id and name). Only a name goes, only to Planning
// Center, never to an AI; what came back lives beside the cards and ends with them. A name match is never taken to be
// the same person.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useSystemWords } from "./church-system.js";
import {
  availabilityLine, CARD_NAMES_NEW, CARD_NAMES_NEW_PHONE, cardNames, LOOK_AGAIN, lookFirstLine, lookupAvailability, lookupWords, NameLookups, UNCLEAR_NOT_LOOKED_UP,
  type CardNames, type LookupAvailability, type NameLookup, type PeopleAccessKnown,
} from "./card-lookup.js";
import { allowPeople, PeopleQuestion, type PeopleAccess } from "./people-question.js";
import { onAndroid, onPhone } from "./phone.js";
import { onDevice, onThisDevice, onThisPhone, ThisDevice } from "./phone-words.js";
import { flushSync } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { fields, type CardView, type FieldName, type Reading } from "../../../core/src/card-review/lifecycle.js";
import { followUpFor, possibleMatches, readLines, reviewedList, sameNameCards, suggestFields, type ReadLine, type ReviewedCard } from "../../../core/src/card-fields.js";
import { CardReviewController } from "../../src/card-review/controller.js";
import { browserImages } from "../../src/card-review/browser.js";
import { Icon } from "./icons.js";
import { useAnnounce } from "./announce.js";

/** `unclearLines`: the lines of `text` (from 0) the reader couldn't read clearly. */
export type CardTextResult = { status: "read"; text: string; unclearLines: number[] } | { status: "not-available" };
const lineNumbers = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every(n => Number.isSafeInteger(n) && n >= 0);
/**
 * A photo as base64 text, for Android: its web view can't hand Ozzie a raw body, and Tauri would carry the bytes as a
 * JSON array of numbers, parsed whole natively (one 7.5 MB photo raised Ozzie's memory by 440 MB on the emulator). The
 * text is a third longer than the photo; native code checks its length before decoding it (phone_cards.rs).
 */
export function photoText(image: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < image.length; at += 0x8000) binary += String.fromCharCode(...image.subarray(at, at + 0x8000));
  return btoa(binary);
}

/**
 * Native, on this Mac: the photo's bytes go to the local recognizer (Apple Vision in Ozzie's own
 * sandboxed reader) on a pipe and its text comes back. Never to an AI model.
 */
export const cardReader = {
  /** The page opened: get the reader ready (a minute or two the first time on a Mac). No card is involved. */
  prepare: () => invoke<"ready" | "not-available">("prepare_card_reader"),
  read: (image: Uint8Array, choice: number) => invoke<CardTextResult>("read_card_text",
    onAndroid() ? { image: photoText(image) } : image, { headers: { "x-card-choice": String(choice) } }),
  /** The review closed: stop any card still being read; its text is thrown away natively. */
  cancel: (choice: number) => invoke<void>("cancel_card_reading", { choice }),
};

/**
 * Phones only (docs/planning/mobile-cards.md, slices 4 and 5): the copied list goes to the phone's clipboard through
 * Ozzie's own command. On Android it is marked sensitive, so Android 13 and later show no names in their copy preview
 * (ClipDescription.EXTRA_IS_SENSITIVE; the plugin's CardsPlugin.kt); on an iPhone it stays on this phone and is removed
 * after ten minutes (the plugin's CardsPlugin.swift `CardCopy`). The Mac copies as it always has.
 */
export const cardList = { copy: (text: string) => invoke<void>("copy_card_list", { text }) };

export type ReadState = "waiting" | "reading" | "read" | "by-hand" | "failed";
/**
 * Where a field's words came from: "read" by this Mac from a labeled line ("read-more" when there
 * is more writing after a request), "chosen" by the person from the lines this Mac read, or "typed"
 * (typed or changed by hand). Field names only; never card content.
 */
export type FieldSource = "read" | "read-more" | "chosen" | "typed";
export type Sources = Readonly<Record<number, Readonly<Partial<Record<FieldName, FieldSource>>>>>;
/** "preparing": the first preparation on this Mac is taking a while. */
export type Recognizer = "unknown" | "preparing" | "available" | "not-available";
/** How long the preparation runs before the page says it's getting ready (it usually takes under a second). */
const SLOW_PREPARE_MS = 1500;
export interface CardsUi {
  reading: Readonly<Record<number, ReadState>>;
  source: Sources;
  recognizer: Recognizer;
  ended: "copied" | "discarded" | "closed" | null;
  copied: number;
  /** How many prepared follow-ups the copied list held (a count only). */
  followUps: number;
  copyProblem: boolean;
  /** Why the Mac refused the photos just chosen; cleared by the next choice. */
  refused: PickProblem | null;
}
export const emptyUi: CardsUi = { reading: {}, source: {}, recognizer: "unknown", ended: null, copied: 0, followUps: 0, copyProblem: false, refused: null };

const LABEL: Record<FieldName, string> = { name: "Name", phone: "Phone", email: "Email", request: "Request — their exact words" };
const SHORT: Record<FieldName, string> = { name: "Name", phone: "Phone", email: "Email", request: "Request" };
const LIMIT: Record<FieldName, number> = { name: 256, phone: 256, email: 256, request: 2000 };
/** The person's two choices per field: what the card says, and whether it's hard to read. */
export const readingFor = (text: string, hard: boolean): Reading => hard ? "unclear" : text ? "typed" : "blank";

/**
 * Native, on this Mac: Ozzie's own photo window, offering only PNG, JPEG and HEIC (the kinds the reader opens; HEIC is
 * how an iPhone saves photos). It takes only a review number, so the page can never name a file to read; the Mac checks
 * every chosen file (a plain file, a PNG, JPEG or HEIC by its bytes, within the limits) and replies with the photos only:
 * no names, no paths
 * (src-tauri/src/card_picker.rs).
 */
export const cardPhotos = {
  choose: (choice: number) => invoke<unknown>("choose_card_photos", { choice }),
};
// Across review remounts, with a fresh starting point if the app reloads the page.
let lastChoice = 0;
function nextChoice() {
  if (!lastChoice) lastChoice = crypto.getRandomValues(new Uint32Array(1))[0]!;
  lastChoice = lastChoice === 0xffffffff ? 1 : lastChoice + 1;
  return lastChoice;
}

/** Photos the review couldn't open, said the same wherever it happens. */
export const UNREADABLE = "Those photos couldn't be opened. Choose PNG, JPEG or HEIC (iPhone photos): up to 8 at a time, 8 MB each.";
/**
 * The same on a phone. There one photo that can't be opened (one saved only online, say) refuses the whole choice as
 * `unreadable` (the plugin's CardPhotosActivity, phone_cards.rs), so it says so gently, and that the photos are untouched.
 */
export const UNREADABLE_PHONE = "Ozzie couldn't open one of those photos, so none were added. Your photos haven't changed. Try again, or choose other photos.";
/** Why the Mac refused a choice. Closed codes only; never a file name. */
export type MacPickProblem = "not-a-photo" | "too-large" | "too-many-pixels" | "too-much-together" | "too-many" | "unreadable" | "unavailable";
/**
 * Why a phone refused one (phone_cards.rs, card_picker.rs `CardPickError`): the Mac's codes, the camera not allowed when
 * Android asked (`camera-off`), the camera not usable before any photo was taken (`no-camera`), and taking or choosing
 * photos already under way (`busy`).
 */
export type PickProblem = MacPickProblem | "camera-off" | "no-camera" | "busy";
export const PICK_PROBLEM: Record<MacPickProblem, string> = {
  "not-a-photo": "That isn't a photo Ozzie can read. Choose a PNG, JPEG or HEIC (iPhone photos) picture of each card.",
  "too-large": "That photo is over 8 MB. Choose photos of 8 MB or less: PNG, JPEG or HEIC (iPhone photos).",
  // Native refuses a picture over 40 million pixels of any kind (card_picker.rs; a 48-megapixel iPhone photo).
  "too-many-pixels": "That photo is larger than Ozzie can read (over 40 megapixels). On an iPhone, take a new photo of the card at the usual size, or take a screenshot of the photo.",
  "too-much-together": "Those photos are over 24 MB together. Choose fewer at a time.",
  "too-many": "That's more than 8 photos. Choose up to 8 at a time.",
  unreadable: UNREADABLE,
  unavailable: "The window for choosing photos couldn't open. Try again.",
};
/**
 * A phone's sentences: wording proposed by the session (docs/planning/mobile-cards.md, slice 4); the owner sees it
 * before any phone release. Android's own camera screen says why the camera is off for good and offers Photos itself
 * (CardPhotosActivity), so `camera-off` comes only from "Don't allow" just now. `no-camera` asks the person to turn the
 * camera on: Android's "Unblock device camera?" may still be on top while this shows.
 */
export const PICK_PROBLEM_PHONE: Record<PickProblem, string> = {
  "not-a-photo": "That isn't a photo Ozzie can read. Choose JPEG, PNG or HEIC photos of the cards, or take photos of them in Ozzie.",
  "too-large": "That photo is over 8 MB. Choose photos of 8 MB or less, or take photos of the cards in Ozzie.",
  "too-many-pixels": "That photo is larger than Ozzie can read (over 40 megapixels). Take a photo of the card in Ozzie, or choose a smaller photo.",
  "too-much-together": PICK_PROBLEM["too-much-together"],
  "too-many": PICK_PROBLEM["too-many"],
  unreadable: UNREADABLE_PHONE,
  unavailable: "Taking or choosing photos didn't work just now. Try again.",
  "camera-off": "The camera wasn't allowed, so no photos were taken. To use it, press Take or choose card photos, then Take photos of cards, and allow the camera when Android asks. Or choose the card photos from Photos.",
  "no-camera": "The camera couldn't be used. If camera access is turned off on this phone, turn it on and try again. Or choose the card photos from Photos.",
  busy: "Ozzie is still busy with the last photos. Try again in a moment.",
};
/**
 * The same on an iPhone (slice 5; wording proposed by the session, the owner sees it before any release there). Only
 * `camera-off` differs: an iPhone asks for the camera once, and after "Don't Allow" never asks again, so Ozzie's plugin
 * answers `camera-off` at once (plugins/cards/ios CardPhotos.swift) and the way back is the phone's Settings.
 * `no-camera` there is the camera restricted (Screen Time) or Apple's scanner failing.
 */
export const PICK_PROBLEM_IPHONE: Record<PickProblem, string> = {
  ...PICK_PROBLEM_PHONE,
  "camera-off": "The camera isn't allowed for Ozzie, so no photos were taken. To use it, turn on Camera for Ozzie in this phone's Settings, then press Take or choose card photos again. Or choose the card photos from Photos.",
};
/** The sentence for `problem` on this device. The Mac never gets a phone's own codes (`pickProblem`). */
export const pickWords = (problem: PickProblem, phone = onPhone(), android = onAndroid()): string =>
  phone ? onThisPhone((android ? PICK_PROBLEM_PHONE : PICK_PROBLEM_IPHONE)[problem]) : PICK_PROBLEM[problem as MacPickProblem] ?? UNREADABLE;
/** A closed code as this device knows it; anything else is `unreadable`, as on the Mac. */
export const pickProblem = (code: unknown, phone = onPhone()): PickProblem =>
  typeof code === "string" && Object.hasOwn(phone ? PICK_PROBLEM_PHONE : PICK_PROBLEM, code) ? code as PickProblem : "unreadable";

const MAX_PHOTOS = 8;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
/**
 * The photos in the Mac's reply, in the order chosen: per photo a kind byte (1 PNG, 2 JPEG, 3 HEIC), its length in 4 bytes and
 * its bytes. Files are named only "Card 1" and so on. Empty when nothing was chosen; null for a reply that isn't that.
 */
export function cardPhotoFiles(reply: unknown): File[] | null {
  const bytes = reply instanceof Uint8Array ? reply : reply instanceof ArrayBuffer ? new Uint8Array(reply) : null;
  if (!bytes) return null;
  const files: File[] = [];
  for (let at = 0; at < bytes.length;) {
    if (files.length === MAX_PHOTOS || at + 5 > bytes.length) return null;
    const kind = bytes[at]!;
    const length = new DataView(bytes.buffer, bytes.byteOffset + at + 1, 4).getUint32(0);
    at += 5;
    const ext = kind === 1 ? "png" : kind === 2 ? "jpg" : kind === 3 ? "heic" : null;
    if (ext === null || length < 1 || length > MAX_PHOTO_BYTES || at + length > bytes.length) return null;
    files.push(new File([bytes.slice(at, at + length)], `Card ${files.length + 1}.${ext}`,
      { type: kind === 1 ? "image/png" : kind === 2 ? "image/jpeg" : "image/heic" }));
    at += length;
  }
  return files;
}

/**
 * "Choose card photos": opens the Mac's photo window for a new review. The chosen photos go to `onFiles` once;
 * cancelling closes the review quietly; a refusal closes it and goes to `onRefused`. On a phone ("Take or choose card
 * photos", Ozzie's own screen for the camera and Photos) the same, with the phone's codes, and `busy` is said too: the
 * screen already open covers the page there, so a person who sees the page can't see it.
 */
export function pickCards(controller: CardReviewController, choose: () => Promise<unknown>,
  onFiles: (ticket: number, files: File[], implicit: boolean) => void, onRefused: (problem: PickProblem) => void, phone = onPhone()): number | null {
  const ticket = controller.choose(() => {});
  if (ticket === null) return null;
  choose().then(reply => {
    if (!controller.owns(ticket, "choosing")) return;
    // Android alone prefixes 0xff when the system closed the camera (phone_cards.rs).
    const bytes = reply instanceof ArrayBuffer ? new Uint8Array(reply) : reply;
    const implicit = onAndroid() && bytes instanceof Uint8Array && bytes[0] === 0xff;
    const files = cardPhotoFiles(implicit ? bytes.subarray(1) : bytes);
    if (files?.length) { onFiles(ticket, files, implicit); return; }
    controller.discard(ticket);
    if (files === null) onRefused("unreadable");
  }, (code: unknown) => {
    if (controller.discard(ticket) !== "discarded") return;
    // Another photo window is already open: that one carries on.
    if (code !== "busy" || phone) onRefused(pickProblem(code, phone));
  });
  return ticket;
}
/** A photo window briefly takes focus. Closing the review must drop its files even if focus never returns. */
export function waitForCardFocus(files: File[]) {
  let cancel = () => { files.length = 0; };
  const ready = new Promise<void>(resolve => {
    if (document.hasFocus()) { resolve(); return; }
    const done = () => { window.removeEventListener("focus", done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 1500);
    window.addEventListener("focus", done);
    cancel = () => { files.length = 0; done(); };
  });
  return { ready, cancel };
}

/**
 * A line beside the photo under What this Mac read: one line of the card, or (`readAs`) what this Mac read for a field
 * the person had already typed in, so Ozzie kept their words and offers this beside them to choose (its `line` is -1).
 */
export type ShownLine = ReadLine & { readonly readAs?: FieldName };

/**
 * Reads each card on this Mac, one at a time, and fills only what was read cleanly from a labeled
 * line or flags what wasn't. Every line it read goes to `onRead` for the person to place themselves.
 * A field the person has edited since the card appeared (`edited`: typed in, marked hard to read or
 * given a line) is never filled: it keeps their words, and what this Mac read for it is offered first
 * among the lines instead. Results for a review that has closed (or a card that was removed) are dropped.
 */
export async function readCardsLocally({ controller, ticket, files, read, live, edited, onState, onSuggested, onRead, onRecognizer }: {
  controller: CardReviewController; ticket: number; files: (File | null)[];
  read: (image: Uint8Array) => Promise<CardTextResult>; live: () => boolean;
  /** Whether the person has edited this card's field since the card appeared (checked when its reading comes back). */
  edited: (id: number, field: FieldName) => boolean;
  onState: (id: number, state: ReadState) => void; onSuggested: (id: number, fields: Partial<Record<FieldName, FieldSource>>) => void;
  onRead: (id: number, lines: ShownLine[]) => void; onRecognizer: (r: Recognizer) => void;
}): Promise<void> {
  for (let index = 0; index < files.length; index++) {
    const id = index + 1;
    const file = files[index] ?? null;
    files[index] = null;
    if (!live()) { files.fill(null); return; }
    if (!file || !controller.source(ticket, id)) continue;
    onState(id, "reading");
    let text: string | null = null;
    let unclearLines: number[] = [];
    let unavailable = false;
    try {
      const bytes = await file.arrayBuffer();
      if (!live()) { files.fill(null); return; }
      if (!controller.source(ticket, id)) continue;
      const result = await read(new Uint8Array(bytes));
      if (result.status === "not-available") unavailable = true;
      else if (typeof result.text === "string" && lineNumbers(result.unclearLines)) ({ text, unclearLines } = result);
    } catch { text = null; }
    if (!live()) { files.fill(null); return; }
    if (!controller.source(ticket, id)) continue;
    if (unavailable) {
      onRecognizer("not-available");
      for (let rest = id; rest <= files.length; rest++) if (controller.source(ticket, rest)) onState(rest, "by-hand");
      files.fill(null);
      return;
    }
    if (text === null) { onState(id, "failed"); continue; }
    onRecognizer("available");
    const suggestions = suggestFields(text, unclearLines);
    const lines = readLines(text, unclearLines);
    text = null;
    const filled: Partial<Record<FieldName, FieldSource>> = {};
    const kept: ShownLine[] = [];
    for (const field of fields) {
      const s = suggestions[field];
      if (!s.text && !s.unclear) continue;
      // The person's own words stay; what this Mac read for that field is there to choose instead.
      if (edited(id, field)) {
        if (s.text) kept.push({ line: -1, text: s.text, unclear: s.unclear, readAs: field });
        continue;
      }
      if (controller.edit(ticket, { card: id, field, text: s.text, state: s.unclear ? "unclear" : "typed" }) === "ok") filled[field] = s.more ? "read-more" : "read";
    }
    onRead(id, [...kept, ...lines]);
    onSuggested(id, filled);
    onState(id, "read");
  }
}

/**
 * The person puts a line this Mac read into a field: name, phone and email take the line, the request
 * gets it added on a new line. A line too long for the field is refused, never cut. Returns where the
 * field's words now come from, or null when nothing changed.
 */
export function placeLine(controller: CardReviewController, ticket: number, card: CardView, field: FieldName, line: ReadLine,
  source: FieldSource | undefined): FieldSource | null {
  const current = card.fields[field];
  const add = field === "request" && current.text !== "";
  const text = add ? `${current.text}\n${line.text}` : line.text;
  if ([...text].length > LIMIT[field]) return null;
  const unclear = line.unclear || (add && current.state === "unclear");
  if (controller.edit(ticket, { card: card.id, field, text, state: unclear ? "unclear" : "typed" }) !== "ok") return null;
  return add && source === "typed" ? "typed" : "chosen";
}

/** Escape returns an enlarged photo to its usual size. */
export const escapeCloses = (open: boolean, close: () => void) => (e: { key: string; stopPropagation(): void }) => {
  if (open && e.key === "Escape") { e.stopPropagation(); close(); }
};

/** The person confirms the whole card: fields nobody filled are blank on the card; unclear ones stay marked. */
export function checkCard(controller: CardReviewController, ticket: number, card: CardView) {
  for (const field of fields) {
    if (card.fields[field].state === "unreviewed") controller.edit(ticket, { card: card.id, field, text: "", state: "blank" });
  }
  const unclear = fields.some(field => card.fields[field].state === "unclear" || card.fields[field].state === "not-readable");
  return controller.review(ticket, { card: card.id, acknowledge: unclear });
}

/** A card as the copied list and its prepared follow-up see it; fields a person typed say so. */
const reviewed = (card: CardView, source: Sources = {}): ReviewedCard => ({
  label: card.label,
  fields: Object.fromEntries(fields.map(f => [f, {
    text: card.fields[f].text, state: card.fields[f].state, ...(source[card.id]?.[f] === "typed" ? { by: "person" as const } : {}),
  }])) as Record<FieldName, { text: string; state: Reading; by?: "person" }>,
});

/** The plain list, built from the review at the moment of copying. */
export function listFor(controller: CardReviewController, source: Sources = {}): { text: string; count: number; followUps: number } {
  let text = "", count = 0, followUps = 0;
  controller.render(view => {
    const cards = view.cards.map(card => reviewed(card, source));
    count = cards.length;
    followUps = cards.filter(card => followUpFor(card)).length;
    text = reviewedList(cards);
  });
  return { text, count, followUps };
}

async function writeClipboard(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  try {
    const area = document.createElement("textarea");
    area.value = text; area.readOnly = true; area.style.position = "fixed"; area.style.opacity = "0";
    document.body.append(area); area.select();
    const ok = document.execCommand("copy");
    area.value = ""; area.remove();
    return ok;
  } catch { return false; }
}

const joined = (items: string[]) => items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * What to look at first: names Planning Center People already has (`found`: what looking each card's name up found, when
 * it was looked up), otherwise possible matches with people already in the latest check, then repeated names and unclear
 * readings. A card is named once for its name: Planning Center's answer, when it has someone, in place of the check's.
 */
export function lookFirst(cards: readonly CardView[], people: Readonly<Record<string, string>>, source: Sources = {},
  found: (name: string) => NameLookup | null = () => null): { card: number; text: string }[] {
  const out: { card: number; text: string }[] = [];
  for (const card of cards) {
    const name = card.fields.name.text.trim();
    const lookup = name && card.fields.name.state === "typed" ? found(name) : null;
    const inPlanningCenter = lookup && lookFirstLine(card.label, name, lookup);
    if (inPlanningCenter) { out.push({ card: card.id, text: inPlanningCenter }); continue; }
    const matches = name ? possibleMatches(name, people).map(id => people[id]!) : [];
    if (matches.length) out.push({ card: card.id, text: `${card.label}: “${name}” has the same name as ${joined([...new Set(matches)])} in the latest check. Worth a look: only the name matches, which doesn't show it's the same person. Ozzie won't combine them. Check Planning Center before adding anyone.` });
  }
  for (const group of sameNameCards(cards.map(c => ({ id: c.id, name: c.fields.name.text })))) {
    out.push({ card: group[0]!, text: `Cards ${joined(group.map(String))} have the same name. They may be the same person.` });
  }
  for (const card of cards) {
    // A request with more writing after it on the card isn't hard to read: it may go on.
    const more = source[card.id]?.request === "read-more" && card.fields.request.state === "unclear";
    const hard = fields.filter(f => (card.fields[f].state === "unclear" || card.fields[f].state === "not-readable") && !(more && f === "request"));
    if (hard.length) out.push({ card: card.id, text: `${card.label}: the ${joined(hard.map(f => f === "request" ? "request" : f))} ${hard.length === 1 ? "is" : "are"} hard to read. Worth a look against the photo.` });
    if (more) out.push({ card: card.id, text: `${card.label}: there's more writing on the card after the request. Worth a look: check whether it belongs to it.` });
  }
  return out;
}

/**
 * Kept while Ozzie is open (audit item 20): the review is never interrupted by switching apps or pages, only discarded
 * by the leader or by the page going away (Ozzie quitting). The core lifecycle is told the window is always in front,
 * so its own foreground rule never closes it.
 */
export function bindKeep(controller: CardReviewController, win: Pick<Window, "addEventListener" | "removeEventListener">): () => void {
  const pagehide = () => { controller.discard(); };
  win.addEventListener("pagehide", pagehide);
  return () => { win.removeEventListener("pagehide", pagehide); controller.dispose(); };
}
export const keptImages = () => ({ ...browserImages(), foreground: () => true });

export const KEPT_TITLE = "Kept on this Mac until you discard them";
/** All the box says up front, beside its title (owner's polish pass, 2026-11-18); when the cards end is under KEPT_MORE. */
export const KEPT_PROMISE = "Nothing here is saved in Ozzie, sent to an AI model or added to Planning Center. Keep your original photos.";
/** On a phone: photos taken in Ozzie are kept nowhere (CardPhotosActivity), so the paper cards are what to keep. */
export const KEPT_PROMISE_PHONE = "Ozzie saves nothing here, sends none of it to an AI model and adds none of it to Planning Center. Keep the paper cards.";
export const KEPT_MORE = "When these cards end";
/** In When these cards end, while names are looked up (live test, 2026-11-23): the lookup ends with the cards too. */
export const KEPT_LOOKUP = "While they're open, the name on each card is looked up in Planning Center People, read-only, and what Ozzie found ends with them.";
export const KEPT_BODY = "These cards stay in Ozzie's memory while it is open: switching to another app, going to another page or closing the window keeps them. If the window was closed or minimized, the screen locked or the Mac slept, they wait behind Show the cards. They end when:";
/** On a phone, which has no window: the page off the screen (window-visible.ts, the page's visibility) veils them. */
export const KEPT_BODY_PHONE = "These cards stay in Ozzie's memory while it is open, even when you switch apps or go to another page. When you come back to Ozzie or unlock the screen, they wait behind Show the cards. They end when:";
/** Every way the cards end, and which ask first: native app_menu.rs and always_on.rs (quitting), updates-view.tsx
 *  (updating), connection.ts `switchCopy` (switching churches). Nothing holds the Mac's own exits. */
export const KEPT_ENDS = [
  "You choose Discard these cards.",
  "You choose Quit Ozzie or press Command-Q. Ozzie asks first.",
  "You choose Update Ozzie and reopen it. Ozzie asks first.",
  "Ozzie switches to another church, or you disconnect Planning Center. Ozzie asks first.",
  "You sign out of this Mac, restart or shut it down, choose Quit from the Dock, or Ozzie stops any other way. These don't ask.",
] as const;
/**
 * On a phone: no Quit or Update in Ozzie asks first there (the store updates it, and the phone may close it while
 * another app is in front, mobile-basics.md); a switch or disconnect asks, as on the Mac (connection.ts `switchCopy`).
 */
export const KEPT_ENDS_PHONE = [
  KEPT_ENDS[0],
  KEPT_ENDS[3],
  "You swipe Ozzie away in recent apps, Ozzie is updated, your phone restarts or turns off, Android closes Ozzie to free memory, or Ozzie stops any other way. These don't ask.",
] as const;
/** The same on an iPhone (slice 5), in its own words: the app switcher, and the phone closing Ozzie. */
export const KEPT_ENDS_IPHONE = [
  KEPT_ENDS_PHONE[0],
  KEPT_ENDS_PHONE[1],
  "You swipe Ozzie away in the app switcher, Ozzie is updated, your phone restarts or turns off, the phone closes Ozzie to free memory, or Ozzie stops any other way. These don't ask.",
] as const;
/**
 * A phone keyboard's hints for each card field (slice 4 review L2): no correcting, and no capitals in a phone or an email.
 * A handwritten card is typed by hand there (issue 81), so a phone number gets the number keys, an email the keys with @,
 * and the keyboard's own key goes on to the next field (`nextField`); a request keeps Enter for a new line.
 */
export const PHONE_KEYBOARD: Record<FieldName, { autoCorrect: "off"; autoCapitalize: "words" | "none" | "sentences"; inputMode?: "tel" | "email"; enterKeyHint?: "next" }> = {
  name: { autoCorrect: "off", autoCapitalize: "words", enterKeyHint: "next" },
  phone: { autoCorrect: "off", autoCapitalize: "none", inputMode: "tel", enterKeyHint: "next" },
  email: { autoCorrect: "off", autoCapitalize: "none", inputMode: "email", enterKeyHint: "next" },
  request: { autoCorrect: "off", autoCapitalize: "sentences" },
};
const HARD_TO_READ = "Hard to read on the card";
type CardInputs = Partial<Record<FieldName, HTMLInputElement | HTMLTextAreaElement | null>>;
/** The keyboard's "next" key on a phone: the same card's next field takes the keyboard. Never while a word is being composed, nor for the Enter that ends it (229: Safari says it is over by then). */
const nextField = (inputs: CardInputs, field: FieldName) => (e: React.KeyboardEvent<HTMLElement>) => {
  const next = inputs[fields[fields.indexOf(field) + 1] ?? field];
  if (e.key !== "Enter" || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || !next || field === "request") return;
  e.preventDefault();
  next.focus();
};
export const SHOW_CARDS = "Show the cards";
export const veiledText = (n: number, phone = onPhone()) => `${n === 1 ? "1 visitor card is" : `${n} visitor cards are`} still open, kept in memory only. ${phone ? `${n === 1 ? "It's" : "They're"} hidden because you left Ozzie or the screen locked.` : "They're hidden because Ozzie's window was off screen."}`;
export const DISCARD_ASK = (n: number) => `Discard ${n === 1 ? "this card" : `these ${n} cards`}? Nothing from ${n === 1 ? "it" : "them"} is kept anywhere.`;

/** Tests only: a review already open with cards read, in place of the empty one the page makes. */
type GivenReview = { controller: CardReviewController; ticket: number };

/** Which church the open visitor cards belong to (`church`), and how many times they have been ended for a change of church. */
export type CardsAt = { church: string | null; epoch: number };
/**
 * The cards as the church Ozzie uses changes (review P, L4). They are kept by the church in use natively, never by an ID
 * typed in Settings. Cards read with no church in use belong to none, so the first church signed in to keeps them, and
 * from then on they are that church's. No church's names were beside them meanwhile: names are offered as possible
 * matches only from a check of the church in use (`namesBeside`), never from a saved copy of the last church's check
 * that may still be on screen while none is. A change to another church ends
 * them; it only ever comes from "Switch Ozzie to this church?", which says so first, because native code asks whenever
 * a sign-in would replace the church it last used (core native-auth connections.rs), and Disconnect, which forgets that
 * church, ends them itself after its own question (`discarded`). No church in use for a moment (a sign-in under way, a
 * Keychain write) keeps them. With nothing open, the next cards belong to the church in use now. Returns `at` itself when
 * nothing changes.
 */
export function cardsAt(at: CardsAt, inUse: string | null, open: boolean): CardsAt {
  if (inUse === at.church) return at;
  if (!open) return { ...at, church: inUse };
  if (inUse === null) return at;
  if (at.church === null) return { ...at, church: inUse };
  return { church: inUse, epoch: at.epoch + 1 };
}
/** A check on screen, as the cards may use it: whose church it is, and the names it read. */
export type ShownCheck = { organization: string; names: Readonly<Record<string, string>> };
export const MATCHES_NEED_CHURCH = "Connect Planning Center to see possible matches with the people in the latest check.";
export const MATCHES_NEED_CHECK = "Possible matches appear once Ozzie has run a check for the church it's using.";
export const MATCHES_NEED_SIGN_IN = "Sign in to Planning Center again in Settings to see possible matches.";
export const MATCHES_NOT_IN_EXAMPLE = "While the example is on, no names are offered as possible matches: its people are made up.";
const NO_NAMES: Readonly<Record<string, string>> = Object.freeze({});
/**
 * The names a card may be compared with (review G): only those a check of the church Ozzie uses now read. None while no
 * church is in use (a saved copy of the last church's check may be on screen then), none from a check of any other
 * church whatever Settings names, and none while the example is on (the cards are real, its people made up). `why`
 * says why none are offered: "Connect Planning Center" only while it is `disconnected`, since native code also names no
 * church in use while it checks a sign-in, at launch or on a refresh (review K, L5); "Sign in … again" when the sign-in
 * failed in a way only a new sign-in mends (`signInAgain`, connection.ts `needsSignIn`; review M, L5).
 */
export function namesBeside(check: ShownCheck | null, inUse: string | null, example: boolean, disconnected: boolean, signInAgain = false): { names: Readonly<Record<string, string>>; why: string | null } {
  if (example) return { names: NO_NAMES, why: MATCHES_NOT_IN_EXAMPLE };
  if (inUse === null) return { names: NO_NAMES, why: disconnected ? MATCHES_NEED_CHURCH : signInAgain ? MATCHES_NEED_SIGN_IN : MATCHES_NEED_CHECK };
  if (!check || check.organization !== inUse) return { names: NO_NAMES, why: MATCHES_NEED_CHECK };
  return { names: check.names, why: null };
}
/**
 * The visitor cards page as App keeps it: mounted once opened, ended (a new, empty review) when `cardsAt` says the church
 * changed or `discarded` goes up (Disconnect, after its question). Names beside the cards come only from a check of the
 * church the cards belong to while it is in use (`namesBeside`). It reads no setting and no ID typed in Settings.
 */
/**
 * Looking each card's name up in Planning Center People (card-lookup.ts), as the host runs it: whether it can happen
 * now, for which church, the bridge (tests pass their own), "Open in Planning Center" for a person it found (App's, or
 * none), and the People question's sign-in (tests).
 */
export interface CardLookup {
  availability: LookupAvailability;
  church: string | null;
  names?: CardNames | undefined;
  openPerson?: ((id: string) => void) | null | undefined;
  access?: PeopleAccess | undefined;
  /** Whether "New: … now looks up the name on each card" was said on this Mac (App's card-names-notice.ts). */
  notice?: { seen(): boolean; see(): void } | undefined;
}
const NO_LOOKUP: CardLookup = { availability: "waiting", church: null };

export function KeptCards({ check, example, inUse, disconnected, signInAgain = false, discarded = 0, onScreen = true, onOpenCards, review, noNames = null,
  access = "unknown", shown = true, openPerson = null, names, peopleAccess, notice }: {
  /** The check on screen, if any. */
  check: ShownCheck | null;
  /** Whether the fictional example is on. */
  example: boolean;
  /** The church Ozzie uses now (native), or null while none is. */
  inUse: string | null;
  /** Whether the native status says Planning Center is disconnected (not a sign-in being checked). */
  disconnected: boolean;
  /** Whether the sign-in failed in a way only a new sign-in mends (connection.ts `needsSignIn`). */
  signInAgain?: boolean;
  /** Each successful disconnect ends even a pending review. */
  discarded?: number;
  onScreen?: boolean;
  onOpenCards?: ((count: number) => void) | undefined;
  review?: GivenReview | undefined;
  /** The church's system gives no names (Genesis): said in place of any promise of matches (review of 4c3d32ac, M-f). */
  noNames?: string | null;
  /**
   * People access as App knows it (connection.ts `granted`), or "other-system" for a church on B1 Church, Breeze or
   * Genesis: decides whether each card's name is looked up in Planning Center People (`lookupAvailability`).
   */
  access?: PeopleAccessKnown;
  /** Whether the Visitor cards page is the page shown (not another page, not setup): names are looked up only then. */
  shown?: boolean;
  /** "Open in Planning Center" for a person a lookup found (App's planning-center-pages.ts), or none. */
  openPerson?: ((id: string) => void) | null;
  /** Tests: the lookup bridge and the People question's sign-in. */
  names?: CardNames | undefined;
  peopleAccess?: PeopleAccess | undefined;
  /** "New: … now looks up the name on each card", said once on this Mac (App's card-names-notice.ts). */
  notice?: { seen(): boolean; see(): void } | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<CardsAt>(() => ({ church: inUse, epoch: 0 }));
  // Decided while rendering, so cards of one church are never drawn, even for a frame, while another is in use.
  // While the camera is open or photos are loading, the request already belongs to this church.
  const next = open && disconnected && inUse === null && at.church !== null
    ? { church: null, epoch: at.epoch + 1 }
    : cardsAt(at, inUse, open);
  if (next !== at) setAt(next);
  const told = useCallback((n: number, pending = false) => { setOpen(pending || n > 0); onOpenCards?.(n); }, [onOpenCards]);
  const beside = noNames && !example ? { names: {}, why: noNames } : namesBeside(check, next.church === inUse ? inUse : null, example, disconnected, signInAgain);
  // Names are looked up only for the church the cards belong to while it is the one in use (never while the example is
  // on, never on another system), and only with People allowed.
  const availability = lookupAvailability({ example, access, disconnected, signInAgain, inUse, cardsChurch: next.church });
  const lookup: CardLookup = { availability, church: availability === "on" ? inUse : null, names, openPerson, access: peopleAccess, notice };
  return <CardsPage people={beside.names} noMatches={beside.why} workspace={`cards-${next.epoch}-${discarded}`} onScreen={onScreen} onOpenCards={told} review={review}
    lookup={lookup} shown={shown} />;
}
export function CardsPage({ people, noMatches = null, workspace, onScreen = true, onOpenCards, review, lookup = NO_LOOKUP, shown = true }: {
  people: Readonly<Record<string, string>>; workspace: string;
  /** Why no names are offered as possible matches, when none are (`namesBeside`). */
  noMatches?: string | null;
  /** Whether Ozzie's window is on screen: once it wasn't, open cards wait behind Show the cards. */
  onScreen?: boolean;
  /** How many cards are open, and whether a choice is still waiting for its photos. */
  onOpenCards?: ((count: number, pending?: boolean) => void) | undefined;
  review?: GivenReview | undefined;
  /** Looking each card's name up in Planning Center People; none unless App says it can (`KeptCards`). */
  lookup?: CardLookup | undefined;
  /** Whether this page is the one shown. */
  shown?: boolean | undefined;
}) {
  return <CardsHost key={workspace} people={people} noMatches={noMatches} workspace={workspace} onScreen={onScreen} onOpenCards={onOpenCards} given={review}
    lookup={lookup} shown={shown} />;
}

function CardsHost({ people, noMatches, workspace, onScreen, onOpenCards, given, lookup, shown }: {
  people: Readonly<Record<string, string>>; noMatches: string | null; workspace: string; onScreen: boolean; onOpenCards?: ((count: number, pending?: boolean) => void) | undefined;
  given?: GivenReview | undefined; lookup: CardLookup; shown: boolean;
}) {
  const [controller, setController] = useState<CardReviewController | null>(null);
  const [, redraw] = useState(0);
  const [ticket, setTicket] = useState<number | null>(given?.ticket ?? null);
  const [ui, setUi] = useState<CardsUi>(emptyUi);
  const files = useRef<(File | null)[]>([]);
  const choice = useRef<number | undefined>(undefined);
  const cancelFocus = useRef<(() => void) | null>(null);
  /** The lines this Mac read on each card of the open review. Emptied whenever the review closes. */
  const recognized = useRef(new Map<number, readonly ShownLine[]>());
  /**
   * The fields the person has edited on each card of the open review (field names only, never their words), so this
   * Mac's reading never replaces them. Emptied whenever the review closes or a new one starts.
   */
  const edited = useRef(new Map<number, Set<FieldName>>());
  const recognizer = useRef<Recognizer>("unknown");
  const [veiled, setVeiled] = useState(false);
  // Looking each card's name up in Planning Center People (card-lookup.ts): what was found lives here, beside the review,
  // and is dropped whenever the review closes. `typing`: cards whose name is being typed, not looked up until it's done.
  const found = useRef<NameLookups | null>(null);
  const [, relook] = useState(0);
  const [refused, setRefused] = useState(false);
  const [typing, setTyping] = useState<ReadonlySet<number>>(() => new Set());
  const [askingPeople, setAskingPeople] = useState(false);
  // "New: …" for this set of cards, the first time any are checked with lookups on (privacy review L5).
  const [newRead, setNewRead] = useState(false);
  const lookupNow = useRef(lookup);
  lookupNow.current = lookup;
  useLayoutEffect(() => {
    const review = given?.controller ?? new CardReviewController(workspace, keptImages());
    const names = new NameLookups({
      names: { lookUp: (church, name) => (lookupNow.current.names ?? cardNames).lookUp(church, name), cancel: () => (lookupNow.current.names ?? cardNames).cancel() },
      church: () => lookupNow.current.church,
      onChange: () => relook(v => v + 1),
      onRefused: () => setRefused(true),
    });
    found.current = names;
    const releaseFiles = () => {
      cancelFocus.current?.();
      cancelFocus.current = null;
      files.current.fill(null);
    };
    let open = review.status === "active";
    const stopReading = () => {
      if (choice.current !== undefined) void cardReader.cancel(choice.current).catch(() => undefined);
      choice.current = undefined;
    };
    const unsubscribe = review.subscribe(() => {
      const now = ["choosing", "loading", "active"].includes(review.status);
      // Closing (finish, discard, interruption) lets go of the files, what was read and what was looked up, and stops any
      // reading or looking up in progress.
      if (!now) { releaseFiles(); recognized.current.clear(); edited.current.clear(); names.clear(); setNewRead(false); }
      if (open && !now) stopReading();
      open = now;
      flushSync(() => redraw(v => v + 1));
    });
    const unbind = bindKeep(review, window);
    setController(review);
    return () => {
      releaseFiles(); files.current = []; recognized.current.clear(); edited.current.clear(); unsubscribe(); unbind(); stopReading();
      names.clear(); found.current = null;
    };
  }, [workspace]);
  // Names are looked up only while the cards are being checked: open, on this page, on screen and not waiting behind
  // Show the cards, with lookups possible for the church they belong to. Otherwise anything under way stops.
  useEffect(() => {
    const names = found.current;
    if (!names || !controller) return;
    const checking = controller.status === "active" && lookup.availability === "on" && !refused && shown && onScreen && !veiled;
    if (!checking) { names.pause(); return; }
    let wanted: string[] = [];
    controller.render(view => {
      wanted = view.cards.filter(c => c.fields.name.state === "typed" && !typing.has(c.id)).map(c => c.fields.name.text);
    });
    names.resume();
    names.want(wanted);
    if (lookup.notice && !lookup.notice.seen()) { lookup.notice.see(); setNewRead(true); }
  });
  // People allowed again, or another reason to look names up (or not): Planning Center's refusal is asked about afresh.
  // The example (its people are made up) or another church system drops every answer Planning Center gave, so no real
  // person's name stays on the cards meanwhile, and coming back looks each name up afresh (privacy review M1).
  useEffect(() => {
    setRefused(false);
    if (lookup.availability === "example" || lookup.availability === "other-system") found.current?.clear();
    else found.current?.allowAgain();
  }, [lookup.availability]);
  // Get this Mac's reader ready while the person finds their photos. It reads only Ozzie's own
  // practice picture; a card chosen meanwhile simply waits for it.
  useLayoutEffect(() => {
    let live = true;
    const slow = setTimeout(() => { if (live) setUi(u => u.recognizer === "unknown" ? { ...u, recognizer: "preparing" } : u); }, SLOW_PREPARE_MS);
    cardReader.prepare().then(status => {
      if (!live) return;
      const r: Recognizer = status === "ready" ? "available" : "not-available";
      recognizer.current = r;
      setUi(u => ({ ...u, recognizer: r }));
    }, () => { if (live) setUi(u => u.recognizer === "preparing" ? { ...u, recognizer: "unknown" } : u); })
      .finally(() => clearTimeout(slow));
    return () => { live = false; clearTimeout(slow); };
  }, []);
  // Open cards (a count only) for the question on quitting; the window off screen veils them until Show the cards.
  const status = controller?.status;
  const openCount = (() => { let n = 0; if (status === "active") controller!.render(v => { n = v.cards.length; }); return n; })();
  const pending = status === "choosing" || status === "loading";
  useLayoutEffect(() => { onOpenCards?.(openCount, pending); }, [openCount, pending, onOpenCards]);
  useLayoutEffect(() => () => onOpenCards?.(0), [onOpenCards]);
  useEffect(() => { if (!onScreen && openCount > 0) setVeiled(true); }, [onScreen, openCount]);
  if (!controller) return <div className="col"><p role="status">Preparing a temporary review.</p></div>;
  if (veiled && openCount > 0) return <div className="col cards">
    <p className="eyebrow">Visitor cards</p>
    <h1 className="h1">Read visitor cards</h1>
    <p className="lede">{veiledText(openCount)}</p>
    <div className="row"><button type="button" className="btn btn-primary" onClick={() => setVeiled(false)}>{SHOW_CARDS}</button></div>
  </div>;

  const begin = async (t: number, chosen: File[], implicit: boolean) => {
    const mine = choice.current;
    if (mine === undefined) return;
    const wait = waitForCardFocus(chosen);
    cancelFocus.current = wait.cancel;
    await wait.ready;
    if (cancelFocus.current !== wait.cancel) return;
    cancelFocus.current = null;
    // select can synchronously redraw. Install the veil before it can activate the cards or resume lookups.
    flushSync(() => setVeiled(implicit));
    if (!controller.owns(t, "choosing")) return;
    const queue = [...chosen];
    files.current = queue;
    chosen.length = 0;
    await controller.select(t, queue);
    if (!controller.owns(t, "active")) return;
    const byHand = recognizer.current === "not-available";
    setUi(u => ({ ...u, reading: Object.fromEntries(files.current.map((_, i) => [i + 1, byHand ? "by-hand" : "waiting"])) }));
    if (byHand) { files.current.fill(null); return; }
    await readCardsLocally({
      controller, ticket: t, files: files.current, read: image => cardReader.read(image, mine),
      live: () => controller.owns(t, "active"),
      edited: (id, field) => edited.current.get(id)?.has(field) ?? false,
      onState: (id, state) => setUi(u => ({ ...u, reading: { ...u.reading, [id]: state } })),
      // Beside what the person already typed (which stays "typed").
      onSuggested: (id, filled) => setUi(u => ({ ...u, source: { ...u.source, [id]: { ...u.source[id], ...filled } } })),
      onRead: (id, lines) => { recognized.current.set(id, lines); },
      onRecognizer: r => { recognizer.current = r; setUi(u => ({ ...u, recognizer: r })); },
    });
  };
  const start = () => {
    recognized.current.clear();
    edited.current.clear();
    setTyping(new Set());
    setUi(u => ({ ...emptyUi, recognizer: u.recognizer }));
    const t = pickCards(controller, () => {
      choice.current = nextChoice();
      return cardPhotos.choose(choice.current);
    }, begin,
      problem => setUi(u => ({ ...u, refused: problem })));
    setTicket(t);
  };
  const copy = async () => {
    if (ticket === null) return;
    const { text, count, followUps } = listFor(controller, ui.source);
    const ok = text ? await (onPhone() ? cardList.copy(text).then(() => true, () => false) : writeClipboard(text)) : false;
    if (!ok) { setUi(u => ({ ...u, copyProblem: true })); return; }
    // The list is on the clipboard either way; if the review closed meanwhile, still say it was copied.
    if (controller.finish(ticket) !== "finished") controller.discard();
    setUi(u => ({ ...u, ended: "copied", copied: count, followUps, copyProblem: false }));
  };
  const names = found.current;
  const availability: LookupAvailability = refused && lookup.availability === "on" ? "refused" : lookup.availability;
  // What Planning Center said is shown only while names can be looked up (privacy review M1): never beside the example,
  // another system, a sign-in being checked or a refusal, and no one can be opened then.
  const showing = availability === "on";
  const view: LookupView = {
    availability,
    found: text => showing ? names?.get(text) ?? null : null,
    again: text => { names?.again(text); },
    openPerson: showing ? lookup.openPerson ?? null : null,
    onAllow: () => setAskingPeople(true),
    onTyping: (id, now) => setTyping(t => t.has(id) === now ? t : new Set(now ? [...t, id] : [...t].filter(c => c !== id))),
    newRead: newRead && showing,
  };
  return <>
    <CardsReview controller={controller} ticket={ticket} ui={ui} people={people} noMatches={noMatches} onChoose={start}
      lines={controller.status === "active" ? Object.fromEntries(recognized.current) : {}}
      onCopy={() => { void copy(); }}
      onDiscard={() => { if (ticket !== null) controller.discard(ticket); setUi(u => ({ ...u, ended: "discarded" })); }}
      onSource={(id, field, from) => setUi(u => ({ ...u, source: { ...u.source, [id]: { ...u.source[id], [field]: from } } }))}
      onEdited={(id, field) => { const card = edited.current.get(id) ?? new Set<FieldName>(); card.add(field); edited.current.set(id, card); }}
      onRemoved={id => {
        files.current[id - 1] = null;
        recognized.current.delete(id);
        edited.current.delete(id);
        view.onTyping(id, false);
        const last = controller.status === "closed";
        setUi(u => {
          const reading = { ...u.reading }, source = { ...u.source };
          delete reading[id];
          delete source[id];
          return { ...u, reading, source, ended: last ? "closed" : u.ended };
        });
      }}
      lookup={view} />
    {/* "Allow People access in my browser": the same sheet as a note's To line, asked for the cards (people-question.tsx). */}
    {askingPeople && <PeopleQuestion purpose="cards" access={lookup.access} onAddressed={() => setAskingPeople(false)} onClose={() => setAskingPeople(false)} />}
  </>;
}

/** What the page shows of looking each card's name up (`CardsHost`), and what the person can do there. */
export interface LookupView {
  availability: LookupAvailability;
  /** What looking a card's name up found so far, or null when it hasn't been (or isn't) looked up. */
  found: (name: string) => NameLookup | null;
  /** "Look this name up again". */
  again: (name: string) => void;
  /** "Open in Planning Center" for a person it found, or none. */
  openPerson: ((id: string) => void) | null;
  /** "Allow People access in my browser". */
  onAllow: () => void;
  /** A card's name is being typed (true), or typing it is done (false): it is looked up only then. */
  onTyping: (card: number, typing: boolean) => void;
  /** Say "New: … now looks up the name on each card" above these cards. */
  newRead?: boolean | undefined;
}
export const NO_LOOKUP_VIEW: LookupView = { availability: "waiting", found: () => null, again() {}, openPerson: null, onAllow() {}, onTyping() {} };
const OPEN_IN_PLANNING_CENTER = "Open in Planning Center";

/** A card's line about its name in Planning Center People, in the same style as the card's other facts. */
function NameLine({ card, lookup, openPerson, onAgain }: { card: string; lookup: NameLookup; openPerson: ((id: string) => void) | null; onAgain: () => void }) {
  const words = lookupWords(card, lookup);
  if (!words) return null;
  if (lookup.state === "looking") return <p className="small" role="status"><Icon name="spinner" small spin /> {words.lead}</p>;
  return <div className={words.worth ? "panel-info cards-lookup" : "panel-sunken cards-lookup"}>
    <Icon name={words.worth ? "user" : "info"} small />
    <div className="stack-tight">
      {/* The badge on its own line above the heading, as on other finding cards (live test, 2026-11-23). */}
      {words.worth && <div><span className={onPhone() ? "phone-chip is-look" : "badge b-look"}>{!onPhone() && <Icon name="eye" small />}Worth a look</span></div>}
      <p className="bold">{words.lead}</p>
      <p className="small">{words.body}</p>
      {lookup.state === "found" && openPerson && <div className="row">{lookup.people.map(p =>
        <button type="button" key={p.id} className="btn btn-quiet btn-sm" onClick={() => openPerson(p.id)}>
          {lookup.people.length === 1 ? <>{OPEN_IN_PLANNING_CENTER}<span className="sr-only"> ({p.name})</span></> : `Open ${p.name} in Planning Center`}</button>)}</div>}
      {words.source && <p className="small">{words.source}</p>}
      {lookup.state === "not-checked" && lookup.why === "could-not-check" &&
        <div><button type="button" className="btn btn-quiet btn-sm" onClick={onAgain}>{LOOK_AGAIN}</button></div>}
    </div>
  </div>;
}

/** The page's lede, its button and what it takes. */
export const LEDE = "Choose photos of several cards at once. Each card stays beside its photo while you check it, then you copy the list or discard it.";
export const CHOOSE_PHOTOS = "Choose card photos";
export const PHOTO_LIMITS = "PNG, JPEG or HEIC (iPhone photos) · up to 8 at a time · 8 MB each";
export const PREPARING = "Getting this Mac ready to read cards. The first time can take a minute or two; nothing from your cards is used for this.";
export const ON_CLIPBOARD = "The list is on this Mac's clipboard until you copy something else; if you use Universal Clipboard or a clipboard history app, it may be there too.";
/**
 * The same on a phone (slice 4; wording proposed by the session, the owner sees it before any phone release). The button
 * opens Ozzie's own screen, whose choices are "Take photos of cards" and "Choose from Photos" (CardPhotosActivity); a
 * phone with no camera is offered Photos alone there. A chosen photo is read and never changed or deleted (owner
 * decision 2026-12-03), and one taken in Ozzie is kept in memory only.
 */
export const LEDE_PHONE = "Take or choose photos of several cards at once. Each card stays beside its photo while you check it, then you copy the list or discard it.";
export const CHOOSE_PHOTOS_PHONE = "Take or choose card photos";
export const PHOTO_LIMITS_PHONE = "Up to 8 at a time · chosen photos up to 8 MB each";
/**
 * Android's reader (ML Kit's on-device Latin model) reads printed text well and handwriting poorly: on the owner's Pixel
 * a clearly handwritten card read as one line of nonsense, while Apple Vision read the same photo (2026-12-05,
 * docs/planning/mobile-cards.md, "The owner's Pixel 10, final check"). So Android says so (owner decision 2026-12-05).
 */
export const HANDWRITING_ANDROID = "This phone reads printed writing best; you may need to type handwritten cards.";
export const PHOTOS_STAY_PHONE = "Ozzie only reads the photos you choose and never changes or deletes them. They stay as they were, in your photos and any backups. Photos you take in Ozzie stay in its memory only: they aren't saved to this phone's photos or sent anywhere.";
export const CHOOSING_PHONE = "Take or choose the card photos on the screen that opened.";
/** Ready on a phone in about a second (the practice picture; slices 1-2), so no "minute or two". */
export const PREPARING_PHONE = "Getting this phone ready to read cards. Nothing from your cards is used for this.";
/** Copied through `cardList`, marked sensitive for Android's own preview; a keyboard's clipboard history may keep it. */
export const ON_CLIPBOARD_PHONE = "The list is on this phone's clipboard until you copy something else or Android clears it; if your keyboard keeps a clipboard history or syncs it to other devices, it may be there too.";
/**
 * The same on an iPhone (slice 5): copied through `cardList` on this phone only (UIPasteboard `localOnly`, so Handoff's
 * Universal Clipboard doesn't pass it on) and removed by the phone after ten minutes (`expirationDate`; CardsPlugin.swift
 * `CardCopy`). A keyboard with full access may still keep what it sees.
 */
export const ON_CLIPBOARD_IPHONE = "The list is on this phone's clipboard for 10 minutes, or until you copy something else, and isn't passed to your other Apple devices; if your keyboard keeps a clipboard history or syncs it to other devices, it may be there too.";

/** The page body. Rendered by the host above and by the tests with a controller on fixed fictional data. */
export function CardsReview({ controller, ticket, ui, people, noMatches = null, lines, onChoose, onCopy, onDiscard, onSource, onEdited = () => {}, onRemoved,
  askingToDiscard = false, lookup = NO_LOOKUP_VIEW }: {
  controller: CardReviewController; ticket: number | null; ui: CardsUi; people: Readonly<Record<string, string>>;
  /** Why no names are offered as possible matches, said once cards are open. */
  noMatches?: string | null | undefined;
  /** Looking each card's name up in Planning Center People (`CardsHost`); none by default. */
  lookup?: LookupView | undefined;
  lines: Readonly<Record<number, readonly ShownLine[]>>;
  onChoose: () => void; onCopy: () => void; onDiscard: () => void;
  onSource: (card: number, field: FieldName, from: FieldSource) => void; onRemoved: (card: number) => void;
  /** The person edited a card's field (typed in it, marked it hard to read or put a line in it): never read over. */
  onEdited?: ((card: number, field: FieldName) => void) | undefined;
  /** Start with "Discard these cards?" asked (tests). */
  askingToDiscard?: boolean;
}) {
  const [discarding, setDiscarding] = useState(askingToDiscard);
  // "Discard these cards?" takes the keyboard as it appears in place of the button pressed, so it is read before either
  // answer, and Keep gives the keyboard back to that button (accessibility audit S3h).
  const discardAsk = useRef<HTMLParagraphElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  const [backToDiscard, setBackToDiscard] = useState(false);
  useEffect(() => { if (discarding) discardAsk.current?.focus(); }, [discarding]);
  useEffect(() => { if (backToDiscard) { discardButton.current?.focus(); setBackToDiscard(false); } }, [backToDiscard]);
  let cards: CardView[] = [];
  controller.render(view => { cards = [...view.cards]; });
  const status = controller.status;
  const open = status === "choosing" || status === "loading" || status === "active";
  const active = status === "active" && ticket !== null;
  // On a phone the button that opened the photos is gone once they are back, and the keyboard with it: it goes to the
  // first card's photo, at the top of what there is to check, unless it is somewhere by then.
  const firstPhoto = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!active || !onPhone() || (document.activeElement && document.activeElement !== document.body)) return;
    firstPhoto.current?.focus();
  }, [active]);
  const reading = cards.find(c => ui.reading[c.id] === "waiting" || ui.reading[c.id] === "reading");
  const total = cards.length;
  const count = `${total} ${total === 1 ? "card" : "cards"} open for checking.`;
  // Removing an earlier card changes the position, but the heading keeps its original number.
  const progress = !reading ? count : reading.id === cards.indexOf(reading) + 1
    ? onThisDevice(`Reading card ${reading.id} of ${total} on this Mac…`)
    : `${onThisDevice(`Reading card ${reading.id} on this Mac…`)} ${count}`;
  const allChecked = cards.length > 0 && cards.every(c => c.reviewed);
  const first = active ? lookFirst(cards, people, ui.source, lookup.found) : [];
  const w = useSystemWords();
  // Whether each card's name is looked up in Planning Center People, said once, when it isn't (nothing before a church
  // system is chosen).
  const lookupLine = active && !w.unchosen ? availabilityLine(lookup.availability, what => w.notHere(what)) : null;
  const kept = onDevice<readonly string[], readonly string[]>(KEPT_ENDS, onAndroid() ? KEPT_ENDS_PHONE : KEPT_ENDS_IPHONE);
  const switchLine = w.unchosen || lookup.availability === "example"
    ? "You switch to another church system in Settings. Ozzie asks first."
    : "Ozzie switches to another church or church system, or you disconnect the one you use. Ozzie asks first.";
  const ends = w.system === "planning-center" && !w.unchosen ? kept
    : kept.map(end => end === KEPT_ENDS[3] ? switchLine : end);
  const phone = onPhone();
  const chooseRow = !open && <div className={phone ? "phone-cards-actions" : "row"}>
    <button type="button" className="btn btn-primary" aria-describedby="cards-limits-t cards-limits-promise" onClick={onChoose}>{onDevice(CHOOSE_PHOTOS, CHOOSE_PHOTOS_PHONE)}</button>
    <span className="small">{onDevice(PHOTO_LIMITS, PHOTO_LIMITS_PHONE)}</span>
    {phone && <p className="small">{onThisPhone(PHOTOS_STAY_PHONE)}</p>}
  </div>;
  return <div className="col cards">
    <p className="eyebrow">Visitor cards</p>
    <h1 className="h1">Read visitor cards</h1>
    <p className="lede">{onDevice(LEDE, LEDE_PHONE)}</p>
    {phone && chooseRow}
    {/* The title and two short sentences up front; every way the cards end, before and while they're open, one click
        away in the app's usual fold (owner's polish pass, 2026-11-18). */}
    <div className="limits" id="cards-limits">
      <p className="limits-t" id="cards-limits-t"><Icon name="lock" small />{onThisDevice(KEPT_TITLE)}</p>
      <p id="cards-limits-promise">{w.say(onDevice(KEPT_PROMISE, KEPT_PROMISE_PHONE))}</p>
      <details className="listen-more limits-more">
        <summary><Icon name="chev" small />{KEPT_MORE}</summary>
        <p>{onDevice(KEPT_BODY, KEPT_BODY_PHONE)}</p>
        <ul>{ends.map(end => <li key={end}>{end}</li>)}</ul>
        {lookup.availability === "on" && <p>{KEPT_LOOKUP}</p>}
      </details>
    </div>
    {ui.recognizer === "not-available"
      ? <p className="panel-info"><Icon name="info" small />{onThisDevice("This Mac can't read card text, so please type each card.")}</p>
      : <p className="small">{onThisDevice("If this Mac can read the card text, Ozzie fills in what it reads clearly and marks what it can't. Every field still needs a person to check it.")}{onAndroid() && ` ${onThisPhone(HANDWRITING_ANDROID)}`}</p>}
    {ui.recognizer === "preparing" && <p className="small" role="status"><Icon name="spinner" small spin /> {onDevice(PREPARING, PREPARING_PHONE)}</p>}

    {!phone && chooseRow}
    <p className="small" role="status" aria-live="polite">{status === "choosing" ? onDevice("Choose the card photos in the window that opened.", CHOOSING_PHONE)
      : status === "loading" ? onThisDevice("Opening the photos on this Mac…")
        : active ? progress : ""}</p>
    {status === "error" && <p role="alert" className="problem">{onDevice(UNREADABLE, UNREADABLE_PHONE)}</p>}
    {ui.refused && !open && status !== "error" && <p role="alert" className="problem">{pickWords(ui.refused)}</p>}
    {ui.ended === "copied" && !open && <div className="panel-ok" role="status"><Icon name="check" />
      <p><strong>Reviewed here; nothing saved to your church's tools.</strong> Copied {ui.copied === 1 ? "1 card" : `${ui.copied} cards`}. Paste the list where your church keeps visitor records.{ui.followUps > 0 && ` The list includes ${ui.followUps === 1 ? "1 prepared follow-up" : `${ui.followUps} prepared follow-ups`}. Choose who will follow up in your church tools; Ozzie won't contact anyone.`} This review is closed and nothing from it was kept in Ozzie. {onDevice(ON_CLIPBOARD, onAndroid() ? ON_CLIPBOARD_PHONE : ON_CLIPBOARD_IPHONE)}</p></div>}
    {status === "closed" && ui.ended !== "copied" && (ui.ended || Object.keys(ui.reading).length > 0) && <p className="panel-sunken">{ui.ended === "discarded" ? "Discarded. Nothing from these cards was kept." : "This review is closed and nothing from it was kept."} {onDevice("Choose the photos again to start over.", "Take or choose the photos again to start over.")}</p>}

    {/* With names looked up in Planning Center People, the check's names aren't the only matches, so why there are none
        from it isn't said. */}
    {active && noMatches && lookup.availability !== "on" && <p className="small">{w.say(noMatches)}</p>}
    {active && lookup.newRead && <p className="panel-info" role="status"><Icon name="info" small /><span>{onDevice(CARD_NAMES_NEW, CARD_NAMES_NEW_PHONE)}</span></p>}
    {lookupLine && <div className="stack-tight">
      <p className="small">{lookupLine}</p>
      {lookup.availability === "not-allowed" && <div><button type="button" className="btn btn-secondary btn-sm" onClick={lookup.onAllow}>{allowPeople()}</button></div>}
    </div>}
    {active && first.length > 0 && <section className="panel-info cards-first" aria-labelledby="first-title">
      <Icon name="eye" />
      <div className="stack-tight">
        <h2 id="first-title" className="bold">Look at these first</h2>
        <ul className="list">{first.map((f, i) => <li key={i}><Icon name="dot" small /><a href={`#card-${f.card}`}>{f.text}</a></li>)}</ul>
      </div>
    </section>}

    {active && cards.map((card, i) => <CardItem photo={i === 0 ? firstPhoto : undefined} key={`${ticket}-${card.id}`} card={card} controller={controller} ticket={ticket!}
      state={ui.reading[card.id] ?? "by-hand"} source={ui.source[card.id] ?? {}} lines={lines[card.id] ?? []} people={people}
      onSource={onSource} onEdited={onEdited} onRemoved={onRemoved} lookup={lookup} />)}

    {open && <footer className="cards-end">
      {active && <button type="button" className={`btn ${phone && discarding ? "btn-secondary" : "btn-primary"}`} disabled={!allChecked || !!reading} onClick={onCopy}>Copy the reviewed list</button>}
      {!discarding && <button type="button" ref={discardButton} className="btn btn-secondary" onClick={() => active ? setDiscarding(true) : onDiscard()}>Discard these cards</button>}
      {discarding && <div className="decide" role="group" aria-labelledby="cards-discard-q">
        <p id="cards-discard-q" className="find-body" tabIndex={-1} ref={discardAsk}>{DISCARD_ASK(cards.length)}</p>
        <div className="find-next">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setDiscarding(false); onDiscard(); }}>Yes, discard {cards.length === 1 ? "it" : "them"}</button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => { setDiscarding(false); setBackToDiscard(true); }}>Keep {cards.length === 1 ? "it" : "them"}</button>
        </div>
      </div>}
      {active && !allChecked && <span className="small">Check every card against its photo before copying.</span>}
      {ui.copyProblem && <p role="alert" className="problem">The list couldn't be copied. Nothing was discarded; try again.</p>}
    </footer>}
  </div>;
}

/**
 * What this device read on the card, by its photo. `folded`: on a phone, when no line was read clearly (a handwritten
 * card, issue 81), so the fields to type in come straight after the photo and the lines are one tap away.
 */
function CardLines({ folded, id, children }: { folded: boolean; id: string; children: React.ReactNode }) {
  const words = onThisDevice("What this Mac read on the card");
  return folded ? <details className="cards-read listen-more"><summary id={id}><Icon name="chev" small />{words}</summary>{children}</details>
    : <section className="cards-read" aria-labelledby={id}><h3 id={id} className="bold">{words}</h3>{children}</section>;
}

function CardItem({ card, controller, ticket, state, source, lines, people, onSource, onEdited, onRemoved, lookup, photo }: {
  /** The first card's photo, which takes the keyboard on a phone as the photos come back. */
  photo?: RefObject<HTMLImageElement | null> | undefined;
  card: CardView; controller: CardReviewController; ticket: number; state: ReadState;
  source: Readonly<Partial<Record<FieldName, FieldSource>>>; lines: readonly ShownLine[];
  people: Readonly<Record<string, string>>; onSource: (card: number, field: FieldName, from: FieldSource) => void; onRemoved: (card: number) => void;
  onEdited: (card: number, field: FieldName) => void;
  lookup: LookupView;
}) {
  const [large, setLarge] = useState(false);
  const inputs = useRef<CardInputs>({});
  const { say } = useSystemWords();
  const announce = useAnnounce();
  const busy = state === "waiting" || state === "reading";
  const name = card.fields.name.text.trim();
  const matches = name ? possibleMatches(name, people).map(id => people[id]!) : [];
  // What Planning Center People has for this name, once looked up. When it has someone, that is said in place of the
  // check's possible match; when it has no one but the check matched, only the check's match is said, so the card never
  // says two things that disagree.
  const nameState = card.fields.name.state;
  const inPeople = name && nameState === "typed" ? lookup.found(name) : null;
  const peopleHas = inPeople?.state === "found" || inPeople?.state === "more";
  const showMatch = matches.length > 0 && !peopleHas;
  const showPeople = inPeople && !(inPeople.state === "none" && matches.length > 0);
  const hardName = lookup.availability === "on" && name !== "" && (nameState === "unclear" || nameState === "not-readable");
  const unclear = fields.some(f => card.fields[f].state === "unclear" || card.fields[f].state === "not-readable");
  const empty = fields.some(f => card.fields[f].state === "unreviewed");
  // Said before the edit itself, so a reading that comes back meanwhile already leaves this field alone.
  const edit = (field: FieldName, text: string, hard: boolean) => {
    onEdited(card.id, field);
    controller.edit(ticket, { card: card.id, field, text, state: readingFor(text, hard) });
  };
  const place = (field: FieldName, line: ReadLine) => {
    onEdited(card.id, field);
    const from = placeLine(controller, ticket, card, field, line, source[field]);
    if (from) onSource(card.id, field, from);
  };
  const followUp = card.reviewed ? followUpFor(reviewed(card)) : null;
  const unlabeled = state === "read" && lines.length > 0 && !Object.keys(source).length && empty;
  const src = controller.source(ticket, card.id);
  const folded = onPhone() && lines.every(line => line.unclear);
  return <article className={`cr cards-item${large ? " is-large" : ""}`} id={`card-${card.id}`} aria-labelledby={`card-${card.id}-t`}
    onKeyDown={escapeCloses(large, () => setLarge(false))}>
    <div className={`cards-photo${lines.length ? " has-read" : ""}`}>
      <div className="cr-img">{src && <img src={src} alt={`${card.label} photo`} {...(onPhone() ? { ref: photo, tabIndex: -1 } : {})} onError={() => { controller.discard(ticket); }} />}</div>
      <button type="button" className="btn btn-quiet btn-sm" aria-pressed={large} onClick={() => setLarge(!large)}>
        {large ? "Smaller photo" : "See the photo larger"}<span className="sr-only"> ({card.label})</span></button>
      {lines.length > 0 && <CardLines folded={folded} id={`card-${card.id}-read`}>
        <p className="small">Ozzie fills a field by itself only from a line with a printed label, like “Phone:”. Put any other line where it belongs.</p>
        <ol className="cards-lines">{lines.map((line, i) => {
          const id = `card-${card.id}-line-${i + 1}`;
          const used = fields.filter(f => f === "request" ? card.fields.request.text.split("\n").includes(line.text) : card.fields[f].text === line.text);
          // The control is named by its line's number only, and sits alone in its own span: nothing the card says is in
          // a field's attributes, its label or the text a browser takes as its label (Chromium's Autofill hashes those
          // into the query it sends Google on Android, and takes a field's label from the text before it or from the
          // list item around it). The line's text is read just before the control (docs/planning/mobile-cards.md,
          // "Autofill, content capture and the assistant").
          return <li key={line.readAs ? `as-${line.readAs}` : line.line} className="cards-line">
            <span id={id} className="cards-line-t">{line.text}</span>
            {line.readAs && <span className="small">{`${ThisDevice()} read this as the ${line.readAs}. Ozzie kept what you typed there.`}</span>}
            {line.unclear && <><span className={onPhone() ? "phone-chip is-look" : "badge b-look"}>{!onPhone() && <Icon name="eye" small />}Worth a look</span><span className="small">Hard to read</span></>}
            {used.length > 0 && <span className="small">In {joined(used.map(f => SHORT[f]))}</span>}
            <span className="cards-line-use"><select className="input" aria-label={`Use line ${i + 1} as`} value="" disabled={busy}
              onChange={e => { const field = e.target.value as FieldName; if (fields.includes(field)) place(field, line); }}>
              <option value="">Use as…</option>
              {fields.map(f => {
                const add = f === "request" && card.fields.request.text !== "";
                const tooLong = [...(add ? `${card.fields.request.text}\n${line.text}` : line.text)].length > LIMIT[f];
                return <option key={f} value={f} disabled={tooLong}>{add ? "Request (add this line)" : SHORT[f]}</option>;
              })}
            </select></span>
          </li>;
        })}</ol>
      </CardLines>}
    </div>
    <div className="cards-fields">
      <div className="find-top">
        <h2 id={`card-${card.id}-t`} className="bold">{card.label}</h2>
        {card.reviewed ? <span className={onPhone() ? "phone-chip is-ok" : "badge b-ok"}>{!onPhone() && <Icon name="check" small />}Checked by you</span> : <span className={onPhone() ? "phone-chip is-skipped" : "badge b-muted"}>Needs a person to check</span>}
        {busy && <span className="small"><Icon name="spinner" small spin /> {state === "reading" ? onThisDevice("Reading on this Mac…") : "Waiting to be read"}</span>}
        {state === "failed" && <span className="small">This card couldn't be read. Please type it.</span>}
      </div>
      {unlabeled && <p className="small">{onThisDevice("This Mac read this card but found no printed labels like “Name:”, so it filled nothing in. Put the lines it read where they belong, or type what you see.")}</p>}
      {showMatch && <p className="panel-info"><Icon name="user" small />
        <span><span className={onPhone() ? "phone-chip is-look" : "badge b-look"}>{!onPhone() && <Icon name="eye" small />}Worth a look</span> Possible match: {joined(matches)} in the latest check {matches.length === 1 ? "has" : "have"} the same name. Only the name matches, and a name alone doesn't show it's the same person. Ozzie won't combine them.</span></p>}
      {showPeople && <NameLine card={name} lookup={inPeople} openPerson={lookup.openPerson} onAgain={() => lookup.again(name)} />}
      {hardName && <p className="small">{UNCLEAR_NOT_LOOKED_UP}</p>}
      {fields.map(field => {
        const value = card.fields[field];
        const hard = value.state === "unclear" || value.state === "not-readable";
        const id = `card-${card.id}-${field}`;
        const from = source[field];
        const fromMac = from === "read" || from === "read-more";
        const note = onThisDevice(from === "read-more" ? "There's more writing on the card after these words. Check whether any of it belongs to their request, and compare every word with the photo."
          : fromMac && hard && !value.text ? "This Mac couldn't read this clearly. Type what you see on the card."
            : fromMac && hard ? "Ozzie couldn't read this clearly — check it against the card."
              : fromMac ? "Read by this Mac. Compare it with the photo."
                : from === "chosen" && hard ? "This Mac couldn't read that line clearly — check it against the card."
                  : from === "chosen" ? "You put this line here from what this Mac read. Compare it with the photo."
                    : hard ? "You marked this hard to read." : field === "request" ? "Keep their exact words. Don't summarize or fix them." : "");
        const props = {
          id, className: "input", value: value.text, maxLength: LIMIT[field], disabled: busy, autoComplete: "off", spellCheck: false,
          // On a phone the keyboard is asked not to correct what the card says, and capitals only where a name or a
          // request would have them (the Mac's fields are as they were; Android's web view takes the hints it knows).
          ...(onPhone() ? PHONE_KEYBOARD[field] : {}),
          ...(onPhone() && field !== "request" ? { onKeyDown: nextField(inputs.current, field) } : {}),
          "aria-describedby": note ? `${id}-note` : undefined,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            // Said before the edit redraws the page, so a name half typed is never looked up.
            if (field === "name") lookup.onTyping(card.id, true);
            edit(field, e.target.value, hard); onSource(card.id, field, "typed");
          },
          // A typed name is looked up once typing it is done.
          onBlur: field === "name" ? () => lookup.onTyping(card.id, false) : undefined,
        };
        return <div className="cards-field" key={field}>
          <div className="cards-field-top">
            <label htmlFor={id} className="field-l">{LABEL[field]}</label>
            <span className={`cards-tag${card.reviewed ? " is-ok" : ""}`}>{card.reviewed ? "Checked" : "Needs a person to check"}</span>
            {hard && <span className={onPhone() ? "phone-chip is-look" : "badge b-look"}>{!onPhone() && <Icon name="eye" small />}Worth a look</span>}
          </div>
          {field === "request" ? <textarea {...props} rows={3} ref={el => { inputs.current[field] = el; }} /> : <input {...props} ref={el => { inputs.current[field] = el; }} />}
          {/* On a phone its name is the box's own, in one piece: TalkBack read a label of two parts as separate stops. */}
          <label className="confirmation small"><input type="checkbox" checked={hard} disabled={busy} onChange={e => edit(field, value.text, e.target.checked)}
            aria-label={onPhone() ? `${card.label} ${field}: ${HARD_TO_READ}` : undefined} />
            {onPhone() ? <span aria-hidden="true">{HARD_TO_READ}</span>
              : <span><span className="sr-only">{card.label} {field === "request" ? "request" : field}: </span>{HARD_TO_READ}</span>}</label>
          {note && <p className="input-help" id={`${id}-note`}>{note}</p>}
        </div>;
      })}
      {followUp && <section className="cards-followup" aria-labelledby={`card-${card.id}-follow`}>
        <h3 id={`card-${card.id}-follow`} className="bold">Prepared follow-up</h3>
        <p className="small">Suggested because their words ask {followUp.asked === "asked to be contacted" ? "to be contacted" : followUp.asked.replace(/^asked /, "")}. Check that this is what they meant.</p>
        <blockquote className="cards-quote">“{followUp.words}”</blockquote>
        {followUp.details.map(d => <p key={d}>{d}</p>)}
        <p className="bold">Choose who will follow up in your church tools.</p>
        <p className="small">{say("Ozzie won't call, text or email anyone. This goes in the list you copy; nothing is added to Planning Center.")}</p>
      </section>}
      <div className="cr-actions">
        {/* Once checked it stays focusable (marked unavailable, never disabled), so the keyboard isn't dropped, and the app's
            status line says so (accessibility audit S3i, S4). */}
        <button type="button" className={`btn ${onPhone() ? "btn-secondary" : "btn-primary"} btn-sm`} disabled={busy} aria-disabled={card.reviewed || undefined}
          onClick={() => { if (!card.reviewed && checkCard(controller, ticket, card) === "ok") announce(`${card.label} checked.`); }}>
          {card.reviewed ? "Checked" : unclear ? "Looks right — keep the unclear parts marked" : empty ? "Looks right — empty fields are blank on the card" : "Looks right — I checked this card"}</button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => { const id = card.id; if (controller.remove(ticket, id) === "ok") onRemoved(id); }}>
          Remove this card<span className="sr-only"> ({card.label})</span></button>
      </div>
    </div>
  </article>;
}

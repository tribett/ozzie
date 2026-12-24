// Visitor cards on a phone (issue 76; docs/planning/mobile-cards.md, slices 4 and 5): the page in a phone's words, with
// the Mac's left word for word and the iPhone's few sentences of its own; the camera's and Photos' refusals in their own
// sentences; a reading that comes back after its review closed dropped; and the checked list copied through Ozzie's own
// copy on a phone (marked sensitive on Android, on this phone only for ten minutes on an iPhone), the Mac's page copying
// as before. The whole page over a fake `invoke`, the photo screen and the card reader held by explicit promises
// (never a timer). Invented people and fictional cards only.
import { readdirSync, readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";

type Reading = { status: "read"; text: string; unclearLines: number[] };
const invoked: [string, unknown, unknown][] = [];
/** The card readings asked for and not yet answered, oldest first. */
const reads: ((reading: Reading) => void)[] = [];
let readAsked: () => void = () => {};
let copyAnswer: () => Promise<void> = async () => undefined;
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
/** The reply to "Choose card photos" (card_picker.rs `frame`): `count` PNGs, as kind, 4-byte length and bytes. */
const photoReply = (count: number) => {
  const out = new Uint8Array(count * (5 + PNG.length));
  for (let i = 0; i < count; i++) {
    const at = i * (5 + PNG.length);
    out[at] = 1; new DataView(out.buffer).setUint32(at + 1, PNG.length); out.set(PNG, at + 5);
  }
  return out;
};
let photos = 1;
let chooseAnswer: () => Promise<unknown> = async () => photoReply(photos);
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((command: string, args?: unknown, options?: unknown) => {
    invoked.push([command, args instanceof Uint8Array ? "photo" : args, options]);
    if (command === "prepare_card_reader") return Promise.resolve("ready");
    if (command === "choose_card_photos") return chooseAnswer();
    // Held until the test gives the reading back.
    if (command === "read_card_text") return new Promise(resolve => { reads.push(resolve); readAsked(); });
    if (command === "copy_card_list") return copyAnswer();
    return Promise.resolve();
  }),
}));
import { CardReviewController } from "../../src/card-review/controller.js";
import {
  CardsReview, CHOOSE_PHOTOS, CHOOSE_PHOTOS_PHONE, CHOOSING_PHONE, emptyUi, KEPT_BODY, KEPT_BODY_PHONE, KEPT_ENDS, KEPT_ENDS_IPHONE, KEPT_ENDS_PHONE,
  KEPT_PROMISE, KEPT_PROMISE_PHONE, KEPT_TITLE, KeptCards, LEDE, LEDE_PHONE, ON_CLIPBOARD, ON_CLIPBOARD_IPHONE, ON_CLIPBOARD_PHONE, PHOTO_LIMITS,
  HANDWRITING_ANDROID, PHOTO_LIMITS_PHONE, PHOTOS_STAY_PHONE, PHONE_KEYBOARD, pickCards, pickProblem, pickWords, PICK_PROBLEM, PICK_PROBLEM_IPHONE, PICK_PROBLEM_PHONE,
  PREPARING, PREPARING_PHONE, UNREADABLE, UNREADABLE_PHONE, veiledText,
  type CardsUi, type PickProblem,
} from "../src/cards-page.js";
import { keepFieldInSight, roomToType, SETTLE_MS, wayIntoSight } from "../src/card-in-sight.js";
import { CARD_NAMES_NEW, CARD_NAMES_NEW_PHONE } from "../src/card-lookup.js";
import { CARD_NAMES_READ, PEOPLE_BROWSER_PHONE, PEOPLE_ENDS, PEOPLE_READS, PEOPLE_READS_PHONE, PEOPLE_TO_READ } from "../src/people-question.js";
import { MORE_PEOPLE_CARDS_PHONE, MORE_PEOPLE_TO } from "../src/read-more.js";
import { answerReadable, CARDS_POINTER, CARDS_POINTER_PHONE, cardsPointer } from "../src/ask-panel.js";
import { markPhone } from "../src/phone.js";
import type { PeopleAccess } from "../src/people-question.js";

const dom = installFakeDom();
Object.assign(document, { hasFocus: () => true, visibilityState: "visible" });
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 1;
  naturalHeight = 1;
  set src(_url: string) { queueMicrotask(() => this.onload?.()); }
  removeAttribute() {}
}
Object.assign(globalThis, { Image: FakeImage });
const clipboard = vi.fn<(text: string) => Promise<void>>(async () => undefined);
Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText: clipboard }, configurable: true });

const ROOT = { classList: { add: () => {} } };
const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
afterEach(() => {
  markPhone(ROOT, MAC);
  invoked.length = 0; reads.length = 0; readAsked = () => {}; photos = 1; clipboard.mockClear();
  chooseAnswer = async () => photoReply(photos); copyAnswer = async () => undefined;
});

/** Words a phone's card page must never say: the Mac, its window, its own apps and keys, the iPhone's own photo kind. */
const MAC_WORDS = /this Mac|the Mac|Mac's|\bwindow\b|Finder|Universal Clipboard|Command-Q|\bDock\b|iPhone|\bfiles?\b|minimized|Quit/u;
/** ON_CLIPBOARD_IPHONE as an iPhone shows it (owner decision 2026-12-09, item 2). */
const ON_CLIPBOARD_SHOWN_IPHONE = "The list is on this iPhone's clipboard for 10 minutes, or until you copy something else, and isn't passed to your other Apple devices; if your keyboard keeps a clipboard history or syncs it to other devices, it may be there too.";
/**
 * An iPhone's page calls itself "this iPhone", "your iPhone" or "the iPhone" (owner decision 2026-12-09, item 2): only
 * those come out before MAC_WORDS, so any other iPhone, such as the Mac's "(iPhone photos)", still fails. Never "this
 * phone", "your phone" or "the phone" there, but for a card's own phone field ("Card 1: the phone is hard to read."),
 * which is the number on the card and stays as it is.
 */
const ownIPhone = (words: string) => {
  expect(words.replace(/Card \d+: the [^.]* hard to read\./gu, "")).not.toMatch(/\b([Tt]his|[Yy]our|[Tt]he) phone\b/u);
  return words.replace(/\b([Tt]his|[Yy]our|[Tt]he) iPhone\b/gu, "$1 device");
};
const CARD_A = "Name: Riley Thornbury\nPhone: (555) 014-2290\nEmail: riley.t@example.com\n";
const CARD_B = "Name: Jordan Quillfeather\nPhone: (555) 017-3301\n";
const unescape = (html: string) => html.replace(/&#x27;/gu, "'").replace(/&quot;/gu, "\"").replace(/&amp;/gu, "&");
const text = (html: string) => unescape(html.replace(/<[^>]+>/gu, " ")).replace(/\s+/gu, " ");

async function openReview(count: number) {
  let n = 0;
  const controller = new CardReviewController("fictional-test", { foreground: () => true, createURL: () => `blob:fictional-${++n}`, revokeURL() {}, decode: async () => true });
  const ticket = controller.choose(() => {})!;
  expect(await controller.select(ticket, Array.from({ length: count }, (_, i) => new File([PNG], `fictional-${i}.png`, { type: "image/png" })))).toBe("ok");
  return { controller, ticket };
}
const page = (controller: CardReviewController, ticket: number | null, ui: Partial<CardsUi> = {}, lines = {}) => unescape(renderToStaticMarkup(React.createElement(CardsReview, {
  controller, ticket, ui: { ...emptyUi, ...ui }, people: {}, lines, onChoose() {}, onCopy() {}, onDiscard() {}, onSource() {}, onRemoved() {},
})));
const idle = () => new CardReviewController("fictional-test", { foreground: () => true, createURL: () => "blob:x", revokeURL() {}, decode: async () => true });

describe("the Visitor cards page in a phone's words", () => {
  it("says the Mac's words on a Mac, word for word, and none of the phone's", () => {
    const html = page(idle(), null, { recognizer: "preparing" });
    for (const mac of [LEDE, CHOOSE_PHOTOS, PHOTO_LIMITS, PREPARING, KEPT_TITLE, KEPT_PROMISE, KEPT_BODY, ...KEPT_ENDS,
      "If this Mac can read the card text, Ozzie fills in what it reads clearly and marks what it can't. Every field still needs a person to check it."]) {
      expect(html, mac).toContain(mac);
    }
    for (const phone of [LEDE_PHONE, CHOOSE_PHOTOS_PHONE, PHOTO_LIMITS_PHONE, PHOTOS_STAY_PHONE, PREPARING_PHONE, KEPT_PROMISE_PHONE, KEPT_BODY_PHONE, KEPT_ENDS_PHONE[2], HANDWRITING_ANDROID]) {
      expect(html, phone).not.toContain(phone);
    }
    // The Mac's sentences as they always were (the page's own tests pin the rest).
    expect(LEDE).toBe("Choose photos of several cards at once. Each card stays beside its photo while you check it, then you copy the list or discard it.");
    expect(CHOOSE_PHOTOS).toBe("Choose card photos");
    expect(PHOTO_LIMITS).toBe("PNG, JPEG or HEIC (iPhone photos) · up to 8 at a time · 8 MB each");
    expect(PREPARING).toBe("Getting this Mac ready to read cards. The first time can take a minute or two; nothing from your cards is used for this.");
    expect(ON_CLIPBOARD).toBe("The list is on this Mac's clipboard until you copy something else; if you use Universal Clipboard or a clipboard history app, it may be there too.");
    expect(page(idle(), null, { ended: "copied", copied: 1 })).toContain(`This review is closed and nothing from it was kept in Ozzie. ${ON_CLIPBOARD}`);
    expect(page(idle(), null, { recognizer: "not-available" })).toContain("This Mac can't read card text, so please type each card.");
    expect(veiledText(2)).toBe("2 visitor cards are still open, kept in memory only. They're hidden because Ozzie's window was off screen.");
  });

  it("on Android: takes or chooses photos, says a chosen photo is never changed or deleted, and names no Mac", async () => {
    markPhone(ROOT, PIXEL);
    const before = page(idle(), null, { recognizer: "preparing" });
    for (const phone of [LEDE_PHONE, CHOOSE_PHOTOS_PHONE, PHOTO_LIMITS_PHONE, PHOTOS_STAY_PHONE, PREPARING_PHONE, KEPT_PROMISE_PHONE, KEPT_BODY_PHONE,
      ...KEPT_ENDS_PHONE, "Kept on this phone until you discard them",
      "If this phone can read the card text, Ozzie fills in what it reads clearly and marks what it can't. Every field still needs a person to check it.",
      HANDWRITING_ANDROID]) {
      expect(before, phone).toContain(phone);
    }
    expect(text(before)).not.toMatch(MAC_WORDS);
    // Wording proposed by the session (slice 4); the owner sees it before any phone release.
    expect(LEDE_PHONE).toBe("Take or choose photos of several cards at once. Each card stays beside its photo while you check it, then you copy the list or discard it.");
    expect(CHOOSE_PHOTOS_PHONE).toBe("Take or choose card photos");
    expect(PHOTO_LIMITS_PHONE).toBe("Up to 8 at a time · chosen photos up to 8 MB each");
    expect(PHOTOS_STAY_PHONE).toBe("Ozzie only reads the photos you choose and never changes or deletes them. They stay as they were, in your photos and any backups. Photos you take in Ozzie stay in its memory only: they aren't saved to this phone's photos or sent anywhere.");
    expect(PREPARING_PHONE).toBe("Getting this phone ready to read cards. Nothing from your cards is used for this.");
    // The owner's wording (owner decision 2026-12-05): Android's reader reads handwriting poorly.
    expect(HANDWRITING_ANDROID).toBe("This phone reads printed writing best; you may need to type handwritten cards.");
    expect(KEPT_PROMISE_PHONE).toBe("Ozzie saves nothing here, sends none of it to an AI model and adds none of it to Planning Center. Keep the paper cards.");
    expect(KEPT_BODY_PHONE).toBe("These cards stay in Ozzie's memory while it is open, even when you switch apps or go to another page. When you come back to Ozzie or unlock the screen, they wait behind Show the cards. They end when:");
    expect(KEPT_ENDS_PHONE).toEqual([
      "You choose Discard these cards.",
      "Ozzie switches to another church, or you disconnect Planning Center. Ozzie asks first.",
      "You swipe Ozzie away in recent apps, Ozzie is updated, your phone restarts or turns off, Android closes Ozzie to free memory, or Ozzie stops any other way. These don't ask.",
    ]);
    expect(veiledText(1)).toBe("1 visitor card is still open, kept in memory only. It's hidden because you left Ozzie or the screen locked.");
    expect(veiledText(3)).toBe("3 visitor cards are still open, kept in memory only. They're hidden because you left Ozzie or the screen locked.");
    expect(page(idle(), null, { recognizer: "not-available" })).toContain("This phone can't read card text, so please type each card.");
    // A phone that can't read at all says only that: nothing about how well it reads.
    expect(page(idle(), null, { recognizer: "not-available" })).not.toContain(HANDWRITING_ANDROID);
    // After copying: the phone's clipboard, and a keyboard's history.
    const copied = page(idle(), null, { ended: "copied", copied: 2 });
    expect(copied).toContain(ON_CLIPBOARD_PHONE);
    expect(ON_CLIPBOARD_PHONE).toBe("The list is on this phone's clipboard until you copy something else or Android clears it; if your keyboard keeps a clipboard history or syncs it to other devices, it may be there too.");
    expect(text(copied)).not.toMatch(MAC_WORDS);
    // Cards open and read: every line beside the photo and every note says this phone.
    const { controller, ticket } = await openReview(1);
    controller.edit(ticket, { card: 1, field: "name", text: "Riley Thornbury", state: "typed" });
    controller.edit(ticket, { card: 1, field: "phone", text: "", state: "unclear" });
    const open = page(controller, ticket, { reading: { 1: "read" }, source: { 1: { name: "read", phone: "read" } } },
      { 1: [{ line: 0, text: "Name: Riley Thornbury", unclear: false }, { line: -1, text: "Riley", unclear: false, readAs: "email" }] });
    for (const phone of ["What this phone read on the card", "This phone read this as the email. Ozzie kept what you typed there.", "Read by this phone. Compare it with the photo.",
      "This phone couldn't read this clearly. Type what you see on the card."]) {
      expect(open, phone).toContain(phone);
    }
    expect(text(open)).not.toMatch(MAC_WORDS);
    // "the phone" here is the card's own field, never the device (review round 50).
    const readAsPhone = () => page(controller, ticket, { reading: { 1: "read" } }, { 1: [{ line: -1, text: "(555) 014-2290", unclear: false, readAs: "phone" }] });
    markPhone(ROOT, IPHONE);
    expect(readAsPhone()).toContain("This iPhone read this as the phone. Ozzie kept what you typed there.");
    markPhone(ROOT, PIXEL, { width: 1280, height: 800 });
    expect(readAsPhone()).toContain("This tablet read this as the phone. Ozzie kept what you typed there.");
    markPhone(ROOT, PIXEL);
    // While choosing, the screen that opened, never a window.
    const choosing = idle();
    choosing.choose(() => {});
    expect(page(choosing, null)).toContain(CHOOSING_PHONE);
  });

  it("on an iPhone (slice 5): the phone's page, with its own words for the app switcher and the clipboard", async () => {
    markPhone(ROOT, IPHONE);
    const before = page(idle(), null, { recognizer: "preparing" });
    // The phone's words, with "iPhone" wherever they say this, your or the phone (owner decision 2026-12-09, item 2).
    for (const phone of [LEDE_PHONE, CHOOSE_PHOTOS_PHONE, PHOTO_LIMITS_PHONE, KEPT_PROMISE_PHONE, KEPT_BODY_PHONE, KEPT_ENDS_IPHONE[0], KEPT_ENDS_IPHONE[1],
      "Ozzie only reads the photos you choose and never changes or deletes them. They stay as they were, in your photos and any backups. Photos you take in Ozzie stay in its memory only: they aren't saved to this iPhone's photos or sent anywhere.",
      "Getting this iPhone ready to read cards. Nothing from your cards is used for this.",
      "You swipe Ozzie away in the app switcher, Ozzie is updated, your iPhone restarts or turns off, the iPhone closes Ozzie to free memory, or Ozzie stops any other way. These don't ask.",
      "Kept on this iPhone until you discard them",
      "If this iPhone can read the card text, Ozzie fills in what it reads clearly and marks what it can't. Every field still needs a person to check it."]) {
      expect(before, phone).toContain(phone);
    }
    // Android's own words are not on an iPhone.
    expect(before).not.toContain(KEPT_ENDS_PHONE[2]);
    expect(text(before)).not.toMatch(/Android|recent apps/u);
    expect(ownIPhone(text(before))).not.toMatch(MAC_WORDS);
    // Wording proposed by the session (slice 5); the owner sees it before any iPhone release.
    expect(KEPT_ENDS_IPHONE).toEqual([
      "You choose Discard these cards.",
      "Ozzie switches to another church, or you disconnect Planning Center. Ozzie asks first.",
      "You swipe Ozzie away in the app switcher, Ozzie is updated, your phone restarts or turns off, the phone closes Ozzie to free memory, or Ozzie stops any other way. These don't ask.",
    ]);
    const copied = page(idle(), null, { ended: "copied", copied: 2 });
    expect(copied).toContain(ON_CLIPBOARD_SHOWN_IPHONE);
    expect(copied).not.toContain(ON_CLIPBOARD_PHONE);
    expect(ON_CLIPBOARD_IPHONE).toBe("The list is on this phone's clipboard for 10 minutes, or until you copy something else, and isn't passed to your other Apple devices; if your keyboard keeps a clipboard history or syncs it to other devices, it may be there too.");
    expect(ownIPhone(text(copied))).not.toMatch(MAC_WORDS);
    expect(text(copied)).not.toContain("Android");
    // Cards open and read: this iPhone, as Android says this phone.
    const { controller, ticket } = await openReview(1);
    controller.edit(ticket, { card: 1, field: "phone", text: "", state: "unclear" });
    const open = page(controller, ticket, { reading: { 1: "read" }, source: { 1: { name: "read", phone: "read" } } }, { 1: [{ line: 0, text: "Name: Riley Thornbury", unclear: false }] });
    for (const phone of ["What this iPhone read on the card", "Read by this iPhone. Compare it with the photo.", "This iPhone couldn't read this clearly. Type what you see on the card."]) {
      expect(open, phone).toContain(phone);
    }
    expect(ownIPhone(text(open))).not.toMatch(MAC_WORDS);
  });

  it("every device reads visitor cards, and Ask points to this device's page", () => {
    expect(cardsPointer()).toBe(CARDS_POINTER);
    markPhone(ROOT, IPHONE);
    expect(cardsPointer()).toBe("Visitor cards are read on this iPhone, on the Visitor cards page: take or choose the photos there and check each card against its photo. Ozzie sends nothing from them to an AI model and adds nothing to Planning Center.");
    markPhone(ROOT, PIXEL);
    expect(cardsPointer()).toBe(CARDS_POINTER_PHONE);
    expect(CARDS_POINTER_PHONE).toBe("Visitor cards are read on this phone, on the Visitor cards page: take or choose the photos there and check each card against its photo. Ozzie sends nothing from them to an AI model and adds nothing to Planning Center.");
  });

  it("looking the names up: Android's People sheet, Read more and the new-read notice leave out the Mac's To line", () => {
    expect(PEOPLE_READS).toBe(`${PEOPLE_TO_READ} ${CARD_NAMES_READ} Allowing it starts nothing else: room bookings, follow-ups and group meetings are read only if you turn them on in Settings.`);
    expect(PEOPLE_READS_PHONE).toBe(`${CARD_NAMES_READ} Allowing it starts nothing else: room bookings, follow-ups and group meetings are read only if you turn them on in Settings.`);
    // Planning Center's page opens in a sheet over Ozzie, or in the browser where there is none (the sign-in sheet, 2026-12-10).
    expect(PEOPLE_BROWSER_PHONE).toBe("Planning Center's sign-in page didn't open. Press the button again. If nothing happens, choose a default browser in your phone's settings.");
    expect(PEOPLE_ENDS.browser).toContain("System Settings");
    expect(MORE_PEOPLE_TO).toContain("fills in To on a note");
    expect(MORE_PEOPLE_CARDS_PHONE).toBe(`With People, Ozzie also looks up the names on visitor cards. ${CARD_NAMES_READ}`);
    expect(CARD_NAMES_NEW).toContain("that also stops filling in To on notes, adding people to open roles");
    // And it says what Ozzie sends, not what reaches an AI: the phone's assistant can see the screen when asked (privacy
    // review of the phone apps, M3).
    expect(CARD_NAMES_NEW_PHONE).toBe(CARD_NAMES_NEW.replace("filling in To on notes, ", "").replace("nothing goes to an AI,", "Ozzie sends nothing to an AI,"));
    expect(CARD_NAMES_NEW_PHONE).toContain("Only the name goes, and only to Planning Center: nothing is added there, Ozzie sends nothing to an AI, and nothing is kept after the cards end.");
    for (const phone of [PEOPLE_READS_PHONE, PEOPLE_BROWSER_PHONE, MORE_PEOPLE_CARDS_PHONE, CARD_NAMES_NEW_PHONE]) {
      expect(phone).not.toMatch(/Mail or Messages|fill(?:s|ing)? in To|this Mac|System Settings/u);
    }
  });
});

describe("why a phone refused the photos, in its own sentences", () => {
  it("the Mac's sentences are unchanged and a phone's own codes never reach a Mac", () => {
    expect(PICK_PROBLEM).toEqual({
      "not-a-photo": "That isn't a photo Ozzie can read. Choose a PNG, JPEG or HEIC (iPhone photos) picture of each card.",
      "too-large": "That photo is over 8 MB. Choose photos of 8 MB or less: PNG, JPEG or HEIC (iPhone photos).",
      "too-many-pixels": "That photo is larger than Ozzie can read (over 40 megapixels). On an iPhone, take a new photo of the card at the usual size, or take a screenshot of the photo.",
      "too-much-together": "Those photos are over 24 MB together. Choose fewer at a time.",
      "too-many": "That's more than 8 photos. Choose up to 8 at a time.",
      unreadable: UNREADABLE,
      unavailable: "The window for choosing photos couldn't open. Try again.",
    });
    expect(UNREADABLE).toBe("Those photos couldn't be opened. Choose PNG, JPEG or HEIC (iPhone photos): up to 8 at a time, 8 MB each.");
    // Unknown on a Mac, so the Mac's unreadable sentence, as before.
    for (const code of ["camera-off", "no-camera", "something-else", 7]) expect(pickProblem(code, false)).toBe("unreadable");
    for (const code of Object.keys(PICK_PROBLEM)) expect(pickWords(pickProblem(code, false), false)).toBe(PICK_PROBLEM[code as keyof typeof PICK_PROBLEM]);
  });

  it("each phone code has its sentence, plain and naming no Mac", () => {
    expect(PICK_PROBLEM_PHONE).toEqual({
      "not-a-photo": "That isn't a photo Ozzie can read. Choose JPEG, PNG or HEIC photos of the cards, or take photos of them in Ozzie.",
      "too-large": "That photo is over 8 MB. Choose photos of 8 MB or less, or take photos of the cards in Ozzie.",
      "too-many-pixels": "That photo is larger than Ozzie can read (over 40 megapixels). Take a photo of the card in Ozzie, or choose a smaller photo.",
      "too-much-together": "Those photos are over 24 MB together. Choose fewer at a time.",
      "too-many": "That's more than 8 photos. Choose up to 8 at a time.",
      unreadable: "Ozzie couldn't open one of those photos, so none were added. Your photos haven't changed. Try again, or choose other photos.",
      unavailable: "Taking or choosing photos didn't work just now. Try again.",
      "camera-off": "The camera wasn't allowed, so no photos were taken. To use it, press Take or choose card photos, then Take photos of cards, and allow the camera when Android asks. Or choose the card photos from Photos.",
      "no-camera": "The camera couldn't be used. If camera access is turned off on this phone, turn it on and try again. Or choose the card photos from Photos.",
      busy: "Ozzie is still busy with the last photos. Try again in a moment.",
    });
    expect(UNREADABLE_PHONE).toBe(PICK_PROBLEM_PHONE.unreadable);
    for (const [code, words] of Object.entries(PICK_PROBLEM_PHONE)) {
      expect(pickProblem(code, true)).toBe(code);
      expect(pickWords(code as PickProblem, true, true)).toBe(words);
      expect(words, code).not.toMatch(MAC_WORDS);
    }
    expect(pickProblem("Riley Thornbury", true)).toBe("unreadable");
    // The page draws them: a refusal after the screen closed.
    markPhone(ROOT, PIXEL);
    for (const code of ["camera-off", "no-camera", "busy", "unreadable"] as const) {
      expect(page(idle(), null, { refused: code })).toContain(`<p role="alert" class="problem">${PICK_PROBLEM_PHONE[code]}</p>`);
    }
  });

  it("an iPhone says the same, except where to allow the camera: the phone's Settings, since it never asks twice", () => {
    expect(PICK_PROBLEM_IPHONE).toEqual({
      ...PICK_PROBLEM_PHONE,
      "camera-off": "The camera isn't allowed for Ozzie, so no photos were taken. To use it, turn on Camera for Ozzie in this phone's Settings, then press Take or choose card photos again. Or choose the card photos from Photos.",
    });
    for (const [code, words] of Object.entries(PICK_PROBLEM_IPHONE)) {
      expect(pickWords(code as PickProblem, true, false)).toBe(words);
      expect(words, code).not.toMatch(MAC_WORDS);
      expect(words, code).not.toContain("Android");
    }
    // Android's are unchanged.
    expect(pickWords("camera-off", true, true)).toBe(PICK_PROBLEM_PHONE["camera-off"]);
    // Shown on an iPhone, "this iPhone" where they say this phone (owner decision 2026-12-09, item 2).
    markPhone(ROOT, IPHONE);
    const shown = {
      "camera-off": "The camera isn't allowed for Ozzie, so no photos were taken. To use it, turn on Camera for Ozzie in this iPhone's Settings, then press Take or choose card photos again. Or choose the card photos from Photos.",
      "no-camera": "The camera couldn't be used. If camera access is turned off on this iPhone, turn it on and try again. Or choose the card photos from Photos.",
      busy: PICK_PROBLEM_IPHONE.busy,
      unreadable: PICK_PROBLEM_IPHONE.unreadable,
    } as const;
    for (const code of ["camera-off", "no-camera", "busy", "unreadable"] as const) {
      expect(page(idle(), null, { refused: code })).toContain(`<p role="alert" class="problem">${shown[code]}</p>`);
    }
  });

  it("a choice already under way is said on a phone, and stays silent on a Mac, where its window is in front", async () => {
    for (const phone of [false, true]) {
      const controller = idle();
      const refused: PickProblem[] = [];
      pickCards(controller, () => Promise.reject("busy"), () => {}, p => { refused.push(p); }, phone);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(refused, String(phone)).toEqual(phone ? ["busy"] : []);
      expect(controller.status).not.toBe("choosing");
    }
    // The camera's two codes on a phone.
    for (const code of ["camera-off", "no-camera"] as const) {
      const refused: PickProblem[] = [];
      pickCards(idle(), () => Promise.reject(code), () => {}, p => { refused.push(p); }, true);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(refused).toEqual([code]);
    }
  });
});

const noAccess: PeopleAccess = { start: async () => undefined, status: async () => null, cancel: async () => undefined };
const settle = async () => { const { act } = await import("react"); for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
/** The props React gave the element with `attribute` = `value`. */
function propsOf(attribute: string, value: string) {
  const all = (n: { childNodes: unknown[] }): unknown[] => [n, ...n.childNodes.flatMap(c => all(c as { childNodes: unknown[] }))];
  const el = all(dom.root as unknown as { childNodes: unknown[] })
    .find(n => (n as { getAttribute?: (a: string) => string | null }).getAttribute?.(attribute) === value);
  const key = el ? Object.keys(el).find(k => k.startsWith("__reactProps$")) : undefined;
  if (!key) throw new Error(`nothing with ${attribute}="${value}"`);
  return (el as Record<string, { value?: string }>)[key]!;
}
const buttonStarting = (label: string) => {
  const all = (n: { childNodes: unknown[] }): unknown[] => [n, ...n.childNodes.flatMap(c => all(c as { childNodes: unknown[] }))];
  return all(dom.root as unknown as { childNodes: unknown[] })
    .find(n => (n as { tagName?: string }).tagName === "BUTTON" && String((n as { textContent?: string }).textContent).startsWith(label)) as never;
};

async function mounted(run: (act: (f: () => Promise<void>) => Promise<void>) => Promise<void>) {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.root as unknown as Element);
  try {
    await act(async () => {
      root.render(React.createElement(KeptCards, {
        check: null, example: false, inUse: "1001", disconnected: false, access: "not-allowed", shown: true, onScreen: true, peopleAccess: noAccess,
      }));
    });
    await run(async f => { await act(f); });
  } finally {
    await act(async () => { root.unmount(); });
  }
}

describe("on Android, the whole page", () => {
  it.each([PIXEL, IPHONE, MAC])("binds the photo to its original choice on $userAgent", async device => {
    markPhone(ROOT, device);
    await mounted(async act => {
      const asked = new Promise<void>(resolve => { readAsked = resolve; });
      await act(async () => { dom.press(dom.button(device === MAC ? CHOOSE_PHOTOS : CHOOSE_PHOTOS_PHONE)!); await asked; });
      const pick = invoked.find(([c]) => c === "choose_card_photos")![1] as { choice: number };
      expect(pick).toEqual({ choice: expect.any(Number) });
      expect(invoked.find(([c]) => c === "read_card_text")![2]).toEqual({ headers: { "x-card-choice": String(pick.choice) } });
    });
  });

  it.each(["dispose", "retry"])("does not construct a File for a late implicit reply after %s", async end => {
    markPhone(ROOT, PIXEL);
    const controller = idle();
    let made = 0;
    vi.stubGlobal("File", class extends File { constructor(...args: ConstructorParameters<typeof File>) { super(...args); made++; } });
    try {
      const ticket = pickCards(controller, async () => new Uint8Array([0xff, ...photoReply(1)]), vi.fn(), vi.fn());
      if (end === "dispose") controller.dispose();
      else { controller.discard(ticket!); controller.choose(() => {}); }
      await Promise.resolve();
      expect(made).toBe(0);
    } finally { vi.unstubAllGlobals(); }
  });

  it("a late refusal cannot warn the next choice", async () => {
    const controller = idle();
    const refused = vi.fn();
    const ticket = pickCards(controller, async () => { throw "camera-off"; }, vi.fn(), refused, true);
    controller.discard(ticket!);
    controller.choose(() => {});
    await Promise.resolve();
    expect(refused).not.toHaveBeenCalled();
  });

  it.each([1, 2])("removing Card %i during the first read releases its photo and leaves the other copyable", async removed => {
    markPhone(ROOT, PIXEL);
    chooseAnswer = async () => new Uint8Array([0xff, ...photoReply(2)]);
    const select = vi.spyOn(CardReviewController.prototype, "select");
    try {
      await mounted(async act => {
        const asked = new Promise<void>(resolve => { readAsked = resolve; });
        await act(async () => { dom.press(dom.button(CHOOSE_PHOTOS_PHONE)!); await asked; });
        await act(async () => { dom.press(dom.button("Show the cards")!); });
        const queue = select.mock.calls[0]![1];
        expect(queue[0]).toBeNull();
        expect(queue[1]).toBeInstanceOf(File);
        await act(async () => { dom.press(dom.button(`Remove this card (Card ${removed})`)!); });
        expect(queue[removed - 1]).toBeNull();
        const remaining = removed === 1 ? 2 : 1;
        expect(propsOf("id", `card-${remaining}-t`)).toMatchObject({ children: `Card ${remaining}` });
        expect(dom.seen()).toContain(removed === 1
          ? "Reading card 2 on this phone… 1 card open for checking."
          : "Reading card 1 of 1 on this phone…");
        if (removed === 1) await act(async () => { reads[0]!({ status: "read", text: CARD_A, unclearLines: [0] }); });
        await act(async () => { reads.at(-1)!({ status: "read", text: CARD_B, unclearLines: [] }); });
        expect(reads).toHaveLength(removed === 1 ? 2 : 1);
        expect(dom.seen()).toContain("1 card open for checking.");
        expect(dom.seen()).not.toContain("Riley Thornbury");
        await act(async () => { dom.press(buttonStarting("Looks right")); });
        const copy = dom.button("Copy the reviewed list")!;
        expect(copy.hasAttribute("disabled")).toBe(false);
        await act(async () => { dom.press(copy); });
        expect(dom.seen()).toContain("Copied 1 card.");
        // Start over, then remove the last card before its reading comes back.
        chooseAnswer = async () => photoReply(1);
        await act(async () => { dom.press(dom.button(CHOOSE_PHOTOS_PHONE)!); });
        await act(async () => { dom.press(dom.button("Remove this card (Card 1)")!); });
        await act(async () => { reads.at(-1)!({ status: "read", text: CARD_A, unclearLines: [] }); });
        expect(dom.seen()).toContain("This review is closed and nothing from it was kept.");
        expect(dom.button("Copy the reviewed list")).toBeNull();
      });
    } finally { select.mockRestore(); }
  });

  it("drops a reading that comes back after its review closed, even with a new review open by then", async () => {
    markPhone(ROOT, PIXEL);
    await mounted(async act => {
      photos = 2;
      let asked = new Promise<void>(resolve => { readAsked = resolve; });
      await act(async () => { dom.press(dom.button(CHOOSE_PHOTOS_PHONE)!); await asked; });
      await settle();
      expect(dom.seen()).toContain("Reading card 1 of 2 on this phone…");
      // The photo went as base64 text, as Android's web view needs (review M3).
      expect(invoked.find(([c]) => c === "read_card_text")![1]).toEqual({ image: Buffer.from(PNG).toString("base64") });
      // The person discards the cards while card 1 is still being read.
      await act(async () => { dom.press(dom.button("Discard these cards")!); });
      await act(async () => { dom.press(dom.button("Yes, discard them")!); });
      await settle();
      const first = invoked.find(([c]) => c === "choose_card_photos")![1];
      expect(first).toEqual({ choice: expect.any(Number) });
      expect(invoked.find(([c]) => c === "cancel_card_reading")![1]).toEqual(first);
      expect(dom.seen()).toContain("Discarded. Nothing from these cards was kept. Take or choose the photos again to start over.");
      // A new review, its own card held too.
      photos = 1;
      asked = new Promise<void>(resolve => { readAsked = resolve; });
      await act(async () => { dom.press(dom.button(CHOOSE_PHOTOS_PHONE)!); await asked; });
      await settle();
      expect(invoked.filter(([c]) => c === "choose_card_photos")[1]![1]).not.toEqual(first);
      expect(reads).toHaveLength(2);
      // The closed review's answer arrives now: nothing of it shows, and the new card is untouched.
      await act(async () => { reads[0]!({ status: "read", text: CARD_A, unclearLines: [] }); });
      await settle();
      expect(dom.seen()).not.toContain("Riley Thornbury");
      expect(propsOf("id", "card-1-name").value).toBe("");
      // No second card of the closed review is asked for.
      expect(invoked.filter(([c]) => c === "read_card_text")).toHaveLength(2);
      // The new review's own answer fills it.
      await act(async () => { reads[1]!({ status: "read", text: CARD_B, unclearLines: [] }); });
      await settle();
      expect(propsOf("id", "card-1-name").value).toBe("Jordan Quillfeather");
      expect(dom.seen()).not.toContain("Riley Thornbury");
    });
  });

  it.each([false, true])("typing a handwritten card (issue 81, implicit %s): the photos come back with the keyboard on the first one, the lines no one could read are folded, and the keyboard's next key goes on through the fields", async implicit => {
    if (implicit) chooseAnswer = async () => new Uint8Array([0xff, ...photoReply(1)]);
    markPhone(ROOT, PIXEL);
    const proto = Object.getPrototypeOf(dom.root) as { focus?: () => void };
    const before = proto.focus;
    const went: string[] = [];
    proto.focus = function (this: { getAttribute(a: string): string | null }) { went.push(this.getAttribute("id") ?? this.getAttribute("alt") ?? "?"); };
    try {
      await mounted(async act => {
        const asked = new Promise<void>(resolve => { readAsked = resolve; });
        await act(async () => { dom.press(dom.button(CHOOSE_PHOTOS_PHONE)!); await asked; });
        await settle();
        if (implicit) await act(async () => { dom.press(dom.button("Show the cards")!); });
        expect(went).toEqual(["Card 1 photo"]);
        await act(async () => { reads.at(-1)!({ status: "read", text: "VOsmsrg&VOe", unclearLines: [0] }); });
        await settle();
        const all = (n: { childNodes: unknown[] }): { tagName?: string; textContent?: string; getAttribute?: (a: string) => string | null }[] => [n as never, ...n.childNodes.flatMap(c => all(c as { childNodes: unknown[] }))];
        const details = all(dom.root as never).filter(n => n.tagName === "DETAILS" && n.getAttribute?.("class")?.includes("cards-read"));
        expect(details).toHaveLength(1);
        expect(details[0]!.textContent).toContain("What this phone read on the card");
        const key = (field: string, over: object = {}) => {
          let stopped = false;
          (propsOf("id", `card-1-${field}`) as unknown as { onKeyDown?: (e: unknown) => void }).onKeyDown?.({ key: "Enter", nativeEvent: { isComposing: false }, preventDefault: () => { stopped = true; }, ...over });
          return stopped;
        };
        went.length = 0;
        expect([key("name"), key("phone"), key("email")]).toEqual([true, true, true]);
        expect(went).toEqual(["card-1-phone", "card-1-email", "card-1-request"]);
        // A word still being composed (or the Enter that ends it, as Safari sends it), any other key, and a request's own new line are the keyboard's.
        expect([key("name", { nativeEvent: { isComposing: true } }), key("name", { nativeEvent: { isComposing: false, keyCode: 229 } }), key("name", { key: "a" }), key("request")])
          .toEqual([false, false, false, false]);
        expect(went).toHaveLength(3);
      });
    } finally { if (before) proto.focus = before; else delete proto.focus; }
  });

  it("copies the checked list through Ozzie's own sensitive copy, never the web view's clipboard", async () => {
    markPhone(ROOT, PIXEL);
    await mounted(async act => {
      const asked = new Promise<void>(resolve => { readAsked = resolve; });
      await act(async () => { dom.press(dom.button(CHOOSE_PHOTOS_PHONE)!); await asked; });
      await act(async () => { reads[0]!({ status: "read", text: CARD_B, unclearLines: [] }); });
      await settle();
      await act(async () => { dom.press(buttonStarting("Looks right")); });
      await settle();
      // The phone's clipboard refuses once: nothing is discarded, and it says so.
      copyAnswer = () => Promise.reject("failed");
      await act(async () => { dom.press(dom.button("Copy the reviewed list")!); });
      await settle();
      expect(dom.seen()).toContain("The list couldn't be copied. Nothing was discarded; try again.");
      expect(dom.seen()).toContain("Jordan Quillfeather");
      copyAnswer = async () => undefined;
      await act(async () => { dom.press(dom.button("Copy the reviewed list")!); });
      await settle();
      const copies = invoked.filter(([c]) => c === "copy_card_list").map(([, a]) => (a as { text: string }).text);
      expect(copies).toHaveLength(2);
      expect(copies[1]).toContain("Name: Jordan Quillfeather");
      expect(clipboard).not.toHaveBeenCalled();
      expect(dom.seen()).toContain(ON_CLIPBOARD_PHONE);
      expect(dom.seen()).not.toContain("Jordan Quillfeather");
    });
  });

  it("on an iPhone: the photo goes as its bytes, and the list through Ozzie's own copy, never the web view's clipboard", async () => {
    markPhone(ROOT, IPHONE);
    await mounted(async act => {
      const asked = new Promise<void>(resolve => { readAsked = resolve; });
      await act(async () => { dom.press(dom.button(CHOOSE_PHOTOS_PHONE)!); await asked; });
      // An iPhone's web view hands Ozzie a raw body, as the Mac's does: no base64 text.
      expect(invoked.find(([c]) => c === "read_card_text")![1]).toBe("photo");
      await act(async () => { reads[0]!({ status: "read", text: CARD_B, unclearLines: [] }); });
      await settle();
      await act(async () => { dom.press(buttonStarting("Looks right")); });
      await act(async () => { dom.press(dom.button("Copy the reviewed list")!); });
      await settle();
      const copies = invoked.filter(([c]) => c === "copy_card_list").map(([, a]) => (a as { text: string }).text);
      expect(copies).toHaveLength(1);
      expect(copies[0]).toContain("Name: Jordan Quillfeather");
      expect(clipboard).not.toHaveBeenCalled();
      expect(dom.seen()).toContain(ON_CLIPBOARD_SHOWN_IPHONE);
    });
  });

  it("the Mac's page copies as it always has, and never asks for the phone's copy", async () => {
    await mounted(async act => {
      const asked = new Promise<void>(resolve => { readAsked = resolve; });
      await act(async () => { dom.press(dom.button(CHOOSE_PHOTOS)!); await asked; });
      await act(async () => { reads[0]!({ status: "read", text: CARD_B, unclearLines: [] }); });
      await settle();
      await act(async () => { dom.press(buttonStarting("Looks right")); });
      await act(async () => { dom.press(dom.button("Copy the reviewed list")!); });
      await settle();
      expect(clipboard).toHaveBeenCalledTimes(1);
      expect(clipboard.mock.calls[0]![0]).toContain("Name: Jordan Quillfeather");
      expect(invoked.map(([c]) => c)).not.toContain("copy_card_list");
      expect(invoked.find(([c]) => c === "read_card_text")![1]).toBe("photo");
      expect(dom.seen()).toContain(ON_CLIPBOARD);
    });
  });
});

describe("what a phone's keyboard and autofill are offered (slice 4 review L2)", () => {
  it("a phone's card fields ask the keyboard not to correct them; the Mac's fields are as they were", async () => {
    const { controller, ticket } = await openReview(1);
    const mac = page(controller, ticket);
    expect(mac).not.toMatch(/autocorrect|autocapitalize/u);
    expect(mac.match(/<(?:input|textarea) [^>]*id="card-1-(?:name|phone|email|request)"[^>]*>/gu)!.every(f => f.includes('autoComplete="off"') || f.includes('autocomplete="off"'))).toBe(true);
    markPhone(ROOT, PIXEL);
    const phone = page(controller, ticket);
    const field = (name: string) => phone.match(new RegExp(`<(?:input|textarea) [^>]*id="card-1-${name}"[^>]*>`, "u"))![0];
    expect(field("name")).toMatch(/autoCorrect="off"[^>]*autoCapitalize="words"|autocorrect="off"[^>]*autocapitalize="words"/u);
    expect(field("phone")).toMatch(/autoCapitalize="none"|autocapitalize="none"/u);
    expect(field("email")).toMatch(/autoCapitalize="none"|autocapitalize="none"/u);
    expect(field("request")).toMatch(/autoCapitalize="sentences"|autocapitalize="sentences"/u);
    for (const f of ["name", "phone", "email", "request"]) expect(field(f)).toMatch(/spellCheck="false"|spellcheck="false"/u);
    expect(PHONE_KEYBOARD).toEqual({
      name: { autoCorrect: "off", autoCapitalize: "words", enterKeyHint: "next" }, phone: { autoCorrect: "off", autoCapitalize: "none", inputMode: "tel", enterKeyHint: "next" },
      email: { autoCorrect: "off", autoCapitalize: "none", inputMode: "email", enterKeyHint: "next" }, request: { autoCorrect: "off", autoCapitalize: "sentences" },
    });
    // A handwritten card is typed by hand (issue 81): the number keys for a phone, and no such hint on the Mac.
    expect(field("phone")).toMatch(/inputMode="tel"/iu);
    expect(field("email")).toMatch(/inputMode="email"/iu);
    expect(mac).not.toMatch(/inputmode|enterkeyhint/iu);
    // The box's own name, whole, on a phone (TalkBack read two parts as two stops); the Mac's label is as it was.
    expect(phone).toContain('aria-label="Card 1 phone: Hard to read on the card"');
    expect(phone).toContain('<span aria-hidden="true">Hard to read on the card</span>');
    expect(mac).not.toContain('aria-label="Card 1 phone');
  });

  /** A page with one card: its photo 200px high, the page from 55, the tabs' top at 508, the keyboard's at 588. */
  const phoneCss = readFileSync(new URL("../src/phone-pages.css", import.meta.url), "utf8");
  const answerLines = Number(phoneCss.match(/\.ask-panel \.ask-scroll \{[^}]*min-height: calc\((\d+)lh \+ 28px\)/u)?.[1] ?? 0);
  const typingPage = () => {
    const heard = new Map<string, (e?: unknown) => void>(), seenHeard = new Map<string, (e?: unknown) => void>(), moved: number[] = [];
    const on = (to: Map<string, (e?: unknown) => void>) => ({
      // Element scroll events reach the window only during capture.
      addEventListener: (type: string, f: () => void, options?: AddEventListenerOptions) => {
        if (to !== heard || type !== "scroll" || options?.capture) to.set(type, f);
      },
      removeEventListener: (type: string, f: () => void, options?: EventListenerOptions) => {
        if (to.get(type) === f && (to !== heard || type !== "scroll" || options?.capture)) to.delete(type);
      },
    });
    const box = (top: number, bottom: number) => ({ top, bottom, height: bottom - top });
    const at = { field: box(534, 582), tabs: box(508, 588), page: box(55, 588), photo: 200, pane: ".main", header: 0,
      line: 24, send: 48, short: false, readOnly: false, type: "text", following: 0, editable: "", chosen: true, other: false };
    const seen = { ...on(seenHeard), offsetTop: 0, height: 588 };
    // The web view can scroll the document independently of the pane.
    const window = { innerHeight: 588, scrollY: 0, scrollTo: vi.fn(), frameHeight: 0 };
    const rect = ({ top, bottom }: ReturnType<typeof box>) => box(top - window.scrollY, bottom - window.scrollY);
    const style = new Map<string, string>();
    const item = { dataset: {} as Record<string, string>, querySelector: () => ({ getBoundingClientRect: () => box(0, at.photo) }),
      style: { setProperty: (k: string, v: string) => { style.set(k, v); }, removeProperty: (k: string) => { style.delete(k); } } };
    const part = {};
    // The page moves as it would: what the helper scrolls by, the field moves by.
    const paneStyle = new Map<string, string>();
    const pixels = (name: string) => parseFloat(paneStyle.get(name) ?? "0");
    // A short sheet grows from the bottom. Ask fills its panel with answers above the composer.
    // In both, the last control and bottom padding set the actual end of the scroll range.
    const layout = () => {
      const ask = at.pane === ".ask-panel", sheet = at.pane === ".phone-sheet";
      const height = at.editable === "textarea" ? Math.min(at.field.height, pixels("--typing-room") || Infinity) : at.field.height;
      // Ask has a 6px gap, Send, border and padding, bottom margin and panel padding after the question.
      const after = (at.chosen ? 600 : at.following) + pixels("--keyboard") + (ask ? 6 + at.send + 11 + 12 + 16 : sheet ? 20 : 112);
      const bottom = at.page.bottom;
      const start = ask ? Math.max(at.page.top, pixels("--viewport-top")) : at.page.top;
      const top = at.short ? Math.max(start, bottom - after - height - 100) : start;
      // Between grabber/header and composer, keep the answers' minimum even when the panel must scroll.
      const answers = Math.max(28 + answerLines * at.line, bottom - top - 15 - 61 - 8 - 11 - height - after);
      const y = ask ? top + 15 + 61 + answers + 8 + 11 :
        at.short ? top + 100 : at.field.top + main.scrollTop;
      const limit = Math.max(0, y + height + after - bottom);
      const fieldTop = y - Math.min(main.scrollTop, limit);
      return { answers, pane: box(top, bottom), field: box(fieldTop, fieldTop + height), limit };
    };
    const move = (by: number) => {
      const next = Math.max(0, Math.min(layout().limit, main.scrollTop + by));
      const delta = next - main.scrollTop;
      main.scrollTop = next;
      at.field = box(at.field.top - delta, at.field.bottom - delta);
      return delta;
    };
    const main = {
      scrollTop: 600, matches: (s: string) => s === at.pane, children: [part], getBoundingClientRect: () => rect(layout().pane),
      querySelector: (s: string) => s === ".phone-top" ? { getBoundingClientRect: () => rect(box(0, at.header)) } : null,
      style: { setProperty: (k: string, v: string) => { paneStyle.set(k, v); }, removeProperty: (k: string) => { paneStyle.delete(k); } },
      scrollBy: ({ top }: { top: number }) => { moved.push(move(top)); },
    };
    const closest = (s: string) => s === ".cards-item" ? item : s.split(", ").includes(at.pane) ? main : null;
    const activeElement = {
      style: { paddingBlock: "" },
      get type() { return at.editable === "textarea" ? "textarea" : at.type; },
      matches: (s: string) => {
        if (s === ".cards-field .input") return at.chosen;
        if (s.includes(":read-write")) return (at.chosen || !!at.editable) && !at.readOnly;
        if (at.editable === "textarea") return s.split(", ").includes("textarea") && !s.startsWith(".cards-item");
        if (at.editable === "input") return s.startsWith("input");
        return at.other && s === ".cards-item :is(input, textarea, select, button, summary, .cr-img):focus-visible";
      },
      closest, getBoundingClientRect: () => rect(layout().field),
    };
    const getComputedStyle = () => {
      const ask = at.pane === ".ask-panel";
      const padding = activeElement.style.paddingBlock || (ask ? "0px" : "12px"), border = ask ? "0px" : "1px";
      return { lineHeight: (ask ? at.field.height / 2 : at.line) + "px", paddingTop: padding, paddingBottom: padding,
        borderTopWidth: border, borderBottomWidth: border };
    };
    const documentElement = { get clientHeight() { return window.frameHeight || window.innerHeight; } };
    const page = Object.assign(window, on(heard), { getComputedStyle, visualViewport: seen,
      document: { activeElement, documentElement, querySelector: () => ({ getBoundingClientRect: () => rect(at.tabs) }) } });
    const tell = (type: string, where = heard) => { where.get(type)!(); vi.advanceTimersByTime(SETTLE_MS); };
    const watched = { of: new Set<unknown>(), changed: () => undefined as void };
    vi.stubGlobal("ResizeObserver", class {
      constructor(f: () => void) { watched.changed = () => { f(); vi.advanceTimersByTime(SETTLE_MS); }; }
      observe(what: unknown) { watched.of.add(what); }
      disconnect() { watched.of.clear(); }
    });
    const swipe = (type = "touchmove") => heard.get(type)!({ target: { closest: (s: string) => s === ".cr-img, textarea" ? {} : closest(s) } });
    const scroll = (by: number, delayed = false) => {
      move(by);
      if (!delayed) heard.get("scroll")!({ target: main });
      vi.advanceTimersByTime(SETTLE_MS);
    };
    return { main, layout, paneStyle, swipe, move, scroll, heard, seenHeard, moved, at, seen, item, style, page, part, watched, box, tell, stop: keepFieldInSight(page as unknown as Window) };
  };
  const typingTest = (f: (t: ReturnType<typeof typingPage>) => void) => () => {
    vi.useFakeTimers();
    try { f(typingPage()); } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
  };

  it("what is being typed in is kept between the photo and the tabs, and a person's own scroll is left alone", typingTest(t => {
    t.heard.get("focusin")!();
    expect(t.moved).toEqual([]);
    vi.advanceTimersByTime(SETTLE_MS);
    expect(t.moved).toEqual([86]);
    expect(t.item.dataset).toEqual({ typing: "beside" });
    // Already whole between the two: left where it is. Behind the photo: brought out.
    t.tell("focusin");
    expect(t.moved).toEqual([86]);
    t.at.field = t.box(240, 288); t.tell("focusin");
    expect(t.moved).toEqual([86, -35]);
    // The page above it changed while it is typed in.
    expect([...t.watched.of]).toEqual([t.part]);
    t.at.field = t.box(215, 263); t.watched.changed();
    expect(t.moved).toEqual([86, -35, -60]);
    // A finger scrolled: left there, whatever changes, until the keyboard takes more room or a field is chosen.
    t.swipe(); t.scroll(-259);
    t.watched.changed(); t.tell("scroll", t.seenHeard);
    t.page.innerHeight = 924; t.seen.height = 924; t.tell("resize"); t.tell("resize", t.seenHeard);
    expect(t.moved).toHaveLength(3);
    t.page.innerHeight = 588; t.seen.height = 588; t.heard.get("resize")!(); t.tell("resize", t.seenHeard);
    expect(t.moved).toEqual([86, -35, -60, 86]);
    t.heard.get("focusin")!(); t.swipe("wheel"); t.scroll(-86);
    expect(t.moved).toHaveLength(4);
    // Nothing being typed in: nothing pinned over the page for what a screen reader or a switch goes to next.
    t.at.chosen = false; t.tell("focusout");
    expect([t.item.dataset, t.style.size, t.watched.of.size, t.moved.length]).toEqual([{}, 0, 0, 4]);
    t.at.chosen = true; t.heard.get("focusin")!(); t.stop(); vi.advanceTimersByTime(SETTLE_MS);
    expect(t.moved).toHaveLength(4);
    expect([t.heard.size, t.seenHeard.size]).toEqual([0, 0]);
  }));

  it("a keyboard over the page (a newer web view, an iPhone) leaves the field in sight, the photo giving way where both don't fit", typingTest(t => {
    // On its side: the page keeps its 390px, 150 of them seen.
    t.page.innerHeight = 390; t.at.page = t.box(0, 390); t.at.tabs = t.box(310, 390); t.at.photo = 133; t.at.field = t.box(209, 257); t.seen.height = 150;
    t.tell("resize", t.seenHeard);
    expect(t.item.dataset).toEqual({ typing: "alone" });
    expect(t.at.field).toEqual(t.box(90, 138));
    expect(t.paneStyle.get("--typing-room")).toBe("126px");
    // What is seen moved down the page, with no field newly chosen: the field goes where it shows.
    t.seen.offsetTop = 100; t.tell("scroll", t.seenHeard);
    expect(t.at.field).toEqual(t.box(112, 160));
    // The keyboard put away with the field still chosen: the photo is back, and doesn't cover the field.
    t.seen.offsetTop = 0; t.seen.height = 390; t.tell("resize", t.seenHeard);
    expect(t.item.dataset).toEqual({ typing: "beside" });
    expect(t.at.field).toEqual(t.box(153, 201));
  }));

  it("a finger scrolling only the photo, or inside a request, doesn't leave the field to it; after the page's own scroll the photo never goes over the field", typingTest(t => {
    t.tell("focusin");
    t.seenHeard.get("scroll")!(); vi.advanceTimersByTime(20);
    t.swipe();
    t.heard.get("scroll")!({ target: { matches: () => false } });
    t.at.field = t.box(200, 248); vi.advanceTimersByTime(SETTLE_MS - 20);
    expect(t.at.field).toEqual(t.box(275, 323));
    // The delayed scroll event from our own correction is not a swipe.
    t.scroll(0);
    t.at.field = t.box(200, 248); t.watched.changed();
    expect(t.at.field).toEqual(t.box(275, 323));
    // The very same touch on a short photo or a request at its end moves the page.
    t.swipe(); t.scroll(75);
    expect([t.at.field, t.item.dataset]).toEqual([t.box(200, 248), { typing: "alone" }]);
    t.scroll(-100);
    expect([t.at.field, t.item.dataset]).toEqual([t.box(300, 348), { typing: "beside" }]);
  }));

  it.each(["textarea", "text", "time", "date"])("a saved note, read-only field or picker (%s) leaves the sheet alone", type => typingTest(t => {
    Object.assign(t.at, { pane: ".phone-sheet", chosen: false, editable: type === "textarea" ? type : "input",
      type, readOnly: type === "textarea" || type === "text" });
    t.seen.height = 190; t.tell("focusin");
    expect(t.moved).toEqual([]);
    expect(t.paneStyle.size).toBe(0);
  })());

  it("tapping the same draft after a swipe recovers a clipped box but leaves a visible caret tap alone", typingTest(t => {
    Object.assign(t.at, { pane: ".phone-sheet", chosen: false, editable: "textarea", page: t.box(24, 533), field: t.box(235, 476), following: 100 });
    t.page.innerHeight = t.seen.height = 533; t.tell("focusin");
    const tap = () => {
      t.heard.get("click")?.({ target: t.page.document.activeElement });
      vi.advanceTimersByTime(SETTLE_MS);
    };
    t.swipe(); t.scroll(-55); tap();
    expect(t.moved).toEqual([]); // Still visible, even within the usual 12px gap.
    t.swipe(); t.scroll(-117);
    expect(t.layout().field).toEqual(t.box(407, 648));
    tap();
    expect(t.layout().field).toEqual(t.box(280, 521));
    // A fresh swipe before the tap settles takes precedence.
    t.swipe(); t.scroll(-100);
    t.heard.get("click")!({ target: t.page.document.activeElement });
    t.swipe(); t.scroll(-10);
    expect(t.layout().field).toEqual(t.box(390, 631));
  }));

  it("a tap recovers the clipped draft even before the swipe's scroll event arrives", typingTest(t => {
    Object.assign(t.at, { pane: ".phone-sheet", chosen: false, editable: "textarea", field: t.box(300, 540) });
    t.tell("focusin");
    t.swipe(); t.move(-100);
    t.heard.get("click")!({ target: t.page.document.activeElement });
    t.heard.get("scroll")!({ target: t.main });
    vi.advanceTimersByTime(SETTLE_MS);
    expect(t.layout().field.bottom).toBe(576);
  }));

  it("a pending keyboard correction leaves a sheet where a finger moved it even before scroll is delivered", typingTest(t => {
    Object.assign(t.at, { pane: ".phone-sheet", chosen: false, editable: "input", field: t.box(200, 248) });
    t.heard.get("resize")!();
    t.swipe(); t.scroll(-400, true);
    expect(t.at.field).toEqual(t.box(600, 648));
    t.seen.height = 400; t.tell("resize", t.seenHeard);
    expect(t.at.field).toEqual(t.box(340, 388));
    t.swipe(); t.scroll(-40);
    t.seen.height = 450; t.tell("resize", t.seenHeard);
    expect(t.paneStyle.get("--keyboard")).toBe("138px");
    expect(t.paneStyle.get("--typing-room")).toBe("371px");
    t.seen.height = 588; t.tell("resize", t.seenHeard);
    expect(t.paneStyle.size).toBe(0);
    expect(t.at.field).toEqual(t.box(380, 428));
  }));

  it("a resized Android window at 200% text fits the Request above the tabs until the keyboard closes", typingTest(t => {
    Object.assign(t.at, { editable: "textarea", page: t.box(0, 290), tabs: t.box(162, 290), field: t.box(210, 364) });
    t.page.innerHeight = t.seen.height = 290; t.tell("resize");
    expect(t.page.scrollTo).not.toHaveBeenCalled();
    expect(t.paneStyle.has("--keyboard")).toBe(false);
    expect(t.layout().field).toEqual(t.box(12, 150));
    t.at.page = t.box(0, 924); t.at.tabs = t.box(796, 924);
    t.page.innerHeight = t.seen.height = 924; t.tell("resize");
    expect(t.layout().field.height).toBe(154);
    expect(t.paneStyle.size).toBe(0);
  }));

  it.each([108, 104, 102, 100])("keeps the whole 200% Settings line above a sideways keyboard in a %ipx window", height => typingTest(t => {
    Object.assign(t.at, { chosen: false, editable: "input", line: 44, header: 56, tabs: t.box(0, 0), page: t.box(0, height) });
    t.page.innerHeight = t.seen.height = height;
    const input = t.page.document.activeElement, field = () => t.box(t.at.field.top, t.at.field.top + (input.style.paddingBlock ? 48 : 70));
    input.getBoundingClientRect = field;
    t.at.field = t.box(68, 138);
    t.tell("resize");
    expect(input.style.paddingBlock).toBe("0px");
    // Below 104px only the edges of the 48px touch target can be covered, never its centered 44px line.
    const inset = height < 104 ? 2 : 0;
    expect(field().top + inset).toBeGreaterThanOrEqual(56);
    expect(field().bottom - inset).toBeLessThanOrEqual(height);
    t.page.innerHeight = 588; t.seen.height = 588; t.at.page = t.box(0, 588);
    t.tell("resize");
    expect(input.style.paddingBlock).toBe("");
  })());

  it("keeps the whole 200% Settings line when a sideways window shrinks by a pixel, from 101px to 100px", typingTest(t => {
    Object.assign(t.at, { chosen: false, editable: "input", line: 44, header: 56, tabs: t.box(0, 0), page: t.box(0, 101) });
    t.page.innerHeight = t.seen.height = 101;
    const input = t.page.document.activeElement, field = () => t.box(t.at.field.top, t.at.field.top + (input.style.paddingBlock ? 48 : 70));
    input.getBoundingClientRect = field;
    t.at.field = t.box(68, 138);
    t.tell("resize");
    expect(field().bottom - 1.5).toBeLessThanOrEqual(101);
    t.page.innerHeight = t.seen.height = 100; t.at.page = t.box(0, 100);
    t.tell("resize");
    // Half a pixel more of the touch target's edge goes under the keyboard, never the centered 44px line.
    expect(field().top + 2).toBeGreaterThanOrEqual(56);
    expect(field().bottom - 2).toBeLessThanOrEqual(100);
  }));

  it("a nine-row draft at 200% keeps a whole line, then gets its padding and gaps back", typingTest(t => {
    Object.assign(t.at, { pane: ".phone-sheet", chosen: false, editable: "textarea", line: 48, field: t.box(321, 321 + 9 * 48 + 26) });
    for (const height of [108, 88, 190]) {
      t.at.page = t.box(24, height);
      t.page.innerHeight = t.seen.height = height; t.tell("resize");
      const { field } = t.layout(), style = t.page.getComputedStyle();
      expect(field.height - 2 - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)).toBeGreaterThanOrEqual(48);
      expect(field.top).toBeGreaterThanOrEqual(24);
      expect(field.bottom).toBeLessThanOrEqual(height);
    }
    expect(t.layout().field).toEqual(t.box(36, 178));
    expect(t.page.getComputedStyle().paddingTop).toBe("12px");
  }));

  it("a sheet shows the whole note as the keyboard opens, then its top in the Pixel landscape case", typingTest(t => {
    Object.assign(t.at, { pane: ".phone-sheet", chosen: false, editable: "textarea", page: t.box(24, 588), field: t.box(321, 563) });
    t.tell("focusin");
    expect(t.moved).toEqual([]); // The tabs are behind the sheet.
    t.page.innerHeight = t.seen.height = 500; t.at.page = t.box(24, 500); t.tell("resize");
    expect(t.at.field).toEqual(t.box(246, 488));
    t.at.field = t.box(321, 563); t.page.innerHeight = t.seen.height = 190; t.at.page = t.box(24, 190); t.tell("resize");
    expect(t.layout().field).toEqual(t.box(36, 178));
    expect(t.paneStyle.get("--typing-room")).toBe("142px");
    t.swipe(); t.scroll(-100); t.tell("scroll", t.seenHeard);
    t.page.innerHeight = t.seen.height = 220; t.at.page = t.box(24, 220); t.tell("resize");
    expect(t.layout().field).toEqual(t.box(136, 308));
    t.tell("focusin");
    expect(t.layout().field).toEqual(t.box(36, 208));
  }));

  it("a short sheet grows above the keyboard and returns to its own height after a swipe", typingTest(t => {
    Object.assign(t.at, { pane: ".phone-sheet", short: true, chosen: false, editable: "textarea", page: t.box(24, 588), field: t.box(326, 568) });
    t.main.scrollTop = 0;
    t.seen.height = 190; t.tell("resize", t.seenHeard);
    expect(t.layout().field).toEqual(t.box(36, 178));
    t.swipe(); t.scroll(-100);
    t.seen.height = 588; t.tell("resize", t.seenHeard);
    expect(t.layout().field).toEqual(t.box(326, 568));
    expect(t.layout().limit).toBe(0);
  }));

  it("an answer can be read only with the question and some of its reply in sight", () => {
    const at = (top: number, bottom: number) => ({ top, bottom });
    // Seen on the emulator, sideways with the keyboard up: the question ends at 103 of 108 and its reply starts at 115.
    expect(answerReadable([at(12, 108), at(12, 100)], at(60, 103), at(24, 400), null)).toBe(false);
    // Upright with the keyboard up.
    expect(answerReadable([at(60, 533), at(136, 380)], at(170, 194), at(148, 600), null)).toBe(true);
    // All of a short reply is enough, its question above the edge isn't, nor what an iPhone's keyboard covers.
    expect(answerReadable([at(60, 533), at(136, 240)], at(170, 194), at(148, 230), null)).toBe(true);
    expect(answerReadable([at(60, 533), at(136, 380)], at(130, 154), at(118, 600), null)).toBe(false);
    expect(answerReadable([at(60, 800), at(136, 700)], at(170, 194), at(148, 600), { offsetTop: 0, height: 240 })).toBe(false);
  });

  it.each([
    { phone: "iPhone", window: 390, top: 220, height: 130, line: 24, question: 48, send: 48 },
    { phone: "Android", window: 108, top: 0, height: 108, line: 48, question: 88, send: 62 },
  ])("sideways Ask on $phone keeps readable answers, the question in sight and Ask within reach", ({ window, top, height, line, question, send }) => typingTest(t => {
    Object.assign(t.at, { pane: ".ask-panel", chosen: false, editable: "textarea", page: t.box(12, window), field: t.box(0, question), line, send });
    t.main.scrollTop = 0;
    t.page.innerHeight = window; t.seen.height = height; t.seen.offsetTop = top;
    t.tell("resize", t.seenHeard);
    expect(t.layout().answers - 28).toBeGreaterThanOrEqual(3 * line);
    expect(t.layout().field.top).toBeGreaterThanOrEqual(Math.max(12, top));
    expect(t.layout().field.bottom).toBeLessThanOrEqual(top + height);
    expect(t.layout().field.height).toBe(top ? 48 : 72);
    t.swipe(); t.scroll(t.layout().field.bottom + 6 + send - (top + height));
    t.tell("scroll", t.seenHeard);
    const button = t.layout().field.bottom + 6;
    expect(button).toBeGreaterThanOrEqual(Math.max(12, top));
    expect(button + send).toBeLessThanOrEqual(top + height);
    if (top) {
      t.seen.offsetTop = 180; t.tell("scroll", t.seenHeard);
      expect(t.layout().pane.top).toBe(180);
      expect(t.paneStyle.get("--keyboard")).toBe("80px");
    }
    t.at.page = t.box(12, 588); t.page.innerHeight = t.seen.height = 588; t.seen.offsetTop = 0; t.tell("resize", t.seenHeard);
    expect(t.layout().pane.top).toBe(12);
    expect(t.layout().limit).toBe(0);
    expect(t.paneStyle.size).toBe(0);
  })());

  it("Ask measures again when only a document scroll follows the iPhone's delayed return (issue 188)", typingTest(t => {
    Object.assign(t.at, { pane: ".ask-panel", chosen: false, editable: "textarea", page: t.box(86, 874), field: t.box(0, 49) });
    t.main.scrollTop = 0;
    t.page.frameHeight = 874; t.page.innerHeight = t.seen.height = 478;
    t.page.scrollY = t.seen.offsetTop = 396;
    t.tell("focusin");
    expect(t.page.scrollTo.mock.calls).toEqual([[0, 0]]);
    expect(t.paneStyle.get("--viewport-top")).toBe("396px");

    t.page.scrollY = t.seen.offsetTop = 0; t.page.innerHeight = 874;
    t.heard.get("scroll")!({ target: t.page.document });
    vi.advanceTimersByTime(SETTLE_MS);
    expect(t.paneStyle.get("--keyboard")).toBe("396px");
    expect(t.paneStyle.get("--viewport-top")).toBe("0px");
    const { field } = t.layout();
    expect(field.height).toBe(49);
    expect(field.top).toBeGreaterThanOrEqual(98);
    expect(field.bottom).toBeLessThanOrEqual(466);
    expect(t.page.scrollTo).toHaveBeenCalledTimes(1);
  }));

  it("an iPhone that still reports a short window after restoration keeps the sheet field whole (issue 188)", typingTest(t => {
    Object.assign(t.at, { pane: ".phone-sheet", chosen: false, editable: "textarea", page: t.box(86, 874), field: t.box(740, 828) });
    t.main.scrollTop = 0;
    t.page.frameHeight = 874; t.page.innerHeight = t.seen.height = 478;
    t.page.scrollY = t.seen.offsetTop = 396;
    t.tell("focusin");
    t.page.scrollY = t.seen.offsetTop = 0;
    t.tell("scroll", t.seenHeard);
    expect(t.paneStyle.get("--keyboard")).toBe("396px");
    expect(t.layout().field).toEqual(t.box(378, 466));
  }));

  it("a tall sheet textarea fits the room after the iPhone puts the document back (issue 188)", typingTest(t => {
    Object.assign(t.at, { pane: ".phone-sheet", chosen: false, editable: "textarea", page: t.box(86, 874), field: t.box(350, 850) });
    t.main.scrollTop = 0;
    t.page.frameHeight = 874; t.page.innerHeight = t.seen.height = 478;
    t.page.scrollY = t.seen.offsetTop = 396;
    t.tell("focusin");
    expect(t.page.scrollTo.mock.calls).toEqual([[0, 0]]);
    t.page.scrollY = t.seen.offsetTop = 0; t.page.innerHeight = 874;
    t.tell("scroll", t.seenHeard);
    expect(t.paneStyle.get("--typing-room")).toBe("368px");
    expect(t.layout().field).toEqual(t.box(98, 466));
  }));

  it("an iPhone still reporting the old scroll position gets only one follow-up measurement (issue 188)", typingTest(t => {
    t.page.frameHeight = 874; t.page.innerHeight = t.seen.height = 478;
    t.page.scrollY = t.seen.offsetTop = 396;
    t.tell("focusin");
    vi.advanceTimersByTime(SETTLE_MS);
    expect(t.page.scrollTo.mock.calls).toEqual([[0, 0]]);
    expect(vi.getTimerCount()).toBe(0);
  }));

  it.each([
    { pane: ".phone-sheet", inner: 478, offset: 396, height: 478, keyboard: "396px" },
    { pane: ".main", inner: 590, offset: 284, height: 505, keyboard: "369px" },
    { pane: ".ask-panel", inner: 478, offset: 396, height: 478, keyboard: "396px" },
  ])("an iPhone restores the frame once and keeps the whole field in sight in $pane (issue 188)", ({ pane, inner, offset, height, keyboard }) => typingTest(t => {
    Object.assign(t.at, { pane, chosen: false, editable: pane === ".main" ? "input" : "textarea",
      page: t.box(86, 874), field: pane === ".phone-sheet" ? t.box(761, 849) : t.box(800, 849), tabs: t.box(794, 874), header: 110 });
    t.main.scrollTop = 0;
    t.page.frameHeight = 874; t.page.innerHeight = inner; t.seen.height = height;
    t.page.scrollY = t.seen.offsetTop = offset;
    t.tell("focusin");
    expect(t.page.scrollTo.mock.calls).toEqual([[0, 0]]);
    // Before the web view reports the restored frame, the visible bottom on the draft page is 789.
    if (pane === ".main") expect(t.paneStyle.get("--keyboard")).toBe("85px");

    t.page.scrollY = t.seen.offsetTop = 0; t.page.innerHeight = 874;
    t.tell("scroll", t.seenHeard);
    expect(t.page.scrollTo).toHaveBeenCalledTimes(1);
    expect(t.paneStyle.get("--keyboard")).toBe(keyboard);
    if (pane === ".ask-panel") expect(t.paneStyle.get("--viewport-top")).toBe("0px");
    const { field } = t.layout();
    expect(field.height).toBe(pane === ".phone-sheet" ? 88 : 49);
    expect(field.top).toBeGreaterThanOrEqual(pane === ".main" ? 122 : 98);
    expect(field.bottom).toBeLessThanOrEqual(height - 12);
    if (pane === ".phone-sheet") expect(field).toEqual(t.box(378, 466));
  })());

  it.each([".phone-sheet", ".main"])("an overlay keyboard leaves scroll space in %s on an iPhone", pane => typingTest(t => {
    Object.assign(t.at, { pane, chosen: false, editable: pane === ".main" ? "input" : "textarea", page: t.box(24, 588), field: t.box(500, 548), header: 80 });
    t.seen.height = 190; t.seen.offsetTop = 40; t.tell("resize", t.seenHeard);
    expect(t.at.field).toEqual(t.box(170, 218));
    expect(t.paneStyle.get("--keyboard")).toBe("358px");
    expect(t.page.scrollTo).not.toHaveBeenCalled();
    t.at.following = 300; t.at.field = t.box(0, 48); t.tell("scroll", t.seenHeard);
    expect(t.at.field.top).toBe(pane === ".main" ? 92 : 52);
    t.at.editable = ""; t.tell("focusout");
    expect(t.paneStyle.size).toBe(0);
  })());

  it("what is seen of the page moved down it (an iPhone's keyboard): the photo is pinned where it shows", typingTest(t => {
    t.page.innerHeight = 844; t.at.page = t.box(55, 844); t.at.tabs = t.box(844, 844); t.seen.offsetTop = 310; t.seen.height = 400; t.at.field = t.box(415, 463);
    t.tell("focusin");
    expect([t.item.dataset, t.style.get("--card-pin"), t.at.field]).toEqual([{ typing: "beside" }, "263px", t.box(530, 578)]);
  }));

  it("a card's other controls, come to with a keyboard, come out from under the tabs with nothing pinned", typingTest(t => {
    t.at.chosen = false; t.at.other = true; t.at.field = t.box(510, 542); t.tell("focusin");
    expect([t.at.field, t.item.dataset, t.watched.of.size]).toEqual([t.box(464, 496), {}, 0]);
    // One a finger pressed isn't moved.
    t.at.other = false; t.at.field = t.box(510, 542); t.tell("focusin");
    expect(t.at.field).toEqual(t.box(510, 542));
    // Even a focus-visible button is not a field being typed in.
    t.at.other = true; t.page.scrollY = t.seen.offsetTop = 284; t.tell("focusin");
    expect(t.page.scrollTo).not.toHaveBeenCalled();
  }));

  it("zoom keeps the person's document panning while the pane can still make room (issue 188)", typingTest(t => {
    Object.assign(t.at, { chosen: false, editable: "input" });
    Object.assign(t.seen, { scale: 2 });
    t.page.frameHeight = 874; t.page.innerHeight = 590; t.seen.height = 505;
    t.page.scrollY = t.seen.offsetTop = 284;
    t.tell("focusin");
    expect(t.page.scrollTo).not.toHaveBeenCalled();
    expect(t.paneStyle.get("--keyboard")).toBe("85px");
    Object.assign(t.seen, { scale: 1 }); t.tell("scroll", t.seenHeard);
    expect(t.page.scrollTo.mock.calls).toEqual([[0, 0]]);
  }));

  it("the room to type in is under the photo only where the whole field fits there, and a field too tall for any room shows its top", () => {
    const page = { top: 55, bottom: 588 };
    expect(roomToType(48, { page, seen: page, tabs: 508, photo: 200 })).toEqual({ top: 275, bottom: 496, pinned: true });
    expect(roomToType(48, { page, seen: { top: 0, bottom: 320 }, tabs: 508, photo: 200 })).toEqual({ top: 67, bottom: 308, pinned: false });
    // A request at 200% text, three lines of it: whole without the photo, so without it.
    expect(roomToType(154, { page: { top: 0, bottom: 390 }, seen: { top: 0, bottom: 280 }, tabs: 310, photo: 133 })).toEqual({ top: 12, bottom: 268, pinned: false });
    expect(wayIntoSight({ top: 400, bottom: 600 }, { top: 331, bottom: 431 })).toBe(81);
    expect(wayIntoSight({ top: 300, bottom: 500 }, { top: 331, bottom: 431 })).toBe(-19);
    expect(wayIntoSight({ top: 331, bottom: 431 }, { top: 331, bottom: 431 })).toBe(0);
    // Seen on the emulator (issue 163): a 48 high box between a page's title and a sideways keyboard, 52 apart.
    expect(wayIntoSight({ top: 68, bottom: 116 }, { top: 68, bottom: 96 })).toBe(10);
    expect(wayIntoSight({ top: 58, bottom: 106 }, { top: 68, bottom: 96 })).toBe(0);
  });

  it("no page asks for an account password: the only masked fields are the private calendar and list links", () => {
    const dir = new URL("../src/", import.meta.url);
    const sources = readdirSync(dir).filter(f => /\.tsx?$/u.test(f)).map(f => [f, readFileSync(new URL(f, dir), "utf8")] as const);
    expect(sources.filter(([, s]) => /(?:current|new)-password|autoComplete="username"/u.test(s)).map(([f]) => f)).toEqual([]);
    expect(sources.flatMap(([f, s]) => (s.match(/type="password"/gu) ?? []).map(() => f)).sort()).toEqual(["calendar-settings.tsx", "church-link-form.tsx"]);
  });
});

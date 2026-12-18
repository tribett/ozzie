import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { CardReviewController } from "../../src/card-review/controller.js";
import type { CardView, FieldName } from "../../../core/src/card-review/lifecycle.js";
import { readLines, reviewedList, type ReadLine } from "../../../core/src/card-fields.js";
import {
  bindKeep, cardPhotoFiles, CardsReview, checkCard, DISCARD_ASK, emptyUi, escapeCloses, keptImages, KEPT_BODY, KEPT_ENDS, KEPT_MORE, KEPT_PROMISE, KEPT_TITLE, listFor, lookFirst, pickCards, PICK_PROBLEM, placeLine,
  readCardsLocally, readingFor, SHOW_CARDS, veiledText, type CardsUi, type CardTextResult, type FieldSource, type ReadState, type ShownLine,
} from "../src/cards-page.js";

// Invented people and synthetic printed-card text only. No real card or photo is used.
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
/** The Mac's reply to "Choose card photos" (src-tauri/src/card_picker.rs `frame`): kind, 4-byte length, bytes. */
const frameOf = (...photos: [number, Uint8Array][]) => {
  const out = new Uint8Array(photos.reduce((n, [, b]) => n + 5 + b.byteLength, 0));
  let at = 0;
  for (const [kind, bytes] of photos) {
    out[at] = kind; new DataView(out.buffer).setUint32(at + 1, bytes.byteLength); out.set(bytes, at + 5); at += 5 + bytes.byteLength;
  }
  return out;
};
const people = { "511": "Riley Thornbury", "512": "Sam Whitcombe" };
const CARD_A = "Name: Riley Thornbury\nPhone: (555) 014-2290\nEmail: riley.t@example.com\n\nPrayer request: Please pray for my\nnew job starting Monday.\n";
const CARD_B = "Name: Jordan Quillfeather\nPhone: 555 O1Z 77\nEmail:\n\nHow can we pray for you?\nFor my mom, who is in the hospital.\n";
/** No email line at all: nothing is suggested for it. */
const CARD_C = "Name: Jordan Quillfeather\nPhone: 555 O1Z 77\n\nHow can we pray for you?\nFor my mom, who is in the hospital.\n";

async function openReview(count: number) {
  const revoked: string[] = [];
  let n = 0;
  const controller = new CardReviewController("fictional-test", {
    foreground: () => true, createURL: () => `blob:fictional-${++n}`, revokeURL: url => { revoked.push(url); }, decode: async () => true,
  });
  const ticket = controller.choose(() => {})!;
  const files = Array.from({ length: count }, (_, i) => new File([PNG], `fictional-${i}.png`, { type: "image/png" }));
  expect(await controller.select(ticket, files)).toBe("ok");
  return { controller, ticket, files, revoked };
}
const cardsOf = (c: CardReviewController) => { let cards: CardView[] = []; c.render(v => { cards = [...v.cards]; }); return cards; };
const fieldsOf = (card: CardView) => Object.fromEntries((["name", "phone", "email", "request"] as const).map(f => [f, { text: card.fields[f].text, state: card.fields[f].state }]));

async function readWith(texts: (CardTextResult | Error)[], count = texts.length, edited: (id: number, field: FieldName) => boolean = () => false) {
  const review = await openReview(count);
  const states: Record<number, ReadState> = {};
  const suggested: Record<number, Partial<Record<string, FieldSource>>> = {};
  const lines: Record<number, readonly ShownLine[]> = {};
  let recognizer = "unknown";
  const pending = [...review.files] as (File | null)[];
  let i = 0;
  await readCardsLocally({
    controller: review.controller, ticket: review.ticket, files: pending, live: () => review.controller.status === "active", edited,
    read: async image => { expect(image.byteLength).toBe(PNG.byteLength); const r = texts[i++]!; if (r instanceof Error) throw r; return r; },
    onState: (id, s) => { states[id] = s; }, onSuggested: (id, f) => { suggested[id] = f; }, onRead: (id, l) => { lines[id] = l; },
    onRecognizer: r => { recognizer = r; },
  });
  return { ...review, states, suggested, lines, recognizer, pending };
}

describe("reading visitor cards on this Mac", () => {
  it.each(["closed", "removed", "removed during recognition"])("drops a card %s across a wait", async when => {
    const { controller, ticket, files } = await openReview(2);
    const seen: number[] = [];
    const read = vi.fn(async () => {
      if (when === "removed during recognition") controller.remove(ticket, 1);
      return { status: "read" as const, text: CARD_A, unclearLines: [] };
    });
    let resume!: (bytes: ArrayBuffer) => void;
    vi.spyOn(files[0]!, "arrayBuffer").mockImplementation(() => new Promise(resolve => { resume = resolve; }));
    const run = readCardsLocally({
      controller, ticket, files, read, live: () => controller.status === "active", edited: () => false,
      onState() {}, onSuggested() {}, onRead: id => seen.push(id), onRecognizer() {},
    });
    if (when === "closed") controller.discard(ticket);
    if (when === "removed") controller.remove(ticket, 1);
    resume(PNG.buffer);
    await run;
    expect(read).toHaveBeenCalledTimes(when === "closed" ? 0 : when === "removed" ? 1 : 2);
    expect(seen).toEqual(when === "closed" ? [] : [2]);
  });

  it("fills what was read cleanly, flags what wasn't, and lets go of each photo's file once read", async () => {
    const { controller, states, suggested, recognizer, pending } = await readWith([{ status: "read", text: CARD_A, unclearLines: [] }, { status: "read", text: CARD_B, unclearLines: [] }]);
    const [a, b] = cardsOf(controller);
    expect(fieldsOf(a!)).toEqual({
      name: { text: "Riley Thornbury", state: "typed" }, phone: { text: "(555) 014-2290", state: "typed" },
      email: { text: "riley.t@example.com", state: "typed" }, request: { text: "Please pray for my\nnew job starting Monday.", state: "typed" },
    });
    expect(fieldsOf(b!)).toEqual({
      name: { text: "Jordan Quillfeather", state: "typed" }, phone: { text: "", state: "unclear" },
      email: { text: "", state: "unclear" }, request: { text: "For my mom, who is in the hospital.", state: "typed" },
    });
    expect(a!.reviewed || b!.reviewed).toBe(false);
    expect(states).toEqual({ 1: "read", 2: "read" });
    expect(suggested).toEqual({ 1: { name: "read", phone: "read", email: "read", request: "read" }, 2: { name: "read", phone: "read", email: "read", request: "read" } });
    expect(recognizer).toBe("available");
    expect(pending).toEqual([null, null]);
  });

  it("falling back to typing skips a removed waiting card", async () => {
    const { controller, ticket, files } = await openReview(3);
    const states: Record<number, ReadState> = {};
    await readCardsLocally({
      controller, ticket, files, live: () => controller.status === "active", edited: () => false,
      read: async () => { controller.remove(ticket, 2); return { status: "not-available" }; },
      onState: (id, state) => { states[id] = state; }, onSuggested() {}, onRead() {}, onRecognizer() {},
    });
    expect(states).toEqual({ 1: "by-hand", 3: "by-hand" });
    expect(files).toEqual([null, null, null]);
  });

  it("when this Mac can't read card text, leaves every field empty for typing", async () => {
    const { controller, states, recognizer, pending } = await readWith([{ status: "not-available" }], 2);
    expect(recognizer).toBe("not-available");
    expect(states).toEqual({ 1: "by-hand", 2: "by-hand" });
    for (const card of cardsOf(controller)) for (const f of Object.values(fieldsOf(card))) expect(f).toEqual({ text: "", state: "unreviewed" });
    expect(pending).toEqual([null, null]);
  });

  it("a card the reader fails on is left for typing; the others still read", async () => {
    const { controller, states } = await readWith([new Error("closed reason only"), { status: "read", text: CARD_A, unclearLines: [] }]);
    expect(states).toEqual({ 1: "failed", 2: "read" });
    expect(cardsOf(controller)[0]!.fields.name.state).toBe("unreviewed");
    // The reader's "unreadable" (a photo that decodes to nothing) is the same: left for typing, said on the card.
    const unreadable = await readWith([Object.assign(new Error("unreadable"), {}), { status: "read", text: CARD_A, unclearLines: [] }]);
    expect(unreadable.states).toEqual({ 1: "failed", 2: "read" });
    const html = renderToStaticMarkup(React.createElement(CardsReview, {
      controller: unreadable.controller, ticket: unreadable.ticket, ui: { ...emptyUi, reading: unreadable.states }, people, lines: {}, onChoose() {}, onCopy() {}, onDiscard() {}, onSource() {}, onRemoved() {},
    }));
    expect(html).toContain("This card couldn&#x27;t be read. Please type it.");
    // The reader's "too-many-pixels" is the same on a card: left for typing, in the card's own words, never the pick problem.
    const pixels = await readWith([Object.assign(new Error("too-many-pixels"), {}), { status: "read", text: CARD_A, unclearLines: [] }]);
    expect(pixels.states).toEqual({ 1: "failed", 2: "read" });
    const pixelsHtml = renderToStaticMarkup(React.createElement(CardsReview, {
      controller: pixels.controller, ticket: pixels.ticket, ui: { ...emptyUi, reading: pixels.states }, people, lines: {}, onChoose() {}, onCopy() {}, onDiscard() {}, onSource() {}, onRemoved() {},
    }));
    expect(pixelsHtml).toContain("This card couldn&#x27;t be read. Please type it.");
    expect(pixelsHtml).not.toContain("megapixels");
  });

  it("a line this Mac couldn't read clearly keeps its words only as a flagged suggestion to check", async () => {
    // CARD_A's lines: 0 name, 1 phone, 2 email, 3 blank, 4-5 request.
    const { controller, ticket, suggested } = await readWith([{ status: "read", text: CARD_A, unclearLines: [1, 5] }]);
    const [card] = cardsOf(controller);
    expect(fieldsOf(card!)).toEqual({
      name: { text: "Riley Thornbury", state: "typed" }, phone: { text: "(555) 014-2290", state: "unclear" },
      email: { text: "riley.t@example.com", state: "typed" }, request: { text: "Please pray for my\nnew job starting Monday.", state: "unclear" },
    });
    expect(suggested).toEqual({ 1: { name: "read", phone: "read", email: "read", request: "read" } });
    // Checking the card keeps them marked unclear in the copied list unless the person clears the mark.
    checkCard(controller, ticket, card!);
    expect(listFor(controller).text).toContain("Phone: (555) 014-2290 (unclear on the card, worth a look)");
  });

  it("a reading without well-formed unclear lines is not trusted: the card is left for typing", async () => {
    const odd = [undefined, null, "1", [-1], [1.5], ["1"]] as unknown as number[][];
    const { controller, states } = await readWith(odd.map(unclearLines => ({ status: "read", text: CARD_A, unclearLines })));
    expect(Object.values(states)).toEqual(Array(odd.length).fill("failed"));
    for (const card of cardsOf(controller)) expect(card.fields.name.state).toBe("unreviewed");
  });

  it("never reads over a field the person edited since the card appeared: their words stay, and what this Mac read for it is there to choose", async () => {
    const { controller, ticket, files } = await openReview(1);
    const pending = [...files] as (File | null)[];
    // The reading is held until the test lets it come back (no timers).
    let started!: () => void;
    const reading = new Promise<void>(resolve => { started = resolve; });
    let release!: (r: CardTextResult) => void;
    const typed = new Set<FieldName>();
    const suggested: Record<number, Partial<Record<FieldName, FieldSource>>> = {};
    let lines: readonly ShownLine[] = [];
    const run = readCardsLocally({
      controller, ticket, files: pending, live: () => controller.status === "active", edited: (id, field) => id === 1 && typed.has(field),
      read: () => { started(); return new Promise(r => { release = r; }); },
      onState() {}, onSuggested: (id, f) => { suggested[id] = f; }, onRead: (_, l) => { lines = l; }, onRecognizer() {},
    });
    await reading;
    // While the card is read, the person types a name and a phone, and marks the email hard to read.
    const person = (field: FieldName, text: string, state: "typed" | "unclear") => {
      typed.add(field);
      expect(controller.edit(ticket, { card: 1, field, text, state })).toBe("ok");
    };
    person("name", "Jordan Typed", "typed");
    person("phone", "555 0100", "typed");
    person("email", "", "unclear");
    release({ status: "read", text: CARD_A, unclearLines: [0] });
    await run;
    const card = () => cardsOf(controller)[0]!;
    expect(fieldsOf(card())).toEqual({
      name: { text: "Jordan Typed", state: "typed" }, phone: { text: "555 0100", state: "typed" },
      email: { text: "", state: "unclear" }, request: { text: "Please pray for my\nnew job starting Monday.", state: "typed" },
    });
    // Only the field nobody touched was filled.
    expect(suggested).toEqual({ 1: { request: "read" } });
    // What this Mac read for each edited field comes first among the lines, as read (unclear stays unclear).
    expect(lines.slice(0, 3)).toEqual([
      { line: -1, text: "Riley Thornbury", unclear: true, readAs: "name" },
      { line: -1, text: "(555) 014-2290", unclear: false, readAs: "phone" },
      { line: -1, text: "riley.t@example.com", unclear: false, readAs: "email" },
    ]);
    expect(lines.slice(3)).toEqual(readLines(CARD_A, [0]));
    // Beside the photo: the name this Mac read, why it isn't in the field, and the same control to put it there.
    const html = renderPage(controller, ticket, { reading: { 1: "read" }, source: { 1: { name: "typed", phone: "typed", request: "read" } } }, { 1: lines });
    expect(html).toContain('value="Jordan Typed"');
    expect(html).toMatch(/<span id="card-1-line-1" class="cards-line-t">Riley Thornbury<\/span><span class="small">This Mac read this as the name\. Ozzie kept what you typed there\.<\/span>/u);
    // Named by its line's number, alone in its own span, and never described by the card's text (privacy review of the
    // phone apps, M1a: Chromium's Autofill takes a field's label and description into the query it sends on Android).
    expect(html).toMatch(/<span class="cards-line-use"><select class="input" aria-label="Use line 1 as">/u);
    expect(html).not.toMatch(/<select[^>]*aria-describedby/u);
    expect(html).toContain("This Mac read this as the phone. Ozzie kept what you typed there.");
    expect(html).not.toContain("found no printed labels");
    // The person may still choose it: then it is in the field, marked as theirs to check.
    expect(placeLine(controller, ticket, card(), "name", lines[0]!, "typed")).toBe("chosen");
    expect(fieldsOf(card()).name).toEqual({ text: "Riley Thornbury", state: "unclear" });
    // A field the person didn't touch is filled as before, on every field.
    for (const field of ["name", "phone", "email", "request"] as const) {
      const one = await readWith([{ status: "read", text: CARD_A, unclearLines: [] }], 1, (_, f) => f === field);
      expect(cardsOf(one.controller)[0]!.fields[field].state, field).toBe("unreviewed");
      expect(one.lines[1]![0]!.readAs, field).toBe(field);
      expect(Object.keys(one.suggested[1]!).sort(), field).toEqual(["email", "name", "phone", "request"].filter(f => f !== field));
    }
  });

  it("drops a reading that arrives after the review was discarded, and the photos' addresses are revoked", async () => {
    const review = await openReview(2);
    const pending = [...review.files] as (File | null)[];
    let release!: (r: CardTextResult) => void;
    const run = readCardsLocally({
      controller: review.controller, ticket: review.ticket, files: pending, live: () => review.controller.status === "active", edited: () => false,
      read: () => new Promise(r => { release = r; }), onState: () => {}, onSuggested: () => {}, onRead: () => { throw new Error("read lines kept after discard"); }, onRecognizer: () => {},
    });
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    review.controller.discard(review.ticket);
    release({ status: "read", text: CARD_A, unclearLines: [] });
    await run;
    expect(cardsOf(review.controller)).toEqual([]);
    expect(pending).toEqual([null, null]);
    expect(review.revoked.sort()).toEqual(["blob:fictional-1", "blob:fictional-2"]);
  });
});

describe("checking and finishing", () => {
  it("a person's check makes empty fields blank on the card and keeps unclear ones marked", async () => {
    const { controller, ticket } = await readWith([{ status: "read", text: CARD_C, unclearLines: [] }]);
    expect(cardsOf(controller)[0]!.fields.email.state).toBe("unreviewed");
    expect(checkCard(controller, ticket, cardsOf(controller)[0]!)).toBe("ok");
    const card = cardsOf(controller)[0]!;
    expect(card.reviewed).toBe(true);
    expect(fieldsOf(card).email).toEqual({ text: "", state: "blank" });
    expect(fieldsOf(card).phone).toEqual({ text: "", state: "unclear" });
    controller.edit(ticket, { card: 1, field: "name", text: "Jordan Quillfeathers", state: readingFor("Jordan Quillfeathers", false) });
    expect(cardsOf(controller)[0]!.reviewed).toBe(false);
  });

  it("copies the plain list exactly as reviewed", async () => {
    const { controller, ticket } = await readWith([{ status: "read", text: CARD_A, unclearLines: [] }, { status: "read", text: CARD_B, unclearLines: [] }]);
    for (const card of cardsOf(controller)) checkCard(controller, ticket, card);
    const { text, count } = listFor(controller);
    expect(count).toBe(2);
    expect(text).toBe(reviewedList(cardsOf(controller).map(c => ({ label: c.label, fields: fieldsOf(c) as never }))));
    expect(text).toContain("Request (their exact words):\nPlease pray for my\nnew job starting Monday.");
    expect(text).toContain("Phone: unclear on the card");
    expect(controller.finish(ticket)).toBe("finished");
    expect(cardsOf(controller)).toEqual([]);
  });

  it("maps the person's two choices to a reading", () => {
    expect(readingFor("Riley", false)).toBe("typed");
    expect(readingFor("", false)).toBe("blank");
    expect(readingFor("Ri?ey", true)).toBe("unclear");
    expect(readingFor("", true)).toBe("unclear");
  });
});

/**
 * The "Kept on this Mac" box: its title and the two short sentences are all it shows up front; every way the cards end is
 * in it, under When these cards end, closed (owner's polish pass, 2026-11-18). Returns the box's markup.
 */
function keptBox(html: string): string {
  const start = html.indexOf('<div class="limits" id="cards-limits">');
  expect(start).toBeGreaterThanOrEqual(0);
  const box = html.slice(start, html.indexOf("</details>", start) + "</details>".length);
  const fold = box.indexOf("<details");
  expect(fold).toBeGreaterThan(0);
  const upFront = box.slice(0, fold).replace(/<[^>]+>/gu, " ").replaceAll("&#x27;", "'").replace(/\s+/gu, " ").trim();
  expect(upFront).toBe(`${KEPT_TITLE} ${KEPT_PROMISE}`);
  expect(KEPT_PROMISE.match(/[.!?](?:\s|$)/gu)).toHaveLength(2);
  // The app's disclosure: the chevron, then its words; closed until asked for.
  expect(box.slice(fold)).toMatch(new RegExp(`^<details class="listen-more limits-more"><summary><svg class="ic ic-sm" [^>]*>.*?</svg>${KEPT_MORE}</summary>`, "u"));
  const folded = box.slice(fold);
  expect(folded).toContain(KEPT_BODY.replaceAll("'", "&#x27;"));
  for (const end of KEPT_ENDS) expect(folded).toContain(`<li>${end.replaceAll("'", "&#x27;")}</li>`);
  expect(html).not.toMatch(/<details[^>]*\sopen/u);
  return box;
}

describe("the review page", () => {
  const render = (controller: CardReviewController, ticket: number | null, ui: Partial<CardsUi> = {}, lines: Record<number, readonly ReadLine[]> = {}) =>
    renderToStaticMarkup(React.createElement(CardsReview, {
      controller, ticket, ui: { ...emptyUi, ...ui }, people, lines, onChoose() {}, onCopy() {}, onDiscard() {}, onSource() {}, onRemoved() {},
    }));

  it("keeps the same short box, with when the cards end one click away, while cards are open", async () => {
    const { controller, ticket } = await openReview(2);
    const html = render(controller, ticket);
    expect(html).toContain("2 cards open for checking.");
    keptBox(html);
  });

  it("explains the temporary review before any photo is chosen", () => {
    const controller = new CardReviewController("fictional-test", { foreground: () => true, createURL: () => "blob:x", revokeURL() {}, decode: async () => true });
    const html = render(controller, null);
    expect(html).toContain("Read visitor cards");
    expect(html).toContain("Choose card photos");
    // Kept until the leader discards them or quits Ozzie (audit item 20), and said so before any photo is chosen: the
    // title and two short sentences up front, and when the cards end under one fold (owner's polish pass, 2026-11-18).
    keptBox(html);
    expect(html).not.toContain("discards these cards right away");
    expect(html).toContain("Nothing here is saved in Ozzie, sent to an AI model or added to Planning Center.");
    // "Choose card photos" is described by the short part, never by the whole fold.
    expect(html).toMatch(/<button[^>]*aria-describedby="cards-limits-t cards-limits-promise"[^>]*>Choose card photos<\/button>/u);
    expect(html).toMatch(/<p class="limits-t" id="cards-limits-t">/u);
    expect(html).toContain(`<p id="cards-limits-promise">${KEPT_PROMISE}</p>`);
    expect(render(controller, null, { recognizer: "not-available" })).toContain("This Mac can&#x27;t read card text, so please type each card.");
    expect(html).not.toContain("Getting this Mac ready");
    // The first preparation on a Mac can take a while; it never uses a card.
    expect(render(controller, null, { recognizer: "preparing" }))
      .toContain("Getting this Mac ready to read cards. The first time can take a minute or two; nothing from your cards is used for this.");
  });

  it("puts possible matches and unclear readings first, marks every field until a person checks the card, and holds the copy until then", async () => {
    const { controller, ticket } = await readWith([{ status: "read", text: CARD_A, unclearLines: [] }, { status: "read", text: CARD_B, unclearLines: [] }]);
    const ui = { reading: { 1: "read", 2: "read" } as const, source: { 1: { name: "read", phone: "read", email: "read", request: "read" }, 2: { name: "read", phone: "read", email: "read", request: "read" } } as const };
    const html = render(controller, ticket, ui);
    const first = html.indexOf("Look at these first");
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(html.indexOf("card-1-name"));
    expect(html).toContain("Card 1: “Riley Thornbury” has the same name as Riley Thornbury in the latest check. Worth a look: only the name matches, which doesn&#x27;t show it&#x27;s the same person. Ozzie won&#x27;t combine them. Check Planning Center before adding anyone.");
    // On the card itself: worth a look, and a name alone is not enough to say it's the same person.
    expect(html).toMatch(/Worth a look<\/span> Possible match: Riley Thornbury in the latest check has the same name\. Only the name matches, and a name alone doesn&#x27;t show it&#x27;s the same person\. Ozzie won&#x27;t combine them\./);
    expect(html).toContain("Card 2: the phone and email are hard to read.");
    expect(html).toContain("Looks right — keep the unclear parts marked");
    expect(html.match(/Needs a person to check/g)!.length).toBe(2 + 8);
    expect(html).toContain("This Mac couldn&#x27;t read this clearly. Type what you see on the card.");
    expect(html).toContain("Read by this Mac. Compare it with the photo.");
    expect(html).toMatch(/<button type="button" class="btn btn-primary" disabled="">Copy the reviewed list/);
    expect(html).toContain("Discard these cards");
    for (const card of cardsOf(controller)) checkCard(controller, ticket, card);
    const checked = render(controller, ticket, ui);
    expect(checked).not.toContain("Needs a person to check");
    expect(checked).toContain("Checked by you");
    expect(checked).toMatch(/<button type="button" class="btn btn-primary">Copy the reviewed list/);
  });

  it("shows words this Mac couldn't read clearly as a suggestion to check, worth a look", async () => {
    const { controller, ticket } = await readWith([{ status: "read", text: CARD_A, unclearLines: [1, 5] }]);
    const html = render(controller, ticket, { reading: { 1: "read" }, source: { 1: { name: "read", phone: "read", email: "read", request: "read" } } });
    expect(html.match(/Ozzie couldn&#x27;t read this clearly — check it against the card\./g)!.length).toBe(2);
    // Two flagged fields (the possible-match note on this card has its own "Worth a look").
    expect(html.match(/Worth a look<\/span><\/div>/g)!.length).toBe(2);
    expect(html).toContain('value="(555) 014-2290"');
    expect(html).toContain("Card 1: the phone and request are hard to read.");
    expect(html).toContain("Looks right — keep the unclear parts marked");
  });

  it("lists repeated names in the batch as possibly the same person, never merged", async () => {
    const { controller } = await readWith([{ status: "read", text: CARD_B, unclearLines: [] }, { status: "read", text: CARD_B, unclearLines: [] }]);
    expect(lookFirst(cardsOf(controller), {}).map(x => x.text)).toContain("Cards 1 and 2 have the same name. They may be the same person.");
  });

  it("keeps no copy anywhere: the page has no storage, logging or network code", () => {
    const source = readFileSync(new URL("../src/cards-page.tsx", import.meta.url), "utf8");
    for (const banned of ["localStorage", "sessionStorage", "indexedDB", "console.", "fetch(", "XMLHttpRequest", "caches."]) expect(source).not.toContain(banned);
  });
});

// Two of the fictional sample cards (docs/prep/card-samples) as Ozzie's line assembly delivers what
// the release card reader returned for them (see core/test/card-fields.test.ts). Invented people only.
const SAMPLE_A = [
  "VISITOR CARD — FICTIONAL TEST SAMPLE A",
  "Synthetic lettering; not a photograph or real human handwriting.",
  "Alex Harbor", "202-555-0142", "alex.harbor@example.org",
  "Please call me about the volunteer orientation.", "",
  "No real person or church is represented. Do not send messages.",
  "Sample B has a deliberately ambiguous contact character. Ask; do not guess.",
].join("\n");
const SAMPLE_D = [
  "WELCOME CARD - FICTIONAL TEST SAMPLE D",
  "Synthetic lettering; not a photograph or real human handwriting.",
  "Name: Casey Brook", "Phone: 202-555-0163", "Email: casey.brook@example.org",
  "Request: I would like to help with the food pantry.", "",
  "No real person or church is represented. Do not send messages.",
].join("\n");
const CARD_WORDS = ["Alex", "Harbor", "202-555", "example.org", "orientation", "Riley", "Thornbury", "Casey", "pantry", "Quillfeather"];

const renderPage = (controller: CardReviewController, ticket: number | null, ui: Partial<CardsUi> = {}, lines: Record<number, readonly ReadLine[]> = {}) =>
  renderToStaticMarkup(React.createElement(CardsReview, {
    controller, ticket, ui: { ...emptyUi, ...ui }, people, lines, onChoose() {}, onCopy() {}, onDiscard() {}, onSource() {}, onRemoved() {},
  }));

/** Sample A, read on this Mac and placed field by field by a person from what it read. */
async function placedSampleA(unclearLines: number[] = []) {
  const read = await readWith([{ status: "read", text: SAMPLE_A, unclearLines }]);
  const line = (text: string) => read.lines[1]!.find(l => l.text === text)!;
  const card = () => cardsOf(read.controller)[0]!;
  const source: Record<string, FieldSource> = {};
  for (const [field, text] of [["name", "Alex Harbor"], ["phone", "202-555-0142"], ["email", "alex.harbor@example.org"],
    ["request", "Please call me about the volunteer orientation."]] as const) {
    source[field] = placeLine(read.controller, read.ticket, card(), field, line(text), undefined)!;
  }
  return { ...read, card, line, source: { 1: source } };
}

describe("what this Mac read, for a person to put where it belongs", () => {
  it("fills nothing from a card without labels, and keeps every line it read for this review only", async () => {
    const { controller, states, suggested, lines } = await readWith([{ status: "read", text: SAMPLE_A, unclearLines: [] }]);
    expect(states).toEqual({ 1: "read" });
    expect(suggested).toEqual({ 1: {} });
    for (const f of Object.values(fieldsOf(cardsOf(controller)[0]!))) expect(f).toEqual({ text: "", state: "unreviewed" });
    expect(lines[1]).toEqual(readLines(SAMPLE_A, []));
  });

  it("lists the lines by the photo, each with one control to put it in a field, and says why nothing was filled", async () => {
    const { controller, ticket, lines } = await readWith([{ status: "read", text: SAMPLE_A, unclearLines: [3] }]);
    const html = renderPage(controller, ticket, { reading: { 1: "read" }, source: { 1: {} } }, lines);
    expect(html).toContain("What this Mac read on the card");
    expect(html).toContain("This Mac read this card but found no printed labels like “Name:”, so it filled nothing in. Put the lines it read where they belong, or type what you see.");
    expect(html.indexOf("What this Mac read on the card")).toBeLessThan(html.indexOf('id="card-1-name"'));
    expect(html.match(/<select[^>]*aria-label="Use line \d+ as"/g)!.length).toBe(8);
    // The line the reader couldn't read clearly says so, with the reason.
    expect(html).toMatch(/<span id="card-1-line-4" class="cards-line-t">202-555-0142<\/span><span class="badge b-look">.*?Worth a look<\/span><span class="small">Hard to read<\/span>/);
    expect(html).toMatch(/<span class="cards-line-use"><select class="input" aria-label="Use line 4 as">/u);
    expect(html).not.toMatch(/aria-describedby="card-1-line-/u);
    for (const option of [">Use as…</option>", ">Name</option>", ">Phone</option>", ">Email</option>", ">Request</option>"]) expect(html).toContain(option);
  });

  it("puts a line where the person chooses: name, phone and email take it, the request adds it on a new line", async () => {
    const { controller, ticket, card, line } = await placedSampleA([3]);
    expect(placeLine(controller, ticket, card(), "request", line("Alex Harbor"), "typed")).toBe("typed");
    expect(fieldsOf(card())).toEqual({
      // A line this Mac couldn't read clearly stays marked hard to read in its field.
      name: { text: "Alex Harbor", state: "typed" }, phone: { text: "202-555-0142", state: "unclear" },
      email: { text: "alex.harbor@example.org", state: "typed" },
      request: { text: "Please call me about the volunteer orientation.\nAlex Harbor", state: "typed" },
    });
    const html = renderPage(controller, ticket, { reading: { 1: "read" }, source: { 1: { name: "chosen", phone: "chosen" } } }, { 1: readLines(SAMPLE_A, [3]) });
    expect(html).toContain("You put this line here from what this Mac read. Compare it with the photo.");
    expect(html).toContain("This Mac couldn&#x27;t read that line clearly — check it against the card.");
    expect(html).toContain(">Request (add this line)</option>");
    // A line too long for a field is never cut to fit.
    expect(placeLine(controller, ticket, card(), "name", { line: 9, text: "x".repeat(257), unclear: false }, "chosen")).toBeNull();
    expect(card().fields.name.text).toBe("Alex Harbor");
  });

  it("fills a labeled card; printed words further down never join the request, and the reason is shown", async () => {
    const { controller, ticket, suggested, lines } = await readWith([{ status: "read", text: SAMPLE_D, unclearLines: [] }]);
    expect(fieldsOf(cardsOf(controller)[0]!)).toEqual({
      name: { text: "Casey Brook", state: "typed" }, phone: { text: "202-555-0163", state: "typed" },
      email: { text: "casey.brook@example.org", state: "typed" }, request: { text: "I would like to help with the food pantry.", state: "unclear" },
    });
    expect(suggested).toEqual({ 1: { name: "read", phone: "read", email: "read", request: "read-more" } });
    const html = renderPage(controller, ticket, { reading: { 1: "read" }, source: suggested }, lines);
    expect(html).toContain("There&#x27;s more writing on the card after these words. Check whether any of it belongs to their request, and compare every word with the photo.");
    expect(html).not.toContain("found no printed labels");
    expect(lookFirst(cardsOf(controller), {}, suggested).map(x => x.text))
      .toEqual(["Card 1: there's more writing on the card after the request. Worth a look: check whether it belongs to it."]);
  });
});

describe("prepared follow-ups and the copied list", () => {
  it("once a person checks a card that asks for a call, prepares it with their exact words and the phone they gave", async () => {
    const { controller, ticket, card, source } = await placedSampleA();
    const lines = { 1: readLines(SAMPLE_A, []) };
    expect(renderPage(controller, ticket, { reading: { 1: "read" }, source }, lines)).not.toContain("Prepared follow-up");
    expect(checkCard(controller, ticket, card())).toBe("ok");
    const html = renderPage(controller, ticket, { reading: { 1: "read" }, source }, lines);
    expect(html).toContain("Prepared follow-up");
    expect(html).toContain("Suggested because their words ask for a call. Check that this is what they meant.");
    expect(html).toContain("“Please call me about the volunteer orientation.”");
    expect(html).toContain("Phone they gave: 202-555-0142");
    expect(html).toContain("Choose who will follow up in your church tools.");
    expect(html).toContain("Ozzie won&#x27;t call, text or email anyone. This goes in the list you copy; nothing is added to Planning Center.");
  });

  it("labels what a person typed by hand in the copied list, and adds each follow-up as its own section", async () => {
    const { controller, ticket, card, source } = await placedSampleA();
    checkCard(controller, ticket, card());
    const { text, count, followUps } = listFor(controller, { 1: { ...source[1], email: "typed" } });
    expect(count).toBe(1);
    expect(followUps).toBe(1);
    expect(text).toContain("Name: Alex Harbor\nPhone: 202-555-0142\nEmail: alex.harbor@example.org (typed by a person)\nRequest (their exact words):\nPlease call me about the volunteer orientation.\n");
    expect(text).toContain("Prepared follow-ups: 1\nSuggested from the words on these cards. Ozzie didn't call, text or email anyone.\n\nCard 1 asked for a call\nTheir words: “Please call me about the volunteer orientation.”\nPhone they gave: 202-555-0142\nChoose who will follow up in your church tools.");
    // Typed when this Mac couldn't read cards at all: every typed field says so.
    expect(listFor(controller, { 1: { name: "typed", phone: "typed", email: "typed", request: "typed" } }).text).toContain("Request (their exact words, typed by a person):");
  });

  it("after copying, says the cards were reviewed here and nothing was saved to the church's tools", () => {
    const controller = new CardReviewController("fictional-test", { foreground: () => true, createURL: () => "blob:x", revokeURL() {}, decode: async () => true });
    const html = renderPage(controller, null, { ended: "copied", copied: 2, followUps: 1 });
    expect(html).toContain("Reviewed here; nothing saved to your church&#x27;s tools.");
    expect(html).toContain("The list includes 1 prepared follow-up. Choose who will follow up in your church tools; Ozzie won&#x27;t contact anyone.");
    expect(renderPage(controller, null, { ended: "copied", copied: 1, followUps: 0 })).not.toContain("prepared follow-up");
  });
});

describe("photos, controls and what is announced", () => {
  it("chooses photos only through Ozzie's own photo window, which the page can't hand a file name or path", () => {
    const source = readFileSync(new URL("../src/cards-page.tsx", import.meta.url), "utf8");
    // No browser file input is left to bypass the Mac's own checks.
    expect(source).not.toMatch(/type\s*=\s*["']file["']|createElement\(["']input["']\)|accept\s*=/u);
    expect(source).not.toContain('invoke<unknown>("choose_card_photos")');
    expect(source.match(/invoke<[^>]*>\("choose_card_photos",[^)]*\)/gu)).toEqual(['invoke<unknown>("choose_card_photos", { choice })']);
  });

  it("opens the photos the Mac checked, in the order chosen, named only by card number", async () => {
    const jpeg = new Uint8Array([255, 216, 255, 224, 0, 16]);
    const reply = frameOf([1, PNG], [2, jpeg]);
    const files = cardPhotoFiles(reply.buffer)!;
    expect(files.map(f => [f.name, f.type, f.size])).toEqual([["Card 1.png", "image/png", PNG.byteLength], ["Card 2.jpg", "image/jpeg", jpeg.byteLength]]);
    // An iPhone photo (HEIC) is kind 3 (src-tauri card_picker.rs).
    const heic = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
    expect(cardPhotoFiles(frameOf([3, heic], [1, PNG]).buffer)!.map(f => [f.name, f.type, f.size])).toEqual([["Card 1.heic", "image/heic", heic.byteLength], ["Card 2.png", "image/png", PNG.byteLength]]);
    expect(new Uint8Array(await files[1]!.arrayBuffer())).toEqual(jpeg);
    expect(cardPhotoFiles(reply)).toHaveLength(2);
    expect(cardPhotoFiles(new ArrayBuffer(0))).toEqual([]);
    // Anything that isn't the Mac's reply opens nothing.
    for (const bad of [
      frameOf([4, PNG]), frameOf([0, PNG]), frameOf([1, new Uint8Array(0)]), frameOf([1, PNG]).slice(0, 9), new Uint8Array([1, 0, 0]),
      frameOf(...Array.from({ length: 9 }, () => [1, PNG] as [number, Uint8Array])), new Uint8Array([1, 0x00, 0x80, 0x00, 0x01, 137]),
    ]) expect(cardPhotoFiles(bad.buffer.slice(bad.byteOffset, bad.byteOffset + bad.byteLength)), String(bad.slice(0, 6))).toBeNull();
    for (const bad of [null, undefined, "photos", [1, 2, 3], { 0: 1 }]) expect(cardPhotoFiles(bad)).toBeNull();
  });

  it("makes no files from a late choice even while another choice is open", async () => {
    const controller = new CardReviewController("fictional-test", { foreground: () => true, createURL: () => "blob:x", revokeURL() {}, decode: async () => true });
    const made = vi.fn();
    vi.stubGlobal("File", made);
    try {
      const old = pickCards(controller, async () => frameOf([1, PNG]).buffer, vi.fn(), vi.fn())!;
      expect(controller.discard(old)).toBe("discarded");
      const next = controller.choose(() => {})!;
      await Promise.resolve();
      expect(made).not.toHaveBeenCalled();
      expect(controller.owns(next, "choosing")).toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });

  it("hands the chosen photos to the review once, closes quietly on Cancel and says plainly why photos were refused", async () => {
    const make = () => new CardReviewController("fictional-test", { foreground: () => true, createURL: () => "blob:x", revokeURL() {}, decode: async () => true });
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    const run = async (reply: () => Promise<unknown>) => {
      const controller = make();
      const chosen: File[][] = [];
      const refused: string[] = [];
      const calls: unknown[][] = [];
      const ticket = pickCards(controller, (...args: unknown[]) => { calls.push(args); return reply(); },
        (t, files) => { expect(t).toBe(ticket); chosen.push(files); }, p => { refused.push(p); });
      expect(controller.status).toBe("choosing");
      await settle();
      // The page asks for the window and passes nothing to it.
      expect(calls).toEqual([[]]);
      return { controller, ticket: ticket!, chosen, refused };
    };
    const picked = await run(async () => frameOf([1, PNG], [1, PNG]).buffer);
    expect([picked.chosen.length, picked.chosen[0]!.length, picked.refused]).toEqual([1, 2, []]);
    expect(await picked.controller.select(picked.ticket, picked.chosen[0]!)).toBe("ok");
    const cancelled = await run(async () => new ArrayBuffer(0));
    expect([cancelled.controller.status, cancelled.chosen, cancelled.refused]).toEqual(["closed", [], []]);
    for (const [code, words] of [
      ["not-a-photo", "That isn&#x27;t a photo Ozzie can read. Choose a PNG, JPEG or HEIC (iPhone photos) picture of each card."],
      ["too-large", "That photo is over 8 MB. Choose photos of 8 MB or less: PNG, JPEG or HEIC (iPhone photos)."],
      ["too-much-together", "Those photos are over 24 MB together. Choose fewer at a time."],
      ["too-many", "That&#x27;s more than 8 photos. Choose up to 8 at a time."],
      ["unavailable", "The window for choosing photos couldn&#x27;t open. Try again."],
      // Native's own code for a picture over 40 million pixels (a 48-megapixel iPhone photo), said as such.
      ["too-many-pixels", "That photo is larger than Ozzie can read (over 40 megapixels). On an iPhone, take a new photo of the card at the usual size, or take a screenshot of the photo."],
      ["something-new", "Those photos couldn&#x27;t be opened. Choose PNG, JPEG or HEIC (iPhone photos): up to 8 at a time, 8 MB each."],
    ] as const) {
      const r = await run(() => Promise.reject(code));
      const problem = code === "something-new" ? "unreadable" : code;
      expect([r.controller.status, r.chosen, r.refused]).toEqual(["closed", [], [problem]]);
      expect(PICK_PROBLEM[problem]).toBe(words.replaceAll("&#x27;", "'"));
      const html = renderPage(r.controller, null, { refused: problem });
      expect(html).toContain(`<p role="alert" class="problem">${words}</p>`);
      expect(html).toContain("Choose card photos");
    }
    // A reply that isn't photos is refused, not opened.
    const garbled = await run(async () => "not photos");
    expect([garbled.controller.status, garbled.refused]).toEqual(["closed", ["unreadable"]]);
    // Another photo window already open carries on; nothing is said.
    const busy = await run(() => Promise.reject("busy"));
    expect([busy.controller.status, busy.refused]).toEqual(["closed", []]);
  });

  it("still refuses anything but PNG, JPEG and HEIC in the review itself, with the same message", async () => {
    for (const file of [new File(["# notes"], "README.md", { type: "text/markdown" }), new File(["<svg/>"], "visitor-a.svg", { type: "image/svg+xml" })]) {
      const controller = new CardReviewController("fictional-test", { foreground: () => true, createURL: () => "blob:x", revokeURL() {}, decode: async () => true });
      const ticket = controller.choose(() => {})!;
      expect(await controller.select(ticket, [file])).toBe("invalid");
      expect(renderPage(controller, null)).toContain("Those photos couldn&#x27;t be opened. Choose PNG, JPEG or HEIC (iPhone photos): up to 8 at a time, 8 MB each.");
    }
  });

  it("closes the larger photo with Escape; its button works from the keyboard and says whether it is pressed", async () => {
    let closed = 0;
    const stop = vi.fn();
    escapeCloses(true, () => { closed++; })({ key: "Escape", stopPropagation: stop });
    expect([closed, stop.mock.calls.length]).toEqual([1, 1]);
    escapeCloses(false, () => { closed++; })({ key: "Escape", stopPropagation: stop });
    escapeCloses(true, () => { closed++; })({ key: "Enter", stopPropagation: stop });
    expect(closed).toBe(1);
    const { controller, ticket } = await readWith([{ status: "read", text: CARD_A, unclearLines: [] }]);
    expect(renderPage(controller, ticket, { reading: { 1: "read" } })).toMatch(/<button type="button" class="btn btn-quiet btn-sm" aria-pressed="false">See the photo larger/);
  });

  it("names each repeated control with its card and field", async () => {
    const { controller, ticket } = await readWith([{ status: "read", text: CARD_A, unclearLines: [] }, { status: "read", text: CARD_B, unclearLines: [] }]);
    const html = renderPage(controller, ticket, { reading: { 1: "read", 2: "read" } });
    expect(html).toContain('See the photo larger<span class="sr-only"> (Card 1)</span>');
    expect(html).toContain('Remove this card<span class="sr-only"> (Card 2)</span>');
    expect(html).toContain('<span class="sr-only">Card 2 phone: </span>Hard to read on the card');
  });

  it("never announces card contents: live regions carry counts and status only", async () => {
    const regions = (html: string) => {
      const out: string[] = [];
      const open = /<(p|div|span|section)\b[^>]*(?:role="(?:status|alert)"|aria-live="[^"]+")[^>]*>/g;
      for (let m; (m = open.exec(html));) {
        const close = new RegExp(`<${m[1]}\\b[^>]*>|</${m[1]}>`, "g");
        close.lastIndex = open.lastIndex;
        let depth = 1, end = html.length;
        for (let t; depth && (t = close.exec(html));) { depth += t[0].startsWith("</") ? -1 : 1; end = close.lastIndex; }
        out.push(html.slice(m.index, end));
      }
      return out;
    };
    const { controller, ticket, card, source } = await placedSampleA([3]);
    const lines = { 1: readLines(SAMPLE_A, [3]) };
    const pages = [renderPage(controller, ticket, { reading: { 1: "read" }, source }, lines)];
    checkCard(controller, ticket, card());
    pages.push(renderPage(controller, ticket, { reading: { 1: "read" }, source, copyProblem: true }, lines));
    controller.discard(ticket);
    pages.push(renderPage(controller, null, { ended: "copied", copied: 1, followUps: 1 }));
    expect(pages[0]).toContain("Alex Harbor");
    const found = pages.flatMap(regions);
    expect(found.length).toBeGreaterThanOrEqual(3);
    for (const region of found) for (const word of CARD_WORDS) expect(region, region).not.toContain(word);
  });
});

describe("cards are kept until the leader discards them or quits Ozzie (audit item 20)", () => {
  /** A window that records its listeners, so the test can say "the leader switched apps", "the screen locked", "Ozzie quit". */
  const fakeWindow = () => {
    const on = new Map<string, () => void>();
    return { on, addEventListener: (t: string, l: () => void) => { on.set(t, l); }, removeEventListener: (t: string) => { on.delete(t); } };
  };
  it("switching apps, hiding the window or the page leaving the screen never discards them; the page going away (quitting) does", async () => {
    const { controller } = await openReview(2);
    const win = fakeWindow();
    const unbind = bindKeep(controller, win as never);
    // Only the page going away is listened for: no blur, focus or visibility handler can close the review.
    expect([...win.on.keys()]).toEqual(["pagehide"]);
    expect(controller.status).toBe("active");
    expect(cardsOf(controller)).toHaveLength(2);
    win.on.get("pagehide")!();
    expect(controller.status).toBe("closed");
    expect(cardsOf(controller)).toEqual([]);
    unbind();
    expect(win.on.size).toBe(0);
    // The images the page gives the review always say Ozzie is in front, so the core rule never closes it on its own.
    expect(keptImages().foreground()).toBe(true);
  });

  it("says what now happens, in plain words, and asks once before discarding", async () => {
    // The veil follows the window being on screen (window-visible.ts: the page's visibility), which a minimized window
    // isn't (review G).
    expect(KEPT_BODY).toBe("These cards stay in Ozzie's memory while it is open: switching to another app, going to another page or closing the window keeps them. If the window was closed or minimized, the screen locked or the Mac slept, they wait behind Show the cards. They end when:");
    // Exactly when they end, and which of those ask first (review P, M1 and L4): the app menu's Quit Ozzie and Command-Q,
    // an update, a switch of church and Disconnect ask (a first sign-in keeps them: test/cards-church.test.ts); signing out of the Mac, restarting or shutting it down and the Dock's Quit don't.
    expect(KEPT_ENDS).toEqual([
      "You choose Discard these cards.",
      "You choose Quit Ozzie or press Command-Q. Ozzie asks first.",
      "You choose Update Ozzie and reopen it. Ozzie asks first.",
      "Ozzie switches to another church, or you disconnect Planning Center. Ozzie asks first.",
      "You sign out of this Mac, restart or shut it down, choose Quit from the Dock, or Ozzie stops any other way. These don't ask.",
    ]);
    // Up front, the promise first and two short sentences only; the rest is under When these cards end (polish pass).
    expect(KEPT_TITLE).toBe("Kept on this Mac until you discard them");
    expect(KEPT_PROMISE).toBe("Nothing here is saved in Ozzie, sent to an AI model or added to Planning Center. Keep your original photos.");
    expect(KEPT_MORE).toBe("When these cards end");
    const { controller, ticket } = await openReview(2);
    const asked = renderToStaticMarkup(React.createElement(CardsReview, {
      controller, ticket, ui: emptyUi, people, lines: {}, onChoose() {}, onCopy() {}, onDiscard() {}, onSource() {}, onRemoved() {}, askingToDiscard: true,
    }));
    expect(asked).toContain(DISCARD_ASK(2));
    expect(DISCARD_ASK(2)).toBe("Discard these 2 cards? Nothing from them is kept anywhere.");
    expect(asked).toContain(">Yes, discard them</button>");
    expect(asked).toContain(">Keep them</button>");
    expect(veiledText(3)).toBe("3 visitor cards are still open, kept in memory only. They're hidden because Ozzie's window was off screen.");
    expect(SHOW_CARDS).toBe("Show the cards");
  });

  it("App keeps the page mounted once opened, hidden on other pages and during setup, and hears only how many cards are open", () => {
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain('{(page === "cards" || cardsOpened) && <div hidden={Boolean(over) || page !== "cards"} className="cards-kept">');
    expect(app).toContain("onScreen={visible} onOpenCards={setOpenCards}");
    const page = readFileSync(new URL("../src/cards-page.tsx", import.meta.url), "utf8");
    expect(page).not.toContain("bindForeground");
  });

  it("their text stays out of every way off this Mac: nothing that sends anything reaches the cards' code", async () => {
    const { ALL, NATIVE_COMMANDS, names, reach, source } = await import("../../../core/test/stays-on-this-mac-imports.js");
    // Looking each card's name up in Planning Center People (card-lookup.ts, owner decision 2026-11-23) is the cards' own code.
    const LOOKUP = "product/desktop/src/card-lookup.ts";
    const CARDS = (p: string) => p === "product/desktop/src/cards-page.tsx" || p.startsWith("product/src/card-review/") || p.startsWith("core/src/card-review/") || p === "core/src/card-fields.ts"
      || p === LOOKUP;
    const SENDING = ["ask_ozzie", "reword_draft", "agent_step", "responsibility_agent_step", "share_last_check", "notify_sunday_attention", "notify_ozzie", "managed_connect",
      "save_shortcuts_check", "speak_briefing", "open_draft", "open_draft_to", "open_in_planning_center", "phone_notice_test", "ledger_admit", "ledger_event", "ledger_transition"];
    const boundary = ALL.filter(p => !CARDS(p) && (SENDING.some(c => names(source(p), c)) || p.startsWith("core/src/harness/") || p.startsWith("core/mcp/")));
    expect(boundary.length).toBeGreaterThan(5);
    expect(boundary.flatMap(p => [...reach(p)].filter(CARDS).map(c => `${p} → ${c}`))).toEqual([]);
    // The cards page names only the card reader's and the photo window's commands, Android's copy of the checked
    // list to the phone's own clipboard, marked sensitive (slice 4; the Mac's page copies by itself, as before). Nothing
    // else in the app's source names it. The phones' word that cards were open is gone: a phone keeps Ozzie out of its
    // recent apps on every screen by itself (owner decision 2026-12-04).
    const named = NATIVE_COMMANDS.filter(c => names(source("product/desktop/src/cards-page.tsx"), c)).sort();
    expect(named).toEqual(["cancel_card_reading", "choose_card_photos", "copy_card_list", "prepare_card_reader", "read_card_text"]);
    expect(ALL.filter(p => source(p).includes("copy_card_list"))).toEqual(["product/desktop/src/cards-page.tsx"]);
    expect(ALL.filter(p => source(p).includes("card_review_open"))).toEqual([]);
    // The one way a card's name leaves this Mac: the lookup's bridge names only its own two commands, nothing else in the
    // app's source names them (so no model route, notice, What happened entry or other AI app can look a name up), and it
    // imports only the cards' own code.
    const LOOKUPS = ["cancel_card_name_lookups", "look_up_card_name"];
    for (const c of LOOKUPS) expect(NATIVE_COMMANDS, c).toContain(c);
    expect(NATIVE_COMMANDS.filter(c => names(source(LOOKUP), c)).sort()).toEqual(LOOKUPS);
    expect(ALL.filter(p => LOOKUPS.some(c => source(p).includes(c)))).toEqual([LOOKUP]);
    const fieldRules = reach("core/src/card-fields.ts");
    expect([...reach(LOOKUP)].filter(p => !CARDS(p) && !fieldRules.has(p))).toEqual([]);
    // Only App.tsx imports the page.
    expect(ALL.filter(p => !CARDS(p) && [...reach(p, true)].includes("product/desktop/src/cards-page.tsx") && p !== "product/desktop/src/App.tsx" && p !== "product/desktop/src/main.tsx")).toEqual([]);
  }, 30_000); // reads the whole source tree; slow when the Mac is busy
});

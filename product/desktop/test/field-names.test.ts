// No name and nothing read from a card is in any form field's attributes, its label or the text a browser takes as its
// label (privacy review of the phone apps, M1a): Chromium's Autofill on Android sends Google a query for every form on
// Ozzie's page, with hashes of those (test/field-words.ts says what is read). Ozzie also blocks that query where the
// web view lets it (MainActivity.kt `blockAutofillQueries`); this holds without that. The cards review here, with names
// in every place the page shows them; every page of the phone app in phone-sweep-app.test.ts. Invented people only.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { installFakeDom } from "./fake-dom.js";
import { fieldsSaying, fieldWords } from "./field-words.js";
type Tree = { tagName?: string; textContent: string; childNodes: Tree[] };
const all = (n: Tree): Tree[] => [n, ...n.childNodes.flatMap(all)];
import { CardReviewController } from "../../src/card-review/controller.js";
import type { FieldName } from "../../../core/src/card-review/lifecycle.js";
import { readLines } from "../../../core/src/card-fields.js";
import { CardsReview, emptyUi, NO_LOOKUP_VIEW, type LookupView } from "../src/cards-page.js";
import { markPhone } from "../src/phone.js";

const dom = installFakeDom();
// What the page's photo handling needs of a browser: the window in front.
Object.assign(document, { hasFocus: () => true, visibilityState: "visible" });
const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
afterEach(() => { markPhone({ classList: { add: () => {} } }, MAC); });

// A card's printed text, every line of it distinctive, so any piece of it in a field's words is found.
const CARD = ["Name: Quillon Fairweather-Ashby", "Phone: (555) 014-7731", "Email: quillon.fa@example.org",
  "Prayer request: Please pray for Marisol Vantreight's surgery", "Thornfield Lane 42", "Guest of Oswin Pellacott"].join("\n");
const CARD_TEXT = ["Quillon Fairweather-Ashby", "Fairweather", "(555) 014-7731", "014-7731", "quillon.fa@example.org", "Marisol Vantreight",
  "Vantreight", "surgery", "Thornfield Lane", "Oswin Pellacott", "Pellacott"];
// Planning Center people: the latest check's names (possible matches) and the ones People has for the card's name.
const PEOPLE = { "811": "Quillon Fairweather-Ashby", "812": "Brannoch Elderwise" };
const SHOWN_MATCH = "Possible match: Quillon Fairweather-Ashby";
const FOUND = [{ id: "901", name: "Quillon Fairweather-Ashby" }, { id: "902", name: "Quillon F. Ashby-Rowe" }];
const NAMES = [...Object.values(PEOPLE), ...FOUND.map(p => p.name), "Ashby-Rowe", "Elderwise"];
/** What People has for the card's name, once looked up; or nothing looked up, so the latest check's match is shown. */
const LOOKUPS: [string, LookupView][] = [
  ["Planning Center People's people", { ...NO_LOOKUP_VIEW, availability: "on", found: name => name === "Quillon Fairweather-Ashby" ? { state: "found", people: FOUND, at: Date.parse("2026-12-03T15:00:00Z") } : null }],
  ["the latest check's possible match", NO_LOOKUP_VIEW],
];

/** One card, read: every line shown beside the photo, the name filled, the lookup's people shown. */
async function renderReview(lookup: LookupView) {
  let n = 0;
  const controller = new CardReviewController("fictional-test", { foreground: () => true, createURL: () => `blob:fictional-${++n}`, revokeURL: () => {}, decode: async () => true });
  const ticket = controller.choose(() => {})!;
  expect(await controller.select(ticket, [new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])], "fictional.png", { type: "image/png" })])).toBe("ok");
  const lines = readLines(CARD, [3]);
  const fill = (field: FieldName, text: string) => expect(controller.edit(ticket, { card: 1, field, text, state: "typed" })).toBe("ok");
  fill("name", "Quillon Fairweather-Ashby"); fill("phone", "(555) 014-7731"); fill("request", "Please pray for Marisol Vantreight's surgery");
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => {
    root.render(React.createElement(CardsReview, {
      controller, ticket, ui: { ...emptyUi, reading: { 1: "read" }, source: { 1: { name: "read", phone: "read", request: "chosen" } } }, people: PEOPLE,
      lines: { 1: lines }, lookup, onChoose() {}, onCopy() {}, onDiscard() {}, onSource() {}, onRemoved() {},
    }));
  });
  return { unmount: () => act(async () => { root.unmount(); }), lines };
}

describe("no name and nothing from a card in a field's words", () => {
  for (const [device, nav] of [["Android", PIXEL], ["an iPhone", IPHONE], ["a Mac", MAC]] as const) {
    for (const [names, lookup] of LOOKUPS) it(`the cards review on ${device}, with ${names}: each line's control and every card field`, async () => {
      markPhone({ classList: { add: () => {} } }, nav);
      const { unmount, lines } = await renderReview(lookup);
      try {
        // The page shows all of it, so a check that saw nothing can't pass.
        const shown = dom.seen();
        for (const said of CARD_TEXT) expect(shown, said).toContain(said);
        if (lookup === NO_LOOKUP_VIEW) expect(shown).toContain(SHOWN_MATCH);
        else for (const p of FOUND) expect(shown, p.name).toContain(p.name);
        const fields = fieldWords(dom.root as never);
        // One control per line read, and the four card fields (and each one's "Hard to read" box).
        expect(fields.filter(f => f.field.startsWith("SELECT[Use line ")).length).toBe(lines.length);
        expect(fields.filter(f => /^(INPUT|TEXTAREA)#card-1-(name|phone|email|request)$/u.test(f.field)).length).toBe(4);
        expect(fieldsSaying(dom.root as never, [...CARD_TEXT, ...NAMES])).toEqual([]);
        // Each line's control is named by its number alone, and what a browser takes as its label is that name (its aria
        // label: nothing is before it in its own span), never the line's text before it or the list item around it. (The
        // page's button titles, which go with every field, are checked for names above.)
        const buttons = new Set(all(dom.root as never).filter(n => n.tagName === "BUTTON").map(n => n.textContent.replace(/\s+/gu, " ").trim()));
        for (const [i] of lines.entries()) {
          expect([...new Set(fields.find(f => f.field === `SELECT[Use line ${i + 1} as]`)!.words
            .filter(w => !buttons.has(w) && !/^(input|select-one|Use as…|name|phone|email|request|Name|Phone|Email|Request(?: \(add this line\))?)$/u.test(w)))])
            .toEqual([`Use line ${i + 1} as`]);
        }
      } finally { await unmount(); }
    });
  }

  it("finds a name in a button title, an overlaid label, a value attribute and a div table's text (review L3)", () => {
    const doc = document as unknown as { createElement(t: string): never; createTextNode(t: string): never };
    type El = { appendChild<T>(n: T): T; setAttribute(n: string, v: string): void; parentNode: { removeChild(n: unknown): void } };
    const make = (parent: El, tag: string, words?: string) => {
      const el = parent.appendChild(doc.createElement(tag)) as unknown as El;
      if (words) el.appendChild(doc.createTextNode(words));
      return el;
    };
    const root = dom.root as unknown as El;
    const cases: [string, (box: El) => void][] = [
      // A button in the field's form: its title goes with the form.
      ["a button", box => { const form = make(box, "form"); make(form, "input"); make(form, "button", "Quillon Fairweather-Ashby"); }],
      // A label just after the field (drawn over it), with nothing before.
      ["an overlaid label", box => { make(box, "input"); make(box, "label", "Quillon Fairweather-Ashby"); }],
      // The value attribute, with no other label.
      ["a value attribute", box => { make(box, "input").setAttribute("value", "Quillon Fairweather-Ashby"); }],
      // A div table: the text is in a div before the field's own (empty) div, which is inside another empty one.
      ["a div table", box => { make(box, "div", "Quillon Fairweather-Ashby"); const outer = make(box, "div"); make(make(outer, "div"), "input"); }],
    ];
    for (const [what, build] of cases) {
      const box = make(root, "section");
      try {
        build(box);
        expect(fieldsSaying(dom.root as never, CARD_TEXT).flatMap(f => f.said), what).toContain("Quillon Fairweather-Ashby");
      } finally { box.parentNode.removeChild(box); }
    }
  });

  it("finds card text in an unlabelled input's value as React gives it, which a browser keeps as the value attribute (review L3)", async () => {
    // React sets an input's value (and defaultValue, the browser's value attribute) as properties, never setAttribute.
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(dom.root as unknown as Element);
    try {
      await act(async () => { root.render(React.createElement("div", null, React.createElement("input", { value: "Quillon Fairweather-Ashby", readOnly: true }))); });
      const input = all(dom.root as never).find(n => n.tagName === "INPUT") as unknown as { getAttribute(n: string): string | null; value: unknown };
      expect(input.getAttribute("value")).toBeNull();
      expect(input.value).toBe("Quillon Fairweather-Ashby");
      expect(fieldsSaying(dom.root as never, CARD_TEXT).flatMap(f => f.said)).toContain("Quillon Fairweather-Ashby");
    } finally { await act(async () => { root.unmount(); }); }
  });

  it("finds a name where it is put: the check itself, on a field labelled by a card's line", () => {
    // A field described by the card's own text, as each line's control was before (cards-page.tsx), is caught.
    const doc = document as unknown as { createElement(t: string): never; createTextNode(t: string): never };
    const li = (dom.root as unknown as { appendChild<T>(n: T): T }).appendChild(doc.createElement("li")) as unknown as {
      appendChild<T>(n: T): T; setAttribute(n: string, v: string): void; parentNode: { removeChild(n: unknown): void } };
    const span = li.appendChild(doc.createElement("span")) as unknown as { setAttribute(n: string, v: string): void; appendChild<T>(n: T): T };
    span.setAttribute("id", "line-1"); span.appendChild(doc.createTextNode("Quillon Fairweather-Ashby"));
    const select = li.appendChild(doc.createElement("select")) as unknown as { setAttribute(n: string, v: string): void };
    select.setAttribute("aria-label", "Use line 1 as");
    try {
      expect(fieldsSaying(dom.root as never, CARD_TEXT)).toEqual([{ field: "SELECT[Use line 1 as]", said: ["Quillon Fairweather-Ashby"] }]);
      select.setAttribute("aria-describedby", "line-1");
      expect(fieldsSaying(dom.root as never, CARD_TEXT)[0]!.said).toContain("Quillon Fairweather-Ashby");
    } finally { li.parentNode.removeChild(li); }
  });
});

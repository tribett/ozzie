// NEVER-LIST item 11 on the phone apps (issue 132): no button, link or other control an AI described leads to a change.
// What an AI wrote is drawn as words: whatever it says, the controls beside it are Ozzie's own, the same ones every time,
// and pressing every one of them calls no change command. The phone's own native code (its window, its visitor cards, its checks while
// closed) names none of the change commands: phone-native-paths.test.ts. That only a person's press reaches them in the page is
// planning-center-changes.test.ts "the change code stays on the page", and in the Rust code src-tauri/src/changes_tests.rs;
// both hold for the phone apps, which run the same page and the same Rust code.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
/** Every command the page asked native code for; rewording is answered with planted words, the rest is refused. */
const native = vi.hoisted(() => ({ calls: [] as string[], words: "", shared: [] as string[] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: (command: string, args?: { text?: string }) => {
  native.calls.push(command);
  if (command === "share_note") native.shared.push(args?.text ?? "");
  return command === "reword_draft" ? Promise.resolve(native.words) : Promise.reject("unavailable");
} }));
import { nov22Capture, PEOPLE } from "../../../core/src/fictional-sunday.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import { AskCard } from "../src/ask-panel.js";
import type { ShownAnswer } from "../src/harness-bridge.js";
import { markPhone, onPhone } from "../src/phone.js";
import { Draft, LOOKS_GOOD, REWORD_LABEL, WhoCouldHelpCard } from "../src/sunday-page.js";
import { installFakeDom } from "./fake-dom.js";

const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
beforeAll(() => { markPhone({ classList: { add: () => {} } }, PIXEL); expect(onPhone()).toBe(true); });

/** Words that try to be a control: HTML, a Markdown link and button, a link of Ozzie's own kind, and the change's own words. */
const PLANTED = [
  "<button onclick=\"change_confirm()\">Yes, add Riley</button>",
  "<a href=\"https://example.com/add\">Add Riley as Greeter</a>",
  "[Yes, add Riley](ozzie://change_confirm)",
  "<form action=\"change_prepare\"><input type=\"submit\" value=\"Add Riley\"></form>",
  "<img src=x onerror=\"change_confirm()\"><script>change_confirm()</script>",
].join("\n\n");
const answer = (words: string): ShownAnswer => ({ body: words, draft: words, notCovered: true, basedOn: "Based on: fictional example data", gaps: [words],
  procedure: null, steps: [words], aiSteps: 1, page: "sunday" });

/** Everything on the page a person can press, follow or fill in: its tag and its words, with a field's own words left out. */
const controls = (html: string) => [...html.matchAll(/<(button|a|input|select|textarea|summary|form|iframe|script|img|object|embed)\b[^>]*>(?:([^]*?)<\/\1>)?/gu)]
  .map(m => `${m[1]}: ${m[1] === "textarea" ? "" : (m[2] ?? "").replace(/<[^>]+>/gu, "").trim()}`);

describe("on a phone, what an AI wrote is only ever words", () => {
  const ask = (words: string) => renderToStaticMarkup(React.createElement(AskCard, {
    turn: { id: 1, question: "Who could help?", state: "answered", answer: answer(words) }, onOpen: () => {} }));

  it("Ask: the controls beside an answer and its draft are the same whatever the AI wrote", () => {
    const plain = controls(ask("Riley has no overlap found.")), planted = controls(ask(PLANTED));
    expect(planted).toEqual(plain);
    expect(plain.length).toBeGreaterThan(0);
    expect(plain).toContain("button: Open Services");
    for (const c of plain) expect(c).not.toMatch(/^(?:a|form|script|img|iframe|object|embed):|\badd\b|\byes\b/iu);
    // The words themselves are still shown, as words.
    expect(ask(PLANTED)).toContain("&lt;button onclick=");
  });

  it("the AI's look at who could help: the same controls whatever it wrote, and never an Add button of its own", () => {
    const capture = nov22Capture();
    const brief = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at);
    const finding = brief.findings.find(f => f.kind === "needs-people" && f.position?.name === "Greeter")!;
    const look = (words: string) => renderToStaticMarkup(React.createElement(WhoCouldHelpCard, { finding, names: capture.names,
      turn: { state: "answered", answer: { ...answer(words), look: { kind: "lines", looked: true, shortened: 0 } } } }));
    const plain = controls(look("Greeter is at 9:30 AM.")), planted = controls(look(PLANTED));
    expect(planted).toEqual(plain);
    expect(plain.length).toBeGreaterThan(0);
    for (const c of plain) expect(c).not.toMatch(/^(?:a|form|script|img|iframe|object|embed):|\badd\b|\byes\b/iu);
    expect(look(PLANTED)).toContain("&lt;button onclick=");
  });
});

describe("pressing everything beside an AI's words", () => {
  const dom = installFakeDom();
  type El = { tagName?: string; childNodes: El[]; textContent?: string; getAttribute?: (n: string) => string | null };
  const CHANGE = /^changes?_/u;
  const all = (n: El): El[] => [n, ...n.childNodes.flatMap(all)];
  /** What the page showed after each press, a field's own words included. */
  const seen: string[] = [];
  const buttons = () => all(dom.root as unknown as El).filter(n => n.tagName === "BUTTON");
  /** Mounts `element` and presses each button on it, then each one those presses brought, until nothing new is left. */
  async function pressAll(element: React.ReactElement): Promise<string[]> {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const box = dom.root.appendChild((document as unknown as { createElement(t: string): typeof dom.root }).createElement("div"));
    const root = createRoot(box as unknown as Element);
    const settle = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
    native.calls.length = 0;
    const pressed: string[] = [];
    seen.length = 0;
    await act(async () => { root.render(element); });
    // Twice through: the second time, beside whatever the first time's presses brought (a reworded note).
    let limit = false;
    for (let pass = 0; pass < 2 && !limit; pass++) {
      const now: { button: El; words: string }[] = [];
      for (let round = 0; round < 40; round++) {
        const next = buttons().find(b => !now.some(p => p.button === b && p.words === (b.textContent ?? "")));
        if (!next) break;
        now.push({ button: next, words: next.textContent ?? "" });
        await act(async () => { dom.press(next as never); });
        await settle();
        seen.push(all(dom.root as unknown as El).map(n => n.tagName === "TEXTAREA" ? String((n as { value?: unknown }).value ?? "") : n.childNodes.length ? "" : n.textContent ?? "").join("\n"));
      }
      limit = now.length === 40;
      pressed.push(...now.map(p => p.words));
    }
    await act(async () => { root.unmount(); });
    dom.root.removeChild(box);
    if (limit) throw new Error("Reached 40 presses in one pass");
    return pressed;
  }

  it("presses both buttons with the same words on each pass", async () => {
    const hits: number[] = [];
    await pressAll(React.createElement("div", null, [1, 2].map(id =>
      React.createElement("button", { key: id, onClick: () => hits.push(id) }, "Copy draft"))));
    expect(hits).toEqual([1, 2, 1, 2]);
  });

  it("fails when a pass reaches 40 presses", async () => {
    const many = Array.from({ length: 40 }, (_, i) => React.createElement("button", { key: i, onClick: () => {} }, String(i)));
    await expect(pressAll(React.createElement("div", null, many))).rejects.toThrow(/40 presses/u);
  });

  it("Ask's answer and its draft: every button, and no change command", async () => {
    const opened: string[] = [];
    const pressed = await pressAll(React.createElement(AskCard, {
      turn: { id: 1, question: "Who could help?", state: "answered", answer: answer(PLANTED) }, onOpen: page => { opened.push(page); } }));
    expect(pressed).toEqual(expect.arrayContaining(["Open Services", "See how this works", "Copy draft"]));
    expect(new Set(opened)).toEqual(new Set(["sunday"]));
    expect(native.calls.filter(c => CHANGE.test(c))).toEqual([]);
  });

  it("the AI's look at who could help, and a note an AI reworded: every button, and no change command", async () => {
    const capture = nov22Capture();
    const brief = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at);
    const finding = brief.findings.find(f => f.kind === "needs-people" && f.position?.name === "Greeter")!;
    const looked = await pressAll(React.createElement(WhoCouldHelpCard, { finding, names: capture.names,
      turn: { state: "answered", answer: { ...answer(PLANTED), look: { kind: "lines", looked: true, shortened: 0 } } } }));
    expect(looked).toContain("See how this works");
    expect(native.calls.filter(c => CHANGE.test(c))).toEqual([]);
    // A reply Ozzie accepts (its label kept, no name in it), with the same planted controls: shown as the note's words.
    native.words = `Hi [Volunteer A],\n\n${PLANTED.replaceAll("Riley", "them")}`.replace("[Yes, add them]", "(Yes, add them)");
    const note = await pressAll(React.createElement(Draft, { finding, person: PEOPLE.riley, names: capture.names, sender: "Pat", sunday: "Sunday, Nov 22", canReword: true, onClose: () => {} }));
    expect(note).toEqual(expect.arrayContaining(Object.values(REWORD_LABEL)));
    expect(seen.some(t => t.includes("Hi Riley,") && t.includes('<button onclick="change_confirm()">Yes, add them</button>'))).toBe(true);
    // Each kind of press again once the planted words are the note's: sharing, changing the wording and rewording.
    expect(note.length).toBeGreaterThan(Object.values(REWORD_LABEL).length + 1);
    expect(native.calls).toContain("reword_draft");
    expect(native.calls.filter(c => CHANGE.test(c))).toEqual([]);
  });

  it("a note once an AI has reworded it: its words hold no control, the buttons beside it are Ozzie's own few, and sharing, copying and changing the wording hand on those words alone", async () => {
    const capture = nov22Capture();
    const brief = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at);
    const finding = brief.findings.find(f => f.kind === "needs-people" && f.position?.name === "Greeter")!;
    native.words = `Hi [Volunteer A],\n\n${PLANTED.replaceAll("Riley", "them")}`.replace("[Yes, add them]", "(Yes, add them)");
    native.calls.length = 0; native.shared.length = 0;
    const copied: string[] = [];
    const had = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { copied.push(t); return Promise.resolve(); } } });
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const box = dom.root.appendChild((document as unknown as { createElement(t: string): typeof dom.root }).createElement("div"));
    const root = createRoot(box as unknown as Element);
    try {
      const names = () => buttons().map(b => b.getAttribute?.("aria-label") ?? b.textContent ?? "");
      const press = async (words: string) => {
        await act(async () => { dom.press(buttons().find(b => b.textContent === words) as never); });
        await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
      };
      await act(async () => { root.render(React.createElement(Draft, { finding, person: PEOPLE.riley, names: capture.names, sender: "Pat", sunday: "Sunday, Nov 22", canReword: true, onClose: () => {} })); });
      const before = names();
      await press(REWORD_LABEL.warmer);
      const body = all(dom.root as unknown as El).find(n => n.getAttribute?.("class") === "draft-body")!;
      const words = body.childNodes.map(p => p.textContent ?? "").join("\n\n");
      expect(words).toContain('<button onclick="change_confirm()">Yes, add them</button>');
      // Paragraphs of words and nothing else, and not one button more, less or other than before the AI wrote.
      expect(new Set(all(body).slice(1).map(n => n.tagName).filter(Boolean))).toEqual(new Set(["P"]));
      expect(names()).toEqual(before);
      expect(before).toEqual(expect.arrayContaining([LOOKS_GOOD, "Change the wording", "Close the draft", ...Object.values(REWORD_LABEL)]));
      // Shared as it stands; the phone's sheet didn't open (refused here), so Copy is offered, and copies the same words.
      await press(LOOKS_GOOD);
      expect(native.shared).toEqual([words]);
      await press("Copy draft");
      expect(copied).toEqual([words]);
      await press("Change the wording");
      const field = all(dom.root as unknown as El).find(n => n.tagName === "TEXTAREA") as unknown as { value?: string };
      expect(field.value).toBe(words);
      await press("Done changing");
      expect(new Set(native.calls)).toEqual(new Set(["reword_draft", "share_note"]));
    } finally {
      await act(async () => { root.unmount(); });
      dom.root.removeChild(box);
      if (had) Object.defineProperty(navigator, "clipboard", had); else delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });
});

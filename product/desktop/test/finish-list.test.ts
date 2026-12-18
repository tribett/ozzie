// "Finish setting up" on Today (onboarding spec §4.1): the items in order, only those that apply, one open at a time (the
// first not done), "Not now" collapses, "Hide this list" hides it for good and it never returns by itself, and done-ness
// comes from facts. Rendered as markup for each state, and mounted on the fake document (test/fake-dom.ts) to press.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { text } from "./harness-fakes.js";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
import { FinishSettingUp, finishItems, HIDDEN_LINE, openItem, START_FAILED_LINE, type FinishFacts } from "../src/finish-list.js";
import { finishStore, type KeyValue } from "../src/moments.js";
import { DayProvider, dayWords } from "../src/day-words.js";
import { markPhone } from "../src/phone.js";

const dom = installFakeDom();
const storage = (seed: Record<string, string> = {}) => {
  const map = new Map(Object.entries(seed));
  const kv: KeyValue = { getItem: k => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); } };
  return { map, store: finishStore(() => kv) };
};
/** Nothing left: start answered, nothing else applies. */
const SETTLED: FinishFacts = {
  start: { asked: true, on: true }, service: { deferred: false, watching: true }, kids: { looking: false, answered: true },
  ai: { left: false, chosen: true }, plan: { waiting: false, found: true },
};
const ALL_OPEN: FinishFacts = {
  start: { asked: false, on: false }, service: { deferred: true, watching: false }, kids: { looking: true, answered: false },
  ai: { left: true, chosen: false }, plan: { waiting: true, found: false, service: "Youth Night" },
};
const noop = () => {};
const props = (facts: FinishFacts, store = storage().store) => ({ facts, store, onStartWithMac: noop, onChooseService: noop, onKidsRules: noop, onChooseAi: noop });
const render = (facts: FinishFacts, extra: Partial<ReturnType<typeof props>> & { startFailed?: boolean } = {}) =>
  renderToStaticMarkup(React.createElement(FinishSettingUp, { ...props(facts), ...extra }));

describe("the service item on a phone, which reads the soonest service itself (review of bfa50888)", () => {
  const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 17; Pixel 10) AppleWebKit/537.36", maxTouchPoints: 5 };
  const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 };
  const OPEN: FinishFacts = { ...SETTLED, service: { deferred: true, watching: false } };
  const PHONE_TITLE = "Ozzie hasn't checked a service yet";
  const PHONE_BODY = "It starts with whichever service has the soonest plan in Planning Center.";
  it("promises no choice: its title and sentence say what's true, and its button is Check Planning Center now", () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    try {
      expect(finishItems(OPEN, false, true).find(i => i.id === "service")?.title).toBe(PHONE_TITLE);
      const shown = text(render(OPEN));
      expect(shown).toContain(PHONE_TITLE);
      expect(shown).toContain(PHONE_BODY);
      expect(render(OPEN)).toMatch(/<button[^>]*>Check Planning Center now<\/button>/u);
      for (const choice of ["Choose which service Ozzie watches", "Choose a service", "Until you choose one"]) expect(shown, choice).not.toContain(choice);
    } finally { markPhone({ classList: { add: () => {} } }, MAC); }
  });
  it("where Ozzie couldn't read every service and so asks (past the first 20, or one not read), the choice is real: the words stay", () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    try {
      const asks: FinishFacts = { ...SETTLED, service: { deferred: true, watching: false, asks: true } };
      expect(finishItems(asks, false, true).find(i => i.id === "service")?.title).toBe("Choose which service Ozzie watches");
      const shown = text(render(asks));
      expect(shown).toContain("Ozzie watches one service from your church's Planning Center. Until you choose one, there's nothing for it to keep an eye on.");
      expect(render(asks)).toMatch(/<button[^>]*>Choose a service<\/button>/u);
      expect(shown).not.toContain(PHONE_TITLE);
    } finally { markPhone({ classList: { add: () => {} } }, MAC); }
  });
  it("on a Mac, as it was", () => {
    expect(finishItems(OPEN, false, false).find(i => i.id === "service")?.title).toBe("Choose which service Ozzie watches");
    const shown = text(render(OPEN));
    expect(shown).toContain("Ozzie watches one service from your church's Planning Center. Until you choose one, there's nothing for it to keep an eye on.");
    expect(render(OPEN)).toMatch(/<button[^>]*>Choose a service<\/button>/u);
    expect(shown).not.toContain(PHONE_TITLE);
  });
});

describe("which items, in which order", () => {
  it("the test copy never asks to start with this Mac: it has no login item", () => {
    expect(finishItems({ ...SETTLED, start: { asked: false, on: false } }, true)).toEqual([]);
    expect(finishItems({ ...SETTLED, start: { asked: false, on: false }, ai: { left: true, chosen: false } }, true).map(i => i.id)).toEqual(["ai"]);
  });

  it("a phone never asks to start with this Mac either: it has no login item (issue 76)", () => {
    expect(finishItems({ ...SETTLED, start: { asked: false, on: false } }, false, true)).toEqual([]);
    // Nor to choose AI, which can't be set up on a phone yet (coordinator, 2026-12-03); the Mac still asks (above, below).
    expect(finishItems({ ...SETTLED, start: { asked: false, on: null }, ai: { left: true, chosen: false } }, false, true).map(i => i.id)).toEqual([]);
    expect(finishItems({ ...SETTLED, start: { asked: true, on: null }, ai: { left: true, chosen: false } }, false, false).map(i => i.id)).toEqual(["start", "ai"]);
    // Asked of the page itself: a page marked as a phone's leaves the item out, and Today's card never shows it.
    markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36", maxTouchPoints: 5 });
    try {
      expect(finishItems({ ...SETTLED, start: { asked: false, on: false } })).toEqual([]);
      expect(render({ ...SETTLED, start: { asked: false, on: false }, ai: { left: true, chosen: false } })).not.toContain("this Mac");
    } finally {
      markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 });
    }
    // The Mac, as before.
    expect(finishItems({ ...SETTLED, start: { asked: false, on: false } }).map(i => i.id)).toEqual(["start"]);
  });

  it("lists the spec's items in order, each only when it applies", () => {
    expect(finishItems({ ...SETTLED, start: { asked: false, on: false } }).map(i => i.id)).toEqual(["start"]);
    expect(finishItems({ ...SETTLED, ai: { left: true, chosen: false }, service: { deferred: true, watching: false } }).map(i => i.id)).toEqual(["start", "service", "ai"]);
    expect(finishItems({ ...SETTLED, kids: { looking: true, answered: false } }).map(i => [i.id, i.done])).toEqual([["start", true], ["kids", false]]);
    expect(finishItems(ALL_OPEN.plan.waiting ? { ...SETTLED, plan: ALL_OPEN.plan } : SETTLED).map(i => i.title))
      .toEqual(["Start Ozzie when this Mac starts", "Ozzie is waiting for the next plan"]);
  });

  it("leaves a B1 Church day it can't tell apart to Today's own card, so it is never said twice (issue 58, item 5)", () => {
    const unclear = { ...SETTLED, start: { asked: false, on: false }, plan: { waiting: true, found: false, unclear: true } };
    expect(finishItems(unclear).map(i => i.id)).toEqual(["start"]);
    expect(text(render(unclear))).not.toContain("Choose which plan Ozzie watches");
    expect(text(render(unclear))).not.toContain("waiting for the next plan");
    // Only waiting that ends by itself is the list's.
    expect(finishItems({ ...unclear, plan: { waiting: true, found: false, unclear: false } }).map(i => i.id)).toEqual(["start", "waiting"]);
  });

  it("shows at most four, letting done ones go first, then the last open ones", () => {
    expect(finishItems(ALL_OPEN).map(i => i.id)).toEqual(["start", "service", "kids", "ai"]);
    expect(finishItems({ ...ALL_OPEN, start: { asked: true, on: null } }).map(i => i.id)).toEqual(["service", "kids", "ai", "waiting"]);
  });

  it("computes done from facts: start once answered or already on; the others from what's true now", () => {
    const done = (f: FinishFacts) => Object.fromEntries(finishItems(f).map(i => [i.id, i.done]));
    expect(done({ ...SETTLED, start: { asked: false, on: true } }).start).toBe(true);
    expect(done({ ...SETTLED, start: { asked: true, on: false } }).start).toBe(true);
    expect(done({ ...SETTLED, start: { asked: false, on: null } }).start).toBe(false);
    expect(done({ ...SETTLED, service: { deferred: true, watching: true } }).service).toBe(true);
    expect(done({ ...SETTLED, ai: { left: true, chosen: true } }).ai).toBe(true);
    expect(done({ ...SETTLED, plan: { waiting: true, found: true } }).waiting).toBe(true);
  });

  it("opens the first item not done and not set aside", () => {
    const items = finishItems(ALL_OPEN);
    expect(openItem(items, [])).toBe("start");
    expect(openItem(items, ["start"])).toBe("service");
    expect(openItem(items, ["start", "service", "kids", "ai"])).toBeNull();
    expect(openItem(finishItems({ ...ALL_OPEN, start: { asked: true, on: false } }), [])).toBe("service");
  });
});

describe("the card", () => {
  it("is titled with a count and opens one item, the rest one line each", () => {
    const html = render({ ...ALL_OPEN, start: { asked: true, on: false }, plan: { waiting: false, found: false } });
    expect(text(html)).toMatch(/Finish setting up 1 of 4 done/u);
    expect(html.match(/class="finish-open"/gu)).toHaveLength(1);
    expect(html).toMatch(/<h3 class="finish-item-t" tabindex="-1">Choose which service Ozzie watches<\/h3>/u);
    // Done: a check mark and "done" for VoiceOver; collapsed: one line that opens it.
    expect(html).toContain("<span>Start Ozzie when this Mac starts</span><span class=\"sr-only\">, done</span>");
    expect(html.match(/aria-expanded="false"/gu)).toHaveLength(2);
    // Exactly one primary: the open item's.
    expect(html.match(/btn-primary/gu)).toHaveLength(1);
    expect(text(html)).toContain("Not now");
    expect(text(html)).toContain("Hide this list");
  });

  it("says item 1 of your services, whatever their day, and its two answers, Yes first", () => {
    const html = render(ALL_OPEN);
    expect(text(html)).toContain("Ozzie can only keep an eye on your services while it's running.");
    expect(text(html)).toMatch(/Yes, start Ozzie with this Mac No, I'll open it myself Not now/u);
    const wednesday = dayWords({ sort_date: "2026-11-25T19:00:00Z" }, null);
    const onWednesday = renderToStaticMarkup(React.createElement(DayProvider, { value: wednesday }, React.createElement(FinishSettingUp, props(ALL_OPEN))));
    expect(text(onWednesday)).toContain("Ozzie can only keep an eye on your services while it's running.");
    expect(onWednesday).not.toContain("Sunday");
    expect(render(ALL_OPEN, { startFailed: true })).toContain(`<p role="alert" class="problem finish-problem">${START_FAILED_LINE.replaceAll("'", "&#x27;")}</p>`);
  });

  it("names each item's one button, and the waiting item has none", () => {
    const only = (f: Partial<FinishFacts>) => text(render({ ...SETTLED, ...f }));
    expect(only({ service: { deferred: true, watching: false } })).toContain("Choose a service");
    expect(only({ kids: { looking: true, answered: false } })).toContain("Open Church rules");
    expect(only({ ai: { left: true, chosen: false } })).toMatch(/Choose how Ozzie uses AI .* Choose Not now/u);
    const waiting = render({ ...SETTLED, plan: { waiting: true, found: false, service: "Youth Night" } });
    expect(text(waiting)).toContain("When someone at your church makes the next Youth Night plan in Planning Center Services, Ozzie finds it by itself. It looks again every hour while it's open. If it's the only service with a plan, Ozzie starts watching it by itself; otherwise it asks you on Today.");
    expect(waiting).not.toContain("btn-primary");
    // On a phone, when a phone looks (Pixel, 2026-12-03; issue 76).
    markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Linux; Android 17; Pixel 10) AppleWebKit/537.36", maxTouchPoints: 5 });
    try {
      const onPhone = text(render({ ...SETTLED, plan: { waiting: true, found: false, service: "Youth Night" } }));
      expect(onPhone).toContain("Ozzie finds it by itself. It looks again when you open Ozzie and while it is on your screen, about every hour. If more than one service has a plan, Ozzie starts with the one that comes soonest.");
      expect(onPhone).not.toContain("it asks you on Today");
      expect(onPhone).not.toContain("while it's open");
    } finally {
      markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 });
    }
  });

  it("isn't shown when nothing is left, or once hidden", () => {
    expect(render(SETTLED)).toBe("");
    const { store } = storage({ "ozzie.finish-list.v1": JSON.stringify({ hidden: true, notNow: [] }) });
    expect(render(ALL_OPEN, { store })).toBe("");
  });

  it("never names a person, scores anything or uses the words the app never says", () => {
    const words = text(render(ALL_OPEN)) + text(render({ ...ALL_OPEN, start: { asked: true, on: false } }));
    expect(words).not.toMatch(/\b(skills?|sessions?|agent|log|connector|harness|approve|block|risk|score)\b/iu);
  });
});

describe("pressing it", () => {
  async function mount(facts: FinishFacts, seed: Record<string, string> = {}) {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const s = storage(seed);
    const calls: string[] = [];
    const root = createRoot(dom.root as unknown as Element);
    const draw = (f: FinishFacts) => React.createElement(FinishSettingUp, {
      facts: f, store: s.store, onStartWithMac: yes => calls.push(`start:${yes}`), onChooseService: () => calls.push("service"),
      onKidsRules: () => calls.push("kids"), onChooseAi: () => calls.push("ai"),
    });
    await act(async () => { root.render(draw(facts)); });
    const press = async (label: string) => { const b = dom.button(label); if (!b) throw new Error(`no button ${label}: ${dom.seen()}`); await act(async () => { dom.press(b); }); };
    return { s, calls, press, rerender: (f: FinishFacts) => act(async () => { root.render(draw(f)); }), unmount: () => act(async () => { root.unmount(); }) };
  }

  it("Not now collapses the open item, opens the next, and is remembered", async () => {
    const m = await mount(ALL_OPEN);
    await m.press("Yes, start Ozzie with this Mac");
    expect(m.calls).toEqual(["start:true"]);
    await m.press("Not now");
    expect(m.s.store.get().notNow).toEqual(["start"]);
    expect(dom.seen()).toContain("Ozzie watches one service from your church's Planning Center.");
    expect(dom.seen()).not.toContain("Ozzie can only keep an eye on");
    await m.press("Choose a service");
    expect(m.calls).toEqual(["start:true", "service"]);
    await m.unmount();
  });

  it("a collapsed line opens when pressed, one at a time", async () => {
    const m = await mount(ALL_OPEN);
    await m.press("Choose how Ozzie uses AI");
    expect(dom.seen()).toContain("Everything else works without AI.");
    expect(dom.seen()).not.toContain("Ozzie can only keep an eye on");
    await m.press("Choose");
    expect(m.calls).toEqual(["ai"]);
    await m.unmount();
  });

  it("Hide this list hides it for good: it says so once, and never returns by itself", async () => {
    const m = await mount(ALL_OPEN);
    await m.press("Hide this list");
    expect(m.s.store.get().hidden).toBe(true);
    expect(dom.seen()).toContain(HIDDEN_LINE);
    expect(dom.button("Not now")).toBeNull();
    await m.unmount();
    // Next time Today opens, with new things to finish, still nothing.
    const again = await mount({ ...ALL_OPEN, kids: { looking: true, answered: false } }, { "ozzie.finish-list.v1": JSON.stringify({ hidden: true, notNow: [] }) });
    expect(dom.seen().trim()).toBe("");
    await again.unmount();
  });

  it("an item done since goes to a check mark, and the card leaves when all are done", async () => {
    const m = await mount({ ...SETTLED, start: { asked: false, on: false }, ai: { left: true, chosen: false } });
    expect(dom.seen()).toContain("0 of 2 done");
    await m.rerender({ ...SETTLED, start: { asked: true, on: true }, ai: { left: true, chosen: false } });
    expect(dom.seen()).toContain("1 of 2 done");
    expect(dom.seen()).toContain("Everything else works without AI.");
    await m.rerender({ ...SETTLED, ai: { left: true, chosen: true } });
    expect(dom.seen().trim()).toBe("");
    await m.unmount();
  });
});

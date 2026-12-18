// Android's Back button (issue 76; back-button.ts, docs/planning/mobile-basics.md "Back on Android"): what one press
// does, in order, and that the page listens for it only while Back has something to do in Ozzie, so that on Today with
// nothing open the press is Android's own (Tauri 2.12.4 AppPlugin.kt hands it to the activity only with no listener).
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})), Channel: class {} }));
import { installFakeDom } from "./fake-dom.js";
import { BACK_LISTENER_KEY, backStep, closeTop, forgetLeftListener, HISTORY_MAX, holdBack, openCount, remember, useBackButton, useBackCloses, wentBackTo, type Listen } from "../src/back-button.js";

const dom = installFakeDom();
const h = React.createElement;

describe("what one press of Back does", () => {
  it("closes what is open first; on Today with nothing open leaves Ozzie; elsewhere goes back a page, then to Today", () => {
    const home = "today";
    expect(backStep({ open: 2, history: ["services"], page: "rules", home })).toEqual({ kind: "close" });
    expect(backStep({ open: 1, history: [], page: home, home })).toEqual({ kind: "close" });
    expect(backStep({ open: 0, history: ["today", "services"], page: "rules", home })).toEqual({ kind: "page", to: "services", fromHistory: true });
    // An entry that is this page is passed over.
    expect(backStep({ open: 0, history: ["services", "rules"], page: "rules", home })).toEqual({ kind: "page", to: "services", fromHistory: true });
    expect(backStep({ open: 0, history: [], page: "rules", home })).toEqual({ kind: "page", to: "today", fromHistory: false });
    expect(backStep({ open: 0, history: ["today"], page: "today", home })).toEqual({ kind: "leave" });
    expect(backStep({ open: 0, history: [], page: "today", home })).toEqual({ kind: "leave" });
    // Re-review M1: Today is the last thing before leaving, as an Android app's start screen is, whatever came before it.
    expect(backStep({ open: 0, history: ["services"], page: "today", home })).toEqual({ kind: "leave" });
    expect(backStep({ open: 0, history: ["today", "services", "settings"], page: "today", home })).toEqual({ kind: "leave" });
  });

  it("remembers the pages shown, at most HISTORY_MAX, and going back drops the way it came", () => {
    let h: string[] = [];
    h = remember(h, "today");
    h = remember(h, "services");
    expect(h).toEqual(["today", "services"]);
    expect(wentBackTo(h, "services")).toEqual(["today"]);
    expect(wentBackTo(h, "today")).toEqual([]);
    expect(wentBackTo(h, "rules")).toEqual(h);
    let long: string[] = [];
    for (let i = 0; i < HISTORY_MAX + 5; i++) long = remember(long, `p${i}`);
    expect(long).toHaveLength(HISTORY_MAX);
    expect(long.at(-1)).toBe(`p${HISTORY_MAX + 4}`);
  });

  it("closes the thing opened last first, one per press, and nothing once all are closed", () => {
    const closed: string[] = [];
    const letGo = [holdBack(() => closed.push("Ask")), holdBack(() => closed.push("sheet")), holdBack(() => closed.push("question"))];
    expect(openCount()).toBe(3);
    expect(closeTop()).toBe(true);
    expect(closed).toEqual(["question"]);
    // Closing is the thing's own: it lets go of its place when it is gone.
    letGo[2]!();
    letGo[1]!();
    expect(closeTop()).toBe(true);
    expect(closed).toEqual(["question", "Ask"]);
    letGo[0]!();
    letGo[0]!();
    expect(openCount()).toBe(0);
    expect(closeTop()).toBe(false);
  });
});

describe("the page listens only while Back has something to do", () => {
  let unmount: (() => Promise<void>) | null = null;
  afterEach(async () => { await unmount?.(); unmount = null; });

  async function render(element: React.ReactElement) {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(element); });
    unmount = async () => { await act(async () => { root.unmount(); }); };
    return { act, rerender: async (next: React.ReactElement) => { await act(async () => { root.render(next); }); } };
  }

  function fakeListen() {
    const events = { registered: 0, unregistered: 0, handler: null as null | (() => void) };
    const listen: Listen = async handler => {
      events.registered++;
      events.handler = handler;
      return { unregister: async () => { events.unregistered++; events.handler = null; } };
    };
    return { events, listen };
  }

  function Probe({ on, wanted, onBack, listen }: { on: boolean; wanted: boolean; onBack: () => void; listen: Listen }) {
    useBackButton(on, wanted, onBack, listen);
    return null;
  }

  it("registers while wanted on Android, lets go when not, and calls the latest handler", async () => {
    const { events, listen } = fakeListen();
    const pressed: string[] = [];
    const r = await render(h(Probe, { on: true, wanted: true, onBack: () => pressed.push("first"), listen }));
    expect(events.registered).toBe(1);
    await r.rerender(h(Probe, { on: true, wanted: true, onBack: () => pressed.push("second"), listen }));
    expect(events.registered).toBe(1);
    events.handler!();
    expect(pressed).toEqual(["second"]);
    // Today with nothing open: no listener, so the next press is Android's own Back.
    await r.rerender(h(Probe, { on: true, wanted: false, onBack: () => pressed.push("third"), listen }));
    expect(events.unregistered).toBe(1);
    expect(events.handler).toBeNull();
    await r.rerender(h(Probe, { on: true, wanted: true, onBack: () => pressed.push("third"), listen }));
    expect(events.registered).toBe(2);
  });

  it("never listens on a Mac or an iPhone", async () => {
    const { events, listen } = fakeListen();
    await render(h(Probe, { on: false, wanted: true, onBack: () => {}, listen }));
    expect(events.registered).toBe(0);
  });

  it("lets go at once of a listener that arrives after it is no longer wanted", async () => {
    let arrive: (l: { unregister: () => Promise<void> }) => void = () => {};
    let unregistered = 0;
    const listen: Listen = () => new Promise(resolve => { arrive = resolve; });
    const r = await render(h(Probe, { on: true, wanted: true, onBack: () => {}, listen }));
    await r.rerender(h(Probe, { on: true, wanted: false, onBack: () => {}, listen }));
    await r.act(async () => { arrive({ unregister: async () => { unregistered++; } }); });
    expect(unregistered).toBe(1);
  });

  it("a thing shown holds its place until it closes, and Back calls its latest close", async () => {
    const closed: string[] = [];
    function Sheet({ shown, label }: { shown: boolean; label: string }) {
      useBackCloses(shown, () => closed.push(label));
      return null;
    }
    const r = await render(h(Sheet, { shown: false, label: "first" }));
    expect(openCount()).toBe(0);
    await r.rerender(h(Sheet, { shown: true, label: "first" }));
    await r.rerender(h(Sheet, { shown: true, label: "second" }));
    expect(openCount()).toBe(1);
    closeTop();
    expect(closed).toEqual(["second"]);
    await r.rerender(h(Sheet, { shown: false, label: "second" }));
    expect(openCount()).toBe(0);
  });
  function memoryStore(start: Record<string, string> = {}) {
    const kept = new Map(Object.entries(start));
    return { kept, getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
  }
  function ProbeKept({ wanted, listen, forget, store }: { wanted: boolean; listen: Listen; forget: (id: number) => Promise<unknown>; store: ReturnType<typeof memoryStore> }) {
    useBackButton(true, wanted, () => {}, listen, forget, store);
    return null;
  }

  it("keeps the listening channel's id while it listens, and lets go of the one a page left before a reload (re-review L1)", async () => {
    // The page before the reload listened on channel 41 and never let go (Tauri's Plugin.kt keeps it).
    const store = memoryStore({ [BACK_LISTENER_KEY]: "41" });
    const forgotten: number[] = [];
    const forget = async (id: number) => { forgotten.push(id); };
    let next = 50;
    const unregistered: number[] = [];
    const listen: Listen = async () => { const channelId = next++; return { channelId, unregister: async () => { unregistered.push(channelId); } }; };
    const r = await render(h(ProbeKept, { wanted: true, listen, forget, store }));
    expect(forgotten).toEqual([41]);
    expect(store.kept.get(BACK_LISTENER_KEY)).toBe("50");
    // Not listening (Today, nothing open): its own listener is let go and no id is kept.
    await r.rerender(h(ProbeKept, { wanted: false, listen, forget, store }));
    expect(unregistered).toEqual([50]);
    expect(store.kept.has(BACK_LISTENER_KEY)).toBe(false);
    // Listening again keeps the new id, and only a reload's leftover is ever forgotten by id.
    await r.rerender(h(ProbeKept, { wanted: true, listen, forget, store }));
    expect(store.kept.get(BACK_LISTENER_KEY)).toBe("51");
    expect(forgotten).toEqual([41]);
  });

  it("lets go of a leftover even on Today with nothing open, and of nothing when nothing is kept", async () => {
    const store = memoryStore({ [BACK_LISTENER_KEY]: "7" });
    const forgotten: number[] = [];
    const forget = async (id: number) => { forgotten.push(id); };
    const { events, listen } = fakeListen();
    await render(h(ProbeKept, { wanted: false, listen, forget, store }));
    expect(forgotten).toEqual([7]);
    expect(events.registered).toBe(0);
    expect(store.kept.size).toBe(0);
    forgetLeftListener(forget, memoryStore());
    forgetLeftListener(forget, memoryStore({ [BACK_LISTENER_KEY]: "not a number" }));
    forgetLeftListener(forget, null);
    expect(forgotten).toEqual([7]);
  });

  it("the default way to let go is the app plugin's own remove_listener for the back-button event", async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    vi.mocked(invoke).mockClear();
    forgetLeftListener(undefined, memoryStore({ [BACK_LISTENER_KEY]: "12" }));
    expect(invoke).toHaveBeenCalledWith("plugin:app|remove_listener", { event: "back-button", channelId: 12 });
  });
});

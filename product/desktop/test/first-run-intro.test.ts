// First run's three first screens (owner decision 2026-12-01, issue 64), mounted: Next and Back move between them, focus
// goes to each screen's title, Get started goes on to the step before the browser and Back there comes back to the last
// of them, and a Mac set up before never sees them again. Fictional data only; nothing native runs.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));
import { FirstRun } from "../src/setup-flow.js";
import { SystemFirstRun } from "../src/system-setup.js";
import { UNKNOWN_WORDS } from "../src/day-words.js";
import type { ChurchSystemState } from "../src/church-system.js";
import { INTRO, introSteps } from "../src/first-run-screens.js";
import { firstRunScreen, setupMemory, type SetupMemory } from "../src/first-run-state.js";
import type { ConnectionStatus } from "../src/connection.js";
import type { Settings } from "../src/sunday-source.js";

const dom = installFakeDom({ focus: true });
const tick = () => new Promise(r => setTimeout(r, 0));
const FRESH: Settings = { clientId: "", organization: "", serviceTypeId: "", planId: "" };
const BROWSER_TITLE = "Next, allow Ozzie to read your Planning Center";

async function mount(over: Partial<React.ComponentProps<typeof FirstRun>> = {}) {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const left = vi.fn();
  const example = vi.fn();
  const kept = new Map<string, string>();
  const memory = setupMemory({ getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } });
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => {
    root.render(React.createElement(FirstRun, {
      status: null, settings: FRESH, onSettings() {}, onStatus() {}, start: "first", builtIn: true, memory,
      read: () => new Promise<never>(() => {}), result: null, rules: false, intervalMinutes: 60, nowMs: Date.UTC(2026, 10, 20, 15),
      onExample: example, onLeave: left, onDeferred() {}, ...over,
    }));
  });
  const press = async (label: string) => {
    const b = dom.button(label);
    if (!b) throw new Error(`no button "${label}" in: ${dom.seen().slice(0, 400)}`);
    await act(async () => { dom.press(b); await tick(); });
  };
  /** The title the keyboard focus is on, as VoiceOver reads it. */
  const focused = () => {
    const at = dom.focused() as unknown as { tagName?: string; textContent?: string } | null;
    return at?.tagName === "H1" ? at.textContent : null;
  };
  return { press, focused, left, example, kept, unmount: () => act(async () => { root.unmount(); }) };
}

describe("the three first screens, mounted", () => {
  it("Next and Back move one screen at a time, and focus goes to each title with its place said", async () => {
    const r = await mount();
    expect(r.focused()).toBe("1 of 3: Ozzie helps you get ready for Sunday");
    expect(dom.button("Back")).toBeNull();
    await r.press("Next");
    expect(r.focused()).toBe("2 of 3: What Ozzie does, and never does");
    expect(dom.seen()).toContain("People decide and people go.");
    expect(dom.seen()).not.toContain(INTRO.body["planning-center"]);
    await r.press("Next");
    expect(r.focused()).toBe("3 of 3: What happens next");
    expect(dom.button("Next")).toBeNull();
    await r.press("Back");
    expect(r.focused()).toBe("2 of 3: What Ozzie does, and never does");
    await r.press("Back");
    expect(r.focused()).toBe("1 of 3: Ozzie helps you get ready for Sunday");
    expect(r.left).not.toHaveBeenCalled();
    await r.unmount();
  });

  it("Get started goes to the step before the browser, whose Back comes back to the last screen", async () => {
    const r = await mount();
    await r.press("Next"); await r.press("Next");
    await r.press("Get started");
    expect(dom.seen()).toContain(BROWSER_TITLE);
    expect(r.focused()).toBe(`Step 1 of 3: ${BROWSER_TITLE}`);
    await r.press("Back");
    expect(r.focused()).toBe("3 of 3: What happens next");
    expect(r.left).not.toHaveBeenCalled();
    await r.unmount();
  });

  it("the last screen's example link opens the example church, as the first screen's did", async () => {
    const r = await mount();
    await r.press("Next"); await r.press("Next");
    await r.press("See an example church first");
    expect(r.example).toHaveBeenCalledTimes(1);
    expect(JSON.parse(r.kept.get("ozzie.setup.v2")!)).toMatchObject({ exampleSeen: true });
    await r.unmount();
  });

  it("every promise is still one tap away, from the second screen", async () => {
    const r = await mount();
    await r.press("Next");
    await r.press("Read all of Ozzie's promises");
    expect(dom.seen()).toContain("What Ozzie does, and what it never does");
    expect(dom.seen()).toContain("Everything Ozzie can read from Planning Center");
    await r.unmount();
  });
});

describe("Back, from each place it leads (review L7)", () => {
  it("from the second screen to the first keeps Use a different system there", async () => {
    const chooseAgain = vi.fn();
    const r = await mount({ onChooseAgain: chooseAgain });
    expect(dom.button("Use a different system")).not.toBeNull();
    await r.press("Next");
    expect(dom.button("Use a different system")).toBeNull();
    await r.press("Back");
    expect(r.focused()).toBe("1 of 3: Ozzie helps you get ready for Sunday");
    await r.press("Use a different system");
    expect(chooseAgain).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it("a Mac never connected that opens at the step before the browser (Today's Connect) goes Back to the last screen", async () => {
    const r = await mount({ start: "browser" });
    expect(dom.seen()).toContain(BROWSER_TITLE);
    await r.press("Back");
    expect(r.focused()).toBe("3 of 3: What happens next");
    expect(r.left).not.toHaveBeenCalled();
    await r.unmount();
  });
});

describe("B1 Church and Breeze see them in their own words, before their own connect step", () => {
  async function mountSystem(main: "b1" | "breeze", resultSeen = false, aiOffered = false) {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const state: ChurchSystemState = { main, connection: null, genesis: null };
    const chooseAgain = vi.fn();
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => {
      root.render(React.createElement(SystemFirstRun, {
        state, onState() {}, start: "connect", read: () => new Promise<never>(() => {}), result: null, day: UNKNOWN_WORDS, aiOffered, setUpBefore: resultSeen,
        onLeave() {}, onChooseAgain: chooseAgain, nowMs: Date.UTC(2026, 10, 20, 15), onExample() {},
        bridge: { connect: () => new Promise<never>(() => {}), choices: () => new Promise<never>(() => {}) },
      }));
    });
    const press = async (label: string) => {
      const b = dom.button(label);
      if (!b) throw new Error(`no button "${label}" in: ${dom.seen().slice(0, 400)}`);
      await act(async () => { dom.press(b); await tick(); });
    };
    return { press, chooseAgain, unmount: () => act(async () => { root.unmount(); }) };
  }

  it("B1 Church: its sentence and promise, then Get started to Connect B1 Church, whose Back comes back", async () => {
    const r = await mountSystem("b1");
    expect(dom.seen()).toContain(INTRO.body.b1);
    expect(dom.seen()).not.toContain("Planning Center");
    await r.press("Next");
    expect(dom.seen()).toContain("It only reads. It never changes B1 Church.");
    expect(dom.button("Read all of Ozzie's promises")).toBeNull();
    await r.press("Next");
    expect(dom.seen()).toContain("Sign in to B1 Church: paste your church's key here.");
    await r.press("Get started");
    expect(dom.seen()).toContain("Connect B1 Church");
    await r.press("Back");
    expect(dom.seen()).toContain("3 of 3: What happens next");
    expect(r.chooseAgain).not.toHaveBeenCalled();
    await r.unmount();
  });

  it("Breeze: its own sentence, and Use a different system from the first screen", async () => {
    const r = await mountSystem("breeze");
    expect(dom.seen()).toContain(INTRO.body.breeze);
    await r.press("Use a different system");
    expect(r.chooseAgain).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it("AI chosen without a result (the example church, Settings) still shows them (re-review M2)", async () => {
    const r = await mountSystem("breeze", false, true);
    expect(dom.seen()).toContain(INTRO.body.breeze);
    await r.unmount();
  });

  it("a Mac that has seen a first result before goes straight to the connect step, as it always did", async () => {
    const r = await mountSystem("b1", true);
    expect(dom.seen()).toContain("Connect B1 Church");
    for (const title of INTRO.titles) expect(dom.seen()).not.toContain(title);
    await r.press("Use a different system");
    expect(r.chooseAgain).toHaveBeenCalledTimes(1);
    await r.unmount();
  });
});

describe("a Mac set up before never sees them again", () => {
  it("one with a church kept in Settings goes straight to the step before the browser, and Back goes to Today", async () => {
    const r = await mount({ settings: { ...FRESH, organization: "1001" }, status: { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null } as ConnectionStatus });
    expect(dom.seen()).toContain(BROWSER_TITLE);
    expect(dom.seen()).not.toContain(INTRO.titles[0]);
    await r.press("Back");
    expect(r.left).toHaveBeenCalledWith("today");
    expect(dom.seen()).not.toContain(INTRO.titles[0]);
    await r.unmount();
  });

  it("one that has seen a first result on any system does too", async () => {
    const kept = new Map<string, string>([["ozzie.setup.v2", JSON.stringify({ resultSeen: true })]]);
    const memory = setupMemory({ getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } });
    const r = await mount({ memory });
    expect(dom.seen()).toContain(BROWSER_TITLE);
    for (const title of INTRO.titles) expect(dom.seen()).not.toContain(title);
    await r.unmount();
  });

  it("AI chosen alone (from the example church or Settings) isn't being set up: the three screens still show (re-review M2)", async () => {
    // As 0.14 keeps it: `resultSeen` written beside `aiOffered`, so the pre-0.14 reading (first-run-state.ts) doesn't apply.
    const kept = new Map<string, string>([["ozzie.setup.v2", JSON.stringify({ aiOffered: true, aiAnswer: "none", resultSeen: false })]]);
    const memory = setupMemory({ getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } });
    const r = await mount({ memory });
    expect(r.focused()).toBe("1 of 3: Ozzie helps you get ready for Sunday");
    await r.unmount();
  });

  it("one with a saved check (connecting again) does too, with no step counter", async () => {
    const r = await mount({ again: true });
    expect(dom.seen()).toContain("Connect Planning Center again");
    for (const title of INTRO.titles) expect(dom.seen()).not.toContain(title);
    await r.unmount();
  });

  it("one connected, watching and with a result seen never opens first run at all", () => {
    const memory: SetupMemory = { aiOffered: true, exampleSeen: false, lastAttempt: null, aiAnswer: "none", resultSeen: true };
    const connected: ConnectionStatus = { state: "connected", organization: "1001", checked_at_ms: Date.UTC(2026, 10, 20, 15), source: "", problem: null };
    expect(firstRunScreen({ status: connected, watching: true, resultSeen: true, memory })).toBeNull();
    // Its saved sign-in not known yet at launch: still not opened.
    expect(firstRunScreen({ status: null, watching: true, resultSeen: true, memory })).toBeNull();
  });
});

describe("the third screen's steps (0.14 integration review L1)", () => {
  it("leave the AI step off once the AI screen was already offered, and keep it otherwise", () => {
    for (const system of ["planning-center", "b1", "breeze"] as const) {
      expect(introSteps(system)).toEqual([INTRO.firstStep[system], ...INTRO.laterSteps]);
      expect(introSteps(system, true)).toEqual([INTRO.firstStep[system], INTRO.laterSteps[0]]);
      expect(introSteps(system, true).join(" ")).not.toMatch(/uses AI/);
    }
  });
});

// "Move Ozzie to your Applications folder" (issue 63): asked before anything else only where native code says Ozzie
// can't keep itself up to date or start with the Mac (a disk image or macOS's temporary place, never when the login item
// opened it: owner, 2026-12-01); "Not now" shows the app as usual for this launch. The gate is mounted on the fake
// document (test/fake-dom.ts) with a fake native side; native code's own decisions are tested in install_place.rs.
import React from "react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
const invoke = vi.hoisted(() => vi.fn<(command: string) => Promise<unknown>>(async () => undefined));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
import {
  asksToMove, canTryAgain, INSTALL_GATE, installPlace, isProblem, leaving, MOVED_TEXT, movedLine, MOVING, STATUS_WAIT_MS, type InstallPlaceApi, type Moved,
  type Opened, type PlaceView,
} from "../src/install-place.js";
import { InstallGate } from "../src/install-gate.js";

const dom = installFakeDom({ focus: true });
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const APP_TEXT = "The app itself";
const TheApp = () => React.createElement("p", null, APP_TEXT);

/** Native code's answer: where this copy runs, and whether to ask (as install_place.rs `shows` decides). */
const asked = (opened: Opened, asks = opened === "disk-image" || opened === "translocated"): PlaceView => ({ opened, asks });
/** A fake native side: its answer (or a failure, or none ever), and what each click answers, in turn. */
function fake(view: PlaceView | Error | "never", answers: (Moved | Error)[] = []) {
  const moves: number[] = [];
  let settle: ((m: Moved) => void) | null = null;
  const api: InstallPlaceApi = {
    status: () => view === "never" ? new Promise<PlaceView>(() => {}) : view instanceof Error ? Promise.reject(view) : Promise.resolve(view),
    move: () => {
      moves.push(moves.length);
      const next = answers.shift();
      if (next === undefined) return new Promise<Moved>(resolve => { settle = resolve; });
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
  };
  return { api, moves, finish: (m: Moved) => settle?.(m) };
}
async function mount(api: InstallPlaceApi) {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(React.createElement(InstallGate, { api, children: React.createElement(TheApp) })); });
  return {
    act,
    press: async (label: string) => {
      const button = dom.button(label);
      if (!button) throw new Error(`no button ${label}`);
      await act(async () => { dom.press(button); });
    },
    unmount: async () => { await act(async () => { root.unmount(); }); },
  };
}
type Node = { childNodes?: Node[]; getAttribute?: (name: string) => string | null; textContent?: string };
/** The element with this id under the fake document's root. */
function byId(id: string, node: Node = dom.root as unknown as Node): Node | null {
  if (node.getAttribute?.("id") === id) return node;
  for (const child of node.childNodes ?? []) { const found = byId(id, child); if (found) return found; }
  return null;
}
afterEach(() => { vi.useRealTimers(); });

describe("the words", () => {
  it("are the owner's, word for word (issue 63)", () => {
    expect(INSTALL_GATE).toEqual({
      title: "Move Ozzie to your Applications folder",
      body: "Ozzie is open from the download, so it can't keep itself up to date or start with your Mac.",
      move: "Move Ozzie to Applications",
      notNow: "Not now",
    });
  });

  it("after the click are the owner's, word for word (2026-12-01)", () => {
    expect(MOVING).toBe("Moving Ozzie to Applications…");
    expect(MOVED_TEXT).toEqual({
      reopening: "Ozzie is in your Applications folder now and is reopening from there.",
      "opening-installed": "Ozzie is already in your Applications folder, so that copy is opening now.",
      "in-use": "An older Ozzie is open from your Applications folder. Quit it, then choose Move Ozzie to Applications again.",
      taken: "Something else named Ozzie is already in your Applications folder, so it was left as it is. Choose Not now to keep using Ozzie from here.",
      failed: "Ozzie couldn't be moved to Applications. Try again, or choose Not now.",
    });
  });

  it("say what happened after the click in plain words, never the product's inner words", () => {
    const all = [MOVING, ...Object.values(MOVED_TEXT)];
    for (const line of all) {
      expect(line).not.toMatch(/\b(log|session|agent|skill|connector|harness|translocat|quarantine|bundle|error)\b/iu);
      expect(line).not.toMatch(/\/|~|\.app\b/u);
    }
    expect(movedLine(null)).toBeNull();
    expect(movedLine("not-needed")).toBeNull();
    expect(movedLine("failed")).toBe(MOVED_TEXT.failed);
    expect((["in-use", "taken", "failed"] as const).map(isProblem)).toEqual([true, true, true]);
    expect(([null, "reopening", "opening-installed", "not-needed"] as const).map(isProblem)).toEqual([false, false, false, false]);
  });
});

describe("whether to ask", () => {
  it("asks only from a disk image or macOS's temporary place, and only when native code says to", () => {
    for (const opened of ["disk-image", "translocated"] as const) {
      expect(asksToMove(asked(opened)), opened).toBe(true);
      // Opened by the login item: native code says not to, so the app starts and its checks run.
      expect(asksToMove(asked(opened, false)), opened).toBe(false);
    }
    for (const opened of ["in-place", "not-an-app"] as const) {
      expect(asksToMove(asked(opened)), opened).toBe(false);
      expect(asksToMove(asked(opened, true)), opened).toBe(false);
    }
    expect(asksToMove(null)).toBe(false);
  });

  it("offers another try only where one could help, and nothing once Ozzie is reopening", () => {
    expect([null, "in-use", "failed"].map(m => canTryAgain(m as Moved | null))).toEqual([true, true, true]);
    expect((["reopening", "opening-installed", "taken"] as const).map(canTryAgain)).toEqual([false, false, false]);
    expect((["reopening", "opening-installed"] as const).map(leaving)).toEqual([true, true]);
    expect(([null, "in-use", "taken", "failed"] as const).map(leaving)).toEqual([false, false, false, false]);
  });

  it("asks native code with exactly two commands and no arguments: every path stays native", async () => {
    invoke.mockClear();
    invoke.mockResolvedValueOnce(asked("disk-image")).mockResolvedValueOnce("reopening");
    await expect(installPlace.status()).resolves.toEqual({ opened: "disk-image", asks: true });
    await expect(installPlace.move()).resolves.toBe("reopening");
    expect(invoke.mock.calls).toEqual([["install_place"], ["install_place_move"]]);
  });
});

describe("the gate", () => {
  it("shows the question first, from a disk image, and none of the app", async () => {
    const { api } = fake(asked("disk-image"));
    const view = await mount(api);
    const seen = dom.seen();
    expect(seen).toContain(INSTALL_GATE.title);
    expect(seen).toContain(INSTALL_GATE.body);
    expect(dom.button(INSTALL_GATE.move)).not.toBeNull();
    expect(dom.button(INSTALL_GATE.notNow)).not.toBeNull();
    expect(seen).not.toContain(APP_TEXT);
    // Keyboard and VoiceOver start on the title; the status and alert regions are there, empty, from the start.
    expect(dom.focused()?.getAttribute("id")).toBe("ig-title");
    expect(byId("ig-status")?.getAttribute?.("role")).toBe("status");
    expect(byId("ig-alert")?.getAttribute?.("role")).toBe("alert");
    expect([byId("ig-status")?.textContent, byId("ig-alert")?.textContent]).toEqual(["", ""]);
    await view.unmount();
  });

  it("Not now shows the app as usual, for this launch", async () => {
    const { api, moves } = fake(asked("translocated"));
    const view = await mount(api);
    await view.press(INSTALL_GATE.notNow);
    expect(dom.seen()).toContain(APP_TEXT);
    expect(dom.seen()).not.toContain(INSTALL_GATE.title);
    expect(moves).toEqual([]);
    await view.unmount();
    // The next launch asks again: nothing about Not now is kept.
    const again = await mount(fake(asked("translocated")).api);
    expect(dom.seen()).toContain(INSTALL_GATE.title);
    await again.unmount();
  });

  it("isn't shown where Ozzie updates in place, for a developer build, at login, or when native code can't say", async () => {
    for (const answer of [asked("in-place"), asked("not-an-app"), asked("disk-image", false), new Error("no native side")]) {
      const view = await mount(fake(answer).api);
      expect(dom.seen()).toBe(APP_TEXT);
      await view.unmount();
    }
  });

  it("shows the app as usual when native code hasn't answered within five seconds", async () => {
    vi.useFakeTimers();
    expect(STATUS_WAIT_MS).toBe(5000);
    const view = await mount(fake("never").api);
    expect(dom.seen()).toBe("");
    await view.act(async () => { vi.advanceTimersByTime(STATUS_WAIT_MS - 1); });
    expect(dom.seen()).toBe("");
    await view.act(async () => { vi.advanceTimersByTime(1); });
    expect(dom.seen()).toBe(APP_TEXT);
    await view.unmount();
  });

  it("moves once on the click, says so while it works, then that Ozzie is reopening, with nothing left to press", async () => {
    const f = fake(asked("disk-image"));
    const view = await mount(f.api);
    await view.press(INSTALL_GATE.move);
    expect(f.moves).toHaveLength(1);
    expect(dom.seen()).toContain(MOVING);
    expect(byId("ig-status")?.textContent).toBe(MOVING);
    // A second press while it works does nothing.
    const busy = dom.button(INSTALL_GATE.move);
    expect(busy?.getAttribute("disabled")).not.toBeNull();
    await view.act(async () => { f.finish("reopening"); });
    expect(dom.seen()).toContain(MOVED_TEXT.reopening);
    expect(byId("ig-status")?.textContent).toBe(MOVED_TEXT.reopening);
    expect(byId("ig-alert")?.textContent).toBe("");
    expect(dom.button(INSTALL_GATE.move)).toBeNull();
    expect(dom.button(INSTALL_GATE.notNow)).toBeNull();
    await view.unmount();
  });

  it("an Ozzie as new already in Applications opens instead, and that is said", async () => {
    const f = fake(asked("disk-image"), ["opening-installed"]);
    const view = await mount(f.api);
    await view.press(INSTALL_GATE.move);
    expect(dom.seen()).toContain(MOVED_TEXT["opening-installed"]);
    expect(dom.button(INSTALL_GATE.move)).toBeNull();
    await view.unmount();
  });

  it("an older Ozzie that is open, or a failure, can be tried again; something else in the way can't", async () => {
    const f = fake(asked("translocated"), ["in-use", new Error("gone"), "taken"]);
    const view = await mount(f.api);
    // Each is said in the alert region, and the focus moves to it so the person hears what to do.
    for (const [ending, text] of [["in-use", MOVED_TEXT["in-use"]], ["failed", MOVED_TEXT.failed], ["taken", MOVED_TEXT.taken]] as const) {
      await view.press(INSTALL_GATE.move);
      expect(byId("ig-alert")?.textContent, ending).toBe(text);
      expect(byId("ig-status")?.textContent, ending).toBe("");
      expect(dom.focused()?.getAttribute("id"), ending).toBe("ig-alert");
    }
    expect(dom.button(INSTALL_GATE.move)).toBeNull();
    // Not now still shows the app.
    await view.press(INSTALL_GATE.notNow);
    expect(dom.seen()).toContain(APP_TEXT);
    expect(f.moves).toHaveLength(3);
    await view.unmount();
  });

  it("goes straight to the app when native code finds there was nothing to move", async () => {
    const view = await mount(fake(asked("translocated"), ["not-needed"]).api);
    await view.press(INSTALL_GATE.move);
    expect(dom.seen()).toBe(APP_TEXT);
    await view.unmount();
  });
});

describe("where it sits", () => {
  it("is around the whole app, its own component, apart from the first-run screens", () => {
    expect(source("../src/main.tsx")).toContain("<InstallGate><App /></InstallGate>");
    const gate = source("../src/install-gate.tsx");
    expect([...gate.matchAll(/from "([^"]+)"/gu)].map(m => m[1])).toEqual(["react", "./install-place.js"]);
    expect(source("../src/App.tsx")).not.toContain("install-gate");
  });

  it("uses native code's own names for every place and ending", () => {
    const native = source("../src-tauri/src/install_place.rs");
    const kebab = (name: string) => name.replace(/[A-Z]/gu, (c, at: number) => `${at ? "-" : ""}${c.toLowerCase()}`);
    const variants = (type: string) => {
      const body = new RegExp(String.raw`pub enum ${type} \{([\s\S]*?)\n\}`, "u").exec(native)?.[1] ?? "";
      return [...body.matchAll(/^ {4}([A-Z]\w*),?$/gmu)].map(m => kebab(m[1]!));
    };
    expect(variants("Opened").sort()).toEqual(["disk-image", "in-place", "not-an-app", "translocated"]);
    expect(native).toMatch(/pub struct PlaceView \{\s+pub opened: Opened,\s+pub asks: bool,\s+\}/u);
    expect(variants("Moved").sort()).toEqual(["failed", "in-use", "not-needed", "opening-installed", "reopening", "taken"]);
    expect(source("../src-tauri/src/main.rs")).toMatch(/install_place::install_place,\s+install_place::install_place_move,/u);
  });
});

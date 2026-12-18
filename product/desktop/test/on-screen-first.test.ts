// On an iPhone or iPad, iOS can start Ozzie in the background for a check while it is closed, and the page loads then
// too: launch's check of the saved sign-in (which renews it) and Ozzie's own checks wait until Ozzie is on screen (review
// round 1, N1), never forever on a silent iOS (review round 2, R6), and never on the document's word alone once iOS says
// no; and what needs a person who can see Ozzie (a notice marked seen, Today's calendars) takes iOS's word as well as the
// document's (R7). A Mac and Android start at once, exactly as before.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ASK_MS, onScreenFirst, withIos, type NativeOnScreen } from "../src/on-screen-first.js";
import type { WindowVisible } from "../src/window-visible.js";

/** The document's word, as createWindowVisible gives it: told at once, then after every change. */
function pageFake(visible: boolean) {
  const listeners = new Set<(visible: boolean) => void>();
  let now = visible;
  const page: WindowVisible = {
    visible: () => now,
    subscribe(listener) { listeners.add(listener); listener(now); return () => { listeners.delete(listener); }; },
    stop: () => listeners.clear(),
  };
  return { page, listeners, set(visible: boolean) { now = visible; for (const l of [...listeners]) l(visible); } };
}

/** iOS's word: each question waits for the test's answer; native's "came on screen" told by the test. */
function nativeFake(listening: "at-once" | "never" | "later" = "at-once") {
  const asked: ((on: boolean) => void)[] = [];
  const heard = new Set<() => void>();
  let ready: (() => void) | null = null;
  const native: NativeOnScreen = {
    onScreen: () => new Promise<boolean>(answer => { asked.push(answer); }),
    listen: heard_ => {
      const listened = () => { heard.add(heard_); return () => { heard.delete(heard_); }; };
      if (listening === "at-once") return Promise.resolve(listened());
      if (listening === "never") return new Promise(() => {});
      return new Promise(resolve => { ready = () => resolve(listened()); });
    },
  };
  return { native, asked, heard, tell: () => { for (const l of [...heard]) l(); }, listenNow: () => ready?.() };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("on an iPhone or iPad, Ozzie is on screen when the document is visible and iOS says so (review round 2, R7)", () => {
  it("hidden: not on screen and iOS isn't asked; shown: on screen only once iOS says so; hidden again: off at once", async () => {
    const p = pageFake(false);
    const n = nativeFake();
    const screen = withIos(p.page, n.native);
    const seen: boolean[] = [];
    screen.subscribe(v => seen.push(v));
    await flush();
    expect(screen.visible()).toBe(false);
    expect(n.asked).toHaveLength(0);
    // A launch in the background whose document says visible: iOS says no, so nothing that needs a person runs.
    p.set(true);
    expect(n.asked).toHaveLength(1);
    expect(screen.visible()).toBe(false);
    n.asked[0]!(false);
    await flush();
    expect(screen.visible()).toBe(false);
    // Ozzie came on screen: native says so, iOS is asked again and agrees.
    n.tell();
    expect(n.asked).toHaveLength(2);
    n.asked[1]!(true);
    await flush();
    expect(screen.visible()).toBe(true);
    expect(seen.at(-1)).toBe(true);
    // Left the screen: off at once, iOS not asked; back: off until iOS says so again.
    p.set(false);
    expect(screen.visible()).toBe(false);
    expect(n.asked).toHaveLength(2);
    p.set(true);
    expect(screen.visible()).toBe(false);
    n.asked[2]!(true);
    await flush();
    expect(screen.visible()).toBe(true);
  });

  it("an answer that never comes, or fails, leaves the document's word after a few seconds at most (R6)", async () => {
    const p = pageFake(true);
    const n = nativeFake();
    const screen = withIos(p.page, n.native);
    await flush();
    expect(n.asked.length).toBeGreaterThanOrEqual(1);
    expect(screen.visible()).toBe(false);
    await vi.advanceTimersByTimeAsync(ASK_MS);
    expect(screen.visible()).toBe(true);
    expect(ASK_MS).toBeLessThanOrEqual(5_000);
    const failing = withIos(pageFake(true).page, { onScreen: () => Promise.reject(new Error("unavailable")), listen: async () => () => undefined });
    await flush();
    expect(failing.visible()).toBe(true);
  });

  it("an answer that comes after the few seconds is still taken while no newer question was asked (review round 3, P1)", async () => {
    const p = pageFake(true);
    const n = nativeFake("never");
    const screen = withIos(p.page, n.native);
    expect(n.asked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(ASK_MS);
    expect(screen.visible()).toBe(true);
    // iOS answers at last: no. Taken, and kept.
    n.asked[0]!(false);
    await flush();
    expect(screen.visible()).toBe(false);
  });

  it("once iOS said no, a silent or failed answer keeps the no until native says Ozzie came on screen (review round 3, P1)", async () => {
    // Native's word never heard: only a hide and a show ask again.
    const p = pageFake(true);
    const n = nativeFake("never");
    const screen = withIos(p.page, n.native);
    let started = 0;
    onScreenFirst(() => { started += 1; }, { ios: true, screen });
    n.asked[0]!(false);
    await flush();
    expect(screen.visible()).toBe(false);
    p.set(false);
    p.set(true);
    expect(n.asked).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(ASK_MS * 10);
    expect(screen.visible()).toBe(false);
    expect(started).toBe(0);
    // A failed answer keeps it too; native saying Ozzie came on screen (iOS's own word) ends it.
    const answers: (boolean | Error)[] = [false, new Error("unavailable"), new Error("unavailable")];
    let heard: (() => void) | null = null;
    const failing = pageFake(true);
    const screen2 = withIos(failing.page, {
      onScreen: () => { const a = answers.shift(); return a instanceof Error || a === undefined ? Promise.reject(a ?? new Error("none")) : Promise.resolve(a); },
      listen: tell => { heard = tell; return Promise.resolve(() => undefined); },
    });
    await flush();
    expect(screen2.visible()).toBe(false);
    failing.set(false);
    failing.set(true);
    await flush();
    expect(screen2.visible()).toBe(false);
    heard!();
    await flush();
    expect(screen2.visible()).toBe(true);
  });

  it("a no to a question asked before native said Ozzie came on screen never brings the no back (review round 4, E)", async () => {
    const p = pageFake(true);
    const n = nativeFake();
    const screen = withIos(p.page, n.native);
    await flush();
    expect(n.asked).toHaveLength(1);
    // Native says Ozzie came on screen while the first question is still out; then that question's answer, no, comes.
    n.tell();
    n.asked[0]!(false);
    await flush();
    expect(screen.visible()).toBe(false);
    // Asked again after it: iOS silent. The no from before native's word is over, so the document's word counts.
    expect(n.asked).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(ASK_MS);
    expect(screen.visible()).toBe(true);
  });

  it("an answer to a question asked before a hide is never taken (review round 3, P1)", async () => {
    const p = pageFake(true);
    const n = nativeFake("never");
    const screen = withIos(p.page, n.native);
    p.set(false);
    p.set(true);
    expect(n.asked).toHaveLength(2);
    n.asked[0]!(true);
    await flush();
    expect(screen.visible()).toBe(false);
    n.asked[1]!(false);
    await flush();
    // Neither the older question's answer nor its few seconds run out change anything.
    await vi.advanceTimersByTimeAsync(ASK_MS * 2);
    expect(screen.visible()).toBe(false);
  });

  it("native saying Ozzie came on screen while the document is hidden asks iOS nothing (review round 3, P2)", async () => {
    const p = pageFake(false);
    const n = nativeFake();
    const screen = withIos(p.page, n.native);
    let started = 0;
    onScreenFirst(() => { started += 1; }, { ios: true, screen });
    await flush();
    n.tell();
    await vi.advanceTimersByTimeAsync(ASK_MS * 10);
    expect(n.asked).toHaveLength(0);
    expect(screen.visible()).toBe(false);
    expect(started).toBe(0);
  });

  it("asks at once without waiting for native's word to be heard, and again once it can be (R6)", async () => {
    const p = pageFake(true);
    const never = nativeFake("never");
    const screen = withIos(p.page, never.native);
    expect(never.asked).toHaveLength(1);
    never.asked[0]!(true);
    await flush();
    expect(screen.visible()).toBe(true);
    // Heard only later: asked again then, so Ozzie coming on screen in between is never missed.
    const later = nativeFake("later");
    const waiting = withIos(pageFake(true).page, later.native);
    expect(later.asked).toHaveLength(1);
    later.asked[0]!(false);
    await flush();
    later.listenNow();
    await flush();
    expect(later.asked).toHaveLength(2);
    later.asked[1]!(true);
    await flush();
    expect(waiting.visible()).toBe(true);
  });

  it("one question at a time: told meanwhile, asked once more after it", async () => {
    const p = pageFake(true);
    const n = nativeFake();
    withIos(p.page, n.native);
    await flush();
    const before = n.asked.length;
    n.tell();
    n.tell();
    expect(n.asked).toHaveLength(before);
    n.asked[before - 1]!(false);
    await flush();
    expect(n.asked).toHaveLength(before + 1);
  });

  it("stops listening when stopped", async () => {
    const p = pageFake(true);
    const n = nativeFake();
    const screen = withIos(p.page, n.native);
    await flush();
    screen.stop();
    expect(n.heard.size).toBe(0);
    expect(p.listeners.size).toBe(0);
  });
});

describe("launch waits for Ozzie to be on screen on an iPhone or iPad (review round 1, N1; round 2, R6)", () => {
  it("starts at once on a Mac or Android, without asking anything", () => {
    const p = pageFake(false);
    let started = 0;
    onScreenFirst(() => { started += 1; }, { ios: false, screen: p.page });
    expect(started).toBe(1);
    expect(p.listeners.size).toBe(0);
  });

  it("starts once Ozzie is on screen, once, and stops listening", async () => {
    const p = pageFake(false);
    const n = nativeFake();
    const screen = withIos(p.page, n.native);
    let started = 0;
    onScreenFirst(() => { started += 1; }, { ios: true, screen });
    await flush();
    expect(started).toBe(0);
    p.set(true);
    n.asked.at(-1)!(true);
    await flush();
    expect(started).toBe(1);
    p.set(false);
    p.set(true);
    n.asked.at(-1)!(true);
    await vi.advanceTimersByTimeAsync(ASK_MS * 10);
    expect(started).toBe(1);
  });

  it("iOS saying no while the document stays visible: never started on the document's word, however long (a launch in the background); started once iOS says yes", async () => {
    const p = pageFake(true);
    const n = nativeFake();
    const screen = withIos(p.page, n.native);
    let started = 0;
    onScreenFirst(() => { started += 1; }, { ios: true, screen });
    // Every question answered (one left unanswered would leave the document's word after ASK_MS; one answered already
    // stays as it was).
    const answerAll = async (on: boolean) => {
      for (let seen = -1; seen !== n.asked.length;) {
        seen = n.asked.length;
        await flush();
        for (const answer of n.asked) answer(on);
        await flush();
      }
    };
    await answerAll(false);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(started).toBe(0);
    // Hidden and shown again, iOS still saying no: still never.
    p.set(false);
    p.set(true);
    await answerAll(false);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(started).toBe(0);
    // Native says Ozzie came on screen (it opened): asked again, iOS says yes, and launch starts, once.
    n.tell();
    await answerAll(true);
    expect(started).toBe(1);
  });

  it("gives up waiting when the page goes away", async () => {
    const p = pageFake(false);
    const n = nativeFake();
    let started = 0;
    const stop = onScreenFirst(() => { started += 1; }, { ios: true, screen: withIos(p.page, n.native) });
    stop();
    p.set(true);
    await vi.advanceTimersByTimeAsync(ASK_MS * 10);
    expect(started).toBe(0);
  });
});

describe("App", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

  it("waits on one timer only, the answer's own few seconds: no wait of its own ends on the document's word (review round 2, R6)", () => {
    const wait = readFileSync(new URL("../src/on-screen-first.ts", import.meta.url), "utf8");
    expect(wait.match(/setTimeout\(/g)).toHaveLength(1);
    expect(wait).toContain("    }, ASK_MS);\n");
    expect(wait).not.toContain("LAUNCH_WAIT");
  });

  it("starts launch (the saved sign-in's check and every automatic check) only through the wait", () => {
    const launch = app.slice(app.indexOf("    const stopWaiting = onScreenFirst(() => {"));
    expect(launch.indexOf("const begin = () =>")).toBeGreaterThan(0);
    expect(launch.indexOf("verifySavedOnLaunch(")).toBeGreaterThan(launch.indexOf("const begin = () =>"));
    expect(launch.indexOf("}, thisPageOnScreen());")).toBeGreaterThan(launch.indexOf("verifySavedOnLaunch("));
    expect(app.match(/proactive\.start\(/g)).toHaveLength(1);
    expect(app.match(/verifySavedOnLaunch\(/g)).toHaveLength(1);
  });

  it("takes iOS's word too for everything that needs a person who can see Ozzie (R7)", () => {
    expect(app).toContain("function useWindowVisible(): boolean {\n  const [shown, setShown] = useState(() => thisPageOnScreen().screen.visible());\n  useEffect(() => thisPageOnScreen().screen.subscribe(setShown), []);");
    expect(app).not.toContain("createWindowVisible(");
    // Marking seen, Today's calendars and Sunday's lists all wait for it.
    for (const effect of ["runner.markSeen();", "void calendars.readIfOld();", "void churchSources.readIfOld();", ".markSeen();"]) {
      const at = app.indexOf(effect);
      expect(at, effect).toBeGreaterThan(0);
      expect(app.slice(app.lastIndexOf("useEffect(", at), at), effect).toContain("&& visible");
    }
  });
});

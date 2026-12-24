// Checks while Ozzie is closed on a phone, and its notices (docs/planning/mobile-checks-while-closed.md 2.5, 2.7, 2.8;
// Android in slice 4, an iPhone or iPad in slice 5): what the page asks native, and what Keeping watch, Settings and Today
// say on each phone, while the Mac says exactly what it said before.
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ answers: new Map<string, unknown>(), sent: [] as { command: string; args: unknown }[], heard: new Map<string, () => void>() }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args?: unknown) => {
    native.sent.push({ command, args });
    const answer = native.answers.get(command);
    if (answer instanceof Error) throw answer;
    return answer;
  }),
}));

// What native tells the page (Android's window getting focus back, slice 6): the page's listeners, by event.
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (event: string, handler: () => void) => {
    native.heard.set(event, handler);
    return () => { if (native.heard.get(event) === handler) native.heard.delete(event); };
  }),
}));

import { createProactive, DEFAULT_PREFS, type KeyValueStore, type ProactiveView } from "../src/proactive.js";
import { ProactivePage, scheduleLine, zoneText } from "../src/proactive-page.js";
import { ConnectionPage } from "../src/connection-page.js";
import { regularLine, type RegularCheck } from "../src/today-groups.js";
import { eyeAbout, EYE_ABOUT, PHONE_EYE_ABOUT } from "../src/responsibility-words.js";
import { ADMIN_COPY, CHECK_REFUSED, REFUSED, sundayProblem, type Settings } from "../src/sunday-source.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import type { SundayCapture } from "../../../core/src/sunday-capture.js";
import { markPhone } from "../src/phone.js";
import {
  ASK_FOR_NOTICES, closedRefreshOff, closedSetupLine, closedRunProblem, CLOSED_EYE_ABOUT, CLOSED_HOW_OFTEN, CLOSED_IPHONE_SWIPE, CLOSED_OFF_ANDROID, CLOSED_OFF_CHROME, CLOSED_OFF_WEBVIEW, CLOSED_WIFI_ONLY, ClosedChecks,
  closedChecks, closedChecksOn, closedDecides, closedHowOften, closedNext, closedOff, closedWaitsForWifi, closedWanted, NOTICES_OFF, noticesOff, OPEN_DATA_SETTINGS, OPEN_NOTICE_SETTINGS,
  FOCUS_BACK, OPEN_SETTINGS, readAgain, readAgainOnFocus,
} from "../src/closed-checks.js";
import type { ConnectionStatus } from "../src/connection.js";

const root = { classList: { add: () => {} } };
const DEVICES = {
  mac: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 },
  iphone: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 },
  android: { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 },
  // An iPad's web view calls itself a Macintosh, with touch points (phone.ts).
  ipad: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 5 },
  // An Android tablet: the same web view on a screen at least 600 dp wide.
  tablet: { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel Tablet) AppleWebKit/537.36 Chrome/140.0 Safari/537.36", maxTouchPoints: 5, screen: { width: 1280, height: 800 } },
};
type Device = keyof typeof DEVICES;
const on = <T,>(device: Device, f: () => T): T => { try { const d: { userAgent: string; maxTouchPoints: number; screen?: { width: number; height: number } } = DEVICES[device]; markPhone(root, d, d.screen); return f(); } finally { markPhone(root, DEVICES.mac); } };

/** Native's answers to the page's store, then the store as native left it. */
async function nativeSays(closed: unknown, notices: unknown = "granted", data: unknown = "unknown"): Promise<void> {
  native.answers.set("closed_checks_sync", closed);
  native.answers.set("notices_state", notices);
  native.answers.set("background_data_state", data);
  await closedChecks.sync(true, 60);
  await closedChecks.refreshNotices();
  await closedChecks.refreshData();
}
afterEach(async () => {
  markPhone(root, DEVICES.mac);
  await nativeSays("unknown", "unknown", "unknown");
  native.answers.clear();
  native.sent = [];
});

const settings: Settings = { clientId: "fictional-client", organization: "1001", serviceTypeId: "1500", planId: "92902197" };
type Row = { id: string; attributes: Record<string, unknown> };
const rows = (c: SundayCapture, collection: string) => c.reads.find(r => r.collection === collection)!.body!.data as Row[];
function captureAt(iso: string, declined: boolean): SundayCapture {
  const c = nov22Capture();
  if (declined) {
    rows(c, "team_members").find(m => m.id === "401")!.attributes.status = "D";
    rows(c, "needed_positions").find(n => n.attributes.team_position_name === "Greeter")!.attributes.quantity = 2;
  }
  const delta = Date.parse(iso) - Date.parse(c.completed_at);
  const shift = (t: string) => new Date(Date.parse(t) + delta).toISOString();
  return { ...c, started_at: shift(c.started_at), completed_at: shift(c.completed_at), reads: c.reads.map(r => ({ ...r, checked_at: shift(r.checked_at) })) };
}
/** A real controller on fixed fictional data: a first check, then a decline three hours later, as a phone keeps it (no missed hour). */
async function watched(): Promise<ProactiveView> {
  const data = new Map<string, string>();
  const store: KeyValueStore = { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); } };
  let now = "2026-11-20T15:00:00Z", declined = false;
  const p = createProactive({
    store, now: () => now, timeZone: () => "America/Chicago", check: async () => captureAt(now, declined),
    notify: async () => {}, problem: sundayProblem, timers: { setInterval: () => 0, clearInterval: () => {} },
  });
  const status = { state: "connected" as const, organization: "1001", checked_at_ms: null, source: "", problem: null };
  p.start({ context: () => ({ settings, rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 }, status }), onStatus: () => {}, onCapture: () => {} });
  await p.tick();
  declined = true;
  now = "2026-11-20T18:00:00Z";
  await p.tick();
  const view = p.view();
  return { ...view, history: view.history.filter(e => e.kind !== "missed") };
}
const render = (view: ProactiveView, extra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(ProactivePage, {
  view, names: {}, organization: "1001", planId: "92902197", readiness: "ready", busy: false, now: "2026-11-20T18:05:00Z",
  onCheckNow: () => {}, onPause: () => {}, onResume: () => {}, onPrefs: () => {}, ...extra,
} as never));
const text = (html: string) => html.replace(/<[^>]+>/gu, " ").replace(/&#x27;/gu, "'").replace(/&quot;/gu, "\"").replace(/&amp;/gu, "&").replace(/\s+/gu, " ").trim();
const failed = (view: ProactiveView): ProactiveView => ({ ...view, history: view.history.filter(e => e.kind !== "missed"),
  schedule: { ...view.schedule, failures: 1, last_run: { ...view.schedule.last_run!, outcome: "failed", problem: "Planning Center didn't answer." } } });
const T = String.raw`\w{3}, \w{3} \d+, \d+:\d{2} [AP]M`;
const settingsPage = () => text(renderToStaticMarkup(React.createElement(ConnectionPage, {
  status: null, settings, onSettings: () => {}, onStatus: () => {}, prefs: DEFAULT_PREFS, onAutomatic: () => {}, onSetup: () => {} })));

describe("the page's copy of what native says", () => {
  it("asks native to turn checks while Ozzie is closed on or off, and keeps only its closed words", async () => {
    const sent: { command: string; args: unknown }[] = [];
    let answer: unknown = "on";
    const store = new ClosedChecks(async <T,>(command: string, args?: Record<string, unknown>) => { sent.push({ command, args }); return answer as T; });
    let seen = 0;
    const stop = store.subscribe(() => { seen++; });
    expect(store.view()).toEqual({ closed: "unknown", notices: "unknown", noticesPhase: "reading", data: "unknown" });
    expect(await store.sync(true, 60)).toBe("on");
    expect(await store.sync(false, 120)).toBe("on");
    expect(await store.sync(true, 29.6)).toBe("on");
    expect(sent).toEqual([
      { command: "closed_checks_sync", args: { on: true, intervalMinutes: 60 } },
      { command: "closed_checks_sync", args: { on: false, intervalMinutes: 120 } },
      { command: "closed_checks_sync", args: { on: true, intervalMinutes: 30 } },
    ]);
    // Told once: the same answer again changes nothing.
    expect(seen).toBe(1);
    for (const closed of ["off", "webview", "chrome", "android", "refresh", "unknown"] as const) {
      answer = closed;
      expect(await store.sync(true, 60)).toBe(closed);
      expect(store.view().closed).toBe(closed);
    }
    // Anything else native could say is "unknown", and a failure too.
    for (const odd of ["ON", "", null, 1, { closed: "on" }]) {
      answer = "on"; await store.sync(true, 60);
      answer = odd;
      expect(await store.sync(true, 60)).toBe("unknown");
    }
    const failing = new ClosedChecks(async () => { throw new Error("unavailable"); });
    expect(await failing.sync(true, 60)).toBe("unknown");
    expect(await failing.refreshNotices()).toBe("unknown");
    expect(await failing.askForNotices()).toBe("unknown");
    await expect(failing.openSettings()).resolves.toBeUndefined();
    expect(await failing.refreshData()).toBe("unknown");
    await expect(failing.openDataSettings()).resolves.toBeUndefined();
    expect(await failing.readBackgroundRefresh()).toBe("unknown");
    await expect(failing.openRefreshSettings()).resolves.toBeUndefined();
    stop();
  });

  it("reads whether this phone blocks Ozzie's background data, keeps only its closed words, and opens its settings (slice 6)", async () => {
    const sent: string[] = [];
    let answer: unknown = "blocked";
    const store = new ClosedChecks(async <T,>(command: string) => { sent.push(command); return answer as T; });
    let seen = 0;
    const stop = store.subscribe(() => { seen++; });
    expect(store.view().data).toBe("unknown");
    expect(await store.refreshData()).toBe("blocked");
    expect(await store.refreshData()).toBe("blocked");
    expect(store.view()).toEqual({ closed: "unknown", notices: "unknown", noticesPhase: "reading", data: "blocked" });
    // Told once: the same answer again changes nothing.
    expect(seen).toBe(1);
    for (const data of ["allowed", "unknown", "blocked"] as const) {
      answer = data;
      expect(await store.refreshData()).toBe(data);
      expect(store.view().data).toBe(data);
    }
    // Anything else native could say is "unknown".
    for (const odd of ["BLOCKED", "", "restricted", null, 1, { data: "blocked" }]) {
      answer = "blocked"; await store.refreshData();
      answer = odd;
      expect(await store.refreshData()).toBe("unknown");
      expect(store.view().data).toBe("unknown");
    }
    // Notices and checks while closed are their own: reading them leaves the data answer as it was.
    answer = "blocked"; await store.refreshData();
    answer = "granted"; await store.refreshNotices();
    answer = "on"; await store.sync(true, 60);
    expect(store.view()).toEqual({ closed: "on", notices: "granted", noticesPhase: "settled", data: "blocked" });
    await store.openDataSettings();
    expect(sent.at(-1)).toBe("open_background_data_settings");
    expect(sent.filter(command => command !== "background_data_state")).toEqual(["notices_state", "closed_checks_sync", "open_background_data_settings"]);
    stop();
  });

  it("shows only the newest background data answer when two reads overlap (slice 6)", async () => {
    const pending: ((answer: string) => void)[] = [];
    const store = new ClosedChecks(<T,>() => new Promise<T>(resolve => { pending.push(answer => resolve(answer as T)); }));
    // Ozzie comes back twice in quick succession; the second read answers first.
    const older = store.refreshData();
    const newer = store.refreshData();
    pending[1]!("allowed");
    expect(await newer).toBe("allowed");
    pending[0]!("blocked");
    expect(await older).toBe("blocked");
    expect(store.view().data).toBe("allowed");
  });

  it("asks native one request at a time, in order, and shows only the newest answer (review 1, C1)", async () => {
    const pending: { args: unknown; resolve: (answer: string) => void }[] = [];
    const store = new ClosedChecks(<T,>(_command: string, args?: Record<string, unknown>) =>
      new Promise<T>(resolve => { pending.push({ args, resolve: answer => resolve(answer as T) }); }));
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    // Turning on is under way (native tests the engine first); the person presses Pause.
    const first = store.sync(true, 60);
    const second = store.sync(false, 60);
    await settle();
    // Turning off waits for it: native never gets the two at once, so the older can't be applied after the newer.
    expect(pending.map(p => p.args)).toEqual([{ on: true, intervalMinutes: 60 }]);
    pending[0]!.resolve("on");
    expect(await first).toBe("on");
    // Its answer is older than what was asked since: never shown.
    expect(store.view().closed).toBe("unknown");
    await settle();
    expect(pending.map(p => p.args)).toEqual([{ on: true, intervalMinutes: 60 }, { on: false, intervalMinutes: 60 }]);
    pending[1]!.resolve("off");
    expect(await second).toBe("off");
    expect(store.view().closed).toBe("off");
    // One that failed doesn't hold the next back.
    const failing = new ClosedChecks(async <T,>(_command: string, args?: Record<string, unknown>) => {
      if (args?.on === true) throw new Error("unavailable");
      return "off" as T;
    });
    const [failed, after] = await Promise.all([failing.sync(true, 60), failing.sync(false, 60)]);
    expect([failed, after, failing.view().closed]).toEqual(["unknown", "off", "off"]);
  });

  it("asks for notices only when told to, and reads their state with no question", async () => {
    const sent: string[] = [];
    const answers: Record<string, string> = { notices_state: "prompt", ask_for_notices: "granted" };
    const store = new ClosedChecks(async <T,>(command: string) => { sent.push(command); return answers[command] as T; });
    expect(await store.refreshNotices()).toBe("prompt");
    expect(sent).toEqual(["notices_state"]);
    expect(await store.askForNotices()).toBe("granted");
    answers.ask_for_notices = "denied";
    expect(await store.askForNotices()).toBe("denied");
    await store.openSettings();
    expect(sent).toEqual(["notices_state", "ask_for_notices", "ask_for_notices", "open_notice_settings"]);
    answers.notices_state = "maybe";
    expect(await store.refreshNotices()).toBe("unknown");
  });

  it("shows what native read last when the phone's question and Ozzie coming back overlap (emulator, Android 13)", async () => {
    const pending: { command: string; resolve: (answer: string) => void }[] = [];
    const store = new ClosedChecks(<T,>(command: string) => new Promise<T>(resolve => { pending.push({ command, resolve: answer => resolve(answer as T) }); }));
    // The person says no; Ozzie comes back on screen and reads notices again before the question's answer arrives.
    const asked = store.askForNotices();
    const read = store.refreshNotices();
    pending[1]!.resolve("denied");
    await read;
    pending[0]!.resolve("prompt");
    expect(await asked).toBe("denied");
    expect(store.view().notices).toBe("denied");
    // And the other way round: allowed, read again on coming back.
    const again = store.askForNotices();
    const back = store.refreshNotices();
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    let settled = false;
    void again.then(() => { settled = true; });
    pending[2]!.resolve("prompt");
    await settle();
    expect(settled).toBe(false);
    pending[3]!.resolve("granted");
    await back;
    expect(await again).toBe("granted");
    expect(store.view().notices).toBe("granted");
    expect(pending.map(p => p.command)).toEqual(["ask_for_notices", "notices_state", "ask_for_notices", "notices_state"]);
  });

  it("waits for the newest refresh even if another refresh supersedes it while the question settles", async () => {
    const pending: ((answer: string) => void)[] = [];
    const store = new ClosedChecks(<T,>() => new Promise<T>(resolve => { pending.push(answer => resolve(answer as T)); }));
    const asked = store.askForNotices();
    const firstRead = store.refreshNotices();
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    let settled = false;
    void asked.then(() => { settled = true; });
    pending[0]!("prompt");
    await settle();
    const newestRead = store.refreshNotices();
    pending[1]!("granted");
    await firstRead;
    await settle();
    expect(settled).toBe(false);
    pending[2]!("denied");
    await newestRead;
    expect(await asked).toBe("denied");
    expect(store.view().notices).toBe("denied");
  });
});

describe("whether the page asks native to turn them on or off (review 1, C6)", () => {
  const status = (state: ConnectionStatus["state"], organization = "1001"): ConnectionStatus =>
    ({ state, organization, checked_at_ms: null, source: "", problem: null });
  const ready = { phone: true, paused: false, otherSystem: false, readiness: "ready" as const, status: status("connected") };
  it("on when Planning Center's check is set up, signed in and not paused", () => {
    expect(closedWanted(ready)).toBe(true);
    expect(closedWanted({ ...ready, status: status("stored-unchecked") })).toBe(true);
  });
  it("off when paused, on another church system, not set up, or signed out", () => {
    expect(closedWanted({ ...ready, paused: true })).toBe(false);
    expect(closedWanted({ ...ready, otherSystem: true })).toBe(false);
    expect(closedWanted({ ...ready, readiness: "not-configured" })).toBe(false);
    expect(closedWanted({ ...ready, readiness: "not-connected", status: status("disconnected") })).toBe(false);
    // Paused wins over everything else.
    expect(closedWanted({ ...ready, paused: true, readiness: "not-connected", status: null })).toBe(false);
  });
  it("left as it is while that isn't known: no status yet, or a sign-in that expired, failed or is under way", () => {
    expect(closedWanted({ ...ready, readiness: "not-connected", status: null })).toBe(null);
    for (const state of ["expired", "failed", "waiting", "checking", "cancelled"] as const) {
      expect(closedWanted({ ...ready, readiness: "not-connected", status: status(state) })).toBe(null);
    }
    // Signed in to another church than the one in Settings: not known yet either.
    expect(closedWanted({ ...ready, readiness: "not-connected", status: status("connected", "2002") })).toBe(null);
  });
  it("never asked on the Mac", () => {
    for (const other of [ready, { ...ready, paused: true }, { ...ready, readiness: "not-configured" as const }]) {
      expect(closedWanted({ ...other, phone: false })).toBe(null);
    }
  });
});

describe("on Android with checks while Ozzie is closed on (2.8; wording proposed, for the owner's read)", () => {
  it("Keeping watch says how often and when the next check comes, as the phone decides", async () => {
    await nativeSays("on");
    const view = await watched();
    const page = on("android", () => text(render(view)));
    expect(on("android", closedChecksOn)).toBe(true);
    expect(page).toContain(`How often ${CLOSED_HOW_OFTEN}`);
    expect(page).toContain(`Ozzie keeps an eye on your services ${CLOSED_EYE_ABOUT} Last check`);
    expect(page).toMatch(new RegExp(`Next check ${T}, or later: your phone decides\\. What it does`, "u"));
    expect(page).not.toContain("when you next open Ozzie");
    expect(page).not.toContain(CLOSED_OFF_WEBVIEW);
    const retry = on("android", () => text(render(failed(view))));
    expect(retry).toMatch(new RegExp(`Next check Trying again ${T}, or later: your phone decides\\. What it does`, "u"));
    expect(retry).toMatch(new RegExp(`Ozzie will try again ${T}, or later: your phone decides\\.`, "u"));
    // Never the Church rule's name, or a task, worker or session.
    for (const word of [/background check/iu, /\btask\b/iu, /\bworker\b/iu, /\bsession\b/iu]) expect(page).not.toMatch(word);
  });

  it("Settings and Today say the same", async () => {
    await nativeSays("on");
    expect(on("android", () => scheduleLine(DEFAULT_PREFS))).toBe(CLOSED_HOW_OFTEN);
    expect(on("android", () => scheduleLine({ ...DEFAULT_PREFS, intervalMinutes: 240 }))).toBe(CLOSED_HOW_OFTEN);
    // Genesis's own reads are never made while closed.
    expect(on("android", () => scheduleLine(DEFAULT_PREFS, true))).toBe("When Ozzie opens, and every hour while it is on your screen.");
    expect(on("android", settingsPage)).toContain(`Ozzie keeps an eye on your services: ${CLOSED_HOW_OFTEN.replace(/^./u, c => c.toLowerCase())} Quiet hours 9:00 PM to 7:00 AM. Notices wait until they end.`);
    expect(on("android", eyeAbout)).toBe(CLOSED_EYE_ABOUT);
    const check: RegularCheck = { ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: false,
      last: { at: "2026-11-20T15:00:00Z", ok: true }, next: "2026-11-20T16:00:00Z", missed: [], phone: true, closed: true };
    expect(regularLine(check, "2026-11-20T15:05:00Z", "America/Chicago")).toBe(
      "Checks Planning Center when you open Ozzie, while it is on your screen, and now and then while it is closed. Last checked 9:00 AM. Next check 10:00 AM, or later: your phone decides.");
    expect(regularLine({ ...check, retrying: true }, "2026-11-20T15:05:00Z", "America/Chicago")).toContain(" Trying again at 10:00 AM, or later: your phone decides.");
    // Without it, Today's phone line as before.
    expect(regularLine({ ...check, closed: false }, "2026-11-20T15:05:00Z", "America/Chicago")).toBe(
      "Checks Planning Center when you open Ozzie and while it is on your screen, about every hour. Last checked 9:00 AM. Next check 10:00 AM, or when you next open Ozzie after that.");
  });

  it("says nothing of it while they aren't on and the phone could run them: off or not known yet", async () => {
    const view = await watched();
    for (const closed of ["off", "unknown"]) {
      await nativeSays(closed);
      const page = on("android", () => text(render(view)));
      expect(page).toContain("How often When you open Ozzie or come back to it, and while it is on your screen, about every hour. Checks wait while you are away from Ozzie.");
      expect(page).toMatch(new RegExp(`Next check ${T}, or when you next open Ozzie after that\\.`, "u"));
      expect(page).not.toContain("while it is closed");
      expect(page).not.toContain("Checks while Ozzie is closed are off");
      expect(on("android", eyeAbout)).toBe(PHONE_EYE_ABOUT);
    }
  });

  it("says plainly when this phone's Android System WebView can't run them (section 4 item 6)", async () => {
    const view = await watched();
    await nativeSays("webview");
    const page = on("android", () => text(render(view)));
    expect(page).toContain(CLOSED_OFF_WEBVIEW);
    // The owner's words (2026-12-09, item 4): "the version of Android System WebView on it".
    expect(CLOSED_OFF_WEBVIEW).toBe("Checks while Ozzie is closed are off on this phone: the version of Android System WebView on it can't run them. Ozzie still checks whenever it's open, and tries again after Android System WebView updates.");
    // Its How often is the phone's own, which is true there.
    expect(page).toContain("How often When you open Ozzie or come back to it, and while it is on your screen, about every hour.");
  });

  it("names Chrome where Chrome is the web view, and says so on Android 7, in the same place (review 1, C5)", async () => {
    const view = await watched();
    expect(CLOSED_OFF_CHROME).toBe("Checks while Ozzie is closed are off on this phone: the version of Chrome on it can't run them. Ozzie still checks whenever it's open, and tries again after Chrome updates.");
    expect(CLOSED_OFF_ANDROID).toBe("Checks while Ozzie is closed are off on this phone: this version of Android can't run them. Ozzie still checks whenever it's open.");
    // Which native word shows which sentence: Android System WebView's test failed (Android 8 and later), Chrome's (an
    // Android 8 or 9 phone whose web view is Chrome), or Android 7 (no sandbox at all); none while on, off or not known.
    expect(Object.fromEntries((["webview", "chrome", "android", "on", "off", "unknown"] as const).map(closed => [closed, closedOff(closed)]))).toEqual({
      webview: CLOSED_OFF_WEBVIEW, chrome: CLOSED_OFF_CHROME, android: CLOSED_OFF_ANDROID, on: null, off: null, unknown: null,
    });
    const shown = { webview: CLOSED_OFF_WEBVIEW, chrome: CLOSED_OFF_CHROME, android: CLOSED_OFF_ANDROID };
    for (const [closed, sentence] of Object.entries(shown)) {
      await nativeSays(closed);
      const page = on("android", () => text(render(view)));
      expect(page).toContain(sentence);
      for (const other of Object.values(shown).filter(s => s !== sentence)) expect(page).not.toContain(other);
      // Above the check's card, as the web view's; How often is the phone's own, which is true there.
      expect(page.indexOf(sentence)).toBeLessThan(page.indexOf("Last check"));
      expect(page).toContain("How often When you open Ozzie or come back to it, and while it is on your screen, about every hour.");
      expect(page).not.toContain("now and then while it is closed");
      // Never on the Mac, an iPhone or an iPad, whatever native said (an iPhone's native never says these).
      for (const device of ["mac", "iphone", "ipad"] as const) expect(on(device, () => text(render(view)))).not.toContain("Checks while Ozzie is closed are off");
    }
  });
});

describe("on Android when the phone blocks Ozzie's background data (slice 6; owner decisions 2026-12-08 and 2026-12-09; wording proposed, for the owner's read)", () => {
  it("Keeping watch says checks while closed wait for Wi-Fi, and why, with a button for the phone's data settings", async () => {
    const view = await watched();
    await nativeSays("on", "granted", "blocked");
    expect(CLOSED_WIFI_ONLY).toBe("Checks while Ozzie is closed wait for Wi-Fi on this phone, because this phone's settings block Ozzie's background data.");
    expect(OPEN_DATA_SETTINGS).toBe("Open data settings");
    expect(on("android", () => closedWaitsForWifi())).toBe(true);
    const page = on("android", () => text(render(view)));
    expect(page).toContain(`${CLOSED_WIFI_ONLY} ${OPEN_DATA_SETTINGS}`);
    expect(page.split(CLOSED_WIFI_ONLY)).toHaveLength(2);
    expect(page.split(OPEN_DATA_SETTINGS)).toHaveLength(2);
    // Where the closed-off sentences go, above the check's card; the checks still run while closed, so How often and
    // Next check keep the closed words.
    expect(page.indexOf(CLOSED_WIFI_ONLY)).toBeLessThan(page.indexOf("Last check"));
    expect(page).toContain(`How often ${CLOSED_HOW_OFTEN}`);
    expect(page).toMatch(new RegExp(`Next check ${T}, or later: your phone decides\\. What it does`, "u"));
    // A tablet says it of itself, twice in this one (owner decision 2026-12-23).
    const tablet = on("tablet", () => text(render(view)));
    expect(tablet).toContain(`${CLOSED_WIFI_ONLY.replaceAll("this phone", "this tablet")} ${OPEN_DATA_SETTINGS}`);
    expect(tablet).not.toMatch(/\b(?:[Tt]his|[Yy]our|[Tt]he) phone\b/u);
    // A failed check says the same beside its own warning.
    expect(on("android", () => text(render(failed(view))))).toContain(`${CLOSED_WIFI_ONLY} ${OPEN_DATA_SETTINGS}`);
    for (const word of [/background check/iu, /\btask\b/iu, /\bworker\b/iu, /\bsession\b/iu, /\bconnector\b/iu]) expect(page).not.toMatch(word);
  });

  it("says nothing of it when the phone lets Ozzie use background data, can't say, or checks while closed aren't on", async () => {
    const view = await watched();
    for (const data of ["allowed", "unknown"]) {
      await nativeSays("on", "granted", data);
      expect(on("android", () => closedWaitsForWifi())).toBe(false);
      const page = on("android", () => text(render(view)));
      for (const words of [CLOSED_WIFI_ONLY, OPEN_DATA_SETTINGS, "Wi-Fi", "background data"]) expect(page).not.toContain(words);
    }
    // Off (paused, signed out, not set up), not known yet, or a phone that can't run them (its own sentence says so).
    for (const closed of ["off", "unknown", "webview", "chrome", "android"]) {
      await nativeSays(closed, "granted", "blocked");
      expect(on("android", () => closedWaitsForWifi())).toBe(false);
      const page = on("android", () => text(render(view)));
      for (const words of [CLOSED_WIFI_ONLY, OPEN_DATA_SETTINGS, "Wi-Fi", "background data"]) expect(page).not.toContain(words);
    }
  });

  it("never on the Mac, an iPhone or an iPad, whatever native said", async () => {
    const view = await watched();
    await nativeSays("on", "denied", "blocked");
    for (const device of ["mac", "iphone", "ipad"] as const) {
      expect(on(device, () => closedWaitsForWifi())).toBe(false);
      const page = on(device, () => text(render(view)));
      for (const words of [CLOSED_WIFI_ONLY, OPEN_DATA_SETTINGS, "Wi-Fi", "background data"]) expect(page).not.toContain(words);
    }
  });
});

describe("Keeping watch reads them again when Ozzie's window has focus back, and as it opens (slice 6 review round 1, L3)", () => {
  // Data Saver turned on from Quick Settings, or notices from the shade, change the phone without hiding Ozzie: no
  // return, only the window's focus coming back. The page's device is read at each focus, so markPhone stays set
  // (afterEach puts the Mac back).
  const asked = () => native.sent.map(s => s.command).sort();
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));

  it("on Android, focus reads background data and notices again, and the line follows what native says now", async () => {
    await nativeSays("on", "granted", "allowed");
    markPhone(root, DEVICES.android);
    const target = new EventTarget();
    const stop = readAgainOnFocus(target);
    expect(closedWaitsForWifi()).toBe(false);
    native.sent = [];
    native.answers.set("background_data_state", "blocked");
    native.answers.set("notices_state", "denied");
    target.dispatchEvent(new Event("focus"));
    await settle();
    expect(asked()).toEqual(["background_data_state", "notices_state"]);
    expect(closedChecks.view()).toMatchObject({ data: "blocked", notices: "denied" });
    expect(closedWaitsForWifi()).toBe(true);
    // Only focus: a blur, or anything else, reads nothing; and once Keeping watch's listener is gone, nothing either.
    native.sent = [];
    target.dispatchEvent(new Event("blur"));
    stop();
    target.dispatchEvent(new Event("focus"));
    await settle();
    expect(asked()).toEqual([]);
  });

  it("on an iPhone or iPad, focus reads notices and Background App Refresh again (owner decision 2026-12-09, item 7); on the Mac, nothing", async () => {
    const target = new EventTarget();
    const stop = readAgainOnFocus(target);
    for (const [device, commands] of [["iphone", ["background_refresh_state", "notices_state"]], ["ipad", ["background_refresh_state", "notices_state"]], ["mac", []]] as const) {
      markPhone(root, DEVICES[device]);
      native.sent = [];
      target.dispatchEvent(new Event("focus"));
      await settle();
      expect(asked(), device).toEqual(commands);
    }
    stop();
  });

  it("as Keeping watch opens: the same reads, by device, and nothing on the Mac", async () => {
    for (const [device, commands] of [["android", ["background_data_state", "notices_state"]], ["iphone", ["background_refresh_state", "notices_state"]], ["mac", []]] as const) {
      markPhone(root, DEVICES[device]);
      native.sent = [];
      readAgain();
      await settle();
      expect(asked(), device).toEqual(commands);
    }
  });

  it("only the newest answer is kept, whichever comes back first, focus or return alike", async () => {
    const pending: { command: string; resolve: (answer: unknown) => void }[] = [];
    const store = new ClosedChecks(((command: string) => new Promise(resolve => { pending.push({ command, resolve }); })) as never);
    markPhone(root, DEVICES.android);
    const target = new EventTarget();
    const stop = readAgainOnFocus(target, store);
    target.dispatchEvent(new Event("focus"));
    void store.refreshData();
    const data = pending.filter(p => p.command === "background_data_state");
    expect(data).toHaveLength(2);
    data[1]!.resolve("allowed");
    await settle();
    data[0]!.resolve("blocked");
    await settle();
    expect(store.view().data).toBe("allowed");
    stop();
  });

  it("on Android, native says when Ozzie's window has focus back (the shade or Quick Settings closed), and that reads again too", async () => {
    // The web view's own focus event never comes then (emulator, Android 16: none as the shade opened and closed), so
    // MainActivity.onWindowFocusChanged tells the page (closed_android.rs `focusBack`, FOCUS_BACK).
    expect(FOCUS_BACK).toBe("ozzie:focus-back");
    await nativeSays("on", "granted", "allowed");
    markPhone(root, DEVICES.android);
    const stop = readAgainOnFocus(new EventTarget());
    await settle();
    const heard = native.heard.get(FOCUS_BACK);
    expect(heard).toBeDefined();
    native.sent = [];
    native.answers.set("background_data_state", "blocked");
    heard!();
    await settle();
    expect(asked()).toEqual(["background_data_state", "notices_state"]);
    expect(closedWaitsForWifi()).toBe(true);
    // Stopped with the window's listener: native's word reads nothing after.
    stop();
    await settle();
    expect(native.heard.has(FOCUS_BACK)).toBe(false);
  });

  it("App listens for focus once, for as long as Ozzie runs; Keeping watch reads once as it opens", () => {
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app.match(/readAgainOnFocus\(/gu)).toHaveLength(1);
    expect(app).toContain("useEffect(() => readAgainOnFocus(window), []);");
    const page = readFileSync(new URL("../src/proactive-page.tsx", import.meta.url), "utf8");
    expect(page.match(/readAgain\(/gu)).toHaveLength(1);
    expect(page).toContain("useEffect(() => { readAgain(); }, []);");
  });
});

describe("notices on Android (2.7)", () => {
  it("Keeping watch tells how, with quiet hours, and asks only when the person presses the button", async () => {
    const view0 = await watched();
    await nativeSays("on", "prompt");
    const page = on("android", () => text(render(view0)));
    expect(page).toContain("Ozzie checks Planning Center for you and tells you privately when something needs you.");
    expect(page).toContain("Telling you When something gets worse, a private notice on this phone: “Sunday coverage needs attention. Open Ozzie to see details.” It never includes names or details. Quiet hours 9:00 PM to 7:00 AM: notices wait until they end.");
    expect(page).toContain(ASK_FOR_NOTICES);
    expect(ASK_FOR_NOTICES).toBe("Tell me when something needs a decision");
    expect(page).toContain("Schedule and quiet hours Check your services about every");
    for (const row of ["Quiet hours start", "Quiet hours end", "Let urgent changes through during quiet hours"]) expect(page).toContain(row);
    expect(page).toMatch(/Time zone: [^.]+, this phone's time\./u);
    expect(on("android", () => zoneText("America/New_York", "America/Chicago"))).toContain("Times on this page and quiet hours follow this phone's clock");
    expect(page).not.toMatch(/this Mac|the Mac|System Settings|window/u);
    // Showing the page asked nothing: the question is the button's alone.
    expect(native.sent.map(s => s.command)).not.toContain("ask_for_notices");
  });

  it("after a no, offers settings; once allowed, neither; if unknown, offers the question again", async () => {
    const view0 = await watched();
    await nativeSays("on", "denied");
    const denied = on("android", () => text(render(view0)));
    expect(denied).toContain(`${NOTICES_OFF} ${OPEN_NOTICE_SETTINGS}`);
    expect(denied).not.toContain(ASK_FOR_NOTICES);
    await nativeSays("on", "granted");
    const allowed = on("android", () => text(render(view0)));
    for (const words of [ASK_FOR_NOTICES, NOTICES_OFF, OPEN_NOTICE_SETTINGS]) expect(allowed).not.toContain(words);
    await nativeSays("on", "unknown");
    const unknown = on("android", () => text(render(view0)));
    expect(unknown).toContain(ASK_FOR_NOTICES);
    for (const words of [NOTICES_OFF, OPEN_NOTICE_SETTINGS]) expect(unknown).not.toContain(words);
  });

  it("What changed says what became of each notice, in the phone's words", async () => {
    const view0 = await watched();
    const entry = view0.history.find(e => e.kind === "changes")!;
    const kinds = ["sent", "held", "sent-later", "unavailable"] as const;
    const view: ProactiveView = { ...view0, history: kinds.map((notice, i) => ({ ...entry, at: `2026-11-20T1${i}:00:00Z`, notice })) };
    const page = on("android", () => text(render(view)));
    for (const label of ["Notice sent", "Notice waiting for quiet hours to end", "Notice sent after quiet hours", "This phone didn't show the notice"]) {
      expect(page).toContain(label);
    }
    const held: ProactiveView = { ...view0, schedule: { ...view0.schedule, held: { since: "2026-11-20T03:00:00Z", urgent: false } } };
    expect(on("android", () => text(render(held)))).toContain("A notice is waiting until quiet hours end at 7:00 AM. Everything it's about is listed below.");
  });
});

describe("on an iPhone or iPad with checks while Ozzie is closed on (2.8; slice 5; wording proposed, for the owner's read)", () => {
  // 2.8's iPhone line with what the owner asked for (2026-12-08: checks while closed may wait until Ozzie is opened; the
  // word "wait", read through 2026-12-09, item 1), in one sentence that names the iPhone throughout (review round 1, P5).
  const IPHONE_HOW_OFTEN = "When you open Ozzie, while it is on your screen, and now and then while it is closed. "
    + `Your iPhone decides when and gives Ozzie little time, so checks may come late or wait until you open Ozzie. ${CLOSED_IPHONE_SWIPE}`;
  it("Keeping watch says how often, that the checks may wait until Ozzie is opened, and when the next check comes, as the phone decides", async () => {
    await nativeSays("on");
    const view = await watched();
    expect(CLOSED_IPHONE_SWIPE).toBe("If you swipe Ozzie away in the app switcher, it can't check until you open it again. While Low Power Mode is on, it waits.");
    expect(closedDecides("iPhone")).toBe("Your iPhone decides when and gives Ozzie little time, so checks may come late or wait until you open Ozzie.");
    // "Pause" stays the person's own switch (owner decision 2026-12-09, item 1).
    expect(on("iphone", closedHowOften)).not.toMatch(/\bpause/iu);
    // Four sentences, never "your phone" beside "your iPhone"; Android's How often is as it was.
    expect(IPHONE_HOW_OFTEN.split(/(?<=\.) /u)).toHaveLength(4);
    expect(IPHONE_HOW_OFTEN).not.toMatch(/\b[Yy]our phone\b/u);
    expect(CLOSED_HOW_OFTEN).toBe("When you open Ozzie, while it is on your screen, and now and then while it is closed. Your phone decides when, so a check may come late or not until you open Ozzie.");
    const page = on("iphone", () => text(render(view)));
    expect(on("iphone", closedChecksOn)).toBe(true);
    expect(on("iphone", closedHowOften)).toBe(IPHONE_HOW_OFTEN);
    expect(page).toContain(`How often ${IPHONE_HOW_OFTEN}`);
    expect(page).toContain(`Ozzie keeps an eye on your services ${CLOSED_EYE_ABOUT} Last check`);
    expect(page).toMatch(new RegExp(`Next check ${T}, or later: your iPhone decides\\. What it does`, "u"));
    expect(page).not.toContain("when you next open Ozzie after that");
    const retry = on("iphone", () => text(render(failed(view))));
    expect(retry).toMatch(new RegExp(`Next check Trying again ${T}, or later: your iPhone decides\\. What it does`, "u"));
    expect(retry).toMatch(new RegExp(`Ozzie will try again ${T}, or later: your iPhone decides\\.`, "u"));
    // Android's own words never: its web view, its recent apps, its battery settings.
    for (const word of [/Android/u, /WebView/u, /Chrome/u, /recent apps/u, /background check/iu, /\btask\b/iu, /\bsession\b/iu]) expect(page).not.toMatch(word);
  });

  it("Settings and Today say the same", async () => {
    await nativeSays("on");
    expect(on("iphone", () => scheduleLine(DEFAULT_PREFS))).toBe(IPHONE_HOW_OFTEN);
    expect(on("iphone", () => scheduleLine(DEFAULT_PREFS, true))).toBe("When Ozzie opens, and every hour while it is on your screen.");
    expect(on("iphone", settingsPage)).toContain(`Ozzie keeps an eye on your services: ${IPHONE_HOW_OFTEN.replace(/^./u, c => c.toLowerCase())} Quiet hours 9:00 PM to 7:00 AM. Notices wait until they end.`);
    expect(on("iphone", eyeAbout)).toBe(CLOSED_EYE_ABOUT);
    const check: RegularCheck = { ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: false,
      last: { at: "2026-11-20T15:00:00Z", ok: true }, next: "2026-11-20T16:00:00Z", missed: [], phone: "iPhone", closed: true };
    expect(regularLine(check, "2026-11-20T15:05:00Z", "America/Chicago")).toBe(
      "Checks Planning Center when you open Ozzie, while it is on your screen, and now and then while it is closed. Last checked 9:00 AM. Next check 10:00 AM, or later: your iPhone decides.");
    // Today is told the device (phone.ts phoneKind) as How often names it: "your iPhone", "your iPad", Android's "your phone" (review round 2, W2).
    expect(regularLine({ ...check, phone: true }, "2026-11-20T15:05:00Z", "America/Chicago")).toContain(" Next check 10:00 AM, or later: your phone decides.");
    expect(readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8")).toContain("phone: phoneKind(), retrying:");
  });

  it("an iPad says the same of itself, never a phone", async () => {
    await nativeSays("on", "denied");
    const view = await watched();
    const IPAD_HOW_OFTEN = "When you open Ozzie, while it is on your screen, and now and then while it is closed. "
      + `Your iPad decides when and gives Ozzie little time, so checks may come late or wait until you open Ozzie. ${CLOSED_IPHONE_SWIPE}`;
    expect(on("ipad", closedHowOften)).toBe(IPAD_HOW_OFTEN);
    const page = on("ipad", () => text(render(view)));
    expect(page).toContain(`How often ${IPAD_HOW_OFTEN}`);
    expect(page).toMatch(new RegExp(`Next check ${T}, or later: your iPad decides\\. What it does`, "u"));
    expect(page).toContain("Telling you When something gets worse, a private notice on this iPad:");
    expect(page).toContain(`Notices from Ozzie are turned off in this iPad's settings. ${OPEN_NOTICE_SETTINGS}`);
    expect(page).not.toMatch(/\b(?:[Tt]his|[Yy]our|[Tt]he) phone\b|\biPhone\b/u);
    const unseen: ProactiveView = { ...view, history: view.history.map(e => e.kind === "changes" ? { ...e, notice: "unavailable" as const } : e) };
    expect(on("ipad", () => text(render(unseen)))).toContain("This iPad didn't show the notice");
    const check: RegularCheck = { ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: false,
      last: { at: "2026-11-20T15:00:00Z", ok: true }, next: "2026-11-20T16:00:00Z", missed: [], phone: "iPad", closed: true };
    expect(regularLine(check, "2026-11-20T15:05:00Z", "America/Chicago")).toContain("Next check 10:00 AM, or later: your iPad decides.");
  });

  it("says nothing of them while they aren't on: off, or not known (Background App Refresh off for Ozzie, or Low Power Mode)", async () => {
    const view = await watched();
    for (const closed of ["off", "unknown"]) {
      await nativeSays(closed);
      const page = on("iphone", () => text(render(view)));
      expect(page).toContain("How often When you open Ozzie or come back to it, and while it is on your screen, about every hour. Checks wait while you are away from Ozzie.");
      expect(page).toMatch(new RegExp(`Next check ${T}, or when you next open Ozzie after that\\.`, "u"));
      for (const words of ["while it is closed", "gives Ozzie little time", CLOSED_IPHONE_SWIPE]) expect(page).not.toContain(words);
      expect(on("iphone", eyeAbout)).toBe(PHONE_EYE_ABOUT);
    }
  });
});

describe("notices on an iPhone (2.7; slice 5)", () => {
  it("Keeping watch tells how, with quiet hours, and asks only when the person presses the button", async () => {
    const view0 = await watched();
    await nativeSays("on", "prompt");
    const page = on("iphone", () => text(render(view0)));
    expect(page).toContain("Ozzie checks Planning Center for you and tells you privately when something needs you.");
    // "this iPhone" (owner decision 2026-12-09, item 2).
    expect(page).toContain("Telling you When something gets worse, a private notice on this iPhone: “Sunday coverage needs attention. Open Ozzie to see details.” It never includes names or details. Quiet hours 9:00 PM to 7:00 AM: notices wait until they end.");
    expect(page).toContain(ASK_FOR_NOTICES);
    expect(page).toContain("Schedule and quiet hours Check your services about every");
    for (const row of ["Quiet hours start", "Quiet hours end", "Let urgent changes through during quiet hours"]) expect(page).toContain(row);
    expect(page).not.toMatch(/this Mac|the Mac|System Settings|window/u);
    expect(page).not.toMatch(/\b(?:[Tt]his|[Yy]our|[Tt]he) phone\b/u);
    expect(native.sent.map(s => s.command)).not.toContain("ask_for_notices");
    // The time zone lines name the iPhone too.
    expect(page).toMatch(/Time zone: [^.]+, this iPhone's time\./u);
    expect(on("iphone", () => zoneText("America/New_York", "America/Chicago"))).toContain("Times on this page and quiet hours follow this iPhone's clock");
    expect(on("iphone", () => zoneText("America/Chicago", "America/Chicago"))).toContain("This iPhone is on the same time.");
    expect(on("ipad", () => zoneText("America/Chicago", "America/Chicago"))).toContain("This iPad is on the same time.");
  });

  it("after a no, says so and offers the phone's settings for Ozzie; once allowed, neither", async () => {
    const view0 = await watched();
    await nativeSays("on", "denied");
    expect(on("iphone", () => text(render(view0)))).toContain(`Notices from Ozzie are turned off in this iPhone's settings. ${OPEN_NOTICE_SETTINGS}`);
    expect(on("iphone", noticesOff)).toBe("Notices from Ozzie are turned off in this iPhone's settings.");
    expect(on("android", noticesOff)).toBe(NOTICES_OFF);
    expect(on("tablet", noticesOff)).toBe("Notices from Ozzie are turned off in this tablet's settings.");
    expect(on("tablet", () => [closedHowOften(), closedNext(), closedOff("webview")])).toEqual([CLOSED_HOW_OFTEN.replace("Your phone", "Your tablet"),
      ", or later: your tablet decides", CLOSED_OFF_WEBVIEW.replace("this phone", "this tablet")]);
    await nativeSays("on", "granted");
    const allowed = on("iphone", () => text(render(view0)));
    for (const words of [ASK_FOR_NOTICES, NOTICES_OFF, OPEN_NOTICE_SETTINGS]) expect(allowed).not.toContain(words);
  });

  it("What changed says what became of each notice, in the phone's words", async () => {
    const view0 = await watched();
    const entry = view0.history.find(e => e.kind === "changes")!;
    const kinds = ["sent", "held", "sent-later", "unavailable"] as const;
    const view: ProactiveView = { ...view0, history: kinds.map((notice, i) => ({ ...entry, at: `2026-11-20T1${i}:00:00Z`, notice })) };
    const page = on("iphone", () => text(render(view)));
    for (const label of ["Notice sent", "Notice waiting for quiet hours to end", "Notice sent after quiet hours", "This iPhone didn't show the notice"]) {
      expect(page).toContain(label);
    }
    expect(page).not.toContain("This phone didn't show the notice");
    const held: ProactiveView = { ...view0, schedule: { ...view0.schedule, held: { since: "2026-11-20T03:00:00Z", urgent: false } } };
    expect(on("iphone", () => text(render(held)))).toContain("A notice is waiting until quiet hours end at 7:00 AM. Everything it's about is listed below.");
  });
});

describe("the Mac says what it said before", () => {
  it("with native's store saying on, not a word changes", async () => {
    const view = await watched();
    const before = on("mac", () => text(render(view)));
    const linesBefore = on("mac", () => [scheduleLine(DEFAULT_PREFS), eyeAbout(), settingsPage()]);
    // Background data blocked too (slice 6): native never says so on a Mac, and the page wouldn't show it if it did.
    await nativeSays("on", "denied", "blocked");
    expect(on("mac", closedChecksOn)).toBe(false);
    expect(on("mac", () => text(render(view)))).toBe(before);
    expect(on("mac", () => [scheduleLine(DEFAULT_PREFS), eyeAbout(), settingsPage()])).toEqual(linesBefore);
    expect(on("mac", eyeAbout)).toBe(EYE_ABOUT);
    const mac = on("mac", () => text(render(view)));
    for (const words of [ASK_FOR_NOTICES, NOTICES_OFF, "while it is closed", "your phone decides", "gives Ozzie little time", CLOSED_IPHONE_SWIPE,
      CLOSED_WIFI_ONLY, OPEN_DATA_SETTINGS, "Background App Refresh"]) expect(mac).not.toContain(words);
    await nativeSays("refresh");
    expect(on("mac", () => text(render(view)))).toBe(before);
  });

  it("only a phone's page asks native, at opening, on each return, and when what it watches changes", () => {
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("const wanted = closedWanted({ phone: onPhone(), paused: pcAutomatic.schedule.paused, otherSystem: offPc, readiness, status });");
    expect(app).toContain("useEffect(() => { if (wanted !== null && visible) void closedChecks.sync(wanted, pcAutomatic.prefs.intervalMinutes); },\n    [wanted, pcAutomatic.prefs.intervalMinutes, visible]);");
    // The new card waits for this same permission-state read. Still only a read at launch/return, never a question.
    expect(app).toContain("useEffect(() => { if (onPhone() && visible) void closedChecks.refreshNotices(); }, [visible]);");
    expect(app.match(/refreshNotices\(\)/gu)).toHaveLength(1);
    // Whether Android blocks Ozzie's background data (slice 6): read at the same moments, on Android only (an iPhone's
    // and a Mac's native would only say "unknown"), so a change made in the phone's settings is seen on coming back.
    expect(app).toContain("useEffect(() => { if (onAndroid() && visible) void closedChecks.refreshData(); }, [visible]);");
    expect(app.match(/refreshData\(\)/gu)).toHaveLength(1);
    expect(app).toContain("    closed: onPhone() && !offPc && closedView.closed === \"on\",");
    // Owner decision 2026-12-09 (issue 76): Keeping watch's button and the first-answer phone card's button are the
    // only two ways to ask; never at launch. The App keeps the card's status available during a check, but
    // its question is only drawn after the real-answer gate. The data settings open only from their button too.
    expect(app.match(/askForNotices\(\)/gu)).toHaveLength(1);
    expect(app).toContain("const cardChurchReady = phoneStart && page === \"today\"");
    expect(app).toContain("const cardsReady = cardChurchReady");
    expect(app).toContain("startCards={cardChurchReady ? home => <PhoneStartCards");
    expect(app).toContain("ready={cardsReady}");
    expect(app).toContain("notices={{ ask: () => closedChecks.askForNotices(), openSettings: () => closedChecks.openSettings() }}");
    const cards = readFileSync(new URL("../src/phone-start-cards.tsx", import.meta.url), "utf8");
    expect(cards.match(/notices\.ask\(\)/gu)).toHaveLength(1);
    expect(cards).toContain("const ask = async () =>");
    expect(cards).toContain("const card = !ready ? null :");
    expect(cards).toContain("onClick={() => { void ask(); }}>{ASK_FOR_NOTICES}</button>");
    expect(app).not.toContain("openDataSettings");
    const page = readFileSync(new URL("../src/proactive-page.tsx", import.meta.url), "utf8");
    expect(page.match(/askForNotices\(\)/gu)).toHaveLength(1);
    expect(page).toContain(`onClick={() => { void closedChecks.askForNotices(); }}>{ASK_FOR_NOTICES}</button>`);
    expect(page.match(/openDataSettings\(\)/gu)).toHaveLength(1);
    expect(page).toContain(`onClick={() => { void closedChecks.openDataSettings(); }}>{OPEN_DATA_SETTINGS}</button>`);
  });
});

describe("on an iPhone or iPad when Background App Refresh is off for Ozzie (owner decision 2026-12-09, item 7)", () => {
  const REFRESH_OFF = (device: string) => `Checks while Ozzie is closed are off on this ${device}: Background App Refresh is off for Ozzie. Ozzie still checks whenever it's open.`;
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));

  it("Keeping watch says so, with a button for Ozzie's page in Settings, and How often is the one for checks with Ozzie open", async () => {
    const view = await watched();
    await nativeSays("refresh");
    expect(OPEN_SETTINGS).toBe("Open Settings");
    for (const [device, name] of [["iphone", "iPhone"], ["ipad", "iPad"]] as const) {
      expect(on(device, closedRefreshOff)).toBe(REFRESH_OFF(name));
      const page = on(device, () => text(render(view)));
      expect(page).toContain(`${REFRESH_OFF(name)} ${OPEN_SETTINGS}`);
      // Above the check's card, as Android's lines are.
      expect(page.indexOf(REFRESH_OFF(name))).toBeLessThan(page.indexOf("Last check"));
      expect(page).toContain("How often When you open Ozzie or come back to it, and while it is on your screen, about every hour. Checks wait while you are away from Ozzie.");
      expect(page).not.toContain("now and then while it is closed");
      expect(on(device, closedChecksOn)).toBe(false);
    }
    // Never on Android or the Mac, whatever native said (their native never says it).
    for (const device of ["android", "mac"] as const) {
      expect(on(device, closedRefreshOff)).toBeNull();
      expect(on(device, () => text(render(view)))).not.toContain("Background App Refresh");
    }
  });

  it("says nothing of it while checks while closed are on, off or not known: Low Power Mode is How often's to say", async () => {
    const view = await watched();
    for (const closed of ["on", "off", "unknown"]) {
      await nativeSays(closed);
      for (const device of ["iphone", "ipad"] as const) {
        expect(on(device, closedRefreshOff), `${closed} ${device}`).toBeNull();
        expect(on(device, () => text(render(view))), `${closed} ${device}`).not.toContain("Background App Refresh");
      }
    }
  });

  it("a read of Background App Refresh says so at once when it went off, and only a sync takes on back (it asks iOS for the wakes)", async () => {
    const sent: string[] = [];
    let answers: Record<string, unknown> = { closed_checks_sync: "refresh" };
    const store = new ClosedChecks(async <T,>(command: string) => { sent.push(command); return answers[command] as T; });
    expect(await store.sync(true, 60)).toBe("refresh");
    expect(store.view().closed).toBe("refresh");
    // On, then a read says it is off now.
    answers = { closed_checks_sync: "on", background_refresh_state: "off" };
    await store.sync(true, 60);
    expect(await store.readBackgroundRefresh()).toBe("off");
    expect(store.view().closed).toBe("refresh");
    // A read saying on again syncs once more, as the last sync asked (review round 2, L1: an iPad in Split View or Slide
    // Over comes back from Settings with no return, only focus), and the line goes as iOS takes the wakes.
    answers = { closed_checks_sync: "on", background_refresh_state: "on" };
    expect(await store.readBackgroundRefresh()).toBe("on");
    expect(store.view().closed).toBe("on");
    // Read on again while already on: nothing asked of iOS.
    expect(await store.readBackgroundRefresh()).toBe("on");
    expect(store.view().closed).toBe("on");
    // Low Power Mode is never "Background App Refresh is off for Ozzie".
    answers = { closed_checks_sync: "on", background_refresh_state: "low-power" };
    await store.sync(true, 60);
    expect(await store.readBackgroundRefresh()).toBe("low-power");
    expect(store.view().closed).toBe("on");
    // Off (paused) stays off; anything else native could say is "unknown", and changes nothing.
    answers = { closed_checks_sync: "off", background_refresh_state: "off" };
    await store.sync(false, 60);
    expect(await store.readBackgroundRefresh()).toBe("off");
    expect(store.view().closed).toBe("off");
    for (const odd of ["OFF", "", null, 1, { refresh: "off" }]) {
      answers = { background_refresh_state: odd };
      expect(await store.readBackgroundRefresh()).toBe("unknown");
    }
    // A read asks iOS for nothing but the status, but for the one sync when it came back on: four syncs above, and that one.
    expect(sent.filter(c => c === "closed_checks_sync")).toHaveLength(5);
  });

  it("a read saying on again syncs with the last sync's own request, once, and never when a newer sync began meanwhile (review round 2, L1)", async () => {
    const asked: [string, unknown][] = [];
    let answers: Record<string, unknown> = { closed_checks_sync: "refresh" };
    const store = new ClosedChecks(async <T,>(command: string, args?: unknown) => { asked.push([command, args]); return answers[command] as T; });
    await store.sync(true, 120);
    expect(store.view().closed).toBe("refresh");
    answers = { closed_checks_sync: "refresh", background_refresh_state: "on" };
    await store.readBackgroundRefresh();
    // The same request as the last sync's, and iOS's answer kept (here still refused, so the line stays).
    expect(asked.filter(([c]) => c === "closed_checks_sync").map(([, a]) => a)).toEqual([{ on: true, intervalMinutes: 120 }, { on: true, intervalMinutes: 120 }]);
    expect(store.view().closed).toBe("refresh");
    // Never before any sync: nothing to repeat.
    const fresh = new ClosedChecks(async <T,>(command: string) => { asked.push([`fresh ${command}`, undefined]); return "on" as T; });
    await fresh.readBackgroundRefresh();
    expect(asked.filter(([c]) => c === "fresh closed_checks_sync")).toHaveLength(0);
    // A newer sync began while the read was out: that sync's answer stands, and the read starts none.
    const pending: { command: string; resolve: (answer: unknown) => void }[] = [];
    const slow = new ClosedChecks(((command: string) => new Promise(resolve => { pending.push({ command, resolve }); })) as never);
    const first = slow.sync(true, 60);
    await settle();
    pending[0]!.resolve("refresh");
    await first;
    const read = slow.readBackgroundRefresh();
    const second = slow.sync(true, 60);
    await settle();
    pending.filter(p => p.command === "closed_checks_sync")[1]!.resolve("refresh");
    await second;
    pending.find(p => p.command === "background_refresh_state")!.resolve("on");
    await read;
    await settle();
    expect(pending.filter(p => p.command === "closed_checks_sync")).toHaveLength(2);
    expect(slow.view().closed).toBe("refresh");
  });

  it("a read saying on again while a sync is still under way sends no second one: that sync's answer stands (review round 3)", async () => {
    const pending: { command: string; resolve: (answer: unknown) => void }[] = [];
    const store = new ClosedChecks(((command: string) => new Promise(resolve => { pending.push({ command, resolve }); })) as never);
    const syncs = () => pending.filter(p => p.command === "closed_checks_sync");
    const first = store.sync(true, 60);
    await settle();
    syncs()[0]!.resolve("refresh");
    await first;
    expect(store.view().closed).toBe("refresh");
    // Back from Settings with a return: App's sync is under way as the focus read comes back "on".
    const returned = store.sync(true, 60);
    const read = store.readBackgroundRefresh();
    await settle();
    pending.find(p => p.command === "background_refresh_state")!.resolve("on");
    await settle();
    expect(syncs()).toHaveLength(2);
    syncs()[1]!.resolve("on");
    await returned;
    await settle();
    // Nothing queued behind it either.
    expect(syncs()).toHaveLength(2);
    await read;
    expect(store.view().closed).toBe("on");
    // With none under way, the same read repeats the last sync once, as before.
    const again = store.sync(true, 60);
    await settle();
    syncs()[2]!.resolve("refresh");
    await again;
    const later = store.readBackgroundRefresh();
    await settle();
    pending.filter(p => p.command === "background_refresh_state")[1]!.resolve("on");
    await settle();
    expect(syncs()).toHaveLength(4);
    syncs()[3]!.resolve("on");
    await later;
    expect(store.view().closed).toBe("on");
  });

  it("a read that began before a newer sync never undoes that sync's answer", async () => {
    const pending: { command: string; resolve: (answer: unknown) => void }[] = [];
    const store = new ClosedChecks(((command: string) => new Promise(resolve => { pending.push({ command, resolve }); })) as never);
    const first = store.sync(true, 60);
    await settle();
    pending[0]!.resolve("on");
    await first;
    const read = store.readBackgroundRefresh();
    const second = store.sync(true, 60);
    await settle();
    pending.filter(p => p.command === "closed_checks_sync")[1]!.resolve("on");
    await second;
    pending.find(p => p.command === "background_refresh_state")!.resolve("off");
    await read;
    expect(store.view().closed).toBe("on");
  });
});

describe("a failed check made while Ozzie was closed says only what went wrong, then when Ozzie tries again (owner decision 2026-12-09, item 8)", () => {
  // Each failure the page words (sunday-problem.ts), as a check while Ozzie is closed words it too (engine/closed-run.ts).
  const problems = () => [
    sundayProblem(new Error("boom")), sundayProblem("rate-limited"), sundayProblem("denied"), sundayProblem("organization"),
    sundayProblem("invalid-token"), sundayProblem("not-connected"),
    ...["invalid-credentials", "provider-failure", "locked", "denied", "store-unavailable", "cancelled"]
      .map(known => sundayProblem({ "sign-in-not-renewed": known })),
  ];

  it("keeps the first sentence of each, with nothing about a button or what to press", () => {
    for (const device of ["android", "iphone", "mac"] as const) {
      for (const problem of on(device, problems)) {
        const said = closedRunProblem(problem);
        expect(problem.startsWith(said), problem).toBe(true);
        expect(said, problem).toMatch(/^[^.!?]+[.!?]$/u);
        expect(said, problem).not.toMatch(/\b(?:press|show the last saved check|check again|try again|Settings|button)\b/iu);
      }
    }
    expect(closedRunProblem("Planning Center couldn't be checked just now. You can show the last saved check instead.")).toBe("Planning Center couldn't be checked just now.");
    expect(closedRunProblem("Planning Center asked Ozzie to slow down. Wait a minute, then check again, or show the last saved check.")).toBe("Planning Center asked Ozzie to slow down.");
    // One sentence already: as it is.
    expect(closedRunProblem("Planning Center didn't answer.")).toBe("Planning Center didn't answer.");
    // Written by a check while closed on an Android tablet, which can't tell its size (owner decision 2026-12-23).
    const locked = "Ozzie's sign-in needed renewing, and this phone's secure storage was locked, so nothing was read. Ozzie tries again.";
    expect(on("tablet", () => closedRunProblem(locked))).toContain("and this tablet's secure storage was locked");
    expect(on("android", () => closedRunProblem(locked))).toContain("and this phone's secure storage was locked");
  });

  it("Keeping watch's couldn't-finish line and What changed say it so; a check made with Ozzie open keeps all its words", async () => {
    const view0 = await watched();
    const problem = "Planning Center couldn't be checked just now. You can show the last saved check instead.";
    const failedRun = (trigger: "closed" | "scheduled"): ProactiveView => ({ ...view0,
      schedule: { ...view0.schedule, failures: 1, last_run: { ...view0.schedule.last_run!, trigger, outcome: "failed", problem } },
      history: [{ at: "2026-11-20T18:00:00Z", kind: "failed", trigger, problem } as never, ...view0.history] });
    await nativeSays("on");
    for (const [device, decides] of [["android", "your phone decides"], ["iphone", "your iPhone decides"]] as const) {
      const closed = on(device, () => text(render(failedRun("closed"))));
      expect(closed).toMatch(new RegExp(`The last check couldn't finish\\. Planning Center couldn't be checked just now\\. Ozzie will try again ${T}, or later: ${decides}\\.`, "u"));
      expect(closed).toContain("A check couldn't finish. Planning Center couldn't be checked just now. Checked while Ozzie was closed.");
      expect(closed).not.toContain("show the last saved check");
      const open = on(device, () => text(render(failedRun("scheduled"))));
      expect(open).toContain(`The last check couldn't finish. ${problem} Ozzie will try again`);
      expect(open).toContain(`A check couldn't finish. ${problem}`);
    }
    // A failure kept with a phone's words names the device in hand, whichever check it was (an update that brings
    // "this tablet", or a phone unfolded since; review round 48).
    const kept = "This phone's secure storage was locked. Unlock this phone, then check again.";
    const lockedRun = (trigger: "closed" | "scheduled"): ProactiveView => ({ ...view0,
      schedule: { ...view0.schedule, failures: 1, last_run: { ...view0.schedule.last_run!, trigger, outcome: "failed", problem: kept } },
      history: [{ at: "2026-11-20T18:00:00Z", kind: "failed", trigger, problem: kept } as never] });
    const tablet = on("tablet", () => text(render(lockedRun("scheduled"))));
    expect(tablet).toContain("The last check couldn't finish. This tablet's secure storage was locked. Unlock this tablet, then check again. Ozzie will try again");
    expect(tablet).toContain("A check couldn't finish. This tablet's secure storage was locked. Unlock this tablet, then check again.");
    expect(on("tablet", () => text(render(lockedRun("closed"))))).toContain("The last check couldn't finish. This tablet's secure storage was locked. Ozzie will try again");
    expect(on("android", () => text(render(lockedRun("scheduled"))))).toContain(`The last check couldn't finish. ${kept}`);
    // The other way round: kept by a folding phone started open, read after it is started closed (review round 49).
    const open = lockedRun("scheduled"), said = kept.replaceAll("phone", "tablet");
    const fromTablet = { ...open, schedule: { ...open.schedule, last_run: { ...open.schedule.last_run!, problem: said } }, history: [{ ...open.history[0]!, problem: said } as never] };
    const folded = on("android", () => text(render(fromTablet)));
    expect(folded).toContain(`The last check couldn't finish. ${kept}`);
    expect(folded).toContain(`A check couldn't finish. ${kept}`);
    expect(folded).not.toContain("tablet");
  });

  it("a refused check made while Ozzie was closed says only that it was refused, with no copy button; an open one keeps both (asked after the build, owner, 2026-12-09)", async () => {
    const view0 = await watched();
    const refusedRun = (trigger: "closed" | "scheduled"): ProactiveView => ({ ...view0,
      schedule: { ...view0.schedule, failures: 1, last_run: { ...view0.schedule.last_run!, trigger, outcome: "failed", problem: CHECK_REFUSED } },
      history: [{ at: "2026-11-20T18:00:00Z", kind: "failed", trigger, problem: CHECK_REFUSED } as never, ...view0.history] });
    await nativeSays("on");
    for (const device of ["android", "iphone"] as const) {
      const closed = on(device, () => text(render(refusedRun("closed"))));
      expect(closed).toContain(`The last check couldn't finish. ${REFUSED.summary} Ozzie will try again`);
      expect(closed).not.toContain(ADMIN_COPY);
      expect(closed).not.toContain("A Planning Center administrator");
      const open = on(device, () => text(render(refusedRun("scheduled"))));
      expect(open).toContain(`The last check couldn't finish. ${CHECK_REFUSED} Ozzie will try again`);
      expect(open).toContain(ADMIN_COPY);
    }
    // The Mac's own check, refused: as before, its explanation and the button.
    const mac = text(render(refusedRun("scheduled")));
    expect(mac).toContain(CHECK_REFUSED);
    expect(mac).toContain(ADMIN_COPY);
  });
});

describe("guided setup's last line matches How often once checks while Ozzie is closed are on (owner decision 2026-12-09, item 6)", () => {
  // Asked after the build (owner, 2026-12-09): two sentences, the plan's own after when Ozzie checks.
  const LEAD = "Ozzie checks your services when you open it, while it's on your screen, and now and then while it's closed. After this Sunday Morning plan, it moves on to the next one by itself.";

  it("says when Ozzie checks, then the plan, then How often's following sentences on each phone", () => {
    expect(on("android", () => closedSetupLine("Sunday Morning"))).toBe(`${LEAD} Your phone decides when, so a check may come late or not until you open Ozzie.`);
    expect(on("iphone", () => closedSetupLine("Sunday Morning"))).toBe(
      `${LEAD} Your iPhone decides when and gives Ozzie little time, so checks may come late or wait until you open Ozzie. ${CLOSED_IPHONE_SWIPE}`);
    expect(on("ipad", () => closedSetupLine("Sunday Morning"))).toBe(
      `${LEAD} Your iPad decides when and gives Ozzie little time, so checks may come late or wait until you open Ozzie. ${CLOSED_IPHONE_SWIPE}`);
    // How often's every sentence after its first, as Keeping watch says them on that device.
    for (const device of ["android", "iphone", "ipad"] as const) {
      const howOften = on(device, closedHowOften);
      expect(on(device, () => closedSetupLine("Sunday Morning")), device).toBe(`${LEAD} ${howOften.slice(howOften.indexOf(". ") + 2)}`);
    }
    // A service with no name yet: "this service plan".
    expect(on("android", () => closedSetupLine(""))).toContain(" After this service plan, it moves on to the next one by itself. ");
  });
});

describe("the data settings button on Android (slice 6)", () => {
  it("pressing it asks native to open the phone's data settings for Ozzie, and nothing else", async () => {
    const view = await watched();
    await nativeSays("on", "granted", "blocked");
    // Mounted for real, so the button's own press is what runs. Last in this file: the fake document stays on globalThis.
    const { installFakeDom } = await import("./fake-dom.js");
    const dom = installFakeDom();
    markPhone(root, DEVICES.android);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const mounted = createRoot(dom.root as unknown as Element);
    const keepingWatch = () => React.createElement(ProactivePage, {
      view, names: {}, organization: "1001", planId: "92902197", readiness: "ready", busy: false, now: "2026-11-20T18:05:00Z",
      onCheckNow: () => {}, onPause: () => {}, onResume: () => {}, onPrefs: () => {},
    } as never);
    native.sent = [];
    await act(async () => { mounted.render(keepingWatch()); });
    // As it opens, Keeping watch reads both again (slice 6 review round 1, L3): native still says blocked.
    expect(native.sent.map(s => s.command).sort()).toEqual(["background_data_state", "notices_state"]);
    expect(dom.seen()).toContain(CLOSED_WIFI_ONLY);
    const button = dom.button(OPEN_DATA_SETTINGS);
    expect(button).not.toBeNull();
    native.sent = [];
    await act(async () => { dom.press(button!); });
    expect(native.sent.map(s => s.command)).toEqual(["open_background_data_settings"]);
    // Nothing opened (native said unavailable): the line and the button stay.
    native.answers.set("open_background_data_settings", new Error("unavailable"));
    await act(async () => { dom.press(button!); });
    expect(dom.seen()).toContain(CLOSED_WIFI_ONLY);
    await act(async () => { mounted.unmount(); });
    // Opened on an iPhone it reads notices and Background App Refresh, and on the Mac nothing at all.
    for (const [device, commands] of [["iphone", ["background_refresh_state", "notices_state"]], ["mac", []]] as const) {
      markPhone(root, DEVICES[device]);
      const again = createRoot(dom.root as unknown as Element);
      native.sent = [];
      await act(async () => { again.render(keepingWatch()); });
      expect(native.sent.map(s => s.command).sort(), device).toEqual(commands);
      await act(async () => { again.unmount(); });
    }
    // An iPhone with Background App Refresh off for Ozzie (owner decision 2026-12-09, item 7): its button opens Ozzie's
    // page in Settings, and nothing else.
    await nativeSays("refresh");
    markPhone(root, DEVICES.iphone);
    const iphone = createRoot(dom.root as unknown as Element);
    await act(async () => { iphone.render(keepingWatch()); });
    expect(dom.seen()).toContain("Checks while Ozzie is closed are off on this iPhone: Background App Refresh is off for Ozzie.");
    const open = dom.button(OPEN_SETTINGS);
    expect(open).not.toBeNull();
    native.sent = [];
    await act(async () => { dom.press(open!); });
    expect(native.sent.map(s => s.command)).toEqual(["open_background_refresh_settings"]);
    await act(async () => { iphone.unmount(); });
  });
});

describe("notice permission has one authoritative settling operation", () => {
  for (const decision of ["granted", "denied"] as const) {
    it(`keeps the actual ${decision} decision when a foreground refresh saw prompt before the phone's question settled`, async () => {
      const pending: { command: string; resolve: (answer: string) => void }[] = [];
      const store = new ClosedChecks(<T,>(command: string) => new Promise<T>(resolve => {
        pending.push({ command, resolve: answer => resolve(answer as T) });
      }));
      const asked = store.askForNotices();
      const read = store.refreshNotices();
      pending[1]!.resolve("prompt");
      await read;
      pending[0]!.resolve(decision);
      expect(await asked).toBe(decision);
      expect(store.view().notices).toBe(decision);
    });
  }

  it("settles from the newest refresh without waiting for a superseded read", async () => {
    const pending: ((answer: string) => void)[] = [];
    const store = new ClosedChecks(<T,>() => new Promise<T>(resolve => { pending.push(answer => resolve(answer as T)); }));
    const asked = store.askForNotices();
    const older = store.refreshNotices();
    pending[0]!("prompt");
    // The native question could not say, and the overlapping foreground read is still pending.
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(store.view().noticesPhase).toBe("asking");

    const latest = store.refreshNotices();
    pending[2]!("granted");
    await latest;
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(store.view()).toMatchObject({ notices: "granted", noticesPhase: "settled" });
    await expect(asked).resolves.toBe("granted");

    // The older read completes later, with a stale answer.
    pending[1]!("prompt");
    await older;
    expect(store.view()).toMatchObject({ notices: "granted", noticesPhase: "settled" });
  });

  it("makes only one native question when both places ask while the person is answering", async () => {
    const pending: ((answer: string) => void)[] = [];
    const store = new ClosedChecks(<T,>() => new Promise<T>(resolve => { pending.push(answer => resolve(answer as T)); }));
    const today = store.askForNotices();
    const keepingWatch = store.askForNotices();
    expect(pending).toHaveLength(1);
    pending[0]!("denied");
    await expect(today).resolves.toBe("denied");
    await expect(keepingWatch).resolves.toBe("denied");
  });
});

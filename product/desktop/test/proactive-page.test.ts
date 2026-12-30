import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { createProactive, DEFAULT_PREFS, type KeyValueStore, type ProactiveView } from "../src/proactive.js";
import { ProactivePage, scheduleLine } from "../src/proactive-page.js";
import { ConnectionPage } from "../src/connection-page.js";
import { sundayProblem, type Settings } from "../src/sunday-source.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import type { SundayCapture } from "../../../core/src/sunday-capture.js";
import type { RunRecord } from "../../../core/src/schedule.js";
import type { Readiness } from "../src/proactive.js";
import { markPhone } from "../src/phone.js";
import type { SundayChange } from "../../../core/src/sunday-changes.js";
import type { NoticedItem } from "../src/responsibility-runner.js";
import { noticedChanges } from "../src/responsibility-words.js";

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

/** A real controller run on fixed fictional data: baseline, a missed hour, then a decline. */
async function viewAfterDecline(): Promise<ProactiveView> {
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
  return p.view();
}
const render = (view: ProactiveView, names: Record<string, string>, readiness: Readiness = "ready") => renderToStaticMarkup(React.createElement(ProactivePage, {
  view, names, organization: "1001", planId: "92902197", readiness, busy: false, now: "2026-11-20T18:05:00Z",
  onCheckNow: () => {}, onPause: () => {}, onResume: () => {}, onPrefs: () => {},
}));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, "\"").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("Keeping watch", () => {
  it("says when the service starts only of what is urgent, on Keeping watch and a job's card (Codex review 24, #3)", async () => {
    const line = (kind: "lead-missing" | "confirmed-declined", urgency: SundayChange["urgency"]): SundayChange => ({ id: kind, kind, effect: "worse", urgency, position: "Greeter", team_id: "7593350", service_starts_at: "2026-11-22T14:30:00Z",
      ...(kind === "confirmed-declined" ? { person_id: "601" } : {}) });
    const view = await viewAfterDecline(), page = (c: SundayChange) => text(render({ ...view, history: [{ at: "2026-11-20T18:00:00Z", kind: "changes", changes: [c] }] } as ProactiveView, {}));
    expect(page(line("lead-missing", "attention"))).toContain("No one is confirmed to lead Greeter this Sunday now.");
    for (const kind of ["lead-missing", "confirmed-declined"] as const) expect(page(line(kind, "attention"))).not.toContain("Service starts");
    expect(page(line("confirmed-declined", "urgent"))).toContain("Service starts Sun, Nov 22,");
    expect(noticedChanges({ changes: [line("lead-missing", "attention")] } as unknown as NoticedItem, {})).toEqual(["No one is confirmed to lead Greeter this Sunday now."]);
  });
  it("says what runs, which account, what it can do, and how to stop it", async () => {
    const page = text(render(await viewAfterDecline(), {}));
    expect(page).toContain("Keeping watch");
    expect(page).toContain("What Ozzie is watching");
    expect(page).toContain("Ozzie keeps an eye on your services Runs by itself whenever Ozzie is open.");
    // Its interval, under Schedule and quiet hours, is named for it (Keep Sunday covered keeps its own times), and is the
    // longest it waits: with its window on screen Ozzie reads again sooner (App's stale refresh).
    expect(page).toContain("Look at your services at least every");
    expect(page).toContain("Reads only. It never sends a message for you.");
    // Where Ozzie reads, with the church by its name when known; never its organization number (spec §6).
    expect(page).toContain("Planning Center Services Ozzie keeps an eye on your services");
    expect(page).not.toContain("1001");
    expect(page).not.toMatch(/runs automatically|automatic checks|regular Sunday check/u);
    // Closing the window doesn't stop Ozzie (it stays in the menu bar); quitting does, and so does sleep, said outside any fold.
    expect(page).toContain("How often When Ozzie opens, then at least every hour while it is running, even with its window closed. While its window is on screen, about every 30 minutes.");
    expect(page).toContain("What Ozzie is watching Nothing runs after you quit Ozzie or while this Mac is asleep.");
    expect(page).toContain("See how this works Ozzie keeps checking while its window is closed. It stays as the small Ozzie picture at the top of your screen.");
    expect(page).toContain("Time zone: ");
    expect(page).toContain("Pause keeping an eye on your services");
    expect(page).toContain("Check now");
    expect(page).toContain("“Sunday coverage needs attention. Open Ozzie to see details.” It never includes names or details.");
  });

  it("reports the missed check and lists changes, resolving names only from the names it is given", async () => {
    const view = await viewAfterDecline();
    const withNames = text(render(view, nov22Capture().names));
    expect(withNames).toContain("A scheduled check was missed at");
    expect(withNames).toContain("Avery Brightwater declined Greeter after confirming.");
    expect(withNames).toContain("Urgent");
    expect(withNames).toContain("Notice sent");
    const without = text(render(view, {}));
    expect(without).toContain("Someone declined Greeter after confirming.");
    for (const name of Object.values(nov22Capture().names)) expect(without).not.toContain(name);
  });

  it("doesn't claim a schedule before setup, and offers Resume when paused", async () => {
    const view = await viewAfterDecline();
    expect(text(render(view, {}, "not-connected"))).toContain("Not running yet. Connect Planning Center under Settings");
    const paused = text(render({ ...view, schedule: { ...view.schedule, paused: true, next_run_at: null } }, {}));
    expect(paused).toContain("Resume keeping an eye on your services");
    expect(paused).toContain("Paused. Ozzie doesn't look at your services until you resume.");
  });

  it("says how often as the most it waits, and the window's quicker reads only when they are quicker", async () => {
    const view = await viewAfterDecline();
    const at = (intervalMinutes: number, runOnLaunch: boolean) => text(render({ ...view, prefs: { ...view.prefs, intervalMinutes, runOnLaunch } }, {}));
    expect(at(120, false)).toContain("How often At least every 2 hours while it is running, even with its window closed. While its window is on screen, about every 30 minutes.");
    // Every 30 or 15 minutes already is as often as the window's reads: nothing more to say.
    expect(at(30, true)).toContain("How often When Ozzie opens, then at least every 30 minutes while it is running, even with its window closed. Telling you");
    expect(at(15, false)).toContain("How often At least every 15 minutes while it is running, even with its window closed. Telling you");
    for (const page of [at(60, true), at(60, false)]) expect(page).not.toMatch(/(?<!at least )\bevery hour\b/iu);
  });

  it("says who started a check outside the schedule, in plain words, and never names a button (polish 3, item 2)", async () => {
    // Check now, a question in Ask and the first read after setup are a person's; Ozzie's own re-read while its window is
    // on screen, a job's check and the read after the plan moves on are Ozzie's (proactive.ts checkNow, as the ledger says).
    const view = await viewAfterDecline();
    const last: RunRecord = { ...view.schedule.last_run!, trigger: "manual" };
    const shown = (run: RunRecord, paused = false) => text(render({ ...view, schedule: { ...view.schedule, last_run: run, ...(paused ? { paused: true, next_run_at: null } : {}) } }, {}));
    expect(shown({ ...last, by: "person" })).toMatch(/Last check [^.]+, started by you\. Finished\./u);
    // Paused, a check someone asked for is still theirs.
    expect(shown({ ...last, by: "person" }, true)).toMatch(/Last check [^.]+, started by you\. Finished\./u);
    expect(shown({ ...last, by: "ozzie" })).toMatch(/Last check [^.]+, an extra check by Ozzie\. Finished\./u);
    // Paused, a job's check or the read after the plan moves on still runs: the words stay true (review of polish 3, L2).
    const pausedOzzie = shown({ ...last, by: "ozzie" }, true);
    expect(pausedOzzie).toMatch(/Last check [^.]+, an extra check by Ozzie\. Finished\./u);
    expect(pausedOzzie).not.toMatch(/between scheduled checks|outside the schedule/u);
    // A check kept before who started it was recorded says neither, paused or not.
    expect(shown(last)).toMatch(/Last check [^.]+, an extra check\. Finished\./u);
    expect(shown(last, true)).toMatch(/Last check [^.]+, an extra check\. Finished\./u);
    for (const run of [last, { ...last, by: "person" }, { ...last, by: "ozzie" }] satisfies RunRecord[]) {
      expect(shown(run)).not.toMatch(/outside the schedule|between scheduled checks|Check now\b[^.]*\. Finished/u);
    }
    // A check that couldn't finish says who started it the same way.
    expect(shown({ ...last, by: "person", outcome: "failed", problem: "Planning Center didn't answer." })).toMatch(/Last check [^.]+, started by you\. Couldn't finish\./u);
    // The schedule's own starts read as plain words after the time.
    const why = (trigger: "scheduled" | "launch" | "retry" | "resume" | "catch-up") => shown({ ...last, trigger });
    expect(why("scheduled")).toMatch(/Last check [^.]+, on schedule\. Finished\./u);
    expect(why("launch")).toMatch(/Last check [^.]+, when Ozzie opened\. Finished\./u);
    expect(why("retry")).toMatch(/Last check [^.]+, trying again after a problem\. Finished\./u);
    expect(why("resume")).toMatch(/Last check [^.]+, after checks were turned back on\. Finished\./u);
    expect(why("catch-up")).toMatch(/Last check [^.]+, catching up after a missed check\. Finished\./u);
  });

  it("lists what changed, and says only changes are listed once there is something to list", async () => {
    const view = await viewAfterDecline();
    expect(text(render(view, {}))).toContain("Only changes are listed. A check that finds the same facts as the one before adds nothing here.");
    const empty = text(render({ ...view, history: [] }, {}));
    expect(empty).toContain("What changed recently Nothing yet. After the first check, Ozzie lists what changes from one check to the next. Schedule and quiet hours");
  });

  it("uses plain product language", async () => {
    const page = text(render(await viewAfterDecline(), nov22Capture().names));
    expect(page).not.toMatch(/\b(agents?|logs?|sessions?|connectors?|skills?|harness|approve|block|all clear|at risk|drifting)\b/i);
  });
});

// Ozzie on iPhone and Android (issue 76): a phone checks on opening only once the interval has run out, and doesn't read
// again after 30 minutes on screen (stale-refresh.ts), so it neither offers nor says either.
describe("Keeping watch on a phone", () => {
  const root = { classList: { add: () => {} } };
  it("hides Also check when Ozzie opens and says neither the opening check nor the shorter on-screen time", async () => {
    const view = await viewAfterDecline();
    const mac = text(render(view, {}));
    expect(mac).toContain("Also check when Ozzie opens");
    expect(mac).toContain("While its window is on screen, about every 30 minutes.");
    try {
      markPhone(root, { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 });
      const phone = text(render(view, {}));
      expect(phone).not.toContain("Also check when Ozzie opens");
      expect(phone).toContain("How often When you open Ozzie or come back to it, and while it is on your screen, about every hour. Checks wait while you are away from Ozzie.");
      expect(phone).not.toContain("While its window is on screen");
      expect(phone).not.toContain("When Ozzie opens");
    } finally {
      markPhone(root, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 });
    }
    expect(text(render(view, {}))).toContain("Also check when Ozzie opens");
  });

  const android = () => markPhone(root, { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 });
  const mac = () => markPhone(root, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 });
  const onAPhone = <T,>(f: () => T): T => { try { android(); return f(); } finally { mac(); } };
  // An iPhone: its notices came with its checks while closed (slice 5 of docs/planning/mobile-checks-while-closed.md, as
  // Android's in slice 4; their own tests are in closed-checks.test.ts).
  const iphone = () => markPhone(root, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 });
  const onAnIPhone = <T,>(f: () => T): T => { try { iphone(); return f(); } finally { mac(); } };
  // The words of a Mac's Ozzie that are false on a phone, which pauses Ozzie soon after it is left (review 3 of issue 76, H1).
  const MAC_WORDS = ["window", "quit", "this Mac", "while it is running", "at least every", "at most", "notice", "Notices", "privately"];
  // Of those, the ones still false on a phone that shows notices (an iPhone since slice 5, Android since slice 4).
  const MAC_ONLY = MAC_WORDS.filter(word => !/notice|privately/iu.test(word));
  // A failed check, with its retry due, as the page shows it; without the missed hour, kept only by a Mac (review 3, L3).
  const failed = (view: ProactiveView): ProactiveView => ({ ...view,
    history: view.history.filter(e => e.kind !== "missed"),
    schedule: { ...view.schedule, failures: 1, last_run: { ...view.schedule.last_run!, outcome: "failed", problem: "Planning Center didn't answer." } } });

  it("says how often a phone checks as it really does: when opened or brought back, once the interval has passed (review 3, H1)", async () => {
    const view = await viewAfterDecline();
    const at = (intervalMinutes: number, runOnLaunch: boolean) => text(render({ ...view, prefs: { ...view.prefs, intervalMinutes, runOnLaunch } }, {}));
    const phoneAt = (intervalMinutes: number, runOnLaunch: boolean) => onAPhone(() => at(intervalMinutes, runOnLaunch));
    const how = (page: string) => /How often (.*?) Telling you|How often (.*?) Check now/u.exec(page)?.slice(1).find(Boolean) ?? "";
    for (const runOnLaunch of [true, false]) {
      expect(how(phoneAt(60, runOnLaunch))).toBe("When you open Ozzie or come back to it, and while it is on your screen, about every hour. Checks wait while you are away from Ozzie.");
      expect(how(phoneAt(120, runOnLaunch))).toBe("When you open Ozzie or come back to it, and while it is on your screen, about every 2 hours. Checks wait while you are away from Ozzie.");
      expect(how(phoneAt(30, runOnLaunch))).toBe("When you open Ozzie or come back to it, and while it is on your screen, about every 30 minutes. Checks wait while you are away from Ozzie.");
      for (const minutes of [15, 30, 60, 120, 240]) for (const word of MAC_WORDS) expect(how(phoneAt(minutes, runOnLaunch))).not.toContain(word);
    }
    // The Mac says exactly what it said before.
    expect(how(at(60, true))).toBe("When Ozzie opens, then at least every hour while it is running, even with its window closed. While its window is on screen, about every 30 minutes.");
    expect(how(at(120, false))).toBe("At least every 2 hours while it is running, even with its window closed. While its window is on screen, about every 30 minutes.");
    expect(how(at(30, true))).toBe("When Ozzie opens, then at least every 30 minutes while it is running, even with its window closed.");
  });

  it("says in Settings how a phone checks, and for Genesis that it reads on every opening (review 3, H1, L2)", () => {
    const prefs = (intervalMinutes: number, runOnLaunch = true) => ({ ...DEFAULT_PREFS, intervalMinutes, runOnLaunch });
    for (const runOnLaunch of [true, false]) {
      expect(onAPhone(() => scheduleLine(prefs(60, runOnLaunch)))).toBe("When you open Ozzie and while it is on your screen, about every hour. Checks wait while you are away from Ozzie.");
      expect(onAPhone(() => scheduleLine(prefs(120, runOnLaunch)))).toBe("When you open Ozzie and while it is on your screen, about every 2 hours. Checks wait while you are away from Ozzie.");
      expect(onAPhone(() => scheduleLine(prefs(30, runOnLaunch)))).toBe("When you open Ozzie and while it is on your screen, about every 30 minutes. Checks wait while you are away from Ozzie.");
      // Genesis reads each time Ozzie opens, whatever the setting, and on its interval while Ozzie is on screen (genesis-church.tsx).
      // It doesn't read on a return, so it never says checks wait for one (final review, B).
      expect(onAPhone(() => scheduleLine(prefs(60, runOnLaunch), true))).toBe("When Ozzie opens, and every hour while it is on your screen.");
      expect(onAPhone(() => scheduleLine(prefs(120, runOnLaunch), true))).toBe("When Ozzie opens, and every 2 hours while it is on your screen.");
      for (const genesis of [false, true]) for (const minutes of [15, 30, 60, 120, 240]) for (const word of MAC_WORDS) {
        expect(onAPhone(() => scheduleLine(prefs(minutes, runOnLaunch), genesis))).not.toContain(word);
      }
    }
    // The Mac says exactly what it said before, Genesis or not.
    for (const genesis of [false, true]) {
      expect(scheduleLine(prefs(60), genesis)).toBe("At least every hour, and when Ozzie opens. Nothing runs after you quit Ozzie.");
      expect(scheduleLine(prefs(30, false), genesis)).toBe("At least every 30 minutes. Nothing runs after you quit Ozzie.");
    }
    // Settings asks for Genesis's own line by the church's system.
    const settings = readFileSync(new URL("../src/connection-page.tsx", import.meta.url), "utf8");
    expect(settings).toContain('${w.system === "genesis" ? "Ozzie reads Genesis on its own" : eyeLine()}: ${scheduleLine(prefs, w.system === "genesis")');
    // Settings on a phone, as it renders for Planning Center.
    const page = (prefsNow = DEFAULT_PREFS) => text(renderToStaticMarkup(React.createElement(ConnectionPage, {
      status: null, settings: { clientId: "fictional-client", organization: "1001", serviceTypeId: "1500", planId: "92902197" },
      onSettings: () => {}, onStatus: () => {}, prefs: prefsNow, onAutomatic: () => {}, onSetup: () => {} })));
    // Quiet hours on an iPhone too, now that it has notices for them to hold (slice 5; final review, D), as on Android (slice 4).
    expect(onAnIPhone(() => page())).toContain("Ozzie keeps an eye on your services: when you open Ozzie and while it is on your screen, about every hour. Checks wait while you are away from Ozzie. Quiet hours 9:00 PM to 7:00 AM. Notices wait until they end. Keep services covered");
    expect(onAPhone(() => page())).toContain("Ozzie keeps an eye on your services: when you open Ozzie and while it is on your screen, about every hour. Checks wait while you are away from Ozzie. Quiet hours 9:00 PM to 7:00 AM. Notices wait until they end. Keep services covered");
    expect(page()).toContain("Ozzie keeps an eye on your services: at least every hour, and when Ozzie opens. Nothing runs after you quit Ozzie. Quiet hours");
  });

  it("says a phone's next check is at its time while Ozzie is on screen, or when Ozzie is next opened after it; a retry the same way (review 3, M1; final review L1)", async () => {
    const view = await viewAfterDecline();
    const T = String.raw`\w{3}, \w{3} \d+, \d+:\d{2} [AP]M`;
    const phone = onAPhone(() => text(render(view, {})));
    expect(phone).toMatch(new RegExp(`Next check ${T}, or when you next open Ozzie after that\\. What it does`, "u"));
    const retry = onAPhone(() => text(render(failed(view), {})));
    expect(retry).toMatch(new RegExp(`Next check Trying again ${T}, or when you next open Ozzie after that\\. What it does`, "u"));
    expect(retry).toMatch(new RegExp(`The last check couldn't finish\\. Planning Center didn't answer\\. Ozzie will try again ${T}, or when you next open it after that\\.`, "u"));
    // The Mac says the time alone, as before.
    const macPage = text(render(view, {}));
    expect(macPage).toMatch(new RegExp(`Next check ${T}\\. What it does`, "u"));
    expect(macPage).not.toContain("when you next open Ozzie");
    const macRetry = text(render(failed(view), {}));
    expect(macRetry).toMatch(new RegExp(`Next check ${T}, trying again after a problem\\.`, "u"));
    expect(macRetry).toMatch(new RegExp(`Ozzie will try again ${T}\\.`, "u"));
    expect(macRetry).not.toContain("when you next open it");
  });

  it("Keeping watch and Settings' Keeping watch say only what an iPhone does: whole page, no Mac or window words, its notices in the phone's words (final review, F; slice 5)", async () => {
    const view = await viewAfterDecline();
    // As a phone keeps it: no missed hour (a phone never records one); then a failed check with a notice held from before.
    // With every kind of notice a check's entry can carry: since slice 5 an iPhone shows notices, so What changed says
    // what became of each, in the phone's words (until then it said none, review 5, M).
    const noticeKinds = ["sent", "held", "sent-later", "unavailable", "responsibility", "in-app", "briefing", "handed"] as const;
    const kept = view.history.filter(e => e.kind !== "missed");
    // The page lists the newest six, so the kinds are split over two views.
    const withNotices = (kinds: readonly (typeof noticeKinds)[number][]): ProactiveView => ({ ...view, history: kinds.map((notice, i) => ({ ...kept[0]!, at: `2026-11-20T1${i}:00:00Z`, notice })) });
    const phoneView = withNotices(noticeKinds.slice(0, 5));
    const otherNotices = withNotices(noticeKinds.slice(5));
    const held: ProactiveView = { ...failed(view), schedule: { ...failed(view).schedule, held: { since: "2026-11-20T03:00:00Z", urgent: false } } };
    const settingsPage = (prefs: typeof DEFAULT_PREFS | undefined) => text(renderToStaticMarkup(React.createElement(ConnectionPage, {
      status: null, settings: { clientId: "fictional-client", organization: "1001", serviceTypeId: "1500", planId: "92902197" },
      onSettings: () => {}, onStatus: () => {}, ...(prefs ? { prefs } : {}), onAutomatic: () => {}, onSetup: () => {} })));
    // Settings' Keeping watch section: from its heading to the next section's.
    const section = (page: string) => /Keeping watch (.*?) (?:Start Ozzie|A notice on your phone|Church lists)/u.exec(page)?.[1] ?? "";
    const pages = onAnIPhone(() => [
      ...[phoneView, held, { ...phoneView, prefs: { ...phoneView.prefs, intervalMinutes: 120, urgentDuringQuiet: true } }, otherNotices].map(v => text(render(v, {}))),
      ...[DEFAULT_PREFS, { ...DEFAULT_PREFS, urgentDuringQuiet: true }, undefined].map(prefs => section(settingsPage(prefs))),
    ]);
    for (const page of pages) {
      expect(page.length).toBeGreaterThan(40);
      for (const word of MAC_ONLY) expect(page, `"${word}" in: ${page}`).not.toContain(word);
      expect(page).not.toMatch(/See how this works|Ozzie keeps checking|System Settings/u);
    }
    const [keeping, withHeld, every2, others, settingsLine, settingsUrgent, settingsNoPrefs] = pages as [string, string, string, string, string, string, string];
    expect(keeping).toContain("Ozzie checks Planning Center for you and tells you privately when something needs you.");
    expect(keeping).toContain("Ozzie keeps an eye on your services Runs when you open Ozzie or come back to it, and while it is on your screen. Last check");
    expect(keeping).toContain("How often When you open Ozzie or come back to it, and while it is on your screen, about every hour. Checks wait while you are away from Ozzie.");
    // "iPhone" wherever the phone's words say this, your or the phone (owner decision 2026-12-09, item 2).
    expect(keeping).toContain("Telling you When something gets worse, a private notice on this iPhone: “Sunday coverage needs attention. Open Ozzie to see details.” It never includes names or details. Quiet hours 9:00 PM to 7:00 AM: notices wait until they end.");
    expect(keeping).toContain("Schedule and quiet hours Check your services about every");
    for (const row of ["Quiet hours start", "Quiet hours end", "Let urgent changes through during quiet hours"]) expect(keeping).toContain(row);
    expect(keeping).toMatch(/Time zone: [^.]+, this iPhone's time\./u);
    expect(withHeld).toContain("A notice is waiting until quiet hours end at 7:00 AM. Everything it's about is listed below.");
    // What became of each notice, in the phone's words; what isn't about a notice as before.
    for (const label of ["Notice sent", "Notice waiting for quiet hours to end", "Notice sent after quiet hours", "This iPhone didn't show the notice",
      "Keep services covered took care of the notice"]) expect(keeping).toContain(label);
    for (const page of pages) expect(page).not.toMatch(/\b([Tt]his|[Yy]our|[Tt]he) phone\b/u);
    expect(keeping).not.toContain("The Mac didn't show the notice");
    for (const label of ["Seen in Ozzie", "Kept for your briefing, as your Church rules say", "Keep services covered is checking this"]) expect(others).toContain(label);
    expect(every2).toContain("about every 2 hours.");
    expect(every2).toContain("Quiet hours 9:00 PM to 7:00 AM: notices wait until they end, except urgent ones.");
    expect(settingsLine).toContain("Ozzie keeps an eye on your services: when you open Ozzie and while it is on your screen, about every hour. Checks wait while you are away from Ozzie. Quiet hours 9:00 PM to 7:00 AM. Notices wait until they end.");
    expect(settingsUrgent).toContain("Quiet hours 9:00 PM to 7:00 AM. Notices wait until they end, except urgent ones.");
    expect(settingsNoPrefs).toContain("Ozzie keeps an eye on your services when you open Ozzie or come back to it, and while it is on your screen.");
    // The Mac's page and Settings keep every one of these, word for word.
    const macPage = text(render(held, {}));
    for (const line of ["Ozzie checks Planning Center for you and tells you privately when something needs you.", "Nothing runs after you quit Ozzie or while this Mac is asleep.",
      "Ozzie keeps checking while its window is closed. It stays as the small Ozzie picture at the top of your screen.",
      "If a check is missed because Ozzie was quit or this Mac was asleep, Ozzie catches up once when it can.", "Runs by itself whenever Ozzie is open.",
      "A notice is waiting until quiet hours end at 7:00 AM. Everything it's about is listed below.", "Schedule and quiet hours Look at your services at least every",
      "Quiet hours start", "Quiet hours end", "Let urgent changes through during quiet hours Off unless you turn it on. Changes always show here in Ozzie, quiet hours or not.",
      ", trying again after a problem."]) expect(macPage).toContain(line);
    expect(macPage).toMatch(/Time zone: [^.]+, this Mac's time\./u);
    const macNotices = text(render(phoneView, {})) + text(render(otherNotices, {}));
    for (const label of ["Notice sent", "Notice waiting for quiet hours to end", "Notice sent after quiet hours", "The Mac didn't show the notice",
      "Keep services covered took care of the notice", "Seen in Ozzie", "Kept for your briefing, as your Church rules say", "Keep services covered is checking this"]) expect(macNotices).toContain(label);
    expect(section(settingsPage(DEFAULT_PREFS))).toContain("at least every hour, and when Ozzie opens. Nothing runs after you quit Ozzie. Quiet hours 9:00 PM to 7:00 AM. Notices wait until they end.");
    expect(section(settingsPage(undefined))).toContain("Ozzie keeps an eye on your services on a schedule while Ozzie is open on this Mac, and tells you privately when something gets worse.");
  });

  it("an iPhone's check's card promises its own notice in the phone's words, and names no Mac (review 3, M2; slice 5)", async () => {
    const view = await viewAfterDecline();
    const macPage = text(render(view, {}));
    expect(macPage).toContain("Telling you When something gets worse, a private notice on this Mac: “Sunday coverage needs attention. Open Ozzie to see details.” It never includes names or details. Quiet hours 9:00 PM to 7:00 AM: notices wait until they end. Check now");
    // The card, and the problem said above it: the page's shared words (what runs after quitting, how it works, the time
    // zone) are the jobs' and Settings' and stay as they are for now (written down in mobile-basics.md).
    for (const v of [{ ...view, history: view.history.filter(e => e.kind !== "missed") }, failed(view)]) {
      const phone = onAnIPhone(() => text(render(v, {})));
      expect(phone).toContain("Telling you When something gets worse, a private notice on this iPhone: “Sunday coverage needs attention. Open Ozzie to see details.” It never includes names or details. Quiet hours 9:00 PM to 7:00 AM: notices wait until they end. Check now");
      const shown = /(?:The last check couldn't finish|Planning Center Services).*? Check now/u.exec(phone)?.[0] ?? "";
      expect(shown).toContain("How often");
      for (const word of MAC_ONLY) expect(shown).not.toContain(word);
    }
  });
});

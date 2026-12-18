import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { createProactive, notifySundayAttention, proactiveReadiness, sundayDigest, verifiedSundayCheck, verifySavedOnLaunch, type KeyValueStore, type ProactiveContext, type ProactiveDeps, type ProactiveHooks } from "../src/proactive.js";
import { sundayProblem, type Settings } from "../src/sunday-source.js";
import type { ConnectionStatus } from "../src/connection.js";
import { nov22Capture, PEOPLE, TEAMS } from "../../../core/src/fictional-sunday.js";
import { BACKGROUND_CHECKS } from "../../../core/src/kids-rules.js";
import { describeChange } from "../../../core/src/sunday-changes.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import { wednesdayCapture, wednesdayWithOperations } from "../../../core/test/fixtures/service-days/wednesday.js";
import { FICTIONAL_ROOM, withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { urgencyEntry } from "../../../core/src/finding-feedback.js";
import { roomsHolders } from "../src/services-merge.js";

const settings: Settings = { clientId: "fictional-client", organization: "1001", serviceTypeId: "1500", planId: "92902197" };
const status = (state: ConnectionStatus["state"]): ConnectionStatus => ({ state, organization: "1001", checked_at_ms: null, source: "", problem: null });
const rules: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const ZONE = "America/Chicago";

/** The fictional Sunday, read at `iso`, optionally changed. */
function captureAt(iso: string, change?: (c: SundayCapture) => void, base: () => SundayCapture = nov22Capture): SundayCapture {
  const c = base();
  change?.(c);
  const delta = Date.parse(iso) - Date.parse(c.completed_at);
  const shift = (t: string) => new Date(Date.parse(t) + delta).toISOString();
  return { ...c, started_at: shift(c.started_at), completed_at: shift(c.completed_at), reads: c.reads.map(r => ({ ...r, checked_at: shift(r.checked_at) })) };
}
type Row = { id: string; attributes: Record<string, unknown> };
const rows = (c: SundayCapture, collection: string) => c.reads.find(r => r.collection === collection)!.body!.data as Row[];
const decline = (c: SundayCapture) => {
  rows(c, "team_members").find(m => m.id === "401")!.attributes.status = "D";
  rows(c, "needed_positions").find(n => n.attributes.team_position_name === "Greeter")!.attributes.quantity = 2;
};

function harness(start: string, store = memoryStore(), base: () => SundayCapture = nov22Capture, phone?: () => boolean) {
  let now = start;
  let change: ((c: SundayCapture) => void) | undefined;
  let fail: unknown = null;
  let hold: Promise<void> | null = null;
  const check = vi.fn(async () => {
    if (hold) await hold;
    if (fail !== null) throw fail;
    return captureAt(now, change, base);
  });
  const notify = vi.fn(async () => {});
  const deps: ProactiveDeps = {
    store, now: () => now, timeZone: () => ZONE, check, notify, problem: sundayProblem,
    timers: { setInterval: () => 0, clearInterval: () => {} }, ...(phone ? { phone } : {}),
  };
  const context: ReturnType<ProactiveHooks["context"]> = { settings, rules, status: status("connected") as ConnectionStatus | null };
  const hooks: ProactiveHooks = { context: () => context, onStatus: () => {}, onCapture: vi.fn() };
  const p = createProactive(deps);
  return {
    p, check, notify, hooks, context, store,
    set: (iso: string) => { now = iso; },
    changeTo: (f?: (c: SundayCapture) => void) => { change = f; },
    failWith: (e: unknown) => { fail = e; },
    holdChecks: () => { let release!: () => void; hold = new Promise(r => { release = r; }); return () => { hold = null; release(); }; },
    /** Start the controller and wait for the launch check. */
    launch: async () => { p.start(hooks); await p.tick(); },
  };
}
function memoryStore(): KeyValueStore & { dump: () => string } {
  const data = new Map<string, string>();
  return { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, dump: () => [...data.values()].join("\n") };
}
const names = Object.values(nov22Capture().names);

describe("proactive Sunday checks while Ozzie is open", () => {
  beforeEach(() => invoke.mockReset());

  it("checks on launch, keeps a baseline, and sends one discreet notice when a later check finds something worse", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    await h.launch();
    expect(h.check).toHaveBeenCalledTimes(1);
    expect(h.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.p.view().schedule.next_run_at).toBe("2026-11-20T16:00:00.000Z");

    h.set("2026-11-20T15:30:00Z");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(1);

    h.changeTo(decline);
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(2);
    expect(h.notify).toHaveBeenCalledTimes(1);
    // The fictional plan is on a Sunday: the notice's fixed line names Sunday by its closed code (native contract N8).
    expect(h.notify).toHaveBeenCalledWith({ day: "sunday" });
    const [latest] = h.p.view().history;
    expect(latest).toMatchObject({ kind: "changes", trigger: "scheduled", notice: "sent" });
    expect(latest!.changes!.map(c => [c.kind, c.urgency])).toEqual([["confirmed-declined", "urgent"], ["need-increased", "urgent"]]);
    expect(h.hooks.onCapture).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "live" }), "scheduled");

    // The same facts an hour later: no new change and no second notice.
    h.set("2026-11-20T17:00:00Z");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(3);
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.p.view().history).toHaveLength(2);
    for (const name of names) expect(h.store.dump()).not.toContain(name);
  });

  it("tells each check how it started, so the task ledger can say automatic or manual", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    const trigger = () => (h.check.mock.calls.at(-1) as unknown[] | undefined)?.[2];
    await h.launch();
    expect(trigger()).toBe("launch");
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(trigger()).toBe("scheduled");
    await h.p.checkNow();
    expect(trigger()).toBe("manual");
  });

  it("keeps who started a check outside the schedule, as the ledger does: a person unless the caller says automatic", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    await h.launch();
    await h.p.checkNow();
    expect(h.p.view().schedule.last_run).toMatchObject({ trigger: "manual", by: "person", outcome: "ok" });
    await h.p.checkNow("manual");
    expect(h.p.view().schedule.last_run).toMatchObject({ trigger: "manual", by: "person" });
    await h.p.checkNow("automatic");
    expect(h.p.view().schedule.last_run).toMatchObject({ trigger: "manual", by: "ozzie" });
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.p.view().schedule.last_run).toMatchObject({ trigger: "scheduled" });
    expect(h.p.view().schedule.last_run).not.toHaveProperty("by");
  });

  it("holds the notice during quiet hours and sends it once after they end", async () => {
    // 02:30Z is 8:30 PM in Chicago; quiet hours start at 9:00 PM.
    const h = harness("2026-11-21T02:30:00Z");
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-21T04:00:00Z");
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.p.view().history[0]).toMatchObject({ kind: "changes", notice: "held" });
    expect(h.p.view().schedule.held).not.toBeNull();

    h.set("2026-11-21T12:50:00Z"); // 6:50 AM, still quiet (the overdue check it runs finds nothing new)
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
    h.set("2026-11-21T13:01:00Z"); // 7:01 AM
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
    // On the Mac the release names no held notice: only a phone's goes through native code's once-only record (review 3, M).
    expect((h.notify.mock.calls[0] as unknown[])[0] ?? {}).not.toHaveProperty("held");
    expect(h.p.view().history.find(e => e.kind === "changes")!.notice).toBe("sent-later");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
  });

  it("a held notice is rechecked when quiet hours end: a decline restored overnight brings no notice", async () => {
    // 02:30Z is 8:30 PM in Chicago. Greeter is declined at 10:00 PM and restored before 7:00 AM; other roles stay open.
    const h = harness("2026-11-21T02:30:00Z");
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-21T04:00:00Z");
    await h.p.tick();
    expect(h.p.view().history[0]).toMatchObject({ kind: "changes", notice: "held" });
    h.changeTo(undefined);
    h.set("2026-11-21T12:50:00Z"); // 6:50 AM, still quiet: the overdue check reads it restored
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.p.view().latest["1001:92902197"]!.status).not.toBe("checked-scope-clear");
    h.set("2026-11-21T13:01:00Z"); // 7:01 AM: nothing held still holds, so nothing is sent
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.p.view().schedule.held).toBeNull();
    expect(h.p.view().history.find(e => e.kind === "changes" && e.changes!.some(c => c.kind === "confirmed-declined"))!.notice).toBe("none");
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("a held notice is rechecked against the latest saved check: still declined there, it goes out once", async () => {
    const h = harness("2026-11-21T02:30:00Z");
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-21T04:00:00Z");
    await h.p.tick();
    h.set("2026-11-21T12:50:00Z"); // 6:50 AM: a newer check still reads the decline
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
    h.set("2026-11-21T13:01:00Z");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.p.view().history.find(e => e.kind === "changes")!.notice).toBe("sent-later");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
  });

  it("a held notice is rechecked against the person's Church rules too: a kind kept for the briefing overnight sends none", async () => {
    const h = harness("2026-11-21T02:30:00Z");
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-21T04:00:00Z");
    await h.p.tick();
    h.context.rules = { ...rules, feedback: [{ type: "urgency", id: "u", kind: "needs-people", at: "2026-11-21T05:00:00Z", level: "briefing" }] };
    h.set("2026-11-21T13:01:00Z");
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("Pause everything pauses this check too, drops a held notice, and lifting it restores each to its own state", async () => {
    const h = harness("2026-11-21T03:00:00Z");
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-21T04:00:00Z");
    await h.p.tick();
    expect(h.p.view().history[0]).toMatchObject({ kind: "changes", notice: "held" });
    h.p.pauseWithEverything(true);
    expect(h.p.view().schedule).toMatchObject({ paused: true, held: null });
    // The held entry no longer says it is waiting, as the responsibilities' held notices don't.
    expect(h.p.view().history[0]!.notice).toBe("none");
    h.p.pauseWithEverything(false);
    expect(h.p.view().schedule.paused).toBe(false);
    // Resuming checks again at once; quiet hours end with nothing held to send.
    await h.p.tick();
    expect(h.p.view().schedule.held).toBeNull();
    h.set("2026-11-21T12:31:00Z");
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("lifting Pause everything leaves this check as the person last set it, even after a restart", async () => {
    // Paused on its own first: it stays paused.
    const h = harness("2026-11-20T15:00:00Z");
    await h.launch();
    h.p.pause();
    h.p.pauseWithEverything(true);
    const again = harness("2026-11-20T16:00:00Z", h.store);
    again.p.pauseWithEverything(false);
    expect(again.p.view().schedule.paused).toBe(true);
    // Paused on its own while everything was paused: lifting everything leaves it paused.
    const k = harness("2026-11-20T15:00:00Z");
    await k.launch();
    k.p.pauseWithEverything(true);
    k.p.resume();
    k.p.pause();
    k.p.pauseWithEverything(false);
    expect(k.p.view().schedule.paused).toBe(true);
    // Not paused on its own: lifting everything resumes it.
    const m = harness("2026-11-20T15:00:00Z");
    await m.launch();
    m.p.pauseWithEverything(true);
    m.p.pauseWithEverything(true);
    m.p.pauseWithEverything(false);
    expect(m.p.view().schedule.paused).toBe(false);
  });

  it("Worth a look never sends a notice: a declined request or a check that couldn't be completed shows in Ozzie, with no notice", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    await h.launch();
    // The pending Lyrics request is declined: Worth a look on its Sunday card.
    const declined = (c: SundayCapture) => { rows(c, "team_members").find(m => m.id === "403")!.attributes.status = "D"; };
    h.changeTo(declined);
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.p.view().history[0]).toMatchObject({ kind: "changes", trigger: "scheduled", notice: "none" });
    expect(h.p.view().history[0]!.changes!.map(c => c.kind)).toEqual(["pending-declined"]);
    // It still shows as new in Ozzie.
    expect(h.p.view().unseen).toBe(1);
    // A Planning Center read that didn't complete: the check isn't a full picture, Worth a look too.
    h.changeTo(c => { declined(c); c.reads.find(r => r.collection === "needed_positions")!.outcome = "provider_failure"; });
    h.set("2026-11-20T17:00:00Z");
    await h.p.tick();
    expect(h.p.view().history[0]!.changes!.map(c => c.kind)).toEqual(["coverage-unverified"]);
    expect(h.p.view().history[0]!.notice).toBe("none");
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("lets an urgent change through quiet hours only when the person chose that", async () => {
    const h = harness("2026-11-21T03:00:00Z");
    h.p.setPrefs({ ...h.p.view().prefs, urgentDuringQuiet: true });
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-21T04:00:00Z");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.p.view().history[0]!.notice).toBe("sent");
  });

  it("Put this in the briefing: a kind the person keeps for the briefing changes in Ozzie but sends no notice", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    h.context.rules = { ...rules, feedback: [{ type: "urgency", id: "u", kind: "needs-people", at: "2026-11-20T14:00:00Z", level: "briefing" }] };
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.p.view().history[0]).toMatchObject({ kind: "changes", notice: "briefing" });
    expect(h.p.view().history[0]!.changes!.map(c => c.kind)).toEqual(["confirmed-declined", "need-increased"]);
  });

  it("Always tell me right away: outside the urgent window it still waits for quiet hours, unless urgent ones are let through", async () => {
    for (const [urgentDuringQuiet, expected] of [[false, "held"], [true, "sent"]] as const) {
      const h = harness("2026-11-21T02:30:00Z");
      h.p.setPrefs({ ...h.p.view().prefs, urgentDuringQuiet, urgentWithinHours: 1 });
      h.context.rules = { ...rules, feedback: [{ type: "urgency", id: "r", kind: "needs-people", at: "2026-11-20T14:00:00Z", level: "right-away" }] };
      await h.launch();
      h.changeTo(decline);
      h.set("2026-11-21T04:00:00Z"); // 10:00 PM in Chicago
      await h.p.tick();
      expect(h.p.view().history[0]!.notice).toBe(expected);
    }
    // Without the rule, a change outside the window waits even with urgent ones let through.
    const h = harness("2026-11-21T02:30:00Z");
    h.p.setPrefs({ ...h.p.view().prefs, urgentDuringQuiet: true, urgentWithinHours: 1 });
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-21T04:00:00Z");
    await h.p.tick();
    expect(h.p.view().history[0]!.notice).toBe("held");
  });

  it("Always tell me right away about a kind the Sunday comparison doesn't follow: a background check newly found missing brings a notice", async () => {
    /** Planning Center People's background check for the Nursery volunteer, expiring on `expires`. */
    const onFile = (expires: string) => (c: SundayCapture) => {
      c.reads.push({ collection: BACKGROUND_CHECKS, people_person_id: PEOPLE.nurseryConfirmed, offset: 0, checked_at: c.completed_at, outcome: "ok", body: {
        data: [{ type: "BackgroundCheck", id: "901", attributes: { status: "complete_clear", current: true, expires_on: expires }, relationships: { person: { data: { type: "Person", id: PEOPLE.nurseryConfirmed } } } }],
        meta: { count: 1, total_count: 1 } } });
    };
    for (const told of [false, true]) {
      const h = harness("2026-11-20T15:00:00Z");
      h.context.rules = { ...rules, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }],
        feedback: told ? [{ type: "urgency", id: "r", kind: "background-check", at: "2026-11-20T14:00:00Z", level: "right-away" }] : [] };
      h.changeTo(onFile("2027-06-01"));
      await h.launch();
      // An hour later the check on file has expired. Nothing about who serves changed.
      h.changeTo(onFile("2026-11-01"));
      h.set("2026-11-20T16:00:00Z");
      await h.p.tick();
      expect(h.notify).toHaveBeenCalledTimes(told ? 1 : 0);
      const entry = h.p.view().history[0]!;
      if (!told) { expect(entry.kind).toBe("first-check"); continue; }
      expect(entry).toMatchObject({ kind: "changes", notice: "sent" });
      expect(entry.changes!.map(c => describeChange(c, () => undefined))).toEqual([
        "New since the last check: missing or expiring background checks. Your Church rules say to tell you right away."]);
      // The same finding an hour later is not new: no second notice.
      h.set("2026-11-20T17:00:00Z");
      await h.p.tick();
      expect(h.notify).toHaveBeenCalledTimes(1);
      for (const name of names) expect(h.store.dump()).not.toContain(name);
    }
  });

  it("moves saved quiet hours still on the earlier default to 9:00 PM to 7:00 AM, once, and never changes a person's own", () => {
    const earlier = memoryStore();
    earlier.set("ozzie.proactive.prefs.v1", JSON.stringify({ intervalMinutes: 30, runOnLaunch: true, quietStart: "21:30", quietEnd: "06:30", urgentDuringQuiet: false, urgentWithinHours: 48 }));
    const h = harness("2026-11-20T15:00:00Z", earlier);
    expect(h.p.view().prefs).toMatchObject({ intervalMinutes: 30, quietStart: "21:00", quietEnd: "07:00" });
    // Then a person picks 9:30 PM to 6:30 AM on purpose: it stays after a restart.
    h.p.setPrefs({ ...h.p.view().prefs, quietStart: "21:30", quietEnd: "06:30" });
    expect(harness("2026-11-20T15:00:00Z", earlier).p.view().prefs).toMatchObject({ quietStart: "21:30", quietEnd: "06:30" });
    const own = memoryStore();
    own.set("ozzie.proactive.prefs.v1", JSON.stringify({ intervalMinutes: 60, runOnLaunch: true, quietStart: "22:00", quietEnd: "06:30", urgentDuringQuiet: false, urgentWithinHours: 48 }));
    expect(harness("2026-11-20T15:00:00Z", own).p.view().prefs).toMatchObject({ quietStart: "22:00", quietEnd: "06:30" });
    // Nothing saved yet: the settled default.
    expect(harness("2026-11-20T15:00:00Z").p.view().prefs).toMatchObject({ quietStart: "21:00", quietEnd: "07:00" });
  });

  it("reports a failed check once, retries with backoff, and never sends a notice for it", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    h.failWith({ sunday_check: "provider" });
    await h.launch();
    const view = h.p.view();
    expect(view.schedule.last_run).toMatchObject({ outcome: "failed", problem: "Planning Center couldn't be checked just now. You can show the last saved check instead." });
    expect(view.schedule.next_run_at).toBe("2026-11-20T15:05:00.000Z");
    h.set("2026-11-20T15:05:00Z");
    await h.p.tick();
    expect(h.p.view().schedule).toMatchObject({ failures: 2, next_run_at: "2026-11-20T15:15:00.000Z" });
    expect(h.p.view().history.map(e => e.kind)).toEqual(["failed"]);
    expect(h.notify).not.toHaveBeenCalled();
    expect(JSON.stringify(h.p.view())).not.toContain("provider");
  });

  it("Check now while a scheduled check is running waits for it instead of starting a second one", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    const release = h.holdChecks();
    h.p.start(h.hooks);
    const ticking = h.p.tick();
    await Promise.resolve();
    const manual = h.p.checkNow();
    expect(h.p.view().running).toBe(true);
    release();
    const [capture] = await Promise.all([manual, ticking]);
    expect(capture.kind).toBe("live");
    expect(h.check).toHaveBeenCalledTimes(1);
  });

  it("a manual check records what changed but never sends a notice", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-20T15:10:00Z");
    await h.p.checkNow();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.p.view().history[0]).toMatchObject({ kind: "changes", trigger: "manual", notice: "in-app" });
    expect(h.p.view().schedule.next_run_at).toBe("2026-11-20T16:10:00.000Z");
  });

  it("reports a check missed while Ozzie was closed on the next launch, then catches up", async () => {
    const store = memoryStore();
    const first = harness("2026-11-20T15:00:00Z", store);
    await first.launch();
    first.p.stop();
    const second = harness("2026-11-21T01:00:00Z", store);
    await second.launch();
    expect(second.p.view().history.map(e => e.kind)).toEqual(["missed", "first-check"]);
    expect(second.p.view().history[0]).toMatchObject({ kind: "missed", scheduled_for: "2026-11-20T16:00:00.000Z" });
    expect(second.p.view().schedule.last_run).toMatchObject({ trigger: "catch-up", outcome: "ok" });
    expect(second.check).toHaveBeenCalledTimes(1);
  });

  it("waits for a saved connection and a chosen Sunday instead of failing", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    h.context.status = null;
    await h.launch();
    expect(h.check).not.toHaveBeenCalled();
    expect(h.p.view().schedule).toMatchObject({ failures: 0, waiting_since: "2026-11-20T15:00:00Z" });
    expect(h.p.view().history).toEqual([]);
    h.context.status = status("stored-unchecked");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(1);
  });

  it("pausing stops automatic checks; Check now still works", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    await h.launch();
    h.p.pause();
    h.set("2026-11-20T18:00:00Z");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(1);
    await h.p.checkNow();
    expect(h.check).toHaveBeenCalledTimes(2);
    h.p.resume();
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(3);
  });

  it("a pause survives restarting Ozzie: no launch check, no missed check", async () => {
    const store = memoryStore();
    const first = harness("2026-11-20T15:00:00Z", store);
    await first.launch();
    first.p.pause();
    first.p.stop();
    const second = harness("2026-11-20T20:00:00Z", store);
    await second.launch();
    expect(second.check).not.toHaveBeenCalled();
    expect(second.p.view().schedule).toMatchObject({ paused: true, next_run_at: null });
    expect(second.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
  });

  it("starting twice (as React does in development) runs the launch work once", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    h.p.start(h.hooks);
    h.p.stop();
    await h.launch();
    expect(h.check).toHaveBeenCalledTimes(1);
    expect(h.p.view().schedule.last_run?.outcome).toBe("ok");
  });

  it("counts new attention until the page is seen", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.p.view().unseen).toBe(1);
    h.p.markSeen();
    expect(h.p.view().unseen).toBe(0);
  });
});

// Ozzie on iPhone and Android (issue 76; core schedule.ts phoneLaunchSchedule, phoneTickSchedule): the phone checks when
// Ozzie is opened and when it comes back to the screen (always_on.rs wakes the page then), never repeats a check younger
// than the interval, and has no missed checks: being closed is what a phone does.
describe("on a phone, the Sunday check runs when Ozzie is opened or comes back", () => {
  beforeEach(() => invoke.mockReset());
  const onPhone = () => true;

  it("opened again before the interval runs out, it doesn't check again; opened after, it checks as Ozzie opening", async () => {
    const store = memoryStore();
    const first = harness("2026-11-20T15:00:00Z", store, nov22Capture, onPhone);
    await first.launch();
    expect(first.check).toHaveBeenCalledTimes(1);
    first.p.stop();
    // The phone ended Ozzie and it was opened again 20 minutes later: nothing read.
    const quick = harness("2026-11-20T15:20:00Z", store, nov22Capture, onPhone);
    await quick.launch();
    expect(quick.check).not.toHaveBeenCalled();
    expect(quick.p.view().schedule.next_run_at).toBe("2026-11-20T16:00:00.000Z");
    quick.p.stop();
    // Opened ten hours later: one check, as Ozzie opening, and nothing called missed.
    const later = harness("2026-11-21T01:00:00Z", store, nov22Capture, onPhone);
    await later.launch();
    expect(later.check).toHaveBeenCalledTimes(1);
    expect((later.check.mock.calls[0] as unknown[])[2]).toBe("launch");
    expect(later.p.view().schedule.last_run).toMatchObject({ trigger: "launch", outcome: "ok" });
    expect(later.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
    expect(later.p.view().unseen).toBe(0);
  });

  it("a new interval chosen on a phone makes nothing due early: the next check moves to the last one plus the new interval (final review, F)", async () => {
    const h = harness("2026-11-20T15:00:00Z", memoryStore(), nov22Capture, onPhone);
    await h.launch();
    expect(h.check).toHaveBeenCalledTimes(1);
    // Twenty minutes on, every 30 minutes chosen: due at 15:30, not now.
    h.set("2026-11-20T15:20:00Z");
    h.p.setPrefs({ ...h.p.view().prefs, intervalMinutes: 30 });
    expect(h.p.view().schedule.next_run_at).toBe("2026-11-20T15:30:00.000Z");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(1);
    h.set("2026-11-20T15:31:00Z");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(2);
    // Then every 2 hours: nothing at the old hour, the next at 17:31.
    h.p.setPrefs({ ...h.p.view().prefs, intervalMinutes: 120 });
    expect(h.p.view().schedule.next_run_at).toBe("2026-11-20T17:31:00.000Z");
    h.set("2026-11-20T16:35:00Z");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(2);
    expect(h.p.view().history.map(e => e.kind)).not.toContain("missed");
  });

  it("brought back to the screen, it checks once the interval has run out and not on a quick return", async () => {
    const h = harness("2026-11-20T15:00:00Z", memoryStore(), nov22Capture, onPhone);
    await h.launch();
    // Back after five minutes (the page's wake on return is a tick).
    h.set("2026-11-20T15:05:00Z");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(1);
    // Back after three hours in the background: one check, as Ozzie opening, nothing missed.
    h.set("2026-11-20T18:00:00Z");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(2);
    expect((h.check.mock.calls[1] as unknown[])[2]).toBe("launch");
    expect(h.p.view().history.map(e => e.kind)).not.toContain("missed");
    // And a quick return after that one: nothing.
    h.set("2026-11-20T18:02:00Z");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(2);
  });

  it("a notice the phone didn't show (native's notification-unavailable: its notices or their channel off) is kept as not shown (review 1c)", async () => {
    const store = memoryStore();
    const first = harness("2026-11-20T15:00:00Z", store, nov22Capture, onPhone);
    await first.launch();
    first.p.stop();
    // Opened again after the interval, with something worse to tell: the phone's notice isn't shown.
    const later = harness("2026-11-20T16:30:00Z", store, nov22Capture, onPhone);
    later.changeTo(decline);
    later.notify.mockRejectedValueOnce("notification-unavailable");
    await later.launch();
    expect(later.notify).toHaveBeenCalledTimes(1);
    expect(later.p.view().history[0]).toMatchObject({ kind: "changes", trigger: "launch", notice: "unavailable" });
  });

  it("asks whether it is on a phone when it starts, not when it is made (the page marks a phone after the controller exists)", async () => {
    let phone = false;
    const store = memoryStore();
    const first = harness("2026-11-20T15:00:00Z", store, nov22Capture, () => phone);
    await first.launch();
    first.p.stop();
    const again = harness("2026-11-20T15:20:00Z", store, nov22Capture, () => phone);
    phone = true;
    await again.launch();
    expect(again.check).not.toHaveBeenCalled();
  });

  it("on the Mac (no phone, or a phone check that says no) a reopening checks at once and a long gap is a missed check, as before", async () => {
    for (const phone of [undefined, () => false]) {
      const store = memoryStore();
      const first = harness("2026-11-20T15:00:00Z", store, nov22Capture, phone);
      await first.launch();
      first.p.stop();
      const quick = harness("2026-11-20T15:20:00Z", store, nov22Capture, phone);
      await quick.launch();
      expect(quick.check).toHaveBeenCalledTimes(1);
      quick.p.stop();
      const later = harness("2026-11-21T01:00:00Z", store, nov22Capture, phone);
      await later.launch();
      expect(later.p.view().history.map(e => e.kind)).toContain("missed");
    }
  });
});

describe("changes handed to Keep Sunday covered", () => {
  beforeEach(() => invoke.mockReset());
  /** A hand-off the test settles: `true` when Keep Sunday covered decided the notice itself. */
  function handOff() {
    let settle: (decided: boolean) => void = () => {};
    const onChanges = vi.fn(() => new Promise<boolean>(resolve => { settle = resolve; }));
    return { onChanges, settle: (decided: boolean) => settle(decided) };
  }
  const changed = async (h: ReturnType<typeof harness>, at: string) => { h.changeTo(decline); h.set(at); await h.p.tick(); };
  const entry = (h: ReturnType<typeof harness>) => h.p.view().history.find(e => e.kind === "changes")!;

  it("says which Sunday and whether it has a notice, then sends none when Keep Sunday covered decided one", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    const hand = handOff();
    h.hooks.onChanges = hand.onChanges;
    await h.launch();
    await changed(h, "2026-11-20T16:00:00Z");
    expect(hand.onChanges).toHaveBeenCalledWith(expect.any(Array), { plan_id: settings.planId, notice: true });
    expect(entry(h).notice).toBe("handed");
    hand.settle(true);
    await vi.waitFor(() => expect(entry(h).notice).toBe("responsibility"));
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("sends its own notice after all when Keep Sunday covered didn't decide one", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    const hand = handOff();
    h.hooks.onChanges = hand.onChanges;
    await h.launch();
    await changed(h, "2026-11-20T16:00:00Z");
    hand.settle(false);
    await vi.waitFor(() => expect(entry(h).notice).toBe("sent"));
    expect(h.notify).toHaveBeenCalledTimes(1);
  });

  it("the fallback respects quiet hours: held, then sent once when they end", async () => {
    const h = harness("2026-11-21T02:30:00Z");
    const hand = handOff();
    h.hooks.onChanges = hand.onChanges;
    await h.launch();
    await changed(h, "2026-11-21T04:00:00Z");
    hand.settle(false);
    await vi.waitFor(() => expect(entry(h).notice).toBe("held"));
    expect(h.notify).not.toHaveBeenCalled();
    h.set("2026-11-21T13:01:00Z");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(entry(h).notice).toBe("sent-later");
  });

  it("paused while it waited: no notice, as a held one is dropped", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    const hand = handOff();
    h.hooks.onChanges = hand.onChanges;
    await h.launch();
    await changed(h, "2026-11-20T16:00:00Z");
    h.p.pause();
    hand.settle(false);
    await vi.waitFor(() => expect(entry(h).notice).toBe("none"));
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("seen in Ozzie while it waited: that counts as being told", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    const hand = handOff();
    h.hooks.onChanges = hand.onChanges;
    await h.launch();
    await changed(h, "2026-11-20T16:00:00Z");
    h.set("2026-11-20T16:01:00Z");
    h.p.markSeen();
    hand.settle(false);
    await vi.waitFor(() => expect(entry(h).notice).toBe("in-app"));
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("Ozzie closed before Keep Sunday covered decided: the notice waits like a held one and goes out once", async () => {
    const store = memoryStore();
    const first = harness("2026-11-20T15:00:00Z", store);
    first.hooks.onChanges = handOff().onChanges;
    await first.launch();
    await changed(first, "2026-11-20T16:00:00Z");
    expect(entry(first).notice).toBe("handed");
    first.p.stop();
    const second = harness("2026-11-20T16:10:00Z", store);
    second.changeTo(decline);
    await second.launch();
    expect(second.notify).toHaveBeenCalledTimes(1);
    expect(entry(second).notice).toBe("sent-later");
  });

  it("nothing handed over (no promise back): the notice goes out straight away, as before", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    h.hooks.onChanges = vi.fn(() => undefined);
    await h.launch();
    await changed(h, "2026-11-20T16:00:00Z");
    expect(entry(h).notice).toBe("sent");
    expect(h.notify).toHaveBeenCalledTimes(1);
  });
});

describe("the notice names the watched service's real day (onboarding spec §5.2, native contract N8)", () => {
  it("a Wednesday plan's notice asks for the Wednesday line, never Sunday's", async () => {
    const h = harness("2026-11-20T15:00:00Z", memoryStore(), wednesdayCapture);
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith({ day: "wednesday" });
  });

  it("App's day, when it gives one, is the one used", async () => {
    const h = harness("2026-11-20T15:00:00Z", memoryStore(), wednesdayCapture);
    h.context.noticeDay = "weekend";
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledWith({ day: "weekend" });
  });

  it("passes the day as a closed code beside localOnly, and nothing when neither applies", async () => {
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
    await notifySundayAttention({ day: "wednesday" });
    await notifySundayAttention({ localOnly: true, day: "service" });
    await notifySundayAttention({});
    expect(invoke.mock.calls).toEqual([["notify_sunday_attention", { day: "wednesday" }], ["notify_sunday_attention", { localOnly: true, day: "service" }], ["notify_sunday_attention"]]);
  });
});

describe("native boundaries", () => {
  beforeEach(() => invoke.mockReset());

  it("the notice is fixed in native code; the webview sends no text", async () => {
    invoke.mockResolvedValue(undefined);
    await notifySundayAttention();
    expect(invoke).toHaveBeenCalledWith("notify_sunday_attention");
    expect(invoke.mock.calls[0]).toHaveLength(1);
  });

  it("re-verifies a saved connection before reading, as the Sunday page always has", async () => {
    invoke.mockImplementation(async (command: string) => command === "check_saved_connection" ? status("connected") : captureAt("2026-11-20T15:00:00Z"));
    const seen: ConnectionStatus[] = [];
    await verifiedSundayCheck({ settings, status: status("stored-unchecked") }, s => seen.push(s));
    expect(invoke.mock.calls.map(c => c[0])).toEqual(["check_saved_connection", "check_sunday"]);
    expect(seen.map(s => s.state)).toEqual(["connected"]);

    invoke.mockReset();
    invoke.mockResolvedValue(status("expired"));
    await expect(verifiedSundayCheck({ settings, status: status("stored-unchecked") }, () => {})).rejects.toBe("not-connected");
    expect(invoke.mock.calls.map(c => c[0])).toEqual(["check_saved_connection"]);

    invoke.mockReset();
    invoke.mockResolvedValue(captureAt("2026-11-20T15:00:00Z"));
    await verifiedSundayCheck({ settings, status: status("connected") }, () => {});
    expect(invoke.mock.calls).toEqual([["check_sunday", { serviceTypeId: "1500", planId: "92902197" }]]);
  });

  it("runs only with a saved connection and a chosen Sunday, never during sign-in", () => {
    expect(proactiveReadiness(settings, status("connected"))).toBe("ready");
    expect(proactiveReadiness(settings, status("stored-unchecked"))).toBe("ready");
    for (const state of ["waiting", "checking", "disconnected", "cancelled", "expired", "failed"] as const) {
      expect(proactiveReadiness(settings, status(state))).toBe("not-connected");
    }
    expect(proactiveReadiness(settings, null)).toBe("not-connected");
    expect(proactiveReadiness({ ...settings, planId: "" }, status("connected"))).toBe("not-configured");
  });
  it("needs the connection to be for the organization in Settings, and works with Ozzie's own registration", () => {
    expect(proactiveReadiness({ ...settings, organization: "2002" }, status("connected"))).toBe("not-connected");
    expect(proactiveReadiness({ ...settings, clientId: "" }, status("connected"))).toBe("ready");
  });

  it("checks the saved sign-in once on launch, only when an organization is set and nothing has started", async () => {
    const calls: string[] = [];
    const refresh = async (c: string, o: string) => { calls.push(`${c}|${o}`); return status("connected"); };
    expect(await verifySavedOnLaunch({ ...settings, clientId: "" }, null, refresh)).toMatchObject({ state: "connected" });
    expect(calls).toEqual(["|1001"]);
    expect(await verifySavedOnLaunch({ ...settings, organization: "" }, null, refresh)).toBeNull();
    expect(await verifySavedOnLaunch(settings, status("waiting"), refresh)).toBeNull();
    expect(calls).toHaveLength(1);
    expect(await verifySavedOnLaunch(settings, null, async () => { throw "invalid-token"; })).toBeNull();
  });
});

describe("several services watched: one round reads each (owner decision 2026-11-19)", () => {
  const MAIN = "92902197", YOUTH = "93000001";
  /** The first service (the fictional Sunday) and a second service type whose plan is the fictional Wednesday. */
  function many(start: string) {
    let now = start, task = 0;
    const changes: Record<string, ((c: SundayCapture) => void) | undefined> = {};
    const fails = new Set<string>();
    /** Plans whose check gives up on the turn a check while Ozzie is closed holds (review 3, L1). */
    const waitedOut = new Set<string>();
    let hold: Promise<void> | null = null;
    const check = vi.fn(async (ctx: ProactiveContext, _onStatus: unknown, _trigger: unknown, _source: unknown, onTask?: (id: string) => void) => {
      const plan = ctx.settings.planId;
      onTask?.(`task-${++task}`);
      if (plan !== MAIN && hold) await hold;
      if (fails.has(plan)) throw "provider-failure";
      if (waitedOut.has(plan)) throw { "sunday-check": "busy-closed" };
      const base = plan === MAIN ? nov22Capture : () => ({ ...wednesdayCapture(), service_type_id: "2200", plan_id: plan });
      return captureAt(now, changes[plan], base);
    });
    const notify = vi.fn(async () => {});
    const found = vi.fn();
    const store = memoryStore();
    const deps: ProactiveDeps = { store, now: () => now, timeZone: () => ZONE, check, notify, found, problem: sundayProblem, timers: { setInterval: () => 0, clearInterval: () => {} } };
    const context: ProactiveContext = { settings, rules, status: status("connected"), also: [{ serviceTypeId: "2200", planId: YOUTH }] };
    const hooks: ProactiveHooks = { context: () => context, onStatus: () => {}, onCapture: vi.fn(), onAlsoCapture: vi.fn(), onAlsoFailure: vi.fn(), onChanges: vi.fn(), onAlsoDropped: vi.fn() };
    const p = createProactive(deps);
    return { p, check, notify, found, hooks, context, store, changes, fails, waitedOut, set: (iso: string) => { now = iso; }, launch: async () => { p.start(hooks); await p.tick(); },
      /** Holds the other services' reads until the returned function is called. */
      holdOthers: () => { let release!: () => void; hold = new Promise(r => { release = r; }); return () => { hold = null; release(); }; } };
  }
  const plansRead = (h: ReturnType<typeof many>) => h.check.mock.calls.map(c => (c[0] as ProactiveContext).settings.planId);

  it("reads the first service, then the other, each compared with its own last check, and hands each to its own place", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    expect(plansRead(h)).toEqual([MAIN, YOUTH]);
    expect(h.p.view().history.map(e => [e.kind, e.plan_id])).toEqual([["first-check", YOUTH], ["first-check", MAIN]]);
    expect(h.hooks.onCapture).toHaveBeenCalledTimes(1);
    expect(h.hooks.onCapture).toHaveBeenLastCalledWith(expect.objectContaining({ plan_id: MAIN }), "launch");
    expect(h.hooks.onAlsoCapture).toHaveBeenCalledWith(expect.objectContaining({ plan_id: YOUTH }), "launch");
    expect(Object.keys(h.p.view().latest).sort()).toEqual([`1001:${MAIN}`, `1001:${YOUTH}`]);
    // Check now reads both too, and its answer is the first service's check once both are read.
    const c = await h.p.checkNow();
    expect(c.plan_id).toBe(MAIN);
    expect(plansRead(h)).toEqual([MAIN, YOUTH, MAIN, YOUTH]);
  });

  it("finds nothing new in each service on its own, though the other is read between them", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    // Round two: both quiet (before, only the service read last could ever be "nothing new").
    expect(h.found.mock.calls.slice(-2)).toEqual([["task-3", "nothing-new"], ["task-4", "nothing-new"]]);
  });

  it("one round sends one notice, named for the first service's day; Keep services covered is handed only the first service's changes", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.changes[MAIN] = decline; h.changes[YOUTH] = decline;
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith({ day: "sunday" });
    expect(h.p.view().history.slice(0, 2).map(e => [e.plan_id, e.notice])).toEqual([[YOUTH, "sent"], [MAIN, "sent"]]);
    expect(h.hooks.onChanges).toHaveBeenCalledTimes(1);
    expect((h.hooks.onChanges as ReturnType<typeof vi.fn>).mock.calls[0]![1]).toMatchObject({ plan_id: MAIN });
  });

  it("a change only in the other service brings its notice with that service's own day, never handed to a job", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.changes[YOUTH] = decline;
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith({ day: "wednesday" });
    expect(h.hooks.onChanges).not.toHaveBeenCalled();
    for (const name of names) expect(h.store.dump()).not.toContain(name);
  });

  it("a failed check of the other service is its own: the round finishes, the schedule isn't charged, the history says it once", async () => {
    const h = many("2026-11-20T15:00:00Z");
    h.fails.add(YOUTH);
    await h.launch();
    expect(h.p.view().schedule.last_run).toMatchObject({ outcome: "ok" });
    expect(h.p.view().schedule.failures).toBe(0);
    expect(h.hooks.onAlsoFailure).toHaveBeenCalledWith(YOUTH, "provider-failure", "launch");
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.p.view().history.filter(e => e.kind === "failed").map(e => e.plan_id)).toEqual([YOUTH]);
  });

  it("the other service's check giving up on a closed run's turn is no failure of its own (review 3, L1)", async () => {
    const h = many("2026-11-20T15:00:00Z");
    h.waitedOut.add(YOUTH);
    await h.launch();
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(h.p.view().history.filter(e => e.kind === "failed")).toEqual([]);
    expect(h.hooks.onAlsoFailure).not.toHaveBeenCalled();
    expect(h.p.view().schedule).toMatchObject({ failures: 0, last_run: { outcome: "ok" } });
  });

  it("a service no longer watched isn't read, and what was kept of it is forgotten", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.context.also = [];
    h.p.forgetPlans([YOUTH]);
    expect(Object.keys(h.p.view().latest)).toEqual([`1001:${MAIN}`]);
    expect(h.p.view().history.map(e => e.plan_id)).toEqual([MAIN]);
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(plansRead(h)).toEqual([MAIN, YOUTH, MAIN]);
  });

  it("Pause and Resume while the other service is read never starts a second round on top of it (review M1)", async () => {
    const h = many("2026-11-20T15:00:00Z");
    const release = h.holdOthers();
    h.p.start(h.hooks);
    const launch = h.p.tick();
    await vi.waitFor(() => expect(plansRead(h)).toEqual([MAIN, YOUTH]));
    // Resume ticks at once; a tick waits for the round under way, so it isn't awaited here.
    h.p.pause(); h.p.resume();
    void h.p.tick();
    await new Promise(r => setTimeout(r, 20));
    expect(plansRead(h)).toEqual([MAIN, YOUTH]);
    release();
    await launch;
    await new Promise(r => setTimeout(r, 20));
    expect(plansRead(h)).toEqual([MAIN, YOUTH]);
    expect(h.p.view().history.filter(e => e.kind === "failed")).toEqual([]);
    expect(h.p.view().schedule.last_run).toMatchObject({ outcome: "ok" });
  });

  it("a service no longer watched when its read ends keeps nothing, and App is told to delete the copy just saved (review M2)", async () => {
    const h = many("2026-11-20T15:00:00Z");
    const release = h.holdOthers();
    h.p.start(h.hooks);
    const launch = h.p.tick();
    await vi.waitFor(() => expect(plansRead(h)).toEqual([MAIN, YOUTH]));
    h.context.also = [];
    release();
    await launch;
    expect(h.hooks.onAlsoDropped).toHaveBeenCalledWith(expect.objectContaining({ plan_id: YOUTH }));
    expect(h.hooks.onAlsoCapture).not.toHaveBeenCalled();
    expect(Object.keys(h.p.view().latest)).toEqual([`1001:${MAIN}`]);
  });

  it("with no other service, a round is the one check it always was", async () => {
    const h = many("2026-11-20T15:00:00Z");
    delete h.context.also;
    await h.launch();
    expect(plansRead(h)).toEqual([MAIN]);
    expect(h.hooks.onAlsoCapture).not.toHaveBeenCalled();
  });
});


// 0.7.0: another service's own rooms and group meetings are compared and told as its part of the Services page shows
// them; the church's follow-ups and a shared day's rooms stay with one service, so nothing is told twice. Which service
// holds a day's rooms is the page's own choice (services-merge.ts roomsHolders over every service's latest check), given
// to the round as App gives it (ProactiveContext `holdsRooms`).
describe("several services: each one's own rooms are compared and told, a shared day's once (0.7.0)", () => {
  const MAIN = "92902197", B = "93000001", C = "93000002";
  const room = (c: SundayCapture) => c.reads.find(r => r.collection === "calendar_resource_bookings")!;
  // A room that isn't shared (so an overlap needs a decision), and room overlaps told right away.
  const told: SundayRules = { ...rules, rooms: [{ room_id: FICTIONAL_ROOM, exclusive: true, setup_minutes: 30 }],
    feedback: [urgencyEntry({ kind: "room-overlap", tone: "decision" }, "right-away", "2026-11-19T12:00:00Z")] };
  type Plan = "booked" | "empty" | "fail" | "rooms-fail" | "new-clash";
  /**
   * The first service on Sunday and others (`plans`: plan id → its day); each round's state per plan by `state`. `legacy`:
   * rounds compared as 0.6.1 did (another service's check without its rooms and group meetings), for the upgrade.
   */
  function round(plans: Record<string, "sunday" | "wednesday">, state: (plan: string, n: number) => Plan = () => "booked") {
    let now = "2026-11-20T15:00:00Z", n = 0, legacy = false;
    const latest: Record<string, SundayCapture> = {};
    const others = Object.keys(plans).filter(p => p !== MAIN);
    let task = 0;
    const check = vi.fn(async (ctx: ProactiveContext, _onStatus: unknown, _trigger: unknown, _source: unknown, onTask?: (id: string) => void) => {
      onTask?.(`task-${++task}`);
      const plan = ctx.settings.planId, st = state(plan, n);
      if (st === "fail") throw "provider-failure";
      const base = () => {
        const c = plans[plan] === "sunday" ? withFictionalOperations(nov22Capture()) : wednesdayWithOperations();
        return plan === MAIN ? c : { ...c, service_type_id: `2${plan.slice(-3)}`, plan_id: plan };
      };
      return captureAt(now, c => {
        if (st === "empty") (room(c).body as { data: unknown[] }).data = [];
        if (st === "rooms-fail") { room(c).outcome = "timeout"; delete room(c).body; }
        // Two more of the day's bookings now overlap (16:00-16:30 moved to 13:30-14:15 on the church's clock).
        if (st === "new-clash") ((room(c).body as { data: { id: string; attributes: Record<string, unknown> }[] }).data.find(b => b.id === "41000004")!).attributes.starts_at
          = plans[plan] === "sunday" ? "2026-11-22T18:30:00Z" : "2026-11-25T18:30:00Z";
        // Planning Center's own words for the day differ by service; the church-local date is the same (review L6).
        if (plan === C) (c.reads.find(r => r.collection === "plan")!.body!.data as { attributes: Record<string, unknown> }).attributes.dates = "Wed Nov 25";
      }, base);
    });
    const parts: Record<string, unknown[]> = {};
    const digest = vi.fn((c: SundayCapture, ctx: ProactiveContext, at: string, part?: Parameters<typeof sundayDigest>[3]) => {
      (parts[c.plan_id] ??= []).push(part);
      // 0.6.1 compared another service's check with no rooms or group meetings at all.
      return legacy && part ? (r => r && { ...r, ops: null })(sundayDigest(c, ctx, at)) : sundayDigest(c, ctx, at, part);
    });
    const notify = vi.fn(async () => {});
    const found = vi.fn();
    const store = memoryStore();
    const deps: ProactiveDeps = { store, now: () => now, timeZone: () => ZONE, check, notify, digest, found, problem: sundayProblem, timers: { setInterval: () => 0, clearInterval: () => {} } };
    // As App asks it: every service's latest check, in watch order, the one just read in its place, at the round's clock.
    const holdsRooms = (c: SundayCapture, at: string) => {
      const checks = [MAIN, ...others].map(p => p === c.plan_id ? c : latest[p] ?? null);
      const i = checks.indexOf(c);
      return roomsHolders(checks, told, at)[i] === i;
    };
    const context: ProactiveContext = { settings, rules: told, status: status("connected"), also: others.map(p => ({ serviceTypeId: `2${p.slice(-3)}`, planId: p })), holdsRooms };
    const keep = (c: SundayCapture) => { latest[c.plan_id] = c; };
    const hooks: ProactiveHooks = { context: () => context, onStatus: () => {}, onCapture: keep, onAlsoCapture: keep, onAlsoFailure: () => {}, onChanges: vi.fn() };
    let p = createProactive(deps);
    const history = (plan: string) => p.view().history.filter(e => e.plan_id === plan && e.kind === "changes");
    return { get p() { return p; }, store, notify, found, parts, history, legacy: (on: boolean) => { legacy = on; },
      next: async () => { n++; now = new Date(Date.parse(now) + 3_600_000).toISOString(); await p.tick(); },
      launch: async () => { p.start(hooks); await p.tick(); },
      /** Ozzie quit and opened again: a new controller over what this Mac kept. */
      restart: () => { p.stop(); p = createProactive(deps); p.start(hooks); } };
  }

  it("a new room clash on the other service's own day is told, with its own day, once", async () => {
    const h = round({ [MAIN]: "sunday", [B]: "wednesday" }, (plan, n) => plan === B && n === 0 ? "empty" : "booked");
    await h.launch();
    expect(h.notify).not.toHaveBeenCalled();
    await h.next();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith({ day: "wednesday" });
    // Its own rooms and group meetings, never the church's follow-ups.
    expect(h.parts[B]).toEqual([{ followUps: false }, { followUps: false }]);
    expect(h.history(B)[0]!.changes!.map(c => c.kind === "finding-new" ? c.finding?.kind : c.kind)).toEqual(["room-overlap"]);
  });

  it("on the first service's own day, the shared clash is the first service's alone: told once, for it", async () => {
    const h = round({ [MAIN]: "sunday", [B]: "sunday" }, (_plan, n) => n === 0 ? "empty" : "booked");
    await h.launch();
    await h.next();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith({ day: "sunday" });
    expect(h.parts[B]).toEqual([{ followUps: false, rooms: false }, { followUps: false, rooms: false }]);
    expect(h.history(B)).toEqual([]);
    expect(h.history(MAIN)[0]!.changes!.map(c => c.kind === "finding-new" ? c.finding?.kind : c.kind)).toContain("room-overlap");
  });

  it("review M1: two others on one Wednesday, the first of them failing every other round: the unchanged clash is never told again", async () => {
    // Round 0: everything read, the clash already there (a baseline). B's whole check fails in rounds 1 and 3.
    const h = round({ [MAIN]: "sunday", [B]: "wednesday", [C]: "wednesday" }, (plan, n) => plan === B && n % 2 === 1 ? "fail" : "booked");
    await h.launch();
    for (let i = 0; i < 4; i++) await h.next();
    expect(h.notify).not.toHaveBeenCalled();
    // Wednesday's rooms go to C while B's last check is out of date, and back to B when it reads again: the clash is the
    // same throughout, so nothing is told or listed as changed for either.
    expect(h.parts[C]!.map(x => (x as { rooms?: boolean }).rooms !== false)).toEqual([false, true, false, true, false]);
    expect(h.history(C)).toEqual([]);
    expect(h.history(B)).toEqual([]);
  });

  it("review M1 (second pass): a service whose check keeps failing never hides its day: a new clash there is told while it fails", async () => {
    const h = round({ [MAIN]: "sunday", [B]: "wednesday", [C]: "wednesday" }, (plan, n) => plan === B && n > 0 ? "fail" : plan === C && n >= 3 ? "new-clash" : "booked");
    await h.launch();
    await h.next(); await h.next();
    expect(h.notify).not.toHaveBeenCalled();
    // From round 1, C's current full read shows Wednesday's rooms; in round 3 two more of its bookings overlap: told, once.
    await h.next();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith({ day: "wednesday" });
    await h.next();
    expect(h.notify).toHaveBeenCalledTimes(1);
  });

  it("review L2: what a day showed is kept across a restart, so the day moving after one isn't told", async () => {
    const h = round({ [MAIN]: "sunday", [B]: "wednesday", [C]: "wednesday" }, (plan, n) => plan === B && n === 2 ? "rooms-fail" : "booked");
    await h.launch();
    await h.next();
    h.restart();
    // After the restart, B's check comes back without its rooms before C's is read: C's full read shows the same clash.
    await h.next();
    expect(h.parts[C]!.at(-1)).toEqual({ followUps: false });
    expect(h.notify).not.toHaveBeenCalled();
    // What is kept: room-overlap keys by church and date, ids only.
    const kept = JSON.parse(h.store.get("ozzie.proactive.sundays.v1")!) as { days?: Record<string, string[]> };
    expect(Object.keys(kept.days!).sort()).toEqual(["1001\u00002026-11-22", "1001\u00002026-11-25"]);
    for (const keys of Object.values(kept.days!)) for (const k of keys) expect(k).toMatch(/^\["room","room\d+","booking\d+","booking\d+"\]$/u);
  });

  it("review L3: the earlier service's own room read fails: the later one's full read shows the day, and the clash isn't told again", async () => {
    const h = round({ [MAIN]: "sunday", [B]: "wednesday", [C]: "wednesday" }, (plan, n) => plan === B && n === 1 ? "rooms-fail" : "booked");
    await h.launch();
    await h.next();
    // Round 1: B's check came back without its rooms, so C's full read holds Wednesday's; the clash was known from B.
    expect(h.parts[C]!.at(-1)).toEqual({ followUps: false });
    expect(h.parts[B]!.at(-1)).toEqual({ followUps: false, rooms: false });
    await h.next();
    expect(h.parts[B]!.at(-1)).toEqual({ followUps: false });
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("review L5: the first round after the upgrade adds the other service's rooms and group meetings quietly; a later new one is told", async () => {
    const h = round({ [MAIN]: "sunday", [B]: "wednesday" }, (plan, n) => plan === B && n < 3 ? "empty" : "booked");
    h.legacy(true);
    await h.launch();
    await h.next();
    h.legacy(false);
    // The first round compared with its rooms and group meetings: B's group meeting was there all along.
    await h.next();
    expect(h.found).toHaveBeenLastCalledWith(expect.any(String), "nothing-new");
    expect(h.history(B)).toEqual([]);
    expect(h.notify).not.toHaveBeenCalled();
    // Then a room clash that wasn't there: told.
    await h.next();
    expect(h.notify).toHaveBeenCalledTimes(1);
  });
});

// On a phone, watch.json's value can win over the page's (at start, or when a write meets a newer one: device-storage.ts).
// What the controller keeps in memory is then read again, or its next save would put the older value back.
describe("reading again what the store keeps (a phone, when watch.json's value wins)", () => {
  const KEPT = {
    schedule: "ozzie.proactive.schedule.v1", history: "ozzie.proactive.history.v1", memory: "ozzie.proactive.sundays.v1", prefs: "ozzie.proactive.prefs.v1",
    seen: "ozzie.proactive.seen.v1", everything: "ozzie.proactive.everything.v1",
  };

  it("takes the store's schedule, history, memory, preferences and seen time, tells subscribers, and never puts the old ones back", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    h.changeTo(decline);
    await h.launch();
    h.set("2026-11-20T15:10:00Z");
    h.p.markSeen();
    expect(h.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
    const listener = vi.fn();
    h.p.subscribe(listener);
    // What another writer left in the store: paused, a failure in What changed, no earlier checks remembered, every
    // two hours with the person's own quiet hours, and seen before that failure.
    const schedule = JSON.stringify({ ...h.p.view().schedule, paused: true });
    const history = JSON.stringify({ version: 1, entries: [{ at: "2026-11-20T15:30:00Z", kind: "failed", trigger: "scheduled", problem: "The check couldn't finish just now." }] });
    const memory = JSON.stringify({ version: 1, sundays: {} });
    const prefs = JSON.stringify({ intervalMinutes: 120, runOnLaunch: true, quietStart: "22:00", quietEnd: "06:00", urgentDuringQuiet: true, urgentWithinHours: 48, settled: 1 });
    const left: [string, string][] = [[KEPT.schedule, schedule], [KEPT.history, history], [KEPT.memory, memory], [KEPT.prefs, prefs], [KEPT.seen, JSON.stringify("2026-11-20T15:00:00Z")]];
    for (const [key, value] of left) h.store.set(key, value);
    h.p.reload();
    expect(listener).toHaveBeenCalledTimes(1);
    const view = h.p.view();
    expect(view.schedule.paused).toBe(true);
    expect(view.history.map(e => e.kind)).toEqual(["failed"]);
    expect(view.prefs).toMatchObject({ intervalMinutes: 120, quietStart: "22:00", quietEnd: "06:00", urgentDuringQuiet: true, urgentWithinHours: 48 });
    expect(view.latest).toEqual({});
    expect(view.unseen).toBe(1);
    // Reading again writes nothing back, and the next save keeps what was read.
    expect([h.store.get(KEPT.schedule), h.store.get(KEPT.history), h.store.get(KEPT.memory)]).toEqual([schedule, history, memory]);
    h.p.markSeen();
    expect(h.store.get(KEPT.history)).toBe(history);
    expect(h.store.get(KEPT.schedule)).toBe(schedule);
    // The memory read again is what the next check is compared with: none, so it is a first check again, not a change.
    h.p.resume();
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(2);
    expect(h.p.view().history.map(e => e.kind)).toEqual(["first-check", "failed"]);
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("says which keys it keeps in memory: Planning Center's own, and a church system's with the shared preferences", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    for (const key of Object.values(KEPT)) expect(h.p.keeps(key), key).toBe(true);
    for (const key of ["ozzie.settings.v1", "ozzie.ledger.checks.v1", "ozzie.proactive.system.schedule.v1"]) expect(h.p.keeps(key), key).toBe(false);
    const { createSystemProactive } = await import("../src/system-watch.js");
    const system = createSystemProactive({ store: memoryStore(), now: () => "2026-11-20T15:00:00Z", timeZone: () => ZONE, check: vi.fn(), notify: vi.fn(),
      timers: { setInterval: () => 0, clearInterval: () => {} } });
    expect(system.keeps("ozzie.proactive.system.schedule.v1")).toBe(true);
    expect(system.keeps(KEPT.prefs)).toBe(true);
    expect(system.keeps(KEPT.schedule)).toBe(false);
  });

  it("on a phone, a controller on this device's storage reads watch.json's values at start, through reloadWhenStored, as App wires it", async () => {
    vi.resetModules();
    const data = new Map<string, string>([[KEPT.schedule, JSON.stringify({ version: 1, paused: false, failures: 0, next_run_at: null, next_trigger: "launch", waiting_since: null, running: null, last_run: null, held: null })]]);
    vi.stubGlobal("localStorage", {
      get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); },
    });
    const paused = JSON.stringify({ version: 1, paused: true, failures: 0, next_run_at: null, next_trigger: "launch", waiting_since: null, running: null, last_run: null, held: null });
    invoke.mockImplementation(async (command: string) => command === "watch_read" ? { copied: true, entries: { [KEPT.schedule]: { value: paused, rev: 1 } } } : Promise.reject("unexpected"));
    try {
      const { markPhone } = await import("../src/phone.js");
      markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10)", maxTouchPoints: 5 });
      const fresh = await import("../src/proactive.js");
      const p = fresh.createProactive({ store: fresh.browserStore, now: () => "2026-11-20T15:00:00Z", timeZone: () => ZONE, check: vi.fn(), notify: vi.fn(),
        problem: sundayProblem, timers: { setInterval: () => 0, clearInterval: () => {} } });
      expect(p.view().schedule.paused).toBe(false);
      fresh.reloadWhenStored([p]);
      const { startDeviceStorage } = await import("../src/device-storage.js");
      await startDeviceStorage();
      expect(data.get(KEPT.schedule)).toBe(paused);
      expect(p.view().schedule.paused).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      invoke.mockReset();
    }
    // App wires both of its controllers at once, beside where it makes them.
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toMatch(/\nconst systemProactive = desktopSystemProactive\(\);\n(?:\/\/ .*\n)*reloadWhenStored\(\[proactive, systemProactive\]\);\n/u);
  });
});

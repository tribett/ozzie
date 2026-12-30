import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { createProactive, notifySundayAttention, proactiveReadiness, sundayDigest, verifiedSundayCheck, verifySavedOnLaunch, viewFor, SYSTEM_KEYS, type KeyValueStore, type ProactiveContext, type ProactiveDeps, type ProactiveHooks } from "../src/proactive.js";
import { PC_KEYS } from "../src/check-compare.js";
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
/** The plan given one more service time, on Monday evening. */
const andMonday = (c: SundayCapture) => {
  const times = rows(c, "plan_times"), one = times.find(t => t.attributes["time_type"] === "service")!;
  times.push({ ...one, id: "2999999", attributes: { ...one.attributes, starts_at: "2026-11-23T23:00:00Z", ends_at: "2026-11-24T00:30:00Z" } });
};

function harness(start: string, store = memoryStore(), base: () => SundayCapture = nov22Capture, phone?: () => boolean) {
  let now = start;
  let change: ((c: SundayCapture) => void) | undefined;
  let fail: unknown = null;
  let hold: Promise<void> | null = null;
  const check = vi.fn(async (ctx: ProactiveContext) => {
    if (hold) await hold;
    if (fail !== null) throw fail;
    const c = captureAt(now, change, base);
    // Another plan watched since: the check is of that one.
    return ctx.settings.planId === settings.planId ? c : { ...c, plan_id: ctx.settings.planId };
  });
  const notify = vi.fn(async () => {});
  const deps: ProactiveDeps = {
    store, now: () => now, timeZone: () => ZONE, check, notify, problem: sundayProblem,
    timers: { setInterval: () => 0, clearInterval: () => {} }, ...(phone ? { phone } : {}),
  };
  const context: ReturnType<ProactiveHooks["context"]> = { settings, rules, status: status("connected") as ConnectionStatus | null };
  // A new object each time, as App gives it, so each check keeps what it was asked with.
  const hooks: ProactiveHooks = { context: () => ({ ...context }), onStatus: () => {}, onCapture: vi.fn() };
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

  it("tells and lists nothing of a plan whose day has passed, the first service's or another's; the church's own follow-ups still come (issue 229)", async () => {
    const h = harness("2026-11-22T20:00:00Z");
    h.context.also = [{ serviceTypeId: "1700", planId: "94000001" }];
    h.hooks.onChanges = vi.fn(() => Promise.resolve(true));
    await h.launch();
    const changes = () => h.p.view().history.filter(e => e.kind === "changes");
    // Monday in the church's zone: someone let go of Sunday's plans in Planning Center.
    h.changeTo(decline);
    h.set("2026-11-23T15:00:00Z");
    await h.p.tick();
    expect(h.check.mock.calls.length).toBeGreaterThan(2);
    expect(changes()).toEqual([]);
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.hooks.onChanges).not.toHaveBeenCalled();
    // A new follow-up with no owner is the church's, asked to be told right away: no service's day decides it.
    const church = harness("2026-11-22T20:00:00Z", memoryStore(), () => withFictionalOperations(nov22Capture()));
    church.context.rules = { ...rules, feedback: [{ type: "urgency", id: "r", kind: "unowned-overdue", at: "2026-11-20T14:00:00Z", level: "right-away" }] };
    church.changeTo(c => { rows(c, "people_workflow_ready_cards").length = 0; });
    await church.launch();
    church.changeTo(decline);
    church.set("2026-11-23T15:00:00Z");
    await church.p.tick();
    expect(church.p.view().history[0]).toMatchObject({ kind: "changes" });
    expect(church.p.view().history[0]!.changes!.map(c => c.finding?.kind)).toEqual(["unowned-overdue"]);
    expect(church.notify).toHaveBeenCalledTimes(1);
  });

  it("a check that couldn't read the church's time zone is told by the one App knows, not this Mac's: on the plan's own evening its changes still come", async () => {
    const noZone = () => { const c = nov22Capture(); for (const r of c.reads.filter(x => x.collection === "organization")) { r.outcome = "timeout"; delete r.body; } return c; };
    // 1 AM on Monday on this Mac, 9 PM on Sunday where this church is.
    const after = async (dayZone?: () => string) => {
      const h = harness("2026-11-22T20:00:00Z", memoryStore(), noZone);
      if (dayZone) h.context.dayZone = dayZone;
      await h.launch();
      h.changeTo(decline);
      h.set("2026-11-23T07:00:00Z");
      await h.p.tick();
      return h.p.view().history.filter(e => e.kind === "changes").length;
    };
    expect(await after()).toBe(0);
    expect(await after(() => "Pacific/Honolulu")).toBe(1);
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

  it("a notice held on a plan's own evening is let go once its day has passed: nothing of it is left to decide (issue 229)", async () => {
    // 04:00Z on Monday is 10:00 PM on Sunday in Chicago: the plan's own day, in quiet hours.
    const h = harness("2026-11-23T02:30:00Z");
    await h.launch();
    h.changeTo(decline);
    h.set("2026-11-23T04:00:00Z");
    await h.p.tick();
    expect(h.p.view().history[0]).toMatchObject({ kind: "changes", notice: "held" });
    h.set("2026-11-23T13:01:00Z"); // 7:01 AM on Monday
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.p.view().schedule.held).toBeNull();
    expect(h.p.view().history.find(e => e.kind === "changes")!.notice).toBe("none");
  });

  it("a held notice lasts as long as its plan does now: a service time added after it was held keeps it, one taken off lets it go (Codex review 2, M7)", async () => {
    // Held at 10:00 PM on Sunday in Chicago, the plan's own day; read again at 11:00 PM.
    const later = async (first: (c: SundayCapture) => void, then: (c: SundayCapture) => void) => {
      const h = harness("2026-11-23T02:30:00Z");
      await h.launch();
      h.changeTo(first);
      h.set("2026-11-23T04:00:00Z");
      await h.p.tick();
      expect(h.p.view().history[0]).toMatchObject({ kind: "changes", notice: "held" });
      h.changeTo(then);
      h.set("2026-11-23T05:00:00Z");
      await h.p.checkNow("automatic");
      h.set("2026-11-23T13:01:00Z"); // 7:01 AM on Monday
      await h.p.tick();
      return h.notify.mock.calls.length;
    };
    const both = (c: SundayCapture) => { decline(c); andMonday(c); };
    expect(await later(decline, both)).toBe(1);
    expect(await later(both, decline)).toBe(0);
    expect(await later(decline, decline)).toBe(0);
  });

  it("a notice version 0.18.1 held, with no day of its own, goes by what is kept of its plan (Codex review 4, M10)", async () => {
    const HISTORY = "ozzie.proactive.history.v1";
    const sent = async (dayKept: NonNullable<ProactiveContext["dayKept"]>) => {
      const h = harness("2026-11-23T02:30:00Z");
      await h.launch();
      h.changeTo(decline);
      h.set("2026-11-23T04:00:00Z");
      await h.p.tick();
      expect(h.p.view().history[0]).toMatchObject({ kind: "changes", notice: "held", last_day: { date: "2026-11-22" } });
      h.store.set(HISTORY, h.store.get(HISTORY)!.replace(/,"last_day":\{[^}]*\}/u, ""));
      expect(h.store.get(HISTORY)).not.toContain("last_day");
      const again = harness("2026-11-23T13:01:00Z", h.store);
      Object.assign(again.context, { dayKept });
      again.failWith("offline");
      again.p.start(again.hooks);
      await again.p.tick();
      return again.notify.mock.calls.length;
    };
    expect(await sent(() => ({ sort_date: "2026-11-22T09:00:00Z", times: [] }))).toBe(0);
    expect(await sent(() => null)).toBe(0);
    expect(await sent(() => ({ sort_date: "2026-11-22T09:00:00Z", times: ["2026-11-23T23:00:00Z"] }))).toBe(1);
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

  it("a check asked for once the plan watched has moved on reads the new plan after the one running, never the old one's answer", async () => {
    const h = harness("2026-11-23T15:00:00Z");
    const release = h.holdChecks();
    h.p.start(h.hooks);
    const ticking = h.p.tick();
    await Promise.resolve();
    // Ozzie moved on to the next plan while the opening check still read the one that has passed.
    h.context.settings = { ...settings, planId: "92902999" };
    const asked = h.p.checkNow("automatic"), again = h.p.checkNow();
    expect(h.check).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([ticking, asked, again]);
    // One check more for both who asked, not one each, of the plan watched now; started by Ozzie, as the first asked.
    expect(h.check.mock.calls.map(c => c[0].settings.planId)).toEqual([settings.planId, "92902999"]);
    expect((await asked).plan_id).toBe("92902999");
    expect(await again).toBe(await asked);
    expect((h.hooks.onCapture as ReturnType<typeof vi.fn>).mock.calls.map(c => (c[0] as SundayCapture).plan_id)).toEqual([settings.planId, "92902999"]);
    expect((h.check.mock.calls[1] as unknown[])[3]).toBe("automatic");
    expect(h.p.view().running).toBe(false);
  });

  it("a check asked for once the plan has moved on still reads the new plan when the one running fails, and nothing once disconnected", async () => {
    const h = harness("2026-11-23T15:00:00Z");
    let release = h.holdChecks();
    h.p.start(h.hooks);
    const ticking = h.p.tick();
    await Promise.resolve();
    h.context.settings = { ...settings, planId: "92902999" };
    h.failWith("provider-failure");
    const asked = h.p.checkNow("automatic");
    release();
    await expect(asked).rejects.toBe("provider-failure");
    await ticking;
    expect(h.check).toHaveBeenCalledTimes(2);
    h.failWith(null);
    release = h.holdChecks();
    const running = h.p.checkNow();
    h.context.settings = { ...settings, planId: "92903000" };
    const late = h.p.checkNow();
    h.context.status = status("disconnected");
    release();
    await running;
    await expect(late).rejects.toBe("not-connected");
    await h.p.tick();
    expect(h.check).toHaveBeenCalledTimes(3);
    // Connected again: the next tick reads it, not the next hour's, and as no missed check.
    h.context.status = status("connected");
    await h.p.tick();
    expect(h.check.mock.calls.map(c => c[0].settings.planId).at(-1)).toBe("92903000");
    expect(h.check).toHaveBeenCalledTimes(4);
    expect(h.p.view().history.some(e => e.kind === "missed")).toBe(false);
  });

  it.each([["the sign-in being renewed as the round ends", "checking", null], ["the sign-in being renewed as a round that failed ends", "checking", "provider-failure"],
    ["the round finding the sign-in ended, the page's status a moment behind", "stored-unchecked", "not-connected"],
    ["the saved sign-in refused, the page's status a moment behind", "stored-unchecked", { authentication: "invalid-token" }],
    ["the sign-in not renewed, the page's status a moment behind", "connected", { "sign-in-not-renewed": "invalid-credentials" }]] as const)(
    "%s: a check asked for once the plan has moved on is read at the next tick once connected", async (_what, state, error) => {
    const h = harness("2026-11-23T15:00:00Z");
    const release = h.holdChecks();
    h.p.start(h.hooks);
    const ticking = h.p.tick();
    await Promise.resolve();
    h.context.settings = { ...settings, planId: "92902999" };
    const asked = h.p.checkNow("automatic");
    h.context.status = status(state);
    if (error) h.failWith(error);
    release();
    // That round's own answer meanwhile, never that Planning Center isn't connected when it is only being renewed.
    if (error) await expect(asked).rejects.toBe(error); else expect((await asked).plan_id).toBe(settings.planId);
    await ticking;
    expect(h.check).toHaveBeenCalledTimes(1);
    h.failWith(null);
    h.context.status = status("connected");
    await h.p.tick();
    expect(h.check.mock.calls.map(c => c[0].settings.planId)).toEqual([settings.planId, "92902999"]);
  });

  it.each([["Mac", undefined], ["phone", () => true]] as const)("%s: a queued check that found no connection stays due through a changed setting and a long wait, and is no missed check", async (_where, phone) => {
    const h = harness("2026-11-23T15:00:00Z", memoryStore(), nov22Capture, phone);
    const release = h.holdChecks();
    h.p.start(h.hooks);
    const ticking = h.p.tick();
    await Promise.resolve();
    h.context.settings = { ...settings, planId: "92902999" };
    const asked = h.p.checkNow("automatic");
    h.context.status = status("checking");
    release();
    expect((await asked).plan_id).toBe(settings.planId);
    await ticking;
    // Before any tick found it waiting: a longer interval chosen, then ten minutes (the Mac asleep) until it is connected.
    h.p.setPrefs({ ...h.p.view().prefs, intervalMinutes: 240 });
    h.set("2026-11-23T15:10:00Z");
    h.context.status = status("connected");
    await h.p.tick();
    expect(h.check.mock.calls.map(c => c[0].settings.planId)).toEqual([settings.planId, "92902999"]);
    expect(h.p.view().history.some(e => e.kind === "missed")).toBe(false);
  });

  it.each([["Mac", undefined], ["phone", () => true]] as const)("%s: a new interval counts after a check asked for while the opening one waited for a connection", async (_where, phone) => {
    const h = harness("2026-11-23T15:00:00Z", memoryStore(), nov22Capture, phone);
    h.context.status = null;
    await h.launch();
    expect(h.check).not.toHaveBeenCalled();
    expect(h.p.view().schedule.waiting_since).not.toBeNull();
    h.context.status = status("connected");
    await h.p.checkNow();
    expect(h.p.view().schedule.waiting_since).toBeNull();
    h.p.setPrefs({ ...h.p.view().prefs, intervalMinutes: 15 });
    expect(h.p.view().schedule.next_run_at).toBe("2026-11-23T15:15:00.000Z");
  });

  it("a waiting mark an earlier version left on a check still to come doesn't hold a new interval back", async () => {
    const store = memoryStore();
    const first = harness("2026-11-23T15:00:00Z", store, nov22Capture, () => true);
    await first.launch();
    const kept = JSON.parse(store.get(PC_KEYS.schedule)!);
    store.set(PC_KEYS.schedule, JSON.stringify({ ...kept, waiting_since: "2026-11-23T14:59:00.000Z" }));
    const again = harness("2026-11-23T15:05:00Z", store, nov22Capture, () => true);
    await again.launch();
    expect(again.check).not.toHaveBeenCalled();
    again.set("2026-11-23T15:20:00Z");
    again.p.setPrefs({ ...again.p.view().prefs, intervalMinutes: 15 });
    expect(again.p.view().schedule).toMatchObject({ next_run_at: "2026-11-23T15:20:00.000Z", waiting_since: null });
    // Another choice a moment later counts too.
    again.set("2026-11-23T15:20:01Z");
    again.p.setPrefs({ ...again.p.view().prefs, intervalMinutes: 30 });
    expect(again.p.view().schedule.next_run_at).toBe("2026-11-23T15:30:00.000Z");
  });

  it("another church connected while the last one's round finds its sign-in ended is read at once", async () => {
    const h = harness("2026-11-23T15:00:00Z");
    const release = h.holdChecks();
    h.p.start(h.hooks);
    const ticking = h.p.tick();
    await Promise.resolve();
    h.check.mockImplementationOnce(async ctx => { const c = nov22Capture(); return { ...c, plan_id: ctx.settings.planId }; });
    h.context.settings = { ...settings, organization: "1002" };
    h.context.status = { ...status("connected"), organization: "1002" };
    const other = h.p.checkNow();
    h.failWith("not-connected");
    release();
    await expect(other).resolves.toBeTruthy();
    await ticking;
    expect(h.check.mock.calls.map(c => c[0].settings.organization)).toEqual(["1001", "1002"]);
  });

  it("a plan back as it was when the round reading it fails: that failure answers, with its own retry", async () => {
    const h = harness("2026-11-23T15:00:00Z");
    const release = h.holdChecks();
    h.p.start(h.hooks);
    const ticking = h.p.tick();
    await Promise.resolve();
    h.context.settings = { ...settings, planId: "92902999" };
    const asked = h.p.checkNow("automatic");
    h.context.settings = settings;
    h.failWith("provider-failure");
    release();
    await expect(asked).rejects.toBe("provider-failure");
    await ticking;
    expect(h.check).toHaveBeenCalledTimes(1);
    expect(h.p.view().schedule).toMatchObject({ failures: 1, next_trigger: "retry", next_run_at: "2026-11-23T15:05:00.000Z" });
  });

  it("a queued check while automatic checks are paused and connected reads once and leaves them paused", async () => {
    const h = harness("2026-11-23T15:00:00Z");
    const release = h.holdChecks();
    h.p.start(h.hooks);
    const ticking = h.p.tick();
    await Promise.resolve();
    h.context.settings = { ...settings, planId: "92902999" };
    const asked = h.p.checkNow();
    h.p.pause();
    release();
    await Promise.all([ticking, asked]);
    expect(h.check.mock.calls.map(c => c[0].settings.planId)).toEqual([settings.planId, "92902999"]);
    expect(h.p.view().schedule).toMatchObject({ paused: true, next_run_at: null });
  });

  it("a queued check while automatic checks are paused and Planning Center isn't connected leaves them paused", async () => {
    const h = harness("2026-11-23T15:00:00Z");
    const release = h.holdChecks();
    h.p.start(h.hooks);
    const ticking = h.p.tick();
    await Promise.resolve();
    h.context.settings = { ...settings, planId: "92902999" };
    const asked = h.p.checkNow();
    h.p.pause();
    h.context.status = status("disconnected");
    release();
    await expect(asked).rejects.toBe("not-connected");
    await ticking;
    expect(h.p.view().schedule).toMatchObject({ paused: true, next_run_at: null });
  });

  it("another church with the same numbers in Settings isn't answered by a round of the church before; a plan back as it was is", async () => {
    const h = harness("2026-11-23T15:00:00Z");
    let release = h.holdChecks();
    h.p.start(h.hooks);
    const ticking = h.p.tick();
    await Promise.resolve();
    h.context.settings = { ...settings, organization: "1002" };
    h.context.status = { ...status("connected"), organization: "1002" };
    const other = h.p.checkNow();
    release();
    await Promise.all([ticking, other]);
    expect(h.check.mock.calls.map(c => c[0].settings.organization)).toEqual(["1001", "1002"]);
    release = h.holdChecks();
    const running = h.p.checkNow();
    h.context.settings = { ...h.context.settings, planId: "92902999" };
    const asked = h.p.checkNow();
    h.context.settings = { ...h.context.settings, planId: settings.planId };
    release();
    expect(await asked).toBe(await running);
    expect(h.check).toHaveBeenCalledTimes(3);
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

  it.each(["while it is read", "while its notice goes out"])("a check the saved checks were deleted %s is never handed on, and whoever asked is told so (Codex review 2, H8)", async when => {
    const h = harness("2026-11-20T15:00:00Z");
    let deleted = false;
    h.hooks.deleted = () => deleted;
    await h.launch();
    const onCapture = vi.mocked(h.hooks.onCapture);
    expect(onCapture).toHaveBeenCalledTimes(1);
    h.changeTo(decline); h.set("2026-11-20T16:00:00Z");
    const during = when === "while it is read";
    if (during) h.check.mockImplementationOnce(async () => { deleted = true; return captureAt("2026-11-20T16:00:00Z", decline); });
    else h.notify.mockImplementationOnce(async () => { deleted = true; });
    await h.p.tick();
    expect(onCapture).toHaveBeenCalledTimes(1);
    // One deleted while it was read is told nothing of; the next one brings what is still so.
    expect(h.notify).toHaveBeenCalledTimes(during ? 0 : 1);
    const asked = h.p.checkNow("automatic");
    await expect(asked).rejects.toBe("stopped");
    deleted = false;
    h.set("2026-11-20T17:00:00Z");
    await h.p.tick();
    expect(onCapture).toHaveBeenCalledTimes(2);
    expect(h.notify).toHaveBeenCalledTimes(1);
  });

  it("sends no notice after all when its plan was forgotten while Keep Sunday covered had it", async () => {
    const h = harness("2026-11-20T15:00:00Z");
    const hand = handOff();
    h.hooks.onChanges = hand.onChanges;
    await h.launch();
    await changed(h, "2026-11-20T16:00:00Z");
    h.p.forgetPlans([settings.planId]);
    hand.settle(false);
    await new Promise(r => setTimeout(r, 10));
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.p.view().schedule.held).toBeNull();
  });

  it("sends none after all once the plan's day has passed while Keep Sunday covered had it (issue 229)", async () => {
    /** A change found at 11:59 PM on Sunday where the church is, not taken up by `at`. */
    const ends = async (at: string) => {
      const h = harness("2026-11-23T03:00:00Z");
      const hand = handOff();
      h.hooks.onChanges = hand.onChanges;
      h.p.setPrefs({ ...h.p.view().prefs, quietStart: "02:00", quietEnd: "06:00" });
      await h.launch();
      await changed(h, "2026-11-23T04:59:00Z");
      expect(entry(h).notice).toBe("handed");
      h.set(at);
      hand.settle(false);
      await vi.waitFor(() => expect(entry(h).notice).not.toBe("handed"));
      return [entry(h).notice, h.notify.mock.calls.length];
    };
    expect(await ends("2026-11-23T04:59:30Z")).toEqual(["sent", 1]);
    expect(await ends("2026-11-23T05:01:00Z")).toEqual(["none", 0]);
  });

  it("sends it after all when the plan was given a later day while Keep Sunday covered had it (Codex review 2, M7)", async () => {
    const h = harness("2026-11-23T03:00:00Z");
    const hand = handOff();
    h.hooks.onChanges = hand.onChanges;
    h.p.setPrefs({ ...h.p.view().prefs, quietStart: "02:00", quietEnd: "06:00" });
    await h.launch();
    await changed(h, "2026-11-23T04:59:00Z");
    expect(entry(h).notice).toBe("handed");
    h.changeTo(c => { decline(c); andMonday(c); });
    h.set("2026-11-23T04:59:30Z");
    await h.p.checkNow("automatic");
    h.set("2026-11-23T06:01:00Z");
    hand.settle(false);
    await vi.waitFor(() => expect(h.p.view().history.some(e => e.notice === "handed")).toBe(false));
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
    let hold: Promise<void> | null = null, holdMain: Promise<void> | null = null;
    const check = vi.fn(async (ctx: ProactiveContext, _onStatus: unknown, _trigger: unknown, _source: unknown, onTask?: (id: string) => void) => {
      const plan = ctx.settings.planId;
      onTask?.(`task-${++task}`);
      if (plan !== MAIN && hold) await hold;
      if (plan === MAIN && holdMain) await holdMain;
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
    const hooks: ProactiveHooks = { context: () => ({ ...context }), onStatus: () => {}, onCapture: vi.fn(), onAlsoCapture: vi.fn(), onAlsoFailure: vi.fn(), onChanges: vi.fn(), onAlsoDropped: vi.fn() };
    const p = createProactive(deps);
    return { p, check, notify, found, hooks, context, store, changes, fails, waitedOut, set: (iso: string) => { now = iso; }, launch: async () => { p.start(hooks); await p.tick(); },
      /** Holds the other services' reads until the returned function is called. */
      holdOthers: () => { let release!: () => void; hold = new Promise(r => { release = r; }); return () => { hold = null; release(); }; },
      /** Holds the first service's read until the returned function is called. */
      holdFirst: () => { let release!: () => void; holdMain = new Promise(r => { release = r; }); return () => { holdMain = null; release(); }; } };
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

  it("another service that moves on, or is added, while a round runs is read by the check asked for then; one let go starts none", async () => {
    const NEXT = "93000002";
    const h = many("2026-11-26T15:00:00Z");
    let release = h.holdOthers();
    h.p.start(h.hooks);
    const round = h.p.tick();
    await new Promise(r => setTimeout(r, 0));
    h.context.also = [{ serviceTypeId: "2200", planId: NEXT }];
    const asked = h.p.checkNow("automatic");
    release();
    await Promise.all([round, asked]);
    expect(plansRead(h)).toEqual([MAIN, YOUTH, MAIN, NEXT]);
    release = h.holdOthers();
    const running = h.p.checkNow();
    await new Promise(r => setTimeout(r, 0));
    h.context.also = [];
    const joined = h.p.checkNow();
    release();
    await Promise.all([running, joined]);
    expect(plansRead(h)).toEqual([MAIN, YOUTH, MAIN, NEXT, MAIN, NEXT]);
  });

  it("another service made the first while a round runs is read as the first by the check asked for then", async () => {
    const h = many("2026-11-26T15:00:00Z");
    const release = h.holdOthers();
    h.p.start(h.hooks);
    const round = h.p.tick();
    await new Promise(r => setTimeout(r, 0));
    h.context.settings = { ...settings, serviceTypeId: "2200", planId: YOUTH };
    h.context.also = [];
    const asked = h.p.checkNow();
    release();
    await round;
    expect((await asked).plan_id).toBe(YOUTH);
    expect(plansRead(h)).toEqual([MAIN, YOUTH, YOUTH]);
  });

  it.each([["dropped", false], ["failed to read", true]])("a service let go while its read runs (%s) and watched again, nothing forgotten, is read by the check asked for then", async (_how, fails) => {
    const LAST = "93000003";
    const h = many("2026-11-26T15:00:00Z");
    h.context.also = [{ serviceTypeId: "2200", planId: YOUTH }, { serviceTypeId: "2300", planId: LAST }];
    const both = h.context.also;
    const wait = () => new Promise(r => setTimeout(r, 0));
    const youth = h.holdOthers();
    h.p.start(h.hooks);
    const round = h.p.tick();
    await wait();
    h.context.also = both.slice(1);
    if (fails) h.fails.add(YOUTH);
    youth();
    const last = h.holdOthers();
    await wait();
    expect(h.hooks.onAlsoDropped).toHaveBeenCalledTimes(fails ? 0 : 1);
    h.fails.delete(YOUTH);
    h.context.also = both;
    const asked = h.p.checkNow("automatic");
    last();
    await Promise.all([round, asked]);
    expect(plansRead(h)).toEqual([MAIN, YOUTH, LAST, MAIN, YOUTH, LAST]);
  });

  it.each([["skipped", false], ["had forgotten", true]])("a service let go and watched again after the round %s it is read by the check asked for then", async (_how, held) => {
    const LAST = "93000003";
    const h = many("2026-11-26T15:00:00Z");
    h.context.also = [{ serviceTypeId: "2200", planId: YOUTH }, { serviceTypeId: "2300", planId: LAST }];
    const both = h.context.also;
    const first = h.holdFirst();
    const others = h.holdOthers();
    h.p.start(h.hooks);
    const round = h.p.tick();
    const wait = () => new Promise(r => setTimeout(r, 0));
    await wait();
    if (held) { first(); await wait(); }
    h.context.also = both.slice(1);
    if (held) h.p.forgetPlans([YOUTH]); else { first(); await wait(); }
    h.context.also = both;
    const asked = h.p.checkNow("automatic");
    others();
    await Promise.all([round, asked]);
    expect(plansRead(h)).toEqual(held ? [MAIN, YOUTH, LAST, MAIN, YOUTH, LAST] : [MAIN, LAST, MAIN, YOUTH, LAST]);
  });

  it("a church on another system: a check asked for while one runs waits for it, whatever Planning Center's Settings name", async () => {
    let release!: () => void;
    const hold = new Promise<void>(r => { release = r; });
    const check = vi.fn(async () => { await hold; return captureAt("2026-11-20T15:00:00Z"); });
    const context: ProactiveContext = { settings, rules, status: status("connected") };
    const p = createProactive({ store: memoryStore(), now: () => "2026-11-20T15:00:00Z", timeZone: () => ZONE, check, notify: async () => {}, problem: sundayProblem,
      keys: SYSTEM_KEYS, timers: { setInterval: () => 0, clearInterval: () => {} } });
    p.start({ context: () => ({ ...context }), onStatus: () => {}, onCapture: vi.fn() });
    const ticking = p.tick();
    await Promise.resolve();
    context.settings = { ...settings, planId: "92902999" };
    const asked = p.checkNow();
    release();
    await Promise.all([ticking, asked]);
    expect(check).toHaveBeenCalledTimes(1);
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

  it("one of the other services' checks the saved checks were deleted while it was read is never handed on (Codex review 2, H8)", async () => {
    const h = many("2026-11-20T15:00:00Z");
    h.hooks.deleted = c => c.plan_id === YOUTH;
    await h.launch();
    expect(plansRead(h)).toEqual([MAIN, YOUTH]);
    expect(h.hooks.onCapture).toHaveBeenCalledTimes(1);
    expect(h.hooks.onAlsoCapture).not.toHaveBeenCalled();
  });

  it("one made Settings' own while it was read, the saved checks deleted meanwhile, is still App's to delete (Codex review 3, H2)", async () => {
    const h = many("2026-11-20T15:00:00Z");
    let times = 0;
    h.hooks.deletions = () => times;
    const asked: [string, number][] = [];
    h.hooks.deleted = (c, since) => { asked.push([c.plan_id, since]); return since !== times; };
    h.hooks.onAlsoDropped = vi.fn();
    const read = h.check.getMockImplementation()!;
    h.check.mockImplementation(async (...args) => { const c = await read(...args); if (c.plan_id === YOUTH) { times++; h.context.also = []; } return c; });
    await h.launch();
    expect(asked.filter(([plan]) => plan === YOUTH)).toEqual([[YOUTH, 0]]);
    expect(h.hooks.onAlsoDropped).not.toHaveBeenCalled();
    expect(h.hooks.onAlsoCapture).not.toHaveBeenCalled();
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

  it("what a check while Ozzie was closed left for Keep services covered of a plan forgotten is never handed", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    const WAITING = "ozzie.proactive.waiting.v1";
    h.store.set(WAITING, JSON.stringify({ version: 1, entries: [
      { at: "2026-11-20T15:30:00Z", plan_id: YOUTH, changes: [], told: false },
      { at: "2026-11-20T15:31:00Z", plan_id: MAIN, changes: [], told: true },
    ] }));
    h.p.forgetPlans([YOUTH]);
    expect((JSON.parse(h.store.get(WAITING)!) as { entries: { plan_id: string }[] }).entries.map(e => e.plan_id)).toEqual([MAIN]);
    // Nothing of a plan not forgotten: written only when one goes.
    const set = vi.spyOn(h.store, "set");
    h.p.forgetPlans(["93999999"]);
    expect(set.mock.calls.filter(([k]) => k === WAITING)).toEqual([]);
  });

  it("what waits for Keep services covered of a plan forgotten this session, back in the list later, is never handed", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    const WAITING = "ozzie.proactive.waiting.v1";
    // Forgotten after those changes were found (they are from 15:30 and 15:31).
    h.set("2026-11-20T15:45:00Z");
    h.p.forgetPlans([YOUTH]);
    // Back in the list (a watch.json value taken after the forget, or a write of it that failed then).
    h.store.set(WAITING, JSON.stringify({ version: 1, entries: [
      { at: "2026-11-20T15:30:00Z", plan_id: YOUTH, changes: [], told: false },
      { at: "2026-11-20T15:31:00Z", plan_id: MAIN, changes: [], told: true },
    ] }));
    const onChanges = vi.fn(async () => false);
    h.hooks.onChanges = onChanges;
    h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    const handed = (onChanges.mock.calls as unknown as [unknown, { plan_id: string; notice: boolean }][]).filter(([, about]) => about.notice === false).map(([, about]) => about.plan_id);
    expect(handed).toEqual([MAIN]);
    // One from after the forget (the plan watched again, a check while Ozzie was closed) is handed as ever.
    onChanges.mockClear();
    h.store.set(WAITING, JSON.stringify({ version: 1, entries: [{ at: "2026-11-20T16:30:00Z", plan_id: YOUTH, changes: [], told: false }] }));
    h.set("2026-11-20T17:00:00Z");
    await h.p.tick();
    const later = (onChanges.mock.calls as unknown as [unknown, { plan_id: string; notice: boolean }][]).filter(([, about]) => about.notice === false).map(([, about]) => about.plan_id);
    expect(later).toEqual([YOUTH]);
  });

  it("a first-service check that fails after its plan is forgotten keeps no failure, and Check now says stopped", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.fails.add(MAIN);
    const release = h.holdFirst();
    const asked = h.p.checkNow();
    await new Promise(r => setTimeout(r, 0));
    h.p.forgetPlans([MAIN]);
    release();
    await expect(asked).rejects.toBe("stopped");
    expect(h.p.view().history.some(e => e.kind === "failed")).toBe(false);
    expect(h.p.view().schedule.failures).toBe(0);
    expect(h.p.view().running).toBe(false);
    // No retry backoff: the next check comes at the usual time.
    expect(h.p.view().schedule.next_trigger).not.toBe("retry");
  });

  it("a first-service check that gives up on the turn after its plan is forgotten says stopped, not busy", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.waitedOut.add(MAIN);
    const release = h.holdFirst();
    const asked = h.p.checkNow();
    await new Promise(r => setTimeout(r, 0));
    h.p.forgetPlans([MAIN]);
    release();
    await expect(asked).rejects.toBe("stopped");
    expect(h.p.view().running).toBe(false);
  });

  it("a forgotten catch-up check that fails isn't counted missed again at the next tick", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.fails.add(MAIN);
    // Hours past the next check: the next tick catches up on it (one missed).
    h.set("2026-11-20T19:00:00Z");
    const release = h.holdFirst();
    const round = h.p.tick();
    await new Promise(r => setTimeout(r, 0));
    h.p.forgetPlans([MAIN]);
    release();
    await round;
    const missed = () => h.p.view().history.filter(e => e.kind === "missed").length;
    expect(missed()).toBe(1);
    // More than five minutes on (a check that late would count as missed, were it not still the catch-up).
    h.set("2026-11-20T19:06:00Z");
    await h.p.tick();
    expect(missed()).toBe(1);
  });

  it("a forgotten first-service check failing while Ozzie already retries keeps that retry as it was", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.fails.add(MAIN);
    await h.p.checkNow().catch(() => undefined);
    const before = h.p.view().schedule;
    expect(before.failures).toBe(1);
    expect(before.next_trigger).toBe("retry");
    // A few minutes on (a retry worked out from now would land later).
    h.set("2026-11-20T15:04:00Z");
    const release = h.holdFirst();
    const asked = h.p.checkNow();
    await new Promise(r => setTimeout(r, 0));
    h.p.forgetPlans([MAIN]);
    release();
    await expect(asked).rejects.toBe("stopped");
    const after = h.p.view().schedule;
    expect(after.failures).toBe(1);
    expect(after.next_trigger).toBe("retry");
    expect(after.last_run).toEqual(before.last_run);
    // And at the same time (not moved out by the forgotten round).
    expect(after.next_run_at).toBe(before.next_run_at);
    expect(h.p.view().history.filter(e => e.kind === "failed")).toHaveLength(1);
  });

  it("a check under way when its plan is forgotten keeps nothing of it", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.set("2026-11-20T16:00:00Z");
    const release = h.holdOthers();
    const round = h.p.tick();
    await new Promise(r => setTimeout(r, 0));
    h.p.forgetPlans([YOUTH]);
    release();
    await round;
    expect(Object.keys(h.p.view().latest)).toEqual([`1001:${MAIN}`]);
    expect(h.p.view().history.some(e => e.plan_id === YOUTH)).toBe(false);
  });

  it("a reload that can't read what it keeps takes nothing and says so; one read halfway takes nothing either", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    const HISTORY = "ozzie.proactive.history.v1";
    const before = h.p.view().history;
    expect(before.some(e => e.plan_id === YOUTH)).toBe(true);
    // The store's reads fail just now (a read failing reads as nothing).
    let blocked = true;
    const get = h.store.get.bind(h.store);
    h.store.get = k => blocked ? null : get(k);
    h.store.strictGet = k => { if (blocked) throw new Error("busy"); return get(k); };
    expect(() => h.p.reload()).toThrow();
    expect(h.p.view().history).toEqual(before);
    // One that fails after the first key is read (the lenient read would then find nothing): nothing taken.
    blocked = false;
    let reads = 0;
    h.store.strictGet = k => { if (++reads === 2) throw new Error("busy"); return get(k); };
    expect(() => h.p.reload()).toThrow();
    expect(h.p.view().history).toEqual(before);
    // Readable again: taken whole, from what was read then (a read after it that fails takes nothing away), and a forget
    // keeps the other service's entries.
    h.store.strictGet = get;
    blocked = true;
    h.p.reload();
    blocked = false;
    expect(h.p.view().history).toEqual(before);
    h.p.forgetPlans([YOUTH]);
    expect(get(HISTORY)).not.toContain(YOUTH);
    expect(get(HISTORY)).toContain(MAIN);
  });

  it("a first-service check whose plan is forgotten while it waits is never handed to the page, and Check now says stopped", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    (h.hooks.onCapture as ReturnType<typeof vi.fn>).mockClear();
    const release = h.holdFirst();
    const asked = h.p.checkNow();
    await new Promise(r => setTimeout(r, 0));
    h.p.forgetPlans([MAIN]);
    release();
    await expect(asked).rejects.toBe("stopped");
    expect(h.hooks.onCapture).not.toHaveBeenCalled();
    expect(h.p.view().history.some(e => e.plan_id === MAIN && e.at > "2026-11-20T15:00:00Z")).toBe(false);
    // A later check of it (watched again) is handed on as ever.
    await expect(h.p.checkNow()).resolves.toMatchObject({ plan_id: MAIN });
    expect(h.hooks.onCapture).toHaveBeenCalledTimes(1);
  });

  it("another service's check whose plan is forgotten while it is read, watched again before it comes back, isn't handed to the page", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    (h.hooks.onAlsoCapture as ReturnType<typeof vi.fn>).mockClear();
    h.set("2026-11-20T16:00:00Z");
    const release = h.holdOthers();
    const round = h.p.tick();
    await new Promise(r => setTimeout(r, 0));
    // Forgotten, and (still) in what is watched when it comes back.
    h.p.forgetPlans([YOUTH]);
    release();
    await round;
    expect(h.hooks.onAlsoCapture).not.toHaveBeenCalled();
    expect(h.hooks.onAlsoDropped).not.toHaveBeenCalled();
    // The next round reads it and hands it on.
    h.set("2026-11-20T17:00:00Z");
    await h.p.checkNow();
    expect(h.hooks.onAlsoCapture).toHaveBeenCalledTimes(1);
  });

  it("another service's check whose plan is forgotten while its notice goes out, watched again, isn't handed to the page", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    (h.hooks.onAlsoCapture as ReturnType<typeof vi.fn>).mockClear();
    h.changes[YOUTH] = decline;
    let sent!: () => void;
    h.notify.mockImplementationOnce(() => new Promise<void>(r => { sent = r; }));
    h.set("2026-11-20T16:00:00Z");
    const round = h.p.tick();
    for (let i = 0; i < 50 && !sent; i++) await new Promise(r => setTimeout(r, 0));
    expect(sent).toBeDefined();
    h.p.forgetPlans([YOUTH]);
    sent();
    await round;
    expect(h.hooks.onAlsoCapture).not.toHaveBeenCalled();
  });

  it("a plan forgotten while its notice goes out gets no entry in What changed", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.changes[YOUTH] = decline;
    let sent!: () => void;
    h.notify.mockImplementationOnce(() => new Promise<void>(r => { sent = r; }));
    h.set("2026-11-20T16:00:00Z");
    const round = h.p.tick();
    for (let i = 0; i < 50 && !sent; i++) await new Promise(r => setTimeout(r, 0));
    expect(sent).toBeDefined();
    h.p.forgetPlans([YOUTH]);
    sent();
    await round;
    expect(h.p.view().history.some(e => e.plan_id === YOUTH)).toBe(false);
    expect(Object.keys(h.p.view().latest)).toEqual([`1001:${MAIN}`]);
  });

  it("a check of another service that fails after its plan is forgotten keeps no failure of it", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    h.fails.add(YOUTH);
    h.set("2026-11-20T16:00:00Z");
    const release = h.holdOthers();
    const round = h.p.tick();
    await new Promise(r => setTimeout(r, 0));
    h.p.forgetPlans([YOUTH]);
    release();
    await round;
    expect(h.p.view().history.some(e => e.plan_id === YOUTH)).toBe(false);
    expect(h.hooks.onAlsoFailure).not.toHaveBeenCalled();
  });

  it("a forget writes What changed even when it holds nothing of those plans (an earlier write of it may have been lost)", async () => {
    const h = many("2026-11-20T15:00:00Z");
    await h.launch();
    const set = vi.spyOn(h.store, "set");
    h.p.forgetPlans(["93999999"]);
    expect(set.mock.calls.some(([k]) => k === "ozzie.proactive.history.v1")).toBe(true);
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
    const history = JSON.stringify({ version: 1, entries: [{ at: "2026-11-20T15:30:00Z", kind: "failed", trigger: "scheduled", problem: "The check couldn't finish just now.", church: "1001" }] });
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

// Whatever Keeping watch keeps is of one church: shown, counted and told only while Ozzie uses that one (Codex review 18, C1).
describe("what Keeping watch keeps, by the church it is of", () => {
  /** Another church signed in to, on another plan. */
  const OTHER = { ...settings, organization: "2002", planId: "92909999" };
  const other = (h: ReturnType<typeof harness>) => { h.context.settings = OTHER; h.context.status = { ...status("connected"), organization: "2002" }; };
  const back = (h: ReturnType<typeof harness>) => { h.context.settings = settings; h.context.status = status("connected"); };
  /** The fake's check, of the church it was asked for. */
  const ofIts = (h: ReturnType<typeof harness>) => {
    const read = h.check.getMockImplementation()!;
    h.check.mockImplementation(async ctx => ({ ...await read(ctx), organization: ctx.settings.organization }));
  };
  const HELD_AT = "2026-11-20T21:30:04Z", NIGHT = "2026-11-20T22:30:04Z", MORNING = "2026-11-21T07:30:00Z";

  it("one church's changes and badge are never another's, and are its own again once it is back (Codex review 18, #1)", async () => {
    const h = harness("2026-11-20T15:00:00Z"); ofIts(h);
    await h.launch();
    h.changeTo(decline); h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(viewFor(h.p.view(), "1001")).toMatchObject({ unseen: 1, history: [{ kind: "changes" }, { kind: "first-check" }] });
    other(h);
    // Before anything of the new church is read, and after.
    expect(viewFor(h.p.view(), "2002")).toMatchObject({ unseen: 0, history: [], schedule: { last_run: null, failures: 0, held: null } });
    h.set("2026-11-20T17:00:00Z");
    await h.p.tick();
    expect(viewFor(h.p.view(), "2002").history.map(e => e.kind)).toEqual(["first-check"]);
    // The new church's list is opened: the first church's change wasn't on it, so it is new still when that one is back.
    h.p.markSeen();
    back(h);
    expect(viewFor(h.p.view(), "1001")).toMatchObject({ unseen: 1, history: [{ kind: "changes" }, { kind: "first-check" }] });
    h.p.markSeen();
    expect(viewFor(h.p.view(), "1001").unseen).toBe(0);
    expect(viewFor(h.p.view(), null)).toMatchObject({ unseen: 0, history: [] });
  });

  it("keeps the newest of each church, never one's instead of another's (Codex review 18, #1)", async () => {
    const h = harness("2026-11-20T15:00:00Z"); ofIts(h);
    await h.launch();
    other(h);
    for (let i = 0; i < 25; i++) { h.changeTo(i % 2 ? undefined : decline); h.set(new Date(Date.parse("2026-11-20T16:00:00Z") + i * 3_600_000).toISOString()); await h.p.checkNow(); }
    expect(viewFor(h.p.view(), "2002").history).toHaveLength(20);
    expect(viewFor(h.p.view(), "1001").history.map(e => e.kind)).toEqual(["first-check"]);
  });

  it("a notice held for quiet hours is never sent once another church is in use (Codex review 18, #1)", async () => {
    for (const change of [false, true]) {
      const h = harness(HELD_AT); ofIts(h);
      await h.launch();
      h.changeTo(decline); h.set(NIGHT);
      // (8:00 at night in the church's zone is within quiet hours.)
      h.p.setPrefs({ ...h.p.view().prefs, quietStart: "00:00", quietEnd: "23:59" });
      await h.p.tick();
      expect(h.p.view().history[0]).toMatchObject({ kind: "changes", notice: "held" });
      if (change) other(h);
      h.changeTo(change ? undefined : decline);
      h.p.setPrefs({ ...h.p.view().prefs, quietStart: "02:00", quietEnd: "02:01" });
      h.set(MORNING);
      await h.p.tick();
      expect(h.notify, String(change)).toHaveBeenCalledTimes(change ? 0 : 1);
    }
  });

  it("how one church's last check went is never said of another, whose own check starts the count (Codex review 18, #1)", async () => {
    const h = harness("2026-11-20T15:00:00Z"); ofIts(h);
    h.failWith("not-connected");
    await h.launch().catch(() => undefined);
    await h.p.tick();
    expect(h.p.view().schedule.failures).toBe(1);
    other(h);
    h.set("2026-11-20T16:30:00Z");
    await h.p.tick();
    // Its own first failure: told as one, not counted on from the other church's.
    expect(h.p.view().schedule).toMatchObject({ failures: 1, church: "2002" });
    expect(viewFor(h.p.view(), "2002").history.map(e => e.kind)).toEqual(["failed"]);
    // (The one missed meanwhile was due for the church the schedule was run for until then.)
    expect(viewFor(h.p.view(), "1001").history.map(e => e.kind)).toEqual(["missed", "failed"]);
  });

  it("a check that fails after another church is in use is charged to neither (Codex review 18, #5)", async () => {
    const h = harness("2026-11-20T15:00:00Z"); ofIts(h);
    const onFailure = vi.fn(); h.hooks.onFailure = onFailure;
    const release = h.holdChecks();
    h.p.start(h.hooks);
    const round = h.p.tick();
    await new Promise(r => setTimeout(r, 0));
    other(h); h.failWith("not-connected"); release();
    await round;
    expect(onFailure).not.toHaveBeenCalled();
    expect(viewFor(h.p.view(), "2002")).toMatchObject({ history: [], schedule: { failures: 0 } });
  });

  it("what version 0.18.1 kept without a church stays only where its church is sure (Codex review 18, #1)", () => {
    const kept = (sundays: Record<string, { organization: string; plan_id: string }>) => {
      const store = memoryStore();
      const latest = (o: { organization: string; plan_id: string }) => ({ latest: { version: 2, ...o, completed_at: "2026-11-20T15:00:00Z" }, known: { version: 2 } });
      store.set("ozzie.proactive.sundays.v1", JSON.stringify({ version: 1, sundays: Object.fromEntries(Object.entries(sundays).map(([k, v]) => [k, latest(v)])) }));
      store.set("ozzie.proactive.history.v1", JSON.stringify({ version: 1, entries: [
        { at: "2026-11-20T15:03:00Z", kind: "failed", trigger: "scheduled", problem: "The check couldn't finish just now." },
        { at: "2026-11-20T15:02:00Z", kind: "first-check", plan_id: "92902197", notice: "none" },
        { at: "2026-11-20T15:01:00Z", kind: "first-check", plan_id: "95550000", notice: "none" },
      ] }));
      store.set("ozzie.proactive.schedule.v1", JSON.stringify({ version: 1, paused: false, next_run_at: null, next_trigger: "scheduled", waiting_since: null, running: null, failures: 2, held: { since: "2026-11-20T15:03:00Z", urgent: true }, last_run: null }));
      return harness("2026-11-20T16:00:00Z", store).p.view();
    };
    const one = kept({ "1001:92902197": { organization: "1001", plan_id: "92902197" } });
    expect(one.history.map(e => [e.kind, e.church])).toEqual([["failed", "1001"], ["first-check", "1001"]]);
    expect(one.schedule).toMatchObject({ church: "1001", failures: 2 });
    // Two churches' Sundays: only the entry that names one of them, and nothing of how the last check went.
    const two = kept({ "1001:92902197": { organization: "1001", plan_id: "92902197" }, "2002:92909999": { organization: "2002", plan_id: "92909999" } });
    expect(two.history.map(e => [e.kind, e.church])).toEqual([["first-check", "1001"]]);
    expect(two.schedule).toMatchObject({ failures: 0, held: null });
  });

  it("what a check while Ozzie was closed left for Keep services covered waits for its own church (Codex review 18, #1)", async () => {
    const h = harness("2026-11-20T15:00:00Z"); ofIts(h);
    const onChanges = vi.fn(async () => true); h.hooks.onChanges = onChanges;
    await h.launch();
    const WAITING = "ozzie.proactive.waiting.v1", w = (plan_id: string, church?: string) => ({ at: "2026-11-20T15:30:00Z", plan_id, changes: [], told: false, ...(church ? { church } : {}) });
    h.store.set(WAITING, JSON.stringify({ version: 1, entries: [w("92902197", "1001"), w("92909999", "2002"), w("95550000")] }));
    other(h); h.set("2026-11-20T16:00:00Z");
    await h.p.tick();
    expect(onChanges.mock.calls.map(c => (c as unknown[])[1])).toEqual([expect.objectContaining({ plan_id: "92909999" })]);
    expect((JSON.parse(h.store.get(WAITING)!) as { entries: { plan_id: string }[] }).entries.map(e => e.plan_id)).toEqual(["92902197"]);
  });
});

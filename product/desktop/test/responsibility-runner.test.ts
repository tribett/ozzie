// Running what Ozzie keeps an eye on, with a fake native store, a fake clock and the fictional Sunday.
// Nothing native runs; no model and no Planning Center.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { defaultPlan, MIN_GAP_MS, RETRY_MS, RUN_TIMEOUT_MS, TEMPLATES, type Plan, type Responsibility, type RunRow, untilLifetime } from "../../../core/src/harness/responsibilities.js";
import { DEFAULT_QUIET_HOURS } from "../../../core/src/schedule.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { wednesdayCapture, wednesdayWithOperations } from "../../../core/test/fixtures/service-days/wednesday.js";
import { FICTIONAL_ROOM, withFictionalOperations } from "../../../core/src/fictional-operations.js";
import type { SundayCapture } from "../../../core/src/sunday-capture.js";
import type { SundayChange } from "../../../core/src/sunday-changes.js";
import { buildSundayBrief, sundayShownCount } from "../../../core/src/sunday-brief.js";
import { sundayOperations } from "../../../core/src/operations-capture.js";
import { applyDecisions, decide, type SundayDecision } from "../../../core/src/sunday-decisions.js";
import type { FeedbackEntry } from "../../../core/src/finding-feedback.js";
import {
  allowanceSpent, createRunner, findingsFor, handChanges, nativeResponsibilities, refusalOf, responsibilityStep, WRITEUPS_KEPT_PER_JOB, type Prepared, type ResponsibilityNative, type RunnerContext,
} from "../src/responsibility-runner.js";
import { foundText, keptLines, noticedBadge, noticedChanges, noticedTitle } from "../src/responsibility-words.js";
import { StepFailure, StepNotes } from "../src/harness-bridge.js";
import { createProactive } from "../src/proactive.js";
import { PC_KEYS, WAITING_KEY } from "../src/check-compare.js";
import { runOf } from "../engine/closed-run.js";
import { sundayProblem } from "../src/sunday-source.js";
import { fakeNative as fakeInvoke } from "./harness-fakes.js";

const ET = "America/New_York";
/** The Church rules setup() gives the runner: no room rule, so the fictional room overlap is worth a look. */
const CONTEXT_RULES = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
// Friday 20 November 2026, 10:00 in New York: two days before the fictional Sunday.
const FRI = "2026-11-20T15:00:00.000Z";
const names = nov22Capture().names;

type Row = { id: string; attributes: Record<string, unknown> };
const rows = (c: SundayCapture, collection: string) => c.reads.find(r => r.collection === collection)!.body!.data as Row[];
const decline = (c: SundayCapture) => {
  rows(c, "team_members").find(m => m.id === "401")!.attributes.status = "D";
  rows(c, "needed_positions").find(n => n.attributes.team_position_name === "Greeter")!.attributes.quantity = 2;
};
function captureAt(iso: string, change?: (c: SundayCapture) => void): SundayCapture {
  const c = withFictionalOperations(nov22Capture());
  change?.(c);
  const delta = Date.parse(iso) - Date.parse(c.completed_at);
  const shift = (t: string) => new Date(Date.parse(t) + delta).toISOString();
  return { ...c, started_at: shift(c.started_at), completed_at: shift(c.completed_at), reads: c.reads.map(r => ({ ...r, checked_at: shift(r.checked_at) })) };
}

/** The native store, faked with the rules the tests need: status, one per template, Pause everything, runs, the gap and busy. */
function fakeStore(clock: () => string) {
  const items: Responsibility[] = [];
  let pausedAll = false;
  let n = 0;
  const calls: string[] = [];
  /** `next`: refuse the next begin with this code; `always`: refuse every begin with it until cleared. */
  const refuse: { next: string | null; always: string | null } = { next: null, always: null };
  const id = (k: number) => `00000000-0000-4000-8000-${k.toString(16).padStart(12, "0")}`;
  const find = (rid: string) => { const r = items.find(x => x.id === rid); if (!r) throw "unknown"; return r; };
  const listing = () => {
    for (const r of items) if (r.lifetime.kind === "until" && clock() >= r.lifetime.ends_at) r.status = "ended";
    return { paused_all: pausedAll, items: structuredClone(items) };
  };
  const native: ResponsibilityNative = {
    list: async () => listing(),
    create: async plan => {
      if (items.some(x => x.template === plan.template && x.status !== "ended")) throw "exists";
      const t = TEMPLATES[plan.template];
      const r: Responsibility = { ...structuredClone(plan), id: id(++n), title: t.title, skill_id: t.skill_id, status: "active", created_at: clock(), confirmed_at: clock(), runs: [], open_run: null };
      items.push(r);
      calls.push(`create ${plan.template}`);
      return structuredClone(r);
    },
    edit: async (rid, plan) => { Object.assign(find(rid), structuredClone(plan)); return structuredClone(find(rid)); },
    pause: async rid => { find(rid).status = "paused"; calls.push("pause"); return structuredClone(find(rid)); },
    resume: async rid => { find(rid).status = "active"; return structuredClone(find(rid)); },
    stop: async rid => { find(rid).status = "ended"; return structuredClone(find(rid)); },
    pauseAll: async paused => { pausedAll = paused; calls.push(`pause-all ${paused}`); return listing(); },
    begin: async (rid, trigger) => {
      calls.push(`begin ${trigger}`);
      if (refuse.next) { const code = refuse.next; refuse.next = null; throw code; }
      if (refuse.always) throw refuse.always;
      if (pausedAll) throw "paused-all";
      const r = find(rid);
      if (r.status !== "active") throw r.status === "paused" ? "paused" : "ended";
      if (r.open_run) throw "busy";
      if (r.runs[0] && Date.parse(clock()) - Date.parse(r.runs[0].started_at) < MIN_GAP_MS) throw "too-soon";
      const run: RunRow = { run_id: id(1000 + ++n), trigger, started_at: clock(), ended_at: null, outcome: null, code: null, noticed: 0, drafts: 0, ai_steps: 0 };
      r.runs.unshift(run);
      r.open_run = run;
      return { run_id: run.run_id, ai_steps: 6, checks_left: 5 };
    },
    end: async (rid, runId, outcome, code, noticed, drafts) => {
      calls.push(`end ${outcome} ${code ?? "-"} ${noticed} ${drafts}`);
      const r = find(rid);
      const run = r.runs.find(x => x.run_id === runId && !x.ended_at);
      if (!run) throw "no-run";
      Object.assign(run, { ended_at: clock(), outcome, code, noticed, drafts });
      r.open_run = null;
      return structuredClone(r);
    },
  };
  return { native, calls, refuse, items, setPausedAll: (p: boolean) => { pausedAll = p; } };
}
/**
 * The native timer (always_on.rs Timer::next) WITHOUT its clamps, so these tests show the page alone never
 * asks for a busy loop: a due time at or before the clock wakes the page at once, and the clock moves 1 ms
 * per wake. Returns how many wakes happened (the review's probe found 744k in 200 ms).
 */
async function wakesFromTheNativeTimer(h: ReturnType<typeof setup>, limit = 1_000): Promise<number> {
  let wakes = 0;
  const started = Date.parse(h.now());
  for (;;) {
    const asked = h.nextDue.mock.calls.at(-1)?.[0] as string | null | undefined;
    if (!asked || Date.parse(asked) > Date.parse(h.now()) || wakes >= limit || Date.parse(h.now()) - started >= 200) return wakes;
    wakes++;
    h.set(new Date(Date.parse(h.now()) + 1).toISOString());
    await h.runner.tick();
  }
}
/** A check that waits until the test lets it finish. */
function heldCheck() {
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  return { gate, release: () => release() };
}
function memoryStore() {
  const data = new Map<string, string>();
  return { get: (k: string) => data.get(k) ?? null, set: (k: string, v: string) => { data.set(k, v); }, dump: () => [...data.values()].join("\n") };
}

function setup(over: Partial<RunnerContext> = {}) {
  let now = FRI;
  let change: ((c: SundayCapture) => void) | undefined;
  let fail: unknown = null;
  const clock = () => now;
  const store = memoryStore();
  const fake = fakeStore(clock);
  const notify = vi.fn(async () => {});
  const nextDue = vi.fn();
  const check = vi.fn(async () => { if (fail !== null) throw fail; return captureAt(now, change); });
  const prepare = vi.fn(async (): Promise<Prepared | "nothing" | null> => null);
  const context: RunnerContext = {
    ready: true, granted: ["services"], rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 }, zone: ET, macZone: ET,
    quiet: DEFAULT_QUIET_HOURS, urgentWithinHours: 48, modelReady: false, ...over,
  };
  const lines: string[] = [];
  const runner = createRunner({ native: fake.native, store, now: clock, notify, nextDue, log: l => lines.push(l) });
  runner.start({ context: () => context, check, prepare });
  // App names the church in use as soon as it knows it; until then no write-up is shown (review H, L9).
  runner.keepWriteupsFor(nov22Capture().organization);
  return {
    runner, fake, notify, nextDue, check, prepare, context, store, lines,
    now: () => now,
    set: (iso: string) => { now = iso; },
    changeTo: (f?: (c: SundayCapture) => void) => { change = f; },
    failWith: (e: unknown) => { fail = e; },
    /** Confirm a plan and let its first check finish. */
    start: async (plan: Plan) => { const r = await runner.create(plan); await runner.tick(); return r; },
  };
}
/** A write-up as App's prepare hook returns it: Ozzie's sentences with people as id tokens (core session.ts keep). */
const WRITTEN: Prepared = {
  status: "verified", code: null, ai_steps: 2,
  writeup: {
    lines: ["For Sunday 2026-11-22, this check found 2 items that need a decision and 2 worth a look.", "{{person:501}} has no overlap found for Greeter."],
    based_on: "Based on: Planning Center Services, checked Fri, Nov 20, 10:00 AM", gaps: [],
    steps: ["Looked at this Sunday's overview — complete", "Checked the facts it chose against what was read"],
  },
};
/** Keep Sunday covered with "Only until this Sunday" chosen (its default is every week until stopped: audit item 23). */
const sunday = () => ({ ...defaultPlan("keep-sunday-covered", FRI, ET), lifetime: untilLifetime("2026-11-22", ET)! });
const at = (iso: string, minutes: number) => new Date(Date.parse(iso) + minutes * 60_000).toISOString();

describe("a check of a church Ozzie no longer uses (review S2, L1)", () => {
  it("is never shared with a run, and one that finishes after a switch isn't acted on", async () => {
    const h = setup();
    let church = nov22Capture().organization;
    h.runner.start({ context: () => h.context, check: h.check, prepare: h.prepare, belongs: c => c.organization === church });
    await h.start(sunday());
    expect(h.check).toHaveBeenCalledTimes(1);
    // The regular Sunday check finished just before the switch; the runner would share it for two minutes.
    h.set("2026-11-20T17:40:00.000Z");
    h.runner.captured(captureAt(h.now(), decline));
    church = "fictional-other-church";
    await h.runner.changes([{ id: "x", kind: "need-opened", effect: "worse", urgency: "attention", position: "Greeter", from: 0, to: 1 }]);
    // Not shared: a fresh check ran, and it too was of the old church (finished after the switch), so the run ended as
    // cancelled, quietly (third-pass review of 0.8.0, L2: no "couldn't check" item or notice), never reporting the old
    // church's Sunday.
    expect(h.check).toHaveBeenCalledTimes(2);
    expect(h.fake.calls.at(-1)).toMatch(/^end failed cancelled/u);
    expect(h.runner.view().noticed.filter(i => i.kind === "couldnt-check")).toEqual([]);
    expect(h.notify).not.toHaveBeenCalled();
  });
});

describe("a responsibility, from confirmation to what Ozzie noticed", () => {
  it("checks once as soon as it starts, prepares the work, and tells the person in Ozzie, not with a notice", async () => {
    const h = setup();
    await h.start(sunday());
    // The Sunday page's counts (review item 2): two roles and the follow-up need a decision; two Services findings, the
    // room overlap no rule confirms, its unconfirmed detail and the group meeting are worth a look.
    expect(h.fake.calls).toEqual(["create keep-sunday-covered", "begin start", "end ok - 8 1"]);
    const item = h.runner.view().noticed[0]!;
    expect(item).toMatchObject({ kind: "found", trigger: "start", decisions: 3, looks: 5, drafts: 1, notice: "in-app" });
    // Which run and which check it came from (ids and a time only), so Today can tell it is about the Sunday on screen.
    expect(item.run_id).toBe(h.runner.view().items[0]!.runs[0]!.run_id);
    expect(item.check).toEqual({ plan_id: nov22Capture().plan_id, completed_at: FRI });
    // A write-up is kept apart from the item (writeups), so the item never says whether one was written.
    expect(item).not.toHaveProperty("drafted");
    expect(item).not.toHaveProperty("summarized");
    expect(noticedTitle(item, FRI)).toBe("Keep services covered: 3 things need a decision.");
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.check).toHaveBeenCalledTimes(1);
    expect(h.lines).toContain("responsibility: created template=keep-sunday-covered lifetime=until:2026-11-22");
    expect(h.lines).toContain("responsibility: run status=ok code=- noticed=8 drafts=1");
    // The native timer is asked to wake Ozzie for the next check: Friday 12:00 in New York.
    expect(h.nextDue).toHaveBeenLastCalledWith("2026-11-20T17:00:00.000Z");
  });

  it("Keep Sunday covered says the Sunday page's own count, the follow-up and the leader's decisions included (review item 2)", async () => {
    // The live-style church: two roles that need people and a follow-up with no owner. The Sunday page says 3.
    const page = (decisions: readonly SundayDecision[]) => {
      const c = captureAt(FRI);
      return sundayShownCount(applyDecisions(buildSundayBrief(c, CONTEXT_RULES, FRI), decisions), sundayOperations(c, CONTEXT_RULES, { now: FRI }));
    };
    expect(page([]).decisions).toBe(3);
    const h = setup();
    await h.start(sunday());
    const item = h.runner.view().noticed[0]!;
    expect(item).toMatchObject({ kind: "found", decisions: page([]).decisions, looks: page([]).looks });
    expect(noticedTitle(item, FRI)).toBe("Keep services covered: 3 things need a decision.");
    // A role the leader settled on the Sunday page isn't counted here either.
    const need = buildSundayBrief(captureAt(FRI), CONTEXT_RULES, FRI).findings.find(f => f.kind === "needs-people")!;
    const settled = [decide(need, "covered-outside", "A parent is covering", FRI)];
    const d = setup({ decisionsFor: () => settled });
    await d.start(sunday());
    expect(d.runner.view().noticed[0]).toMatchObject({ decisions: page(settled).decisions, looks: page(settled).looks });
    expect(page(settled).decisions).toBe(2);
    expect(noticedTitle(d.runner.view().noticed[0]!, FRI)).toBe("Keep services covered: 2 things need a decision.");
  });

  it("Keep services covered adds the other services as their parts count them, beside this run's own check of the first (0.7.0)", async () => {
    // App's hook gives each other service's latest check, decisions and own rooms and group meetings beside the capture it
    // is given (which service holds a shared day's rooms depends on the first service's check), so it is handed this run's.
    const seen: string[] = [];
    const y = { ...wednesdayWithOperations(), service_type_id: "1700", plan_id: "94000001" };
    const other = { plan_id: y.plan_id, brief: buildSundayBrief(y, CONTEXT_RULES, FRI), decisions: [], operations: sundayOperations(y, CONTEXT_RULES, { now: FRI, followUps: false }) };
    const h = setup({ alsoServices: c => { seen.push(c.completed_at); return { firstRooms: true, others: [other] }; } });
    await h.start(sunday());
    const c = captureAt(FRI), own = sundayShownCount(applyDecisions(buildSundayBrief(c, CONTEXT_RULES, FRI), []), sundayOperations(c, CONTEXT_RULES, { now: FRI }));
    const more = sundayShownCount(applyDecisions(other.brief, []), other.operations);
    expect(seen).toEqual([c.completed_at]);
    expect(more.looks).toBeGreaterThan(0);
    expect(h.runner.view().noticed[0]).toMatchObject({ decisions: own.decisions + more.decisions, looks: own.looks + more.looks });
  });

  it("the morning briefing's run line says the Sunday page's count too, never Services alone beside its follow-ups (polish pass)", async () => {
    const page = (decisions: readonly SundayDecision[]) => {
      const c = captureAt(FRI);
      return sundayShownCount(applyDecisions(buildSundayBrief(c, CONTEXT_RULES, FRI), decisions), sundayOperations(c, CONTEXT_RULES, { now: FRI }));
    };
    const h = setup();
    await h.start({ ...defaultPlan("morning-briefing", FRI, ET), schedule: { time: "06:00", weekdays: [], on_change: false } });
    const item = h.runner.view().noticed[0]!;
    expect(item).toMatchObject({ kind: "briefing", decisions: page([]).decisions, looks: page([]).looks });
    // Keeping watch's line: "Finished: 3 things to decide and 4 worth a look", as the Sunday page, Today and the sidebar.
    expect(foundText(item)).toBe(`${page([]).decisions} things to decide and ${page([]).looks} worth a look`);
    expect(foundText(item)).not.toContain("follow-up");
    // A role the leader settled is left out here as on the page.
    const need = buildSundayBrief(captureAt(FRI), CONTEXT_RULES, FRI).findings.find(f => f.kind === "needs-people")!;
    const settled = [decide(need, "covered-outside", "A parent is covering", FRI)];
    const d = setup({ decisionsFor: () => settled });
    await d.start({ ...defaultPlan("morning-briefing", FRI, ET), schedule: { time: "06:00", weekdays: [], on_change: false } });
    expect(d.runner.view().noticed[0]).toMatchObject({ decisions: page(settled).decisions, looks: page(settled).looks });
  });

  it("runs on schedule and sends one discreet notice when something new needs a decision", async () => {
    const h = setup();
    await h.start(sunday());
    h.set("2026-11-20T17:00:00.000Z");
    h.changeTo(decline);
    await h.runner.tick();
    // After the decline the fixed data shows 3 decisions and 4 worth a look (one fewer than before), as the Sunday page.
    expect(h.fake.calls.slice(-2)).toEqual(["begin scheduled", "end ok - 7 1"]);
    expect(h.runner.view().noticed[0]).toMatchObject({ decisions: 3, looks: 4 });
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith("needs-decision");
    const item = h.runner.view().noticed[0]!;
    expect(item.notice).toBe("sent");
    expect(noticedChanges(item, names)).toContain("Avery Brightwater declined Greeter after confirming.");
    // Nothing new at the next check: no notice.
    h.set("2026-11-20T22:00:00.000Z");
    await h.runner.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "found", notice: "none" });
  });

  it("a passed service's plan is never compared: someone let go of it on Monday brings no report and no notice (issue 229)", async () => {
    const h = setup();
    await h.start(defaultPlan("keep-sunday-covered", FRI, ET));
    // Monday, cleaning up Sunday's plan: a decline there is no one's to fill.
    h.set("2026-11-23T17:00:00.000Z");
    h.changeTo(c => { decline(c); c.reads = c.reads.filter(r => !r.collection.startsWith("people_workflow")); });
    await h.runner.tick();
    expect(h.fake.calls.filter(c => c.startsWith("end ok"))).toHaveLength(2);
    const item = h.runner.view().noticed.find(i => i.trigger !== "start" && i.kind !== "missed")!;
    expect(item).toMatchObject({ kind: "clear", decisions: 0, looks: 0, changes: [], notice: "none" });
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("with the first service passed, a report is of the check that counts: the next service's own plan and check (issue 229)", async () => {
    const MON = "2026-11-23T17:00:00.000Z", wed = { ...wednesdayCapture(), plan_id: "94000001", completed_at: "2026-11-23T16:58:00.000Z" };
    const other = { plan_id: wed.plan_id, brief: buildSundayBrief(wed, CONTEXT_RULES, wed.completed_at), decisions: [], operations: null };
    const h = setup({ alsoServices: () => ({ firstRooms: true, others: [other] }) });
    await h.start(defaultPlan("keep-sunday-covered", FRI, ET));
    expect(h.runner.view().noticed[0]!.check).toEqual({ plan_id: nov22Capture().plan_id, completed_at: FRI });
    h.set(MON);
    await h.runner.tick();
    expect(h.runner.view().noticed.find(i => i.trigger !== "start" && i.kind !== "missed")!.check).toEqual({ plan_id: "94000001", completed_at: wed.completed_at });
  });

  it("with a service watched not read yet, a report with nothing found is never \"nothing needs a decision\" (issues 227 and 229)", () => {
    const MON = "2026-11-23T17:00:00.000Z", wed = { ...wednesdayCapture(), plan_id: "94000001", completed_at: "2026-11-23T16:58:00.000Z" };
    // The other service: read, and nothing on it is open.
    const brief = { ...buildSundayBrief(wed, CONTEXT_RULES, wed.completed_at), findings: [], not_checked: [] };
    const other = { plan_id: wed.plan_id, brief, decisions: [], operations: null };
    const found = (now: string, unread: boolean, others = [other]) => findingsFor("keep-sunday-covered", nov22Capture(), CONTEXT_RULES, now, [], { firstRooms: true, others, unread });
    // The first service has passed: known to have nothing newer planned, or not answered for.
    expect(found(MON, false)).toMatchObject({ decisions: 0, passed: true });
    expect(found(MON, false).unnumbered).toBeUndefined();
    expect(found(MON, true)).toMatchObject({ decisions: 0, passed: true, unnumbered: true });
    // Part of it couldn't be checked (a repeating blockout Ozzie can't place): the same (Codex review 5, M2).
    expect(found(MON, false, [{ ...other, brief: { ...brief, partial: true } }])).toMatchObject({ decisions: 0, unnumbered: true });
    // Its follow-ups not read, or its rooms: the same (Codex review 6, M6).
    const ops = (failed: boolean) => { const c = { ...withFictionalOperations(wed), kind: "recording" as const };
      c.reads = c.reads.map(r => r.collection !== "people_workflow_ready_cards" ? r : (failed ? { ...r, outcome: "timeout", body: undefined } : { ...r, body: { data: [], meta: { count: 0, total_count: 0 } } }) as unknown as typeof r).map(r => ({ ...r, checked_at: wed.completed_at }));
      return sundayOperations(c, CONTEXT_RULES, { now: wed.completed_at, rooms: false }); };
    expect(found(MON, false, [{ ...other, operations: ops(true) }] as never)).toMatchObject({ decisions: 0, unnumbered: true });
    expect(found(MON, false, [{ ...other, operations: ops(false) }] as never)).toMatchObject({ decisions: 0 });
    expect(found(MON, false, [{ ...other, operations: ops(false) }] as never).unnumbered).toBeUndefined();
    // What it did find is still said.
    expect(found(FRI, true, []).decisions).toBeGreaterThan(0);
    expect(found(FRI, true, []).unnumbered).toBeUndefined();
  });

  it("a Mac that slept through three checks gets one catch-up run, reported plainly", async () => {
    const h = setup();
    await h.start(sunday());
    const woke = "2026-11-21T13:12:00.000Z";
    h.set(woke);
    h.runner.wake(Date.parse(woke) - Date.parse(at(FRI, 60)), woke);
    await h.runner.tick();
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start", "begin catch-up"]);
    const missed = h.runner.view().noticed.find(i => i.kind === "missed")!;
    expect(missed).toMatchObject({ missed_reason: "asleep", missed_count: 3, scheduled_for: "2026-11-20T17:00:00.000Z", ran_at: woke });
    expect(noticedTitle(missed, woke)).toMatch(/^Your Mac was asleep at .+ and 2 other times, so Ozzie checked at .+ instead\.$/u);
  });

  it("a check missed while Ozzie wasn't running is caught up on the next launch", async () => {
    const h = setup();
    await h.start(sunday());
    // Ozzie quits; it is opened again Saturday morning with the same saved state.
    const later = "2026-11-21T14:00:00.000Z";
    h.set(later);
    const again = createRunner({ native: h.fake.native, store: h.store, now: () => later, notify: h.notify });
    again.start({ context: () => h.context, check: h.check, prepare: h.prepare });
    await again.tick();
    expect(again.view().noticed.find(i => i.kind === "missed")).toMatchObject({ missed_reason: "closed", missed_count: 3 });
    expect(h.fake.calls.filter(c => c === "begin catch-up")).toHaveLength(1);
  });

  it("quiet hours hold the morning briefing's notice until they end, then open Today", async () => {
    const h = setup();
    await h.start({ ...defaultPlan("morning-briefing", FRI, ET), schedule: { time: "06:00", weekdays: [], on_change: false } });
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "briefing", notice: "in-app" });
    h.set("2026-11-21T11:00:00.000Z");
    await h.runner.tick();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "briefing", trigger: "scheduled", notice: "held" });
    // Quiet hours end at 7:00 AM (owner decision, October 26): 6:59 still holds it.
    h.set("2026-11-21T11:59:00.000Z");
    await h.runner.tick();
    expect(h.notify).not.toHaveBeenCalled();
    h.set("2026-11-21T12:01:00.000Z");
    await h.runner.tick();
    expect(h.notify).toHaveBeenCalledWith("briefing-ready");
    expect(h.runner.view().noticed[0]!.notice).toBe("sent-later");
    expect(h.runner.view().open_today).toBe(true);
    h.runner.clearOpenToday();
    expect(h.runner.view().open_today).toBe(false);
  });

  it("a check refused because its service's Stop watching finished while it was read ends quietly, as cancelled", async () => {
    const h = setup();
    await h.start(sunday());
    h.set("2026-11-20T17:00:00.000Z");
    h.failWith("stopped");
    await h.runner.tick();
    expect(h.runner.view().noticed.filter(i => i.kind === "couldnt-check")).toEqual([]);
    expect(h.notify).not.toHaveBeenCalledWith("couldnt-check");
    expect(h.fake.calls.at(-1)).toBe("end failed cancelled 0 0");
  });

  it("a check that couldn't finish says so once, and tries again an hour later", async () => {
    const h = setup();
    await h.start(sunday());
    h.set("2026-11-20T17:00:00.000Z");
    h.failWith("rate-limited");
    await h.runner.tick();
    const item = h.runner.view().noticed[0]!;
    expect(item).toMatchObject({ kind: "couldnt-check", code: "provider-failure", retry_at: "2026-11-20T18:00:00.000Z", notice: "sent" });
    expect(noticedTitle(item, "2026-11-20T17:00:00.000Z")).toMatch(/^Ozzie couldn't check your services at .+ — Planning Center didn't answer\. It will try again at .+\.$/u);
    expect(h.notify).toHaveBeenCalledWith("couldnt-check");
    expect(h.fake.calls.at(-1)).toBe("end failed provider-failure 0 0");
    h.set("2026-11-20T18:00:00.000Z");
    await h.runner.tick();
    expect(h.fake.calls.at(-2)).toBe("begin retry");
    expect(h.notify).toHaveBeenCalledTimes(1);
    h.failWith(null);
    h.set("2026-11-20T22:00:00.000Z");
    await h.runner.tick();
    expect(h.runner.view().noticed[0]!.kind).toBe("found");
  });

  it("never widens access: a room watch without Calendar access reports that instead of checking", async () => {
    const h = setup();
    await h.start(defaultPlan("watch-room-bookings", FRI, ET));
    expect(h.check).not.toHaveBeenCalled();
    const item = h.runner.view().noticed[0]!;
    expect(item).toMatchObject({ kind: "couldnt-check", code: "denied", access: true, retry_at: null });
    expect(noticedTitle(item, FRI)).toMatch(/this connection doesn't include what it needs\. Add access under Settings, then it can check\.$/u);
  });

  it("with Calendar access, a room watch reports overlaps, once, as the Sunday page labels them", async () => {
    const h = setup({ granted: ["services", "operations"] });
    await h.start({ ...defaultPlan("watch-room-bookings", FRI, ET), report: "decisions-only" });
    // No room rule says the room can't be shared: the overlap is Worth a look, as on the Sunday page.
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "found", decisions: 0, findings: { rooms_uncertain: 1 } });
    expect(h.runner.view().noticed[0]!.findings!.rooms).toBeUndefined();
    expect(noticedTitle(h.runner.view().noticed[0]!, FRI)).toBe("Watch room bookings: 1 room booking overlap is worth a look.");
    expect(noticedBadge(h.runner.view().noticed[0]!)).toEqual({ label: "Worth a look", tone: "look" });
    // The same overlap a week later is not announced again.
    h.set("2026-11-26T14:00:00.000Z");
    await h.runner.tick();
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("a room rule that confirms the overlap makes it Needs a decision, as on the Sunday page", async () => {
    const h = setup({ granted: ["services", "operations"], rules: { sundayLeads: [], checkInAfterSundaysInARow: 3, rooms: [{ room_id: FICTIONAL_ROOM, exclusive: true, setup_minutes: 30 }] } });
    await h.start({ ...defaultPlan("watch-room-bookings", FRI, ET), report: "decisions-only" });
    const item = h.runner.view().noticed[0]!;
    expect(item).toMatchObject({ kind: "found", findings: { rooms: 1 } });
    expect(noticedTitle(item, FRI)).toBe("Watch room bookings: 1 room booking overlap needs review.");
    expect(noticedBadge(item)).toEqual({ label: "Needs a decision", tone: "attn" });
  });

  it("second-pass review L3: a service a room or group job looks at for the first time is a baseline; a later new clash there is told", async () => {
    const notShared = { sundayLeads: [], checkInAfterSundaysInARow: 3, rooms: [{ room_id: FICTIONAL_ROOM, exclusive: true, setup_minutes: 30 }] };
    // Youth Night's own Wednesday: its own bookings (one clash), then two more of them overlapping.
    const youth = (more = false) => {
      const c = { ...JSON.parse(JSON.stringify(wednesdayWithOperations()).replace(/"4100000(\d)"/gu, '"4200000$1"')) as SundayCapture, service_type_id: "1700", plan_id: "94000001" };
      if (more) {
        ((c.reads.find(r => r.collection === "calendar_resource_bookings")!.body!.data as { id: string; attributes: Record<string, unknown> }[])
          .find(b => b.id === "42000004")!).attributes.starts_at = "2026-11-25T18:30:00Z";
        // Calendar lists the new pair as a conflict nobody has worked out, as it does the first.
        for (const r of c.reads.filter(x => x.collection === "calendar_conflicts" && (x.event_id === "23167937" || x.event_id === "23167940"))) {
          (r.body as { data: unknown[] }).data = [{ type: "Conflict", id: "7010002", attributes: { resolved_at: null },
            relationships: { resource: { data: { type: "Resource", id: FICTIONAL_ROOM } }, winner: { data: null } } }];
        }
      }
      return { plan_id: c.plan_id, brief: buildSundayBrief(c, notShared, c.completed_at), decisions: [], operations: sundayOperations(c, notShared, { followUps: false }) };
    };
    for (const template of ["watch-room-bookings", "group-night-clashes"] as const) {
      // Before Youth Night is watched (or before each service's own rooms and group meetings were counted): the first
      // service only.
      let other: ReturnType<typeof youth> | null = null;
      const h = setup({ granted: ["services", "operations"], rules: notShared, alsoServices: () => other ? { firstRooms: true, others: [other] } : null });
      await h.start({ ...defaultPlan(template, FRI, ET), schedule: { time: "09:00", weekdays: [4], on_change: false } });
      const runs = () => h.runner.view().noticed.filter(i => i.responsibility_id && i.kind === "found");
      h.notify.mockClear();
      // Youth Night now counted, its clash and group meeting already there: on the card, with no notice.
      other = youth();
      h.set("2026-11-26T14:00:00.000Z");
      await h.runner.tick();
      expect(h.notify, template).not.toHaveBeenCalledWith("needs-decision");
      const seen = runs()[0]!.findings!;
      expect(template === "watch-room-bookings" ? seen.rooms : seen.groups, template).toBe(2);
      if (template === "group-night-clashes") continue;
      // A week later two more of its bookings overlap: told.
      other = youth(true);
      h.set("2026-12-03T14:00:00.000Z");
      await h.runner.tick();
      expect(h.notify).toHaveBeenCalledWith("needs-decision");
      expect(runs()[0]!.findings!.rooms).toBe(3);
    }
  });

  it("does nothing while everything is paused, doesn't call those times missed, and reports a limit once", async () => {
    const h = setup();
    const r = await h.start(sunday());
    await h.runner.pauseAll(true);
    h.set("2026-11-20T17:00:00.000Z");
    await h.runner.tick();
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start"]);
    expect(h.nextDue).toHaveBeenLastCalledWith(null);
    h.set("2026-11-20T17:10:00.000Z");
    await h.runner.pauseAll(false);
    await h.runner.tick();
    // 12:00 passed while paused: not missed, not caught up.
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start"]);
    expect(h.runner.view().noticed.some(i => i.kind === "missed")).toBe(false);
    h.set("2026-11-20T22:00:00.000Z");
    h.fake.refuse.next = "checks-limit";
    await h.runner.tick();
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "limit", responsibility_id: r.id });
    expect(h.lines).toContain("responsibility: begin refused=checks-limit");
    expect(h.check).toHaveBeenCalledTimes(1);
  });

  it("waits while Planning Center isn't connected, then says why it checked late", async () => {
    const h = setup();
    await h.start(sunday());
    h.context.ready = false;
    h.set("2026-11-20T17:00:00.000Z");
    await h.runner.tick();
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toHaveLength(1);
    h.context.ready = true;
    h.set("2026-11-20T17:30:00.000Z");
    await h.runner.tick();
    expect(h.runner.view().noticed.find(i => i.kind === "missed")).toMatchObject({ missed_reason: "waiting" });
  });

  it("a change that waits for the turn while its plan is forgotten (its Stop watching finished) runs nothing", async () => {
    const h = setup();
    await h.start(sunday());
    const worse: SundayChange = { id: "need-opened:x", kind: "need-opened", effect: "worse", urgency: "attention", position: "Greeter", from: 0, to: 1 };
    // (Late enough that a change would bring a check sooner.)
    h.set(at(FRI, 45));
    const plan = nov22Capture().plan_id;
    const waiting = h.runner.changes([worse], { plan_id: plan, notice: false, told: false });
    h.runner.forgetPlans?.([plan]);
    expect(await waiting).toBe(false);
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start"]);
    // One of the same plan sent after the forget (watched again) runs as ever.
    await h.runner.changes([worse], { plan_id: plan, notice: false, told: false });
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start", "begin change"]);
  });

  it("a relevant change brings a check sooner, not more than every half hour", async () => {
    const h = setup();
    await h.start(sunday());
    const worse: SundayChange = { id: "need-opened:x", kind: "need-opened", effect: "worse", urgency: "attention", position: "Greeter", from: 0, to: 1 };
    h.set(at(FRI, 10));
    await h.runner.changes([worse]);
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start"]);
    h.set(at(FRI, 45));
    await h.runner.changes([worse]);
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start", "begin change"]);
  });

  it("with an AI model, keeps the write-up with its run on this Mac, name-free, and shows it again after a restart", async () => {
    const h = setup({ modelReady: true });
    h.prepare.mockResolvedValue(WRITTEN);
    await h.start(sunday());
    const item = h.runner.view().noticed[0]!;
    const run = h.runner.view().items[0]!.runs[0]!;
    expect(h.runner.view().writeups[item.id]).toEqual({
      item: item.id, responsibility_id: item.responsibility_id, run_id: run.run_id, organization: nov22Capture().organization, at: item.at, kind: "written", ...WRITTEN.writeup, ai_steps: 2,
    });
    expect(h.prepare).toHaveBeenCalledTimes(1);
    const stored = h.store.dump();
    for (const name of Object.values(names)) for (const part of name.split(" ")) expect(stored).not.toContain(part);
    expect(stored).toContain("{{person:501}}");
    // Quit and open again: the write-up is still with its run.
    const again = createRunner({ native: h.fake.native, store: h.store, now: h.now, notify: h.notify });
    // Nothing shows until the church in use is known (review H, L9); then its write-ups do.
    expect(again.view().writeups).toEqual({});
    again.keepWriteupsFor(nov22Capture().organization);
    expect(again.view().writeups[item.id]?.lines).toEqual(WRITTEN.writeup!.lines);
    // Deleting saved checks or disconnecting Planning Center forgets them all (review H, M4).
    again.forgetAllWriteups();
    expect(again.view().writeups).toEqual({});
    expect(h.store.get("ozzie.responsibilities.writeups.v1")).toBe(JSON.stringify({ version: 1, items: [] }));
  });

  it("says why there is no write-up when AI help is set up, never a blank; with no AI route, keeps nothing (review H, L15)", async () => {
    const off = setup();
    await off.start(sunday());
    expect(Object.values(off.runner.view().writeups)).toEqual([]);
    expect(off.prepare).not.toHaveBeenCalled();
    const spent = setup({ modelReady: true });
    spent.fake.native.begin = (b => async (rid, trigger) => ({ ...await b(rid, trigger), ai_steps: 0 }))(spent.fake.native.begin);
    await spent.start(sunday());
    expect(Object.values(spent.runner.view().writeups)).toEqual([expect.objectContaining({ kind: "none", why: "spent" })]);
    expect(spent.prepare).not.toHaveBeenCalled();
    // A "limit" is the allowance only when native said so; otherwise it is the run's own (review G).
    for (const [code, why, allowance, noCredit] of [["fidelity", "unverified", false, false], ["limit", "run-limit", false, false], ["limit", "spent", true, false],
      ["transport", "unavailable", false, false], ["egress", "unavailable", false, false],
      // Review F5: the AI company's account out of credit is its own case, never "ran past what one run may use".
      ["limit", "no-credit", false, true]] as const) {
      const h = setup({ modelReady: true });
      h.prepare.mockResolvedValue({ status: "failed", code, writeup: null, ai_steps: 1, ...(allowance ? { allowance } : {}), ...(noCredit ? { noCredit } : {}) });
      await h.start(sunday());
      expect(Object.values(h.runner.view().writeups), code).toEqual([expect.objectContaining({ kind: "none", why })]);
      expect(Object.values(h.runner.view().writeups)[0]!.lines).toBeUndefined();
    }
    // A write-up that came back without passing its checks is never kept as written (review H, M18).
    const unchecked = setup({ modelReady: true });
    unchecked.prepare.mockResolvedValue({ ...WRITTEN, status: "failed", code: "fidelity" });
    await unchecked.start(sunday());
    expect(Object.values(unchecked.runner.view().writeups)).toEqual([expect.objectContaining({ kind: "none", why: "unverified" })]);
    const thrown = setup({ modelReady: true });
    thrown.prepare.mockRejectedValue(new Error("boom"));
    await thrown.start(sunday());
    expect(Object.values(thrown.runner.view().writeups)).toEqual([expect.objectContaining({ kind: "none", why: "unavailable" })]);
  });

  it("says nothing of a write-up when none was meant: every service has passed, so there is nothing to write up (issue 229)", async () => {
    const h = setup({ modelReady: true });
    h.prepare.mockResolvedValue("nothing");
    await h.start(sunday());
    expect(h.prepare).toHaveBeenCalledTimes(1);
    expect(h.runner.view().writeups).toEqual({});
    expect(h.fake.calls.at(-1)).toMatch(/^end ok/u);
  });

  it("decides nothing: the run's findings, notices and stored run rows are byte-identical with and without a write-up", async () => {
    // The same day three ways: no AI, a write-up, and a write-up that didn't check out.
    const day = async (h: ReturnType<typeof setup>) => {
      await h.start(sunday());
      h.set("2026-11-20T17:00:00.000Z");
      h.changeTo(decline);
      await h.runner.tick();
      h.set("2026-11-21T04:00:00.000Z");
      await h.runner.tick();
      h.set("2026-11-21T12:01:00.000Z");
      await h.runner.tick();
      const view = h.runner.view();
      return JSON.stringify({
        calls: h.fake.calls, notified: h.notify.mock.calls, noticed: view.noticed, runs: view.items.map(r => r.runs),
        stored: ["ozzie.responsibilities.state.v1", "ozzie.responsibilities.noticed.v1", "ozzie.responsibilities.held.v1"].map(k => h.store.get(k)),
      });
    };
    const plain = setup();
    const written = setup({ modelReady: true });
    written.prepare.mockResolvedValue(WRITTEN);
    const failed = setup({ modelReady: true });
    failed.prepare.mockResolvedValue({ status: "failed", code: "fidelity", writeup: null, ai_steps: 2 });
    const [a, b, c] = [await day(plain), await day(written), await day(failed)];
    const runs = written.fake.calls.filter(x => x.startsWith("end ok")).length;
    expect(runs).toBeGreaterThanOrEqual(3);
    expect(written.prepare).toHaveBeenCalledTimes(runs);
    expect(Object.values(written.runner.view().writeups).filter(w => w.kind === "written")).toHaveLength(runs);
    expect(Object.values(failed.runner.view().writeups).every(w => w.kind === "none" && w.why === "unverified")).toBe(true);
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it("forgets a write-up still being prepared when every write-up is forgotten, Ozzie switches church, or its job is stopped (review G, N2)", async () => {
    for (const how of ["forget", "switch", "stop", "neither"] as const) {
      const h = setup({ modelReady: true });
      let release: (p: Prepared) => void = () => {};
      const r = await h.start(sunday());
      h.prepare.mockImplementation(() => new Promise<Prepared>(resolve => { release = resolve; }));
      h.set(at(FRI, 31));
      const running = h.runner.runNow(r.id);
      // The start run asked first; this run's write-up is the second.
      await vi.waitFor(() => expect(h.prepare).toHaveBeenCalledTimes(2));
      // Saved checks deleted or Planning Center disconnected (or the job stopped) while the AI is still writing.
      if (how === "forget") h.runner.forgetAllWriteups();
      if (how === "switch") h.runner.keepWriteupsFor("fictional-other-church");
      // Stopping waits for the run it stops, so it is let go of here and awaited once the write-up has come back.
      const stopping = how === "stop" ? h.runner.stop(r.id) : null;
      await new Promise(resolve => setTimeout(resolve, 0));
      release(WRITTEN);
      await running;
      await stopping;
      const kept = Object.values(h.runner.view().writeups);
      expect(kept.filter(w => w.kind === "written"), how).toHaveLength(how === "neither" ? 1 : 0);
      expect(h.store.get("ozzie.responsibilities.writeups.v1")!.includes("{{person:501}}"), how).toBe(how === "neither");
    }
    // One started after the forget is kept as usual.
    const h = setup({ modelReady: true });
    h.prepare.mockResolvedValue(WRITTEN);
    const r = await h.start(sunday());
    h.runner.forgetAllWriteups();
    h.set(at(FRI, 31));
    await h.runner.runNow(r.id);
    expect(Object.values(h.runner.view().writeups).filter(w => w.kind === "written")).toHaveLength(1);
  });

  it("forgets the write-up of a run that was still reading Planning Center when every write-up was forgotten (review K, L3)", async () => {
    for (const how of ["forget", "switch", "neither"] as const) {
      const h = setup({ modelReady: true });
      h.prepare.mockResolvedValue(WRITTEN);
      const r = await h.start(sunday());
      h.runner.forgetAllWriteups();
      const read = heldCheck();
      h.check.mockImplementationOnce(async () => { await read.gate; return captureAt(h.now()); });
      h.set(at(FRI, 31));
      const running = h.runner.runNow(r.id);
      await vi.waitFor(() => expect(h.check).toHaveBeenCalledTimes(2));
      // Disconnected (or switched church and back) while the run's check is still reading, before any write-up is asked for.
      if (how === "forget") h.runner.forgetAllWriteups();
      if (how === "switch") { h.runner.keepWriteupsFor("fictional-other-church"); h.runner.keepWriteupsFor(nov22Capture().organization); }
      read.release();
      await running;
      // The write-up was still asked for: only keeping it depends on when the run started.
      expect(h.prepare, how).toHaveBeenCalledTimes(2);
      expect(Object.values(h.runner.view().writeups).filter(w => w.kind === "written"), how).toHaveLength(how === "neither" ? 1 : 0);
      expect(h.store.get("ozzie.responsibilities.writeups.v1")!.includes("{{person:501}}"), how).toBe(how === "neither");
    }
  });

  it("Stop watching a service forgets each write-up made from its check, one that doesn't say what it was made from, and no other (owner decision 2026-12-23)", async () => {
    const ORG = nov22Capture().organization, FIRST = nov22Capture().service_type_id;
    const h = setup({ modelReady: true });
    const r = await h.start(sunday());
    h.runner.forgetAllWriteups();
    const run = async (minutes: number, services?: readonly string[]) => {
      h.prepare.mockResolvedValue({ ...WRITTEN, ...(services ? { services } : {}) });
      h.set(at(FRI, minutes));
      await h.runner.runNow(r.id);
    };
    const kept = () => Object.values(h.runner.view().writeups).map(w => w.services ?? null);
    await run(31, [FIRST]);
    await run(62, [FIRST, "1700"]);
    await run(93);
    expect(kept()).toHaveLength(3);
    // Another church's service with the same number, and a service none was made from, but the one that can't say.
    expect(h.runner.forgetService?.("fictional-other-church", "1700")).toBe(true);
    expect(kept()).toHaveLength(3);
    expect(h.runner.forgetService?.(ORG, "1700")).toBe(true);
    expect(kept()).toEqual([[FIRST]]);
    expect((JSON.parse(h.store.get("ozzie.responsibilities.writeups.v1")!) as { items: unknown[] }).items).toHaveLength(1);
    // Watched again later: a run that starts after it keeps its write-up as ever.
    await run(124, [FIRST, "1700"]);
    expect(kept()).toHaveLength(2);
  });

  describe("what jobs keep of a stopped service's plans (issue 231)", () => {
    const STATE = "ozzie.responsibilities.state.v1", NOTICED = "ozzie.responsibilities.noticed.v1", HELD = "ozzie.responsibilities.held.v1";
    const plan = nov22Capture().plan_id;
    type Kept = Record<string, { memory: unknown; reported: string[]; failures: number }>;
    /** A job that has run, then what it would keep of another service's plan 94 and still another's 95. */
    type Store = Parameters<typeof createRunner>[0]["store"];
    const ran = async (over: Partial<Store> = {}) => {
      const first = setup();
      const r = await first.start(sunday());
      const state = JSON.parse(first.store.get(STATE)!) as Kept;
      state[r.id]!.reported = ['["seen","94"]', '["seen","95"]', '["service","94","7:x"]', '["service","95","7:x"]', "first-key"];
      const items = (JSON.parse(first.store.get(NOTICED)!) as { items: { id: string }[] }).items;
      const values = new Map([[STATE, JSON.stringify(state)], [NOTICED, JSON.stringify({ version: 1, items })], [HELD, JSON.stringify(items.map(i => ({ item: i.id })))]]);
      const store: Store = { get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, ...over };
      const runner = createRunner({ native: first.fake.native, store, now: first.now, notify: first.notify, nextDue: first.nextDue, log: () => {} });
      return { r, values, runner, state: () => (JSON.parse(values.get(STATE)!) as Kept)[r.id]!, items: () => (JSON.parse(values.get(NOTICED)!) as { items: unknown[] }).items };
    };

    it("the marks of its plans go; every other service's, and the first one's memory and notices, stay", async () => {
      const h = await ran();
      expect(h.runner.forgetPlans?.(["94"])).toBe(true);
      expect(h.state().reported).toEqual(['["seen","95"]', '["service","95","7:x"]', "first-key"]);
      expect(h.state().memory).not.toBeNull();
      expect(h.items().length).toBeGreaterThan(0);
    });

    it("a service that was once the first one: the job's memory of its plan and what its checks found go too", async () => {
      const h = await ran();
      expect(h.runner.forgetPlans?.([plan])).toBe(true);
      expect(h.state()).toMatchObject({ memory: null, reported: ['["seen","94"]', '["seen","95"]', '["service","94","7:x"]', '["service","95","7:x"]', "first-key"] });
      expect(h.items()).toEqual([]);
      expect(JSON.parse(h.values.get(HELD)!)).toEqual([]);
    });

    it("a notice held for quiet hours stands only for the services that stay, and one whose item went before goes (review round 62)", async () => {
      const h = await ran();
      const item = (h.items()[0] as { id: string }).id;
      const theirs = { key: '["service","94","7:x"]', kind: "group-meeting", tone: "look" }, first = { key: "first-key", kind: "needs-people", tone: "decision" };
      const held = [{ kind: "needs-decision", at: FRI, item, found: [theirs, first] }, { kind: "needs-decision", at: FRI, item: "an-item-gone-already", found: [first] }];
      h.values.set(HELD, JSON.stringify(held));
      const store: Store = { get: k => h.values.get(k) ?? null, set: (k, v) => { h.values.set(k, v); } };
      const first2 = setup();
      const again = (over: Partial<Store> = {}) => createRunner({ native: first2.fake.native, store: { ...store, ...over }, now: first2.now, notify: first2.notify, nextDue: first2.nextDue, log: () => {} });
      expect(again({ set: (k, v) => { if (k !== HELD) h.values.set(k, v); } }).forgetPlans?.(["94"])).toBe(false);
      expect(again().forgetPlans?.(["94"])).toBe(true);
      expect(JSON.parse(h.values.get(HELD)!)).toEqual([{ ...held[0], found: [first] }]);
      // Nothing of its own went: every held notice whose item is there stays as it was.
      expect(again().forgetPlans?.(["77"])).toBe(true);
      expect(JSON.parse(h.values.get(HELD)!)).toEqual([{ ...held[0], found: [first] }]);
    });

    it("says so when a write of it is lost, or it can't be read back", async () => {
      expect((await ran({ set: () => {} })).runner.forgetPlans?.(["94"])).toBe(false);
      expect((await ran({ strictGet: () => { throw new Error("blocked"); } })).runner.forgetPlans?.(["94"])).toBe(false);
    });
  });

  it("a write-up still being prepared, or whose run still reads, when a service it is made from is forgotten is never kept", async () => {
    const ORG = nov22Capture().organization, FIRST = nov22Capture().service_type_id;
    for (const [service, services, stays] of [["1700", [FIRST, "1700"], false], ["1700", undefined, false], ["1700", [FIRST], true], ["1800", [FIRST, "1700"], true]] as const) {
      for (const when of ["reading", "preparing"] as const) {
        const h = setup({ modelReady: true });
        const r = await h.start(sunday());
        h.runner.forgetAllWriteups();
        let release: (p: Prepared) => void = () => {};
        h.prepare.mockImplementation(() => new Promise<Prepared>(resolve => { release = resolve; }));
        const read = heldCheck();
        h.check.mockImplementationOnce(async () => { await read.gate; return captureAt(h.now()); });
        h.set(at(FRI, 31));
        const running = h.runner.runNow(r.id);
        await vi.waitFor(() => expect(h.check).toHaveBeenCalledTimes(2));
        if (when === "reading") h.runner.forgetService?.(ORG, service);
        read.release();
        await vi.waitFor(() => expect(h.prepare).toHaveBeenCalledTimes(2));
        if (when === "preparing") h.runner.forgetService?.(ORG, service);
        release({ ...WRITTEN, ...(services ? { services } : {}) });
        await running;
        expect(Object.values(h.runner.view().writeups).filter(w => w.kind === "written"), `${when} ${service} ${String(services)}`).toHaveLength(stays ? 1 : 0);
        expect(h.store.get("ozzie.responsibilities.writeups.v1")!.includes("{{person:501}}")).toBe(stays);
      }
    }
  });

  it("a write-up this device didn't let go of is never counted as forgotten, and goes at the next try", async () => {
    const ORG = nov22Capture().organization, KEY = "ozzie.responsibilities.writeups.v1";
    const h = setup({ modelReady: true });
    h.prepare.mockResolvedValue({ ...WRITTEN, services: ["1700"] });
    await h.start(sunday());
    const set = h.store.set.bind(h.store);
    h.store.set = (key, value) => { if (key !== KEY) set(key, value); };
    expect(h.runner.forgetService?.(ORG, "1700")).toBe(false);
    expect(h.store.get(KEY)).toContain("{{person:501}}");
    h.store.set = set;
    expect(h.runner.forgetService?.(ORG, "1700")).toBe(true);
    expect(h.store.get(KEY)).toBe(JSON.stringify({ version: 1, items: [] }));
    // One it can't read just now may still be kept.
    (h.store as { strictGet?: () => string | null }).strictGet = () => { throw new Error("no storage"); };
    expect(h.runner.forgetService?.(ORG, "1700")).toBe(false);
  });

  it("notes the native code a job's AI step was refused with, so a spent allowance is told apart from the run's own limit (review G)", async () => {
    const notes = new StepNotes();
    const step = responsibilityStep("run-1", async () => { throw "daily-limit"; }, notes);
    await expect(step({ task_id: "task-1" } as never, new AbortController().signal)).rejects.toMatchObject({ code: "limit" });
    expect(notes.take("task-1")).toBe("daily-limit");
    // App's prepare hook passes this on: the allowance codes, and only those.
    // The own key's month (contract N5 month-limit) is a spent allowance too, never "couldn't be reached".
    expect(["budget", "daily-limit", "allowance-paused", "month-limit"].every(allowanceSpent)).toBe(true);
    expect(["limit", "egress", "provider-failure", "no-credit", undefined].some(allowanceSpent)).toBe(false);
    expect(readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8")).toMatch(/const native = stepNotes\.take\([^)]*\);[^]*?allowance: allowanceSpent\(native\), noCredit: native === "no-credit"/u);
  });

  it("decides and sends the notice before the write-up is asked for, and a pause during the write-up leaves the check and its notice standing (review H, L14)", async () => {
    const h = setup({ modelReady: true });
    let release: (p: Prepared) => void = () => {};
    // App's hook is called with the run's signal (fourth): a pause aborts the pending write-up.
    h.prepare.mockImplementation(((...args: unknown[]) => new Promise<Prepared>((resolve, reject) => {
      release = resolve; (args[3] as AbortSignal | undefined)?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })) as () => Promise<Prepared>);
    // The first run (start) is told in Ozzie; let its write-up finish.
    const first = h.runner.create(sunday());
    await vi.waitFor(() => expect(h.prepare).toHaveBeenCalledTimes(1));
    release(WRITTEN);
    await first; await h.runner.tick();
    // A scheduled run with something new to decide: the notice goes out while the model step is still waiting.
    h.set("2026-11-20T17:00:00.000Z");
    h.changeTo(decline);
    const run = h.runner.tick();
    await vi.waitFor(() => expect(h.prepare).toHaveBeenCalledTimes(2));
    // The start run is told in Ozzie, so this is the scheduled run's notice, sent before its write-up came back.
    expect(h.notify.mock.calls).toEqual([["needs-decision"]]);
    // Paused while the write-up is pending: the write-up stops; the run ends ok with its counts, and the notice stands.
    const r = h.runner.view().items[0]!;
    await h.runner.pause(r.id);
    await run;
    expect(h.fake.calls.filter(c => c.startsWith("end"))).toEqual(["end ok - 8 1", "end ok - 7 1"]);
    expect(h.runner.view().noticed.find(i => i.trigger === "scheduled")).toMatchObject({ notice: "sent" });
    expect(Object.values(h.runner.view().writeups)).toHaveLength(1);
  });

  it("keeps the last few write-ups of each job, and forgets a job's when it is stopped or the church changes", async () => {
    const h = setup({ modelReady: true });
    h.prepare.mockResolvedValue(WRITTEN);
    const r = await h.start(sunday());
    for (let i = 1; i <= 7; i++) { h.set(at(FRI, 31 * i)); await h.runner.runNow(r.id); }
    const kept = Object.values(h.runner.view().writeups);
    expect(kept).toHaveLength(WRITEUPS_KEPT_PER_JOB);
    // The newest are kept.
    expect(kept.map(w => w.at).sort().at(-1)).toBe(at(FRI, 31 * 7));
    // Once Ozzie says which church it uses, only that church's write-ups are shown, even one written later by a check of
    // another church that was still running, so an id is never filled in with another church's names.
    h.runner.keepWriteupsFor("fictional-other-church");
    expect(h.runner.view().writeups).toEqual({});
    expect(h.store.get("ozzie.responsibilities.writeups.v1")).not.toContain(nov22Capture().organization);
    h.set(at(FRI, 31 * 8));
    await h.runner.runNow(r.id);
    expect(Object.keys(h.runner.view().writeups)).toHaveLength(0);
    h.runner.keepWriteupsFor(nov22Capture().organization);
    expect(Object.keys(h.runner.view().writeups)).toHaveLength(1);
    await h.runner.stop(r.id);
    expect(h.runner.view().writeups).toEqual({});
    expect(h.store.get("ozzie.responsibilities.writeups.v1")).not.toContain(r.id);
  });

  it("says once when a dated responsibility ends as planned", async () => {
    const h = setup();
    await h.start(sunday());
    // Every check through Sunday runs on time.
    for (const slot of ["2026-11-20T17:00:00.000Z", "2026-11-20T22:00:00.000Z", "2026-11-21T12:00:00.000Z", "2026-11-21T17:00:00.000Z", "2026-11-21T22:00:00.000Z", "2026-11-22T12:00:00.000Z"]) {
      h.set(slot);
      await h.runner.tick();
    }
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toHaveLength(7);
    h.set("2026-11-23T05:00:00.000Z");
    await h.runner.tick();
    await h.runner.tick();
    const ended = h.runner.view().noticed.filter(i => i.kind === "ended");
    expect(ended).toHaveLength(1);
    expect(h.runner.view().noticed.some(i => i.kind === "missed")).toBe(false);
    expect(noticedTitle(ended[0]!)).toBe("Keep services covered ended after Sunday, November 22, as planned. Anything still open is on the Services page.");
  });

  it("before saying it ended, says which checks it missed, and doesn't call that “as planned”", async () => {
    const h = setup();
    await h.start(sunday());
    for (const slot of ["2026-11-20T17:00:00.000Z", "2026-11-20T22:00:00.000Z", "2026-11-21T12:00:00.000Z", "2026-11-21T17:00:00.000Z"]) {
      h.set(slot);
      await h.runner.tick();
    }
    // Ozzie isn't running from Saturday afternoon until Monday: 5:00 PM Saturday and 7:00 AM Sunday pass.
    const monday = "2026-11-23T14:00:00.000Z";
    h.set(monday);
    const again = createRunner({ native: h.fake.native, store: h.store, now: () => monday, notify: h.notify });
    again.start({ context: () => h.context, check: h.check, prepare: h.prepare });
    await again.tick();
    const [ended, missed] = again.view().noticed;
    expect(missed).toMatchObject({ kind: "missed", before_end: true, missed_count: 2, scheduled_for: "2026-11-21T22:00:00.000Z", missed_reason: "closed" });
    expect(missed!.ran_at).toBeUndefined();
    expect(noticedTitle(missed!, monday)).toMatch(/^Ozzie wasn't running at .+ and 1 other time, and Keep services covered ended before it could check again\.$/u);
    expect(ended).toMatchObject({ kind: "ended", missed_count: 2 });
    expect(noticedTitle(ended!)).toBe("Keep services covered ended after Sunday, November 22. Anything still open is on the Services page.");
    // Nothing ran after the end.
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start", ...Array(4).fill("begin scheduled")]);
  });

  it("a responsibility a person stopped never says it ended as planned", async () => {
    const h = setup();
    const r = await h.start(sunday());
    await h.runner.stop(r.id);
    h.set("2026-11-23T05:00:00.000Z");
    await h.runner.tick();
    expect(h.runner.view().noticed.filter(i => i.kind === "ended" || i.kind === "missed")).toEqual([]);
  });

  it("seeing it in Ozzie counts as being told", async () => {
    const h = setup();
    await h.start(sunday());
    h.set("2026-11-20T17:00:00.000Z");
    h.changeTo(decline);
    await h.runner.tick();
    expect(h.runner.view().unseen).toBeGreaterThan(0);
    h.runner.markSeen();
    expect(h.runner.view().unseen).toBe(0);
  });
});

describe("something due that can't run never asks to be woken now (no busy loop)", () => {
  it("waiting for Planning Center: the regular tick covers it", async () => {
    const h = setup();
    const r = await h.start(sunday());
    h.context.ready = false;
    h.set("2026-11-20T17:00:00.000Z");
    await h.runner.tick();
    expect(await wakesFromTheNativeTimer(h)).toBe(0);
    expect(h.runner.view().next[r.id]).toBeNull();
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toHaveLength(1);
  });

  it("too soon after the last run: asks again when the store's gap is over", async () => {
    const h = setup();
    h.set("2026-11-20T16:58:00.000Z");
    await h.start(sunday());
    h.set("2026-11-20T17:00:00.000Z");
    await h.runner.tick();
    expect(h.lines).toContain("responsibility: begin refused=too-soon");
    expect(await wakesFromTheNativeTimer(h)).toBe(0);
    expect(h.nextDue).toHaveBeenLastCalledWith(at("2026-11-20T16:58:00.000Z", MIN_GAP_MS / 60_000));
    // Nothing asks the store again before then, however often the page is woken.
    await h.runner.tick();
    expect(h.fake.calls.filter(c => c === "begin scheduled")).toHaveLength(1);
    h.set("2026-11-20T17:03:00.000Z");
    await h.runner.tick();
    expect(h.fake.calls.filter(c => c === "begin scheduled")).toHaveLength(2);
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "found", trigger: "scheduled" });
  });

  it("a run still open (from before a restart): asks again when the store closes it", async () => {
    const h = setup();
    const r = await h.start(sunday());
    h.set("2026-11-20T16:55:00.000Z");
    await h.fake.native.begin(r.id, "manual");
    h.set("2026-11-20T17:00:00.000Z");
    await h.runner.tick();
    expect(h.lines).toContain("responsibility: begin refused=busy");
    expect(await wakesFromTheNativeTimer(h)).toBe(0);
    expect(h.nextDue).toHaveBeenLastCalledWith(at("2026-11-20T16:55:00.000Z", RUN_TIMEOUT_MS / 60_000));
  });

  it("a store that couldn't be read says Ozzie couldn't check, and tries again an hour later", async () => {
    const h = setup();
    h.fake.refuse.always = "unavailable";
    await h.start(sunday());
    const item = h.runner.view().noticed[0]!;
    expect(item).toMatchObject({ kind: "couldnt-check", code: "unavailable", retry_at: at(FRI, RETRY_MS / 60_000), notice: "in-app" });
    expect(noticedTitle(item, FRI)).toMatch(/^Ozzie couldn't check your services at .+ — its list of what to keep an eye on couldn't be read on this Mac\. It will try again at .+\.$/u);
    expect(await wakesFromTheNativeTimer(h)).toBe(0);
    h.fake.refuse.always = null;
    h.set(at(FRI, RETRY_MS / 60_000));
    await h.runner.tick();
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start", "begin start"]);
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "found" });
  });
});

describe("sharing one Planning Center check", () => {
  const briefingAtNoon = () => ({ ...defaultPlan("morning-briefing", FRI, ET), schedule: { time: "12:00", weekdays: [], on_change: false } });
  it("runs due together share one check, and one the app just made", async () => {
    const h = setup();
    await h.start(sunday());
    await h.start(briefingAtNoon());
    expect(h.check).toHaveBeenCalledTimes(1);
    h.set("2026-11-20T17:00:00.000Z");
    await h.runner.tick();
    expect(h.fake.calls.filter(c => c === "begin scheduled")).toHaveLength(2);
    expect(h.check).toHaveBeenCalledTimes(2);
    // The regular Sunday check just read Planning Center; a change it found brings a run that uses the same check.
    h.set("2026-11-20T17:40:00.000Z");
    h.runner.captured(captureAt(h.now(), decline));
    await h.runner.changes([{ id: "x", kind: "need-opened", effect: "worse", urgency: "attention", position: "Greeter", from: 0, to: 1 }]);
    expect(h.fake.calls.at(-2)).toBe("begin change");
    expect(h.check).toHaveBeenCalledTimes(2);
    // Check now always reads again.
    h.set("2026-11-20T17:41:00.000Z");
    h.fake.items.forEach(r => { r.runs = r.runs.map(x => ({ ...x, started_at: at(FRI, -60) })); });
    await h.runner.runNow(h.fake.items[0]!.id);
    expect(h.check).toHaveBeenCalledTimes(3);
  });

  it("after Planning Center asks Ozzie to slow down, no new check starts until that's over", async () => {
    const h = setup();
    await h.start(sunday());
    await h.start(briefingAtNoon());
    h.set("2026-11-20T17:00:00.000Z");
    h.failWith({ "sunday-check": "rate-limited" });
    await h.runner.tick();
    // The first run couldn't finish; the second didn't start a check of its own.
    expect(h.fake.calls.filter(c => c === "begin scheduled")).toHaveLength(1);
    expect(h.check).toHaveBeenCalledTimes(2);
    expect(await wakesFromTheNativeTimer(h)).toBe(0);
    expect(h.nextDue).toHaveBeenLastCalledWith("2026-11-20T17:05:00.000Z");
    h.failWith(null);
    h.set("2026-11-20T17:05:00.000Z");
    await h.runner.tick();
    expect(h.fake.calls.filter(c => c === "begin scheduled")).toHaveLength(2);
    expect(h.check).toHaveBeenCalledTimes(3);
    // A check that came back with a rate-limited read slows the next new check down the same way.
    h.set("2026-11-20T17:30:00.000Z");
    const limited = captureAt(h.now());
    h.runner.captured({ ...limited, reads: limited.reads.map(r => ({ ...r, outcome: "rate-limited" })) });
    const worse: SundayChange = { id: "y", kind: "need-opened", effect: "worse", urgency: "attention", position: "Greeter", from: 0, to: 1 };
    h.set("2026-11-20T17:33:00.000Z");
    await h.runner.changes([worse]);
    expect(h.fake.calls).not.toContain("begin change");
    expect(h.check).toHaveBeenCalledTimes(3);
    h.set("2026-11-20T17:36:00.000Z");
    await h.runner.changes([worse]);
    expect(h.fake.calls).toContain("begin change");
    expect(h.check).toHaveBeenCalledTimes(4);
  });
});

describe("pausing", () => {
  it("Pause everything takes effect at once: the running run ends as cancelled, quietly", async () => {
    const h = setup();
    await h.start(sunday());
    const held = heldCheck();
    h.check.mockImplementationOnce(async () => { await held.gate; return captureAt(h.now()); });
    h.set("2026-11-20T17:00:00.000Z");
    const ticking = h.runner.tick();
    await vi.waitFor(() => expect(h.runner.view().running).not.toBeNull());
    // Resolves while the check is still out: it doesn't wait for the run.
    await h.runner.pauseAll(true);
    await ticking;
    expect(h.fake.calls.slice(-2)).toEqual(["pause-all true", "end failed cancelled 0 0"]);
    expect(h.runner.view().running).toBeNull();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.runner.view().noticed.some(i => i.kind === "couldnt-check")).toBe(false);
    held.release();
  });

  it("from the menu bar too: the running run stops as soon as the page hears", async () => {
    const h = setup();
    const r = await h.start(sunday());
    const held = heldCheck();
    h.check.mockImplementationOnce(async () => { await held.gate; return captureAt(h.now()); });
    h.set("2026-11-20T17:00:00.000Z");
    const ticking = h.runner.tick();
    await vi.waitFor(() => expect(h.runner.view().running).toBe(r.id));
    h.fake.setPausedAll(true);
    await h.runner.pausedElsewhere(true);
    await ticking;
    expect(h.fake.calls.at(-1)).toBe("end failed cancelled 0 0");
    expect(h.runner.view().paused_all).toBe(true);
    held.release();
  });

  it("checks the store again just before a notice: paused meanwhile, nothing is sent", async () => {
    const h = setup();
    await h.start(sunday());
    const held = heldCheck();
    h.check.mockImplementationOnce(async () => { await held.gate; return captureAt(h.now(), decline); });
    h.set("2026-11-20T17:00:00.000Z");
    const ticking = h.runner.tick();
    await vi.waitFor(() => expect(h.check).toHaveBeenCalledTimes(2));
    // Paused from the menu bar; the page hasn't heard yet.
    h.fake.setPausedAll(true);
    held.release();
    await ticking;
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "found", notice: "none" });
  });

  it("a notice held on a plan's own evening is let go once its day has passed (issue 229)", async () => {
    const h = setup({ urgentWithinHours: 1 });
    await h.start(sunday());
    // 11:00 PM on Sunday in New York, the plan's own day.
    h.set("2026-11-23T04:00:00.000Z");
    h.changeTo(decline);
    await h.runner.changes([{ id: "need-increased:x", kind: "need-increased", effect: "worse", urgency: "attention", position: "Greeter", from: 1, to: 2 }]);
    const night = h.runner.view().noticed.find(i => i.trigger === "change")!;
    expect(night.notice).toBe("held");
    h.set("2026-11-23T12:01:00.000Z");
    await h.runner.tick();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.runner.view().noticed.find(i => i.id === night.id)!.notice).toBe("none");
  });

  it("a held notice lasts as long as its plan does now: a later check's own service times say when its last day is over (Codex review 2, M7)", async () => {
    const andMonday = (c: SundayCapture) => {
      decline(c);
      const times = rows(c, "plan_times"), one = times.find(t => t.attributes["time_type"] === "service")!;
      times.push({ ...one, id: "2999999", attributes: { ...one.attributes, starts_at: "2026-11-23T23:00:00Z", ends_at: "2026-11-24T00:30:00Z" } });
    };
    const later = async (first: (c: SundayCapture) => void, then: (c: SundayCapture) => void, movedOn = false) => {
      const h = setup({ urgentWithinHours: 1 });
      await h.start(sunday());
      h.set("2026-11-23T04:00:00.000Z");
      h.changeTo(first);
      await h.runner.changes([{ id: "need-increased:x", kind: "need-increased", effect: "worse", urgency: "attention", position: "Greeter", from: 1, to: 2 }]);
      const night = h.runner.view().noticed.find(i => i.trigger === "change")!;
      expect(night.notice).toBe("held");
      // The Sunday schedule's own check, half an hour later.
      h.runner.captured(captureAt("2026-11-23T04:30:00.000Z", then));
      // Ozzie moves on to the next plan, and reads it, before quiet hours end (Codex review 3, M9).
      if (movedOn) h.runner.captured({ ...captureAt("2026-11-23T05:30:00.000Z"), plan_id: "92909999" });
      h.set("2026-11-23T12:01:00.000Z");
      await h.runner.tick();
      return h.runner.view().noticed.find(i => i.id === night.id)!.notice;
    };
    expect(await later(decline, andMonday)).toBe("sent-later");
    expect(await later(andMonday, decline)).toBe("none");
    expect(await later(andMonday, decline, true)).toBe("none");
    expect(await later(andMonday, andMonday, true)).toBe("sent-later");
    // What its own last check read as put right stays so, too.
    expect(await later(andMonday, c => { andMonday(c); rows(c, "team_members").find(m => m.id === "401")!.attributes.status = "C";
      rows(c, "needed_positions").find(n => n.attributes.team_position_name === "Greeter")!.attributes.quantity = 1; }, true)).toBe("none");
  });

  it("the last check of a plan Ozzie moved on from is said to be held while a notice is about it, for its names to be masked, and not after (Codex review 4, H2)", async () => {
    const h = setup({ urgentWithinHours: 1 });
    await h.start(sunday());
    h.set("2026-11-21T04:00:00.000Z");
    h.changeTo(decline);
    await h.runner.changes([{ id: "need-increased:x", kind: "need-increased", effect: "worse", urgency: "attention", position: "Greeter", from: 1, to: 2 }]);
    const own = h.runner.held().at(-1)!, next = { ...captureAt("2026-11-21T05:30:00.000Z"), plan_id: "92909999" };
    h.runner.captured(next);
    expect(h.runner.held()).toEqual([own, next]);
    h.set("2026-11-21T12:01:00.000Z");
    await h.runner.tick();
    const after = { ...captureAt("2026-11-21T12:05:00.000Z"), plan_id: "92909999" };
    h.runner.captured(after);
    expect(h.runner.held()).toEqual([after]);
  });

  it("a held notice whose plan lost its last day after midnight never comes back with a restart, and one 0.18.1 held goes by what is kept of its plan (Codex review 4, M9 and M10)", async () => {
    const HELD = "ozzie.responsibilities.held.v1";
    const andMonday = (c: SundayCapture) => {
      decline(c);
      const times = rows(c, "plan_times"), one = times.find(t => t.attributes["time_type"] === "service")!;
      times.push({ ...one, id: "2999999", attributes: { ...one.attributes, starts_at: "2026-11-23T23:00:00Z", ends_at: "2026-11-24T00:30:00Z" } });
    };
    const restarted = async (legacy: boolean, dayKept?: RunnerContext["dayKept"], corrected = false) => {
      const h = setup({ urgentWithinHours: 1 });
      await h.start(sunday());
      h.set("2026-11-23T04:00:00.000Z");
      h.changeTo(andMonday);
      await h.runner.changes([{ id: "need-increased:x", kind: "need-increased", effect: "worse", urgency: "attention", position: "Greeter", from: 1, to: 2 }]);
      const night = h.runner.view().noticed.find(i => i.trigger === "change")!;
      expect(night.notice).toBe("held");
      // Past Sunday's midnight in New York, Monday's start is taken off in Planning Center.
      h.set("2026-11-23T05:30:00.000Z");
      if (corrected) h.runner.captured(captureAt("2026-11-23T05:30:00.000Z", decline));
      const kept = JSON.parse(h.store.get(HELD)!) as Record<string, unknown>[];
      expect(kept).toHaveLength(1);
      if (legacy) { delete kept[0]!["day"]; h.store.set(HELD, JSON.stringify(kept)); }
      const again = createRunner({ native: h.fake.native, store: h.store, now: h.now, notify: h.notify, nextDue: h.nextDue });
      again.start({ context: () => ({ ...h.context, ...(dayKept ? { dayKept } : {}) }), check: h.check, prepare: h.prepare });
      h.set("2026-11-23T12:01:00.000Z");
      await again.tick();
      return again.view().noticed.find(i => i.id === night.id)!.notice;
    };
    expect(await restarted(false)).toBe("sent-later");
    expect(await restarted(false, undefined, true)).toBe("none");
    // Held by 0.18.1: its plan still has Monday, had Sunday alone, isn't watched any more, or nothing places it.
    expect(await restarted(true, () => ({ sort_date: "2026-11-22T09:00:00Z", times: ["2026-11-23T23:00:00Z"] }))).toBe("sent-later");
    expect(await restarted(true, () => ({ sort_date: "2026-11-22T09:00:00Z", times: [] }))).toBe("none");
    expect(await restarted(true, () => null)).toBe("none");
    expect(await restarted(true, () => ({ sort_date: null, times: [] }))).toBe("sent-later");
  });

  it("a held notice is rechecked when quiet hours end: a decline a newer check reads as restored brings no notice", async () => {
    const h = setup({ urgentWithinHours: 1 });
    await h.start(sunday());
    // 11:00 PM Friday in New York: a decline brings the Sunday check sooner; its notice waits for quiet hours.
    h.set("2026-11-21T04:00:00.000Z");
    h.changeTo(decline);
    await h.runner.changes([{ id: "need-increased:x", kind: "need-increased", effect: "worse", urgency: "attention", position: "Greeter", from: 1, to: 2 }]);
    const night = h.runner.view().noticed.find(i => i.trigger === "change")!;
    expect(night.notice).toBe("held");
    // 6:30 AM: the regular Sunday check reads it restored (no new read is needed when quiet hours end).
    h.changeTo(undefined);
    h.set("2026-11-21T11:30:00.000Z");
    h.runner.captured(captureAt(h.now()));
    h.set("2026-11-21T12:01:00.000Z");
    await h.runner.tick();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.runner.view().noticed.find(i => i.id === night.id)!.notice).toBe("none");
  });

  it("a held notice whose cause still holds in the latest saved check goes out once when quiet hours end", async () => {
    const h = setup({ urgentWithinHours: 1 });
    await h.start(sunday());
    h.set("2026-11-21T04:00:00.000Z");
    h.changeTo(decline);
    await h.runner.changes([{ id: "need-increased:x", kind: "need-increased", effect: "worse", urgency: "attention", position: "Greeter", from: 1, to: 2 }]);
    const night = h.runner.view().noticed.find(i => i.trigger === "change")!;
    h.set("2026-11-21T12:01:00.000Z");
    await h.runner.tick();
    expect(h.notify.mock.calls).toEqual([["needs-decision"]]);
    expect(h.runner.view().noticed.find(i => i.id === night.id)!.notice).toBe("sent-later");
  });

  it("a held 'couldn't check' is dropped when a later check of the same job finished", async () => {
    const h = setup();
    await h.start(sunday());
    h.set("2026-11-21T04:00:00.000Z");
    h.failWith("network");
    await h.runner.changes([{ id: "need-opened:x", kind: "need-opened", effect: "worse", urgency: "attention", position: "Greeter", from: 0, to: 1 }]);
    const failed = h.runner.view().noticed[0]!;
    expect(failed).toMatchObject({ kind: "couldnt-check", notice: "held" });
    // Its retry an hour later finishes, still in quiet hours.
    h.failWith(null);
    h.set("2026-11-21T05:00:00.000Z");
    await h.runner.tick();
    expect(h.runner.view().noticed[0]!.kind).toBe("found");
    h.set("2026-11-21T12:01:00.000Z");
    await h.runner.tick();
    expect((h.notify.mock.calls as unknown[][]).filter(([k]) => k === "couldnt-check")).toEqual([]);
    expect(h.runner.view().noticed.find(i => i.id === failed.id)!.notice).toBe("none");
  });

  it("drops a notice held for quiet hours, as the regular Sunday check's pause does", async () => {
    const h = setup();
    await h.start({ ...defaultPlan("morning-briefing", FRI, ET), schedule: { time: "06:00", weekdays: [], on_change: false } });
    h.set("2026-11-21T11:00:00.000Z");
    await h.runner.tick();
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "briefing", notice: "held" });
    await h.runner.pauseAll(true);
    expect(h.runner.view().noticed[0]!.notice).toBe("none");
    await h.runner.pauseAll(false);
    h.set("2026-11-21T12:01:00.000Z");
    await h.runner.tick();
    expect(h.notify).not.toHaveBeenCalled();
  });
});

describe("the settled briefing defaults (owner decision, October 26)", () => {
  const THU = "2026-11-19T15:00:00.000Z";
  const worse: SundayChange = { id: "need-opened:x", kind: "need-opened", effect: "worse", urgency: "attention", position: "Greeter", from: 0, to: 1 };

  it("moves a saved briefing still on the earlier 6:45 every-day default to 7:00 AM on weekdays, once", async () => {
    const h = setup();
    const r = await h.start({ ...defaultPlan("morning-briefing", FRI, ET), schedule: { time: "06:45", weekdays: [], on_change: false } });
    expect(h.fake.items.find(x => x.id === r.id)!.schedule).toEqual({ time: "07:00", weekdays: [1, 2, 3, 4, 5], on_change: false });
    expect(h.lines).toContain("responsibility: settled defaults template=morning-briefing");
    // A person who then picks 6:45 every day keeps it.
    await h.runner.edit(r.id, { ...defaultPlan("morning-briefing", FRI, ET), schedule: { time: "06:45", weekdays: [], on_change: false } });
    await h.runner.tick();
    expect(h.fake.items.find(x => x.id === r.id)!.schedule).toMatchObject({ time: "06:45", weekdays: [] });
    // Anything a person chose is never moved.
    const other = setup();
    const own = await other.start({ ...defaultPlan("morning-briefing", FRI, ET), schedule: { time: "06:30", weekdays: [], on_change: false } });
    expect(other.fake.items.find(x => x.id === own.id)!.schedule.time).toBe("06:30");
  });

  it("Thursday's briefing includes the full Sunday Ready brief; Friday's doesn't", async () => {
    const h = setup();
    h.set(THU);
    await h.start(defaultPlan("morning-briefing", THU, ET));
    const thursday = h.runner.view().noticed[0]!;
    expect(thursday).toMatchObject({ kind: "briefing", sunday_ready: true });
    expect(noticedTitle(thursday, THU)).toBe("Your morning briefing is ready. Today it includes the full “Ready for Sunday” brief.");
    h.set("2026-11-20T12:00:00.000Z"); // Friday 7:00 AM in New York
    await h.runner.tick();
    const friday = h.runner.view().noticed[0]!;
    expect(friday).toMatchObject({ kind: "briefing", trigger: "scheduled" });
    expect(friday.sunday_ready).toBeUndefined();
  });

  it("what came up overnight is labelled Overnight and brought into the morning briefing, not sent as its own notice", async () => {
    const h = setup({ urgentWithinHours: 1 });
    h.set(THU);
    await h.start(sunday());
    await h.start(defaultPlan("morning-briefing", THU, ET));
    // 11:00 PM Thursday in New York: quiet hours. A decline brings the Sunday check sooner.
    h.set("2026-11-20T04:00:00.000Z");
    h.changeTo(decline);
    await h.runner.changes([worse]);
    const night = h.runner.view().noticed.find(i => i.trigger === "change")!;
    expect(night).toMatchObject({ kind: "found", overnight: true, notice: "held" });
    expect(h.notify).not.toHaveBeenCalled();
    // 7:00 AM Friday: the briefing runs and brings it in. One notice, the briefing's.
    h.set("2026-11-20T12:00:00.000Z");
    await h.runner.tick();
    expect(h.notify.mock.calls).toEqual([["briefing-ready"]]);
    expect(h.runner.view().noticed.find(i => i.id === night.id)!.notice).toBe("in-briefing");
    const briefing = h.runner.view().noticed.find(i => i.kind === "briefing" && i.trigger === "scheduled")!;
    expect(briefing.overnight_count).toBe(1);
    expect(noticedTitle(briefing, "2026-11-20T12:00:00.000Z")).toBe("Your morning briefing is ready. One thing came up overnight; it's marked Overnight.");
  });
});

describe("the person's Church rules on notices", () => {
  const briefingRule: FeedbackEntry = { type: "urgency", id: "u", kind: "needs-people", at: FRI, level: "briefing" };
  const rightAway: FeedbackEntry = { type: "urgency", id: "r", kind: "needs-people", at: FRI, level: "right-away" };
  const rulesWith = (feedback: FeedbackEntry[]) => ({ sundayLeads: [], checkInAfterSundaysInARow: 3, feedback });

  it("Put this in the briefing: open roles that get worse show in Ozzie but bring no notice", async () => {
    const h = setup({ rules: rulesWith([briefingRule]) });
    await h.start(sunday());
    h.set("2026-11-20T17:00:00.000Z");
    h.changeTo(decline);
    await h.runner.tick();
    expect(h.notify).not.toHaveBeenCalled();
    const item = h.runner.view().noticed[0]!;
    expect(item).toMatchObject({ kind: "found", notice: "briefing" });
    expect(noticedChanges(item, names)).toContain("Avery Brightwater declined Greeter after confirming.");
  });

  it("Put this in the briefing: the morning briefing lists what the person keeps for it", async () => {
    const h = setup({ granted: ["services", "operations"], rules: rulesWith([briefingRule, { type: "urgency", id: "f", kind: "unowned-overdue", at: FRI, level: "briefing" }]) });
    await h.start(defaultPlan("morning-briefing", FRI, ET));
    const item = h.runner.view().noticed[0]!;
    expect(item).toMatchObject({ kind: "briefing", kept: [{ kind: "needs-people", count: 2 }, { kind: "unowned-overdue", count: 1 }] });
    expect(noticedTitle(item, FRI)).toBe("Your morning briefing is ready. It includes 3 things your Church rules keep for the briefing.");
    expect(keptLines(item)).toEqual(["Open roles: 2", "Follow-ups without an owner: 1"]);
    // Nothing kept for it: nothing extra to list.
    const plain = setup();
    await plain.start(defaultPlan("morning-briefing", FRI, ET));
    expect(plain.runner.view().noticed[0]!.kept).toBeUndefined();
    expect(keptLines(plain.runner.view().noticed[0]!)).toEqual([]);
  });

  it("Always tell me right away: quiet hours still hold it, unless the person let urgent notices through", async () => {
    for (const [urgentDuringQuiet, expected] of [[false, "held"], [true, "sent"]] as const) {
      const h = setup({ rules: rulesWith([rightAway]), urgentWithinHours: 1, urgentDuringQuiet });
      await h.start(sunday());
      h.set("2026-11-21T04:00:00.000Z"); // 11:00 PM Friday in New York
      h.changeTo(decline);
      await h.runner.changes([{ id: "need-increased:x", kind: "need-increased", effect: "worse", urgency: "attention", position: "Greeter", from: 1, to: 2 }]);
      expect(h.runner.view().noticed.find(i => i.trigger === "change")!.notice).toBe(expected);
      expect(h.notify).toHaveBeenCalledTimes(expected === "sent" ? 1 : 0);
    }
    // Without the rule, a change outside the church's urgent window waits, even with urgent notices let through.
    const h = setup({ urgentWithinHours: 1, urgentDuringQuiet: true });
    await h.start(sunday());
    h.set("2026-11-21T04:00:00.000Z");
    h.changeTo(decline);
    await h.runner.changes([{ id: "need-increased:x", kind: "need-increased", effect: "worse", urgency: "attention", position: "Greeter", from: 1, to: 2 }]);
    expect(h.runner.view().noticed.find(i => i.trigger === "change")!.notice).toBe("held");
  });
});

describe("Worth a look never sends a notice", () => {
  /** The same Sunday before the group's meeting or the room's bookings were in Planning Center. */
  const empty = (collection: string) => (c: SundayCapture) => {
    for (const r of c.reads.filter(x => x.collection === collection)) r.body = { data: [], meta: { count: 0, total_count: 0 } };
  };

  it("Worth a look never sends a notice: a new group meeting clash shows in Ozzie as Worth a look", async () => {
    const h = setup({ granted: ["services", "operations"] });
    h.changeTo(empty("groups_group_events"));
    await h.start(defaultPlan("group-night-clashes", FRI, ET));
    expect(h.runner.view().noticed[0]!.findings).toEqual({ groups: 0 });
    // Wednesday 9:00 AM: the group now meets while someone serves.
    h.changeTo(undefined);
    h.set("2026-11-25T14:00:00.000Z");
    await h.runner.tick();
    const item = h.runner.view().noticed[0]!;
    expect(item).toMatchObject({ kind: "found", trigger: "scheduled", findings: { groups: 1 }, notice: "none" });
    expect(noticedBadge(item)).toEqual({ label: "Worth a look", tone: "look" });
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("Worth a look never sends a notice: a new room overlap no room rule confirms shows in Ozzie, unless the person asked to hear right away", async () => {
    for (const told of [false, true]) {
      const rightAway: FeedbackEntry[] = told ? [{ type: "urgency", id: "r", kind: "room-overlap", at: FRI, level: "right-away" }] : [];
      const h = setup({ granted: ["services", "operations"], rules: { sundayLeads: [], checkInAfterSundaysInARow: 3, feedback: rightAway } });
      h.changeTo(empty("calendar_resource_bookings"));
      await h.start(defaultPlan("watch-room-bookings", FRI, ET));
      // Thursday 9:00 AM: two bookings now overlap.
      h.changeTo(undefined);
      h.set("2026-11-26T14:00:00.000Z");
      await h.runner.tick();
      const item = h.runner.view().noticed[0]!;
      expect(item).toMatchObject({ kind: "found", trigger: "scheduled", findings: { rooms_uncertain: 1 }, notice: told ? "sent" : "none" });
      // "Always tell me right away" is the person's own rule: it tells them, and never makes an uncertain overlap urgent.
      expect(h.notify.mock.calls).toEqual(told ? [["needs-decision"]] : []);
    }
  });
});

describe("whose clock", () => {
  it("each responsibility keeps the zone it was confirmed in; one from before zones were kept keeps the zone at launch", async () => {
    const h = setup();
    await h.start(defaultPlan("keep-sunday-covered", FRI, "America/Chicago"));
    // Friday 12:00 in Chicago, not in New York.
    expect(h.nextDue).toHaveBeenLastCalledWith("2026-11-20T18:00:00.000Z");
    h.fake.items[0]!.zone = null;
    // The church's zone becomes known mid-session; the zone-less one stays on the zone it had at launch.
    h.context.zone = "America/Los_Angeles";
    await h.runner.refresh();
    expect(h.nextDue).toHaveBeenLastCalledWith("2026-11-20T17:00:00.000Z");
  });
});

describe("a run the store closed as interrupted", () => {
  it("says Ozzie couldn't check, once, and tries again later", async () => {
    const h = setup();
    await h.start(sunday());
    // As if Ozzie had closed while it ran: the store closed it as interrupted.
    Object.assign(h.fake.items[0]!.runs[0]!, { outcome: "interrupted", code: "interrupted", ended_at: at(FRI, 10) });
    h.set(at(FRI, 15));
    await h.runner.tick();
    await h.runner.tick();
    const items = h.runner.view().noticed.filter(i => i.code === "interrupted");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "couldnt-check", retry_at: at(FRI, 75), scheduled_for: FRI });
    expect(noticedTitle(items[0]!, FRI)).toMatch(/— it was cut off before it finished\. It will try again at .+\.$/u);
    h.set(at(FRI, 75));
    await h.runner.tick();
    expect(h.fake.calls.filter(c => c.startsWith("begin")).at(-1)).toBe("begin retry");
  });
});

describe("the native bridge", () => {
  it("sends only a plan's fixed fields and reads refusals as closed codes", async () => {
    const { invoke, log } = fakeInvoke(() => ({ paused_all: false, items: [] }));
    const native = nativeResponsibilities(invoke);
    await native.create({ ...sunday(), note: "Avery" } as unknown as Plan);
    await native.begin("id", "catch-up");
    await native.end("id", "run", "failed", "provider-failure", 0, 0);
    expect(log.map(([c]) => c)).toEqual(["responsibility_create", "responsibility_run_begin", "responsibility_run_end"]);
    expect(Object.keys(log[0]![1].plan as object).sort()).toEqual(["lifetime", "limits", "report", "schedule", "template", "zone"]);
    expect(log[2]![1]).toEqual({ id: "id", runId: "run", outcome: "failed", code: "provider-failure", noticed: 0, drafts: 0 });
    expect(refusalOf("too-soon")).toBe("too-soon");
    expect(refusalOf("Planning Center said no")).toBe("unavailable");
  });

  it("pays each AI step from the run's grant, through responsibility_agent_step", async () => {
    const { invoke, log } = fakeInvoke(command => { if (command === "responsibility_agent_step") throw "limit"; });
    const step = responsibilityStep("run-1", invoke);
    const request = { task_id: "t", messages: [], tools: [], max_tokens: 10 };
    await expect(step(request, new AbortController().signal)).rejects.toMatchObject({ code: "limit" });
    expect(log).toEqual([["responsibility_agent_step", { runId: "run-1", request }]]);
    await expect(step(request, AbortSignal.abort())).rejects.toBeInstanceOf(StepFailure);
  });
});

describe("one change, one notice: the regular Sunday check and Keep Sunday covered together", () => {
  /** Both controllers wired as App.tsx wires them, on one clock, each with its own notice. */
  function together(start: string, over: Partial<RunnerContext> = {}, sundayStore = memoryStore()) {
    let now = start;
    let change: ((c: SundayCapture) => void) | undefined;
    /** Keep Sunday covered's own check fails (and so it can't share the regular check's). */
    let runnerCheckFails = false;
    const clock = () => now;
    const fake = fakeStore(clock);
    const sundayNotice = vi.fn(async () => {});
    const runnerNotice = vi.fn(async (kind: string) => { void kind; });
    const context: RunnerContext = {
      ready: true, granted: ["services"], rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 }, zone: ET, macZone: ET,
      quiet: DEFAULT_QUIET_HOURS, urgentWithinHours: 48, modelReady: false, ...over,
    };
    const proactive = createProactive({
      store: sundayStore, now: clock, timeZone: () => ET, check: async () => captureAt(now, change), notify: sundayNotice, problem: sundayProblem,
      timers: { setInterval: () => 0, clearInterval: () => {} },
    });
    const runner = createRunner({ native: fake.native, store: memoryStore(), now: clock, notify: runnerNotice });
    const settings = { clientId: "fictional-client", organization: "1001", serviceTypeId: "1500", planId: nov22Capture().plan_id };
    const status = { state: "connected", organization: "1001", checked_at_ms: null, source: "", problem: null } as const;
    proactive.start({
      context: () => ({ settings, rules: context.rules, status }), onStatus: () => {},
      onCapture: c => { if (!runnerCheckFails) runner.captured(c); }, onChanges: handChanges(runner),
    });
    runner.start({
      context: () => context, check: () => runnerCheckFails ? Promise.reject("network") : proactive.checkNow("automatic"), prepare: async () => null,
    });
    const regular = () => proactive.view().history.find(e => e.kind === "changes");
    return {
      proactive, runner, fake, context, regular,
      set: (iso: string) => { now = iso; },
      changeTo: (f?: (c: SundayCapture) => void) => { change = f; },
      failRunnerChecks: () => { runnerCheckFails = true; },
      /** Every notice either one sent. */
      notices: () => [...sundayNotice.mock.calls.map(() => "sunday-attention"), ...runnerNotice.mock.calls.map(([k]) => k)],
      /** One regular check, then whatever it handed to Keep Sunday covered, until its notice is decided. */
      check: async () => {
        await proactive.tick();
        await runner.tick();
        await vi.waitFor(() => expect(regular()?.notice).not.toBe("handed"));
      },
    };
  }
  const settle = async (h: ReturnType<typeof together>) => { await h.proactive.tick(); await h.runner.tick(); };

  it("with Keep Sunday covered active for this Sunday, its run sends the one notice; the regular check sends none", async () => {
    const h = together(FRI);
    await settle(h);
    await h.runner.create(sunday());
    await h.runner.tick();
    expect(h.notices()).toEqual([]);
    h.set("2026-11-20T16:00:00.000Z");
    h.changeTo(decline);
    await h.check();
    expect(h.notices()).toEqual(["needs-decision"]);
    expect(h.regular()).toMatchObject({ trigger: "scheduled", notice: "responsibility" });
    const item = h.runner.view().noticed.find(i => i.trigger === "change")!;
    expect(item).toMatchObject({ kind: "found", notice: "sent", check: { plan_id: nov22Capture().plan_id } });
    expect(noticedChanges(item, names)).toContain("Avery Brightwater declined Greeter after confirming.");
  });

  it("changes a check while Ozzie was closed found go to Keep Sunday covered once, at the next check, with no second notice", async () => {
    const store = memoryStore();
    const h = together(FRI, {}, store);
    await settle(h);
    await h.runner.create(sunday());
    await h.runner.tick();
    const handed = vi.spyOn(h.runner, "changes");
    // A check while Ozzie was closed (engine/closed-run.ts) at 4 PM finds the decline, sends its notice, and leaves the
    // changes waiting; the page takes up what it wrote (reloadWhenStored).
    const closed = "2026-11-20T16:00:00.000Z";
    const values = Object.fromEntries([PC_KEYS.schedule, PC_KEYS.history, PC_KEYS.memory].map(k => [k, store.get(k)]));
    const run = runOf({ device: "iphone", values: { ...values, "ozzie.settings.v1": JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "1500", planId: nov22Capture().plan_id }) },
      now: closed, timeZone: ET, church: "1001", startedAt: closed, delivered: ["sent"],
      reads: [{ serviceTypeId: "1500", planId: nov22Capture().plan_id, main: true, capture: captureAt(closed, decline) }] });
    for (const [k, v] of Object.entries(run.writes)) store.set(k, v);
    expect(JSON.parse(store.get(WAITING_KEY)!).entries).toEqual([expect.objectContaining({ told: true })]);
    h.proactive.reload();
    expect(h.proactive.view().history[0]).toMatchObject({ kind: "changes", trigger: "closed", notice: "sent" });

    // An extra check someone asks for hands nothing on.
    h.set("2026-11-20T16:20:00.000Z");
    h.changeTo(decline);
    await h.proactive.checkNow("manual");
    expect(handed).not.toHaveBeenCalled();
    // The next check on its own hands them on, once: Keep Sunday covered runs for them and sends no second notice.
    h.set("2026-11-20T17:30:00.000Z");
    await h.proactive.tick();
    await vi.waitFor(() => expect(handed).toHaveBeenCalledTimes(1));
    expect(handed.mock.calls[0]![1]).toEqual({ plan_id: nov22Capture().plan_id, notice: false, told: true });
    await h.runner.tick();
    await vi.waitFor(() => expect(h.runner.view().noticed.find(i => i.trigger === "change")).toBeDefined());
    expect(h.runner.view().noticed.find(i => i.trigger === "change")).toMatchObject({ notice: "none" });
    expect(h.notices()).toEqual([]);
    expect(JSON.parse(store.get(WAITING_KEY)!).entries).toEqual([]);
    // Opened again later: nothing is handed twice.
    const again = createProactive({ store, now: () => "2026-11-20T19:00:00.000Z", timeZone: () => ET, check: async () => captureAt("2026-11-20T19:00:00.000Z", decline),
      notify: vi.fn(async () => {}), problem: sundayProblem, timers: { setInterval: () => 0, clearInterval: () => {} } });
    const onChanges = vi.fn(async () => false);
    again.start({ context: () => ({ settings: { clientId: "", organization: "1001", serviceTypeId: "1500", planId: nov22Capture().plan_id }, rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 },
      status: { state: "connected", organization: "1001", checked_at_ms: null, source: "", problem: null } }), onStatus: () => {}, onCapture: () => {}, onChanges });
    await again.checkNow("automatic");
    expect(onChanges).not.toHaveBeenCalled();
  });

  it("changes a closed check couldn't tell of (no notice shown) are handed on as untold, so the job's own notice goes", async () => {
    const store = memoryStore();
    const h = together(FRI, {}, store);
    await settle(h);
    await h.runner.create(sunday());
    await h.runner.tick();
    const closed = "2026-11-20T16:00:00.000Z";
    const values = Object.fromEntries([PC_KEYS.schedule, PC_KEYS.history, PC_KEYS.memory].map(k => [k, store.get(k)]));
    const run = runOf({ device: "iphone", values: { ...values, "ozzie.settings.v1": JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "1500", planId: nov22Capture().plan_id }) },
      now: closed, timeZone: ET, church: "1001", startedAt: closed, delivered: ["unavailable"],
      reads: [{ serviceTypeId: "1500", planId: nov22Capture().plan_id, main: true, capture: captureAt(closed, decline) }] });
    for (const [k, v] of Object.entries(run.writes)) store.set(k, v);
    h.proactive.reload();
    h.set("2026-11-20T17:30:00.000Z");
    h.changeTo(decline);
    await h.proactive.tick();
    await h.runner.tick();
    await vi.waitFor(() => expect(h.runner.view().noticed.find(i => i.trigger === "change")?.notice).toBe("sent"));
    expect(h.notices()).toEqual(["needs-decision"]);
  });

  it("without a responsibility, the regular check sends its notice as before, straight away", async () => {
    const h = together(FRI);
    await settle(h);
    h.set("2026-11-20T16:00:00.000Z");
    h.changeTo(decline);
    await h.proactive.tick();
    expect(h.regular()).toMatchObject({ notice: "sent" });
    expect(h.notices()).toEqual(["sunday-attention"]);
  });

  it("Keep Sunday covered paused: the regular check sends its notice", async () => {
    const h = together(FRI);
    await settle(h);
    const r = await h.runner.create(sunday());
    await h.runner.tick();
    await h.runner.pause(r.id);
    h.set("2026-11-20T16:00:00.000Z");
    h.changeTo(decline);
    await h.check();
    expect(h.regular()).toMatchObject({ notice: "sent" });
    expect(h.notices()).toEqual(["sunday-attention"]);
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start"]);
  });

  it("Keep Sunday covered over its limit for the day: the regular check's notice goes out instead", async () => {
    const h = together(FRI);
    await settle(h);
    await h.runner.create(sunday());
    await h.runner.tick();
    h.fake.refuse.always = "checks-limit";
    h.set("2026-11-20T16:00:00.000Z");
    h.changeTo(decline);
    await h.check();
    expect(h.fake.calls.filter(c => c.startsWith("begin"))).toEqual(["begin start", "begin change"]);
    expect(h.regular()).toMatchObject({ notice: "sent" });
    expect(h.notices()).toEqual(["sunday-attention"]);
  });

  it("Keep Sunday covered's run failed: the regular check's notice is the one notice; the failure shows in Ozzie", async () => {
    const h = together(FRI);
    await settle(h);
    await h.runner.create(sunday());
    await h.runner.tick();
    h.failRunnerChecks();
    h.set("2026-11-20T16:00:00.000Z");
    h.changeTo(decline);
    await h.check();
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "couldnt-check", trigger: "change", code: "provider-failure", notice: "none" });
    expect(h.regular()).toMatchObject({ notice: "sent" });
    expect(h.notices()).toEqual(["sunday-attention"]);
  });

  it("Keep Sunday covered couldn't start (its store unreadable): the regular check's notice is the one notice", async () => {
    const h = together(FRI);
    await settle(h);
    await h.runner.create(sunday());
    await h.runner.tick();
    h.fake.refuse.next = "unavailable";
    h.set("2026-11-20T16:00:00.000Z");
    h.changeTo(decline);
    await h.check();
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "couldnt-check", trigger: "change", code: "unavailable", notice: "none" });
    expect(h.regular()).toMatchObject({ notice: "sent" });
    expect(h.notices()).toEqual(["sunday-attention"]);
  });

  it("a later failure with nothing handed over still says Ozzie couldn't check, as before", async () => {
    const h = setup();
    await h.start(sunday());
    h.failWith("network");
    h.set(at(FRI, 45));
    await h.runner.changes([{ id: "need-opened:x", kind: "need-opened", effect: "worse", urgency: "attention", position: "Greeter", from: 0, to: 1 }]);
    expect(h.runner.view().noticed[0]).toMatchObject({ kind: "couldnt-check", trigger: "change", notice: "sent" });
    expect(h.notify.mock.calls).toEqual([["couldnt-check"]]);
  });

  it("during quiet hours the one notice waits, and goes out once when they end", async () => {
    // Thursday 9:30 PM in New York: quiet hours.
    const h = together("2026-11-20T02:30:00.000Z");
    await settle(h);
    await h.runner.create(defaultPlan("keep-sunday-covered", "2026-11-20T02:30:00.000Z", ET));
    await h.runner.tick();
    h.set("2026-11-20T03:30:00.000Z");
    h.changeTo(decline);
    await h.check();
    expect(h.notices()).toEqual([]);
    expect(h.regular()).toMatchObject({ notice: "responsibility" });
    expect(h.runner.view().noticed.find(i => i.trigger === "change")).toMatchObject({ notice: "held", overnight: true });
    expect(h.proactive.view().schedule.held).toBeNull();
    // 7:01 AM Friday.
    h.set("2026-11-20T12:01:00.000Z");
    await settle(h);
    await settle(h);
    expect(h.notices()).toEqual(["needs-decision"]);
  });

  it("with a morning briefing, what came up overnight is folded into it: still one notice", async () => {
    const h = together("2026-11-20T02:30:00.000Z");
    await settle(h);
    await h.runner.create(defaultPlan("keep-sunday-covered", "2026-11-20T02:30:00.000Z", ET));
    await h.runner.create(defaultPlan("morning-briefing", "2026-11-20T02:30:00.000Z", ET));
    await h.runner.tick();
    h.set("2026-11-20T03:30:00.000Z");
    h.changeTo(decline);
    await h.check();
    expect(h.notices()).toEqual([]);
    h.set("2026-11-20T12:01:00.000Z");
    await settle(h);
    await settle(h);
    expect(h.notices()).toEqual(["briefing-ready"]);
    expect(h.runner.view().noticed.find(i => i.trigger === "change")!.notice).toBe("in-briefing");
  });

  it("Put this in the briefing: neither one sends a notice", async () => {
    const h = together(FRI, { rules: { sundayLeads: [], checkInAfterSundaysInARow: 3, feedback: [{ type: "urgency", id: "u", kind: "needs-people", at: FRI, level: "briefing" }] } });
    await settle(h);
    await h.runner.create(sunday());
    await h.runner.tick();
    h.set("2026-11-20T16:00:00.000Z");
    h.changeTo(decline);
    await h.check();
    expect(h.regular()).toMatchObject({ notice: "briefing" });
    expect(h.runner.view().noticed.find(i => i.trigger === "change")).toMatchObject({ notice: "briefing" });
    expect(h.notices()).toEqual([]);
  });
});

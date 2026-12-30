// A check while Ozzie is closed, on a phone (docs/planning/mobile-checks-while-closed.md 2.1, slice 3): what to read, and
// what the page's own Keeping watch would have kept, listed and told of what was read. Native code (core/native-auth
// closed_run.rs) does the reading and the writing; this does the deciding, with the page's own pure code only, so a check
// while Ozzie is closed and a check on the page can never come to different answers. Two entries, each JSON text in and
// out: `closedPlan` (which plans to read, and with what) and `closedRun` (what a run comes to). The time is only ever the
// one it is given; nothing here keeps state between calls.
import { checkDigest } from "../src/check-digest.js";
import { noticeDayOf } from "../src/day-phrases.js";
import {
  compareCheck, forChurch, historyText, keptChecks, keptSchedule, keptText, keyOf, loadPrefs, macOnlyFor, noticeStep, PC_KEYS, readHistory, scheduleText,
  stillNotifying, validSchedule, WAITING_KEY, waitingOf, waitingText, ranOutOfTime, withEntry, type HistoryEntry, type KeptChecks, type KeyValueStore, type WaitingChanges,
} from "../src/check-compare.js";
import { keptTriggers } from "../src/ledger-triggers.js";
import { rulesOf, settingsOf, SETTINGS, RULES } from "../src/stored-values.js";
import { RULES_BY_CHURCH, rulesByChurchOf, rulesInUse } from "../src/rules-in-use.js";
import { alsoWatched } from "../src/watched-services.js";
import { WATCHED_DAY, watchedDayOf } from "../src/watched-day.js";
import { checkDay, dayOver, movedTo, passedDay, planLocalDate, type WatchedPlan } from "../src/move-on.js";
import { parsePlan } from "../src/plan-option.js";
import { holdsDayRooms } from "../src/services-merge.js";
import { sundayProblem } from "../src/sunday-problem.js";
import { markPhone } from "../src/phone.js";
import { roomsReadComplete } from "../../../core/src/operations-capture.js";
import { backgroundCheckTeamIds } from "../../../core/src/kids-rules.js";
import { checkInsEvent, formIdsForCheck, withFormsOn } from "../../../core/src/church-reads/rules.js";
import {
  closedRunDue, finishRun, holdNotice, inQuietHours, newSchedule, phoneTickSchedule, releaseHeld, unstuck, type ScheduleSettings, type ScheduleState,
} from "../../../core/src/schedule.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import type { NoticeDay } from "../src/onboarding-bridge.js";
import type { SundayChange } from "../../../core/src/sunday-changes.js";

/** The stored values a run reads, by key (watch.json), each the page's own text; absent or null: not stored. */
export type StoredValues = Record<string, string | null | undefined>;

/** The keys a run writes: the page's Keeping watch's own and What happened's (core/test/watch-keys.json "native"). */
export const NATIVE_KEYS: ReadonlySet<string> = new Set([PC_KEYS.schedule, PC_KEYS.history, PC_KEYS.memory, WAITING_KEY,
  "ozzie.ledger.checks.v1", "ozzie.ledger.found.v1", "ozzie.ledger.services.v1"]);
/** At most this many services are read in one run, the one in Settings first (watched-services.ts MAX_WATCHED). */
const MAX_PLANS = 4;
const ID = /^[1-9]\d{0,31}$/u;

const storeOf = (values: StoredValues): KeyValueStore & { written: Map<string, string> } => {
  const written = new Map<string, string>();
  return {
    written,
    get: key => written.has(key) ? written.get(key)! : values[key] ?? null,
    set: (key, value) => { written.set(key, value); },
  };
};

/** The page's Settings, Church rules in use and preferences, as the page itself reads them. */
function pageContext(values: StoredValues, church: string | null) {
  const store = storeOf(values);
  const settings = settingsOf(values[SETTINGS]);
  const rules = rulesInUse(rulesOf(values[RULES]), rulesByChurchOf(values[RULES_BY_CHURCH]), church ?? undefined, settings.organization);
  const prefs = loadPrefs(store, PC_KEYS.prefs);
  const loaded = store.get(PC_KEYS.schedule);
  let schedule: ScheduleState = newSchedule();
  try { const s = JSON.parse(loaded ?? "null") as ScheduleState | null; if (validSchedule(s)) schedule = s; } catch { /* a fresh schedule */ }
  const ready = ID.test(settings.organization) && /^\d+$/u.test(settings.serviceTypeId) && /^\d+$/u.test(settings.planId)
    && (church === null || church === settings.organization);
  // What another church's last check left is none of this one's (Codex review 18, C1).
  const kept: KeptChecks = keptChecks(store, PC_KEYS.memory);
  const own = forChurch(keptSchedule(schedule, kept.sundays), readHistory(store, PC_KEYS.history, kept.sundays), ready ? settings.organization : undefined);
  return { store, settings, rules, prefs, ...own, kept, ready };
}

/** One plan a run reads: the service, the plan (moved on for this run when its day has passed), and its read arguments. */
export interface PlanToRead {
  serviceTypeId: string;
  planId: string;
  /** The one in Settings. */
  main: boolean;
  /** Its day has passed: the next plan is asked for after this local date (move-on.ts), and read instead when there is one. */
  after?: string;
  kidsTeamIds: string[];
  formIds?: string[];
  checkinsEventId?: string;
}
export interface ClosedPlanInput {
  values: StoredValues;
  now: string;
  /** The device's own zone, for a plan whose church's zone isn't known yet. */
  timeZone: string;
  /** The church native code uses now (Planning Center's organization), or null when none is connected. */
  church: string | null;
  /** The next plans read for the passed ones (`after`), by service type: native `next_plan`'s answer, null for none planned yet,
   *  "failed" when it couldn't be read (the plan stays, as on the page). */
  next?: Record<string, unknown>;
  /** The newest saved check of each plan, by plan id, for the church's zone and the plan's day. */
  latest?: Record<string, SundayCapture>;
}
export interface ClosedPlan {
  ready: boolean;
  organization: string;
  plans: PlanToRead[];
}

/** Which plans this run reads, as the page would read them now (the other services with forms off, as alsoCheck does). */
export function planOf(input: ClosedPlanInput): ClosedPlan {
  const { values, now, timeZone, church, next = {}, latest = {} } = input;
  const page = pageContext(values, church);
  const { settings, rules } = page;
  if (!page.ready) return { ready: false, organization: settings.organization, plans: [] };
  const args = (r: SundayRules) => {
    const kidsTeamIds = backgroundCheckTeamIds(r), formIds = formIdsForCheck(r), checkinsEventId = checkInsEvent(r);
    return { kidsTeamIds, ...(formIds ? { formIds } : {}), ...(checkinsEventId ? { checkinsEventId } : {}) };
  };
  const moved = (watched: WatchedPlan, zone: string | null): { planId: string; after?: string } => {
    const passed = passedDay(watched, zone, now);
    if (!passed) return { planId: watched.planId };
    if (!Object.hasOwn(next, watched.serviceTypeId)) return { planId: watched.planId, after: passed };
    const answer = next[watched.serviceTypeId];
    if (answer === "failed") return { planId: watched.planId, after: passed };
    const to = movedTo(watched, zone, passed, answer === null ? null : parsePlan(answer));
    return { planId: to.kind === "moved" ? to.plan.id : watched.planId, after: passed };
  };
  const kept = watchedDayOf(values[WATCHED_DAY], settings.planId);
  const own = latest[settings.planId];
  const brief = own && own.organization === settings.organization ? checkDigest(own, rules, now)?.brief ?? null : null;
  const zone = brief?.time_zone ?? kept?.zone ?? timeZone;
  const watched: WatchedPlan = { serviceTypeId: settings.serviceTypeId, planId: settings.planId, ...(brief ? checkDay(brief, kept) : { sort_date: kept?.sort_date ?? null, times: kept?.times ?? [] }), serviceName: kept?.service ?? null };
  const plans: PlanToRead[] = [{ serviceTypeId: settings.serviceTypeId, ...moved(watched, zone), main: true, ...args(rules) }];
  const others = withFormsOn(rules, false);
  for (const s of alsoWatched(page.store).get(settings.organization).filter(s => s.serviceTypeId !== settings.serviceTypeId)) {
    if (plans.length >= MAX_PLANS) break;
    const its: WatchedPlan = { serviceTypeId: s.serviceTypeId, planId: s.planId, sort_date: s.sort_date, times: s.times, serviceName: s.name };
    plans.push({ serviceTypeId: s.serviceTypeId, ...moved(its, s.zone ?? brief?.time_zone ?? timeZone), main: false, ...args(others) });
  }
  return { ready: true, organization: settings.organization, plans };
}

/** Whether a check is due now, by the page's own phone schedule (schedule.ts phoneTickSchedule). Paused: never. */
export function dueNow(values: StoredValues, now: string, church: string | null): boolean {
  const page = pageContext(values, church);
  return closedRunDue(page.schedule, now, page.ready, { intervalMinutes: page.prefs.intervalMinutes, runOnLaunch: page.prefs.runOnLaunch });
}

/** One plan read: its saved check, or why it couldn't be read. `connect`: the phone couldn't reach Planning Center at all. */
export interface PlanRead {
  serviceTypeId: string;
  planId: string;
  main: boolean;
  /** The check's task in the task ledger, when native code recorded one. */
  task?: string;
  capture?: SundayCapture;
  failure?: { error: unknown; connect: boolean };
}
export interface ClosedRunInput extends ClosedPlanInput {
  /** The phone, for the page's own words for a failure ("this iPhone's secure storage"). */
  device: "iphone" | "ipad" | "android";
  /** When the run began (its turn taken), ISO. */
  startedAt: string;
  reads: PlanRead[];
  /** The run's own deadline cut it short: the first service wasn't read, or a read was stopped part way. */
  outOfTime?: boolean;
  /**
   * Out of time with nothing started at all: no sign-in renewal or restore fitted the phone's time, or not even the first
   * read could start (review 2, M-a). Recorded at most once in a row, as can't-connect is: never a failure, the next
   * check when it was. A run that reads (or the page's own check) ends the row.
   */
  notStarted?: boolean;
  /** Nothing is due: only a held notice whose quiet hours have ended is released, rechecked against what is kept, with
   *  nothing read (2.7). */
  releaseOnly?: boolean;
  /** What became of the run's one notice, when the first answer asked for it: given on the second call only. */
  delivered?: ("sent" | "unavailable")[];
}
/**
 * A notice to send: one fixed line (phone_notice.rs Line::attention), its day, and whether it stays on this device.
 * `held`: when it brings a notice held for quiet hours, that notice's `since`, so native code shows it once, whether the
 * page or this run releases it (held_notice.rs; review 3, M). `own`: it brings this run's own changes too, so it is shown
 * even when that held one was shown already (its write lost, say), and the held one is still kept as shown (review 4).
 */
export interface ClosedNotice { day?: NoticeDay; localOnly?: true; held?: string; own?: true }
export interface ClosedRun {
  /** The stored values to write, by key: native keys only, each only when it changed. */
  writes: Record<string, string>;
  /** The notice to send now: at most one a run, for a held one released and this run's own alike (2.7); none once
   *  `delivered` is given. */
  notices: ClosedNotice[];
  /** How the run ended, for native code's own record. */
  outcome: "ok" | "failed" | "interrupted" | "not-due" | "released";
}

/**
 * What a run comes to, as the page's Keeping watch would have kept it: the schedule (finishRun), What changed, the memory
 * of earlier checks, What happened's closed words, and the changes waiting for Keep services covered. Called once without
 * `delivered`; when it asks for notices, native code sends them and calls again with what became of each, and writes that
 * answer. A run cut short by its time limit is kept as interrupted: never compared, never the reason for a notice.
 */
export function runOf(input: ClosedRunInput): ClosedRun {
  const { values, now, timeZone, church, startedAt, reads, delivered } = input;
  markPhone({ classList: { add() { /* no page */ } } }, { userAgent: input.device === "android" ? "Android" : input.device === "ipad" ? "iPad" : "iPhone", maxTouchPoints: 5 });
  const page = pageContext(values, church);
  const { store, settings, rules, prefs } = page;
  const settingsOfSchedule: ScheduleSettings = { intervalMinutes: prefs.intervalMinutes, runOnLaunch: prefs.runOnLaunch };
  const quiet = { start: prefs.quietStart, end: prefs.quietEnd };
  let schedule = page.schedule;
  let history = page.history;
  let kept = page.kept;
  const waiting: WaitingChanges[] = waitingOf(store);
  /** This run's own entries whose notice is the run's one notice (each "sent" or "unavailable" with it), with its day. */
  const wanted = new Map<HistoryEntry, { macOnly: boolean; day: NoticeDay }>();
  const add = (entry: HistoryEntry) => { history = withEntry(Object.assign(entry, { church: settings.organization }), history); };
  let notices: ClosedNotice[] = [];
  const answer = (outcome: ClosedRun["outcome"]): ClosedRun => {
    notify();
    store.set(PC_KEYS.schedule, scheduleText(schedule));
    store.set(PC_KEYS.history, historyText(history));
    const writes: Record<string, string> = {};
    // Native keys only (core/test/watch-keys.json): what the page's own code also writes on the way (a preference moved
    // to its settled form) is the page's to write.
    for (const [key, value] of store.written) if (NATIVE_KEYS.has(key) && (values[key] ?? null) !== value) writes[key] = value;
    return { writes, notices: delivered ? [] : notices, outcome };
  };
  if (page.schedule.paused || (!page.ready && !input.releaseOnly)) return { writes: {}, notices: [], outcome: "not-due" };

  // A held notice whose quiet hours have ended goes out first, as the page's tick does, rechecked against what is kept.
  const released = releaseHeld(schedule, inQuietHours(quiet, now, timeZone));
  const heldSince = released.deliver ? schedule.held?.since : undefined;
  schedule = released.state;
  // Rechecked against what was kept before this run, as the page's tick does; sent once the run's own days are known.
  const heldBefore = new Set(released.deliver ? history.filter(e => e.notice === "held") : []);
  const still = released.deliver
    ? new Map([...heldBefore].map(e => [e, stillNotifying(e, kept, rules, settings.organization, dayOver(e.last_day, now))] as const).filter(([, c]) => c.length > 0))
    : null;
  const dayByPlan = new Map<string, NoticeDay>();
  /**
   * The run's one notice (2.7: one a run; at most one when quiet hours end), for a held one released and this run's own
   * alike: it names their day when they share one, else "service", and stays on this device only when every part of it
   * would. Each entry it is about says what became of it.
   */
  const notify = () => {
    // The day a held one names, as the page's heldDay does: its service's own.
    const mainDay = dayByPlan.get(settings.planId) ?? latestDay(settings.planId) ?? "service";
    const heldParts = [...(still ?? new Map<HistoryEntry, SundayChange[]>())].map(([e, changes]) => {
      const p = e.plan_id ?? settings.planId;
      return { macOnly: macOnlyFor(changes), day: p === settings.planId ? mainDay : dayByPlan.get(p) ?? latestDay(p) ?? "service" };
    });
    const parts = [...heldParts, ...wanted.values()];
    const days = new Set(parts.map(p => p.day));
    const notice: ClosedNotice | null = parts.length
      ? { ...(parts.every(p => p.macOnly) ? { localOnly: true as const } : {}), day: days.size === 1 ? [...days][0]! : "service",
        ...(heldParts.length && heldSince ? { held: heldSince, ...(wanted.size ? { own: true as const } : {}) } : {}) } : null;
    notices = notice ? [notice] : [];
    const result = delivered ? delivered[0] ?? "unavailable" : "sent";
    history = history.map(e => wanted.has(e) ? { ...e, notice: result === "unavailable" ? "unavailable" : "sent" }
      : !heldBefore.has(e) ? e : { ...e, notice: !still?.has(e) ? "none" : result === "unavailable" ? "unavailable" : "sent-later" });
  };
  const latestDay = (planId: string): NoticeDay | null => {
    const c = input.latest?.[planId];
    const brief = c && c.organization === settings.organization ? checkDigest(c, rules, now)?.brief : null;
    return brief ? noticeDayOf(brief.day) : null;
  };

  // Nothing due: a held notice whose quiet hours have ended goes out all the same, with nothing read.
  if (input.releaseOnly) return released.deliver ? answer("released") : { writes: {}, notices: [], outcome: "not-due" };

  // The run itself, in the page's schedule, as the page's own check would start: a run cut off long ago no longer runs.
  const before = schedule;
  schedule = unstuck(schedule, startedAt);
  if (before.running && !schedule.running) add({ at: startedAt, kind: "interrupted", trigger: before.running.trigger, scheduled_for: before.running.started_at });
  const step = phoneTickSchedule(schedule, startedAt, true, settingsOfSchedule);
  if (step.missed) add({ at: startedAt, kind: "missed", scheduled_for: step.missed });
  schedule = { ...step.state, waiting_since: null, running: { trigger: "closed", started_at: startedAt } };

  const triggers = keptTriggers(() => ({ getItem: (k: string) => store.get(k), setItem: (k: string, v: string) => store.set(k, v) }));
  for (const r of reads) if (r.task) { triggers.set(r.task, "while-closed"); triggers.setService(r.task, r.serviceTypeId); }

  const main = reads.find(r => r.main);
  const interrupted = Boolean(input.outOfTime) || reads.some(r => r.capture && ranOutOfTime(r.capture));
  if (interrupted) {
    // Kept as interrupted: the schedule as it was (the next check stays when it was), no comparison, no notice.
    schedule = { ...before, running: null, held: schedule.held,
      last_run: { trigger: "closed", started_at: startedAt, finished_at: now, outcome: "interrupted" } };
    // Nothing started, after a closed run that ended the same way: already in What changed once (review 2, M-a).
    const again = input.notStarted && before.last_run?.trigger === "closed" && before.last_run.outcome === "interrupted";
    if (!again) add({ at: now, kind: "interrupted", trigger: "closed", scheduled_for: startedAt });
    return answer("interrupted");
  }
  if (!main?.capture) {
    const problem = sundayProblem(main?.failure?.error ?? "unreadable");
    const failures = schedule.failures;
    schedule = finishRun(schedule, settingsOfSchedule, now, { ok: false, problem });
    if (main?.failure?.connect) {
      // A phone that couldn't reach Planning Center at all: recorded once, never a failure in a row (owner decision 2026-12-05).
      const same = before.last_run?.outcome === "failed" && before.last_run.problem === problem;
      schedule = { ...schedule, failures };
      if (!same) add({ at: now, kind: "failed", trigger: "closed", problem });
    } else if (schedule.failures === 1) add({ at: now, kind: "failed", trigger: "closed", problem });
    return answer("failed");
  }

  // The page's own comparison, the first service first, then each other one (proactive.ts afterCapture, alsoCheck).
  const own = { planId: main.planId, main: main.capture };
  const plans = planOf(input).plans;
  const others = plans.filter(p => !p.main).map(p => ({ planId: p.planId, serviceTypeId: p.serviceTypeId }));
  const captures: Record<string, SundayCapture> = { ...(input.latest ?? {}) };
  for (const r of reads) if (r.capture) captures[r.planId] = r.capture;
  const round: string[] = [];
  for (const r of [main, ...reads.filter(x => !x.main)]) {
    const also = !r.main;
    if (also && !others.some(o => o.planId === r.planId && o.serviceTypeId === r.serviceTypeId)) continue;
    if (!r.capture) {
      // Another service's failure is its own: put in What changed once in a row, never against the schedule.
      const last = history.find(e => e.plan_id === r.planId);
      if (last?.kind !== "failed") add({ at: now, kind: "failed", trigger: "closed", plan_id: r.planId, problem: sundayProblem(r.failure?.error ?? "unreadable") });
      continue;
    }
    const capture = r.capture;
    if (capture.organization !== settings.organization) continue;
    const ruled = also ? withFormsOn(rules, false) : rules;
    const holds = holdsDayRooms(capture, now, { organization: settings.organization, planId: own.planId, main: own.main, also: others, captures, rules });
    const digest = checkDigest(capture, ruled, now, also ? { followUps: false, ...(holds ? {} : { rooms: false }) } : holds ? {} : { rooms: false });
    if (!digest) continue;
    // A newer check of this plan was kept meanwhile (the page checked while this run read): this one is older news.
    const known = kept.sundays[keyOf(digest.owner, digest.plan_id)];
    if (known && known.latest.completed_at > digest.record.completed_at) continue;
    round.push(keyOf(digest.owner, digest.plan_id));
    const compared = compareCheck(kept, digest, {
      rules: ruled, also, holds, several: others.length > 0, urgentWithinHours: prefs.urgentWithinHours, trigger: "closed",
      roomsComplete: () => roomsReadComplete(capture, ruled),
    }, now);
    kept = { ...compared.kept, lastRound: kept.lastRound };
    dayByPlan.set(digest.plan_id, compared.day);
    if (compared.outcome && r.task) triggers.setFound(r.task, compared.outcome);
    if (compared.first) { add({ at: now, kind: "first-check", ...compared.about, notice: "none" }); continue; }
    if (!compared.listed.length) continue;
    const { found } = compared;
    let notice: HistoryEntry["notice"] = "none";
    let send = false;
    if (found.worse) {
      // The run's one notice, whichever services it is about (2.7): each that would send one is told by it.
      const decision = noticeStep(found, { quiet, urgentDuringQuiet: prefs.urgentDuringQuiet }, now, timeZone, null, true);
      if (decision === "send") { send = true; notice = "sent"; }
      else if (decision === "hold") { schedule = holdNotice(schedule, now, found.urgent); notice = "held"; }
    } else if (compared.briefing) notice = "briefing";
    // Kept with a held notice, as the page keeps it: past that day there is nothing of the plan left to tell.
    const zone = digest.brief.time_zone ?? timeZone;
    const last = notice === "held" ? planLocalDate(checkDay(digest.brief, watchedDayOf(values[WATCHED_DAY], digest.plan_id) ?? alsoWatched(store).get(settings.organization).find(s => s.planId === digest.plan_id)), zone) : null;
    const entry: HistoryEntry = { at: now, kind: "changes", ...compared.about, changes: compared.listed, notice, ...(last ? { last_day: { date: last, zone } } : {}) };
    if (send) wanted.set(entry, { macOnly: found.macOnly, day: compared.day });
    // Keep services covered isn't running: its changes wait for the page, which hands them on once (2.5). Told when the
    // run's notice went (or was held); whether it was shown is known on the second call.
    const told = notice === "held" || (send && (delivered ? (delivered[0] ?? "unavailable") !== "unavailable" : true));
    if (compared.hand) waiting.push({ at: now, plan_id: digest.plan_id, changes: compared.sunday, told, church: settings.organization });
    add(entry);
  }
  if (round.length) kept = { ...kept, lastRound: [...new Set(round)] };
  store.set(PC_KEYS.memory, keptText(kept));
  if (waiting.length) store.set(WAITING_KEY, waitingText(waiting));
  schedule = finishRun(schedule, settingsOfSchedule, now, { ok: true });
  return answer("ok");
}

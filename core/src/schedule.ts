// When the recurring Sunday check runs, and when its notices may interrupt someone.
// Pure state machine: every function takes `now` (ISO) and returns new state; nothing reads the
// system clock, starts timers or touches storage. The caller persists state and runs the check.

/**
 * How a check started. "closed": a check while Ozzie was closed, on a phone (docs/planning/mobile-checks-while-closed.md
 * 2.1 step 6), run natively when the phone wakes Ozzie; the page never starts one.
 */
export type RunTrigger = "launch" | "scheduled" | "retry" | "resume" | "catch-up" | "manual" | "closed";
/**
 * Who started a check outside the schedule ("manual"): a person (Check now, a question in Ask, the first read after
 * setup) or Ozzie itself (its re-read while its window is on screen, a job's check, the read after the plan moves on,
 * after Watch another service, or after it picks the only service by itself). Absent on a record kept before this was,
 * and on every other trigger.
 */
export type StartedBy = "person" | "ozzie";
export interface ScheduleSettings {
  /** Regular spacing between checks while Ozzie is open. Church-adjustable. */
  intervalMinutes: number;
  /** Also check as soon as Ozzie opens. */
  runOnLaunch: boolean;
}
export const DEFAULT_SCHEDULE: ScheduleSettings = { intervalMinutes: 60, runOnLaunch: true };

export interface RunRecord {
  trigger: RunTrigger; started_at: string; finished_at: string;
  by?: StartedBy;
  outcome: "ok" | "failed" | "interrupted";
  /** Fixed local copy only; never provider text. */
  problem?: string;
}
export interface ScheduleState {
  version: 1;
  paused: boolean;
  next_run_at: string | null;
  next_trigger: RunTrigger;
  /** A check came due but its prerequisites (connection, chosen Sunday) were missing. Not a missed check. */
  waiting_since: string | null;
  running: { trigger: RunTrigger; started_at: string; by?: StartedBy } | null;
  last_run: RunRecord | null;
  /** Consecutive failed checks. */
  failures: number;
  /** A notice held for quiet hours, delivered once they end. */
  held: { since: string; urgent: boolean } | null;
  /** The church the last check, its failures and the notice held are of; none in what an earlier version kept (Codex review 18, C1). */
  church?: string;
}
/** Result of a transition: the new state plus what the caller should do or report. */
export interface Step {
  state: ScheduleState;
  start?: RunTrigger;
  /** The scheduled time of a check that didn't run (Ozzie closed or the Mac asleep). */
  missed?: string;
  interrupted?: RunRecord;
}

/** A scheduled time passed by more than this without a check: it was missed, not just late. */
export const MISSED_AFTER_MS = 5 * 60_000;
export const FIRST_RETRY_MS = 5 * 60_000;
export const MAX_RETRY_MS = 4 * 3_600_000;

const ms = (iso: string) => Date.parse(iso);
const plus = (iso: string, delta: number) => new Date(ms(iso) + delta).toISOString();
const intervalMs = (s: ScheduleSettings) => Math.max(1, s.intervalMinutes) * 60_000;

export function newSchedule(): ScheduleState {
  return { version: 1, paused: false, next_run_at: null, next_trigger: "launch", waiting_since: null, running: null, last_run: null, failures: 0, held: null };
}

/** Exponential backoff after failures: 5, 10, 20… minutes, capped at the longer of 4 hours and the regular interval. */
export function retryDelayMs(failures: number, regularMs: number): number {
  return Math.min(FIRST_RETRY_MS * 2 ** Math.max(0, failures - 1), Math.max(regularMs, MAX_RETRY_MS));
}

/** Ozzie opened. Records an interrupted check, notices a missed one, and makes the launch check due. */
export function launchSchedule(state: ScheduleState, settings: ScheduleSettings, now: string): Step {
  const s: ScheduleState = { ...state };
  const step: Omit<Step, "state"> = {};
  if (s.running) {
    step.interrupted = { trigger: s.running.trigger, started_at: s.running.started_at, ...(s.running.by ? { by: s.running.by } : {}), finished_at: now, outcome: "interrupted" };
    s.last_run = step.interrupted;
    s.running = null;
  }
  if (!s.paused) {
    const first = s.next_run_at === null;
    const overdue = !first && ms(now) >= ms(s.next_run_at!);
    if (overdue && !s.waiting_since && ms(now) - ms(s.next_run_at!) > MISSED_AFTER_MS) step.missed = s.next_run_at!;
    if (settings.runOnLaunch || overdue || first) {
      s.next_trigger = step.missed ? "catch-up" : settings.runOnLaunch || first ? "launch" : s.next_trigger;
      s.next_run_at = now;
    }
  }
  return { state: s, ...step };
}

/**
 * Called on a timer. Starts the due check unless paused, already running, or not ready.
 * A check that comes due while prerequisites are missing waits; it is not missed or failed.
 */
export function tickSchedule(state: ScheduleState, now: string, ready: boolean): Step {
  if (state.paused || state.running || state.next_run_at === null || ms(now) < ms(state.next_run_at)) return { state };
  if (!ready) return state.waiting_since ? { state } : { state: { ...state, waiting_since: now } };
  const late = ms(now) - ms(state.next_run_at) > MISSED_AFTER_MS;
  const missed = late && !state.waiting_since && (state.next_trigger === "scheduled" || state.next_trigger === "retry") ? state.next_run_at : undefined;
  const trigger: RunTrigger = missed ? "catch-up" : state.next_trigger;
  return { state: { ...state, waiting_since: null, running: { trigger, started_at: now } }, start: trigger, ...(missed ? { missed } : {}) };
}

/**
 * Drift, or a network clock's small correction, between the check that saved a schedule and now is not a clock set back:
 * at worst it delays a phone's next check by this much, where treating it as one would read again at once (review 4, L1).
 */
const CLOCK_SLACK_MS = 15 * 60_000;
/**
 * A phone only ever checks when it is opened or brought back, so a schedule its own clock can't have made would stop it
 * checking for as long as the clock was off: a phone whose clock was corrected backwards has a last check that "ends"
 * in the future, or a next check further off than any the schedule sets (the interval; a retry's backoff, at most the
 * longer of the interval and MAX_RETRY_MS). Such a schedule is due now, as Ozzie opening. Anything else is as it was.
 */
function possibleOnPhone(state: ScheduleState, settings: ScheduleSettings, now: string): ScheduleState {
  if (state.paused || state.running) return state;
  const t = ms(now);
  const longest = state.next_trigger === "retry" ? Math.max(intervalMs(settings), MAX_RETRY_MS) : intervalMs(settings);
  const endsLater = state.last_run !== null && ms(state.last_run.finished_at) > t + CLOCK_SLACK_MS;
  const tooFar = state.next_run_at !== null && ms(state.next_run_at) > t + longest + CLOCK_SLACK_MS;
  return endsLater || tooFar ? { ...state, next_run_at: now, next_trigger: "launch" } : state;
}

/**
 * Ozzie on iPhone and Android (issue 76): the phone checks when Ozzie is opened and when it comes back to the screen,
 * not on a clock while it is closed, and a phone closes apps all the time. So opening it makes a check due only when one
 * is due anyway (never checked, the interval has run out, or a retry's time has come): a check younger than the interval
 * is never repeated, whatever "Also check as soon as Ozzie opens" says. A scheduled time that passed while Ozzie was
 * closed is not a missed check here; the check that runs is Ozzie opening's. A retry stays a retry.
 */
export function phoneLaunchSchedule(state: ScheduleState, settings: ScheduleSettings, now: string): Step {
  const { missed, ...step } = launchSchedule(state, { ...settings, runOnLaunch: false }, now);
  const s = missed ? { ...step.state, next_trigger: state.next_trigger === "retry" ? "retry" as const : "launch" as const } : step.state;
  // After a check the phone ended is recorded, so a clock set back since can't leave it waiting (final review, E).
  return { ...step, state: possibleOnPhone(s, settings, now) };
}

/**
 * The phone's tick, whenever Ozzie wakes the page and when it comes back to the screen: `tickSchedule`, except that a
 * check long overdue was not missed (Ozzie was closed or in the background, as a phone keeps it) and starts as Ozzie
 * opening's. A quick return finds nothing due: the interval decides, as on the Mac.
 */
export function phoneTickSchedule(state: ScheduleState, now: string, ready: boolean, settings: ScheduleSettings): Step {
  const { missed, ...step } = tickSchedule(possibleOnPhone(state, settings, now), now, ready);
  if (!missed || !step.state.running) return step;
  const trigger: RunTrigger = state.next_trigger === "retry" ? "retry" : "launch";
  return { state: { ...step.state, running: { ...step.state.running, trigger } }, start: trigger };
}

/**
 * A check while Ozzie is closed, on a phone (docs/planning/mobile-checks-while-closed.md 2.1): a run still marked running
 * this long after it began was cut off (the phone ended Ozzie mid-check), and so was one that begins further in the future
 * than a clock's drift (the clock was set back after it was cut off): neither runs any more.
 */
export const STALE_RUN_MS = 10 * 60_000;
export function unstuck(state: ScheduleState, now: string): ScheduleState {
  if (!state.running) return state;
  const age = ms(now) - ms(state.running.started_at);
  return age > STALE_RUN_MS || -age > CLOCK_SLACK_MS ? { ...state, running: null } : state;
}
/**
 * Whether a check while Ozzie is closed is due now: the phone's own tick (`phoneTickSchedule`) over the schedule with a
 * run cut off no longer running; never while paused or not set up (`ready`). Native code decides the same
 * (core/native-auth phone_schedule.rs `closed_run_due`, from the cases core/test/phone-schedule.json shares).
 */
export function closedRunDue(state: ScheduleState, now: string, ready: boolean, settings: ScheduleSettings): boolean {
  if (state.paused || !ready) return false;
  return Boolean(phoneTickSchedule(unstuck(state, now), now, true, settings).start);
}

/** "Check now" and every other check outside the schedule, with who started it. Allowed while paused (a person asked); never while another check runs. */
export function startManual(state: ScheduleState, now: string, by?: StartedBy): Step {
  if (state.running) return { state };
  return { state: { ...state, running: { trigger: "manual", started_at: now, ...(by ? { by } : {}) } }, start: "manual" };
}

export function finishRun(state: ScheduleState, settings: ScheduleSettings, now: string, result: { ok: true } | { ok: false; problem: string }): ScheduleState {
  if (!state.running) return state;
  const failures = result.ok ? 0 : state.failures + 1;
  const delay = result.ok ? intervalMs(settings) : retryDelayMs(failures, intervalMs(settings));
  return {
    ...state, running: null, failures,
    last_run: { trigger: state.running.trigger, started_at: state.running.started_at, ...(state.running.by ? { by: state.running.by } : {}), finished_at: now,
      outcome: result.ok ? "ok" : "failed", ...(result.ok ? {} : { problem: result.problem }) },
    next_run_at: state.paused ? null : plus(now, delay),
    next_trigger: result.ok ? "scheduled" : "retry",
  };
}

/** Pausing stops automatic checks and drops any held notice. A running check is allowed to finish. */
export function pauseSchedule(state: ScheduleState): ScheduleState {
  return { ...state, paused: true, next_run_at: null, waiting_since: null, held: null };
}
export function resumeSchedule(state: ScheduleState, now: string): ScheduleState {
  return state.paused ? { ...state, paused: false, next_run_at: now, next_trigger: "resume", waiting_since: null } : state;
}

/** A new interval applies from the last check; an overdue result becomes due now. */
export function rescheduleFor(state: ScheduleState, settings: ScheduleSettings, now: string): ScheduleState {
  if (state.paused || state.running || state.next_trigger !== "scheduled" || !state.last_run) return state;
  const next = Math.max(ms(now), ms(state.last_run.finished_at) + intervalMs(settings));
  return { ...state, next_run_at: new Date(next).toISOString() };
}

// Quiet hours: per person, in this Mac's local time. During them notices wait; in-app attention never does.
export interface QuietHours { start: string; end: string }
/** Owner decision, October 26: 9:00 PM to 7:00 AM unless the person changes it. */
export const DEFAULT_QUIET_HOURS: QuietHours = { start: "21:00", end: "07:00" };
/** The default before that decision was applied. Saved quiet hours still equal to it were never chosen by anyone. */
export const EARLIER_DEFAULT_QUIET_HOURS: QuietHours = { start: "21:30", end: "06:30" };
/** Saved quiet hours, moved to the settled default only when they still equal the earlier default. */
export function settledQuietHours(quiet: QuietHours): QuietHours {
  return quiet.start === EARLIER_DEFAULT_QUIET_HOURS.start && quiet.end === EARLIER_DEFAULT_QUIET_HOURS.end ? { ...DEFAULT_QUIET_HOURS } : quiet;
}

/** "HH:MM" (24-hour, two digits each) → minutes after midnight, or null. */
export function parseClock(value: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function localMinutes(now: string, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
  const part = (type: string) => Number(parts.find(p => p.type === type)?.value);
  return (part("hour") % 24) * 60 + part("minute");
}

/** Start inclusive, end exclusive; may cross midnight. Equal or invalid times mean no quiet hours. */
export function inQuietHours(quiet: QuietHours, now: string, timeZone: string): boolean {
  const start = parseClock(quiet.start), end = parseClock(quiet.end);
  if (start === null || end === null || start === end) return false;
  const t = localMinutes(now, timeZone);
  return start < end ? t >= start && t < end : t >= start || t < end;
}

export type NoticeDecision = "send" | "hold" | "none";
/**
 * One notice per check that found something worse. Quiet hours hold it, including urgent ones,
 * unless this person chose to let urgent notices through. Ozzie never widens that exception itself.
 */
export function noticeDecision(found: { worse: boolean; urgent: boolean }, prefs: { quiet: QuietHours; urgentDuringQuiet: boolean }, now: string, timeZone: string): NoticeDecision {
  if (!found.worse) return "none";
  if (!inQuietHours(prefs.quiet, now, timeZone)) return "send";
  return found.urgent && prefs.urgentDuringQuiet ? "send" : "hold";
}

/** Several held notices become one. */
export function holdNotice(state: ScheduleState, now: string, urgent: boolean): ScheduleState {
  return { ...state, held: { since: state.held?.since ?? now, urgent: Boolean(state.held?.urgent) || urgent } };
}
export function releaseHeld(state: ScheduleState, quietNow: boolean): { state: ScheduleState; deliver: boolean } {
  if (!state.held || quietNow) return { state, deliver: false };
  return { state: { ...state, held: null }, deliver: true };
}

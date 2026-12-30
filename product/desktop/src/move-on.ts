// Moving on by itself (onboarding spec §5.3, decision 12 as amended by 18). Once the watched plan's day has passed in the
// church's time zone, the next check first asks native for that service's next plan (`next_plan`, contract N3): maybe
// next Wednesday, not next Sunday. A plan someone chose further ahead is watched until it passes, then the same rule
// applies. With no next plan yet, Today says Ozzie is waiting and it looks again each hour. App wires this in before
// `proactive.checkNow`; this file decides and words it, and asks nothing else of native.
//
// Pure apart from the one `nextPlan` call it is handed. Dates are calendar dates (`YYYY-MM-DD`) in the church's zone.
import { isTimeZone, localDate, localDay, offsetAt, planDate } from "../../../core/src/church-time.js";
import { dayWords, longDate } from "../../../core/src/service-day.js";
import { roleWithService, type SundayBrief } from "../../../core/src/sunday-brief.js";
import type { PlanOption } from "./onboarding-bridge.js";

/** The plan Ozzie watches, as Settings and the last check know it. */
export interface WatchedPlan {
  serviceTypeId: string;
  planId: string;
  /** Planning Center's local wall-clock date and time (a misleading `Z`; church-time.ts), or null when not known. */
  sort_date: string | null;
  /** The plan's service-time starts, as instants, when a check or the picker has read them. */
  times?: readonly string[];
  /** The service's own Planning Center name ("Youth Night"); null when it has none. */
  serviceName: string | null;
}

/** How long Ozzie waits before asking again when no next plan exists yet (spec §5.3: "it looks again each hour"). */
export const WAIT_AGAIN_MS = 60 * 60 * 1000;

/**
 * The watched plan's last local date in the church's zone: the latest of its service times there, else the date part of
 * its `sort_date`. Null when nothing places it.
 */
export function planLocalDate(plan: Pick<WatchedPlan, "sort_date" | "times">, zone: string | null): string | null {
  const z = zone && isTimeZone(zone) ? zone : null;
  const dates = z ? (plan.times ?? []).filter(t => Number.isFinite(Date.parse(t))).map(t => localDate(t, z)).sort() : [];
  return dates.at(-1) ?? planDate(plan.sort_date);
}

/**
 * Whether the watched plan's day has passed: today, in the church's zone, is a later date than the plan's last local
 * date. The plan's own day hasn't passed until its midnight in that zone, wherever this Mac is. `zone`: the church's;
 * when it wasn't read, App passes this Mac's. Unplaceable: false (Ozzie keeps the plan rather than guess).
 */
export function hasPassed(plan: Pick<WatchedPlan, "sort_date" | "times">, zone: string | null, now: string): boolean {
  const day = planLocalDate(plan, zone);
  if (!day || !zone || !isTimeZone(zone) || !Number.isFinite(Date.parse(now))) return false;
  return localDate(now, zone) > day;
}

/**
 * What is kept of a watched plan's day from before a check of it (watched-day.ts, watched-services.ts). `since`: the plan
 * was given this day once the one it had was over (`rescheduled`), and any check of it finished by then is of that other day.
 */
export type KeptDay = Pick<WatchedPlan, "sort_date" | "times"> & { since?: string };
type CheckRead = Pick<SundayBrief, "plan" | "times" | "sources"> & Partial<Pick<SundayBrief, "completed_at">>;
/** Whether a check is of the day its plan had before it was given the one kept: what it found is never said of this one (Codex review 4, M1). */
export const beforeDay = (brief: Partial<Pick<SundayBrief, "completed_at">>, kept: KeptDay | null | undefined): boolean =>
  Boolean(kept?.since && brief.completed_at && Date.parse(brief.completed_at) <= Date.parse(kept.since));
/**
 * The day of the plan a check read, with what is kept of it where that check couldn't tell: its date when the plan wasn't
 * read, and its service times when they weren't, or only some (a read of them that failed), so a plan of two days is never
 * taken for one of its first alone. Read in full with none left on it, it has none: its date alone places it. One answer
 * for what counts and for moving on.
 */
export function checkDay(brief: CheckRead, kept: KeptDay | null | undefined): { sort_date: string | null; times: string[] } {
  if (kept && beforeDay(brief, kept)) return { sort_date: kept.sort_date, times: [...kept.times ?? []] };
  const read = brief.times ?? [], known = kept?.times ?? [];
  const whole = !brief.sources.failed.some(f => f.collection === "plan_times" || (f.collection === "plan" && !read.length));
  return { sort_date: brief.plan.sort_date ?? kept?.sort_date ?? null, times: whole ? [...read] : [...new Set([...read, ...known])] };
}
/**
 * Whether the service a check read has passed: its gaps then stop counting everywhere at once, whether or not its next
 * plan is known yet (owner decision, issue 229). The church's zone as that check read it, else `zone`; `kept`: what is kept
 * of its day (checkDay). Never the fictional example's, whose Sunday is always the same one.
 */
export const checkPassed = (brief: Pick<SundayBrief, "mode" | "time_zone"> & CheckRead, zone: string, now: string, kept?: KeptDay | null): boolean =>
  brief.mode !== "fictional" && (beforeDay(brief, kept) || hasPassed(checkDay(brief, kept), brief.time_zone ?? zone, now));

/**
 * Every day a plan's services are on, first to last, by its service times, else its one date, whatever has passed of them: a
 * check's counts are of them all, so a copy says one of them only when it is the only one (Codex review 6, M4). By what is
 * kept of its day when a read of it failed (checkDay; L1). Empty when nothing places it.
 */
export function planDays(brief: Pick<SundayBrief, "time_zone"> & CheckRead, zone: string, kept?: KeptDay | null): string[] {
  const day = checkDay(brief, kept), z = brief.time_zone ?? zone, own = planDate(day.sort_date);
  const days = isTimeZone(z) ? day.times.filter(t => Number.isFinite(Date.parse(t))).map(t => localDate(t, z)) : [];
  return days.length ? [...new Set(days)].sort() : own ? [own] : [];
}
/** The first of some days that isn't over at the church, for a copy read against today's date (siri-shortcuts.ts); null when they all are. */
export const nextDay = (days: readonly string[], zone: string, now: string): string | null =>
  isTimeZone(zone) ? days.find(d => d >= localDate(now, zone)) ?? null : null;

/**
 * A calendar date as the last second of it in the church's zone ("2026-12-06T23:59:59-08:00"), for a copy read by something
 * that knows only this Mac's clock: its date is the one to say, and once that moment has gone by, it has passed (Codex review
 * 3, M6). The date alone when the zone isn't known.
 */
export function throughDay(date: string, zone: string | null): string {
  const day = zone ? localDay(date, zone) : null;
  if (!day || !zone) return date;
  const minutes = Math.round(offsetAt(Date.parse(day.ends_at) - 1000, zone) / 60_000), size = Math.abs(minutes);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date}T23:59:59${minutes < 0 ? "-" : "+"}${two(Math.floor(size / 60))}:${two(size % 60)}`;
}

/** A plan's last local date, in its church's zone. */
export interface PlanDay { date: string; zone: string }
/**
 * The last day of the plan a held notice is about, for one held by version 0.18.1, which kept none (Codex review 4, M10):
 * by what is kept of the plan while it is watched. "over": the plan isn't watched any more, so Ozzie moved on from it.
 * Null: watched, with nothing that places its day.
 */
export function heldDay(kept: KeptDay | null, zone: string): PlanDay | "over" | null {
  if (!kept) return "over";
  const date = planLocalDate(kept, zone);
  return date ? { date, zone } : null;
}
/** Whether a held notice's day has gone by, so nothing of it is left to tell (issue 229). */
export const dayOver = (day: PlanDay | "over" | null | undefined, now: string): boolean => day === "over" || Boolean(day && localDate(now, day.zone) > day.date);

/** "November 19", for a calendar date. */
const monthDay = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

/** What happened records (spec §5.3): "Moved on to Wednesday, November 26 (Youth Night) because November 19 has passed." */
export function movedText(next: Pick<PlanOption, "sort_date" | "times">, serviceName: string | null, passed: string, zone: string | null): string {
  const date = dayWords({ sort_date: next.sort_date, times: next.times }, zone).date ?? (planDate(next.sort_date) ? longDate(planDate(next.sort_date)!) : "the next plan");
  // The service after its date as a role is said with its service: in brackets, or after a dash when its own name already
  // ends in brackets ("Youth Night (fictional)"), never a pair inside another.
  return `Moved on to ${roleWithService(date, serviceName)} because ${monthDay(passed)} has passed.`;
}
/** Today, while no next plan exists (spec §5.3): "Ozzie is waiting for the next Youth Night plan in Planning Center." */
export const waitingText = (serviceName: string | null): string =>
  `Ozzie is waiting for the next ${serviceName ? `${serviceName} ` : ""}plan in Planning Center.`;

export type MoveOn =
  /** The watched plan's day hasn't passed (or can't be placed): keep watching it. */
  | { kind: "stay" }
  /** Watch `plan` now; `line` is What happened's sentence. */
  | { kind: "moved"; plan: PlanOption; passed: string; line: string }
  /** The watched plan itself was given a later day: keep that day and read it again. Nothing was moved on to, so nothing is said. */
  | { kind: "rescheduled"; plan: PlanOption; passed: string }
  /** Nothing planned yet after `passed`: Today says `line`, with no button, and Ozzie asks again after WAIT_AGAIN_MS. */
  | { kind: "waiting"; passed: string; line: string };

/**
 * The passed plan's last local date when its day has passed and Ozzie moves on (`moveOn`), else null: the plan stays.
 * The next plan is then asked for after that date.
 */
export function passedDay(watched: WatchedPlan, zone: string | null, now: string): string | null {
  const passed = planLocalDate(watched, zone);
  return passed && hasPassed(watched, zone, now) ? passed : null;
}
/** What moving on comes to once the next plan after `passed` is known (`next`: null while none is planned). */
export function movedTo(watched: WatchedPlan, zone: string | null, passed: string, next: PlanOption | null): Exclude<MoveOn, { kind: "stay" }> {
  // Never "moves" to one that isn't after the passed day (a fallback list may hold it), nor to the same plan: that one, on
  // a later day now, is still to come, so it is never taken for "nothing newer planned" (Codex review 3, M2).
  const nextDate = next ? planLocalDate(next, zone) : null;
  if (!next || !nextDate || nextDate <= passed) return { kind: "waiting", passed, line: waitingText(watched.serviceName) };
  if (next.id === watched.planId) return { kind: "rescheduled", plan: next, passed };
  return { kind: "moved", plan: next, passed, line: movedText(next, watched.serviceName, passed, zone) };
}

/**
 * Decides whether to move on, and to what: asks `nextPlan` (onboarding-bridge.ts `onboarding.nextPlan`) for the same
 * service's first plan after the passed plan's local date only when that date has passed. A failed ask rejects as the
 * bridge does; the caller keeps the plan it has and tries again at the next check. A check while Ozzie is closed decides
 * the same way (`passedDay`, then `movedTo`; engine/closed-run.ts), with native code's own `next_plan` read.
 */
export async function moveOn(watched: WatchedPlan, zone: string | null, now: string,
  nextPlan: (serviceTypeId: string, afterDate: string) => Promise<PlanOption | null>): Promise<MoveOn> {
  const passed = passedDay(watched, zone, now);
  if (!passed) return { kind: "stay" };
  return movedTo(watched, zone, passed, await nextPlan(watched.serviceTypeId, passed));
}

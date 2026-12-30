// The watched plan's date and service times (no names), as App keeps them so the pages name its real day from launch,
// before a check has read it (App.tsx `watchedDay`). Pure, so a check while Ozzie is closed (engine/closed-run.ts) names
// the day of its notice exactly as the page does.

export const WATCHED_DAY = "ozzie.watched-day.v1";
/** As many service times of a plan as are kept, as many as native lists of one (sunday_picker.rs PLAN_TIMES). */
const KEPT_TIMES = 25;
/** The service times kept of a plan: with more than are kept, the last one is among them, since it says which day is the plan's last. */
export function keptTimes(times: readonly string[]): string[] {
  if (times.length <= KEPT_TIMES) return [...times];
  const last = times.reduce((a, b) => Date.parse(b) > Date.parse(a) ? b : a);
  return [...times.filter(t => t !== last).slice(0, KEPT_TIMES - 1), last];
}
/** What is kept of the plan Settings watch: its date, service times, the church's zone, the service's own name, and when it was given that day in the place of one that was over (move-on.ts KeptDay). */
export interface WatchedDay { sort_date: string | null; times: string[]; zone: string | null; service: string | null; since?: string }
/** A kept moment, when it is one. */
export const keptSince = (v: unknown): { since?: string } => typeof v === "string" && Number.isFinite(Date.parse(v)) ? { since: v } : {};
/** The kept value for `planId`, or null when what is kept is of another plan or doesn't read. */
export function watchedDayOf(raw: string | null | undefined, planId: string): WatchedDay | null {
  try {
    const v = JSON.parse(raw ?? "null") as { planId?: unknown; sort_date?: unknown; times?: unknown; zone?: unknown; service?: unknown; since?: unknown } | null;
    if (!v || v.planId !== planId) return null;
    return { sort_date: typeof v.sort_date === "string" ? v.sort_date : null, times: Array.isArray(v.times) ? keptTimes(v.times.filter((t): t is string => typeof t === "string" && Number.isFinite(Date.parse(t)))) : [],
      zone: typeof v.zone === "string" ? v.zone : null, service: typeof v.service === "string" ? v.service.slice(0, 120) : null, ...keptSince(v.since) };
  } catch { return null; }
}

// The watched plan's date and service times (no names), as App keeps them so the pages name its real day from launch,
// before a check has read it (App.tsx `watchedDay`). Pure, so a check while Ozzie is closed (engine/closed-run.ts) names
// the day of its notice exactly as the page does.

export const WATCHED_DAY = "ozzie.watched-day.v1";
/** What is kept of the plan Settings watch: its date, service times, the church's zone, and the service's own name. */
export interface WatchedDay { sort_date: string | null; times: string[]; zone: string | null; service: string | null }
/** The kept value for `planId`, or null when what is kept is of another plan or doesn't read. */
export function watchedDayOf(raw: string | null | undefined, planId: string): WatchedDay | null {
  try {
    const v = JSON.parse(raw ?? "null") as { planId?: unknown; sort_date?: unknown; times?: unknown; zone?: unknown; service?: unknown } | null;
    if (!v || v.planId !== planId) return null;
    return { sort_date: typeof v.sort_date === "string" ? v.sort_date : null, times: Array.isArray(v.times) ? v.times.filter((t): t is string => typeof t === "string").slice(0, 12) : [],
      zone: typeof v.zone === "string" ? v.zone : null, service: typeof v.service === "string" ? v.service.slice(0, 120) : null };
  } catch { return null; }
}

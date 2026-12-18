// One upcoming plan as native code describes it (sunday_picker.rs PlanNext), checked as untrusted data: the page's own
// check (onboarding-bridge.ts re-exports it) and a check while Ozzie is closed's (engine/closed-run.ts). Pure.

export const plain = (v: unknown): v is Record<string, unknown> => {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};
export const id = (v: unknown): v is string => typeof v === "string" && /^[1-9]\d{0,31}$/u.test(v);
/** Display text from Planning Center (a service's or plan's own name): one line, no control or invisible characters, 120 at most. */
export function displayText(v: unknown, max = 120): string | null {
  if (typeof v !== "string") return null;
  const clean = v.normalize("NFKC").replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, " ").replace(/\s+/gu, " ").trim();
  return clean ? [...clean].slice(0, max).join("") : null;
}
export const instant = (v: unknown): v is string => typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v));
export const wallClock = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u.test(v) && v.length <= 40;

/** One upcoming plan. `sort_date` is Planning Center's local wall-clock time; `times` the plan's service starts as instants. */
export interface PlanOption { id: string; sort_date: string; title: string | null; series_title: string | null; times: string[] }
export function parsePlan(v: unknown): PlanOption | null {
  if (!plain(v) || !id(v.id) || !wallClock(v.sort_date)) return null;
  const times = v.times_read === false || !Array.isArray(v.times) ? [] : v.times.filter(instant).slice(0, 12);
  return { id: v.id, sort_date: v.sort_date, title: displayText(v.title), series_title: displayText(v.series_title), times };
}

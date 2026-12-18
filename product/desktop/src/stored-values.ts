// The page's stored Settings and Church rules, as it reads them, from any store (sunday-source.ts keeps them in this
// device's storage). Pure, so a check while Ozzie is closed (engine/closed-run.ts) takes them exactly as the page does.
import type { SundayRules } from "../../../core/src/sunday-capture.js";

export interface Settings { clientId: string; organization: string; serviceTypeId: string; planId: string }
export const SETTINGS = "ozzie.settings.v1", RULES = "ozzie.rules.v1";
export const defaultRules: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const NO_SETTINGS: Settings = { clientId: "", organization: "", serviceTypeId: "", planId: "" };

/** A stored value over its defaults, or the defaults when there is none or it doesn't read. */
export function storedValue<T>(raw: string | null | undefined, fallback: T): T {
  try { return raw ? { ...fallback, ...JSON.parse(raw) as T } : fallback; }
  catch { return fallback; }
}
export const settingsOf = (raw: string | null | undefined) => storedValue<Settings>(raw, NO_SETTINGS);
export const rulesOf = (raw: string | null | undefined) => storedValue<SundayRules>(raw, defaultRules);

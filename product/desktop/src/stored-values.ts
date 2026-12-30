// The page's stored Settings and Church rules, as it reads them, from any store (sunday-source.ts keeps them in this
// device's storage). Pure, so a check while Ozzie is closed (engine/closed-run.ts) takes them exactly as the page does.
import type { SundayRules } from "../../../core/src/sunday-capture.js";

export interface Settings { clientId: string; organization: string; serviceTypeId: string; planId: string }
/** As kept: of the church used (connection.ts `churchUsed`), and the IDs typed for another beside them (`typedIn`). */
type Kept = Settings & { typed?: Pick<Settings, "clientId" | "organization"> };
export const SETTINGS = "ozzie.settings.v1", RULES = "ozzie.rules.v1";
export const defaultRules: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const NO_SETTINGS: Settings = { clientId: "", organization: "", serviceTypeId: "", planId: "" };

/** A stored value over its defaults, or the defaults when there is none or it doesn't read. */
export function storedValue<T>(raw: string | null | undefined, fallback: T): T {
  try { return raw ? { ...fallback, ...JSON.parse(raw) as T } : fallback; }
  catch { return fallback; }
}
export const settingsOf = (raw: string | null | undefined): Settings => { const { typed: _typed, ...own } = storedValue<Kept>(raw, NO_SETTINGS); void _typed; return own; };
/** The same with the IDs last typed in Settings' own boxes, whichever church they are of. */
export const typedIn = (raw: string | null | undefined): Settings => ({ ...settingsOf(raw), ...storedValue<Kept>(raw, NO_SETTINGS).typed });
export const rulesOf = (raw: string | null | undefined) => storedValue<SundayRules>(raw, defaultRules);

// A check's brief as of a moment, calculated once and handed out again: App's clock ticks each second, and each tick asks
// for every service's brief several times over (its page, the count, which service shows a day's rooms). Pure apart from
// what it keeps, which goes with the check itself.
import { buildSundayBrief, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { LIVE_CHECK_VALID_MS, type SundayCapture, type SundayRules } from "../../../core/src/sunday-capture.js";

const kept = new WeakMap<SundayCapture, { rules: SundayRules; moment: string; brief: SundayBrief }>();

/**
 * What of `now` a brief can depend on: its minute, and to the instant how many of the check's reads were made by then and
 * how many are out of date (coverage.ts, sunday-brief.ts `stale`), so nothing is ever current a second longer than it is.
 */
function momentOf(capture: SundayCapture, now: string): string {
  const at = Date.parse(now);
  let made = 0, old = 0;
  for (const r of capture.reads) { const read = Date.parse(r.checked_at); if (read <= at) made++; if (read + LIVE_CHECK_VALID_MS < at) old++; }
  return `${Math.floor(at / 60_000)} ${made} ${old}`;
}

/** `buildSundayBrief` of a church's own check (never the example's): the same brief until the minute, a read's age or the rules change. */
export function briefAt(capture: SundayCapture, rules: SundayRules, now: string): SundayBrief {
  const moment = momentOf(capture, now), had = kept.get(capture);
  if (had && had.rules === rules && had.moment === moment) return had.brief;
  const brief = buildSundayBrief(capture, rules, now);
  kept.set(capture, { rules, moment, brief });
  return brief;
}

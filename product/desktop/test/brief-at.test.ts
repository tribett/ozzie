// A check's brief handed out again (brief-at.ts) is always the one calculated for that very moment, to the second its
// reads go out of date, and is calculated again only when the minute, a read's age or the rules change. Fictional data only.
import { describe, expect, it } from "vitest";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import { briefAt } from "../src/brief-at.js";

const RULES: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };

describe("a check's brief, kept for the moment it is of", () => {
  it("is the one calculated for that moment, before its reads were made, as each goes out of date and after", () => {
    const whole = nov22Capture(), read = Date.parse(whole.reads[0]!.checked_at);
    // One read made twenty seconds after the others: each goes out of date at its own time.
    const check = { ...whole, reads: whole.reads.map((r, i) => ({ ...r, checked_at: new Date(read + (i === whole.reads.length - 1 ? 20_000 : 0)).toISOString() })) };
    const half = 30 * 60_000, seen = new Set<boolean | undefined>();
    for (const after of [-1000, 0, 1000, 19_999, 20_000, 60_000, half - 1, half, half + 1, half + 19_999, half + 20_000, half + 20_001, half + 90_000, 30 * 86_400_000]) {
      const now = new Date(read + after).toISOString(), brief = briefAt(check, RULES, now);
      expect(brief, now).toEqual(buildSundayBrief(check, RULES, now));
      seen.add(brief.stale);
    }
    expect(seen.size).toBe(2);
  });

  it("is the same one within a minute, and another for other rules", () => {
    const check = nov22Capture(), first = briefAt(check, RULES, "2026-11-20T15:10:05Z");
    expect(briefAt(check, RULES, "2026-11-20T15:10:59Z")).toBe(first);
    expect(briefAt(check, RULES, "2026-11-20T15:11:00Z")).not.toBe(first);
    const other: SundayRules = { ...RULES, checkInAfterSundaysInARow: 2 };
    expect(briefAt(check, other, "2026-11-20T15:11:00Z")).toEqual(buildSundayBrief(check, other, "2026-11-20T15:11:00Z"));
  });
});

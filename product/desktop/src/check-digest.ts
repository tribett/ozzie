// What a finished Planning Center check is compared by, and its print: pure, from the saved check, the church's rules and
// the time given, with no page, storage or network. Keeping watch (proactive.ts) uses it on every check, and a check
// while Ozzie is closed (docs/planning/mobile-checks-while-closed.md 2.2) runs the very same code, bundled
// (engine/findings.ts), in the phone's own script engine.
import { foundOf, stableFindingKey } from "../../../core/src/finding-feedback.js";
import { ownWords } from "../../../core/src/kids-rules.js";
import { sundayOperations, type OperationsOptions, type SundayOperations } from "../../../core/src/operations-capture.js";
import { asBefore, buildSundayBrief, type SundayBrief } from "../../../core/src/sunday-brief.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import { recordSundayCheck, type SundayCheckRecord } from "../../../core/src/sunday-changes.js";

/**
 * What a finished check is compared by: the church and service it is of, its name-free record (sunday-changes.ts), the
 * brief and rooms it shows, and whether every read completed. Null: not a live read of the church watched now, so nothing
 * is compared, kept or told.
 */
export interface CheckDigest {
  /** The church: Planning Center's organization, or `<system>:<church id>`. */
  owner: string;
  plan_id: string;
  record: SundayCheckRecord;
  brief: SundayBrief;
  ops: SundayOperations | null;
  /** Every read ended whole (or wasn't asked for): only then can a check count as having found nothing new. */
  complete: boolean;
}
/**
 * Planning Center's live check, as the schedule has always compared it. `part`: for another service than the first, the
 * rooms and group meetings its part of the Services page shows (core operations-capture.ts OperationsOptions).
 */
export function checkDigest(capture: SundayCapture, rules: SundayRules, now: string, part: Pick<OperationsOptions, "followUps" | "rooms"> = {}): CheckDigest | null {
  if (capture.kind !== "live") return null;
  return {
    owner: capture.organization, plan_id: capture.plan_id, record: recordSundayCheck(capture, rules, now),
    brief: buildSundayBrief(capture, rules, now), ops: sundayOperations(capture, rules, { now, ...part }),
    complete: capture.reads.every(r => r.outcome === "ok" || r.outcome === "not-requested"),
  };
}

/**
 * When things were read, and the row-order ids and "Why I flagged this" lines that carry it: left out of a check's print.
 * So are a role's plain reasons under its card's title (`role_facts`), which repeat Why I flagged this in the system's
 * order: the print is as it was before they were shown (polish 2026-11-21). And its `role_gaps`, for the same reason.
 */
const READ_TIMES: ReadonlySet<string> = new Set(["id", "why", "source", "checked_at", "check_time", "valid_until", "evaluated_at", "stale", "role_facts", "role_gaps"]);
/**
 * What a check shows, as a short hash (cyrb53): the service page's findings and, while current, its rooms, follow-ups and
 * group meetings, without when anything was read. Two checks that show the same have the same print. Ids and fixed words
 * go in; only the hash is kept. A room or follow-up finding's id names the read it came from (its binding's access_epoch
 * is the check's start, operations-capture.ts), so it goes in as its stable key, as foundOf keeps it.
 */
export function shownPrint(brief: SundayBrief, ops: SundayOperations | null): string {
  const fresh = ops && !ops.stale ? ops : null;
  const result = fresh?.result ? { status: fresh.result.status, findings: fresh.result.findings, uncertainties: fresh.result.uncertainties, unchecked: fresh.result.unchecked_scope_ids } : null;
  const text = JSON.stringify([brief.findings.map(f => ownWords(asBefore(f))), result, fresh?.group_meetings ?? null],
    (k, v: unknown) => READ_TIMES.has(k) ? undefined : k === "finding_id" && typeof v === "string" ? stableFindingKey(v) : v);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** A check's findings as Keeping watch takes them from it: the digest, every finding's kept key, and its print. */
export interface CheckFindings extends CheckDigest { found: ReturnType<typeof foundOf>; print: string }
/** `checkDigest` with what Keeping watch then takes from it (proactive.ts afterCapture: foundOf, shownPrint). */
export function checkFindings(capture: SundayCapture, rules: SundayRules, now: string, part: Pick<OperationsOptions, "followUps" | "rooms"> = {}): CheckFindings | null {
  const digest = checkDigest(capture, rules, now, part);
  return digest && { ...digest, found: foundOf(digest.brief, digest.ops), print: shownPrint(digest.brief, digest.ops) };
}

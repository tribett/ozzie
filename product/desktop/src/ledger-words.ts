// The closed words kept beside each task of the task ledger on this device (harness-bridge.ts localTriggers, ledger-
// triggers.ts): how it started, how a verified answer ended, and what a check found. Pure, with no page, storage or
// native import, so a check while Ozzie is closed (engine/closed-run.ts) keeps them exactly as the page does.
import { TEMPLATE_IDS, type RunTrigger, type TemplateId } from "../../../core/src/harness/responsibilities.js";

/**
 * How a check of the service started, or that a question was answered on this Mac without the AI, kept on this Mac by task
 * id. "while-closed": a check while Ozzie was closed, on a phone (docs/planning/mobile-checks-while-closed.md 2.1 step 6).
 */
export type CheckTrigger = "automatic" | "manual" | "on-this-mac" | "while-closed";
/**
 * How any task started, kept on this Mac by task id beside the ledger (which has no field for it): a Sunday check's
 * trigger, a question answered on this Mac, a job's run (`job:<template>:<trigger>`), or "Ask Ozzie to look at who could
 * help" from a Sunday card. Closed, name-free words only.
 */
export type TaskStart = CheckTrigger | `job:${TemplateId}:${RunTrigger}` | "who-could-help";
/** How a verified answer ended, kept the same way: which closed answer form it took. Never its facts or words. */
export type TaskEnd = "facts" | "not-covered" | "nothing-needs-a-decision" | "draft";
export const TASK_ENDS: readonly TaskEnd[] = ["facts", "not-covered", "nothing-needs-a-decision", "draft"];
/**
 * What a finished check of the service found, kept on this Mac by task id (proactive.ts `afterCapture`). "nothing-new":
 * every read completed, the check right before it was of the same service, nothing changed (not even what the person's
 * Church rules keep out of notices) and it showed exactly what that one did; "changes": something changed. Absent means
 * not known (a first look at a service, a saved copy, a check kept before this was), and then nothing is folded.
 */
export type CheckFound = "changes" | "nothing-new";
export const CHECK_FOUND: readonly CheckFound[] = ["changes", "nothing-new"];
const RUN_TRIGGERS: readonly RunTrigger[] = ["start", "scheduled", "catch-up", "retry", "change", "manual"];
/** Whether text is a TaskStart (what the local store accepts back). */
export function isTaskStart(value: unknown): value is TaskStart {
  if (value === "automatic" || value === "manual" || value === "on-this-mac" || value === "while-closed" || value === "who-could-help") return true;
  const m = typeof value === "string" ? /^job:([a-z-]+):([a-z-]+)$/u.exec(value) : null;
  return Boolean(m && (TEMPLATE_IDS as readonly string[]).includes(m[1]!) && (RUN_TRIGGERS as readonly string[]).includes(m[2]!));
}

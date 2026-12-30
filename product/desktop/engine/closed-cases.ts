// The cases a check while Ozzie is closed must answer exactly as the page's own code does (docs/planning/
// mobile-checks-while-closed.md, slice 3): whether one is due, which plans it reads, and what a run comes to (a first
// check, changes with a notice asked for and then sent, quiet hours, a run cut short, failures). closed-run.test.ts writes
// them, with the page's answer to each, to closed-cases.json, which every engine run reads: Node and JavaScriptCore on the
// Mac (jsc-check.swift) and core/native-auth's own JavaScriptCore run. Invented data only: no real person or church.
import { CHECKED, nov22Capture } from "../../../core/src/fictional-sunday.js";
import type { SundayCapture } from "../../../core/src/sunday-capture.js";
import { runOf, type ClosedPlanInput, type ClosedRunInput, type StoredValues } from "./closed-run.js";

/** Which engine entry a case calls. */
export type ClosedEntry = "closedDue" | "closedPlan" | "closedRun";
export interface ClosedCase { name: string; entry: ClosedEntry; input: ClosedPlanInput | ClosedRunInput }

const ZONE = "America/Chicago";
const SETTINGS = JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "1500", planId: "92902197" });
const BASE: StoredValues = { "ozzie.settings.v1": SETTINGS };

/** The fictional Sunday, read at `iso`, optionally changed (as proactive.test.ts reads it). */
export function captureAt(iso: string, change?: (c: SundayCapture) => void): SundayCapture {
  const c = nov22Capture();
  change?.(c);
  const delta = Date.parse(iso) - Date.parse(c.completed_at);
  const shift = (t: string) => new Date(Date.parse(t) + delta).toISOString();
  return { ...c, started_at: shift(c.started_at), completed_at: shift(c.completed_at), reads: c.reads.map(r => ({ ...r, checked_at: shift(r.checked_at) })) };
}
type Row = { id: string; attributes: Record<string, unknown> };
const rows = (c: SundayCapture, collection: string) => c.reads.find(r => r.collection === collection)!.body!.data as Row[];
/** A confirmed person declines and a need grows: two urgent changes. */
export const decline = (c: SundayCapture) => {
  rows(c, "team_members").find(m => m.id === "401")!.attributes.status = "D";
  rows(c, "needed_positions").find(n => n.attributes.team_position_name === "Greeter")!.attributes.quantity = 2;
};
/** A second confirmed person declines too. */
export const declineMore = (c: SundayCapture) => { rows(c, "team_members").find(m => m.id === "402")!.attributes.status = "D"; };
/** Another service watched (Youth Night), read at `iso`: the same fictional people, its own plan. */
export function otherAt(iso: string, change?: (c: SundayCapture) => void): SundayCapture {
  const c = captureAt(iso, change);
  const plan = c.reads.find(r => r.collection === "plan")!;
  return { ...c, service_type_id: "1600", plan_id: "93000001",
    reads: c.reads.map(r => r === plan ? { ...r, body: { data: { ...(r.body!.data as Row), id: "93000001" } } } : r) };
}
const ranOut = (c: SundayCapture) => { c.reads.find(r => r.collection === "team_members")!.outcome = "timeout"; };

// As native code gives the time (rfc3339, with milliseconds), so a native run of the same case answers byte for byte.
const LATER = "2026-11-20T16:00:00.000Z";
const QUIET = "2026-11-21T04:00:00.000Z";
/** 8 AM in the church's zone: quiet hours (9 PM to 7 AM) are over. */
const MORNING = "2026-11-21T14:00:00.000Z";
const ALSO = JSON.stringify({ organization: "1001", services: [{ serviceTypeId: "1600", planId: "93000001", name: "Youth Night", sort_date: "2026-11-22T18:00:00Z",
  times: [], zone: null, past: [] }] });
const run = (name: string, values: StoredValues, now: string, reads: ClosedRunInput["reads"], more: Partial<ClosedRunInput> = {}): ClosedCase =>
  ({ name, entry: "closedRun", input: { device: "iphone", values, now, timeZone: ZONE, church: "1001", startedAt: now, reads, ...more } });
const main = (capture: SundayCapture | null, failure?: { error: unknown; connect: boolean }): ClosedRunInput["reads"][number] =>
  ({ serviceTypeId: "1500", planId: "92902197", main: true, task: "0b5d7a52-6a3f-4c49-9a43-2f1e3c4d5e6f", ...(capture ? { capture } : {}), ...(failure ? { failure } : {}) });
const other = (capture: SundayCapture): ClosedRunInput["reads"][number] => ({ serviceTypeId: "1600", planId: "93000001", main: false, capture });
/** `values` with a run's writes. */
const after = (values: StoredValues, input: ClosedRunInput) => ({ ...values, ...runOf(input).writes });

export function closedCases(): ClosedCase[] {
  const first = run("a first check: the baseline, nothing told", BASE, CHECKED, [main(captureAt(CHECKED))]);
  const known = after(BASE, first.input as ClosedRunInput);
  const changes = run("changes an hour later: a notice asked for", known, LATER, [main(captureAt(LATER, decline))]);
  const held = run("changes in quiet hours: held", known, QUIET, [main(captureAt(QUIET, decline))]);
  const heldValues = after(known, held.input as ClosedRunInput);
  // Nothing read: the day the notice names comes from the newest saved check, as native code finds it.
  const released = run("quiet hours over, nothing due: the held notice released, nothing read", heldValues, MORNING, [],
    { releaseOnly: true, latest: { 92902197: captureAt(QUIET, decline) } });
  const both = run("quiet hours over, a held notice and new changes: one notice", heldValues, MORNING, [main(captureAt(MORNING, c => { decline(c); declineMore(c); }))]);
  // Due when quiet hours end, nothing new read: only the held notice (review 3, M).
  const heldOnly = run("quiet hours over, a held notice and nothing new: only the held one", heldValues, MORNING, [main(captureAt(MORNING, decline))]);
  const twoFirst = run("two services: a first check of each", { ...BASE, "ozzie.also-watched.v1": ALSO }, CHECKED, [main(captureAt(CHECKED)), other(otherAt(CHECKED))]);
  const twoKnown = after({ ...BASE, "ozzie.also-watched.v1": ALSO }, twoFirst.input as ClosedRunInput);
  const twoWorse = run("two services worse: one notice", twoKnown, LATER, [main(captureAt(LATER, decline)), other(otherAt(LATER, decline))]);
  const notStarted = run("nothing could start (no time for a sign-in renewal): interrupted, recorded", known, "2026-11-20T16:05:00.000Z", [],
    { outOfTime: true, notStarted: true });
  const schedule = (s: object) => JSON.stringify({ version: 1, paused: false, next_run_at: "2026-11-20T14:30:00.000Z", next_trigger: "scheduled", waiting_since: null,
    running: null, last_run: null, failures: 0, held: null, ...s });
  return [
    { name: "due: the next check's time has come", entry: "closedDue", input: { values: { ...BASE, "ozzie.proactive.schedule.v1": schedule({}) }, now: CHECKED, timeZone: ZONE, church: "1001" } },
    { name: "not due: paused", entry: "closedDue", input: { values: { ...BASE, "ozzie.proactive.schedule.v1": schedule({ paused: true }) }, now: CHECKED, timeZone: ZONE, church: "1001" } },
    { name: "not due: another church connected", entry: "closedDue", input: { values: { ...BASE, "ozzie.proactive.schedule.v1": schedule({}) }, now: CHECKED, timeZone: ZONE, church: "2002" } },
    { name: "not due: no service chosen", entry: "closedDue", input: { values: {}, now: CHECKED, timeZone: ZONE, church: "1001" } },
    { name: "plans: the one in Settings and another service, forms off for it", entry: "closedPlan",
      input: { values: { ...BASE, "ozzie.also-watched.v1": ALSO, "ozzie.rules.v1": JSON.stringify({ sundayLeads: [], checkInAfterSundaysInARow: 3, forms: { on: true, watched: ["77"] } }) },
        now: CHECKED, timeZone: ZONE, church: "1001" } },
    { name: "plans: the other service's day has passed, its next plan asked for", entry: "closedPlan",
      input: { values: { ...BASE, "ozzie.also-watched.v1": ALSO }, now: "2026-11-23T15:00:00Z", timeZone: ZONE, church: "1001" } },
    { name: "plans: the next plan read, and read instead", entry: "closedPlan",
      input: { values: { ...BASE, "ozzie.also-watched.v1": ALSO }, now: "2026-11-23T15:00:00Z", timeZone: ZONE, church: "1001",
        next: { 1600: { id: "93000002", sort_date: "2026-11-29T18:00:00Z", title: null, series_title: null, times: [] } } } },
    { name: "plans: none planned yet, the plan stays", entry: "closedPlan",
      input: { values: { ...BASE, "ozzie.also-watched.v1": ALSO }, now: "2026-11-23T15:00:00Z", timeZone: ZONE, church: "1001", next: { 1600: null } } },
    first,
    changes,
    { ...changes, name: "changes an hour later: the notice sent", input: { ...changes.input as ClosedRunInput, delivered: ["sent"] } },
    { ...changes, name: "changes an hour later: the phone couldn't show it", input: { ...changes.input as ClosedRunInput, delivered: ["unavailable"] } },
    held,
    released,
    { ...released, name: "quiet hours over, nothing due: the held notice sent", input: { ...released.input as ClosedRunInput, delivered: ["sent"] } },
    run("quiet hours still on, nothing due: the held notice waits", heldValues, "2026-11-21T05:00:00.000Z", [], { releaseOnly: true }),
    // Another church signed in to since: nothing of the first one's is told, and what changed there stays its own (Codex review 18, C1).
    run("quiet hours over, another church in use: the first one's held notice is never told",
      { ...heldValues, "ozzie.settings.v1": JSON.stringify({ ...JSON.parse(heldValues["ozzie.settings.v1"]!) as object, organization: "2002" }) },
      MORNING, [main(null, { error: { "sunday-check": "denied" }, connect: false })], { church: "2002" }),
    both,
    { ...both, name: "quiet hours over, a held notice and new changes: the one notice sent", input: { ...both.input as ClosedRunInput, delivered: ["sent"] } },
    heldOnly,
    twoFirst,
    twoWorse,
    { ...twoWorse, name: "two services worse: the one notice not shown", input: { ...twoWorse.input as ClosedRunInput, delivered: ["unavailable"] } },
    run("a read cut short by the run's time: interrupted, never compared", known, LATER, [main(captureAt(LATER, c => { decline(c); ranOut(c); }))]),
    run("the run's time ran out before a read: interrupted", known, "2026-11-20T16:02:00Z", [], { outOfTime: true }),
    notStarted,
    run("nothing could start again: not recorded again", after(known, notStarted.input as ClosedRunInput), "2026-11-20T16:20:00.000Z", [],
      { outOfTime: true, notStarted: true }),
    run("Planning Center refused the read: a failure", known, LATER, [main(null, { error: { "sunday-check": "denied" }, connect: false })], { device: "android" }),
    run("the sign-in couldn't be renewed on an iPhone: a failure in the iPhone's words", known, LATER,
      [main(null, { error: { "sign-in-not-renewed": "denied" }, connect: false })]),
    run("no connection at all: recorded once, not a failure in a row", known, LATER, [main(null, { error: { "sunday-check": "network" }, connect: true })]),
    run("another service couldn't be read: its own failure", { ...known, "ozzie.also-watched.v1": ALSO }, LATER,
      [main(captureAt(LATER)), { serviceTypeId: "1600", planId: "93000001", main: false, failure: { error: { "sunday-check": "denied" }, connect: false } }]),
  ];
}

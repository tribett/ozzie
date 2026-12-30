// With every service watched passed, the church's follow-ups are all Ozzie still counts (issue 229): Ask answers about them
// from them alone, on this Mac, and never says of the services that nothing is open. Fixed fictional data only.
import { describe, expect, it } from "vitest";
import { nov22Capture } from "../../src/fictional-sunday.js";
import { withFictionalOperations } from "../../src/fictional-operations.js";
import { followUpsAnswer } from "../../src/harness/compose.js";
import type { HarnessData } from "../../src/harness/index.js";
import { sundayOperations, type SundayOperations } from "../../src/operations-capture.js";
import { buildSundayBrief } from "../../src/sunday-brief.js";

const rules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const capture = withFictionalOperations(nov22Capture());
const operations = sundayOperations({ ...capture, reads: capture.reads.filter(r => !/^(?:groups|calendar)_/u.test(r.collection)) }, rules, { now: capture.completed_at, rooms: false })!;
const data = (o: Partial<HarnessData> = {}): HarnessData => ({ capture, brief: null, operations, decisions: [], rules, attention: null, granted: ["services"], mode: "live", connected: true, followUpsOnly: true, ...o });
const said = (typed: string, o?: Partial<HarnessData>) => { const a = followUpsAnswer(data(o), typed); return a && a.paragraphs.map(a.fill); };
const none: SundayOperations = { ...operations, result: { ...operations.result!, findings: [] }, clear: ["follow-ups"] };

describe("the church's follow-ups with no service counted", () => {
  it.each(["Which follow-ups have no owner?", "Any followups?", "What follow ups are overdue?", "What still needs a decision?", "Anything outstanding?"])("answers %s with each one", typed => {
    expect(said(typed)).toEqual([expect.stringMatching(/^Welcome follow-up \(fictional\), step [^,]+, was due .+ and has no owner\.$/u)]);
  });

  it.each(["Who could cover Greeter?", "Who is serving?", "Did anyone follow up with the greeters?", "Write a follow-up note", "Send the follow-ups a message", "How many people are pending?"])("leaves %s to what it waits for", typed => {
    expect(said(typed)).toBeNull();
  });

  it("a question naming one service is about that one: they are said only when it asks for them (Codex review 6, M3)", () => {
    expect(followUpsAnswer(data(), "What still needs a decision at Youth Night?", true)).toBeNull();
    expect(followUpsAnswer(data(), "Which follow-ups have no owner at Youth Night?", true)).not.toBeNull();
  });

  it("holds no name in what is kept of the answer, only in what is shown", () => {
    const a = followUpsAnswer(data(), "Which follow-ups have no owner?")!;
    expect(JSON.stringify([a.paragraphs, a.evidence])).not.toMatch(/Welcome|guest/u);
    expect(a.evidence).toMatchObject([{ tool: "followups.unowned", source: "Planning Center People", check_time: operations.checked_at, completeness: "complete" }]);
  });

  it("with none found, says so only to a question about follow-ups, and only when all of them were read", () => {
    expect(said("Which follow-ups have no owner?", { operations: none })).toEqual(["No overdue follow-ups without an owner were found."]);
    expect(said("What still needs a decision?", { operations: none })).toBeNull();
    expect(said("Which follow-ups have no owner?", { operations: { ...none, clear: [], not_checked: ["Follow-ups weren't read."] } })).toEqual(["Follow-ups weren't fully checked, so this isn't the same as none overdue."]);
  });

  it("says nothing of them once out of date, not read, or beside a service that counts", () => {
    for (const o of [{ operations: { ...operations, stale: true } }, { operations: null }, { followUpsOnly: false }, { brief: buildSundayBrief(capture, rules, capture.completed_at) }]) expect(said("Which follow-ups have no owner?", o)).toBeNull();
  });
});

// Structured answers (review 2026-11-14 section C): the model only chooses fact ids, and Ozzie writes the answer on
// this Mac from fixed sentences, in its own order, with drafts only ever the drafting tool's text. Fictional data.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AgentStepReply, AgentStepRequest, ModelStep, ToolEnvelope } from "../../src/harness/contract.js";
import { bundledSkills } from "../../src/harness/bundled-skills.js";
import {
  ALSO_ON_SUNDAY, alsoOnPage, backgroundSentence, BACKGROUND_OFF, BACKGROUND_ON_FILE, BACKGROUND_UNCONFIRMED, chosenSources, composeAnswer, DECISION_QUESTION, decisionsLeftOut, DRAFT_INTRO, followUpsAnswer, isDecisionQuestion, KEPT_HERE,
  kidsAnswer, kidsQuestion, kidsWording, KIDS_MEMBERS_UNREAD, MEMBERS_UNREAD, NO_KIDS_TEAM, NOBODY_SCHEDULED, nobodyScheduled, NOTHING_IN_WHAT_WAS_READ, NOTHING_OPEN, ON_SUNDAY, onPage, openDecisions, setAside, NOT_COVERED_MORE, CANT_TELL, NOT_FREE, NOT_RANKED, NOTHING_TO_DECIDE, composeFacts,
} from "../../src/harness/compose.js";
import { anyoneAcross } from "../../src/kids-rules.js";
import { envelopeProblems } from "../../src/harness/fixed.js";
import { Harness } from "../../src/harness/index.js";
import { HarnessSession, restoreLabels, showTimes } from "../../src/harness/session.js";
import { HarnessTools, type HarnessData } from "../../src/harness/tools.js";
import { TsLoop } from "../../src/harness/ts-loop.js";
import { CHECKED, nov22Capture, TEAMS, withFictionalBackgroundChecks } from "../../src/fictional-sunday.js";
import type { SundayCapture, SundayRules } from "../../src/sunday-capture.js";
import { buildSundayBrief, sundayShownCount, type Finding } from "../../src/sunday-brief.js";
import { sundayOperations } from "../../src/operations-capture.js";
import { dayWords, SUNDAY_WORDS, UNKNOWN_WORDS, type DayWords } from "../../src/service-day.js";
import { wednesdayWithEverything } from "../fixtures/service-days/wednesday.js";
import { briefTarget, followUpTarget, roomTarget, type CorrectionEntry } from "../../src/finding-feedback.js";
import { applyDecisions, decide } from "../../src/sunday-decisions.js";
import { choiceOf, KEPT_EVERY, kidsAsks } from "./kids-questions.js";
import { allEnvelopes, crowded, FIXTURES, FRESH, harnessData, KIDS_RULES, LEAD_RULES, RULES, twoServices } from "./fixtures.js";

const skills = await bundledSkills();
const signal = new AbortController().signal;
type Turn = (r: AgentStepRequest) => AgentStepReply;
const call = (name: string, args: Record<string, unknown> = {}): AgentStepReply => ({ content: "", tool_calls: [{ id: "c", name, arguments: JSON.stringify(args) }], finish: "tool_calls" });
const answer = (o: unknown): AgentStepReply => ({ content: JSON.stringify(o), tool_calls: [], finish: "stop" });
const results = (r: AgentStepRequest) => r.messages.flatMap(m => m.role === "tool" ? [JSON.parse(m.content) as { tool: string; payload: Record<string, unknown> }] : []);
const roleIn = (r: AgentStepRequest) => /\[Role \d+\]/u.exec(r.messages[1]!.content)![0];
type Person = { fact: string; person: string; status: string; role: string };

/** One question through the real harness with a scripted model; the answer composed and restored on this Mac. */
async function ask(question: string, turns: Turn[], data = harnessData()) {
  let n = 0;
  const model: ModelStep = async request => turns[n++]!(request);
  const h = new Harness({ workspace_id: "fictional", data, skills, runtime: new TsLoop(), model, now: () => FRESH, newId: () => "00000000-0000-4000-8000-0000000000aa" });
  const res = await h.ask(question);
  if (!res.ok) throw new Error(res.refusal);
  expect(res.outcome.status, `${question}: ${res.outcome.code}`).toBe("verified");
  const c = composeAnswer(res.outcome.answer!, res.outcome.evidence);
  return { ...c, restored: c.paragraphs.map(p => h.restore(p, { sender: "Pat" })), draftShown: c.draft ? h.restore(c.draft, { sender: "Pat", firstNames: true }) : null };
}

describe("who could help, as one line about the list (review K)", () => {
  it("says how many people the check listed, never in what order, counting those left out to fit", () => {
    // The app's card shows them alphabetically and Ask in person-id order: the line names neither.
    const envelope = (people: number, cut = 0): ToolEnvelope => ({
      tool: "sunday.who_could_help", source: "Planning Center Services", check_time: FRESH, completeness: cut ? "partial" : "complete",
      payload: {
        fact: "f1", asked_for: { role: "[Role 1]" },
        people: Array.from({ length: people }, (_, i) => ({ fact: `f${i + 2}`, role: "[Role 1]", person: `[Person ${i + 1}]`, status: "no overlap found" })),
        ...(cut ? { left_out_for_length: cut } : {}),
      },
    });
    const said = (e: ToolEnvelope) => composeAnswer(JSON.stringify({ answer: "facts", facts: ["f1"] }), [e]).paragraphs;
    expect(said(envelope(5))).toEqual(["On the team for [Role 1], the check listed 5 people."]);
    expect(said(envelope(1))).toEqual(["On the team for [Role 1], the check listed 1 person."]);
    // A copy cut to fit what the AI may read: the count is the check's, not the copy's.
    expect(said(envelope(38, 7))).toEqual(["On the team for [Role 1], the check listed 45 people."]);
  });

  // With more than one service watched, a role in two services is given one label per team (tools.ts #byTeam), each
  // restored with its service on this Mac. Placeholder form here: the labels are all a sentence ever holds.
  const TWO: DayWords = { kind: "spread", weekday: null, day: "your services", Day: "Your services", page: "Services", question: "Are your services covered?", date: null, thisOne: "your services" };
  const twoTeams = (cut = 0): ToolEnvelope => ({
    tool: "sunday.who_could_help", source: "Planning Center Services", check_time: FRESH, completeness: cut ? "partial" : "complete",
    payload: {
      fact: "f1", asked_for: { role: "[Role 1]" },
      times: [{ fact: "f2", role: "[Role 2]", time: span(SUN, "09:30", "10:30"), remaining: 1 }, { fact: "f3", role: "[Role 3]", time: "not known", remaining: 2 }],
      people: [{ fact: "f4", role: "[Role 2]", person: "[Person 2]", status: "no overlap found" }, { fact: "f5", role: "[Role 2]", person: "[Person 1]", status: "left out", reasons: ["confirmed elsewhere at this time"] },
        { fact: "f6", role: "[Role 3]", person: "[Person 3]", status: "no overlap found" }],
      ...(cut ? { left_out_for_length: cut } : {}),
    },
  });
  const all = () => facts("f6", "f5", "f4", "f3", "f2", "f1");

  it("says each service's team one after the other, its own count first, whatever order the AI chose (rehearsal of 0.5.2)", () => {
    expect(composeAnswer(all(), [twoTeams()], TWO).paragraphs).toEqual([
      "On the team for [Role 2], the check listed 2 people.",
      "[Role 2] at 2026-11-22T09:30-05:00 still needs 1 more person, by Planning Center's count.",
      "[Person 1] was left out for [Role 2]: confirmed elsewhere at this time.",
      "[Person 2] has no overlap found for [Role 2].",
      "On the team for [Role 3], the check listed 1 person.",
      "[Role 3] still needs 2 more people, by Planning Center's count. Ozzie can't tie this role to one service time.",
      "[Person 3] has no overlap found for [Role 3].",
      NOT_FREE, NOT_RANKED,
    ]);
  });

  it("says one count for every team when people were left out for length: which team they were on isn't known", () => {
    expect(composeAnswer(all(), [twoTeams(4)], TWO).paragraphs.slice(0, 3)).toEqual([
      "On the teams for [Role 2] and [Role 3], the check listed 7 people, counting anyone on more than one of these teams once for each team.",
      "[Role 2] at 2026-11-22T09:30-05:00 still needs 1 more person, by Planning Center's count.",
      "[Person 1] was left out for [Role 2]: confirmed elsewhere at this time.",
    ]);
  });

  it("with one service, a role at no readable time reads as before, with no word about when", () => {
    const one: ToolEnvelope = { ...twoTeams(), payload: { fact: "f1", asked_for: { role: "[Role 1]" }, times: [{ fact: "f2", role: "[Role 1]", time: "not known", remaining: 2 }], people: [] } };
    for (const day of [null, sundayWords]) {
      expect(composeAnswer(facts("f1", "f2"), [one], day).paragraphs).toEqual(["On the team for [Role 1], the check listed 0 people.", "[Role 1] still needs 2 more people, by Planning Center's count."]);
    }
  });
});

describe("the four suggested questions, answered from facts the model chose", () => {
  it("Who could cover Greeter? People in label order whatever order the model chose, and what no overlap doesn't mean", async () => {
    const out = await ask("Who could cover Greeter?", [
      r => call("sunday.who_could_help", { role: roleIn(r) }),
      // The model lists the people backwards and the role's time last: neither order is shown.
      r => { const p = results(r)[0]!.payload as { times: { fact: string }[]; people: Person[] }; return answer({ answer: "facts", facts: [...p.people.map(x => x.fact).reverse(), p.times[0]!.fact] }); },
    ]);
    expect(out.restored).toEqual([
      "Greeter at 9:30 AM on November 22 still needs 1 more person, by Planning Center's count.",
      "Riley Thornbury has no overlap found for Greeter.",
      "Casey Pemberly has a possible conflict for Greeter: pending elsewhere at this time.",
      "Drew Halvorsen's availability for Greeter needs confirmation: a blockout couldn't be checked.",
      "Sam Whitcombe was left out for Greeter: a blockout covers this time.",
      "Morgan Ellingsworth was left out for Greeter: confirmed elsewhere at this time.",
      NOT_FREE, NOT_RANKED,
    ]);
    expect(out.paragraphs[1]).toBe("[Person 1] has no overlap found for [Role 1].");
  });

  it("What still needs a decision this Sunday? The findings that need one, with Planning Center's own count", async () => {
    const out = await ask("What still needs a decision this Sunday?", [
      () => call("sunday.overview"),
      r => { const p = results(r)[0]!.payload as { findings: { fact: string; tone: string }[] }; return answer({ answer: "facts", facts: p.findings.filter(f => f.tone === "needs a decision").map(f => f.fact) }); },
    ]);
    // No overview sentence chosen: one label line says what the rows are, and each row keeps its date (owner's read of 0.3.2).
    expect(out.restored).toEqual([
      "Needs a decision:",
      "Greeter at 9:30 AM on November 22 still needs 1 more person, by Planning Center's count.",
      "Nursery at 9:30 AM on November 22 still needs 1 more person, by Planning Center's count.",
      // The room overlap a Church rule confirms and the follow-up with no owner, as the Sunday page counts them (live review 2026-11-18).
      "Sanctuary (fictional) has bookings that overlap on November 22 from 10:30 AM to 11:00 AM.",
      "Welcome follow-up (fictional), step Call a first-time guest, was due 5:27 PM on October 26 and has no owner.",
    ]);
  });

  it("Why is Greeter flagged? The open role as the check found it", async () => {
    const out = await ask("Why is Greeter flagged?", [
      () => call("sunday.open_needs"),
      r => { const p = results(r)[0]!.payload as { needs: { fact: string; role: string }[] }; return answer({ answer: "facts", facts: p.needs.filter(x => x.role === roleIn(r)).map(x => x.fact) }); },
    ]);
    expect(out.restored).toEqual(["Greeter at 9:30 AM on November 22 still needs 1 more person, by Planning Center's count. Already confirmed: Avery Brightwater. " +
      "On the team: 1 with no overlap found, 1 with a possible conflict, 1 whose availability needs confirmation and 2 left out. Planning Center lists no team leader."]);
  });

  it("Draft a note to someone who could cover Greeter: the drafting tool's own text, greeting by first name and signed by the sender", async () => {
    const out = await ask("Draft a note to someone who could cover Greeter", [
      r => call("sunday.who_could_help", { role: roleIn(r) }),
      r => { const x = (results(r)[0]!.payload as { people: Person[] }).people.find(y => y.status === "no overlap found")!; return call("drafts.prepare_note", { person: x.person, role: x.role }); },
      r => { const [help, draft] = results(r); return answer({ answer: "draft", draft: draft!.payload["draft_id"], facts: [(help!.payload as { people: Person[] }).people.find(y => y.status === "no overlap found")!.fact] }); },
    ]);
    expect(out.kind).toBe("draft");
    expect(out.restored).toEqual([DRAFT_INTRO, "Riley Thornbury has no overlap found for Greeter.", NOT_FREE]);
    expect(out.draftShown).toBe("Hi Riley,\n\nWe still need someone for Greeter at 9:30 AM on November 22. Would you be able to help?\n\n" +
      "It's completely fine to say no. Just let me know either way so we can plan.\n\nThank you,\nPat");
  });
});

// ---- The overview in plain words (owner's read of 0.3.2: "correct, but it reads like a machine printout") ------------

/** A time on one date, church-local, as the tools give it. */
const span = (day: string, from: string, to: string) => ({ starts_at: `${day}T${from}-05:00`, ends_at: `${day}T${to}-05:00` });
const SUN = "2026-11-22";
const needRow = (fact: string, role: string, time = span(SUN, "09:30", "10:30"), extra: Record<string, unknown> = {}) =>
  ({ fact, kind: "needs people", tone: "needs a decision", role, time, remaining: 1, ...extra });
const followUpRow = (fact: string, due = "2026-10-26T17:27-04:00") => ({ fact, kind: "needs an owner", tone: "needs a decision", workflow: "[Workflow 1]", step: "[Step 1]", due });
const checkInRow = (fact: string, person = "[Person 2]") => ({ fact, kind: "check-in suggested", tone: "worth a look", person, sundays_in_a_row: 4 });
/** The overview as the tool gives it: its own fact f1, then its rows. */
const overviewOf = (d: number, w: number, findings: Record<string, unknown>[], over: Record<string, unknown> = {}): ToolEnvelope => ({
  tool: "sunday.overview", source: "Planning Center Services", check_time: "2026-11-19T08:53:00Z", completeness: "complete",
  payload: { fact: "f1", mode: "live", sunday: SUN, reads: 20, reads_not_completed: 0, needs_a_decision: d, worth_a_look: w, findings, ...over },
});
/** The open roles, numbered after the overview's rows (`first`), each needs-people row with its team as the tool gives it. */
const openNeedsOf = (first: number, rows: { role: string; kind?: string; time?: ReturnType<typeof span> }[], over: Record<string, unknown> = {}): ToolEnvelope => ({
  tool: "sunday.open_needs", source: "Planning Center Services", check_time: "2026-11-19T08:53:00Z", completeness: "complete",
  payload: { fact: `f${first}`, needs: rows.map((r, i) => ({ fact: `f${first + 1 + i}`, kind: r.kind ?? "needs people", role: r.role, time: r.time ?? span(SUN, "09:30", "10:30"),
    ...(r.kind && r.kind !== "needs people" ? {} : { remaining: 1, confirmed: [], people_listed: { no_overlap_found: 0, possible_conflict: 0, needs_confirmation: 0, left_out: 0 } }),
    team_leaders: "none listed" })), ...over },
});
const facts = (...ids: string[]) => JSON.stringify({ answer: "facts", facts: ids });
const sundayWords = dayWords({ sort_date: `${SUN}T09:30:00Z` }, null);

describe("the overview in plain words (owner's read of 0.3.2)", () => {
  it("the answer the owner read in 0.3.2: the count without a zero, rows without the date said above or a label on each, no count the rows already say", () => {
    // Two roles that still need people and a follow-up with no owner; nothing worth a look. The AI chose the overview's
    // sentence, its three rows, and the open roles' own count, as Ozzie's AI did on Nov 19.
    const evidence = [overviewOf(3, 0, [needRow("f2", "[Role 1]"), needRow("f3", "[Role 2]"), followUpRow("f4")]),
      openNeedsOf(5, [{ role: "[Role 1]" }, { role: "[Role 2]" }])];
    for (const e of evidence) expect(envelopeProblems(e)).toEqual([]);
    const expected = [
      "For Sunday, November 22, 3 things need a decision.",
      "[Role 1] at 9:30 AM still needs 1 more person, by Planning Center's count.",
      "[Role 2] at 9:30 AM still needs 1 more person, by Planning Center's count.",
      // Its due date isn't the service's, so it keeps it.
      "[Workflow 1], step [Step 1], was due 2026-10-26T17:27-04:00 and has no owner.",
    ];
    expect(composeAnswer(facts("f1", "f2", "f3", "f4", "f5"), evidence, sundayWords).paragraphs).toEqual(expected);
    // Without the day words (a write-up, the copy for other AI apps): the plan's own date, the same words.
    expect(composeAnswer(facts("f1", "f2", "f3", "f4", "f5"), evidence).paragraphs).toEqual(expected);
    // Restored on this Mac: names, and the follow-up's due time in plain words.
    expect(showTimes(expected[3]!, "America/New_York")).toBe("[Workflow 1], step [Step 1], was due 5:27 PM on October 26 and has no owner.");
  });

  it("never says a count of none: the Sunday page's words for its counts, and what this check found when nothing needs a decision", () => {
    const lead = (d: number, w: number, failed = 0) => composeAnswer(facts("f1"), [overviewOf(d, w, [], { reads_not_completed: failed })]).paragraphs[0];
    expect(lead(3, 0)).toBe("For Sunday, November 22, 3 things need a decision.");
    expect(lead(1, 0)).toBe("For Sunday, November 22, 1 thing needs a decision.");
    expect(lead(3, 2)).toBe("For Sunday, November 22, 3 things need a decision and 2 are worth a look.");
    expect(lead(1, 1)).toBe("For Sunday, November 22, 1 thing needs a decision and 1 is worth a look.");
    expect(lead(0, 2)).toBe("For Sunday, November 22, this check found nothing that needs a decision, and 2 things worth a look.");
    expect(lead(0, 1)).toBe("For Sunday, November 22, this check found nothing that needs a decision, and 1 thing worth a look.");
    expect(lead(0, 0)).toBe("For Sunday, November 22, this check found nothing that needs a decision or is worth a look.");
    // Reads that didn't complete are still said right after it, never folded into an all clear.
    expect(lead(0, 0, 2)).toBe("For Sunday, November 22, this check found nothing that needs a decision or is worth a look. 2 Planning Center reads didn't complete.");
    // The open roles' own count, the same way.
    const count = (rows: { role: string; kind?: string }[]) => composeAnswer(facts("f1"), [openNeedsOf(1, rows)]).paragraphs[0];
    expect(count([{ role: "[Role 1]" }, { role: "[Role 2]" }])).toBe("This check found 2 roles that still need people.");
    expect(count([{ role: "[Role 1]" }])).toBe("This check found 1 role that still needs people.");
    expect(count([{ role: "[Role 1]" }, { role: "[Role 2]", kind: "no scheduled lead" }])).toBe("This check found 1 role that still needs people and 1 with no scheduled lead.");
    expect(count([{ role: "[Role 1]", kind: "no scheduled lead" }, { role: "[Role 2]", kind: "no scheduled lead" }])).toBe("This check found 2 roles with no scheduled lead.");
    expect(count([{ role: "[Role 1]", kind: "lead couldn't be confirmed" }])).toBe("This check found no role that still needs people, and none without a scheduled lead.");
    expect(count([])).toBe("This check found no role that still needs people, and none without a scheduled lead.");
    for (const said of [lead(3, 0), lead(0, 2), lead(0, 0), count([{ role: "[Role 1]" }])]) expect(said).not.toMatch(/\b0\b/u);
  });

  it("says the date once: a row on the date the overview's sentence names says its clock alone; any other date, a UTC time, a row before it, a weekend's, keep theirs", () => {
    const rows = [needRow("f2", "[Role 1]"), needRow("f3", "[Role 2]", span("2026-11-21", "17:00", "18:00")), needRow("f4", "[Role 3]", { starts_at: "2026-11-22T14:30Z", ends_at: "2026-11-22T15:30Z" }),
      { fact: "f5", kind: "room use needs review", tone: "needs a decision", room: "[Room 1]", overlap: span(SUN, "10:30", "11:00") }, followUpRow("f6", "2026-11-22T08:00-05:00")];
    const overview = overviewOf(5, 0, rows);
    expect(envelopeProblems(overview)).toEqual([]);
    expect(composeAnswer(facts("f1", "f2", "f3", "f4", "f5", "f6"), [overview], sundayWords).paragraphs).toEqual([
      "For Sunday, November 22, 5 things need a decision.",
      "[Role 1] at 9:30 AM still needs 1 more person, by Planning Center's count.",
      "[Role 2] at 2026-11-21T17:00-05:00 still needs 1 more person, by Planning Center's count.",
      "[Role 3] at 2026-11-22T14:30Z still needs 1 more person, by Planning Center's count.",
      "[Room 1] has bookings that overlap from 10:30 AM to 11:00 AM.",
      "[Workflow 1], step [Step 1], was due 2026-11-22T08:00-05:00 and has no owner.",
    ]);
    // Without the overview's sentence, every row keeps its date.
    expect(composeAnswer(facts("f2", "f5"), [overview], sundayWords).paragraphs).toEqual(["Needs a decision:",
      "[Role 1] at 2026-11-22T09:30-05:00 still needs 1 more person, by Planning Center's count.", "[Room 1] has bookings that overlap on 2026-11-22 from 10:30 AM to 11:00 AM."]);
    // A weekend's sentence names two dates: no row's date goes without saying.
    const weekend = dayWords({ sort_date: "2026-11-21T17:00:00Z", times: ["2026-11-21T22:00:00Z", "2026-11-22T14:30:00Z"] }, "America/New_York");
    expect(composeAnswer(facts("f1", "f2"), [overview], weekend).paragraphs).toEqual([
      "For Saturday, November 21 and Sunday, November 22, 5 things need a decision.", "[Role 1] at 2026-11-22T09:30-05:00 still needs 1 more person, by Planning Center's count."]);
    // A fact the answer gives before the overview's sentence keeps its date; one after it doesn't.
    const before = openNeedsOf(1, [{ role: "[Role 1]" }]);
    const after = overviewOf(1, 0, [needRow("f4", "[Role 2]")], { fact: "f3" });
    expect(composeAnswer(facts("f2", "f3", "f4"), [before, after], sundayWords).paragraphs).toEqual([
      "[Role 1] at 2026-11-22T09:30-05:00 still needs 1 more person, by Planning Center's count. Planning Center lists no team leader.",
      "For Sunday, November 22, 1 thing needs a decision.", "[Role 2] at 9:30 AM still needs 1 more person, by Planning Center's count."]);
  });

  it("groups the rows as the Sunday page does, one label line per group, and none when the sentence above already says what every row is", () => {
    const settled = { ...needRow("f5", "[Role 3]"), decision: "covered outside Planning Center" };
    const rows = [needRow("f2", "[Role 1]"), checkInRow("f3"), needRow("f4", "[Role 2]"), settled];
    // Both kinds, and one the leader resolved: needs a decision, worth a look, then resolved, each in the overview's order.
    expect(composeAnswer(facts("f1", "f2", "f3", "f4", "f5"), [overviewOf(2, 1, rows)]).paragraphs).toEqual([
      "For Sunday, November 22, 2 things need a decision and 1 is worth a look.",
      "Needs a decision:", "[Role 1] at 9:30 AM still needs 1 more person, by Planning Center's count.", "[Role 2] at 9:30 AM still needs 1 more person, by Planning Center's count.",
      "Worth a look:", "[Person 2] is scheduled 4 weeks in a row. Your Church rules suggest a check-in, which is about care, not performance.",
      "Resolved by you:", "[Role 3] at 9:30 AM still needs 1 more person, by Planning Center's count. You decided: covered outside Planning Center.",
    ]);
    // Only decisions, under a sentence that counts only decisions: no label.
    expect(composeAnswer(facts("f1", "f2", "f4"), [overviewOf(2, 0, rows)]).paragraphs.slice(1)).toEqual([
      "[Role 1] at 9:30 AM still needs 1 more person, by Planning Center's count.", "[Role 2] at 9:30 AM still needs 1 more person, by Planning Center's count."]);
    // Only decisions, under a sentence that also counts what is worth a look: the label says which these are.
    expect(composeAnswer(facts("f1", "f2", "f4"), [overviewOf(2, 1, rows)]).paragraphs[1]).toBe("Needs a decision:");
    // Only worth a look, under a sentence that counts only that: no label.
    expect(composeAnswer(facts("f1", "f3"), [overviewOf(0, 1, rows)]).paragraphs).toEqual([
      "For Sunday, November 22, this check found nothing that needs a decision, and 1 thing worth a look.",
      "[Person 2] is scheduled 4 weeks in a row. Your Church rules suggest a check-in, which is about care, not performance."]);
    // A resolved row is never unlabelled, even alone.
    expect(composeAnswer(facts("f1", "f5"), [overviewOf(2, 0, rows)]).paragraphs.slice(1, 2)).toEqual(["Resolved by you:"]);
    // No sentence above: each group under its label.
    expect(composeAnswer(facts("f2", "f3"), [overviewOf(2, 1, rows)]).paragraphs.filter(p => p.endsWith(":"))).toEqual(["Needs a decision:", "Worth a look:"]);
    // No row is ever said with its own label.
    for (const p of composeAnswer(facts("f1", "f2", "f3", "f4", "f5"), [overviewOf(2, 1, rows)]).paragraphs) expect(p).not.toMatch(/^(?:Needs a decision|Worth a look|Resolved by you): \S/u);
  });

  it("a line from another tool after the overview's rows never reads as one of its group: then each row keeps its own label (review of this change)", () => {
    const rows = [needRow("f2", "[Role 1]"), checkInRow("f3")];
    const overview = overviewOf(2, 1, rows);
    // A follow-up from its own tool (it needs a decision) after the rows: under "Worth a look:" it would read as worth a look.
    const followUps: ToolEnvelope = { tool: "followups.unowned", source: "Planning Center People", check_time: "2026-11-19T08:53:00Z", completeness: "complete",
      payload: { fact: "f4", status: "needs an owner", worth_a_look: 0, follow_ups: [{ fact: "f5", workflow: "[Workflow 1]", step: "[Step 1]", due: "2026-10-26T17:27-04:00" }] } };
    expect(envelopeProblems(followUps)).toEqual([]);
    expect(composeAnswer(facts("f1", "f2", "f3", "f5"), [overview, followUps]).paragraphs).toEqual([
      "For Sunday, November 22, 2 things need a decision and 1 is worth a look.",
      "Needs a decision: [Role 1] at 9:30 AM still needs 1 more person, by Planning Center's count.",
      "Worth a look: [Person 2] is scheduled 4 weeks in a row. Your Church rules suggest a check-in, which is about care, not performance.",
      "[Workflow 1], step [Step 1], was due 2026-10-26T17:27-04:00 and has no owner."]);
    // A pending request (worth a look on the Sunday page) after decision rows that need no label: each row says its label.
    const pending: ToolEnvelope = { tool: "sunday.pending_requests", source: "Planning Center Services", check_time: "2026-11-19T08:53:00Z", completeness: "complete",
      payload: { fact: "f4", pending: [{ fact: "f5", role: "[Role 3]", time: span(SUN, "09:30", "10:30"), person: "[Person 1]", request: "request not sent yet" }], leads_not_accepted: [] } };
    expect(envelopeProblems(pending)).toEqual([]);
    expect(composeAnswer(facts("f1", "f2", "f5"), [overviewOf(1, 0, rows), pending]).paragraphs).toEqual([
      "For Sunday, November 22, 1 thing needs a decision.",
      "Needs a decision: [Role 1] at 9:30 AM still needs 1 more person, by Planning Center's count.",
      "[Person 1] is pending for [Role 3] at 9:30 AM. The request hasn't been sent yet."]);
    // Only the closing notes after it: grouped.
    expect(composeAnswer(facts("f1", "f2"), [overviewOf(1, 0, rows)]).paragraphs).toEqual([
      "For Sunday, November 22, 1 thing needs a decision.", "[Role 1] at 9:30 AM still needs 1 more person, by Planning Center's count."]);
  });

  it("the date is left out only after the overview's sentence as shown: one dropped as a repeat of a fuller one doesn't count (review of this change)", () => {
    // Two overviews in one answer (a check in between): the first sentence is the start of the second's, so only the second is
    // shown, after the first's rows. Those rows come before any date is said, so they keep theirs, and their own label.
    const first = overviewOf(2, 0, [needRow("f2", "[Role 1]"), needRow("f3", "[Role 2]")]);
    const second = overviewOf(2, 0, [needRow("f5", "[Role 3]"), needRow("f6", "[Role 4]")], { fact: "f4", reads_not_completed: 1 });
    expect(composeAnswer(facts("f1", "f2", "f3", "f4", "f6"), [first, second]).paragraphs).toEqual([
      "Needs a decision: [Role 1] at 2026-11-22T09:30-05:00 still needs 1 more person, by Planning Center's count.",
      "Needs a decision: [Role 2] at 2026-11-22T09:30-05:00 still needs 1 more person, by Planning Center's count.",
      "For Sunday, November 22, 2 things need a decision. 1 Planning Center read didn't complete.",
      "[Role 4] at 9:30 AM still needs 1 more person, by Planning Center's count."]);
  });

  it("an overview cut for length keeps its full totals; the open roles' count is said whenever it says more than the rows", () => {
    // Five of the overview's rows were left out to fit: its sentence still says the check's own totals.
    const cut: ToolEnvelope = { ...overviewOf(7, 4, [needRow("f2", "[Role 1]"), needRow("f3", "[Role 2]")], { left_out_for_length: 5 }), completeness: "partial" };
    expect(composeAnswer(facts("f1", "f2", "f3"), [cut]).paragraphs).toEqual([
      "For Sunday, November 22, 7 things need a decision and 4 are worth a look.", "Needs a decision:",
      "[Role 1] at 9:30 AM still needs 1 more person, by Planning Center's count.", "[Role 2] at 9:30 AM still needs 1 more person, by Planning Center's count."]);
    const overview = overviewOf(2, 0, [needRow("f2", "[Role 1]"), needRow("f3", "[Role 2]")]);
    const count = (open: ToolEnvelope, ...ids: string[]) => composeAnswer(facts(...ids), [overview, open]).paragraphs.filter(p => p.startsWith("This check found"));
    // Every role it counts is said above it: it adds nothing.
    expect(count(openNeedsOf(4, [{ role: "[Role 1]" }, { role: "[Role 2]" }]), "f1", "f2", "f3", "f4")).toEqual([]);
    // Said in the open roles' own fuller rows, the same.
    expect(count(openNeedsOf(4, [{ role: "[Role 1]" }, { role: "[Role 2]" }]), "f4", "f5", "f6")).toEqual([]);
    // A role it counts that no line says: it adds a fact, so it's said.
    expect(count(openNeedsOf(4, [{ role: "[Role 1]" }, { role: "[Role 2]" }]), "f1", "f2", "f4")).toEqual(["This check found 2 roles that still need people."]);
    // Its own rows cut for length: said, whatever the rows above say.
    expect(count(openNeedsOf(4, [{ role: "[Role 1]" }, { role: "[Role 2]" }], { left_out_for_length: 3 }), "f1", "f2", "f3", "f4")).toEqual(["This check found 2 roles that still need people."]);
    // A role with no scheduled lead counts too.
    expect(count(openNeedsOf(4, [{ role: "[Role 1]" }, { role: "[Role 4]", kind: "no scheduled lead" }]), "f1", "f2", "f4")).toEqual(["This check found 1 role that still needs people and 1 with no scheduled lead."]);
  });
});

describe("fixed framing for each kind of answer", () => {
  const help = async () => {
    const t = new HarnessTools(harnessData(), new HarnessSession(), { now: () => FRESH });
    const open = await t.run("sunday.open_needs", {}, signal, "x");
    const role = ((open.payload as { needs: { role: string }[] }).needs[0]!).role;
    return [open, await t.run("sunday.who_could_help", { role }, signal, "x"), await t.run("sunday.overview", {}, signal, "x")];
  };
  it("not covered: the fixed opening, then any facts read", async () => {
    const evidence = await help();
    // Ozzie's voice, never "I" (round 5).
    expect(CANT_TELL).toBe("Ozzie can't tell from what it read.");
    expect(composeAnswer('{"answer":"not-covered"}', evidence).paragraphs).toEqual([CANT_TELL]);
    const some = composeAnswer('{"answer":"not-covered","facts":["f1"]}', evidence);
    expect(some.paragraphs[0]).toBe(CANT_TELL);
    expect(NOT_COVERED_MORE).toBe("What the check does say:");
    expect(some.paragraphs[1]).toBe(NOT_COVERED_MORE);
    // A count of none isn't said (owner's read of 0.3.2): no "and 0 with no scheduled lead".
    expect(some.paragraphs[2]).toBe("This check found 2 roles that still need people.");
  });
  it("nothing needs a decision: the fixed sentence, then any facts", () => {
    const overview: ToolEnvelope = { tool: "sunday.overview", source: "Planning Center Services", check_time: "2026-11-20T15:00:00Z", completeness: "complete",
      payload: { fact: "f1", mode: "live", sunday: "2026-11-22", reads: 20, reads_not_completed: 0, needs_a_decision: 0, worth_a_look: 1,
        findings: [{ fact: "f2", kind: "check-in suggested", tone: "worth a look", person: "[Person 2]", sundays_in_a_row: 4 }] } };
    expect(composeAnswer('{"answer":"nothing-needs-a-decision","facts":["f2"]}', [overview]).paragraphs).toEqual([NOTHING_TO_DECIDE,
      "Worth a look:", "[Person 2] is scheduled 4 weeks in a row. Your Church rules suggest a check-in, which is about care, not performance."]);
    // With the overview's sentence, which already says the one thing is worth a look: no label.
    expect(composeAnswer('{"answer":"nothing-needs-a-decision","facts":["f1","f2"]}', [overview]).paragraphs).toEqual([NOTHING_TO_DECIDE,
      "For Sunday, November 22, this check found nothing that needs a decision, and 1 thing worth a look.",
      "[Person 2] is scheduled 4 weeks in a row. Your Church rules suggest a check-in, which is about care, not performance."]);
  });
  it("someone scheduled with a blockout: Worth a look, each role with Planning Center's own status and time, never an open role", async () => {
    const overview: ToolEnvelope = { tool: "sunday.overview", source: "Planning Center Services", check_time: "2026-11-20T15:00:00Z", completeness: "complete",
      payload: { fact: "f1", mode: "live", sunday: "2026-11-22", reads: 20, reads_not_completed: 0, needs_a_decision: 0, worth_a_look: 2, findings: [
        { fact: "f2", kind: "scheduled with a blockout at this time", tone: "worth a look", person: "[Person 1]",
          serving: [{ role: "[Role 1]", status: "confirmed", time: { starts_at: "2026-11-22T09:30-05:00", ends_at: "2026-11-22T10:30-05:00" } }] },
        { fact: "f3", kind: "scheduled with a blockout at this time", tone: "worth a look", person: "[Person 2]",
          serving: [{ role: "[Role 1]", status: "confirmed", time: { starts_at: "2026-11-22T09:30-05:00", ends_at: "2026-11-22T10:30-05:00" } },
            { role: "[Role 2]", status: "pending", time: { starts_at: "2026-11-22T11:00-05:00", ends_at: "2026-11-22T12:00-05:00" } }] },
      ] } };
    expect(envelopeProblems(overview)).toEqual([]);
    expect(composeAnswer('{"answer":"facts","facts":["f2","f3"]}', [overview]).paragraphs).toEqual([
      "Worth a look:",
      "[Person 1] is scheduled for [Role 1] (confirmed) at 2026-11-22T09:30-05:00 and has a blockout in Planning Center at that time. Planning Center still counts them, so it isn't an open spot.",
      "[Person 2] is scheduled for [Role 1] (confirmed) at 2026-11-22T09:30-05:00 and [Role 2] (pending) at 2026-11-22T11:00-05:00 and has a blockout in Planning Center at those times. Planning Center still counts them, so they aren't open spots.",
    ]);
  });
  it("a draft is only the drafting tool's text (C1): a draft id with no draft, or another tool's, shows no draft", async () => {
    const evidence = await help();
    expect(composeAnswer('{"answer":"draft","draft":"d1"}', evidence)).toEqual({ kind: "not-covered", paragraphs: [CANT_TELL], draft: null, fill: expect.any(Function) });
  });
  it("each person's sentence takes the person from the fact itself (C3), so a label can't be moved onto another person's fact", async () => {
    const evidence = await help();
    const people = (evidence[1]!.payload as { people: Person[] }).people;
    for (const p of people) {
      const [line] = composeAnswer(JSON.stringify({ answer: "facts", facts: [p.fact] }), evidence).paragraphs;
      expect(line!.startsWith(p.person), p.fact).toBe(true);
      expect(line).toContain(p.status === "left out" ? "was left out" : p.status === "no overlap found" ? "has no overlap found" : p.status === "possible conflict" ? "possible conflict" : "needs confirmation");
    }
  });
  it("numbers and times are the facts' own (C2): the remaining count and the start time, never another number in the evidence", async () => {
    const evidence = await help();
    const times = (evidence[1]!.payload as { times: { fact: string; remaining: number; time: { starts_at: string } }[] }).times[0]!;
    const [line] = composeAnswer(JSON.stringify({ answer: "facts", facts: [times.fact] }), evidence).paragraphs;
    expect(line).toBe(`${(evidence[1]!.payload as { asked_for: { role: string } }).asked_for.role} at ${times.time.starts_at} still needs ${times.remaining} more person, by Planning Center's count.`);
  });
});

describe("every fact every tool gives has a sentence", () => {
  it("over every fixture, with no fact left out and no label or time altered", async () => {
    let facts = 0;
    for (const [name, make] of [...FIXTURES, ["lead rule", () => harnessData({ rules: LEAD_RULES })] as const]) {
      const evidence = await allEnvelopes(make());
      for (const e of evidence) expect(envelopeProblems(e), `${name} ${e.tool}`).toEqual([]);
      const ids = [...new Set(evidence.flatMap(e => [...JSON.stringify(e.payload).matchAll(/"fact":"(f\d+)"/gu)].map(m => m[1]!)))];
      for (const id of ids) {
        const composed = composeAnswer(JSON.stringify({ answer: "facts", facts: [id] }), evidence);
        expect(composed.kind, `${name} ${id}`).toBe("facts");
        // Every label and ISO time in a sentence is one the evidence holds.
        const text = composed.paragraphs.join(" ");
        for (const label of text.match(/\[[^\]]*\]/gu) ?? []) expect(JSON.stringify(evidence), `${name} ${id} ${label}`).toContain(label);
        for (const time of text.match(/\d{4}-\d{2}-\d{2}(?:T[\d:+-]+)?/gu) ?? []) expect(JSON.stringify(evidence), `${name} ${id} ${time}`).toContain(time);
        facts++;
      }
    }
    expect(facts).toBeGreaterThan(200);
  });
});

describe("a sentence two tools both give is said once", () => {
  it("drops a need repeated at the start of a fuller sentence, and an exact repeat", () => {
    const row = (fact: string) => ({ fact, role: "[Role 1]", time: { starts_at: "[Time 1]" }, remaining: 1 });
    const fuller = { tool: "sunday.open_needs", payload: { needs: [{ ...row("f1"), kind: "needs people", confirmed: ["[Person 1]"] }] } };
    const help = (...facts: string[]) => ({ tool: "sunday.who_could_help", payload: { times: facts.map(row) } });
    const said = (...evidence: unknown[]) => composeAnswer('{"answer":"facts","facts":["f1","f2","f3"]}', evidence as ToolEnvelope[]).paragraphs;
    const once = ["[Role 1] at [Time 1] still needs 1 more person, by Planning Center's count. Already confirmed: [Person 1]."];
    // The same need looked up twice.
    expect(said(fuller, help("f2"), help("f3"))).toEqual(once);
    // Two rows of one result that read the same are two openings (Codex review 11, #M1): the longer line says one of them.
    expect(said(fuller, help("f2", "f3"))).toEqual([...once, "[Role 1] at [Time 1] still needs 1 more person, by Planning Center's count."]);
    // And where both results hold both, each is said in the longer words, never four times.
    const twice = { tool: "sunday.open_needs", payload: { needs: ["f1", "f4"].map(f => ({ ...row(f), kind: "needs people", confirmed: ["[Person 1]"] })) } };
    expect(composeAnswer('{"answer":"facts","facts":["f1","f4","f2","f3"]}', [twice, help("f2", "f3")] as unknown as ToolEnvelope[]).paragraphs).toEqual([...once, ...once]);
  });
});


// ---- Release-app rehearsal, Nov 15: kids teams, open decisions and room wording -----------------------------------

/** The kids rules on the test organization's shape: the nursery's one position is "Nursery volunteer", as in the release app. */
const nurseryVolunteer = (): SundayCapture =>
  JSON.parse(JSON.stringify(withFictionalBackgroundChecks(nov22Capture())).split("\"Nursery\"").join("\"Nursery volunteer\"")) as SundayCapture;
const kidsData = (rules = KIDS_RULES) => harnessData({ mode: "live", rules, capture: nurseryVolunteer() });
/** Every background check read and current, none expiring: the only check that may say "no one … without one". */
function allCleared(): SundayCapture {
  const c = withFictionalBackgroundChecks(nov22Capture());
  c.reads = c.reads.map(r => r.collection === "people_background_checks" ? { ...r, body: { data: [{ type: "BackgroundCheck", id: `9${r.people_person_id}`,
    attributes: { status: "complete_clear", current: true, expires_on: null }, relationships: { person: { data: { type: "Person", id: r.people_person_id } } } }] } } : r);
  return c;
}
/** A check as HarnessData `captures` holds it, of a service with this name. */
const of = (capture: SundayCapture, service: string | null = null) => ({ service, capture });
/** The brief with these findings set aside by Church rules ("This isn't right"), as buildSundayBrief moves them. */
function setAsideIn(data: HarnessData, pick: (f: Finding) => boolean): HarnessData {
  const brief = data.brief!;
  return { ...data, brief: { ...brief, findings: brief.findings.filter(f => !pick(f)),
    hidden: brief.findings.filter(pick).map(finding => ({ finding, entry: { type: "correction" } as unknown as CorrectionEntry })) } };
}
/** One answer written on this Mac, restored as the panel shows it, on a Mac in `macZone` (the church's own zone unless given). */
async function local(typed: string, data = kidsData(), macZone = "America/New_York") {
  const tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
  const q = kidsQuestion(typed, data);
  if (!q) return null;
  const out = await kidsAnswer(tools, q, signal);
  const restore = (t: string) => restoreLabels(t, tools.session, { names: data.capture!.names, organization: data.capture!.organization, timeZone: data.brief!.time_zone, macZone });
  return { ...out, restored: out.paragraphs.map(t => out.fill(restore(t))), tools };
}

describe("a background check question about one team or one service (Codex review 5)", () => {
  const cleared = () => harnessData({ mode: "live", rules: KIDS_RULES, capture: allCleared() });
  const without = (outcome: string, ...collections: string[]) => { const c = allCleared(); c.reads = c.reads.map(r => collections.includes(r.collection) ? { ...r, outcome, body: undefined } as unknown as typeof r : r); return c; };
  const about = async (data: HarnessData, teams: readonly string[], scope: readonly string[] = []) => {
    const q = { ...kidsQuestion("Any background check problems?", data)!, teams: [...teams] };
    return kidsAnswer(new HarnessTools(data, new HarnessSession(), { now: () => FRESH }), q, signal, scope);
  };
  it("never says every kids team is fine from one team's checks, with something found on another (H5)", async () => {
    const data = kidsData(), found = data.brief!.findings.filter(f => f.kind === "background-check").map(f => f.position?.team_id);
    // Something found on the nursery alone: a question about the other kids team says nothing of "everyone".
    const nurseryOnly = { ...data, brief: { ...data.brief!, findings: data.brief!.findings.filter(f => f.kind !== "background-check" || f.position?.team_id === TEAMS.nursery) } };
    expect(found).toContain(TEAMS.nursery);
    expect((await about(nurseryOnly, [TEAMS.lyrics])).paragraphs).toEqual([BACKGROUND_UNCONFIRMED]);
    // Set aside there is found there too.
    expect((await about(setAsideIn(nurseryOnly, f => f.kind === "background-check"), [TEAMS.lyrics])).paragraphs).toEqual([BACKGROUND_UNCONFIRMED]);
    expect((await about(cleared(), [TEAMS.lyrics])).paragraphs).toEqual([BACKGROUND_ON_FILE]);
    // Nobody on the team asked about is not nobody on any.
    const nobodyThere = allCleared();
    nobodyThere.reads = nobodyThere.reads.map(r => r.collection === "team_members" ? { ...r, body: { data: (r.body!.data as { relationships: { team: { data: { id: string } } } }[]).filter(p => p.relationships.team.data.id !== TEAMS.lyrics) } } as unknown as typeof r : r);
    expect((await about(harnessData({ mode: "live", rules: KIDS_RULES, capture: nobodyThere }), [TEAMS.lyrics])).paragraphs).toEqual([BACKGROUND_ON_FILE]);
  });
  it("says what one service named didn't read from its own check, never another's (M4)", async () => {
    const [FIRST, SECOND] = ["Canary Weekend Service", "Canary Youth Night"], unread = without("timeout", "team_members");
    const data = { ...cleared(), captures: [of(allCleared(), FIRST), of(unread, SECOND)] };
    const teams = [TEAMS.nursery, TEAMS.lyrics];
    expect((await about(data, teams, [FIRST])).gaps).not.toContain(MEMBERS_UNREAD);
    expect((await about(data, teams, [SECOND])).gaps).toContain(MEMBERS_UNREAD);
    // (Of both, one's background checks were made: Codex review 32, #2.)
    expect((await about(data, teams)).gaps).toEqual(expect.arrayContaining([KIDS_MEMBERS_UNREAD]));
    // A service watched that isn't read yet says nothing of the one named; "everyone" still waits for it.
    const waiting = await about({ ...cleared(), captures: [of(allCleared(), FIRST)], unread: true }, teams, [FIRST]);
    expect(waiting.gaps).not.toContain(MEMBERS_UNREAD);
    expect(waiting.paragraphs).toEqual([BACKGROUND_UNCONFIRMED]);
    // One named that is among none of those held (its day passed while it was asked, or it was never read) isn't read (Codex review 6, H4).
    expect((await about({ ...cleared(), captures: [of(allCleared(), FIRST)] }, teams, [SECOND])).gaps).toContain(MEMBERS_UNREAD);
  });
  it("never says background checks, or kids teams, weren't checked at all when another service's were (Codex review 32, #2)", async () => {
    const teams = [TEAMS.nursery, TEAMS.lyrics], NOT_AT_ALL = /weren't (?:checked|part of this check)/u, WHY = "Background checks weren't part of this check. Check Planning Center again to include them.";
    // Two services, as the app joins them: the first read whole, with a check missing; `other` isn't.
    const both = (other: SundayCapture, first = nurseryVolunteer()) => {
      const one = harnessData({ mode: "live", rules: KIDS_RULES, capture: first }), two = harnessData({ mode: "live", rules: KIDS_RULES, capture: other });
      return { ...one, captures: [of(first), of(other)], brief: { ...one.brief!, not_checked: [...new Set([...one.brief!.not_checked, ...two.brief!.not_checked])], partial: true as const } } as HarnessData;
    };
    const never = nurseryVolunteer(); never.reads = never.reads.filter(r => r.collection !== "people_background_checks");
    const cut = nurseryVolunteer(); cut.reads = cut.reads.map(r => r.collection === "team_members" ? { ...r, outcome: "truncated" } : r);
    const noPeople = nurseryVolunteer(); noPeople.reads = noPeople.reads.map(r => r.collection === "people_background_checks" ? { ...r, outcome: "not-requested", body: undefined } as unknown as typeof r : r);
    const decided = async (data: HarnessData) => openDecisions(new HarnessTools(data, new HarnessSession(), { now: () => FRESH }), signal);
    for (const [other, says] of [[without("timeout", "team_members"), KIDS_MEMBERS_UNREAD], [cut, KIDS_MEMBERS_UNREAD], [never, BACKGROUND_UNCONFIRMED], [noPeople, BACKGROUND_UNCONFIRMED]] as const) {
      for (const data of [both(other), { ...both(other), unread: true }]) {
        expect(data.brief!.not_checked.join(" ")).toMatch(NOT_AT_ALL);
        for (const said of [await about(data, teams), await decided(data)]) {
          expect(said.paragraphs.join(" ")).toMatch(/background check/u);
          expect(said.gaps.join(" ")).not.toMatch(NOT_AT_ALL);
          expect(said.gaps).toContain(says);
        }
      }
    }
    // One not read at all, beside one that was: the same.
    expect((await about({ ...kidsData(), captures: [of(nurseryVolunteer())], unread: true }, teams)).gaps).toEqual([KIDS_MEMBERS_UNREAD]);
    // Both read in part, with each one's background checks made.
    expect((await about(both(cut, cut), teams)).gaps).toEqual([KIDS_MEMBERS_UNREAD]);
    // Where none was made, it is still said so, and what to do.
    expect((await about(both(never, never), teams)).gaps).toContain(WHY);
    expect((await about(both(without("timeout", "team_members"), without("timeout", "team_members")), teams)).gaps).toContain(MEMBERS_UNREAD);
  });
  it("confirms everyone's background check by the reads that rests on alone, and says once when it can't (Codex review 34, #2, #3)", async () => {
    const teams = [TEAMS.nursery, TEAMS.lyrics];
    const decided = (data: HarnessData) => openDecisions(new HarnessTools(data, new HarnessSession(), { now: () => FRESH }), signal);
    const live = (capture: SundayCapture) => harnessData({ mode: "live", rules: KIDS_RULES, capture });
    const lost = (collection: string, outcome = "timeout") => { const c = allCleared(); c.reads = c.reads.map(r => r.collection === collection ? { ...r, outcome, body: undefined } as unknown as typeof r : r); return c; };
    // Someone's blockouts, other schedules, or the open roles not read: nothing to do with a background check, though the check isn't whole.
    for (const collection of ["person_blockouts", "person_schedules", "needed_positions"]) {
      const data = live(lost(collection));
      expect(data.capture!.reads.some(r => r.collection === collection), collection).toBe(true);
      expect((await about(data, teams)).paragraphs, collection).toEqual([BACKGROUND_ON_FILE]);
      const all = await decided(data);
      expect(all.paragraphs, collection).toContain(BACKGROUND_ON_FILE);
      expect([...all.paragraphs, ...all.gaps], collection).not.toContain(BACKGROUND_UNCONFIRMED);
      expect(all.paragraphs, collection).not.toContain(NOTHING_OPEN);
    }
    // What it does rest on: who is scheduled, when, and each one's own background checks, one person's among them.
    const one = allCleared(), first = one.reads.findIndex(r => r.collection === "people_background_checks");
    one.reads = one.reads.map((r, i) => i === first ? { ...r, outcome: "timeout", body: undefined } as unknown as typeof r : r);
    const gone = allCleared(); gone.reads = gone.reads.filter((_, i) => i !== first);
    const never = allCleared(); never.reads = never.reads.filter(r => r.collection !== "people_background_checks");
    for (const data of [live(lost("team_members")), live(lost("plan_times")), live(one), live(gone), { ...live(allCleared()), captures: [of(allCleared()), of(never)], brief: { ...live(allCleared()).brief!, not_checked: live(never).brief!.not_checked } } as HarnessData]) {
      for (const said of [await about(data, teams), await decided(data)]) expect([...said.paragraphs, ...said.gaps].filter(l => l === BACKGROUND_UNCONFIRMED)).toHaveLength(1);
    }
  });
});

describe("why “Is the nursery ready for Sunday?” wasn't answered in the release app", () => {
  it("reached the model with no label for the nursery and without the background check, so no fact it could choose answered it", async () => {
    const requests: AgentStepRequest[] = [];
    const model: ModelStep = async r => {
      requests.push(structuredClone(r));
      return requests.length === 1 ? call("sunday.overview") : { content: "I can't tell which of these roles is the nursery.", tool_calls: [], finish: "stop" };
    };
    const h = new Harness({ workspace_id: "w", data: kidsData(), skills, runtime: new TsLoop(), model, now: () => FRESH });
    const res = await h.ask("Is the nursery ready for Sunday?");
    if (!res.ok) throw new Error(res.refusal);
    // The position is "Nursery volunteer", so "nursery" alone is no position name and gets no [Role N] label.
    expect(res.task.question).toBe("Is the nursery ready for Sunday?");
    const seen = JSON.stringify(requests.map(r => r.messages));
    expect(seen).toContain("[Role 2]");
    expect(seen).not.toMatch(/background/iu);
    expect(seen).toContain("some findings are shown only in Ozzie on this Mac");
    // Any reply outside the closed answer form is "fidelity": "Ozzie couldn't back that answer up with what it read".
    expect(res.outcome).toMatchObject({ status: "failed", code: "fidelity" });
  });
});

describe("kids teams and background checks, answered on this Mac without the AI", () => {
  it("recognises questions about a kids team, kids in general or background checks, and leaves the rest and drafts to Ask", () => {
    const data = kidsData();
    const teams = (typed: string) => kidsQuestion(typed, data)?.teams ?? null;
    expect(teams("Is the nursery ready for Sunday?")).toEqual([TEAMS.nursery]);
    expect(teams("How are the Nursery volunteers looking?")).toEqual([TEAMS.nursery]);
    expect(teams("Are the kids teams covered?")).toEqual([TEAMS.nursery, TEAMS.lyrics]);
    expect(teams("Any background check problems?")).toEqual([TEAMS.nursery, TEAMS.lyrics]);
    expect(kidsQuestion("Does everyone in the nursery have a background-check?", data)).toMatchObject({ teams: [TEAMS.nursery], background: true });
    expect(kidsQuestion("Who could cover the nursery?", data)).toMatchObject({ teams: [TEAMS.nursery], who: true });
    for (const typed of ["Who could cover Greeter?", "What still needs a decision this Sunday?", "Is the room double booked?", "Draft a note to someone who could cover the nursery",
      "Who could cover Greeter or the nursery?"]) expect(kidsQuestion(typed, data), typed).toBeNull();
    // Without kids rules a kids word still answers here, for the teams it names; any other question goes to Ask.
    expect(kidsQuestion("Is the nursery ready?", kidsData(RULES))).toMatchObject({ teams: [TEAMS.nursery], marked: false });
    expect(kidsQuestion("Is Greeter ready?", kidsData(RULES))).toBeNull();
  });

  it("asks about one team where \"kids roles\" are said of it (Codex review 11, #M2)", () => {
    const data = kidsData();
    const teams = (typed: string) => kidsQuestion(typed, data)?.teams;
    for (const typed of ["Are the kids roles in Nursery covered?", "How is the kids team Nursery?", "Are the kids in Nursery covered?", "Are the Nursery kids roles covered?",
      "Are the nursery's kids roles filled?", "Are the kids' roles for our Nursery covered?", "Are the kids roles covered in the Nursery?",
      "Are the kids roles covered? How is Nursery?"]) expect(teams(typed), typed).toEqual([TEAMS.nursery]);
  });

  it("is about the team it names, whatever it says of its volunteers, services, times or spots (Codex review 13, #M5)", () => {
    const names = ["Nursery", "Preschool", "First Steps", "Kids Check-In", "Toddlers 1"];
    const id = (i: number) => `900${i}`;
    const base = kidsData(), data = { ...base, brief: { ...base.brief!, findings: [], positions: [] }, rules: { ...RULES, kidsTeams: names.map((name, i) => ({ team_id: id(i), min_confirmed: 1, name })) } };
    const teams = (typed: string) => kidsQuestion(typed, data)?.teams;
    const one = [
      ["Does Nursery have all its volunteers?", 0], ["Is Nursery covered at every service time?", 0], ["Does the nursery have all the volunteers it needs?", 0],
      ["Are all of the Nursery volunteers confirmed?", 0], ["Is Nursery covered at all service times?", 0], ["Is every spot in Nursery filled?", 0], ["Are all spots taken in the nursery?", 0],
      ["Is there anyone for each service in Nursery?", 0], ["Does Preschool have enough people at every time?", 1], ["Is First Steps covered each week?", 2],
      ["Do we have all the helpers for Preschool?", 1], ["Are all the leaders for Nursery confirmed?", 0], ["Does Nursery have every volunteer it asked for?", 0],
      ["Has each volunteer in Nursery answered?", 0], ["Are all of First Steps' kids spots covered?", 2], ["Is Toddlers 1 short for any of the services?", 4],
      ["Are the kids in Nursery covered for all services?", 0], ["Does the kids team Nursery have all its people?", 0], ["Is each kids volunteer in Nursery confirmed?", 0],
      ["Do all the kids volunteers in Preschool have background checks?", 1], ["Are all the kids workers in Nursery cleared?", 0], ["Are all the kids in Toddlers 1 covered?", 4],
      ["Are all kids spots in Nursery filled?", 0], ["Is every class in Nursery staffed?", 0], ["Are all the rooms in First Steps covered?", 2], ["Are all the nursery teams ready?", 0],
      ["Is there someone else for every service in the nursery?", 0], 
      ["Is Preschool ready, with all times covered?", 1], ["I'd like to know if every Nursery spot is filled", 0], ["Have all the people in Nursery answered?", 0],
      // (Review 16, #6 and #7: no kids teams as such in these, so the team they name.)
      ["How about each class, Nursery included?", 0], ["Are all the classes staffed, not just Nursery?", 0], ["Is every room covered, Nursery too?", 0], ["Are all areas of kids ministry ready? Is Preschool?", 1],
      ["Is Preschool full, and how are the others?", 1], ["Nursery and the rest?", 0], ["Is First Steps staffed, and all of them?", 2], ["Are kids roles covered in areas like the nursery?", 0], ["Nursery: and all the others?", 0],
      ["Are the Toddlers 1 volunteers all confirmed?", 4], ["Is all of Preschool covered?", 1], ["Is every team slot in Nursery filled?", 0], ["Do the kids in Nursery all have someone?", 0],
      ["Is the nursery team ready, all of it?", 0], ["Are all the kids covered in Nursery?", 0], ["Is every single spot in Nursery filled?", 0], ["Is every one of the Nursery volunteers confirmed?", 0],
    ] as const;
    expect(one.filter(([typed, i]) => JSON.stringify(teams(typed)) !== JSON.stringify([id(i)])).map(([typed]) => typed)).toEqual([]);
  });

  it("a question that names a kids team is about it (Codex review 15, #7)", () => {
    const names = ["Nursery", "Preschool", "First Steps"], base = kidsData();
    const data = { ...base, brief: { ...base.brief!, findings: [], positions: [] }, rules: { ...RULES, kidsTeams: names.map((name, i) => ({ team_id: `900${i}`, min_confirmed: 1, name })) } };
    const own: readonly (readonly [string, ...string[]])[] = [
      ["Have the Nursery volunteers answered, all of them?", "Nursery"], ["Are the Nursery volunteers ready, especially the Nursery leaders?", "Nursery"],
      ["Are all of the Nursery helpers confirmed?", "Nursery"], ["Is every Nursery volunteer confirmed?", "Nursery"],
      ["Are the Nursery volunteers confirmed, and the others?", "Nursery"], ["Have the volunteers in Nursery answered, and the rest?", "Nursery"],
      ["Is Nursery staffed at both services, all of them?", "Nursery"], ["Are the Nursery spots filled, all of them?", "Nursery"],
      ["Are the Nursery leaders confirmed, particularly the Nursery leader at 9:00?", "Nursery"], ["Is Nursery short of helpers besides the Nursery leaders?", "Nursery"],
      ["Who on the Nursery team has said yes, and who are the others?", "Nursery"], ["Have the people in First Steps replied, all of them?", "First Steps"],
      ["Are the Preschool workers confirmed, except the Preschool leaders?", "Preschool"], ["Is the Nursery team ready, other than the Nursery leaders?", "Nursery"],
      ["Do the Nursery volunteers like Nursery?", "Nursery"], ["Are the helpers for Nursery confirmed, all of them?", "Nursery"],
      ["How is it looking this week, especially Nursery?", "Nursery"], ["Are the Nursery team's volunteers confirmed, all of them?", "Nursery"],
      ["Are the Nursery kids covered, especially by the Nursery leaders?", "Nursery"], ["Is Preschool covered along with Nursery?", "Nursery", "Preschool"],
      // (Review 16, #6 and #7: no kids teams as such in these.)
      ["Is Nursery ready, and the others?", "Nursery"], ["Is Nursery covered, and the rest?", "Nursery"], ["Are the kids volunteers confirmed, especially in Nursery?", "Nursery"], ["Who is short besides Nursery?", "Nursery"],
      ["Does Nursery have enough people, and the others?", "Nursery"], ["Is Nursery short of volunteers, and the rest?", "Nursery"], ["Which teams other than Nursery still need helpers?", "Nursery"],
      ["Have all of them in Nursery answered?", "Nursery"], ["Are all of them confirmed in Nursery?", "Nursery"], ["Is Nursery's team ready, especially Nursery's leaders?", "Nursery"],
    ];
    const asked = (typed: string) => [typed, ...(kidsQuestion(typed, data)?.teams ?? []).map(t => names[Number(t.slice(-1))]!)];
    expect(own.map(([typed]) => asked(typed))).toEqual(own.map(q => [...q]));
  });

  it("words that only say what kind of role it is name no other team beside a kids team (Codex reviews 17, #8 and 18, part A, M1)", () => {
    const base = kidsData(), role = (team_id: string, name: string) => ({ team_id, name, remaining: 1, pending: 0, lead: "not-required" as const });
    const data = (kids: Record<string, string | null>, positions: [string, string][]) => ({ ...base, brief: { ...base.brief!, findings: [], positions: positions.map(p => role(...p)) },
      rules: { ...RULES, kidsTeams: Object.entries(kids).map(([team_id, name]) => ({ team_id, min_confirmed: 1, ...(name ? { name } : {}) })) } });
    const teams = (typed: string, d: ReturnType<typeof data>) => kidsQuestion(typed, d)?.teams ?? null;
    // (Whether or not the Church rules keep a name for the kids team itself.)
    for (const name of [null, "Nursery"]) for (const [lead, typed] of [data({ 9000: name }, [["9000", "Nursery Team Lead"], ["800", "Team Lead"], ["801", "Greeter"], ["802", "Greeter Host"], ["9000", "Nursery Greeter"]])].flatMap(d => ["Is the nursery team lead covered?", "Is the Nursery's team lead covered?", "Who could be the nursery team lead?"].map(q => [d, q] as const))) expect(teams(typed, lead), typed).toEqual(["9000"]);
    const lead = data({ 9000: null }, [["9000", "Nursery Team Lead"], ["800", "Team Lead"], ["801", "Greeter"], ["802", "Greeter Host"], ["9000", "Nursery Greeter"]]);
    // Asked about beside it, it is: Ask answers. (Not "team lead", which only says what kind of role it is: Codex review 18, part A, M1.)
    expect(teams("Is the nursery team lead covered, and the team lead?", lead)).toEqual(["9000"]);
    for (const typed of ["Is Nursery covered, and the greeter?", "Are the greeter and the nursery greeter covered?", "Is the nursery greeter covered?"]) expect(teams(typed, lead), typed).toBeNull();
    // Words that only say what kind of role it is name no other team beside kids or a kids team (Codex review 18, part A, M1)...
    for (const name of [null, "Nursery"]) for (const kind of ["Team Lead", "Team Leader", "Volunteer Leader", "Team Helper", "Lead Volunteer"]) {
      const d = data({ 9000: name, 9001: "Preschool" }, [["9000", "Nursery"], ["9001", kind], ["800", kind], ["801", "Greeter"]]), k = kind.toLowerCase();
      for (const typed of [`Who could be the ${k} for Nursery?`, `Is there a ${k} in the nursery?`, `Nursery: who is the ${k}?`, `Does the nursery have its ${k}?`]) expect(teams(typed, d), typed).toEqual(["9000"]);
      expect(teams(`Who could be the ${k} for the kids?`, d)).toEqual(["9000", "9001"]);
      expect(teams(`Who could be the ${k} for Nursery, or a greeter?`, d)).toBeNull();
      // ... and alone they name whose it is, as before: another team's too, so Ask answers.
      expect(teams(`Is the ${k} covered?`, d)).toBeNull();
      expect(kidsQuestion(`Who could be the ${k} for Nursery?`, { ...d, rules: RULES })?.teams).toEqual(["9000"]);
    }
    // (A kids team's name of such words alone names every one: it has no word of its own.)
    for (const d of [data({ 9000: "Kids Helpers", 9001: "Nursery" }, [["800", "Team Helper"]]), data({ 9000: null, 9001: "Nursery" }, [["9000", "Kids Helpers"], ["800", "Team Helper"]])]) {
      expect(teams("Are the Kids Helpers covered?", d)).toEqual(["9000", "9001"]);
      expect(teams("Who could be a team helper in the nursery?", d)).toEqual(["9001"]);
    }
  });

  it("which kids teams a question is about is what version 0.18.1's own code chose (Codex review 22, #3, #4)", () => {
    // (kids-questions-0181.json: its choices, recorded once from its real code, one letter for each question.)
    const { chose } = JSON.parse(readFileSync(new URL("./kids-questions-0181.json", import.meta.url), "utf8")) as { chose: string[] }, wrong: string[] = [];
    let i = 0;
    for (const { setup, data, questions } of kidsAsks(KEPT_EVERY)) {
      const kept = chose[i++]!;
      expect(kept, setup).toHaveLength(questions.length);
      questions.forEach((q, k) => { const now = choiceOf(data, kidsQuestion(q, data)); if (now !== kept[k]) wrong.push(`${setup} ${q}: ${now}, and 0.18.1 ${kept[k]}`); });
    }
    expect(i).toBe(chose.length);
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it("a number that says how many, or letters with \"through\" between, leave no team out (Codex review 22, #3, #4)", async () => {
    // Two confirmed on the first and last, one where two are asked for on the other.
    const about = async (names: readonly string[], short: string, typed: string) => {
      const c = nov22Capture(), row = c.reads.find(r => r.collection === "team_members")!, one = (row.body!.data as Record<string, unknown>[])[0]!;
      const on = names.flatMap((name, i) => Array.from({ length: name === short ? 1 : 2 }, (_, k) => ({ ...one, id: `8${i}${k}`, attributes: { ...one["attributes"] as object, status: "C", team_position_name: name },
        relationships: { ...one["relationships"] as object, person: { data: { type: "Person", id: `7${i}${k}` } }, team: { data: { type: "Team", id: `90${i}` } } } })));
      c.reads = c.reads.map(r => r.collection === "team_members" ? { ...r, body: { data: on } } as unknown as typeof r : r.collection === "needed_positions" ? { ...r, body: { data: [] } } as unknown as typeof r : r);
      const out = (await local(typed, harnessData({ mode: "live", capture: c, rules: { ...RULES, kidsBackgroundChecks: false, kidsTeams: names.map((name, i) => ({ team_id: `90${i}`, min_confirmed: 2, name })) } })))!;
      return out.restored.join("\n");
    };
    for (const [names, short, typed] of [[["Nursery 1", "Nursery 2"], "Nursery 2", "Is the nursery one person short?"], [["Kids A Helpers", "Kids B", "Kids C"], "Kids B", "Are Kids A through C covered?"]] as const) {
      const said = await about(names, short, typed);
      expect(said, typed).toMatch(new RegExp(`${short} .*has 1 confirmed person, and your Church rules ask for at least 2`, "u"));
      expect(said, typed).not.toContain("found nothing");
    }
  });

  it("Is the nursery ready for Sunday? Every Nursery item the Sunday page shows, the background check from local data, kept on this Mac", async () => {
    const out = (await local("Is the nursery ready for Sunday?"))!;
    expect(out.restored).toEqual([
      "Needs a decision: Nursery volunteer at 9:30 AM on November 22 still needs 1 more person, by Planning Center's count. Already confirmed: Blake Ashgrove. " +
        "Team leaders in Planning Center: Jordan Ashdown (oversight of the team, not a serving assignment).",
      "Needs a decision: Nursery volunteer at 9:30 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 2. Pending isn't counted, and Ozzie doesn't check ages.",
      "Needs a decision: Blake Ashgrove has no current background check on file. Scheduled for Nursery volunteer at 9:30 AM on November 22. " +
        `Your Church rules ask for a current background check before serving with kids. From Planning Center People, checked 10:00 AM on November 20. ${KEPT_HERE}`,
    ]);
    expect(out.restored.join(" ")).not.toMatch(/Lyrics|Cameron|Greeter/u);
    // Where it came from: Services for the Sunday, People for the background check, and the Church rules that ask for both.
    expect(out.evidence.map(e => e.tool)).toEqual(["sunday.overview", "sunday.open_needs"]);
    expect(out.sources.map(s => s.source)).toEqual(["Planning Center People", "Church rules on this Mac"]);
    expect(out.gaps).toEqual([]);
  });

  it("says when Ozzie checked on this Mac's clock, while the service time stays on the church's (polish 4)", async () => {
    expect(kidsData().brief!.time_zone).toBe("America/New_York");
    const line = async (macZone: string) => (await local("Is the nursery ready for Sunday?", kidsData(), macZone))!.restored.at(-1)!;
    expect(await line("America/Los_Angeles")).toContain("Scheduled for Nursery volunteer at 9:30 AM on November 22. ");
    expect(await line("America/Los_Angeles")).toContain("From Planning Center People, checked 7:00 AM on November 20.");
    expect(await line("Asia/Tokyo")).toContain("Scheduled for Nursery volunteer at 9:30 AM on November 22. ");
    expect(await line("Asia/Tokyo")).toContain("From Planning Center People, checked 12:00 AM on November 21.");
    // The sentence as written keeps the time whole, marked as a check time: nothing about it is ever sent (background checks never are).
    const tools = new HarnessTools(kidsData(), new HarnessSession(), { now: () => FRESH });
    const written = await kidsAnswer(tools, kidsQuestion("Is the nursery ready for Sunday?", kidsData())!, signal);
    expect(written.paragraphs.at(-1)).toMatch(/checked \{\{checked:2026-11-20T10:00-05:00\}\}\./u);
  });

  it("the question Ask prepares gives Planning Center's timed rows on the church's clock, on a Mac set to another zone (issue 62)", () => {
    const data = kidsData();
    expect(data.brief!.time_zone).toBe("America/New_York");
    const timed = (mac: string) => {
      const was = process.env.TZ;
      process.env.TZ = mac;
      try {
        expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(mac);
        const q = new Harness({ workspace_id: "w", data, skills, runtime: new TsLoop(), model: async () => { throw new Error("no model"); }, now: () => FRESH })
          .prepare("Are the kids teams covered?");
        if (!q.ok) throw new Error(q.refusal);
        // Each finding row with a service time (N, M, W, B, A, U): its kind and time.
        return q.asked.context.facts.split("\n").flatMap(l => /^F\d+ \| [NMWBAU] \| /u.test(l) ? [`${l.split(" | ")[1]} ${l.split(" | ")[3]}`] : []);
      } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
    };
    const church = timed("America/New_York");
    // The kids count and the role that needs people, at the 9:30 service.
    expect(church).toEqual(expect.arrayContaining(["A 2026-11-22 09:30-10:30", "N 2026-11-22 09:30-10:30"]));
    expect(church.every(t => /^[A-Z] 2026-11-22 (09:30|11:00)-/u.test(t)), church.join(", ")).toBe(true);
    for (const mac of ["America/Los_Angeles", "Asia/Tokyo", "UTC"]) expect(timed(mac), mac).toEqual(church);
  });

  it("the fictional import's time is when Ozzie read it: this Mac's clock; the import's own event times keep the church's (polish 4)", async () => {
    const data = harnessData();
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
    const env = await tools.run("today.attention", {}, signal, "t");
    const payload = env.payload as Record<string, unknown>;
    // The tool result keeps its ISO time, exactly as it always was: only the sentence written on this Mac marks it.
    expect(payload["imported_at"]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}-05:00$/u);
    const [line] = composeAnswer(JSON.stringify({ answer: "facts", facts: [payload["fact"]] }), [env]).paragraphs;
    expect(line).toContain(`from {{checked:${payload["imported_at"] as string}}}`);
    const shown = (macZone: string) => restoreLabels(line!, tools.session, { names: data.capture!.names, timeZone: "America/Chicago", macZone });
    const at = Date.parse(payload["imported_at"] as string);
    const on = (zone: string) => {
      const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "long", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h12" }).formatToParts(at);
      const v = (t: string) => p.find(x => x.type === t)!.value;
      return `${v("hour")}:${v("minute")} ${v("dayPeriod")} on ${v("month")} ${v("day")}`;
    };
    expect(shown("Asia/Tokyo")).toContain(`import from ${on("Asia/Tokyo")},`);
    expect(shown("America/Los_Angeles")).toContain(`import from ${on("America/Los_Angeles")},`);
    expect(on("Asia/Tokyo")).not.toBe(on("America/Chicago"));
  });

  it("Any background check problems? Only background checks, across the kids teams", async () => {
    const out = (await local("Any background check problems?"))!;
    expect(out.restored).toEqual([
      expect.stringMatching(/^Needs a decision: Blake Ashgrove has no current background check on file\. Scheduled for Nursery volunteer at 9:30 AM on November 22\./u),
      expect.stringMatching(/^Needs a decision: Cameron Larkspur's background check on file expires before Sunday\. Scheduled for Lyrics at 9:30 AM on November 22\..* Kept on this Mac; never sent to an AI\.$/u),
    ]);
  });

  it("never says no one else is on the team where its service wasn't read whole (Codex review 11, #H5)", async () => {
    const data = kidsData();
    const partly = { ...data, brief: { ...data.brief!, sources: { ...data.brief!.sources, failed: [{ collection: "team_members", outcome: "timeout" as const }] } } };
    const out = (await local("Who could cover the nursery?", partly))!.restored;
    expect(out).not.toContain("The check found no one else on the team for Nursery volunteer.");
    expect(out).toContain(CANT_TELL);
    // Only the reads it rests on: the team's list and who is scheduled, never blockouts or team leaders.
    const said = async (collection: string) => (await local("Who could cover the nursery?", { ...data, brief: { ...data.brief!, sources: { ...data.brief!.sources, failed: [{ collection, outcome: "timeout" as const }] } } }))!.restored;
    expect(await said("team_position_assignments")).toContain(CANT_TELL);
    for (const other of ["person_blockouts", "person_schedules", "team_leaders"]) expect(await said(other), other).toContain("The check found no one else on the team for Nursery volunteer.");
  });

  it("another team's list not read takes nothing from the nursery's \"no one else\" (Codex review 12, #7)", async () => {
    const data = kidsData();
    const said = async (team_id: string) => (await local("Who could cover the nursery?", { ...data,
      brief: { ...data.brief!, sources: { ...data.brief!.sources, failed: [{ collection: "team_position_assignments", outcome: "timeout", team_id }] } } }))!.restored;
    expect(await said(TEAMS.greeter)).toContain("The check found no one else on the team for Nursery volunteer.");
    expect(await said(TEAMS.nursery)).not.toContain("The check found no one else on the team for Nursery volunteer.");
    expect(await said(TEAMS.nursery)).toContain(CANT_TELL);
  });

  it("says \"for anyone on your kids teams\" only where the finding's own why says it (Codex review 11, #M6)", async () => {
    const none = JSON.parse(JSON.stringify(withFictionalBackgroundChecks(nov22Capture()))) as SundayCapture;
    for (const r of none.reads) if (r.collection === "people_background_checks") r.body = { data: [], meta: { count: 0, total_count: 0 } };
    const data = harnessData({ mode: "live", rules: KIDS_RULES, capture: none });
    const sentences = async (d: HarnessData) => (await local("Any background check problems?", d))!.restored.join(" ");
    expect(await sentences(data)).toContain("for anyone on your kids teams");
    // Another service's kids team has someone with a current check (kids-rules.ts anyoneAcross takes the line out).
    const [, mine] = anyoneAcross([{ findings: [], kids_checks_not_all_missing: true as const }, data.brief!]);
    expect(await sentences({ ...data, brief: mine as typeof data.brief })).not.toContain("for anyone on your kids teams");
    expect(await sentences({ ...data, brief: mine as typeof data.brief })).toContain("Worth a look: ");
  });

  it("Who could cover the nursery? The open role and the people on its team, in label order, with what no overlap doesn't mean", async () => {
    const out = (await local("Who could cover the nursery?"))!;
    expect(out.restored).toEqual([
      expect.stringMatching(/^Needs a decision: Nursery volunteer at 9:30 AM on November 22 still needs 1 more person/u),
      "The check found no one else on the team for Nursery volunteer.",
      expect.stringMatching(/^Needs a decision: Nursery volunteer at 9:30 AM on November 22 has 1 confirmed person/u),
      expect.stringMatching(/^Needs a decision: Blake Ashgrove has no current background check on file\..* Kept on this Mac; never sent to an AI\.$/u),
    ]);
    expect(out.evidence.map(e => e.tool)).toEqual(["sunday.overview", "sunday.open_needs", "sunday.who_could_help"]);
    // A kids team with people on it: each one in label order (labels follow the order the tools first met people, which
    // says nothing about anyone), never ranked, and what no overlap doesn't mean.
    const greeters = (await local("Who could cover the greeters?", harnessData({ mode: "live", rules: { ...RULES, kidsTeams: [{ team_id: TEAMS.greeter, min_confirmed: 1 }] } })))!;
    expect(greeters.restored).toEqual([
      expect.stringMatching(/^Needs a decision: Greeter at 9:30 AM on November 22 still needs 1 more person/u),
      "Riley Thornbury has no overlap found for Greeter.",
      "Sam Whitcombe was left out for Greeter: a blockout covers this time.",
      "Morgan Ellingsworth was left out for Greeter: confirmed elsewhere at this time.",
      "Casey Pemberly has a possible conflict for Greeter: pending elsewhere at this time.",
      "Drew Halvorsen's availability for Greeter needs confirmation: a blockout couldn't be checked.",
      NOT_FREE, NOT_RANKED,
      // A check-in suggested for someone on the team is theirs too (Codex review 9).
      expect.stringMatching(/^Worth a look: Avery Brightwater is scheduled 3 weeks in a row\./u),
    ]);
  });

  it("never says it found nothing for a kids team that wasn't read whole (Codex review 7, #9)", async () => {
    const rules: SundayRules = { ...RULES, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }], kidsBackgroundChecks: false };
    // Nursery asked for at two service times, its one volunteer confirmed for both: how many more it needs isn't known.
    const twice = (): SundayCapture => {
      const c = nov22Capture(), rows = (n: string) => c.reads.find(r => r.collection === n)!.body!;
      const times = rows("plan_times").data as { id: string; attributes: Record<string, unknown> }[];
      times.push({ ...times[0]!, id: "9002", attributes: { ...times[0]!.attributes, starts_at: "2026-11-22T17:00:00Z", ends_at: "2026-11-22T18:00:00Z" } });
      const needs = rows("needed_positions").data as { id: string; relationships: { time: { data: { id: string; type: string } } } }[], need = needs.find(n => n.id === "302")!;
      needs.push({ ...structuredClone(need), id: "303", relationships: { ...need.relationships, time: { data: { ...need.relationships.time.data, id: "9002" } } } });
      const member = (rows("team_members").data as { id: string; relationships: Record<string, unknown> }[]).find(m => m.id === "402")!;
      member.relationships["times"] = { data: ["9001", "9002"].map(id => ({ type: "PlanTime", id })) };
      return c;
    };
    const data = harnessData({ mode: "live", rules, capture: twice() });
    expect(data.brief!.positions.find(p => p.name === "Nursery")!.remaining).toBeNull();
    const found = "This check found nothing for Nursery that needs a decision or is worth a look.";
    const out = (await local("Is Nursery covered?", data))!;
    expect(out.restored).toEqual([CANT_TELL]);
    // (Why it can't, both ways: its number, and that it has no one serving time, Codex review 10, #H6.)
    expect(out.gaps).toEqual(["Planning Center didn't say how many people Nursery needs, so Ozzie doesn't count it as full.",
      "Nursery isn't tied to a service time in Planning Center, so Ozzie can't tell when it serves. Set the role's time in Planning Center to have it checked."]);
    // Everything read and counted: said, as before.
    const whole = harnessData({ mode: "live", rules, capture: (() => { const c = nov22Capture(); (c.reads.find(r => r.collection === "needed_positions")!.body!.data as { id: string; attributes: { quantity: number } }[]).find(n => n.id === "302")!.attributes.quantity = 0; return c; })() });
    expect((await local("Is Nursery covered?", whole))!.restored).toEqual([found]);
    // A read that didn't complete, an out-of-date check, and a background check the rules ask for that couldn't be read: none is "nothing".
    const failed = { ...whole, brief: { ...whole.brief!, sources: { ...whole.brief!.sources, failed: [{ collection: "needed_positions", outcome: "timeout" as const }] } } };
    const stale = { ...whole, brief: { ...whole.brief!, stale: true } };
    const unchecked = { ...whole, brief: { ...whole.brief!, not_checked: ["Background checks for 1 person: took too long."] } };
    for (const [name, gone] of [["failed", failed], ["stale", stale], ["background checks unread", unchecked]] as const) {
      expect((await local("Is Nursery covered?", gone))!.restored, name).toEqual([CANT_TELL]);
    }
    // One marked since its check, which made no such read: answered with that said beside it, as in 0.18.1 (Codex review 25, #3).
    const since = "Background checks weren't part of this check. Check Planning Center again to include them.";
    const marked = (await local("Is Nursery covered?", { ...whole, brief: { ...whole.brief!, not_checked: [since] } }))!;
    expect([marked.restored, marked.gaps]).toEqual([[found], [since]]);
  });

  it("never says it found nothing for a kids team over blockouts or group meetings it didn't read, or a group meeting at serving time (Codex review 8, #4)", async () => {
    const rules: SundayRules = { ...RULES, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }], kidsBackgroundChecks: false };
    const found = "This check found nothing for Nursery that needs a decision or is worth a look.";
    type Row = { id: string; type: string; attributes: Record<string, unknown> };
    // Nursery needs no one more, no one has a blockout, and no group meets while anyone serves.
    const quiet = (meetingAt = "2026-11-22T22:00:00Z"): SundayCapture => {
      const c = nov22Capture(), rows = (r: SundayCapture["reads"][number]) => (r.body?.data ?? []) as Row[];
      (rows(c.reads.find(r => r.collection === "needed_positions")!).find(n => n.id === "302")!).attributes["quantity"] = 0;
      for (const r of c.reads) if (r.collection === "person_blockouts") r.body = { ...r.body!, data: [] };
      const added = harnessData({ mode: "live", rules, capture: c }).capture!;
      for (const r of added.reads) if (r.collection === "groups_group_events") for (const e of rows(r)) Object.assign(e.attributes, { starts_at: meetingAt, ends_at: new Date(Date.parse(meetingAt) + 3_600_000).toISOString() });
      return added;
    };
    const data = (capture: SundayCapture) => ({ ...harnessData({ mode: "live", rules }), capture,
      brief: buildSundayBrief(capture, rules, FRESH), operations: sundayOperations(capture, rules, { now: FRESH }) });
    expect((await local("Is Nursery covered?", data(quiet())))!.restored).toEqual([found]);
    // A blockout of theirs that couldn't be read.
    const nursery = data(quiet()).brief.positions.find(p => p.name === "Nursery")!;
    const unreadable = quiet();
    for (const r of unreadable.reads) if (r.collection === "person_blockouts") r.body = { ...r.body!, data: [{ type: "Blockout", id: "899", attributes: { starts_at: "soon", ends_at: "2026-11-22T17:00:00Z", repeat_frequency: "no_repeat" } }] as never };
    expect(data(unreadable).brief.partial, nursery.name).toBe(true);
    expect((await local("Is Nursery covered?", data(unreadable)))!.restored).toEqual([CANT_TELL]);
    // (The fixtures' one group member, put on Nursery.)
    const onNursery = (c: SundayCapture) => {
      for (const r of c.reads) if (r.collection === "team_members") {
        const m = (r.body!.data as unknown as (Row & { relationships: Record<string, unknown> })[]).find(x => x.id === "403")!;
        Object.assign(m.attributes, { team_position_name: "Nursery", status: "C" });
        m.relationships["team"] = { data: { type: "Team", id: TEAMS.nursery } };
      }
      return c;
    };
    // Group meetings that weren't read, of someone on Nursery (of anyone else, they take nothing from it: Codex review 24, #6).
    const gone = quiet();
    for (const r of gone.reads) if (r.collection === "groups_group_events") r.outcome = "timeout";
    expect((await local("Is Nursery covered?", data(structuredClone(gone))))!.restored).toEqual([found]);
    expect((await local("Is Nursery covered?", data(onNursery(gone))))!.restored).toEqual([CANT_TELL]);
    // Someone on Nursery whose group meets while they serve: said, never "nothing".
    const serving = onNursery(quiet("2026-11-22T14:30:00Z"));
    const out = (await local("Is Nursery covered?", data(serving)))!;
    expect(out.restored).not.toContain(found);
    expect(out.restored).toContainEqual(expect.stringMatching(/^Worth a look: .*Nursery .*group meets/u));
  });

  it("counts a finding that touches several roles for the kids team of any of them (Codex review 8, #7)", async () => {
    const rules: SundayRules = { ...RULES, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }], kidsBackgroundChecks: false };
    const capture = nov22Capture();
    (capture.reads.find(r => r.collection === "needed_positions")!.body!.data as { id: string; attributes: { quantity: number } }[]).find(n => n.id === "302")!.attributes.quantity = 0;
    const data = harnessData({ mode: "live", rules, capture });
    // Someone on Greeter, listed first, and on Nursery, whose blockout overlaps both: one finding (sunday-brief.ts).
    const serving = [{ name: "Greeter", team_id: TEAMS.greeter }, { name: "Nursery", team_id: TEAMS.nursery }].map(s => ({ ...s, status: "confirmed" as const, interval: null }));
    const blocked: Finding = { id: "blockout:P9", key: "blockout:P9", kind: "blockout", tone: "look", person_id: Object.keys(capture.names)[0]!, serving, why: [],
      position: { id: "position:1", team_id: TEAMS.greeter, name: "Greeter", interval: null } };
    const out = (await local("Is Nursery covered?", { ...data, brief: { ...data.brief!, findings: [...data.brief!.findings, blocked] } }))!;
    expect(out.restored.join(" ")).not.toContain("found nothing for");
    expect(out.restored).toEqual([expect.stringMatching(/^Worth a look: .*Greeter \(confirmed\) and Nursery \(confirmed\)/u)]);
  });

  it("says plainly when nothing was found, what it didn't check, and when no kids team is marked", async () => {
    // A kids team that isn't on the plan wasn't looked at: never "found nothing" for it, never blank, with what wasn't
    // counted as Worth a look (Codex review 11, #H6).
    const quiet = harnessData({ mode: "live", rules: { ...RULES, kidsTeams: [{ team_id: "7599999", min_confirmed: 2 }] } });
    const clear = (await local("Are the kids teams ready?", quiet))!;
    expect(clear.restored).toEqual([CANT_TELL]);
    expect(clear.gaps).toEqual(["1 kids team isn't on this Sunday's plan, so it wasn't counted."]);
    // Background checks that weren't part of the check are Worth a look, never "on file".
    const unread = harnessData({ mode: "live", rules: KIDS_RULES });
    const lines = (await local("Do the kids teams have background checks?", unread))!;
    expect(lines.restored).toEqual([BACKGROUND_UNCONFIRMED]);
    expect(lines.gaps).toEqual(["Background checks weren't part of this check. Check Planning Center again to include them."]);
    // Every background check read and none flagged: only then is "on file" said.
    const onFile = (await local("Any background check problems?", harnessData({ mode: "live", rules: KIDS_RULES, capture: allCleared() })))!;
    expect(onFile.restored).toEqual([BACKGROUND_ON_FILE]);
    // The rule turned off: said so.
    const off = (await local("Any background check problems?", kidsData({ ...KIDS_RULES, kidsBackgroundChecks: false })))!;
    expect(off.restored).toEqual([BACKGROUND_OFF]);
    // No kids team marked: said so, with what the check found for the team named.
    const none = (await local("Is the nursery ready?", kidsData(RULES)))!;
    expect(none.restored[0]).toBe(NO_KIDS_TEAM);
    expect(none.sources.map(s => s.source)).toEqual(["Church rules on this Mac"]);
    expect(kidsWording("Is the nursery ready?") && kidsWording("Any background-check problems?") && !kidsWording("Draft a note for the nursery") && !kidsWording("Is Greeter ready?")).toBe(true);
    expect(none.restored[1]).toMatch(/^Needs a decision: Nursery volunteer at 9:30 AM on November 22 still needs 1 more person/u);
    expect(none.restored.join(" ")).not.toMatch(/background check on file/u);
    // Who could cover it doesn't need that line.
    expect((await local("Who could cover the nursery?", kidsData(RULES)))!.restored[0]).toMatch(/^Needs a decision: Nursery volunteer at 9:30 AM/u);
  });
});

describe("a kids team's answer comes from everyone on it (Codex review 9)", () => {
  type Member = { id: string; attributes: Record<string, unknown>; relationships: Record<string, { data: unknown }> };
  type Need = { attributes: Record<string, unknown>; relationships: Record<string, { data: unknown }> };
  const kids = (...teams: string[]): SundayRules => ({ ...RULES, kidsTeams: teams.map(team_id => ({ team_id, min_confirmed: 1 })), kidsBackgroundChecks: false });
  const found = (team: string) => `This check found nothing for ${team} that needs a decision or is worth a look.`;
  /** Puts a scheduled row on a team and role, at the plan's 9:30 time ("9001") or its second ("9002"). */
  const put = (m: Member, team: string, role: string, times: string[] = ["9001"], status = "C") => {
    Object.assign(m.attributes, { team_position_name: role, status });
    Object.assign(m.relationships, { team: { data: { type: "Team", id: team } }, times: { data: times.map(id => ({ type: "PlanTime", id })) } });
  };
  /** "403" (Cameron) is the fixtures' one group member; their group meets at 9:30 (`serving`) or well after. */
  const serving = "2026-11-22T14:30:00Z";
  const row = (members: Member[], id: string) => members.find(m => m.id === id)!;
  /** A second time on the plan, no one more needed, no blockouts, and no group meeting at serving time unless asked. */
  function quiet(edit: (members: Member[], needs: Need[]) => void = () => {}, meetingAt = "2026-11-22T22:00:00Z"): SundayCapture {
    const c = nov22Capture(), data = (n: string) => c.reads.find(r => r.collection === n)!.body!.data;
    const times = data("plan_times") as { id: string; attributes: Record<string, unknown> }[];
    times.push({ ...times[0]!, id: "9002", attributes: { ...times[0]!.attributes, starts_at: "2026-11-22T16:00:00Z", ends_at: "2026-11-22T17:00:00Z" } });
    const needs = data("needed_positions") as unknown as Need[];
    for (const n of needs) n.attributes["quantity"] = 0;
    for (const r of c.reads) if (r.collection === "person_blockouts") r.body = { ...r.body!, data: [] };
    edit(data("team_members") as unknown as Member[], needs);
    const added = harnessData({ mode: "live", capture: c }).capture!;
    for (const r of added.reads) if (r.collection === "groups_group_events") for (const e of r.body!.data as { attributes: Record<string, unknown> }[]) {
      Object.assign(e.attributes, { starts_at: meetingAt, ends_at: new Date(Date.parse(meetingAt) + 1_800_000).toISOString() });
    }
    return added;
  }
  const dataOf = (capture: SundayCapture, rules: SundayRules): HarnessData => ({ ...harnessData({ mode: "live", rules }), capture,
    brief: buildSundayBrief(capture, rules, FRESH), operations: sundayOperations(capture, rules, { now: FRESH }) });
  const said = async (data: HarnessData, typed = "Is the nursery ready?") => (await local(typed, data))!.restored;

  it("says a background check of someone whose finding names their other kids team (Codex review 9, #H3)", async () => {
    const rules = { ...kids(TEAMS.lyrics, TEAMS.nursery), kidsBackgroundChecks: true };
    // Blake: Lyrics at 9:30, listed first, and Nursery at 11:00, with no current background check.
    const capture = withFictionalBackgroundChecks(quiet((members, needs) => {
      needs[1]!.relationships.time = { data: { type: "PlanTime", id: "9002" } };
      put(row(members, "402"), TEAMS.nursery, "Nursery", ["9002"]);
      const first = structuredClone(row(members, "402"));
      first.id = "404";
      put(first, TEAMS.lyrics, "Lyrics");
      members.unshift(first);
    }));
    const data = dataOf(capture, rules), blake = data.brief!.findings.filter(f => f.kind === "background-check" && f.person_id === "502");
    expect(blake.map(f => f.position!.team_id)).toEqual([TEAMS.lyrics]);
    const sentence = expect.stringMatching(/^Needs a decision: Blake Ashgrove has no current background check on file\. Scheduled for Nursery at 11:00/u);
    for (const typed of ["Is the nursery ready?", "Any background check problems in the nursery?"]) expect(await said(data, typed), typed).toEqual([sentence]);
    // Set aside, it is counted there too.
    const aside = setAsideIn(data, f => f.kind === "background-check" && f.person_id === "502");
    expect(await said(aside)).toEqual([setAside(1)]);
    expect(await said(aside, "Any background check problems in the nursery?")).toContain(setAside(1, "background check"));
  });

  it("a time is said with their roles only when it is each one's own (Codex review 18, #6)", async () => {
    const rules = { ...kids(TEAMS.lyrics, TEAMS.nursery), kidsBackgroundChecks: true };
    // Blake: Lyrics at 9:30, listed first; Nursery and Nursery Welcome at these times.
    const at = (nursery: string[], welcome: string[]) => dataOf(withFictionalBackgroundChecks(quiet((members, needs) => {
      needs[1]!.relationships.time = { data: { type: "PlanTime", id: "9002" } };
      const first = structuredClone(row(members, "402")), second = structuredClone(first);
      put(row(members, "402"), TEAMS.nursery, "Nursery", nursery);
      first.id = "404"; put(first, TEAMS.lyrics, "Lyrics");
      second.id = "405"; put(second, TEAMS.nursery, "Nursery Welcome", welcome);
      members.unshift(first); members.push(second);
    })), rules);
    const where = async (data: HarnessData) => (await said(data, "Any background check problems in the nursery?")).map(l => /Scheduled for ([^.]*)\./u.exec(l)?.[1]);
    expect(await where(at(["9002"], ["9001"]))).toEqual(["Nursery, Nursery Welcome this Sunday"]);
    expect(await where(at(["9001"], ["9002"]))).toEqual(["Nursery, Nursery Welcome this Sunday"]);
    for (const [nursery, welcome] of [[["9002"], ["9002"]], [["9002"], ["9001", "9002"]]] as const) expect(await where(at([...nursery], [...welcome]))).toEqual(["Nursery, Nursery Welcome at 11:00 AM on November 22"]);
  });

  it("says their own service times on the team asked about, never another team's, a setup's or a rehearsal's (Codex review 28, #2)", async () => {
    const rules = { ...kids(TEAMS.lyrics, TEAMS.nursery), kidsBackgroundChecks: true };
    // The plan's services at 9:30, 11:00 and 1:00, a setup at 8:00 and a rehearsal at 7:00.
    const CLOCK: Record<string, string> = { "9001": "9:30 AM", "9002": "11:00 AM", "9003": "1:00 PM" };
    const at = (lyrics: string[], nursery: string[], first: "lyrics" | "nursery", typed: boolean) => dataOf(withFictionalBackgroundChecks(((c: SundayCapture) => {
      const times = c.reads.find(r => r.collection === "plan_times")!.body!.data as { id: string; attributes: Record<string, unknown> }[];
      const add = (id: string, hour: string, time_type?: string) => { times.unshift({ ...times[0]!, id, attributes: { ...times[0]!.attributes, starts_at: `2026-11-22T${hour}:00:00Z`, ends_at: `2026-11-22T${hour}:45:00Z`, ...(time_type ? { time_type } : {}) } }); };
      add("9003", "18"); add("9004", "13", "other"); add("9005", "12", "rehearsal");
      if (!typed) for (const t of times) if (t.attributes["time_type"] === "service") delete t.attributes["time_type"];
      return c;
    })(quiet(members => {
      const other = structuredClone(row(members, "402"));
      put(row(members, "402"), TEAMS.nursery, "Nursery", nursery);
      other.id = "404"; put(other, TEAMS.lyrics, "Lyrics", lyrics);
      if (first === "lyrics") members.unshift(other); else members.push(other);
    }))), rules);
    const wrong: string[] = [];
    let asked = 0, several = 0;
    for (const services of [[], ["9001"], ["9002"], ["9001", "9002"], ["9002", "9001"], ["9003", "9001", "9002"]]) for (const beside of [[], ["9004"], ["9005"], ["9005", "9004"]]) for (const own of beside.length ? [[...beside, ...services], [...services, ...beside]] : [services])
      for (const lyrics of [["9001"], ["9004", "9003"], ["9005"]]) for (const first of ["lyrics", "nursery"] as const) for (const typed of [true, false]) {
        const line = (await said(at(lyrics, own, first, typed), "Any background check problems in the nursery?")).find(l => l.startsWith("Needs a decision: Blake Ashgrove")) ?? "";
        const where = /Scheduled for ([^.]*)\./u.exec(line)?.[1], clocks = [...services].sort().map(id => CLOCK[id]!), all = clocks.length < 2 ? clocks.join("") : `${clocks.slice(0, -1).join(", ")} and ${clocks.at(-1)!}`;
        // (A finding that names this team itself says the first of them, as the kids rule put it there.)
        const want = !clocks.length ? "Nursery this Sunday" : first === "lyrics" ? `Nursery at ${all.replace(/M/u, "M on November 22")}` : `Nursery at ${CLOCK[services[0]!]!} on November 22`;
        asked++; if (clocks.length > 1) several++;
        if (where !== want) wrong.push(`${own.join()} beside ${lyrics.join()}, ${first} first: ${where}, not ${want}`);
      }
    expect(wrong).toEqual([]);
    expect([asked, several]).toEqual([504, 252]);
  });

  it("says a check-in suggested for someone on the team, which names no team (Codex review 9, #H3)", async () => {
    const data = dataOf(quiet(), { ...kids(TEAMS.nursery), checkInAfterSundaysInARow: 2 });
    expect(data.brief!.findings.filter(f => f.kind === "streak").map(f => [f.person_id, f.position])).toEqual([["501", undefined], ["502", undefined]]);
    expect(await said(data)).toEqual([expect.stringMatching(/^Worth a look: Blake Ashgrove /u)]);
    expect(await said(setAsideIn(data, f => f.kind === "streak" && f.person_id === "502"))).toEqual([setAside(1)]);
    // Someone on another team alone isn't this team's.
    expect(await said(dataOf(quiet(), { ...kids(TEAMS.greeter), checkInAfterSundaysInARow: 2 }), "Are the kids teams ready?")).toEqual([expect.stringMatching(/^Worth a look: Avery Brightwater /u)]);
  });

  it("says a scheduled lead's group meeting, though the lead is checked with another role (Codex review 9, #H4)", async () => {
    const rules = { ...kids(TEAMS.nursery), sundayLeads: [{ team_id: TEAMS.nursery, lead_position: "Nursery Lead" }] };
    const data = dataOf(quiet(members => put(row(members, "403"), TEAMS.nursery, "Nursery Lead"), serving), rules);
    expect(data.brief!.positions.map(p => p.name)).not.toContain("Nursery Lead");
    expect(await said(data)).toEqual([expect.stringMatching(/^Worth a look: .*Nursery Lead.*group meets/u)]);
  });

  it("says a group meeting of someone on a team named when no kids team is marked (Codex review 9, #H4)", async () => {
    const data = dataOf(quiet(members => put(row(members, "403"), TEAMS.nursery, "Nursery"), serving), { ...RULES });
    const out = await said(data);
    expect(out).toEqual([NO_KIDS_TEAM, expect.stringMatching(/^Worth a look: Cameron Larkspur.*group meets/u)]);
  });

  it("goes by who is on the team, never by a role's name or the same person's other assignment (Codex review 9, #M3)", async () => {
    const helpers = (members: Member[], needs: Need[]) => {
      put(row(members, "401"), TEAMS.greeter, "Helper");
      put(row(members, "402"), TEAMS.nursery, "Helper");
      for (const n of needs) n.attributes["team_position_name"] = "Helper";
    };
    // Another team's "Helper" meets while greeting.
    const other = quiet((members, needs) => { helpers(members, needs); put(row(members, "403"), TEAMS.greeter, "Helper"); }, serving);
    expect(await said(dataOf(other, kids(TEAMS.nursery)))).toEqual([found("Helper")]);
    // Greeting at 9:30, when their group meets, and on the nursery only at 11:00: the meeting isn't the nursery's.
    const both = (nursery: string) => quiet((members, needs) => {
      helpers(members, needs);
      // (The nursery's role at that one time: at two, it couldn't be counted, Codex review 10, #H6.)
      needs[1]!.relationships.time = { data: { type: "PlanTime", id: nursery } };
      put(row(members, "402"), TEAMS.nursery, "Helper", [nursery]);
      put(row(members, "403"), TEAMS.greeter, "Helper");
      const also = structuredClone(row(members, "403"));
      also.id = "404";
      put(also, TEAMS.nursery, "Helper", [nursery]);
      members.push(also);
    }, serving);
    expect(await said(dataOf(both("9002"), kids(TEAMS.nursery)))).toEqual([found("Helper")]);
    expect(await said(dataOf(both("9001"), kids(TEAMS.nursery)))).toEqual([expect.stringMatching(/^Worth a look: Cameron Larkspur.*group meets/u)]);
  });

  it("never says it found nothing beside an answer on the team that couldn't be read (Codex review 9, #H5)", async () => {
    const data = dataOf(quiet(members => put(row(members, "403"), TEAMS.nursery, "Nursery", ["9001"], "X")), kids(TEAMS.nursery));
    expect(data.brief!.findings.some(f => f.kind === "worth-a-look")).toBe(true);
    expect(await said(data)).toEqual([CANT_TELL]);
  });

  it("is held back only by a read it needed: another team's list, or someone else's, takes nothing from the nursery (Codex review 24, #6)", async () => {
    const rules = { ...kids(TEAMS.nursery), checkInAfterSundaysInARow: 9, kidsBackgroundChecks: true };
    const clear = () => { const c = withFictionalBackgroundChecks(quiet()), mine = new Set(on(c)); for (const r of c.reads) if (r.collection === "people_background_checks" && mine.has(r.people_person_id!)) r.body = structuredClone(allCleared().reads.find(x => x.collection === r.collection && x.people_person_id === r.people_person_id)!.body!); return c; };
    const on = (c: SundayCapture, status?: string) => (c.reads.find(r => r.collection === "team_members")!.body!.data as unknown as Member[])
      .filter(m => (m.relationships["team"]!.data as { id: string }).id === TEAMS.nursery && m.attributes["status"] !== "D" && (!status || m.attributes["status"] === status)).map(m => (m.relationships["person"]!.data as { id: string }).id);
    expect(await said(dataOf(clear(), rules))).toEqual([found("Nursery")]);
    const mine = new Set(on(clear())), sure = new Set(on(clear(), "C")), wrong: string[] = [];
    const groupsOf = (c: SundayCapture) => new Set(c.reads.filter(r => r.collection === "groups_person_memberships" && mine.has(r.groups_person_id!)).flatMap(r => (r.body?.data ?? []) as Member[]).map(m => (m.relationships["group"]!.data as { id: string }).id));
    let given = 0, kept = 0;
    for (const [i, r] of clear().reads.entries()) {
      const c = clear(), own = groupsOf(c);
      Object.assign(c.reads[i]!, { outcome: "timeout" }); delete (c.reads[i] as { body?: unknown }).body;
      // What "found nothing" rests on: who is scheduled, when and how many are needed (and the church's zone, for the day groups
      // meet); and of these people alone their blockouts, weeks in a row, groups and background checks.
      const needed = ["organization", "plan", "plan_times", "needed_positions", "team_members"].includes(r.collection) || (r.collection === "person_blockouts" && mine.has(r.person_id!)) || (r.collection === "person_schedules" && sure.has(r.person_id!))
        || (r.collection === "people_background_checks" && mine.has(r.people_person_id!)) || (r.collection === "groups_person_memberships" && mine.has(r.groups_person_id!)) || (r.collection === "groups_group_events" && own.has(r.group_id!));
      const out = await said(dataOf(c, rules));
      if (needed) kept++; else given++;
      if (JSON.stringify(out) !== JSON.stringify([needed ? CANT_TELL : found("Nursery")])) wrong.push(`${r.collection} ${r.team_id ?? r.person_id ?? r.groups_person_id ?? r.people_person_id ?? r.group_id ?? ""}: ${out.join(" ")}`);
    }
    expect(wrong).toEqual([]);
    expect(Math.min(given, kept)).toBeGreaterThan(4);
  });

  it("asks of a team's own times whether its group meetings were read, never of the person's other serving (Codex review 27, #1)", async () => {
    // Cameron, confirmed on the nursery and for greeting; "9003" is the following evening, whose group meetings are never read, and "9004" no time of the plan.
    const at = (nursery: string[], greeting: string[], edit: (c: SundayCapture) => void = () => {}) => {
      const c = quiet((members, needs) => {
        needs[1]!.relationships.time = { data: { type: "PlanTime", id: nursery[0]! } };
        for (const id of ["402", "403"]) put(row(members, id), TEAMS.nursery, "Nursery", nursery);
        const also = structuredClone(row(members, "403"));
        also.id = "404"; put(also, TEAMS.greeter, "Greeter", greeting); members.push(also);
      });
      const times = c.reads.find(r => r.collection === "plan_times")!.body!.data as { id: string; attributes: Record<string, unknown> }[];
      times.push({ ...times[0]!, id: "9003", attributes: { ...times[0]!.attributes, starts_at: "2026-11-23T23:00:00Z", ends_at: "2026-11-24T00:30:00Z" } });
      edit(c);
      return said(dataOf(c, { ...kids(TEAMS.nursery), checkInAfterSundaysInARow: 0 }));
    };
    const unread = (collection: string) => (c: SundayCapture) => { for (const r of c.reads) if (r.collection === collection) { r.outcome = "timeout"; delete r.body; } };
    for (const greeting of [["9002"], ["9003"], ["9002", "9003"], ["9004"], []]) expect.soft(await at(["9001"], greeting), greeting.join()).toEqual([found("Nursery")]);
    // Its own time unread, or anything read of the person that all their times rest on.
    for (const [nursery, greeting] of [[["9003"], ["9001"]], [["9001", "9003"], ["9001"]], [["9003"], ["9003"]]] as const) expect.soft(await at([...nursery], [...greeting]), nursery.join()).toEqual([CANT_TELL]);
    for (const collection of ["groups_person_memberships", "groups_group_events"]) expect.soft(await at(["9001"], ["9003"], unread(collection)), collection).toEqual([CANT_TELL]);
  });

  it("never finds a team that isn't on the plan clear, and names only those it looked at (Codex review 11, #H6)", async () => {
    const off = "1 kids team isn't on this Sunday's plan, so it wasn't counted.";
    const alone = (await local("Are the kids teams ready?", dataOf(quiet(), kids("7599999"))))!;
    expect(alone.restored).toEqual([CANT_TELL]);
    expect(alone.gaps).toEqual([off]);
    // With one on the plan and clear, it is named; "your kids teams" would take in the other.
    const both = (await local("Are the kids teams ready?", dataOf(quiet(), kids(TEAMS.nursery, "7599999"))))!;
    expect(both.restored).toEqual([found("Nursery")]);
    expect(both.gaps).toEqual([off]);
    // Every one asked about on the plan: said of your kids teams, as before.
    expect(await said(dataOf(quiet(), { ...kids(TEAMS.nursery, TEAMS.greeter), checkInAfterSundaysInARow: 0 }), "Are the kids teams ready?")).toEqual([found("your kids teams")]);
  });

  it("says a blockout that couldn't be checked beside \"found nothing\" (Codex review 9, #H5)", async () => {
    const capture = quiet();
    capture.reads.find(r => r.collection === "person_blockouts" && r.person_id === "502")!.body =
      { data: [{ type: "Blockout", id: "899", attributes: { starts_at: "2026-10-04T13:00:00Z", ends_at: "2026-10-04T17:00:00Z", repeat_frequency: "every_1_week" } }] } as never;
    const data = dataOf(capture, kids(TEAMS.nursery)), line = "Blockouts for 1 scheduled person couldn't be checked for this service time.";
    expect(data.brief).toMatchObject({ partial: true, only_repeating: true });
    const out = (await local("Is the nursery ready?", data))!;
    expect([out.restored, out.gaps]).toEqual([[found("Nursery")], [line]]);
    // The Sunday's open decisions with none to list: the same line, and why no background check was made (Codex review 33, #1).
    const clear = await openDecisions(new HarnessTools({ ...data, operations: null }, new HarnessSession(), { now: () => FRESH }), signal);
    expect([clear.paragraphs, clear.gaps]).toEqual([[NOTHING_IN_WHAT_WAS_READ, BACKGROUND_OFF], [line]]);
  });

  it("counts what the group meetings, rooms and follow-ups set aside, as the Services page does (Codex review 9, #M4)", async () => {
    const stop = (kind: string, scope: object) => ({ type: "stop", id: kind, kind, at: CHECKED, scope, labels: {} }) as never;
    const meeting = stop("group-meeting", { person_id: "503" });
    const mine = quiet(members => put(row(members, "403"), TEAMS.nursery, "Nursery"), serving);
    const data = dataOf(mine, { ...kids(TEAMS.nursery), feedback: [meeting] });
    expect(data.operations!.hidden).toHaveLength(1);
    expect(await said(data)).toEqual([setAside(1)]);
    // Set aside while greeting at 9:30, on the nursery only at 11:00: not the nursery's.
    const elsewhere = quiet((members, needs) => {
      // (The nursery's role at that one time: at two, it couldn't be counted, Codex review 10, #H6.)
      needs[1]!.relationships.time = { data: { type: "PlanTime", id: "9002" } };
      put(row(members, "402"), TEAMS.nursery, "Nursery", ["9002"]);
      put(row(members, "403"), TEAMS.greeter, "Greeter");
      const also = structuredClone(row(members, "403"));
      also.id = "404";
      put(also, TEAMS.nursery, "Nursery", ["9002"]);
      members.push(also);
    }, serving);
    expect(await said(dataOf(elsewhere, { ...kids(TEAMS.nursery), feedback: [meeting] }))).toEqual([found("Nursery")]);
    // The Sunday's: the meeting, the room and the follow-up, each set aside, are all counted.
    const all = sundayOperations(mine, RULES, { now: FRESH })!.result!.findings;
    const feedback = [meeting, ...all.map(f => stop(f.kind, f.kind === "room-overlap" ? roomTarget(f, "x").scope : followUpTarget(f, "x").scope))];
    const three = dataOf(mine, { ...RULES, feedback });
    expect(three.operations!.hidden).toHaveLength(3);
    expect((await openDecisions(new HarnessTools(three, new HarnessSession(), { now: () => FRESH }), signal)).paragraphs).toContain(setAside(3));
    // With no service counted, the follow-ups answer counts the follow-up set aside.
    const only: HarnessData = { ...three, brief: null, followUpsOnly: true };
    expect(followUpsAnswer(only, "What still needs a decision?")!.paragraphs).toEqual([setAside(1)]);
    expect(followUpsAnswer(only, "Any follow-ups without an owner?")!.paragraphs).toEqual([expect.any(String), setAside(1)]);
  });
});

describe("a decision question: open decisions the answer left out are added on this Mac", () => {
  it("an overview cut for length: every open decision on the page, each said as its own finding, none mistaken for another (review item 6)", async () => {
    const data = crowded();
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
    const shown = sundayShownCount(applyDecisions(data.brief!, data.decisions), data.operations);
    const listed = (await openDecisions(tools, signal)).paragraphs;
    expect(listed[0]).toBe(onPage(SUNDAY_WORDS));
    // (Then why no background check was made; Codex review 33, #1.)
    expect(listed.at(-1)).toBe(NO_KIDS_TEAM);
    const items = listed.slice(1, -1);
    expect(items).toHaveLength(shown.decisions);
    // The roles in the page's order, then the room and the follow-up from their own tools. The heading says they need a
    // decision, so no item says it again (owner's read of 0.3.2); nothing above names the date, so each time keeps it.
    const roles = items.filter(t => /^\[Role \d+\] /u.test(t));
    expect(roles).toHaveLength(shown.decisions - 2);
    for (const t of items) expect(t).not.toMatch(/^Needs a decision/u);
    for (const t of roles) expect(t).toMatch(/^\[Role \d+\] at 2026-11-22T\d\d:\d\d-05:00 still needs 1 more person, by Planning Center's count\.$/u);
    const usher = (n: number) => { const target = tools.session.target(/\[Role \d+\]/u.exec(roles[n]!)![0]); return target?.kind === "role" ? target.name : null; };
    // The three the leader settled are left out; the rest in order, then the fictional Sunday's own two roles.
    expect(roles.map((_, i) => usher(i))).toEqual([...Array.from({ length: 9 }, (_, i) => `Usher ${i + 4}`), "Greeter", "Nursery"]);
    expect(items.slice(-2)).toEqual([expect.stringMatching(/^Room use needs review: /u), expect.stringMatching(/ has no owner\.$/u)]);
  });

  it("What still needs a decision this Sunday? The answer's own items, then the background checks, the follow-up and the room overlap it left out", async () => {
    const data = kidsData();
    // As Ozzie's AI answered live (2026-11-18): the roles and kids teams that need a decision, not the room or the follow-up.
    const model: ModelStep = async r => r.messages.length < 3 ? call("sunday.overview")
      : answer({ answer: "facts", facts: (results(r)[0]!.payload as { findings: { fact: string; tone: string; kind: string }[] }).findings
        .filter(f => f.tone === "needs a decision" && f.kind !== "room use needs review" && f.kind !== "needs an owner").map(f => f.fact) });
    const h = new Harness({ workspace_id: "w", data, skills, runtime: new TsLoop(), model, now: () => FRESH });
    const res = await h.ask("What still needs a decision this Sunday?");
    if (!res.ok) throw new Error(res.refusal);
    expect(DECISION_QUESTION.test("What still needs a decision this Sunday?")).toBe(true);
    const left = await decisionsLeftOut(h.tools, res.outcome.answer!, res.outcome.evidence, signal);
    const shown = left.paragraphs.map(p => left.fill(h.restore(p)));
    expect(shown[0]).toBe(ALSO_ON_SUNDAY);
    // Under a heading that says they need a decision, none says it again (owner's read of 0.3.2). The answer above didn't
    // say the date, so every time here keeps it.
    expect(shown.slice(1)).toEqual([
      expect.stringMatching(/^Blake Ashgrove has no current background check on file\. Scheduled for Nursery volunteer at 9:30 AM on November 22\..* Kept on this Mac; never sent to an AI\.$/u),
      expect.stringMatching(/^Cameron Larkspur's background check on file expires before Sunday\..* Kept on this Mac; never sent to an AI\.$/u),
      expect.stringMatching(/^Room use needs review: Sanctuary \(fictional\) has bookings that overlap on November 22 from /u),
      "Welcome follow-up (fictional), step Call a first-time guest, was due 5:27 PM on October 26 and has no owner.",
    ]);
    expect(left.evidence.map(e => e.tool)).toEqual(["sunday.overview", "rooms.conflicts", "followups.unowned"]);
    expect(left.sources.map(s => s.source)).toEqual(["Planning Center People"]);
  });

  it("says a room or follow-up once when an answer chose it from the overview and from its own tool, in its own tool's fuller words (review 2026-11-18)", async () => {
    const data = harnessData({ mode: "live" });
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
    const evidence = [await tools.run("sunday.overview", {}, signal, "t"), await tools.run("rooms.conflicts", {}, signal, "t"), await tools.run("followups.unowned", {}, signal, "t")];
    const rows = (e: ToolEnvelope, list: string) => ((e.payload as Record<string, unknown>)[list] as { fact: string; kind?: string }[]);
    const overviewOps = rows(evidence[0]!, "findings").filter(r => r.kind === "room use needs review" || r.kind === "needs an owner").map(r => r.fact);
    const own = [...rows(evidence[1]!, "rooms"), ...rows(evidence[2]!, "follow_ups")].map(r => r.fact);
    expect([overviewOps.length, own.length]).toEqual([2, 2]);
    const said = composeAnswer(JSON.stringify({ answer: "facts", facts: [...overviewOps, ...own] }), evidence).paragraphs;
    expect(said).toEqual([
      expect.stringMatching(/^Room use needs review: \[Room 1\] has bookings that overlap .* Planning Center doesn't show it as worked out\.$/u),
      "[Workflow 1], step [Step 1], was due 2026-10-26T17:27-04:00 and has no owner.",
    ]);
    // Only the overview's: said in its own words, under one label line.
    expect(composeAnswer(JSON.stringify({ answer: "facts", facts: overviewOps }), evidence).paragraphs).toEqual([
      "Needs a decision:", expect.stringMatching(/^\[Room 1\] has bookings that overlap on 2026-11-22 from /u), "[Workflow 1], step [Step 1], was due 2026-10-26T17:27-04:00 and has no owner."]);
  });

  it("the overview says the Sunday page's count, each room, follow-up and group meeting in its tone, and a settled decision as Resolved by you (live review 2026-11-18)", async () => {
    const greeter = harnessData().brief!.findings.find(f => f.kind === "needs-people")!;
    const data = harnessData({ mode: "live", decisions: [decide(greeter, "covered-outside", "A parent is covering", CHECKED)] });
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
    const overview = await tools.run("sunday.overview", {}, signal, "t");
    const p = overview.payload as { fact: string; findings: { fact: string; kind: string }[] };
    const every = JSON.stringify({ answer: "facts", facts: [p.fact, ...p.findings.map(f => f.fact)] });
    const shown = sundayShownCount(applyDecisions(data.brief!, data.decisions), data.operations);
    expect(shown).toMatchObject({ decisions: 3, looks: 3 });
    // Grouped as the Sunday page groups them, each group under one label line, in the overview's order within it; the date
    // the first sentence names isn't said again, and the follow-up keeps its own due date (owner's read of 0.3.2).
    expect(composeAnswer(every, [overview]).paragraphs.map(t => showTimes(t, data.brief!.time_zone))).toEqual([
      "For Sunday, November 22, 3 things need a decision and 3 are worth a look.",
      "Needs a decision:",
      "[Role 2] at 9:30 AM still needs 1 more person, by Planning Center's count.",
      "[Room 1] has bookings that overlap from 10:30 AM to 11:00 AM.",
      "[Workflow 1], step [Step 1], was due 5:27 PM on October 26 and has no owner.",
      "Worth a look:",
      "[Person 1] is pending for [Role 3] at 9:30 AM. The request hasn't been sent yet. Pending is not the same as asked.",
      "[Person 2] is scheduled 3 weeks in a row. Your Church rules suggest a check-in, which is about care, not performance.",
      "[Person 1] is scheduled for [Role 3] (pending) at 9:30 AM while their group meets at 9:30 AM.",
      "Resolved by you:",
      "[Role 1] at 9:30 AM still needs 1 more person, by Planning Center's count. You decided: covered outside Planning Center.",
    ]);
    // Said once: a decision question's answer that chose them gets nothing added for them.
    expect((await decisionsLeftOut(tools, every, [overview], signal)).paragraphs).toEqual([]);
    // "Based on" names where the room, follow-up and group meeting came from, not only the overview's Services.
    expect(chosenSources(every, [overview], tools.rowSources())).toEqual(["Planning Center Calendar", "Planning Center People", "Planning Center Groups"]
      .map(source => ({ source, check_time: tools.rowSources()!.check_time, completeness: "complete" })));
    expect(chosenSources(JSON.stringify({ answer: "facts", facts: [p.fact] }), [overview], null)).toEqual([]);
    // Without a Church room rule: the overlap is worth a look, with one line for what couldn't be confirmed.
    const unruled = new HarnessTools(harnessData({ mode: "live", rules: { ...RULES, rooms: [] } }), new HarnessSession(), { now: () => FRESH });
    const o2 = await unruled.run("sunday.overview", {}, signal, "t");
    const rows = (o2.payload as { findings: { fact: string; kind: string }[] }).findings.filter(f => f.kind === "room use needs review" || f.kind === "a detail couldn't be verified");
    expect(composeAnswer(JSON.stringify({ answer: "facts", facts: rows.map(r => r.fact) }), [o2]).paragraphs).toEqual([
      "Worth a look:", "[Room 1] has bookings that overlap on 2026-11-22 from 10:45 AM to 11:00 AM.", "Some room or follow-up details couldn't be confirmed."]);
  });

  it("adds nothing the answer already said, and nothing a leader already decided", async () => {
    const data = kidsData();
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
    const evidence = [await tools.run("sunday.overview", {}, signal, "t"), await tools.run("rooms.conflicts", {}, signal, "t"), await tools.run("followups.unowned", {}, signal, "t")];
    const ids = evidence.flatMap(e => [...JSON.stringify(e.payload).matchAll(/"fact":"(f\d+)"/gu)].map(m => m[1]!));
    const all = await decisionsLeftOut(tools, JSON.stringify({ answer: "facts", facts: ids.slice(0, 24) }), evidence, signal);
    // Only the background checks: they never reach an answer the AI chose.
    expect(all.paragraphs.slice(1).every(p => p.endsWith(KEPT_HERE))).toBe(true);
    expect(all.paragraphs).toHaveLength(3);
    // A tool's own summary of rooms or follow-ups counts as saying them.
    const summaries = evidence.slice(1).map(e => (e.payload as { fact: string }).fact);
    const counted = await decisionsLeftOut(tools, JSON.stringify({ answer: "facts", facts: summaries }), evidence, signal);
    expect(counted.paragraphs.join(" ")).not.toMatch(/\[Room \d+\] has bookings|has no owner/u);
    // A decided finding is settled: never listed again unless a later check reopened it.
    const greeter = data.brief!.findings.find(f => f.kind === "needs-people")!;
    const decidedData = { ...data, decisions: [decide(greeter, "covered-outside", "A parent is covering", CHECKED)] };
    const decidedTools = new HarnessTools(decidedData, new HarnessSession(), { now: () => FRESH });
    const left = await decisionsLeftOut(decidedTools, '{"answer":"not-covered"}', [], signal);
    const decided = left.paragraphs.map(p => left.fill(restoreLabels(p, decidedTools.session, { names: data.capture!.names, timeZone: data.brief!.time_zone })));
    expect(decided.filter(p => /still needs 1 more person/u.test(p))).toEqual([expect.stringMatching(/^Nursery volunteer at 9:30 AM on November 22 still/u)]);
    expect(decided.join(" ")).not.toContain("Greeter");
  });
});

describe("room overlaps in the Sunday page's tone, the date said once", () => {
  const rooms = (row: Record<string, unknown>): ToolEnvelope[] => [{ tool: "rooms.conflicts", source: "Planning Center Calendar", check_time: "2026-11-20T15:00:00Z", completeness: "complete",
    payload: { fact: "f1", status: "room use needs review", worth_a_look: 0, rooms: [{ fact: "f2", room: "[Room 1]", setup_minutes: 30, church_rule: "not shared", worked_out_in_planning_center: "not worked out", ...row }] } }];
  const sentence = (row: Record<string, unknown>) => composeAnswer('{"answer":"facts","facts":["f2"]}', rooms(row)).paragraphs[0];
  const on = (a: string, b: string) => ({ starts_at: a, ends_at: b });
  it("says a one-day overlap's date once, and the bookings' too when they fall on it", () => {
    const shown = showTimes(sentence({ label: "Room use needs review", overlap: on("2026-11-29T10:15-05:00", "2026-11-29T11:00-05:00"),
      bookings: [{ time: on("2026-11-29T09:00-05:00", "2026-11-29T11:00-05:00"), approval: "approved" }, { time: on("2026-11-29T10:45-05:00", "2026-11-29T11:15-05:00"), approval: "approved" }] })!, "America/New_York");
    expect(shown).toBe("Room use needs review: [Room 1] has bookings that overlap on November 29 from 10:15 AM to 11:00 AM; the bookings are from 9:00 AM to 11:00 AM (approved) " +
      "and from 10:45 AM to 11:15 AM (approved), with 30 minutes of setup time. Your Church rules say this room isn't shared. Planning Center doesn't show it as worked out.");
  });
  it("keeps each date when they differ, and Worth a look for an overlap the Church rules can't confirm", () => {
    const shown = showTimes(sentence({ label: "Worth a look", church_rule: "no rule set", overlap: on("2026-11-29T23:30-05:00", "2026-11-30T00:30-05:00"),
      bookings: [{ time: on("2026-11-29T23:00-05:00", "2026-11-30T01:00-05:00"), approval: "approved" }, { time: on("2026-11-29T21:00-05:00", "2026-11-29T23:45-05:00"), approval: "pending" }] })!, "America/New_York");
    expect(shown).toBe("Worth a look: [Room 1] has bookings that overlap from 11:30 PM on November 29 to 12:30 AM on November 30; the bookings are from 11:00 PM on November 29 to 1:00 AM on November 30 (approved) " +
      "and on November 29 from 9:00 PM to 11:45 PM (pending), with 30 minutes of setup time. No room rule is set for it. Planning Center doesn't show it as worked out.");
  });
});

describe("review Q: never an implied all clear, never blank, decided and set-aside items said, labels kept apart", () => {
  it("says no one is without a current background check only when the check supports it exactly (H1)", async () => {
    const ask = async (data: HarnessData) => (await local("Any background check problems?", data))!;
    // The one case that may say it: who is scheduled read, someone scheduled, every check read, complete and current.
    expect((await ask(harnessData({ mode: "live", rules: KIDS_RULES, capture: allCleared() }))).restored).toEqual([BACKGROUND_ON_FILE]);
    // Who is scheduled didn't load.
    const unloaded = allCleared();
    unloaded.reads = unloaded.reads.map(r => r.collection === "team_members" ? { ...r, outcome: "denied", body: null } as unknown as typeof r : r);
    const a = await ask(harnessData({ mode: "live", rules: KIDS_RULES, capture: unloaded }));
    expect(a.restored).toEqual([BACKGROUND_UNCONFIRMED]);
    expect(a.gaps).toContain(MEMBERS_UNREAD);
    // A finding set aside with "This isn't right": counted, never read as "no one".
    const both = await ask(setAsideIn(kidsData(), f => f.kind === "background-check"));
    expect(both.restored).toEqual([setAside(2, "background check")]);
    expect(setAside(2, "background check")).toBe("2 background checks are set aside by your Church rules, so they aren't listed here; they're on the Services page.");
    const one = await ask(setAsideIn(kidsData(), f => f.kind === "background-check" && f.position?.team_id === TEAMS.nursery));
    expect(one.restored).toEqual([expect.stringMatching(/^Needs a decision: Cameron Larkspur's background check/u),
      "One background check is set aside by your Church rules, so it isn't listed here; it's on the Services page."]);
    // An out-of-date check, and a saved recording, aren't current.
    // With more than one service counted, of every one of them (Codex review 4, M6).
    const cleared = harnessData({ mode: "live", rules: KIDS_RULES, capture: allCleared() });
    const without = (outcome: string, ...collections: string[]) => { const c = allCleared(); c.reads = c.reads.map(r => collections.includes(r.collection) ? { ...r, outcome, body: undefined } as unknown as typeof r : r); return c; };
    const nobody = allCleared(); nobody.reads = nobody.reads.map(r => r.collection === "team_members" ? { ...r, body: { data: [] } } : r);
    const empty = harnessData({ mode: "live", rules: KIDS_RULES, capture: nobody });
    const each = async (data: HarnessData, ...captures: SundayCapture[]) => (await ask({ ...data, captures: captures.map(c => of(c)) })).restored;
    expect(await each(cleared, allCleared(), allCleared())).toEqual([BACKGROUND_ON_FILE]);
    // A service with nobody on a kids team that day has no checks to read.
    expect(await each(cleared, allCleared(), nobody)).toEqual([BACKGROUND_ON_FILE]);
    expect(await each(cleared, allCleared(), without("timeout", "team_members"))).toEqual([BACKGROUND_UNCONFIRMED]);
    expect(await each(cleared, allCleared(), without("not-requested", "people_background_checks"))).toEqual([BACKGROUND_UNCONFIRMED]);
    // Nobody at the first service is not nobody anywhere.
    expect(await each(empty, nobody, without("not-requested", "people_background_checks"))).toEqual([BACKGROUND_UNCONFIRMED]);
    expect((await ask({ ...cleared, captures: [of(allCleared())], unread: true })).restored).toEqual([BACKGROUND_UNCONFIRMED]);
    expect((await ask({ ...empty, captures: [of(nobody)], unread: true })).restored).toEqual([BACKGROUND_UNCONFIRMED]);
    const stale = await ask(harnessData({ mode: "live", rules: KIDS_RULES, capture: allCleared(), now: "2026-11-20T17:00:00Z" }));
    expect(stale.restored).toEqual([BACKGROUND_UNCONFIRMED]);
    expect(stale.evidence.map(e => [e.tool, e.completeness])).toEqual([["sunday.not_checked", "stale"]]);
    expect((await ask(harnessData({ mode: "recording", rules: KIDS_RULES, capture: allCleared() }))).restored).toEqual([BACKGROUND_UNCONFIRMED]);
    // Nobody confirmed or pending on a kids team: said as that, never as "everyone has one".
    expect((await ask(harnessData({ mode: "live", rules: { ...RULES, kidsTeams: [{ team_id: "7599999", min_confirmed: 2 }] }, capture: allCleared() }))).restored)
      .toEqual([NOBODY_SCHEDULED]);
    // A readiness answer about a team whose findings are all set aside says so, never "nothing found".
    const quiet = (await local("Is the nursery ready?", setAsideIn(kidsData(), f => f.position?.team_id === TEAMS.nursery)))!;
    expect(quiet.restored).toEqual([setAside(3)]);
    expect(quiet.restored.join(" ")).not.toMatch(/found nothing/u);
  });

  it("answers here only what is about a kids team or background checks; a whole-Sunday question goes to Ask (M2)", () => {
    const named = (name: string) => kidsData({ ...RULES, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2, name }] });
    expect(kidsQuestion("Is everything ready for next Sunday?", named("Next Gen"))).toBeNull();
    expect(kidsQuestion("Is Next Gen ready?", named("Next Gen"))).toMatchObject({ teams: [TEAMS.nursery], named: true });
    expect(kidsQuestion("What still needs a decision at the first service?", named("First Steps"))).toBeNull();
    expect(kidsQuestion("Is First Steps covered?", named("First Steps"))).toMatchObject({ named: true });
    for (const typed of ["Is everything ready for Sunday, including the kids?", "What still needs a decision this Sunday?", "Are we ready, kids included?",
      "Is everything ready for the nursery and Greeter?"]) expect(kidsQuestion(typed, kidsData()), typed).toBeNull();
    // A decision question about a kids team by name stays local; one that names background checks gets the whole Sunday.
    expect(kidsQuestion("What still needs a decision for the nursery?", kidsData())).toMatchObject({ teams: [TEAMS.nursery], named: true, whole: false });
    expect(kidsQuestion("What still needs a decision this Sunday? Any background check issues?", kidsData())).toMatchObject({ background: true, whole: true, named: false });
  });

  it("never answers with nothing, and points to Church rules when no kids team is marked (M3)", async () => {
    for (const [typed, data] of [["Who could help with the kids?", kidsData(RULES)], ["Who can sub for children's church?", kidsData(RULES)],
      ["Is anyone available for childcare?", kidsData(RULES)], ["Any background check problems?", kidsData(RULES)], ["Who could help with the kids?", kidsData()],
      ["Is anyone available for childcare?", kidsData()]] as const) {
      const out = (await local(typed, data))!;
      expect(out.paragraphs.length, typed).toBeGreaterThan(0);
    }
    expect((await local("Who could help with the kids?", kidsData(RULES)))!.restored).toEqual([NO_KIDS_TEAM]);
    expect(NO_KIDS_TEAM).toContain("Church rules, under Kids teams");
  });

  it("words a role the leader resolved as resolved, unless a later check reopened it (L1)", async () => {
    const data = kidsData();
    const need = data.brief!.findings.find(f => f.kind === "needs-people" && f.position?.team_id === TEAMS.nursery)!;
    const out = (await local("Is the nursery ready?", { ...data, decisions: [decide(need, "covered-outside", "A parent is covering", CHECKED)] }))!;
    expect(out.restored[0]).toMatch(/^Resolved by you: Nursery volunteer at 9:30 AM on November 22 still needs 1 more person.* You decided: covered outside Planning Center\.$/u);
    expect(out.restored[1]).toMatch(/^Needs a decision: Nursery volunteer at 9:30 AM on November 22 has 1 confirmed person/u);
  });

  it("composes background checks with names looked up here, never minting labels shared with the AI or other AI apps (L2)", async () => {
    const data = kidsData(), session = new HarnessSession();
    const out = await kidsAnswer(new HarnessTools(data, session, { now: () => FRESH }), kidsQuestion("Any background check problems?", data)!, signal);
    expect(session.has("[Person 1]")).toBe(false);
    expect(out.paragraphs.join(" ")).not.toMatch(/\[(?:Person|Role) \d+\]/u);
    expect(out.paragraphs.join(" ")).toMatch(/\[Kept person 1\]/u);
    // The decisions addition mints exactly the labels its own tool reads do, in the same order.
    const a = new HarnessSession(), b = new HarnessSession();
    await decisionsLeftOut(new HarnessTools(data, a, { now: () => FRESH }), '{"answer":"not-covered"}', [], signal);
    const tb = new HarnessTools(data, b, { now: () => FRESH });
    for (const t of ["sunday.overview", "rooms.conflicts", "followups.unowned"]) await tb.run(t, {}, signal, "x");
    for (let n = 1; n <= 20; n++) for (const f of ["Person", "Role"]) expect(a.target(`[${f} ${n}]`), `${f} ${n}`).toEqual(b.target(`[${f} ${n}]`));
  });

  it("knows more ways of asking what needs a decision (L4)", () => {
    for (const q of ["What still needs a decision this Sunday?", "Any problems this Sunday?", "Anything I should know about Sunday?", "Are we good for Sunday?", "Is Sunday covered?",
      "What's open for Sunday?", "Anything I need to deal with this weekend?", "What needs my attention?", "Is everything set for Sunday?", "Any issues?"]) expect(isDecisionQuestion(q), q).toBe(true);
    for (const q of ["Who could cover Greeter?", "When is the youth retreat?", "Draft a note to Riley"]) expect(isDecisionQuestion(q), q).toBe(false);
    // A church that meets on another day asks about its own day (decision 18).
    for (const q of ["Is Wednesday covered?", "Are we ready for Saturday?", "Wednesday ready?", "Is this weekend covered?"]) expect(isDecisionQuestion(q), q).toBe(true);
    // The page's own question, whatever day (owner decision 2026-11-19), and as a pastor asks it.
    for (const q of ["Are your services covered?", "Are my services covered?", "Are all our services ready?", "Is the service covered?"]) expect(isDecisionQuestion(q), q).toBe(true);
  });

  it("lists every open decision here when a decision question names background checks, and says when nothing is open (H2, M2)", async () => {
    const data = kidsData(), tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
    const out = await openDecisions(tools, signal);
    const shown = out.paragraphs.map(p => out.fill(restoreLabels(p, tools.session, { names: data.capture!.names, timeZone: data.brief!.time_zone })));
    expect(shown[0]).toBe(ON_SUNDAY);
    // The heading says each needs a decision, so none says it again (owner's read of 0.3.2); a room keeps the page's own label.
    const kind = (p: string) => p.endsWith(KEPT_HERE) ? "background check" : p.startsWith("Room use needs review: ") ? "room"
      : p.endsWith(" has no owner.") ? "follow-up" : /^[A-Z][\w ]+ at 9:30 AM on November 22 (?:still needs 1 more person|has (?:no|\d+) confirmed (?:person|people))/u.test(p) ? "decision" : p;
    expect(shown.slice(1).map(kind)).toEqual(["decision", "decision", "decision", "decision", "background check", "background check", "room", "follow-up"]);
    // Every role filled and no rooms or follow-ups read: nothing open, said plainly (with its gaps, never as all clear) once every check was read, and else only of what was (Codex review 33, #1).
    const capture = allCleared();
    capture.reads = capture.reads.map(r => r.collection === "needed_positions" ? { ...r, body: { ...r.body!, data: [] } } : r);
    const none = async (rules: SundayRules) => (await openDecisions(new HarnessTools(harnessData({ mode: "live", capture, rules, operationsOff: true }), new HarnessSession(), { now: () => FRESH }), signal)).paragraphs;
    const nursery: SundayRules = { ...RULES, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }] };
    expect(await none(nursery)).toEqual([NOTHING_OPEN, BACKGROUND_ON_FILE]);
    expect(await none({ ...nursery, kidsBackgroundChecks: false })).toEqual([NOTHING_IN_WHAT_WAS_READ, BACKGROUND_OFF]);
    expect(await none(RULES)).toEqual([NOTHING_IN_WHAT_WAS_READ, NO_KIDS_TEAM]);
    // Set aside: background checks are said as that, as when only they are asked about, and all else apart, so nothing is counted twice.
    const notices = async (pick: (f: Finding) => boolean) => (await openDecisions(new HarnessTools(setAsideIn(kidsData(), pick), new HarnessSession(), { now: () => FRESH }), signal)).paragraphs.filter(p => p.includes("set aside"));
    expect(await notices(f => f.kind === "background-check")).toEqual([setAside(2, "background check")]);
    expect(await notices(f => f.position?.team_id === TEAMS.nursery)).toEqual([setAside(1, "background check"), setAside(2)]);
  });
});

// ---- Decision 18 (onboarding spec §5.1): a Wednesday church's answers never call its service Sunday -----------------

/** The fictional church moved to Wednesday, November 25: its rooms, follow-ups, group meeting and background checks too. */
const WEDNESDAY_RULES: SundayRules = { ...KIDS_RULES, sundayLeads: LEAD_RULES.sundayLeads };
function wednesdayData(rules: SundayRules = WEDNESDAY_RULES, capture: SundayCapture = wednesdayWithEverything()): HarnessData {
  const live: SundayCapture = { ...capture, kind: "live" };
  return { capture: live, brief: buildSundayBrief(live, rules, FRESH), operations: sundayOperations(live, rules, { now: FRESH }), decisions: [], rules,
    attention: null, granted: ["services", "operations"], mode: "live", connected: false };
}
/** With the Wednesday Nursery need marked not needed, so a decision is said back. */
function wednesdayDecided(): HarnessData {
  const data = wednesdayData();
  const nursery = data.brief!.findings.find(f => f.kind === "needs-people" && f.position?.team_id === TEAMS.nursery)!;
  return { ...data, decisions: [decide(nursery, "not-needed", "Only two babies registered", CHECKED)] };
}
const shownBy = (tools: HarnessTools, data: HarnessData) => (t: string) =>
  showTimes(restoreLabels(t, tools.session, { names: data.capture!.names, organization: data.capture!.organization, timeZone: data.brief!.time_zone }), data.brief!.time_zone);

describe("a Wednesday church's answers never say Sunday (decision 18)", () => {
  it("every fact every tool gives, with the day words and without them", async () => {
    const data = wednesdayDecided();
    expect(data.brief!.day).toMatchObject({ kind: "weekday", day: "Wednesday", date: "Wednesday, November 25" });
    const evidence = await allEnvelopes(data);
    const ids = [...new Set(evidence.flatMap(e => [...JSON.stringify(e.payload).matchAll(/"fact":"(f\d+)"/gu)].map(m => m[1]!)))];
    expect(ids.length).toBeGreaterThan(30);
    const said = (day: DayWords | null) => ids.flatMap(id => composeAnswer(JSON.stringify({ answer: "facts", facts: [id] }), evidence, day).paragraphs);
    const withDay = said(data.brief!.day!), without = said(null);
    for (const line of [...withDay, ...without]) expect(line).not.toMatch(/Sunday/u);
    // The real day and date, the page by its real name, and the Church rules' own words.
    // The Wednesday page's own counts (7 to decide, 4 worth a look), less the two background checks kept on this Mac; the
    // Nursery need marked not needed is settled, so it isn't counted (live review 2026-11-18).
    const view = applyDecisions(data.brief!, data.decisions);
    expect(sundayShownCount(view, data.operations)).toMatchObject({ decisions: 7, looks: 4 });
    expect(view.items.filter(i => i.state !== "resolved" && i.finding.kind === "background-check").map(i => i.finding.tone)).toEqual(["decision", "decision"]);
    // The page counts 7 and 4: the two kept on this Mac are said not to be counted here, so the counts never read as a contradiction.
    expect(withDay).toContain("For Wednesday, November 25, 5 things need a decision and 4 are worth a look. Some findings are shown only in Ozzie on this Mac, on the Services page, and aren't counted here.");
    expect(withDay.join(" ")).toContain("You decided: not needed this Wednesday.");
    expect(withDay.join(" ")).toMatch(/is scheduled \d+ weeks in a row/u);
    expect(withDay.join(" ")).toContain("They ask for a scheduled Wednesday lead for [Role");
    expect(withDay.join(" ")).toMatch(/1 person serving this Wednesday has a group meeting at the same time\./u);
    expect(withDay.join(" ")).toContain("(oversight of the team, not a serving assignment)");
    // Without them (what composeAnswer's callers pass today): the plan's own date, and neutral words otherwise.
    expect(without).toContain("For Wednesday, November 25, 5 things need a decision and 4 are worth a look. Some findings are shown only in Ozzie on this Mac and aren't counted here.");
    expect(without.join(" ")).toContain("You decided: not needed for this service.");
    expect(without.join(" ")).toContain("They ask for a scheduled lead for [Role");
    expect(without.join(" ")).toMatch(/1 person serving at this service has a group meeting at the same time\./u);
  });

  it("answers written on this Mac: kids teams, background checks, open decisions, what's set aside and nobody scheduled", async () => {
    const lines: string[] = [];
    const run = async (data: HarnessData, work: (tools: HarnessTools) => Promise<{ paragraphs: string[]; fill: (s: string) => string }>) => {
      const tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
      const out = await work(tools);
      const shown = out.paragraphs.map(p => out.fill(shownBy(tools, data)(p)));
      lines.push(...shown);
      return shown;
    };
    const data = wednesdayDecided();
    for (const typed of ["Is the nursery ready?", "Any background check problems?", "Who could cover the nursery?"]) {
      expect((await run(data, t => kidsAnswer(t, kidsQuestion(typed, data)!, signal))).length, typed).toBeGreaterThan(0);
    }
    const checks = await run(data, t => kidsAnswer(t, kidsQuestion("Any background check problems?", data)!, signal));
    expect(checks.join(" ")).toMatch(/background check on file expires before Wednesday\./u);
    expect((await run(data, t => decisionsLeftOut(t, '{"answer":"not-covered"}', [], signal)))[0]).toBe("Also on the Services page, needing a decision:");
    expect((await run(data, t => openDecisions(t, signal)))[0]).toBe("On the Services page, needing a decision:");
    const aside = await run(setAsideIn(data, f => f.kind === "background-check"), t => kidsAnswer(t, kidsQuestion("Any background check problems?", data)!, signal));
    expect(aside).toEqual(["2 background checks are set aside by your Church rules, so they aren't listed here; they're on the Services page."]);
    const nobody = wednesdayData({ ...RULES, kidsTeams: [{ team_id: "7599999", min_confirmed: 2 }] });
    const quiet = await run(nobody, t => kidsAnswer(t, kidsQuestion("Any background check problems?", nobody)!, signal));
    expect(quiet).toEqual(["No one is confirmed or pending on your kids teams this Wednesday, so there were no background checks to look at."]);
    // An untimed background check says the day, never a fixed Sunday.
    const finding = data.brief!.findings.find(f => f.kind === "background-check")!;
    expect(backgroundSentence({ ...finding, position: { ...finding.position!, interval: null } }, "[Kept person 1]", "[Kept role 1]", null, "Needs a decision", data.brief!.day!))
      .toMatch(/Scheduled for \[Kept role 1\] this Wednesday\./u);
    for (const line of lines) expect(line).not.toMatch(/Sunday/u);
  });

  it("the fictional church is a Sunday, and keeps its own words", async () => {
    const data = kidsData();
    expect(data.brief!.day).toMatchObject({ day: "Sunday" });
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
    const overview = await tools.run("sunday.overview", {}, signal, "t");
    const head = composeAnswer(JSON.stringify({ answer: "facts", facts: [(overview.payload as { fact: string }).fact] }), [overview], data.brief!.day!).paragraphs[0];
    expect(head).toMatch(/^For Sunday, November 22, \d+ things need a decision .* on the Services page, and aren't counted here\.$/u);
    expect([ALSO_ON_SUNDAY, ON_SUNDAY, NOBODY_SCHEDULED]).toEqual([alsoOnPage(SUNDAY_WORDS), onPage(SUNDAY_WORDS), nobodyScheduled(SUNDAY_WORDS)]);
    expect(NOBODY_SCHEDULED).toBe("No one is confirmed or pending on your kids teams this Sunday, so there were no background checks to look at.");
    expect(setAside(1, "finding", data.brief!.day!)).toBe("One finding is set aside by your Church rules, so it isn't listed here; it's on the Services page.");
  });

  it("a weekend, or a day not known, gets its own words, never a fixed Sunday", () => {
    const weekend = dayWords({ sort_date: "2026-11-21T17:00:00Z", times: ["2026-11-21T23:00:00Z", "2026-11-22T15:00:00Z"] }, "America/Chicago");
    expect(alsoOnPage(weekend)).toBe("Also on the Services page, needing a decision:");
    expect(nobodyScheduled(weekend)).toBe("No one is confirmed or pending on your kids teams this weekend, so there were no background checks to look at.");
    expect(nobodyScheduled(UNKNOWN_WORDS)).toBe("No one is confirmed or pending on your kids teams for your service, so there were no background checks to look at.");
    expect(setAside(2, "finding", UNKNOWN_WORDS)).toBe("2 findings are set aside by your Church rules, so they aren't listed here; they're on the Services page.");
  });
});

describe("the open roles' own summary never says none of what wasn't told (Codex review 7, sweep)", () => {
  const NONE = "none without a scheduled lead.";
  const said = async (data: HarnessData) => {
    const e = await new HarnessTools(data, new HarnessSession(), { now: () => FRESH }).run("sunday.open_needs", {}, new AbortController().signal, "t");
    expect(envelopeProblems(e)).toEqual([]);
    return composeFacts([...Array.from({ length: 20 }, (_, i) => `f${i + 1}`)], [e]).join(" ");
  };
  const unneeded = (c: SundayCapture): SundayCapture => ({ ...c, reads: c.reads.map(r => r.collection === "needed_positions" ? { ...r, body: { data: [], meta: { count: 0, total_count: 0 } } } : r) });

  it("a role whose need isn't known", async () => {
    // Greeter at each of two service times: how many it needs in all isn't known.
    const capture = nov22Capture(), rows = (c: string) => capture.reads.find(r => r.collection === c)!.body!;
    const times = rows("plan_times").data as { id: string; attributes: Record<string, unknown> }[];
    const need = (rows("needed_positions").data as { id: string; relationships: { time: { data: { id: string; type: string } } } }[])[0]!;
    times.push({ ...times[0]!, id: "9002", attributes: { ...times[0]!.attributes, starts_at: "2026-11-22T17:00:00Z", ends_at: "2026-11-22T18:00:00Z" } });
    rows("needed_positions").data = [need, { ...structuredClone(need), id: "303", relationships: { ...need.relationships, time: { data: { ...need.relationships.time.data, id: "9002" } } } }] as never;
    const data = harnessData({ mode: "live", capture });
    expect(data.brief!.positions.some(p => p.remaining === null)).toBe(true);
    expect(await said(data)).toBe(CANT_TELL);
  });

  it("a read that didn't complete", async () => {
    const capture = nov22Capture();
    capture.reads = capture.reads.map(r => r.collection === "needed_positions" ? { ...r, outcome: "timeout" } as typeof r : r);
    expect(await said(harnessData({ mode: "live", capture }))).not.toContain(NONE);
  });

  it("a missing lead the Church rules set aside; with everything told and nothing set aside, it is said as before", async () => {
    const capture = unneeded(nov22Capture());
    const whole = harnessData({ mode: "live", capture });
    expect(await said(whole)).toContain(NONE);
    const led = harnessData({ mode: "live", capture, rules: LEAD_RULES }), lead = led.brief!.findings.find(f => f.kind === "lead-missing")!;
    const rules = { ...led.rules, feedback: [{ type: "stop" as const, id: "l", kind: "lead-missing" as const, at: CHECKED, scope: (briefTarget(lead, capture.plan_id, led.brief!.plan.dates)).scope, labels: {} }] };
    const data = harnessData({ mode: "live", capture, rules });
    expect(data.brief!.hidden?.some(h => h.finding.kind === "lead-missing")).toBe(true);
    expect(await said(data)).toBe(CANT_TELL);
  });
});

describe("what identifies an opening is what it is, never its place in a list (Codex review 13)", () => {
  const needRow = (id: string, team: string, name: string) => ({ type: "NeededPosition", id, attributes: { quantity: 1, team_position_name: name },
    relationships: { team: { data: { type: "Team", id: team } }, time: { data: { type: "PlanTime", id: "9001" } } } });
  const withNeeds = (change: (rows: unknown[]) => unknown[]) => {
    const capture = nov22Capture();
    capture.reads = capture.reads.map(r => r.collection !== "needed_positions" ? r
      : { ...r, body: { ...r.body!, data: change(r.body!.data as unknown[]), meta: { count: change(r.body!.data as unknown[]).length, total_count: change(r.body!.data as unknown[]).length } } });
    return capture;
  };
  const say = (facts: string[]) => JSON.stringify({ answer: "facts", facts });

  it("says the row that carries what the leader decided when two tools give one opening (Codex review 13, #M6)", async () => {
    // Two services with their own teams, each with an open Greeter; one is marked covered.
    const capture = withNeeds(list => [...list, needRow("303", TEAMS.lyrics, "Greeter")]);
    for (const team of [TEAMS.greeter, TEAMS.lyrics]) {
      const need = harnessData({ mode: "live", capture }).brief!.findings.find(f => f.kind === "needs-people" && f.position!.team_id === team)!;
      const data = twoServices(harnessData({ mode: "live", capture, decisions: [decide(need, "covered-outside", "A parent is covering", CHECKED)] }));
      const tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
      const overview = await tools.run("sunday.overview", {}, signal, "t");
      const role = tools.session.role("Greeter");
      const could = await tools.run("sunday.who_could_help", { role }, signal, "t");
      const resolved = (overview.payload as { findings: { fact: string; decision?: string }[] }).findings.filter(r => r.decision);
      expect(resolved).toHaveLength(1);
      const times = (could.payload as { times: { fact: string }[] }).times;
      expect(times).toHaveLength(2);
      const said = composeAnswer(say([...resolved.map(r => r.fact), ...times.map(r => r.fact)]), [overview, could], null, tools).paragraphs;
      expect(said.join("\n"), team).toContain("You decided: covered outside Planning Center.");
      // (Still once each: the other opening, and the decided one in the words that say so.)
      expect(said.join("\n").match(/still needs 1 more person/gu), said.join("\n")).toHaveLength(2);
    }
  });

  it("adds an opening that took the place of the one already said, by a check that landed mid-question (Codex review 13, #M7)", async () => {
    const before = harnessData({ mode: "live", capture: withNeeds(() => [needRow("301", TEAMS.greeter, "Greeter")]) });
    const after = harnessData({ mode: "live", capture: withNeeds(() => [needRow("304", TEAMS.greeter, "Usher")]) });
    const need = (d: HarnessData) => d.brief!.findings.find(f => f.kind === "needs-people")!;
    expect(need(after).id).toBe(need(before).id);
    const tools = new HarnessTools(before, new HarnessSession(), { now: () => FRESH });
    const overview = await tools.run("sunday.overview", {}, signal, "t");
    const open = await tools.run("sunday.open_needs", {}, signal, "t");
    const rows = [...(overview.payload as { findings: { fact: string; kind: string }[] }).findings, ...(open.payload as { needs: { fact: string; kind: string }[] }).needs];
    tools.update(after);
    const left = await decisionsLeftOut(tools, say(rows.filter(r => r.kind === "needs people").map(r => r.fact)), [overview, open], signal);
    const role = tools.session.role("Usher");
    expect(left.paragraphs.join("\n")).toContain(`${role} at`);
  });

  it("judges each team's list by its own service's reads, so one failed read takes no other service's count (Codex review 13, #M8)", async () => {
    const capture = withNeeds(list => [...list, needRow("303", TEAMS.lyrics, "Greeter")]);
    const base = twoServices(harnessData({ mode: "live", capture }));
    const [first, second] = base.services!.map(x => x.name) as [string, string];
    // Nobody else on either team, and the first service's scheduled people weren't read.
    const nobody = { suggestions: [], conflicts: [], unverified: [], left_out: [] };
    const data: HarnessData = { ...base, brief: { ...base.brief!, findings: base.brief!.findings.map(f => f.people ? { ...f, people: nobody } : f), sources: { reads: 18, failed: [{ collection: "team_members", outcome: "timeout" }] } },
      services: [{ name: first, read: true, first: true, reads: 9, failed: 1, failed_parts: ["team_members"] }, { name: second, read: true, reads: 9, failed: 0, failed_parts: [] }] };
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
    const could = await tools.run("sunday.who_could_help", { role: tools.session.role("Greeter") }, signal, "t");
    const payload = could.payload as { fact: string; times: { role: string; status?: string }[] };
    const teamOf = (label: string) => (tools.session.target(label) as { team?: string }).team;
    expect(payload.times.map(t => [teamOf(t.role), t.status ?? null]).sort()).toEqual([[TEAMS.greeter, "not fully checked"], [TEAMS.lyrics, null]].sort());
    const said = composeAnswer(say([payload.fact]), [could], null, tools).paragraphs.join(" ");
    expect(said.match(/the check listed 0 people/gu), said).toHaveLength(1);
    expect(said).not.toContain(CANT_TELL);
  });
});

// Kids safety rules over fixed, fictional data: "N confirmed people at each service time" (Services
// assignments already read) and "a current background check before serving with kids" (the People
// background-check read). Every name and id here is invented.
import { describe, expect, it } from "vitest";
import { buildSundayBrief, type Finding } from "../src/sunday-brief.js";
import { backgroundCheckTeamIds, BACKGROUND_CHECKS, kidsTeams, withKidsBackgroundChecks, withKidsTeam } from "../src/kids-rules.js";
import type { SundayCapture, SundayRead, SundayRules } from "../src/sunday-capture.js";
import { CHECKED, nov22Capture, PEOPLE, TEAMS, withFictionalBackgroundChecks } from "../src/fictional-sunday.js";
import { buildSpokenBriefing } from "../src/spoken-briefing.js";
import { wednesdayCapture } from "./fixtures/service-days/wednesday.js";
import { envelopeProblems } from "../src/harness/fixed.js";
import { HarnessSession } from "../src/harness/session.js";
import { HarnessTools, type HarnessData } from "../src/harness/tools.js";
import { backgroundSentence, kidsAnswer, kidsQuestion } from "../src/harness/compose.js";
import { restoreLabels } from "../src/harness/session.js";
import { allEnvelopes, harnessData } from "./harness/fixtures.js";
import { ASK_SYSTEM, AskSession, buildAskContext, prepareAsk } from "../src/ask.js";
import { verifyAnswer } from "../src/harness/verify.js";
import { instructionsFor } from "../src/harness/instructions.js";
import { bundledSkills } from "../src/harness/bundled-skills.js";
import { sharedCheckText, sharedEnvelopes } from "../mcp/snapshot.js";
import { briefTarget, canCorrect, correctionEntry, feedbackOf, kindWords, stopEntry, stopScopes } from "../src/finding-feedback.js";

const NOW = "2026-11-20T15:05:00Z";
const base: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 0 };
const nursery = (min = 2, more: Partial<SundayRules> = {}): SundayRules => ({ ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: min }], ...more });
const SECOND = { starts_at: "2026-11-22T16:30:00Z", ends_at: "2026-11-22T17:30:00Z" };

type Row = { id: string; type: string; attributes: Record<string, unknown>; relationships: Record<string, unknown> };
const rel = (type: string, id: string) => ({ data: { type, id } });
const rowsOf = (capture: SundayCapture, collection: string) => capture.reads.find(r => r.collection === collection)!.body!.data as Row[];
function addMember(capture: SundayCapture, id: string, person: string, status: string, times: string[], sent: string | null = "2026-11-01T12:00:00Z", team = TEAMS.nursery) {
  rowsOf(capture, "team_members").push({
    type: "PlanPerson", id,
    attributes: { status, team_position_name: "Nursery", notification_sent_at: sent, notification_prepared_at: null, prepare_notification: false },
    relationships: { person: rel("Person", person), team: rel("Team", team), times: { data: times.map(t => ({ type: "PlanTime", id: t })) } },
  });
  capture.names[person] = `Fictional Person ${person}`;
}
function addSecondService(capture: SundayCapture) {
  rowsOf(capture, "plan_times").push({ type: "PlanTime", id: "9002", attributes: { ...SECOND, time_type: "service" }, relationships: {} });
}
const check = (id: string, attributes: Record<string, unknown>, person: string) =>
  ({ type: "BackgroundCheck", id, attributes: { status: "complete_clear", current: true, ...attributes }, relationships: { person: rel("Person", person) } });
function checks(person: string, rows: unknown[], extra: Partial<SundayRead> = {}): SundayRead {
  return { collection: BACKGROUND_CHECKS, people_person_id: person, offset: 0, checked_at: "2026-11-20T15:00:05Z", outcome: "ok",
    body: { data: rows, meta: { count: rows.length, total_count: rows.length } }, ...extra };
}
/** A background-check read that didn't answer: no body, as the native check records it. */
const unanswered = (person: string, outcome: string): SundayRead =>
  ({ collection: BACKGROUND_CHECKS, people_person_id: person, offset: 0, checked_at: "2026-11-20T15:00:05Z", outcome });
const withChecks =(capture: SundayCapture, ...reads: SundayRead[]) => { capture.reads.push(...reads); return capture; };
const kinds = (findings: Finding[], kind: Finding["kind"]) => findings.filter(f => f.kind === kind);
const brief = (capture: SundayCapture, rules: SundayRules) => buildSundayBrief(capture, rules, NOW);
/** A cleared current check far past Sunday, for someone else on the team, so "no rows anywhere" doesn't apply. */
const OTHER = "560";
const otherOnFile = (capture: SundayCapture) => {
  addMember(capture, "460", OTHER, "C", ["9001"]);
  return checks(OTHER, [check("960", { expires_on: "2027-06-01" }, OTHER)]);
};

describe("Church rules: kids teams", () => {
  it("assumes no team: without a kids team there is no kids finding and nothing to read", () => {
    const b = brief(nov22Capture(), base);
    expect(b.findings.some(f => f.kind === "too-few-confirmed" || f.kind === "background-check")).toBe(false);
    expect(backgroundCheckTeamIds(base)).toEqual([]);
    expect(b.not_checked.join(" ")).not.toMatch(/kids|background/i);
  });

  it("keeps only valid kids team settings: numeric team ids, whole counts 1 to 10, one entry per team", () => {
    const rules = { ...base, kidsTeams: [
      { team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.nursery, min_confirmed: 3 }, { team_id: "abc", min_confirmed: 2 },
      { team_id: TEAMS.lyrics, min_confirmed: 0 }, { team_id: TEAMS.greeter, min_confirmed: 2.5 }, { team_id: "77", min_confirmed: 11 },
    ] } as SundayRules;
    expect(kidsTeams(rules)).toEqual([{ team_id: TEAMS.nursery, min_confirmed: 2 }]);
  });

  it("marks and unmarks a kids team, keeping counts whole and within 1 to 10", () => {
    let rules = withKidsTeam(base, TEAMS.nursery, 2);
    expect(kidsTeams(rules)).toEqual([{ team_id: TEAMS.nursery, min_confirmed: 2 }]);
    rules = withKidsTeam(rules, TEAMS.nursery, 14);
    expect(kidsTeams(rules)).toEqual([{ team_id: TEAMS.nursery, min_confirmed: 10 }]);
    rules = withKidsTeam(withKidsTeam(rules, TEAMS.lyrics, 0), TEAMS.nursery, Number.NaN);
    expect(kidsTeams(rules)).toEqual([{ team_id: TEAMS.lyrics, min_confirmed: 1 }, { team_id: TEAMS.nursery, min_confirmed: 2 }]);
    rules = withKidsTeam(rules, TEAMS.lyrics, null);
    expect(kidsTeams(rules)).toEqual([{ team_id: TEAMS.nursery, min_confirmed: 2 }]);
    expect(kidsTeams(withKidsTeam(rules, "not-a-team", 2))).toEqual(kidsTeams(rules));
    expect(withKidsBackgroundChecks(rules, false).kidsBackgroundChecks).toBe(false);
  });

  it("reads background checks only for kids teams, and only while that rule is on", () => {
    expect(backgroundCheckTeamIds(nursery())).toEqual([TEAMS.nursery]);
    expect(backgroundCheckTeamIds(nursery(2, { kidsBackgroundChecks: false }))).toEqual([]);
  });
});

describe("N confirmed people at each service time", () => {
  it("one confirmed in Nursery when the church asks for two is a fact, with nobody else asked", () => {
    const [f, ...rest] = kinds(brief(nov22Capture(), nursery()).findings, "too-few-confirmed");
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ tone: "decision", needed: 2, confirmed: [PEOPLE.nurseryConfirmed], asked: [], not_sent: [],
      position: { team_id: TEAMS.nursery, name: "Nursery", interval: { starts_at: "2026-11-22T14:30:00Z" } } });
    expect(f!.key).toBe(JSON.stringify(["too-few-confirmed", TEAMS.nursery, "2026-11-22T14:30:00Z"]));
    expect(f!.why.join(" ")).toContain("at least 2 confirmed people");
    expect(f!.why.join(" ")).toContain("doesn't check ages");
  });

  it("pending is never counted as confirmed, and an unsent request is never called asked", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "U", ["9001"]);
    addMember(capture, "452", "552", "U", ["9001"], null);
    addMember(capture, "453", "553", "D", ["9001"]);
    const [f] = kinds(brief(capture, nursery()).findings, "too-few-confirmed");
    expect(f).toMatchObject({ tone: "decision", confirmed: [PEOPLE.nurseryConfirmed], asked: ["551"], not_sent: ["552"] });
    expect(f!.why.join(" ")).toContain("1 asked with no answer yet, 1 not sent yet");
  });

  it("enough confirmed people is no finding; the church can ask for more than two", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "C", ["9001"]);
    expect(kinds(brief(capture, nursery()).findings, "too-few-confirmed")).toEqual([]);
    expect(kinds(brief(capture, nursery(3)).findings, "too-few-confirmed")[0]).toMatchObject({ needed: 3, confirmed: [PEOPLE.nurseryConfirmed, "551"].sort() });
  });

  it("checks each service time the team serves on its own", () => {
    const capture = nov22Capture();
    addSecondService(capture);
    addMember(capture, "451", "551", "C", ["9001", "9002"]);
    addMember(capture, "454", "554", "C", ["9002"]);
    addMember(capture, "455", "555", "C", ["9002"]);
    // 9:30 has two confirmed (502, 551); the second service has three (551, 554, 555).
    expect(kinds(brief(capture, nursery()).findings, "too-few-confirmed")).toEqual([]);
    const f = kinds(brief(capture, nursery(3)).findings, "too-few-confirmed");
    expect(f.map(x => x.position!.interval!.starts_at)).toEqual(["2026-11-22T14:30:00Z"]);
  });

  it("one person confirmed on two rows of the same kids team at the same time is counted once", () => {
    const capture = nov22Capture();
    // The Nursery volunteer already confirmed for 9:30 is on a second Nursery row for the same time.
    addMember(capture, "456", PEOPLE.nurseryConfirmed, "C", ["9001"]);
    const [f, ...rest] = kinds(brief(capture, nursery()).findings, "too-few-confirmed");
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ tone: "decision", needed: 2, confirmed: [PEOPLE.nurseryConfirmed] });
    expect(f!.why.join(" ")).toContain("Planning Center shows 1 confirmed for this service time.");
    // A second, different confirmed person does make two.
    addMember(capture, "457", "557", "C", ["9001"]);
    expect(kinds(brief(capture, nursery()).findings, "too-few-confirmed")).toEqual([]);
  });

  it("no confirmed people at a time the team serves is a fact too", () => {
    const capture = nov22Capture();
    addSecondService(capture);
    addMember(capture, "451", "551", "U", ["9002"]);
    const second = kinds(brief(capture, nursery()).findings, "too-few-confirmed").find(f => f.position!.interval!.starts_at === SECOND.starts_at)!;
    expect(second).toMatchObject({ tone: "decision", confirmed: [], asked: ["551"] });
  });

  it("a confirmed person Planning Center doesn't place at a time makes the count Worth a look, not a fact", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "C", []);
    const [f] = kinds(brief(capture, nursery()).findings, "too-few-confirmed");
    expect(f).toMatchObject({ tone: "look", confirmed: [PEOPLE.nurseryConfirmed] });
    expect(f!.why.join(" ")).toContain("doesn't show which service time 1 confirmed person serves");
  });

  it("when who is scheduled didn't fully load, no count is claimed and the gap is named", () => {
    const capture = nov22Capture();
    capture.reads.find(r => r.collection === "team_members")!.outcome = "truncated";
    const b = brief(capture, nursery());
    expect(kinds(b.findings, "too-few-confirmed")).toEqual([]);
    expect(b.not_checked).toContain("Kids team counts weren't checked, because who is scheduled didn't fully load.");
  });

  it("a kids team that isn't on this plan isn't counted, and says so", () => {
    const b = brief(nov22Capture(), { ...base, kidsTeams: [{ team_id: "7599999", min_confirmed: 2 }] });
    expect(kinds(b.findings, "too-few-confirmed")).toEqual([]);
    expect(b.not_checked).toContain("1 kids team isn't on this Sunday's plan, so it wasn't counted.");
  });

  it("changing the number re-checks what was already read, with no new read", () => {
    const capture = nov22Capture();
    expect(kinds(brief(capture, nursery(1)).findings, "too-few-confirmed")).toEqual([]);
    expect(kinds(brief(capture, nursery(2)).findings, "too-few-confirmed")).toHaveLength(1);
  });
});

// Issue 59: a status Planning Center sends that isn't C, U or D (here "X") is an answer Ozzie couldn't read. That person may
// have confirmed: the count is uncertain, never confirmed, and they are never listed as asked or not sent.
describe("an answer Ozzie couldn't read on a kids team (issue 59)", () => {
  const UNREAD = (n: string) => `Planning Center gave an answer Ozzie couldn't read for ${n} on this team, so Ozzie can't count them.`;
  const NO_TIME = /doesn't show which service time/u;
  /** The fictional Nursery row for Blake (502, confirmed at 9:30) with another status. */
  const blakeAs = (capture: SundayCapture, status: string) => { rowsOf(capture, "team_members").find(r => r.id === "402")!.attributes.status = status; return capture; };
  const counts = (capture: SundayCapture, min: number) => kinds(brief(capture, nursery(min)).findings, "too-few-confirmed");

  it("the only person's answer is unreadable: still a finding, now Worth a look, and they are said once", () => {
    // Before issue 59 this was already a finding (0 confirmed is short of 1), but a decision that never mentioned them.
    const [f, ...rest] = counts(blakeAs(nov22Capture(), "X"), 1);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ tone: "look", needed: 1, confirmed: [], asked: [], not_sent: [] });
    expect(f!.why).toContain(UNREAD("1 person"));
    expect(f!.why.filter(l => l.includes("couldn't read"))).toHaveLength(1);
    expect(f!.why.join(" ")).not.toMatch(NO_TIME);
    expect(f!.id).toBe(`kids:${TEAMS.nursery}:9001`);
    expect(f!.key).toBe(JSON.stringify(["too-few-confirmed", TEAMS.nursery, "2026-11-22T14:30:00Z"]));
  });

  it("confirmed plus unreadable reaching the number is Worth a look", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "X", ["9001"]);
    const [f] = counts(capture, 2);
    expect(f).toMatchObject({ tone: "look", confirmed: [PEOPLE.nurseryConfirmed], asked: [], not_sent: [] });
    expect(f!.why).toContain(UNREAD("1 person"));
    expect(f!.why).toContain("Planning Center shows 1 confirmed for this service time.");
  });

  it("confirmed plus unreadable still short is a decision, and the line is still said", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "X", ["9001"]);
    addMember(capture, "452", "552", "", ["9001"]);
    const [f] = counts(capture, 4);
    expect(f).toMatchObject({ tone: "decision", confirmed: [PEOPLE.nurseryConfirmed], asked: [], not_sent: [] });
    expect(f!.why).toContain(UNREAD("2 people"));
    expect(f!.why.join(" ")).not.toMatch(NO_TIME);
    expect(counts(capture, 3)[0]).toMatchObject({ tone: "look" });
  });

  it("min 3 with one confirmed and one unreadable: a decision that says the unreadable answer", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "X", ["9001"]);
    const [f] = counts(capture, 3);
    expect(f).toMatchObject({ tone: "decision", confirmed: [PEOPLE.nurseryConfirmed], asked: [], not_sent: [] });
    expect(f!.why).toContain(UNREAD("1 person"));
  });

  it("confirmed people alone meeting the number: no finding, whatever else couldn't be read", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "X", ["9001"]);
    expect(counts(capture, 1)).toEqual([]);
  });

  it("pending on one row and unreadable on another at the same time: uncertain, never listed as asked or not sent", () => {
    for (const sent of ["2026-11-01T12:00:00Z", null]) {
      const capture = nov22Capture();
      addMember(capture, "451", "551", "U", ["9001"], sent);
      addMember(capture, "452", "551", "X", ["9001"]);
      const [f] = counts(capture, 2);
      expect(f, String(sent)).toMatchObject({ tone: "look", confirmed: [PEOPLE.nurseryConfirmed], asked: [], not_sent: [] });
      expect(f!.why).toContain(UNREAD("1 person"));
      expect(f!.why.join(" ")).not.toMatch(/Pending isn't counted/u);
    }
  });

  it("confirmed on one row and unreadable on another at the same time: confirmed, never said as unreadable", () => {
    const capture = nov22Capture();
    addMember(capture, "451", PEOPLE.nurseryConfirmed, "X", ["9001"]);
    const [f] = counts(capture, 2);
    expect(f).toMatchObject({ tone: "decision", confirmed: [PEOPLE.nurseryConfirmed] });
    expect(f!.why.join(" ")).not.toMatch(/couldn't read/u);
  });

  it("an unreadable answer at another service time isn't counted at this one", () => {
    const capture = nov22Capture();
    addSecondService(capture);
    addMember(capture, "451", "551", "X", ["9002"]);
    const found = counts(capture, 2);
    const nine = found.find(f => f.position!.interval!.starts_at === "2026-11-22T14:30:00Z")!;
    const second = found.find(f => f.position!.interval!.starts_at === SECOND.starts_at)!;
    expect(nine).toMatchObject({ tone: "decision", confirmed: [PEOPLE.nurseryConfirmed] });
    expect(nine.why.join(" ")).not.toMatch(/couldn't read/u);
    expect(second).toMatchObject({ tone: "decision", confirmed: [] });
    expect(second.why).toContain(UNREAD("1 person"));
    // At one, the unreadable answer alone could make it up: Worth a look there only.
    const one = counts(capture, 1);
    expect(one.map(f => [f.position!.interval!.starts_at, f.tone])).toEqual([[SECOND.starts_at, "look"]]);
  });

  it("an unreadable answer Planning Center doesn't place at a time is uncertain at each time, as a confirmed one is", () => {
    const capture = nov22Capture();
    addSecondService(capture);
    addMember(capture, "454", "554", "C", ["9002"]);
    addMember(capture, "451", "551", "X", []);
    const found = counts(capture, 2);
    expect(found.map(f => [f.position!.interval!.starts_at, f.tone])).toEqual([["2026-11-22T14:30:00Z", "look"], [SECOND.starts_at, "look"]]);
    for (const f of found) expect(f.why).toContain(UNREAD("1 person"));
  });

  it("with no service time to count by, the day's unreadable answers make the count uncertain", () => {
    const capture = nov22Capture();
    for (const r of rowsOf(capture, "needed_positions")) if (r.id === "302") r.relationships = { team: rel("Team", TEAMS.nursery) };
    rowsOf(capture, "team_members").find(r => r.id === "402")!.relationships.times = { data: [] };
    addMember(capture, "451", "551", "X", []);
    const [f, ...rest] = counts(capture, 2);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ tone: "look", confirmed: [PEOPLE.nurseryConfirmed], position: { interval: null } });
    expect(f!.id).toBe(`kids:${TEAMS.nursery}:sunday`);
    expect(f!.why).toContain(UNREAD("1 person"));
  });

  it("no-time confirmed people and unreadable answers together: each said once, Worth a look when together they reach it", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "C", []);
    addMember(capture, "452", "552", "X", ["9001"]);
    const [f] = counts(capture, 3);
    expect(f).toMatchObject({ tone: "look", confirmed: [PEOPLE.nurseryConfirmed] });
    expect(f!.why).toContain(UNREAD("1 person"));
    expect(f!.why.join(" ")).toContain("doesn't show which service time 1 confirmed person serves");
    // Someone confirmed with no time and unreadable at this one is counted once, as the no-time line says them.
    addMember(capture, "453", "551", "X", ["9001"]);
    const [again] = counts(capture, 3);
    expect(again!.why).toContain(UNREAD("1 person"));
    expect(again!.why.join(" ")).toContain("doesn't show which service time 1 confirmed person serves");
    expect(counts(capture, 4)[0]).toMatchObject({ tone: "decision" });
  });

  it("the spoken briefing and Ask never say an unreadable answer is a confirmed person with no time", () => {
    const capture = blakeAs(nov22Capture(), "X");
    const b = brief(capture, nursery(1));
    const spoken = buildSpokenBriefing({ attention: null, sunday: b }, { timeZone: "America/New_York" });
    const looks = spoken.sections.find(s => s.id === "looks")!.sentences.join(" ");
    expect(looks).toContain("No confirmed people in Nursery at the 9:30 AM service. Your Church rules ask for at least 1.");
    expect(spoken.text).not.toMatch(NO_TIME);
    const context = buildAskContext(new AskSession(), { brief: b, names: capture.names, organization: capture.organization }, { timeZone: "America/New_York" })!;
    expect(context.facts).toMatch(/\| A \| [^\n]*\| 0 \| 1 \| \? \| \? \| u(\n|$)/u);
    expect(ASK_SYSTEM).toContain("u if some confirmed people aren't placed at a time or an answer couldn't be read");
    // A count Worth a look because confirmed people aren't placed at a time still says so.
    const unplaced = nov22Capture();
    addMember(unplaced, "451", "551", "C", []);
    const said = buildSpokenBriefing({ attention: null, sunday: brief(unplaced, nursery()) }, { timeZone: "America/New_York" });
    expect(said.text).toContain("Planning Center doesn't show which service time some confirmed people serve, so it's worth a look.");
  });
});

// After issue 50: Planning Center's kids count says who couldn't be read as B1 Church's does: the `unreadable` field, the
// card's and the briefing's "1 more gave an answer Ozzie couldn't read", "not known" / "?" to a model, and the feedback facts.
describe("an answer Ozzie couldn't read, said as B1 Church says it (issue 59)", () => {
  /** Nursery at 9:30: Blake (502) confirmed; 551's answer couldn't be read. */
  const oneOfEach = () => { const capture = nov22Capture(); addMember(capture, "451", "551", "X", ["9001"]); return capture; };
  const nurseryCount = (capture: SundayCapture, min: number) => kinds(brief(capture, nursery(min)).findings, "too-few-confirmed")[0]!;
  const dataOf = (capture: SundayCapture, min: number): HarnessData => harnessData({ mode: "live", rules: nursery(min), capture });
  async function overviewRow(data: HarnessData) {
    const env = await new HarnessTools(data, new HarnessSession(), { now: () => NOW }).run("sunday.overview", {}, new AbortController().signal);
    expect(envelopeProblems(env)).toEqual([]);
    return (env.payload as { findings: Record<string, unknown>[] }).findings.find(f => f["kind"] === "fewer confirmed than the church rules ask")!;
  }
  const askLine = (data: HarnessData) => buildAskContext(new AskSession(), { brief: data.brief!, names: data.capture!.names, organization: data.capture!.organization },
    { timeZone: "America/New_York" })!.facts.split("\n").find(l => / \| A \| /u.test(l))!;
  async function localAsk(data: HarnessData) {
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
    const out = await kidsAnswer(tools, kidsQuestion("Are the kids teams covered?", data)!, new AbortController().signal);
    return out.paragraphs.map(t => out.fill(restoreLabels(t, tools.session, { names: data.capture!.names, organization: data.capture!.organization, timeZone: "America/New_York" })))
      .filter(t => t.includes("your Church rules ask for at least"));
  }
  const spoken = (capture: SundayCapture, min: number) => buildSpokenBriefing({ attention: null, sunday: brief(capture, nursery(min)) }, { timeZone: "America/New_York" });

  it("the finding carries who couldn't be read; a count without them has no such field", () => {
    expect(nurseryCount(oneOfEach(), 2)).toMatchObject({ tone: "look", confirmed: [PEOPLE.nurseryConfirmed], asked: [], not_sent: [], unreadable: ["551"] });
    const pending = nov22Capture();
    addMember(pending, "451", "551", "U", ["9001"]);
    addMember(pending, "452", "551", "X", ["9001"]);
    expect(nurseryCount(pending, 2)).toMatchObject({ asked: [], not_sent: [], unreadable: ["551"] });
    expect(Object.hasOwn(nurseryCount(nov22Capture(), 2), "unreadable")).toBe(false);
    // Someone confirmed with no time is said by the no-time line when it is said (Worth a look), never also as unreadable;
    // in a decision it isn't said, so their unreadable answer here is (re-review M1).
    const both = nov22Capture();
    addMember(both, "451", "551", "C", []);
    addMember(both, "452", "551", "X", ["9001"]);
    expect(nurseryCount(both, 2)).toMatchObject({ tone: "look" });
    expect(Object.hasOwn(nurseryCount(both, 2), "unreadable")).toBe(false);
    expect(nurseryCount(both, 3)).toMatchObject({ tone: "decision", unreadable: ["551"] });
    expect(nurseryCount(both, 3).why.join(" ")).not.toMatch(/doesn't show which service time/u);
  });

  it("the briefing says them: Worth a look at rule 2, a decision at rule 3", () => {
    const look = spoken(oneOfEach(), 2), decide = spoken(oneOfEach(), 3);
    expect(look.sections.find(s => s.id === "looks")!.sentences).toContain(
      "Only one confirmed person in Nursery at the 9:30 AM service. Your Church rules ask for at least 2. One more gave an answer Ozzie couldn't read, so it's worth a look.");
    expect(decide.sections.find(s => s.id === "decisions")!.sentences).toContain(
      "Only one confirmed person in Nursery at the 9:30 AM service. Your Church rules ask for at least 3. One more gave an answer Ozzie couldn't read.");
    expect(look.text + decide.text).not.toMatch(/doesn't show which service time/u);
  });

  it("what a model reads: asked and not sent are not known, never 0; rows without them are as before", async () => {
    for (const min of [2, 3]) {
      const data = dataOf(oneOfEach(), min);
      expect(await overviewRow(data)).toMatchObject({ confirmed: 1, needed: min, asked_no_answer: "not known", request_not_sent: "not known" });
      // How many answers couldn't be read, as a count (issue 61).
      expect(await overviewRow(data)).toMatchObject({ answer_unreadable: 1 });
      expect(askLine(data)).toMatch(new RegExp(` \\| 1 \\| ${min} \\| \\? \\| \\?${min === 2 ? " \\| u" : ""}$`, "u"));
    }
    const plain = nov22Capture();
    addMember(plain, "451", "551", "U", ["9001"]);
    const data = dataOf(plain, 2);
    expect(await overviewRow(data)).toMatchObject({ confirmed: 1, needed: 2, asked_no_answer: 1, request_not_sent: 0 });
    expect(await overviewRow(data)).not.toHaveProperty("answer_unreadable");
    expect(askLine(data)).toMatch(/ \| 1 \| 2 \| 1 \| 0$/u);
  });

  it("Ask's kids answer on this Mac says the counts the finding holds, and who couldn't be read", async () => {
    expect((await localAsk(dataOf(oneOfEach(), 2)))[0]).toBe(
      "Worth a look: Nursery at 9:30 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 2. Pending isn't counted, and Ozzie doesn't check ages. 1 more gave an answer Ozzie couldn't read.");
    expect((await localAsk(dataOf(oneOfEach(), 3)))[0]).toBe(
      "Needs a decision: Nursery at 9:30 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 3. Pending isn't counted, and Ozzie doesn't check ages. 1 more gave an answer Ozzie couldn't read.");
  });

  it("uncertain for both reasons: the briefing says \"so it's worth a look\" once, at the end", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "C", []);
    addMember(capture, "452", "552", "X", ["9001"]);
    expect(spoken(capture, 3).sections.find(s => s.id === "looks")!.sentences).toContain(
      "Only one confirmed person in Nursery at the 9:30 AM service. Your Church rules ask for at least 3. One more gave an answer Ozzie couldn't read. " +
      "Planning Center doesn't show which service time some confirmed people serve, so it's worth a look.");
  });

  it("no one confirmed and no one said before it: \"one person\" couldn't be read, in the briefing and Ask", async () => {
    const blake = () => { const c = nov22Capture(); rowsOf(c, "team_members").find(r => r.id === "402")!.attributes.status = "X"; return c; };
    expect(spoken(blake(), 1).sections.find(s => s.id === "looks")!.sentences).toContain(
      "No confirmed people in Nursery at the 9:30 AM service. Your Church rules ask for at least 1. One person gave an answer Ozzie couldn't read, so it's worth a look.");
    expect((await localAsk(dataOf(blake(), 1)))[0]).toBe(
      "Worth a look: Nursery at 9:30 AM on November 22 has no confirmed people, and your Church rules ask for at least 1. Pending isn't counted, and Ozzie doesn't check ages. 1 person gave an answer Ozzie couldn't read.");
    // Someone asked is said first: then "one more".
    const asked = blake();
    addMember(asked, "451", "551", "U", ["9001"]);
    expect(spoken(asked, 2).sections.find(s => s.id === "decisions")!.sentences).toContain(
      "No confirmed people in Nursery at the 9:30 AM service. Your Church rules ask for at least 2. One more is asked but hasn't answered. One more gave an answer Ozzie couldn't read.");
    expect((await localAsk(dataOf(asked, 2)))[0]).toBe(
      "Needs a decision: Nursery at 9:30 AM on November 22 has no confirmed people, and your Church rules ask for at least 2. 1 more is asked with no answer yet. Pending isn't counted, and Ozzie doesn't check ages. 1 more gave an answer Ozzie couldn't read.");
  });

  it("someone confirmed here, or confirmed with no time, is never also asked or not sent (review L1)", async () => {
    // Blake is confirmed at 9:30 on one row and pending (asked) on another for the same time.
    const twice = nov22Capture();
    addMember(twice, "451", PEOPLE.nurseryConfirmed, "U", ["9001"]);
    expect(nurseryCount(twice, 2)).toMatchObject({ tone: "decision", confirmed: [PEOPLE.nurseryConfirmed], asked: [], not_sent: [] });
    expect(nurseryCount(twice, 2).why.join(" ")).not.toMatch(/Pending isn't counted/u);
    expect(spoken(twice, 2).sections.find(s => s.id === "decisions")!.sentences).toContain(
      "Only one confirmed person in Nursery at the 9:30 AM service. Your Church rules ask for at least 2.");
    expect(await overviewRow(dataOf(twice, 2))).toMatchObject({ confirmed: 1, needed: 2, asked_no_answer: 0, request_not_sent: 0 });
    expect(askLine(dataOf(twice, 2))).toMatch(/ \| 1 \| 2 \| 0 \| 0$/u);
    expect((await localAsk(dataOf(twice, 2)))[0]).toBe(
      "Needs a decision: Nursery at 9:30 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 2. Pending isn't counted, and Ozzie doesn't check ages.");
    // Not sent on a row too: still neither.
    const unsent = nov22Capture();
    addMember(unsent, "451", PEOPLE.nurseryConfirmed, "U", ["9001"], null);
    expect(nurseryCount(unsent, 2)).toMatchObject({ confirmed: [PEOPLE.nurseryConfirmed], asked: [], not_sent: [] });
    // 551 is confirmed with no time and not sent at 9:30: counted once, by the no-time line; the tone is as before.
    const untimed = nov22Capture();
    addMember(untimed, "451", "551", "C", []);
    addMember(untimed, "452", "551", "U", ["9001"], null);
    expect(nurseryCount(untimed, 2)).toMatchObject({ tone: "look", confirmed: [PEOPLE.nurseryConfirmed], asked: [], not_sent: [] });
    // In a decision the no-time line isn't said, so their pending row is still said (re-review M1).
    expect(nurseryCount(untimed, 3)).toMatchObject({ tone: "decision", asked: [], not_sent: ["551"] });
    expect(nurseryCount(untimed, 2).why.join(" ")).toContain("doesn't show which service time 1 confirmed person serves");
    // Someone else pending is still listed as before.
    addMember(untimed, "453", "553", "U", ["9001"]);
    expect(nurseryCount(untimed, 3)).toMatchObject({ tone: "decision", asked: ["553"], not_sent: ["551"] });
  });

  it("someone confirmed with no time and asked at this time: said by the no-time line when it is said, else as asked (re-review M1)", async () => {
    // Blake confirmed at 9:30; 551 confirmed with no time, and asked at 9:30.
    const probe = () => { const c = nov22Capture(); addMember(c, "451", "551", "C", []); addMember(c, "452", "551", "U", ["9001"]); return c; };
    // Rule 3: a decision, no no-time line: 551 is the one asked.
    expect(nurseryCount(probe(), 3)).toMatchObject({ tone: "decision", confirmed: [PEOPLE.nurseryConfirmed], asked: ["551"], not_sent: [] });
    expect(nurseryCount(probe(), 3).why.join(" ")).not.toMatch(/doesn't show which service time/u);
    expect(spoken(probe(), 3).sections.find(s => s.id === "decisions")!.sentences).toContain(
      "Only one confirmed person in Nursery at the 9:30 AM service. Your Church rules ask for at least 3. One more is asked but hasn't answered.");
    expect(await overviewRow(dataOf(probe(), 3))).toMatchObject({ tone: "needs a decision", confirmed: 1, needed: 3, asked_no_answer: 1, request_not_sent: 0 });
    // Rule 2: Worth a look, said once by the no-time line, never also as asked.
    expect(nurseryCount(probe(), 2)).toMatchObject({ tone: "look", confirmed: [PEOPLE.nurseryConfirmed], asked: [], not_sent: [] });
    expect(nurseryCount(probe(), 2).why.join(" ")).toContain("doesn't show which service time 1 confirmed person serves");
    expect(spoken(probe(), 2).sections.find(s => s.id === "looks")!.sentences).toContain(
      "Only one confirmed person in Nursery at the 9:30 AM service. Your Church rules ask for at least 2. Planning Center doesn't show which service time some confirmed people serve, so it's worth a look.");
    // What a model reads: 551 is pending here but said only by the no-time line, so how many are asked or not sent here
    // isn't known, never 0 (issue 61). Ozzie on this Mac says the counts the finding holds, as before.
    expect(nurseryCount(probe(), 2).pending_unplaced).toEqual(["551"]);
    expect(await overviewRow(dataOf(probe(), 2))).toMatchObject({ tone: "worth a look", confirmed: 1, needed: 2, asked_no_answer: "not known", request_not_sent: "not known" });
    expect(await overviewRow(dataOf(probe(), 2))).not.toHaveProperty("answer_unreadable");
    expect(askLine(dataOf(probe(), 2))).toMatch(/ \| 1 \| 2 \| \? \| \? \| u$/u);
    expect((await localAsk(dataOf(probe(), 2)))[0]).toBe(
      "Worth a look: Nursery at 9:30 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 2. Pending isn't counted, and Ozzie doesn't check ages.");
    // Not sent at 9:30 instead of asked: the same.
    const unsent = () => { const c = nov22Capture(); addMember(c, "451", "551", "C", []); addMember(c, "452", "551", "U", ["9001"], null); return c; };
    expect(await overviewRow(dataOf(unsent(), 2))).toMatchObject({ asked_no_answer: "not known", request_not_sent: "not known" });
    expect(askLine(dataOf(unsent(), 2))).toMatch(/ \| 1 \| 2 \| \? \| \? \| u$/u);
    // Someone else asked here beside them: the finding's own count is still said on this Mac.
    const another = unsent();
    addMember(another, "453", "553", "U", ["9001"]);
    expect(nurseryCount(another, 2)).toMatchObject({ asked: ["553"], not_sent: [], pending_unplaced: ["551"] });
    expect(await overviewRow(dataOf(another, 2))).toMatchObject({ asked_no_answer: "not known", request_not_sent: "not known" });
    expect((await localAsk(dataOf(another, 2)))[0]).toBe(
      "Worth a look: Nursery at 9:30 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 2. 1 more is asked with no answer yet. Pending isn't counted, and Ozzie doesn't check ages.");
    // A decision (rule 3) says them as asked, with no no-time line: known counts, as before.
    expect(nurseryCount(probe(), 3)).not.toHaveProperty("pending_unplaced");
  });

  it("\"This isn't right\" holds only while the same people couldn't be read", () => {
    const f = nurseryCount(oneOfEach(), 2);
    const capture = oneOfEach();
    const entry = correctionEntry(briefTarget(f, capture.plan_id), "", "2026-11-20T15:10:00Z");
    const set = (c: SundayCapture) => brief(c, nursery(2, { feedback: [entry] }));
    expect(set(capture).hidden?.map(h => h.finding.key)).toEqual([f.key]);
    // Another person's answer couldn't be read: another fact, so the count shows again.
    const other = nov22Capture();
    addMember(other, "452", "552", "X", ["9001"]);
    expect(kinds(set(other).findings, "too-few-confirmed").map(x => x.key)).toEqual([f.key]);
  });
});

describe("Background check before serving with kids", () => {
  it("a current, cleared check that runs past Sunday is no finding", () => {
    const capture = withChecks(nov22Capture(), checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: "2027-01-01" }, PEOPLE.nurseryConfirmed)]));
    const b = brief(capture, nursery(1));
    expect(kinds(b.findings, "background-check")).toEqual([]);
    expect(b.not_checked.join(" ")).not.toMatch(/background/i);
  });

  it("a cleared check the church entered by hand (manual_clear, seen live) counts the same", () => {
    const capture = withChecks(nov22Capture(), checks(PEOPLE.nurseryConfirmed, [check("901", { status: "manual_clear", expires_on: "2027-01-01" }, PEOPLE.nurseryConfirmed)]));
    const b = brief(capture, nursery(1));
    expect(kinds(b.findings, "background-check")).toEqual([]);
    expect(b.not_checked.join(" ")).not.toMatch(/background/i);
  });

  it("a check with no expiry date on file counts as current", () => {
    const capture = withChecks(nov22Capture(), checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: null }, PEOPLE.nurseryConfirmed)]));
    expect(kinds(brief(capture, nursery(1)).findings, "background-check")).toEqual([]);
  });

  it("missing: no current background check on file is a fact with its source and check time", () => {
    const capture = nov22Capture();
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, []));
    const [f, ...rest] = kinds(brief(capture, nursery(1)).findings, "background-check");
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ tone: "decision", person_id: PEOPLE.nurseryConfirmed, check: "none-current",
      source: "Planning Center People", checked_at: "2026-11-20T15:00:05Z", position: { team_id: TEAMS.nursery, name: "Nursery" } });
    expect(f!.key).toBe(JSON.stringify(["background-check", PEOPLE.nurseryConfirmed]));
    expect(f!.why.join(" ")).toContain("no current background check on file");
  });

  it("expired before today counts as no current check", () => {
    const capture = nov22Capture();
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: "2026-11-01" }, PEOPLE.nurseryConfirmed)]));
    expect(kinds(brief(capture, nursery(1)).findings, "background-check")[0]).toMatchObject({ check: "none-current", tone: "decision" });
  });

  it("a check that runs out between now and Sunday is said as expiring before Sunday", () => {
    const capture = nov22Capture();
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: "2026-11-21" }, PEOPLE.nurseryConfirmed)]));
    const [f] = kinds(brief(capture, nursery(1)).findings, "background-check");
    expect(f).toMatchObject({ check: "expires-before-sunday", tone: "decision" });
    expect(f!.why.join(" ")).toContain("expires before this Sunday");
  });

  it("a check that expires on Sunday itself is Worth a look", () => {
    const capture = nov22Capture();
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: "2026-11-22" }, PEOPLE.nurseryConfirmed)]));
    expect(kinds(brief(capture, nursery(1)).findings, "background-check")[0]).toMatchObject({ check: "expires-on-sunday", tone: "look" });
  });

  it("a cleared check Planning Center doesn't mark current is not counted", () => {
    const capture = nov22Capture();
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, [check("901", { current: false, expires_on: "2027-01-01" }, PEOPLE.nurseryConfirmed)]));
    expect(kinds(brief(capture, nursery(1)).findings, "background-check")[0]).toMatchObject({ check: "none-current" });
  });

  it("pending: a person whose check isn't finished has no current check on file (the read only returns cleared checks)", () => {
    // Planning Center is asked for cleared checks only, so an unfinished check never reaches Ozzie: the person reads like one with none.
    const capture = nov22Capture();
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, []));
    const [f] = kinds(brief(capture, nursery(1)).findings, "background-check");
    expect(f).toMatchObject({ check: "none-current" });
    expect(JSON.stringify(f)).not.toMatch(/pending|processing|review|not.clear|canceled/i);
  });

  it("people pending on a kids team are checked too; people who declined are not", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "U", ["9001"]);
    addMember(capture, "453", "553", "D", ["9001"]);
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, []), checks("551", []));
    expect(kinds(brief(capture, nursery(1)).findings, "background-check").map(f => f.person_id).sort()).toEqual([PEOPLE.nurseryConfirmed, "551"].sort());
  });

  it("only people on kids teams: nobody scheduled there means no finding and nothing unchecked", () => {
    const b = brief(nov22Capture(), { ...base, kidsTeams: [{ team_id: TEAMS.lyrics, min_confirmed: 1 }] });
    // Lyrics' only person is pending; no background-check read for them means it wasn't part of this check.
    expect(b.not_checked).toContain("Background checks weren't part of this check. Check Planning Center again to include them.");
    const none = nov22Capture();
    rowsOf(none, "team_members").splice(0);
    const empty = brief(none, nursery(1));
    expect(kinds(empty.findings, "background-check")).toEqual([]);
    expect(empty.not_checked.join(" ")).not.toMatch(/background/i);
  });

  it("when nobody on the kids teams shows any cleared check, each is Worth a look: that can mean the login can't see them", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "C", ["9001"]);
    withChecks(capture, checks(PEOPLE.nurseryConfirmed, []), checks("551", []));
    const found = kinds(brief(capture, nursery(1)).findings, "background-check");
    expect(found.map(f => f.tone)).toEqual(["look", "look"]);
    expect(found[0]!.why.join(" ")).toContain("your Planning Center login can't see them");
  });

  it("a connection without People says plainly what's missing, and finds nothing", () => {
    const capture = withChecks(nov22Capture(), unanswered(PEOPLE.nurseryConfirmed, "not-requested"));
    const b = brief(capture, nursery(1));
    expect(kinds(b.findings, "background-check")).toEqual([]);
    expect(b.not_checked).toContain("Background checks weren't checked: this Planning Center connection doesn't include People. Reconnect with Calendar, People and Groups in Settings to check them.");
  });

  it("a refused or failed read is never read as no check on file", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "C", ["9001"]);
    withChecks(capture, otherOnFile(capture),
      unanswered(PEOPLE.nurseryConfirmed, "denied"), unanswered("551", "provider-failure"));
    const b = brief(capture, nursery(1));
    expect(kinds(b.findings, "background-check")).toEqual([]);
    expect(b.not_checked).toContain("Background checks for 1 person: Planning Center didn't allow it. Your Planning Center login might not be able to see background checks.");
    expect(b.not_checked).toContain("Background checks for 1 person: couldn't be read.");
  });

  it("a partly read list with a current check counts it; without one it is not a finding", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "C", ["9001"]);
    withChecks(capture, otherOnFile(capture),
      checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: "2027-01-01" }, PEOPLE.nurseryConfirmed)], { outcome: "truncated" }),
      checks("551", [], { outcome: "truncated" }));
    const b = brief(capture, nursery(1));
    expect(kinds(b.findings, "background-check")).toEqual([]);
    expect(b.not_checked).toContain("Background checks for 1 person: only partly read.");
  });

  it("someone scheduled after the check (no read for them) is named as not checked, never as missing a check", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "C", ["9001"]);
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: "2027-01-01" }, PEOPLE.nurseryConfirmed)]));
    const b = brief(capture, nursery(1));
    expect(kinds(b.findings, "background-check")).toEqual([]);
    expect(b.not_checked).toContain("Background checks for 1 person weren't part of this check.");
  });

  it("turning the background-check rule off removes those findings without a new read", () => {
    const capture = nov22Capture();
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, []));
    expect(kinds(brief(capture, nursery(1)).findings, "background-check")).toHaveLength(1);
    expect(kinds(brief(capture, nursery(1, { kidsBackgroundChecks: false })).findings, "background-check")).toEqual([]);
  });

  it("background-check reads never count as Services reads or make Sunday's coverage incomplete", () => {
    const capture = withChecks(nov22Capture(), unanswered(PEOPLE.nurseryConfirmed, "denied"));
    const before = brief(nov22Capture(), nursery(1)), after = brief(capture, nursery(1));
    expect(after.sources).toEqual(before.sources);
    expect(after.status).toBe(before.status);
    expect(after.findings.filter(f => f.kind === "worth-a-look")).toEqual(before.findings.filter(f => f.kind === "worth-a-look"));
  });

  it("no finding or line carries a person's name, a check's status words or its dates", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "U", ["9001"]);
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: "2026-11-21" }, PEOPLE.nurseryConfirmed)]), checks("551", []));
    const text = JSON.stringify(brief(capture, nursery(3)));
    for (const name of Object.values(capture.names)) expect(text).not.toContain(name);
    expect(text).not.toContain("complete_clear");
    expect(text).not.toContain("2026-11-21");
    expect(CHECKED).toBe("2026-11-20T15:00:00Z");
  });
});

// Owner decision 2026-12-01 (issue 59): someone on a kids team whose answer Ozzie couldn't read may be serving, so their
// background check is looked at too, and its finding says why they are included.
describe("background checks for someone whose answer Ozzie couldn't read", () => {
  const RULE = "Your Church rules ask for a current background check before anyone serves on a kids team.";
  const MAY_SERVE = "Planning Center gave an answer Ozzie couldn't read for this person on this team, so they may be serving.";
  const NONE_ON_FILE = "Planning Center People shows no current background check on file for this person.";
  const ONE_NOT_PART = "Background checks for 1 person weren't part of this check.";
  const unread = () => { const capture = nov22Capture(); addMember(capture, "451", "551", "X", ["9001"]); return capture; };
  const onFile = (person: string) => checks(person, [check(`9${person}`, { expires_on: "2027-06-01" }, person)]);
  const background = (b: ReturnType<typeof brief>) => ({ findings: kinds(b.findings, "background-check"), lines: b.not_checked.filter(l => l.startsWith("Background")) });

  it("an unreadable answer and no current check: a finding that says why they are included", () => {
    const capture = unread();
    withChecks(capture, otherOnFile(capture), onFile(PEOPLE.nurseryConfirmed), checks("551", []));
    const { findings, lines } = background(brief(capture, nursery(1)));
    expect(lines).toEqual([]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: "background-check:551", key: JSON.stringify(["background-check", "551"]), tone: "decision", person_id: "551", check: "none-current",
      source: "Planning Center People", position: { team_id: TEAMS.nursery, name: "Nursery", interval: { starts_at: "2026-11-22T14:30:00Z" } } });
    expect(findings[0]!.why).toEqual([RULE, MAY_SERVE, NONE_ON_FILE, "Ozzie never shows a background check's details, and it only sees checks your Planning Center login can see."]);
  });

  it("an unreadable answer and a current check on file: no finding", () => {
    const capture = unread();
    withChecks(capture, otherOnFile(capture), onFile(PEOPLE.nurseryConfirmed), onFile("551"));
    expect(background(brief(capture, nursery(1)))).toEqual({ findings: [], lines: [] });
  });

  it("an unreadable answer with no read for them (native reads only confirmed and pending people): named as not part of this check", () => {
    const capture = unread();
    withChecks(capture, otherOnFile(capture), onFile(PEOPLE.nurseryConfirmed));
    expect(background(brief(capture, nursery(1)))).toEqual({ findings: [], lines: [ONE_NOT_PART] });
    // The only person on the kids teams is unreadable, so no background check was read at all: still them, by number.
    const only = nov22Capture();
    rowsOf(only, "team_members").find(r => r.id === "402")!.attributes.status = "X";
    expect(background(brief(only, nursery(1)))).toEqual({ findings: [], lines: [ONE_NOT_PART] });
    // Someone with no background-check read is never a gap a phone names (review of ce3a5226, L2): its general words.
    for (const c of [capture, only]) expect(Object.hasOwn(brief(c, nursery(1)), "standing_gaps")).toBe(false);
  });

  it("confirmed and pending people are handled exactly as before, whoever else couldn't be read", () => {
    for (const capture of [() => withFictionalBackgroundChecks(nov22Capture()), () => { const c = nov22Capture(); withChecks(c, checks(PEOPLE.nurseryConfirmed, [])); return c; }]) {
      const KIDS: SundayRules = { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] };
      const before = background(brief(capture(), KIDS));
      const with551 = capture();
      addMember(with551, "451", "551", "X", ["9001"]);
      withChecks(with551, onFile("551"));
      expect(JSON.stringify(background(brief(with551, KIDS)))).toBe(JSON.stringify(before));
    }
  });

  it("someone also confirmed or pending on a kids row is checked as before, with no new line, from that row", () => {
    const plain = nov22Capture();
    addSecondService(plain);
    withChecks(plain, otherOnFile(plain), checks(PEOPLE.nurseryConfirmed, []));
    const capture = nov22Capture();
    addSecondService(capture);
    // Blake's unreadable row comes first, at the second service; his confirmed row is at 9:30.
    rowsOf(capture, "team_members").unshift({ type: "PlanPerson", id: "450", attributes: { status: "X", team_position_name: "Nursery", notification_sent_at: null },
      relationships: { person: rel("Person", PEOPLE.nurseryConfirmed), team: rel("Team", TEAMS.nursery), times: { data: [{ type: "PlanTime", id: "9002" }] } } });
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, []));
    const [f, ...rest] = kinds(brief(capture, nursery(1)).findings, "background-check");
    expect(rest).toEqual([]);
    expect(f).toEqual(kinds(brief(plain, nursery(1)).findings, "background-check")[0]);
    expect(f!.why).not.toContain(MAY_SERVE);
    expect(f!.position!.interval!.starts_at).toBe("2026-11-22T14:30:00Z");
  });

  it("the briefing says an unreadable-only person may be serving there; confirmed and pending people are said as before (re-review L1)", () => {
    const capture = unread();
    addMember(capture, "453", "553", "C", ["9001"]);
    withChecks(capture, otherOnFile(capture), onFile(PEOPLE.nurseryConfirmed), checks("551", []), checks("553", []));
    // The background checks alone: four items per section are read aloud.
    const b = brief(capture, nursery(1));
    const said = buildSpokenBriefing({ attention: null, sunday: { ...b, findings: kinds(b.findings, "background-check") } }, { timeZone: "America/New_York" }).text;
    // 553 (confirmed) first, as before; then 551, whose answer couldn't be read.
    expect(said).toContain("For Sunday, one person on Nursery has no current background check on file. " +
      "One person on Nursery, who may be serving there, has no current background check on file.");
  });

  it("Ask's background answer says an unreadable-only person may be serving, in place of \"Scheduled for\" (re-review L1)", async () => {
    const capture = unread();
    addMember(capture, "453", "553", "C", ["9001"]);
    withChecks(capture, otherOnFile(capture), onFile(PEOPLE.nurseryConfirmed), checks("551", []), checks("553", []));
    const b = brief(capture, nursery(1));
    const of = (person: string) => kinds(b.findings, "background-check").find(f => f.person_id === person)!;
    expect(backgroundSentence(of("551"), "[Kept person 1]", "[Kept role 1]", "America/New_York", "Needs a decision")).toContain(
      "Needs a decision: [Kept person 1] has no current background check on file. Planning Center gave an answer Ozzie couldn't read for this person on [Kept role 1] at 2026-11-22T09:30-05:00, so they may be serving. " +
      "Your Church rules ask for a current background check before serving with kids.");
    expect(backgroundSentence(of("553"), "[Kept person 2]", "[Kept role 1]", "America/New_York", "Needs a decision")).toContain(
      "Needs a decision: [Kept person 2] has no current background check on file. Scheduled for [Kept role 1] at 2026-11-22T09:30-05:00. Your Church rules ask for a current background check before serving with kids.");
    // End to end, names restored on this Mac.
    const data = harnessData({ mode: "live", rules: nursery(1), capture });
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
    const out = await kidsAnswer(tools, kidsQuestion("Any background check problems?", data)!, new AbortController().signal);
    const said = out.paragraphs.map(t => out.fill(restoreLabels(t, tools.session, { names: capture.names, organization: capture.organization, timeZone: "America/New_York" }))).join("\n");
    // The check time is shown on this Mac's own clock, so it is left out of what is pinned here.
    expect(said.split("\n").map(l => l.replace(/checked [^.]+ on November \d+\./u, "checked {time}."))).toEqual([
      "Needs a decision: Fictional Person 553 has no current background check on file. Scheduled for Nursery at 9:30 AM on November 22. " +
        "Your Church rules ask for a current background check before serving with kids. From Planning Center People, checked {time}. Kept on this Mac; never sent to an AI.",
      "Needs a decision: Fictional Person 551 has no current background check on file. Planning Center gave an answer Ozzie couldn't read for this person on Nursery at 9:30 AM on November 22, " +
        "so they may be serving. Your Church rules ask for a current background check before serving with kids. From Planning Center People, checked {time}. Kept on this Mac; never sent to an AI.",
    ]);
  });

  it("Ask's background answer never says no one is scheduled when someone's answer couldn't be read", async () => {
    const only = nov22Capture();
    rowsOf(only, "team_members").find(r => r.id === "402")!.attributes.status = "X";
    const data = harnessData({ mode: "live", rules: nursery(1), capture: only });
    const out = await kidsAnswer(new HarnessTools(data, new HarnessSession(), { now: () => NOW }), kidsQuestion("Any background check problems?", data)!, new AbortController().signal);
    expect(out.paragraphs).toContain("This check couldn't confirm background checks for everyone scheduled on your kids teams.");
    expect(out.paragraphs.join(" ")).not.toMatch(/No one is confirmed or pending/u);
    expect(out.gaps).toContain(ONE_NOT_PART);
  });
});

describe("kids findings flow into the briefing; background checks never leave this Mac", () => {
  const KIDS: SundayRules = { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] };
  const capture = withFictionalBackgroundChecks(nov22Capture());
  const b = brief(capture, KIDS);
  const BACKGROUND = /background|BackgroundCheck|complete_clear|expires/i;

  it("the spoken briefing reads them as decisions, and never names a person for a background check (L3)", () => {
    const spoken = buildSpokenBriefing({ attention: null, sunday: b }, { timeZone: "America/New_York" });
    const decisions = spoken.sections.find(s => s.id === "decisions")!.sentences.join(" ");
    expect(decisions).toContain("Only one confirmed person in Nursery at the 9:30 AM service. Your Church rules ask for at least 2.");
    expect(decisions).toContain("No confirmed people in Lyrics at the 9:30 AM service.");
    expect(spoken.text).not.toMatch(/adults?\b/i);
    // Four items per section are read aloud; the rest are pointed to on screen. The background checks alone, names on:
    const checksOnly = { ...b, findings: b.findings.filter(f => f.kind === "background-check") };
    const named = buildSpokenBriefing({ attention: null, sunday: checksOnly }, { timeZone: "America/New_York", includeNames: true, names: capture.names });
    // After "For Sunday, " the fixed opening is in lower case (it read "For Sunday, One person…"; polish 3).
    expect(named.text).toContain("For Sunday, one person on Nursery has no current background check on file.");
    expect(named.text).toContain("One person on Lyrics has a background check on file that expires before Sunday.");
    for (const name of Object.values(capture.names)) expect(spoken.text + named.text).not.toContain(name);
  });

  it("the agent sees kids-team counts as placeholders, and the overview says some findings stay in Ozzie", async () => {
    const data = harnessData({ mode: "live", rules: KIDS, capture });
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => "2026-11-20T15:05:00Z" });
    const env = await tools.run("sunday.overview", {}, new AbortController().signal);
    const payload = env.payload as { findings: Record<string, unknown>[]; needs_a_decision: number; kept_on_this_mac?: string };
    expect(payload.findings.filter(r => r["kind"] === "fewer confirmed than the church rules ask")[0]).toMatchObject({
      tone: "needs a decision", confirmed: 1, needed: 2, asked_no_answer: 0, request_not_sent: 0, ages: "confirmed people counted; ages not checked" });
    expect(payload.kept_on_this_mac).toBe("some findings are shown only in Ozzie on this Mac");
    // The count leaves background checks out too: it is the open roles plus the two kids-team counts, and the follow-up with
    // no owner (rooms, follow-ups and group meetings count as on the Sunday page; live review 2026-11-18).
    expect(payload.findings.filter(r => r["tone"] === "needs a decision" && ["room use needs review", "needs an owner"].includes(r["kind"] as string)).map(r => r["kind"]))
      .toEqual(["needs an owner"]);
    expect(payload.needs_a_decision).toBe(b.findings.filter(f => f.tone === "decision" && f.kind !== "background-check").length + 1);
    const wire = JSON.stringify(env);
    for (const name of Object.values(capture.names)) expect(wire).not.toContain(name);
    expect(wire).not.toMatch(/Nursery|Lyrics|2026-11-21/);
    expect(wire).not.toMatch(BACKGROUND);
    expect(envelopeProblems(env)).toEqual([]);
    // "Nothing needs a decision" can't be answered while some findings stay on this Mac.
    const quiet = { ...env, payload: { ...(env.payload as Record<string, unknown>), needs_a_decision: 0 } } as typeof env;
    expect(verifyAnswer('{"answer":"nothing-needs-a-decision"}', [quiet]).ok).toBe(false);
  });

  it("M2/M3: no background-check fact is in any agent tool result, procedure, Ask request or shared-check file", async () => {
    for (const data of [harnessData({ mode: "live", rules: KIDS, capture }), harnessData({ mode: "live", rules: KIDS, capture,
      outcomes: { people_background_checks: "denied" } })]) {
      for (const envelope of await allEnvelopes(data)) expect(JSON.stringify(envelope), envelope.tool).not.toMatch(BACKGROUND);
      const shared = await sharedEnvelopes(new HarnessTools(data, new HarnessSession(), { now: () => "2026-11-20T15:05:00Z" }));
      expect(shared.length).toBeGreaterThan(5);
      expect(sharedCheckText(shared, [], "2026-11-20T15:06:00Z", "B4K7Q2X9M3T8")).not.toMatch(BACKGROUND);
    }
    const skills = await bundledSkills();
    const build = instructionsFor(skills);
    for (const skill of skills.values()) expect(build({ id: "t", kind: "skill", skill_id: skill.id, workspace_id: "w", created_at: "2026-11-20T15:05:00Z" })).not.toMatch(BACKGROUND);
    const session = new AskSession();
    const context = buildAskContext(session, { brief: b, names: capture.names, organization: capture.organization }, { timeZone: "America/New_York" })!;
    // A question about clearance is never sent at all (answered on this Mac instead); an ordinary one carries no such fact.
    expect(prepareAsk(session, context, "Is everyone on Nursery cleared to serve?").ok).toBe(false);
    const asked = prepareAsk(session, context, "Who is on Nursery this Sunday?");
    expect(asked.ok).toBe(true);
    if (asked.ok) expect(JSON.stringify(asked.asked.request)).not.toMatch(BACKGROUND);
    expect(ASK_SYSTEM).not.toMatch(BACKGROUND);
    expect(context.facts).toMatch(/\| A \| /);
    expect(context.facts).not.toMatch(/\| B \| /);
  });
});

describe("Church rules feedback on kids findings (finding-feedback.ts)", () => {
  const KIDS: SundayRules = { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] };
  const AT = "2026-11-20T15:10:00Z";
  const kidsKinds = (fs: Finding[]) => fs.filter(f => f.kind === "too-few-confirmed" || f.kind === "background-check");

  it("never offers \"Stop flagging this\" for a kids finding, for a team or one person; a stored stop entry is dropped", () => {
    const capture = withFictionalBackgroundChecks(nov22Capture());
    const found = kidsKinds(brief(capture, KIDS).findings);
    expect(found.map(f => f.kind).sort()).toEqual(["background-check", "background-check", "too-few-confirmed", "too-few-confirmed"]);
    for (const f of found) {
      const t = briefTarget(f, capture.plan_id);
      expect(stopScopes(t), f.key).toEqual([]);
      expect(() => stopEntry(t, t.scope, AT), f.key).toThrow();
      expect(canCorrect(t), f.key).toBe(true);
    }
    const stops = [
      { type: "stop", id: "s1", kind: "background-check", at: AT, scope: { team_id: TEAMS.nursery }, labels: {} },
      { type: "stop", id: "s2", kind: "background-check", at: AT, scope: { team_id: TEAMS.nursery, position: "Nursery", person_id: PEOPLE.nurseryConfirmed }, labels: {} },
      { type: "stop", id: "s3", kind: "too-few-confirmed", at: AT, scope: { team_id: TEAMS.nursery }, labels: {} },
    ] as unknown as SundayRules["feedback"];
    expect(feedbackOf({ feedback: stops })).toEqual([]);
    expect(kidsKinds(brief(capture, { ...KIDS, feedback: stops! }).findings)).toHaveLength(4);
  });

  it("\"This isn't right\" sets aside one Sunday's occurrence only while what it states stays the same", () => {
    const capture = withFictionalBackgroundChecks(nov22Capture());
    const f = kinds(brief(capture, KIDS).findings, "background-check").find(x => x.person_id === PEOPLE.nurseryConfirmed)!;
    const entry = correctionEntry(briefTarget(f, capture.plan_id), "Their check is on file on paper", AT);
    const set = brief(capture, { ...KIDS, feedback: [entry] });
    expect(kinds(set.findings, "background-check").map(x => x.person_id)).toEqual([PEOPLE.lyricsPending]);
    expect(set.hidden?.map(h => h.finding.key)).toEqual([f.key]);
    // A later check finds a check on file that runs out before Sunday: another fact, so it shows again.
    const later = withFictionalBackgroundChecks(nov22Capture());
    later.reads.find(r => r.collection === BACKGROUND_CHECKS && r.people_person_id === PEOPLE.nurseryConfirmed)!.body!.data =
      [check("952", { expires_on: "2026-11-21" }, PEOPLE.nurseryConfirmed)];
    expect(kinds(brief(later, { ...KIDS, feedback: [entry] }).findings, "background-check").find(x => x.person_id === PEOPLE.nurseryConfirmed))
      .toMatchObject({ check: "expires-before-sunday" });
    // A kids-team count set aside comes back when who is pending changes.
    const nursery = kinds(brief(capture, KIDS).findings, "too-few-confirmed").find(x => x.position!.team_id === TEAMS.nursery)!;
    const count = correctionEntry(briefTarget(nursery, capture.plan_id), "", AT);
    expect(kinds(brief(capture, { ...KIDS, feedback: [count] }).findings, "too-few-confirmed").map(x => x.position!.team_id)).toEqual([TEAMS.lyrics]);
    const asked = withFictionalBackgroundChecks(nov22Capture());
    addMember(asked, "451", "551", "U", ["9001"]);
    expect(kinds(brief(asked, { ...KIDS, feedback: [count] }).findings, "too-few-confirmed").map(x => x.position!.team_id)).toEqual([TEAMS.nursery, TEAMS.lyrics]);
  });

  it("names both kinds in plain words on the Church rules list", () => {
    expect(kindWords("too-few-confirmed")).toBe("kids teams with fewer confirmed people than your rule asks");
    expect(kindWords("background-check")).toBe("missing or expiring background checks");
  });
});

describe("review fixes (2026-11-14)", () => {
  it("H1: when every successful read is empty, each card is Worth a look even if other reads failed", () => {
    const capture = nov22Capture();
    addMember(capture, "451", "551", "C", ["9001"]);
    addMember(capture, "452", "552", "C", ["9001"]);
    withChecks(capture, checks(PEOPLE.nurseryConfirmed, []), checks("551", []), unanswered("552", "denied"));
    const b = brief(capture, nursery(1));
    const found = kinds(b.findings, "background-check");
    expect(found.map(f => [f.person_id, f.tone])).toEqual([[PEOPLE.nurseryConfirmed, "look"], ["551", "look"]]);
    expect(found[0]!.why.join(" ")).toContain("your Planning Center login can't see them");
    expect(b.not_checked).toContain("Background checks for 1 person: Planning Center didn't allow it. Your Planning Center login might not be able to see background checks.");
  });

  it("40 cap: people past the bound have no read and are named as not checked, never as having no check", () => {
    const capture = nov22Capture();
    const reads: SundayRead[] = [checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: "2027-01-01" }, PEOPLE.nurseryConfirmed)])];
    for (let i = 0; i < 40; i++) {
      const person = String(600 + i);
      addMember(capture, String(4600 + i), person, "C", ["9001"]);
      if (i < 39) reads.push(checks(person, [check(String(9600 + i), { expires_on: "2027-01-01" }, person)]));
    }
    const b = brief(withChecks(capture, ...reads), nursery(1));
    expect(kinds(b.findings, "background-check")).toEqual([]);
    expect(b.not_checked).toContain("Background checks for 1 person weren't part of this check.");
  });

  it("L1: a cleared check without an expiry or current field couldn't be read; it is never counted as on file", () => {
    for (const attributes of [{ status: "complete_clear", current: true }, { status: "complete_clear", expires_on: null }]) {
      const capture = nov22Capture();
      withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed,
        [{ type: "BackgroundCheck", id: "901", attributes, relationships: { person: rel("Person", PEOPLE.nurseryConfirmed) } }]));
      const b = brief(capture, nursery(1));
      expect(kinds(b.findings, "background-check"), JSON.stringify(attributes)).toEqual([]);
      expect(b.not_checked).toContain("Background checks for 1 person: couldn't be read.");
    }
  });

  it("without the church's time zone, today is the UTC date of the check", () => {
    // 02:00Z on Nov 21 is Nov 20 in New York: a check expiring Nov 20 is still current there, expired in UTC.
    const make = (zone: boolean) => {
      const capture = nov22Capture();
      if (!zone) capture.reads = capture.reads.filter(r => r.collection !== "organization");
      return withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: "2026-11-20" }, PEOPLE.nurseryConfirmed)],
        { checked_at: "2026-11-21T02:00:00Z" }));
    };
    expect(kinds(brief(make(true), nursery(1)).findings, "background-check")[0]).toMatchObject({ check: "expires-before-sunday" });
    expect(kinds(brief(make(false), nursery(1)).findings, "background-check")[0]).toMatchObject({ check: "none-current" });
  });

  it("M1: at most 10 kids teams are kept, in the order marked, so a Sunday check is never refused for too many", () => {
    const twelve = Array.from({ length: 12 }, (_, i) => ({ team_id: String(7600000 + i), min_confirmed: 2 }));
    const rules = { ...base, kidsTeams: twelve };
    expect(kidsTeams(rules).map(t => t.team_id)).toEqual(twelve.slice(0, 10).map(t => t.team_id));
    expect(backgroundCheckTeamIds(rules)).toHaveLength(10);
    const ten = { ...base, kidsTeams: twelve.slice(0, 10) };
    expect(kidsTeams(withKidsTeam(ten, "7700000", 2))).toEqual(kidsTeams(ten));
    // A team marked earlier keeps its name for Church rules, even when it isn't on the Sunday checked last.
    expect(kidsTeams(withKidsTeam(base, TEAMS.nursery, 2, "Nursery"))).toEqual([{ team_id: TEAMS.nursery, min_confirmed: 2, name: "Nursery" }]);
    expect(kidsTeams(withKidsTeam(withKidsTeam(base, TEAMS.nursery, 2, "Nursery"), TEAMS.nursery, 3))).toEqual([{ team_id: TEAMS.nursery, min_confirmed: 3, name: "Nursery" }]);
  });
});

// Onboarding spec §5 (decision 18): the kids rules' sentences name the service by its own day.
describe("Church rules: kids teams on a Wednesday service", () => {
  it("says this Wednesday's plan, confirmed for this Wednesday and expires before this Wednesday, never Sunday", () => {
    const off = brief(wednesdayCapture(), { ...base, kidsTeams: [{ team_id: "7599999", min_confirmed: 2 }] });
    expect(off.not_checked).toContain("1 kids team isn't on this Wednesday's plan, so it wasn't counted.");
    const capture = wednesdayCapture();
    // Moved to the Wednesday: the check runs out on the Tuesday before.
    withChecks(capture, otherOnFile(capture), checks(PEOPLE.nurseryConfirmed, [check("901", { expires_on: "2026-11-24" }, PEOPLE.nurseryConfirmed)]));
    const b = brief(capture, nursery(3));
    const [f] = kinds(b.findings, "background-check");
    expect(f).toMatchObject({ check: "expires-before-sunday", tone: "decision" });
    expect(f!.why.join(" ")).toContain("expires before this Wednesday.");
    expect([...b.findings.flatMap(x => x.why), ...b.not_checked].join(" ")).not.toMatch(/sunday/iu);
  });
});

// Round 5 of the review of issue 76, L: a phone keeps a skipped background check that a check shows changed while a
// background-check read didn't finish (sunday-brief.ts `background_checks_unfinished`), for what it would show is unknown.
// A gap that stands from check to check isn't that: someone past the people a check reads, a date that can't be compared,
// a check whose fields can't be read, a read not made. Counted as one, such a plan would keep a changed one skipped for good.
// Issue 96 (owner decision 2026-12-09): a read that comes back the same way on every check stands too: denied, a page
// that can't be read as one (invalid-response) or is too big (oversized), not found, an answer with nothing in it. Only
// those are the standing gaps a phone names (sunday-brief.ts `standing_gaps`); the Mac's lines are as they were. Neither
// is someone with no background-check read (review of ce3a5226, L2): in a live check, a kids team marked after it, which
// the next check reads, so the phone's general words; and no read made at all ("none made").
describe("background-check reads that didn't finish, told apart from gaps that stand from check to check", () => {
  const rules: SundayRules = { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] };
  /** The fictional Sunday with both kids people's background checks read, Blake's (502) as `edit` leaves it, or not made. */
  const blake = (edit: (r: SundayRead) => SundayRead | null): SundayCapture => {
    const c = withFictionalBackgroundChecks(nov22Capture());
    return { ...c, reads: c.reads.flatMap(r => r.collection === BACKGROUND_CHECKS && r.people_person_id === PEOPLE.nurseryConfirmed ? [edit(r)].filter(x => x !== null) : [r]) };
  };
  const ended = (outcome: string) => (r: SundayRead): SundayRead => { const t = { ...r, outcome }; delete t.body; return t; };
  const noDate = (): SundayCapture => {
    const c = withFictionalBackgroundChecks(nov22Capture());
    (c.reads.find(r => r.collection === "plan")!.body!.data as { attributes: Record<string, unknown> }).attributes.sort_date = "not a date";
    return c;
  };
  const fieldless = (r: SundayRead): SundayRead => ({ ...r, body: { data: [{ type: "BackgroundCheck", id: "952", attributes: { status: "complete_clear", expires_on: "2027-01-01" },
    relationships: { person: rel("Person", PEOPLE.nurseryConfirmed) } }], meta: { count: 1, total_count: 1 } } });
  const COULD_NOT = "Background checks for 1 person: couldn't be read.";
  // "unfinished": may clear next time (the general warning; a phone holds a background check's skip). "stands": the same on
  // every check (named on a phone). "not read": no read for that person (the general warning; a skip goes as before, round
  // 5). "not made": no read at all, which the next check makes ("Check Planning Center again").
  const cases: [string, SundayCapture, "unfinished" | "stands" | "not read" | "not made", string][] = [
    ["took too long", blake(ended("timeout")), "unfinished", "Background checks for 1 person: took too long."],
    ["an error", blake(ended("error")), "unfinished", COULD_NOT],
    ["Planning Center failed", blake(ended("provider-failure")), "unfinished", COULD_NOT],
    ["rate limited", blake(ended("rate-limited")), "unfinished", COULD_NOT],
    ["the query refused", blake(ended("rejected")), "unfinished", COULD_NOT],
    ["busy", blake(ended("busy")), "unfinished", COULD_NOT],
    ["cut short", blake(r => ({ ...r, outcome: "truncated" })), "unfinished", "Background checks for 1 person: only partly read."],
    ["cut short, nothing kept", blake(ended("truncated")), "unfinished", COULD_NOT],
    ["denied (issue 96)", blake(ended("denied")), "stands", "Background checks for 1 person: Planning Center didn't allow it. Your Planning Center login might not be able to see background checks."],
    ["a page that can't be read as one (issue 96)", blake(ended("invalid-response")), "stands", COULD_NOT],
    ["a page too big (issue 96)", blake(ended("oversized")), "stands", COULD_NOT],
    // Made up: the native check doesn't record a background check's 404 as not-found today, but as provider-failure, which
    // may clear next time (issue 98). Should it ever record one, it stands.
    ["not found (issue 96; not recorded by the native check today, issue 98)", blake(ended("not-found")), "stands", COULD_NOT],
    ["an answer with nothing in it", blake(r => { const t = { ...r }; delete t.body; return t; }), "stands", COULD_NOT],
    ["no read for them (a kids team marked after the check)", blake(() => null), "not read", "Background checks for 1 person weren't part of this check."],
    ["a read not made", blake(ended("not-requested")), "stands", COULD_NOT],
    ["a check whose fields can't be read", blake(fieldless), "stands", COULD_NOT],
    ["a date that can't be compared", noDate(), "stands", "Background checks for 1 person: the expiry date couldn't be compared with Sunday's date."],
    ["none made", nov22Capture(), "not made", "Background checks weren't part of this check. Check Planning Center again to include them."],
  ];
  for (const [name, capture, kind, line] of cases) it(`${name}: ${kind === "unfinished" ? "didn't finish" : kind === "stands" ? "a gap that stands" : kind === "not read" ? "not read, never named" : "none made"}`, () => {
    const b = buildSundayBrief(capture, rules, NOW);
    expect(b.partial).toBe(true);
    expect(b.sources.failed).toEqual([]);
    expect(b.not_checked).toContain(line);
    expect(b.background_checks_unfinished === true).toBe(kind === "unfinished");
    // Only a gap that stands is named, by id: Blake's, or, for a date that can't be compared, Cameron's (Blake has no check
    // on file, which is a finding whatever the date).
    expect(b.standing_gaps?.background_checks ?? null).toEqual(kind !== "stands" ? null
      : name.startsWith("a date") ? [PEOPLE.lyricsPending] : [PEOPLE.nurseryConfirmed]);
  });
  it("one gap that may clear and one that stands: not named, and the read that didn't finish holds", () => {
    const c = blake(ended("denied"));
    const b = buildSundayBrief({ ...c, reads: c.reads.map(r => r.collection === BACKGROUND_CHECKS && r.people_person_id === PEOPLE.lyricsPending ? ended("timeout")(r) : r) }, rules, NOW);
    expect(b.background_checks_unfinished).toBe(true);
    expect(Object.hasOwn(b, "standing_gaps")).toBe(false);
  });
  it("no read for one person and a gap that stands for another: not named, and nothing held as not finished", () => {
    const c = blake(() => null);
    const b = buildSundayBrief({ ...c, reads: c.reads.map(r => r.collection === BACKGROUND_CHECKS && r.people_person_id === PEOPLE.lyricsPending ? ended("denied")(r) : r) }, rules, NOW);
    expect(b.partial).toBe(true);
    expect(Object.hasOwn(b, "background_checks_unfinished")).toBe(false);
    expect(Object.hasOwn(b, "standing_gaps")).toBe(false);
  });
  it("every background check read whole, or People not part of the connection: never counted as not finished", () => {
    expect(Object.hasOwn(buildSundayBrief(withFictionalBackgroundChecks(nov22Capture()), rules, NOW), "background_checks_unfinished")).toBe(false);
    const c = withFictionalBackgroundChecks(nov22Capture());
    const off = buildSundayBrief({ ...c, reads: c.reads.map(r => r.collection === BACKGROUND_CHECKS ? ended("not-requested")(r) : r) }, rules, NOW);
    expect(off.partial).toBe(true);
    expect(Object.hasOwn(off, "background_checks_unfinished")).toBe(false);
  });
});

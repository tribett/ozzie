// Issue 50: the B1 Church kids rule at each service time. Once a B1 role can have a time of its own (issue 46: its
// category is on exactly one of the plan's service times), a kids team whose every role has one is counted at each time
// its roles have, as Planning Center's kids rule counts a team at each service time it serves (core/src/kids-rules.ts).
// A team with only some roles timed is still counted across the service, and says why; a team with none, or a plan with
// one service time, is exactly as before. Owner-approved wording (2026-12-01), pinned word for word. Fictional data only.
import { describe, expect, it } from "vitest";
import { buildSystemBrief } from "../../src/church-systems/brief.js";
import { systemHarnessCapture } from "../../src/church-systems/harness.js";
import { B1_ACROSS_THE_SERVICE, kidsMarked, kidsUncounted, withSystemKids } from "../../src/church-systems/kids.js";
import { SYSTEMS, type SystemCapture, type SystemPosition } from "../../src/church-systems/types.js";
import { correctionEntry, briefTarget } from "../../src/finding-feedback.js";
import { ASK_SYSTEM } from "../../src/ask.js";
import { prepareAgentQuestion } from "../../src/harness/index.js";
import { composeAnswer, kidsAnswer, kidsQuestion } from "../../src/harness/compose.js";
import { envelopeProblems } from "../../src/harness/fixed.js";
import { HarnessSession, restoreLabels } from "../../src/harness/session.js";
import { HarnessTools, type HarnessData } from "../../src/harness/tools.js";
import { buildSpokenBriefing } from "../../src/spoken-briefing.js";
import { findingTime, type Finding } from "../../src/sunday-brief.js";
import type { SundayRules } from "../../src/sunday-capture.js";
import { b1KidsCapture, breezeKidsCapture, NOW } from "./fixtures.js";

type Time = { starts_at: string; ends_at: string };
const NINE: Time = { starts_at: "2026-11-22T09:00:00-06:00", ends_at: "2026-11-22T10:30:00-06:00" };
const ELEVEN: Time = { starts_at: "2026-11-22T11:00:00-06:00", ends_at: "2026-11-22T12:30:00-06:00" };
const NONE: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const B1 = "b1:CHU0000cedar";
const rules = (min: number) => withSystemKids(NONE, B1, "GRP-kids", min, "Kids Ministry");

/**
 * Cedar Hollow's Kids Ministry (b1KidsCapture) on a plan with two service times, 9:00 and 11:00 (the service 9:00 AM to
 * 12:30 PM). Nursery: Ivy accepted, Moss asked with no answer, Fern not sent yet. Preschool: Sage accepted (Ivy isn't on
 * it here). `times`: each role's own time, by role id; a role left out has none.
 */
function plan(times: Record<string, Time | undefined>, over: Partial<SystemCapture> = {}): SystemCapture {
  const kids = b1KidsCapture();
  const base = b1KidsCapture({
    assignments: kids.assignments.map(a => a.id === "ASN-ivy2" ? { ...a, id: "ASN-sage", person_id: "PER-sage" } : a),
    names: { ...kids.names, "PER-sage": "Sage Fictional", "PER-rue": "Rue Fictional" },
    ...over,
  });
  return {
    ...base, service: { ...base.service!, ends_at: ELEVEN.ends_at, times: 2 },
    positions: base.positions.map((p): SystemPosition => times[p.id] ? { ...p, time: { ...times[p.id]! } } : p),
  };
}
const EACH = { "POS-nursery": NINE, "POS-pre": ELEVEN };
function built(capture: SystemCapture, min: number, confirmedZone: string | null = capture.church.time_zone) {
  const b = buildSystemBrief(capture, { confirmedZone, systemKids: rules(min).systemKids! }, NOW);
  if (!b.ok) throw new Error(b.reason);
  return b.brief;
}
/** A time's part of a per-time finding's id and key: its start and end, so it never depends on any other time. */
const SLOT = (t: Time) => `${t.starts_at}/${t.ends_at}`;
const kids = (capture: SystemCapture, min: number): Finding[] => built(capture, min).findings.filter(f => f.kind === "too-few-confirmed");

/** `work` with this process (this Mac's clock) on `zone`, put back after. */
function onMac<T>(zone: string, work: () => T): T {
  const was = process.env.TZ;
  process.env.TZ = zone;
  try {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
    return work();
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
}
/** The fact lines of the question Ask prepares (harness prepareAgentQuestion), for a kids question. */
function askFacts(data: HarnessData): string[] {
  const q = prepareAgentQuestion(new HarnessSession(), data, "Are the kids teams covered?");
  if (!q.ok) throw new Error(q.refusal);
  return q.asked.context.facts.split("\n");
}

const B_LINE = "B1 Church lists each of this team's roles on only one service time, so Ozzie counts who accepted at each time.";
const C_LINE = "Some of this team's roles are on only one service time in B1 Church and some aren't, so Ozzie counts everyone who accepted across the service.";

describe("B: every role of the team has its own time", () => {
  it("counts at each time: one accepted at 9:00 and one at 11:00 fall short of 2 at both, two findings (issue 50)", () => {
    const found = kids(plan(EACH), 2);
    expect(found.map(f => f.id)).toEqual(["kids:GRP-kids:2026-11-22T09:00:00-06:00/2026-11-22T10:30:00-06:00", "kids:GRP-kids:2026-11-22T11:00:00-06:00/2026-11-22T12:30:00-06:00"]);
    const [nine, eleven] = found;
    expect(nine).toMatchObject({
      key: JSON.stringify(["too-few-confirmed", "GRP-kids", SLOT(NINE)]), kind: "too-few-confirmed", tone: "decision", source: "B1 Church",
      position: { id: "kids:GRP-kids", team_id: "GRP-kids", name: "Kids Ministry", interval: NINE },
      needed: 2, confirmed: ["PER-ivy"], asked: ["PER-moss"], not_sent: ["PER-fern"],
    });
    expect(nine!.why).toEqual([
      "Your Church rules ask for at least 2 confirmed people on this kids team at each service time.",
      B_LINE,
      "B1 Church shows 1 person who accepted for this service time, and Ozzie counts accepted as confirmed.",
      "Not answered yet isn't counted as confirmed: 1 asked with no answer yet, 1 not sent yet.",
      "Ozzie counts confirmed people on the team; it doesn't check ages.",
    ]);
    expect(eleven).toMatchObject({
      key: JSON.stringify(["too-few-confirmed", "GRP-kids", SLOT(ELEVEN)]), tone: "decision",
      position: { id: "kids:GRP-kids", team_id: "GRP-kids", name: "Kids Ministry", interval: ELEVEN },
      needed: 2, confirmed: ["PER-sage"], asked: [], not_sent: [],
    });
    expect(eleven!.why).toEqual([
      "Your Church rules ask for at least 2 confirmed people on this kids team at each service time.",
      B_LINE,
      "B1 Church shows 1 person who accepted for this service time, and Ozzie counts accepted as confirmed.",
      "Ozzie counts confirmed people on the team; it doesn't check ages.",
    ]);
    // Never the across-the-service line, nor the plan's whole span as one time.
    expect(JSON.stringify(found)).not.toContain("across the service");
    expect(JSON.stringify(found)).not.toContain(JSON.stringify({ starts_at: NINE.starts_at, ends_at: ELEVEN.ends_at }));
    for (const f of found) expect(findingTime(f)).toBe(f.position!.interval!.starts_at);
    // The same people counted across the service (no role times) reach 2: no finding, which is what issue 50 found.
    expect(kids(plan({}), 2)).toEqual([]);
  });

  it("raises a finding only for a time below the rule, counting someone at every time they accepted", () => {
    // Ivy also accepted on Preschool at 11:00: 11:00 has Ivy and Sage, 9:00 only Ivy.
    const capture = plan(EACH);
    capture.assignments = [...capture.assignments, { id: "ASN-ivy-pre", position_id: "POS-pre", person_id: "PER-ivy", status: "accepted", asked: true }];
    const found = kids(capture, 2);
    expect(found.map(f => [f.id, f.position!.interval, f.confirmed])).toEqual([[`kids:GRP-kids:${SLOT(NINE)}`, NINE, ["PER-ivy"]]]);
    expect(kids(capture, 1)).toEqual([]);
  });

  it("counts only the times the team serves, each person once at a time", () => {
    // Both roles at 9:00: one time, Ivy and Sage at it; nothing said about 11:00, where the team doesn't serve.
    const both = plan({ "POS-nursery": NINE, "POS-pre": NINE });
    expect(kids(both, 2)).toEqual([]);
    const [f, ...more] = kids(both, 3);
    expect(more).toEqual([]);
    expect(f).toMatchObject({ id: `kids:GRP-kids:${SLOT(NINE)}`, position: { interval: NINE }, confirmed: ["PER-ivy", "PER-sage"] });
    expect(f!.why[2]).toBe("B1 Church shows 2 people who accepted for this service time, and Ozzie counts accepted as confirmed.");
    // Ivy on both roles at the same time is one person.
    const twice = plan({ "POS-nursery": NINE, "POS-pre": NINE });
    twice.assignments = [...twice.assignments, { id: "ASN-ivy-pre", position_id: "POS-pre", person_id: "PER-ivy", status: "accepted", asked: true }];
    expect(kids(twice, 3)[0]!.confirmed).toEqual(["PER-ivy", "PER-sage"]);
  });

  it("a time whose role has no one on it yet is still a time the team serves: no one accepted there", () => {
    const capture = plan(EACH);
    capture.assignments = capture.assignments.filter(a => a.id !== "ASN-sage");
    const eleven = kids(capture, 1).find(f => f.position!.interval?.starts_at === ELEVEN.starts_at)!;
    expect(eleven).toMatchObject({ id: `kids:GRP-kids:${SLOT(ELEVEN)}`, tone: "decision", confirmed: [], asked: [], not_sent: [] });
    expect(eleven.why[2]).toBe("B1 Church shows no one who accepted for this service time, and Ozzie counts accepted as confirmed.");
    // 9:00 has Ivy: enough for 1.
    expect(kids(capture, 1)).toHaveLength(1);
  });

  it("an answer Ozzie couldn't read makes only its own time uncertain: Worth a look there", () => {
    // Rue's answer on Preschool (11:00) couldn't be read: with Sage, 11:00 might have 2.
    const capture = plan(EACH);
    capture.assignments = [...capture.assignments, { id: "ASN-rue", position_id: "POS-pre", person_id: "PER-rue", status: "unknown", asked: null }];
    const [nine, eleven] = kids(capture, 2);
    expect(nine).toMatchObject({ tone: "decision", position: { interval: NINE } });
    expect(nine!.why.join(" ")).not.toMatch(/couldn't read/u);
    expect(eleven).toMatchObject({ tone: "look", position: { interval: ELEVEN }, confirmed: ["PER-sage"] });
    expect(eleven!.why).toEqual([
      "Your Church rules ask for at least 2 confirmed people on this kids team at each service time.",
      B_LINE,
      "B1 Church shows 1 person who accepted for this service time, and Ozzie counts accepted as confirmed.",
      "B1 Church gave an answer Ozzie couldn't read for 1 person on this team, so Ozzie can't count them.",
      "Ozzie counts confirmed people on the team; it doesn't check ages.",
    ]);
    // Short by more than the unreadable answer could make up: a decision.
    expect(kids(capture, 3).map(f => f.tone)).toEqual(["decision", "decision"]);
  });

  it("someone whose answer on one of the team's roles couldn't be read is uncertain, even when they're pending on another (review)", () => {
    // Both roles at 9:00. Ivy accepted on Nursery; Rue was asked on Nursery with no answer, and B1 Church gave an answer
    // Ozzie couldn't read for Rue on Preschool: Rue may have accepted there, so 9:00 may have 2.
    const capture = plan({ "POS-nursery": NINE, "POS-pre": NINE });
    capture.assignments = [
      ...capture.assignments.filter(a => a.position_id !== "POS-nursery" && a.position_id !== "POS-pre"),
      { id: "ASN-ivy", position_id: "POS-nursery", person_id: "PER-ivy", status: "accepted", asked: true },
      { id: "ASN-rue", position_id: "POS-nursery", person_id: "PER-rue", status: "unconfirmed", asked: true },
      { id: "ASN-rue2", position_id: "POS-pre", person_id: "PER-rue", status: "unknown", asked: null },
    ];
    const [f, ...more] = kids(capture, 2);
    expect(more).toEqual([]);
    expect(f).toMatchObject({ tone: "look", confirmed: ["PER-ivy"], asked: [], not_sent: [] });
    expect(f!.why).toEqual([
      "Your Church rules ask for at least 2 confirmed people on this kids team at each service time.",
      B_LINE,
      "B1 Church shows 1 person who accepted for this service time, and Ozzie counts accepted as confirmed.",
      "B1 Church gave an answer Ozzie couldn't read for 1 person on this team, so Ozzie can't count them.",
      "Ozzie counts confirmed people on the team; it doesn't check ages.",
    ]);
    // The same across the service (no role times), and with Rue's request not sent.
    const whole = { ...capture, positions: capture.positions.map(p => ({ id: p.id, team_id: p.team_id, needed: p.needed })) };
    expect(kids(whole, 2)[0]).toMatchObject({ id: "kids:GRP-kids:service", tone: "look", confirmed: ["PER-ivy"], asked: [], not_sent: [] });
    const unsent = { ...capture, assignments: capture.assignments.map(a => a.id === "ASN-rue" ? { ...a, asked: false } : a) };
    expect(kids(unsent, 2)[0]).toMatchObject({ tone: "look", asked: [], not_sent: [] });
    // Short by more than Rue could make up: a decision, still saying the answer couldn't be read.
    const three = kids(capture, 3)[0]!;
    expect(three.tone).toBe("decision");
    expect(three.why).toContain("B1 Church gave an answer Ozzie couldn't read for 1 person on this team, so Ozzie can't count them.");
  });

  it("someone not answered yet is counted at their own role's time only", () => {
    // Moss (asked) moves to Preschool at 11:00.
    const capture = plan(EACH);
    capture.assignments = capture.assignments.map(a => a.id === "ASN-moss" ? { ...a, position_id: "POS-pre" } : a);
    const [nine, eleven] = kids(capture, 2);
    expect(nine).toMatchObject({ asked: [], not_sent: ["PER-fern"] });
    expect(nine!.why[3]).toBe("Not answered yet isn't counted as confirmed: 1 not sent yet.");
    expect(eleven).toMatchObject({ asked: ["PER-moss"], not_sent: [] });
    expect(eleven!.why[3]).toBe("Not answered yet isn't counted as confirmed: 1 asked with no answer yet.");
  });

  it("two service times that share a start are still two times, with distinct ids and keys", () => {
    const early = { starts_at: NINE.starts_at, ends_at: "2026-11-22T10:15:00-06:00" };
    const found = kids(plan({ "POS-nursery": NINE, "POS-pre": early }), 2);
    expect(found.map(f => f.position!.interval)).toEqual([early, NINE]);
    expect(new Set(found.map(f => f.id)).size).toBe(2);
    expect(new Set(found.map(f => f.key)).size).toBe(2);
  });

  it("a time's id and key don't change when another time changes (review L1)", () => {
    // Nursery at 9:00 to 10:30 beside Preschool at 9:00 to 10:15; then Preschool moves to 11:00.
    const early = { starts_at: NINE.starts_at, ends_at: "2026-11-22T10:15:00-06:00" };
    const nursery = (times: Record<string, Time>, min = 2) => kids(plan(times), min).find(f => f.position!.interval?.ends_at === NINE.ends_at && f.position!.interval.starts_at === NINE.starts_at)!;
    const before = nursery({ "POS-nursery": NINE, "POS-pre": early }), after = nursery({ "POS-nursery": NINE, "POS-pre": ELEVEN });
    expect(before.id).toBe(`kids:GRP-kids:${SLOT(NINE)}`);
    expect([after.id, after.key]).toEqual([before.id, before.key]);
    // The same with both roles on that one time (Ivy and Sage: short of 3).
    expect(nursery({ "POS-nursery": NINE, "POS-pre": NINE }, 3).id).toBe(before.id);
  });

  it("is held back with everything else while the zone waits, and not counted from a read cut short", () => {
    const waiting = buildSystemBrief(plan(EACH), { confirmedZone: null, systemKids: rules(2).systemKids! }, NOW);
    expect(waiting.ok && waiting.brief.findings.map(f => f.kind)).toEqual(["worth-a-look"]);
    const cut = plan(EACH, { reads: b1KidsCapture().reads.map(r => r.read === "b1.assignments" ? { ...r, outcome: "truncated" as const } : r) });
    const b = built(cut, 2);
    expect(b.findings.filter(f => f.kind === "too-few-confirmed")).toEqual([]);
    expect(b.not_checked).toContain(kidsUncounted("team"));
  });

  it("a 'This isn't right' kept for the finding across the service is asked again once the team is counted at each time", () => {
    // The same plan read before its roles had times: one finding across the service (N=3: Ivy and Sage accepted).
    const before = kids(plan({}), 3)[0]!;
    expect(before.id).toBe("kids:GRP-kids:service");
    const entry = correctionEntry(briefTarget(before, "PLA0000nov22"), "", NOW);
    const b = buildSystemBrief(plan(EACH), { confirmedZone: "America/Chicago", systemKids: rules(3).systemKids!, feedback: [entry] }, NOW);
    if (!b.ok) throw new Error(b.reason);
    expect(b.brief.findings.filter(f => f.kind === "too-few-confirmed").map(f => f.position!.interval)).toEqual([NINE, ELEVEN]);
    expect(b.brief.hidden ?? []).toEqual([]);
    // And it still hides the finding it was made for.
    const same = buildSystemBrief(plan({}), { confirmedZone: "America/Chicago", systemKids: rules(3).systemKids!, feedback: [entry] }, NOW);
    expect(same.ok && same.brief.findings.some(f => f.kind === "too-few-confirmed")).toBe(false);
  });
});

describe("C: only some of the team's roles have their own time", () => {
  it("counts across the service, as before, and says why in place of the line it said before", () => {
    const [f, ...more] = kids(plan({ "POS-nursery": NINE }), 3);
    expect(more).toEqual([]);
    expect(f).toMatchObject({
      id: "kids:GRP-kids:service", key: JSON.stringify(["too-few-confirmed", "GRP-kids", null]), tone: "decision",
      position: { id: "kids:GRP-kids", team_id: "GRP-kids", name: "Kids Ministry", interval: null },
      needed: 3, confirmed: ["PER-ivy", "PER-sage"], asked: ["PER-moss"], not_sent: ["PER-fern"],
    });
    expect(f!.why).toEqual([
      "Your Church rules ask for at least 3 confirmed people on this kids team at each service.",
      C_LINE,
      "B1 Church shows 2 people who accepted for this Sunday, and Ozzie counts accepted as confirmed.",
      "Not answered yet isn't counted as confirmed: 1 asked with no answer yet, 1 not sent yet.",
      "Ozzie counts confirmed people on the team; it doesn't check ages.",
    ]);
    expect(findingTime(f!)).toBeNull();
    // Across the service, 2 reach a rule of 2: nothing, though 9:00 alone has one.
    expect(kids(plan({ "POS-nursery": NINE }), 2)).toEqual([]);
  });
});

describe("D: no role of the team has its own time, and a plan with one service time", () => {
  it("several service times and no role time: exactly as before", () => {
    // Other teams' roles may have times; this team's don't.
    for (const times of [{}, { "POS-vocals": NINE, "POS-greeter": ELEVEN }]) {
      const [f, ...more] = kids(plan(times), 3);
      expect(more).toEqual([]);
      expect(f).toMatchObject({ id: "kids:GRP-kids:service", position: { interval: null }, confirmed: ["PER-ivy", "PER-sage"] });
      expect(f!.why).toEqual([
        "Your Church rules ask for at least 3 confirmed people on this kids team at each service.",
        "B1 Church doesn't say which of a plan's service times each person serves, so Ozzie counts everyone who accepted across the service.",
        "B1 Church shows 2 people who accepted for this Sunday, and Ozzie counts accepted as confirmed.",
        "Not answered yet isn't counted as confirmed: 1 asked with no answer yet, 1 not sent yet.",
        "Ozzie counts confirmed people on the team; it doesn't check ages.",
      ]);
      expect(f!.why[1]).toBe(B1_ACROSS_THE_SERVICE);
    }
  });

  it("a plan with one service time: exactly as before", () => {
    const one = b1KidsCapture();
    expect(one.service!.times ?? 1).toBe(1);
    const [f, ...more] = kids(one, 2);
    expect(more).toEqual([]);
    expect(f).toMatchObject({ id: "kids:GRP-kids:service", key: JSON.stringify(["too-few-confirmed", "GRP-kids", null]), position: { interval: null }, confirmed: ["PER-ivy"] });
    expect(f!.why).toEqual([
      "Your Church rules ask for at least 2 confirmed people on this kids team at each service.",
      B1_ACROSS_THE_SERVICE,
      "B1 Church shows 1 person who accepted for this Sunday, and Ozzie counts accepted as confirmed.",
      "Not answered yet isn't counted as confirmed: 1 asked with no answer yet, 1 not sent yet.",
      "Ozzie counts confirmed people on the team; it doesn't check ages.",
    ]);
  });
});

describe("a kids finding at its own time, elsewhere", () => {
  it("the spoken briefing says each at its service time, with no names", () => {
    // Only the kids team's roles, so both its findings are among the decisions the briefing speaks.
    const whole = plan(EACH);
    const capture = { ...whole, positions: whole.positions.filter(p => p.team_id === "GRP-kids"),
      assignments: whole.assignments.filter(a => a.position_id === "POS-nursery" || a.position_id === "POS-pre") };
    const text = buildSpokenBriefing({ attention: null, sunday: built(capture, 2) }, { timeZone: "America/Chicago" }).text;
    // The first decision opens "For Sunday, " in lower case, as every briefing's does.
    expect(text).toContain("For Sunday, only one person has accepted in Kids Ministry at the 9:00 AM service. Your Church rules ask for at least 2 confirmed. 2 more haven't answered yet.");
    expect(text).toContain("Only one person has accepted in Kids Ministry at the 11:00 AM service. Your Church rules ask for at least 2 confirmed.");
    expect(text).not.toMatch(/Kids Ministry this Sunday/u);
    for (const name of Object.values(capture.names)) expect(text).not.toContain(name);
  });

  it("a kids question in Ask says each at its time, from labels and numbers only", async () => {
    const capture = plan(EACH);
    const b = built(capture, 2);
    const marks = kidsMarked(capture, rules(2));
    const data: HarnessData = { capture: systemHarnessCapture(capture, false), brief: b, operations: null, decisions: [], rules: rules(2), attention: null,
      granted: ["services"], mode: "live", connected: false, source: SYSTEMS.b1.name, kids: marks };
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
    const q = kidsQuestion("Are the kids teams covered?", data)!;
    expect(q).toMatchObject({ teams: ["GRP-kids"], marked: true });
    const out = await kidsAnswer(tools, q, new AbortController().signal);
    const restored = out.paragraphs.map(t => out.fill(restoreLabels(t, tools.session, { names: data.capture!.names, organization: data.capture!.organization, timeZone: b.time_zone })));
    expect(restored.slice(0, 2)).toEqual([
      "Needs a decision: Kids Ministry at 9:00 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 2. 1 more is asked with no answer yet. 1 more has a request not sent yet. Pending isn't counted, and Ozzie doesn't check ages.",
      "Needs a decision: Kids Ministry at 11:00 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 2. Pending isn't counted, and Ozzie doesn't check ages.",
    ]);
    expect(restored.join(" ")).not.toMatch(/Planning Center|at this service has/u);
    // What goes to a model carries no name: the overview's rows hold labels, counts and the time.
    const overview = await tools.run("sunday.overview", {}, new AbortController().signal);
    const said = JSON.stringify(overview);
    for (const word of [...Object.values(capture.names), ...Object.values(capture.labels)]) expect(said).not.toContain(word);
    expect(said).toContain("T09:00");
    expect(said).toContain("T11:00");
  });

  it("the question Ask prepares says each time on the church's clock, on a Mac set to another zone (issue 62)", () => {
    const capture = plan(EACH);
    const data: HarnessData = { capture: systemHarnessCapture(capture, false), brief: built(capture, 2), operations: null, decisions: [], rules: rules(2),
      attention: null, granted: ["services"], mode: "live", connected: false, source: SYSTEMS.b1.name, kids: kidsMarked(capture, rules(2)) };
    expect(data.brief!.time_zone).toBe("America/Chicago");
    for (const mac of ["America/New_York", "Asia/Tokyo", "America/Chicago"]) {
      const kidsRows = onMac(mac, () => askFacts(data)).filter(l => / \| A \| /u.test(l));
      expect(kidsRows.map(l => l.split(" | ")[3]), mac).toEqual(["2026-11-22 09:00-10:30", "2026-11-22 11:00-12:30"]);
    }
  });
});

// Second review of issue 50 (Medium): someone with an answer Ozzie couldn't read on a counted role is kept on the finding
// (`unreadable`), so the card, the spoken briefing and Ask still say there is one more, whatever the tone.
describe("people whose answer Ozzie couldn't read, said everywhere the count is", () => {
  /** Q1: both roles at 9:00. Ivy accepted on Nursery; Moss was asked on Nursery and has an unreadable answer on Preschool. */
  const q1 = () => {
    const capture = plan({ "POS-nursery": NINE, "POS-pre": NINE });
    capture.assignments = [
      ...capture.assignments.filter(a => a.position_id !== "POS-nursery" && a.position_id !== "POS-pre"),
      { id: "ASN-ivy", position_id: "POS-nursery", person_id: "PER-ivy", status: "accepted", asked: true },
      { id: "ASN-moss", position_id: "POS-nursery", person_id: "PER-moss", status: "unconfirmed", asked: true },
      { id: "ASN-moss2", position_id: "POS-pre", person_id: "PER-moss", status: "unknown", asked: null },
    ];
    return capture;
  };
  /** Q5: Breeze. Wren accepted on Nursery; Ash hasn't answered on it and has an unreadable answer on a second Nursery role. */
  const q5 = () => {
    const base = breezeKidsCapture();
    return breezeKidsCapture({
      positions: [...base.positions, { id: "9631", team_id: null, needed: 1 }], labels: { ...base.labels, "position:9631": "Nursery" },
      assignments: [...base.assignments, { id: "71005", position_id: "9631", person_id: "157804", status: "unknown", asked: null }],
    });
  };
  const BREEZE_RULES = (min: number) => withSystemKids(NONE, "breeze:juniperstreet", "nursery", min, "Nursery");
  const briefOf = (capture: SystemCapture, r: SundayRules) => {
    const b = buildSystemBrief(capture, { confirmedZone: capture.church.time_zone, systemKids: r.systemKids! }, NOW);
    if (!b.ok) throw new Error(b.reason);
    return b.brief;
  };
  const spoken = (capture: SystemCapture, r: SundayRules) => {
    // Only the kids roles, so the kids finding is among the decisions the briefing speaks.
    const only = { ...capture, positions: capture.positions.filter(p => ["POS-nursery", "POS-pre", "9630", "9631"].includes(p.id)) };
    only.assignments = capture.assignments.filter(a => only.positions.some(p => p.id === a.position_id));
    return buildSpokenBriefing({ attention: null, sunday: briefOf(only, r) }, { timeZone: capture.church.time_zone! }).text;
  };
  async function asked(capture: SystemCapture, r: SundayRules) {
    const b = briefOf(capture, r);
    const data: HarnessData = { capture: systemHarnessCapture(capture, false), brief: b, operations: null, decisions: [], rules: r, attention: null,
      granted: ["services"], mode: "live", connected: false, source: SYSTEMS[capture.system].name, kids: kidsMarked(capture, r) };
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
    const out = await kidsAnswer(tools, kidsQuestion("Are the kids covered?", data)!, new AbortController().signal);
    return out.paragraphs.map(t => out.fill(restoreLabels(t, tools.session, { names: data.capture!.names, organization: data.capture!.organization, timeZone: b.time_zone })));
  }

  it("Q1, B1 Church: the finding keeps Moss as unreadable, and the spoken briefing and Ask say one more", async () => {
    const [f] = kids(q1(), 4);
    expect(f).toMatchObject({ tone: "decision", confirmed: ["PER-ivy"], asked: [], not_sent: [], unreadable: ["PER-moss"] });
    expect(spoken(q1(), rules(4))).toContain(
      "For Sunday, only one person has accepted in Kids Ministry at the 9:00 AM service. Your Church rules ask for at least 4 confirmed. One more gave an answer Ozzie couldn't read.");
    expect((await asked(q1(), rules(4)))[0]).toBe(
      "Needs a decision: Kids Ministry at 9:00 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 4. Pending isn't counted, and Ozzie doesn't check ages. 1 more gave an answer Ozzie couldn't read.");
    // Worth a look when Moss could make up the rule: said once, as worth a look.
    expect(spoken(q1(), rules(2))).toContain("Your Church rules ask for at least 2 confirmed. One more gave an answer Ozzie couldn't read, so it's worth a look.");
    expect(spoken(q1(), rules(2))).not.toContain("for someone there");
  });

  it("Q5, Breeze: the finding keeps Ash as unreadable, never as waiting, and the spoken briefing and Ask say one more", async () => {
    const [f] = briefOf(q5(), BREEZE_RULES(3)).findings.filter(x => x.kind === "too-few-confirmed");
    expect(f).toMatchObject({ tone: "decision", confirmed: ["157803"], asked: [], not_sent: [], unreadable: ["157804"] });
    expect(f!.waiting).toBeUndefined();
    expect(spoken(q5(), BREEZE_RULES(3))).toContain(
      "only one person has accepted in Nursery at the 10:30 AM service. Your Church rules ask for at least 3 confirmed. One more gave an answer Ozzie couldn't read.");
    expect((await asked(q5(), BREEZE_RULES(3)))[0]).toBe(
      "Needs a decision: Nursery at 10:30 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 3. Pending isn't counted, and Ozzie doesn't check ages. 1 more gave an answer Ozzie couldn't read.");
  });

  it("a plain unreadable answer on a decision is said too, and two are counted", async () => {
    // b1KidsCapture: Ivy accepted, Fern not sent, Moss's answer couldn't be read. A rule of 3: a decision.
    const capture = b1KidsCapture({ assignments: b1KidsCapture().assignments.map(a => a.id === "ASN-moss" ? { ...a, status: "unknown" as const } : a) });
    const [f] = briefOf(capture, rules(3)).findings.filter(x => x.kind === "too-few-confirmed");
    expect(f).toMatchObject({ tone: "decision", not_sent: ["PER-fern"], unreadable: ["PER-moss"] });
    expect(spoken(capture, rules(3))).toContain("Your Church rules ask for at least 3 confirmed. One more hasn't answered yet. One more gave an answer Ozzie couldn't read.");
    expect((await asked(capture, rules(3)))[0]).toMatch(/ 1 more has a request not sent yet\. Pending isn't counted, and Ozzie doesn't check ages\. 1 more gave an answer Ozzie couldn't read\.$/u);
    const two = b1KidsCapture({ assignments: b1KidsCapture().assignments.map(a => a.id === "ASN-moss" || a.id === "ASN-fern" ? { ...a, status: "unknown" as const } : a) });
    expect(spoken(two, rules(4))).toContain("Your Church rules ask for at least 4 confirmed. 2 more gave an answer Ozzie couldn't read.");
    // No one unreadable: no such field, so every other finding is exactly as before.
    expect(kids(plan(EACH), 2).some(x => "unreadable" in x)).toBe(false);
  });

  it("no one accepted and no one said before it: \"N people\" couldn't be read, never \"N more\" (issue 59)", async () => {
    const unknown = (ids: string[]) => b1KidsCapture({ assignments: b1KidsCapture().assignments.map(a => ids.includes(a.id) ? { ...a, status: "unknown" as const } : a) });
    const all = unknown(["ASN-ivy", "ASN-ivy2", "ASN-moss", "ASN-fern"]);
    expect(spoken(all, rules(2))).toContain("Your Church rules ask for at least 2 confirmed. 3 people gave an answer Ozzie couldn't read, so it's worth a look.");
    expect((await asked(all, rules(2)))[0]).toMatch(/ has no confirmed people, and your Church rules ask for at least 2\. Pending isn't counted, and Ozzie doesn't check ages\. 3 people gave an answer Ozzie couldn't read\.$/u);
    // Moss asked and Fern not sent are said first: then "one more".
    const ivy = unknown(["ASN-ivy", "ASN-ivy2"]);
    expect(spoken(ivy, rules(3))).toContain("Your Church rules ask for at least 3 confirmed. 2 more haven't answered yet. One more gave an answer Ozzie couldn't read.");
    expect((await asked(ivy, rules(3)))[0]).toMatch(/ has no confirmed people, and your Church rules ask for at least 3\. 1 more is asked with no answer yet\. 1 more has a request not sent yet\. Pending isn't counted, and Ozzie doesn't check ages\. 1 more gave an answer Ozzie couldn't read\.$/u);
    const b = breezeKidsCapture();
    const breeze = breezeKidsCapture({ assignments: b.assignments.map(a => ["71003", "71004"].includes(a.id) ? { ...a, status: "unknown" as const } : a) });
    expect(spoken(breeze, BREEZE_RULES(2))).toContain("Your Church rules ask for at least 2 confirmed. 2 people gave an answer Ozzie couldn't read, so it's worth a look.");
    expect((await asked(breeze, BREEZE_RULES(2)))[0]).toMatch(/ has no confirmed people, and your Church rules ask for at least 2\. Pending isn't counted, and Ozzie doesn't check ages\. 2 people gave an answer Ozzie couldn't read\.$/u);
    const one = breezeKidsCapture({ assignments: b.assignments.filter(a => a.id !== "71004").map(a => a.id === "71003" ? { ...a, status: "unknown" as const } : a) });
    expect(spoken(one, BREEZE_RULES(3))).toContain("Your Church rules ask for at least 3 confirmed. One person gave an answer Ozzie couldn't read.");
  });

  it("a correction stops hiding the finding once who couldn't be read changes", () => {
    const [f] = kids(q1(), 4);
    const moved = q1();
    // Rue's answer couldn't be read in place of Moss's, and Moss is off the team: only who couldn't be read changed.
    moved.assignments = moved.assignments.filter(a => a.id !== "ASN-moss").map(a => a.id === "ASN-moss2" ? { ...a, person_id: "PER-rue" } : a);
    expect(kids(moved, 4)[0]).toMatchObject({ tone: "decision", confirmed: ["PER-ivy"], asked: [], not_sent: [], unreadable: ["PER-rue"] });
    expect(briefTarget(kids(moved, 4)[0]!, "PLA0000nov22").facts).not.toBe(briefTarget(f!, "PLA0000nov22").facts);
  });
});

// Third review of issue 50 (Medium): the rows a model reads never state a false 0. Where someone's answer couldn't be
// read (or Breeze doesn't say whether a request was sent), how many were asked or not sent isn't known, and is said so.
describe("what a model reads about a kids count with an answer Ozzie couldn't read", () => {
  /** B1 Church, both roles at 9:00: Ivy accepted; Moss was asked on Nursery and couldn't be read on Preschool. */
  const q1 = () => {
    const capture = plan({ "POS-nursery": NINE, "POS-pre": NINE });
    capture.assignments = [
      ...capture.assignments.filter(a => a.position_id !== "POS-nursery" && a.position_id !== "POS-pre"),
      { id: "ASN-ivy", position_id: "POS-nursery", person_id: "PER-ivy", status: "accepted", asked: true },
      { id: "ASN-moss", position_id: "POS-nursery", person_id: "PER-moss", status: "unconfirmed", asked: true },
      { id: "ASN-moss2", position_id: "POS-pre", person_id: "PER-moss", status: "unknown", asked: null },
    ];
    return capture;
  };
  /** Breeze: Wren accepted on Nursery; Ash hasn't answered on it and couldn't be read on a second Nursery role. */
  const q5 = () => {
    const base = breezeKidsCapture();
    return breezeKidsCapture({
      positions: [...base.positions, { id: "9631", team_id: null, needed: 1 }], labels: { ...base.labels, "position:9631": "Nursery" },
      assignments: [...base.assignments, { id: "71005", position_id: "9631", person_id: "157804", status: "unknown", asked: null }],
    });
  };
  const breezeRules = (min: number) => withSystemKids(NONE, "breeze:juniperstreet", "nursery", min, "Nursery");
  function dataOf(capture: SystemCapture, r: SundayRules): HarnessData {
    const b = buildSystemBrief(capture, { confirmedZone: capture.church.time_zone, systemKids: r.systemKids! }, NOW);
    if (!b.ok) throw new Error(b.reason);
    return { capture: systemHarnessCapture(capture, false), brief: b.brief, operations: null, decisions: [], rules: r, attention: null,
      granted: ["services"], mode: "live", connected: false, source: SYSTEMS[capture.system].name, kids: kidsMarked(capture, r) };
  }
  async function overviewRow(data: HarnessData) {
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
    const env = await tools.run("sunday.overview", {}, new AbortController().signal);
    expect(envelopeProblems(env)).toEqual([]);
    return (env.payload as { findings: Record<string, unknown>[] }).findings.find(f => f["kind"] === "fewer confirmed than the church rules ask")!;
  }
  /** The kids line of the Ask fact sheet (ask.ts `buildAskContext`), as prepareAgentQuestion builds it. */
  const askLine = (data: HarnessData) => askFacts(data).find(l => / \| A \| /u.test(l))!;

  it("B1 Church (Q1): asked and not sent are not known, never 0", async () => {
    const data = dataOf(q1(), rules(4));
    expect(await overviewRow(data)).toMatchObject({ tone: "needs a decision", confirmed: 1, needed: 4, asked_no_answer: "not known", request_not_sent: "not known" });
    expect(askLine(data)).toMatch(/ \| A \| \[Role \d+\] \| [^|]+ \| 1 \| 4 \| \? \| \?$/u);
    // Ask on this Mac still says what it knows, from the finding: no one asked or unsent here, and one unreadable.
    expect((await localAsk(data))[0]).toBe(
      "Needs a decision: Kids Ministry at 9:00 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 4. Pending isn't counted, and Ozzie doesn't check ages. 1 more gave an answer Ozzie couldn't read.");
  });

  it("Breeze (Q5), and Breeze's own not-answered people: not known, never 0", async () => {
    const data = dataOf(q5(), breezeRules(3));
    expect(await overviewRow(data)).toMatchObject({ tone: "needs a decision", confirmed: 1, needed: 3, asked_no_answer: "not known", request_not_sent: "not known" });
    expect(askLine(data)).toMatch(/ \| 1 \| 3 \| \? \| \?$/u);
    // Ash only not answered (no unreadable answer): Breeze doesn't say whether the request was sent, in the fact sheet too.
    expect(askLine(dataOf(breezeKidsCapture(), breezeRules(2)))).toMatch(/ \| 1 \| 2 \| \? \| \?$/u);
  });

  it("with no unreadable answer, B1 Church's rows give the counts as before", async () => {
    // b1KidsCapture: Ivy accepted, Moss asked, Fern not sent.
    const data = dataOf(b1KidsCapture(), rules(2));
    expect(await overviewRow(data)).toMatchObject({ asked_no_answer: 1, request_not_sent: 1 });
    expect(askLine(data)).toMatch(/ \| 1 \| 2 \| 1 \| 1$/u);
    // A plain unreadable answer beside someone not sent: not known to a model; on this Mac the counts the finding holds.
    const plain = b1KidsCapture({ assignments: b1KidsCapture().assignments.map(a => a.id === "ASN-moss" ? { ...a, status: "unknown" as const } : a) });
    const unread = dataOf(plain, rules(3));
    expect(await overviewRow(unread)).toMatchObject({ asked_no_answer: "not known", request_not_sent: "not known" });
    expect(askLine(unread)).toMatch(/ \| 1 \| 3 \| \? \| \?$/u);
    expect((await localAsk(unread))[0]).toBe(
      "Needs a decision: Kids Ministry at this service has 1 confirmed person, and your Church rules ask for at least 3. 1 more has a request not sent yet. Pending isn't counted, and Ozzie doesn't check ages. 1 more gave an answer Ozzie couldn't read.");
  });

  it("the overview row a model reads carries how many answers couldn't be read, a count and never a name (issue 61)", async () => {
    for (const [label, data, n] of [["B1 Church (Q1)", dataOf(q1(), rules(4)), 1], ["Breeze (Q5)", dataOf(q5(), breezeRules(3)), 1]] as const) {
      const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
      const overview = await tools.run("sunday.overview", {}, new AbortController().signal);
      expect(envelopeProblems(overview), label).toEqual([]);
      const row = (overview.payload as { findings: Record<string, unknown>[] }).findings.find(f => f["kind"] === "fewer confirmed than the church rules ask")!;
      expect(row, label).toMatchObject({ tone: "needs a decision", answer_unreadable: n, asked_no_answer: "not known", request_not_sent: "not known" });
      const said = JSON.stringify(overview);
      for (const name of Object.values(data.capture!.names)) expect(said, label).not.toContain(name);
      // An answer a model chose from that row says it too, as Ozzie says it on this Mac.
      const answer = composeAnswer(JSON.stringify({ answer: "facts", facts: [row["fact"]] }), [overview]);
      const shown = answer.paragraphs.map(t => answer.fill(restoreLabels(t, tools.session, { names: data.capture!.names, organization: data.capture!.organization, timeZone: data.brief!.time_zone })));
      expect(shown.join(" "), label).toMatch(/ has 1 confirmed person, and your Church rules ask for at least \d\. Pending isn't counted, and Ozzie doesn't check ages\. 1 more gave an answer Ozzie couldn't read\.$/u);
      for (const name of Object.values(data.capture!.names)) expect(shown.join(" "), label).not.toContain(name);
    }
    // No one unreadable: no such key, so the row is exactly as before.
    expect(await overviewRow(dataOf(b1KidsCapture(), rules(2)))).not.toHaveProperty("answer_unreadable");
    // Two unreadable and no one confirmed or said before them: "2 people", as the card and Ask on this Mac say it (issue 59).
    const b = breezeKidsCapture();
    const two = dataOf(breezeKidsCapture({ assignments: b.assignments.map(a => ["71003", "71004"].includes(a.id) ? { ...a, status: "unknown" as const } : a) }), breezeRules(2));
    const tools = new HarnessTools(two, new HarnessSession(), { now: () => NOW });
    const overview = await tools.run("sunday.overview", {}, new AbortController().signal);
    const row = (overview.payload as { findings: Record<string, unknown>[] }).findings.find(f => f["kind"] === "fewer confirmed than the church rules ask")!;
    expect(row).toMatchObject({ confirmed: 0, answer_unreadable: 2 });
    expect(composeAnswer(JSON.stringify({ answer: "facts", facts: [row["fact"]] }), [overview]).paragraphs.join(" "))
      .toMatch(/has no confirmed people, and your Church rules ask for at least 2\. Pending isn't counted, and Ozzie doesn't check ages\. 2 people gave an answer Ozzie couldn't read\.$/u);
  });

  it("the fact sheet's legend says ? where the count isn't known", () => {
    expect(ASK_SYSTEM).toContain("how many more are asked with no answer yet, how many more have a request not sent yet (? where it isn't known), and u if some confirmed people aren't placed at a time or an answer couldn't be read.");
  });

  async function localAsk(data: HarnessData) {
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
    const out = await kidsAnswer(tools, kidsQuestion("Are the kids covered?", data)!, new AbortController().signal);
    return out.paragraphs.map(t => out.fill(restoreLabels(t, tools.session, { names: data.capture!.names, organization: data.capture!.organization, timeZone: data.brief!.time_zone })));
  }
});

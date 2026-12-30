// Issue 46: B1 Church ties teams to a plan's times, so the native side can give a role its own time when its category
// serves at exactly one of them (b1.rs `role_times`). A role with its own time is checked and said at that time; a role
// without one is still checked against the plan's whole span and said by its day (issue 45). Fictional data only.
import { describe, expect, it } from "vitest";
import { buildSystemBrief } from "../../src/church-systems/brief.js";
import { systemCaptureToCoverage } from "../../src/church-systems/coverage.js";
import { systemHarnessCapture } from "../../src/church-systems/harness.js";
import { parseSystemCapture, SYSTEMS, type SystemCapture, type SystemPosition } from "../../src/church-systems/types.js";
import { evaluateCoverage } from "../../src/coverage.js";
import { briefTarget } from "../../src/finding-feedback.js";
import { HarnessSession } from "../../src/harness/session.js";
import { HarnessTools, type HarnessData } from "../../src/harness/tools.js";
import { buildSpokenBriefing } from "../../src/spoken-briefing.js";
import { blockoutTime, blockoutWhen, findingTime } from "../../src/sunday-brief.js";
import { composeAnswer } from "../../src/harness/compose.js";
import type { ToolEnvelope } from "../../src/harness/contract.js";
import { envelopeProblems } from "../../src/harness/fixed.js";
import { asJson, b1Capture, breezeCapture, NOW } from "./fixtures.js";
import { recordSystemCheck } from "../../src/church-systems/changes.js";
import { compareSundayCheck } from "../../src/sunday-changes.js";
import { applyDecisions, decide } from "../../src/sunday-decisions.js";
import { buildSundayBrief } from "../../src/sunday-brief.js";
import { nov22Capture, PEOPLE } from "../../src/fictional-sunday.js";

type Mutable = Record<string, unknown>;
const NINE = { starts_at: "2026-11-22T09:00:00-06:00", ends_at: "2026-11-22T10:30:00-06:00" };
const ELEVEN = { starts_at: "2026-11-22T11:00:00-06:00", ends_at: "2026-11-22T12:30:00-06:00" };
const SPAN = { starts_at: NINE.starts_at, ends_at: ELEVEN.ends_at };
/**
 * The fictional B1 plan with two start times (9:00 and 11:00, the service 9:00 AM to 12:30 PM): Vocals at 9:00, Greeter
 * at 11:00, and Guitar with no time of its own (its category is on both times, or on neither).
 */
const plan = (over: Partial<SystemCapture> = {}, times: Record<string, typeof NINE | undefined> = { "POS-vocals": NINE, "POS-greeter": ELEVEN }): SystemCapture => {
  const base = b1Capture(over);
  return {
    ...base, service: { ...base.service!, ends_at: SPAN.ends_at, times: 2 },
    positions: base.positions.map((p): SystemPosition => times[p.id] ? { ...p, time: { ...times[p.id]! } } : p),
  };
};
const RULES = (capture: SystemCapture) => ({ confirmedZone: capture.church.time_zone });
const built = (capture: SystemCapture) => {
  const b = buildSystemBrief(capture, RULES(capture), NOW);
  if (!b.ok) throw new Error(b.reason);
  return b.brief;
};
const covered = (capture: SystemCapture, confirmedZone: string | null = capture.church.time_zone) => {
  const mapped = systemCaptureToCoverage(capture, { sundayLeads: [], confirmedZone }, NOW);
  if (!mapped.ok) throw new Error(mapped.reason);
  return { mapped, result: evaluateCoverage(mapped.input) };
};
const candidate = (capture: SystemCapture, position: string, person: string) =>
  covered(capture).result.positions.find(p => p.position_id === position)!.candidates.find(c => c.person_id === person)!;

describe("a role's own time in the capture", () => {
  it("is kept when sent and may be left out", () => {
    const parsed = parseSystemCapture(asJson(plan()));
    expect(parsed.ok && parsed.capture.positions).toEqual([
      { id: "POS-vocals", team_id: "GRP-worship", needed: 2, time: NINE },
      { id: "POS-guitar", team_id: "GRP-worship", needed: 1 },
      { id: "POS-greeter", team_id: "GRP-hosp", needed: 2, time: ELEVEN },
    ]);
    const without = parseSystemCapture(asJson(plan({}, {})));
    expect(without.ok && without.capture.positions.some(p => "time" in p)).toBe(false);
  });
  it.each<[string, unknown]>([
    ["shape", null], ["shape", "2026-11-22T09:00:00-06:00"], ["shape", { starts_at: NINE.starts_at }], ["shape", { ...NINE, name: "x" }], ["shape", [NINE]],
    ["time", { starts_at: NINE.starts_at, ends_at: null }], ["time", { starts_at: "9:00", ends_at: NINE.ends_at }],
    ["time", { starts_at: NINE.ends_at, ends_at: NINE.starts_at }], ["time", { starts_at: NINE.starts_at, ends_at: NINE.starts_at }],
    // Outside the service (9:00 AM to 12:30 PM), by a second at either end.
    ["time", { starts_at: "2026-11-22T08:59:59-06:00", ends_at: NINE.ends_at }], ["time", { starts_at: ELEVEN.starts_at, ends_at: "2026-11-22T12:30:01-06:00" }],
  ])("refuses (%s) a role time of %j", (reason, time) => {
    const value = asJson(plan()) as Mutable;
    ((value["positions"] as Mutable[])[0]!)["time"] = time;
    expect(parseSystemCapture(value)).toEqual({ ok: false, reason });
  });
  it("is refused where no role can have one: one start time, no count, a service with no end, or another system", () => {
    for (const times of [1, undefined]) {
      const value = asJson(plan()) as Mutable;
      if (times === undefined) delete (value["service"] as Mutable)["times"]; else (value["service"] as Mutable)["times"] = times;
      expect(parseSystemCapture(value), String(times)).toEqual({ ok: false, reason: "time" });
    }
    const endless = asJson(plan()) as Mutable;
    (endless["service"] as Mutable)["ends_at"] = null;
    expect(parseSystemCapture(endless)).toEqual({ ok: false, reason: "time" });
    const breeze = asJson(breezeCapture()) as Mutable;
    const service = breeze["service"] as { starts_at: string };
    ((breeze["positions"] as Mutable[])[0]!)["time"] = { starts_at: service.starts_at, ends_at: service.starts_at.replace("T00:", "T01:") };
    expect(parseSystemCapture(breeze).ok).toBe(false);
  });
  it("still refuses any other extra field on a role", () => {
    const value = asJson(plan()) as Mutable;
    ((value["positions"] as Mutable[])[1]!)["category"] = "Worship";
    expect(parseSystemCapture(value)).toEqual({ ok: false, reason: "shape" });
  });
});

describe("the check with a role's own time", () => {
  it("checks each role at its own time, and a role without one against the whole service", () => {
    const { mapped } = covered(plan());
    expect(mapped.input.positions.map(p => [p.position_id, p.interval])).toEqual([["POS-vocals", NINE], ["POS-guitar", SPAN], ["POS-greeter", ELEVEN]]);
    // Each answer is placed at its role's time.
    const times = mapped.input.positions.flatMap(p => p.assignments.value.map(a => [a.assignment_id, a.intervals, a.time_semantics]));
    expect(times).toEqual([["ASN-rowan", [NINE], "verified"], ["ASN-tamsin", [NINE], "verified"], ["ASN-lark", [ELEVEN], "verified"]]);
  });
  it("someone on another plan at 11:00 can help at 9:00, not at 11:00, and not on a role whose time isn't known", () => {
    // Bram (Worship) and Wren (Hospitality) each said yes to another plan from 11:00 to 12:00.
    const busy = ["PER-bram", "PER-wren"].map(person_id => ({ person_id, starts_at: "2026-11-22T11:00:00-06:00", ends_at: "2026-11-22T12:00:00-06:00", answer: "accepted" as const }));
    const capture = plan({ busy });
    expect(candidate(capture, "POS-vocals", "PER-bram").disposition).toBe("suggestion");
    expect(candidate(capture, "POS-guitar", "PER-bram")).toMatchObject({ disposition: "excluded", reasons: ["Confirmed overlapping serving assignment."] });
    expect(candidate(capture, "POS-greeter", "PER-wren")).toMatchObject({ disposition: "excluded", reasons: ["Confirmed overlapping serving assignment."] });
    // The other way round: busy at 9:00, free for the 11:00 role.
    const early = plan({ busy: busy.map(b => ({ ...b, starts_at: "2026-11-22T09:00:00-06:00", ends_at: "2026-11-22T10:00:00-06:00" })) });
    expect(candidate(early, "POS-vocals", "PER-bram").disposition).toBe("excluded");
    expect(candidate(early, "POS-greeter", "PER-wren").disposition).toBe("suggestion");
    // With no role times at all (issue 45), both are left out of everything, as before.
    const whole = plan({ busy }, {});
    expect(["POS-vocals", "POS-guitar"].map(p => candidate(whole, p, "PER-bram").disposition)).toEqual(["excluded", "excluded"]);
    expect(candidate(whole, "POS-greeter", "PER-wren").disposition).toBe("excluded");
  });
  it("one ending as the other starts is not an overlap", () => {
    const busy = [{ person_id: "PER-bram", starts_at: NINE.ends_at, ends_at: "2026-11-22T12:00:00-06:00", answer: "accepted" as const }];
    expect(candidate(plan({ busy }), "POS-vocals", "PER-bram").disposition).toBe("suggestion");
  });
  it("a blockout still leaves the person out whichever time the role is at: B1's blockouts are whole days", () => {
    const capture = plan();
    // Ember is blocked out for the weekend.
    for (const role of ["POS-vocals", "POS-guitar"]) expect(candidate(capture, role, "PER-ember"), role).toMatchObject({ disposition: "excluded" });
    // A blockout that only meets the 11:00 time (a system that placed one by the hour) would leave them free at 9:00.
    const late = plan({ blockouts: [{ person_id: "PER-ember", starts_at: "2026-11-22T10:45:00-06:00", ends_at: "2026-11-22T13:00:00-06:00" }] });
    expect(candidate(late, "POS-vocals", "PER-ember").disposition).toBe("suggestion");
    expect(candidate(late, "POS-guitar", "PER-ember").disposition).toBe("excluded");
  });
  it("finds the same needs and waiting answers as without role times", () => {
    // Apart from the line that says where a role's own time came from (below).
    const strip = (c: SystemCapture) => built(c).findings.map(f => ({ id: f.id, kind: f.kind, remaining: f.remaining ?? null, person: f.person_id ?? null,
      why: f.why.filter(w => !w.includes("category as needed")) }));
    expect(strip(plan())).toEqual(strip(plan({}, {})));
  });
  it("uses no role time while the church's zone waits to be confirmed", () => {
    const { mapped } = covered(plan(), null);
    expect(mapped.waiting_for_zone).toBe(true);
    expect(mapped.input.positions.map(p => p.interval)).toEqual([null, null, null]);
  });
});

describe("how a role with its own time is said", () => {
  it("names its own time on a role that needs people or is waiting for an answer, and none on a role without one", () => {
    const b = built(plan());
    const roles = Object.fromEntries(b.findings.filter(f => f.kind === "needs-people" || f.kind === "pending").map(f => [f.id, f.position?.interval ?? null]));
    expect(roles).toEqual({ "need:POS-vocals": NINE, "need:POS-guitar": null, "need:POS-greeter": ELEVEN, "pending:ASN-lark": ELEVEN });
    expect(findingTime(b.findings.find(f => f.id === "need:POS-greeter")!)).toBe(ELEVEN.starts_at);
    expect(findingTime(b.findings.find(f => f.id === "need:POS-guitar")!)).toBeNull();
    // The service's own line still names no one time: it has two.
    expect(b.times).toEqual([]);
    // The plan's whole span is never said as a role's time.
    expect(JSON.stringify(b.findings)).not.toContain(JSON.stringify(SPAN));
  });
  it("a blockout names the role's own time, or is during the service when any of the person's roles has none", () => {
    const rowan = [{ person_id: "PER-rowan", starts_at: "2026-11-21T00:00:00-06:00", ends_at: "2026-11-23T00:00:00-06:00" }];
    const own = built(plan({ blockouts: rowan })).findings.find(f => f.kind === "blockout")!;
    expect(own).toMatchObject({ person_id: "PER-rowan", serving: [{ name: "Vocals", status: "confirmed", interval: NINE }] });
    expect(own.position?.interval).toEqual(NINE);
    expect(blockoutTime(own)).toEqual(NINE);
    expect(blockoutWhen(own)).toBe("at that time");
    expect(() => briefTarget(own, "PLA0000nov22", "Sunday, November 22")).not.toThrow();
    // Rowan is also on Guitar, whose time isn't known: no one time is said for the blockout.
    const both = plan({ blockouts: rowan });
    both.assignments = [...both.assignments, { id: "ASN-rowan-guitar", position_id: "POS-guitar", person_id: "PER-rowan", status: "unconfirmed", asked: true }];
    const mixed = built(both).findings.find(f => f.kind === "blockout")!;
    expect(mixed.serving).toEqual([
      { name: "Guitar", team_id: "GRP-worship", status: "pending", interval: null },
      { name: "Vocals", team_id: "GRP-worship", status: "confirmed", interval: NINE },
    ]);
    expect(blockoutTime(mixed)).toBeNull();
    expect(blockoutWhen(mixed)).toBe("during the service");
    const spoken = buildSpokenBriefing({ attention: null, sunday: built(both) }, { timeZone: "America/Chicago" });
    expect(spoken.text).toContain("has a blockout in B1 Church during the service.");
    expect(spoken.text).not.toMatch(/at that time|at those times/u);
  });
  it("Ask is told each role's own time, and that a role without one isn't known", async () => {
    const capture = plan();
    capture.assignments = [...capture.assignments, { id: "ASN-wren-guitar", position_id: "POS-guitar", person_id: "PER-wren", status: "unconfirmed", asked: true }];
    const data: HarnessData = {
      capture: systemHarnessCapture(capture, false), brief: built(capture), operations: null, decisions: [],
      rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 }, attention: null, granted: ["services"], mode: "live", connected: false,
      source: SYSTEMS[capture.system].name };
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
    const pending = await tools.run("sunday.pending_requests", {}, new AbortController().signal);
    const rows = (pending.payload as { pending: Record<string, unknown>[] }).pending;
    const said = Object.fromEntries(rows.map(r => [JSON.stringify(r["time"]).includes("11:00") ? "greeter" : "guitar", r["time"]]));
    expect(said["guitar"]).toBe("not known");
    expect(JSON.stringify(said["greeter"])).toContain("11:00");
    // The plan's earliest time is never given as a role's.
    expect(JSON.stringify(pending)).not.toContain("T09:00");
  });
  it("Ask's answer says a blockout is during the service when one of the person's roles has no time of its own", () => {
    const overview: ToolEnvelope = { tool: "sunday.overview", source: "B1 Church", check_time: "2026-11-20T15:00:00Z", completeness: "complete",
      payload: { fact: "f1", mode: "live", sunday: "2026-11-22", reads: 9, reads_not_completed: 0, needs_a_decision: 0, worth_a_look: 1, findings: [
        { fact: "f2", kind: "scheduled with a blockout at this time", tone: "worth a look", person: "[Person 1]", serving: [
          { role: "[Role 1]", status: "pending", time: "not known" },
          { role: "[Role 2]", status: "confirmed", time: { starts_at: "2026-11-22T09:00-06:00", ends_at: "2026-11-22T10:30-06:00" } }] }] } };
    expect(envelopeProblems(overview)).toEqual([]);
    const said = composeAnswer('{"answer":"facts","facts":["f2"]}', [overview]).paragraphs.join(" ");
    expect(said).toContain("during the service.");
    expect(said).not.toMatch(/that time|those times/u);
  });
});

describe("review follow-ups", () => {
  it("a team lead's answer keeps its own role's time, and covers another role only where both times are known (L1, L-c)", () => {
    // Unreachable from the page today (buildSystemBrief passes no Sunday leads for B1 Church), so pinned on the mapping.
    const leads = (lead_position: string) => ({ sundayLeads: [{ team_id: "GRP-worship", lead_position }], confirmedZone: "America/Chicago" });
    const blocked = { blockouts: [{ person_id: "PER-rowan", starts_at: "2026-11-21T00:00:00-06:00", ends_at: "2026-11-23T00:00:00-06:00" }] };
    // A second Worship role at 11:00, Bass, beside Vocals at 9:00 and Guitar with no time of its own.
    const withBass = (times?: Record<string, typeof NINE | undefined>) => {
      const c = plan(blocked, times);
      c.positions = [...c.positions, { id: "POS-bass", team_id: "GRP-worship", needed: 1, ...(times ? {} : { time: { ...ELEVEN } }) }];
      c.labels = { ...c.labels, "position:POS-bass": "Bass" };
      return c;
    };
    const ROLES = ["POS-vocals", "POS-guitar", "POS-bass"];
    const check = (capture: SystemCapture, lead_position: string) => {
      const mapped = systemCaptureToCoverage(capture, leads(lead_position), NOW);
      if (!mapped.ok) throw new Error(mapped.reason);
      const result = evaluateCoverage(mapped.input);
      return {
        placed: ROLES.map(role => {
          const a = mapped.input.positions.find(p => p.position_id === role)!.assignments.value.find(x => x.assignment_id === "ASN-rowan")!;
          return [a.intervals, a.time_semantics];
        }),
        leads: ROLES.map(role => result.positions.find(p => p.position_id === role)!.lead),
        blockouts: result.positions.flatMap(p => p.scheduled_blockouts.filter(b => b.assignment_id === "ASN-rowan").map(b => [p.position_id, b.interval])),
        unverified: result.issues.filter(i => i.code === "lead-unverified").map(i => i.position_id),
      };
    };

    // The lead role, Vocals, at 9:00. Its answer is at 9:00 on Bass (11:00): both times known, so the lead isn't there.
    // On Guitar, whose own time isn't known, whether the lead serves when Guitar does isn't known: unverified, never
    // "missing".
    const vocals = check(withBass(), "Vocals");
    expect(vocals.placed).toEqual([[[NINE], "verified"], [[], "unverified"], [[NINE], "verified"]]);
    expect(vocals.leads).toEqual(["confirmed", "unverified", "missing"]);
    expect(vocals.unverified).toEqual(["POS-guitar"]);
    // Rowan's blockout is said at Vocals' 9:00, never Bass's 11:00; on Guitar the answer's time there isn't placed.
    expect(vocals.blockouts).toEqual([["POS-vocals", NINE], ["POS-bass", NINE]]);

    // The lead role is Guitar, with no time of its own: on Vocals (9:00) and Bass (11:00) it isn't known either.
    const onGuitar = withBass();
    onGuitar.assignments = onGuitar.assignments.map(a => a.id === "ASN-rowan" ? { ...a, position_id: "POS-guitar" } : a);
    const guitar = check(onGuitar, "Guitar");
    expect(guitar.placed).toEqual([[[], "unverified"], [[SPAN], "verified"], [[], "unverified"]]);
    expect(guitar.leads).toEqual(["unverified", "confirmed", "unverified"]);

    // With no role times, the lead covers every role of the team over the one service, as before.
    expect(check(withBass({}), "Vocals").leads).toEqual(["confirmed", "confirmed", "confirmed"]);
  });
  it("a 'This isn't right' on a blockout is asked again once the role gains a time: its facts changed (L2)", () => {
    const rowan = [{ person_id: "PER-rowan", starts_at: "2026-11-21T00:00:00-06:00", ends_at: "2026-11-23T00:00:00-06:00" }];
    const target = (c: SystemCapture) => briefTarget(built(c).findings.find(f => f.kind === "blockout")!, "PLA0000nov22", "Sunday, November 22");
    const before = target(plan({ blockouts: rowan }, {})), after = target(plan({ blockouts: rowan }));
    expect(JSON.stringify(after)).not.toBe(JSON.stringify(before));
  });
});

// Review of 2026-11-30, L3: a card says where a role's own time came from, in Why I flagged this. Never the category's
// name (it never leaves native code) or any other text from B1 Church: "this role's category" stands for it. Never
// "team", which on the same card is the role's volunteer group (review of e0563cb6, L-a).
describe("where a role's own time came from", () => {
  const ROWAN = [{ person_id: "PER-rowan", starts_at: "2026-11-21T00:00:00-06:00", ends_at: "2026-11-23T00:00:00-06:00" }];
  const SOURCE = /category as needed/u;
  const sources = (c: SystemCapture) => Object.fromEntries(built(c).findings.map(f => [f.id, f.why.filter(w => SOURCE.test(w))]));

  it("says it once on each card of a role with its own time, on the church's clock, and nowhere else", () => {
    expect(sources(plan())).toEqual({
      "need:POS-vocals": ["The 9:00 AM service time is the only one in B1 Church that lists this role's category as needed."],
      "need:POS-guitar": [],
      "need:POS-greeter": ["The 11:00 AM service time is the only one in B1 Church that lists this role's category as needed."],
      "pending:ASN-lark": ["The 11:00 AM service time is the only one in B1 Church that lists this role's category as needed."],
    });
    // Never "team": the needs card's other line names the role's volunteer group so.
    const vocals = built(plan()).findings.find(f => f.id === "need:POS-vocals")!;
    expect(vocals.why.filter(w => /team/u.test(w))).toEqual(["People are listed from this role's team in B1 Church, checked against their blockouts and other plans. They are not ranked."]);
    // Last, after the lines that were there before.
    expect(built(plan()).findings.find(f => f.id === "need:POS-greeter")!.why.at(-1)).toMatch(SOURCE);
    // A church on Eastern time: its own clock (the same instant is 12:00 PM there), whatever this Mac's clock is.
    const eastern = plan();
    eastern.church = { ...eastern.church, time_zone: "America/New_York" };
    expect(sources(eastern)["need:POS-greeter"]).toEqual(["The 12:00 PM service time is the only one in B1 Church that lists this role's category as needed."]);
  });
  it("on a blockout: the one role's source, or one line for several roles", () => {
    const one = built(plan({ blockouts: ROWAN })).findings.find(f => f.kind === "blockout")!;
    expect(one.why).toEqual([
      "B1 Church has them saying yes for Vocals.",
      "B1 Church has a blockout for them over the service. A blockout is when someone has told B1 Church they'll be away.",
      "The 9:00 AM service time is the only one in B1 Church that lists this role's category as needed.",
      "B1 Church still counts them as scheduled, so the number still needed doesn't change, and Ozzie doesn't change it either.",
      "This is a schedule fact, not a judgment about anyone.",
    ]);
    // Rowan is also waiting to answer for Guitar, which has no time of its own.
    const both = plan({ blockouts: ROWAN });
    both.assignments = [...both.assignments, { id: "ASN-rowan-guitar", position_id: "POS-guitar", person_id: "PER-rowan", status: "unconfirmed", asked: true }];
    expect(built(both).findings.find(f => f.kind === "blockout")!.why.filter(w => SOURCE.test(w)))
      .toEqual(["For each role here with a time of its own, that service time is the only one in B1 Church that lists the role's category as needed."]);
    // Only on Guitar: no time of its own, so nothing to say where one came from.
    const guitar = plan({ blockouts: ROWAN });
    guitar.assignments = guitar.assignments.map(a => a.id === "ASN-rowan" ? { ...a, position_id: "POS-guitar" } : a);
    expect(built(guitar).findings.find(f => f.kind === "blockout")!.why.some(w => SOURCE.test(w))).toBe(false);
  });
  it("is never said without a role time: one start time, none known, or the zone still waiting", () => {
    for (const c of [b1Capture(), plan({}, {}), plan({ blockouts: ROWAN }, {})]) expect(JSON.stringify(built(c).findings)).not.toMatch(SOURCE);
    const waiting = buildSystemBrief(plan(), { confirmedZone: null }, NOW);
    expect(waiting.ok && JSON.stringify(waiting.brief)).not.toMatch(SOURCE);
  });
  it("carries no text from B1 Church: no role, team or plan name", () => {
    const lines = built(plan({ blockouts: ROWAN })).findings.flatMap(f => f.why.filter(w => SOURCE.test(w)));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) for (const text of Object.values(plan().labels)) expect(line, text).not.toContain(text);
  });
  it("is only on this Mac's page: none of Ask's Sunday tools carries it", async () => {
    const capture = plan({ blockouts: ROWAN });
    const data: HarnessData = {
      capture: systemHarnessCapture(capture, false), brief: built(capture), operations: null, decisions: [],
      rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 }, attention: null, granted: ["services"], mode: "live", connected: false,
      source: SYSTEMS[capture.system].name };
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
    const signal = new AbortController().signal;
    for (const tool of ["sunday.overview", "sunday.open_needs", "sunday.pending_requests"] as const) {
      const result = await tools.run(tool, {}, signal);
      expect(JSON.stringify(result), tool).not.toMatch(/category as needed|service time is the only one/u);
    }
  });
  it("Planning Center and Breeze findings are unchanged: no such line, and Planning Center's blockout wording as before", () => {
    expect(JSON.stringify(built(breezeCapture()).findings)).not.toMatch(SOURCE);
    const pc = nov22Capture();
    pc.reads.find(r => r.collection === "person_blockouts" && r.person_id === PEOPLE.greeterConfirmed)!.body = {
      data: [{ type: "Blockout", id: "b1", attributes: { repeat_frequency: "no_repeat", starts_at: "2026-11-22T05:00:00Z", ends_at: "2026-11-23T04:59:59Z" } }],
      meta: { count: 1, total_count: 1 } };
    const brief = buildSundayBrief(pc, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, NOW);
    expect(JSON.stringify(brief.findings)).not.toMatch(SOURCE);
    const away = brief.findings.find(f => f.kind === "blockout")!;
    expect(away.why[1]).toBe("Planning Center has a blockout for them that overlaps that time. A blockout is when someone has told Planning Center they'll be away.");
    expect(blockoutWhen(away)).toBe("at that time");
    // Two of Planning Center's serving times: "at those times", as before; the same time twice is "at that time".
    const LATE = { starts_at: "2026-11-22T17:00:00Z", ends_at: "2026-11-22T18:00:00Z" };
    const first = away.serving![0]!;
    expect(blockoutWhen({ serving: [first, { ...first, name: "Usher", interval: LATE }] })).toBe("at those times");
    expect(blockoutWhen({ serving: [first, { ...first, name: "Usher" }] })).toBe("at that time");
    const spoken = buildSpokenBriefing({ attention: null, sunday: brief }, { timeZone: "America/Chicago" });
    expect(spoken.text).toContain("has a blockout in Planning Center at that time.");
  });
});

describe("a role's own time elsewhere", () => {
  it("the spoken briefing says a role with its own time at that service, and one without by its day", () => {
    const text = buildSpokenBriefing({ attention: null, sunday: built(plan()) }, { timeZone: "America/Chicago" }).text;
    expect(text).toContain("Vocals still needs one more person at the 9:00 AM service.");
    expect(text).toContain("Guitar still needs one more person this Sunday.");
    expect(text).toContain("Greeter still needs one more person at the 11:00 AM service.");
    // Never the plan's whole span as one role's time.
    expect(text).not.toMatch(/Guitar still needs one more person at |12:30/u);
  });
  it("no spurious change between a check saved before role times and the next one with them", () => {
    // The check kept by an older Ozzie: the same plan, no role times, written as it saved it.
    const saved = parseSystemCapture(asJson(plan({}, {})));
    if (!saved.ok) throw new Error(saved.reason);
    const record = (c: SystemCapture) => recordSystemCheck(c, built(c));
    const options = { now: NOW, urgentWithinHours: 48 };
    const { memory } = compareSundayCheck(null, record(saved.capture), options);
    expect(compareSundayCheck(memory, record(plan()), options).changes).toEqual([]);
    // Who is scheduled and how is the same either way.
    expect(record(plan()).serving).toEqual(record(saved.capture).serving);
    // A decision made on the older check's card still holds on the new one: its facts are the same.
    const before = built(saved.capture).findings.find(f => f.id === "need:POS-greeter")!;
    const decision = decide(before, "covered-outside", "Asked at the door", NOW);
    const view = applyDecisions(built(plan()), [decision]);
    expect(view.items.find(i => i.finding.id === "need:POS-greeter")).toMatchObject({ state: "resolved", changes: [] });
  });
});

describe("a role B1 gives no time of its own, when what changed is told (Codex review 23, #2)", () => {
  // Guitar has none; Greeter's 11:00 is Greeter's alone. The plan starts at 9:00.
  const at = (guitar: string | null, needed: number, now: string, times?: Record<string, typeof NINE | undefined>) => {
    const base = plan({ started_at: now, completed_at: now }, times ?? { "POS-greeter": ELEVEN });
    const c = { ...base, reads: base.reads.map(r => ({ ...r, checked_at: now })), positions: base.positions.map(p => p.id === "POS-guitar" ? { ...p, needed } : p),
      assignments: [...base.assignments.filter(a => a.position_id !== "POS-guitar"), ...(guitar ? [{ id: "ASN-guitar", position_id: "POS-guitar", person_id: "PER-rowan", status: guitar as "accepted", asked: true }] : [])] };
    const b = buildSystemBrief(c, RULES(c), now);
    if (!b.ok) throw new Error(b.reason);
    return recordSystemCheck(c, b.brief);
  };
  const told = (now: string, hours: number, after: string | null, times?: Record<string, typeof NINE | undefined>) => {
    const options = { now, urgentWithinHours: hours }, first = compareSundayCheck(null, at("accepted", 1, now, times), options);
    return compareSundayCheck(first.memory, at(after, 1, now, times), options).changes.map(c => [c.kind, c.urgency, c.service_starts_at]);
  };
  it("is as urgent as the plan's start makes it, and says no other role's time", () => {
    for (const after of ["declined", null]) {
      const kind = after ? "confirmed-declined" : "confirmed-removed";
      // 8:30, half an hour before the plan starts; Greeter's own time is two and a half hours away.
      expect(told("2026-11-22T14:30:00Z", 1, after)).toEqual([[kind, "urgent", NINE.starts_at], ["need-opened", "urgent", NINE.starts_at]]);
      // Outside the window neither is urgent, and no time is said; nor once the plan has started.
      expect(told("2026-11-22T12:00:00Z", 1, after)).toEqual([[kind, "attention", NINE.starts_at], ["need-opened", "attention", NINE.starts_at]]);
      expect(told("2026-11-22T16:30:00Z", 1, after)).toEqual([[kind, "attention", NINE.starts_at], ["need-opened", "attention", NINE.starts_at]]);
    }
  });
  it("is said the same whatever times the others have", () => {
    for (const times of [{ "POS-greeter": ELEVEN }, { "POS-vocals": NINE, "POS-greeter": ELEVEN }, { "POS-vocals": ELEVEN, "POS-greeter": ELEVEN }])
      expect(told("2026-11-22T14:30:00Z", 1, "declined", times)).toEqual([["confirmed-declined", "urgent", NINE.starts_at], ["need-opened", "urgent", NINE.starts_at]]);
  });
});

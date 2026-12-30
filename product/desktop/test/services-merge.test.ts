// Every service watched, counted as one (owner decision 2026-11-19): the count across services is each service's own count
// added up, two services' findings and decisions never meet, and a church with one service sees the very same brief.
// Fixed fictional data.
import { describe, expect, it } from "vitest";
import { alsoOperations, askServices, findingServices, fromPartKey, goneKey, goneWith, heldWith, MANY_SERVICES, mergeDecisions, mergedNames, mergeParts, partKey, teamServices, ownWord, servicesHeld } from "../src/services-merge.js";
import { namedByTimeOnly } from "../../../core/src/service-names.js";
import { coveredBy, LocalNames } from "../../../core/src/harness/tools.js";
import { buildSundayBrief, sundayShownCount } from "../../../core/src/sunday-brief.js";
import { applyDecisions, decide } from "../../../core/src/sunday-decisions.js";
import { nov22Capture, PEOPLE, TEAMS } from "../../../core/src/fictional-sunday.js";
import { anyoneAcross, forModels, NONE_FOR_ANYONE } from "../../../core/src/kids-rules.js";
import { wednesdayCapture } from "../../../core/test/fixtures/service-days/wednesday.js";
import { HarnessSession, restoreLabels } from "../../../core/src/harness/session.js";
import { skippedKeys } from "../src/phone-skips.js";
import { shownPrint } from "../src/check-digest.js";

const rules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const sunday = nov22Capture(), wednesday = { ...wednesdayCapture(), service_type_id: "1700", plan_id: "94000001" };
const main = buildSundayBrief(sunday, rules, sunday.completed_at);
const other = buildSundayBrief(wednesday, rules, wednesday.completed_at);
const count = (b: typeof main, d: Parameters<typeof applyDecisions>[1] = []) => sundayShownCount(applyDecisions(b, d), null);

describe("every service watched, as one count", () => {
  it("with one service, the very same brief and decisions", () => {
    const one = { brief: main, decisions: [] };
    expect(mergeParts(one, [])).toBe(one);
  });

  it("adds each service's own count, the leader's decisions for each applied to it alone", () => {
    const greeter = other.findings.find(f => f.kind === "needs-people" && f.position!.name === "Greeter")!;
    const decided = [decide(greeter, "covered-outside", "Asked my neighbour", sunday.completed_at)];
    const m = mergeParts({ brief: main, decisions: [] }, [{ plan_id: "94000001", brief: other, decisions: decided }]);
    const all = count(m.brief, m.decisions);
    expect(all.decisions).toBe(count(main).decisions + count(other, decided).decisions);
    expect(all.looks).toBe(count(main).looks + count(other, decided).looks);
    // The Wednesday Greeter is resolved by the leader; the Sunday Greeter, with the same team and name, is still open.
    expect(count(other, decided).decisions).toBe(count(other).decisions - 1);
    expect(all.decisions).toBe(count(main).decisions + count(other).decisions - 1);
  });

  it("keeps each service's findings apart: the first service's keys unchanged, the other's its own", () => {
    const m = mergeParts({ brief: main, decisions: [] }, [{ plan_id: "94000001", brief: other, decisions: [] }]);
    expect(m.brief.findings.slice(0, main.findings.length)).toEqual(main.findings);
    const keys = m.brief.findings.map(f => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    const theirs = m.brief.findings.slice(main.findings.length);
    expect(theirs.map(f => fromPartKey(f.key))).toEqual(other.findings.map(f => ({ plan_id: "94000001", key: f.key })));
    expect(fromPartKey(main.findings[0]!.key)).toBeNull();
    expect(fromPartKey(partKey("94000001", "x"))).toEqual({ plan_id: "94000001", key: "x" });
    expect(m.brief.sources.reads).toBe(main.sources.reads + other.sources.reads);
    // The first service's plan stays the brief's own; the day is every service's, so no one day is said for all (review M7).
    expect(m.brief.plan).toBe(main.plan);
    expect(m.brief.day).toBe(MANY_SERVICES);
    expect(MANY_SERVICES).toMatchObject({ day: "your services", thisOne: "your services", date: null });
    // The decisions across services are the first service's own list when no other service has any part.
    const own: never[] = [];
    expect(mergeDecisions(own, [])).toBe(own);
  });

  it("a first service that doesn't count leaves only the others', under the same keys, and never a check with nothing in it (issues 227 and 229)", () => {
    const parts = [{ plan_id: "94000001", brief: other, decisions: [] }];
    const m = mergeParts(null, parts)!;
    expect(count(m.brief, m.decisions)).toEqual(count(other));
    expect(m.brief.findings.map(f => fromPartKey(f.key))).toEqual(other.findings.map(f => ({ plan_id: "94000001", key: f.key })));
    // The first service's reads, status and check time aren't in it, and the other's are.
    expect(m.brief.sources).toEqual(other.sources);
    expect(m.brief.status).toBe(other.status);
    expect(m.brief.checked_at).toBe(other.checked_at);
    expect(m.brief.positions).toEqual(other.positions);
    expect(m.brief.not_checked).toEqual([...new Set(other.not_checked)]);
    // Read in part or out of date is still said of the other's.
    const part = mergeParts(null, [{ ...parts[0]!, brief: { ...other, partial: true, stale: true } }])!.brief;
    expect(part).toMatchObject({ partial: true, stale: true });
    // None counts: no check at all, never an empty one that would read as covered.
    expect(mergeParts(null, [])).toBeNull();
    // Its own day while it is the only one counted ("Nothing on Wednesday needs a decision."); every service's with two.
    expect(m.brief.day).toEqual(other.day);
    expect(other.day!.day).toBe("Wednesday");
    expect(mergeParts(null, [...parts, { ...parts[0]!, plan_id: "94000002" }])!.brief.day).toBe(MANY_SERVICES);
  });

  it("one Planning Center has no next plan for is carried as such, so it is never an unread one (Codex review 11, #M3)", () => {
    const youth = { plan_id: "94000001", brief: other, name: "Youth Night" };
    const waiting = askServices(null, [youth], [{ name: "Sunday Morning", waiting: "waits", nothingNewer: true }])!;
    expect(waiting.services[1]).toEqual({ name: "Sunday Morning", read: false, waiting: "waits", nothingNewer: true });
    expect(coveredBy({ brief: other, services: waiting.services } as never, ["Sunday Morning", "Youth Night"])).toMatchObject({ unread: false, failed: other.sources.failed.length });
    // Its day passed, and whether there is a next plan not yet told: still one not read.
    const passed = askServices(null, [youth], [{ name: "Sunday Morning", waiting: "waits" }])!;
    expect(coveredBy({ brief: other, services: passed.services } as never, ["Sunday Morning", "Youth Night"])).toMatchObject({ unread: true, failed: other.sources.failed.length + 1 });
  });

  it("carries which reads of each service didn't complete, by their fixed names alone (Codex review 11, #H5)", () => {
    const short = { ...other, sources: { reads: other.sources.reads, failed: [{ collection: "person_blockouts", outcome: "timeout" }, { collection: "team_leaders", outcome: "denied" }, { collection: "person_blockouts", outcome: "truncated" }] } };
    const asked = askServices({ brief: main, name: "Sunday Morning" }, [{ plan_id: "94000001", brief: short, name: "Youth Night" }])!;
    expect(asked.services.map(s => [s.failed, s.failed_parts])).toEqual([[0, []], [3, ["person_blockouts", "team_leaders"]]]);
  });

  it("says \"for anyone on your kids teams\" only where every service's kids teams bear it out (Codex review 11, #M6)", () => {
    const kidsRules = { ...rules, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }] };
    // The same plan as two services': each with its nursery volunteer's check read, showing nothing or a current one.
    const checked = (data: unknown[], plan = sunday.plan_id) => buildSundayBrief({ ...sunday, plan_id: plan, reads: [...sunday.reads,
      { ...sunday.reads[0]!, collection: "people_background_checks", people_person_id: PEOPLE.nurseryConfirmed, outcome: "ok", body: { data, meta: { count: data.length, total_count: data.length } } }] } as typeof sunday, kidsRules, sunday.completed_at);
    const current = [{ type: "BackgroundCheck", id: "951", attributes: { status: "complete_clear", current: true, expires_on: null }, relationships: { person: { data: { type: "Person", id: PEOPLE.nurseryConfirmed } } } }];
    const none = checked([]), has = checked(current, "94000001");
    const claims = (b: typeof main) => b.findings.filter(f => f.kind === "background-check").map(f => f.why.includes(NONE_FOR_ANYONE));
    expect([claims(none), none.kids_checks_not_all_missing, claims(has), has.kids_checks_not_all_missing]).toEqual([[true], undefined, [], true]);
    const part = (brief: typeof main) => [{ plan_id: "94000001", brief, decisions: [] }];
    // Another service's volunteer has a current check: the finding stays, without what isn't true of every kids team.
    expect(claims(mergeParts({ brief: none, decisions: [] }, part(has))!.brief)).toEqual([false]);
    expect(claims(anyoneAcross([has, none])[1]!)).toEqual([false]);
    // None for anyone there either, or no one on a kids team there: said as before.
    expect(claims(mergeParts({ brief: none, decisions: [] }, part(checked([], "94000001")))!.brief)).toEqual([true, true]);
    expect(claims(mergeParts({ brief: none, decisions: [] }, part(other))!.brief)).toEqual([true]);
    // One service alone is its own.
    expect(anyoneAcross([none])[0]).toBe(none);
    // Never in what a model reads.
    expect(forModels(has).kids_checks_not_all_missing).toBeUndefined();
  });

  it("leaves a background card's skip and what was shown of it as they were, alone or beside another service (Codex review 11, #M6)", () => {
    const kidsRules = { sundayLeads: [], checkInAfterSundaysInARow: 3, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }] };
    const checked = (data: unknown[] | null, plan = sunday.plan_id) => buildSundayBrief({ ...sunday, plan_id: plan, reads: [...sunday.reads,
      { ...sunday.reads[0]!, collection: "people_background_checks", people_person_id: PEOPLE.nurseryConfirmed, ...(data === null ? { outcome: "timeout", body: undefined } : { outcome: "ok", body: { data, meta: { count: data.length, total_count: data.length } } }) }] } as typeof sunday, kidsRules, sunday.completed_at);
    const current = [{ type: "BackgroundCheck", id: "951", attributes: { status: "complete_clear", current: true, expires_on: null }, relationships: { person: { data: { type: "Person", id: PEOPLE.nurseryConfirmed } } } }];
    // What ac2f5629d printed for this check's card and for all it showed (computed with that commit's code).
    const WAS = { skip: "pksc98y1i4-2g5u898nqrt", shown: "24rs4iey2np" };
    const mine = checked([]), card = mine.findings.find(f => f.kind === "background-check")!;
    // (The print a skip was kept by then still holds the card.)
    const kept = (b: typeof main) => skippedKeys([{ church: "c", plan_id: mine.plan.id, plan_date: null, key: card.key, print: WAS.skip, at: "2026-11-20T15:05:00.000Z" }], "c", { ...b, findings: b.findings.filter(f => !f.key.startsWith('["service"')) }).has(card.key) ? WAS.skip : "comes back";
    const prints = (b: typeof main) => ({ skip: kept(b), shown: shownPrint(b, null) });
    const besides = { alone: [], "none there either": [checked([], "94000001")], "a current one there": [checked(current, "94000001")], "one not read there": [checked(null, "94000001")] };
    for (const [what, others] of Object.entries(besides)) {
      const [own] = anyoneAcross([mine, ...others]);
      expect(prints(own!), what).toEqual(WAS);
      const merged = others.length ? mergeParts({ brief: mine, decisions: [] }, others.map(brief => ({ plan_id: "94000001", brief, decisions: [] })))!.brief : own!;
      expect(kept(merged), what).toBe(WAS.skip);
      // The words still say only what every check bears out.
      expect(own!.findings.find(f => f.kind === "background-check")!.why.includes(NONE_FOR_ANYONE), what).toBe(what === "alone" || what === "none there either");
    }
  });

  it("a service that doesn't count is still watched by name: Ask knows it as one not read, and nothing found is said to be its (issue 229)", () => {
    const youth = { plan_id: "94000001", brief: other, name: "Youth Night" };
    const passedFirst = askServices(null, [youth], ["Sunday Morning"])!;
    expect(passedFirst.services.map(s => [s.name, s.read, s.first ?? false])).toEqual([["Youth Night", true, false], ["Sunday Morning", false, false]]);
    expect(new Set(Object.values(passedFirst.serviceOfFinding))).toEqual(new Set(["Youth Night"]));
    const passedOther = askServices({ brief: main, name: "Sunday Morning" }, [], ["Youth Night"])!;
    expect(passedOther.services.map(s => [s.name, s.read, s.first ?? false])).toEqual([["Sunday Morning", true, true], ["Youth Night", false, false]]);
    // One that has passed says it is waiting for its next plan, in place of "not read yet" (core ask.ts).
    expect(askServices(null, [youth], [{ name: " Sunday Morning ", waiting: "waits" }])!.services[1]).toEqual({ name: "Sunday Morning", read: false, waiting: "waits" });
    // Both: their names are still known, so neither is ever sent.
    expect(askServices(null, [], ["Sunday Morning", "Youth Night"])!.services.map(s => s.read)).toEqual([false, false]);
    expect(new Set(Object.values(findingServices(null, [youth], ["Sunday Morning"])!))).toEqual(new Set(["Youth Night"]));
    expect(alsoOperations(null, [youth], [], ["Sunday Morning"])).toEqual({ first: null, also: [{ plan_id: "94000001", service: "Youth Night", operations: null }] });
  });

  it("one known by name of two watched is still kept from being sent, and none is said by name on the page", () => {
    const youth = { plan_id: "94000001", brief: other, name: "Youth Night" };
    const asked = askServices({ brief: main, name: null }, [youth])!;
    expect(asked.services.map(s => [s.name, s.read])).toEqual([["Youth Night", true]]);
    expect(findingServices({ brief: main, name: null }, [youth])).toBeUndefined();
    expect(alsoOperations({ brief: main, name: null }, [youth], [])).toEqual({ first: null, also: [{ plan_id: "94000001", service: null, operations: null }] });
    expect(askServices({ brief: main, name: "Sunday Morning" }, [])).toBeUndefined();
    // Told twice, since names count only for a church that watches two; none with one, except beside the example.
    expect(servicesHeld([null, " Youth Night "], false)).toEqual(["Youth Night", "Youth Night"]);
    expect(servicesHeld(["Sunday Morning", "Youth Night"], false)).toEqual(["Sunday Morning", "Youth Night"]);
    expect(servicesHeld(["Sunday Morning"], false)).toEqual([]);
    expect(servicesHeld(["Sunday Morning"], true)).toEqual(["Sunday Morning", "Sunday Morning"]);
    expect(servicesHeld([null], true)).toEqual([]);
    // One renamed keeps both its names; a service with none learnt yet still counts as one of them.
    expect(servicesHeld([["Sunday Morning", "Sunday Gathering"], ["Youth Night"]], false)).toEqual(["Sunday Morning", "Sunday Gathering", "Youth Night"]);
    expect(servicesHeld([["Sunday Morning"], []], false)).toEqual(["Sunday Morning", "Sunday Morning"]);
    expect(["Nov 29, 2026", "9:00 AM Service", "Wednesdays", "Sunday Gathering"].map(ownWord)).toEqual([false, false, false, true]);
    // Kept in as a name unless it is nothing but one day, date or time (Codex review 2, H6): a day and a time are two (review 14, #1).
    expect(["Nov 29, 2026", "Sunday 9:30 AM", "December 6th", "9am", "C3", "Sunday Service", "9:00 AM Service", "Service", "Room 101", "101"].map(namedByTimeOnly)).toEqual([true, false, true, true, false, false, false, false, false, false]);
    // A currency sign is a sign too, alone or beside a day (Codex review 7, #4).
    expect(["£ Sunday", "£", "$ Sunday", "€ Sunday 9:30 AM"].map(namedByTimeOnly)).toEqual([false, false, false, false]);
  });

  it("holds of each other service the check just read and the one before it, never every plan it moved on from (Codex review 6, L2)", () => {
    const check = (plan: string, day: number, service = "1700") => ({ ...wednesday, plan_id: plan, service_type_id: service, completed_at: `2026-12-${String(day).padStart(2, "0")}T12:00:00Z` });
    let held: Record<string, typeof wednesday> = { other: check("other", 1, "1800") };
    for (let n = 1; n <= 6; n++) held = heldWith(held, check(`p${n}`, n), [`p${n}`, "other"]);
    expect(Object.keys(held).sort()).toEqual(["other", "p5", "p6"]);
    // One still watched stays, however old, and the same plan read again is one check.
    expect(Object.keys(heldWith(held, check("p7", 7), ["p7", "p5", "p6"])).sort()).toEqual(["other", "p5", "p6", "p7"]);
    expect(heldWith(held, check("p6", 9), ["p6"])["p6"]!.completed_at).toBe("2026-12-09T12:00:00Z");
  });

  it("keeps one list of names of each service's checks let go, never one more for every plan it moves on from (Codex review 7, #14)", () => {
    const check = (plan: string, service = "1700") => ({ ...wednesday, plan_id: plan, service_type_id: service });
    const roster = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(91000001 + i), `Fictional Person ${i + 1}`]));
    const names = (c: typeof wednesday) => new LocalNames(["Greeter", `Host ${c.plan_id}`], [{ kind: "room", id: "1", name: "Copper Loft" }], roster);
    let gone: ReadonlyMap<string, LocalNames> = new Map();
    for (let n = 1; n <= 10; n++) gone = goneWith(gone, [check(`p${n}`)], names);
    gone = goneWith(gone, [check("q1", "1800")], names);
    expect([...gone.keys()]).toEqual([goneKey(wednesday.organization, "1700"), goneKey(wednesday.organization, "1800")]);
    const youth = gone.get(goneKey(wednesday.organization, "1700"))!;
    expect(Object.keys(youth.people)).toHaveLength(9);
    expect(youth.places).toHaveLength(1);
    // Every name of every plan let go is still kept in.
    expect([...youth.roles].sort()).toEqual(["Greeter", ...Array.from({ length: 10 }, (_, i) => `Host p${i + 1}`)].sort());
  });

  it("knows every service's people by name on this Mac, the first service's names first", () => {
    const named = mergedNames(sunday, [{ ...wednesday, names: { ...wednesday.names, "999": "Quinn Example" } }]);
    expect(named.names["999"]).toBe("Quinn Example");
    expect(named.organization).toBe(sunday.organization);
    expect(named.reads).toBe(sunday.reads);
    expect(mergedNames(sunday, [])).toBe(sunday);
  });

  it("says a role with its service in an answer written on this Mac, only when more than one service is watched", () => {
    expect(teamServices({ brief: main, name: "Sunday Morning" }, [])).toBeUndefined();
    const teams = teamServices({ brief: main, name: "Sunday Morning" }, [{ brief: { ...other, positions: other.positions.map(p => ({ ...p, team_id: `w${p.team_id}` })) }, name: "Youth Night" }])!;
    const session = new HarnessSession();
    const team = main.positions.find(p => p.name === "Greeter")!.team_id;
    const label = session.role("Greeter", team), other_ = session.role("Greeter", `w${team}`);
    const roleService = (_name: string, t?: string) => t && Object.hasOwn(teams, t) ? teams[t]! : null;
    expect(restoreLabels(`${label} and ${other_}`, session, { names: {}, roleService })).toBe("Greeter (Sunday Morning) and Greeter (Youth Night)");
    expect(restoreLabels(label, session, { names: {} })).toBe("Greeter");
  });
});

describe("Ask's overview across services says each item's own date (coordinator's item, 2026-11-19)", () => {
  it("heads the answer with your services and gives every item its own service's date", async () => {
    const { HarnessTools } = await import("../../../core/src/harness/tools.js");
    const { composeAnswer } = await import("../../../core/src/harness/compose.js");
    const m = mergeParts({ brief: main, decisions: [] }, [{ plan_id: "94000001", brief: other, decisions: [] }]);
    const data = { capture: mergedNames(sunday, [wednesday]), brief: m.brief, operations: null, decisions: m.decisions, rules, attention: null,
      granted: ["services"] as ("services" | "operations")[], mode: "live" as const, connected: true };
    const session = new HarnessSession();
    const tools = new HarnessTools(data, session, { now: () => sunday.completed_at });
    const overview = await tools.run("sunday.overview", {}, new AbortController().signal, "t");
    const facts = [(overview.payload as { fact: string }).fact, ...((overview.payload as { findings: { fact: string }[] }).findings.map(f => f.fact))];
    const said = composeAnswer(JSON.stringify({ answer: "facts", facts: facts.slice(0, 24) }), [overview], m.brief.day!).paragraphs
      .map(p => restoreLabels(p, session, { names: data.capture.names, timeZone: m.brief.time_zone }));
    expect(said[0]).toMatch(/^For your services, \d+ things need a decision/u);
    // Each service's Greeter keeps its own date: neither is shortened to a time on "the" day.
    const greeters = said.filter(p => p.startsWith("Greeter"));
    expect(greeters.some(p => p.includes("November 22"))).toBe(true);
    expect(greeters.some(p => p.includes("November 25"))).toBe(true);
    for (const p of said) expect(p).not.toMatch(/Sunday|Wednesday/u);
  });
});

describe("what Ask is told of each service's reads (Codex review 12)", () => {
  it("carries whose list wasn't read, each once, and the rows no card shows by their service (Codex review 12, #7)", () => {
    const brief = buildSundayBrief(nov22Capture(), { sundayLeads: [], checkInAfterSundaysInARow: 3 }, "2026-11-20T15:05:00Z");
    const short = { ...brief, sources: { reads: 40, failed: [
      { collection: "team_position_assignments", outcome: "timeout", team_id: "7593350" }, { collection: "team_position_assignments", outcome: "failed", team_id: "7593350" },
      { collection: "person_schedules", outcome: "timeout", confirmed: false as const }, { collection: "team_leaders", outcome: "denied" }] },
      uncarded: { listed: [{ ...brief.findings[0]!, id: "pending:9" }], aside: [{ ...brief.findings[0]!, id: "pending:10" }] } };
    const asked = askServices({ brief: short, name: "Morning" }, [{ plan_id: "2", brief: short, name: "Evening" }])!;
    expect(asked.services[0]!.failed_parts).toEqual(expect.arrayContaining(["team_leaders", { collection: "team_position_assignments", team_id: "7593350" }, { collection: "person_schedules", confirmed: false }]));
    expect(asked.services[0]!.failed_parts).toHaveLength(3);
    expect(asked.serviceOfFinding["pending:9"]).toBe("Morning");
    expect(asked.serviceOfFinding["2:pending:10"]).toBe("Evening");
    const merged = mergeParts({ brief: short, decisions: [] }, [{ plan_id: "2", brief: short, decisions: [] } as never]).brief;
    expect(merged.uncarded!.listed.map(f => f.id)).toEqual(["pending:9", "2:pending:9"]);
    expect(merged.uncarded!.aside.map(f => f.id)).toEqual(["pending:10", "2:pending:10"]);
  });
});

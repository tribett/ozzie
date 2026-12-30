// A task about one watched service (owner request 2026-11-21; tools.ts `scope`): rooms, follow-ups and group meetings are
// the first service's, as its page shows them, so an overview or the open decisions added on this Mac hold them for the
// first service only (review B, F9); without a scope every result is the same as before. Fixed fictional data.
import { describe, expect, it } from "vitest";
import { CANT_TELL, composeAnswer, decisionsLeftOut, nothingFoundLimits } from "../../src/harness/compose.js";
import { Harness } from "../../src/harness/index.js";
import { HarnessSession, restoreLabels } from "../../src/harness/session.js";
import { HarnessTools, OVERVIEW_FOLLOW_UP, OVERVIEW_ROOM, type HarnessData } from "../../src/harness/tools.js";
import { TsLoop } from "../../src/harness/ts-loop.js";
import { TEAMS } from "../../src/fictional-sunday.js";
import { sundayOperations } from "../../src/operations-capture.js";
import { FRESH, harnessData, twoServices } from "./fixtures.js";

const signal = new AbortController().signal;
const FIRST = "Canary Weekend Service", SECOND = "Canary Youth Night";
const kinds = (payload: unknown) => ((payload as { findings: { kind: string }[] }).findings).map(f => f.kind);

describe("rooms, follow-ups and group meetings go with the first service", () => {
  const data = twoServices(harnessData({ mode: "live" }));
  const tools = () => new HarnessTools(data, new HarnessSession(), { now: () => FRESH });

  it("an overview for the first service holds them, one for another service doesn't, and an unscoped one is as before", async () => {
    const all = (await tools().run("sunday.overview", {}, signal)).payload;
    const first = (await tools().run("sunday.overview", {}, signal, "t", [FIRST])).payload;
    const second = (await tools().run("sunday.overview", {}, signal, "t", [SECOND])).payload;
    expect(kinds(all)).toContain(OVERVIEW_ROOM);
    expect(kinds(all)).toContain(OVERVIEW_FOLLOW_UP);
    expect(kinds(first).filter(k => k === OVERVIEW_ROOM || k === OVERVIEW_FOLLOW_UP)).toEqual(kinds(all).filter(k => k === OVERVIEW_ROOM || k === OVERVIEW_FOLLOW_UP));
    expect(kinds(second)).not.toContain(OVERVIEW_ROOM);
    expect(kinds(second)).not.toContain(OVERVIEW_FOLLOW_UP);
    // Unscoped, exactly as with no services known at all.
    const plain = { ...data };
    delete plain.services;
    delete plain.serviceOfTeam;
    const before = new HarnessTools(plain, new HarnessSession(), { now: () => FRESH });
    expect(JSON.stringify(all)).toBe(JSON.stringify((await before.run("sunday.overview", {}, signal)).payload));
  });

  it("the first service is the one marked first, never the one listed first", async () => {
    const reversed = { ...data, services: [...(data.services ?? [])].reverse() };
    const second = (await new HarnessTools(reversed, new HarnessSession(), { now: () => FRESH }).run("sunday.overview", {}, signal, "t", [SECOND])).payload;
    expect(kinds(second)).not.toContain(OVERVIEW_ROOM);
    const unmarked = { ...data, services: (data.services ?? []).map(s => ({ name: s.name, read: s.read })) };
    const first = (await new HarnessTools(unmarked, new HarnessSession(), { now: () => FRESH }).run("sunday.overview", {}, signal, "t", [FIRST])).payload;
    expect(kinds(first)).not.toContain(OVERVIEW_ROOM);
  });

  it("the open decisions added on this Mac hold rooms and follow-ups for the first service only", async () => {
    const t = tools();
    const first = await decisionsLeftOut(t, '{"answer":"not-covered"}', [], signal, undefined, [FIRST]);
    const second = await decisionsLeftOut(t, '{"answer":"not-covered"}', [], signal, undefined, [SECOND]);
    expect(first.evidence.map(e => e.tool)).toEqual(["sunday.overview", "rooms.conflicts", "followups.unowned"]);
    expect(second.evidence.map(e => e.tool)).toEqual(["sunday.overview"]);
  });

  it("a service whose day passes while its question runs is not read any more, never one with nothing open (Codex review 6, H4)", async () => {
    // At midnight its findings go, and the check left is the first service's.
    const passed = { ...data, brief: { ...data.brief!, findings: [] }, services: data.services!.filter(s => s.name === FIRST) };
    const t = () => new HarnessTools(passed, new HarnessSession(), { now: () => FRESH });
    await expect(t().run("sunday.overview", {}, signal, "t", [SECOND])).rejects.toMatchObject({ code: "unverified" });
    expect((await decisionsLeftOut(t(), '{"answer":"nothing-needs-a-decision"}', [], signal, { head: "Still open:", none: "None (fictional)." }, [SECOND])).paragraphs).toEqual([CANT_TELL]);
    expect((await t().run("sunday.overview", {}, signal, "t", [FIRST])).tool).toBe("sunday.overview");
  });
});

describe("two services of one name, matched the same way everywhere (Codex review 10, #H5)", () => {
  const base = harnessData({ mode: "live" });
  const free = Object.assign(sundayOperations(base.capture!, base.rules, { now: FRESH })!, { group_meetings: [] });
  const two = { ...twoServices(base), operations: free };
  // A third watched service whose name has the first's key, not read.
  const data = { ...two, services: [...two.services!, { name: FIRST.toUpperCase(), read: false }] };
  const tools = (of: HarnessData = data) => new HarnessTools(of, new HarnessSession(), { now: () => FRESH });

  it("one of them not read leaves a question about the name short, and no other question", async () => {
    const said = async (of: HarnessData, scope: string) => {
      const t = tools(of), groups = await t.run("groups.clashes", {}, signal, "t", [scope]), overview = await t.run("sunday.overview", {}, signal, "t", [scope]);
      return [(groups.payload as { status: string }).status, groups.completeness, (overview.payload as { reads_not_completed: number }).reads_not_completed,
        nothingFoundLimits(t, [scope]).unread.some(u => u.source === "Planning Center Services")];
    };
    expect(await said(two, FIRST)).toEqual(["no clash found", "complete", 0, false]);
    expect(await said(data, FIRST)).toEqual(["not fully checked", "partial", 1, true]);
    expect(await said(data, SECOND)).toEqual(await said(two, SECOND));
  });

  it("one read short by name leaves the name short, however it is written", () => {
    const short = { ...two, services: two.services!.map(s => s.name === FIRST ? { ...s, name: FIRST.toUpperCase(), short: true as const } : s) };
    expect(nothingFoundLimits(tools(short), [FIRST]).unread.some(u => u.source === "Planning Center Services")).toBe(true);
    expect(nothingFoundLimits(tools(short), [SECOND]).unread.some(u => u.source === "Planning Center Services")).toBe(false);
  });

  it("a role two of them have is listed once, under one label, never as two that restore to one name", async () => {
    const need = base.brief!.findings.find(f => f.kind === "needs-people")!;
    const other = { ...need, id: "need:other", key: "need:other", position: { ...need.position!, team_id: TEAMS.lyrics } };
    const rolesOf = async (second: string) => {
      const positions = [...base.brief!.positions, { ...base.brief!.positions.find(p => p.name === need.position!.name)!, team_id: TEAMS.lyrics }];
      const of: HarnessData = { ...base, brief: { ...base.brief!, positions, findings: [need, other] }, serviceOfTeam: { [need.position!.team_id]: FIRST, [TEAMS.lyrics]: second } };
      // The label a question naming the role gets: the name's, on no one team.
      const t = tools(of), help = await t.run("sunday.who_could_help", { role: t.session.role(need.position!.name) }, signal);
      return new Set((help.payload as { times: { role: string }[] }).times.map(x => x.role)).size;
    };
    expect(await rolesOf(SECOND)).toBe(2);
    expect(await rolesOf(FIRST.toUpperCase())).toBe(1);
  });

  it("a role only they have is restored with that service's name", () => {
    const need = base.brief!.findings.find(f => f.kind === "needs-people")!, name = need.position!.name;
    const position = { ...base.brief!.positions.find(p => p.name === name)!, team_id: "t2" };
    const said = (second: string) => {
      const h = new Harness({ workspace_id: "fictional", skills: new Map(), runtime: new TsLoop(), model: async () => { throw new Error("no model"); }, now: () => FRESH,
        data: { ...base, brief: { ...base.brief!, positions: [...base.brief!.positions, position] }, serviceOfTeam: { [need.position!.team_id]: FIRST, t2: second } } });
      return h.restore(h.tools.session.role(name));
    };
    expect(said(SECOND)).toBe(name);
    expect(said(FIRST.toUpperCase())).toContain(name);
    expect(said(FIRST.toUpperCase())).not.toBe(name);
  });
});

describe("an answer says what was read of the services it covers, from their own checks (Codex review 11)", () => {
  const base = harnessData({ mode: "live" }), two = twoServices(base);
  const LINE = "Blockouts for 1 scheduled person couldn't be checked for this service time.";
  const own = (more: Partial<NonNullable<HarnessData["services"]>[number]> = {}) => ({ read: true, reads: 20, failed: 0, stale: false, checked_at: base.brief!.checked_at,
    not_checked: ["Whether someone is willing to serve isn't something Planning Center records."], ...more });
  const services = [{ name: FIRST, first: true, ...own() }, { name: SECOND, ...own({ not_checked: [LINE] }) }];
  // Nothing open at either: no Greeter opening, no request waiting, no one to check in with.
  const clear: HarnessData = { ...two, services, brief: { ...two.brief!, findings: [], not_checked: [LINE], sources: { reads: 40, failed: [] },
    positions: two.brief!.positions.map(p => ({ ...p, remaining: 0 })) } };
  const unread = { name: FIRST.toUpperCase(), read: false };
  const waiting = { ...unread, waiting: "Ozzie is waiting for the next plan.", nothingNewer: true as const };
  const tools = (of: HarnessData) => new HarnessTools(of, new HarnessSession(), { now: () => FRESH });
  const run = async (of: HarnessData, tool: string, scope: string[] = []) => {
    const t = tools(of);
    const args = tool === "sunday.who_could_help" ? { role: t.session.role("Greeter") } : {};
    return t.run(tool, args, signal, "t", scope);
  };
  const said = async (of: HarnessData, tool: string, scope: string[] = []) => {
    const e = await run(of, tool, scope);
    return composeAnswer(JSON.stringify({ answer: "facts", facts: [(e.payload as { fact: string }).fact] }), [e]).paragraphs.join(" ");
  };

  it("never says a role has no open need where a service of the name isn't read, or was read in part (#H5)", async () => {
    expect((await run(clear, "sunday.who_could_help", [FIRST])).payload).toMatchObject({ open_need: "none in the last check" });
    for (const of of [{ ...clear, services: [...services, unread] },
      { ...clear, services: [{ name: FIRST, first: true, ...own({ failed: 1 }) }, services[1]!] }]) {
      expect((await run(of, "sunday.who_could_help", [FIRST])).payload).toMatchObject({ open_need: "not known" });
      expect(await said(of, "sunday.who_could_help", [FIRST])).toMatch(/^The check couldn't tell whether .+ needs anyone/u);
    }
    // Unscoped, with a service watched that isn't read.
    expect((await run({ ...clear, unread: true, services: [...services, { name: "Canary Midweek", read: false }] }, "sunday.who_could_help")).payload).toMatchObject({ open_need: "not known" });
  });

  it("never says no request is waiting or no check-in is suggested where a service isn't read (#H5)", async () => {
    const of = { ...clear, services: [...services, unread] };
    for (const tool of ["sunday.pending_requests", "sunday.rule_checkins"]) {
      expect(await said(clear, tool, [FIRST]), tool).toMatch(/shows 0 pending requests|0 people reached that/u);
      expect((await run(of, tool, [FIRST])).payload, tool).toMatchObject({ status: "not fully checked" });
      expect(await said(of, tool, [FIRST]), tool).toBe(CANT_TELL);
    }
  });

  it("takes a \"none\" away only for the reads it rests on: by name where the check gave them, by any one where it didn't (#H5)", async () => {
    const need = base.brief!.findings.find(f => f.kind === "needs-people" && f.position!.name === "Greeter")!;
    const nobody = { ...need, people: { suggestions: [], conflicts: [], unverified: [], left_out: [] } };
    // Nothing open and no one waiting; beside it, an opening with no one on the role's team list.
    const left = async (more: Partial<NonNullable<HarnessData["services"]>[number]>) => {
      const of = { ...clear, services: [{ name: FIRST, first: true, ...own(more) }, services[1]!] };
      const opening = { ...of, brief: { ...of.brief!, findings: [nobody], positions: base.brief!.positions } };
      return [["sunday.who_could_help", of], ["sunday.open_needs", of], ["sunday.pending_requests", of], ["sunday.rule_checkins", of], ["sunday.who_could_help", opening]] as const;
    };
    const unknown = async (more: Partial<NonNullable<HarnessData["services"]>[number]>, scope: string[] = [FIRST]) =>
      Promise.all((await left(more)).map(async ([tool, of]) => /^(?:The check couldn't tell whether .+|Ozzie can't tell from what it read\.$)/u.test(await said(of, tool, scope))));
    // [no open need, no role still needs people, 0 pending, 0 reached the weeks, "listed 0 people"]
    const read = (word: string) => unknown({ failed: 1, failed_parts: [word] });
    for (const word of ["person_blockouts", "team_leaders", "b1.blockouts", "b1.people"]) expect(await read(word), word).toEqual([false, false, false, false, false]);
    for (const word of ["person_schedules", "b1.plans_day"]) expect(await read(word), word).toEqual([false, false, false, true, false]);
    for (const word of ["needed_positions"]) expect(await read(word), word).toEqual([true, true, false, false, false]);
    for (const word of ["team_position_assignments", "b1.group_members"]) expect(await read(word), word).toEqual([false, false, false, false, true]);
    for (const word of ["team_members", "b1.assignments"]) expect(await read(word), word).toEqual([true, true, true, true, true]);
    // A service or role read, another system's included, and a word this Mac doesn't know leave all but what they can't touch.
    for (const word of ["b1.positions", "breeze.roles"]) expect(await read(word), word).toEqual([true, true, true, true, true]);
    for (const word of ["plan", "b1.plans", "breeze.events", "a_read_to_come"]) expect((await read(word)).slice(0, 4), word).toEqual([true, true, true, true]);
    // A count with no names of the reads (older data) is as careful as before.
    expect(await unknown({ failed: 1 })).toEqual([true, true, true, true, true]);
    // Asked about the other service alone, this one's reads take nothing from it (the opening is the first's, so not listed).
    expect((await unknown({ failed: 1, failed_parts: ["team_members"] }, [SECOND])).slice(0, 4)).toEqual([false, false, false, false]);
  });

  it("with one service, goes by the names in its own check's reads that didn't complete (#H5)", async () => {
    const one = (collection: string): HarnessData => { const of = { ...clear, brief: { ...clear.brief!, sources: { reads: 40, failed: [{ collection, outcome: "timeout" }] } } }; delete of.services; delete of.serviceOfTeam; return of; };
    expect(await said(one("person_blockouts"), "sunday.who_could_help")).toMatch(/has no open need in the last check\./u);
    expect(await said(one("person_blockouts"), "sunday.rule_checkins")).toContain("0 people reached that");
    expect(await said(one("person_schedules"), "sunday.rule_checkins")).toBe(CANT_TELL);
    expect(await said(one("needed_positions"), "sunday.open_needs")).toBe(CANT_TELL);
  });

  it("a service waiting for a next plan nobody has made takes no all-clear away (#M3)", async () => {
    const of = { ...clear, services: [...services, waiting] };
    for (const tool of ["sunday.overview", "sunday.open_needs", "sunday.who_could_help", "sunday.pending_requests", "sunday.rule_checkins", "sunday.not_checked"]) {
      expect(await said(of, tool, [FIRST]), tool).toBe(await said(clear, tool, [FIRST]));
    }
    const left = async (data: HarnessData) => decisionsLeftOut(tools(data), '{"answer":"nothing-needs-a-decision"}', [], signal, { head: "Still open:", none: "None (fictional)." }, [FIRST]);
    expect((await left(of)).paragraphs).toEqual((await left(clear)).paragraphs);
    expect((await left(of)).unread).toBe(false);
    expect(nothingFoundLimits(tools(of), [FIRST]).unread.filter(u => u.source === "Planning Center Services")).toEqual([]);
    // One whose day has passed with Planning Center not yet asked for more isn't that: it isn't read.
    expect((await left({ ...clear, services: [...services, { ...unread, waiting: waiting.waiting }] })).unread).toBe(true);
  });

  it("counts reads and says lines from the covered services' own checks, never the whole check's (#M5)", async () => {
    const of = { ...clear, services: [...services, unread] };
    expect((await run(of, "sunday.not_checked", [FIRST])).payload).toMatchObject({ reads: 21, reads_not_completed: 1,
      services: ["Whether someone is willing to serve isn't something Planning Center records."] });
    expect((await run(of, "sunday.overview", [FIRST])).payload).toMatchObject({ reads_not_completed: 1 });
    expect(await said(of, "sunday.not_checked", [FIRST])).not.toContain("Blockouts");
    // Its own lines about background checks stay on this Mac, as the whole check's do.
    const checks = { ...clear, services: [{ name: FIRST, first: true, ...own({ not_checked: ["Background checks for 2 people weren't part of this check."] }) }, services[1]!] };
    expect((await run(checks, "sunday.not_checked", [FIRST])).payload).toMatchObject({ services: [] });
    expect(nothingFoundLimits(tools(of), [FIRST]).lines).toEqual([]);
    expect(nothingFoundLimits(tools(of), [SECOND]).lines).toEqual([LINE]);
  });
});

describe("two openings that read the same are two (Codex review 11, #M1)", () => {
  const base = harnessData({ mode: "live" });
  const need = base.brief!.findings.find(f => f.kind === "needs-people" && f.position!.name === "Greeter")!;
  const other = { ...need, id: "need:other", key: "need:other", position: { ...need.position!, team_id: TEAMS.lyrics } };
  // Greeter open on two teams, of two services with one name.
  const data: HarnessData = { ...base, serviceOfTeam: { [need.position!.team_id]: FIRST, [TEAMS.lyrics]: FIRST.toUpperCase() },
    services: [{ name: FIRST, read: true, first: true }, { name: FIRST.toUpperCase(), read: true }],
    brief: { ...base.brief!, findings: [need, other], positions: [...base.brief!.positions, { ...base.brief!.positions.find(p => p.name === "Greeter")!, team_id: TEAMS.lyrics }] } };
  const tools = () => new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
  const openings = (lines: readonly string[]) => lines.filter(l => l.includes("still needs 1 more person")).length;
  const facts = (...ids: string[]) => JSON.stringify({ answer: "facts", facts: ids });

  it("says each of them, asked about both services or either name", async () => {
    for (const scope of [[], [FIRST]]) {
      const t = tools(), help = await t.run("sunday.who_could_help", { role: t.session.role("Greeter") }, signal, "t", scope);
      const times = (help.payload as { times: { fact: string }[] }).times.map(x => x.fact);
      expect(times).toHaveLength(2);
      expect(openings(composeAnswer(facts(...times), [help]).paragraphs), JSON.stringify(scope)).toBe(2);
      // The same result looked up twice is still one saying of each.
      const again = await t.run("sunday.who_could_help", { role: t.session.role("Greeter") }, signal, "t", scope);
      expect(openings(composeAnswer(facts(...times, ...(again.payload as { times: { fact: string }[] }).times.map(x => x.fact)), [help, again]).paragraphs)).toBe(2);
    }
  });

  it("adds the one an answer left out, though it reads like the one it said", async () => {
    // One team serving both services at one time: the two rows are the same, word for word.
    const shared: HarnessData = { ...data, serviceOfFinding: { [need.id]: FIRST, "need:other": FIRST.toUpperCase() },
      brief: { ...data.brief!, findings: [need, { ...need, id: "need:other", key: "need:other" }] } };
    const t = new HarnessTools(shared, new HarnessSession(), { now: () => FRESH }), overview = await t.run("sunday.overview", {}, signal, "t");
    const rows = (overview.payload as { findings: { fact: string; kind: string }[] }).findings.filter(f => f.kind === "needs people");
    expect(rows).toHaveLength(2);
    const left = await decisionsLeftOut(t, facts(rows[0]!.fact), [overview], signal);
    expect(openings(left.paragraphs)).toBe(1);
    expect(openings((await decisionsLeftOut(t, facts(...rows.map(r => r.fact)), [overview], signal)).paragraphs)).toBe(0);
  });

  it("keeps the count of openings while a line says only one of them", async () => {
    const t = tools(), open = await t.run("sunday.open_needs", {}, signal, "t"), overview = await t.run("sunday.overview", {}, signal, "t");
    const row = (overview.payload as { findings: { fact: string; kind: string }[] }).findings.find(f => f.kind === "needs people")!;
    const lines = composeAnswer(facts((open.payload as { fact: string }).fact, row.fact), [open, overview]).paragraphs;
    expect(lines.join(" ")).toContain("2 roles that still need people");
  });
});

describe("\"no one\" rests on the reads of the team or person it is about, and no other (Codex review 12)", () => {
  const base = harnessData({ mode: "live" });
  const need = base.brief!.findings.find(f => f.kind === "needs-people" && f.position!.name === "Greeter")!;
  const nobody = { ...need, people: { suggestions: [], conflicts: [], unverified: [], left_out: [] } };
  const other = { ...nobody, id: "need:other", key: "need:other", position: { ...nobody.position!, id: "p2", team_id: "t2" } };
  const listFailed = (team_id: string) => ({ collection: "team_position_assignments", team_id });
  const say = async (of: HarnessData, scope: string[] = []) => {
    const t = new HarnessTools(of, new HarnessSession(), { now: () => FRESH });
    const e = await t.run("sunday.who_could_help", { role: t.session.role("Greeter") }, signal, "t", scope);
    return restoreLabels(composeAnswer(JSON.stringify({ answer: "facts", facts: [(e.payload as { fact: string }).fact] }), [e], null, t).paragraphs.join(" "), t.session,
      { names: {}, timeZone: null, roleService: (_, team) => of.serviceOfTeam?.[team!] ?? null });
  };
  // Greeter at both services, no one listed for either, with one team's list not read.
  const both = (failed: ReturnType<typeof listFailed>[]): HarnessData => ({ ...base,
    brief: { ...base.brief!, findings: [nobody, other], positions: [...base.brief!.positions, { ...base.brief!.positions[0]!, team_id: "t2" }],
      sources: { reads: 40, failed: failed.map(f => ({ ...f, outcome: "timeout" })) } },
    serviceOfTeam: { [need.position!.team_id]: FIRST, t2: SECOND },
    // (A team's read that didn't complete is its own service's, as askServices gives it: each is judged by that (review 13, #M8).)
    services: [{ name: FIRST, first: true, read: true, reads: 20, failed: failed.filter(f => f.team_id !== "t2").length, failed_parts: failed.filter(f => f.team_id !== "t2"), stale: false, checked_at: base.brief!.checked_at, not_checked: [] },
      { name: SECOND, read: true, reads: 20, failed: failed.filter(f => f.team_id === "t2").length, failed_parts: failed.filter(f => f.team_id === "t2"), stale: false, checked_at: base.brief!.checked_at, not_checked: [] }] });

  it("never says \"0 people\" of a team whose list wasn't read, and still says it of the team that was (Codex review 12, #6)", async () => {
    const read = await say(both([]));
    expect(read).toContain(`On the team for Greeter (${FIRST}), the check listed 0 people.`);
    expect(read).toContain(`On the team for Greeter (${SECOND}), the check listed 0 people.`);
    const part = await say(both([listFailed(need.position!.team_id)]));
    expect(part).not.toContain(`On the team for Greeter (${FIRST}), the check listed`);
    expect(part).toContain(`On the team for Greeter (${SECOND}), the check listed 0 people.`);
    expect(await say({ ...both([listFailed(need.position!.team_id), listFailed("t2")]) })).toBe(CANT_TELL);
  });

  it("a team whose own list was read keeps its answer though another team's wasn't (Codex review 12, #7)", async () => {
    const one = (failed: { collection: string; team_id?: string }): HarnessData => ({ ...base,
      brief: { ...base.brief!, findings: [nobody], sources: { reads: 40, failed: [{ outcome: "timeout", ...failed }] } } });
    expect(await say(one(listFailed("t2")))).toContain("the check listed 0 people");
    expect(await say(one(listFailed(need.position!.team_id)))).toBe(CANT_TELL);
    expect(await say(one({ collection: "team_position_assignments" }))).toBe(CANT_TELL);
  });
});

describe("a finding is the same finding by its own id, whatever label a tool gives it (Codex review 12)", () => {
  const base = harnessData({ mode: "live" });
  const need = base.brief!.findings.find(f => f.kind === "needs-people" && f.position!.name === "Greeter")!;
  const other = { ...need, id: "2:need", key: "2:need", position: { ...need.position!, id: "p2", team_id: "t2" } };
  // Two service types whose names differ only in case, each with its own team's one Greeter opening at the same time.
  const data: HarnessData = { ...base, brief: { ...base.brief!, findings: [need, other], positions: [...base.brief!.positions, { ...base.brief!.positions[0]!, team_id: "t2" }] },
    serviceOfTeam: { [need.position!.team_id]: "Morning Worship", t2: "MORNING WORSHIP" } };
  const openings = (text: string) => text.match(/still needs \d+ more/gu)?.length ?? 0;
  const answer = async (of: HarnessData, pick: (facts: { help: string[]; needs: string[]; rows: string[] }) => string[]) => {
    const t = new HarnessTools(of, new HarnessSession(), { now: () => FRESH });
    const role = t.session.role("Greeter");
    const help = await t.run("sunday.who_could_help", { role }, signal), needs = await t.run("sunday.open_needs", {}, signal), overview = await t.run("sunday.overview", {}, signal);
    const factsOf = (e: typeof help, list: string) => ((e.payload as Record<string, unknown>)[list] as { fact: string }[]).map(r => r.fact);
    const text = JSON.stringify({ answer: "facts", facts: pick({ help: factsOf(help, "times"), needs: factsOf(needs, "needs").slice(0, 2), rows: factsOf(overview, "findings") }) });
    const evidence = [help, needs, overview];
    const said = composeAnswer(text, evidence, null, t).paragraphs, left = (await decisionsLeftOut(t, text, evidence, signal)).paragraphs;
    return { said: openings(said.join("\n")), left: openings(left.join("\n")), t };
  };

  it("never says an opening twice, and says both of two that read the same (Codex review 12, #9)", async () => {
    for (const [name, pick] of Object.entries({
      lookup: (f: { help: string[] }) => f.help,
      "lookup and open roles": (f: { help: string[]; needs: string[] }) => [...f.help, ...f.needs],
      "lookup and overview": (f: { help: string[]; rows: string[] }) => [...f.help, ...f.rows],
      "open roles and overview": (f: { needs: string[]; rows: string[] }) => [...f.needs, ...f.rows],
      everything: (f: { help: string[]; needs: string[]; rows: string[] }) => [...f.help, ...f.needs, ...f.rows],
      "one of each": (f: { help: string[]; needs: string[] }) => [f.help[0]!, f.needs[1]!],
    })) {
      const out = await answer(data, pick as never);
      expect([out.said, out.left], name).toEqual([2, 0]);
    }
    // One chosen: the other is added once, with what else needs a decision.
    const one = await answer(data, f => [f.help[0]!]);
    expect([one.said, one.left]).toEqual([1, 1]);
    const none = await answer(data, () => []);
    expect(none.left).toBe(2);
  });
});

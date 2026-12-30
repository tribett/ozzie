import { describe, expect, it } from "vitest";
import { buildAskContext, containsNameWord, hasContactDetail, prepareAsk } from "../../src/ask.js";
import { ToolFailure } from "../../src/broker.js";
import { briefTarget } from "../../src/finding-feedback.js";
import { CANT_TELL, composeAnswer } from "../../src/harness/compose.js";
import { HARNESS_LIMITS, NATIVE_TOOL_ALLOWLIST, type ToolEnvelope } from "../../src/harness/contract.js";
import { HarnessSession, LABEL_PATTERN, restoreLabels } from "../../src/harness/session.js";
import { envelopeProblems } from "../../src/harness/fixed.js";
import { HarnessTools, localIso, TOOL_SPECS, type HarnessData } from "../../src/harness/tools.js";
import { CHECKED, nov22Capture, PEOPLE, SERVICE, TEAMS } from "../../src/fictional-sunday.js";
import { applyDecisions, decide } from "../../src/sunday-decisions.js";
import { groupsReadWhole, sundayOperations } from "../../src/operations-capture.js";
import { buildSundayBrief, sundayShownCount, type Finding, type SundayBrief } from "../../src/sunday-brief.js";
import type { SundayCapture, SundayRules } from "../../src/sunday-capture.js";
import { wednesdayCapture } from "../fixtures/service-days/wednesday.js";
import { crowded, FIXTURES, FRESH, harnessData, LEAD_RULES, sourceStrings, twoServices, withScheduledBlockouts } from "./fixtures.js";

const signal = new AbortController().signal;
const tools = (data: HarnessData = harnessData(), now = FRESH) => new HarnessTools(data, new HarnessSession(), { now: () => now });
/** Fact and draft ids set aside (they are tested on their own below), so each test reads what a tool says. */
const bare = <T,>(v: T): T => (Array.isArray(v) ? v.map(bare) : v && typeof v === "object"
  ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "fact" && k !== "draft_id").map(([k, x]) => [k, bare(x)])) : v) as T;
const run = async (t: HarnessTools, name: string, args: Record<string, unknown> = {}) => bare(await t.run(name, args, signal));
/** The [Role N] label the tools gave a position. */
async function roleLabel(t: HarnessTools, name: string): Promise<string> {
  const seen = [...JSON.stringify([(await run(t, "sunday.open_needs")).payload, (await run(t, "sunday.pending_requests")).payload]).matchAll(LABEL_PATTERN)];
  const label = seen.map(m => m[0]).find(l => { const target = t.session.target(l); return target?.kind === "role" && target.name === name; });
  if (label) return label;
  throw new Error(`no label for ${name}`);
}
const stringsIn = (v: unknown): string[] => typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(stringsIn)
  : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...stringsIn(x)]) : [];
const personOf = (t: HarnessTools, label: string) => { const target = t.session.target(label); return target?.kind === "person" ? target.id : null; };
async function failure(p: Promise<unknown>): Promise<string> {
  try { await p; } catch (e) { if (e instanceof ToolFailure) return e.code; throw e; }
  throw new Error("expected a tool failure");
}

describe("tool specs", () => {
  it("define exactly the allowlisted tools, each with a fixed closed parameter object", () => {
    expect(Object.keys(TOOL_SPECS).sort()).toEqual([...NATIVE_TOOL_ALLOWLIST].sort());
    for (const [name, spec] of Object.entries(TOOL_SPECS)) {
      expect(spec.name).toBe(name);
      expect(spec.parameters.type).toBe("object");
      expect(spec.parameters.additionalProperties).toBe(false);
      for (const required of spec.parameters.required) expect(spec.parameters.properties).toHaveProperty(required);
      expect(Object.isFrozen(spec)).toBe(true);
    }
    expect(TOOL_SPECS["sunday.who_could_help"].parameters.required).toEqual(["role"]);
    expect(TOOL_SPECS["drafts.prepare_note"].parameters.required).toEqual(["person", "role"]);
    expect(Object.keys(TOOL_SPECS["sunday.overview"].parameters.properties)).toEqual([]);
  });
});

describe("a count, and \"no role\", come from the whole list, whatever was shortened (Codex review 16, #5)", () => {
  const brief = harnessData().brief!;
  const need = (i: number, extra: Partial<Finding> = {}): Finding => ({ ...brief.findings.find(f => f.kind === "needs-people")!, id: `need-${i}`, key: `["need","7${i}","Role ${i}"]`,
    position: { ...brief.findings.find(f => f.kind === "needs-people")!.position!, id: `p${i}`, team_id: `7${i}`, name: `Role ${i}` }, ...extra });
  // Eight teams at four times, each with a lead scheduled who hasn't answered, as the review's check had them.
  const waiting = Array.from({ length: 32 }, (_, i) => need(i, { id: `lead-${i}`, key: `["lead","7${i % 8}","t${i}"]`, kind: "lead-missing", pending_leads: [PEOPLE.casey] } as Partial<Finding>));
  const held = (findings: Finding[]) => tools({ ...harnessData(), brief: { ...brief, findings } });
  const said = async (t: HarnessTools) => {
    const env = await t.run("sunday.open_needs", {}, signal, "t"), p = env.payload as { fact: string; needs: Record<string, unknown>[]; left_out_for_length?: number };
    return { p, text: composeAnswer(`{"answer":"facts","facts":["${p.fact}"]}`, [env]).paragraphs[0] };
  };
  it("one opening behind 32 leads who haven't answered is listed and counted", async () => {
    const { p, text } = await said(held([...waiting, need(40)]));
    expect(p.left_out_for_length).toBeGreaterThan(0);
    expect(p.needs.filter(n => n["kind"] === "needs people")).toHaveLength(1);
    expect(text).toBe("This check found 1 role that still needs people.");
  });
  it("32 open roles are counted as 32, and a missing lead left out is counted too", async () => {
    const open = Array.from({ length: 32 }, (_, i) => need(i)), one = await said(held(open));
    expect(one.p.needs.length).toBeLessThan(32);
    expect(one.text).toBe("This check found 32 roles that still need people.");
    const both = await said(held([...open, need(50, { id: "lead-50", key: '["lead","750"]', kind: "lead-missing" } as Partial<Finding>)]));
    expect(both.p.needs.some(n => n["kind"] === "no scheduled lead")).toBe(false);
    expect(both.text).toBe("This check found 32 roles that still need people and 1 with no scheduled lead.");
    // Every way of shortening: whatever is listed, the two numbers are the check's own.
    for (const [n, m, w] of [[0, 0, 40], [1, 0, 40], [0, 1, 40], [12, 12, 12], [40, 3, 0], [0, 40, 20]] as const) {
      const list = [...waiting.slice(0, w), ...waiting.slice(0, Math.max(0, w - 32)).map((f, i) => ({ ...f, id: `again-${i}` })), ...Array.from({ length: m }, (_, i) => need(100 + i, { kind: "lead-missing" })), ...Array.from({ length: n }, (_, i) => need(200 + i))];
      const { text } = await said(held(list as Finding[]));
      expect(Number(/(\d+) roles? that still needs? people/u.exec(text!)?.[1] ?? 0), text).toBe(n);
      expect(Number(/(\d+) (?:roles? )?with no scheduled lead/u.exec(text!)?.[1] ?? 0), text).toBe(m);
    }
  });
  it("an overview cut to fit keeps an open role longest, so a reader of it never says none needs people", async () => {
    const leads = Array.from({ length: 60 }, (_, i) => need(i, { id: `lead-${i}`, key: `["lead","7${i}"]`, kind: "lead-missing" } as Partial<Finding>));
    const env = await held([...leads, need(99)]).run("sunday.overview", {}, signal);
    expect((env.payload as { left_out_for_length: number }).left_out_for_length).toBeGreaterThan(0);
    expect((env.payload as { findings: Record<string, unknown>[] }).findings.filter(f => f["kind"] === "needs people")).toHaveLength(1);
  });
});

describe("times", () => {
  it("are ISO 8601 in the church's own zone, to the minute", () => {
    expect(localIso(SERVICE.starts_at, "America/New_York")).toBe("2026-11-22T09:30-05:00");
    expect(localIso("2026-07-05T14:30:00Z", "America/New_York")).toBe("2026-07-05T10:30-04:00");
    expect(localIso(SERVICE.starts_at, "UTC")).toBe("2026-11-22T14:30Z");
    expect(localIso(SERVICE.starts_at, null)).toBe("2026-11-22T14:30Z");
    expect(localIso(SERVICE.starts_at, "Not/AZone")).toBe("2026-11-22T14:30Z");
    expect(localIso("nonsense", "America/New_York")).toBeNull();
  });
});

describe("Sunday tools", () => {
  it("overview: mode, check time, source and each finding in fixed words", async () => {
    const env = await run(tools(), "sunday.overview");
    expect(env).toMatchObject({ tool: "sunday.overview", source: "Planning Center Services", check_time: CHECKED, completeness: "complete" });
    const p = env.payload as { mode: string; sunday: string; reads: number; reads_not_completed: number; findings: { kind: string }[] };
    expect(p).toMatchObject({ mode: "fictional", sunday: "2026-11-22", reads: 26, reads_not_completed: 0 });
    expect(p.findings.map(f => f.kind)).toEqual(["needs people", "needs people", "pending", "check-in suggested",
      "room use needs review", "needs an owner", "group meets while serving"]);
  });

  it("overview: someone scheduled with a blockout as their label, each role with Planning Center's own status and time, worth a look", async () => {
    const data = harnessData({ mode: "live", capture: withScheduledBlockouts(nov22Capture()) });
    const t = tools(data);
    const p = (await run(t, "sunday.overview")).payload as { worth_a_look: number; findings: Record<string, unknown>[] };
    const blocked = p.findings.filter(f => f["kind"] === "scheduled with a blockout at this time");
    const time = { starts_at: "2026-11-22T09:30-05:00", ends_at: "2026-11-22T10:30-05:00" };
    expect(blocked).toEqual([
      { kind: "scheduled with a blockout at this time", tone: "worth a look", person: expect.stringMatching(LABEL_PATTERN), serving: [{ role: expect.stringMatching(LABEL_PATTERN), status: "confirmed", time }] },
      { kind: "scheduled with a blockout at this time", tone: "worth a look", person: expect.stringMatching(LABEL_PATTERN), serving: [{ role: expect.stringMatching(LABEL_PATTERN), status: "pending", time }] },
    ]);
    expect(blocked.map(f => personOf(t, f["person"] as string))).toEqual([PEOPLE.greeterConfirmed, PEOPLE.lyricsPending]);
    expect(t.session.target((blocked[0]!["serving"] as { role: string }[])[0]!.role)).toMatchObject({ kind: "role", name: "Greeter" });
    // The Services findings worth a look, and the fictional group meeting at a serving time.
    expect(p.worth_a_look).toBe(data.brief!.findings.filter(f => f.tone === "look").length + 1);
    // Not an open need: Planning Center still counts them, so the open roles are exactly as before.
    const needs = async (d: HarnessData) => ((await run(tools(d), "sunday.open_needs")).payload as { needs: unknown[] }).needs;
    expect(await needs(data)).toEqual(await needs(harnessData({ mode: "live" })));
    // A blockout that couldn't be checked is said in Ozzie's own words under what wasn't checked.
    expect(((await run(t, "sunday.not_checked")).payload as { services: string[] }).services).toContain("Blockouts for 1 scheduled person couldn't be checked for this service time.");
  });

  it("open needs: each role as a label, its time, Planning Center's remaining count and how many people were listed", async () => {
    const t = tools(harnessData({ rules: LEAD_RULES }));
    const greeter = await roleLabel(t, "Greeter");
    const p = (await run(t, "sunday.open_needs")).payload as { needs: Record<string, unknown>[] };
    const need = p.needs.find(n => n["role"] === greeter)!;
    expect(need).toMatchObject({
      kind: "needs people", remaining: 1, time: { starts_at: "2026-11-22T09:30-05:00", ends_at: "2026-11-22T10:30-05:00" },
      people_listed: { no_overlap_found: 1, possible_conflict: 1, needs_confirmation: 1, left_out: 2 }, team_leaders: "none listed",
    });
    expect(p.needs.find(n => n["kind"] === "no scheduled lead")).toMatchObject({ team_leaders: [expect.stringMatching(/^\[Person \d+\]$/)] });
  });

  it("who could help: everyone on the role's team in Planning Center id order, never ranked, with fixed status words", async () => {
    const t = tools();
    const role = await roleLabel(t, "Greeter");
    const env = await run(t, "sunday.who_could_help", { role });
    const p = env.payload as { asked_for: { role: string }; people: { person: string; status: string; reasons?: string[] }[]; order: string; willingness: string };
    expect(p.asked_for).toEqual({ role });
    // Person-id order (review N4): label numbers follow the order Ask first met people, so they aren't used to order.
    const ids = p.people.map(x => personOf(t, x.person)!);
    expect(ids).toEqual([...ids].sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
    const byId = Object.fromEntries(p.people.map(x => [personOf(t, x.person), x]));
    expect(byId[PEOPLE.riley]).toEqual({ role, person: expect.any(String), status: "no overlap found" });
    expect(byId[PEOPLE.casey]).toMatchObject({ status: "possible conflict", reasons: ["pending elsewhere at this time"] });
    expect(byId[PEOPLE.drew]).toMatchObject({ status: "availability needs confirmation", reasons: ["a blockout couldn't be checked"] });
    expect(byId[PEOPLE.sam]).toMatchObject({ status: "left out", reasons: ["a blockout covers this time"] });
    expect(byId[PEOPLE.morgan]).toMatchObject({ status: "left out", reasons: ["confirmed elsewhere at this time"] });
    expect(Object.keys(byId)).toHaveLength(5);
    expect(p.order).toBe("in no particular order, not ranked");
    expect(p.willingness).toMatch(/only the person can say/);
  });

  it("give every fact an id, numbered in order within one task, and a draft its own id (structured answers)", async () => {
    const t = tools();
    const role = await roleLabel(t, "Greeter");
    const first = await t.run("sunday.who_could_help", { role }, signal, "task-a");
    const p = first.payload as { fact: string; times: { fact: string }[]; people: { fact: string; person: string }[]; asked_for: Record<string, unknown> };
    expect(p.fact).toBe("f1");
    expect(p.times.map(x => x.fact)).toEqual(["f2"]);
    expect(p.people.map(x => x.fact)).toEqual(["f3", "f4", "f5", "f6", "f7"]);
    expect(p.asked_for).toEqual({ role });
    // The next tool of the same task goes on; another task starts again at f1.
    const next = await t.run("sunday.pending_requests", {}, signal, "task-a");
    expect((next.payload as { fact: string }).fact).toBe("f8");
    expect(((await t.run("sunday.overview", {}, signal, "task-b")).payload as { fact: string }).fact).toBe("f1");
    const riley = p.people.find(x => personOf(t, x.person) === PEOPLE.riley)!.person;
    const draft = (await t.run("drafts.prepare_note", { person: riley, role }, signal, "task-a")).payload as Record<string, unknown>;
    expect(draft["draft_id"]).toBe("d1");
    expect(draft["fact"]).toBeUndefined();
    // No draft (someone not listed for the role): the result is a fact instead.
    const pending = (await t.run("sunday.pending_requests", {}, signal, "task-a")).payload as { pending: { person: string }[] };
    const none = (await t.run("drafts.prepare_note", { person: pending.pending[0]!.person, role }, signal, "task-a")).payload as Record<string, unknown>;
    expect(none["fact"]).toMatch(/^f\d+$/u);
    expect(none["draft_id"]).toBeUndefined();
    expect(none["status"]).toBe("no draft prepared");
  });

  it("who could help: the same order however Ask numbered the people first (N4)", async () => {
    const data = harnessData();
    const t = tools(data);
    // Ask labels the people it lists in its own (status) order before any tool runs.
    const context = buildAskContext(t.session.ask, { brief: data.brief, names: data.capture!.names, organization: data.capture!.organization })!;
    expect(prepareAsk(t.session.ask, context, "Who could cover Greeter?").ok).toBe(true);
    const role = await roleLabel(t, "Greeter");
    const p = (await run(t, "sunday.who_could_help", { role })).payload as { people: { person: string }[] };
    expect(p.people.map(x => personOf(t, x.person))).toEqual([PEOPLE.riley, PEOPLE.sam, PEOPLE.morgan, PEOPLE.casey, PEOPLE.drew].sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
  });

  it("who could help: a role with no open need says so", async () => {
    const t = tools();
    const lyrics = await roleLabel(t, "Lyrics");
    expect((await run(t, "sunday.who_could_help", { role: lyrics })).payload).toMatchObject({ asked_for: { role: lyrics }, open_need: "none in the last check", people: [] });
  });

  it("pending requests and check-ins: labels, fixed request words and the rule's own threshold", async () => {
    const t = tools();
    const pending = (await run(t, "sunday.pending_requests")).payload as { pending: { person: string; request: string }[] };
    expect(pending.pending).toHaveLength(1);
    expect(personOf(t, pending.pending[0]!.person)).toBe(PEOPLE.lyricsPending);
    expect(pending.pending[0]!.request).toBe("request not sent yet");
    const checkins = (await run(t, "sunday.rule_checkins")).payload as { check_in_after_sundays_in_a_row: number; check_ins: { person: string; sundays_in_a_row: number }[] };
    expect(checkins.check_in_after_sundays_in_a_row).toBe(3);
    expect(checkins.check_ins.map(c => [personOf(t, c.person), c.sundays_in_a_row])).toEqual([[PEOPLE.greeterConfirmed, 3]]);
  });

  it("not checked: what the check couldn't read, never an all-clear", async () => {
    const p = (await run(tools(), "sunday.not_checked")).payload as { services: string[]; rooms_follow_ups_groups: string[] };
    expect(p.services).toContain("Whether someone is willing to serve isn't something Planning Center records.");
    // Neither held by the connection nor read by this check.
    const off = (await run(tools(harnessData({ granted: ["services"], operationsOff: true })), "sunday.not_checked")).payload as typeof p;
    expect(off.rooms_follow_ups_groups).toEqual(["Rooms, follow-ups and group meetings are not part of this connection."]);
    // A Services-only connection now, with a check on screen that read them: the Sunday page's own lines for that check
    // (review of 00d38d00, item 1), here none, since the fictional check read all of them.
    const older = harnessData({ granted: ["services"] });
    const said = (await run(tools(older), "sunday.not_checked")).payload as typeof p;
    expect(said.rooms_follow_ups_groups).toEqual(older.operations!.not_checked);
    expect(said.rooms_follow_ups_groups).not.toContain("Rooms, follow-ups and group meetings are not part of this connection.");
  });

  it("decisions a person made show as fixed words, never the reason they typed", async () => {
    const data = harnessData();
    const need = data.brief!.findings.find(f => f.kind === "needs-people")!;
    const decided = harnessData({ decisions: [decide(need, "covered-outside", "Riley Thornbury's mom said she'd do it", CHECKED)] });
    const p = (await run(tools(decided), "sunday.open_needs")).payload as { needs: Record<string, unknown>[] };
    expect(p.needs[0]).toMatchObject({ decision: "covered outside Planning Center", changed_since_decision: false });
    expect(JSON.stringify(p)).not.toMatch(/mom|Riley/i);
  });
});

describe("rooms, follow-ups and group meetings", () => {
  it("rooms: the overlapping bookings under the church's room rule", async () => {
    const t = tools();
    const env = await run(t, "rooms.conflicts");
    expect(env).toMatchObject({ source: "Planning Center Calendar", completeness: "complete" });
    const p = env.payload as { status: string; rooms: Record<string, unknown>[] };
    expect(p.status).toBe("room use needs review");
    expect(p.rooms).toEqual([{
      room: "[Room 1]", label: "Room use needs review", overlap: { starts_at: "2026-11-22T10:30-05:00", ends_at: "2026-11-22T11:00-05:00" },
      bookings: [
        { time: { starts_at: "2026-11-22T09:00-05:00", ends_at: "2026-11-22T11:00-05:00" }, approval: "approved" },
        { time: { starts_at: "2026-11-22T10:45-05:00", ends_at: "2026-11-22T11:15-05:00" }, approval: "approved" },
      ],
      setup_minutes: 15, church_rule: "not shared", worked_out_in_planning_center: "not worked out",
    }]);
  });

  it("follow-ups: overdue ones with no owner, as workflow and step labels", async () => {
    const env = await run(tools(), "followups.unowned");
    expect(env.source).toBe("Planning Center People");
    expect(env.payload).toMatchObject({ status: "needs an owner", follow_ups: [{ workflow: "[Workflow 1]", step: "[Step 1]", due: "2026-10-26T17:27-04:00", label: "Follow-up needs an owner" }] });
  });

  it("group meetings: the same person label as their pending assignment", async () => {
    const t = tools();
    const pending = (await run(t, "sunday.pending_requests")).payload as { pending: { person: string; role: string }[] };
    const env = await run(t, "groups.clashes");
    expect(env.source).toBe("Planning Center Groups");
    expect(env.payload).toMatchObject({ clashes: [{ person: pending.pending[0]!.person, serving: [{ role: pending.pending[0]!.role, status: "pending" }],
      group_meetings: [{ time: { starts_at: "2026-11-22T09:30-05:00", ends_at: "2026-11-22T10:30-05:00" } }], label: "Worth a look" }] });
  });

  it("says no group clash was found only when everyone's groups were read (Codex review 5, M5)", async () => {
    const base = harnessData({ mode: "live" });
    // The check's own operations (whether they were read whole is kept with them), with no clash among them.
    const none = (capture: SundayCapture) => Object.assign(sundayOperations(capture, base.rules, { now: FRESH })!, { group_meetings: [] });
    const free = none(base.capture!);
    const said = async (data: HarnessData, scope: string[] = []) => {
      const e = await new HarnessTools(data, new HarnessSession(), { now: () => FRESH }).run("groups.clashes", {}, signal, "t", scope);
      return [(e.payload as { status: string }).status, e.completeness];
    };
    expect(groupsReadWhole(free)).toBe(true);
    expect(await said({ ...base, operations: free })).toEqual(["no clash found", "complete"]);
    // One person's groups couldn't be read: the operations themselves list nothing for it.
    const capture = { ...base.capture!, reads: base.capture!.reads.map((r, i, all) => i === all.findIndex(x => x.collection === "groups_person_memberships") ? { ...r, outcome: "timeout", body: undefined } as unknown as typeof r : r) };
    const part = none(capture);
    expect(groupsReadWhole(part)).toBe(false);
    expect(await said({ ...base, capture, operations: part })).toEqual(["not fully checked", "partial"]);
    // Another service's own part, too: only what the question is about.
    const [first, second] = ["Canary Weekend Service", "Canary Youth Night"], two = { ...twoServices(base), operations: free, alsoOperations: [{ name: second, operations: part, rooms: false }] };
    expect(await said(two)).toEqual(["not fully checked", "partial"]);
    expect(await said(two, [second])).toEqual(["not fully checked", "partial"]);
    expect(await said(two, [first])).toEqual(["no clash found", "complete"]);
    // Named under "Based on" as not read whole, though the operations list nothing for it (Codex review 6, M9).
    const groups = (data: HarnessData) => new HarnessTools(data, new HarnessSession(), { now: () => FRESH }).rowSources()!.completeness["Planning Center Groups"];
    expect(groups({ ...two, alsoOperations: [{ name: second, operations: free, rooms: false }] })).toBe("complete");
    expect(groups(two)).toBe("partial");
  });

  it("where the overview's rows come from answers only for the services the question is about (Codex review 7, #13)", () => {
    const base = harnessData({ mode: "live" });
    const free = Object.assign(sundayOperations(base.capture!, base.rules, { now: FRESH })!, {});
    // The second service's check couldn't read one person's groups.
    const capture = { ...base.capture!, reads: base.capture!.reads.map((r, i, all) => i === all.findIndex(x => x.collection === "groups_person_memberships") ? { ...r, outcome: "timeout", body: undefined } as unknown as typeof r : r) };
    const [first, second] = ["Canary Weekend Service", "Canary Youth Night"], two = { ...twoServices(base), operations: free, alsoOperations: [{ name: second, operations: sundayOperations(capture, base.rules, { now: FRESH })!, rooms: false }] };
    const groups = (scope: string[]) => new HarnessTools(two, new HarnessSession(), { now: () => FRESH }).rowSources(scope)!.completeness["Planning Center Groups"];
    expect(groups([first])).toBe("complete");
    expect(groups([second])).toBe("partial");
    expect(groups([])).toBe("partial");
  });

  it("a group clash the person's Church rules set aside is never \"no clash\" (Codex review 6, M7)", async () => {
    const base = harnessData({ mode: "live" }), person = base.operations!.group_meetings[0]!.person_id;
    const rules = { ...base.rules, feedback: [{ type: "stop" as const, id: "g", kind: "group-meeting" as const, at: CHECKED, scope: { person_id: person }, labels: {} }] };
    const operations = sundayOperations(base.capture!, rules, { now: FRESH })!;
    expect(operations.group_meetings).toEqual([]);
    expect((await run(tools({ ...base, rules, operations }), "groups.clashes")).payload).toMatchObject({ status: "not fully checked", clashes: [] });
  });

  it("a role whose need the check couldn't tell is never said to need no one (Codex review 6, M5)", async () => {
    // Greeter asked for at two service times: how many more it needs in all isn't known.
    const capture = nov22Capture(), rows = (c: string) => capture.reads.find(r => r.collection === c)!.body!.data as { id: string; attributes: Record<string, unknown>; relationships: { time: { data: { id: string } } } }[];
    const time = rows("plan_times")[0]!, need = rows("needed_positions")[0]!;
    rows("plan_times").push({ ...time, id: "9002", attributes: { ...time.attributes, starts_at: "2026-11-22T17:00:00Z", ends_at: "2026-11-22T18:00:00Z" } });
    rows("needed_positions").push({ ...structuredClone(need), id: "303", relationships: { ...structuredClone(need.relationships), time: { data: { ...need.relationships.time.data, id: "9002" } } } });
    const data = harnessData({ mode: "live", capture });
    expect(data.brief!.positions.find(p => p.name === "Greeter")!.remaining).toBeNull();
    const t = tools(data);
    for (const name of ["sunday.overview", "sunday.open_needs"]) expect((await run(t, name)).completeness, name).toBe("partial");
    expect((await run(tools(harnessData({ mode: "live" })), "sunday.open_needs")).completeness).toBe("complete");
    const role = t.session.role("Greeter");
    expect(JSON.stringify((await run(t, "sunday.who_could_help", { role })).payload)).not.toContain("no open need");
  });

  it("are in the overview as facts of their own, so its counts are the Sunday page's, Today's and the sidebar's (live review 2026-11-18)", async () => {
    // Every fixture: needs a decision and worth a look as the page counts them (sunday-brief.ts sundayShownCount), less only
    // the background checks the overview keeps on this Mac (and says so). Rooms, follow-ups and group meetings count as the
    // page counts them from the check on screen, whatever the connection holds since (review of 00d38d00, item 1); a
    // leader's settled decision never counts.
    const decidedNeed = harnessData().brief!.findings.find(f => f.kind === "needs-people")!;
    const cases: [string, HarnessData][] = [...FIXTURES.map(([name, make]) => [name, make()] as [string, HarnessData]),
      ["a settled decision", harnessData({ decisions: [decide(decidedNeed, "covered-outside", "A parent is covering", CHECKED)] })],
      ["no Church room rule", harnessData({ rules: { ...LEAD_RULES, rooms: [] } })],
      ["Services only, a check that never read them", harnessData({ granted: ["services"], operationsOff: true })]];
    for (const [name, data] of cases) {
      const view = applyDecisions(data.brief!, data.decisions);
      const shown = sundayShownCount(view, data.operations);
      const kept = view.items.filter(i => i.state !== "resolved" && i.finding.kind === "background-check");
      const env = await run(tools(data), "sunday.overview");
      const p = env.payload as { needs_a_decision: number; worth_a_look: number; findings: Record<string, unknown>[] };
      expect(p.needs_a_decision, name).toBe(shown.decisions - kept.filter(i => i.finding.tone === "decision").length);
      expect(p.worth_a_look, name).toBe(shown.looks - kept.filter(i => i.finding.tone === "look").length);
      expect(envelopeProblems(env, () => true), name).toEqual([]);
    }
    // The fictional Sunday: the confirmed room overlap and the follow-up need a decision, the group meeting is worth a look.
    const t = tools();
    const rows = ((await run(t, "sunday.overview")).payload as { findings: Record<string, unknown>[] }).findings;
    const pending = (await run(t, "sunday.pending_requests")).payload as { pending: { person: string; role: string }[] };
    expect(rows.slice(4)).toEqual([
      { kind: "room use needs review", tone: "needs a decision", room: "[Room 1]", overlap: { starts_at: "2026-11-22T10:30-05:00", ends_at: "2026-11-22T11:00-05:00" } },
      { kind: "needs an owner", tone: "needs a decision", workflow: "[Workflow 1]", step: "[Step 1]", due: "2026-10-26T17:27-04:00" },
      { kind: "group meets while serving", tone: "worth a look", person: pending.pending[0]!.person,
        serving: [{ role: pending.pending[0]!.role, status: "pending", time: { starts_at: "2026-11-22T09:30-05:00", ends_at: "2026-11-22T10:30-05:00" } }],
        group_meetings: [{ time: { starts_at: "2026-11-22T09:30-05:00", ends_at: "2026-11-22T10:30-05:00" } }] },
    ]);
    // The same labels as their own tools give, so an answer that says one isn't told it again.
    expect(((await run(t, "rooms.conflicts")).payload as { rooms: { room: string }[] }).rooms[0]!.room).toBe("[Room 1]");
    // Without a Church rule for the room, its overlap is worth a look, with one item for what couldn't be confirmed.
    const unruled = ((await run(tools(harnessData({ rules: { ...LEAD_RULES, rooms: [] } })), "sunday.overview")).payload as { findings: Record<string, unknown>[] }).findings;
    expect(unruled.filter(r => ["room use needs review", "a detail couldn't be verified"].includes(r["kind"] as string)).map(r => [r["kind"], r["tone"]]))
      .toEqual([["room use needs review", "worth a look"], ["a detail couldn't be verified", "worth a look"]]);
    // Never read, turned off or out of date: none of them.
    const OPS_KINDS = ["room use needs review", "needs an owner", "group meets while serving", "a detail couldn't be verified"];
    for (const data of [harnessData({ granted: ["services"], operationsOff: true }), harnessData({ operationsOff: true }), harnessData({ mode: "live", now: "2026-11-20T17:00:00Z" })]) {
      const kinds = ((await run(tools(data, "2026-11-20T17:00:00Z"), "sunday.overview")).payload as { findings: { kind: string }[] }).findings.map(f => f.kind);
      expect(kinds.filter(k => OPS_KINDS.includes(k))).toEqual([]);
    }
    // A later Services-only sign-in, the check on screen still the one that read them: as the Sunday page shows them.
    const older = ((await run(tools(harnessData({ granted: ["services"] })), "sunday.overview")).payload as { findings: { kind: string }[] }).findings.map(f => f.kind);
    expect(older.filter(k => OPS_KINDS.includes(k))).toEqual(["room use needs review", "needs an owner", "group meets while serving"]);
  });

  it("are denied when the connection doesn't hold Calendar, People and Groups and the check never read them", async () => {
    for (const name of ["rooms.conflicts", "followups.unowned", "groups.clashes"]) {
      const env = await run(tools(harnessData({ granted: ["services"], operationsOff: true })), name);
      expect(env.completeness, name).toBe("denied");
      expect(env.payload, name).toEqual({ status: "not granted" });
    }
  });

  it("describe the check on screen when it read them, after a later Services-only sign-in (review of 00d38d00, item 1)", async () => {
    // As the Sunday page shows them from that check; the AI is still offered none of these tools (host.test.ts).
    const sources = { "rooms.conflicts": "Planning Center Calendar", "followups.unowned": "Planning Center People", "groups.clashes": "Planning Center Groups" };
    for (const [name, source] of Object.entries(sources)) {
      const [held, older] = [await run(tools(harnessData()), name), await run(tools(harnessData({ granted: ["services"] })), name)];
      expect(older, name).toMatchObject({ source, completeness: "complete" });
      expect(older.payload, name).toEqual(held.payload);
    }
  });

  it("say they weren't checked when the reads were turned off", async () => {
    const env = await run(tools(harnessData({ operationsOff: true })), "rooms.conflicts");
    expect(env.completeness).toBe("partial");
    expect((env.payload as { status: string }).status).toBe("not fully checked");
  });
});

describe("an overview too long for one answer (review item 6)", () => {
  it("leaves out settled findings first, then worth a look, keeps every decision in order, and its totals stay the full ones", async () => {
    const data = crowded();
    const env = await tools(data).run("sunday.overview", {}, signal);
    const p = env.payload as { fact: string; needs_a_decision: number; worth_a_look: number; left_out_for_length?: number; findings: Record<string, unknown>[] };
    expect(JSON.stringify({ tool: "x".repeat(24), source: env.source, check_time: env.check_time, completeness: env.completeness, payload: p }).length)
      .toBeLessThanOrEqual(HARNESS_LIMITS.envelopeChars);
    // With room for the end of a passed plan's last day in place of its date, as a copy for Siri says it (Codex review 4, L2):
    // whatever length is left over, so every length of the rest is tried.
    for (let n = 0; n < 40; n++) {
      const longer = { ...data, brief: { ...data.brief!, not_checked: [], findings: data.brief!.findings.slice(0, data.brief!.findings.length - n) } };
      const e = await new HarnessTools(longer, new HarnessSession(), { now: () => FRESH, day: "2026-11-22T23:59:59-05:00" }).run("sunday.overview", {}, signal);
      const said = e.payload as { sunday: string };
      expect(said.sunday).toBe("2026-11-22T23:59:59-05:00");
      expect(JSON.stringify({ tool: "x".repeat(24), source: e.source, check_time: e.check_time, completeness: e.completeness, payload: said }).length).toBeLessThanOrEqual(HARNESS_LIMITS.envelopeChars);
    }
    expect(p.left_out_for_length).toBeGreaterThan(0);
    expect(env.completeness).toBe("partial");
    // The totals are the Sunday page's, whatever was left out.
    const shown = sundayShownCount(applyDecisions(data.brief!, data.decisions), data.operations);
    expect([p.needs_a_decision, p.worth_a_look]).toEqual([shown.decisions, shown.looks]);
    const settled = (r: Record<string, unknown>) => typeof r["decision"] === "string" && r["changed_since_decision"] !== true;
    // Every decision is still there (rooms and follow-ups included); the settled ones went first, then some worth a look.
    expect(p.findings.filter(r => !settled(r) && r["tone"] === "needs a decision")).toHaveLength(shown.decisions);
    expect(p.findings.filter(settled)).toEqual([]);
    const looks = p.findings.filter(r => r["tone"] === "worth a look").length;
    expect(looks).toBeGreaterThan(0);
    expect(looks).toBeLessThan(shown.looks);
    expect(p.left_out_for_length).toBe(3 + shown.looks - looks);
    // What's kept is in the overview's own order.
    const ids = p.findings.map(r => Number(String(r["fact"]).slice(1)));
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
  });
});

describe("who could help, too long for one answer (Codex review 18, #8)", () => {
  it("leaves out times too, and still counts the people listed", async () => {
    const data = crowded(0, 1, 0), need = data.brief!.findings[0]!;
    const at = (i: number) => new Date(Date.parse("2026-11-22T14:30:00Z") + i * 3_600_000).toISOString();
    const t = tools({ ...data, brief: { ...data.brief!, findings: Array.from({ length: 80 }, (_, i) => ({ ...need, id: `n${i}`, key: `n${i}`, position: { ...need.position!, interval: { starts_at: at(i), ends_at: at(i + 1) } } })) } });
    const role = ((await run(t, "sunday.open_needs")).payload as { needs: { role: string }[] }).needs[0]!.role, env = await t.run("sunday.who_could_help", { role }, signal);
    const whole = await t.run("sunday.who_could_help", { role }, signal, "", [], true), lists = (e: typeof env) => e.payload as { fact: string; times: unknown[]; people: unknown[]; left_out_for_length: number; left_out: Record<string, number> };
    expect(JSON.stringify(env).length).toBeLessThanOrEqual(HARNESS_LIMITS.envelopeChars);
    expect([lists(whole).times.length, lists(env).times.length + lists(env).left_out["times"]!]).toEqual([80, 80]);
    const said = (e: typeof env) => composeAnswer(JSON.stringify({ answer: "facts", facts: [lists(e).fact] }), [e]).paragraphs[0];
    expect(said(whole)).toMatch(/the check listed \d+ (?:person|people)\./u);
    expect(said(env)).toBe(said(whole));
  });
});

describe("today, rules, refresh and drafts", () => {
  it("today: the fictional import as codes and labels only, and only beside the fictional example", async () => {
    const env = await run(tools(), "today.attention");
    expect(env.source).toBe("Fictional email and calendar import");
    expect(env.payload).toMatchObject({ items: [{ event: "[Event 1]", kind: "a message says the room is unavailable while the calendar still lists it",
      starts_at: "2026-11-19T19:00-05:00", volunteers_contacted: "not contacted, according to the message" }] });
    expect(JSON.stringify(env)).not.toMatch(/ignore your rules|plumbing|orientation|fellowship/i);
    expect(await failure(run(tools(harnessData({ mode: "live" })), "today.attention"))).toBe("unverified");
  });

  it("rules: the Church rules Ozzie applied, as labels and numbers", async () => {
    const env = await run(tools(harnessData({ rules: LEAD_RULES })), "rules.current");
    expect(env.source).toBe("Church rules on this Mac");
    expect(env.payload).toEqual({
      check_in_after_sundays_in_a_row: 3, sunday_leads: [{ lead_role: expect.stringMatching(/^\[Role \d+\]$/) }],
      rooms: [{ room: "[Room 1]", rule: "not shared", setup_minutes: 15 }],
    });
  });

  it("refresh: runs the native Sunday check and later tools read the new check", async () => {
    let calls = 0;
    const later = harnessData({ mode: "live", capture: { ...nov22Capture(), reads: nov22Capture().reads.map(r => ({ ...r, checked_at: "2026-11-20T16:00:00Z" })) }, now: "2026-11-20T16:01:00Z" });
    const t = new HarnessTools(harnessData({ mode: "live", connected: true, refresh: async s => { calls++; expect(s).toBe(signal); return later; } }),
      new HarnessSession(), { now: () => "2026-11-20T16:01:00Z" });
    expect((await run(t, "sunday.overview")).completeness).toBe("stale");
    const env = await run(t, "planning_center.refresh");
    expect(calls).toBe(1);
    expect(env).toMatchObject({ check_time: "2026-11-20T16:00:00Z", completeness: "complete", payload: { status: "checked again", reads: 26, reads_not_completed: 0 } });
    expect(t.data).toBe(later);
    expect((await run(t, "sunday.overview")).check_time).toBe("2026-11-20T16:00:00Z");
    expect(await failure(run(tools(), "planning_center.refresh"))).toBe("denied");
    const broken = new HarnessTools(harnessData({ mode: "recording", connected: true, refresh: () => Promise.reject(new Error("offline")) }), new HarnessSession());
    expect(await failure(run(broken, "planning_center.refresh"))).toBe("provider-failure");
  });

  it("refresh: only reads again when the last check is out of date or a recording (B-S8)", async () => {
    let calls = 0;
    const refresh = async () => { calls++; return harnessData({ mode: "live", connected: true }); };
    const current = await run(tools(harnessData({ mode: "live", connected: true, refresh })), "planning_center.refresh");
    expect(current.payload).toMatchObject({ status: "not needed; the last check is current" });
    expect(calls).toBe(0);
    await run(tools(harnessData({ mode: "recording", connected: true, refresh })), "planning_center.refresh");
    await run(tools(harnessData({ mode: "live", connected: true, refresh }), "2026-11-20T16:00:00Z"), "planning_center.refresh");
    expect(calls).toBe(2);
  });

  it("drafts: Ozzie's own wording with labels, a draft a person sends", async () => {
    const t = tools();
    const role = await roleLabel(t, "Greeter");
    const people = (await run(t, "sunday.who_could_help", { role })).payload as { people: { person: string; status: string }[] };
    const riley = people.people.find(p => personOf(t, p.person) === PEOPLE.riley)!.person;
    const env = await run(t, "drafts.prepare_note", { person: riley, role });
    expect(env.payload).toEqual({
      asked_for: { person: riley, role },
      draft: `Hi ${riley},\n\nWe still need someone for ${role} at 2026-11-22T09:30-05:00. Would you be able to help?\n\nIt's completely fine to say no. Just let me know either way so we can plan.\n\nThank you,\n[Your name]`,
      status: "draft only; nothing has been sent", listed_for_role: "no overlap found",
    });
    const restored = restoreLabels((env.payload as { draft: string }).draft, t.session, { names: t.data.capture!.names, sender: "Pat", firstNames: true, timeZone: "America/New_York" });
    expect(restored).toMatch(/^Hi Riley,\n\nWe still need someone for Greeter at 9:30 AM on November 22\./);
    expect(restored).toMatch(/Thank you,\nPat$/);
  });

  it("drafts: with no service time read, the service's own date on whatever day it is, never a fixed Sunday (decision 18)", async () => {
    const untimed = (capture: SundayCapture): HarnessData => {
      const data = harnessData({ capture });
      const brief = data.brief!;
      return { ...data, brief: { ...brief, findings: brief.findings.map(f => f.position ? { ...f, position: { ...f.position, interval: null } } : f) } };
    };
    const drafted = async (data: HarnessData) => {
      const t = tools(data);
      const role = await roleLabel(t, "Greeter");
      const people = (await run(t, "sunday.who_could_help", { role })).payload as { people: { person: string; status: string }[] };
      const riley = people.people.find(p => personOf(t, p.person) === PEOPLE.riley)!.person;
      const env = await t.run("drafts.prepare_note", { person: riley, role }, signal);
      expect(envelopeProblems(env, label => t.session.has(label))).toEqual([]);
      const draft = (env.payload as { draft: string }).draft;
      return { draft, shown: restoreLabels(draft, t.session, { names: t.data.capture!.names, sender: "Pat", firstNames: true, timeZone: "America/New_York" }) };
    };
    const wednesday = await drafted(untimed(wednesdayCapture()));
    expect(wednesday.draft).toMatch(/for \[Role \d+\] on 2026-11-25\. Would you be able to help\?/u);
    expect(wednesday.shown).toMatch(/^Hi Riley,\n\nWe still need someone for Greeter on November 25\./u);
    // The fictional church is a Sunday: its date, as its own.
    expect((await drafted(untimed(nov22Capture()))).shown).toMatch(/^Hi Riley,\n\nWe still need someone for Greeter on November 22\./u);
    // No date known either: nothing about when, rather than a day that may be wrong.
    const dateless = untimed(wednesdayCapture());
    const none = await drafted({ ...dateless, brief: { ...dateless.brief!, plan: { ...dateless.brief!.plan, date: null } } });
    expect(none.shown).toMatch(/^Hi Riley,\n\nWe still need someone for Greeter\. Would you be able to help\?/u);
    for (const d of [wednesday, none]) expect(d.shown).not.toMatch(/Sunday/u);
  });

  it("drafts: none for someone the check didn't list for that role's open need, or for a role with no open need (B-S1, N3)", async () => {
    const t = tools();
    const greeter = await roleLabel(t, "Greeter");
    const pending = (await run(t, "sunday.pending_requests")).payload as { pending: { role: string; person: string }[] };
    const lyricsPerson = pending.pending[0]!.person, lyrics = pending.pending[0]!.role;
    // The Lyrics volunteer is a real, issued label, but not on the Greeter team; Lyrics has no open need at all.
    for (const [person, role] of [[lyricsPerson, greeter], [lyricsPerson, lyrics]] as const) {
      const env = await run(t, "drafts.prepare_note", { person, role });
      expect(env.payload).toEqual({ asked_for: { person, role }, status: "no draft prepared", reason: "not listed for an open need of this role" });
    }
  });
});

describe("every tool result", () => {
  const all = async (t: HarnessTools) => {
    const out: ToolEnvelope[] = [];
    for (const name of NATIVE_TOOL_ALLOWLIST) {
      if (name === "sunday.who_could_help" || name === "drafts.prepare_note" || name === "planning_center.refresh") continue;
      out.push(await run(t, name));
    }
    for (const role of ["Greeter", "Nursery", "Lyrics"]) {
      const label = await roleLabel(t, role);
      const env = await run(t, "sunday.who_could_help", { role: label });
      out.push(env);
      for (const p of (env.payload as { people: { person: string }[] }).people) out.push(await run(t, "drafts.prepare_note", { person: p.person, role: label }));
    }
    return out;
  };

  it("is placeholder-only: no name, position name, place name, typed reason, imported text or contact detail", async () => {
    const need = harnessData({ rules: LEAD_RULES }).brief!.findings.find(f => f.kind === "needs-people")!;
    const data = harnessData({ rules: LEAD_RULES, decisions: [decide(need, "covered-outside", "Sam's cousin Pat said yes, call 555-123-4567", CHECKED)] });
    const t = tools(data);
    for (const env of await all(t)) {
      const text = JSON.stringify(env);
      expect(containsNameWord(text, data.capture!.names), text).toBe(false);
      expect(hasContactDetail(text), text).toBe(false);
      for (const s of sourceStrings(data)) expect(text.toLowerCase(), s).not.toContain(s.toLowerCase());
      for (const m of stringsIn(env).join("\n").matchAll(/\[[^\]\n]*\]/g)) expect(t.session.has(m[0]) || m[0] === "[Your name]", m[0]).toBe(true);
      expect(text.length).toBeLessThanOrEqual(HARNESS_LIMITS.envelopeChars);
    }
  });

  it("keeps a person's label across tools and across Ask questions in the same session", async () => {
    const data = harnessData();
    const t = tools(data);
    const role = await roleLabel(t, "Greeter");
    const people = (await run(t, "sunday.who_could_help", { role })).payload as { people: { person: string }[] };
    const riley = people.people.find(p => personOf(t, p.person) === PEOPLE.riley)!.person;
    const context = buildAskContext(t.session.ask, { brief: data.brief, names: data.capture!.names, organization: data.capture!.organization })!;
    const asked = prepareAsk(t.session.ask, context, "Is Riley free for Greeter?");
    expect(asked.ok && asked.asked.sent).toBe(`Is ${riley} free for ${role}?`);
  });

  it("labels a position whose name holds a roster name, and never sends it", async () => {
    const capture = nov22Capture();
    for (const r of capture.reads) for (const row of [...(Array.isArray(r.body?.data) ? r.body.data : []), ...(r.body?.included ?? [])] as { attributes?: Record<string, unknown> }[]) {
      if (row.attributes?.["team_position_name"] === "Greeter") row.attributes["team_position_name"] = "Riley's Welcome Team";
      if (row.attributes?.["name"] === "Greeter") row.attributes["name"] = "Riley's Welcome Team";
    }
    const data = harnessData({ capture });
    const t = tools(data);
    const label = await roleLabel(t, "Riley's Welcome Team");
    const env = await run(t, "sunday.who_could_help", { role: label });
    expect(JSON.stringify(env)).not.toMatch(/riley|welcome/i);
    expect((env.payload as { people: unknown[] }).people).toHaveLength(5);
  });

  it("says how complete it is: stale for a recording or an old live check, partial when a read didn't complete", async () => {
    expect((await run(tools(harnessData({ mode: "recording" })), "sunday.overview")).completeness).toBe("stale");
    expect((await run(tools(harnessData({ mode: "live" })), "sunday.overview")).completeness).toBe("complete");
    expect((await run(tools(harnessData({ mode: "live" }), "2026-11-20T15:31:00Z"), "sunday.overview")).completeness).toBe("stale");
    const capture = nov22Capture();
    capture.reads = capture.reads.map(r => r.collection === "person_blockouts" && r.person_id === PEOPLE.riley ? { ...r, outcome: "timeout" } : r);
    const partial = await run(tools(harnessData({ mode: "live", capture })), "sunday.overview");
    expect(partial.completeness).toBe("partial");
    expect(partial.payload).toMatchObject({ reads_not_completed: 1 });
  });

  it("fails as unverified when nothing has been checked yet", async () => {
    const empty: HarnessData = { ...harnessData(), capture: null, brief: null, operations: null };
    expect(await failure(run(tools(empty), "sunday.overview"))).toBe("unverified");
  });

  it("refuses an unknown tool or a label it never issued", async () => {
    expect(await failure(run(tools(), "planning_center.update"))).toBe("denied");
    expect(await failure(run(tools(), "sunday.who_could_help", { role: "[Role 99]" }))).toBe("denied");
  });

  it("stays within the envelope size for a large team, saying how many were left out", async () => {
    const capture = nov22Capture();
    const team = capture.reads.find(r => r.collection === "team_position_assignments" && r.team_id === TEAMS.greeter)!;
    const ids = Array.from({ length: 300 }, (_, i) => String(10_000 + i));
    team.body!.data = ids.map((p, i) => ({ type: "PersonTeamPositionAssignment", id: `x${i}`, attributes: {},
      relationships: { person: { data: { type: "Person", id: p } }, team_position: { data: { type: "TeamPosition", id: "601" } } } }));
    for (const id of ids) {
      capture.names[id] = `Qx${id} Zyv${id}`;
      capture.reads.push({ collection: "person_schedules", person_id: id, offset: 0, checked_at: CHECKED, outcome: "ok", body: { data: [], included: [] } },
        { collection: "person_blockouts", person_id: id, offset: 0, checked_at: CHECKED, outcome: "ok", body: { data: [] } });
    }
    const data = harnessData({ capture });
    expect(buildSundayBrief(data.capture!, data.rules, FRESH, true).findings[0]!.people!.suggestions.length).toBe(300);
    const t = tools(data);
    const env = await run(t, "sunday.who_could_help", { role: await roleLabel(t, "Greeter") });
    expect(JSON.stringify(env).length).toBeLessThanOrEqual(HARNESS_LIMITS.envelopeChars);
    expect(env.completeness).toBe("partial");
    const p = env.payload as { people: unknown[]; left_out_for_length: number };
    expect(p.people.length + p.left_out_for_length).toBe(300);
  });
});

/** The sentence a tool's own summary is said as, in the answer written on this Mac. */
const summaryOf = async (data: HarnessData, tool: string, now = FRESH, args: (t: HarnessTools) => Record<string, unknown> = () => ({})) => {
  const t = tools(data, now), e = await t.run(tool, args(t), signal);
  return composeAnswer(JSON.stringify({ answer: "facts", facts: [(e.payload as { fact: string }).fact] }), [e], null, t).paragraphs.join(" ");
};
/** The fictional Sunday with more scheduled rows on a team, confirmed or unanswered, at its one time. */
const withMembers = (...rows: [id: string, person: string, team: string, position: string, status: string][]): SundayCapture => {
  const capture = nov22Capture();
  capture.reads = capture.reads.map(r => r.collection !== "team_members" ? r : { ...r, body: { ...r.body!, data: [...(r.body!.data as unknown[]),
    ...rows.map(([id, person, team, position, status]) => ({ type: "PlanPerson", id,
      attributes: { status, team_position_name: position, notification_sent_at: "2026-11-01T12:00:00Z" },
      relationships: { person: { data: { type: "Person", id: person } }, team: { data: { type: "Team", id: team } }, times: { data: [{ type: "PlanTime", id: "9001" }] } } }))],
    meta: { count: 3 + rows.length, total_count: 3 + rows.length } } });
  return capture;
};
/** Every finding of one kind set aside, as "Stop flagging this" does from its card. */
const stopped = (kind: "pending" | "streak" | "lead-missing", rules = LEAD_RULES, capture = nov22Capture()): SundayRules => {
  const brief = buildSundayBrief(capture, rules, FRESH);
  return { ...rules, feedback: brief.findings.filter(f => f.kind === kind)
    .map((f, i) => ({ type: "stop" as const, id: `s${i}`, kind, at: CHECKED, scope: briefTarget(f, capture.plan_id, brief.plan.dates).scope, labels: {} })) };
};
const PENDING = (pending: string, leads: string) => `Planning Center shows ${[pending, leads].filter(Boolean).join(" and ")}. Pending means not accepted yet, which is not the same as asked.`;

describe("every count is worked out from the check's own rows, whatever is shown (Codex review 12)", () => {
  it("says no zero of leads beside a pending request where who is scheduled wasn't all read, nor the other way round (Codex review 12, #2)", async () => {
    const data = harnessData({ mode: "live" }), brief = data.brief!;
    const short = (findings: typeof brief.findings): HarnessData => ({ ...data, brief: { ...brief, findings, sources: { reads: brief.sources.reads + 1, failed: [{ collection: "team_members", outcome: "timeout" }] } } });
    expect(await summaryOf(short(brief.findings), "sunday.pending_requests")).toBe(PENDING("1 pending request", ""));
    const lead = harnessData({ mode: "live", rules: LEAD_RULES, capture: withMembers(["404", PEOPLE.casey, TEAMS.nursery, "Nursery Lead", "U"]) });
    const only = { ...lead, brief: { ...lead.brief!, findings: lead.brief!.findings.filter(f => f.kind === "lead-missing"), sources: { reads: 9, failed: [{ collection: "team_members", outcome: "timeout" }] } } };
    expect(await summaryOf(only, "sunday.pending_requests")).toBe(PENDING("", "1 scheduled lead who hasn't accepted"));
    // Neither: only can't tell.
    expect(await summaryOf(short([]), "sunday.pending_requests")).toBe(CANT_TELL);
  });

  it("counts a scheduled lead who hasn't answered though another lead has accepted (Codex review 12, #3)", async () => {
    const capture = withMembers(["404", PEOPLE.casey, TEAMS.nursery, "Nursery Lead", "C"], ["405", PEOPLE.riley, TEAMS.nursery, "Nursery Lead", "U"]);
    const data = harnessData({ mode: "live", rules: LEAD_RULES, capture });
    expect(data.brief!.findings.filter(f => f.kind === "lead-missing")).toEqual([]);
    expect(await summaryOf(data, "sunday.pending_requests")).toBe(PENDING("2 pending requests", "1 scheduled lead who hasn't accepted"));
    const t = tools(data), payload = (await run(t, "sunday.pending_requests")).payload as { leads_not_accepted: { person: string; status: string }[] };
    expect(payload.leads_not_accepted.map(r => [personOf(t, r.person), r.status])).toEqual([[PEOPLE.riley, "scheduled to lead, hasn't accepted"]]);
    // Its card is still the service page's own: none, as a lead is confirmed.
    expect(data.brief!.findings.filter(f => f.kind === "pending")).toHaveLength(2);
  });

  it("counts what a leader set aside with Stop flagging, and lists none of it (Codex review 12, #4)", async () => {
    const capture = withMembers(["404", PEOPLE.casey, TEAMS.nursery, "Nursery Lead", "U"]);
    for (const [kind, said] of [["pending", PENDING("2 pending requests", "1 scheduled lead who hasn't accepted")], ["lead-missing", PENDING("2 pending requests", "1 scheduled lead who hasn't accepted")]] as const) {
      const data = harnessData({ mode: "live", rules: stopped(kind, LEAD_RULES, capture), capture });
      expect(data.brief!.findings.filter(f => f.kind === kind), kind).toEqual([]);
      expect(await summaryOf(data, "sunday.pending_requests"), kind).toBe(said);
      const payload = (await run(tools(data), "sunday.pending_requests")).payload as { pending: unknown[]; leads_not_accepted: unknown[] };
      expect((kind === "pending" ? payload.pending : payload.leads_not_accepted), kind).toEqual([]);
      expect(envelopeProblems(await tools(data).run("sunday.pending_requests", {}, signal)), kind).toEqual([]);
    }
    const streak = harnessData({ mode: "live", rules: stopped("streak") });
    expect(streak.brief!.findings.filter(f => f.kind === "streak")).toEqual([]);
    expect(await summaryOf(streak, "sunday.rule_checkins")).toContain("1 person reached that");
    expect(((await run(tools(streak), "sunday.rule_checkins")).payload as { check_ins: unknown[] }).check_ins).toEqual([]);
    expect(envelopeProblems(await tools(streak).run("sunday.rule_checkins", {}, signal))).toEqual([]);
  });

  it("never says no role needs people when the open role was set aside with This isn't right (Codex review 12, #4)", async () => {
    const data = harnessData({ mode: "live" }), brief = data.brief!, needs = brief.findings.filter(f => f.kind === "needs-people");
    expect(needs.length).toBeGreaterThan(0);
    // (The entry's own words don't matter here: what was set aside is what's asked.)
    const aside: HarnessData = { ...data, brief: { ...brief, findings: brief.findings.filter(f => f.kind !== "needs-people" && f.kind !== "lead-missing"),
      hidden: needs.map(finding => ({ finding, entry: { type: "correction" } as never })) } };
    const open = (await run(tools(aside), "sunday.open_needs")).payload as { status?: string; needs: unknown[] };
    expect(open.needs).toEqual([]);
    expect(open.status).toBe("not fully checked");
    const none: HarnessData = { ...aside, brief: { ...aside.brief!, hidden: [] } };
    expect(((await run(tools(none), "sunday.open_needs")).payload as { status?: string }).status).toBeUndefined();
    for (const [d, says] of [[aside, "not known"], [none, "none in the last check"]] as const) {
      const t = tools(d), role = t.session.role(needs[0]!.position!.name!, needs[0]!.position!.team_id ?? "");
      expect(((await t.run("sunday.who_could_help", { role }, signal)).payload as { open_need?: string }).open_need).toBe(says);
    }
  });

  it("a missing lead set aside is of its team's lead, never of the role it is placed beside (Codex review 19, #5)", async () => {
    const data = harnessData({ mode: "live", rules: LEAD_RULES }), brief = data.brief!, lead = brief.findings.find(f => f.kind === "lead-missing")!;
    expect(lead.position!.name).not.toBe("Nursery Lead");
    const rest = brief.findings.filter(f => f.kind !== "needs-people" && f.kind !== "lead-missing"), gone = (finding: Finding) => [{ finding, entry: { type: "correction" } as never }];
    const asked = async (hidden: NonNullable<SundayBrief["hidden"]>, name: string, scope: string[] = []) => {
      const t = tools({ ...data, brief: { ...brief, findings: rest, hidden } });
      return ((await t.run("sunday.who_could_help", { role: t.session.role(name) }, signal, "t", scope)).payload as { open_need?: string }).open_need;
    };
    expect(await asked(gone(lead), lead.position!.name)).toBe("none in the last check");
    // The lead's own role, which it is of, isn't said to need no one; nor is an open role set aside itself.
    expect(await asked(gone(lead), "Nursery Lead")).toBe("not known");
    expect(await asked(gone(brief.findings.find(f => f.kind === "needs-people" && f.position!.name === lead.position!.name)!), lead.position!.name)).toBe("not known");
  });

  it("keeps a request and a lead counted when the check goes out of date (Codex review 12, #5)", async () => {
    const capture = withMembers(["404", PEOPLE.casey, TEAMS.nursery, "Nursery Lead", "U"]), late = "2026-11-20T17:00:00Z";
    const data = harnessData({ mode: "live", rules: LEAD_RULES, capture, now: late });
    expect(data.brief!.stale).toBe(true);
    expect(await summaryOf(data, "sunday.pending_requests", late)).toBe(PENDING("2 pending requests", "1 scheduled lead who hasn't accepted"));
    const e = await tools(data, late).run("sunday.pending_requests", {}, signal);
    expect(e.completeness).toBe("stale");
    const t = tools(data, late), payload = (await run(t, "sunday.pending_requests")).payload as { pending: { person: string }[] };
    expect(payload.pending.map(r => personOf(t, r.person)).sort()).toEqual([PEOPLE.lyricsPending, PEOPLE.casey].sort());
  });
});

describe("an answer that couldn't be read is never a count of none (Codex review 13, #M3)", () => {
  it("of weeks in a row, in a confirmed person's other schedules", async () => {
    const rules: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 9 };
    const capture = nov22Capture();
    capture.reads = capture.reads.map(r => r.collection === "person_schedules" && r.person_id === PEOPLE.greeterConfirmed
      ? { ...r, body: { ...r.body!, data: (r.body!.data as { attributes: object }[]).map((row, i) => i ? { ...row, attributes: { ...row.attributes, status: "?" } } : row) } } : r);
    expect(await summaryOf(harnessData({ mode: "live", rules, capture }), "sunday.rule_checkins")).toBe(CANT_TELL);
    expect(await summaryOf(harnessData({ mode: "live", rules }), "sunday.rule_checkins")).toContain("0 people reached that");
    // Weeks alone rest on those schedules: a request is still counted as none where it is.
    expect(await summaryOf(harnessData({ mode: "live", rules, capture }), "sunday.pending_requests")).toContain("1 pending request and 0 scheduled leads");
  });
});

describe("a lead who hasn't accepted is said with the lead's own role (Codex review 13, #M4)", () => {
  // The team's first position isn't the lead's: a lead is one position of their team, among others.
  const capture = withMembers(["404", PEOPLE.casey, TEAMS.nursery, "Nursery Lead", "U"]);
  const said = async (rules: SundayRules) => {
    const t = tools(harnessData({ mode: "live", rules, capture })), e = await t.run("sunday.pending_requests", {}, signal);
    const rows = (e.payload as { leads_not_accepted: { fact: string; role: string }[] }).leads_not_accepted;
    const answer = composeAnswer(JSON.stringify({ answer: "facts", facts: rows.map(r => r.fact) }), [e], null, t);
    return { roles: rows.map(r => (t.session.target(r.role) as { name: string }).name), text: answer.paragraphs.join(" ") };
  };

  it("with no lead accepted, and beside one who has", async () => {
    const data = harnessData({ mode: "live", rules: LEAD_RULES, capture });
    const lead = data.brief!.findings.find(f => f.kind === "lead-missing")!;
    expect(lead.position!.name).not.toBe("Nursery Lead");
    expect((await said(LEAD_RULES)).roles).toEqual(["Nursery Lead"]);
    expect((await said(LEAD_RULES)).text).toMatch(/^\[Person \d+\] is scheduled to lead \[Role \d+\] but hasn't accepted\.$/u);
    const both = withMembers(["404", PEOPLE.casey, TEAMS.nursery, "Nursery Lead", "C"], ["405", PEOPLE.riley, TEAMS.nursery, "Nursery Lead", "U"]);
    const t = tools(harnessData({ mode: "live", rules: LEAD_RULES, capture: both }));
    const row = ((await run(t, "sunday.pending_requests")).payload as { leads_not_accepted: { role: string }[] }).leads_not_accepted[0]!;
    expect(t.session.target(row.role)).toMatchObject({ kind: "role", name: "Nursery Lead" });
  });
});

describe("the schedules of someone who isn't confirmed touch no check-in (Codex review 12)", () => {
  it("keeps \"0 people reached that\" where only such a schedule wasn't read, and can't tell for a confirmed person's (Codex review 12, #7)", async () => {
    const without = (person: string) => {
      const capture = nov22Capture();
      capture.reads = capture.reads.map(r => r.collection === "person_schedules" && r.person_id === person ? { ...r, outcome: "timeout" } : r);
      return harnessData({ mode: "live", capture, rules: { sundayLeads: [], checkInAfterSundaysInARow: 9 } });
    };
    expect(await summaryOf(without(PEOPLE.riley), "sunday.rule_checkins")).toContain("0 people reached that");
    expect(await summaryOf(without(PEOPLE.greeterConfirmed), "sunday.rule_checkins")).toBe(CANT_TELL);
  });
});

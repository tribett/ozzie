// What Ask counts and what it masks are two things (security review of issues 227 and 229): the names of a check that
// doesn't count now, one of a service that has passed, are still labelled in a typed question and still stop a task that
// holds one, and they are in nothing that is written out. Fixed fictional data only.
import { describe, expect, it } from "vitest";
import { REFUSALS } from "../../src/ask.js";
import { nov22Capture } from "../../src/fictional-sunday.js";
import { withFictionalOperations } from "../../src/fictional-operations.js";
import { bundledSkills } from "../../src/harness/bundled-skills.js";
import type { AgentStepRequest } from "../../src/harness/contract.js";
import { ASK_SKILL, composeAnswer, Harness, localNames, withNames, type HarnessData } from "../../src/harness/index.js";
import { HarnessTools, LocalNames } from "../../src/harness/tools.js";
import { HarnessSession } from "../../src/harness/session.js";
import { PiLoop } from "../../src/harness/pi-loop.js";
import { TsLoop } from "../../src/harness/ts-loop.js";
import { sharedEnvelopes } from "../../mcp/snapshot.js";
import { buildSundayBrief } from "../../src/sunday-brief.js";
import { sundayOperations } from "../../src/operations-capture.js";
import { wednesdayCapture } from "../fixtures/service-days/wednesday.js";

const rules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const skills = await bundledSkills();
/** The check that has passed: its greeters are called something else, and it alone read a room. */
const passed = withFictionalOperations(JSON.parse(JSON.stringify(nov22Capture()).replaceAll('"Greeter"', '"Candle Lighter"')) as ReturnType<typeof nov22Capture>);
const counted = { ...wednesdayCapture(), plan_id: "94000001" };
const data = (masked: boolean): HarnessData => ({
  capture: counted, brief: buildSundayBrief(counted, rules, counted.completed_at), operations: null, decisions: [], rules, attention: null, granted: ["services"], mode: "live", connected: true,
  ...(masked ? { masked: localNames([{ capture: passed, brief: buildSundayBrief(passed, rules, passed.completed_at), operations: sundayOperations(passed, rules, { now: passed.completed_at }), rules }]) } : {}),
});
const requests: AgentStepRequest[] = [];
const make = (d: HarnessData) => new Harness({ workspace_id: "w", data: d, skills, runtime: new TsLoop(), macZone: "America/New_York",
  model: async r => { requests.push(structuredClone(r)); return { content: '{"answer":"not-covered"}', tool_calls: [], finish: "stop" }; } });
const NAMED = /Candle|Lighter|Sanctuary|Welcome follow-up|first-time guest/iu;

describe("the names of a check that doesn't count", () => {
  it("are labelled in a typed question, and none of them is in any request", async () => {
    const question = "Could the Candle Lighter team open the Sanctuary (fictional) early?";
    // Without them the question would go as typed: what these tests hold back.
    expect(make(data(false)).prepare(question)).toMatchObject({ ok: true, question });
    const h = make(data(true)), out = await h.ask(question);
    if (!out.ok) throw new Error(out.refusal);
    expect(out.task.question).toMatch(/^Could the \[Role \d+\] team open the \[Room \d+\] early\?$/u);
    expect(requests.length).toBeGreaterThan(0);
    for (const r of requests) expect(JSON.stringify(r)).not.toMatch(NAMED);
    // Put back on this Mac only.
    expect(h.restore(out.task.question!)).toContain("Candle Lighter");
    expect(h.restore(out.task.question!)).toContain("Sanctuary (fictional)");
  });

  it.each(["Is the Candle Lighter spot open?", "Is the Sanctuary (fictional) free?", "Who has Welcome follow-up (fictional)?", "Is Call a first-time guest late?"])("stop a task that still holds one: %s", question => {
    const task = { id: "00000000-0000-4000-8000-0000000000c1", kind: "ask" as const, skill_id: ASK_SKILL, question, workspace_id: "w", created_at: counted.completed_at };
    expect(make(data(false)).check(task)).toBeNull();
    expect(make(data(true)).check(task)).toBe("egress");
  });

  /** The check with a role held only in a team's assignments, one only in someone's schedule for another day, and one only on a declined row. */
  const ELSEWHERE = ["Lantern Keeper", "Loft Warden", "Bell Ringer"];
  const withRoles = (c: typeof counted): typeof counted => {
    const out = structuredClone(c), body = (collection: string) => out.reads.find(r => r.collection === collection && Array.isArray(r.body?.data) && r.body.data.length > 0)!.body!;
    (body("team_position_assignments").included as unknown[]).push({ type: "TeamPosition", id: "880001", attributes: { name: ELSEWHERE[0] } });
    const plan = { data: { type: "Plan", id: "999" } };
    (body("person_schedules").data as unknown[]).push({ type: "Schedule", id: "880002", attributes: { status: "C", team_position_name: ELSEWHERE[1], sort_date: "2026-12-13T09:00:00Z" }, relationships: { plan } });
    const member = (body("team_members").data as { id: string; attributes: object }[])[0]!;
    (body("team_members").data as unknown[]).push({ ...member, id: "880003", attributes: { ...member.attributes, status: "D", team_position_name: ELSEWHERE[2] } });
    return out;
  };
  it.each(["the check on screen", "another check held"])("every role %s names is kept in, wherever it names it: a team's assignments, a schedule, a declined row", async where => {
    const c = withRoles(counted), brief = buildSundayBrief(c, rules, c.completed_at);
    const d: HarnessData = where === "the check on screen" ? { ...data(false), capture: c, brief } : { ...data(false), masked: localNames([{ capture: c, brief, operations: null, rules }]) };
    const from = requests.length, h = make(d);
    for (const role of ELSEWHERE) {
      const out = await h.ask(`Does the ${role} team need anyone?`);
      if (!out.ok) throw new Error(out.refusal);
      expect(out.task.question, role).toMatch(/^Does the \[Role \d+\] team need anyone\?$/u);
      expect(h.restore(out.task.question!)).toBe(`Does the ${role} team need anyone?`);
      expect(h.check({ id: "00000000-0000-4000-8000-0000000000c1", kind: "ask", skill_id: ASK_SKILL, question: `Is ${role} open?`, workspace_id: "w", created_at: c.completed_at }), role).toBe("egress");
    }
    expect(requests.length).toBeGreaterThan(from);
    for (const r of requests.slice(from)) for (const role of ELSEWHERE) expect(JSON.stringify(r)).not.toContain(role);
  });

  it.each([["on another team's list alone", true], ["only a check that doesn't count has", false]] as const)("a role %s is never said to have no open need: this check couldn't tell", async (_, own) => {
    const c = own ? withRoles(counted) : counted, role = own ? ELSEWHERE[0]! : "Candle Lighter";
    const h = make({ ...data(!own), capture: c }), sent = h.prepare(`Is ${role} covered?`);
    if (!sent.ok) throw new Error(sent.refusal);
    const label = /\[Role \d+\]/u.exec(sent.question)![0], read = await h.tools.run("sunday.who_could_help", { role: label }, new AbortController().signal);
    expect(read.payload).toMatchObject({ open_need: "not known", people: [] });
    const facts = [(read.payload as { fact: string }).fact];
    expect(composeAnswer(JSON.stringify({ answer: "facts", facts }), [read], null).paragraphs.map(p => h.restore(p)).join(" "))
      .toBe(`The check couldn't tell whether ${role} needs anyone, so Ozzie doesn't list anyone for it.`);
  });

  it("a role only kept in moves no other label's number unless it is asked about, however it is typed", () => {
    const c = withRoles(counted), brief = buildSundayBrief(c, rules, c.completed_at);
    const kept = { ...data(true), capture: c, brief }, next = (h: Harness) => { h.prepare("What still needs a decision?"); return h.session.role("A role met later"); };
    // The same brief from a check that holds none of them.
    expect(next(make(kept))).toBe(next(make({ ...data(false), brief })));
    for (const typed of ["LANTERN   keeper", "L\u00e1ntern Keeper", "candle lighter"]) {
      const out = make(kept).prepare(`Is ${typed} covered?`);
      expect(out.ok && out.question, typed).toMatch(/^Is \[Role \d+\] covered\?$/u);
    }
  });

  it("people and services too: a person by either name two checks have, and a service that is none of this check's is refused", () => {
    const [id, name] = Object.entries(counted.names)[0]!;
    const names = localNames([{ capture: { ...passed, names: { [id]: "Juniper Fallowmere", "99000001": "Corin Ashvale" } }, brief: null, operations: null, rules }], ["Harvest Gathering", "Harvest Gathering"]);
    const h = make({ ...data(false), masked: names });
    const sent = h.prepare(`Could ${name}, Juniper Fallowmere and Corin Ashvale all greet?`);
    if (!sent.ok) throw new Error(sent.refusal);
    // (Both of the first person's names are theirs, so they are said once, by the one they have now; Codex review 24, #5.)
    expect(sent.question).toMatch(/^Could \[Person \d+\] and \[Person \d+\] all greet\?$/u);
    expect(h.restore(sent.question)).toBe(`Could ${name} and Corin Ashvale all greet?`);
    const task = (question: string) => ({ id: "00000000-0000-4000-8000-0000000000c1", kind: "ask" as const, skill_id: ASK_SKILL, question, workspace_id: "w", created_at: counted.completed_at });
    for (const question of ["Is Corin Ashvale free?", "Is Juniper Fallowmere free?", "Is Harvest Gathering covered?"]) {
      expect(make(data(false)).check(task(question)), question).toBeNull();
      expect(h.check(task(question)), question).toBe("egress");
    }
    expect(h.prepare("Is Harvest Gathering covered?")).toEqual({ ok: false, refusal: REFUSALS.name });
    // One service watched, as always: its own name is asked about as typed.
    expect(make({ ...data(false), masked: localNames([], []) }).prepare("Is Harvest Gathering covered?")).toMatchObject({ ok: true });
    expect(JSON.stringify({ ...data(false), masked: names })).not.toMatch(/Juniper|Ashvale|Harvest/u);
  });

  it("with no service counted, a question naming one is told that one's own line, read or not, and nothing read at all is said of none", () => {
    const waiting = "Ozzie is waiting for the next Harvest Gathering plan in Planning Center.";
    const none = (services: NonNullable<HarnessData["services"]>) => make({ ...data(false), brief: null, services });
    const h = none([{ name: "Harvest Gathering", read: false, waiting }, { name: "Lantern Night", read: false }]);
    expect(h.prepare("Is Harvest Gathering covered?")).toEqual({ ok: false, refusal: waiting });
    expect(h.prepare("Is Lantern Night covered?")).toEqual({ ok: false, refusal: REFUSALS.serviceUnread });
    expect(h.prepare("Is anyone away?")).toEqual({ ok: false, refusal: REFUSALS.nothing });
    expect(none([{ name: "Harvest Gathering", read: false }, { name: "Lantern Night", read: false }]).prepare("Is Lantern Night covered?")).toEqual({ ok: false, refusal: REFUSALS.nothing });
  });

  it("someone renamed between two checks keeps one label for their name now, whichever check was made first, and the old name is still kept in", () => {
    const [id, name] = Object.entries(counted.names)[0]!, first = name.split(" ")[0]!, before = `${first} Fallowmere`;
    const old = { ...passed, names: { ...passed.names, [id]: before } };
    const named = (c: { names: Record<string, string> }) => ({ capture: { ...counted, names: c.names }, brief: null, operations: null, rules });
    const own = make(data(false)).prepare(`Is ${name} scheduled?`);
    expect(own).toMatchObject({ ok: true, question: expect.stringMatching(/^Is \[Person \d+\] scheduled\?$/u) });
    for (const order of [[old, counted], [counted, old]]) {
      const h = make({ ...data(false), masked: localNames(order.map(named)) });
      const asked = (question: string) => { const p = h.prepare(question); if (!p.ok) throw new Error(p.refusal); return p.question; };
      const now = asked(`Is ${name} scheduled?`);
      expect(now).toMatch(/^Is \[Person \d+\] scheduled\?$/u);
      expect(h.restore(now)).toBe(`Is ${name} scheduled?`);
      expect(asked(`Is ${before} scheduled?`)).toBe(now);
    }
    // Two people of one name are still two: neither's label is said for the other.
    const two = make({ ...data(false), masked: localNames([named({ names: { "99000002": name } })]) }).prepare(`Is ${name} scheduled?`);
    expect(two).toMatchObject({ ok: true, question: "Is [a team member] scheduled?" });
  });

  it("one person two checks wrote two ways is one person: asked about by either, said by their name now (Codex review 24, #5)", () => {
    const [id, name] = Object.entries(counted.names)[0]!, [first, last] = name.split(" ") as [string, string];
    const names = (now: string, ...then: string[]): HarnessData => ({ ...data(false), capture: { ...counted, names: { ...counted.names, [id]: now } },
      masked: withNames(localNames([]), then.map(n => localNames([{ capture: { ...passed, names: { ...passed.names, [id]: n } }, brief: null, operations: null, rules }]))) });
    // In capitals, by their middle name or married name, or with an accent, and corrected since; and more than once.
    for (const then of [[name.toUpperCase()], [`${first} Mae ${last}`], [`${first} Fallowmere`], [name.replace(/[aeiou]/u, v => `${v}\u0301`)], [name.toUpperCase(), name.toLowerCase(), `${first} Fallowmere`]]) {
      const h = make(names(name, ...then));
      for (const asked of [name, name.toUpperCase(), ...then]) {
        const p = h.prepare(`Is ${asked} scheduled?`);
        if (!p.ok) throw new Error(p.refusal);
        expect(p.question, `${then.join()}: ${asked}`).toMatch(/^Is \[Person \d+\] scheduled\?$/u);
        expect([...p.asked.people.values()], asked).toContain(id);
        expect(h.restore(p.question), asked).toBe(`Is ${name} scheduled?`);
      }
    }
    // Someone else who goes by it now is another person: neither is guessed.
    const [other] = Object.keys(counted.names).filter(k => k !== id) as [string], two = names(name, `${first} Fallowmere`);
    expect(make({ ...two, capture: { ...two.capture!, names: { ...two.capture!.names, [other]: `${first} Fallowmere` } } }).prepare(`Is ${first} Fallowmere scheduled?`)).toMatchObject({ question: "Is [a team member] scheduled?" });
  });

  it("are in nothing written out: not the data's JSON or a copy of it, nor what other AI apps are given", async () => {
    const d = data(true);
    expect(d.masked!.roles).toContain("Candle Lighter");
    expect(d.masked!.places.map(p => p.name)).toContain("Sanctuary (fictional)");
    expect(JSON.stringify(d)).not.toMatch(NAMED);
    expect(JSON.stringify(structuredClone(d))).not.toMatch(NAMED);
    const shared = await sharedEnvelopes(new HarnessTools(d, new HarnessSession()));
    expect(shared.length).toBeGreaterThan(0);
    expect(JSON.stringify(shared)).not.toMatch(NAMED);
    // And they change nothing that is: the same results as without them.
    expect(shared.map(e => e.payload)).toEqual((await sharedEnvelopes(new HarnessTools(data(false), new HarnessSession()))).map(e => e.payload));
  });
});

// The app may take a while to show a check it has read (Codex review 48).
describe("the names of a check just read", () => {
  const role = "Could the Candle Lighter team come early?", learned = new LocalNames(["Candle Lighter"], [], { "99000009": "Juniper Fallowmere" });
  const asked = (h: Harness, q = role) => { const p = h.prepare(q); if (!p.ok) throw new Error(p.refusal); return p.question; };
  it("are kept in at once, through every update that hasn't brought them, and let go once one has", () => {
    const h = make(data(false));
    expect(asked(h)).toBe(role);
    h.learn(learned);
    expect(asked(h)).toMatch(/^Could the \[Role \d+\] team come early\?$/u);
    expect(asked(h, "Is Juniper Fallowmere scheduled?")).toMatch(/^Is \[Person \d+\] scheduled\?$/u);
    h.update(data(false));
    expect(asked(h)).not.toContain("Candle");
    // Another check read meanwhile, or the same one again: the first's stay.
    h.learn(new LocalNames(["Lantern Desk"], []));
    h.learn(new LocalNames(["Lantern Desk"], []));
    h.update(data(false));
    expect(asked(h)).not.toContain("Candle");
    expect(asked(h, "Could the Lantern Desk team come early?")).not.toContain("Lantern");
    // Brought by the app, then no longer held by it (its service stopped): as the app says.
    h.update({ ...data(false), masked: withNames(new LocalNames([], []), [learned, new LocalNames(["Lantern Desk"], [])]) });
    h.update(data(false));
    expect(asked(h)).toBe(role);
  });
  it("stop a question being answered on a copy made before", async () => {
    const live = make(data(false)), one = live.forQuestion(), task = { id: "t", kind: "ask" as const, skill_id: "answer-from-what-was-read", question: role, workspace_id: "w", created_at: "2026-11-20T15:05:00Z" };
    expect(live.check(task)).toBeNull();
    live.learn(learned);
    expect(live.check(task)).toBe("egress");
    expect(one.check(task)).toBeNull();
  });
});

// A check can finish while the AI is answering, and name what the question was asked with before Ozzie knew it. Each step sends
// the question again, so each is checked again (Codex review 46).
describe("a name Ozzie learns while the AI is answering", () => {
  for (const [loop, runtime] of [["TsLoop", new TsLoop()], ["PiLoop", new PiLoop()]] as const) for (const copy of [true, false])
    for (const [question, learned] of [["Could the Candle Lighter team come early?", true], ["Is the Sanctuary (fictional) free?", true], ["Who has Welcome follow-up (fictional)?", true],
      ["Could the Lantern Desk team come early?", false]] as const) {
      it(`${learned ? "stops the question before it is sent again" : "never stops a question that has none of them"}: ${question} (${loop}${copy ? ", its own copy" : ""})`, async () => {
        const sent: AgentStepRequest[] = [];
        const live: Harness = new Harness({ workspace_id: "w", data: data(false), skills, runtime, macZone: "America/New_York", model: async r => {
          sent.push(structuredClone(r));
          if (sent.length > 1) return { content: '{"answer":"not-covered"}', tool_calls: [], finish: "stop" };
          live.update(data(true));
          return { content: "", tool_calls: [{ id: "c1", name: "sunday.open_needs", arguments: "{}" }], finish: "tool_calls" };
        } });
        const out = await (copy ? live.forQuestion() : live).ask(question);
        if (!out.ok) throw new Error(out.refusal);
        expect(sent).toHaveLength(learned ? 1 : 2);
        expect(out.outcome).toMatchObject(learned ? { status: "failed", code: "egress", answer: null } : { status: "verified" });
        // Asked again, it goes with labels.
        if (learned) expect(live.prepare(question)).toMatchObject({ ok: true, question: expect.not.stringMatching(NAMED) });
      });
    }
});

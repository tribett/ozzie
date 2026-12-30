// Ask on a church on B1 Church or Breeze with kids teams or roles marked (0.10.0): the overview carries the kids rule's
// counts as labels and numbers only, a kids question is answered on this Mac from that church's own marks, background
// checks are said plainly not to be read there, and nothing named reaches a model. Fictional data and a scripted model.
import { describe, expect, it } from "vitest";
import type { AgentStepReply, AgentStepRequest, ModelStep } from "../../src/harness/contract.js";
import { bundledSkills } from "../../src/harness/bundled-skills.js";
import { CANT_TELL, composeAnswer, kidsAnswer, kidsQuestion, noChecksFrom, noKidsMarked, rosterAnswer, rosterNote, rosterQuestion } from "../../src/harness/compose.js";
import { envelopeProblems } from "../../src/harness/fixed.js";
import { Harness } from "../../src/harness/index.js";
import { HarnessSession, restoreLabels } from "../../src/harness/session.js";
import { HarnessTools, type HarnessData } from "../../src/harness/tools.js";
import { TsLoop } from "../../src/harness/ts-loop.js";
import { buildSystemBrief } from "../../src/church-systems/brief.js";
import { systemHarnessCapture } from "../../src/church-systems/harness.js";
import { kidsMarked, withSystemKids } from "../../src/church-systems/kids.js";
import { SYSTEMS, type SystemCapture } from "../../src/church-systems/types.js";
import type { SundayRules } from "../../src/sunday-capture.js";
import { allEnvelopes } from "../harness/fixtures.js";
import { b1KidsCapture, breezeKidsCapture, breezeUntimedCapture, NOW } from "./fixtures.js";

const skills = await bundledSkills();
const NONE: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const signal = new AbortController().signal;

const b1Kids = () => b1KidsCapture(), breezeKids = () => breezeKidsCapture();
const B1_RULES = withSystemKids(NONE, "b1:CHU0000cedar", "GRP-kids", 2, "Kids Ministry");
const BREEZE_RULES = withSystemKids(NONE, "breeze:juniperstreet", "nursery", 2, "Nursery");

/** Ask's data for that church, as App builds it: its own brief, and its own marks for kids questions. */
function dataFor(capture: SystemCapture, rules: SundayRules): HarnessData {
  const built = buildSystemBrief(capture, { confirmedZone: capture.church.time_zone, ...(rules.systemKids ? { systemKids: rules.systemKids } : {}) }, NOW);
  if (!built.ok) throw new Error(built.reason);
  const kids = kidsMarked(capture, rules);
  return { capture: systemHarnessCapture(capture, false), brief: built.brief, operations: null, decisions: [], rules, attention: null,
    granted: ["services"], mode: "live", connected: false, source: SYSTEMS[capture.system].name, ...(kids.length ? { kids } : {}) };
}
const strings = (v: unknown): string[] => typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings)
  : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...strings(x)]) : [];
/** A kids question answered on this Mac, restored as the panel shows it. */
async function here(typed: string, data: HarnessData) {
  const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
  const q = kidsQuestion(typed, data);
  if (!q) return null;
  const out = await kidsAnswer(tools, q, signal);
  const restore = (t: string) => restoreLabels(t, tools.session, { names: data.capture!.names, organization: data.capture!.organization, timeZone: data.brief!.time_zone });
  return { q, ...out, restored: out.paragraphs.map(t => out.fill(restore(t))) };
}

describe("Ask's tools with kids teams or roles marked on another system", () => {
  it("fit the closed grammar, name the system, and hold no name, role or team name", async () => {
    for (const [capture, rules] of [[b1Kids(), B1_RULES], [breezeKids(), BREEZE_RULES]] as const) {
      const name = SYSTEMS[capture.system].name;
      const envelopes = await allEnvelopes(dataFor(capture, rules));
      const secret = [...Object.values(capture.names), ...Object.values(capture.labels)];
      for (const e of envelopes) {
        expect(envelopeProblems(e), `${name} ${e.tool}`).toEqual([]);
        expect([name, "Church rules on this Mac"]).toContain(e.source);
        for (const s of strings(e.payload)) for (const word of secret) expect(s.includes(word), `${name} ${e.tool}: ${word}`).toBe(false);
      }
      const overview = envelopes.find(e => e.tool === "sunday.overview")!;
      const row = (overview.payload as { findings: Record<string, unknown>[] }).findings.find(f => f["kind"] === "fewer confirmed than the church rules ask")!;
      expect(row, name).toMatchObject({ tone: "needs a decision", confirmed: 1, needed: 2, ages: "confirmed people counted; ages not checked" });
      expect(String(row["role"])).toMatch(/^\[Role \d+\]$/u);
      // Breeze doesn't say whether a request was sent: neither count is known, never 0.
      if (capture.system === "breeze") expect(row).toMatchObject({ asked_no_answer: "not known", request_not_sent: "not known" });
      else expect(row).toMatchObject({ asked_no_answer: 1, request_not_sent: 1 });
    }
  });
});

describe("a kids question on another system, answered on this Mac", () => {
  it("is held back only by a read it needed, one at a time (Codex review 24, #6)", async () => {
    for (const [make, base, team] of [[b1Kids, "b1:CHU0000cedar", "GRP-kids"], [breezeKids, "breeze:juniperstreet", "nursery"]] as const) {
      // Everyone said yes, as many as the kids team or role needs, and no one is away.
      const quiet = () => { const c = structuredClone(make()) as { -readonly [K in keyof SystemCapture]: SystemCapture[K] }; c.assignments = c.assignments.map(a => ({ ...a, status: "accepted" as const })); c.positions = c.positions.map(p => ({ ...p, needed: 1 })); c.blockouts = []; return c; };
      const rules = withSystemKids(NONE, base, team, 1, "Kids"), said = async (c: SystemCapture) => (await here("Are the kids teams covered?", dataFor(c, rules)))!.restored.join(" ");
      expect(await said(quiet())).toContain("found nothing for");
      const lost: string[] = [];
      for (const [i, r] of quiet().reads.entries()) {
        const c = quiet(), needed = /\.(?:church|account|plans|events|times|positions|roles|assignments|volunteers|blockouts)$/u.test(r.read) && r.read !== "b1.events";
        c.reads = c.reads.map((x, k) => k === i ? { ...x, outcome: "timeout" as const } : x);
        if ((await said(c)).includes("found nothing for") === needed) lost.push(r.read);
      }
      expect(lost, team).toEqual([]);
    }
  });

  it("B1 Church: is about the church's own kids team, with its finding in the page's words", async () => {
    const a = (await here("Are the kids teams covered?", dataFor(b1Kids(), B1_RULES)))!;
    expect(a.q).toMatchObject({ teams: ["GRP-kids"], marked: true });
    expect(a.restored).toEqual([
      "Needs a decision: Kids Ministry at this service has 1 confirmed person, and your Church rules ask for at least 2. 1 more is asked with no answer yet. 1 more has a request not sent yet. Pending isn't counted, and Ozzie doesn't check ages.",
      // The team's own role cards come with it, in B1 Church's name.
      "Worth a look: Moss Fictional is pending for Nursery at 9:00 AM on November 22. B1 Church shows the request as sent, with no answer yet. Pending is not the same as asked.",
      "Worth a look: Fern Fictional is pending for Nursery at 9:00 AM on November 22. The request hasn't been sent yet. Pending is not the same as asked.",
    ]);
    expect(a.restored.join(" ")).not.toMatch(/Planning Center|background/u);
  });

  it("B1 Church: says plainly that background checks aren't read there, and nothing else", async () => {
    const a = (await here("Do our nursery volunteers have background checks?", dataFor(b1Kids(), B1_RULES)))!;
    expect(a.restored).toEqual([noChecksFrom("B1 Church", "team")]);
    expect(noChecksFrom("B1 Church", "team")).toBe("Ozzie can't read background checks from B1 Church, so it doesn't check them for your kids teams.");
  });

  it("never finds a marked team or role that isn't on the plan clear, and names only those it looked at (Codex review 11, #H6)", async () => {
    // Everyone on the marked team or role has accepted, and there are enough of them.
    const accepted = (base: SystemCapture, at: readonly (readonly [string, string])[]) => [...base.assignments.filter(a => !at.some(([, p]) => p === a.position_id) && !["POS-nursery", "POS-pre", "9630"].includes(a.position_id)),
      ...at.map(([person_id, position_id], i) => ({ id: `ASN-clear${i}`, position_id, person_id, status: "accepted" as const, asked: true }))];
    const b1 = b1KidsCapture({ assignments: accepted(b1Kids(), [["PER-ivy", "POS-nursery"], ["PER-moss", "POS-nursery"], ["PER-fern", "POS-pre"]]) });
    const breeze = breezeKidsCapture({ assignments: accepted(breezeKids(), [["157803", "9630"], ["157804", "9630"]]) });
    for (const [capture, rules, off, team] of [[b1, B1_RULES, withSystemKids(B1_RULES, "b1:CHU0000cedar", "GRP-gone", 1, "Youth Kids"), "Kids Ministry"],
      [breeze, BREEZE_RULES, withSystemKids(BREEZE_RULES, "breeze:juniperstreet", "toddlers", 1, "Toddlers"), "Nursery"]] as const) {
      const name = SYSTEMS[capture.system].name;
      const clear = (await here("Are the kids covered?", dataFor(capture, rules)))!;
      expect(clear.restored, name).toEqual([`This check found nothing for ${team} that needs a decision or is worth a look.`]);
      const some = (await here("Are the kids covered?", dataFor(capture, off)))!;
      expect(some.restored, name).toEqual([`This check found nothing for ${team} that needs a decision or is worth a look.`]);
      expect(some.gaps.join(" "), name).toMatch(/1 kids \w+ isn't on .* so it wasn't counted\./u);
      // Only the one that isn't on the plan marked.
      const [church, marked] = Object.entries(rules.systemKids!)[0]!;
      const gone = withSystemKids(off, church, marked[0]!.id, null);
      const alone = await here("Are the kids covered?", dataFor(capture, gone));
      expect(alone!.restored, name).toEqual([CANT_TELL]);
    }
  });

  it("with nothing marked, says so in the system's own terms, never offering background checks", async () => {
    const a = (await here("Are the kids covered?", dataFor(b1Kids(), NONE)))!;
    expect(a.restored).toEqual([noKidsMarked("team")]);
    const breeze = (await here("Are the kids covered?", dataFor(breezeKids(), NONE)))!;
    expect(breeze.restored).toEqual(["No kids role is marked in your Church rules, so Ozzie doesn't count confirmed people for one. You can mark one in Church rules, under Kids roles."]);
  });

  it("Breeze: a role marked by name is found, its findings with it, and nothing is said as asked or not sent", async () => {
    const a = (await here("Is the nursery covered?", dataFor(breezeKids(), BREEZE_RULES)))!;
    expect(a.q).toMatchObject({ teams: ["role:nursery"], marked: true });
    expect(a.restored[0]).toBe("Needs a decision: Nursery at 10:30 AM on November 22 has 1 confirmed person, and your Church rules ask for at least 2. Pending isn't counted, and Ozzie doesn't check ages.");
    // Ash's own card (hasn't answered) is on the role too.
    expect(a.restored.join(" ")).toMatch(/Ash Fictional/u);
    expect(a.restored.join(" ")).not.toMatch(/asked with no answer|not sent/u);
  });

  it("Breeze: who could cover a kids role says once that Breeze ties no team to roles, never that no one else on the team was found (review M2)", async () => {
    // Nursery needs 3 here: one accepted and one not answered leave one still needed.
    const short = breezeKidsCapture({ positions: breezeKids().positions.map(p => p.id === "9630" ? { ...p, needed: 3 } : p) });
    const a = (await here("Who could cover the nursery?", dataFor(short, BREEZE_RULES)))!;
    expect(a.q).toMatchObject({ teams: ["role:nursery"], marked: true, who: true });
    expect(a.restored[0]).toMatch(/^Needs a decision: Nursery at 10:30 AM on November 22 still needs 1 more person, by Breeze's count\. Already confirmed: Wren Fictional\. Breeze doesn't tie a team to each role, so Ozzie can't suggest who could help with Nursery\.$/u);
    expect(a.restored.join(" ")).not.toMatch(/on the team/u);
    expect(a.restored.filter(p => p.includes("doesn't tie a team"))).toHaveLength(1);
  });

  it("never says everyone has answered, or nobody said no, beside an answer Ozzie couldn't read (Codex review 11, #H5)", async () => {
    // Greeter's one person has an answer that couldn't be read; no one else is waiting or said no.
    const capture = breezeKidsCapture({ assignments: [{ id: "71001", position_id: "9627", person_id: "157801", status: "unknown", asked: null }] });
    const data = dataFor(capture, NONE), role = capture.labels["position:9627"]!;
    const said = async (typed: string) => {
      const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
      const q = rosterQuestion(typed, data)!;
      const out = q.kind === "note" ? (await rosterNote(tools, q, typed, signal)).local : await rosterAnswer(tools, { kind: q.kind, roles: q.roles }, signal);
      return out.paragraphs.map(p => restoreLabels(p, tools.session, { names: capture.names, organization: data.capture!.organization, timeZone: data.brief!.time_zone })).join("\n");
    };
    const unread = `${role}: Ozzie couldn't read ${capture.names["157801"]}'s answer.`;
    for (const typed of ["Who hasn't answered?", "Who said no?", `Who hasn't answered for ${role}?`, `Who said no for ${role}?`, "Draft a reminder to whoever hasn't answered"]) {
      expect(await said(typed), typed).toContain(unread);
      expect(await said(typed), typed).not.toMatch(/Everyone listed|Nobody listed/u);
    }
  });

  it("Breeze, with no number for any role: what needs a decision leads with the kids role falling short", async () => {
    const rules = withSystemKids(NONE, "breeze:perlandera", "greeter", 1, "Greeter");
    const data = dataFor(breezeUntimedCapture(), rules);
    const q = rosterQuestion("What still needs a decision?", data)!;
    expect(q).toEqual({ kind: "decision", roles: [] });
    const tools = new HarnessTools(data, new HarnessSession(), { now: () => NOW });
    const out = await rosterAnswer(tools, { kind: q.kind as "decision", roles: q.roles }, signal);
    const shown = out.paragraphs.map(p => restoreLabels(p, tools.session, { names: data.capture!.names, organization: data.capture!.organization, timeZone: data.brief!.time_zone }));
    expect(shown[0]).toBe("Needs a decision: Greeter at this service has no confirmed people, and your Church rules ask for at least 1. Pending isn't counted, and Ozzie doesn't check ages.");
    expect(shown[1]).toBe("Ozzie can't say whether anything else needs a decision this Sunday: Breeze doesn't share how many people each role needs.");
    // Without a kids role marked, exactly as before.
    const plain = dataFor(breezeUntimedCapture(), NONE);
    const before = await rosterAnswer(new HarnessTools(plain, new HarnessSession(), { now: () => NOW }), { kind: "decision", roles: [] }, signal);
    expect(before.paragraphs[0]).toBe("Ozzie can't say whether anything needs a decision this Sunday: Breeze doesn't share how many people each role needs.");
  });
});

describe("a question about a B1 Church church with a kids team, start to finish with a scripted model", () => {
  const call = (name: string): AgentStepReply => ({ content: "", tool_calls: [{ id: "c", name, arguments: "{}" }], finish: "tool_calls" });
  const answer = (o: unknown): AgentStepReply => ({ content: JSON.stringify(o), tool_calls: [], finish: "stop" });
  it("What still needs a decision: the kids team's count goes as a label and numbers, and names come back only here", async () => {
    const capture = b1Kids();
    const sent: AgentStepRequest[] = [];
    const turns: ((r: AgentStepRequest) => AgentStepReply)[] = [
      () => call("sunday.overview"),
      r => {
        const p = JSON.parse(r.messages.find(m => m.role === "tool")!.content) as { payload: { fact: string; findings: { fact: string }[] } };
        return answer({ answer: "facts", facts: [p.payload.fact, ...p.payload.findings.map(f => f.fact)] });
      },
    ];
    let n = 0;
    const model: ModelStep = async request => { sent.push(structuredClone(request)); return turns[n++]!(request); };
    const h = new Harness({ workspace_id: "this-mac", data: dataFor(capture, B1_RULES), skills, runtime: new TsLoop(), model, now: () => NOW,
      newId: () => "00000000-0000-4000-8000-0000000000cc" });
    const res = await h.ask("What still needs a decision this Sunday?");
    if (!res.ok) throw new Error(res.refusal);
    expect(res.outcome.status).toBe("verified");
    const wire = JSON.stringify(sent);
    for (const word of [...Object.values(capture.names), ...Object.values(capture.labels)]) expect(wire.includes(word), word).toBe(false);
    const text = composeAnswer(res.outcome.answer!, res.outcome.evidence).paragraphs.map(p => h.restore(p)).join("\n");
    expect(text).toContain("Kids Ministry at this service has 1 confirmed person, and your Church rules ask for at least 2.");
    expect(text).not.toContain("Planning Center");
  });
});

describe("a kids question over a role the system's check couldn't count (Codex review 10, #H6)", () => {
  /** Everyone on the kids roles said yes and each role has its number, so nothing is open; `unread`: one answer the system gave that can't be read. */
  const filled = (capture: SystemCapture, roles: readonly string[], unread?: string): SystemCapture => {
    const kept = capture.assignments.filter(a => !roles.includes(a.position_id) || a.status === "accepted");
    const assignments = unread === undefined ? kept : [...kept, { id: `${kept[0]!.id}9`, position_id: unread, person_id: kept.find(a => roles.includes(a.position_id))!.person_id, status: "unknown" as const, asked: null }];
    return { ...capture, assignments, positions: capture.positions.map(p => roles.includes(p.id) ? { ...p, needed: kept.filter(a => a.position_id === p.id).length } : p) };
  };
  it("never says it found nothing, and says why; a role of another team leaves the answer as it was", async () => {
    const [b1, breeze] = [withSystemKids(NONE, "b1:CHU0000cedar", "GRP-kids", 1, "Kids Ministry"), withSystemKids(NONE, "breeze:juniperstreet", "nursery", 1, "Nursery")];
    for (const [capture, rules, roles, kidsRole, other] of [[b1Kids(), b1, ["POS-nursery", "POS-pre"], "POS-pre", "POS-vocals"], [breezeKids(), breeze, ["9630"], "9630", "9627"]] as const) {
      const name = SYSTEMS[capture.system].name, team = capture.system === "b1" ? "Kids Ministry" : "Nursery";
      const found = `This check found nothing for ${team} that needs a decision or is worth a look.`, why = `couldn't tell from ${name} who said yes`;
      expect((await here("Are the kids ready?", dataFor(filled(capture, roles), rules)))!.restored, name).toEqual([found]);
      const unread = (await here("Are the kids ready?", dataFor(filled(capture, roles, kidsRole), rules)))!;
      expect(unread.restored, name).not.toContain(found);
      expect(unread.gaps.join(" "), name).toContain(why);
      expect((await here("Are the kids ready?", dataFor(filled(capture, roles, other), rules)))!.restored, name).toEqual([found]);
    }
  });
});

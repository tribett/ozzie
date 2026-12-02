// A job's write-up whose AI answer lists more facts than Ozzie checks in one answer (owner decision 2026-12-02, issue 75):
// native refuses the answer as `too-many-facts` and the AI's task fails as fidelity, as before; Ozzie then writes the
// write-up itself from every fact the task's lookups read, in Ozzie's order (the overview's rows in the Services page's
// own order), keeps it with the run marked as its own, and records it as written on this Mac beside the AI's failed task.
// Any other failure keeps no write-up and says why, as before. Fictional fixed data, a fake native agent_step and ledger.
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { bundledSkills } from "../../../core/src/harness/bundled-skills.js";
import type { AgentStepRequest, TaskOutcome } from "../../../core/src/harness/contract.js";
import { VOCABULARY } from "../../../core/src/harness/fixed.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { defaultPlan, TEMPLATES, untilLifetime, type Responsibility, type RunRow } from "../../../core/src/harness/responsibilities.js";
import { nov22Capture, TEAMS, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import { withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { DEFAULT_QUIET_HOURS } from "../../../core/src/schedule.js";
import { agentStep, buildHarnessData, composedWriteup, createAppHarness, keptWriteup, LedgerRecorder, localTriggers, StepNotes, writeupAfterTooMany } from "../src/harness-bridge.js";
import { COMPOSED_WRITEUP_NOTE, taskAccount, taskLine, type TaskRow } from "../src/harness-words.js";
import { COMPOSED_WRITEUP_HOW, WRITEUP_HOW } from "../src/responsibility-words.js";
import { WriteUpBlock, writeupHow } from "../src/responsibility-views.js";
import { createRunner, type Prepared, type ResponsibilityNative, type WriteUp } from "../src/responsibility-runner.js";
import { calls, facts, fakeNative, fictionalData, payloadOf, RULES, taskIds, text } from "./harness-fakes.js";
import { crowded } from "../../../core/test/harness/fixtures.js";

beforeAll(() => { vi.setSystemTime("2026-11-20T15:05:00Z"); });
afterAll(() => { vi.useRealTimers(); });

const skills = await bundledSkills();
const SKILL = "sunday-ready";
const NOTE = "Ozzie wrote this write-up itself from what it read. The AI's answer listed more than 24 facts, more than Ozzie checks in one answer, so it isn't shown.";
type Lookup = [string, Record<string, unknown>?];
const EVERY: Lookup[] = [["sunday.overview"], ["sunday.open_needs"], ["sunday.pending_requests"], ["sunday.rule_checkins"], ["sunday.not_checked"]];
/** The overview's rows of the fictional Sunday, in the brief's order, under the overview's sentence. */
const OVERVIEW_LINES = [
  "For Sunday, November 22, 3 things need a decision and 5 are worth a look. This is fictional example data.",
  "Needs a decision:",
  "Greeter at 9:30 AM still needs 1 more person, by Planning Center's count.",
  "Nursery at 9:30 AM still needs 1 more person, by Planning Center's count.",
  "Welcome follow-up (fictional), step Call a first-time guest, was due 5:27 PM on October 26 and has no owner.",
  "Worth a look:",
  "{{person:503}} is pending for Lyrics at 9:30 AM. The request hasn't been sent yet. Pending is not the same as asked.",
  "{{person:501}} is scheduled 3 weeks in a row. Your Church rules suggest a check-in, which is about care, not performance.",
  "Sanctuary (fictional) has bookings that overlap from 10:45 AM to 11:00 AM.",
  "Some room or follow-up details couldn't be confirmed.",
  "{{person:503}} is scheduled for Lyrics (pending) at 9:30 AM while their group meets at 9:30 AM.",
];
/** Every fact of the five lookups sunday-ready reads: the overview's rows first, in its order, then what only the others say. */
const EVERY_LINES = [
  "For Sunday, November 22, 3 things need a decision and 5 are worth a look. This is fictional example data.",
  "Needs a decision: Greeter at 9:30 AM still needs 1 more person, by Planning Center's count. Already confirmed: {{person:501}}. On the team: 1 with no overlap found, 1 with a possible conflict, 1 whose availability needs confirmation and 2 left out. Planning Center lists no team leader.",
  "Needs a decision: Nursery at 9:30 AM still needs 1 more person, by Planning Center's count. Already confirmed: {{person:502}}. Team leaders in Planning Center: {{person:521}} (oversight of the team, not a serving assignment).",
  "Worth a look: {{person:503}} is pending for Lyrics at 9:30 AM. The request hasn't been sent yet. Pending is not the same as asked.",
  "Worth a look: {{person:501}} is scheduled 3 weeks in a row. Your Church rules suggest a check-in, which is about care, not performance.",
  "Worth a look: Sanctuary (fictional) has bookings that overlap from 10:45 AM to 11:00 AM.",
  "Needs a decision: Welcome follow-up (fictional), step Call a first-time guest, was due 5:27 PM on October 26 and has no owner.",
  "Worth a look: Some room or follow-up details couldn't be confirmed.",
  "Worth a look: {{person:503}} is scheduled for Lyrics (pending) at 9:30 AM while their group meets at 9:30 AM.",
  "Planning Center shows 1 pending request and 0 scheduled leads who haven't accepted. Pending means not accepted yet, which is not the same as asked.",
  "{{person:503}} is pending for Lyrics at 9:30 AM. The request hasn't been sent yet.",
  "Your Church rules suggest a check-in after 3 weeks in a row; 1 person reached that this Sunday.",
  "{{person:501}} is scheduled 3 weeks in a row; a check-in is about care, not performance.",
  "All 26 Planning Center reads completed. Whether someone is willing to serve isn't something Planning Center records.",
  "People are listed in no particular order, not ranked.",
];

const ledgerOnly = (log: [string, Record<string, unknown>][]) => log.filter(([c]) => c.startsWith("ledger_"));
const shape = (log: [string, Record<string, unknown>][]) => ledgerOnly(log).map(([c, a]) =>
  c === "ledger_admit" ? `admit ${a["kind"]} ${a["skillId"]}` : c === "ledger_transition" ? `to ${a["to"]}${a["code"] ? ` ${a["code"]}` : ""}` : `${a["kind"]} ${a["detail"]}`);

/**
 * A job's run of sunday-ready as App's `prepare` runs it: the job's task observed under its start, native agent_step
 * reading `lookups` first, then answering with `last` (a native refusal, or a reply), and the step's code taken from
 * StepNotes. Then whatever writeupAfterTooMany makes of it, recorded in the same fake ledger.
 */
async function aRun(last: (request: AgentStepRequest) => unknown, lookups: Lookup[] = EVERY, data = fictionalData()) {
  let step = 0;
  const fake = fakeNative((command, args) => {
    if (command !== "agent_step") return {};
    step += 1;
    return step === 1 ? calls(...lookups) : last(args["request"] as AgentStepRequest);
  });
  const store = new Map<string, string>();
  const triggers = localTriggers({ getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } });
  const recorder = new LedgerRecorder({ invoke: fake.invoke, hashFor: async id => skills.get(id)?.hash, newId: taskIds(), readyMs: 200, triggers });
  const notes = new StepNotes();
  const h = createAppHarness({ workspace_id: "fictional", data, skills, session: new HarnessSession(), loop: "pi", recorder, step: agentStep(fake.invoke, notes) });
  const observer = recorder.task("skill", SKILL, "job:keep-sunday-covered:scheduled");
  const outcome = await h.runSkill(SKILL, { onEvent: observer.onEvent });
  const native = notes.take(outcome.events[0]?.task_id ?? "");
  const own = writeupAfterTooMany(h, outcome, native, SKILL, recorder);
  await recorder.idle();
  return { h, outcome, native, own, ledger: fake.log, triggers };
}
const tooMany = () => Promise.reject("too-many-facts");
/** The same write-up without the mark that Ozzie wrote it itself. */
const notOzzies = <T extends { composed?: true }>(w: T): T => { const copy = { ...w }; delete copy.composed; return copy; };

describe("a job's write-up when the AI's answer lists more than 24 facts (issue 75)", () => {
  it("Ozzie writes it itself from every fact the task read, in Ozzie's order, marked as its own", async () => {
    const { h, outcome, native, own } = await aRun(tooMany);
    // The AI's task is still the refusal it always was.
    expect([outcome.status, outcome.code, outcome.answer, native]).toEqual(["failed", "fidelity", null, "too-many-facts"]);
    if (!own) throw new Error("no write-up");
    expect(own.composed).toBe(true);
    // Every fact the five lookups read: the overview's rows in the Services page's order (a fuller sentence from another
    // lookup said once, in its row's place), then what only the other lookups say, people as id tokens and never ranked.
    expect(own.lines).toEqual(EVERY_LINES);
    // The same sentences, in the same order, as a verified answer choosing every one of those facts gets (keptWriteup):
    // here they are few enough for one answer, so nothing but who chose them differs.
    const ids = outcome.evidence.flatMap(e => {
      const p = e.payload as Record<string, unknown>;
      return [p["fact"], ...Object.values(p).flatMap(v => Array.isArray(v) ? v.map(r => (r as { fact?: unknown } | null)?.fact) : [])];
    }).filter((f): f is string => typeof f === "string");
    expect(ids.length).toBeLessThanOrEqual(VOCABULARY.answer.max_facts);
    const verified: TaskOutcome = { ...outcome, status: "verified", code: null, answer: JSON.stringify({ answer: "facts", facts: [...ids].reverse() }) };
    expect(own.lines).toEqual(keptWriteup(h, verified).lines);
    // Its sources and steps are the task's own, as a kept write-up says them.
    expect(own.based_on).toMatch(/^Based on: fictional example data as of /u);
    expect(own.steps[0]).toBe("Looked at the overview of the last check — all of it");
    expect(own.steps).toHaveLength(EVERY.length);
  });

  it("only what the task read: a run that read the overview alone says the overview alone", async () => {
    const { own } = await aRun(tooMany, [["sunday.overview"]]);
    if (!own) throw new Error("no write-up");
    expect(own.steps).toEqual(["Looked at the overview of the last check — all of it"]);
    expect(own.lines).toEqual(OVERVIEW_LINES);
  });

  it("in the Services page's own order, whatever order the AI looked things up in", async () => {
    for (const lookups of [[...EVERY].reverse(), [EVERY[2]!, EVERY[4]!, EVERY[0]!, EVERY[3]!, EVERY[1]!]]) {
      const { own, outcome } = await aRun(tooMany, lookups);
      expect(outcome.evidence.map(e => e.tool)).toEqual(lookups.map(([t]) => t));
      expect(own?.lines).toEqual(EVERY_LINES);
    }
    // The overview's rows are the page's findings in the brief's own order: the two roles that need people, the pending
    // request, the check-in, then the room, the follow-up, the unconfirmed details and the group meeting.
    const data = fictionalData();
    expect(data.brief!.findings.map(f => f.kind)).toEqual(["needs-people", "needs-people", "pending", "streak"]);
  });

  it("a larger church: more facts than one answer holds, every one said, the overview's rows in the brief's order", async () => {
    const data = crowded(20, 8, 0);
    const { own, outcome } = await aRun(tooMany, [["sunday.overview"]], data);
    if (!own) throw new Error("no write-up");
    const rows = (outcome.evidence[0]!.payload as { findings: unknown[] }).findings;
    expect(rows.length + 1).toBeGreaterThan(VOCABULARY.answer.max_facts);
    // The overview's sentence, then a line for every row, under its tone: as many lines as rows, nothing left out.
    const said = own.lines.filter(l => l !== "Needs a decision:" && l !== "Worth a look:" && l !== "People are listed in no particular order, not ranked.");
    expect(said).toHaveLength(rows.length + 1);
    // The ushers in the brief's own order (Usher 1 … Usher 8), never anyone ranked.
    expect(own.lines.flatMap(l => /^Usher (\d+) /u.exec(l)?.[1] ?? [])).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
  });

  it("background checks never reach it: only what the AI's lookups held, which never hold one", async () => {
    const kids = buildHarnessData({ capture: withFictionalOperations(withFictionalBackgroundChecks(nov22Capture())), fictional: false,
      rules: { ...RULES, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }] }, decisions: [], status: null, configured: false, now: "2026-11-20T15:05:00Z" });
    expect(kids.brief!.findings.some(f => f.kind === "background-check")).toBe(true);
    const { own } = await aRun(tooMany, EVERY, kids);
    if (!own) throw new Error("no write-up");
    expect(own.lines.join("\n")).not.toMatch(/background|clearance|screen/iu);
  });

  it("never for any other failure, a cancelled run or a verified one: those keep what they kept before", async () => {
    for (const refusal of ["invalid-answer", "limit", "budget", "egress", "provider-failure", "invalid-arguments", "no-credit"]) {
      const { outcome, own, ledger } = await aRun(() => Promise.reject(refusal));
      expect(outcome.status, refusal).toBe("failed");
      expect(own, refusal).toBeNull();
      // The AI's task alone is recorded.
      expect(shape(ledger).filter(l => l.startsWith("admit")), refusal).toEqual([`admit skill ${SKILL}`]);
    }
    // A verified answer: kept as before (keptWriteup), never Ozzie's own.
    const { outcome, own } = await aRun(r => facts([String(payloadOf(r, "sunday.overview")?.["fact"])]));
    expect([outcome.status, own]).toEqual(["verified", null]);
    // Too many facts on a task that didn't fail as fidelity (a stop): nothing.
    const stopped = { ...outcome, status: "cancelled" as const, code: "cancelled" as const, answer: null };
    expect(writeupAfterTooMany(createAppHarness({ workspace_id: "x", data: fictionalData(), skills, session: new HarnessSession(), loop: "ts", step: async () => { throw new Error("unused"); } }),
      stopped, "too-many-facts", SKILL)).toBeNull();
    // A task that read no fact has nothing to write from.
    const h = createAppHarness({ workspace_id: "x", data: fictionalData(), skills, session: new HarnessSession(), loop: "ts", step: async () => { throw new Error("unused"); } });
    expect(composedWriteup(h, { status: "failed", code: "fidelity", answer: null, evidence: [], events: [] })).toBeNull();
  });

  it("the ledger keeps the AI's task as failed (fidelity) and Ozzie's write-up as written on this Mac, under the job's procedure", async () => {
    const { outcome, ledger, triggers } = await aRun(tooMany);
    expect(shape(ledger)).toEqual([
      `admit skill ${SKILL}`, "to running", ...EVERY.map(([t]) => `tool ${t} complete`), "to failed fidelity",
      `admit skill ${SKILL}`, "to running", ...EVERY.map(([t]) => `tool ${t} complete`), "to verified",
    ]);
    const admits = ledgerOnly(ledger).filter(([c]) => c === "ledger_admit").map(([, a]) => String(a["taskId"]));
    expect(admits[0]).toBe(outcome.events[0]!.task_id);
    // How each started, kept beside the ledger on this Mac: the job's run, then on this Mac. No end form for either.
    expect(admits.map(id => triggers.get(id))).toEqual(["job:keep-sunday-covered:scheduled", "on-this-mac"]);
    expect(admits.map(id => triggers.end(id))).toEqual([undefined, undefined]);
    // Name-free, as every task: nothing written reaches the ledger.
    expect(JSON.stringify(ledgerOnly(ledger))).not.toMatch(/Greeter|Nursery|\{\{person:|\[Person|\[Role|Based on/u);
    // What happened: the AI's task says why it wasn't shown; Ozzie's says no AI was used and ends with the approved sentence,
    // never that the AI chose the facts.
    const at = "2026-11-20T15:05:00Z", base = { created_at: at, updated_at: at, skill_hash: "h", failure: null } as const;
    const tools = EVERY.map(([t], i) => ({ sequence: i + 3, type: "tool" as const, detail: `${t} complete`, at }));
    const ai = { ...base, task_id: admits[0]!, kind: "skill" as const, skill_id: SKILL, state: "failed" as const, failure: "fidelity" as const,
      events: [...tools, { sequence: 9, type: "model" as const, detail: "2 too-many-facts", at }] } as TaskRow;
    const mine = { ...base, task_id: admits[1]!, kind: "skill" as const, skill_id: SKILL, state: "verified" as const, events: tools } as TaskRow;
    expect(taskAccount(ai, { start: "job:keep-sunday-covered:scheduled", procedures: skills }).ended).toBe("The AI's answer listed more facts than Ozzie checks in one answer, so it wasn't shown.");
    const account = taskAccount(mine, { start: "on-this-mac", procedures: skills });
    expect(account.ai).toBe("No AI was used: Ozzie answered this on this Mac from its last check.");
    expect(account.ended).toBe(NOTE);
    expect(JSON.stringify(account)).not.toMatch(/AI chose/u);
    expect(taskLine(mine, { trigger: "on-this-mac", procedures: skills })).toMatch(/^Sunday ready · checked · 5 things looked at · /u);
  });

  it("is shown with exactly the approved sentence under it, its number from the shared vocabulary", async () => {
    expect(COMPOSED_WRITEUP_NOTE).toBe(NOTE);
    expect(VOCABULARY.answer.max_facts).toBe(24);
    expect(COMPOSED_WRITEUP_NOTE).toContain(`more than ${VOCABULARY.answer.max_facts} facts`);
    expect(readFileSync(new URL("../src/harness-words.ts", import.meta.url), "utf8")).not.toMatch(/more than 24\b/u);
    const { own } = await aRun(tooMany);
    if (!own) throw new Error("no write-up");
    const writeup: WriteUp = { item: "i", responsibility_id: "r", run_id: "x", organization: "1001", at: "2026-11-20T15:05:00Z", kind: "written", ...own, ai_steps: 2 };
    const item = { template: "keep-sunday-covered" as const, at: "2026-11-20T15:05:00Z", trigger: "scheduled" as const };
    const html = renderToStaticMarkup(React.createElement(WriteUpBlock, { item, writeup, names: nov22Capture().names, now: "2026-11-20T15:05:00Z" }));
    // Under its lines, before where they came from.
    const shown = text(html);
    expect(shown).toContain(NOTE);
    expect(shown.indexOf(NOTE)).toBeGreaterThan(shown.indexOf(text(own.lines.at(-1)!).trim().slice(0, 20)));
    expect(shown.indexOf(NOTE)).toBeLessThan(shown.indexOf("Based on:"));
    // See how this works: how many times the AI was asked, never that it chose the facts.
    const how = writeupHow(item, writeup, "2026-11-20T15:05:00Z");
    expect(how.account.ai).toBe("Ozzie asked the AI twice.");
    expect(how.account.ended).toBe(NOTE);
    expect(how.how).toBe(COMPOSED_WRITEUP_HOW);
    expect(COMPOSED_WRITEUP_HOW).toBe(WRITEUP_HOW.replace(" The AI only chose which facts to show, and Ozzie wrote every sentence here.", ""));
    expect(JSON.stringify(how)).not.toMatch(/AI chose|chose which facts|answered with a list of facts/u);
    // A write-up the AI chose the facts of is unchanged, and has no such note.
    const chosen = notOzzies(writeup);
    expect(text(renderToStaticMarkup(React.createElement(WriteUpBlock, { item, writeup: chosen, names: {}, now: "2026-11-20T15:05:00Z" })))).not.toContain(NOTE);
    expect(writeupHow(item, chosen, "2026-11-20T15:05:00Z")).toEqual({ how: WRITEUP_HOW, account: expect.objectContaining({
      ai: "Ozzie asked the AI twice. The AI answered with a list of facts, which Ozzie checked against what it had read before writing anything.",
      ended: "Ozzie wrote the lines above from the facts the AI chose." }) });
  });
});

describe("the runner keeps Ozzie's own write-up with the run, and nothing else changes", () => {
  const FRI = "2026-11-20T15:00:00.000Z", ET = "America/New_York";
  async function kept(prepared: Prepared) {
    const items: Responsibility[] = [];
    const native: ResponsibilityNative = {
      list: async () => ({ paused_all: false, items: structuredClone(items) }),
      create: async plan => { const t = TEMPLATES[plan.template]; const r: Responsibility = { ...structuredClone(plan), id: "00000000-0000-4000-8000-000000000001", title: t.title, skill_id: t.skill_id, status: "active", created_at: FRI, confirmed_at: FRI, runs: [], open_run: null }; items.push(r); return structuredClone(r); },
      edit: async () => items[0]!, pause: async () => items[0]!, resume: async () => items[0]!, stop: async () => items[0]!, pauseAll: async () => ({ paused_all: false, items }),
      begin: async (_id, trigger) => { const run: RunRow = { run_id: "00000000-0000-4000-8000-0000000000aa", trigger, started_at: FRI, ended_at: null, outcome: null, code: null, noticed: 0, drafts: 0, ai_steps: 0 }; items[0]!.runs.unshift(run); items[0]!.open_run = run; return { run_id: run.run_id, ai_steps: 6, checks_left: 5 }; },
      end: async (...args) => { Object.assign(items[0]!.runs[0]!, { ended_at: FRI, outcome: args[2] }); items[0]!.open_run = null; return items[0]!; },
    };
    const data = new Map<string, string>();
    const runner = createRunner({ native, store: { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); } }, now: () => FRI, notify: async () => {} });
    runner.keepWriteupsFor(nov22Capture().organization);
    runner.start({
      context: () => ({ ready: true, granted: ["services"], rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 }, zone: ET, macZone: ET, quiet: DEFAULT_QUIET_HOURS, urgentWithinHours: 48, modelReady: true }),
      check: async () => ({ ...withFictionalOperations(nov22Capture()), completed_at: FRI }), prepare: async () => prepared,
    });
    await runner.create({ ...defaultPlan("keep-sunday-covered", FRI, ET), lifetime: untilLifetime("2026-11-22", ET)! });
    await runner.tick();
    return Object.values(runner.view().writeups);
  }

  it("kept as written and marked as Ozzie's, though the AI's task failed; without it, the same failure keeps why there is none", async () => {
    const { own } = await aRun(tooMany);
    if (!own) throw new Error("no write-up");
    const written = await kept({ status: "failed", code: "fidelity", writeup: own, ai_steps: 2 });
    expect(written).toEqual([expect.objectContaining({ kind: "written", composed: true, lines: own.lines, based_on: own.based_on, ai_steps: 2 })]);
    expect(await kept({ status: "failed", code: "fidelity", writeup: null, ai_steps: 2 })).toEqual([expect.objectContaining({ kind: "none", why: "unverified" })]);
    // A failed task's write-up that isn't Ozzie's own is never kept as written.
    expect(await kept({ status: "failed", code: "fidelity", writeup: notOzzies(own), ai_steps: 2 })).toEqual([expect.objectContaining({ kind: "none", why: "unverified" })]);
  });
});

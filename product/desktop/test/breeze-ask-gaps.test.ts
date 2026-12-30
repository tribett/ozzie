// Review of round 4, M5: on Breeze, which shares no number needed for any role, an answer that read the service always
// says Ozzie can't say whether a role is full, so "nothing needs a decision" is never the whole answer. Local words only.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
import { askOzzie, createAppHarness, keptWriteup, systemGaps, writeupLooked } from "../src/harness-bridge.js";
import { bundledSkills } from "../../../core/src/harness/bundled-skills.js";
import { CANT_TELL, kidsAnswer, kidsQuestion, NOTHING_IN_WHAT_WAS_READ, NOTHING_OPEN, openDecisions } from "../../../core/src/harness/compose.js";
import type { AgentStepReply } from "../../../core/src/harness/contract.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { HarnessTools } from "../../../core/src/harness/tools.js";
import { kidsMarked, withSystemKids } from "../../../core/src/church-systems/kids.js";
import { buildSystemBrief } from "../../../core/src/church-systems/brief.js";
import { systemHarnessCapture } from "../../../core/src/church-systems/harness.js";
import { SYSTEMS, type SystemCapture } from "../../../core/src/church-systems/types.js";
import type { HarnessData } from "../../../core/src/harness/tools.js";
import { b1Capture, BREEZE_READS, breezeUntimedCapture, NOW, readsOf } from "../../../core/test/church-systems/fixtures.js";

const dataFor = (capture: SystemCapture, rules: HarnessData["rules"] = { sundayLeads: [], checkInAfterSundaysInARow: 3 }): HarnessData => {
  const built = buildSystemBrief(capture, { confirmedZone: capture.church.time_zone, ...(rules.systemKids ? { systemKids: rules.systemKids } : {}) }, NOW);
  const kids = kidsMarked(capture, rules);
  if (!built.ok) throw new Error(built.reason);
  return { capture: systemHarnessCapture(capture, false), brief: built.brief, operations: null, decisions: [], rules,
    attention: null, granted: ["services"], mode: "live", connected: false, source: SYSTEMS[capture.system].name, ...(kids.length ? { kids } : {}) };
};

describe("an answer on Breeze, whose roles have no number needed", () => {
  it("says once that Ozzie can't say whether a role is full, when it read the service", () => {
    const data = dataFor(breezeUntimedCapture());
    expect(systemGaps(data, [{ source: "Breeze" }, { source: "Church rules on this Mac" }]))
      .toEqual(["Breeze doesn't share how many people each role needs, so Ozzie can't say whether a role is full."]);
    // An answer that didn't read the service, B1 Church, and Planning Center: nothing added.
    expect(systemGaps(data, [{ source: "Church rules on this Mac" }])).toEqual([]);
    expect(systemGaps(dataFor(b1Capture()), [{ source: "B1 Church" }])).toEqual([]);
    const planningCenter: HarnessData = { ...data };
    delete planningCenter.source;
    expect(systemGaps(planningCenter, [{ source: "Breeze" }])).toEqual([]);
  });
});

describe("Breeze, whose roles have no number needed, never gets an all-clear (Codex review 8, #6)", () => {
  // Everyone on a role said yes, and every read complete: nothing to decide from what Breeze shows.
  const settled = () => breezeUntimedCapture({ reads: readsOf(BREEZE_READS), assignments: [
    { id: "V1", position_id: "R1", person_id: "P-wren", status: "accepted", asked: null },
    { id: "V2", position_id: "R2", person_id: "P-sam", status: "accepted", asked: null },
    { id: "V3", position_id: "R3", person_id: "P-ivy", status: "accepted", asked: null },
  ], on_service: [] });
  const CANT = "Ozzie can't say whether anything needs a decision this Sunday: Breeze doesn't share how many people each role needs.";
  const LIMIT = "Breeze doesn't share how many people each role needs, so Ozzie can't say whether a role is full.";
  // The check is current: an out-of-date one is never an all-clear whatever else.
  beforeAll(() => { vi.setSystemTime(NOW); });
  afterAll(() => { vi.useRealTimers(); });
  const look: AgentStepReply = { content: "", tool_calls: [{ id: "c", name: "sunday.overview", arguments: "{}" }], finish: "tool_calls" };
  const harness = async (answers: AgentStepReply[]) => {
    let n = 0;
    return createAppHarness({ workspace_id: "this-mac", data: dataFor(settled()), skills: await bundledSkills(), session: new HarnessSession(), loop: "ts", step: async () => answers[n++]! });
  };

  it("nothing open is said only of what was read on a system whose background checks Ozzie can't read, whatever kids teams are marked for Planning Center (Codex review 33, #1)", async () => {
    // (B1 Church shares how many each role needs, so nothing else stops it.)
    const accepted = b1Capture(), all = { ...accepted, positions: accepted.positions.map(p => ({ ...p, needed: 0 })), assignments: accepted.assignments.map(a => ({ ...a, status: "accepted" as const })) };
    for (const rules of [{}, { kidsTeams: [{ team_id: "7001", min_confirmed: 1 }] }]) {
      const data = dataFor(all, { sundayLeads: [], checkInAfterSundaysInARow: 3, ...rules });
      const { paragraphs } = await openDecisions(new HarnessTools(data, new HarnessSession(), { now: () => NOW }), new AbortController().signal);
      expect(data.brief!.findings.filter(f => f.tone === "decision")).toEqual([]);
      expect(paragraphs).toEqual([NOTHING_IN_WHAT_WAS_READ, expect.stringContaining("can't read background checks from B1 Church")]);
    }
  });

  it("answered on this Mac: says the limit, never that nothing open needs a decision", async () => {
    const data = dataFor(settled());
    expect(data.brief!.findings.filter(f => f.tone === "decision")).toEqual([]);
    const out = await openDecisions(new HarnessTools(data, new HarnessSession(), { now: () => NOW }), new AbortController().signal);
    expect(out.paragraphs).not.toContain(NOTHING_OPEN);
    expect(out.paragraphs).toEqual([CANT, "Ozzie can't read background checks from Breeze, so it doesn't check them for your kids roles."]);
    expect(out.gaps).toContain(LIMIT);
    const turn = await askOzzie(await harness([]), "Is everything ready? Any background checks missing?", { skills: await bundledSkills() });
    if (turn.state !== "answered") throw new Error(turn.state);
    expect(turn.answer.body).not.toContain(NOTHING_OPEN);
    expect(turn.answer.body).toContain(CANT);
    expect(turn.answer.gaps).toContain(LIMIT);
  });

  it("answered by the AI that nothing needs a decision: only what was read is said, with the limit", async () => {
    const nothing: AgentStepReply = { content: '{"answer":"nothing-needs-a-decision"}', tool_calls: [], finish: "stop" };
    const turn = await askOzzie(await harness([look, nothing]), "How are we doing?", { skills: await bundledSkills() });
    if (turn.state !== "answered") throw new Error(turn.state);
    expect(turn.answer.body.split("\n\n")[0]).toBe("Nothing in what was read needs a decision.");
    expect(turn.answer.gaps).toContain(LIMIT);
    const job = await harness([look, nothing]);
    const run = await job.ask("How are we doing?");
    if (!run.ok) throw new Error(run.refusal);
    const kept = keptWriteup(job, run.outcome, await writeupLooked(job, run.outcome));
    expect(kept.lines).toEqual(["Nothing in what was read needs a decision."]);
    expect(kept.gaps).toContain(LIMIT);
  });

  it("a kids role at its number is still not all there is to it", async () => {
    const data = dataFor(settled(), withSystemKids({ sundayLeads: [], checkInAfterSundaysInARow: 3 }, "breeze:perlandera", "greeter", 1, "Greeter"));
    const q = kidsQuestion("Is Greeter covered for the kids?", data)!;
    const out = await kidsAnswer(new HarnessTools(data, new HarnessSession(), { now: () => NOW }), q, new AbortController().signal);
    expect(out.paragraphs.join(" ")).not.toContain("found nothing for");
    expect(out.paragraphs).toEqual([CANT_TELL]);
  });
});

// A service watched that isn't read yet, or has passed with its next plan not answered for (HarnessData `unread`): nothing
// said of every service is ever said as the whole of it, in Ask, the copies for other AI apps, or Siri (issues 227 and 229).
import { describe, expect, it } from "vitest";
import { composeAnswer } from "../../../core/src/harness/compose.js";
import type { HarnessData } from "../../../core/src/harness/index.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { HarnessTools } from "../../../core/src/harness/tools.js";
import { checkText } from "../../../core/mcp/render.js";
import { parseSharedCheck, sharedCheckText, sharedEnvelopes } from "../../../core/mcp/snapshot.js";
import { shortcutsAnswer, shortcutsEnvelopes } from "../../../core/mcp/shortcuts.js";
import { evidenceGaps } from "../src/harness-words.js";
import { crowded, FRESH, harnessData, twoServices } from "../../../core/test/harness/fixtures.js";

const signal = new AbortController().signal;
const tools = (data: HarnessData) => new HarnessTools(data, new HarnessSession(), { now: () => FRESH });
const UNREAD = "Planning Center Services: part of this couldn't be read.";
const WHOLE = ["sunday.overview", "sunday.open_needs", "sunday.pending_requests", "sunday.rule_checkins", "sunday.not_checked"] as const;

describe("a service watched isn't read yet", () => {
  const data = twoServices(harnessData({ mode: "live" }));

  it("every answer about all of them is partial, and Ask says part couldn't be read; one about a service that was read isn't", async () => {
    for (const name of WHOLE) {
      expect((await tools(data).run(name, {}, signal)).completeness, name).toBe("complete");
      const envelope = await tools({ ...data, unread: true }).run(name, {}, signal);
      expect(envelope.completeness, name).toBe("partial");
      expect(evidenceGaps([envelope], "live"), name).toEqual([UNREAD]);
      expect((await tools({ ...data, unread: true }).run(name, {}, signal, "t", ["Canary Youth Night"])).completeness, name).toBe("complete");
    }
  });

  it("what wasn't checked never says every read completed", async () => {
    const envelope = await tools({ ...data, unread: true }).run("sunday.not_checked", {}, signal);
    const said = composeAnswer(JSON.stringify({ answer: "facts", facts: [(envelope.payload as { fact: string }).fact] }), [envelope]).paragraphs.join(" ");
    expect(said).not.toMatch(/reads completed/u);
    expect(said).toMatch(/didn't complete/u);
  });

  it("an overview also shortened to fit still says it, in Ask, in the copy for other AI apps and to Siri", async () => {
    const long = crowded();
    for (const unread of [false, true]) {
      const all = await sharedEnvelopes(tools({ ...long, ...(unread ? { unread } : {}) }));
      const overview = all.find(e => e.tool === "sunday.overview")!;
      expect((overview.payload as { left_out_for_length: number }).left_out_for_length).toBeGreaterThan(0);
      expect(evidenceGaps([overview], "live").includes(UNREAD)).toBe(unread);
      const file = sharedCheckText(shortcutsEnvelopes(all), [], FRESH, "B2C3D4F5G6H7");
      expect(/may be incomplete/u.test(shortcutsAnswer("sunday", { on: true, text: file, nowMs: Date.parse(FRESH), timeZone: "America/New_York" }))).toBe(unread);
      const copy = parseSharedCheck(sharedCheckText(all, [], FRESH, "B2C3D4F5G6H7"));
      expect(checkText(copy, ["sunday.overview"], Date.parse(FRESH)).includes("part of what this depends on couldn't be read")).toBe(unread);
    }
  });
});

describe("where an overview's rooms and group meetings came from, when the first service gives none", () => {
  const live = harnessData({ mode: "live" });
  const YOUTH = "Canary Youth Night";
  const sourced = async (data: HarnessData) => {
    const t = tools(data);
    const overview = await t.run("sunday.overview", {}, signal);
    const kinds = (overview.payload as { findings: { kind: string }[] }).findings.map(f => f.kind);
    return { kinds, sources: t.rowSources() };
  };
  it("another service's own are still named as Planning Center Calendar and Groups, never as all of them", async () => {
    // Not read yet (its next plan is on its way), or read too long ago to count.
    for (const operations of [null, { ...live.operations!, stale: true }]) {
      const { kinds, sources } = await sourced({ ...live, operations, unread: true, alsoOperations: [{ name: YOUTH, operations: { ...live.operations!, result: { ...live.operations!.result!, findings: live.operations!.result!.findings.filter(f => f.kind === "room-overlap") } }, rooms: true }] });
      expect(kinds).toContain("room use needs review");
      expect(sources).toMatchObject({ check_time: live.operations!.checked_at, completeness: { "Planning Center Calendar": "partial", "Planning Center Groups": "partial" } });
    }
  });
  it("a first service that has passed gives only its follow-ups: the others' rooms, read whole, are all of them", async () => {
    const { sources } = await sourced({ ...live, operations: null, followUpsOnly: true, alsoOperations: [{ name: YOUTH, operations: live.operations!, rooms: true }] });
    expect(sources?.completeness).toMatchObject({ "Planning Center Calendar": "complete", "Planning Center Groups": "complete" });
  });
  it("but not all of them while another service's own were read too long ago to say", async () => {
    const old = { ...live.operations!, stale: true };
    for (const operations of [null, old]) {
      const { kinds, sources } = await sourced({ ...live, operations, followUpsOnly: true, alsoOperations: [{ name: YOUTH, operations: live.operations!, rooms: true }, { name: "Canary Prayer Night", operations: old, rooms: true }] });
      expect(kinds).toContain("room use needs review");
      expect(sources).toMatchObject({ check_time: live.operations!.checked_at, completeness: { "Planning Center Calendar": "partial", "Planning Center Groups": "partial" } });
    }
  });
  it("with no service's own fresh, there is nothing to name", async () => {
    expect((await sourced({ ...live, operations: null, alsoOperations: [{ name: YOUTH, operations: null, rooms: true }] })).sources).toBeNull();
    expect((await sourced({ ...live, operations: { ...live.operations!, stale: true } })).sources).toBeNull();
  });
});

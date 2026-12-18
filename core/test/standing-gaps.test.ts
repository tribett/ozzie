// Gaps that stand from check to check (owner decisions 2026-12-09, issues 76 and 96): a check whose only gaps never clear
// by checking again carries them by Planning Center person id (sunday-brief.ts `standing_gaps`), so a phone can name them
// instead of the general warning. The Mac's words never change, and the field reaches nothing that is sent: no model, no
// shared copy, no spoken briefing. Fixed fictional data only.
import { describe, expect, it } from "vitest";
import { buildSundayBrief, type SundayBrief } from "../src/sunday-brief.js";
import { BACKGROUND_CHECKS, forModels } from "../src/kids-rules.js";
import type { SundayCapture, SundayRead, SundayRules } from "../src/sunday-capture.js";
import { nov22Capture, PEOPLE, TEAMS, withFictionalBackgroundChecks } from "../src/fictional-sunday.js";
import { exampleCapture } from "../src/example.js";
import { buildSystemBrief } from "../src/church-systems/brief.js";
import { b1Capture, breezeCapture, NOW as SYSTEM_NOW } from "./church-systems/fixtures.js";
import { buildSpokenBriefing } from "../src/spoken-briefing.js";
import { AskSession, buildAskContext } from "../src/ask.js";
import { HarnessSession } from "../src/harness/session.js";
import { HarnessTools, type HarnessData } from "../src/harness/tools.js";
import { allEnvelopes, harnessData } from "./harness/fixtures.js";
import { sharedCheckText, sharedEnvelopes } from "../mcp/snapshot.js";

const NOW = "2026-11-20T15:05:00Z";
const STALE = "2026-11-20T17:15:30Z";
const basic: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const kids: SundayRules = { ...basic, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] };
const live = (capture: SundayCapture, rules: SundayRules = basic, now = NOW): SundayBrief => buildSundayBrief(capture, rules, now);

const map = (c: SundayCapture, f: (r: SundayRead) => SundayRead): SundayCapture => ({ ...c, reads: c.reads.map(f) });
const ended = (r: SundayRead, outcome: string): SundayRead => { const t: SundayRead = { ...r, outcome }; delete t.body; return t; };
/** One person's own blockouts in Planning Center, as their one blockout row. */
const blockout = (person: string, attributes: Record<string, unknown>) => (c: SundayCapture): SundayCapture => map(c, r => r.collection === "person_blockouts" && r.person_id === person
  ? { ...r, body: { data: [{ type: "Blockout", id: `9${person}`, attributes }], meta: { count: 1, total_count: 1 } } } : r);
/** Cameron (pending on Lyrics) blocks out every week: a repeating blockout isn't placed on dates, so it can't be checked. */
const repeating = blockout(PEOPLE.lyricsPending, { starts_at: "2026-10-04T13:00:00Z", ends_at: "2026-10-04T17:00:00Z", repeat_frequency: "every_1_week" });
/** Blake (confirmed on Nursery) has a blockout whose start isn't a time Ozzie can read. */
const unreadableTimes = blockout(PEOPLE.nurseryConfirmed, { starts_at: "soon", ends_at: "2026-11-22T17:00:00Z", repeat_frequency: "no_repeat" });
const blakes = (r: SundayRead) => r.collection === BACKGROUND_CHECKS && r.people_person_id === PEOPLE.nurseryConfirmed;
const withChecks = () => withFictionalBackgroundChecks(nov22Capture());
/** Planning Center refuses this login Blake's background checks: the same on every check (issue 96). */
const denied = (c: SundayCapture) => map(c, r => blakes(r) ? ended(r, "denied") : r);
/** No background-check read for Blake: in a live check, a kids team marked in Church rules after it was made. */
const notRead = (c: SundayCapture) => ({ ...c, reads: c.reads.filter(r => !blakes(r)) });
/** The brief without the field: everything else must be byte for byte the same. */
const without = (b: SundayBrief): SundayBrief => { const copy = { ...b }; delete copy.standing_gaps; return copy; };

describe("a check whose only gaps stand from check to check names them, by person id", () => {
  it("a scheduled person's repeating blockout: their id, as a repeating blockout", () => {
    const b = live(repeating(nov22Capture()));
    expect(b.partial).toBe(true);
    expect(b.standing_gaps).toEqual({ blockouts_repeating: [PEOPLE.lyricsPending], blockouts_other: [], background_checks: [] });
    // The Mac's line is as it was.
    expect(b.not_checked).toContain("Blockouts for 1 scheduled person couldn't be checked for this service time.");
  });

  it("a blockout whose times can't be read stands too, but isn't said to repeat", () => {
    expect(live(unreadableTimes(nov22Capture())).standing_gaps).toEqual({ blockouts_repeating: [], blockouts_other: [PEOPLE.nurseryConfirmed], background_checks: [] });
    const both = live(unreadableTimes(repeating(nov22Capture())));
    expect(both.standing_gaps).toEqual({ blockouts_repeating: [PEOPLE.lyricsPending], blockouts_other: [PEOPLE.nurseryConfirmed], background_checks: [] });
    expect(both.not_checked).toContain("Blockouts for 2 scheduled people couldn't be checked for this service time.");
  });

  it("a background check that stands, with a repeating blockout or alone", () => {
    expect(live(denied(withChecks()), kids).standing_gaps).toEqual({ blockouts_repeating: [], blockouts_other: [], background_checks: [PEOPLE.nurseryConfirmed] });
    expect(live(repeating(denied(withChecks())), kids).standing_gaps).toEqual({ blockouts_repeating: [PEOPLE.lyricsPending], blockouts_other: [], background_checks: [PEOPLE.nurseryConfirmed] });
    // People not part of the connection: everyone on the kids teams.
    const off = live(map(withChecks(), r => r.collection === BACKGROUND_CHECKS ? ended(r, "not-requested") : r), kids);
    expect(off.standing_gaps).toEqual({ blockouts_repeating: [], blockouts_other: [], background_checks: [PEOPLE.nurseryConfirmed, PEOPLE.lyricsPending].sort() });
  });

  it("a whole check, or one read whole but out of date, has no field", () => {
    for (const b of [live(nov22Capture()), live(withChecks(), kids), live(repeating(nov22Capture()), basic, STALE)]) {
      expect(Object.hasOwn(b, "standing_gaps")).toBe(false);
    }
  });

  it("the example church: Drew's repeating blockout is someone who could help, not someone scheduled, so nothing is read in part", () => {
    const b = buildSundayBrief(exampleCapture({ weeks: 0, back: 0 }), basic, nov22Capture().completed_at, true);
    expect(b.partial).toBeUndefined();
    expect(Object.hasOwn(b, "standing_gaps")).toBe(false);
    expect(b.findings.find(f => f.kind === "needs-people" && f.position!.name === "Greeter")!.people!.unverified.map(p => p.person_id)).toEqual([PEOPLE.drew]);
  });
});

describe("anything else that left the check read in part keeps the general warning: no field", () => {
  const cases: [string, SundayBrief][] = [
    ["a Services read that failed", live(map(repeating(nov22Capture()), r => r.collection === "needed_positions" ? ended(r, "timeout") : r))],
    ["someone who could help: blockouts not read", live(map(repeating(nov22Capture()), r => r.collection === "person_blockouts" && r.person_id === PEOPLE.riley ? ended(r, "timeout") : r))],
    ["a background-check read that took too long", live(repeating(map(withChecks(), r => blakes(r) ? ended(r, "timeout") : r)), kids)],
    ["a background-check read cut short", live(repeating(map(withChecks(), r => blakes(r) ? { ...r, outcome: "truncated" } : r)), kids)],
    ["a background-check read Planning Center failed", live(repeating(map(withChecks(), r => blakes(r) ? ended(r, "provider-failure") : r)), kids)],
    ["no background-check read made at all", live(repeating(nov22Capture()), kids)],
    // Review of ce3a5226, L2: never past the people a check reads in a live check (that bound cuts the plan's team_members
    // read short, so the check failed), but a kids team marked after the check, which the next check reads.
    ["someone on a kids team with no background-check read", live(notRead(withChecks()), kids)],
    ["the same, beside a repeating blockout and a background check that stands", live(repeating(notRead(map(withChecks(), r =>
      r.collection === BACKGROUND_CHECKS && r.people_person_id === PEOPLE.lyricsPending ? ended(r, "denied") : r))), kids)],
  ];
  for (const [name, b] of cases) it(name, () => {
    expect(b.partial).toBe(true);
    expect(Object.hasOwn(b, "standing_gaps")).toBe(false);
  });

  it("a church system's check never has it: phones are Planning Center only", () => {
    for (const capture of [b1Capture(), breezeCapture()]) for (const zone of [capture.church.time_zone, null]) {
      const built = buildSystemBrief(capture, { confirmedZone: zone }, SYSTEM_NOW);
      if (!built.ok) throw new Error("the fixture builds");
      expect(Object.hasOwn(built.brief, "standing_gaps")).toBe(false);
    }
  });
});

describe("the field holds ids only, and reaches nothing that is sent", () => {
  const capture = repeating(denied(withChecks()));
  const b = live(capture, kids);

  it("person ids, never a name", () => {
    const text = JSON.stringify(b.standing_gaps);
    expect(text).toBe(JSON.stringify({ blockouts_repeating: [PEOPLE.lyricsPending], blockouts_other: [], background_checks: [PEOPLE.nurseryConfirmed] }));
    for (const name of Object.values(capture.names)) for (const part of name.split(" ")) expect(text).not.toContain(part);
  });

  it("what a model sees has no field (forModels): a background check's gap is a background-check fact", () => {
    expect(Object.hasOwn(forModels(b), "standing_gaps")).toBe(false);
    expect(forModels(b)).toEqual(forModels(without(b)));
  });

  it("Ask's facts, the spoken briefing, every agent tool and the shared copy say exactly the same with it or without it", async () => {
    const ask = (x: SundayBrief) => buildAskContext(new AskSession(), { brief: x, names: capture.names, organization: capture.organization }, { timeZone: "America/New_York" });
    expect(JSON.stringify(ask(b))).toBe(JSON.stringify(ask(without(b))));
    const spoken = (x: SundayBrief) => buildSpokenBriefing({ attention: null, sunday: x }, { timeZone: "America/New_York" });
    expect(JSON.stringify(spoken(b))).toBe(JSON.stringify(spoken(without(b))));
    const data: HarnessData = harnessData({ mode: "live", rules: kids, capture });
    expect(data.brief!.standing_gaps).toBeDefined();
    const plain: HarnessData = { ...data, brief: without(data.brief!) };
    expect(JSON.stringify(await allEnvelopes(data))).toBe(JSON.stringify(await allEnvelopes(plain)));
    const shared = async (d: HarnessData) => sharedCheckText(await sharedEnvelopes(new HarnessTools(d, new HarnessSession(), { now: () => NOW })), [], "2026-11-20T15:06:00Z", "B4K7Q2X9M3T8");
    expect(await shared(data)).toBe(await shared(plain));
  });
});

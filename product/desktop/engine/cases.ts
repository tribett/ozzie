// The cases the findings engine must answer exactly as the page does (docs/planning/mobile-checks-while-closed.md 2.2,
// slice 2), from the fixed fictional data the page's own tests use: time zones (the church's zone, which the phone's may
// not be, and a daylight-saving change), sort order, and every fixed-data findings case (core/examples/sunday-check.ts's
// example Sunday among them). engine.test.ts writes them, with the page's answer to each, to cases.json, which every
// engine run reads: Node, JavaScriptCore on the Mac (jsc-check.swift) and Android's JavaScriptEngine (EngineParityTest).
// Invented data only: no real person or church.
import { EXAMPLE_RULES, exampleCapture } from "../../../core/examples/sunday-check.js";
import { shiftExample } from "../../../core/src/example-dates.js";
import { briefTarget, correctionEntry, stopEntry, stopScopes } from "../../../core/src/finding-feedback.js";
import { withFictionalOperationsOff } from "../../../core/src/fictional-operations.js";
import { CHECKED, LATER, nov22Capture, nov22LaterCapture, PEOPLE, TEAMS, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import type { EngineInput } from "./findings.js";

export interface EngineCase { name: string; input: EngineInput }

const BASIC: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
/** After the example Sunday: its day has passed. */
const MONDAY = "2026-11-23T13:00:00Z";

/** The capture with the church's zone (the organization read) set to `zone`. */
function inZone(capture: SundayCapture, zone: string): SundayCapture {
  const copy = structuredClone(capture);
  const org = copy.reads.find(r => r.collection === "organization")!.body!.data as { attributes: { time_zone: unknown } };
  org.attributes.time_zone = zone;
  return copy;
}
/** The capture with each id or name in `map` replaced wherever it is a whole JSON string. */
function renamed(capture: SundayCapture, map: Record<string, string>): SundayCapture {
  let text = JSON.stringify(capture);
  for (const [from, to] of Object.entries(map)) text = text.split(JSON.stringify(from)).join(JSON.stringify(to));
  return JSON.parse(text) as SundayCapture;
}
/** The capture with `collection`'s reads ended as `outcome`, their body gone. */
function failed(capture: SundayCapture, collection: string, outcome: SundayCapture["reads"][number]["outcome"]): SundayCapture {
  return { ...capture, reads: capture.reads.map(r => {
    if (r.collection !== collection) return r;
    const ended = { ...r, outcome };
    delete ended.body;
    return ended;
  }) };
}
/** The example moved by whole weeks on its church's clock (example-dates.ts), with its check time moved the same way. */
function moved(weeks: number): { capture: SundayCapture; at: (iso: string) => string } {
  const shift = { weeks, back: 0 };
  return { capture: shiftExample(exampleCapture(), shift), at: iso => shiftExample({ completed_at: iso }, shift).completed_at };
}
/** Feedback on the example Sunday: one finding stopped in its narrowest scope, one corrected (finding-feedback.ts). */
function withFeedback(rules: SundayRules): SundayRules {
  const brief = buildSundayBrief(exampleCapture(), rules, CHECKED);
  const streak = brief.findings.find(f => f.kind === "streak")!, need = brief.findings.find(f => f.kind === "needs-people")!;
  return { ...rules, feedback: [
    stopEntry(briefTarget(streak, brief.plan.id), stopScopes(briefTarget(streak, brief.plan.id))[0]!, "2026-11-19T12:00:00Z"),
    correctionEntry(briefTarget(need, brief.plan.id), "Covered by the youth team", "2026-11-19T12:05:00Z"),
  ] };
}

export function engineCases(): EngineCase[] {
  const dstEnd = moved(-3), dstStart = moved(-37);
  return [
    // Every fixed-data case of the example Sunday and its later check.
    { name: "nov22, basic rules", input: { capture: nov22Capture(), rules: BASIC, now: CHECKED } },
    { name: "nov22, example rules", input: { capture: nov22Capture(), rules: EXAMPLE_RULES, now: CHECKED } },
    { name: "nov22 later check", input: { capture: nov22LaterCapture(), rules: EXAMPLE_RULES, now: LATER } },
    { name: "nov22 with background checks", input: { capture: withFictionalBackgroundChecks(nov22Capture()), rules: { ...EXAMPLE_RULES, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] }, now: CHECKED } },
    { name: "example Sunday (core/examples/sunday-check.ts)", input: { capture: exampleCapture(), rules: EXAMPLE_RULES, now: CHECKED } },
    { name: "example Sunday, background checks off", input: { capture: exampleCapture(), rules: { ...EXAMPLE_RULES, kidsBackgroundChecks: false }, now: CHECKED } },
    { name: "example Sunday, another service (no follow-ups)", input: { capture: exampleCapture(), rules: EXAMPLE_RULES, now: CHECKED, part: { followUps: false } } },
    { name: "example Sunday, another service (no rooms)", input: { capture: exampleCapture(), rules: EXAMPLE_RULES, now: CHECKED, part: { followUps: false, rooms: false } } },
    { name: "example Sunday, read the next day", input: { capture: exampleCapture(), rules: EXAMPLE_RULES, now: MONDAY } },
    { name: "example Sunday, rooms and follow-ups off", input: { capture: withFictionalOperationsOff(exampleCapture()), rules: EXAMPLE_RULES, now: CHECKED } },
    { name: "example Sunday, with feedback", input: { capture: exampleCapture(), rules: withFeedback(EXAMPLE_RULES), now: CHECKED } },
    { name: "a read that failed (needed positions)", input: { capture: failed(nov22Capture(), "needed_positions", "error"), rules: EXAMPLE_RULES, now: CHECKED } },
    { name: "a read that ran out of time (team members)", input: { capture: failed(nov22Capture(), "team_members", "timeout"), rules: EXAMPLE_RULES, now: CHECKED } },
    { name: "a saved copy, not a live check", input: { capture: { ...nov22Capture(), kind: "recording" }, rules: EXAMPLE_RULES, now: CHECKED } },
    // Time zones: the church's zone, whatever the phone's is (the engine runs are made in other zones too).
    { name: "church in London", input: { capture: inZone(exampleCapture(), "Europe/London"), rules: EXAMPLE_RULES, now: CHECKED } },
    { name: "church in Kolkata (half hour)", input: { capture: inZone(exampleCapture(), "Asia/Kolkata"), rules: EXAMPLE_RULES, now: CHECKED } },
    { name: "church on Lord Howe (half-hour daylight saving)", input: { capture: inZone(exampleCapture(), "Australia/Lord_Howe"), rules: EXAMPLE_RULES, now: CHECKED } },
    { name: "church on the Chatham Islands", input: { capture: inZone(exampleCapture(), "Pacific/Chatham"), rules: EXAMPLE_RULES, now: CHECKED } },
    { name: "church in Honolulu", input: { capture: inZone(exampleCapture(), "Pacific/Honolulu"), rules: EXAMPLE_RULES, now: CHECKED } },
    { name: "church zone unknown to the engine", input: { capture: inZone(exampleCapture(), "Mars/Olympus_Mons"), rules: EXAMPLE_RULES, now: CHECKED } },
    // Daylight saving: the example moved to November 1, 2026 (clocks go back that morning in New York) and March 8, 2026
    // (forward), checked on the Friday before (the other side of the change) and on the Sunday itself.
    { name: "daylight saving ends (Nov 1), checked Friday", input: { capture: dstEnd.capture, rules: EXAMPLE_RULES, now: dstEnd.at(CHECKED) } },
    { name: "daylight saving ends (Nov 1), checked that Sunday", input: { capture: dstEnd.capture, rules: EXAMPLE_RULES, now: "2026-11-01T06:30:00Z" } },
    { name: "daylight saving starts (Mar 8), checked Friday", input: { capture: dstStart.capture, rules: EXAMPLE_RULES, now: dstStart.at(CHECKED) } },
    { name: "daylight saving starts (Mar 8), checked that Sunday", input: { capture: dstStart.capture, rules: EXAMPLE_RULES, now: "2026-03-08T07:30:00Z" } },
    // Sort order: ids and names that sort differently by code point, by case, with accents and with numbers.
    { name: "sort order: ids and names", input: { capture: renamed(exampleCapture(), {
      [PEOPLE.riley]: "b", [PEOPLE.sam]: "B", [PEOPLE.morgan]: "ä", [PEOPLE.casey]: "10", [PEOPLE.drew]: "9",
      [PEOPLE.greeterConfirmed]: "é", [PEOPLE.nurseryConfirmed]: "e", [PEOPLE.lyricsPending]: "Z", [PEOPLE.nurseryLeader]: "ø",
      Greeter: "Ñiños", Nursery: "niños", Lyrics: "Æther",
    }), rules: EXAMPLE_RULES, now: CHECKED } },
  ];
}

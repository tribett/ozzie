// How large watch.json's values get for a large church (review of slice 1, L4; docs/planning/mobile-checks-while-closed.md
// "Slice 1, as built"): fixtures in the page's own shapes, at the page's own limits where it has one, and generous
// numbers where it doesn't. watch_file.rs's caps must leave at least four times the largest value, and four times
// every value kept (a Sunday's decisions for the last 12 Sundays, issue 84), so a real church never meets them. Ids only, as the page keeps them; fictional numbers.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leadKey, needKey } from "../../../core/src/sunday-brief.js";
import type { LeadFacts, PositionFacts, ServingFact, SundayChange, SundayCheckMemory, SundayCheckRecord } from "../../../core/src/sunday-changes.js";
import { KEEP_SUNDAYS, REASON_MAX, type SundayDecision } from "../../../core/src/sunday-decisions.js";
import { FEEDBACK_MAX, NOTE_MAX } from "../../../core/src/finding-feedback.js";
import { MAX_WATCHED } from "../src/watched-services.js";
import type { HistoryEntry } from "../src/proactive.js";

/** A large church: several services and campuses' worth of roles, every count generous. */
const LARGE = {
  /** proactive.ts SUNDAYS_KEPT: the newest checks kept, across every watched service. */
  sundaysKept: 12,
  positions: 40, teams: 12, serviceTimes: 3, scheduledPerPositionAndTime: 2,
  /** Roles still short in one check, each with every team member placed (suggested, a possible conflict, unverified, left out). */
  shortPositions: 10, candidatesPerShort: 60,
  /** proactive.ts HISTORY_LIMIT entries in What changed, each with this many changes. */
  historyEntries: 20, changesPerEntry: 40,
  /**
   * One Sunday's decisions on one service, each with earlier ones, kept for the last 12 Sundays and the plan still watched
   * (sunday-decisions.ts KEEP_SUNDAYS, owner decision 2026-12-05, issue 84) on every service watched.
   */
  decisionsPerPlan: 10, earlierPerDecision: 2, plansKept: MAX_WATCHED * (KEEP_SUNDAYS + 1),
  /** harness-bridge.ts TRIGGERS_KEPT, in each of What happened's lists. */
  ledgerEntries: 200,
} as const;

const person = (i: number) => String(140_000_000 + i);
const team = (i: number) => String(7_590_000 + i);
const plan = (i: number) => String(92_900_000 + i);
const ROLE = (i: number) => `Kids Check-In Volunteer ${i}`;
const ORG = "1001";
const at = (day: number) => new Date(Date.UTC(2026, 0, 4 + day * 7, 15)).toISOString();
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

function record(sunday: number): SundayCheckRecord {
  const positions: Record<string, PositionFacts> = {};
  const serving: ServingFact[] = [];
  for (let p = 0; p < LARGE.positions; p++) {
    const teamId = team(p % LARGE.teams);
    const people: PositionFacts["people"] = {};
    if (p < LARGE.shortPositions) {
      const placed = ["suggestion", "possible-conflict", "unverified", "excluded"] as const;
      for (let c = 0; c < LARGE.candidatesPerShort; c++) people[person(p * 100 + c)] = placed[c % placed.length]!;
    }
    positions[needKey(teamId, ROLE(p))] = { team_id: teamId, name: ROLE(p), starts_at: at(sunday), remaining: p < LARGE.shortPositions ? 2 : 0, people };
    for (let t = 0; t < LARGE.serviceTimes; t++) for (let s = 0; s < LARGE.scheduledPerPositionAndTime; s++) {
      serving.push({ assignment_id: String(4_000_000_000 + serving.length), team_id: teamId, position: ROLE(p), person_id: person(p * 100 + s), status: "C" });
    }
  }
  const leads: Record<string, LeadFacts> = {};
  for (let t = 0; t < LARGE.teams; t++) leads[leadKey(team(t))] = { team_id: team(t), name: `${ROLE(t)} Lead`, starts_at: at(sunday), state: "confirmed" };
  return {
    version: 2, organization: ORG, plan_id: plan(sunday), plan_dates: "January 4, 2026", plan_starts_at: at(sunday), completed_at: at(sunday),
    status: "needs-attention" as SundayCheckRecord["status"], fully_read: true, failed_reads: 0, decisions: LARGE.shortPositions, positions, leads, serving,
  };
}

/** Keeping watch's memory of earlier checks (ozzie.proactive.sundays.v1), as proactive.ts saveMemory writes it. */
function largeMemory() {
  const sundays: Record<string, SundayCheckMemory> = {};
  const found: Record<string, string[]> = {}, prints: Record<string, string> = {}, days: Record<string, string[]> = {};
  for (let s = 0; s < LARGE.sundaysKept; s++) {
    const key = `${ORG}:${plan(s)}`;
    sundays[key] = { latest: record(s), known: record(s) };
    found[key] = Array.from({ length: LARGE.shortPositions + LARGE.teams }, (_, i) => i < LARGE.shortPositions ? needKey(team(i % LARGE.teams), ROLE(i)) : leadKey(team(i)));
    prints[key] = "9f86d081884c7d65";
    days[`${ORG}\u0000${at(s).slice(0, 10)}`] = Array.from({ length: 10 }, (_, i) => `["room","${ORG}","${3_000_000 + i}","${at(s)}"]`);
  }
  return { version: 1, sundays, found, prints, round: Object.keys(sundays).slice(0, MAX_WATCHED), days };
}

/** What changed (ozzie.proactive.history.v1). */
function largeHistory() {
  const change = (i: number): SundayChange => ({
    id: `["need-opened","${team(i % LARGE.teams)}","${ROLE(i)}","${person(i)}"]`, kind: "need-opened", effect: "worse", urgency: "attention",
    position: ROLE(i), team_id: team(i % LARGE.teams), person_id: person(i), from: 0, to: 2, service_starts_at: at(0),
  });
  const entries: HistoryEntry[] = Array.from({ length: LARGE.historyEntries }, (_, e) => ({
    at: at(e), kind: "changes", trigger: "scheduled", plan_id: plan(e), plan_dates: "January 4, 2026",
    changes: Array.from({ length: LARGE.changesPerEntry }, (_, i) => change(i)), notice: "sent",
  }));
  return { version: 1, entries };
}

/** One Sunday's decisions on one service (ozzie.sunday-decisions.v1:…), each reason as long as the page allows. */
function largeDecisions(): SundayDecision[] {
  const reason = "x".repeat(REASON_MAX);
  return Array.from({ length: LARGE.decisionsPerPlan }, (_, i) => ({
    key: needKey(team(i % LARGE.teams), ROLE(i)), kind: "needs-people", subject: { team_id: team(i % LARGE.teams), name: ROLE(i), interval: null },
    choice: "covered-outside", reason, decided_at: at(0),
    facts: { remaining: 2, confirmed: Array.from({ length: 6 }, (_, c) => person(c)), suggestions: Array.from({ length: 15 }, (_, c) => person(100 + c)) },
    earlier: Array.from({ length: LARGE.earlierPerDecision }, () => ({ choice: "not-needed" as const, reason, decided_at: at(0) })),
  }));
}

/** Church rules with every feedback entry the page keeps (finding-feedback.ts FEEDBACK_MAX), each note as long as it allows. */
function largeRules() {
  const feedback = Array.from({ length: FEEDBACK_MAX }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, kind: "needs-people", at: at(0), type: "correction",
    key: needKey(team(i % LARGE.teams), ROLE(i)), occurrence: plan(i), facts: `["${person(i)}","${person(i + 1)}"]`,
    scope: { team_id: team(i % LARGE.teams), position: ROLE(i) }, labels: { team: `Team ${i}`, position: ROLE(i) }, note: "x".repeat(NOTE_MAX), what: "finding",
  }));
  return { sundayLeads: Array.from({ length: LARGE.teams }, (_, t) => ({ team_id: team(t), lead_position: `${ROLE(t)} Lead` })), checkInAfterSundaysInARow: 3, feedback };
}

/** What happened's lists: each check's start and end, what it found, and which service it read. */
function largeLedger() {
  const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
  return [
    Array.from({ length: LARGE.ledgerEntries }, (_, i) => [id(i), "scheduled", "completed"]),
    Array.from({ length: LARGE.ledgerEntries }, (_, i) => [id(i), "changes"]),
    Array.from({ length: LARGE.ledgerEntries }, (_, i) => [id(i), team(i % 4)]),
  ];
}

/** watch_file.rs's caps, as the native code has them. */
function caps() {
  const rust = readFileSync(new URL("../../../core/native-auth/src/watch_file.rs", import.meta.url), "utf8");
  const cap = (name: string) => {
    const m = rust.match(new RegExp(`pub const ${name}: usize = (?:([0-9_]+) \\* )?1024 \\* 1024;`, "u"));
    expect(m, name).not.toBeNull();
    return Number((m![1] ?? "1").replaceAll("_", "")) * 1024 * 1024;
  };
  return { value: cap("MAX_VALUE_BYTES"), file: cap("MAX_FILE_BYTES") };
}

describe("watch.json's caps, against a large church", () => {
  const memory = bytes(largeMemory());
  const history = bytes(largeHistory());
  const decisions = bytes(largeDecisions());
  const rules = bytes(largeRules());
  const ledger = largeLedger().map(bytes);
  const kept = memory + history + rules * 2 + ledger.reduce((a, b) => a + b, 0) + decisions * LARGE.plansKept;

  it("the largest value is Keeping watch's memory of earlier checks, and the cap holds four of it", () => {
    expect(memory).toBeGreaterThan(Math.max(history, decisions, rules, ...ledger));
    expect(4 * memory).toBeLessThanOrEqual(caps().value);
    expect(decisions * 4).toBeLessThanOrEqual(caps().value);
  });

  it("every value kept, every service's decisions included, fits four times in the file", () => {
    expect(4 * kept).toBeLessThanOrEqual(caps().file);
  });

  it("measures what the design records", () => {
    // The numbers docs/planning/mobile-checks-while-closed.md gives (rounded to the kilobyte there).
    if (process.env.OZZIE_PRINT_SIZES) console.log(JSON.stringify({ memory, history, decisions, rules, ledger, kept }));
    expect(memory).toBeGreaterThan(500_000);
  });
});

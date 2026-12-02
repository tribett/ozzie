// A Church rules file (issue 67): what it holds, what it never holds, the strict parser, and adding rules from one.
// Fictional data only.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEAMS } from "../src/fictional-sunday.js";
import { FICTIONAL_ROOM, FICTIONAL_STEP, FICTIONAL_WORKFLOW } from "../src/fictional-operations.js";
import { feedbackOf, FEEDBACK_MAX, type FeedbackEntry, type FeedbackScope } from "../src/finding-feedback.js";
import { kidsTeams, withKidsBackgroundChecks, withKidsTeam } from "../src/kids-rules.js";
import { systemKidsMarks, withSystemKids } from "../src/church-systems/kids.js";
import type { SundayRules } from "../src/sunday-capture.js";
import {
  IMPORT_GROUPS, kidsRuleText, parseRulesFile, planImport, RULES_FILE_FORMAT, RULES_FILE_MAX_BYTES, rulesFileOf, rulesFileText, rulesInFile,
  rulesLeftOutOfFile,
  type RulesFile, type RulesHere,
} from "../src/rules-file.js";

const AT = "2026-12-01T15:00:00Z";
const LATER = "2026-12-02T09:00:00Z";
const base: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const here: RulesHere = {
  system: "planning-center", church: null,
  positions: [
    { team_id: TEAMS.greeter, name: "Greeter" }, { team_id: TEAMS.nursery, name: "Nursery" }, { team_id: TEAMS.nursery, name: "Nursery Lead" },
    { team_id: TEAMS.lyrics, name: "Lyrics" },
  ],
  rooms: [{ room_id: FICTIONAL_ROOM, name: "Fellowship Hall" }],
  kidsChoices: [],
};
type Made<E> = E extends FeedbackEntry ? Omit<E, "id" | "at"> : never;
let made = 0;
const entry = (e: Made<FeedbackEntry>): FeedbackEntry => ({ id: JSON.stringify([e.type, e.kind, made++]), at: AT, ...e } as FeedbackEntry);
/** One church's rules with one of everything, a person and typed notes among them. */
function everything(): SundayRules {
  const feedback: FeedbackEntry[] = [
    entry({ type: "urgency", kind: "needs-people", level: "right-away" }),
    entry({ type: "urgency", kind: "streak", level: "briefing" }),
    entry({ type: "stop", kind: "streak", scope: { team_id: TEAMS.greeter, position: "Greeter" }, labels: {} }),
    entry({ type: "stop", kind: "lead-missing", scope: { team_id: TEAMS.nursery }, labels: { team: "Nursery", occurrence: "December 6, 2026" } }),
    entry({ type: "stop", kind: "room-overlap", scope: { room_id: FICTIONAL_ROOM }, labels: { room: "Fellowship Hall" } }),
    entry({ type: "always", kind: "pending", action: "prepare-reminder", scope: { team_id: TEAMS.lyrics, position: "Lyrics" }, labels: {} }),
    // Never in the file: about one person, a follow-up's step, a correction and its typed note.
    entry({ type: "stop", kind: "streak", scope: { team_id: TEAMS.greeter, position: "Greeter", person_id: "990001" }, labels: {} }),
    entry({ type: "stop", kind: "group-meeting", scope: { person_id: "990002" }, labels: {} }),
    entry({ type: "stop", kind: "unowned-overdue", scope: { workflow_id: FICTIONAL_WORKFLOW, step_id: FICTIONAL_STEP }, labels: { workflow: "New guests", step: "Call Jordan Vale" } }),
    entry({ type: "correction", kind: "needs-people", key: "k", occurrence: "1", facts: "[]", scope: { team_id: TEAMS.greeter, position: "Greeter", person_id: "990003" },
      labels: {}, note: "Jordan Vale is away", what: "person" }),
  ];
  return withKidsTeam(withKidsTeam({ ...base, feedback }, TEAMS.nursery, 2, "Nursery, Nursery Lead"), TEAMS.lyrics, 1, "Lyrics");
}

describe("the rules file holds rules only", () => {
  it("holds the kids-team counts, notice choices, and stop and always entries for teams, roles and rooms", () => {
    const file = rulesFileOf(everything(), here);
    expect(file.format).toBe(RULES_FILE_FORMAT);
    expect(file.version).toBe(1);
    expect(file.kids).toEqual([{ id: TEAMS.nursery, min_confirmed: 2, name: "Nursery, Nursery Lead" }, { id: TEAMS.lyrics, min_confirmed: 1, name: "Lyrics" }]);
    expect(file.notices).toEqual([{ kind: "needs-people", level: "right-away" }, { kind: "streak", level: "briefing" }]);
    expect(file.stop).toEqual([
      { kind: "lead-missing", scope: { team_id: TEAMS.nursery }, labels: { team: "Nursery" } },
      { kind: "room-overlap", scope: { room_id: FICTIONAL_ROOM }, labels: { room: "Fellowship Hall" } },
      { kind: "streak", scope: { team_id: TEAMS.greeter, position: "Greeter" }, labels: {} },
    ]);
    expect(file.always).toEqual([{ kind: "pending", action: "prepare-reminder", scope: { team_id: TEAMS.lyrics, position: "Lyrics" }, labels: {} }]);
    expect(rulesInFile(file)).toBe(8);
    const text = rulesFileText(file);
    // The same file the native side's tests check it would save (rules_file_tests.rs), byte for byte.
    expect(text).toBe(readFileSync(new URL("./fixtures/rules-file/example.json", import.meta.url), "utf8"));
    for (const never of ["person_id", "990001", "990002", "990003", "note", "correction", "Jordan Vale", "is away", "workflow", "step", "occurrence", "December 6", AT])
      expect(text).not.toContain(never);
  });

  it("never holds a person id, a typed note, a correction or a follow-up, whatever the rules hold (names planted, 300 seeded runs)", () => {
    // A small seeded generator: each run makes Church rules with random entries of every type, names planted in every
    // free-text place an entry has, and person ids drawn from a range no team or room id uses.
    let seed = 20261201;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const pick = <T,>(xs: readonly T[]) => xs[rand(xs.length)]!;
    const NAMES = ["Jordan Vale", "Priya Okonkwo-Lund", "Zeb Quill", "Maëlle Durand", "O'Shea Brannagh"];
    const KINDS = ["needs-people", "pending", "streak", "lead-missing", "room-overlap", "unowned-overdue", "group-meeting", "blockout", "checkins-below-rule"];
    for (let run = 0; run < 300; run++) {
      const planted = new Set<string>();
      const name = () => { const n = `${pick(NAMES)} ${run}`; planted.add(n); return n; };
      const person = () => { const id = String(880000000 + rand(1000000)); planted.add(id); return id; };
      const scope = (): FeedbackScope => pick<() => FeedbackScope>([
        () => ({ team_id: TEAMS.greeter, position: "Greeter", person_id: person() }),
        () => ({ person_id: person() }),
        () => ({ team_id: TEAMS.nursery }),
        () => ({ team_id: TEAMS.lyrics, position: "Lyrics" }),
        () => ({ room_id: FICTIONAL_ROOM }),
        () => ({ workflow_id: FICTIONAL_WORKFLOW, step_id: FICTIONAL_STEP }),
        () => ({ workflow_id: FICTIONAL_WORKFLOW }),
      ])();
      const labels = () => ({ occurrence: name(), workflow: name(), step: name() });
      const feedback: FeedbackEntry[] = Array.from({ length: 1 + rand(25) }, () => {
        const kind = pick(KINDS), s = scope();
        switch (rand(4)) {
          case 0: return entry({ type: "correction", kind, key: name(), occurrence: "1", facts: JSON.stringify([name()]), scope: s, labels: labels(), note: name(),
            ...(rand(2) ? { what: "person" as const } : {}) });
          case 1: return entry({ type: "stop", kind, scope: s, labels: labels() });
          case 2: return entry({ type: "always", kind, action: "prepare-reminder", scope: s, labels: labels() });
          default: return entry({ type: "urgency", kind, level: pick(["right-away", "briefing"] as const) });
        }
      });
      const rules = withKidsTeam({ ...base, feedback }, TEAMS.nursery, 1 + rand(10), "Nursery");
      const file = rulesFileOf(rules, here);
      const text = rulesFileText(file);
      for (const p of planted) expect(text).not.toContain(p);
      expect(text).not.toMatch(/person_id|workflow|step_id|"note"|correction|occurrence|"what"|"facts"|"key"|"at"|"id": "\[/u);
      // What Ozzie saves it can always read back, exactly.
      expect(parseRulesFile(text)).toEqual({ file });
    }
  });
});

describe("the parser is strict", () => {
  const good = () => JSON.parse(rulesFileText(rulesFileOf(everything(), here))) as Record<string, unknown> & RulesFile;
  const refused = (v: unknown) => expect(parseRulesFile(typeof v === "string" ? v : JSON.stringify(v))).toEqual({ problem: "not-rules" });

  it("reads a good file", () => {
    expect("file" in parseRulesFile(JSON.stringify(good()))).toBe(true);
  });
  it("refuses anything that isn't a rules file of this version", () => {
    refused("not json");
    refused("[]");
    refused(null);
    refused({ ...good(), format: "something-else" });
    refused({ ...good(), version: 2 });
    refused({ ...good(), system: "genesis" });
    const missing = good() as Record<string, unknown>;
    delete missing.notices;
    refused(missing);
    expect(parseRulesFile(42)).toEqual({ problem: "not-rules" });
  });
  it("refuses unknown fields and wrong types, anywhere", () => {
    refused({ ...good(), extra: true });
    refused({ ...good(), kids: [{ id: TEAMS.nursery, min_confirmed: 2, colour: "blue" }] });
    refused({ ...good(), kids: [{ id: TEAMS.nursery, min_confirmed: "2" }] });
    refused({ ...good(), kids: [{ id: TEAMS.nursery, min_confirmed: 0 }] });
    refused({ ...good(), kids: [{ id: TEAMS.nursery, min_confirmed: 11 }] });
    refused({ ...good(), kids: [{ id: TEAMS.nursery, min_confirmed: 2.5 }] });
    refused({ ...good(), kids: [{ id: "nursery", min_confirmed: 2 }] });
    refused({ ...good(), kids: [{ id: TEAMS.nursery, min_confirmed: 2 }, { id: TEAMS.nursery, min_confirmed: 3 }] });
    refused({ ...good(), kids: Array.from({ length: 11 }, (_, i) => ({ id: String(100 + i), min_confirmed: 2 })) });
    refused({ ...good(), notices: [{ kind: "made-up", level: "briefing" }] });
    refused({ ...good(), notices: [{ kind: "worth-a-look", level: "right-away" }] });
    refused({ ...good(), notices: [{ kind: "streak", level: "loud" }] });
    refused({ ...good(), notices: [{ kind: "streak", level: "briefing", type: "urgency" }] });
    refused({ ...good(), stop: [{ kind: "too-few-confirmed", scope: { team_id: TEAMS.nursery } }] });
    refused({ ...good(), stop: [{ kind: "streak", scope: {} }] });
    refused({ ...good(), stop: [{ kind: "streak", scope: { team_id: 7593350 } }] });
    refused({ ...good(), always: [{ kind: "pending", action: "send-it", scope: { team_id: TEAMS.lyrics } }] });
    refused({ ...good(), stop: "everything" });
  });
  it("refuses anything about one person, a correction, a typed note or a follow-up, even beside good rules", () => {
    refused({ ...good(), stop: [...good().stop, { kind: "streak", scope: { team_id: TEAMS.greeter, position: "Greeter", person_id: "990001" } }] });
    refused({ ...good(), stop: [{ kind: "group-meeting", scope: { person_id: "990002" } }] });
    refused({ ...good(), always: [{ kind: "pending", action: "prepare-reminder", scope: { team_id: TEAMS.lyrics }, labels: {}, note: "Jordan Vale" }] });
    refused({ ...good(), corrections: [{ kind: "needs-people", note: "Jordan Vale is away" }] });
    refused({ ...good(), stop: [{ type: "correction", kind: "streak", scope: { team_id: TEAMS.greeter } }] });
    refused({ ...good(), stop: [{ kind: "unowned-overdue", scope: { workflow_id: FICTIONAL_WORKFLOW, step_id: FICTIONAL_STEP } }] });
    refused({ ...good(), stop: [{ kind: "lead-missing", scope: { team_id: TEAMS.nursery }, labels: { team: "Nursery", occurrence: "December 6" } }] });
    refused({ ...good(), stop: [{ kind: "lead-missing", scope: { team_id: TEAMS.nursery }, labels: { room: "Fellowship Hall" } }] });
    refused({ ...good(), stop: [{ kind: "lead-missing", scope: { team_id: TEAMS.nursery }, labels: { team: "Nursery\u0007" } }] });
  });
  it("refuses any scope shape no card makes for its kind (review M1)", () => {
    // A role's kind is about a role on a team; a lead's or a Check-Ins room's about a team; an overlap about a room.
    refused({ ...good(), stop: [{ kind: "streak", scope: { team_id: TEAMS.greeter } }] });
    refused({ ...good(), stop: [{ kind: "streak", scope: { position: "Greeter" } }] });
    refused({ ...good(), always: [{ kind: "pending", action: "prepare-reminder", scope: { position: "Lyrics" } }] });
    refused({ ...good(), stop: [{ kind: "lead-missing", scope: { team_id: TEAMS.nursery, position: "Nursery" } }] });
    refused({ ...good(), stop: [{ kind: "room-overlap", scope: { team_id: TEAMS.nursery } }] });
    refused({ ...good(), stop: [{ kind: "streak", scope: { room_id: FICTIONAL_ROOM } }] });
    refused({ ...good(), stop: [{ kind: "group-meeting", scope: { team_id: TEAMS.greeter, position: "Greeter" } }] });
    refused({ ...good(), system: "b1", kids: [], stop: [{ kind: "lead-missing", scope: { team_id: "?" } }], always: [] });
    refused({ ...good(), system: "breeze", kids: [], stop: [{ kind: "lead-missing", scope: { team_id: "?" } }], always: [] });
    // A role with no team, as B1 Church and Breeze give it, is a role all the same.
    expect("file" in parseRulesFile(JSON.stringify({ ...good(), system: "breeze", kids: [], stop: [{ kind: "streak", scope: { team_id: "?", position: "Nursery" } }], always: [] }))).toBe(true);
  });
  it("a shape no card makes is never saved either, so what Ozzie saves it reads back exactly", () => {
    const odd = { ...base, feedback: [
      entry({ type: "stop", kind: "streak", scope: { team_id: TEAMS.greeter }, labels: {} }),
      entry({ type: "stop", kind: "lead-missing", scope: { team_id: TEAMS.nursery, position: "Nursery" }, labels: {} }),
    ] };
    const file = rulesFileOf(odd, here);
    expect(file.stop).toEqual([]);
    expect(parseRulesFile(rulesFileText(file))).toEqual({ file });
  });
  it("shares only entries for a team, role or room in this church's latest check (review L3)", () => {
    const file = rulesFileOf(everything(), { ...here, positions: [{ team_id: TEAMS.greeter, name: "Greeter" }], rooms: [] });
    expect(file.stop).toEqual([{ kind: "streak", scope: { team_id: TEAMS.greeter, position: "Greeter" }, labels: {} }]);
    expect(file.always).toEqual([]);
    expect(file.notices).toHaveLength(2);
    // A Planning Center entry left on a Mac now on B1 Church never goes in its file.
    const b1 = rulesFileOf(everything(), { system: "b1", church: "b1:CH-1", positions: [{ team_id: "GRP-hosp", name: "Greeter" }], rooms: [], kidsChoices: [] });
    expect([...b1.stop, ...b1.always, ...b1.kids]).toEqual([]);
  });
  it("counts what a file leaves out because its team, role or room isn't in the latest check, and nothing else (owner decision 2026-12-02, N2)", () => {
    // Everything in the check: nothing left out, though entries about a person, a follow-up and a correction are never shared.
    expect(rulesLeftOutOfFile(everything(), here)).toBe(0);
    // Only the Greeter role in the check: the Nursery team's stop, the room's stop and the Lyrics always entry are left out.
    const narrow: RulesHere = { ...here, positions: [{ team_id: TEAMS.greeter, name: "Greeter" }], rooms: [] };
    expect(rulesLeftOutOfFile(everything(), narrow)).toBe(3);
    const file = rulesFileOf(everything(), narrow);
    const all = rulesFileOf(everything(), here);
    expect(file.stop.length + file.always.length + rulesLeftOutOfFile(everything(), narrow)).toBe(all.stop.length + all.always.length);
    // A role renamed since: its entry is left out and counted.
    expect(rulesLeftOutOfFile(everything(), { ...here, positions: here.positions.map(p => p.name === "Greeter" ? { ...p, name: "Greeters" } : p) })).toBe(1);
    expect(rulesLeftOutOfFile(base, narrow)).toBe(0);
    // Breeze: a role (team "?") renamed since is left out and counted.
    const breezeRules: SundayRules = { ...base, feedback: [entry({ type: "stop", kind: "streak", scope: { team_id: "?", position: "Nursery" }, labels: {} })] };
    const breeze: RulesHere = { system: "breeze", church: "breeze:CH-1", positions: [{ team_id: "?", name: "Nursery" }], rooms: [], kidsChoices: [] };
    expect(rulesLeftOutOfFile(breezeRules, breeze)).toBe(0);
    expect(rulesLeftOutOfFile(breezeRules, { ...breeze, positions: [{ team_id: "?", name: "Nursery Team" }] })).toBe(1);
  });

  it("refuses rooms outside Planning Center, and ids another system can't have", () => {
    refused({ ...good(), system: "b1", kids: [], stop: [{ kind: "room-overlap", scope: { room_id: FICTIONAL_ROOM } }], always: [] });
    refused({ ...good(), system: "breeze", kids: [{ id: "Nursery", min_confirmed: 2 }], stop: [], always: [] });
    refused({ ...good(), system: "breeze", kids: [], stop: [{ kind: "streak", scope: { team_id: "GRP-1", position: "Nursery" } }], always: [] });
  });
  it("refuses a file larger than the most it reads, before reading it", () => {
    const big = JSON.stringify({ ...good(), pad: "x".repeat(RULES_FILE_MAX_BYTES) });
    expect(parseRulesFile(big)).toEqual({ problem: "too-large" });
  });
});

describe("adding rules from a file", () => {
  const file = rulesFileOf(everything(), here);

  it("adds every rule this church has, and the round trip gives the same rules", () => {
    const plan = planImport(file, base, here, LATER);
    expect(plan.leftOut).toBe(0);
    expect(plan.same).toBe(0);
    expect(plan.lines.map(l => l.text)).toEqual([
      "Nursery, Nursery Lead: at least 2 confirmed people at each service time.",
      "Lyrics: at least 1 confirmed person at each service time.",
      "Always tell me right away about open roles.",
      "Put serving streaks in the briefing.",
      "Don't flag a missing lead for the Nursery, Nursery Lead team.",
      "Don't flag overlapping room bookings in Fellowship Hall.",
      "Don't flag serving streaks for Greeter.",
      "Always prepare a reminder note when a request for Lyrics has no answer yet.",
    ]);
    expect(kidsTeams(plan.next)).toEqual(kidsTeams(everything()));
    // The same rules come back; the words beside them are this church's own (its team named by its positions).
    const back = rulesFileOf(plan.next, here);
    expect({ ...back, stop: back.stop.map(x => ({ ...x, labels: {} })) }).toEqual({ ...file, stop: file.stop.map(x => ({ ...x, labels: {} })) });
    expect(back.stop[0]!.labels).toEqual({ team: "Nursery, Nursery Lead" });
    // The new entries are ordinary Church rules entries: each one a person can see and delete.
    expect(feedbackOf(plan.next)).toHaveLength(6);
    // Adding the same file again adds nothing twice.
    const again = planImport(file, plan.next, here, LATER);
    expect(again.lines).toEqual([]);
    expect(again.same).toBe(8);
    expect(again.next).toBe(plan.next);
  });

  it("shows and keeps only this church's own words for what a rule matched, never the file's (security review)", () => {
    // A crafted file: its words say Nursery and the Fellowship Hall, its ids are the Greeter team and another room.
    const lying: RulesFile = { ...file, kids: [{ id: TEAMS.greeter, min_confirmed: 2, name: "Nursery" }], notices: [],
      stop: [{ kind: "lead-missing", scope: { team_id: TEAMS.greeter }, labels: { team: "Nursery" } },
        { kind: "room-overlap", scope: { room_id: FICTIONAL_ROOM }, labels: { room: "Chapel" } }],
      always: [] };
    const plan = planImport(lying, base, here, LATER);
    expect(plan.lines.map(l => l.text)).toEqual([
      "Greeter: at least 2 confirmed people at each service time.",
      "Don't flag a missing lead for the Greeter team.",
      "Don't flag overlapping room bookings in Fellowship Hall.",
    ]);
    expect(kidsTeams(plan.next)).toEqual([{ team_id: TEAMS.greeter, min_confirmed: 2, name: "Greeter" }]);
    expect(feedbackOf(plan.next).map(e => e.type === "stop" ? e.labels : null)).toEqual([{ team: "Greeter" }, { room: "Fellowship Hall" }]);
    expect(JSON.stringify(plan)).not.toMatch(/Nursery|Chapel/u);
    // A room this church's check gives no name for is left out, never named from the file.
    const unnamed = planImport(lying, base, { ...here, rooms: [{ room_id: FICTIONAL_ROOM, name: null }] }, LATER);
    expect(unnamed.leftOut).toBe(1);
    expect(JSON.stringify(unnamed)).not.toContain("Chapel");
  });

  it("leaves out teams, roles and rooms this church doesn't have, and keeps the notice choices", () => {
    const elsewhere: RulesHere = { ...here, positions: [{ team_id: TEAMS.greeter, name: "Door Greeter" }], rooms: [] };
    const plan = planImport(file, base, elsewhere, LATER);
    expect(plan.lines.map(l => l.text)).toEqual(["Always tell me right away about open roles.", "Put serving streaks in the briefing."]);
    expect(plan.leftOut).toBe(6);
    expect(kidsTeams(plan.next)).toEqual([]);
  });

  it("leaves out every team, role and room in a file from another system", () => {
    const plan = planImport({ ...file, system: "b1" }, base, here, LATER);
    expect(plan.leftOut).toBe(6);
    expect(plan.lines).toHaveLength(2);
  });

  it("shows what a rule changes, and changes only that", () => {
    const now = withKidsTeam({ ...base, feedback: [entry({ type: "urgency", kind: "needs-people", level: "briefing" })] }, TEAMS.nursery, 3, "Nursery, Nursery Lead");
    const plan = planImport(file, now, here, LATER);
    expect(plan.lines[0]).toEqual({ group: "kids", text: "Nursery, Nursery Lead: at least 2 confirmed people at each service time.",
      instead: "Nursery, Nursery Lead: at least 3 confirmed people at each service time." });
    expect(plan.lines[2]).toEqual({ group: "notices", text: "Always tell me right away about open roles.", instead: "Put open roles in the briefing." });
    expect(feedbackOf(plan.next).filter(e => e.type === "urgency" && e.kind === "needs-people")).toHaveLength(1);
    // Nothing is changed in the rules it was given: Cancel keeps them exactly.
    expect(kidsTeams(now)[0]!.min_confirmed).toBe(3);
  });

  it("never pushes out an entry already kept, and never marks an eleventh kids team", () => {
    const fullFeedback = Array.from({ length: FEEDBACK_MAX }, (_, i) => entry({ type: "stop", kind: "streak", scope: { team_id: TEAMS.greeter, position: `Role ${i}` }, labels: {} }));
    let fullKids: SundayRules = { ...base, feedback: fullFeedback };
    for (let i = 0; i < 10; i++) fullKids = withKidsTeam(fullKids, String(800 + i), 2);
    const plan = planImport(file, fullKids, here, LATER);
    // Two kids teams, two notice choices and four stop and always entries.
    expect(plan.full).toBe(8);
    expect(plan.lines).toEqual([]);
    expect(feedbackOf(plan.next)).toEqual(fullFeedback);
    expect(kidsTeams(plan.next)).toHaveLength(10);
  });

  it("works for a church on B1 Church (its teams) and Breeze (its roles, by name), for that church only", () => {
    const b1 = "b1:CH-1", breeze = "breeze:4411";
    const b1Rules = withSystemKids({ ...base, feedback: [entry({ type: "stop", kind: "streak", scope: { team_id: "GRP-hosp", position: "Greeter" }, labels: {} })] }, b1, "GRP-kids", 3, "Kids Church");
    const b1Here: RulesHere = { system: "b1", church: "b1:CH-2", positions: [{ team_id: "GRP-hosp", name: "Greeter" }, { team_id: "GRP-kids", name: "Nursery" }], rooms: [],
      kidsChoices: [{ id: "GRP-kids", name: "Kids Church" }] };
    const b1File = rulesFileOf(b1Rules, { ...b1Here, church: b1 });
    expect(b1File.kids).toEqual([{ id: "GRP-kids", min_confirmed: 3, name: "Kids Church" }]);
    const b1Plan = planImport(b1File, base, b1Here, LATER);
    expect(b1Plan.lines.map(l => l.text)).toEqual(["Kids Church: at least 3 confirmed people at each service.", "Don't flag serving streaks for Greeter."]);
    expect(systemKidsMarks(b1Plan.next, "b1:CH-2")).toEqual([{ id: "GRP-kids", min_confirmed: 3, name: "Kids Church" }]);
    expect(systemKidsMarks(b1Plan.next, b1)).toEqual([]);

    const breezeRules = withSystemKids(base, breeze, "nursery", 2, "Nursery");
    const breezeHere: RulesHere = { system: "breeze", church: breeze, positions: [{ team_id: "?", name: "Nursery" }], rooms: [], kidsChoices: [{ id: "nursery", name: "Nursery" }] };
    const breezeFile = rulesFileOf(breezeRules, breezeHere);
    expect(parseRulesFile(rulesFileText(breezeFile))).toEqual({ file: breezeFile });
    expect(planImport(breezeFile, base, breezeHere, LATER).lines.map(l => l.text)).toEqual(["Nursery: at least 2 confirmed people at each service."]);
    // A Breeze file never reaches a B1 Church church, and the other way round.
    expect(planImport(breezeFile, base, b1Here, LATER).leftOut).toBe(1);
  });

  it("names a kids team with its service while several are watched, as Suggested rules does (review L2)", () => {
    const plan = planImport(file, base, { ...here, services: { [TEAMS.nursery]: "Youth Night" } }, LATER);
    expect(plan.lines[0]!.text).toBe("Nursery, Nursery Lead · Youth Night: at least 2 confirmed people at each service time.");
    expect(kidsTeams(plan.next)[0]!.name).toBe("Nursery, Nursery Lead");
  });

  it("groups every line: kids teams, notices, stop flagging, always prepare, in that order (owner decision 2026-12-02, L1)", () => {
    const plan = planImport(file, base, here, LATER);
    const groups = plan.lines.map(l => l.group);
    expect(new Set(groups)).toEqual(new Set(IMPORT_GROUPS));
    expect(groups).toEqual([...groups].sort((a, b) => IMPORT_GROUPS.indexOf(a) - IMPORT_GROUPS.indexOf(b)));
    expect(plan.lines.filter(l => l.group === "kids").every(l => l.text.includes("confirmed"))).toBe(true);
    expect(plan.lines.filter(l => l.group === "always").every(l => l.text.startsWith("Always prepare"))).toBe(true);
  });

  it("names each Planning Center kids team newly added whose background checks would start being read, and no other (L1)", () => {
    const people: RulesHere = { ...here, peopleGranted: true };
    const said = (h: RulesHere, r: SundayRules = base) => planImport(file, r, h, LATER).backgroundCheckTeams.map(t => t.said);
    // Checks on (the default), People in the connection: both new teams, by id.
    expect(planImport(file, base, people, LATER).backgroundCheckTeams).toEqual([{ id: TEAMS.nursery, said: "Nursery, Nursery Lead" }, { id: TEAMS.lyrics, said: "Lyrics" }]);
    // Without People in the connection nothing is read, so nothing is said (review M1).
    expect(said(here)).toEqual([]);
    expect(said({ ...here, peopleGranted: false })).toEqual([]);
    // With the service while several are watched, as the line says it.
    expect(said({ ...people, services: { [TEAMS.nursery]: "Youth Night" } })[0]).toBe("Nursery, Nursery Lead · Youth Night");
    // The church turned background checks off: none.
    expect(said(people, withKidsBackgroundChecks(base, false))).toEqual([]);
    // A team already marked, whose count only changes, is read already: not named.
    expect(said(people, withKidsTeam(base, TEAMS.nursery, 5, "Nursery"))).toEqual(["Lyrics"]);
    // A team left out (not in the check) is never named.
    expect(said({ ...people, positions: here.positions.filter(p => p.team_id !== TEAMS.lyrics) })).toEqual(["Nursery, Nursery Lead"]);
    // B1 Church and Breeze share no background checks: never.
    const b1Here: RulesHere = { system: "b1", church: "b1:CH-1", positions: [], rooms: [], kidsChoices: [{ id: "GRP-kids", name: "Nursery" }], peopleGranted: true };
    const b1File: RulesFile = { format: RULES_FILE_FORMAT, version: 1, system: "b1", kids: [{ id: "GRP-kids", min_confirmed: 2 }], notices: [], stop: [], always: [] };
    const b1 = planImport(b1File, base, b1Here, LATER);
    expect(b1.lines).toHaveLength(1);
    expect(b1.backgroundCheckTeams).toEqual([]);
  });

  it("says a kids rule as the suggested rules do (owner's approved example)", () => {
    expect(kidsRuleText("Nursery", 2, "planning-center")).toBe("Nursery: at least 2 confirmed people at each service time.");
  });
});

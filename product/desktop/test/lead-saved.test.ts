// What a leader already skipped, decided or said isn't right stays as it was after the update that gives each service time its
// own lead card and each of two openings of one role name its own (Codex review 14, #3, #5), and is never taken as said of
// another time. lead-saved-before.ts was written by the version before it. Fixed fictional data only.
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { recordSystemCheck } from "../../../core/src/church-systems/changes.js";
import type { FeedbackEntry } from "../../../core/src/finding-feedback.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import { asBefore, buildSundayBrief, type Finding, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { compareSundayCheck, recordSundayCheck, type SundayCheckRecord } from "../../../core/src/sunday-changes.js";
import { applyDecisions, decide, type SundayDecision, withDecision } from "../../../core/src/sunday-decisions.js";
import { ownWords } from "../../../core/src/kids-rules.js";
import { compareCheck } from "../src/check-compare.js";
import { shownPrint } from "../src/check-digest.js";
import { memoryOnly, printOf, skipMemory, skipOf, skippedKeys, type Skip } from "../src/phone-skips.js";
import { shortcutsAnswer, shortcutsEnvelopes } from "../../../core/mcp/shortcuts.js";
import { sharedCheckText, sharedEnvelopes } from "../../../core/mcp/snapshot.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { HarnessTools } from "../../../core/src/harness/tools.js";
import { app, ask, b1Brief, B1_NINE, ELEVEN, greeterTwice, LEAD, LEAD_RULES, made, NINE, NOW, type On, page, type Lead, planFor, SECOND_TEAM, TEAM, ZONE } from "./lead-states.js";
import { SAVED } from "./lead-saved-before.js";

type Name = keyof typeof SAVED;
interface Card { card: string; key: string; print: string; decision: SundayDecision | null; target: { kind: string; key: string; occurrence: string; facts: string; scope: object; labels: object } }
const NAMES = Object.keys(SAVED) as Name[], LEADS_ONLY = NAMES.filter(n => !n.startsWith("greeter"));
const cardsOf = (n: Name) => SAVED[n].cards as unknown as readonly Card[];
const cardOf = (f: Finding) => [f.kind, f.position?.name, f.position?.interval?.starts_at].filter(Boolean).join(" ");
function now(n: Name, feedback: FeedbackEntry[] = []): SundayBrief {
  if (n.startsWith("greeter")) return b1Brief(greeterTwice(n === "greeter at two times" ? undefined : B1_NINE), feedback);
  const [a, b] = n.split(", ") as [Lead, Lead?];
  return { ...buildSundayBrief(planFor(b ? { "9:30 AM": a, "11:30 AM": b } : { "9:30 AM": a }, false), { ...LEAD_RULES, feedback } as SundayRules, NOW), mode: "live" };
}
/** What its check is kept as, to compare the next with. */
function recordOf(n: Name): SundayCheckRecord {
  if (n.startsWith("greeter")) { const c = greeterTwice(n === "greeter at two times" ? undefined : B1_NINE); return recordSystemCheck(c, b1Brief(c)); }
  const [a, b] = n.split(", ") as [Lead, Lead?];
  return recordSundayCheck(planFor(b ? { "9:30 AM": a, "11:30 AM": b } : { "9:30 AM": a }, false), LEAD_RULES, NOW);
}
/** An unanswered request was once placed at the opening's time (#4): the same person's card, now at their own. */
const movedTo: Partial<Record<Name, Record<string, string>>> = {
  "open, pending": { "pending Coordinator 2026-11-22T14:30:00Z": "pending Coordinator 2026-11-22T16:30:00Z" },
  "pending, open": { "pending Coordinator 2026-11-22T16:30:00Z": "pending Coordinator 2026-11-22T14:30:00Z" },
};
/** Two lead openings at two times left it unsaid whether anyone led; each time is now said (#9): new facts, so new cards. */
const NEW_FACTS: readonly string[] = ["open, open: lead-unverified Coordinator"];
/** What each saved card is of, among the cards now: itself, once, or nothing where two are alike and which was meant isn't known. */
const same = (n: Name, c: Card) => NEW_FACTS.includes(`${n}: ${c.card}`) || n === "greeter twice at one time" ? [] : [movedTo[n]?.[c.card] ?? c.card];

describe("what was kept before the update (Codex review 14, #3, #4, #5)", () => {
  it("a skipped card stays skipped, and no other time's card is", () => {
    for (const n of NAMES) for (const c of cardsOf(n)) {
      const brief = now(n), skip: Skip = { church: "c", plan_id: brief.plan.id, plan_date: brief.plan.date, key: c.key, print: c.print, at: NOW };
      const keys = skippedKeys([skip], "c", brief), want = n === "greeter twice at one time" ? [c.card] : same(n, c); // (A print holds the role's own id: it tells two alike apart.)
      expect(brief.findings.filter(f => keys.has(f.key)).map(cardOf), `${n}: ${c.card}`).toEqual(want);
      expect(keys.size).toBe(want.length);
      // It is still kept after the check, and Undo takes it off.
      if (!keys.size) continue;
      const store = skipMemory(memoryOnly(), () => "2026-11-20"), f = brief.findings.find(x => keys.has(x.key))!;
      store.add(skip);
      expect(store.settle("c", brief), `${n}: ${c.card}`).toHaveLength(1);
      expect(store.undo({ church: "c", plan_id: brief.plan.id, key: f.key }, f)).toEqual([]);
    }
  });
  it("a decision still covers its own card, and no other time's", () => {
    for (const n of NAMES) for (const c of cardsOf(n)) if (c.decision) {
      const view = applyDecisions(now(n), [c.decision]);
      expect(view.items.filter(i => i.state === "resolved").map(i => cardOf(i.finding)), `${n}: ${c.card}`).toEqual(same(n, c));
      expect(view.items.filter(i => i.state === "reopened")).toEqual([]);
    }
  });
  it("what a leader said isn't right stays set aside, and nothing else is", () => {
    for (const n of NAMES) for (const c of cardsOf(n)) if (c.target.kind !== "worth-a-look") {
      const brief = now(n, [{ id: "e1", type: "correction", at: NOW, note: "", ...c.target } as FeedbackEntry]);
      // (Kept with no time, one said of two openings alike but for it fits both: neither is hidden.)
      expect((brief.hidden ?? []).map(h => cardOf(h.finding)), `${n}: ${c.card}`).toEqual(n === "greeter at two times" ? [] : same(n, c));
    }
  });
  it("a check whose cards are the same prints the same, so nothing is said to have changed", () => {
    for (const n of NAMES) {
      const brief = now(n), before = cardsOf(n).map(c => movedTo[n]?.[c.card] ?? c.card).sort(), after = brief.findings.map(cardOf).sort();
      expect(shownPrint(brief, null) === SAVED[n].digest, n).toBe(JSON.stringify(before) === JSON.stringify(after));
    }
  });
  it("the first check after it is kept as 0.18.1 kept it, and says nothing changed", () => {
    for (const n of NAMES) {
      const saved = SAVED[n] as { record?: unknown };
      if (!saved.record) continue;
      const before = saved.record as SundayCheckRecord, after = recordOf(n);
      expect({ ...after, organization: before.organization, serving: [], completed_at: "" }, n).toEqual({ ...before, completed_at: "" });
      // Compared, nothing changed, and nothing is new where the cards are the same ones, by the keys that version kept them by.
      const key = `${before.organization}:${before.plan_id}`, cards = [...new Set(cardsOf(n).map(c => c.key))], record = { ...after, organization: before.organization, serving: before.serving };
      const told = compareCheck({ sundays: { [key]: { latest: before, known: before } }, foundBy: { [key]: cards }, printBy: { [key]: SAVED[n].digest }, lastRound: [key], roomsOfDay: {} },
        { owner: before.organization, plan_id: before.plan_id, record, brief: now(n), ops: null, complete: true },
        { rules: LEAD_RULES, also: false, holds: false, several: false, urgentWithinHours: 72, trigger: "scheduled", roomsComplete: () => true }, NOW);
      expect([told.listed, told.outcome], n).toEqual([[], shownPrint(now(n), null) === SAVED[n].digest ? "nothing-new" : "changes"]);
    }
  });
});

describe("a team with only its lead on the plan, which 0.18.1 left out (Codex review 22, #6)", () => {
  /** One greeter at 9:30 with the lead there, and the second team's lead alone, at these times; `failed`: a read that didn't end. */
  const plan = (at: readonly ("9:30 AM" | "11:30 AM")[], failed = "") => {
    const c = made({ people: [{ id: "601", role: "Greeter", status: "C", at: ["9:30 AM"] }, { id: "603", role: LEAD, status: "C", at: ["9:30 AM"] }, { id: "604", role: LEAD, status: "C", at }] });
    return { ...c, reads: c.reads.map(r => r.collection === failed ? { ...r, outcome: "timeout" as const } : r.collection !== "team_members" ? r
      : { ...r, body: { ...r.body!, data: (r.body!.data as { relationships: object }[]).map((m, i) => i < 2 ? m : { ...m, relationships: { ...m.relationships, team: { data: { type: "Team", id: SECOND_TEAM } } } }) } as never }) };
  };
  const record = (...of: Parameters<typeof plan>) => recordSundayCheck(plan(...of), LEAD_RULES, NOW), options = { now: NOW, urgentWithinHours: 72 };
  it("says nothing of it at the first check since, and that a check couldn't read everything only when it couldn't", () => {
    for (const at of [["9:30 AM"], ["11:30 AM"], ["9:30 AM", "11:30 AM"]] as const) {
      const was = record(at), first = compareSundayCheck({ latest: was, known: was }, record(at), options), said = (...checks: SundayCheckRecord[]) => checks.reduce((m, r) => compareSundayCheck(m.memory, r, options), first).changes.map(c => c.kind);
      expect([was.fully_read, Object.values(was.positions).map(p => p.name), Object.values(was.leads).map(l => l.team_id)], at.join()).toEqual([true, ["Greeter"], [TEAM]]);
      expect(first.changes, at.join()).toEqual([]);
      expect(said(record(at)), at.join()).toEqual([]);
      expect(said(record(at, "person_blockouts")), at.join()).toEqual(["coverage-unverified"]);
      expect(said(record(at, "person_blockouts"), record(at)), at.join()).toEqual(["coverage-verified"]);
    }
  });
});

describe("one decision, one opening (Codex review 14, #3, #5)", () => {
  it("each service time's lead is decided, undone and skipped on its own", () => {
    for (const n of LEADS_ONLY) {
      const brief = now(n);
      for (const f of brief.findings.filter(x => x.kind === "lead-missing")) {
        const d = decide(f, "lead-expected", "He leads both", NOW, null, brief.plan.date);
        expect(applyDecisions(brief, [d]).items.filter(i => i.state === "resolved").map(i => i.finding.key), n).toEqual([f.key]);
        expect([...skippedKeys([skipOf("c", brief, f, NOW)!], "c", brief)], n).toEqual([f.key]);
      }
      const all = brief.findings.filter(x => x.kind === "lead-missing").reduce<SundayDecision[]>((list, f) => withDecision(list, decide(f, "lead-expected", "Known", NOW)), []);
      expect(applyDecisions(brief, all).items.filter(i => i.finding.kind === "lead-missing" && i.state !== "resolved"), n).toEqual([]);
    }
  });
  it("two openings of one role name at two times: what is said of one leaves the other open", () => {
    const brief = b1Brief(greeterTwice()), [nine, eleven] = brief.findings.filter(f => f.kind === "needs-people") as [Finding, Finding];
    expect(nine.key).not.toBe(eleven.key);
    for (const [one, other] of [[nine, eleven], [eleven, nine]] as const) {
      const view = applyDecisions(brief, [decide(one, "covered-outside", "The youth group has it", NOW, null, brief.plan.date)]);
      expect(view.items.map(i => [i.finding.key, i.state])).toEqual(brief.findings.map(f => [f.key, f === one ? "resolved" : "open"]));
      expect(view.items.find(i => i.finding === other)!.decision).toBeNull();
    }
    // The leader's page counts the one still open.
    const a = app([planFor({ "9:30 AM": "accepted" }, false)], LEAD_RULES);
    expect(page({ ...a, people: {} } as never, brief, [decide(nine, "covered-outside", "The youth group has it", NOW, null, brief.plan.date)])).toContain("1 thing needs a decision");
  });
  it("two alike at one time: a decision made now covers its own", () => {
    const brief = b1Brief(greeterTwice(B1_NINE)), needs = brief.findings.filter(f => f.kind === "needs-people");
    for (const f of needs) expect(applyDecisions(brief, [decide(f, "covered-outside", "Known", NOW)]).items.filter(i => i.state === "resolved").map(i => i.finding)).toEqual([f]);
  });
});

describe("a lead's card where services start together or end later (Codex review 18, #3)", () => {
  type At = readonly ("9:30 AM" | "11:30 AM")[];
  const on = (id: string, role: string, status: string, ...at: At): On => ({ id, role, status, at });
  const AT_ID = { "9:30 AM": "9001", "11:30 AM": "9002" } as const;
  /** The same check once a service was moved or lengthened: its time keeps its id. */
  const retimed = (c: ReturnType<typeof made>, at: keyof typeof AT_ID, to: { starts_at: string; ends_at: string }): typeof c => {
    const row = (r: { id: string; attributes?: object }) => r.id === AT_ID[at] ? { ...r, attributes: { ...r.attributes, ...to } } : r;
    return { ...c, reads: c.reads.map(r => !r.body ? r : { ...r, body: { ...r.body, ...(Array.isArray(r.body.data) ? { data: r.body.data.map(x => row(x as never)) } : {}),
      ...((r.body as { included?: unknown[] }).included ? { included: (r.body as { included: unknown[] }).included.map(x => row(x as never)) } : {}) } as never }) };
  };
  const nine = on("601", "Greeter", "C", "9:30 AM");

  it("what a leader said of a lead's card stays when its service ends later (Codex review 18, #3)", () => {
    const c = planFor({ "9:30 AM": "nobody", "11:30 AM": "nobody" }, false), brief = (x: typeof c): SundayBrief => ({ ...buildSundayBrief(x, LEAD_RULES, NOW), mode: "live" });
    const first = brief(c).findings.find(f => f.kind === "lead-missing" && f.position?.interval?.starts_at === NINE.starts_at)!, longer = brief(retimed(c, "9:30 AM", { ...NINE, ends_at: "2026-11-22T15:45:00Z" }));
    const view = applyDecisions(longer, [decide(first, "lead-expected", "Known", NOW)]);
    expect(view.items.filter(i => i.state === "resolved").map(i => cardOf(i.finding))).toEqual([cardOf(first)]);
  });
  it("two services that start together with different ends have one lead card, not two of one key (Codex review 18, #3)", () => {
    const c = retimed(planFor({ "9:30 AM": "nobody", "11:30 AM": "nobody" }, false), "11:30 AM", { ...NINE, ends_at: "2026-11-22T16:00:00Z" });
    const keys = buildSundayBrief(c, LEAD_RULES, NOW).leads!.map(l => l.key);
    expect(keys).toHaveLength(new Set(keys).size);
    expect(keys).toHaveLength(1);
  });
  it("another time or a rehearsal that starts with the service, whenever it ends, is never told in its place (Codex review 19, #6)", () => {
    const typed = (c: ReturnType<typeof made>, type: string, ends_at: string): typeof c => {
      const to = { ...NINE, ends_at }, r = retimed(c, "11:30 AM", to), row = (x: { id: string; attributes?: object }) => x.id === "9002" ? { ...x, attributes: { ...x.attributes, time_type: type } } : x;
      return { ...r, reads: r.reads.map(x => x.collection === "plan_times" ? { ...x, body: { ...x.body!, data: (x.body!.data as never[]).map(row) } as never } : x) };
    };
    const leads = (c: ReturnType<typeof made>) => { const b = buildSundayBrief(c, LEAD_RULES, NOW); return [b.leads!.map(l => [l.key, l.state, l.beside, l.interval]), b.findings.filter(f => f.kind.startsWith("lead-")).map(f => [f.key, f.position!.interval])]; };
    for (const status of ["C", "U", null]) for (const type of ["other", "rehearsal"]) for (const ends_at of ["2026-11-22T15:00:00Z", "2026-11-22T18:00:00Z"])
      // Set-up as a role of its own, and as another time of the Greeter's and of the lead's.
      for (const both of [false, true]) for (const setUpFirst of [false, true]) {
        const lead = (...at: At) => status ? [on("603", LEAD, status, ...at)] : [], alone = made({ people: [...lead("9:30 AM"), nine], times: ["9:30 AM"] });
        const setUp = on("602", "Set-up", "C", "11:30 AM"), greeter = on("601", "Greeter", "C", ...(both ? ["11:30 AM", "9:30 AM"] as const : ["9:30 AM"] as const));
        const people = [...lead(...(both ? ["9:30 AM", "11:30 AM"] as const : ["9:30 AM"] as const)), ...(setUpFirst ? [setUp, greeter] : [greeter, setUp])];
        const [told, cards] = leads(typed(made({ people }), type, ends_at)), [want, wantCards] = leads(alone), beside = ([k, s, , i]: unknown[]) => [k, s, i];
        expect(told!.map(beside), JSON.stringify([status, type, ends_at, both, setUpFirst])).toEqual(want!.map(beside));
        expect(cards).toEqual(wantCards);
        // The card sits beside a role at the service, not the set-up's.
        expect(told!.map(l => l[2]), JSON.stringify([status, type, ends_at, both, setUpFirst])).toEqual(["Greeter"]);
      }
  });
});

describe("a skip 0.18.1 kept is of its card whatever row its role was on (Codex review 17, #9)", () => {
  it("the first, the one past sixty, and the last a check can hold", () => {
    const ROLES = 600, open = Array.from({ length: ROLES }, (_, i) => ({ role: `Role ${i + 1}`, at: "9:30 AM" as const })), check = (from: number, to: number) => {
      const b = buildSundayBrief(made({ people: [], open: open.slice(from, to), times: ["9:30 AM"] }), { ...LEAD_RULES, sundayLeads: [] } as SundayRules, NOW);
      return { ...b, mode: "live" as const };
    };
    for (const [row, size] of [[1, 61], [60, 61], [61, 61], [ROLES, ROLES]] as const) {
      const brief = check(0, size), f = brief.findings.find(x => x.position!.name === `Role ${row}`)!;
      expect(f.position!.id).toBe(`position:${row}`);
      const kept: Skip = { ...skipOf("c", brief, f, NOW)!, key: f.key, print: printOf(ownWords(asBefore(f)), brief.plan.id) };
      const store = memoryOnly();
      skipMemory(store, () => "2026-11-20").add(kept);
      expect([...skippedKeys(skipMemory(store, () => "2026-11-20").settle("c", brief), "c", brief)], `row ${row}`).toEqual([f.key]);
      // Its role's own row says nothing about it: the same once the rows before it are gone, and never another's.
      expect([...skippedKeys([kept], "c", check(row - 1, size))]).toEqual([f.key]);
      expect([...skippedKeys([{ ...kept, print: "0-0" }], "c", brief)]).toEqual([]);
    }
  });
});

describe("a card skipped on the phone is of its own time (Codex review 25, #4)", () => {
  it("stays skipped when someone is scheduled to lead at another of the team's times, or no longer is", () => {
    const at = (...leads: ("9:30 AM" | "11:30 AM")[]) => app([made({ people: [{ id: "601", role: "Greeter", status: "C", at: ["9:30 AM"] }, { id: "602", role: "Greeter", status: "C", at: ["11:30 AM"] },
      ...leads.map(t => ({ id: "603", role: LEAD, status: "C", at: [t] }))] })], LEAD_RULES).brief;
    const late = (b: ReturnType<typeof at>) => b.findings.find(f => f.kind === "lead-missing" && f.position!.interval!.starts_at === ELEVEN.starts_at)!;
    for (const [then, now] of [[at(), at("9:30 AM")], [at("9:30 AM"), at()]] as const)
      expect([...skippedKeys([skipOf("c", then, late(then), NOW)!], "c", now)]).toEqual([late(now).key]);
  });
});

describe("teams are counted by team, however many times or like names they have (Codex review 17, #6)", () => {
  const on = (id: string, role: string, status: string, at: "9:30 AM" | "11:30 AM"): On => ({ id, role, status, at: [at] });
  const siri = async (a: ReturnType<typeof app>) => shortcutsAnswer("sunday", { on: true, nowMs: Date.parse(NOW), timeZone: ZONE,
    text: sharedCheckText(shortcutsEnvelopes(await sharedEnvelopes(new HarnessTools(a.data, new HarnessSession(), { now: () => NOW }))), [], NOW, "B4K7Q2X9M3T8") });
  const summary = async (a: ReturnType<typeof app>) => /This check found[^.]*\./u.exec(await ask(a, "Which teams have no scheduled lead?", "sunday.open_needs", [], '{"answer":"facts","facts":["f1"]}'))?.[0];
  const nine = on("601", "Greeter", "C", "9:30 AM"), eleven = on("602", "Usher", "C", "11:30 AM");
  const second = (people: On[]) => made({ team: SECOND_TEAM, plan: "92902555", service: "1600", people });
  it("a team with no lead at two times is one team, to Siri and in Ask", async () => {
    const one = app([made({ people: [nine, eleven] })], LEAD_RULES);
    expect(await siri(one)).toContain("1 team doesn't have a confirmed lead.");
    expect(await summary(one)).toBe("This check found 1 role with no scheduled lead.");
    // No lead at one time, and one whose answer can't be read at the other: said once, as 0.18.1 said it (Codex review 26, #3).
    const mixed = await siri(app([made({ people: [nine, eleven, on("604", LEAD, "?", "11:30 AM")] })], LEAD_RULES));
    expect(mixed).toContain("Worth a look: 1 team has a lead scheduled whose answer or serving time couldn't be confirmed.");
    expect(mixed).not.toContain("doesn't have a confirmed lead");
    const unsure = await siri(app([made({ people: [nine, eleven, on("603", LEAD, "?", "9:30 AM"), on("604", LEAD, "?", "11:30 AM")] })], LEAD_RULES));
    expect(unsure).toContain("Worth a look: 1 team has a lead scheduled whose answer or serving time couldn't be confirmed.");
  });
  it("in a list too long to give whole, a team is counted once whether its rows were left out, kept or both", async () => {
    const one = app([made({ people: [nine, eleven] })], LEAD_RULES), brief = one.data.brief!, ids = Array.from({ length: 70 }, (_, i) => `9${1000 + i}`);
    // (Every other team has two rows, so a cut falls between a team's own rows as well as between teams.)
    const findings = [0, 1].flatMap(n => ids.flatMap((team_id, i) => n && i % 2 ? [] : [{ ...brief.findings.filter(f => f.kind === "lead-missing")[n]!, id: `lead:${team_id}:${n}`, key: `${team_id}:${n}` }].map(f => ({ ...f, position: { ...f.position!, team_id } }))));
    const data = { ...one.data, brief: { ...brief, findings, leads: ids.map(team_id => ({ ...brief.leads![0]!, team_id })) } };
    const { payload } = await new HarnessTools(data, new HarnessSession(), { now: () => NOW }).run("sunday.open_needs", {}, new AbortController().signal, "t") as { payload: { needs: unknown[]; left_out?: unknown } };
    expect(payload.needs.length).toBeLessThan(findings.length);
    expect(payload.left_out).toBeDefined();
    expect(await summary({ ...one, data })).toBe("This check found 70 roles with no scheduled lead.");
  });
  it("two teams whose roles have the same names are two", async () => {
    const people = [nine, eleven], two = app([made({ people }), second([on("701", "Greeter", "C", "9:30 AM"), on("702", "Usher", "C", "11:30 AM")])], LEAD_RULES);
    expect(await siri(two)).toContain("2 teams don't have a confirmed lead.");
    expect(await summary(two)).toBe("This check found 2 roles with no scheduled lead.");
    // Kids teams too, short at two times each and named by the same roles.
    const kids = { ...LEAD_RULES, sundayLeads: [], kidsTeams: ["7593350", SECOND_TEAM].map(team_id => ({ team_id, min_confirmed: 2 })) } as SundayRules;
    expect(await siri(app([made({ people }), second([on("701", "Greeter", "C", "9:30 AM"), on("702", "Usher", "C", "11:30 AM")])], kids))).toContain("2 kids teams have fewer confirmed people");
    expect(await siri(app([made({ people })], kids))).toContain("1 kids team has fewer confirmed people");
  });
});

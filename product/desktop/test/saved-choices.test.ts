// One rule for what a leader said of a card, whatever version of the app kept it and whatever else changed on the plan since
// (Codex review 15, #4 to #6): it stays with that card while the card is unchanged, and is never taken as said of another.
// Each kind of saved choice against each change: a service time added or taken away, a role added at the same time, roles in
// another order, an update from 0.18.1, and there and back twice. Fixed fictional data only.
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { briefTarget, settleCorrections, stopScopes, withEntry, type CorrectionEntry, type FeedbackEntry } from "../../../core/src/finding-feedback.js";
import type { ServingInterval } from "../../../core/src/coverage.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import type { SystemCapture } from "../../../core/src/church-systems/types.js";
import { buildSundayBrief, plainKey, type Finding, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { applyDecisions, decide, settleDecisions, type SundayDecision, withDecision, withoutDecision } from "../../../core/src/sunday-decisions.js";
import { askedMark, askedMemory, holding } from "../src/asked.js";
import { mergeParts, partKey } from "../src/services-merge.js";
import { memoryOnly, skipMemory, skipOf, skippedKeys } from "../src/phone-skips.js";
import { app, b1Brief, B1_ELEVEN, B1_NINE, ELEVEN, greeterTwice, LEAD, LEAD_RULES, made, type Made, NINE, NOW, type On, page, planFor, type Time } from "./lead-states.js";
import { SAVED } from "./lead-saved-before.js";

const on = (id: string, role: string, status: string, ...at: Time[]): On => ({ id, role, status, at });
const check = (m: Partial<Made> & Pick<Made, "people">) => (feedback: FeedbackEntry[] = []): SundayBrief =>
  ({ ...buildSundayBrief(made({ times: ["9:30 AM", "11:30 AM"], ...m }), { ...LEAD_RULES, feedback } as SundayRules, NOW), mode: "live" });
const cardOf = (f: Finding) => [f.kind, f.position?.name, f.position?.interval?.starts_at.slice(11, 16)].filter(Boolean).join(" ");
const at = (b: SundayBrief, starts: string, kind = "lead-missing") => b.findings.find(f => f.kind === kind && f.position?.interval?.starts_at === starts)!;

type Make = (feedback?: FeedbackEntry[]) => SundayBrief;
/** The cards each saved choice covers in `later`, one after another, when it was made of `card` in `before` (`old`: as 0.18.1 kept it). */
function covered(before: Make, card: (b: SundayBrief) => Finding, laters: readonly Make[], old = false): Record<string, string[][]> {
  const was = before(), f = card(was), t = briefTarget(f, was.plan.id), key = old ? plainKey(f.key) : f.key;
  const base = { id: "e1", kind: f.kind, at: NOW, scope: t.scope, labels: t.labels ?? {} };
  // (0.18.1 kept no service time among a correction's facts.)
  const correction: FeedbackEntry = { ...base, type: "correction", key, occurrence: t.occurrence, note: "", facts: old ? t.facts.replace(/,\["at",[^\]]*\]\]$/u, "]") : t.facts };
  const made = decide(f, f.kind === "lead-missing" ? "lead-expected" : "covered-outside", "Known", NOW, null, was.plan.date), facts = { ...made.facts };
  delete facts.timed;
  const decision: SundayDecision = { ...made, key, facts: old ? facts : made.facts };
  const store = skipMemory(memoryOnly(), () => "2026-11-20"), mark = askedMark(was, f, "609", NOW, "c");
  if (!old) store.add(skipOf("c", was, f, NOW)!);
  const names = (b: SundayBrief, keys: Iterable<string>) => { const k = new Set(keys); return b.findings.filter(x => k.has(x.key)).map(cardOf); };
  const out: Record<string, string[][]> = { correction: [], decision: [], ...(old ? {} : { skip: [] }), ...(mark ? { mark: [] } : {}) };
  for (const make of laters) {
    const b = make();
    out["correction"]!.push((make([correction]).hidden ?? []).map(h => cardOf(h.finding)));
    out["decision"]!.push(applyDecisions(b, [decision]).items.filter(i => i.state === "resolved").map(i => cardOf(i.finding)));
    // (Each check settles what it no longer finds, so what goes and comes back is asked again, never the card that stayed.)
    if (!old) out["skip"]!.push(names(b, skippedKeys(store.settle("c", b), "c", b)));
    if (mark) out["mark"]!.push(holding([{ ...mark, key }], b, "c").length ? ["held"] : []);
  }
  return out;
}
/** Every kind of saved choice covers the same: `want` for each later check. */
const all = (got: Record<string, string[][]>, want: string[][]) => expect(got).toEqual(Object.fromEntries(Object.keys(got).map(k => [k, k === "mark" ? want.map(w => w.length ? ["held"] : []) : want])));

const NINE_GREETER = on("601", "Greeter", "C", "9:30 AM"), ELEVEN_USHER = on("602", "Usher", "C", "11:30 AM");
const nineOnly = check({ people: [NINE_GREETER] }), both = check({ people: [NINE_GREETER, ELEVEN_USHER] }), elevenOnly = check({ people: [ELEVEN_USHER] });
const nine = (b: SundayBrief) => at(b, NINE.starts_at), eleven = (b: SundayBrief) => at(b, ELEVEN.starts_at);
const NINE_CARD = ["lead-missing Greeter 14:30"], ELEVEN_CARD = ["lead-missing Usher 16:30"];

describe("what was said of a team's lead stays with that service time (Codex review 15, #4, #5)", () => {
  it("another time added, taken away, and both twice over (Codex review 15, #5)", () => {
    all(covered(nineOnly, nine, [both, nineOnly, both, nineOnly]), [NINE_CARD, NINE_CARD, NINE_CARD, NINE_CARD]);
    all(covered(both, nine, [nineOnly, both, nineOnly, both]), [NINE_CARD, NINE_CARD, NINE_CARD, NINE_CARD]);
    all(covered(elevenOnly, eleven, [both, elevenOnly, both]), [ELEVEN_CARD, ELEVEN_CARD, ELEVEN_CARD]);
    // Never the other time's, though it is the only one left.
    all(covered(both, eleven, [nineOnly]), [[]]);
    all(covered(nineOnly, nine, [elevenOnly]), [[]]);
  });
  it("a role added at that time, and the same roles in another order", () => {
    const more = check({ people: [on("605", "Parking", "C", "9:30 AM"), ELEVEN_USHER, NINE_GREETER] }), turned = check({ people: [ELEVEN_USHER, NINE_GREETER] });
    all(covered(both, nine, [turned, both]), [NINE_CARD, NINE_CARD]);
    all(covered(both, nine, [more, both]), [["lead-missing Parking 14:30"], NINE_CARD]);
    all(covered(both, eleven, [more, turned]), [ELEVEN_CARD, ELEVEN_CARD]);
  });
  it("a lead who hasn't answered is that time's own fact, whoever is asked at the other", () => {
    const asked = (...more: On[]) => check({ people: [NINE_GREETER, on("603", LEAD, "U", "9:30 AM"), ...more] });
    all(covered(asked(), nine, [asked(ELEVEN_USHER, on("604", LEAD, "U", "11:30 AM")), asked()]), [NINE_CARD, NINE_CARD]);
  });
  it("kept by 0.18.1, which had one key for the team: its own time's where it says which, the only card's where it doesn't, and neither of two (Codex review 15, #4)", () => {
    const kept = covered(nineOnly, nine, [nineOnly, both, nineOnly, both], true);
    all({ correction: kept["correction"]!, decision: kept["decision"]! }, [NINE_CARD, NINE_CARD, NINE_CARD, NINE_CARD]);
    expect(kept["mark"]).toEqual([["held"], [], ["held"], []]); // (A mark said neither the time nor the role.)
    // One role at both times: a correction said no time, so it fits both and hides neither. A decision said 11:30.
    const late = check({ people: [on("601", "Greeter", "C", "11:30 AM")] }), two = check({ people: [on("602", "Greeter", "C", "9:30 AM"), on("601", "Greeter", "C", "11:30 AM")] });
    expect(covered(late, eleven, [late, two], true)).toEqual({ correction: [["lead-missing Greeter 16:30"], []], decision: [["lead-missing Greeter 16:30"], ["lead-missing Greeter 16:30"]], mark: [["held"], []] });
  });
  it("Stop flagging is said of the team, so it holds at every time", () => {
    const f = nine(nineOnly()), t = briefTarget(f, "92902197"), stop: FeedbackEntry = { id: "s", type: "stop", kind: f.kind, at: NOW, scope: stopScopes(t)[0]!, labels: t.labels ?? {} };
    expect([nineOnly, both, elevenOnly, both].map(m => (m([stop]).hidden ?? []).map(h => cardOf(h.finding)))).toEqual([NINE_CARD, [...NINE_CARD, ...ELEVEN_CARD], ELEVEN_CARD, [...NINE_CARD, ...ELEVEN_CARD]]);
  });
});

describe("two services on one page", () => {
  it("keeps each service's own choices on its own cards, kept by any version (Codex review 15, #4)", () => {
    const first = both(), other = both(), f = nine(other), d = decide(f, "lead-expected", "Known", NOW, null, other.plan.date);
    for (const key of [f.key, plainKey(f.key)]) {
      const merged = mergeParts({ brief: first, decisions: [] }, [{ plan_id: "77", brief: other, decisions: [{ ...d, key }] }]);
      expect(applyDecisions(merged.brief, merged.decisions).items.filter(i => i.state === "resolved").map(i => i.finding.key)).toEqual([partKey("77", f.key)]);
    }
  });
});

describe("what was said of an open role stays with that opening (Codex review 15, #5, #6)", () => {
  it("Planning Center: another time, another role, and another order", () => {
    const need = { role: "Greeter", at: "9:30 AM" as const }, open = (...more: { role: string; at: Time }[]) => check({ people: [], open: [need, ...more] });
    const parking = check({ people: [], open: [{ role: "Parking", at: "9:30 AM" }, need] }), card = ["needs-people Greeter 14:30"], of = (b: SundayBrief) => at(b, NINE.starts_at, "needs-people");
    for (const old of [false, true]) all(covered(open(), of, [open({ role: "Usher", at: "11:30 AM" }), open(), parking, open()], old), [card, card, card, card]);
  });
  it("B1 Church: a role of the same name added at the same time or another, filled or open, and the two in another order (Codex review 15, #6)", () => {
    const b1 = (c: SystemCapture): Make => feedback => b1Brief(c, feedback), pair = greeterTwice(B1_NINE, [2, 1]);
    const alone = b1({ ...pair, positions: pair.positions.slice(0, 1) }), two = b1(pair), turned = b1({ ...pair, positions: [...pair.positions].reverse() });
    const first = (b: SundayBrief) => b.findings.find(f => f.id === "need:POS-greeter")!, card = ["needs-people Greeter 15:00"].map(() => cardOf(first(alone())));
    all(covered(alone, first, [two, alone, turned, alone, two]), [card, card, card, card, card]);
    all(covered(alone, first, [b1(greeterTwice(B1_ELEVEN))]), [card]);
    // Kept by 0.18.1: a second role of the name that is filled had no card, so the only card open is the one it was made of.
    const filled = b1(greeterTwice(B1_NINE, [2, 0]));
    all(covered(filled, first, [filled, alone, filled], true), [card, card, card]);
    expect(filled().positions.filter(p => p.name === "Greeter").map(p => p.remaining)).toEqual([2, 0]);
    // Two open alike at one time: which it was made of isn't known, so neither.
    const like = b1(greeterTwice(B1_NINE));
    all(covered(like, first, [like], true), [[]]);
    // Nor once the other is set aside: both were cards the leader could have made it of.
    const twin = like().findings.filter(f => f.kind === "needs-people")[1]!, t = briefTarget(twin, like().plan.id);
    const aside: FeedbackEntry = { id: "e2", type: "correction", kind: twin.kind, key: t.key, occurrence: t.occurrence, facts: t.facts, scope: t.scope, labels: t.labels ?? {}, note: "", at: NOW };
    const rest = covered(like, first, [(feedback = []) => like([aside, ...feedback])], true);
    expect([rest["correction"], rest["decision"]]).toEqual([[[cardOf(twin)]], [[]]]);
    // At another time it says which, except a correction, which said none.
    expect(covered(like, first, [b1(greeterTwice(B1_ELEVEN))], true)).toMatchObject({ correction: [[]], decision: [card] });
  });
  it("the one count follows: a decision kept by 0.18.1 on the only open card leaves nothing to decide (Codex review 15, #6)", () => {
    const b = b1Brief(greeterTwice(B1_NINE, [2, 0])), f = b.findings.find(x => x.kind === "needs-people")!;
    const d = decide(f, "covered-outside", "The youth group has it", NOW, null, b.plan.date), old = { ...d, key: plainKey(f.key) };
    const a = app([made({ people: [NINE_GREETER] })], LEAD_RULES);
    expect(page({ ...a, people: {} } as never, b, [old])).toContain("Nothing needs a decision. You resolved 1 yourself.");
  });
});

describe("a card resolved, said wrong, skipped or marked again leaves no older record behind it (Codex review 16, #9)", () => {
  const alone = () => b1Brief({ ...greeterTwice(B1_NINE), positions: greeterTwice(B1_NINE).positions.slice(0, 1) }), two = () => b1Brief(greeterTwice(B1_NINE));
  const first = (b: SundayBrief) => b.findings.find(f => f.id === "need:POS-greeter")!;
  const before = (f: Finding, d: SundayDecision): SundayDecision => ({ ...d, key: plainKey(f.key) });
  const states = (b: SundayBrief, list: readonly SundayDecision[]) => applyDecisions(b, list).items.filter(i => i.finding.kind === "needs-people").map(i => i.state);
  it("Undo brings the card back, whatever version kept what was said before", () => {
    const f = first(alone()), old = before(f, decide(f, "covered-outside", "The youth group has it", NOW, null, "2026-11-22"));
    // Two alike: which it was made of isn't known, so both are back; the first is resolved again.
    expect(states(two(), [old])).toEqual(["open", "open"]);
    const again = withDecision([old], decide(first(two()), "not-needed", "Enough people", NOW, null, "2026-11-22"));
    expect(again).toHaveLength(1);
    expect(states(two(), again)).toEqual(["resolved", "open"]);
    const item = applyDecisions(alone(), again).items.find(i => i.finding.kind === "needs-people")!;
    expect([item.state, item.decision!.reason]).toEqual(["resolved", "Enough people"]);
    expect(states(alone(), withoutDecision(again, item.decision!.key, item.finding))).toEqual(["open"]);
    // Both kept already (an earlier try of this version): Undo takes both.
    expect(withoutDecision([old, ...again], again[0]!.key, item.finding)).toEqual([]);
    // Another opening's, or the same role's at another time, stays.
    const other = decide(two().findings.filter(x => x.kind === "needs-people")[1]!, "not-needed", "The other one", NOW), late: SundayDecision = { ...old, subject: { ...old.subject, interval: { ...B1_ELEVEN } } };
    expect(withDecision([other, late], again[0]!)).toEqual([other, late, again[0]]);
    expect(withoutDecision([other, late, ...again], again[0]!.key, item.finding)).toEqual([other, late]);
  });
  it("resolving a role again after it moved to another time keeps the reason given before (Codex review 18, #1)", () => {
    // (Planning Center's role is one key at whatever time.)
    const at = (interval: ServingInterval, remaining: number): Finding => { const f = first(alone()); return { ...f, remaining, position: { ...f.position!, interval } }; };
    const nine = decide(at(B1_NINE, 1), "covered-outside", "The youth group has it", "2026-11-20T15:00:00Z"), moved = at(B1_ELEVEN, 2);
    const again = withDecision([nine], decide(moved, "not-needed", "Enough people", NOW));
    expect(again.map(d => [d.reason, d.earlier])).toEqual([["Enough people", [{ choice: "covered-outside", reason: "The youth group has it", decided_at: "2026-11-20T15:00:00Z" }]]]);
    // Moved back and resolved a third time: both, once each, oldest first.
    const third = withDecision(again, decide(at(B1_NINE, 3), "covered-outside", "The choir has it", "2026-11-21T15:00:00Z"));
    expect(third.map(d => [d.reason, ...d.earlier.map(e => e.reason)])).toEqual([["The choir has it", "The youth group has it", "Enough people"]]);
    // Said again of the card as it still is, its reasons come once, by the decision they were given with.
    expect(withDecision(third, decide(at(B1_NINE, 4), "not-needed", "Two are enough", "2026-11-21T16:00:00Z", third[0]))[0]!.earlier.map(e => e.reason)).toEqual(["The youth group has it", "Enough people", "The choir has it"]);
    // Undo on a card an earlier version's record covers takes that one off, never the reason kept from another time.
    const plain = { ...decide(moved, "covered-outside", "From before", NOW), key: plainKey(moved.key) };
    expect(withoutDecision([nine, plain], plain.key, moved)).toEqual([nine]);
  });
  it("a team's lead kept by 0.18.1 at the same time goes with it, one at another time stays", () => {
    const f = nine(both()), d = decide(f, "lead-expected", "Known", NOW, null, "2026-11-22"), late = eleven(both());
    const old = before(f, d), theirs = before(late, decide(late, "lead-expected", "Later", NOW, null, "2026-11-22"));
    expect(withDecision([old, theirs], d)).toEqual([theirs, d]);
    expect(withoutDecision([old, theirs, d], d.key, f)).toEqual([theirs]);
  });
  it("“This isn't right”, “Skip it” and an asked mark: the older one goes too", () => {
    const f = first(alone()), t = briefTarget(f, "p"), said = (key: string, facts: string, id: string): CorrectionEntry => ({ type: "correction", id, kind: f.kind, key, occurrence: "p", facts, scope: t.scope, labels: t.labels ?? {}, note: "", at: NOW });
    const old = said(plainKey(f.key), t.before![1]!, "old"), otherFacts = said(plainKey(f.key), "[9]", "not of it"), next = said(t.key, t.facts, "new");
    expect(withEntry([old, otherFacts], next, t).map(e => e.id)).toEqual(["not of it", "new"]);
    // A note that hides nothing takes nothing's place.
    expect(withEntry([old], { ...next, what: "person" }, t).map(e => e.id)).toEqual(["old", "new"]);
    // As 0.18.1 kept a skip: by the team's one key, printed as it said the card then.
    const plan: SundayBrief = { ...buildSundayBrief(planFor({ "9:30 AM": "nobody" }, false), LEAD_RULES, NOW), mode: "live" }, lead = nine(plan), skip = skipOf("c", plan, lead, NOW)!;
    const kept18 = SAVED.nobody.cards.find(c => c.key === plainKey(lead.key))!, was = { ...skip, key: kept18.key, print: kept18.print };
    const store = skipMemory(memoryOnly(), () => "2026-11-20");
    store.add(was);
    expect(store.add(skip, lead)).toEqual([skip]);
    const kept = new Map<string, string>(), marks = askedMemory({ get: k => kept.get(k) ?? null, set: (k, v) => { kept.set(k, v); } }, () => "2026-11-20");
    const mark = askedMark(plan, lead, "609", NOW, "c")!, then = { ...mark, key: plainKey(lead.key) };
    marks.add(then);
    expect(marks.add(mark)).toEqual([mark]);
    marks.add({ ...then, person_id: "610" });
    expect(marks.undo(mark, lead.key)).toEqual([{ ...then, person_id: "610" }]);
    marks.add(then); // (Its line's Undo, by the card it is shown on.)
    expect(marks.undo(then, lead.key)).toEqual([{ ...then, person_id: "610" }]);
  });
});

describe("what 0.18.1 kept takes its card's own key at the first whole check (Codex review 16, #8 to #10)", () => {
  const pair = greeterTwice(B1_NINE), alone = () => b1Brief({ ...pair, positions: pair.positions.slice(0, 1) }), two = () => b1Brief(pair), second = (feedback?: FeedbackEntry[]) => b1Brief({ ...pair, positions: pair.positions.slice(1) }, feedback);
  const f = alone().findings.find(x => x.id === "need:POS-greeter")!, t = briefTarget(f, alone().plan.id);
  const d: SundayDecision = { ...decide(f, "covered-outside", "The youth group has it", NOW, null, "2026-11-22"), key: plainKey(f.key) };
  const e: CorrectionEntry = { type: "correction", id: "old", kind: f.kind, key: plainKey(f.key), occurrence: t.occurrence, facts: t.before![1]!, scope: t.scope, labels: t.labels ?? {}, note: "", at: NOW };
  const open = (b: SundayBrief, list: SundayDecision[]) => applyDecisions(b, list).items.filter(i => i.finding.kind === "needs-people").map(i => i.state);
  it("so a role like it that comes in its place later is asked about", () => {
    const decided = settleDecisions(alone(), [d]), said = settleCorrections(alone(), [e]);
    expect([decided[0]!.key, (said[0] as CorrectionEntry).key]).toEqual([f.key, f.key]);
    expect(open(alone(), decided)).toEqual(["resolved"]);
    expect(open(second(), decided)).toEqual(["open"]);
    expect([second(said).hidden ?? [], second(said).findings.filter(x => x.kind === "needs-people").length]).toEqual([[], 1]);
    // Settled again, nothing changes: the same lists.
    expect([settleDecisions(second(), decided) === decided, settleCorrections(second(), said) === said]).toEqual([true, true]);
  });
  it("of two alike it is of neither, then or once one has gone", () => {
    expect(open(two(), settleDecisions(two(), [d]))).toEqual(["open", "open"]);
    expect(open(second(), settleDecisions(two(), [d]))).toEqual(["open"]);
    expect(second(settleCorrections(two(), [e])).hidden ?? []).toEqual([]);
  });
  it("on Planning Center a role said wrong is of its own time, not of one of the name that comes at another", () => {
    const at = (time: Time, over: Partial<SundayBrief> = {}) => (feedback: FeedbackEntry[] = []): SundayBrief => ({ ...check({ people: [], open: [{ role: "Greeter", at: time }] })(feedback), ...over });
    const early = at("9:30 AM"), late = at("11:30 AM"), g = early().findings.find(x => x.kind === "needs-people")!, u = briefTarget(g, early().plan.id);
    const old: CorrectionEntry = { ...e, kind: g.kind, key: g.key, occurrence: u.occurrence, facts: u.before![1]!, scope: u.scope, labels: u.labels ?? {} };
    const hidden = (make: Make, said: FeedbackEntry[]) => (make(said).hidden ?? []).map(h => cardOf(h.finding)), settled = settleCorrections(early(), [old]);
    expect([hidden(early, settled), hidden(late, settled)]).toEqual([["needs-people Greeter 14:30"], []]);
    // Gone at that check: of no other that comes. Not read whole: kept as it was.
    expect(hidden(late, settleCorrections(check({ people: [NINE_GREETER] })(), [old]))).toEqual([]);
    const b = early(), failed = { ...b, sources: { ...b.sources, failed: [{ collection: "plan_times", state: "timeout", affects: "" }] } } as unknown as SundayBrief;
    expect(settleCorrections(failed, [old])[0]).toBe(old);
  });
  it("not by a check that couldn't read the roles, nor a saved recording; and its history still says what happened", () => {
    const b = alone(), failed = { ...b, sources: { ...b.sources, failed: [{ collection: "b1.positions", state: "timeout", affects: "" }] } } as unknown as SundayBrief;
    for (const x of [failed, { ...b, mode: "fictional" } as SundayBrief]) expect([settleDecisions(x, [d])[0]!.key, (settleCorrections(x, [e])[0] as CorrectionEntry).key]).toEqual([plainKey(f.key), plainKey(f.key)]);
    const filled = b1Brief({ ...pair, positions: greeterTwice(B1_NINE, [0, 0]).positions.slice(0, 1) });
    expect(applyDecisions(filled, settleDecisions(filled, [d])).history.map(h => h.status)).toEqual(["source-confirmed"]);
    const covered = check({ people: [NINE_GREETER, on("603", LEAD, "C", "9:30 AM"), ELEVEN_USHER] })(), lead = decide(nine(both()), "lead-expected", "Known", NOW, null, "2026-11-22");
    expect(applyDecisions(covered, settleDecisions(covered, [{ ...lead, key: plainKey(lead.key) }])).history.map(h => h.status)).toEqual(["source-confirmed"]);
  });
});

describe("a decision about one service time is never confirmed by another's lead (Codex review 16, a published fault)", () => {
  it("says it couldn't be rechecked when the time has gone, though the team's lead at the other time said yes", () => {
    const f = nine(nineOnly()), d = decide(f, "lead-expected", "Known", NOW, null, "2026-11-22"), lead = (s: string) => check({ people: [ELEVEN_USHER, on("604", LEAD, s, "11:30 AM")] })();
    for (const key of [d.key, plainKey(d.key)]) for (const s of ["C", "U", "D"]) expect(applyDecisions(lead(s), [{ ...d, key }]).history.map(h => h.status), `${key} ${s}`).toEqual(["couldnt-recheck"]);
    // Its own time's lead does, and one kept with no time is the team's.
    const covered = check({ people: [NINE_GREETER, on("603", LEAD, "C", "9:30 AM"), ELEVEN_USHER] })();
    expect(applyDecisions(covered, [d]).history.map(h => h.status)).toEqual(["source-confirmed"]);
    expect(applyDecisions(lead("C"), [{ ...d, subject: { ...d.subject, interval: null } }]).history.map(h => h.status)).toEqual(["source-confirmed"]);
  });
  it("nor an open role's, by the same role filled at another time", () => {
    const f = b1Brief(greeterTwice(B1_NINE)).findings.find(x => x.id === "need:POS-greeter")!, d = decide(f, "covered-outside", "The youth group has it", NOW, null, "2026-11-22");
    const only = (second: typeof B1_NINE, id: string) => { const c = greeterTwice(second, [0, 0]); return b1Brief({ ...c, positions: [{ ...c.positions[1]!, id }] }); };
    for (const key of [d.key, plainKey(d.key)]) for (const id of ["POS-greeter", "POS-greeter-2"]) {
      expect(applyDecisions(only(B1_ELEVEN, id), [{ ...d, key }]).history.map(h => h.status), `${key} ${id}`).toEqual(["couldnt-recheck"]);
      expect(applyDecisions(only(B1_NINE, id), [{ ...d, key }]).history.map(h => h.status), `${key} ${id}`).toEqual(["source-confirmed"]);
    }
  });
});

describe("what 0.18.1 kept waits for its own role when that one was filled at the update (Codex review 17, #4)", () => {
  const hosts = greeterTwice(B1_NINE, [1, 1]), ushers = (needed: readonly [number, number], extra: SystemCapture["positions"] = []): SystemCapture => {
    const c = greeterTwice(B1_NINE, needed);
    return { ...c, positions: [...c.positions, ...extra], labels: { ...c.labels, "position:POS-greeter-2": "Usher" } };
  };
  const open = ushers([1, 1]), filled = ushers([0, 1]), greeter = (b: SundayBrief) => b.findings.find(f => f.id === "need:POS-greeter")!;
  /** As 0.18.1 kept it: no role's id in the key, no time among a correction's facts. */
  const kept = (f: Finding, plan: string) => {
    const t = briefTarget(f, plan);
    return { decision: { ...decide(f, f.kind === "lead-missing" ? "lead-expected" : "covered-outside", "The youth group has it", NOW, null, "2026-11-22"), key: plainKey(f.key) } as SundayDecision,
      correction: { type: "correction", id: "old", kind: f.kind, key: plainKey(f.key), occurrence: t.occurrence, facts: t.before![1]!, scope: t.scope, labels: t.labels ?? {}, note: "", at: NOW } as CorrectionEntry };
  };
  const states = (b: SundayBrief, list: SundayDecision[]) => applyDecisions(b, list).items.filter(i => i.finding.kind === "needs-people").map(i => [i.finding.position!.name, i.state]);
  const hiddenIn = (c: SystemCapture, list: FeedbackEntry[]) => (b1Brief(c, list).hidden ?? []).map(h => h.finding.position!.name);
  it("B1 Church: beside another role that stays open, it comes back with its role, and is never the other's", () => {
    const k = kept(greeter(b1Brief(open)), b1Brief(open).plan.id);
    let decided = [k.decision], said: FeedbackEntry[] = [k.correction];
    for (const c of [filled, filled, open]) { decided = settleDecisions(b1Brief(c), decided); said = settleCorrections(b1Brief(c), said); }
    expect(states(b1Brief(filled), decided)).toEqual([["Usher", "open"]]);
    expect(states(b1Brief(open), decided)).toEqual([["Greeter", "resolved"], ["Usher", "open"]]);
    expect(applyDecisions(b1Brief(open), decided).history).toEqual([]);
    expect([hiddenIn(filled, said), hiddenIn(open, said)]).toEqual([[], ["Greeter"]]);
    // Not filled but changed at the update: said again of it once it reads as it did.
    const more = ushers([2, 1]), later = settleCorrections(b1Brief(more), [k.correction]);
    expect([hiddenIn(more, later), hiddenIn(open, settleCorrections(b1Brief(open), later))]).toEqual([[], ["Greeter"]]);
  });
  it("a decision kept before its time was known, and a correction beside a role like it", () => {
    const k = kept(greeter(b1Brief(open)), b1Brief(open).plan.id), untimed = { ...k.decision, subject: { ...k.decision.subject, interval: null } };
    expect(states(b1Brief(open), settleDecisions(b1Brief(filled), [untimed]))).toEqual([["Greeter", "resolved"], ["Usher", "open"]]);
    // Two alike, the first filled: which was meant isn't known, so what doesn't read as the one left open is of neither.
    const two = greeterTwice(B1_NINE, [0, 2]);
    expect(states(b1Brief(two), settleDecisions(b1Brief(two), [k.decision]))).toEqual([["Greeter", "open"]]);
    expect(states(b1Brief(hosts), settleDecisions(b1Brief(two), [k.decision]))).toEqual([["Greeter", "open"], ["Greeter", "open"]]);
    expect(hiddenIn(hosts, settleCorrections(b1Brief(two), [k.correction]))).toEqual([]);
    // Both open, its own changed and the other reading as it did then: still of neither.
    const both = greeterTwice(B1_NINE, [2, 1]);
    expect(states(b1Brief(both), settleDecisions(b1Brief(both), [k.decision]))).toEqual([["Greeter", "open"], ["Greeter", "open"]]);
    // The same beside another service, whose page joins them, before this check kept it under its own key.
    const joined = mergeParts({ brief: b1Brief(open), decisions: [] }, [{ plan_id: "77", brief: b1Brief(two), decisions: [k.decision] }]);
    expect(applyDecisions(joined.brief, joined.decisions).items.filter(i => i.finding.key.startsWith('["service"') && i.finding.kind === "needs-people").map(i => i.state)).toEqual(["open"]);
  });
  it("a team's lead who came and went, beside another time that has none", () => {
    const covered = check({ people: [NINE_GREETER, on("603", LEAD, "C", "9:30 AM"), ELEVEN_USHER] }), k = kept(nine(both()), both().plan.id);
    const decided = settleDecisions(covered(), [k.decision]), said = settleCorrections(covered(), [k.correction]);
    const resolved = (b: SundayBrief) => applyDecisions(b, decided).items.filter(i => i.state === "resolved").map(i => cardOf(i.finding));
    expect([resolved(covered()), resolved(both())]).toEqual([[], NINE_CARD]);
    expect([covered, both].map(m => (m(said).hidden ?? []).map(h => cardOf(h.finding)))).toEqual([[], NINE_CARD]);
  });
  it("Planning Center: at its own time, and not at another", () => {
    const need = (time: Time) => check({ people: [], open: [{ role: "Greeter", at: time }, { role: "Usher", at: "9:30 AM" }] }), f = need("9:30 AM")().findings.find(x => x.position?.name === "Greeter")!;
    const full = check({ people: [NINE_GREETER], open: [{ role: "Usher", at: "9:30 AM" }] })(), k = kept(f, full.plan.id), said = settleCorrections(full, [k.correction]);
    const names = (make: Make) => (make(said).hidden ?? []).map(h => cardOf(h.finding));
    expect([names(need("9:30 AM")), names(need("11:30 AM"))]).toEqual([["needs-people Greeter 14:30"], []]);
    expect(settleCorrections(full, said)).toBe(said);
    expect(applyDecisions(need("9:30 AM")(), settleDecisions(full, [k.decision])).items.filter(i => i.finding.kind === "needs-people").map(i => i.state)).toEqual(["resolved", "open"]);
  });
});

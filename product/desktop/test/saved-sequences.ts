// What a leader said of cards, followed through any run of changes to the plan, an update from 0.18.1 among them (Codex
// review 16): a seed makes a schedule and up to six steps, each followed by a check, and after every one the app must agree
// with what a person would say. A card is known here by its role and time, which no version's key has a part in. Fixed
// fictional data only. A test that imports this mocks the native bridge first.
import { createHash } from "node:crypto";
import { b1Capture, breezeCapture } from "../../../core/test/church-systems/fixtures.js";
import { buildSystemBrief } from "../../../core/src/church-systems/brief.js";
import { recordSystemCheck, steadyBrief } from "../../../core/src/church-systems/changes.js";
import type { SystemCapture } from "../../../core/src/church-systems/types.js";
import { briefTarget, canDemote, canPromote, correctionEntry, settleCorrections, stopEntry, stopScopes, urgencyEntry, withEntry, withoutEntry, type CorrectionEntry, type FeedbackEntry } from "../../../core/src/finding-feedback.js";
import { ownWords } from "../../../core/src/kids-rules.js";
import { asBefore, buildSundayBrief, everyCard, plainKey, type Finding, type SundayBrief } from "../../../core/src/sunday-brief.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import type { QuietHours } from "../../../core/src/schedule.js";
import { recordSundayCheck } from "../../../core/src/sunday-changes.js";
import { applyDecisions, decide, factsOf, openCount, settleDecisions, withDecision, withoutDecision, type SundayDecision } from "../../../core/src/sunday-decisions.js";
import { compareCheck, noticeStep, stillNotifying, type HistoryEntry, type KeptChecks } from "../src/check-compare.js";
import type { CheckDigest } from "../src/check-digest.js";
import { memoryOnly, printOf, skipMemory, skipOf, skippedKeys, type Skip } from "../src/phone-skips.js";
import type { KeyValueStore } from "../src/proactive.js";
import { mergeParts, partKey } from "../src/services-merge.js";
import { compareShown, decisionLines, type SundayShown } from "../src/today-groups.js";
import { ELEVEN, LEAD, LEAD_RULES, made, NINE, SECOND_TEAM, TIMES, type On } from "./lead-states.js";

type System = "pc" | "b1" | "breeze";
type Said = "accepted" | "unconfirmed" | "declined";
type Leads = "nobody" | "accepted" | "unconfirmed";
/** One role at one time: how many more it needs, and who was asked. */
interface Opening { uid: string; role: string; at: 0 | 1; open: number; asked: { id: string; said: Said }[] }
interface Plan { system: System; times: (0 | 1)[]; roles: Opening[]; leads: [Leads, Leads] }
type Capture = SundayCapture | SystemCapture;
const STARTS = [NINE, ELEVEN] as const, DAY = "2026-11-22", ROLES = ["Greeter", "Usher", "Parking"], PEOPLE = ["601", "602", "605", "701", "702", "703", "704", "705"];
const CHECKED = "2026-11-20T15:05:00Z", PART = "77", isPc = (c: Capture): c is SundayCapture => !("system" in c);

// ---- What each version makes of a check, and keeps -------------------------------------------------------

/** One version of the app: what it shows of a check, and what it keeps of what was said. */
export interface Version {
  brief(c: Capture, feedback: FeedbackEntry[]): SundayBrief;
  decide: typeof decide; withDecision: typeof withDecision; withoutDecision: typeof withoutDecision; applyDecisions: typeof applyDecisions;
  correct(entries: FeedbackEntry[], f: Finding, b: SundayBrief, at: string): FeedbackEntry[];
  skipOf: typeof skipOf; skipMemory: typeof skipMemory; skippedKeys: typeof skippedKeys;
  decisionLines: typeof decisionLines; compareShown: typeof compareShown;
}
const RULES = (feedback: FeedbackEntry[]) => ({ ...LEAD_RULES, feedback }) as SundayRules;
export const NOW_VERSION: Version = {
  brief: (c, feedback) => {
    if (isPc(c)) return { ...buildSundayBrief(c, RULES(feedback), CHECKED), mode: "live" };
    const b = buildSystemBrief(c, { confirmedZone: c.church.time_zone, feedback }, CHECKED);
    if (!b.ok) throw new Error(b.reason);
    return b.brief;
  },
  decide, withDecision, withoutDecision, applyDecisions,
  correct: (entries, f, b, at) => { const t = briefTarget(f, b.plan.id); return withEntry(entries, correctionEntry(t, "", at), t); },
  skipOf, skipMemory, skippedKeys, decisionLines, compareShown,
};
/**
 * 0.18.1 as far as what it kept goes: no role's id or service time in a key, one card for a team's lead, no time among a
 * correction's facts. (The whole of it was run in its place while this was built.)
 */
const older = (b: SundayBrief): SundayBrief => {
  const seen = new Set<string>(), { leads: _leads, ...rest } = b;
  void _leads;
  return { ...rest, findings: b.findings.map(asBefore).filter(f => f.kind !== "lead-missing" || !seen.has(f.key) && !!seen.add(f.key)),
    positions: b.positions.map(({ key: _k, interval: _i, ...p }) => { void _k; void _i; return p; }) };
};
export const AS_0181: Version = {
  ...NOW_VERSION,
  brief: (c, feedback) => {
    // (One hidden card hid every one of its key.)
    const b = older(NOW_VERSION.brief(c, [])), gone = new Set(feedback.map(e => (e as CorrectionEntry).key));
    return { ...b, findings: b.findings.filter(f => !gone.has(f.key)) };
  },
  decide: (...a) => { const d = decide(...a), facts = { ...d.facts }; delete facts.timed; return { ...d, facts }; },
  // (One decision was of every card of its key and time.)
  applyDecisions: (b, list) => ({ ...applyDecisions(b, list), items: b.findings.flatMap(f => applyDecisions({ ...b, findings: [f], hidden: [], positions: [], leads: [] }, list).items) }),
  skipOf: (church, b, f, at) => { const s = skipOf(church, b, f, at); return s && { ...s, print: printOf(ownWords(f), b.plan.id) }; },
  withDecision: (list, d) => [...list.filter(x => x.key !== d.key), d],
  withoutDecision: (list, key) => list.filter(x => x.key !== key),
  correct: (entries, f, b, at) => { const e = correctionEntry(briefTarget(f, b.plan.id), "", at); return [...entries.filter(x => (x as CorrectionEntry).key !== e.key), { ...e, facts: e.facts.replace(/,\["at",[^\]]*\]\]$/u, "]") }]; },
};

// ---- A plan as each system gives it -----------------------------------------------------------------------

const working = (o: Opening) => o.asked.filter(a => a.said !== "declined").length;
/** `failed`: a read that didn't end whole, though what it gave is all there. */
function captureOf(p: Plan, failed = ""): Capture {
  const c = whole(p), reads = c.reads.map(r => ("read" in r ? r.read : r.collection) === failed ? { ...r, outcome: "timeout" } : r);
  return { ...c, reads } as Capture;
}
function whole(p: Plan): Capture {
  if (p.system === "pc") {
    const said = { accepted: "C", unconfirmed: "U", declined: "D" } as const, clock = (t: 0 | 1) => TIMES[t]!;
    const people: On[] = [...p.roles.flatMap(o => o.asked.map(a => ({ id: a.id, role: o.role, status: said[a.said], at: [clock(o.at)] }))),
      ...p.times.flatMap(t => p.leads[t] === "nobody" ? [] : [{ id: t ? "604" : "603", role: LEAD, status: said[p.leads[t]], at: [clock(t)] }])];
    const open = p.roles.filter(o => o.open), c = made({ times: p.times.map(clock), people, open: open.map(o => ({ role: o.role, at: clock(o.at) })) });
    // (Each row keeps one id of its own from check to check, as Planning Center gives it.)
    return { ...c, reads: c.reads.map(r => r.collection !== "team_members" && r.collection !== "needed_positions" ? r
      : { ...r, body: { ...r.body!, data: (r.body!.data as { id: string }[]).map((row, i) => r.collection === "team_members" ? { ...row, id: `9${people[i]!.id}` }
        : { ...row, attributes: { ...(row as { attributes?: object }).attributes, quantity: open[i]!.open } }) } as never }) };
  }
  const base = p.system === "b1" ? b1Capture() : breezeCapture(), first = STARTS[p.times[0]!], last = STARTS[p.times.at(-1)!];
  return { ...base, service: { ...base.service!, starts_at: first.starts_at, ends_at: last.ends_at, ...(p.system === "b1" ? { times: p.times.length } : {}) }, busy: null, blockouts: null, team_members: [],
    reads: base.reads.filter(r => !/busy|blockout|day/u.test(r.read)),
    positions: p.roles.map(o => ({ id: o.uid, team_id: p.system === "b1" ? "GRP-hosp" : null, needed: o.open + working(o), ...(p.system === "b1" ? { time: { ...STARTS[o.at] } } : {}) })),
    assignments: p.roles.flatMap(o => o.asked.map(a => ({ id: `${o.uid}9${a.id}`, position_id: o.uid, person_id: a.id, status: a.said, asked: p.system === "b1" ? true : null }))),
    labels: { ...base.labels, ...Object.fromEntries(p.roles.map(o => [`position:${o.uid}`, o.role])) } } as SystemCapture;
}
/** A card, by what it is of: the role's own id, or Planning Center's name, and the time. */
const cardOf = (f: Finding) => [f.kind === "needs-people" ? f.id.startsWith("need:position") ? f.position!.name : f.id : f.kind,
  f.position?.interval ? String(Date.parse(f.position.interval.starts_at) === Date.parse(NINE.starts_at) ? 0 : 1) : "-"].join(" ");

// ---- One run ----------------------------------------------------------------------------------------------

/** mulberry32: the same run for the same seed, on every machine. */
const random = (seed: number) => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
type Kind = "decision" | "correction" | "skip";
/** One thing said: of which card, as the card read then, and whether it still stands. */
interface Choice { kind: Kind; at: string; card: string; read: string; old: boolean; stands: boolean; alike: string[]; heirs: string[]; showed: string[]; plain: string }

/** Runs one seed, with `then` as the version it starts in. Returns what went wrong, with the steps that led there, or null. */
export function run(seed: number, then: Version = AS_0181): string | null {
  const r = random(seed), int = (n: number) => Math.floor(r() * n), pick = <T,>(list: readonly T[]) => list[int(list.length)]!;
  const system = pick(["pc", "b1", "b1", "breeze"] as const), part = r() < 0.3, steps: string[] = [];
  let uid = 1;
  const plan: Plan = { system, times: system !== "breeze" && r() < 0.5 ? [0, 1] : [r() < 0.8 || system === "breeze" ? 0 : 1], roles: [], leads: [pick(["nobody", "accepted", "unconfirmed"]), pick(["nobody", "accepted", "unconfirmed"])] };
  const free = () => PEOPLE.find(id => !plan.roles.some(o => o.asked.some(a => a.id === id)));
  const ask = (o: Opening, said: Said) => { const id = free(); if (id) o.asked.push({ id, said }); return !!id; };
  const add = (role: string, at: 0 | 1, open = int(3), first = r() < 0.5) => {
    const o: Opening = { uid: `${900 + uid++}`, role, at, open, asked: [] };
    if (first || !open) ask(o, "accepted");
    if (o.open || o.asked.length) plan.roles.splice(int(plan.roles.length + 1), 0, o);
  };
  /** Planning Center has one role of a name on a plan; the others' roles have ids, so two can be alike. */
  const nameFor = () => system === "pc" ? ROLES.find(n => !plan.roles.some(o => o.role === n)) : pick(ROLES);
  for (const t of plan.times) { const n = nameFor(); if (n) add(n, t, 1 + int(2)); }

  // A church where one read never works, or whose roles' times didn't come through at the update's own check.
  const never = r() < 0.25 ? { pc: "team_leaders", b1: "b1.group_members", breeze: "breeze.people" }[system] : "", late = r() < 0.4 ? { pc: "", b1: "b1.times", breeze: "breeze.events" }[system] : "";
  let version = r() < 0.75 ? then : NOW_VERSION, clock = 0;
  const upgrade = version === then ? int(4) : -1, count = 3 + int(4);
  const minute = () => new Date(Date.parse(CHECKED) + ++clock * 1000).toISOString();
  let decisions: SundayDecision[] = [], entries: FeedbackEntry[] = [], shown: SundayShown | null = null, shadow: SundayShown | null = null;
  const store: KeyValueStore = memoryOnly(), skips = () => version.skipMemory(store, () => "2026-11-20"), choices: Choice[] = [];
  let back = null as (() => void) | null, unplaced = false, capture = captureOf(plan), brief = version.brief(capture, entries), alike = false;
  const problems: string[] = [], wrong = (text: string) => { problems.push(text); };
  const isOld = () => version !== NOW_VERSION;
  /** The card as this version reads it, whatever version is running: what it says, and for one kept by the older key all it said then. */
  const readNow = () => new Map(everyCard(NOW_VERSION.brief(capture, [])).filter(f => f.kind === "needs-people" || f.kind === "lead-missing").map(f => [cardOf(f), f]));
  const read = (f: Finding, old: boolean) => JSON.stringify([factsOf(f), f.remaining, f.people, f.confirmed, f.pending_leads, ...(old ? [f.position?.name, f.was, f.kind === "lead-missing" ? plan.leads.filter((_, t) => plan.times.includes(t as 0 | 1)) : 0] : [f.kind === "lead-missing" ? 0 : f.position?.name])]);
  const items = () => version.applyDecisions(brief, decisions).items.filter(i => i.finding.kind === "needs-people" || i.finding.kind === "lead-missing");
  const skipped = () => version.skippedKeys(skips().all(), "c", brief);
  const say = (kind: Kind, f: Finding, at: string) => {
    const card = cardOf(f), of = readNow().get(card);
    for (const c of choices) if (c.kind === kind && c.stands && !standing(c)) {
      // (Planning Center's role is its name, at whichever time: said again of the one there now, what was said of one gone goes.)
      if (!isOld() && c.card !== card && !(system === "pc" && !readNow().has(c.card)) && !(c.old && plainKey(keyOf(c.card)) === plainKey(f.key))) wrong(`${kind} of ${card} took away the one of ${c.card}`);
      c.stands = false;
    }
    choices.push({ kind, at, card, read: of ? read(of, isOld()) : "", old: isOld(), stands: true,
      alike: isOld() && of ? [...readNow().values()].filter(x => cardOf(x) !== card && plainKey(x.key) === plainKey(of.key)).map(cardOf) : [], heirs: [], showed: [], plain: plainKey(f.key) });
  };
  const keptKey = (c: Choice) => c.kind === "decision" ? decisions.find(d => d.decided_at === c.at)?.key : c.kind === "correction" ? (entries.find(e => e.at === c.at) as CorrectionEntry | undefined)?.key : undefined;
  /** Another card that what 0.18.1 kept says the same of: which was meant isn't known. */
  const twinOf = (c: Choice, f: Finding) => {
    const others = [...readNow().values()].filter(x => cardOf(x) !== c.card && plainKey(x.key) === plainKey(f.key) && x.kind === f.kind);
    return c.kind === "decision" ? others.some(x => cardOf(x).at(-1) === c.card.at(-1))
      : c.kind === "correction" && others.some(x => briefTarget(x, "p").before!.some(b => briefTarget(f, "p").before!.includes(b)) && x.position!.name === f.position!.name);
  };
  const keyOf = (card: string) => readNow().get(card)?.key ?? "";
  const standing = (c: Choice) => c.kind === "decision" ? decisions.some(d => d.decided_at === c.at) : c.kind === "correction" ? entries.some(e => e.at === c.at) : skips().all().some(s => s.at === c.at);
  const cardFor = (o: Opening) => `${system === "pc" ? o.role : `need:${o.uid}`} ${o.at}`;
  /** At the update, a role or a lead something was said of is filled, beside a role that stays open; the way it was, to come back later. */
  const fillAtUpdate = () => {
    const old = choices.filter(c => c.stands && c.kind !== "skip"), c = old.length ? pick(old) : null, o = plan.roles.find(x => cardFor(x) === c?.card), t = c?.card.startsWith("lead-missing") ? Number(c.card.at(-1)) as 0 | 1 : null;
    if (t !== null && system === "pc" && plan.times.includes(t)) { const was = plan.leads[t]; plan.leads[t] = "accepted"; back = () => { plan.leads[t] = was; }; steps.push(`filled for it: ${c!.card}`); return; }
    if (!o?.open) return;
    const was = structuredClone(o);
    for (; o.open; o.open--) if (!ask(o, "accepted")) { Object.assign(o, was); return; }
    if (!plan.roles.some(x => x !== o && x.open && x.at === o.at)) { const n = ROLES.find(x => !plan.roles.some(y => y.role === x)); if (n) add(n, o.at, 1); }
    back = () => { if (plan.roles.includes(o)) Object.assign(o, structuredClone(was)); };
    steps.push(`filled for it: ${c!.card}`);
  };
  const said = (kind: Kind, at: string | undefined) => choices.find(c => c.kind === kind && c.at === at)?.card;

  const check = (failed = never) => {
    capture = captureOf(plan, failed);
    brief = version.brief(capture, entries);
    skips().settle("c", brief);
    if (!isOld()) { decisions = settleDecisions(brief, decisions); entries = settleCorrections(brief, entries); brief = version.brief(capture, entries); }
    // One of 0.18.1's that is of no one card here is of none from now on; one whose role is only filled now waits for it (Codex review 17, #4).
    if (!isOld()) for (const c of choices) if (c.stands && c.old && keptKey(c)?.endsWith(`,""]`)) {
      const f = readNow().get(c.card), role = plan.roles.find(o => cardFor(o) === c.card);
      if (f ? read(f, true) === c.read && !twinOf(c, f) : role && !plan.roles.some(o => o !== role && o.role === role.role && (c.kind === "correction" || o.at === role.at))) wrong(`${c.card} lost its ${c.kind} (kept by 0.18.1)`);
      c.stands = false;
    }
    // (One that another like it, which 0.18.1 hid or resolved with it, took as the only card left that reads so: which was meant isn't known.)
    if (!isOld()) for (const c of choices) if (c.old && c.showed.some(card => card !== c.card && keyOf(card) === keptKey(c))) c.stands = false;
    const cards = readNow();
    for (const c of choices) if (c.kind === "skip" && (!cards.has(c.card) || read(cards.get(c.card)!, c.old) !== c.read || isOld() && !standing(c))) c.stands = false; // (0.18.1 dropped one of two alike itself.)
    // (While 0.18.1 ran, one role taken off and another put in just like it, at its time, were one role to it, and to what it kept.)
    if (isOld()) for (const c of choices) if (c.stands && !cards.has(c.card)) c.heirs = [...cards.values()].filter(f => plainKey(f.key) === c.plain && cardOf(f).at(-1) === c.card.at(-1)).map(cardOf);
    today(minute());
  };
  /** Today's lines: the badges are those the same cards would have by a name that never changed. */
  const today = (at: string) => {
    const mine = items(), lines = version.decisionLines(mine, { rooms: 0, followUps: 0 }, "America/New_York", undefined, undefined, undefined, Infinity);
    const key = (k: string) => part ? partKey(PART, k.replace(/#\d+$/u, "")) + (/#\d+$/u.exec(k)?.[0] ?? "") : k, keyed = (v: Record<string, number>, of: (k: string) => string) => Object.fromEntries(Object.entries(v).map(([k, n]) => [key(of(k)), n]));
    const names = new Map(mine.map(i => [i.finding.key, cardOf(i.finding)])), plain = mine.filter(i => (isOld() || i.state !== "resolved") && i.finding.tone === "decision").map(i => plainKey(i.finding.key));
    const next = (values: Record<string, number>) => ({ plan_id: "p", checked_at: at, values, checks: { "": at, [PART]: at } });
    alike ||= isOld() && new Set(plain).size !== plain.length;
    const before = shown;
    shown = version.compareShown(shown, next(keyed(lines.values, k => k)));
    const named = (record: Record<string, unknown>) => Object.fromEntries(Object.entries(record).map(([k, v]) => [[...names].find(([own]) => key(own) === k)?.[1] ?? `? ${k}`, v]));
    const want = shadow = NOW_VERSION.compareShown(shadow, next(Object.fromEntries(Object.entries(lines.values).map(([k, n]) => [key(names.get(k.replace(/#\d+$/u, "")) ?? k), n]))));
    if (isOld()) return;
    // (0.18.1 showed two roles of one name as two lines of one key: which was which isn't known.)
    const unknown = alike || new Set(Object.keys(before?.values ?? {}).filter(k => !Object.hasOwn(shown!.values, k)).map(k => k.replace(/#\d+$/u, ""))).size > 0 && new Set(plain).size !== plain.length;
    const got = JSON.stringify(sorted(named(shown.marks))), expected = JSON.stringify(sorted(Object.fromEntries(Object.entries(want.marks).map(([k, v]) => [part ? (JSON.parse(k) as string[])[2]! : k, v]))));
    if (!unknown && got !== expected) wrong(`Today's badges are ${got}, not ${expected}`);
    if (Object.keys(shown.marks).some(k => !Object.hasOwn(lines.values, part ? (JSON.parse(k.replace(/#\d+$/u, "")) as string[])[2]! : k))) wrong(`a badge on no line: ${got}`);
    alike = false;
    shadow = { ...want, values: Object.fromEntries(Object.entries(named(shown.values)).map(([k, v]) => [key(k), v as number])), marks: Object.fromEntries(Object.entries(named(shown.marks)).map(([k, v]) => [key(k), v as { was: number | null; at: string }])) };
  };
  /** Nothing hides a card it wasn't said of, and a card that reads the same keeps what was. */
  const hold = () => {
    if (isOld()) return;
    const mine = items(), out = skipped(), all = everyCard(brief), cards = readNow();
    for (const i of mine) if (i.decision && said("decision", i.decision.decided_at) !== cardOf(i.finding) && !choices.some(c => c.at === i.decision!.decided_at && [...c.heirs, ...c.showed].includes(cardOf(i.finding)))) wrong(`${cardOf(i.finding)} has the decision of ${said("decision", i.decision.decided_at)}`);
    // (0.18.1 hid every role of one name on a team for one of them, and kept nothing that tells which was meant.)
    for (const h of brief.hidden ?? []) if (said("correction", h.entry.at) !== cardOf(h.finding) && !choices.some(c => c.at === h.entry.at && (c.alike.includes(cardOf(h.finding)) || [...c.heirs, ...c.showed].includes(cardOf(h.finding))))) wrong(`${cardOf(h.finding)} is hidden by what was said of ${said("correction", h.entry.at)}`);
    for (const f of all) if (out.has(f.key) && !choices.some(c => c.kind === "skip" && c.card === cardOf(f) && standing(c))) wrong(`${cardOf(f)} is skipped, and no one skipped it`);
    for (const c of choices) {
      const f = cards.get(c.card), here = all.find(x => cardOf(x) === c.card);
      if (!c.stands || !f || !here || read(f, c.old) !== c.read) continue;
      const hidden = (brief.hidden ?? []).some(h => h.finding === here), item = mine.find(i => i.finding === here);
      const holds = c.kind === "decision" ? hidden || item?.state === "resolved" : c.kind === "correction" ? hidden : out.has(here.key);
      if (!holds && !(c.old && twinOf(c, f))) wrong(`${c.card} lost its ${c.kind}${c.old ? " (kept by 0.18.1)" : ""}`);
    }
    const view = applyDecisions(brief, decisions), open = view.items.filter(i => i.state !== "resolved" && i.finding.tone === "decision").length;
    if (openCount(view).decisions !== open) wrong("the count isn't of the cards open");
    if (part) {
      const merged = mergeParts({ brief: FIRST, decisions: [] }, [{ plan_id: PART, brief, decisions }]), done = (v: typeof view, of: (k: string) => string) => JSON.stringify(v.items.filter(i => i.state === "resolved").map(i => of(i.finding.key)).sort());
      if (done(applyDecisions(merged.brief, merged.decisions), k => k) !== done(view, k => partKey(PART, k))) wrong("the page of several services has other cards resolved");
    }
  };
  /** The card is there again, and counted. */
  const undone = (kind: Kind, card: string, old: number) => {
    brief = version.brief(capture, entries);
    for (const c of choices) if (c.kind === kind && c.stands && !standing(c)) c.stands = false;
    if (isOld()) return;
    const f = brief.findings.find(x => cardOf(x) === card);
    if (!f || kind === "decision" && items().find(i => i.finding === f)?.state !== "open" || kind === "skip" && skipped().has(f.key)) wrong(`${card} isn't back after Undo`);
    if (kind === "decision" && f?.tone === "decision" && openCount(applyDecisions(brief, decisions)).decisions !== old + 1) wrong(`${card} isn't counted after Undo`);
  };

  check(); hold();
  for (let n = 0; n < count && !problems.length; n++) {
    if (n === upgrade) { // (Two alike and one of them filled at the update: the other, which 0.18.1 itself showed resolved or hid by it, may keep it.)
      const seen = new Set(brief.findings.map(cardOf));
      for (const c of choices) if (c.kind === "correction" && standing(c)) c.showed.push(...[...readNow().values()].filter(f => plainKey(f.key) === c.plain && !seen.has(cardOf(f))).map(cardOf));
      for (const i of items()) if (i.state === "resolved") choices.find(c => c.kind === "decision" && c.at === i.decision!.decided_at)?.showed.push(cardOf(i.finding));
      if (r() < 0.5) { fillAtUpdate(); minute(); } version = NOW_VERSION; steps.push("the update"); brief = version.brief(capture, entries); today(new Date(Date.parse(CHECKED) + clock * 1000).toISOString()); check(late || never); unplaced = !!late; hold(); if (problems.length) break; }
    const mine = items().filter(i => i.finding.position), roles = plan.roles;
    const step = pick(["time", "role", "like", "fill", "open", "decline", "remove", "order", "lead", "skip", "decide", "decide", "correct", "undo", "undo", "undo", "check"] as const);
    steps.push(step);
    if (step === "skip" || step === "decide" || step === "correct") {
      const free = mine.filter(i => step === "skip" ? !skipped().has(i.finding.key) : step === "decide" ? i.state !== "resolved" : true);
      if (!free.length) continue;
      const i = pick(free), f = i.finding, at = minute();
      steps[steps.length - 1] = `${step} ${cardOf(f)}`;
      if (step === "decide") decisions = version.withDecision(decisions, version.decide(f, f.kind === "lead-missing" ? "lead-expected" : "covered-outside", "Known", at, i.decision, DAY));
      else if (step === "correct") { entries = version.correct(entries, f, brief, at); brief = version.brief(capture, entries); }
      else { const s = version.skipOf("c", brief, f, at); if (!s) throw new Error("no skip"); skips().add(s as Skip, f); }
      say(step === "decide" ? "decision" : step === "correct" ? "correction" : "skip", f, at);
      today(new Date(Date.parse(CHECKED) + clock * 1000).toISOString());
      hold();
      continue;
    }
    if (step === "undo") {
      const done = [...mine.filter(i => i.decision).map(i => ({ kind: "decision" as const, i })), ...mine.filter(i => skipped().has(i.finding.key)).map(i => ({ kind: "skip" as const, i })),
        ...(isOld() ? [] : (brief.hidden ?? []).map(h => ({ kind: "correction" as const, h })))];
      if (!done.length) continue;
      const d = pick(done), f = "h" in d ? d.h.finding : d.i.finding, old = openCount(version.applyDecisions(brief, decisions)).decisions, was = "i" in d && d.i.state === "resolved" ? old : old - 1;
      steps[steps.length - 1] = `undo ${d.kind} of ${cardOf(f)}`;
      if (d.kind === "decision") decisions = version.withoutDecision(decisions, d.i.decision!.key, f);
      else if (d.kind === "skip") skips().undo({ church: "c", plan_id: brief.plan.id, key: f.key }, f);
      else entries = withoutEntry(entries, d.h.entry.id);
      undone(d.kind, cardOf(f), was);
      today(new Date(Date.parse(CHECKED) + clock * 1000).toISOString());
      hold();
      continue;
    }
    // (What the update's own check couldn't place is placed before the plan changes again: later, a new role like it can't be told from it.)
    if (unplaced) { check(); hold(); unplaced = false; }
    if (back && r() < 0.7) { back(); back = null; steps[steps.length - 1] = "as it was before the update"; check(); hold(); continue; }
    const o = roles.length ? pick(roles) : null;
    if (step === "time") {
      if (system === "breeze") continue;
      const other = plan.times.length === 1 ? (1 - plan.times[0]!) as 0 | 1 : null;
      if (other !== null) { plan.times = [0, 1]; const name = nameFor(); if (name) add(name, other, 1); }
      else { const gone = pick([0, 1] as const); if (roles.every(x => x.at === gone)) continue; plan.times = [(1 - gone) as 0 | 1]; plan.roles = roles.filter(x => x.at !== gone); }
    } else if (step === "role") { const name = nameFor(); if (name) add(name, pick(plan.times)); }
    else if (step === "like") { if (!o || system === "pc") continue; add(o.role, r() < 0.6 ? o.at : pick(plan.times), r() < 0.6 ? o.open : int(3), o.asked.length > 0); }
    else if (step === "remove") { if (o && roles.length > 1) plan.roles = roles.filter(x => x !== o); }
    else if (step === "fill") { if (o?.open && ask(o, "accepted")) o.open--; }
    else if (step === "open") { if (o) o.open++; }
    else if (step === "decline") { const a = o?.asked.find(x => x.said === "accepted"); if (!o || !a) continue; if (r() < 0.3) o.asked = o.asked.filter(x => x !== a); else a.said = "declined"; o.open++; }
    else if (step === "order") plan.roles = [...roles].reverse();
    else if (step === "lead") { if (system !== "pc") continue; plan.leads[pick(plan.times)] = pick(["nobody", "accepted", "unconfirmed"]); }
    steps[steps.length - 1] = `${step}${o ? ` (${o.role} ${o.uid})` : ""}`;
    check(); hold();
  }
  return problems.length ? `seed ${seed}, ${system}${part ? ", second service" : ""}: ${steps.join("; ")}\n  ${problems.slice(0, 3).join("\n  ")}\n  ${JSON.stringify(plan)}` : null;
}
const sorted = (o: Record<string, unknown>) => Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1);
const FIRST: SundayBrief = { ...buildSundayBrief(made({ people: [{ id: "601", role: "Greeter", status: "C", at: ["9:30 AM"] }], times: ["9:30 AM"] }), LEAD_RULES, CHECKED), mode: "live" };

// ---- What changed between two checks, as 0.18.1 tells it (Codex review 24, #1 to #3) -----------------------

/** A plan's time by its own id; a row on the plan and every time it serves; a role that needs more, at its one time (null: a B1 Church team serves at several). */
interface Row { id: string; person: string; role: string; said: "C" | "U" | "D"; at: string[] }
interface Need { uid: string; role: string; at: string | null; open: number }
interface Week { system: System; times: { id: string; from: number; long: number; type?: "other" | "rehearsal" }[]; rows: Row[]; needs: Need[] }
const HOST = "7593350", GROUP = "GRP-hosp", BASE = Date.parse("2026-11-22T13:30:00Z");
const startAt = (w: Week, id: string) => { const t = w.times.find(x => x.id === id); return t ? new Date(BASE + t.from * 900_000).toISOString() : null; };
/** The check of a week: Planning Center's rows may serve several times; B1 Church's roles have ids and one time each, Breeze's ids and the service's. */
function readOf(w: Week): Capture {
  const span = (id: string) => ({ starts_at: startAt(w, id)!, ends_at: new Date(Date.parse(startAt(w, id)!) + w.times.find(t => t.id === id)!.long * 900_000).toISOString() });
  if (w.system === "breeze") {
    const base = breezeCapture(), at = span(w.times[0]!.id);
    return { ...base, service: { ...base.service!, starts_at: at.starts_at, ends_at: at.ends_at }, busy: null, blockouts: null, team_members: [],
      reads: base.reads.filter(r => !/busy|blockout|day/u.test(r.read)),
      positions: w.needs.map(n => ({ id: n.uid, team_id: null, needed: n.open + new Set(w.rows.filter(r => r.role === n.uid && r.said !== "D").map(r => r.person)).size })),
      assignments: w.rows.map(r => ({ id: r.id, position_id: r.role, person_id: r.person, status: ({ C: "accepted", U: "unconfirmed", D: "declined" } as const)[r.said], asked: null })),
      labels: { ...base.labels, ...Object.fromEntries(w.needs.map(n => [`position:${n.uid}`, n.role])) } } as unknown as SystemCapture;
  }
  if (w.system === "b1") {
    const base = b1Capture(), sorted = [...w.times].sort((a, b) => a.from - b.from), first = span(sorted[0]!.id), last = span(sorted.at(-1)!.id);
    return { ...base, service: { ...base.service!, starts_at: first.starts_at, ends_at: last.ends_at, times: w.times.length }, busy: null, blockouts: null, team_members: [],
      reads: base.reads.filter(r => !/busy|blockout|day/u.test(r.read)),
      positions: w.needs.map(n => ({ id: n.uid, team_id: GROUP, needed: n.open + new Set(w.rows.filter(r => r.role === n.uid && r.said !== "D").map(r => r.person)).size, ...(n.at ? { time: span(n.at) } : {}) })),
      assignments: w.rows.map(r => ({ id: r.id, position_id: r.role, person_id: r.person, status: ({ C: "accepted", U: "unconfirmed", D: "declined" } as const)[r.said], asked: true })),
      labels: { ...base.labels, ...Object.fromEntries(w.needs.map(n => [`position:${n.uid}`, n.role])) } } as unknown as SystemCapture;
  }
  return pcWeek(w);
}
function pcWeek(w: Week): SundayCapture {
  const base = made({ people: [{ id: "601", role: "Greeter", status: "C", at: ["9:30 AM"] }] }), rel = (type: string, id: string) => ({ data: { type, id } });
  const body: Record<string, unknown[]> = {
    plan_times: w.times.map(t => ({ type: "PlanTime", id: t.id, attributes: { starts_at: startAt(w, t.id), ends_at: new Date(Date.parse(startAt(w, t.id)!) + t.long * 900_000).toISOString(), time_type: t.type ?? "service" } })),
    needed_positions: w.needs.filter(n => n.open).map(n => ({ type: "NeededPosition", id: n.uid, attributes: { quantity: n.open, team_position_name: n.role }, relationships: { team: rel("Team", HOST), time: rel("PlanTime", n.at!) } })),
    team_members: w.rows.map(r => ({ type: "PlanPerson", id: r.id, attributes: { status: r.said, team_position_name: r.role, notification_sent_at: null }, relationships: { person: rel("Person", r.person), team: rel("Team", HOST), times: { data: r.at.map(id => ({ type: "PlanTime", id })) } } })),
  };
  return { ...base, reads: base.reads.map(r => ({ ...r, ...(body[r.collection] ? { body: { data: body[r.collection], meta: { count: body[r.collection]!.length, total_count: body[r.collection]!.length } } as never } : {}) })) };
}

/** Up to four changes to a week, as a church makes them. */
function turned(w: Week, r: () => number, steps: string[], next: () => string): Week {
  const n = structuredClone(w), int = (k: number) => Math.floor(r() * k), pick = <T,>(list: readonly T[]) => list[int(list.length)]!, pc = n.system === "pc";
  for (let k = 1 + int(4); k; k--) {
    const step = pick(["move", "longer", "cut", "add", "decline", "decline", "remove", "remove", "again", "answer", "times", "need", "need", "needAt", "lead", "lead", "leadTo", "role", "setup", "both"] as const), row = n.rows.length ? pick(n.rows) : null, need = n.needs.length ? pick(n.needs) : null, time = pick(n.times);
    if (step === "move") { const to = pick([1, 3, 6, 9, 10, 14]); if ([...n.times, ...w.times].some(t => t.from === to)) continue; time.from = to; }
    else if (step === "longer") time.long += 1;
    else if (step === "cut") {
      if (n.times.length < 2 || n.needs.every(x => x.at === time.id)) continue;
      n.times = n.times.filter(t => t !== time); n.needs = n.needs.filter(x => x.at !== time.id);
      n.rows = n.rows.flatMap(x => { const at = x.at.filter(t => t !== time.id); return at.length && (pc || n.needs.some(y => y.uid === x.role)) ? [{ ...x, at }] : []; });
    } else if (step === "add") { const from = pick([2, 5, 8, 11, 13]); if (n.times.length > 3 || [...n.times, ...w.times].some(t => t.from === from)) continue; n.times.push({ id: next(), from, long: 4 }); }
    else if (step === "decline") { if (!row) continue; row.said = "D"; }
    else if (step === "remove") { if (!row) continue; n.rows = n.rows.filter(x => x !== row); }
    else if (step === "again") { if (!row) continue; n.rows = [...n.rows.filter(x => x !== row), { ...row, id: next(), said: pick(["C", "U"] as const) }]; }
    else if (step === "answer") { if (!row) continue; row.said = pick(["C", "U"] as const); }
    else if (step === "times") { if (!row || !pc) continue; const at = n.times.filter(() => r() < 0.5).map(t => t.id); if (at.length) row.at = at; }
    else if (step === "need") { if (!need) continue; need.open = int(4); }
    else if (step === "needAt") { if (!need || !pc) continue; need.at = time.id; }
    else if (step === "role") { if (!need || n.needs.length < 2) continue; n.needs = n.needs.filter(x => x !== need); if (!pc) n.rows = n.rows.filter(x => x.role !== need.uid); }
    else if (step === "lead") { if (!pc) continue; const l = n.rows.filter(x => x.role === LEAD); if (l.length && r() < 0.6) pick(l).said = pick(["D", "C", "U"] as const); else n.rows.push({ id: next(), person: pick(["603", "604"]), role: LEAD, said: "C", at: [time.id] }); }
    else if (step === "leadTo") { const l = n.rows.find(x => x.role === LEAD); if (!l) continue; l.at = [time.id]; }
    // (A setup or a rehearsal, with someone moved to it and maybe a role of its own; a B1 team that serves a second time, or one again: its role then has no one time.)
    else if (step === "setup") {
      const from = pick([0, 2, 5, 11]); if (!pc || n.times.length > 3 || [...n.times, ...w.times].some(t => t.from === from)) continue;
      const own = next(); n.times.push({ id: own, from, long: 2, type: pick(["other", "rehearsal"] as const) });
      if (row) n.rows = [...n.rows.filter(x => x !== row), { ...row, id: next(), at: [own] }];
      if (r() < 0.4) n.needs.push({ uid: next(), role: "Setup", at: own, open: 1 + int(2) });
    } else if (step === "both") { if (!need || n.system !== "b1") continue; need.at = need.at ? null : time.id; }
    steps.push(step);
  }
  return n;
}
/** Three to five checks of one plan, what the church's rules say of it, and when each check is compared. */
export interface Checks { system: System; captures: Capture[]; rules: SundayRules; steps: string[]; now: string[]; urgentWithinHours: number; quiet: QuietHours; urgentDuringQuiet: boolean }
/**
 * One seed's: up to four changes between two checks, with whoever could help, two roles of one name, setups and rehearsals,
 * services moved, a team put on a second time, answers and numbers that can't be read, each read failing with what it gave or
 * without, a check out of date, a team with only its lead on the plan (or a plan with nobody else on it), the order the system
 * lists things in, and cards set aside, all of them Planning Center's, B1 Church's or Breeze's. None is left out.
 */
export function checksOf(seed: number): Checks {
  const r = random(seed ^ 0x0181), int = (k: number) => Math.floor(r() * k), pick = <T,>(list: readonly T[]) => list[int(list.length)]!, steps: string[] = [];
  let id = 800;
  const next = () => String(++id), system = pick(["pc", "pc", "b1", "b1", "breeze"] as const), pc = system === "pc", times: Week["times"] = [4, ...(system !== "breeze" && r() < 0.75 ? [12] : [])].map(from => ({ id: next(), from, long: 4 }));
  if (pc && r() < 0.3) times.push({ id: next(), from: pick([0, 2]), long: 2, type: pick(["other", "rehearsal"] as const) });
  const a: Week = { system, times, rows: [], needs: [] };
  for (let k = 1 + int(3); k; k--) { const role = pc ? ROLES[k - 1]! : pick(ROLES.slice(0, 2)); a.needs.push({ uid: next(), role, at: pick(times).id, open: int(3) }); }
  // (Few people, so one is often on two rows.)
  for (let k = 1 + int(4); k; k--) { const n = pick(a.needs), at = pc ? times.filter(() => r() < 0.5).map(t => t.id) : [n.at!]; a.rows.push({ id: next(), person: pick(PEOPLE.slice(0, 3)), role: pc ? n.role : n.uid, said: pick(["C", "C", "C", "U"] as const), at: at.length ? at : [pick(times).id] }); }
  if (pc) for (const t of times) if (r() < 0.5) a.rows.push({ id: next(), person: pick(["603", "604"]), role: LEAD, said: "C", at: [t.id] });
  const turn = (w: Week) => { const n = turned(w, r, steps, next); if (system === "breeze") n.times = n.times.slice(0, 1); return n; };
  const weeks = [a]; for (let k = 2 + int(3); k; k--) weeks.push(r() < 0.25 ? weeks.at(-1)! : turn(weeks.at(-1)!));
  const odd = r() < 0.4, only = pc && r() < 0.4, lone: Row[] = [], never = r() < 0.1 ? { pc: "team_leaders", b1: "b1.group_members", breeze: "breeze.people" }[system] : "";
  const captures = weeks.map((w, i): Capture => {
    // (The second team's lead, at one of the times or each of them, and then as asked again, taken off, or with someone beside them.)
    if (only && (!i || r() < 0.4)) lone.splice(0, 9, ...w.times.filter(() => r() < 0.6).map((t): Row => ({ id: next(), person: pick(["603", "604"]), role: LEAD, said: pick(["C", "C", "U", "D"] as const), at: r() < 0.4 ? w.times.map(x => x.id) : [t.id] })), ...(r() < 0.2 ? [{ id: next(), person: "602", role: "Usher", said: "C" as const, at: [w.times[0]!.id] }] : []));
    const of = pc && r() < 0.07 ? { ...w, needs: [], rows: w.rows.filter(x => x.role === LEAD) } : w, read = readOf(of), whole = isPc(read) ? helped(read, of, r, odd, lone) : systemHelped(read, of, r, odd);
    const names = [...new Set(whole.reads.map(x => "read" in x ? x.read : x.collection))], failed = r() < 0.35 ? pick(names) : never, bare = r() < 0.5, old = r() < 0.03 ? { checked_at: "2026-11-20T13:00:00Z" } : {};
    return { ...whole, reads: whole.reads.map(x => ({ ...x, ...old, ...(("read" in x ? x.read : x.collection) === failed ? { outcome: "timeout", ...(bare && "body" in x ? { body: null } : {}) } : {}) })) } as Capture;
  });
  // What was said of the first check's cards in 0.18.1: one isn't right, all of its kind and role are to stop, or a kind waits for the briefing or is told right away.
  const feedback: FeedbackEntry[] = [], b = AS_0181.brief(captures[0]!, []), cards = b.findings.filter(f => f.kind !== "worth-a-look");
  for (let k = r() < 0.4 ? 1 + int(2) : 0; k && cards.length; k--) {
    const f = pick(cards), t = briefTarget(f, b.plan.id), at = CHECKED, what = pick(["correct", "correct", "stop", "level"] as const);
    if (what === "correct") feedback.splice(0, 9, ...AS_0181.correct(feedback, f, b, at));
    else if (what === "stop") { const scope = stopScopes(t)[0]; if (scope) feedback.push(stopEntry(t, scope, at)); }
    else { const level = pick(["right-away", "briefing"] as const); if (level === "right-away" ? canPromote(t) : canDemote(t)) feedback.push(urgencyEntry(t, level, at)); }
  }
  const start = pick([-40, 0, 3, 5, 9]);
  return { system, steps, captures, rules: { ...LEAD_RULES, ...(r() < 0.3 ? { kidsTeams: [{ team_id: HOST, min_confirmed: 2 }] } : {}), ...(feedback.length ? { feedback } : {}) } as SundayRules,
    now: captures.map((_, i) => new Date(BASE + (start + (start < 0 ? i * 3 : 0)) * 900_000).toISOString()), urgentWithinHours: pick([1, 2, 48]), quiet: pick([{ start: "21:00", end: "07:00" }, { start: "00:00", end: "09:15" }, { start: "12:00", end: "13:00" }]), urgentDuringQuiet: r() < 0.5 };
}
/** Planning Center's check with who could help and what else they are on or away for; `odd`: with some of what it can't read. */
function helped(c: SundayCapture, w: Week, r: () => number, odd: boolean, lone: readonly Row[]): SundayCapture {
  const rel = (type: string, id: string) => ({ data: { type, id } }), list = (data: unknown[], included: unknown[] = []) => ({ data, included, meta: { count: data.length, total_count: data.length } }) as never;
  const span = (id: string) => ({ starts_at: startAt(w, id)!, ends_at: new Date(Date.parse(startAt(w, id)!) + 900_000).toISOString() }), others = PEOPLE.slice(3, 6), at = c.reads[0]!.checked_at;
  type Item = { id: string; attributes: Record<string, unknown>; relationships: Record<string, unknown> };
  const second = lone.map(l => ({ type: "PlanPerson", id: l.id, attributes: { status: l.said, team_position_name: l.role, notification_sent_at: null }, relationships: { person: rel("Person", l.person), team: rel("Team", SECOND_TEAM), times: { data: l.at.map(id => ({ type: "PlanTime", id })) } } }));
  const reads = c.reads.filter(x => x.collection !== "team_position_assignments").map(x => x.collection === "team_members" ? { ...x, body: { ...x.body, data: [...x.body!.data as unknown[], ...second] } as never } : x).map(x => {
    if (!odd || !Array.isArray(x.body?.data)) return x;
    const data = (x.body.data as unknown as Item[]).flatMap((row): Item[] => x.collection === "plan_times" ? [Number(row.id) % 5 === 1 ? { ...row, attributes: { ...row.attributes, time_type: Number(row.id) % 2 ? "other" : "rehearsal" } } : row]
      : x.collection === "team_members" ? [r() < 0.1 ? { ...row, attributes: { ...row.attributes, status: "maybe" } } : r() < 0.1 ? { ...row, relationships: { ...row.relationships, times: { data: [] } } } : row]
        : x.collection === "needed_positions" ? r() < 0.1 ? [row, { ...row, id: `${row.id}0` }] : [row] : [row]);
    return { ...x, body: { ...x.body, data } as never };
  });
  return { ...c, reads: [...reads,
    { collection: "team_position_assignments", team_id: HOST, offset: 0, checked_at: at, outcome: "ok", body: list(ROLES.flatMap((_, i) => others.map((p, k) => ({ type: "PersonTeamPositionAssignment", id: `${i}${k}`, attributes: {}, relationships: { person: rel("Person", p), team_position: rel("TeamPosition", `6${i}`) } }))),
      ROLES.map((name, i) => ({ type: "TeamPosition", id: `6${i}`, attributes: { name } }))) },
    ...others.flatMap(person => {
      const on = r() < 0.3 ? [w.times[Math.floor(r() * w.times.length)]!] : [], away = r() < 0.3 ? [w.times[0]!] : [], one = { person_id: person, offset: 0, checked_at: at, outcome: "ok" as const };
      return [{ ...one, collection: "person_schedules", body: list(on.map(t => ({ type: "Schedule", id: `5${person}`, attributes: { status: "C", team_position_name: "Usher" }, relationships: { plan: rel("Plan", "2"), times: { data: [{ type: "PlanTime", id: `7${t.id}` }] } } })), on.map(t => ({ type: "PlanTime", id: `7${t.id}`, attributes: span(t.id) }))) },
        { ...one, collection: "person_blockouts", body: list(away.map(t => ({ type: "Blockout", id: `4${person}`, attributes: { ...span(t.id), repeat_frequency: "no_repeat" } }))) }];
    })] } as SundayCapture;
}
/** B1 Church's or Breeze's, the same way. */
function systemHelped(c: SystemCapture, w: Week, r: () => number, odd: boolean): SystemCapture {
  const b1 = c.system === "b1", others = PEOPLE.slice(3, 6), during = () => ({ starts_at: startAt(w, w.times[Math.floor(r() * w.times.length)]!.id)!, ends_at: new Date(BASE + 40 * 900_000).toISOString() });
  const read = b1 ? { reads: [...c.reads, ...b1Capture().reads.filter(x => /plans_day|blockouts/u.test(x.read))], team_members: others.map(person_id => ({ team_id: GROUP, person_id })),
    busy: others.filter(() => r() < 0.3).map(person_id => ({ person_id, ...during(), answer: "accepted" as const })), blockouts: others.filter(() => r() < 0.3).map(person_id => ({ person_id, starts_at: "2026-11-22T00:00:00-06:00", ends_at: "2026-11-23T00:00:00-06:00" })) } : {};
  return { ...c, ...read,
    ...(odd ? { positions: c.positions.map(p => { const { time, ...rest } = p, untold = r() < 0.1; return { ...(time && r() > 0.1 ? { ...rest, time } : rest), needed: untold ? null : p.needed }; }), assignments: c.assignments.map(x => r() < 0.1 ? { ...x, status: "unknown" } : x) } : {}) } as SystemCapture;
}
/** What one version makes of a check, tells of it and sends: this one's own, or 0.18.1's where the two are run side by side. */
export interface Teller { digest(c: Capture, rules: SundayRules, now: string): CheckDigest; compareCheck: typeof compareCheck; noticeStep: typeof noticeStep; stillNotifying: typeof stillNotifying }
export const NOW_TELLER: Teller = { compareCheck, noticeStep, stillNotifying, digest: (c, rules, now) => {
  if (isPc(c)) return { owner: c.organization, plan_id: c.plan_id, record: recordSundayCheck(c, rules, now), brief: buildSundayBrief(c, rules, now), ops: null, complete: c.reads.every(r => r.outcome === "ok") };
  const b = buildSystemBrief(c, { confirmedZone: c.church.time_zone, feedback: rules.feedback ?? [] }, now);
  if (!b.ok) throw new Error(b.reason);
  return { owner: `${c.system}:1`, plan_id: b.brief.plan.id, record: recordSystemCheck(c, b.brief), brief: steadyBrief(b.brief), ops: null, complete: c.reads.every(r => r.outcome === "ok") };
} };
/**
 * Everything kept and told over one seed's checks: each check's record and what is then known, each line with its order, time
 * and urgency, what is listed, handed on or left for the briefing, whether a notice goes, waits or isn't sent, and what each
 * one held still brings after every later check.
 */
export function tellOf({ captures, rules, now, urgentWithinHours, quiet, urgentDuringQuiet }: Checks, v: Teller): unknown[] {
  let kept: KeptChecks = { sundays: {}, foundBy: {}, printBy: {}, lastRound: [], roomsOfDay: {} };
  const held: HistoryEntry[] = [];
  return captures.map((c, i) => {
    const digest = v.digest(c, rules, CHECKED), at = now[i]!, told = v.compareCheck(kept, digest, { rules, also: false, holds: false, several: false, urgentWithinHours, trigger: "scheduled", roomsComplete: () => true }, at);
    kept = told.kept;
    const notice = v.noticeStep(told.found, { quiet, urgentDuringQuiet }, at, "America/New_York", null), waits = held.map(e => v.stillNotifying(e, kept, rules, digest.owner).map(x => x.id));
    if (told.found.worse) held.push({ at, kind: "changes", trigger: "scheduled", plan_id: digest.plan_id, changes: told.listed, notice: "held" } as HistoryEntry);
    return { record: digest.record, known: Object.values(kept.sundays)[0]!.known, first: told.first, lines: told.listed, sunday: told.sunday, found: told.found, hand: told.hand, briefing: told.briefing, notice, waits };
  });
}
/** All of that in eight letters: saved-sequences-0181.json has 0.18.1's own for each seed. */
export const tellPrint = (told: readonly unknown[]) => createHash("sha256").update(JSON.stringify(told)).digest("hex").slice(0, 8);

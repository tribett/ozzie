// Every way a question can name the services watched, through `askOzzie` as the app calls it (Codex review 32): two or three
// services, each in one of eight states; a role, or a marked kids team, with a service's name; and an AI that looks the
// decisions up and says honestly what came back. `judge` holds the rules, written as plain facts of the cell, never worked
// out by the code it tests. Fixed fictional data only. Used by ask-ways.test.ts.
import { nov22Capture, TEAMS, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import type { SundayCapture, SundayRead, SundayRules } from "../../../core/src/sunday-capture.js";
import type { SundayBrief } from "../../../core/src/sunday-brief.js";
import type { AgentStepReply, AgentStepRequest, ModelStep, Skill } from "../../../core/src/harness/contract.js";
import type * as Bridge from "../src/harness-bridge.js";
import type * as Merge from "../src/services-merge.js";

export const NOW = "2026-11-20T15:05:00.000Z";
export const STATES = ["open", "full", "look", "check", "part", "failed", "unread", "passed"] as const;
export type State = typeof STATES[number];
export const NAMES = ["Youth Night", "Nursery", "Choir Practice"] as const;
/** What each service's own kids team is called, unless a cell gives one a service's name. */
const TEAM_NAMES = ["Little Lambs", "Toddlers", "Explorers"] as const;
const SURNAMES = [["Brightwater", "Ashgrove", "Larkspur"], ["Quillfeather", "Marlowe", "Fenwick"], ["Oakhollow", "Tidewell", "Harrowgate"]] as const;
const missing = (i: number): string => `Blake ${SURNAMES[i]![1]}`;

type Row = { id: string; type: string; attributes: Record<string, unknown>; relationships?: Record<string, { data: unknown }> };
const edit = (c: SundayCapture, collection: string, change: (r: SundayRead) => SundayRead): SundayCapture => ({ ...c, reads: c.reads.map(r => r.collection === collection ? change(r) : r) });
const rowsOf = (r: SundayRead) => (r.body?.data ?? []) as Row[];
const withRows = (r: SundayRead, data: Row[]): SundayRead => ({ ...r, body: { ...r.body!, data, meta: { count: data.length, total_count: data.length } } });
const confirmed = (r: SundayRead) => withRows(r, rowsOf(r).map(x => x.attributes.status === "U" ? { ...x, attributes: { ...x.attributes, status: "C", ...("notification_sent_at" in x.attributes ? { notification_sent_at: "2026-11-01T12:00:00Z" } : {}) } } : x));
/**
 * One service's check, everyone and every team of its own: fully staffed, or short a Greeter and one on its kids team, whose one person's background
 * check runs out first; or ("look") fully staffed, and that check runs out on its day; or ("check") fully staffed, and it runs out first, beside a Greeter's blockout worth a look. With the rule off (`off`) none is read.
 */
function checkOf(i: number, state: State, team: string, off: boolean): SundayCapture {
  let c = withFictionalBackgroundChecks(nov22Capture());
  const open = state !== "full" && state !== "look" && state !== "check";
  c = edit(edit(edit(c, "team_members", confirmed), "person_schedules", confirmed), "person_blockouts", r => withRows(r, state === "check" && r.person_id === "501" ? [{ type: "Blockout", id: "801", attributes: { starts_at: "2026-11-22T05:00:00Z", ends_at: "2026-11-23T04:59:59Z", repeat_frequency: "no_repeat" } }] : []));
  c = edit(c, "needed_positions", r => withRows(r, open ? rowsOf(r) : []));
  c = edit(c, "people_background_checks", r => withRows(r, [{ type: "BackgroundCheck", id: `95${r.people_person_id}`, attributes: { status: "complete_clear", current: true, expires_on: open || state === "check" ? "2026-11-21" : state === "look" ? "2026-11-22" : "2027-12-31" },
    relationships: { person: { data: { type: "Person", id: r.people_person_id! } } } }]));
  if (off) c = { ...c, reads: c.reads.filter(r => r.collection !== "people_background_checks") };
  if (state === "part") c = edit(c, "team_members", r => ({ ...r, outcome: "truncated", body: { ...r.body!, meta: { count: 3, total_count: 100 } } }));
  if (state === "failed") c = edit(c, "team_members", r => { const t: SundayRead = { ...r, outcome: "timeout" }; delete t.body; return t; });
  const text = JSON.stringify(c).replace(/\b75933(5[024])/gu, `${7 + i}5933$1`).replace(/"5([012]\d)"/gu, `"${5 + i}$1"`).replace(/"Nursery"/gu, JSON.stringify(team))
    .replace(/\b9001\b/gu, `90${i}1`).replace(/November 2(\d), 2026/gu, (_, d: string) => `November 2${Number(d) + 3 * i}, 2026`).replace(/2026-11-2([123])/gu, (_, d: string) => `2026-11-2${Number(d) + 3 * i}`);
  const names = Object.fromEntries(Object.entries((JSON.parse(text) as SundayCapture).names).map(([id, name]) => [id, `${name.split(" ")[0]!} ${SURNAMES[i]![Number(id) % 100 - 1] ?? "Pemberly"}`]));
  return { ...JSON.parse(text) as SundayCapture, names, service_type_id: `${1500 + i}`, plan_id: `9290219${i}` };
}
const teamId = (i: number) => TEAMS.nursery.replace(/^7/u, String(7 + i));

export interface Cell {
  states: readonly State[];
  /** The kids team of one service that has a service's name. */
  same: { at: number; name: string } | null;
  /** Whether each service's kids team is marked in Church rules. */
  marked: boolean;
  /** Whether Church rules have the background-check rule switched off. */
  off: boolean;
  asks: Kind;
  /** The services the question names, in its order. */
  named: readonly number[];
  /** "the X service" for the last one named. */
  service: boolean;
  lower: boolean;
}
/** ("Of a team": the first service's kids team is named as well.) */
export type Kind = "decision" | "decision and checks" | "decision and checks of a team" | "checks" | "checks of a team" | "kids" | "who is on";
const ASKS: Record<Kind, readonly [string, string]> = { "decision": ["What needs a decision", "?"], "decision and checks": ["What needs a decision", ", and any background checks?"], "checks": ["Any background check problems", "?"],
  "decision and checks of a team": ["What needs a decision for", ", and any background checks?"], "checks of a team": ["Any background check problems for", "?"], "kids": ["Are the kids teams ready", "?"], "who is on": ["Who is on", "?"] };
export function typedOf(cell: Cell): string {
  const { asks, named, service, lower } = cell;
  const said = named.map((n, i) => service && i === named.length - 1 ? `the ${NAMES[n]!} service` : NAMES[n]!).join(" and "), [head, end] = ASKS[asks];
  return `${head}${asks.endsWith("of a team") ? ` ${teamOf(cell, 0)}` : ""}${said ? ` at ${lower ? said.toLowerCase() : said}` : ""}${end}`;
}
/** Every cell there is of `services` services, in a fixed order. */
export function* cellsOf(services: 2 | 3): Generator<Cell> {
  const of = NAMES.slice(0, services).map((_, i) => i);
  const states = of.reduce<State[][]>((all) => all.flatMap(s => STATES.map(x => [...s, x])), [[]]);
  const naming = [[], ...of.map(i => [i]), ...of.flatMap(i => of.filter(j => j !== i).map(j => [i, j]))];
  for (const s of states) for (const same of [null, ...of.flatMap(at => of.map(n => ({ at, name: NAMES[n]! })))]) for (const [marked, off] of [[false, false], [true, false], [true, true]] as const)
    for (const asks of Object.keys(ASKS) as Kind[]) for (const named of naming) for (const service of named.length ? [false, true] : [false]) for (const lower of named.length ? [false, true] : [false])
      yield { states: s, same, marked, off, asks, named, service, lower };
}

/** The app's own code that a cell runs through: this version's, or an older one's beside it. */
export interface App { bridge: typeof Bridge; merge: typeof Merge; build: (c: SundayCapture, rules: SundayRules, now: string) => SundayBrief; Session: new () => never; skills: ReadonlyMap<string, Skill>; before?: boolean }
const honest = (): ModelStep => {
  let turn = 0;
  return async (request: AgentStepRequest): Promise<AgentStepReply> => {
    if (turn++ === 0) return { content: "", tool_calls: [{ id: "c1", name: "sunday.overview", arguments: "{}" }], finish: "tool_calls" };
    const content = request.messages.flatMap(m => m.role === "tool" ? [m.content] : []).at(-1)!, ids = [...new Set([...content.matchAll(/"fact":"(f\d+)"/gu)].map(m => m[1]!))];
    return { content: JSON.stringify({ answer: "facts", facts: ids.slice(0, 20) }), tool_calls: [], finish: "stop" };
  };
};
const waits = (name: string) => `Ozzie is waiting for the next ${name} plan in Planning Center.`;
export const teamOf = (cell: Cell, i: number) => cell.same?.at === i ? cell.same.name : TEAM_NAMES[i]!;
const checks = new Map<string, SundayCapture>(), briefs = new WeakMap<App, Map<string, SundayBrief>>();
/** What the panel shows of one cell: whether it was answered, and its words with the limits under them. `as`: the services by other names, or another question; `skip`: every background check was skipped on a phone, or those, or all things, worth a look; `then`:
 * the services' states in a check that finishes while the AI is answering. `looks`: how many things each service's page has worth a look, in the check held when it was asked. */
export async function ask(app: App, cell: Cell, as: { names?: readonly string[]; typed?: string; skip?: "checks" | "looks" | "all looks"; then?: readonly State[] } = {}): Promise<{ answered: boolean; said: string; looks: readonly number[] }> {
  const names = as.names ?? NAMES.slice(0, cell.states.length), first = checked(app, cell, names, as.skip), last = as.then ? checked(app, { ...cell, states: as.then }, names, as.skip) : first;
  let harness: { update(d: unknown): void } | null = null;
  const reply = honest();
  let turns = 0;
  const step: ModelStep = async (request, signal) => { if (turns++ > 0 && as.then) harness!.update(last.data); return reply(request, signal); };
  const h = app.bridge.createAppHarness({ workspace_id: "1001", data: first.data, skills: app.skills, session: new app.Session(), loop: "ts", step } as never);
  harness = h as never;
  const turn = await app.bridge.askOzzie(h, as.typed ?? typedOf(cell), { skills: app.skills, waiting: cell.states.flatMap((s, i) => s === "passed" ? [waits(names[i]!)] : [])[0] ?? null, ...(as.skip ? { skipped: first.skipped } : {}) } as never);
  const { looks } = first;
  return turn.state === "answered" ? { answered: true, said: [turn.answer.body, ...turn.answer.gaps].join("\n"), looks } : { answered: false, said: "text" in turn ? turn.text : turn.state, looks };
}
/** One check of a cell's services as the app holds it, with what was skipped on a phone and how many things are worth a look at each. */
function checked(app: App, cell: Cell, names: readonly string[], skip?: "checks" | "looks" | "all looks") {
  const { bridge, merge } = app;
  const rules: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 0, ...(cell.off ? { kidsBackgroundChecks: false } : {}), ...(cell.marked ? { kidsTeams: names.map((_, i) => ({ team_id: teamId(i), min_confirmed: 1, name: teamOf(cell, i) })) } : {}) };
  const built = briefs.get(app) ?? new Map<string, SundayBrief>(); briefs.set(app, built);
  // (Version 0.18.1 still counted a service whose day had passed.)
  const all: SundayCapture[] = [], parts = cell.states.flatMap((state, i) => {
    if (state === "unread") return [];
    const key = JSON.stringify([i, state, teamOf(cell, i), cell.off]), capture = checks.get(key) ?? checkOf(i, state, teamOf(cell, i), cell.off); checks.set(key, capture);
    const under = JSON.stringify([key, rules]), brief = built.get(under) ?? { ...app.build(capture, rules, NOW), mode: "live" as const }; built.set(under, brief);
    all.push(capture);
    return state === "passed" && !app.before ? [] : [{ plan_id: capture.plan_id!, capture, brief, name: names[i]!, decisions: [], main: i === 0 }];
  });
  const uncounted = cell.states.flatMap((state, i): unknown[] => state === "unread" ? [names[i]!] : state === "passed" && !app.before ? [{ name: names[i]!, waiting: waits(names[i]!), nothingNewer: true as const }] : []);
  const main = parts.find(p => p.main) ?? null, others = parts.filter(p => p !== main), first = main ?? (app.before ? others[0]! : null), rest = others.filter(p => p !== first), held = parts.map(p => p.capture);
  const merged = parts.length ? merge.mergeParts(first, rest)!.brief : null, teams = parts.length ? merge.teamServices(first as never, rest) : undefined;
  const data = bridge.buildHarnessData({ capture: held.length ? merge.mergedNames(held[0]!, held.slice(1)) : null, captures: parts.map(p => ({ service: p.name, capture: p.capture })), fictional: false, rules, decisions: [],
    status: { state: "connected", organization: "1001", checked_at_ms: 1, source: "test", problem: null, scopes: "services" }, configured: true, now: NOW, brief: merged, operations: null, ...(teams ? { serviceOfTeam: teams } : {}),
    ...(first || !app.before ? merge.askServices(first as never, rest, uncounted as never) : {}), ...(app.before ? {} : { masked: bridge.maskedNames(all, rules, names) }), ...(cell.states.includes("unread") ? { unread: true } : {}) } as never);
  const gone = (f: { tone: string; kind: string }) => skip !== undefined && (skip === "checks" || f.tone === "look") && (skip === "all looks" || f.kind === "background-check");
  const looks = cell.states.map((_, i) => parts.find(p => p.name === names[i])?.brief.findings.filter(f => f.tone === "look" && !gone(f)).length ?? 0);
  return { data, looks, skipped: new Set((merged?.findings ?? []).filter(gone).map(f => f.key)) };
}

/** What says there is nothing: never of a service that wasn't read whole, nor above an open need. */
const CLEAR = /found nothing (?!that needs a decision and)|nothing open|Nothing (?:needs|in this check|at )|no open need|found no one (?!else)|no background checks to look at/u;
/** And that nothing is worth a look either, or no background check is a worry: wrong beside one that runs out on the day, unless it says some are shown only on this Mac. */
const NO_LOOK = /or is worth a look|found no one (?!else)|no background checks to look at/u, KEPT = "Some findings are shown only in Ozzie on this Mac";
/** Said beside a service that wasn't read, with that a read didn't complete: published in 0.18.1 without even that, and filed (issue 250). */
const FILED = /found nothing that needs a decision, and \d+ things? worth a look/u;
const read = (s: State) => s !== "unread" && s !== "passed", whole = (s: State) => s === "open" || s === "full" || s === "look" || s === "check";
const ofChecks = (asks: Kind) => asks.includes("checks");
/**
 * The kids teams a question is answered about here instead, by their service, as version 0.18.1 answered it: only where no service it
 * names is surely one, "youth night" being everyday words, and "Nursery" a kids team's too. Never for a decision, which is every service's.
 */
function teamsOf(cell: Cell): readonly number[] | null {
  const { same, marked, asks, states } = cell, named = askedOf(cell);
  // (Church rules hold a kids team's name whatever was read; a role is only one on a plan that was.)
  const role = roleOf(cell), team = same && (marked || role) && named.some(i => NAMES[i] === same.name) ? [same.at] : null;
  // Checks asked of a team, naming no service, nor one by the team's name: that team's.
  if (asks.endsWith("of a team") && !named.length && marked) return [0];
  if (named.some(i => sure(cell, i))) return null;
  if (asks === "kids") return marked ? team ?? states.map((_, i) => i) : [];
  return asks === "who is on" && team && (marked || role === "Nursery") ? team : null;
}
/** The services a question names, one by its kids team's name among them. */
const askedOf = ({ asks, named, same }: Cell): readonly number[] => asks.endsWith("of a team") && same?.at === 0 ? [...new Set([...named, NAMES.findIndex(n => n === same.name)])] : named;
const roleOf = ({ same, states }: Cell) => same && read(states[same.at]!) ? same.name : null;
/** Whether a service is surely the one a name typed is: not in small letters, but for "nursery", which is no everyday word, nor where a role is called that. */
const sure = (cell: Cell, i: number) => NAMES[i] !== roleOf(cell) && !(cell.lower && NAMES[i] !== "Nursery");
/** The services an answer is about: the ones named, where each was read and is surely one, and what is asked isn't of background checks; else every one. */
const coveredBy = (cell: Cell): readonly number[] => cell.named.length && !ofChecks(cell.asks) && cell.named.every(i => read(cell.states[i]!) && sure(cell, i)) ? cell.named : cell.states.map((_, i) => i);
interface Need { role?: string; person?: string; service: string }
/** What an answer has to say is open, or (a background check that runs out on the day) worth a look. */
export function needsOf(cell: Cell): Need[] {
  const { states, marked, off, asks } = cell, teams = teamsOf(cell);
  // A decision question that names no check: one that is all there is to decide is said by how many, never whose (issue 247).
  const alone = checksAlone(cell).length > 0;
  return (teams ?? coveredBy(cell)).filter(i => read(states[i]!) && states[i] !== "full").flatMap((i): Need[] => {
    // (Nobody's background check was read where who is scheduled wasn't. An answer of the AI's says instead that some are kept on this Mac.)
    const service = NAMES[i]!, check: Need[] = marked && !off && states[i] !== "failed" ? [{ person: missing(i), service }] : [];
    if (asks.startsWith("checks") || (teams && ofChecks(asks))) return check;
    if (states[i] === "look") return teams || ofChecks(asks) ? check : [];
    if (states[i] === "check") return teams || ofChecks(asks) || (asks === "decision" && !alone) ? check : [];
    return [...(teams ? [] : [{ role: "Greeter", service }]), { role: teamOf(cell, i), service }, ...(asks.startsWith("decision") ? check : [])];
  });
}
/** The services a decision question is about whose background check is to be decided, where nothing else is. */
function checksAlone(cell: Cell): readonly number[] {
  const { states, marked, off, asks } = cell, of = coveredBy(cell).filter(i => read(states[i]!));
  return asks === "decision" && marked && !off && of.every(i => states[i] === "full" || states[i] === "look" || states[i] === "check") ? of.filter(i => states[i] === "check") : [];
}
/** Whether an answer says it: a role with its service, unless only one was read. */
export const says = ({ states }: Cell, said: string, n: Need): boolean => n.person ? said.includes(n.person)
  : said.includes(`${n.role} (${n.service}) at`) || (states.filter(read).length === 1 && said.includes(`${n.role} at 9:30`));
/** How many more things an answer says are worth a look, beside background checks to decide. */
const COUNTED = /(?<!, and )(\d+) things? (?:is|are) worth a look\./u;
/** What is wrong with an answer, by what was read of the services the question is about; empty when nothing is. */
export function judge(cell: Cell, { answered, said, looks }: { answered: boolean; said: string; looks: readonly number[] }): string[] {
  const { states, marked, off, asks } = cell, named = askedOf(cell), all = states.map((_, i) => i), about = named.length ? named : all, teams = teamsOf(cell), out: string[] = [];
  const isRead = (i: number) => read(states[i]!), line = (i: number) => said.includes(waits(NAMES[i]!)), needs = needsOf(cell), left = needs.filter(n => !says(cell, said, n));
  if (!answered && about.some(isRead)) out.push("not answered, though one it is about was read");
  // Named alone, one that wasn't read, or has passed, is all that is said (Codex review 34).
  if (answered && named.length && named.every(i => !isRead(i) && sure(cell, i))) out.push("answered of another, though none it names was read");
  if (answered && left.length) out.push(`leaves out ${left.map(n => n.person ? "a background check" : "an open role").join(", ")}`);
  const alone = checksAlone(cell).length;
  if (answered && alone && !said.includes(alone === 1 ? "1 thing needs a decision. It's about a background check, so Ozzie shows it only on the Services page." : `${alone} things need a decision. They're about background checks, so Ozzie shows them only on the Services page.`)) out.push("doesn't say how many background checks need a decision");
  // What else is worth a look is counted beside it: all of it, of the services asked about, as their pages count it.
  const worth = coveredBy(cell).reduce((n, i) => n + looks[i]!, 0), counted = COUNTED.exec(said);
  if (answered && alone && Number(counted?.[1] ?? 0) !== worth) out.push(`says ${counted?.[1] ?? "nothing"} worth a look, not ${worth}`);
  // Whose background check it is, asked only for decisions: said beside another decision, never alone, nor one only worth a look (Codex review 40, #2).
  if (asks === "decision" && all.some(i => (alone || states[i] === "look") && said.includes(missing(i)))) out.push("names someone's background check");
  // An all-clear is of the services it names; or of the kids teams asked about, said so; else of every one, whatever was asked.
  for (const clear of said.split(/\n|(?<=\.) /u).filter(s => CLEAR.test(s) && !(FILED.test(s) && said.includes("didn't complete")))) {
    const of = all.filter(i => new RegExp(`(?:^For|open at) [^,.]*${NAMES[i]!}`, "u").test(clear)), those = of.length ? of : clear.includes("nothing for ") && teams ? teams : all;
    if (those.some(i => states[i] !== "full" && states[i] !== "look" && states[i] !== "passed" && !(states[i] === "check" && (!marked || off)))) out.push("an all-clear");
    if (NO_LOOK.test(clear) && !said.includes(KEPT) && marked && !off && those.some(i => states[i] === "look" || states[i] === "check")) out.push("an all-clear above a background check worth a look");
  }
  // Background checks asked about, and none made: why is said.
  if (answered && ofChecks(asks) && !(marked ? !off || said.includes("The background-check rule is off") : said.includes("No kids team is marked"))) out.push("doesn't say why no background check was made");
  // Nor anything of one read that wasn't asked about, where each it names surely was (Codex review 36).
  if (answered && !teams && all.some(i => !coveredBy(cell).includes(i) && (said.includes(`(${NAMES[i]!})`) || new RegExp(`open at [^.]*${NAMES[i]!}`, "u").test(said)))) out.push("says something of one not asked about");
  if (all.some(i => !isRead(i) && (said.includes(`(${NAMES[i]!})`) || said.includes(`open at ${NAMES[i]!}`)))) out.push("says something of one not read");
  // Made, or counted, at one service, so never not at all.
  if (marked && !off && states.some(s => read(s) && s !== "failed") && /Background checks weren't (?:checked|part)/u.test(said)) out.push("says no background check was made");
  if (marked && states.some(whole) && /Kids team counts weren't checked/u.test(said)) out.push("says no kids team was counted");
  // One named that waits is said to, beside an answer or as why there is none (that, or that another of them isn't read); and none but those that wait and were asked about.
  const waiting = named.filter(i => states[i] === "passed");
  if (waiting.length && !(answered ? waiting.every(line) : waiting.some(line) || (named.some(i => states[i] === "unread") && said.includes("hasn't read that service")))) out.push("leaves out the waiting line");
  if (all.some(i => line(i) && (states[i] !== "passed" || !about.includes(i)))) out.push("the waiting line of another");
  return out;
}

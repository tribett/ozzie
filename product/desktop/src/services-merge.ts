// Every service Ozzie watches, as one check for what counts across them (owner decision 2026-11-19): the sidebar's
// number, Today's card, Thursday's brief, the spoken briefing, Ask and the copy Siri and other AI apps read all count
// the same items the Services page shows. The first service's brief is kept as it is (its findings, keys and decisions
// unchanged, so a church with one service sees exactly what it saw before); each other service's findings join it under
// keys of their own, so two services' findings and decisions never meet. Each service's rooms and group meetings are its
// own (otherOperations, 0.7.0), counted once each; the church's follow-ups stay the first service's, and a day's rooms
// stay with the first service watched on that day. Pure: no clock, no I/O; name-free like the briefs it joins.
import { capturePlanDate, partsUnread, roomsRead, sundayOperations, type AlsoOperations, type OperationsOptions, type ServiceOperations, type SundayOperations } from "../../../core/src/operations-capture.js";
import { readShort, sundayShownCount, type FailedRead, type StandingGaps, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { isOperationsRead, type SundayCapture, type SundayRules } from "../../../core/src/sunday-capture.js";
import { anyoneAcross, joinLines, unique as sortedIds } from "../../../core/src/kids-rules.js";
import type { SundayDecision } from "../../../core/src/sunday-decisions.js";
import type { HarnessData, LocalNames } from "../../../core/src/harness/tools.js";
import { withNames } from "../../../core/src/harness/index.js";
import { SERVICES_PAGE, SERVICES_QUESTION, type DayWords } from "../../../core/src/service-day.js";
import { nameable, serviceKey } from "../../../core/src/service-names.js";

/**
 * One other service watched, as its own check read it, with the leader's own decisions for it, and its own rooms and
 * group meetings (otherOperations) when App has them.
 */
export interface OtherPart {
  plan_id: string; brief: SundayBrief; decisions: readonly SundayDecision[]; operations?: SundayOperations | null;
  /** Another service on the same day holds that day's rooms (OtherOperations `roomsWith`). */
  roomsWith?: number | null;
}

/**
 * A watched service no count holds, by its own Planning Center name: one not read yet, or, with `waiting`, one whose day has
 * passed, and the line the pages say of it until its next plan is read (move-on.ts waitingText; issue 229).
 * `nothingNewer`: Planning Center has no next plan for it yet, so there is nothing of it to read (core coveredBy).
 */
export type Uncounted = string | null | { readonly name: string | null; readonly waiting: string; readonly nothingNewer?: true };

/** One other service's rooms and group meetings, as its part of the Services page shows them (otherOperations). */
export interface OtherOperations {
  plan_id: string;
  operations: SundayOperations | null;
  /**
   * Another service on the same church-local day shows that day's room bookings (roomsHolders): its index in
   * [first service, ...others]. Null: its rooms are its own.
   */
  roomsWith: number | null;
}
/** Whether the service a check read has passed (move-on.ts checkPassed), as the caller tells it everywhere else. */
type Passed = (check: SundayCapture) => boolean;
const NONE_PASSED: Passed = () => false;
/**
 * Which watched service shows each church-local day's room bookings (0.7.0), by the services' latest checks in watch order
 * (the first service, then the others as watched; null: none read yet). A room check covers the whole church-local day of
 * its plan (core operations-capture.ts), as the first service's always has, so two services on the same day read the same
 * rooms on the same day: that day's are shown and counted once. Narrowing each to its own service times instead would
 * still meet the first service's whole day, and would miss a setup booking an hour before. The day goes to the first
 * service on it whose latest check read that day's rooms in full and is still current at `now` (core roomsRead), else to
 * the first on it that read them in full, else to the first on it: a later service's full, current read is never thrown
 * away for an earlier one's failed, partial or out-of-date read, so a service whose check keeps failing never hides its
 * day's rooms. With none read in full, one that tried and couldn't is before one that never tried (reads switched on
 * between two services' checks), so its failure is said (Codex review 8, #9). When the day moves and back, the notices tell nothing again (proactive.ts keeps what each day showed). The
 * Services page, Ask, the jobs and the notices all ask this one function. A check with no Calendar, People or Groups reads
 * at all (made before they existed) holds no day. Nor does a service whose own day has passed (`passed`; a plan of several
 * days passes after its last one) while another on that date is still to come: it counts nowhere (issue 229), so the
 * day's rooms would be nobody's. Returns, for each service, the index of the service showing its day's rooms (itself: its
 * own).
 */
export function roomsHolders(checks: readonly (SundayCapture | null)[], rules: SundayRules, now?: string, passed: Passed = NONE_PASSED): number[] {
  const day = (c: SundayCapture | null) => c && c.reads.some(isOperationsRead) ? capturePlanDate(c) : null;
  const dates = checks.map(day);
  const read = checks.map((c, i) => dates[i] !== null ? roomsRead(c!, rules, now ?? c!.completed_at) : null);
  return dates.map((date, i) => {
    if (date === null) return i;
    const all = dates.flatMap((d, j) => d === date ? [j] : []), ahead = all.length > 1 ? all.filter(j => !passed(checks[j]!)) : all;
    const same = ahead.length ? ahead : all;
    const tried = (j: number) => partsUnread(sundayOperations(checks[j]!, rules, { now: now ?? checks[j]!.completed_at, followUps: false })).includes("rooms");
    return same.find(j => read[j] === "current") ?? same.find(j => read[j] !== null) ?? same.find(tried) ?? same[0]!;
  });
}
/**
 * Whether the check `c` of a watched service shows its church-local day's rooms (Keeping watch's `holdsRooms`), as the
 * Services page decides it: roomsHolders over every watched service's latest check, `c` in its place. `main`: the first
 * service's latest live check; `captures`: the other services' latest, by plan (one of another church or service type is
 * left out). Always, with one service.
 */
export function holdsDayRooms(c: SundayCapture, at: string, watched: { organization: string; planId: string; main: SundayCapture | null;
  also: readonly { planId: string; serviceTypeId: string }[]; captures: Readonly<Record<string, SundayCapture>>; rules: SundayRules; passed?: Passed }): boolean {
  const { organization, planId, main, also, captures, rules, passed } = watched;
  const latest = (s: { planId: string; serviceTypeId: string }) => { const x = captures[s.planId]; return x && x.organization === organization && x.service_type_id === s.serviceTypeId ? x : null; };
  const checks = [c.plan_id === planId ? c : main?.plan_id === planId ? main : null, ...also.map(s => s.planId === c.plan_id ? c : latest(s))];
  const i = checks.indexOf(c);
  return i < 0 || roomsHolders(checks, rules, at, passed)[i] === i;
}
/**
 * The first service's own check leaves its day's rooms to another service on the same day (roomsHolders): that one's
 * index among the others plus one; null when the first service's check shows them, as it always has with one service.
 */
export function firstRoomsWith(main: SundayCapture | null, others: readonly SundayCapture[], rules: SundayRules, now?: string, passed?: Passed): number | null {
  if (!main || !others.length) return null;
  const at = roomsHolders([main, ...others], rules, now, passed)[0]!;
  return at === 0 ? null : at;
}
/**
 * Each other service's own rooms and group meetings (0.7.0), from its own check, as the first service's come from its
 * own: never the church's follow-ups, which belong to no one service and stay with the first, and no rooms on a day
 * another service shows (roomsHolders). `main`: the first service's latest check, if any.
 */
export function otherOperations(main: SundayCapture | null, others: readonly SundayCapture[], rules: SundayRules, { passed, ...options }: Pick<OperationsOptions, "now"> & { passed?: Passed } = {}): OtherOperations[] {
  const holders = roomsHolders([main, ...others], rules, options.now, passed);
  return others.map((c, i) => {
    const holder = holders[i + 1]!, own = holder === i + 1;
    return { plan_id: c.plan_id, operations: sundayOperations(c, rules, { ...options, followUps: false, ...(own ? {} : { rooms: false }) }), roomsWith: own ? null : holder };
  });
}
/**
 * What Ask and the copies for Siri and other AI apps read of each other service's own rooms and group meetings (core
 * harness tools.ts HarnessData `alsoOperations`): by its own name, as Ask's `services` holds it, and whether it holds its
 * day's rooms. Undefined with no other service read, so that church reads exactly as before. Local only.
 */
export function harnessOperations(others: readonly { plan_id?: string; name: string | null; operations?: SundayOperations | null; roomsWith?: number | null }[]): HarnessData["alsoOperations"] {
  return others.length ? others.map(o => ({ ...(o.plan_id ? { plan_id: o.plan_id } : {}), name: o.name?.trim() ?? "", operations: o.operations ?? null, rooms: o.roomsWith === null || o.roomsWith === undefined })) : undefined;
}
/** What one service's rooms and group meetings add to a count, as its part of the Services page counts them. */
export function operationsCount(operations: SundayOperations | null | undefined): { decisions: number; looks: number } {
  const c = sundayShownCount({ items: [], history: [] }, operations ?? null);
  return { decisions: c.decisions, looks: c.looks };
}
/**
 * A count across services (the first service's brief and operations, sundayShownCount) with each other service's own rooms
 * and group meetings added once. The very same count with none.
 */
export function withOthers<T extends { decisions: number; looks: number }>(count: T, others: readonly { operations?: SundayOperations | null }[]): T {
  const added = others.map(o => operationsCount(o.operations));
  if (!added.some(a => a.decisions || a.looks)) return count;
  return { ...count, decisions: added.reduce((n, a) => n + a.decisions, count.decisions), looks: added.reduce((n, a) => n + a.looks, count.looks) };
}
/**
 * The first service's operations once its day has passed (issue 229): the church's follow-ups, which are no service's and so
 * still count, and nothing of its rooms or group meetings, found, unread or not checked. Null when it read no follow-ups.
 * They go out of date with that whole check, as its own part of the Services page does.
 */
export function followUpsOnly(capture: SundayCapture, rules: SundayRules, options: Pick<OperationsOptions, "now"> = {}): SundayOperations | null {
  return sundayOperations({ ...capture, reads: capture.reads.filter(r => !r.collection.startsWith("groups_") && !r.collection.startsWith("calendar_")) }, rules, { ...options, rooms: false, groups: false, whole: capture });
}
/** When a check read the church's follow-ups, or null when it never did (turned off, or every read of them failed): nothing said is then as old as it (Codex review 3, M8). Nor once they are out of date (`followUps`), when nothing of them is said (Codex review 4, L3). */
export const followUpsReadAt = (capture: SundayCapture, brief: Pick<SundayBrief, "checked_at">, followUps: Pick<SundayOperations, "stale"> | null): string | null =>
  followUps && !followUps.stale && capture.reads.some(r => r.collection.startsWith("people_workflow") && (r.outcome === "ok" || r.outcome === "truncated")) ? brief.checked_at : null;
/** Those follow-ups in the one count, with no service's own beside them. */
export const followUpsCount = (followUps: SundayOperations | null) => sundayShownCount({ items: [], history: [] }, followUps);
/**
 * The words Today, Thursday's brief and the spoken briefing say every service's rooms and group meetings with (core
 * operations-capture.ts AlsoOperations): the first service's name, and each other service's own rooms and group meetings
 * with its name, each only when a person would recognise it as that one service (as findingServices names one; otherwise
 * null, and its lines read as before). Undefined with one service, so that church reads exactly as before. Local only.
 */
export function alsoOperations(main: { brief: SundayBrief; name: string | null } | null, others: readonly { plan_id: string; brief: SundayBrief; name: string | null }[],
  operations: readonly OtherOperations[], unread: readonly Uncounted[] = []): AlsoOperations | undefined {
  if (!others.length) return undefined;
  const said = recogniser(main, others, unread);
  return {
    first: said(main?.name),
    also: others.map((o): ServiceOperations => ({ plan_id: o.plan_id, service: said(o.name), operations: operations.find(x => x.plan_id === o.plan_id)?.operations ?? null })),
  };
}

/** The key one of the other services' findings (and its decisions) goes by across services. */
export const partKey = (planId: string, key: string): string => JSON.stringify(["service", planId, key]);
/** The service and the key within it of a key partKey made; null for the first service's own keys. */
export function fromPartKey(key: string): { plan_id: string; key: string } | null {
  if (!key.startsWith('["service",')) return null;
  try {
    const v = JSON.parse(key) as unknown;
    return Array.isArray(v) && v.length === 3 && v[0] === "service" && typeof v[1] === "string" && typeof v[2] === "string" ? { plan_id: v[1], key: v[2] } : null;
  } catch { return null; }
}


/**
 * The words for every service at once, where several are watched and one sentence speaks of them all (Thursday's brief,
 * the spoken briefing, Today): never the first service's day for another service's item.
 */
export const MANY_SERVICES: DayWords = Object.freeze({
  kind: "spread", weekday: null, day: "your services", Day: "Your services", page: SERVICES_PAGE, question: SERVICES_QUESTION, date: null,
  thisOne: "your services",
});
/**
 * Whether day words are those for every service at once (MANY_SERVICES, or a copy of it): a spread with no date. One plan
 * whose times fall on several days always has its dates (core service-day.ts dayWords), so it never reads as several.
 */
export const watchesSeveral = (d: DayWords | null | undefined): boolean => d?.kind === "spread" && d.date === null;

/** The leader's decisions across services: the first service's as they are, each other's under its own keys. The same list with none. */
export function mergeDecisions(main: readonly SundayDecision[], others: readonly Pick<OtherPart, "plan_id" | "decisions">[]): readonly SundayDecision[] {
  return others.length ? [...main, ...others.flatMap(o => o.decisions.map(d => ({ ...d, key: partKey(o.plan_id, d.key) })))] : main;
}

/** What the others are joined onto when the first service doesn't count: one of their checks, with nothing found or read of it. */
function emptied(b: SundayBrief): SundayBrief {
  const { hidden: _h, uncarded: _u, partial: _p, background_checks_unfinished: _b, standing_gaps: _s, only_repeating: _o, counted: _c, leads: _l, ...rest } = b;
  void _h; void _u; void _p; void _b; void _s; void _o; void _c; void _l;
  return { ...rest, findings: [], positions: [], sources: { reads: 0, failed: [] }, not_checked: [], stale: false, checked_at: null, status: "checked-scope-clear" };
}

/**
 * The first service's brief and decisions with each other service's joined in. With no other service, the very same
 * objects. `main` null: the first service doesn't count (its day has passed, or it moved on to a plan not read yet; issues
 * 227 and 229), so only the others are joined, under the same keys as always; null when none of them counts either, never
 * an empty check that would read as covered; `read`: when its check read the church's follow-ups, still counted beside them, so what is
 * said of them all is as old as the oldest of it; one other alone is said by its own day, never as several. Counts add up: sundayShownCount of the result, with the first service's
 * operations, is the first service's count plus each other's Services findings; each other's own rooms and group meetings
 * are added by withOthers.
 */
export function mergeParts(first: { brief: SundayBrief; decisions: readonly SundayDecision[] }, others: readonly OtherPart[]): { brief: SundayBrief; decisions: readonly SundayDecision[] };
export function mergeParts(first: { brief: SundayBrief; decisions: readonly SundayDecision[] } | null, others: readonly OtherPart[], read?: string | null): { brief: SundayBrief; decisions: readonly SundayDecision[] } | null;
export function mergeParts(first: { brief: SundayBrief; decisions: readonly SundayDecision[] } | null, others: readonly OtherPart[], read: string | null = null): { brief: SundayBrief; decisions: readonly SundayDecision[] } | null {
  if (!others.length) return first;
  // "For anyone on your kids teams" only where every one of them bears it out (core kids-rules.ts; Codex review 11, #M6).
  const own = first ?? { brief: emptied(others[0]!.brief), decisions: [] };
  const [mainBrief, ...otherBriefs] = anyoneAcross([own.brief, ...others.map(o => o.brief)]);
  const main = { ...own, brief: mainBrief! };
  others = others.map((o, i) => ({ ...o, brief: otherBriefs[i]! }));
  const findings = [...main.brief.findings], hidden = [...(main.brief.hidden ?? [])], positions = [...main.brief.positions], leads = [...(main.brief.leads ?? [])];
  const decisions = mergeDecisions(main.decisions, others);
  const listed = [...(main.brief.uncarded?.listed ?? [])], aside = [...(main.brief.uncarded?.aside ?? [])];
  let reads = main.brief.sources.reads;
  const failed = [...main.brief.sources.failed];
  let stale = main.brief.stale, checked = first ? main.brief.checked_at : read;
  let status = main.brief.status;
  for (const o of others) {
    const b = o.brief;
    const own = <T extends { id: string; key: string }>(f: T): T => ({ ...f, id: `${o.plan_id}:${f.id}`, key: partKey(o.plan_id, f.key) });
    findings.push(...b.findings.map(own));
    hidden.push(...(b.hidden ?? []).map(h => ({ ...h, finding: own(h.finding) })));
    listed.push(...(b.uncarded?.listed ?? []).map(own));
    aside.push(...(b.uncarded?.aside ?? []).map(own));
    positions.push(...b.positions.map(p => p.key ? { ...p, key: partKey(o.plan_id, p.key) } : p.lead_only ? { ...p, lead_only: p.lead_only.map(id => `${o.plan_id}:${id}`) } : p));
    leads.push(...(b.leads ?? []).map(l => ({ ...l, key: partKey(o.plan_id, l.key) })));
    reads += b.sources.reads;
    failed.push(...b.sources.failed);
    stale ||= b.stale;
    if (b.checked_at && (!checked || b.checked_at < checked)) checked = b.checked_at;
    if (status === "checked-scope-clear" && b.status !== "checked-scope-clear") status = b.status;
  }
  // The words for every service at once: no one service's day is said for all of them. Read in part if any one was, and
  // a background-check read not finished if any one's wasn't; gaps that stand only if every one read in part has only those.
  // (A line that counts people is counted from every service's, each person once, kids-rules.ts joinLines.)
  const brief: SundayBrief = { ...main.brief, findings, positions, ...(leads.length ? { leads } : {}), ...(hidden.length ? { hidden } : {}), ...(listed.length || aside.length ? { uncarded: { listed, aside } } : {}), sources: { reads, failed }, ...joinLines([main.brief, ...others.map(o => o.brief)]), stale, checked_at: checked, status,
    ...(others.some(o => o.brief.partial) ? { partial: true as const } : {}),
    ...(others.some(o => o.brief.answers_unread) ? { answers_unread: true as const } : {}), ...(others.some(o => o.brief.weeks_unread) ? { weeks_unread: true as const } : {}),
    ...(others.some(o => o.brief.background_checks_unfinished) ? { background_checks_unfinished: true as const } : {}) };
  // With one service left to count, the first not among them, its own day is the only one there is to say.
  const day = first || others.length > 1 ? MANY_SERVICES : others[0]!.brief.day;
  if (day) brief.day = day; else delete brief.day;
  const standing = standingOf([main.brief, ...others.map(o => o.brief)]);
  if (standing) brief.standing_gaps = standing;
  else delete brief.standing_gaps;
  // Only repeating blockouts unread, if that is so of every service read in part (sunday-brief.ts readShort).
  if (brief.partial && [main.brief, ...others.map(o => o.brief)].every(b => !b.partial || b.only_repeating)) brief.only_repeating = true;
  else delete brief.only_repeating;
  return { brief, decisions };
}

/**
 * The gaps that stand from check to check for several services at once (core sunday-brief.ts StandingGaps): only when
 * every service read in part has only such gaps, so one with a gap that may clear keeps the general words for them all.
 * Each list joined, each id once in it: someone on two services is counted once (sunday-page.tsx `standingGapsText`),
 * and blockouts are said to repeat only while no service lists anyone's among `blockouts_other`. Null when none was
 * read in part, or one has another gap.
 */
function standingOf(briefs: readonly SundayBrief[]): StandingGaps | null {
  const partial = briefs.filter(b => b.partial);
  if (!partial.length || !partial.every(b => b.standing_gaps)) return null;
  const joined = (pick: (g: StandingGaps) => readonly string[]) => sortedIds(partial.flatMap(b => pick(b.standing_gaps!)));
  return { blockouts_repeating: joined(g => g.blockouts_repeating), blockouts_other: joined(g => g.blockouts_other), background_checks: joined(g => g.background_checks) };
}

/**
 * With more than one service, each team's service by its own Planning Center name (teams belong to one service type in
 * Planning Center), so an answer written on this Mac can say "Greeter (Youth Night)". Undefined with one service, or when
 * no service has a name. Local only: never part of anything sent.
 */
export function teamServices(main: { brief: SundayBrief; name: string | null } | null, others: readonly { brief: SundayBrief; name: string | null }[]): Record<string, string> | undefined {
  if (!others.length) return undefined;
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const part of [...(main ? [main] : []), ...others]) if (part.name?.trim()) for (const p of part.brief.positions) out[p.team_id] ??= part.name.trim();
  return Object.keys(out).length ? out : undefined;
}

/**
 * The check Ask and the copies for Siri and other AI apps read with it: the first service's capture, with the names of
 * everyone the other services' checks named (on this Mac only, as every name is), so a name in a question about another
 * service is replaced before anything is sent, and its people are said by name here.
 */
export function mergedNames(main: SundayCapture, others: readonly SundayCapture[]): SundayCapture {
  if (!others.length) return main;
  const names: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const c of [...others, main]) for (const [id, name] of Object.entries(c.names)) names[id] = name;
  return { ...main, names };
}

/**
 * With more than one service watched (owner request 2026-11-21): what Ask needs so a question can name a service without
 * that name reaching a model (core ask.ts PrepareOptions `services`, harness tools.ts `scope`): every watched service by
 * its own Planning Center name and whether this check holds it (`unread`: the others watched, not read yet), the first
 * service first (its check holds the church's follow-ups; each service's own rooms and group meetings are HarnessData
 * `alsoOperations`), each read one with its own reads, failed reads,
 * staleness and what it didn't check (review B, F3 and F7), and each finding's service by its id in the merged brief
 * (mergeParts: the first service's ids as they are, each other's as `<plan>:<id>`), set-aside findings included. Undefined
 * with one service watched, or none known by name, so that church reads exactly as before. A service that doesn't count (`main` null, one whose day
 * has passed) is named among `unread` with its line (Uncounted), so a question about it is told that. `held`: a check of a
 * service no longer watched is still held, so the only one watched is named too. Local only: never part of anything sent.
 */
export function askServices(main: { brief: SundayBrief; name: string | null } | null, others: readonly { plan_id: string; brief: SundayBrief; name: string | null }[],
  unread: readonly Uncounted[] = [], held = false): { services: NonNullable<HarnessData["services"]>[number][]; serviceOfFinding: Record<string, string> } | undefined {
  if (!held && (main ? 1 : 0) + others.length + unread.length < 2) return undefined;
  // (Which reads didn't complete, by their fixed names, so an answer takes away only what rests on them: Codex review 11, #H5.)
  // (Each with whose it was where a sentence rests on that alone, each once: Codex review 12, #M6, #M7.)
  const parts = (b: SundayBrief) => sortedIds(b.sources.failed.map(({ collection, team_id, confirmed }) => JSON.stringify({ collection, team_id, confirmed })))
    .map(text => JSON.parse(text) as FailedRead).map(part => part.team_id === undefined && part.confirmed === undefined ? part.collection : part);
  const sources = (b: SundayBrief) => ({ checked_at: b.checked_at, reads: b.sources.reads, failed: b.sources.failed.length, failed_parts: parts(b), stale: !!b.stale, not_checked: [...b.not_checked], ...(b.counted ? { counted: b.counted } : {}),
    ...(readShort(b) ? { short: true as const } : {}), ...(b.answers_unread ? { answers_unread: true as const } : {}), ...(b.weeks_unread ? { weeks_unread: true as const } : {}) });
  const services = [
    ...[...(main ? [main] : []), ...others].map(p => ({ name: p.name?.trim() ?? "", read: true, ...(p === main ? { first: true } : {}), ...sources(p.brief) })),
    ...unread.map(u => u !== null && typeof u === "object" ? { name: u.name?.trim() ?? "", read: false, waiting: u.waiting, ...(u.nothingNewer ? { nothingNewer: true as const } : {}) } : { name: u?.trim() ?? "", read: false }),
  ].filter(s => s.name);
  // (One of them known by name so far: a question about that one still can't be sent with its name in it.)
  if (!services.length) return undefined;
  const serviceOfFinding: Record<string, string> = Object.create(null) as Record<string, string>;
  const findings = (b: SundayBrief) => [...b.findings, ...(b.hidden ?? []).map(h => h.finding), ...(b.uncarded?.listed ?? []), ...(b.uncarded?.aside ?? [])];
  const own = main?.name?.trim();
  if (main && own) for (const f of findings(main.brief)) serviceOfFinding[f.id] = own;
  for (const o of others) {
    const name = o.name?.trim();
    if (name) for (const f of findings(o.brief)) serviceOfFinding[`${o.plan_id}:${f.id}`] = name;
  }
  return { services, serviceOfFinding };
}

/**
 * The other services' checks held, with `check` just read: each plan watched (`watched`), and of each service the one before it,
 * never every plan it has ever moved on from (Codex review 6, L2). The names of one let go are still kept in (App.tsx `goneNames`).
 */
export function heldWith(captures: Readonly<Record<string, SundayCapture>>, check: SundayCapture, watched: readonly string[]): Record<string, SundayCapture> {
  const before = Object.values(captures).filter(c => c.plan_id !== check.plan_id && c.service_type_id === check.service_type_id && c.organization === check.organization && !watched.includes(c.plan_id))
    .sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at));
  const gone = new Set(before.slice(1).map(c => c.plan_id));
  return { ...Object.fromEntries(Object.entries(captures).filter(([plan]) => !gone.has(plan))), [check.plan_id]: check };
}
/** Which service's checks let go a list of names in App.tsx `goneNames` is of: its church and its service type. */
export const goneKey = (church: string, service: string): string => `${church}\u0000${service}`;
/**
 * The names of the checks let go (`released`, heldWith; each read by `names`) joined to those kept of each one's service before:
 * one list a service, however many of its plans have gone, so the same names never pile up again (Codex review 7, #14).
 */
export function goneWith(gone: ReadonlyMap<string, LocalNames>, released: readonly SundayCapture[], names: (c: SundayCapture) => LocalNames): ReadonlyMap<string, LocalNames> {
  const out = new Map(gone);
  for (const c of released) { const key = goneKey(c.organization, c.service_type_id), had = out.get(key); out.set(key, had ? withNames(names(c), [had]) : names(c)); }
  return out;
}
/** Whether a service's name has a word of its own besides days, months, clock times and "service": "Nov 29, 2026" is only a day. */
export const ownWord = (name: string): boolean => name.toLowerCase().split(/[^\p{L}]+/u).some(w => w.length > 1 && !DAY_OR_TIME.test(w));
/**
 * The own names of each service watched or whose check is still held (null or none: not known yet; several: it was renamed)
 * as a question is masked of them and native is told them, whatever is counted: none with one service, as always, unless
 * the example is open, whose check is none of theirs. One known name is given twice: what counts names (core
 * service-names.ts, native name_guard.rs) counts none for fewer than two. Local only.
 */
export function servicesHeld(services: readonly (string | readonly string[] | null)[], example: boolean): string[] {
  if (services.length < 2 && !example) return [];
  // (One of only punctuation can't be found, so it is none of them: beside it, the other is still the one known.)
  const known = services.flatMap(n => n ?? []).flatMap(n => serviceKey(n) ? [n.trim()] : []);
  return known.length === 1 ? [known[0]!, known[0]!] : known;
}

/** A weekday or month, whole or short, one or many; a clock time's "am"/"pm"; "service(s)". Not a name of its own. */
const DAY_OR_TIME = /^(?:(?:mon|tues?|wed(?:nes)?|thur?s?|fri|sat(?:ur)?|sun)(?:days?)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|am|pm|services?)$/u;
/**
 * With more than one service's check joined (mergeParts): each finding's service by its id in the merged brief, for the
 * lines that speak of every service at once about a part of the check with no role to say its service with (Thursday's
 * brief and the spoken briefing on Today: "At Youth Night, one role couldn't be checked, …"), as Ask says it. Only a name a
 * person would recognise as that one service, as Ask's suggested questions name one: it has a word and isn't a weekday or
 * month alone (core service-names.ts `nameable`), and no other watched service's name reads the same (`serviceKey`, the
 * ones not read yet included); otherwise none, and the line reads as before. Undefined with one service read, so that
 * church reads exactly as before. Local only: never part of anything sent.
 */
export function findingServices(main: { brief: SundayBrief; name: string | null } | null, others: readonly { plan_id: string; brief: SundayBrief; name: string | null }[],
  unread: readonly Uncounted[] = []): Record<string, string> | undefined {
  if (!others.length) return undefined;
  const asked = askServices(main, others, unread);
  if (!asked) return undefined;
  const said = recogniser(main, others, unread);
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [id, name] of Object.entries(asked.serviceOfFinding)) { const s = said(name); if (s) out[id] = s; }
  return Object.keys(out).length ? out : undefined;
}
/**
 * A watched service's name as the lines that speak of every service say it (findingServices), or null: only a name a
 * person would recognise as that one service. Never one with a single service read.
 */
function recogniser(main: { brief: SundayBrief; name: string | null } | null, others: readonly { plan_id: string; brief: SundayBrief; name: string | null }[],
  unread: readonly Uncounted[]): (name: string | null | undefined) => string | null {
  const asked = others.length ? askServices(main, others, unread) : undefined;
  if (!asked || asked.services.length < 2) return () => null;
  const keys = asked.services.map(s => serviceKey(s.name));
  // "At Wednesdays, …" and "At 9:00 AM, …" read wrongly, most of all about a role tied to no time (review of 0.5.11): a
  // name needs a word of its own besides days, months, clock times and "service"; one with a comma or an ending full
  // stop would break the sentence. Any of these: the line reads as before.
  const recognised = (name: string) => nameable(name) && ownWord(name) && !/,|[.!?]\s*$/u.test(name) && keys.filter(k => k === serviceKey(name)).length === 1;
  return name => { const n = name?.trim(); return n && recognised(n) ? n : null; };
}

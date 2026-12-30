// Sunday-only decisions a person makes about a finding ("Covered outside Planning Center",
// "Not needed this Sunday", "Yes, that's expected"). Pure, apart from the small storage helpers
// at the end. A decision is never source evidence: it is shown as "Resolved by you" and is
// compared against each later check so a material change brings the finding back.
// Kept on this Mac only; the reason a person types is never sent anywhere.
import { isTimeZone, localDate } from "./church-time.js";
import type { ServingInterval } from "./coverage.js";
import { cardKeys, everyCard, plainKey, savedCard, settledKey, type Finding, type LeadTime, type SundayBrief } from "./sunday-brief.js";

export type DecisionChoice = "covered-outside" | "not-needed" | "lead-expected";
export type DecidableKind = "needs-people" | "lead-missing";
/** Which choices fit which finding. Incomplete checks, pending requests and check-ins can't be resolved this way. */
export const CHOICES: Record<DecidableKind, readonly DecisionChoice[]> = {
  "needs-people": ["covered-outside", "not-needed"],
  "lead-missing": ["lead-expected"],
};
export const REASON_MAX = 160;
const MAX_DECISIONS = 200, MAX_EARLIER = 20;

/** The source facts a decision was made against. Person ids only. */
export interface DecisionFacts { remaining?: number; confirmed?: string[]; suggestions?: string[]; pending_leads?: string[];
  /** `pending_leads` are those at the decided time alone; in decisions saved before, everyone waiting to lead the team. */
  timed?: true }
export interface EarlierDecision { choice: DecisionChoice; reason: string; decided_at: string }
export interface SundayDecision {
  key: string; kind: DecidableKind;
  /** What the decision was about, so it can still be described if the finding goes away. */
  subject: { team_id: string; name: string; interval: ServingInterval | null };
  choice: DecisionChoice; reason: string; decided_at: string;
  facts: DecisionFacts;
  earlier: EarlierDecision[];
  /** The plan's own date (`YYYY-MM-DD`, brief `plan.date`), so it is deleted 12 weeks after; none in decisions saved before. */
  sunday?: string;
}
export type Change =
  | { code: "need-up"; from: number; to: number }
  | { code: "confirmed-lost"; person_ids: string[] }
  | { code: "suggestions-changed"; added: string[]; removed: string[] }
  | { code: "lead-lost"; person_ids: string[] };
export interface DecidedItem { finding: Finding; state: "open" | "reopened" | "resolved"; decision: SundayDecision | null; changes: Change[] }
/** A decision whose finding is gone from the latest check, and what the source now says. */
export interface DecisionHistory {
  decision: SundayDecision;
  status: "source-confirmed" | "filled-pending" | "not-listed" | "couldnt-recheck";
  checked_at: string | null;
}
export interface DecidedBrief { items: DecidedItem[]; history: DecisionHistory[] }

const isDecidable = (kind: string): kind is DecidableKind => Object.hasOwn(CHOICES, kind);
const sorted = (ids: readonly string[] | undefined) => [...new Set(ids ?? [])].sort();

export function factsOf(finding: Finding): DecisionFacts {
  if (finding.kind === "needs-people") return {
    remaining: finding.remaining ?? 0, confirmed: sorted(finding.confirmed),
    suggestions: sorted(finding.people?.suggestions.map(p => p.person_id)),
  };
  if (finding.kind === "lead-missing") return { pending_leads: sorted(finding.pending_leads), timed: true };
  return {};
}

/** Record a decision for this Sunday only (`sunday`: the plan's date). Throws a plain message when it can't be recorded. */
export function decide(finding: Finding, choice: DecisionChoice, reason: string, at: string, previous?: SundayDecision | null, sunday?: string | null): SundayDecision {
  if (!isDecidable(finding.kind) || !finding.position || !CHOICES[finding.kind].includes(choice)) throw new Error("This can't be resolved that way.");
  const text = reason.trim().replace(/\s+/g, " ");
  if (!text) throw new Error("Add a short reason first.");
  if (text.length > REASON_MAX) throw new Error(`Keep the reason shorter (${REASON_MAX} characters at most).`);
  const earlier = previous && plainKey(previous.key) === plainKey(finding.key)
    ? [...previous.earlier, { choice: previous.choice, reason: previous.reason, decided_at: previous.decided_at }].slice(-MAX_EARLIER) : [];
  return {
    key: finding.key, kind: finding.kind,
    subject: { team_id: finding.position.team_id, name: finding.position.name, interval: finding.position.interval },
    choice, reason: text, decided_at: at, facts: factsOf(finding), earlier, ...(isDay(sunday) ? { sunday } : {}),
  };
}

/** Material differences only. Check times, row order, other positions and lower needs are not material. */
export function changesSince(before: DecisionFacts, now: DecisionFacts): Change[] {
  const lost = (a?: string[], b?: string[]) => (a ?? []).filter(x => !(b ?? []).includes(x));
  const changes: Change[] = [];
  if (before.remaining !== undefined && now.remaining !== undefined && now.remaining > before.remaining)
    changes.push({ code: "need-up", from: before.remaining, to: now.remaining });
  const confirmed = lost(before.confirmed, now.confirmed);
  if (confirmed.length) changes.push({ code: "confirmed-lost", person_ids: confirmed });
  if (before.suggestions && now.suggestions) {
    const added = lost(now.suggestions, before.suggestions), removed = lost(before.suggestions, now.suggestions);
    if (added.length || removed.length) changes.push({ code: "suggestions-changed", added, removed });
  }
  const leads = lost(before.pending_leads, now.pending_leads);
  if (leads.length) changes.push({ code: "lead-lost", person_ids: leads });
  return changes;
}

/** The same instant, or neither has one. */
const sameTime = (a: ServingInterval | null | undefined, b: ServingInterval | null | undefined) =>
  a && b ? Date.parse(a.starts_at) === Date.parse(b.starts_at) : !a && !b;
/** Whether what a saved decision says is so of this card: its kind, at its time. One made while the time wasn't known says none. */
const fits = (d: SundayDecision, kind: string, at: ServingInterval | null | undefined) => d.kind === kind && (!d.subject.interval || sameTime(d.subject.interval, at));
/**
 * The decision about a finding: one opening's, by its service, team, role (a lead is the team's) and time (Codex review 14,
 * #5), told apart among the cards alone, never a filled role (review 15, #6; sunday-brief.ts savedCard).
 * `couldBe`: whether a card can be the one it was made of. Where 0.18.1's key is another role's there too, filled now, the one
 * left open is taken for it only while it reads as it did when it was decided (review 17, #4).
 */
const couldBe = (brief: SundayBrief, d: SundayDecision) => {
  const mine = (k: string) => cardKeys(k).includes(d.key), is = (x: Finding) => fits(d, x.kind, x.position?.interval);
  const filled = d.kind === "needs-people" && new Set(rolesOf(brief, d).filter(mine)).size > 1 && everyCard(brief).filter(c => mine(c.key) && is(c)).length === 1;
  return (x: Finding) => is(x) && (!filled || !changesSince(d.facts, factsOf(x)).length && !changesSince(factsOf(x), d.facts).length);
};
/** Every role and lead there at a decision's time, by key, a filled one too. */
const rolesOf = (brief: SundayBrief, d: SundayDecision) =>
  [...brief.positions, ...(brief.leads ?? [])].flatMap(x => x.key && (!d.subject.interval || sameTime(x.interval, d.subject.interval)) ? [x.key] : []);
function decisionFor(brief: SundayBrief, f: Finding, decisions: readonly SundayDecision[]): SundayDecision | null {
  const theirs = decisions.filter(d => savedCard(everyCard(brief), d.key, couldBe(brief, d)) === f);
  return theirs.find(d => d.key === f.key) ?? theirs.at(-1) ?? null;
}

function historyOf(brief: SundayBrief, d: SundayDecision): DecisionHistory | null {
  const team = brief.positions.filter(p => p.team_id === d.subject.team_id);
  const sourceIncomplete = brief.stale || brief.sources.failed.some(f => f.collection === "needed_positions" || f.collection === "team_members");
  const entry = (status: DecisionHistory["status"]): DecisionHistory => ({ decision: d, status, checked_at: brief.checked_at });
  if (d.kind === "lead-missing") {
    // Its own time's lead, never another's (Codex review 14, #3; review 16); one that says no time is the team's.
    const own = (brief.leads ?? []).filter(l => plainKey(l.key) === plainKey(d.key) && (!d.subject.interval || sameTime(l.interval, d.subject.interval)));
    if (brief.leads ? own.length > 0 && own.every((l: LeadTime) => l.state === "covered") : team.some(p => p.lead === "confirmed")) return entry("source-confirmed");
    if (team.length && team.every(p => p.lead === "not-required")) return null; // the Church rule is off; nothing to show
    return entry(team.length || sourceIncomplete ? "couldnt-recheck" : "not-listed");
  }
  // (Planning Center's roles say no time, so its one of the name is meant; another system's, only at the decided time.)
  const named = team.filter(p => p.name === d.subject.name), at = named.filter(p => p.interval === undefined || !d.subject.interval || sameTime(p.interval, d.subject.interval));
  const position = at.find(p => p.key === d.key) ?? at.find(p => p.remaining !== 0) ?? at[0];
  if (!position) return entry(sourceIncomplete || named.length ? "couldnt-recheck" : "not-listed");
  if (position.remaining === 0) return entry(position.pending === 0 ? "source-confirmed" : "filled-pending");
  return entry("couldnt-recheck");
}

/** Lay the person's decisions over the latest check. */
export function applyDecisions(brief: SundayBrief, decisions: readonly SundayDecision[]): DecidedBrief {
  const seen = new Set<SundayDecision>();
  const items = brief.findings.map((finding): DecidedItem => {
    const decision = decisionFor(brief, finding, decisions);
    if (!decision) return { finding, state: "open", decision: null, changes: [] };
    seen.add(decision);
    // (A lead's decision saved before this update compares with everyone waiting to lead the team, as it was made.)
    const changes = changesSince(decision.facts, { ...factsOf(finding), ...(!decision.facts.timed && finding.was?.pending_leads ? { pending_leads: sorted(finding.was.pending_leads) } : {}) });
    return { finding, state: changes.length ? "reopened" : "resolved", decision, changes };
  });
  const history = decisions.filter(d => !seen.has(d)).flatMap(d => historyOf(brief, d) ?? []);
  return { items, history };
}

export function openCount(view: DecidedBrief) {
  const open = view.items.filter(i => i.state !== "resolved");
  return {
    decisions: open.filter(i => i.finding.tone === "decision").length,
    looks: open.filter(i => i.finding.tone === "look").length,
    resolved: view.items.length - open.length,
  };
}

/** The decisions as kept after this check, each under its card's own key (sunday-brief.ts settledKey); the same list when none changed. */
export function settleDecisions(brief: SundayBrief, decisions: SundayDecision[]): SundayDecision[] {
  const next = decisions.map(d => {
    const key = settledKey(brief, d.key, couldBe(brief, d), rolesOf(brief, d));
    return key === null || key === d.key ? d : { ...d, key };
  });
  return next.some((d, i) => d !== decisions[i]) ? next : decisions;
}

/** Every record but those of one card as it is now, whatever version kept them: none is left to take over from the one replaced or undone (Codex review 16, #9). */
const without = (list: readonly SundayDecision[], key: string, kind: string, at: ServingInterval | null | undefined) =>
  list.filter(x => !(cardKeys(key).includes(x.key) && fits(x, kind, at)));
/** One kept under the same key that the card no longer fits (its role moved to another time) goes too, its reasons with the new one (review 18, #1). */
export const withDecision = (list: readonly SundayDecision[], d: SundayDecision) => {
  const rest = without(list, d.key, d.kind, d.subject.interval), moved = rest.filter(x => x.key === d.key);
  const said = moved.flatMap(x => x.kind === d.kind ? [...x.earlier, { choice: x.choice, reason: x.reason, decided_at: x.decided_at }] : []);
  const more = said.filter((e, i) => ![...d.earlier, ...said.slice(0, i)].some(x => x.decided_at === e.decided_at && x.reason === e.reason));
  return [...rest.filter(x => x.key !== d.key), more.length ? { ...d, earlier: [...d.earlier, ...more].sort((a, b) => Date.parse(a.decided_at) - Date.parse(b.decided_at)).slice(-MAX_EARLIER) } : d];
};
/** `card`: the card it is taken off, which then comes back; without one, that record alone (a card no longer there). */
export const withoutDecision = (list: readonly SundayDecision[], key: string, card?: Finding) =>
  card ? without(list.filter(x => x.key !== key || !fits(x, card.kind, card.position?.interval)), card.key, card.kind, card.position?.interval) : list.filter(x => x.key !== key);

const listOf = (ids: string[], nameOf: (id: string) => string) => {
  const names = ids.map(nameOf);
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
};
/** Plain description of what changed. Names come from the caller, on this Mac. */
export function changeText(change: Change, nameOf: (id: string) => string): string {
  switch (change.code) {
    case "need-up":
      return `Planning Center now shows ${change.to} remaining ${change.to === 1 ? "request" : "requests"}; it was ${change.from} when you decided.`;
    case "confirmed-lost":
      return `${listOf(change.person_ids, nameOf)} ${change.person_ids.length === 1 ? "is" : "are"} no longer confirmed in Planning Center.`;
    case "lead-lost":
      return `${listOf(change.person_ids, nameOf)} no longer ${change.person_ids.length === 1 ? "has" : "have"} a pending request to lead.`;
    case "suggestions-changed": {
      const parts = [
        ...(change.added.length ? [`${listOf(change.added, nameOf)} could now help, with no overlap found`] : []),
        ...(change.removed.length ? [`${listOf(change.removed, nameOf)} ${change.removed.length === 1 ? "is" : "are"} no longer clear for this time`] : []),
      ];
      return `Who could help changed: ${parts.join("; ")}.`;
    }
  }
}

// Local storage, per organization and Sunday. Any failure just means no saved decisions.
export interface KeyValueStore { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** A live check and a saved recording of the same Sunday share decisions; the fictional example never mixes with church data. */
export const DECISIONS_PREFIX = "ozzie.sunday-decisions.v1:";
export function decisionsStorageKey(mode: SundayBrief["mode"], organization: string, plan_id: string): string {
  return `${DECISIONS_PREFIX}${JSON.stringify([mode === "fictional" ? "fictional" : "church", organization, plan_id])}`;
}

const isString = (v: unknown, max: number, min = 0): v is string => typeof v === "string" && v.length >= min && v.length <= max;
const isIds = (v: unknown) => v === undefined || (Array.isArray(v) && v.length <= 500 && v.every(x => isString(x, 64, 1)));
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function isInterval(v: unknown): boolean {
  return v === null || (isRecord(v) && isString(v.starts_at, 40) && isString(v.ends_at, 40));
}
function isEarlier(v: unknown, kind: DecidableKind): boolean {
  return isRecord(v) && CHOICES[kind].includes(v.choice as DecisionChoice) && isString(v.reason, REASON_MAX, 1) && isString(v.decided_at, 40, 1);
}
function isDecision(v: unknown): v is SundayDecision {
  if (!isRecord(v) || !isString(v.key, 600, 1) || typeof v.kind !== "string" || !isDecidable(v.kind)) return false;
  const kind = v.kind;
  const s = v.subject, f = v.facts;
  return CHOICES[kind].includes(v.choice as DecisionChoice) && isString(v.reason, REASON_MAX, 1) && isString(v.decided_at, 40, 1) &&
    isRecord(s) && isString(s.team_id, 64, 1) && isString(s.name, 300) && isInterval(s.interval) &&
    isRecord(f) && (f.remaining === undefined || (typeof f.remaining === "number" && Number.isSafeInteger(f.remaining) && f.remaining >= 0)) &&
    isIds(f.confirmed) && isIds(f.suggestions) && isIds(f.pending_leads) &&
    Array.isArray(v.earlier) && v.earlier.length <= MAX_EARLIER && v.earlier.every(e => isEarlier(e, kind));
}

export function loadDecisions(store: KeyValueStore | null | undefined, key: string): SundayDecision[] {
  try {
    const raw = store?.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isDecision).slice(-MAX_DECISIONS) : [];
  } catch { return []; }
}

/** How many Sundays back a plan's decisions are kept (owner decision 2026-12-05, issue 84): Keeping watch's window too. */
export const KEEP_SUNDAYS = 12;
const DAY_MS = 86_400_000;
/** A real calendar date as `YYYY-MM-DD`: never throws, and "2026-13-01" or "2026-02-30" isn't one. */
function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const at = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === v;
}
/**
 * The date of `at` in the church's zone. When the zone isn't known, the date that keeps longer: for today the earliest
 * date anywhere (UTC-12), for a serving time the latest (UTC+14), so nothing is deleted before its 12 weeks are up.
 */
const churchDate = (at: number, zone: string | null, unknown: "Etc/GMT+12" | "Etc/GMT-14") => localDate(at, zone ?? unknown);
/** The Sunday a stored decision was for: the plan's date saved with it, else the date of its role's serving time; null when neither tells. */
function sundayOf(v: unknown, zone: string | null): string | null {
  if (!isRecord(v)) return null;
  if (isDay(v.sunday)) return v.sunday;
  const interval = isRecord(v.subject) && isRecord(v.subject.interval) ? v.subject.interval : null;
  const at = typeof interval?.starts_at === "string" ? Date.parse(interval.starts_at) : NaN;
  return Number.isFinite(at) ? churchDate(at, zone, "Etc/GMT-14") : null;
}
/** Planning Center's own decisions, kept per plan: never the example's, nor another system's, kept per service. */
function planOf(key: string): boolean {
  if (!key.startsWith(DECISIONS_PREFIX)) return false;
  try {
    const parts: unknown = JSON.parse(key.slice(DECISIONS_PREFIX.length));
    return Array.isArray(parts) && parts.length === 3 && parts[0] === "church" && typeof parts[1] === "string" && /^[1-9]\d{0,31}$/.test(parts[1])
      && typeof parts[2] === "string" && parts[2].length > 0;
  } catch { return false; }
}
/**
 * The stored keys of plans whose Sunday is more than KEEP_SUNDAYS weeks before `now` (by dates, in the church's `zone`
 * when known): its decisions are deleted. A plan's Sunday is the latest any of its decisions tells; one nothing tells,
 * or that can't be read, is kept, and so is every plan in `keep` (still watched, or its saved check on screen),
 * whatever its date.
 */
export function expiredDecisionKeys(entries: Iterable<readonly [string, string | null]>, now: string, keep: ReadonlySet<string> = new Set(), zone: string | null = null): string[] {
  const at = Date.parse(now);
  if (!Number.isFinite(at)) return [];
  const church = isTimeZone(zone) ? zone : null;
  const cutoff = new Date(Date.parse(churchDate(at, church, "Etc/GMT+12")) - KEEP_SUNDAYS * 7 * DAY_MS).toISOString().slice(0, 10);
  const expired: string[] = [];
  for (const [key, raw] of entries) {
    if (raw === null || keep.has(key) || !planOf(key)) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { continue; }
    const days = Array.isArray(parsed) ? parsed.flatMap(d => sundayOf(d, church) ?? []).sort() : [];
    const sunday = days.at(-1);
    if (sunday && sunday < cutoff) expired.push(key);
  }
  return expired;
}

export function saveDecisions(store: KeyValueStore | null | undefined, key: string, decisions: readonly SundayDecision[]): boolean {
  try {
    if (!store) return false;
    store.setItem(key, JSON.stringify(decisions.slice(-MAX_DECISIONS)));
    return true;
  } catch { return false; }
}

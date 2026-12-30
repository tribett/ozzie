// Keeping watch's comparison of a finished check with what it kept of earlier ones, and its notice decision, pure: given
// what the store holds and the check's findings (check-digest.ts), it says what to keep now, what changed and what that
// means for a notice. The page's controller (proactive.ts) runs it after each check and does the rest (the notice
// itself, Keep services covered, its timers); a check while Ozzie is closed (docs/planning/mobile-checks-while-closed.md
// 2.1, slice 3) runs the very same code, bundled (engine/closed-run.ts), so the two can never decide differently. No page,
// storage, network or clock: the time comes in as `now`.
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import { plainKey, type Finding } from "../../../core/src/sunday-brief.js";
import { changeStillHolds, compareSundayCheck, DEFAULT_URGENT_WITHIN_HOURS, type SundayChange, type SundayCheckMemory, type SundayCheckRecord } from "../../../core/src/sunday-changes.js";
import {
  DEFAULT_QUIET_HOURS, DEFAULT_SCHEDULE, holdNotice, noticeDecision, parseClock, settledQuietHours, type QuietHours, type RunTrigger, type ScheduleState,
} from "../../../core/src/schedule.js";
import { changeFindingKind, feedbackOf, foundOf, rightAwayChanges, routeChanges } from "../../../core/src/finding-feedback.js";
import { localDate } from "../../../core/src/church-time.js";
import { shownPrint, type CheckDigest } from "./check-digest.js";
import { noticeDayOf } from "./day-phrases.js";
import type { NoticeDay } from "./onboarding-bridge.js";
import type { CheckFound } from "./ledger-words.js";

/** Where a controller keeps its state. Preferences are the person's own, shared by every controller. */
export interface ProactiveKeys { prefs: string; schedule: string; history: string; memory: string; seen: string; everything: string }
/** Planning Center's keys (the church systems' are proactive.ts SYSTEM_KEYS). */
export const PC_KEYS: ProactiveKeys = {
  prefs: "ozzie.proactive.prefs.v1", schedule: "ozzie.proactive.schedule.v1", history: "ozzie.proactive.history.v1", memory: "ozzie.proactive.sundays.v1", seen: "ozzie.proactive.seen.v1",
  everything: "ozzie.proactive.everything.v1",
};
/**
 * What a check while Ozzie is closed found changed for Keep services covered, waiting for the page (2.1): handed over
 * the next time the page's own check runs, exactly once (proactive.ts). Ids only, as What changed keeps them.
 */
export const WAITING_KEY = "ozzie.proactive.waiting.v1";
/** At most this many waiting hand-offs are kept (newest first); a phone that isn't opened for days drops the oldest. */
const WAITING_KEPT = 20;

export interface KeyValueStore {
  get(key: string): string | null; set(key: string, value: string): void;
  /** A read that throws when the store can't be read just now (get answers null then); none: always readable. */
  strictGet?(key: string): string | null;
}

/** Per-person preferences on this device. The urgency window is a Church rule. */
export interface ProactivePrefs {
  intervalMinutes: number; runOnLaunch: boolean;
  quietStart: string; quietEnd: string; urgentDuringQuiet: boolean;
  urgentWithinHours: number;
}
export const DEFAULT_PREFS: ProactivePrefs = {
  intervalMinutes: DEFAULT_SCHEDULE.intervalMinutes, runOnLaunch: DEFAULT_SCHEDULE.runOnLaunch,
  quietStart: DEFAULT_QUIET_HOURS.start, quietEnd: DEFAULT_QUIET_HOURS.end, urgentDuringQuiet: false,
  urgentWithinHours: DEFAULT_URGENT_WITHIN_HOURS,
};

/** What the page lists. Name-free: changes carry person ids; names are resolved only at render. */
export interface HistoryEntry {
  at: string;
  kind: "first-check" | "changes" | "missed" | "failed" | "interrupted";
  trigger?: RunTrigger;
  plan_id?: string; plan_dates?: string | null;
  changes?: SundayChange[];
  /**
   * What happened to the notice for this entry. "in-app": a person was already looking. "briefing": every
   * change that got worse is a kind the person's Church rules keep for the briefing. "handed": waiting on
   * Keep Sunday covered's run; "responsibility": that run decided the notice, so this check sent none.
   */
  notice?: "sent" | "held" | "sent-later" | "in-app" | "unavailable" | "briefing" | "handed" | "responsibility" | "none";
  scheduled_for?: string;
  problem?: string;
  /** With a held notice: the last local date of the plan it is about, past which it is no longer told (proactive.ts, issue 229). */
  last_day?: { date: string; zone: string };
  /** The church it is about (CheckDigest `owner`): shown, counted and told only while Ozzie uses that one (Codex review 18, C1). */
  church?: string;
  /** Not seen when the list was opened for another church (proactive.ts markSeen): new again once its own is back. */
  unseen?: true;
}
/** How many entries are kept of each church. */
export const HISTORY_LIMIT = 20;

export function readJson<T>(store: KeyValueStore, key: string): T | null {
  try { const raw = store.get(key); return raw ? JSON.parse(raw) as T : null; } catch { return null; }
}
export function cleanPrefs(raw: Partial<ProactivePrefs> | null): ProactivePrefs {
  const int = (v: unknown, min: number, max: number, fallback: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? v as number : fallback;
  const clock = (v: unknown, fallback: string) => typeof v === "string" && parseClock(v) !== null ? v : fallback;
  return {
    intervalMinutes: int(raw?.intervalMinutes, 15, 24 * 60, DEFAULT_PREFS.intervalMinutes),
    runOnLaunch: typeof raw?.runOnLaunch === "boolean" ? raw.runOnLaunch : DEFAULT_PREFS.runOnLaunch,
    quietStart: clock(raw?.quietStart, DEFAULT_PREFS.quietStart), quietEnd: clock(raw?.quietEnd, DEFAULT_PREFS.quietEnd),
    urgentDuringQuiet: raw?.urgentDuringQuiet === true,
    urgentWithinHours: int(raw?.urgentWithinHours, 1, 7 * 24, DEFAULT_PREFS.urgentWithinHours),
  };
}
/** Saved preferences carry this once the settled defaults (owner decision, October 26) have been applied to them. */
const SETTLED = 1;
/**
 * Saved preferences, with quiet hours moved to the settled default (9:00 PM to 7:00 AM) only when they
 * still equal the earlier default and haven't been settled before. A person's own choice is never changed.
 */
export function loadPrefs(store: KeyValueStore, key = PC_KEYS.prefs): ProactivePrefs {
  const raw = readJson<Partial<ProactivePrefs> & { settled?: number }>(store, key);
  const prefs = cleanPrefs(raw);
  if (!raw || raw.settled === SETTLED) return prefs;
  const quiet = settledQuietHours({ start: prefs.quietStart, end: prefs.quietEnd });
  const settled = { ...prefs, quietStart: quiet.start, quietEnd: quiet.end };
  savePrefs(store, settled, key);
  return settled;
}
export const savePrefs = (store: KeyValueStore, prefs: ProactivePrefs, key = PC_KEYS.prefs) => store.set(key, JSON.stringify({ ...prefs, settled: SETTLED }));
export const validSchedule = (s: ScheduleState | null): s is ScheduleState =>
  s !== null && typeof s === "object" && s.version === 1 && typeof s.paused === "boolean" && typeof s.failures === "number";
export const scheduleText = (schedule: ScheduleState) => JSON.stringify(schedule);
export const historyText = (entries: readonly HistoryEntry[]) => JSON.stringify({ version: 1, entries });
/** The churches the Sundays kept are of. */
const churchesIn = (sundays: Record<string, SundayCheckMemory>, planId?: string) =>
  [...new Set(Object.values(sundays).filter(m => planId === undefined || m.latest.plan_id === planId).map(m => m.latest.organization))];
/**
 * What changed as kept. An entry version 0.18.1 kept says no church: it is of the one whose Sunday it names, or, naming none,
 * of the only one whose Sundays are kept (`sundays`). One that can't be told is dropped, never shown for a church it may not be of. (With no `sundays`: as kept.)
 */
export const readHistory = (store: KeyValueStore, key: string, sundays?: Record<string, SundayCheckMemory>): HistoryEntry[] =>
  (readJson<{ version: 1; entries: HistoryEntry[] }>(store, key)?.entries ?? []).flatMap(e => {
    if (e.church || !sundays) return [e];
    const of = churchesIn(sundays, e.plan_id);
    return of.length === 1 ? [{ ...e, church: of[0]! }] : [];
  });
/** `entry` first in What changed, with the newest of every church. */
export function withEntry(entry: HistoryEntry, history: readonly HistoryEntry[]): HistoryEntry[] {
  const n = new Map<string | undefined, number>();
  return [entry, ...history].filter(e => { const had = n.get(e.church) ?? 0; n.set(e.church, had + 1); return had < HISTORY_LIMIT; });
}
const NOTHING_RUN = { held: null, failures: 0, last_run: null } as const;
/** The schedule as kept: one version 0.18.1 kept says no church, and what it says of a check is kept only when one church's Sundays are. */
export function keptSchedule(schedule: ScheduleState, sundays: Record<string, SundayCheckMemory>): ScheduleState {
  const all = schedule.church === undefined ? churchesIn(sundays) : [];
  return all.length === 1 ? { ...schedule, church: all[0]! } : all.length ? { ...schedule, ...NOTHING_RUN } : schedule;
}
/**
 * The schedule and What changed once Ozzie uses `church`: how another one's last check went, its failures and the notice held
 * about it are none of this one's, and nothing about it is told any more. Its entries stay, for when it is back.
 */
export function forChurch(schedule: ScheduleState, history: HistoryEntry[], church: string | undefined): { schedule: ScheduleState; history: HistoryEntry[] } {
  if (!church || schedule.church === church) return { schedule, history };
  return { schedule: { ...schedule, ...(schedule.church === undefined ? {} : NOTHING_RUN), church },
    history: history.map(e => e.church !== church && (e.notice === "held" || e.notice === "handed") ? { ...e, notice: "none" } : e) };
}

export const keyOf = (organization: string, planId: string) => `${organization}:${planId}`;
/** Days whose room clashes are kept (KeptChecks `roomsOfDay`): a few weeks of every watched service's days. */
const DAYS_KEPT = 24;
/** Each watched service's newest checks (up to four services, watched-services.ts MAX_WATCHED). */
const SUNDAYS_KEPT = 12;
const sameKeys = (a: readonly string[], b: readonly string[]) => { const before = new Set(a), now = new Set(b); return before.size === now.size && [...now].every(k => before.has(k)); };
/** Two checks' name-free facts (each role, lead and who is scheduled and how), apart from when each finished. */
const sameFacts = (a: SundayCheckRecord, b: SundayCheckRecord) => JSON.stringify({ ...a, completed_at: "" }) === JSON.stringify({ ...b, completed_at: "" });
/** A room overlap's kept key (stableFindingKey of its finding id, operations-findings `["room", …]`). */
const isRoomKey = (k: string) => k.startsWith('["room",');
/** A kept key of a room overlap, a follow-up or a group meeting: none in what was kept of a check compared without them. */
const isOpsKey = (k: string) => isRoomKey(k) || k.startsWith('["follow-up",') || k.startsWith("group:");
/** The Sunday the newest kept check was of. */
export const newestOf = (sundays: Record<string, SundayCheckMemory>) =>
  Object.entries(sundays).sort(([, a], [, b]) => b.latest.completed_at.localeCompare(a.latest.completed_at, "en"))[0]?.[0] ?? null;

/** What Keeping watch keeps of earlier checks (its memory key), as the page reads it. */
export interface KeptChecks {
  sundays: Record<string, SundayCheckMemory>;
  /** The finding keys (ids only) the newest check of each Sunday showed, so a kind told right away is told when it is new. */
  foundBy: Record<string, string[]>;
  /** The print (shownPrint) of what the newest check of each Sunday showed, so a check can say it found nothing new. */
  printBy: Record<string, string>;
  /**
   * The services (owner:plan) the last round read, one check of each watched service: a check can find "nothing new" only
   * when its service was read in the round before (with one service, the check right before was of it, as always).
   * Unknown (a Mac that kept none): the newest check kept, as before.
   */
  lastRound: string[];
  /**
   * With more than one service watched: each church-local day's room clashes as the service showing that day's rooms
   * (services-merge.ts roomsHolders) last showed them in a full read, by `<church>\u0000<YYYY-MM-DD>`, so a clash a day's
   * rooms carried from one service to another is never told as new, across a restart too. Kept with the memory as an
   * optional `days` field (older versions ignore it): ids only, the room-overlap keys foundOf keeps, never a name.
   */
  roomsOfDay: Record<string, string[]>;
}
/** The memory key's value as the page reads it: a record of another shape is dropped (its next check is a fresh baseline). */
export function keptChecks(store: KeyValueStore, key: string): KeptChecks {
  const remembered = readJson<{ version: 1; sundays: Record<string, SundayCheckMemory>; found?: Record<string, string[]>; prints?: Record<string, string>; round?: unknown;
    days?: unknown }>(store, key);
  const sundays = Object.fromEntries(Object.entries(remembered?.sundays ?? {})
    .filter(([, m]) => m?.latest?.version === 2 && m?.known?.version === 2));
  return {
    sundays,
    foundBy: Object.fromEntries(Object.entries(remembered?.found ?? {})
      .filter(([k, keys]) => Object.hasOwn(sundays, k) && Array.isArray(keys) && keys.every(x => typeof x === "string"))),
    printBy: Object.fromEntries(Object.entries(remembered?.prints ?? {})
      .filter(([k, p]) => Object.hasOwn(sundays, k) && typeof p === "string")),
    lastRound: Array.isArray(remembered?.round) ? remembered.round.filter((k): k is string => typeof k === "string" && Object.hasOwn(sundays, k)) : [],
    roomsOfDay: Object.fromEntries(Object.entries(remembered?.days && typeof remembered.days === "object" ? remembered.days as Record<string, unknown> : {})
      .filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every(k => typeof k === "string" && isRoomKey(k))).slice(-DAYS_KEPT)),
  };
}
/** The memory key's value, as the page writes it. */
export const keptText = (k: KeptChecks) => JSON.stringify({ version: 1, sundays: k.sundays, found: k.foundBy, prints: k.printBy, round: k.lastRound,
  ...(Object.keys(k.roomsOfDay).length ? { days: k.roomsOfDay } : {}) });

/** How a check is compared: the church's rules for it, and where it stands among the services watched. */
export interface CompareContext {
  rules: SundayRules;
  /** One of the other services watched (ProactiveContext `also`), read after the first in the same round. */
  also: boolean;
  /** Whether this check shows its day's rooms (ProactiveContext `holdsRooms`). */
  holds: boolean;
  /** More than one service is watched (ProactiveContext `also` not empty). */
  several: boolean;
  urgentWithinHours: number;
  trigger: RunTrigger;
  /** Whether the check read its rooms in full (operations-capture.ts roomsReadComplete), asked only when it matters. */
  roomsComplete: () => boolean;
}
/** What a notice for a check is about: whether something got worse, is urgent, and whether only background checks brought it. */
export interface NoticeFound { worse: boolean; urgent: boolean; macOnly: boolean }
/** One check compared (compareCheck). */
export interface Compared {
  /** What to keep now; `lastRound` is the round's own (the caller sets it when the round ends). */
  kept: KeptChecks;
  /** The service's key (owner:plan), for the round. */
  key: string;
  /** The real day of the plan this check read, for the notice. */
  day: NoticeDay;
  about: { trigger: RunTrigger; plan_id: string; plan_dates: string | null };
  /** The first check of this Sunday: a baseline, compared with nothing. */
  first: boolean;
  /** What What happened may fold (harness-words.ts CheckFound), or null when that isn't known. */
  outcome: CheckFound | null;
  /** The changes What changed lists (what the person asked Ozzie to stop flagging left out). None: no entry. */
  listed: SundayChange[];
  found: NoticeFound;
  /** The Sunday's own changes Keep services covered is handed (never a new finding told right away). */
  sunday: SundayChange[];
  /** Whether those are handed over (proactive.ts onChanges): the first service's, not a check someone asked for, no new finding told right away. */
  hand: boolean;
  /** Changes kept for the briefing by the person's Church rules. */
  briefing: boolean;
}

/** The finding kind of a background check (core/src/kids-rules.ts). */
export const BACKGROUND_CHECK: Finding["kind"] = "background-check";
/**
 * Whether a notice stays on this Mac: every finding that brought it is a background check. `kinds`: the finding kind
 * of each thing that brought it; null for one that isn't a finding of a known kind. A mix, or nothing known, goes to
 * the phone as before (the line carries no fact).
 */
export const thisMacOnly = (kinds: readonly (string | null | undefined)[]): boolean => kinds.length > 0 && kinds.every(k => k === BACKGROUND_CHECK);
/** Whether the notice for these changes stays on this Mac: every one is about a background check. Kinds only. */
export const macOnlyFor = (changes: readonly SundayChange[]) => thisMacOnly(changes.map(c => c.finding?.kind ?? changeFindingKind(c.kind)));

/**
 * Compare a finished check with what was last known for its Sunday. Throws only as its parts do (the page treats the
 * comparison as best effort). `digest`: the check's findings, never null here.
 */
export function compareCheck(kept: KeptChecks, digest: CheckDigest, ctx: CompareContext, now: string): Compared {
  const { record, brief, ops } = digest;
  const rules = ctx.rules;
  const { sundays: before, foundBy: foundBefore, printBy: printsBefore, lastRound, roomsOfDay: daysBefore } = kept;
  const key = keyOf(digest.owner, digest.plan_id);
  const prior = before[key] ?? null;
  const follows = lastRound.length ? lastRound.includes(key) : newestOf(before) === key;
  const { changes, memory } = compareSundayCheck(prior, record, { now, urgentWithinHours: ctx.urgentWithinHours });
  // Every finding this check shows, kids teams, rooms and follow-ups included, with what the last check of this Sunday showed.
  const entries = feedbackOf(rules);
  const day = noticeDayOf(brief.day);
  // (A card by its role or team alone, as its lines are: whichever service or role of that name it is, Services and Today say.)
  const shown = foundOf(brief, ops).map(f => ({ ...f, key: plainKey(f.key) })), print = shownPrint(brief, ops);
  let was = prior ? foundBefore[key] ?? null : null;
  let printWas = prior ? printsBefore[key] ?? null : null;
  // Another service's first check since its own rooms and group meetings were compared (0.7.0): what was kept of it was
  // compared without them, and showed exactly what this check shows apart from them. They are kept as what it showed,
  // never told as new; a service watched for the first time is a baseline anyway, and anything new after this is told.
  if (ctx.also && was !== null && printWas !== null && !was.some(isOpsKey) && print !== printWas && printWas === shownPrint(brief, null)) {
    was = [...was, ...shown.filter(f => f.kind === "room-overlap" || f.kind === "group-meeting").map(f => f.key)];
    printWas = print;
  }
  // A day's room clash already shown by the service showing that day's rooms before is never new here: a day's rooms move
  // to another service on that day when one's read fails or goes out of date (services-merge.ts roomsHolders). The day is
  // the plan's church-local date, as roomsHolders keys it. What that day last showed (`days`), or, before anything was
  // kept for it, what each same-day service's kept check showed.
  const date = brief.plan.date, zone = brief.time_zone;
  const dayKey = ctx.several && date ? `${record.organization}\u0000${date}` : null;
  const sameDay = (m: SundayCheckMemory) => m.latest.organization === record.organization && m.latest.plan_starts_at !== null && zone !== null
    && localDate(m.latest.plan_starts_at, zone) === date;
  const dayRooms = dayKey === null ? [] : Object.hasOwn(daysBefore, dayKey) ? daysBefore[dayKey]!
    : Object.entries(before).filter(([k, m]) => k !== key && sameDay(m)).flatMap(([k]) => (foundBefore[k] ?? []).filter(isRoomKey));
  let roomsOfDay = daysBefore;
  // Kept only from the check showing the day's rooms, and only from a full read of them.
  if (dayKey !== null && ctx.holds && ops && !ops.stale && ctx.roomsComplete()) {
    roomsOfDay = Object.fromEntries([...Object.entries(daysBefore).filter(([k]) => k !== dayKey), [dayKey, shown.filter(f => f.kind === "room-overlap").map(f => f.key)]]
      .slice(-DAYS_KEPT));
  }
  const sundays = Object.fromEntries([...Object.entries({ ...before, [key]: memory })]
    .sort(([, a], [, b]) => b.latest.completed_at.localeCompare(a.latest.completed_at, "en")).slice(0, SUNDAYS_KEPT));
  const foundBy = Object.fromEntries(Object.keys(sundays).flatMap(k => k === key ? [[k, shown.map(f => f.key)]] : foundBefore[k] ? [[k, foundBefore[k]]] : []));
  const printBy = Object.fromEntries(Object.keys(sundays).flatMap(k => k === key ? [[k, print]] : printsBefore[k] ? [[k, printsBefore[k]]] : []));
  const about = { trigger: ctx.trigger, plan_id: digest.plan_id, plan_dates: record.plan_dates };
  const base = { kept: { sundays, foundBy, printBy, lastRound, roomsOfDay }, key, day, about };
  if (!prior) return { ...base, first: true, outcome: null, ...NONE };
  // The memory above is kept whatever happens below, as it always was: a comparison that throws tells nothing, and the
  // next check is compared with this one.
  try {
    return { ...base, ...told(changes, shown, was, printWas, print, dayRooms, follows, prior, digest, entries, ctx) };
  } catch {
    return { ...base, first: false, outcome: null, ...NONE };
  }
}
/** Nothing to tell. */
const NONE = { listed: [], found: { worse: false, urgent: false, macOnly: false }, sunday: [], hand: false, briefing: false };
/** What `compareCheck` tells of a check with one before it: what changed, routed by the person's Church rules. */
function told(changes: SundayChange[], shown: ReturnType<typeof foundOf>, was: string[] | null, printWas: string | null, print: string, dayRooms: string[],
  follows: boolean, prior: SundayCheckMemory, digest: CheckDigest, entries: ReturnType<typeof feedbackOf>, ctx: CompareContext) {
  const { record } = digest;
  // The person's Church rules on notices: kinds kept for the briefing, kinds told right away (a kind the Sunday
  // comparison doesn't follow is told when this check newly finds one), and what they asked Ozzie to stop
  // flagging (left out here altogether, as they are on the Sunday page).
  const all = [...changes, ...rightAwayChanges(shown, was && dayRooms.length ? [...was, ...dayRooms] : was, entries)];
  // What What happened may fold. Nothing new only when every read completed, the check right before this one was of
  // this service, nothing changed (not even what the person asked Ozzie to stop flagging), and this check shows exactly
  // what that one did: the same facts of each role and who is scheduled, and the same findings saying the same. Unsure is null.
  const differs = all.length > 0 || (was !== null && !sameKeys(was, shown.map(f => f.key))) || (printWas !== null && printWas !== print)
    || !sameFacts(prior.latest, record);
  const outcome: CheckFound | null = differs ? "changes"
    : follows && was !== null && printWas !== null && digest.complete ? "nothing-new" : null;
  const routed = routeChanges(all, entries);
  const listed = all.filter(c => !routed.stopped.includes(c));
  if (!listed.length) return { first: false, outcome, ...NONE };
  const found = { worse: routed.notify.length > 0, urgent: routed.urgent, macOnly: macOnlyFor(routed.notify) };
  // Keep Sunday covered is handed the Sunday's own changes. A new finding told right away is this check's notice
  // to send, so then nothing is handed over and one notice goes out.
  const own = routed.notify.some(c => c.kind === "finding-new");
  const sunday = listed.filter(c => c.kind !== "finding-new");
  // Keep services covered runs over the first service's check: the other services' changes bring their own notice.
  const hand = !ctx.also && ctx.trigger !== "manual" && !own && sunday.length > 0;
  return { first: false, outcome, listed, found, sunday, hand, briefing: routed.briefing.length > 0 };
}

/** A notice's decision in a round: send it, it already went this round, hold it for quiet hours, or none. */
export type NoticeStep = "send" | "sent" | "hold" | "none";
/**
 * Send the notice now, or hold it for quiet hours (unless the person let urgent ones through). A round of checks sends one
 * notice: a second service with something worse in the same round is told by the notice already sent (unless that one
 * stayed on this device and this one may go further). `roundSent`: the round's notice, once one went.
 */
export function noticeStep(found: NoticeFound, prefs: { quiet: QuietHours; urgentDuringQuiet: boolean }, now: string, timeZone: string,
  roundSent: { macOnly: boolean } | null, oncePerRound = true): NoticeStep {
  const decision = noticeDecision(found, prefs, now, timeZone);
  if (decision === "send" && oncePerRound && roundSent && (!roundSent.macOnly || found.macOnly)) return "sent";
  return decision;
}
/** A held notice for `found`: several held notices become one. */
export const holdFor = (schedule: ScheduleState, now: string, found: NoticeFound) => holdNotice(schedule, now, found.urgent);

/**
 * A held entry still worth its notice once quiet hours end (owner decision: a held notice is rechecked for
 * relevance before it goes out). Rechecked against the newest kept check of the same Sunday, with no new
 * Planning Center read: a change reversed meanwhile (a decline restored, the extra request gone) no longer
 * counts, and neither does one the person's Church rules now keep out of notices. With no kept check of
 * that Sunday to recheck against, its changes stand as they were found. Returns the changes that still bring it
 * (none: no notice needed). `owner`: the church watched, when known. `over`: the last day of the plan it is about has gone
 * by, so only the church's own follow-ups, which are no service's, are still told (issue 229).
 */
export function stillNotifying(entry: HistoryEntry, kept: Pick<KeptChecks, "sundays" | "foundBy">, rules: SundayRules | undefined, owner: string | undefined, over = false): SundayChange[] {
  // (Another church's than the one watched: never told now, whatever it says.)
  if (owner && entry.church && entry.church !== owner) return [];
  const { sundays, foundBy } = kept;
  const own = owner && entry.plan_id ? keyOf(owner, entry.plan_id) : undefined;
  const key = own && sundays[own] ? own : Object.keys(sundays).find(k => sundays[k]!.latest.plan_id === entry.plan_id);
  const memory = key ? sundays[key] : undefined;
  const holding = (entry.changes ?? []).filter(c => !memory || changeStillHolds(c, memory, foundBy[key!] ?? null));
  const still = routeChanges(holding, feedbackOf(rules ?? {})).notify;
  return over ? still.filter(ofChurch) : still;
}
/** A change of the church's own follow-ups, which are no service's. */
export const ofChurch = (c: SundayChange) => c.finding?.kind === "unowned-overdue";

/** What a check while Ozzie is closed left for Keep services covered (WAITING_KEY): handed over once, by the page. */
export interface WaitingChanges {
  at: string;
  plan_id: string;
  changes: SundayChange[];
  /** The closed run decided a notice for them (sent it, or held it for quiet hours): the job sends none of its own. */
  told: boolean;
  /** The church they are of: handed over only while Ozzie uses it. None from an earlier version, which goes by its plan. */
  church?: string;
}
/** The church some waiting changes are of: as they say, else the one whose Sunday they are about; null when that can't be told. */
export const waitingChurch = (w: WaitingChanges, sundays: Record<string, SundayCheckMemory>): string | null => {
  const of = churchesIn(sundays, w.plan_id);
  return w.church ?? (of.length === 1 ? of[0]! : null);
};
/** The waiting hand-offs as kept, oldest first; anything of another shape is dropped. */
export function waitingOf(store: KeyValueStore): WaitingChanges[] {
  const raw = readJson<{ version?: unknown; entries?: unknown }>(store, WAITING_KEY);
  if (!raw || raw.version !== 1 || !Array.isArray(raw.entries)) return [];
  return raw.entries.filter((e): e is WaitingChanges => e !== null && typeof e === "object" && typeof (e as WaitingChanges).at === "string"
    && typeof (e as WaitingChanges).plan_id === "string" && Array.isArray((e as WaitingChanges).changes) && typeof (e as WaitingChanges).told === "boolean");
}
export const waitingText = (entries: readonly WaitingChanges[]) => JSON.stringify({ version: 1, entries: entries.slice(-WAITING_KEPT) });

/** A capture's reads as a check while Ozzie is closed sees them: one cut short by its time limit (2.1 step 4). */
export const ranOutOfTime = (capture: Pick<SundayCapture, "reads">) => capture.reads.some(r => r.outcome === "timeout");

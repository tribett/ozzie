import { invoke } from "@tauri-apps/api/core";
import { connection, type ConnectionStatus } from "./connection.js";
import { sundayProblem, sundaySource, type Settings } from "./sunday-source.js";
import { desktopRecorder } from "./harness-bridge.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import type { SundayChange, SundayCheckRecord } from "../../../core/src/sunday-changes.js";
import {
  finishRun, holdNotice, inQuietHours, launchSchedule, newSchedule,
  pauseSchedule, phoneLaunchSchedule, phoneTickSchedule, releaseHeld, rescheduleFor, resumeSchedule, startManual, tickSchedule,
  type RunTrigger, type ScheduleState,
} from "../../../core/src/schedule.js";
import { feedbackOf, routeChanges, type RoutedChanges } from "../../../core/src/finding-feedback.js";
import { checkDigest, type CheckDigest } from "./check-digest.js";
import { roomsReadComplete, type OperationsOptions } from "../../../core/src/operations-capture.js";
import type { NoticeOptions } from "./phone-notice.js";
import { withFormsOn } from "../../../core/src/church-reads/rules.js";
import {
  cleanPrefs, compareCheck, forChurch, historyText, keptChecks, keptSchedule, keyOf, keptText, loadPrefs, macOnlyFor, noticeStep, PC_KEYS, readHistory, readJson, savePrefs,
  scheduleText, ofChurch, stillNotifying as stillNotifyingOf, validSchedule, WAITING_KEY, waitingChurch, waitingOf, waitingText, withEntry, type Compared, type HistoryEntry, type KeyValueStore, type NoticeFound, type ProactiveKeys, type ProactivePrefs,
} from "./check-compare.js";
import { checkDay, checkPassed, dayOver, heldDay as dayOfHeld, planLocalDate, type KeptDay } from "./move-on.js";
import { localDate } from "../../../core/src/church-time.js";
import type { NoticeDay } from "./onboarding-bridge.js";
import type { CheckFound } from "./harness-words.js";
import type { SystemConnection } from "./church-system.js";
import type { SystemCapture } from "../../../core/src/church-systems/types.js";
import { onPhone } from "./phone.js";
import { deviceStorage, missedWrite, onStoredChange, refreshDeviceStorage } from "./device-storage.js";

/**
 * The Sunday check the app has always run: re-verify a saved connection when needed, then read.
 * Shared by "Check Planning Center now" and the schedule so both behave the same.
 */
export async function verifiedSundayCheck(ctx: { settings: Settings; status: ConnectionStatus | null; rules?: SundayRules }, onStatus: (s: ConnectionStatus) => void): Promise<SundayCapture> {
  // A saved connection must be re-verified after a restart, or after its sign-in couldn't be renewed. While it is
  // connected, native code renews the sign-in (its access lasts about two hours) before a read that finds it running
  // out (main.rs renewed_auth), so this isn't needed for that.
  if (ctx.status?.state !== "connected") {
    const verified = await connection.refresh(ctx.settings.clientId, ctx.settings.organization, true);
    onStatus(verified);
    if (verified.state !== "connected") throw "not-connected";
  }
  // The rules in use for this church (App's, never another church's kids teams), else this Mac's saved ones.
  return sundaySource.check(ctx.settings.serviceTypeId, ctx.settings.planId, ctx.rules);
}

/**
 * Lock-screen privacy: the title and body are fixed in native code; the webview passes no text at all. Its two closed
 * words: "this Mac only", which keeps the phone line of "A notice on your phone" back (phone-notice.ts) and never adds
 * one, and the day (native contract N8: a weekday, "weekend" or "service"), which picks the fixed line that names the
 * watched service's real day. Absent, native says "Service coverage needs attention".
 */
export const notifySundayAttention = (options?: NoticeOptions) => {
  const args = { ...(options?.localOnly ? { localOnly: true } : {}), ...(options?.day ? { day: options.day } : {}), ...(options?.held ? { held: options.held } : {}) };
  return Object.keys(args).length ? invoke<void>("notify_sunday_attention", args) : invoke<void>("notify_sunday_attention");
};

/**
 * On launch nothing is connected in memory yet, so automatic checks would wait forever: check the saved sign-in once
 * (a Planning Center userinfo read and token refresh, nothing else) when an organization is set and nothing has
 * started. Returns the verified status, or null when there was nothing to check or the check couldn't run.
 */
export async function verifySavedOnLaunch(settings: Settings, status: ConnectionStatus | null,
  refresh: (clientId: string, organization: string, registered: boolean) => Promise<ConnectionStatus> = connection.refresh): Promise<ConnectionStatus | null> {
  if (status !== null || !/^[1-9]\d{0,31}$/.test(settings.organization)) return null;
  try { return await refresh(settings.clientId, settings.organization, true); } catch { return null; }
}

export type Readiness = "ready" | "not-configured" | "not-connected";
/** Automatic checks need a chosen Sunday and a saved connection. Never during sign-in: re-checking would cancel it. */
export function proactiveReadiness(settings: Settings, status: ConnectionStatus | null): Readiness {
  // An empty client ID means Ozzie's own registration (one-click connect).
  if (!/^[1-9]\d{0,31}$/.test(settings.organization) || !/^\d+$/.test(settings.serviceTypeId) || !/^\d+$/.test(settings.planId)) return "not-configured";
  // The connection must be for the organization in Settings (one may have been typed under Advanced since).
  return (status?.state === "connected" || status?.state === "stored-unchecked") && status.organization === settings.organization ? "ready" : "not-connected";
}

// Preferences, What changed and the memory of earlier checks, as the store keeps them, and the comparison itself:
// check-compare.ts, which a check while Ozzie is closed runs too.
export { DEFAULT_PREFS, loadPrefs, type HistoryEntry, type KeyValueStore, type ProactiveKeys, type ProactivePrefs } from "./check-compare.js";
export const INTERVAL_CHOICES = [15, 30, 60, 120, 240];

/** This device's storage (device-storage.ts), best effort: a blocked or full store never breaks a check. */
export const browserStore: KeyValueStore = {
  get: key => { try { return deviceStorage()?.getItem(key) ?? null; } catch { return null; } },
  strictGet: key => { const store = deviceStorage(); if (!store) throw new Error("no storage"); return store.getItem(key); },
  set: (key, value) => {
    try {
      const store = deviceStorage();
      // None here just now: on a phone, that key is out of step until a later write of it works.
      if (store) store.setItem(key, value); else missedWrite(key);
    } catch { /* per-device convenience only (a write that threw is out of step already) */ }
  },
};

/**
 * A church on B1 Church or Breeze, as its checks see it: the connection this Mac keeps when the check starts, and the read
 * of its watched service (App's: moving on to the next service once the day has passed, then native's read). The read
 * throws a SystemReadFailure when it brings no capture.
 */
export interface SystemWatch { connection: SystemConnection; read: () => Promise<SystemCapture> }
/** A system check that brought no capture, by native's closed outcome word. */
export class SystemReadFailure extends Error {
  /** `church`: the church read, when known, so a failure is never said of another church connected since. */
  constructor(readonly system: SystemConnection["system"] | "genesis", readonly outcome: string, readonly church: string | null = null) { super(outcome); }
}
export interface ProactiveContext {
  settings: Settings; rules: SundayRules; status: ConnectionStatus | null;
  /** A church on B1 Church or Breeze with a service to watch; absent or null otherwise (its checks then don't run). */
  system?: SystemWatch | null;
  /**
   * The day the coverage notice names (day-phrases.ts `noticeDayOf` of the watched service's day words), when App knows
   * it. Absent: the day of the plan this check last read ("sunday" only when that plan is on a Sunday), else none, which
   * native says as "Service coverage".
   */
  noticeDay?: NoticeDay;
  /**
   * The other services Ozzie watches (watched-services.ts, owner decision 2026-11-19), Planning Center only: each is read
   * in the same round, one after another, after the one Settings names, and compared with its own last check. Absent or
   * empty: one service, exactly as before.
   */
  also?: readonly AlsoPlan[];
  /**
   * With more than one service watched (0.7.0): whether this check of a watched service shows its church-local day's room
   * bookings, as the Services page decides it (services-merge.ts roomsHolders, over every watched service's latest check
   * with this one in its place). Only that service's check compares and tells that day's rooms. Absent: always.
   */
  holdsRooms?: (capture: SundayCapture, now: string) => boolean;
  /** The zone a service's day is in when its check couldn't read the church's (App.tsx `dayZone`). Absent: this Mac's. */
  dayZone?: () => string;
  /** What is kept of a watched plan's day, for a check that couldn't read its service times (move-on.ts checkDay). Absent: nothing. */
  dayKept?: (planId: string) => KeptDay | null;
}
/** One more watched service's plan, as a round reads it. */
export interface AlsoPlan { serviceTypeId: string; planId: string }
export interface ProactiveHooks<C = SundayCapture> {
  context: () => ProactiveContext;
  onStatus: (s: ConnectionStatus) => void;
  onCapture: (capture: C, trigger: RunTrigger) => void;
  /** A check that ended without a capture, whatever started it (a church on another system says why on its page). */
  onFailure?: (error: unknown, trigger: RunTrigger) => void;
  /**
   * What an automatic check found changed (person ids only), so a responsibility can check sooner. `about`:
   * the Sunday it is about, and whether this check has a notice to send. A promise means Keep Sunday covered
   * took the changes: this check sends no notice of its own unless it resolves false (that run was refused,
   * failed, was paused or decided nothing), so one change brings at most one notice.
   */
  onChanges?: (changes: SundayChange[], about: { plan_id: string; notice: boolean; told?: boolean }) => Promise<boolean> | void;
  /** A check of one of the other services watched (ProactiveContext `also`), in the same round. */
  onAlsoCapture?: (capture: C, trigger: RunTrigger) => void;
  /** A check of one of them that brought nothing: its own page part says so; the round goes on with the rest. */
  onAlsoFailure?: (planId: string, error: unknown, trigger: RunTrigger) => void;
  /** A check of one of them that ended after it stopped being watched: its saved copy is deleted, nothing else is kept. */
  onAlsoDropped?: (capture: C) => void;
  /**
   * Whether the person deleted the saved checks since this one began (deleted-checks.ts): nothing of it is compared, told
   * or handed on, and App deletes the copy native saved as it ended. `since`: `deletions` as it was before it was read.
   */
  deleted?: (capture: C, since: number) => boolean;
  /** How many times the person has deleted the saved checks (deleted-checks.ts `count`). */
  deletions?: () => number;
}
export type { CheckDigest } from "./check-digest.js";
/**
 * Planning Center's live check, as the schedule has always compared it (check-digest.ts `checkDigest`, which a check
 * while Ozzie is closed runs too). `part`: for another service than the first, the rooms and group meetings its part of
 * the Services page shows (core operations-capture.ts OperationsOptions).
 */
export function sundayDigest(capture: SundayCapture, ctx: ProactiveContext, now: string, part: Pick<OperationsOptions, "followUps" | "rooms"> = {}): CheckDigest | null {
  return checkDigest(capture, ctx.rules, now, part);
}
export interface ProactiveDeps<C = SundayCapture> {
  store: KeyValueStore;
  /** Where its state is kept; Planning Center's keys by default. */
  keys?: ProactiveKeys;
  now: () => string;
  timeZone: () => string;
  /**
   * One Sunday check. `trigger` is how it started (the desktop records each check in the task ledger);
   * `source` overrides how the ledger records it (a responsibility's run is automatic, though it asks like Check now).
   * `onTask`: told the check's task id in the ledger, when it has one.
   */
  check: (ctx: ProactiveContext, onStatus: (s: ConnectionStatus) => void, trigger: RunTrigger, source?: "manual" | "automatic",
    onTask?: (taskId: string) => void) => Promise<C>;
  /**
   * What a finished check is compared by (CheckDigest); Planning Center's `sundayDigest` by default. `part`: for another
   * service than the first, which of its rooms and group meetings it holds (sundayDigest).
   */
  digest?: (capture: C, ctx: ProactiveContext, now: string, part?: Pick<OperationsOptions, "followUps" | "rooms">) => CheckDigest | null;
  /** Whether a check may start on its own now; Planning Center's `proactiveReadiness` by default. */
  ready?: (ctx: ProactiveContext) => boolean;
  /** The church whose saved checks a held notice is rechecked against; Planning Center's organization by default. */
  owner?: (ctx: ProactiveContext) => string | undefined;
  /**
   * Whether a check that started with `start` is still of the church watched at `end`. A failed check of a church let go
   * meanwhile isn't charged to the one watched now (no "couldn't finish", no retry count, no history). By default, when it is the same `owner`.
   */
  same?: (start: ProactiveContext, end: ProactiveContext) => boolean;
  /** Keeps what a finished check found (closed words) beside its task, for What happened. Best effort. */
  found?: (taskId: string, found: CheckFound) => void;
  /** The coverage notice; `localOnly` when only background checks brought it (its phone line stays back), `day` its fixed line's day. */
  notify: (options?: NoticeOptions) => Promise<void>;
  /** Fixed local copy for a failed check. */
  problem: (error: unknown) => string;
  timers: { setInterval: (fn: () => void, ms: number) => unknown; clearInterval: (handle: unknown) => void };
  /**
   * Ozzie on iPhone and Android (issue 76): checks run when Ozzie is opened and when it comes back to the screen (every
   * tick, which native sends at once on a return: always_on.rs), a check younger than the interval is never repeated, and
   * nothing is called missed (core `phoneLaunchSchedule`, `phoneTickSchedule`). Asked when the controller starts and on
   * every tick, not when it is made: the page marks a phone (phone.ts) after the app's controllers exist. The Mac by default.
   */
  phone?: () => boolean;
  /**
   * On a phone: takes what a check while Ozzie was closed wrote meanwhile (device-storage.ts `refreshDeviceStorage`, which
   * reloads this controller through `reloadWhenStored`), so a change already told is never told again (reviews 1 and 2,
   * H). Asked only when it matters: before a check starts or a held notice is released, and when each check comes back,
   * before it is compared and before waiting changes are handed over, so a closed run that ended while the page's check
   * waited for the turn is seen. Never on the Mac.
   */
  refresh?: () => Promise<unknown>;
}
export interface ProactiveView {
  prefs: ProactivePrefs;
  schedule: ScheduleState;
  history: HistoryEntry[];
  /** Newest check per organization:plan. */
  latest: Record<string, SundayCheckRecord>;
  running: boolean;
  /** Entries needing attention since the page was last opened. */
  unseen: number;
  /** When the page was last opened. */
  seen_at?: string | null;
}
const isUnseen = (e: HistoryEntry, seenAt: string | null | undefined) => worse(e) && (e.unseen === true || !seenAt || e.at > seenAt);
/**
 * What the pages show and count while Ozzie uses `church` (Planning Center's organization, or `<system>:<church id>`): only
 * what is about it, and nothing of how another one's last check went (Codex review 18, C1).
 */
export function viewFor(view: ProactiveView, church: string | null | undefined): ProactiveView {
  const history = view.history.filter(e => Boolean(church) && e.church === church), other = view.schedule.church !== undefined && view.schedule.church !== church;
  return { ...view, history, unseen: history.filter(e => isUnseen(e, view.seen_at)).length, ...(other ? { schedule: forChurch(view.schedule, [], church || " ").schedule } : {}) };
}
export interface ProactiveController<C = SundayCapture> {
  start(hooks: ProactiveHooks<C>): void;
  stop(): void;
  tick(): Promise<void>;
  /**
   * "Check now", and the check a responsibility's run makes (`source` "automatic" for the ledger). Either
   * way its changes show in Ozzie and never send the Sunday notice; the responsibility decides on notices.
   */
  checkNow(source?: "manual" | "automatic"): Promise<C>;
  pause(): void;
  resume(): void;
  /**
   * "Pause everything" (menu bar or What runs automatically) pauses this check too; lifting it restores
   * this check to what it was before (paused on its own stays paused). Either way a held notice is dropped.
   */
  pauseWithEverything(paused: boolean): void;
  setPrefs(prefs: ProactivePrefs): void;
  /**
   * The church watched is let go (a disconnect, a switch of system or church): a notice held for quiet hours is dropped,
   * so nothing about that church is told afterwards, and what changed (`dropped`: everything, unless it says which goes)
   * and how its last check went are cleared. Its saved Sundays stay, name-free, as they do for Planning Center.
   */
  letGo(dropped?: (e: HistoryEntry) => boolean): void;
  /**
   * A service no longer watched (watched-services.ts removeService): what was kept of its plans' checks here (their
   * name-free records and what changed in them) is forgotten. Its saved checks on disk are App's to delete.
   */
  forgetPlans(planIds: readonly string[]): void;
  markSeen(): void;
  view(): ProactiveView;
  subscribe(listener: () => void): () => void;
  /** Whether `key` is one of the store's keys this schedule keeps in memory (ProactiveKeys). */
  keeps(key: string): boolean;
  /**
   * Reads again what the store keeps of this schedule (preferences, schedule, What changed, its checks' memory, when they
   * were seen, Pause everything) and tells subscribers; it saves nothing until something changes. On a phone, after
   * watch.json's value of one of its keys won over the page's (device-storage.ts), so its next save never puts the older
   * value back.
   */
  reload(): void;
}

const KEYS: ProactiveKeys = PC_KEYS;
/** A church on B1 Church or Breeze: its own schedule, history and checks, and the person's own preferences. */
export const SYSTEM_KEYS: ProactiveKeys = {
  prefs: KEYS.prefs, schedule: "ozzie.proactive.system.schedule.v1", history: "ozzie.proactive.system.history.v1", memory: "ozzie.proactive.system.sundays.v1",
  seen: "ozzie.proactive.system.seen.v1", everything: "ozzie.proactive.system.everything.v1",
};
const KEYS_PC = KEYS;
const TICK_MS = 10_000;

const read = readJson;
const worse = (e: HistoryEntry) => e.kind === "missed" || e.kind === "failed" || (e.kind === "changes" && Boolean(e.changes?.some(c => c.effect === "worse")));

/** The church's own follow-ups, which are no service's, among what a check found new (finding-feedback.ts rightAwayChanges). */
/** What a check of a plan whose day has passed tells: `routed`, its new church follow-ups, and nothing of the plan's own. */
const churchOnly = (c: Compared, routed: RoutedChanges): Pick<Compared, "found" | "listed" | "sunday" | "outcome" | "hand" | "briefing"> => {
  const listed = c.listed.filter(x => ofChurch(x) && !routed.stopped.includes(x));
  return { listed, sunday: [], hand: false, briefing: routed.briefing.length > 0, outcome: listed.length || c.outcome !== "changes" ? c.outcome : null,
    found: { worse: routed.notify.length > 0, urgent: routed.urgent, macOnly: false } };
};

export function createProactive<C = SundayCapture>(deps: ProactiveDeps<C>): ProactiveController<C> {
  const KEYS = deps.keys ?? KEYS_PC;
  const digestOf = deps.digest ?? (sundayDigest as unknown as NonNullable<ProactiveDeps<C>["digest"]>);
  const readyNow = deps.ready ?? ((ctx: ProactiveContext) => proactiveReadiness(ctx.settings, ctx.status) === "ready");
  const ownerOf = deps.owner ?? ((ctx: ProactiveContext) => ctx.settings.organization);
  const same = deps.same ?? ((a: ProactiveContext, b: ProactiveContext) => ownerOf(a) === ownerOf(b));
  /** What the store keeps of this schedule, read at start and again by `reload` (from a copy read whole: `strictly`). */
  const fromStore = (store: KeyValueStore = deps.store) => {
    const loaded = read<ScheduleState>(store, KEYS.schedule), kept = keptChecks(store, KEYS.memory);
    // A record of another shape is dropped; the next check for that Sunday becomes a fresh baseline.
    return {
      prefs: loadPrefs(store, KEYS.prefs),
      schedule: keptSchedule(validSchedule(loaded) ? loaded : newSchedule(), kept.sundays),
      history: readHistory(store, KEYS.history, kept.sundays),
      ...kept,
      seenAt: read<string>(store, KEYS.seen),
      beforeEverything: read<{ paused: boolean }>(store, KEYS.everything),
    };
  };
  /**
   * Everything this schedule keeps, each read once as it is now, for `reload` to take whole; null when any of it can't be
   * read just now (a store with no strict read: read as it is).
   */
  const strictly = (): KeyValueStore | null => {
    const strict = deps.store.strictGet?.bind(deps.store);
    if (!strict) return deps.store;
    const got = new Map<string, string | null>();
    try { for (const k of Object.values(KEYS) as string[]) got.set(k, strict(k)); } catch { return null; }
    return { get: k => got.has(k) ? got.get(k) ?? null : deps.store.get(k), set: () => undefined };
  };
  const stored = fromStore();
  let prefs = stored.prefs;
  let schedule = stored.schedule;
  let history = stored.history;
  let sundays = stored.sundays;
  /** The finding keys (ids only) the newest check of each Sunday showed, so a kind told right away is told when it is new. */
  let foundBy: Record<string, string[]> = stored.foundBy;
  /** The print (shownPrint) of what the newest check of each Sunday showed, so a check can say it found nothing new. */
  let printBy: Record<string, string> = stored.printBy;
  /**
   * The services (owner:plan) the last round read, one check of each watched service: a check can find "nothing new" only
   * when its service was read in the round before (with one service, the check right before was of it, as always).
   * Unknown (a Mac that kept none): the newest check kept, as before.
   */
  let lastRound: string[] = stored.lastRound;
  /**
   * With more than one service watched: each church-local day's room clashes as the service showing that day's rooms
   * (services-merge.ts roomsHolders) last showed them in a full read, by `<church>\u0000<YYYY-MM-DD>`, so a clash a day's
   * rooms carried from one service to another is never told as new, across a restart too. Kept with the memory as an
   * optional `days` field (older versions ignore it): ids only, the room-overlap keys foundOf keeps, never a name.
   */
  let roomsOfDay: Record<string, string[]> = stored.roomsOfDay;
  /** This round so far, and whether its one notice already went: one round of checks sends at most one coverage notice. */
  let thisRound: string[] = [];
  /** Each forget counted, and the count each forgotten plan was forgotten at: a check under way then keeps nothing of it. */
  let forgets = 0;
  const forgottenAt = new Map<string, number>();
  /** When each plan was last forgotten (deps.now()): what waited for a job from before then is never handed. */
  const forgottenWhen = new Map<string, string>();
  let roundSent: { macOnly: boolean } | null = null;
  /** The real day of each plan a check read lately, for a held notice about one of the other services. */
  const dayByPlan = new Map<string, NoticeDay>();
  /** How many checks of each other service failed in a row: only the first is put in the history. */
  const alsoFailures = new Map<string, number>();
  const saveMemory = () => deps.store.set(KEYS.memory, keptText({ sundays, foundBy, printBy, lastRound, roomsOfDay }));
  let seenAt = stored.seenAt;
  /** While "Pause everything" is on: whether this check was paused on its own, to restore when it's lifted. */
  let beforeEverything = stored.beforeEverything;
  const setBefore = (value: { paused: boolean } | null) => { beforeEverything = value; deps.store.set(KEYS.everything, JSON.stringify(value)); };
  /** Pausing drops a held notice; its entry stops saying it is waiting. */
  const pauseNow = () => {
    schedule = pauseSchedule(schedule);
    history = history.map(e => e.notice === "held" ? { ...e, notice: "none" } : e);
  };
  let hooks: ProactiveHooks<C> | null = null;
  /** The real day of the plan the last check read, for the notice when App doesn't say (ProactiveContext `noticeDay`). */
  let checkedDay: NoticeDay | null = null;
  let inflight: Promise<C> | null = null;
  /** The plans the round running answers for: those watched when it began (`plansOf`), less any it skipped, dropped or had forgotten. */
  let reading = new Set<string>();
  /** The church (organization) that round reads. */
  let readingChurch = "";
  const planKey = (p: { serviceTypeId: string; planId: string }) => `${p.serviceTypeId}:${p.planId}`;
  /**
   * Every plan a round of `ctx` reads, the first service's marked: only it is what the round answers with. None on another
   * system's schedule, whose own read finds the service to read.
   */
  const plansOf = (ctx: ProactiveContext) => new Set(deps.keys && deps.keys.memory !== PC_KEYS.memory ? []
    : [`first:${ctx.settings.organization}:${planKey(ctx.settings)}`, ...(ctx.also ?? []).map(p => alsoKey(ctx, p))]);
  const alsoKey = (ctx: ProactiveContext, p: AlsoPlan) => `${ctx.settings.organization}:${planKey(p)}`;
  /** Whether a round that answers for `round` answers for everything watched now. */
  const covers = (round: ReadonlySet<string>) => [...plansOf(hooks!.context())].every(p => round.has(p));
  let launched = false;
  let timer: unknown = null;
  const listeners = new Set<() => void>();
  let snapshot: ProactiveView;

  const scheduleSettings = () => ({ intervalMinutes: prefs.intervalMinutes, runOnLaunch: prefs.runOnLaunch });
  const quiet = () => ({ start: prefs.quietStart, end: prefs.quietEnd });
  const saved = { schedule: "", history: "" };
  const save = () => {
    const s = scheduleText(schedule), h = historyText(history);
    if (s !== saved.schedule) deps.store.set(KEYS.schedule, saved.schedule = s);
    if (h !== saved.history) deps.store.set(KEYS.history, saved.history = h);
  };
  const build = (): ProactiveView => ({
    prefs, schedule, history,
    latest: Object.fromEntries(Object.entries(sundays).map(([k, m]) => [k, m.latest])),
    running: inflight !== null || schedule.running !== null,
    unseen: history.filter(e => isUnseen(e, seenAt)).length, seen_at: seenAt,
  });
  snapshot = build();
  const emit = () => { save(); snapshot = build(); listeners.forEach(l => l()); };
  /** `church`: the one it is about (none known: not kept, so it is never shown for another). */
  const add = (entry: HistoryEntry, church: string | undefined) => { if (church) history = withEntry({ ...entry, church }, history); };
  /** Another church than the schedule was last run for is ready now: what the last one's check left is none of its (forChurch). */
  const settleChurch = (ctx: ProactiveContext) => {
    const church = readyNow(ctx) ? ownerOf(ctx) : undefined;
    if (church && schedule.church !== undefined && schedule.church !== church) checkedDay = null;
    ({ schedule, history } = forChurch(schedule, history, church));
  };
  /** A round of `church` has ended: how it went is no other church's, ready since. */
  const finish = (church: string | undefined, now: string, result: { ok: true } | { ok: false; problem: string }) => {
    const { last_run, failures, church: now_of } = schedule;
    schedule = finishRun(schedule, scheduleSettings(), now, result);
    if (church && now_of !== undefined && now_of !== church) schedule = { ...schedule, last_run, failures };
  };
  /**
   * `macOnly`: only background checks brought it, so "A notice on your phone" leaves it on this Mac. The notice names the
   * watched service's day by a closed code, never text. `held`: on a phone, the held notice it releases (when it was
   * held), so native code shows it once, this page or a check while Ozzie is closed releasing it first (review 3, M).
   */
  const deliver = async (macOnly: boolean, about?: NoticeDay, held?: string): Promise<"sent" | "unavailable"> => {
    const day = about ?? hooks?.context().noticeDay ?? checkedDay;
    const options: NoticeOptions = { ...(macOnly ? { localOnly: true as const } : {}), ...(day ? { day } : {}), ...(held ? { held } : {}) };
    try { await (Object.keys(options).length ? deps.notify(options) : deps.notify()); return "sent"; } catch { return "unavailable"; }
  };

  /**
   * Compare with what was last known for this Sunday and decide on one notice. Never throws. Returns what the check found
   * (harness-words.ts CheckFound), or null when that isn't known: not a live read, the first check of this Sunday, the
   * check right before it of another service, or nothing kept from the check before to compare what it showed with.
   */
  async function afterCapture(capture: C, trigger: RunTrigger, ctx: ProactiveContext, now: string, also = false, since = forgets): Promise<CheckFound | null> {
    // One of the other services watched: its own rooms and group meetings, as its part of the Services page shows them
    // (0.7.0). The church's follow-ups are the first service's, and a day's rooms are the one service's whose part shows
    // them (ProactiveContext `holdsRooms`, the page's own choice), so neither is ever compared or told twice.
    const holds = ctx.holdsRooms?.(capture as unknown as SundayCapture, now) ?? true;
    const digest = digestOf(capture, ctx, now, also ? { followUps: false, ...(holds ? {} : { rooms: false }) } : holds ? undefined : { rooms: false });
    if (!digest) return null;
    // Its plan forgotten while it was read (a Stop watching finished meanwhile): nothing of it is kept or told.
    if ((forgottenAt.get(digest.plan_id) ?? -1) > since) return null;
    thisRound.push(keyOf(digest.owner, digest.plan_id));
    const compared = compareCheck({ sundays, foundBy, printBy, lastRound, roomsOfDay }, digest, {
      rules: ctx.rules, also, holds, several: Boolean(ctx.also?.length), urgentWithinHours: prefs.urgentWithinHours, trigger,
      roomsComplete: () => roomsReadComplete(capture as unknown as SundayCapture, ctx.rules),
    }, now);
    const { day, about } = compared;
    // A plan whose day has passed: only the church's own follow-ups, which are no service's, are still told (issue 229).
    // (Another church system's service still counts on its page once its day has passed, so its changes do here.)
    const zone = digest.brief.time_zone ?? ctx.dayZone?.() ?? deps.timeZone();
    const passed = !deps.digest && checkPassed(digest.brief, zone, now, ctx.dayKept?.(digest.plan_id));
    const { found, listed, sunday, outcome, hand, briefing } = passed ? churchOnly(compared, routeChanges(compared.listed.filter(ofChurch), feedbackOf(ctx.rules))) : compared;
    // Kept with a held notice, which goes out no later than the day it is about.
    const last = deps.digest ? null : planLocalDate(checkDay(digest.brief, ctx.dayKept?.(digest.plan_id)), zone);
    if (!also) checkedDay = day;
    // A notice of this plan still waiting goes by its last day as it is now: it was given a later one, or lost it.
    if (last) history = history.map(e => e.plan_id === digest.plan_id && (e.notice === "held" || e.notice === "handed") ? { ...e, last_day: { date: last, zone } } : e);
    dayByPlan.set(digest.plan_id, day);
    ({ sundays, foundBy, printBy, roomsOfDay } = compared.kept);
    saveMemory();
    if (compared.first) { add({ at: now, kind: "first-check", ...about, notice: "none" }, digest.owner); return null; }
    if (!listed.length) return outcome;
    let handed: Promise<boolean> | void = undefined;
    // Keep services covered runs over the first service's check: the other services' changes bring their own notice.
    if (hand) {
      try { handed = hooks?.onChanges?.(sunday, { plan_id: digest.plan_id, notice: found.worse }); } catch { /* the check itself finished */ }
    }
    let notice: HistoryEntry["notice"] = "none";
    if (found.worse && trigger === "manual") notice = "in-app";
    else if (found.worse && handed) { notice = "handed"; void afterHandoff(now, handed, found, digest.plan_id, since); }
    else if (found.worse) notice = await decide(found, now, also ? day : undefined);
    else if (briefing && trigger !== "manual") notice = "briefing";
    // Its plan forgotten while the notice was decided: nothing of it goes into What changed.
    if ((forgottenAt.get(digest.plan_id) ?? -1) > since) return null;
    add({ at: now, kind: "changes", ...about, changes: listed, notice, ...(last && (notice === "held" || notice === "handed") ? { last_day: { date: last, zone } } : {}) }, digest.owner);
    return outcome;
  }
  /**
   * Send the notice now, or hold it for quiet hours (unless the person let urgent ones through). `day`: the day of one of
   * the other services, when it is about one. A round of checks sends one notice: a second service with something worse in
   * the same round is told by the notice already sent (unless that one stayed on this Mac and this one may go further).
   */
  async function decide(found: NoticeFound, now: string, day?: NoticeDay, oncePerRound = true): Promise<NonNullable<HistoryEntry["notice"]>> {
    // A late hand-off's notice (afterHandoff) belongs to its own round, not the one under way now.
    const decision = noticeStep(found, { quiet: quiet(), urgentDuringQuiet: prefs.urgentDuringQuiet }, now, deps.timeZone(), roundSent, oncePerRound);
    if (decision === "sent") return "sent";
    if (decision === "send") {
      const sent = await deliver(found.macOnly, day);
      if (sent === "sent") roundSent = { macOnly: found.macOnly };
      return sent;
    }
    if (decision === "hold") { schedule = holdNotice(schedule, now, found.urgent); return "held"; }
    return "none";
  }
  /**
   * Changes handed to Keep Sunday covered: its run sends the notice, with the notes it prepared. If it
   * doesn't decide one, this check's notice goes out after all, as it would have (quiet hours still hold
   * it), so nothing goes silent. Paused meanwhile: dropped, as a held notice is. Seen in Ozzie meanwhile:
   * that counts as being told. Its plan's last day passed meanwhile (issue 229): nothing of it is left to decide (the
   * church's own follow-ups are never handed over).
   */
  async function afterHandoff(at: string, handed: Promise<boolean>, found: NoticeFound, planId: string, since: number) {
    const decided = await handed.catch(() => false);
    const last = history.find(e => e.at === at && e.kind === "changes" && e.notice === "handed" && e.plan_id === planId)?.last_day;
    // (Its plan forgotten since its check began, a Stop watching finished meanwhile: no notice of it after all.)
    const outcome: NonNullable<HistoryEntry["notice"]> = decided ? "responsibility" : schedule.paused ? "none"
      : (forgottenAt.get(planId) ?? -1) > since || (last && localDate(deps.now(), last.zone) > last.date) ? "none"
      : seenAt && seenAt >= at ? "in-app" : await decide(found, deps.now(), undefined, false);
    history = history.map(e => e.at === at && e.kind === "changes" && e.notice === "handed" ? { ...e, notice: outcome } : e);
    emit();
  }

  /**
   * One of the other services watched, read after the first in the same round (owner decision 2026-11-19), only while it
   * is still watched, with the connection as the round left it. Its own saved checks, comparison and notice; a failure
   * is its own, put in the history once in a row, and never stops the round or counts against the schedule.
   */
  async function alsoCheck(plan: AlsoPlan, ctx: ProactiveContext, status: ConnectionStatus | null, trigger: RunTrigger, source?: "manual" | "automatic") {
    if (!hooks?.context().also?.some(p => p.planId === plan.planId && p.serviceTypeId === plan.serviceTypeId)) { reading.delete(alsoKey(ctx, plan)); return; }
    // People forms are church-wide and read with the first service: another service's check doesn't read them again.
    const its: ProactiveContext = { ...ctx, status, settings: { ...ctx.settings, serviceTypeId: plan.serviceTypeId, planId: plan.planId }, rules: withFormsOn(ctx.rules, false) };
    const ledger: { task?: string } = {};
    const since = forgets, deletions = hooks?.deletions?.() ?? 0;
    try {
      const capture = await deps.check(its, s => hooks?.onStatus(s), trigger, source, id => { ledger.task = id; });
      await takeFresh();
      alsoFailures.delete(plan.planId);
      // Deleted while it was read: App deletes the copy native saved as it ended, whatever became of its service meanwhile
      // (made Settings' own, or no longer watched; Codex review 3, H2), and nothing of it is kept here.
      const gone = () => Boolean(hooks?.deleted?.(capture, deletions));
      if (gone()) { if (!hooks?.context().also?.some(p => p.planId === plan.planId && p.serviceTypeId === plan.serviceTypeId)) reading.delete(alsoKey(ctx, plan)); return; }
      // Stopped watching while it was read: nothing of it is kept here, and App deletes the copy native just saved.
      if (!hooks?.context().also?.some(p => p.planId === plan.planId && p.serviceTypeId === plan.serviceTypeId)) {
        reading.delete(alsoKey(ctx, plan));
        try { hooks?.onAlsoDropped?.(capture); } catch { /* App's own deletion, best effort */ }
        return;
      }
      // Its plan forgotten while it was read (watched again since, before it came back): the page isn't handed it either;
      // the next round reads it again.
      const wentWhile = () => (forgottenAt.get(plan.planId) ?? -1) > since || gone();
      if (wentWhile()) return;
      let found: CheckFound | null = null;
      try { found = await afterCapture(capture, trigger, { ...its, ...pick(hooks?.context()) }, deps.now(), true, since); } catch { /* comparing is best effort */ }
      if (found && ledger.task) try { deps.found?.(ledger.task, found); } catch { /* What happened then shows the check on its own */ }
      // (Forgotten, or deleted, while its notice went out: not handed on either.)
      if (wentWhile()) return;
      hooks?.onAlsoCapture?.(capture, trigger);
    } catch (error) {
      if (!hooks?.context().also?.some(p => p.planId === plan.planId && p.serviceTypeId === plan.serviceTypeId)) reading.delete(alsoKey(ctx, plan));
      // Given up on the turn a check while Ozzie is closed held: that run reads this service too; no failure of its own.
      if (closedChecking(error)) return;
      // Its plan forgotten while it was read (its Stop watching finished meanwhile): no failure of it is kept or told.
      if ((forgottenAt.get(plan.planId) ?? -1) > since) return;
      const failures = (alsoFailures.get(plan.planId) ?? 0) + 1;
      alsoFailures.set(plan.planId, failures);
      if (failures === 1) add({ at: deps.now(), kind: "failed", trigger, plan_id: plan.planId, problem: deps.problem(error) }, ownerOf(ctx));
      try { hooks?.onAlsoFailure?.(plan.planId, error, trigger); } catch { /* the page's own words only */ }
    }
  }

  /**
   * Changes a check while Ozzie was closed found for Keep services covered (engine/closed-run.ts), handed to it once, at
   * the page's next check on its own: the list is emptied before any is handed, so none is handed twice, even across a
   * restart. One already told (the closed run sent or held its notice) brings no second notice (HandedChanges `told`).
   * Planning Center's Keeping watch only; a Mac never has any.
   */
  function handWaiting() {
    if (deps.keys && deps.keys.memory !== PC_KEYS.memory) return;
    const waiting = waitingOf(deps.store);
    if (!waiting.length || !hooks?.onChanges) return;
    // Another church's wait for it; one that can't be told whose goes, unhanded.
    const church = ownerOf(hooks.context()), whose = (w: (typeof waiting)[number]) => waitingChurch(w, sundays);
    try { deps.store.set(WAITING_KEY, waitingText(waiting.filter(w => ![church, null].includes(whose(w))))); } catch { return; }
    // Never one from before a Stop watching forgot its plan this session (left in the list by a read or write that failed
    // then, or brought back by watch.json): it goes with the rest, unhanded. (One from after, of a plan watched again, is.)
    const before = (w: { at: string; plan_id: string }) => { const when = forgottenWhen.get(w.plan_id); return when !== undefined && !(Date.parse(w.at) > Date.parse(when)); };
    for (const w of waiting.filter(w => whose(w) === church && !before(w))) {
      try { void hooks.onChanges(w.changes, { plan_id: w.plan_id, notice: false, told: w.told })?.catch(() => undefined); } catch { /* the job's own run, best effort */ }
    }
  }

  function run(trigger: RunTrigger, source?: "manual" | "automatic"): Promise<C> {
    const ctx = hooks!.context();
    /** Its plan forgotten, or the saved checks deleted, after this round began (from before any sign-in or wait): nothing of it reaches the page. */
    let gone = false;
    reading = plansOf(ctx);
    readingChurch = ctx.settings.organization;
    const owner = ownerOf(ctx);
    const work = (async () => {
      thisRound = [];
      roundSent = null;
      // Forgets so far: a plan forgotten after this (a Stop watching finished meanwhile) is one this round leaves alone.
      const since = forgets, deletions = hooks?.deletions?.() ?? 0;
      try {
        // The check's task in the ledger, so what it found is kept beside it for What happened.
        const ledger: { task?: string } = {};
        // The connection as this round leaves it, so the other services' checks don't sign in again.
        let status = ctx.status;
        const capture = await deps.check(ctx, s => { status = s; hooks?.onStatus(s); }, trigger, source, id => { ledger.task = id; });
        // A closed run may have ended while this check waited for the turn: compared with what it kept.
        await takeFresh();
        const forgottenWhile = () => { const p = (capture as { plan_id?: unknown } | null)?.plan_id; return typeof p === "string" && (forgottenAt.get(p) ?? -1) > since; };
        const deleted = () => Boolean(hooks?.deleted?.(capture, deletions));
        const wentWhile = () => forgottenWhile() || deleted();
        const now = deps.now();
        let found: CheckFound | null = null;
        // Compared with what this Mac knows of the church watched when it ends: a church let go meanwhile (a switch, a
        // disconnect) gives no digest, so nothing of it is kept or told.
        // (Nor of one deleted while it was read: the next check is compared, and tells what is still so.)
        if (!deleted()) try { found = await afterCapture(capture, trigger, { ...ctx, ...pick(hooks?.context()) }, now, false, since); } catch { /* the check itself finished; comparing is best effort */ }
        if (trigger !== "manual") handWaiting();
        if (found && ledger.task) try { deps.found?.(ledger.task, found); } catch { /* What happened then shows the check on its own */ }
        const others = ctx.also ?? [];
        if (!others.length) finish(owner, now, { ok: true });
        // (Its plan forgotten while it was read: the page is never handed it, and whoever asked gets "stopped" once the
        // round ends, never its names.)
        gone = wentWhile();
        if (!gone) hooks?.onCapture(capture, trigger);
        // Then each other service watched, one after another: native paces every read to Planning Center's rate limit.
        for (const plan of others) await alsoCheck(plan, ctx, status, trigger, source);
        // With other services the round ends after the last of them, so nothing (Resume, the timer) starts another on top.
        if (others.length) finish(owner, deps.now(), { ok: true });
        // (Not for a deletion after the page was handed it: whoever asked is given it, and App never shows or shares it.)
        gone ||= forgottenWhile();
        return capture;
      } catch (error) {
        // A closed run may have ended while this check waited or read: its failure is kept on top of what that run kept,
        // never lost to it (review 3, L1).
        await takeFresh();
        // A check of a plan forgotten while it was read (its Stop watching finished meanwhile), whatever it ended with (a
        // turn given up included): no failure of it is kept or counted, and whoever asked gets "stopped" (they ask once
        // more, for what is watched now).
        if ((forgottenAt.get(ctx.settings.planId) ?? -1) > since) {
          // (The schedule as it was before this round: failures, last check, next time and why, a retry's included. One
          // already due comes at once, for what is watched now: due now, and a catch-up still one, so the check it caught
          // up on isn't counted missed again.)
          const was = schedule;
          const due = was.next_run_at !== null && Date.parse(was.next_run_at) <= Date.parse(deps.now());
          schedule = { ...was, running: null, ...(due ? { next_run_at: deps.now(), ...(was.running?.trigger === "catch-up" ? { next_trigger: "catch-up" as const } : {}) } : {}) };
          throw "stopped";
        }
        if (closedChecking(error)) {
          // It gave up on the turn a check while Ozzie is closed held: that run is checking, and what it finds reaches
          // this page through watch.json. No failure: nothing recorded or counted, the schedule as it was; a Check now
          // the person pressed says what it says for any busy check (for a plan forgotten meanwhile, its ask once more
          // does: above).
          schedule = { ...schedule, running: null };
          if (trigger === "manual") try { hooks?.onFailure?.(error, trigger); } catch { /* the page's own words only */ }
          throw error;
        }
        const problem = deps.problem(error);
        const end = hooks?.context();
        if (end && !same(ctx, end)) {
          // A check of a church let go of meanwhile: nothing of it is charged to the church watched now.
          schedule = { ...finishRun(schedule, scheduleSettings(), deps.now(), { ok: false, problem }), failures: 0, last_run: schedule.last_run };
          throw error;
        }
        finish(owner, deps.now(), { ok: false, problem });
        // Report the first failure in a row; retries continue quietly with backoff.
        if (schedule.failures === 1) add({ at: deps.now(), kind: "failed", trigger, problem }, owner);
        try { hooks?.onFailure?.(error, trigger); } catch { /* the page's own words only */ }
        throw error;
      } finally {
        // What this round read is what the next one is compared with ("nothing new" needs the round before).
        // (Only checks still remembered: none of a plan forgotten during the round, as forgetPlans keeps it.)
        if (thisRound.length) { lastRound = [...new Set(thisRound)].filter(k => Object.hasOwn(sundays, k)); saveMemory(); }
        inflight = null;
        emit();
      }
    })().then(c => { if (gone) throw "stopped"; return c; });
    inflight = work;
    return work;
  }

  /**
   * A held entry still worth its notice once quiet hours end (owner decision: a held notice is rechecked for
   * relevance before it goes out). Rechecked against the newest saved check of the same Sunday, with no new
   * Planning Center read: a change reversed meanwhile (a decline restored, the extra request gone) no longer
   * counts, and neither does one the person's Church rules now keep out of notices. With no saved check of
   * that Sunday to recheck against, its changes stand as they were found. Returns the changes that still bring it
   * (none: no notice needed), so a notice only about background checks still stays on this Mac.
   */
  const stillNotifying = (entry: HistoryEntry): SundayChange[] => {
    const ctx = hooks?.context();
    // One that version 0.18.1 held says no day: it goes by what is kept of its plan (Codex review 4, M10).
    const day = entry.last_day ?? (!deps.digest && entry.plan_id && ctx?.dayKept ? dayOfHeld(ctx.dayKept(entry.plan_id), ctx.dayZone?.() ?? deps.timeZone()) : null);
    return stillNotifyingOf(entry, { sundays, foundBy }, ctx?.rules, ctx ? ownerOf(ctx) : undefined, dayOver(day, deps.now()));
  };

  /**
   * The day a held notice names: the first service's own (App's) when every entry is about it; one other service's day
   * when they are all about that one; "service" when they span services on different days.
   */
  function heldDay(entries: readonly HistoryEntry[], ctx: ProactiveContext): NoticeDay | undefined {
    const plans = new Set(entries.map(e => e.plan_id ?? ctx.settings.planId));
    // Only another service watched changes the day (a church system's own service ids are never Settings' plan).
    if (![...plans].some(p => ctx.also?.some(a => a.planId === p))) return undefined;
    const days = new Set([...plans].map(p => p === ctx.settings.planId ? ctx.noticeDay ?? checkedDay ?? "service" : dayByPlan.get(p) ?? "service"));
    return days.size === 1 ? [...days][0]! : "service";
  }

  /**
   * On a phone, watch.json's newer values taken now (`refresh`): what this controller holds is saved first, so what the
   * file then holds has it too, and a reload meanwhile keeps the mark of a check of its own still running (`reload`).
   */
  async function takeFresh() {
    if (!deps.refresh || !deps.phone?.()) return;
    save();
    await deps.refresh().catch(() => undefined);
  }
  /** Whether this tick would release a held notice or start a check, as it stands (so whether to look at watch.json first). */
  function aboutToAct(): boolean {
    if (!deps.refresh || !deps.phone?.() || !hooks) return false;
    const now = deps.now();
    const released = releaseHeld(schedule, inQuietHours(quiet(), now, deps.timeZone()));
    return released.deliver || Boolean(phoneTickSchedule(released.state, now, readyNow(hooks.context()), scheduleSettings()).start);
  }

  async function tick() {
    if (!hooks) return;
    if (aboutToAct()) await takeFresh();
    if (!hooks) return;
    // (A check missed was due for the church the schedule was run for until now.)
    const now = deps.now(), dueFor = schedule.church;
    settleChurch(hooks.context());
    const released = releaseHeld(schedule, inQuietHours(quiet(), now, deps.timeZone()));
    // On a phone, the held notice released, by when it was held: native code shows it once (`deliver`).
    const heldSince = released.deliver && deps.phone?.() ? schedule.held?.since : undefined;
    schedule = released.state;
    const ctx = hooks.context();
    const step = deps.phone?.() ? phoneTickSchedule(schedule, now, readyNow(ctx), scheduleSettings()) : tickSchedule(schedule, now, readyNow(ctx));
    schedule = step.state;
    if (step.missed) add({ at: now, kind: "missed", scheduled_for: step.missed }, dueFor ?? ownerOf(ctx));
    const running = step.start ? run(step.start) : inflight;
    if (released.deliver) {
      // One notice for whatever is still so; a held entry that no longer is says no notice was needed.
      const still = new Map(history.filter(e => e.notice === "held").map(e => [e, stillNotifying(e)] as const).filter(([, c]) => c.length > 0));
      // (By which it is: a check ending meanwhile may give one its plan's last day as it is now.)
      const which = (e: HistoryEntry) => `${e.at} ${e.plan_id ?? ""}`, relevant = new Set([...still.keys()].map(which));
      const outcome = relevant.size ? await deliver(macOnlyFor([...still.values()].flat()), heldDay([...still.keys()], ctx), heldSince) : null;
      history = history.map(e => e.notice !== "held" ? e : { ...e, notice: !relevant.has(which(e)) ? "none" : outcome === "sent" ? "sent-later" : "unavailable" });
    }
    emit();
    await running?.catch(() => undefined);
  }

  function checkNow(source?: "manual" | "automatic"): Promise<C> {
    // A round that isn't reading a service watched now (Ozzie moved on to its next plan since, it was just added, or it
    // became the first) doesn't answer for it: what is watched now is read once that round ends, by one round for
    // everyone who asked meanwhile (none when the list is back to what that round read: its answer, or its failure and retry).
    if (inflight && hooks && !covers(reading)) {
      const round = reading, church = readingChurch;
      return inflight.then(c => ({ c }), (error: unknown) => ({ error })).then(ended => {
        if (hooks && covers(round)) { if ("c" in ended) return ended.c; throw ended.error; }
        const now = hooks?.context();
        const same = now?.settings.organization === church;
        const signedOut = "error" in ended && same && signInEnded(ended.error);
        if (now && readyNow(now) && !signedOut) return checkNow(source);
        // Not connected just then (a church let go, or the sign-in being renewed or found ended as the round finished; the
        // page's own status can be a moment behind): due now and waiting for the connection, so the next tick reads it once
        // connected, never before, and as no missed check.
        if (!schedule.paused) { schedule = { ...schedule, next_run_at: deps.now(), waiting_since: schedule.waiting_since ?? deps.now() }; emit(); }
        // Only being renewed, or found ended by that round: its own answer meanwhile, never that nothing is connected.
        if (signedOut || (same && now?.status?.state === "checking")) { if ("c" in ended) return ended.c; throw ended.error; }
        throw "not-connected";
      });
    }
    if (inflight) return inflight;
    if (!hooks) return Promise.reject("not-connected");
    settleChurch(hooks.context());
    // Who started it, as the task ledger records it: a person unless Ozzie's own caller says "automatic".
    const step = startManual(schedule, deps.now(), source === "automatic" ? "ozzie" : "person");
    if (!step.start) return Promise.reject("busy");
    // (Nothing waits for the connection any more: this check reads what the one waiting would have.)
    schedule = { ...step.state, waiting_since: null };
    const work = run("manual", source);
    emit();
    return work;
  }

  /**
   * The store's state taken again (reload), all of it read at once. When any of it can't be read just now, nothing is
   * taken and it throws (what this held stays as it was): the page's storage counts those keys as not taken here
   * (device-storage.ts `tell`), so a write of them conflicts and the file's value is taken again, and a refresh tells
   * them again.
   */
  function takeStored() {
    const store = strictly();
    if (!store) throw new Error("not read");
    // A check of its own still running stays marked running: it ends as its own (finishRun), whatever the file held.
    const own = inflight ? schedule.running : null;
    ({ prefs, schedule, history, sundays, foundBy, printBy, lastRound, roomsOfDay, seenAt, beforeEverything } = fromStore(store));
    if (own) schedule = { ...schedule, running: own };
    // What the store holds now counts as saved: the next save writes only what changes after this.
    saved.schedule = store.get(KEYS.schedule) ?? "";
    saved.history = store.get(KEYS.history) ?? "";
    snapshot = build();
    listeners.forEach(l => l());
  }

  return {
    start(h) {
      hooks = h;
      if (!launched) {
        launched = true;
        const now = deps.now();
        const step = (deps.phone?.() ? phoneLaunchSchedule : launchSchedule)(schedule, scheduleSettings(), now);
        schedule = step.state;
        // (The church the schedule was last run for, whichever is in use as Ozzie opens.)
        const church = schedule.church ?? ownerOf(h.context());
        if (step.interrupted) add({ at: now, kind: "interrupted", trigger: step.interrupted.trigger, scheduled_for: step.interrupted.started_at }, church);
        if (step.missed) add({ at: now, kind: "missed", scheduled_for: step.missed }, church);
        // Ozzie closed while Keep Sunday covered had changes this check handed it: its notice waits like a
        // held one and goes out at the next tick outside quiet hours, so nothing goes silent.
        const handed = history.filter(e => e.notice === "handed");
        if (handed.length) {
          const urgent = handed.some(e => routeChanges(e.changes ?? [], feedbackOf(h.context().rules)).urgent);
          if (!schedule.paused) schedule = holdNotice(schedule, now, urgent);
          history = history.map(e => e.notice === "handed" ? { ...e, notice: schedule.paused ? "none" : "held" } : e);
        }
        emit();
      }
      if (timer === null) timer = deps.timers.setInterval(() => { void tick(); }, TICK_MS);
      void tick();
    },
    stop() {
      if (timer !== null) deps.timers.clearInterval(timer);
      timer = null;
    },
    tick,
    // On a phone, watch.json is looked at when the check comes back, before it is compared (`run`).
    checkNow,
    // A person pausing or resuming this check while everything is paused is what it returns to afterwards.
    pause() { if (beforeEverything) setBefore({ paused: true }); pauseNow(); emit(); },
    resume() { if (beforeEverything) setBefore({ paused: false }); schedule = resumeSchedule(schedule, deps.now()); emit(); void tick(); },
    pauseWithEverything(paused) {
      if (paused) {
        if (!beforeEverything) setBefore({ paused: schedule.paused });
        if (!schedule.paused) { pauseNow(); emit(); }
        return;
      }
      const before = beforeEverything;
      if (!before) return;
      setBefore(null);
      if (!before.paused && schedule.paused) { schedule = resumeSchedule(schedule, deps.now()); emit(); void tick(); }
    },
    setPrefs(next) {
      prefs = cleanPrefs(next);
      savePrefs(deps.store, prefs);
      // (A check already due and waiting for the connection stays due.)
      const waiting = schedule.waiting_since !== null && schedule.next_run_at !== null && Date.parse(schedule.next_run_at) <= Date.parse(deps.now());
      if (!waiting) schedule = { ...rescheduleFor(schedule, scheduleSettings(), deps.now()), waiting_since: null };
      emit();
    },
    forgetPlans(planIds) {
      const gone = new Set(planIds);
      if (!gone.size) return;
      forgets += 1;
      for (const key of [...reading]) if (gone.has(key.slice(key.lastIndexOf(":") + 1))) reading.delete(key);
      for (const p of gone) { forgottenAt.set(p, forgets); forgottenWhen.set(p, deps.now()); }
      const kept = (k: string) => !gone.has(sundays[k]?.latest.plan_id ?? k.slice(k.indexOf(":") + 1));
      sundays = Object.fromEntries(Object.entries(sundays).filter(([k]) => kept(k)));
      foundBy = Object.fromEntries(Object.entries(foundBy).filter(([k]) => kept(k)));
      printBy = Object.fromEntries(Object.entries(printBy).filter(([k]) => kept(k)));
      lastRound = lastRound.filter(k => Object.hasOwn(sundays, k));
      history = history.filter(e => !e.plan_id || !gone.has(e.plan_id));
      for (const p of gone) { dayByPlan.delete(p); alsoFailures.delete(p); }
      // What changed is written by this forget whether or not it changed here (emit's save), as its memory is: an earlier
      // write of it lost (storage gone just then) is made again, so the stop's note never drops over it.
      saved.history = "";
      saveMemory();
      // And what a check while Ozzie was closed left of them for Keep services covered (handWaiting's), never handed now.
      if (!deps.keys || deps.keys.memory === PC_KEYS.memory) {
        const waiting = waitingOf(deps.store);
        const left = waiting.filter(w => !gone.has(w.plan_id));
        if (left.length !== waiting.length) deps.store.set(WAITING_KEY, waitingText(left));
      }
      emit();
    },
    letGo(dropped = () => true) {
      checkedDay = null;
      reading.clear();
      // What changed and how the last check went were that church's: Keeping watch starts afresh for the next one.
      schedule = { ...schedule, held: null, failures: 0, last_run: null };
      history = history.filter(e => !dropped(e)).map(e => e.notice === "held" || e.notice === "handed" ? { ...e, notice: "none" } : e);
      emit();
    },
    markSeen() {
      // Seeing the changes in the app counts as being told; a held notice isn't needed any more.
      // (Another church's aren't on the list shown: new still, once it is back.)
      const church = hooks ? ownerOf(hooks.context()) : undefined, before = seenAt;
      history = history.map(e => e.church === church ? { ...e, unseen: undefined } : isUnseen(e, before) ? { ...e, unseen: true } : e)
        .map(({ unseen, ...e }) => unseen ? { ...e, unseen } : e);
      seenAt = deps.now();
      deps.store.set(KEYS.seen, JSON.stringify(seenAt));
      if (schedule.held) {
        schedule = { ...schedule, held: null };
        history = history.map(e => e.notice === "held" ? { ...e, notice: "in-app" } : e);
      }
      emit();
    },
    view: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    keeps: key => (Object.values(KEYS) as string[]).includes(key),
    reload() { takeStored(); },
  };
}

/**
 * On a phone, when watch.json's value of a key one of `controllers` keeps in memory wins over the page's (device-storage.ts
 * `onStoredChange`), that controller reads what it keeps again. App wires its controllers once, where it makes them.
 */
export function reloadWhenStored(controllers: readonly Pick<ProactiveController<unknown>, "keeps" | "reload">[]): () => void {
  return onStoredChange(keys => {
    // Every controller that keeps one is told; one that couldn't read them throws once all have been, so they count as
    // not taken here (device-storage.ts `tell`).
    const failed: string[] = [];
    for (const c of controllers) if (keys.some(k => c.keeps(k))) try { c.reload(); } catch { failed.push(...keys.filter(k => c.keeps(k))); }
    if (failed.length) throw { notTaken: failed };
  });
}

/**
 * A check that gave up waiting for the turn a check while Ozzie is closed held (native `busy-closed`, main.rs
 * `check_turn`): on a phone, no failure (review 3, L1). Its words are any busy check's (sundayProblem).
 */
const closedChecking = (error: unknown) => (JSON.stringify(error) ?? "").includes('"busy-closed"');
/**
 * A check that found the sign-in to Planning Center ended or not renewed (native's words, as sunday-problem.ts reads
 * them): asking again at once would only fail again, the page's own status being up to a second behind.
 */
const signInEnded = (error: unknown) =>
  /"(?:not-connected|authentication|sign-in-not-renewed|missing-credentials|invalid-credentials|left-church|switch-pending)"/u.test(JSON.stringify(error) ?? "");

/** A check's own context, with the church watched when it ends (ProactiveContext `system`), for comparing it. */
const pick = (ctx: ProactiveContext | undefined): Partial<ProactiveContext> => ctx ? { system: ctx.system ?? null } : {};

let desktop: ProactiveController | null = null;
/** One controller per webview: checks run while Ozzie is open. */
export function desktopProactive(): ProactiveController {
  return desktop ??= createProactive({
    store: browserStore,
    now: () => new Date().toISOString(),
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    // Every check, automatic or manual, is a "check" task in the task ledger. No model is involved.
    check: (ctx, onStatus, trigger, source, onTask) =>
      desktopRecorder().check(() => verifiedSundayCheck(ctx, onStatus), source ?? (trigger === "manual" ? "manual" : "automatic"), onTask, ctx.settings.serviceTypeId),
    // What each check found, beside its task for What happened (closed words; harness-words.ts CheckFound).
    found: (taskId, found) => desktopRecorder().checked(taskId, found),
    notify: notifySundayAttention,
    problem: sundayProblem,
    timers: { setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: handle => clearInterval(handle as ReturnType<typeof setInterval>) },
    phone: onPhone,
    refresh: refreshDeviceStorage,
  });
}

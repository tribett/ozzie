// Today's three groups, and setting an item aside until later today, tomorrow or Monday, never past the item's own
// deadline. Pure apart from the small store at the end.
//
//   Needs your attention: a finding that needs the person's decision, or something only the person can
//     fix. An email that disagrees with the calendar, Sunday things to decide, something Ozzie noticed
//     while keeping an eye on things, Sunday not checked yet, or access Ozzie doesn't have.
//   Ready to review: work Ozzie prepared that waits for the person to read: a briefing, a written
//     summary, a drafted note.
//   In progress: work under way that isn't waiting on the person. The regular Sunday check, while it runs (with
//     a check it missed on the same card), what else Ozzie keeps an eye on (with any problem, such as a missed
//     check, on the same card), and requests sent in Planning Center that are waiting for an answer.
//
// The group follows from an item's state alone, never from the kind of finding, so new kinds land in
// the right group without changes here. Each item is in exactly one group and counts once; counts are
// items, never people, and one matter never shows in two groups. Only each responsibility's newest
// report is an item. A set-aside item leaves its group until its time, then comes back with its age.
//
// Sunday's decisions show once, on the Sunday card. A Keep Sunday covered report about the Sunday on the
// card, read by the card's own check or an older one, is the same matter: it is folded into the card,
// which says Ozzie noticed it, what changed, and how many notes are ready on the Sunday page. The AI's
// write-up of that run (audit item 6) leads the card, or the card says quietly why there is none. A write-up
// never moves an item between groups: where an item goes follows from the fixed check alone. A report about
// another Sunday, or read by a newer check than the card's, is its own item. Once nothing on Sunday needs a
// decision, the folded report and its write-up leave Today.
//
// Sunday's count is one number wherever it shows (the sidebar, the Sunday card, the Sunday page): things
// to decide as the Sunday page shows them (core sunday-brief `sundayShownCount`), meaning Services findings,
// confirmed room overlaps and follow-ups without an owner that need a decision, not resolved by the person
// and not set aside by Church rules. Worth a look is counted and labeled apart, never added in.
import type { AttentionFinding, Message } from "../../../core/src/attention-import/index.js";
import type { Responsibility } from "../../../core/src/harness/responsibilities.js";
import { addDays, DAY_MS, weekdayOf } from "../../../core/src/harness/responsibilities.js";
import { isTimeZone, localDate, localDay } from "../../../core/src/church-time.js";
import type { NoticedItem, RunnerView, SwitchQuestion, WriteUp } from "./responsibility-runner.js";
import type { KeyValueStore } from "./proactive.js";
import { SUNDAY_WORDS, type DayWords } from "../../../core/src/service-day.js";
import { cardKeys, roleWithService, serviceOfTeam, type TeamServices } from "../../../core/src/sunday-brief.js";
import { eyeLine, genesisNoJobs, keepTitle, pageRef } from "./day-phrases.js";

export type GroupId = "attention" | "review" | "progress";
export type ItemState = "needs-decision" | "needs-you" | "prepared" | "waiting-answer" | "under-way";
export const GROUP_OF: Readonly<Record<ItemState, GroupId>> = Object.freeze({
  "needs-decision": "attention", "needs-you": "attention", prepared: "review", "waiting-answer": "progress", "under-way": "progress",
});
export const GROUP_ORDER: readonly GroupId[] = ["attention", "review", "progress"];
/** Work under way has its own Pause; only what waits on the person can be set aside. */
export const CAN_SET_ASIDE: Readonly<Record<GroupId, boolean>> = Object.freeze({ attention: true, review: true, progress: false });

/** What a card shows. Rendering only: the group comes from `state`. */
export type TodaySubject =
  | { type: "email"; finding: AttentionFinding }
  /** `noticed`: the Keep Sunday covered report folded into the card, if any; `writeup`: its run's write-up, or why there is none. */
  | { type: "sunday"; decisions: number; noticed: NoticedItem | null; writeup: WriteUp | null }
  | { type: "sunday-unchecked" }
  /** The church's follow-ups with no owner, by how many, while no service is counted (its day has passed): they are no service's. */
  | { type: "follow-ups"; count: number }
  /** Planning Center isn't connected and the fictional example isn't on: what to do next, never invented items (audit item 2). */
  | { type: "connect" }
  /** B1 Church lists several plans on a day and Ozzie can't tell which is the watched service (system-setup.ts `unclearDay`): the person chooses. */
  | { type: "choose-plan"; line: string }
  | { type: "noticed"; item: NoticedItem }
  | { type: "watching"; responsibility: Responsibility; notes: NoticedItem[] }
  /** The regular Sunday check (proactive.ts), once it can run: how often, when it last and next looks, what it missed. */
  | { type: "regular"; check: RegularCheck }
  | { type: "answers"; positions: string[] }
  /** A job confirmed for another church than the one in use, paused until the person answers (owner decision 2026-11-22). */
  | { type: "job-question"; question: SwitchQuestion }
  /**
   * A church system that doesn't share how many people each role needs (Breeze): someone hasn't answered, or a role
   * has nobody who said yes. Never "nothing needs a decision" for it (round 5); the card says what is known.
   */
  | { type: "roster" };
export interface TodayItem {
  /** Name-free and stable: what set-aside and first-seen times are kept by on this Mac. */
  id: string;
  state: ItemState;
  /** When it started waiting for the person, or (under way) when it started; null shows no age. */
  since: string | null;
  /**
   * `since` is only when this Mac first showed it on Today (FLO-3488 F19): its age says "On Today since", never "Waiting
   * since", because when the finding was first detected isn't known here.
   */
  onToday?: true;
  /**
   * When it stops mattering: the event's start, or the service's first time (FLO-3488 F9). Setting it aside never brings
   * it back after this; null or absent when it has none.
   */
  deadline?: string | null;
  /** A fictional item is shown at its own fixed clock, never this Mac's. */
  clock?: { now: string; zone: string };
  subject: TodaySubject;
}

/** The Sunday as the latest check read it, with the person's own decisions applied. */
export interface TodaySunday {
  plan_id: string;
  /** When that check finished. A Keep Sunday covered report read by this check or an older one is folded into the card. */
  checked_at: string;
  /** Sunday findings to decide, of any kind (Needs a decision, not resolved by the person, not set aside by Church rules). */
  decisions: number;
  /** Positions with a request Planning Center records as sent and not yet accepted. */
  answers: string[];
  /** The service's first start time still to come, if one was read: what Sunday's items can't be set aside past. */
  starts_at?: string | null;
  /**
   * Set for a church system that doesn't share how many people each role needs (round 5): Ozzie can't say whether the
   * service is covered, so Today never calls it clear. `needsYou`: someone hasn't answered, or a role has nobody who said
   * yes (a decline with no one in its place, or nobody listed).
   */
  unknownNeed?: { needsYou: boolean };
}
/**
 * The regular Sunday check as Today shows it (audit item 24), from What runs automatically's schedule. Times are ISO;
 * `missed`: when each scheduled check it missed in the last day was due (Ozzie closed or this Mac asleep), newest first.
 */
export interface RegularCheck {
  ready: boolean; paused: boolean; running: boolean; intervalMinutes: number; runOnLaunch: boolean;
  last: { at: string; ok: boolean } | null; next: string | null; missed: string[];
  /**
   * Ozzie is on a phone (issue 76), which pauses it soon after it is left: a check runs when it is opened once the interval
   * has passed, so its line says that and the next check's time as the earliest one (review 3, M1). "iPad" on an iPad
   * (phone.ts phoneKind), which its line calls that, "iPhone" on an iPhone (review round 2, W2) and "tablet" on an Android tablet.
   */
  phone?: boolean | "iPad" | "iPhone" | "tablet";
  /**
   * A phone whose checks while Ozzie is closed are on (closed-checks.ts; Android's since slice 4, an iPhone's or iPad's
   * since slice 5): its line says so, and that the phone decides when the next one comes (mobile-checks-while-closed.md
   * 2.8; wording proposed, for the owner's read).
   */
  closed?: boolean;
  /** A retry after a check that couldn't finish is what's next (`failures` above 0), not a check the phone ended. */
  retrying?: boolean;
}
export interface TodayInput {
  now: string;
  /** The regular Sunday check; null where it isn't shown (the fictional example, or no schedule). */
  regular?: RegularCheck | null;
  /** Planning Center isn't connected (and the example isn't on): Today asks for it in place of the unchecked Sunday. */
  notConnected?: boolean;
  /** The sentence asking the person to choose which plan Ozzie watches (system-setup.ts `unclearLine`); null or absent when there is nothing to choose. */
  choosePlan?: string | null;
  /** The church's system shares no volunteer schedules (Genesis): there is no service to check, so none is asked for. */
  noService?: boolean;
  /** The fictional email and calendar import, shown at its own clock. */
  attention: { findings: readonly AttentionFinding[]; messages: readonly Message[]; evaluated_at: string; zone: string } | null;
  /** null: Sunday hasn't been checked (in this run of the app). */
  sunday: TodaySunday | null;
  /** With no `sunday` because its day has passed (issue 229): the church's follow-ups with no owner, past due. */
  followUps?: number;
  /** The church those follow-ups are of, by its Planning Center id. */
  church?: string | null;
  watch: RunnerView | null;
  /**
   * The plan the first service is counted by; null when its day has passed. A Keep services covered report of any other plan
   * counts a service that has passed, so Today leaves it out (issues 227 and 229). Absent: every report is shown.
   */
  countedPlan?: string | null;
  /** When an item without a time of its own was first on Today on this Mac. */
  firstSeen: Readonly<Record<string, string>>;
}

/** Templates whose report is about the same Sunday decisions as the Sunday card. */
const SUNDAY_CARD = new Set(["keep-sunday-covered"]);
const REPORT = new Set<NoticedItem["kind"]>(["found", "briefing"]);
const NOTE = new Set<NoticedItem["kind"]>(["missed", "limit", "couldnt-check"]);
/** Problems older than this are history (What runs automatically keeps them), not news on Today. */
const NOTE_WINDOW_MS = DAY_MS;
const NOTES_SHOWN = 2;
const ms = (iso: string) => Date.parse(iso);
/** An id in the characters kept on this Mac (an import's finding id is JSON). */
const safeId = (raw: string) => raw.replace(/[^\w:.-]+/gu, "_").slice(0, 200);

/** Whether a noticed report waits for review (a briefing, or notes the check prepared) or needs a decision. Never from a write-up. */
export function reportState(item: NoticedItem): ItemState {
  if (item.kind === "briefing") return "prepared";
  return (item.drafts ?? 0) > 0 ? "prepared" : "needs-decision";
}

/**
 * Whether a report is about the Sunday on the card, read by the card's own check or an older one. A report
 * from before reports kept their check counts when it is no newer than the card's check.
 */
function onSundayCard(item: NoticedItem, sunday: TodaySunday | null): sunday is TodaySunday {
  if (!sunday || !SUNDAY_CARD.has(item.template)) return false;
  return item.check ? item.check.plan_id === sunday.plan_id && ms(item.check.completed_at) <= ms(sunday.checked_at) : ms(item.at) <= ms(sunday.checked_at);
}

/** The follow-ups' own item: the church's, so by no plan, and by its church, so one set aside never hides another church's (Codex review 4, M8). */
export const followUpsId = (church: string | null | undefined) => `follow-ups:${church || "church"}`;
export const isFollowUps = (id: string) => id.startsWith("follow-ups:");
/** Follow-ups with no owner, as the Sunday card's line and their own item say them. */
export const followUpsText = (n: number) => n === 1 ? "A follow-up has no owner and is past due." : `${n} follow-ups have no owner and are past due.`;

/** Every Today item, in the order shown within its group. */
export function todayItems(input: TodayInput): TodayItem[] {
  const items: TodayItem[] = [];
  const seen = (id: string) => input.firstSeen[id] ?? input.now;
  const sundayDeadline = input.sunday?.starts_at ?? null;
  const view = input.watch;
  const known = new Map((view?.items ?? []).map(r => [r.id, r]));
  // A report from a responsibility that has ended, or one Ozzie no longer keeps, isn't current work.
  const current = (id: string) => known.get(id)?.status === "active" || known.get(id)?.status === "paused" || (!known.has(id) && view?.available === false);

  // Each responsibility's newest report (a later "nothing new" doesn't resolve it), and access only the person can add.
  const reports = new Map<string, NoticedItem>();
  const access = new Map<string, NoticedItem>();
  const succeeded = new Map<string, string>();
  for (const i of view?.noticed ?? []) {
    if ((REPORT.has(i.kind) || i.kind === "clear") && !succeeded.has(i.responsibility_id)) succeeded.set(i.responsibility_id, i.at);
    if (REPORT.has(i.kind) && !reports.has(i.responsibility_id)) reports.set(i.responsibility_id, i);
    if (i.kind === "couldnt-check" && i.access && !access.has(i.responsibility_id)) access.set(i.responsibility_id, i);
  }

  let foldedIntoSunday: NoticedItem | null = null;
  const noticed: TodayItem[] = [];
  for (const [rid, item] of reports) {
    if (!current(rid)) continue;
    if (input.countedPlan !== undefined && SUNDAY_CARD.has(item.template) && item.check && item.check.plan_id !== input.countedPlan) continue;
    // About the Sunday on the card: the card carries its decisions, notes and write-up.
    if (onSundayCard(item, input.sunday)) {
      if (input.sunday.decisions === 0) continue;
      if (!foldedIntoSunday || item.at > foldedIntoSunday.at) foldedIntoSunday = item;
      continue;
    }
    // A report of the Sunday on the card, not folded into it, is due when that Sunday is (FLO-3488 F9).
    const due = SUNDAY_CARD.has(item.template) && item.check && item.check.plan_id === (input.sunday as TodaySunday | null)?.plan_id ? { deadline: sundayDeadline } : {};
    noticed.push({ id: `noticed:${item.id}`, state: reportState(item), since: item.at, ...due, subject: { type: "noticed", item } });
  }

  if (input.attention) {
    const { zone, evaluated_at } = input.attention;
    for (const finding of input.attention.findings) {
      const received = input.attention.messages.filter(m => finding.source_ids.includes(m.id)).map(m => m.received_at).sort()[0];
      items.push({ id: `email:${safeId(finding.id)}`, state: finding.uncertain ? "needs-you" : "needs-decision", since: received ?? finding.imported_at, clock: { now: evaluated_at, zone },
        deadline: finding.start_at, subject: { type: "email", finding } });
    }
  }
  // Asked whether or not a check is on screen: Ozzie keeps reading last week's plan meanwhile, and this never ends by
  // itself, so it can't be left to Finish setting up, which a person may have hidden (review of 2f40ed45).
  if (input.choosePlan && !input.notConnected) items.push({ id: "choose-plan", state: "needs-you", since: null, subject: { type: "choose-plan", line: input.choosePlan } });
  if (!input.sunday) {
    if (input.notConnected) items.push({ id: "connect:planning-center", state: "needs-you", since: null, subject: { type: "connect" } });
    // Not beside the card that asks which plan to watch: with no check on screen this one would say the same sentence.
    else if (!input.noService && !input.choosePlan) items.push({ id: "sunday-unchecked", state: "needs-you", since: null, subject: { type: "sunday-unchecked" } });
    const id = followUpsId(input.church);
    if (input.followUps) items.push({ id, state: "needs-decision", since: seen(id), onToday: true, subject: { type: "follow-ups", count: input.followUps } });
  } else if (input.sunday.decisions > 0) {
    const id = `sunday:${input.sunday.plan_id}`;
    const writeup = foldedIntoSunday ? view?.writeups[foldedIntoSunday.id] ?? null : null;
    items.push({ id, state: "needs-decision", since: seen(id), onToday: true, deadline: sundayDeadline,
      subject: { type: "sunday", decisions: input.sunday.decisions, noticed: foldedIntoSunday, writeup } });
  } else if (input.sunday.unknownNeed?.needsYou) {
    const id = `roster:${input.sunday.plan_id}`;
    items.push({ id, state: "needs-you", since: seen(id), onToday: true, deadline: sundayDeadline, subject: { type: "roster" } });
  }
  items.push(...noticed);
  // A job paused by a switch of church waits on the person: one question each, until it is answered.
  for (const question of view?.questions ?? []) {
    const id = `job-question:${question.responsibility_id}`;
    items.push({ id, state: "needs-you", since: seen(id), onToday: true, subject: { type: "job-question", question } });
  }
  for (const [rid, item] of access) {
    // A later check that finished shows the access is there now.
    if (!current(rid) || (succeeded.has(rid) && succeeded.get(rid)! > item.at)) continue;
    items.push({ id: `noticed:${item.id}`, state: "needs-you", since: item.at, subject: { type: "noticed", item } });
  }

  // Always on once it can run, so it leads what's in progress; before then the group says what starts it.
  if (input.regular && (input.regular.ready || input.regular.paused)) {
    items.push({ id: "regular:sunday-check", state: "under-way", since: null, subject: { type: "regular", check: input.regular } });
  }
  for (const r of view?.items ?? []) {
    if (r.status === "ended") continue;
    const notes = (view?.noticed ?? []).filter(i => i.responsibility_id === r.id && NOTE.has(i.kind) && !(i.kind === "couldnt-check" && i.access)
      && ms(input.now) - ms(i.at) <= NOTE_WINDOW_MS).slice(0, NOTES_SHOWN);
    items.push({ id: `watching:${r.id}`, state: "under-way", since: r.confirmed_at, subject: { type: "watching", responsibility: r, notes } });
  }
  if (input.sunday && input.sunday.answers.length) {
    const id = `answers:${input.sunday.plan_id}`;
    items.push({ id, state: "waiting-answer", since: seen(id), onToday: true, subject: { type: "answers", positions: input.sunday.answers } });
  }
  return items;
}

export interface Grouped {
  attention: TodayItem[]; review: TodayItem[]; progress: TodayItem[];
  /** Set aside and not back yet, soonest first. */
  setAside: { item: TodayItem; until: string }[];
}
/** Each item into exactly one group by its state; a set-aside item waits outside them until its time. */
export function groupToday(items: readonly TodayItem[], setAside: Readonly<Record<string, string>>, now: string): Grouped {
  const out: Grouped = { attention: [], review: [], progress: [], setAside: [] };
  for (const item of items) {
    const group = GROUP_OF[item.state];
    const until = setAside[item.id];
    // Never kept aside past an hour before its deadline, whenever it was set aside (FLO-3488 F9): one set aside before the
    // deadline was known, or before it moved earlier, comes back then.
    // Once the deadline itself has passed, a time set aside then is kept, as the choices offered then are.
    if (until && CAN_SET_ASIDE[group] && ms(until) > ms(now) && !backByDeadline(item, now)) out.setAside.push({ item, until });
    else out[group].push(item);
  }
  out.setAside.sort((a, b) => a.until.localeCompare(b.until));
  return out;
}

// ---- Words ---------------------------------------------------------------------------------------------

const zoneOr = (zone: string) => isTimeZone(zone) ? zone : "UTC";
const daysBetween = (from: string, to: string) => Math.round((ms(`${to}T00:00:00Z`) - ms(`${from}T00:00:00Z`)) / DAY_MS);
const clock = (iso: string, zone: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zoneOr(zone) });

/**
 * An item's age in plain words, by calendar day on `zone`'s clock: "Waiting since 8:15 AM", "Waiting 4 days". An item
 * whose time is only when this Mac first showed it says so (FLO-3488 F19): "On Today since 8:15 AM", "On Today for 4 days".
 */
export function ageText(item: Pick<TodayItem, "since" | "state" | "onToday">, now: string, zone: string): string | null {
  if (!item.since || !Number.isFinite(ms(item.since)) || !Number.isFinite(ms(now))) return null;
  const since = ms(item.since) > ms(now) ? now : item.since;
  const z = zoneOr(zone);
  const days = daysBetween(localDate(since, z), localDate(now, z));
  if (item.state === "under-way") return days <= 0 ? `Started at ${clock(since, z)}` : days === 1 ? "Started yesterday" : `Started ${days} days ago`;
  if (item.onToday) return days <= 0 ? `On Today since ${clock(since, z)}` : days === 1 ? "On Today since yesterday" : `On Today for ${days} days`;
  return days <= 0 ? `Waiting since ${clock(since, z)}` : days === 1 ? "Waiting since yesterday" : `Waiting ${days} days`;
}

/** A whole hour said plainly: "11 AM", "3 PM" (with its minutes when it has any: "9:30 AM"). */
const hourText = (iso: string, zone: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zoneOr(zone) }).replace(/:00(?=\s)/u, "");
/**
 * The day an event falls on, said from `now` on `zone`'s clock (FLO-3488 F1): "tonight" or "today" (before 5 PM),
 * "tomorrow", "yesterday", the weekday within the coming week, else the weekday and date.
 */
export function eventDayText(start: string, now: string, zone: string): string {
  const z = zoneOr(zone);
  const days = daysBetween(localDate(now, z), localDate(start, z));
  if (days === 0) return Number(new Date(start).toLocaleString("en-US", { hour: "numeric", hourCycle: "h23", timeZone: z })) >= 17 ? "tonight" : "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const weekday = new Date(start).toLocaleDateString("en-US", { weekday: "long", timeZone: z });
  return days > 1 && days < 7 ? weekday : `${weekday}, ${new Date(start).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: z })}`;
}

/** A set-aside item is back at least this long before its deadline, so there is still time to act on it. */
export const BACK_BEFORE_DEADLINE_MS = 3_600_000;
/** Within the hour before an item's deadline (and before it): never kept aside then, whatever time it was set aside until. */
export const backByDeadline = (item: Pick<TodayItem, "deadline">, now: string): boolean =>
  Boolean(item.deadline) && Number.isFinite(ms(item.deadline!)) && ms(now) >= ms(item.deadline!) - BACK_BEFORE_DEADLINE_MS && ms(now) < ms(item.deadline!);
/**
 * What an item's stored set-aside time becomes once its deadline is known (FLO-3488 F9): "back" within the hour before it,
 * an hour before it while that is still to come and the stored time is later, or null to keep it. Written as soon as it is
 * known, so a person who closes Ozzie meanwhile still finds it back by then.
 */
export function deadlineCap(item: Pick<TodayItem, "deadline">, until: string, now: string): "back" | string | null {
  if (!item.deadline || !Number.isFinite(ms(item.deadline)) || ms(item.deadline) <= ms(now)) return null;
  const latest = ms(item.deadline) - BACK_BEFORE_DEADLINE_MS;
  if (ms(until) <= latest) return null;
  return ms(now) >= latest ? "back" : new Date(latest).toISOString();
}
/** "Set aside until 11 AM" is the first whole hour at least this long from now. */
const LATER_TODAY_MS = 2 * 3_600_000;
/**
 * "Set aside until tomorrow" and, unless tomorrow is Monday, "until Monday": the start of that day on `zone`'s clock.
 * With a `deadline` still to come (FLO-3488 F9), only a return at least an hour before it is offered, so nothing is hidden
 * past the point it matters (a Nursery gap past Sunday's service); when that leaves out tomorrow, a time later today is
 * offered in its place ("Set aside until 11 AM"), if one fits. A deadline already past limits nothing.
 */
export function setAsideChoices(now: string, zone: string, deadline: string | null = null): { label: string; until: string }[] {
  const z = zoneOr(zone);
  const today = localDate(now, z);
  const tomorrow = addDays(today, 1);
  const latest = deadline && Number.isFinite(ms(deadline)) && ms(deadline) > ms(now) ? ms(deadline) - BACK_BEFORE_DEADLINE_MS : Infinity;
  const choices = [{ label: "Set aside until tomorrow", until: localDay(tomorrow, z)?.starts_at }];
  if (weekdayOf(tomorrow) !== 1) {
    const monday = addDays(today, (1 - weekdayOf(today) + 7) % 7 || 7);
    choices.push({ label: weekdayOf(today) === 1 ? "Set aside until next Monday" : "Set aside until Monday", until: localDay(monday, z)?.starts_at });
  }
  const fits = choices.filter((c): c is { label: string; until: string } => Boolean(c.until) && ms(c.until!) <= latest);
  if (fits.length || latest === Infinity) return fits;
  // Later today: the first whole hour at least two hours away, still today and still an hour before the deadline.
  // (In a zone a half hour off UTC that hour is at :30 on its clock, and is said with its minutes.)
  const hour = new Date(Math.ceil((ms(now) + LATER_TODAY_MS) / 3_600_000) * 3_600_000).toISOString();
  return localDate(hour, z) === today && ms(hour) <= latest ? [{ label: `Set aside until ${hourText(hour, z)}`, until: hour }] : [];
}

/** When a set-aside item comes back: "Back at 11 AM", "Back tomorrow", "Back Monday". */
export function backText(until: string, now: string, zone: string): string {
  const z = zoneOr(zone);
  const days = daysBetween(localDate(now, z), localDate(until, z));
  if (days <= 0) return ms(until) > ms(now) ? `Back at ${hourText(until, z)}` : "Back soon";
  if (days === 1) return "Back tomorrow";
  const weekday = new Date(until).toLocaleDateString("en-US", { weekday: "long", timeZone: z });
  return days < 7 ? `Back ${weekday}` : `Back ${weekday}, ${new Date(until).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: z })}`;
}

const every = (minutes: number) => minutes === 60 ? "every hour" : minutes % 60 === 0 ? `every ${minutes / 60} hours` : `every ${minutes} minutes`;
const at = (iso: string, now: string, zone: string) => {
  const z = zoneOr(zone), days = Math.abs(daysBetween(localDate(now, z), localDate(iso, z)));
  if (days === 0) return clock(iso, zone);
  // A week or more away, a weekday alone would read as this week's: the date is said (FLO-3488 review).
  return days < 6 ? `${new Date(iso).toLocaleDateString("en-US", { weekday: "short", timeZone: z })} ${clock(iso, zone)}`
    : `${new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: z })}, ${clock(iso, zone)}`;
};
/**
 * What the regular Sunday check is doing, in one line (audit item 24): "Checks Planning Center every hour while Ozzie is
 * open. Last checked 9:06 AM. Next check 10:06 AM."
 */
export function regularLine(c: RegularCheck, now: string, zone: string, source = "Planning Center"): string {
  // On a phone a check on every opening is Genesis's own read only (App.tsx), also made on its interval while on screen.
  const how = !c.phone ? `Checks ${source} at least ${every(c.intervalMinutes)} while Ozzie is open${c.runOnLaunch ? ", and when it opens" : ""}.`
    : c.runOnLaunch ? `Checks ${source} when Ozzie opens, and ${every(c.intervalMinutes)} while it is on your screen.`
      : c.closed ? `Checks ${source} when you open Ozzie, while it is on your screen, and now and then while it is closed.`
        : `Checks ${source} when you open Ozzie and while it is on your screen, about ${every(c.intervalMinutes)}.`;
  const last = c.last ? ` Last checked ${at(c.last.at, now, zone)}${c.last.ok ? "" : ", but that check couldn't finish"}.` : " Not checked yet.";
  const next = c.paused ? " Paused: nothing runs until you resume it in Keeping watch." : c.running ? " Checking now." : c.next ? !c.phone ? ` Next check ${at(c.next, now, zone)}.`
    // A phone checks at the time while Ozzie is on its screen, otherwise when it is next opened after it (final review L1);
    // with checks while closed on, when the phone decides (2.8).
    : ` ${c.retrying ? "Trying again at" : "Next check"} ${at(c.next, now, zone)}${c.closed ? `, or later: your ${typeof c.phone === "string" ? c.phone : "phone"} decides` : ", or when you next open Ozzie after that"}.` : "";
  return `${how}${last}${next}`;
}
/** When a service was checked (FLO-3488 F2), as the regular check's line says it: "Checked 8:06 AM", "Checked Thu 10:00 AM". */
export const checkedText = (completed: string, now: string, zone: string) => `Checked ${at(completed, now, zone)}`;
/** A check this much past the regular check's interval is old: the scheduled one is late, not just due. */
const OLD_AFTER_INTERVAL_MS = 10 * 60_000;
/**
 * Whether a service's check is older than the regular check's usual interval (FLO-3488 F2), so Today says it in the
 * attention colour with "Check now". Never without a regular check (the fictional example's check is as written).
 */
export function checkIsOld(completed: string, now: string, regular: RegularCheck | null | undefined): boolean {
  // Only while the regular check runs: disconnected or paused, no check is due, so none is late.
  if (!regular?.ready || regular.paused || !Number.isFinite(ms(completed)) || !Number.isFinite(ms(now))) return false;
  return ms(now) - ms(completed) > regular.intervalMinutes * 60_000 + OLD_AFTER_INTERVAL_MS;
}
/** A scheduled check missed in the last day, said plainly with when, and when it looked again if it has. */
export function regularMissedText(c: RegularCheck, now: string, zone: string): string | null {
  const due = c.missed[0];
  if (!due) return null;
  const others = c.missed.length > 1 ? ` and ${c.missed.length - 1} other ${c.missed.length === 2 ? "time" : "times"}` : "";
  const after = c.last && ms(c.last.at) > ms(due) ? ` It checked again at ${at(c.last.at, now, zone)}.` : " It checks again when it can.";
  return `A check was due at ${at(due, now, zone)}${others}, but Ozzie wasn't running or this Mac was asleep.${after}`;
}
/**
 * In progress with nothing in it: what would start something, never a pointer to Ask (audit item 4). Named by the
 * watched service's real day (`d`, onboarding spec §5); the fictional example is a Sunday.
 */
export function progressEmptyText(regular: RegularCheck | null | undefined, example: boolean,
  system: { name: string; jobs: boolean; system?: string } = { name: "Planning Center", jobs: true }): string {
  if (example) return "Nothing runs in the fictional example.";
  // Genesis has no service to choose: its reads start once it is connected and has been read once (review of 4c3d32ac).
  if (system.system === "genesis" && regular && !regular.ready) {
    return `Nothing runs yet. Ozzie reads Genesis on its own once it is connected and has read it once; ${keepTitle()} and the morning briefing work with Planning Center, B1 Church and Breeze.`;
  }
  // A church whose system no job reads (Genesis): where jobs work, and why none reads it; none is offered as starting here.
  if (!system.jobs) return `Nothing is running. ${genesisNoJobs()}`;
  const jobs = `${keepTitle()} and other jobs start when you set them up`;
  if (regular && !regular.ready) return `Nothing runs yet. ${eyeLine()} once ${system.name} is connected and a service is chosen; ${jobs}.`;
  return `Nothing is running. ${jobs} in Keeping watch.`;
}

/** One decision Today names (audit item 17): its words, the Sunday card it opens, and whether that card lists people. */
export interface DecisionLine {
  key: string; text: string; people: boolean; count?: number;
  /**
   * The line's own identity, for what a later check is compared by (FLO-3488 F3): its key, or for a second line with the
   * same key (two "Greeter" roles a B1 Church or Breeze plan keeps apart) the key and its place among them.
   */
  slot?: string;
  /** How many people the line says are still needed, where it says one: what a later check is compared by (FLO-3488 F3). */
  size?: number;
}
/** At most this many decisions are named on Today; the rest are counted, "and 2 more on Sunday". */
export const DECISIONS_NAMED = 5;
type Decided = { finding: { key: string; kind: string; tone: string; position?: { name: string; team_id?: string; interval: { starts_at: string } | null }; remaining?: number;
  people?: { suggestions: readonly unknown[]; conflicts: readonly unknown[] }; check?: string | undefined } ; state: string };
const more = (n: number) => n === 1 ? "1 more person needed" : `${n} more people needed`;
/**
 * The Sunday decisions Today names, in the Sunday page's order: role, how many still needed, when, and how many on the
 * team are clear for that time. Counts and role names only: never a person's name, never ranked or scored. Rooms and
 * follow-ups that need a decision are named by what they are. `named` is at most DECISIONS_NAMED; `more` the rest.
 * `services`: with more than one service watched, each team's service, so every role is said with it ("Greeter (Youth
 * Night)"), and a role with no time of its own isn't given every service's day words ("your services"). `rooms`: with more
 * than one service watched, each service's confirmed room overlaps on a line of its own, opened with its service when it
 * has a name to say ("At Youth Night, a room has …"), its key the card it opens; in place of `ops.rooms`.
 */
export function decisionLines(items: readonly Decided[], ops: { rooms: number; followUps: number }, zone: string, d: DayWords = SUNDAY_WORDS,
  services?: TeamServices, rooms?: readonly { key: string; service: string | null; count: number }[],
  /** How many are named: DECISIONS_NAMED on the Mac's Sunday card; a phone's Today lists every one (phone-today.tsx). */
  limit = DECISIONS_NAMED,
  /** Whether a role's team list wasn't read (core sunday-brief.ts teamUnlisted): the line says nothing about its team. */
  unlisted: (f: Decided["finding"]) => boolean = () => false): { named: DecisionLine[]; more: number; values: Record<string, number>; hidden: Record<string, number> } {
  const z = zoneOr(zone);
  const at = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: z });
  const lines: DecisionLine[] = items.filter(i => i.state !== "resolved" && i.finding.tone === "decision").map(({ finding: f }) => {
    const service = serviceOfTeam(f.position?.team_id, services);
    const role = roleWithService(f.position?.name ?? "A role", service);
    // A role said with its own service and no time of its own: that service, never every service's day words.
    const when = f.position?.interval ? at(f.position.interval.starts_at) : service ?? d.thisOne;
    // ", Sun 9:30 AM", or nothing for a role said with its own service and no time of its own.
    const tail = f.position?.interval || !service ? `, ${when}` : "";
    switch (f.kind) {
      case "needs-people": {
        // A system that ties no team to its roles (Breeze) lists no one: the line says nothing about a team.
        if (!f.people || (unlisted(f) && !(f.people.suggestions.length + f.people.conflicts.length))) return { key: f.key, text: `${role}: ${more(f.remaining ?? 1)}${tail}.`, people: false, size: f.remaining ?? 1 };
        const clear = f.people.suggestions.length;
        const team = clear === 0 ? "no one else on the team is clear" : clear === 1 ? "1 on the team is clear" : `${clear} on the team are clear`;
        return { key: f.key, text: `${role}: ${more(f.remaining ?? 1)}${tail}. ${team.charAt(0).toUpperCase()}${team.slice(1)}${f.position?.interval ? " for that time" : ""}.`,
          people: clear + (f.people?.conflicts.length ?? 0) > 0, size: f.remaining ?? 1 };
      }
      case "too-few-confirmed": return { key: f.key, text: `${role}: fewer confirmed people than your rule asks${tail}.`, people: false };
      // As Planning Center People shows it (core kids-rules.ts `check`), never whose (review P, L7).
      case "background-check": return { key: f.key, people: false, text: f.check === "none-current" ? `${role}: someone scheduled for ${when} has no current background check on file.`
        : f.check === "expires-before-sunday" ? `${role}: a background check on file expires before ${when}.`
          : `${role}: a background check is missing or expires before ${when}.` };
      case "lead-missing": return { key: f.key, text: `${role}: no one is scheduled to lead${tail}.`, people: false };
      default: return { key: f.key, text: `${role}: needs a decision${tail}.`, people: false };
    }
  });
  // Rooms and follow-ups are named together, each line standing for as many decisions as it counts.
  for (const r of rooms ?? [{ key: "rooms", service: null, count: ops.rooms }]) {
    if (!r.count) continue;
    const text = r.count === 1 ? "A room has overlapping bookings to review." : `${r.count} room booking overlaps to review.`;
    lines.push({ key: r.key, text: r.service ? `At ${r.service}, ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text, people: false, count: r.count });
  }
  if (ops.followUps) lines.push({ key: "follow-ups", text: followUpsText(ops.followUps), people: false, count: ops.followUps });
  const seen = new Map<string, number>();
  for (const l of lines) { const n = seen.get(l.key) ?? 0; seen.set(l.key, n + 1); l.slot = n ? `${l.key}#${n}` : l.key; }
  const named = lines.slice(0, limit);
  const total = lines.reduce((n, l) => n + (l.count ?? 1), 0);
  // Every line, named or not, by what it says: what the next check is compared with (FLO-3488 F3).
  const values = Object.fromEntries(lines.map(l => [l.slot!, l.size ?? l.count ?? 1]));
  // The lines past the named ones, each by how many decisions it stands for: "And N more" counts its changed ones too.
  const hidden = Object.fromEntries(lines.slice(limit).map(l => [l.slot!, l.count ?? 1]));
  return { named, more: total - named.reduce((n, l) => n + (l.count ?? 1), 0), values, hidden };
}

/**
 * The Sunday as Today last showed it (FLO-3488 F3): each service's check, each decision line's number, and the lines a
 * newer check of their service changed or added since, each with what it was (null: new) and the check Today last showed
 * it at with that number. Kept on this Mac until the person opens Services, which clears the marks and keeps what it
 * shows as shown. Keys and numbers only, never a name.
 */
export interface SundayShown {
  plan_id: string; checked_at: string; values: Record<string, number>;
  marks: Record<string, { was: number | null; at: string }>;
  /** Each service's own check, by its plan id ("" the first service's): each line is compared by its own service's. */
  checks?: Record<string, string>;
}
/**
 * The service a line belongs to: another service's plan id (services-merge.ts partKey), or "" for the first service's. A
 * second line of one key (decisionLines' slot "key#1") belongs where its key does.
 */
export function partOf(key: string): string {
  if (!key.startsWith('["service",')) return "";
  try { const k = JSON.parse(key.replace(/#\d+$/u, "")) as unknown; return Array.isArray(k) && typeof k[1] === "string" ? k[1] : ""; } catch { return ""; }
}
/**
 * What an earlier version showed, by the keys its cards have now, each number with its badge (Codex review 16, #10): a card
 * not shown by its own key takes a line kept under its older one ("key", "key#1", …), first the one with its number.
 */
function byCard(prev: SundayShown, now: Readonly<Record<string, number>>): SundayShown {
  const values = { ...prev.values }, marks = { ...prev.marks }, cards = Object.keys(now).filter(k => !Object.hasOwn(values, k));
  for (const alike of [true, false]) for (const key of cards) {
    const [own, ...older] = cardKeys(key), line = Object.hasOwn(values, key) || !own ? undefined
      : Object.keys(values).find(k => !Object.hasOwn(now, k) && older.includes(k.replace(/#\d+$/u, "")) && (!alike || values[k] === now[key]));
    if (line === undefined) continue;
    values[key] = values[line]!; delete values[line];
    if (marks[line]) { marks[key] = marks[line]!; delete marks[line]; }
  }
  return { ...prev, values, marks };
}
/**
 * Today showing `next`: each line is compared with what was shown by its own service's check. A newer check of its
 * service that changed or added it marks it, keeping what it was before the first unseen change (a line that goes back to
 * it loses its mark). The same check with other numbers (the person's own decisions on Services) is taken unmarked; an
 * older check (a saved copy opened again) changes nothing; a service not shown before starts where it is, unmarked (its
 * check reaching the page after the first service's is no change). A line missing now (rooms and follow-ups go stale
 * before the next check) keeps its number and mark. Another plan starts again with no marks.
 */
/** What Today shows, to compare: `unknown` names the lines this check couldn't read (rooms or follow-ups), whose absence is no change. */
export type SundayToShow = Omit<SundayShown, "marks"> & { unknown?: readonly string[] | undefined };
export function compareShown(shown: SundayShown | null, next: SundayToShow): SundayShown {
  const prev = shown && shown.plan_id === next.plan_id ? byCard(shown, next.values) : null;
  const after = next.checks ?? { "": next.checked_at };
  if (!prev) return { plan_id: next.plan_id, checked_at: next.checked_at, values: { ...next.values }, marks: {}, checks: { ...after } };
  const before = prev.checks ?? { "": prev.checked_at };
  const checks = { ...before };
  for (const [part, t] of Object.entries(after)) if (!checks[part] || ms(t) > ms(checks[part]!)) checks[part] = t;
  // A line missing now keeps its number and mark while its service's check is the same (rooms and follow-ups go stale
  // before the next check); a newer check of its service without it has settled it, so it goes.
  const settled = (key: string) => {
    if (next.unknown?.includes(key)) return false;
    const part = partOf(key), was = before[part], is = after[part];
    return was !== undefined && is !== undefined && ms(is) > ms(was);
  };
  const values = Object.fromEntries(Object.entries(prev.values).filter(([key]) => Object.hasOwn(next.values, key) || !settled(key)));
  const marks: SundayShown["marks"] = Object.fromEntries(Object.entries(prev.marks).filter(([key]) => !Object.hasOwn(next.values, key) && !settled(key)));
  for (const [key, n] of Object.entries(next.values)) {
    const part = partOf(key), was = before[part], is = after[part] ?? next.checked_at;
    const kept = prev.marks[key];
    if (was === undefined) { values[key] = n; continue; }
    if (ms(is) < ms(was)) { if (kept) marks[key] = kept; continue; }
    const old = Object.hasOwn(prev.values, key) ? prev.values[key]! : null;
    values[key] = n;
    if (kept) { if (kept.was !== n) marks[key] = kept; }
    else if (ms(is) > ms(was) && old !== n) marks[key] = { was: old, at: was };
  }
  const checked_at = Object.values(checks).reduce((a, b) => ms(b) > ms(a) ? b : a, next.checked_at);
  return { plan_id: next.plan_id, checked_at, values, marks, checks };
}
/** Each service's check, by plan id ("" the first service's), as compareShown takes them. */
export const serviceChecks = (main: string, others: readonly { plan_id: string; completed_at: string }[] = []): Record<string, string> =>
  Object.fromEntries([["", main], ...others.map(o => [o.plan_id, o.completed_at])]);
/** The check a Sunday card is compared by (FLO-3488 F3): the newest of its services', so one read later is a newer check. */
export const newestCheck = (main: string, others: readonly string[] = []): string =>
  [main, ...others].reduce((a, b) => ms(b) > ms(a) ? b : a);
/** When the Sunday card's services were checked (FLO-3488 F2): the oldest of them, so an old one is never hidden by a new one. */
export const oldestCheck = (main: string, others: readonly string[] = []): string =>
  [main, ...others].reduce((a, b) => ms(b) < ms(a) ? b : a);
/**
 * A service's times still to come, as instants in order: its times, or a plan with several only its first (brief.ts). A
 * service with a date and no time of day (Breeze) is due at its day's start, and on that day by its end, so nothing is
 * set aside past it.
 */
export function firstStart(services: readonly { times?: readonly string[] | null | undefined; time_zone?: string | null | undefined;
  plan: { starts_at?: string | null | undefined; date?: string | null | undefined } }[], now: string): string | null {
  const untimed = (b: (typeof services)[number]): string[] => {
    const day = b.plan.date && b.time_zone ? localDay(b.plan.date, b.time_zone) : null;
    return day ? [ms(day.starts_at) > ms(now) ? day.starts_at : day.ends_at] : [];
  };
  const starts = services.flatMap(b => b.times?.length ? b.times : b.plan.starts_at ? [b.plan.starts_at] : untimed(b))
    .filter(t => Number.isFinite(ms(t)) && ms(t) > ms(now)).sort((a, b) => ms(a) - ms(b));
  return starts[0] ?? null;
}
/** A marked line's words: "New", or "Changed since the 10:00 AM check (was 1)" (the check's day too when it wasn't today). */
export function markText(mark: { was: number | null; at: string }, now: string, zone: string): string {
  return mark.was === null ? "New" : `Changed since the ${at(mark.at, now, zone)} check (was ${mark.was})`;
}

/** The count beside a group's heading: items, never people. */
export const countText = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

/**
 * A decision the lede names (FLO-3488 F4): what it is about, and for a count of them, how many ("Sunday has 3"). `plural`:
 * the subject takes "have" or "need" ("Your services have 3").
 */
export interface LedeDecision { subject: string; n?: number; plural?: boolean }

/**
 * Sunday's count wherever it shows (the sidebar, the Sunday card): things to decide, from `sundayShownCount` so it
 * matches the Sunday page. Worth a look is never added in.
 */
export const sundayCount = (open: { decisions: number } | null) => open?.decisions ?? 0;
export const sundayCountText = (n: number) => `${n} ${n === 1 ? "thing" : "things"} to decide`;

/** Notes ready on the Sunday page for a report folded into the Sunday card (less one an older version counted as the AI's). */
export const pageNotes = (item: NoticedItem) => Math.max(0, (item.drafts ?? 0) - (item.drafted ? 1 : 0));
export const notesReadyText = (n: number) => `Ozzie has ${n === 1 ? "a note" : `${n} notes`} ready for these on ${pageRef()}. Nothing has been sent.`;

/**
 * The line under the page title, from the counts alone. `unknownNeed`: the service is on a church system that doesn't
 * share how many people each role needs, so nothing on it is said to need nobody (release review L3).
 */
export function ledeText(g: Pick<Grouped, "attention" | "review" | "progress">, unknownNeed = false,
  /**
   * The decisions among the items that need attention, by what they are about (FLO-3488 F4), so the lede counts what the
   * cards count: "Tonight's volunteer orientation needs a decision. Sunday has 3." Every other item is counted as before.
   */
  decision: (item: TodayItem) => LedeDecision | null = () => null): string {
  const decisions = g.attention.map(decision).filter((d): d is LedeDecision => d !== null);
  // Follow-ups in an item of their own count as many as they are, as in the sidebar's count.
  const church = g.attention.map(i => i.subject as TodayItem["subject"] | undefined).find(s => s?.type === "follow-ups");
  const a = g.attention.length + (church?.type === "follow-ups" ? church.count - 1 : 0) - decisions.length, r = g.review.length;
  const said: string[] = [];
  for (const d of decisions) {
    if (d.n === undefined) said.push(`${d.subject} ${d.plural ? "need" : "needs"} a decision.`);
    // The first number said says what it counts; one after a decision is already said needs no more words.
    else said.push(`${d.subject} ${d.plural ? "have" : "has"} ${said.length ? d.n : sundayCountText(d.n)}.`);
  }
  const parts = [
    ...said,
    ...(a ? [`${a} ${said.length ? "other " : ""}${a === 1 ? "thing needs" : "things need"} your attention.`] : []),
    ...(r ? [`${r} ${r === 1 ? "is" : "are"} ready to review.`] : []),
  ];
  return parts.length ? parts.join(" ") : unknownNeed ? "Nothing Ozzie can check needs you right now." : "Nothing needs you right now.";
}

// ---- Kept on this Mac ----------------------------------------------------------------------------------

const SET_ASIDE = "ozzie.today.set-aside.v1";
const FIRST_SEEN = "ozzie.today.first-seen.v1";
const SUNDAY_SHOWN = "ozzie.today.sunday-shown.v1";
/** When each item first seen here left Today, while it is away (FLO-3488 F19). */
const GONE = "ozzie.today.gone.v1";
/** The lines each item's check couldn't read the last time it was on Today (FLO-3488 F19, Fable round 10). */
const UNREAD_THEN = "ozzie.today.unread-then.v1";
/** A finding's key (its JSON: kind, ids and role) or a plan id, as kept: printable, and not too long. */
const KEY = /^[^\p{Cc}]{1,300}$/u;
const counted = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 100_000;
function readShown(store: KeyValueStore): SundayShown | null {
  try {
    const raw = JSON.parse(store.get(SUNDAY_SHOWN) ?? "null") as { version?: unknown; shown?: Partial<SundayShown> } | null;
    const s = raw?.version === 1 ? raw.shown : null;
    if (!s || typeof s.plan_id !== "string" || !KEY.test(s.plan_id) || typeof s.checked_at !== "string" || !Number.isFinite(ms(s.checked_at))
      || !s.values || typeof s.values !== "object" || !s.marks || typeof s.marks !== "object") return null;
    const values = Object.fromEntries(Object.entries(s.values).filter(([k, n]) => KEY.test(k) && counted(n)).slice(0, KEPT));
    const marks = Object.fromEntries(Object.entries(s.marks as Record<string, { was?: unknown; at?: unknown } | null>)
      .filter(([k, m]) => KEY.test(k) && m && (m.was === null || counted(m.was)) && typeof m.at === "string" && Number.isFinite(ms(m.at))).slice(0, KEPT)) as SundayShown["marks"];
    const checks = s.checks && typeof s.checks === "object" ? Object.fromEntries(Object.entries(s.checks as Record<string, unknown>)
      .filter((e): e is [string, string] => (e[0] === "" || KEY.test(e[0])) && typeof e[1] === "string" && Number.isFinite(ms(e[1]))).slice(0, KEPT)) : null;
    return { plan_id: s.plan_id, checked_at: s.checked_at, values, marks, ...(checks && Object.keys(checks).length ? { checks } : {}) };
  } catch { return null; }
}
const KEPT = 200;
const FORGET_AFTER_MS = 30 * DAY_MS;
/** Away from Today longer than this, an item's age starts again when it comes back; a page still loading is not away. */
const AWAY_MS = 60 * 60_000;
const ID = /^[a-z-]+:[\w:.\-]{1,200}$|^sunday-unchecked$/u;
const valid = (id: unknown, at: unknown): at is string => typeof id === "string" && ID.test(id) && typeof at === "string" && Number.isFinite(ms(at));
function readMap(store: KeyValueStore, key: string): Record<string, string> {
  try {
    const raw = JSON.parse(store.get(key) ?? "null") as { version?: unknown; items?: unknown } | null;
    if (!raw || raw.version !== 1 || !raw.items || typeof raw.items !== "object") return {};
    return Object.fromEntries(Object.entries(raw.items as Record<string, unknown>).filter(([id, at]) => valid(id, at)).slice(0, KEPT)) as Record<string, string>;
  } catch { return {}; }
}
const writeMap = (store: KeyValueStore, key: string, items: Record<string, string>) => store.set(key, JSON.stringify({ version: 1, items }));
function readLists(store: KeyValueStore): Record<string, string[]> {
  try {
    const raw = JSON.parse(store.get(UNREAD_THEN) ?? "null") as { version?: unknown; items?: unknown } | null;
    if (!raw || raw.version !== 1 || !raw.items || typeof raw.items !== "object") return {};
    return Object.fromEntries(Object.entries(raw.items as Record<string, unknown>)
      .filter((e): e is [string, string[]] => ID.test(e[0]) && Array.isArray(e[1]) && e[1].every(k => typeof k === "string" && KEY.test(k))).slice(0, KEPT));
  } catch { return {}; }
}
/** Keeps, for each of these items on Today now, the lines its check couldn't read; true if any changed. */
function keepUnread(store: KeyValueStore, ids: readonly string[], unread: readonly string[]): Record<string, string[]> {
  const then = readLists(store);
  const now = [...unread].sort();
  const changed = ids.filter(id => ID.test(id) && JSON.stringify(then[id] ?? null) !== JSON.stringify(now));
  if (!changed.length) return then;
  const next = Object.fromEntries([...Object.entries(then).filter(([id]) => !changed.includes(id)), ...changed.map(id => [id, now])].slice(-KEPT));
  store.set(UNREAD_THEN, JSON.stringify({ version: 1, items: next }));
  return next;
}

/**
 * Set-aside times and first-seen times, per device and name-free (ids and times only). Losing them only
 * brings set-aside items back early and restarts an age; it never hides anything.
 */
export function todayMemory(store: KeyValueStore) {
  return {
    setAside: (): Record<string, string> => readMap(store, SET_ASIDE),
    /** Sets one aside; anything already back is forgotten. */
    setAsideUntil(id: string, until: string, now: string): Record<string, string> {
      const kept = Object.fromEntries(Object.entries(readMap(store, SET_ASIDE)).filter(([, at]) => ms(at) > ms(now)));
      const next = valid(id, until) ? { ...kept, [id]: until } : kept;
      writeMap(store, SET_ASIDE, next);
      return next;
    },
    bringBack(id: string): Record<string, string> {
      const next = Object.fromEntries(Object.entries(readMap(store, SET_ASIDE)).filter(([k]) => k !== id));
      writeMap(store, SET_ASIDE, next);
      return next;
    },
    firstSeen: (): Record<string, string> => readMap(store, FIRST_SEEN),
    /**
     * Notes when these items, the ones on Today now, were first on Today: one back after more than an hour away starts
     * again, so "On Today for 4 days" never spans days it was gone (FLO-3488 F19). Forgets ones first seen over a month ago
     * that aren't on Today now. An item missing only because what decides it wasn't read whole (`unsure`, given the lines
     * its check couldn't read when it was last on Today, kept from `unread`) hasn't left. Returns the first-seen times if
     * they changed, or null.
     */
    noteSeen(ids: readonly string[], now: string, unsure: (id: string, unreadThen: readonly string[]) => boolean = () => false,
      unread: readonly string[] = []): Record<string, string> | null {
      const known = readMap(store, FIRST_SEEN);
      const then = keepUnread(store, ids, unread);
      const gone = readMap(store, GONE);
      const back = ids.filter(id => known[id] && gone[id]);
      const again = back.filter(id => ms(now) - ms(gone[id]!) > AWAY_MS && valid(id, now));
      const left = Object.keys(known).filter(id => !ids.includes(id) && !gone[id] && !unsure(id, then[id] ?? []) && valid(id, now));
      const missing = ids.filter(id => !known[id] && valid(id, now));
      const stale = Object.entries(known).filter(([id, at]) => !ids.includes(id) && ms(now) - ms(at) > FORGET_AFTER_MS).map(([id]) => id);
      if (back.length || left.length || stale.some(id => gone[id])) {
        writeMap(store, GONE, Object.fromEntries([...Object.entries(gone).filter(([id]) => !back.includes(id) && !stale.includes(id)),
          ...left.filter(id => !stale.includes(id)).map(id => [id, now])].slice(-KEPT)));
      }
      if (!missing.length && !stale.length && !again.length) return null;
      const next = Object.fromEntries([...Object.entries(known).filter(([id]) => !stale.includes(id) && !again.includes(id)),
        ...[...missing, ...again].map(id => [id, now])].slice(-KEPT));
      writeMap(store, FIRST_SEEN, next);
      return next;
    },
    /**
     * Notes that these items, first seen on Today, have left it while Today isn't on screen (App.tsx), as a check read
     * whole says: Today, opened later, starts their age again if they are back (noteSeen, FLO-3488 F19).
     */
    noteAway(ids: readonly string[], now: string, unread: readonly string[] = []): void {
      const known = readMap(store, FIRST_SEEN), gone = readMap(store, GONE), then = readLists(store);
      // Only when nothing unread now was read when it was last on Today: then its going is no read that failed.
      const left = ids.filter(id => known[id] && !gone[id] && unread.every(k => (then[id] ?? []).includes(k)) && valid(id, now));
      if (left.length) writeMap(store, GONE, Object.fromEntries([...Object.entries(gone), ...left.map(id => [id, now])].slice(-KEPT)));
    },
    /**
     * Notes that these items are on Today again while Today isn't on screen (App.tsx): back within the hour, they never
     * left; after longer, their age starts now (noteSeen, FLO-3488 F19).
     */
    noteBack(ids: readonly string[], now: string, unread: readonly string[] = []): void {
      keepUnread(store, ids, unread);
      const known = readMap(store, FIRST_SEEN), gone = readMap(store, GONE);
      const back = ids.filter(id => known[id] && gone[id]);
      if (!back.length) return;
      const again = back.filter(id => ms(now) - ms(gone[id]!) > AWAY_MS && valid(id, now));
      writeMap(store, GONE, Object.fromEntries(Object.entries(gone).filter(([id]) => !back.includes(id))));
      if (again.length) writeMap(store, FIRST_SEEN, { ...known, ...Object.fromEntries(again.map(id => [id, now])) });
    },
    /** The Sunday as Today last showed it, with its marks (FLO-3488 F3). */
    sundayShown: (): SundayShown | null => readShown(store),
    /** Today shows `next`: compared with what it last showed, kept, and returned. */
    showSunday(next: SundayToShow): SundayShown {
      const prev = readShown(store);
      const kept = compareShown(prev, next);
      if (JSON.stringify(kept) !== JSON.stringify(prev)) store.set(SUNDAY_SHOWN, JSON.stringify({ version: 1, shown: kept }));
      return kept;
    },
    /**
     * The person has Services open, showing `seen` (App.tsx): what changed has been seen there, so Today's marks go, and
     * what it shows is kept as shown, so the next check is compared with it, never with what Today drew before.
     */
    servicesSeen(seen?: SundayToShow | null): void {
      const prev = readShown(store);
      const next = seen ? { ...compareShown(prev, seen), marks: {} } : prev ? { ...prev, marks: {} } : null;
      if (next && JSON.stringify(next) !== JSON.stringify(prev)) store.set(SUNDAY_SHOWN, JSON.stringify({ version: 1, shown: next }));
    },
    /**
     * A service no longer watched (Stop watching): what Today last showed of its plans goes (each role's number and mark,
     * and when it was checked), with their own items' times and the lines of theirs a check couldn't read. False when some
     * of it is still kept (a write lost, or storage that can't be read just now): the stop is tried again.
     */
    forgetPlans(plans: readonly string[]): boolean {
      const theirs = (id: string) => /^(?:sunday|roster|answers):/u.test(id) && plans.includes(id.slice(id.indexOf(":") + 1));
      const line = (key: string) => plans.includes(partOf(key));
      const without = <T,>(all: Record<string, T>, drop: (key: string) => boolean): Record<string, T> =>
        Object.fromEntries(Object.entries(all).filter(([k]) => !drop(k)));
      const shownLeft = (): SundayShown | null => {
        const shown = readShown(store);
        if (!shown || plans.includes(shown.plan_id)) return null;
        const checks = without(shown.checks ?? {}, id => plans.includes(id)), times = Object.values(checks);
        return { plan_id: shown.plan_id,
          // The newest of the checks that stay, when one of theirs went.
          checked_at: times.length && times.length < Object.keys(shown.checks ?? {}).length ? times.reduce((x, y) => ms(x) >= ms(y) ? x : y) : shown.checked_at,
          values: without(shown.values, line), marks: without(shown.marks, line), ...(times.length ? { checks } : {}) };
      };
      // What each record should hold: what Today reads of it, without theirs (so nothing Today no longer reads stays either).
      const left = (): [string, string][] => [
        ...[SET_ASIDE, FIRST_SEEN, GONE].map((key): [string, string] => [key, JSON.stringify({ version: 1, items: without(readMap(store, key), theirs) })]),
        [UNREAD_THEN, JSON.stringify({ version: 1, items: Object.fromEntries(Object.entries(without(readLists(store), theirs)).map(([id, keys]) => [id, keys.filter(k => !line(k))])) })],
        [SUNDAY_SHOWN, JSON.stringify({ version: 1, shown: shownLeft() })],
      ];
      const kept = (key: string) => store.strictGet ? store.strictGet(key) : store.get(key);
      const amiss = () => left().filter(([key, want]) => { const has = kept(key); return has !== null && has !== want; });
      try {
        for (const [key, want] of amiss()) store.set(key, want);
        return amiss().length === 0;
      } catch { return false; }
    },
  };
}

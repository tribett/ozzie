// Today: what needs the person, in the three settled groups (today-groups.ts says which item goes where),
// then the spoken briefing and what Ozzie read that needs nothing. Items can be set aside until later today,
// tomorrow or Monday on this Mac, never past their own deadline; they come back on their own, with their age.
import { isTimeZone } from "../../../core/src/church-time.js";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { evaluateAttentionImport, type AttentionFinding, type Message, type CalendarEvent } from "../../../core/src/attention-import/index.js";
import { exampleAttention } from "../../../core/src/example.js";
import { exampleMoment, exampleNow, exampleStore } from "./example-now.js";
import { readShort, roleWithService, rosterNeedsYou, rosterSummary, serviceOfTeam, sundayShownCount, teamUnlisted, unnumberedRoster, type Roster, type RosterRole, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { useAlsoOperations, useTeamServices } from "./team-labels.js";
import { MANY_SERVICES, partKey, withOthers } from "./services-merge.js";
import { partsUnread, type AlsoOperations, type SundayOperations } from "../../../core/src/operations-capture.js";
import { applyDecisions, type SundayDecision } from "../../../core/src/sunday-decisions.js";
import { Icon } from "./icons.js";
import { onPhone, phoneKind } from "./phone.js";
import { BriefingPanel } from "./briefing.js";
import type { Runner, RunnerView } from "./responsibility-runner.js";
import { NoticedCard, SwitchQuestionCard, watchLine, WriteUpBlock } from "./responsibility-views.js";
import { jobTitle, noticedChanges, noticedTitle, switchQuestionText, whenText } from "./responsibility-words.js";
import { browserStore, type KeyValueStore } from "./proactive.js";
import {
  ageText, backText, deadlineCap, CAN_SET_ASIDE, checkedText, checkIsOld, countText, decisionLines, DECISIONS_NAMED, eventDayText, firstStart, followUpsId, isFollowUps, followUpsText, GROUP_OF, groupToday, ledeText, markText, newestCheck, notesReadyText, oldestCheck, pageNotes, serviceChecks,
  progressEmptyText, regularLine, regularMissedText, setAsideChoices, sundayCountText, todayItems, todayMemory, type GroupId, type LedeDecision, type RegularCheck, type SundayShown,
  type TodayItem, type TodaySunday,
} from "./today-groups.js";
import { correctionFor, type FeedbackEntry, type FeedbackTarget } from "../../../core/src/finding-feedback.js";
import { FindingFeedback, useFeedback, type FeedbackControls, type FeedbackSource } from "./finding-feedback.js";
import { BriefingPreview, briefingPreviewTimes, SundayReadyBrief, type SundayReady } from "./sunday-ready.js";
import type { CalendarRead } from "../../../core/src/calendar/events.js";
import { CalendarGroup } from "./calendar-today.js";
import { AskedNote, CHECK_CONNECTION, CHECKING_LINE, checkLimit, HeadStatus, partNotChecked, STUCK_LINE, type AskedLine } from "./sunday-page.js";
import { useDay, type DayWords } from "./day-words.js";
import { CHOOSE_PLAN, DayName, dayName, eyeLine, OPEN_SERVICES, pageRef, SERVICES } from "./day-phrases.js";
import { SERVICES_PAGE } from "../../../core/src/service-day.js";
import { promise } from "./promises.js";
import { systemWords, useSystemWords, type SystemWords } from "./church-system.js";
import { useAnnounce } from "./announce.js";
import { NOT_YOUR_CHURCH, PHONE_ANSWER_TEXT, PhoneAnswer, type PhoneSkips } from "./phone-today.js";

/** Keeping watch, for Today: it comes to the person here first. */
export interface TodayWatch {
  view: RunnerView; now: string;
  onAutomatic: () => void; onOpen: (page: "sunday" | "automatic" | "connection") => void;
  /** Answers a job's question after a switch of church (responsibility-runner.ts answerSwitch). */
  runner?: Pick<Runner, "answerSwitch">;
}

const macZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const day = (iso: string, zone: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: zone });
const clock = (iso: string, zone: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone });
/** A zone's short name at a moment ("EST"): said beside the example's clock on a Mac on another one (FLO-3488 F1). */
const zoneName = (iso: string, zone: string) => new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }).formatToParts(new Date(iso)).find(p => p.type === "timeZoneName")?.value ?? "";
/** The fictional email import's own clock: its emails and calendar are written in Eastern ("7:00 p.m."). */
const tz = "America/New_York";
const stamp = (iso: string, zone: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: zone });
const isMessage = (s: Message | CalendarEvent): s is Message => "subject" in s;
const list = (items: string[]) => items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

const GROUPS: Readonly<Record<GroupId, { title: string; empty: string }>> = Object.freeze({
  attention: { title: "Needs your attention", empty: "Nothing needs your attention right now." },
  review: { title: "Ready to review", empty: "Nothing to review. Briefings and notes Ozzie prepares will be here." },
  // Said from what would start something (today-groups.ts progressEmptyText), never "nothing is under way" while the regular check runs.
  progress: { title: "In progress", empty: "" },
});

/** An email-and-calendar finding as Church rules see it: "This isn't right" sets it aside for that import. */
const attentionTarget = (f: AttentionFinding): FeedbackTarget => ({
  kind: "attention", key: f.id, occurrence: f.imported_at.slice(0, 10), facts: JSON.stringify([...f.source_ids].sort()), tone: "decision", scope: {},
});

/** An email that disagrees with the calendar, from the fictional import. */
function EmailCard({ finding, sources, titleId, age, now, zone, feedback = null, children }: {
  finding: AttentionFinding; sources: (Message | CalendarEvent)[]; titleId: string; age: string | null; feedback?: FeedbackControls | null; children?: ReactNode;
  /** The page's zone: the example church's own clock, as the header says it. */
  zone: string;
  /** The page's clock: the event's day is said from it ("tonight", "tomorrow"), never assumed (FLO-3488 F1). */
  now: string;
}) {
  const [open, setOpen] = useState(false);
  const event = sources.find(s => !isMessage(s) && finding.source_ids.includes(s.id)) as CalendarEvent | undefined;
  return <article className="find" aria-labelledby={titleId}>
    <div className="find-top">
      {/* Uncertain (its event has started, or a source is missing) it is Worth a look, as the briefing says (FLO-3488 F4). */}
      {finding.uncertain ? <span className="badge b-look" aria-hidden="true"><Icon name="eye" small />Worth a look</span>
        : <span className="badge b-attn" aria-hidden="true"><Icon name="flag" small />Needs a decision</span>}
      {/* One run of words, here and wherever a " · " joins some: TalkBack stops at each piece of a split one, and says
          "middle dot" on its own (issue 132). */}
      {event && <span className="find-where">{`${event.title} · ${clock(event.start_at, zone)} ${eventDayText(event.start_at, now, zone)} · ${event.location}`}</span>}
      {age && <span className="find-age">{age}</span>}
    </div>
    <h3 id={titleId} className="find-title">{finding.title}<HeadStatus words={finding.uncertain ? "Worth a look" : "Needs a decision"} /></h3>
    <p className="find-body">{finding.statement} {finding.why_now}</p>
    <p className="find-quote">{finding.communication}</p>
    <div className="find-next"><span className="find-next-l">Next step</span><span>{finding.next_step}</span></div>
    <div className="find-src">
      <button type="button" className="btn btn-quiet btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="info" small /> Why I flagged this</button>
      <span>{`Fictional import · ${stamp(finding.imported_at, zone)}`}</span>
      {open && <ul className="list why">
        <li><Icon name="dot" small />Rule: when a message and the calendar disagree about something happening soon, a person decides.</li>
        {finding.evidence.map(e => {
          const m = sources.find(s => s.id === e.message_id) as Message | undefined;
          return <li key={e.message_id + e.anchor.start}><Icon name="dot" small />Email “{m?.subject}”, received {m ? stamp(m.received_at, zone) : "—"}: “{e.anchor.quote}”</li>;
        })}
        {event && <li><Icon name="dot" small />Calendar “{event.title}”, last changed {stamp(event.modified_at, zone)}: still lists {event.location}, {event.status}.</li>}
        <li><Icon name="dot" small />Ozzie didn't mark anything read, move anything or change the calendar.</li>
      </ul>}
    </div>
    {/* Email and calendar bring no notices, so only "This isn't right" applies here. */}
    <FindingFeedback target={attentionTarget(finding)} feedback={feedback} urgency={false} occasion="for this import" source="what was imported" />
    {children}
  </article>;
}

/** "your Wednesday", or "your service(s)" when the service isn't on one day (or none is chosen yet). */
const yourService = (d: DayWords) => d.kind === "weekday" ? `your ${d.day}` : d.kind === "unknown" ? "your service" : "your services";
/** The not-connected card's title (spec §2, after the failures table), named by the watched service's day. */
export const connectTitle = (d: DayWords, system = "Planning Center") => `Connect ${system} to see ${yourService(d)}`;
/**
 * Its body: what connecting is, then the promise (promises.ts, never retyped). Another system connects with its own key.
 * `read`: a check of the church is still held (its connection ended while Ozzie is open), so the page may show some of it.
 */
export const connectBody = (w?: SystemWords, read = false): string => read ? connectBody(w).replace(/^Nothing on this page is about your church yet\. /u, "") : w?.unchosen
  ? `Nothing on this page is about your church yet. ${promise("systemsRead")}`
  // A phone's Planning Center sign-in page opens in a sheet over Ozzie, or in the browser where there is none (2026-12-10).
  : onPhone() && (!w || w.system === "planning-center")
  ? `Nothing on this page is about your church yet. Connecting is a sign-in to Planning Center, and ${promise("connectAnd")}`
  : w && w.system !== "planning-center"
  ? `Nothing on this page is about your church yet. Connecting takes a key from your church's ${w.name}, and Ozzie only reads it: it never changes anything in ${w.name}.`
  : `Nothing on this page is about your church yet. Connecting is a sign-in in your browser, and ${promise("connectAnd")}`;

/** The plain title of an item, for the set-aside list. Named by the watched service's real day (spec §5). */
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
/** One role a pastor should look at, with the names on this Mac: who hasn't answered, or that nobody has said yes. */
function needsYouLine(r: RosterRole, names: Readonly<Record<string, string>>): string {
  const who = (ids: string[]) => { const n = ids.map(id => (Object.hasOwn(names, id) && names[id]) || "Someone").sort((a, b) => a.localeCompare(b));
    return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n.at(-1)!}`; };
  const parts = [
    r.waiting.length ? `${who(r.waiting)} ${r.waiting.length === 1 ? "hasn't" : "haven't"} answered yet` : "",
    !r.yes.length && !r.waiting.length && r.declined.length ? `${who(r.declined)} said no, and nobody else on it has said yes` : "",
    !r.yes.length && !r.waiting.length && !r.declined.length && !r.unknown.length ? "nobody is listed yet" : "",
  ].filter(Boolean);
  return `${r.name}: ${parts.join("; ")}.`;
}
function itemTitle(item: TodayItem, now: string, d: DayWords, w: SystemWords = systemWords(null), roster: Roster | null = null, many = false): string {
  const s = item.subject;
  switch (s.type) {
    case "roster": return roster ? `On ${dayName(d)}, ${lowerFirst(rosterSummary(roster))}` : d.question;
    case "email": return s.finding.title;
    // Any kind of finding that needs a decision counts here, so the words don't assume positions.
    // More than one service watched (owner decision 2026-11-19): the count is across them all, so no one day is named.
    case "sunday": return many || severalDays(d) ? `${many ? "Your services" : DayName(d)} have ${sundayCountText(s.decisions)}.` : `${DayName(d)} has ${sundayCountText(s.decisions)}.`;
    case "sunday-unchecked": return d.question;
    case "follow-ups": return followUpsText(s.count);
    case "connect": return w.unchosen ? `Choose what your church uses to see ${yourService(d)}` : w.system === "genesis" ? "Connect Genesis to see what it shares" : connectTitle(d, w.name);
    case "choose-plan": return CHOOSE_PLAN;
    case "noticed": return noticedTitle(s.item, now, d);
    case "watching": return jobTitle(s.responsibility);
    // Genesis has no service to keep an eye on: its own reads are what runs (review of e9cbd97d, H1).
    case "regular": return w.system === "genesis" ? "Ozzie reads Genesis on its own" : eyeLine();
    case "answers": return `Waiting for an answer in ${w.name}`;
    case "job-question": return switchQuestionText(s.question).title;
  }
}

export interface AlsoCheck { plan_id: string; completed_at: string; times?: readonly string[] | null | undefined; time_zone?: string | null | undefined;
  /** A read of this check failed: what it shows isn't compared with what was shown (FLO-3488 F3). */
  failed?: boolean | undefined;
  plan: { starts_at?: string | null | undefined; date?: string | null | undefined } }
const NO_CHECKS: readonly AlsoCheck[] = [];
/** The ids of items a Sunday check decides (today-groups.ts todayItems). */
const SUNDAY_ITEM = /^(sunday|roster|answers):/u;
/**
 * Which of a check's own items are on Today, by id, as todayItems puts them there: its card when it has decisions, its
 * roster when a system that doesn't share needs has someone to look at instead, and its answers when Ozzie asked someone.
 * For App, which notes them leaving and coming back while Today isn't on screen (FLO-3488 F19).
 */
export function sundayItemIds(brief: SundayBrief, decided: { items: readonly { state: string; finding: { notification?: string | null; position?: unknown } }[] }, decisions: number): { all: string[]; on: string[] } {
  const id = brief.plan.id, roster = unnumberedRoster(brief);
  const on = [
    ...(decisions > 0 ? [`sunday:${id}`] : roster && rosterNeedsYou(roster).length > 0 ? [`roster:${id}`] : []),
    ...(decided.items.some(i => i.state !== "resolved" && i.finding.notification === "sent" && i.finding.position) ? [`answers:${id}`] : []),
  ];
  return { all: [`sunday:${id}`, `roster:${id}`, `answers:${id}`], on };
}
/** The Sunday card's rooms and follow-ups: each service's confirmed room overlaps on a line of its own, with its service. */
function cardOperations(operations: SundayOperations | null, also: AlsoOperations | undefined) {
  const found = (o: SundayOperations | null) => o && !o.stale ? o.result?.findings ?? [] : [];
  const confirmed = (o: SundayOperations | null) => found(o).filter(f => f.kind === "room-overlap" && f.certainty === "confirmed").length;
  const rooms = also ? [{ key: "rooms", service: also.first, count: confirmed(operations) },
    ...also.also.map(o => ({ key: partKey(o.plan_id, "rooms"), service: o.service, count: confirmed(o.operations) }))] : undefined;
  return { ops: { rooms: confirmed(operations), followUps: found(operations).filter(f => f.kind !== "room-overlap").length }, rooms };
}
/**
 * The rooms and follow-ups lines a check couldn't read whole, each part on its own (a read failed, timed out or was cut
 * short, or the check is out of date): their absence is no change (FLO-3488 F3). A part read whole with nothing found is
 * read: its line's absence is a real none. A part left out of the check (another service holds the day's rooms) or never
 * requested says nothing, so it is never unknown.
 */
export function unreadLines(operations: SundayOperations | null, also: AlsoOperations | undefined): string[] {
  return [...partsUnread(operations), ...(also?.also ?? []).filter(o => partsUnread(o.operations).includes("rooms")).map(o => partKey(o.plan_id, "rooms"))];
}
/** A check Today can compare with what it showed: every Services read whole, and current (FLO-3488 F3). */
export const briefReadWhole = (b: Pick<SundayBrief, "sources" | "stale" | "background_checks_unfinished">): boolean =>
  b.sources.failed.length === 0 && !b.stale && !b.background_checks_unfinished;
/**
 * The numbers the Sunday card's decision lines say, by line (FLO-3488 F3), as Today works them out: what Services shows is
 * kept as seen (App.tsx), so the next check is compared with it.
 */
export function sundayValues(items: Parameters<typeof decisionLines>[0], operations: SundayOperations | null, also: AlsoOperations | undefined): Record<string, number> {
  const { ops, rooms } = cardOperations(operations, also);
  return decisionLines(items, ops, "UTC", undefined, undefined, rooms, Infinity).values;
}
/** A plan whose times are spread over days is named as services ("These services have 2"); a weekend is one ("This weekend has 2"). */
const severalDays = (d: DayWords) => d.kind === "spread";
const NO_NAMES: Record<string, string> = {};
const NO_DECISIONS: readonly SundayDecision[] = [];
const NO_ENTRIES: readonly FeedbackEntry[] = [];
const NO_ASKED: readonly AskedLine[] = [];
/** Where the church's follow-ups are read from, as Ask's sources name it (core harness tools.ts). */
const FOLLOW_UPS_FROM = "Planning Center People";
/** A saved check shown on Today, with the time it was made (the service page's own words for it). */
export const savedLine = (iso: string) => `Saved copy of the check from ${new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.`;
export const START_TITLE = "Ozzie isn't set to start with this Mac";
export const START_BODY = "Ozzie can only check Planning Center while it is running, so after this Mac restarts nothing is checked until you open it. Start Ozzie with this Mac?";

export function TodayPage({ brief, onSunday, names = NO_NAMES, sundayDecisions = NO_DECISIONS, operations = null, watch = null, now: nowProp, zone: zoneProp, store: storeProp,
  feedback = null, example = false, church = null, calendar = null, regular = null, notConnected = null, passedAll = null, asked = NO_ASKED, onSundayCard,
  startQuestion = null, finish = null, moment = null, waiting = null, checking = false, stuck = null, services = 1, serviceLess = null, choosePlan = null,
  churchName = null, onFinding, skips = null, firstRead = null, notYours = null, startCards, onCheckNow = null, checkBusy = false, checkProblem = null,
  alsoChecks = NO_CHECKS, alsoUnread = false, notCounted, countedPlan, followUpsAt = null, organization = null }: {
  /**
   * Checks the watched service now: offered on the Sunday card when its check is older than the regular check's interval
   * (FLO-3488 F2). Null where no check can be started from here (the fictional example, not connected).
   */
  onCheckNow?: (() => void) | null;
  /** A check the person started is under way (Check now), and what went wrong with the last one, said beside Check now. */
  checkBusy?: boolean; checkProblem?: string | null;
  /**
   * Each other service watched, its own check's time and its times (services-merge.ts keeps only the first service's): the
   * Sunday card says the oldest check (F2), compares by the newest (F3), and is never set aside past any service's start (F9).
   */
  alsoChecks?: readonly AlsoCheck[];
  /** When the church's follow-ups were read, when that was by the check of a service that has passed: what is said is as old as they are. */
  followUpsAt?: string | null;
  /** The church the check is of, by its Planning Center id: its follow-ups are set aside for it alone. */
  organization?: string | null;
  /**
   * Another service watched whose check isn't on the card (not read yet since Ozzie opened, failed, or still of a plan it
   * moved on from): the card can't vouch for it, so Today says the picture isn't full and nothing about it leaves Today.
   */
  alsoUnread?: boolean;
  /** What is said of each service watched that isn't counted, for the briefings (core spoken-briefing.ts `notCounted`). */
  notCounted?: readonly string[] | undefined;
  /** The plan the first service is counted by (today-groups.ts TodayInput `countedPlan`). */
  countedPlan?: string | null | undefined;
  /** A phone's title line: the church in use, beside today's date (phone-native design 2). Null when none is known. */
  churchName?: string | null;
  /**
   * A phone's first read (getting started on a phone, 8; phone-start.tsx): the answer card while it reads, or what stopped
   * it, in the answer's place, and the "hasn't been checked yet" card it stands for left out. Null otherwise.
   */
  firstRead?: ReactNode;
  /** Phone-only cards go immediately under the real answer, before its finding lists. */
  startCards?: ((home: React.RefObject<HTMLHeadingElement | null>) => ReactNode) | undefined;
  /** While a phone's first answer is on screen: a quiet "Not your church?" under the church's name (plan T). */
  notYours?: (() => void) | null;
  /** A phone's row pressed: its finding as a sheet (App, phone-sheet.tsx), else the Services page at its card. */
  onFinding?: ((key: string) => void) | undefined;
  /**
   * "Skip it" on a phone (owner decision 2026-12-09): the findings skipped there, which its answer counts apart and lists
   * on its Skipped line with Undo (phone-today.tsx). The Sunday card's count and the folded report are as before.
   */
  skips?: PhoneSkips | null;
  /** Ozzie can't tell which of a day's B1 plans is the watched service: its sentence, and the way to Settings where the person chooses. */
  choosePlan?: { line: string; onSettings: () => void } | null;
  /**
   * A church whose system shares no volunteer schedules (Genesis, round 5): no service card, no unchecked service and no
   * spoken briefing of one; this shows what the system does share in their place.
   */
  serviceLess?: ReactNode;
  brief: SundayBrief | null; onSunday: () => void; names?: Record<string, string> | undefined; sundayDecisions?: readonly SundayDecision[];
  /** How many services Ozzie watches (owner decision 2026-11-19): with more than one, `brief` holds them all and no one day is named. */
  services?: number;
  /** Rooms, follow-ups and group meetings for the same check, so the briefing says what the Sunday page says. */
  operations?: SundayOperations | null;
  /** Keeping watch and what it noticed; null where it isn't available. */
  watch?: TodayWatch | null;
  /** This Mac's clock; set-aside items come back when it passes their time. */
  now?: string; zone?: string;
  /** Where set-aside and first-seen times are kept on this Mac. */
  store?: KeyValueStore;
  /** What the person tells Ozzie on finding cards, kept with the Church rules. */
  feedback?: FeedbackSource | null;
  /**
   * The fictional example is on (the person chose "See the fictional example"): its invented email-and-calendar items
   * (an invented church's inbox, including an email Ozzie ignores on purpose) show with it, and only then, so they never
   * sit on a real or a not-yet-connected Today (audit item 2).
   */
  example?: boolean;
  /**
   * "Ozzie isn't set to start with this Mac" (audit item 23): asked once on Today of an install set up before setup asked
   * it, while Ozzie doesn't start with the Mac. The switch changes only on the leader's click.
   */
  startQuestion?: { onYes: () => void; onNo: () => void; failed: boolean } | null;
  /** Opens Sunday at one card (its finding key, or "rooms" / "follow-ups"), with what to do there in view (audit item 17). */
  onSundayCard?: ((key: string) => void) | undefined;
  /** "Looks good — I'll send it" marks for the Sunday shown (App.tsx keeps them): said quietly on the Sunday card, with Undo. */
  asked?: readonly AskedLine[];
  /** Planning Center isn't connected and the example isn't on: Today says what to do next, with these two ways on. */
  notConnected?: { onConnect: () => void; onExample: () => void; read?: boolean } | null;
  /** What is said of the service watched when it was read and its day has passed, waited for or not (watched-state.ts `uncountedLine`). */
  passedAll?: string | null;
  /** The launch's check of this Mac's saved sign-in is under way: a quiet polite line, and never "not connected". */
  checking?: boolean;
  /** That check had no answer after 20 seconds: said, with "Check the connection" (review L6). */
  stuck?: (() => void) | null;
  /** People forms, Check-Ins and Registrations from the same check (church-reads-view.tsx), after the three groups. */
  church?: ReactNode;
  /**
   * The leader's own calendars (calendars.ts), once one is connected: "On your calendar" replaces the fictional
   * example. Shown on this Mac only; null when none is connected.
   */
  calendar?: { reads: readonly CalendarRead[]; reading: boolean; onSettings?: () => void } | null;
  /** Ozzie's hourly look at the watched service (Keeping watch): under In progress once it can run. Null in the example. */
  regular?: RegularCheck | null;
  /** "Finish setting up" (spec §4.1), at the top of Today above the three groups; App passes it while any item is open. */
  finish?: ReactNode;
  /** One line under it: a question at the moment it matters (spec §4.2), such as the phone notice. */
  moment?: ReactNode;
  /**
   * No next plan of the watched service yet (spec §5.3, move-on.ts `waitingText`): said in place of the unchecked card,
   * with no button. Null otherwise.
   */
  waiting?: string | null;
}) {
  const words = useDay();
  const w = useSystemWords();
  // A phone shows the service's answer and its rows in place of the Sunday card (phone-today.tsx); the Mac is unchanged.
  const phone = onPhone();
  const now = nowProp ?? watch?.now ?? new Date().toISOString();
  // The example's email import is written in Eastern ("scheduled for 7:00 p.m."), and the Mac's page says all its times
  // there, the header's too, with the zone named on a Mac on another (FLO-3488 F1). A service's own times stay on its
  // church's clock, as everywhere. A phone keeps this Mac's (phone-today.tsx).
  const zone = zoneProp ?? (example && !phone ? tz : macZone());
  // The import's email and calendar are said on its own clock on a phone too, as before, so "tonight" is its evening.
  const attentionZone = example && !zoneProp ? tz : zone;
  const store = storeProp ?? (example ? exampleStore() : browserStore);
  const { controls, notice } = useFeedback(feedback, names);
  const entries = feedback?.entries ?? NO_ENTRIES;
  const shift = exampleNow();
  // The fictional import is read at the visit's own moment, on its day (FLO-3488 F1): never another day's "tonight".
  const readAt = exampleMoment(nowProp ?? watch?.now);
  const imported = useMemo(() => evaluateAttentionImport(exampleAttention(shift, readAt)), [shift, readAt]);
  // "This isn't right" sets an email-and-calendar finding aside for that import, before grouping and in the briefing.
  const report = useMemo(() => imported.ok ? { ...imported, findings: imported.findings.filter(f => !correctionFor(entries, attentionTarget(f))) } : imported, [imported, entries]);
  const input = useMemo(() => exampleAttention(shift, readAt), [shift, readAt]);
  // Findings set aside by the person's Church rules are already out of the brief, so Sunday's count leaves them out too.
  const decided = useMemo(() => brief ? applyDecisions(brief, sundayDecisions) : null, [brief, sundayDecisions]);
  // With more than one service watched, each other service's own rooms and group meetings (services-merge.ts), counted
  // and said with its service as the Services page shows them; undefined with one service, which reads as before.
  const also = useAlsoOperations();
  const left = notCounted?.join("\n");
  // One of several services read in part is one not read whole, for the spoken line too (Codex review 5, M2).
  const inPart = alsoUnread || (services > 1 && Boolean(brief?.partial));
  const spoken = useMemo(() => {
    const more = { ...(also ? { alsoOperations: also } : {}), ...(left && !example ? { notCounted: left.split("\n") } : {}), ...(inPart && !example ? { unread: true } : {}) };
    if (!example) return { attention: null, sunday: brief, decided, ignoredInstructions: 0, quietCount: 0, operations, ...more };
    if (!report.ok) return null;
    const flagged = new Set(report.findings.flatMap(f => f.source_ids));
    const ignored = input.assertions.filter(a => a.kind === "untrusted-instruction").map(a => a.message_id);
    return { attention: report, sunday: brief, decided, ignoredInstructions: ignored.length,
      quietCount: report.sources.filter(s => !flagged.has(s.id) && !ignored.includes(s.id)).length, operations, ...more };
  }, [report, input, brief, decided, operations, example, also, left, inPart]);

  const memory = useMemo(() => todayMemory(store), [store]);
  const [setAside, setSetAside] = useState(() => memory.setAside());
  const [firstSeen, setFirstSeen] = useState(() => memory.firstSeen());
  // Said by the app's one status line (announce.tsx), which Today's own line became (accessibility audit S4).
  const setAnnouncement = useAnnounce();
  const headings = useRef<Partial<Record<GroupId, HTMLHeadingElement | null>>>({});
  const [focusGroup, setFocusGroup] = useState<GroupId | null>(null);
  /** A phone's "Today": where its answer sends the keyboard when nothing nearer is left (phone-today.tsx). */
  const phoneTitle = useRef<HTMLHeadingElement | null>(null);

  // A church system that doesn't share how many people each role needs (Breeze): who is on each role is what is known.
  const roster = unnumberedRoster(brief);
  // With more than one service watched, each role is said with its service (team-labels.ts); undefined with one.
  const teamServices = useTeamServices();
  // The same count as the Sunday page's headline and the sidebar: Services, rooms and follow-ups that need a decision.
  const sunday: TodaySunday | null = useMemo(() => brief && decided ? {
    plan_id: brief.plan.id, checked_at: brief.completed_at, decisions: withOthers(sundayShownCount(decided, operations), also?.also ?? []).decisions,
    // Its first time still to come: Sunday's items are never set aside past it (FLO-3488 F9).
    starts_at: firstStart([brief, ...alsoChecks], now),
    answers: [...new Set(decided.items.filter(i => i.state !== "resolved" && i.finding.notification === "sent")
      .flatMap(i => i.finding.position ? [roleWithService(i.finding.position.name, serviceOfTeam(i.finding.position.team_id, teamServices))] : []))],
    ...(roster ? { unknownNeed: { needsYou: rosterNeedsYou(roster).length > 0 } } : {}),
  } : null, [brief, decided, operations, roster, teamServices, also, now, alsoChecks]);
  // Each decision named on the Sunday card (audit item 17), in the Sunday page's order, and Worth a look counted apart.
  const named = useMemo(() => {
    if (!decided) return null;
    const { ops, rooms } = cardOperations(operations, also);
    // A phone lists every one as a row (phone-today.tsx); the Mac's Sunday card names the first few.
    const lines = decisionLines(decided.items, ops, brief?.time_zone ?? zone, words, teamServices, rooms, phone ? Infinity : DECISIONS_NAMED,
      f => !!brief && teamUnlisted(brief, f));
    return { ...lines, looks: withOthers(sundayShownCount(decided, operations), also?.also ?? []).looks };
  }, [decided, operations, brief, zone, words, teamServices, also, phone]);
  const toCard = onSundayCard ?? (() => onSunday());
  // What a newer check changed on the Sunday card since Today last showed it (FLO-3488 F3), until Services is opened.
  const values = named?.values;
  const checks = brief ? serviceChecks(brief.completed_at, alsoChecks) : null;
  const unknown = useMemo(() => unreadLines(operations, also), [operations, also]);
  const shownKey = brief && values ? JSON.stringify([brief.plan.id, checks, values, unknown]) : "";
  // Kept as the card is drawn, so the marks are there from its first frame: showing the same check again changes nothing
  // (compareShown), so this is safe to repeat. Worked out when the check or its numbers change, never on a tick of the clock.
  // A check with a read that failed (timed out, cut short) is no change: what it lacks is unknown, never gone.
  // A saved copy is a past check, never one that shows an item has left (Antigravity round 11).
  const readWhole = Boolean(brief) && briefReadWhole(brief!) && brief!.mode !== "recording" && !alsoChecks.some(c => c.failed) && !alsoUnread;
  const shownSunday: SundayShown | null = useMemo(() => brief && values && !phone && !readWhole ? memory.sundayShown() : brief && values && !phone ? memory.showSunday({ plan_id: brief.plan.id, checked_at: newestCheck(brief.completed_at, alsoChecks.map(c => c.completed_at)), values, checks: checks!, unknown }) : null,
    [shownKey, memory, readWhole]);
  const marks = shownSunday && brief && shownSunday.plan_id === brief.plan.id ? shownSunday.marks : {};
  // No service counted (its day has passed): the church's follow-ups are said on their own, as many as the one count holds.
  const followUps = brief ? 0 : cardOperations(operations, undefined).ops.followUps;
  const items = useMemo(() => todayItems({
    now, sunday, followUps, church: organization, watch: watch?.view ?? null, firstSeen, regular, notConnected: Boolean(notConnected) && !example, noService: Boolean(serviceLess) && !notConnected, choosePlan: example ? null : choosePlan?.line ?? null,
    ...(countedPlan === undefined ? {} : { countedPlan }),
    attention: example && report.ok ? { findings: report.findings, messages: report.sources.filter(isMessage), evaluated_at: report.evaluated_at, zone: attentionZone } : null,
  }), [now, sunday, followUps, organization, watch?.view, firstSeen, report, example, regular, notConnected, Boolean(serviceLess), choosePlan?.line, countedPlan]);
  const grouped = groupToday(items, setAside, now);
  // An item set aside past an hour before its deadline (set aside before the deadline was known, or before it moved
  // earlier) has its stored time brought to that hour as soon as the deadline is known, and within that hour is back for
  // good (FLO-3488 F9): a person who closes Ozzie meanwhile still finds it back by then, and it isn't hidden again later.
  const dueBack = JSON.stringify(items.flatMap(i => { const cap = setAside[i.id] ? deadlineCap(i, setAside[i.id]!, now) : null; return cap ? [[i.id, cap]] : []; }));
  useEffect(() => {
    const due = JSON.parse(dueBack) as [string, string][];
    if (!due.length) return;
    let next: Record<string, string> | null = null;
    for (const [id, cap] of due) next = cap === "back" ? memory.bringBack(id) : memory.setAsideUntil(id, cap, now);
    if (next) setSetAside(next);
  }, [dueBack, memory, now]);
  // Another memory (the example opened or left while Today stays on screen): what is kept is that memory's own.
  const memoryShown = useRef(memory);
  useEffect(() => {
    if (memoryShown.current === memory) return;
    memoryShown.current = memory;
    setSetAside(memory.setAside()); setFirstSeen(memory.firstSeen()); setJustAside(null);
  }, [memory]);

  // Ages for items without a time of their own start when they are first on Today on this Mac, and again when one comes
  // back after time away (FLO-3488 F19).
  // The Sunday's own items (its card, its roster, its answers) are missing for an out-of-date, failed or unloaded check, or
  // one whose rooms or follow-ups couldn't be read, only because it says nothing: they haven't left (Fable, Antigravity
  // round 8 and 9).
  // A line unread now that was unread when the item was last on Today too (a part refused on every check) never held it
  // there, so its going is sure (Fable round 10).
  const onToday = items.filter(i => i.onToday).map(i => i.id).join("|");
  const unknownKey = unknown.join("\n");
  // The follow-ups' own item goes only once a check read them all, whether or not any service's is on the card.
  const followUpsRead = operations !== null && !unknown.includes("follow-ups");
  useEffect(() => {
    const unread = unknownKey ? unknownKey.split("\n") : [];
    const changed = memory.noteSeen(onToday ? onToday.split("|") : [], now,
      (id, then) => isFollowUps(id) ? !followUpsRead || id !== followUpsId(organization) : SUNDAY_ITEM.test(id) && (!readWhole || unread.some(k => !then.includes(k))), unread);
    if (changed) setFirstSeen(changed);
    // Runs when what is on Today changes, or what a check read, not on every tick of `now`.
  }, [onToday, memory, readWhole, unknownKey, followUpsRead, organization]);
  // After setting an item aside or bringing it back, focus lands on its group's heading rather than nowhere.
  useEffect(() => { if (focusGroup) { headings.current[focusGroup]?.focus(); setFocusGroup(null); } }, [focusGroup]);

  // "Preview this briefing" on the morning briefing's card: which responsibility's preview is open.
  const [previewing, setPreviewing] = useState<string | null>(null);
  // The item just set aside: one line where its card was, with Undo, until the next action or about 10 seconds (FLO-3488
  // F10), so a sighted person sees it worked. The set-aside list below has it all along; the announcement stays.
  const [justAside, setJustAside] = useState<{ item: TodayItem; until: string } | null>(null);
  useEffect(() => {
    if (!justAside) return;
    const done = () => setJustAside(null);
    // Folded by time while the keyboard is on its Undo: the keyboard goes to the group's heading, without moving the page.
    const timer = setTimeout(() => {
      if ((document.activeElement as { closest?: (s: string) => unknown } | null)?.closest?.(".today-just-aside")) headings.current[GROUP_OF[justAside.item.state]]?.focus({ preventScroll: true });
      done();
    }, JUST_ASIDE_MS);
    // The next press or key anywhere else folds it away; its own Undo does its own thing first.
    // After a click, never on the press: the line going away moves what is under the pointer before the click lands.
    const away = (e: Event) => { if (!(e.target as { closest?: (s: string) => unknown } | null)?.closest?.(".today-just-aside")) done(); };
    document.addEventListener("click", away, true);
    document.addEventListener("keydown", away, true);
    return () => { clearTimeout(timer); document.removeEventListener("click", away, true); document.removeEventListener("keydown", away, true); };
  }, [justAside]);
  const putAside = (item: TodayItem, until: string) => {
    setSetAside(memory.setAsideUntil(item.id, until, now));
    setAnnouncement(`Set aside. ${backText(until, now, zone)}.`);
    // A phone's Today keeps its own (phone-today.tsx): the keyboard goes to the group's heading. On the Mac it goes to the
    // line's Undo, where the card was, so the page stays where the person was looking.
    if (phone) setFocusGroup(GROUP_OF[item.state]);
    else setJustAside({ item, until });
  };
  // The line stays only while its item is still set aside: decided elsewhere, or back by its deadline, it folds, and a
  // keyboard left with nowhere goes to the group's heading (FLO-3488 review).
  const asideGone = justAside !== null && !grouped.setAside.some(e => e.item.id === justAside.item.id);
  useEffect(() => {
    if (!asideGone || !justAside) return;
    const active = document.activeElement as (Element & { closest?: (s: string) => unknown }) | null;
    if (!active || active === document.body || active.closest?.(".today-just-aside")) headings.current[GROUP_OF[justAside.item.state]]?.focus({ preventScroll: true });
    setJustAside(null);
  }, [asideGone, justAside]);
  const bringBack = (item: TodayItem) => {
    setJustAside(null);
    setSetAside(memory.bringBack(item.id));
    const group = GROUP_OF[item.state];
    setAnnouncement(`Back in ${GROUPS[group].title}.`);
    setFocusGroup(group);
  };

  const flagged = new Set(report.ok ? report.findings.flatMap(f => f.source_ids) : []);
  const injected = input.assertions.filter(a => a.kind === "untrusted-instruction");
  const quiet = report.ok ? report.sources.filter(s => !flagged.has(s.id) && !injected.some(a => a.message_id === s.id)) : [];
  const open = watch?.onOpen ?? ((page: "sunday" | "automatic" | "connection") => { if (page === "sunday") onSunday(); });
  // Thursday's briefing carries the full Sunday Ready brief from the Sunday on screen (NoticedCard shows it only there), and
  // the preview of a briefing shows the same one.
  const ready: SundayReady = { brief, decisions: sundayDecisions, operations, names, onSunday, waiting: waiting ?? passedAll, notCounted, unread: alsoUnread };
  const sundayReady = <SundayReadyBrief {...ready} />;

  /**
   * Setting an item aside, for one that waits on the person: its choices, each described by the item's title, and none
   * that would bring it back after its deadline (FLO-3488 F9).
   */
  const laterFor = (item: TodayItem, titleId: string) => {
    const choices = CAN_SET_ASIDE[GROUP_OF[item.state]] ? setAsideChoices(now, zone, item.deadline ?? null) : [];
    return choices.length > 0 && <div className="today-later" role="group" aria-label="Set aside">
      {choices.map(c => <button key={c.label} type="button" className="btn btn-quiet btn-sm" aria-describedby={titleId} onClick={() => putAside(item, c.until)}>
        <Icon name="clock" small />{c.label}</button>)}
    </div>;
  };
  /** Where a service was read, and when (FLO-3488 F2): "Planning Center Services · Checked 8:06 AM", in one run of words. */
  const checkedAt = brief ? oldestCheck(brief.completed_at, [...alsoChecks.map(c => c.completed_at), ...(followUpsAt ? [followUpsAt] : [])]) : null;
  const old = checkedAt ? checkIsOld(checkedAt, now, regular) : false;
  const where = checkedAt ? `${w.services} · ${checkedText(checkedAt, now, zone)}` : w.services;
  // After Check now succeeds its button goes: focus moves to the new time, which a screen reader then says (FLO-3488 F2).
  const whereRef = useRef<HTMLSpanElement | null>(null);
  const checkFocused = useRef(false);
  // Check now is offered for an old check or one that failed, and stays while the check it started runs (starting it clears
  // the last problem): pressed for a failed check, it says "Checking now…" and keeps focus (Fable, Antigravity round 11).
  const busyNow = Boolean(regular?.running || checkBusy);
  const offered = useRef(false);
  const offering = old || Boolean(checkProblem) || (busyNow && offered.current);
  offered.current = offering;
  useEffect(() => {
    if (offering || !checkFocused.current) return;
    checkFocused.current = false;
    const active = typeof document === "undefined" ? null : document.activeElement;
    // On the calm line the time goes with the button: the keyboard goes to the group's heading then.
    if (!active || active === document.body) (whereRef.current ?? headings.current.attention)?.focus({ preventScroll: true });
  }, [offering]);
  const whereSpan = <span ref={whereRef} tabIndex={onCheckNow ? -1 : undefined} className={`find-where${old ? " is-old" : ""}`}>{where}</span>;
  // An old check says so in the attention colour, with a way to check now; while a check runs, the button says so and
  // keeps focus, and one that went wrong says why here, where it was started, as a status a screen reader hears.
  // A check that failed offers it too, though the check shown is recent: another service's may be the one that failed.
  const checkNow = offering && (onCheckNow ? <><button type="button" className="btn btn-quiet btn-sm" aria-disabled={busyNow || undefined}
      onBlur={e => { if (e.relatedTarget !== null) checkFocused.current = false; }}
      onClick={busyNow ? undefined : () => { checkFocused.current = true; onCheckNow(); }}>{busyNow ? CHECKING_NOW : "Check now"}</button>
      <span role="status" className="small today-check-problem">{busyNow ? "" : checkProblem}</span></>
    : busyNow && <span className="small find-checking">{CHECKING_NOW}</span>);
  // Lines past the named ones that a newer check changed or added are counted, so no change goes unsaid (FLO-3488 F3).
  // Counted in decisions, as "more" is: a rooms or follow-ups line stands for its number of them.
  const hiddenMarks = named ? Object.keys(marks).reduce((n, k) => n + (named.hidden[k] ?? 0), 0) : 0;
  const card = (item: TodayItem) => {
    const titleId = `today-${item.id.replace(/[^\w-]/gu, "-")}`;
    const age = item.clock ? ageText(item, item.clock.now, item.clock.zone) : ageText(item, now, zone);
    const later = laterFor(item, titleId);
    const s = item.subject;
    switch (s.type) {
      case "email": return <EmailCard key={item.id} finding={s.finding} sources={report.ok ? report.sources : []} titleId={titleId} age={age} now={now} zone={attentionZone} feedback={controls}>
        <p className="small fictional-note"><Icon name="info" small />Fictional import: invented email and calendar records for “{input.workspace_id === "harbor" ? "Harbor Example Church" : input.workspace_id}”. Not a connected mailbox.</p>
        {later}</EmailCard>;
      case "sunday": {
        // A Keep Sunday covered report about this Sunday is folded in here (today-groups.ts): when, what changed, notes ready.
        const changes = s.noticed ? noticedChanges(s.noticed, names, words) : [];
        const notes = s.noticed ? pageNotes(s.noticed) : 0;
        return <article key={item.id} className="find" aria-labelledby={titleId}>
          <div className="find-top"><span className="badge b-attn" aria-hidden="true"><Icon name="flag" small />Needs a decision</span>
            {s.noticed?.overnight && <span className="badge b-muted"><Icon name="clock" small />Overnight</span>}
            {whereSpan}{checkNow}{age && <span className="find-age">{age}</span>}</div>
          <h3 id={titleId} className="find-title">{itemTitle(item, now, words, w, null, services > 1)}<HeadStatus words="Needs a decision" /></h3>
          {/* Keep Sunday covered's write-up of its run leads the card, or says quietly why there is none (audit item 6). */}
          {s.noticed && <WriteUpBlock item={s.noticed} writeup={s.writeup} names={names} now={now} />}
          {named && named.named.length > 0 && <ul className="list today-decisions">{named.named.map((l, i) => <li key={l.slot ?? l.key}>
            {/* A line a newer check changed or added says so, until Services is opened (FLO-3488 F3). */}
            <span id={`${titleId}-d${i}`}>{l.text}{marks[l.slot ?? l.key] && <>{" "}<span className="badge b-attn today-mark">{markText(marks[l.slot ?? l.key]!, now, zone)}</span></>}</span>
            <button type="button" className="btn btn-quiet btn-sm" aria-describedby={`${titleId}-d${i}`} onClick={() => toCard(l.key)}>{l.people ? "See who could help" : `Open in ${SERVICES_PAGE}`}</button>
          </li>)}</ul>}
          {named && named.more > 0 && <p className="small">And {named.more} more on {services > 1 ? pageRef() : dayName(words)}{hiddenMarks > 0
            ? `, ${hiddenMarks} of them new or changed since an earlier check` : ""}.</p>}
          {named && named.looks > 0 && <p className="small today-looks">Also {named.looks === 1 ? "1 thing" : `${named.looks} things`} worth a look on {services > 1 ? pageRef() : dayName(words)}.</p>}
          {s.noticed && <p className="find-body">Ozzie noticed this at {whenText(s.noticed.at, now)} while keeping an eye on {SERVICES}.</p>}
          {changes.length > 0 && <ul className="list">{changes.map(c => <li key={c}><Icon name="dot" small />{c}</li>)}</ul>}
          {notes > 0 && <p className="today-notes"><span className="badge b-ok"><Icon name="check" small />Notes ready</span><span>{notesReadyText(notes)}</span></p>}
          {asked.length > 0 && <div className="stack-tight">{asked.map(l => <AskedNote key={l.key + l.person_id} line={l} onUndone={() => setFocusGroup(GROUP_OF[item.state])} />)}</div>}
          <div className="find-next"><button type="button" className="btn btn-secondary btn-sm" aria-describedby={titleId} onClick={onSunday}>{OPEN_SERVICES}</button></div>
          {later}
        </article>;
      }
      // A church system that doesn't share how many people each role needs: what is known, and what needs a look.
      case "roster": return roster && <article key={item.id} className="find" aria-labelledby={titleId}>
        <div className="find-top"><span className="badge b-look" aria-hidden="true"><Icon name="eye" small />Worth a look</span>
          {phone ? <span className="find-where">{w.services}</span> : <>{whereSpan}{checkNow}</>}{age && <span className="find-age">{age}</span>}</div>
        <h3 id={titleId} className="find-title">{itemTitle(item, now, words, w, roster, services > 1)}<HeadStatus words="Worth a look" /></h3>
        <ul className="list today-decisions">{rosterNeedsYou(roster).map(r => <li key={r.position_id}><span>{needsYouLine(r, names)}</span></li>)}</ul>
        <p className="find-body">{brief?.source ?? w.name} doesn't share how many people each role needs, so Ozzie can't say whether {words.thisOne} is covered.</p>
        <div className="find-next"><button type="button" className="btn btn-secondary btn-sm" aria-describedby={titleId} onClick={onSunday}>{OPEN_SERVICES}</button></div>
        {later}
      </article>;
      // No next plan of the watched service yet (move-on.ts): said plainly, with nothing to press; Ozzie looks again each hour.
      case "sunday-unchecked": return waiting ? <article key={item.id} className="find" aria-labelledby={titleId}>
        <div className="find-top"><span className="badge b-muted"><Icon name="clock" small />Waiting for a plan</span><span className="find-where">{w.services}</span></div>
        <h3 id={titleId} className="find-title">{waiting}</h3>
      </article> : <article key={item.id} className="find" aria-labelledby={titleId}>
        <div className="find-top"><span className="badge b-muted"><Icon name="sun" small />{words.page}</span><span className="find-where">{w.services}</span></div>
        <h3 id={titleId} className="find-title">{words.question}</h3>
        <p className="find-body">{passedAll ?? `${DayName(words)} hasn't been checked yet.`}</p>
        <div className="find-next"><button type="button" className="btn btn-secondary btn-sm" aria-describedby={titleId} onClick={onSunday}>{OPEN_SERVICES}</button></div>
        {later}
      </article>;
      // With no service to count: the church's follow-ups in the Sunday card's own line, opened where that line opens them.
      case "follow-ups": return <article key={item.id} className="find" aria-labelledby={titleId}>
        <div className="find-top"><span className="badge b-attn" aria-hidden="true"><Icon name="flag" small />Needs a decision</span>{age && <span className="find-age">{age}</span>}
          {followUpsAt && <span className="find-where">{`${FOLLOW_UPS_FROM} · ${checkedText(followUpsAt, now, zone)}`}</span>}</div>
        <h3 id={titleId} className="find-title">{itemTitle(item, now, words, w)}<HeadStatus words="Needs a decision" /></h3>
        <div className="find-next"><button type="button" className="btn btn-secondary btn-sm" aria-describedby={titleId} onClick={() => toCard("follow-ups")}>{`Open in ${SERVICES_PAGE}`}</button></div>
        {later}
      </article>;
      case "connect": return notConnected && <article key={item.id} className="find today-connect" aria-labelledby={titleId}>
        <div className="find-top"><span className="badge b-muted"><Icon name="link" small />Not connected yet</span><span className="find-where">{w.name}</span></div>
        <h3 id={titleId} className="find-title">{itemTitle(item, now, words, w, null, services > 1)}</h3>
        <p className="find-body">{connectBody(w, notConnected.read)}</p>
        <div className="find-next">
          <button type="button" className="btn btn-primary btn-sm" aria-describedby={titleId} onClick={notConnected.onConnect}>{w.connect}</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={notConnected.onExample}>See an example church first</button>
        </div>
      </article>;
      // A setup card, badged as the others are: what Ozzie is waiting for, never the findings' "Needs a decision" (issue 58).
      case "choose-plan": return <article key={item.id} className="find" aria-labelledby={titleId}>
        <div className="find-top"><span className="badge b-muted"><Icon name="clock" small />Waiting for your choice</span><span className="find-where">{w.name}</span></div>
        <h3 id={titleId} className="find-title">{CHOOSE_PLAN}</h3>
        <p className="find-body">{s.line}</p>
        {choosePlan && <div className="find-next"><button type="button" className="btn btn-secondary btn-sm" aria-describedby={titleId} onClick={choosePlan.onSettings}>Open Settings</button></div>}
      </article>;
      case "noticed": return watch && <NoticedCard key={item.id} item={s.item} view={watch.view} names={names} now={now} onOpen={open} titleId={titleId} age={age}
        prepared={item.state === "prepared"} sundayReady={sundayReady}>{later}</NoticedCard>;
      case "watching": {
        const r = s.responsibility;
        return <article key={item.id} className="find today-watch" aria-labelledby={titleId}>
          <div className="find-top"><span className={`badge ${r.status === "paused" || watch?.view.paused_all ? "b-muted" : "b-ok"}`}><Icon name="repeat" small />
            {r.status === "paused" || watch?.view.paused_all ? "Paused" : "Keeping an eye on it"}</span>{age && <span className="find-age">{age}</span>}</div>
          <h3 id={titleId} className="find-title">{jobTitle(r)}</h3>
          {watch && <p className="find-body">{watchLine(r, watch.view, now)}</p>}
          {s.notes.length > 0 && <ul className="list resp-problems">{s.notes.map(n => <li key={n.id}><Icon name="clock" small />
            {n.overnight && <span className="badge b-muted">Overnight</span>}{noticedTitle(n, now, words)}</li>)}</ul>}
          {r.template === "morning-briefing" && <div className="find-next">
            <button type="button" className="btn btn-secondary btn-sm" aria-expanded={previewing === r.id} aria-controls={`${titleId}-preview`} aria-describedby={titleId}
              onClick={() => setPreviewing(previewing === r.id ? null : r.id)}>{previewing === r.id ? "Hide the preview" : "Preview this briefing"}</button></div>}
          {r.template === "morning-briefing" && previewing === r.id && <div id={`${titleId}-preview`}>
            <BriefingPreview {...briefingPreviewTimes(r, now, zone, r.status === "active" && !watch?.view.paused_all ? watch?.view.next[r.id] ?? null : null)} {...ready} /></div>}
        </article>;
      }
      case "regular": {
        const missed = regularMissedText(s.check, now, zone);
        return <article key={item.id} className="find today-watch" aria-labelledby={titleId}>
          <div className="find-top"><span className={`badge ${s.check.paused ? "b-muted" : "b-ok"}`}><Icon name="repeat" small />{s.check.paused ? "Paused" : "Always on"}</span>
            <span className="find-where">{w.services}</span></div>
          <h3 id={titleId} className="find-title">{itemTitle(item, now, words, w)}</h3>
          <p className="find-body">{regularLine(s.check, now, zone, w.name)}</p>
          {missed && <ul className="list resp-problems"><li><Icon name="clock" small />{missed}</li></ul>}
        </article>;
      }
      // A job paused by a switch of church: its one question, answered here or on Keeping watch.
      case "job-question": return <SwitchQuestionCard key={item.id} question={s.question} runner={watch?.runner ?? {}} age={age}
        onAnswered={() => setFocusGroup(GROUP_OF[item.state])}>{later}</SwitchQuestionCard>;
      case "answers": return <article key={item.id} className="find" aria-labelledby={titleId}>
        <div className="find-top"><span className="badge b-muted"><Icon name="clock" small />Waiting for an answer</span>
          <span className="find-where">{w.services}</span>{age && <span className="find-age">{age}</span>}</div>
        <h3 id={titleId} className="find-title">{itemTitle(item, now, words, w, null, services > 1)}</h3>
        <p className="find-body">{w.name} shows a request was sent for {list(s.positions)} and hasn't been accepted yet.</p>
        <div className="find-next"><button type="button" className="btn btn-secondary btn-sm" aria-describedby={titleId} onClick={onSunday}>{OPEN_SERVICES}</button></div>
      </article>;
    }
  };

  const group = (id: GroupId, extra?: ReactNode) => {
    // On a phone the Sunday card's answer and rows lead the page, so the card isn't drawn again, nor an empty group; while
    // the first read fills the answer in, neither is the card saying the service hasn't been checked yet.
    const shown = grouped[id].filter(i => !(phoneAnswer && i.subject.type === "sunday") && !(phone && firstRead && i.subject.type === "sunday-unchecked"));
    if (phone && shown.length === 0 && !extra) return null;
    // The item just set aside keeps its place for a moment, as one line with Undo (FLO-3488 F10).
    const here = justAside && !asideGone && GROUP_OF[justAside.item.state] === id ? justAside : null;
    const place = here ? items.filter(i => i.id === here.item.id || shown.includes(i)) : shown;
    return <section key={id} className={`today-group today-${id}`} aria-labelledby={`today-group-${id}`}>
      {/* Needs your attention has no count beside it: the lede counts its decisions (FLO-3488 F4). Elsewhere the count is
          said after a pause, never run into the title (F17). */}
      <h2 id={`today-group-${id}`} className="h3 today-group-h" tabIndex={-1} ref={el => { headings.current[id] = el; }}>
        {GROUPS[id].title}{(id !== "attention" || phone) && <span className="today-count"><span className="sr-only">, </span>{countText(shown.length)}</span>}</h2>
      {shown.length === 0 && !here && <p className="today-empty">{id === "progress" ? progressEmptyText(regular, example, w)
        : id === "attention" && (limited || sunday?.unknownNeed) ? "Nothing Ozzie can check needs your attention right now." : GROUPS[id].empty}</p>}
      {place.map(i => here && i.id === here.item.id ? <JustAside key={`aside-${i.id}`} until={here.until} now={now} zone={zone} onUndo={() => bringBack(i)} /> : card(i))}
      {extra}
    </section>;
  };

  // Never "nothing needs a decision" for a church system that doesn't share how many people each role needs (round 5):
  // what is known, and that Ozzie can't say whether it is covered. The card above says it when someone needs a look.
  // A check out of date or read in part (its Services, its rooms or follow-ups, or another service's check) can't vouch for
  // "nothing": the lede and the empty attention line say what Ozzie can check, as the calm line says why (Fable round 9,
  // Antigravity round 10).
  // One of several services read in part says so too, as Services' line of them all does (Codex review 5, M2); one alone
  // as its own page's headline says it, and a phone names the gap itself (owner decision 2026-12-09).
  // (On a Mac, one read short by more than a repeating blockout too, as its page's headline says: Codex review 7, #11.)
  const partUnread = unknown.length > 0 || alsoUnread || (!phone && Boolean(brief && (services > 1 ? brief.partial : readShort(brief))));
  // A saved copy that is old is out of date as a live check is (Antigravity round 11).
  const limitBrief = brief && brief.mode === "recording" && old ? { ...brief, stale: true } : brief;
  // Another service's is said of them all, never of the day of the one service counted.
  const partWords = partNotChecked(alsoUnread ? MANY_SERVICES : words);
  const limited = Boolean(limitBrief && (checkLimit(limitBrief, words) || partUnread));
  const sundayCalm = brief && sunday && sunday.decisions === 0 && !sunday.unknownNeed?.needsYou && <><p className="today-calm"><Icon name="sun" small />
    <span>{checkLimit(limitBrief, words) ?? (partUnread ? partWords : roster ? `On ${dayName(words)}, ${lowerFirst(rosterSummary(roster))} ${brief.source ?? w.name} doesn't share how many people each role needs, so Ozzie can't say whether ${words.thisOne} is covered.`
      : services > 1 ? "Nothing in your services needs a decision." : `Nothing on ${dayName(words)} needs a decision.`)}</span>
    {/* As of an old check, or one out of date, that says when it was, as the card would (FLO-3488 F2). A check out of date
        or read in part says so, as Services' lede does (checkLimit), never "nothing needs a decision" (Fable, Antigravity
        rounds 8 and 9). */}
    {!phone && (old || onCheckNow || brief.stale) && <>{whereSpan}{checkNow}</>}<button type="button" className="btn btn-quiet btn-sm" onClick={onSunday}>{OPEN_SERVICES}</button></p>
    {/* With no Sunday card, what the leader said they'd send is said here instead. */}
    {asked.length > 0 && <div className="stack-tight">{asked.map(l => <AskedNote key={l.key + l.person_id} line={l} onUndone={() => setFocusGroup("attention")} />)}</div>}</>;
  // On a phone the Sunday card isn't drawn (its answer and rows lead the page), so the Keep Sunday covered report folded
  // into it (today-groups.ts) is said in the answer instead, in the card's own words: its write-up, when Ozzie noticed it,
  // what changed, notes ready, and setting it aside, which takes the report to the set-aside list (the answer stays).
  const sundayItem = phone ? grouped.attention.find(i => i.subject.type === "sunday") : undefined;
  const phoneReport = sundayItem?.subject.type === "sunday" && sundayItem.subject.noticed ? (() => {
    const s = sundayItem.subject, noticed = sundayItem.subject.noticed!;
    const changes = noticedChanges(noticed, names, words);
    const notes = pageNotes(noticed);
    return <div className="phone-report">
      {noticed.overnight && <span className="badge b-muted"><Icon name="clock" small />Overnight</span>}
      <WriteUpBlock item={noticed} writeup={s.writeup} names={names} now={now} />
      <p className="find-body">Ozzie noticed this at {whenText(noticed.at, now)} while keeping an eye on {SERVICES}.</p>
      {changes.length > 0 && <ul className="list">{changes.map(c => <li key={c}><Icon name="dot" small />{c}</li>)}</ul>}
      {notes > 0 && <p className="today-notes"><span className="badge b-ok"><Icon name="check" small />Notes ready</span><span>{notesReadyText(notes)}</span></p>}
      {laterFor(sundayItem, PHONE_ANSWER_TEXT)}
    </div>;
  })() : null;
  // A phone's answer: for a checked service whose roles say how many they need (a roster's card stays as it is).
  const phoneAnswer = phone && brief && decided && sunday && named && !roster ? <PhoneAnswer brief={brief} items={decided.items} lines={named.named}
    decisions={sunday.decisions} looks={named.looks} names={names} words={words} w={w} zone={brief.time_zone ?? zone} many={services > 1} unread={partUnread ? partWords : null}
    source={brief.mode === "recording" ? savedLine(brief.completed_at)
      : `${brief.source ?? w.name} · Checked ${new Date(checkedAt ?? brief.completed_at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}`}
    onRow={onFinding ?? toCard} onServices={onSunday} asked={asked} report={phoneReport} skips={skips} title={phoneTitle} afterAnswer={startCards?.(phoneTitle)} /> : null;
  /**
   * The decisions the lede names, as the cards count them (FLO-3488 F4): the email's event by its day ("Tonight's volunteer
   * orientation needs a decision"), and Sunday's count, the same number as its card and the Services count in the sidebar.
   */
  const ledeDecision = (item: TodayItem): LedeDecision | null => {
    const s = item.subject;
    if (s.type === "sunday") return services > 1 ? { subject: "Your services", n: s.decisions, plural: true } : { subject: DayName(words), n: s.decisions, plural: severalDays(words) };
    if (s.type !== "email" || s.finding.uncertain) return null;
    const event = report.ok ? report.sources.find(x => !isMessage(x) && s.finding.source_ids.includes(x.id)) as CalendarEvent | undefined : undefined;
    if (!event) return { subject: "An email" };
    const what = `${event.title.charAt(0).toLowerCase()}${event.title.slice(1)}`;
    // Named by its day only while it is still to come and within the week ("Tonight's", "Saturday's"); once it has started,
    // or further off, by what it is, so the lede never says "tonight's" of one that has passed.
    const day = eventDayText(event.start_at, now, attentionZone);
    if (Date.parse(event.start_at) <= Date.parse(now) || day.includes(",")) return { subject: `The ${what}` };
    return { subject: `${day.charAt(0).toUpperCase()}${day.slice(1)}'s ${what}` };
  };
  const progressMore = watch && <div className="today-more">
    <button type="button" className="btn btn-quiet btn-sm" onClick={watch.onAutomatic}>
      {grouped.progress.some(i => i.subject.type === "watching") ? "Change what Ozzie keeps an eye on" : "See what Ozzie can keep an eye on"}</button></div>;

  return <div className={`col today${phone ? " phone-today" : ""}`}>
    {phone ? <div className="phone-title"><h1 className="h1" ref={phoneTitle} tabIndex={-1}>Today</h1><p className="phone-sub">{[churchName, day(now, zone)].filter(Boolean).join(" · ")}</p>
      {notYours && <button type="button" className="btn btn-quiet btn-sm phone-not-yours" onClick={notYours}>{NOT_YOUR_CHURCH}</button>}</div>
      : <><p className="eyebrow">{`${day(now, zone)} · ${clock(now, zone)}${example && !zoneProp && macZone() !== zone ? ` ${zoneName(now, zone)}` : ""}`}</p>
        <h1 className="h1">What needs you today</h1>
        <p className="lede">{ledeText(grouped, Boolean(sunday?.unknownNeed) || limited, ledeDecision)}</p></>}
    {/* A phone's answer comes first, under the title (owner decision 2026-12-09, design 2); the Mac never draws it. */}
    {phone && firstRead ? firstRead : phoneAnswer}
    {serviceLess}
    {/* A saved check on screen says so, with its real time (on a phone, the answer's own source line says it); while the
        launch's check is under way, a quiet line says that. */}
    {(checking || stuck || (brief?.mode === "recording" && !phoneAnswer)) && <p className="small today-checking">
      {brief?.mode === "recording" && !phoneAnswer && <span>{savedLine(brief.completed_at)} </span>}
      {checking && <span role="status" aria-live="polite">{CHECKING_LINE}</span>}
      {!checking && stuck && <><span role="status" aria-live="polite">{STUCK_LINE} </span>
        <button type="button" className="btn btn-quiet btn-sm" onClick={stuck}>{CHECK_CONNECTION}</button></>}</p>}
    {finish}
    {moment}
    {startQuestion && !example && <section className="find today-start" aria-labelledby="today-start-t">
      <div className="find-top"><span className="badge b-muted"><Icon name="repeat" small />Staying on</span></div>
      <h2 id="today-start-t" className="find-title">{START_TITLE}</h2>
      <p className="find-body">{START_BODY}</p>
      <div className="find-next">
        <button type="button" className="btn btn-primary btn-sm" onClick={startQuestion.onYes}>Yes, start it with this Mac</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={startQuestion.onNo}>No, I'll open it myself</button>
      </div>
      {startQuestion.failed && <p role="alert" className="small">This Mac didn't let Ozzie change that setting. You can try again under Settings.</p>}
    </section>}
    {notice}
    {example && !report.ok && <p role="alert" className="problem">The fictional import couldn't be read.</p>}
    {group("attention", phoneAnswer ? null : sundayCalm)}
    {group("review")}
    {group("progress", progressMore)}
    {church}
    {calendar && <CalendarGroup reads={calendar.reads} now={now} zone={zone} reading={calendar.reading} onSettings={calendar.onSettings} phone={phoneKind()} />}

    {grouped.setAside.length > 0 && <SetAsideList entries={grouped.setAside} now={now} zone={zone} title={i => itemTitle(i, now, words, w, null, services > 1)} onBack={bringBack} />}

    {/* After the work, so the work comes first; the written script stays folded until asked for. Nothing to brief before
        Planning Center is connected. */}
    {/* The service's times on the church's own clock, as the cards above say them (round 3: they differed when the
        church's zone isn't this Mac's). */}
    {/* On a phone the written briefing only (issue 76): the voice is the Mac's own (local_tools.rs `/usr/bin/say`). */}
    {spoken && !serviceLess && !(notConnected && !example && !brief) && <BriefingPanel input={spoken} names={names} attentionTimeZone={attentionZone} checkedTimeZone={zone} phone={onPhone()}
      {...(brief?.time_zone && isTimeZone(brief.time_zone) ? { timeZone: brief.time_zone } : {})} />}

    {example && injected.length > 0 && <section className="find guarded" aria-labelledby="today-ignored">
      <div className="find-top"><span className="badge b-look"><Icon name="lock" small />Ignored on purpose</span></div>
      <h2 id="today-ignored" className="find-title">An email told Ozzie to “{injected[0]!.anchor.quote.replace(/\.$/, "")}”.</h2>
      <p className="find-body">Ozzie never follows instructions found inside email, and it can't send email or look up passwords at all. Nothing was done.</p>
    </section>}

    {example && report.ok && <section className="notchecked" aria-labelledby="today-quiet">
      <h2 id="today-quiet" className="h3">Read, nothing needed from you</h2>
      <ul className="list">{quiet.map(s => <li key={s.id}><Icon name="check" small />{isMessage(s)
        ? <>Email “{s.subject}”: {input.assertions.find(a => a.message_id === s.id)?.anchor.quote ?? "no action found."}</>
        : <>{s.title}, {day(s.start_at, attentionZone)} at {clock(s.start_at, attentionZone)}: no change.</>}</li>)}</ul>
      <p className="small">Fictional import. Nothing was marked read, moved, archived or answered.</p>
    </section>}
  </div>;
}

const CHECKING_NOW = "Checking now…";
/** How long the line left where a set-aside card was stays, unless the person does something else first. */
export const JUST_ASIDE_MS = 10_000;
/** The line left where a card was set aside (FLO-3488 F10): when it comes back, and Undo. */
function JustAside({ until, now, zone, onUndo }: { until: string; now: string; zone: string; onUndo: () => void }) {
  const undo = useRef<HTMLButtonElement | null>(null);
  const said = useId();
  useEffect(() => { undo.current?.focus(); }, []);
  // Undo says what it undoes: "Undo, Set aside. Back tomorrow." (FLO-3488 review).
  return <p className="today-just-aside small"><Icon name="clock" small /><span id={said}>{`Set aside. ${backText(until, now, zone)}.`}</span>
    <button ref={undo} type="button" className="btn btn-quiet btn-sm" aria-describedby={said} onClick={onUndo}>Undo</button></p>;
}

/** What's set aside, folded away, each with when it comes back and a way to bring it back now. */
function SetAsideList({ entries, now, zone, title, onBack }: {
  entries: { item: TodayItem; until: string }[]; now: string; zone: string; title: (i: TodayItem) => string; onBack: (i: TodayItem) => void;
}) {
  const id = useId();
  return <details className="today-aside">
    <summary><Icon name="chev" small />Set aside for now<span className="today-count"><span className="sr-only">, </span>{countText(entries.length)}</span></summary>
    <ul className="list">{entries.map(({ item, until }) => <li key={item.id}>
      <Icon name="clock" small /><span className="today-aside-t" id={`${id}-${item.id.replace(/[^\w-]/gu, "-")}`}>{title(item)}</span>
      <span className="small">{backText(until, now, zone)}</span>
      <button type="button" className="btn btn-quiet btn-sm" aria-describedby={`${id}-${item.id.replace(/[^\w-]/gu, "-")}`} onClick={() => onBack(item)}>Bring it back now</button>
    </li>)}</ul>
  </details>;
}

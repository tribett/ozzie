// Builds the Sunday readiness brief shown to a ministry leader. Pure and name-free:
// findings carry person ids; the desktop view resolves names locally at render time.
import { covering, evaluateCoverage, type CandidateAssessment, type CoverageIssue, type CoverageResult, type PositionAssessment, type ServingInterval } from "./coverage.js";
import { churchTimeZone, planDate, planStart } from "./church-time.js";
import { plainIssues, roleFacts, roleGaps, type RoleGap } from "./coverage-words.js";
import { applyFeedback, briefTarget, feedbackOf, type CorrectionEntry, type StopEntry } from "./finding-feedback.js";
import { countedLine, kidsFindings, unique, type CountedLine } from "./kids-rules.js";
import { captureToCoverage, isChurchRead, isKidsRead, isOperationsRead, LIVE_CHECK_VALID_MS, ORGANIZATION_COLLECTION, servingStreaks, type SundayCapture, type SundayRead, type SundayRules } from "./sunday-capture.js";
import type { DecidedBrief } from "./sunday-decisions.js";
import type { SundayOperations } from "./operations-capture.js";
import type { OperationsResult } from "./operations-findings/index.js";
import { dayWords, planTimes, sortedTimes, timeLabel, type DayWords } from "./service-day.js";

export interface BriefPerson { person_id: string; reasons: string[] }
export interface Finding {
  /** Unique within one brief; follows Planning Center's row order. */
  id: string;
  /** Stable across checks (team and position, assignment or person; never a row index). Decisions are kept by this. */
  key: string;
  kind: "needs-people" | "lead-missing" | "lead-unverified" | "pending" | "streak" | "worth-a-look" | "too-few-confirmed" | "background-check" | "blockout";
  /** "decision" = Needs a decision; "look" = Worth a look. Never a score. */
  tone: "decision" | "look";
  position?: { id: string; team_id: string; name: string; interval: ServingInterval | null };
  person_id?: string;
  remaining?: number;
  notification?: "sent" | "unsent";
  sundays?: number;
  people?: { suggestions: BriefPerson[]; conflicts: BriefPerson[]; unverified: BriefPerson[]; left_out: BriefPerson[] };
  /** People confirmed on this position in Planning Center (needs-people). */
  confirmed?: string[];
  /** People scheduled to lead who haven't accepted yet (lead-missing). */
  pending_leads?: string[];
  /**
   * What a card kept before this update was kept by, where that isn't what it is now (asBefore; Codex review 14): every one
   * of the team's unanswered leads, whatever their time; and the opening's time an unanswered request was put at. On this
   * Mac only: never a fact, and never to a model.
   */
  was?: { pending_leads?: string[]; interval?: ServingInterval | null };
  /** Every service time it is open at, where that is more than one, so its position names none (or only the first; mayBeAt). */
  covers?: ServingInterval[];
  /** Its team's lead is judged at more than one time, so a line that names no time says which (leadTime). Never a fact. */
  several?: true;
  /** No one is down to lead then, but someone is at another of its team's times, confirmed or not: never said as no one without the hour (Codex review 25, #4). */
  led_elsewhere?: true;
  /** Team leaders Planning Center lists for this team: oversight, not a Sunday assignment. Absent when that read didn't complete. */
  leaders?: string[];
  /** `why` as this check alone has it, where another service's check took a line from it (kids-rules.ts anyoneAcross): no new fact, so no print takes it (ownWords). */
  why_alone?: string[];
  /** Each part of Planning Center that wasn't fully read, in plain words (worth-a-look). */
  unread?: string[];
  /** A part of the check: each thing it couldn't count, with its role, on this Mac only (compose.ts kidsAnswer). */
  role_gaps?: RoleGap[];
  /**
   * worth-a-look, when its only reasons are facts about roles as the system lists them (a role not tied to a service time,
   * no number needed, an answer that can't be read) and no read failed, nothing is unread and the check is current: how
   * many roles, and each plain reason (coverage-words.ts `roleFacts`). The page says "One role couldn't be checked."
   * with the reason under it, never that a read failed.
   */
  role_facts?: { roles: number; reasons: string[] };
  /** The check is too old to treat as current (worth-a-look). */
  stale?: boolean;
  /** too-few-confirmed: the confirmed people the Church rules ask for at this service time (kids-rules.ts). */
  needed?: number;
  /** too-few-confirmed: people pending at this time whose request was sent (asked, no answer yet) or not sent yet. */
  asked?: string[];
  not_sent?: string[];
  /**
   * too-few-confirmed on a church system that doesn't say whether a request was sent (Breeze): people at this time who
   * haven't answered yet, never called asked or not sent. Absent on Planning Center's findings.
   */
  waiting?: string[];
  /**
   * too-few-confirmed: people who haven't accepted (confirmed) at this time and whose answer on one of the counted roles
   * (Planning Center: rows) Ozzie couldn't read, so they may have accepted there. Never also asked, not sent or waiting.
   * Absent when there is no one (Planning Center since issue 59).
   */
  unreadable?: string[];
  /**
   * too-few-confirmed (Planning Center): people the no-time line says (confirmed at no service time) who are also pending
   * at this time. They are said by that line only, never as asked or not sent, so how many are asked or not sent here
   * isn't known to a model (issue 61). Absent when there is no one.
   */
  pending_unplaced?: string[];
  /** background-check: what Planning Center People shows. Never a check's status, dates or other details. */
  check?: "none-current" | "expires-before-sunday" | "expires-on-sunday";
  /** Where and when this finding's facts were read, when that isn't the Services check (background-check). */
  source?: string;
  checked_at?: string;
  /**
   * blockout: each role this person is scheduled for (confirmed or pending) whose serving time their own blockout in
   * Planning Center overlaps, in Planning Center's order, with that serving time. The first is `position`.
   */
  serving?: { name: string; team_id: string; status: "confirmed" | "pending"; interval: ServingInterval | null }[];
  /** "Why I flagged this": the rule, the source facts and when they were read. Name-free. */
  why: string[];
}
/**
 * Who is on one role, by person id (names resolve on this Mac), as the system lists them: said yes, hasn't answered,
 * said no, or an answer Ozzie can't read. `needed`: the number the system asks for, or null when it doesn't share one.
 */
export interface RosterRole {
  position_id: string; team_id: string | null; name: string; needed: number | null;
  yes: string[]; waiting: string[]; declined: string[]; unknown: string[];
}
/**
 * Everyone the check names on the service, role by role, for a church system that doesn't share how many people a role
 * needs (Breeze): there, who is scheduled is the answer Ozzie can give (round 4). `no_role`: people on the service
 * with no role. Absent on Planning Center's briefs.
 */
export interface Roster { roles: RosterRole[]; no_role: string[] }
/**
 * A roster's places on roles (one per person per role) by answer, and how many people hold them. Counting places, not
 * people, keeps someone who said yes on one role and hasn't answered on another from hiding the second (review of
 * round 5, M5).
 */
export function rosterCounts(roster: Roster): { people: number; places: number; yes: number; waiting: number; no: number; unknown: number } {
  const people = new Set<string>();
  const c = { yes: 0, waiting: 0, no: 0, unknown: 0 };
  for (const r of roster.roles) {
    const seen = new Set<string>();
    const add = (ids: string[], k: keyof typeof c) => { for (const id of ids) if (!seen.has(id)) { seen.add(id); people.add(id); c[k]++; } };
    add(r.yes, "yes"); add(r.waiting, "waiting"); add(r.unknown, "unknown"); add(r.declined, "no");
  }
  return { people: people.size, places: c.yes + c.waiting + c.no + c.unknown, ...c };
}
/**
 * "4 people are listed: 2 said yes, 1 hasn't answered, 1 said no." From a roster, no names. The parts add up to the
 * whole (round 5); where someone is on more than one role, the parts count places: "4 people are listed in 5 places on roles: …".
 */
export function rosterSummary(roster: Roster): string {
  const c = rosterCounts(roster);
  if (c.places === 0) return "Nobody is listed on a role yet.";
  const parts = [c.yes ? `${c.yes} said yes` : "", c.waiting ? `${c.waiting} ${c.waiting === 1 ? "hasn't" : "haven't"} answered` : "",
    c.unknown ? `${c.unknown} with an answer Ozzie couldn't read` : "", c.no ? `${c.no} said no` : ""].filter(Boolean);
  const who = c.people === 1 ? "1 person is" : `${c.people} people are`;
  return c.places === c.people ? `${who} listed: ${parts.join(", ")}.` : `${who} listed in ${c.places} places on roles: ${parts.join(", ")}.`;
}
/**
 * The roster of a church system that shares no number needed for any role (Breeze), where who is on each role is what
 * Ozzie can say: null otherwise. Every surface that would say "nothing needs a decision" says what is known instead.
 */
export const unnumberedRoster = (brief: Pick<SundayBrief, "roster"> | null | undefined): Roster | null =>
  brief?.roster && brief.roster.roles.length > 0 && brief.roster.roles.every(r => r.needed === null) ? brief.roster : null;
/**
 * The roles a pastor should look at on such a service (round 5): someone hasn't answered, or nobody has said yes (a
 * decline with no one in its place, or nobody listed). Facts only, never a judgment about anyone.
 */
export const rosterNeedsYou = (roster: Roster): RosterRole[] =>
  roster.roles.filter(r => r.waiting.length > 0 || (r.yes.length === 0 && r.unknown.length === 0));
/** One scheduled position as read, so a filled gap can be told apart from a person's decision. */
export interface PositionStatus { team_id: string; name: string; remaining: number | null; pending: number; lead: PositionAssessment["lead"];
  /** Its opening's key (needKey) and its one service time, where the system gives each role an id of its own (Codex review 14, #5): never on Planning Center. */
  key?: string; interval?: ServingInterval | null;
  /** On Planning Center: when the time its card says starts, for what was said of it while it was open (finding-feedback.ts settleCorrections). */
  at?: string | null;
  /** The ids of its own findings, where it is on the plan only because its team's lead is scheduled in it: 0.18.1 had no such role (Codex review 23, #4). */
  lead_only?: string[] }
/**
 * One team's scheduled lead at one service time it serves, where its Church rules ask for one (coverage.ts LeadAssessment):
 * what every surface reads for who leads when (Codex review 14). `role`: the lead position's own name; `beside`: the role
 * its card is said beside; `pending`: who is scheduled to lead then and hasn't accepted, by id.
 */
export interface LeadTime {
  key: string; team_id: string; role: string; beside: string; interval: ServingInterval | null;
  state: "covered" | "uncovered" | "unknown"; pending: string[];
}
/**
 * What left a check read in part when each of it stands from check to check, so checking again won't clear it (owner
 * decisions 2026-12-09, issues 76 and 96), by Planning Center person id only, never a name, each list sorted. A phone
 * names them in place of its general warning ("Ozzie couldn't check 1 person's repeating blockouts.", desktop
 * sunday-page.tsx `phoneGap`). The Mac says what it always said: the not_checked lines.
 */
export interface StandingGaps {
  /** People scheduled whose blockouts couldn't be checked against their serving time because one of them repeats (a repeating blockout isn't placed on dates, sunday-capture.ts). */
  blockouts_repeating: string[];
  /** People scheduled whose blockouts couldn't be checked for another reason: a blockout whose times can't be read. */
  blockouts_other: string[];
  /** People on a kids team whose background check is a gap that stands (kids-rules.ts `standing`). */
  background_checks: string[];
}
/**
 * Read in part by more than repeating blockouts, which alone leave a headline as it was (owner decision): a blockout whose
 * times couldn't be read, or a background check, so "nothing needs a decision" is never said plainly (Codex review 7, #11).
 */
export const readShort = (b: Pick<SundayBrief, "partial" | "only_repeating">): boolean => b.partial === true && !b.only_repeating;
/**
 * What a check can have none of: an open role, a missing lead, an unanswered request, a check-in. `answers` are the requests
 * and the scheduled leads who haven't accepted, each of which is a count of its own (Codex review 14, #10).
 */
export type NoneOf = "needs" | "leads" | "answers" | "weeks" | "requests" | "lead-answers";
/**
 * Whether the check itself leaves it unknown that there is none of `kind` among the findings `of` picks: held back, an
 * answer it couldn't read, one set aside on this Mac, or a role it couldn't count. The one place every sentence that says
 * there is none asks (Codex review 13, #M1 to #M3); its reads are the caller's to judge (the page says "in what was read",
 * Ask asks tools.ts coveredBy). What a leader settled with a decision isn't set aside: it is settled.
 */
export function leftUnknown(brief: Pick<SundayBrief, "held" | "hidden" | "uncarded" | "findings" | "positions" | "leads"> & { answers_unread?: true | undefined; weeks_unread?: true | undefined },
  kind: NoneOf, of: (f: Finding) => boolean = () => true): boolean {
  if (brief.held || brief.answers_unread || kind === "weeks" && brief.weeks_unread) return true;
  const aside = [...(brief.hidden ?? []).map(h => h.finding), ...brief.uncarded?.aside ?? []].filter(of);
  // A lead set aside leaves its time unknown only while no one confirmed covers it (Codex review 14, #8).
  const covered = new Set((brief.leads ?? []).filter(l => l.state === "covered").map(l => l.key));
  const request = (f: Finding) => f.kind === "pending", waiting = (f: Finding) => f.kind === "lead-missing" && !!f.pending_leads?.length;
  const set: Record<NoneOf, (f: Finding) => boolean> = { needs: f => f.kind === "needs-people",
    leads: f => f.kind === "lead-missing" && !covered.has(f.key) || f.kind === "lead-unverified",
    answers: f => request(f) || waiting(f), requests: request, "lead-answers": waiting, weeks: f => f.kind === "streak" };
  return aside.some(set[kind]) || kind === "leads" && brief.findings.some(f => f.kind === "lead-unverified" && of(f))
    || kind === "needs" && (brief.positions.some(p => p.remaining === null)
      || brief.findings.some(f => f.kind === "worth-a-look" && !f.stale && !!f.role_gaps?.length && of(f)));
}
export interface SundayBrief {
  mode: SundayCapture["kind"] | "fictional";
  /**
   * The church system the check read, when it isn't Planning Center (core/src/church-systems/brief.ts: "B1 Church",
   * "Breeze"). Absent: Planning Center Services. Every sentence that names where the facts are reads it.
   */
  source?: string;
  /**
   * `sort_date` is Planning Center's local wall-clock time with a misleading `Z`, never an instant.
   * `date` is its church-local date; `starts_at` the instant it names in the church's zone (null without the zone).
   */
  plan: { id: string; title: string | null; dates: string | null; sort_date: string | null; date: string | null; starts_at: string | null };
  /** The church's IANA time zone from Planning Center Services; null when it wasn't read. Never this Mac's zone. */
  time_zone: string | null;
  /**
   * The plan's service times (their starts, as instants, earliest first; rehearsals left out), as read: Planning Center's
   * `plan_times`, a church system's one service time. Empty when none was read or the service has no time of day.
   * Absent only on a brief built by hand (a test).
   */
  times?: string[];
  /**
   * The words for this plan's real day (service-day.ts): "Wednesday", "this weekend's services". Every fixed sentence
   * here and in what reads a brief names the service with these, never a fixed "Sunday" (onboarding spec §5).
   * Absent only on a brief built by hand (a test); readers then use the Sunday words.
   */
  day?: DayWords;
  checked_at: string | null;
  completed_at: string;
  status: CoverageResult["status"];
  /** A live check older than LIVE_CHECK_VALID_MS: still shown, never treated as current. */
  stale: boolean;
  /**
   * Something a finding could come from wasn't read whole: a read that failed, background checks or blockouts that couldn't
   * be checked, or a church system's check held back while its time zone waits. What it would show is unknown, never gone
   * (a phone forgets a skipped finding only after a check without this, phone-skips.ts). Absent on a whole check.
   */
  partial?: true;
  /** Someone's answer on this service couldn't be read, so no request, open role or lead is said to be none (leftUnknown). */
  answers_unread?: true;
  /** An answer in a confirmed person's other schedules couldn't be read, so nobody is said to have not reached the weeks. */
  weeks_unread?: true;
  /**
   * Of `partial`, a People background-check read for someone scheduled on a kids team was made and didn't finish: it took
   * too long, was cut short, or Planning Center failed or was busy (kids-rules.ts `unfinished`). Those reads aren't
   * Services reads, so they aren't in `sources.failed`, and whether one person's background check is a decision or Worth a
   * look turns on everyone's: a phone forgets a skipped background check that a check shows changed only after one without
   * this (phone-skips.ts, round 4 of the review). A gap no read could finish isn't this (someone with no background-check
   * read, a date that can't be compared, a check whose fields can't be read; round 5; a read that fails the same way on
   * every check, issue 96), or such a plan would keep a changed one skipped for good. Absent otherwise.
   */
  background_checks_unfinished?: true;
  /**
   * With background checks on: this check's kids teams don't bear out "no current background checks for anyone on your kids
   * teams", so several services' checks together never say it (kids-rules.ts anyoneAcross). Never reaches a model.
   */
  kids_checks_not_all_missing?: true;
  /** Of `partial`, when all that wasn't read whole is repeating blockouts (readShort). */
  only_repeating?: true;
  /**
   * Of `partial`, when every part not read whole is a gap that stands from check to check (StandingGaps): a scheduled
   * person's blockouts that couldn't be checked, a background check that stands (kids-rules.ts `standing`). Absent while
   * anything else left the check read in part (a read that failed, a background-check read that may finish next time or
   * wasn't made for someone, which the next check may make), and on a whole check. Planning Center only: a church system's
   * brief (church-systems/brief.ts) never has it, so a phone says its general warning there. Never reaches a model
   * (kids-rules.ts `forModels`).
   */
  standing_gaps?: StandingGaps;
  sources: { reads: number; failed: FailedRead[] };
  findings: Finding[];
  /** Findings the person's Church rules set aside ("Stop flagging this", "This isn't right"), and which entry did. Absent when none. */
  hidden?: { finding: Finding; entry: StopEntry | CorrectionEntry }[];
  /** Requests with no answer that no card shows. Absent when every one has its card. */
  uncarded?: Uncarded;
  /** The whole check waits on something (a church system's time zone), so nothing is counted from it: no count of none. */
  held?: true;
  positions: PositionStatus[];
  /** Each team's lead at each service time, where Church rules ask for one. Absent when none does. */
  leads?: LeadTime[];
  not_checked: string[];
  /** The `not_checked` lines that count people or teams, with whom: several services' are counted together (kids-rules.ts joinLines). */
  counted?: CountedLine[];
  /** A church system's service, role by role (Roster); absent for Planning Center. */
  roster?: Roster;
  /**
   * A church system's rarer limits, beside `not_checked`: true, but not what a pastor acts on (round 5). The page folds
   * them under "More that Ozzie can't see"; the spoken briefing and Ask read `not_checked` only. Absent for Planning Center.
   */
  not_checked_more?: string[];
}

/**
 * A read that didn't complete, by its fixed name, and whose it was where a sentence rests on that alone (Codex review 12,
 * #M6, #M7): `team_id`, the team whose list it was; `confirmed: false`, the other schedules of someone not confirmed here,
 * which no check-in rests on. On this Mac only: never to a model, a shared copy, Siri or a saved file.
 */
export interface FailedRead { collection: string; outcome: string; team_id?: string; confirmed?: false }
/**
 * Requests Planning Center holds with no answer that no card shows, because the check is out of date or read in part, or
 * another lead has accepted: Ask and its copies count and list them all the same (Codex review 12, #M3, #M5). `aside`:
 * those a Church rule sets aside, counted and never listed. Ids only.
 */
export interface Uncarded { listed: Finding[]; aside: Finding[] }

/**
 * Whether a role's team list didn't come through, so nothing is said of who else is on it (Codex review 12, #M6): that
 * team's own read, or any of the kind where whose isn't known (another system's group members).
 */
export const teamUnlisted = (brief: Pick<SundayBrief, "sources">, f: { position?: { team_id?: string | undefined } | null | undefined }): boolean =>
  brief.sources.failed.some(x => (x.collection === "team_position_assignments" || x.collection === "b1.group_members")
    && (x.team_id === undefined || x.team_id === f.position?.team_id));

/** `id`: the system's own id for the role, wherever it gives one: a team can have two roles of one name (Codex review 14, #5). */
export const needKey = (team_id: string, name: string, id?: string) => JSON.stringify(["need", team_id, name, ...(id === undefined ? [] : [id])]);
/** `at`: when the time it is for starts, always in a card's own key, so another time coming or going, or a later end, changes none (Codex review 15, #5; 18, #3). */
export const leadKey = (team_id: string, at?: Pick<ServingInterval, "starts_at"> | null) => JSON.stringify(["lead", team_id, ...timePart(at)]);
const timePart = (at: Pick<ServingInterval, "starts_at"> | null | undefined) => at === undefined ? [] : [at?.starts_at ?? null];
/** The time a lead's card is for, where its team has more than one, so a line that names no time can say which (Codex review 14, #3). */
export const leadTime = (f: Finding): ServingInterval | null => f.several ? f.position?.interval ?? null : null;
/** Whether someone is scheduled to lead then and hasn't accepted: never said as no one scheduled (Codex review 14, #9). */
export const leadWaiting = (f: Finding): boolean => f.kind === "lead-missing" && !!f.pending_leads?.length;
/** The role a finding is of: a lead's is its lead's own, never the role its card is placed beside (Codex review 19, #5). */
export const roleOfFinding = (brief: Pick<SundayBrief, "leads">, f: Finding): string | undefined =>
  (f.kind === "lead-missing" || f.kind === "lead-unverified" ? brief.leads?.find(l => l.team_id === f.position?.team_id)?.role : undefined) ?? f.position?.name;
/** How many parts of a key say what it is of: the rest say which of several openings (needKey, leadKey). */
const KEY_PARTS: Readonly<Record<string, number>> = { need: 3, lead: 2, "lead-unverified": 2 };
/** A finding's key as it was before a role's own id and a lead's time were in it (needKey, leadKey). */
export function plainKey(key: string): string {
  try {
    const parts: unknown = JSON.parse(key);
    if (!Array.isArray(parts)) return key;
    if (parts[0] === "service" && parts.length === 3 && typeof parts[2] === "string") return JSON.stringify([parts[0], parts[1], plainKey(parts[2])]);
    const n = typeof parts[0] === "string" && Object.hasOwn(KEY_PARTS, parts[0]) ? KEY_PARTS[parts[0]]! : parts.length;
    return parts.length > n ? JSON.stringify(parts.slice(0, n)) : key;
  } catch { return key; }
}
/**
 * Every key a card may be kept under, its own first: the one function that a saved choice, a shown number, a badge, a kept
 * check and a held notice are all looked up, replaced and removed by (Codex review 16, #8 to #10).
 */
export const cardKeys = (key: string): string[] => [...new Set([key, plainKey(key)])];
/**
 * A finding as the app before this update had it (Finding `was`), for a print of its facts (phone-skips.ts, check-digest.ts):
 * a card kept then still prints the same, so it stays as the person left it.
 */
export function asBefore(f: Finding): Finding {
  const { was = {}, ...rest } = f;
  delete rest.covers; delete rest.several; delete rest.led_elsewhere;
  return { ...rest, key: plainKey(f.key), ...(was.pending_leads ? { pending_leads: was.pending_leads } : {}),
    ...(was.interval !== undefined && f.position ? { position: { ...f.position, interval: was.interval } } : {}) };
}

/**
 * The one card a saved choice is of (Codex review 15, #4 to #6): the card of its own key; else, for one kept by an earlier
 * version's key, which says neither the role's own id nor a lead's time, the only card that what it says (`fits`) is so of.
 * Where two are, neither: which it was made for isn't known. `cards`: all the person could have seen (everyCard).
 */
export function savedCard<T extends { key: string }>(cards: readonly T[], key: string, fits: (card: T) => boolean): T | undefined {
  const own = cards.filter(c => cardKeys(c.key).includes(key) && fits(c));
  return own.find(c => c.key === key) ?? (own.length === 1 ? own[0] : undefined);
}
/** A check's cards, those Church rules set aside among them. */
export const everyCard = (b: Pick<SundayBrief, "findings" | "hidden">): Finding[] => [...b.findings, ...(b.hidden ?? []).map(h => h.finding)];
/** An issue that leaves some of the plan's coverage untold, for its Worth a look card: not one of who could help, or of a lead, which has its own. */
export const isGap = (i: CoverageIssue): boolean => i.person_id === null && i.code !== "observation-unverified" && i.code !== "lead-unverified";
const CARD_READS = /^(?:plan_times|needed_positions|team_members|b1\.(?:plans|times|positions|assignments)|breeze\.(?:events|roles|volunteers))$/u;
/** Whether this check read every role and who is on it, so one it doesn't have is gone from the plan. */
export const rolesRead = (b: Pick<SundayBrief, "sources">): boolean => !b.sources.failed.some(f => CARD_READS.test(f.collection));
/**
 * The key a saved choice is kept under once a live check read every role and who is on it (Codex review 16): one an earlier version kept
 * takes the key of the one card it can be of, so it is never taken as said of another like it that comes later. Where two
 * fit or none does, it gets a key no card has, for good. `gone`: with no card of its own there now, the roles or leads it can be
 * of, a filled one too, so it waits for its own and is never lost for another's that is open (Codex review 17, #4).
 * `older`: what it says shows an earlier version kept it, where the key alone doesn't (Planning Center's roles have no longer one).
 * Null: nothing to settle, or not by this check.
 */
export function settledKey(b: SundayBrief, key: string, fits: (card: Finding) => boolean, gone: readonly string[] = [], older = false): string | null {
  const kind = /^\["(need|lead|lead-unverified)",/u.exec(key)?.[1];
  if (!kind || plainKey(key) !== key || b.mode !== "live" || !rolesRead(b) || kind === "need" && !older && !b.positions.some(p => p.key)) return null;
  const mine = (k: string) => cardKeys(k).includes(key), cards = everyCard(b).filter(c => mine(c.key) && fits(c)).map(c => c.key), of = cards.length ? cards : [...new Set(gone.filter(mine))];
  return of.length === 1 ? of[0]! : JSON.stringify([...JSON.parse(key) as unknown[], ""]);
}

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const andList = (items: readonly string[]) => items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}`;
/** A blockout finding's roles, each once in Planning Center's order: "Greeter", "Greeter and Usher". */
export const blockoutRoles = (f: Pick<Finding, "serving" | "position">): string =>
  andList([...new Set((f.serving ?? []).map(s => s.name))]) || f.position?.name || "a role";
/** How Planning Center still counts the person on those roles: "confirmed for Greeter and pending for Usher". */
export const blockoutCounted = (f: Pick<Finding, "serving" | "position">): string =>
  andList([...new Set((f.serving ?? []).map(s => `${s.status} for ${s.name}`))]) || `scheduled for ${blockoutRoles(f)}`;
/**
 * Each team's service by its own name, while more than one service is watched (desktop services-merge.ts teamServices);
 * undefined with one service. Local only, like every name a check read.
 */
export type TeamServices = Readonly<Record<string, string>>;
/**
 * A role with its service, as Ask's answers restore it ("Greeter (Youth Night)"); the role alone when no service is known.
 * When the service's own name or the role's already holds brackets ("Youth Night (fictional)", "Youth (6–8) Night",
 * "Greeter (9 AM)"), the service follows a dash instead, so no pair of brackets sits inside or beside another ("Greeter —
 * Youth Night (fictional)"). Words on this Mac only: nothing here is sent.
 */
export const roleWithService = (role: string, service: string | null | undefined): string => {
  const named = service?.trim();
  if (!named) return role;
  return /[()]/u.test(named) || /[()]/u.test(role) ? `${role} — ${named}` : `${role} (${named})`;
};
/** A team's service, while more than one service is watched and that service's name is known. */
export const serviceOfTeam = (team: string | undefined, services: TeamServices | undefined): string | null =>
  team !== undefined && services && Object.hasOwn(services, team) ? services[team]?.trim() || null : null;
/**
 * Each finding's service by its own name, by the finding's id in the merged brief, while more than one service is watched
 * (desktop services-merge.ts findingServices): only a name a person would recognise as that one service. For a finding with
 * no role to say its service with (a part of the check that couldn't be checked). Undefined with one service. Local only,
 * like every name a check read.
 */
export type FindingServices = Readonly<Record<string, string>>;
/** A finding's service (FindingServices), or null when none is said. */
export const findingService = (id: string, services: FindingServices | undefined): string | null =>
  services && Object.hasOwn(services, id) ? services[id]?.trim() || null : null;
/**
 * A part of the check whose only reasons are facts about roles (`role_facts`), said as roles, never as a read that failed
 * (polish 2026-11-21): "One role couldn't be checked", "2 roles couldn't be checked". With its service, while more than one
 * service is watched, it opens with that service as Ask says it (harness compose.ts `unverified`): "At Youth Night, one
 * role couldn't be checked".
 */
export const rolesUnchecked = (roles: number, service?: string | null): string => {
  const count = roles === 1 ? "one role" : `${roles} roles`;
  return service ? `At ${service}, ${count} couldn't be checked` : `${count.charAt(0).toUpperCase()}${count.slice(1)} couldn't be checked`;
};
/**
 * A finding as lines that speak of every service at once say it (Today, the briefings): each role it names with its
 * team's service, while more than one service is watched. The very same finding with one service, or none known.
 */
export function withServices(f: Finding, services: TeamServices | undefined): Finding {
  if (!services) return f;
  const named = (name: string, team: string) => roleWithService(name, serviceOfTeam(team, services));
  return {
    ...f,
    ...(f.position ? { position: { ...f.position, name: named(f.position.name, f.position.team_id) } } : {}),
    ...(f.serving ? { serving: f.serving.map(s => ({ ...s, name: named(s.name, s.team_id) })) } : {}),
  };
}
/**
 * When a blockout finding's blockout falls, as its sentence ends: "at that time" for one serving time, "at those times"
 * for several, and "during the service" when any of the person's roles has no time of its own (a B1 Church plan with
 * several start times, church-systems/brief.ts: the blockout overlaps the plan's whole span, and which time the person
 * serves there isn't said).
 */
export const blockoutWhen = (f: Pick<Finding, "serving" | "position">): string =>
  blockoutTime(f) ? "at that time" : (f.serving ?? []).some(s => s.interval === null) ? "during the service"
    : (f.serving?.length ?? 0) > 1 ? "at those times" : "at that time";
/** The one serving time a blockout finding is about, or null when it names more than one. */
export const blockoutTime = (f: Pick<Finding, "serving" | "position">): ServingInterval | null => {
  const times = [...new Map((f.serving ?? []).map(s => [JSON.stringify(s.interval), s.interval])).values()];
  return times.length === 1 ? times[0] ?? null : times.length ? null : f.position?.interval ?? null;
};
const bucket = (cs: CandidateAssessment[], d: CandidateAssessment["disposition"]) =>
  cs.filter(c => c.disposition === d).map(c => ({ person_id: c.person_id, reasons: c.reasons }));

interface Row { type?: unknown; id?: unknown; attributes?: Record<string, unknown>; relationships?: Record<string, { data?: unknown } | undefined> }
const rows = (data: unknown): Row[] => (Array.isArray(data) ? data : data ? [data] : []) as Row[];
/** Related ids whether Planning Center sends one object or a list. */
const relIds = (row: Row, key: string): string[] => {
  const d = row.relationships?.[key]?.data;
  return (Array.isArray(d) ? d : d ? [d] : []).flatMap(x => typeof (x as { id?: unknown })?.id === "string" ? [(x as { id: string }).id] : []);
};
const statusOf = (v: unknown) => v === "C" || v === "Confirmed" ? "C" : v === "U" || v === "Unconfirmed" ? "U" : v === "D" || v === "Declined" ? "D" : "?";

/** Team leaders per team from `team_leaders` reads. `null` when a page for that team didn't complete. */
export function teamLeaders(capture: SundayCapture): Record<string, string[] | null> {
  const out = new Map<string, string[] | null>();
  for (const read of capture.reads) {
    if (read.collection !== "team_leaders" || !read.team_id) continue;
    if (read.outcome !== "ok" || !read.body) { out.set(read.team_id, null); continue; }
    const known = out.get(read.team_id);
    if (known === null) continue;
    const ids = rows(read.body.data).filter(r => r.type === "TeamLeader").flatMap(r => [...relIds(r, "people"), ...relIds(r, "person")]);
    out.set(read.team_id, [...new Set([...(known ?? []), ...ids])]);
  }
  return Object.fromEntries(out);
}

/** Each part of the check by the words that name it; a list is one that counts: its words, then what one and many are called. */
const PARTS = new Map<string, string | [string, string, string]>([
  ["plan", "The plan details"], ["plan_times", "Service times"], ["needed_positions", "Open positions"],
  ["team_members", "Who is scheduled"], ["team_position_assignments", ["Team members for ", "team", "teams"]],
  ["team_leaders", ["Team leaders for ", "team", "teams"]],
  ["person_schedules", ["Other schedules for ", "person", "people"]],
  ["person_blockouts", ["Blockouts for ", "person", "people"]],
]);
const outcomeText = (o: string) => o === "truncated" ? "only partly read" : o === "timeout" ? "took too long"
  : o === "denied" || o === "source_denied" ? "Planning Center didn't allow it" : "couldn't be read";
/** "Blockouts for 2 people: took too long." One line per part and outcome, in read order, with whom it counts. */
function unreadParts(reads: SundayRead[]): { line: string; counted?: CountedLine }[] {
  const groups = new Map<string, { collection: string; outcome: string; subjects: Set<string> }>();
  for (const r of reads) {
    if (r.outcome === "ok") continue;
    const k = JSON.stringify([r.collection, outcomeText(r.outcome)]);
    const g = groups.get(k) ?? { collection: r.collection, outcome: r.outcome, subjects: new Set<string>() };
    g.subjects.add(r.person_id ?? r.team_id ?? r.collection);
    groups.set(k, g);
  }
  return [...groups.values()].map(g => {
    const part = PARTS.get(g.collection) ?? "Another part of the check", tail = `: ${outcomeText(g.outcome)}.`;
    if (typeof part === "string") return { line: `${part}${tail}` };
    const counted = countedLine(part[0], g.subjects, part[1], part[2], tail);
    return { line: counted.line, counted };
  });
}
/**
 * "Groups for 3 people: Planning Center didn't allow it." Whose groups couldn't be read, so their
 * group meetings weren't checked, whether that was some of the plan's people or all of them.
 * Turned off in Settings is the operations check's own line, not a gap here.
 */
function unreadGroups(reads: SundayRead[]): CountedLine[] {
  const groups = new Map<string, Set<string>>();
  for (const r of reads) {
    if (r.collection !== "groups_person_memberships" || r.outcome === "ok" || r.outcome === "not-requested") continue;
    const text = outcomeText(r.outcome);
    groups.set(text, (groups.get(text) ?? new Set()).add(r.groups_person_id ?? ""));
  }
  return [...groups].map(([text, people]) => countedLine("Groups for ", people, "person", "people", `: ${text}.`));
}
const CORE = ["plan_times", "needed_positions", "team_members"];

export function buildSundayBrief(capture: SundayCapture, rules: SundayRules, now: string, fictional = false): SundayBrief {
  const mapped = captureToCoverage(capture, rules, now);
  const result = evaluateCoverage(mapped.input);
  // Calendar, People and Groups reads are reported by the operations check (operations-capture),
  // so a turned-off or refused room read never makes the Services picture look incomplete. So is the
  // church's time zone: only rooms and group meetings depend on it, never Services coverage.
  // People forms, Check-Ins and Registrations are reported by core/src/church-reads, never as Services reads.
  const services = capture.reads.filter(r => !isOperationsRead(r) && !isKidsRead(r) && !isChurchRead(r) && r.collection !== ORGANIZATION_COLLECTION);
  const time_zone = churchTimeZone(capture);
  const times = sortedTimes(planTimes(capture.reads));
  const day = dayWords({ sort_date: mapped.plan.sort_date, times }, time_zone);
  // "a scheduled Wednesday lead", "a scheduled lead": the rule names the service's real day, never a fixed Sunday (spec §5).
  const dayLead = day.kind === "weekday" ? `${day.day} lead` : "lead";
  const checkTimes = services.map(r => r.checked_at).sort();
  const checked_at = checkTimes[0] ?? null;
  const stale = !fictional && capture.kind === "live" && checked_at !== null && Date.parse(now) > Date.parse(checked_at) + LIVE_CHECK_VALID_MS;
  const findings: Finding[] = [];
  const label = (id: string) => mapped.positions.find(p => p.position_id === id)!;
  const pendingByAssignment = new Map(mapped.input.positions.flatMap(p => p.assignments.value.map(a => [a.assignment_id, a] as const)));
  const members = capture.reads.filter(r => r.collection === "team_members" && r.body).flatMap(r => rows(r.body!.data));
  const personOf = new Map(members.map(m => [m.id, relIds(m, "person")[0]] as const));
  const inSlot = (team: string, name: string, status: string) => members.filter(m => relIds(m, "team")[0] === team &&
    m.attributes?.team_position_name === name && statusOf(m.attributes?.status) === status);
  const peopleIn = (team: string, name: string, status: string) => [...new Set(inSlot(team, name, status).flatMap(m => relIds(m, "person")))].sort();
  const leaders = teamLeaders(capture);
  const leadersOf = (team: string) => {
    const l = Object.hasOwn(leaders, team) ? leaders[team] : undefined;
    return l === null || l === undefined ? {} : { leaders: l };
  };
  const confirmed = new Set(members.filter(m => statusOf(m.attributes?.status) === "C").flatMap(m => relIds(m, "person")));
  const failed: FailedRead[] = services.filter(r => r.outcome !== "ok").map(r => ({ collection: r.collection, outcome: r.outcome,
    ...(r.collection === "team_position_assignments" && r.team_id ? { team_id: r.team_id } : {}),
    ...(r.collection === "person_schedules" && r.person_id && !confirmed.has(r.person_id) ? { confirmed: false as const } : {}) }));
  const coreFailed = failed.some(f => CORE.includes(f.collection));
  const toldPending = new Set<string>();
  const positionOf = (id: string) => { const pos = label(id); return { id: pos.position_id, team_id: pos.team_id, name: pos.name, interval: pos.interval }; };
  /** One request with no answer, named for its row's own role. */
  const requestOf = (position: ReturnType<typeof positionOf>, assignment: string): Finding => {
    const a = pendingByAssignment.get(assignment);
    const person = personOf.get(assignment);
    const row = members.find(m => m.id === assignment);
    const own = typeof row?.attributes?.team_position_name === "string" ? row.attributes.team_position_name : position.name;
    // Their own serving time, never an opening's or the first position's of their team (Codex review 14, #4): one service's,
    // a rehearsal beside it left out. A row with no time to read serves at the plan's only one, when it has only one, never another role's setup (Codex review 23, #2).
    const at = a?.intervals ?? [], theirs = at.some(mapped.service) ? at.filter(mapped.service) : at;
    const interval = theirs.length === 1 ? { ...theirs[0]! } : !theirs.length && times.length === 1 && (own === position.name || position.interval && mapped.service(position.interval)) ? position.interval : null;
    const before = own !== position.name && at.length === 1 ? { ...at[0]! } : position.interval;
    return {
      id: `pending:${assignment}`, key: JSON.stringify(["pending", assignment]), kind: "pending", tone: "look", position: { ...position, name: own, interval },
      ...covering(theirs),
      ...(before?.starts_at !== interval?.starts_at || before?.ends_at !== interval?.ends_at ? { was: { interval: before } } : {}),
      ...(person ? { person_id: person } : {}), notification: a?.notification === "sent" ? "sent" : "unsent",
      why: [
        "Planning Center shows this assignment as pending (not yet accepted).",
        a?.notification === "sent" ? "Planning Center records that the request was sent." :
          "Planning Center shows no request was sent yet. Pending is not the same as asked.",
      ],
    };
  };

  // Each team's lead at each service time, and the card of each time that has none or whose lead couldn't be confirmed
  // (Codex review 14): beside the team's first position at that time, else as the lead's own role.
  const assessed = result.leads ?? [], several = new Set(assessed.filter((l, i) => assessed.findIndex(x => x.team_id === l.team_id) !== i).map(l => l.team_id));
  const hostOf = (i: number) => mapped.leadBeside[i] ?? mapped.positions.find(p => p.team_id === assessed[i]!.team_id)!.position_id;
  const leads: LeadTime[] = assessed.map((l, i) => ({ key: leadKey(l.team_id, l.interval), team_id: l.team_id, role: l.role,
    beside: mapped.leadBeside[i] ? label(mapped.leadBeside[i]!).name : l.role, interval: l.interval, state: l.state,
    pending: [...new Set(l.pending_ids.flatMap(id => personOf.get(id) ?? []))].sort() }));
  const leadCards = leads.flatMap((l, i): { host: string; finding: Finding }[] => {
    // A role with no time to read waits for the same lead as the times its team does have, while one of those still does.
    if (l.state === "covered" || !l.interval && leads.some(x => x.team_id === l.team_id && x.interval && x.state !== "covered")
      || l.state === "unknown" && (stale || coreFailed)) return [];
    const host = hostOf(i), missing = l.state === "uncovered", kind = missing ? "lead-missing" as const : "lead-unverified" as const;
    const own = mapped.leadBeside[i] !== null && label(host).interval?.starts_at === l.interval?.starts_at;
    const down = leads.some(x => x !== l && x.team_id === l.team_id && (x.state !== "uncovered" || x.pending.length));
    const team = leadersOf(l.team_id), everyone = peopleIn(l.team_id, l.role, "U");
    return [{ host, finding: {
      id: `${missing ? "lead" : kind}:${host}${own ? "" : `:${l.interval?.starts_at ?? ""}`}`,
      key: missing ? l.key : JSON.stringify([kind, ...(JSON.parse(l.key) as unknown[]).slice(1)]), kind, tone: "look",
      position: { id: host, team_id: l.team_id, name: l.beside, interval: l.interval },
      ...(missing ? { pending_leads: l.pending, ...(everyone.join() === l.pending.join() ? {} : { was: { pending_leads: everyone } }) } : {}), ...team, ...(several.has(l.team_id) ? { several: true as const } : {}),
      ...(missing && down ? { led_elsewhere: true as const } : {}),
      why: [
        `Your Church rules ask for a scheduled ${dayLead} on this team (position "${l.role}").`,
        ...(missing ? ["No confirmed lead covers this service time in Planning Center.",
          ...(team.leaders?.length ? [`Planning Center lists ${plural(team.leaders.length, "team leader")} for this team. Leading the team isn't the same as being scheduled to lead ${day.thisOne}.`]
            : team.leaders ? ["Planning Center doesn't list a team leader for this team."] : ["The team's leaders couldn't be read."])]
          : ["Planning Center has a lead scheduled, but their answer or serving time couldn't be confirmed, so Ozzie doesn't count it as covered."]),
      ],
    } }];
  });

  for (const p of result.positions) {
    const pos = label(p.position_id);
    const position = positionOf(p.position_id);
    if ((p.remaining_need ?? 0) > 0) {
      findings.push({
        id: `need:${pos.position_id}`, key: needKey(pos.team_id, pos.name), kind: "needs-people", tone: "decision", position, remaining: p.remaining_need!,
        people: {
          suggestions: bucket(p.candidates, "suggestion"), conflicts: bucket(p.candidates, "possible-conflict"),
          unverified: bucket(p.candidates, "unverified"), left_out: bucket(p.candidates, "excluded"),
        },
        confirmed: peopleIn(pos.team_id, pos.name, "C"), ...leadersOf(pos.team_id),
        why: [
          `Planning Center reports ${plural(p.remaining_need!, "remaining request")} for ${pos.name}.`,
          "That number already accounts for people who accepted or are pending; Ozzie doesn't subtract them again.",
          "People are listed from this position's team in Planning Center, checked against their blockouts and other schedules. They are not ranked.",
        ],
      });
    }
    findings.push(...leadCards.filter(c => c.host === p.position_id).map(c => c.finding));
    for (const assignment of p.pending_assignment_ids) {
      // A scheduled lead's row is checked with each position of their team: one finding per assignment, named for the
      // row's own role, as the blockout finding below is (B-1).
      if (toldPending.has(assignment)) continue;
      toldPending.add(assignment);
      findings.push(requestOf(position, assignment));
    }
  }
  // Every other unanswered row the check holds, whatever coverage made of it (Uncarded).
  const uncarded: Finding[] = [];
  for (const p of mapped.input.positions) for (const a of p.assignments.value) {
    if (a.status !== "U" || toldPending.has(a.assignment_id)) continue;
    toldPending.add(a.assignment_id);
    uncarded.push(requestOf(positionOf(p.position_id), a.assignment_id));
  }
  // Every lead who hasn't answered and is on no lead's card: at their own time, or with the time that isn't known of theirs.
  for (const team of new Set(leads.map(l => l.team_id))) {
    const told = new Set(leadCards.filter(c => c.finding.position!.team_id === team).flatMap(c => c.finding.pending_leads ?? []));
    const row = (i: number, waiting: string[]) => {
      if (!waiting.length) return;
      waiting.forEach(p => told.add(p));
      const l = leads[i]!, at = hostOf(i);
      uncarded.push({ id: `lead:${at}${several.has(team) ? `:${l.interval?.starts_at ?? ""}` : ""}`, key: l.key, kind: "lead-missing", tone: "look",
        position: { id: at, team_id: team, name: l.beside, interval: l.interval }, pending_leads: waiting, why: [] });
    };
    const theirs = leads.flatMap((l, i) => l.team_id === team ? [i] : []);
    for (const i of theirs) row(i, leads[i]!.pending.filter(p => !told.has(p)));
    row(theirs.find(i => leads[i]!.state === "unknown") ?? theirs[0]!, peopleIn(team, leads[theirs[0]!]!.role, "U").filter(p => !told.has(p)));
  }
  // Someone confirmed or pending whose own blockout overlaps their serving time: Worth a look, once per person, naming
  // every role it overlaps (someone on two roles at once is told once). Planning Center still counts them, so no role
  // reads as open and no count changes.
  const blocked = new Map<string, { position_id: string; serving: NonNullable<Finding["serving"]>; covers: ServingInterval[] }>();
  const told = new Set<string>();
  for (const p of result.positions) for (const b of p.scheduled_blockouts) {
    // A scheduled lead is checked with each position of their team: once is enough.
    if (told.has(b.assignment_id)) continue;
    told.add(b.assignment_id);
    const row = members.find(m => m.id === b.assignment_id);
    const name = typeof row?.attributes?.team_position_name === "string" ? row.attributes.team_position_name : label(p.position_id).name;
    const seen = blocked.get(b.person_id) ?? { position_id: p.position_id, serving: [], covers: [] };
    seen.covers.push(...b.every ?? [b.interval]);
    seen.serving.push({ name, team_id: (row && relIds(row, "team")[0]) ?? p.team_id,
      status: pendingByAssignment.get(b.assignment_id)?.status === "U" ? "pending" : "confirmed", interval: b.interval });
    blocked.set(b.person_id, seen);
  }
  for (const [person, { position_id, serving, covers }] of blocked) {
    const first = serving[0]!;
    const times = new Set(serving.map(s => JSON.stringify(s.interval))).size;
    findings.push({
      id: `blockout:${person}`, key: JSON.stringify(["blockout", person]), kind: "blockout", tone: "look",
      position: { id: position_id, team_id: first.team_id, name: first.name, interval: first.interval }, person_id: person, serving, ...covering(covers),
      why: [
        ...new Set(serving.map(s => `Planning Center Services has them ${s.status} for ${s.name}.`)),
        `Planning Center has a blockout for them that overlaps ${times > 1 ? "those times" : "that time"}. A blockout is when someone has told Planning Center they'll be away.`,
        "Planning Center still counts them as scheduled, so its count of who is still needed doesn't change, and Ozzie doesn't change it either.",
        "This is a schedule fact, not a judgment about anyone.",
      ],
    });
  }
  // Blockouts of people scheduled that couldn't be checked (a repeating one isn't placed on dates): never read as clear.
  // Each stands from check to check: a person's blockouts are unknown when one repeats (sunday-capture.ts), and otherwise
  // a blockout's times can't be read; a read that didn't finish is never this (coverage.ts reports it as a scope).
  const blockoutGaps = new Set(result.issues.filter(i => i.code === "blockout-unverified").map(i => i.person_id));
  const uncheckedBlockouts = blockoutGaps.size;
  const repeats = new Set(mapped.input.positions.flatMap(p => p.scheduled ?? []).filter(s => s.blockouts.value === null).map(s => s.person_id));
  for (const s of servingStreaks(capture, rules.checkInAfterSundaysInARow)) {
    findings.push({
      id: `streak:${s.person_id}`, key: JSON.stringify(["streak", s.person_id]), kind: "streak", tone: "look", person_id: s.person_id, sundays: s.sundays,
      why: [
        `Your Church rules say: check in with anyone scheduled ${rules.checkInAfterSundaysInARow} weeks in a row.`,
        `Planning Center shows them confirmed ${plural(s.sundays, "week")} in a row${s.team_position_name ? ` (${s.team_position_name})` : ""}, ending ${day.thisOne}.`,
        "This is a schedule fact, not a judgment about anyone.",
      ],
    });
  }
  // Church rules for kids teams: confirmed people per service time, and background checks (kids-rules.ts).
  const teamNames = new Map<string, string>();
  for (const p of mapped.positions) teamNames.set(p.team_id, teamNames.has(p.team_id) ? `${teamNames.get(p.team_id)!}, ${p.name}` : p.name);
  const kids = kidsFindings(capture, rules, { teamNames, sundayDate: planDate(mapped.plan.sort_date), zone: time_zone, words: day });
  findings.push(...kids.findings);
  const unread = unreadParts(services), groupless = unreadGroups(capture.reads);
  const blockoutLine = uncheckedBlockouts ? countedLine("Blockouts for ", [...blockoutGaps].map(String), "scheduled person", "scheduled people", " couldn't be checked for this service time.") : null;
  const counted = [...groupless, ...kids.counted ?? [], ...(blockoutLine ? [blockoutLine] : []), ...unread.flatMap(u => u.counted ?? [])];
  const scopeIssues = result.issues.filter(isGap);
  const roleOf = (id: string) => mapped.positions.find(p => p.position_id === id)?.name ?? null;
  // Only facts about roles as Planning Center lists them, with every read complete and current: said as roles, not a failed read.
  const roles = !failed.length && !stale && !unread.length ? roleFacts(scopeIssues, roleOf, "Planning Center") : null;
  if (scopeIssues.length || failed.length || stale) findings.push({
    id: "worth-a-look:scope", key: JSON.stringify(["worth-a-look"]), kind: "worth-a-look", tone: "look",
    ...(unread.length ? { unread: unread.map(u => u.line) } : {}), ...(stale ? { stale } : {}), ...(roles ? { role_facts: roles } : {}),
    ...(scopeIssues.length ? { role_gaps: roleGaps(scopeIssues, id => mapped.positions.find(p => p.position_id === id), "Planning Center") } : {}),
    why: [
      ...(stale ? ["This check was read more than 30 minutes ago, so Ozzie doesn't treat it as current."] : []),
      ...(failed.length ? [`${plural(failed.length, "Planning Center read")} didn't complete, so this check isn't a full picture.`] : []),
      ...plainIssues(scopeIssues, roleOf, "Planning Center"),
    ],
  });
  // What the person said on earlier cards, applied to this check. A check that couldn't be completed always shows.
  const kept = applyFeedback(findings, f => briefTarget(f, capture.plan_id, mapped.plan.dates), feedbackOf(rules));
  const more = applyFeedback(uncarded, f => briefTarget(f, capture.plan_id, mapped.plan.dates), feedbackOf(rules));
  const partial = failed.length > 0 || kids.unread === true || uncheckedBlockouts > 0;
  // Read in part only by gaps that stand: no read failed, and every background check not read whole stands.
  const standing_gaps: StandingGaps | null = partial && !failed.length && (!kids.unread || kids.standing) ? {
    blockouts_repeating: unique([...blockoutGaps].filter((id): id is string => id !== null && repeats.has(id))),
    blockouts_other: unique([...blockoutGaps].filter((id): id is string => id !== null && !repeats.has(id))),
    background_checks: kids.standing ?? [],
  } : null;
  return {
    mode: fictional ? "fictional" : capture.kind,
    plan: { id: capture.plan_id, ...mapped.plan, date: planDate(mapped.plan.sort_date), starts_at: planStart(mapped.plan.sort_date, time_zone) },
    time_zone, times, day, checked_at, completed_at: capture.completed_at, status: result.status, stale,
    ...(partial ? { partial: true as const } : {}),
    ...(members.some(m => statusOf(m.attributes?.status) === "?") ? { answers_unread: true as const } : {}),
    ...(rules.checkInAfterSundaysInARow > 0 && capture.reads.some(r => r.collection === "person_schedules" && !!r.person_id && confirmed.has(r.person_id)
      && !!r.body && rows(r.body.data).some(m => statusOf(m.attributes?.status) === "?")) ? { weeks_unread: true as const } : {}),
    ...(kids.unfinished ? { background_checks_unfinished: true as const } : {}),
    ...(kids.notAllMissing ? { kids_checks_not_all_missing: true as const } : {}),
    ...(standing_gaps ? { standing_gaps } : {}),
    ...(partial && !failed.length && !kids.unread && [...blockoutGaps].every(id => id !== null && repeats.has(id)) ? { only_repeating: true as const } : {}),
    sources: { reads: services.length, failed },
    findings: kept.shown,
    ...(kept.hidden.length ? { hidden: kept.hidden.map(h => ({ finding: h.item, entry: h.entry })) } : {}),
    ...(uncarded.length ? { uncarded: { listed: more.shown, aside: more.hidden.map(h => h.item) } } : {}),
    positions: result.positions.map(p => {
      const pos = label(p.position_id);
      return { team_id: pos.team_id, name: pos.name, remaining: p.remaining_need, pending: inSlot(pos.team_id, pos.name, "U").length, lead: p.lead, at: pos.interval?.starts_at ?? null, ...(pos.lead_only ? { lead_only: kept.shown.filter(f => f.position?.id === p.position_id).map(f => f.id) } : {}) };
    }),
    ...(leads.length ? { leads } : {}),
    not_checked: [
      // A capture with Groups reads has its group meetings reported by the operations check.
      ...(capture.reads.some(r => r.collection.startsWith("groups_")) ? [] : ["Group events weren't part of this check."]),
      ...groupless.map(c => c.line),
      "Whether someone is willing to serve isn't something Planning Center records.",
      ...kids.not_checked,
      ...(blockoutLine ? [blockoutLine.line] : []),
      ...unread.map(u => u.line),
      ...(failed.length ? ["Some Planning Center reads didn't complete; see What happened."] : []),
      ...(stale ? ["Anything changed in Planning Center since this check isn't shown. Check again before relying on it."] : []),
    ],
    ...(counted.length ? { counted } : {}),
  };
}

/**
 * A part of the check whose only reasons are facts about roles (`role_facts`): those reasons as the service's page shows
 * them, each a sentence, after a space, for a line that has already said how many roles couldn't be checked. Nothing
 * otherwise. Names resolve on this Mac only; never sent anywhere.
 */
export const roleReasons = (f: Pick<Finding, "role_facts">): string =>
  f.role_facts?.reasons.length ? ` ${f.role_facts.reasons.map(r => /[.!?]$/u.test(r) ? r : `${r}.`).join(" ")}` : "";

/**
 * The one service time a finding is about, as an instant: its role's serving time, a blockout's one serving time, a kids
 * team's time. Null when it names no single time (a role Planning Center lists at more than one time, a person's run of
 * weeks, a check that couldn't be completed).
 */
export function findingTime(f: Pick<Finding, "kind" | "serving" | "position">): string | null {
  if (f.kind === "worth-a-look" || f.kind === "streak") return null;
  return (f.kind === "blockout" ? blockoutTime(f) : f.position?.interval ?? null)?.starts_at ?? null;
}
/**
 * Whether a finding may be about that service time, so nothing may say there is nothing open then (Codex review 15, #3): any
 * of the times it covers, or any at all where its role's time isn't known.
 */
export function mayBeAt(f: Finding, at: string): boolean {
  if (f.kind === "worth-a-look" || f.kind === "streak") return false;
  return (f.covers ?? [f.position?.interval ?? null]).some(t => !t || Date.parse(t.starts_at) === Date.parse(at));
}
/** One service time's part of the page: its start (null for what names no single time), its heading and its items. */
export interface TimeGroup<T> { at: string | null; label: string; items: T[] }
/** The heading for what names no single service time. */
export const NO_ONE_TIME = "Not tied to one service time";
/**
 * A plan with two or more service times (9:00 and 11:00 in one plan), its items by the time each is about, so a pastor
 * sees what each service needs: one group per service time in order (empty ones included, so every service is named),
 * then what names no single time, or a time that isn't one of the plan's service times. Null when the plan has fewer
 * than two service times: the page then lists everything together, as before. Order within a group is kept.
 */
export function byServiceTime<T>(items: readonly T[], timeOf: (item: T) => string | null, times: readonly string[] | undefined, zone: string | null): TimeGroup<T>[] | null {
  const sorted = sortedTimes(times ?? []);
  if (sorted.length < 2) return null;
  const groups: TimeGroup<T>[] = sorted.map(at => ({ at, label: timeLabel(at, sorted, zone), items: [] }));
  const rest: TimeGroup<T> = { at: null, label: NO_ONE_TIME, items: [] };
  for (const item of items) {
    const at = timeOf(item);
    const ms = at === null ? NaN : Date.parse(at);
    (groups.find(g => Date.parse(g.at!) === ms) ?? rest).items.push(item);
  }
  return rest.items.length ? [...groups, rest] : groups;
}

/**
 * The open questions about rooms and follow-ups the Sunday page shows. A part that couldn't be read is listed
 * under What I didn't check instead, so it isn't an open question here too.
 */
export function shownUncertainties(result: OperationsResult | null): OperationsResult["uncertainties"] {
  const unchecked = new Set(result?.unchecked_scope_ids ?? []);
  return (result?.uncertainties ?? []).filter(u => u.scope_id === null || !unchecked.has(u.scope_id));
}

/**
 * What the Sunday page shows, counted as items (never people), so its headline, the sidebar's Sunday count and
 * Today say the same numbers. Decisions: Services findings that need a decision and are still open after the
 * person's own decisions, confirmed room overlaps (Room use needs review) and follow-ups without an owner.
 * Worth a look: the other open Services findings, room overlaps no Church rule confirms, one item for room or
 * follow-up details that couldn't be confirmed, and each group meeting at the same time as serving. An
 * out-of-date rooms check shows none of its findings. What Church rules set aside is already out of both.
 */
export function sundayShownCount(view: Pick<DecidedBrief, "items" | "history">, operations: SundayOperations | null): { decisions: number; looks: number; resolved: number } {
  const open = view.items.filter(i => i.state !== "resolved");
  const ops = operations && !operations.stale ? operations : null;
  const found = ops?.result?.findings ?? [];
  const confirmed = found.filter(f => f.kind !== "room-overlap" || f.certainty === "confirmed").length;
  return {
    decisions: open.filter(i => i.finding.tone === "decision").length + confirmed,
    looks: open.filter(i => i.finding.tone === "look").length + (found.length - confirmed)
      + (shownUncertainties(ops?.result ?? null).length ? 1 : 0) + (ops?.group_meetings.length ?? 0),
    resolved: view.items.length - open.length + view.history.length,
  };
}

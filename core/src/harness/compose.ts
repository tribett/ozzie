// The answer, written on this Mac (structured answers, review 2026-11-14 section C; build contract §5 and §8). The
// model only chose fact ids from the tool results (verify.ts); every sentence here is Ozzie's own: one fixed template
// per kind of fact, filled with the fact's labels, counts, ISO times and fixed words, so its numbers and times are the
// tool's own and nobody is described, ranked, called willing or said to have been contacted. People are shown in
// label order whatever order the model chose them in, which says nothing about anyone. A draft is only ever the
// drafting tool's own text. Labels and ISO times stay in placeholder form here; the app restores them on this Mac.
//
// Some answers are written here without the AI at all (release-app rehearsal, 2026-11-15; owner decisions "Useful help
// when work cannot be completed"): questions about kids teams and background checks (kidsAnswer), which the AI can't
// answer because background checks never reach it and a team's everyday name ("the nursery") is often no position name;
// and the open decisions a decision question's answer left out (decisionsLeftOut). Both run the same read-only tools on
// this Mac and add background checks from the brief itself, so nothing about one is ever in any request. Their names
// are looked up on this Mac with labels of their own (KeptNames), never minted in the session shared with the AI.
import { dayPage, DRAFT_ASK, mentionsBackgroundCheck } from "../ask.js";
import { fold } from "../draft-request.js";
import { BACKGROUND_CHECKS, BACKGROUND_LINE, backgroundChecksOn, forModels, KIDS_UNCOUNTED, kidsTeams, mayBeServing, NONE_FOR_ANYONE } from "../kids-rules.js";
import { plainIssue } from "../coverage-words.js";
import { longDate, sortedTimes, SUNDAY_WORDS, type DayWords } from "../service-day.js";
import type { SundayCapture } from "../sunday-capture.js";
import { groupsTried, type SundayOperations } from "../operations-capture.js";
import { rosterNeedsYou, rosterSummary, unnumberedRoster, type Finding, type RosterRole } from "../sunday-brief.js";
import { canRemind } from "../reminder-draft.js";
import { applyDecisions, type DecidedItem } from "../sunday-decisions.js";
import { namesACheck } from "./background-wording.js";
import { NATIVE_TOOL_ALLOWLIST, type ToolEnvelope } from "./contract.js";
import { parseAnswer, type AnswerKind } from "./fixed.js";
import { checkTime } from "./session.js";
import { serviceKey } from "../service-names.js";
import { FACT_LISTS, localIso, NO_TEAM, OVERVIEW_FOLLOW_UP, OVERVIEW_GROUP, OVERVIEW_ROOM, OVERVIEW_UNCONFIRMED, coveredBy, firstPlanOf, notRead, RESTS_ON, rowAt, type HarnessData, type HarnessTools, type RowSources, type Scope, type UnverifiedPart } from "./tools.js";
import { SYSTEMS, type SystemId } from "../church-systems/types.js";
import { noOneToList } from "../church-systems/facts.js";
import { KIDS_UNIT, roleKey, type KidsUnit } from "../church-systems/kids.js";

export interface ComposedAnswer {
  kind: AnswerKind;
  /** Placeholder-form paragraphs, in the order shown. */
  paragraphs: string[];
  /** The drafting tool's own text, in placeholder form, or null. */
  draft: string | null;
  /** Puts in what only this Mac knows (`OnThisMac`), after the app's restore: `fill(harness.restore(p))`. */
  fill: (shown: string) => string;
}
/**
 * What an answer written on this Mac may look up there (HarnessTools): what a part of the check that couldn't be verified
 * is about, and whether who could help was asked about a role with no volunteer group (B1 Church, issue 54). Absent for
 * the copy for other AI apps (core/mcp/render.ts), which says only what its tool results hold.
 */
export interface OnThisMac {
  unverifiedPart(envelope: ToolEnvelope, row: Record<string, unknown>): UnverifiedPart | null;
  noGroup?(envelope: ToolEnvelope): boolean;
  /** Whether one of the services a result was for isn't read (tools.ts coveredBy). */
  unreadFor?(envelope: ToolEnvelope): boolean;
  /** The findings a row is about, by what each is about (tools.ts findingsOf, openingOf). */
  findingsOf?(envelope: ToolEnvelope, row: Record<string, unknown>): readonly string[] | null;
}

type Row = Record<string, unknown>;
interface Fact { id: number; tool: string; list: string | null; row: Row; payload: Row; envelope: number }

/** Lists whose rows are each about one person: shown in label order. */
const PERSON_LISTS: ReadonlySet<string> = new Set(["people", "pending", "leads_not_accepted", "check_ins", "clashes"]);
export const NOT_FREE = "That doesn't mean they're free or willing; only they can say.";
export const NOT_RANKED = "People are listed in no particular order, not ranked.";
export const NOTHING_TO_DECIDE = "Nothing in this check needs a decision right now.";
/** Said in its place when what was looked up for those decisions wasn't read whole: the Services page's and the phone's own words (Codex review 7, #10). */
export const NOTHING_IN_WHAT_WAS_READ = "Nothing in what was read needs a decision.";
/** The same, when every overview the answer read was for the services a question named (tools.ts `scope`). */
export const nothingToDecideAt = (where: string) => `Nothing at ${where} needs a decision right now.`;
/** Whether a paragraph, as shown, is NOTHING_TO_DECIDE or its scoped form (restored on this Mac). */
export const isNothingToDecide = (p: string): boolean => p === NOTHING_TO_DECIDE || (p.startsWith("Nothing at ") && p.endsWith(" needs a decision right now."));
export const DRAFT_INTRO = "Here is a draft for you to read, change and send yourself. Nothing has been sent.";
/**
 * An answer the facts don't cover, in Ozzie's voice: the tool is never a person, so never "I" (round 5; the model's own
 * instruction, ask.ts NOT_COVERED, is pinned natively and isn't shown). Then what the check does say, which may be a
 * limit ("Breeze doesn't tie a team to each role…"), so never "what Ozzie did read".
 */
export const CANT_TELL = "Ozzie can't tell from what it read.";
export const NOT_COVERED_MORE = "What the check does say:";
/** The Sunday page's tone for a finding the leader decided, until a later check reopens it (review Q L1). */
const RESOLVED = "Resolved by you";

const str = (v: unknown): string | null => typeof v === "string" ? v : null;
const num = (v: unknown): number | null => typeof v === "number" ? v : null;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const list = (items: readonly string[]) => items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}`;
const labels = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const sentence = (s: string) => /[.!?]$/u.test(s) ? s : `${s}.`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The services a scoped result is for (tools.ts `scope`): its `service` labels, in placeholder form; none when unscoped. */
const scopeOf = (p: Row | null | undefined): string[] => typeof p?.["service"] === "string" ? [p["service"]] : labels(p?.["service"]);
/** A church-local ISO time's date and clock ("2026-11-29T10:15-05:00" → 2026-11-29, "10:15 AM"). Null for a UTC time or
 *  anything else, which keeps its full form so the app's restore can say UTC when the church's zone isn't known. */
const LOCAL_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})[+-]\d{2}:\d{2}$/u;
const dayClock = (iso: string | null) => {
  const m = iso ? LOCAL_TIME.exec(iso) : null;
  return m ? { day: m[1]!, clock: `${+m[2]! % 12 || 12}:${m[3]!} ${+m[2]! < 12 ? "AM" : "PM"}` } : null;
};
/**
 * Whether a church-local date (YYYY-MM-DD) is the one date the answer's overview sentence already said above ("For Sunday,
 * November 22, …"), so a service time on it is said by its clock alone. NO_DAY: nothing was said, every time keeps its date.
 */
type SaidDay = (day: string) => boolean;
const NO_DAY: SaidDay = () => false;
/** A service time: its clock alone when its date was already said, else the full ISO time the app shows in plain words. */
const timeOf = (iso: string, said: SaidDay) => { const c = dayClock(iso); return c && said(c.day) ? c.clock : iso; };
/** " at <start>" for a service time, or nothing when it isn't known. */
const at = (time: unknown, said: SaidDay = NO_DAY) => {
  const t = (time as Row | null)?.["starts_at"];
  return typeof t === "string" && t !== "not known" ? ` at ${timeOf(t, said)}` : "";
};
/** The one date a span falls on, or null when it crosses midnight or isn't known. */
const dayOf = (time: unknown) => {
  const t = time as Row | null;
  const a = dayClock(str(t?.["starts_at"])), b = dayClock(str(t?.["ends_at"]));
  return a && b && a.day === b.day ? a.day : null;
};
/** A span: "on <date> from <start> to <end>" when it falls on one date, so the date is said once (and not again when
 *  it was `said`); otherwise both times in full. The app shows the date and full times in plain words. */
const fromTo = (time: unknown, said: SaidDay = NO_DAY) => {
  const t = time as Row | null;
  const a = str(t?.["starts_at"]), b = str(t?.["ends_at"]);
  if (!a || !b || a === "not known" || b === "not known") return "at a time that couldn't be read";
  const x = dayClock(a), y = dayClock(b);
  if (x && y && x.day === y.day) return `${said(x.day) ? "" : `on ${x.day} `}from ${x.clock} to ${y.clock}`;
  return `from ${a} to ${b}`;
};
const needs = (row: Row) => {
  const n = num(row["remaining"]);
  return n === null ? "still needs people; Planning Center's count couldn't be read" : `still needs ${n} more ${n === 1 ? "person" : "people"}, by Planning Center's count`;
};
/**
 * With more than one service watched, a role that still needs people at no time Ozzie could read says so, so its count
 * never reads as a second count for a role at a time said beside it (rehearsal of 0.5.2). The check couldn't place it at
 * one time: none is tied to it, several are, or one couldn't be read; in each, Ozzie can't tie it to one. Unchanged with
 * one service.
 */
const untimed = (row: Row, day: Day) => several(day) && at(row["time"]) === "" ? " Ozzie can't tie this role to one service time." : "";
const needsLine = (row: Row, said: SaidDay, day: Day) => `${str(row["role"]) ?? "A role"}${at(row["time"], said)} ${needs(row)}.${untimed(row, day)}`;
const decided = (row: Row, day: Day) => {
  const d = str(row["decision"]);
  if (!d) return "";
  return ` You decided: ${d === NOT_NEEDED ? `not needed ${forService(day)}` : d}.${row["changed_since_decision"] === true ? " A later check changed something, so it's worth a fresh look." : ""}`;
};
const leaders = (row: Row) => {
  const l = row["team_leaders"];
  if (Array.isArray(l)) return l.length ? ` Team leaders in Planning Center: ${list(labels(l))} (oversight of the team, not a serving assignment).` : "";
  return l === "none listed" ? " Planning Center lists no team leader." : l === "couldn't be read" ? " The team leaders couldn't be read." : "";
};
const request = (v: unknown) => v === "request sent, no answer yet" ? "Planning Center shows the request as sent, with no answer yet."
  : v === "request not sent yet" ? "The request hasn't been sent yet." : "Whether the request was sent isn't known.";
const reasons = (row: Row) => { const r = labels(row["reasons"]); return r.length ? `: ${r.join("; ")}` : ""; };
const differs = (row: Row) => row["status_differs_by_time"] === true ? " This differs between service times." : "";
/**
 * A time that says when Ozzie checked or read something: marked so the app says it on this Mac's clock, while every
 * service and role time stays on the church's (session.ts CHECK_TIME). Anything that isn't an ISO time is left as it is.
 */
const checkedAt = (iso: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/u.test(iso) ? checkTime(iso) : iso;
const worth = (n: unknown, what: string) => typeof n === "number" && n > 0 ? ` Worth a look: ${plural(n, what, `${what}s`)} couldn't be confirmed.` : "";

// The watched service in a sentence (onboarding spec §5.1, decision 18): its real day from the brief's day words
// ("this Wednesday", "this weekend"), or neutral words when they aren't known. Never a fixed "Sunday": a church may meet
// on Wednesday or Saturday night. `null`: composeAnswer's callers that don't pass the day words.
type Day = DayWords | null;
const oneDay = (d: Day) => d?.kind === "weekday" || d?.kind === "weekend";
/** More than one service watched: the day words of a spread with no date (desktop services-merge.ts MANY_SERVICES). A
 *  single plan over several days always has its dates. */
const several = (d: Day) => d?.kind === "spread" && !d.date;
/** After a verb: "serving this Wednesday", "reached that this weekend"; "at this service" otherwise. */
const atService = (d: Day) => d && oneDay(d) ? d.thisOne : "at this service";
/** After "needed" or a team: "this Wednesday", "this weekend"; "for these services", "for your service", "for this service" otherwise. */
const forService = (d: Day) => d && oneDay(d) ? d.thisOne : `for ${d?.thisOne ?? "this service"}`;
/** What a background check runs out before or on: "Wednesday", "this weekend", "these services". */
const dayName = (d: DayWords) => d.kind === "weekday" ? d.day : d.thisOne;
/** The tools' fixed value for a "not needed" decision (vocabulary.json, pinned with native and ozzie.church); said here in the service's own words. */
const NOT_NEEDED = "not needed this Sunday";
/** The overview's service, as its sentence names it: the day words' date ("Wednesday, November 25"; both dates of a
 *  weekend), else the plan's church-local date with its own weekday, else neutral words. Several services at once (day
 *  words of a spread with no date: desktop services-merge.ts MANY_SERVICES): "your services", and no date, so each item
 *  below says its own service's date. */
const overviewWhen = (p: Row, day: Day) => {
  const scope = scopeOf(p);
  if (scope.length) return list(scope);
  if (day && several(day)) return day.thisOne;
  const date = str(p["sunday"]), planDay = date && /^\d{4}-\d{2}-\d{2}$/u.test(date) ? longDate(date) : null;
  return day?.date ?? (planDay && !planDay.startsWith("Invalid") ? planDay : "this service");
};
/**
 * The overview's counts in the Sunday page's words ("3 things need a decision and 2 are worth a look"), never a count of
 * none (owner's read of 0.3.2). With nothing to decide it says what this check found, as the counts it replaces did:
 * findings kept on this Mac, or reads that didn't complete, are said right after it.
 */
const overviewCounts = (d: number, w: number) => {
  const decide = `${d} ${d === 1 ? "thing needs" : "things need"} a decision`;
  return d && w ? `${decide} and ${w} ${w === 1 ? "is" : "are"} worth a look` : d ? decide
    : w ? `this check found nothing that needs a decision, and ${plural(w, "thing", "things")} worth a look`
      : "this check found nothing that needs a decision or is worth a look";
};

/** The overview's kind for a part of the check that couldn't be verified (tools.ts KIND, vocabulary.json). */
const UNVERIFIED = "part of the check couldn't be verified";
/**
 * For one of the overview's rows: what this Mac knows about it (OnThisMac), and the labels that hold those words until
 * `fill`. For who could help's own summary: the Services card's sentence when its role has no volunteer group (`unlisted`).
 */
interface Here { part: UnverifiedPart | null; kept: KeptNames; unlisted?: string; unread?: true }
/**
 * A part of the check that couldn't be verified. Only facts about roles as the church system lists them, with every read
 * complete and current (sunday-brief.ts role_facts): said as the service's page says them, how many roles and each plain
 * reason, its role named on this Mac (polish 2026-11-21), never as reads that didn't complete. Other reasons of its own,
 * with every read of its own service complete: the page's own reasons, even when another service's reads didn't all
 * complete. Reads that didn't complete: how many, as before. Otherwise never a count of none (0.5.7 said "0 Planning
 * Center reads didn't complete"): that it is out of date, or only that part couldn't be verified.
 */
function unverified(row: Row, here: Here | null): string {
  const n = num(row["reads_not_completed"]) ?? 0, old = row["too_old_to_treat_as_current"] === true;
  const part = here?.part ?? null, keep = (s: string) => here!.kept.part(s);
  const at = part?.service ? `At ${keep(part.service)}, ` : "";
  const reasons = part?.reasons.length ? ` ${keep(part.reasons.map(sentence).join(" "))}` : "";
  if (part?.roles) {
    const roles = part.roles === 1 ? "one role" : `${part.roles} roles`;
    return `${at}${at ? roles : capital(roles)} couldn't be checked.${reasons}`;
  }
  if (reasons) return `${at}${at ? "part" : "Part"} of this check couldn't be verified.${reasons}`;
  if (n > 0) return `Part of this check couldn't be verified: ${plural(n, "Planning Center read", "Planning Center reads")} didn't complete.${old ? " The check is also too old to treat as current." : ""}`;
  if (old) return "Part of this check couldn't be verified: the check is too old to treat as current.";
  return `${at}${at ? "part" : "Part"} of this check couldn't be verified.`;
}

/** A finding in the overview or the open roles, by its kind. */
function finding(row: Row, said: SaidDay = NO_DAY, day: Day = null, here: Here | null = null): string | null {
  const role = str(row["role"]) ?? "A role", person = str(row["person"]) ?? "Someone";
  switch (row["kind"]) {
    case "needs people": return needsLine(row, said, day);
    case "no scheduled lead": return `${role}${at(row["time"], said)} has no scheduled lead, and your Church rules ask for one.`;
    case "lead couldn't be confirmed": return `${role}${at(row["time"], said)} has a scheduled lead, but their answer or serving time couldn't be confirmed.`;
    case "pending": return `${person} is pending for ${role}${at(row["time"], said)}. ${request(row["request"])} Pending is not the same as asked.`;
    case "check-in suggested": {
      const n = num(row["sundays_in_a_row"]);
      return `${person} is scheduled ${n === null ? "several" : n} weeks in a row. Your Church rules suggest a check-in, which is about care, not performance.`;
    }
    case "fewer confirmed than the church rules ask": {
      const c = num(row["confirmed"]) ?? 0, needed = num(row["needed"]), asked = num(row["asked_no_answer"]) ?? 0, unsent = num(row["request_not_sent"]) ?? 0;
      // People whose answer Ozzie couldn't read (tools.ts `answer_unreadable`, issue 61): how many, never a name. "1 person"
      // / "2 people" when no one is confirmed and no one asked or not sent is said before it; otherwise "1 more" (issue 59).
      const unread = num(row["answer_unreadable"]) ?? 0;
      // No service time (a B1 Church team counted across the service; an untimed Breeze event): said by its day instead. A
      // B1 team counted at each of its roles' own times (issue 50) carries that time, as Planning Center's do.
      return `${role}${at(row["time"], said) || ` ${atService(day)}`} has ${c ? plural(c, "confirmed person", "confirmed people") : "no confirmed people"}${needed === null ? "" : `, and your Church rules ask for at least ${needed}`}.` +
        `${asked ? ` ${plural(asked, "more is", "more are")} asked with no answer yet.` : ""}${unsent ? ` ${plural(unsent, "more has", "more have")} a request not sent yet.` : ""}` +
        " Pending isn't counted, and Ozzie doesn't check ages." +
        (unread ? ` ${!c && !asked && !unsent ? plural(unread, "person", "people") : `${unread} more`} gave an answer Ozzie couldn't read.` : "");
    }
    case "scheduled with a blockout at this time": {
      const serving = Array.isArray(row["serving"]) ? row["serving"] as Row[] : [];
      const times = new Set(serving.map(s => str((s["time"] as Row | null)?.["starts_at"]))).size;
      // A role's own time isn't known (a B1 Church plan with several start times, for a role the plan's times don't
      // place): the blockout is over the service, as the page says it (sunday-brief.ts `blockoutWhen`).
      const untimed = serving.some(s => s["time"] === "not known");
      return `${person} is scheduled for ${list(serving.map(s => `${str(s["role"]) ?? "a role"} (${str(s["status"]) ?? "status not known"})${at(s["time"], said)}`)) || "a role"}` +
        ` and has a blockout in Planning Center ${untimed ? "during the service" : times > 1 ? "at those times" : "at that time"}. Planning Center still counts them, so ${serving.length > 1 ? "they aren't open spots" : "it isn't an open spot"}.`;
    }
    case UNVERIFIED: return unverified(row, here);
    // Rooms, follow-ups and group meetings in the overview (tools.ts #operationsShown), as their own tools say them.
    case OVERVIEW_ROOM: return `${str(row["room"]) ?? "A room"} has bookings that overlap ${fromTo(row["overlap"], said)}.`;
    case OVERVIEW_FOLLOW_UP: return followUp(row);
    case OVERVIEW_UNCONFIRMED: return "Some room or follow-up details couldn't be confirmed.";
    case OVERVIEW_GROUP: return groupMeets(row, said);
    default: return null;
  }
}
/** A follow-up with no owner, as followups.unowned and the overview give it. Its due time keeps its date: it isn't the service's. */
const followUp = (row: Row) => {
  const due = str(row["due"]);
  return `${str(row["workflow"]) ?? "A follow-up"}, step ${str(row["step"]) ?? "not known"}, ${due && due !== "not known" ? `was due ${due}` : "is overdue"} and has no owner.`;
};
/** Someone whose group meets while they serve, as groups.clashes and the overview give it. */
const groupMeets = (row: Row, said: SaidDay = NO_DAY) => {
  const person = str(row["person"]) ?? "Someone";
  const serving = (Array.isArray(row["serving"]) ? row["serving"] as Row[] : []).map(s => `${str(s["role"]) ?? "a role"} (${str(s["status"]) ?? "status not known"})${at(s["time"], said)}`);
  const meetings = (Array.isArray(row["group_meetings"]) ? row["group_meetings"] as Row[] : []).map(m => at(m["time"], said).trim()).filter(Boolean);
  return `${person} is scheduled for ${list(serving) || "a role"} while their group meets${meetings.length ? ` ${list(meetings)}` : " at the same time"}.`;
};
/** A finding the leader settled: their decision, and no later check changed it. Listed, never counted as open (tools.ts #overview). */
const settled = (row: Row) => typeof row["decision"] === "string" && row["changed_since_decision"] !== true;
const DECIDE = "Needs a decision", LOOK = "Worth a look";
/** One of the overview's rows in the Sunday page's tone: "Resolved by you" once the leader decided it, as the overview no longer counts it. */
const toneOfRow = (row: Row) => settled(row) ? RESOLVED : row["tone"] === "needs a decision" ? DECIDE : LOOK;
/** One of the overview's rows without its tone, which the answer says once for its group (composeAnswer). */
const overviewRow = (row: Row, day: Day, said: SaidDay = NO_DAY, here: Here | null = null) => { const text = finding(row, said, day, here); return text ? `${text}${decided(row, day)}` : null; };

/** The church systems other than Planning Center a Services tool's source may name (tools.ts HarnessData `source`). */
const OTHER_SYSTEMS: ReadonlySet<string> = new Set(Object.values(SYSTEMS).map(s => s.name));
/** The system an answer's Services facts came from, when it isn't Planning Center: every fact of one answer is one church's. */
const otherSystemOf = (evidence: readonly ToolEnvelope[]): string | null => evidence.find(e => OTHER_SYSTEMS.has(e.source))?.source ?? null;
/**
 * Ozzie's sentences say where Services facts come from as Planning Center; for a church on another system (`system`) the
 * same sentences name it instead ("by B1 Church's count", "B1 Church still counts them"). Planning Center's are unchanged.
 */
const inSystem = (text: string, system: string | null) => system ? text.replace(/Planning Center Services/gu, system).replace(/Planning Center/gu, system) : text;
/** A role no one can be listed for, because the system ties no team to its roles (Breeze). */
const noTeam = (role: string, system: string | null) => `${system ?? "This church system"} doesn't tie a team to each role, so Ozzie can't suggest who could help with ${role}.`;

/** The sentence for one fact: a row of one of a tool's FACT_LISTS, or the payload itself (`list` null). */
function sentenceFor(f: Fact, day: Day, said: SaidDay = NO_DAY, system: string | null = null, here: Here | null = null): string | null {
  const { tool, list: key, row, payload } = f;
  const role = str(row["role"]) ?? "this role", person = str(row["person"]) ?? "Someone";
  if (key === null) {
    if (tool === "sunday.who_could_help" && payload["people_listed"] === NO_TEAM) return noTeam(str((payload["asked_for"] as Row | null)?.["role"]) ?? "this role", system);
    // A role with no volunteer group (B1 Church, issue 54): there is no team to have listed anyone on.
    if (tool === "sunday.who_could_help" && here?.unlisted) return here.unlisted;
    const line = summary(tool, payload, day);
    // Beside a service that isn't read, the overview never says the check found nothing: only what was read holds none
    // (as openDecisions says it, for the services named or for all; Codex review 11, #H5).
    return here?.unread && line && num(payload["needs_a_decision"]) === 0 && num(payload["worth_a_look"]) === 0
      ? line.replace(/^For .*?this check found nothing[^.]*\./u, scopeOf(payload).length ? CANT_TELL : NOTHING_IN_WHAT_WAS_READ) : line;
  }
  switch (`${tool} ${key}`) {
    case "sunday.overview findings": {
      const text = overviewRow(row, day, said, here);
      return text ? `${toneOfRow(row)}: ${text}` : null;
    }
    case "sunday.open_needs needs": {
      if (row["kind"] !== "needs people") { const text = finding(row, said, day); return text ? `${text}${notAccepted(row)}${leaders(row)}${decided(row, day)}` : null; }
      const confirmed = labels(row["confirmed"]);
      const p = (row["people_listed"] ?? {}) as Row;
      const counts = [[p["no_overlap_found"], "with no overlap found"], [p["possible_conflict"], "with a possible conflict"],
        [p["needs_confirmation"], "whose availability needs confirmation"], [p["left_out"], "left out"]]
        .flatMap(([n, what]) => typeof n === "number" && n > 0 ? [`${n} ${what as string}`] : []);
      const none = row["people_listed"] === NO_TEAM ? ` ${noTeam(role, system)}` : "";
      return `${finding(row, said, day)}${confirmed.length ? ` Already confirmed: ${list(confirmed)}.` : ""}${counts.length ? ` On the team: ${list(counts)}.` : ""}${none}${leaders(row)}${decided(row, day)}`;
    }
    case "sunday.who_could_help times": return needsLine(row, said, day);
    // One team's share of the tool's summary, when the role is in more than one service (byTeam).
    case `sunday.who_could_help ${TEAM}`: {
      const n = rowsOf({ payload } as ToolEnvelope, "people").filter(p => p["role"] === row["role"]).length;
      // Never "0 people" of a team whose own list wasn't read (Codex review 12, #M6).
      return !n && listUnread(payload, row["role"]) ? null : `On the team for ${role}, the check listed ${plural(n, "person", "people")}.`;
    }
    case "sunday.who_could_help people":
      switch (row["status"]) {
        case "no overlap found": return `${person} has no overlap found for ${role}.${differs(row)}`;
        case "availability needs confirmation": return `${person}'s availability for ${role} needs confirmation${reasons(row)}.${differs(row)}`;
        case "possible conflict": return `${person} has a possible conflict for ${role}${reasons(row)}.${differs(row)}`;
        case "left out": return `${person} was left out for ${role}${reasons(row)}.${differs(row)}`;
        default: return null;
      }
    case "sunday.pending_requests pending": return `${person} is pending for ${role}${at(row["time"], said)}. ${request(row["request"])}`;
    case "sunday.pending_requests leads_not_accepted": return `${person} is scheduled to lead ${role} but hasn't accepted.`;
    case "sunday.rule_checkins check_ins": {
      const n = num(row["sundays_in_a_row"]);
      return `${person} is scheduled ${n === null ? "several" : n} weeks in a row; a check-in is about care, not performance.`;
    }
    case "rooms.conflicts rooms": {
      const room = str(row["room"]) ?? "A room";
      // The overlap's date is said once; a booking on that same date doesn't say it again.
      const day = dayOf(row["overlap"]);
      const bookings = (Array.isArray(row["bookings"]) ? row["bookings"] as Row[] : []).map(b => `${fromTo(b["time"], d => d === day)} (${str(b["approval"]) ?? "approval not known"})`);
      const setup = num(row["setup_minutes"]);
      const rule = row["church_rule"] === "not shared" ? " Your Church rules say this room isn't shared." : " No room rule is set for it.";
      const worked = row["worked_out_in_planning_center"] === "not worked out" ? " Planning Center doesn't show it as worked out." : " Whether it was worked out couldn't be read.";
      // The Sunday page's own label: confirmed by a Church rule and Calendar's conflict record, or Worth a look.
      const tone = row["label"] === "Room use needs review" ? "Room use needs review" : "Worth a look";
      return `${tone}: ${room} has bookings that overlap ${fromTo(row["overlap"], said)}${bookings.length ? `; the bookings are ${list(bookings)}` : ""}${setup ? `, with ${setup} minutes of setup time` : ""}.${rule}${worked}`;
    }
    case "followups.unowned follow_ups": return followUp(row);
    case "groups.clashes clashes": return `Worth a look: ${groupMeets(row, said)}`;
    case "today.attention items": {
      const contacted = row["volunteers_contacted"] === "not contacted, according to the message" ? " The message says volunteers have not been contacted." : "";
      return `${row["label"] === "Needs a decision" ? "Needs a decision" : "Worth a look"}: ${str(row["event"]) ?? "An event"}${at({ starts_at: row["starts_at"] })}. ${sentence(capital(str(row["kind"]) ?? "something needs a look"))}${contacted}`;
    }
    default: return null;
  }
}
const notAccepted = (row: Row) => { const p = labels(row["scheduled_to_lead_not_accepted"]); return p.length ? ` Scheduled to lead but hasn't accepted: ${list(p)}.` : ""; };

/** The sentence for a tool's own summary (the payload's fact). */
function summary(tool: string, p: Row, day: Day): string | null {
  const status = str(p["status"]);
  if (status === "not granted") {
    const what = tool === "rooms.conflicts" ? "Rooms" : tool === "followups.unowned" ? "Follow-ups" : "Group meetings";
    return `${what} aren't part of this Planning Center connection.`;
  }
  switch (tool) {
    case "sunday.overview": {
      const d = num(p["needs_a_decision"]) ?? 0, w = num(p["worth_a_look"]) ?? 0, failed = num(p["reads_not_completed"]) ?? 0;
      const mode = p["mode"] === "recording" ? " This is a saved copy of a check, not a current check." : p["mode"] === "fictional" ? " This is fictional example data." : "";
      // Background checks never reach the tools, so the counts above leave them out; said so, as the service's page counts
      // them, so the two counts never read as a contradiction and "nothing" never reads as an all clear (review of 0.3.2 wording).
      const kept = p["kept_on_this_mac"] === "some findings are shown only in Ozzie on this Mac" ? ` ${keptNote(day)}` : "";
      return `For ${overviewWhen(p, day)}, ${overviewCounts(d, w)}.${failed ? ` ${plural(failed, "Planning Center read", "Planning Center reads")} didn't complete.` : ""}${kept}${mode}`;
    }
    case "sunday.open_needs": {
      const rows = Array.isArray(p["needs"]) ? p["needs"] as Row[] : [];
      // Those left out of a copy cut to fit are counted too (tools.ts fit; Codex review 16, #5).
      // (A team with no lead at several times is one role: tools.ts #leadRole.)
      const gone = (p["left_out"] ?? {}) as Row, count = (kind: string, cut: unknown) => new Set(rows.filter(r => r["kind"] === kind).map(r => r["lead_role"] ?? r)).size + (num(cut) ?? 0);
      const open = count("needs people", gone["needs"]), lead = count("no scheduled lead", gone["lead_role"]);
      // For the services a question named: said first (tools.ts `scope`).
      const scope = scopeOf(p), found = scope.length ? `At ${list(scope)}, this check found` : "This check found";
      // (Unless that isn't known of them all: tools.ts #openNeeds.)
      if (!open && !lead) return p["status"] === "not fully checked" ? CANT_TELL : `${found} no role that still needs people, and none without a scheduled lead.`;
      // A count of none isn't said (owner's read of 0.3.2): "and 0 with no scheduled lead" adds nothing.
      const people = `${plural(open, "role", "roles")} that still need${open === 1 ? "s" : ""} people`;
      return `${found} ${open && lead ? `${people} and ${lead} with no scheduled lead` : open ? people : `${plural(lead, "role", "roles")} with no scheduled lead`}.`;
    }
    case "sunday.who_could_help": {
      // For the services a question named, the role as its one team's own label, which restores with its service.
      const scope = scopeOf(p), own = teamsIn(p), at = scope.length ? ` at ${list(scope)}` : "";
      const role = (scope.length && own.length === 1 ? own[0] : null) ?? (scope.length ? str(p["role"]) : null) ?? str((p["asked_for"] as Row | null)?.["role"]) ?? "This role";
      if (p["open_need"] === "none in the last check") return `${role} has no open need${at} in the last check.`;
      // A church system's role whose need the check couldn't tell (tools.ts `#whoCouldHelp`, review of round 4, M1).
      if (p["open_need"] === "not known") return `The check couldn't tell whether ${str(p["role"]) ?? role} needs anyone${at}, so Ozzie doesn't list anyone for it.`;
      // Everyone the check listed, those left out of a copy cut to fit included. No order is named: the app's card shows
      // them alphabetically and Ask in person-id order, each saying so beside the people it shows (review K).
      const n = (Array.isArray(p["people"]) ? p["people"].length : 0) + (num(p["left_out_for_length"]) ?? 0) - (num((p["left_out"] as Row | undefined)?.["times"]) ?? 0);
      // (No one listed from a team whose list wasn't read isn't "0 people": tools.ts #noneUnsaid, Codex review 11, #H5.)
      if (!n && status === "not fully checked") return CANT_TELL;
      // The role in more than one service, with people left out for length: which team they were on isn't known, so the
      // count is said once for every team (otherwise each team's own count is said with its lines, byTeam). The rows are
      // each team's, so someone on two of them is two rows: said so, never a count of people that may be too high.
      const teams = teamsIn(p);
      if (teams.length > 1) return `On the teams for ${list(teams)}, the check listed ${plural(n, "person", "people")}, counting anyone on more than one of these teams once for each team.`;
      return `On the team for ${role}, the check listed ${plural(n, "person", "people")}.`;
    }
    case "sunday.pending_requests": {
      const n = counted(p, "pending"), m = counted(p, "leads_not_accepted");
      // A zero isn't said where a service wasn't read whole (tools.ts #noneUnsaid, Codex review 11, #H5): that number's
      // part is left out, each judged by itself (Codex review 12, #M2).
      const cant = Array.isArray(p["not_fully_checked"]) ? p["not_fully_checked"] as unknown[] : null;
      const unsure = (list: string) => status === "not fully checked" && (!cant || cant.includes(list));
      const parts = [...(n || !unsure("pending") ? [plural(n, "pending request", "pending requests")] : []),
        ...(m || !unsure("leads_not_accepted") ? [`${plural(m, "scheduled lead", "scheduled leads")} who ${m === 1 ? "hasn't" : "haven't"} accepted`] : [])];
      if (!parts.length) return CANT_TELL;
      const scope = scopeOf(p);
      return `${scope.length ? `At ${list(scope)}, ` : ""}Planning Center shows ${parts.join(" and ")}. Pending means not accepted yet, which is not the same as asked.`;
    }
    case "sunday.rule_checkins": {
      const t = p["check_in_after_sundays_in_a_row"], n = counted(p, "check_ins");
      if (t === "off") return "Check-ins are turned off in your Church rules.";
      if (status === "not fully checked") return CANT_TELL;
      const scope = scopeOf(p);
      return `Your Church rules suggest a check-in after ${typeof t === "number" ? t : "several"} weeks in a row; ${plural(n, "person", "people")} reached that ${scope.length ? `at ${list(scope)}` : atService(day)}.`;
    }
    case "sunday.not_checked": {
      const reads = num(p["reads"]) ?? 0, failed = num(p["reads_not_completed"]) ?? 0;
      const lines = [...labels(p["services"]), ...labels(p["rooms_follow_ups_groups"])].map(sentence);
      // For the services a question named, said first (tools.ts `scope`).
      const scope = scopeOf(p), at = scope.length ? `At ${list(scope)}, ` : "";
      return [failed ? `${at}${at ? "of" : "Of"} ${reads} Planning Center reads, ${failed} didn't complete.` : `${at}${at ? "all" : "All"} ${reads} Planning Center reads completed.`,
        ...(p["too_old_to_treat_as_current"] === true ? ["This check is too old to treat as current."] : []), ...lines].join(" ");
    }
    case "rooms.conflicts": {
      const n = counted(p, "rooms");
      const head = status === "room use needs review" ? `${plural(n, "room booking overlap", "room booking overlaps")} need${n === 1 ? "s" : ""} review.`
        : status === "no overlap found" ? "No room booking overlaps were found." : "Room bookings weren't fully checked, so this isn't the same as no overlap.";
      return `${head}${worth(p["worth_a_look"], "room detail")}`;
    }
    case "followups.unowned": {
      const n = counted(p, "follow_ups");
      const head = status === "needs an owner" ? `${plural(n, "overdue follow-up has", "overdue follow-ups have")} no owner.`
        : status === "no unowned overdue follow-ups found" ? "No overdue follow-ups without an owner were found." : "Follow-ups weren't fully checked, so this isn't the same as none overdue.";
      return `${head}${worth(p["worth_a_look"], "follow-up detail")}`;
    }
    case "groups.clashes": {
      const n = counted(p, "clashes");
      const serving = atService(day);
      return status === "group meets while serving" ? `${plural(n, `person serving ${serving} has`, `people serving ${serving} have`)} a group meeting at the same time.`
        : status === "no clash found" ? `No one serving ${serving} has a group meeting at the same time.` : "Group meetings weren't fully checked, so this isn't the same as no clash.";
    }
    case "today.attention": {
      const s = status === "needs a decision" ? "something needs a decision" : status === "worth a look" ? "something is worth a look" : "nothing needs attention";
      const gaps = num(p["gaps"]);
      // When it was imported: a time Ozzie read something, said on this Mac's clock (session.ts CHECK_TIME).
      return `In the fictional email and calendar import${str(p["imported_at"]) && p["imported_at"] !== "not known" ? ` from ${checkedAt(str(p["imported_at"])!)}` : ""}, ${s}.${gaps ? " Part of the import needs a closer look." : ""}`;
    }
    case "rules.current": {
      const t = p["check_in_after_sundays_in_a_row"];
      const leads = (Array.isArray(p["sunday_leads"]) ? p["sunday_leads"] as Row[] : []).flatMap(l => str(l["lead_role"]) ?? []);
      const rooms = (Array.isArray(p["rooms"]) ? p["rooms"] as Row[] : []).map(r => `${str(r["room"]) ?? "A room"} isn't shared${num(r["setup_minutes"]) ? `, with ${num(r["setup_minutes"])!} minutes of setup time` : ""}.`);
      // The lead rule as Church rules names it: "a scheduled Wednesday lead", or "a scheduled lead" (sunday-brief.ts dayLead).
      const lead = day?.kind === "weekday" ? `scheduled ${day.day} lead` : "scheduled lead";
      // No rule given at all: a church on another system, where Ozzie doesn't count weeks in a row (tools.ts `#rules`).
      return [t === undefined ? "Check-ins after several weeks in a row work with Planning Center only for now."
        : t === "off" ? "Your Church rules don't suggest check-ins." : `Your Church rules suggest a check-in after ${typeof t === "number" ? t : "several"} weeks in a row.`,
        leads.length ? `They ask for a ${lead} for ${list(leads)}.` : `They don't ask for a ${lead}.`, ...rooms].join(" ");
    }
    case "planning_center.refresh": {
      if (status !== "checked again") return "The last Planning Center check is current, so Ozzie didn't need to check again.";
      // Never "0 didn't complete" (0.5.7): reads that didn't complete are counted only when there are some.
      const reads = num(p["reads"]) ?? 0, failed = num(p["reads_not_completed"]) ?? 0;
      return failed ? `Ozzie checked Planning Center again: ${plural(reads, "read", "reads")}, ${failed} didn't complete.`
        : reads > 1 ? `Ozzie checked Planning Center again: all ${reads} reads completed.` : reads === 1 ? "Ozzie checked Planning Center again: its one read completed."
          : "Ozzie checked Planning Center again.";
    }
    case "drafts.prepare_note": return "No draft was prepared, because that person isn't listed for an open need of this role.";
    default: return null;
  }
}

const idNumber = (id: unknown) => typeof id === "string" ? Number(id.slice(1)) : NaN;
const labelNumber = (label: unknown) => typeof label === "string" ? Number(/\d+/u.exec(label)?.[0] ?? NaN) : NaN;

/** Every fact the evidence holds, by id, with where it sits. */
function factsIn(evidence: readonly ToolEnvelope[]): Map<string, Fact> {
  const out = new Map<string, Fact>();
  evidence.forEach((e, envelope) => {
    const payload = e.payload as Row | null;
    if (!payload || typeof payload !== "object") return;
    if (typeof payload["fact"] === "string") out.set(payload["fact"], { id: idNumber(payload["fact"]), tool: e.tool, list: null, row: payload, payload, envelope });
    for (const key of FACT_LISTS[e.tool as keyof typeof FACT_LISTS] ?? []) {
      const rows = payload[key];
      if (Array.isArray(rows)) for (const row of rows as Row[]) if (row && typeof row["fact"] === "string") out.set(row["fact"], { id: idNumber(row["fact"]), tool: e.tool, list: key, row, payload, envelope });
    }
  });
  return out;
}
/**
 * Ozzie's order: the order the tools gave the facts in, with each list of people in label order. Never the model's.
 * `rank`: which tool's results come first (composeRead: the tools' fixed order, not the order they were looked up in);
 * by default the order they were looked up in.
 */
function ordered(facts: readonly Fact[], rank: (f: Fact) => number = () => 0): Fact[] {
  const byId = [...facts].sort((a, b) => rank(a) - rank(b) || a.id - b.id);
  const group = (f: Fact) => f.list !== null && PERSON_LISTS.has(f.list) ? `${f.envelope}:${f.list}` : `#${f.id}`;
  const first = new Map<string, number>();
  byId.forEach((f, i) => { if (!first.has(group(f))) first.set(group(f), i); });
  return byId.sort((a, b) => first.get(group(a))! - first.get(group(b))! ||
    (labelNumber(a.row["person"]) || 0) - (labelNumber(b.row["person"]) || 0) || a.id - b.id);
}

/**
 * How many a summary counts: the rows it lists, those left out of a copy cut to fit, and those a Church rule sets aside
 * (tools.ts setAsideCounts), so the number is the check's own whatever is listed (Codex review 12, #M4).
 */
const counted = (p: Row, key: string): number => (Array.isArray(p[key]) ? (p[key] as unknown[]).length : 0)
  + (CUT_LISTS.has(key) ? num(p["left_out_for_length"]) ?? 0 : 0) + (num((p["left_out"] as Row | undefined)?.[key]) ?? 0);
/** The lists a copy cut to fit leaves rows out of (tools.ts `fit`), each its tool's only one: of the pending requests and leads, it says how many of each. */
const CUT_LISTS: ReadonlySet<string> = new Set(["check_ins", "rooms", "follow_ups", "clashes"]);
/** Whether a role's times say its team's list wasn't read and lists no one (tools.ts #whoCouldHelp). */
const listUnread = (p: Row, role: unknown) => rowsOf({ payload: p } as ToolEnvelope, "times").some(t => t["role"] === role && t["status"] === "not fully checked");

/** The list name of one team's share of who could help's summary (byTeam); never a list any tool gives. */
const TEAM = "team";
/**
 * The role labels a who-could-help result is about, in its order: one, or with more than one service watched one per
 * team when the role is in more than one service (tools.ts #byTeam), each restored with its own service on this Mac.
 */
function teamsIn(p: Row): string[] {
  const rows = [...(Array.isArray(p["times"]) ? p["times"] as Row[] : []), ...(Array.isArray(p["people"]) ? p["people"] as Row[] : [])];
  return [...new Set(rows.flatMap(r => str(r["role"]) ?? []))];
}
/**
 * A who-could-help result about more than one team (one role in more than one service watched), said one team at a time:
 * that team's share of the summary ("On the team for Greeter (Youth Night), the check listed 3 people."), its times, then
 * its people, so every line about one service sits together. A summary with people left out for length stays one sentence
 * for every team, first (summary). Every other fact, and a result about one team, keeps Ozzie's order.
 */
function byTeam(chosen: readonly Fact[]): Fact[] {
  const out: Fact[] = [], done = new Set<number>();
  for (const f of chosen) {
    const teams = f.tool === "sunday.who_could_help" ? teamsIn(f.payload) : [];
    if (teams.length < 2) { out.push(f); continue; }
    if (done.has(f.envelope)) continue;
    done.add(f.envelope);
    const mine = chosen.filter(g => g.envelope === f.envelope), summary = mine.find(g => g.list === null);
    // One sentence for every team: with people left out for length, or where no team's list was read ("can't tell", once).
    const shared = summary && ((num(summary.payload["left_out_for_length"]) ?? 0) > 0
      || (!rowsOf({ payload: summary.payload } as ToolEnvelope, "people").length && teams.every(t => listUnread(summary.payload, t))));
    if (summary && shared) out.push(summary);
    for (const team of teams) {
      if (summary && !shared) out.push({ ...summary, list: TEAM, row: { role: team } });
      out.push(...mine.filter(g => g.list === "times" && g.row["role"] === team), ...mine.filter(g => g.list === "people" && g.row["role"] === team));
    }
    out.push(...mine.filter(g => g.list !== null && !teams.includes(str(g.row["role"]) ?? "")));
  }
  return out;
}

const isLead = (f: Fact) => f.tool === "sunday.overview" && f.list === null;
/**
 * The one date the overview's sentence names ("For Sunday, November 22, …"), so a time on it below can be said by its clock
 * alone. NO_DAY when no overview sentence is said, it names no single date (a weekend's two, "this service"), or two
 * overviews name different ones.
 */
function saidBy(leads: readonly Row[], day: Day): SaidDay {
  const whens = new Set(leads.map(p => overviewWhen(p, day)));
  const when = whens.size === 1 ? [...whens][0]! : null;
  return when ? (d: string) => longDate(d) === when : NO_DAY;
}
/**
 * Whether a fact is the open roles' own summary ("This check found 2 roles that still need people.") and the answer's
 * other lines already say every role it counts, in full (owner's read of 0.3.2): then it adds nothing and isn't said. It
 * is said whenever it adds a fact: a role it counts that no line says, or rows left out of it for length.
 */
function repeatsRows(f: Fact, chosen: readonly Fact[], ids: IdsOf): boolean {
  if (f.tool !== "sunday.open_needs" || f.list !== null || (num(f.payload["left_out_for_length"]) ?? 0) > 0) return false;
  const counted = rowsOf({ payload: f.payload } as ToolEnvelope, "needs").filter(r => r["kind"] === "needs people" || r["kind"] === "no scheduled lead");
  const said = saidOf(chosen.filter(g => g !== f), ids);
  return counted.length > 0 && counted.every(r => { const row = { ...f, list: "needs", row: r }; return keysOf(row, ids(row)).every(said); });
}
/**
 * The overview's rows an answer says, grouped as the Sunday page groups them (needs a decision, worth a look, then what the
 * leader resolved), each group under one short label line rather than a label on every row (owner's read of 0.3.2), in the
 * overview's order within each group. With the overview's sentence said above (`lead`), no label when that sentence
 * already says what every row is: it counts only decisions and every row needs one, or only worth a look and every row is.
 * `last`: nothing but the closing notes follows. Otherwise a line after the group (another tool's follow-up or pending
 * request, which has no tone of its own) would read as part of it, so each row keeps its own label, as it always did.
 */
function grouped(rows: readonly { tone: string; text: string }[], lead: Row | null, last: boolean): string[] {
  if (!last) return rows.map(r => `${r.tone}: ${r.text}`);
  const tones = [DECIDE, LOOK, RESOLVED].filter(t => rows.some(r => r.tone === t));
  const d = num(lead?.["needs_a_decision"]) ?? 0, w = num(lead?.["worth_a_look"]) ?? 0;
  const plain = lead !== null && tones.length === 1 && (tones[0] === DECIDE ? d > 0 && w === 0 : tones[0] === LOOK && d === 0 && w > 0);
  return tones.flatMap(t => [...(plain ? [] : [`${t}:`]), ...rows.filter(r => r.tone === t).map(r => r.text)]);
}

/**
 * Ozzie's lines for the chosen facts, in Ozzie's order, the notes said after them, and what puts in the words only this
 * Mac knows (`local`, held as labels of their own until then; nothing to put in without it). `rank`: as for `ordered`.
 */
function composeLines(facts: readonly string[], evidence: readonly ToolEnvelope[], day: Day, local: OnThisMac | null = null,
  rank?: (f: Fact) => number): { lines: string[]; after: string[]; fill: (shown: string) => string } {
  const system = otherSystemOf(evidence);
  const all = factsIn(evidence);
  const picked = [...new Set(facts)].flatMap(id => all.get(id) ?? []);
  const onMac = new KeptNames();
  const own = (Object.keys(SYSTEMS) as SystemId[]).find(s => SYSTEMS[s].name === system);
  const here = (f: Fact): Here | null => {
    if (!local) return null;
    if (f.tool === "sunday.overview" && f.list === null && local.unreadFor?.(evidence[f.envelope]!)) return { part: null, kept: onMac, unread: true };
    if (f.tool === "sunday.overview" && f.list === "findings" && f.row["kind"] === UNVERIFIED) return { part: local.unverifiedPart(evidence[f.envelope]!, f.row), kept: onMac };
    // Who could help for a role with no volunteer group, on a system that ties teams to roles: as its Services card says it.
    if (f.tool === "sunday.who_could_help" && f.list === null && own && SYSTEMS[own].teamMembers && local.noGroup?.(evidence[f.envelope]!)) {
      return { part: null, kept: onMac, unlisted: noOneToList(own) };
    }
    return null;
  };
  const idsOf = idsFrom(local, evidence);
  // A room or follow-up chosen both from the overview and from its own tool is said once, in its own tool's fuller words.
  const ownSaid = picked.filter(f => f.tool !== "sunday.overview" && f.list !== null), ownRows = new Map<number, (key: string) => boolean>();
  const ownTool = (f: Fact) => { const said = ownRows.get(f.envelope) ?? saidOf(ownSaid, idsOf); ownRows.set(f.envelope, said); return keysOf(f, idsOf(f)).some(said); };
  const chosen = byTeam(ordered(picked.filter(f => !(f.tool === "sunday.overview" && f.list === "findings"
    && (f.row["kind"] === OVERVIEW_ROOM || f.row["kind"] === OVERVIEW_FOLLOW_UP) && ownTool(f))), rank));
  // Each fact's sentence as it was always written (`key`, with every date and each overview row's own tone), which decides
  // what is said once; what is shown can leave out what the answer already said.
  const rendered = chosen.flatMap(f => {
    if (repeatsRows(f, chosen, idsOf)) return [];
    const key = sentenceFor(f, day, NO_DAY, system, here(f));
    return key ? [{ f, key }] : [];
  });
  // A row this Mac knows the finding of (tools.ts findingsOf) is that finding by what it is about alone, never by the words or label a
  // tool gave it (Codex review 12, #M9): each finding is said once, and two that read the same are both said. It stands in
  // its team's block, else in the overview's group, else where its fullest words were.
  const ids = rendered.map(r => idsOf(r.f));
  const fromOverview = (f: Fact) => f.tool === "sunday.overview" && f.list === "findings";
  const inTeam = (f: Fact) => f.tool === "sunday.who_could_help" && f.list === "times" && teamsIn(f.payload).length > 1;
  /** The fuller of two rows' words for one finding: what the person decided, then the longer sentence, then the open roles'. */
  const fullest = (a: number, b: number) => Number(rendered[b]!.key.includes(" You decided: ")) - Number(rendered[a]!.key.includes(" You decided: "))
    || rendered[b]!.key.length - rendered[a]!.key.length || Number(rendered[b]!.f.tool === "sunday.open_needs") - Number(rendered[a]!.f.tool === "sunday.open_needs");
  const stands = new Set<number>(), wordsOfRow = new Map<Fact, Fact>();
  for (const id of new Set(ids.flatMap(x => x ?? []))) {
    const mine = rendered.flatMap((_, i) => ids[i]?.includes(id) ? [i] : []);
    // Where only the overview's words say what the leader decided, its row stands, under its group (Codex review 13, #M6).
    const settled = mine.filter(i => rendered[i]!.key.includes(" You decided: "));
    const place = (settled.length && settled.every(i => fromOverview(rendered[i]!.f)) ? settled[0] : undefined)
      ?? mine.find(i => inTeam(rendered[i]!.f)) ?? mine.find(i => fromOverview(rendered[i]!.f));
    // (The overview's own words carry its group's label, so only its group says them.)
    const words = mine.filter(i => (ids[i]!.length === 1 || i === place) && (place === undefined || fromOverview(rendered[place]!.f) || !fromOverview(rendered[i]!.f))).sort(fullest)[0];
    const at = place ?? words ?? mine[0]!;
    if (stands.has(at)) continue;
    stands.add(at);
    if (words !== undefined && words !== at && ids[at]!.length === 1) wordsOfRow.set(rendered[at]!.f, rendered[words]!.f);
  }
  // Two tools can describe the same need: a sentence said in full at the start of a longer one (or said twice) is
  // shown once, in the longer sentence's place. One team's time and count when the role is in more than one service
  // (byTeam) keeps its place among that team's lines instead, said in the open roles' fuller words, so every line about
  // one service still sits together.
  const fuller = new Map<number, number>();
  rendered.forEach((r, i) => {
    if (ids[i] || !inTeam(r.f)) return;
    const j = rendered.findIndex((o, k) => k !== i && o.f.tool === "sunday.open_needs" && o.key.startsWith(`${r.key} `) && ![...fuller.values()].includes(k));
    if (j >= 0) fuller.set(i, j);
  });
  const moved = new Set(fuller.values());
  // Two sentences of one result that read the same are two things, each said (Codex review 11, #M1); the same one of another
  // result is that thing again. `nth`: which of its own result's like sentences one is.
  const nth = rendered.map((r, i) => rendered.slice(0, i).filter(o => o.f.envelope === r.f.envelope && o.key === r.key).length);
  const inLonger = (key: string) => Math.max(0, ...rendered.map(o => rendered.filter(x => x.f.envelope === o.f.envelope && x.key.startsWith(`${key} `)).length));
  const once = rendered.flatMap((r, i) => ids[i] ? stands.has(i) ? [r] : [] : fuller.has(i) ? [rendered[fuller.get(i)!]!] : moved.has(i) ? []
    : nth[i]! < inLonger(r.key) || rendered.some((o, j) => j < i && o.key === r.key && nth[j] === nth[i]) ? [] : [r]);
  // One of the overview's rows said again by another tool, in the same words or at the start of a longer sentence
  // (0.5.8 said "Greeter still needs 2 more people…" twice): said once, in the longer words, where the overview's row
  // stands under its tone. Only rows and sentences that are still to be said pair up, each sentence with one row, and
  // only with the same decision of the person's (a settled or reopened need never lends its words to an open one).
  const CHANGED = "A later check changed something";
  const inFull = new Map<Fact, Fact>();
  const placed = new Set([...fuller.values()].map(j => rendered[j]!.f));
  for (const r of once) {
    if (!fromOverview(r.f) || idsOf(r.f)) continue;
    const own = finding(r.f.row, NO_DAY, day, here(r.f));
    if (!own) continue;
    const mine = decided(r.f.row, day);
    const longer = once.find(o => o.f.tool !== "sunday.overview" && !placed.has(o.f) && (o.key === `${own}${mine}` || o.key.startsWith(`${own} `))
      && (mine ? o.key.includes(mine) : !o.key.includes(" You decided: ")) && o.key.includes(CHANGED) === mine.includes(CHANGED));
    if (longer) { inFull.set(r.f, longer.f); placed.add(longer.f); }
  }
  const paired = new Set(inFull.values());
  const kept = once.filter(r => !paired.has(r.f));
  // The overview's own sentence, as shown: the date it names isn't said again by a time on it after it.
  const leads = new Map(kept.filter(r => isLead(r.f)).map(r => [r.f.envelope, r.f.payload]));
  const from = kept.findIndex(r => isLead(r.f)), onDay = saidBy([...leads.values()], day);
  const said = (i: number) => from >= 0 && i > from ? onDay : NO_DAY;
  // The overview's rows stand together where its first one stands, grouped by tone (grouped).
  const entries: ({ text: string } | { block: number })[] = [];
  const blocks = new Map<number, { tone: string; text: string }[]>();
  kept.forEach((r, i) => {
    const other = wordsOfRow.get(r.f) ?? inFull.get(r.f);
    if (fromOverview(r.f)) {
      const longer = other;
      const text = longer ? sentenceFor(longer, day, said(i), system) : overviewRow(r.f.row, day, said(i), here(r.f));
      if (!text) return;
      if (!blocks.has(r.f.envelope)) { blocks.set(r.f.envelope, []); entries.push({ block: r.f.envelope }); }
      blocks.get(r.f.envelope)!.push({ tone: toneOfRow(r.f.row), text });
      return;
    }
    const text = sentenceFor(other ?? r.f, day, said(i), system, here(other ?? r.f));
    if (text) entries.push({ text });
  });
  const lines = entries.flatMap((e, i) => "text" in e ? [e.text] : grouped(blocks.get(e.block)!, leads.get(e.block) ?? null, i === entries.length - 1))
    .map(line => inSystem(line, system));
  const people = rendered.filter(r => r.f.list !== null && PERSON_LISTS.has(r.f.list));
  const after = [
    ...(rendered.some(r => r.f.tool === "sunday.who_could_help" && r.f.row["status"] === "no overlap found") ? [NOT_FREE] : []),
    ...(people.length > 1 ? [NOT_RANKED] : []),
  ];
  return { lines, after, fill: onMac.fill };
}

/**
 * Every fact named, as an answer choosing them all would say them, without an answer's limit on how many: for the copy
 * shared with other AI apps (core/mcp/render.ts), which says every fact a tool result holds in one piece, so the overview's
 * rows are grouped once under its sentence. Placeholder form, and only what the results hold: nothing this Mac alone knows.
 */
export function composeFacts(facts: readonly string[], evidence: readonly ToolEnvelope[], day: DayWords | null = null): string[] {
  const { lines, after } = composeLines(facts, evidence, day);
  return lines.length ? [...lines, ...after] : [];
}

/**
 * Every fact a task's lookups read, said as an answer choosing them all would say them, without an answer's limit on how
 * many: in Ozzie's order (`ordered`), each said once. The results are taken in the tools' fixed order
 * (NATIVE_TOOL_ALLOWLIST: the overview first, so its rows, and the fuller sentences said in their place, stand in the
 * Services page's own order), never the order the AI looked them up in. For a job's write-up Ozzie writes itself when the
 * AI's answer listed more facts than Ozzie checks in one answer (owner decision 2026-12-02, issue 75). Never the AI's ids,
 * and only what the results hold: background checks never reach a tool result. `facts`: every id said from, for where
 * they came from (chosenSources); `fill` as for an answer.
 */
export function composeRead(evidence: readonly ToolEnvelope[], day: DayWords | null = null, local: OnThisMac | null = null): { paragraphs: string[]; facts: string[]; fill: (shown: string) => string } {
  const facts = [...factsIn(evidence).keys()];
  const tools: readonly string[] = NATIVE_TOOL_ALLOWLIST;
  const { lines, after, fill } = composeLines(facts, evidence, day, local, f => tools.indexOf(f.tool));
  return { paragraphs: lines.length ? [...lines, ...after] : [], facts, fill };
}

/**
 * The paragraphs for a verified answer (verify.ts), in placeholder form. A fact without a sentence is left out rather
 * than guessed at; an answer left with nothing to say says what wasn't covered. `day`: the watched service's day words
 * (the brief's `day`), so the answer names its real day and page; without them it uses the plan's date and neutral words,
 * never a fixed Sunday (decision 18). `local`: on this Mac, what it may look up there (OnThisMac), put in by `fill`.
 */
export function composeAnswer(answer: string, evidence: readonly ToolEnvelope[], day: DayWords | null = null, local: OnThisMac | null = null): ComposedAnswer {
  const parsed = parseAnswer(answer);
  const as = (shown: string) => shown;
  if (!parsed) return { kind: "not-covered", paragraphs: [CANT_TELL], draft: null, fill: as };
  const { lines, after, fill } = composeLines(parsed.facts, evidence, day, local);
  let draft: string | null = null;
  if (parsed.draft) {
    const drafted = evidence.find(e => (e.payload as Row | null)?.["draft_id"] === parsed.draft);
    draft = str((drafted?.payload as Row | undefined)?.["draft"]);
  }
  switch (parsed.answer) {
    case "facts":
      return lines.length ? { kind: "facts", paragraphs: [...lines, ...after], draft: null, fill } : { kind: "not-covered", paragraphs: [CANT_TELL], draft: null, fill: as };
    case "not-covered":
      return { kind: "not-covered", paragraphs: [CANT_TELL, ...(lines.length ? [NOT_COVERED_MORE, ...lines, ...after] : [])], draft: null, fill };
    case "nothing-needs-a-decision": {
      // Every overview it read was for the services the question named: said for them, never for the whole check.
      const scopes = evidence.filter(e => e.tool === "sunday.overview").map(e => scopeOf(e.payload as Row));
      const where = scopes.length && scopes.every(x => x.length) ? list([...new Set(scopes.flat())]) : null;
      return { kind: "nothing-needs-a-decision", paragraphs: [where ? nothingToDecideAt(where) : NOTHING_TO_DECIDE, ...lines, ...after], draft: null, fill };
    }
    case "draft":
      return draft ? { kind: "draft", paragraphs: [DRAFT_INTRO, ...lines, ...after], draft, fill } : { kind: "not-covered", paragraphs: [CANT_TELL], draft: null, fill: as };
  }
}

/** The source each of the overview's room, follow-up and group-meeting rows comes from (tools.ts #operationsShown). */
const ROW_SOURCES: Readonly<Record<string, string>> = {
  [OVERVIEW_ROOM]: "Planning Center Calendar", [OVERVIEW_FOLLOW_UP]: "Planning Center People", [OVERVIEW_GROUP]: "Planning Center Groups",
};
/**
 * Where one of the overview's rows comes from beyond Planning Center Services: Calendar for a room, People for a
 * follow-up, Groups for a group meeting, and for the row about room or follow-up details that couldn't be confirmed, the
 * sources its open questions are about (`unconfirmed`). None for a Services row.
 */
export function overviewRowSources(row: Row, unconfirmed: readonly string[]): string[] {
  const kind = str(row["kind"]) ?? "";
  return kind === OVERVIEW_UNCONFIRMED ? [...unconfirmed] : ROW_SOURCES[kind] ? [ROW_SOURCES[kind]] : [];
}
/**
 * Where the overview's rooms, follow-ups and group meetings an answer chose come from (review item 5), at the operations
 * check's own read time and with each source's own completeness (`rows`, tools.ts rowSources; the overview's own when
 * unknown): the overview's source is Planning Center Services, so without these "Based on" wouldn't name the source of a
 * follow-up it says, and a Calendar read that didn't complete would go unsaid beside the room it left uncertain.
 * `answer`: the answer's text, or the ids Ozzie said itself (composeRead).
 */
export function chosenSources(answer: string | readonly string[], evidence: readonly ToolEnvelope[], rows: RowSources | null): Pick<ToolEnvelope, "source" | "check_time" | "completeness">[] {
  const all = factsIn(evidence), out: Pick<ToolEnvelope, "source" | "check_time" | "completeness">[] = [];
  const unconfirmed = rows?.unconfirmed ?? ["Planning Center Calendar", "Planning Center People"];
  for (const id of typeof answer === "string" ? parseAnswer(answer)?.facts ?? [] : answer) {
    const f = all.get(id);
    if (!f || f.tool !== "sunday.overview" || f.list !== "findings") continue;
    const envelope = evidence[f.envelope]!;
    for (const source of overviewRowSources(f.row, unconfirmed)) {
      if (!out.some(s => s.source === source)) out.push({ source, check_time: rows?.check_time ?? envelope.check_time, completeness: rows?.completeness[source] ?? envelope.completeness });
    }
  }
  return out;
}

// ---- Answers written on this Mac, without the AI -------------------------------------------------------------------

/** Said with each finding Ozzie keeps on this Mac (background checks, review M2/M3): shown here, never in any AI request. */
export const KEPT_HERE = "Kept on this Mac; never sent to an AI.";
export const NO_KIDS_TEAM = "No kids team is marked in your Church rules, so Ozzie doesn't count confirmed people or check background checks for one. You can mark one in Church rules, under Kids teams.";
export const BACKGROUND_OFF = "The background-check rule is off in your Church rules, so Ozzie didn't check background checks.";
export const BACKGROUND_UNCONFIRMED = "This check couldn't confirm background checks for everyone scheduled on your kids teams.";
/** Said only when the check supports it exactly (review Q H1): see kidsAnswer. */
export const BACKGROUND_ON_FILE = "This check found no one confirmed or pending on your kids teams without a current background check in Planning Center People.";
/** Nobody on a kids team, in the service's words: "this Wednesday", "this weekend", "for these services". */
export const nobodyScheduled = (d: DayWords) => `No one is confirmed or pending on your kids teams ${forService(d)}, so there were no background checks to look at.`;
export const NOBODY_SCHEDULED = nobodyScheduled(SUNDAY_WORDS);
export const MEMBERS_UNREAD = "Background checks weren't checked, because who is scheduled didn't fully load.";
export const KIDS_MEMBERS_UNREAD = "Who is scheduled on your kids teams didn't fully load, so this isn't a full picture.";
export const WHICH_TEAM = "Ozzie couldn't tell which kids team you mean. Ask about a team by its name.";
/** Before the open decisions a decision question's answer left out, naming the service's page by its real day. */
export const alsoOnPage = (d: DayWords) => `Also on ${dayPage(d)}, needing a decision:`;
/** Before the open decisions, when they are the whole answer (a decision question that also names background checks). */
export const onPage = (d: DayWords) => `On ${dayPage(d)}, needing a decision:`;
/** The fictional Sunday's words, kept for the app's fixed text that names this heading (harness-words.ts). */
export const ALSO_ON_SUNDAY = alsoOnPage(SUNDAY_WORDS);
export const ON_SUNDAY = onPage(SUNDAY_WORDS);
export const NOTHING_OPEN = "This check found nothing open that needs a decision.";
/** The same for the services a question named, by their labels (placeholder form; review B, F5). */
export const nothingOpenAt = (labels: readonly string[]) => `This check found nothing open at ${list(labels)} that needs a decision.`;
/** Findings set aside with "This isn't right" or "Stop flagging this", in the service page's words: counted, never dropped. */
export const setAside = (n: number, what = "finding", d: DayWords = SUNDAY_WORDS) => n === 1
  ? `One ${what} is set aside by your Church rules, so it isn't listed here; it's on ${dayPage(d)}.`
  : `${n} ${what}s are set aside by your Church rules, so they aren't listed here; they're on ${dayPage(d)}.`;

/** What an answer written here holds, and what it was written from. */
export interface LocalAnswer {
  /** Paragraphs in the order shown: shared labels in placeholder form (the app restores them), and kept names as KeptNames labels. */
  paragraphs: string[];
  /** Puts kept names in, after the app's restore: `fill(harness.restore(p))`. */
  fill: (shown: string) => string;
  /** The read-only tool results it was written from, run on this Mac (never sent anywhere). */
  evidence: ToolEnvelope[];
  /** Its other sources and their check times: background checks kept on this Mac, and the Church rules. */
  sources: { source: string; check_time: string }[];
  /** "Worth a look" lines: the kids lines of What I didn't check, and why a background check couldn't be confirmed. */
  gaps: string[];
  /** For decisions added on this Mac (decisionsLeftOut): what is set aside, the last of `paragraphs`, on its own. */
  aside?: string[];
  /** For decisions added on this Mac (decisionsLeftOut): something they rest on wasn't read whole. */
  unread?: boolean;
  /** And there are some: `paragraphs` can hold only the notice of what's set aside. */
  adds?: boolean;
}

/**
 * Names for findings kept on this Mac (review Q L2): a label family of their own ("[Kept person 1]"), which the shared
 * session never issues and the app's restore leaves alone, filled in from the check's own names afterwards. So composing a
 * background-check answer never adds or reorders labels shared with the AI or with the copy for other AI apps.
 */
class KeptNames {
  readonly #shown: string[] = [];
  #label(kind: string, shown: string) {
    let n = this.#shown.indexOf(shown);
    if (n < 0) { this.#shown.push(shown); n = this.#shown.length - 1; }
    return `[Kept ${kind} ${n + 1}]`;
  }
  person(data: HarnessData, id: string | undefined) { return this.#label("person", (id && data.capture?.names[id]?.trim()) || "a team member"); }
  role(name: string | undefined) { return this.#label("role", name?.trim() || "a kids team"); }
  /** Words only this Mac knows, said as they are: a part of the check's plain reasons, a service's name (OnThisMac). */
  part(text: string) { return this.#label("part", text); }
  readonly fill = (text: string) => text.replace(/\[Kept (?:person|role|part) ([1-9]\d{0,3})\]/gu, (whole, n: string) => this.#shown[+n - 1] ?? whole);
}

type Kind = Finding["kind"];
const NEED_KINDS: ReadonlySet<Kind> = new Set<Kind>(["needs-people", "lead-missing", "lead-unverified"]);
const RULES_SOURCE = "Church rules on this Mac";
const PEOPLE_SOURCE = "Planning Center People";
const toneOf = (f: Finding) => f.tone === "decision" ? "Needs a decision" : "Worth a look";
/** The Sunday page's tone, with a leader's decision: "Resolved by you" until a later check reopens it (review Q L1). */
const toneWith = (f: Finding, decided: ReadonlyMap<string, DecidedItem>) => {
  const d = decided.get(f.id);
  return d?.decision && d.state !== "reopened" ? RESOLVED : toneOf(f);
};
const rowsOf = (e: ToolEnvelope | null, key: string): Row[] => { const v = (e?.payload as Row | undefined)?.[key]; return Array.isArray(v) ? v as Row[] : []; };
const factOf = (e: ToolEnvelope, list: string | null, row: Row): Fact => ({ id: idNumber(row["fact"]), tool: e.tool, list, row, payload: e.payload as Row, envelope: 0 });
let localRuns = 0;
/** Each answer written here numbers its facts afresh, as a task does, so ids never run past the grammar's four digits. */
const localTask = () => `local-${++localRuns}`;
/** The read-only tools on this Mac, every row of each; a tool that can't read gives nothing, as it would give the AI nothing. */
function reader(tools: HarnessTools, signal: AbortSignal, scope: Scope = []) {
  const task = localTask();
  return async (name: string, args: Record<string, unknown> = {}): Promise<ToolEnvelope | null> => {
    try { return await tools.run(name, args, signal, task, scope, true); } catch { return null; }
  };
}
/** The watched service's day words; a brief built by hand (a test) has none, and gets the Sunday words (sunday-brief.ts). */
const serviceDay = (data: HarnessData): DayWords => data.brief?.day ?? SUNDAY_WORDS;
/** Sources once each, in the order first given. */
const once = (list: { source: string; check_time: string }[]) => list.filter((s, i) => list.findIndex(o => o.source === s.source && o.check_time === s.check_time) === i);

/**
 * A background-check finding in the Sunday page's words, in placeholder form, with its source and check time and that
 * it stays on this Mac. Never part of any tool result or request (forModels); the app restores it here.
 */
export function backgroundSentence(f: Finding & { starts?: readonly string[] }, person: string, role: string, zone: string | null, tone: string | null = toneOf(f), day: DayWords = SUNDAY_WORDS,
  said: SaidDay = NO_DAY): string {
  const what = f.check === "expires-before-sunday" ? `${person}'s background check on file expires before ${dayName(day)}.`
    : f.check === "expires-on-sunday" ? `${person}'s background check on file expires on ${dayName(day)}.` : `${person} has no current background check on file.`;
  // (`starts`: every service time of theirs on the team said, where that isn't the finding's own: kidsAnswer `here`.)
  const starts = (f.starts ?? [f.position?.interval?.starts_at]).flatMap(t => localIso(t, zone) ?? []), checked = localIso(f.checked_at, zone);
  // ("For anyone" only as the finding's own why says it, which several services' checks may take away: kids-rules.ts anyoneAcross.)
  const look = f.check === "none-current" && f.why.includes(NONE_FOR_ANYONE)
    ? " Planning Center showed no current background checks for anyone on your kids teams; your Planning Center login may not be able to see them." : "";
  const where = `${role}${starts.length ? ` at ${list(starts.map((t, i) => timeOf(t, d => said(d) || starts.slice(0, i).some(x => dayClock(x)?.day === d))))}` : ` ${atService(day)}`}`;
  // Someone included only because their answer couldn't be read is never called scheduled, as on the card (issue 59).
  const why = mayBeServing(f) ? `Planning Center gave an answer Ozzie couldn't read for this person on ${where}, so they may be serving.` : `Scheduled for ${where}.`;
  // `tone` null: under a heading that already says it ("On the Sunday page, needing a decision:").
  return `${tone ? `${tone}: ` : ""}${what} ${why} Your Church rules ask for a current background check before serving with kids.${look}` +
    ` From ${f.source ?? PEOPLE_SOURCE}${checked ? `, checked ${checkedAt(checked)}` : ""}. ${KEPT_HERE}`;
}
/**
 * A kids row as said on this Mac: where someone's answer couldn't be read, or someone pending here is said only as
 * confirmed at no service time, the row a model reads gives asked and not sent as not known (tools.ts), but this finding
 * holds them, so they are said as before. Never where the system doesn't say whether a request was sent (Breeze's
 * `waiting`): those stay not known. How many answers couldn't be read is the row's own count (`answer_unreadable`, issue
 * 61), said by its sentence (`finding`) on this Mac and from a model's choice alike, never a name.
 */
const keptCounts = (row: Row, f: Finding): Row => (f.unreadable?.length || f.pending_unplaced?.length) && !f.waiting?.length
  ? { ...row, asked_no_answer: f.asked?.length ?? 0, request_not_sent: f.not_sent?.length ?? 0 } : row;
/** A background-check finding's sentence with kept names, and its source. */
function kept(data: HarnessData, names: KeptNames, f: Finding & { starts?: readonly string[] }, tone: string | null, said: SaidDay = NO_DAY): { text: string; source: { source: string; check_time: string } } {
  return {
    text: backgroundSentence(f, names.person(data, f.person_id), names.role(f.position?.name), data.brief?.time_zone ?? null, tone, serviceDay(data), said),
    source: { source: f.source ?? PEOPLE_SOURCE, check_time: f.checked_at ?? data.brief?.checked_at ?? "" },
  };
}

// Kids questions are read on folded text: case, accents and apostrophes don't matter.
const KIDS_WORDS = /(?<![\p{L}\p{N}])(?:nurser(?:y|ies)|kids?|children|childrens|child|childcare|toddlers?|preschool(?:ers)?|infants?|babies)(?![\p{L}\p{N}])/u;
const WHO_WORDS = /(?<![\p{L}\p{N}])(?:who|cover|covering|fill|substitute|sub|available)(?![\p{L}\p{N}])/u;
/** About the whole Sunday, whatever team it also names ("Is everything ready …, including the kids?"): never kids-only (review Q M2). */
const WHOLE_SUNDAY = /(?<![\p{L}\p{N}])(?:everything|anything|everyone|everybody|whole|overall|including|as\s+well|all\s+(?:the\s+)?(?:roles|teams|positions|set|good|ready|covered)|are\s+we|is\s+sunday)(?![\p{L}\p{N}])/u;
/** A decision question; about the whole Sunday unless it names a kids team. */
const DECISION_WORDS = /(?<![\p{L}\p{N}])(?:decisions?|decide|attention|outstanding|open\s+items?|to-?dos?|left\s+to\s+(?:do|decide)|what(?:'s|\s+is)\s+(?:left|open))(?![\p{L}\p{N}])/u;
/** Words in a team name that don't say which team it is (review Q M2: "Next Gen", "First Steps", "Small group teacher"). */
const GENERIC_WORDS: ReadonlySet<string> = new Set(["volunteer", "volunteers", "team", "teams", "lead", "leader", "leaders", "helper", "helpers", "worker", "workers",
  "crew", "staff", "ministry", "room", "rooms", "the", "and", "for", "with", "sunday", "service", "kids", "kid", "children", "childrens", "child", "position", "role",
  "host", "hosts", "check", "checks", "all", "our", "who", "any", "first", "next", "main", "early", "late", "little", "big", "new", "ready", "morning", "evening",
  "group", "groups", "small", "large", "class", "classes", "time", "church", "care"]);
const stem = (w: string) => w.replace(/ies$/u, "y").replace(/s$/u, "");
const teamWords = (text: string) => [...new Set(fold(text).split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3 && !GENERIC_WORDS.has(w)).map(stem))];
/** Whether a question's own words are about kids or background checks (and not a request for a note): those are answered
 *  on this Mac, so they need no AI model. kidsQuestion then decides which teams, from what the check read. */
export const kidsWording = (typed: string) => { const text = fold(typed); return !DRAFT_ASK.test(text) && (KIDS_WORDS.test(text) || mentionsBackgroundCheck(typed)); };
/**
 * For text the background-check list stopped: whether it names a check (namesACheck) or kids, so the Sunday page's
 * background checks, or that no kids team is marked, answer it (review B3 L-2). Otherwise it holds only wording that
 * also names other things ("the Safe Sanctuaries team", "a sex offender policy") and gets the plain refusal, with
 * nothing beside it that could read as an answer (reviews B2 L-3, B3 N-2). Never decides what is sent.
 */
export const asksAboutChecksOrKids = (typed: string) => namesACheck(typed) || KIDS_WORDS.test(fold(typed));

/** A church on B1 Church or Breeze (HarnessData `source`): what its Church rules mark as serving with kids, a team or a role. */
const kidsUnitOf = (data: HarnessData): KidsUnit | null => {
  if (data.source === undefined) return null;
  const id = (Object.keys(SYSTEMS) as SystemId[]).find(s => SYSTEMS[s].name === data.source);
  return (id && KIDS_UNIT[id]) ?? null;
};
/**
 * The kids teams the Church rules mark, by the team id their findings carry: a church system's own (HarnessData `kids`,
 * B1 Church's teams or Breeze's roles), else Planning Center's, exactly as before.
 */
const markedKids = (data: HarnessData): readonly { team_id: string; name?: string; role?: string }[] =>
  data.source !== undefined ? data.kids ?? [] : kidsTeams(data.rules);
/**
 * The team a role is on as the kids rules see it: a Breeze role marked by its name is that mark's, whatever team its own
 * findings carry (none); everything else its own team. Planning Center marks no role, so its teams are as they are.
 */
const kidsTeamOf = (data: HarnessData) => {
  const roles = new Map(markedKids(data).flatMap(t => t.role ? [[t.role, t.team_id] as const] : []));
  return (team: string, name: string | undefined) => roles.size && name !== undefined ? roles.get(roleKey(name)) ?? team : team;
};
/** A church system's own words where Planning Center's mention background checks it can't read (kidsAnswer). */
export const noKidsMarked = (unit: KidsUnit) =>
  `No kids ${unit} is marked in your Church rules, so Ozzie doesn't count confirmed people for one. You can mark one in Church rules, under Kids ${unit}s.`;
export const noChecksFrom = (system: string, unit: KidsUnit) =>
  `Ozzie can't read background checks from ${system}, so it doesn't check them for your kids ${unit}s.`;
const whichKids = (unit: KidsUnit) => `Ozzie couldn't tell which kids ${unit} you mean. Ask about a ${unit} by its name.`;

export interface KidsQuestion {
  /** The teams asked about: kids teams in the order the Church rules mark them, or, with none marked, the teams named. */
  teams: string[];
  /** Whether the Church rules mark any kids team. */
  marked: boolean;
  /** A kids team was named, by its name ("the nursery" for "Nursery volunteer"). */
  named: boolean;
  /** Asked about background checks: only those are answered. */
  background: boolean;
  /** Asked who could help: the people on each open role's team are listed too. */
  who: boolean;
  /** About the whole Sunday; only ever returned with background checks, which then get the Sunday page's open decisions. */
  whole: boolean;
}
/**
 * What kidsQuestion and rosterQuestion choose from: the roles version 0.18.1 had, so none that is on the plan only for its
 * team's lead, nor what its cards call it (Codex review 23, #4). Only for choosing: what is said of a team chosen reads it all.
 */
export function chosenFrom(data: HarnessData): HarnessData {
  const brief = data.brief, alone = brief?.positions.filter(p => p.lead_only) ?? [];
  if (!brief) return data;
  // (A lead's card may be named for the lead's own role now, and was for one of the team's others; a kids team with only its lead had no name.)
  const findings = brief.findings.flatMap((f): Finding[] => {
    const p = f.position, own = p && alone.filter(a => a.team_id === p.team_id && a.name === p.name);
    return f.kind === "lead-missing" || f.kind === "lead-unverified" || own?.some(a => a.lead_only!.includes(f.id)) ? [] : own?.length && p!.id.startsWith("kids:") ? [{ ...f, position: { ...p!, name: "A kids team" } }] : [f];
  });
  return { ...data, brief: { ...brief, positions: brief.positions.filter(p => !p.lead_only), findings } };
}
/**
 * Whether a question is about kids teams or background checks, answered here (kidsAnswer), and which teams: a kids team
 * named by its name (every distinctive word of it, or two of them; the Church rules' own name for the team when kept), or
 * every kids team for "kids", "children" or background-check wording. Left to Ask: a request for a note, a question that
 * also names another team, and a whole-Sunday question (review Q M2), unless it names background checks. `service`: it names a
 * watched service, whose words may be a team's too, so no team alone is asked about (Codex review 32, #1).
 */
export function kidsQuestion(typed: string, data: HarnessData, service = false): KidsQuestion | null {
  const brief = data.brief;
  if (!brief) return null;
  const text = fold(typed);
  if (DRAFT_ASK.test(text)) return null;
  const kids = KIDS_WORDS.test(text), background = mentionsBackgroundCheck(typed), who = WHO_WORDS.test(text);
  const marked = markedKids(data), kidsIds = marked.map(t => t.team_id);
  const teamOf = kidsTeamOf(data);
  const asked = new Set(teamWords(typed));
  const names = new Map<string, string[][]>();
  const add = (team: string | undefined, name: string | undefined) => {
    if (!team || !name) return;
    const list = names.get(team) ?? [];
    for (const one of name.split(/,\s+/u)) { const w = teamWords(one); if (w.length) list.push(w); }
    names.set(team, list);
  };
  for (const t of marked) if (t.name) add(t.team_id, t.name);
  const ruled = new Set(marked.filter(t => t.name).map(t => t.team_id));
  for (const p of brief.positions) if (!ruled.has(teamOf(p.team_id, p.name))) add(teamOf(p.team_id, p.name), p.name);
  for (const f of brief.findings) if (f.position && !ruled.has(teamOf(f.position.team_id, f.position.name))) add(teamOf(f.position.team_id, f.position.name), f.position.name);
  const matches = (words: string[]) => words.every(w => asked.has(w)) || words.filter(w => asked.has(w)).length >= 2;
  const named = service ? [] : [...names].filter(([, list]) => list.some(matches)).map(([team]) => team);
  const namedKids = kidsIds.filter(t => named.includes(t));
  const whole = WHOLE_SUNDAY.test(text) || (!namedKids.length && DECISION_WORDS.test(text));
  if (!marked.length) {
    // No kids team marked: only teams whose own names are kids words ("Nursery volunteer"), and never a mixed question.
    if (!kids && !background) return null;
    const kidsLike = named.filter(t => (names.get(t) ?? []).some(words => words.some(w => KIDS_WORDS.test(w))));
    if (!background && (whole || named.some(t => !kidsLike.includes(t)))) return null;
    return { teams: kidsLike, marked: false, named: kidsLike.length > 0, background, who, whole };
  }
  if (!background && (whole || named.some(t => !kidsIds.includes(t)))) return null;
  const teams = namedKids.length ? namedKids : kids || background ? kidsIds : [];
  return teams.length ? { teams, marked: true, named: namedKids.length > 0, background, who, whole } : null;
}

/** Of the services a question named alone (`scope`), the checks held of each service. */
const named = (data: HarnessData, scope: Scope) => {
  const keys = new Set(scope.map(serviceKey));
  return (data.captures ?? []).filter(c => c.service && keys.has(serviceKey(c.service)));
};
/** The checks a question reads who is scheduled from: the services it named, else every one counted. */
function checksRead(data: HarnessData, scope: Scope): readonly SundayCapture[] {
  const of = named(data, scope);
  // One named that isn't among them was never read, or no longer counts: none of it is known (Codex review 6, M1 and H4).
  if (data.captures !== undefined && scope.map(serviceKey).some(k => !of.some(c => serviceKey(c.service!) === k))) return [];
  return of.length ? of.map(c => c.capture) : data.captures?.map(c => c.capture) ?? (data.capture ? [data.capture] : []);
}
const rowsIn = (reads: SundayCapture["reads"], collection: string): Row[] => reads.flatMap(r => r.collection !== collection || !r.body ? []
  : (Array.isArray(r.body.data) ? r.body.data : [r.body.data]) as Row[]);
/** One scheduled row on a team; `service`: a service's time, by the types the kids rules count (kids-rules.ts); `unsure`: the answer or serving time couldn't be read. */
interface Assigned { person: string; team: string; role: string; times: { starts_at: string; ends_at: string; service: boolean }[]; unsure: boolean }
/**
 * Everyone scheduled on these teams in one check, whatever their answer but a "no", by their own rows: the one source of
 * who is on a kids team (Codex review 9, H3, H4, M3), so a scheduled lead or someone on a second team is on it, whatever
 * role the check attached them to, and no role's name puts anyone there.
 */
function assignedIn(reads: SundayCapture["reads"], teams: ReadonlySet<string>): Assigned[] {
  const at = new Map(rowsIn(reads, "plan_times").flatMap(row => {
    const { starts_at, ends_at, time_type } = (row["attributes"] ?? {}) as Row;
    return typeof row["id"] === "string" && typeof starts_at === "string" && typeof ends_at === "string" ? [[row["id"], { starts_at, ends_at, service: time_type === undefined || time_type === "service" }] as const] : [];
  }));
  return rowsIn(reads, "team_members").flatMap(row => {
    const rel = row?.["relationships"] as Record<string, { data?: unknown } | undefined> | undefined;
    const { status, team_position_name: role } = (row?.["attributes"] ?? {}) as Row;
    const idOf = (key: string) => (rel?.[key]?.data as { id?: unknown } | null | undefined)?.id;
    const team = idOf("team"), person = idOf("person");
    // Anyone whose answer couldn't be read is scheduled here too, as kids-rules.ts rule 2 counts them (issue 59).
    if (row?.["type"] !== "PlanPerson" || typeof team !== "string" || !teams.has(team) || typeof person !== "string" || status === "D" || status === "Declined") return [];
    const data = rel?.["times"]?.data, ids = Array.isArray(data) ? data.map(t => String((t as { id?: unknown }).id)) : [];
    const times = ids.flatMap(id => at.get(id) ?? []);
    return [{ person, team, role: typeof role === "string" ? role : "", times,
      unsure: !["C", "Confirmed", "U", "Unconfirmed"].includes(String(status)) || !ids.length || times.length < ids.length }];
  });
}
const overlap = (a: { starts_at: string; ends_at: string }, b: { starts_at: string; ends_at: string }) =>
  Date.parse(a.starts_at) < Date.parse(b.ends_at) && Date.parse(b.starts_at) < Date.parse(a.ends_at);
/** Findings about a person's serving as a whole, whatever team they name, or none: theirs who is on that team. */
const OF_A_PERSON: ReadonlySet<Finding["kind"]> = new Set<Finding["kind"]>(["background-check", "streak"]);

/** What the check read about who is scheduled on these teams, for what it may say about background checks (review Q H1). */
function scheduledOn(data: HarnessData, teams: ReadonlySet<string>, scope: Scope = []) {
  // Of every service counted, each by its own check: read only when each was, and checked wherever someone is scheduled
  // (Codex review 4, M6). A service watched that isn't read yet leaves both unknown.
  // `scope`: of the services a question named alone, whatever another's check read (Codex review 5, M4).
  // One named that isn't among them was never read, or no longer counts: none of it is known (Codex review 6, M1 and H4).
  const each = checksRead(data, scope).map(c => scheduledIn(c.reads, teams));
  const staffed = each.filter(e => e.people.size);
  return {
    // (Of two services of one name, one not read leaves it unknown, whatever the other's check read: #H5. One waiting for
    // a next plan has nothing to read: Codex review 11, #M3.)
    read: each.length > 0 && !coveredBy(data, scope).unread && each.every(e => e.read), scheduled: new Set(each.flatMap(e => [...e.people])).size,
    checked: staffed.length > 0 && staffed.every(e => e.checked), whole: staffed.every(e => e.whole),
    checkedAt: each.flatMap(e => e.checkedAt ?? []).sort()[0] ?? null,
  };
}
/**
 * Lines of what wasn't checked of these teams, as said of several services: none says background checks weren't made, or kids teams counted, at all
 * where one service's were, but that it isn't everyone, in words that are true of either (Codex review 32, #2).
 */
function ofSome(data: HarnessData, scope: Scope, lines: readonly string[]): string[] {
  const teams = new Set(markedKids(data).map(t => t.team_id)), each = checksRead(data, scope).map(c => scheduledIn(c.reads, teams));
  const made = each.some(e => e.checked && e.people.size), read = each.some(e => e.read);
  return [...new Set(lines.map(l => l === MEMBERS_UNREAD || l === KIDS_UNCOUNTED ? made || read ? KIDS_MEMBERS_UNREAD : l : made && l.startsWith(`${BACKGROUND_LINE} weren't`) ? BACKGROUND_UNCONFIRMED : l))];
}
/** Whether each of these was read whole. */
const full = (reads: SundayCapture["reads"], ...collections: string[]) => collections.every(n => { const r = reads.filter(x => x.collection === n); return r.length > 0 && r.every(x => x.outcome === "ok" && x.body); });
function scheduledIn(reads: SundayCapture["reads"], teams: ReadonlySet<string>) {
  const people = new Set(assignedIn(reads, teams).map(a => a.person));
  const checks = reads.filter(x => x.collection === BACKGROUND_CHECKS);
  return {
    read: full(reads, "team_members", "plan_times"), people,
    checked: checks.length > 0 && checks.every(x => x.outcome !== "not-requested"),
    // Each of them has theirs, read whole: what a background answer rests on, whatever else of the check wasn't read (Codex review 34, #2).
    whole: [...people].every(id => { const own = checks.filter(x => x.people_person_id === id); return own.length > 0 && own.every(x => x.outcome === "ok" && x.body); }),
    checkedAt: checks.filter(x => x.outcome !== "not-requested").map(x => x.checked_at).sort()[0] ?? null,
  };
}

/** Whether a team is on a check's plan: with someone scheduled on it, or a need (a church system's: with a role). */
const onPlan = (data: HarnessData, team: string) => kidsUnitOf(data) ? (data.brief?.positions ?? []).some(p => kidsTeamOf(data)(p.team_id, p.name) === team)
  : ["team_members", "needed_positions"].some(n => rowsIn(data.capture?.reads ?? [], n).some(row =>
    ((row["relationships"] as Record<string, { data?: { id?: unknown } | null } | undefined> | undefined)?.["team"]?.data?.id) === team));
/** The people on these teams, as one service's check has them. */
const peopleOn = (data: HarnessData, teams: ReadonlySet<string>) => new Set(kidsUnitOf(data)
  ? (data.brief?.roster?.roles ?? []).flatMap(r => teams.has(kidsTeamOf(data)(r.team_id ?? "", r.name)) ? [...r.yes, ...r.waiting] : []) : assignedIn(data.capture?.reads ?? [], teams).map(a => a.person));
/** Whether who is scheduled, and when, was read of one service's check. */
const scheduleRead = (data: HarnessData) => kidsUnitOf(data) ? !data.brief!.not_checked.some(l => /^Kids (?:team|role) counts weren't checked/u.test(l)) : full(data.capture?.reads ?? [], "team_members", "plan_times");
/** What one service's check couldn't count of these teams, as the Sunday page says it; `whole`: nothing, nor anything it couldn't place on a team. */
function uncountedOf(tools: HarnessTools, teams: ReadonlySet<string>): { lines: string[]; whole: boolean } {
  const data = tools.data, brief = data.brief!, onRole = (p: { team_id: string; name: string }) => teams.has(kidsTeamOf(data)(p.team_id, p.name));
  // A role on these teams whose need the check couldn't tell has no finding of its own (Codex review 7, #9).
  const roles = [...new Set(tools.needsUnknown([]).filter(onRole).map(p => p.name))];
  // And whatever else the check says it couldn't count, a role with no one serving time among it: on these teams, or not
  // placed on any, so never "found nothing" (Codex review 10, #H6). (One of the check as a whole that its unread parts
  // leave is judged by which they are, never here: Codex review 24, #6.)
  const gaps = [...brief.findings, ...(brief.hidden ?? []).map(h => h.finding)].filter(f => f.kind === "worth-a-look")
    .flatMap(f => (f.role_gaps ?? []).filter(g => g.team_id === undefined ? !f.unread?.length || brief.held : onRole({ team_id: g.team_id, name: g.name ?? "" })));
  return { lines: [...roles.map(name => plainIssue({ code: "need-unverified", message: "", position_id: null }, name, data.source ?? "Planning Center")), ...gaps.flatMap(g => g.team_id === undefined ? [] : [g.line])],
    whole: !roles.length && !gaps.length };
}
/**
 * Whether one service's check read these teams whole, so finding nothing is nothing there: every role of theirs counted,
 * every read it rests on complete and current, their blockouts and group meetings among them, and the background checks the
 * Church rules ask for read (Codex review 7, #9). And every answer and serving time on them understood (#H5). What wasn't
 * read of anyone else, or another team's list, takes nothing from it, as in 0.18.1 (Codex review 24, #6): a line that counts
 * people, by whom it counts. Nor a background check no read was made of, for a team marked since (Codex review 25, #3).
 */
function readWhole(tools: HarnessTools, teams: ReadonlySet<string>): boolean {
  const { data } = tools, covered = coveredBy(data, []), people = peopleOn(data, teams), reads = data.capture?.reads ?? [];
  const repeats = new Set(reads.filter(r => r.collection === "person_blockouts" && rowsIn([r], r.collection)
    .some(b => ((b["attributes"] as Row | undefined)?.["repeat_frequency"] ?? "no_repeat") !== "no_repeat")).map(r => r.person_id));
  const sure = new Set(rowsIn(reads, "team_members").filter(m => /^C(?:onfirmed)?$/u.test(String((m["attributes"] as Row | undefined)?.["status"])))
    .map(m => (m["relationships"] as Record<string, { data?: { id?: string } } | undefined> | undefined)?.["person"]?.data?.id));
  const theirs = (line: string, but: (person: string) => boolean = () => false) => { const ids = covered.counted.find(c => c.line === line)?.ids; return !ids || ids.some(id => people.has(id) && !but(id)); };
  return scheduleRead(data) && uncountedOf(tools, teams).whole && !assignedIn(reads, teams).some(a => a.unsure) && !covered.stale && !covered.unread && !notRead(covered, RESTS_ON.needs)
    && !covered.not_checked.some(l => l.startsWith("Blockouts") ? theirs(l, id => / couldn't be checked for /u.test(l) && repeats.has(id))
      : l.startsWith("Other schedules for ") ? data.rules.checkInAfterSundaysInARow > 0 && theirs(l, id => !sure.has(id)) : l.startsWith(BACKGROUND_LINE) && !/ weren't part of this check\./u.test(l) && theirs(l))
    // (Group meetings it set out to read, with nothing held of them, were not read; Codex review 26, #2.)
    && !(data.capture && !data.operations && groupsTried(data.capture)) && !tools.unreadSources([], teams).some(u => u.source === "Planning Center Groups");
}

/**
 * A kids question, answered on this Mac without the AI: every finding on the teams asked about, in the brief's order and
 * the Sunday page's tone ("Resolved by you" after a leader's decision), from the same read-only tools the AI reads (open
 * roles with who is confirmed, the team and its leaders; kids counts), and each background check from the brief itself,
 * with its source, check time and that it stays on this Mac. Asked who could help, each open role's team follows its
 * role, in label order. Asked about background checks, only those. What was set aside in Church rules is counted, what
 * wasn't checked is Worth a look, and "no one … without a current background check" is said only when the check
 * supports it exactly (review Q H1). Never blank (review Q M3). `scope`: some services alone (tools.ts), which Ask no longer passes (Codex review 31):
 * only their findings and what wasn't checked of them; "no one …" is still said only when it is so of every service, since
 * its sentence names none.
 */
export async function kidsAnswer(tools: HarnessTools, q: KidsQuestion, signal: AbortSignal, scope: Scope = [], names = new KeptNames()): Promise<LocalAnswer> {
  const out: LocalAnswer = { paragraphs: [], fill: names.fill, evidence: [], sources: [], gaps: [] };
  const data = tools.data, { brief, rules, decisions } = data;
  if (!brief) return out;
  const day = serviceDay(data);
  const read = reader(tools, signal);
  const run = async (name: string, args: Record<string, unknown> = {}) => { const e = await read(name, args); if (e) out.evidence.push(e); return e; };
  const background = q.background, teams = new Set(q.teams);
  const sources: { source: string; check_time: string }[] = [];
  const rulesSource = { source: RULES_SOURCE, check_time: brief.checked_at ?? brief.completed_at };
  // A church on B1 Church or Breeze: its own marks (a team or a role), and no background checks to read.
  const unit = kidsUnitOf(data);
  const finish = () => {
    if (!out.paragraphs.length) out.paragraphs.push(unit ? q.marked ? whichKids(unit) : noKidsMarked(unit) : q.marked ? WHICH_TEAM : NO_KIDS_TEAM);
    out.sources = once([...sources, rulesSource]);
    out.gaps = out.gaps.filter(l => !out.paragraphs.includes(l));
    return out;
  };
  if (unit && background) { out.paragraphs.push(noChecksFrom(data.source!, unit)); return finish(); }
  // What was read of the services asked about, from their own checks (tools.ts coveredBy).
  const covered = coveredBy(data, scope);
  // And the check of each service one of these teams is at, as if only that one were watched: what wasn't read of another,
  // or is on its plan, says nothing of them (Codex review 25, #2, #3). A team on no plan may be at one whose list wasn't
  // read: one asked about, or one marked with no name kept, which may be another of that name.
  const each = tools.alone(scope), nowhere = [...q.teams, ...markedKids(data).flatMap(t => t.name ? [] : [t.team_id])].some(t => !each.some(p => onPlan(p.data, t)));
  const own = each.length < 2 ? each : each.filter(p => q.teams.some(t => onPlan(p.data, t)) || (nowhere && !full(p.data.capture?.reads ?? [], "team_members", "needed_positions")));
  const lost = nowhere && covered.unread;
  const coverage = unit || !background ? { read: !lost && own.every(p => scheduleRead(p.data)), scheduled: 0, checked: false, checkedAt: null } : scheduledOn(data, teams, scope);
  const gapsIn = (lines: readonly string[]) => lines.filter(l => l.startsWith(BACKGROUND_LINE) || (!background && /kids (?:team|role)/iu.test(l)));
  const gaps = gapsIn(brief.not_checked);
  out.gaps = ofSome(data, scope, gapsIn(covered.not_checked));
  if (!coverage.read && q.marked && !out.gaps.some(l => /didn't fully load/u.test(l))) out.gaps.push(...ofSome(data, scope, [background ? MEMBERS_UNREAD : KIDS_MEMBERS_UNREAD]));
  out.gaps.push(...new Set(background ? [] : each.flatMap(p => uncountedOf(p, teams).lines)));
  // With no kids team marked, a status or background question says so; who could cover a named role doesn't need it.
  if (!q.marked) { if (background || !q.who || !q.teams.length) out.paragraphs.push(unit ? noKidsMarked(unit) : NO_KIDS_TEAM); if (background) return finish(); }
  else if (background && !backgroundChecksOn(rules)) { out.paragraphs.push(BACKGROUND_OFF); return finish(); }
  const decisionsBy = new Map(applyDecisions(brief, decisions).items.map(i => [i.finding.id, i]));
  const teamOf = kidsTeamOf(data);
  // Who is on these teams, from the checks' own rows (Codex review 9): what is about one of them is these teams'. One
  // service's check at a time: a finding or group meeting of one never meets an assignment of another (Codex review 10, #M1).
  const checks = checksRead(data, scope).map(c => ({ plan: c.plan_id, assigned: assignedIn(c.reads, teams) }));
  const firstPlan = firstPlanOf(data);
  const rowsAt = (plan: string | undefined, person: string | undefined) => checks.find(c => c.plan === plan)?.assigned.filter(a => a.person === person) ?? [];
  // (Another service's finding carries its plan in its id, services-merge.ts mergeParts.)
  const on = (f: Finding) => rowsAt(checks.find(c => f.id.startsWith(`${c.plan}:`))?.plan ?? firstPlan, f.person_id);
  const onRole = (p: { team_id: string; name: string }) => teams.has(teamOf(p.team_id, p.name));
  // A finding is theirs by its team and role (a blockout's `serving`, each one: Codex review 8, #7). A background check or
  // a run of weeks is about the person, so theirs when they are on one of these teams at all (Codex review 9, #H3).
  const onTeams = (f: Finding) => ((f.position !== undefined && [f.position, ...f.serving ?? []].some(onRole)) || (OF_A_PERSON.has(f.kind) && on(f).length > 0))
    && (!background || f.kind === "background-check") && tools.inScope(f, scope);
  const mine = brief.findings.filter(onTeams);
  const hidden = (brief.hidden ?? []).map(h => h.finding).filter(onTeams);
  // A background check that names their other team is said with their role and time on this one.
  const here = (f: Finding): Finding & { starts?: readonly string[] } => {
    const all = f.kind === "background-check" && f.position && !onRole(f.position) ? on(f) : [], first = all[0];
    if (!first) return f;
    // Of several roles, a time is said only when each of them is then (Codex review 18, #6): every service of that team's they serve, never a setup or rehearsal (Codex review 28, #2).
    const own = all.filter(a => a.team === first.team), roles = [...new Set(own.map(a => a.role))];
    const at = (role: string) => own.filter(a => a.role === role).flatMap(a => a.times.filter(t => t.service).map(t => t.starts_at));
    return { ...f, position: { ...f.position!, team_id: first.team, name: roles.join(", "), interval: null }, starts: sortedTimes(at(first.role)).filter(t => roles.every(r => at(r).some(o => Date.parse(o) === Date.parse(t)))) };
  };
  // A group meeting while someone serves on these teams is Worth a look of theirs, held by the group meetings' own check,
  // not the brief: said here, and never "found nothing" above one, or where the group meetings weren't read. Theirs when the
  // person is on one of these teams while it meets (a time that couldn't be read counts), never by a role's name (#H4, #M3).
  const meets = (m: SundayOperations["group_meetings"][number], part: { first: boolean; plan_id?: string }) =>
    (part.first || part.plan_id ? rowsAt(part.first ? firstPlan : part.plan_id, m.person_id) : checks.flatMap(c => c.assigned).filter(a => a.person === m.person_id))
      .some(a => !a.times.length || a.times.some(t => m.meetings.some(x => overlap(t, x))));
  const clashing = background ? [] : tools.groupMeetings(scope, meets);
  const groupsGone = !background && tools.unreadSources(scope).some(u => u.source === "Planning Center Groups");
  // Services findings, as the tools describe them: rows follow the brief as models see it (forModels), in its order.
  // A background question reads what wasn't checked, so how complete and current the check is reaches the answer.
  const shared = forModels(brief).findings, needs = shared.filter(f => NEED_KINDS.has(f.kind));
  const overview = background ? await run("sunday.not_checked") : await run("sunday.overview");
  const openNeeds = mine.some(f => NEED_KINDS.has(f.kind)) ? await run("sunday.open_needs") : null;
  // Each finding's own row, by its place in the tool's list even when rows were left out for length (tools.ts rowAt).
  const overviewRow = (i: number) => background ? undefined : rowAt(overview, "findings", i), needRow = (i: number) => rowAt(openNeeds, "needs", i);
  for (const f of mine) {
    const tone = toneWith(f, decisionsBy);
    if (f.kind === "background-check") {
      const k = kept(data, names, here(f), tone);
      out.paragraphs.push(k.text);
      sources.push(k.source);
      continue;
    }
    if (NEED_KINDS.has(f.kind)) {
      const row = needRow(needs.findIndex(x => x.id === f.id));
      // A church on another system: its own name where the sentence says where the facts are (inSystem); Planning Center's as before.
      // Said in the church system's own name: "by Breeze's count", never Planning Center's (review M-A).
      const said = row && openNeeds ? sentenceFor(factOf(openNeeds, "needs", row), day, NO_DAY, data.source ?? null) : null;
      const text = said ? inSystem(said, data.source ?? null) : null;
      if (text) out.paragraphs.push(`${tone}: ${text}`);
      const role = row ? str(row["role"]) : null;
      if (q.who && f.kind === "needs-people" && role) {
        const help = await run("sunday.who_could_help", { role });
        const people = rowsOf(help, "people");
        // No one listed: "no one else on the team" only where the role has a team. A role with no list has none: on a system
        // that ties no team to its roles (Breeze) its row above already said so; on one that does (B1 Church), this role
        // has no volunteer group (issue 54), said as its Services card says it (review M2).
        const system = f.people ? undefined : (Object.keys(SYSTEMS) as SystemId[]).find(s => SYSTEMS[s].name === data.source);
        if (help && !people.length) {
          // "No one else" only where that role's service was read whole (Codex review 11, #H5), of its own team's list (review 12, #M7).
          if (!system) out.paragraphs.push(!tools.teamRead(f, scope) ? CANT_TELL : `The check found no one else on the team for ${role}.`);
          else if (SYSTEMS[system].teamMembers) out.paragraphs.push(noOneToList(system));
        }
        for (const p of ordered(people.map(r => factOf(help!, "people", r)))) { const s = sentenceFor(p, day, NO_DAY, data.source ?? null); if (s) out.paragraphs.push(s); }
        if (people.some(r => r["status"] === "no overlap found")) out.paragraphs.push(NOT_FREE);
        if (people.length > 1) out.paragraphs.push(NOT_RANKED);
      }
      continue;
    }
    const row = overviewRow(shared.findIndex(x => x.id === f.id));
    const text = row ? inSystem(finding(keptCounts(row, f)) ?? "", data.source ?? null) || null : null;
    if (text) out.paragraphs.push(`${tone}: ${text}${decided(row!, day)}`);
  }
  const groups = clashing.length || groupsGone ? await run("groups.clashes") : null;
  for (const row of groups && clashing.length ? tools.clashRows(clashing, scope) : []) {
    const s = sentenceFor(factOf(groups!, "clashes", row), day, NO_DAY, data.source ?? null);
    if (s) out.paragraphs.push(s);
  }
  // A group meeting of theirs set aside is counted with their findings set aside, as the Services page counts it (#M4).
  const aside = hidden.length + (background ? 0 : tools.meetingsAside(scope, meets).length);
  if (aside) out.paragraphs.push(setAside(aside, background ? "background check" : "finding", day));
  if (!mine.length && !aside && !clashing.length) {
    // Its sentences are of every kids team at every service, so each is said only when it is so of them all, whichever team or
    // service was named; never beside something found on another (Codex review 5, H5).
    const everyone = background ? scheduledOn(data, new Set(markedKids(data).map(t => t.team_id))) : null;
    const elsewhere = [...brief.findings, ...(brief.hidden ?? []).map(h => h.finding)].some(f => f.kind === "background-check");
    const label = (team: string) => markedKids(data).find(t => t.team_id === team)?.name ?? brief.findings.find(f => f.position?.team_id === team)?.position?.name
      ?? brief.positions.find(p => p.team_id === team)?.name;
    // Only the teams these checks looked at: one on none of their plans wasn't counted, as What I didn't check says of it
    // (kids-rules.ts, church-systems/kids.ts), so it is never found clear (Codex review 11, #H6).
    const looked = q.teams.filter(t => each.some(p => onPlan(p.data, t)));
    // "Your kids teams" only when every one of them was asked about and looked at; with some, each is named (Codex review 10, #H7).
    const every = q.marked && markedKids(data).every(t => looked.includes(t.team_id));
    const labels = [...new Set(looked.map(label))];
    const named = labels.every(l => l !== undefined) ? labels.map(l => names.role(l!)) : null;
    const where = q.teams.length && !looked.length ? null : every && (q.teams.length > 1 || !named) ? [`your kids ${unit ?? "team"}s`] : q.marked || q.teams.length === 1 ? named : [];
    if (background) {
      // Only when who is scheduled was read, someone is, every background check was read whole, and the check is current.
      const current = overview !== null && overview.completeness !== "stale" && !covered.stale && data.mode !== "recording" && everyone!.whole;
      out.paragraphs.push(!everyone!.read || elsewhere ? BACKGROUND_UNCONFIRMED : !everyone!.scheduled ? nobodyScheduled(day)
        : everyone!.checked && current && !gaps.length && !out.gaps.length ? BACKGROUND_ON_FILE : BACKGROUND_UNCONFIRMED);
      if (coverage.checkedAt) sources.push({ source: PEOPLE_SOURCE, check_time: coverage.checkedAt });
    } else if (where === null || where.length) {
      // "Found nothing" only of teams read whole, at each service they are at.
      const whole = where !== null && !lost && own.length > 0 && own.every(p => readWhole(p, teams));
      out.paragraphs.push(...(whole ? where.map(w => `This check found nothing for ${w} that needs a decision or is worth a look.`) : [CANT_TELL]));
      // A repeating blockout that couldn't be checked takes no headline away (owner decision), but is said beside it (#H5).
      if (whole) out.gaps.push(...servicesUnread(data, scope));
    }
  }
  return finish();
}

/** Any day a church meets on (decision 18): "Is Wednesday covered?" is as much a decision question as Sunday's. */
const WEEKDAYS = "sunday|monday|tuesday|wednesday|thursday|friday|saturday";
/** Questions about what still needs a decision or attention for the service (review Q L4: also problems, issues, "are we good"). */
export const DECISION_QUESTION = new RegExp("(?<![\\p{L}\\p{N}])(?:decisions?|decide|attention|outstanding|open\\s+items?|to-?dos?|left\\s+to\\s+(?:do|decide|sort\\s+out)" +
  "|what(?:'s|\\s+is)\\s+(?:left|open|missing|wrong)|(?:is|are)\\s+(?:we|everything|things|it|this\\s+weekend|(?:my|our|your|the|all\\s+(?:my|our|the))\\s+services?|" + WEEKDAYS + ")\\s+(?:all\\s+)?(?:ready|set|covered|good|ok|okay)" +
  "|(?:" + WEEKDAYS + ")\\s+ready|ready\\s+for\\s+(?:" + WEEKDAYS + "|this\\s+weekend)|problems?|issues?|concerns?" +
  "|anything\\s+(?:else\\s+)?(?:i|we)\\s+(?:should|need\\s+to|must|ought\\s+to)\\s+(?:know|look\\s+at|do|deal\\s+with|worry\\s+about|handle))(?![\\p{L}\\p{N}])", "iu");
export const isDecisionQuestion = (typed: string) => DECISION_QUESTION.test(fold(typed));

// What a chosen fact says, so an item the answer already gave isn't added again: one key per finding, room overlap or
// follow-up, from the labels and times the tools gave (the same session's, so the same item has the same key).
const startOf = (time: unknown) => str((time as Row | null)?.["starts_at"]) ?? "-";
const findingKey = (kind: string | null, r: Row) => `f|${kind ?? "-"}|${str(r["role"]) ?? "-"}|${str(r["person"]) ?? "-"}|${startOf(r["time"])}|${num(r["remaining"]) ?? "-"}`;
const roomKey = (r: Row) => `r|${str(r["room"]) ?? "-"}|${startOf(r["overlap"])}`;
const followUpKey = (r: Row) => `w|${str(r["workflow"]) ?? "-"}|${str(r["step"]) ?? "-"}`;
/** The findings behind a fact's row, where this Mac gave the result out (tools.ts findingsOf). */
type IdsOf = (f: Fact) => readonly string[] | null;
const idsFrom = (local: OnThisMac | null, evidence: readonly ToolEnvelope[]): IdsOf => f =>
  f.list === null ? null : local?.findingsOf?.(evidence[f.envelope]!, f.row) ?? null;
function keysOf(f: Fact, ids: readonly string[] | null = null): string[] {
  // A row whose findings this Mac knows is those findings, whatever it reads as (Codex review 12, #M9).
  if (ids?.length) return ids.map(id => `id|${id}`);
  const r = f.row;
  // A tool's own summary of rooms or follow-ups says how many need attention, which counts as saying them.
  if (f.list === null) return f.tool === "rooms.conflicts" ? rowsOf({ payload: f.payload } as ToolEnvelope, "rooms").map(roomKey)
    : f.tool === "followups.unowned" ? rowsOf({ payload: f.payload } as ToolEnvelope, "follow_ups").map(followUpKey) : [];
  switch (`${f.tool} ${f.list}`) {
    // The overview's rooms and follow-ups are the same items their own tools give, keyed the same way.
    case "sunday.overview findings": return [r["kind"] === OVERVIEW_ROOM ? roomKey(r) : r["kind"] === OVERVIEW_FOLLOW_UP ? followUpKey(r) : findingKey(str(r["kind"]), r)];
    case "sunday.open_needs needs": return [findingKey(str(r["kind"]), r)];
    case "sunday.who_could_help times": return [findingKey("needs people", r)];
    case "sunday.pending_requests pending": return [findingKey("pending", r)];
    case "rooms.conflicts rooms": return [roomKey(r)];
    case "followups.unowned follow_ups": return [followUpKey(r)];
    default: return [];
  }
}
/**
 * What these facts say, as something to tick off one saying at a time: two openings that read the same are two (two teams of
 * one name; Codex review 11, #M1), so each is said as often as any one list of one result says it, never once for both and
 * never twice for a result looked up twice.
 */
function saidOf(facts: readonly Fact[], ids: IdsOf): (key: string) => boolean {
  const per = new Map<string, Map<string, number>>();
  for (const f of facts) for (const key of keysOf(f, ids(f))) {
    const lists = per.get(key) ?? new Map<string, number>(), list = `${f.envelope}:${f.list ?? ""}`;
    per.set(key, lists.set(list, (lists.get(list) ?? 0) + 1));
  }
  const left = new Map([...per].map(([key, lists]) => [key, Math.max(...lists.values())] as const));
  return key => { const n = left.get(key) ?? 0; if (n > 0) left.set(key, n - 1); return n > 0; };
}

/**
 * The decisions the Sunday page shows as open that an answer left out, written here (no silent omission): findings that
 * need a decision and weren't settled by the leader, background checks (which never reach the AI, so never its answer),
 * room overlaps confirmed by a Church rule, and follow-ups without an owner; then how many findings Church rules set
 * aside, but for `checks`, background checks said apart. `withheld`: keys of background checks skipped on a phone, left out, and then nothing is all clear. Empty when the answer said them all and nothing is set aside. `scope`: the services the question named (tools.ts):
 * only their decisions, from an overview read for them, and their own rooms; the church's follow-ups only with the first.
 */
export async function decisionsLeftOut(tools: HarnessTools, answer: string, evidence: readonly ToolEnvelope[], signal: AbortSignal,
  framing?: { head?: string; none: string | null; checks?: number; withheld?: ReadonlySet<string> | undefined }, scope: Scope = [], names = new KeptNames()): Promise<LocalAnswer> {
  const out: LocalAnswer = { paragraphs: [], fill: names.fill, evidence: [], sources: [], gaps: [] };
  const data = tools.data, { brief, decisions } = data;
  if (!brief) return out;
  const day = serviceDay(data);
  const { head = alsoOnPage(day), none, withheld } = framing ?? { none: null };
  const all = factsIn(evidence);
  const chosen = [...new Set(parseAnswer(answer)?.facts ?? [])].flatMap(id => all.get(id) ?? []);
  // Ticked off by each finding's own id where the answer's row is known here, else by what it reads as (keysOf).
  const said = saidOf(chosen, idsFrom(tools, evidence));
  // The answer above said the overview's date ("For Sunday, November 22, …"): a time on it here is said by its clock alone.
  const onDay = saidBy(chosen.filter(isLead).map(f => f.payload), day);
  const read = reader(tools, signal, scope);
  const overview = await read("sunday.overview");
  // The church's follow-ups are the first service's, as its page shows them (tools.ts opsInScope); each service's own rooms
  // go with a task for it (tools.ts roomsInScope).
  const rooms = tools.roomsInScope(scope) ? await read("rooms.conflicts") : null, followUps = tools.opsInScope(scope) ? await read("followups.unowned") : null;
  out.evidence = [overview, rooms, followUps].filter((e): e is ToolEnvelope => e !== null);
  const settled = new Set(applyDecisions(brief, decisions).items.filter(i => i.decision && i.state !== "reopened").map(i => i.finding.id));
  // Each finding's own row, by its place in the overview even when rows were left out for length (tools.ts rowAt).
  const shared = forModels(brief).findings.filter(f => tools.inScope(f, scope));
  let apart = false;
  const items: string[] = [], sources: { source: string; check_time: string }[] = [];
  // Every item here needs a decision, and the heading says so: no item says it again (owner's read of 0.3.2).
  for (const f of brief.findings) {
    if (f.tone !== "decision" || settled.has(f.id) || !tools.inScope(f, scope)) continue;
    if (f.kind === "background-check" && withheld?.has(f.key)) { apart = true; continue; }
    if (f.kind === "background-check") { const k = kept(data, names, f, null, onDay); items.push(k.text); sources.push(k.source); continue; }
    const row = rowAt(overview, "findings", shared.findIndex(x => x.id === f.id));
    if (!row || !overview || said(`id|${tools.openingOf(f)}`) || said(findingKey(str(row["kind"]), row))) continue;
    const text = overviewRow(row, day, onDay);
    // A church on another system: its own name where the sentence says where the facts are (inSystem).
    if (text) items.push(inSystem(text, data.source ?? null));
  }
  for (const row of rowsOf(rooms, "rooms")) {
    if (row["label"] !== "Room use needs review" || said(roomKey(row))) continue;
    const text = sentenceFor(factOf(rooms!, "rooms", row), day, onDay);
    if (text) items.push(text);
  }
  for (const row of rowsOf(followUps, "follow_ups")) {
    if (said(followUpKey(row))) continue;
    const text = sentenceFor(factOf(followUps!, "follow_ups", row), day);
    if (text) items.push(text);
  }
  // What the rooms, follow-ups and group meetings checks set aside too, as the Services page counts it (Codex review 9, #M4).
  const aside = (brief.hidden ?? []).filter(h => tools.inScope(h.finding, scope)).length + tools.operationsAside(scope).length - (framing?.checks ?? 0);
  // Whether everything those decisions rest on was read: the check itself (current, every read complete, no part left
  // unverified, the background checks the Church rules ask for), and its rooms and follow-ups. If not, "nothing needs a
  // decision" is never said (Codex review 7, #10).
  const background = backgroundUnread(data, scope);
  // (A blockout or background check the overview's completeness doesn't hold, of the services asked about.)
  const short = coveredBy(data, scope).short;
  // A system that gives no number needed for any role (Breeze's older page) never gets "nothing open": Ozzie can't say
  // whether anything needs a decision, and says why (Codex review 8, #6).
  const limit = noNumbers(data);
  out.unread = apart || !overview || overview.completeness !== "complete" || background.length > 0 || short || tools.opsUnread(scope) || limit !== null
    || brief.findings.some(f => f.kind === "worth-a-look" && tools.inScope(f, scope));
  // With nothing added and nothing held back, this is an all-clear: a repeating blockout that couldn't be checked is said
  // beside it (Codex review 9, #H5).
  out.gaps = [...background, ...(limit ? [limit] : []), ...(!items.length && !out.unread ? servicesUnread(data, scope) : [])];
  const nothing = none && (!overview ? CANT_TELL : limit ? `Ozzie can't say whether anything needs a decision ${day.thisOne}: ${data.source} doesn't share how many people each role needs.`
    : !out.unread ? none : scope.length ? CANT_TELL : NOTHING_IN_WHAT_WAS_READ);
  if (aside) out.aside = [setAside(aside, "finding", day)];
  out.paragraphs = [...(items.length ? [head, ...items] : nothing ? [nothing] : []), ...(out.aside ?? [])];
  if (items.length) out.adds = true;
  out.sources = once(sources);
  return out;
}

/**
 * Where background checks are all that needs a decision, Ask says so in place of "found nothing" and its general note (owner
 * decision 2026-12-27, issue 247). Written on this Mac after the AI has answered, and only into Ask's own answer: never a tool
 * result, a copy for Siri or another AI app, or a job's write-up. It names no one, no role and no team.
 */
export const checksToDecide = (n: number) => n === 1 ? "1 thing needs a decision. It's about a background check, so Ozzie shows it only on the Services page."
  : `${n} things need a decision. They're about background checks, so Ozzie shows them only on the Services page.`;
/**
 * How many, as the Services page counts them: 0 where anything else needs a decision too, by the page's own count of the full
 * lists, never of what an answer had room for (Codex review 15, #8). `skipped`: the keys of cards skipped on a phone, which
 * don't count.
 */
export function checksOnly(tools: HarnessTools, scope: Scope = [], skipped: ReadonlySet<string> = new Set()): number {
  const { brief, decisions } = tools.data;
  const items = brief ? applyDecisions(brief, decisions).items.filter(i => tools.inScope(i.finding, scope)) : [];
  const checks = items.filter(i => i.state !== "resolved" && i.finding.tone === "decision" && i.finding.kind === "background-check");
  return tools.toDecide(items, scope) === checks.length ? checks.filter(i => !skipped.has(i.finding.key)).length : 0;
}
/** That background checks are left out of what is said, for the Services page to show. */
const keptNote = (day: DayWords | null | undefined) => `Some findings are shown only in Ozzie on this Mac${day ? `, on ${dayPage(day)},` : ""} and aren't counted here.`;
/** The overview's sentence that nothing was found, in any of its forms, up to what it says after it. */
const FOUND_NOTHING = /^(?:For .+?, this check found nothing that needs a decision(?: or is worth a look|, and (\d+) things? worth a look)\.|Nothing in what was read needs a decision\.|Ozzie can't tell from what it read\.(?= Some findings are shown only))/u;
const KEPT_NOTE = / Some findings are shown only in Ozzie on this Mac(?:, on [^,]+,)? and aren't counted here\./u;
/**
 * How many things are worth a look, as Today and the Services page count them, less any skipped on a phone (`skipped`, as in checksOnly; Codex review 42).
 * All of the check held now, as checksOnly's are, never partly of the one an answer was begun with (Codex review 43).
 */
export function worthALook(tools: HarnessTools, scope: Scope = [], skipped: ReadonlySet<string> = new Set()): number {
  const { brief, decisions } = tools.data;
  return tools.toLook(brief ? applyDecisions(brief, decisions).items.filter(i => tools.inScope(i.finding, scope) && !skipped.has(i.finding.key)) : [], scope);
}
const looksSaid = (n: number) => n ? [`${n} ${n === 1 ? "thing is" : "things are"} worth a look.`] : [];
/** An answer's paragraphs, as shown, with `n` background checks to decide said in place of "found nothing", else after them. `looks`: how many are worth a look (worthALook). */
export function withChecks(paragraphs: readonly string[], n: number, looks: number): string[] {
  let said = false, counted = false;
  const once = () => { const first = !said; said = true; return first ? [checksToDecide(n)] : []; }, worth = () => { const first = !counted; counted = true; return first ? looksSaid(looks) : []; };
  const out = paragraphs.flatMap(p => {
    if (isNothingToDecide(p)) return once();
    const found = FOUND_NOTHING.exec(p);
    if (!found) return [p];
    const text = [...once(), ...worth(), p.slice(found[0].length).replace(KEPT_NOTE, "").trim()].filter(Boolean).join(" ");
    return text ? [text] : [];
  });
  return said ? out : [...out, checksToDecide(n)];
}
/** "Is anything open?": of the whole service as much as of its roles. */
export const asksWhatIsOpen = (typed: string) => /(?<![\p{L}\p{N}])(?:anything|something|nothing|everything)(?![\p{L}\p{N}])[^.?!]*(?<![\p{L}\p{N}])open(?![\p{L}\p{N}])/u.test(fold(typed));

/**
 * Said of a church system that gives no number needed for any role (Breeze's older page): Ozzie can't say whether a role is
 * full, so nothing it answers is all clear. Ozzie's own words on this Mac, never a tool result.
 */
export const noNumbers = (data: HarnessData): string | null =>
  data.source && unnumberedRoster(data.brief) ? `${data.source} doesn't share how many people each role needs, so Ozzie can't say whether a role is full.` : null;
/**
 * The overview's "found nothing that needs a decision" (summary, overviewCounts), in an answer's paragraph, or what is said in
 * its place beside a service that isn't read (sentenceFor): the limits of the ones that were read are said with either.
 */
export const saysNothingFound = (paragraph: string) =>
  /found nothing that needs a decision|(?:needs a decision|from what it read)\. \d+ Planning Center reads? didn't complete/u.test(paragraph);
/**
 * What that sentence couldn't have found it in, of the services it is about: rooms, follow-ups and group meetings that
 * weren't read whole, and the background checks the Church rules ask for. Said with it whatever was asked and however the
 * answer was written (Codex review 8, #4); local only, as the background lines are.
 */
export function nothingFoundLimits(tools: HarnessTools, scope: Scope = []) {
  const data = tools.data, lines = [...backgroundUnread(data, scope), ...servicesUnread(data, scope)];
  const whole = lines.length || !coveredBy(data, scope).short ? [] : [{ source: data.source ?? "Planning Center Services", completeness: "partial" as const }];
  return { unread: [...tools.unreadSources(scope), ...whole], lines };
}
/**
 * Their lines of What I didn't check about a Services read, someone's blockouts among them, word for word. A repeating
 * blockout's too, which takes no headline away but is never left unsaid beside "found nothing" (Codex review 9, #H5).
 */
const servicesUnread = (data: HarnessData, scope: Scope) =>
  coveredBy(data, scope).not_checked.filter(l => SERVICES_UNREAD.test(l) && !/Groups for |Background checks/u.test(l));
const SERVICES_UNREAD = /Blockouts for .+ couldn't be checked|: (?:only partly read|took too long|Planning Center didn't allow it|couldn't be read)\.$/u;
/** The lines of What I didn't check about the background checks the Church rules ask for. */
const backgroundUnread = (data: HarnessData, scope: Scope) => backgroundChecksOn(data.rules)
  ? ofSome(data, scope, coveredBy(data, scope).not_checked.filter(l => l.startsWith(BACKGROUND_LINE))) : [];

/**
 * An answer's paragraphs beside what this Mac looked up for the same decisions (decisionsLeftOut): "nothing needs a
 * decision" is never said above one added here, nor when that wasn't read whole, where the services it named get "can't
 * tell" (Codex review 7, #10). The notice of what's set aside adds none, so it takes no all-clear away (Codex review 8, #10).
 */
export const asRead = (paragraphs: readonly string[], left: LocalAnswer | null): string[] => paragraphs.flatMap(p => !isNothingToDecide(p) || !left ? [p]
  : left.adds ? [] : left.unread ? [p === NOTHING_TO_DECIDE ? NOTHING_IN_WHAT_WAS_READ : CANT_TELL] : [p]);

/** Background checks on every kids team: for a note about one, which is never drafted with AI help (review Q H2), and beside every open decision. */
export const backgroundOnly = (data: HarnessData): KidsQuestion => {
  const teams = markedKids(data).map(t => t.team_id);
  return { teams, marked: teams.length > 0, named: false, background: true, who: false, whole: false };
};
/**
 * Every open decision the Sunday page shows, written here without the AI: for a decision question that also names
 * background checks, which may never be sent (review Q H2, M2). Then all else a question about those checks alone is told, of every kids
 * team: one worth a look, or why none was made (Codex review 33, #1). Background-check lines of What I didn't check are Worth a look.
 * `asked`: whether the question named those checks. If not, they are said as any decision question's answer says them: by how many where they are all
 * that needs a decision (issue 247, `skipped` as there), and one worth a look never by name (Codex review 40, #2).
 */
export async function openDecisions(tools: HarnessTools, signal: AbortSignal, asked = true, skipped?: ReadonlySet<string>): Promise<LocalAnswer> {
  const data = tools.data, names = new KeptNames();
  const checks = await kidsAnswer(tools, backgroundOnly(data), signal, [], names), day = serviceDay(data);
  // (One that needs a decision is listed with the others; those set aside are said here, and not counted again with the rest.)
  const more = checks.paragraphs.filter(p => !p.startsWith("Needs a decision: ")), hidden = (data.brief?.hidden ?? []).filter(h => h.finding.kind === "background-check").length;
  const apart = hidden && more.includes(setAside(hidden, "background check", day)) ? hidden : 0;
  // Where checks weren't made, or not for everyone, nothing open is said only of what was read.
  const none = data.source || !backgroundChecksOn(data.rules) || more.includes(BACKGROUND_UNCONFIRMED) ? NOTHING_IN_WHAT_WAS_READ : NOTHING_OPEN;
  const out = await decisionsLeftOut(tools, '{"answer":"not-covered"}', [], signal, { head: onPage(day), none, checks: apart, withheld: asked ? undefined : skipped }, [], names), aside = out.aside ?? [];
  const own = out.paragraphs.filter(p => !aside.includes(p)), only = asked ? 0 : checksOnly(tools, [], skipped), named = asked ? [] : more.filter(p => p.includes(KEPT_HERE)), looks = named.filter(p => p.startsWith("Worth a look: "));
  // (All that is worth a look is counted, not the checks alone, and one skipped on a phone is never named instead: Codex review 41, #1 and #2.)
  const left = !asked && (data.brief?.findings ?? []).some(f => f.kind === "background-check" && f.tone === "decision" && skipped?.has(f.key));
  const note = only ? looksSaid(worthALook(tools, [], skipped)) : looks.length || left ? [keptNote(day)] : [];
  const said = only ? [[checksToDecide(only), ...note].join(" ")] : out.adds ? [...own, ...note] : [[...own, ...note].join(" ")].filter(Boolean);
  out.paragraphs = [...said, ...more.filter(p => !named.includes(p)), ...aside];
  out.evidence.push(...checks.evidence);
  out.sources = once([...out.sources, ...checks.sources]);
  // (What decisionsLeftOut says beside an all-clear, a blockout that couldn't be checked among it, stays.)
  out.gaps = [...new Set([...ofSome(data, [], coveredBy(data, []).not_checked.filter(l => l.startsWith(BACKGROUND_LINE) || /kids (?:team|role)/iu.test(l))),
    ...checks.gaps, ...out.gaps])].filter(l => !out.paragraphs.includes(l)); // (Each said once: Codex review 34, #3.)
  return out;
}

/** A question about follow-ups themselves, never one about following up with someone, or asking for something written or sent. */
const FOLLOW_UPS = /(?<![\p{L}\p{N}])follow[\s-]?ups?(?!\s+(?:with|on|notes?|messages?|e-?mails?|texts?|calls?)(?![\p{L}\p{N}]))(?![\p{L}\p{N}])/iu;
const TO_WRITE = /(?<![\p{L}\p{N}])(?:draft|write|prepare|send|e-?mail|text|message|remind)(?![\p{L}\p{N}])/iu;
/**
 * With no service counted, the church's follow-ups are all that is still held (HarnessData `followUpsOnly` with no brief,
 * issue 229): a question about them, or about what still needs a decision, is answered from them alone, on this Mac
 * without the AI. Null for any other question, or with none of them current: the caller says what it waits for either way,
 * and "nothing open" is never said for the services. That none was found is said only to a question about follow-ups, and
 * only when all of them were read. `named`: the question names a service, so it is about that one, and its follow-ups are
 * said only when it asks for them (Codex review 6, M3).
 */
export function followUpsAnswer(data: HarnessData, typed: string, named = false): LocalAnswer | null {
  const { operations: ops } = data;
  if (data.brief || !data.followUpsOnly || !ops?.result || !ops.checked_at || ops.stale || TO_WRITE.test(fold(typed))) return null;
  const asked = FOLLOW_UPS.test(fold(typed));
  if (!asked && (named || !isDecisionQuestion(typed))) return null;
  const names = new KeptNames(), { result } = ops;
  const said = (id: string) => ops.labels[id] ? { name: names.part(ops.labels[id]) } : {};
  const rows = result.findings.flatMap((f): Row[] => f.kind === "unowned-overdue" ? [{ workflow: said(f.workflow_id).name, step: said(f.step_id).name, due: localIso(f.due_at, result.churchTimeZone) }] : []);
  // One Church rules set aside is counted here too, as the Services page counts it (Codex review 9, #M4).
  const aside = (ops.hidden ?? []).filter(h => h.kind === "unowned-overdue").length;
  if (!rows.length && !asked && !aside) return null;
  const evidence: ToolEnvelope = { tool: "followups.unowned", source: "Planning Center People", check_time: ops.checked_at,
    completeness: ops.not_checked.length || result.unchecked_scope_ids.length || result.uncertainties.length ? "partial" : "complete",
    payload: { status: rows.length ? "needs an owner" : ops.clear.includes("follow-ups") ? "no unowned overdue follow-ups found" : "not fully checked", follow_ups: rows } };
  const none = rows.length || !asked ? null : sentenceFor(factOf(evidence, null, evidence.payload as Row), SUNDAY_WORDS);
  const paragraphs = [...(none ? [none] : rows.map(followUp)), ...(aside ? [setAside(aside)] : [])];
  return { paragraphs, fill: names.fill, evidence: [evidence], sources: [], gaps: [] };
}

// ---- A church system that ties no team to its roles (Breeze): who is on each role, answered on this Mac (round 5) ----

/**
 * What Ozzie can do instead, for a church system that ties no team to its roles (Breeze): only what works there, never
 * "who on a team could help" (round 5). Planning Center and B1 Church keep harness-words.ts CAN_DO_INSTEAD.
 */
export const canDoWith = (system: string) =>
  `With ${system}, Ozzie can tell you who is scheduled, who hasn't answered yet and why something is flagged, or prepare a note for you to copy. Ask “What can you do?” to see more.`;
/** A question about who is on the service's roles, on a church system that ties no team to them. */
export interface RosterQuestion { kind: "who-could-help" | "scheduled" | "not-answered" | "declined" | "note" | "decision"; roles: string[] }
/** The system's name when it ties no team to its roles (Breeze), from what it is, never from what one check read. */
const teamless = (data: HarnessData): string | null => {
  const info = data.source ? Object.values(SYSTEMS).find(s => s.name === data.source) : undefined;
  return info && !info.teamMembers ? info.name : null;
};
/** The system's info, when `data` is a church system's check that ties no team to its roles and lists who is on each. */
const noTeams = (data: HarnessData) => {
  const name = teamless(data);
  return name && data.brief?.roster ? { name, roster: data.brief.roster } : null;
};
const WORD = (word: string) => new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?![\\p{L}\\p{N}])`, "u");
const NOT_ANSWERED = /(?:has|have|did|do)n'?t\s+(?:yet\s+)?(?:answered|replied|responded|confirmed|answer|reply|respond|confirm)|(?:has|have|did)\s+not\s+(?:yet\s+)?(?:answered|replied|responded|confirmed|answer|reply|respond|confirm)|no\s+answer|not\s+(?:answered|confirmed)|pending|waiting/u;
const DECLINED = /\bsaid\s+no\b|\bdeclined\b|\bturned\s+(?:it\s+)?down\b|\bcan'?t\s+(?:make\s+it|come|serve)\b/u;
/**
 * Is a role covered, full, short or filled: a question about coverage, as decision questions are (review of round 5, H1).
 * "Full" only as a role being full ("Is Greeter full?", "full yet"), never "the full service" (release review L2).
 */
const COVERAGE = /\b(?:covered|enough|filled|short|staffed|need(?:s|ed)?\s+(?:more|anyone|someone|people))\b|\bfull\b(?!\s+(?![Yy]et\b|[Nn]ow\b|[Uu]p\b|[Aa]lready\b|[Ff]or\b|[Tt]his\b|[Oo]n\b)\p{L})/u;
/**
 * Who could help with, who is scheduled for, who hasn't answered or said no for the service's roles, whether it is
 * covered, or a note to someone who hasn't answered: on a church system that ties no team to its roles (Breeze), each
 * is answered here from who is on each role (round 5: "Who could cover Greeter?" led with a limit, then said what Ozzie
 * "did read" when it hadn't, then offered what Breeze can't do). Null for anything else, and for Planning Center and
 * B1 Church. A role named only inside a longer role name ("Greeter" in "Lead Greeter") counts as the longer one; named on
 * its own as well ("Greeter and Lead Greeter"), it counts too (release review L1).
 */
export function rosterQuestion(typed: string, data: HarnessData): RosterQuestion | null {
  const sys = noTeams(data);
  if (!sys) return null;
  const text = fold(typed);
  const matched = sys.roster.roles.map(r => r.name.trim()).filter(n => n && WORD(fold(n)).test(text));
  const roles = [...new Set(matched.filter(n => {
    const outer = matched.filter(m => m !== n && fold(m).includes(fold(n)));
    if (!outer.length) return true;
    const rest = outer.reduce((t, m) => t.replace(new RegExp(WORD(fold(m)).source, "gu"), " "), text);
    return WORD(fold(n)).test(rest);
  }))];
  const waitingFirst = sys.roster.roles.flatMap(r => r.waiting).map(id => fold((data.capture?.names[id] ?? "").trim().split(/\s+/u)[0] ?? "")).filter(n => n.length > 1);
  // A note to someone who hasn't answered: said so, or named; never any reminder at all (review of round 5, M4).
  if (/\b(?:draft|write|prepare)\b/u.test(text) && /\b(?:note|message|reminder)\b/u.test(text) && (NOT_ANSWERED.test(text) || waitingFirst.some(n => WORD(n).test(text)))) {
    return { kind: "note", roles };
  }
  if (/\bwho\b/u.test(text) && /\b(?:cover|covering|help|fill|step in|sub|substitute|replace|available)\b/u.test(text)) return { kind: "who-could-help", roles };
  if (/\bwho\b/u.test(text) && NOT_ANSWERED.test(text)) return { kind: "not-answered", roles };
  if (/\bwho\b/u.test(text) && DECLINED.test(text)) return { kind: "declined", roles };
  // "What still needs a decision?", "Is Greeter covered?", "Do we have enough ushers?": never "nothing needs a decision"
  // where the system shares no number for those roles (round 5); what is known instead.
  const asked = roles.length ? sys.roster.roles.filter(r => roles.includes(r.name.trim())) : sys.roster.roles;
  if ((isDecisionQuestion(typed) || COVERAGE.test(text)) && asked.length && asked.every(r => r.needed === null)) return { kind: "decision", roles };
  if (/\bwho(?:'s|\s+is|\s+are)?\b/u.test(text) && /\b(?:scheduled|serving|volunteering|coming|on the schedule|signed up|listed|on)\b/u.test(text)) return { kind: "scheduled", roles };
  return null;
}
/** A question about whether the service or a role is covered: decision questions and coverage words. */
export const asksAboutCoverage = (typed: string) => isDecisionQuestion(typed) || COVERAGE.test(fold(typed));
const andLabels = (items: readonly string[]) => items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}`;
/** The roles with an answer Ozzie couldn't read, each said as such. */
const unreadableOn = (roles: readonly RosterRole[], person: (id: string) => string, role: (name: string) => string) =>
  roles.flatMap(r => r.unknown.length ? [`${role(r.name)}: Ozzie couldn't read ${andLabels(r.unknown.map(person))}'s answer.`] : []);
/** Answers a roster question here, in placeholder form (the app restores the labels on this Mac); nothing is sent. */
export async function rosterAnswer(tools: HarnessTools, q: { kind: Exclude<RosterQuestion["kind"], "note">; roles: string[] }, signal: AbortSignal): Promise<LocalAnswer> {
  const sys = noTeams(tools.data)!;
  const brief = tools.data.brief!;
  const read = reader(tools, signal);
  const evidence: ToolEnvelope[] = [];
  const run = async (name: string, args: Record<string, unknown> = {}) => { const e = await read(name, args); if (e) evidence.push(e); };
  const org = tools.data.capture?.organization ?? "";
  const person = (id: string) => tools.session.person(org, id);
  const role = (name: string) => tools.session.role(name);
  const named = q.roles.length > 0;
  const roles = named ? sys.roster.roles.filter(r => q.roles.includes(r.name.trim())) : sys.roster.roles;
  // An answer Ozzie couldn't read is never "everyone has answered" or "nobody said no" (Codex review 11, #H5).
  const unreadable = unreadableOn(roles, person, role);
  const onRole = (r: RosterRole): string => {
    const parts = [
      r.yes.length ? `${andLabels(r.yes.map(person))} said yes` : "",
      r.waiting.length ? `${andLabels(r.waiting.map(person))} ${r.waiting.length === 1 ? "hasn't" : "haven't"} answered yet` : "",
      r.unknown.length ? `Ozzie couldn't read ${andLabels(r.unknown.map(person))}'s answer` : "",
      r.declined.length ? `${andLabels(r.declined.map(person))} said no` : "",
    ].filter(Boolean);
    return parts.length ? `${parts.join("; ")}.` : "nobody is listed on it yet.";
  };
  // How many more a role needs, where the system gave a number (review of round 5, M1): the check's own count.
  const stillNeeds = (r: RosterRole): string | null => {
    const left = r.needed === null ? null : brief.positions.find(p => p.name.trim() === r.name.trim() && p.remaining !== null)?.remaining ?? null;
    return left ? `${role(r.name)} still needs ${left === 1 ? "1 more person" : `${left} more people`}, by ${sys.name}'s numbers.` : null;
  };
  // The limit, only for roles with no number, and named where only some have none (review of round 5, M1).
  const unnumbered = (list: readonly RosterRole[]) => list.filter(r => r.needed === null);
  const limitFor = (list: readonly RosterRole[]): string | null => {
    const none = unnumbered(list);
    if (!none.length) return null;
    return none.length === sys.roster.roles.length
      ? `${sys.name} doesn't share how many people each role needs, so Ozzie can't say whether a role is full.`
      : `${sys.name} doesn't share how many people ${andLabels(none.map(r => role(r.name)))} ${none.length === 1 ? "needs" : "need"}, so Ozzie can't say whether ${none.length === 1 ? "it is" : "they are"} full.`;
  };
  /**
   * What the Church rules' kids rule found on these roles (core church-systems/kids.ts), as Ozzie says it from the overview
   * a kids question reads: Breeze shares no number for a role, but the kids rule's own number is one, so a role falling
   * short of it is said, never left under "can't say" (`only`: the roles asked about; null: every role).
   */
  const kidsLines = async (only: readonly string[] | null): Promise<string[]> => {
    const keys = only ? new Set(only.map(roleKey)) : null;
    const mine = brief.findings.filter(f => f.kind === "too-few-confirmed" && f.position && (!keys || keys.has(roleKey(f.position.name))));
    if (!mine.length) return [];
    const overview = await read("sunday.overview");
    if (overview) evidence.push(overview);
    const shared = forModels(brief).findings;
    const decidedBy = new Map(applyDecisions(brief, tools.data.decisions).items.map(i => [i.finding.id, i]));
    return mine.flatMap(f => {
      const row = rowAt(overview, "findings", shared.findIndex(x => x.id === f.id));
      const text = row ? inSystem(finding(keptCounts(row, f)) ?? "", sys.name) || null : null;
      return text && row ? [`${toneWith(f, decidedBy)}: ${text}${decided(row, serviceDay(tools.data))}`] : [];
    });
  };
  const paragraphs: string[] = [];
  let deadEnd = false;
  switch (q.kind) {
    case "who-could-help":
      // The plain answer first, then what Ozzie does know that helps: who is on the role now, and what it still needs.
      for (const r of named ? roles : []) await run("sunday.who_could_help", { role: role(r.name) });
      paragraphs.push(named ? roles.map(r => noTeam(role(r.name), sys.name)).join(" ")
        : `${sys.name} doesn't tie a team to each role, so Ozzie can't suggest who could help.`);
      if (named) for (const r of roles) paragraphs.push([`On ${role(r.name)} now: ${onRole(r)}`, stillNeeds(r)].filter(Boolean).join(" "));
      else paragraphs.push(rosterSummary(sys.roster));
      deadEnd = true;
      break;
    case "scheduled": {
      paragraphs.push(named ? roles.map(r => `${role(r.name)}: ${onRole(r)}`).join("\n") : rosterSummary(sys.roster));
      if (!named) {
        paragraphs.push(sys.roster.roles.map(r => `${role(r.name)}: ${onRole(r)}`).join("\n"));
        if (sys.roster.no_role.length) paragraphs.push(`On the service with no role: ${andLabels(sys.roster.no_role.map(person))}.`);
      }
      const limit = limitFor(roles);
      if (limit) paragraphs.push(limit);
      break;
    }
    case "decision": {
      const day = serviceDay(tools.data);
      const kids = await kidsLines(named ? roles.map(r => r.name) : null);
      paragraphs.push(...kids);
      paragraphs.push(named
        ? `Ozzie can't say whether ${andLabels(roles.map(r => role(r.name)))} ${roles.length === 1 ? "is" : "are"} full: ${sys.name} doesn't share how many people ${roles.length === 1 ? "it needs" : "they need"}.`
        : `Ozzie can't say whether anything${kids.length ? " else" : ""} needs a decision ${day.thisOne}: ${sys.name} doesn't share how many people each role needs.`);
      if (named) paragraphs.push(roles.map(r => `${role(r.name)}: ${onRole(r)}`).join("\n"));
      else {
        paragraphs.push(rosterSummary(sys.roster));
        const look = rosterNeedsYou(sys.roster).map(r => `${role(r.name)}: ${r.waiting.length ? onRole({ ...r, yes: [], declined: [], unknown: [] }) : r.declined.length
          ? `${andLabels(r.declined.map(person))} said no, and nobody else on it has said yes.` : "nobody is listed on it yet."}`);
        if (look.length) paragraphs.push(look.join("\n"));
      }
      break;
    }
    case "not-answered": {
      const waiting = roles.flatMap(r => r.waiting.map(id => `${person(id)} hasn't answered for ${role(r.name)}.`));
      paragraphs.push(waiting.length ? waiting.join("\n") : unreadable.length ? unreadable.join("\n") : named ? `Everyone listed on ${andLabels(roles.map(r => role(r.name)))} has answered.` : "Everyone listed has answered.");
      if (waiting.length) paragraphs.push(`${sys.name} doesn't say whether the request was sent.`);
      break;
    }
    case "declined": {
      const no = roles.flatMap(r => r.declined.map(id => `${person(id)} said no for ${role(r.name)}.`));
      paragraphs.push(no.length ? no.join("\n") : unreadable.length ? unreadable.join("\n") : named ? `Nobody listed on ${andLabels(roles.map(r => role(r.name)))} said no.` : "Nobody listed said no.");
      break;
    }
  }
  // Where the facts came from, for "Based on": the check's own answers.
  await run("sunday.pending_requests");
  // What Ozzie can do instead, only where the answer is that it can't (review of round 5, L4).
  if (deadEnd) paragraphs.push(canDoWith(sys.name));
  return { paragraphs, fill: shown => shown, evidence, sources: [], gaps: [] };
}

/**
 * What Ozzie can do instead for the church system `data` reads, when it ties no team to its roles (from what the
 * system is, so a check that couldn't read who is on each role still gets it; review of round 5, L5); null otherwise.
 */
export const canDoFor = (data: HarnessData): string | null => { const name = teamless(data); return name ? canDoWith(name) : null; };

/**
 * A note to someone who hasn't answered, on a church system that ties no team to its roles (round 5): the pending
 * finding it is for, when the question names exactly one (by role, or by a waiting person's first name, or the only
 * one), with what Ozzie says around it; else what to ask instead. The note itself is written on this Mac
 * (reminder-draft.ts), never by the AI.
 */
export async function rosterNote(tools: HarnessTools, q: RosterQuestion, typed: string, signal: AbortSignal): Promise<{ local: LocalAnswer; finding: Finding | null }> {
  const sys = noTeams(tools.data)!;
  const brief = tools.data.brief!;
  const names = tools.data.capture?.names ?? {};
  const read = reader(tools, signal);
  const evidence: ToolEnvelope[] = [];
  const pending = await read("sunday.pending_requests");
  if (pending) evidence.push(pending);
  const org = tools.data.capture?.organization ?? "";
  const person = (id: string) => tools.session.person(org, id);
  const role = (name: string) => tools.session.role(name);
  const text = fold(typed);
  const first = (id: string) => fold((names[id] ?? "").trim().split(/\s+/u)[0] ?? "");
  // Who hasn't answered is the roster's to say, a reminder card only what a note is written from: a card set aside on this
  // Mac leaves the request unanswered, so never "nobody is waiting", nor a note for someone else (Codex review 13, #M2).
  const waiting = sys.roster.roles.flatMap(r => r.waiting.map(id => ({ person_id: id, role: r.name.trim() })));
  const byRole = q.roles.length ? waiting.filter(w => q.roles.includes(w.role)) : waiting;
  const byName = byRole.filter(w => first(w.person_id).length > 1 && WORD(first(w.person_id)).test(text));
  const chosen = byName.length ? byName : byRole;
  const local = (paragraphs: string[]): LocalAnswer => ({ paragraphs, fill: shown => shown, evidence, sources: [], gaps: [] });
  if (chosen.length === 1) {
    const w = chosen[0]!;
    const card = brief.findings.find(f => f.kind === "pending" && f.person_id === w.person_id && f.position?.name.trim() === w.role && canRemind(f)) ?? null;
    return { finding: card, local: local([...(card ? [DRAFT_INTRO] : []), `${person(w.person_id)} hasn't answered for ${role(w.role)}. ${sys.name} doesn't say whether the request was sent.`]) };
  }
  if (!chosen.length) {
    const unreadable = unreadableOn(sys.roster.roles.filter(r => !q.roles.length || q.roles.includes(r.name.trim())), person, role);
    return { finding: null, local: local([...(unreadable.length ? unreadable : [q.roles.length ? `Nobody listed on ${andLabels(q.roles.map(role))} is waiting to answer.` : "Nobody listed is waiting to answer."]), canDoWith(sys.name)]) };
  }
  // One person waiting on several roles is one person, asked about one role at a time (review of round 5, L2).
  if (new Set(chosen.map(w => w.person_id)).size === 1) {
    return { finding: null, local: local([`${person(chosen[0]!.person_id)} hasn't answered for ${andLabels(chosen.map(w => role(w.role)))}. Ask for a note about one role at a time.`]) };
  }
  return { finding: null, local: local([`More than one person hasn't answered: ${andLabels(chosen.map(w => `${person(w.person_id)} for ${role(w.role)}`))}. Ask for a note about one role at a time.`]) };
}

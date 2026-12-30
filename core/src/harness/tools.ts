// Agent tools (build contract §4, harness plan H2): one typed, read-only implementation per name
// in NATIVE_TOOL_ALLOWLIST, over what the last Sunday check already read. Deterministic code
// chose every read; these tools only describe its results.
//
// Every payload is placeholder-only: people, positions, rooms, follow-up workflows and steps, and
// imported events are labels from the session ([Person 1], [Role 1], [Room 1] …); the rest is
// counts, ISO 8601 times in the church's own zone, and fixed words from fixed/vocabulary.json. Never a
// name, a position or room name, a plan title, a note or reason a person typed, an email, a phone
// number, or any other text from a source. A last check over the result fails closed as "unverified":
// every key and string must fit the vocabulary's closed grammar (fixed.ts envelopeProblems), every
// label must be one this session issued, and no contact detail may appear. Fixed words are never
// name-scanned, so a member named Church or Worth can't break Ozzie's own wording (review B-S3).
//
// Facts carry ids (structured answers, review 2026-11-14 section C): every payload states one fact at its top (the
// tool's own summary) under "fact", and every row of the lists in FACT_LISTS states one more, each "f<n>", numbered
// in order within one task; a prepared draft has "draft_id" "d<n>" instead. The model's final answer is only a choice
// of these ids (fixed.ts parseAnswer); Ozzie writes the sentences for them on this Mac (compose.ts).
//
// Nothing here writes anywhere. `planning_center.refresh` runs the injected native Sunday check
// (GET-only reads) when the last check is out of date or a recording; `drafts.prepare_note` returns
// a draft that a person reviews and sends, only to someone listed for a role that still needs people.
//
// A task whose question names a watched service (owner request 2026-11-21: core/src/ask.ts prepareAsk gives it a
// [Service N] label, host.ts passes that service on as the task's `scope`) reads the overview, open roles, who could help,
// pending requests, check-ins, what wasn't checked and drafts for the services it names only, each result saying so
// first under `service` (their labels), with those services' own reads and completeness when the app gives them, so "Is
// [Service 1] covered?" is answered about that service alone. The church's follow-ups are the first service's, as its
// page shows them: a scoped overview holds them only when it is for the first service. Each service's own rooms and group
// meetings (HarnessData `alsoOperations`, 0.7.0) go with a task for that service, and every service's once without a
// scope. Without a scope, and with one service, every result is exactly as before.
import { hasContactDetail } from "../ask.js";
import { serviceKey, type Thing } from "../service-names.js";
import { ToolFailure } from "../broker.js";
import type { AttentionReport } from "../attention-import/index.js";
import { groupsReadWhole, groupsUnread, partsUnread, roomRules, type SundayOperations } from "../operations-capture.js";
import type { OperationsResult } from "../operations-findings/index.js";
import { buildSundayBrief, leadWaiting, leftUnknown, plainKey, readShort, roleOfFinding, shownUncertainties, sundayShownCount, type NoneOf, type BriefPerson, type FailedRead, type Finding, type SundayBrief } from "../sunday-brief.js";
import { isOperationsRead, LIVE_CHECK_VALID_MS, type SundayCapture, type SundayRules } from "../sunday-capture.js";
import { BACKGROUND_LINE, backgroundChecksOn, forModels, joinLines, kidsCountsUnknown, type CountedLine } from "../kids-rules.js";
import { READS, SYSTEMS, type CapturePart, type SystemId } from "../church-systems/types.js";
import { applyDecisions, type DecidedItem, type DecisionChoice, type SundayDecision } from "../sunday-decisions.js";
import { HARNESS_LIMITS, NATIVE_TOOL_ALLOWLIST, type Completeness, type ToolEnvelope, type ToolName, type ToolSpec } from "./contract.js";
import { envelopeProblems, isIsoTime, sentenceFits, TOOL_SPEC_LIST } from "./fixed.js";
import { HarnessSession, kindOf, YOUR_NAME, type LabelKind } from "./session.js";

/** What the tools read. Built by the app from its last check; names and place names stay on this Mac. */
export interface HarnessData {
  /** The last Sunday check. Only ids, counts and times are read from it; `names` and `labels` stay on this Mac. */
  capture: SundayCapture | null;
  /**
   * With more than one service counted: each one's own check, the first service's included, so what is said of everyone
   * scheduled is of every service's (compose.ts scheduledOn). Local only. Absent: `capture` is the only one.
   */
  captures?: readonly { readonly service: string | null; readonly capture: SundayCapture }[];
  /** buildSundayBrief(capture, rules, …) for the same check. */
  brief: SundayBrief | null;
  /** sundayOperations(capture, rules, …) for the same check; null when it had no Calendar, People or Groups reads. */
  operations: SundayOperations | null;
  /** The leader's Sunday decisions. Only the choice and whether a later check changed something are used, never the typed reason. */
  decisions: readonly SundayDecision[];
  rules: SundayRules;
  /** Today's fictional email and calendar import. Only used beside the fictional example. */
  attention: AttentionReport | null;
  /** What the Planning Center connection was granted. "operations" is Calendar, People and Groups. */
  granted: readonly ("services" | "operations")[];
  mode: "live" | "recording" | "fictional";
  /** A Planning Center connection is saved and usable, so a fresh check can run. */
  connected: boolean;
  /** The native Sunday check (read-only). Resolves to the data for the new check. */
  refresh?: (signal: AbortSignal) => Promise<HarnessData>;
  /**
   * A church on B1 Church or Breeze (core/src/church-systems): the system its check read, named as every Services tool's
   * source in place of Planning Center Services (vocabulary.json sources). Its `capture` then holds no Planning Center
   * read: only who the check named (local only) under the church's placeholder scope, and when it finished; the brief
   * is the system's own. Absent: Planning Center.
   */
  source?: string;
  /**
   * A church on B1 Church or Breeze: the kids teams (B1 Church) or roles (Breeze) its Church rules mark, by the team id its
   * kids findings carry (core church-systems/kids.ts `kidsMarked`), in place of Planning Center's `rules.kidsTeams`, so a
   * kids question answered on this Mac (compose.ts) is about that church's own marks. Local only: no tool reads it, and
   * nothing in it is ever sent. Absent with `source`: none marked. Never read for Planning Center.
   */
  kids?: readonly { readonly team_id: string; readonly name?: string; readonly role?: string }[];
  /**
   * With more than one service watched (owner decision 2026-11-19, desktop services-merge.ts): each team's service, by
   * its own Planning Center name, so an answer written on this Mac says which service a role is in. Local only: no tool
   * reads it, and nothing in it is ever sent. Absent with one service.
   */
  serviceOfTeam?: Readonly<Record<string, string>>;
  /**
   * The Planning Center service types of the checks held for the church in use, a service's that no longer counts included:
   * the only ones these tools may read (host.ts). Absent: the first check's own. Ids only; never sent.
   */
  serviceTypes?: readonly string[];
  /**
   * With more than one service watched (owner request 2026-11-21): every watched service by its own Planning Center name,
   * and whether this check holds it (`read`), so a question naming one sends its [Service N] label instead (ask.ts
   * PrepareOptions `services`). `first` marks the first service, whose check holds the church's follow-ups and its own
   * rooms and group meetings (reviews A round 2 N3, B round 2 N4: never by its place in the list; each other service's own
   * are `alsoOperations`). A read one may carry when it was read,
   * its own reads, failed reads, staleness and what it didn't check, which a task about it says instead of the whole
   * check's (review B, F3, F7 and round 2 N2). One not `read` here because its day has passed may carry `waiting`, the line
   * the pages say of it, for a question naming it (issue 229), and `nothingNewer` once Planning Center has said no next
   * plan is made: it has nothing to read, so it is never an unread one (coveredBy). Local only: a service's name never
   * reaches a model. Absent with one service.
   */
  services?: readonly {
    readonly name: string; readonly read: boolean; readonly first?: boolean; readonly checked_at?: string | null;
    readonly reads?: number; readonly failed?: number; readonly stale?: boolean; readonly not_checked?: readonly string[]; readonly counted?: readonly CountedLine[];
    readonly waiting?: string; readonly nothingNewer?: true;
    /** Read short by more than a repeating blockout (sunday-brief.ts readShort). */
    readonly short?: true;
    /** The reads of it that didn't complete (FailedPart). Absent with `failed` set: not known (coveredBy). */
    readonly failed_parts?: readonly FailedPart[];
    /** An answer of it, or of its people's other schedules, couldn't be read (sunday-brief.ts). */
    readonly answers_unread?: true; readonly weeks_unread?: true;
  }[];
  /**
   * A service watched isn't read yet, and isn't one waiting for a next plan nobody has made: nothing found across the
   * services is then never said as nothing there (issue 229). A task about services it names is about those alone.
   */
  unread?: boolean;
  /**
   * With more than one service watched: each finding's service by its own name, by the finding's id (the merged brief's,
   * desktop services-merge.ts), so a task about one service reads that service's findings only, a check-in or a part of
   * the check that couldn't be verified included. Local only. Absent with one service; then a finding's team says it.
   */
  serviceOfFinding?: Readonly<Record<string, string>>;
  /**
   * The first service's day has passed: `operations` holds the church's follow-ups alone, so its rooms and group meetings
   * are no part of what the others' come to (issue 229).
   */
  followUpsOnly?: boolean;
  /**
   * With more than one service watched (0.7.0): each other watched service's own rooms and group meetings, from its own
   * check (desktop services-merge.ts otherOperations: never the church's follow-ups, which stay in `operations`), by its
   * own name as `services` holds it, and whether it holds its church-local day's rooms (`rooms`; false when an earlier
   * service on the same day does). Rooms are this session's labels and people its person labels, as the first service's
   * are. A task for a service reads that one's own; one with no scope reads every service's once. Local only: a service's
   * name never reaches a model. Absent with one service, which reads exactly as before.
   */
  alsoOperations?: readonly { readonly plan_id?: string; readonly name: string; readonly operations: SundayOperations | null; readonly rooms: boolean }[];
  /**
   * Every name held here for the church in use, a service's that no longer counts included (index.ts `localNames`): what is
   * counted, or is on screen, decides what is answered, never what is masked. Local only.
   */
  masked?: LocalNames;
}
/**
 * Role names; room, follow-up and event names; forms', signups', Check-Ins events' and groups' (`things`); people's names, by id; and the watched services' own, as native is told
 * them: what a question typed here is masked of and checked for before anything is sent (index.ts), whatever the check
 * counts. Local only: it holds names, so it writes itself out as nothing in JSON, and no copy of it carries them.
 */
export class LocalNames {
  readonly #roles: readonly string[];
  readonly #places: readonly LocalPlace[];
  readonly #people: Readonly<Record<string, string>>;
  readonly #services: readonly string[];
  readonly #things: readonly Thing[];
  readonly #asTyped: readonly string[];
  constructor(roles: readonly string[], places: readonly LocalPlace[], people: Readonly<Record<string, string>> = {}, services: readonly string[] = [],
    things: readonly Thing[] = [], asTyped: readonly string[] = []) {
    this.#roles = roles; this.#places = places; this.#people = people; this.#services = services; this.#things = things; this.#asTyped = asTyped;
  }
  get roles(): readonly string[] { return this.#roles; }
  get places(): readonly LocalPlace[] { return this.#places; }
  get people(): Readonly<Record<string, string>> { return this.#people; }
  get services(): readonly string[] { return this.#services; }
  /** The names of forms, signups, Check-Ins events and groups, of every check held. */
  get things(): readonly Thing[] { return this.#things; }
  /** The one service's name, sent as typed where only one is watched: a Check-Ins event called the same is asked about as it is. */
  get asTyped(): readonly string[] { return this.#asTyped; }
  toJSON(): undefined { return undefined; }
}
export interface LocalPlace { readonly kind: "room" | "workflow" | "step" | "event"; readonly id: string; readonly name: string }
/** `day`: for a copy, the day or days its overview says it is of, in the place of the plan's own date (desktop share-check.ts CopyDay). */
export interface HarnessToolsOptions { now?: () => string; day?: string | readonly string[] | null }
/**
 * What only this Mac knows about one of the overview's rows for a part of the check that couldn't be verified
 * (HarnessTools.unverifiedPart), for the answer written here (compose.ts): never in any tool result or request, and never
 * in the copy for other AI apps.
 */
export interface UnverifiedPart {
  /** How many roles, when every reason is a fact about a role as the church system lists it (sunday-brief.ts role_facts); else null. */
  roles: number | null;
  /**
   * Its plain reasons as the service's page shows them, role names included. None when a read of its own service didn't
   * complete or its check is out of date: then the overview row's own counts say it.
   */
  reasons: string[];
  /** Its service by its own name, for an overview of more than one watched service that isn't for that service alone; null otherwise. */
  service: string | null;
}
/**
 * A read that didn't complete: its fixed name alone, or with whose it was where a sentence rests on that alone
 * (sunday-brief.ts FailedRead). Never a name; on this Mac only.
 */
export type FailedPart = string | Pick<FailedRead, "collection" | "team_id" | "confirmed">;
/** The services a task's question names, by their own names (header): its reads are for them only. Empty: every service. */
export type Scope = readonly string[];

// ---- Specs ---------------------------------------------------------------------------------------

/** What the model is offered: fixed/tool-specs.json, the one copy native also reads. No source text ever appears in it. */
export const TOOL_SPECS: Readonly<Record<ToolName, ToolSpec>> = Object.freeze(Object.fromEntries(TOOL_SPEC_LIST.map(s => [s.name, s])) as Record<ToolName, ToolSpec>);
const ALLOWED: ReadonlySet<string> = new Set(NATIVE_TOOL_ALLOWLIST);
export const isToolName = (name: string): name is ToolName => ALLOWED.has(name);
/** Tools that read Calendar, People and Groups: only when the connection was granted them. */
export const OPERATIONS_TOOLS: ReadonlySet<ToolName> = new Set(["rooms.conflicts", "followups.unowned", "groups.clashes"]);
/** Which label family each label parameter takes. */
const LABEL_PARAMS: Record<string, LabelKind> = { role: "role", person: "person" };
/** The lists whose rows each state one fact, by tool. The composer (compose.ts) has a sentence for every row of each. */
export const FACT_LISTS: Readonly<Partial<Record<ToolName, readonly string[]>>> = Object.freeze({
  "sunday.overview": ["findings"],
  "sunday.open_needs": ["needs"],
  "sunday.who_could_help": ["times", "people"],
  "sunday.pending_requests": ["pending", "leads_not_accepted"],
  "sunday.rule_checkins": ["check_ins"],
  "rooms.conflicts": ["rooms"],
  "followups.unowned": ["follow_ups"],
  "groups.clashes": ["clashes"],
  "today.attention": ["items"],
});
/** Fact and draft numbers handed out so far in one task. */
interface Numbering { fact: number; draft: number }
/** Tasks whose numbering is kept; the oldest is forgotten first. */
const KEEP_NUMBERING = 64;
/** Overviews whose rows' own findings are kept (HarnessTools.unverifiedPart); the oldest is forgotten first. */
const KEEP_PARTS = 64;
/** Results whose rows' findings are kept (HarnessTools.findingsOf): a task reads many; the oldest is forgotten first. */
const KEEP_IDS = 256;
/** A tool result by its content, whatever order its keys come back in: the key its rows' findings are kept under. */
const contentKey = (e: Pick<ToolEnvelope, "source" | "check_time" | "payload">): string =>
  JSON.stringify({ source: e.source, check_time: e.check_time, payload: e.payload }, (_k, v: unknown) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : v);

/** Arguments exactly as the spec declares them, and every label one this session issued. Null when they don't fit. */
export function checkArguments(spec: ToolSpec, args: unknown, session: HarnessSession): Record<string, string | number | boolean> | null {
  if (typeof args !== "object" || args === null || Array.isArray(args) || ![Object.prototype, null].includes(Object.getPrototypeOf(args))) return null;
  const entries = Object.entries(args as Record<string, unknown>);
  const { properties, required } = spec.parameters;
  if (entries.some(([k]) => !Object.hasOwn(properties, k)) || required.some(k => !Object.hasOwn(args, k))) return null;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of entries) {
    const p = properties[key]!;
    const ok = p.type === "integer" ? Number.isSafeInteger(value) : typeof value === p.type;
    if (!ok || (p.enum && !p.enum.includes(value as string))) return null;
    const family = LABEL_PARAMS[key];
    if (family && (typeof value !== "string" || kindOf(value) !== family || !session.has(value))) return null;
    out[key] = value as string | number | boolean;
  }
  return out;
}

// ---- Fixed words ------------------------------------------------------------------------------------

/** ISO 8601 to the minute in the church's own zone ("2026-11-22T09:30-05:00"); UTC when the zone is unknown. */
export function localIso(instant: string | null | undefined, zone: string | null | undefined): string | null {
  const date = instant ? new Date(instant) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  if (zone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "longOffset",
      }).formatToParts(date);
      const part = (type: string) => parts.find(p => p.type === type)?.value ?? "";
      const offset = part("timeZoneName").replace(/^GMT/, "");
      return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}${!offset || offset === "+00:00" ? "Z" : offset}`;
    } catch { /* not a zone this runtime knows: UTC below */ }
  }
  return `${date.toISOString().slice(0, 16)}Z`;
}
const NOT_KNOWN = "not known";
const span = (interval: { starts_at: string; ends_at: string } | null | undefined, zone: string | null | undefined) =>
  interval ? { starts_at: localIso(interval.starts_at, zone) ?? NOT_KNOWN, ends_at: localIso(interval.ends_at, zone) ?? NOT_KNOWN } : NOT_KNOWN;
/** A check time exactly as an ISO 8601 instant (review N2): anything else is unverified, never passed along. */
const STRICT_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/u;
function checkTime(value: string | null | undefined): string {
  const ms = typeof value === "string" && STRICT_INSTANT.test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(ms)) throw new ToolFailure("unverified");
  return new Date(ms).toISOString().replace(/\.000Z$/u, "Z");
}

// Coverage reasons (core/src/coverage.ts) as fixed words, the same mapping as Ask's one-letter codes.
const REASONS: [RegExp, string][] = [
  [/^Recorded team membership/, "on the team with no overlap found"],
  [/^Possible conflict: source records an unanswered sent request\./, "an unanswered request elsewhere at this time"],
  [/^Possible conflict: unconfirmed scheduling record; invitation not sent\./, "penciled in elsewhere, request not sent"],
  [/^Possible conflict: unconfirmed scheduling record; sending couldn't be verified\./, "pending elsewhere at this time"],
  [/^Confirmed overlapping serving assignment\./, "confirmed elsewhere at this time"],
  [/^Recorded overlapping blockout\./, "a blockout covers this time"],
  [/^Blockout(?:s| times) couldn't be verified\./, "a blockout couldn't be checked"],
  [/^(?:Serving assignments|Duplicate serving assignment identities|Serving response or time semantics|Serving times) couldn't be verified\./, "other schedules couldn't be read"],
  [/ excludes this suggestion\.$/, "records say not on the team, not eligible or not available"],
  [/ couldn't be verified\.$/, "a detail couldn't be verified"],
];
const reasonWords = (reasons: readonly string[]) => [...new Set(reasons.map(r => REASONS.find(([re]) => re.test(r))?.[1] ?? "a reason Ozzie can't describe"))];
/** What the check found for a person on a role's team, least cautious first (review B-S2: merging keeps the most cautious). */
const STATUS = ["no overlap found", "availability needs confirmation", "possible conflict", "left out"] as const;
type Status = (typeof STATUS)[number];
const cautious = (a: Status, b: Status): Status => STATUS.indexOf(a) >= STATUS.indexOf(b) ? a : b;
/** Background checks never reach these tools (forModels, review M2/M3): there is no word for one here. */
const KIND: Record<Exclude<Finding["kind"], "background-check">, string> = {
  "needs-people": "needs people", "lead-missing": "no scheduled lead", "lead-unverified": "lead couldn't be confirmed",
  pending: "pending", streak: "check-in suggested", "worth-a-look": "part of the check couldn't be verified",
  "too-few-confirmed": "fewer confirmed than the church rules ask", blockout: "scheduled with a blockout at this time",
};
/** A finding's kind in fixed words. A background check never gets here (forModels); if one did, the tool fails closed. */
/** A finding's own: a lead who is scheduled and hasn't accepted isn't "no scheduled lead" (Codex review 14, #9). */
const findingWord = (f: Finding): string => kindWord(leadWaiting(f) ? "lead-unverified" : f.kind);
const kindWord = (kind: Finding["kind"]): string => {
  if (kind === "background-check") throw new ToolFailure("denied");
  return KIND[kind];
};
/** Said in the overview whenever the background-check rule is on, whatever it found: those findings stay on this Mac. */
const KEPT_ON_THIS_MAC = "some findings are shown only in Ozzie on this Mac";
const CHOICE: Record<DecisionChoice, string> = {
  "covered-outside": "covered outside Planning Center", "not-needed": "not needed this Sunday", "lead-expected": "no scheduled lead expected",
};
/**
 * The overview's kinds for rooms, follow-ups and group meetings: words vocabulary.json already holds (shared with native
 * and ozzie.church), so these rows change nothing either checks. compose.ts says each in the Sunday page's words.
 */
export const OVERVIEW_ROOM = "room use needs review";
export const OVERVIEW_FOLLOW_UP = "needs an owner";
export const OVERVIEW_UNCONFIRMED = "a detail couldn't be verified";
export const OVERVIEW_GROUP = "group meets while serving";
const CALENDAR = "Planning Center Calendar", PEOPLE = "Planning Center People", GROUPS = "Planning Center Groups";
/** Which Planning Center product each Calendar, People and Groups read of a check is from. */
const READ_SOURCES: readonly [RegExp, string][] = [[/^calendar_/u, CALENDAR], [/^people_workflow/u, PEOPLE], [/^groups_/u, GROUPS]];
/** Where the overview's room, follow-up and group-meeting rows come from (HarnessTools.rowSources). */
export interface RowSources {
  /** The operations check's own read time. */
  check_time: string;
  /** Each source's completeness, by its own reads in the check. */
  completeness: Readonly<Record<string, Completeness>>;
  /** The sources of the row for room or follow-up details that couldn't be confirmed. */
  unconfirmed: readonly string[];
}
/** Uncertainty codes about a room's bookings or rule, and about a follow-up's card (operations-findings). */
const ROOM_CODES: ReadonlySet<string> = new Set(["unknown-rule", "unknown-booking", "unknown-resolution"]);
const CARD_CODES: ReadonlySet<string> = new Set(["unknown-card", "snooze-recheck"]);
/**
 * Where the overview's one row for room or follow-up details that couldn't be confirmed comes from: Calendar for a
 * room's, People for a follow-up's, by the part each open question is about (its checked scope, else its code). One
 * about neither names the parts the check read, as the Sunday page's own card does (sunday-page.tsx OpsWhy).
 */
export function unconfirmedSources(result: OperationsResult | null): string[] {
  const parts = new Map((result?.checked_scopes ?? []).map(e => [e.scope_id, e.target.kind]));
  const found = new Set<string>();
  for (const u of shownUncertainties(result)) {
    const part = (u.scope_id ? parts.get(u.scope_id) : undefined) ?? (ROOM_CODES.has(u.code) ? "room" : CARD_CODES.has(u.code) ? "step" : undefined);
    for (const p of part ? [part] : parts.size ? parts.values() : ["room", "step"]) found.add(p);
  }
  return [...(found.has("room") ? [CALENDAR] : []), ...(found.has("step") ? [PEOPLE] : [])];
}
const UNDESCRIBED = "a part of the check Ozzie can't describe";
/** What wasn't checked, for another service whose check read no Calendar, People or Groups at all (made before those reads). */
const OTHER_UNREAD = "Room bookings and group meetings weren't part of this check.";
/** What wasn't checked, for another service whose day's room bookings another service on that day shows (desktop roomsHolders). */
const ROOMS_ELSEWHERE = "Room bookings for this service are shown in another service.";
/** A role in a church system that ties no team to its roles (Breeze): no one is listed for it (vocabulary.json values). */
export const NO_TEAM = "no team is tied to roles in this church system";
const AGES = "confirmed people counted; ages not checked";
const byLabel = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
const byId = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/** What was read of the services a question covers (coveredBy). */
export interface Covered {
  /** One of them is watched and not read, and isn't waiting for a next plan nobody has made. */
  unread: boolean;
  reads: number; failed: number; stale: boolean;
  /** Read short by more than a repeating blockout (sunday-brief.ts readShort). */
  short: boolean;
  answers_unread?: true; weeks_unread?: true;
  /** What wasn't checked of them, and when the oldest of them was read. */
  not_checked: readonly string[]; checked_at: string | null;
  /** The reads of them that didn't complete, by part (partsOf); null where a check didn't say, so any one counts against all. */
  parts: ReadonlySet<string> | null;
  /** Those lines of `not_checked` that count people, with whom (kids-rules.ts CountedLine). */
  counted: readonly CountedLine[];
}
/** A part of a check that a "none" can rest on, by Planning Center's read names; another system's read words come to these. */
export type ReadPart = "plan" | "plan_times" | "needed_positions" | "team_members" | "team_position_assignments" | "team_leaders" | "person_blockouts" | "person_schedules";
const PC_READS: ReadonlySet<string> = new Set<ReadPart>(["plan", "plan_times", "needed_positions", "team_members", "team_position_assignments", "team_leaders", "person_blockouts", "person_schedules"]);
/** Without its service or its roles, another system's check holds no role, answer or opening to say anything from. */
const WHOLE: readonly ReadPart[] = ["plan", "plan_times", "needed_positions", "team_members"];
const SYSTEM_PARTS: Readonly<Record<CapturePart, readonly ReadPart[]>> = {
  church: WHOLE, service: WHOLE, positions: ["needed_positions", "team_members"], assignments: ["team_members"], team_members: ["team_position_assignments"],
  blockouts: ["person_blockouts"], busy: ["person_schedules"], groups: [], events: [], forms: [], people: [],
};
/** The parts behind reads that didn't complete; null for a word this Mac doesn't know, which may be behind anything. */
function partsOf(words: readonly string[]): ReadonlySet<string> | null {
  const out = new Set<string>();
  for (const word of words) {
    if (PC_READS.has(word)) { out.add(word); continue; }
    const system = (Object.keys(READS) as SystemId[]).find(s => Object.hasOwn(READS[s], word));
    if (!system) return null;
    for (const part of READS[system][word]!) for (const p of SYSTEM_PARTS[part]) out.add(p);
  }
  return out;
}
/**
 * What each "none" rests on (Codex review 11, #H5): a role's open need, and that no role still needs people or a lead; that
 * no request is waiting; that no one reached the weeks in a row; that no one else is on a role's team. A read of anything
 * else not completed (blockouts, team leaders) takes none of them away.
 */
export const RESTS_ON = {
  needs: ["plan", "plan_times", "needed_positions", "team_members"],
  answers: ["plan", "team_members"],
  weeks: ["plan", "team_members", "person_schedules"],
  team: ["plan", "team_members", "team_position_assignments"],
} as const satisfies Record<string, readonly ReadPart[]>;
/** Whether something a sentence rests on wasn't read of the services covered: one of them not read, or a read of `rests`. */
export const notRead = (covered: Covered, rests: readonly ReadPart[]): boolean =>
  covered.unread || (covered.parts === null ? covered.failed > 0 : rests.some(p => covered.parts!.has(p)));
/**
 * The watched services a question covers (every one, unscoped; else every one with a name asked about, by its key) and what
 * was read of them: the one answer to it for every tool and sentence (Codex review 11, #H5, #M3, #M5). Counts, lines and
 * times are the covered services' own, never the merged check's; the whole check's unscoped, or where the app didn't give
 * theirs. One not read is one read more that didn't complete and leaves them read short, so nothing is said to be nothing
 * there; one waiting for a next plan nobody has made has nothing to read, so it counts for neither. `teams`: a sentence
 * about these teams alone rests on no other team's list (its `parts`; the counts of reads stay the services' own).
 */
export function coveredBy(data: HarnessData, scope: readonly string[], teams?: ReadonlySet<string>): Covered {
  const keys = new Set(scope.map(serviceKey)), brief = data.brief;
  const mine = (data.services ?? []).filter(s => keys.has(serviceKey(s.name))), read = mine.filter(s => s.read);
  const unread = scope.length ? mine.some(s => !s.read && !s.nothingNewer) : data.unread === true;
  const own = read.length && read.every(s => typeof s.reads === "number" && typeof s.failed === "number") ? read : null;
  const missing = unread ? 1 : 0;
  // (A line that counts people is counted from them all: kids-rules.ts joinLines, Codex review 10, #M2.)
  const lines = read.length && read.every(s => s.not_checked) ? joinLines(read.map(s => ({ not_checked: s.not_checked!, counted: s.counted }))) : brief;
  const entries: readonly FailedPart[] | null = !own ? brief?.sources.failed ?? [] : own.every(s => !s.failed || s.failed_parts) ? own.flatMap(s => s.failed_parts ?? []) : null;
  // Another team's list, or the other schedules of someone who isn't confirmed, is behind nothing said (Codex review 12, #M6, #M7).
  const words = entries && entries.flatMap(e => typeof e === "string" ? [e]
    : e.confirmed === false || (teams && e.team_id !== undefined && !teams.has(e.team_id)) ? [] : [e.collection]);
  return {
    unread, parts: words && partsOf(words),
    reads: (own ? own.reduce((n, s) => n + s.reads!, 0) : brief?.sources.reads ?? 0) + missing,
    failed: (own ? own.reduce((n, s) => n + s.failed!, 0) : brief?.sources.failed.length ?? 0) + missing,
    stale: own ? own.some(s => s.stale === true) : !!brief?.stale,
    short: unread || (scope.length && data.services ? read.some(s => s.short === true) : Boolean(brief && readShort(brief))),
    ...((own ? own.some(s => s.answers_unread) : brief?.answers_unread) ? { answers_unread: true as const } : {}),
    ...((own ? own.some(s => s.weeks_unread) : brief?.weeks_unread) ? { weeks_unread: true as const } : {}),
    not_checked: lines?.not_checked ?? [], counted: lines?.counted ?? [],
    checked_at: read.length && read.every(s => typeof s.checked_at === "string") ? earliestOf(read.map(s => s.checked_at!)) : brief?.checked_at ?? null,
  };
}
/** The plan of the first service's own check, by whose it is: the one no other service's part carries, never whichever is held first (its own may be gone; Codex review 26, #2). */
export const firstPlanOf = ({ captures, capture, alsoOperations }: HarnessData): string | undefined =>
  (captures ? captures.find(c => !alsoOperations?.some(o => o.plan_id === c.capture.plan_id))?.capture : capture)?.plan_id;
/** Which group meetings of one service's part an answer keeps (compose.ts kidsAnswer). */
type KeepMeeting = (meeting: SundayOperations["group_meetings"][number], part: { first: boolean; plan_id?: string }) => boolean;
/** One service's rooms and group meetings as a task reads them (HarnessTools #opsParts). */
interface OpsPart { ops: SundayOperations | null; first: boolean; rooms: boolean }
const earliestOf = (times: readonly (string | null)[]) => times.filter((t): t is string => typeof t === "string").sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
/**
 * Several services' rooms and group meetings as one check, for the tools that read them as one (rooms.conflicts,
 * groups.clashes): every finding, open question and meeting of each, every line once, the earliest read time, out of date
 * when any is, and "nothing found" for rooms only when every service holding its day's rooms found none in a full read. A
 * part whose check read none of them, or whose service isn't read, is said as not checked, so nothing found is never said
 * for it too. One part alone: its own check, as it is. None held: null.
 */
function joinOps(parts: readonly OpsPart[]): SundayOperations | null {
  const held = parts.filter((p): p is OpsPart & { ops: SundayOperations } => p.ops !== null);
  if (parts.length === 1 && held.length === 1) return held[0]!.ops;
  if (!held.length) return null;
  const results = held.flatMap(p => p.ops.result ? [p.ops.result] : []);
  const findings = results.flatMap(r => r.findings), uncertainties = results.flatMap(r => r.uncertainties);
  const first = held.find(p => p.first)?.ops;
  const roomsClear = parts.some(p => p.rooms) && parts.filter(p => p.rooms).every(p => p.ops?.clear.includes("rooms"));
  const hidden = held.flatMap(p => p.ops.hidden ?? []);
  return {
    result: results.length ? { ...(results.find(r => r.binding) ?? results[0]!), findings, uncertainties,
      status: uncertainties.length ? "unverified" : findings.length ? "findings" : "checked-scope-clear",
      unchecked_scope_ids: results.flatMap(r => r.unchecked_scope_ids), checked_scopes: results.flatMap(r => r.checked_scopes) } : null,
    labels: Object.assign({}, ...held.map(p => p.ops.labels)) as Record<string, string>,
    group_meetings: held.flatMap(p => p.ops.group_meetings),
    ...joinLines([...held.map(p => p.ops), { not_checked: held.length < parts.length ? [OTHER_UNREAD] : [] }]),
    stale: held.some(p => p.ops.stale),
    clear: [...(roomsClear ? ["rooms" as const] : []), ...(first?.clear.includes("follow-ups") ? ["follow-ups" as const] : [])],
    checked_at: earliestOf(held.map(p => p.ops.checked_at)),
    ...(hidden.length ? { hidden } : {}),
  };
}

// ---- Running ----------------------------------------------------------------------------------------

interface Result {
  completeness: Completeness; check_time: string; source: string; payload: Record<string, unknown>; list?: string;
  /** The overview's: what this Mac knows about each of its Services rows, by place (unverifiedPart). Never sealed into the result. */
  parts?: readonly (UnverifiedPart | null)[];
  /** Who could help's: the role has no volunteer group (noGroup). Never sealed into the result. */
  noGroup?: boolean;
  /** The findings each row of one of its lists is about, by place (findingsOf). Never sealed into the result. */
  ids?: { list: string; rows: readonly (readonly string[])[] };
}
interface Listed { id: string; person: string; status: Status; reasons?: string[] }
const SERVICES = "Planning Center Services";

export class HarnessTools {
  #data: HarnessData;
  readonly session: HarnessSession;
  readonly #now: () => string;
  readonly #day: string | readonly string[] | null;
  readonly #numbering = new Map<string, Numbering>();
  /** Each overview given out (by contentKey): what this Mac knows about its rows, by place. On this Mac only. */
  readonly #parts = new Map<string, readonly (UnverifiedPart | null)[]>();
  /** Each who-could-help result given out (by contentKey) for a role with no volunteer group (noGroup). On this Mac only. */
  readonly #noGroup = new Set<string>();
  /** Each result given out (by contentKey): the findings behind its rows, by each row's fact (findingsOf). On this Mac only. */
  readonly #ids = new Map<string, ReadonlyMap<unknown, readonly string[]>>();
  constructor(data: HarnessData, session: HarnessSession = new HarnessSession(), options: HarnessToolsOptions = {}) {
    this.#data = data;
    this.session = session;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#day = options.day ?? null;
  }
  get data(): HarnessData { return this.#data; }
  /** The app's newest check (after its own refresh, or a person opening another Sunday). */
  // What was remembered of roles with no volunteer group (#noGroup) is kept: its keys hold the source and the check's
  // time, so a new check never matches an old one, and this runs every second while the app is open (the clock is part
  // of the data), long before an answer is put together.
  update(data: HarnessData): void { this.#data = data; }

  /**
   * Runs one tool for a task (`task`: its id, so fact ids are unique within it). Throws ToolFailure: "denied" for an
   * unknown tool or arguments that don't fit, "unverified" when there's nothing to read. `all`: nothing left out for length,
   * for an answer written on this Mac (compose.ts reader), which would leave an open role unsaid; never for a model.
   */
  async run(name: string, args: Record<string, unknown>, signal: AbortSignal, task = "", scope: Scope = [], all = false): Promise<ToolEnvelope> {
    if (!isToolName(name)) throw new ToolFailure("denied");
    const checked = checkArguments(TOOL_SPECS[name], args, this.session);
    if (!checked) throw new ToolFailure("denied");
    if (signal.aborted) throw new ToolFailure("unverified");
    let result: Result;
    if (name === "planning_center.refresh") result = await this.#refresh(signal);
    else result = this.#read(name, checked, scope);
    // (In the form it is given in before it is measured, a copy's days too: fit.)
    if (name === "sunday.overview" && this.#day) result = { ...result, payload: { ...result.payload, sunday: this.#day } };
    const whole = numbered(name, result, this.#numberingFor(task));
    const out = all ? whole : fit(name, whole);
    const envelope = this.#seal(name, out);
    if (out.parts) {
      this.#parts.delete(contentKey(envelope));
      this.#parts.set(contentKey(envelope), out.parts);
      for (const old of this.#parts.keys()) { if (this.#parts.size <= KEEP_PARTS) break; this.#parts.delete(old); }
    }
    // (Matched to their facts before anything was left out for length: the overview drops rows from the middle.)
    if (whole.ids) {
      const key = contentKey(envelope), ids = whole.ids, rows = whole.payload[ids.list] as Record<string, unknown>[] | undefined ?? [];
      this.#ids.delete(key);
      this.#ids.set(key, new Map(rows.flatMap((r, i) => ids.rows[i] ? [[r["fact"], ids.rows[i]!] as const] : [])));
      for (const old of this.#ids.keys()) { if (this.#ids.size <= KEEP_IDS) break; this.#ids.delete(old); }
    }
    if (out.noGroup) {
      this.#noGroup.delete(contentKey(envelope));
      this.#noGroup.add(contentKey(envelope));
      for (const old of this.#noGroup) { if (this.#noGroup.size <= KEEP_PARTS) break; this.#noGroup.delete(old); }
    }
    return envelope;
  }
  #numberingFor(task: string): Numbering {
    let n = this.#numbering.get(task);
    if (!n) {
      n = { fact: 0, draft: 0 };
      this.#numbering.set(task, n);
      for (const old of this.#numbering.keys()) { if (this.#numbering.size <= KEEP_NUMBERING) break; this.#numbering.delete(old); }
    }
    return n;
  }

  /**
   * Whether every service a task names is still among those read. One whose day passed while its question ran isn't: its
   * findings are gone, and the reads left are another service's, so nothing found of it would be no answer (Codex review
   * 6, H4). Only while the app says which services it holds (`services`, or none of several now).
   */
  holds(scope: Scope): boolean {
    const held = new Set((this.#data.services ?? []).flatMap(s => s.read ? [serviceKey(s.name)] : []));
    return scope.every(s => held.has(serviceKey(s)));
  }
  #read(name: Exclude<ToolName, "planning_center.refresh">, args: Record<string, string | number | boolean>, scope: Scope): Result {
    if (!this.holds(scope)) throw new ToolFailure("unverified");
    switch (name) {
      case "sunday.overview": return this.#overview(scope);
      case "sunday.open_needs": return this.#openNeeds(scope);
      case "sunday.who_could_help": return this.#whoCouldHelp(String(args["role"]), scope);
      case "sunday.pending_requests": return this.#pending(scope);
      case "sunday.rule_checkins": return this.#checkins(scope);
      case "sunday.not_checked": return this.#notChecked(scope);
      case "rooms.conflicts": return this.#rooms(scope);
      case "followups.unowned": return this.#followUps();
      case "groups.clashes": return this.#groups(scope);
      case "today.attention": return this.#attention();
      case "rules.current": return this.#rules();
      case "drafts.prepare_note": return this.#draft(String(args["person"]), String(args["role"]), scope);
    }
  }

  /** The fail-closed last look at what leaves this function (header): the closed grammar, this session's labels, no contact detail. */
  #seal(tool: ToolName, r: Result): ToolEnvelope {
    const envelope: ToolEnvelope = { tool, source: r.source, check_time: r.check_time, completeness: r.completeness, payload: r.payload };
    if (envelopeProblems(envelope, label => this.session.has(label)).length) throw new ToolFailure("unverified");
    const text = stringsOf(envelope).join("\n");
    if (hasContactDetail(text) || hasContactDetail(text.normalize("NFKC"))) throw new ToolFailure("unverified");
    return envelope;
  }

  // -- shared views of the check --

  #services(): { brief: SundayBrief; capture: SundayCapture; org: string; zone: string | null } {
    const { brief, capture } = this.#data;
    if (!brief || !capture || !brief.checked_at) throw new ToolFailure("unverified");
    // Every tool reads the brief as models may see it: background checks stay on this Mac (review M2/M3).
    return { brief: forModels(brief), capture, org: capture.organization, zone: brief.time_zone };
  }
  /** `own`: the brief's own staleness, or a scope's services' (coveredBy). */
  #stale(checkedAt: string | null, own: boolean = !!this.#data.brief?.stale): boolean {
    const { mode } = this.#data;
    if (mode === "recording") return true;
    if (mode !== "live") return false;
    return own || (checkedAt !== null && Date.parse(this.#now()) > Date.parse(checkedAt) + LIVE_CHECK_VALID_MS);
  }
  #servicesResult(payload: Record<string, unknown>, list?: string, scope: Scope = [], parts?: readonly (UnverifiedPart | null)[], noGroup = false): Result {
    this.#services();
    // For a scope, its services' own reads and read time, never another service's (coveredBy).
    const own = coveredBy(this.#data, scope), at = own.checked_at;
    // (An overview or list of needs that leaves out a role whose need isn't known isn't all of them; Codex review 6, M5.)
    const unknown = (list === "findings" || list === "needs") && !this.#other && this.needsUnknown(scope).length > 0;
    const completeness: Completeness = this.#stale(at, own.stale) ? "stale" : own.failed || unknown ? "partial" : "complete";
    return { source: this.#data.source ?? SERVICES, check_time: checkTime(at), completeness, payload, ...(list ? { list } : {}), ...(parts ? { parts } : {}), ...(noGroup ? { noGroup } : {}) };
  }
  /**
   * Whether the first service's rooms, group meetings and the church's follow-ups go with a scope: always unscoped, and for
   * the first service (its page shows them).
   */
  opsInScope(scope: Scope): boolean {
    const first = this.#data.services?.find(s => s.first === true)?.name;
    return !scope.length || (first !== undefined && scope.some(s => serviceKey(s) === serviceKey(first)));
  }
  /** Whether any service's rooms or group meetings go with a scope: the first service's (opsInScope), or another named one's own. */
  roomsInScope(scope: Scope): boolean {
    return this.opsInScope(scope) || this.#opsParts(scope).some(p => !p.first);
  }
  /** Whether a check a scope reads set out to read rooms or follow-ups and couldn't read them whole (operations-capture partsUnread). */
  opsUnread(scope: Scope): boolean {
    const mine = [...(this.opsInScope(scope) ? [this.#data.operations] : []), ...this.#opsParts(scope).filter(p => !p.first).map(p => p.ops)];
    return !this.#other && mine.some(o => partsUnread(o).length > 0);
  }
  /**
   * The rooms, follow-ups and group meetings a check a scope reads set out to read and couldn't read whole, by their
   * source: what "found nothing that needs a decision or is worth a look" couldn't have found it in (Codex review 8, #4).
   * `teams`: the group meetings of whoever serves on these, while they do, alone count (Codex reviews 24, #6, and 27, #1).
   */
  unreadSources(scope: Scope = [], teams?: ReadonlySet<string>): { source: string; completeness: Completeness }[] {
    if (this.#other) return [];
    const { operations, followUpsOnly } = this.#data;
    const parts = [...(this.opsInScope(scope) ? [{ ops: operations, first: true }] : []), ...this.#opsParts(scope).filter(p => !p.first)];
    const out = new Map<string, Completeness>();
    for (const { ops, first } of parts) {
      // A first service whose day has passed counts for the church's follow-ups alone (followUpsOnly).
      const own = !(first && followUpsOnly), unread = partsUnread(ops);
      for (const [source, gone] of [[CALENDAR, own && unread.includes("rooms")], [PEOPLE, unread.includes("follow-ups")], [GROUPS, own && groupsUnread(ops, teams)]] as const) {
        if (gone) out.set(source, ops?.stale ? "stale" : "partial");
      }
    }
    return [...out].map(([source, completeness]) => ({ source, completeness }));
  }
  /**
   * These tools over the check of each service asked about, as if only that one were watched, so what is said of a team at
   * one rests on nothing of another (compose.ts kidsAnswer; Codex review 25, #2, #3). With one service, these tools.
   */
  alone(scope: Scope = []): readonly HarnessTools[] {
    const { captures, services: _s, serviceOfTeam: _t, serviceOfFinding: _f, alsoOperations, unread: _u, followUpsOnly, operations, ...rest } = this.#data;
    void _s; void _t; void _f; void _u;
    const keys = new Set(scope.map(serviceKey)), now = this.#now, first = firstPlanOf(this.#data);
    return !captures ? [this] : captures.flatMap(({ service, capture }) => scope.length && !(service && keys.has(serviceKey(service))) ? [] : [new HarnessTools({
      ...rest, capture, brief: buildSundayBrief(capture, rest.rules, rest.mode === "fictional" ? capture.completed_at : now(), rest.mode === "fictional"),
      operations: capture.plan_id === first ? followUpsOnly ? null : operations : alsoOperations?.find(o => o.plan_id === capture.plan_id)?.operations ?? null }, this.session, { now })]);
  }
  /** Whether the list of a finding's team was read, by its own service's check (by its plan, where held: another service may share its name). */
  teamRead(f: Finding, scope: Scope = []): boolean {
    const each = this.alone(), at = this.serviceOf(f), first = firstPlanOf(this.#data);
    const own = each.find(p => f.id.startsWith(`${p.data.capture?.plan_id}:`)) ?? each.find(p => p.data.capture?.plan_id === first);
    return !!own && !notRead(coveredBy(own.data, own !== this ? [] : at ? [at] : scope, new Set([f.position!.team_id])), RESTS_ON.team);
  }
  /** The group meetings at a serving time, of the services asked about, for an answer written on this Mac (compose.ts kidsAnswer). */
  groupMeetings(scope: Scope = [], keep: KeepMeeting = () => true): SundayOperations["group_meetings"] {
    return this.#other ? [] : this.#toolParts(scope).flatMap(p => (p.ops?.group_meetings ?? []).filter(m => keep(m, p)));
  }
  /** The rows groups.clashes gives of these meetings, every one, whatever that copy left out for length: for this Mac only. */
  clashRows(meetings: SundayOperations["group_meetings"], scope: Scope = []): Record<string, unknown>[] {
    return this.#clashRows(meetings, this.#operations("Planning Center Groups", this.#toolOps(scope), scope).zone);
  }
  #clashRows(meetings: SundayOperations["group_meetings"], zone: string | null) {
    return [...meetings].sort((a, b) => byId(a.person_id, b.person_id))
      .map(m => ({ person: this.#person(m.person_id), ...this.#meeting(m, zone), label: "Worth a look" }))
      .sort((a, b) => byLabel(a.person, b.person));
  }
  /**
   * What the rooms, follow-ups and group meetings checks of the services asked about found and Church rules set aside: the
   * Services page counts these with its findings, so a set-aside notice does too (Codex review 9, #M4).
   */
  operationsAside(scope: Scope = []): NonNullable<SundayOperations["hidden"]> {
    return this.#asideParts(scope).flatMap(p => p.ops?.hidden ?? []);
  }
  /** What needs a decision as the Services page counts it, `items` with every such overlap and follow-up, an out-of-date check's too. */
  toDecide(items: DecidedItem[], scope: Scope): number {
    return this.#shown(items, scope, "decisions");
  }
  /** What is worth a look, counted the same way. */
  toLook(items: DecidedItem[], scope: Scope): number {
    return this.#shown(items, scope, "looks");
  }
  #shown(items: DecidedItem[], scope: Scope, of: "decisions" | "looks"): number {
    return this.#opsParts(scope).reduce((n, { ops }) => n + sundayShownCount({ items: [], history: [] }, ops && { ...ops, stale: false })[of], sundayShownCount({ items, history: [] }, null)[of]);
  }
  /** The group meetings among those, for an answer written on this Mac (compose.ts kidsAnswer). */
  meetingsAside(scope: Scope = [], keep: KeepMeeting = () => true): SundayOperations["group_meetings"] {
    return this.#asideParts(scope).flatMap(p => (p.ops?.meetings_aside ?? []).filter(m => keep(m, p)));
  }
  #asideParts(scope: Scope): OpsPart[] {
    if (this.#other) return [];
    return [...(this.opsInScope(scope) ? [{ ops: this.#data.operations, first: true, rooms: true }] : []), ...this.#opsParts(scope).filter(p => !p.first)];
  }
  /**
   * Each service's rooms and group meetings a task reads, in order: the first service's (with the church's follow-ups) when
   * the scope names it or there is none, then each other service the scope names (every one with no scope), with its own.
   */
  #opsParts(scope: Scope): OpsPart[] {
    const keys = new Set(scope.map(serviceKey));
    const also = (this.#data.alsoOperations ?? []).filter(s => !scope.length || keys.has(serviceKey(s.name)));
    return [...(this.opsInScope(scope) ? [{ ops: this.#data.operations, first: true, rooms: true }] : []), ...also.map(s => ({ ops: s.operations, first: false, rooms: s.rooms, ...(s.plan_id ? { plan_id: s.plan_id } : {}) }))];
  }
  /**
   * What rooms.conflicts and groups.clashes read: the first service's check whatever the scope, as always, while no other
   * service's own are given; with them (alsoOperations), the services the scope names, every one with no scope, as one.
   */
  #toolOps(scope: Scope): SundayOperations | null {
    const { alsoOperations, followUpsOnly, operations } = this.#data;
    if (!alsoOperations?.length && !followUpsOnly && !coveredBy(this.#data, scope).unread) return operations;
    return joinOps(this.#toolParts(scope));
  }
  #toolParts(scope: Scope): OpsPart[] {
    const { alsoOperations, followUpsOnly, operations } = this.#data;
    const missing = coveredBy(this.#data, scope).unread;
    if (!alsoOperations?.length && !followUpsOnly && !missing) return [{ ops: operations, first: true, rooms: true }];
    // The church's follow-ups are no service's rooms or group meetings; a service not read yet may hold some of its own.
    return [...this.#opsParts(scope).filter(p => !(p.first && followUpsOnly)), ...(missing ? [{ ops: null, first: false, rooms: true }] : [])];
  }
  /** A church on B1 Church or Breeze: no team leaders, no Planning Center counts, no lead, room or kids rules of Planning Center's. */
  get #other(): boolean { return this.#data.source !== undefined; }
  /**
   * A church system that ties no team to its roles (Breeze), by what it is: an open role there lists no one (NO_TEAM). A
   * B1 Church role with no volunteer group lists no one either (issue 54), but B1 does tie teams to roles, and the fixed
   * words have none for that role: it is said as before, an empty list, never as a system with no teams.
   */
  get #teamless(): boolean { return Object.values(SYSTEMS).find(s => s.name === this.#data.source)?.teamMembers === false; }
  /** Whether a request was sent: B1 Church says; Breeze doesn't, so it is "not known" rather than "not sent". */
  #request(f: Finding): string {
    return f.notification === "sent" ? "request sent, no answer yet" : f.notification === "unsent" || !this.#other ? "request not sent yet" : NOT_KNOWN;
  }
  #person(id: string | undefined): string { return id ? this.session.person(this.#services().org, id) : NOT_KNOWN; }
  /** A position's label: by name, or by (team, name) when another team of this plan has a position of the same name (B-S2). */
  #roleOf(name: string | undefined, team?: string): string {
    const n = name?.trim();
    if (!n) return NOT_KNOWN;
    if (team === undefined) return this.session.role(n);
    // (A lead's position is its team's as much as any other, though the check lists it only by its lead: Codex review 14, #6.)
    // (So is a kids team named by its roles: two of them are two teams to whoever counts labels; Codex review 17, #6.)
    const teams = new Set([...(this.#data.brief?.positions ?? []).filter(p => p.name.trim() === n), ...(this.#data.brief?.leads ?? []).filter(l => l.role.trim() === n),
      ...(this.#data.brief?.findings ?? []).flatMap(f => f.kind === "too-few-confirmed" && f.position?.name.trim() === n ? [f.position] : [])].map(p => p.team_id));
    return teams.size > 1 ? this.session.role(n, team) : this.session.role(n);
  }
  /** For a team with no lead at more than one time: its lead's own role, one label however many rows, so it is counted once (Codex review 17, #6). */
  #leadRole(f: Finding, among: readonly Finding[]): Record<string, unknown> {
    const lead = (x: Finding) => x.kind === "lead-missing" || x.kind === "lead-unverified", team = f.position?.team_id;
    const role = this.#data.brief?.leads?.find(l => l.team_id === team)?.role;
    return role && among.filter(x => lead(x) && x.position?.team_id === team).length > 1 ? { lead_role: this.#roleOf(role, team) } : {};
  }
  #waiting(f: Finding) { return { scheduled_to_lead_not_accepted: [...new Set(f.pending_leads ?? [])].sort(byId).map(id => this.#person(id)) }; }
  #role(f: Pick<Finding, "position">): string { return this.#roleOf(f.position?.name, f.position?.team_id); }
  /** A finding's service by its own name (HarnessData `serviceOfFinding`, else its team's), or null when that isn't known. */
  serviceOf(f: Finding): string | null {
    const { serviceOfFinding: byId, serviceOfTeam: teams } = this.#data;
    if (byId && Object.hasOwn(byId, f.id)) return byId[f.id]?.trim() || null;
    const team = f.position?.team_id ?? f.serving?.[0]?.team_id;
    return team !== undefined && teams && Object.hasOwn(teams, team) ? teams[team]?.trim() || null : null;
  }
  /**
   * What a finding is about, the same from one check to the next, so an answer knows what it already said (findingsOf).
   * Never its id, which numbers a Planning Center position by its place in a list (Codex review 13, #M7).
   */
  openingOf(f: Finding): string {
    // A lead is the team's, whatever position of it its finding sits on; anything else is its role at its time. A position's
    // id is the system's own on B1 Church and Breeze, and only its place in a list on Planning Center.
    return JSON.stringify([f.kind, f.key, ...(f.kind === "lead-missing" || f.kind === "lead-unverified" ? []
      : [f.position?.name ?? null, f.position?.interval?.starts_at ?? null, this.#other ? f.position?.id ?? null : null])]);
  }
  /** The positions, of the services a scope names, whose need the check couldn't tell: never said to need no one. */
  needsUnknown(scope: Scope): SundayBrief["positions"] {
    const teams = this.#data.serviceOfTeam;
    return this.#services().brief.positions.filter(p => p.remaining === null && (!scope.length || !teams || !Object.hasOwn(teams, p.team_id)
      || scope.some(s => serviceKey(s) === serviceKey(teams[p.team_id]!))));
  }
  /** Whether a finding is one of the services a scoped task reads (header); every finding when unscoped. */
  inScope(f: Finding, scope: Scope): boolean {
    if (!scope.length) return true;
    const own = this.serviceOf(f);
    return own !== null && scope.some(s => serviceKey(s) === serviceKey(own));
  }
  /**
   * On this Mac only (UnverifiedPart): what one of an overview's rows for a part of the check that couldn't be verified is
   * about, as this Mac knew it when that overview was given out (kept by the result's content, the row by its numbered
   * place, rowAt), so the answer written here says it in the service page's words instead of a count of reads that may
   * be none (0.5.7), and never another check's or another service's reasons. Null for a result this Mac didn't give out
   * here (another session, a copy). Nothing new is read, and what each tool returns stays exactly as it was.
   */
  unverifiedPart(envelope: ToolEnvelope, row: Record<string, unknown>): UnverifiedPart | null {
    if (envelope.tool !== "sunday.overview" || row["kind"] !== KIND["worth-a-look"]) return null;
    const number = (id: unknown) => typeof id === "string" && /^f[1-9]\d*$/u.test(id) ? Number(id.slice(1)) : NaN;
    const index = number(row["fact"]) - number((envelope.payload as Record<string, unknown> | null)?.["fact"]) - 1;
    const part = Number.isSafeInteger(index) && index >= 0 ? this.#parts.get(contentKey(envelope))?.[index] : undefined;
    return part ? { ...part, reasons: [...part.reasons] } : null;
  }
  /**
   * On this Mac only: whether a who-could-help result this Mac gave out here is for a role with no volunteer group, on a
   * system that ties teams to roles (B1 Church, issue 54; review M2), so the answer written here says what its Services
   * card says instead of "the check listed 0 people" on a team there isn't. The fixed words have none for it, so the
   * result itself is the empty list it always was. False for a result this Mac didn't give out here (another session, a
   * copy). Nothing new is read, and what each tool returns stays exactly as it was.
   */
  noGroup(envelope: ToolEnvelope): boolean {
    return envelope.tool === "sunday.who_could_help" && this.#noGroup.has(contentKey(envelope));
  }
  /**
   * On this Mac only: the findings a row of a result this Mac gave out here is about, by their own ids, so the same
   * finding is known again whatever label or words a tool gives it (Codex review 12, #M9). Null for any other row.
   */
  findingsOf(envelope: ToolEnvelope, row: Record<string, unknown>): readonly string[] | null {
    return this.#ids.get(contentKey(envelope))?.get(row["fact"]) ?? null;
  }
  /** Whether a service a result was for isn't read (coveredBy): every watched one, for a result for no named service. */
  unreadFor(envelope: ToolEnvelope): boolean {
    const { service } = (envelope.payload ?? {}) as Record<string, unknown>;
    const names = [service].flat().flatMap(l => { const t = typeof l === "string" ? this.session.target(l) : undefined; return t?.kind === "service" ? [t.name] : []; });
    return coveredBy(this.#data, names).unread;
  }
  /**
   * What this Mac knows about a part of the check that couldn't be verified (UnverifiedPart), for an overview for `scope`:
   * its service, where the overview doesn't name that one service alone; its role facts; or its own plain reasons when
   * every read of its own service completed and it is current (with several services, another service's failed reads
   * are no reason of this one's).
   */
  #partOf(f: Finding, scope: Scope): UnverifiedPart {
    const service = this.#data.serviceOfTeam && scope.length !== 1 ? this.serviceOf(f) : null;
    if (f.role_facts) return { roles: f.role_facts.roles, reasons: [...f.role_facts.reasons], service };
    const own = Boolean(f.stale) || Boolean(f.unread?.length) || f.why.some(w => /didn't complete/u.test(w));
    return { roles: null, reasons: own ? [] : [...f.why], service };
  }
  /** A scoped result's `service`, said before anything else: the label of each service it is for. Nothing when unscoped. */
  #scoped(scope: Scope): Record<string, unknown> {
    if (!scope.length) return {};
    const labels = [...new Set(scope.map(s => this.session.service(s)))];
    return { service: labels.length === 1 ? labels[0] : labels };
  }
  /**
   * Whether rooms, follow-ups and group meetings are said from this check: the connection holds Calendar, People and
   * Groups now, or this check read them. The Sunday page, Today and the sidebar show what the check on screen read
   * whatever the connection holds since (a later Services-only sign-in, a saved check), so Ask says the same of it (review
   * of 00d38d00, item 1). Which tools the AI is offered (host.ts) and what Ozzie reads next still follow the connection.
   */
  #operationsSaid(): boolean {
    return this.#data.granted.includes("operations") || (this.#data.capture?.reads.some(r => isOperationsRead(r) && r.outcome !== "not-requested") ?? false);
  }
  /** The needs-people findings a role label stands for: its name, and its team when it has one. */
  #needsFor(role: string): Finding[] {
    const target = this.session.target(role);
    if (target?.kind !== "role") return [];
    return this.#services().brief.findings.filter(f => f.kind === "needs-people" && f.position?.name.trim() === target.name &&
      (target.team === undefined || f.position.team_id === target.team));
  }
  #decided(): Map<string, DecidedItem> {
    const { brief } = this.#services();
    return new Map(applyDecisions(brief, this.#data.decisions).items.map(i => [i.finding.id, i]));
  }
  #decision(item: DecidedItem | undefined): Record<string, unknown> {
    return item?.decision ? { decision: CHOICE[item.decision.choice], changed_since_decision: item.state === "reopened" } : {};
  }
  #leaders(f: Finding): string | string[] {
    if (!f.leaders) return "couldn't be read";
    if (!f.leaders.length) return "none listed";
    return [...new Set(f.leaders)].sort(byId).map(id => this.#person(id));
  }
  /** Everyone the check listed for one needs-people finding, in person-id order. */
  #listed(f: Finding): Listed[] {
    const p = f.people;
    if (!p) return [];
    const rows: Omit<Listed, "person">[] = [
      ...p.suggestions.map(x => ({ id: x.person_id, status: "no overlap found" as const })),
      ...p.unverified.map(x => ({ id: x.person_id, status: "availability needs confirmation" as const, reasons: reasonWords(x.reasons) })),
      ...p.conflicts.map(x => ({ id: x.person_id, status: "possible conflict" as const, reasons: reasonWords(x.reasons) })),
      ...p.left_out.map((x: BriefPerson) => ({ id: x.person_id, status: "left out" as const, reasons: reasonWords(x.reasons) })),
    ];
    return rows.sort((a, b) => byId(a.id, b.id)).map(r => ({ ...r, person: this.#person(r.id) }));
  }
  /**
   * People across the findings a role label stands for, one row each in person-id order, which says nothing
   * about anyone (review N4: label numbers follow the order Ask first met people, so they are not used).
   * A person listed for more than one time keeps the most cautious status and every reason (B-S2).
   */
  #people(findings: readonly Finding[]): Record<string, unknown>[] {
    const merged = new Map<string, { id: string; person: string; status: Status; reasons: Set<string>; statuses: Set<Status> }>();
    for (const row of findings.flatMap(f => this.#listed(f))) {
      const seen = merged.get(row.id);
      if (!seen) merged.set(row.id, { id: row.id, person: row.person, status: row.status, reasons: new Set(row.reasons ?? []), statuses: new Set([row.status]) });
      else { seen.status = cautious(seen.status, row.status); seen.statuses.add(row.status); for (const r of row.reasons ?? []) seen.reasons.add(r); }
    }
    return [...merged.values()].sort((a, b) => byId(a.id, b.id)).map(m => ({
      person: m.person, status: m.status, ...(m.reasons.size ? { reasons: [...m.reasons] } : {}), ...(m.statuses.size > 1 ? { status_differs_by_time: true } : {}),
    }));
  }

  // -- Services tools --

  /**
   * The Sunday page's own counts (sunday-brief.ts sundayShownCount), so the same question never states a total that
   * contradicts Today and the sidebar (live review 2026-11-18): Services findings still open after the leader's decisions
   * (a settled one is listed with its decision, never counted), then rooms, follow-ups and group meetings as rows of their
   * own. Background checks never reach the tools (forModels): the overview says some findings stay on this Mac instead.
   */
  #overview(scope: Scope = []): Result {
    const { brief, zone } = this.#services();
    const decided = this.#decided();
    const own = coveredBy(this.#data, scope);
    const mine = brief.findings.filter(f => this.inScope(f, scope));
    const open = mine.filter(f => decided.get(f.id)?.state !== "resolved");
    const findings = mine.map(f => {
      const base: Record<string, unknown> = { kind: findingWord(f), tone: f.tone === "decision" ? "needs a decision" : "worth a look" };
      switch (f.kind) {
        case "needs-people": Object.assign(base, { role: this.#role(f), time: span(f.position?.interval, zone), remaining: f.remaining ?? NOT_KNOWN }); break;
        case "lead-missing": case "lead-unverified": Object.assign(base, { role: this.#role(f), time: span(f.position?.interval, zone), ...this.#leadRole(f, mine), ...(leadWaiting(f) ? this.#waiting(f) : {}) }); break;
        case "pending": Object.assign(base, { role: this.#role(f), time: span(f.position?.interval, zone), person: this.#person(f.person_id),
          request: this.#request(f) }); break;
        case "streak": Object.assign(base, { person: this.#person(f.person_id), sundays_in_a_row: f.sundays ?? NOT_KNOWN }); break;
        case "worth-a-look": Object.assign(base, { reads_not_completed: own.failed, too_old_to_treat_as_current: !!f.stale }); break;
        // Counts only: who is confirmed or pending stays on this Mac. Where the system doesn't say whether a request was
        // sent (Breeze: `waiting`), someone's answer couldn't be read (`unreadable`: they may be asked or not sent too,
        // and aren't counted there), or someone pending here is said only as confirmed at no service time
        // (`pending_unplaced`), neither count is known, never 0 (third review of issue 50, issue 61). How many answers
        // couldn't be read is a count of its own, only when there is one (issue 61).
        case "too-few-confirmed": {
          const unknown = kidsCountsUnknown(f);
          Object.assign(base, { role: this.#role(f), time: span(f.position?.interval, zone), confirmed: f.confirmed?.length ?? 0,
            needed: f.needed ?? NOT_KNOWN, asked_no_answer: unknown ? NOT_KNOWN : f.asked?.length ?? 0,
            request_not_sent: unknown ? NOT_KNOWN : f.not_sent?.length ?? 0, ...(f.unreadable?.length ? { answer_unreadable: f.unreadable.length } : {}),
            ages: AGES });
          break;
        }
        // Each role as Planning Center still counts the person on it (as groups.clashes): never an open role.
        case "blockout": Object.assign(base, { person: this.#person(f.person_id),
          serving: (f.serving ?? []).map(s => ({ role: this.#roleOf(s.name, s.team_id), status: s.status, time: span(s.interval, zone) })) }); break;
      }
      return { ...base, ...this.#decision(decided.get(f.id)) };
    });
    // After the Services findings, so their labels are numbered as before: the first service's rooms, group meetings and
    // the church's follow-ups (opsInScope), then each other service's own rooms and group meetings, each as its part of the
    // page counts them (#opsParts). A scoped overview holds only the services it names.
    const ops = this.#opsParts(scope).reduce((t, p) => {
      const part = this.#operationsShown(zone, p.ops);
      return { rows: [...t.rows, ...part.rows], decisions: t.decisions + part.decisions, looks: t.looks + part.looks };
    }, { rows: [] as Record<string, unknown>[], decisions: 0, looks: 0 });
    // Several services watched: the brief's plan is the first service's, so a scoped overview doesn't say its date.
    const sunday = scope.length && this.#data.serviceOfTeam ? NOT_KNOWN : brief.plan.date ?? NOT_KNOWN;
    const out = this.#servicesResult({
      ...this.#scoped(scope), mode: this.#data.mode, sunday, reads: own.reads, reads_not_completed: own.failed,
      needs_a_decision: open.filter(f => f.tone === "decision").length + ops.decisions, worth_a_look: open.filter(f => f.tone === "look").length + ops.looks,
      ...(!this.#other && backgroundChecksOn(this.#data.rules) ? { kept_on_this_mac: KEPT_ON_THIS_MAC } : {}),
      findings: [...findings, ...ops.rows],
      // No open role listed isn't "none" where that isn't known: a reader of this list alone (Siri) is told so, unless a row
      // here already says a part couldn't be verified (Codex review 13, #M1).
      ...this.#noneUnsaid(!open.some(f => f.kind === "needs-people" || f.kind === "worth-a-look"), scope, ["needs"]),
    }, "findings", scope, mine.map(f => f.kind === "worth-a-look" ? this.#partOf(f, scope) : null));
    return { ...out, ids: { list: "findings", rows: mine.map(f => [this.openingOf(f)]) } };
  }

  /**
   * Rooms, follow-ups and group meetings as the Sunday page counts them, each a row in the overview's closed words: a
   * room overlap a Church rule confirms and a follow-up with no owner need a decision; an overlap no rule confirms, one row
   * for room or follow-up details that couldn't be confirmed, and each group meeting at a serving time are worth a look.
   * Rooms, workflows, steps and people are this session's labels, the same ones their own tools give. By the page's own
   * rule (sundayShownCount): whatever this check holds of them, never from an out-of-date check, whatever the connection
   * holds since (review of 00d38d00, item 1).
   */
  #operationsShown(zone: string | null, ops: SundayOperations | null): { rows: Record<string, unknown>[]; decisions: number; looks: number } {
    if (!ops || ops.stale) return { rows: [], decisions: 0, looks: 0 };
    const where = ops.result?.churchTimeZone ?? zone;
    const found = ops.result?.findings ?? [];
    const tone = (decision: boolean) => decision ? "needs a decision" : "worth a look";
    const rows: Record<string, unknown>[] = [
      ...found.flatMap(f => f.kind === "room-overlap" ? [{ kind: OVERVIEW_ROOM, tone: tone(f.certainty === "confirmed"),
        room: this.session.room(f.resource_id.replace(/^room/, "")), overlap: span(f.overlap, where) }] : []),
      ...found.flatMap(f => f.kind === "unowned-overdue" ? [{ kind: OVERVIEW_FOLLOW_UP, tone: tone(true),
        workflow: this.session.workflow(f.workflow_id.replace(/^workflow/, "")), step: this.session.step(f.step_id.replace(/^step/, "")),
        due: localIso(f.due_at, where) ?? NOT_KNOWN }] : []),
      ...(shownUncertainties(ops.result).length ? [{ kind: OVERVIEW_UNCONFIRMED, tone: tone(false) }] : []),
      ...[...ops.group_meetings].sort((a, b) => byId(a.person_id, b.person_id)).map(m => ({ kind: OVERVIEW_GROUP, tone: tone(false),
        person: this.#person(m.person_id), ...this.#meeting(m, where) })),
    ];
    const decisions = rows.filter(r => r["tone"] === "needs a decision").length;
    return { rows, decisions, looks: rows.length - decisions };
  }
  /** A group meeting at a serving time: each role as Planning Center still counts the person on it, and the meeting's times. */
  #meeting(m: SundayOperations["group_meetings"][number], zone: string | null) {
    return {
      serving: m.serving.map(s => ({ role: this.#roleOf(s.position ?? undefined), status: s.status, time: span(s.interval, zone) })),
      group_meetings: m.meetings.map(i => ({ time: span(i, zone) })),
    };
  }

  /** The open roles and missing leads set aside on this Mac. */
  #needsAside(scope: Scope): Finding[] {
    return (this.#services().brief.hidden ?? []).map(h => h.finding).filter(f => (f.kind === "needs-people" || f.kind === "lead-missing") && this.inScope(f, scope));
  }

  #openNeeds(scope: Scope = []): Result {
    const { brief, zone } = this.#services();
    const decided = this.#decided();
    const ids: string[][] = [];
    const needs = brief.findings.filter(f => this.inScope(f, scope)).flatMap((f, _i, mine): Record<string, unknown>[] => {
      if (f.kind === "needs-people" || f.kind === "lead-missing" || f.kind === "lead-unverified") ids.push([this.openingOf(f)]);
      if (f.kind === "needs-people") {
        const p = f.people;
        return [{
          kind: kindWord(f.kind), role: this.#role(f), time: span(f.position?.interval, zone), remaining: f.remaining ?? NOT_KNOWN,
          confirmed: [...new Set(f.confirmed ?? [])].sort(byId).map(id => this.#person(id)),
          // A system that ties no team to its roles (Breeze) lists no one: said as that, never as nobody on the team.
          people_listed: p ? { no_overlap_found: p.suggestions.length, possible_conflict: p.conflicts.length, needs_confirmation: p.unverified.length, left_out: p.left_out.length }
            : this.#teamless ? NO_TEAM : { no_overlap_found: 0, possible_conflict: 0, needs_confirmation: 0, left_out: 0 },
          ...(this.#other ? {} : { team_leaders: this.#leaders(f) }), ...this.#decision(decided.get(f.id)),
        }];
      }
      if (f.kind === "lead-missing" || f.kind === "lead-unverified") {
        return [{
          kind: findingWord(f), role: this.#role(f), time: span(f.position?.interval, zone), ...this.#leadRole(f, mine),
          ...(f.kind === "lead-missing" ? this.#waiting(f) : {}),
          ...(this.#other ? {} : { team_leaders: this.#leaders(f) }), ...this.#decision(decided.get(f.id)),
        }];
      }
      return [];
    });
    // "No role still needs people, and none without a scheduled lead" only when every role's need was told, nothing was left
    // unread, and none is set aside (a missing lead by a Church rule, an open role by "This isn't right"), as with rooms' "no overlap" (Codex review 7, the sweep).
    // (A read not completed counts only where a need rests on it; a question the check holds open about a role always does.)
    const unsaid = this.#noneUnsaid(!needs.some(n => n["kind"] !== kindWord("lead-unverified")), scope, ["needs", "leads"]);
    // Planning Center's own counts and its team leaders are Planning Center's words: another system's check says neither.
    const out = this.#servicesResult(this.#other ? { ...this.#scoped(scope), ...unsaid, needs } : {
      ...this.#scoped(scope), ...unsaid, needs, remaining_means: "Planning Center's own count of open requests; people who accepted or are pending are already counted",
      team_leaders_means: "oversight of the team, not a Sunday assignment",
    }, "needs", scope);
    return { ...out, ids: { list: "needs", rows: ids } };
  }

  /**
   * With more than one service watched (HarnessData `serviceOfTeam`), the role's findings by their own labels, in the
   * brief's order, when a role named in two services stands for both (a question naming "Greeter" gets the name's label):
   * each team's label restores with its service on this Mac ("Greeter (Youth Night)"), so the answer says which service
   * each count and person is for. Null otherwise: always with one service, whose answers read as before, and whenever two
   * of the teams are one service's or a team's service isn't known (they would restore to the same words), so those keep
   * the one label with everyone listed once. Only labels this session issues and the brief's own findings: nothing about a
   * service is in any result.
   */
  #byTeam(findings: readonly Finding[]): [string, Finding[]][] | null {
    const services = this.#data.serviceOfTeam;
    if (!services || findings.length < 2) return null;
    const groups = new Map<string, Finding[]>();
    for (const f of findings) { const label = this.#role(f); groups.set(label, [...(groups.get(label) ?? []), f]); }
    const named = [...groups.values()].map(own => { const team = own[0]!.position?.team_id; return team !== undefined && Object.hasOwn(services, team) ? services[team] : undefined; });
    // (Two services of one name are one, as a scope has them, #ownTeams: Codex review 10, #H5.)
    return groups.size > 1 && named.every(Boolean) && new Set(named.map(n => serviceKey(n!))).size === named.length ? [...groups] : null;
  }

  /**
   * Findings by role and service, in the brief's order, each group under its first team's own label (#role), which restores
   * with its service on this Mac: what a scoped who-could-help lists under. Two teams of one service with the role's name
   * are one group, everyone listed once with the most cautious status, as #people merges them (review B, F4).
   */
  #ownTeams(findings: readonly Finding[]): [string, Finding[]][] {
    const groups = new Map<string, [string, Finding[]]>();
    for (const f of findings) {
      const key = `${f.position?.name.trim() ?? ""}\u0000${serviceKey(this.serviceOf(f) ?? "")}`;
      const group = groups.get(key);
      if (group) group[1].push(f); else groups.set(key, [this.#role(f), [f]]);
    }
    return [...groups.values()];
  }

  /** The asked-for role is echoed under `asked_for`, which never counts as evidence (verify.ts, review B-S1). */
  #whoCouldHelp(role: string, scope: Scope = []): Result {
    const { zone, brief } = this.#services();
    const findings = this.#needsFor(role).filter(f => this.inScope(f, scope));
    const scoped = this.#scoped(scope);
    if (!findings.length) {
      // A role whose need isn't known (no number shared, its answers not read whole, or, on Planning Center, asked for at
      // more than one time; reviews of round 4, M1 and Codex 6, M5): "no open need" would be a guess. With no team tied to it (Breeze) that is said as for an open need; with a
      // team (B1 Church), that the need isn't known. Existing words only: the hosted site checks them.
      const target = this.session.target(role);
      const unknown = target?.kind === "role" ? (this.#other ? brief.positions.filter(p => p.remaining === null) : this.needsUnknown(scope)).filter(p => p.name.trim() === target.name) : [];
      // By what the system is, never by a role's stand-in team ("?"), which a B1 Church role with no volunteer group has
      // too (issue 54, review M2): B1 does tie teams to roles, so its role of unknown need is said as one.
      if (unknown.length && this.#teamless) return this.#servicesResult({ ...scoped, asked_for: { role }, people_listed: NO_TEAM, people: [] }, "people", scope);
      if (unknown.length) return this.#servicesResult({ ...scoped, asked_for: { role }, open_need: NOT_KNOWN, people: [] }, undefined, scope);
      // A role this check doesn't hold as one of its own (named only on a team's list, on another plan, or by a check that
      // doesn't count: it has a label so its name isn't sent): nothing was read of its need, so never "no open need". Nor
      // where a service asked about isn't read, or was read in part, or the check couldn't count the role (Codex review 11, #H5).
      const gap = target?.kind === "role" && brief.findings.some(f => f.kind === "worth-a-look" && this.inScope(f, scope) && f.role_gaps?.some(g => g.name?.trim() === target.name));
      // One set aside on this Mac ("This isn't right") still stands in the church's system: never "no open need" either.
      const aside = target?.kind === "role" && this.#needsAside(scope).some(f => roleOfFinding(brief, f)?.trim() === target.name.trim());
      const unread = aside || notRead(coveredBy(this.#data, scope), RESTS_ON.needs);
      // For a service with no such need, or one not read whole, the role by a label that restores without another service's
      // name (review A, round 2, L4): its name, on no team.
      const plain = (scope.length || unread) && this.#data.serviceOfTeam && target?.kind === "role" ? { role: this.session.role(target.name, "") } : {};
      if (gap || unread || target?.kind === "role" && ![...brief.positions.map(p => p.name), ...this.#data.rules.sundayLeads.map(l => l.lead_position)].some(n => n.trim() === target.name.trim()))
        return this.#servicesResult({ ...scoped, asked_for: { role }, ...plain, open_need: NOT_KNOWN, people: [] }, undefined, scope);
      return this.#servicesResult({ ...scoped, asked_for: { role }, ...plain, open_need: "none in the last check", people: [] }, undefined, scope);
    }
    // A system that ties no team to its roles (Breeze): the role's times, and that no one can be listed, never an empty team.
    if (this.#teamless && findings.every(f => !f.people)) {
      const out = this.#servicesResult({ ...scoped, asked_for: { role }, times: findings.map(f => ({ role, time: span(f.position?.interval, zone), remaining: f.remaining ?? NOT_KNOWN })),
        people_listed: NO_TEAM, people: [] }, "people", scope);
      return { ...out, ids: { list: "times", rows: findings.map(f => [this.openingOf(f)]) } };
    }
    // Several services, each with this role: each team's times and people under its own label, one team after another, so
    // a list cut for length (fit) leaves out the last team's people first. Scoped to a service, always by each team's own
    // label, which restores with its service on this Mac, so every line names the service it is about.
    const teams = scope.length && this.#data.serviceOfTeam ? this.#ownTeams(findings) : this.#byTeam(findings);
    // A role with no volunteer group on a system that ties teams to roles (B1 Church, issue 54): the result is the empty
    // list it always was, and only this Mac keeps that there is no team behind it (noGroup).
    const noGroup = this.#other && findings.every(f => !f.people);
    // No one listed is never "no one" where that team's own list wasn't read (#noneUnsaid), each team judged by itself
    // (Codex review 12, #M6), by the reads of the services it is in, never another service's (review 13, #M8): its times
    // say so, and the answer on this Mac says no count of it.
    const none = (own: readonly Finding[]) => !own.some(f => f.people && Object.values(f.people).some(list => list.length));
    const blind = new Set(noGroup ? [] : (teams ?? [[role, findings] as [string, Finding[]]]).filter(([, own]) => none(own) && !own.every(f => this.teamRead(f, scope))).map(([label]) => label));
    const out = this.#servicesResult({
      ...scoped, ...(none(findings) && blind.size ? { status: "not fully checked" } : {}), asked_for: { role },
      times: teams ? teams.flatMap(([label, own]) => own.map(f => ({ role: label, time: span(f.position?.interval, zone), remaining: f.remaining ?? NOT_KNOWN,
        ...(blind.has(label) ? { status: "not fully checked" } : {}) })))
        : findings.map(f => ({ role, time: span(f.position?.interval, zone), remaining: f.remaining ?? NOT_KNOWN })),
      people: teams ? teams.flatMap(([label, own]) => this.#people(own).map(p => ({ role: label, ...p }))) : this.#people(findings).map(p => ({ role, ...p })),
      order: "in no particular order, not ranked", willingness: "not recorded; no overlap found doesn't mean free or willing, only the person can say",
    }, "people", scope, undefined, noGroup);
    return { ...out, ids: { list: "times", rows: (teams ? teams.flatMap(([, own]) => own) : findings).map(f => [this.openingOf(f)]) } };
  }

  /**
   * Whether "none" may not be said of any of `kinds` for the services asked about (Codex review 13, #M1 to #M3): a read it
   * rests on didn't complete or a service isn't read, or the check itself leaves it unknown (sunday-brief.ts leftUnknown).
   */
  noneUnknown(kinds: readonly NoneOf[], scope: Scope = []): boolean {
    const { brief } = this.#services(), covered = coveredBy(this.#data, scope);
    const theirs = { ...brief, positions: this.needsUnknown(scope), answers_unread: covered.answers_unread, weeks_unread: covered.weeks_unread };
    return kinds.some(k => notRead(covered, RESTS_ON[k === "leads" ? "needs" : k === "requests" || k === "lead-answers" ? "answers" : k]) || leftUnknown(theirs, k, f => this.inScope(f, scope)))
      // (Where a check didn't say which reads didn't complete, anything it holds open counts against a need.)
      || kinds.includes("needs") && covered.parts === null && brief.findings.some(f => f.kind === "worth-a-look" && !f.stale && this.inScope(f, scope));
  }
  /** A list with nothing in it isn't "none" where that isn't known (Codex review 11, #H5; review 13, #M1 to #M3). */
  #noneUnsaid(none: boolean, scope: Scope, kinds: readonly NoneOf[]): { status?: string } {
    return none && this.noneUnknown(kinds, scope) ? { status: "not fully checked" } : {};
  }

  /**
   * The rows behind each count said (Codex review 12, #M3, #M4, #M5): the check's own, whatever is shown, so one place
   * answers for every number: a request on no card (sunday-brief.ts Uncarded), a lead who hasn't answered though another
   * accepted, and what a Church rule sets aside, which is counted and never listed (`aside`).
   */
  #rows(scope: Scope) {
    const { brief } = this.#services();
    const mine = (list: readonly Finding[]) => list.filter(f => this.inScope(f, scope));
    const listed = mine([...brief.findings, ...brief.uncarded?.listed ?? []]);
    const aside = mine([...(brief.hidden ?? []).map(h => h.finding), ...brief.uncarded?.aside ?? []]);
    // One person is one lead of their team on one service, however many of its service times wait for them.
    const leads = (list: readonly Finding[]) => [...new Map(list.filter(f => f.kind === "lead-missing").flatMap(f => [...new Set(f.pending_leads ?? [])].sort(byId)
      .map(person => ({ f, person }))).reverse().map(l => [leadIs(l), l])).values()].reverse();
    const leadIs = (l: { f: Finding; person: string }) => JSON.stringify([plainKey(l.f.key), l.person]);
    // A person is one person, however many services their weeks were counted for.
    const weeks = (list: readonly Finding[]) => {
      const people = new Map<string, Finding[]>();
      for (const f of list) if (f.kind === "streak") people.set(f.person_id ?? f.id, [...people.get(f.person_id ?? f.id) ?? [], f]);
      return people;
    };
    const checkIns = weeks(listed), told = leads(listed), known = new Set(told.map(leadIs));
    return {
      pending: listed.filter(f => f.kind === "pending"), leads: told, checkIns: [...checkIns.values()],
      aside: { pending: aside.filter(f => f.kind === "pending").length, leads_not_accepted: leads(aside).filter(l => !known.has(leadIs(l))).length, check_ins: [...weeks(aside).keys()].filter(p => !checkIns.has(p)).length },
    };
  }

  #pending(scope: Scope = []): Result {
    const { zone } = this.#services();
    const rows = this.#rows(scope);
    const pending = rows.pending.map(f => ({
      role: this.#role(f), time: span(f.position?.interval, zone), person: this.#person(f.person_id), request: this.#request(f),
    }));
    // Their own role is the lead position the Church rules name for the team, not the team's first position, where its finding sits (Codex review 13, #M4).
    const lead = (f: Finding) => this.#data.rules.sundayLeads.find(l => l.team_id === f.position?.team_id)?.lead_position ?? f.position?.name;
    const leads = rows.leads.map(({ f, person }) => ({ role: this.#roleOf(lead(f), f.position?.team_id), person: this.#person(person), status: "scheduled to lead, hasn't accepted" }));
    const { pending: asidePending, leads_not_accepted: asideLeads } = rows.aside;
    // Each number is judged by itself: none of one kind isn't "0" where a read it rests on didn't complete (#M2), or what is
    // set aside is of that kind; where only one of them can't be said, which (Codex review 14, #10).
    const unknown = [["pending", pending.length + asidePending, "requests"], ["leads_not_accepted", leads.length + asideLeads, "lead-answers"]] as const;
    const cant = unknown.filter(([, n, kind]) => !n && this.noneUnknown([kind], scope)).map(([list]) => list);
    const none = unknown.filter(([, n]) => !n), unsaid = cant.length ? { status: "not fully checked", ...(cant.length < none.length ? { not_fully_checked: cant } : {}) } : {};
    const out = this.#servicesResult({ ...this.#scoped(scope), ...unsaid, pending, leads_not_accepted: leads,
      ...setAsideCounts({ pending: asidePending, leads_not_accepted: asideLeads }), pending_means: "not accepted yet; pending is not the same as asked" }, "pending", scope);
    return { ...out, ids: { list: "pending", rows: rows.pending.map(f => [this.openingOf(f)]) } };
  }

  #checkins(scope: Scope = []): Result {
    const rows = this.#rows(scope);
    const threshold = this.#data.rules.checkInAfterSundaysInARow;
    const check_ins = rows.checkIns.map(own => {
      const sundays = own.flatMap(f => f.sundays ?? []);
      return { person: this.#person(own[0]!.person_id), sundays_in_a_row: sundays.length ? Math.max(...sundays) : NOT_KNOWN };
    });
    const out = this.#servicesResult({
      ...this.#scoped(scope), ...this.#noneUnsaid(threshold > 0 && !(check_ins.length + rows.aside.check_ins), scope, ["weeks"]),
      check_in_after_sundays_in_a_row: threshold > 0 ? threshold : "off", check_ins, ...setAsideCounts({ check_ins: rows.aside.check_ins }),
      check_in_means: "a schedule fact for a person to look at; about care, not performance",
    }, "check_ins", scope);
    return { ...out, ids: { list: "check_ins", rows: rows.checkIns.map(own => own.map(f => this.openingOf(f))) } };
  }

  #notChecked(scope: Scope = []): Result {
    this.#services();
    const ops = this.#data.operations;
    // Ozzie's own sentences (fixed templates with counts); one that isn't made only of fixed words is never passed along.
    const fixed = (lines: readonly string[]) => [...new Set(lines.map(l => sentenceFits(l) ? l : UNDESCRIBED))];
    // For a scope, its services' own lines and counts (review B, F7; coveredBy); rooms and the rest with the first service.
    // (Lines about background checks stay on this Mac, a service's own as much as the whole check's: forModels.)
    const own = coveredBy(this.#data, scope), lines = own.not_checked.filter(l => !l.startsWith(BACKGROUND_LINE));
    return this.#servicesResult({
      ...this.#scoped(scope), reads: own.reads, reads_not_completed: own.failed, too_old_to_treat_as_current: this.#stale(own.checked_at, own.stale),
      services: fixed(lines),
      // As the Sunday page's "What I didn't check" for this check, once it read them or the connection holds them: the first
      // service's, then each other service's own (a scope's only), each line once.
      ...(this.roomsInScope(scope) ? {
        rooms_follow_ups_groups: !this.#operationsSaid() ? ["Rooms, follow-ups and group meetings are not part of this connection."] : (() => {
          const own = this.opsInScope(scope) ? [ops ?? { not_checked: ["Rooms, follow-ups and group meetings weren't part of this check."] }] : [];
          // Another service's own: its lines, that its day's rooms are shown with another service on that day, or that its
          // check read none of Calendar, People or Groups (both of Ozzie's own fixed sentences).
          const others = this.#opsParts(scope).filter(p => !p.first).flatMap(p => [p.ops ?? { not_checked: [OTHER_UNREAD] }, { not_checked: p.rooms ? [] : [ROOMS_ELSEWHERE] }]);
          return fixed(joinLines([...own, ...others]).not_checked);
        })(),
      } : {}),
    }, undefined, scope);
  }

  // -- Calendar, People and Groups --

  /**
   * Neither held by the connection nor read by this check (#operationsSaid): "denied" and nothing else. Anything unread,
   * uncertain or out of date is never "complete".
   */
  #operations(source: string, ops: SundayOperations | null = this.#data.operations, scope: Scope = []): { ops: SundayOperations | null; completeness: Completeness; zone: string | null; result: (payload: Record<string, unknown>, list?: string) => Result } {
    // A church on B1 Church or Breeze has no Planning Center Calendar, People or Groups: nothing is said of them, not even
    // that they weren't granted (the host never offers these tools there either).
    if (this.#other) throw new ToolFailure("denied");
    const { brief } = this.#services();
    const zone = ops?.result?.churchTimeZone ?? brief.time_zone;
    const { check_time, completeness: read } = this.#operationsRead(ops, scope);
    const granted = this.#operationsSaid();
    const completeness: Completeness = granted ? read : "denied";
    return {
      ops: granted ? ops : null, completeness, zone,
      result: (payload, list) => ({ source, check_time, completeness, payload: granted ? payload : { status: "not granted" }, ...(list ? { list } : {}) }),
    };
  }
  /**
   * When this check read Calendar, People and Groups, and how much of them: out of date, part unread or uncertain, or all of
   * it, for the services `scope` asks about alone (Codex review 8, #11).
   */
  #operationsRead(ops: SundayOperations | null = this.#data.operations, scope: Scope = []): { check_time: string; completeness: Completeness } {
    const { brief } = this.#services();
    const check_time = checkTime(ops?.checked_at ?? brief.checked_at);
    const completeness: Completeness = this.#stale(check_time, coveredBy(this.#data, scope).stale) || ops?.stale ? "stale"
      : !ops || !ops.result || ops.not_checked.length || ops.result.unchecked_scope_ids.length || ops.result.uncertainties.length ? "partial" : "complete";
    return { check_time, completeness };
  }

  /**
   * Where the overview's rooms, follow-ups and group meetings come from, for "Based on" and what wasn't complete (review of
   * 00d38d00, item 5): the operations check's own read time, each source's completeness by its own reads (a Calendar read
   * that timed out says nothing about a follow-up), and the sources of the row for details that couldn't be confirmed.
   * Null with no check, or when the overview holds none of those rows. `scope`: the services the question named, whose
   * parts alone the overview held, so only theirs are answered for (Codex review 7, #13).
   */
  rowSources(scope: Scope = []): RowSources | null {
    const { operations: ops, capture, followUpsOnly } = this.#data;
    // Only what the overview holds rows of: with none of the first service's fresh, the other services' own.
    const parts = this.#opsParts(scope), mine = this.opsInScope(scope);
    const own = mine && ops && !ops.stale ? ops : null, held = parts.filter(p => p.first ? own : p.ops && (own || !p.ops.stale));
    if (!held.length || !this.#data.brief?.checked_at || !capture) return null;
    // With other services' own (alsoOperations): the earliest of every service's read times, and Calendar and Groups never
    // complete while another service's part of them isn't (its own reads aren't here, so its whole part decides).
    const all = joinOps(own ? parts : held);
    let read: { check_time: string; completeness: Completeness };
    try { read = this.#operationsRead(all, scope); } catch { return null; }
    // One whose check read none of them, or too long ago to say, or a service not read yet, is no complete part either.
    const partial = (o: SundayOperations | null) => !o || o.stale || this.#operationsRead(o, scope).completeness !== "complete";
    const otherPartial = coveredBy(this.#data, scope).unread || (mine && !own && !followUpsOnly) || parts.some(p => !p.first && partial(p.ops));
    // The follow-ups of a first service whose day has passed were read by its own check, not by the one its reads are here.
    const followUpsPartial = mine && followUpsOnly === true && partial(own);
    // Someone's groups that couldn't be read are in no operations line, only in what each check says of itself (Codex review 6, M9).
    const groupsPartial = otherPartial || held.some(p => !(p.first && followUpsOnly) && !groupsReadWhole(p.ops));
    // These reads are the first service's own: they say nothing of a question about another alone.
    const of = (source: string): Completeness => read.completeness === "stale" ? "stale"
      : mine && !followUpsOnly && capture.reads.some(r => isOperationsRead(r) && READ_SOURCES.find(([re]) => re.test(r.collection))?.[1] === source && r.outcome !== "ok" && r.outcome !== "not-requested")
        || (source === PEOPLE ? followUpsPartial : source === GROUPS ? groupsPartial : otherPartial) ? "partial" : "complete";
    return { check_time: read.check_time, completeness: Object.fromEntries([CALENDAR, PEOPLE, GROUPS].map(s => [s, of(s)])), unconfirmed: unconfirmedSources(all?.result ?? null) };
  }

  #rooms(scope: Scope = []): Result {
    const { ops, zone, result } = this.#operations("Planning Center Calendar", this.#toolOps(scope), scope);
    const findings = ops?.result?.findings.flatMap(f => f.kind === "room-overlap" ? [f] : []) ?? [];
    const worth = ops?.result?.uncertainties.filter(u => /^room/.test(u.scope_id ?? "") || /^room/.test(u.subject_id ?? "")).length ?? 0;
    const rooms = findings.map(f => ({
      room: this.session.room(f.resource_id.replace(/^room/, "")), label: f.label, overlap: span(f.overlap, zone),
      bookings: f.bookings.map(b => ({ time: span(b.original, zone), approval: b.status })),
      setup_minutes: f.additional_setup_minutes, church_rule: f.rule?.exclusive ? "not shared" : "no rule set",
      worked_out_in_planning_center: f.resolution?.state === "unresolved" ? "not worked out" : "couldn't be read",
    }));
    const status = rooms.length ? "room use needs review" : ops?.clear.includes("rooms") ? "no overlap found" : "not fully checked";
    return result({ status, rooms, worth_a_look: worth }, "rooms");
  }

  #followUps(): Result {
    const { ops, zone, result } = this.#operations("Planning Center People");
    const findings = ops?.result?.findings.flatMap(f => f.kind === "unowned-overdue" ? [f] : []) ?? [];
    const worth = ops?.result?.uncertainties.filter(u => /^w\d/.test(u.scope_id ?? "")).length ?? 0;
    const follow_ups = findings.map(f => ({
      workflow: this.session.workflow(f.workflow_id.replace(/^workflow/, "")), step: this.session.step(f.step_id.replace(/^step/, "")),
      due: localIso(f.due_at, zone) ?? NOT_KNOWN, label: f.label,
    }));
    const status = follow_ups.length ? "needs an owner" : ops?.clear.includes("follow-ups") ? "no unowned overdue follow-ups found" : "not fully checked";
    return result({ status, follow_ups, worth_a_look: worth }, "follow_ups");
  }

  #groups(scope: Scope = []): Result {
    const { ops, completeness, zone, result } = this.#operations("Planning Center Groups", this.#toolOps(scope), scope);
    const clashes = this.#clashRows(ops?.group_meetings ?? [], zone);
    // No clash only when each check read everyone's groups and their meetings: a person's groups that couldn't be read are
    // said by the Services brief alone, never by the operations themselves (Codex review 5, M5).
    const whole = completeness === "complete" && this.#toolParts(scope).every(p => groupsReadWhole(p.ops));
    // One the person's Church rules set aside was still found, so "no clash" isn't so, as with rooms (Codex review 6, M7).
    const aside = this.#toolParts(scope).some(p => p.ops?.hidden?.some(h => h.kind === "group-meeting"));
    const status = clashes.length ? "group meets while serving" : whole && !aside ? "no clash found" : "not fully checked";
    const out = result({ status, clashes }, "clashes");
    return completeness === "complete" && !whole ? { ...out, completeness: "partial" } : out;
  }

  // -- Today, rules, refresh, drafts --

  #attention(): Result {
    const report = this.#data.attention;
    // A fictional import never sits beside real church data (as Ask).
    if (this.#data.mode !== "fictional" || !report?.ok) throw new ToolFailure("unverified");
    const zone = "America/New_York";
    const items = report.findings.map(f => {
      const kinds = new Set(f.evidence.map(e => e.kind));
      const event = f.evidence.find(e => e.event_id)?.event_id;
      return {
        event: event ? this.session.event(event) : NOT_KNOWN,
        kind: kinds.size > 1 ? "messages disagree" : kinds.has("event-cancelled") ? "a message says it is cancelled while the calendar still shows it"
          : "a message says the room is unavailable while the calendar still lists it",
        starts_at: localIso(f.start_at, zone) ?? NOT_KNOWN,
        volunteers_contacted: f.evidence.some(e => e.not_contacted) ? "not contacted, according to the message" : NOT_KNOWN,
        label: f.uncertain ? "Worth a look" : "Needs a decision",
      };
    });
    const STATUS: Record<AttentionReport["status"], string> = { "needs-attention": "needs a decision", "worth-a-look": "worth a look", "checked-import-clear": "nothing found in the import" };
    return {
      source: "Fictional email and calendar import", check_time: checkTime(report.imported_at),
      completeness: report.stale ? "stale" : report.gaps.length ? "partial" : "complete",
      payload: { import: "invented example records", imported_at: localIso(report.imported_at, zone) ?? NOT_KNOWN, status: STATUS[report.status], items, gaps: report.gaps.length },
      list: "items",
    };
  }

  #rules(): Result {
    const { brief, capture } = this.#services();
    const rules = this.#data.rules;
    return {
      source: "Church rules on this Mac", check_time: checkTime(brief.checked_at ?? capture.completed_at), completeness: "complete",
      // Lead and room rules are Planning Center's (its teams and rooms): a church on another system has none in use. Nor does
      // it count weeks in a row (check-ins aren't offered there, host.ts), so its rule isn't given as a suggestion at all:
      // left out, and said as Planning Center's only (compose.ts).
      payload: {
        ...(this.#other ? {} : { check_in_after_sundays_in_a_row: rules.checkInAfterSundaysInARow > 0 ? rules.checkInAfterSundaysInARow : "off" }),
        sunday_leads: this.#other ? [] : rules.sundayLeads.flatMap(l => l.lead_position.trim() ? [{ lead_role: this.#roleOf(l.lead_position, l.team_id) }] : []),
        rooms: this.#other ? [] : roomRules(rules).map(r => ({ room: this.session.room(r.room_id), rule: "not shared", setup_minutes: r.setup_minutes })),
      },
    };
  }

  /** Reads Planning Center again only when the last check is out of date or a recording (review B-S8); the host allows one per task. */
  async #refresh(signal: AbortSignal): Promise<Result> {
    const { refresh, connected, brief, capture } = this.#data;
    if (!refresh || !connected) throw new ToolFailure("denied");
    if (brief?.checked_at && capture && !this.#stale(brief.checked_at)) {
      return this.#servicesResult({ status: "not needed; the last check is current", mode: this.#data.mode, ...this.#readCounts() });
    }
    let next: HarnessData;
    try { next = await refresh(signal); } catch (e) { throw e instanceof ToolFailure ? e : new ToolFailure("provider-failure"); }
    if (signal.aborted) throw new ToolFailure("unverified");
    this.#data = next;
    return this.#servicesResult({ status: "checked again", mode: next.mode, ...this.#readCounts() });
  }
  #readCounts() { const { reads, failed } = coveredBy(this.#data, []); return { reads, reads_not_completed: failed }; }

  /**
   * A draft only to someone the check listed for a role that still needs people (reviews B-S1, N3): otherwise no
   * draft. The asked-for person and role are echoed under `asked_for`, and neither they nor the draft count as evidence.
   */
  #draft(person: string, role: string, scope: Scope = []): Result {
    const { brief, zone } = this.#services();
    const asked_for = { person, role };
    // Scoped, a team's label stands for every team of that service with the role's name, as a scoped who-could-help lists
    // them together under it (#ownTeams; review B, round 2, N3).
    const target = this.session.target(role), teams = this.#data.serviceOfTeam;
    const service = scope.length && target?.kind === "role" && target.team !== undefined && teams && Object.hasOwn(teams, target.team) ? teams[target.team]! : null;
    const named = service === null ? this.#needsFor(role) : brief.findings.filter(f => f.kind === "needs-people" && target?.kind === "role" &&
      f.position?.name.trim() === target.name && serviceKey(this.serviceOf(f) ?? "") === serviceKey(service));
    const needs = named.filter(f => this.inScope(f, scope));
    const finding = needs.find(f => this.#listed(f).some(p => p.person === person));
    if (!finding) return this.#servicesResult({ ...this.#scoped(scope), asked_for, status: "no draft prepared", reason: "not listed for an open need of this role" }, undefined, scope);
    const start = localIso(finding.position?.interval?.starts_at, zone);
    // When: the service time, else the plan's own church-local date, else nothing; never a fixed "this Sunday", since the
    // service may be on any day (onboarding spec §5, decision 18). The vocabulary has no words for "the next service".
    // With more than one service watched the brief's plan is the first service's (desktop services-merge.ts), so its date
    // isn't said for a role with no time of its own: it may be another service's.
    const date = brief.plan.date && isIsoTime(brief.plan.date) && !this.#data.serviceOfTeam ? brief.plan.date : null;
    // With more than one service watched, the role by its own team's label, which restores with its service on this Mac
    // ("Greeter (Youth Night)"), even when the AI asked by a label that stands for every service's role of that name.
    const said = this.#data.serviceOfTeam ? this.#role(finding) : role;
    // Ozzie's own wording (as draft-request.ts), in labels and an ISO time; restored to the first name, the time in words and the sender on this Mac.
    const draft = [
      `Hi ${person},`,
      `We still need someone for ${said}${start ? ` at ${start}` : date ? ` on ${date}` : ""}. Would you be able to help?`,
      "It's completely fine to say no. Just let me know either way so we can plan.",
      `Thank you,\n${YOUR_NAME}`,
    ].join("\n\n");
    const listed = this.#people(needs).find(p => p["person"] === person)!["status"];
    return this.#servicesResult({ ...this.#scoped(scope), asked_for, draft, status: "draft only; nothing has been sent", listed_for_role: listed }, undefined, scope);
  }
}

/** How many rows a Church rule sets aside from each list: counted in what is said, never listed. Nothing when none. */
const setAsideCounts = (counts: Record<string, number>): { left_out?: Record<string, number> } => {
  const some = Object.entries(counts).filter(([, n]) => n > 0);
  return some.length ? { left_out: Object.fromEntries(some) } : {};
};

/** The result with its fact ids (header): one for the payload, one per row of its FACT_LISTS, or a draft id for a draft. */
function numbered(tool: ToolName, r: Result, n: Numbering): Result {
  const payload: Record<string, unknown> = typeof r.payload["draft"] === "string" ? { draft_id: `d${++n.draft}`, ...r.payload } : { fact: `f${++n.fact}`, ...r.payload };
  for (const list of FACT_LISTS[tool] ?? []) {
    const rows = payload[list];
    if (Array.isArray(rows)) payload[list] = rows.map(row => row && typeof row === "object" && !Array.isArray(row) ? { fact: `f${++n.fact}`, ...row } : row);
  }
  return { ...r, payload };
}

/** Every key and string value, so a check never reads JSON escapes ("\n" glued to a word). */
function stringsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) stringsOf(v, out);
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { out.push(k); stringsOf(v, out); }
  return out;
}

/**
 * Which row goes first when a list is too long (review item 6): one the leader settled, then one worth a look, then one that
 * only waits for a lead's answer, then a decision, and an open role last, so none is ever listed only where there is none
 * (Codex review 16, #5).
 */
const keepRank = (row: unknown): number => {
  const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  if (typeof r["decision"] === "string" && r["changed_since_decision"] !== true) return 0;
  return r["kind"] === "needs people" ? 4 : r["kind"] === "no scheduled lead" || r["label"] === "Room use needs review" ? 3
    : r["tone"] === "needs a decision" ? r["kind"] === "lead couldn't be confirmed" ? 2 : 3 : 1;
};
/** What a summary counts of the open roles' list, by kind (compose.ts summary): each one's count of rows left out, in keys the fixed words hold. */
const NEEDS_COUNTED: Readonly<Record<string, string>> = { "needs people": "needs", "no scheduled lead": "lead_role" };
/** The lists a result is shortened in: its facts', and those of the two tools whose lists hold none. */
const SHORTENED: Readonly<Partial<Record<ToolName, readonly string[]>>> = { ...FACT_LISTS, "sunday.not_checked": ["services", "rooms_follow_ups_groups"], "rules.current": ["sunday_leads", "rooms"] };
/**
 * Keeps a result within HARNESS_LIMITS.envelopeChars, as it is given, by leaving out entries of its longest list, and says
 * how many: from the end, the lowest kept rank first (keepRank), the rest staying in order. Totals the payload states (the
 * overview's needs_a_decision, worth_a_look) are counted before this and stay the full ones; of the open roles' list, how
 * many of each kind it counts were left out goes with it, and of a tool with more lists than one, how many of each
 * (the pending requests' and leads', beside those a Church rule sets aside; Codex review 18, #8 and part A, L1).
 */
function fit(tool: ToolName, r: Result): Result {
  const size = (x: Result) => JSON.stringify({ tool: "x".repeat(24), source: x.source, check_time: x.check_time, completeness: x.completeness, payload: x.payload }).length;
  const lists: Record<string, unknown[]> = Object.fromEntries((SHORTENED[tool] ?? []).flatMap(k => Array.isArray(r.payload[k]) ? [[k, [...r.payload[k] as unknown[]]] as const] : []));
  const uncounted: Record<string, number> = { ...(r.payload["left_out"] as Record<string, number> | undefined) };
  let dropped = 0;
  let out: Result = r;
  while (size(out) > HARNESS_LIMITS.envelopeChars) {
    const [key, list] = Object.entries(lists).reduce((a, b) => b[1].length > a[1].length ? b : a, ["", []]);
    if (!list.length) break;
    const ranks = list.map(keepRank), [gone] = list.splice(ranks.lastIndexOf(Math.min(...ranks)), 1);
    const as = key === "needs" ? NEEDS_COUNTED[String((gone as Record<string, unknown>)["kind"])] : tool === "sunday.pending_requests" || key === "times" ? key : undefined;
    dropped++;
    // (A team's lead is counted once: only when none of its rows is left, and never twice.)
    const lead = (gone as Record<string, unknown>)["lead_role"];
    if (as && !(key === "needs" && lead && list.some(x => (x as Record<string, unknown>)["kind"] === (gone as Record<string, unknown>)["kind"] && (x as Record<string, unknown>)["lead_role"] === lead))) uncounted[as] = (uncounted[as] ?? 0) + 1;
    out = { ...r, completeness: r.completeness === "complete" ? "partial" : r.completeness, payload: { ...r.payload, ...lists, left_out_for_length: dropped, ...(Object.keys(uncounted).length ? { left_out: { ...uncounted } } : {}) } };
  }
  return out;
}

/**
 * Row `index` of a tool's first fact list as the tool gave it before anything was left out for length (fit): rows are
 * numbered in order straight after the payload's own fact (numbered), so a row keeps its place by its fact number even
 * when rows before it were left out. Undefined when that row was left out.
 */
export function rowAt(envelope: ToolEnvelope | null, list: string, index: number): Record<string, unknown> | undefined {
  const payload = envelope?.payload as Record<string, unknown> | null | undefined;
  const rows = payload?.[list];
  const first = typeof payload?.["fact"] === "string" ? Number(payload["fact"].slice(1)) + 1 : NaN;
  if (!Array.isArray(rows) || Number.isNaN(first) || index < 0) return undefined;
  return (rows as Record<string, unknown>[]).find(r => r && r["fact"] === `f${first + index}`);
}

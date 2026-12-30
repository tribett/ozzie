// Kids safety rules, as the church sets them in Church rules. Pure: no I/O, no clock, no model.
//
// 1. "At least N confirmed people at each service time" for each team the church marks as a kids
//    team (no team is assumed). It counts confirmed Planning Center Services assignments already
//    read; pending is never confirmed, and an unsent request is never called asked. An answer Ozzie
//    can't read (not C, U or D) is never confirmed either: it makes the count uncertain (issue 59).
//    Services has no age, so this counts confirmed people, never "adults".
// 2. "A current background check before serving with kids": for people scheduled (confirmed or
//    pending) on a kids team, and anyone there whose answer Ozzie can't read (issue 59), the People
//    background-check read (`people_background_checks`). The
//    native read asks Planning Center for cleared checks only, so an unfinished or not-cleared check
//    never reaches Ozzie; a person reads as either having a current check on file or not. Nothing
//    about a check is shown beyond "no current background check on file" or "expires before Sunday".
//
// Findings carry person ids only; names resolve on this Mac at render time.
import { localDate } from "./church-time.js";
import { covering, type ServingInterval } from "./coverage.js";
import type { Finding, SundayBrief } from "./sunday-brief.js";
import type { KidsTeamSetting, SundayCapture, SundayRead, SundayRules } from "./sunday-capture.js";
import { SUNDAY_WORDS, type DayWords } from "./service-day.js";

/** The People read behind rule 2 (native `Collection::PeopleBackgroundChecks`). Never a Services read. */
export const BACKGROUND_CHECKS = "people_background_checks";
export const KIDS_DEFAULT_MIN = 2;
export const KIDS_MAX_MIN = 10;
/** Kids teams kept, in the order marked: the native check reads background checks for at most this many teams. */
export const KIDS_MAX_TEAMS = 10;
/** Every "What I didn't check" line about background checks starts so; models never see them (forModels). */
export const BACKGROUND_LINE = "Background checks";
/** Said where none of one check's kids teams could be counted. */
export const KIDS_UNCOUNTED = "Kids team counts weren't checked, because who is scheduled didn't fully load.";
const SOURCE = "Planning Center People";
/** Why a background finding is Worth a look when no check showed for anyone: true of one check's own kids teams only. */
export const NONE_FOR_ANYONE = "Planning Center People showed no current background checks for anyone on your kids teams. That can mean none are on file, or that your Planning Center login can't see them.";
/**
 * Several services' checks together: "for anyone on your kids teams" is kept only where every one of them bears it out
 * (Codex review 11, #M6). Where one's doesn't (`kids_checks_not_all_missing`), the line goes from the others' findings,
 * which then say what is so of the person alone. No fact about the person changed, so each keeps its own words for a
 * print of it (ownWords): a card skipped on this phone stays skipped.
 */
export function anyoneAcross<B extends Pick<SundayBrief, "findings" | "hidden" | "kids_checks_not_all_missing">>(briefs: readonly B[]): B[] {
  if (briefs.length < 2 || !briefs.some(b => b.kids_checks_not_all_missing)) return [...briefs];
  const own = (f: Finding): Finding => f.why.includes(NONE_FOR_ANYONE) ? { ...f, why: f.why.filter(w => w !== NONE_FOR_ANYONE), why_alone: f.why } : f;
  return briefs.map(b => ({ ...b, findings: b.findings.map(own), ...(b.hidden ? { hidden: b.hidden.map(h => ({ ...h, finding: own(h.finding) })) } : {}) }));
}
/** A finding as its own check has it (anyoneAcross), for a print of its facts: never for what a page or an answer says. */
export function ownWords(f: Finding): Finding {
  if (!f.why_alone) return f;
  const { why_alone, ...rest } = f;
  return { ...rest, why: why_alone };
}
/** How rule 1's line starts when confirmed people Planning Center doesn't place at a time might serve this one. */
const UNPLACED_LINE = "Planning Center doesn't show which service time";
/**
 * A Planning Center kids count is Worth a look because confirmed people aren't placed at a time, not only because an answer
 * couldn't be read (issue 59): what the briefing and the card say about some confirmed people's service time holds only then.
 */
export const unplacedUncertain = (f: Finding) => f.tone === "look" && f.why.some(line => line.startsWith(UNPLACED_LINE));
/** Rule 2's line for someone included only because Planning Center gave an answer Ozzie couldn't read (issue 59). */
const MAY_BE_SERVING = "Planning Center gave an answer Ozzie couldn't read for this person on this team, so they may be serving.";
/** A background-check finding about someone included only because their answer couldn't be read: never "scheduled". */
export const mayBeServing = (f: Finding) => f.kind === "background-check" && f.why.includes(MAY_BE_SERVING);
/**
 * Whether a kids count's asked and not-sent counts aren't known to a model, which then reads "not known" (tools.ts) or "?"
 * (ask.ts), never 0: the system doesn't say whether a request was sent (Breeze: `waiting`), someone's answer couldn't be
 * read (`unreadable`, third review of issue 50), or someone pending here is said only as confirmed at no service time
 * (`pending_unplaced`, issue 61).
 */
export const kidsCountsUnknown = (f: Finding): boolean => Boolean(f.waiting?.length || f.unreadable?.length || f.pending_unplaced?.length);

const isId = (v: unknown): v is string => typeof v === "string" && /^[1-9]\d{0,19}$/.test(v);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The kids teams the church set, valid entries only: a numeric team id, a whole count 1–10, one entry per team,
 * and its display name when one was kept. At most KIDS_MAX_TEAMS, in the order marked, so a Sunday check is never
 * refused for asking about too many.
 */
/** Cleared statuses: Planning Center's own check, or one the church entered by hand (`manual_clear`, seen live 2026-11-14). */
const CLEARED = new Set(["complete_clear", "manual_clear"]);
export function kidsTeams(rules: SundayRules): KidsTeamSetting[] {
  const seen = new Set<string>();
  return (Array.isArray(rules.kidsTeams) ? rules.kidsTeams as unknown[] : []).flatMap(r => {
    if (!r || typeof r !== "object") return [];
    const { team_id, min_confirmed, name } = r as Record<string, unknown>;
    if (!isId(team_id) || typeof min_confirmed !== "number" || !Number.isInteger(min_confirmed) || min_confirmed < 1 ||
      min_confirmed > KIDS_MAX_MIN || seen.has(team_id)) return [];
    seen.add(team_id);
    const label = typeof name === "string" ? name.replace(/\s+/gu, " ").trim().slice(0, 120) : "";
    return [{ team_id, min_confirmed, ...(label ? { name: label } : {}) }];
  }).slice(0, KIDS_MAX_TEAMS);
}
/**
 * Marks a team as a kids team needing `min` confirmed people at each time (clamped 1–10), or unmarks it (null).
 * `name` is the team's display name, kept so Church rules can list it after it leaves the Sunday checked. An
 * eleventh team isn't added.
 */
export function withKidsTeam(rules: SundayRules, team_id: string, min: number | null, name?: string): SundayRules {
  const marked = kidsTeams(rules), known = marked.find(t => t.team_id === team_id);
  const rest = marked.filter(t => t.team_id !== team_id);
  if (min !== null && !known && marked.length >= KIDS_MAX_TEAMS) return rules;
  const label = name ?? known?.name;
  const next = min === null || !isId(team_id) ? rest
    : [...rest, { team_id, min_confirmed: Math.max(1, Math.min(KIDS_MAX_MIN, Math.round(Number.isFinite(min) ? min : KIDS_DEFAULT_MIN))), ...(label ? { name: label } : {}) }];
  return { ...rules, kidsTeams: next };
}
export const withKidsBackgroundChecks = (rules: SundayRules, on: boolean): SundayRules => ({ ...rules, kidsBackgroundChecks: on });
/**
 * The brief as anything bound for a model sees it (agent tools, Ask, the shared check): background-check findings
 * and every "What I didn't check" line about background checks stay on this Mac (coordinator decision, review
 * M2/M3, 2026-11-14). Kids-team counts stay: they carry no more than placeholders and counts. So do the gaps that
 * stand from check to check (sunday-brief.ts `standing_gaps`): a phone's words only, and whose background check is one
 * is a background-check fact; nothing bound for a model reads them, and they are left out besides.
 */
export function forModels(brief: SundayBrief): SundayBrief {
  const models: SundayBrief = { ...brief, findings: brief.findings.filter(f => f.kind !== "background-check"),
    not_checked: brief.not_checked.filter(line => !line.startsWith(BACKGROUND_LINE)),
    ...(brief.hidden ? { hidden: brief.hidden.filter(h => h.finding.kind !== "background-check") } : {}) };
  delete models.standing_gaps;
  delete models.kids_checks_not_all_missing;
  // (Who each counted line counts.)
  delete models.counted;
  return models;
}
/** Rule 2 applies once a kids team is set, unless the church turned it off. */
export const backgroundChecksOn = (rules: SundayRules) => kidsTeams(rules).length > 0 && rules.kidsBackgroundChecks !== false;
/** Team ids whose scheduled people the native check reads background checks for: none while rule 2 is off. */
export const backgroundCheckTeamIds = (rules: SundayRules) => backgroundChecksOn(rules) ? kidsTeams(rules).map(t => t.team_id) : [];

interface Row { type?: unknown; id?: unknown; attributes?: Record<string, unknown>; relationships?: Record<string, { data?: unknown } | undefined> }
const rows = (data: unknown): Row[] => (Array.isArray(data) ? data : data ? [data] : []).filter((r): r is Row => !!r && typeof r === "object");
const relIds = (row: Row, key: string): string[] => {
  const d = row.relationships?.[key]?.data;
  return (Array.isArray(d) ? d : d ? [d] : []).flatMap(x => isId((x as { id?: unknown })?.id) ? [(x as { id: string }).id] : []);
};
const statusOf = (v: unknown) => v === "C" || v === "Confirmed" ? "C" : v === "U" || v === "Unconfirmed" ? "U" : v === "D" || v === "Declined" ? "D" : "?";
const allOk = (reads: SundayRead[]) => reads.length > 0 && reads.every(r => r.outcome === "ok" && r.body);
/** Person ids, each once, in English number order ("9" before "10"), whatever the phone's language. */
export const unique = (ids: Iterable<string>) => [...new Set(ids)].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
/**
 * A line that counts people (or teams), kept with whom it counts, on this Mac only, so several services' lines are one line
 * with each counted once: never sentences added, or one dropped for reading like another (Codex review 10, #M2).
 */
export interface CountedLine { line: string; head: string; one: string; many: string; tail: string; ids: string[] }
export const countedLine = (head: string, counted: Iterable<string>, one: string, many: string, tail: string): CountedLine => {
  const ids = unique(counted);
  return { line: `${head}${plural(ids.length, one, many)}${tail}`, head, one, many, tail, ids };
};
/** Several checks' "What I didn't check" lines as one list, each once, those that count people counted from them all. */
export function joinLines(parts: readonly ({ readonly not_checked: readonly string[]; readonly counted?: readonly CountedLine[] | undefined } | null | undefined)[]): { not_checked: string[]; counted?: CountedLine[] } {
  const held = parts.flatMap(p => p ? [p] : []), lines = held.flatMap(p => p.not_checked);
  const same = (c: CountedLine) => JSON.stringify([c.head, c.one, c.many, c.tail]);
  // (A part's count of a line it no longer holds, left out on the way, counts nothing.)
  const counted = held.flatMap(p => (p.counted ?? []).filter(c => p.not_checked.includes(c.line)));
  const joined = new Map(counted.map(c => [same(c), countedLine(c.head, counted.filter(o => same(o) === same(c)).flatMap(o => o.ids), c.one, c.many, c.tail)] as const));
  const of = new Map(counted.map(c => [c.line, joined.get(same(c))!.line] as const));
  return { not_checked: [...new Set(lines.map(l => of.get(l) ?? l))], ...(joined.size ? { counted: [...joined.values()] } : {}) };
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface KidsContext {
  /** Each team's display name (its position names), from the coverage mapping. */
  teamNames: ReadonlyMap<string, string>;
  /** The church-local date of this Sunday (`planDate`), or null when it wasn't read. */
  sundayDate: string | null;
  /** The church's time zone, for the local date of a check time; null falls back to the UTC date. */
  zone: string | null;
  /** The words for the service's real day (service-day.ts); absent: the Sunday words. Display only. */
  words?: DayWords;
}
export interface KidsResult {
  findings: Finding[]; not_checked: string[];
  /** The lines of those that count people, with whom (joinLines). */
  counted?: CountedLine[];
  /** This check's kids teams don't bear out "no current background checks for anyone on your kids teams" (anyoneAcross). */
  notAllMissing?: true;
  /** Background checks for someone scheduled weren't read whole (not made, not answered, cut short): their findings can't show. */
  unread?: true;
  /**
   * Of `unread`, a background-check read that was made didn't finish (took too long, cut short, Planning Center failing or
   * busy: `passes`), so what it would show is unknown. Not a gap no read could finish: someone with no background-check
   * read, a read not made, a date that can't be compared, a check whose fields can't be read (round 5 of the review of
   * issue 76), nor a read that fails the same way on every check (`STANDS`, issue 96).
   */
  unfinished?: true;
  /**
   * Of `unread`, when every background check not read whole is a gap that stands from check to check: those people's
   * Planning Center person ids (never a name), sorted. A phone names them in place of its general warning (sunday-brief.ts
   * `standing_gaps`). Absent when any gap may clear next time: `unfinished`; someone with no background-check read (in a
   * live check, on a kids team marked in Church rules after it, which the next check reads; review of ce3a5226, L2); or
   * no read made for anyone confirmed or pending ("Check Planning Center again to include them").
   */
  standing?: string[];
}

/**
 * How a background-check read that came back without a whole answer ended, when that is the same on every check, so the
 * gap stands rather than clearing next time (owner decision 2026-12-09, issue 96). As the native check records them
 * (core/native-auth/src/sunday_check.rs `Check::read`):
 * - `denied`: Planning Center refused this login People's background checks (401/403). It counts against that endpoint
 *   alone, and once it trips, the endpoint's later reads are recorded as denied unasked: a fact about what the login can
 *   see, until someone changes its access.
 * - `invalid-response`, `oversized`: "malformed pages are content facts, not a failing provider" (never a strike against
 *   any breaker): the same page comes back the same way next time.
 * - `not-found`: People has no record for this person, so their background checks answer 404 (`Check::fetch`, issue 98):
 *   a fact about that one person, which strikes no breaker.
 * - `not-requested`: People isn't part of the connection.
 * - `ok` without a body: an answer with nothing in it. The native check keeps every answered page's body, so only a
 *   check saved some other way has one, and it reads the same again.
 */
const STANDS: ReadonlySet<string> = new Set(["denied", "invalid-response", "oversized", "not-found", "not-requested", "ok"]);
/**
 * Every other ending may not happen next time, so its gap passes (`unfinished`): `timeout` (took too long, or the check's
 * time ran out before it started), `truncated` (pages that didn't tile: only partly read), `provider-failure` (transport,
 * a 5xx, any other 404), `rate-limited`, `rejected` (Planning Center refused the query, 400/422: not answered, so nothing
 * about what is on file), `busy`, and anything else. A breaker that tripped records its tripping failure's reason for the
 * reads it held back, so those are sorted by that reason too. Unknown endings pass: the general warning, and a phone
 * holding a changed background check's skip, are the safe side.
 */
const passes = (read: SundayRead) => !STANDS.has(read.outcome);

export function kidsFindings(capture: SundayCapture, rules: SundayRules, ctx: KidsContext): KidsResult {
  const teams = kidsTeams(rules);
  if (!teams.length) return { findings: [], not_checked: [] };
  const d = ctx.words ?? SUNDAY_WORDS;
  // "Wednesday's date", "the service's date": the service by its day, never a fixed "Sunday" (onboarding spec §5).
  const dateOf = d.kind === "weekday" ? `${d.day}'s date` : "the service's date";
  const memberReads = capture.reads.filter(r => r.collection === "team_members");
  const timeReads = capture.reads.filter(r => r.collection === "plan_times");
  const members = memberReads.filter(r => r.body).flatMap(r => rows(r.body!.data)).filter(m => m.type === "PlanPerson");
  const needs = capture.reads.filter(r => r.collection === "needed_positions" && r.body).flatMap(r => rows(r.body!.data));
  const times = new Map<string, ServingInterval>();
  for (const t of timeReads.filter(r => r.body).flatMap(r => rows(r.body!.data))) {
    const starts_at = t.attributes?.starts_at, ends_at = t.attributes?.ends_at, type = t.attributes?.time_type;
    if (t.type === "PlanTime" && isId(t.id) && typeof starts_at === "string" && typeof ends_at === "string" && (type === undefined || type === "service")) {
      times.set(t.id, { starts_at, ends_at });
    }
  }
  const teamOf = (row: Row) => relIds(row, "team")[0];
  const findings: Finding[] = [];
  const not_checked: string[] = [];
  const onPlan = teams.filter(t => members.some(m => teamOf(m) === t.team_id) || needs.some(n => teamOf(n) === t.team_id));
  const offPlan = teams.length - onPlan.length;

  // Rule 1: confirmed people at each service time, only when who is scheduled and the times were fully read.
  const counted = allOk(memberReads) && allOk(timeReads);
  if (onPlan.length && !counted) not_checked.push(KIDS_UNCOUNTED);
  if (offPlan && counted) not_checked.push(`${plural(offPlan, "kids team")} ${offPlan === 1 ? "isn't" : "aren't"} on ${d.kind === "spread" ? "these services' plan" : `${d.thisOne}'s plan`}, so ${offPlan === 1 ? "it wasn't" : "they weren't"} counted.`);
  for (const team of counted ? onPlan : []) {
    const name = ctx.teamNames.get(team.team_id) ?? "A kids team";
    const own = members.filter(m => teamOf(m) === team.team_id);
    // Times this team serves: from its open positions and its people, service times only, in time order.
    const ids = new Set([...needs.filter(n => teamOf(n) === team.team_id).flatMap(n => relIds(n, "time")), ...own.flatMap(m => relIds(m, "times"))]);
    const served = [...ids].filter(id => times.has(id)).sort((a, b) => times.get(a)!.starts_at.localeCompare(times.get(b)!.starts_at, "en"));
    const placed = (m: Row) => relIds(m, "times").some(id => times.has(id));
    const unplacedWith = (status: string) => unique(own.filter(m => statusOf(m.attributes?.status) === status && !placed(m)).flatMap(m => relIds(m, "person")));
    const unplaced = unplacedWith("C"), unplacedUnread = unplacedWith("?");
    const at = (time: string | null) => own.filter(m => time === null || relIds(m, "times").includes(time));
    const slots: (string | null)[] = served.length ? served : [null];
    for (const time of slots) {
      const here = at(time);
      const people = (status: string, sent?: boolean) => unique(here.filter(m => statusOf(m.attributes?.status) === status &&
        (sent === undefined || Boolean(m.attributes?.notification_sent_at) === sent)).flatMap(m => relIds(m, "person")));
      const confirmed = people("C");
      if (confirmed.length >= team.min_confirmed) continue;
      // Confirmed people Planning Center doesn't place at a time might serve this one: then it's uncertain, not a fact.
      const maybe = time === null ? [] : unplaced.filter(p => !confirmed.includes(p));
      // Someone whose answer Ozzie couldn't read here (or at no time, as for confirmed people above) may have confirmed:
      // uncertain too, even when they haven't answered on another row; said once, never as asked or not sent (issue 59).
      const unreadHere = unique([...people("?"), ...(time === null ? [] : unplacedUnread)]).filter(p => !confirmed.includes(p));
      const uncertain = confirmed.length + maybe.length + unreadHere.filter(p => !maybe.includes(p)).length >= team.min_confirmed;
      // The no-time line is said only when the count is uncertain; otherwise the people it would say are said by their own
      // answers here, unreadable or pending, never left out (re-review M1 of issue 59).
      const noTime = uncertain ? maybe : [];
      const unread = unreadHere.filter(p => !noTime.includes(p));
      // Pending is said only for people said nowhere else: never someone confirmed here (review L1 of issue 59), nor someone
      // the no-time line or the unreadable line says.
      const said = new Set([...confirmed, ...noTime, ...unread]);
      const asked = people("U", true).filter(p => !said.has(p)), not_sent = people("U", false).filter(p => !asked.includes(p) && !said.has(p));
      // Pending here too, but said only by the no-time line: how many are asked or not sent here isn't known (issue 61).
      const pendingUnplaced = noTime.filter(p => people("U").includes(p));
      const interval = time === null ? null : times.get(time)!;
      findings.push({
        id: `kids:${team.team_id}:${time ?? "sunday"}`, key: JSON.stringify(["too-few-confirmed", team.team_id, interval?.starts_at ?? null]),
        kind: "too-few-confirmed", tone: uncertain ? "look" : "decision",
        position: { id: `kids:${team.team_id}`, team_id: team.team_id, name, interval },
        needed: team.min_confirmed, confirmed, asked, not_sent, ...(unread.length ? { unreadable: unread } : {}),
        ...(pendingUnplaced.length ? { pending_unplaced: pendingUnplaced } : {}),
        why: [
          `Your Church rules ask for at least ${team.min_confirmed} confirmed people on this kids team at each service time.`,
          `Planning Center shows ${confirmed.length} confirmed for ${interval ? "this service time" : d.thisOne}.`,
          ...(asked.length || not_sent.length ? [`Pending isn't counted as confirmed: ${[
            ...(asked.length ? [`${asked.length} asked with no answer yet`] : []), ...(not_sent.length ? [`${not_sent.length} not sent yet`] : [])].join(", ")}.`] : []),
          ...(noTime.length ? [`${UNPLACED_LINE} ${plural(noTime.length, "confirmed person", "confirmed people")} ${noTime.length === 1 ? "serves" : "serve"}, so Ozzie can't count them for this time.`] : []),
          ...(unread.length ? [`Planning Center gave an answer Ozzie couldn't read for ${plural(unread.length, "person", "people")} on this team, so Ozzie can't count them.`] : []),
          "Ozzie counts confirmed people on the team; it doesn't check ages.",
        ],
      });
    }
  }

  // Rule 2: a current background check for everyone confirmed or pending on a kids team, and for anyone there whose answer
  // Ozzie couldn't read, who may be serving (owner decision 2026-12-01, issue 59). Someone confirmed or pending on any kids
  // row is taken from that row, as before; the others only after, from their first unreadable row.
  if (!backgroundChecksOn(rules)) return { findings, not_checked };
  const kidsIds = new Set(teams.map(t => t.team_id));
  const scheduled = new Map<string, Row>();
  const unreadOnly = new Set<string>();
  const kidsTimes = new Map<string, string[]>();
  for (const status of [["C", "U"], ["?"]]) {
    for (const m of members) {
      const person = relIds(m, "person")[0];
      if (!person || !kidsIds.has(teamOf(m) ?? "") || !status.includes(statusOf(m.attributes?.status)) || status[0] === "?" && scheduled.has(person) && !unreadOnly.has(person)) continue;
      kidsTimes.set(person, [...(kidsTimes.get(person) ?? []), ...relIds(m, "times").filter(id => times.has(id))]);
      if (scheduled.has(person)) continue;
      scheduled.set(person, m);
      if (status[0] === "?") unreadOnly.add(person);
    }
  }
  // Whether this check's kids teams bear out "none for anyone" (anyoneAcross): not where who is on them didn't load whole,
  // nor where someone there has a check, or one not read (Codex review 11, #M6).
  const notAll = { notAllMissing: true as const };
  if (!scheduled.size) return { findings, not_checked, ...(allOk(memberReads) ? {} : notAll) };
  const reads = capture.reads.filter(r => r.collection === BACKGROUND_CHECKS);
  // The native check reads background checks for the same people, confirmed and pending first (sunday_check.rs
  // `background_people`), but its Services read refuses a page with a status it doesn't know, so in practice no read is made
  // for someone whose answer couldn't be read. With no one confirmed or pending here nothing was read, and the others are
  // named by number, never "check again". No read is never a gap a phone names (`standing`): it may clear next time.
  if (!reads.length) {
    const only = unreadOnly.size === scheduled.size ? countedLine("Background checks for ", unreadOnly, "person", "people", " weren't part of this check.") : null;
    return { findings, unread: true, ...notAll, ...(only ? { counted: [only] } : {}),
      not_checked: [...not_checked, only?.line ?? "Background checks weren't part of this check. Check Planning Center again to include them."] };
  }
  if (reads.every(r => r.outcome === "not-requested")) return { findings, unread: true, standing: unique([...scheduled.keys()]), ...notAll, not_checked: [...not_checked,
    "Background checks weren't checked: this Planning Center connection doesn't include People. Reconnect with Calendar, People and Groups in Settings to check them."] };

  type Outcome = { person: string; state: "on-file" | "none-current" | "expires-before-sunday" | "expires-on-sunday" | "no-date"; checked_at: string; rows: number };
  const gaps = new Map<string, Set<string>>();
  const gap = (text: string, person: string) => gaps.set(text, (gaps.get(text) ?? new Set()).add(person));
  const results: Outcome[] = [];
  // Every gap is one of three: a read that may finish next time (`unfinished`); a person with no read (`notRead`), which
  // isn't one (round 5: a background check's skip goes as before) yet may clear next time, so it is never named; or a
  // person whose gap stands. No read is, in a live check, never someone past the people it reads (that bound cuts the plan's
  // team_members read short, sunday_check.rs `bound`, so the check failed), but a kids team marked in Church rules after
  // it, which the next check reads (review of ce3a5226, L2).
  let unfinished = false, notRead = false;
  const standing = new Set<string>();
  for (const person of scheduled.keys()) {
    const own = reads.filter(r => r.people_person_id === person);
    if (!own.length) { notRead = true; gap("weren't part of this check", person); continue; }
    const failed = own.find(r => (r.outcome !== "ok" && r.outcome !== "truncated") || !r.body);
    if (failed) {
      if (passes(failed)) unfinished = true;
      else standing.add(person);
      gap(failed.outcome === "denied" ? "denied" : failed.outcome === "timeout" ? "took too long" : "couldn't be read", person); continue;
    }
    const checked_at = own.map(r => r.checked_at).sort()[0]!;
    const cleared = own.flatMap(r => rows(r.body!.data)).filter(c => c.type === "BackgroundCheck" && CLEARED.has(c.attributes?.status as string) &&
      relIds(c, "person")[0] === person);
    // A cleared check without its `current` or `expires_on` field can't be placed: never on file, never "no check".
    const unreadable = cleared.some(c => !Object.hasOwn(c.attributes ?? {}, "current") || !Object.hasOwn(c.attributes ?? {}, "expires_on"));
    const expiries = cleared.filter(c => c.attributes?.current === true && Object.hasOwn(c.attributes, "expires_on")).map(c => c.attributes!.expires_on);
    const partial = own.some(r => r.outcome === "truncated");
    let state: Outcome["state"];
    if (expiries.some(e => e === null)) state = "on-file";
    else {
      const latest = expiries.filter((e): e is string => typeof e === "string" && DATE.test(e)).sort().at(-1);
      const today = ctx.zone ? localDate(checked_at, ctx.zone) : checked_at.slice(0, 10);
      if (!latest || latest < today) state = "none-current";
      else if (!ctx.sundayDate) state = "no-date";
      else state = latest > ctx.sundayDate ? "on-file" : latest === ctx.sundayDate ? "expires-on-sunday" : "expires-before-sunday";
    }
    // A partly read list proves a current check it shows, never the lack of one.
    if (partial && state !== "on-file") { unfinished = true; gap("only partly read", person); continue; }
    if (unreadable && state !== "on-file") { standing.add(person); gap("couldn't be read", person); continue; }
    results.push({ person, state, checked_at, rows: own.reduce((n, r) => n + rows(r.body!.data).length, 0) });
  }
  // No cleared check visible in any read that answered can also mean this login can't see background checks,
  // whatever happened to the other reads (they are listed as not checked).
  // Judged on confirmed and pending people when there are any, as before rule 2 included unreadable answers.
  const basis = results.some(r => !unreadOnly.has(r.person)) ? results.filter(r => !unreadOnly.has(r.person)) : results;
  const nothingVisible = basis.length > 0 && basis.every(r => r.rows === 0);
  for (const r of results) {
    if (r.state === "on-file") continue;
    if (r.state === "no-date") { standing.add(r.person); gap("no-date", r.person); continue; }
    const m = scheduled.get(r.person)!;
    const team = teamOf(m)!;
    const time = relIds(m, "times").find(id => times.has(id));
    const look = r.state === "expires-on-sunday" || nothingVisible;
    findings.push({
      id: `background-check:${r.person}`, key: JSON.stringify(["background-check", r.person]), kind: "background-check", tone: look ? "look" : "decision",
      person_id: r.person, check: r.state, source: SOURCE, checked_at: r.checked_at,
      position: { id: `kids:${team}`, team_id: team, name: ctx.teamNames.get(team) ?? "A kids team", interval: time ? times.get(time)! : null },
      ...covering((kidsTimes.get(r.person) ?? []).map(id => times.get(id)!)),
      why: [
        "Your Church rules ask for a current background check before anyone serves on a kids team.",
        ...(unreadOnly.has(r.person) ? [MAY_BE_SERVING] : []),
        r.state === "none-current" ? "Planning Center People shows no current background check on file for this person."
          : r.state === "expires-before-sunday" ? `Planning Center People shows the background check on file expires before ${d.thisOne}.`
            : "Planning Center People shows the background check on file expires on the day of this service, so it may not count that day.",
        ...(nothingVisible ? [NONE_FOR_ANYONE] : []),
        "Ozzie never shows a background check's details, and it only sees checks your Planning Center login can see.",
      ],
    });
  }
  const GAP_TEXT: Record<string, string> = {
    "weren't part of this check": " weren't part of this check.",
    denied: ": Planning Center didn't allow it. Your Planning Center login might not be able to see background checks.",
    "no-date": `: the expiry date couldn't be compared with ${dateOf}.`,
  };
  const lines = [...gaps].map(([text, people]) => countedLine("Background checks for ", people, "person", "people", GAP_TEXT[text] ?? `: ${text}.`));
  not_checked.push(...lines.map(c => c.line));
  return { findings, not_checked, ...(nothingVisible && allOk(memberReads) ? {} : notAll), ...(lines.length ? { counted: lines } : {}), ...(gaps.size ? { unread: true as const } : {}), ...(unfinished ? { unfinished: true as const } : {}),
    ...(gaps.size && !unfinished && !notRead ? { standing: unique([...standing]) } : {}) };
}

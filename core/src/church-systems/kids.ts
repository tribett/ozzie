// Kids teams for a church on B1 Church or Breeze: the same Church rule as Planning Center's first kids rule
// (core/src/kids-rules.ts), "at least N confirmed people at each service time" on what the church marks as serving with
// kids. Pure: no I/O, no clock, no model. Nothing new is read: only the roles and answers every check already reads.
//
// What the church marks, as each system really groups its roles:
// - B1 Church: a team, the B1 group each role draws its people from (`team_id`, B1's own group id), so a mark holds for
//   every plan.
// - Breeze: a role, by its name. Breeze ties no team to its roles, and a role's id is one event's own (`list_roles` reads
//   the roles of one event), so the role's name is what carries from one event to the next.
// What counts as confirmed: the answer each system calls accepted (B1 Church's "Accepted"; Breeze's accepted code). Not
// answered yet (B1's "Unconfirmed", Breeze's "no response") is never confirmed; an answer Ozzie couldn't read makes the
// count uncertain (Worth a look), never confirmed. Neither system says which of a plan's service times a person serves:
// the service is counted as the one time each check reads it as, except where B1 Church places every role of a team at
// one service time of its own (issue 50, below).
// Background checks: neither system shares them (facts.ts cannotSee), so this rule never checks them and says so.
// Findings carry person ids only; names resolve on this Mac at render time.
import type { ServingInterval } from "../coverage.js";
import { KIDS_DEFAULT_MIN, KIDS_MAX_MIN, KIDS_MAX_TEAMS } from "../kids-rules.js";
import type { DayWords } from "../service-day.js";
import type { Finding } from "../sunday-brief.js";
import type { SundayRules, SystemKidsSetting } from "../sunday-capture.js";
import { labelsOf, placeholderScope } from "./placeholders.js";
import { instant, readsFor, rolesShareOneTime, SYSTEMS, type SystemAssignment, type SystemCapture, type SystemId } from "./types.js";

/** What a church marks on each system: B1 Church's teams, Breeze's roles. Genesis shares no schedules, so nothing. */
export type KidsUnit = "team" | "role";
export const KIDS_UNIT: Readonly<Partial<Record<SystemId, KidsUnit>>> = Object.freeze({ b1: "team", breeze: "role" });

const ID = /^[A-Za-z0-9_-]{1,64}$/u;
const MAX_ROLE = 120;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const unique = (ids: readonly string[]) => [...new Set(ids)].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
const clean = (text: string) => text.normalize("NFKC").replace(/\s+/gu, " ").trim();

/**
 * B1 Church gives a plan's people per role, not per service time: said on a kids team's finding when it is counted across
 * the service, so "at each service" is never read as a count per time there (privacy review L4). Church rules says both
 * ways B1 Church's people are counted (system-kids-rules.tsx).
 */
export const B1_ACROSS_THE_SERVICE = "B1 Church doesn't say which of a plan's service times each person serves, so Ozzie counts everyone who accepted across the service.";
/**
 * Issue 50 (owner's words, 2026-12-01): a B1 Church team on a plan with several service times whose every role has a
 * time of its own (issue 46: the role's category is on exactly one of the plan's times) is counted at each of those
 * times, as Planning Center's kids rule counts a team at each service time it serves; one whose roles are only partly
 * placed is still counted across the service, and says why.
 */
export const B1_AT_EACH_TIME = "B1 Church lists each of this team's roles on only one service time, so Ozzie counts who accepted at each time.";
export const B1_SOME_TIMED = "Some of this team's roles are on only one service time in B1 Church and some aren't, so Ozzie counts everyone who accepted across the service.";

/** A Breeze role's mark, from its name: the same for "Nursery", " nursery " and "NURSERY". Empty for no name. */
export const roleKey = (name: string): string => clean(name).toLowerCase().slice(0, MAX_ROLE);
/** Whether `id` is a mark this system can hold: a B1 group id, or a Breeze role's key. */
function validId(system: SystemId, id: unknown): id is string {
  if (typeof id !== "string") return false;
  if (KIDS_UNIT[system] === "team") return ID.test(id);
  if (KIDS_UNIT[system] === "role") return id.length > 0 && id.length <= MAX_ROLE && roleKey(id) === id;
  return false;
}
/**
 * The id a kids finding's position carries as its team, for a mark: B1 Church's own group id, so the team's roles and
 * the kids finding share it (as Planning Center's do); for a Breeze role, its key under `role:`, which no Breeze role's
 * own team ("?", no team) ever is.
 */
export const kidsTeamId = (system: SystemId, id: string): string => KIDS_UNIT[system] === "role" ? `role:${encodeURIComponent(id)}` : id;

/**
 * The marks one church set, valid entries only: an id its system can hold, a whole count 1–10, one entry per id, and its
 * display name when one was kept; at most KIDS_MAX_TEAMS, in the order marked. `church`: `<system>:<church id>`
 * (placeholders.ts `placeholderScope`), so a mark set for one church never applies to another.
 */
export function systemKidsMarks(rules: Pick<SundayRules, "systemKids"> | null | undefined, church: string): SystemKidsSetting[] {
  const system = church.slice(0, church.indexOf(":")) as SystemId;
  if (!KIDS_UNIT[system]) return [];
  const all = rules?.systemKids;
  const list: unknown = all && typeof all === "object" && Object.hasOwn(all, church) ? (all as Record<string, unknown>)[church] : null;
  const seen = new Set<string>();
  return (Array.isArray(list) ? list as unknown[] : []).flatMap(r => {
    if (!r || typeof r !== "object") return [];
    const { id, min_confirmed, name } = r as Record<string, unknown>;
    if (!validId(system, id) || typeof min_confirmed !== "number" || !Number.isInteger(min_confirmed) || min_confirmed < 1 ||
      min_confirmed > KIDS_MAX_MIN || seen.has(id)) return [];
    seen.add(id);
    const label = typeof name === "string" ? clean(name).slice(0, MAX_ROLE) : "";
    return [{ id, min_confirmed, ...(label ? { name: label } : {}) }];
  }).slice(0, KIDS_MAX_TEAMS);
}
/**
 * Marks `id` (a B1 group id, or a Breeze role's key) as serving with kids, needing `min` confirmed people (clamped 1–10),
 * or unmarks it (null), for one church only. `name` is its display name, kept so Church rules can list it after it leaves
 * the service checked. An eleventh isn't added. Every other church's marks, and every other rule, are left as they are.
 */
export function withSystemKids(rules: SundayRules, church: string, id: string, min: number | null, name?: string): SundayRules {
  const system = church.slice(0, church.indexOf(":")) as SystemId;
  if (!KIDS_UNIT[system] || !validId(system, id)) return rules;
  const marked = systemKidsMarks(rules, church), known = marked.find(t => t.id === id);
  const rest = marked.filter(t => t.id !== id);
  if (min !== null && !known && marked.length >= KIDS_MAX_TEAMS) return rules;
  const label = name !== undefined ? clean(name).slice(0, MAX_ROLE) : known?.name;
  const next = min === null ? rest
    : [...rest, { id, min_confirmed: Math.max(1, Math.min(KIDS_MAX_MIN, Math.round(Number.isFinite(min) ? min : KIDS_DEFAULT_MIN))), ...(label ? { name: label } : {}) }];
  const all: Record<string, SystemKidsSetting[]> = { ...(rules.systemKids ?? {}) };
  if (next.length) all[church] = next; else delete all[church];
  const others: SundayRules = { ...rules };
  delete others.systemKids;
  return Object.keys(all).length ? { ...others, systemKids: all } : others;
}

/** One team (B1 Church) or role (Breeze) a check offers to mark: its mark id, its name, and the roles it holds. */
export interface KidsChoice { id: string; name: string; roles: string[] }
/**
 * What a church can mark from one check, in the system's own order: B1 Church's teams (each named by B1's own group name,
 * else by its roles' names, as Planning Center's teams are), or Breeze's roles by name. A role with no team in B1 Church,
 * or no name in Breeze, can't be marked: it is left out.
 */
export function kidsChoices(capture: SystemCapture): KidsChoice[] {
  const unit = KIDS_UNIT[capture.system];
  if (!unit) return [];
  const labels = labelsOf(capture);
  const label = (key: string) => Object.hasOwn(labels, key) ? clean(labels[key]!) : "";
  const out = new Map<string, KidsChoice>();
  for (const p of capture.positions) {
    const role = label(`position:${p.id}`);
    const id = unit === "team" ? p.team_id : role ? roleKey(role) : null;
    if (!id || !validId(capture.system, id)) continue;
    const known = out.get(id);
    if (known) { if (role && !known.roles.includes(role)) known.roles.push(role); continue; }
    out.set(id, { id, name: unit === "team" ? label(`team:${id}`) : role, roles: role ? [role] : [] });
  }
  return [...out.values()].map(c => ({ ...c, name: c.name || c.roles.join(", ") || "A team without a name" }));
}
/** The positions of one check a mark covers: B1 Church, every role of the team; Breeze, every role of that name. */
function covered(capture: SystemCapture, id: string): string[] {
  const labels = labelsOf(capture);
  return capture.positions.filter(p => KIDS_UNIT[capture.system] === "team" ? p.team_id === id
    : Object.hasOwn(labels, `position:${p.id}`) && roleKey(labels[`position:${p.id}`]!) === id).map(p => p.id);
}

/**
 * What a church on B1 Church or Breeze marked, as a kids question on this Mac matches findings to it (harness compose.ts
 * kidsQuestion): each mark's finding team id (`kidsTeamId`) and name, and, for a Breeze role, the role's key, so the
 * role's own findings (which carry no team) are about it too. Local only, like every name a check read.
 */
export interface KidsMarked { team_id: string; name?: string; role?: string }
export function kidsMarked(capture: SystemCapture, rules: Pick<SundayRules, "systemKids"> | null | undefined): KidsMarked[] {
  const choices = new Map(kidsChoices(capture).map(c => [c.id, c.name]));
  return systemKidsMarks(rules, placeholderScope(capture)).map(m => {
    const name = choices.get(m.id) ?? m.name;
    return { team_id: kidsTeamId(capture.system, m.id), ...(name ? { name } : {}), ...(KIDS_UNIT[capture.system] === "role" ? { role: m.id } : {}) };
  });
}

export interface SystemKidsContext {
  /** The service's time as its findings say it: null for a service with no time of day, or one not known. */
  interval: ServingInterval | null;
  /** The service's words (coverage.ts `day`). */
  day: DayWords;
}
export interface SystemKidsResult { findings: Finding[]; not_checked: string[] }
/** The first line of What I didn't check when the counts weren't made: kids questions in Ask look for it (compose.ts). */
export const kidsUncounted = (unit: KidsUnit) => `Kids ${unit} counts weren't checked, because who is scheduled didn't fully load.`;

/**
 * The kids rule for one check of a church on B1 Church or Breeze, from the marks its Church rules keep for that church
 * (`rules.systemKids`): one finding for each mark with fewer people who accepted than the rule asks, and what wasn't
 * counted. The service is one time (`ctx.interval`), except for a B1 Church team whose every role has a time of its own
 * on a plan with several service times: then one finding for each of those times with fewer than the rule asks, at that
 * time (issue 50). Only from roles and answers read whole: from a read cut short, "no one accepted" could be untrue.
 * Nothing when nothing is marked.
 */
export function systemKidsFindings(capture: SystemCapture, rules: Pick<SundayRules, "systemKids"> | null | undefined, ctx: SystemKidsContext): SystemKidsResult {
  const unit = KIDS_UNIT[capture.system];
  const marks = systemKidsMarks(rules, placeholderScope(capture));
  if (!unit || !marks.length) return { findings: [], not_checked: [] };
  const name = SYSTEMS[capture.system].name;
  const d = ctx.day;
  const whole = (part: "positions" | "assignments") => readsFor(capture.system, part).every(w => {
    const reads = capture.reads.filter(r => r.read === w);
    return reads.length > 0 && reads.every(r => r.outcome === "ok");
  });
  if (!whole("positions") || !whole("assignments")) return { findings: [], not_checked: [kidsUncounted(unit)] };
  const choices = new Map(kidsChoices(capture).map(c => [c.id, c.name]));
  const onPlan = marks.filter(m => covered(capture, m.id).length > 0);
  const offPlan = marks.length - onPlan.length;
  const not_checked = offPlan ? [`${plural(offPlan, `kids ${unit}`)} ${offPlan === 1 ? "isn't" : "aren't"} on ${unit === "team" ? `${d.thisOne}'s plan` : `${d.thisOne}'s event`} in ${name}, so ${offPlan === 1 ? "it wasn't" : "they weren't"} counted.`] : [];
  const findings: Finding[] = [];
  const inRole = new Set(capture.assignments.map(a => a.person_id));
  const noRole = new Set(capture.on_service.filter(p => !inRole.has(p))).size;
  /**
   * One count of a mark against its rule, from `here` (the answers on its roles at `interval`, or across the service):
   * its finding, or null when enough accepted. `slot`: what tells this count from the mark's others in the finding's id
   * and key (a time's start and end; null for the service). `how`: B1 Church's line on how its people were counted.
   */
  const count = (min: number, here: readonly SystemAssignment[], label: string, team_id: string, interval: ServingInterval | null,
    slot: string | null, how: string | null): Finding | null => {
    // Each person once: someone who accepted on one of the team's roles is confirmed, whatever they answered on another.
    const confirmed = unique(here.filter(a => a.status === "accepted").map(a => a.person_id));
    if (confirmed.length >= min) return null;
    const yet = (status: "unconfirmed" | "unknown") => here.filter(a => a.status === status && !confirmed.includes(a.person_id));
    // Someone whose answer Ozzie couldn't read on any of these roles may have accepted there: then the count is uncertain,
    // not a fact, even when they haven't answered on another of them (review of issue 50). Said once, as unreadable.
    const maybe = unique(yet("unknown").map(a => a.person_id));
    const waiting = yet("unconfirmed").filter(a => !maybe.includes(a.person_id));
    const asked = unique(waiting.filter(a => a.asked === true).map(a => a.person_id));
    const not_sent = unique(waiting.filter(a => a.asked === false).map(a => a.person_id)).filter(p => !asked.includes(p));
    const unknownSent = unique(waiting.filter(a => a.asked === null).map(a => a.person_id)).filter(p => !asked.includes(p) && !not_sent.includes(p));
    const uncertain = maybe.length > 0 && confirmed.length + maybe.length >= min;
    const pending = [
      ...(asked.length ? [`${asked.length} asked with no answer yet`] : []), ...(not_sent.length ? [`${not_sent.length} not sent yet`] : []),
      ...(unknownSent.length ? [`${unknownSent.length} ${unknownSent.length === 1 ? "hasn't" : "haven't"} answered, and ${name} doesn't say whether the request was sent`] : []),
    ];
    // "At each service" where B1 Church counts across the service (one start time, or no role placed at one of several);
    // "at each service time" where the count is per time: Breeze's one time, or a B1 team counted at each of its times.
    const each = capture.system === "b1" && how !== B1_AT_EACH_TIME ? "service" : "service time";
    return {
      id: `kids:${team_id}:${slot ?? "service"}`, key: JSON.stringify(["too-few-confirmed", team_id, slot]),
      kind: "too-few-confirmed", tone: uncertain ? "look" : "decision",
      position: { id: `kids:${team_id}`, team_id, name: label, interval },
      needed: min, confirmed, asked, not_sent, ...(unknownSent.length ? { waiting: unknownSent } : {}), ...(maybe.length ? { unreadable: maybe } : {}),
      why: [
        `Your Church rules ask for at least ${min} confirmed people on this kids ${unit} at each ${each}.`,
        ...(how ? [how] : []),
        `${name} shows ${confirmed.length === 0 ? "no one" : plural(confirmed.length, "person", "people")} who accepted for ${interval ? "this service time" : d.thisOne}, and Ozzie counts accepted as confirmed.`,
        ...(pending.length ? [`Not answered yet isn't counted as confirmed: ${pending.join(", ")}.`] : []),
        ...(maybe.length ? [`${name} gave an answer Ozzie couldn't read for ${plural(maybe.length, "person", "people")} on this ${unit}, so Ozzie can't count them.`] : []),
        // Someone on the service in no role (Breeze) may be helping here, but nothing says so: said, never counted.
        ...(noRole ? [`${name} lists ${plural(noRole, "person", "people")} on the service with no role; Ozzie doesn't count them on this ${unit}.`] : []),
        `Ozzie counts confirmed people on the ${unit}; it doesn't check ages.`,
      ],
    };
  };
  const several = capture.system === "b1" && capture.service !== null && !rolesShareOneTime(capture.service);
  const timeOf = new Map(capture.positions.flatMap(p => p.time ? [[p.id, p.time] as const] : []));
  for (const mark of onPlan) {
    const roles = covered(capture, mark.id), onRoles = new Set(roles);
    const timed = several ? roles.filter(id => timeOf.has(id)).length : 0;
    const label = choices.get(mark.id) ?? mark.name ?? (unit === "team" ? "A kids team" : "A kids role");
    const team_id = kidsTeamId(capture.system, mark.id);
    const all = capture.assignments.filter(a => onRoles.has(a.position_id));
    // B1 Church places every role of this team at one service time of its own: each time the roles have is counted on
    // its own, in time order, from the answers on the roles at it (issue 50). Each is named by its start and end, so two
    // times sharing a start are told apart and a time's id never changes with another time (review L1). Otherwise the
    // whole service, as one count.
    if (timed > 0 && timed === roles.length) {
      const times = new Map<string, { at: ServingInterval; here: SystemAssignment[] }>();
      for (const id of roles) {
        const t = timeOf.get(id)!;
        const key = `${instant(t.starts_at)}/${instant(t.ends_at)}`;
        const known = times.get(key) ?? { at: { starts_at: t.starts_at, ends_at: t.ends_at }, here: [] };
        known.here.push(...all.filter(a => a.position_id === id));
        times.set(key, known);
      }
      const ordered = [...times.values()].sort((a, b) => instant(a.at.starts_at) - instant(b.at.starts_at) || instant(a.at.ends_at) - instant(b.at.ends_at));
      for (const { at, here } of ordered) {
        const f = count(mark.min_confirmed, here, label, team_id, at, `${at.starts_at}/${at.ends_at}`, B1_AT_EACH_TIME);
        if (f) findings.push(f);
      }
      continue;
    }
    const f = count(mark.min_confirmed, all, label, team_id, ctx.interval, ctx.interval?.starts_at ?? null,
      capture.system !== "b1" ? null : timed > 0 ? B1_SOME_TIMED : B1_ACROSS_THE_SERVICE);
    if (f) findings.push(f);
  }
  return { findings, not_checked };
}

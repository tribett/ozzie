// A Church rules file a person saves and sends themselves, so the staff of one church can share the same rules without
// retyping them (issue 67, owner decisions 2026-12-01: "A rules file you send yourself"; "Rules only; no person entries,
// no notes"). Nothing goes through ozzie.church, and nothing is read from or sent to the church's system.
//
// The file holds only:
//   - the kids-team counts (Planning Center's kids teams, B1 Church's kids teams, Breeze's kids roles),
//   - the notice choices ("Always tell me right away", "Put this in the briefing"), one per kind of finding,
//   - "Stop flagging this" and "Always do this" entries about a team, a role (its position name) or a room.
// Never a correction ("This isn't right") or its typed note, never an entry about one person (`person_id`), never a
// follow-up's workflow or step, never a date or a check. The church's own ids and words for its teams, roles and rooms
// stay in it, so a reader can see what each rule is about.
//
// The parser is strict: a file with any other field, any other type, a person-scoped entry, a correction or a note, or
// more than RULES_FILE_MAX_BYTES, is refused whole. Adding rules from a file matches them by the church's own ids against
// this church's latest check; what this church doesn't have is left out, what is already set isn't added twice, and
// nothing changes until the person presses Add these rules. Pure: no I/O, no clock, no model.
import { backgroundCheckTeamIds, KIDS_MAX_MIN, KIDS_MAX_TEAMS, kidsTeams, withKidsTeam } from "./kids-rules.js";
import { roleKey, systemKidsMarks, withSystemKids } from "./church-systems/kids.js";
import {
  ALWAYS_ACTIONS, alwaysText, canCorrect, FEEDBACK_MAX, feedbackOf, KIND_WORDS, stopText, stoppableKind, urgencyText, withEntry,
  type AlwaysAction, type AlwaysEntry, type FeedbackEntry, type StopEntry, type UrgencyEntry,
} from "./finding-feedback.js";
import type { SundayRules } from "./sunday-capture.js";

/** The schema marker a rules file starts with, and its version. A file with another marker or version is refused. */
export const RULES_FILE_FORMAT = "ozzie-church-rules";
export const RULES_FILE_VERSION = 1;
/** The largest file read or saved: far more than ten kids teams, every notice choice and 200 entries take. */
export const RULES_FILE_MAX_BYTES = 64 * 1024;
/** The systems whose rules a file can hold. Genesis has no service, so it has no rules to share. */
export type RulesFileSystem = "planning-center" | "b1" | "breeze";
export const RULES_FILE_SYSTEMS: readonly RulesFileSystem[] = ["planning-center", "b1", "breeze"];

/** What an entry in the file is about: a team, a role (the church's own position name) or a room. Never a person. */
export interface SharedScope { team_id?: string; position?: string; room_id?: string }
/**
 * The church's own words for the team or room, as the entry said them, so a person reading the file can see what each rule
 * is about. Never a workflow, a step or a date. Adding rules never uses them: every word comes from this church's own check.
 */
export interface SharedLabels { team?: string; room?: string }
/** A kids team (Planning Center, B1 Church) or kids role (Breeze, by its name's key) and its count. */
export interface SharedKids { id: string; min_confirmed: number; name?: string }
export interface SharedNotice { kind: string; level: UrgencyEntry["level"] }
export interface SharedStop { kind: string; scope: SharedScope; labels: SharedLabels }
export interface SharedAlways { kind: string; action: AlwaysAction; scope: SharedScope; labels: SharedLabels }
export interface RulesFile {
  format: typeof RULES_FILE_FORMAT; version: typeof RULES_FILE_VERSION; system: RulesFileSystem;
  kids: SharedKids[]; notices: SharedNotice[]; stop: SharedStop[]; always: SharedAlways[];
}

const PC_ID = /^[1-9]\d{0,19}$/u;
const B1_ID = /^[A-Za-z0-9_-]{1,64}$/u;
/** The team a role with no team carries (B1 Church's untied roles, every Breeze role): church-systems coverage.ts. */
const NO_TEAM = "?";
const NAME_MAX = 120, WORDS_MAX = 300;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
const clean = (s: string) => s.normalize("NFC").replace(/\s+/gu, " ").trim();
/** Shared words: a string with no control characters, at most `max` long once cleaned and never empty. */
const words = (v: unknown, max: number): string | null => {
  if (typeof v !== "string" || v.length > WORDS_MAX * 2 || CONTROL.test(v.replace(/[\t\n\r]/gu, " "))) return null;
  const s = clean(v);
  return s && s.length <= max ? s : null;
};
const kidsIdOk = (system: RulesFileSystem, id: string) => system === "planning-center" ? PC_ID.test(id)
  : system === "b1" ? B1_ID.test(id) : id.length > 0 && id.length <= NAME_MAX && roleKey(id) === id;
const teamIdOk = (system: RulesFileSystem, id: string) => system === "planning-center" ? PC_ID.test(id)
  : system === "b1" ? B1_ID.test(id) || id === NO_TEAM : id === NO_TEAM;
/** The kinds a file may name: the ones Ozzie names in plain words, so nothing else can ride along in a kind. */
const sharedKind = (kind: unknown): kind is string => typeof kind === "string" && Object.hasOwn(KIND_WORDS, kind);

/**
 * The scope each kind's card makes, and the only one a file may hold for it (independent review M1): a role's kinds are
 * about a role on a team (`{team_id, position}`), a missing or unconfirmed lead and a Check-Ins room below a kids rule
 * about a team (`{team_id}`, never a role with no team), a room overlap about a room (`{room_id}`, Planning Center only).
 * Any other kind (a follow-up's step, a group meeting, which are about one person) can't be shared.
 */
const ROLE_KINDS: ReadonlySet<string> = new Set(["needs-people", "pending", "streak", "blockout", "too-few-confirmed", "background-check"]);
const TEAM_KINDS: ReadonlySet<string> = new Set(["lead-missing", "lead-unverified", "checkins-below-rule"]);
const ROOM_KINDS: ReadonlySet<string> = new Set(["room-overlap"]);
const keysAre = (s: Record<string, unknown>, keys: readonly string[]) => Object.keys(s).length === keys.length && keys.every(k => Object.hasOwn(s, k));
/** An entry's scope as the file may hold it for its kind, or null when it is about one person, a follow-up, or any other shape. */
function sharedScope(system: RulesFileSystem, kind: string, scope: unknown): SharedScope | null {
  if (!scope || typeof scope !== "object" || Array.isArray(scope)) return null;
  const s = scope as Record<string, unknown>;
  if (ROLE_KINDS.has(kind)) {
    if (!keysAre(s, ["team_id", "position"]) || typeof s.team_id !== "string" || !teamIdOk(system, s.team_id)) return null;
    // A role is matched by its exact name in the church's system, so its name is kept as it is, never cleaned.
    if (typeof s.position !== "string" || !s.position.trim() || s.position.length > WORDS_MAX || CONTROL.test(s.position)) return null;
    return { team_id: s.team_id, position: s.position };
  }
  if (TEAM_KINDS.has(kind)) {
    if (!keysAre(s, ["team_id"]) || typeof s.team_id !== "string" || s.team_id === NO_TEAM || !teamIdOk(system, s.team_id)) return null;
    return { team_id: s.team_id };
  }
  if (ROOM_KINDS.has(kind)) {
    if (system !== "planning-center" || !keysAre(s, ["room_id"]) || typeof s.room_id !== "string" || !PC_ID.test(s.room_id)) return null;
    return { room_id: s.room_id };
  }
  return null;
}
/** The words an entry keeps beside its scope: the team's for a team, the room's for a room. */
function sharedLabels(scope: SharedScope, labels: unknown): SharedLabels | null {
  if (labels === undefined) return {};
  if (!labels || typeof labels !== "object" || Array.isArray(labels)) return null;
  const l = labels as Record<string, unknown>;
  const allowed = [...(scope.team_id ? ["team"] : []), ...(scope.room_id ? ["room"] : [])];
  if (Object.keys(l).some(k => !allowed.includes(k))) return null;
  const out: SharedLabels = {};
  for (const k of ["team", "room"] as const) if (l[k] !== undefined) { const w = words(l[k], WORDS_MAX); if (!w) return null; out[k] = w; }
  return out;
}
/** What an entry made on this Mac keeps in the file: only the team or room words its scope needs. */
const keptLabels = (scope: SharedScope, labels: { team?: string; room?: string }): SharedLabels => ({
  ...(scope.team_id && labels.team && words(labels.team, WORDS_MAX) ? { team: words(labels.team, WORDS_MAX)! } : {}),
  ...(scope.room_id && labels.room && words(labels.room, WORDS_MAX) ? { room: words(labels.room, WORDS_MAX)! } : {}),
});

const byText = (a: unknown, b: unknown) => JSON.stringify(a).localeCompare(JSON.stringify(b), "en");

/**
 * The rules file for this church's Church rules (`here`: its system, and on B1 Church or Breeze `<system>:<church id>`,
 * where their kids marks are kept). Every entry is checked by the same rules the parser applies, so a file Ozzie saves is
 * always one it can read back; stop and always entries only for a team, role or room in this church's latest check.
 */
export function rulesFileOf(rules: SundayRules, here: RulesHere): RulesFile {
  const { system, church } = here;
  const kids: SharedKids[] = (system === "planning-center"
    ? kidsTeams(rules).map(t => ({ id: t.team_id, min_confirmed: t.min_confirmed, name: t.name }))
    : church?.startsWith(`${system}:`) ? systemKidsMarks(rules, church) : [])
    .filter(k => kidsIdOk(system, k.id))
    .map(k => ({ id: k.id, min_confirmed: k.min_confirmed, ...(k.name && words(k.name, NAME_MAX) ? { name: words(k.name, NAME_MAX)! } : {}) }));
  const entries = feedbackOf(rules);
  const notices = entries.filter((e): e is UrgencyEntry => e.type === "urgency" && sharedKind(e.kind) && canCorrect(e))
    .map((e): SharedNotice => ({ kind: e.kind, level: e.level })).sort(byText);
  const stop = sharedStops(rules, here).flatMap(({ e, scope }): SharedStop[] =>
    inHere(here, scope) ? [{ kind: e.kind, scope, labels: keptLabels(scope, e.labels) }] : []).sort(byText);
  const always = sharedAlways(rules, here).flatMap(({ e, scope }): SharedAlways[] =>
    inHere(here, scope) ? [{ kind: e.kind, action: e.action, scope, labels: keptLabels(scope, e.labels) }] : []).sort(byText);
  return { format: RULES_FILE_FORMAT, version: RULES_FILE_VERSION, system, kids, notices, stop, always };
}
/** The stop entries a file may hold, with the scope it would keep for each: never one about a person or a follow-up. */
const sharedStops = (rules: SundayRules, here: RulesHere) => feedbackOf(rules)
  .filter((e): e is StopEntry => e.type === "stop" && sharedKind(e.kind) && stoppableKind(e.kind))
  .flatMap(e => { const scope = sharedScope(here.system, e.kind, e.scope); return scope ? [{ e, scope }] : []; });
/** The always entries a file may hold, with the scope it would keep for each. */
const sharedAlways = (rules: SundayRules, here: RulesHere) => feedbackOf(rules)
  .filter((e): e is AlwaysEntry => e.type === "always" && sharedKind(e.kind))
  .flatMap(e => { const scope = sharedScope(here.system, e.kind, e.scope); return scope ? [{ e, scope }] : []; });
/**
 * How many stop and always entries a shared file leaves out because their team, role or room isn't in this church's
 * latest check (owner decision 2026-12-02, review N2: said after saving, only when it happens). Entries about one person
 * or a follow-up are never counted: they are never shared, and the sentence above the buttons already says so.
 */
export const rulesLeftOutOfFile = (rules: SundayRules, here: RulesHere): number =>
  [...sharedStops(rules, here), ...sharedAlways(rules, here)].filter(({ scope }) => !inHere(here, scope)).length;
/** The file's text, as it is saved: indented JSON a person can read, ending in a new line. */
export const rulesFileText = (file: RulesFile) => `${JSON.stringify(file, null, 2)}\n`;
/** How many rules a file holds. */
export const rulesInFile = (file: RulesFile) => file.kids.length + file.notices.length + file.stop.length + file.always.length;

/** Why a file can't be added: too large, or not a Church rules file Ozzie can read. */
export type RulesFileProblem = "too-large" | "not-rules";
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const exactly = (v: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) =>
  required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => required.includes(k) || optional.includes(k));
const list = (v: unknown, max: number): unknown[] | null => Array.isArray(v) && v.length <= max ? v : null;
const unique = (keys: string[]) => new Set(keys).size === keys.length;

/**
 * Reads a rules file, strictly: the schema marker and version, the four lists and nothing else, each entry with exactly
 * the fields it may have. A person-scoped entry, a correction, a note, a follow-up's step or anything unknown refuses the
 * whole file, even when the rest would be fine.
 */
export function parseRulesFile(text: unknown): { file: RulesFile } | { problem: RulesFileProblem } {
  const bad = { problem: "not-rules" as const };
  if (typeof text !== "string") return bad;
  if (new TextEncoder().encode(text).length > RULES_FILE_MAX_BYTES) return { problem: "too-large" };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return bad; }
  if (!isObject(raw) || !exactly(raw, ["format", "version", "system", "kids", "notices", "stop", "always"])) return bad;
  if (raw.format !== RULES_FILE_FORMAT || raw.version !== RULES_FILE_VERSION) return bad;
  const system = raw.system;
  if (typeof system !== "string" || !(RULES_FILE_SYSTEMS as readonly string[]).includes(system)) return bad;
  const sys = system as RulesFileSystem;
  const kidsIn = list(raw.kids, KIDS_MAX_TEAMS), noticesIn = list(raw.notices, Object.keys(KIND_WORDS).length);
  const stopIn = list(raw.stop, FEEDBACK_MAX), alwaysIn = list(raw.always, FEEDBACK_MAX);
  if (!kidsIn || !noticesIn || !stopIn || !alwaysIn || stopIn.length + alwaysIn.length > FEEDBACK_MAX) return bad;

  const kids: SharedKids[] = [];
  for (const k of kidsIn) {
    if (!isObject(k) || !exactly(k, ["id", "min_confirmed"], ["name"]) || typeof k.id !== "string" || !kidsIdOk(sys, k.id)) return bad;
    const min = k.min_confirmed;
    if (typeof min !== "number" || !Number.isInteger(min) || min < 1 || min > KIDS_MAX_MIN) return bad;
    const name = k.name === undefined ? null : words(k.name, NAME_MAX);
    if (k.name !== undefined && !name) return bad;
    kids.push({ id: k.id, min_confirmed: min, ...(name ? { name } : {}) });
  }
  const notices: SharedNotice[] = [];
  for (const n of noticesIn) {
    if (!isObject(n) || !exactly(n, ["kind", "level"]) || !sharedKind(n.kind) || !canCorrect({ kind: n.kind })) return bad;
    if (n.level !== "right-away" && n.level !== "briefing") return bad;
    notices.push({ kind: n.kind, level: n.level });
  }
  const stop: SharedStop[] = [];
  for (const s of stopIn) {
    if (!isObject(s) || !exactly(s, ["kind", "scope"], ["labels"]) || !sharedKind(s.kind) || !stoppableKind(s.kind)) return bad;
    const scope = sharedScope(sys, s.kind, s.scope), labels = scope && sharedLabels(scope, s.labels);
    if (!scope || !labels) return bad;
    stop.push({ kind: s.kind, scope, labels });
  }
  const always: SharedAlways[] = [];
  for (const a of alwaysIn) {
    if (!isObject(a) || !exactly(a, ["kind", "action", "scope"], ["labels"]) || !sharedKind(a.kind)) return bad;
    if (!(ALWAYS_ACTIONS as readonly unknown[]).includes(a.action)) return bad;
    const scope = sharedScope(sys, a.kind as string, a.scope), labels = scope && sharedLabels(scope, a.labels);
    if (!scope || !labels) return bad;
    always.push({ kind: a.kind, action: a.action as AlwaysAction, scope, labels });
  }
  if (!unique(kids.map(k => k.id)) || !unique(notices.map(n => n.kind)) || !unique(stop.map(s => JSON.stringify([s.kind, scopeKey(s.scope)])))
    || !unique(always.map(a => JSON.stringify([a.kind, a.action, scopeKey(a.scope)])))) return bad;
  return { file: { format: RULES_FILE_FORMAT, version: RULES_FILE_VERSION, system: sys, kids, notices, stop, always } };
}
const scopeKey = (s: { team_id?: string; position?: string; room_id?: string; person_id?: string; workflow_id?: string; step_id?: string }) =>
  JSON.stringify([s.team_id ?? null, s.position ?? null, s.room_id ?? null, s.person_id ?? null, s.workflow_id ?? null, s.step_id ?? null]);

/**
 * A kids rule in a sentence, as the preview and the suggested rules say it: "Nursery: at least 2 confirmed people at each
 * service time." on Planning Center, which counts at each service time; "… at each service." on B1 Church and Breeze,
 * whose kids sections say it so (system-kids-rules.tsx).
 */
export function kidsRuleText(name: string, min: number, system: RulesFileSystem): string {
  return `${name}: at least ${min} confirmed ${min === 1 ? "person" : "people"} at each ${system === "planning-center" ? "service time" : "service"}.`;
}

/** This church as adding rules sees it: its system and what its latest check has. Names are local only. */
export interface RulesHere {
  system: RulesFileSystem;
  /** `<system>:<church id>` on B1 Church or Breeze, where their kids marks are kept; null on Planning Center. */
  church: string | null;
  /** Each role in this church's latest check: its team id (`?` for none) and the church's own name for it. */
  positions: readonly { team_id: string; name: string }[];
  /** Planning Center Calendar's rooms in the latest check; none elsewhere. */
  rooms: readonly { room_id: string; name: string | null }[];
  /** B1 Church's teams or Breeze's roles the latest check offers to mark (church-systems/kids.ts `kidsChoices`). */
  kidsChoices: readonly { id: string; name: string }[];
  /**
   * Each Planning Center team's service while more than one is watched (team-labels.ts), so the preview tells two teams
   * with the same roles apart as Suggested rules does ("Nursery · Youth Night"). Absent with one service.
   */
  services?: Readonly<Record<string, string>>;
  /**
   * Whether this Planning Center connection includes People, without which the native check reads no background check
   * (sunday_check.rs, review M1). Absent or false: the preview never says a background check will be read.
   */
  peopleGranted?: boolean;
  /**
   * False before this church's first check: nothing is in a check yet, so what is left out is said that way (issue 73).
   * Absent means a check exists.
   */
  checked?: boolean;
}
/**
 * Whether what a scope is about is in this church's latest check: a team by its id, a role by its exact name on that
 * team, a room by its id. Sharing holds only such entries (review L3: a B1 Church or Breeze file never carries another
 * system's), and adding keeps only such entries.
 */
function inHere(here: RulesHere, s: SharedScope): boolean {
  if (s.room_id !== undefined) return here.rooms.some(r => r.room_id === s.room_id);
  if (s.team_id === undefined) return false;
  const roles = here.positions.filter(p => p.team_id === s.team_id);
  return roles.length > 0 && (s.position === undefined || roles.some(p => p.name === s.position));
}
/** One rule the preview lists: what it says, and what it replaces when it changes one already set. */
/** The preview's groups, in its order (owner decision 2026-12-02, review L1). */
export type ImportGroup = "kids" | "notices" | "stop" | "always";
export const IMPORT_GROUPS: readonly ImportGroup[] = ["kids", "notices", "stop", "always"];
export interface ImportLine { group: ImportGroup; text: string; instead?: string }
export interface ImportPlan {
  /** The rules added or changed, in the file's order: kids, notices, stop, always. */
  lines: ImportLine[];
  /** Rules already set here exactly so: not added twice. */
  same: number;
  /** Rules for teams, roles or rooms this church doesn't have (or a file from another system): left out. */
  leftOut: number;
  /** Rules left out because this church already has the most Ozzie keeps (ten kids teams, 200 entries from cards). */
  full: number;
  /**
   * The kids teams being added whose scheduled people the native check would start reading background checks for (Planning
   * Center with People in its connection, the kids rules' background checks on), by id and in this church's own words,
   * so the preview can say so first.
   * Local only: never sent anywhere.
   */
  backgroundCheckTeams: { id: string; said: string }[];
  /** The Church rules once the person presses Add these rules. Nothing is saved before. */
  next: SundayRules;
}
const sameScope = (a: SharedScope, b: { team_id?: string; position?: string; room_id?: string; person_id?: string; workflow_id?: string; step_id?: string }) =>
  scopeKey(a) === scopeKey(b);
const idFor = (parts: unknown[]) => JSON.stringify(parts).slice(0, 600);
const noName = () => undefined;

/**
 * What adding `file` to this church's rules would add and change, and the rules after. A kids count, a stop or always
 * entry is kept only when what it is about is in this church's latest check (`here`), by the church's own ids: a team
 * by its id, a role by its position name on that team, a room by its id, a Breeze role by its name. Notice choices are
 * about a kind of finding, not a team, so they are kept wherever Ozzie names that kind. A file from another system has
 * none of this church's teams, roles or rooms. `at`: when the person pressed Add, for the new entries.
 */
export function planImport(file: RulesFile, rules: SundayRules, here: RulesHere, at: string): ImportPlan {
  const lines: ImportLine[] = [];
  let same = 0, leftOut = 0, full = 0, next = rules;
  const sameSystem = file.system === here.system;
  const teamPositions = new Map<string, string[]>();
  for (const p of here.positions) teamPositions.set(p.team_id, [...new Set([...(teamPositions.get(p.team_id) ?? []), p.name])]);
  const rooms = new Map(here.rooms.map(r => [r.room_id, r.name]));
  const has = (s: SharedScope) => sameSystem && inHere(here, s);
  const added: { id: string; said: string }[] = [];

  // Kids-team counts: on Planning Center a team of the latest check, named by its positions as Church rules lists it; on
  // B1 Church and Breeze a team or role the latest check offers to mark, for this church only.
  const church = here.system === "planning-center" ? null : here.church?.startsWith(`${here.system}:`) ? here.church : null;
  for (const k of file.kids) {
    const name = here.system === "planning-center" ? teamPositions.get(k.id)?.join(", ") : here.kidsChoices.find(c => c.id === k.id)?.name;
    if (!sameSystem || name === undefined || (here.system !== "planning-center" && !church)) { leftOut++; continue; }
    // Said with the team's service while several are watched; kept with the name the kids section keeps.
    const service = here.system === "planning-center" && here.services && Object.hasOwn(here.services, k.id) ? here.services[k.id] : undefined;
    const said = service ? `${name} · ${service}` : name;
    const marked = here.system === "planning-center" ? kidsTeams(next).map(t => ({ id: t.team_id, min_confirmed: t.min_confirmed })) : systemKidsMarks(next, church!);
    const known = marked.find(t => t.id === k.id);
    if (known?.min_confirmed === k.min_confirmed) { same++; continue; }
    if (!known && marked.length >= KIDS_MAX_TEAMS) { full++; continue; }
    next = here.system === "planning-center" ? withKidsTeam(next, k.id, k.min_confirmed, name) : withSystemKids(next, church!, k.id, k.min_confirmed, name);
    lines.push({ group: "kids", text: kidsRuleText(said, k.min_confirmed, here.system), ...(known ? { instead: kidsRuleText(said, known.min_confirmed, here.system) } : {}) });
    if (!known) added.push({ id: k.id, said });
  }

  // Entries from cards: a notice choice replaces the one for its kind; stop and always entries are added beside the others,
  // never pushing an older one out (withEntry keeps at most FEEDBACK_MAX).
  let entries: FeedbackEntry[] = feedbackOf(next), touched = false;
  const add = (entry: FeedbackEntry, line: ImportLine, replaces: boolean) => {
    if (!replaces && entries.length >= FEEDBACK_MAX) { full++; return; }
    entries = withEntry(entries, entry);
    touched = true;
    lines.push(line);
  };
  for (const n of file.notices) {
    const known = entries.find((e): e is UrgencyEntry => e.type === "urgency" && e.kind === n.kind);
    if (known?.level === n.level) { same++; continue; }
    const entry: UrgencyEntry = { type: "urgency", id: idFor(["urgency", n.kind, at]), kind: n.kind, level: n.level, at };
    add(entry, { group: "notices", text: urgencyText(entry), ...(known ? { instead: urgencyText(known) } : {}) }, Boolean(known));
  }
  // Every word an added rule shows or keeps is this church's own, for the id it matched: a team by its positions' names
  // in the latest check (as Church rules names it), a role by its exact name there, a room by Calendar's name for it.
  // Never the file's words (security review of issue 67): a file can't show "Nursery" for a rule that would apply to
  // another team. A room this church's check gives no name for is left out.
  const labelsHere = (s: SharedScope): SharedLabels | null => {
    if (s.room_id !== undefined) { const room = rooms.get(s.room_id); return room?.trim() ? { room } : null; }
    if (s.team_id !== undefined && s.position === undefined) { const team = teamPositions.get(s.team_id)?.join(", "); return team ? { team } : null; }
    return {};
  };
  for (const s of file.stop) {
    const labels = has(s.scope) ? labelsHere(s.scope) : null;
    if (!labels) { leftOut++; continue; }
    if (entries.some(e => e.type === "stop" && e.kind === s.kind && sameScope(s.scope, e.scope))) { same++; continue; }
    const entry: StopEntry = { type: "stop", id: idFor(["stop", s.kind, s.scope, at]), kind: s.kind, scope: { ...s.scope }, labels, at };
    add(entry, { group: "stop", text: stopText(entry, noName) }, false);
  }
  for (const a of file.always) {
    const labels = has(a.scope) ? labelsHere(a.scope) : null;
    if (!labels) { leftOut++; continue; }
    if (entries.some(e => e.type === "always" && e.kind === a.kind && e.action === a.action && sameScope(a.scope, e.scope))) { same++; continue; }
    const entry: AlwaysEntry = { type: "always", id: idFor(["always", a.kind, a.action, a.scope, at]), kind: a.kind, action: a.action, scope: { ...a.scope }, labels, at };
    add(entry, { group: "always", text: alwaysText(entry, noName) }, false);
  }
  if (touched) next = { ...next, feedback: entries };
  // A Planning Center kids team newly added starts the background-check read for its scheduled people when the kids rules
  // ask for background checks (kids-rules.ts backgroundCheckTeamIds, worked out on the rules after adding).
  const reads = here.system === "planning-center" && here.peopleGranted === true ? new Set(backgroundCheckTeamIds(next)) : new Set<string>();
  const backgroundCheckTeams = added.filter(a => reads.has(a.id));
  return { lines, same, leftOut, full, backgroundCheckTeams, next };
}

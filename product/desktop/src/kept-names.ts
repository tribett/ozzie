// The names of the church's roles, rooms, follow-ups, events and services that what this device keeps still says, whatever
// check they came from (Codex review 19, #1): what a check is compared with, What changed, held notices, the jobs' memory
// and write-ups, decisions, corrections, marks, skips, what Today last showed, Church rules, "Moved on to". Every value kept
// here is walked by the shapes those names are kept in, never store by store, so a new store's are kept in as well; a store
// that keeps none is said so in product/desktop/test/kept-names.test.ts, which fails for one it doesn't know. People are kept
// by id alone everywhere, so there are none here. Local only: LocalNames writes nothing (App.tsx `namesHeld`).
import { roleKey } from "../../../core/src/church-systems/kids.js";
import { COMMON_WORDS } from "../../../core/src/harness/fixed.js";
import { LocalNames, type LocalPlace } from "../../../core/src/harness/tools.js";
import { nameRule, serviceOnce } from "../../../core/src/service-names.js";
import { deviceStorage, storedKeys } from "./device-storage.js";

/** `joined`: a text put together for the screen of what may be several roles' names, by the pieces it has. */
interface Names { roles: Set<string>; joined: Map<string, readonly string[]>; places: Map<string, LocalPlace>; services: Set<string> }
const none = (): Names => ({ roles: new Set(), joined: new Map(), places: new Map(), services: new Set() });
const PLACES = { room: "room_id", workflow: "workflow_id", step: "step_id" } as const;
/** How someone's place in a role is said beside its name, in the facts a correction and Today keep ([team, role, status, …], [role, status, …]). */
const STATUS: ReadonlySet<unknown> = new Set(["confirmed", "pending", "C", "U", "D", "other"]);
/**
 * A kids team marked is called by its roles, put together by Church rules ("Greeter, Usher") or by Today's question ("Greeter
 * and Usher"; App.tsx `teamsSeen`): every run of the pieces, so a role with either in its own name is one of them (Codex review 20, #4);
 * of those with several, `notJoined` says which are no role's name.
 */
const teamRoles = (name: string, out: Names) => {
  const parts = name.trim().split(/(, | and )/u);
  for (let i = 0; i < parts.length; i += 2) for (let j = i; j < parts.length; j += 2) if (parts[i]!.trim() && parts[j]!.trim()) out.joined.set(parts.slice(i, j + 1).join("").trim(), i === j ? [] : parts.slice(i, j + 1).filter((_, k) => k % 2 === 0));
};
/**
 * The service "Moved on to …" names: after its day, in brackets, after a dash or after a dot (move-on.ts `movedText`,
 * system-setup.tsx `choiceLine`), whatever its own name has in it; all of it where no day is said.
 */
const movedTo = (line: string): string | undefined => {
  const to = /^Moved on to (.+) because /su.exec(line)?.[1], day = to && /^(?:the next plan|[A-Z][a-z]+day, [A-Z][a-z]+ \d.*?)(?:$| (?:(\()|— |· )(.+)$)/su.exec(to);
  return !to || !day ? to : day[1] ? day[2]!.replace(/\)$/u, "") : day[2];
};

function walk(value: unknown, out: Names): void {
  const role = (name: unknown) => { if (typeof name === "string" && name.trim()) out.roles.add(name.trim()); };
  const place = (kind: LocalPlace["kind"], id: unknown, name: unknown) => {
    if (typeof name === "string" && name.trim()) out.places.set(`${kind} ${String(id)} ${name}`, { kind, id: typeof id === "string" ? id : name, name });
  };
  if (typeof value === "string") {
    // A key or facts, kept as their own text ("[\"need\",…]"), with what Today or a change writes before and after it ("…#2").
    // The example's are none of the church's.
    const own = value.startsWith('["fictional"') ? null : /[[{].*[\]}]/su.exec(value);
    if (own) try { walk(JSON.parse(own[0]), out); } catch { /* only text */ }
    return;
  }
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    if (value[0] === "need") role(value[2]);
    value.forEach((v, i) => { if (i > 0 && i < 3 && STATUS.has(v)) role(value[i - 1]); walk(v, out); });
    return;
  }
  const v = value as Record<string, unknown>;
  if (typeof v["church"] === "string" && v["church"].startsWith('["fictional"')) return;
  for (const key of ["position", "lead_position", "role"]) role(v[key]);
  // (A role by its team; a kids team marked, by its roles, and so a B1 Church team, which is called by them where it has no name; a Breeze role marked, by its own.)
  if (typeof v["name"] === "string" && typeof v["team_id"] === "string") { if ("min_confirmed" in v) teamRoles(v["name"], out); else role(v["name"]); }
  else if (typeof v["name"] === "string" && "min_confirmed" in v) { if (v["id"] === roleKey(v["name"])) role(v["name"]); else teamRoles(v["name"], out); }
  const labels = v["labels"] as Record<string, unknown> | undefined, scope = v["scope"] as Record<string, unknown> | undefined;
  if (labels && typeof labels === "object") {
    // (A rule about a whole team, from a rules file, has it by its roles too: rules-file.ts `labelsHere`.)
    if (typeof labels["team"] === "string" && scope?.["team_id"] !== undefined && scope["position"] === undefined) teamRoles(labels["team"], out); else role(labels["team"]);
    for (const [kind, id] of Object.entries(PLACES)) place(kind as keyof typeof PLACES, scope?.[id], labels[kind]);
  }
  // What a job's write-up says by name (harness-bridge.ts `namesSaid`).
  const said = v["said"] as { roles?: unknown; places?: unknown } | undefined;
  if (Array.isArray(said?.roles)) said.roles.forEach(role);
  if (Array.isArray(said?.places)) for (const p of said.places as Partial<LocalPlace>[]) if (p?.kind) place(p.kind, p.id, p.name);
  // A service watched, or the first one's own name kept with its plan (also-watched, watched-day), watched still or not.
  const service = (name: unknown) => { if (typeof name === "string" && name.trim()) out.services.add(name.trim()); };
  if (typeof v["serviceTypeId"] === "string") service(v["name"]);
  if (typeof v["planId"] === "string") { service(v["service"]); if (v["names"] && typeof v["names"] === "object") Object.values(v["names"]).forEach(service); }
  if (typeof v["line"] === "string") { const to = movedTo(v["line"]); if (to) out.services.add(to); }
  for (const [key, held] of Object.entries(v)) if (!key.startsWith('["fictional"')) { walk(key, out); walk(held, out); }
}
const isKept = (key: string) => key.startsWith("ozzie.") && !key.includes('["fictional"');
/** What each stored text said when last read, and the same of what is held in memory: read again only once it changes. */
const read = new Map<string, string>();
let heldLast: unknown = null;
/** Every name read so far since Ozzie opened: one told, shown or moved on from since is on nobody's list, and still not to be sent. */
let all = none();
let last: { print: string; names: LocalNames } | null = null;
/**
 * These names without the texts that only join several roles' ("Nursery and Preschool" for a team of both), so a question about
 * two of them is about two: each piece is kept in, and the whole only where it is a role's own name, none of its pieces is
 * known to be one, or one of them alone would be sent as typed ("3 and 4", "Sunday and 2", "it and av"; Codex review 22, #2).
 * `known`: the roles of every check held (Codex review 21, #5).
 */
export function notJoined(names: readonly string[], known: readonly string[]): string[] {
  const own = new Set([...all.roles, ...known]), keptAlone = (piece: string) => { const r = nameRule(piece, "question"); return r.count && r.signs === "none" && !r.capitals; };
  return names.filter(n => { const pieces = all.joined.get(n); return own.has(n) || !pieces?.some(piece => own.has(piece)) || !pieces.every(keptAlone); });
}
/** A Stop watching finished: what it forgot is gone from here too, and what is still kept is read again. */
export function forgetKeptNames(): void { read.clear(); heldLast = null; all = none(); }
/**
 * Every such name kept on this device since Ozzie opened, and those of `more` (what is held in memory alone: this Mac's own
 * record of the changes made). The same object while they are the same, so what is made from them is made again only when they change.
 */
export function keptNames(more: unknown = null): LocalNames {
  if (heldLast !== more) { heldLast = more; walk(more, all); }
  try {
    const store = deviceStorage();
    for (const key of store ? storedKeys().filter(isKept) : []) {
      const text = store!.getItem(key);
      if (text !== null && read.get(key) !== text) { read.set(key, text); walk(text, all); }
    }
  } catch { /* storage blocked just now: what was read before stays */ }
  const roles = [...new Set([...all.roles, ...all.joined.keys()])], print = JSON.stringify([roles, [...all.places.keys()], [...all.services]]);
  if (last?.print !== print) last = { print, names: new LocalNames(roles, [...all.places.values()], {}, [], [...all.services].flatMap(n => serviceOnce(n, COMMON_WORDS) ?? [])) };
  return last.names;
}

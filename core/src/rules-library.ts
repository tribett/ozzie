// Suggested rules (issue 68, owner decisions 2026-12-01: "As suggestions inside Church rules"; "Anyone proposes; you
// approve each one"). A small library of ready-made rules ships inside the app (core/rules-library/*.json); each is
// matched against this church's own teams or roles by the church's own words, and added only when the person presses
// Add, as an ordinary Church rule they can change or remove. Nothing is read, sent or learned to make a suggestion: it
// is worked out on this Mac from the latest check Ozzie already made.
//
// A rule is offered only once the owner said yes to it (`owner_yes`, a date); the rest wait in the file. Each rule uses
// only a kind Ozzie already has. Today that is one: a kids-team count, "at least N confirmed people at each service time",
// marked as each system really groups its roles (Planning Center and B1 Church: a team; Breeze: a role, by name).
// Genesis shares no volunteer schedules, so nothing is suggested there. How to propose one: core/rules-library/README.md.
// Pure: no I/O, no clock, no model.
import kidsTeamsText from "../rules-library/kids-teams.json?raw";
import { KIDS_MAX_MIN, KIDS_MAX_TEAMS } from "./kids-rules.js";
import { kidsRuleText, type RulesFileSystem } from "./rules-file.js";

export const LIBRARY_FORMAT = "ozzie-rules-library";
/** The kinds a library rule may be: only kinds Ozzie already checks. */
export const LIBRARY_KINDS = ["kids-count"] as const;
export interface LibraryRule {
  /** A stable name for the rule, lowercase words joined by hyphens. */
  id: string;
  kind: (typeof LIBRARY_KINDS)[number];
  /** The church's own words it fits: a team or role whose name has one of these as a word. */
  words: string[];
  min_confirmed: number;
  /** The rule as Ozzie says it, for a team named like these words: what the owner approves. */
  example: string;
  /** The day the owner said yes to it, or null while it waits. Only rules with a yes are offered. */
  owner_yes: string | null;
}

const RULE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const WORD = /^[\p{Ll}\p{N}]+(?:-[\p{Ll}\p{N}]+)*$/u;
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const exactly = (v: Record<string, unknown>, keys: readonly string[]) => keys.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => keys.includes(k));

/** A library file: its rules, and the words that keep a team or role from any suggestion in it. */
export interface Library { exclude: string[]; rules: LibraryRule[] }
/** Reads a library file strictly: anything out of shape throws, so a bad file can never ship (core/test/rules-library.test.ts). */
export function parseLibraryFile(text: string): Library {
  const fail = (why: string): never => { throw new Error(`Rules library: ${why}`); };
  const raw: unknown = JSON.parse(text);
  if (!isObject(raw) || !exactly(raw, ["format", "version", "exclude", "rules"]) || raw.format !== LIBRARY_FORMAT || raw.version !== 1) fail("not a library file of version 1");
  const exclude = (raw as Record<string, unknown>).exclude;
  if (!Array.isArray(exclude) || exclude.length > 50 || !exclude.every(w => typeof w === "string" && w.length <= 32 && WORD.test(w))) fail("exclude");
  return { exclude: [...exclude as string[]], rules: parseRules((raw as Record<string, unknown>).rules, fail) };
}
/** The rules of a library file. */
export const parseLibrary = (text: string): LibraryRule[] => parseLibraryFile(text).rules;
function parseRules(rules: unknown, fail: (why: string) => never): LibraryRule[] {
  if (!Array.isArray(rules) || rules.length === 0 || rules.length > 50) fail("1 to 50 rules");
  const out: LibraryRule[] = [];
  for (const r of rules as unknown[]) {
    if (!isObject(r) || !exactly(r, ["id", "kind", "words", "min_confirmed", "example", "owner_yes"])) fail("a rule with other fields");
    const { id, kind, words, min_confirmed, example, owner_yes } = r as Record<string, unknown>;
    if (typeof id !== "string" || !RULE_ID.test(id) || id.length > 64 || out.some(o => o.id === id)) fail(`rule id ${String(id)}`);
    if (!(LIBRARY_KINDS as readonly unknown[]).includes(kind)) fail(`${String(id)}: a kind Ozzie doesn't check`);
    if (!Array.isArray(words) || !words.length || words.length > 20 || !words.every(w => typeof w === "string" && w.length <= 32 && WORD.test(w))) fail(`${String(id)}: words`);
    if (typeof min_confirmed !== "number" || !Number.isInteger(min_confirmed) || min_confirmed < 1 || min_confirmed > KIDS_MAX_MIN) fail(`${String(id)}: count`);
    if (typeof example !== "string" || !example || example.length > 200) fail(`${String(id)}: example`);
    if (owner_yes !== null && (typeof owner_yes !== "string" || !DAY.test(owner_yes))) fail(`${String(id)}: owner_yes`);
    out.push({ id: id as string, kind: kind as LibraryRule["kind"], words: [...words as string[]], min_confirmed: min_confirmed as number, example: example as string,
      owner_yes: owner_yes as string | null });
  }
  return out;
}
const SHIPPED = parseLibraryFile(kidsTeamsText);
/** Every rule in the library that ships with the app, offered or waiting. */
export const LIBRARY: readonly LibraryRule[] = Object.freeze(SHIPPED.rules);
/**
 * Words that keep a name from matching any suggestion (review L6, re-review N1): a role or team named for greeting or
 * welcoming families ("Nursery Check-In", "Guest Services") serves at the door, not with the children. A team fits only
 * through its other names, so "Guest Services" with only a "Nursery Check-In" role is offered nothing.
 */
export const EXCLUDE: readonly string[] = Object.freeze(SHIPPED.exclude);
/** The rules offered in Church rules: only those the owner said yes to. */
export const offeredRules = (library: readonly LibraryRule[] = LIBRARY) => library.filter(r => r.owner_yes !== null);

/** The words of a name, lowercase, with "Children's" read as "childrens" and "Pre-K" as "pre-k", "pre" and "k". */
export function wordsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.normalize("NFKC").toLowerCase().replace(/['’]/gu, "").split(/[^\p{L}\p{N}-]+/u)) {
    const word = w.replace(/^-+|-+$/gu, "");
    if (!word) continue;
    out.add(word);
    for (const part of word.split("-")) if (part) out.add(part);
  }
  return out;
}
/** Whether a name fits a library rule: one of the rule's words is a word in it. */
export const fits = (rule: Pick<LibraryRule, "words">, names: readonly string[]) => {
  const have = new Set(names.flatMap(n => [...wordsOf(n)]));
  return rule.words.some(w => have.has(w));
};

/** A team (Planning Center, B1 Church) or role (Breeze) of the latest check that could be marked. */
export interface KidsCandidate {
  /** What a mark holds: Planning Center's team id, B1 Church's group id, a Breeze role's key. */
  id: string;
  /** How Church rules names it. */
  name: string;
  /** The church's own words to match: its name and its roles' names. */
  words: readonly string[];
}
export interface Suggestion { rule: string; id: string; name: string; min_confirmed: number; text: string }
/**
 * The suggestions for this church: each team or role of its latest check that fits an offered rule (the first that
 * fits, in the library's order) and isn't marked yet. Its name and roles' names that have one of the library's `exclude`
 * words aren't matched at all. None once ten are marked, the most Ozzie checks, so Add always adds.
 */
export function kidsSuggestions(system: RulesFileSystem, candidates: readonly KidsCandidate[], marked: ReadonlySet<string>,
  library: readonly LibraryRule[] = offeredRules(), exclude: readonly string[] = EXCLUDE): Suggestion[] {
  if (marked.size >= KIDS_MAX_TEAMS) return [];
  return candidates.flatMap(c => {
    if (marked.has(c.id)) return [];
    // A name or role with an excluded word is left out of the matching, never the whole team: a team with "Nursery" and
    // "Nursery Check-In" still fits through "Nursery" (re-review N1).
    const own = c.words.filter(name => !fits({ words: [...exclude] }, [name]));
    const rule = library.find(r => r.kind === "kids-count" && fits(r, own));
    return rule ? [{ rule: rule.id, id: c.id, name: c.name, min_confirmed: rule.min_confirmed, text: kidsRuleText(c.name, rule.min_confirmed, system) }] : [];
  });
}

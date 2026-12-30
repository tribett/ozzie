// The placeholder boundary (never-list: real people's names never go to a model).
//
// Design: a blocklist can't catch nicknames or names that aren't on the roster, so the model is
// never given free text that a person typed. It only rewords a placeholder-form draft that this
// module produced itself (its own template, or a model reply it has checked), using one of a
// fixed set of choices. The only source text sent is the position name, and if any roster name
// part or a watched service's name appears in it (or it could read as contact details, is too long
// for a note, or holds background-check wording, which never goes to a model), the whole position
// name is replaced with [Role]. Names are put back on this Mac only.
import { backgroundWording, newerCharacter, OZZIES_OWN } from "./harness/background-wording.js";
import { onChurchClock } from "./service-day.js";
import { datesAndNumbersOnly, heldMatches, serviceKey, serviceMatches, serviceNamed, thingMatches, type Thing } from "./service-names.js";
import type { Finding } from "./sunday-brief.js";

export const REWORDINGS = { warmer: "Make it warmer.", shorter: "Make it shorter.", casual: "Make it more casual.", formal: "Make it a little more formal." } as const;
export type Rewording = keyof typeof REWORDINGS;
/**
 * `sunday`: the church-local date (YYYY-MM-DD) of the service checked, on whatever day it is, named when the service time
 * wasn't read. `zone`: the church's time zone, so the service time is on the church's clock (serviceOn).
 */
export interface DraftContext { finding: Finding; person_id: string; sunday?: string | null; zone?: string | null }
export interface DraftModelRequest { system: string; user: string; max_tokens: number }
/** What else Ozzie holds that a role's name may contain: the services watched or held, everyone any check held names, and its rooms, follow-ups, forms, signups, events and groups (harness LocalNames). */
export interface HeldNames { readonly services: readonly string[]; readonly people: Readonly<Record<string, string>>; readonly places?: readonly { readonly name: string }[]; readonly things?: readonly Thing[];
  /** The only service's names, which a question is sent with but a note Ozzie writes isn't (harness LocalNames `asTyped`). */
  readonly asTyped?: readonly string[] }
/** Text in placeholder form that this module produced. Leader-typed text cannot become one. */
export interface PlaceholderDraft { readonly text: string; readonly role: { readonly sent: string; readonly original: string } }

const SYSTEM = [
  "You help a church volunteer coordinator word a short, kind, plain note asking one volunteer whether they can serve.",
  "Reply with only the revised note. Keep each of [Volunteer A], [Role] and [Your name] that appears in the note exactly as written; add no names and no other bracketed text.",
  "Make it easy to say no. No guilt, pressure, flattery, scripture, prayers, blessings, sermons or devotional content. Under 90 words.",
].join(" ");
const LABELS = ["[Volunteer A]", "[Role]", "[Your name]"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
interface OwnWhen {
  readonly phrase: string;
  readonly weekday: string;
  readonly month: number;
  readonly day: number;
  readonly year: number;
  readonly time?: { readonly hour: number; readonly hour24: number; readonly minute: number; readonly half: "A" | "P" };
}
const issued = new WeakSet<PlaceholderDraft>();
const templateWhen = new WeakMap<PlaceholderDraft, OwnWhen | null>();
const mint = (text: string, role: PlaceholderDraft["role"], when: OwnWhen | null = null): PlaceholderDraft => {
  const draft = Object.freeze({ text, role: Object.freeze({ ...role }) });
  issued.add(draft);
  templateWhen.set(draft, when);
  return draft;
};

const NON_ASCII = /[^\x00-\x7f]/u;
const COMPAT_MARK = /\p{M}/u;
const COMPAT_LETTER = /\p{L}/u;
const COMPAT_INVIS = /[\p{Cf}\p{Co}\p{Default_Ignorable_Code_Point}\u2800]/u;
const SAME_SPAN = (s: number, e: number): [number, number] => [s, e];
const lastChar = (s: string): string => {
  if (!s) return "";
  const lo = s.charCodeAt(s.length - 1);
  return s.slice(lo >= 0xdc00 && lo <= 0xdfff && s.length >= 2 ? s.length - 2 : s.length - 1);
};
/**
 * The one normal form shared across held names, questions, roles and notes (Codex review 10, #H1, #H2): NFKC, with
 * any non-letter symbol whose NFKC holds two or more letters ("™" → "TM", "Ⅳ" → "IV", "㎏" → "kg") kept apart from
 * letters it touches so it stays its own word while one-letter forms ("Ⓡ" → "R") stay joined. Maps spans back to
 * the original UTF-16 offsets; pure ASCII takes a zero-allocation fast path.
 */
export function compatMapped(text: string): { readonly norm: string; readonly toOrig: (start: number, end: number) => [number, number] } {
  if (!NON_ASCII.test(text)) return { norm: text, toOrig: SAME_SPAN };
  const chunks: { i: number; j: number; expanded: string; symWord: boolean; invis: boolean }[] = [];
  for (let i = 0; i < text.length;) {
    const first = String.fromCodePoint(text.codePointAt(i)!);
    let j = i + first.length, expanded = first.normalize("NFKC");
    // Decided by the leading character alone, before any combining mark or voicing mark joins it (Codex review 11, #H1).
    const symWord = !COMPAT_LETTER.test(first) && !COMPAT_MARK.test(first) && /\p{L}[^]*\p{L}/u.test(expanded);
    // Join any character whose NFKC interacts with the piece before it, or any mark / mark-only NFKC (half-width voicing marks, Hangul jamo, combining marks).
    while (j < text.length) {
      if (text.charCodeAt(j) < 128) break;
      const next = String.fromCodePoint(text.codePointAt(j)!), nextNorm = next.normalize("NFKC");
      const joined = (expanded + nextNorm).normalize("NFKC");
      if (joined === expanded + nextNorm && !COMPAT_MARK.test(next) && !(nextNorm && [...nextNorm].every(c => COMPAT_MARK.test(c)))) break;
      expanded = joined;
      j += next.length;
    }
    const invis = expanded === "" || [...expanded].every(c => COMPAT_INVIS.test(c));
    chunks.push({ i, j, expanded, symWord, invis });
    i = j;
  }
  let norm = "", lastVisible = "";
  const from: number[] = [], to: number[] = [];
  for (let k = 0; k < chunks.length; k++) {
    const ch = chunks[k]!;
    let piece = ch.expanded;
    if (ch.symWord) {
      const firstOut = String.fromCodePoint(piece.codePointAt(0)!), lastOut = lastChar(piece);
      let m = k + 1;
      while (m < chunks.length && chunks[m]!.invis) m++;
      const nextOut = m < chunks.length ? String.fromCodePoint(chunks[m]!.expanded.codePointAt(0)!) : "";
      const leadSpace = COMPAT_LETTER.test(firstOut) && lastVisible !== "" && (COMPAT_LETTER.test(lastVisible) || COMPAT_MARK.test(lastVisible));
      const trailSpace = COMPAT_LETTER.test(lastOut) && nextOut !== "" && COMPAT_LETTER.test(nextOut);
      if (leadSpace || trailSpace) piece = `${leadSpace ? " " : ""}${piece}${trailSpace ? " " : ""}`;
    }
    for (let n = 0; n < piece.length; n++) { from.push(ch.i); to.push(ch.j); }
    norm += piece;
    if (!ch.invis) lastVisible = lastChar(piece);
  }
  return { norm, toOrig: (s, e) => [from[s] ?? text.length, e > s ? (to[e - 1] ?? text.length) : (from[s] ?? text.length)] };
}
export const compatForm = (text: string): string => NON_ASCII.test(text) ? compatMapped(text).norm : text;

/** Letters that keep their stroke or ligature through NFD, spelled the way people type them without it.
 *  Greek final sigma is unified with sigma. Mirrored natively (name_guard.rs `fold`). */
const PLAIN_LETTERS: Readonly<Record<string, string>> = {
  "ø": "o", "ł": "l", "đ": "d", "ħ": "h", "ı": "i", "ß": "ss", "æ": "ae", "œ": "oe", "þ": "th", "ð": "d", "ς": "σ",
};
/** Comparison form: compatibility-normalized, accents and invisible/private/tag characters removed, apostrophes and
 *  dashes unified, lowercased, then stroked letters and ligatures spelled plainly (ø → o, ß → ss). */
export const fold = (s: string) => s.normalize("NFKC").replace(/[\p{Cf}\p{Co}͏︀-️\u{E0000}-\u{E007F}]/gu, "")
  .normalize("NFD").replace(/\p{M}/gu, "").replace(/[‘’ʼʹ`´]/g, "'").replace(/[‐-―−]/g, "-").toLowerCase()
  .replace(/[øłđħıßæœþðς]/g, c => PLAIN_LETTERS[c]!);
/** Letters of scripts written without spaces between words: their own digits are decimal digits, not unspaced letters (Codex review 10, #L1). */
export const UNSPACED = /(?=\p{L})[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** Every person's name as recorded and in the shared normal form (`compatForm`), with whose it is: a question is read in that form,
 *  so "Thornbury\u2163" must be known as "Thornbury IV" too. Mirrored natively (NameGuard `remember`). */
export const nameForms = (names: Readonly<Record<string, string>>): [id: string, name: string][] =>
  Object.entries(names).flatMap(([id, full]): [string, string][] => { const form = compatForm(full); return form === full ? [[id, full]] : [[id, full], [id, form]]; });
/** Name parts worth matching: the full name, each piece split on spaces/hyphens/apostrophes/dots, and joined forms. */
export function nameTerms(names: Record<string, string>): string[] {
  const terms = new Set<string>();
  for (const [, full] of nameForms(names)) {
    const f = fold(full).trim();
    if (!f) continue;
    const pieces = f.split(/[^\p{L}\p{N}]+/u);
    const joined = f.split(/\s+/u).map(seg => seg.replace(/[^\p{L}\p{N}]+/gu, ""));
    for (const t of [f, ...pieces, ...joined]) if (t.length >= 2 || (t.length >= 1 && UNSPACED.test(t))) terms.add(t);
  }
  return [...terms];
}
/** Matching in folded form, one code point at a time, with a map back to the typed text, so a match replaces exactly the characters typed (ask.ts `hits`). */
export function folded(text: string) {
  let f = "";
  const from: number[] = [], to: number[] = [];
  for (let i = 0; i < text.length;) {
    const size = text.codePointAt(i)! > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + size), piece = fold(ch);
    // Keep trailing combining marks (Thai vowels/tones, Devanagari matras, non-composing accents) inside the matched span.
    if (!piece && f.length && !/\s/u.test(f.at(-1)!) && /\p{M}/u.test(ch)) to[to.length - 1] = i + size;
    for (let k = 0; k < piece.length; k++) { from.push(i); to.push(i + size); }
    f += piece; i += size;
  }
  return { f, from, to };
}
/** The letters and digits of a text or a name in a row: where each is in its folded form (`at`), what stands before it (`gap`), its kind (a spaced
 *  script's letter, an unspaced one's, a digit) and whether it was written as a capital or a small letter. */
function lettersInRow(text: string) {
  const { f, from, to } = folded(text), at: number[] = [], gap: string[] = [], kind: string[] = [], upper: boolean[] = [], lower: boolean[] = [];
  let s = "", last = 0;
  for (const c of f.matchAll(/[\p{L}\p{N}]/gu)) for (let k = 0; k < c[0].length; k++) {
    const i = c.index + k, raw = String.fromCodePoint(text.codePointAt(from[i]!)!);
    at.push(i); gap.push(f.slice(last, i)); kind.push(/\p{N}/u.test(c[0]) ? "n" : UNSPACED.test(c[0]) ? "u" : "l");
    upper.push(/[\p{Lu}\p{Lt}]/u.test(raw)); lower.push(/\p{Ll}/u.test(raw)); s += f[i]!; last = i + 1;
  }
  return { f, from, to, s, at, gap, kind, upper, lower };
}
/** A run of a name's parts as its letters: where it may be parted (`marks`: between its parts, and at a capital inside one), whether it is within
 *  one word of the name or initials that are its words ("A. J. Thornbury"), whether it is only letters ("AJ", "T.J.M."), and that name's other words. */
interface PartedRun { readonly s: string; readonly marks: ReadonlySet<number>; readonly parts: readonly number[]; readonly short: boolean; readonly one: boolean; readonly initials: boolean; readonly letters: boolean; readonly others: readonly string[] }
/** Every run of a name's parts: the whole, and any shorter one with two letters or more of each word it takes in ("a will" of Mary A Will is prose). Kept per name: a church has thousands. */
const partedOf = new Map<string, readonly PartedRun[]>();
function partedRuns(full: string): readonly PartedRun[] {
  const had = partedOf.get(full);
  if (had) return had;
  const n = lettersInRow(full), total = n.s.length, out: PartedRun[] = [];
  // Where a part starts, and where a word of the name does; both start the name.
  const part = n.s.split("").map((_, i) => i === 0 || n.gap[i] !== "" || n.kind[i] !== n.kind[i - 1]), word = n.gap.map((g, i) => i === 0 || /\s/u.test(g));
  const starts = [...part.keys()].filter(i => part[i]), wordStarts = [...word.keys()].filter(i => word[i]);
  const next = (of: readonly number[], i: number) => of.find(x => x > i) ?? total, wordAt = (i: number) => wordStarts.filter(w => w <= i).at(-1)!;
  // A capital inside a part, beside a small letter ("OBrien", "MacDonald"), or in initials of a name that has small letters ("AJ OBrien").
  const joined = (a: number, b: number) => b - a <= 3 && n.upper.slice(a, b).every(Boolean);
  const capital = (i: number) => {
    if (part[i] || !n.upper[i]) return false;
    const a = starts.filter(x => x < i).at(-1)!, b = next(starts, i);
    return n.lower[i - 1]! || (i + 1 < b && n.lower[i + 1]!) || (joined(a, b) && n.lower.some(Boolean));
  };
  const words = wordStarts.map(w => ({ a: w, b: next(wordStarts, w) }));
  for (const a of starts) for (const b of [...starts.filter(x => x > a), total]) {
    const taken = words.filter(w => w.a < b && a < w.b), whole = a === 0 && b === total, initials = !whole && taken.length > 1 && taken.every(w => w.b - w.a === 1 && n.kind[w.a] === "l");
    if (!whole && !initials && taken.some(w => Math.min(w.b, b) - Math.max(w.a, a) < 2)) continue;
    const inside = Array.from({ length: b - a - 1 }, (_, i) => i + 1), parts = inside.filter(i => part[a + i]);
    if (b - a >= 2) out.push({ s: n.s.slice(a, b), marks: new Set(inside.filter(i => part[a + i] || capital(a + i))), parts, one: initials || wordAt(a) === wordAt(b - 1), initials, letters: parts.length === b - a - 1 || joined(a, b),
      short: [0, ...parts].some((p, i) => ([...parts, b - a][i]! - p) < 2), others: words.filter(w => !taken.includes(w) && w.b - w.a >= 2).map(w => n.s.slice(w.a, w.b)) });
  }
  if (partedOf.size > 20_000) partedOf.clear();
  partedOf.set(full, out);
  return out;
}
/** What may stand where a word of a name is parted: with spaces or only them ("Mac Donald", "St. Vale"), or with none ("O'Brien", "Mary-Ann", "A.J."). */
const PARTED = /^[^\S\n\r\v\f\u0085\u2028\u2029]*[.\-_'\u00b7]?[^\S\n\r\v\f\u0085\u2028\u2029]*$/u, PARTED_TIGHT = /^[.\-_'\u00b7]{1,2}$/u, DASHED = /^[.\-_\u00b7]{1,2}$/u;
/** The same with a period among it, whatever the name is recorded in ("A. J." for AJ THORNBURY, "St. Vale" for STVALE; Codex reviews 21, #1, and 25, #1). */
const PERIOD = /^[^\S\n\r\v\f\u0085\u2028\u2029]*[.\u00b7][^\S\n\r\v\f\u0085\u2028\u2029]*$/u;
/** What stands before "AM" or "PM" where they are a time: a number that can be an hour, with minutes or without ("9", "11:30"), never a room's ("42") or one of a longer number. */
const HOUR = /(?<![\p{L}\p{N}]|\d[:.])(?:[01]?\d|2[0-3])(?:[:.][0-5]\d)?\s*$/u;
/** What never stands between two parts of one name in folded text, a line's or a question's end; and what may, whichever part is first: any other few signs, but a label's (Codex review 29, #2). */
export const APART = /[\n\r\v\f\u0085\u2028\u2029?!]/u, BESIDE = /^[^\p{L}\p{N}\n\r\v\f\u0085\u2028\u2029?![\]]{1,3}$/u;
/** What stands before a word that starts a sentence, so its capital says nothing of a name. */
export const SENTENCE = /(?:^|[.?!:;\n\r\v\f\u0085\u2028\u2029\u2026]|\s-)[\s"'(\u201c\u201d]*$/u;
/** What an apostrophe leaves of an ordinary word ("we'll", "I'm"), never the rest of a name (Well, Im). */
const SHORTENED = ["ll", "d", "ve", "re", "m"], LITTLE_ENDS: ReadonlySet<string> = new Set([...SHORTENED, "t", "s", "a", "i"]);
/**
 * Where a person's name is typed with its letters parted otherwise than recorded, in the text's folded form (Codex review 18, #1): two or more words
 * of it however they are parted ("Mary Ann O'Brien" for "MaryAnn OBrien", "A.J. O'Brien"), and one word of it parted at any place, however it is
 * recorded and typed: by a period, a dash or an apostrophe, with spaces or without, or by a space ("St. Vale" for STVALE, "Mary Ann" for Maryann).
 * No one's is only what the sentence says itself (Codex review 25, #1), where the name's other word isn't beside it and it has no capital there:
 *  - everyday words (`common`) apart by a space, a dash or a sentence's end: "will is", "Will. Is it", never "Will Is";
 *  - after a space, a spaced dash or a sentence's end, an everyday word of one or two letters ("Is Rob in?" is not Robin), and before a space or a
 *    spaced dash one that starts the sentence, or before a space and a capital ("Is Abel on?", "When is Abel on?" is not Isabel);
 *  - an everyday word with its own ending ("we'll", "child's" for Childs).
 * Without `common` (no word is known to be everyday) a space or a spaced dash is left to the rules for its parts. Letter by letter it is initials, with periods, or with spaces when they are capitals, whichever they are ("A J", "D T", never "a j team"; Codex reviews 22, #1, and 23, #5). Parted just as recorded is left to the rules for its parts. Mirrored natively (NameGuard `parted`), with ask-parity.json `partedNames`.
 */
export function partedNames(text: string, names: Readonly<Record<string, string>>, common?: ReadonlySet<string>): { a: number; b: number; id: string; s?: boolean }[] {
  const t = lettersInRow(text), size = t.s.length, out: { a: number; b: number; id: string; s?: boolean }[] = [];
  if (!t.gap.slice(1).some(Boolean)) return out;
  const shouted = !t.lower.some(Boolean);
  const edge = (i: number) => i <= 0 || i >= size || t.gap[i] !== "" || t.kind[i] !== t.kind[i - 1];
  // Where a run of letters that starts at `k` ends, a plural or possessive "s" after it included; null inside another word.
  const endOf = (k: number, length: number) => { const e = k + length; return edge(e) ? e : t.s[e] === "s" && edge(e + 1) ? e + 1 : null; };
  for (const [id, full] of nameForms(names)) for (const run of partedRuns(full)) for (let k = t.s.indexOf(run.s); k >= 0; k = t.s.indexOf(run.s, k + 1)) {
    const m = run.s.length, own = t.kind[k] === "u" && t.kind[k + m - 1] === "u" && m >= 3;
    const end = endOf(k, m) ?? (own ? k + m : null);
    // (What follows an apostrophe inside a word is that word's: "What's Zavi" is never Szavi; Codex review 26, #1.)
    if (end === null || !(edge(k) || own) || (k > 0 && t.gap[k] === "'")) continue;
    const breaks = Array.from({ length: m - 1 }, (_, i) => i + 1).filter(i => t.gap[k + i] !== "");
    // (Initials recorded apart and typed together, in capitals: "AJ" for A. J. Thornbury. "AM" and "PM" are a time after its number, never someone's: "A.M.'s"; Codex review 23, #1.)
    const capitals = [0, ...breaks].every(i => t.upper[k + i]), all = t.upper.slice(k, k + m).every(Boolean), time = /^[ap]m/u.test(run.s) && HOUR.test(t.f.slice(0, t.at[k]))
      && (m > 2 ? t.gap[k + 2] !== "" : !(t.s[k + m] === "s" && edge(k + m + 1) && /^\S*$/u.test(t.gap[k + m]!)));
    if (!breaks.length && run.parts.length === m - 1 && !time && all) out.push({ a: t.at[k]!, b: t.at[end - 1]! + 1, id, s: end > k + m });
    if (!breaks.length || breaks.some(i => APART.test(t.gap[k + i]!))) continue;
    if (!run.short && breaks.length === run.parts.length && breaks.every((x, i) => x === run.parts[i])) continue;
    const pieces = [0, ...breaks].map((x, i) => t.s.slice(k + x, k + (breaks[i] ?? m)));
    const letters = breaks.length === m - 1, word = (p: string) => p === "a" || p === "i" || !!common?.has(p);
    const everyday = pieces.every(p => word(p) || ((letters || !run.one) && LITTLE_ENDS.has(p)));
    // (`s`: with a plural or possessive "s" after it.)
    const hit = (a: number, b: number, s = end > k + m) => out.push({ a: t.at[a]!, b: t.at[b - 1]! + 1, id, s });
    if (!run.one) { if (breaks.some(i => run.marks.has(i)) || (m >= 6 && !everyday)) hit(k, end); continue; }
    const initial = (gap: string) => letters && (PERIOD.test(gap) || (capitals && PARTED.test(gap)));
    // (Small letters typed apart are words: a mark counts beside two letters or more of a name that isn't only letters, or between capitals.)
    const gaps = breaks.map((i, n) => ({ close: PARTED.test(t.gap[k + i]!), tight: PARTED_TIGHT.test(t.gap[k + i]!) || initial(t.gap[k + i]!), mark: run.marks.has(i) && !run.initials && (capitals || !run.letters && (pieces[n]!.length > 1 || pieces[n + 1]!.length > 1)) }));
    // (Two letters or initials with only a period between, spaced or not, or a dash, in small letters too, whichever they are: "a.m.", "d. t.", "d-t"; Codex reviews 26, #4, and 27, #3.)
    const dotted = (run.letters || m === 2) && letters && breaks.every(i => PERIOD.test(t.gap[k + i]!) || DASHED.test(t.gap[k + i]!));
    // A small "a" or "i" after a period and a space, with a word of its own after it, is the next sentence's: "plan d. i need two", "plan d. i'd say", never "j. a's" or "j. a?" (Codex review 27, #3).
    const next = letters && /\s$/u.test(t.gap[k + m - 1]!) && /^[ai]$/u.test(pieces.at(-1)!) && !t.upper[k + m - 1] && /^(?:\s+\S|'(?:ll|d|ve|re|m)(?![\p{L}\p{N}]))/u.test(t.f.slice(t.at[end - 1]! + 1));
    // A piece whose capital says it is a name: not in a text all in capitals, not "I", and not where a sentence starts, unless all of the name is in them.
    const starts = [0, ...breaks].map(i => SENTENCE.test(t.f.slice(0, t.at[k + i])));
    const named = [0, ...breaks].map((i, n) => !shouted && (all || (t.upper[k + i]! && pieces[n] !== "i" && !starts[n])));
    // An everyday word with its own ending: "we'll", "don't", "child's".
    const ended = breaks.some((x, i) => t.gap[k + x] === "'" && (pieces[i + 1] === "s" ? word(pieces[i]!) && !named[i] : (!common?.size || word(pieces[i]!)) && (SHORTENED.includes(pieces[i + 1]!) || (pieces[i + 1] === "t" && pieces[i]!.endsWith("n")))));
    const little = (n: number) => pieces[n]!.length <= 2 && word(pieces[n]!) && !named[n], last = breaks.length;
    if (!time && !ended && !next && (gaps.every(g => g.close && g.mark) || (own && gaps.every(g => g.close))
      || (gaps.every(g => g.tight || (g.close && g.mark)) && (!everyday || capitals || dotted || (!letters && breaks.some(i => t.gap[k + i] !== "-"))))
      || (!letters && gaps.every((g, n) => g.tight || (g.close && ((common && !(run.letters && run.marks.size)) || PERIOD.test(t.gap[k + breaks[n]!]!))))
        && (everyday ? capitals && named.slice(1).every(Boolean) : (gaps[last - 1]!.tight || !little(last)) && (gaps[0]!.tight || !little(0) || !(starts[0] || (pieces[0] !== "i" && t.upper[k + breaks[0]!] && /^\s+$/u.test(t.gap[k + breaks[0]!]!)))))))) { hit(k, end); continue; }
    if (time || !gaps.every(g => g.close || g.tight)) continue;
    for (const other of run.others) {
      const after = t.s.startsWith(other, end) && BESIDE.test(t.gap[end] ?? "") ? endOf(end, other.length) : null, before = k - other.length;
      if (after !== null) hit(k, after, after > end + other.length);
      else if (before >= 0 && t.s.startsWith(other, before) && edge(before) && BESIDE.test(t.gap[k]!)) hit(before, end);
    }
  }
  return out;
}
/** A note's own rule for a name parted by a space: no word is taken to be everyday, so only its shortest names are new to it ("jo n"). */
const NO_WORDS: ReadonlySet<string> = new Set();
/** Deliberately broad: substring match for unspaced scripts and 3+ letter parts; letter-only boundaries for 2-letter parts. */
export function containsName(text: string, names: Record<string, string>): boolean {
  const t = fold(text), spaced = t.replace(/\s+/gu, " ");
  // Letters and numbers only, so "R.i.l.e.y" or "Ri ley" still match (4+ letter and unspaced-script terms).
  const compact = t.replace(/[^\p{L}\p{N}]+/gu, "");
  return nameTerms(names).some(term => (UNSPACED.test(term) || term.length >= 4) && compact.includes(term) ||
    (UNSPACED.test(term) || term.length >= 3 ? t.includes(term) || spaced.includes(term)
      : new RegExp(`(?<!\\p{L})${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "u").test(t))) || partedNames(text, names, NO_WORDS).length > 0;
}

/**
 * A role name the note can't carry as it is: one that could read as contact details under the shared contact rule
 * (any run of three or more digits, seven or more digits in all, or an @, raw or NFKC: "Rooms 101, 102 & 103"), which
 * Ozzie managed's reword check refuses, or one too long for a note (ozzie.church takes notes of at most 1,200
 * characters). The template's own words around the role hold no digits or @, so the role alone decides.
 */
const roleUnfit = (name: string) =>
  name.length > 300 ||
  [name, name.normalize("NFKC")].some(text => /\p{Nd}{3}/u.test(text) || (text.match(/\p{Nd}/gu) ?? []).length >= 7 || text.includes("@"));

const DATE = /^\d{4}-\d{2}-\d{2}$/u;
/**
 * When the role is, in a note's words, after the role: the service time Planning Center gave ("on Wednesday, November 25
 * at 7:00 PM"), else the service's own church-local date ("on Wednesday, November 25"), else "at the next service".
 * Never relative to today, and never a fixed Sunday: the service may be on any day (onboarding spec §5, decision 18).
 */
export function serviceOn(finding: Finding, date?: string | null, zone?: string | null): string {
  const interval = finding.position?.interval;
  // `zone`: the church's own, where the caller has it (review of round 5, L7); else this Mac's, as before.
  if (interval) return `on ${new Date(interval.starts_at).toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", ...onChurchClock(zone) })}`;
  const day = date && DATE.test(date) ? new Date(`${date}T12:00:00Z`) : null;
  return day && !Number.isNaN(day.getTime()) ? `on ${day.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })}` : "at the next service";
}

/** Controls, format, private-use, default-ignorable and line-separator characters and the blank braille pattern. */
const HIDDEN_IN_NAME = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}⠀]/u;
/** A hidden character in a position name: HIDDEN_IN_NAME, or one of the background-check list's newer characters (review B3 L-1). */
const hiddenInName = (name: string) => HIDDEN_IN_NAME.test(name) || [...name].some(newerCharacter);
const PICTOGRAPH = /[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}]/u;
/**
 * A hidden character in a note, as the native and ozzie.church reword checks read it (model.rs `hidden_in_note`, web
 * requests.ts `hiddenInNote`): one hiddenInName finds, apart from a line break and the joiners an emoji is spelled with
 * (a variation selector after a pictograph, a digit, # or *, and a zero-width joiner between pictographs).
 */
export function hiddenInNote(note: string): boolean {
  const chars = [...note];
  const pictograph = (c: string | undefined) => c !== undefined && PICTOGRAPH.test(c);
  return chars.some((c, at) => {
    const before = chars[at - 1];
    const joiner = c === "\uFE0E" || c === "\uFE0F" ? pictograph(before) || (before !== undefined && /^[0-9#*]$/u.test(before))
      : c === "\u200D" ? (pictograph(before) || before === "\uFE0F") && pictograph(chars[at + 1]) : false;
    return c !== "\n" && !joiner && hiddenInName(c);
  });
}
/** Every service's names, the only one's too (Codex review 3, H4); one alone is given twice, as service-names.ts counts none for fewer than two. */
const servicesOf = (held: HeldNames): readonly string[] => {
  // (Of the names that can be found: one of only punctuation is none to those rules; Codex review 4, H3.)
  const all = [...held.services, ...(held.asTyped ?? [])].filter(n => serviceKey(n));
  return all.length === 1 ? [all[0]!, all[0]!] : all;
};
/** A watched or held service's name, or a room's, follow-up's, form's, signup's, event's or group's, in a role's name (numbers included: "Room 42 Host" for room "42"; Codex review 7, #5). */
const placeOrService = (text: string, held: HeldNames) => serviceNamed(text, servicesOf(held), { note: true }) || heldMatches(text, (held.places ?? []).map(p => p.name), true).length > 0 || thingMatches(text, held.things ?? [], true).length > 0;
/** A role whose name holds that of a service, room or follow-up Ozzie holds, or of someone only another check names. */
const roleNamesHeld = (role: string, held: HeldNames | null) => held !== null && (placeOrService(role, held) || containsName(role, held.people));
/** The plan's own calendar date, year and (when read) church-local clock time for `ownDateSpans` (Codex review 11, #M4). */
function ownWhen(finding: Finding, date: string | null | undefined, zone: string | null | undefined, when: string): OwnWhen | null {
  if (!when.startsWith("on ")) return null;
  const phrase = when.slice(3), interval = finding.position?.interval;
  if (interval) {
    const d = new Date(interval.starts_at);
    if (Number.isNaN(d.getTime())) return null;
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      weekday: "long", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true, ...onChurchClock(zone),
    }).formatToParts(d).map(p => [p.type, p.value]));
    const hour = Number(parts["hour"]), minute = Number(parts["minute"]);
    const half: "A" | "P" = (parts["dayPeriod"] ?? "").toUpperCase().startsWith("P") ? "P" : "A";
    const hour24 = half === "A" ? (hour === 12 ? 0 : hour) : (hour === 12 ? 12 : hour + 12);
    return { phrase, weekday: parts["weekday"]!, month: Number(parts["month"]), day: Number(parts["day"]), year: Number(parts["year"]), time: { hour, hour24, minute, half } };
  }
  const day = date && DATE.test(date) ? new Date(`${date}T12:00:00Z`) : null;
  if (!day || Number.isNaN(day.getTime())) return null;
  return { phrase, weekday: day.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }), month: day.getUTCMonth() + 1, day: day.getUTCDate(), year: day.getUTCFullYear() };
}
const SHORT_WEEKDAYS: Readonly<Record<string, readonly string[]>> = {
  sunday: ["sun"], monday: ["mon"], tuesday: ["tue", "tues"], wednesday: ["wed"],
  thursday: ["thu", "thur", "thurs"], friday: ["fri"], saturday: ["sat"],
};
type DateTok =
  | { kind: "weekday"; full: boolean; start: number; end: number }
  | { kind: "month" | "year" | "wrong-year" | "the" | "of" | "on"; start: number; end: number }
  | { kind: "day"; ordinal: boolean; start: number; end: number };
/** A place/number label directly before a date or time ("Room 22", "#22", "Suite 22"): never excuse what follows it (Codex review 13, #H3). */
const PLACE_BEFORE = /(?:(?<![\p{L}\p{Nd}])(?:room|rm\.?|hall|suite|table|booth|bldg\.?|building|classroom|unit|office|studio|loft|chapel|annex|wing|floor|level|door|gate|area|section|space|station|lot|bay|pod|zone|no\.?|number)\s+|#\s*)$/iu;
/** What may stand directly before a bare leading cardinal day ("22 November") or bare leading year ("2026, November the 22nd") without room-number ambiguity (Codex review 13, #H3). */
const DATE_INTRO_BEFORE = /(?:^|[.,;:!?(\u2014\u2013-]\s*|(?<![\p{L}\p{Nd}])(?:on|for|this|by|before|after|until|till|since|from|to|around|through|about|or|and|serve|help|greet|cover|host|lead|join|available|free|open|needed|scheduled|is|was|are)\s+)$/iu;
/** Genuine written dates of the plan's own date in `line`: day and month beside each other (with "the", "of", a comma
 *  or the weekday between only where people write it), at most one span per contiguous cluster (nearest the month when
 *  a part repeats), and never excusing an ambiguous room number beside a date (Codex review 12, #L1; review 13, #H3). */
function writtenDateRuns(line: string, when: OwnWhen): [number, number][] {
  const wdFull = when.weekday.toLowerCase(), wdShort = SHORT_WEEKDAYS[wdFull] ?? [];
  const moFull = MONTHS[when.month - 1]!.toLowerCase();
  const moShort = when.month === 5 ? [] : when.month === 9 ? ["sep", "sept"] : [moFull.slice(0, 3)];
  const dayRe = new RegExp(`^${when.day < 10 ? `0?${when.day}` : String(when.day)}(st|nd|rd|th)?$`, "u");
  const yearStr = String(when.year);
  const classify = (m: RegExpExecArray): DateTok | null => {
    const start = m.index, rawEnd = start + m[0].length, lo = m[0].toLowerCase();
    const abbrEnd = line[rawEnd] === "." ? rawEnd + 1 : rawEnd;
    if (lo === wdFull) return { kind: "weekday", full: true, start, end: rawEnd };
    if (wdShort.includes(lo)) return { kind: "weekday", full: false, start, end: abbrEnd };
    if (lo === moFull) return { kind: "month", start, end: rawEnd };
    if (moShort.includes(lo)) return { kind: "month", start, end: abbrEnd };
    const dm = dayRe.exec(lo);
    if (dm) return { kind: "day", ordinal: Boolean(dm[1]), start, end: rawEnd };
    if (lo === yearStr) return { kind: "year", start, end: rawEnd };
    if (/^\d{4}$/u.test(lo)) return { kind: "wrong-year", start, end: rawEnd };
    if (lo === "the" || lo === "of" || lo === "on") return { kind: lo, start, end: rawEnd };
    return null;
  };
  const spans: [number, number][] = [];
  const flush = (cluster: readonly DateTok[]) => {
    if (!cluster.length || cluster.some(t => t.kind === "wrong-year")) return;
    const len = cluster.length;
    const comma = cluster.map((t, i) => i > 0 && line.slice(cluster[i - 1]!.end, t.start).includes(","));
    const isPlaceBefore = (idx: number) => PLACE_BEFORE.test(line.slice(0, cluster[idx]!.start));
    const isIntroBefore = (idx: number) => DATE_INTRO_BEFORE.test(line.slice(0, cluster[idx]!.start));

    const months = cluster.flatMap((t, i) => t.kind === "month" ? [i] : []);
    if (months.length) {
      type Cand = { lo: number; hi: number; explicitDay: boolean; dist: number; parts: number };
      const cands: Cand[] = [];
      const addCore = (lo0: number, hi0: number, monthIdx: number, dayIdx: number, hasWd0: boolean, explicitDay: boolean, bareLeadDay0: boolean) => {
        let lo = lo0, hi = hi0, hasWd = hasWd0, hasYr = false, bareLeadDay = bareLeadDay0, bareLeadYr = false, parts = hasWd ? 3 : 2;
        if (!hasWd && lo >= 1 && cluster[lo - 1]!.kind === "weekday" && !isPlaceBefore(lo - 1)) {
          lo--; hasWd = true; bareLeadDay = false; parts++;
        }
        const beforeYr = lo;
        if (!hasYr && lo >= 1 && cluster[lo - 1]!.kind === "year") {
          lo--; hasYr = true; bareLeadYr = true; parts++;
        }
        if (lo >= 1 && !comma[lo] && cluster[lo - 1]!.kind === "on" && !isPlaceBefore(lo - 1)) {
          lo--; bareLeadDay = false; bareLeadYr = false;
        }
        if (bareLeadYr && (isPlaceBefore(lo) || !isIntroBefore(lo))) {
          lo = beforeYr; hasYr = false; bareLeadYr = false; parts--;
        }
        for (let step = 0; step < 2; step++) {
          if (!hasWd && hi + 1 < len && cluster[hi + 1]!.kind === "weekday") { hi++; hasWd = true; parts++; continue; }
          if (!hasYr && hi + 1 < len && cluster[hi + 1]!.kind === "year") { hi++; hasYr = true; parts++; continue; }
          if (!hasYr && hi + 2 < len && !comma[hi + 1] && cluster[hi + 1]!.kind === "of" && !comma[hi + 2] && cluster[hi + 2]!.kind === "year") { hi += 2; hasYr = true; parts++; continue; }
          break;
        }
        if (isPlaceBefore(lo)) return;
        if (bareLeadDay && !isIntroBefore(lo)) return;
        cands.push({ lo, hi, explicitDay, dist: Math.abs(dayIdx - monthIdx), parts });
      };
      for (const m of months) {
        // Month-first: "November 22", "Nov. 22nd", "November the 22nd", "November, Sunday the 22nd".
        if (m + 1 < len && !comma[m + 1]) {
          const next = cluster[m + 1]!;
          if (next.kind === "day") addCore(m, m + 1, m, m + 1, false, next.ordinal, false);
          else if (next.kind === "the" && m + 2 < len && !comma[m + 2] && cluster[m + 2]!.kind === "day" && (cluster[m + 2] as Extract<DateTok, { kind: "day" }>).ordinal) {
            addCore(m, m + 2, m, m + 2, false, true, false);
          }
        }
        if (m + 1 < len && cluster[m + 1]!.kind === "weekday") {
          if (m + 3 < len && !comma[m + 2] && cluster[m + 2]!.kind === "the" && !comma[m + 3] && cluster[m + 3]!.kind === "day" && (cluster[m + 3] as Extract<DateTok, { kind: "day" }>).ordinal) {
            addCore(m, m + 3, m, m + 3, true, true, false);
          } else if (m + 2 < len && !comma[m + 2] && cluster[m + 2]!.kind === "day" && (cluster[m + 2] as Extract<DateTok, { kind: "day" }>).ordinal) {
            addCore(m, m + 2, m, m + 2, true, true, false);
          }
        }
        // Day-first: "22 November", "22nd November", "the 22nd of November", "22nd of November" (never with a comma or weekday between).
        if (m >= 1 && !comma[m] && cluster[m - 1]!.kind === "day") {
          const d = cluster[m - 1] as Extract<DateTok, { kind: "day" }>;
          if (m >= 2 && !comma[m - 1] && cluster[m - 2]!.kind === "the" && d.ordinal) addCore(m - 2, m, m, m - 1, false, true, false);
          else addCore(m - 1, m, m, m - 1, false, d.ordinal, !d.ordinal);
        }
        if (m >= 2 && !comma[m] && cluster[m - 1]!.kind === "of" && !comma[m - 1] && cluster[m - 2]!.kind === "day") {
          const d = cluster[m - 2] as Extract<DateTok, { kind: "day" }>;
          if (m >= 3 && !comma[m - 2] && cluster[m - 3]!.kind === "the" && d.ordinal) addCore(m - 3, m, m, m - 2, false, true, false);
          else addCore(m - 2, m, m, m - 2, false, true, false);
        }
      }
      if (cands.length) {
        cands.sort((a, b) => Number(b.explicitDay) - Number(a.explicitDay) || a.dist - b.dist || b.parts - a.parts || b.lo - a.lo);
        const best = cands[0]!;
        spans.push([cluster[best.lo]!.start, cluster[best.hi]!.end]);
        return;
      }
    }
    // Without a valid month+day date: at most one standalone "the <day><ord>" (optionally after a full weekday) or one standalone full weekday.
    const theOrd = cluster.findIndex((t, idx) => t.kind === "day" && t.ordinal && idx > 0 && !comma[idx] && cluster[idx - 1]!.kind === "the");
    if (theOrd >= 0) {
      let lo = theOrd - 1;
      if (lo >= 1 && cluster[lo - 1]!.kind === "weekday" && (cluster[lo - 1] as Extract<DateTok, { kind: "weekday" }>).full && !isPlaceBefore(lo - 1)) lo--;
      if (lo >= 1 && !comma[lo] && cluster[lo - 1]!.kind === "on" && !isPlaceBefore(lo - 1)) lo--;
      if (!isPlaceBefore(lo)) spans.push([cluster[lo]!.start, cluster[theOrd]!.end]);
      return;
    }
    const wd = cluster.findIndex((t, idx) => t.kind === "weekday" && t.full && !isPlaceBefore(idx));
    if (wd >= 0) {
      const lo = wd >= 1 && !comma[wd] && cluster[wd - 1]!.kind === "on" && !isPlaceBefore(wd - 1) ? wd - 1 : wd;
      spans.push([cluster[lo]!.start, cluster[wd]!.end]);
    }
  };
  let cluster: DateTok[] = [];
  const reset = () => { flush(cluster); cluster = []; };
  for (const m of line.matchAll(/[\p{L}\p{Nd}]+/gu)) {
    const tok = classify(m);
    if (!tok) { reset(); continue; }
    const prev = cluster.at(-1);
    if (prev && !/^(?:\s*,\s*|\s+)$/u.test(line.slice(prev.end, tok.start))) reset();
    cluster.push(tok);
  }
  reset();
  return spans;
}
/** Where the note's own date and time stand in `line`: as the template wrote them, as a genuine written date
 *  ("Sunday, November the 22nd, 2026", "the 22nd of November", "November, Sunday the 22nd", "the 22nd", its weekday),
 *  in numeric form ("11/22", "2026-11-22") and its clock time ("9:30am", "9.30", "9 AM" on the hour),
 *  each only where it stands alone with the plan's own year and not right after a room/place label (Codex review 8, #3; review 10, #H3, #M3; review 11, #M4; review 12, #L1; review 13, #H3). */
function ownDateSpans(line: string, when: OwnWhen | null): [number, number][] {
  if (!when) return [];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/\s+/gu, "\\s+");
  const { phrase, month, day, year, time } = when;
  const mNum = month < 10 ? `0?${month}` : String(month), dNum = day < 10 ? `0?${day}` : String(day);
  const yy = String(year).slice(-2), noOtherYr = `(?!,?\\s+(?!${year}(?!\\p{Nd}))\\d{4}(?!\\p{Nd}))`;
  const all = [
    ...(time ? [`(?<![\\p{L}\\p{Nd}])(?:on\\s+)?${esc(phrase)}(?![\\p{L}\\p{Nd}])${noOtherYr}`] : []),
    `(?<![\\p{L}\\p{Nd}/-])${mNum}/${dNum}(?:/(?:${year}|${yy}))?(?![\\p{L}\\p{Nd}]|/\\p{Nd})${noOtherYr}`,
    `(?<![\\p{L}\\p{Nd}/-])${mNum}-${dNum}(?:-(?:${year}|${yy}))?(?![\\p{L}\\p{Nd}]|-\\p{Nd})${noOtherYr}`,
    `(?<![\\p{L}\\p{Nd}/-])${year}-${mNum}-${dNum}(?![\\p{L}\\p{Nd}]|-\\p{Nd})`,
    `(?<![\\p{L}\\p{Nd}/-])${year}/${mNum}/${dNum}(?![\\p{L}\\p{Nd}]|/\\p{Nd})`,
  ];
  if (time) {
    const h12 = time.hour < 10 ? `0?${time.hour}` : String(time.hour), mm = String(time.minute).padStart(2, "0");
    const half = `\\s*${time.half}\\.?M\\.?`, other = `\\s*${time.half === "A" ? "P" : "A"}\\.?M\\.?`;
    all.push(`(?<![\\p{L}\\p{Nd}:.])${h12}[:.]${mm}(?:${half})?(?![\\p{L}\\p{Nd}]|[:.]\\p{Nd}|${other}(?![\\p{L}\\p{Nd}]))`);
    if (time.hour24 !== time.hour) {
      const h24 = time.hour24 < 10 ? `0?${time.hour24}` : String(time.hour24);
      all.push(`(?<![\\p{L}\\p{Nd}:.])${h24}[:.]${mm}(?![\\p{L}\\p{Nd}]|[:.]\\p{Nd}|\\s*[AP]\\.?M\\.?(?![\\p{L}\\p{Nd}]))`);
    }
    if (time.minute === 0) all.push(`(?<![\\p{L}\\p{Nd}:.])${h12}${half}(?![\\p{L}\\p{Nd}])`);
  }
  const prevWrongYr = (at: number) => {
    const m = /(?<![\p{Nd}])(\d{4}),?\s+$/u.exec(line.slice(0, at));
    return m !== null && m[1] !== String(year);
  };
  return [
    ...writtenDateRuns(line, when),
    ...all.flatMap(p => [...line.matchAll(new RegExp(p, "giu"))].filter(m => !prevWrongYr(m.index) && !PLACE_BEFORE.test(line.slice(0, m.index))).map((m): [number, number] => [m.index, m.index + m[0].length])),
  ];
}
/** Any held service, room, follow-up, form, signup, event or group in `line` outside the note's own date and time (Codex review 10, #H3, #M3): one named only by a day,
 *  date or time too, which the owner lets go as typed in a question alone (2026-12-26; Codex review 14, #2). Its day beside its time ("Sunday at 9:30 AM") is one span of them. */
function heldOutsideDate(line: string, held: HeldNames, own: readonly [number, number][]): boolean {
  const spans: [number, number][] = [];
  for (const [s, e] of [...own].sort((a, b) => a[0] - b[0])) {
    const last = spans.at(-1);
    if (last && (s <= last[1] || /^[^\p{L}\p{N}]*(?:at\s+)?$/iu.test(line.slice(last[1], s)))) last[1] = Math.max(last[1], e);
    else spans.push([s, e]);
  }
  const outside = (m: { readonly start: number; readonly end: number }) => !spans.some(([s, e]) => m.start >= s && m.end <= e);
  const services = servicesOf(held), places = (held.places ?? []).map(p => p.name), things = held.things ?? [];
  return (services.length > 0 && serviceMatches(line, services, { note: true }).some(outside))
    || (places.length > 0 && heldMatches(line, places, true).some(outside))
    || (things.length > 0 && thingMatches(line, things, true).some(outside));
}
/** Replaces a role in a note regardless of case, spacing or NFKC spelling, only where [Role] stays standalone (Codex review 8, #3; review 10, #H2). */
function replaceRole(text: string, role: string): string {
  const parts = compatForm(role).trim().split(/\s+/u).filter(Boolean);
  if (!parts.length) return text;
  const { norm, toOrig } = compatMapped(text);
  const piece = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/['\u2018\u2019\u02bc\u02b9`\u00b4]/gu, "['\u2018\u2019\u02bc\u02b9`\u00b4]").replace(/[-\u2010-\u2015\u2212]/gu, "[-\\u2010-\\u2015\\u2212]");
  const spans: [number, number][] = [];
  for (const m of norm.matchAll(new RegExp(parts.map(piece).join("\\s+"), "giu"))) {
    const [s, e] = toOrig(m.index, m.index + m[0].length);
    const before = [...text.slice(Math.max(0, s - 2), s)].pop();
    const after = text.slice(e);
    if ((before === undefined || /[\s("'\u201C\u2018]/u.test(before)) && /^[,.!?:;)"'\u201D\u2019]*(?:\s|$)/u.test(after)) spans.push([s, e]);
  }
  return spans.reduceRight((t, [s, e]) => `${t.slice(0, s)}[Role]${t.slice(e)}`, text);
}
/** Ozzie's own first wording, already in placeholder form. `held`: the names of every check held (buildRewordRequest looks again). */
export function templateDraft(ctx: DraftContext, names: Record<string, string>, held: HeldNames | null = null): PlaceholderDraft {
  const original = ctx.finding.position?.name ?? "a role";
  // [Role] is restored to the exact role name on this Mac. A position named with background-check wording ("Security
  // Screening") or holding a hidden character ("Security⠀Screening") is sent as [Role] too, so the note can still be
  // reworded: the native and ozzie.church checks refuse both (owner decision 2026-11-14; reviews B L4, B2 M-1). So is
  // one named exactly as one of Ozzie's own sentences, which holds the wording once it is inside a note (review B3 N-1).
  // And one that is only days, dates, times or numbers ("7", "Mon-Fri"): the same in a question or not, kept in here (owner decision 2026-12-27; Codex review 15, #1).
  const role = containsName(original, names) || roleUnfit(original) || hiddenInName(original) || OZZIES_OWN.includes(original)
    || backgroundWording(original) || datesAndNumbersOnly(original) || roleNamesHeld(original, held) ? "[Role]" : original;
  const when = serviceOn(ctx.finding, ctx.sunday, ctx.zone);
  return mint([
    "Hi [Volunteer A],",
    // The service's own date, never "this week" or "this Sunday": the note may go out weeks before it.
    `We still need someone for ${role} ${when}. Would you be able to help?`,
    "It's completely fine to say no. Just let me know either way so we can plan.",
    "Thank you,\n[Your name]",
  ].join("\n\n"), { sent: role, original }, ownWhen(ctx.finding, ctx.sunday, ctx.zone, when));
}

/**
 * The request for one rewording. `held`, as it is now: a note begun before Ozzie knew the service in its role's name is
 * sent with [Role] too, and the whole wording is always searched for held names outside the note's own date and time.
 */
export function buildRewordRequest(draft: PlaceholderDraft, choice: Rewording, names: Record<string, string>, held: HeldNames | null = null): DraftModelRequest {
  if (!issued.has(draft)) throw new Error("Only Ozzie's own placeholder wording can be sent for rewording.");
  if (!Object.hasOwn(REWORDINGS, choice)) throw new Error("Choose one of the offered rewording options.");
  const late = draft.role.sent !== "[Role]" && roleNamesHeld(draft.role.sent, held);
  const text = late ? replaceRole(draft.text, draft.role.sent) : draft.text;
  const words = text.split(/\[(?:Volunteer A|Role|Your name)\]/).join(" ");
  // Always search the whole wording across line breaks; only the note's own date and time are excused (Codex review 10, #H3, #M3).
  const line = words.replace(/[\n\r\v\f\u0085\u2028\u2029]+/gu, " ");
  if (containsName(words, names) || (held !== null && (containsName(words, held.people) || heldOutsideDate(line, held, ownDateSpans(line, templateWhen.get(draft) ?? null))))) {
    throw new Error("A name was present in the draft request, so nothing was sent.");
  }
  return { system: SYSTEM, user: `${REWORDINGS[choice]}\n\nNote:\n${text}`, max_tokens: 400 };
}

export const BOOKS = "gen|exod?|lev|num|deut|josh|judg|ruth|sam|kgs|kings|chr|chron|ezra|neh|esth|job|ps|prov|eccl?|song|isa|jer|lam|ezek|dan|hos|joel|amos|obad|jonah|mic|nah|hab|zeph|hag|zech|mal|matt?|mark|luke|john|acts|rom|cor|gal|eph|phil|col|thess|tim|titus|philem|heb|james|jas|pet|jude|rev";
// Religious content, or a scripture reference ("John 3:16", "1 Cor 13:4") — a book name is required, so "at 9:30" is fine.
export const NOT_OURS = new RegExp(`\\b(pray\\w*|sermon\\w*|devotion\\w*|scripture\\w*|bless\\w*|psalm\\w*|amen|homil\\w*|gospel\\w*|bible\\w*|verse\\w*|god|lord|jesus|christ)\\b|\\b(?:[1-3]\\s?)?(?:${BOOKS})[a-z]*\\.?\\s\\d{1,3}:\\d{1,3}\\b`, "i");
/** Labels may only touch whitespace/edges, an opening quote or bracket before, or closing punctuation then whitespace after. */
const STANDALONE = /(?<=^|[\s("'\u201C\u2018])\[(?:Volunteer A|Role|Your name)\](?=[,.!?:;)"'\u201D\u2019]*(?:\s|$))/gu;
const labelsStandalone = (text: string) => (text.match(/\[(?:Volunteer A|Role|Your name)\]/g) ?? []).length === (text.match(STANDALONE) ?? []).length;
/** Check a model reply before anyone sees it. Rejected replies are never shown or restored. */
export function acceptModelReply(reply: string, previous: PlaceholderDraft, names: Record<string, string>): PlaceholderDraft {
  if (!issued.has(previous)) throw new Error("Unknown draft.");
  // Line endings and tabs as a note spells them, so a reply with "\r\n" or a tab can be reworded again (review B3 L-3).
  const text = reply.normalize("NFKC").replace(/[\p{Cf}\p{Co}]/gu, "").replace(/\r\n?/gu, "\n").replace(/\t/gu, " ").trim();
  const brackets = text.match(/\[[^\]]*\]/g) ?? [];
  if (!text || text.length > 1200) throw new Error("The reworded draft wasn't usable. Your current draft is unchanged.");
  // Never kept: what the next "Change the wording" would refuse before sending (model.rs `check_draft`, web
  // `checkReword`): a hidden character, or background-check wording, which never goes to a model.
  if (hiddenInNote(text) || backgroundWording(text)) throw new Error("The reworded draft wasn't usable. Your current draft is unchanged.");
  // An added or dropped [Role] is harmless: it restores to the original role name on this Mac.
  if (!text.includes("[Volunteer A]") || brackets.some(b => !LABELS.includes(b)) || !labelsStandalone(text))
    throw new Error("The reworded draft changed who it's addressed to. Your current draft is unchanged.");
  if (NOT_OURS.test(fold(text))) throw new Error("The reworded draft added religious content Ozzie doesn't write. Your current draft is unchanged.");
  if (containsName(text.split(/\[(?:Volunteer A|Role|Your name)\]/).join(" "), names)) throw new Error("The reworded draft mentioned a name. Your current draft is unchanged.");
  return mint(text, previous.role, templateWhen.get(previous) ?? null);
}

/** Local only: put the real first name, the exact role and the sender back. */
export function restoreDraft(draft: PlaceholderDraft, ctx: DraftContext, names: Record<string, string>, sender: string): string {
  const first = (names[ctx.person_id] ?? "").trim().split(/\s+/)[0] || "there";
  return draft.text.split("[Volunteer A]").join(first).split("[Role]").join(draft.role.original).split("[Your name]").join(sender.trim() || "[Your name]");
}

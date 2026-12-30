// Watched services' names in a question (owner request 2026-11-21: "address fully now"). With more than one service
// watched, a service's own Planning Center name is church data that never goes to a model: Ask turns it into a
// [Service N] label before anything is sent (core/src/ask.ts prepareAsk), the harness fails a task that still holds one
// (harness/index.ts Harness.check), and the native agent_step check refuses one too (native-auth name_guard.rs
// `service_named`, the same rules; shared vectors in core/test/service-names-parity.json). Nothing here sends anything.
//
// How a service's name is found, in a question already cleaned by Ask (NFKC, one line, brackets turned into parentheses):
//  - words are runs of letters of a spaced script and decimal digits, compared folded (case, accents, stroked letters and
//    compatibility forms ignored, as roster names are); a mark continues a word, and so does an apostrophe between two
//    letters, which is dropped ("Children's" reads "childrens", as "Childrens" does); invisible and format characters
//    neither split nor join one; the last word may take a plural "s" or "es" ("Weekend Services", "Youth Nights");
//  - a service's whole name, its words in order, each pair separated by any characters that aren't letters, digits or
//    line breaks, however many ("Weekend Service", "weekend  service", "Greeter (Weekend Service)", "Ozzie Demo Youth
//    Night (fictional)", "Sunrise // Downtown"; Codex review 2, H1), or joined by "-", "_" or "/", or run together ("WeekendService"; a name made only of everyday words run
//    together needs its capitals, as spaced, so "lighthouse" or "everyone" is never "Light House" or "Every One";
//    review B, round 3, R1);
//  - a part of a longer name, two or more of its words in a row ("Youth Night" for "Ozzie Demo Youth Night (fictional)"),
//    only when it holds a word that marks it out (review A, M1): a word that isn't an everyday one, of three letters or
//    more ("Riverside", "Ozzie"), or one the service writes with a capital, typed with one, that no other watched
//    service's name has ("Night" beside "Weekend Service"), or two or more words the service writes with capitals, typed
//    with them, whoever else's name has them ("Youth Night" of "Youth Night Worship" and "Youth Night Prayer"; review A,
//    round 2, N1); never a number, a single letter, "s", "am" or "pm". So "in the"
//    of "Worship in the Park", "00 AM" of "8:00 AM" and "AM Service" of two services' "9:00 AM Service" and "11:00 AM
//    Service" never count. Run together, a part needs a word that isn't an everyday one or two of its words' capitals,
//    read where each word starts ("RiversideCampus" for "Riverside Campus Sunday", "YouthNight"; never "youthnight", nor
//    "Sunday" for "Sun Day Camp"). In the strict name mode (no common words) a small word ("the", "of", "in" …) never
//    marks a part either. A part that is another service's whole name belongs to that service; a marked part two
//    services' names share is said to be unclear ("Riverside Campus" of "Riverside Campus 9am" and "11am"), so Ask can
//    refuse it rather than guess or send it; never a single word;
//  - the owner's name rule ("capitalized only", core/src/harness/names.ts), for names made only of everyday words
//    (common-words.txt, a weekday or month, their plurals, and numbers): such a name, or part, counts only where every
//    word the service writes with a capital is typed with one ("Sunday Morning", not "sunday morning"), unless its words
//    are joined or run together, which ordinary prose doesn't do. A name of one word that is a weekday or month never
//    counts in a question ("Sunday"), as for roster names; in a role's name or a note it does (`note`; Codex review 14, #2). Without the common words (the strict name mode) everyday names count in any
//    case;
//  - a name in a script written without spaces (Han, Hangul, Kana, Thai) is found anywhere, whole.
//  - letters of another script that imitate Latin ones (the native name check's own table, name_guard.rs `lookalike`) are
//    read as the Latin letters, so "Wеekend Service" with a Cyrillic е is that service too.
//  - words the name has apart, typed as one ("C3 Worship" for "C-3 Worship", "Renew Night" for "Re-New Night"), are those words.
//  - a whole name spelled out ("C 3", "S u n r i s e"), broken inside a word, or with "&" for "and" (`heldMatches`, the one
//    rule for every other name held: roles, rooms, follow-ups).
//  - a letter of another script is also read as itself, with its own capitals ("νεολαία" is the service "Νεολαία", though a
//    Greek capital imitates N and its small letter v): every rule here is asked both ways (Codex review 5, H3).
//  - a name with a sign in it ("🎸", "🎸 Sunday", "£ Sunday"), wherever its signs and words stand in a row, whatever its words are,
//    "&", "+" and "and" alike (Codex reviews 5, H4, 6, H2 and 7, #3, #4); where the same words without its sign are another
//    service's name too, typed with its sign it is the one with the sign, and without it the other (Codex review 7, #1).
// Deliberately not found here, as for roster names: a name glued to other letters ("WeekendServiceTeam"). With fewer than
// two watched services nothing counts: a church with one service reads exactly as before. Two watched services whose names
// read the same are one service here, and both count as watched.
import { compatForm, compatMapped, fold, UNSPACED } from "./draft-request.js";

/** Weekday and month names (shared with core/src/ask.ts CALENDAR_WORDS): a one-word service name of one never counts in a question. */
export const CALENDAR_WORDS: ReadonlySet<string> = new Set(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]);
const CALENDAR = CALENDAR_WORDS;
/** Short weekday and month spellings ("Sun", "Tues", "Thurs", "Nov", "Sept"), as B1 Church and dates write them. */
const CALENDAR_SHORT: ReadonlySet<string> = new Set(["mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"]);
export const isCalendarWord = (w: string, short = false): boolean =>
  CALENDAR.has(w) || (w.endsWith("s") && CALENDAR.has(w.slice(0, -1))) || (short && CALENDAR_SHORT.has(w));
/** Characters that show nothing (name_guard.rs `invisible` and format or private-use): they neither split nor join a word. */
const SKIPPED = /[\p{Cf}\p{Co}\p{Default_Ignorable_Code_Point}\u2800]/u;
const NON_ASCII = /[^\x00-\x7f]/u;
/** Only a letter of a spaced script continues a letter word; decimal digits form their own runs (Codex review 8, #1). */
const LETTER = (c: string) => {
  const code = c.charCodeAt(0);
  if (code < 128) return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
  return /\p{L}/u.test(c) && !UNSPACED.test(c);
};
const DIGIT = (c: string) => {
  const code = c.charCodeAt(0);
  return code < 128 ? code >= 48 && code <= 57 : /\p{Nd}/u.test(c);
};
const MARK = /\p{M}/u;
const CAPITAL = /^[\p{Lu}\p{Lt}]/u;
const LINE_BREAK = /[\n\r\v\f\u0085\u2028\u2029]/u;
/** What may join a service's words into one: a hyphen (any dash folds to one), an underscore or a slash. */
const JOINERS: ReadonlySet<string> = new Set(["-", "_", "/"]);
/** Apostrophes (as fold unifies them): one between two letters is dropped and the word goes on. */
const APOSTROPHE = /^['\u2018\u2019\u02bc\u02b9`\u00b4]$/u;
/** "&" or "+" (ASCII or fullwidth): a joining token, treated as one with whole-word "and" (Codex review 8, #2). */
const symConj = (raw: string, c: string): "&" | "+" | null => c === "&" || raw === "\uff06" ? "&" : c === "+" || raw === "\uff0b" ? "+" : null;
/** Words that never mark out a part of a name: possessive "s" left alone, and times of day. */
const NEVER_MARKS: ReadonlySet<string> = new Set(["s", "am", "pm"]);
/** Small words that never mark out a part in the strict name mode, which has no common words to tell them by. */
const SMALL_WORDS: ReadonlySet<string> = new Set(["the", "of", "in", "and", "at", "on", "for", "to", "an", "by", "with", "from", "or"]);
/** Cyrillic, Greek, small-capital and IPA letters read as the Latin letter they imitate (name_guard.rs `lookalike`, the same table). */
const LOOKALIKE_TABLE: readonly [string, string][] = [
  ["\u{410}\u{391}", "A"],
  ["\u{412}\u{392}", "B"],
  ["\u{415}\u{395}", "E"],
  ["\u{405}", "S"],
  ["\u{406}\u{4c0}\u{399}", "I"],
  ["\u{408}\u{37f}", "J"],
  ["\u{41a}\u{39a}", "K"],
  ["\u{41c}\u{39c}", "M"],
  ["\u{41d}\u{4ba}\u{397}", "H"],
  ["\u{41e}\u{39f}", "O"],
  ["\u{420}\u{3a1}", "P"],
  ["\u{421}", "C"],
  ["\u{422}\u{3a4}", "T"],
  ["\u{423}\u{4ae}\u{3a5}", "Y"],
  ["\u{425}\u{3a7}", "X"],
  ["\u{51a}", "Q"],
  ["\u{51c}", "W"],
  ["\u{474}", "V"],
  ["\u{430}\u{3b1}\u{1d00}\u{251}", "a"],
  ["\u{432}\u{44c}\u{299}", "b"],
  ["\u{433}\u{280}", "r"],
  ["\u{435}\u{3b5}\u{1d07}", "e"],
  ["\u{43a}\u{3ba}\u{1d0b}", "k"],
  ["\u{43c}\u{1d0d}", "m"],
  ["\u{43d}\u{4bb}\u{29c}", "h"],
  ["\u{43e}\u{3bf}\u{1d0f}", "o"],
  ["\u{43f}\u{3b7}\u{274}", "n"],
  ["\u{440}\u{3c1}\u{1d18}", "p"],
  ["\u{441}\u{1d04}", "c"],
  ["\u{442}\u{3c4}\u{1d1b}", "t"],
  ["\u{443}\u{4af}\u{3b3}\u{28f}", "y"],
  ["\u{445}\u{3c7}", "x"],
  ["\u{455}\u{a731}", "s"],
  ["\u{456}\u{3b9}\u{26a}\u{269}", "i"],
  ["\u{4cf}\u{29f}", "l"],
  ["\u{458}\u{3f3}\u{1d0a}", "j"],
  ["\u{501}\u{1d05}", "d"],
  ["\u{51b}", "q"],
  ["\u{51d}\u{3c9}\u{1d21}", "w"],
  ["\u{475}\u{3bd}\u{1d20}\u{28b}", "v"],
  ["\u{396}", "Z"],
  ["\u{39d}", "N"],
  ["\u{3bc}\u{3c5}\u{1d1c}", "u"],
  ["\u{a730}", "f"],
  ["\u{262}\u{261}", "g"],
  ["\u{1d22}", "z"],
];
const LOOKALIKE: ReadonlyMap<string, string> = new Map(LOOKALIKE_TABLE.flatMap(([from, to]) => [...from].map(c => [c, to] as const)));
/** The look-alike table, for the test that holds it to the native one. */
export const lookalikes = (): ReadonlyMap<string, string> => LOOKALIKE;
/** A character as it is read: the Latin letter it imitates, or, `own`, itself. */
const readAs = (raw: string, own: boolean): string => own ? raw : LOOKALIKE.get(raw) ?? raw;
/** A text as a plain word is written: no accents, marks or look-alikes ("Sundáy" -> "Sunday"), its capitals kept. */
const plainOf = (text: string): string => [...compatForm(text)].map(raw => {
  const c = readAs(raw, false);
  return SKIPPED.test(c) || MARK.test(c) ? "" : !LETTER(c) ? c : CAPITAL.test(c) ? fold(c).toUpperCase() : fold(c);
}).join("");
/** Whether a name, or what is typed, has a letter no ordinary word has ("Sundáy", "ꜱunday"). A name that does is judged as it is written, and typed so it counts whatever it folds to; typed
 *  without it ("Sunday") it counts only where that plain word would (Codex review 15, #2). Mirrored natively (name_guard.rs `accented`). */
export const accented = (text: string): boolean => NON_ASCII.test(text) && plainOf(text) !== compatForm(text).replace(SKIPPED_ALL, "");
/** The ways a text and the names looked for in it are read: with look-alikes as Latin, and as themselves when any is there. */
const readings = (texts: readonly string[]): readonly boolean[] =>
  texts.some(t => NON_ASCII.test(t) && [...compatForm(t)].some(c => LOOKALIKE.has(c))) ? [false, true] : [false];

/** A word, digit run or joining token: where it is, folded, whether it starts with a capital, its letters before folding, and kind. */
interface Token { start: number; end: number; folded: string; capital: boolean; raw: string; digit: boolean; conj: "sym" | "word" | null }
/** The words of a text and the folded gaps around them: `gaps[i]` stands before `tokens[i]`. Digits and letters form separate tokens (Codex review 8, #1), and "&", "+" and standalone "and" are marked as joining tokens (#2). */
function tokenize(text: string, own = false): { tokens: Token[]; gaps: string[] } {
  const tokens: Token[] = [], gaps: string[] = [];
  let word = "", start = -1, end = -1, gap = "", isDigit = false, wordAscii = true, gapAscii = true;
  const flush = () => {
    const folded = wordAscii ? word.toLowerCase() : fold(word);
    const capital = wordAscii ? (word.charCodeAt(0) >= 65 && word.charCodeAt(0) <= 90) : CAPITAL.test(word);
    tokens.push({ start, end, folded, capital, raw: word, digit: isDigit, conj: !isDigit && folded === "and" ? "word" : null });
    word = ""; start = -1; isDigit = false; wordAscii = true;
  };
  const pushGap = () => {
    gaps.push(gapAscii ? gap.replace(/`/g, "'").toLowerCase() : fold(gap));
    gap = ""; gapAscii = true;
  };
  for (let i = 0; i < text.length;) {
    const code = text.charCodeAt(i);
    if (code < 128) {
      const next = i + 1;
      if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
        if (word && isDigit) flush();
        if (!word) { pushGap(); start = i; isDigit = false; }
        word += text[i]!; end = next; i = next; continue;
      }
      if (code >= 48 && code <= 57) {
        if (word && !isDigit) flush();
        if (!word) { pushGap(); start = i; isDigit = true; }
        word += text[i]!; end = next; i = next; continue;
      }
      if (code === 38 || code === 43) {
        if (word) flush();
        pushGap();
        const sym = code === 38 ? "&" : "+";
        tokens.push({ start: i, end: next, folded: sym, capital: false, raw: sym, digit: false, conj: "sym" });
        i = next; continue;
      }
      if (word && !isDigit && (code === 39 || code === 96) && next < text.length) {
        const after = String.fromCodePoint(text.codePointAt(next)!);
        if (LETTER(readAs(after, own))) { end = next; i = next; continue; }
      }
      if (word) flush();
      gap += text[i]!; i = next; continue;
    }
    const raw = String.fromCodePoint(text.codePointAt(i)!), next = i + raw.length, c = readAs(raw, own);
    if (SKIPPED.test(c)) { i = next; continue; }
    if (word && !isDigit && APOSTROPHE.test(c) && next < text.length) {
      const after = String.fromCodePoint(text.codePointAt(next)!);
      if (LETTER(readAs(after, own))) { end = next; i = next; continue; }
    }
    if (word && !isDigit && MARK.test(c)) { word += c; wordAscii = false; end = next; i = next; continue; }
    const sym = symConj(raw, c);
    if (sym) {
      if (word) flush();
      pushGap();
      tokens.push({ start: i, end: next, folded: sym, capital: false, raw: sym, digit: false, conj: "sym" });
      i = next; continue;
    }
    if (LETTER(c)) {
      if (word && isDigit) flush();
      if (!word) { pushGap(); start = i; isDigit = false; }
      word += c; if (c.charCodeAt(0) >= 128) wordAscii = false; end = next;
    } else if (DIGIT(c)) {
      if (word && !isDigit) flush();
      if (!word) { pushGap(); start = i; isDigit = true; }
      word += c; if (c.charCodeAt(0) >= 128) wordAscii = false; end = next;
    } else {
      if (word) flush();
      gap += c; if (c.charCodeAt(0) >= 128) gapAscii = false;
    }
    i = next;
  }
  if (word) flush();
  pushGap();
  return { tokens, gaps };
}

/** A word that ordinary prose uses: a common word, a weekday or month, a plural of one, or a number. */
function everyday(word: string, common: ReadonlySet<string>): boolean {
  const plain = (w: string) => common.has(w) || CALENDAR.has(w);
  return /^\p{Nd}+$/u.test(word) || plain(word) || (word.endsWith("s") && plain(word.slice(0, -1))) || (word.endsWith("es") && common.has(word.slice(0, -2)));
}

interface Service {
  name: string; words: string[]; conj: number[]; digit: boolean[]; stuck: boolean[]; caps: boolean[]; key: string; anywhere: string | null;
  /** What the name has before its first word and after its last ("(" or ")"), as cleaned, so a match takes them too. */
  lead: string; trail: string;
  /** A name with a sign in it ("🎸", "🎸 Sunday") as its signs, letters and literal conjunctions in a row; empty for any other. */
  signs: string;
  /** Has a sign, and is only a day, date, time or small number without it (`ordinaryDateOrNumber`): counts only with its sign. (Native's own check, name_guard.rs `sign_only`,
   *  is told of each and looser: any run of days and small numbers, "🎸 5-6". What it is asked has the label by then; Codex review 14, #1.) */
  signOnly: boolean;
  /** Written with a letter no ordinary word has (`accented`). */
  odd: boolean;
  /** No number stands in it, or it is one date, time or small number: only then may its everyday words ask for their capitals (Codex review 16, #3). */
  prose: boolean;
}
/** A sign that can be a name or part of one: an emoji, a currency sign, another symbol, or a non-ASCII non-decimal number left by NFKC ("❶", "⓫"), never punctuation or a plain keyboard one ("+") but "$". */
const SIGN = /[\p{So}\p{Sm}\p{Sc}\p{Sk}\p{No}\p{Nl}]/u, SIGN_AFTER = /[\p{M}\p{Default_Ignorable_Code_Point}\u{1F3FB}-\u{1F3FF}]/u;
// (A skin tone is no sign of its own: it only changes how the one before it looks. Currency signs are signs, "$" too; Codex review 7, #4. A minus sign is a dash as any other; Codex review 16, #2.)
const isSign = (c: string) => /^\p{Sc}$/u.test(c) || (c > "\u007f" && c !== "\u2212" && SIGN.test(c) && !SKIPPED.test(c) && !/[\u{1F3FB}-\u{1F3FF}]/u.test(c));
/** Whether a name has a sign in it ("🎸 Sunday"), which makes it more than its words. */
export const hasSign = (name: string): boolean => [...compatForm(name)].some(isSign);
/** A name without its signs. */
const withoutSigns = (text: string): string => [...text].filter(c => !isSign(c) && !SIGN_AFTER.test(c)).join("").trim();
/** A name with a sign in it as its signs, letters, digits and literal conjunctions in a row; "" for one with none. */
const signedOf = (text: string, own: boolean): string => hasSign(text) ? flatOf(patternOf(lettersOf(text, own, true))) : "";
/** Trims leading/trailing symbol joiners, keeps leading/trailing/lone "and" literal, and collapses middle joiner runs with their count; `stuck` only links non-joiners (Codex review 9, H1). */
function serviceTokens(raw: readonly Token[], gaps: readonly string[]): { tokens: Token[]; conj: number[]; stuck: boolean[] } {
  let lo = 0, hi = raw.length;
  while (lo < hi && raw[lo]!.conj === "sym") lo++;
  while (hi > lo && raw[hi - 1]!.conj === "sym") hi--;
  if (lo === hi) return { tokens: [], conj: [], stuck: [] };
  const slice = raw.slice(lo, hi).map((t, i, arr) =>
    t.conj === "word" && (i === 0 || i === arr.length - 1) ? { ...t, conj: null } : t);
  const tokens: Token[] = [], conj: number[] = [], stuck: boolean[] = [];
  for (let i = 0; i < slice.length; i++) {
    const t = slice[i]!;
    if (t.conj !== null) {
      if (conj.at(-1)) { conj[conj.length - 1]! += 1; continue; }
      tokens.push(t); conj.push(1); stuck.push(false); continue;
    }
    stuck.push(tokens.length > 0 && conj.at(-1) === 0 && (gaps[lo + i] === "" || (tokens.at(-1)!.digit && t.digit && (gaps[lo + i] === ":" || gaps[lo + i] === "\u2044"))));
    tokens.push(t); conj.push(0);
  }
  return { tokens, conj, stuck };
}
const preparedServices = new Map<string, Service | null>();
/** A watched service's name as words, as one string found anywhere for an unspaced script, and as signs; null when it has none of them. */
function service(name: string, asOwn = false): Service | null {
  const cKey = `${asOwn ? "1" : "0"}\u0000${name}`, cached = preparedServices.get(cKey);
  if (cached !== undefined) return cached;
  const trimmed = name.trim();
  // Cleaned with the one shared normal form (`compatForm`): compatibility forms, multi-letter symbols kept as words, square brackets as parentheses, one space (Codex review 10, #H1, #H2).
  const text = compatForm(trimmed).replace(/\[/gu, "(").replace(/\]/gu, ")").replace(/\s+/gu, " ");
  const key = normExact(trimmed);
  let res: Service | null = null;
  if (UNSPACED.test(text)) {
    const anywhere = fold(text).trim();
    if (anywhere) res = { name: trimmed, words: [], conj: [], digit: [], stuck: [], caps: [], key, anywhere, lead: "", trail: "", signs: "", signOnly: false, odd: false, prose: false };
  } else {
    const tokenized = tokenize(text, asOwn);
    const { tokens, conj, stuck } = serviceTokens(tokenized.tokens, tokenized.gaps), signs = signedOf(text, asOwn);
    if (!tokens.length) {
      if (signs) res = { name: trimmed, words: [], conj: [], digit: [], stuck: [], caps: [], key, anywhere: null, lead: "", trail: "", signs, signOnly: true, odd: false, prose: false };
    } else {
      const words = tokens.map(t => t.folded), digit = tokens.map(t => t.digit);
      const signOnly = signs !== "" && ordinaryDateOrNumber(withoutSigns(text));
      res = { name: trimmed, words, conj, digit, stuck, caps: tokens.map(t => t.capital), key, anywhere: null, signs, signOnly, odd: accented(text), prose: !digit.some(Boolean) || ordinaryDateOrNumber(text),
        lead: text.slice(0, tokens[0]!.start).trim(), trail: text.slice(tokens.at(-1)!.end).trim() };
    }
  }
  if (preparedServices.size > 5000) preparedServices.clear();
  preparedServices.set(cKey, res);
  return res;
}
/**
 * Whether a service's own name, written as it is, counts in a question (chips name a service only then): it has a word,
 * and isn't a weekday or month alone (review A, L3). One with a sign counts as it is written.
 */
export function nameable(name: string): boolean {
  const s = service(name);
  return s !== null && (s.anywhere !== null || s.signs !== "" || s.odd || !(s.words.length === 1 && CALENDAR.has(s.words[0]!) && !s.lead && !s.trail));
}
const keyOf = (s: Service): string => s.key;
/** The key two names are the same service by (case, spacing and punctuation aside, keeping conjunctions distinct), or "" for a name with no words or signs. */
export function serviceKey(name: string): string {
  const s = service(name);
  return s ? keyOf(s) : "";
}

/** Every run of two or more words of a name, in the form ServiceMatchOptions `exclude` takes (a roster member's name). */
export function wordRuns(name: string): string[] {
  const out = new Set<string>();
  for (const own of readings([name])) {
    const words = tokenize(compatForm(name), own).tokens.filter(t => t.conj !== "sym").map(t => t.folded);
    for (let a = 0; a < words.length; a++) for (let b = a + 2; b <= words.length; b++) out.add(words.slice(a, b).join(" "));
  }
  return [...out];
}

/** One place a watched service's name counts, in the text's own indices, and which services it can stand for. */
export interface ServiceMatch {
  readonly start: number;
  readonly end: number;
  /** A service's whole name (or a name in an unspaced script), not a part of one: only a whole name beats a position. */
  readonly whole: boolean;
  /** The one service it names, by its own name as given; two or more when it is a part those services share (unclear). */
  readonly services: readonly string[];
}
export interface ServiceMatchOptions {
  /** Lower-case common English words: the owner's name rule for everyday names. Absent: everyday names count in any case. */
  readonly common?: ReadonlySet<string> | undefined;
  /** Parts never read as a service (a roster member's full name, folded words one space apart), as Ask reads them. */
  readonly exclude?: ReadonlySet<string> | undefined;
  /** In a role's name or a note, not a question: one named only by a day, or found without its sign, counts there as any other name does (`nameRule`; Codex review 14, #2). */
  readonly note?: boolean | undefined;
}

/**
 * A word typed that is two or more same-kind words of a name in a row ("Renew" for "Re-New Night", "930" for "9:30 AM")
 * read as those words, nothing between them ("") where that was one word (Codex review 4, H4). A capital counts only with
 * every other one those words have ("Renew" has none of "Re-New"'s). Null when nothing is.
 */
function split({ tokens, gaps }: { tokens: Token[]; gaps: string[] }, { words, conj, digit, caps }: Service): { tokens: Token[]; gaps: string[] } | null {
  const runs = new Map<string, [number, number]>();
  for (let a = 0; a < words.length; a++) {
    if (conj[a]!) continue;
    for (let b = a + 2; b <= words.length; b++) {
      // Allow splitting across literal "and" written inside a letter run ("SaturdayAndC3" -> "Saturday", "And", "C").
      const c = conj[b - 1]!;
      if ((c > 0 && (words[b - 1] !== "and" || digit[a])) || (!c && digit[b - 1] !== digit[a])) break;
      if (c > 0) continue;
      const key = words.slice(a, b).join("");
      if (!runs.has(key)) runs.set(key, [a, b]);
    }
  }
  const out: Token[] = [], between = [gaps[0]!];
  tokens.forEach((t, i) => {
    if (t.conj !== null) { out.push(t); between.push(gaps[i + 1]!); return; }
    const ending = (t.digit ? [""] : ["", "s", "es"]).find(e => t.folded.endsWith(e) && runs.has(t.folded.slice(0, t.folded.length - e.length)));
    if (ending === undefined) { out.push(t); between.push(gaps[i + 1]!); return; }
    const [a, b] = runs.get(t.folded.slice(0, t.folded.length - ending.length))!, raw = [...t.raw], plain = raw.length === [...t.folded].length;
    // (Where each is, when nothing in the word was skipped or folded away; else all of it.)
    const exact = plain && t.end - t.start === t.raw.length;
    let at = 0;
    const pieces = words.slice(a, b).map((w, m): Token => {
      const own = m === b - a - 1 ? w + ending : w, from = at; at += [...own].length;
      const was = raw.slice(from, at).join(""), start = t.start + raw.slice(0, from).join("").length;
      return { start: exact ? start : t.start, end: exact ? start + was.length : t.end, folded: own, capital: plain && CAPITAL.test(was), raw: plain ? was : own, digit: t.digit, conj: conj[a + m]! > 0 ? "word" : null };
    });
    const all = pieces.every((p, m) => !caps[a + m] || p.capital);
    pieces.forEach((p, m) => { out.push(all ? p : { ...p, capital: false }); between.push(m === b - a - 1 ? gaps[i + 1]! : ""); });
  });
  return out.length === tokens.length ? null : { tokens: out, gaps: between };
}
const SKIPPED_ALL = new RegExp(SKIPPED.source, "gu");
/** A name in the one spelling its like are compared in: compatibility forms, hidden characters, brackets, apostrophes, dashes, spaces and capitals aside. */
export const normExact = (s: string) => compatForm(s.trim()).replace(SKIPPED_ALL, "").replace(/\[/gu, "(").replace(/\]/gu, ")")
  .replace(/['\u2018\u2019\u02bc\u02b9`\u00b4]/gu, "'").replace(/[\u2010-\u2015\u2212]/gu, "-").replace(/\s+/gu, " ").toLocaleLowerCase("en");
const literalSeq = (s: string, signs: boolean) => flatOf(lettersOf(compatForm(s.trim()).replace(/\[/gu, "(").replace(/\]/gu, ")"), false, signs));
const isHorizSpace = (c: string) => /\s/u.test(c) && !LINE_BREAK.test(c);
/** Widens a match over a name's own leading/trailing marks (ignoring horizontal space before/inside them; Codex review 10, #H4). */
function matchEdge(text: string, at: number, piece: string, dir: 1 | -1): number {
  if (!piece) return at;
  let i = at;
  if (dir === 1) {
    while (i < text.length && isHorizSpace(text[i]!)) i++;
    let p = 0;
    while (p < piece.length) {
      if (isHorizSpace(piece[p]!)) {
        while (p < piece.length && isHorizSpace(piece[p]!)) p++;
        while (i < text.length && isHorizSpace(text[i]!)) i++;
        continue;
      }
      if (i >= text.length) return at;
      const pc = String.fromCodePoint(piece.codePointAt(p)!), tc = String.fromCodePoint(text.codePointAt(i)!);
      if (fold(tc) !== fold(pc)) return at;
      p += pc.length; i += tc.length;
    }
    return i;
  }
  while (i > 0 && isHorizSpace(text[i - 1]!)) i--;
  let p = piece.length;
  while (p > 0) {
    if (isHorizSpace(piece[p - 1]!)) {
      while (p > 0 && isHorizSpace(piece[p - 1]!)) p--;
      while (i > 0 && isHorizSpace(text[i - 1]!)) i--;
      continue;
    }
    if (i <= 0) return at;
    const pLo = piece.charCodeAt(p - 1), pLen = pLo >= 0xdc00 && pLo <= 0xdfff && p >= 2 ? 2 : 1;
    const tLo = text.charCodeAt(i - 1), tLen = tLo >= 0xdc00 && tLo <= 0xdfff && i >= 2 ? 2 : 1;
    if (fold(text.slice(i - tLen, i)) !== fold(piece.slice(p - pLen, p))) return at;
    p -= pLen; i -= tLen;
  }
  return i;
}
function exactRank(spanText: string, name: string): number {
  const neSpan = normExact(spanText), neName = normExact(name);
  if (neSpan === neName) return 0;
  if (neSpan === `${neName}s` || neSpan === `${neName}es` || neSpan === `${neName}'s`) return 1;
  const typed = literalSeq(spanText, true), want = literalSeq(name, true);
  if (typed === want || typed === `${want}s` || typed === `${want}es`) return 2;
  const plainTyped = literalSeq(spanText, false), plainWant = literalSeq(name, false);
  return plainTyped === plainWant || plainTyped === `${plainWant}s` || plainTyped === `${plainWant}es` ? 3 : 4;
}
/** Tie-breaker on the same span (smaller wins): exact spelling as typed, then sign typed, then plain over unsigned match of a signed name (Codex review 8, #5; review 7, #1). */
export function matchRank(text: string, m: { readonly start: number; readonly end: number; readonly name: string; readonly signed: boolean }): number {
  return exactRank(text.slice(m.start, m.end), m.name) * 3 + (m.signed ? 0 : hasSign(m.name) ? 2 : 1);
}
function bestOnSpan<M extends { readonly start: number; readonly end: number }>(all: M[], rank: (m: M) => number): M[] {
  const best = new Map<string, number>();
  for (const m of all) {
    const sp = `${m.start}:${m.end}`, r = rank(m), prev = best.get(sp);
    if (prev === undefined || r < prev) best.set(sp, r);
  }
  return all.filter(m => rank(m) === best.get(`${m.start}:${m.end}`));
}
/**
 * Every place in `text` a watched service's name counts (header), longest first, which may overlap; empty with no
 * service's name. `services` is every watched service's own name; two that read the same are one service (the first).
 */
export function serviceMatches(text: string, services: readonly string[], options: ServiceMatchOptions = {}): ServiceMatch[] {
  const [latin, asOwn] = readings([text, ...services]).map(own => matchesRead(text, services, options, own));
  const key = (m: ServiceMatch) => `${m.start}:${m.end}:${m.services.join("\u0000")}`, both = [...latin!, ...(asOwn ?? [])];
  const signed = new Set(both.filter(m => withSign.has(m)).map(key));
  const all = asOwn ? [...new Map(both.map(m => [key(m), m])).values()] : latin!;
  // (A whole name before a part of another's on the same words, whatever sign it is typed without: "Youth + Worship" is "🎸 Youth & Worship", not some of "Youth Worship Night"; Codex review 38, #2.)
  const rank = (m: ServiceMatch) => (m.whole ? 0 : 100) + (m.services.length === 1 ? exactRank(text.slice(m.start, m.end), m.services[0]!) : 4) * 3
    + (signed.has(key(m)) ? 0 : m.services.every(hasSign) ? 2 : 1);
  return longestFirst(bestOnSpan(all, rank));
}
/** The places a name with a sign in it is found typed with its sign (`serviceMatches`). */
const withSign = new WeakSet<ServiceMatch>();
const longestFirst = <M extends { readonly start: number; readonly end: number }>(all: M[]): M[] => all.sort((x, y) => (y.end - y.start) - (x.end - x.start) || x.start - y.start);
function matchesRead(text: string, services: readonly string[], options: ServiceMatchOptions, asOwn: boolean): ServiceMatch[] {
  const known: Service[] = [];
  let watched = 0;
  for (const name of services) {
    const s = service(name, asOwn);
    if (!s) continue;
    watched++;
    if (!known.some(k => keyOf(k) === keyOf(s))) known.push(s);
  }
  if (watched < 2) return [];
  const bySign = (s: Service) => s.signOnly && !options.note;
  const canonKey = (s: Service, a: number, b: number) => s.words.slice(a, b).map((w, m) => s.conj[a + m] ? "&" : w).join(" ");
  const plainKey = (s: Service, a: number, b: number) => s.words.slice(a, b).filter((_, m) => !s.conj[a + m]).join(" ");
  const writtenWords = (s: Service, a: number, b: number) => {
    const res: { word: string; cap: boolean; firstIdx: number }[] = [];
    for (let i = a; i < b; i++) {
      if (s.conj[i]!) continue;
      if (s.stuck[i] && res.length) res.at(-1)!.word += s.words[i]!;
      else res.push({ word: s.words[i]!, cap: s.caps[i]!, firstIdx: i });
    }
    return res;
  };
  const allWritten = known.map(s => writtenWords(s, 0, s.words.length).map(w => w.word));
  // Whole names first: a part that is another service's whole name belongs to that service.
  const whole = new Map<string, Set<number>>(), parts = new Map<string, Set<number>>();
  known.forEach((s, i) => {
    if (!s.words.length || bySign(s)) return;
    const key = canonKey(s, 0, s.words.length);
    whole.set(key, (whole.get(key) ?? new Set()).add(i));
  });
  known.forEach((s, i) => {
    if (bySign(s)) return;
    for (let a = 0; a < s.words.length; a++) for (let b = a + 2; b <= s.words.length; b++) {
      // Never split a part through a single written word (e.g. "3" of "C3" in "C3 Worship Night").
      if ((a === 0 && b === s.words.length) || s.conj[a] || s.conj[b - 1] || s.stuck[a] || (b < s.words.length && s.stuck[b])) continue;
      if (writtenWords(s, a, b).length < 2) continue;
      const key = canonKey(s, a, b);
      if (whole.has(key) || options.exclude?.has(key) || options.exclude?.has(plainKey(s, a, b))) continue;
      parts.set(key, (parts.get(key) ?? new Set()).add(i));
    }
  });
  const partOwners = (key: string): number[] => [...(parts.get(key) ?? [])];
  // Normalize once with offset map before splitting into words or letters (Codex review 10, #H1, #H2).
  const { norm, toOrig } = compatMapped(text);
  const typed = tokenize(norm, asOwn), out = new Map<string, ServiceMatch>();
  const passes: { tokens: Token[]; gaps: string[]; only: number | null }[] = [{ ...typed, only: null }];
  known.forEach((s, only) => { if (!bySign(s)) { const as = split(typed, s); if (as) passes.push({ ...as, only }); } });
  const add = (start: number, end: number, of: number[], isWhole: boolean, signed = false) => {
    const [os, oe] = toOrig(start, end);
    const services = of.map(i => known[i]!.name), key = `${os}:${oe}:${services.join("\u0000")}`, had = out.get(key), m = { start: os, end: oe, services, whole: isWhole };
    out.set(key, m);
    if (signed || (had && withSign.has(had))) withSign.add(m);
  };
  /** A written word no other watched service's name has. */
  const own = (of: number, w: string) => allWritten.every((ws, i) => i === of || !ws.includes(w));
  /** A word that could ever mark out a part: never a number, a single letter, "s", "am" or "pm". */
  const markable = (w: string) => !/^\p{Nd}+$/u.test(w) && [...w].length >= 2 && !NEVER_MARKS.has(w);
  /** A written word that marks out a part on its own (header), typed with a capital or not (`capital`). */
  const marksWord = (of: number, w: string, cap: boolean, capital: boolean) => {
    if (!markable(w)) return false;
    if (!options.common) return [...w].length >= 3 && !SMALL_WORDS.has(w);
    if (!everyday(w, options.common)) return [...w].length >= 3;
    return cap && capital && own(of, w);
  };
  /**
   * Whether a part, its written words typed with these capitals, is marked out (header): one word that marks it, or two capitals.
   * Run together (`joined`), one capital marks nothing: a compound word starts with one ("Sunday", "Everyone").
   */
  const marked = (of: number, ww: readonly { word: string; cap: boolean }[], capitals: readonly boolean[], joined = false) =>
    ww.some((w, r) => marksWord(of, w.word, w.cap, !joined && capitals[r]!)) ||
    ww.filter((w, r) => w.cap && capitals[r]! && markable(w.word)).length >= 2;
  /** Where each word of a part run together into one starts in what was typed: capital or not (none when folding changed its length). */
  const gluedCapitals = (token: Token, words: readonly string[]) => {
    const raw = [...token.raw];
    if (raw.length !== [...token.folded].length) return words.map(() => false);
    let at = 0;
    return words.map(w => { const c = raw[at]; at += [...w].length; return c !== undefined && CAPITAL.test(c); });
  };
  /** The last word typed, or with a plural "s" or "es". */
  const last = (typed: string, w: string) => typed === w || typed === `${w}s` || typed === `${w}es`;
  /** The name's own punctuation right before its first word or after its last (allowing horizontal space; Codex review 10, #H4), goes with it. */
  const widened = (s: Service, a: number, b: number, start: number, end: number): [number, number] =>
    [a === 0 ? matchEdge(norm, start, s.lead, -1) : start, b === s.words.length ? matchEdge(norm, end, s.trail, 1) : end];
  // Each phrase a service's name gives: its whole name, and each part of two or more written words.
  const phrases: { of: number; a: number; b: number }[] = [];
  known.forEach((s, of) => {
    if (bySign(s)) return;
    for (let a = 0; a < s.words.length; a++) for (let b = a + 1; b <= s.words.length; b++) {
      const isWhole = a === 0 && b === s.words.length;
      if (isWhole) { phrases.push({ of, a, b }); continue; }
      if (s.conj[a] || s.conj[b - 1] || s.stuck[a] || (b < s.words.length && s.stuck[b])) continue;
      const key = canonKey(s, a, b);
      if (partOwners(key).length && !whole.has(key)) phrases.push({ of, a, b });
    }
  });
  for (const { tokens, gaps, only } of passes) {
    // Jump past any consecutive &/+ tokens on the same line in O(1), and track each word's last position for fast skips.
    const symRunEnd = new Int32Array(tokens.length + 1);
    symRunEnd[tokens.length] = tokens.length;
    for (let i = tokens.length - 1; i >= 0; i--) symRunEnd[i] = tokens[i]!.conj === "sym" && !LINE_BREAK.test(gaps[i]!) ? symRunEnd[i + 1]! : i;
    const lastPos = new Map<string, number>();
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i]!.conj === "sym") continue;
      const w = tokens[i]!.folded;
      lastPos.set(w, i);
      if (!tokens[i]!.digit) {
        if (w.endsWith("s")) lastPos.set(w.slice(0, -1), i);
        if (w.endsWith("es")) lastPos.set(w.slice(0, -2), i);
      }
    }
    for (const { of, a, b } of phrases) {
      if (only !== null && only !== of) continue;
      const s = known[of]!, k = b - a, key = canonKey(s, a, b), isWhole = a === 0 && b === s.words.length;
      const ofOwners = isWhole ? [of] : partOwners(key);
      const contentIdx = Array.from({ length: k }, (_, m) => a + m).filter(idx => !s.conj[idx]);
      const contentWords = contentIdx.map(idx => s.words[idx]!);
      const ww = writtenWords(s, a, b), wwPos = ww.map(w => contentIdx.indexOf(w.firstIdx));
      const allEveryday = options.common !== undefined && (!isWhole || s.prose) && contentWords.every(w => everyday(w, options.common!));
      const asNamed = (token: Token) => s.odd && accented(norm.slice(token.start, token.end));
      const counts = (matched: readonly number[], joined: boolean, edged: boolean) => {
        if (matched.some(at => asNamed(tokens[at]!))) return true;
        if (contentWords.length === 1 && CALENDAR.has(contentWords[0]!)) return edged || Boolean(options.note);
        // A part counts only with a written word that marks it out (header; review A, M1).
        if (!isWhole && !marked(of, ww, wwPos.map(pos => tokens[matched[pos]!]!.capital))) return false;
        if (joined || !allEveryday) return true;
        return contentIdx.every((idx, r) => !s.caps[idx] || tokens[matched[r]!]!.capital);
      };
      const sameKind = contentIdx.length >= 2 && contentIdx.every(idx => s.digit[idx] === s.digit[contentIdx[0]!]);
      const gluedDigit = sameKind && s.digit[contentIdx[0]!]!;
      const gluedTarget = sameKind ? contentWords.join("") : "";
      const hasGlued = gluedTarget !== "" && lastPos.has(gluedTarget);
      const maxStart = contentWords.every(w => lastPos.has(w)) ? Math.min(tokens.length, lastPos.get(contentWords.at(-1)!)! + 1) : 0;
      if (!hasGlued && maxStart === 0) continue;
      const stride = tokens.length + 1;
      for (let t = 0; t < tokens.length; t++) {
        // Run together into one word ("WeekendService", "PraisePrayer", "247" for "24/7"): a whole name (with its capitals when everyday), or a marked part.
        if (hasGlued && tokens[t]!.digit === gluedDigit && tokens[t]!.conj !== "sym" && (gluedDigit ? tokens[t]!.folded === gluedTarget : last(tokens[t]!.folded, gluedTarget))) {
          const glued = gluedCapitals(tokens[t]!, contentWords);
          if (asNamed(tokens[t]!) || (isWhole ? !allEveryday || contentIdx.every((idx, r) => !s.caps[idx] || glued[r]) : marked(of, ww, wwPos.map(pos => glued[pos]!), true))) {
            add(...widened(s, a, b, tokens[t]!.start, tokens[t]!.end), ofOwners, isWhole);
            continue;
          }
        }
        if (t >= maxStart || tokens[t]!.conj === "sym") continue;
        // Match phrase tokens[a..b) starting at t; each joiner slot matches any &/+ run and up to `conjMax` "and"s (Codex review 9, H1).
        const matched: number[] = [];
        const walkFail = new Set<number>();
        const walk = (ti: number, m: number): boolean => {
          if (m === k) {
            const endTi = matched.at(-1)!;
            // Every gap inside the match: no line break; "" only at letter/digit transitions, beside &/+, or from split (not all split).
            let allSplit = endTi > t, joined = endTi > t;
            for (let j = t + 1; j <= endTi; j++) {
              const g = gaps[j]!;
              if (LINE_BREAK.test(g)) return false;
              const edgeZero = g === "" && (tokens[j - 1]!.digit !== tokens[j]!.digit || tokens[j - 1]!.conj === "sym" || tokens[j]!.conj === "sym");
              if (g === "" && only === null && !edgeZero) return false;
              if (!(g === "" && !edgeZero)) allSplit = false;
              if (!JOINERS.has(g) && !edgeZero) joined = false;
            }
            // Plural "s" or possessive "'s" directly after a trailing digit ("C3s", "C3's", "Service 2's").
            let end = tokens[endTi]!.end;
            if (s.digit[b - 1] && endTi + 1 < tokens.length && !tokens[endTi + 1]!.digit && tokens[endTi + 1]!.conj === null
              && tokens[endTi + 1]!.folded === "s" && (gaps[endTi + 1] === "" || gaps[endTi + 1] === "'")) {
              end = tokens[endTi + 1]!.end;
            }
            const [ws, we] = widened(s, a, b, tokens[t]!.start, end);
            const edged = isWhole && (s.lead !== "" || s.trail !== "") && (!s.lead || ws < tokens[t]!.start) && (!s.trail || we > end);
            if (allSplit || !counts(matched, joined, edged)) return false;
            add(ws, we, ofOwners, isWhole);
            return true;
          }
          const fKey = m * stride + ti;
          if (m > 0 && walkFail.has(fKey)) return false;
          const conjMax = s.conj[a + m]!;
          if (conjMax > 0) {
            const stops: number[] = [];
            let cur = symRunEnd[ti]!;
            stops.push(cur);
            for (let used = 0; used < conjMax; used++) {
              if (cur < tokens.length && tokens[cur]!.conj === "word" && !LINE_BREAK.test(gaps[cur]!)) {
                cur = symRunEnd[cur + 1]!;
                stops.push(cur);
              } else break;
            }
            for (let si = stops.length - 1; si >= 0; si--) {
              if (walk(stops[si]!, m + 1)) return true;
            }
            if (m > 0) walkFail.add(fKey);
            return false;
          }
          // Stray "&" or "+" run between non-conjunction words of a name without one still separates them as punctuation did.
          const at = m > 0 && !s.conj[a + m - 1] ? symRunEnd[ti]! : ti;
          if (at >= tokens.length || tokens[at]!.conj === "sym" || (m > 0 && LINE_BREAK.test(gaps[at]!))) {
            if (m > 0) walkFail.add(fKey);
            return false;
          }
          const w = s.words[a + m]!, ok = m === k - 1 && !s.digit[a + m] ? last(tokens[at]!.folded, w) : tokens[at]!.folded === w;
          if (!ok) { if (m > 0) walkFail.add(fKey); return false; }
          matched.push(at);
          const hit = walk(at + 1, m + 1);
          matched.pop();
          if (!hit && m > 0) walkFail.add(fKey);
          return hit;
        };
        walk(t, 0);
      }
    }
  }
  // A whole name in any other spelling: one made only of everyday words needs its capitals, unless it
  // is four letters or more spelled out.
  // One in an unspaced script, or with a word in one, in any spelling; one with a sign, as it is written; in a note, any that is found.
  for (const m of heldReadNorm(norm, known.map(s => s.name), asOwn, options.note ? "note" : "question")) {
    const i = known.findIndex(s => s.name === m.name), s = known[i]!;
    if (s.anywhere || m.signed || options.note || (s.odd && accented(norm.slice(m.start, m.end)))) { add(m.start, m.end, [i], true, m.signed); continue; }
    if (s.signOnly) continue;
    const content = s.words.filter((_, idx) => !s.conj[idx]);
    const daily = options.common && s.prose && content.every(w => everyday(w, options.common!));
    if ((m.spelled && [...content.join("")].length >= 4) || ((m.spelled || m.respelled) && (!daily || m.capitals))) add(m.start, m.end, [i], true);
  }
  // A name in an unspaced script: anywhere, whole, in the folded text (mapped back to `norm` then original indices),
  // keeping leading and trailing digit boundaries so "主日 2" / "รอบ ๒" never match inside a longer number (Codex review 9, L1; review 10, #L1).
  const anywhere = known.flatMap((s, i) => s.anywhere ? [[s.anywhere, i] as const] : []);
  if (anywhere.length) {
    let f = "";
    const from: number[] = [], to: number[] = [];
    for (let i = 0; i < norm.length;) {
      const size = norm.codePointAt(i)! > 0xffff ? 2 : 1, ch = norm.slice(i, i + size), piece = fold(ch);
      if (!piece && f.length && !/\s/u.test(f.at(-1)!) && /\p{M}/u.test(ch)) to[to.length - 1] = i + size;
      for (let n = 0; n < piece.length; n++) { from.push(i); to.push(i + size); }
      f += piece; i += size;
    }
    const charBefore = (s: string, idx: number) => idx > 0 ? String.fromCodePoint(s.codePointAt(idx - (idx >= 2 && s.charCodeAt(idx - 1) >= 0xdc00 && s.charCodeAt(idx - 1) <= 0xdfff ? 2 : 1))!) : "";
    for (const [term, i] of anywhere) {
      const dStart = /^\p{Nd}/u.test(term), dEnd = /\p{Nd}$/u.test(term);
      for (let at = f.indexOf(term); at >= 0; at = f.indexOf(term, at + 1)) {
        const end = at + term.length;
        if (dStart && at > 0 && DIGIT(charBefore(f, at))) continue;
        if (dEnd && end < f.length && DIGIT(String.fromCodePoint(f.codePointAt(end)!))) continue;
        add(from[at]!, to[end - 1]!, [i], true);
      }
    }
  }
  return longestFirst([...out.values()]);
}

/** Whether a watched service's name counts anywhere in `text` (header): what the harness's second check refuses. */
export const serviceNamed = (text: string, services: readonly string[], options: ServiceMatchOptions = {}): boolean =>
  serviceMatches(text, services, options).length > 0;

// ---- Every other name held -----------------------------------------------------------------------

/** One letter, digit, sign or symbol joiner of a text, folded: where it is, whether it is typed as a capital, and what comes before it. */
interface Letter {
  char: string; start: number; end: number; capital: boolean; digit: boolean; unspaced: boolean;
  /** Characters that are no part of a word stand before it (or it is the first); a line break among them. */
  apart: boolean; line: boolean;
  /** A new word, a letter after a digit or the other way round, or right after an apostrophe: where a name may start or end. */
  edge: boolean;
  /** "&" or "+" in typed text; never set on letters (literal "and" stays letters so leading/trailing/lone "and" matches). */
  sym?: true;
  /** Compiled pattern only: > 0 marks a middle joiner slot allowing any &/+ run and up to `conjCount` "and"s (Codex review 9, H1). */
  conjCount?: number;
  /** Compiled pattern only: exact joiner tokens written in the name for this slot, to detect conjunction swaps. */
  conjSeq?: readonly string[];
}
/** Builds a pattern from `lettersOf(name)`: trims edge &/+, keeps edge/lone "and" literal, collapses middle joiner runs into counted slots. */
function patternOf(raw: readonly Letter[]): Letter[] {
  type Item = { kind: "lit"; letter: Letter } | { kind: "sym"; letter: Letter } | { kind: "and"; letters: [Letter, Letter, Letter] };
  const items: Item[] = [];
  for (let i = 0; i < raw.length;) {
    const a = raw[i]!, n = raw[i + 1], d = raw[i + 2], after = raw[i + 3];
    if (a.sym) { items.push({ kind: "sym", letter: a }); i++; continue; }
    if (a.char === "a" && a.edge && n && n.char === "n" && !n.apart && !n.line && !n.sym
      && d && d.char === "d" && !d.apart && !d.line && !d.sym && (!after || after.edge)) {
      items.push({ kind: "and", letters: [a, n, d] }); i += 3; continue;
    }
    items.push({ kind: "lit", letter: a }); i++;
  }
  let lo = 0, hi = items.length;
  while (lo < hi && items[lo]!.kind === "sym") lo++;
  while (hi > lo && items[hi - 1]!.kind === "sym") hi--;
  if (lo === hi) return [];
  const slice = items.slice(lo, hi);
  const out: Letter[] = [];
  for (let i = 0; i < slice.length; i++) {
    const it = slice[i]!;
    if (it.kind === "lit") { out.push(it.letter); continue; }
    if (it.kind === "and" && (i === 0 || i === slice.length - 1)) { out.push(...it.letters); continue; }
    const tok = it.kind === "sym" ? it.letter.char : "and", prev = out.at(-1);
    if (prev?.conjCount) { prev.conjCount += 1; prev.conjSeq = [...prev.conjSeq!, tok]; continue; }
    const first = it.kind === "sym" ? it.letter : it.letters[0];
    out.push({ char: tok, start: first.start, end: first.end, capital: false, digit: false, unspaced: false, apart: first.apart, line: first.line, edge: true, conjCount: 1, conjSeq: [tok] });
  }
  return out;
}
/**
 * The letters, digits and symbol joiners (&, +) of a text, one by one, whatever stands between them (tokenize's rules for what a word is).
 * `signs`: its signs too, each a word of its own, with what only changes how it looks (a skin tone, its emoji form).
 */
function lettersOf(text: string, own = false, signs = false): Letter[] {
  const out: Letter[] = [];
  let apart = true, line = false, apostrophe = false;
  for (let i = 0; i < text.length;) {
    // Plain letters, digits, spaces and "&"/"+", most of any text: read as the rest are, without the folding.
    const code = text.charCodeAt(i), upper = code >= 65 && code <= 90, number = code >= 48 && code <= 57;
    if (upper || number || (code >= 97 && code <= 122)) {
      const before = out.at(-1);
      out.push({ char: upper ? String.fromCharCode(code + 32) : text[i]!, start: i, end: i + 1, capital: upper, digit: number, unspaced: false, apart, line,
        edge: apart || apostrophe || before === undefined || before.digit !== number || before.unspaced || before.sym === true });
      apart = line = apostrophe = false; i++; continue;
    }
    if (code === 32) { apart = true; i++; continue; }
    if (code === 38 || code === 43) {
      out.push({ char: text[i]!, start: i, end: i + 1, capital: false, digit: false, unspaced: false, apart, line, edge: true, sym: true });
      apart = true; line = apostrophe = false; i++; continue;
    }
    const raw = String.fromCodePoint(text.codePointAt(i)!), next = i + raw.length, c = readAs(raw, own);
    if (signs) {
      const before = out.at(-1), sign = raw.normalize("NFKC");
      if (!apart && before && isSign(before.char) && SIGN_AFTER.test(raw)) { before.end = next; i = next; continue; }
      if (isSign(sign)) {
        out.push({ char: sign, start: i, end: next, capital: false, digit: false, unspaced: true, apart, line, edge: true });
        apart = line = apostrophe = false; i = next; continue;
      }
    }
    if (SKIPPED.test(c)) { i = next; continue; }
    if (MARK.test(c) && out.length && !apart && !out.at(-1)!.sym) { out.at(-1)!.end = next; i = next; continue; }
    if (APOSTROPHE.test(c) && !apart) { apostrophe = true; i = next; continue; }
    for (const char of fold(c)) {
      if (char === "&" || char === "+") {
        out.push({ char, start: i, end: next, capital: false, digit: false, unspaced: false, apart, line, edge: true, sym: true });
        apart = true; line = apostrophe = false; continue;
      }
      if (!/[\p{L}\p{Nd}]/u.test(char)) { apart = true; line ||= LINE_BREAK.test(char); continue; }
      const digit = /\p{Nd}/u.test(char), unspaced = !digit && UNSPACED.test(char), before = out.at(-1);
      out.push({ char, start: i, end: next, capital: CAPITAL.test(c), digit, unspaced, apart, line,
        edge: apart || apostrophe || unspaced || before === undefined || before.digit !== digit || before.unspaced || before.sym === true });
      apart = line = apostrophe = false;
    }
    i = next;
  }
  return out;
}
/** Little words a question is built of: a name of only these ("IT", "Next Week") counts only with its capitals (`nameRule`). */
const GRAMMAR: ReadonlySet<string> = new Set([...SMALL_WORDS, "a", "i", "it", "is", "are", "was", "be", "do", "does", "did", "has", "have", "can", "will", "we", "us", "our",
  "you", "your", "my", "me", "he", "she", "they", "them", "this", "that", "these", "those", "all", "any", "no", "not", "one", "up", "out", "off", "over", "as", "if", "so",
  "who", "what", "when", "where", "why", "how", "next", "last", "now", "today", "tonight", "tomorrow", "week", "weekend", "day", "morning", "afternoon", "evening", "night", "noon"]);
/** A non-letter, non-digit character outside ordinary date/time punctuation and apostrophes: marks like "+", "#", "!", "=" that turn an ordinary word or number into a name (Codex review 13, #H1). */
const SIGN_MARK = /[^\p{L}\p{Nd}\p{M}\s,\-\u2010-\u2015\u2212./:()[\]'\u2018\u2019\u02bc\u02b9`\u00b4]/u;
const hasSignMark = (s: string): boolean => [...s].some(c => SIGN_MARK.test(c) && !SKIPPED.test(c));
const innerMarksOf = (inner: string): string[] => [...inner].filter(c => SIGN_MARK.test(c) && !SKIPPED.test(c) && !isSign(c) && c !== "&" && c !== "+");
const stripInnerMarks = (inner: string): string => [...inner].map(c => SIGN_MARK.test(c) && !SKIPPED.test(c) && !isSign(c) && c !== "&" && c !== "+" ? " " : c).join("");
function hasMarksInOrder(span: string, marks: readonly string[]): boolean {
  let pos = 0;
  for (const m of marks) {
    const at = span.indexOf(m, pos);
    if (at < 0) return false;
    pos = at + m.length;
  }
  return true;
}
// What a day, a date or a time is, written out as people write one (Codex review 14, #1): the whole name must be exactly one of these.
const WEEKDAY = "(?:sun|mon|tues|wednes|thurs|fri|satur)days?", WEEKDAY_SHORT = "(?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\\.?", ANY_WEEKDAY = `(?:${WEEKDAY}|${WEEKDAY_SHORT})`;
const MONTH = "(?:january|february|march|april|may|june|july|august|september|october|november|december)", MONTH_SHORT = "(?:jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.?";
const YEAR = "(?:19|20)\\d{2}";
const whole = (...forms: string[]) => new RegExp(`^(?:${forms.join("|")})$`, "iu");
/** One weekday, one month, or "1st Sunday": joined ones ("Mon-Fri", "Sunday & Wednesday") are a name (Codex review 15, #1), and a short one ("SAT", "Jan") may be a group's own. */
const DAYS = whole(WEEKDAY, MONTH, `(?:1st|2nd|3rd|4th|5th)\\s+${WEEKDAY}`);
const LED = `(?:${ANY_WEEKDAY},?\\s+)?`, A_MONTH = `(?<month>${MONTH}|${MONTH_SHORT})`, A_DAY = "(?<day>\\d{1,2})(?<nth>st|nd|rd|th)?", IN_YEAR = `(?:(?:,\\s*|\\s+)(?<year>${YEAR}))?`;
const MONTH_DAY = whole(`${LED}${A_MONTH}\\s+(?:the\\s+)?${A_DAY}${IN_YEAR}`), DAY_MONTH = whole(`${LED}(?:the\\s+)?${A_DAY}\\s+(?:of\\s+)?${A_MONTH}${IN_YEAR}`);
const NUMERIC = whole("(?<month>\\d{1,2})/(?<day>\\d{1,2})(?:/(?<short>\\d{2}))?"), NUMERIC_YEAR = whole(`(?<month>\\d{1,2})([/.-])(?<day>\\d{1,2})\\2(?<year>${YEAR})`), YEAR_FIRST = whole(`(?<year>${YEAR})([/-])(?<month>\\d{1,2})\\2(?<day>\\d{1,2})`);
const CLOCK = /^(\d{1,2})(?:([:.])(\d{2}))?\s*([ap]\.?m\.?)?$/iu;
const realDay = (month: number, day: number, year = 2024) => month >= 1 && month <= 12 && day >= 1 && new Date(Date.UTC(year, month - 1, day)).getUTCMonth() === month - 1;
const nthOf = (day: number) => day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th";
/** A clock time: with "am" or "pm", or with a colon on a five-minute mark (services start on one; "3:16" and "4:12" are verses, and groups' names). */
function clockTime(text: string): boolean {
  const [, h, sep, m, half] = CLOCK.exec(text) ?? [], hour = Number(h), minute = Number(m ?? 0);
  if (h === undefined || minute > 59) return false;
  return half ? hour >= 1 && hour <= 12 : sep === ":" && hour <= 23 && minute % 5 === 0;
}
/** A date with a month's name: a day that month has, with its own ending ("22nd"), "of" and "the" only as people say them. */
function writtenDate(text: string): boolean {
  const g = (MONTH_DAY.exec(text) ?? DAY_MONTH.exec(text))?.groups;
  if (!g) return false;
  const month = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(g["month"]!.slice(0, 3).toLowerCase()) / 3 + 1, day = Number(g["day"]), nth = g["nth"]?.toLowerCase();
  return realDay(month, day, g["year"] ? Number(g["year"]) : undefined) && (nth === undefined || nth === nthOf(day));
}
/** A date in numbers. One with no whole year that only rises and ends by 18 is as well a class's grades or ages ("3/4", "10/11/12"), so it is a name. */
function numericDate(text: string): boolean {
  const g = (NUMERIC.exec(text) ?? NUMERIC_YEAR.exec(text) ?? YEAR_FIRST.exec(text))?.groups;
  if (!g) return false;
  const month = Number(g["month"]), day = Number(g["day"]), short = g["short"] === undefined ? undefined : Number(g["short"]);
  if (!g["year"] && month < day && (short === undefined ? day <= 18 : day < short && short <= 18)) return false;
  return realDay(month, day, g["year"] ? Number(g["year"]) : short === undefined ? undefined : 2000 + short);
}
/** A name's own words and numbers, one kind of dash and space, without the punctuation around them; "" for one with a sign, mark or number of another kind. */
const asWritten = (name: string): string => /[\p{No}\p{Nl}\p{C}\p{M}\p{S}]/u.test(name.trim().replace(/\u2212/gu, "-")) ? ""
  : compatForm(name).replace(/[\u2010-\u2015\u2212]/gu, "-").replace(/\s+/gu, " ").replace(/^[\s,\-./:()[\]]+|[\s,\-/:()[\]]+$/gu, "");
/**
 * A service, role, room or group named only by ONE day, date or time ("Sunday", "Nov 29, 2026", "9:30 AM"): the owner lets those words go to the AI as
 * typed in a question (2026-12-26). Said by what it must be, never by what it mustn't, so anything not above is a name ("35-49", "Sunday 9:30 AM", "6pm-8pm",
 * "3:16", "1st and 3rd Sundays"; Codex reviews 14 and 15, #1): a sign, mark or number of another kind, or a letter of another script, included.
 */
export function namedByTimeOnly(name: string): boolean {
  const text = asWritten(name);
  return DAYS.test(text) || writtenDate(text) || numericDate(text) || clockTime(text);
}
/** One of those, or a bare number of one or two digits: an ordinary word in a question, and still a name in a role or a note (Codex review 12, #M1; review 13, #H2). */
export const ordinaryDateOrNumber = (name: string): boolean => namedByTimeOnly(name) || /^\d{1,2}\.?$/u.test(asWritten(name));

/** What else a day, a date or a time is said with, and what joins two of them beside GRAMMAR's little words ("Monday through Friday", "6 p.m.-8 p.m.", "noon to two"). */
const OF_A_TIME: ReadonlySet<string> = new Set(["am", "pm", "p", "st", "nd", "rd", "th", "h", "hr", "hour", "oclock", "noon", "midday", "midnight", "morning", "afternoon", "evening", "night", "today", "tonight", "tomorrow",
  "day", "daily", "week", "weekly", "weekday", "weeknight", "midweek", "weekend", "month", "monthly", "year", "zero", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
  "twenty", "thirty", "forty", "fourty", "fifty", "sixty", "seventy", "eighty", "ninety", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth",
  "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth", "thirtieth"]);
const JOINING: ReadonlySet<string> = new Set(["through", "thru", "thro", "til", "till", "until", "between", "every", "each", "both", "plus",
  "before", "after", "past", "half", "quarter", "min", "minute", "early", "late", "mid", "only", "other", "oh", "o", "clock", "sharp", "dot", "hundred", "time", "around", "about", "approx", "approximately", "ish", "start", "starting", "end", "ending", "onward",
  // (Time zones, short or in words: beside a time they say which one; "Eastern" or "Central" alone is a name.)
  "et", "est", "edt", "ct", "cst", "cdt", "mt", "mst", "mdt", "pt", "pst", "pdt", "akst", "akdt", "akt", "hst", "hdt", "ast", "adt", "nst", "ndt", "gmt", "utc", "bst", "ist", "wet", "west", "cet", "cest", "eet", "eest", "msk", "wat", "cat", "eat", "sast", "gst", "pkt", "sgt", "hkt", "pht",
  "jst", "kst", "aest", "aedt", "acst", "acdt", "awst", "nzst", "nzdt", "eastern", "central", "mountain", "pacific", "atlantic", "alaska", "hawaii", "newfoundland", "standard", "daylight", "saving", "local"]);
/** Whether a name is only days, dates, times, numbers and what joins them, however written ("7", "35-49", "Mon-Fri", "6 p.m. to 8 p.m.", "M/W/F"): kept in where a role is said
 *  by its own name in a note (draft-request.ts). Read word by word, so no way to join them is missed (Codex reviews 15, #1, and 16, #4). */
export function datesAndNumbersOnly(name: string): boolean {
  const text = compatForm(name), words = tokenize(text).tokens.filter(t => t.conj !== "sym");
  const of = (set: ReadonlySet<string>, w: string) => set.has(w) || (w.endsWith("s") && set.has(w.slice(0, -1)));
  const time = ({ folded: w, digit }: Token) => digit || isCalendarWord(w, true) || of(OF_A_TIME, w) || /^(?:m|tu?|w|th|f|sa|su)+$/u.test(w);
  return !UNSPACED.test(text) && words.every(t => time(t) || GRAMMAR.has(t.folded) || of(JOINING, t.folded)) && words.some(time);
}

/** Where a held name is looked for: a question typed in Ask (and Harness.check), or a role's name / note (draft-request.ts). */
export type NamePlace = "question" | "note";
export interface NameRuleOptions { readonly generic?: boolean; readonly common?: ReadonlySet<string> }
/** Whether a held name counts in a place, whether its signs must be typed (`"sign"` for Unicode/currency signs, `"edge"` for edge/inline marks), and whether unsigned matches need capitals. */
export interface NameRule { readonly count: boolean; readonly signs: "none" | "sign" | "edge"; readonly capitals: boolean }

/**
 * The one decision for every non-service name Ozzie holds (roles on this plan, kept roles, rooms, Check-Ins locations,
 * workflows, steps, forms, signups, Check-Ins events, events and groups; Codex reviews 13, #H1, #H2, and 16, #1 to #3).
 * In a question a name counts in any case, unless
 *  (a) the whole of it is one day, date or time, or a number of one or two digits (`ordinaryDateOrNumber`): never;
 *  (b) it is a form's, signup's, event's or group's (`generic`) of only words every church uses (EVERY_CHURCH): never; or of only
 *      common words (`common`; "Hope"): with its capitals. Neither once a number stands in it ("Room 7", "Week 2");
 *  (c) it is little words alone, with no day and no number ("IT", "Next Week"): with its capitals.
 * In a role's name and in a note (a) counts too. A name its signs make one ("Sunday +", "#42", "🎸 Sunday") counts with them.
 */
export function nameRule(name: string, place: NamePlace, options: NameRuleOptions = {}): NameRule {
  const raw = name.trim();
  if (!raw) return { count: false, signs: "none", capitals: false };
  const text = compatForm(raw).replace(/\[/gu, "(").replace(/\]/gu, ")").replace(/\s+/gu, " ");
  const hasUnicodeSign = hasSign(text);
  const pattern = patternOf(lettersOf(text, true, false));
  if (!pattern.length) return hasUnicodeSign ? { count: true, signs: "sign", capitals: false } : { count: false, signs: "none", capitals: false };
  const tok = tokenize(text, true), st = serviceTokens(tok.tokens, tok.gaps);
  const words = st.tokens.filter((_, i) => !st.conj[i]).map(t => t.raw.toLowerCase());
  /** Words of a spaced script and no number: all that the exceptions (b) and (c) can be. */
  const worded = words.length > 0 && !UNSPACED.test(text) && !st.tokens.some(t => t.digit);
  const lead = text.slice(0, pattern[0]!.start).trim(), trail = text.slice(pattern.at(-1)!.end).trim();
  const inner = text.slice(pattern[0]!.start, pattern.at(-1)!.end);
  const signs = hasUnicodeSign ? "sign" : hasSignMark(lead) || hasSignMark(trail) || innerMarksOf(inner).length > 0 ? "edge" : "none";
  const little = (w: string) => GRAMMAR.has(w) || w === "am" || w === "pm";
  const every = (w: string) => !PEOPLE_TOO.has(w) && (EVERY_CHURCH.has(w) || little(w) || isCalendarWord(w) || (w.endsWith("s") && EVERY_CHURCH.has(w.slice(0, -1))));
  if (options.generic && worded && words.every(every) && !words.every(w => little(w) || isCalendarWord(w))) return { count: signs !== "none", signs, capitals: false };
  if (place === "question") {
    if (ordinaryDateOrNumber(raw)) return { count: false, signs: "none", capitals: false };
    if (signs !== "none" && ordinaryDateOrNumber(hasUnicodeSign ? withoutSigns(text) : stripInnerMarks(inner))) return { count: true, signs, capitals: false };
  }
  const common = options.generic ? options.common : undefined;
  return { count: true, signs: "none", capitals: worded && (words.every(little) || (common !== undefined && words.every(w => every(w) || PEOPLE_TOO.has(w) || common.has(w)))) };
}

/** A name as it is looked for: its letters/joiners, content word indices, prefilter flats, and its own punctuation around them. */
interface Held {
  name: string;
  pattern: Letter[];
  /** Non-conjunction indices in `pattern`, where each content word starts in that list, and each word's flat string for prefiltering. */
  origIdx: number[]; words: number[]; wordFlats: string[];
  ordinary: boolean;
  /** Its inner words are only a day/date/time/small-number or generic church words while its edge/inline marks make it a name ("Sunday +", "#42", "Sunday # 22"): counts only with those marks. */
  needEdge: boolean;
  lead: string; trail: string; innerMarks: readonly string[];
  /** The whole of a name with a sign in it, signs, letters and joiners in a row; empty for any other. */
  signed: Letter[]; signedFlats: string[]; sLead: string; sTrail: string;
  /** Its range said another way (`rangesOf`). */
  ranged?: boolean;
  /** For an `accented` name: its plain spelling, which counts only typed without its accents, or itself, only typed with one. */
  plain?: boolean;
}
const flatOf = (letters: readonly Letter[]) => letters.map(l => l.conjSeq ? l.conjSeq.join("") : l.char).join("");
const prepared = new Map<string, Held | null>();
function heldName(name: string, asOwn: boolean, place: NamePlace = "question", generic = false): Held | null {
  const key = `${asOwn ? "own" : "latin"}:${place}:${generic ? "g:" : ""}${name}`, had = prepared.get(key);
  if (had !== undefined) return had;
  const rule = nameRule(name, place, { generic });
  let held: Held | null = null;
  if (rule.count) {
    // Cleaned with the one shared normal form (`service` above; Codex review 10, #H1, #H2).
    const text = compatForm(name.trim()).replace(/\[/gu, "(").replace(/\]/gu, ")").replace(/\s+/gu, " ");
    const pattern = rule.signs === "sign" ? [] : patternOf(lettersOf(text, asOwn, false));
    const signed = hasSign(text) ? patternOf(lettersOf(text, asOwn, true)) : [];
    const signedFlats = signed.length ? (() => {
      const idx = signed.flatMap((l, i) => l.conjCount ? [] : [i]);
      const ws = idx.flatMap((oi, i) => i === 0 || signed[oi]!.apart || oi > idx[i - 1]! + 1 || signed[oi]!.digit !== signed[idx[i - 1]!]!.digit || signed[oi]!.unspaced !== signed[idx[i - 1]!]!.unspaced ? [i] : []);
      return ws.map((a, w) => idx.slice(a, ws[w + 1] ?? idx.length).map(oi => signed[oi]!.char).join(""));
    })() : [];
    const sLead = signed.length ? text.slice(0, signed[0]!.start).trim() : "", sTrail = signed.length ? text.slice(signed.at(-1)!.end).trim() : "";
    if (pattern.length) {
      const origIdx = pattern.flatMap((l, i) => l.conjCount ? [] : [i]);
      const wordStarts = origIdx.flatMap((oi, i) => i === 0 || pattern[oi]!.apart || oi > origIdx[i - 1]! + 1 || pattern[oi]!.digit !== pattern[origIdx[i - 1]!]!.digit ? [i] : []);
      const wordFlats = wordStarts.map((a, w) => origIdx.slice(a, wordStarts[w + 1] ?? origIdx.length).map(oi => pattern[oi]!.char).join(""));
      const lead = text.slice(0, pattern[0]!.start).trim(), trail = text.slice(pattern.at(-1)!.end).trim();
      const inner = text.slice(pattern[0]!.start, pattern.at(-1)!.end);
      held = { name, pattern, origIdx, words: wordStarts, wordFlats,
        ordinary: rule.capitals, needEdge: rule.signs === "edge",
        lead, trail, innerMarks: innerMarksOf(inner),
        signed, signedFlats, sLead, sTrail };
      // (Its words name nothing by themselves, or it has none: only the whole of it, sign and all, is the name.)
    } else if (signed.length) held = { name, pattern: [], origIdx: [], words: [], wordFlats: [], ordinary: false, needEdge: false, lead: "", trail: "", innerMarks: [], signed, signedFlats, sLead, sTrail };
  }
  if (prepared.size > 5000) prepared.clear();
  prepared.set(key, held);
  return held;
}
/** Precomputes, for every index in `typed`, the first index >= i that isn't a same-line &/+ symbol. */
function symRuns(typed: readonly Letter[]): Int32Array {
  const end = new Int32Array(typed.length + 1);
  end[typed.length] = typed.length;
  for (let i = typed.length - 1; i >= 0; i--) end[i] = typed[i]!.sym && !typed[i]!.line ? end[i + 1]! : i;
  return end;
}
/** Aligns `pattern` against `typed` starting at `at`; each joiner slot matches any &/+ run and 0..=conjCount "and"s (Codex review 9, H1). */
function align(pattern: readonly Letter[], typed: readonly Letter[], symEnd: Int32Array, at: number, sharedFailed: Uint8Array | null): { endTi: number; conjChanged: boolean; mapped: number[] } | null {
  const pn = pattern.length;
  if (!pn || at >= typed.length || typed[at]!.sym || (!typed[at]!.edge && !pattern[0]!.unspaced)) return null;
  const ends = (j: number) => j >= typed.length || typed[j]!.edge;
  const mapped = new Array<number>(pn).fill(-1);
  const stride = typed.length + 1;
  const step = (pi: number, ti: number, conjChanged: boolean): { endTi: number; conjChanged: boolean } | null => {
    if (pi === pn) {
      if (pattern[pn - 1]!.unspaced || ends(ti)) return { endTi: ti, conjChanged };
      if (ti < typed.length && !typed[ti]!.sym && typed[ti]!.char === "s" && ends(ti + 1)) return { endTi: ti + 1, conjChanged };
      if (ti + 1 < typed.length && !typed[ti]!.sym && !typed[ti + 1]!.sym && typed[ti]!.char === "e" && typed[ti + 1]!.char === "s" && ends(ti + 2)) return { endTi: ti + 2, conjChanged };
      return null;
    }
    const key = pi * stride + ti;
    if (pi > 0 && sharedFailed && sharedFailed[key]) return null;
    const p = pattern[pi]!;
    if (p.conjCount) {
      const stops: { to: number; exact: boolean }[] = [];
      const seq: string[] = [], want = p.conjSeq!;
      let cur = ti, overflow = false;
      const eatSyms = () => {
        const next = symEnd[cur]!;
        if (!overflow && next - cur <= want.length - seq.length) { for (let j = cur; j < next; j++) seq.push(typed[j]!.char); }
        else if (next > cur) overflow = true;
        cur = next;
      };
      const sameSeq = () => !overflow && seq.length === want.length && seq.every((x, idx) => x === want[idx]);
      eatSyms();
      stops.push({ to: cur, exact: sameSeq() });
      for (let used = 0; used < p.conjCount; used++) {
        if (cur + 2 < typed.length && !typed[cur]!.line && !typed[cur]!.sym && typed[cur]!.char === "a"
          && !typed[cur + 1]!.line && !typed[cur + 1]!.sym && typed[cur + 1]!.char === "n"
          && !typed[cur + 2]!.line && !typed[cur + 2]!.sym && typed[cur + 2]!.char === "d") {
          if (!overflow && seq.length < want.length) seq.push("and"); else overflow = true;
          cur += 3;
          eatSyms();
          stops.push({ to: cur, exact: sameSeq() });
        } else break;
      }
      const wantCap = pi + 1 < pn && pattern[pi + 1]!.capital;
      stops.sort((a, b) => Number(b.exact) - Number(a.exact) || Number(wantCap && typed[b.to]?.capital === true) - Number(wantCap && typed[a.to]?.capital === true) || b.to - a.to);
      for (const stop of stops) {
        const hit = step(pi + 1, stop.to, conjChanged || !stop.exact);
        if (hit) return hit;
      }
      if (pi > 0 && sharedFailed) sharedFailed[key] = 1;
      return null;
    }
    // Stray "&" or "+" run between non-conjunction characters separates them as punctuation did.
    const pos = pi > 0 && !pattern[pi - 1]!.conjCount ? symEnd[ti]! : ti;
    if (pos < typed.length && !typed[pos]!.sym && typed[pos]!.char === p.char && !(pi > 0 && typed[pos]!.line)) {
      mapped[pi] = pos;
      const hit = step(pi + 1, pos + 1, conjChanged);
      if (hit) return hit;
    }
    if (pi > 0 && sharedFailed) sharedFailed[key] = 1;
    return null;
  };
  const hit = step(0, at, false);
  return hit ? { ...hit, mapped } : null;
}
/**
 * One place a name held is in a text. `spelled`: letter by letter; `respelled`: broken inside a word, two of its words typed as one, or with "&" for "and";
 * `capitals`: typed with every capital the name has, or as no sentence is ("hope!"); `signed`: a name with a sign in it, typed with its sign.
 */
export interface HeldMatch { readonly start: number; readonly end: number; readonly name: string; readonly spelled: boolean; readonly respelled: boolean; readonly capitals: boolean; readonly signed: boolean }
/** A question's end, which a name in one is never read over unless it is recorded with such a sign. A period or a line break ends none: "Bldg. C" is a name (Codex review 30, #H1). */
const ENDS = /[?!]/u;
/** All matches across Latin and own-script readings before span tie-breaking (`heldMatches` and `thingMatches`). */
function heldAll(text: string, names: readonly string[], place: NamePlace = "question", generic = false): HeldMatch[] {
  const [latin, asOwn] = readings([text, ...names]).map(own => heldRead(text, names, own, place, generic).filter(m => place === "note" || !ENDS.test(compatForm(text.slice(m.start, m.end))) || ENDS.test(compatForm(m.name))));
  if (!asOwn) return latin!;
  // (Found both ways: what either says of it.)
  const all = new Map<string, HeldMatch>();
  for (const m of [...latin!, ...asOwn]) {
    const key = `${m.start}:${m.end}:${m.name}`, had = all.get(key);
    all.set(key, had ? { ...m, spelled: m.spelled || had.spelled, respelled: m.respelled || had.respelled, capitals: m.capitals || had.capitals, signed: m.signed || had.signed } : m);
  }
  return longestFirst([...all.values()]);
}
/**
 * The one rule for whether a name Ozzie holds is in a text, however it is typed (asking `nameRule` for whether it counts
 * and whether its signs or capitals must be there; Codex review 13, #H1, #H2): the same letters and digits in the same
 * order, whole, whatever their case, accents and look-alikes, and whatever stands between its words (any punctuation,
 * brackets and spaces, however many; nothing at all), with a plural or possessive "s" or "es" after it; its words spelled
 * out letter by letter ("F O H", "C 3", "1-0-1"); and, for a name of six letters or more, broken anywhere ("Cop per Loft"), one of
 * four or five with a hyphen ("set-up"), any at a capital inside a word ("Pre K"). "&", "+" and "and" are one joining token. Never over a line break. `numbers`: look for it in a role's name or a note (`"note"`).
 * Longest first; may overlap.
 */
export function heldMatches(text: string, names: readonly string[], numbers = false): HeldMatch[] {
  return bestOnSpan(heldAll(text, names, numbers ? "note" : "question"), m => matchRank(text, m));
}
function heldRead(text: string, names: readonly string[], asOwn: boolean, place: NamePlace = "question", generic = false): HeldMatch[] {
  const { norm, toOrig } = compatMapped(text);
  return heldReadNorm(norm, names, asOwn, place, generic).map(m => {
    const [start, end] = toOrig(m.start, m.end);
    return { ...m, start, end };
  });
}
/** A range of numbers, times or weekdays, or two of them, in a name ("5-6", "K-2", "6th & 7th", "6pm-8pm", "Mon-Fri"): one says it as well with "to", "through" or "and" between them. */
const RANGE = new RegExp(`(?<=(?:\\p{Nd}|(?<!\\p{L})k)(?:st|nd|rd|th|s|\\s?[ap]\\.?m\\.?)?|(?<!\\p{L})${ANY_WEEKDAY})\\s*(?:[-\\u2010-\\u2015\\u2212&+]|\\s(?:to|and|through|thru)\\s)\\s*(?=\\p{Nd}|(?:k|${ANY_WEEKDAY})(?!\\p{L}))`, "giu");
/** The same name with its range said each other way, each of which counts where the name does (Codex review 14, #1). */
const rangesOf = (name: string): string[] => name.search(RANGE) < 0 ? [] : ["-", " to ", " through ", " thru ", " & "].map(by => name.replace(RANGE, by)).filter(n => n !== name);
function heldReadNorm(text: string, names: readonly string[], asOwn: boolean, place: NamePlace = "question", generic = false): HeldMatch[] {
  const formsOf = (n: string): Held[] => { const held = heldName(n, asOwn, place, generic); return held ? [held, ...rangesOf(n).flatMap(r => { const as = heldName(r, asOwn, place, generic); return as ? [{ ...as, ranged: true }] : []; })] : []; };
  const wanted = [...new Set(names)].flatMap(n => accented(n) ? [...formsOf(n).map(h => ({ ...h, name: n, plain: false })), ...formsOf(plainOf(n)).map(h => ({ ...h, name: n, plain: true }))] : formsOf(n).map(h => ({ ...h, name: n })));
  if (!wanted.length) return [];
  const out = new Map<string, HeldMatch>();
  const typed = lettersOf(text, asOwn), symEnd = symRuns(typed), flatNoSym = flatOf(typed.filter(l => !l.sym));
  for (const held of wanted) {
    const { pattern, origIdx, words, wordFlats } = held, n = origIdx.length;
    if (!pattern.length || !wordFlats.every(w => flatNoSym.includes(w))) continue;
    const sharedFailed = pattern.some(l => l.conjCount) ? new Uint8Array(pattern.length * (typed.length + 1)) : null;
    for (let at = 0; at < typed.length; at++) {
      if (typed[at]!.sym || typed[at]!.char !== pattern[0]!.char) continue;
      const hit = align(pattern, typed, symEnd, at, sharedFailed);
      if (!hit) continue;
      const { endTi, conjChanged, mapped } = hit;
      let capitals = origIdx.every(oi => !pattern[oi]!.capital || typed[mapped[oi]!]!.capital);
      const alone = (i: number) => typed[mapped[origIdx[i]!]!]!.apart, before = (i: number) => text.slice(typed[mapped[origIdx[i]!]! - 1]!.end, typed[mapped[origIdx[i]!]!]!.start);
      // Where a word may be parted at any length: at a capital inside it, in one with small letters ("PreK", "AVTeam") or typed as one ("SET UP"), and before
      // a last letter left by itself ("Pre K" for "Prek"), but none an ordinary word ends with ("I'm", "a"; Codex review 18, #2).
      const partedAt = (a: number, b: number, i: number) => {
        const letter = pattern[origIdx[i]!]!, capital = letter.capital && (typed[mapped[origIdx[i]!]!]!.capital || origIdx.slice(a, b).some(oi => !pattern[oi]!.capital));
        return capital || (i === b - 1 && b - a >= 4 && !"aidmst".includes(letter.char));
      };
      // Apart inside a word: every letter of that word by itself, a longer name, or a hyphen in it and no space ("set-up" for "Setup"; Codex review 17, #2).
      let spelled = false, respelled = conjChanged || held.ranged === true, whole = true;
      for (let w = 0; w < words.length && whole; w++) {
        const a = words[w]!, b = words[w + 1] ?? n, firstOrig = origIdx[a]!;
        const gaps = Array.from({ length: b - a - 1 }, (_, i) => typed[mapped[origIdx[a + 1 + i]!]!]!.apart && !pattern[firstOrig]!.unspaced), count = gaps.filter(Boolean).length;
        if (!count) continue;
        // (A name of only digits: three or more of them, each by itself, "1-0-1", never two numbers of a sentence, "10 1"; Codex review 17, #1.)
        if (count === gaps.length && (!pattern[firstOrig]!.digit || origIdx.some(oi => !pattern[oi]!.digit) || (n >= 3 && origIdx.every((_, i) => i === 0 || alone(i))))) spelled = true;
        else if (!pattern[firstOrig]!.digit && (n >= 6 || gaps.every((g, i) => !g || partedAt(a, b, a + 1 + i) || (n >= 4 && !/\s/u.test(before(a + 1 + i)))))) respelled = true;
        else whole = false;
      }
      // Two words typed as one, or letters and digits separated/joined, are another spelling — never spelled out (Codex review 9, M2).
      for (const [i, w] of words.entries()) if (i > 0) {
        const curr = origIdx[w]!, prev = origIdx[w - 1]!;
        const patApart = pattern[curr]!.apart || curr > prev + 1;
        const tc = mapped[curr]!, tp = mapped[prev]!;
        const typApart = tc === tp + 1 ? typed[tc]!.apart : typed[tc]!.apart && (typed[tp + 1]!.apart || typed[tp + 1]!.sym === true);
        if (patApart !== typApart) respelled = true;
      }
      if (!whole) continue;
      const start = matchEdge(text, typed[at]!.start, held.lead, -1), end = matchEdge(text, typed[endTi - 1]!.end, held.trail, 1);
      if (held.plain !== undefined && held.plain === accented(text.slice(start, end))) continue;
      const edged = (!hasSignMark(held.lead) || start !== typed[at]!.start) && (!hasSignMark(held.trail) || end !== typed[endTi - 1]!.end) && hasMarksInOrder(text.slice(typed[at]!.start, typed[endTi - 1]!.end), held.innerMarks);
      if (held.needEdge && !edged) continue;
      // (Nor is one typed with the marks that make it a name: "saturday | sunday".)
      capitals ||= edged && (hasSignMark(held.lead + held.trail) || held.innerMarks.length > 0);
      if (held.ordinary && !capitals && !(spelled && n >= 4)) continue;
      out.set(`${start}:${end}:${held.name}`, { start, end, name: held.name, spelled, respelled, capitals, signed: false });
    }
  }
  // One with a sign in it: its signs and letters in a row, whatever its words are and however they are typed.
  const ofSigns = wanted.filter(h => h.signed.length), whole = ofSigns.length ? lettersOf(text, asOwn, true) : [];
  if (ofSigns.length) {
    const wholeSymEnd = symRuns(whole), wholeFlat = flatOf(whole.filter(l => !l.sym));
    for (const { name, signed, signedFlats, sLead, sTrail } of ofSigns) {
      if (!signedFlats.every(w => wholeFlat.includes(w))) continue;
      const sharedFailed = signed.some(l => l.conjCount) ? new Uint8Array(signed.length * (whole.length + 1)) : null;
      for (let at = 0; at < whole.length; at++) {
        if (whole[at]!.sym || whole[at]!.char !== signed[0]!.char) continue;
        const hit = align(signed, whole, wholeSymEnd, at, sharedFailed);
        if (!hit) continue;
        const start = matchEdge(text, whole[at]!.start, sLead, -1), end = matchEdge(text, whole[hit.endTi - 1]!.end, sTrail, 1);
        const key = `${start}:${end}:${name}`, had = out.get(key);
        out.set(key, { start, end, name, spelled: had?.spelled ?? false, respelled: had?.respelled ?? false, capitals: true, signed: true });
      }
    }
  }
  return longestFirst([...out.values()]);
}

/** Words any church's form, signup, Check-Ins event or group is called by: a name of only these, dates and GRAMMAR names no one and no church.
 *  (With none of these in it, it is a name typed with its capitals, as a room's is: "IT", "Sunday AM"; Codex review 14, #1.) */
const EVERY_CHURCH: ReadonlySet<string> = new Set(["service", "worship", "church", "campus", "main", "online", "kid", "children", "childrens", "child", "youth", "student", "adult",
  "men", "mens", "women", "womens", "family", "families", "nursery", "preschool", "elementary", "school", "class", "classes", "check", "checkin", "volunteer", "team", "group", "gathering",
  "event", "form", "sign", "signup", "registration", "ministry", "ministries", "guest", "visitor", "new", "first", "second", "third", "small"]);
/** Words above and among the dates that people are called by too ("April's Group"): never enough to say a name names no one. */
const PEOPLE_TOO: ReadonlySet<string> = new Set(["will", "april", "aprils", "may", "mays", "june", "junes", "august", "augusts"]);
/** A form's, signup's, Check-Ins event's or group's name; `written`: made only of everyday words, so it counts only as it is
 * written; `sign`: only its sign names it ("🎸 Youth"), so it counts only with it; `number`: only a number ("7"), so it counts
 * only in a note's role (draft-request.ts; Codex review 7, #5), never in a question; `service`: a service's, by the rules for
 * services (`serviceOnce`). */
export interface Thing { readonly id: string; readonly name: string; readonly written: boolean; readonly sign?: true; readonly number?: true; readonly service?: true }
/**
 * A form's, signup's, Check-Ins event's or group's name as it is kept in, or null for one that names nothing by itself
 * ("Sunday Service", "Kids Check-In"): every question at that church would lose its words. One of only everyday words
 * (`common`; "Hope", "Prayer Night") counts where it is typed with its capitals, the owner's rule for names (harness/names.ts).
 */
export function thingNamed(id: string, name: string, common: ReadonlySet<string>): Thing | null {
  // Asks the one shared decision (`nameRule`), so nothing is dropped here that another kind keeps (Codex review 13, #H1, #H2).
  const qRule = nameRule(name, "question", { generic: true, common });
  const nRule = nameRule(name, "note", { generic: true, common });
  if (!qRule.count && !nRule.count) return null;
  const trimmed = name.trim();
  if (!qRule.count) return { id, name: trimmed, written: false, number: true };
  // (How an accented name counts typed without its accents; typed with them it always does, `thingMatches`.)
  const plain = nameRule(plainOf(name), "question", { generic: true, common });
  if (plain.signs === "sign") return { id, name: trimmed, written: true, sign: true };
  return { id, name: trimmed, written: plain.capitals };
}
/** The name of a service watched before, kept in as a service watched is (`serviceMatches`): one of only words every church uses is still its own name (Codex review 20, #1). */
export function serviceOnce(name: string, common: ReadonlySet<string>): Thing | null {
  const id = `named:${name.trim()}`, as = thingNamed(id, name, common);
  return as?.number || !serviceKey(name) ? as : { ...(as ?? { id, name: name.trim(), written: true }), service: true };
}
/**
 * Where a thing's name is in a text (heldMatches via `nameRule`), by the rule for its words (thingNamed); `numbers`: as a note's role is read.
 * `beside`: the only service's names, sent as typed (LocalNames `asTyped`): what is theirs is none of a service's watched before.
 */
export function thingMatches(text: string, things: readonly Thing[], numbers = false, { beside = [], common }: { beside?: readonly string[] | undefined; common?: ReadonlySet<string> | undefined } = {}): HeldMatch[] {
  // (One with a day in it is no word of a note Ozzie writes, whatever its capitals: "sunday am" is "Sunday AM" there; Codex review 14, #2.)
  const said = (name: string) => numbers && fold(name).split(/[^\p{L}]+/u).some(w => isCalendarWord(w));
  const written = new Set(things.filter(t => t.written && !said(t.name)).map(t => t.name)), sign = new Set(things.filter(t => t.sign).map(t => t.name));
  const kept = heldAll(text, things.map(t => t.name), numbers ? "note" : "question", true)
    .filter(m => m.signed || (accented(m.name) && accented(text.slice(m.start, m.end))) || (!sign.has(m.name) && (!written.has(m.name) || m.capitals || m.spelled)));
  const once = new Set(things.filter(t => t.service).map(t => t.name));
  if (!once.size) return bestOnSpan(kept, m => matchRank(text, m));
  const all = [...once, ...beside.filter(n => serviceKey(n))], found = serviceMatches(text, all.length === 1 ? [...all, ...all] : all, { common, note: numbers });
  const theirs = found.filter(m => m.services.some(n => beside.includes(n)));
  const own = found.filter(m => !theirs.includes(m)).map((m): HeldMatch => ({ start: m.start, end: m.end, name: m.services[0]!, spelled: false, respelled: false, capitals: true, signed: false }));
  return longestFirst(bestOnSpan([...kept, ...own].filter(m => !once.has(m.name) || !theirs.some(t => t.start <= m.start && m.end <= t.end)), m => matchRank(text, m)));
}

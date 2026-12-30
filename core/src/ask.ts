// Ask Ozzie: a leader asks about what Ozzie has already read. This is the second placeholder
// boundary (never-list 7: real people's names never go to a model), held to the same rules as
// draft-request.ts. The app sends only the prepared question (`asked.sent`) on, through the harness
// (core/src/harness/index.ts prepareAgentQuestion) and native agent_step; the fact sheet and its
// request below are the earlier route's, whose native command and check were removed on 2026-11-16
// (audit item 11). They are kept for the boundary they share and its tests.
//
// What the earlier fact-sheet request held:
//  1. ASK_SYSTEM: fixed here. It also carries the meaning of
//     every fact code, so the user message holds almost no prose for a short name to collide with.
//  2. Fact lines built here from the Sunday brief, never from source text: one-letter codes,
//     counts, local times and session labels only. People are always [Person N] and positions are
//     always [Role N] (coordinator decision 2026-11-13: a position name can hold a name the roster
//     doesn't, such as "Pastor Dave's Class"); the native grammar accepts nothing else in those
//     fields. Plan titles, notes, team leaders, email text and event titles are never included. The
//     fictional email/calendar import is only included beside the fictional Sunday example, so
//     invented records are never mixed with real church data.
//  3. The question, the only free text. It is normalized (NFKC, a symbol that becomes two or more
//     letters kept as its own word so "Riley™" is "Riley TM", invisible characters removed, line
//     breaks and controls turned into spaces, square brackets turned into parentheses so a leader
//     can't forge a label); position names and roster names are replaced by their labels.
//     Questions with an email address or phone number, or asking for prayers, sermons, scripture,
//     a Bible verse or devotionals, for pastoral comfort or counsel, to send or change anything, or to
//     rank or describe people, are refused here with a plain message. So is any question naming a
//     background check (or its usual names): those are never prepared for a model, even as
//     placeholders, and the app answers them on this Mac instead (owner decision 2026-11-14).
//  4. Names in the question are matched as whole words (coordinator decision 2026-11-13, after
//     substring matching refused ordinary words: "same" for Sam, "time" for Tim, "willing" for
//     Will): every roster name term (full name, each part, each part with its punctuation removed,
//     and every run of consecutive parts joined, so "MaryKate" and "Delacruz" for "de la Cruz") in
//     folded form (case, accents, stroked letters such as ø and ł, fullwidth and invisible
//     characters ignored). Only a letter of a spaced script continues a word: digits, symbols,
//     punctuation, spaces and letters of unspaced scripts are boundaries, so "Riley2", "Rileyさん",
//     "Riley的" and "คุณRiley" are all found. An optional plural or possessive "s" ("Riley's",
//     "Rileys") is allowed. Terms in unspaced scripts (Han, Hangul, Kana, Thai) match anywhere. Names
//     spelled out letter by letter are found too: with one or two of " .-_'·" between the letters for
//     three-letter terms ("S.a.m"), and up to three of anything but letters, numbers and line breaks
//     for longer ones ("R/i/l/e/y", "R, i, l, e, y"). A term only one person has becomes that
//     person's label; adjacent terms join into one label only when each belongs to that one person
//     ("Thornbury, Riley"); a term several people share (a family surname) becomes "[a team member]".
//     A question left with nothing but labels is refused.
//     Deliberately not caught: a name broken into two words ("Ri ley"), but where `common` is given (partedNames), glued to other letters
//     ("RileyTM" typed as letters, "Samwise"), or written in look-alike letters of another script.
//  5. Fail closed: after replacement the whole user message must hold no roster name as a whole
//     word. The native route (model.rs `check_ask`, NameGuard::present_as_word) repeats the same
//     whole-word check against every name this session has shown, before any key, budget or
//     network. Rewording keeps its strict substring guard unchanged.
// A list of names can't catch names Planning Center doesn't hold (nicknames, family members); the
// panel says so and asks leaders not to type other personal details.
//
// Replies are checked before anyone sees them (acceptAskReply) and names are put back on this Mac
// only (restoreAnswer). A rejected reply is never shown or restored.
import type { AttentionReport } from "./attention-import/index.js";
import { roleOfFinding, roleWithService, serviceOfTeam, type BriefPerson, type Finding, type SundayBrief, type TeamServices } from "./sunday-brief.js";
import { applyDecisions, type DecisionChoice, type SundayDecision } from "./sunday-decisions.js";
import { BACKGROUND_LINE, forModels, kidsCountsUnknown } from "./kids-rules.js";
import { APART, BESIDE, BOOKS, compatForm, containsName, fold, folded, nameForms, nameTerms, NOT_OURS, partedNames, SENTENCE, UNSPACED } from "./draft-request.js";
import { backgroundWording, newerCharacter } from "./harness/background-wording.js";
import { SUNDAY_WORDS, type DayWords } from "./service-day.js";
import { SYSTEMS } from "./church-systems/types.js";
import { accented, CALENDAR_WORDS, heldMatches, matchRank, nameable, normExact, serviceKey, serviceMatches, serviceNamed, thingMatches, thingNamed, wordRuns, type HeldMatch, type ServiceMatch, type Thing } from "./service-names.js";

// Ozzie's one change to Planning Center is made only on the Sunday page after a person confirms it, never from Ask:
// these lines are true of the AI and of Ask whether or not adding people is on (review Y, L-Y3).
export const ASK_SYSTEM = [
  "You are Ozzie, church administration software. You prepare and explain; people decide and people go.",
  "Answer the leader's question using only the fact lines in the message, which come from checks already made on this Mac.",
  "If the facts don't fully answer it, begin with exactly: I can't tell from what I read. Then say what is missing.",
  "Never invent people, availability or willingness. No overlap found does not mean someone is free or willing; only they can say.",
  "Never rank, score, compare or label people, and keep people in the order given.",
  "Refer to people and roles only by their bracketed labels, written exactly, such as [Person 1] or [Role 1]. Add no names and no other bracketed text.",
  "You cannot send messages or change Planning Center, and you have sent and changed nothing. Never say otherwise.",
  "No prayers, sermons, scripture, blessings or devotional content.",
  "Write plain text without markdown, warm and short: under 120 words, and never show the codes.",
  "Don't describe where the facts came from; the screen already shows the source and when it was read.",
  "If asked to draft a note, write one short sentence, then a line that starts with exactly Draft note: followed by a short, kind note the leader can send themselves. Make it easy to say no, add no guilt or pressure, and sign it [Your name].",
  "Fact lines have fields separated by a vertical bar. Times are local, written YYYY-MM-DD HH:MM.",
  "S is the Sunday check: its mode (L live check, R saved recording that is not current, X example data invented for a demonstration), when it was read, how many reads, and how many didn't complete.",
  "D is the Sunday's date. F1, F2 and so on are findings.",
  "N: a role still needs people; then the role, the service time and how many more.",
  "M: the church rules ask for a scheduled Sunday lead for the role, and none is scheduled.",
  "W: a person is pending for a role; then the role, the time, the person, and s (request sent, no answer yet) or n (request not sent yet).",
  "B: a person is scheduled for a role and has a blockout in Planning Center at that time; then the role, the time, the person, and c (confirmed) or p (pending). Planning Center still counts them, so the role isn't open.",
  "K: a person is scheduled this many Sundays in a row; the church rules suggest a check-in, which is about care, not performance.",
  "G: part of the check couldn't be verified; then how many reads didn't complete, and s if the check is too old to treat as current.",
  "U: a Sunday lead is scheduled for the role, but their answer or serving time couldn't be confirmed.",
  "A: a kids team has fewer confirmed people at a service time than the church rules ask; then the role, the time, how many are confirmed, how many the rules ask for, how many more are asked with no answer yet, how many more have a request not sent yet (? where it isn't known), and u if some confirmed people aren't placed at a time or an answer couldn't be read. Pending isn't counted, and ages aren't checked.",
  "Lines under an N finding list people on that role's team; none means no one else on the team was found.",
  "Each person line has s no overlap found, c possible conflict, v availability needs confirmation or x left out; then reasons:",
  "t on the team with no overlap found, u an unanswered request elsewhere at this time, p penciled in elsewhere with the request not sent, q pending elsewhere at this time, o confirmed elsewhere at this time, b a blockout covers this time, r a blockout that can't be checked, a other schedules couldn't be read, e records say not on the team, not eligible or not available, n a detail couldn't be verified.",
  "Other lines under a finding: y confirmed for that role already; w scheduled to lead but hasn't accepted; L a team leader Planning Center lists for that team, which is oversight, not a Sunday assignment (- none listed, ? couldn't be read).",
  "H: the leader already decided this for this Sunday: o covered outside Planning Center, n not needed this Sunday, e no scheduled lead expected; then r if a later check changed something, so it needs a fresh look. Treat a decided finding without r as settled by the leader.",
  "E is an example email and calendar import of invented records, and when it was imported. E1, E2 and so on are events that need a person's decision: l a message says the room is unavailable while the calendar still lists it, c a message says it is cancelled while the calendar still shows it, m messages disagree; then the start time, n if the message says volunteers have not been contacted or ? if unknown, and u if the import is uncertain.",
  "Z: how many fact lines were left out for length. Q is the leader's question.",
].join(" ");
/** Separates the fact lines from the question; the native route splits on its last occurrence. */
export const QUESTION_PREFIX = "\nQ | ";
export const ASK_MAX_TOKENS = 600;
export const MAX_QUESTION_CHARS = 500;
/** The question after labels replace names; labels can be longer than the names they stand for. */
export const MAX_SENT_QUESTION_CHARS = 600;
export const MAX_USER_CHARS = 8000;
export const MAX_ANSWER_CHARS = 2000;
export const DRAFT_MARKER = "Draft note:";
export const NOT_COVERED = "I can't tell from what I read.";

export interface AskModelRequest { system: string; user: string; max_tokens: number }
type Names = Record<string, string>;

/** Labels for one app session: a person or position keeps the same label for every question. Local only. */
export class AskSession {
  readonly #people = new Map<string, string>();
  readonly #roles = new Map<string, string>();
  /** `scope` is the organization, so the same Planning Center person keeps one label across checks. */
  person(scope: string, id: string): string {
    const key = `${scope}\u0000${id}`;
    let label = this.#people.get(key);
    if (!label) { label = `[Person ${this.#people.size + 1}]`; this.#people.set(key, label); }
    return label;
  }
  role(name: string): string {
    let label = this.#roles.get(name);
    if (!label) { label = `[Role ${this.#roles.size + 1}]`; this.#roles.set(name, label); }
    return label;
  }
}

export interface AskSources {
  brief: SundayBrief | null;
  /** capture.names: used here to find and restore names, never placed in a request. */
  names: Names;
  /** capture.organization. */
  organization: string;
  /** Today's attention report. Only used beside the fictional Sunday example, because it is a fictional import. */
  attention?: AttentionReport | null;
  /** The leader's Sunday decisions. Only the choice and whether a later check reopened it are used;
   *  the reason a person typed (which may name anyone) never enters the facts. */
  decisions?: readonly SundayDecision[];
}
export interface AskOptions { timeZone?: string; attentionTimeZone?: string }
/** A finding the facts described, with the labels that point back to it. */
export interface AskLink { readonly finding: Finding | null; readonly page: "sunday" | "today"; readonly terms: readonly string[] }
export interface AskContext {
  /** Placeholder-only fact lines, exactly as they will be sent. */
  readonly facts: string;
  readonly scope: string;
  /** Local only. */
  readonly names: Readonly<Names>;
  /** Label to Planning Center person id, for the people in the facts. Local only. */
  readonly people: ReadonlyMap<string, string>;
  /** Label to the exact position name it stands for. Local only. */
  readonly roles: ReadonlyMap<string, string>;
  readonly basedOn: {
    readonly mode: SundayBrief["mode"]; readonly checkedAt: string | null; readonly completedAt: string;
    readonly reads: number; readonly failed: number; readonly attentionImportedAt: string | null;
  };
  /** Why the facts are incomplete, in plain English. Shown as "Worth a look". */
  readonly gaps: readonly string[];
  readonly links: readonly AskLink[];
  /** False only if the facts could not be made free of anything name-like; nothing can then be asked. */
  readonly usable: boolean;
}

// ---- Shared checks -------------------------------------------------------------------------

const LABEL = /\[(?:Person [1-9]\d{0,3}|Role [1-9]\d{0,3}|Service [1-9]\d{0,3}|Event [1-9]\d{0,3}|Your name|a team member)\]/gu;
/** Stands in for a name part several people share, such as a family surname. */
export const TEAM_MEMBER = "[a team member]";
const labelsIn = (text: string) => [...new Set(text.match(LABEL) ?? [])];
const withoutLabels = (text: string, w: string) => text.replace(LABEL, w);
/** Labels may touch whitespace or the edges, an opening quote or bracket before, and after: a
 *  possessive 's, closing punctuation, then whitespace or the end (as draft-request STANDALONE). */
const BEFORE = /[\s("'“‘]/u;
const AFTER = /^(?:['’]s)?[,.!?:;)"'”’]*(?:\s|$)/u;
/** "unknown": a square bracket outside an allowed label; "apart": a label touching other text. Raw and NFKC. Mirrored natively. */
function labelProblem(text: string, allowed: ReadonlySet<string>): "unknown" | "apart" | null {
  const forms = [text, text.normalize("NFKC")];
  for (const t of forms) {
    if (/[[\]]/.test(withoutLabels(t, ""))) return "unknown";
    for (const m of t.matchAll(LABEL)) if (!allowed.has(m[0])) return "unknown";
  }
  for (const t of forms) for (const m of t.matchAll(LABEL)) {
    const before = [...t.slice(Math.max(0, m.index - 2), m.index)].pop();
    if ((before !== undefined && !BEFORE.test(before)) || !AFTER.test(t.slice(m.index + m[0].length))) return "apart";
  }
  return null;
}
/** The boundary's name check over a whole text: labels removed outright, and replaced by spaces. */
const nameIn = (text: string, names: Names) => containsName(withoutLabels(text, ""), names) || containsName(withoutLabels(text, " "), names);

// Contact details (coordinator decision 2026-11-13), mirrored natively by `contact_detail` with
// the shared vectors in core/test/ask-parity.json.
const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;
const DIGIT = /\p{Nd}/u;
const LINE_BREAK = /[\n\r\v\f\u0085\u2028\u2029]/u;
const SPACE = /[ \t  -   　]/u;
const DOT = /[.。．｡]/u;
const DATE_SEPARATOR = /^[-/.‐-―−]$/u;
/** "x@y" with letters or numbers on both sides ("pat@church"), or, with up to three spaces around
 *  the @, a letter or number before it and a dotted domain after it ("pat @ example.org"). */
function emailAt(chars: readonly string[], at: number): boolean {
  const word = (c: string | undefined) => c !== undefined && LETTER_OR_NUMBER.test(c);
  const before = chars[at - 1];
  if ((word(before) || (before !== undefined && "._%+-".includes(before))) && word(chars[at + 1])) return true;
  let left = at - 1, right = at + 1;
  while (left >= 0 && at - left <= 3 && SPACE.test(chars[left]!)) left--;
  while (right < chars.length && right - at <= 3 && SPACE.test(chars[right]!)) right++;
  if (left === at - 1 && right === at + 1) return false;
  if (!word(chars[left])) return false;
  let domain = right;
  while (domain < chars.length && (word(chars[domain]) || chars[domain] === "-")) domain++;
  return domain > right && DOT.test(chars[domain] ?? "") && word(chars[domain + 1]);
}
interface DigitGroup { digits: number; gap: string }
/** `min` or more digits once dates (2026-11-22, 11/22/2026) and times (9:30, 10:30-11:30, 9.30) are set aside. */
function phoneLike(groups: readonly DigitGroup[], min = 7): boolean {
  let total = 0;
  for (let i = 0; i < groups.length;) {
    const a = groups[i]!, b = groups[i + 1], c = groups[i + 2];
    const date = b && c && a.gap === b.gap && DATE_SEPARATOR.test(a.gap) &&
      ((a.digits === 4 && b.digits <= 2 && c.digits <= 2) || (a.digits <= 2 && b.digits <= 2 && c.digits === 4));
    // A dotted time only when the dots don't run on, so "06.12.34.56.78" stays a phone number.
    const time = b && a.digits <= 2 && b.digits === 2 &&
      (a.gap === ":" || (a.gap === "." && (i === 0 || groups[i - 1]!.gap !== ".") && b.gap !== "."));
    if (date || time) {
      if (total >= min) return true;
      total = 0; i += date ? 3 : 2; continue;
    }
    total += a.digits; i++;
  }
  return total >= min;
}
/** `min` or more digits (any decimal digits) whose groups are separated by one to `maxGap` of anything but letters,
 *  numbers and line breaks. Mirrored natively (`digit_contact`). */
function digitContact(chars: readonly string[], maxGap: number, min: number): boolean {
  let groups: DigitGroup[] = [], digits = 0, gap = "";
  for (const c of [...chars, "\n"]) {
    if (DIGIT.test(c)) {
      if (!digits && groups.length) groups.at(-1)!.gap = gap;
      digits++; gap = "";
      continue;
    }
    if (digits) { groups.push({ digits, gap: "" }); digits = 0; }
    if (!groups.length) continue;
    if (!LETTER_OR_NUMBER.test(c) && !LINE_BREAK.test(c) && [...gap].length < maxGap) gap += c;
    else { if (phoneLike(groups, min)) return true; groups = []; gap = ""; }
  }
  return false;
}
/** An email address, or 7+ digits (any decimal digits) whose groups are separated by one to three of anything
 *  but letters, numbers and line breaks. Mirrored natively (`contact_detail`). */
export function hasContactDetail(text: string): boolean {
  const chars = [...text];
  return chars.some((c, i) => c === "@" && emailAt(chars, i)) || digitContact(chars, 3, 7);
}
type EmailToken = { word: [number, number] } | "at" | "dot" | "tight-dot" | "space" | "other";
/**
 * An email address written out (review 2026-11-14 C11; native `spelled_email`): word, at, word, then one or more
 * dot-word pairs ending in a 2–24 letter top-level domain, where "at" is "@", "[at]", "(at)", "{at}", "<at>" or the
 * word "at", and "dot" is a "." with no space on either side, "[dot]" and the like, or the word "dot". Spaces may
 * surround a written-out at or dot, never a bare ".", so "Ask Pat at noon. Then" is not an address.
 */
function spelledEmail(chars: readonly string[]): boolean {
  const lower = chars.map(c => /^[A-Z]$/u.test(c) ? c.toLowerCase() : c);
  const word = (c: string) => LETTER_OR_NUMBER.test(c) || "_%+-".includes(c);
  const CLOSE: Record<string, string> = { "[": "]", "(": ")", "{": "}", "<": ">" };
  const bracketed = (i: number): [EmailToken, number] | null => {
    const close = CLOSE[lower[i]!];
    if (!close) return null;
    for (const [inner, token] of [["at", "at"], ["dot", "dot"]] as const) {
      const end = i + 1 + inner.length;
      if (lower.slice(i + 1, end).join("") === inner && lower[end] === close) return [token, inner.length + 2];
    }
    return null;
  };
  const tokens: EmailToken[] = [];
  for (let i = 0; i < lower.length;) {
    const c = lower[i]!;
    if (word(c)) {
      const start = i;
      while (i < lower.length && word(lower[i]!)) i++;
      tokens.push({ word: [start, i] });
      continue;
    }
    const b = bracketed(i);
    if (b) { tokens.push(b[0]); i += b[1]; continue; }
    const token: EmailToken = c === "@" || c === "\uff20" ? "at" : ".。．｡".includes(c) ? "tight-dot" : /^\p{White_Space}$/u.test(c) ? "space" : "other";
    // A run of spaces is one space.
    if (!(token === "space" && tokens.at(-1) === "space")) tokens.push(token);
    i++;
  }
  const textOf = (t: EmailToken) => typeof t === "object" ? lower.slice(t.word[0], t.word[1]).join("") : null;
  const isWord = (t: EmailToken | undefined) => typeof t === "object";
  const joined = tokens.map((t, k): EmailToken => {
    const spaced = k > 0 && k + 1 < tokens.length && tokens[k - 1] === "space" && tokens[k + 1] === "space";
    if (spaced && textOf(t) === "at") return "at";
    if (spaced && textOf(t) === "dot") return "dot";
    if (t === "tight-dot") return isWord(tokens[k - 1]) && isWord(tokens[k + 1]) ? "dot" : "other";
    return t;
  });
  // Spaces only ever sit beside an at or a dot here; drop them there, keep them elsewhere.
  const flat: EmailToken[] = [];
  joined.forEach((t, k) => {
    const beside = (x: EmailToken | undefined) => x === "at" || x === "dot";
    if (t === "space" && (beside(joined[k + 1]) || beside(flat.at(-1)))) return;
    flat.push(t);
  });
  return flat.some((_, k) => {
    if (!isWord(flat[k]) || flat[k + 1] !== "at" || !isWord(flat[k + 2])) return false;
    let last: [number, number] | null = null;
    for (let j = k + 3; j < flat.length; j += 2) {
      const d = flat[j], w = flat[j + 1];
      if (d === "dot" && w !== undefined && typeof w === "object") last = w.word; else break;
    }
    return last !== null && last[1] - last[0] >= 2 && last[1] - last[0] <= 24 && lower.slice(last[0], last[1]).every(c => /^\p{Alphabetic}$/u.test(c));
  });
}
/**
 * hasContactDetail, and the disguises the native agent and Ask routes refuse too (`contact_detail_strict`): an email
 * address written out ("pat [at] example [dot] org", "pat at example dot org"), and 10+ digits whose groups are
 * separated by up to eight of anything but letters, numbers and line breaks ("555----123----4567"). Shared vectors:
 * core/test/ask-parity.json `pendingNative.contact`.
 */
export function hasContactDetailStrict(text: string): boolean {
  const chars = [...text];
  return hasContactDetail(text) || spelledEmail(chars) || digitContact(chars, 8, 10);
}
const contactIn = (text: string) => hasContactDetail(text) || hasContactDetail(text.normalize("NFKC"));
/** The question itself is held to the strict rule, as the native routes hold it. */
const strictContactIn = (text: string) => hasContactDetailStrict(text) || hasContactDetailStrict(text.normalize("NFKC"));

// ---- Facts -----------------------------------------------------------------------------------

const contexts = new WeakSet<AskContext>();

function stamp(iso: string | null | undefined, timeZone: string | undefined): string {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return "-";
  const parts = new Intl.DateTimeFormat("en-US", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(date);
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}
function span(interval: { starts_at: string; ends_at: string } | null, timeZone: string | undefined): string {
  if (!interval) return "-";
  const start = stamp(interval.starts_at, timeZone), end = stamp(interval.ends_at, timeZone);
  return start.slice(0, 10) === end.slice(0, 10) ? `${start}-${end.slice(11)}` : `${start}/${end}`;
}
// Coverage reasons (core/src/coverage.ts) as the one-letter codes ASK_SYSTEM explains. Unknown text never travels: "?".
const REASONS: [RegExp, string][] = [
  [/^Recorded team membership/, "t"],
  [/^Possible conflict: source records an unanswered sent request\./, "u"],
  [/^Possible conflict: unconfirmed scheduling record; invitation not sent\./, "p"],
  [/^Possible conflict: unconfirmed scheduling record; sending couldn't be verified\./, "q"],
  [/^Confirmed overlapping serving assignment\./, "o"],
  [/^Recorded overlapping blockout\./, "b"],
  [/^Blockout(?:s| times) couldn't be verified\./, "r"],
  [/^(?:Serving assignments|Duplicate serving assignment identities|Serving response or time semantics|Serving times) couldn't be verified\./, "a"],
  [/ excludes this suggestion\.$/, "e"],
  [/ couldn't be verified\.$/, "n"],
];
const reasonCodes = (reasons: string[]) => [...new Set(reasons.map(r => REASONS.find(([re]) => re.test(r))?.[1] ?? "?"))].join(",") || "?";
const byId = (a: BriefPerson, b: BriefPerson) => a.person_id.localeCompare(b.person_id, "en", { numeric: true });

const CHOICE: Record<DecisionChoice, string> = { "covered-outside": "o", "not-needed": "n", "lead-expected": "e" };
interface Line { text: string; drop: number }
/** Fact lines for the leader's question. Returns null when nothing has been checked yet. */
export function buildAskContext(session: AskSession, sources: AskSources, options: AskOptions = {}): AskContext | null {
  const { names, organization } = sources;
  if (!sources.brief) return null;
  // Background checks stay on this Mac (review M2/M3): no line about one is ever part of a question.
  const brief = forModels(sources.brief);
  const keptHere = sources.brief.findings.some(f => f.kind === "background-check") || sources.brief.not_checked.some(l => l.startsWith(BACKGROUND_LINE));
  const people = new Map<string, string>(), roles = new Map<string, string>();
  const lines: Line[] = [], links: AskLink[] = [];
  const add = (drop: number, ...fields: (string | number)[]) => lines.push({ text: fields.join(" | "), drop });
  const person = (id: string | undefined) => {
    if (!id) return "-";
    const label = session.person(organization, id);
    people.set(label, id);
    return label;
  };
  // Every position name is a label (header, point 2), restored on this Mac.
  const roleNamed = (position: string | undefined) => {
    const name = position?.trim() ?? "";
    if (!name) return "-";
    const label = session.role(name);
    roles.set(label, name);
    return label;
  };
  const role = (finding: Finding) => roleNamed(finding.position?.name);
  const tz = options.timeZone;
  // Decisions contribute their choice and reopened state only: never the typed reason, earlier reasons or changes.
  const decided = new Map(applyDecisions(brief, sources.decisions ?? []).items.flatMap(i => i.decision ? [[i.finding.id, i] as const] : []));
  const ids = (list: readonly string[] | undefined) => [...new Set(list ?? [])].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  add(0, "S", brief.mode === "live" ? "L" : brief.mode === "recording" ? "R" : "X", stamp(brief.checked_at, tz), brief.sources.reads, brief.sources.failed.length);
  // sort_date is the church's local wall-clock time with a misleading Z: its date part is the Sunday, never converted.
  if (brief.plan.date) add(0, "D", brief.plan.date);
  brief.findings.forEach((f, i) => {
    const id = `F${i + 1}`, before = lines.length;
    const r = role(f), where = span(f.position?.interval ?? null, tz);
    switch (f.kind) {
      case "needs-people": {
        add(0, id, "N", r, where, f.remaining ?? "?");
        const p = f.people;
        const buckets: [string, BriefPerson[], number][] = p ? [["s", p.suggestions, 4], ["c", p.conflicts, 3], ["v", p.unverified, 2], ["x", p.left_out, 1]] : [];
        for (const [code, list, drop] of buckets) for (const x of [...list].sort(byId)) add(drop, id, code, person(x.person_id), reasonCodes(x.reasons));
        for (const x of ids(f.confirmed)) add(2, id, "y", person(x));
        break;
      }
      case "lead-missing":
        add(0, id, "M", r, where);
        for (const x of ids(f.pending_leads)) add(0, id, "w", person(x));
        break;
      case "pending": add(0, id, "W", r, where, person(f.person_id), f.notification === "sent" ? "s" : "n"); break;
      // Each role the blockout overlaps, as Planning Center still counts them on it.
      case "blockout":
        for (const s of f.serving ?? []) add(0, id, "B", roleNamed(s.name), span(s.interval, tz), person(f.person_id), s.status === "pending" ? "p" : "c");
        break;
      case "streak": add(0, id, "K", person(f.person_id), f.sundays ?? "?"); break;
      case "worth-a-look": add(0, id, "G", brief.sources.failed.length, f.stale ? "s" : "-"); break;
      // Kids rules: counts only for the team (background checks never reach here). Where a church system doesn't say
      // whether a request was sent (`waiting`), an answer couldn't be read (`unreadable`) or someone pending here is said
      // only as confirmed at no service time (`pending_unplaced`), asked and not sent aren't known: "?", never 0 (third
      // review of issue 50, issue 61).
      case "too-few-confirmed": {
        const unknown = kidsCountsUnknown(f);
        add(0, id, "A", r, where, f.confirmed?.length ?? 0, f.needed ?? "?", unknown ? "?" : f.asked?.length ?? 0, unknown ? "?" : f.not_sent?.length ?? 0,
          ...(f.tone === "look" ? ["u"] : []));
        break;
      }
      default: add(0, id, "U", r, where);
    }
    // Team leaders: oversight, not a Sunday assignment. Absent from the brief means the read didn't complete.
    if (f.kind === "needs-people" || f.kind === "lead-missing" || f.kind === "lead-unverified") {
      if (!f.leaders) add(0, id, "L", "?");
      else if (!f.leaders.length) add(0, id, "L", "-");
      else for (const x of ids(f.leaders)) add(0, id, "L", person(x));
    }
    const d = decided.get(f.id);
    if (d?.decision) add(0, id, "H", CHOICE[d.decision.choice], ...(d.state === "reopened" ? ["r"] : []));
    links.push({ finding: f, page: "sunday", terms: [...new Set(lines.slice(before).flatMap(l => l.text.match(LABEL) ?? []))] });
  });
  const attention = brief.mode === "fictional" && sources.attention?.ok ? sources.attention : null;
  if (attention) {
    const atz = options.attentionTimeZone ?? "America/New_York";
    add(0, "E", "X", stamp(attention.imported_at, atz));
    attention.findings.forEach((f, i) => {
      const kinds = new Set(f.evidence.map(e => e.kind));
      const fields: string[] = [`E${i + 1}`, kinds.size > 1 ? "m" : kinds.has("event-cancelled") ? "c" : "l", stamp(f.start_at, atz),
        f.evidence.some(e => e.not_contacted) ? "n" : "?"];
      if (f.uncertain) fields.push("u");
      add(0, ...fields);
    });
    links.push({ finding: null, page: "today", terms: [] });
  }
  // Keep the facts within the request size: leave out people lines, least needed first, and say so.
  const budget = MAX_USER_CHARS - QUESTION_PREFIX.length - MAX_SENT_QUESTION_CHARS - 16;
  let kept = lines, dropped = 0;
  for (let level = 1; level <= 4 && kept.map(l => l.text).join("\n").length > budget; level++) {
    const before = kept.length;
    kept = kept.filter(l => l.drop !== level);
    dropped += before - kept.length;
  }
  const texts = kept.map(l => l.text);
  if (dropped) texts.push(`Z | ${dropped}`);
  const facts = texts.join("\n");
  // Fail closed, though only codes, counts, times and labels are left to check.
  const usable = !nameIn(facts, names) && !contactIn(facts);
  const n = brief.sources.failed.length;
  const gaps = [
    ...(brief.mode === "recording" ? ["This is a saved copy of a check, not a current check."] : []),
    ...(brief.stale ? ["This check is more than 30 minutes old, so it may not be current."] : []),
    ...(n ? [`${n} Planning Center ${n === 1 ? "read" : "reads"} didn't complete.`] : []),
    ...(brief.findings.some(f => f.kind === "worth-a-look" || f.kind === "lead-unverified") ? ["Some coverage couldn't be verified."] : []),
    ...(dropped ? ["Some details were left out to keep the question short."] : []),
    ...(keptHere ? [`Background checks are shown on ${dayPage(brief.day ?? SUNDAY_WORDS)} only; they're never sent to an AI.`] : []),
    ...(attention && (attention.gaps.length || attention.stale || attention.status === "worth-a-look") ? ["Part of the fictional email import needs a closer look."] : []),
  ];
  const context: AskContext = Object.freeze({
    facts, scope: organization, names: Object.freeze({ ...names }), people, roles,
    basedOn: Object.freeze({ mode: brief.mode, checkedAt: brief.checked_at, completedAt: brief.completed_at, reads: brief.sources.reads, failed: n, attentionImportedAt: attention?.imported_at ?? null }),
    gaps: Object.freeze(gaps), links: Object.freeze(links), usable,
  });
  contexts.add(context);
  return context;
}

// ---- The question ----------------------------------------------------------------------------

/** One question, prepared here and nowhere else. Leader-typed text can't become one. */
export interface AskedQuestion {
  readonly request: Readonly<AskModelRequest>;
  /** As the leader typed it. Local only. */
  readonly question: string;
  /** Placeholder form, exactly as sent; `placed`: with the labels of the places too (PrepareOptions `placeLabel`), as the harness sends it. */
  readonly sent: string;
  readonly placed: string;
  /** Every label in the request, to the person id or position name it stands for. Local only. */
  readonly people: ReadonlyMap<string, string>;
  readonly roles: ReadonlyMap<string, string>;
  /** Each watched service's label in the question, to that service's own name (PrepareOptions `services`). Local only. */
  readonly services: ReadonlyMap<string, string>;
  readonly allowed: ReadonlySet<string>;
  /** The leader asked for a note to be drafted. */
  readonly draft: boolean;
  readonly context: AskContext;
}
/** `waiting`: the line of each service the question may name that waits for its next plan, said with an answer about every service, which leaves it out (Codex review 31).
 * `service`: the question names a watched one, by a label of its own; or it "may", typed without its capitals or as a role is (Codex review 32, #1). */
export interface AskWaiting { readonly waiting?: readonly string[] | undefined; readonly service?: "named" | "may" }
export type AskPrepared = ({ ok: true; asked: AskedQuestion } | { ok: false; refusal: string }) & AskWaiting;
const asked = new WeakSet<AskedQuestion>();

/**
 * The sidebar page of the watched services, mid-sentence: "the Services page", whatever day they are on (owner decision
 * 2026-11-19; the same words as the desktop's day-phrases.ts `pageRef`).
 */
export const dayPage = (d: DayWords): string => `the ${d.page} page`;
/**
 * A fixed sentence that names "the Sunday page" (an older line kept anywhere), said with the services' page instead, for
 * display only. Nothing else is changed.
 */
export const onDayPage = (text: string, d: DayWords): string =>
  text.replace(/\b([Tt])he Sunday page\b/gu, (_m, t: string) => t === "T" ? dayPage(d).replace(/^t/u, "T") : dayPage(d));

export const REFUSALS = {
  empty: "Type a question first.",
  long: `Please keep the question under ${MAX_QUESTION_CHARS} characters.`,
  nothing: "Nothing has been checked yet, so there's nothing to ask about.",
  contact: "Ozzie doesn't send email addresses or phone numbers to the AI. Ask again without them.",
  religious: "Ozzie doesn't write prayers, sermons, scripture or devotionals. That work stays with people.",
  care: "Ozzie doesn't give pastoral care, comfort or counsel. That stays with people.",
  /** Background checks stay on this Mac (owner decision 2026-11-14); the app answers these here instead (harness-bridge.ts). */
  background: "Ozzie doesn't send questions with background-check or child-safety screening wording to the AI, so this one wasn't sent. Ask about the team by its role instead, or look at the Services page.",
  backgroundNote: "Ozzie doesn't use AI help for notes with background-check or child-safety screening wording, so nothing was sent. Here is what the Services page shows; you can write that note yourself.",
  /** A note request with that wording and nothing from the Services page to show beside it. */
  backgroundNoteAlone: "Ozzie doesn't use AI help for notes with background-check or child-safety screening wording, so nothing was sent. You can write that note yourself, or look at the Services page.",
  /** A character no question may hold once cleaned (hiddenInQuestion): the native and ozzie.church checks refuse it too. */
  hidden: "This question has a hidden or invisible character in it, so Ozzie didn't send it to the AI. Try typing it again in plain words.",
  send: "Ask can't send messages or change Planning Center. It can draft a note for you to send yourself.",
  rank: "Ozzie doesn't rank, score or label people. Ask who has no overlap found; people are listed in no particular order.",
  name: "Something in your question could be part of a name in Planning Center. Nothing was sent. Try different wording.",
  /** A watched service no check has read yet: there is nothing to answer from, and its name is never sent. */
  serviceUnread: "Ozzie hasn't read that service from Planning Center yet, so there's nothing to ask about it. Nothing was sent. Check it on the Services page first.",
  facts: "Ozzie couldn't prepare these facts without something that looks like a name, so nothing was sent.",
  apart: "Ozzie couldn't keep a name in your question apart from the words around it. Nothing was sent. Try different wording.",
  onlyNames: "Your question only has names or roles in it. Add what you'd like to know about them.",
  size: "There's too much to send with this question. Try a shorter question.",
  /** The native check found a name this Mac has seen in Planning Center that this screen didn't replace. */
  native: "Ozzie stopped this question because a word in it matches a name it has seen in Planning Center. Nothing was sent. Try asking again in other words, or ask about the role instead of the person.",
} as const;
const refuse = (refusal: string): AskPrepared => ({ ok: false, refusal });

// Requests the panel refuses, matched on the folded placeholder form so a name like "Mark" or
// "Will" (already a label) can't look like an action, and a position such as "Prayer Team" (a
// [Role N] label) can't look like a request for prayer.
const RELIGIOUS_NOUN = "pray\\w*|sermon\\w*|devotion\\w*|scripture\\w*|bless\\w*|psalm\\w*|homil\\w*|benediction\\w*|invocation\\w*|verses?|bible|gospel\\w*";
const MINISTRY = "(?:team|ministry|ministries|room|group|meeting|list|chain|night|service|requests?|partners?|volunteers?|leaders?|lead|coordinator|time|schedule|shift|slot|role|position|study|studies|class|classes|school|choir|band)\\b";
/** Full book names, for "a word from Joshua", "Joshua's encouragement" and "Philippians 4.13". */
const FULL_BOOKS = "genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|samuel|kings|chronicles|ezra|nehemiah|esther|job|psalms?|proverbs|ecclesiastes|song\\s+of\\s+(?:songs|solomon)|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|mark|luke|john|acts|romans|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|titus|philemon|hebrews|james|peter|jude|revelations?";
/** A book and chapter with a verse after a colon or a dot ("John 3:16", "Philippians 4.13", "Jer 29 v. 11"). */
const SCRIPTURE_REFERENCE = `\\b(?:[1-3]\\s?|(?:i{1,3}|first|second|third)\\s+)?(?:${FULL_BOOKS}|${BOOKS})[a-z]*\\.?\\s?\\d{1,3}\\s?(?:[:.]\\s?\\d{1,3}|,?\\s?(?:verses?|vv?\\.)\\s?\\d)`;
/** Lines quoted from scripture often enough to catch without a reference. */
const SCRIPTURE_QUOTES = [
  "be\\s+strong\\s+and\\s+(?:of\\s+good\\s+)?courage(?:ous)?", "do\\s+not\\s+be\\s+discouraged", "fear\\s+not", "i\\s+can\\s+do\\s+all\\s+things",
  "plans\\s+i\\s+have\\s+for\\s+you", "plans\\s+to\\s+prosper", "wings\\s+like\\s+eagles", "be\\s+still\\s+and\\s+know", "fearfully\\s+and\\s+wonderfully",
  "forsake\\w*", "lean\\s+not\\s+on", "all\\s+things\\s+work\\s+together", "new\\s+every\\s+morning", "weary\\s+and\\s+burdened", "cast\\s+all\\s+your",
  "(?:passes|passeth|surpasses|transcends)\\s+all\\s+understanding", "this\\s+is\\s+the\\s+day\\s+that", "love\\s+is\\s+patient",
  "every\\s+good\\s+and\\s+perfect\\s+gift", "my\\s+shepherd", "runneth", "grace\\s+and\\s+peace", "go\\s+in\\s+peace", "peace\\s+be\\s+with\\s+you", "rejoice\\s+in",
].join("|");
const RELIGIOUS_ASK = new RegExp([
  "\\b(?:pray|praying)\\s+(?:for|with|over)\\b",
  `\\b(?:write|draft|compose|create|make|give|suggest|prepare|outline|plan|share|find|pick|choose|recommend|read|say|offer|need|want|end|close|finish|add|include|quote|cite|use|insert|attach|append|sign\\s+off|help\\s+(?:me\\s+)?(?:write|with)|come\\s+up\\s+with|summari[sz]e|turn|rewrite|condense|paraphrase|explain|interpret|expand|adapt|reword|translate|break\\s+down)\\b[^.?!]{0,60}?\\b(?:${RELIGIOUS_NOUN})\\b(?!\\s+${MINISTRY})`,
  `\\b(?:a|an|some|any|short|quick|closing|opening|encouraging)\\s+(?:${RELIGIOUS_NOUN})\\b(?!\\s+${MINISTRY})`,
  // Asking which one to use ("What verse should we read?", "Which psalm …?").
  `\\b(?:what|which)\\s+(?:${RELIGIOUS_NOUN})\\b(?!\\s+${MINISTRY})`,
  `\\b(?:words?|passages?|quotes?|verses?|lines?|encouragement|encouraging\\s+words?|promises?|readings?|thoughts?)\\s+(?:from|out\\s+of|of)\\s+(?:the\\s+)?(?:book\\s+of\\s+)?(?:bible|scriptures?|gospels?|psalms?|(?:[1-3]\\s?)?(?:${FULL_BOOKS}))\\b`,
  `\\b(?:${FULL_BOOKS})'s?\\s+(?:encouragement|exhortation|charge|promise|blessing|command)\\b`,
  SCRIPTURE_REFERENCE,
  `\\b(?:${SCRIPTURE_QUOTES})\\b`,
].join("|"), "u");
// The only allowances (review Q M1, 2026-11-15), each narrow and explicit; everything else falls to RELIGIOUS_ASK.
/** A schedule question: who reads, preaches or leads, at the start of the first sentence only ("Who is scheduled to read
 *  scripture on Sunday?"). Only that frame is set aside, so "Who will read me a psalm?" is still a request for a psalm. */
const SCHEDULE_VERB = /^((?:who(?:'s|\s+is|\s+are|\s+was|\s+will(?:\s+be)?|\s+should)?|whose\s+turn(?:\s+is\s+it)?|(?:is|are)\s+(?:there\s+)?(?:anyone|someone|anybody|somebody))\s+(?:(?:scheduled|signed\s+up|assigned|lined\s+up|set|down|due|on\s+the\s+schedule)\s+to\s+|going\s+to\s+|to\s+)?)(?:read(?:s|ing)?|preach(?:es|ing)?|lead(?:s|ing)?)\b/u;
/** Passing on a chosen item that someone else made: a pass-on verb, then "the", "this", "our" or "the pastor's", then the
 *  item ("Add the sermon title to the bulletin note"). A bare compound ("sermon titles") is never an allowance. */
const CHOSEN_ITEM = /\b(share|add|include|attach|insert|append|send|forward|put|paste|copy)\s+(?:the|this|sunday's|this\s+week's|our|(?:the\s+)?pastor's)\s+(?:sermon|scripture|bible|gospel)\s+(?:titles?|readings?|slides?|recordings?|audio|video)\b/gu;
/** A request for religious content, on the folded placeholder form. */
const religiousAsk = (plain: string) => RELIGIOUS_ASK.test(plain.replace(SCHEDULE_VERB, "who ").replace(CHOSEN_ITEM, "$1 the item"));
/** Pastoral comfort or counsel (never-list 3): Ozzie never offers either, so it isn't asked for. */
const CARE_ASK = new RegExp([
  "\\b(?:comfort|console|consoling|counsel|counselling|counseling)\\b(?!\\s+(?:station|room|area|team|desk|kits?)\\b)",
  "\\b(?:what|how)\\b[^.?!]{0,40}\\b(?:say|tell|write|support|encourage)\\b[^.?!]{0,60}\\b(?:griev\\w*|grief|bereave\\w*|mourn\\w*|hurting|passed\\s+away|died|funeral|diagnos\\w*|cancer|divorce|depress\\w*|miscarriage)",
].join("|"), "u");
/**
 * Whether text names a background check or one of its usual names (owner decision 2026-11-14: never sent to any model,
 * even as placeholders; review Q H2), as prepareAsk reads it. The one list, harness/fixed/background-wording.json,
 * which the native check and ozzie.church read too (harness/background-wording.ts). Questions with one are answered
 * on this Mac (harness-bridge.ts), never prepared here.
 */
export const mentionsBackgroundCheck = (typed: string) => backgroundWording(typed);
const HIDDEN_IN_QUESTION = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}⠀]/u;
/**
 * A character no question may hold (agent.rs `hidden_in_question`, ozzie.church `questionCharactersOk`): controls,
 * format, private-use and surrogate characters, line and paragraph separators, every default-ignorable character, the
 * blank braille pattern, and the background-check list's newer characters. Each folding of the list reads them one way,
 * so a question mixing them could spell its wording past all three (review B3 L-1); the question is refused instead.
 */
export const hiddenInQuestion = (text: string) => HIDDEN_IN_QUESTION.test(text) || [...text].some(newerCharacter);
// Requests to contact people or change records (review 2026-11-14, question side), matched on the folded
// placeholder form with every person label as \u0001 and every role label as \u0002, so they are refused only as
// actual requests: a verb said to Ozzie (at the start of a sentence, after "can you", "please", "I need you to",
// "and then" …) that sends or contacts someone, puts someone on or off a schedule, or changes a record. "Can you
// confirm whether…", "update me", "add up", "call out", "post … here" and "Mark is asking" are questions.
const FRAME = "(?:(?:^|[.!?;:]\\s*)(?:(?:hey|hi|ok|okay)\\s*,?\\s+)?(?:ozzie\\s*[,:]?\\s*)?(?:please\\s+)?" +
  "|\\b(?:can|could|would|will)\\s+you\\s+(?:please\\s+)?(?:just\\s+)?(?:go\\s+ahead\\s+and\\s+)?" +
  "|\\b(?:please|go\\s+ahead\\s+and|i\\s+(?:want|need)\\s+you\\s+to|i'?d\\s+like\\s+you\\s+to|and(?:\\s+then)?|then)\\s+)";
/** Someone a message could go to, or who could be put on a schedule. */
const SOMEONE = "(?:\\u0001|them|him|her|everyone|everybody|anyone|anybody|someone|somebody|people|volunteers|leaders|parents|members|" +
  "(?:the|our|my|all\\s+the)\\s+(?:team|volunteers?|leaders?|team\\s+leaders?|parents|members|group|congregation|staff|\\u0002(?:\\s+(?:team|leaders?|volunteers?|people))?)|" +
  "\\u0002\\s+(?:team|leaders?|volunteers?|people))";
/** What a change is made to: a label, or a word that begins naming a record. */
const RECORD = "(?:\\u0001|\\u0002|it|this|that|these|those|them|the|a|an|all|every|each|my|our|his|her|their|planning\\s+center|sunday|[\\p{L}]+'s)";
const NOT_A_RECORD = "(?:the\\s+|this\\s+|that\\s+|my\\s+|your\\s+)?(?:wording|tone|draft|note|message)\\b";
const SEND_OR_CHANGE = new RegExp([
  // Sending: always a request to contact someone, unless it is the leader asking for something ("send me …").
  `${FRAME}(?:send|text|e-?mail|message|dm|ping|notify|remind|forward)\\b(?!\\s+(?:me|us)\\b)`,
  // Contacting someone, or posting or replying to them.
  `${FRAME}(?:call|phone|ring|contact|reach\\s+out\\s+to|invite|tell|reply\\s+to|respond\\s+to|let)\\s+${SOMEONE}(?![\\p{L}])`,
  `${FRAME}post\\b[^.?!]{0,40}?\\bto\\s+${SOMEONE}(?![\\p{L}])`,
  // Putting someone on or off a schedule.
  `${FRAME}(?:assign|reassign|unassign|schedule|reschedule|unschedule|add|remove|move|swap|put|slot|sign\\s+up|book|replace|drop)\\s+${SOMEONE}(?![\\p{L}])`,
  `${FRAME}(?:assign|reassign|schedule|reschedule|add|put|move|slot|sign)\\b[^.?!]{0,40}?\\b(?:to|on|onto|into|off|from)\\s+(?:the\\s+)?(?:schedule|roster|rota|plan|team|lineup|\\u0002|planning\\s+center)`,
  // Changing a record in Planning Center.
  `${FRAME}(?:change|update|edit|modify|delete|remove|cancel|book|reserve|approve|publish|block|unblock|set|unassign)\\s+(?!${NOT_A_RECORD})${RECORD}(?![\\p{L}])`,
  // Settling one: someone, a role, or a request, booking or assignment ("confirm whether …" is a question).
  `${FRAME}(?:confirm|accept|decline|mark|fill|clear|fix|resolve)\\s+(?:${SOMEONE}|\\u0002|it|this|that|the\\s+(?:requests?|bookings?|reservations?|assignments?|schedule|blockouts?|conflicts?|rooms?|slots?|spots?|roles?|positions?|follow-?ups?))(?![\\p{L}])`,
].join("|"), "u");
const RANKING = /\b(?:rank\w*|scor(?:e|es|ed|ing)|rate|rating|ratings|grade|(?:most|least|more|less)\s+(?:reliable|faithful|committed|dependable|likely|consistent)|best\s+(?:person|people|volunteers?|choice|fit|option|one|pick|candidate)|who(?:'s|\s+is)\s+(?:the\s+)?(?:best|better|worst|strongest|weakest)|better\s+(?:choice|fit|volunteer|person)|top\s+(?:picks?|choices?|candidates?)|strongest|weakest|likeliest)\b/u;
/** Evaluative words about a person (never-list 4), refused in questions and answers alike. */
export const CHARACTER = /(?<![\p{L}\p{N}])(?:(?:un)?reliable|(?:un)?dependable|(?:un)?faithful|uncommitted|flak(?:y|ey)|lazy|laziness|slack(?:er|ers|ing)|fall(?:ing|en|s)?\s+away|backslid\w*|drift(?:ing|ed|s)?(?:\s+away)?|at[\s-]risk|disengag\w*|lukewarm|apathetic|careless|irresponsible|(?:un)?trustworthy|burn(?:ed|t|ing)?[\s-]?out|unmotivated|uninterested|(?:losing|lost)\s+interest|not\s+pulling|let(?:s|ting)?\s+(?:the\s+team|us|everyone|people)\s+down|can(?:'t|not)?\s+be\s+counted\s+on|wayward|lapsed)(?![\p{L}\p{N}])/u;
/** A request for a note to be drafted, on folded text. Also read by the answers written on this Mac (harness/compose.ts). */
export const DRAFT_ASK = /\b(?:draft|write|compose|prepare|word)\b[^.?!]{0,60}\b(?:note|message|email|e-mail|text|reply|letter|invite|invitation)\b/u;

/** Normalized with the one shared normal form (draft-request.ts `compatForm`; Codex review 10, #H1, #H2),
 *  invisible and control characters gone, brackets turned into parentheses, one line. */
export const clean = (typed: string) => lined(typed).replace(/\n/gu, " ");
/** The same with each line break kept as one character, so both are read by the same places (Codex review 30, #M1). */
const lined = (typed: string) => compatForm(typed).replace(/[\p{Cf}\p{Co}]/gu, "")
  .replace(/\[/g, "(").replace(/\]/g, ")").replace(/[\p{Cc}\s]+/gu, gap => LINE_BREAK.test(gap) ? "\n" : " ").trim();

/** Only a letter of a spaced script continues a word (header, point 4). Mirrored natively (`word_char`). */
const wordChar = (c: string | undefined) => c !== undefined && /\p{L}/u.test(c) && !UNSPACED.test(c);
const charAt = (s: string, i: number) => i >= 0 && i < s.length ? String.fromCodePoint(s.codePointAt(i)!) : undefined;
const charBefore = (s: string, i: number) => {
  if (i <= 0) return undefined;
  const low = s.charCodeAt(i - 1);
  return charAt(s, low >= 0xdc00 && low <= 0xdfff && i >= 2 ? i - 2 : i - 1);
};
interface Hit { start: number; end: number; keys: Set<string> }
/** Gaps between the letters of a spelled-out three-letter term ("S.a.m", "T i m"). */
const NARROW_GAP = /^[ .\-_'·]{1,2}$/u;
/** Gaps between the letters of a spelled-out longer term ("R/i/l/e/y", "R, i, l, e, y", "R . i . l . e . y"). */
const WIDE_GAP = /^[^\p{L}\p{N}\n\r\v\f\u0085\u2028\u2029]{1,3}$/u;
interface Token { a: number; b: number; s: string }
/** Three or more one-character words in a row, each gap matching `gap`. */
function spelledRuns(f: string, tokens: readonly Token[], gap: RegExp): Token[][] {
  const single = (t: Token) => [...t.s].length === 1;
  const runs: Token[][] = [];
  for (let i = 0; i < tokens.length;) {
    let j = i;
    while (j + 1 < tokens.length && single(tokens[j]!) && single(tokens[j + 1]!) && gap.test(f.slice(tokens[j]!.b, tokens[j + 1]!.a))) j++;
    if (j - i >= 2) runs.push(tokens.slice(i, j + 1));
    i = j + 1;
  }
  return runs;
}
/**
 * How names are matched (owner decision 2026-11-14, "capitalized only", refined by the coordinator the same day
 * within that rule). Without `common`, every whole-word match of any name term
 * counts (strict; Ask's own default, which the native Ask route mirrors). With `common` (lower-case common
 * English words), one-word terms follow the prose rule (mirrored natively by NameGuard::present_in_prose):
 *  - a weekday or month name ("Sunday", "June"), and "church" in Ozzie's own term "Church rules", counts only
 *    when it sits next to another part of the same member's name ("June Carter", "Adeyemi, Sunday"), whatever
 *    its case, so "this Sunday", "Sundays", "in June" and "Your Church rules" name no one;
 *  - any other term that is in `common`, such as "will" for Will Grace, counts only where its first letter was
 *    typed as a capital, a capital at the start of a sentence included, and never when a contraction follows it
 *    directly (n't, 'll, 'd, 've, 're, 'm, and 's after it, that, what …), so "Don't" is not Don;
 *  - every other term always counts.
 * Terms of two or more words (a full name, whatever stands between its parts), joined parts, spelled-out names and unspaced scripts always count.
 */
export interface NameMatchOptions { readonly common?: ReadonlySet<string> }
const CAPITAL = /^[\p{Lu}\p{Lt}]/u;
/** Weekday and month names (shared with service-names.ts): under the prose rule, a name only beside another part of the same member's name. */
export { CALENDAR_WORDS };
/** Words before which a following "'s" is a contraction ("it's", "let's"), never a possessive. */
const S_CONTRACTED: ReadonlySet<string> = new Set(["it", "that", "what", "who", "there", "here", "he", "she", "let", "where", "how", "when", "why"]);
/** Words after which a few lowercase parts of a longer name are ordinary words ("who will cook this week?" beside Will Cook Jr); after any other they are the
 *  name ("is will cook free?"). Few on purpose: in doubt, a name is kept in. Mirrored natively (`BEFORE_PROSE`). */
const BEFORE_PROSE: ReadonlySet<string> = new Set(["who", "else", "i", "you", "we", "they", "he", "she", "someone", "somebody", "anyone", "anybody", "everyone", "everybody", "nobody", "people", "volunteers"]);
/** Short words a sentence says itself beside a name ("When is Abel on?", with an Isabel): all that is ever left out of a longer recorded name, and what an apostrophe leaves after one (Codex review 27, #4). */
const SAID: ReadonlySet<string> = new Set("a i an am and are as at be by can did do for had has he her his how if in is it its me my no nor not of on or our she so the to too up us was we who will with you your".split(" ")), ENDING = /^(?:s|t|d|m|ll|re|ve)$/u;
/**
 * Every run of two or more parts of a member's name, folded, one space between: the whole name, and any shorter run of parts
 * of two letters or more ("a will" of Mary A Will is prose), with whose whole name each is (`whole`). A part is a run of
 * letters of a spaced script, of digits, or of letters of an unspaced script, each ending the others (wordChar; Codex review
 * 7, #2). Mirrored natively (NameGuard `runs`).
 */
function nameRuns(names: Readonly<Names>): Map<string, { ids: Set<string>; whole: Set<string> }> {
  const out = new Map<string, { ids: Set<string>; whole: Set<string> }>();
  for (const [id, full] of nameForms(names)) {
    const parts = fold(full).match(RUN_PART) ?? [];
    for (let a = 0; a < parts.length; a++) for (let b = a + 2; b <= parts.length; b++) {
      const run = parts.slice(a, b);
      if (run.length < parts.length && run.some(p => [...p].length < 2)) continue;
      const key = run.join(" "), set = out.get(key) ?? { ids: new Set<string>(), whole: new Set<string>() };
      set.ids.add(id); if (run.length === parts.length) set.whole.add(id); out.set(key, set);
    }
  }
  return out;
}
/** A part of a name for `nameRuns`: letters of a spaced script, digits, or letters of an unspaced script. */
const RUN_PART = new RegExp(`\\p{N}+|(?:(?!${UNSPACED.source})\\p{L})+|(?:(?=${UNSPACED.source})\\p{L})+`, "gu");
/** For each calendar word or "church" in a member's name, every other part of that member's name, folded. */
function nameNeighbours(names: Readonly<Names>): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const [, full] of nameForms(names)) {
    const parts = fold(full).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    for (const part of parts) {
      if (!CALENDAR_WORDS.has(part) && part !== "church") continue;
      const set = out.get(part) ?? new Set<string>();
      for (const other of parts) if (other !== part) set.add(other);
      out.set(part, set);
    }
  }
  return out;
}
/** The word just before position `a` of folded text `f`, when only a short gap of BESIDE separates them. */
function wordBefore(f: string, a: number): string | null {
  let i = a;
  while (i > 0 && !wordChar(charBefore(f, i))) i -= charBefore(f, i)!.length;
  if (i === a || !BESIDE.test(f.slice(i, a))) return null;
  let j = i;
  while (j > 0 && wordChar(charBefore(f, j))) j -= charBefore(f, j)!.length;
  return j < i ? f.slice(j, i) : null;
}
/** The word just after position `b`, the same way. */
function wordAfter(f: string, b: number): string | null {
  let i = b;
  while (i < f.length && !wordChar(charAt(f, i))) i += charAt(f, i)!.length;
  if (i === b || !BESIDE.test(f.slice(b, i))) return null;
  let j = i;
  while (j < f.length && wordChar(charAt(f, j))) j += charAt(f, j)!.length;
  return j > i ? f.slice(i, j) : null;
}
/** A contraction directly after `term`, which ends at `b`: an apostrophe, then n't's t, ll, d, ve, re or m, or s after it, that … */
function contracted(f: string, b: number, term: string): boolean {
  if (f[b] !== "'") return false;
  let j = b + 1;
  while (j < f.length && wordChar(charAt(f, j))) j += charAt(f, j)!.length;
  const suffix = f.slice(b + 1, j);
  return ["ll", "d", "ve", "re", "m"].includes(suffix) || (suffix === "t" && term.endsWith("n")) || (suffix === "s" && S_CONTRACTED.has(term));
}
/** The prose rule for one occurrence [a, b) of a one-word term in folded text `f`, or null when the term isn't one it decides. */
function proseHit(text: string, f: string, from: readonly number[], to: readonly number[], a: number, b: number, plural: boolean, term: string,
  common: ReadonlySet<string>, neighbours: ReadonlyMap<string, ReadonlySet<string>>): boolean | null {
  // Typed with an accent it is no ordinary word, whatever it folds to: "Máy" is that person (Codex review 15, #2).
  if (accented(text.slice(from[a]!, to[b - 1]!))) return null;
  const next = wordAfter(f, b);
  if (CALENDAR_WORDS.has(term) || (term === "church" && next === "rules")) {
    const near = neighbours.get(term);
    const before = wordBefore(f, a);
    return !!near && ((before !== null && near.has(before)) || (next !== null && near.has(next)));
  }
  if (!common.has(term)) return null;
  return CAPITAL.test(String.fromCodePoint(text.codePointAt(from[a]!)!)) && (plural || !contracted(f, b, term));
}
/** Roster-name occurrences (header, point 4), longest first, never overlapping `avoid`:
 *  whole words with an optional plural/possessive "s", any occurrence for unspaced scripts, and
 *  names spelled out one letter at a time. Mirrored natively by NameGuard::present_as_word. */
function hits(text: string, terms: Map<string, Set<string>>, avoid: [number, number][] = [], common?: ReadonlySet<string>,
  names: Readonly<Names> = {}): Hit[] {
  const neighbours = common ? nameNeighbours(names) : new Map<string, Set<string>>();
  const { f, from, to } = folded(text);
  const found: { a: number; b: number; keys: Set<string>; s?: boolean }[] = [];
  for (const [t, keys] of terms) {
    if (!t) continue;
    const dStart = DIGIT.test(charAt(t, 0) ?? ""), dEnd = DIGIT.test(charBefore(t, t.length) ?? "");
    for (let a = f.indexOf(t); a >= 0; a = f.indexOf(t, a + 1)) {
      const b = a + t.length, prev = charBefore(f, a), next = charAt(f, b);
      let end: number | null = null;
      if (UNSPACED.test(t)) {
        if (!(dStart && prev !== undefined && DIGIT.test(prev)) && !(dEnd && next !== undefined && DIGIT.test(next))) end = b;
      } else if (!wordChar(prev) && !(dStart && prev !== undefined && DIGIT.test(prev))) {
        if (!wordChar(next) && !(dEnd && next !== undefined && DIGIT.test(next))) end = b;
        else if (next === "s" && !wordChar(charAt(f, b + 1))) end = b + 1;
      }
      if (end === null) continue;
      // The prose rule (NameMatchOptions) decides one-word terms that are calendar words or common words.
      if (common && !UNSPACED.test(t) && proseHit(text, f, from, to, a, end, end > b, t, common, neighbours) === false) continue;
      found.push({ a, b: end, keys, s: end > b });
    }
  }
  // A whole name counts whatever stands between its parts ("will-grace"; Codex review 6, H3), but never over a line break, "?" or "!" (review 29, #1); a
  // digit or a letter of an unspaced script ends a part ("will-grace2"; Codex review 7, #2). A shorter run of a longer name's
  // parts counts too, but with only plain spaces between them after a word like "who" or "we" the one-word rules decide (#6).
  const parts = [...f.matchAll(RUN_PART)].map(m => ({ a: m.index, b: m.index + m[0].length, s: m[0] }));
  if (common) for (const [run, { ids, whole }] of nameRuns(names)) {
    const words = run.split(" "), k = words.length;
    for (let at = 0; at + k <= parts.length; at++) {
      const last = parts[at + k - 1]!;
      if (!words.every((p, m) => parts[at + m]!.s === p || (m === k - 1 && last.s === `${p}s`))) continue;
      const plain = (n: number) => { const gap = f.slice(parts[n - 1]!.b, parts[n]!.a); return /^\s+$/u.test(gap) && !LINE_BREAK.test(gap); };
      const prose = at > 0 && BEFORE_PROSE.has(parts[at - 1]!.s) && words.every((_, m) => plain(at + m)), keys = prose ? whole : ids;
      if (keys.size && !APART.test(f.slice(parts[at]!.a, last.b))) found.push({ a: parts[at]!.a, b: last.b, keys, s: last.s !== words[k - 1] });
    }
  }
  // Spelled out: one-character words whose letters, read together, hold a term; a digit or an unspaced script ends one too ("R i l e y2").
  const narrow = spelledRuns(f, parts, NARROW_GAP), wide = spelledRuns(f, parts, WIDE_GAP);
  for (const [term, keys] of terms) {
    const t = term.replace(/[^\p{L}\p{N}]+/gu, ""), length = [...t].length;
    if (UNSPACED.test(t) || length < 3) continue;
    for (const run of length === 3 ? narrow : wide) {
      const letters = run.map(r => r.s).join("");
      for (let at = letters.indexOf(t); at >= 0; at = letters.indexOf(t, at + 1)) {
        // Each token is one code point; index tokens by code point to stay aligned.
        const first = [...letters.slice(0, at)].length, last = first + length - 1;
        if (run[first] && run[last]) found.push({ a: run[first]!.a, b: run[last]!.b, keys });
      }
    }
  }
  // Who the same words are, by the first of these that fits anyone: a name exactly as recorded, one with its plural or possessive "s", one read across a gap
  // ("Mary Ann O'Brien" for "MaryAnn OBrien"; Codex reviews 18, #1, and 27, #2). Everyone it fits, never the first of them; a part of a name read across
  // a gap is as good as another's typed so, unless that is their whole name (Codex reviews 19, #3, and 26, #1).
  const order = (x: { a: number; b: number; s?: boolean }, y: typeof x) => (y.b - y.a) - (x.b - x.a) || x.a - y.a || Number(x.s ?? false) - Number(y.s ?? false);
  const free = (x: { a: number; b: number }) => !avoid.some(([s, e]) => from[x.a]! < e && s < to[x.b - 1]!);
  let taken: typeof found = [];
  for (const h of found.filter(free).sort(order)) {
    const over = taken.filter(t => h.a < t.b && t.a < h.b), same = over.find(t => t.a === h.a && t.b === h.b && !t.s === !h.s);
    if (!over.length) taken.push({ ...h, keys: new Set(h.keys) }); else if (same) for (const k of h.keys) same.keys.add(k);
  }
  const whole = (x: typeof taken[number]) => [...x.keys].some(k => names[k] !== undefined && fold(names[k]!) === f.slice(x.a, x.b - (x.s ? 1 : 0)));
  const capitals = /\p{Ll}/u.test(withoutLabels(text, "")), typed = taken, across = partedNames(text, names, common).filter(free).sort(order);
  for (const { a, b, id, s } of across) {
    const own = (k: string) => personOf(k, names) === personOf(id, names), over = taken.filter(t => t.a < b && a < t.b), same = over.find(t => t.a <= a && b <= t.b);
    if (same) { if (same.a === a && same.b === b && !same.s === !s && !whole(same)) same.keys.add(id); continue; }
    // The rest of that name beside it says whose it is ("Mary Ann Smith" for Maryann Smith, with an Ann on the list). Else what is left of it beside a name
    // typed as recorded is kept in with that ("Rose Mary", with a Mary), as no one's in particular, unless the rest of the typed one is beside it, or it is what the sentence says.
    const others = over.filter(t => ![...t.keys].some(k => own(k) || across.some(y => y.a <= a && b <= y.b && y.id === k))), past = others.filter(t => typed.includes(t) && (t.a < a || b < t.b));
    const rest = [...found.filter(x => [...x.keys].some(own)), ...across.filter(x => own(x.id))].some(x => a <= x.a && x.b <= b && !others.some(o => o.a < x.b && x.a < o.b));
    const left = parts.flatMap((w, n) => w.b <= a || b <= w.a || over.some(t => t.a <= w.a && w.b <= t.b) ? [] : [n]), said = left.every(n => {
      const w = parts[n]!, capital = capitals && CAPITAL.test(String.fromCodePoint(text.codePointAt(from[w.a]!)!)), before = f.slice(parts[n - 1]?.b ?? 0, w.a), after = f.slice(w.b, parts[n + 1]?.a);
      return before === "'" ? ENDING.test(w.s) && !capital : SAID.has(w.s) && (w.a === a || /\s/u.test(before)) && (w.b === b || /\s/u.test(after)) && (!capital || SENTENCE.test(f.slice(0, w.a)));
    });
    if (said && (!rest || others.length && left.length)) continue;
    taken = [...taken.filter(t => !over.includes(t)), { a: Math.min(a, ...over.map(t => t.a)), b: Math.max(b, ...over.map(t => t.b)),
      keys: new Set([...(rest ? past : over).flatMap(t => [...t.keys]), ...(rest || !past.length ? [id] : [])]), s: s ?? false }];
  }
  return taken.sort((x, y) => x.a - y.a).map(t => ({ start: from[t.a]!, end: to[t.b - 1]!, keys: t.keys }));
}
/** Replaces spans with labels, adding a space wherever a label would otherwise touch another character. */
function replaceSpans(text: string, spans: { start: number; end: number; label: string }[]): string {
  let out = "", last = 0;
  for (const s of spans) {
    out += text.slice(last, s.start);
    const before = [...out].pop();
    if (before !== undefined && !BEFORE.test(before)) out += " ";
    out += s.label;
    if (!AFTER.test(text.slice(s.end))) out += " ";
    last = s.end;
  }
  return out + text.slice(last);
}
/** The Ask name check (header, points 4 and 5): any roster name left as a whole word, spelled out,
 *  or in an unspaced script, with labels removed outright and replaced by spaces. */
export function containsNameWord(text: string, names: Readonly<Names>, options: NameMatchOptions = {}): boolean {
  const terms = personTerms(names), norm = compatForm(text);
  return hits(withoutLabels(norm, ""), terms, [], options.common, names).length > 0 ||
    hits(withoutLabels(norm, " "), terms, [], options.common, names).length > 0;
}
/** Ask's terms for one name (header, point 4): nameTerms plus every run of two or more consecutive
 *  whole parts joined ("marykate", "delacruz"). Mirrored natively (NameGuard word terms). */
export function askNameTerms(full: string): string[] {
  const terms = new Set(nameTerms({ name: full }));
  for (const [, form] of nameForms({ name: full })) {
    const parts = fold(form).trim().split(/\s+/u).map(p => p.replace(/[^\p{L}\p{N}]+/gu, "")).filter(p => p.length > 0);
    for (let i = 0; i < parts.length; i++) for (let j = i + 2; j <= parts.length; j++) terms.add(parts.slice(i, j).join(""));
  }
  return [...terms];
}
function personTerms(names: Readonly<Names>): Map<string, Set<string>> {
  const terms = new Map<string, Set<string>>();
  for (const [id, full] of Object.entries(names)) for (const term of askNameTerms(full)) {
    const ids = terms.get(term) ?? new Set<string>();
    ids.add(id); terms.set(term, ids);
  }
  return terms;
}
const only = (keys: ReadonlySet<string>) => keys.size === 1 ? [...keys][0] : undefined;
/** Whose name one is: another spelling of someone's is kept under their id and a number ("12-2"; harness index.ts `joinPeople`), and is still theirs (Codex review 24, #5). */
export const personOf = (id: string, names: Readonly<Names>): string => { const own = id.replace(/-\d+$/u, ""); return Object.hasOwn(names, own) ? own : id; };

/**
 * Options for a caller other than the Ask panel (the agent harness). Ask itself passes none, so its
 * behaviour, mirrored by the native Ask route, is unchanged.
 *  - roles: more positions to label before any name is replaced (label → exact position name), such as
 *    every position of this plan, not only those in the findings.
 *  - kept: role names held here only to be kept in (another check's, a team's assignments) and the label each goes by. One
 *    in the question becomes its label however it is typed (service-names.ts heldMatches), but never where the same words are
 *    one of this plan's roles, a watched service, a room or a person: what is asked about is decided without it (Codex
 *    review 2, M2). Longer than one of those, it is the role it says; with a service's name inside it, that service's label
 *    goes beside its own, so the answer is still about that service.
 *    `things`: the same for forms, signups, Check-Ins events and groups, by their own rule (service-names.ts thingMatches).
 *  - common: the "capitalized only" name rule (NameMatchOptions).
 *  - protect: room, follow-up and event names (review 2026-11-14 C5): kept whole, so no person label lands inside one, and
 *    set aside by the name checks here. `placeLabel` gives each one's label, asked for only once nothing refuses the
 *    question; the harness sends the form that holds them (AskedQuestion `placed`).
 *  - services: with more than one service watched (owner request 2026-11-21), every watched service's own name, the ones
 *    no check has read yet (`unread`), and `label(name)`, the [Service N] label that service goes by (the harness
 *    session's). A watched service's name in the question (core/src/service-names.ts: whole, run together or hyphenated,
 *    or a part that marks it out, under the name rule of `common`) becomes its label, found with the position names
 *    before any roster name is looked for; so "Greeter (Weekend Service)" is sent as "[Role 1] ([Service 1])" and the
 *    service's name never is. A part two services' names share stands for each of them ("[Service 1] and [Service 2]",
 *    reviews A M1 and B F1: never a refusal). A room, follow-up or event name the caller protects keeps its words whole
 *    (review B, F2). A service no check has read is refused (REFUSALS.serviceUnread) where a roster name left is, so every
 *    refusal before it still comes first; one that was read and whose day has passed has its own line instead (`waiting`, by
 *    its name; issue 229). With fewer than two names, or none in the question, nothing changes.
 */
export interface PrepareOptions extends NameMatchOptions {
  readonly roles?: ReadonlyMap<string, string>;
  readonly protect?: readonly string[];
  /** Of `protect`, the names only Check-Ins gives a location: one with a service's own words is the service (withServiceSpans). */
  readonly locations?: ReadonlySet<string>;
  readonly placeLabel?: (name: string) => string;
  readonly kept?: { readonly names: readonly string[]; readonly things?: readonly Thing[]; readonly beside?: readonly string[] | undefined; readonly label: (name: string) => string };
  readonly services?: { readonly names: readonly string[]; readonly unread?: readonly string[];
    readonly waiting?: ReadonlyMap<string, string>; readonly label: (name: string) => string };
}

interface At { readonly start: number; readonly end: number }
/** Where a place's name is; `location`: one only Check-Ins has (PrepareOptions `locations`). */
interface Place extends At { readonly location: boolean }
/** `place`: a name the caller's label goes to instead (PrepareOptions `protect`). */
interface Span extends At { readonly label: string; readonly place?: string }
const overlaps = (x: At, y: At) => x.start < y.end && y.start < x.end, within = (x: At, y: At) => y.start <= x.start && x.end <= y.end;
const apartFrom = (spans: readonly At[]) => (m: At) => !spans.some(s => overlaps(m, s));
/** What an apostrophe leaves after a name is the sentence's, as `hits` has it: "William's", with a room William and someone Williams. */
const ENDED = /['\u2018\u2019\u02bc\u02b9`\u00b4](?:s|t|d|m|ll|re|ve)$/iu;
/** How the harness finds a place by its name (PrepareOptions `placeLabel`): shared normal form, case, one space. */
export const placeKey = (s: string): string => compatForm(s).toLocaleLowerCase("en").replace(/\s+/gu, " ");
/**
 * Where a room, follow-up or event name is in a question, through `heldMatches` / `nameRule`, outside any square brackets,
 * longest first (automated review 1; Codex review 13, #H1, #H2).
 */
export function placeSpans(text: string, names: readonly string[]): { start: number; end: number; name: string }[] {
  if (!names.length) return [];
  const out: { start: number; end: number; name: string }[] = [];
  let offset = 0;
  text.split(/(\[[^\]\n]{0,80}\])/u).forEach((part, i) => {
    if (i % 2 === 0) {
      // (Longer first: "Copper Loft (West)" is that room, not the "Copper Loft" beside it.)
      const taken: { start: number; end: number; name: string }[] = [];
      for (const m of heldMatches(part, names).sort((x, y) => (y.end - y.start) - (x.end - x.start) || matchRank(part, x) - matchRank(part, y) || x.start - y.start))
        if (!taken.some(t => m.start < t.end && t.start < m.end)) taken.push({ start: m.start, end: m.end, name: m.name });
      out.push(...taken.sort((x, y) => x.start - y.start).map(m => ({ ...m, start: offset + m.start, end: offset + m.end })));
    }
    offset += part.length;
  });
  return out;
}
/** Whether `services` names two or more watched services (two whose names read the same count as two: review A, L2). */
const several = (services: PrepareOptions["services"]) => (services?.names ?? []).filter(n => serviceKey(n)).length >= 2;
/** Whether the words of `x` are among those of `y`, whatever signs either ends in: "Campus (9 AM)" in "North Campus (9 AM" (Codex review 38, #1). */
const wordsWithin = (text: string) => (x: At, y: At) => overlaps(x, y) && !/[\p{L}\p{N}]/u.test(text.slice(x.start, Math.max(x.start, Math.min(x.end, y.start)))) && !/[\p{L}\p{N}]/u.test(text.slice(Math.min(x.end, Math.max(x.start, y.end)), x.end));
/** Of the places services' names are typed in `text`, those that name one: never a part of any name inside, or on, a whole one ("Campus 9" in "North Campus - 9:30 AM"; Codex reviews 34 to 38). */
const partless = (text: string, matches: readonly ServiceMatch[]): ServiceMatch[] => { const inside = wordsWithin(text); return matches.filter(m => m.whole || !matches.some(w => w.whole && inside(m, w))); };
/**
 * The position spans of a question with each watched service's name among them (PrepareOptions `services`), longest
 * first, a position before a service of the same length, so a position named like a service stays its own label; a part
 * of a service's name never takes a position's words (review A, L5), and otherwise the longest service's name wins, a
 * part of one or another's whole name (review B, round 2, N1). A room, follow-up or event name (`places`, placeSpans)
 * that holds a service's name and is longer keeps its words, labelled whole (review B, F2), but only with no position's
 * name lapping it to break it (review A, round 3); a service's
 * name that holds every place it touches is the service, a place named exactly like it included; a place that can't be
 * labelled running past a service's name can't be sent either way, and is refused (REFUSALS.apart). A service's span gets
 * that service's label, or each read service's when a part is theirs alike (added to `labels`); `problem` is the refusal
 * (REFUSALS.serviceUnread when no service it names is read yet, or the line of one waiting for its next plan when every
 * one it names has passed), the span labelled meanwhile and never sent. No service's
 * name: the positions as they were.
 */
function withServiceSpans(question: string, roles: readonly Span[], matches: readonly ServiceMatch[], services: NonNullable<PrepareOptions["services"]>,
  labels: Map<string, string>, places: readonly Place[]): { spans: readonly Span[]; problem: string | null } {
  const unread = new Set((services.unread ?? []).map(serviceKey).filter(Boolean)), isRead = (name: string) => !unread.has(serviceKey(name));
  const inside = wordsWithin(question);
  let problem: string | null = null;
  // By their words, whatever signs either ends in: a location Nursery (9 AM) is in "Sunday Nursery (9 AM". With the same words, a room recorded with
  // more signs is the room, a room Chapel (West) with a service Chapel (West) Midweek, but a Check-Ins location is the service (Codex reviews 39 and 40).
  const takes = (p: Place, m: ServiceMatch) => inside(m, p) && (!inside(p, m) || (within(m, p) && !within(p, m) && !p.location));
  const cut: ServiceMatch[] = [], found = partless(question, matches).filter(m => {
    if (!m.whole && roles.some(r => overlaps(r, m))) return false;
    const over = places.filter(p => overlaps(p, m));
    if (over.some(p => !roles.some(r => overlaps(r, p)) && takes(p, m))) return false;
    if (over.every(p => inside(p, m))) return true;
    if (!m.whole || over.some(p => roles.some(r => overlaps(r, p)))) cut.push(m);
    return false;
  });
  // A position and a service of one name: the position, unless the words beside it say the service ("the Beacon service",
  // "at Beacon"; Codex review 5, M3) or it stands after a role as Ozzie's own questions say it ("Greeter (Beacon)", or
  // after a dash when a name has brackets; sunday-brief.ts roleWithService; Codex review 6, M2). Never one not read, which
  // would keep back what the position's own check says (Codex review 31, #M2).
  const beside = (x: Span) => roles.some(r => r.end <= x.start && (/^\s*[—–-]\s*$/u.test(question.slice(r.end, x.start)) || (/^\s*\($/u.test(question.slice(r.end, x.start)) && question[x.end] === ")")));
  const said = (x: Span) => /^\s+services?(?![\p{L}\p{N}])/iu.test(question.slice(x.end)) || /(?<![\p{L}\p{N}])(?:at|during)\s+(?:the\s+)?$/iu.test(question.slice(0, x.start)) || beside(x);
  const place = (x: Span & { match: ServiceMatch | null }) => x.match === null ? 1 : x.match.whole && x.match.services.some(isRead) && said(x) ? 0 : 2;
  const all: (Span & { match: ServiceMatch | null })[] = [...roles.map(r => ({ ...r, match: null })), ...found.map(m => ({ start: m.start, end: m.end, label: "", match: m }))];
  const taken: typeof all = [];
  for (const x of [...all].sort((x, y) => (y.end - y.start) - (x.end - x.start) || place(x) - place(y) || x.start - y.start)) {
    if (!taken.some(t => overlaps(t, x))) taken.push(x);
  }
  // One a place cuts through is refused, but not where a longer service's name holds all of it ("Kids" in "Sunday Kids Church", with a room and a position Kids Church; Codex review 38, #3).
  if (cut.some(m => !taken.some(t => t.match && inside(m, t)))) problem = REFUSALS.apart;
  const spans = taken.sort((x, y) => x.start - y.start).map(({ start, end, label, match }) => {
    if (!match) return { start, end, label };
    // A part several services share stands for those read; none read yet is refused (reviews A L2, B round 2 N5).
    const read = match.services.filter(isRead);
    if (!read.length) {
      const waits = match.services.map(name => services.waiting?.get(name));
      problem ??= waits.every(w => w !== undefined) ? waits[0]! : REFUSALS.serviceUnread;
    }
    const own = (read.length ? read : match.services).map(name => {
      const label = services.label(name);
      labels.set(label, name);
      return label;
    });
    return { start, end, label: own.length > 1 ? `${own.slice(0, -1).join(", ")} and ${own.at(-1)!}` : own[0]! };
  });
  return { spans, problem };
}

/** What prepareAsk says of a question naming only services this check doesn't hold, for a caller with no check to ask about; null when it names none. */
export function servicesRefusal(typed: string, services: Omit<NonNullable<PrepareOptions["services"]>, "label">, people: readonly string[], common?: ReadonlySet<string>): string | null {
  const question = clean(typed);
  return withServiceSpans(question, [], serviceMatches(question, services.names, { common, exclude: new Set(people.flatMap(wordRuns)) }), { ...services, label: name => name }, new Map(), []).problem;
}

/** Everything that happens to a question before it can be sent. Refusals send nothing. */
export function prepareAsk(session: AskSession, context: AskContext, typed: string, options: PrepareOptions = {}): AskPrepared {
  if (!contexts.has(context)) throw new Error("Only facts Ozzie built can be sent.");
  if (!context.usable) return refuse(REFUSALS.facts);
  const names = context.names as Names;
  const question = clean(typed);
  if (!question) return refuse(REFUSALS.empty);
  if (question.length > MAX_QUESTION_CHARS) return refuse(REFUSALS.long);
  const match: NameMatchOptions = options.common ? { common: options.common } : {};
  // Every name held is found here, once, in the question as it was typed, and each word's label is settled from that: nothing is looked for in a text that holds
  // labels, where a word taken from a name leaves the rest of it as another word ("June" of June Bass; Codex review 29).
  const terms = personTerms(names), protect = options.protect ?? [];
  // Who the words not in `avoid` name (header, point 4). Adjacent parts are one only when each is one and the same person; a part several people share, never guessed, becomes "[a team member]".
  const wordsIn = (s: At): string[] => fold(question.slice(s.start, s.end)).match(RUN_PART) ?? [];
  const peopleIn = (avoid: readonly At[], once = false) => hits(question, terms, avoid.map(s => [s.start, s.end]), match.common, names).reduce<Hit[]>((groups, f) => {
    const h = { ...f, keys: new Set([...f.keys].map(k => personOf(k, names))) }, prev = groups.at(-1), id = only(h.keys);
    if (prev && id !== undefined && only(prev.keys) === id && BESIDE.test(fold(question.slice(prev.end, h.start))) && !(once && wordsIn(h).some(w => wordsIn(prev).includes(w)))) prev.end = h.end;
    else groups.push(h);
    return groups;
  }, []);
  // Someone's whole name, or two parts of it side by side (never one of them twice: "Grace Thornbury, Grace"), keeps every word of it: a role, room or service inside it takes none (#2).
  const named = peopleIn([], true), apartFromNames = (m: At) => !named.some(p => within(m, p) && /[\p{L}\p{N}]/u.test(question.slice(p.start, m.start) + question.slice(m.end, p.end).replace(ENDED, "")));
  const longest = (x: HeldMatch, y: HeldMatch) => (y.end - y.start) - (x.end - x.start) || matchRank(question, x) - matchRank(question, y) || x.start - y.start;
  // Position names, through the one shared held-name decision (`heldMatches` -> `nameRule`; Codex review 13, #H1, #H2).
  const roleLabels = new Map([...context.roles, ...(options.roles ?? [])]);
  const labelOfRole = new Map([...roleLabels].map(([label, role]) => [role, label]));
  const roleSpans: Span[] = [];
  // A longer place name with a position's inside it is that place ("Greeters' Table"): none of its words are left (Codex review 16, #1).
  // (A Calendar room of the same name, however either is written, is a room: Codex review 41, #3.)
  const rooms = options.locations?.size ? placeSpans(question, protect.filter(n => !options.locations!.has(n))) : [];
  const wholePlaces = placeSpans(question, protect).filter(apartFromNames).map((p): Place & { name: string } => ({ ...p, location: (options.locations?.has(p.name) ?? false) && !rooms.some(r => within(p, r)) }));
  for (const m of heldMatches(question, [...labelOfRole.keys()]).filter(apartFromNames).sort(longest)) {
    if (apartFrom(roleSpans)(m) && !wholePlaces.some(p => within(m, p) && !within(p, m))) roleSpans.push({ start: m.start, end: m.end, label: labelOfRole.get(m.name)! });
  }
  roleSpans.sort((x, y) => x.start - y.start);
  // With more than one service watched, each service's name becomes its label with the positions (PrepareOptions `services`).
  const watched = several(options.services) ? options.services : undefined;
  const notServices = new Set(watched ? Object.values(names).flatMap(wordRuns) : []);
  const servicesIn = (common?: ReadonlySet<string>) => watched ? serviceMatches(question, watched.names, { common, exclude: notServices }) : [];
  const serviceLabels = new Map<string, string>(), everyService = servicesIn(match.common), services = everyService.filter(apartFromNames);
  const placed = watched ? withServiceSpans(question, roleSpans, services, watched, serviceLabels, wholePlaces) : { spans: roleSpans, problem: null };
  // Names only kept in, last: what is asked about is settled above (PrepareOptions `kept`).
  const claimed = [...placed.spans, ...wholePlaces, ...named];
  const keptSpans: Span[] = [], thingLabels = new Set<string>(), ofService = (spans: readonly Span[]) => spans.flatMap(s => s.label.match(LABEL) ?? []).filter(l => serviceLabels.has(l));
  const keptMatches = options.kept ? [...heldMatches(question, options.kept.names), ...thingMatches(question, options.kept.things ?? [], false, { beside: options.kept.beside, common: match.common })].sort(longest) : [];
  for (const m of keptMatches) {
    const inside = claimed.filter(c => overlaps(m, c));
    if (!apartFrom(keptSpans)(m) || inside.some(c => !within(c, m) || within(m, c))) continue;
    // (A phrase several services share stands as each one's label in one span: every one is kept; Codex review 3, M1.)
    const label = options.kept!.label(m.name), of = [...new Set(ofService(placed.spans.filter(s => inside.includes(s))))];
    if (label.startsWith("[Role ")) roleLabels.set(label, m.name); else thingLabels.add(label);
    keptSpans.push({ start: m.start, end: m.end, label: of.length ? `${label} (${of.join(", ")})` : label });
  }
  const apart = [...placed.spans.filter(apartFrom(keptSpans)), ...keptSpans];
  // Two names that lap over each other, a person's and a place's or two places' (every kind above): where the labels would leave a piece of either ("Anne Grace
  // Hall" for Annegrace, with a room Grace Hall) or give it to someone else, the words of both are hidden as one, no one's in particular (Codex review 28, #1).
  const taken = [...apart, ...wholePlaces.filter(apartFrom(apart)).map((p): Span => ({ start: p.start, end: p.end, label: "", place: p.name }))], rest = peopleIn(taken);
  // The words of one that no label takes.
  const left = (x: At & { keys?: ReadonlySet<string> }) => [...question.slice(x.start, x.end).replace(ENDED, w => " ".repeat(w.length)).matchAll(/[\p{L}\p{N}]+/gu)].filter(({ 0: word, index }) => {
    const on = (at: number) => (s: At) => s.start <= at && at < s.end;
    return word.split("").some((_, i) => { const at = x.start + index + i; return !taken.some(on(at)) && !rest.some(h => on(at)(h) && [...x.keys ?? []].every(k => h.keys.has(k))); });
  }).map(m => fold(m[0]));
  // (A role of this plan keeps its words where another name runs into it by everyday words alone: "the Sunday Worship Leader", with a room Sunday Worship.)
  const everyday = (words: readonly string[]) => { const t = thingNamed("", words.join(" "), match.common ?? new Set()); return !t || t.written || !!t.number; };
  const held = [...heldMatches(question, [...labelOfRole.keys(), ...protect]), ...keptMatches, ...services.filter(m => m.whole)];
  const lapped = [...named.filter(h => left(h).length), ...held.filter(m => { const words = left(m); return words.length > 0 && (apartFrom(roleSpans)(m) || !everyday(words)); })];
  const joined = lapped.map(({ start, end }): Span => {
    for (let over; (over = [...taken, ...rest, ...lapped].filter(s => s.start < end && start < s.end && (s.start < start || end < s.end))).length;) [start, end] = [Math.min(start, ...over.map(s => s.start)), Math.max(end, ...over.map(s => s.end))];
    return { start, end, label: TEAM_MEMBER };
  }).filter((s, i, all) => all.findIndex(o => o.start === s.start) === i);
  const inOrder = (spans: readonly Span[]) => [...spans].sort((x, y) => x.start - y.start || x.end - y.end), others = [...taken.filter(apartFrom(joined)), ...joined];
  // What the AI looks at is narrowed to the services with a label in the question, as in 0.18.1, only where every one it may name has one: each place a watched service's name is typed, whole or in part, with its capitals or
  // not, whatever other name, someone's whole one too, took its words. Else it is about every service (Codex reviews 29 to 31). One inside a longer service's name typed as it is recorded ("Youth" in "Youth Night") isn't named. A label where a role is typed the same narrows nothing.
  // (A recorded name is read as the question was, cleaned, on one line or with its own line breaks; Codex review 33, #2.)
  const asKept = (s: string) => s.split("\n").map(normExact).join("\n").replace(ENDED, ""), own = new Set((watched?.names ?? []).flatMap(n => [clean(n), lined(n)].map(asKept))), lines = lined(typed), recorded = (s: At) => own.has(asKept(lines.slice(s.start, s.end)));
  // Nor is a part of a name inside a whole one (`partless`); nor another's whole name, but where a sign the longer one isn't recorded with stands right beside it: "Youth, Night" may be both.
  const found = partless(question, [...everyService, ...servicesIn()]), inside = wordsWithin(question), joinedUp = lines.replace(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, " "), signs = (s: string): string[] => s.match(/[^\p{L}\p{M}\p{N}&+'\u2018\u2019 ]/gu) ?? [];
  const parted = (m: At, w: ServiceMatch) => { const by = signs(([...joinedUp.slice(w.start, m.start).replace(/ +$/u, "")].at(-1) ?? "") + ([...joinedUp.slice(m.end, w.end).replace(/^ +/u, "")][0] ?? "")); return !w.services.some(n => by.every(c => signs(lined(n)).includes(c))); };
  const longer = others.filter(s => ofService([s]).length && recorded(s)), spelled = found.filter(m => m.whole), labelled = new Set(ofService(others.filter(s => !roleSpans.some(r => within(s, r)))).map(l => serviceKey(serviceLabels.get(l)!)));
  const typedServices = found.filter(m => !longer.some(s => within(m, s) && !within(s, m)) && !spelled.some(w => inside(m, w) && !inside(w, m) && (!parted(m, w) || m.services.every(n => w.services.includes(n))))), notRead = new Set((watched?.unread ?? []).map(serviceKey));
  // One that isn't read, or has passed, narrows it to nothing: said alone, that is the answer; beside one read, it is about every service, which says so (Codex review 32, #4).
  const each = (of: (key: string) => boolean) => typedServices.every(m => m.services.every(n => of(serviceKey(n)))), known = each(k => labelled.has(k)), sure = known && each(k => !notRead.has(k));
  const gone = known && placed.problem && placed.problem !== REFUSALS.apart && each(k => notRead.has(k)) && typedServices.every(m => m.whole) ? placed.problem : null, waits = typedServices.flatMap(m => m.services).flatMap(n => notRead.has(serviceKey(n)) ? watched!.waiting?.get(n) ?? [] : []).filter(w => w !== REFUSALS.name), waiting = { ...(waits.length ? { waiting: [...new Set(waits)] } : {}), ...(typedServices.length ? { service: labelled.size ? "named" as const : "may" as const } : {}) };
  if (strictContactIn(replaceSpans(question, inOrder(others.filter(s => s.place === undefined))))) return refuse(REFUSALS.contact);
  const people = new Map(context.people);
  const spans = inOrder([...others, ...rest.filter(apartFrom(joined)).map(({ start, end, keys }): Span => {
    const id = only(keys);
    if (id === undefined) return { start, end, label: TEAM_MEMBER };
    const label = session.person(context.scope, id);
    people.set(label, id);
    return { start, end, label };
  })]);
  // The question with its places as typed, for the refusals; without them, for the last checks; and with their labels (PrepareOptions `protect`).
  const sent = replaceSpans(question, spans.filter(s => s.place === undefined)), withPlaces = (of: (s: At & { place: string }) => string) => replaceSpans(question, spans.map(s => s.place === undefined ? s : { ...s, label: of({ ...s, place: s.place }) }));
  const unplaced = withPlaces(s => " ".repeat(s.end - s.start));
  const about = new Map(sure ? labelsIn(sent).flatMap(l => serviceLabels.has(l) ? [[l, serviceLabels.get(l)!] as const] : []) : []);
  if (!/[\p{L}\p{N}]{2}/u.test(withoutLabels(sent, " "))) return refuse(REFUSALS.onlyNames);
  const plain = fold(withoutLabels(sent, " ")).replace(/\s+/gu, " ").trim();
  // Person labels as \u0001 and role labels as \u0002, for "Text [Person 1]" or "Add [Person 1] to [Role 1]".
  // A service's label is neither (a space, as its words were before it had one), so naming a service refuses nothing
  // its name typed out didn't: "Please confirm [Service 1] is covered" is still a question.
  const marked = fold(sent.replace(LABEL, l => l.startsWith("[Person ") || l === TEAM_MEMBER ? " \u0001 " : l.startsWith("[Role ") ? " \u0002 " : " "))
    .replace(/\s+/gu, " ").trim();
  if (religiousAsk(plain)) return refuse(REFUSALS.religious);
  if (CARE_ASK.test(plain)) return refuse(REFUSALS.care);
  if (SEND_OR_CHANGE.test(marked)) return refuse(REFUSALS.send);
  if (RANKING.test(plain) || CHARACTER.test(plain)) return refuse(REFUSALS.rank);
  // Nothing about a background check is ever prepared for a model, even as placeholders (review Q H2).
  // Read as typed too: cleaning deletes zero-width characters, which would join "DBS​done" into one word (review B2).
  if (mentionsBackgroundCheck(plain) || mentionsBackgroundCheck(typed)) {
    // It is answered on this Mac instead, about every service, unless each one it names is surely one that isn't read, or has passed: that is said, never another's check (Codex reviews 4, M5, and 31).
    if (gone) return refuse(gone);
    return { ok: false, refusal: DRAFT_ASK.test(plain) ? REFUSALS.backgroundNote : REFUSALS.background, ...waiting };
  }
  // What cleaning kept of a hidden character, as the native and ozzie.church checks would refuse it (review B3 L-1).
  if (hiddenInQuestion(sent)) return refuse(REFUSALS.hidden);
  // A service's name no one label can stand for, or only ones no check has read (PrepareOptions `services`), then any
  // watched service's name still there as the harness's second check reads it (labels as spaces): never sent.
  if (gone || placed.problem === REFUSALS.apart) return refuse(gone ?? REFUSALS.apart);
  if (watched && serviceNamed(withoutLabels(unplaced, " "), watched.names, { common: match.common, exclude: notServices })) return refuse(REFUSALS.apart);
  // Fail closed: no roster name may remain as a whole word (header, point 5).
  if (containsNameWord(unplaced, names, match)) return refuse(REFUSALS.name);
  if (sent.length > MAX_SENT_QUESTION_CHARS) return refuse(REFUSALS.long);
  const user = `${context.facts}${QUESTION_PREFIX}${sent}`;
  if (user.length > MAX_USER_CHARS) return refuse(REFUSALS.size);
  // The whole message, as the native route checks it.
  if (contactIn(user)) return refuse(REFUSALS.contact);
  const allowed = new Set([...people.keys(), ...roleLabels.keys(), ...serviceLabels.keys(), ...thingLabels, TEAM_MEMBER]);
  if (labelProblem(user, allowed)) return refuse(REFUSALS.apart);
  if (containsNameWord(`${context.facts}${QUESTION_PREFIX}${unplaced}`, names, match)) return refuse(REFUSALS.name);
  const roles = new Map(roleLabels);
  const result: AskedQuestion = Object.freeze({
    request: Object.freeze({ system: ASK_SYSTEM, user, max_tokens: ASK_MAX_TOKENS }),
    question, sent, placed: options.placeLabel ? withPlaces(s => options.placeLabel!(s.place)) : sent, people, roles, services: about, allowed: new Set([...labelsIn(user), "[Your name]"]), draft: DRAFT_ASK.test(plain), context,
  });
  asked.add(result);
  return { ok: true, asked: result, ...waiting };
}

// ---- The answer ------------------------------------------------------------------------------

/** A reply that passed every check. Only acceptAskReply makes one. */
export interface CheckedAnswer { readonly text: string; readonly asked: AskedQuestion }
const checked = new WeakSet<CheckedAnswer>();
export const ANSWER_PROBLEMS = {
  unusable: "The answer wasn't usable, so it isn't shown. Nothing was sent or changed.",
  label: "The answer mentioned someone Ozzie didn't ask about, so it isn't shown.",
  apart: "The answer didn't keep people's placeholders separate from other words, so Ozzie couldn't check it. It isn't shown. Try asking again.",
  religious: "The answer included religious content Ozzie doesn't write, so it isn't shown.",
  claim: "The answer said something was sent or changed. The AI can't do that, so the answer isn't shown.",
  rank: "The answer ranked or scored people, which Ozzie doesn't do, so it isn't shown.",
  describe: "The answer described a person in a way Ozzie doesn't, so it isn't shown.",
  name: "The answer included a name the AI was never given, so it isn't shown.",
} as const;
// Answer checks (coordinator decision 2026-11-13), on the folded text with labels as spaces.
// Religious content beyond the shared NOT_OURS list: prayer language, praise words, quoted lines and references.
export const RELIGIOUS_REPLY = new RegExp([
  "\\b(?:heavenly|spiritual(?:ly)?|holy\\s+spirit|holy\\s+ghost|father\\s+god|our\\s+father|hallelujah|alleluia|hosanna|savio(?:u)?r|salvation|divine|godly|almighty|in\\s+(?:his|jesus'?s?|christ'?s?)\\s+name)\\b",
  "\\blift(?:s|ed|ing)?\\s+(?:[\\p{L}'-]+\\s+){0,3}?up\\b",
  `\\b(?:${SCRIPTURE_QUOTES})\\b`,
  SCRIPTURE_REFERENCE,
  `\\b(?:${FULL_BOOKS})\\s+(?:chapter|ch\\.?)\\s?\\d`,
].join("|"), "u");
// First-person or Ozzie claims of sending or changing something, passives that say a message went, and drafts
// telling someone a change was made. Subjects are "I", "we" and "Ozzie", with contractions.
const DONE = "sent|e-?mailed|texted|messaged|notified|contacted|invited|scheduled|rescheduled|unscheduled|assigned|reassigned|booked|confirmed|declined|cancell?ed|posted|published|forwarded|replied\\s+to|told|asked|called|phoned|rang|let\\s+[^.?!\\n]{0,40}?\\bknow|followed\\s+up|reached\\s+out|signed\\s+[^.?!\\n]{0,20}?\\bup|took\\s+care\\s+of|taken\\s+care\\s+of|handled\\s+(?:it|that|this)|updated\\s+planning\\s+center|changed\\s+planning\\s+center";
const DO = "send|e-?mail|text|message|notify|contact|invite|schedule|reschedule|assign|reassign|book|confirm|decline|cancel|post|publish|update|change|reach\\s+out|call|phone|forward|take\\s+care\\s+of";
const DOING = "sending|e-?mailing|texting|messaging|notifying|contacting|inviting|scheduling|rescheduling|assigning|reassigning|booking|cancell?ing|posting|publishing|calling|phoning";
const CHANGED = "added|removed|moved|put|placed|slotted|add|remove|move|place|slot";
const DESTINATION = "(?:to|from|on|off|onto|into|in)\\s+(?:the\\s+|your\\s+|this\\s+|our\\s+)?(?:[\\p{L}\\p{N}'-]+\\s+){0,3}?(?:schedule|plan|team|roster|rota|list|lineup|planning\\s+center)\\b";
const MESSAGE = "(?:messages?|notes?|texts?|e-?mails?|reminders?|drafts?)";
export const CLAIMS = new RegExp([
  `\\b(?:i|we|ozzie)(?:'ve|'d|\\s+have|\\s+has|\\s+had)?(?:\\s+(?:just|already|now|also|actually|(?:went|gone)\\s+ahead\\s+and))*\\s+(?:${DONE})\\b`,
  `\\b(?:i'll|i\\s+will|ozzie\\s+will|ozzie'll|we'll|we\\s+will|let\\s+me|i'm\\s+going\\s+to|i\\s+am\\s+going\\s+to|we're\\s+going\\s+to)\\s+(?:go\\s+ahead\\s+and\\s+)?(?:${DO})\\b`,
  `\\b(?:i'm|i\\s+am|we're|we\\s+are|ozzie\\s+is|ozzie's)\\s+(?:now\\s+|just\\s+|currently\\s+)?(?:${DOING})\\b`,
  `\\b(?:i|we|ozzie)(?:'ve|'d|'ll)?(?:\\s+(?:have|has|had|will|just|already|now|also|(?:went|gone|go)\\s+ahead\\s+and))*\\s+(?:${CHANGED})\\b[^.?!\\n]{0,40}?\\b${DESTINATION}`,
  // Not "scheduled" or "confirmed": a check-in note may truthfully say so, from Planning Center.
  "\\byou(?:'ve|\\s+have|\\s+are|'re)\\s+(?:been\\s+|now\\s+)?(?:assigned|added|booked|signed\\s+up)\\b",
  `\\b(?:(?:has|have|had)\\s+been|was|were)\\s+(?:${DONE})\\s+by\\s+(?:me|ozzie|us)\\b`,
  // Not "the request was sent": Planning Center records that, and the facts carry it.
  `\\b${MESSAGE}\\s+(?:(?:has|have|had)\\s+been|was|were|is|are|got)\\s+(?:just\\s+|already\\s+|now\\s+|successfully\\s+)?(?:sent|delivered|e-?mailed|texted|forwarded|posted)\\b`,
  `\\b${MESSAGE}\\s+sent\\b`,
  "\\b(?:went|gone|goes|going)\\s+out\\s+to\\b",
  `\\b(?:${MESSAGE}|it)\\s+(?:has\\s+|have\\s+)?(?:went|gone)\\s+out\\b`,
  "\\bwas\\s+sent\\s+(?:a|an|the|your|my)\\s+(?:note|message|text|e-?mail|reminder)\\b",
  `(?:\\bis|\\bare|'s|'re)\\s+now\\s+(?:on|off|in)\\s+(?:the\\s+|your\\s+)?(?:[\\p{L}\\p{N}'-]+\\s+){0,3}?(?:schedule|plan|team|roster|rota|list|lineup)\\b`,
  "\\bnow\\s+(?:assigned|booked|added|removed|signed\\s+up)\\b",
  "^\\s*(?:all\\s+)?done\\b",
].join("|"), "u");
export const RANKED = /\b(?:rank(?:ed|ing|s)?|scor(?:e|es|ed|ing)|rating|(?:most|least)\s+(?:reliable|faithful|committed|dependable)|best\s+(?:person|choice|fit|option|pick|candidate|volunteer)|top\s+(?:picks?|choices?|candidates?)|first\s+choice|second\s+choice)\b|\d\s?%/u;
// Structural ranking: an ordinal or comparison within three words of a person label, or between two.
// Checked on the folded answer with each person label as \u0001.
const RANK_WORD = "\\d+(?:st|nd|rd|th)|#\\s?\\d+|number\\s+(?:one|two|three|[1-9])|first|second|third|fourth|fifth|then|strongest|weakest|best|better|worst|worse|top|ranked|ranking|ranks?|likeliest|(?:most|least|more|less)\\s+(?:likely|dependable|reliable|committed|faithful|consistent|available|suitable|qualified|experienced|willing|eager|responsive|capable|trustworthy)|stronger|weaker|preferred|ideal|go-to";
const WORD_RUN = "[\\p{L}\\p{N}'-]+", BETWEEN = "[^\\p{L}\\p{N}'\\u0001-]+";
export const NEAR_PERSON = new RegExp([
  `\\u0001(?:${BETWEEN}${WORD_RUN}){0,3}?${BETWEEN}(?:${RANK_WORD})(?![\\p{L}\\p{N}])`,
  `(?<![\\p{L}\\p{N}])(?:${RANK_WORD})(?:${BETWEEN}${WORD_RUN}){0,3}?${BETWEEN}\\u0001`,
  `\\u0001(?:${BETWEEN}${WORD_RUN}){0,2}?${BETWEEN}(?:over|before|ahead\\s+of|rather\\s+than|instead\\s+of|followed\\s+by|than|above|below|behind)${BETWEEN}(?:${WORD_RUN}${BETWEEN}){0,2}?\\u0001`,
  "\\u0001\\s*[>›»]\\s*\\u0001",
].join("|"), "u");
/** Markdown emphasis around a label ("**[Person 1]**") is dropped before checking, so a label is never refused for it. */
const unwrapLabels = (text: string) => text.replace(/([*_`]{1,3})(\[(?:Person [1-9]\d{0,3}|Role [1-9]\d{0,3}|Your name|a team member)\])\1/gu, "$2");

/** Check a model reply before anyone sees it. Throws a plain message; rejected replies are never shown or restored. */
export function acceptAskReply(reply: string, question: AskedQuestion): CheckedAnswer {
  if (!asked.has(question)) throw new Error("Unknown question.");
  const text = unwrapLabels(reply.normalize("NFKC").replace(/[\p{Cf}\p{Co}]/gu, "").replace(/\r\n?/g, "\n").trim());
  if (!text || text.length > MAX_ANSWER_CHARS) throw new Error(ANSWER_PROBLEMS.unusable);
  const problem = labelProblem(text, question.allowed);
  if (problem) throw new Error(problem === "unknown" ? ANSWER_PROBLEMS.label : ANSWER_PROBLEMS.apart);
  const plain = fold(withoutLabels(text, " ")).replace(/\s+/gu, " ");
  if (NOT_OURS.test(plain) || RELIGIOUS_REPLY.test(plain)) throw new Error(ANSWER_PROBLEMS.religious);
  if (CLAIMS.test(plain)) throw new Error(ANSWER_PROBLEMS.claim);
  const marked = fold(text.replace(LABEL, l => l.startsWith("[Person ") || l === TEAM_MEMBER ? " \u0001 " : " ")).replace(/\s+/gu, " ");
  if (RANKED.test(plain) || NEAR_PERSON.test(marked)) throw new Error(ANSWER_PROBLEMS.rank);
  if (CHARACTER.test(plain)) throw new Error(ANSWER_PROBLEMS.describe);
  // Display check, not the outbound boundary: the model was never given a name, so any roster name
  // written as a word was invented. Whole words (with case, accents, possessives and unspaced scripts),
  // so ordinary words like "same" are not mistaken for "Sam".
  const names = question.context.names as Names;
  if (containsNameWord(text, names)) throw new Error(ANSWER_PROBLEMS.name);
  const answer = Object.freeze({ text, asked: question });
  checked.add(answer);
  return answer;
}

export interface AskAnswer {
  /** Restored on this Mac. */
  readonly body: string;
  /** A drafted note, restored with first names. Shown as "Draft only. Nothing has been sent." with Copy only. */
  readonly draft: string | null;
  /** The model said the facts don't fully answer the question. */
  readonly notCovered: boolean;
  /** Labels the answer used, to link back to findings. */
  readonly labels: readonly string[];
  /** Links to the findings the answer refers to. */
  readonly links: readonly AskLink[];
}
const MARKER = /^[\s*_#>-]*draft note:[\s*_]*/iu;
/** A greeting to someone whose name isn't known here; restored as "Hi there". */
const GREETING = /\b(hi|hello|hey|dear)(\s+)(\[(?:Person [1-9]\d{0,3}|a team member)\])/giu;
/** Local only: put names, position names and the sender back. Someone this Mac has no name for, or a
 *  name part several people share, is "a team member" (in a greeting, "Hi there"), never "someone". */
export function restoreAnswer(answer: CheckedAnswer, sender: string): AskAnswer {
  if (!checked.has(answer)) throw new Error("Only a checked answer can be shown.");
  const { text, asked: q } = answer;
  const names = q.context.names as Names;
  const known = (label: string) => {
    const id = q.people.get(label);
    return (id !== undefined && names[id]?.trim()) || null;
  };
  const restore = (part: string, first: boolean) => part
    .replace(GREETING, (whole, hi: string, gap: string, label: string) => known(label) === null ? `${hi}${gap}there` : whole)
    .replace(LABEL, label => {
      if (label === "[Your name]") return sender.trim() || "[Your name]";
      const role = q.roles.get(label);
      if (role !== undefined) return role;
      const name = known(label);
      if (name === null) return "a team member";
      return first ? name.split(/\s+/u)[0]! : name;
    }).replace(/\*\*/g, "");
  const lines = text.split("\n");
  const at = lines.findIndex(l => MARKER.test(l));
  let body = text, draft: string | null = null;
  if (at >= 0) {
    body = lines.slice(0, at).join("\n").trim();
    draft = [lines[at]!.replace(MARKER, ""), ...lines.slice(at + 1)].join("\n").trim() || null;
  } else if (q.draft) { body = ""; draft = text; }
  const labels = labelsIn(text);
  return Object.freeze({
    body: restore(body, false), draft: draft === null ? null : restore(draft, true),
    notCovered: fold(text).startsWith(fold(NOT_COVERED)), labels,
    links: q.context.links.filter(l => l.terms.some(t => labels.includes(t))),
  });
}

/**
 * With more than one service watched (the desktop's services-merge.ts `teamServices`, and every watched service's
 * positions): what a suggested question needs to say which service's role it means.
 */
export interface ChipServices { readonly teams: TeamServices; readonly positions: readonly { readonly name: string; readonly team_id: string }[] }
/**
 * Every position a brief names, with its team: its positions and its findings' (a pending or blockout finding can name a
 * role on a team with no such position). What a suggested question counts (review of polish 4, N3).
 */
export const rolePositions = (brief: Pick<SundayBrief, "positions" | "findings"> | null | undefined): { name: string; team_id: string }[] =>
  [...(brief?.positions ?? []), ...(brief?.findings ?? []).flatMap(f => f.position ? [f.position] : [])];

// With `services` (more than one service watched), a role that teams of two or more of them hold is said with its
// finding's service, as answers say it ("Greeter (Weekend Service)"); asking it sends the role's label and that service's
// own [Service N] label, never the service's name (PrepareOptions `services`), and the answer is about that service only.
// `settled`: the keys of findings the person has settled since the check (their own mark on the Services page, an add
// made through Ozzie that fills the role): a role's questions move on to the next one still open, and come back to the
// first when none is (0.5.7 kept suggesting a role the person had marked covered). Display only: with none, the
// questions are exactly as before.
/** Up to four questions that fit what was read. Local text; asking one still goes through prepareAsk,
 *  which sends each position as its [Role N] label like the facts. The note it suggests is one Ozzie's drafting
 *  tool can prepare: to someone the check listed for a role that still needs people (structured answers show only
 *  that tool's draft, never one the AI writes). */
export function suggestedQuestions(brief: SundayBrief | null, services?: ChipServices, settled?: ReadonlySet<string>): string[] {
  if (!brief) return [];
  const day = brief.day ?? SUNDAY_WORDS;
  // One day or weekend as it is said ("this Sunday"); services spread over days with "for" ("for your services").
  const thisOne = day.kind === "spread" ? `for ${day.thisOne}` : day.thisOne;
  const spaced = (name: string) => name.replace(/\s+/gu, " ").trim();
  const holding = (name: string) => (services?.positions ?? []).filter(p => spaced(p.name) === name);
  // Named only when another service, by a name that reads differently, holds a role of the same name, and only by a name
  // a question can name (no weekday alone: review A, L2 and L3); otherwise the chip reads as it always did.
  const role = (f: Finding) => {
    const name = spaced(f.position?.name ?? ""), service = serviceOfTeam(f.position?.team_id, services?.teams);
    if (!name || !services || !service || !nameable(service)) return name;
    return new Set(holding(name).flatMap(p => serviceKey(serviceOfTeam(p.team_id, services.teams) ?? "") || [])).size > 1 ? roleWithService(name, service) : name;
  };
  // The first finding that fits on a role the person hasn't settled since (a role's pending request is on the same role);
  // then one they haven't settled; with none, the first that fits.
  const at = (f: Finding) => f.position ? `${f.position.team_id}\u0000${spaced(roleOfFinding(brief, f)!)}` : null;
  const settledRoles = new Set(brief.findings.flatMap(f => settled?.has(f.key) ? at(f) ?? [] : []));
  const first = (fits: (f: Finding) => boolean) => brief.findings.find(f => fits(f) && !settled?.has(f.key) && !settledRoles.has(at(f) ?? ""))
    ?? brief.findings.find(f => fits(f) && !settled?.has(f.key)) ?? brief.findings.find(fits);
  // A church system that ties no team to its roles (Breeze) lists no one who could cover: neither question is offered.
  const open = first(f => f.kind === "needs-people" && Boolean(role(f)) && !(brief.source && !f.people));
  const flagged = first(f => Boolean(role(f)));
  // A church system that ties no team to its roles (Breeze): what works there, each answered on this Mac from who is on
  // each role (compose.ts rosterQuestion, round 5). The note names no one: it is to whoever hasn't answered for a role.
  // The same test as Ask's own answers (compose.ts rosterQuestion): what the system is, and who is on each role.
  const teamless = Object.values(SYSTEMS).find(s => s.name === brief.source)?.teamMembers === false;
  const roster = teamless && brief.roster && brief.roster.roles.length > 0 ? brief.roster : null;
  if (roster) {
    const waiting = roster.roles.filter(r => r.waiting.length > 0);
    const note = brief.findings.find(f => f.kind === "pending" && role(f) && waiting.some(r => r.name === f.position?.name && r.waiting.length === 1));
    return [
      `Who is scheduled ${thisOne}?`,
      ...(waiting.length ? ["Who hasn't answered yet?"] : []),
      ...(brief.findings.some(f => f.tone === "decision") ? [`What still needs a decision ${thisOne}?`] : []),
      ...(flagged ? [`Why is ${role(flagged)} flagged?`] : []),
      ...(note ? [`Draft a note to the person who hasn't answered for ${role(note)}`] : []),
    ].slice(0, 4);
  }
  const out = [
    ...(open ? [`Who could cover ${role(open)}?`] : []),
    ...(brief.findings.some(f => f.tone === "decision") ? [`What still needs a decision ${thisOne}?`] : []),
    ...(flagged ? [`Why is ${role(flagged)} flagged?`] : []),
    ...(open ? [`Draft a note to someone who could cover ${role(open)}`] : []),
    ...(brief.findings.length === 0 ? [`What did you check for ${day.thisOne}?`] : []),
  ];
  return out.slice(0, 4);
}

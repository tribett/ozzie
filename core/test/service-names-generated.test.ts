// Deterministic generated matrix for watched service and thing names (Codex review 8): every combination of capitals,
// independent conjunction swaps, space beside a sign, plural/possessive, and boundary characters before and after, held
// to both TypeScript (serviceNamed, thingMatches, prepareAsk) and Rust (name_guard.rs via service-names-generated.json,
// written with OZZIE_WRITE_NAME_VECTORS=1), plus ordinary church questions that must pass untouched. Fixed fictional data.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AskSession, buildAskContext, prepareAsk, REFUSALS } from "../src/ask.js";
import { compatForm, compatMapped } from "../src/draft-request.js";
import { nov22Capture } from "../src/fictional-sunday.js";
import { COMMON_WORDS } from "../src/harness/fixed.js";
import { hasSign, heldMatches, serviceMatches, serviceNamed, thingMatches, thingNamed, type ServiceMatchOptions, type Thing } from "../src/service-names.js";
import { buildSundayBrief } from "../src/sunday-brief.js";

const FILE = new URL("./service-names-generated.json", import.meta.url);
const ABOUT = "Deterministic matrix of fictional service names and ordinary church questions (written by core/test/service-names-generated.test.ts with OZZIE_WRITE_NAME_VECTORS=1). Both TS and native name_guard.rs run every combination.";
const common: ServiceMatchOptions = { common: COMMON_WORDS };

/** 55 fictional service and thing names spanning every shape seen across ten reviews (54 active + 1 owner-exempt weekday). */
const NAMES = [
  // plain (distinctive, everyday, with parens)
  "Lantern Night",
  "Weekend Service",
  "Cedar Creek (West)",
  // one word (distinctive, everyday, owner-exempt weekday)
  "Beacon",
  "Services",
  "Sunday",
  // days with a sign (emoji front, two conjunctions, currency sign)
  "🎸 Sunday",
  "🎸 Saturday & Sunday & Monday",
  "£ Friday",
  // "&", "and", "+" without sign (everyday pair, distinctive +, two mixed, everyday thing)
  "Youth & Family",
  "Youth and Family",
  "Copper + Loft",
  "Harbor & Meadow + Grove",
  "Prayer & Praise",
  // "&" and "and" with a sign
  "🎸 Youth & Family",
  "🎸 Youth and Family",
  // currency sign (ASCII $, lone £)
  "$ Anchor",
  "£",
  // emoji in middle and at end (with variation selector)
  "Youth 🎸 Night",
  "Lantern 🕯️",
  // digits at the end (everyday, compact, and distinctive)
  "Service 2",
  "Service2",
  "Studio 42",
  // apostrophe, hyphen, accents
  "Children's Loft",
  "Re-New Night",
  "Café Élan",
  // unspaced script (pure Han, mixed Han + Latin, and mixed Han + trailing digit)
  "主日崇拜",
  "晨光 Youth",
  "主日 2",
  // literal "and" at start, end and alone (Codex review 9, H1)
  "And Beyond",
  "Come And",
  "And",
  // doubled and mixed joining marks, marks without spaces, and a name with a time (Codex review 9, H1)
  "Lantern && Harbor",
  "Lantern & and Harbor",
  "Club 55+ and Up",
  "Kids+Riverside Campus",
  "9:30 Gathering",
  // NFKC symbols, superscripts, subscripts, fractions, circled/Roman numerals, ligatures, units, degree, ellipsis and full-width (Codex review 10, #H1, #H2)
  "YTH™",
  "™Harbor",
  "YTH™Night",
  "YTH℠",
  "Kids²",
  "Kids₂",
  "½ Hour",
  "① Vista",
  "Ⅳ Worship",
  "ﬁre Night",
  "Proﬁle",
  "5㎏",
  "20℃",
  "Refuge…",
  "Ｋｉｄｓ２",
  // trailing joining mark with a space (Codex review 10, #H4)
  "Worship +",
  // half-width voiced katakana (Codex review 11, #H1)
  "ｶﾞｲﾄﾞ",
  // unspaced and other scripts' own digits (Codex review 10, #L1)
  "รอบ ๒",
  "ຮອບ ໒",
  "វេន ២",
  "خدمة ٢",
  "सेवा २",
] as const;

type Name = typeof NAMES[number];
type Cap = "as-is" | "lower" | "upper";
type Suffix = "none" | "plural" | "possessive";
type Edge = "start" | "space" | "punct" | "digit" | "kana";
type AfterEdge = "end" | "space" | "punct" | "digit" | "kana";

const BEFORE: readonly (readonly [Edge, string])[] = [
  ["start", ""],
  ["space", "Is "],
  ["punct", "Is ("],
  ["digit", "Is 7"],
  ["kana", "Is あ"],
];
const AFTER: readonly (readonly [AfterEdge, string])[] = [
  ["end", ""],
  ["space", " ok?"],
  ["punct", ") ok?"],
  ["digit", "7 ok?"],
  ["kana", "あ ok?"],
];
const FRAMES: readonly (readonly [Edge, string, AfterEdge, string])[] =
  BEFORE.flatMap(([bk, bv]) => AFTER.map(([ak, av]) => [bk, bv, ak, av] as const));

// ---- Explicit exemptions (owner decisions and by-design ambiguities only) -------------------------

/** Everyday-word names without a sign or a number: owner decision 2026-11-14 ("capitalized only") leaves lowercase spaced prose untouched. (One with a number, "Service 2", counts in any case: Codex review 16, #3.) */
const EVERYDAY_SERVICES: ReadonlySet<string> = new Set([
  "Weekend Service",
  "Services",
  "Youth & Family",
  "Youth and Family",
  "Prayer & Praise",
  "And Beyond",
  "Come And",
  "And",
  "ﬁre Night",
  "Worship +",
]);
/** Names starting or ending in a decimal digit (including NFKC expansions like ½/①/²/₂ and non-ASCII script digits): digits must not split a longer number (Codex review 8, #1; review 9, L1; review 10, #H2, #L1). */
const STARTS_WITH_DIGIT: ReadonlySet<string> = new Set(["9:30 Gathering", "½ Hour", "① Vista", "5㎏", "20℃"]);
const ENDS_WITH_DIGIT: ReadonlySet<string> = new Set(["Service 2", "Service2", "Studio 42", "主日 2", "Kids²", "Kids₂", "Ｋｉｄｓ２", "รอบ ๒", "ຮອບ ໒", "វេន ២", "خدمة ٢", "सेवा २"]);

/** Why a (name, cap, suffix, before, after) combination is exempt from the service guard, or null when it MUST be caught. */
function serviceExemption(name: Name, cap: Cap, suffix: Suffix, before: Edge, after: AfterEdge): string | null {
  // Owner decision: a single-word weekday or month alone never counts as a service name.
  if (name === "Sunday") return "owner decision: single-word weekday alone";
  // Owner decision ("capitalized only"): everyday words without a sign in lower case stay ordinary prose.
  if (cap === "lower" && EVERYDAY_SERVICES.has(name)) return "owner decision: everyday words in lower case";
  // By design (Codex review 8, #1; Codex review 9, L1): a leading or trailing digit touching another digit forms a different number.
  if (before === "digit" && STARTS_WITH_DIGIT.has(name)) return "by design: leading digit touching a digit forms a different number";
  if (suffix === "none" && after === "digit" && ENDS_WITH_DIGIT.has(name)) return "by design: trailing digit touching a digit forms a different number";
  return null;
}

/** Things created from NAMES via thingNamed; generic church-only names without a sign intentionally return null. */
const THINGS: readonly Thing[] = NAMES.flatMap((name, i) => thingNamed(`thing:${i + 1}`, name, COMMON_WORDS) ?? []);
const THING_BY_NAME = new Map(THINGS.map(t => [t.name, t]));

/** Why a (name, cap, suffix, before, after) combination is exempt from the thing guard, or null when it MUST be caught. */
function thingExemption(name: Name, cap: Cap, suffix: Suffix, before: Edge, after: AfterEdge): string | null {
  // By design (thingNamed): names made solely of generic church/day/number words without a sign stay ordinary in Ask.
  const thing = THING_BY_NAME.get(name);
  if (!thing || thing.number) return "by design: generic church/day/number words only (stays ordinary in Ask)";
  // Owner decision ("capitalized only"): everyday-word things (`written: true`) without a sign in lower case stay prose.
  if (thing.written && !hasSign(name) && cap === "lower") return "owner decision: everyday-word thing in lower case";
  // By design (Codex review 8, #1; Codex review 9, L1): a leading or trailing digit touching another digit forms a different number.
  if (before === "digit" && STARTS_WITH_DIGIT.has(name)) return "by design: leading digit touching a digit forms a different number";
  if (suffix === "none" && after === "digit" && ENDS_WITH_DIGIT.has(name)) return "by design: trailing digit touching a digit forms a different number";
  return null;
}

// ---- Deterministic variant generator --------------------------------------------------------------

const CONJ_SPLIT = /(\s+(?:&|\+|and)\s+)/giu;
const SIGN_SPACE = /(?<=[\p{So}\p{Sc}]\uFE0F?) +| +(?=[\p{So}\p{Sc}])/gu;
const CONJ_CHOICES = [" & ", " + ", " and "] as const;

function swapConjunctions(name: string): string[] {
  const parts = name.split(CONJ_SPLIT);
  const slots = parts.flatMap((p, i) => i % 2 === 1 ? [i] : []);
  if (!slots.length) return [name];
  const out: string[] = [];
  const build = (slot: number, cur: string[]) => {
    if (slot === slots.length) { out.push(cur.join("")); return; }
    for (const c of CONJ_CHOICES) { cur[slots[slot]!] = c; build(slot + 1, cur); }
  };
  build(0, [...parts]);
  return out;
}

/** Every combination of each space beside a sign being present or omitted ("Youth 🎸 Night" -> 4 forms). */
function signSpacing(text: string, has: boolean): string[] {
  if (!has) return [text];
  const parts = text.split(new RegExp(`(${SIGN_SPACE.source})`, "u"));
  const slots = parts.flatMap((_, i) => i % 2 === 1 ? [i] : []);
  if (!slots.length) return [text];
  const out: string[] = [];
  const build = (slot: number, cur: string[]) => {
    if (slot === slots.length) { out.push(cur.join("")); return; }
    cur[slots[slot]!] = parts[slots[slot]!]!; build(slot + 1, cur);
    cur[slots[slot]!] = ""; build(slot + 1, cur);
  };
  build(0, [...parts]);
  return out;
}

function applyCap(text: string, cap: Cap): string {
  return cap === "lower" ? text.toLowerCase() : cap === "upper" ? text.toUpperCase() : text;
}

function applySuffix(text: string, suffix: Suffix): string {
  return suffix === "plural" ? `${text}s` : suffix === "possessive" ? `${text}'s` : text;
}

interface Variant { name: Name; base: string; cap: Cap; suffix: Suffix; exemptFrames: number[] }
function buildVariants(): Variant[] {
  const out: Variant[] = [];
  const seenPerName = new Set<string>();
  for (const name of NAMES) {
    const sign = hasSign(name);
    for (const swapped of swapConjunctions(name)) {
      for (const spaced of signSpacing(swapped, sign)) {
        for (const cap of ["as-is", "lower", "upper"] as const) {
          const cased = applyCap(spaced, cap);
          for (const suffix of ["none", "plural", "possessive"] as const) {
            const base = applySuffix(cased, suffix);
            const dedupKey = `${name}\u0000${base}\u0000${cap}\u0000${suffix}`;
            if (seenPerName.has(dedupKey)) continue;
            seenPerName.add(dedupKey);
            const exemptFrames = FRAMES.flatMap(([bk, , ak], idx) => serviceExemption(name, cap, suffix, bk, ak) ? [idx] : []);
            out.push({ name, base, cap, suffix, exemptFrames });
          }
        }
      }
    }
  }
  return out;
}

/** 64 ordinary church questions that must pass untouched with all 27 fictional names held as services and things. */
const ORDINARY_QUESTIONS: readonly string[] = [
  "What still needs a decision this Sunday?",
  "What still needs a decision for your services?",
  "Who is scheduled this weekend?",
  // (Two of the days a service is called by, joined, are that service: "🎸 Saturday & Sunday & Monday"; Codex review 15, #1.)
  "Is everything covered on Saturday or Sunday?",
  "Are Friday, Sunday or Monday covered?",
  "Who is serving on Friday night?",
  "Do we need more volunteers for youth and family ministry?",
  "Are the youth & family teams ready?",
  "We have 2 services a week; are both covered?",
  "Is Service 21 covered?",
  "Is Studio 421 booked?",
  "Who is serving at the weekend service?",
  "Are all services covered for this week?",
  "Do we have enough people for prayer and praise?",
  "Who is leading prayer & praise tonight?",
  "Are there any open roles for Sunday morning?",
  "Who hasn't answered yet?",
  "Which volunteers have a blockout this week?",
  "How many people are confirmed for the 9:30 service?",
  "Who could cover Greeter this Sunday?",
  "Is the nursery team short-handed?",
  "Did anyone decline their request for Sunday?",
  "What is worth a look before Sunday?",
  "Are any team leads missing this week?",
  "Who has served three Sundays in a row?",
  "Can we check who is unconfirmed on the sound team?",
  "Are there any room conflicts on the calendar?",
  "Which follow-ups still need an owner?",
  "Who is on the kids check-in team?",
  "Is the coffee station covered before the 11:00 service?",
  "Are there any group meetings that clash with serving?",
  "Do we need another usher at the main doors?",
  "Who is scheduled for worship and tech?",
  "Are both morning services fully staffed?",
  "Who is available on Wednesday evening?",
  "Is the children's area covered this week?",
  "Do we need to renew the parking passes?",
  "Is the $50 supply order ready?",
  "Who is covering the west parking lot?",
  "Is the creek path open after the rain?",
  "Is there a night shift for setup?",
  "Who is bringing extra snacks for the youth?",
  "Are any volunteers scheduled twice at 9:30?",
  "Who is confirmed for hospitality this weekend?",
  "Is the audio booth staffed for the 10:30 gathering?",
  "What changed since the last check?",
  "Which teams still have unanswered requests?",
  "Who is penciled in with an unsent request?",
  "Are any kids teams below their minimum count?",
  "What open needs are left for tomorrow?",
  "How many confirmed volunteers do we have on welcome?",
  "Is anyone serving two roles at the same time?",
  "Who is on the schedule for next Thursday?",
  "Are there any unowned workflow steps right now?",
  "Did every Planning Center read complete?",
  "Is the patio setup covered before the first service?",
  "Who is running slides during the second service?",
  "Are there 2 or 3 spots still open on parking?",
  "Is everything ready for Friday and Sunday?",
  "Who leads the band and choir rehearsals?",
  "Is the standard sound check at 8:00 AM?",
  "Are 2 + 2 volunteers enough for the doors?",
  "Is the harbor view room booked?",
  "Who is setting up the meadow chairs?",
  // Codex review 9 (H1, M2, L1): ordinary prose beside literal "and", consecutive marks, compact Service2, time-in-name, and mixed-script numeric endings.
  "We have service twice a week, are both covered?",
  "Is Service21 covered?",
  "Is 主日 21 covered?",
  "Is 12 主日 covered?",
  "Who is serving and beyond the main doors?",
  "Can someone come and help this Sunday?",
  "Are both youth and kids covered?",
  "Are 55 and up volunteers needed this weekend?",
  "Is 79:30 gathering on the list?",
  "Is the riverside room ready before Sunday?",
  // Codex review 10 (#H1, #H2, #H4, #L1): ordinary prose beside NFKC names, trailing marks, and script digits.
  "2nd service",
  "½ of the team",
  "10 °C",
  "the 9:30 is full",
  "We take 2 kids a week.",
  "Is Kids²1 covered?",
  "Is รอบ ๒๑ covered?",
  "Is ຮອບ ໒໑ covered?",
  "Is វេន ២១ covered?",
  "Is خدمة ٢١ covered?",
  "Is सेवा २१ covered?",
];

interface GeneratedFile {
  about: string;
  services: readonly string[];
  frames: readonly (readonly [string, string])[];
  /** Deduplicated [base, exemptFrameIndices] pairs checked across all frames in TS and Rust. */
  variants: readonly (readonly [string, readonly number[]])[];
  ordinary: readonly string[];
  /** Shared [input, compatForm(input)] vectors over NFKC-changed characters and boundary pairs (Codex review 11, #H1). */
  compat: readonly (readonly [string, string])[];
}

const ALL_VARIANTS = buildVariants();

/** Every Unicode code point changed by NFKC (excluding surrogates). */
const NFKC_CHANGED: readonly string[] = (() => {
  const out: string[] = [];
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const s = String.fromCodePoint(cp);
    if (s.normalize("NFKC") !== s) out.push(s);
  }
  return out;
})();

/** Compact shared compatForm vectors for TS/Rust agreement: every NFKC-changed char alone, plus pairs for every symWord/mark/jamo/voicing char. */
function buildCompatVectors(): readonly (readonly [string, string])[] {
  const seen = new Set<string>(), out: [string, string][] = [];
  const add = (s: string) => { if (!seen.has(s)) { seen.add(s); out.push([s, compatForm(s)]); } };
  for (const s of NFKC_CHANGED) {
    add(s);
    const nfkc = s.normalize("NFKC"), first = String.fromCodePoint(nfkc.codePointAt(0)!), fcp = first.codePointAt(0)!;
    const symWord = !/\p{L}/u.test(s) && !/\p{M}/u.test(s) && /\p{L}[^]*\p{L}/u.test(nfkc);
    const markOrJamo = /\p{M}/u.test(s) || /\p{M}/u.test(first) || (fcp >= 0x1100 && fcp <= 0x11ff);
    if (symWord) for (const ctx of ["a", "7", "\u0301", "\uff9e"]) { add(ctx + s); add(s + ctx); }
    else if (markOrJamo) for (const ctx of ["a", "7", "\u0301", "カ", "ｶ", "\u1100", "가"]) { add(ctx + s); add(s + ctx); }
  }
  for (const extra of ["ｶﾞｲﾄﾞ", "ガイド", "\u1100\u1161", "\u3131\u314f", "\uffa1\uffc2", "\uac00\u11a8", "c\u0300\u0327", "a\uff9e\u0301", "㌗ﾞ", "a™\u0301b", "a™\u200bb", "a™™b", "a1\u0e33\u0e33b"]) add(extra);
  return out;
}

/** Deduplicate identical base strings across names (e.g. "Youth & Family" and "Youth and Family" share swapped strings), intersecting exempt frames. */
function compactForJson(): GeneratedFile {
  const byBase = new Map<string, Set<number>>();
  for (const v of ALL_VARIANTS) {
    const ex = new Set(v.exemptFrames);
    const had = byBase.get(v.base);
    if (!had) byBase.set(v.base, ex);
    else for (const idx of [...had]) if (!ex.has(idx)) had.delete(idx);
  }
  return {
    about: ABOUT,
    services: NAMES,
    frames: FRAMES.map(([, bv, , av]) => [bv, av] as const),
    variants: [...byBase.entries()].map(([base, ex]) => [base, [...ex].sort((a, b) => a - b)] as const),
    ordinary: ORDINARY_QUESTIONS,
    compat: buildCompatVectors(),
  };
}

const GENERATED = compactForJson();
const FILE_DATA: GeneratedFile = process.env["OZZIE_WRITE_NAME_VECTORS"] === "1" || !existsSync(FILE)
  ? (writeFileSync(FILE, JSON.stringify(GENERATED) + "\n"), GENERATED)
  : JSON.parse(readFileSync(FILE, "utf8")) as GeneratedFile;

// ---- Shared Ask harness setup ---------------------------------------------------------------------

const capture = nov22Capture();
const rules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const brief = buildSundayBrief(capture, rules, capture.completed_at, true);
const LABELS = /\[(?:Person \d+|Role \d+|Service \d+|Event \d+|Your name|a team member)\]/gu;
const serviceLabel = (name: string) => `[Service ${NAMES.indexOf(name as Name) + 1}]`;
const thingLabel = (name: string) => `[Event ${THINGS.findIndex(t => t.name === name) + 1}]`;
const baseSession = new AskSession();
const baseContext = buildAskContext(baseSession, { brief, names: {}, organization: capture.organization }, { timeZone: "America/New_York" })!;

/** Verifies that after masking the name with its label, nothing of the name remains (only optional boundary spaces added by Ask around labels, and at most the plural/possessive suffix outside a sign, digit, or unspaced end). */
function leakedFragment(name: Name, outgoing: string, bv: string, av: string, suffix: Suffix): string | null {
  const withoutLabel = outgoing.replace(LABELS, "");
  const suffixes = suffix === "plural" ? ["", "s"] : suffix === "possessive" ? ["", "'s"] : [""];
  const allowed = suffixes.flatMap(s => ["", " "].flatMap(lb => ["", " "].map(la => `${bv}${lb}${s}${la}${av}`.replace(/ +/gu, " ").trim())));
  if (!allowed.includes(withoutLabel.replace(/ +/gu, " ").trim())) {
    return `residual ${JSON.stringify(withoutLabel)} not allowed for (${JSON.stringify(bv)}, ${JSON.stringify(av)}, ${suffix}) (sent ${JSON.stringify(outgoing)})`;
  }
  const stripped = outgoing.replace(LABELS, " ");
  if (serviceNamed(stripped, NAMES, common)) return `serviceNamed(${JSON.stringify(stripped)})`;
  for (const c of [...name.normalize("NFKC")]) {
    if (hasSign(c) && stripped.includes(c)) return `sign ${c} left in ${JSON.stringify(stripped)}`;
  }
  return null;
}

describe("generated service and thing name matrix (Codex review 8)", () => {
  it("writes service-names-generated.json in sync with this generator and under 300 KB", () => {
    expect(JSON.stringify(FILE_DATA)).toBe(JSON.stringify(GENERATED));
    expect(statSync(FILE).size).toBeLessThan(300 * 1024);
    expect(NAMES.length).toBeGreaterThanOrEqual(25);
    expect(ORDINARY_QUESTIONS.length).toBeGreaterThanOrEqual(60);
    expect(ALL_VARIANTS.length * FRAMES.length).toBeGreaterThan(10_000);
  }, 600_000);

  it("catches every non-exempt service combination and leaves nothing of the name in outgoing text", async () => {
    const services = { names: NAMES, label: serviceLabel };
    let checked = 0, exemptCount = 0;
    for (const v of ALL_VARIANTS) {
      await new Promise(r => setImmediate(r)); // The runner hears from a long test only between its turns.
      const exemptSet = new Set(v.exemptFrames);
      for (let f = 0; f < FRAMES.length; f++) {
        const [bk, bv, ak, av] = FRAMES[f]!;
        const question = `${bv}${v.base}${av}`;
        if (exemptSet.has(f)) {
          exemptCount++;
          expect(serviceNamed(question, NAMES, common), `exempt ${v.name}: ${question}`).toBe(false);
          continue;
        }
        checked++;
        expect(serviceNamed(question, NAMES, common), `${v.name}: ${question}`).toBe(true);
        const res = prepareAsk(baseSession, baseContext, question, { services, common: COMMON_WORDS });
        if (bk === "start" && ak === "end") {
          // A question containing only the name (or its plural/possessive) is refused as onlyNames, sending nothing.
          if (!res.ok) expect(res.refusal, `${v.name}: ${question}`).toBe(REFUSALS.onlyNames);
          else {
            expect(res.asked.sent, `${v.name}: ${question}`).toMatch(/\[Service \d+\]/u);
            expect(leakedFragment(v.name, res.asked.sent, bv, av, v.suffix), `${v.name}: ${question} -> ${res.asked.sent}`).toBeNull();
          }
        } else {
          expect(res.ok, `${v.name}: ${question} refused: ${res.ok ? "" : res.refusal}`).toBe(true);
          if (res.ok) {
            expect(res.asked.sent, `${v.name}: ${question}`).toMatch(/\[Service \d+\]/u);
            expect(leakedFragment(v.name, res.asked.sent, bv, av, v.suffix), `${v.name}: ${question} -> ${res.asked.sent}`).toBeNull();
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(10_000);
    expect(exemptCount).toBeGreaterThan(0);
  }, 600_000);

  it("catches every non-exempt thing combination and leaves nothing of the name in outgoing text", async () => {
    const kept = { names: [] as string[], things: THINGS, label: thingLabel };
    let checked = 0;
    for (const v of ALL_VARIANTS) {
      await new Promise(r => setImmediate(r)); // The runner hears from a long test only between its turns.
      for (let f = 0; f < FRAMES.length; f++) {
        const [bk, bv, ak, av] = FRAMES[f]!;
        if (thingExemption(v.name, v.cap, v.suffix, bk, ak)) continue;
        checked++;
        const question = `${bv}${v.base}${av}`;
        expect(thingMatches(question, THINGS).length, `${v.name}: ${question}`).toBeGreaterThan(0);
        const res = prepareAsk(baseSession, baseContext, question, { kept, common: COMMON_WORDS });
        if (bk === "start" && ak === "end") {
          if (!res.ok) expect(res.refusal, `${v.name}: ${question}`).toBe(REFUSALS.onlyNames);
          else {
            expect(res.asked.sent, `${v.name}: ${question}`).toMatch(/\[Event \d+\]/u);
            expect(thingMatches(res.asked.sent.replace(LABELS, " "), THINGS), `${v.name}: ${question} -> ${res.asked.sent}`).toEqual([]);
            expect(leakedFragment(v.name, res.asked.sent, bv, av, v.suffix), `${v.name}: ${question} -> ${res.asked.sent}`).toBeNull();
          }
        } else {
          expect(res.ok, `${v.name}: ${question} refused: ${res.ok ? "" : res.refusal}`).toBe(true);
          if (res.ok) {
            expect(res.asked.sent, `${v.name}: ${question}`).toMatch(/\[Event \d+\]/u);
            expect(thingMatches(res.asked.sent.replace(LABELS, " "), THINGS), `${v.name}: ${question} -> ${res.asked.sent}`).toEqual([]);
            expect(leakedFragment(v.name, res.asked.sent, bv, av, v.suffix), `${v.name}: ${question} -> ${res.asked.sent}`).toBeNull();
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(8_000);
  }, 600_000);

  it("passes all ordinary church questions untouched with all fictional names held as services and things", async () => {
    const services = { names: NAMES, label: serviceLabel };
    const kept = { names: [] as string[], things: THINGS, label: thingLabel };
    for (const question of ORDINARY_QUESTIONS) {
      await new Promise(r => setImmediate(r)); // The runner hears from a long test only between its turns.
      expect(serviceNamed(question, NAMES, common), question).toBe(false);
      expect(thingMatches(question, THINGS), question).toEqual([]);
      const res = prepareAsk(baseSession, baseContext, question, { services, kept, common: COMMON_WORDS });
      expect(res.ok, `${question}: ${res.ok ? "" : res.refusal}`).toBe(true);
      if (res.ok) {
        // Roles from nov22Capture ("Greeter", "Nursery") may be labelled as [Role N], never [Service N] or [Event N].
        expect(res.asked.sent, question).not.toMatch(/\[(?:Service|Event) \d+\]/u);
        if (!/\b(?:Greeter|Nursery|Lyrics)\b/iu.test(question)) expect(res.asked.sent, question).toBe(compatForm(question));
      }
    }
  }, 600_000);

  it("stays fast (a few ms; the limit allows for a busy computer) on 2,000 characters of repeated '& ' or 'and ' against ten held names (Codex review 9, H1)", () => {
    const ten = [
      "Lantern && Harbor",
      "Lantern & and Harbor",
      "55+ and Up",
      "And Beyond",
      "Come And",
      "And",
      "Kids+Riverside Campus",
      "Harbor & Meadow + Grove",
      "🎸 Saturday & Sunday & Monday",
      "9:30 Gathering",
    ];
    // Warm up compiled patterns and JIT once before timing the adversarial 2,000-char inputs.
    heldMatches("Is Lantern && Harbor covered?", ten);
    serviceMatches("Is Lantern && Harbor covered?", ten, common);
    for (const input of ["& ".repeat(1000), "and ".repeat(500)]) {
      expect(input.length).toBe(2000);
      const t0 = performance.now();
      heldMatches(input, ten);
      expect(performance.now() - t0, `heldMatches ${input.slice(0, 8)}`).toBeLessThan(400);
      const t1 = performance.now();
      serviceMatches(input, ten, common);
      expect(performance.now() - t1, `serviceMatches ${input.slice(0, 8)}`).toBeLessThan(400);
    }
  });

  it("holds compatMapped / compatForm to whole-string NFKC, idempotence, whole-character offsets and shared Rust vectors over every character NFKC changes (Codex review 11, #H1)", async () => {
    const contexts = ["a", "c", "7", "\u0301", "\u0327", "\u0308", "カ", "ｶ", "\uff9e", "\u1100", "ㄱ", "가"];
    const check = (text: string) => {
      const { norm, toOrig } = compatMapped(text), nfkc = text.normalize("NFKC");
      // (a) Without spaces added beside a multi-letter non-letter symbol, norm equals NFKC of the whole text.
      let i = 0, j = 0;
      while (i < norm.length || j < nfkc.length) {
        if (i < norm.length && j < nfkc.length && norm[i] === nfkc[j]) { i++; j++; continue; }
        if (i < norm.length && norm[i] === " ") {
          const [os, oe] = toOrig(i, i + 1);
          const lead = String.fromCodePoint(text.codePointAt(os)!), leadNorm = lead.normalize("NFKC");
          expect(!/\p{L}/u.test(lead) && !/\p{M}/u.test(lead) && /\p{L}[^]*\p{L}/u.test(leadNorm), `spurious space in ${JSON.stringify(text)} -> ${JSON.stringify(norm)} at ${i} (orig ${os}..${oe})`).toBe(true);
          i++; continue;
        }
        expect(norm, `NFKC mismatch for ${JSON.stringify(text)}`).toBe(nfkc);
      }
      // (b) Applying compatForm twice changes nothing.
      expect(compatForm(norm), `not idempotent on ${JSON.stringify(text)}`).toBe(norm);
      // (c) Offsets map back to whole characters (valid UTF-16 code-point boundaries, monotonic, full span).
      if (norm.length > 0) expect(toOrig(0, norm.length), `full span for ${JSON.stringify(text)}`).toEqual([0, text.length]);
      let prevOs = 0;
      for (let p = 0; p < norm.length; p++) {
        const [os, oe] = toOrig(p, p + 1);
        expect(os >= prevOs && os <= oe && oe <= text.length, `bad span ${os}..${oe} for ${JSON.stringify(text)} at ${p}`).toBe(true);
        expect(!/\p{Cs}/u.test(text.slice(os, oe)), `split surrogate in ${JSON.stringify(text)} at ${os}..${oe}`).toBe(true);
        prevOs = os;
      }
    };
    expect(NFKC_CHANGED.length).toBeGreaterThan(4000);
    let n = 0;
    for (const s of NFKC_CHANGED) {
      if (n++ % 100 === 0) await new Promise(r => setImmediate(r)); // The runner hears from a long test only between its turns.
      check(s);
      for (const ctx of contexts) { check(ctx + s); check(s + ctx); }
      check(`c${s}\u0327`);
      check(`a${s}\u0301`);
    }
    // (d) Generated JSON compat vectors match TS (and native name_guard.rs checks the exact same JSON).
    expect(FILE_DATA.compat.length).toBeGreaterThan(5000);
    for (const [input, expected] of FILE_DATA.compat) expect(compatForm(input), input).toBe(expected);
  });
});

// Generated matrix across every kind of name Ozzie holds, ~40 name shapes, and 12 sentences through the real
// entry points: prepareAgentQuestion, Harness.check, and buildRewordRequest twice (for a role's name and for a note).
// Plain expectation table: kind group × shape class × place -> sent or blocked/masked (Codex review 13, #H1, #H2).
// Fixed fictional data only.
import { describe, expect, it } from "vitest";
import { acceptModelReply, buildRewordRequest, templateDraft } from "../../src/draft-request.js";
import { nov22Capture } from "../../src/fictional-sunday.js";
import { bundledSkills } from "../../src/harness/bundled-skills.js";
import { ASK_SKILL, Harness, localNames, prepareAgentQuestion, type HarnessData } from "../../src/harness/index.js";
import { HarnessSession } from "../../src/harness/session.js";
import { TsLoop } from "../../src/harness/ts-loop.js";
import { buildSundayBrief } from "../../src/sunday-brief.js";
import type { SundayCapture } from "../../src/sunday-capture.js";
import { wednesdayCapture } from "../fixtures/service-days/wednesday.js";

const rules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const skills = await bundledSkills();
const baseCapture = { ...wednesdayCapture(), plan_id: "94000001" } as SundayCapture;
const body = (c: SundayCapture, collection: string) =>
  c.reads.find(r => r.collection === collection && Array.isArray(r.body?.data) && r.body.data.length > 0)!.body!;
const labelled = (key: string) => (c: SundayCapture, name: string): SundayCapture =>
  ({ ...c, labels: { ...c.labels, [key]: name } }) as SundayCapture;

type KindGroup = "service" | "role" | "place" | "thing" | "person";
interface KindDef {
  readonly id: string;
  readonly group: KindGroup;
  readonly put: (c: SundayCapture, name: string) => SundayCapture;
  readonly otherCheck?: true;
}

const KINDS: readonly KindDef[] = [
  { id: "service", group: "service", put: c => c },
  { id: "plan-role", group: "role", put: (c, name) => JSON.parse(JSON.stringify(c).replaceAll('"Greeter"', JSON.stringify(name))) as SundayCapture },
  {
    id: "kept-role-team", group: "role", put: (c, name) => {
      const out = structuredClone(c);
      (body(out, "team_position_assignments").included as unknown[]).push({ type: "TeamPosition", id: "880001", attributes: { name } });
      return out;
    },
  },
  { id: "kept-role-other", group: "role", otherCheck: true, put: (c, name) => JSON.parse(JSON.stringify(c).replaceAll('"Greeter"', JSON.stringify(name))) as SundayCapture },
  { id: "room", group: "place", put: labelled("room:7001") },
  { id: "checkins-location", group: "place", put: labelled("checkins_location:7002") },
  { id: "workflow", group: "place", put: labelled("workflow:7003") },
  { id: "step", group: "place", put: labelled("step:7004") },
  { id: "form", group: "thing", put: labelled("form:7005") },
  { id: "signup", group: "thing", put: labelled("signup:7006") },
  { id: "checkins-event", group: "thing", put: labelled("checkins_event:7007") },
  { id: "event", group: "thing", put: labelled("event:7009") },
  { id: "group", group: "thing", put: labelled("group:7008") },
  { id: "person", group: "person", put: (c, name) => ({ ...c, names: { ...c.names, "990001": name } }) },
];

type ShapeClass =
  | "day-month"
  | "date-time"
  | "small-num"
  | "number-range"
  | "big-num"
  | "edge-sign-day"
  | "edge-sign-num"
  | "sym-sign"
  | "everyday-cap"
  | "grammar-cap"
  | "day-word"
  | "church-generic"
  | "church-edge-sign"
  | "church-sym-sign"
  | "distinctive";

interface Shape {
  readonly name: string;
  readonly cls: ShapeClass;
  /** Plain form with its sign removed, for testing sign-required shapes without their signs. */
  readonly plain?: string;
}

const SHAPES: readonly Shape[] = [
  // day-month (4)
  { name: "Sunday", cls: "day-month" },
  { name: "Wednesday", cls: "day-month" },
  { name: "November", cls: "day-month" },
  { name: "October", cls: "day-month" },
  { name: "Sundays", cls: "day-month" },
  // date-time (4)
  { name: "October 12", cls: "date-time" },
  { name: "Nov 29, 2026", cls: "date-time" },
  { name: "December 6th", cls: "date-time" },
  { name: "9:30 AM", cls: "date-time" },
  { name: "1st Sunday", cls: "date-time" },
  // number-range: every way an age group, grade or class is called by its numbers, and two dates or times (Codex review 14, #1)
  ...["35-49", "18-25", "5-6", "1-2", "0\u20131", "11 - 14", "3/4", "9/12", "5 to 6", "5 & 6", "7 11", "1-2-3", "24/7", "3:16", "K-2", "6-8 AM", "Ages 18-25", "Kids 5-6", "Class 1-2", "Grade 3-4", "Youth 11/12",
    "3/4 Room", "1st And 3rd", "Sunday 22", "Sundays 5-6", "Sunday 9:30 AM", "9:30 & 11:00 AM", "Nov 22-24",
    "9:30-11:00", "6pm-8pm", "9:30 and 11", "Mon-Fri", "1st and 3rd Sundays"].map(name => ({ name, cls: "number-range" as const })),
  // a number beside everyday words, and times written out: in any case, for every kind of name (Codex review 16, #3)
  ...["Room 22", "Room 7", "Week 2", "Kids2", "Class 2", "9:30 AM Worship", "Youth 2", "October 12-14", "6 p.m.-8 p.m.", "Noon to 2"].map(name => ({ name, cls: "number-range" as const })),
  // days joined or beside little words: a role's, room's or follow-up's in any case, and an everyday form's, group's or service's with its capitals (Codex review 16, #1, #2)
  ...["Sunday & Wednesday", "Monday-Friday", "Monday through Friday", "Sunday Morning", "Sunday AM", "May Day"].map(name => ({ name, cls: "day-word" as const })),
  // small-num (4)
  { name: "7", cls: "small-num" },
  { name: "22", cls: "small-num" },
  { name: "42", cls: "small-num" },
  { name: "11/22", cls: "small-num" },
  // big-num (3)
  { name: "101", cls: "big-num" },
  { name: "2026", cls: "big-num" },
  { name: "305", cls: "big-num" },
  // edge-sign-day (3)
  { name: "Sunday +", cls: "edge-sign-day", plain: "Sunday" },
  { name: "+ Sunday", cls: "edge-sign-day", plain: "Sunday" },
  { name: "Sunday!", cls: "edge-sign-day", plain: "Sunday" },
  // A letter no plain word has makes it one as a sign does, and typed without it the word is the day's (Codex review 15, #2).
  { name: "Sundáy", cls: "edge-sign-day", plain: "Sunday" },
  { name: "Máy", cls: "edge-sign-day", plain: "May" },
  // edge-sign-num (4)
  { name: "#42", cls: "edge-sign-num", plain: "42" },
  { name: "42+", cls: "edge-sign-num", plain: "42" },
  { name: "55+", cls: "edge-sign-num", plain: "55" },
  // (Without its sign, two parts that are no one date or time are still the name; Codex review 14, #1.)
  { name: "Sunday # 22", cls: "number-range", plain: "Sunday 22" },
  { name: "9:30 AM #2", cls: "number-range", plain: "9:30 AM 2" },
  { name: "Sunday 🎸 22", cls: "number-range", plain: "Sunday 22" },
  { name: "Sunday ★ 22", cls: "number-range", plain: "Sunday 22" },
  { name: "🎸 5-6", cls: "number-range", plain: "5-6" },
  // sym-sign (8): emoji/currency/symbol before, after, between, alone
  { name: "🎸 Sunday", cls: "sym-sign", plain: "Sunday" },
  { name: "Sunday 🎸", cls: "sym-sign", plain: "Sunday" },
  { name: "£ Sunday", cls: "sym-sign", plain: "Sunday" },
  { name: "$ 9:30 AM", cls: "sym-sign", plain: "9:30 AM" },
  { name: "9:30 ★", cls: "sym-sign", plain: "9:30" },
  { name: "❶ Sunday", cls: "sym-sign", plain: "Sunday" },
  { name: "🎸", cls: "sym-sign" },
  // everyday-cap (3): words in common-words.txt
  { name: "Hope", cls: "everyday-cap" },
  { name: "Hope Night", cls: "everyday-cap" },
  // grammar-cap (2)
  { name: "IT", cls: "grammar-cap" },
  { name: "Next Week", cls: "grammar-cap" },
  { name: "The One", cls: "grammar-cap" },
  // church-generic (2)
  { name: "Sunday Service", cls: "church-generic" },
  { name: "Youth", cls: "church-generic" },
  // church-edge-sign (2)
  { name: "Worship +", cls: "church-edge-sign", plain: "Worship" },
  { name: "Youth +", cls: "church-edge-sign", plain: "Youth" },
  // church-sym-sign (2)
  { name: "🎸 Youth", cls: "church-sym-sign", plain: "Youth" },
  { name: "Youth 🎸", cls: "church-sym-sign", plain: "Youth" },
  // distinctive (11): bare ordinals, short codes, accents, symbols on distinctive words, other scripts
  { name: "1st", cls: "distinctive" },
  { name: "SAT", cls: "distinctive" },
  { name: "C3", cls: "distinctive" },
  { name: "Copper Loft", cls: "distinctive" },
  { name: "Café Élan", cls: "distinctive" },
  { name: "Lantern ★", cls: "distinctive" },
  { name: "Copper 🎸 Loft", cls: "distinctive" },
  { name: "晨光 Youth", cls: "distinctive" },
  { name: "主日崇拜", cls: "distinctive" },
  { name: "Νεολαία", cls: "distinctive" },
  { name: "Город Света", cls: "distinctive" },
  { name: "รอบ ๒", cls: "distinctive" },
];

type Place = "q-exact" | "q-lower" | "q-plain" | "role-exact" | "role-lower" | "note-exact" | "note-lower";
/** Whether the name is allowed to be SENT as typed (true) or MUST be masked/blocked (false). */
type SentTable = Record<KindGroup, Record<ShapeClass, Record<Place, boolean>>>;

const ALL_BLOCKED: Record<Place, boolean> = { "q-exact": false, "q-lower": false, "q-plain": false, "role-exact": false, "role-lower": false, "note-exact": false, "note-lower": false };
const ALL_SENT: Record<Place, boolean> = { "q-exact": true, "q-lower": true, "q-plain": true, "role-exact": true, "role-lower": true, "note-exact": true, "note-lower": true };
const MASKED_Q_SENT_NOTE: Record<Place, boolean> = { "q-exact": false, "q-lower": false, "q-plain": false, "role-exact": true, "role-lower": true, "note-exact": true, "note-lower": true };
const MASKED_WITH_SIGN_Q_SENT_NOTE: Record<Place, boolean> = { "q-exact": false, "q-lower": false, "q-plain": true, "role-exact": true, "role-lower": true, "note-exact": true, "note-lower": true };
const ORDINARY_Q_BLOCKED_NOTE: Record<Place, boolean> = { "q-exact": true, "q-lower": true, "q-plain": true, "role-exact": false, "role-lower": false, "note-exact": false, "note-lower": false };
const SIGN_Q_BLOCKED_NOTE: Record<Place, boolean> = { "q-exact": false, "q-lower": false, "q-plain": true, "role-exact": false, "role-lower": false, "note-exact": false, "note-lower": false };
const CAPITALS_Q_BLOCKED_NOTE: Record<Place, boolean> = { "q-exact": false, "q-lower": true, "q-plain": false, "role-exact": false, "role-lower": false, "note-exact": false, "note-lower": false };

/** Plain expectation table: kind group × shape class × place -> sent (true) or masked/refused (false). */
const EXPECTED: SentTable = {
  // Roles on this plan and roles kept from another plan or team list obey one identical rule.
  // In notes, a role's own name goes in the note by design, except 3+ digits which roleUnfit replaces with [Role].
  role: {
    "day-month": ALL_SENT,
    "date-time": ALL_SENT,
    "small-num": ALL_SENT,
    "number-range": MASKED_Q_SENT_NOTE,
    "big-num": { "q-exact": false, "q-lower": false, "q-plain": false, "role-exact": false, "role-lower": false, "note-exact": true, "note-lower": true },
    "edge-sign-day": MASKED_WITH_SIGN_Q_SENT_NOTE,
    "edge-sign-num": MASKED_WITH_SIGN_Q_SENT_NOTE,
    "sym-sign": MASKED_WITH_SIGN_Q_SENT_NOTE,
    "everyday-cap": MASKED_Q_SENT_NOTE,
    "day-word": MASKED_Q_SENT_NOTE,
    "grammar-cap": { "q-exact": false, "q-lower": true, "q-plain": false, "role-exact": true, "role-lower": true, "note-exact": true, "note-lower": true },
    "church-generic": MASKED_Q_SENT_NOTE,
    "church-edge-sign": MASKED_Q_SENT_NOTE,
    "church-sym-sign": MASKED_Q_SENT_NOTE,
    "distinctive": MASKED_Q_SENT_NOTE,
  },
  // Calendar rooms, Check-Ins locations, follow-up workflows and steps all obey the exact same rule.
  place: {
    "day-month": ORDINARY_Q_BLOCKED_NOTE,
    "date-time": ORDINARY_Q_BLOCKED_NOTE,
    "small-num": ORDINARY_Q_BLOCKED_NOTE,
    "number-range": ALL_BLOCKED,
    "big-num": ALL_BLOCKED,
    "edge-sign-day": SIGN_Q_BLOCKED_NOTE,
    "edge-sign-num": SIGN_Q_BLOCKED_NOTE,
    "sym-sign": SIGN_Q_BLOCKED_NOTE,
    "everyday-cap": ALL_BLOCKED,
    "day-word": ALL_BLOCKED,
    "grammar-cap": { "q-exact": false, "q-lower": true, "q-plain": false, "role-exact": false, "role-lower": true, "note-exact": false, "note-lower": true },
    "church-generic": ALL_BLOCKED,
    "church-edge-sign": ALL_BLOCKED,
    "church-sym-sign": ALL_BLOCKED,
    "distinctive": ALL_BLOCKED,
  },
  // Forms, signups, Check-Ins events, events and groups all obey the exact same rule (with EVERY_CHURCH + COMMON_WORDS).
  thing: {
    "day-month": ORDINARY_Q_BLOCKED_NOTE,
    "date-time": ORDINARY_Q_BLOCKED_NOTE,
    "small-num": ORDINARY_Q_BLOCKED_NOTE,
    "number-range": ALL_BLOCKED,
    "big-num": ALL_BLOCKED,
    "edge-sign-day": SIGN_Q_BLOCKED_NOTE,
    "edge-sign-num": SIGN_Q_BLOCKED_NOTE,
    "sym-sign": SIGN_Q_BLOCKED_NOTE,
    "everyday-cap": { "q-exact": false, "q-lower": true, "q-plain": false, "role-exact": false, "role-lower": true, "note-exact": false, "note-lower": true },
    "day-word": CAPITALS_Q_BLOCKED_NOTE,
    // Words of a sentence count in capitals, as a room's do; words every church uses ("Youth", "Sunday Service") name nothing (settled 2026-12-26).
    "grammar-cap": { "q-exact": false, "q-lower": true, "q-plain": false, "role-exact": false, "role-lower": true, "note-exact": false, "note-lower": true },
    "church-generic": ALL_SENT,
    "church-edge-sign": SIGN_Q_BLOCKED_NOTE,
    "church-sym-sign": SIGN_Q_BLOCKED_NOTE,
    "distinctive": ALL_BLOCKED,
  },
  // Watched services (when 2+ watched): Ask matches native name_guard.rs service_named. One named only by a day, date or time may go as typed in a
  // question alone (owner, 2026-12-26 and 27); in a role's name and in a note it is a name as any other (Codex review 14, #2).
  service: {
    "day-month": ORDINARY_Q_BLOCKED_NOTE,
    "date-time": { "q-exact": false, "q-lower": true, "q-plain": false, "role-exact": false, "role-lower": false, "note-exact": false, "note-lower": false },
    "small-num": ALL_BLOCKED,
    "number-range": ALL_BLOCKED,
    "big-num": ALL_BLOCKED,
    "edge-sign-day": SIGN_Q_BLOCKED_NOTE,
    "edge-sign-num": { "q-exact": false, "q-lower": false, "q-plain": false, "role-exact": false, "role-lower": false, "note-exact": false, "note-lower": false },
    "sym-sign": SIGN_Q_BLOCKED_NOTE,
    "everyday-cap": CAPITALS_Q_BLOCKED_NOTE,
    "day-word": CAPITALS_Q_BLOCKED_NOTE,
    "grammar-cap": { "q-exact": false, "q-lower": true, "q-plain": false, "role-exact": false, "role-lower": false, "note-exact": false, "note-lower": false },
    "church-generic": { "q-exact": false, "q-lower": true, "q-plain": false, "role-exact": false, "role-lower": false, "note-exact": false, "note-lower": false },
    "church-edge-sign": { "q-exact": false, "q-lower": true, "q-plain": false, "role-exact": false, "role-lower": false, "note-exact": false, "note-lower": false },
    "church-sym-sign": ALL_BLOCKED,
    "distinctive": ALL_BLOCKED,
  },
  // Roster people: Ask prose rule (common words need capitals, lone calendar words need a neighbour, 1-char ignored); notes strict substring.
  person: {
    "day-month": ORDINARY_Q_BLOCKED_NOTE,
    "date-time": ALL_BLOCKED,
    "small-num": ALL_BLOCKED,
    "number-range": ALL_BLOCKED,
    "big-num": ALL_BLOCKED,
    "edge-sign-day": SIGN_Q_BLOCKED_NOTE,
    "edge-sign-num": ALL_BLOCKED,
    "sym-sign": SIGN_Q_BLOCKED_NOTE,
    "everyday-cap": ALL_BLOCKED,
    "day-word": ALL_BLOCKED,
    "grammar-cap": ALL_BLOCKED,
    "church-generic": ALL_BLOCKED,
    "church-edge-sign": ALL_BLOCKED,
    "church-sym-sign": ALL_BLOCKED,
    "distinctive": ALL_BLOCKED,
  },
};

/** Narrow shape-specific overrides only where an existing parity/roleUnfit/person rule depends on the exact shape (not the class). */
function expectedSent(kind: KindDef, shape: Shape, place: Place): boolean {
  const base = EXPECTED[kind.group][shape.cls][place];
  // draft-request.ts roleUnfit always replaces any role containing 3+ consecutive digits, or 7 in all, with [Role].
  if ((place === "role-exact" || place === "role-lower") && (/\d{3}/u.test(shape.name) || (shape.name.match(/\d/gu) ?? []).length >= 7)) return false;
  // Watched service parity with native name_guard.rs:
  if (kind.group === "service") {
    // "Nov", "6th", "9:30 AM" are not all in common-words.txt -> service_named catches them in lowercase too.
    if ((shape.name === "9:30 AM" || shape.name === "Sunday AM" || shape.name === "Monday-Friday" || shape.name === "1st Sunday" || shape.name === "Nov 29, 2026" || shape.name === "December 6th") && place === "q-lower") return false;
    // "Sundays", typed with its capital, is still labelled (service_named: only "Sunday" itself is never one).
    if (shape.name === "Sundays" && place === "q-exact") return false;
  }
  // Roster person: ask.ts prose rule & nameTerms (length >= 2, common single words need capitals, 2+ words match as full name).
  if (kind.group === "person") {
    if (shape.name === "Sundays" && place.startsWith("q-")) return false; // No weekday to names.ts, so a word of its own.
    if (shape.name === "7") return true; // 1 ASCII char ignored by nameTerms
    if ((shape.name === "Hope" || shape.name === "IT" || shape.name === "Youth") && place === "q-lower") return true;
    if (shape.cls === "edge-sign-day" && place === "q-lower") return false;
    if (shape.cls === "sym-sign" && shape.name.includes("9:30") && place === "q-plain") return false; // "30" is a 2-char non-common person part
    if (shape.name === "Worship +" && place === "q-plain") return false;
    if (shape.name === "Youth +" && place === "q-plain") return false;
    if (shape.name === "Youth 🎸" && place === "q-plain") return false;
    if (shape.name === "🎸 Youth" && place === "q-plain") return false;
  }
  return base;
}

function buildData(kind: KindDef, name: string): HarnessData {
  const of = (c: SundayCapture) => ({ capture: c, brief: buildSundayBrief(c, rules, c.completed_at), operations: null, rules });
  const own = kind.otherCheck ? baseCapture : kind.put(baseCapture, name);
  const other = kind.otherCheck ? kind.put(nov22Capture(), name) : nov22Capture();
  const services = kind.group === "service" ? [name, "Harvest Gathering"] : [];
  return {
    ...of(own),
    decisions: [],
    attention: null,
    granted: ["services"],
    mode: "live",
    connected: true,
    masked: localNames([of(own), of(other)], services),
    ...(kind.group === "service" ? { services: services.map(s => ({ name: s, read: true })) } : {}),
  } as HarnessData;
}

const dummyModel = async () => ({ content: '{"answer":"not-covered"}', tool_calls: [], finish: "stop" as const });
const makeTask = (question: string) => ({
  id: "00000000-0000-4000-8000-0000000000c1",
  kind: "ask" as const,
  skill_id: ASK_SKILL,
  question,
  workspace_id: "w",
  created_at: baseCapture.completed_at,
});

/** 12 sentences: 8 questions (exact, cover, start, parens, lower, upper, plain-without-sign, ordinary), 2 roles, 2 notes. */
function questionSentences(shape: Shape): { label: string; place: Place; text: string }[] {
  const n = shape.name;
  const list: { label: string; place: Place; text: string }[] = [
    { label: "q-open", place: "q-exact", text: `Is ${n} open?` },
    { label: "q-cover", place: "q-exact", text: `Who can cover ${n}?` },
    { label: "q-start", place: "q-exact", text: `${n} coverage check?` },
    { label: "q-parens", place: "q-exact", text: `Any updates on (${n})?` },
    { label: "q-lower", place: "q-lower", text: `is ${n.toLowerCase()} open?` },
    { label: "q-upper", place: "q-exact", text: `IS ${n.toUpperCase()} OPEN?` },
  ];
  if (shape.plain) list.push({ label: "q-plain", place: "q-plain", text: `Is ${shape.plain} open?` });
  return list;
}

const LABELS = /\[(?:Person \d+|Role \d+|Room \d+|Workflow \d+|Step \d+|Service \d+|Event \d+|a team member)\]/u;

describe("generated held-name matrix across all kinds, shapes and entry points (Codex review 13, #H1, #H2)", () => {
  let checks = 0;
  // (A test to each kind, so none is long on a busy Mac.)
  it.each(KINDS.map(kind => [kind.id, kind] as const))("matches the plain expectation table for a %s across every shape and sentence in Ask, Harness.check, role rewording and note rewording (Codex review 13, #H1, #H2)", async (_, kind) => {
    const failures: string[] = [];
    {
      for (const shape of SHAPES) {
        await new Promise(r => setImmediate(r)); // The runner hears from a long test only between its turns.
        const data = buildData(kind, shape.name);
        const h = new Harness({ workspace_id: "w", data, skills, runtime: new TsLoop(), model: dummyModel, macZone: "America/New_York" });

        // 1 & 2. Questions through prepareAgentQuestion AND Harness.check
        for (const q of questionSentences(shape)) {
          checks++;
          const wantSent = expectedSent(kind, shape, q.place);
          const session = new HarnessSession();
          const prep = prepareAgentQuestion(session, data, q.text);
          const actuallySent = prep.ok && !LABELS.test(prep.question);
          const checkRes = h.check(makeTask(q.text));
          const checkAllows = checkRes === null;

          if (actuallySent !== wantSent) {
            failures.push(`ASK  | ${kind.id} | ${shape.cls}:${shape.name} | ${q.label} (${q.text}) | want sent=${wantSent} got sent=${actuallySent} (${prep.ok ? prep.question : prep.refusal})`);
          }
          if (checkAllows !== wantSent) {
            failures.push(`CHK  | ${kind.id} | ${shape.cls}:${shape.name} | ${q.label} (${q.text}) | want allow=${wantSent} got ${checkRes}`);
          }
          // Invariant: if prepareAgentQuestion succeeded, Harness.check must accept the prepared question (never know fewer or reject its own masking).
          if (prep.ok) {
            const h2 = new Harness({ workspace_id: "w", data, skills, runtime: new TsLoop(), model: dummyModel, session, macZone: "America/New_York" });
            const post = h2.check(makeTask(prep.question));
            if (post !== null) {
              failures.push(`POST | ${kind.id} | ${shape.cls}:${shape.name} | ${q.label} | prepared=${prep.question} rejected by check: ${post}`);
            }
          }
        }

        // Ordinary sentence must always pass Ask cleanly (except a roster person whose digits collide with the fact sheet's own timestamps, where buildAskContext fails closed with REFUSALS.facts).
        {
          checks++;
          const ord = "What still needs a decision this Sunday?";
          const prep = prepareAgentQuestion(new HarnessSession(), data, ord);
          const factsCollision = kind.group === "person" && !prep.ok && prep.refusal.includes("prepare these facts");
          if (!factsCollision && (!prep.ok || LABELS.test(prep.question))) {
            failures.push(`ORD  | ${kind.id} | ${shape.cls}:${shape.name} | ${ord} -> ${prep.ok ? prep.question : prep.refusal}`);
          }
          const chk = h.check(makeTask(ord));
          if (chk !== null) {
            failures.push(`ORDC | ${kind.id} | ${shape.cls}:${shape.name} | ${ord} -> check=${chk}`);
          }
        }

        // 3. Role's name through buildRewordRequest (twice: as-is and lowercase), on an untimed date (Tuesday, Aug 17, 2027)
        const baseFinding = data.brief!.findings.find(f => f.position)!;
        const personId = Object.keys(data.capture!.names)[0]!;
        for (const [place, roleText] of [
          ["role-exact", `${shape.name} Host`],
          ["role-lower", `${shape.name.toLowerCase()} host`],
        ] as const) {
          checks++;
          const wantSent = expectedSent(kind, shape, place);
          const ctx = { finding: { ...baseFinding, position: { ...baseFinding.position!, name: roleText, interval: null } }, person_id: personId, sunday: "2027-08-17" };
          const draft = templateDraft(ctx, data.capture!.names, data.masked!);
          let reqSent = false;
          try {
            const req = buildRewordRequest(draft, "warmer", data.capture!.names, data.masked!);
            reqSent = draft.role.sent !== "[Role]" && req.user.includes(roleText);
          } catch {
            reqSent = false;
          }
          if (reqSent !== wantSent) {
            failures.push(`ROLE | ${kind.id} | ${shape.cls}:${shape.name} | ${place} (${roleText}) | want sent=${wantSent} got sent=${reqSent} (draft.role.sent=${draft.role.sent})`);
          }
        }

        // 4. Note body through buildRewordRequest (twice: as-is and lowercase), on an untimed date (Tuesday, Aug 17, 2027)
        const plainCtx = { finding: { ...baseFinding, position: { ...baseFinding.position!, name: "Usher", interval: null } }, person_id: personId, sunday: "2027-08-17" };
        const plainDraft = templateDraft(plainCtx, data.capture!.names, data.masked!);
        for (const [place, noteTerm] of [
          ["note-exact", shape.name],
          ["note-lower", shape.name.toLowerCase()],
        ] as const) {
          checks++;
          const wantSent = expectedSent(kind, shape, place);
          const bodyText = `Hi [Volunteer A],\n\nCould you help with ${noteTerm} soon?\n\nThank you,\n[Your name]`;
          let reqSent = false;
          try {
            const reply = acceptModelReply(bodyText, plainDraft, data.capture!.names);
            buildRewordRequest(reply, "shorter", data.capture!.names, data.masked!);
            reqSent = true;
          } catch {
            reqSent = false;
          }
          if (reqSent !== wantSent) {
            failures.push(`NOTE | ${kind.id} | ${shape.cls}:${shape.name} | ${place} (${noteTerm}) | want sent=${wantSent} got sent=${reqSent}`);
          }
        }
      }
    }

    expect(failures, `${failures.length} matrix failures:\n${failures.slice(0, 80).join("\n")}`).toEqual([]);
  });
  it("checked every kind and shape", () => {
    expect(SHAPES.length).toBeGreaterThanOrEqual(40);
    expect(checks).toBeGreaterThan(5000);
  });
});

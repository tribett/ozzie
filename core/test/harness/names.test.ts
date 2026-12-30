// Name matching in the harness's question and answer paths: one function, two modes (owner decision
// 2026-11-14, "capitalized only" by default; "strict" kept for comparison). The shared vectors in
// core/test/ask-parity.json "capitalizedCommonWords" are run natively too.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { containsNameWord, REFUSALS } from "../../src/ask.js";
import { containsName, partedNames } from "../../src/draft-request.js";
import type { AgentStepReply, ModelStep } from "../../src/harness/contract.js";
import { bundledSkills } from "../../src/harness/bundled-skills.js";
import { Harness, prepareAgentQuestion } from "../../src/harness/index.js";
import { DEFAULT_NAME_MODE, namedIn, nameOptions } from "../../src/harness/names.js";
import { serviceScope } from "../../src/harness/host.js";
import { HarnessSession } from "../../src/harness/session.js";
import { LocalNames } from "../../src/harness/tools.js";
import { TsLoop } from "../../src/harness/ts-loop.js";
import { verifyAnswer } from "../../src/harness/verify.js";
import { CALENDAR_WORDS } from "../../src/service-names.js";
import { nov22Capture, PEOPLE } from "../../src/fictional-sunday.js";
import { FRESH, harnessData } from "./fixtures.js";

interface Vectors { roster: string[]; found: string[]; notFound: string[] }
const parity = JSON.parse(readFileSync(new URL("../ask-parity.json", import.meta.url), "utf8")) as { capitalizedCommonWords: Vectors };
const vectors = parity.capitalizedCommonWords;
const roster = Object.fromEntries(vectors.roster.map((name, i) => [String(i + 1), name]));
const skills = await bundledSkills();
const withName = (id: string, name: string) => { const capture = nov22Capture(); capture.names = { ...capture.names, [id]: name }; return harnessData({ capture }); };

// The tables of names take up to a minute each, more on a busy machine.
vi.setConfig({ testTimeout: 900_000 });

describe("the two name modes", () => {
  it("default to the owner's \"capitalized only\" rule", () => {
    expect(DEFAULT_NAME_MODE).toBe("capitalized-common-words");
  });

  it("capitalized only: the shared parity vectors", () => {
    for (const text of vectors.found) expect(namedIn(text, roster), text).toBe(true);
    for (const text of vectors.notFound) expect(namedIn(text, roster), text).toBe(false);
  });

  it("strict: every whole-word match counts, in any case, as Ask's own check does today", () => {
    for (const text of vectors.found) expect(namedIn(text, roster, "strict"), text).toBe(true);
    for (const text of ["Who will cover the 9:30 service?", "It may need a closer look.", "the church rules apply", "don't worry about it"]) {
      expect(namedIn(text, roster, "strict"), text).toBe(true);
      expect(containsNameWord(text, roster), text).toBe(true);
    }
    expect(namedIn("Is anyone free?", roster, "strict")).toBe(false);
  });
});

describe("the question path", () => {
  it("leaves an ordinary word in lower case alone, and still labels the name written with a capital", () => {
    const data = withName(PEOPLE.sam, "Will Whitcombe");
    const q = prepareAgentQuestion(new HarnessSession(), data, "Who will cover Nursery this week?");
    expect(q.ok && q.question).toMatch(/^Who will cover \[Role \d+\] this week\?$/u);
    const named = prepareAgentQuestion(new HarnessSession(), data, "Can Will cover Nursery this week?");
    expect(named.ok && named.question).toMatch(/^Can \[Person \d+\] cover \[Role \d+\] this week\?$/u);
    const strict = prepareAgentQuestion(new HarnessSession(), data, "Who will cover Nursery this week?", "strict");
    expect(strict.ok && strict.question).toMatch(/^Who \[Person \d+\] cover \[Role \d+\] this week\?$/u);
  });

  it("a whole name beside a digit or a word of an unspaced script is labelled (Codex review 7, #2)", () => {
    const data = withName(PEOPLE.sam, "Will Grace");
    for (const typed of ["is will-grace2 serving?", "is will-graceさん serving?", "is 2will-grace serving?"]) {
      const q = prepareAgentQuestion(new HarnessSession(), data, typed);
      expect(q.ok && q.question, typed).toMatch(/\[Person \d+\]/u);
      expect(q.ok && q.question, typed).not.toMatch(/grace/iu);
    }
  });

  it("two parts of a longer name after a word like \"who\" are left to the one-word rules; after any other, joined otherwise, or the whole name, are labelled (Codex review 7, #6)", () => {
    const data = withName(PEOPLE.sam, "Will Cook Jr");
    const plain = prepareAgentQuestion(new HarnessSession(), data, "who will cook this week?");
    expect(plain.ok && plain.question).toBe("who will cook this week?");
    for (const typed of ["who will-cook this week?", "is will cook jr here?", "is will cook free?", "will cook is out this week"]) {
      const q = prepareAgentQuestion(new HarnessSession(), data, typed);
      expect(q.ok && q.question, typed).toMatch(/\[Person \d+\]/u);
      expect(q.ok && q.question, typed).not.toMatch(/cook/iu);
    }
  });

  it("and the gate before the loop agrees, in either mode", async () => {
    const model: ModelStep = async (): Promise<AgentStepReply> => ({ content: "{\"answer\":\"not-covered\"}", tool_calls: [], finish: "stop" });
    const make = (mode?: "strict") => new Harness({ workspace_id: "fictional", data: withName(PEOPLE.sam, "Will Whitcombe"), skills, runtime: new TsLoop(), model, now: () => FRESH,
      newId: () => "00000000-0000-4000-8000-000000000001", ...(mode ? { nameMode: mode } : {}) });
    const task = { id: "00000000-0000-4000-8000-000000000001", kind: "ask" as const, skill_id: "answer-from-what-was-read", question: "Who will be there?", workspace_id: "fictional", created_at: FRESH };
    expect(make().check(task)).toBeNull();
    expect(make("strict").check(task)).toBe("egress");
    expect(make().check({ ...task, question: "Will is out?" })).toBe("egress");
    expect(make().check({ ...task, question: "Is will whitcombe out?" })).toBe("egress");
  });
});

describe("a name whose letters are parted otherwise than recorded (Codex review 18, #1)", () => {
  // (These run long without a pause: let the runner hear from its worker between them, or it reports a timeout of its own on a busy computer.)
  beforeEach(() => new Promise<void>(done => { setTimeout(done, 1); }));
  const parted = (JSON.parse(readFileSync(new URL("../ask-parity.json", import.meta.url), "utf8")) as { partedNames: { pairs: [string, string][]; parts: [string, string][]; roster: string[]; ordinary: string[]; initials: { recorded: string[]; typed: string[]; beside: string[]; not: string[]; surname: string }[]; clock: { recorded: string[]; times: string[]; person: string[] };
    table: { given: string; surnames: string; words: string[]; little: string[]; ending: string[]; own: string[]; person: [string, string][]; asked: [string, string][]; said: [string, string][]; sentences: string[] } } }).partedNames;
  // (The only one there: the fictional roster's own Riley Thornbury fits "Rile yThornbury" too; Codex review 19, #3.)
  const alone = (name: string) => { const capture = nov22Capture(); capture.names = { [PEOPLE.sam]: name }; return harnessData({ capture }); };
  const asked = (name: string, typed: string) => { const q = prepareAgentQuestion(new HarnessSession(), alone(name), `Is ${typed} serving?`); return q.ok ? q.question : q.refusal; };

  it("is that person in full, either way round, in Ask, in the last check and in a note's wording", () => {
    expect(parted.pairs.length).toBeGreaterThanOrEqual(60);
    for (const [one, other] of parted.pairs) for (const [name, typed] of [[one, other], [other, one]] as const) {
      expect.soft(asked(name, typed), `${name} typed ${typed}`).toMatch(/^Is \[Person \d+\] serving\?$/u);
      expect.soft(namedIn(`Is ${typed} serving?`, { "1": name }), `${name} typed ${typed}`).toBe(true);
      expect.soft(containsName(`Could you help, ${typed}?`, { "1": name }), `${name} typed ${typed}`).toBe(true);
    }
  });

  it("is that person by one word of it too, at a capital, an apostrophe, a dash or a period, or beside the rest", () => {
    for (const [name, typed] of parted.parts) {
      expect.soft(asked(name, typed), `${name} typed ${typed}`).toMatch(/^Is \[Person \d+\](?:'s|\.)? serving\?$/u);
      expect.soft(containsName(`Could you help, ${typed}?`, { "1": name }), `${name} typed ${typed}`).toBe(true);
    }
    // Two everyday words are no one's name without a capital it has or the rest of it.
    for (const typed of ["will is", "will, is", "Will. Is it"]) expect(asked("Ada Willis", typed), typed).toBe(`Is ${typed} serving?`);
  });

  it("is that person by their initials however they are typed, whatever case the church recorded the rest in (Codex review 21, #1)", () => {
    for (const { recorded, typed, beside, not, surname } of parted.initials) for (const name of recorded) {
      for (const own of [...typed, ...[...typed, ...beside].map(t => `${t} ${surname}`), ...[...typed, ...beside].map(t => `${surname}, ${t}`)]) {
        expect.soft(asked(name, own), `${name} typed ${own}`).toMatch(/^Is \[Person \d+\]\.? serving\?$/u);
        expect.soft(namedIn(`Is ${own} serving?`, { "1": name }), `${name} typed ${own}`).toBe(true);
        // (A note has them in capitals: in small letters, recorded apart, "it" and "an" would be someone in every note.)
        if (own !== own.toLowerCase()) expect.soft(containsName(`Could you help, ${own}?`, { "1": name }), `${name} typed ${own}`).toBe(true);
      }
      for (const text of not) expect.soft(partedNames(text, { "1": name }, nameOptions().common), `${name}: ${text}`).toEqual([]);
    }
  });

  it("is that person by any two or three capitals recorded, whichever letters they are, apart or together, with a surname or without (Codex review 22, #1)", () => {
    const abc = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"], common = nameOptions().common, missed: string[] = [];
    for (const third of [[], ["T"]]) for (const x of abc) for (const y of abc) {
      const l = [x, y, ...third], recorded = [l.join(" "), l.join(""), `${l.join(".")}.`];
      for (const own of recorded) for (const surname of ["", " Thornbury"]) for (const typed of [...recorded, `${l.join(". ")}.`, `${l.join(".").toLowerCase()}.`]) for (const said of surname ? [typed, `${typed} Thornbury`] : [typed]) {
        const names = { "1": own + surname }, text = `Is ${said} serving?`;
        if (!containsNameWord(text, names, nameOptions()) || !namedIn(text, names) || !containsName(`Could you help, ${said}?`, names)) missed.push(`${own}${surname} typed ${said}`);
      }
    }
    expect(missed).toEqual([]);
    for (const [name, own] of [["D T Thornbury", "D T"], ["ST", "S T"], ["I.M. Thornbury", "I M"], ["AM Thornbury", "A.M."]] as const) expect(asked(name, own), own).toMatch(/^Is \[Person \d+\]\.? serving\?$/u);
    // In small letters, and after a number, they are the words and the time they were.
    for (const [name, text] of [["D T Thornbury", "Don't we need two?"], ["I T Thornbury", "Is it covered?"], ["I S Thornbury", "Is i s right?"], ["A M Thornbury", "Is 9 AM covered?"], ["P M Thornbury", "Is 6:30 P.M. covered?"], ["A M Thornbury", "Who else i am asking"]] as const) expect(partedNames(text, { "1": name }, common), text).toEqual([]);
  });

  it("\"AM\" is a time only after a number that can be an hour, and never where it is someone's (Codex review 23, #1)", () => {
    const { recorded, times, person } = parted.clock, common = nameOptions().common;
    for (const am of recorded) for (const name of [am, am.replace("A", "P")]) {
      const own = (text: string) => name === am ? text : text.replace(/\bA(?=\W*M\b)/gu, "P").replace(/\ba(?=\W*m\b)/gu, "p"), names = { "1": name };
      for (const text of person.map(own)) {
        const capture = nov22Capture(); capture.names = names;
        const q = prepareAgentQuestion(new HarnessSession(), harnessData({ capture }), text);
        expect.soft(q.ok ? q.question : q.refusal, `${name}: ${text}`).toMatch(/\[Person \d+\]/u);
        expect.soft(namedIn(text, names), `${name}: ${text}`).toBe(true);
        expect.soft(containsName(text, names), `${name}: ${text}`).toBe(true);
      }
      for (const text of times.map(own)) expect.soft(partedNames(text, names, common), `${name}: ${text}`).toEqual([]);
    }
  });

  it("two small letters typed apart are never someone's initials, however those are recorded (Codex review 23, #5)", () => {
    const abc = [..."abcdefghijklmnopqrstuvwxyz"], { common } = nameOptions(), wrong: string[] = [];
    for (const x of abc) for (const y of abc) {
      const [X, Y] = [x.toUpperCase(), y.toUpperCase()];
      // (Someone recorded by initials alone, apart, has them as a whole name: that still counts however it is typed.)
      for (const name of [X + Y, ...[X + Y, `${X}.${Y}.`, `${X} ${Y}`, `${X}. ${Y}.`].map(own => `${own} Thornbury`)]) for (const text of [`Is there ${x} ${y} team this Sunday?`, `Who is on the ${x} ${y} unit?`, `Is it plan ${x} or ${y}?`, `Is group ${x}, ${y} or both short?`, `Is there ${x} ${y}t team?`])
        if (partedNames(text, { "1": name }, common).length) wrong.push(`${name}: ${text}`);
      // Three joined, two of them typed together, neither.
      for (const own of [`${X}${Y}T`, `T${X}${Y}`]) for (const text of [`Is there ${own.slice(0, 1).toLowerCase()} ${own.slice(1).toLowerCase()} team?`, `Is there ${own.slice(0, 2).toLowerCase()} ${own.slice(2).toLowerCase()} team?`])
        if (partedNames(text, { "1": `${own} Thornbury` }, common).length) wrong.push(`${own}: ${text}`);
    }
    expect(wrong.slice(0, 8)).toEqual([]);
    for (const own of ["AB", "A.B.", "A B"]) for (const typed of ["there a b team", "the a b unit", "plan a or b"]) expect(asked(`${own} Thornbury`, typed), own).toBe(`Is ${typed} serving?`);
    // Typed with capitals, or beside the rest of the name, they are; so is a name parted at a capital into more than letters.
    for (const [name, own] of [["AB Thornbury", "A B"], ["DJT Thornbury", "DJ T"], ["AB Thornbury", "a b Thornbury"], ["LeAnn Hartwick", "le ann"], ["Angus MacDonald", "mac donald"], ["Sean OBrien", "o brien"]] as const) expect(asked(name, own), own).toMatch(/^Is \[Person \d+\] serving\?$/u);
  });

  // The whole table: every name parted at every place, however it is recorded, parted and typed, alone and beside the other name. A cell is kept in,
  // or what was typed is only what a sentence says itself (`words`, `little`, `ending`, `own`), alone, where no capital says otherwise.
  it("is that person parted at any place, by a period, a dash, an apostrophe or a space, in any case, but for what the sentence says itself (Codex reviews 25, #1, and 26, #4)", () => {
    const { given, surnames, words, little, ending, own } = parted.table, { common } = nameOptions(), wrong: string[] = [];
    const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1), sides = [[given, "Thornbury"], [surnames, "Quincy"]] as const;
    let cells = 0, sent = 0;
    for (const [names, other] of sides) for (const name of names.toLowerCase().split(" ")) for (let at = 1; at < name.length; at++) {
      const a = name.slice(0, at), b = name.slice(at), split = `${a}|${b}`;
      const apart = words.includes(split) || little.includes(split);
      for (const [r, recorded] of [cap(name), name.toUpperCase(), name, cap(a) + cap(b)].entries()) for (const gap of [".", ". ", "-", " - ", "'", "’", " "]) for (const [c, typed] of [cap(a) + gap + cap(b), (a + gap + b).toUpperCase(), a + gap + b].entries()) {
        const mixed = c === 0, small = c === 2;
        const says = /['’]/u.test(gap) ? ending.includes(split) || (small && own.includes(split))
          : r < 3 && (gap === "-" ? small && words.includes(split) : gap === "." ? false : apart && (small || (mixed && gap !== " ")));
        // (A church that records in capitals does so for the whole name: three of them beside small letters, "ABT Thornbury", are initials; review 23, #5.)
        const beside = r === 1 ? other.toUpperCase() : other, full = other === "Quincy" ? `${beside} ${recorded}` : `${recorded} ${beside}`;
        for (const said of [typed, `${other} ${typed}`, `${typed} ${other}`, `${typed}, ${other}`]) {
          const text = `Is ${said} serving?`, keep = said !== typed || !says;
          cells++;
          if (!keep) sent++;
          if (partedNames(text, { "1": full }, common).length > 0 !== keep) wrong.push(`${full} typed ${said}`);
          // (In Ask, in the last check and in a note too: every 53rd cell, so each kind of cell is among them.)
          else if (keep && cells % 53 === 0 && !(/^Is \[Person \d+\](?:'s|\.)? serving\?$/u.test(asked(full, said)) && namedIn(text, { "1": full }) && containsName(`Could you help, ${said}?`, { "1": full }))) wrong.push(`${full} asked ${said}`);
        }
      }
    }
    expect(wrong.slice(0, 20)).toEqual([]);
    expect([cells, sent]).toEqual([347_088, 1_295]);
    for (const [name, typed] of parted.table.person) {
      expect.soft(asked(name, typed), `${name} typed ${typed}`).toMatch(/^Is \[Person \d+\](?:'s|\.)? serving\?$/u);
      expect.soft(namedIn(`Is ${typed} serving?`, { "1": name }), `${name} typed ${typed}`).toBe(true);
      expect.soft(containsName(`Could you help, ${typed}?`, { "1": name }), `${name} typed ${typed}`).toBe(true);
    }
  });

  it("is that person by two initials in small letters with a dash, their possessive or the question's end after them (Codex review 27, #3)", () => {
    for (const [name, text] of parted.table.asked) {
      const q = prepareAgentQuestion(new HarnessSession(), alone(name), text);
      expect.soft(q.ok ? q.question : q.refusal, `${name}: ${text}`).toMatch(/\[Person \d+\]/u);
      expect.soft(namedIn(text, { "1": name }) && containsName(text, { "1": name }), `${name}: ${text}`).toBe(true);
    }
  });

  // Who a question is about, by id, with these people on the roster.
  const one = alone("Zavi Quill"), about = (names: Record<string, string>, text: string) => {
    const session = new HarnessSession(), q = prepareAgentQuestion(session, { ...one, capture: { ...one.capture!, names } }, text);
    return q.ok ? q.question.replace(/\[Person \d+\]/gu, l => `<${(session.target(l) as { id: string }).id}>`) : q.refusal;
  };

  it("is the one recorded exactly so, before one whose plural or possessive it could be, whichever is first on the roster (Codex review 27, #2)", () => {
    const wrong: string[] = [], is = (names: Record<string, string>, typed: string, who: string) => { const q = about(names, `Has ${typed} answered?`); if (q !== `Has ${who} answered?`) wrong.push(`${Object.values(names).join(" and ")}, typed ${typed}: ${q}`); };
    for (const base of ["Quill", "O'Quill", "Quill-Ashe", "St. Vale", "MacVale", "Quill Vale", "Vale"]) for (const given of ["Zavi", "Zavi Lee", "A"]) for (const [with_s, without] of [["1", "2"], ["2", "1"]] as const) {
      const names = { [with_s]: `${given} ${base}s`, [without]: `${given} ${base}` };
      for (const typed of [`${given} ${base}`, `${given} ${base}`.toLowerCase(), `${given}-${base}`]) for (const [end, who] of [["", without], ["'s", without], ["s", with_s], ["s'", with_s]] as const)
        is(names, typed + end, `<${who}>${end.replace(/^s/u, "")}`);
    }
    // By one name alone, where one record is exactly it, however another's would be read across a gap.
    for (const [one, other, typed] of [["Abels Quincy", "Abel Fox", "Abels"], ["Dana Rivers", "Quincy River", "Rivers"], ["Quincy Mac Vales", "Dana MacVale", "Mac Vales"], ["Mary Anns Fox", "Maryann Poe", "Mary Anns"], ["Dana O'Quills", "Quincy OQuill", "O'Quills"], ["Quincy O'Quill", "Dana OQuills", "O'Quill"]] as const)
      for (const [a, b] of [["1", "2"], ["2", "1"]] as const) is({ [a]: one, [b]: other }, typed, `<${a}>`);
    expect(wrong).toEqual([]);
  });

  it("leaves only a sentence's own short word out of a longer name beside one typed as recorded (Codex review 27, #4)", () => {
    const wrong: string[] = [], T = "[a team member]", is = (names: readonly string[], text: string, want: string) => { for (const list of [names, [...names].reverse()]) { const q = about(Object.fromEntries(list.map((n, i) => [String(i + 1), n])), text), at = q.replace(/<(\d)>/gu, (_, i) => `<${list[Number(i) - 1]!.split(" ")[0]}>`); if (at !== want) wrong.push(`${list.join(" and ")}, ${text}: ${at}`); } };
    is(["Rosemary Thornbury", "Mary Quillfeather"], "Is Rose Mary serving?", `Is ${T} serving?`); is(["Joyann Thornbury", "Ann Quillfeather"], "Is Joy Ann serving?", `Is ${T} serving?`); is(["Graceann Thornbury", "Ann Quillfeather"], "Is Grace-Ann serving?", `Is ${T} serving?`);
    is(["Rosemary Thornbury", "Mary Quillfeather"], "is rose mary's role set?", `is ${T}'s role set?`); is(["Rosemary Fox", "Maryann Quill"], "Is Rose Mary Ann on?", `Is ${T} on?`); is(["Annemarie Fox", "Ann Quill", "Marie Poe"], "Is Ann E Marie on?", `Is ${T} on?`);
    const abel = ["Isabel Quincy", "Abel Quill"]; is(abel, "Is Abel on?", "Is <Abel> on?"); is(abel, "When is Abel on?", "When is <Abel> on?"); is(abel, "WHEN IS ABEL ON?", "WHEN IS <Abel> ON?"); is(abel, "Thanks. Is Abel on?", "Thanks. Is <Abel> on?"); is(abel, "Can Is Abel serve?", `Can ${T} serve?`);
    // With the longer one's surname too, the sentence's word is still its own: both are named, as before.
    is(abel, "Is Abel Quincy on?", "Is <Abel> <Isabel> on?"); is(["Willann Quincy", "Ann Quill"], "Will Ann Quincy serve?", "Will <Ann> <Willann> serve?"); is(["Rosemary Quincy", "Mary Quill"], "Is Rose Mary Quincy on?", "Is <Rosemary> on?");
    expect(wrong).toEqual([]);
  });

  // Every name of the table parted where a piece of it is another name, that one in front, behind or inside.
  const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1), all = `${parted.table.given} ${parted.table.surnames}`.toLowerCase().split(" "), known = new Set([...all, "ann", "joy", "rose", "grace", "hope", "lee", "mary", "jo", "abel"]);
  // Short words a sentence says itself: one of them, in small letters with a space beside it, or as the sentence's own first word, stays out.
  const said = new Set("a am an and are as at be by can did do for had has he her his i in is it me my no not on or our she so the to us we will with you".split(" "));
  const near: string[][] = [["joy", "ann"], ["rose", "mary"], ["grace", "ann"], ["hope", "lee"], ["rose", "mary", "ann"], ["anna", "lee", "jo"], ["joy", "ann", "a"], ["is", "abel"], ["an", "abel"], ["will", "ann"], ["is", "ann", "is"]];
  for (const name of all) for (let at = 1; at < name.length; at++) if (known.has(name.slice(0, at)) || known.has(name.slice(at))) near.push([name.slice(0, at), name.slice(at)]);
  // (A name of three pieces, its middle one someone's: every tenth name between two letters or a syllable.)
  for (const [i, name] of all.entries()) if (i % 10 === 0) near.push([["d", "ro", "mel"][i % 3]!, name, ["t", "va", "lin"][(i / 10) % 3]!]);
  // The rest of the table: each such piece someone else's name.
  it("keeps in what is left of a longer name beside one typed as recorded, as no one's in particular (security check of review 26; Codex review 27, #4)", async () => {
    const { common } = nameOptions(), wrong: string[] = [], pieces = [...near];
    const whole = pieces.length;
    // And every name of the table at every place, whichever piece is someone else's: every forty-first cell, so each kind of cell is among them.
    for (const name of all) for (let at = 2; at < name.length - 1; at++) pieces.push([name.slice(0, at), name.slice(at)]);
    let cells = 0, left = 0, turn = 0;
    for (const [k, p] of pieces.entries()) for (const [n, inner] of p.entries()) {
      if (k < whole ? !known.has(inner) || (p.length > 2 && n !== 1) : common!.has(inner)) continue;
      if (++turn % 100 === 0) await new Promise<void>(done => { setTimeout(done, 1); });
      const every = [cap(p.join("")), p.join("").toUpperCase(), p.map(cap).join("")].flatMap(recorded => [".", ". ", "-", " - ", "'", "’", " "].flatMap(gap =>
        [p.map(cap).join(gap), p.join(gap).toUpperCase(), p.join(gap), p.map((w, i) => i === n ? cap(w) : w).join(gap)].map((typed, c) => ({ recorded, gap, typed, c }))));
      for (const { recorded, gap, typed, c } of k < whole ? every : every.filter((_, i) => (i + turn) % 41 === 0)) {
        const names = { "1": `${recorded} Thornbury`, "2": `${cap(inner)} Quillfeather` }, rest = p.filter((_, i) => i !== n);
        // Left out: what the table above sends whoever else is recorded, such a short word, and an ending after an apostrophe ("Robert's", "Ha'll").
        const text = `Who is ${typed} on with?`, behind = p.length === 2 && n === 0, own = behind && /^(?:s|t|d|m|ll|re|ve)$/u.test(p[1]!) && /['’]/u.test(gap) && c !== 1 && p[1] === typed.slice(-p[1]!.length);
        const out = own || !partedNames(text, { "1": names["1"] }, common).length || (/\s/u.test(gap) && rest.every(w => said.has(w)) && (c > 1 || (behind && gap !== " ")));
        // (An everyday word in small letters is no one by itself: "joy ann" is Joyann, with a Joy on the list.)
        const who = c === 2 && common!.has(inner) ? "<1>" : "[a team member]", q = about(names, text);
        cells++;
        if (out) { left++; if (/<1>|team member/u.test(q)) wrong.push(`${names["1"]} and ${inner}, typed ${typed}: ${q}`); } else if (q !== `Who is ${who} on with?`) wrong.push(`${names["1"]} and ${inner}, typed ${typed}: ${q}`);
        // The rest of either's name says whose it is, and all of it is hidden.
        if (!out && cells % 7 === 0) for (const [id, surname] of [["1", "Thornbury"], ["2", "Quillfeather"]] as const) { const w = about(names, `Who is ${typed} ${surname} on with?`); if (n === p.length - 1 && w !== `Who is <${id}> on with?`) wrong.push(`${names["1"]} and ${inner}, typed ${typed} ${surname}: ${w}`); }
      }
    }
    expect([wrong.length, ...wrong.filter((_, i) => i % Math.ceil(wrong.length / 60) === 0)]).toEqual([0]);
    expect([cells, left]).toEqual([7_512, 280]);
  });

  // Who a question is about, with these people and these names of one kind of place on the check, or kept in from another.
  const KINDS = ["room", "workflow", "step", "event", "group", "form", "signup", "checkins_event", "role", "kept", "service"] as const;
  const holding = (kind: typeof KINDS[number], places: readonly string[], people: readonly string[]) => {
    const names = Object.fromEntries(people.map((n, i) => [String(i + 1), n])), labels = Object.fromEntries(places.map((n, i) => [`${kind}:${7 + i}`, n]));
    return { ...one, capture: { ...one.capture!, names, labels: { ...one.capture!.labels, ...(["event", "role", "kept", "service"].includes(kind) ? {} : labels) } },
      ...(kind === "role" ? { brief: { ...one.brief!, findings: [], positions: places.map(name => ({ ...one.brief!.positions[0]!, name })) } } : kind === "service" ? { services: [...places, "Zyle Vale"].map(name => ({ name, read: true })) }
        : kind === "event" || kind === "kept" ? { masked: new LocalNames(kind === "kept" ? places : [], kind === "event" ? places.map((name, i) => ({ kind, id: `e${i}`, name })) : []) } : {}) };
  };
  const beside = (kind: typeof KINDS[number], places: readonly string[], people: readonly string[], text: string) => {
    const session = new HarnessSession(), q = prepareAgentQuestion(session, holding(kind, places, people), text);
    return q.ok ? q.question.replace(/\[Person \d+\]/gu, l => `<${(session.target(l) as { id: string }).id}>`) : q.refusal;
  };

  it("hides a person's name and a place's that lap over each other as one, no one's in particular (Codex review 28, #1)", () => {
    const wrong: string[] = [], T = "[a team member]", is = (kind: typeof KINDS[number], places: string[], people: string[], text: string, want: string) => { const q = beside(kind, places, people, text); if (q !== want) wrong.push(`${kind} ${places.join(" and ")}, ${text}: ${q}`); };
    is("room", ["Grace"], ["Graceann Thornbury"], "Is Grace Ann serving?", "Is <1> serving?"); is("room", ["Grace"], ["Graceann Thornbury", "Ann Quill"], "Is Grace Ann serving?", `Is ${T} serving?`);
    is("room", ["Grace"], ["Graceann Thornbury"], "Is Grace-Ann Thornbury serving?", "Is <1> serving?"); is("role", ["Usher"], ["Mark Usher"], "When is mark usher on?", "When is <1> on?"); is("room", ["Hall"], ["A Hall"], "Is A Hall on?", "Is <1> on?");
    is("service", ["Grace"], ["Graceann Thornbury"], "Is Grace Ann's role set?", "Is <1>'s role set?"); is("room", ["Grace Hall"], ["Annegrace Quill"], "Is Anne Grace Hall free?", `Is ${T} free?`);
    // Two places too.
    is("room", ["Copper Loft", "Loft Annex"], [], "Is Copper Loft Annex free?", `Is ${T} free?`); is("service", ["Corwen Vale", "Vale Night"], [], "Is Corwen Vale Night covered?", `Is ${T} covered?`);
    // One typed alone, beside someone's whole name of its own, or where every piece has its own label, is as it was.
    is("room", ["Grace Hall"], ["Ann Quill"], "Is Grace Hall free for Ann?", "Is [Room 1] free for <1>?"); is("room", ["Grace"], ["Grace Thornbury"], "Is Grace Thornbury serving?", "Is <1> serving?"); is("room", ["Thornbury Hall"], ["Riley Thornbury"], "Is Riley Thornbury Hall free?", "Is <1> [Room 1] free?");
    is("room", ["Grace"], ["Graceann Thornbury"], "Is Grace free on Sunday?", "Is [Room 1] free on Sunday?"); is("room", ["William"], ["Quincy Williams"], "Is William's door open?", "Is [Room 1]'s door open?"); is("room", ["Grace Ann Hall"], ["Graceann Quill", "Ann Poe"], "Is Grace Ann Hall free?", "Is [Room 1] free?");
    // One left as typed is refused by the last check, and sends a note's role as [Role] (draft-request.ts templateDraft, by this same rule).
    expect([namedIn("Is Grace Ann serving?", { "1": "Graceann Thornbury" }), containsName("Grace Ann Host", { "1": "Graceann Thornbury" })]).toEqual([true, true]);
    // A role of this plan keeps its words where a room's name runs into it by everyday words alone, never by a word of its own.
    const [youth, hosts] = [[["Sunday Worship"], "Is the Sunday Worship Leader set?"], [["Corwen Worship"], "Is the Corwen Worship Leader set?"]].map(([rooms, text]) => { const { capture, brief } = one, q = prepareAgentQuestion(new HarnessSession(), { ...one, capture: { ...capture!, labels: { "room:7": (rooms as string[])[0]! } }, brief: { ...brief!, findings: [], positions: [{ ...brief!.positions[0]!, name: "Worship Leader" }] } }, text as string); return q.ok ? q.question : q.refusal; });
    expect([youth, hosts]).toEqual(["Is the Sunday [Role 1] set?", `Is the ${T} set?`]);
    expect(wrong).toEqual([]);
  });

  // The table once more, with each kind of place whose name is a piece of a person's, or holds one, or laps over it or another place by a word more.
  it("leaves no piece of a person's name or a place's where the two lap, for each kind of place, by every gap and case (Codex review 28, #1)", async () => {
    const { common } = nameOptions(), wrong: string[] = [], count = { cells: 0, left: 0 };
    let turn = 0;
    for (const p of near) for (const [n, inner] of p.entries()) {
      if (!known.has(inner) || (p.length > 2 && n !== 1)) continue;
      if (++turn % 25 === 0) await new Promise<void>(done => { setTimeout(done, 1); });
      const every = [cap(p.join("")), p.join("").toUpperCase(), p.map(cap).join("")].flatMap(recorded => [".", ". ", "-", " - ", "'", "’", " "].flatMap(gap => [p.map(cap).join(gap), p.join(gap).toUpperCase(), p.join(gap), p.map((w, i) => i === n ? cap(w) : w).join(gap)].map((typed, c) => ({ recorded, gap, typed, c }))));
      for (const [i, { recorded, gap, typed, c }] of every.entries()) {
        // (Each cell with one kind of place, the next one by turns, so each kind has every gap and case.)
        const kind = KINDS[(i + turn * 5) % KINDS.length]!, as = (w: string) => c === 1 ? w.toUpperCase() : c === 2 ? w.toLowerCase() : w, two = p.length === 2;
        const asked = (places: string[], people: string[], said: string) => { count.cells++; return beside(kind, places, people, `Who is ${said} on with?`).replace(/^Who is | on with\?$/gu, ""); };
        // The place is a piece of the person's name; and, by turns, has a word more on its other side. No label but the person's or no one's, unless who it is was the sentence's own words or the place with them.
        const more = two && (i + turn) % 2 > 0, place = !more ? cap(inner) : n ? `${cap(inner)} Corwen` : `Corwen ${cap(inner)}`, text = !more ? typed : n ? `${typed} ${as("Corwen")}` : `${as("Corwen")} ${typed}`, rest = p.filter((_, j) => j !== n), behind = two && n === 0;
        const q = asked([place], [`${recorded} Thornbury`], text), ending = behind && /^(?:s|t|d|m|ll|re|ve)$/u.test(p[1]!) && /['’]/u.test(gap);
        // Left out: what the tables above send whoever else is recorded; and a service's word beside a name with an apostrophe in it, which that service's name isn't ("Corwen Joy'ann").
        if (ending || !partedNames(`Who is ${text} on with?`, { "1": `${recorded} Thornbury` }, common).length || (/\s/u.test(gap) && rest.every(w => said.has(w)) && (c > 1 || (behind && gap !== " "))) || (kind === "service" && more && /['’]/u.test(gap))) count.left++;
        else if (!/^(?:\[a team member\]|<1>)$/u.test(q)) wrong.push(`${kind} ${place} and ${recorded}, typed ${text}: ${q}`);
        // By turns, the other way (the person is a piece of a longer place's name), or two places with the piece in both.
        if ((i + turn) % 4 < 2) {
          const held = asked([`Corwen ${recorded} Tansley`], [`${cap(inner)} Quillfeather`], `${as("Corwen")} ${typed} ${as("Tansley")}`);
          if (!/^\[(?!a )[^\]]*\]$/u.test(held)) wrong.push(`${kind} Corwen ${recorded} Tansley and ${inner}, typed ${typed}: ${held}`);
          continue;
        }
        const both = asked([`Corwen ${cap(inner)}`, `${cap(inner)} Tansley`], [], ["Corwen", cap(inner), "Tansley"].map(as).join(gap));
        if (both !== "[a team member]") wrong.push(`${kind} Corwen ${inner} and ${inner} Tansley, by "${gap}": ${both}`);
      }
    }
    expect([wrong.length, ...wrong.filter((_, i) => i % Math.ceil(wrong.length / 40) === 0)]).toEqual([0]);
    expect(count).toEqual({ cells: 10_416, left: 313 });
  });

  it("keeps every word of a person's whole name, or of two parts of it side by side, whatever kind of place is inside it (Codex review 29, #2)", () => {
    const wrong: string[] = [], is = (kind: typeof KINDS[number], place: string, person: string, text: string, want: string) => { const q = beside(kind, [place], [person], text); if (q !== want) wrong.push(`${kind} ${place}, ${person}, ${text}: ${q}`); };
    for (const kind of KINDS) {
      for (const typed of ["June Bass", "june bass", "JUNE BASS", "Bass, June", "bass june", "June-Bass"]) is(kind, "Bass", "June Bass", `Is ${typed} serving?`, "Is <1> serving?");
      for (const typed of ["June Bass", "June Marie Bass", "Bass, June Marie"]) is(kind, "Bass", "June Marie Bass", `Is ${typed} serving?`, "Is <1> serving?");
      is(kind, "June", "June Bass", "Is June Bass serving?", "Is <1> serving?"); is(kind, "Grace", "Grace Thornbury", "Is Grace Thornbury serving?", "Is <1> serving?"); is(kind, "Usher", "Mark Usher", "When is mark usher on?", "When is <1> on?");
    }
    // One of them typed again is the place (but for a name only kept in, which is always the person's first).
    for (const kind of ["room", "workflow", "step", "event", "role", "service"] as const) for (const text of ["Is Grace Thornbury, Grace or Zavi short?", "Is Grace, Grace Thornbury short?"]) { const want = beside(kind, ["Grace"], [], text.replace("Grace Thornbury", "Zyle")).replace("Zyle", "<1>"); is(kind, "Grace", "Grace Thornbury", text, want); }
    // Apart they are two, and a month by itself is no one (the owner's rule), over a question's end too.
    is("role", "Bass", "June Bass", "Is June on bass?", "Is June on [Role 1]?"); is("role", "Bass", "June Bass", "Is anyone away in June?", "Is anyone away in June?"); is("role", "Usher", "June Usher", "Is anyone away in June? Usher is open", "Is anyone away in June? [Role 1] is open");
    // A place's name typed over a question's end is no name either (0.18.1 never read one so), but for one recorded with the sign. Over a period it is in doubt, and hidden (Codex review 30, #H1).
    for (const kind of KINDS) if (kind !== "service") { is(kind, "Worship Pianist", "June Bass", "Who is on for worship? Pianist slots too?", "Who is on for worship? Pianist slots too?"); is(kind, "Worship Pianist", "June Bass", "Who is on for worship. Pianist slots too?", beside(kind, ["Worship Pianist"], [], "Who is on for worship pianist slots too?")); is(kind, "Kids! Loft", "June Bass", "Is Kids! Loft set?", beside(kind, ["Kids! Loft"], [], "Is Kids Loft set?")); }
    expect(wrong).toEqual([]);
    // One left as typed is refused, in any order.
    for (const text of ["Is June Bass serving?", "Is bass, june serving?", "Is Bass (June) serving?", "Is bass/june serving?", "Is Marie June serving?"]) expect(namedIn(text, { "1": "June Marie Bass" }), text).toBe(true);
    for (const text of ["Is anyone away in june? will usher be open?", "Is June free?", "Is anyone away in june! grace"]) expect(namedIn(text, { "1": "June Will", "2": "June Grace" }), text).toBe(false);
  });

  it("hides a name recorded with a period in it, however its letters are cased, and refuses one left (Codex review 30, #H1)", () => {
    const wrong: string[] = [];
    for (const kind of KINDS) if (kind !== "service") for (const [name, typed] of [["Bldg. C", "bldg. C"], ["Bldg. C", "bldg. c"], ["Jr. High Loft", "jr. High Loft"], ["St. Luke Room", "st. Luke Room"], ["Rm. 4 East", "rm. 4 East"], ["Copper Bldg. Loft", "Copper bldg. Loft"], ["Worship Pianist", "the worship. Pianist"], ["Copper Loft", "copper\nLoft"]] as const) {
      const q = beside(kind, [name], [], `Is ${typed} booked?`);
      if (!new RegExp(`^Is ${typed.startsWith("the ") ? "the " : ""}\\[[A-Z][a-z]+ \\d+\\] booked\\?$`, "u").test(q)) wrong.push(`${kind} ${name}, typed ${typed}: ${q}`);
    }
    expect(wrong).toEqual([]);
  });

  // Names recorded with a period in each place one stands, and what the last check says of each as typed: none is sent (0.18.1, by the same table, hid each room, follow-up, role and person typed as recorded, whatever its letters' case).
  it("sends no name recorded with a period, for each kind of place and people, however typed, and stops one left (Codex review 30, #H1)", async () => {
    const wrong: string[] = [], PLACES = ["Bldg. C", "Bldg. Copper", "Rm. 4", "Rm. 4 East", "St. Luke Room", "St. Brennan", "Jr. High Loft", "Sr. Adults", "Copper Bldg. Loft", "Tansley St. Annex", "Copper Loft Bldg.", "Corwen Jr.", "Tansley Hall No. 2", "J. P. Tansley Room", "J.P. Tansley Room",
      "Tansley J. Room", "K. Corwen Hall", "Corwen H. Q.", "Y.M. Loft", "Dr. Corwen Wing", "Mt. Corwen", "Worship. Loft", "Copper Tansley. Loft", "Copper. Tansley. Loft", "Worship Pianist", "Copper Tansley Loft"], PEOPLE = ["J. Corwen", "Zane J. Corwen", "Zane Corwen Jr.", "J. P. Corwen", "St. Brennan Vale", "Zane St. Corwen", "Dr. Zane Corwen", "Will Corwen"];
    let cells = 0;
    for (const [kind, name] of [...KINDS.flatMap(k => PLACES.map(n => [k, n] as const)), ...PEOPLE.map(n => ["person", n] as const)]) {
      await new Promise<void>(done => { setTimeout(done, 1); });
      const words = name.split(" "), low = (w: string) => w.toLowerCase(), data = kind === "person" ? holding("room", [], [name]) : holding(kind, [name], []);
      const typings = [name, low(name), name.toUpperCase(), ...words.flatMap((_, i) => [words.map((w, j) => j === i ? w : low(w)).join(" "), words.map((w, j) => j === i ? low(w) : w).join(" ")]), name.replace(/\./gu, ""), low(name.replace(/\./gu, "")), words.join("  "), low(words.join("  ")), words.join("\n"), low(words.join("\n")), `${low(words[0]!.replace(/\.$/u, ""))}. ${words.slice(1).join(" ")}`];
      for (const typed of typings) {
        const [open, end] = [["Is ", " booked on time?"], ["Who has ", "?"], ["", " isn't ready, is it?"], ["We are done with it. ", " next, who is on?"]][cells++ % 4]!, q = prepareAgentQuestion(new HarnessSession(), data, `${open}${typed}${end}`);
        const left = (q.ok ? q.question : `REFUSED ${q.refusal}`).replace(/\[[^\]]*\]/gu, " ").toLowerCase().match(/[\p{L}\p{N}]+/gu)!.filter(w => low(name).match(/[\p{L}\p{N}]+/gu)!.includes(w));
        const code = new Harness({ workspace_id: "w", data, skills, runtime: new TsLoop(), model: () => Promise.reject(new Error("nothing is sent")) }).check({ id: "00000000-0000-4000-8000-0000000000c1", kind: "ask", skill_id: "answer-from-what-was-read", question: `${open}${typed.replace(/\s+/gu, " ")}${end}`, workspace_id: "w", created_at: "2026-11-20T12:00:00Z" });
        if (!q.ok || left.length || code !== "egress") wrong.push(`${kind} ${name}, typed ${JSON.stringify(typed)}: ${q.ok ? q.question : q.refusal}, ${code}`);
      }
    }
    expect([wrong.length, ...wrong.filter((_, i) => i % Math.ceil(wrong.length / 40) === 0)]).toEqual([0]);
    expect(cells).toBe(4_524);
  });

  // The names table again: a day, a month or an everyday word that is someone's given name or surname, with a place named for the other half of their name (each kind of place by turns).
  it("keeps both words of a name of a day, a month or an everyday word where a place is the other, in either order, by every gap (Codex review 29, #2)", async () => {
    const { common } = nameOptions(), wrong: string[] = [], count = { cells: 0, small: 0 }, everyday = [...new Set([...known, ..."will pat art bill faith chase rich long page price day worth person cook book don dawn summer hunter mason early short grant".split(" ")])].filter(w => common!.has(w) && !CALENDAR_WORDS.has(w) && w !== "bass");
    for (const [i, word] of [...CALENDAR_WORDS, ...everyday].entries()) for (const half of ["Bass", "Usher", "Choir", "Tansley"]) {
      await new Promise<void>(done => { setTimeout(done, 1); });
      for (const recorded of [`${cap(word)} ${half}`, `${half} ${cap(word)}`]) for (const flip of [false, true]) for (const gap of [" ", "  ", "-", " - ", ".", ". ", ", ", "/", " / ", ": ", " (", " & ", "_", "? ", "! "]) for (const c of [0, 1, 2]) {
        const [x, y] = flip ? [half, cap(word)] : [cap(word), half], typed = c === 1 ? `${x}${gap}${y}`.toUpperCase() : c === 2 ? `${x}${gap}${y}`.toLowerCase() : `${x}${gap}${y}`, kind = (["role", "room", "group", "service"] as const)[count.cells++ % 4]!, q = beside(kind, [half], [recorded], `Is ${typed} on with it?`).slice(3, -12);
        // Over a question's end they are two: the place, and a day or a month as typed. In small letters an everyday word after the other is the sentence's ("bass will"), but the place is never left (a group's or a service's everyday word only with a capital).
        const over = /[?!]/u.test(gap), says = CALENDAR_WORDS.has(word), small = c === 2 && !recorded.toLowerCase().startsWith(x.toLowerCase()) && (!says || common!.has(half.toLowerCase()));
        if (over || small) count.small++;
        const place = new RegExp(`(?<!\\p{L})${half}(?!\\p{L})`, "iu").test(q.replace(/\[[^\]]*\]/gu, ""));
        if (over || small ? place && !(kind !== "role" && kind !== "room" && c === 2) || (over && says && !q.toLowerCase().includes(word)) : q !== "<1>") wrong.push(`${kind} ${half} and ${recorded}, typed ${typed}: ${q}`);
        // One left as typed is refused, wherever it would be that person here.
        if (!over && !small && i % 7 === 0 && !namedIn(`Is ${typed} on with it?`, { "1": recorded })) wrong.push(`left, ${recorded} typed ${typed}`);
      }
    }
    expect([wrong.length, ...wrong.filter((_, i) => i % Math.ceil(wrong.length / 40) === 0)]).toEqual([0]);
    expect(count).toEqual({ cells: 42_480, small: 10_318 });
  });

  // Every service a question names, with two or three watched and one more name that is one of them, holds it or laps over it.
  it("is about every service it names, however they are joined and whatever other name has words of one, and about all of them where another name has the words of one (Codex reviews 29, #1, 30, #M1, #M2, and 31)", () => {
    const wrong: string[] = [], count = { cells: 0, all: 0 }, [A, B, C] = ["Harborside Worship", "Tansley Night", "Corwen Gathering"] as const, { capture, brief } = one;
    const ASKS = [["What needs a decision ", " today?"], ["Which roles are still open ", "?"], ["What needs a decision ", ", and any background checks?"], ["Are the kids teams covered ", " this week?"]] as const;
    let turn = 0;
    for (const said of [[A], [B], [A, B], [B, A], [A, B, C]]) for (const service of said) for (const [name, before, after] of (([a, b]) => [[service, "", ""], [`${service} Pianist`, "", "Pianist"], [`${b} Pianist`, "", "Pianist"], [`Copper ${a}`, "Copper", ""], [`Copper ${service} Pianist`, "Copper", "Pianist"], [b, "", ""]])(service.split(" ") as [string, string]) as [string, string, string][])
      for (const join of said.length > 1 ? [" and ", " & ", ", ", ", and ", " or ", "/", "\n", " and at ", "both"] : [" and "]) for (const at of ["", "at "]) for (const gap of before || after ? [" ", ", ", " - ", ". ", "\n", "? "] : [" "]) for (const kind of (["role", "room", "group", "event", "person", "kept"] as const).filter((_, k) => (k + turn) % 3 === 0)) {
        const words = said.map(s => s === service ? `${before && before + (gap === "? " ? " " : gap)}${s}${after && gap + after}` : s), [ask, end] = ASKS[count.cells % 4]!, text = `${ask}${at}${join === "both" ? `both ${words.join(" and ")}` : words.join(join)}${end}`, typed = [text, text.toLowerCase(), text.toUpperCase()][(turn++ + count.cells++) % 3]!;
        const session = new HarnessSession(), q = prepareAgentQuestion(session, { ...one, services: [A, B, C].slice(0, Math.max(2, said.length)).map(name => ({ name, read: true })), capture: { ...capture!, names: { "1": kind === "person" ? name : "Zavi Quill" }, labels: { ...capture!.labels, ...(kind === "room" || kind === "group" ? { [`${kind}:7`]: name } : {}) } },
          ...(kind === "role" ? { brief: { ...brief!, findings: [], positions: [{ ...brief!.positions[0]!, name }] } } : {}), ...(kind === "event" || kind === "kept" ? { masked: new LocalNames(kind === "kept" ? [name] : [], kind === "event" ? [{ kind, id: "e1", name }] : []) } : {}) }, typed);
        // Asked of the AI, about every one it names, or about all of them; answered here, about all of them.
        const scope = q.ok ? serviceScope(q.question, session) : [];
        if (!scope.length) count.all++;
        if (!q.ok && (!/background-check/u.test(q.refusal) || q.waiting)) wrong.push(`${kind} ${name}, ${typed}: ${q.refusal}`);
        else if (scope.length && !said.every(s => scope.includes(s))) wrong.push(`${kind} ${name}, ${typed}: ${q.ok ? q.question : ""} = ${scope.join()}`);
        else if (/harborside|tansley|corwen/iu.test(q.ok ? q.question : "")) wrong.push(`left: ${kind} ${name}, ${typed}: ${q.ok ? q.question : ""}`);
      }
    expect([wrong.length, ...wrong.filter((_, i) => i % Math.ceil(wrong.length / 40) === 0)]).toEqual([0]);
    expect(count).toEqual({ cells: 6_760, all: 4_962 });
  });

  it("names a service whole though a room, a Check-Ins location or a role has words another service's name shares with it (Codex review 37, #2)", () => {
    const wrong: string[] = [];
    let ran = 0;
    for (const [A, B, places] of [["North Campus 9:30 AM", "South Campus 9 AM", ["North Campus", "Campus", "North"]], ["Harbor Chapel - East", "Harbor Chapel West", ["Harbor", "Harbor Chapel", "Chapel East"]], ["Youth Night", "Night Prayer", ["Youth", "Night"]]] as const)
      for (const place of places) for (const kind of ["room", "checkins_location", "role"]) for (const read of [true, false]) for (const typed of [A, A.replace(" - ", " "), A.replace(" ", " - "), A.replace(" ", ", ")]) {
        ran++;
        const session = new HarnessSession(), q = prepareAgentQuestion(session, { ...one, services: [{ name: A, read }, { name: B, read: true }], capture: { ...one.capture!, labels: kind === "role" ? {} : { [`${kind}:7`]: place } }, brief: { ...one.brief!, findings: [], positions: kind === "role" ? [{ ...one.brief!.positions[0]!, name: place }] : [] } }, `What needs a decision at ${typed}?`);
        const right = read ? q.ok && q.question === "What needs a decision at [Service 1]?" && serviceScope(q.question, session).join() === A : !q.ok && q.refusal === REFUSALS.serviceUnread;
        if (!right) wrong.push(`${typed}, ${kind} ${place}, ${read ? "read" : "not read"}: ${q.ok ? `${q.question} = ${serviceScope(q.question, session).join()}` : q.refusal}`);
      }
    expect({ ran, wrong }).toEqual({ ran: 192, wrong: [] });
  });

  it("means the service whose own name is typed, in whatever signs, beside any other and any place (Codex review 38)", () => {
    const NAMES = ["North Campus 9 AM", "South Campus (9 AM)", "\u{1F3B8} Youth & Worship", "Youth Worship Night", "Sunday Kids Church", "Kids", "Sunday Evening [Online]", "Harbor Chapel - East", "Praise+", "Prayer Night", "\u2605", "Youth"];
    const words = (n: string) => n.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/u).filter(Boolean), wrong: string[] = [];
    let ran = 0;
    for (const A of NAMES.filter(n => words(n).length > 1)) for (const B of NAMES) for (const read of [true, false]) for (const kinds of [[], ["checkins_location"], ["role", "room"], ["role", "checkins_location"]]) for (const signs of [false, true]) {
      if (A === B || (signs && !kinds.length)) continue;
      // (A place called as the name ends, or so with its last words in brackets; Codex review 39.)
      const w = words(A), end = w.slice(1), place = !signs ? end.join(" ") : end.length > 1 ? `${end[0]!} (${end.slice(1).join(" ")})` : `(${end[0]!})`, typings = [A, w.join(" "), A.replace("&", "+"), ...w.slice(1).map((_, k) => `${w.slice(0, k + 1).join(" ")} (${w.slice(k + 1).join(" ")})`), `"${w.join(" ")}"`];
      const data = { ...one, services: [{ name: A, read }, { name: B, read: true }], capture: { ...one.capture!, labels: Object.fromEntries(kinds.filter(k => k !== "role").map(k => [`${k}:7`, place])) }, brief: { ...one.brief!, findings: [], positions: kinds.includes("role") ? [{ ...one.brief!.positions[0]!, name: place }] : [] } };
      // (With a sign right beside another's whole name, it may be both.)
      for (const typed of typings.filter(t => !t.includes("(") || !(` ${t} `.includes(`${words(B).join(" ")} (`) || t.includes(`(${words(B).join(" ")}`)) || !words(B).length)) {
        ran++;
        const session = new HarnessSession(), q = prepareAgentQuestion(session, data, `What needs a decision at ${typed}?`);
        if (read ? !q.ok || serviceScope(q.question, session).join() !== A : q.ok || q.refusal !== REFUSALS.serviceUnread) wrong.push(`${typed} beside ${B}, ${kinds.join("+")} ${place}, ${read ? "read" : "not read"}: ${q.ok ? q.question : q.refusal}`);
      }
    }
    expect({ ran, wrong }).toEqual({ ran: expect.any(Number), wrong: [] });
    expect(ran).toBeGreaterThan(3_000);
  });

  it("keeps a room typed as it is recorded a room, though a service's name, or part of it, has its words (Codex review 40, #1)", () => {
    for (const [room, midweek] of [["Chapel (West)", "Chapel (West) Midweek"], ["(Upper) Hall", "Prayer (Upper) Hall"], ["Copper Loft!", "Copper Loft Prayer"], ["(Copper Loft)", "Copper Loft"], ["Copper Loft (West)", "Copper Loft West"]] as const) {
      const session = new HarnessSession(), data = { ...one, services: [{ name: "Sunday Worship", read: true }, { name: midweek, read: true }], capture: { ...one.capture!, labels: { "room:7": room } } };
      const q = prepareAgentQuestion(session, data, `Are there any booking overlaps in ${room} today?`);
      expect(q).toMatchObject({ ok: true, question: "Are there any booking overlaps in [Room 1] today?" });
      expect(q.ok && serviceScope(q.question, session)).toEqual([]);
      // (However Check-Ins writes the same room; Codex review 41, #3.)
      for (const also of [room, room.toUpperCase(), room.toLowerCase()]) {
        const both = new HarnessSession(), as = prepareAgentQuestion(both, { ...data, capture: { ...one.capture!, labels: { "checkins_location:3": also, "room:7": room } } }, `Are there any booking overlaps in ${room} today?`);
        expect(as.ok && as.question).toMatch(/^Are there any booking overlaps in \[Room \d\] today\?$/u);
      }
      // (A Check-Ins location's words are the service's.)
      const other = new HarnessSession(), at = prepareAgentQuestion(other, { ...data, capture: { ...one.capture!, labels: { "checkins_location:7": room } } }, `What needs a decision at ${room} today?`);
      expect(at.ok && serviceScope(at.question, other)).toEqual([midweek]);
    }
  });

  // Services whose names begin alike, typed whole or shortened, with or without a capital, and a word after one over each kind of gap that makes a role's or a longer service's name of it; one of them read or not.
  const alike = () => {
    const GAPS = [": ", ". ", ", ", " - ", " – ", "\n", "; ", "/", " (", " "], out: { watched: string[]; role: string; unread: string; said: string[]; text: string; here: boolean }[] = [];
    const after = (service: string, word: string, of: string[]) => GAPS.map(gap => [`${service}${gap}${word}`, gap === " " ? [] : of] as const);
    const cases = (t: string) => [...new Set([t, t.toLowerCase(), t.toUpperCase(), ...t.split(" ").map((_, i, all) => all.map((w, j) => j === i ? w.toLowerCase() : w).join(" "))])];
    const Y = ["Youth"], YN = ["Youth Night"], W = ["Worship"], WLT = ["Worship Leader Training"], N9 = ["North Campus 9am"], BOTH = [...N9, "North Campus 11am"];
    const SETS = [
      [[...Y, ...YN], ["", "Night Host", "Youth Night Host", "Youth"], [["Youth", Y], ["Youth Night", YN], ["Youth Night's", YN], ["Youth-Night", []], ["YouthNight", YN], ...after("Youth", "Night", Y), ...after("Youth Night", "Host", YN), ...after("Youth", "Night Host", Y)]],
      [[...W, ...WLT], ["", "Worship Leader", "Leader", "Worship"], [["Worship", W], ["Worship Leader Training", WLT], ["Leader Training", WLT], ...after("Worship", "Leader", W), ...after("Worship", "Leader Training", W), ...after("Worship Leader Training", "Host", WLT)]],
      [[...N9, ...YN], ["", "Campus Host", "North Campus Host", "North Campus"], [["North Campus 9am", N9], ["North Campus", N9], ["Campus 9am", N9], ...after("North Campus", "Host", N9), ...after("North Campus 9am", "Host", N9)]],
      [BOTH, ["", "Campus Host"], [["North Campus", BOTH], ["North Campus 9am", N9], ["North Campus 11am", ["North Campus 11am"]], ...after("North Campus", "Host", BOTH)]],
    ] as const;
    let n = 0;
    for (const [names, roles, forms] of SETS) for (const role of roles) for (const [form, of] of forms) for (const typed of cases(form)) for (const beside of ["", "Choir Practice", "choir practice"]) for (const join of beside ? [" and ", ", ", "\n", " and at "] : [""]) for (const flip of beside ? [false, true] : [false])
      for (const at of ["", "at ", "at the "]) for (const [open, end] of [["What needs a decision ", " today?"], ["Which roles are still open ", "?"], ["What needs a decision ", ", and any background checks?"]] as const) for (const unread of ["", ...names, "Choir Practice"]) if (n++ % 541 === 0)
        out.push({ watched: [...names, "Choir Practice"], role, unread, said: [...of, ...(beside ? ["Choir Practice"] : [])], text: `${open}${at}${(flip ? [beside, typed] : [typed, beside]).filter(Boolean).join(join)}${end}`, here: end.includes("background") });
    return out;
  };
  // What 0.18.1 narrowed the AI's lookups to in each of those (recorded from its code): a digit with a bit for each service watched, 0 for every one, "-" where it refused; "." for a question answered here, about every one.
  const AS_0181 = "1-0124--....245-62-2....640120--....201-4641....4---02-0....22-2064-....0---6401....4--220--....020-6642....64--1--0....62020---....224-4-12....56-2020-....201264--....464-22-0....42-012--....20--56-2....6-40120-....020166--....064-6202....600120--....201-46-2....66-220-0....2012464-....245-6002....46-012--....220-4--2....664-2012....22-0245-....0---42-0....6411220-....20--56-0....64--0--2....62020---....125-56-0....460012--....20-0564-....464-2202....620124--....12--64-2....645120--....0201664-....24--5--2....6000004-....12--6411....56400000....201264--....064-62-0....64020---....020-4--2....66422012....000004--....24--42-2....640200--....20--4642....464-0202....00-2264-....024-6402....460002--....220-44-2....46--2200....40-2064-....00--46-0....6440220-....20-046--....664-0002....62-0204-....22--6400....44-2101-....12-0644-....164-4012....60020---....20--4640....64-00--0....20-256--....264-6-12....56-202--....20--46-2....64--20-2....22-1264-....264-6-12....6--2220-....220-6--2....6---20-2....40-216--....22--66-1....5600200-....00-0645-....564-0012....62020-4-....205-46-2....444000--....22026---....16--62-1....6-1220--....225-64-2....66522202....20-044--....04--40-0....46-000--....00--4640....644002-0....2202044-....044-5001....5-10004-....0-1-5451....5-4-1011....1-01145-....1-4-4-11....64-20-1-....1---6451....4-5-00-0....620124--....024-6402....46401---....12-0645-....645-22-0....62-0205-....205-64-2....64-20-1-....1--2464-....04--62-0....4000004-....000-4440....44400000....0000444-....044-4002....46-0224-....200-46-2....664-0202....22-0064-....06--42-0....64-2200-....200-64-2....64--2002....400224--....02--46-2....4600220-....22006-5-....5-5-1-11....5-111-5-....1-5-5-11....5-511-1-....1-115-5-....1-5-5-11....5-111-5-....1-5-5-11....5-511-11....1-115-5-....1-5-5-11....5-111-5-....1-1-5-51....5-511-11....1-111-5-....1-5-5-11....44001-5-....1-1-5-51....444-0011....1-111-5-....1-5-5-11....5-111-1-....1-1-5-51....5-5-1-11....5-111-5-....1-5-5-11....5-511-1-....1-115-5-....5-4-0000....5-111-5-....1-5-4400....5-511-1-....1-115-5-....1-5-5-11....5-111-5-....1-1-5-51....5-511-11....00004-5-....044-4000....4400004-....000-4440....444-0000....0000044-....045-5-11....5-111-1-....1-1-5-51....5-5-1-11....5-111-5-....1-5-5-11....76131-1-....22-3765-....765-3213....7213365-....325-7613....7653321-....3213765-....365-5-11....6213325-....325-7613....76533213....0000465-....365-7213....4400004";
  it("is about every service it may name, by any reading of it, never fewer than 0.18.1's lookups had, and refuses nothing 0.18.1 answered (Codex review 31, #M1, #M2, #M3, #M4)", () => {
    const wrong: string[] = [], cells = alike(), count = { cells: cells.length, narrowed: 0, refused: 0 };
    for (const [i, { watched, role, unread, said, text, here }] of cells.entries()) {
      const session = new HarnessSession(), was = AS_0181[i]!, q = prepareAgentQuestion(session, { ...one, services: watched.map(name => ({ name, read: name !== unread })), brief: { ...one.brief!, findings: [], positions: role ? [{ ...one.brief!.positions[0]!, name: role }] : [] } }, text);
      const scope = q.ok ? serviceScope(q.question, session) : [], bad = (why: string) => wrong.push(`${why}: ${watched.join(", ")}, role ${role}, unread ${unread}, ${JSON.stringify(text)}: ${q.ok ? q.question : q.refusal} = ${scope.join()}, was ${was}`);
      // Answered here but where the one service it names isn't read; asked of the AI wherever 0.18.1 asked it.
      if (!q.ok) { if (here ? !/background-check/u.test(q.refusal) && !(unread && text.toLowerCase().includes(unread.toLowerCase()) && !watched.some(w => w !== unread && !unread.startsWith(w) && text.toLowerCase().includes(w.toLowerCase()))) : was !== "-") bad("refused"); else if (!here) count.refused++; continue; }
      if (!scope.length) continue;
      count.narrowed++;
      if (scope.includes(unread)) bad("one not read"); else if (!said.every(s => scope.includes(s))) bad("without one it names");
      else if (was === "0" ? scope.length < watched.length : was !== "-" && watched.some((w, b) => Number(was) & (1 << b) && !scope.includes(w))) bad("fewer than 0.18.1");
    }
    expect([wrong.length, ...wrong.slice(0, 40)]).toEqual([0]);
    // (Refused only where every service it names isn't read; beside one read it is about every one: Codex review 32, #4.)
    expect(count).toEqual({ cells: 2_419, narrowed: 148, refused: 8 });
  });

  it("is no one in an ordinary question, an abbreviation or two sentences in it, whoever is on the roster (Codex reviews 25, #1, and 26, #1)", () => {
    const { given, surnames, said, sentences } = parted.table, { common } = nameOptions();
    for (const [name, text] of said) expect.soft(partedNames(text, { "1": name }, common), `${name}: ${text}`).toEqual([]);
    const each = `${given} ${surnames}`.split(" "), names = Object.fromEntries([...each, ...each.map(n => n.toUpperCase())].map((n, i) => [String(i + 1), `${n} Zyle`]));
    expect(sentences.length).toBe(300);
    for (const text of [...sentences, ...parted.ordinary]) expect.soft(partedNames(text, names, common), text).toEqual([]);
  });

  // Every question form Ask suggests or tests use, with each contraction and each short word before the name, over a roster where every other name is one
  // of the rest with one to three letters more in front or behind.
  it("is the one whose name was typed as it is recorded, never another it would make with the word beside it (Codex review 26, #1)", () => {
    const FORMS = `What's @'s role?|What’s @’s role?|Who's @ serving with?|When is @ serving?|When's @ on?|Is @ on this week?|Is @ in on Sunday?|Is @ a greeter?|We're @'s team, are we set?|We'll @ be there?|She'll ask @ on Sunday|I'd like @ to serve|They've @ on the plan, right?
Isn't @ serving?|Let's ask @ on Sunday|That's @'s spot, right?|Marcus's @ is on?|Is a @ on the plan?|Is there an @ serving?|Is anyone on in @'s place?|Is Sunday so @ can rest?|As @ said, who is on?|Who is to be @?|How many weeks in a row has @ served?`.split(/[|\n]/u);
    const FRONT = ["s", "is", "a", "as", "so", "an", "in", "on", "be", "re", "ll", "d", "ve", "t", "m"], BEHIND = ["a", "as", "is", "in", "on", "an", "so", "be", "s", "ser", "can"], cap = (w: string) => w[0]!.toUpperCase() + w.slice(1).toLowerCase(), { common } = nameOptions();
    const given = parted.table.given.split(" "), known = new Set(given.map(g => g.toLowerCase())), wrong: string[] = [];
    let asked = 0;
    for (const side of [0, 1]) for (const n of [0, 5, 9]) {
      // A hundred names and, of each, one of its longer ones: every ending in front, then behind, each beside other names over the rounds.
      const near = given.map((g, i) => side ? cap(g + BEHIND[(i + n) % BEHIND.length]!) : cap(FRONT[(i + n) % FRONT.length]! + g));
      const people = [...given.map((g, i) => [`1${i}`, g] as const), ...near.flatMap((g, i) => known.has(g.toLowerCase()) ? [] : [[`2${i}`, g] as const])];
      const capture = nov22Capture(); capture.names = Object.fromEntries(people.map(([id, g]) => [id, `${g} Thornbury`]));
      const data = harnessData({ capture });
      for (const [i, [id, g]] of people.entries()) for (const typed of common!.has(g.toLowerCase()) ? [g] : [g, g.toLowerCase()]) {
        // (A final "s" may be one's own or another's plural: which of them 0.18.1 chose is not asked here. Nor who "mark" is in small letters, a word: no one, as then.)
        if (people.some(([, o]) => o.toLowerCase() === `${g.toLowerCase()}s` || `${o.toLowerCase()}s` === g.toLowerCase())) continue;
        const session = new HarnessSession(), text = FORMS[(i + n) % FORMS.length]!.replace("@", typed), q = prepareAgentQuestion(session, data, text); asked++;
        const who = q.ok ? [...new Set([...q.question.matchAll(/\[Person \d+\]/gu)].map(l => (session.target(l[0]) as { id: string }).id))] : [];
        if (who.join() !== id) wrong.push(`${text}: ${q.ok ? q.question : q.refusal} = ${who.map(w => capture.names![w]).join(" and ")}`);
      }
    }
    expect(asked).toBeGreaterThan(2000);
    expect(wrong).toEqual([]);
    // One's whole name as recorded, though another's is the same letters otherwise parted.
    const capture = nov22Capture(); capture.names = { "1": "Anna Lee", "2": "Ann Alee" };
    for (const [typed, id] of [["Anna Lee", "1"], ["anna lee's", "1"], ["Ann Alee", "2"]] as const) {
      const session = new HarnessSession(), q = prepareAgentQuestion(session, harnessData({ capture }), `Is ${typed} on?`), who = q.ok ? q.question.match(/\[Person \d+\]/gu) ?? [] : [];
      expect.soft(who.map(l => (session.target(l) as { id: string }).id), typed).toEqual([id]);
    }
  });

  // Two people who fit what was typed are two, however each is recorded and however it was typed: never the first of them.
  it("is no one's in particular when two people fit it, in every spelling of a shared surname or first name (Codex review 19, #3)", () => {
    const SPELT: readonly (readonly string[])[] = [["OHara", "O'Hara", "O Hara", "Ohara", "O’Hara", "O-Hara"], ["MacDonald", "Mac Donald", "Mac-Donald", "Macdonald", "MACDONALD"], ["VanDyke", "Van Dyke", "Van-Dyke", "Vandyke"],
      ["DelaCruz", "Dela Cruz", "De la Cruz", "Delacruz"], ["MaryAnn", "Mary Ann", "Mary-Ann", "Maryann", "mary ann"], ["DeShawn", "De Shawn", "De'Shawn", "Deshawn"], ["AJ", "A.J.", "A J", "A. J."], ["Jean-Luc", "Jean Luc", "JeanLuc"]];
    const said = (names: Record<string, string>, typed: string) => {
      const capture = nov22Capture(); capture.names = names;
      const session = new HarnessSession(), q = prepareAgentQuestion(session, harnessData({ capture }), `Has ${typed} answered?`);
      return q.ok ? q.question.replace(/\[Person \d+\]/gu, l => `<${(session.target(l) as { id: string }).id}>`) : q.refusal;
    };
    let pairs = 0;
    for (const [n, spelt] of SPELT.entries()) for (const one of spelt) for (const other of spelt) for (const typed of spelt) {
      const [a, b] = n < 4 ? [`Dana ${one}`, `Quincy ${other}`] : [`${one} Thornbury`, `${other} Ashvale`];
      const each = [a, b].map(name => said({ "1": name }, typed));
      if (!each.every(q => q === "Has <1> answered?")) continue;
      pairs++;
      expect.soft(said({ "1": a, "2": b }, typed), `${a} and ${b}, typed ${typed}`).toBe("Has [a team member] answered?");
      // The rest of either's name says which.
      const whole = n < 4 ? `Dana ${typed}` : `${typed} Thornbury`;
      expect.soft(said({ "1": a, "2": b }, whole), `${a} and ${b}, typed ${whole}`).toBe("Has <1> answered?");
    }
    expect(pairs).toBeGreaterThan(400);
    // One whose name it is as typed, before one whose name with an "s" it could be.
    expect(said({ "1": "Quincy River", "2": "Dana Rivers" }, "Rivers")).toBe("Has <2> answered?");
  });

  it("leaves ordinary questions as typed", () => {
    const names = Object.fromEntries(parted.roster.map((name, i) => [String(9000 + i), name]));
    expect(parted.ordinary.length).toBeGreaterThanOrEqual(200);
    for (const text of parted.ordinary) expect.soft(partedNames(text, names, nameOptions().common), text).toEqual([]);
  });
});

describe("the answer path", () => {
  // Since structured answers (review 2026-11-14 section C) the model's answer is only fact ids, so no name can be in
  // it: the name rules apply to the question alone, and the answer's sentences are Ozzie's own (compose.test.ts).
  const evidence = [{ tool: "sunday.overview", source: "Planning Center Services", check_time: "2026-11-20T15:00:00Z", completeness: "complete" as const,
    payload: { fact: "f1", findings: [{ fact: "f2", kind: "needs people", tone: "needs a decision", role: "[Role 1]", time: { starts_at: "2026-06-14T09:30-04:00", ends_at: "2026-06-14T10:30-04:00" }, remaining: 1 }] } }];

  it("holds no words at all, so no name of any kind can be in it", () => {
    expect(verifyAnswer('{"answer":"facts","facts":["f2"]}', evidence).ok).toBe(true);
    for (const prose of ["No one will need to change anything.", "Will can't make it.", "The Church rules suggest a check-in.", "[Role 1] is at 2026-06-14T09:30-04:00."]) {
      expect(verifyAnswer(prose, evidence), prose).toEqual({ ok: false, code: "fidelity" });
    }
  });
});

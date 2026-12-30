// A watched service's name in a question (core/src/service-names.ts): the shared vectors native runs too
// (service-names-parity.json, name_guard.rs), where each name counts and which service it stands for, and the look-alike
// table, held to native's own. Fixed fictional names.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COMMON_WORDS } from "../src/harness/fixed.js";
import { hasSign, heldMatches, lookalikes, nameable, namedByTimeOnly, ordinaryDateOrNumber, serviceKey, serviceMatches, serviceNamed, thingMatches, thingNamed, wordRuns, type ServiceMatchOptions } from "../src/service-names.js";
import { compatForm, compatMapped } from "../src/draft-request.js";
import { containsNameWord, placeSpans } from "../src/ask.js";

const here = dirname(fileURLToPath(import.meta.url));
const parity = JSON.parse(readFileSync(join(here, "service-names-parity.json"), "utf8")) as { groups: { services: string[]; cases: { text: string; named: boolean }[] }[] };
const WEEKEND = "Weekend Service", YOUTH = "Ozzie Demo Youth Night (fictional)";
const common = { common: COMMON_WORDS };
/** Each counted place, as the text it covers and the services it stands for. */
const found = (text: string, services: readonly string[], options: ServiceMatchOptions = common) =>
  serviceMatches(text, services, options).map(m => [text.slice(m.start, m.end), m.services.join(" | ")]);

describe("the shared vectors (native runs the same file)", () => {
  for (const group of parity.groups) {
    it(`${group.services.join(" + ")}`, () => {
      for (const c of group.cases) expect(serviceNamed(c.text, group.services, common), c.text).toBe(c.named);
    });
  }
});

describe("where a watched service's name counts, and which service it is", () => {
  const two = [WEEKEND, YOUTH];
  it("a whole name takes the name's own brackets with it, in either form a role is said with its service", () => {
    expect(found("Who could cover Greeter (Weekend Service)?", two)).toEqual([["Weekend Service", WEEKEND]]);
    // Longest first: the whole name (with its closing bracket), then its parts, which Ask never takes inside it.
    expect(found(`Who could cover Greeter — ${YOUTH}?`, two)[0]).toEqual([YOUTH, YOUTH]);
    expect(found(`Who could cover Greeter — ${YOUTH}?`, two).every(([, s]) => s === YOUTH)).toBe(true);
    // Square brackets were turned into parentheses when the question was cleaned; a name written with them reads the same.
    expect(found("Is Ozzie Demo Youth Night (fictional) short?", [WEEKEND, "Ozzie Demo Youth Night [fictional]"])[0]).toEqual([YOUTH, "Ozzie Demo Youth Night [fictional]"]);
  });

  it("a part of two or more words belongs to its one service; a part two services share stands for both (unclear); never one word", () => {
    expect(found("Is Youth Night short?", two)).toEqual([["Youth Night", YOUTH]]);
    expect(found("Is Weekend short?", two)).toEqual([]);
    const campuses = ["Riverside Campus 9am", "Riverside Campus 11am"];
    expect(found("Is Riverside Campus short?", campuses)).toEqual([["Riverside Campus", "Riverside Campus 9am | Riverside Campus 11am"]]);
    expect(found("Is Riverside Campus 11am short?", campuses)[0]).toEqual(["Riverside Campus 11am", "Riverside Campus 11am"]);
    // A part that is another watched service's whole name is that service.
    expect(found("Is Youth Night short?", [YOUTH, "Youth Night"])).toEqual([["Youth Night", "Youth Night"]]);
  });

  it("a part counts only with a word that marks it out (review A, M1): never small words, numbers, AM or a lone possessive", () => {
    expect(found("Who could cover Greeter in the morning?", [WEEKEND, "Worship in the Park"])).toEqual([]);
    expect(found("Who could cover Greeter in the Park?", [WEEKEND, "Worship in the Park"])[0]).toEqual(["in the Park", "Worship in the Park"]);
    expect(found("Who could cover Greeter at 9:00 AM?", ["8:00 AM", "10:30 AM"])).toEqual([]);
    expect(found("Is the 10:00 AM Service covered?", ["9:00 AM Service", "11:00 AM Service"])).toEqual([]);
    expect(found("Is the children's area covered?", [WEEKEND, "Children's Church"])).toEqual([]);
    // A marked part shared by two services stands for both (Ask labels each).
    expect(found("who serves at the main campus this week?", ["Main Campus 9am", "Main Campus 11am"])).toEqual([["main campus", "Main Campus 9am | Main Campus 11am"]]);
  });

  it("in the strict name mode a small word never marks a part either (review A, round 2, N4)", () => {
    expect(found("Who could cover Greeter in the morning?", [WEEKEND, "Worship in the Park"], {})).toEqual([]);
    expect(found("Who could cover Greeter in the Park?", [WEEKEND, "Worship in the Park"], {})[0]).toEqual(["in the Park", "Worship in the Park"]);
  });

  it("a plural or possessive on the name's last word, and an apostrophe inside a word, still name it (review A, L1)", () => {
    expect(found("Are the Weekend Services covered?", [WEEKEND, YOUTH])[0]).toEqual(["Weekend Services", WEEKEND]);
    expect(found("Is Men's Breakfast covered?", ["Mens Breakfast", "Women's Breakfast"])).toEqual([["Men's Breakfast", "Mens Breakfast"]]);
  });

  it("a part that is a roster member's name is never read as a service (Ask passes them, ask.ts)", () => {
    const named = ["Riley Thornbury Memorial Service", WEEKEND];
    expect(found("Is Riley Thornbury free?", named)).toEqual([["Riley Thornbury", "Riley Thornbury Memorial Service"]]);
    expect(found("Is Riley Thornbury free?", named, { ...common, exclude: new Set(wordRuns("Riley Thornbury")) })).toEqual([]);
    expect(wordRuns("Mary Kate de la Cruz")).toContain("de la cruz");
  });

  it("everyday names follow the owner's capital rule, unless run together; the strict mode reads them in any case", () => {
    const ordinary = ["Sunday Morning", "Services"];
    expect(found("who is serving sunday morning?", ordinary)).toEqual([]);
    expect(found("who is serving sunday morning?", ordinary, {})).toEqual([["sunday morning", "Sunday Morning"]]);
    expect(found("Who is serving Sunday Morning?", ordinary)).toEqual([["Sunday Morning", "Sunday Morning"]]);
    expect(found("who is serving sunday-morning?", ordinary)).toEqual([["sunday-morning", "Sunday Morning"]]);
    // A weekday alone is never a service, even in the strict mode.
    expect(found("Is Sunday short?", ["Sunday", WEEKEND], {})).toEqual([]);
  });

  it("names that read the same are one service, and both are watched; with fewer than two services nothing counts", () => {
    expect(serviceKey("  Weekend   SERVICE ")).toBe(serviceKey("weekend service"));
    expect(found("Is Weekend Service short?", [WEEKEND, "weekend service"])).toEqual([["Weekend Service", WEEKEND]]);
    expect(found("Is Sunday Service short?", ["Sunday Service", "Sunday Service"])).toEqual([["Sunday Service", "Sunday Service"]]);
    expect(found("Is Weekend Service short?", [WEEKEND])).toEqual([]);
    expect(found("Is Weekend Service short?", [])).toEqual([]);
  });
});

describe("look-alike letters", () => {
  it("are read through the native check's own table, entry for entry", () => {
    const rust = readFileSync(join(here, "../native-auth/src/name_guard.rs"), "utf8");
    const body = rust.slice(rust.indexOf("fn lookalike(c: char) -> Option<char> {"), rust.indexOf("fn lookalike_fold"));
    const native = new Map<string, string>();
    for (const arm of body.matchAll(/((?:'\\u\{[0-9a-f]+\}'\s*\|?\s*)+)=>\s*'([A-Za-z])'/gu)) {
      for (const cp of arm[1]!.matchAll(/\\u\{([0-9a-f]+)\}/gu)) native.set(String.fromCodePoint(parseInt(cp[1]!, 16)), arm[2]!);
    }
    expect(native.size).toBeGreaterThan(90);
    expect(new Map([...lookalikes()].sort())).toEqual(new Map([...native].sort()));
  });
});

describe("a sign in a name beside words every church uses (Codex review 6, H2)", () => {
  it("a group's counts only with its sign; without one it names nothing by itself", () => {
    const youth = thingNamed("group:1", "🎸 Youth", new Set())!;
    expect(youth).toMatchObject({ sign: true });
    for (const typed of ["Is 🎸 Youth full?", "is 🎸youth full?"]) expect(thingMatches(typed, [youth]), typed).toHaveLength(1);
    for (const typed of ["How is Youth going?", "is youth full?"]) expect(thingMatches(typed, [youth]), typed).toEqual([]);
    expect(thingNamed("group:2", "Youth", new Set())).toBeNull();
  });
});

describe("a name with a sign in it beside the same words without one (Codex review 7, #1)", () => {
  it("is the one whose sign is typed there; typed without it, the other", () => {
    const two = ["Youth Night", "Youth 🎸 Night"];
    expect(found("What still needs a decision at Youth 🎸 Night?", two)).toEqual([["Youth 🎸 Night", "Youth 🎸 Night"]]);
    expect(found("is youth 🎸 nights covered", two)).toEqual([["youth 🎸 nights", "Youth 🎸 Night"]]);
    expect(found("What still needs a decision at Youth Night?", two)).toEqual([["Youth Night", "Youth Night"]]);
    expect(found("Is Youth - Night covered?", two)).toEqual([["Youth - Night", "Youth Night"]]);
    expect(found("Is Y o u t h Night covered?", two)).toEqual([["Y o u t h Night", "Youth Night"]]);
    // A role, room or thing named so, the same (heldMatches).
    const roles = ["Greeter Lead", "Greeter 🎸 Lead"], names = (typed: string) => heldMatches(typed, roles).map(m => [typed.slice(m.start, m.end), m.name]);
    expect(names("Who could cover Greeter🎸Lead?")).toEqual([["Greeter🎸Lead", "Greeter 🎸 Lead"]]);
    expect(names("Who could cover Greeter-Lead?")).toEqual([["Greeter-Lead", "Greeter Lead"]]);
  });
});

describe("a name with a sign in it, \"&\", \"+\" or \"and\" in it (Codex review 7, #3)", () => {
  it("is found with either, for a service and for a thing", () => {
    for (const name of ["🎸 Saturday & Sunday", "🎸 Saturday + Sunday", "🎸 Saturday and Sunday"]) {
      for (const typed of ["Is 🎸 Saturday and Sunday covered?", "Is 🎸 Saturday & Sunday covered?", "is 🎸 saturday+sunday covered"]) {
        expect(found(typed, [name, "Lantern Night"])[0], `${typed} / ${name}`).toEqual([typed.slice(typed.indexOf("🎸"), typed.lastIndexOf("day") + 3), name]);
      }
    }
    // Without its sign, two days joined are a name too, as one without a sign is; one day alone is not (Codex review 15, #1).
    expect(found("Is Saturday and Sunday covered?", ["🎸 Saturday & Sunday", "Lantern Night"])).toEqual([["Saturday and Sunday", "🎸 Saturday & Sunday"]]);
    expect(found("Is Sunday covered?", ["🎸 Sunday", "Lantern Night"])).toEqual([]);
    const signup = thingNamed("signup:1", "🎸 Youth & Family", new Set())!;
    for (const typed of ["How many signed up for 🎸 Youth and Family?", "How many signed up for 🎸 Youth & Family?"]) expect(thingMatches(typed, [signup]), typed).toHaveLength(1);
    expect(thingMatches("How many signed up for Youth and Family?", [signup])).toEqual([]);
    expect(thingMatches("How many signed up for 🎸 Youth & Family?", [thingNamed("signup:2", "🎸 Youth and Family", new Set())!])).toHaveLength(1);
  });
});

describe("a currency sign, or another symbol, is a sign (Codex review 7, #4)", () => {
  it("in a name, alone or beside a day", () => {
    for (const name of ["£ Sunday", "€ Sunday", "$ Sunday", "£", "\u02e5 Choir"]) expect(hasSign(name), name).toBe(true);
    for (const name of ["Sunday", "2 + 2", "Weekend Service"]) expect(hasSign(name), name).toBe(false);
    expect(found("Is £ Sunday covered?", ["£ Sunday", "Lantern Night"])).toEqual([["£ Sunday", "£ Sunday"]]);
    expect(found("Is Sunday covered?", ["£ Sunday", "Lantern Night"])).toEqual([]);
    expect(found("Is £ covered?", ["£", "Lantern Night"])).toEqual([["£", "£"]]);
    expect(heldMatches("Who leads the ₹ Sunday?", ["₹ Sunday"])).toHaveLength(1);
  });
});

describe("a digit or unspaced script ends a word (Codex review 8, #1)", () => {
  it("finds service names, parts, rooms and things beside digits or kana, and never splits a trailing digit", () => {
    const two = ["Lantern Night", "Weekend Service"];
    for (const typed of ["Who is serving at Lantern Night2?", "Who is serving at 2Lantern Night?", "Who is serving at Lantern Nightさん?", "Who is serving at さんLantern Night?",
      "Is Weekend Service2 covered?", "Is 2Weekend Service covered?", "Is Weekend Serviceさん covered?", "Is LanternNight2 covered?"]) {
      expect(found(typed, two), typed).toHaveLength(1);
    }
    // Lowercase everyday service beside a digit still follows the capitalized-only rule.
    expect(found("is weekend service2 covered?", two)).toEqual([]);
    // A partial service name beside a digit or kana.
    expect(found("Who is serving at Youth Night2?", [WEEKEND, YOUTH])).toEqual([["Youth Night", YOUTH]]);
    expect(found("Who is serving at 2Youth Night?", [WEEKEND, YOUTH])).toEqual([["Youth Night", YOUTH]]);
    expect(found("Who is serving at Youth Nightさん?", [WEEKEND, YOUTH])).toEqual([["Youth Night", YOUTH]]);
    // A name ending in a digit must not match a longer number.
    const numbered = ["Service 2", "Lantern Night"];
    expect(found("Is Service 21 covered?", numbered)).toEqual([]);
    expect(found("Is Service 2 covered?", numbered)).toEqual([["Service 2", "Service 2"]]);
    expect(found("Is 1Service 2 covered?", numbered)).toEqual([["Service 2", "Service 2"]]);
    expect(found("Is Service 2さん covered?", numbered)).toEqual([["Service 2", "Service 2"]]);
    // Sibling: rooms, roles and things via heldMatches / thingMatches.
    expect(heldMatches("Is Lantern Night2 free?", ["Lantern Night"]).map(m => m.name)).toEqual(["Lantern Night"]);
    expect(heldMatches("Is 2Lantern Night free?", ["Lantern Night"]).map(m => m.name)).toEqual(["Lantern Night"]);
    expect(heldMatches("Is Room 21 free?", ["Room 2"])).toEqual([]);
    expect(heldMatches("Is Room 2さん free?", ["Room 2"]).map(m => m.name)).toEqual(["Room 2"]);
    const group = thingNamed("group:1", "Lantern Night", COMMON_WORDS)!;
    expect(thingMatches("Is Lantern Night2 full?", [group]).map(m => m.name)).toEqual(["Lantern Night"]);
    expect(thingMatches("Is 2Lantern Night full?", [group]).map(m => m.name)).toEqual(["Lantern Night"]);
  });
});

describe("mixed conjunctions on names with and without a sign (Codex review 8, #2)", () => {
  it("treats &, + and and as the same joining token independently on both sides", () => {
    const signed = ["🎸 Saturday & Sunday & Monday", "Lantern Night"];
    for (const typed of [
      "is 🎸 saturday and sunday & monday covered?",
      "is 🎸 saturday & sunday and monday covered?",
      "is 🎸 saturday + sunday and monday covered?",
      "is 🎸 saturday and sunday + monday covered?",
      "is 🎸 saturday+sunday&monday covered?",
      "is 🎸 saturday sunday & monday covered?",
    ]) {
      expect(found(typed, signed), typed).toHaveLength(1);
    }
    expect(found("is 🎸 saturday and sunday or monday covered?", signed)).toEqual([]);
    // Without its sign, days joined are a name too (Codex review 15, #1).
    expect(found("Is Saturday and Sunday & Monday covered?", signed)[0]).toEqual(["Saturday and Sunday & Monday", signed[0]]);
    // Sibling: unsigned service and thing with multiple conjunctions.
    const unsigned = ["Harbor & Meadow & Grove", "Lantern Night"];
    for (const typed of ["is harbor and meadow & grove covered?", "is harbor & meadow + grove covered?", "is harbor + meadow and grove covered?"]) {
      expect(found(typed, unsigned)[0], typed).toEqual([typed.slice(3, -9), "Harbor & Meadow & Grove"]);
    }
    const everydayTwo = ["Praise & Worship & Prayer", "Lantern Night"];
    expect(found("Is Praise and Worship & Prayer covered?", everydayTwo)[0]).toEqual(["Praise and Worship & Prayer", "Praise & Worship & Prayer"]);
    expect(found("is praise and worship & prayer covered?", everydayTwo)).toEqual([]);
    const thing = thingNamed("signup:1", "🎸 Youth & Family & Friends", COMMON_WORDS)!;
    const hit = thingMatches("How many for 🎸 youth and family & friends?", [thing])[0];
    expect(hit && "How many for 🎸 youth and family & friends?".slice(hit.start, hit.end)).toBe("🎸 youth and family & friends");
    expect(heldMatches("Is Copper and Loft + Annex free?", ["Copper & Loft & Annex"])).toHaveLength(1);
  });
});

describe("exact spelling wins on the same span (Codex review 8, #5)", () => {
  it("picks the exact typed spelling over watch order for signed and unsigned services and things", () => {
    const signed = ["🎸 Youth & Family", "🎸 Youth and Family"];
    expect(found("What still needs a decision at 🎸 Youth and Family?", signed)[0]).toEqual(["🎸 Youth and Family", "🎸 Youth and Family"]);
    expect(found("What still needs a decision at 🎸 Youth and Family?", signed).filter(([s]) => s === "🎸 Youth and Family")).toEqual([["🎸 Youth and Family", "🎸 Youth and Family"]]);
    expect(found("is 🎸 youth and family covered?", signed)).toEqual([["🎸 youth and family", "🎸 Youth and Family"]]);
    expect(found("What still needs a decision at 🎸 Youth & Family?", signed)[0]).toEqual(["🎸 Youth & Family", "🎸 Youth & Family"]);
    expect(found("What still needs a decision at 🎸 Youth & Family?", signed).filter(([s]) => s === "🎸 Youth & Family")).toEqual([["🎸 Youth & Family", "🎸 Youth & Family"]]);
    // Sibling: unsigned services differing only in conjunction spelling.
    const plain = ["Youth & Family", "Youth and Family"];
    expect(found("Is Youth and Family covered?", plain)).toEqual([["Youth and Family", "Youth and Family"]]);
    expect(found("Is Youth & Family covered?", plain)).toEqual([["Youth & Family", "Youth & Family"]]);
    // Sibling: things and held names differing only in conjunction spelling.
    const t1 = thingNamed("signup:1", "🎸 Youth & Family", COMMON_WORDS)!;
    const t2 = thingNamed("signup:2", "🎸 Youth and Family", COMMON_WORDS)!;
    expect(thingMatches("How many signed up for 🎸 Youth and Family?", [t1, t2]).map(m => m.name)).toEqual(["🎸 Youth and Family"]);
    expect(thingMatches("How many signed up for 🎸 Youth & Family?", [t1, t2]).map(m => m.name)).toEqual(["🎸 Youth & Family"]);
    const u1 = thingNamed("signup:3", "Copper & Loft", COMMON_WORDS)!;
    const u2 = thingNamed("signup:4", "Copper and Loft", COMMON_WORDS)!;
    expect(thingMatches("Is Copper and Loft full?", [u1, u2]).map(m => m.name)).toEqual(["Copper and Loft"]);
    expect(heldMatches("Is Copper and Loft free?", ["Copper & Loft", "Copper and Loft"]).map(m => m.name)).toEqual(["Copper and Loft"]);
  });
});

describe("consecutive joiners, literal and, and parts beside a joiner (Codex review 9, H1)", () => {
  it("matches consecutive and mixed joiners in names and questions, literal and at edges or alone, and parts touching a joiner", () => {
    // Exact service names with consecutive joiners (Codex review 9, H1).
    const fiftyFive = ["55+ and Up", "Weekend Worship"];
    for (const typed of ["Who is serving at 55+ and Up?", "Who is serving at 55+ & Up?", "Who is serving at 55 && Up?", "Who is serving at 55 and Up?"]) {
      expect(found(typed, fiftyFive)[0], typed).toEqual([typed.slice(18, -1), "55+ and Up"]);
    }
    const doubled = ["Lantern && Harbor", "Cup && Service"];
    for (const typed of ["Is Lantern && Harbor covered?", "Is Lantern &&& Harbor covered?", "Is Lantern +& Harbor covered?",
      "Is Lantern & and Harbor covered?", "Is Lantern andand Harbor covered?", "Is Lantern and Harbor covered?"]) {
      expect(found(typed, doubled)[0], typed).toEqual([typed.slice(3, -9), "Lantern && Harbor"]);
    }
    expect(found("Is Cup && Service covered?", doubled)[0]).toEqual(["Cup && Service", "Cup && Service"]);
    expect(found("Is Cup &&& Service covered?", doubled)[0]).toEqual(["Cup &&& Service", "Cup && Service"]);
    // Literal "and" at the start, end, or alone.
    for (const [name, q, span, opts] of [
      ["And Beyond", "Who is serving at And Beyond?", "And Beyond", common],
      ["And Beyond", "is and beyond covered?", "and beyond", {}],
      ["Come And", "Who is serving at Come And?", "Come And", common],
      ["Come And", "is come and covered?", "come and", {}],
      ["And Can It Be", "Is And Can It Be covered?", "And Can It Be", common],
      ["And", "Is And covered?", "And", common],
      ["And & Beyond", "Is And & Beyond covered?", "And & Beyond", common],
      ["Come & And", "Is Come & And covered?", "Come & And", common],
      ["And & And", "Is And and And covered?", "And and And", common],
      ["Night && And", "and Night &&& And and the team", "Night &&& And", common],
      ["O'Brien And Prayer", "is O'BrienAndPrayer covered", "O'BrienAndPrayer", common],
      ["Cup & and Well-Being", "what about Cup&andWell-Being", "Cup&andWell-Being", common],
    ] as const) {
      expect(found(q, [name, "Weekend Service"], opts)[0], `${name}: ${q}`).toEqual([span, name]);
    }
    // Everyday-word names with literal "and" stay ordinary prose in lowercase under the capitalized-only rule.
    expect(found("is and beyond covered?", ["And Beyond", "Weekend Service"])).toEqual([]);
    expect(found("is come and covered?", ["Come And", "Weekend Service"])).toEqual([]);
    expect(found("is and covered?", ["And", "Weekend Service"])).toEqual([]);
    expect(found("is and covered?", ["And", "Weekend Service"], {})).toEqual([["and", "And"]]);
    // A part of a name written against its joining mark isn't stuck to the word on its other side.
    expect(found("Is Riverside Campus covered?", ["Kids+Riverside Campus", "Weekend Service"])).toEqual([["Riverside Campus", "Kids+Riverside Campus"]]);
    expect(found("Is Live-£ Kids covered?", ["2&Live-£ Kids", "Weekend Service"])).toEqual([["Live-£ Kids", "2&Live-£ Kids"]]);
    // Siblings: heldMatches and thingMatches.
    for (const [q, name] of [
      ["Is 55+ and Up free?", "55+ and Up"],
      ["Is Lantern && Harbor free?", "Lantern && Harbor"],
      ["Is Lantern & and Harbor free?", "Lantern & Harbor"],
      ["Is Lantern &&& Harbor free?", "Lantern && Harbor"],
      ["Is And Beyond free?", "And Beyond"],
      ["Is Come And free?", "Come And"],
      ["Is And free?", "And"],
    ] as const) {
      expect(heldMatches(q, [name]).map(m => m.name), `${name}: ${q}`).toEqual([name]);
    }
    expect(heldMatches("is and free?", ["And"])).toEqual([]);
    for (const [q, name] of [
      ["Is Lantern && Harbor full?", "Lantern && Harbor"],
      ["Is And Beyond full?", "And Beyond"],
      ["Is Come And full?", "Come And"],
      ["Is 🎸 55+ and Up full?", "🎸 55+ and Up"],
    ] as const) {
      const thing = thingNamed("group:1", name, COMMON_WORDS)!;
      expect(thingMatches(q, [thing]).map(m => m.name), `${name}: ${q}`).toEqual([name]);
    }
  });
});

describe("visibly distinct service names keep distinct keys and exact spelling wins (Codex review 9, M1)", () => {
  it("keeps compact and spaced service names distinct and ranks the exact spelling first", () => {
    expect(serviceKey("Service2")).not.toBe(serviceKey("Service 2"));
    expect(serviceKey("C3")).not.toBe(serviceKey("C-3"));
    expect(serviceKey("C-3")).not.toBe(serviceKey("C 3"));
    expect(serviceKey("Youth Night")).not.toBe(serviceKey("Youth-Night"));
    expect(serviceKey("🎸 Youth")).not.toBe(serviceKey("🎸Youth"));
    expect(serviceKey("Lantern & Harbor")).not.toBe(serviceKey("Lantern && Harbor"));
    expect(serviceKey("  Weekend   SERVICE ")).toBe(serviceKey("weekend service"));
    expect(serviceKey("Sunday Service")).toBe(serviceKey("SUNDAY SERVICE"));
    const pair = ["Service2", "Service 2"];
    expect(found("What still needs a decision at Service 2?", pair)).toEqual([["Service 2", "Service 2"]]);
    expect(found("What still needs a decision at Service2?", pair)).toEqual([["Service2", "Service2"]]);
    expect(found("Is Service 2's team ready?", pair)[0]).toEqual(["Service 2's", "Service 2"]);
    expect(found("Is Service2's team ready?", pair)[0]).toEqual(["Service2's", "Service2"]);
    // Siblings: heldMatches and thingMatches pick the exact compact vs spaced spelling.
    expect(heldMatches("Is Room 2 free?", ["Room2", "Room 2"]).map(m => m.name)).toEqual(["Room 2"]);
    expect(heldMatches("Is Room2 free?", ["Room2", "Room 2"]).map(m => m.name)).toEqual(["Room2"]);
    const t1 = thingNamed("group:1", "Studio2", COMMON_WORDS)!, t2 = thingNamed("group:2", "Studio 2", COMMON_WORDS)!;
    expect(thingMatches("Is Studio 2 full?", [t1, t2]).map(m => m.name)).toEqual(["Studio 2"]);
    expect(thingMatches("Is Studio2 full?", [t1, t2]).map(m => m.name)).toEqual(["Studio2"]);
  });
});

describe("splitting letters from digits is not spelled out (Codex review 9, M2)", () => {
  it("finds a name with a number in any case, its letters and digits together or apart (Codex review 16, #3)", () => {
    const pair = ["Service2", "Weekend Service"];
    expect(found("We have 2 services a week, are both covered?", pair)).toEqual([]);
    expect(found("is service 2 covered?", pair)).toEqual([["service 2", "Service2"]]);
    expect(found("Is Service 2 covered?", pair)).toEqual([["Service 2", "Service2"]]);
    expect(found("is service2 covered?", pair)).toEqual([["service2", "Service2"]]);
    expect(found("is s e r v i c e 2 covered?", pair)).toEqual([["s e r v i c e 2", "Service2"]]);
    // Siblings: held ordinary name and everyday thing.
    expect(heldMatches("Are we ready for day 2 of camp?", ["Day2"]).map(m => m.name)).toEqual(["Day2"]);
    expect(heldMatches("Are we ready for 2 days of camp, or day 21?", ["Day2"])).toEqual([]);
    expect(heldMatches("Are we ready for Day 2 of camp?", ["Day2"]).map(m => m.name)).toEqual(["Day2"]);
    expect(heldMatches("Are we ready for d a y 2 of camp?", ["Day2"]).map(m => m.name)).toEqual(["Day2"]);
    expect(heldMatches("are we ready for day2 of camp?", ["Day2"]).map(m => m.name)).toEqual(["Day2"]);
    const table = thingNamed("group:1", "Table2", COMMON_WORDS)!;
    expect(thingMatches("We need table 2 chairs", [table]).map(m => m.name)).toEqual(["Table2"]);
    expect(thingMatches("We need a table and 2 chairs", [table])).toEqual([]);
    expect(thingMatches("We need Table 2 chairs", [table]).map(m => m.name)).toEqual(["Table2"]);
  });
});

describe("trailing digit boundary holds with an unspaced script (Codex review 9, L1)", () => {
  it("does not match a mixed-script name ending or starting in a digit inside a longer number", () => {
    const services = ["主日 2", "2 主日", "Lantern Night"];
    expect(found("Is 主日 21 covered?", services)).toEqual([]);
    expect(found("Is 主日 2 covered?", services)).toEqual([["主日 2", "主日 2"]]);
    expect(found("Is 主日 2さん covered?", services)).toEqual([["主日 2", "主日 2"]]);
    expect(found("Is 12 主日 covered?", services)).toEqual([]);
    expect(found("Is 2 主日 covered?", services)).toEqual([["2 主日", "2 主日"]]);
    // Siblings: heldMatches and thingMatches.
    expect(heldMatches("Is 主日 21 free?", ["主日 2"])).toEqual([]);
    expect(heldMatches("Is 主日 2 free?", ["主日 2"]).map(m => m.name)).toEqual(["主日 2"]);
    const thing = thingNamed("group:1", "主日 2", COMMON_WORDS)!;
    expect(thingMatches("Is 主日 21 full?", [thing])).toEqual([]);
    expect(thingMatches("Is 主日 2 full?", [thing]).map(m => m.name)).toEqual(["主日 2"]);
  });
});

describe("unified normal form for NFKC characters (Codex review 10, #H1, #H2)", () => {
  it("matches compatibility symbols, superscripts, fractions, Roman numerals, ligatures and full-width chars typed as in the name or plainly (Codex review 10, #H1, #H2)", () => {
    const cases: readonly (readonly [name: string, typed: readonly string[]])[] = [
      ["YTH™", ["YTH™", "YTH TM", "YTHTM", "yth tm", "ythtm"]],
      ["™YTH", ["™YTH", "TM YTH", "TMYTH"]],
      ["YTH™Night", ["YTH™Night", "YTH TM Night", "YTHTMNight", "YTHTM Night"]],
      ["YTH℠", ["YTH℠", "YTH SM", "YTHSM"]],
      ["Kids²", ["Kids²", "Kids2", "Kids 2", "kids²", "kids2"]],
      ["²Kids", ["²Kids", "2Kids", "2 Kids"]],
      ["Kids²Night", ["Kids²Night", "Kids2Night", "Kids 2 Night"]],
      ["Kids₂", ["Kids₂", "Kids2", "Kids 2"]],
      ["½ Hour", ["½ Hour", "1/2 Hour", "1/2Hour"]],
      ["Lantern ½", ["Lantern ½", "Lantern 1/2", "Lantern1/2"]],
      ["① Youth", ["① Youth", "1 Youth", "1Youth"]],
      ["Youth①", ["Youth①", "Youth1", "Youth 1"]],
      ["Ⅳ Worship", ["Ⅳ Worship", "IV Worship", "IVWorship"]],
      ["WorshipⅣ", ["WorshipⅣ", "Worship IV", "WorshipIV"]],
      ["WorshipⅣNight", ["WorshipⅣNight", "Worship IV Night", "WorshipIVNight"]],
      ["ﬁre Night", ["ﬁre Night", "fire Night", "Fire Night"]],
      ["Proﬁle", ["Proﬁle", "Profile"]],
      ["Wiﬁ", ["Wiﬁ", "Wifi"]],
      ["5㎏", ["5㎏", "5 kg", "5kg"]],
      ["㎏ Youth", ["㎏ Youth", "kg Youth", "kgYouth"]],
      ["Youth 5㎏", ["Youth 5㎏", "Youth 5 kg", "Youth 5kg"]],
      ["20℃", ["20℃", "20 °C", "20 C", "20C"]],
      ["℃ Youth", ["℃ Youth", "°C Youth", "C Youth"]],
      ["Harbor ℃", ["Harbor ℃", "Harbor °C", "Harbor C"]],
      ["Lantern…", ["Lantern…", "Lantern...", "Lantern"]],
      ["…Lantern", ["…Lantern", "...Lantern", "Lantern"]],
      ["Lantern…Night", ["Lantern…Night", "Lantern...Night", "Lantern Night"]],
      ["ＹＴＨ", ["ＹＴＨ", "YTH", "yth"]],
      ["Ｋｉｄｓ２", ["Ｋｉｄｓ２", "Kids2", "Kids 2", "Kids²"]],
    ];
    for (const [name, variants] of cases) {
      for (const typed of variants) {
        expect(serviceNamed(`Who is serving at ${typed}?`, [name, "Weekend Worship"], common), `service ${name} <- ${typed}`).toBe(true);
        expect(serviceNamed(`${typed} Host`, [name, name]), `strict ${name} <- ${typed}`).toBe(true);
        expect(heldMatches(`Is ${typed} free?`, [name]).map(m => m.name), `held ${name} <- ${typed}`).toEqual([name]);
        const thing = thingNamed("group:1", name, COMMON_WORDS);
        if (thing) expect(thingMatches(`Is ${typed} full?`, [thing]).map(m => m.name), `thing ${name} <- ${typed}`).toEqual([name]);
      }
    }
    // "Youth ½": service, held and thing match both ½ and 1/2 (its number is no date, so its words don't make it one every church uses; Codex review 14, #1).
    for (const typed of ["Youth ½", "Youth 1/2", "Youth1/2"]) {
      expect(serviceNamed(`Who is serving at ${typed}?`, ["Youth ½", "Weekend Worship"], common), typed).toBe(true);
      expect(heldMatches(`Is ${typed} free?`, ["Youth ½"]).map(m => m.name), typed).toEqual(["Youth ½"]);
    }
    const youthHalf = thingNamed("group:1", "Youth ½", COMMON_WORDS)!;
    for (const typed of ["Youth ½", "Youth 1/2", "youth 1/2"]) expect(thingMatches(`Is ${typed} full?`, [youthHalf]).map(m => m.name), typed).toEqual(["Youth ½"]);
    // Ordinary prose stays untouched beside NFKC names ("kids 2" is one of them: a number stands in it; Codex review 16, #3).
    const watched = ["Kids²", "½ Hour", "20℃", "9:30 Gathering", "Weekend Worship"];
    for (const q of ["2nd service", "½ of the team", "10 °C", "the 9:30 is full", "We take 2 kids a week"]) {
      expect(serviceNamed(q, watched, common), q).toBe(false);
    }
    expect(serviceNamed("We take kids 2 times a week", watched, common)).toBe(true);
    expect(serviceNamed("kids 2 Host", ["Kids²", "Kids²"])).toBe(true);
  });
});

describe("exact spelling includes marks at the match edges (Codex review 10, #H4)", () => {
  it("picks Worship + when typed with its plus and Worship when typed plainly or inside ordinary punctuation (Codex review 10, #H4)", () => {
    const pair = ["Worship", "Worship +"];
    expect(found("What still needs a decision at Worship +? Any background checks missing?", pair)[0]).toEqual(["Worship +", "Worship +"]);
    expect(found("Is Worship + covered?", pair)[0]).toEqual(["Worship +", "Worship +"]);
    expect(found("Is Worship+ covered?", pair)[0]).toEqual(["Worship+", "Worship +"]);
    expect(found("Is Worship covered?", pair)).toEqual([["Worship", "Worship"]]);
    expect(found("Is (Worship) covered?", pair)).toEqual([["Worship", "Worship"]]);
    expect(found("Is Worship? covered?", pair)).toEqual([["Worship", "Worship"]]);
    expect(found("Is Worship, covered?", pair)).toEqual([["Worship", "Worship"]]);
    // Leading mark with space, and spaced vs compact mark.
    expect(found("Is + Worship covered?", ["Worship", "+ Worship"])[0]).toEqual(["+ Worship", "+ Worship"]);
    expect(found("Is Worship covered?", ["Worship", "+ Worship"])).toEqual([["Worship", "Worship"]]);
    expect(found("Is Worship + covered?", ["Worship", "Worship+", "Worship +"])[0]).toEqual(["Worship +", "Worship +"]);
    expect(found("Is Worship+ covered?", ["Worship", "Worship+", "Worship +"])[0]).toEqual(["Worship+", "Worship+"]);
    // Siblings: heldMatches and thingMatches.
    expect(heldMatches("Is Loft + free?", ["Loft", "Loft +"])[0]?.name).toBe("Loft +");
    expect(heldMatches("Is Loft free?", ["Loft", "Loft +"]).map(m => m.name)).toEqual(["Loft"]);
    expect(heldMatches("Is (Loft) free?", ["Loft", "Loft +"]).map(m => m.name)).toEqual(["Loft"]);
    const g1 = thingNamed("group:1", "Harbor", COMMON_WORDS)!, g2 = thingNamed("group:2", "Harbor +", COMMON_WORDS)!;
    expect(thingMatches("Is Harbor + full?", [g1, g2])[0]?.name).toBe("Harbor +");
    expect(thingMatches("Is Harbor full?", [g1, g2]).map(m => m.name)).toEqual(["Harbor"]);
  });
});

describe("unspaced and other scripts' own digits respect number boundaries (Codex review 10, #L1)", () => {
  it("never matches a trailing or leading non-ASCII script digit inside a longer number (Codex review 10, #L1)", () => {
    const cases: readonly (readonly [name: string, longer: string, exact: string, besideLetter: string])[] = [
      ["รอบ ๒", "Is รอบ ๒๑ covered?", "Is รอบ ๒ covered?", "Is รอบ ๒ครับ covered?"],
      ["๒ รอบ", "Is ๑๒ รอบ covered?", "Is ๒ รอบ covered?", "Is ครับ๒ รอบ covered?"],
      ["ຮອບ ໒", "Is ຮອບ ໒໑ covered?", "Is ຮອບ ໒ covered?", "Is ຮອບ ໒ນີ້ covered?"],
      ["វេន ២", "Is វេន ២១ covered?", "Is វេន ២ covered?", "Is វេន ២នេះ covered?"],
      ["အစီအစဉ် ၂", "Is အစီအစဉ် ၂၁ covered?", "Is အစီအစဉ် ၂ covered?", "Is အစီအစဉ် ၂ကို covered?"],
      ["خدمة ٢", "Is خدمة ٢١ covered?", "Is خدمة ٢ covered?", "Is خدمة ٢؟ covered?"],
      ["सेवा २", "Is सेवा २१ covered?", "Is सेवा २ covered?", "Is सेवा २? covered?"],
    ];
    for (const [name, longer, exact, besideLetter] of cases) {
      const svcs = [name, "Lantern Night"];
      expect(found(longer, svcs), `longer ${name}`).toEqual([]);
      expect(found(exact, svcs), `exact ${name}`).toHaveLength(1);
      expect(found(besideLetter, svcs), `beside ${name}`).toHaveLength(1);
      // Siblings: heldMatches and thingMatches.
      expect(heldMatches(longer, [name]), `held longer ${name}`).toEqual([]);
      expect(heldMatches(exact, [name]).map(m => m.name), `held exact ${name}`).toEqual([name]);
      const thing = thingNamed("group:1", name, COMMON_WORDS)!;
      expect(thingMatches(longer, [thing]), `thing longer ${name}`).toEqual([]);
      expect(thingMatches(exact, [thing]).map(m => m.name), `thing exact ${name}`).toEqual([name]);
    }
    // Cross-script digit touching ("รอบ ๒1" is also a longer number).
    expect(found("Is รอบ ๒1 covered?", ["รอบ ๒", "Lantern Night"])).toEqual([]);
  });
});

describe("equivalent NFKC spellings, calendar held names, and time-only service names (Codex review 11, #H1, #H3, #H4)", () => {
  it("normalizes half-width voicing marks, Hangul jamo and combining marks as whole-string NFKC and unifies equivalent service keys (Codex review 11, #H1)", () => {
    expect(compatForm("ｶﾞｲﾄﾞ")).toBe("ガイド");
    expect(compatForm(compatForm("ｶﾞｲﾄﾞ"))).toBe("ガイド");
    expect(serviceKey("ｶﾞｲﾄﾞ")).toBe(serviceKey("ガイド"));
    expect(found("What still needs a decision at ｶﾞｲﾄﾞ?", ["ガイド", "ｶﾞｲﾄﾞ"])).toEqual([["ｶﾞｲﾄﾞ", "ガイド"]]);
    // Hangul conjoining & compatibility jamo, multi-mark reordering, voicing mark after multi-letter unit symbol, mark after trademark.
    expect(compatForm("\u1100\u1161")).toBe("가");
    expect(compatForm("\u3131\u314f")).toBe("가");
    expect(compatForm("\uffa1\uffc2")).toBe("가");
    expect(serviceKey("\u1100\u1161")).toBe(serviceKey("가"));
    expect(compatForm("c\u0300\u0327")).toBe("ç\u0300");
    expect(compatForm("a\uff9e\u0301")).toBe("á\u3099");
    expect(compatForm("㌗ﾞ")).toBe("キロワッド");
    expect(compatForm("a™\u0301b")).toBe("a T\u1e3e b");
    // Joining a Thai sara am to a digit must not turn the digit into a multi-letter symbol word.
    expect(compatForm("a1ำำb")).toBe("a1ําําb");
    // Offsets map back to whole characters of the original string.
    const mapped = compatMapped("Is ｶﾞｲﾄﾞ ok?");
    expect(mapped.norm).toBe("Is ガイド ok?");
    expect(mapped.toOrig(3, 6)).toEqual([3, 8]);
    expect("Is ｶﾞｲﾄﾞ ok?".slice(...mapped.toOrig(3, 6))).toBe("ｶﾞｲﾄﾞ");
  });

  it("matches calendar-only rooms and things in roles/notes while keeping them ordinary in Ask (Codex review 11, #H3)", () => {
    for (const name of ["October", "November", "April", "Wednesday", "Sunday", "October 12"]) {
      // Ask (numbers = false): stays ordinary.
      expect(heldMatches(`Is anything open in ${name}?`, [name]), `ask held ${name}`).toEqual([]);
      const thing = thingNamed("group:1", name, COMMON_WORDS);
      expect(thing, `thingNamed ${name}`).not.toBeNull();
      expect(thingMatches(`Is anything open in ${name}?`, [thing!]), `ask thing ${name}`).toEqual([]);
      // Role / note (numbers = true): caught regardless of case.
      expect(heldMatches(`${name} Host`, [name], true).map(m => m.name), `role held ${name}`).toEqual([name]);
      expect(heldMatches(`${name.toLowerCase()} host`, [name], true).map(m => m.name), `lower role held ${name}`).toEqual([name]);
      expect(thingMatches(`${name} Host`, [thing!], true).map(m => m.name), `role thing ${name}`).toEqual([name]);
      expect(thingMatches(`${name.toLowerCase()} host`, [thing!], true).map(m => m.name), `lower role thing ${name}`).toEqual([name]);
    }
    // Generic church names with days still return null so ordinary questions stay askable.
    expect(thingNamed("group:2", "Sunday Service", COMMON_WORDS)).toBeNull();
  });

  it("judges namedByTimeOnly on every character of the name, never dropping unspaced scripts, other scripts or signs (Codex review 11, #H4)", () => {
    for (const timeOnly of [
      "9:30 AM", "11:00 AM", "9:30", "09:30", "9:30am", "9:30 a.m.", "9 AM", "9.30 AM",
      "Sunday", "Sundays", "November 22", "Sunday, November 22, 2026", "11/22",
      "９：３０ ＡＭ",
    ]) {
      expect(namedByTimeOnly(timeOnly), `allow ${timeOnly}`).toBe(true);
    }
    for (const realName of [
      "9:30 AM 晨光", "9:30 AM あさ", "9:30 AM 아침", "9:30 AM เช้า", "9:30 AM सेवा", "9:30 AM خدمة",
      "9:30 AM ガイド", "9:30 AM ｶﾞｲﾄﾞ", "9:30 AM Νεολαία", "9:30 AM Вечер", "9:30 \u0410\u041c",
      "9:30 AM X", "9:30 AM Gathering", "9:30 AM™", "9:30 AM Ⅳ", "9:30 AM ²", "9:30 AM ①",
      "9:30 AM ❶", "9:30 AM ½", "9:30 AM 🎸", "🎸 Sunday", "£ Friday", "$ 9:30 AM", "★ 9:30",
      "9:30 AM =", "9:30 AM #2", "9:30 AM @", "9:30 AM !", "Sunday +", "+ Sunday", "Sunday &",
      "Sunday and", "And Sunday", "9:30 AM ๒", "9:30 AM 101", "7", "22", "2026", "24/7", "",
      // (One day, date or time alone is one; two of them are a name; Codex review 14, #1.)
      "Sunday 9:30 AM", "Sunday (9:30 AM)", "Saturday + Sunday", "9:30 & 11:00 AM", "Saturday & Sunday", "Saturday and Sunday", "9:30 - 11:00",
    ]) {
      expect(namedByTimeOnly(realName), `reject ${realName}`).toBe(false);
    }
    // Siblings: calendar word with trailing mark ("Sunday +") and non-ASCII NFKC-unchanged number signs ("❶", "⓫", "⓵", "ↀ").
    expect(found("Is Sunday + covered?", ["Sunday +", "Weekend Worship"])).toEqual([["Sunday +", "Sunday +"]]);
    expect(found("Is Sunday covered?", ["Sunday +", "Weekend Worship"])).toEqual([]);
    for (const sym of ["❶", "⓫", "⓵", "ↀ"]) {
      expect(hasSign(sym), sym).toBe(true);
      expect(serviceKey(sym), sym).toBe(sym);
      expect(found(`Is ${sym} covered?`, [sym, "Weekend Worship"]), sym).toEqual([[sym, sym]]);
      expect(heldMatches(`Is ${sym} free?`, [sym]).map(m => m.name), sym).toEqual([sym]);
      const th = thingNamed("group:1", sym, COMMON_WORDS)!;
      expect(thingMatches(`Is ${sym} full?`, [th]).map(m => m.name), sym).toEqual([sym]);
    }
    expect(found("Is ❶ Sunday covered?", ["❶ Sunday", "Weekend Worship"])).toEqual([["❶ Sunday", "❶ Sunday"]]);
    expect(found("Is Sunday covered?", ["❶ Sunday", "Weekend Worship"])).toEqual([]);
  });

  it("handles short dates and ordinals in namedByTimeOnly while keeping day/date/time/number-only names ordinary in Ask and real in roles/notes (Codex review 12, #H1, #M1)", () => {
    // H1: B1/Breeze date-only plan names ("Nov 29, 2026", "December 6th", "9am", "Sunday") stay time-only; names with anything more never do.
    for (const timeOnly of ["Nov 29, 2026", "Dec 6, 2026", "December 6th", "Nov. 22nd", "9am", "Sunday"]) {
      expect(namedByTimeOnly(timeOnly), `time-only ${timeOnly}`).toBe(true);
    }
    for (const realName of ["Sun 9:30 AM", "Sunday +", "Sunday 晨光", "❶ Sunday", "Nov 29, 2026 +", "Sunday Room", "Room 7", "6th", "101", "C3", "Sunday Service", "£ Sunday"]) {
      expect(namedByTimeOnly(realName), `real service ${realName}`).toBe(false);
    }
    // M1 + Codex review 13 #H2: day, month, date, time or 1-2 digit number-only names stay ordinary in Ask (`heldMatches`, `thingMatches`), while 3+ digits count as typed; all count with `numbers = true`.
    for (const name of ["Sunday", "November", "October 12", "Nov 29, 2026", "December 6th", "9:30 AM", "9:30 a.m.", "7", "42", "11/22"]) {
      expect(heldMatches(`Is anything open on ${name}?`, [name]), `ask held ${name}`).toEqual([]);
      const th = thingNamed("group:1", name, COMMON_WORDS);
      expect(th, `thingNamed ${name}`).not.toBeNull();
      expect(thingMatches(`Is anything open on ${name}?`, [th!]), `ask thing ${name}`).toEqual([]);
      expect(heldMatches(`${name} Host`, [name], true).map(m => m.name), `role held ${name}`).toEqual([name]);
      expect(thingMatches(`${name} Host`, [th!], true).map(m => m.name), `role thing ${name}`).toEqual([name]);
    }
    for (const big of ["101", "2026"]) {
      expect(heldMatches(`Is anything open on ${big}?`, [big]).map(m => m.name), `ask held ${big}`).toEqual([big]);
      const th = thingNamed("group:1", big, COMMON_WORDS)!;
      expect(thingMatches(`Is anything open on ${big}?`, [th]).map(m => m.name), `ask thing ${big}`).toEqual([big]);
      expect(heldMatches(`${big} Host`, [big], true).map(m => m.name), `role held ${big}`).toEqual([big]);
      expect(thingMatches(`${big} Host`, [th], true).map(m => m.name), `role thing ${big}`).toEqual([big]);
    }
    // Names with anything more ("Sunday Room", "Room 7", "Sunday +", "Sunday 晨光", "❶ Sunday") still match in Ask (and "Sunday +" never matches plain "Sunday").
    for (const real of ["Sunday Room", "Room 7", "Sunday +", "Sunday 晨光", "❶ Sunday"]) {
      expect(heldMatches(`Is ${real} open?`, [real]).map(m => m.name), `real held ${real}`).toEqual([real]);
    }
    expect(heldMatches("Is anything open on Sunday?", ["Sunday +", "❶ Sunday", "🎸 Sunday"])).toEqual([]);
    expect(heldMatches("Do we need 42 chairs?", ["#42"])).toEqual([]);
    expect(heldMatches("Is #42 open?", ["#42"]).map(m => m.name)).toEqual(["#42"]);
    expect(heldMatches("Host, room 42", ["#42"], true).map(m => m.name)).toEqual(["#42"]);
  });
});

describe("short day and month names, and numbered rooms (Codex review 12)", () => {
  it("count as a date only beside another part of one, and a room that is a number is found as typed", () => {
    for (const name of ["Nov 29", "Sat, Dec 5", "Sunday"]) expect(namedByTimeOnly(name), name).toBe(true);
    for (const name of ["SAT", "Sun", "Jan", "Mar", "Wed", "Sun 9:30 AM"]) expect(namedByTimeOnly(name), name).toBe(false);
    expect(placeSpans("Is 101 free?", ["101", "Sunday", "October"]).map(p => p.name)).toEqual(["101"]);
    expect(placeSpans("Is anything open on Sunday in October?", ["101", "Sunday", "October"])).toEqual([]);
    expect(heldMatches("what about 1st", ["1st"]).length).toBe(1);
    expect(thingMatches("Is SAT full?", [thingNamed("group:1", "SAT", COMMON_WORDS)!]).length).toBe(1);
  });
});

describe("one held-name decision across signed, numeric and ordinary names (Codex review 13, #H1, #H2)", () => {
  it("keeps forms and signups whose signs make them a name in Ask and in roles/notes (Codex review 13, #H1)", () => {
    for (const [name, withSign, withoutSign, role] of [
      ["Sunday +", "Is Sunday + open?", "Is Sunday open?", "Sunday + Host"],
      ["+ Sunday", "Is + Sunday open?", "Is Sunday open?", "+ Sunday Host"],
      ["#42", "Is #42 open?", "Do we need 42 chairs?", "Host, room 42"],
      ["42+", "Is 42+ open?", "Do we need 42 chairs?", "Room 42 Host"],
      ["Sunday!", "Is Sunday! open?", "Is Sunday open?", "Sunday! Host"],
      ["Worship +", "Is Worship + open?", "Is Worship open?", "Worship + Host"],
      ["Youth +", "Is Youth + open?", "Is Youth open?", "Youth + Host"],
      ["Sunday # 22", "Is Sunday # 22 open?", "Is Sunday 22 open?", "Sunday # 22 Host"],
      ["9:30 AM #2", "Is 9:30 AM #2 open?", "Is 9:30 AM 2 open?", "9:30 AM #2 Host"],
    ] as const) {
      const th = thingNamed("form:1", name, COMMON_WORDS);
      expect(th, `thingNamed(${name})`).not.toBeNull();
      expect(thingMatches(withSign, [th!]).map(m => m.name), `thing ask ${withSign}`).toEqual([name]);
      expect(thingMatches(withSign.toLowerCase(), [th!]).map(m => m.name), `thing lower ${withSign}`).toEqual([name]);
      // (Two parts that are no one date or time are a name without their sign too: "Sunday 22", "9:30 AM 2"; Codex review 14, #1.)
      const plain = /\d.*#|Sunday #/u.test(name) ? [name] : [];
      expect(thingMatches(withoutSign, [th!]).map(m => m.name), `thing plain ${withoutSign}`).toEqual(plain);
      expect(thingMatches(role, [th!], true).map(m => m.name), `thing role ${role}`).toEqual([name]);
      expect(heldMatches(withSign, [name]).map(m => m.name), `held ask ${withSign}`).toEqual([name]);
      expect(heldMatches(withSign.toLowerCase(), [name]).map(m => m.name), `held lower ${withSign}`).toEqual([name]);
      // For rooms/roles (`heldMatches`), EVERY_CHURCH words ("Worship", "Youth") are real names; day/number words need their sign.
      if (name !== "Worship +" && name !== "Youth +") expect(heldMatches(withoutSign, [name]).map(m => m.name), `held plain ${withoutSign}`).toEqual(plain);
      expect(heldMatches(role, [name], true).map(m => m.name), `held role ${role}`).toEqual([name]);
    }
  });

  it("counts three-digit or longer numbers across held roles, rooms and things while keeping one- or two-digit numbers ordinary in Ask (Codex review 13, #H2)", () => {
    for (const num of ["101", "2026", "1000"]) {
      expect(heldMatches(`Who can cover ${num}?`, [num]).map(m => m.name), `held ${num}`).toEqual([num]);
      expect(heldMatches(`Who can cover ${num}2?`, [num]), `held longer ${num}`).toEqual([]);
      const th = thingNamed("form:1", num, COMMON_WORDS);
      expect(th, `thingNamed ${num}`).not.toBeNull();
      expect(thingMatches(`Is ${num} open?`, [th!]).map(m => m.name), `thing ${num}`).toEqual([num]);
    }
    for (const small of ["7", "22", "42"]) {
      expect(heldMatches(`Do we need ${small} chairs?`, [small]), `held small ${small}`).toEqual([]);
      const th = thingNamed("form:1", small, COMMON_WORDS)!;
      expect(thingMatches(`Do we need ${small} chairs?`, [th]), `thing small ${small}`).toEqual([]);
      expect(heldMatches(`Room ${small} Host`, [small], true).map(m => m.name), `role small ${small}`).toEqual([small]);
      expect(thingMatches(`Room ${small} Host`, [th], true).map(m => m.name), `thing role small ${small}`).toEqual([small]);
    }
  });
});

describe("a name is judged as it is written, accents and look-alikes included, before any folding (Codex review 15, #2)", () => {
  /** Each as a church writes it, and the plain words it folds to. */
  const ACCENTED: readonly (readonly [name: string, plain: string])[] = [["Sundáy", "Sunday"], ["Súnday", "Sunday"], ["Sunda\u0301y", "Sunday"], ["Sunday\u0336", "Sunday"], ["\uA731unday", "Sunday"], ["Frıday", "Friday"], ["Máy", "May"], ["S\u0443nday", "Synday"]];
  it("finds one that folds to a day or a month as typed, for every kind of name, and leaves the plain day alone (Codex review 15, #2)", () => {
    for (const [name, plain] of ACCENTED) {
      const thing = thingNamed("group:1", name, COMMON_WORDS)!;
      for (const typed of [name, name.toLowerCase()]) {
        expect(found(`Who is serving at ${typed}?`, [name, "Lantern Night"]), `service ${typed}`).toEqual([[typed, name]]);
        expect(heldMatches(`Is ${typed} free?`, [name]).map(m => m.name), `room ${typed}`).toEqual([name]);
        expect(thingMatches(`Is ${typed} full?`, [thing]).map(m => m.name), `group ${typed}`).toEqual([name]);
        expect(containsNameWord(`Is ${typed} free?`.normalize("NFKC"), { p1: name }, common), `person ${typed}`).toBe(true);
      }
      expect(nameable(name), name).toBe(true);
      if (plain === "Synday") continue; // (No day: the name in any spelling.)
      for (const typed of [plain, plain.toLowerCase()]) {
        expect(found(`Who is serving on ${typed}?`, [name, "Lantern Night"]), `service, ${typed} typed`).toEqual([]);
        expect(heldMatches(`Is anyone free on ${typed}?`, [name]), `room, ${typed} typed`).toEqual([]);
        expect(thingMatches(`Is anyone free on ${typed}?`, [thing]), `group, ${typed} typed`).toEqual([]);
      }
      // In a role's name or a note it is the name however it is typed.
      expect([heldMatches(`${plain} Host`, [name], true).length, thingMatches(`${plain} Host`, [thing], true).length], name).toEqual([1, 1]);
    }
    expect(serviceNamed("Is Sundáy covered?", ["🎸 Sundáy", "Lantern Night"], common)).toBe(true);
    expect(serviceNamed("Is Sunday covered?", ["🎸 Sundáy", "Lantern Night"], common)).toBe(false);
  });

  it("does the same for words of a sentence and words every church uses, whole or in part, joined or spelled out (Codex review 15, #2)", () => {
    for (const typed of ["sundáy mórning", "sundáy  mórning", "sundáymórning", "sundáy-mórning", "s u n d á y m ó r n i n g"]) {
      expect(serviceNamed(`who is on for ${typed}?`, ["Sundáy Mórning", "Lantern Night"], common), typed).toBe(true);
      expect(heldMatches(`who is on for ${typed}?`, ["Sundáy Mórning"]).length, typed).toBe(1);
    }
    expect(serviceNamed("who is on for sundáy night?", ["Riverside Sundáy Night", "Lantern Night"], common)).toBe(true);
    expect(serviceNamed("who is on for sunday night?", ["Riverside Sundáy Night", "Lantern Night"], common)).toBe(false);
    expect(serviceNamed("who is on for sunday morning?", ["Sundáy Mórning", "Lantern Night"], common)).toBe(false);
    const youth = thingNamed("group:1", "Yóuth", COMMON_WORDS), hope = thingNamed("group:2", "Hópe", COMMON_WORDS);
    expect(youth).not.toBeNull();
    expect(["Is yóuth full?", "Is Yóuth full?", "Is hópe full?"].map(q => thingMatches(q, [youth!, hope!]).length)).toEqual([1, 1, 1]);
    expect(["Is the youth room open?", "Is Youth full?", "What hope is there?"].map(q => thingMatches(q, [youth!, hope!]).length)).toEqual([0, 0, 0]);
    expect(thingMatches("Is Hope full?", [hope!]).length).toBe(1);
    // A person whose name folds to an everyday word: in any case where it is typed with its accent, and as before without.
    expect(["is wíll free?", "Is Wíll free?", "Is Will free?", "who will cover?"].map(q => containsNameWord(q, { p1: "Wíll Thornbury" }, common))).toEqual([true, true, true, false]);
    // A plain name isn't changed by what stands beside it.
    expect(found("Is café open on Sunday?", ["Sunday", "Lantern Night"])).toEqual([]);
  });
});

describe("a name with a dash of any kind in it (Codex review 16, #2)", () => {
  it("is found typed with any other, a minus sign and a long dash included, and is the same name to every rule", () => {
    const dashes = ["-", "\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2212"], wrong: string[] = [];
    for (const name of ["Monday-Friday", "5-6", "Room-7", "October - 12", "Sunday - 7", "9:30 - 11"]) for (const held of dashes) for (const typed of dashes) {
      const n = name.replace("-", held), q = `is ${name.replace("-", typed).toLowerCase()} free?`;
      if (heldMatches(q, [n]).length !== 1 || (/\d/u.test(n) && (!serviceNamed(q, [n, "Lantern Night"], common) || thingMatches(q, [thingNamed("group:1", n, COMMON_WORDS)!]).length !== 1))) wrong.push(`${n} <- ${q}`);
    }
    expect(wrong).toEqual([]);
    // One date is one with any of them.
    for (const d of dashes) expect(namedByTimeOnly("11-22-2026".replaceAll("-", d)), d).toBe(true);
  });
});

describe("what a name must be to stay an ordinary word in a question: one date, day or time, or a bare number of one or two digits (Codex review 14, #1)", () => {
  /** Everything the grammar lets go to the AI as typed in a question. */
  const DATES_AND_TIMES = [
    // a weekday
    "Sunday", "SUNDAY", "sunday", "Sundays", "Monday", "Tuesday", "Tuesdays", "Wednesday", "Wednesdays", "Thursday", "Friday", "Fridays", "Saturday", "Saturdays", "Ｓｕｎｄａｙ", "(Sunday)", "Sunday:",
    // a month
    "November", "may", "SEPTEMBER", "January", "October",
    // a month and a day, with or without a year or its weekday
    "November 22", "Nov 22", "Nov. 22", "Sept 9", "Sept. 9th", "November 22nd", "Nov. 22nd", "May 1st", "December 3rd", "February 29", "November 22, 2026", "Nov 29, 2026", "Dec 6, 2026", "Nov 29 2026",
    "November the 22nd", "November the 22nd, 2026", "22 November", "22 Nov 2026", "22nd November", "22nd of November", "the 22nd of November", "the 22nd of November, 2026",
    "Sunday, November 22", "Sunday November 22", "Sun, Nov 22", "Sat, Dec 5", "Sunday, November 22, 2026", "Sunday the 22nd of November", "Sunday, 22 November 2026",
    // a date in numbers
    "11/22", "12/25", "3/29", "12/5", "11/22/26", "11/22/2026", "11-22-2026", "11.22.2026", "2026-11-22", "2026/11/22", "3/4/2027",
    // a clock time
    "9:30", "09:30", "19:00", "9:30 AM", "9:30am", "9:30 a.m.", "9 AM", "9am", "7 p.m.", "9.30 AM", "9:30 PM", "９：３０ ＡＭ", "12:00", "11:45 AM", "6pm", "6 PM", "10:15am",
    // the 1st of a weekday
    "1st Sunday", "1st Sundays", "2nd Wednesday", "5th Sundays",
  ];
  const BARE_NUMBERS = ["0", "1", "7", "9", "12", "22", "42", "99", "07"];
  const ages = [["0", "1"], ["1", "2"], ["2", "3"], ["3", "4"], ["4", "5"], ["5", "6"], ["6", "8"], ["7", "8"], ["9", "10"], ["9", "12"], ["11", "12"], ["11", "14"], ["12", "18"], ["13", "17"],
    ["18", "25"], ["18", "29"], ["18", "35"], ["20", "30"], ["25", "34"], ["35", "49"], ["50", "64"], ["55", "99"]] as const;
  /** Two or more of them, joined or a range, however they are joined: a name (Codex review 15, #1). */
  const JOINED = [
    "Saturday and Sunday", "Saturday & Sunday", "Saturday/Sunday", "Saturday to Monday", "Monday - Friday", "Monday–Friday", "Sundays and Wednesdays", "Sunday, Wednesday and Friday", "Sunday & Wednesday",
    "Sunday, Wednesday, & Friday", "Sat & Sun", "Mon-Fri", "Tues/Thurs", "Sat. and Sun.", "9:30 - 11:00", "9:30-11:00", "9:30 to 11:00", "9:30–11:00 AM", "9:30 AM - 11 AM", "6pm-8pm", "6 PM to 8 PM", "9:30 and 11",
    "1st and 3rd Sundays", "2nd & 4th Wednesdays", "1st, 3rd and 5th Sundays", "1st/3rd Sundays",
  ];
  /** Everything that isn't one: a name, however much it looks like a date. */
  const NAMES = [
    ...JOINED,
    // every way a range of ages, grades or a class is written
    ...ages.flatMap(([a, b]) => [`${a}-${b}`, `${a}–${b}`, `${a} - ${b}`, `${a}/${b}`, `${a} to ${b}`, `${a} & ${b}`]),
    "5 and 6", "1, 2, 3", "1-2-3", "3-4-5", "7/8/9", "10/11/12", "10-11-12", "7 11", "7-11", "18+", "55+", "24/7", "5:6", "5.6", "6.30", "2x2", "35-49s", "K-2", "K-5", "6-8 AM", "5-6 PM", "5-6 Sunday", "Sunday 5-6", "Sundays 18-25",
    // a number no date or time has
    "101", "305", "2026", "1000", "007", "13/1", "2/30", "11/31", "0/5", "22/11/2026", "2026-13-01", "2026-02-29", "24:00", "9:60", "13 PM", "0 AM", "9:3", "November 31", "Feb 30", "November 0", "22th November", "November 22rd", "1st 22nd November",
    // times no service starts at: a verse is a group's name
    "3:16", "4:12", "7:14", "2:42", "John 3:16",
    // part of a date, two dates, or a date and more
    "1st", "3rd", "22nd", "the 22nd", "1st and 3rd", "1st And 3rd", "2nd & 4th", "SAT", "Sun", "Jan", "Wed", "Sept", "Mays", "Junes", "AM", "PM", "a.m.", "Sunday 22", "Sunday 22nd", "Sunday the 22nd", "Sunday 1st", "November 2026", "Nov 26 27", "November 22-24", "Nov 22 & 23",
    "May 1-2", "March 3/4", "May and June", "June-August", "Sunday 9:30 AM", "Sun 9:30 AM", "Sunday at 9:30 AM", "Sunday (9:30 AM)", "Saturday 7", "9:30 AM Sunday", "November 22 at 9:30 AM", "9:30 & 11:00 AM", "9:30, 3rd", "9:30 11:00", "9 30", "9:30 AM 2", "Sunday Sunday", "Sunday Monday",
    // a word, sign, letter or number of another kind
    "Sunday Morning", "Every Sunday", "Sunday Room", "Sunday or Monday", "3/4 Room", "Room 7", "Class 1-2", "Grade 3-4", "Kids 5-6", "Week 2", "Day 1", "First Sundays", "Noon", "Midnight", "9 o'clock", "Sunday +", "+ Sunday", "Saturday + Sunday", "Sunday!", "Sunday &", "Sunday and", "and Sunday",
    "#42", "42+", "£ 9", "🎸 Sunday", "9:30 ★", "9:30 AM #2", "9½", "22²", "❶", "①", "Ⅳ", "๒", "٧", "9:30 \u0410\u041c", "9:30 AM 晨光", "Sundáy", "Sun day", "SundayMonday", "22Nov", "", " ", "-", "/",
  ];

  it("lets one date, day or time and a number of one or two digits be ordinary, and nothing else (Codex review 14, #1)", () => {
    expect(DATES_AND_TIMES.length).toBeGreaterThanOrEqual(80);
    expect(new Set(NAMES).size).toBeGreaterThanOrEqual(200);
    expect(DATES_AND_TIMES.filter(n => !ordinaryDateOrNumber(n)), "ordinary").toEqual([]);
    expect(DATES_AND_TIMES.filter(n => !namedByTimeOnly(n)), "a day, date or time").toEqual([]);
    expect(BARE_NUMBERS.filter(n => !ordinaryDateOrNumber(n)), "a bare number").toEqual([]);
    expect(BARE_NUMBERS.filter(namedByTimeOnly), "a bare number is no date").toEqual([]);
    expect(NAMES.filter(ordinaryDateOrNumber), "names").toEqual([]);
    expect(NAMES.filter(namedByTimeOnly), "names of a service").toEqual([]);
  });

  it("finds each of those names in a question as a role, room and form, in any case, and each ordinary one only in a role or note (Codex review 14, #1)", () => {
    // (A form's name of only words every church uses, "Sunday Morning", names nothing: thingNamed. One with a number in it that is no date or time does.)
    const found = (text: string, name: string, note: boolean) => [heldMatches(text, [name], note).length > 0, !/\p{N}/u.test(name) || thingMatches(text, [thingNamed("form:1", name, COMMON_WORDS)].flatMap(t => t ?? []), note).length > 0];
    const named = NAMES.filter(n => serviceKey(n));
    // Only little words alone, no day and no number among them, ask for their capitals (Codex review 16, #1 to #3).
    const little = ["AM", "PM", "Noon"];
    const wrong = named.flatMap(n => [`Who can cover ${n}?`, ...(little.includes(n) ? [] : [`who can cover ${n.toLowerCase()}?`])].flatMap(q => found(q, n, false).every(Boolean) ? [] : [`${n} | ${q} | ${found(q, n, false).join()}`]));
    expect(wrong).toEqual([]);
    expect(little.filter(n => heldMatches(`who can cover ${n.toLowerCase()}?`, [n]).length), "little words").toEqual([]);
    expect([...DATES_AND_TIMES, ...BARE_NUMBERS].filter(n => heldMatches(`Who can cover ${n}?`, [n]).length || thingMatches(`Who can cover ${n}?`, [thingNamed("form:1", n, COMMON_WORDS)].flatMap(t => t ?? [])).length), "ordinary in a question").toEqual([]);
    expect([...DATES_AND_TIMES, ...BARE_NUMBERS, ...named].filter(n => !found(`${n} Host`, n, true).every(Boolean)), "a name in a role or note").toEqual([]);
    // The same for a service watched: only everyday words with no number among them need their capitals.
    const service = (n: string) => serviceNamed(`who can cover ${n.toLowerCase()}?`, [n, "Lantern Night"], common);
    expect(["35-49", "18-25", "5 to 6", "3/4 Room", "Kids 5-6", "Class 1-2", "Ages 18-25", "Youth 11/12", "Sunday 22", "Sundays 5-6", "Grade 3-4", "🎸 5-6", "Service 2", "Week 2", "Room 7", "Sunday 9:30", "October 12-14"].filter(n => !service(n)), "services in any case").toEqual([]);
    expect(serviceNamed("who can cover 5-6?", ["🎸 5-6", "Lantern Night"], common)).toBe(true);
    expect(["Weekend Service", "Sunday Morning", "October 12"].filter(service), "words of a sentence").toEqual([]);
    // Typed with the marks that make it a name, a room or group is found in any case.
    for (const [name, typed] of [["Saturday | Saturday", "saturday | saturday"], ["Next | Week", "next | week"], ["Hope!", "hope!"]] as const)
      expect([heldMatches(`what about ${typed} then`, [name]).length, thingMatches(`what about ${typed} then`, [thingNamed("group:1", name, COMMON_WORDS)!]).length], name).toEqual([1, 1]);
    // A range is one however it is said.
    for (const [name, typed] of [["5-6", "5 to 6"], ["5-6", "5 and 6"], ["18–25", "18 through 25"], ["Ages 18-25", "ages 18 to 25"], ["5 to 6", "5-6"], ["5 & 6", "5-6"], ["K-2", "K to 2"], ["6th-8th", "6th to 8th"], ["PreK - K", "PreK-K"], ["Young Adults (18-30)", "young adults 18 to 30"]] as const) {
      expect([heldMatches(`who has ${typed} now`, [name]).map(m => m.name), thingMatches(`who has ${typed} now`, [thingNamed("group:1", name, COMMON_WORDS)!]).map(m => m.name)], `${name} <- ${typed}`).toEqual([[name], [name]]);
      expect(serviceNamed(`who has ${typed} now`, [name, "Lantern Night"], common), `service ${name} <- ${typed}`).toBe(true);
    }
    // (So is a range of times or of weekdays, and one of its times or days alone is none; Codex review 15, #1.)
    for (const [name, typed] of [["6pm-8pm", "6 pm to 8 pm"], ["9:30-11:00", "9:30 to 11:00"], ["Mon-Fri", "mon to fri"], ["Mon-Fri", "Mon through Fri"], ["Monday - Friday", "Monday to Friday"], ["Sunday & Wednesday", "Sunday and Wednesday"]] as const)
      expect([heldMatches(`Is ${typed} free?`, [name]).length, thingMatches(`Is ${typed} free?`, [thingNamed("group:1", name, COMMON_WORDS)!]).length, serviceNamed(`Is ${typed} free?`, [name, "Lantern Night"], common)], `${name} <- ${typed}`).toEqual([1, 1, true]);
    for (const alone of ["Is it free at 6pm or 8pm?", "Is it free Monday or Friday?", "Is it free on Sunday?", "is it free at 9:30, or at 11?"]) expect(heldMatches(alone, ["6pm-8pm", "Monday - Friday", "Sunday & Wednesday", "9:30 and 11"]), alone).toEqual([]);
    // A group called by words a sentence is built of is one as it is typed ("IT"), and none in a sentence.
    const it = [thingNamed("group:1", "IT", COMMON_WORDS)!, thingNamed("group:2", "The One", COMMON_WORDS)!];
    expect(thingMatches("Is IT or The One full?", it).map(m => m.name).sort()).toEqual(["IT", "The One"]);
    expect(thingMatches("Is Sunday AM full?", [thingNamed("group:1", "Sunday AM", COMMON_WORDS)!]).length).toBe(1);
    for (const room of ["Sunday AM", "Wednesday Night"]) expect([heldMatches(`${room.toLowerCase()} host`, [room], true).length, thingMatches(`${room.toLowerCase()} host`, [thingNamed("group:1", room, COMMON_WORDS)!], true).length], room).toEqual([1, 1]);
    expect(thingMatches("Is it the one that is full?", it)).toEqual([]);
    expect([...DATES_AND_TIMES, ...BARE_NUMBERS, "Week 2", "Class 1-2", "Room 7", "Kids 5-6"].filter(n => !found(`${n.toLowerCase()} host`, n, true).every(Boolean)), "in any case").toEqual([]);
  });
});

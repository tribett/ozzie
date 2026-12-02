// Suggested rules (issue 68): the library file that ships in the app, read strictly; each rule's sentence; which teams
// or roles a rule fits by the church's own words; and only rules the owner said yes to are offered. Fictional data only.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fits, kidsSuggestions, LIBRARY, offeredRules, parseLibrary, wordsOf, type KidsCandidate, type LibraryRule } from "../src/rules-library.js";
import { kidsRuleText } from "../src/rules-file.js";
import { KIDS_MAX_TEAMS } from "../src/kids-rules.js";

const dir = new URL("../rules-library/", import.meta.url);
/** The sentences the owner approved, word for word (issue 68; Nursery 2026-12-01, the other three 2026-12-02). A rule offered in the app must have its sentence here. */
const APPROVED = new Set(["Nursery", "Toddlers", "Preschool", "Kids"].map(t => `${t}: at least 2 confirmed people at each service time.`));
const FORBIDDEN = /\b(score|rank(ed|ing)?|at risk|drifting|adults?|faithful|spiritual|pray|prayer|sermon)\b/iu;

describe("the library file", () => {
  it("every file in core/rules-library reads strictly, and each rule's example is what Ozzie says for a team so named", () => {
    const files = readdirSync(dir).filter(f => f.endsWith(".json"));
    expect(files).toEqual(["kids-teams.json"]);
    for (const f of files) {
      const rules = parseLibrary(readFileSync(new URL(f, dir), "utf8"));
      for (const r of rules) {
        const name = r.example.slice(0, r.example.indexOf(":"));
        expect(r.example).toBe(kidsRuleText(name, r.min_confirmed, "planning-center"));
        expect(fits(r, [name])).toBe(true);
        expect(r.example).not.toMatch(FORBIDDEN);
      }
    }
    expect(LIBRARY.map(r => r.id)).toEqual(["nursery-two-confirmed", "toddlers-two-confirmed", "preschool-two-confirmed", "kids-two-confirmed"]);
  });
  it("offers only rules the owner said yes to, each with an approved sentence", () => {
    expect(offeredRules().map(r => r.id)).toEqual(["nursery-two-confirmed", "toddlers-two-confirmed", "preschool-two-confirmed", "kids-two-confirmed"]);
    expect(offeredRules().every(r => r.owner_yes === "2026-12-01" || r.owner_yes === "2026-12-02")).toBe(true);
    // Nursery's extra words, approved 2026-12-02.
    expect(LIBRARY.find(r => r.id === "nursery-two-confirmed")!.words).toEqual(["nursery", "infant", "infants", "babies"]);
    for (const r of offeredRules()) expect(APPROVED.has(r.example)).toBe(true);
  });
  it("refuses a library file with anything out of shape", () => {
    const good = JSON.parse(readFileSync(new URL("kids-teams.json", dir), "utf8")) as { rules: Record<string, unknown>[] } & Record<string, unknown>;
    const bad = (edit: (v: typeof good) => void) => { const v = structuredClone(good); edit(v); return () => parseLibrary(JSON.stringify(v)); };
    expect(bad(v => { v.format = "other"; })).toThrow();
    expect(bad(v => { v.exclude = ["Check-In"]; })).toThrow();
    expect(bad(v => { delete v.exclude; })).toThrow();
    expect(bad(v => { v.rules[0]!.kind = "stop"; })).toThrow();
    expect(bad(v => { v.rules[0]!.min_confirmed = 11; })).toThrow();
    expect(bad(v => { v.rules[0]!.words = ["Nursery"]; })).toThrow();
    expect(bad(v => { v.rules[0]!.owner_yes = "yes"; })).toThrow();
    expect(bad(v => { v.rules[0]!.person_id = "990001"; })).toThrow();
    expect(bad(v => { v.rules[1]!.id = v.rules[0]!.id; })).toThrow();
  });
});

describe("which teams and roles a rule fits, by the church's own words", () => {
  it("reads a name's words the way people write them", () => {
    expect([...wordsOf("Children's Ministry")]).toEqual(["childrens", "ministry"]);
    expect(wordsOf("Pre-K Room")).toEqual(new Set(["pre-k", "pre", "k", "room"]));
    expect(wordsOf("NURSERY (9:30)")).toContain("nursery");
  });
  const all = LIBRARY;
  const cand = (id: string, name: string, roles: string[] = []): KidsCandidate => ({ id, name, words: [name, ...roles] });
  it("suggests one rule per team that fits, the first in the library's order, and none for a team already marked", () => {
    const teams = [cand("1", "Nursery"), cand("2", "Greeter"), cand("3", "Toddlers"), cand("4", "Kids Church", ["Elementary Leader"]), cand("5", "Infants, Nursery Helper")];
    const s = kidsSuggestions("planning-center", teams, new Set(["3"]), all);
    expect(s.map(x => [x.id, x.rule, x.text])).toEqual([
      ["1", "nursery-two-confirmed", "Nursery: at least 2 confirmed people at each service time."],
      ["4", "kids-two-confirmed", "Kids Church: at least 2 confirmed people at each service time."],
      ["5", "nursery-two-confirmed", "Infants, Nursery Helper: at least 2 confirmed people at each service time."],
    ]);
  });
  it("says each system's own count: B1 Church and Breeze count at each service", () => {
    expect(kidsSuggestions("b1", [cand("GRP-n", "Nursery Team", ["Nursery"])], new Set(), all)[0]!.text).toBe("Nursery Team: at least 2 confirmed people at each service.");
    expect(kidsSuggestions("breeze", [cand("nursery", "Nursery")], new Set(), all)[0]!.text).toBe("Nursery: at least 2 confirmed people at each service.");
  });
  it("suggests nothing once ten kids teams are marked, the most Ozzie checks", () => {
    const marked = new Set(Array.from({ length: KIDS_MAX_TEAMS }, (_, i) => String(100 + i)));
    expect(kidsSuggestions("planning-center", [cand("1", "Nursery")], marked, all)).toEqual([]);
  });
  it("never suggests a kids rule for a team that welcomes families at the door (review L6)", () => {
    expect(kidsSuggestions("planning-center", [cand("9", "Guest Services", ["Nursery Check-In"])], new Set())).toEqual([]);
    expect(kidsSuggestions("planning-center", [cand("9", "Nursery Greeters")], new Set(), all)).toEqual([]);
    expect(kidsSuggestions("breeze", [cand("nursery check-in", "Nursery Check-In")], new Set(), all)).toEqual([]);
    expect(kidsSuggestions("planning-center", [cand("1", "Nursery")], new Set())).toHaveLength(1);
  });
  it("leaves out only the names with an excluded word: a team still fits through its other names (re-review N1)", () => {
    for (const door of ["Nursery Check-In", "Nursery Greeter"]) {
      expect(kidsSuggestions("planning-center", [cand("1", "Nursery", [door])], new Set()).map(x => x.text))
        .toEqual(["Nursery: at least 2 confirmed people at each service time."]);
    }
    expect(kidsSuggestions("planning-center", [cand("9", "Guest Services", ["Nursery Check-In"])], new Set(), all)).toEqual([]);
    // B1 Church: a "Kids" team with a "Kids Check-In" role fits through "Kids" itself.
    expect(kidsSuggestions("b1", [cand("GRP-k", "Kids", ["Kids Check-In"])], new Set(), all).map(x => [x.rule, x.text]))
      .toEqual([["kids-two-confirmed", "Kids: at least 2 confirmed people at each service."]]);
    expect(kidsSuggestions("b1", [cand("GRP-k", "Kids Check-In", ["Kids Check-In"])], new Set(), all)).toEqual([]);
  });
  it("in the app, only the rules with the owner's yes", () => {
    const teams = [cand("1", "Nursery"), cand("3", "Toddlers")];
    expect(kidsSuggestions("planning-center", teams, new Set()).map(x => x.id)).toEqual(["1", "3"]);
    const waiting: LibraryRule[] = all.map(r => ({ ...r, owner_yes: null }));
    expect(kidsSuggestions("planning-center", teams, new Set(), offeredRules(waiting))).toEqual([]);
  });
});

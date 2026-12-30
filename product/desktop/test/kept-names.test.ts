// Every name of a role, room, follow-up, event or service that this device keeps past the check it came from is kept in
// (src/kept-names.ts; Codex review 19, #1): one made-up name in each store, as the app's own code writes it, and a list of
// every store the app has, which fails for a new one until it is said here whether it keeps a name. Fixed fictional data.
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
import { needKey } from "../../../core/src/sunday-brief.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { prepareAgentQuestion } from "../../../core/src/harness/index.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { LocalNames, type HarnessData } from "../../../core/src/harness/tools.js";
import { withKidsTeam } from "../../../core/src/kids-rules.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import { forgetKeptNames, keptNames, notJoined } from "../src/kept-names.js";
import { markKidsTeam } from "../src/kids-question.js";
import { partKey } from "../src/services-merge.js";
import { storesWithNames } from "./name-stores.js";

const kept = new Map<string, string>();
const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); },
  clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
beforeEach(() => { kept.clear(); forgetKeptNames(); vi.stubGlobal("localStorage", storage); });
afterEach(() => { vi.unstubAllGlobals(); });

/** Stores that keep no name of anything a check read: ids, times, counts, choices, a church's own name. */
const NO_NAMES = ["ozzie.card-names-notice.v1", "ozzie.church-in-use-seen.v1", "ozzie.church-system.let-go.v1", "ozzie.dev.loop", "ozzie.device-storage.unsent.v1",
  "ozzie.device-storage.watch-note.v1", "ozzie.finish-list.v1", "ozzie.genesis.form-counts.v1", "ozzie.ledger.checks.v1", "ozzie.ledger.found.v1", "ozzie.ledger.services.v1",
  "ozzie.ledger.system-parts.v1", "ozzie.ledger.systems.v1", "ozzie.moments.v1", "ozzie.operations-asked", "ozzie.phone.picked-service.v1", "ozzie.phone.start-cards.v1",
  "ozzie.proactive.everything.v1", "ozzie.proactive.prefs.v1", "ozzie.proactive.schedule.v1", "ozzie.proactive.seen.v1", "ozzie.proactive.system.everything.v1",
  "ozzie.proactive.system.schedule.v1", "ozzie.proactive.system.seen.v1", "ozzie.read-more.v1", "ozzie.responsibilities.church.v1", "ozzie.responsibilities.churches.v1",
  "ozzie.responsibilities.seen.v1", "ozzie.responsibilities.settled.v1", "ozzie.responsibilities.switch.v1", "ozzie.settings.v1", "ozzie.setup.v2", "ozzie.start-with-mac-asked.v1",
  "ozzie.stop-owed.v1", "ozzie.today.first-seen.v1", "ozzie.today.gone.v1", "ozzie.today.set-aside.v1", "ozzie.update.later.v1", "ozzie.your-name.v1",
  // The service another system's connection names is one of the services held (App.tsx systemServices).
  "ozzie.church-system.v1",
  // The page's own Android event listener and an event's name, not stores.
  "ozzie.backListener", "ozzie.church"];

const STORES = await storesWithNames();
/** Names with everything in them that what is kept puts between or around names itself (Codex review 20, #4). */
const SHAPES: [string, (name: string) => string][] = [["a dot", n => `${n} · East`], ["a comma", n => `${n}, East`], ["\"and\"", n => `${n} and Porch`], ["\"team\" last", n => `${n} team`],
  ["round brackets", n => `${n} (East)`], ["round brackets first", n => `(East) ${n}`], ["square brackets", n => `[East] ${n}`], ["a bracket never closed", n => `${n} [East`], ["braces", n => `{${n}}`],
  ["quotes", n => `${n} "Front" 'Row'`], ["a backslash", n => `${n} \\ East`], ["a dash", n => `${n} — East`], ["a number", n => `${n} #2`], ["\"because\"", n => `${n} because Easter`], ["all of them", n => `[A, "${n}" · (B) — C] team because {D}, and E`]];

describe("names kept past the check they came from (Codex review 19, #1)", () => {
  it.each(STORES.map(s => [s.title, s] as const))("%s: each name in it is one to keep in", (_title, { key, value, names }) => {
    kept.set(key, value);
    const said = keptNames();
    const all = [...said.roles, ...said.places.map(p => p.name), ...said.things.map(t => t.name)];
    for (const name of names) expect(all, name).toContain(name);
    // Told, shown or moved on from since: still not to be sent, until a Stop watching forgets it.
    kept.delete(key);
    expect(keptNames()).toBe(said);
    forgetKeptNames();
    expect(keptNames().roles).toEqual([]);
  });

  it.each(SHAPES)("a name with %s in it is kept in whole, whichever store it is in (Codex review 20, #4)", async (_shape, say) => {
    const missing: string[] = [];
    for (const { title, key, value, names } of await storesWithNames(say)) {
      kept.clear(); forgetKeptNames();
      kept.set(key, value);
      const said = keptNames(), all = [...said.roles, ...said.places.map(p => p.name), ...said.things.map(t => t.name)];
      missing.push(...names.filter(n => !all.includes(n)).map(n => `${title}: ${n}`));
    }
    expect(missing).toEqual([]);
  });

  it("every store the app has is one of those, or says here that it keeps none", () => {
    const src = new URL("../src/", import.meta.url);
    const stores = new Set(readdirSync(src).filter(f => /\.tsx?$/u.test(f)).flatMap(f => [...readFileSync(new URL(f, src), "utf8").matchAll(/["'`](ozzie\.[A-Za-z0-9.-]+)/gu)].map(m => m[1]!.replace(/\.$/u, ""))));
    for (const m of readFileSync(new URL("../../../core/src/sunday-decisions.ts", import.meta.url), "utf8").matchAll(/["'`](ozzie\.[A-Za-z0-9.-]+)/gu)) stores.add(m[1]!);
    const known = new Set([...NO_NAMES, ...STORES.map(s => /^ozzie\.[A-Za-z0-9.-]+/u.exec(s.key)![0])]);
    expect([...stores].filter(s => !known.has(s))).toEqual([]);
    expect([...known].filter(s => !stores.has(s))).toEqual([]);
  });

  it("the example's own are none of the church's, and the same names are the same object", () => {
    const key = needKey("9", "Courtyard Greeter");
    kept.set('ozzie.sunday-decisions.v1:["fictional","1","2"]', JSON.stringify([{ key, subject: { team_id: "9", name: "Courtyard Greeter" } }]));
    kept.set("ozzie.phone.skips.v1", JSON.stringify({ version: 1, skips: [{ church: '["fictional","1"]', key }] }));
    expect(keptNames().roles).toEqual([]);
    kept.set("ozzie.phone.skips.v1", JSON.stringify({ version: 1, skips: [{ church: '["church","1"]', key: `${partKey("2", key)}#2` }] }));
    const once = keptNames();
    expect(once.roles).toEqual(["Courtyard Greeter"]);
    kept.set("ozzie.today.gone.v1", "{}");
    expect(keptNames()).toBe(once);
  });

  // A kids team is called by its roles, put together for the screen: a question naming two of them is about two, as in 0.18.1, which kept no names in.
  it("a text that joins a team's roles is no role's name: every question of two or three of them is asked as if it weren't kept (Codex review 21, #5)", () => {
    const rules = { sundayLeads: [], checkInAfterSundaysInARow: 3 }, roles = ["Nursery", "Preschool", "Elementary", "Check-In Host"];
    const asked = (onPlan: readonly string[], said: readonly string[]) => {
      const capture = nov22Capture(), brief = buildSundayBrief(capture, rules, capture.completed_at);
      const data = { capture, brief: { ...brief, findings: [], positions: onPlan.map(name => ({ team_id: "900", name, remaining: 1, pending: 0, lead: "not-required" as const })) }, operations: null, decisions: [], rules, attention: null, granted: ["services"], mode: "live", connected: true,
        masked: new LocalNames(notJoined(said, onPlan), []) } as unknown as HarnessData;
      return (typed: string) => { const q = prepareAgentQuestion(new HarnessSession(), data, typed); return q.ok ? q.question : q.refusal; };
    };
    const joins = [" and ", " & ", ", ", " or ", ", and ", "/", " with ", " "], frames = ["@?", "@", "Is @ covered?", "Are @ ready?", "Who is on @?", "@ this week?", "How about @?"];
    let n = 0;
    for (const kids of [{ ...rules, ...withKidsTeam(rules, "900", 2, roles.join(", ")) }, markKidsTeam(rules, "900", roles.join(" and "))]) {
      kept.clear(); forgetKeptNames();
      kept.set("ozzie.rules.v1", JSON.stringify(kids));
      const now = asked(roles, keptNames().roles), then = asked(roles, []);
      for (const a of roles) for (const b of roles) if (a !== b) for (const c of [null, ...roles]) if (c !== a && c !== b) for (const j of joins) for (const f of frames) {
        const typed = f.replace("@", c ? `${a}${j === " and " ? ", " : j}${b}${j}${c}` : `${a}${j}${b}`);
        for (const q of [typed, typed.toLowerCase()]) { n++; if (now(q) !== then(q)) expect.soft(now(q), q).toBe(then(q)); }
      }
      // One of them on no plan now is still kept in, and is one of two.
      expect(asked(roles.slice(0, 2), keptNames().roles)("Is Preschool and Elementary covered?")).toMatch(/^Is \[Role \d+\] and \[Role \d+\] covered\?$/u);
    }
    expect(n).toBeGreaterThan(8000);
  });

  it("one whose own name joins two words is whole where the church calls a role that, or no piece is a role (Codex review 21, #5)", () => {
    kept.set("ozzie.rules.v1", JSON.stringify(withKidsTeam({ sundayLeads: [], checkInAfterSundaysInARow: 3 }, "900", 2, "Look and Learn, Nursery")));
    const said = keptNames().roles;
    expect(notJoined(said, ["Nursery"])).toEqual(expect.arrayContaining(["Look and Learn", "Look", "Learn", "Nursery"]));
    expect(notJoined(said, ["Nursery"])).not.toContain("Look and Learn, Nursery");
    expect(notJoined(said, ["Look", "Nursery"])).not.toContain("Look and Learn");
    expect(notJoined(said, ["Look", "Look and Learn"])).toContain("Look and Learn");
  });

  it("is still kept in whole where one of its pieces alone would be sent as typed: a number, a day, little words, a sign (Codex review 22, #2)", () => {
    const rules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
    const sent = (name: string, onPlan: readonly string[], typed: string) => {
      kept.clear(); forgetKeptNames();
      kept.set("ozzie.rules.v1", JSON.stringify(withKidsTeam(rules, "900", 2, name)));
      const capture = nov22Capture(), brief = buildSundayBrief(capture, rules, capture.completed_at), masked = new LocalNames(notJoined(keptNames().roles, onPlan), []);
      const q = prepareAgentQuestion(new HarnessSession(), { capture, brief: { ...brief, findings: [], positions: onPlan.map(role => ({ team_id: "900", name: role, remaining: 1, pending: 0, lead: "not-required" as const })) }, operations: null, decisions: [], rules, attention: null, granted: ["services"], mode: "live", connected: true, masked } as unknown as HarnessData, typed);
      return q.ok ? q.question : q.refusal;
    };
    for (const name of ["3 and 4", "3, 4", "Sunday and 2", "Sunday and Wednesday", "IT and AV", "Nursery and 2", "Nursery, 3", "Next Week and Nursery", "Sunday + and Nursery", "9:30 and Nursery"]) {
      const pieces = name.split(/, | and /u);
      // (Whichever of its pieces the church calls a role now: each, or all of them.)
      for (const onPlan of [...pieces.map(p => [p]), pieces, ["Greeter"]]) for (const typed of [name, name.toLowerCase()]) expect.soft(sent(name, onPlan, `Is ${typed} covered?`), `${name}, on the plan ${onPlan.join(" + ")}, typed ${typed}`).toMatch(/^Is \[Role \d+\] covered\?$/u);
    }
    expect(sent("3 and 4", ["3"], "Draft a note asking for help with 3 and 4.")).toMatch(/^Draft a note asking for help with \[Role \d+\]\.$/u);
    // Real roles, every one kept in by itself, are still asked about each.
    for (const name of ["Nursery and Preschool", "Nursery, Room 7", "Kids 1 and Kids 2"]) expect.soft(sent(name, name.split(/, | and /u), `Is ${name} covered?`), name).toMatch(/^Is \[Role \d+\](?:, | and )\[Role \d+\] covered\?$/u);
  });

  it("a rule about a whole team, from a rules file, has it by its roles too (Codex review 21, #5)", () => {
    const entry = (scope: object, team: string) => [{ type: "stop", id: "s1", kind: "needs-people", scope, labels: { team }, at: "2026-11-20T15:00:00Z" }];
    kept.set("ozzie.rules.v1", JSON.stringify({ feedback: entry({ team_id: "900" }, "Nursery, Preschool") }));
    expect(notJoined(keptNames().roles, ["Nursery"])).toEqual(["Nursery", "Preschool"]);
    kept.clear(); forgetKeptNames();
    kept.set("ozzie.rules.v1", JSON.stringify({ feedback: entry({ team_id: "900", position: "Cribs, Toys" }, "Cribs, Toys") }));
    expect(notJoined(keptNames().roles, ["Cribs"])).toEqual(["Cribs, Toys"]);
  });
});

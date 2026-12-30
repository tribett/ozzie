// Which services an answer covers, asked every way through `askOzzie` (Codex reviews 32 and 33; ask-ways.ts makes the cells and holds
// the rules). Every state, naming and way of asking is met by taking one cell in so many, both numbers sharing no factor with
// a list's length; all 87,465 of two services were run once, and passed. Fixed fictional data only.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { BACKGROUND_OFF, NO_KIDS_TEAM, NOTHING_IN_WHAT_WAS_READ, NOTHING_OPEN } from "../../../core/src/harness/compose.js";
import { bundledSkills } from "../../../core/src/harness/bundled-skills.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import * as bridge from "../src/harness-bridge.js";
import * as merge from "../src/services-merge.js";
import { ask, cellsOf, judge, NOW, typedOf, type App, type Cell } from "./ask-ways.js";

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) }); });
afterAll(() => { vi.useRealTimers(); });

describe("a question about any of the services watched (Codex review 32)", () => {
  it.each([[2, 43, 2657], [3, 1789, 2224]] as const)("says every open need of the %i services it is about, and no more than was read, however it names them", async (services, every, count) => {
    const app = { bridge, merge, build: buildSundayBrief, Session: HarnessSession, skills: await bundledSkills() } as unknown as App, wrong: string[] = [];
    let n = 0, ran = 0;
    for (const cell of cellsOf(services)) {
      if (n++ % every) continue;
      ran++;
      const now = await ask(app, cell);
      wrong.push(...judge(cell, now).map(w => `${typedOf(cell)} ${JSON.stringify(cell)}: ${w}`));
    }
    expect({ ran, wrong: wrong.slice(0, 10), of: wrong.length }).toEqual({ ran: count, wrong: [], of: 0 });
  }, 60_000);

  it("never names whose background check it is once it was skipped on a phone, where only decisions were asked (Codex review 41, #2)", async () => {
    const app = { bridge, merge, build: buildSundayBrief, Session: HarnessSession, skills: await bundledSkills() } as unknown as App, wrong: string[] = [];
    let ran = 0;
    for (const states of [["full", "check"], ["check", "full"], ["check", "check"], ["check", "look"], ["open", "check"]] as const) for (const same of [null, { at: 0, name: "Nursery" }, { at: 1, name: "Nursery" }]) for (const named of [[], [0], [1]]) for (const lower of [false, true]) {
      const cell: Cell = { states, same, marked: true, off: false, asks: "decision", named, service: false, lower }, { answered, said } = await ask(app, cell, { skip: "checks" });
      ran++;
      if (!answered || /Blake /u.test(said) || (/nothing (?:open )?that needs a decision/u.test(said) && !said.includes("Some findings are shown only"))) wrong.push(`${typedOf(cell)} ${JSON.stringify(cell)}: ${said.slice(0, 200)}`);
    }
    expect({ ran, wrong }).toEqual({ ran: 90, wrong: [] });
  });

  it("counts what is worth a look without what was skipped on a phone (Codex review 42)", async () => {
    const app = { bridge, merge, build: buildSundayBrief, Session: HarnessSession, skills: await bundledSkills() } as unknown as App, wrong: string[] = [];
    let ran = 0, said = 0;
    for (const states of [["full", "check"], ["check", "look"], ["look", "check"], ["check", "check"]] as const) for (const same of [null, { at: 0, name: "Youth Night" }, { at: 1, name: "Nursery" }, { at: 0, name: "Nursery" }]) for (const named of [[], [0], [1]]) for (const lower of [false, true]) for (const skip of ["looks", "all looks"] as const) {
      const cell: Cell = { states, same, marked: true, off: false, asks: "decision", named, service: false, lower }, got = await ask(app, cell, { skip });
      ran++;
      if (/are? worth a look\.|is worth a look\./u.test(got.said)) said++;
      wrong.push(...judge(cell, got).map(w => `${typedOf(cell)} ${skip} ${JSON.stringify(cell)}: ${w}`));
    }
    expect({ ran, wrong }).toEqual({ ran: 192, wrong: [] });
    expect(said).toBeGreaterThan(15);
  });

  it("answers from one check, never part of two, when a new one finishes while the AI is answering (Codex reviews 43 and 44)", async () => {
    const app = { bridge, merge, build: buildSundayBrief, Session: HarnessSession, skills: await bundledSkills() } as unknown as App, wrong: string[] = [];
    const states = ["open", "full", "look", "check", "failed", "unread"] as const, pairs = states.flatMap(a => states.map(b => [a, b] as const));
    let ran = 0, i = 0;
    for (const from of pairs) for (const then of pairs) for (const asks of ["decision", "who is on", "kids"] as const) for (const named of [[], [0], [1]]) {
      if (from.join() === then.join() || i++ % 7) continue;
      const cell: Cell = { states: from, same: null, marked: true, off: false, asks, named, service: false, lower: false }, got = await ask(app, cell, { then }), alone = await ask(app, cell);
      ran++;
      if (got.said !== alone.said) wrong.push(`${from.join()} then ${then.join()}, ${typedOf(cell)}: ${got.said.slice(0, 220)}`);
      wrong.push(...judge(cell, got).map(w => `${from.join()} then ${then.join()}, ${typedOf(cell)}: ${w}`));
    }
    expect({ ran, wrong }).toEqual({ ran: 1620, wrong: [] });
  });

  // The Nursery service's own kids team is called Youth Night, as the other service is: answered of that team alone, a Greeter at each went unsaid.
  it.each([
    { asks: "decision and checks", named: [0, 1], service: true, lower: false },
    { asks: "decision and checks", named: [1, 0], service: false, lower: true },
    { asks: "decision", named: [0], service: true, lower: true },
  ] as const)("a decision asked at a service whose name a kids team has too is every service's, never that team's alone: $asks, small letters $lower (Codex review 32, #1)", async asked => {
    const app = { bridge, merge, build: buildSundayBrief, Session: HarnessSession, skills: await bundledSkills() } as unknown as App;
    const { said } = await ask(app, { states: ["open", "open"], same: { at: 1, name: "Youth Night" }, marked: true, off: false, ...asked });
    for (const role of ["Greeter (Youth Night) at", "Little Lambs (Youth Night) at", "Greeter (Nursery) at", "Youth Night (Nursery) at"]) expect(said).toContain(role);
  });

  // Fully staffed, but one background check runs out on the day of Youth Night: Worth a look, so no decision, and only "nothing open" was said.
  it.each([
    [{ asks: "decision and checks of a team", named: [0] }, undefined], [{ asks: "decision and checks of a team", named: [1] }, undefined], [{ asks: "decision and checks", named: [0] }, undefined], [{ asks: "decision and checks", named: [] }, undefined],
    [{ asks: "checks", named: [] }, "Does everyone have a current background check?"],
  ] as const)("every open decision is said with what a question about background checks alone is told, whatever service it names: %j (Codex review 33, #1)", async (asked, typed) => {
    const app = { bridge, merge, build: buildSundayBrief, Session: HarnessSession, skills: await bundledSkills() } as unknown as App, cell = { states: ["look", "full"], same: null, marked: true, off: false, service: false, lower: false, ...asked } as const;
    const words = async (over: object) => (await ask(app, { ...cell, ...over }, typed ? { typed } : {})).said.split("\n");
    const on = await words({});
    expect(on.filter(l => l.startsWith("Worth a look: Blake Ashgrove's background check on file expires on your services. Scheduled for Little Lambs"))).toHaveLength(1);
    // With the rule off, or no kids team marked, no check was made: why is said, and nothing open only of what was read.
    for (const [over, why] of [[{ off: true }, BACKGROUND_OFF], [{ marked: false }, NO_KIDS_TEAM]] as const) {
      const said = await words(over);
      expect(said.filter(l => l === why)).toHaveLength(1);
      expect(said).toContain(NOTHING_IN_WHAT_WAS_READ);
      expect(said).not.toContain(NOTHING_OPEN);
    }
    // One that needs a decision is listed once, with the rest.
    expect((await words({ states: ["open", "full"] })).filter(l => l.includes("Blake Ashgrove's background check"))).toHaveLength(1);
  });

  // Each kind of character cleaning a question changes (ask.ts `clean`), in a service's recorded name; and the name it leaves.
  const RECORDED = [["Sunday Morning [Online]", "Sunday Morning (Online)"], ["[Online] Sunday Morning", "(Online) Sunday Morning"], ["Ｓｕｎｄａｙ Morning Online", "Sunday Morning Online"], ["Sunday Morning （Online）", "Sunday Morning (Online)"], ["Sunday\u200b Morning Online", "Sunday Morning Online"], ["Sun\u00adday Morning Online", "Sunday Morning Online"],
    ["Sunday\u00a0Morning Online", "Sunday Morning Online"], ["Sunday  Morning Online", "Sunday Morning Online"], ["Children\u2019s Morning Online", "Children's Morning Online"], ["Sunday\nMorning [Online]", "Sunday Morning (Online)"], ["Sunday Morning\nOnline", "Sunday Morning Online"], ["Harbor\nWorship", "Harbor Worship"]] as const;
  it.each(RECORDED)("a service recorded as %j is asked about as %j is, read, unread or passed, alone or beside another (Codex review 33, #2)", async (recorded, plain) => {
    const app = { bridge, merge, build: buildSundayBrief, Session: HarnessSession, skills: await bundledSkills() } as unknown as App, wrong: string[] = [];
    // (A role's service stands in brackets, or after a dash where its name has round ones; sunday-brief.ts roleWithService.)
    const as = (said: string, name: string) => said.replaceAll(` (${name})`, ` — ${name}`).replaceAll(name, plain);
    let ran = 0;
    for (const states of [["open", "open"], ["unread", "open"], ["passed", "open"], ["unread", "passed"], ["passed", "unread"]] as const) for (const asks of ["decision", "decision and checks", "checks", "kids", "who is on"] as const) for (const way of [(n: string) => n, (n: string) => `the ${n} service`, (n: string) => `${n} and Nursery`, (n: string) => `Nursery and the ${n} service`]) {
      const cell: Cell = { states, same: null, marked: true, off: false, asks, named: [], service: false, lower: false }, typedAs = (n: string) => typedOf(cell).replace(/(?=[?,])/u, () => ` at ${way(n)}`);
      const want = await ask(app, cell, { names: [plain, "Nursery"], typed: typedAs(plain) });
      for (const name of [recorded, plain]) {
        ran++;
        const got = await ask(app, cell, { names: [recorded, "Nursery"], typed: typedAs(name) });
        if (got.answered !== want.answered || as(got.said, recorded) !== as(want.said, plain)) wrong.push(`${typedAs(name)} (${states}): ${got.said}`);
      }
    }
    expect({ ran, wrong: wrong.slice(0, 3), of: wrong.length }).toEqual({ ran: 200, wrong: [], of: 0 });
    // And while it is the only one watched.
    for (const name of [recorded, plain]) expect(bridge.namesOnlyService({ capture: null }, `What needs a decision at ${name}?`, recorded)).toBe(true);
  });

  // Typed as people type them: without the signs a name is recorded with, joined otherwise, or in small letters; beside a service that has some of its words, or the first ones as its whole name.
  it.each([
    ["Sunday Morning [Online]", ["Sunday Morning Online", "Sunday Morning, Online", "Sunday Morning - Online", "Sunday Morning (online)", "SUNDAY MORNING ONLINE"], ["Nursery", "Sunday Morning", "Online Prayer"]],
    ["Praise & Prayer", ["Praise and Prayer", "Praise + Prayer", "PRAISE & PRAYER"], ["Nursery", "Prayer", "Morning Prayer"]],
    ["Harbor Chapel - East", ["Harbor Chapel East", "Harbor Chapel (East)", "Harbor Chapel, East"], ["Nursery", "Harbor Chapel", "East Side", "Harbor Chapel - West"]],
    // Two names that begin, or end, alike, or share a time: the words they share are no second service (Codex reviews 35 and 36).
    ["North Campus 9:30 AM", ["North Campus - 9:30 AM", "North Campus, 9:30 AM", "North - Campus 9:30 AM", "North Campus 9:30AM"], ["Nursery", "South Campus 9 AM", "North Campus 9 AM", "Campus 9 Prayer"]],
    ["North Campus 9AM", ["North Campus - 9AM", "North Campus - 9 AM", "North Campus 9 AM"], ["Nursery", "South Campus 9 AM", "South Campus 9AM"]],
    ["North Campus 9 AM", ["North Campus - 9 AM", "North Campus, 9 AM", "North Campus (9 AM)", "North Campus: 9 AM", "North Campus 9AM", "north campus - 9 am", "North-Campus 9 AM"], ["Nursery", "North Campus 11 AM", "South Campus 9 AM"]],
    // One's whole name is as long as a part of the other's, or stands in it with no sign beside it (Codex review 37, #1).
    ["Youth & Worship", ["Youth + Worship", "Youth and Worship", "Youth Worship"], ["Nursery", "Youth Worship Night", "Worship Night"]],
    ["\u{1F3B8} Youth & Worship", ["Youth + Worship", "Youth Worship"], ["Youth Worship Night"]],
    ["North Campus 9 AM", ["North Campus (9 AM)", "North (Campus 9 AM)"], ["South Campus (9 AM)", "South Campus 9 AM"]],
    ["Youth Worship Night", ["Youth - Worship Night", "Youth, Worship Night", "Youth-Worship Night"], ["Nursery", "Youth & Worship", "Worship"]],
    ["Youth Night", ["Youth-Night", "YOUTH NIGHT"], ["Nursery", "Youth", "Night Prayer", "Youth Choir"]],
    ["St. Bride's Evensong", ["St. Brides Evensong", "St Bride's Evensong", "St Brides Evensong"], ["Nursery", "Evensong", "Evensong Choir"]],
  ] as const)("%j, not read or passed, is asked about however it is typed, never another service's openings (Codex reviews 34, #1, and 35 to 38)", async (recorded, typings, others) => {
    const app = { bridge, merge, build: buildSundayBrief, Session: HarnessSession, skills: await bundledSkills() } as unknown as App, wrong: string[] = [];
    for (const state of ["unread", "passed"] as const) for (const other of others) for (const asks of ["decision", "checks", "decision and checks"] as const) {
      const cell: Cell = { states: [state, "open"], same: null, marked: true, off: false, asks, named: [], service: false, lower: false };
      const said = (name: string) => ask(app, cell, { names: [recorded, other], typed: typedOf(cell).replace(/(?=[?,])/u, () => ` at ${name}`) });
      const want = await said(recorded);
      if (want.answered || !want.said.includes(state === "unread" ? "hasn't read that service" : `waiting for the next ${recorded} plan`)) wrong.push(`${recorded} (${state}) beside ${other}, ${asks}: ${want.said}`);
      // (With a sign the name isn't recorded with beside the read one's whole name, it may be both: about every service, below.)
      for (const name of typings.filter(n => !(recorded.includes(other) && /[,(]| - /u.test(n)))) { const got = await said(name); if (got.answered || got.said !== want.said) wrong.push(`${name} (${state}) beside ${other}, ${asks}: ${got.said.slice(0, 160)}`); }
      // Two sentences are no one name: about every service.
      if (recorded.startsWith("Sunday") && other === "Sunday Morning") { const got = await said("Sunday Morning? Is it Online"); if (!got.answered) wrong.push(`two sentences (${state}, ${asks}): ${got.said}`); }
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});

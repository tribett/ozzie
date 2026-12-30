// @vitest-environment node
// One named state for each service watched (watched-state.ts), from every combination of the facts, and what is said of it.
import { describe, expect, it } from "vitest";
import { allWaiting, CONNECT_TO_CHECK, isCounted, isOver, isUnread, isWaiting, noneCounted, uncountedLine, watchedState, type WatchedFacts, type WatchedState } from "../src/watched-state.js";

const NOTHING: WatchedFacts = { example: false, signedOut: false, check: null, over: false, nothingNewer: false, reading: false };
const state = (f: Partial<WatchedFacts>) => watchedState({ ...NOTHING, ...f });

describe("what one service watched is", () => {
  it.each<[string, Partial<WatchedFacts>, WatchedState]>([
    ["nothing held of it", {}, "unread"],
    ["its plan being read", { reading: true }, "checking"],
    ["its check, its day ahead", { check: "ahead" }, "counts"],
    ["the same, being read again", { check: "ahead", reading: true }, "counts"],
    ["the same, signed out", { check: "ahead", signedOut: true }, "counts"],
    ["the check places it later than what was kept", { check: "ahead", over: true, nothingNewer: true }, "counts"],
    ["its check's day passed, not answered yet", { check: "passed" }, "passed"],
    ["its check's day passed, nothing newer", { check: "passed", nothingNewer: true }, "waiting"],
    ["no check, its kept day passed", { over: true }, "passed"],
    ["no check, its kept day passed, nothing newer", { over: true, nothingNewer: true }, "waiting"],
    ["passed and signed out", { check: "passed", signedOut: true }, "signed-out"],
    ["passed, nothing newer when it was last asked, then signed out", { over: true, nothingNewer: true, signedOut: true }, "signed-out"],
    ["the example open over any of them", { example: true, check: "passed", signedOut: true, nothingNewer: true }, "example"],
  ])("%s", (_name, facts, expected) => { expect(state(facts)).toBe(expected); });

  it("says the same of each to everything that asks", () => {
    const table: Record<WatchedState, [counted: boolean, over: boolean, waiting: boolean, unread: boolean]> = {
      example: [true, false, false, false], counts: [true, false, false, false], waiting: [false, true, true, false], passed: [false, true, true, true],
      "signed-out": [false, true, false, true], checking: [false, false, false, true], unread: [false, false, false, true],
    };
    for (const [s, says] of Object.entries(table) as [WatchedState, boolean[]][]) expect([isCounted(s), isOver(s), isWaiting(s), isUnread(s)], s).toEqual(says);
  });

  it("whatever the facts, a service neither counted nor known to have nothing newer is never vouched for", () => {
    for (const example of [false, true]) for (const signedOut of [false, true]) for (const check of ["ahead", "passed", null] as const)
      for (const over of [false, true]) for (const nothingNewer of [false, true]) for (const reading of [false, true]) {
        const s = watchedState({ example, signedOut, check, over, nothingNewer, reading });
        if (!isUnread(s)) expect(example || check === "ahead" || (nothingNewer && !signedOut && (check === "passed" || over))).toBe(true);
        if (isWaiting(s)) expect(signedOut || example).toBe(false);
      }
  });

  it("the waiting line is said for them all only when every one waits", () => {
    expect(allWaiting(["waiting"])).toBe(true);
    expect(allWaiting(["waiting", "passed"])).toBe(true);
    for (const other of ["example", "counts", "checking", "unread", "signed-out"] as const) expect(allWaiting(["waiting", other]), other).toBe(false);
    expect(allWaiting([])).toBe(false);
  });

  const WAITS = (name: string) => `Ozzie is waiting for the next ${name} plan in Planning Center.`, unread = (name: string | null) => `${name} hasn't been checked yet.`;
  /** What is said of one in each state, with its own check held and not: null where nothing was read of it (or it counts). */
  const SAID: Record<WatchedState, [held: string | null, notHeld: string | null]> = {
    example: [null, null], counts: [null, null], waiting: [WAITS("Early"), WAITS("Early")], passed: [WAITS("Early"), WAITS("Early")],
    "signed-out": [CONNECT_TO_CHECK, null], checking: [null, null], unread: [null, null],
  };
  const all = (Object.keys(SAID) as WatchedState[]).flatMap(state => [true, false].map(held => ({ state, held })));
  it.each(all)("$state, its check held: $held: its own line, alone and as the only one watched", ({ state, held }) => {
    const said = SAID[state][held ? 0 : 1];
    expect(uncountedLine({ name: "Early", state, held })).toBe(said);
    expect(noneCounted([{ name: "Early", state, held }], unread)).toBe(said);
  });
  it("says of two in any states each one's own line, and that nothing was read only when nothing was", () => {
    for (const a of all) for (const b of all) {
      const two = [{ name: "Early", ...a }, { name: "Late", ...b }], said = noneCounted(two, unread), where = JSON.stringify([a, b]);
      const own = two.map(one => uncountedLine(one));
      if (two.some(one => isCounted(one.state)) || own.every(line => line === null)) { expect(said, where).toBeNull(); continue; }
      // Every one waiting is said once, by the first one's line, as one service's is.
      if (allWaiting([a.state, b.state])) { expect(said, where).toBe(WAITS("Early")); continue; }
      two.forEach((one, i) => expect(said, where).toContain(own[i] ?? unread(one.name)));
      expect(said!.split(CONNECT_TO_CHECK).length, where).toBeLessThanOrEqual(2);
      expect(said!.includes("Ozzie is checking Planning Center now."), where).toBe([a.state, b.state].includes("checking"));
    }
  });
});

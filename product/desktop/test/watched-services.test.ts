// The services Ozzie watches besides the one Settings names (owner decision 2026-11-19), kept per church. Fixed data.
import { describe, expect, it } from "vitest";
import { addService, alsoWatched, MAX_PLANS, MAX_WATCHED, movedOn, newestPlans, PAST_KEPT, putBackWatched, readDay, removeService, removeWatched, stopsOwed, type AlsoWatched } from "../src/watched-services.js";
import { KEEP_SUNDAYS } from "../../../core/src/sunday-decisions.js";
import type { KeyValueStore } from "../src/proactive.js";
import { watchedDayOf } from "../src/watched-day.js";

const memory = (): KeyValueStore & { raw: Map<string, string> } => { const raw = new Map<string, string>(); return { raw, get: k => raw.get(k) ?? null, set: (k, v) => { raw.set(k, v); } }; };
const youth = { serviceTypeId: "2200", name: "Youth Night", plan: { id: "93000001", sort_date: "2026-11-25T19:00:00Z", times: ["2026-11-26T00:00:00Z"] } };
const choir = { serviceTypeId: "2300", name: "Choir", plan: { id: "93000002", sort_date: "2026-11-24T19:00:00Z", times: [] } };
const prayer = { serviceTypeId: "2400", name: "Prayer", plan: { id: "93000003", sort_date: "2026-11-23T19:00:00Z", times: [] } };
const fifth = { serviceTypeId: "2500", name: "Fifth", plan: { id: "93000004", sort_date: "2026-11-23T19:00:00Z", times: [] } };
const ZONE = "America/New_York";

describe("the services Ozzie watches besides Settings' own", () => {
  it("adds one with its next plan, never the one Settings names, never twice, and never more than four in all", () => {
    let list: AlsoWatched[] = [];
    list = addService(list, youth, "1500", ZONE)!;
    expect(list).toEqual([{ serviceTypeId: "2200", planId: "93000001", name: "Youth Night", sort_date: "2026-11-25T19:00:00Z", times: ["2026-11-26T00:00:00Z"], zone: ZONE, past: [] }]);
    expect(addService(list, youth, "1500", ZONE)).toBeNull();
    expect(addService(list, { ...choir, serviceTypeId: "1500" }, "1500", ZONE)).toBeNull();
    expect(addService(list, { ...choir, plan: null }, "1500", ZONE)).toBeNull();
    list = addService(addService(list, choir, "1500", ZONE)!, prayer, "1500", ZONE)!;
    expect(list).toHaveLength(MAX_WATCHED - 1);
    expect(addService(list, fifth, "1500", ZONE)).toBeNull();
  });

  it("remembers enough earlier plans for the decisions kept, for a service with up to eight plans a week, and no more", () => {
    expect(PAST_KEPT).toBe(KEEP_SUNDAYS * 8);
    let list = addService([], youth, "1500", ZONE)!;
    for (let n = 1; n <= PAST_KEPT + 5; n++) {
      list = movedOn(list, "2200", list[0]!.planId, { id: String(93100000 + n), sort_date: "2026-12-02T19:00:00Z", times: [] }, ZONE);
    }
    expect(list[0]!.past).toHaveLength(PAST_KEPT);
    expect(list[0]!.past[0]).toBe(String(93100000 + PAST_KEPT + 4));
    // All of them (and the plan watched now) go to Stop watching, within what native takes (128 plans).
    expect(removeService(list, "2200").plans).toHaveLength(PAST_KEPT + 1);
    expect(PAST_KEPT + 1).toBeLessThanOrEqual(128);
    // A stored list keeps as many.
    const store = memory();
    const kept = alsoWatched(store);
    kept.set("1001", list);
    expect(kept.get("1001")[0]!.past).toHaveLength(PAST_KEPT);
  });

  it("moves one on to its next plan, remembering the passed plan so its saved checks can be forgotten with it", () => {
    const list = addService([], youth, "1500", ZONE)!;
    const next = { id: "93000010", sort_date: "2026-12-02T19:00:00Z", times: ["2026-12-03T00:00:00Z"] };
    const moved = movedOn(list, "2200", "93000001", next, ZONE);
    expect(moved[0]).toMatchObject({ planId: "93000010", sort_date: next.sort_date, times: next.times, past: ["93000001"] });
    // Only from the plan it watched: a move decided on an older plan changes nothing.
    expect(movedOn(moved, "2200", "93000001", { ...next, id: "93000011" }, ZONE)[0]!.planId).toBe("93000010");
    // The same plan given a later day: no plan of the past, and since when, until a check has read it (Codex review 4, M1).
    const since = "2026-11-26T15:00:00.000Z", again = movedOn(moved, "2200", "93000010", { ...next, sort_date: "2026-12-09T19:00:00Z" }, ZONE, since);
    expect(again[0]).toMatchObject({ planId: "93000010", past: moved[0]!.past, since });
    expect(movedOn(again, "2200", "93000010", { ...next, id: "93000012" }, ZONE)[0]).not.toHaveProperty("since");
    const store = memory();
    alsoWatched(store).set("1001", again);
    expect(alsoWatched(store).get("1001")[0]!.since).toBe(since);
    expect(readDay(again, "93000010", again[0]!.sort_date, again[0]!.times, ZONE)[0]).not.toHaveProperty("since");
    expect(removeService(moved, "2200")).toEqual({ list: [], plans: ["93000010", "93000001"] });
    expect(removeService(moved, "9999")).toEqual({ list: moved, plans: [] });
  });

  it("keeps what a check read of a plan's day, and hands back the same list when nothing changed", () => {
    const list = addService([], youth, "1500", ZONE)!;
    expect(readDay(list, "93000001", youth.plan.sort_date, youth.plan.times, ZONE)).toBe(list);
    const read = readDay(list, "93000001", youth.plan.sort_date, ["2026-11-26T00:00:00Z", "2026-11-26T02:00:00Z"], ZONE);
    expect(read).not.toBe(list);
    expect(read[0]!.times).toHaveLength(2);
    // A read that couldn't place the plan never forgets its day (review L5).
    expect(readDay(read, "93000001", null, [], null)).toBe(read);
    expect(readDay(read, "93000001", null, [], "America/Chicago")[0]).toMatchObject({ sort_date: youth.plan.sort_date, times: read[0]!.times, zone: "America/Chicago" });
  });

  it("a check that read the plan with no service time left on it lets the ones kept go (Codex review 2, M8)", () => {
    const list = addService([], youth, "1500", ZONE)!;
    expect(list[0]!.times.length).toBeGreaterThan(0);
    const read = readDay(list, "93000001", youth.plan.sort_date, [], ZONE);
    expect(read[0]).toMatchObject({ sort_date: youth.plan.sort_date, times: [] });
    expect(readDay(read, "93000001", youth.plan.sort_date, [], ZONE)).toBe(read);
  });

  it("the last service time of a long plan is kept, however many come before it, so its last day is known when its times can't be read (Codex review 2, M9)", () => {
    const starts = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse("2026-11-21T13:00:00Z") + i * 1_800_000).toISOString());
    const last = "2026-11-23T01:00:00.000Z", store = memory(), kept = alsoWatched(store);
    for (const n of [12, 24, 60]) {
      const times = [...starts(n), last], list = addService([], youth, "1500", ZONE)!;
      const read = readDay(list, "93000001", youth.plan.sort_date, times, ZONE);
      expect(read[0]!.times.at(-1), `${n}`).toBe(last);
      expect(read[0]!.times[0]).toBe(times[0]);
      expect(readDay(read, "93000001", youth.plan.sort_date, times, ZONE)).toBe(read);
      kept.set("1001", read);
      expect(kept.get("1001")[0]!.times).toEqual(read[0]!.times);
      expect(watchedDayOf(JSON.stringify({ planId: "9", sort_date: null, times, zone: null, service: null }), "9")!.times).toEqual(read[0]!.times);
    }
  });

  it("is kept per church: another church's list is never read, and anything malformed is left out", () => {
    const store = memory(), kept = alsoWatched(store);
    kept.set("1001", addService([], youth, "1500", ZONE)!);
    expect(kept.get("1001").map(s => s.name)).toEqual(["Youth Night"]);
    expect(kept.get("1002")).toEqual([]);
    expect(kept.get("not an id")).toEqual([]);
    store.raw.set("ozzie.also-watched.v1", JSON.stringify({ organization: "1001", services: [{ serviceTypeId: "x", planId: "1" }, { ...youth, planId: "93000001", times: ["nope"], past: ["93000001", "bad"] }, 7] }));
    expect(kept.get("1001")).toEqual([{ serviceTypeId: "2200", planId: "93000001", name: "Youth Night", sort_date: null, times: [], zone: null, past: [] }]);
    store.raw.set("ozzie.also-watched.v1", "not json");
    expect(kept.get("1001")).toEqual([]);
  });

  it("takes a service off only its own church's list, and never writes over a list it couldn't read", () => {
    const store = memory(), kept = alsoWatched(store);
    const other = { ...youth, serviceTypeId: "2300", name: "Prayer" };
    kept.set("1001", addService(addService([], youth, "1500", ZONE)!, other, "1500", ZONE)!);
    const before = store.raw.get("ozzie.also-watched.v1");
    // Reads fail for a moment: refused, nothing written (the other service isn't lost).
    expect(removeWatched({ get: () => { throw new Error("busy"); }, set: (k, v) => store.set(k, v) }, "1001", "2200")).toBe(false);
    expect(store.raw.get("ozzie.also-watched.v1")).toBe(before);
    // Another church's list: it doesn't list the service there, and is left as it is.
    expect(removeWatched(store, "1002", "2200")).toBe(true);
    expect(store.raw.get("ozzie.also-watched.v1")).toBe(before);
    // Its own: the rest stay.
    expect(removeWatched(store, "1001", "2200")).toBe(true);
    expect(kept.get("1001").map(s => s.serviceTypeId)).toEqual(["2300"]);
    // A store that keeps nothing: still listed, so refused.
    expect(removeWatched({ get: k => store.get(k), set: () => {} }, "1001", "2300")).toBe(false);
  });

  it("never writes over a list whose second read fails, taking a service off or putting one back", () => {
    const store = memory(), kept = alsoWatched(store);
    const other = { ...youth, serviceTypeId: "2300", name: "Prayer" };
    const both = addService(addService([], youth, "1500", ZONE)!, other, "1500", ZONE)!;
    // Reads that work once, then fail: the list is written from the one read (the other service stays), and a read-back
    // that fails answers not done.
    const once = () => { let n = 0; return { get: (k: string) => { if (++n > 1) throw new Error("busy"); return store.get(k); }, set: (k: string, v: string) => store.set(k, v) }; };
    kept.set("1001", both);
    expect(removeWatched(once(), "1001", "2200")).toBe(false);
    expect(kept.get("1001").map(s => s.serviceTypeId)).toEqual(["2300"]);
    expect(putBackWatched(once(), "1001", both[0]!)).toBe(false);
    expect(kept.get("1001").map(s => s.serviceTypeId)).toEqual(["2300", "2200"]);
  });

  it("puts a service back only into its own church's list, never over another church's", () => {
    const store = memory(), kept = alsoWatched(store);
    const [one] = addService([], youth, "1500", ZONE)!;
    // Still that church's list (empty after Stop watching): back it goes, once.
    kept.set("1001", []);
    putBackWatched(store, "1001", one!);
    putBackWatched(store, "1001", one!);
    expect(kept.get("1001").map(s => s.serviceTypeId)).toEqual([one!.serviceTypeId]);
    // Another church's list is kept now: left exactly as it is.
    kept.set("1002", []);
    const before = store.raw.get("ozzie.also-watched.v1");
    putBackWatched(store, "1001", one!);
    expect(store.raw.get("ozzie.also-watched.v1")).toBe(before);
    expect(kept.get("1001")).toEqual([]);
    // Nothing kept, or unreadable: nothing written.
    store.raw.delete("ozzie.also-watched.v1");
    putBackWatched(store, "1001", one!);
    expect(store.raw.has("ozzie.also-watched.v1")).toBe(false);
    store.raw.set("ozzie.also-watched.v1", "not json");
    putBackWatched(store, "1001", one!);
    expect(store.raw.get("ozzie.also-watched.v1")).toBe("not json");
  });

  it("keeps the Stop watchings not finished, per church, ids only, every plan noted, until each is dropped", () => {
    const store = memory(), owed = stopsOwed(store);
    expect(owed.get("1001")).toEqual([]);
    expect(owed.add("1001", { serviceTypeId: "1700", plans: ["93999990", "bad", "94000001"] })).toBe(true);
    // Noted again: every plan noted before is still there, newest first.
    expect(owed.add("1001", { serviceTypeId: "1700", plans: ["94000002"] })).toBe(true);
    expect(owed.add("2002", { serviceTypeId: "1800", plans: [] })).toBe(true);
    expect(owed.get("1001")).toEqual([{ serviceTypeId: "1700", plans: ["94000002", "94000001", "93999990"] }]);
    expect(owed.get("2002")).toEqual([{ serviceTypeId: "1800", plans: [] }]);
    expect(owed.add("not an id", { serviceTypeId: "1700", plans: [] })).toBe(false);
    expect(owed.add("1001", { serviceTypeId: "x", plans: [] })).toBe(false);
    expect(owed.get("1001")).toHaveLength(1);
    // Kept (watched again): its plans stay, and a later Stop watching of it notes them all, as owed again.
    owed.keep("1001", "1700");
    expect(owed.get("1001")).toEqual([{ serviceTypeId: "1700", plans: ["94000002", "94000001", "93999990"], kept: true }]);
    expect(owed.add("1001", { serviceTypeId: "1700", plans: ["94000003"] })).toBe(true);
    expect(owed.get("1001")).toEqual([{ serviceTypeId: "1700", plans: ["94000003", "94000002", "94000001", "93999990"] }]);
    owed.drop("1001", "1700");
    expect(owed.get("1001")).toEqual([]);
    expect(owed.get("2002")).toHaveLength(1);
    owed.drop("2002", "1800");
    expect(JSON.parse(store.raw.get("ozzie.stop-owed.v1")!)).toEqual([]);
    // Unreadable or malformed: none.
    store.raw.set("ozzie.stop-owed.v1", "not json");
    expect(owed.get("1001")).toEqual([]);
    store.raw.set("ozzie.stop-owed.v1", JSON.stringify({ "1001": [{ serviceTypeId: "1700", plans: ["1"] }] }));
    expect(owed.get("1001")).toEqual([]);
    store.raw.set("ozzie.stop-owed.v1", JSON.stringify([{ organization: "1001", owed: [{ serviceTypeId: "1700", plans: ["1", 2], kept: "yes" }, { serviceTypeId: "1700", plans: ["2"] }, { serviceTypeId: "y" }, 7] }, { organization: "x", owed: [] }, { organization: "1001", owed: [] }, 7]));
    expect(owed.get("1001")).toEqual([{ serviceTypeId: "1700", plans: ["1"] }]);
  });

  it("makes room for a Stop watching only by letting a kept note go, never an owed one, and says when it can't", () => {
    const store = memory(), owed = stopsOwed(store);
    // Twice as many as can be watched, per church: one more only in place of the oldest kept one.
    for (let i = 0; i < MAX_WATCHED * 2; i++) expect(owed.add("3003", { serviceTypeId: String(1000 + i), plans: [String(90000000 + i)] })).toBe(true);
    expect(owed.add("3003", { serviceTypeId: "2000", plans: [] })).toBe(false);
    owed.keep("3003", "1001"); owed.keep("3003", "1002");
    expect(owed.add("3003", { serviceTypeId: "2000", plans: [] })).toBe(true);
    expect(owed.get("3003").map(o => o.serviceTypeId)).not.toContain("1001");
    expect(owed.get("3003").map(o => o.serviceTypeId)).toContain("1002");
    expect(owed.get("3003").filter(o => !o.kept)).toHaveLength(MAX_WATCHED * 2 - 1);
    // Eight churches: a ninth only in place of one whose notes are all kept.
    owed.drop("3003", "2000");
    for (let c = 1; c < 8; c++) expect(owed.add(String(4000 + c), { serviceTypeId: "1700", plans: [] })).toBe(true);
    expect(owed.add("5005", { serviceTypeId: "1700", plans: [] })).toBe(false);
    owed.keep("4001", "1700");
    expect(owed.add("5005", { serviceTypeId: "1700", plans: [] })).toBe(true);
    expect(owed.get("4001")).toEqual([]);
    expect(owed.get("3003").length).toBeGreaterThan(0);
    // The church let go is the one noted longest ago whose notes are all kept, not the lowest id.
    const aged = stopsOwed(memory());
    for (const org of ["9001", "1002", "2003", "2004", "2005", "2006", "2007", "2008"]) aged.add(org, { serviceTypeId: "1700", plans: [] });
    aged.keep("9001", "1700"); aged.keep("1002", "1700");
    expect(aged.add("3009", { serviceTypeId: "1700", plans: [] })).toBe(true);
    expect(aged.get("9001")).toEqual([]);
    expect(aged.get("1002")).toHaveLength(1);
    // Noted again, a church becomes the one noted last.
    aged.add("1002", { serviceTypeId: "1800", plans: [] }); aged.keep("1002", "1800");
    aged.keep("2003", "1700");
    expect(aged.add("3010", { serviceTypeId: "1700", plans: [] })).toBe(true);
    expect(aged.get("2003")).toEqual([]);
    expect(aged.get("1002")).toHaveLength(2);
    // A store that keeps nothing: refused.
    const blocked = stopsOwed({ get: () => null, set: () => {} });
    expect(blocked.add("1001", { serviceTypeId: "1700", plans: [] })).toBe(false);
  });

  it("answers every plan a note now holds as read back with it, or null when it isn't noted", () => {
    const store = memory(), owed = stopsOwed(store);
    expect(owed.addNoted("1001", { serviceTypeId: "1700", plans: ["94000001"] })).toEqual(["94000001"]);
    expect(owed.addNoted("1001", { serviceTypeId: "1700", plans: ["94000002"] })).toEqual(["94000002", "94000001"]);
    // Its read back fails: not noted, as far as the caller knows.
    let reads = 0;
    const late = stopsOwed({ get: k => { if (++reads === 2) throw new Error("busy"); return store.get(k); }, set: (k, v) => store.set(k, v) });
    expect(late.addNoted("1001", { serviceTypeId: "1800", plans: [] })).toBeNull();
    expect(owed.add("bad", { serviceTypeId: "1700", plans: [] })).toBe(false);
  });

  it("never writes over notes it couldn't read: a read that fails refuses the note and changes nothing", () => {
    const store = memory(), owed = stopsOwed(store);
    expect(owed.add("1001", { serviceTypeId: "1700", plans: ["94000001"] })).toBe(true);
    expect(owed.add("2002", { serviceTypeId: "1800", plans: ["95000001"] })).toBe(true);
    const before = store.raw.get("ozzie.stop-owed.v1");
    // Reads fail for a moment; writes still work.
    const flaky = stopsOwed({ get: () => { throw new Error("busy"); }, set: (k, v) => store.set(k, v) });
    expect(flaky.add("1001", { serviceTypeId: "1900", plans: [] })).toBe(false);
    flaky.keep("1001", "1700");
    flaky.drop("2002", "1800");
    expect(flaky.get("1001")).toEqual([]);
    expect(store.raw.get("ozzie.stop-owed.v1")).toBe(before);
  });

  it("keeps the newest plans, each once, ids only, as many as asked for (native takes MAX_PLANS)", () => {
    expect(newestPlans(["93999990", "94000001", "bad", "94000001", "100000000000000000001"])).toEqual(["100000000000000000001", "94000001", "93999990"]);
    const many = Array.from({ length: MAX_PLANS + 10 }, (_, i) => String(90000000 + i));
    const kept = newestPlans(many, MAX_PLANS);
    expect(kept).toHaveLength(MAX_PLANS);
    expect(kept[0]).toBe(String(90000000 + MAX_PLANS + 9));
    expect(kept).not.toContain("90000000");
  });

  it("puts a service back only with room for it, and says so only once it reads back as watched", () => {
    const store = memory(), kept = alsoWatched(store);
    const [a] = addService([], youth, "1500", ZONE)!;
    const others = [1, 2, 3].map(i => ({ ...a!, serviceTypeId: String(1800 + i), planId: String(95000000 + i) }));
    kept.set("1001", others.slice(0, MAX_WATCHED - 1));
    expect(putBackWatched(store, "1001", a!)).toBe(false);
    expect(kept.get("1001").map(s => s.serviceTypeId)).toEqual(others.slice(0, MAX_WATCHED - 1).map(s => s.serviceTypeId));
    kept.set("1001", others.slice(0, 1));
    expect(putBackWatched(store, "1001", a!)).toBe(true);
    expect(kept.get("1001").map(s => s.serviceTypeId)).toEqual([others[0]!.serviceTypeId, a!.serviceTypeId]);
    // A store that keeps nothing new: not put back.
    const stuck = memory();
    stuck.raw.set("ozzie.also-watched.v1", JSON.stringify({ organization: "1001", services: [] }));
    expect(putBackWatched({ get: k => stuck.raw.get(k) ?? null, set: () => {} }, "1001", a!)).toBe(false);
  });
});

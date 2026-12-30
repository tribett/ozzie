// Moving on by itself (onboarding spec §5.3): once the watched plan's day has passed in the church's zone, Ozzie asks for
// the same service's next plan, maybe next Wednesday, never assuming Sunday. Fixed plans and clocks; a fake `nextPlan`.
import { describe, expect, it, vi } from "vitest";
import { beforeDay, checkDay, checkPassed, dayOver, hasPassed, heldDay, movedText, moveOn, nextDay, planDays, planLocalDate, throughDay, waitingText, WAIT_AGAIN_MS, type WatchedPlan } from "../src/move-on.js";
import type { PlanOption } from "../src/onboarding-bridge.js";

const CHICAGO = "America/Chicago";
// Youth Night, Wednesday November 18, 7:00 PM in Chicago: 01:00 the next day in UTC. Planning Center's sort_date is the
// church's wall clock with a misleading Z.
const youthNight: WatchedPlan = { serviceTypeId: "1694699", planId: "92900018", sort_date: "2026-11-18T19:00:00Z", times: ["2026-11-19T01:00:00Z"], serviceName: "Youth Night" };
const nextWednesday: PlanOption = { id: "92900025", sort_date: "2026-11-25T19:00:00Z", title: null, series_title: null, times: ["2026-11-26T01:00:00Z"] };

describe("the watched plan's day, in the church's zone", () => {
  it("is the local date of its service time, not the UTC date", () => {
    expect(planLocalDate(youthNight, CHICAGO)).toBe("2026-11-18");
    // Without the zone, the date part of Planning Center's wall clock.
    expect(planLocalDate(youthNight, null)).toBe("2026-11-18");
  });

  it("has passed only once the church's own midnight has", () => {
    // 11:00 PM Wednesday in Chicago: already Thursday in UTC, but the service's day hasn't passed.
    expect(hasPassed(youthNight, CHICAGO, "2026-11-19T05:00:00Z")).toBe(false);
    // 11:59:59 PM Wednesday: still Wednesday.
    expect(hasPassed(youthNight, CHICAGO, "2026-11-19T05:59:59Z")).toBe(false);
    // Midnight in Chicago: Thursday, so Wednesday has passed.
    expect(hasPassed(youthNight, CHICAGO, "2026-11-19T06:00:00Z")).toBe(true);
    // Earlier the same Wednesday: not passed.
    expect(hasPassed(youthNight, CHICAGO, "2026-11-18T15:00:00Z")).toBe(false);
  });

  it("a weekend plan passes only after its last service day", () => {
    const weekend = { sort_date: "2026-11-21T17:00:00Z", times: ["2026-11-21T23:00:00Z", "2026-11-22T15:00:00Z"] };
    expect(hasPassed(weekend, CHICAGO, "2026-11-22T12:00:00Z")).toBe(false);
    expect(hasPassed(weekend, CHICAGO, "2026-11-23T06:00:00Z")).toBe(true);
  });

  it("a check's service has passed by its own times and zone, the zone given only when it read none; never the example's (issue 229)", () => {
    const plan = { id: "92900018", title: null, dates: null, sort_date: youthNight.sort_date, date: "2026-11-18", starts_at: null };
    const check = { mode: "live" as const, plan, times: [...youthNight.times!], time_zone: CHICAGO, sources: { reads: 9, failed: [] } };
    // Midnight on this Mac (New York) isn't the church's.
    expect(checkPassed(check, "America/New_York", "2026-11-19T05:30:00Z")).toBe(false);
    expect(checkPassed(check, "America/New_York", "2026-11-19T06:00:00Z")).toBe(true);
    expect(checkPassed({ ...check, time_zone: null, times: [] }, CHICAGO, "2026-11-19T05:59:59Z")).toBe(false);
    expect(checkPassed({ ...check, time_zone: null, times: [] }, CHICAGO, "2026-11-19T06:00:00Z")).toBe(true);
    // A saved copy counts as little as a live one; the fictional example's Sunday is always the same one.
    expect(checkPassed({ ...check, mode: "recording" }, CHICAGO, "2026-12-01T06:00:00Z")).toBe(true);
    expect(checkPassed({ ...check, mode: "fictional" }, CHICAGO, "2026-12-01T06:00:00Z")).toBe(false);
  });

  it("a check that couldn't read the plan's service times, or only some, goes by what is kept of them; one that read them all, by its own (Codex review, 6)", () => {
    const [sat, sun, later] = ["2026-11-21T23:00:00Z", "2026-11-22T15:00:00Z", "2026-11-23T15:00:00Z"];
    const plan = { id: "92900018", title: null, dates: null, sort_date: "2026-11-21T17:00:00Z", date: "2026-11-21", starts_at: null };
    const kept = { sort_date: plan.sort_date, times: [sat, sun] }, unread = { reads: 9, failed: [{ collection: "plan_times", outcome: "timeout" }] }, all = { reads: 9, failed: [] };
    const read = (times: string[], sources: { reads: number; failed: { collection: string; outcome: string }[] }) => ({ mode: "live" as const, plan, times, time_zone: CHICAGO, sources });
    const sunday = "2026-11-22T12:00:00Z";
    expect(checkPassed(read([], unread), CHICAGO, sunday, kept)).toBe(false);
    expect(checkPassed(read([sat], unread), CHICAGO, sunday, kept)).toBe(false);
    expect(checkPassed(read([], unread), CHICAGO, "2026-11-23T06:00:00Z", kept)).toBe(true);
    // Moved to one day alone, read in full: the later time kept is no longer the plan's.
    expect(checkPassed(read([sat], all), CHICAGO, sunday, kept)).toBe(true);
    // Read in full, with no service time left on it: the plan's own date, never a time that is no longer there (Codex review 2, M8).
    expect(checkPassed(read([], all), CHICAGO, "2026-11-22T05:59:59Z", kept)).toBe(false);
    expect(checkPassed(read([], all), CHICAGO, sunday, kept)).toBe(true);
    expect(checkDay(read([], all), kept)).toEqual({ sort_date: plan.sort_date, times: [] });
    // The plan itself not read: its times say nothing of it either way.
    expect(checkDay({ ...read([], { reads: 9, failed: [{ collection: "plan", outcome: "timeout" }] }), plan: { ...plan, sort_date: null } }, kept)).toEqual(kept);
    // Nothing kept: the plan's own date, as before.
    expect(checkPassed(read([], unread), CHICAGO, sunday)).toBe(true);
    expect(checkDay({ plan: { ...plan, sort_date: null }, times: [sat, later], sources: all }, kept)).toEqual({ sort_date: plan.sort_date, times: [sat, later] });
  });

  it("a check of the day a plan had before it was given a later one is never of the later one, its service times read or not (Codex review 4, M1)", () => {
    const plan = { id: "1", title: null, dates: null, sort_date: "2026-11-22T09:00:00Z", date: "2026-11-22", starts_at: null }, old = "2026-11-22T15:00:00Z";
    const read = (completed_at: string, times: string[], failed: { collection: string; outcome: string }[] = []) =>
      ({ mode: "live", plan, times, time_zone: CHICAGO, sources: { reads: 9, failed }, completed_at }) as unknown as Parameters<typeof checkPassed>[0] & { completed_at: string };
    const kept = { sort_date: "2026-11-29T09:00:00Z", times: ["2026-11-29T15:00:00Z"], since: "2026-11-23T04:00:00.000Z" };
    const unread = [{ collection: "plan_times", outcome: "timeout" }], monday = "2026-11-23T15:00:00Z";
    for (const failed of [unread, []]) {
      const was = read("2026-11-23T04:00:00.000Z", failed.length ? [] : [old], failed);
      expect(beforeDay(was, kept)).toBe(true);
      expect(checkPassed(was, CHICAGO, monday, kept)).toBe(true);
      // Moving on goes by the day kept, which is still ahead; nothing says the old findings with it.
      expect(checkDay(was, kept)).toEqual({ sort_date: kept.sort_date, times: kept.times });
      expect(planDays(was, CHICAGO, kept)).toEqual(["2026-11-29"]);
    }
    const since = { ...read("2026-11-23T04:01:00.000Z", [], unread), plan: { ...plan, sort_date: kept.sort_date } };
    expect(beforeDay(since, kept)).toBe(false);
    expect(checkPassed(since, CHICAGO, monday, kept)).toBe(false);
  });

  it("a held notice with no day of its own goes by what is kept of its plan: over once the plan isn't watched (Codex review 4, M10)", () => {
    const kept = { sort_date: "2026-11-22T09:00:00Z", times: [] };
    expect(heldDay(kept, CHICAGO)).toEqual({ date: "2026-11-22", zone: CHICAGO });
    expect(heldDay({ sort_date: null, times: [] }, CHICAGO)).toBeNull();
    expect(heldDay(null, CHICAGO)).toBe("over");
    expect([heldDay(kept, CHICAGO), "over" as const, null, undefined].map(d => dayOver(d, "2026-11-23T05:59:59Z"))).toEqual([false, true, false, false]);
    expect(dayOver(heldDay(kept, CHICAGO), "2026-11-23T06:00:00Z")).toBe(true);
  });

  it("every day a plan's services are on, by its times or what is kept of it, and the first still to come (Codex reviews 2, M5 and 6, M4 and L1)", () => {
    const [fri, sun] = ["2026-11-21T01:00:00Z", "2026-11-22T15:00:00Z"], plan = { id: "92900018", title: null, dates: null, sort_date: "2026-11-20T19:00:00Z", date: "2026-11-20", starts_at: null };
    const read = { plan, times: [sun, fri, fri], time_zone: CHICAGO, sources: { reads: 9, failed: [] } }, days = planDays(read, CHICAGO);
    expect(days).toEqual(["2026-11-20", "2026-11-22"]);
    expect(nextDay(days, CHICAGO, "2026-11-21T05:59:00Z")).toBe("2026-11-20");
    expect(nextDay(days, CHICAGO, "2026-11-21T06:00:00Z")).toBe("2026-11-22");
    expect(nextDay(days, CHICAGO, "2026-11-23T05:59:00Z")).toBe("2026-11-22");
    expect(nextDay(days, CHICAGO, "2026-11-23T06:00:00Z")).toBeNull();
    // The plan itself not read: its times say its day, or what is kept of it does; with no time, its own date; nothing at all, none.
    const lost = { ...read, plan: { ...plan, sort_date: null, date: null }, sources: { reads: 9, failed: [{ collection: "plan", outcome: "timeout" }] } };
    expect(planDays({ ...lost, times: [sun] }, CHICAGO)).toEqual(["2026-11-22"]);
    expect(planDays({ ...lost, times: [] }, CHICAGO, { sort_date: plan.sort_date, times: [] })).toEqual(["2026-11-20"]);
    expect(planDays({ ...read, times: [] }, CHICAGO)).toEqual(["2026-11-20"]);
    expect(planDays({ ...lost, times: [] }, CHICAGO)).toEqual([]);
  });

  it("can't be placed: kept, never guessed", () => {
    expect(hasPassed({ sort_date: null }, CHICAGO, "2026-12-01T12:00:00Z")).toBe(false);
    expect(hasPassed(youthNight, "Not/AZone", "2026-12-01T12:00:00Z")).toBe(false);
  });
});

describe("throughDay", () => {
  it("a day to its last second at the church, its date first, or the date alone with no zone (Codex review 3, M6)", () => {
    expect(throughDay("2026-12-06", "America/Los_Angeles")).toBe("2026-12-06T23:59:59-08:00");
    // The day the clocks change: the offset its end has.
    expect(throughDay("2026-11-01", CHICAGO)).toBe("2026-11-01T23:59:59-06:00");
    expect(throughDay("2026-12-06", "Asia/Kolkata")).toBe("2026-12-06T23:59:59+05:30");
    expect(throughDay("2026-12-06", null)).toBe("2026-12-06");
    expect(throughDay("2026-12-06", "Not/AZone")).toBe("2026-12-06");
  });
});

describe("moveOn", () => {
  it("a passed plan moves on to the next plan of the same service, with What happened's sentence", async () => {
    const nextPlan = vi.fn(async () => nextWednesday);
    const result = await moveOn(youthNight, CHICAGO, "2026-11-19T12:00:00Z", nextPlan);
    expect(nextPlan).toHaveBeenCalledWith("1694699", "2026-11-18");
    expect(result).toEqual({ kind: "moved", plan: nextWednesday, passed: "2026-11-18",
      line: "Moved on to Wednesday, November 25 (Youth Night) because November 18 has passed." });
    expect(result.kind === "moved" && result.line).not.toContain("Sunday");
  });

  it("a plan whose day hasn't passed: nothing happens and native isn't asked", async () => {
    const nextPlan = vi.fn(async () => nextWednesday);
    // Late Wednesday evening in Chicago (Thursday in UTC).
    expect(await moveOn(youthNight, CHICAGO, "2026-11-19T05:00:00Z", nextPlan)).toEqual({ kind: "stay" });
    // A plan someone chose further ahead stays until it passes.
    expect(await moveOn({ ...youthNight, sort_date: "2026-12-02T19:00:00Z", times: ["2026-12-03T01:00:00Z"] }, CHICAGO, "2026-11-19T12:00:00Z", nextPlan)).toEqual({ kind: "stay" });
    expect(nextPlan).not.toHaveBeenCalled();
  });

  it("none planned yet: waiting, with Today's sentence, and Ozzie looks again in an hour", async () => {
    const result = await moveOn(youthNight, CHICAGO, "2026-11-19T12:00:00Z", async () => null);
    expect(result).toEqual({ kind: "waiting", passed: "2026-11-18", line: "Ozzie is waiting for the next Youth Night plan in Planning Center." });
    expect(WAIT_AGAIN_MS).toBe(3_600_000);
  });

  it("the same plan given a later day is still to come: read again, never moved on to, and never taken for nothing newer planned (Codex review 3, M2)", async () => {
    const same = { ...nextWednesday, id: youthNight.planId };
    expect(await moveOn(youthNight, CHICAGO, "2026-11-19T12:00:00Z", async () => same)).toEqual({ kind: "rescheduled", plan: same, passed: "2026-11-18" });
  });

  it("never moves to one that isn't after the passed day", async () => {
    const sameDay = { ...nextWednesday, sort_date: "2026-11-18T21:00:00Z", times: ["2026-11-19T03:00:00Z"] };
    expect((await moveOn(youthNight, CHICAGO, "2026-11-19T12:00:00Z", async () => sameDay)).kind).toBe("waiting");
  });

  it("at the church's midnight exactly, it moves on", async () => {
    const result = await moveOn(youthNight, CHICAGO, "2026-11-19T06:00:00Z", async () => nextWednesday);
    expect(result.kind).toBe("moved");
  });

  it("a Sunday service still moves on to its next Sunday", async () => {
    const sunday: WatchedPlan = { serviceTypeId: "1694698", planId: "92902197", sort_date: "2026-11-22T09:00:00Z", times: ["2026-11-22T15:00:00Z"], serviceName: "Sunday Morning" };
    const next: PlanOption = { id: "92902200", sort_date: "2026-11-29T09:00:00Z", title: "Advent 1", series_title: null, times: ["2026-11-29T15:00:00Z"] };
    const result = await moveOn(sunday, CHICAGO, "2026-11-23T08:00:00Z", async () => next);
    expect(result).toMatchObject({ kind: "moved", line: "Moved on to Sunday, November 29 (Sunday Morning) because November 22 has passed." });
  });

  it("a rejected ask rejects, so the caller keeps its plan and tries again at the next check", async () => {
    await expect(moveOn(youthNight, CHICAGO, "2026-11-19T12:00:00Z", async () => { throw { "sunday-choices": "rate-limited" }; })).rejects.toEqual({ "sunday-choices": "rate-limited" });
  });
});

describe("the words", () => {
  it("name the service by its Planning Center name, or say plainly when it has none", () => {
    expect(waitingText(null)).toBe("Ozzie is waiting for the next plan in Planning Center.");
    expect(movedText(nextWednesday, null, "2026-11-18", CHICAGO)).toBe("Moved on to Wednesday, November 25 because November 18 has passed.");
    // Without its times, the plan's own wall-clock date.
    expect(movedText({ sort_date: "2026-11-25T19:00:00Z", times: [] }, "Youth Night", "2026-11-18", null)).toBe("Moved on to Wednesday, November 25 (Youth Night) because November 18 has passed.");
    // Never a pair of brackets inside another (polish 3).
    expect(movedText({ sort_date: "2026-11-25T19:00:00Z", times: [] }, "Youth Night (fictional)", "2026-11-18", null))
      .toBe("Moved on to Wednesday, November 25 — Youth Night (fictional) because November 18 has passed.");
  });
});

// The page's half of core/test/phone-schedule.json: whether a check is due on a phone (schedule.ts phoneTickSchedule),
// how it ends (finishRun) and a retry's wait (retryDelayMs), for fixed states and times. A check while Ozzie is closed
// decides the same natively (core/native-auth/src/phone_schedule.rs reads the same file with include_str!), so the two
// can't drift apart. OZZIE_WRITE_SCHEDULE_CASES=1 writes the file from the page's own answers.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { closedRunDue, finishRun, newSchedule, phoneTickSchedule, retryDelayMs, type ScheduleSettings, type ScheduleState } from "../src/schedule.js";

const FILE = new URL("./phone-schedule.json", import.meta.url);
const NOW = "2026-11-20T15:00:00.000Z";
const HOUR: ScheduleSettings = { intervalMinutes: 60, runOnLaunch: true };
const at = (minutes: number) => new Date(Date.parse(NOW) + minutes * 60_000).toISOString();
const state = (s: Partial<ScheduleState>): ScheduleState => ({ ...newSchedule(), next_trigger: "scheduled", ...s });
const ran = (finished: string) => ({ trigger: "scheduled" as const, started_at: finished, finished_at: finished, outcome: "ok" as const });

const TICKS: { name: string; state: ScheduleState; now: string; ready: boolean; settings: ScheduleSettings }[] = [
  { name: "never scheduled", state: newSchedule(), now: NOW, ready: true, settings: HOUR },
  { name: "not yet", state: state({ next_run_at: at(10) }), now: NOW, ready: true, settings: HOUR },
  { name: "due now", state: state({ next_run_at: NOW }), now: NOW, ready: true, settings: HOUR },
  { name: "due a little late", state: state({ next_run_at: at(-3) }), now: NOW, ready: true, settings: HOUR },
  { name: "long overdue: Ozzie opening's", state: state({ next_run_at: at(-90) }), now: NOW, ready: true, settings: HOUR },
  { name: "a retry long overdue stays a retry", state: state({ next_run_at: at(-90), next_trigger: "retry", failures: 2 }), now: NOW, ready: true, settings: HOUR },
  { name: "paused", state: state({ next_run_at: at(-10), paused: true }), now: NOW, ready: true, settings: HOUR },
  { name: "already running", state: state({ next_run_at: at(-10), running: { trigger: "scheduled", started_at: at(-1) } }), now: NOW, ready: true, settings: HOUR },
  { name: "not ready: waits", state: state({ next_run_at: at(-10) }), now: NOW, ready: false, settings: HOUR },
  { name: "not ready, already waiting", state: state({ next_run_at: at(-10), waiting_since: at(-5) }), now: NOW, ready: false, settings: HOUR },
  { name: "ready after waiting: not missed", state: state({ next_run_at: at(-30), waiting_since: at(-25) }), now: NOW, ready: true, settings: HOUR },
  { name: "clock set back: the last check ends later", state: state({ next_run_at: at(200), last_run: ran(at(120)) }), now: NOW, ready: true, settings: HOUR },
  { name: "clock set back: next check too far off", state: state({ next_run_at: at(200) }), now: NOW, ready: true, settings: HOUR },
  { name: "a little clock drift: not set back", state: state({ next_run_at: at(70), last_run: ran(at(10)) }), now: NOW, ready: true, settings: HOUR },
  { name: "a retry's long wait is possible", state: state({ next_run_at: at(200), next_trigger: "retry", failures: 6 }), now: NOW, ready: true, settings: HOUR },
  { name: "every 15 minutes", state: state({ next_run_at: at(-1) }), now: NOW, ready: true, settings: { intervalMinutes: 15, runOnLaunch: false } },
  { name: "a launch check due", state: state({ next_run_at: at(-2), next_trigger: "launch" }), now: NOW, ready: true, settings: HOUR },
  // A time that isn't one (watch.json is read before anything else): the page starts the check, as Date.parse leaves it.
  { name: "a next check time that isn't one", state: state({ next_run_at: "2026-11-20T15:00:00+0\u00e900" }), now: NOW, ready: true, settings: HOUR },
  { name: "a last check that ended at a time that isn't one", state: state({ next_run_at: at(10), last_run: { ...ran(at(-50)), finished_at: "2026-11-20T15:00:00\u00e9" } }), now: NOW, ready: true, settings: HOUR },
];
/** Whether a check while Ozzie is closed is due (closedRunDue): a run cut off long ago, or set in the future by a clock set back, no longer runs. */
const running = (startedAt: string) => state({ next_run_at: at(-10), running: { trigger: "closed", started_at: startedAt } });
const CLOSED: { name: string; state: ScheduleState; now: string; ready: boolean; settings: ScheduleSettings }[] = [
  { name: "due", state: state({ next_run_at: at(-10) }), now: NOW, ready: true, settings: HOUR },
  { name: "not set up", state: state({ next_run_at: at(-10) }), now: NOW, ready: false, settings: HOUR },
  { name: "paused", state: state({ next_run_at: at(-10), paused: true }), now: NOW, ready: true, settings: HOUR },
  { name: "a check under way", state: running(at(-5)), now: NOW, ready: true, settings: HOUR },
  { name: "a check cut off long ago", state: running(at(-11)), now: NOW, ready: true, settings: HOUR },
  { name: "a check that began a little later than now: drift", state: running(at(10)), now: NOW, ready: true, settings: HOUR },
  { name: "a check that begins hours from now: the clock was set back", state: running(at(180)), now: NOW, ready: true, settings: HOUR },
  { name: "a check whose start isn't a time", state: running("2026-11-20T15:00:00+0\u00e900"), now: NOW, ready: true, settings: HOUR },
  { name: "a next check time that isn't one", state: state({ next_run_at: "2026-11-20T15:00:00+0\u00e900" }), now: NOW, ready: true, settings: HOUR },
];
const FINISHES: { name: string; state: ScheduleState; now: string; settings: ScheduleSettings; result: { ok: true } | { ok: false; problem: string } }[] = [
  { name: "finished", state: state({ running: { trigger: "closed", started_at: at(-2) } }), now: NOW, settings: HOUR, result: { ok: true } },
  { name: "failed once", state: state({ running: { trigger: "closed", started_at: at(-2) } }), now: NOW, settings: HOUR, result: { ok: false, problem: "Planning Center couldn't be read." } },
  { name: "failed a fourth time", state: state({ failures: 3, running: { trigger: "retry", started_at: at(-2) } }), now: NOW, settings: HOUR, result: { ok: false, problem: "x" } },
  { name: "finished while paused", state: state({ paused: true, running: { trigger: "manual", started_at: at(-2), by: "person" } }), now: NOW, settings: HOUR, result: { ok: true } },
  { name: "nothing running", state: state({}), now: NOW, settings: HOUR, result: { ok: true } },
];
const RETRIES: [number, number][] = [[0, 60], [1, 60], [2, 60], [3, 60], [6, 60], [12, 60], [7, 600], [40, 600]];

interface Cases {
  about: string;
  ticks: { name: string; state: ScheduleState; now: string; ready: boolean; settings: ScheduleSettings; step: ReturnType<typeof phoneTickSchedule> }[];
  finishes: { name: string; state: ScheduleState; now: string; settings: ScheduleSettings; result: unknown; state_after: ScheduleState }[];
  retries: { failures: number; interval_minutes: number; delay_ms: number }[];
  closed: { name: string; state: ScheduleState; now: string; ready: boolean; settings: ScheduleSettings; due: boolean }[];
}
const page: Cases = {
  about: "Whether a check is due on a phone, how it ends and a retry's wait, as the page decides them (core/src/schedule.ts); written by core/test/phone-schedule.test.ts with OZZIE_WRITE_SCHEDULE_CASES=1, read by core/native-auth/src/phone_schedule.rs.",
  ticks: TICKS.map(t => ({ ...t, step: phoneTickSchedule(t.state, t.now, t.ready, t.settings) })),
  finishes: FINISHES.map(f => ({ ...f, state_after: finishRun(f.state, f.settings, f.now, f.result) })),
  retries: RETRIES.map(([failures, minutes]) => ({ failures, interval_minutes: minutes, delay_ms: retryDelayMs(failures, minutes * 60_000) })),
  closed: CLOSED.map(c => ({ ...c, due: closedRunDue(c.state, c.now, c.ready, c.settings) })),
};
if (process.env.OZZIE_WRITE_SCHEDULE_CASES === "1" || !existsSync(FILE)) writeFileSync(FILE, JSON.stringify(page, null, 1) + "\n");

describe("the phone's schedule, shared with native code", () => {
  it("phone-schedule.json holds the page's own answers", () => {
    expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual(JSON.parse(JSON.stringify(page)));
    // Every kind of answer is covered: due, not due, waiting, and set back. A phone never misses a check (Ozzie opening's runs).
    expect(page.ticks.filter(t => t.step.start).length).toBeGreaterThan(4);
    expect(page.ticks.filter(t => !t.step.start).length).toBeGreaterThan(4);
    expect(page.ticks.some(t => t.step.missed)).toBe(false);
    expect(page.ticks.some(t => !t.state.waiting_since && t.step.state.waiting_since)).toBe(true);
    expect(page.closed.map(c => [c.name, c.due])).toEqual([["due", true], ["not set up", false], ["paused", false], ["a check under way", false],
      ["a check cut off long ago", true], ["a check that began a little later than now: drift", false],
      ["a check that begins hours from now: the clock was set back", true], ["a check whose start isn't a time", false], ["a next check time that isn't one", true]]);
  });
});

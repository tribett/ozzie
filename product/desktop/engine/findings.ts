// The findings engine for checks while Ozzie is closed (docs/planning/mobile-checks-while-closed.md 2.2, slice 2): the
// page's own findings code, bundled into one classic script (vite.engine.config.ts) that the phone's own script engine
// runs (JavaScriptCore on an iPhone, Jetpack JavaScriptEngine on Android). It is given a saved check, the church's rules
// and the time, as JSON text, and gives back, as JSON text, exactly what Keeping watch takes from that check on the page
// (check-digest.ts `checkFindings`): the brief, rooms and follow-ups, the name-free record, whether every read
// completed, each finding's kept key, and the print that tells "nothing new". It has no network, no files and no
// storage, and reads the time only from what it is given (engine.test.ts runs it with the clock taken away).
import { checkFindings } from "../src/check-digest.js";
import type { OperationsOptions } from "../../../core/src/operations-capture.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import { dueNow, planOf, runOf, type ClosedPlanInput, type ClosedRunInput } from "./closed-run.js";

/** Bumped whenever what goes in or comes out changes shape, so a native caller never reads an older bundle's answer. */
export const ENGINE_VERSION = 2;

/** What a native run hands the engine: a saved check, the church's rules as Settings keeps them, and the time it is. */
export interface EngineInput {
  capture: SundayCapture;
  rules: SundayRules;
  /** The time of the check's comparison, ISO (a native run's own clock, never the engine's). */
  now: string;
  /** For another service than the first: which of its rooms and follow-ups its part shows (proactive.ts afterCapture). */
  part?: Pick<OperationsOptions, "followUps" | "rooms">;
}

/** The engine's one entry: `input` is EngineInput as JSON text; the answer is checkFindings' result as JSON text (`null`: not a live check). */
export function findings(input: string): string {
  const { capture, rules, now, part } = JSON.parse(input) as EngineInput;
  return JSON.stringify(checkFindings(capture, rules, now, part ?? {}));
}

/** A check while Ozzie is closed: which plans to read (closed-run.ts `planOf`). JSON text in and out. */
export function closedPlan(input: string): string {
  return JSON.stringify(planOf(JSON.parse(input) as ClosedPlanInput));
}
/** Whether a check while Ozzie is closed is due (closed-run.ts `dueNow`). JSON text in and out. */
export function closedDue(input: string): string {
  const { values, now, church } = JSON.parse(input) as Pick<ClosedPlanInput, "values" | "now" | "church">;
  return JSON.stringify(dueNow(values, now, church));
}
/** What a check while Ozzie is closed comes to (closed-run.ts `runOf`). JSON text in and out. */
export function closedRun(input: string): string {
  return JSON.stringify(runOf(JSON.parse(input) as ClosedRunInput));
}

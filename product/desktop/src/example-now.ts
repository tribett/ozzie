// How far the example church is moved in time on this Mac right now (core example-dates.ts, owner decision
// 2026-11-25): its Sunday is the coming Sunday and nothing in it is later than now. Worked out when the example is
// opened and kept until it is left or opened again, so every page of one visit shows the same week. Outside a visit it
// is worked out from the clock each time it is asked for, so an app left running for days never shows an old week
// (review of d4bb7c4c, M1 and L2).
import { exampleShift, type ExampleShift } from "../../../core/src/example-dates.js";
import { exampleAttentionPhase, exampleSundayOnly } from "../../../core/src/example.js";
import type { KeyValueStore } from "./check-compare.js";

let visit: ExampleShift | null = null;
/** When this visit began: the moment its fictional email import is read at (FLO-3488 F1). */
let visitAt: string | null = null;
let last: ExampleShift | null = null;
let firstCheck: { shift: ExampleShift; completed_at: string } | null = null;
/** The same object for the same shift, so what is built from it is built once. */
function kept(shift: ExampleShift): ExampleShift {
  if (!last || last.weeks !== shift.weeks || last.back !== shift.back) last = shift;
  return last;
}
/** The shift in use: this visit's, or with no visit, the one for this moment. */
export const exampleNow = (): ExampleShift => visit ?? kept(exampleShift(Date.now()));
/** Opening the example: work the shift out from the clock (or from `now`, for a fixed moment) and keep it for the visit. */
export function openExample(now: number | string = Date.now()): ExampleShift {
  visit = kept(exampleShift(now));
  const at = typeof now === "number" ? now : Date.parse(now);
  visitAt = Number.isFinite(at) ? minute(at) : minute(Date.now());
  visitStore = keptStore();
  return visit;
}
/** Leaving the example: the next look at it is worked out from the clock again. */
export function leaveExampleVisit(): void { visit = null; visitAt = null; visitStore = keptStore(); }
/** What Today keeps in one visit to the example (set aside, first seen, Sunday as shown), never on this Mac's own church's. */
const keptStore = (): KeyValueStore => { const m = new Map<string, string>(); return { get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } }; };
let visitStore = keptStore();
/** Today's memory while the example is on (FLO-3488 F3, F19): this visit's own, gone when it is left or opened again. */
export const exampleStore = (): KeyValueStore => visitStore;
/** A moment to the minute, so what is built from it is built once a minute at most. */
const minute = (at: number) => new Date(Math.floor(at / 60_000) * 60_000).toISOString();
/**
 * The moment the example's fictional email import is read at (core example.ts exampleAttention; FLO-3488 F1): this visit's
 * start, so one visit shows one reading of it, or with no visit, `now` (a page's own clock), else this minute. A page's
 * clock that has moved to another day, or past the start of one of the day's events, since the visit's reading reads it
 * again then (FLO-3488 review): a page left open never says "tonight" of an event that has passed.
 */
export const exampleMoment = (now?: string | number): string => {
  const at = now === undefined ? Date.now() : typeof now === "number" ? now : Date.parse(now);
  const t = Number.isFinite(at) ? at : Date.now();
  if (visitAt && now !== undefined && Number.isFinite(at) && at > Date.parse(visitAt) && exampleAttentionPhase(at) !== exampleAttentionPhase(visitAt)) visitAt = minute(t);
  return visitAt ?? minute(t);
};
/** When the example's first check finished, as shown now: what tells it from its later check. */
export function exampleFirstCheck(): string {
  const shift = exampleNow();
  if (firstCheck?.shift !== shift) firstCheck = { shift, completed_at: exampleSundayOnly(shift).completed_at };
  return firstCheck.completed_at;
}

// The example church as the app shows it: the fixed fictional data, moved in time so its Sunday is the coming one and
// nothing in it is later than now (example-dates.ts, owner decision 2026-11-25). Everything else about it is the
// fixtures' own: the same church, people, roles and findings. With no shift each is the fixture as written.
import type { AttentionInput } from "./attention-import/index.js";
import { fictionalB1, fictionalBreeze, fictionalGenesis } from "./church-systems/fictional.js";
import type { SystemCapture } from "./church-systems/types.js";
import { localDate, localDay } from "./church-time.js";
import { EXAMPLE_ZONE, shiftExample, shiftExampleDays, shiftNamedDays, type ExampleShift } from "./example-dates.js";
import { harborAttentionImport, INVOICE_DUE } from "./fictional-attention.js";
import { withFictionalOperations } from "./fictional-operations.js";
import { nov22Capture, nov22LaterCapture } from "./fictional-sunday.js";
import type { SundayCapture } from "./sunday-capture.js";

const examples = new WeakSet<object>();
/** Notes `check` as the example church's own, so what it is never has to be told from what is on screen (`isExample`). */
export const asExample = <T extends object>(check: T): T => { examples.add(check); return check; };
/** Whether a check is the example church's own. Anything not made here is a real church's, whatever ids it carries. */
export const isExample = (check: object): boolean => examples.has(check);

/** The example's Sunday check, with its rooms, follow-ups and group meetings. */
export const exampleCapture = (shift: ExampleShift): SundayCapture => asExample(shiftExample(withFictionalOperations(nov22Capture()), shift));
/** The same Sunday checked again two hours later ("See a later fictional check"). */
export const exampleLaterCapture = (shift: ExampleShift): SundayCapture => asExample(shiftExample(withFictionalOperations(nov22LaterCapture()), shift));
/** The Sunday check alone, for the sample of what the AI is sent. */
export const exampleSundayOnly = (shift: ExampleShift): SundayCapture => shiftExample(nov22Capture(), shift);
/** The day the fictional email import was written for (fictional-attention.ts): its email came that morning, its orientation is that evening. */
const ATTENTION_DAY = "2026-11-19";
const DAY_MS = 86_400_000;
const instant = (at: number) => new Date(at).toISOString().replace(".000Z", "Z");
/**
 * The labeled fictional email and calendar import behind Today, read at `at` (FLO-3488 F1): on the day it is looked at, on
 * the church's clock, so its "tonight" is tonight on the page's own clock. Every time of day is as written, moved by whole
 * days, except that nothing that had happened by the import (the emails arriving, the calendar's last change, the import)
 * is later than `at`: early in the day those move earlier, in order, but not before the day begins. The import is read at
 * `at` itself, so once the orientation's time has come it says so. The invoice's due day and the Sunday preparation meeting
 * keep to the example's Sunday (`shift`), as before. `at` the fixture's own reading time gives the fixture exactly.
 */
export function exampleAttention(shift: ExampleShift, at: string | number): AttentionInput {
  const raw = harborAttentionImport(shiftNamedDays(INVOICE_DUE, shift));
  const now = typeof at === "number" ? at : Date.parse(at);
  if (!Number.isFinite(now)) return shiftExample(raw, shift);
  const days = Math.round((Date.parse(`${localDate(now, EXAMPLE_ZONE)}T00:00:00Z`) - Date.parse(`${ATTENTION_DAY}T00:00:00Z`)) / DAY_MS);
  const moved = shiftExampleDays(raw, days, EXAMPLE_ZONE);
  const late = Math.max(0, Date.parse(moved.imported_at) - now);
  const dayStarts = Date.parse(localDay(localDate(now, EXAMPLE_ZONE), EXAMPLE_ZONE)?.starts_at ?? "") || now;
  const happened = (iso: string) => {
    const t = Date.parse(iso);
    return late === 0 ? iso : instant(t >= dayStarts ? Math.max(t - late, dayStarts) : t - late);
  };
  const imported_at = happened(moved.imported_at);
  return {
    ...moved, imported_at, evaluated_at: instant(Math.max(now, Date.parse(imported_at))), valid_until: instant(Date.parse(moved.valid_until) - late),
    messages: moved.messages.map(m => ({ ...m, received_at: happened(m.received_at) })),
    events: moved.events.map((e, i) => {
      const own = raw.events[i]!;
      // An event on another day than the import's (the Sunday preparation meeting) keeps to the example's Sunday.
      // Its last change keeps to it too, never after it starts, and like every change, at or before now.
      const withSunday = localDate(own.start_at, EXAMPLE_ZONE) !== ATTENTION_DAY ? shiftExample({ start_at: own.start_at, end_at: own.end_at, modified_at: own.modified_at }, { weeks: shift.weeks, back: 0 }) : null;
      const modified_at = withSunday ? instant(Math.min(Date.parse(withSunday.modified_at), Date.parse(happened(e.modified_at)))) : happened(e.modified_at);
      return { ...e, ...withSunday, modified_at };
    }),
  };
}
/**
 * Where a moment falls for the example's email import: its day on the example's clock, and how many of that day's events
 * have started. A visit reads the import again when this changes (example-now.ts), so a page left open never says "tonight"
 * of an event that has passed, or another day's (FLO-3488 review).
 */
export function exampleAttentionPhase(at: string | number): string {
  const now = typeof at === "number" ? at : Date.parse(at);
  if (!Number.isFinite(now)) return "";
  const date = localDate(now, EXAMPLE_ZONE);
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${ATTENTION_DAY}T00:00:00Z`)) / DAY_MS);
  const starts = harborAttentionImport().events.filter(e => localDate(e.start_at, EXAMPLE_ZONE) === ATTENTION_DAY)
    .map(e => Date.parse(shiftExampleDays(e.start_at, days, EXAMPLE_ZONE)));
  return `${date}:${starts.filter(t => t <= now).length}`;
}
/** The example churches of the other systems, each on its own church's clock. */
export function exampleSystem(system: "b1" | "breeze" | "genesis", shift: ExampleShift): SystemCapture {
  const capture = system === "b1" ? fictionalB1() : system === "breeze" ? fictionalBreeze() : fictionalGenesis();
  const zone = capture.church.time_zone ?? undefined, moved = shiftExample(capture, shift, zone);
  // A church's events keep their weekdays (Genesis: "Midweek Prayer" on Thursday, review of d4bb7c4c L1): each moves by
  // whole weeks, and one that had already happened when the example was checked is the week before when it would
  // otherwise come after the moved check.
  const checked = Date.parse(capture.completed_at), movedCheck = Date.parse(moved.completed_at);
  const events = capture.events.map(event => {
    const byWeeks = shiftExample(event, { weeks: shift.weeks, back: 0 }, zone);
    const over = Date.parse(event.ends_at ?? event.starts_at) <= checked;
    return over && Date.parse(byWeeks.ends_at ?? byWeeks.starts_at) > movedCheck ? shiftExample(event, { weeks: shift.weeks - 1, back: 0 }, zone) : byWeeks;
  });
  return asExample({ ...moved, events });
}

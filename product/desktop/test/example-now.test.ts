// The example church follows the calendar in the app (example-now.ts, core example-dates.ts; owner decision
// 2026-11-25): opened on a Wednesday, its Sunday is the coming Sunday and its check was that Wednesday morning, on every
// page that shows it. Fictional data only.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
import { NO_SHIFT } from "../../../core/src/example-dates.js";
import { exampleAttention, exampleCapture, exampleLaterCapture } from "../../../core/src/example.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import { exampleRequest } from "../src/ai-parts.js";
import { exampleFirstCheck, exampleMoment, exampleNow, exampleStore, leaveExampleVisit, openExample } from "../src/example-now.js";
import { genesisExample } from "../src/genesis-church.js";
import { TodayPage } from "../src/today-page.js";
import { text } from "./harness-fakes.js";

const WEDNESDAY = "2026-11-25T18:00:00Z"; // 1:00 PM Eastern, three days after the example's own Sunday
const ET = "America/New_York";
const memory = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); } }; };
afterAll(() => { openExample("2026-11-21T12:00:00Z"); });

describe("the example, opened on Wednesday, November 25", () => {
  it("keeps one shift for the whole visit, and works it out again when the example is opened again", () => {
    expect(openExample("2026-11-21T12:00:00Z")).toEqual(NO_SHIFT);
    expect(exampleFirstCheck()).toBe("2026-11-20T15:00:10Z");
    const shift = openExample(WEDNESDAY);
    expect(shift).toEqual({ weeks: 1, back: 2 });
    expect(exampleNow()).toBe(shift);
    // The first check and its later one, as App tells them apart for "See a later fictional check".
    expect(exampleFirstCheck()).toBe("2026-11-25T15:00:10Z");
    expect(exampleCapture(shift).completed_at).toBe(exampleFirstCheck());
    expect(exampleLaterCapture(shift).completed_at).toBe("2026-11-25T17:15:10Z");
  });
  it("the Sunday check is about Sunday, November 29, read on Wednesday morning", () => {
    const capture = exampleCapture(openExample(WEDNESDAY));
    const brief = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true);
    expect(brief.mode).toBe("fictional");
    expect(brief.plan.dates).toBe("November 29, 2026");
    expect(brief.times).toEqual(["2026-11-29T14:30:00Z"]);
    expect(brief.checked_at).toBe("2026-11-25T15:00:00Z");
    expect(brief.findings.map(f => f.kind)).toEqual(buildSundayBrief(exampleCapture(NO_SHIFT), { sundayLeads: [], checkInAfterSundaysInARow: 3 }, "2026-11-20T15:00:10Z", true).findings.map(f => f.kind));
  });
  it("the sample of what the AI is sent names that Sunday", () => {
    openExample(WEDNESDAY);
    expect(exampleRequest()!.user).toContain("on Sunday, November 29 at 9:30 AM. Would you be able to help?");
  });
  it("Today's email import is on the day it is looked at, and its orientation is tonight (FLO-3488 F1)", () => {
    openExample(WEDNESDAY);
    const today = text(renderToStaticMarkup(React.createElement(TodayPage, { brief: null, onSunday: () => undefined, store: memory(), example: true, now: WEDNESDAY, zone: ET })));
    expect(today).toContain("Tonight's volunteer orientation needs a decision. 1 other thing needs your attention.");
    expect(today).toContain("Tonight's orientation needs a location decision.");
    expect(today).toContain("Volunteer orientation · 7:00 PM tonight · Fellowship room");
    expect(today).toContain("Fictional import · Wed 9:00 AM");
    expect(today).not.toMatch(/November 2[0-4]\b/u);
  });
  it("a Genesis example church moves with it, on its own clock", () => {
    openExample(WEDNESDAY);
    const { capture } = genesisExample();
    expect(capture.completed_at).toBe("2026-11-25T15:00:04Z");
    // Its Sunday services stay on Sundays at 9:00 AM Mountain; the midweek prayer that had already happened stays before the check.
    expect(capture.events.map(e => e.starts_at)).toEqual(["2026-11-19T18:30:00-07:00", "2026-11-29T09:00:00-07:00", "2026-12-03T18:30:00-07:00", "2026-12-06T09:00:00-07:00"]);
  });
  it("on Today, every example time is at or before now and every day word matches its date, whenever it is opened (FLO-3488 F1)", () => {
    const weekday = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", timeZone: ET });
    const date = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: ET });
    // Monday early, Wednesday afternoon, Friday morning (the critique's 8:20 AM), Saturday late, Sunday before the service,
    // and Thursday evening after the orientation's time.
    for (const now of ["2026-11-30T12:05:00Z", WEDNESDAY, "2026-12-18T13:20:00Z", "2026-12-20T04:30:00Z", "2026-12-20T13:00:00Z", "2026-12-18T01:30:00Z"]) {
      const shift = openExample(now);
      const capture = exampleCapture(shift);
      const brief = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true);
      const attention = exampleAttention(shift, exampleMoment());
      // Everything that had happened is at or before now: the check, the emails, the calendar's last change, the import.
      for (const done of [capture.completed_at, brief.completed_at, attention.imported_at, attention.evaluated_at, ...attention.messages.map(m => m.received_at),
        ...attention.events.map(e => e.modified_at)]) expect(Date.parse(done) <= Date.parse(now), `${now} ${done}`).toBe(true);
      // The import is on today's date, so the emails' "tonight" is this evening.
      expect(date(attention.imported_at), now).toBe(date(now));
      const page = text(renderToStaticMarkup(React.createElement(TodayPage, { brief, onSunday: () => undefined, store: memory(), example: true, now, zone: ET })));
      // The header's day is today's, and the orientation's day word is worked out from its date and now.
      expect(page, now).toContain(new Date(now).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: ET }));
      const orientation = attention.events[0]!.start_at;
      expect(date(orientation), now).toBe(date(now));
      expect(page, now).toContain("Volunteer orientation · 7:00 PM tonight · Fellowship room");
      // Before the orientation it is still to come; after it, Ozzie says it has started or passed, the card is Worth a look
      // as the briefing says, and the lede no longer counts it as a decision (never "tonight's").
      if (Date.parse(now) < Date.parse(orientation)) {
        expect(page, now).toContain("Tonight's volunteer orientation needs a decision.");
        expect(page, now).toContain("Tonight's orientation needs a location decision.");
      } else {
        expect(page, now).not.toMatch(/orientation needs a decision\./u);
        expect(page, now).toContain("The recorded event needs a location decision. Worth a look.");
        expect(page, now).toContain("The recorded event has started or passed.");
      }
      // Each calendar event's last change is at or before its start (the Sunday preparation meeting, on a weekend too).
      for (const e of attention.events) expect(Date.parse(e.modified_at) <= Date.parse(e.start_at), `${now} ${e.id}`).toBe(true);
      // The email's age and stamp are today's, and the Sunday card says when its check was, on its own day.
      expect(page, now).toMatch(/Waiting since \d{1,2}:\d{2} [AP]M/u);
      expect(page, now).toContain(`Fictional import · ${weekday(attention.imported_at)} `);
      const checked = new Date(brief.completed_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: ET });
      expect(page, now).toContain(`Planning Center Services · Checked ${date(brief.completed_at) === date(now) ? "" : `${weekday(brief.completed_at)} `}${checked}`);
    }
  });
  it("a page left open reads the import again on a new day or once an event has started, never on each tick (FLO-3488 review)", () => {
    const opened = "2026-12-18T23:00:00Z"; // Friday 6:00 PM in New York
    openExample(opened);
    expect(exampleMoment()).toBe("2026-12-18T23:00:00.000Z");
    // The clock moves on the same evening, before the 7:00 PM orientation: the same reading.
    expect(exampleMoment("2026-12-18T23:50:00Z")).toBe("2026-12-18T23:00:00.000Z");
    // Past 7:00 PM: read again, and kept from then.
    expect(exampleMoment("2026-12-19T00:30:20Z")).toBe("2026-12-19T00:30:00.000Z");
    expect(exampleMoment("2026-12-19T01:30:00Z")).toBe("2026-12-19T00:30:00.000Z");
    const evening = text(renderToStaticMarkup(React.createElement(TodayPage, { brief: null, onSunday: () => undefined, store: memory(), example: true, now: "2026-12-19T01:30:00Z", zone: ET })));
    expect(evening).toContain("The recorded event needs a location decision. Worth a look.");
    expect(evening).toContain("The recorded event has started or passed.");
    // The next morning: read on that day, its orientation tonight again.
    const morning = text(renderToStaticMarkup(React.createElement(TodayPage, { brief: null, onSunday: () => undefined, store: memory(), example: true, now: "2026-12-19T13:00:00Z", zone: ET })));
    expect(morning).toContain("Saturday, December 19 · 8:00 AM");
    expect(morning).toContain("Tonight's volunteer orientation needs a decision.");
    expect(exampleMoment()).toBe("2026-12-19T13:00:00.000Z");
  });
  it("Today's memory for the example is its visit's own: never this Mac's church's, and gone when the visit is left or opened again (FLO-3488 review)", () => {
    openExample(WEDNESDAY);
    exampleStore().set("ozzie.today.sunday-shown.v1", "x");
    expect(exampleStore().get("ozzie.today.sunday-shown.v1")).toBe("x");
    openExample(WEDNESDAY);
    expect(exampleStore().get("ozzie.today.sunday-shown.v1")).toBeNull();
    exampleStore().set("ozzie.today.set-aside.v1", "y");
    leaveExampleVisit();
    expect(exampleStore().get("ozzie.today.set-aside.v1")).toBeNull();
  });
  it("outside a visit the shift is this moment's, so an app left running never shows an old week (review M1, L2)", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-28T17:00:00Z"));
      leaveExampleVisit();
      expect(exampleNow()).toEqual({ weeks: 1, back: 0 });
      expect(exampleNow()).toBe(exampleNow());
      // Three days later, with nothing opened in between: the next week, checked that day.
      vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
      expect(exampleNow()).toEqual({ weeks: 2, back: 3 });
      expect(exampleRequest()!.user).toContain("on Sunday, December 6 at 9:30 AM.");
      expect(genesisExample().capture.completed_at).toBe("2026-12-01T15:00:04Z");
      // A visit keeps its week until it is left, whatever the clock does.
      const visit = openExample();
      vi.setSystemTime(new Date("2026-12-09T18:00:00Z"));
      expect(exampleNow()).toBe(visit);
      leaveExampleVisit();
      expect(exampleNow()).toEqual({ weeks: 3, back: 2 });
    } finally { vi.useRealTimers(); }
  });
});

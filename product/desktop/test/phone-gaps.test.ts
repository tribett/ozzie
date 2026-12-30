// On a phone, a check whose only gaps never clear from check to check names them instead of the general warning (owner
// decisions 2026-12-09, issue 76): "Ozzie couldn't check 1 person's repeating blockouts." A failed or out-of-date check,
// or any gap that may clear next time, keeps "Part of this Sunday couldn't be checked, so this isn't a full picture." On
// Today, with nothing to decide, the answer comes first, then the gap (owner decision 2026-12-09). The Mac's words never
// change. Proposed words, on the owner's wording read-through. Fixed fictional data only.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { buildSundayBrief, type StandingGaps, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { nov22Capture, PEOPLE, TEAMS, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import type { SundayCapture, SundayRead, SundayRules } from "../../../core/src/sunday-capture.js";
import { BACKGROUND_CHECKS } from "../../../core/src/kids-rules.js";
import { buildSystemBrief } from "../../../core/src/church-systems/brief.js";
import { b1Capture, NOW as SYSTEM_NOW } from "../../../core/test/church-systems/fixtures.js";
import { checkLimit, otherLimit, phoneGap, phoneLimit, standingGapsText, SundayPage } from "../src/sunday-page.js";
import { answerText, NOTHING_READ } from "../src/phone-today.js";
import { TodayPage, unreadLines } from "../src/today-page.js";
import { sundayOperations } from "../../../core/src/operations-capture.js";
import { withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { SundayReadyBrief } from "../src/sunday-ready.js";
import { MANY_SERVICES, mergeParts } from "../src/services-merge.js";
import { checkFindings, shownPrint } from "../src/check-digest.js";
import { foundOf } from "../../../core/src/finding-feedback.js";
import { markPhone } from "../src/phone.js";
import { buildSpokenBriefing } from "../../../core/src/spoken-briefing.js";
import { readShort } from "../../../core/src/sunday-brief.js";
import { openDecisions, NOTHING_OPEN } from "../../../core/src/harness/compose.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { HarnessTools } from "../../../core/src/harness/tools.js";
import { harnessData } from "../../../core/test/harness/fixtures.js";

const rules: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const kids: SundayRules = { ...rules, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] };
const AT = "2026-11-20T15:05:00.000Z";
const STALE_AT = "2026-11-20T17:15:30.000Z";
const live = (c: SundayCapture, r: SundayRules = rules, at = AT): SundayBrief => ({ ...buildSundayBrief(c, r, at), mode: "live" });
const map = (c: SundayCapture, f: (r: SundayRead) => SundayRead): SundayCapture => ({ ...c, reads: c.reads.map(f) });
const ended = (r: SundayRead, outcome: string): SundayRead => { const t: SundayRead = { ...r, outcome }; delete t.body; return t; };
const blockout = (person: string, attributes: Record<string, unknown>) => (c: SundayCapture): SundayCapture => map(c, r => r.collection === "person_blockouts" && r.person_id === person
  ? { ...r, body: { data: [{ type: "Blockout", id: `9${person}`, attributes }], meta: { count: 1, total_count: 1 } } } : r);
const WEEKLY = { starts_at: "2026-10-04T13:00:00Z", ends_at: "2026-10-04T17:00:00Z", repeat_frequency: "every_1_week" };
/** Cameron (pending on Lyrics) blocks out every week. */
const repeating = blockout(PEOPLE.lyricsPending, WEEKLY);
/** Blake (confirmed on Nursery) blocks out every week too. */
const blakeRepeating = blockout(PEOPLE.nurseryConfirmed, WEEKLY);
/** Blake has a blockout whose start isn't a time Ozzie can read. */
const unreadableTimes = blockout(PEOPLE.nurseryConfirmed, { starts_at: "soon", ends_at: "2026-11-22T17:00:00Z", repeat_frequency: "no_repeat" });
const blakes = (r: SundayRead) => r.collection === BACKGROUND_CHECKS && r.people_person_id === PEOPLE.nurseryConfirmed;
const withChecks = () => withFictionalBackgroundChecks(nov22Capture());
/** Planning Center refuses this login Blake's background checks: the same on every check (issue 96). */
const blakeDenied = (c: SundayCapture): SundayCapture => map(c, r => blakes(r) ? ended(r, "denied") : r);
/**
 * No background-check read for Blake. In a live check never someone past the people it reads (that bound cuts the plan's
 * team_members read short, so the check failed), but a kids team marked after the check, which the next check reads.
 */
const blakeNotRead = (c: SundayCapture): SundayCapture => ({ ...c, reads: c.reads.filter(r => !blakes(r)) });
/** Every role filled: Planning Center reports no open positions. */
const filled = (c: SundayCapture): SundayCapture => map(c, r => r.collection === "needed_positions" ? { ...r, body: { data: [], meta: { count: 0, total_count: 0 } } } : r);
const without = (b: SundayBrief): SundayBrief => { const copy = { ...b }; delete copy.standing_gaps; return copy; };

const NOT_FULL = "Part of this Sunday couldn't be checked, so this isn't a full picture.";
const OUT_OF_DATE = "This check is out of date, so it isn't a current picture.";
const ONE_REPEATING = "Ozzie couldn't check 1 person's repeating blockouts.";

describe("the words for gaps that stand from check to check", () => {
  const words = live(nov22Capture()).day!;
  const named: [string, SundayBrief, string][] = [
    ["one repeating blockout", live(repeating(nov22Capture())), ONE_REPEATING],
    ["two repeating blockouts", live(blakeRepeating(repeating(nov22Capture()))), "Ozzie couldn't check 2 people's repeating blockouts."],
    ["a blockout whose times can't be read", live(unreadableTimes(nov22Capture())), "Ozzie couldn't check 1 person's blockouts."],
    ["one repeating, one that can't be read", live(unreadableTimes(repeating(nov22Capture()))), "Ozzie couldn't check 2 people's blockouts."],
    ["one background check", live(blakeDenied(withChecks()), kids), "Ozzie couldn't check 1 person's background check."],
    ["People not part of the connection", live(map(withChecks(), r => r.collection === BACKGROUND_CHECKS ? ended(r, "not-requested") : r), kids), "Ozzie couldn't check 2 people's background checks."],
    ["a background-check page that can't be read (issue 96)", live(map(withChecks(), r => blakes(r) ? ended(r, "invalid-response") : r), kids), "Ozzie couldn't check 1 person's background check."],
    ["both", live(repeating(blakeDenied(withChecks())), kids), "Ozzie couldn't check 1 person's repeating blockouts and 1 person's background check."],
  ];
  for (const [name, b, said] of named) it(`${name}: named on a phone; the Mac says what it always said`, () => {
    expect(phoneLimit(b, words)).toBe(said);
    expect(phoneGap(b, words)).toEqual({ text: said, named: true });
    expect(checkLimit(b, words)).toBeNull();
  });

  it("counts people and says background checks in the plural for more than one", () => {
    const gaps = (g: Partial<StandingGaps>): StandingGaps => ({ blockouts_repeating: [], blockouts_other: [], background_checks: [], ...g });
    expect(standingGapsText(gaps({ background_checks: ["1", "2", "3"] }))).toBe("Ozzie couldn't check 3 people's background checks.");
    expect(standingGapsText(gaps({ blockouts_repeating: ["1", "2"], background_checks: ["3", "4"] }))).toBe("Ozzie couldn't check 2 people's repeating blockouts and 2 people's background checks.");
    // Someone whose blockouts repeat in one service and can't be read in another is one person, not said to repeat.
    expect(standingGapsText(gaps({ blockouts_repeating: ["1"], blockouts_other: ["1"] }))).toBe("Ozzie couldn't check 1 person's blockouts.");
    expect(standingGapsText(gaps({}))).toBeNull();
  });

  it("anything that may clear next time, failed or out of date: the general words, as before", () => {
    const general: [string, SundayBrief, string][] = [
      ["a Services read that failed", live(map(repeating(nov22Capture()), r => r.collection === "needed_positions" ? ended(r, "timeout") : r)), NOT_FULL],
      ["a background-check read that took too long", live(repeating(map(withChecks(), r => blakes(r) ? ended(r, "timeout") : r)), kids), NOT_FULL],
      ["no background-check read made", live(repeating(nov22Capture()), kids), NOT_FULL],
      // Review of ce3a5226, L2: it may clear next time, so never "Ozzie couldn't check 1 person's background check."
      ["no background-check read for someone on a kids team", live(blakeNotRead(withChecks()), kids), NOT_FULL],
      ["the same, beside a repeating blockout", live(repeating(blakeNotRead(withChecks())), kids), NOT_FULL],
      ["out of date, with a standing gap", live(blakeDenied(withChecks()), kids, STALE_AT), OUT_OF_DATE],
    ];
    for (const [name, b, said] of general) {
      expect(phoneLimit(b, words), name).toBe(said);
      expect(phoneGap(b, words)?.named, name).toBe(false);
    }
    expect(phoneLimit(live(nov22Capture()), words)).toBeNull();
    expect(phoneGap(live(nov22Capture()), words)).toBeNull();
    // A church system's check held back while its time zone waits: the general words for its own service.
    const held = buildSystemBrief(b1Capture(), { confirmedZone: null }, SYSTEM_NOW);
    if (!held.ok) throw new Error("the B1 fixture builds");
    expect(phoneLimit(held.brief, held.brief.day!)).toBe(checkLimit(held.brief, held.brief.day!) ?? "Part of your service couldn't be checked, so this isn't a full picture.");
    expect(phoneGap(held.brief, held.brief.day!)?.named).toBe(false);
  });
});

describe("Today's answer on a phone with a named gap: the answer, then the gap (owner decision 2026-12-09)", () => {
  const words = live(nov22Capture()).day!;
  it("nothing to decide: nothing in what was read needs a decision, then what Ozzie couldn't check", () => {
    expect(NOTHING_READ).toBe("Nothing in what was read needs a decision.");
    expect(answerText(0, words, false, { limit: ONE_REPEATING, named: true })).toBe(`Nothing in what was read needs a decision. ${ONE_REPEATING}`);
    expect(answerText(0, MANY_SERVICES, true, { limit: ONE_REPEATING, named: true })).toBe(`Nothing in what was read needs a decision. ${ONE_REPEATING}`);
    expect(answerText(0, words, false, { skipped: { decisions: 0, looks: 0 }, looks: 2, limit: ONE_REPEATING, named: true })).toBe(`Nothing in what was read needs a decision. ${ONE_REPEATING}`);
  });
  it("with a count, or skipped ones: the count as before, then the gap", () => {
    expect(answerText(2, words, false, { limit: ONE_REPEATING, named: true })).toBe(`Not yet. Sunday has 2 things to decide. ${ONE_REPEATING}`);
    expect(answerText(0, words, false, { skipped: { decisions: 0, looks: 1 }, limit: ONE_REPEATING, named: true })).toBe(`Sunday has 1 thing worth a look. You skipped it for now. ${ONE_REPEATING}`);
  });
  it("the general warning still stands alone in place of an answer", () => {
    expect(answerText(0, words, false, { limit: NOT_FULL })).toBe(NOT_FULL);
    expect(answerText(0, words, false, { limit: NOT_FULL, named: false })).toBe(NOT_FULL);
  });
});

describe("several services: named only when every service read in part has only gaps that stand", () => {
  const whole = live(withChecks(), kids);
  const merge = (main: SundayBrief, ...others: SundayBrief[]) => mergeParts({ brief: main, decisions: [] }, others.map((brief, i) => ({ plan_id: `9400000${i + 1}`, brief, decisions: [] }))).brief;
  const cam = live(repeating(withChecks()), kids), blake = live(blakeDenied(withChecks()), kids);
  const passing = live(map(withChecks(), r => blakes(r) ? ended(r, "timeout") : r), kids);
  it("a whole service beside one with a standing gap: that gap, named for them all", () => {
    for (const merged of [merge(whole, cam), merge(cam, whole)]) {
      expect(merged.standing_gaps).toEqual(cam.standing_gaps);
      expect(phoneLimit(merged, MANY_SERVICES)).toBe(ONE_REPEATING);
      expect(checkLimit(merged, MANY_SERVICES)).toBeNull();
    }
  });
  it("each service's standing gaps joined: people once, repeating only if every one is", () => {
    expect(merge(cam, blake).standing_gaps).toEqual({ blockouts_repeating: [PEOPLE.lyricsPending], blockouts_other: [], background_checks: [PEOPLE.nurseryConfirmed] });
    expect(merge(cam, cam).standing_gaps).toEqual(cam.standing_gaps);
    expect(phoneLimit(merge(cam, cam), MANY_SERVICES)).toBe(ONE_REPEATING);
    const other = live(unreadableTimes(withChecks()), kids);
    expect(phoneLimit(merge(cam, other), MANY_SERVICES)).toBe("Ozzie couldn't check 2 people's blockouts.");
  });
  it("one service with a gap that may clear: the general words for them all, whichever is first", () => {
    for (const merged of [merge(cam, passing), merge(passing, cam), merge(whole, cam, passing)]) {
      expect(Object.hasOwn(merged, "standing_gaps")).toBe(false);
      expect(phoneLimit(merged, MANY_SERVICES)).toBe("Part of your services couldn't be checked, so this isn't a full picture.");
    }
    expect(Object.hasOwn(merge(whole, whole), "standing_gaps")).toBe(false);
  });
  // Review of ce3a5226, L4: what the field doesn't speak for, `checkLimit` says first, as on the Mac.
  it("another service out of date: out of date for them all, never the gap named", () => {
    const stale = live(withChecks(), kids, STALE_AT);
    expect(stale.stale).toBe(true);
    expect(stale.partial).toBeUndefined();
    for (const merged of [merge(cam, stale), merge(stale, cam)]) {
      expect(phoneGap(merged, MANY_SERVICES)).toEqual({ text: OUT_OF_DATE, named: false });
      expect(checkLimit(merged, MANY_SERVICES)).toBe(OUT_OF_DATE);
    }
  });
  it("another service with a Worth a look gap that isn't read in part: the part not checked, never the gap named", () => {
    const failed = live(map(withChecks(), r => r.collection === "needed_positions" ? ended(r, "timeout") : r), kids);
    const gap = failed.findings.find(f => f.kind === "worth-a-look")!;
    expect(gap).toBeDefined();
    const look: SundayBrief = { ...whole, findings: [...whole.findings, gap] };
    expect(look.partial).toBeUndefined();
    const PART = "Part of your services couldn't be checked, so this isn't a full picture.";
    for (const merged of [merge(cam, look), merge(look, cam)]) {
      expect(phoneGap(merged, MANY_SERVICES)).toEqual({ text: PART, named: false });
      expect(checkLimit(merged, MANY_SERVICES)).toBe(PART);
    }
  });
});

describe("the Services page: named on a phone, the Mac's page byte for byte as before", () => {
  const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
  const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
  afterEach(() => { markPhone({ classList: { add: () => {} } }, MAC); });
  const page = (b: SundayBrief) => renderToStaticMarkup(React.createElement(SundayPage, {
    brief: b, names: nov22Capture().names, busy: false, problem: "", sender: "Pat", connected: true, hasRecording: false, configured: true,
    canReword: false, decisions: [], onDecisions: () => undefined, operations: null, onCheck: () => undefined, onRecording: () => undefined, onExample: () => undefined,
  }));
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replace(/\s+/g, " ");
  const lede = (html: string) => text(/<p class="lede">(.*?)<\/p>/u.exec(html)![1]!).trim();

  it("on a phone, the lede gives the answer, then names the gap", () => {
    markPhone({ classList: { add: () => {} } }, IPHONE);
    expect(lede(page(live(filled(repeating(nov22Capture())))))).toMatch(/^Nothing in what was read needs a decision, and \d+ (?:thing is|things are) worth a look\. Ozzie couldn't check 1 person's repeating blockouts\.$/u);
    expect(lede(page(live(repeating(nov22Capture()))))).toMatch(/^\d+ things need a decision and \d+ (?:is|are) worth a look\. Ozzie couldn't check 1 person's repeating blockouts\.$/u);
  });

  it("with nothing to decide in the services read while another watched isn't read yet, neither Today's answer nor its Sunday Ready brief vouches for them all (issues 227 and 229)", () => {
    const PART = "Part of your services couldn't be checked, so this isn't a full picture.", brief = live(filled(nov22Capture()));
    expect(phoneGap(brief, brief.day!)).toBeNull();
    const store = { get: () => null, set: () => undefined };
    const today = (over: object) => text(renderToStaticMarkup(React.createElement(TodayPage, { brief, names: nov22Capture().names, onSunday: () => undefined, now: AT, zone: "America/New_York", store, ...over })));
    for (const device of [IPHONE, MAC]) {
      markPhone({ classList: { add: () => {} } }, device);
      expect(today({})).toMatch(/Nothing on Sunday needs a decision\./u);
      const unread = today({ alsoUnread: true, notCounted: ["Youth Night hasn't been checked yet."] });
      expect(unread).toContain(PART);
      expect(unread).not.toMatch(/Nothing (?:on|in|needs)/u);
    }
    // Rooms and follow-ups that weren't read are said the same way, of the service itself.
    const unreadRooms = sundayOperations(map(withFictionalOperations(filled(nov22Capture())), r => /^(?:calendar|people_workflow)/u.test(r.collection) ? ended(r, "timeout") : r), rules, { now: AT });
    for (const device of [IPHONE, MAC]) {
      markPhone({ classList: { add: () => {} } }, device);
      expect(unreadLines(unreadRooms, undefined).length).toBeGreaterThan(0);
      const said = today({ operations: unreadRooms });
      expect(said).not.toMatch(/Nothing (?:on|in) /u);
      expect(said).toContain("couldn't be checked, so this isn't a full picture.");
    }
    // Thursday's brief too (Codex review 7, sweep).
    expect(text(renderToStaticMarkup(React.createElement(SundayReadyBrief, { brief, names: {}, operations: unreadRooms, onSunday: () => undefined })))).not.toContain("Nothing needs a decision");
    const ready = (over: object) => text(renderToStaticMarkup(React.createElement(SundayReadyBrief, { brief, names: {}, onSunday: () => undefined, ...over })));
    expect(ready({})).toContain("Nothing needs a decision");
    // A repeating blockout Ozzie can't place is a part not checked there too (Codex review 4, M4).
    const gap = ready({ brief: live(filled(repeating(nov22Capture()))) });
    expect(gap).toContain(NOT_FULL);
    expect(gap).not.toContain("Nothing needs a decision");
    expect(ready({ unread: true, notCounted: ["Youth Night hasn't been checked yet."] })).toMatch(/Part of your services couldn't be checked, so this isn't a full picture\..*What I didn't check.*Youth Night hasn't been checked yet\./u);
    expect(ready({ unread: true })).not.toContain("Nothing needs a decision");
    // The service whose day has passed was checked: what Ozzie waits for, as Today's card says it.
    const waiting = "Ozzie is waiting for the next Sunday Morning plan in Planning Center.";
    expect(ready({ brief: null, waiting })).toContain(waiting);
    expect(ready({ brief: null, waiting })).not.toContain("hasn't been checked yet");
  });

  it("on the Mac, the page is the same with the field and without it, and never names the gap", () => {
    for (const b of [live(repeating(nov22Capture())), live(filled(repeating(nov22Capture()))), live(repeating(blakeDenied(withChecks())), kids)]) {
      expect(b.standing_gaps).toBeDefined();
      const html = page(b);
      expect(html).toBe(page(without(b)));
      expect(text(html)).not.toContain("Ozzie couldn't check");
      expect(text(html)).toContain("couldn't be checked for this service time.");
    }
  });
});

describe("what Keeping watch compares and a check while closed gives back: unchanged but for the field's ids", () => {
  it("the print and kept keys are the same with or without it; the brief carries ids only", () => {
    const capture = repeating(blakeDenied(withChecks()));
    const digest = checkFindings(capture, kids, AT)!;
    expect(digest.brief.standing_gaps).toEqual({ blockouts_repeating: [PEOPLE.lyricsPending], blockouts_other: [], background_checks: [PEOPLE.nurseryConfirmed] });
    expect(digest.print).toBe(shownPrint(without(digest.brief), digest.ops));
    expect(digest.found).toEqual(foundOf(without(digest.brief), digest.ops));
    const text = JSON.stringify(digest.brief.standing_gaps);
    for (const name of Object.values(capture.names)) for (const part of name.split(" ")) expect(text).not.toContain(part);
  });
});

// A Mac's headline, Today, the spoken briefing and Ask, beside a gap that isn't a repeating blockout.
describe("never a plain all-clear beside a blockout Ozzie couldn't read (Codex review 7, #11)", () => {
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replace(/\s+/g, " ");
  const run = (edit: (c: SundayCapture) => SundayCapture) => {
    const capture = edit(filled(nov22Capture())), brief = live(capture);
    const page = text(renderToStaticMarkup(React.createElement(SundayPage, { brief, names: capture.names, busy: false, problem: "", sender: "Pat", connected: true, hasRecording: false, configured: true,
      canReword: false, decisions: [], onDecisions: () => undefined, operations: null, onCheck: () => undefined, onRecording: () => undefined, onExample: () => undefined })));
    const today = text(renderToStaticMarkup(React.createElement(TodayPage, { brief, names: capture.names, onSunday: () => undefined, now: AT, zone: "America/New_York", store: { get: () => null, set: () => undefined }, operations: null } as never)));
    const spoken = buildSpokenBriefing({ attention: null, sunday: brief, operations: null, ignoredInstructions: 0, quietCount: 0 }, { timeZone: "America/New_York" }).sections[0]!.sentences.join(" ");
    return { brief, page, today, spoken };
  };

  it("says what was read, on a Mac, where the blockout's times can't be read", () => {
    const gap = run(unreadableTimes);
    expect(gap.brief.standing_gaps?.blockouts_other).toHaveLength(1);
    expect(gap.page).toContain("Nothing in what was read needs a decision");
    expect(gap.page).not.toContain("Nothing needs a decision");
    expect(gap.today).not.toContain("Nothing on Sunday needs a decision.");
    expect(gap.today).not.toContain("Nothing needs you right now.");
    expect(gap.spoken).not.toMatch(/nothing needs a decision/iu);
    // A repeating blockout alone leaves them as they were (owner decision).
    const repeats = run(repeating);
    expect(repeats.page).toContain("Nothing needs a decision");
    expect(repeats.today).toContain("Nothing on Sunday needs a decision.");
  });

  it("says it in Ask too, and of several services when any one of them has such a gap", async () => {
    const asked = async (edit: (c: SundayCapture) => SundayCapture) => {
      // (Blake's background check is read and current, so nothing but the blockout is in question; Codex review 33, #1.)
      const current = map(withChecks(), r => blakes(r) ? { ...r, body: { data: [{ type: "BackgroundCheck", id: "950", attributes: { status: "complete_clear", current: true, expires_on: null }, relationships: { person: { data: { type: "Person", id: PEOPLE.nurseryConfirmed } } } }] } } : r);
      const marked: SundayRules = { ...rules, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }] };
      const capture = edit(filled(current)), data = harnessData({ mode: "live", capture, rules: marked });
      // (No rooms or follow-ups, so only the Services check is in question.)
      data.brief = live(capture, marked);
      data.operations = null;
      return (await openDecisions(new HarnessTools(data, new HarnessSession(), { now: () => AT }), new AbortController().signal)).paragraphs;
    };
    expect(await asked(unreadableTimes)).toContain("Nothing in what was read needs a decision.");
    expect(await asked(unreadableTimes)).not.toContain(NOTHING_OPEN);
    expect(await asked(repeating)).toContain(NOTHING_OPEN);
    const merged = (other: SundayBrief) => mergeParts({ brief: live(filled(repeating(nov22Capture()))), decisions: [] }, [{ plan_id: "9100", brief: other, decisions: [] }]).brief;
    expect(readShort(merged(live(filled(unreadableTimes(nov22Capture())))))).toBe(true);
    expect(readShort(merged(live(filled(repeating(nov22Capture())))))).toBe(false);
    expect(readShort(merged(live(filled(nov22Capture()))))).toBe(false);
  });
});

describe("a first result's line about another service watched (Codex review 7, sweep)", () => {
  it("says nothing of it as needing nothing when its own rooms weren't read", () => {
    const brief = live(filled(nov22Capture())), day = brief.day!;
    const operations = (r: (x: SundayRead) => SundayRead) => sundayOperations(map(withFictionalOperations(filled(nov22Capture())), r), rules, { now: AT });
    expect(otherLimit({ brief, operations: operations(r => r) }, day)).toBeNull();
    expect(otherLimit({ brief, operations: operations(r => r.collection.startsWith("calendar") ? ended(r, "timeout") : r) }, day))
      .toBe(NOT_FULL);
  });
});

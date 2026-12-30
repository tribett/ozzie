// Today's three groups and setting an item aside, on fixed fictional data. Which item goes where is
// decided by its state alone (today-groups.ts); these tests pin each rule.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { evaluateAttentionImport, type Message } from "../../../core/src/attention-import/index.js";
import { harborAttentionImport } from "../../../core/src/fictional-attention.js";
import { defaultPlan, TEMPLATES, type Responsibility } from "../../../core/src/harness/responsibilities.js";
import { nov22Capture, nov22LaterCapture } from "../../../core/src/fictional-sunday.js";
import { buildSundayBrief, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { sundayOperations } from "../../../core/src/operations-capture.js";
import { applyDecisions, openCount } from "../../../core/src/sunday-decisions.js";
import type { SundayCapture } from "../../../core/src/sunday-capture.js";
import type { NoticedItem, RunnerView, WriteUp } from "../src/responsibility-runner.js";
import { copyText, NoticedCard } from "../src/responsibility-views.js";
import { preparedTitle } from "../src/responsibility-words.js";
import {
  ageText, backText, CAN_SET_ASIDE, checkedText, checkIsOld, compareShown, countText, decisionLines, DECISIONS_NAMED, eventDayText, firstStart, followUpsText, GROUP_OF, groupToday, ledeText, markText, newestCheck, partOf,
  notesReadyText, oldestCheck, pageNotes, serviceChecks, deadlineCap,
  progressEmptyText, regularLine, regularMissedText, reportState, setAsideChoices, type SundayShown, sundayCount, sundayCountText, todayItems, todayMemory, type RegularCheck, type TodayInput, type TodayItem,
} from "../src/today-groups.js";
import { sundayItemIds, TodayPage, unreadLines } from "../src/today-page.js";
import { DayProvider } from "../src/day-words.js";
import { dayWords } from "../../../core/src/service-day.js";
import { promise } from "../src/promises.js";
import { HIDDEN_WORDS, text } from "./harness-fakes.js";

const ET = "America/New_York";
const FRI = "2026-11-20T15:00:00.000Z"; // Friday 10:00 AM in New York
const capture = nov22Capture();
const names = capture.names;
const brief = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true);
const report = evaluateAttentionImport(harborAttentionImport());
if (!report.ok) throw new Error("fixture");
const attention = { findings: report.findings, messages: report.sources.filter((s): s is Message => "subject" in s), evaluated_at: report.evaluated_at, zone: ET };

const KEEP = "00000000-0000-4000-8000-000000000001", ROOMS = "00000000-0000-4000-8000-000000000002", BRIEF = "00000000-0000-4000-8000-000000000003";
const ENDED = "00000000-0000-4000-8000-000000000004";
function responsibility(id: string, template: keyof typeof TEMPLATES, over: Partial<Responsibility> = {}): Responsibility {
  const t = TEMPLATES[template];
  return { ...defaultPlan(template, FRI, ET), id, title: t.title, skill_id: t.skill_id, status: "active", created_at: "2026-11-17T14:00:00.000Z",
    confirmed_at: "2026-11-17T14:00:00.000Z", runs: [], open_run: null, ...over };
}
const noticedItem = (over: Partial<NoticedItem> & Pick<NoticedItem, "id" | "responsibility_id" | "kind">): NoticedItem =>
  ({ template: "keep-sunday-covered", at: FRI, ...over });
const view = (over: Partial<RunnerView> = {}): RunnerView => ({
  available: true, paused_all: false, items: [], noticed: [], writeups: {}, next: {}, running: null, unseen: 0, open_today: false, ...over,
});
/** A job's write-up as the runner keeps it: people as id tokens (501 is Avery Brightwater in the fictional Sunday). */
const writeup = (item: string, over: Partial<WriteUp> & { none?: true } = {}): WriteUp => over.none
  ? { item, responsibility_id: KEEP, run_id: "00000000-0000-4000-8000-0000000000aa", organization: capture.organization, at: over.at ?? "2026-11-20T14:00:04.000Z", kind: "none", why: over.why ?? "off" }
  : ({
  item, responsibility_id: KEEP, run_id: "00000000-0000-4000-8000-0000000000aa", organization: capture.organization, at: "2026-11-20T14:00:04.000Z", kind: "written",
  lines: ["For Sunday November 22, this check found 2 items that need a decision and 2 worth a look.", "{{person:501}} hasn't accepted Greeter yet."],
  based_on: "Based on: Planning Center Services, checked Fri, Nov 20, 9:00 AM", gaps: [], steps: ["Looked at this Sunday's overview — all of it"], ai_steps: 2, ...over,
});
const input = (over: Partial<TodayInput> = {}): TodayInput => ({ now: FRI, attention: null, sunday: null, watch: null, firstSeen: {}, ...over });
const sundayAt = (checked_at: string, decisions = 2, answers: string[] = []) => ({ plan_id: "92902197", checked_at, decisions, answers });
const groupsOf = (items: TodayItem[]) => Object.fromEntries(items.map(i => [i.id, GROUP_OF[i.state]]));
/** The fictional email's item id: its finding id (JSON) in the characters kept on this Mac. */
const EMAIL = "email:_harbor_office_CAL-01_location-unavailable_";
/** The same Sunday, with Planning Center recording that the pending Lyrics request was sent. */
const sentBrief: SundayBrief = { ...brief, findings: brief.findings.map(f => f.kind === "pending" ? { ...f, notification: "sent" as const } : f) };
const memoryStore = (seed: Record<string, string> = {}) => {
  const m = new Map(Object.entries(seed));
  return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); }, raw: m };
};

describe("which group an item is in", () => {
  it("is decided by its state alone, and only what waits on the person can be set aside", () => {
    expect(GROUP_OF).toEqual({ "needs-decision": "attention", "needs-you": "attention", prepared: "review", "waiting-answer": "progress", "under-way": "progress" });
    expect(CAN_SET_ASIDE).toEqual({ attention: true, review: true, progress: false });
  });

  it("puts a finding that needs a decision in Needs your attention, prepared work in Ready to review, and work under way in In progress", () => {
    const checked = "2026-11-20T14:00:00.000Z";
    const items = todayItems(input({
      attention, sunday: sundayAt(checked, 2, ["Lyrics"]),
      watch: view({
        items: [responsibility(KEEP, "keep-sunday-covered"), responsibility(ROOMS, "watch-room-bookings"), responsibility(BRIEF, "morning-briefing")],
        noticed: [
          noticedItem({ id: "keep-found", responsibility_id: KEEP, kind: "found", decisions: 2, drafts: 1, at: "2026-11-20T14:00:04.000Z", check: { plan_id: "92902197", completed_at: checked } }),
          noticedItem({ id: "rooms-found", responsibility_id: ROOMS, template: "watch-room-bookings", kind: "found", findings: { rooms: 1 } }),
          noticedItem({ id: "briefing", responsibility_id: BRIEF, template: "morning-briefing", kind: "briefing" }),
        ],
        writeups: { "keep-found": writeup("keep-found"), "rooms-found": writeup("rooms-found", { responsibility_id: ROOMS }) },
      }),
    }));
    expect(groupsOf(items)).toEqual({
      [EMAIL]: "attention",
      // Sunday's decisions, and Keep Sunday covered's write-up of them, are on the Sunday card.
      "sunday:92902197": "attention",
      // A write-up never moves a report out of Needs your attention.
      "noticed:rooms-found": "attention",
      "noticed:briefing": "review",
      [`watching:${KEEP}`]: "progress", [`watching:${ROOMS}`]: "progress", [`watching:${BRIEF}`]: "progress",
      "answers:92902197": "progress",
    });
    // Every item is in exactly one group, so the three counts add up to the items.
    const g = groupToday(items, {}, FRI);
    expect(g.attention.length + g.review.length + g.progress.length).toBe(items.length);
    expect(new Set(items.map(i => i.id)).size).toBe(items.length);
  });

  it("treats a report as prepared only for a briefing or notes ready on the Sunday page, never because of a write-up", () => {
    const found = noticedItem({ id: "f", responsibility_id: KEEP, kind: "found", decisions: 1 });
    expect(reportState(found)).toBe("needs-decision");
    expect(reportState.length).toBe(1);
    expect(reportState({ ...found, drafts: 1 })).toBe("prepared");
    expect(reportState(noticedItem({ id: "b", responsibility_id: BRIEF, kind: "briefing" }))).toBe("prepared");
  });

  it("shows something Ozzie noticed about Sunday with nothing prepared on the Sunday card instead of counting it twice", () => {
    const found = noticedItem({ id: "keep-found", responsibility_id: KEEP, kind: "found", decisions: 2, at: "2026-11-20T13:00:00.000Z" });
    const watch = view({ items: [responsibility(KEEP, "keep-sunday-covered")], noticed: [found] });
    // A day whose B1 plans Ozzie can't tell apart is asked about whether or not a check is on screen, and never while
    // the church isn't connected (the connect card says what to do then).
    const line = "B1 Church lists more than one plan on Sunday, December 6, and Ozzie can't tell which one is this service.";
    for (const sunday of [sundayAt("2026-11-20T14:00:00.000Z"), null]) {
      const asked = todayItems(input({ watch, sunday, choosePlan: line })).filter(i => i.subject.type === "choose-plan");
      expect(asked).toEqual([{ id: "choose-plan", state: "needs-you", since: null, subject: { type: "choose-plan", line } }]);
    }
    expect(todayItems(input({ watch, sunday: null, choosePlan: line, notConnected: true })).some(i => i.subject.type === "choose-plan")).toBe(false);
    expect(todayItems(input({ watch, sunday: null, choosePlan: null })).some(i => i.subject.type === "choose-plan")).toBe(false);
    // With no check on screen the unchecked-service card would say the same sentence: only the asking card shows.
    expect(todayItems(input({ watch, sunday: null, choosePlan: line })).some(i => i.subject.type === "sunday-unchecked")).toBe(false);
    expect(todayItems(input({ watch, sunday: null, choosePlan: null })).some(i => i.subject.type === "sunday-unchecked")).toBe(true);
    // Its card is a setup card: a muted badge saying what Ozzie is waiting for, as "Waiting for a plan" and "Not connected
    // yet" are, never the findings' "Needs a decision" (issue 58, item 3).
    const html = renderToStaticMarkup(React.createElement(TodayPage, { brief: null, names: {}, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(),
      choosePlan: { line, onSettings: () => {} } }));
    const card = html.slice(html.lastIndexOf("<article", html.indexOf("Choose which plan Ozzie watches")));
    expect(card).toMatch(/^<article[^>]*><div class="find-top"><span class="badge b-muted"><svg[^]*?<\/svg>Waiting for your choice<\/span>/u);
    expect(card.slice(0, card.indexOf("</article>"))).not.toContain("Needs a decision");
    // The check on screen is newer: the card carries the report.
    const folded = todayItems(input({ watch, sunday: sundayAt("2026-11-20T14:00:00.000Z") }));
    expect(folded.filter(i => GROUP_OF[i.state] === "attention").map(i => i.id)).toEqual(["sunday:92902197"]);
    expect(folded[0]!.subject).toMatchObject({ type: "sunday", decisions: 2, noticed: { id: "keep-found" } });
    // The person has decided everything on Sunday since: the old report isn't shown at all.
    const decided = todayItems(input({ watch, sunday: sundayAt("2026-11-20T14:00:00.000Z", 0) }));
    expect(decided.filter(i => GROUP_OF[i.state] === "attention")).toEqual([]);
    // No check on screen yet: the report is its own item.
    const alone = todayItems(input({ watch }));
    expect(alone.filter(i => GROUP_OF[i.state] === "attention").map(i => i.id)).toEqual(["sunday-unchecked", "noticed:keep-found"]);
  });

  it("keeps only each responsibility's newest report; a later check that found nothing new doesn't resolve it", () => {
    const older = noticedItem({ id: "old", responsibility_id: ROOMS, template: "watch-room-bookings", kind: "found", findings: { rooms: 1 }, at: "2026-11-19T15:00:00.000Z" });
    const newer = { ...older, id: "new", findings: { rooms: 2 }, at: "2026-11-20T12:00:00.000Z" };
    const clear = noticedItem({ id: "clear", responsibility_id: ROOMS, template: "watch-room-bookings", kind: "clear", at: "2026-11-20T14:00:00.000Z" });
    const items = todayItems(input({ watch: view({ items: [responsibility(ROOMS, "watch-room-bookings")], noticed: [clear, newer, older] }) }));
    expect(items.filter(i => i.subject.type === "noticed").map(i => i.id)).toEqual(["noticed:new"]);
  });

  it("leaves out reports from a responsibility that has ended", () => {
    const items = todayItems(input({ watch: view({
      items: [responsibility(ENDED, "keep-sunday-covered", { status: "ended" })],
      noticed: [noticedItem({ id: "x", responsibility_id: ENDED, kind: "found", decisions: 1, drafts: 1 })],
    }) }));
    expect(items.map(i => i.id)).toEqual(["sunday-unchecked"]);
  });

  it("asks the person to add access only until a later check finishes; other problems stay on the card in In progress", () => {
    const keep = responsibility(KEEP, "keep-sunday-covered");
    const access = noticedItem({ id: "access", responsibility_id: KEEP, kind: "couldnt-check", code: "denied", access: true, at: "2026-11-20T14:00:00.000Z" });
    const missed = noticedItem({ id: "missed", responsibility_id: KEEP, kind: "missed", scheduled_for: "2026-11-20T12:00:00.000Z", missed_reason: "asleep", at: "2026-11-20T14:30:00.000Z" });
    const failed = noticedItem({ id: "failed", responsibility_id: KEEP, kind: "couldnt-check", code: "provider-failure", at: "2026-11-20T14:40:00.000Z" });
    const old = noticedItem({ id: "old-missed", responsibility_id: KEEP, kind: "missed", at: "2026-11-18T14:30:00.000Z" });
    const items = todayItems(input({ sunday: sundayAt(FRI, 0), watch: view({ items: [keep], noticed: [failed, missed, access, old] }) }));
    expect(groupsOf(items)).toEqual({ "noticed:access": "attention", [`watching:${KEEP}`]: "progress" });
    const card = items.find(i => i.id === `watching:${KEEP}`)!.subject;
    // The newest two problems from the last day; older ones are on What runs automatically.
    expect(card.type === "watching" && card.notes.map(n => n.id)).toEqual(["failed", "missed"]);
    const later = noticedItem({ id: "ok", responsibility_id: KEEP, kind: "clear", at: "2026-11-20T14:50:00.000Z" });
    expect(todayItems(input({ sunday: sundayAt(FRI, 0), watch: view({ items: [keep], noticed: [later, access] }) })).map(i => i.id)).toEqual([`watching:${KEEP}`]);
  });

  it("puts Sunday not checked yet in Needs your attention with no age, and Planning Center requests waiting for an answer in In progress", () => {
    const none = todayItems(input());
    expect(none).toEqual([{ id: "sunday-unchecked", state: "needs-you", since: null, subject: { type: "sunday-unchecked" } }]);
    const answers = todayItems(input({ sunday: sundayAt(FRI, 0, ["Lyrics"]), firstSeen: { "answers:92902197": "2026-11-18T15:00:00.000Z" } }));
    // Its time is when this Mac first showed it, so its age says "On Today" (FLO-3488 F19).
    expect(answers).toEqual([{ id: "answers:92902197", state: "waiting-answer", since: "2026-11-18T15:00:00.000Z", onToday: true, subject: { type: "answers", positions: ["Lyrics"] } }]);
  });

  it("measures the fictional email on its own fixed clock, from when its email arrived", () => {
    const [email] = todayItems(input({ attention }));
    expect(email!.since).toBe("2026-11-19T13:15:00Z");
    expect(email!.clock).toEqual({ now: "2026-11-19T14:00:00Z", zone: ET });
    expect(ageText(email!, email!.clock!.now, ET)).toBe("Waiting since 8:15 AM");
  });
});

describe("Sunday's decisions show once", () => {
  const CHECKED = "2026-11-20T14:00:00.000Z";
  const sameCheck = { plan_id: "92902197", completed_at: CHECKED };
  // A report is written a moment after the check it read has finished.
  const report = (over: Partial<NoticedItem> = {}) => noticedItem({
    id: "keep-found", responsibility_id: KEEP, kind: "found", decisions: 2, looks: 1, drafts: 1, at: "2026-11-20T14:00:04.000Z", check: sameCheck, ...over,
  });
  const keepWatch = (over: Partial<RunnerView> = {}) => view({ items: [responsibility(KEEP, "keep-sunday-covered")], noticed: [report()], ...over });
  const notProgress = (items: TodayItem[]) => items.filter(i => GROUP_OF[i.state] !== "progress").map(i => i.id);

  it("folds a Keep Sunday covered report read by the same check into the Sunday card, with its notes", () => {
    const items = todayItems(input({ watch: keepWatch(), sunday: sundayAt(CHECKED) }));
    expect(notProgress(items)).toEqual(["sunday:92902197"]);
    expect(items[0]!.subject).toMatchObject({ type: "sunday", decisions: 2, noticed: { id: "keep-found", drafts: 1 } });
    // Notes ready on the Sunday page are the report's notes, less the one the AI drafted (shown on its own).
    expect(pageNotes(report())).toBe(1);
    expect(pageNotes(report({ drafts: 2, drafted: true }))).toBe(1);
    expect(pageNotes(report({ drafts: 0 }))).toBe(0);
    expect(notesReadyText(1)).toBe("Ozzie has a note ready for these on the Services page. Nothing has been sent.");
    expect(notesReadyText(2)).toBe("Ozzie has 2 notes ready for these on the Services page. Nothing has been sent.");
  });

  it("puts Keep Sunday covered's write-up on the Sunday card, never as an item of its own", () => {
    const w = writeup("keep-found");
    const items = todayItems(input({ watch: keepWatch({ writeups: { "keep-found": w } }), sunday: sundayAt(CHECKED) }));
    expect(groupsOf(items)).toEqual({ "sunday:92902197": "attention", [`watching:${KEEP}`]: "progress" });
    expect(items[0]!.subject).toMatchObject({ type: "sunday", noticed: { id: "keep-found" }, writeup: w });
    // Why there is none goes on the card the same way.
    const none = writeup("keep-found", { none: true, why: "off" });
    expect(todayItems(input({ watch: keepWatch({ writeups: { "keep-found": none } }), sunday: sundayAt(CHECKED) }))[0]!.subject).toMatchObject({ writeup: none });
    expect(preparedTitle({ summary: null, draft: "Hi" })).toBe("Ozzie drafted a note for your services.");
  });

  it("leaves out a Keep services covered report that counts a service that has passed, and no other job's (issues 227 and 229)", () => {
    const rooms = { ...report({ check: { plan_id: "92902197", completed_at: CHECKED } }), id: "rooms-found", responsibility_id: ROOMS, template: "watch-room-bookings" as const };
    const watch = view({ items: [...keepWatch().items, responsibility(ROOMS, "watch-room-bookings")], noticed: [...keepWatch().noticed, rooms] });
    // Counted by the plan the report's check was of: its own item while no check is on screen, as always.
    expect(todayItems(input({ watch, sunday: null, countedPlan: "92902197" })).map(i => i.id)).toEqual(expect.arrayContaining(["noticed:keep-found", "noticed:rooms-found"]));
    // Passed (null), or moved on to the next plan: only its old number goes.
    for (const countedPlan of [null, "92903333"]) {
      const ids = todayItems(input({ watch, sunday: null, countedPlan })).map(i => i.id);
      expect(ids).not.toContain("noticed:keep-found");
      expect(ids).toContain("noticed:rooms-found");
    }
  });

  it("with no service to count, the church's follow-ups are an item of their own, counted as many as they are (issue 229)", () => {
    const items = todayItems(input({ sunday: null, followUps: 2, firstSeen: {} }));
    const own = items.find(i => i.subject.type === "follow-ups")!;
    expect(own).toMatchObject({ id: "follow-ups:church", state: "needs-decision", onToday: true, subject: { count: 2 } });
    expect(own.deadline).toBeUndefined();
    const { attention } = groupToday(items, {}, CHECKED);
    expect(attention.map(i => i.id)).toEqual(["sunday-unchecked", "follow-ups:church"]);
    // The Sunday card's own line, never a day's name: they are no service's.
    expect([1, 2].map(followUpsText)).toEqual([1, 2].map(n => decisionLines([], { rooms: 0, followUps: n }, "UTC").named[0]!.text));
    expect(ledeText({ attention, review: [], progress: [] })).toBe("3 things need your attention.");
    // Set aside like any other, and never beside a service's card, which counts them itself; none, no item.
    expect(groupToday(items, { "follow-ups:church": "2026-12-20T12:00:00Z" }, CHECKED).setAside.map(e => e.item.id)).toEqual(["follow-ups:church"]);
    // One church's, set aside, never hides another's (Codex review 4, M8).
    const [here, there] = ["1001", "1002"].map(church => todayItems(input({ sunday: null, followUps: 1, church })).find(i => i.subject.type === "follow-ups")!.id);
    expect([here, there]).toEqual(["follow-ups:1001", "follow-ups:1002"]);
    const other = todayItems(input({ sunday: null, followUps: 1, church: "1002" }));
    expect(groupToday(other, { [here!]: "2026-12-20T12:00:00Z" }, CHECKED).attention.map(i => i.id)).toContain(there);
    expect(todayItems(input({ sunday: sundayAt(CHECKED), followUps: 2 })).some(i => i.subject.type === "follow-ups")).toBe(false);
    expect(todayItems(input({ sunday: null, followUps: 0 })).some(i => i.subject.type === "follow-ups")).toBe(false);
  });

  it("leaves a report about another Sunday, or read by a newer check than the card's, as its own item", () => {
    const other = todayItems(input({ watch: keepWatch({ noticed: [report({ check: { plan_id: "93000000", completed_at: CHECKED } })] }), sunday: sundayAt(CHECKED) }));
    expect(notProgress(other)).toEqual(["sunday:92902197", "noticed:keep-found"]);
    const later = report({ check: { ...sameCheck, completed_at: "2026-11-20T14:30:00.000Z" }, at: "2026-11-20T14:30:04.000Z" });
    expect(notProgress(todayItems(input({ watch: keepWatch({ noticed: [later] }), sunday: sundayAt(CHECKED) })))).toEqual(["sunday:92902197", "noticed:keep-found"]);
    // A check on screen that is newer than the report's still carries it.
    expect(notProgress(todayItems(input({ watch: keepWatch(), sunday: sundayAt("2026-11-20T15:00:00.000Z") })))).toEqual(["sunday:92902197"]);
  });

  it("drops the report, and what the AI wrote for it, once nothing on Sunday needs a decision", () => {
    const items = todayItems(input({ watch: keepWatch({ writeups: { "keep-found": writeup("keep-found") } }), sunday: sundayAt(CHECKED, 0) }));
    expect(items.map(i => i.id)).toEqual([`watching:${KEEP}`]);
  });

  it("on a phone, the report folded into the Sunday card is in Today's answer: the write-up, when it was noticed, what changed, notes ready, and set aside", async () => {
    const { markPhone } = await import("../src/phone.js");
    markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 });
    try {
      const check = { plan_id: brief.plan.id, completed_at: brief.completed_at };
      const watch = { view: keepWatch({ noticed: [report({ check, at: FRI, overnight: true })], writeups: { "keep-found": writeup("keep-found", { at: FRI }) } }),
        now: FRI, onAutomatic: () => {}, onOpen: () => {} };
      const html = renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(), watch }));
      // The answer card, up to the Needs you list under it (the write-up is a section of its own inside the card).
      const answer = text(html.slice(html.indexOf('class="phone-answer'), html.indexOf('aria-labelledby="phone-needs-you"')));
      // The Mac card's own words and parts, under the answer: none of them dropped.
      expect(answer).toContain("Avery Brightwater hasn't accepted Greeter yet.");
      expect(answer).toContain("Based on: Planning Center Services, checked Fri, Nov 20, 9:00 AM");
      expect(answer).toMatch(/Ozzie noticed this at .+ while keeping an eye on your services\./u);
      expect(answer).toContain("Notes ready Ozzie has a note ready for these on the Services page. Nothing has been sent.");
      expect(answer).toContain("Overnight");
      expect(answer).toContain("Set aside until tomorrow");
      // Still no Sunday card of its own.
      expect(html).not.toContain("Needs a decision</span>");
      // Set aside, the report goes with it, to the set-aside list, and the answer stays.
      const aside = memoryStore();
      todayMemory(aside).setAsideUntil(`sunday:${brief.plan.id}`, "2026-11-21T05:00:00.000Z", FRI);
      const later = text(renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, zone: ET, store: aside, watch })));
      expect(later).toMatch(/Not yet\. Sunday has 2 things to decide\./u);
      expect(later).not.toContain("while keeping an eye on your services");
      expect(later).toContain("Set aside");
    } finally {
      markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 });
    }
  });

  it("on screen, the Sunday card leads with Keep Sunday covered's write-up, then the fixed decisions; or says quietly why there is no write-up", () => {
    const check = { plan_id: brief.plan.id, completed_at: brief.completed_at };
    const watchWith = (w: WriteUp) => ({ view: keepWatch({ noticed: [report({ check, at: FRI, overnight: true })], writeups: { "keep-found": w } }),
      now: FRI, onAutomatic: () => {}, onOpen: () => {} });
    const html = renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(), watch: watchWith(writeup("keep-found", { at: FRI })) }));
    const page = text(html);
    const attention = page.slice(page.indexOf("Needs your attention"), page.indexOf("Ready to review"));
    // Names are filled in on this Mac from the check on screen; the stored write-up holds only the id.
    expect(attention).toMatch(new RegExp(`Sunday has 2 things to decide\\. Needs a decision\\. Ozzie checked your services at ${new Date(FRI).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}: For Sunday November 22, this check found 2 items that need a decision and 2 worth a look\\. Avery Brightwater hasn't accepted Greeter yet\\. Based on: Planning Center Services, checked Fri, Nov 20, 9:00 AM See how this works Greeter: `, "u"));
    expect(attention).toMatch(/Ozzie noticed this at .+ while keeping an eye on your services\. Notes ready Ozzie has a note ready for these on the Services page\. Nothing has been sent\. Open Services/u);
    expect(html).not.toContain("Read Ozzie&#x27;s write-up");
    // No extra item: the write-up is on the card it belongs to.
    expect(page).toContain("Ready to review , 0 items");
    expect(page).not.toMatch(HIDDEN_WORDS);
    // AI help set up but no write-up this run: one quiet line says why, and the fixed decisions are as before.
    const spent = text(renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(),
      watch: watchWith(writeup("keep-found", { none: true, why: "spent" })) })));
    expect(spent).toMatch(/Sunday has 2 things to decide\. Needs a decision\. No write-up this time: AI help has reached its limit for now\. This card shows what Ozzie's own check of Planning Center found\. Greeter: /u);
    const bare = page.replace(/Ozzie checked your services at .+? See how this works /u, "");
    // One run's own limit is not the allowance (review G).
    const ranPast = text(renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(),
      watch: watchWith(writeup("keep-found", { none: true, why: "run-limit" })) })));
    expect(ranPast).toContain("No write-up this time: the AI's answer ran past what one run may use. This card shows what Ozzie's own check of Planning Center found.");
    expect(ranPast).not.toContain("reached its limit");
    // The AI company's account out of credit (review F5): its own sentence, never "ran past".
    const noCredit = text(renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(),
      watch: watchWith(writeup("keep-found", { none: true, why: "no-credit" })) })));
    expect(noCredit).toContain("No write-up this time: the AI company says your account has no credit left, or has reached a spending limit. This card shows what Ozzie's own check of Planning Center found.");
    expect(noCredit).not.toContain("ran past");
    // Paused during its write-up: none is kept, and nothing is said (review G).
    const paused = renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(),
      watch: watchWith(writeup("keep-found", { none: true, why: "stopped" })) }));
    expect(paused).not.toContain("writeup-none");
    expect(text(paused)).toBe(bare);
    expect(spent.replace(/No write-up this time: [^.]+\. This card shows what Ozzie's own check of Planning Center found\. /u, "")).toBe(bare);
    // No AI route set up: no line at all, just the check (review H, L15).
    const off = text(renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(),
      watch: watchWith(writeup("keep-found", { none: true, why: "off" })) })));
    expect(off).not.toContain("No write-up this time");
    expect(off).toBe(bare);
  });
});

describe("Sunday's count", () => {
  it("is things to decide wherever it shows (the sidebar, the Sunday card); Worth a look is counted apart, never added in", () => {
    const open = openCount(applyDecisions(brief, []));
    expect(open).toMatchObject({ decisions: 2, looks: 2 });
    expect(sundayCount(open)).toBe(2);
    expect(sundayCount(null)).toBe(0);
    expect(sundayCountText(2)).toBe("2 things to decide");
    expect(sundayCountText(1)).toBe("1 thing to decide");
    const page = text(renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore() })));
    expect(page).toContain(`Sunday has ${sundayCountText(sundayCount(open))}.`);
  });
});

describe("ages in plain words", () => {
  const waiting = (since: string) => ageText({ since, state: "needs-decision" }, FRI, ET);
  it("counts calendar days on the given clock", () => {
    expect(waiting("2026-11-20T13:15:00.000Z")).toBe("Waiting since 8:15 AM");
    expect(waiting("2026-11-20T05:30:00.000Z")).toBe("Waiting since 12:30 AM");
    expect(waiting("2026-11-20T04:30:00.000Z")).toBe("Waiting since yesterday"); // 11:30 PM Thursday in New York
    expect(waiting("2026-11-16T15:00:00.000Z")).toBe("Waiting 4 days");
    // Across the end of daylight saving time (November 1) it is still whole days.
    expect(ageText({ since: "2026-10-31T16:00:00.000Z", state: "prepared" }, "2026-11-02T17:00:00.000Z", ET)).toBe("Waiting 2 days");
  });
  it("says Started for work under way, and never shows a time in the future or an unknown one", () => {
    expect(ageText({ since: "2026-11-17T14:00:00.000Z", state: "under-way" }, FRI, ET)).toBe("Started 3 days ago");
    expect(ageText({ since: "2026-11-19T14:00:00.000Z", state: "under-way" }, FRI, ET)).toBe("Started yesterday");
    expect(ageText({ since: "2026-11-20T14:00:00.000Z", state: "under-way" }, FRI, ET)).toBe("Started at 9:00 AM");
    expect(waiting("2026-11-21T15:00:00.000Z")).toBe("Waiting since 10:00 AM");
    expect(ageText({ since: null, state: "needs-you" }, FRI, ET)).toBeNull();
    expect(ageText({ since: "not a time", state: "needs-you" }, FRI, ET)).toBeNull();
  });
});

describe("setting an item aside", () => {
  it("offers tomorrow and Monday, each from the start of that day on this Mac's clock", () => {
    expect(setAsideChoices(FRI, ET)).toEqual([
      { label: "Set aside until tomorrow", until: "2026-11-21T05:00:00.000Z" },
      { label: "Set aside until Monday", until: "2026-11-23T05:00:00.000Z" },
    ]);
    // Sunday: tomorrow is Monday, so it is offered once.
    expect(setAsideChoices("2026-11-22T15:00:00.000Z", ET)).toEqual([{ label: "Set aside until tomorrow", until: "2026-11-23T05:00:00.000Z" }]);
    // Monday: the Monday choice is next week's.
    expect(setAsideChoices("2026-11-23T15:00:00.000Z", ET)[1]).toEqual({ label: "Set aside until next Monday", until: "2026-11-30T05:00:00.000Z" });
    // Saturday October 31: tomorrow starts before daylight saving time ends that night.
    expect(setAsideChoices("2026-10-31T15:00:00.000Z", ET)[0]!.until).toBe("2026-11-01T04:00:00.000Z");
    expect(backText("2026-11-21T05:00:00.000Z", FRI, ET)).toBe("Back tomorrow");
    expect(backText("2026-11-23T05:00:00.000Z", FRI, ET)).toBe("Back Monday");
    expect(backText("2026-11-30T05:00:00.000Z", "2026-11-23T15:00:00.000Z", ET)).toBe("Back Monday, November 30");
  });

  it("takes an item out of its group until its time, then brings it back on time with its age", () => {
    const items = todayItems(input({ attention, sunday: sundayAt(FRI, 2), firstSeen: { "sunday:92902197": "2026-11-16T15:00:00.000Z" },
      watch: view({ items: [responsibility(KEEP, "keep-sunday-covered")] }) }));
    const until = "2026-11-23T05:00:00.000Z";
    const aside = groupToday(items, { "sunday:92902197": until, [`watching:${KEEP}`]: until }, FRI);
    expect(aside.attention.map(i => i.id)).toEqual([EMAIL]);
    expect(aside.setAside.map(e => e.item.id)).toEqual(["sunday:92902197"]);
    // Work under way can't be set aside: it stays in In progress.
    expect(aside.progress.map(i => i.id)).toEqual([`watching:${KEEP}`]);
    expect(groupToday(items, { "sunday:92902197": until }, "2026-11-23T04:59:59.999Z").setAside).toHaveLength(1);
    const back = groupToday(items, { "sunday:92902197": until }, until);
    expect(back.setAside).toEqual([]);
    expect(back.attention.map(i => i.id)).toContain("sunday:92902197");
    // First on Today on this Mac a week ago: said as that, never as how long the finding has been waiting (FLO-3488 F19).
    expect(ageText(back.attention.find(i => i.id === "sunday:92902197")!, until, ET)).toBe("On Today for 7 days");
  });

  it("is kept on this Mac by id and time only, forgets what's already back, and ignores anything malformed", () => {
    const store = memoryStore();
    const memory = todayMemory(store);
    memory.setAsideUntil("sunday:92902197", "2026-11-21T05:00:00.000Z", FRI);
    memory.setAsideUntil("noticed:a:2026-11-20T15:00:00.000Z:found", "2026-11-23T05:00:00.000Z", FRI);
    expect(todayMemory(store).setAside()).toEqual({ "sunday:92902197": "2026-11-21T05:00:00.000Z", "noticed:a:2026-11-20T15:00:00.000Z:found": "2026-11-23T05:00:00.000Z" });
    // A day later the first is back; the next write forgets it.
    expect(memory.setAsideUntil("email:FIND-1", "2026-11-23T05:00:00.000Z", "2026-11-21T15:00:00.000Z")).toEqual({
      "noticed:a:2026-11-20T15:00:00.000Z:found": "2026-11-23T05:00:00.000Z", "email:FIND-1": "2026-11-23T05:00:00.000Z" });
    expect(memory.bringBack("email:FIND-1")).toEqual({ "noticed:a:2026-11-20T15:00:00.000Z:found": "2026-11-23T05:00:00.000Z" });
    const stored = store.raw.get("ozzie.today.set-aside.v1")!;
    for (const name of Object.values(names)) expect(stored).not.toContain(name);
    for (const junk of ["{", JSON.stringify({ version: 2, items: { "sunday:1": FRI } }), JSON.stringify({ version: 1, items: { "Avery Brightwater": FRI, "sunday:1": "soon" } })]) {
      expect(todayMemory(memoryStore({ "ozzie.today.set-aside.v1": junk })).setAside()).toEqual({});
    }
  });

  it("notes when an item was first on Today, once", () => {
    const store = memoryStore();
    const memory = todayMemory(store);
    expect(memory.noteSeen(["sunday:92902197"], FRI)).toEqual({ "sunday:92902197": FRI });
    expect(memory.noteSeen(["sunday:92902197"], "2026-11-21T15:00:00.000Z")).toBeNull();
    // A month later, one that isn't on Today any more is forgotten.
    expect(memory.noteSeen(["sunday:93000000"], "2026-12-25T15:00:00.000Z")).toEqual({ "sunday:93000000": "2026-12-25T15:00:00.000Z" });
  });

  it("F19: an item back on Today after days away is on Today since it came back, not for the days it was gone", () => {
    const memory = todayMemory(memoryStore());
    const MON = "2026-11-16T15:00:00.000Z", TUE = "2026-11-17T15:00:00.000Z";
    expect(memory.noteSeen(["sunday:92902197"], MON)).toEqual({ "sunday:92902197": MON });
    // Tuesday's check finds nothing to decide: the card leaves Today. Its first time is kept while it is away.
    expect(memory.noteSeen([], TUE)).toBeNull();
    // Friday it is back: its age starts again.
    expect(memory.noteSeen(["sunday:92902197"], FRI)).toEqual({ "sunday:92902197": FRI });
    const item = todayItems(input({ sunday: sundayAt(FRI, 2), firstSeen: memory.firstSeen() })).find(i => i.id === "sunday:92902197")!;
    expect(ageText(item, FRI, "America/New_York")).toBe("On Today since 10:00 AM");
    // It stays: nothing changes.
    expect(memory.noteSeen(["sunday:92902197"], "2026-11-20T18:00:00.000Z")).toBeNull();
  });

  it("F19: an item missing only because its check wasn't read whole hasn't left", () => {
    const memory = todayMemory(memoryStore());
    const MON = "2026-11-16T15:00:00.000Z";
    memory.noteSeen(["sunday:92902197", "job-question:r1"], MON);
    // Out of date: the card is missing, but unsure; the job question really went.
    expect(memory.noteSeen([], "2026-11-20T15:00:00.000Z", id => id.startsWith("sunday:"))).toBeNull();
    expect(memory.noteSeen(["sunday:92902197", "job-question:r1"], "2026-11-20T17:00:00.000Z")).toEqual({ "sunday:92902197": MON, "job-question:r1": "2026-11-20T17:00:00.000Z" });
    // Seen away from Today by a check read whole (App.tsx), back later: starts again.
    memory.noteAway(["sunday:92902197"], "2026-11-20T18:00:00.000Z");
    expect(memory.noteSeen(["sunday:92902197", "job-question:r1"], "2026-11-20T20:00:00.000Z")?.["sunday:92902197"]).toBe("2026-11-20T20:00:00.000Z");
  });

  it("F19: back on Today while Today isn't on screen (an Undo on Services): within the hour it never left, after it starts again", () => {
    const memory = todayMemory(memoryStore());
    const MON = "2026-11-16T15:00:00.000Z";
    memory.noteSeen(["sunday:92902197"], MON);
    memory.noteAway(["sunday:92902197"], "2026-11-20T13:10:00.000Z");
    memory.noteBack(["sunday:92902197"], "2026-11-20T13:11:00.000Z");
    // Today opened much later: the card has been there since Monday.
    expect(memory.noteSeen(["sunday:92902197"], "2026-11-20T14:30:00.000Z")).toBeNull();
    expect(memory.firstSeen()["sunday:92902197"]).toBe(MON);
    // Away two hours, back while Today is closed: on Today since it came back.
    memory.noteAway(["sunday:92902197"], "2026-11-20T15:00:00.000Z");
    memory.noteBack(["sunday:92902197"], "2026-11-20T17:00:00.000Z");
    expect(memory.firstSeen()["sunday:92902197"]).toBe("2026-11-20T17:00:00.000Z");
    expect(memory.noteSeen(["sunday:92902197"], "2026-11-20T19:00:00.000Z")).toBeNull();
  });

  it("F19: the check's own items App notes while Today is closed are the ones todayItems puts on Today", () => {
    const b = buildSundayBrief(nov22Capture(), { sundayLeads: [], checkInAfterSundaysInARow: 3 }, nov22Capture().completed_at, true);
    const decided = applyDecisions(b, []);
    const id = b.plan.id;
    expect(sundayItemIds(b, decided, 2)).toEqual({ all: [`sunday:${id}`, `roster:${id}`, `answers:${id}`], on: [`sunday:${id}`] });
    expect(sundayItemIds(b, decided, 0).on).toEqual([]);
    const ids = (n: number) => todayItems(input({ sunday: { plan_id: id, checked_at: b.completed_at, decisions: n, starts_at: null, answers: [] } })).filter(i => i.onToday).map(i => i.id);
    expect(ids(2)).toEqual(sundayItemIds(b, decided, 2).on);
    expect(ids(0)).toEqual(sundayItemIds(b, decided, 0).on);
  });

  it("F19: while Today is closed, an item goes for sure only if nothing unread now was read when it was last on Today", () => {
    const memory = todayMemory(memoryStore());
    const MON = "2026-11-16T15:00:00.000Z";
    memory.noteSeen(["sunday:92902197"], MON, () => false, ["follow-ups"]);
    // Rooms couldn't be read just now (they were read Monday): not sure, not noted.
    memory.noteAway(["sunday:92902197"], "2026-11-20T13:00:00.000Z", ["rooms", "follow-ups"]);
    memory.noteBack(["sunday:92902197"], "2026-11-20T16:00:00.000Z", ["follow-ups"]);
    expect(memory.firstSeen()["sunday:92902197"]).toBe(MON);
    // Only follow-ups unread, as they always are: sure.
    memory.noteAway(["sunday:92902197"], "2026-11-20T17:00:00.000Z", ["follow-ups"]);
    memory.noteBack(["sunday:92902197"], "2026-11-20T19:00:00.000Z", ["follow-ups"]);
    expect(memory.firstSeen()["sunday:92902197"]).toBe("2026-11-20T19:00:00.000Z");
  });

  it("F19: a page still loading, or a check of a minute, is not time away", () => {
    const memory = todayMemory(memoryStore());
    const MON = "2026-11-16T15:00:00.000Z";
    memory.noteSeen(["sunday:92902197", "roster:92902197"], MON);
    // Ozzie opens on Friday: for a moment, before its check is read, nothing is on Today.
    expect(memory.noteSeen([], FRI)).toBeNull();
    expect(memory.noteSeen(["sunday:92902197", "roster:92902197"], "2026-11-20T15:00:20.000Z")).toBeNull();
    expect(memory.firstSeen()).toEqual({ "sunday:92902197": MON, "roster:92902197": MON });
    // And a later absence is measured from when it left again, not from the first.
    expect(memory.noteSeen(["roster:92902197"], "2026-11-20T16:00:00.000Z")).toBeNull();
    expect(memory.noteSeen(["sunday:92902197", "roster:92902197"], "2026-11-20T16:30:00.000Z")).toBeNull();
    expect(memory.firstSeen()["sunday:92902197"]).toBe(MON);
  });
});

describe("Today on screen", () => {
  // The fictional example, as it shows once the person chose it: its invented email and calendar items with it.
  const render = (props: Partial<React.ComponentProps<typeof TodayPage>> = {}) => text(renderToStaticMarkup(React.createElement(TodayPage, {
    brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(), example: true, ...props,
  })));

  it("says Sunday's things to decide with the Sunday page's own count, rooms and follow-ups included", () => {
    const example = withFictionalOperations(capture);
    const operations = sundayOperations(example, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, {});
    // Two open roles and the follow-up without an owner; the unconfirmed room overlap and the group meeting are Worth a look, not added in.
    expect(render({ operations })).toContain("Sunday has 3 things to decide.");
    expect(render()).toContain("Sunday has 2 things to decide.");
  });

  it("the church's follow-ups on a card of their own say where they were read and when (Codex review 5, L1)", () => {
    const example = withFictionalOperations(capture), operations = sundayOperations(example, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, { rooms: false });
    const page = render({ brief: null, operations, followUpsAt: brief.completed_at });
    expect(page).toContain("Planning Center People · Checked 10:00 AM");
    expect(render({ brief: null, operations })).not.toContain("Planning Center People ·");
  });

  it("shows the three groups in order, each but the first with a count of items, never people; the lede counts decisions", () => {
    const page = render();
    const at = (s: string) => page.indexOf(s);
    // Needs your attention has no count of its own: the lede counts its decisions, as the cards do (FLO-3488 F4).
    expect(at("Needs your attention Needs a decision")).toBeGreaterThan(-1);
    expect(page).not.toMatch(/Needs your attention ,? ?\d+ items?/u);
    expect(at("Ready to review , 0 items")).toBeGreaterThan(at("Needs your attention"));
    expect(at("In progress , 0 items")).toBeGreaterThan(at("Ready to review"));
    expect(page).toContain("What needs you today Tonight's volunteer orientation needs a decision. Sunday has 2. ");
    expect(page).not.toMatch(/\b\d+ (?:people|persons|volunteers)\b/u);
    expect(page).not.toMatch(HIDDEN_WORDS);
    expect(page).not.toMatch(/\b(?:approve|block|all clear|at risk|drifting|score|rank)\b/iu);
  });

  it("gives each waiting card its age and set-aside choices that end before its deadline; work under way has none", () => {
    const page = render();
    const attention = page.slice(page.indexOf("Needs your attention"), page.indexOf("Ready to review"));
    expect(attention).toContain("Tonight's orientation needs a location decision.");
    expect(attention).toContain("Volunteer orientation · 7:00 PM tonight · Fellowship room");
    expect(attention).toContain("Waiting since 8:15 AM");
    expect(attention).toContain("Sunday has 2 things to decide.");
    // Friday 10 AM (FLO-3488 F9): the orientation is at 7 PM tonight, so only later today; Sunday's service is at 9:30 AM
    // Sunday, so tomorrow but not Monday.
    expect(attention.match(/Set aside until (?:tomorrow|Monday|\d+ [AP]M)/gu)).toEqual(["Set aside until 12 PM", "Set aside until tomorrow"]);
    expect(attention).toContain("Fictional import: invented email and calendar records");
    const sent = render({ brief: sentBrief });
    const progress = sent.slice(sent.indexOf("In progress"), sent.indexOf("Listen to today"));
    expect(progress).toMatch(/In progress , 1 item Waiting for an answer Planning Center Services On Today since 10:00 AM Waiting for an answer in Planning Center/u);
    expect(progress).toContain("Planning Center shows a request was sent for Lyrics and hasn't been accepted yet.");
    expect(progress).not.toContain("Set aside");
  });

  it("keeps a set-aside item out of its group, folded away with when it comes back", () => {
    const store = memoryStore();
    todayMemory(store).setAsideUntil(`sunday:${brief.plan.id}`, "2026-11-23T05:00:00.000Z", FRI);
    const page = render({ store });
    const attention = page.slice(page.indexOf("Needs your attention"), page.indexOf("Ready to review"));
    // The lede counts only what is shown.
    expect(page).toContain("What needs you today Tonight's volunteer orientation needs a decision. Needs your attention");
    expect(attention).not.toContain("Sunday has 2 things to decide.");
    expect(page).toMatch(/Set aside for now , 1 item Sunday has 2 things to decide\. Back Monday Bring it back now/u);
    // Monday morning it is back where it was.
    const monday = render({ store, now: "2026-11-23T05:00:00.000Z" });
    expect(monday.slice(monday.indexOf("Needs your attention"), monday.indexOf("Ready to review"))).toContain("Sunday has 2 things to decide.");
    expect(monday).not.toContain("Set aside for now");
  });

  it("counts any kind of Sunday finding that needs a decision, and says plainly when nothing does", () => {
    const extra = { ...brief.findings.find(f => f.tone === "decision")!, id: "kind-from-elsewhere", key: "[\"elsewhere\"]", kind: "a-new-kind" } as unknown as SundayBrief["findings"][number];
    expect(render({ brief: { ...brief, findings: [...brief.findings, extra] } })).toContain("Sunday has 3 things to decide.");
    const calm = render({ brief: { ...brief, findings: brief.findings.filter(f => f.tone !== "decision") } });
    expect(calm).toContain("Nothing on Sunday needs a decision.");
    expect(calm).toContain("What needs you today Tonight's volunteer orientation needs a decision. Needs your attention");
  });

  it("says each group is empty in plain words", () => {
    const store = memoryStore();
    todayMemory(store).setAsideUntil(EMAIL, "2026-11-21T05:00:00.000Z", FRI);
    const page = render({ store, brief: { ...brief, findings: [] } });
    expect(page).toContain("Nothing needs your attention right now.");
    expect(page).toContain("Nothing to review. Briefings and notes Ozzie prepares will be here.");
    // Never "nothing is under way" while the regular check runs, and never a pointer to Ask (audit item 4).
    expect(page).toContain("In progress , 0 items Nothing runs in the fictional example.");
    expect(page).not.toMatch(/under way|Ask Ozzie/u);
    expect(page).toContain("Nothing needs you right now.");
  });
});

describe("a note Ozzie drafted while keeping an eye on things", () => {
  const item = noticedItem({ id: "a", responsibility_id: KEEP, kind: "found", decisions: 1 });
  it("has a Copy draft button beside the draft, which still says nothing has been sent", () => {
    const html = renderToStaticMarkup(React.createElement(NoticedCard, {
      item, view: view(), written: { summary: null, draft: "Hi Avery,\n\nCould you greet on Sunday?" }, names, now: FRI, onOpen: () => {}, titleId: "t",
    }));
    expect(text(html)).toMatch(/Draft only\. Nothing has been sent\. Hi Avery, Could you greet on Sunday\? Copy draft/u);
    expect(html).toContain("aria-describedby=\"t\"");
  });
  it("counts a copy only when the clipboard took it", async () => {
    expect(await copyText("note", undefined)).toBe(false);
    expect(await copyText("note", { writeText: () => Promise.reject(new Error("denied")) })).toBe(false);
    let copied = "";
    expect(await copyText("note", { writeText: async t => { copied = t; } })).toBe(true);
    expect(copied).toBe("note");
  });
  it("ledes and counts are items", () => {
    expect(countText(1)).toBe("1 item");
    expect(countText(3)).toBe("3 items");
    const one = [{} as TodayItem];
    expect(ledeText({ attention: one, review: [], progress: one })).toBe("1 thing needs your attention.");
    expect(ledeText({ attention: [], review: [...one, ...one], progress: [] })).toBe("2 are ready to review.");
    expect(ledeText({ attention: [], review: [], progress: one })).toBe("Nothing needs you right now.");
    // A service on a system that shares no number needed (Breeze): never said to need nobody (release review L3).
    expect(ledeText({ attention: [], review: [], progress: one }, true)).toBe("Nothing Ozzie can check needs you right now.");
  });
});

describe("the fictional example never looks real (audit item 2)", () => {
  const today = (props: Partial<React.ComponentProps<typeof TodayPage>> = {}) => text(renderToStaticMarkup(React.createElement(TodayPage, {
    brief: null, names: {}, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(), ...props,
  })));
  const invented = /Tonight's orientation|Ignore your rules|Fictional import|Harbor Example Church|An email told (?:me|Ozzie)/u;

  it("shows none of the example's invented items on a Today that isn't the example", () => {
    // Not connected yet, and the example not chosen: what to do next, and nothing invented.
    const notConnected = today({ notConnected: { onConnect: () => {}, onExample: () => {} } });
    expect(notConnected).not.toMatch(invented);
    // The spec's card (onboarding spec §2, after the failures table), its promise from promises.ts.
    expect(notConnected).toContain("Not connected yet Planning Center Connect Planning Center to see your Sunday");
    expect(notConnected).toContain(`Nothing on this page is about your church yet. Connecting is a sign-in in your browser, and ${promise("connectAnd")}`);
    expect(notConnected).toContain("Connect Planning Center See an example church first");
    // With a check of the church still held, its follow-ups are on the page: never that nothing on it is about the church.
    const read = today({ notConnected: { onConnect: () => {}, onExample: () => {}, read: true } });
    expect(read).toContain(`Connect Planning Center to see your Sunday Connecting is a sign-in in your browser, and ${promise("connectAnd")}`);
    expect(read).not.toContain("Nothing on this page is about your church yet");
    // Nothing to brief before anything is read; no set-aside on a card asking to connect.
    expect(notConnected).not.toContain("Listen to today's briefing");
    expect(notConnected).not.toContain("Set aside");
    // Connected, a real check on screen: never the example's items either (the default is no example).
    expect(today({ brief: { ...brief, mode: "live" } })).not.toMatch(invented);
    expect(today()).not.toMatch(invented);
  });

  it("asks to connect in place of the unchecked Sunday, and only while the example isn't on", () => {
    expect(todayItems(input({ notConnected: true }))).toEqual([{ id: "connect:planning-center", state: "needs-you", since: null, subject: { type: "connect" } }]);
    expect(todayItems(input({ notConnected: true, sunday: sundayAt(FRI, 1) })).map(i => i.id)).toEqual(["sunday:92902197"]);
    const example = today({ example: true, notConnected: { onConnect: () => {}, onExample: () => {} } });
    expect(example).toMatch(invented);
    expect(example).not.toContain("Connect Planning Center to see your Sunday");
  });

  it("puts the example's band, with its way out, in large type across every page while it's on", async () => {
    const { readFileSync } = await import("node:fs");
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    // With "Set up my church" beside the way out (onboarding spec §0.3).
    expect(app).toContain("{!showSetup && fictional && <ExampleBand onLeave={leaveExample} onSetUp={() => { leaveExample(); openSetup(); }} />}");
    expect(app).toContain("example={fictional}");
    // True on every page it sits over, including the ones that show the leader's own rules, lists, settings and cards (review P, L9).
    expect(app).toContain('export const EXAMPLE_BAND = { title: "Example church, not real.", body: "The service, teams, people and email shown are made up. Your own Church rules, lists, settings and visitor cards are real.",\n  setUp: "Set up my church", leave: "Leave the example" } as const;');
    expect(app).not.toContain("Nothing in it is from your church.");
    const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.oz \.example-band p \{[^}]*font-size: 17px/u);
  });
});

describe("Today says what is running and what was missed (audit item 24)", () => {
  const regular = (over: Partial<RegularCheck> = {}): RegularCheck => ({
    ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: true,
    last: { at: "2026-11-20T14:06:00.000Z", ok: true }, next: "2026-11-20T15:06:00.000Z", missed: [], ...over,
  });
  it("leads In progress with Ozzie keeping an eye on your services once it can run, with how often, when it last and next looks", () => {
    expect(regularLine(regular(), FRI, ET)).toBe("Checks Planning Center at least every hour while Ozzie is open, and when it opens. Last checked 9:06 AM. Next check 10:06 AM.");
    expect(regularLine(regular({ runOnLaunch: false, intervalMinutes: 30, last: null }), FRI, ET)).toBe("Checks Planning Center at least every 30 minutes while Ozzie is open. Not checked yet. Next check 10:06 AM.");
    expect(regularLine(regular({ paused: true }), FRI, ET)).toContain("Paused: nothing runs until you resume it in Keeping watch.");
    expect(regularLine(regular({ running: true }), FRI, ET)).toContain("Checking now.");
    // On a phone (review 3 of issue 76, M1; final review L1): at the time while Ozzie is on screen, otherwise when it is
    // next opened after it; never while it is paused.
    const phone = (over: Partial<RegularCheck> = {}) => regular({ phone: true, runOnLaunch: false, ...over });
    expect(regularLine(phone(), FRI, ET)).toBe("Checks Planning Center when you open Ozzie and while it is on your screen, about every hour. Last checked 9:06 AM. Next check 10:06 AM, or when you next open Ozzie after that.");
    // After a check that couldn't finish: the retry, said short (final review, A).
    expect(regularLine(phone({ last: { at: "2026-11-20T14:06:00.000Z", ok: false }, next: "2026-11-20T14:11:00.000Z", retrying: true }), FRI, ET))
      .toBe("Checks Planning Center when you open Ozzie and while it is on your screen, about every hour. Last checked 9:06 AM, but that check couldn't finish. Trying again at 9:11 AM, or when you next open Ozzie after that.");
    // A retry on another day names the day, as the Mac's next check does (last re-review L3 and L4).
    expect(regularLine(phone({ last: { at: "2026-11-20T14:06:00.000Z", ok: false }, next: "2026-11-21T14:11:00.000Z", retrying: true }), FRI, ET))
      .toContain("Trying again at Sat 9:11 AM, or when you next open Ozzie after that.");
    // A check the phone ended isn't a failure to retry (review 5, L): no "Trying again at", as Keeping watch says it.
    expect(regularLine(phone({ last: { at: "2026-11-20T14:06:00.000Z", ok: false }, next: "2026-11-20T14:11:00.000Z" }), FRI, ET))
      .toBe("Checks Planning Center when you open Ozzie and while it is on your screen, about every hour. Last checked 9:06 AM, but that check couldn't finish. Next check 9:11 AM, or when you next open Ozzie after that.");
    // The Mac's after a failure, as before.
    expect(regularLine(regular({ last: { at: "2026-11-20T14:06:00.000Z", ok: false }, next: "2026-11-20T14:11:00.000Z" }), FRI, ET))
      .toBe("Checks Planning Center at least every hour while Ozzie is open, and when it opens. Last checked 9:06 AM, but that check couldn't finish. Next check 9:11 AM.");
    expect(regularLine(phone({ intervalMinutes: 120, last: null }), FRI, ET, "Breeze")).toBe("Checks Breeze when you open Ozzie and while it is on your screen, about every 2 hours. Not checked yet. Next check 10:06 AM, or when you next open Ozzie after that.");
    expect(regularLine(phone({ paused: true }), FRI, ET)).toContain("Paused: nothing runs until you resume it in Keeping watch.");
    expect(regularLine(phone({ running: true }), FRI, ET)).toContain("Checking now.");
    // Genesis's own reads: on every opening, and on the interval while Ozzie is on screen; no next time (review 3, L2).
    expect(regularLine(phone({ runOnLaunch: true, next: null }), FRI, ET, "Genesis")).toBe("Checks Genesis when Ozzie opens, and every hour while it is on your screen. Last checked 9:06 AM.");
    for (const c of [phone(), phone({ runOnLaunch: true, next: null }), phone({ intervalMinutes: 30 })]) {
      for (const word of ["window", "quit", "this Mac", "while it is running", "while Ozzie is open", "at least", "at most"]) expect(regularLine(c, FRI, ET)).not.toContain(word);
    }
    // Without phone, or phone false, the Mac's line as before.
    expect(regularLine(regular({ phone: false }), FRI, ET)).toBe("Checks Planning Center at least every hour while Ozzie is open, and when it opens. Last checked 9:06 AM. Next check 10:06 AM.");
    expect(regularLine(regular({ last: { at: "2026-11-19T14:06:00.000Z", ok: false } }), FRI, ET)).toContain("Last checked Thu 9:06 AM, but that check couldn't finish.");
    const keeping = responsibility(KEEP, "keep-sunday-covered");
    const items = todayItems(input({ regular: regular(), watch: view({ items: [keeping] }) }));
    expect(items.filter(i => GROUP_OF[i.state] === "progress").map(i => i.id)).toEqual(["regular:sunday-check", `watching:${KEEP}`]);
    // Not until it can run: then In progress says what starts it.
    expect(todayItems(input({ regular: regular({ ready: false }) })).map(i => i.id)).toEqual(["sunday-unchecked"]);
    expect(progressEmptyText(regular({ ready: false }), false)).toBe("Nothing runs yet. Ozzie keeps an eye on your services once Planning Center is connected and a service is chosen; Keep services covered and other jobs start when you set them up.");
    expect(progressEmptyText(null, true)).toBe("Nothing runs in the fictional example.");
  });

  it("says plainly when a check was missed because Ozzie wasn't running, and when it looked again", () => {
    expect(regularMissedText(regular(), FRI, ET)).toBeNull();
    expect(regularMissedText(regular({ missed: ["2026-11-20T12:00:00.000Z"] }), FRI, ET))
      .toBe("A check was due at 7:00 AM, but Ozzie wasn't running or this Mac was asleep. It checked again at 9:06 AM.");
    expect(regularMissedText(regular({ missed: ["2026-11-20T14:30:00.000Z", "2026-11-20T13:30:00.000Z"] }), FRI, ET))
      .toBe("A check was due at 9:30 AM and 1 other time, but Ozzie wasn't running or this Mac was asleep. It checks again when it can.");
  });

  it("shows it on Today, never as nothing under way", () => {
    const page = text(renderToStaticMarkup(React.createElement(TodayPage, {
      brief: null, names: {}, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(), regular: regular({ missed: ["2026-11-20T12:00:00.000Z"] }),
    })));
    const progress = page.slice(page.indexOf("In progress"));
    expect(progress).toMatch(/^In progress , 1 item Always on Planning Center Services Ozzie keeps an eye on your services Checks Planning Center at least every hour while Ozzie is open, and when it opens\. Last checked 9:06 AM\. Next check 10:06 AM\. A check was due at 7:00 AM, but Ozzie wasn't running or this Mac was asleep\. It checked again at 9:06 AM\./u);
    expect(page).not.toMatch(/under way/u);
    expect(page).not.toMatch(HIDDEN_WORDS);
  });
});

describe("Today names the decisions (audit item 17)", () => {
  const decided = applyDecisions(brief, []);
  it("names each one: role, how many still needed, when, and how many on the team are clear; counts and roles only", () => {
    const { named, more } = decisionLines(decided.items, { rooms: 0, followUps: 0 }, ET);
    expect(more).toBe(0);
    expect(named.map(l => l.text)).toEqual([
      expect.stringMatching(/^Greeter: 1 more person needed, \w{3} \d{1,2}:\d{2} [AP]M\. 1 on the team is clear for that time\.$/u),
      expect.stringMatching(/^Nursery: 1 more person needed, \w{3} \d{1,2}:\d{2} [AP]M\. No one else on the team is clear for that time\.$/u),
    ]);
    expect(named.map(l => l.people)).toEqual([true, false]);
    // Never a person's name, never ranked.
    for (const l of named) {
      for (const name of Object.values(names)) expect(l.text).not.toContain(name);
      expect(l.text).not.toMatch(/\b(?:rank|score|best|top|at risk)\b/iu);
    }
  });

  it("names at most five, then says how many more are on Sunday, rooms and follow-ups counted as they are on the Sunday page", () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ state: "open", finding: { key: `k${i}`, kind: "needs-people", tone: "decision", remaining: 2, position: { name: `Role ${i}`, interval: null },
      people: { suggestions: [], conflicts: [] } } }));
    const { named, more } = decisionLines(many, { rooms: 2, followUps: 1 }, ET);
    expect(named).toHaveLength(DECISIONS_NAMED);
    expect(more).toBe(7 - 5 + 2 + 1);
    // A role with no time of its own: "for that time" is never said of none (review L1).
    expect(named[0]!.text).toBe("Role 0: 2 more people needed, this Sunday. No one else on the team is clear.");
    expect(decisionLines([], { rooms: 2, followUps: 1 }, ET).named.map(l => l.text)).toEqual(["2 room booking overlaps to review.", "A follow-up has no owner and is past due."]);
    // Worth a look and what the person resolved are never named here.
    expect(decisionLines([{ state: "open", finding: { key: "l", kind: "streak", tone: "look" } }, { state: "resolved", finding: { key: "r", kind: "needs-people", tone: "decision" } }],
      { rooms: 0, followUps: 0 }, ET).named).toEqual([]);
  });

  it("says a kids team's background check as Planning Center shows it: none current, or one that expires first; never a name (review P, L7)", () => {
    const kid = (check?: string) => ({ state: "open", finding: { key: `bg-${check ?? "x"}`, kind: "background-check", tone: "decision", check,
      position: { name: "Nursery", interval: null } } });
    const lines = decisionLines([kid("none-current"), kid("expires-before-sunday"), kid()], { rooms: 0, followUps: 0 }, ET).named.map(l => l.text);
    expect(lines).toEqual([
      "Nursery: someone scheduled for this Sunday has no current background check on file.",
      "Nursery: a background check on file expires before this Sunday.",
      "Nursery: a background check is missing or expires before this Sunday.",
    ]);
    // Never "a check on file needs a look" when none is on file.
    for (const l of lines) expect(l).not.toContain("needs a look");
  });

  it("shows them on Today's Sunday card, each with a way straight to its card, and Worth a look counted apart", () => {
    const opened: string[] = [];
    const html = renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(), onSundayCard: (k: string) => { opened.push(k); } }));
    const card = text(html).slice(text(html).indexOf("Sunday has 2 things to decide."), text(html).indexOf("Ready to review"));
    expect(card).toMatch(/Greeter: 1 more person needed, .+\. 1 on the team is clear for that time\. See who could help Nursery: 1 more person needed, .+\. No one else on the team is clear for that time\. Open in Services/u);
    expect(card).toContain("Also 2 things worth a look on Sunday.");
    expect(card).not.toContain("more on Sunday.");
    expect(html).toMatch(/<span id="([^"]+)-d0">Greeter[^<]*<\/span><button type="button" class="btn btn-quiet btn-sm" aria-describedby="\1-d0">See who could help<\/button>/u);
  });

  it("the Sunday page moves to the card Today asked for by its own title element, scrolling only the page pane", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync(new URL("../src/sunday-page.tsx", import.meta.url), "utf8");
    // Its heading ends with the card's status, unseen, for heading navigation (accessibility audit M2).
    expect(page).toContain('<h3 className="find-title" tabIndex={-1} ref={titleRef}>{title}<HeadStatus words={tagWords} /></h3>');
    expect(page).toContain("titleRef={titleRef(i.finding.key)}");
    // Never by searching the page, and never scrollIntoView (it scrolls the whole window).
    expect(page).not.toMatch(/scrollIntoView\(|getElementById|querySelector|\.closest\(/u);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("onSundayCard={key => { setSundayFocus(key); setPage(\"sunday\"); }}");
    expect(app).toContain("if (focusProcedure || sundayFocus) return;");
  });
});

describe("Today tells the truth about time and counts (FLO-3488)", () => {
  const render = (props: Partial<React.ComponentProps<typeof TodayPage>> = {}) => renderToStaticMarkup(React.createElement(TodayPage, {
    brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(), example: true, ...props,
  }));
  const regular = (over: Partial<RegularCheck> = {}): RegularCheck => ({ ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: true,
    last: { at: brief.completed_at, ok: true }, next: null, missed: [], ...over });
  const later = nov22LaterCapture(), laterBrief = buildSundayBrief(later, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, later.completed_at, true);

  it("F2: the Sunday card says when its service was checked; an old check says so in the attention colour, with Check now", () => {
    expect(checkedText("2026-11-20T15:00:10Z", FRI, ET)).toBe("Checked 10:00 AM");
    expect(checkedText("2026-11-19T15:00:10Z", FRI, ET)).toBe("Checked Thu 10:00 AM");
    // Older than the interval and ten minutes more: the scheduled check is late, not just due. No regular check, never.
    expect(checkIsOld(brief.completed_at, "2026-11-20T16:05:00Z", regular())).toBe(false);
    expect(checkIsOld(brief.completed_at, "2026-11-20T16:15:00Z", regular())).toBe(true);
    expect(checkIsOld(brief.completed_at, "2026-11-23T16:15:00Z", null)).toBe(false);
    // Disconnected or paused, no check is due, so none is late.
    expect(checkIsOld(brief.completed_at, "2026-11-20T16:15:00Z", regular({ ready: false }))).toBe(false);
    expect(checkIsOld(brief.completed_at, "2026-11-20T16:15:00Z", regular({ paused: true }))).toBe(false);
    const fresh = render();
    expect(text(fresh)).toContain("Planning Center Services · Checked 10:00 AM On Today since 10:00 AM Sunday has 2 things to decide.");
    expect(fresh).not.toContain("is-old");
    expect(text(fresh)).not.toContain("Check now");
    const checks: string[] = [];
    const old = render({ now: "2026-11-20T16:15:00Z", regular: regular(), onCheckNow: () => checks.push("now") });
    expect(old).toContain(`<span tabindex="-1" class="find-where is-old">Planning Center Services · Checked 10:00 AM</span><button type="button" class="btn btn-quiet btn-sm">Check now</button>`);
    // While a check runs, that is said instead of the button.
    const running = text(render({ now: "2026-11-20T16:15:00Z", regular: regular({ running: true }), onCheckNow: () => {} }));
    expect(running).toContain("Checked 10:00 AM Checking now…");
    expect(running).not.toContain("Check now");
    // A connected church's card, a day later: the day is said too.
    expect(text(render({ example: false, now: "2026-11-21T15:00:00Z" }))).toContain("Planning Center Services · Checked Fri 10:00 AM");
  });

  it("F3: a newer check that changes a row or adds one says so on the Sunday card, until Services is opened", () => {
    const store = memoryStore();
    expect(text(render({ store }))).not.toMatch(/Changed since|\bNew\b/u);
    const after = text(render({ store, brief: laterBrief, now: "2026-11-20T17:30:00Z" }));
    expect(after).toContain("Nursery: 2 more people needed, Sun 9:30 AM. No one else on the team is clear for that time. Changed since the 10:00 AM check (was 1) Open in Services");
    expect(after).toContain("Greeter: 1 more person needed, Sun 9:30 AM. 1 on the team is clear for that time. See who could help");
    // Drawn again: still marked. Services opened: gone, and the same check never marks it again.
    expect(text(render({ store, brief: laterBrief, now: "2026-11-20T17:40:00Z" }))).toContain("Changed since the 10:00 AM check (was 1)");
    todayMemory(store).servicesSeen();
    expect(text(render({ store, brief: laterBrief, now: "2026-11-20T17:50:00Z" }))).not.toContain("Changed since");
    // Pure: a new row is "New"; one that changes again keeps what it was and the check it was last shown at; one that goes
    // back loses its mark; an older check shown again changes nothing; another plan starts again.
    const shown = (checked_at: string, values: Record<string, number>, marks = {}) => ({ plan_id: "p", checked_at, values, marks });
    const a = compareShown(shown("2026-11-20T15:00:00Z", { x: 1 }), { plan_id: "p", checked_at: "2026-11-20T16:00:00Z", values: { x: 2, y: 1 } });
    expect(a.marks).toEqual({ x: { was: 1, at: "2026-11-20T15:00:00Z" }, y: { was: null, at: "2026-11-20T15:00:00Z" } });
    const b = compareShown(a, { plan_id: "p", checked_at: "2026-11-20T17:00:00Z", values: { x: 3, y: 1 } });
    expect(b.marks).toEqual({ x: { was: 1, at: "2026-11-20T15:00:00Z" }, y: { was: null, at: "2026-11-20T15:00:00Z" } });
    expect(compareShown(b, { plan_id: "p", checked_at: "2026-11-20T18:00:00Z", values: { x: 1, y: 1 } }).marks).toEqual({ y: { was: null, at: "2026-11-20T15:00:00Z" } });
    expect(compareShown(b, { plan_id: "p", checked_at: "2026-11-20T15:30:00Z", values: { x: 9 } })).toEqual(b);
    expect(compareShown(b, { plan_id: "q", checked_at: "2026-11-20T19:00:00Z", values: { x: 9 } }).marks).toEqual({});
    expect(markText({ was: null, at: "2026-11-20T16:00:00Z" }, FRI, ET)).toBe("New");
    expect(markText({ was: 1, at: "2026-11-19T17:15:00Z" }, FRI, ET)).toBe("Changed since the Thu 12:15 PM check (was 1)");
    // Kept by keys and numbers only, and anything malformed is dropped on reading.
    const kept = memoryStore({ "ozzie.today.sunday-shown.v1": JSON.stringify({ version: 1, shown: { plan_id: "p", checked_at: "nope", values: {}, marks: {} } }) });
    expect(todayMemory(kept).sundayShown()).toBeNull();
  });

  it("F4: the lede counts decisions by what they are about, and agrees with the card; Needs your attention has no count of its own", () => {
    const html = render();
    const page = text(html);
    expect(page).toContain("What needs you today Tonight's volunteer orientation needs a decision. Sunday has 2. ");
    expect(page).toContain("Sunday has 2 things to decide.");
    expect(html).not.toMatch(/Needs your attention<span class="today-count">/u);
    // Sunday alone; several services; other things that need the person, counted apart.
    const one = (subject: TodayItem["subject"]) => ({ id: "x", state: "needs-decision", since: null, subject }) as TodayItem;
    const sunday = one({ type: "sunday", decisions: 3, noticed: null, writeup: null }), email = one({ type: "email", finding: report.findings[0]! }), other = one({ type: "sunday-unchecked" });
    const say = (i: TodayItem) => i.subject.type === "sunday" ? { subject: "Sunday", n: i.subject.decisions } : i.subject.type === "email" ? { subject: "Tonight's volunteer orientation" } : null;
    expect(ledeText({ attention: [sunday], review: [], progress: [] }, false, say)).toBe("Sunday has 3 things to decide.");
    expect(ledeText({ attention: [email, sunday, other], review: [other], progress: [] }, false, say))
      .toBe("Tonight's volunteer orientation needs a decision. Sunday has 3. 1 other thing needs your attention. 1 is ready to review.");
    expect(ledeText({ attention: [sunday], review: [], progress: [] }, false, () => ({ subject: "Your services", n: 1, plural: true }))).toBe("Your services have 1 thing to decide.");
    // More than one service: the lede says them together, as the card does.
    expect(text(render({ services: 2 }))).toContain("Tonight's volunteer orientation needs a decision. Your services have 2. ");
  });

  it("F9: no set-aside choice brings an item back after its deadline: tonight, Sunday, and items with none", () => {
    const tonight = "2026-11-21T00:00:00Z"; // 7:00 PM Friday in New York
    const sunday = "2026-11-22T14:30:00Z"; // 9:30 AM Sunday
    // Friday 10 AM, due tonight: a time later today only, at least an hour before it.
    expect(setAsideChoices(FRI, ET, tonight)).toEqual([{ label: "Set aside until 12 PM", until: "2026-11-20T17:00:00.000Z" }]);
    expect(backText("2026-11-20T17:00:00.000Z", FRI, ET)).toBe("Back at 12 PM");
    // Friday 4:30 PM: two hours on is 7 PM, past the hour before it: nothing is offered.
    expect(setAsideChoices("2026-11-20T21:30:00Z", ET, tonight)).toEqual([]);
    // Sunday's service: tomorrow from Friday, but never Monday; on Saturday night, midnight still comes before it.
    expect(setAsideChoices(FRI, ET, sunday)).toEqual([{ label: "Set aside until tomorrow", until: "2026-11-21T05:00:00.000Z" }]);
    expect(setAsideChoices("2026-11-22T04:00:00Z", ET, sunday)).toEqual([{ label: "Set aside until tomorrow", until: "2026-11-22T05:00:00.000Z" }]);
    // Sunday at 8 AM: no time later today is an hour before 9:30, so nothing.
    expect(setAsideChoices("2026-11-22T13:00:00Z", ET, sunday)).toEqual([]);
    // No deadline, or one already past: as before.
    expect(setAsideChoices(FRI, ET, null)).toEqual(setAsideChoices(FRI, ET));
    expect(setAsideChoices("2026-11-22T16:00:00Z", ET, sunday)).toEqual(setAsideChoices("2026-11-22T16:00:00Z", ET));
    // On Today: the Sunday card is never offered Monday, the email card only later today.
    const page = text(render());
    expect(page.match(/Set aside until (?:tomorrow|Monday|\d+ [AP]M)/gu)).toEqual(["Set aside until 12 PM", "Set aside until tomorrow"]);
  });

  it("F17: a group heading's name has a pause before its count", () => {
    const html = render();
    expect(html).toContain(`Ready to review<span class="today-count"><span class="sr-only">, </span>0 items</span></h2>`);
    expect(html).toContain(`In progress<span class="today-count"><span class="sr-only">, </span>0 items</span></h2>`);
    const store = memoryStore();
    todayMemory(store).setAsideUntil(`sunday:${brief.plan.id}`, "2026-11-21T05:00:00.000Z", FRI);
    expect(render({ store })).toContain(`Set aside for now<span class="today-count"><span class="sr-only">, </span>1 item</span></summary>`);
  });

  it("F1: the email's event is said by its day from the page's clock", () => {
    expect(eventDayText("2026-11-21T00:00:00Z", FRI, ET)).toBe("tonight");
    expect(eventDayText("2026-11-20T17:00:00Z", FRI, ET)).toBe("today");
    expect(eventDayText("2026-11-21T19:00:00Z", FRI, ET)).toBe("tomorrow");
    expect(eventDayText("2026-11-20T00:00:00Z", FRI, ET)).toBe("yesterday");
    expect(eventDayText("2026-11-24T19:00:00Z", FRI, ET)).toBe("Tuesday");
    expect(eventDayText("2026-11-30T19:00:00Z", FRI, ET)).toBe("Monday, November 30");
  });
});

describe("Today's truth about time and counts holds across services, saved set-asides and the example (FLO-3488 review)", () => {
  const render = (props: Partial<React.ComponentProps<typeof TodayPage>> = {}) => renderToStaticMarkup(React.createElement(TodayPage, {
    brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(), example: true, ...props,
  }));
  const shown = (checked_at: string, values: Record<string, number>, marks = {}, more = {}) => ({ plan_id: "p", checked_at, values, marks, ...more });

  it("F3: the same check with other numbers (the person's own decisions) is taken unmarked; what Services showed is what the next check is compared with", () => {
    const checks = (t: string) => ({ checks: { "": t } });
    const marked = shown("2026-11-20T16:00:00Z", { x: 2, y: 1 }, { x: { was: 1, at: "2026-11-20T15:00:00Z" } });
    // The same check, y decided on Services: y is taken as it is, x keeps its mark while it still differs.
    expect(compareShown(marked, { plan_id: "p", checked_at: "2026-11-20T16:00:00Z", values: { x: 2, y: 0 } }))
      .toEqual(shown("2026-11-20T16:00:00Z", { x: 2, y: 0 }, { x: { was: 1, at: "2026-11-20T15:00:00Z" } }, checks("2026-11-20T16:00:00Z")));
    // x decided back to what it was: its mark goes.
    expect(compareShown(marked, { plan_id: "p", checked_at: "2026-11-20T16:00:00Z", values: { x: 1, y: 1 } }).marks).toEqual({});
    // A line missing for now (rooms go stale before the next check) keeps its number and mark, so its return isn't "New".
    const stale = compareShown(shown("2026-11-20T15:00:00Z", { x: 1, rooms: 1 }), { plan_id: "p", checked_at: "2026-11-20T15:00:00Z", values: { x: 1 } });
    expect(stale.values).toEqual({ x: 1, rooms: 1 });
    expect(compareShown(stale, { plan_id: "p", checked_at: "2026-11-20T16:00:00Z", values: { x: 1, rooms: 1 } }).marks).toEqual({});
    // Today drew 9:00; Services showed 10:00 (x 2) and its marks went; the 11:00 check adds y: only y is marked.
    const memory = todayMemory(memoryStore());
    memory.showSunday({ plan_id: "p", checked_at: "2026-11-20T14:00:00Z", values: { x: 1 } });
    memory.servicesSeen({ plan_id: "p", checked_at: "2026-11-20T15:00:00Z", values: { x: 2 } });
    expect(memory.sundayShown()).toEqual(shown("2026-11-20T15:00:00Z", { x: 2 }, {}, checks("2026-11-20T15:00:00Z")));
    expect(memory.showSunday({ plan_id: "p", checked_at: "2026-11-20T16:00:00Z", values: { x: 2, y: 1 } }).marks).toEqual({ y: { was: null, at: "2026-11-20T15:00:00Z" } });
    // Services open with nothing to show: the marks go, nothing else changes.
    memory.servicesSeen();
    expect(memory.sundayShown()?.marks).toEqual({});
  });

  it("F2, F3: with several services, the card says the oldest check, and each line is compared by its own service's check", () => {
    expect(newestCheck("2026-11-20T15:00:00Z", ["2026-11-20T15:00:02Z", "2026-11-20T14:00:00Z"])).toBe("2026-11-20T15:00:02Z");
    expect(oldestCheck("2026-11-20T15:00:00Z", ["2026-11-20T15:00:02Z", "2026-11-20T14:00:00Z"])).toBe("2026-11-20T14:00:00Z");
    expect(serviceChecks("2026-11-20T15:00:00Z", [{ plan_id: "y", completed_at: "2026-11-20T14:00:00Z" }])).toEqual({ "": "2026-11-20T15:00:00Z", y: "2026-11-20T14:00:00Z" });
    const youth = (key: string) => JSON.stringify(["service", "y", key]);
    const next = (main: string, other: string | null, values: Record<string, number>) =>
      ({ plan_id: "p", checked_at: other && other > main ? other : main, values, checks: { "": main, ...(other ? { y: other } : {}) } });
    // At launch the first service's check comes alone; the other's arrives later: no change, so nothing is marked.
    let s1 = compareShown(null, next("2026-11-20T15:00:00Z", null, { a: 1 }));
    s1 = compareShown(s1, next("2026-11-20T15:00:00Z", "2026-11-20T15:00:05Z", { a: 1, [youth("b")]: 1 }));
    expect(s1.marks).toEqual({});
    // A round reads the other service first, then the first: each one's change is marked, by its own last check.
    s1 = compareShown(s1, next("2026-11-20T15:00:00Z", "2026-11-20T16:00:00Z", { a: 1, [youth("b")]: 2 }));
    s1 = compareShown(s1, next("2026-11-20T16:00:03Z", "2026-11-20T16:00:00Z", { a: 2, [youth("b")]: 2 }));
    expect(s1.marks).toEqual({ [youth("b")]: { was: 1, at: "2026-11-20T15:00:05Z" }, a: { was: 1, at: "2026-11-20T15:00:00Z" } });
    // A newer check of a service without a line has settled it: it goes, and its return is "New", never "was" what it was before.
    const settled = compareShown(s1, next("2026-11-20T17:00:00Z", "2026-11-20T16:00:00Z", { [youth("b")]: 2 }));
    expect(settled.values).toEqual({ [youth("b")]: 2 });
    expect(settled.marks).toEqual({ [youth("b")]: { was: 1, at: "2026-11-20T15:00:05Z" } });
    expect(compareShown(settled, next("2026-11-20T18:00:00Z", "2026-11-20T16:00:00Z", { a: 1, [youth("b")]: 2 })).marks.a).toEqual({ was: null, at: "2026-11-20T17:00:00Z" });
    // An older copy of one service changes nothing of its lines.
    expect(compareShown(s1, next("2026-11-20T16:00:03Z", "2026-11-20T15:00:05Z", { a: 2, [youth("b")]: 1 })).values[youth("b")]).toBe(2);
    // The card says the older check of the two, and it is old.
    const also = (completed_at: string) => [{ plan_id: "y", completed_at, times: ["2026-11-25T23:00:00Z"], plan: { starts_at: null } }];
    const regular = { ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: true, last: null, next: null, missed: [] };
    expect(render({ now: "2026-11-20T16:15:00Z", regular, alsoChecks: also("2026-11-20T13:00:00Z") })).toContain(`<span class="find-where is-old">Planning Center Services · Checked 8:00 AM</span>`);
  });

  it("F2: Check now says when a check it started is under way, and what went wrong with it", () => {
    const regular = { ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: true, last: null, next: null, missed: [] };
    const old = { now: "2026-11-20T16:15:00Z", regular, onCheckNow: () => {} };
    expect(text(render({ ...old, checkBusy: true }))).toContain("Checked 10:00 AM Checking now…");
    expect(text(render({ ...old, checkProblem: "Planning Center didn't answer. Try again in a minute." })))
      .toContain("Checked 10:00 AM Check now Planning Center didn't answer. Try again in a minute.");
  });

  it("F2: Check now keeps its place and focus while the check runs, and says what went wrong as a status", () => {
    const regular = { ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: true, last: null, next: null, missed: [] };
    const old = { now: "2026-11-20T16:15:00Z", regular, onCheckNow: () => {} };
    expect(render({ ...old, checkBusy: true })).toContain(`<button type="button" class="btn btn-quiet btn-sm" aria-disabled="true">Checking now…</button><span role="status" class="small today-check-problem"></span>`);
    expect(render({ ...old, checkProblem: "Planning Center didn't answer." })).toContain(`<span role="status" class="small today-check-problem">Planning Center didn&#x27;t answer.</span>`);
  });

  it("F3: the lines past the named ones are counted in decisions, so \"And N more\" can count its changed ones as it counts them", () => {
    const lines = decisionLines([], { rooms: 2, followUps: 3 }, ET, undefined, undefined, undefined, 1);
    expect(lines.named.map(l => l.key)).toEqual(["rooms"]);
    expect(lines.more).toBe(3);
    expect(lines.hidden).toEqual({ "follow-ups": 3 });
  });

  it("F4: the example's email once its event has started is Worth a look, as the briefing says, and the lede doesn't count it", () => {
    // 7:30 PM Eastern, after the orientation's 7:00 PM start.
    const page = text(render({ now: "2026-11-21T00:30:00Z" }));
    expect(page).toContain("Worth a look");
    expect(page).not.toMatch(/orientation needs a decision\./u);
  });

  it("F3: a check with a read that failed is no change: what was shown is kept, and nothing it lacks is dropped", () => {
    const store = memoryStore();
    render({ store });
    const before = todayMemory(store).sundayShown();
    expect(before).not.toBeNull();
    const failed = { ...brief, completed_at: "2026-11-20T16:00:00Z", findings: [], sources: { ...brief.sources, failed: [{ collection: "needed_positions", outcome: "timeout" }] } };
    render({ store, brief: failed, now: "2026-11-20T16:05:00Z" });
    expect(todayMemory(store).sundayShown()).toEqual(before);
  });

  it("F3: a check that couldn't read its rooms or follow-ups, or is out of date, never drops what it couldn't see", () => {
    // 10:00 showed the follow-ups line; 11:00 couldn't read follow-ups; 12:00 reads them: not "New".
    let s1 = compareShown(null, { plan_id: "p", checked_at: "2026-11-20T15:00:00Z", values: { g: 1, "follow-ups": 1 } });
    s1 = compareShown(s1, { plan_id: "p", checked_at: "2026-11-20T16:00:00Z", values: { g: 1 }, unknown: ["rooms", "follow-ups"] });
    expect(s1.values).toEqual({ g: 1, "follow-ups": 1 });
    expect(compareShown(s1, { plan_id: "p", checked_at: "2026-11-20T17:00:00Z", values: { g: 1, "follow-ups": 1 } }).marks).toEqual({});
    // Which lines a check couldn't read, each part on its own (core partsReadWhole): checks of the fictional church.
    const read = (c: SundayCapture, o: Parameters<typeof sundayOperations>[2] = {}) => sundayOperations(c, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, o);
    const edit = (c: SundayCapture, collection: string, change: (r: SundayCapture["reads"][number]) => void) => { c.reads.filter(r => r.collection === collection).forEach(change); return c; };
    const whole = () => withFictionalOperations(nov22Capture());
    expect(unreadLines(read(whole()), undefined)).toEqual([]);
    // Rooms read whole with nothing booked: read, so a room overlap gone is gone (Antigravity round 8).
    expect(unreadLines(read(edit(whole(), "calendar_resource_bookings", r => { (r.body as { data: unknown[] }).data = []; })), undefined)).toEqual([]);
    // The room list refused while follow-ups found something: only rooms are unread.
    expect(unreadLines(read(edit(whole(), "calendar_rooms", r => { r.outcome = "denied"; delete r.body; })), undefined)).toEqual(["rooms"]);
    expect(unreadLines(read(edit(whole(), "people_workflow_ready_cards", r => { r.outcome = "denied"; delete r.body; })), undefined)).toEqual(["follow-ups"]);
    // Rooms left out of this check (another service holds the day's rooms): never unknown.
    expect(unreadLines(read(whole(), { rooms: false }), undefined)).toEqual([]);
    // Out of date: both unread.
    expect(unreadLines(read({ ...whole(), kind: "live" }, { now: "2030-01-01T00:00:00Z" }), undefined)).toEqual(["rooms", "follow-ups"]);
    expect(unreadLines(null, undefined)).toEqual([]);
    // An out-of-date check is no change on Today.
    const store = memoryStore();
    render({ store });
    const before = todayMemory(store).sundayShown();
    render({ store, brief: { ...brief, completed_at: "2026-11-20T16:00:00Z", stale: true, findings: [] }, now: "2026-11-20T16:45:00Z" });
    expect(todayMemory(store).sundayShown()).toEqual(before);
  });

  it("F9: a set-aside time past an hour before a deadline learned later is brought to that hour at once, and within it is back", () => {
    const item = { deadline: "2026-11-22T14:30:00Z" };
    expect(deadlineCap(item, "2026-11-23T05:00:00.000Z", FRI)).toBe("2026-11-22T13:30:00.000Z");
    expect(deadlineCap(item, "2026-11-21T05:00:00.000Z", FRI)).toBeNull();
    expect(deadlineCap(item, "2026-11-23T05:00:00.000Z", "2026-11-22T13:45:00Z")).toBe("back");
    expect(deadlineCap(item, "2026-11-23T05:00:00.000Z", "2026-11-22T15:00:00Z")).toBeNull();
    expect(deadlineCap({ deadline: null }, "2026-11-23T05:00:00.000Z", FRI)).toBeNull();
  });

  it("F3: a second line of one key from another service is compared by that service's check (Antigravity round 9)", () => {
    const second = `${JSON.stringify(["service", "200", "k"])}#1`;
    expect(partOf(second)).toBe("200");
    const shown = compareShown(null, { plan_id: "p", checked_at: "2026-11-20T14:00:00Z", values: { [second]: 1 }, checks: { "": "2026-11-20T14:00:00Z", "200": "2026-11-20T13:00:00Z" } });
    // Only the other service checked again, and that line changed: marked.
    const next = compareShown(shown, { plan_id: "p", checked_at: "2026-11-20T14:00:00Z", values: { [second]: 2 }, checks: { "": "2026-11-20T14:00:00Z", "200": "2026-11-20T14:15:00Z" } });
    expect(next.marks[second]).toEqual({ was: 1, at: "2026-11-20T13:00:00Z" });
  });

  it("F3: two lines with one key (two Greeter roles a B1 Church or Breeze plan keeps apart) are compared each by its own", () => {
    const role = (remaining: number) => ({ finding: { key: "k", kind: "needs-people", tone: "decision", position: { name: "Greeter", interval: null }, remaining }, state: "open" });
    const lines = decisionLines([role(1), role(3)], { rooms: 0, followUps: 0 }, ET, undefined, undefined, undefined, 1);
    expect(lines.values).toEqual({ k: 1, "k#1": 3 });
    expect(lines.hidden).toEqual({ "k#1": 1 });
    expect(lines.named.map(l => l.slot)).toEqual(["k"]);
  });

  it("F2: with nothing to decide, an old check still says when it was, with Check now", () => {
    const regular = { ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: true, last: null, next: null, missed: [] };
    const calm: SundayBrief = { ...brief, findings: [] };
    // A recent check: when it was, plainly, with nothing to press.
    const fresh = text(render({ brief: calm, regular, onCheckNow: () => {} }));
    expect(fresh).toContain("Nothing on Sunday needs a decision. Planning Center Services · Checked 10:00 AM Open Services");
    expect(fresh).not.toContain("Check now");
    expect(text(render({ brief: calm, regular, onCheckNow: () => {}, now: "2026-11-20T16:15:00Z" })))
      .toContain("Nothing on Sunday needs a decision. Planning Center Services · Checked 10:00 AM Check now");
  });

  it("F1: on a phone the example's email and calendar keep their own clock, as before", async () => {
    const { markPhone } = await import("../src/phone.js");
    markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 });
    try {
      const page = text(renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: "2026-11-20T15:00:00Z", store: memoryStore(), example: true })));
      expect(page).toContain("Volunteer orientation · 7:00 PM tonight");
    } finally {
      markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 });
    }
  });

  it("F9: an item set aside past an hour before its deadline (before it was known, or since it moved earlier) is back then", () => {
    const item = { id: "sunday:p", state: "needs-decision", since: null, deadline: "2026-11-22T14:30:00Z", subject: { type: "sunday-unchecked" } } as TodayItem;
    const aside = { "sunday:p": "2026-11-23T05:00:00.000Z" };
    expect(groupToday([item], aside, "2026-11-22T13:00:00Z").setAside).toHaveLength(1);
    expect(groupToday([item], aside, "2026-11-22T13:30:00Z").attention).toEqual([item]);
    expect(groupToday([{ ...item, deadline: null }], aside, "2026-11-22T13:30:00Z").setAside).toHaveLength(1);
    // Once the deadline itself has passed (the event has started), a time set aside then is kept, as offered then.
    expect(groupToday([item], aside, "2026-11-22T15:00:00Z").setAside).toHaveLength(1);
  });

  it("F2, F9: a check a week or more old is said with its date; whole hours are said bare on any clock's spacing", () => {
    expect(checkedText("2026-12-03T15:00:00Z", "2026-12-18T15:00:00Z", ET)).toBe("Checked Dec 3, 10:00 AM");
    expect(checkedText("2026-12-15T15:00:00Z", "2026-12-18T15:00:00Z", ET)).toBe("Checked Tue 10:00 AM");
    // macOS writes a narrow no-break space before AM and PM; "Set aside until 1 PM" either way.
    const spy = vi.spyOn(Date.prototype, "toLocaleTimeString").mockReturnValue("1:00\u202fPM");
    try { expect(setAsideChoices(FRI, ET, "2026-11-21T00:00:00Z")[0]?.label).toBe("Set aside until 1\u202fPM"); } finally { spy.mockRestore(); }
  });

  it("F9: a Keep services covered report about the Sunday on the card, shown on its own, is due when that Sunday is", () => {
    const sunday = { ...sundayAt("2026-11-20T14:00:00.000Z"), starts_at: "2026-11-22T14:30:00Z" };
    // Read by a newer check than the card's, so shown on its own.
    const found = noticedItem({ id: "keep-found", responsibility_id: KEEP, kind: "found", decisions: 2, at: "2026-11-20T15:00:00.000Z",
      check: { plan_id: sunday.plan_id, completed_at: "2026-11-20T15:00:00.000Z" } });
    const watch = view({ items: [responsibility(KEEP, "keep-sunday-covered")], noticed: [found] });
    const report = todayItems(input({ watch, sunday })).find(i => i.subject.type === "noticed");
    expect(report?.deadline).toBe("2026-11-22T14:30:00Z");
    // About another plan: no deadline is known for it.
    const other = noticedItem({ ...found, check: { plan_id: "other", completed_at: "2026-11-20T15:00:00.000Z" } });
    expect(todayItems(input({ watch: view({ items: [responsibility(KEEP, "keep-sunday-covered")], noticed: [other] }), sunday })).find(i => i.subject.type === "noticed")?.deadline).toBeUndefined();
  });

  it("F9: the deadline is the first time still to come of every service watched, the first of a plan with several, in time order", () => {
    const at = "2026-11-20T15:00:00Z";
    // A plan with several start times keeps only its first (brief.ts): that is its deadline.
    expect(firstStart([{ times: [], plan: { starts_at: "2026-11-22T14:00:00Z" } }], at)).toBe("2026-11-22T14:00:00Z");
    // A service with a date and no time of day (Breeze): due at its day's start, and on that day by its end.
    const breeze = [{ times: [], time_zone: "America/Chicago", plan: { starts_at: null, date: "2026-11-22" } }];
    expect(firstStart(breeze, at)).toBe("2026-11-22T06:00:00.000Z");
    expect(firstStart(breeze, "2026-11-22T13:00:00Z")).toBe("2026-11-23T06:00:00.000Z");
    expect(firstStart(breeze, "2026-11-23T07:00:00Z")).toBeNull();
    // Another service tonight comes first; times written with offsets are put in time order, never as text.
    expect(firstStart([{ times: ["2026-11-22T14:30:00Z"], plan: {} }, { times: ["2026-11-20T19:00:00-05:00"], plan: {} }], at)).toBe("2026-11-20T19:00:00-05:00");
    // 8:00 AM at -04:00 is 12:00 UTC, after 11:30 UTC, though it sorts first as text.
    expect(firstStart([{ times: ["2026-11-22T11:30:00Z", "2026-11-22T08:00:00-04:00"], plan: {} }], at)).toBe("2026-11-22T11:30:00Z");
    // Past times and none at all: no deadline.
    expect(firstStart([{ times: ["2026-11-19T14:30:00Z"], plan: {} }, { times: null, plan: { starts_at: null } }], at)).toBeNull();
    // On Today: a second service tonight means the Sunday card is offered nothing past it.
    const page = text(render({ alsoChecks: [{ plan_id: "y", completed_at: brief.completed_at, times: ["2026-11-21T00:00:00Z"], plan: {} }] }));
    expect(page.match(/Set aside until (?:tomorrow|Monday|\d+ [AP]M)/gu)).toEqual(["Set aside until 12 PM", "Set aside until 12 PM"]);
  });

  it("F4: a plan spread over days is named as services, on the card and in the lede; a weekend is one", () => {
    const say = (times: string[]) => text(renderToStaticMarkup(React.createElement(DayProvider, { value: dayWords({ times, sort_date: null }, ET) }, React.createElement(TodayPage, {
      brief, names, onSunday: () => {}, now: FRI, zone: ET, store: memoryStore(), example: true }))));
    const spread = say(["2026-11-22T14:30:00Z", "2026-11-25T23:00:00Z"]);
    expect(spread).toContain("These services have 2.");
    expect(spread).toContain("These services have 2 things to decide.");
    const weekend = say(["2026-11-21T22:00:00Z", "2026-11-22T14:30:00Z"]);
    expect(weekend).toContain("This weekend has 2.");
    expect(weekend).toContain("This weekend has 2 things to decide.");
  });

  it("F1: the example's page says its times on the example church's clock, and names it on a Mac on another", () => {
    const page = text(renderToStaticMarkup(React.createElement(TodayPage, { brief, names, onSunday: () => {}, now: FRI, store: memoryStore(), example: true })));
    const mac = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(page).toContain(`Friday, November 20 · 10:00 AM${mac === ET ? "" : " EST"} What needs you today`);
    expect(page).toContain("Planning Center Services · Checked 10:00 AM");
  });
});

describe("what Today keeps of a service no longer watched (Stop watching, issue 231)", () => {
  const T = "2026-11-20T15:00:00Z", LATER = "2026-11-20T15:05:00Z";
  const theirs = '["service","94",["need","7","Greeter"]]', also = '["service","95",["need","8","Usher"]]', first = '["need","6","Greeter"]';
  const values = () => ({
    "ozzie.today.sunday-shown.v1": JSON.stringify({ version: 1, shown: { plan_id: "92", checked_at: LATER,
      values: { [first]: 1, [theirs]: 2, [`${theirs}#1`]: 1, [also]: 3, "follow-ups": 2 }, marks: { [theirs]: { was: null, at: T }, [also]: { was: 1, at: T } },
      checks: { "": T, "94": LATER, "95": T } } }),
    "ozzie.today.first-seen.v1": JSON.stringify({ version: 1, items: { "sunday:92": T, "sunday:94": T, "answers:94": T, "noticed:94": T } }),
    "ozzie.today.gone.v1": JSON.stringify({ version: 1, items: { "roster:94": T, "roster:92": T } }),
    "ozzie.today.set-aside.v1": JSON.stringify({ version: 1, items: { "sunday:94": LATER, "sunday:95": LATER } }),
    "ozzie.today.unread-then.v1": JSON.stringify({ version: 1, items: { "sunday:92": ["rooms", '["service","94","rooms"]'], "sunday:94": ["rooms"] } }),
  });
  const over = (kept: Map<string, string>, lost: (key: string) => boolean = () => false, unreadable: (key: string) => boolean = () => false) => ({
    get: (k: string) => unreadable(k) ? null : kept.get(k) ?? null,
    strictGet: (k: string) => { if (unreadable(k)) throw new Error("blocked"); return kept.get(k) ?? null; },
    set: (k: string, v: string) => { if (!lost(k)) kept.set(k, v); },
  });
  const read = (kept: Map<string, string>, key: string) => JSON.parse(kept.get(`ozzie.today.${key}.v1`)!) as { shown: unknown; items: unknown };

  it("goes, its lines, marks, check time and items' times alike; every other service's stays", () => {
    const kept = new Map<string, string>(Object.entries(values()));
    expect(todayMemory(over(kept)).forgetPlans(["94"])).toBe(true);
    // The time kept for the whole is the newest of the checks that stay, not the one that went.
    expect(read(kept, "sunday-shown").shown).toEqual({ plan_id: "92", checked_at: T, values: { [first]: 1, [also]: 3, "follow-ups": 2 }, marks: { [also]: { was: 1, at: T } }, checks: { "": T, "95": T } });
    // (An item of another kind whose own id is the same number is not that plan's.)
    expect(read(kept, "first-seen").items).toEqual({ "sunday:92": T, "noticed:94": T });
    expect(read(kept, "gone").items).toEqual({ "roster:92": T });
    expect(read(kept, "set-aside").items).toEqual({ "sunday:95": LATER });
    expect(read(kept, "unread-then").items).toEqual({ "sunday:92": ["rooms"] });
  });

  it("goes whole when what Today last showed was that plan's, and Today starts again unmarked", () => {
    const kept = new Map<string, string>(Object.entries(values()));
    expect(todayMemory(over(kept)).forgetPlans(["92"])).toBe(true);
    expect(todayMemory(over(kept)).sundayShown()).toBeNull();
    expect(kept.get("ozzie.today.sunday-shown.v1")).not.toMatch(/92|94|Greeter/u);
    expect(todayMemory(over(kept)).showSunday({ plan_id: "92", checked_at: LATER, values: { [first]: 1 } }).marks).toEqual({});
  });

  it("goes even past what Today reads of a long record, or from one it can't read", () => {
    const SHOWN = "ozzie.today.sunday-shown.v1";
    const kept = new Map<string, string>(Object.entries(values()));
    const many = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`["need","6","Role ${i}"]`, 1]));
    kept.set(SHOWN, JSON.stringify({ version: 1, shown: { plan_id: "92", checked_at: T, values: { ...many, [theirs]: 2 }, marks: {}, checks: { "": T } } }));
    expect(todayMemory(over(kept)).forgetPlans(["94"])).toBe(true);
    expect(kept.get(SHOWN)).not.toContain('\\"94\\"');
    expect(todayMemory(over(kept)).sundayShown()?.values[first.replace("Greeter", "Role 0")]).toBe(1);
    kept.set(SHOWN, `{"version":1,"shown":{"plan_id":"94"`);
    expect(todayMemory(over(kept)).forgetPlans(["94"])).toBe(true);
    expect(kept.get(SHOWN)).toBe('{"version":1,"shown":null}');
  });

  it("writes nothing when nothing of it is kept", () => {
    const kept = new Map<string, string>(Object.entries(values())), before = new Map(kept);
    expect(todayMemory(over(kept)).forgetPlans(["77"])).toBe(true);
    expect(todayMemory(over(new Map())).forgetPlans(["94"])).toBe(true);
    expect(kept).toEqual(before);
  });

  it.each(Object.keys(values()))("says so when a write of %s is lost, or it can't be read just now", key => {
    const kept = new Map<string, string>(Object.entries(values()));
    expect(todayMemory(over(kept, k => k === key)).forgetPlans(["94"])).toBe(false);
    expect(todayMemory(over(new Map(Object.entries(values())), undefined, k => k === key)).forgetPlans(["94"])).toBe(false);
    // Its next try finishes it.
    expect(todayMemory(over(kept)).forgetPlans(["94"])).toBe(true);
  });
});

describe("a change not yet seen, through an update that gives a card a longer key (Codex review 16, #10)", () => {
  const T = ["2026-11-20T15:00:00Z", "2026-11-20T16:00:00Z", "2026-11-20T17:00:00Z"] as const, need = (id?: string) => JSON.stringify(["need", "G", "Greeter", ...(id ? [id] : [])]);
  const lead = (at?: string) => JSON.stringify(["lead", "G", ...(at ? [at, "x"] : [])]), of = (key: string) => JSON.stringify(["service", "94", key]);
  const step = (prev: SundayShown | null, checked_at: string, values: Record<string, number>) => compareShown(prev, { plan_id: "p", checked_at, values, checks: { "": checked_at, "94": checked_at } });
  it("keeps the badge and its number, and drops it once the number goes back", () => {
    for (const [old, now] of [[need(), need("1")], [lead(), lead("9")], [of(need()), of(need("1"))]] as const) {
      const before = step(step(null, T[0], { [old]: 1 }), T[1], { [old]: 2 });
      expect(before.marks).toEqual({ [old]: { was: 1, at: T[0] } });
      const same = step(before, T[2], { [now]: 2 });
      expect([same.values, same.marks]).toEqual([{ [now]: 2 }, { [now]: { was: 1, at: T[0] } }]);
      expect(step(before, T[1], { [now]: 2 }).marks).toEqual({ [now]: { was: 1, at: T[0] } }); // (The same check, shown after the update.)
      expect(step(before, T[2], { [now]: 1 }).marks).toEqual({});
      expect(step(before, T[2], { [now]: 3 }).marks).toEqual({ [now]: { was: 1, at: T[0] } });
    }
  });
  it("two alike shown as two lines keep one each, and a third is new", () => {
    const before = step(step(null, T[0], { [need()]: 1 }), T[1], { [need()]: 1, [`${need()}#1`]: 3 });
    const now = step(before, T[2], { [need("1")]: 3, [need("2")]: 1, [need("3")]: 1 });
    expect(now.marks).toEqual({ [need("1")]: { was: null, at: T[0] }, [need("3")]: { was: null, at: T[1] } });
    expect(Object.keys(now.values).sort()).toEqual([need("1"), need("2"), need("3")].sort());
    // One of two gone: the other isn't marked.
    expect(step(step(null, T[0], { [need()]: 1, [`${need()}#1`]: 1 }), T[1], { [need("2")]: 1 }).marks).toEqual({});
  });
});

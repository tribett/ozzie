// Setting an item aside on Today shows that it worked (FLO-3488 F10): one line where the card was, with when it comes back
// and Undo, which folds into the set-aside list on the next action or after about 10 seconds. Mounted on a stand-in
// document. Fixed fictional data only.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { sundayOperations } from "../../../core/src/operations-capture.js";
import { JUST_ASIDE_MS, TodayPage } from "../src/today-page.js";
import { todayMemory } from "../src/today-groups.js";

const dom = installFakeDom({ focus: true });
const ET = "America/New_York";
const THU = "2026-11-19T20:00:00Z"; // 3:00 PM Thursday: tomorrow is before Sunday's 9:30 AM service
const capture = nov22Capture();
const brief = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true);
const memory = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); } }; };

let unmount: (() => Promise<void>) | null = null;
afterEach(async () => { await unmount?.(); unmount = null; vi.useRealTimers(); });

async function mount(store = memory(), now = THU) {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(React.createElement(TodayPage, { brief, names: capture.names, onSunday: () => {}, now, zone: ET, store })); });
  const again = async (props: Record<string, unknown>) => { await act(async () => { root.render(React.createElement(TodayPage, { brief, names: capture.names, onSunday: () => {}, now, zone: ET, store, ...props })); }); };
  unmount = async () => { await act(async () => { root.unmount(); }); };
  const press = async (label: string) => { await act(async () => { dom.press(dom.button(label)!); await Promise.resolve(); }); };
  const wait = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); await Promise.resolve(); }); };
  const attention = () => { const t = dom.seen().split("\n")[0]!; return t.slice(t.indexOf("Needs your attention"), t.indexOf("Ready to review")); };
  return { press, wait, attention, act, store, again };
}

describe("setting an item aside on Today (FLO-3488 F10)", () => {
  it("leaves one line where the card was, with when it comes back and Undo, and Undo brings the card back", async () => {
    const m = await mount();
    expect(m.attention()).toContain("Sunday has 2 things to decide.");
    await m.press("Set aside until tomorrow");
    expect(m.attention()).toContain("Set aside. Back tomorrow.Undo");
    // The keyboard is on Undo, where the card was, so the page doesn't move away from it.
    expect(dom.focused()?.textContent).toBe("Undo");
    expect(m.attention()).not.toContain("Sunday has 2 things to decide.");
    // The empty group's words aren't said while the line holds its place.
    expect(m.attention()).not.toContain("Nothing needs your attention right now.");
    expect(dom.seen()).toContain("Set aside for now");
    await m.press("Undo");
    expect(m.attention()).toContain("Sunday has 2 things to decide.");
    expect(dom.seen()).not.toMatch(/Set aside\. Back|Set aside for now/u);
    expect(dom.focused()?.textContent).toBe("Needs your attention");
    expect(todayMemory(m.store).setAside()).toEqual({});
  });

  it("folds the line into the set-aside list after about 10 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const m = await mount();
    await m.press("Set aside until tomorrow");
    await m.wait(JUST_ASIDE_MS - 100);
    expect(m.attention()).toContain("Set aside. Back tomorrow.");
    await m.wait(200);
    expect(m.attention()).not.toContain("Set aside. Back tomorrow.");
    expect(m.attention()).toContain("Nothing needs your attention right now.");
    expect(dom.seen()).toContain("Set aside for now");
  });

  it("folds it away on the next click or key elsewhere, but not on its own Undo", async () => {
    const m = await mount();
    await m.press("Set aside until tomorrow");
    const document = globalThis.document as unknown as { dispatchEvent: (e: unknown) => void; body: unknown };
    const own = { closest: (s: string) => s === ".today-just-aside" ? {} : null };
    await m.act(async () => { document.dispatchEvent({ type: "click", target: own }); });
    expect(m.attention()).toContain("Set aside. Back tomorrow.");
    await m.act(async () => { document.dispatchEvent({ type: "keydown", target: document.body }); });
    expect(m.attention()).not.toContain("Set aside. Back tomorrow.");
    expect(dom.seen()).toContain("Set aside for now");
  });

  it("stays through a press elsewhere and folds on the click, so what was under the pointer is what gets the click", async () => {
    const m = await mount();
    await m.press("Set aside until tomorrow");
    const document = globalThis.document as unknown as { dispatchEvent: (e: unknown) => void; body: unknown };
    await m.act(async () => { document.dispatchEvent({ type: "pointerdown", target: document.body }); });
    expect(m.attention()).toContain("Set aside. Back tomorrow.");
    await m.act(async () => { document.dispatchEvent({ type: "click", target: document.body }); });
    expect(m.attention()).not.toContain("Set aside. Back tomorrow.");
  });

  it("keeps what each memory holds: Today on screen while the example is opened or left shows that memory's own (FLO-3488 review)", async () => {
    const own = memory();
    todayMemory(own).setAsideUntil(`sunday:${brief.plan.id}`, "2026-11-20T13:00:00.000Z", THU);
    const m = await mount(own);
    expect(m.attention()).not.toContain("Sunday has 2 things to decide.");
    // Another memory (the example's visit): nothing set aside there.
    await m.again({ store: memory() });
    expect(m.attention()).toContain("Sunday has 2 things to decide.");
    // Back to this Mac's own: set aside again.
    await m.again({ store: own });
    expect(m.attention()).not.toContain("Sunday has 2 things to decide.");
  });

  it("brings back for good an item set aside past an hour before its deadline (FLO-3488 F9)", async () => {
    const store = memory();
    // Set aside until Monday before Sunday's 9:30 AM start was known; Sunday 8:45 AM, within the hour before it.
    todayMemory(store).setAsideUntil(`sunday:${brief.plan.id}`, "2026-11-23T05:00:00.000Z", THU);
    const m = await mount(store, "2026-11-22T13:45:00Z");
    expect(m.attention()).toContain("Sunday has 2 things to decide.");
    expect(todayMemory(store).setAside()).toEqual({});
  });

  it("puts focus on the new check time when Check now succeeds and its button goes (FLO-3488 F2)", async () => {
    const regular = { ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: true, last: null, next: null, missed: [] };
    const m = await mount(memory(), "2026-11-20T16:15:00Z");
    await m.again({ regular, onCheckNow: () => {} });
    await m.press("Check now");
    // The check finishes: the button is removed, and the browser leaves focus on the page's body.
    (document as unknown as { activeElement: unknown }).activeElement = document.body;
    await m.again({ regular, onCheckNow: () => {}, now: "2026-11-20T16:20:00Z", brief: { ...brief, completed_at: "2026-11-20T16:19:00Z" } });
    expect(dom.button("Check now")).toBeNull();
    expect(dom.focused()?.textContent).toBe("Planning Center Services · Checked 11:19 AM");
  });

  it("Check now offered for a check that failed stays while its check runs, keeps focus, and then puts it on the new time (Fable, Antigravity round 11)", async () => {
    const m = await mount(memory(), "2026-11-19T20:10:00Z");
    await m.again({ onCheckNow: () => {}, checkProblem: "Planning Center couldn't be checked just now." });
    await m.press("Check now");
    // Starting the check clears the last problem: the button stays, says so, and keeps focus.
    await m.again({ onCheckNow: () => {}, checkProblem: null, checkBusy: true });
    expect(dom.button("Checking now…")).not.toBeNull();
    // It succeeds: the button goes, and focus lands on the new time.
    (document as unknown as { activeElement: unknown }).activeElement = document.body;
    await m.again({ onCheckNow: () => {}, checkProblem: null, checkBusy: false, now: "2026-11-19T20:12:00Z", brief: { ...brief, completed_at: "2026-11-19T20:11:00Z" } });
    expect(dom.button("Check now")).toBeNull();
    expect(dom.focused()?.textContent).toBe("Planning Center Services · Checked 3:11 PM");
  });

  it("brings a set-aside time past an hour before a deadline learned later to that hour, so it is back even if Ozzie is closed (FLO-3488 F9)", async () => {
    const store = memory();
    todayMemory(store).setAsideUntil(`sunday:${brief.plan.id}`, "2026-11-23T05:00:00.000Z", THU);
    await mount(store);
    // Thursday: Sunday's 9:30 AM start is known, so Monday becomes Sunday 8:30 AM.
    expect(todayMemory(store).setAside()).toEqual({ [`sunday:${brief.plan.id}`]: "2026-11-22T13:30:00.000Z" });
  });

  it("folds the set-aside line when its item goes meanwhile, and the keyboard goes to the group's heading (FLO-3488 review)", async () => {
    const m = await mount();
    await m.press("Set aside until tomorrow");
    const undo = dom.button("Undo")!;
    expect(undo.getAttribute("aria-describedby")).toBeTruthy();
    // A check decides everything on Sunday while the line is up: the card is gone, and so is its line.
    (document as unknown as { activeElement: unknown }).activeElement = document.body;
    await m.again({ brief: { ...brief, findings: [] } });
    expect(dom.button("Undo")).toBeNull();
    expect(dom.focused()?.textContent).toBe("Needs your attention");
  });

  it("puts the keyboard on the new check time when Check now succeeds on the calm line, which keeps its time (FLO-3488 F2)", async () => {
    const regular = { ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: true, last: null, next: null, missed: [] };
    const calm = { ...brief, findings: [] };
    const m = await mount(memory(), "2026-11-20T16:15:00Z");
    await m.again({ brief: calm, regular, onCheckNow: () => {} });
    await m.press("Check now");
    (document as unknown as { activeElement: unknown }).activeElement = document.body;
    await m.again({ regular, onCheckNow: () => {}, now: "2026-11-20T16:20:00Z", brief: { ...calm, completed_at: "2026-11-20T16:19:00Z" } });
    expect(dom.button("Check now")).toBeNull();
    expect(dom.focused()?.textContent).toBe("Planning Center Services · Checked 11:19 AM");
  });
});

describe("an item's age on Today across an out-of-date check (FLO-3488 F19, Fable round 8)", () => {
  const seenMonday = () => { const store = memory(); store.set("ozzie.today.first-seen.v1", JSON.stringify({ version: 1, items: { [`sunday:${brief.plan.id}`]: "2026-11-16T15:00:00.000Z" } })); return store; };
  const age = () => /On Today (since [^\n.]*?(AM|PM|yesterday)|for \d+ days)/u.exec(dom.seen())?.[0] ?? null;
  // An out-of-date check says no decisions because it says nothing (core sunday-brief.ts).
  const outOfDate = { ...brief, stale: true, findings: [] };

  it("keeps its age through a check gone out of date, and the calm line never says nothing needs a decision", async () => {
    const m = await mount(seenMonday());
    expect(age()).toBe("On Today for 3 days");
    await m.again({ brief: outOfDate, now: "2026-11-19T20:40:00Z" });
    expect(dom.seen()).toContain("This check is out of date, so it isn't a current picture.");
    expect(dom.seen()).not.toContain("Nothing on Sunday needs a decision.");
    expect(dom.seen()).toContain("Planning Center Services · Checked");
    // Nor do the lede and the empty attention line say nothing is open (Fable round 9).
    expect(dom.seen()).toContain("Nothing Ozzie can check needs you right now.");
    expect(dom.seen()).toContain("Nothing Ozzie can check needs your attention right now.");
    expect(dom.seen()).not.toContain("Nothing needs you right now.");
    // Two hours on, a check read whole has the same decisions: the card has been on Today all along.
    await m.again({ now: "2026-11-19T22:00:00Z" });
    expect(age()).toBe("On Today for 3 days");
  });

  it("starts again after a check read whole found nothing to decide and the card comes back over an hour later", async () => {
    const m = await mount(seenMonday());
    await m.again({ brief: { ...brief, findings: [] }, now: "2026-11-19T20:40:00Z" });
    await m.again({ now: "2026-11-19T22:00:00Z" });
    expect(age()).toBe("On Today since 5:00 PM");
  });

  it("keeps its age while the card is missing only because rooms or follow-ups couldn't be read (Antigravity round 9)", async () => {
    const m = await mount(seenMonday());
    const failedRooms = structuredClone(capture);
    const unread = withFictionalOperations(failedRooms);
    // Room bookings and follow-ups both time out: nothing to decide in what was read, and both lines unknown.
    for (const r of unread.reads.filter(r => r.collection === "calendar_rooms" || r.collection === "people_workflow_ready_cards")) { r.outcome = "timeout"; delete r.body; }
    const operations = sundayOperations(unread, { sundayLeads: [], checkInAfterSundaysInARow: 3 });
    expect(operations?.result?.findings ?? []).toEqual([]);
    await m.again({ brief: { ...brief, findings: [] }, operations, now: "2026-11-19T20:40:00Z" });
    // Nor does the page say nothing needs a decision: rooms and follow-ups count on the card (Antigravity round 10).
    await m.again({ brief: { ...brief, findings: [] }, operations, now: "2026-11-19T22:10:00Z" });
    expect(dom.seen()).toMatch(/Part of [^.]* couldn't be checked, so this isn't a full picture\./u);
    expect(dom.seen()).toContain("Nothing Ozzie can check needs you right now.");
    expect(dom.seen()).not.toContain("Nothing on Sunday needs a decision.");
  });

  it("a part refused on every check never held the card there: its going and coming back start the age again (Fable round 10)", async () => {
    const refused = withFictionalOperations(structuredClone(capture));
    for (const r of refused.reads.filter(r => r.collection === "people_workflow_ready_cards")) { r.outcome = "denied"; delete r.body; }
    const operations = sundayOperations(refused, { sundayLeads: [], checkInAfterSundaysInARow: 3 });
    const m = await mount(seenMonday());
    await m.again({ operations });
    expect(age()).toBe("On Today for 3 days");
    // Every role filled, follow-ups still refused: the card goes, for sure.
    await m.again({ brief: { ...brief, findings: [] }, operations, now: "2026-11-19T20:40:00Z" });
    await m.again({ operations, now: "2026-11-19T22:00:00Z" });
    expect(age()).toBe("On Today since 5:00 PM");
  });

  it("a saved copy is a past check: never the card leaving, and out of date in words once it is old (Antigravity round 11)", async () => {
    const regular = { ready: true, paused: false, running: false, intervalMinutes: 60, runOnLaunch: true, last: null, next: null, missed: [] };
    const m = await mount(seenMonday());
    // Friday 12:30 PM, the saved copy of 10:00 AM shown (the check after it failed) with nothing to decide.
    await m.again({ brief: { ...brief, findings: [], mode: "recording" }, regular, now: "2026-11-20T17:30:00Z" });
    expect(dom.seen()).toContain("This check is out of date, so it isn't a current picture.");
    expect(dom.seen()).not.toContain("Nothing on Sunday needs a decision.");
    await m.again({ now: "2026-11-20T19:00:00Z" });
    expect(age()).toBe("On Today for 4 days");
  });

  it("another service watched whose check isn't on the card: the card hasn't left, and the page says it isn't a full picture (Antigravity round 10)", async () => {
    const m = await mount(seenMonday());
    await m.again({ brief: { ...brief, findings: [] }, alsoUnread: true, now: "2026-11-19T20:40:00Z" });
    expect(dom.seen()).toContain("isn't a full picture");
    expect(dom.seen()).toContain("Nothing Ozzie can check needs you right now.");
    await m.again({ now: "2026-11-19T22:00:00Z" });
    expect(age()).toBe("On Today for 3 days");
  });

  it("a check that failed offers Check now and says why, though the check shown is recent (Antigravity round 10)", async () => {
    await mount();
    expect(dom.button("Check now")).toBeNull();
    await (await mount()).again({ onCheckNow: () => {}, checkProblem: "Youth Night: Planning Center didn't answer." });
    expect(dom.button("Check now")).not.toBeNull();
    expect(dom.seen()).toContain("Youth Night: Planning Center didn't answer.");
  });

  it("a check that couldn't read part of Sunday says so on the calm line, never that nothing needs a decision (Antigravity round 9)", async () => {
    const part = structuredClone(capture);
    for (const r of part.reads.filter(r => r.collection === "needed_positions")) { r.outcome = "timeout"; delete r.body; }
    const m = await mount();
    await m.again({ brief: buildSundayBrief(part, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, part.completed_at, true) });
    expect(dom.seen()).toMatch(/isn't a full picture/u);
    expect(dom.seen()).not.toContain("Nothing on Sunday needs a decision.");
  });

  it("with several services, one whose repeating blockout can't be placed is no full picture (Codex review 5, M2)", async () => {
    // (`only_repeating`: what the brief says of a repeating blockout, which this case is about; Codex review 7, #11.)
    const m = await mount(), calm = { ...brief, findings: [], partial: true, only_repeating: true };
    await m.again({ brief: calm, services: 2 });
    expect(dom.seen()).toMatch(/isn't a full picture/u);
    expect(dom.seen()).not.toMatch(/Nothing (?:in your services|on \S+) needs/u);
    // One service alone says it as its own page does.
    await m.again({ brief: calm, services: 1 });
    expect(dom.seen()).not.toMatch(/isn't a full picture/u);
    // Read short by anything else, one service alone says so too, as its page then does (Codex review 7, #11).
    await m.again({ brief: { ...brief, findings: [], partial: true }, services: 1 });
    expect(dom.seen()).toMatch(/isn't a full picture/u);
  });

  it("a check read whole after an out-of-date one, with nothing to decide, is when the card left", async () => {
    const m = await mount(seenMonday());
    await m.again({ brief: outOfDate, now: "2026-11-19T20:40:00Z" });
    await m.again({ brief: { ...brief, findings: [] }, now: "2026-11-19T20:50:00Z" });
    await m.again({ now: "2026-11-19T22:00:00Z" });
    expect(age()).toBe("On Today since 5:00 PM");
  });
});

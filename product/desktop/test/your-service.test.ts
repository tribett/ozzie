// S5, your service (onboarding spec §2, test P2): one service with a plan → no question, the read starts at once; two →
// "Which service should Ozzie watch?", soonest first, nothing preselected; none → "no upcoming plans yet"; progress lines
// from native's recorded stages (counts only), and from the pick alone when native sends none; the result in the plan's
// own day. Mounted on the fake document with a fake native side. Fictional church only.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));
import { decideService, NOT_PLANNED, notPlannedBody, othersLine, progressLines, scheduledCounts, timesText, YourService, type KnownPlan, type PhoneKept, type ResultView } from "../src/your-service.js";
import { parsePick } from "../src/onboarding-bridge.js";
import { markPhone } from "../src/phone.js";
import { eyeWhen, looksAgain } from "../src/day-phrases.js";
import { WATCH_ANOTHER } from "../src/watch-another.js";
import type { SundayCapture } from "../../../core/src/sunday-capture.js";
import type { Settings } from "../src/sunday-source.js";
import { fakeNative, NOTHING_PLANNED, pickReply, planNext, SATURDAY_NIGHT, SUNDAY_MORNING, YOUTH_NIGHT } from "./onboarding-fakes.js";

const dom = installFakeDom();
const all = (n: { childNodes: unknown[] }): unknown[] => [n, ...n.childNodes.flatMap(c => all(c as { childNodes: unknown[] }))];
const buttonStarting = (text: string) => all(dom.root as unknown as { childNodes: unknown[] })
  .find(n => (n as { tagName?: string }).tagName === "BUTTON" && ((n as { textContent: string }).textContent ?? "").startsWith(text)) as Parameters<typeof dom.press>[0] | undefined;
const tick = () => new Promise(r => setTimeout(r, 0));

async function mount(replies: Record<string, unknown>, over: { settings?: Settings; read?: () => Promise<SundayCapture>; result?: ResultView | null; onRead?: (known: KnownPlan) => void; kept?: PhoneKept } = {}) {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const native = fakeNative(replies);
  let change: (n: Settings) => void = () => undefined;
  let settings: Settings = over.settings ?? { clientId: "", organization: "1001", serviceTypeId: "", planId: "" };
  const reads: string[] = [];
  const read = vi.fn(over.read ?? (() => { reads.push(settings.planId); return new Promise<SundayCapture>(() => {}); }));
  const next = vi.fn(), deferred = vi.fn();
  const root = createRoot(dom.root as unknown as Element);
  // Settings live in the parent, as in App: a pick changes them and the step renders again with them.
  function Parent() {
    const [s, setS] = React.useState(settings);
    settings = s; change = setS;
    return React.createElement(YourService, {
      bridge: native.bridge, settings: s, onSettings: n => { settings = n; setS(n); }, church: "Fictional Grace Church", read,
      result: over.result ?? null, rules: false, intervalMinutes: 60, aiOffered: false, onNext: next, onDeferred: deferred, nowMs: Date.now(), onRead: over.onRead,
      kept: over.kept,
    });
  }
  await act(async () => { root.render(React.createElement(Parent)); });
  await act(async () => { await tick(); await tick(); });
  return { native, read, reads, next, deferred, settings: () => settings, change: (n: Settings) => { change(n); }, seen: () => dom.seen(), act, unmount: () => act(async () => { root.unmount(); }) };
}

describe("which service Ozzie watches", () => {
  it("one service with a plan: no question; Ozzie picks its next plan and starts reading at once", async () => {
    const s = await mount({ pick_service: pickReply(SUNDAY_MORNING, NOTHING_PLANNED) });
    expect(s.seen()).not.toContain("Which service should Ozzie watch?");
    expect(s.settings()).toMatchObject({ serviceTypeId: "1500", planId: "92902197" });
    expect(s.seen()).toContain("Are your services covered?");
    expect(s.seen()).toContain("Ozzie is watching Sunday, November 22 · 9:00 and 11:00 AM · Sunday Morning");
    expect(s.reads).toEqual(["92902197"]);
    await s.unmount();
  });

  it("a Wednesday service is asked about as Wednesday, never Sunday", async () => {
    const s = await mount({ pick_service: pickReply(YOUTH_NIGHT) });
    expect(s.seen()).toContain("Are your services covered?");
    expect(s.seen()).toContain("Wednesday, November 25 · 7:00 PM · Youth Night");
    expect(s.seen()).not.toContain("Sunday");
    await s.unmount();
  });

  it("two services with plans: the question, soonest first as native ordered them, nothing preselected; a pick reads that one", async () => {
    const s = await mount({ pick_service: pickReply(SATURDAY_NIGHT, SUNDAY_MORNING, NOTHING_PLANNED) });
    const text = s.seen();
    expect(text).toContain("Which service should Ozzie watch?");
    expect(text.indexOf("Saturday Night")).toBeLessThan(text.indexOf("Sunday Morning"));
    expect(text).toContain("Saturday, November 21 · 5:00 PM");
    expect(text).toContain("Services with nothing planned yet (1)");
    expect(text).not.toMatch(/usual|recommended/iu);
    // Ozzie can watch more than one service: the question says how, never "one for now" (issue 56).
    expect(text).toContain(`Later, in Settings, you can change it or choose ${WATCH_ANOTHER}.`);
    expect(text).not.toMatch(/one for now/u);
    expect(s.settings().planId).toBe("");
    expect(s.read).not.toHaveBeenCalled();
    await s.act(async () => { dom.press(buttonStarting("Saturday Night")!); });
    await s.act(async () => { await tick(); });
    expect(s.settings()).toMatchObject({ serviceTypeId: "1600", planId: "93000001" });
    expect(s.seen()).toContain("Are your services covered?");
    await s.unmount();
  });

  it("Not now on the question goes to Today and leaves the choice for Finish setting up", async () => {
    const s = await mount({ pick_service: pickReply(SATURDAY_NIGHT, SUNDAY_MORNING) });
    await s.act(async () => { dom.press(dom.button("Not now")!); });
    expect(s.deferred).toHaveBeenCalled();
    expect(s.next).toHaveBeenCalledWith("today");
    await s.unmount();
  });

  it("no upcoming plan: says so, says Ozzie looks every hour (App does: decideService below), and looks again on request", async () => {
    const s = await mount({ pick_service: pickReply(NOTHING_PLANNED) });
    expect(s.seen()).toContain("Planning Center has no upcoming Christmas Eve plans yet");
    // The promise S5d makes, word for word (review H2, mutation M14): App's hourly look keeps it.
    expect(s.seen()).toContain(NOT_PLANNED.body);
    // What the hourly look does with what it finds, said plainly (re-check Low).
    expect(NOT_PLANNED.body).toBe("When someone at your church makes the next plan in Planning Center Services, Ozzie finds it by itself. It looks again every hour while it's open. If it's the only service with a plan, Ozzie starts watching it by itself; otherwise it asks you on Today.");
    await s.act(async () => { dom.press(dom.button("Look again now")!); });
    await s.act(async () => { await tick(); });
    expect(s.native.calls.filter(c => c.command === "pick_service")).toHaveLength(2);
    await s.unmount();
  });

  it("offline while finding the services: says so plainly, under a title it can stand behind (review M9)", async () => {
    const s = await mount({ pick_service: () => { throw { "sunday-choices": "provider-failure" }; } });
    expect(s.seen()).toContain("Finding your services in Planning Center");
    expect(s.seen()).toContain("Ozzie couldn't reach Planning Center just now, so it couldn't see your services. Check that this Mac is online, then press Try again.");
    expect(s.seen()).not.toContain("Which service should Ozzie watch?");
    expect(s.seen()).not.toContain("read part of");
    await s.unmount();
  });

  it("an account that can't see Services is told what to ask for, and can copy the request", async () => {
    const s = await mount({ pick_service: () => { throw { "sunday-choices": "denied" }; } });
    expect(s.seen()).toContain("You're signed in to Planning Center as part of Fictional Grace Church, but this account can't see Services");
    expect(dom.button("Copy this request")).not.toBeNull();
    expect(dom.button("Try again")).not.toBeNull();
    await s.unmount();
  });

  it("a plan already chosen is read as it is, without asking again", async () => {
    const s = await mount({ pick_service: pickReply(SATURDAY_NIGHT, SUNDAY_MORNING) }, { settings: { clientId: "", organization: "1001", serviceTypeId: "1500", planId: "92902197" } });
    expect(s.seen()).not.toContain("Which service should Ozzie watch?");
    expect(s.reads).toEqual(["92902197"]);
    await s.unmount();
  });

  it("the plan Ozzie moves on to while it reads, or after, is read and shown in its place, never waited for (Codex review 4, L1)", async () => {
    const { nov22Capture } = await import("../../../core/src/fictional-sunday.js");
    for (const answered of [false, true]) {
      const s = await mount({ pick_service: pickReply(SUNDAY_MORNING) }, { settings: { clientId: "", organization: "1001", serviceTypeId: "1500", planId: "92902197" },
        ...(answered ? { read: () => Promise.resolve(nov22Capture()) } : {}) });
      await s.act(async () => { await tick(); await tick(); });
      const picks = s.native.calls.filter(c => c.command === "pick_service").length, before = s.read.mock.calls.length;
      expect(before).toBe(1);
      await s.act(async () => { s.change({ ...s.settings(), planId: "92902198" }); await tick(); await tick(); });
      expect(s.native.calls.filter(c => c.command === "pick_service")).toHaveLength(picks + 1);
      expect(s.read.mock.calls.length).toBe(before + 1);
      expect(s.settings().planId).toBe("92902198");
      await s.unmount();
    }
  });
});

/** What a phone keeps (App.tsx `watchedDay`, `pickedService`): Saturday Night's plan of November 14, and who picked. */
const kept = (picked: string | null = null) => {
  const state = { picked };
  return { planOf: (id: string) => id === "93000000" ? { sort_date: "2026-11-14T17:00:00", times: [] } : null,
    picked: { is: (id: string) => state.picked === id, set: vi.fn((id: string) => { state.picked = id; }), forget: vi.fn(() => { state.picked = null; }) } };
};

describe("on a phone, the step lists the services to choose from, or takes the one chosen, and hands its plan to Today (getting started 4 and 8; review of bfa50888, M1; review round 4)", () => {
  // The Friday before the fictional church's weekend: its plans are still to come.
  const friday = () => { vi.useFakeTimers({ shouldAdvanceTime: true }); vi.setSystemTime(new Date("2026-11-20T15:05:00Z")); };
  // A phone's step opens only to choose (Check my setup's "Choose a service", or where Ozzie asks): Ozzie picks the
  // soonest on Today, never here (review round 4).
  it("opened to choose with nothing chosen: lists the services, never picking one for the person; the one chosen is handed over as theirs, with no step counter, no read here and no result screen", async () => {
    friday();
    try {
      const onRead = vi.fn(), k = kept(SATURDAY_NIGHT.id);
      const s = await mount({ pick_service: pickReply(SUNDAY_MORNING, SATURDAY_NIGHT) }, { onRead, kept: k });
      expect(s.seen()).toContain("Which service should Ozzie watch?");
      expect(s.seen()).toContain("Your church has more than one kind of service in Planning Center.");
      expect(s.seen()).not.toContain("Step 3 of 3");
      expect(onRead).not.toHaveBeenCalled();
      expect(s.settings()).toMatchObject({ serviceTypeId: "", planId: "" });
      expect(k.picked.set).not.toHaveBeenCalled();
      await s.act(async () => { dom.press(buttonStarting("Sunday Morning")!); await tick(); });
      expect(onRead).toHaveBeenCalledTimes(1);
      expect(onRead.mock.calls[0]![0]).toMatchObject({ plan: { id: SUNDAY_MORNING.next.id }, zone: "America/Chicago", service: "Sunday Morning" });
      expect(s.settings()).toMatchObject({ serviceTypeId: SUNDAY_MORNING.id, planId: SUNDAY_MORNING.next.id });
      expect(k.picked.forget).toHaveBeenCalled();
      expect(k.picked.set).not.toHaveBeenCalled();
      expect(s.reads).toEqual([]);
      await s.unmount();
    } finally { vi.useRealTimers(); }
  });
  it("the church's only service with a plan is listed too, without the words about several; a plan whose day has passed isn't offered", async () => {
    friday();
    try {
      const onRead = vi.fn();
      const s = await mount({ pick_service: pickReply(SUNDAY_MORNING) }, { onRead, kept: kept() });
      expect(s.seen()).toContain("Which service should Ozzie watch?");
      expect(s.seen()).not.toContain("more than one kind of service");
      expect(s.seen()).not.toContain("Not sure?");
      expect(onRead).not.toHaveBeenCalled();
      await s.act(async () => { dom.press(buttonStarting("Sunday Morning")!); await tick(); });
      expect(onRead.mock.calls[0]![0]).toMatchObject({ plan: { id: SUNDAY_MORNING.next.id }, service: "Sunday Morning" });
      await s.unmount();
      // Youth Night's plan of November 14 has passed: it is under nothing planned yet, never a choice.
      const passed = { ...YOUTH_NIGHT, next: planNext("94000000", "2026-11-14T19:00:00Z", ["2026-11-15T01:00:00Z"]) };
      const t = await mount({ pick_service: pickReply(passed, SUNDAY_MORNING) }, { onRead: vi.fn(), kept: kept() });
      expect(t.seen()).toContain("Which service should Ozzie watch?");
      expect(buttonStarting("Youth Night")).toBeUndefined();
      expect(t.seen()).toContain("Services with nothing planned yet (1)");
      await t.unmount();
    } finally { vi.useRealTimers(); }
  });
  it("with a plan watched, shows it with Choose a different one and Go to Today; the one chosen is handed to Today", async () => {
    friday();
    try {
      const onRead = vi.fn();
      const s = await mount({ pick_service: pickReply(SUNDAY_MORNING, SATURDAY_NIGHT),
        list_upcoming_plans: { items: [planNext("92902197", "2026-11-22T09:00:00"), planNext("92902250", "2026-11-29T09:00:00")] } },
      { settings: { clientId: "", organization: "1001", serviceTypeId: SUNDAY_MORNING.id, planId: SUNDAY_MORNING.next.id }, onRead });
      expect(s.seen()).toContain("Ozzie is watching Sunday, November 22 · 9:00 and 11:00 AM · Sunday Morning");
      expect(s.seen()).not.toContain("Step 3 of 3");
      expect(onRead).not.toHaveBeenCalled();
      expect(s.reads).toEqual([]);
      await s.act(async () => { dom.press(buttonStarting("Choose a different one")!); await tick(); await tick(); });
      const watch = all(dom.root as unknown as { childNodes: unknown[] }).filter(n => (n as { tagName?: string }).tagName === "BUTTON"
        && (n as { textContent: string }).textContent === "Watch this one" && (n as { getAttribute: (a: string) => string | null }).getAttribute("disabled") === null);
      expect(watch).toHaveLength(1);
      await s.act(async () => { dom.press(watch[0] as Parameters<typeof dom.press>[0]); await tick(); });
      expect(onRead).toHaveBeenCalledTimes(1);
      expect(onRead.mock.calls[0]![0]).toMatchObject({ plan: { id: "92902250" }, service: "Sunday Morning" });
      expect(s.settings()).toMatchObject({ serviceTypeId: SUNDAY_MORNING.id, planId: "92902250" });
      expect(s.reads).toEqual([]);
      await s.unmount();
      // Go to Today, without choosing: Today as it is.
      const t = await mount({ pick_service: pickReply(SUNDAY_MORNING) }, { settings: { clientId: "", organization: "1001", serviceTypeId: SUNDAY_MORNING.id, planId: SUNDAY_MORNING.next.id }, onRead });
      await t.act(async () => { dom.press(buttonStarting("Go to Today")!); await tick(); });
      expect(t.next).toHaveBeenCalledWith("today");
      await t.unmount();
    } finally { vi.useRealTimers(); }
  });
  it("past the first 20 services, where the soonest can't be known, it asks which, with no step counter, and hands the one chosen over", async () => {
    friday();
    try {
      const onRead = vi.fn();
      const s = await mount({ pick_service: { ...pickReply(SUNDAY_MORNING, SATURDAY_NIGHT), more: true } }, { onRead });
      expect(s.seen()).toContain("Which service should Ozzie watch?");
      expect(s.seen()).not.toContain("Step 3 of 3");
      expect(onRead).not.toHaveBeenCalled();
      await s.act(async () => { dom.press(buttonStarting("Sunday Morning")!); await tick(); });
      expect(onRead).toHaveBeenCalledTimes(1);
      expect(onRead.mock.calls[0]![0]).toMatchObject({ plan: { id: SUNDAY_MORNING.next.id }, service: "Sunday Morning" });
      expect(s.reads).toEqual([]);
      await s.unmount();
    } finally { vi.useRealTimers(); }
  });
});

describe("on a phone, opened again (Check my setup's service row) with a plan whose day has passed (review round 3)", () => {
  const friday = () => { vi.useFakeTimers({ shouldAdvanceTime: true }); vi.setSystemTime(new Date("2026-11-20T15:05:00Z")); };
  // Saturday Night's plan of November 14, kept on this phone.
  const PASSED: Settings = { clientId: "", organization: "1001", serviceTypeId: SATURDAY_NIGHT.id, planId: "93000000" };
  it("never shows the passed plan as the one watched, and hands nothing to Today unpicked: the services are listed, its service's next plan among them (review round 4)", async () => {
    friday();
    try {
      const onRead = vi.fn(), k = kept();
      const s = await mount({ pick_service: pickReply(SUNDAY_MORNING, SATURDAY_NIGHT) }, { settings: PASSED, onRead, kept: k });
      expect(s.seen()).toContain("Which service should Ozzie watch?");
      expect(s.seen()).not.toContain("Ozzie is watching");
      expect(s.seen()).not.toContain("November 14");
      expect(onRead).not.toHaveBeenCalled();
      expect(s.settings()).toMatchObject(PASSED);
      expect(k.picked.set).not.toHaveBeenCalled();
      expect(k.picked.forget).not.toHaveBeenCalled();
      await s.act(async () => { dom.press(buttonStarting("Saturday Night")!); await tick(); });
      expect(onRead).toHaveBeenCalledTimes(1);
      expect(onRead.mock.calls[0]![0]).toMatchObject({ plan: { id: SATURDAY_NIGHT.next.id }, service: "Saturday Night" });
      expect(s.settings()).toMatchObject({ serviceTypeId: SATURDAY_NIGHT.id, planId: SATURDAY_NIGHT.next.id });
      // Chosen by the person here, the service is theirs.
      expect(k.picked.forget).toHaveBeenCalled();
      expect(k.picked.set).not.toHaveBeenCalled();
      await s.unmount();
    } finally { vi.useRealTimers(); }
  });
  it("the person's service with nothing planned after it: says so and that Ozzie waits for it, in the Mac's words, with Choose a different one; Settings keep it", async () => {
    friday();
    try {
      const onRead = vi.fn();
      const s = await mount({ pick_service: pickReply(SUNDAY_MORNING, { ...SATURDAY_NIGHT, next: null }) }, { settings: PASSED, onRead, kept: kept() });
      expect(s.seen()).toContain("Planning Center has no upcoming Saturday Night plans yet");
      expect(s.seen()).toContain("Ozzie is waiting for the next Saturday Night plan in Planning Center.");
      expect(s.seen()).not.toContain("Ozzie is watching");
      expect(buttonStarting("Choose a different one")).toBeDefined();
      expect(buttonStarting("Go to Today")).toBeDefined();
      expect(onRead).not.toHaveBeenCalled();
      expect(s.settings()).toMatchObject(PASSED);
      expect(s.reads).toEqual([]);
      // Its Choose a different one lists the services (review round 4): the one picked there is handed over, as the person's.
      await s.act(async () => { dom.press(buttonStarting("Choose a different one")!); await tick(); await tick(); });
      expect(s.seen()).toContain("Which service should Ozzie watch?");
      expect(buttonStarting("Saturday Night"), "nothing planned: not a choice").toBeUndefined();
      expect(onRead).not.toHaveBeenCalled();
      await s.act(async () => { dom.press(buttonStarting("Sunday Morning")!); await tick(); });
      expect(onRead.mock.calls[0]![0]).toMatchObject({ plan: { id: SUNDAY_MORNING.next.id }, service: "Sunday Morning" });
      expect(s.settings()).toMatchObject({ serviceTypeId: SUNDAY_MORNING.id, planId: SUNDAY_MORNING.next.id });
      await s.unmount();
    } finally { vi.useRealTimers(); }
  });
  it("the person's service waiting, with no other service planned (or no other service): no Choose a different one, as its list would have nothing to choose; the waiting sentence and Go to Today stay (review round 5)", async () => {
    friday();
    try {
      // Christmas Eve has no plan, and Youth Night's only plan has passed; then a church with Saturday Night alone.
      const youthPassed = { ...YOUTH_NIGHT, next: planNext("94000000", "2026-11-14T19:00:00Z", ["2026-11-15T01:00:00Z"]) };
      for (const reply of [pickReply({ ...SATURDAY_NIGHT, next: null }, NOTHING_PLANNED, youthPassed), pickReply({ ...SATURDAY_NIGHT, next: null })]) {
        const onRead = vi.fn();
        const s = await mount({ pick_service: reply }, { settings: PASSED, onRead, kept: kept() });
        expect(s.seen()).toContain("Planning Center has no upcoming Saturday Night plans yet");
        expect(s.seen()).toContain("Ozzie is waiting for the next Saturday Night plan in Planning Center.");
        expect(buttonStarting("Go to Today")).toBeDefined();
        expect(buttonStarting("Choose a different one"), `${reply.services.length} services, none to choose`).toBeUndefined();
        expect(s.seen()).not.toContain("Which service should Ozzie watch?");
        expect(onRead).not.toHaveBeenCalled();
        expect(s.settings()).toMatchObject(PASSED);
        await s.unmount();
      }
    } finally { vi.useRealTimers(); }
  });
  it("some services unread and none read with a plan to come: the list stays, with its unread line and rows, but a phone leaves out the words about choosing one; the Mac's list is as it was (review round 5)", async () => {
    friday();
    try {
      const unread = { ...pickReply(NOTHING_PLANNED, { ...YOUTH_NIGHT, next: null, problem: "provider-failure" }), more: true };
      const onRead = vi.fn();
      const s = await mount({ pick_service: unread }, { onRead, kept: kept() });
      expect(s.seen()).toContain("Which service should Ozzie watch?");
      expect(s.seen()).toContain("Ozzie read the first 20 services. If yours isn't listed, choose it in Settings.");
      expect(s.seen()).toContain("Couldn't read its plans just now");
      expect(s.seen()).not.toContain("Your church has more than one kind of service in Planning Center.");
      expect(s.seen()).not.toContain("Not sure?");
      expect(buttonStarting("Not now")).toBeDefined();
      expect(onRead).not.toHaveBeenCalled();
      await s.unmount();
      // The Mac's list in the same case keeps its words.
      const mac = await mount({ pick_service: unread });
      expect(mac.seen()).toContain("Your church has more than one kind of service in Planning Center.");
      expect(mac.seen()).toContain("Not sure? Choose the one most of your volunteers serve at.");
      await mac.unmount();
    } finally { vi.useRealTimers(); }
  });
  it("no other way in opens the list with nothing to choose: with every service read and none with a plan to come, the step says Planning Center has no upcoming plans yet (review round 5)", async () => {
    friday();
    try {
      const youthPassed = { ...YOUTH_NIGHT, next: planNext("94000000", "2026-11-14T19:00:00Z", ["2026-11-15T01:00:00Z"]) };
      // Nothing chosen (Check my setup's Choose a service).
      const a = await mount({ pick_service: pickReply(NOTHING_PLANNED, youthPassed) }, { onRead: vi.fn(), kept: kept() });
      expect(a.seen()).toContain("Planning Center has no upcoming plans yet");
      expect(a.seen()).not.toContain("Which service should Ozzie watch?");
      await a.unmount();
      // The service Ozzie picked itself, its plan passed with nothing after it, and no other plan to come.
      const b = await mount({ pick_service: pickReply({ ...SATURDAY_NIGHT, next: null }, NOTHING_PLANNED) }, { settings: PASSED, onRead: vi.fn(), kept: kept(SATURDAY_NIGHT.id) });
      expect(b.seen()).toContain("Planning Center has no upcoming plans yet");
      expect(b.seen()).not.toContain("Which service should Ozzie watch?");
      await b.unmount();
    } finally { vi.useRealTimers(); }
  });
  it("the service Ozzie picked itself with nothing planned after it: opened to choose, the services are listed, never one picked for the person (review round 4)", async () => {
    friday();
    try {
      const onRead = vi.fn(), k = kept(SATURDAY_NIGHT.id);
      const s = await mount({ pick_service: pickReply(SUNDAY_MORNING, { ...SATURDAY_NIGHT, next: null }) }, { settings: PASSED, onRead, kept: k });
      expect(s.seen()).toContain("Which service should Ozzie watch?");
      expect(onRead).not.toHaveBeenCalled();
      expect(k.picked.set).not.toHaveBeenCalled();
      expect(s.settings()).toMatchObject(PASSED);
      await s.act(async () => { dom.press(buttonStarting("Sunday Morning")!); await tick(); });
      expect(onRead.mock.calls[0]![0]).toMatchObject({ plan: { id: SUNDAY_MORNING.next.id }, service: "Sunday Morning" });
      expect(k.picked.forget).toHaveBeenCalled();
      await s.unmount();
    } finally { vi.useRealTimers(); }
  });
  it("who chose the service is kept: one the person chooses, from the list or Choose a different one, is theirs; this step never keeps a pick as Ozzie's own (reviews round 3 and 4)", async () => {
    friday();
    try {
      const list = kept(SATURDAY_NIGHT.id);
      const b = await mount({ pick_service: { ...pickReply(SUNDAY_MORNING, SATURDAY_NIGHT), more: true } }, { onRead: vi.fn(), kept: list });
      await b.act(async () => { dom.press(buttonStarting("Sunday Morning")!); await tick(); });
      expect(list.picked.forget).toHaveBeenCalled();
      expect(list.picked.set).not.toHaveBeenCalled();
      await b.unmount();
      const other = kept(SUNDAY_MORNING.id);
      const c = await mount({ pick_service: pickReply(SUNDAY_MORNING, SATURDAY_NIGHT),
        list_upcoming_plans: { items: [planNext("92902197", "2026-11-22T09:00:00"), planNext("92902250", "2026-11-29T09:00:00")] } },
      { settings: { clientId: "", organization: "1001", serviceTypeId: SUNDAY_MORNING.id, planId: SUNDAY_MORNING.next.id }, onRead: vi.fn(), kept: other });
      await c.act(async () => { dom.press(buttonStarting("Choose a different one")!); await tick(); await tick(); });
      const watch = all(dom.root as unknown as { childNodes: unknown[] }).filter(n => (n as { tagName?: string }).tagName === "BUTTON"
        && (n as { textContent: string }).textContent === "Watch this one" && (n as { getAttribute: (a: string) => string | null }).getAttribute("disabled") === null);
      await c.act(async () => { dom.press(watch[0] as Parameters<typeof dom.press>[0]); await tick(); });
      expect(other.picked.forget).toHaveBeenCalled();
      await c.unmount();
    } finally { vi.useRealTimers(); }
  });
});

describe("what Ozzie decides from the church's services (S5 and App's hourly look, review H2)", () => {
  it("one service with a plan: picks it; two or more: asks; none planned: waits; none at all: says so", () => {
    const one = decideService(parsePick(pickReply(SUNDAY_MORNING, NOTHING_PLANNED))!);
    expect(one).toMatchObject({ kind: "one", service: { id: "1500" }, plan: { id: "92902197" }, zone: "America/Chicago" });
    expect(decideService(parsePick(pickReply(SATURDAY_NIGHT, SUNDAY_MORNING))!).kind).toBe("several");
    expect(decideService(parsePick(pickReply(NOTHING_PLANNED))!)).toMatchObject({ kind: "none", service: { name: "Christmas Eve" } });
    expect(decideService(parsePick(pickReply())!).kind).toBe("no-services");
  });
  it("past the first 20 services, or a service native didn't read: says so, and never picks by itself (contract L7)", async () => {
    const notRead = { id: "1900", name: "Twenty-first service", next: null, problem: "not-read" };
    expect(decideService(parsePick(pickReply(SUNDAY_MORNING, notRead))!).kind).toBe("several");
    expect(decideService(parsePick({ ...pickReply(SUNDAY_MORNING), more: true })!).kind).toBe("several");
    const s = await mount({ pick_service: pickReply(SUNDAY_MORNING, notRead, { ...NOTHING_PLANNED, problem: "provider-failure" }) });
    expect(s.seen()).toContain("Which service should Ozzie watch?");
    expect(s.seen()).toContain("Ozzie read the first 20 services. If yours isn't listed, choose it in Settings.");
    expect(s.seen()).toContain("Couldn't read its plans just now");
    expect(s.seen()).not.toContain("Twenty-first service");
    await s.unmount();
  });

  it("several services with nothing planned: the title names no one of them (review L4)", async () => {
    const s = await mount({ pick_service: pickReply(NOTHING_PLANNED, { ...NOTHING_PLANNED, id: "1801", name: "Good Friday" }) });
    expect(s.seen()).toContain("Planning Center has no upcoming plans yet");
    expect(s.seen()).not.toContain("Christmas Eve plans");
    await s.unmount();
  });
});

describe("the first read's progress", () => {
  const plan = SUNDAY_MORNING.next;
  it("from native's stages: each line as its stage starts, ticked when it ends, counts only", () => {
    const lines = progressLines({ plan, zone: "America/Chicago", church: "Fictional Grace Church", rules: true, finished: false, events: [
      { stage: "plan", done: false, count: null }, { stage: "plan", done: true, count: 2 }, { stage: "teams", done: false, count: 6 }, { stage: "teams", done: true, count: null },
      { stage: "people", done: false, count: 31 },
    ] });
    expect(lines).toEqual([
      { stage: "plan", text: "Found 2 services: 9:00 and 11:00 AM.", done: true },
      { stage: "teams", text: "Read 6 teams and their roles.", done: true },
      { stage: "people", text: "Checking who said yes: 31 people scheduled so far…", done: false },
    ]);
  });

  it("without native's stages: every line from the pick, none ticked until the read ends", () => {
    const waiting = progressLines({ plan, zone: "America/Chicago", church: "Fictional Grace Church", rules: false, finished: false, events: [] });
    expect(waiting.map(l => l.text)).toEqual(["Reading Sunday, November 22 at Fictional Grace Church…", "Reading the teams and their roles…", "Checking who said yes…",
      "Checking the times people said they'll be away…"]);
    expect(waiting.every(l => !l.done)).toBe(true);
    expect(progressLines({ plan, zone: "America/Chicago", church: "x", rules: false, finished: true, events: [] }).every(l => l.done)).toBe(true);
  });

  it("times read as people say them", () => {
    expect(timesText(planNext("1", "2026-11-22T09:00:00Z", ["2026-11-22T15:00:00Z", "2026-11-23T00:00:00Z"]), "America/Chicago")).toBe("9:00 AM and 6:00 PM");
    expect(timesText(planNext("1", "2026-11-22T09:30:00Z"), null)).toBe("9:30 AM");
    expect(timesText(planNext("1", "2026-11-22T09:00:00Z", ["2026-11-22T14:00:00Z", "2026-11-22T15:30:00Z", "2026-11-22T17:00:00Z"]), "America/Chicago")).toBe("8:00, 9:30 and 11:00 AM");
  });

  it("people counts come from who is scheduled, without names", () => {
    const capture = { reads: [{ collection: "team_members", outcome: "ok", body: { data: [
      { attributes: { status: "C" }, relationships: { person: { data: { id: "501" } } } },
      { attributes: { status: "U" }, relationships: { person: { data: { id: "502" } } } },
      { attributes: { status: "D" }, relationships: { person: { data: { id: "503" } } } },
      { attributes: { status: "C" }, relationships: { person: { data: { id: "502" } } } },
    ] } }] } as unknown as SundayCapture;
    expect(scheduledCounts(capture)).toEqual({ scheduled: 2, yes: 2, waiting: 0 });
  });
});

describe("the first result with other services watched (signing in again; coordinator's live read of 0.5.0)", () => {
  it("says the result is the first service's, what the others hold, and the one count the sidebar and Today show", () => {
    const youth = { name: "Youth Night", when: "Wednesday, November 25" };
    expect(othersLine([], 3, 3)).toBeNull();
    expect(othersLine([{ ...youth, decisions: 1 }], 3, 4))
      .toBe("And 1 more for Youth Night on Wednesday, November 25, so your services have 4 things to decide in all. You'll see every service on the Services page.");
    expect(othersLine([{ ...youth, decisions: 2 }], 0, 2))
      .toBe("2 things need a decision for Youth Night on Wednesday, November 25, so your services have 2 things to decide in all. You'll see every service on the Services page.");
    expect(othersLine([{ ...youth, decisions: 0 }], 3, 3))
      .toBe("Nothing needs a decision for Youth Night on Wednesday, November 25. You'll see every service on the Services page.");
    expect(othersLine([{ ...youth, decisions: null }], 3, 3))
      .toBe("Ozzie also watches Youth Night, read with the next check. You'll see every service on the Services page.");
  });

  it("shows that line under the first service's answer", async () => {
    const { nov22Capture } = await import("../../../core/src/fictional-sunday.js");
    const { buildSundayBrief } = await import("../../../core/src/sunday-brief.js");
    const capture = nov22Capture();
    const result: ResultView = {
      brief: buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true), capture,
      counts: { decisions: 3, looks: 1 }, lines: [], others: [{ name: "Youth Night", when: "Wednesday, November 25", decisions: 1 }], total: 4,
    };
    const s = await mount({ pick_service: pickReply(SUNDAY_MORNING) },
      { settings: { clientId: "", organization: "1001", serviceTypeId: "1500", planId: capture.plan_id }, read: () => Promise.resolve(capture), result });
    await s.act(async () => { await tick(); await tick(); });
    expect(s.seen()).toContain("3 things need a decision for Sunday, November 22.");
    expect(s.seen()).toContain("And 1 more for Youth Night on Wednesday, November 25, so your services have 4 things to decide in all.");
    // The Mac's word for word (seen as the phone showed it on the Pixel, 2026-12-03, issue 76).
    expect(s.seen()).toContain("Ozzie keeps an eye on your services at least every hour while it's open, and moves on to the next Sunday Morning plan by itself after this one.");
    await s.unmount();
  });

  it("says a passed service waits for its next plan, and nothing it read in part as covered (Codex review 3, M3)", async () => {
    const { nov22Capture } = await import("../../../core/src/fictional-sunday.js");
    const { buildSundayBrief } = await import("../../../core/src/sunday-brief.js");
    const capture = nov22Capture(), whole = { ...buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true), findings: [] };
    const said = async (over: Partial<ResultView>) => {
      const s = await mount({ pick_service: pickReply(SUNDAY_MORNING) }, { settings: { clientId: "", organization: "1001", serviceTypeId: "1500", planId: capture.plan_id },
        read: () => Promise.resolve(capture), result: { brief: whole, capture, counts: { decisions: 0, looks: 0 }, lines: [], ...over } });
      await s.act(async () => { await tick(); await tick(); });
      const seen = s.seen();
      await s.unmount();
      return seen;
    };
    expect(await said({})).toContain("Everything Ozzie checks is covered for Sunday, November 22.");
    const part = await said({ brief: { ...whole, sources: { ...whole.sources, failed: [{ collection: "plan_times", outcome: "timeout" }] } } });
    expect(part).toContain("Nothing in what Ozzie could read needs a decision for Sunday, November 22.");
    expect(part).not.toContain("Everything Ozzie checks is covered");
    // A repeating blockout Ozzie can't place: every read came back, yet it isn't the whole picture (Codex review 4, M4).
    const gap = await said({ brief: { ...whole, partial: true } });
    expect(gap).toContain("Nothing in what Ozzie could read needs a decision for Sunday, November 22.");
    expect(gap).toContain("Part of Sunday couldn't be checked, so this isn't a full picture.");
    expect(gap).not.toContain("Everything Ozzie checks is covered");
    // Rooms or follow-ups it couldn't read (Codex review 7, sweep).
    const rooms = await said({ unread: true });
    expect(rooms).toContain("Nothing in what Ozzie could read needs a decision for Sunday, November 22.");
    expect(rooms).not.toContain("Everything Ozzie checks is covered");
    const waits = "Ozzie is waiting for the next Sunday Morning plan in Planning Center.";
    const passed = await said({ waiting: waits });
    expect(passed).toContain(waits);
    expect(passed).not.toMatch(/Everything Ozzie checks|needs? a decision/u);
  });

  it("on a phone, the result and the wait for a plan say when a phone looks: when Ozzie opens and while it is on screen (Pixel, 2026-12-03; issue 76)", async () => {
    const { nov22Capture } = await import("../../../core/src/fictional-sunday.js");
    const { buildSundayBrief } = await import("../../../core/src/sunday-brief.js");
    const capture = nov22Capture();
    const result: ResultView = {
      brief: buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true), capture,
      counts: { decisions: 3, looks: 1 }, lines: [], total: 3,
    };
    const PHONE_LINE = "Ozzie keeps an eye on your services when you open Ozzie and while it is on your screen, about every hour, and moves on to the next Sunday Morning plan by itself after this one.";
    const PHONE_LOOK = "It looks again when you open Ozzie and while it is on your screen, about every hour.";
    const PHONE_PICK = "If more than one service has a plan, Ozzie starts with the one that comes soonest.";
    markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Linux; Android 17; Pixel 10) AppleWebKit/537.36", maxTouchPoints: 5 });
    try {
      const s = await mount({ pick_service: pickReply(SUNDAY_MORNING) },
        { settings: { clientId: "", organization: "1001", serviceTypeId: "1500", planId: capture.plan_id }, read: () => Promise.resolve(capture), result });
      await s.act(async () => { await tick(); await tick(); });
      expect(s.seen()).toContain(PHONE_LINE);
      expect(s.seen()).not.toContain("while it's open");
      await s.unmount();
      const w = await mount({ pick_service: pickReply(NOTHING_PLANNED) });
      // A phone's look reads the soonest, never asking (getting started 4; review of bfa50888, M2).
      expect(w.seen()).toContain(`Ozzie finds it by itself. ${PHONE_LOOK} ${PHONE_PICK}`);
      expect(w.seen()).not.toContain("it asks you on Today");
      expect(w.seen()).not.toContain("while it's open");
      await w.unmount();
      expect(looksAgain()).toBe(PHONE_LOOK);
      expect(eyeWhen("every 2 hours")).toBe("when you open Ozzie and while it is on your screen, about every 2 hours");
    } finally {
      markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 });
    }
    // The Mac's, unchanged.
    expect(notPlannedBody()).toBe(NOT_PLANNED.body);
    expect(notPlannedBody(true)).toBe(NOT_PLANNED.body.replace("It looks again every hour while it's open.", PHONE_LOOK)
      .replace("If it's the only service with a plan, Ozzie starts watching it by itself; otherwise it asks you on Today.", PHONE_PICK));
    expect(eyeWhen("every 2 hours")).toBe("at least every 2 hours while it's open");
  });

  it("once checks while Ozzie is closed are on, the result's last line says what How often says on that phone (owner decision 2026-12-09, item 6)", async () => {
    const { nov22Capture } = await import("../../../core/src/fictional-sunday.js");
    const { buildSundayBrief } = await import("../../../core/src/sunday-brief.js");
    const { invoke } = await import("@tauri-apps/api/core");
    const { closedChecks, CLOSED_IPHONE_SWIPE } = await import("../src/closed-checks.js");
    const capture = nov22Capture();
    const result: ResultView = {
      brief: buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true), capture,
      counts: { decisions: 3, looks: 1 }, lines: [], total: 3,
    };
    const closedSays = async (word: string) => { vi.mocked(invoke).mockImplementationOnce(async () => word); await closedChecks.sync(true, 60); };
    // Asked after the build (owner, 2026-12-09): two sentences.
    const LEAD = "Ozzie checks your services when you open it, while it's on your screen, and now and then while it's closed. After this Sunday Morning plan, it moves on to the next one by itself.";
    const LINES = [
      [{ userAgent: "Mozilla/5.0 (Linux; Android 17; Pixel 10) AppleWebKit/537.36", maxTouchPoints: 5 },
        `${LEAD} Your phone decides when, so a check may come late or not until you open Ozzie.`],
      [{ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 },
        `${LEAD} Your iPhone decides when and gives Ozzie little time, so checks may come late or wait until you open Ozzie. ${CLOSED_IPHONE_SWIPE}`],
    ] as const;
    const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 };
    try {
      await closedSays("on");
      for (const [nav, line] of LINES) {
        markPhone({ classList: { add: () => {} } }, nav);
        const s = await mount({ pick_service: pickReply(SUNDAY_MORNING) },
          { settings: { clientId: "", organization: "1001", serviceTypeId: "1500", planId: capture.plan_id }, read: () => Promise.resolve(capture), result });
        await s.act(async () => { await tick(); await tick(); });
        expect(s.seen()).toContain(line);
        expect(s.seen()).not.toContain("about every hour, and moves on");
        expect(s.seen()).not.toContain("Ozzie keeps an eye on your services when you open Ozzie, while it is on your screen");
        // Not on yet (off, or not known): the phone's own line, as before.
        await s.act(async () => { await closedSays("unknown"); });
        expect(s.seen()).toContain("Ozzie keeps an eye on your services when you open Ozzie and while it is on your screen, about every hour, and moves on to the next Sunday Morning plan by itself after this one.");
        expect(s.seen()).not.toContain("while it is closed");
        expect(s.seen()).not.toContain("while it's closed");
        await s.act(async () => { await closedSays("on"); });
        await s.unmount();
      }
      // The Mac's word for word, whatever native's store says (a Mac never asks it).
      markPhone({ classList: { add: () => {} } }, MAC);
      const mac = await mount({ pick_service: pickReply(SUNDAY_MORNING) },
        { settings: { clientId: "", organization: "1001", serviceTypeId: "1500", planId: capture.plan_id }, read: () => Promise.resolve(capture), result });
      await mac.act(async () => { await tick(); await tick(); });
      expect(mac.seen()).toContain("Ozzie keeps an eye on your services at least every hour while it's open, and moves on to the next Sunday Morning plan by itself after this one.");
      await mac.unmount();
    } finally {
      await closedSays("unknown");
      markPhone({ classList: { add: () => {} } }, MAC);
    }
  });
});

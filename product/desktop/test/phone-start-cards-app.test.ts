// Getting started part 2 (issue 76), walked through App on the fake native side, as part 1.
// Fictional data only. The cards' pure decisions and isolated interactions are covered separately.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { nov22Capture, PEOPLE, TEAMS, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import { withFictionalOperationsOff } from "../../../core/src/fictional-operations.js";
import { pickReply, SATURDAY_NIGHT, SUNDAY_MORNING, YOUTH_NIGHT } from "./onboarding-fakes.js";

import type { SundayCapture } from "../../../core/src/sunday-capture.js";
import { kidsTeams, KIDS_DEFAULT_MIN } from "../../../core/src/kids-rules.js";

const ORG = "1001";
const native = vi.hoisted(() => ({
  status: null as Record<string, unknown> | null, keychain: null as Record<string, unknown> | null,
  recordings: [] as { organization: string; plan_id: string; completed_at: string; path_id: string }[], saved: new Map<string, unknown>(),
  shareHold: null as Promise<void> | null, noticeHold: null as Promise<void> | null,
  sent: [] as { command: string; args: Record<string, unknown> }[], phone: false,
  /** `pick_service`'s answer (onboarding-fakes.ts pickReply); null: it never answers. */
  pick: null as unknown,
  /** How many of the next `pick_service` calls fail, as Planning Center out of reach does. */
  pickFails: 0,
  notices: "prompt" as "granted" | "denied" | "prompt" | "unknown",
  answerNotices: "denied" as "granted" | "denied" | "prompt",
  refreshHold: null as Promise<void> | null,
  failedService: null as string | null,
  capture: (_id: string): SundayCapture => { void _id; throw Error("Uninitialized capture fixture"); },
  /** While set, a check waits for it before it answers, so a test can see the read under way. */
  hold: null as null | Promise<void>,
  /** How many of the next checks fail, as Planning Center out of reach does. */
  checkFails: 0,
  /** `next_plan`'s answer (the plan after one whose day has passed; null: none planned); undefined: it never answers. */
  next: undefined as unknown,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    native.sent.push({ command, args });
    switch (command) {
      case "connection_status": return native.status;
      case "check_saved_connection": { native.status = native.keychain ? { ...native.keychain } : null; return native.status; }
      case "connect_planning_center_app": native.status = { state: "waiting", organization: "", checked_at_ms: null, source: "", problem: null }; return native.status;
      case "cancel_connection": native.status = { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: null }; return null;
      case "disconnect_planning_center": native.keychain = null; native.status = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null }; return native.status;
      case "pick_service": if (native.pickFails > 0) { native.pickFails--; throw "network: unreachable"; } return native.pick ?? new Promise(() => {});
      case "list_service_types": return { items: [{ id: "1500", name: "Sunday Morning" }], more: false };
      case "list_upcoming_plans": return { items: [{ id: "92902197", title: null, series_title: null, dates: "November 22, 2026", sort_date: "2026-11-22T09:00:00Z" }], more: false };
      case "dev_defaults": return { clientId: "", organization: "", serviceTypeId: "", planId: "", autopilot: false };
      case "list_sunday_recordings": return native.recordings.filter(r => r.organization === args.organization);
      case "delete_sunday_plan_recordings": return null;
      case "load_sunday_recording": { const c = native.saved.get(String(args.pathId)); if (!c) throw { recording: "not-found" }; return c; }
      case "check_sunday": {
        // Of the church connected when it was asked, as native reads it.
        const organization = native.status?.organization ? { organization: String(native.status.organization) } : {};
        if (native.hold) await native.hold;
        if (native.checkFails > 0) { native.checkFails--; throw "network: unreachable"; }
        if (native.failedService === args.serviceTypeId) throw "network: unreachable";
        const capture = withFictionalOperationsOff(native.capture(String(args.serviceTypeId)));
        return { ...capture, reads: capture.reads.map(r => ({ ...r, checked_at: new Date().toISOString() })), ...organization,
          service_type_id: String(args.serviceTypeId), plan_id: String(args.planId), completed_at: new Date().toISOString() };
      }
      case "next_plan": return native.next === undefined ? new Promise(() => {}) : native.next;
      case "background_info": return { fastSchedule: false, probe: false, tickMs: 30_000 };
      case "update_status": return native.phone ? { current: "0.17.2", automatic: false, lastCheckedMs: null, phase: "idle", available: null, problem: null, place: "not-an-app", autopilot: false, probe: false } : null;
      case "phone_on_screen": return true;
      case "notification_permission": return "unknown";
      case "notices_state": { const value = native.notices; if (native.refreshHold) await native.refreshHold; return value; }
      case "ask_for_notices": if (native.noticeHold) await native.noticeHold; native.notices = native.answerNotices; return native.notices;
      case "open_notice_settings": return null;
      case "share_note": if (native.shareHold) await native.shareHold; return null;
      case "responsibility_list": return [];
      case "model_status": return { configured: false, route: "none", label: "No AI model set up", setup: "no-route" };
      case "managed_offer": return { open: false, reason: "closed" };
      case "planning_center_app": return true;
      case "operations_reads": return false;
      case "voice_status_check": return { status: "ready" };
      case "changes_status": return new Promise(() => {});
      case "setup_check": throw "unavailable";
      case "autostart_get": if (native.phone) throw "unavailable"; return false;
      default: return new Promise(() => {});
    }
  }),
}));
/** What the page listens for from native, by event name, so a test can say it happened (with its payload). */
const events = vi.hoisted(() => new Map<string, Set<(e: { payload: unknown }) => void>>());
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, handler: (e: { payload: unknown }) => void) => {
    const set = events.get(name) ?? new Set();
    set.add(handler); events.set(name, set);
    return () => { set.delete(handler); };
  }),
}));
const back = vi.hoisted(() => ({ handler: null as null | (() => void) }));
vi.mock("@tauri-apps/api/app", () => ({
  onBackButtonPress: vi.fn(async (handler: () => void) => {
    back.handler = handler;
    return { unregister: async () => { if (back.handler === handler) back.handler = null; } };
  }),
}));

const dom = installFakeDom({ focus: true });
Object.assign(globalThis.document as object, { visibilityState: "visible" });
const kept = new Map<string, string>();
const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, String(v)); },
  removeItem: (k: string) => { kept.delete(k); }, clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
Object.assign(globalThis, { localStorage: storage });
Object.assign(globalThis.window as object, { localStorage: storage });

type El = { tagName?: string; textContent: string; childNodes: El[]; parentNode: El | null } & Record<string, unknown>;
const all = (n: El): El[] => [n, ...n.childNodes.flatMap(all)];
const page = () => dom.root as unknown as El;
const tick = () => new Promise(r => setTimeout(r, 0));
const attr = (n: El | undefined | null, a: string) => (n as unknown as { getAttribute?: (a: string) => string | null } | undefined)?.getAttribute?.(a) ?? null;
const byId = (id: string) => all(page()).find(n => attr(n, "id") === id);
/** What a person can see: hidden parts left out. */
const shown = (n: El = page()): string => {
  const e = n as unknown as { nodeType: number; nodeValue: string | null; childNodes: El[] };
  if (e.nodeType === 3) return e.nodeValue ?? "";
  if (attr(n, "hidden") != null) return "";
  const block = e.nodeType === 1 && /^(P|LI|H\d|BUTTON|SUMMARY|DIV|SPAN|LABEL|A|OPTION|DT|DD)$/iu.test(String(n.tagName));
  return e.childNodes.map(shown).join("") + (block ? " " : "");
};
const CHECKED = { state: "connected", organization: ORG, checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), source: "Planning Center /oauth/userinfo", problem: null,
  in_use: { organization: ORG, client_id: "", name: "Fictional Grace Church" }, organization_name: "Fictional Grace Church", scopes: "services", revision: 1 };
const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
let unmount: (() => Promise<void>) | null = null;
beforeEach(() => {
  vi.resetModules();
  // Just before the fictional church's Sunday, as the other phone walks are.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-11-20T15:05:00Z"));
  kept.clear(); native.shareHold = null; native.noticeHold = null; native.saved.clear(); native.sent = []; native.status = null; native.keychain = null; native.recordings = [];
  native.pick = null; native.pickFails = 0; native.refreshHold = null; native.failedService = null; native.capture = () => nov22Capture(); native.hold = null; native.checkFails = 0; native.next = undefined; native.notices = "prompt"; native.answerNotices = "denied"; events.clear(); back.handler = null;
});
afterEach(async () => {
  await unmount?.(); unmount = null; vi.useRealTimers();
  const { markPhone } = await import("../src/phone.js");
  markPhone({ classList: { add: () => {} } }, MAC);
});

async function start(nav: { userAgent: string; maxTouchPoints: number }) {
  const { markPhone } = await import("../src/phone.js");
  native.phone = markPhone({ classList: { add: () => {} } }, nav);
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { App } = await import("../src/App.js");
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(React.createElement(App)); });
  unmount = async () => { await act(async () => { root.unmount(); }); };
  const settle = async (rounds = 6) => {
    for (let i = 0; i < rounds; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      for (let j = 0; j < 5; j++) await act(async () => { await tick(); });
    }
  };
  await settle(20);
  const props = (n: unknown) => (n as Record<string, Record<string, (e: unknown) => void>>)[Object.keys(n as object).find(k => k.startsWith("__reactProps$"))!]!;
  const button = (label: string) => all(page()).find(n => n.tagName === "BUTTON" && n.textContent.trim().startsWith(label));
  const press = async (label: string, rounds = 6) => {
    const b = button(label);
    expect(b, `a button "${label}"`).toBeDefined();
    await act(async () => { dom.press(b as never); await tick(); });
    await settle(rounds);
  };
  /** Allow, in Planning Center: native's status is the church, connected, and the page's next poll reads it. */
  const allow = async (church = CHECKED) => { native.status = { ...church }; native.keychain = { ...church }; await settle(8); };
  // The page's own heading (the welcome's is for screen readers only, and named so).
  const heading = () => all(page()).find(n => n.tagName === "H1" && attr(n, "class") !== "sr-only")?.textContent ?? "";
  const dialog = () => all(page()).find(n => attr(n, "role") === "dialog");
  /** A phone tab, pressed. */
  const tab = async (name: string, rounds = 6) => {
    const t = all(page()).find(n => n.tagName === "A" && String(attr(n, "class")).includes("phone-tab") && n.textContent.includes(name));
    expect(t, `the ${name} tab`).toBeDefined();
    await act(async () => { props(t).onClick!({ preventDefault() {} }); await tick(); });
    await settle(rounds);
  };
  /** A row of More's list, by its words. */
  const moreRow = (label: string) => all(page()).find(n => n.tagName === "A" && String(attr(n, "class")).includes("phone-list-row") && n.textContent.includes(label));
  /** Welcome › Connect Planning Center › Open Planning Center › Allow. */
  const connect = async () => { await press("Connect Planning Center"); await press("Open Planning Center"); await allow(); };
  return { settle, props, button, press, allow, heading, dialog, tab, moreRow, connect };
}

const KEY = "ozzie.phone.start-cards.v1";
const answers = () => JSON.parse(kept.get(KEY) ?? "{}");
const cards = () => all(page()).filter(n => n.tagName === "SECTION" && String(attr(n, "class")).includes("phone-card"));
const CHECK_ACTIONS = ["Watch these too", "Yes, check these", "Tell me when something needs a decision", "Send me the Mac link", "Tell a teammate about Ozzie"];
const choiceNamed = (name: string) => {
  const label = all(cards()[0]!).find(n => n.tagName === "LABEL" && n.textContent.startsWith(name));
  expect(label, name).toBeDefined();
  return byId(attr(label, "for")!)!;
};
const noCards = () => {
  expect(cards()).toHaveLength(0);
  for (const label of CHECK_ACTIONS) expect(shown()).not.toContain(label);
};
const showing = (label: string) => {
  expect(byId("phone-answer-text")?.textContent, "Today's own answer").toBeTruthy();
  expect(cards()).toHaveLength(1);
  expect(shown(cards()[0])).toContain(label);
  const inOrder = all(page());
  expect(inOrder.indexOf(byId("phone-answer-text")!)).toBeLessThan(inOrder.indexOf(cards()[0]!));
};
const checkedPlans = () => native.sent.filter(c => c.command === "check_sunday").map(c => c.args.planId);
const commandCalls = (command: string) => native.sent.filter(c => c.command === command);
async function close() { await unmount?.(); unmount = null; vi.resetModules(); }
const saveCurrent = (capture = nov22Capture(), kind: SundayCapture["kind"] = "recording") => {
  const s = JSON.parse(kept.get("ozzie.settings.v1")!);
  const path = `sunday-${ORG}-${s.planId}-1763650810000.json`;
  native.recordings = [{ organization: ORG, plan_id: s.planId, completed_at: new Date().toISOString(), path_id: path }];
  native.saved.set(path, { ...withFictionalOperationsOff(capture), service_type_id: s.serviceTypeId, plan_id: s.planId, completed_at: new Date().toISOString(), kind });
  kept.set("ozzie.proactive.schedule.v1", JSON.stringify({ version: 1, paused: false, next_run_at: "2026-11-20T16:00:00.000Z",
    next_trigger: "scheduled", waiting_since: null, running: null, failures: 0, held: null,
    last_run: { trigger: "scheduled", started_at: "2026-11-20T15:00:00.000Z", finished_at: "2026-11-20T15:00:30.000Z", outcome: "ok" } }));
};

describe("the phone's setup cards appear only after the church's first real answer", () => {
  it("not on welcome, not on an example, not while reading; afterwards the first applicable card directly follows Today's answer", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT, YOUTH_NIGHT);
    let release = () => {};
    native.hold = new Promise<void>(r => { release = r; });
    const app = await start(PIXEL);
    noCards();
    await app.press("Look around an example church");
    expect(byId("phone-answer-text")?.textContent).toBeTruthy();
    noCards();
    expect(checkedPlans()).toEqual([]);
    await app.press("Leave the example");
    await app.connect();
    expect(checkedPlans()).toEqual([SATURDAY_NIGHT.next.id]);
    noCards();
    release();
    await app.settle(8);
    showing("Watch these too");
    expect(shown(cards()[0])).toContain("Sunday Morning");
    expect(shown(cards()[0])).toContain("Youth Night");
    expect(commandCalls("ask_for_notices")).toHaveLength(0);
  }, 120_000);

  it("a failed first read has no cards and doesn't record an answer", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.checkFails = 1;
    const app = await start(PIXEL);
    await app.connect();
    expect(checkedPlans()).toEqual([SATURDAY_NIGHT.next.id]);
    noCards();
    expect(app.button("Try again")).toBeDefined();
    expect(answers()).toEqual({});
  }, 120_000);

  it("replaces the first read's problem with the real answer and cards after an automatic retry on Today", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.checkFails = 1;
    const app = await start(PIXEL);
    await app.connect();
    expect(checkedPlans()).toEqual([SATURDAY_NIGHT.next.id]);
    expect(app.button("Try again")).toBeDefined();
    noCards();
    expect(answers()).toEqual({});

    const { act } = await import("react");
    await act(async () => { await vi.advanceTimersByTimeAsync(6 * 60_000); });
    await app.settle(8);
    expect(checkedPlans()).toEqual([SATURDAY_NIGHT.next.id, SATURDAY_NIGHT.next.id]);
    expect(app.button("Try again")).toBeUndefined();
    showing("Watch these too");
    expect(answers()).toEqual({});
  }, 120_000);

  it("with a previous answer, hides cards during a new read and its failure, leaving their choices unanswered", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    showing("Watch these too");
    let release = () => {};
    native.hold = new Promise<void>(r => { release = r; });
    native.checkFails = 1;
    await app.tab("Services");
    await app.press("Check Planning Center now");
    await app.tab("Today");
    noCards();
    release();
    await app.settle(8);
    noCards();
    expect(answers()).toEqual({});
    expect(checkedPlans()).toEqual([SATURDAY_NIGHT.next.id, SATURDAY_NIGHT.next.id]);
    // Ozzie's scheduled retry succeeds, so the unanswered choice is available again.
    const { act } = await import("react");
    await act(async () => { await vi.advanceTimersByTimeAsync(6 * 60_000); });
    await app.settle(8);
    expect(checkedPlans()).toContain(SATURDAY_NIGHT.next.id);
    expect(checkedPlans().length).toBeGreaterThan(2);
    showing("Watch these too");
  }, 120_000);

  it("Not now moves through the four cards in order and answers survive closing and reopening the app", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    showing("Watch these too");
    await app.press("Not now");
    showing("Yes, check these");
    await app.press("Not now");
    showing("Tell me when something needs a decision");
    expect(answers()).toEqual({ services: "not-now", kids: "not-now" });
    saveCurrent();
    await close();
    const again = await start(PIXEL);
    showing("Tell me when something needs a decision");
    await again.press("Not now");
    showing("Send me the Mac link");
    await again.press("Not now");
    noCards();
    expect(answers()).toEqual({ services: "not-now", kids: "not-now", notices: "not-now", share: "not-now" });
    await close();
    await start(PIXEL);
    noCards();
    expect(commandCalls("ask_for_notices")).toHaveLength(0);
  }, 120_000);

  it("Not your church? disconnects and forgets the answers and unfinished selections, then a new connection can show the cards", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT, YOUTH_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    showing("Watch these too");
    const { act } = await import("react");
    await act(async () => { app.props(choiceNamed("Youth Night")).onChange!({}); });
    expect(choiceNamed("Youth Night").checked).toBe(false);
    await app.press("Not now");
    expect(answers()).toEqual({ services: "not-now" });
    await app.press("Not your church?");
    expect(shown(app.dialog()!)).toContain("Disconnect Fictional Grace Church?");
    await app.press("Keep Fictional Grace Church");
    expect(answers()).toEqual({ services: "not-now" });
    await app.press("Not your church?");
    await app.press("Disconnect and try again");
    expect(commandCalls("disconnect_planning_center")).toHaveLength(1);
    expect(answers()).toEqual({});
    noCards();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    const other = { ...CHECKED, organization: "2002", in_use: { organization: "2002", client_id: "", name: "Fictional Hope Church" }, organization_name: "Fictional Hope Church" };
    await app.press("Open Planning Center");
    await app.allow(other);
    await app.settle(8);
    showing("Watch these too");
    expect(shown(cards()[0])).toContain("Youth Night");
    expect(choiceNamed("Youth Night").checked).toBe(true);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ organization: "2002", serviceTypeId: SUNDAY_MORNING.id });
  }, 120_000);
});

describe("the cards use the real page paths", () => {
  it("watching and marking use Settings and Church rules, without asking about backgrounds; notices and sharing use the phone's own actions", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT, YOUTH_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    showing("Watch these too");
    await app.press("Watch these too");
    await app.settle(8);
    expect(JSON.parse(kept.get("ozzie.also-watched.v1")!)).toMatchObject({
      organization: ORG,
      services: [{ serviceTypeId: SUNDAY_MORNING.id, planId: SUNDAY_MORNING.next.id }, { serviceTypeId: YOUTH_NIGHT.id, planId: YOUTH_NIGHT.next.id }],
    });
    expect(checkedPlans()).toContain(SUNDAY_MORNING.next.id);
    expect(checkedPlans()).toContain(YOUTH_NIGHT.next.id);
    showing("Yes, check these");
    expect(shown(cards()[0])).toContain("Nursery");
    await app.press("Yes, check these");
    expect(kidsTeams(JSON.parse(kept.get("ozzie.rules.v1")!))).toEqual([{ team_id: TEAMS.nursery, min_confirmed: KIDS_DEFAULT_MIN, name: "Nursery" }]);
    expect(commandCalls("check_sunday").every(c => !("kidsTeamIds" in c.args))).toBe(true);
    // Marking coverage counts must not silently turn on the separate background-check choice.
    expect(JSON.parse(kept.get("ozzie.rules.v1")!).kidsBackgroundChecks).toBe(false);
    await app.tab("Services");
    await app.press("Check Planning Center now");
    expect(commandCalls("check_sunday").every(c => !("kidsTeamIds" in c.args))).toBe(true);
    await app.tab("Today");
    showing("Tell me when something needs a decision");
    await app.press("Tell me when something needs a decision");
    expect(commandCalls("ask_for_notices")).toHaveLength(1);
    expect(shown()).toContain("Notices from Ozzie are turned off in this phone's settings.");
    showing("Send me the Mac link");
    await app.press("Open Notifications settings");
    expect(commandCalls("open_notice_settings")).toHaveLength(1);
    await app.press("Send me the Mac link");
    expect(commandCalls("share_note").map(c => c.args.text)).toEqual(["Ozzie for Mac: https://ozzie.church/download"]);
    expect(answers()).toEqual({ services: "yes", kids: "yes", notices: "yes", share: "yes" });
    noCards();
    await app.tab("More");
    expect(app.button("Send me the Mac link")).toBeDefined();
    expect(app.button("Tell a teammate about Ozzie")).toBeDefined();
    expect(attr(app.button("Tell a teammate about Ozzie"), "href")).toBeNull();
    const nodes = all(page());
    const lastPage = app.moreRow("Settings")!;
    const foot = nodes.find(n => attr(n, "class") === "phone-more-foot")!;
    expect(nodes.indexOf(lastPage)).toBeLessThan(nodes.indexOf(app.button("Send me the Mac link")!));
    expect(nodes.indexOf(app.button("Tell a teammate about Ozzie")!)).toBeLessThan(nodes.indexOf(foot));
    await app.press("Tell a teammate about Ozzie");
    expect(commandCalls("share_note").at(-1)?.args.text).toBe("Take a look at Ozzie. It connects to your church management system, like Planning Center, and shows what needs a decision before each service: https://ozzie.church");
    expect(app.heading()).toBe("More");
  }, 120_000);

  it("keeps the refused-notices status and settings action if the answer temporarily leaves the screen", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    showing("Tell me when something needs a decision");
    let release = () => {};
    native.noticeHold = new Promise<void>(r => { release = r; });
    await app.press("Tell me when something needs a decision");
    expect(answers().notices).toBeUndefined();
    await app.tab("Services");
    release();
    await app.settle(2);
    expect(answers().notices).toBe("yes");
    await app.tab("Today");
    showing("Send me the Mac link");
    expect(shown()).toContain("Notices from Ozzie are turned off in this phone's settings.");
    expect(app.button("Open Notifications settings")).toBeDefined();
  }, 120_000);

  it("remembers an opened share sheet even if the answer temporarily leaves the screen", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    native.notices = "granted";
    const app = await start(PIXEL);
    await app.connect();
    showing("Yes, check these");
    await app.press("Not now");
    showing("Send me the Mac link");
    let release = () => {};
    native.shareHold = new Promise<void>(r => { release = r; });
    await app.press("Send me the Mac link");
    expect(answers().share).toBeUndefined();
    await app.tab("Services");
    release();
    await app.settle(2);
    expect(answers().share).toBe("yes");
    await app.tab("Today");
    noCards();
  }, 120_000);

  for (const permission of ["granted", "denied"] as const) {
    it(`when notices are already ${permission}, skips the question but still offers the last card`, async () => {
      native.pick = pickReply(SUNDAY_MORNING);
      native.notices = permission;
      const app = await start(PIXEL);
      await app.connect();
      showing("Yes, check these");
      await app.press("Not now");
      showing("Send me the Mac link");
      expect(commandCalls("ask_for_notices")).toHaveLength(0);
    }, 120_000);
  }
});

describe("the Mac never shows these cards or share rows", () => {
  it("a connected Mac has its own Today and navigation, with no phone setup cards or notice query", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.keychain = { ...CHECKED };
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: SUNDAY_MORNING.id, planId: SUNDAY_MORNING.next.id }));
    kept.set("ozzie.setup.v2", JSON.stringify({ aiOffered: true, exampleSeen: false, lastAttempt: null, aiAnswer: "none", resultSeen: true }));
    saveCurrent();
    const app = await start(MAC);
    expect(shown()).toContain("Mark the teams that serve with kids");
    expect(app.heading()).toBe("What needs you today");
    expect(shown()).toContain("Sunday");
    noCards();
    expect(all(page()).some(n => String(attr(n, "class")).includes("phone-tabs"))).toBe(false);
    expect(commandCalls("notices_state")).toHaveLength(0);
    expect(commandCalls("ask_for_notices")).toHaveLength(0);
    expect(kept.has(KEY)).toBe(false);
    const services = all(page()).find(n => n.tagName === "A" && attr(n, "href") === "#sunday");
    expect(services, "the Mac's Services sidebar row").toBeDefined();
    await (await import("react")).act(async () => { app.props(services).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    expect(shown()).toContain("Does Nursery serve with kids?");
    expect(app.button("Yes, it serves with kids")).toBeDefined();
    noCards();
  }, 120_000);
});

describe("review regressions: a real answer and one automatic kids offer", () => {
  it("offers the cards after a successful check with an untimed role, rather than treating Worth a look as a failed read", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.capture = () => {
      const c = nov22Capture();
      const members = c.reads.find(r => r.collection === "team_members")!.body!.data as { id: string; relationships: Record<string, { data: unknown }> }[];
      members.find(m => m.id === "403")!.relationships.times = { data: [] };
      return c;
    };
    const app = await start(PIXEL);
    await app.connect();
    expect(shown()).toContain("isn't a full picture");
    showing("Watch these too");
  }, 120_000);

  it("offers the cards with a standing gap from repeating blockouts", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.capture = () => {
      const c = nov22Capture();
      const read = c.reads.find(r => r.collection === "person_blockouts" && r.person_id === PEOPLE.lyricsPending)!;
      read.body = { data: [{ type: "Blockout", id: "999", attributes: { starts_at: "2026-10-04T13:00:00Z", ends_at: "2026-10-04T17:00:00Z", repeat_frequency: "every_1_week" } }], meta: { count: 1, total_count: 1 } };
      return c;
    };
    const app = await start(PIXEL);
    await app.connect();
    expect(shown()).toContain("1 person's repeating blockouts");
    showing("Watch these too");
  }, 120_000);

  it.each(["all reads", "one required scope"])("holds the cards back while %s has unusable future read times, even with all reads marked ok", async which => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    showing("Watch these too");
    // The screenshot harness shifts the plan and each read into the future but resets the check's
    // completion time to now. Coverage cannot rely on those read times, even though no read failed.
    const c = nov22Capture();
    const future = new Date(Date.now() + 6.5 * 60 * 60_000).toISOString();
    saveCurrent({ ...c, reads: c.reads.map(r => which === "all reads" || r.collection === "needed_positions"
      ? { ...r, checked_at: future } : r) }, "live");
    await close();
    const again = await start(PIXEL);
    expect(shown()).toContain("isn't a full picture");
    noCards();
    expect(answers()).toEqual({});
    await again.tab("Services");
    await again.press("Check Planning Center now");
    await again.tab("Today");
    showing("Watch these too");
  }, 120_000);

  it("a saved live answer older than thirty minutes holds all cards back", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    saveCurrent(nov22Capture(), "live");
    await close();
    vi.setSystemTime(new Date("2026-11-20T15:45:00Z"));
    await start(PIXEL);
    expect(shown()).toContain("out of date");
    noCards();
  }, 120_000);

  it("holds the cards back for a transient background-check failure, then offers them after a complete check", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    const c = withFictionalBackgroundChecks(nov22Capture());
    const failed = { ...c, reads: c.reads.map(r => {
      if (r.collection !== "people_background_checks" || r.people_person_id !== PEOPLE.nurseryConfirmed) return r;
      const next = { ...r, outcome: "timeout" };
      delete next.body;
      return next;
    }) };
    saveCurrent(failed);
    kept.set("ozzie.rules.v1", JSON.stringify({ sundayLeads: [], checkInAfterSundaysInARow: 3, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }], kidsBackgroundChecks: true }));
    native.capture = () => failed;
    await close();
    const again = await start(PIXEL);
    expect(shown()).toContain("isn't a full picture");
    noCards();
    native.capture = () => c;
    await again.tab("Services");
    await again.press("Check Planning Center now");
    await again.tab("Today");
    showing("Watch these too");
  }, 120_000);

  it("does not advance past the service card while a newly watched service failed to read, and recovers with that service's kids team", async () => {
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    native.capture = id => id === YOUTH_NIGHT.id
      ? JSON.parse(JSON.stringify(nov22Capture()).replaceAll(TEAMS.nursery, "90222")) as SundayCapture : nov22Capture();
    const app = await start(PIXEL);
    await app.connect();
    showing("Watch these too");
    native.failedService = YOUTH_NIGHT.id;
    await app.press("Watch these too");
    await app.settle(8);
    expect(checkedPlans()).toContain(YOUTH_NIGHT.next.id);
    noCards();
    expect(answers().kids).toBeUndefined();
    native.failedService = null;
    await app.tab("Services");
    await app.press("Check Planning Center now");
    await app.tab("Today");
    showing("Yes, check these");
    expect(all(cards()[0]!).filter(n => n.tagName === "INPUT")).toHaveLength(2);
    // Even a formerly successful secondary capture cannot make the next failed read sufficient.
    native.failedService = YOUTH_NIGHT.id;
    await app.tab("Services");
    await app.press("Check Planning Center now");
    await app.tab("Today");
    noCards();
    expect(answers().kids).toBeUndefined();
    native.failedService = null;
    await app.tab("Services");
    await app.press("Check Planning Center now");
    await app.tab("Today");
    showing("Yes, check these");
    expect(all(cards()[0]!).filter(n => n.tagName === "INPUT")).toHaveLength(2);
  }, 120_000);

  it("does not present the old Finish setting up kids item beside the cards or after Not now", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    showing("Watch these too");
    expect(shown()).not.toContain("Mark the teams that serve with kids");
    await app.press("Not now");
    showing("Yes, check these");
    expect(shown()).not.toContain("Mark the teams that serve with kids");
    await app.press("Not now");
    showing("Tell me when something needs a decision");
    expect(shown()).not.toContain("Mark the teams that serve with kids");
  }, 120_000);
});

describe("review regressions: unfinished choices and native actions survive remounts", () => {
  it("remembers an unticked service after a check interrupts the card and restores focus", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT, YOUTH_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    showing("Watch these too");
    const { act } = await import("react");
    await act(async () => { app.props(choiceNamed("Youth Night")).onChange!({}); });
    expect(choiceNamed("Youth Night").checked).toBe(false);
    let release = () => {};
    native.hold = new Promise<void>(r => { release = r; });
    await app.tab("Services");
    await app.press("Check Planning Center now");
    await app.tab("Today");
    noCards();
    release();
    await app.settle(8);
    showing("Watch these too");
    expect(choiceNamed("Youth Night").checked).toBe(false);
    expect(dom.focused()?.textContent).toBe("Watch more services?");
    await app.press("Watch these too");
    expect(checkedPlans()).toContain(SUNDAY_MORNING.next.id);
    expect(checkedPlans()).not.toContain(YOUTH_NIGHT.next.id);
  }, 120_000);

  it("remembers an unticked kids team across navigation", async () => {
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    native.capture = id => id === YOUTH_NIGHT.id
      ? JSON.parse(JSON.stringify(nov22Capture()).replaceAll(TEAMS.nursery, "90222")) as SundayCapture : nov22Capture();
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Watch these too");
    showing("Yes, check these");
    const labels = all(cards()[0]!).filter(n => n.tagName === "LABEL");
    expect(labels).toHaveLength(2);
    const youth = byId(attr(labels[1], "for")!)!;
    const { act } = await import("react");
    await act(async () => { app.props(youth).onChange!({}); });
    await app.tab("Services");
    await app.tab("Today");
    showing("Yes, check these");
    expect(all(cards()[0]!).filter(n => n.tagName === "INPUT")[1]?.checked).toBe(false);
    await app.press("Yes, check these");
    expect(kidsTeams(JSON.parse(kept.get("ozzie.rules.v1")!))).toHaveLength(1);
  }, 120_000);

  it("qualifies duplicate kids team labels with their watched service names", async () => {
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    native.capture = id => id === YOUTH_NIGHT.id
      ? JSON.parse(JSON.stringify(nov22Capture()).replaceAll(TEAMS.nursery, "90222")) as SundayCapture : nov22Capture();
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Watch these too");
    showing("Yes, check these");
    expect(shown(cards()[0])).toContain("Nursery (Sunday Morning)");
    expect(shown(cards()[0])).toContain("Nursery (Youth Night)");
  }, 120_000);

  for (const permission of ["granted", "denied"] as const) {
    for (const pendingRefresh of [false, true]) {
      it(`settles on ${permission} from the foreground refresh rather than the older prompt result (refresh ${pendingRefresh ? "pending" : "finished"})`, async () => {
        native.pick = pickReply(SUNDAY_MORNING);
        const app = await start(PIXEL);
        await app.connect();
        await app.press("Not now");
        showing("Tell me when something needs a decision");
        let release = () => {};
        native.noticeHold = new Promise<void>(r => { release = r; });
        native.answerNotices = "prompt";
        await app.press("Tell me when something needs a decision");
        expect(answers().notices).toBeUndefined();
        native.notices = permission;
        let refresh = () => {};
        if (pendingRefresh) native.refreshHold = new Promise<void>(r => { refresh = r; });
        const { act } = await import("react");
        await act(async () => { for (const h of events.get("ozzie:focus-back") ?? []) h({ payload: null }); await tick(); });
        await app.settle(2);
        release();
        await app.settle(2);
        if (pendingRefresh) {
          expect(answers().notices).toBeUndefined();
          refresh();
          await app.settle(2);
        }
        expect(answers().notices).toBe("yes");
        showing("Send me the Mac link");
        expect(shown()).toContain(permission === "granted" ? "Notices are on." : "Notices from Ozzie are turned off in this phone's settings.");
        expect(shown()).not.toContain("didn't finish asking");
        if (permission === "denied") expect(app.button("Open Notifications settings")).toBeDefined();
      }, 120_000);
    }
  }

  it("keeps a notice request locked when Today returns before the native question finishes", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    showing("Tell me when something needs a decision");
    let release = () => {};
    native.noticeHold = new Promise<void>(r => { release = r; });
    await app.press("Tell me when something needs a decision");
    await app.tab("Services");
    await app.tab("Today");
    showing("Tell me when something needs a decision");
    expect(attr(app.button("Tell me when something needs a decision"), "disabled")).not.toBeNull();
    expect(commandCalls("ask_for_notices")).toHaveLength(1);
    release();
    await app.settle(4);
    showing("Send me the Mac link");
  }, 120_000);

  it("keeps a share sheet locked when Today returns before the native request finishes", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    native.notices = "granted";
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    showing("Send me the Mac link");
    let release = () => {};
    native.shareHold = new Promise<void>(r => { release = r; });
    const started = Date.now();
    await app.press("Send me the Mac link", 1);
    await app.tab("Services", 1);
    await app.tab("Today", 1);
    showing("Send me the Mac link");
    expect(attr(app.button("Send me the Mac link"), "disabled")).not.toBeNull();
    expect(attr(app.button("Tell a teammate about Ozzie"), "disabled")).not.toBeNull();
    await app.tab("More", 1);
    expect(attr(app.button("Send me the Mac link"), "disabled")).not.toBeNull();
    expect(attr(app.button("Tell a teammate about Ozzie"), "disabled")).not.toBeNull();
    await app.tab("Today", 1);
    expect(Date.now() - started).toBeLessThan(10_000); // Before shareNote's own timeout.
    expect(commandCalls("share_note")).toHaveLength(1);
    release();
    await app.settle(4);
    noCards();
  }, 120_000);

  it("an unchanged disconnected status poll does not unlock a pending More share sheet", async () => {
    const app = await start(PIXEL);
    native.status = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null };
    await app.press("Look around an example church");
    await app.tab("More");
    let release = () => {};
    native.shareHold = new Promise<void>(r => { release = r; });
    const started = Date.now();
    await app.press("Send me the Mac link", 1);
    const polls = commandCalls("connection_status").length;
    await app.tab("Today", 1);
    await app.tab("More", 1);
    await app.settle(3);
    expect(commandCalls("connection_status").length).toBeGreaterThan(polls);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(attr(app.button("Send me the Mac link"), "disabled")).not.toBeNull();
    expect(attr(app.button("Tell a teammate about Ozzie"), "disabled")).not.toBeNull();
    expect(commandCalls("share_note")).toHaveLength(1);
    release();
    await app.settle(2);
    expect(attr(app.button("Tell a teammate about Ozzie"), "disabled")).toBeNull();
  }, 120_000);

  it("disconnect abandons the old church's pending share result and its native-action lock", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    native.notices = "granted";
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    showing("Send me the Mac link");
    let release = () => {};
    native.shareHold = new Promise<void>(r => { release = r; });
    const started = Date.now();
    await app.press("Send me the Mac link", 1);
    await app.press("Not your church?", 1);
    await app.press("Disconnect and try again", 1);
    expect(answers()).toEqual({});
    expect(Date.now() - started).toBeLessThan(10_000);
    native.shareHold = null;
    release(); // The old native call answers after its church was forgotten, before its own timeout.
    await app.settle(1);
    expect(answers()).toEqual({});
    const other = { ...CHECKED, organization: "2002", in_use: { organization: "2002", client_id: "", name: "Fictional Hope Church" }, organization_name: "Fictional Hope Church" };
    await app.press("Open Planning Center");
    await app.allow(other);
    await app.settle(8);
    await app.press("Not now");
    showing("Send me the Mac link");
    expect(attr(app.button("Send me the Mac link"), "disabled")).toBeNull();
    expect(answers().share).toBeUndefined();
    showing("Send me the Mac link");
    await app.press("Send me the Mac link");
    expect(answers().share).toBe("yes");
    noCards();
  }, 120_000);


  it("clears the service confirmation after stopping a service from the Services page", async () => {
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Watch these too");
    showing("Yes, check these");
    const confirmation = () => all(page()).find(n => attr(n, "class") === "phone-card-status")?.textContent;
    expect(confirmation()).toBe("Now watching 1 more service.");
    await app.tab("Services");
    await app.press("Stop watching");
    await app.press("Yes, stop watching it");
    expect(JSON.parse(kept.get("ozzie.also-watched.v1")!).services).toEqual([]);
    await app.tab("Today");
    showing("Yes, check these");
    expect(confirmation()).toBeUndefined();
    expect(answers().services).toBe("yes");
  }, 120_000);

  it("clears the kids confirmation after unmarking a team in Church rules", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Yes, check these");
    showing("Tell me when something needs a decision");
    const confirmation = () => all(page()).find(n => attr(n, "class") === "phone-card-status")?.textContent;
    expect(confirmation()).toBe("1 kids team added to Church rules.");
    await app.tab("More");
    const row = app.moreRow("Church rules")!;
    const { act } = await import("react");
    await act(async () => { app.props(row).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    const checkbox = byId(`kids-${TEAMS.nursery}`)!;
    expect(checkbox.checked).toBe(true);
    await act(async () => { app.props(checkbox).onChange!({ target: { checked: false } }); await tick(); });
    await app.settle();
    expect(kidsTeams(JSON.parse(kept.get("ozzie.rules.v1")!))).toEqual([]);
    await app.tab("Today");
    showing("Tell me when something needs a decision");
    expect(confirmation()).toBeUndefined();
    expect(answers().kids).toBe("yes");
  }, 120_000);

  it("shows the added services confirmation while those services are being read", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT, YOUTH_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    showing("Watch these too");
    let release = () => {};
    native.hold = new Promise<void>(r => { release = r; });
    await app.press("Watch these too");
    expect(cards()).toHaveLength(0);
    expect(all(page()).find(n => attr(n, "class") === "phone-card-status")?.textContent).toBe("Now watching 2 more services.");
    release();
    await app.settle(8);
    showing("Yes, check these");
  }, 120_000);
});

describe("review regressions: no repeat picker once answered, retry a failed read", () => {
  it("offers a skippable explanation when the 20-service read limit leaves no other known upcoming plan", async () => {
    const unplanned = Array.from({ length: 19 }, (_, i) => ({ id: String(2000 + i), name: `Service ${i + 2}`, next: null, problem: null }));
    const unread = { id: "2020", name: "Service 21", next: null, problem: "not-read" };
    native.pick = { ...pickReply(SUNDAY_MORNING, ...unplanned, unread), more: true };
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Choose a service");
    await app.press("Sunday Morning");
    showing("Ozzie couldn't check every service for upcoming plans.");
    expect(app.button("Watch these too")).toBeUndefined();
    expect(commandCalls("pick_service")).toHaveLength(2);
    await app.press("Not now");
    expect(answers().services).toBe("not-now");
    showing("Yes, check these");
  }, 120_000);

  it.each(["America/Chicago", null])("refreshes an unanswered picker offer whose plan passed (picker zone %s)", async time_zone => {
    const youthSaturday = { ...YOUTH_NIGHT, next: SATURDAY_NIGHT.next };
    // Choose the Sunday service by hand, keeping Youth Night's Saturday offer unanswered.
    native.pick = { ...pickReply(SUNDAY_MORNING, youthSaturday), time_zone, more: true };
    const app = await start(PIXEL);
    await app.connect();
    native.pick = { ...pickReply(SUNDAY_MORNING, youthSaturday), time_zone };
    await app.press("Choose a service");
    await app.press("Sunday Morning");
    showing("Watch these too");
    expect(shown(cards()[0])).toContain("Youth Night · Saturday");
    const before = commandCalls("pick_service").length;
    // Saturday passed in the church's zone (known from the check even if the picker lacked it).
    native.pick = { ...pickReply(SUNDAY_MORNING, YOUTH_NIGHT), time_zone };
    vi.setSystemTime(new Date("2026-11-22T13:00:00Z"));
    await app.tab("Services");
    await app.press("Check Planning Center now");
    await app.tab("Today");
    showing("Watch these too");
    expect(shown(cards()[0])).toContain("Youth Night · Wednesday");
    expect(answers().services).toBeUndefined();
    expect(commandCalls("pick_service")).toHaveLength(before + 1);
  }, 120_000);

  it("refreshes an expired recovered offer despite earlier picker failures, with a new retry if the refresh fails", async () => {
    const unreadYouth = { ...YOUTH_NIGHT, next: null, problem: "unreadable" };
    const unreadSaturday = { ...SATURDAY_NIGHT, next: null, problem: "unreadable" };
    const partial = pickReply(SUNDAY_MORNING, unreadYouth, unreadSaturday);
    native.pick = partial;
    const app = await start(PIXEL);
    await app.connect();
    noCards();
    const checkAgain = async () => {
      await app.tab("Services");
      await app.press("Check Planning Center now");
      await app.tab("Today");
    };
    // The retry recovers Youth Night's upcoming plan but still cannot read the other service.
    native.pick = pickReply(SUNDAY_MORNING, { ...YOUTH_NIGHT, next: SATURDAY_NIGHT.next }, unreadSaturday);
    await checkAgain();
    showing("Watch these too");
    expect(shown(cards()[0])).toContain("Youth Night · Saturday");
    const before = commandCalls("pick_service").length;

    // The unanswered offer expires. Its refresh fails to read the extras, but deserves a new retry.
    native.pick = partial;
    vi.setSystemTime(new Date("2026-11-22T13:00:00Z"));
    await checkAgain();
    expect(commandCalls("pick_service")).toHaveLength(before + 1);
    noCards();
    expect(answers().services).toBeUndefined();

    // A successful read of the next plan must still be offered even if another service remains unread.
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT, unreadSaturday);
    await checkAgain();
    showing("Watch these too");
    expect(shown(cards()[0])).toContain("Youth Night · Wednesday");
    expect(commandCalls("pick_service")).toHaveLength(before + 2);
    expect(answers().services).toBeUndefined();
  }, 120_000);

  it("reuses the manual service picker list for the card rather than rereading or showing the first incomplete list", async () => {
    native.pick = { ...pickReply(SUNDAY_MORNING, SATURDAY_NIGHT), more: true };
    const app = await start(PIXEL);
    await app.connect();
    expect(checkedPlans()).toEqual([]);
    expect(commandCalls("pick_service")).toHaveLength(1);
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT, YOUTH_NIGHT);
    await app.press("Choose a service");
    await app.press("Sunday Morning");
    showing("Watch these too");
    expect(shown(cards()[0])).toContain("Youth Night");
    expect(commandCalls("pick_service")).toHaveLength(2);
  }, 120_000);

  it("does not keep reading the single-service list after completing the sequence and reopening", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    const app = await start(PIXEL);
    await app.connect();
    expect(commandCalls("pick_service")).toHaveLength(1);
    await app.press("Not now");
    await app.press("Not now");
    await app.press("Not now");
    noCards();
    saveCurrent();
    await close();
    const before = commandCalls("pick_service").length;
    await start(PIXEL);
    noCards();
    expect(commandCalls("pick_service")).toHaveLength(before);
  }, 120_000);


  it.each(["first-picker partial", "fallback partial", "unreachable"] as const)("offers a way past persistent %s service-list failures after a retry", async failure => {
    const partial = pickReply(SUNDAY_MORNING, { ...YOUTH_NIGHT, next: null, problem: "unreadable" });
    native.pick = failure === "first-picker partial" ? partial : pickReply(SUNDAY_MORNING);
    let again = await start(PIXEL);
    await again.connect();
    if (failure !== "first-picker partial") {
      saveCurrent();
      await close();
      kept.delete(KEY);
      native.pick = partial;
      if (failure === "unreachable") native.pickFails = 2;
      again = await start(PIXEL);
    }
    noCards();
    expect(answers().services).toBeUndefined();
    const before = commandCalls("pick_service").length;
    await again.tab("Services");
    await again.press("Check Planning Center now");
    await again.tab("Today");
    showing("Ozzie couldn't check every service for upcoming plans.");
    expect(again.button("Watch these too")).toBeUndefined();
    expect(commandCalls("pick_service")).toHaveLength(before + 1);
    await again.press("Not now");
    expect(answers().services).toBe("not-now");
    showing("Yes, check these");
    await again.press("Not now");
    showing("Tell me when something needs a decision");
    await again.press("Not now");
    showing("Send me the Mac link");
  }, 120_000);

  it("retries a failed fallback picker on the next successful check, using the returned services instead of skipping the offer", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    const app = await start(PIXEL);
    await app.connect();
    saveCurrent();
    await close();
    kept.delete(KEY); // A saved church created before the setup cards were available.
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    native.pickFails = 1;
    const again = await start(PIXEL);
    noCards();
    await again.tab("Services");
    await again.press("Check Planning Center now");
    await again.tab("Today");
    showing("Watch these too");
    expect(shown(cards()[0])).toContain("Youth Night");
  }, 120_000);
});

describe("round 2: truthful sharing", () => {
  it("More shares a generic recommendation even from the example church", async () => {
    const app = await start(PIXEL);
    await app.press("Look around an example church");
    await app.tab("More");
    await app.press("Tell a teammate about Ozzie");
    expect(commandCalls("share_note").map(c => c.args.text)).toEqual([
      "Take a look at Ozzie. It connects to your church management system, like Planning Center, and shows what needs a decision before each service: https://ozzie.church",
    ]);
    expect(commandCalls("check_sunday")).toHaveLength(0);
  }, 120_000);
});

describe("round 2: notification permission is shared", () => {
  it("keeps the notices choice available after a failed permission read, then recovers on foreground", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    native.notices = "unknown";
    const app = await start(PIXEL);
    await app.connect();
    showing("Yes, check these");
    await app.press("Not now");
    showing("Tell me when something needs a decision");
    expect(answers().notices).toBeUndefined();
    expect(commandCalls("ask_for_notices")).toHaveLength(0);
    native.notices = "prompt";
    const { act } = await import("react");
    await act(async () => { for (const h of events.get("ozzie:focus-back") ?? []) h({ payload: null }); await tick(); });
    await app.settle();
    showing("Tell me when something needs a decision");
    expect(answers().notices).toBeUndefined();
    await app.press("Not now");
    showing("Send me the Mac link");
    expect(answers().notices).toBe("not-now");
    expect(commandCalls("ask_for_notices")).toHaveLength(0);
  }, 120_000);

  it("can ask for notices from Keeping watch after putting off an unknown permission on Today", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    native.notices = "unknown";
    const app = await start(PIXEL);
    await app.connect();
    showing("Yes, check these");
    await app.press("Not now");
    showing("Tell me when something needs a decision");
    await app.press("Not now");
    showing("Send me the Mac link");
    expect(answers().notices).toBe("not-now");
    expect(commandCalls("ask_for_notices")).toHaveLength(0);
    await app.tab("More");
    const row = app.moreRow("Keeping watch")!;
    const { act } = await import("react");
    await act(async () => { app.props(row).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    expect(app.heading()).toBe("What Ozzie does on its own");
    const ask = app.button("Tell me when something needs a decision");
    expect(ask).toBeDefined();
    expect(attr(ask, "disabled")).toBeNull();
    expect(commandCalls("ask_for_notices")).toHaveLength(0);
    await app.press("Tell me when something needs a decision");
    expect(commandCalls("ask_for_notices")).toHaveLength(1);
    expect(app.button("Open Notifications settings")).toBeDefined();
    await app.tab("Today");
    showing("Send me the Mac link");
    expect(answers().notices).toBe("not-now");
  }, 120_000);

  it("waits for the latest permission read before showing the final share card", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    let firstRead = () => {};
    native.refreshHold = new Promise<void>(r => { firstRead = r; });
    const app = await start(PIXEL);
    await app.connect();
    showing("Yes, check these");
    await app.press("Not now");
    noCards();
    let nextRead = () => {};
    native.refreshHold = new Promise<void>(r => { nextRead = r; });
    const { act } = await import("react");
    const before = commandCalls("notices_state").length;
    await act(async () => { for (const h of events.get("ozzie:focus-back") ?? []) h({ payload: null }); await tick(); });
    await app.settle(2);
    expect(commandCalls("notices_state")).toHaveLength(before + 1);
    firstRead();
    await app.settle(2);
    noCards();
    nextRead();
    await app.settle(2);
    showing("Tell me when something needs a decision");
  }, 120_000);

  it("Keeping watch cannot ask again while Today's native question is still open", async () => {
    native.pick = pickReply(SUNDAY_MORNING);
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    showing("Tell me when something needs a decision");
    let release = () => {};
    native.noticeHold = new Promise<void>(r => { release = r; });
    await app.press("Tell me when something needs a decision");
    await app.tab("More");
    const row = app.moreRow("Keeping watch")!;
    const { act } = await import("react");
    await act(async () => { app.props(row).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle(2);
    expect(app.heading()).toBe("What Ozzie does on its own");
    const ask = app.button("Tell me when something needs a decision");
    expect(ask).toBeDefined();
    expect(attr(ask, "disabled")).not.toBeNull();
    await app.press("Tell me when something needs a decision");
    expect(commandCalls("ask_for_notices")).toHaveLength(1);
    release();
    await app.settle(2);
    await app.tab("Today");
    showing("Send me the Mac link");
  }, 120_000);
});

describe("round 2: a settled onboarding sequence", () => {
  it("does not reopen skipped kids when a later check finds Nursery during a permission refresh in the same visit", async () => {
    native.capture = () => JSON.parse(JSON.stringify(nov22Capture()).replaceAll("Nursery", "Helper")) as SundayCapture;
    native.pick = pickReply(SUNDAY_MORNING);
    const app = await start(PIXEL);
    await app.connect();
    showing("Tell me when something needs a decision");
    expect(answers()).toEqual({ services: "not-applicable", kids: "not-applicable" });

    let release = () => {};
    native.refreshHold = new Promise<void>(r => { release = r; });
    const { act } = await import("react");
    const before = commandCalls("notices_state").length;
    await act(async () => { for (const h of events.get("ozzie:focus-back") ?? []) h({ payload: null }); await tick(); });
    await app.settle(2);
    expect(commandCalls("notices_state")).toHaveLength(before + 1);
    noCards();

    native.capture = () => nov22Capture();
    await app.tab("Services");
    await app.press("Check Planning Center now");
    await app.tab("Today");
    noCards();
    release();
    await app.settle(2);
    showing("Tell me when something needs a decision");
    expect(answers()).toEqual({ services: "not-applicable", kids: "not-applicable" });
    await app.press("Not now");
    showing("Send me the Mac link");
  }, 120_000);

  it("remembers inapplicable kids and notices after advancing to sharing, even if a later plan or permission changes", async () => {
    const withoutKids = () => JSON.parse(JSON.stringify(nov22Capture()).replaceAll("Nursery", "Helper")) as SundayCapture;
    native.capture = withoutKids;
    native.pick = pickReply(SUNDAY_MORNING);
    native.notices = "granted";
    const app = await start(PIXEL);
    await app.connect();
    showing("Send me the Mac link");
    expect(answers()).toEqual({ services: "not-applicable", kids: "not-applicable", notices: "not-applicable" });
    await app.press("Not now");
    noCards();
    saveCurrent();
    await close();
    native.capture = () => nov22Capture();
    native.notices = "prompt";
    const again = await start(PIXEL);
    noCards();
    await again.tab("Services");
    await again.press("Check Planning Center now");
    await again.tab("Today");
    noCards();
    expect(answers()).toEqual({ services: "not-applicable", kids: "not-applicable", notices: "not-applicable", share: "not-now" });
  }, 120_000);
});

describe("round 2: notices confirmation belongs to the transition", () => {
  it("only confirms known permission while sharing is still unanswered, never after completion or a failed check", async () => {
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    await app.press("Not now");
    await app.press("Tell me when something needs a decision");
    showing("Send me the Mac link");
    expect(app.button("Open Notifications settings")).toBeDefined();
    // The shared visually-hidden announcer retains its last message; inspect only visible card statuses.
    const confirmation = () => all(page()).filter(n => String(attr(n, "class")).includes("phone-card-status")).map(n => n.textContent).join(" ");
    const { act } = await import("react");
    const refresh = async (permission: typeof native.notices) => {
      native.notices = permission;
      await act(async () => { for (const h of events.get("ozzie:focus-back") ?? []) h({ payload: null }); await tick(); });
      await app.settle();
    };
    await refresh("unknown");
    expect(app.button("Open Notifications settings")).toBeUndefined();
    expect(confirmation()).not.toContain("Notices from Ozzie are turned off");
    await refresh("granted");
    expect(confirmation()).toContain("Notices are on.");
    await refresh("denied");
    expect(app.button("Open Notifications settings")).toBeDefined();
    await app.press("Not now");
    expect(answers()).toEqual({ services: "not-now", kids: "not-now", notices: "yes", share: "not-now" });
    noCards();
    expect(app.button("Open Notifications settings")).toBeUndefined();
    await refresh("granted");
    expect(confirmation()).not.toContain("Notices are on.");
    await refresh("denied");
    native.checkFails = 1;
    await app.tab("Services");
    await app.press("Check Planning Center now");
    await app.tab("Today");
    noCards();
    expect(confirmation()).not.toContain("Notices from Ozzie are turned off");
    expect(app.button("Open Notifications settings")).toBeUndefined();
  }, 120_000);
});

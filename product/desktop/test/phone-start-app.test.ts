// Getting started on a phone, part 1 (owner decisions 2026-12-09, issue 76: "Getting started on a phone" 1, 4, 6, 7 and
// 8), the whole app on a fake native side: a phone never set up sees one welcome (the example church's card, three pages,
// "Connect Planning Center" under them, and no tabs), then "Ozzie reads your Planning Center", then Today, where the
// soonest service's first answer fills in, counts only, with the church named and "Not your church?" by it. No system
// question, no step counter, no result screen, no "Next", no AI screen, no plans or prices; More's "Setting up", Finish's
// "Choose a service" and the hourly look all come back to Today's own read of the soonest service (review of bfa50888).
// A phone set up before, or by an earlier build, never sees the welcome. The Mac's first run is walked too, and is as it
// was. Fictional data only; nothing native runs.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { withFictionalOperationsOff } from "../../../core/src/fictional-operations.js";
import { NOTHING_PLANNED, pickReply, planNext, SATURDAY_NIGHT, SUNDAY_MORNING, YOUTH_NIGHT } from "./onboarding-fakes.js";

const ORG = "1001";
const native = vi.hoisted(() => ({
  status: null as Record<string, unknown> | null, keychain: null as Record<string, unknown> | null,
  recordings: [] as { organization: string; plan_id: string; completed_at: string; path_id: string }[], saved: new Map<string, unknown>(),
  sent: [] as { command: string; args: Record<string, unknown> }[], phone: false,
  /** `pick_service`'s answer (onboarding-fakes.ts pickReply); null: it never answers. */
  pick: null as unknown,
  /** How many of the next `pick_service` calls fail, as Planning Center out of reach does. */
  pickFails: 0,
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
      case "disconnect_planning_center": native.status = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null }; return native.status;
      case "pick_service": if (native.pickFails > 0) { native.pickFails--; throw "network: unreachable"; } return native.pick ?? new Promise(() => {});
      case "list_service_types": return { items: [{ id: "1500", name: "Sunday Morning" }], more: false };
      case "list_upcoming_plans": return { items: [{ id: "92902197", title: null, series_title: null, dates: "November 22, 2026", sort_date: "2026-11-22T09:00:00Z" }], more: false };
      case "dev_defaults": return { clientId: "", organization: "", serviceTypeId: "", planId: "", autopilot: false };
      case "list_sunday_recordings": return native.recordings.filter(r => r.organization === args.organization);
      case "load_sunday_recording": { const c = native.saved.get(String(args.pathId)); if (!c) throw { recording: "not-found" }; return c; }
      case "check_sunday": {
        // Of the church connected when it was asked, as native reads it.
        const organization = native.status?.organization ? { organization: String(native.status.organization) } : {};
        if (native.hold) await native.hold;
        if (native.checkFails > 0) { native.checkFails--; throw "network: unreachable"; }
        return { ...withFictionalOperationsOff(nov22Capture()), ...organization, plan_id: String(args.planId), completed_at: new Date().toISOString() };
      }
      case "next_plan": return native.next === undefined ? new Promise(() => {}) : native.next;
      case "background_info": return { fastSchedule: false, probe: false, tickMs: 30_000 };
      case "update_status": return native.phone ? { current: "0.17.2", automatic: false, lastCheckedMs: null, phase: "idle", available: null, problem: null, place: "not-an-app", autopilot: false, probe: false } : null;
      case "phone_on_screen": return true;
      case "notification_permission": return "unknown";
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
/** Every write of the watched plan's day by the app that doesn't say which service it is of: none, however it is chosen. */
const unsaid: string[] = [];
/** What version 0.18.1 kept, given the church it is of and nothing else. */
const onlyPlaced = (had: string | null, now: string) => { const { organization, ...rest } = JSON.parse(now) as Record<string, unknown>; return Boolean(organization) && JSON.stringify(rest) === had; };
const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { const had = kept.get(k) ?? null; kept.set(k, String(v)); if (k === "ozzie.watched-day.v1" && !(JSON.parse(v) as { serviceTypeId?: string }).serviceTypeId && !onlyPlaced(had, v)) unsaid.push(v); },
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
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
/** The fictional church's people: none is ever in the welcome, the sheet or the progress lines. */
const NAMES = Object.values(nov22Capture().names);
/** Plans and prices (getting started 6): none anywhere in this flow on a phone. */
const PRICES = /\$\s?\d|\bprices?\b|\bpricing\b|\bper (?:month|year)\b|\bsubscri|\bfree trial\b|\bpaid\b|Ozzie's AI|\bplans? and prices\b|\bupgrade\b/iu;
const WELCOME_TITLES = ["Ozzie helps you get ready for Sunday", "What Ozzie does, and never does", "What happens next"];

let unmount: (() => Promise<void>) | null = null;
beforeEach(() => {
  vi.resetModules();
  // Just before the fictional church's Sunday, as the other phone walks are.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-11-20T15:05:00Z"));
  kept.clear(); native.saved.clear(); native.sent = []; native.status = null; native.keychain = null; native.recordings = [];
  native.pick = null; native.pickFails = 0; native.hold = null; native.checkFails = 0; native.next = undefined; events.clear(); back.handler = null;
});
afterEach(async () => {
  await unmount?.(); unmount = null; vi.useRealTimers(); expect(unsaid.splice(0)).toEqual([]);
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
  const press = async (label: string) => {
    const b = button(label);
    expect(b, `a button "${label}"`).toBeDefined();
    await act(async () => { dom.press(b as never); await tick(); });
    await settle();
  };
  /** Allow, in Planning Center: native's status is the church, connected, and the page's next poll reads it. */
  const allow = async () => { native.status = { ...CHECKED }; native.keychain = { ...CHECKED }; await settle(8); };
  /** Native says how the read is going: a stage started or done, with a count only. */
  const progress = async (stage: string, state: "start" | "done", count: number | null = null) => {
    const { act } = await import("react");
    await act(async () => { for (const h of events.get("ozzie:check-progress") ?? []) h({ payload: { stage, state, count } }); await tick(); });
  };
  // The page's own heading (the welcome's is for screen readers only, and named so).
  const heading = () => all(page()).find(n => n.tagName === "H1" && attr(n, "class") !== "sr-only")?.textContent ?? "";
  const dialog = () => all(page()).find(n => attr(n, "role") === "dialog");
  /** A phone tab, pressed. */
  const tab = async (name: string) => {
    const t = all(page()).find(n => n.tagName === "A" && String(attr(n, "class")).includes("phone-tab") && n.textContent.includes(name));
    expect(t, `the ${name} tab`).toBeDefined();
    await act(async () => { props(t).onClick!({ preventDefault() {} }); await tick(); });
    await settle();
  };
  /** A row of More's list, by its words. */
  const moreRow = (label: string) => all(page()).find(n => n.tagName === "A" && String(attr(n, "class")).includes("phone-list-row") && n.textContent.includes(label));
  /** Welcome › Connect Planning Center › Open Planning Center › Allow. */
  const connect = async () => { await press("Connect Planning Center"); await press("Open Planning Center"); await allow(); };
  /** An hour and a minute on: App's look is due again. */
  const anHourOn = async () => { vi.setSystemTime(Date.now() + 61 * 60_000); await settle(8); };
  return { settle, props, button, press, allow, progress, heading, dialog, tab, moreRow, connect, anHourOn };
}

/** The plans read, in order. */
const checks = () => native.sent.filter(c => c.command === "check_sunday").map(c => c.args.planId);
/** Today's card saying the service hasn't been checked yet, if any. */
const needsYouText = () => { const n = all(page()).find(x => String(attr(x, "class")).includes("today-attention")); return n ? shown(n) : ""; };
/** The bottom tabs, if drawn. */
const tabsBar = () => all(page()).find(n => n.tagName === "NAV" && String(attr(n, "class")).includes("phone-tabs"));
/** The Mac's service step and result screen: none of it on a phone. */
const MAC_STEP = ["Step 3 of 3", "Which service should Ozzie watch?", "Open Services", "Next: choose how Ozzie uses AI"];
/** What a phone's Today says while nothing is planned, once (proposed: review of bfa50888, M2). */
const PHONE_PICK = "If more than one service has a plan, Ozzie starts with the one that comes soonest.";

/**
 * Who What happened says started the last check, and how it ended (core schedule.ts `startManual` and `finishRun`;
 * proactive-page.tsx `lastCheckWhy`: by "person" is "started by you", by "ozzie" is "an extra check by Ozzie").
 */
const lastRun = () => (JSON.parse(kept.get("ozzie.proactive.schedule.v1") ?? "null") as { last_run?: { trigger: string; by?: string; outcome: string } } | null)?.last_run;
/** How the task ledger keeps each check's start, newest first (ledger-triggers.ts). */
const ledgerStarts = () => (JSON.parse(kept.get("ozzie.ledger.checks.v1") ?? "[]") as [string, string | null][]).map(e => e[1]);
/** What happened's own list (proactive.ts `add`): each entry's kind and trigger. */
const history = () => ((JSON.parse(kept.get("ozzie.proactive.history.v1") ?? "null") as { entries?: { kind: string; trigger?: string }[] } | null)?.entries ?? [])
  .map(e => ({ kind: e.kind, trigger: e.trigger }));
/**
 * A check an hour ago, the next one due an hour from it (core schedule.ts): Ozzie opened again within the hour has no
 * check of its own as it opens (`phoneLaunchSchedule`), so only Today's first answer reads.
 */
const checkedAnHourAgo = () => kept.set("ozzie.proactive.schedule.v1", JSON.stringify({ version: 1, paused: false, next_run_at: "2026-11-20T16:00:00.000Z",
  next_trigger: "scheduled", waiting_since: null, running: null, failures: 0, held: null,
  last_run: { trigger: "scheduled", started_at: "2026-11-20T15:00:00.000Z", finished_at: "2026-11-20T15:00:30.000Z", outcome: "ok" } }));
/** The person's own check, as recorded. */
const BY_PERSON = { trigger: "manual", by: "person", outcome: "ok" };
/** Ozzie's own extra check, as recorded (the Mac's look records its read the same way: App.tsx `checkNow("automatic")`). */
const BY_OZZIE = { trigger: "manual", by: "ozzie", outcome: "ok" };

/** A phone never set up: nothing kept, no saved sign-in, no saved check. */
const neverSetUp = () => { native.recordings = []; native.keychain = null; };

describe("a phone never set up: one welcome (getting started 1)", () => {
  for (const [device, nav] of [["an Android phone", PIXEL], ["an iPhone", IPHONE]] as const) {
    it(`on ${device}: the example's card on top, three pages as a list, Connect Planning Center under them, and no system question`, async () => {
      neverSetUp();
      const app = await start(nav);
      const t = shown();
      expect(t).not.toContain("What does your church use?");
      // No other system is offered: the one button naming them says to use Ozzie for Mac (issue 142).
      expect(all(page()).filter(n => n.tagName === "BUTTON" && /B1|Breeze|Genesis/u.test(n.textContent)).map(n => n.textContent)).toEqual(["B1 Church, Breeze or Genesis? Use Ozzie for Mac for now"]);
      // The example's card, labelled as the example band is.
      expect(byId("phone-start-card-a")?.textContent).toBeTruthy();
      expect(t).toContain("Example church, not real.");
      // Three pages, in order, as one list a screen reader reads from top to bottom; each title says its place.
      const list = all(page()).find(n => n.tagName === "OL" && String(attr(n, "class")).includes("phone-start-pages"));
      expect(list, "the pages' list").toBeDefined();
      const pages = list!.childNodes.filter(n => n.tagName === "LI");
      expect(pages.map(p => all(p).find(n => n.tagName === "H2")?.textContent)).toEqual(WELCOME_TITLES.map((title, i) => `${i + 1} of 3: ${title}`));
      // The dots are drawn only.
      const dots = all(page()).find(n => String(attr(n, "class")).includes("phone-start-dots"));
      expect(attr(dots, "aria-hidden")).toBe("true");
      // The keyboard and the screen reader start on the first page's title.
      expect((dom.focused() as unknown as El | null)?.textContent).toBe(`1 of 3: ${WELCOME_TITLES[0]}`);
      // The pages say what the Mac's three screens say, in Planning Center's words, without the AI step (getting started 7).
      expect(t).toContain("Each week Ozzie reads your church's Planning Center and tells you what needs you before your next service");
      expect(t).toContain("People decide and people go.");
      // Planning Center's page opens in a sheet over Ozzie, or in the browser where there is none (2026-12-10).
      expect(t).toContain("Sign in on Planning Center's own sign-in page, then choose Allow.");
      expect(t).not.toContain("in your browser");
      expect(t).toContain("See your next service: who's confirmed and what's still open.");
      expect(t).toContain("It takes a few minutes.");
      expect(t).not.toContain("Choose whether Ozzie uses AI");
      expect(t).not.toContain("which can't be set up on this phone yet");
      // One way on, pinned under the pages, and the example; no Next or Get started.
      expect(app.button("Connect Planning Center")).toBeDefined();
      expect(app.button("Look around an example church")).toBeDefined();
      for (const gone of ["Next", "Get started", "See an example church first", "Use a different system"]) expect(app.button(gone), gone).toBeUndefined();
      // Nothing about plans or prices, and no one's name.
      expect(t).not.toMatch(PRICES);
      for (const name of NAMES) expect(t, name).not.toContain(name);
      // Nothing was read or sent to start it.
      expect(native.sent.map(c => c.command)).not.toContain("connect_planning_center_app");
      expect(native.sent.map(c => c.command)).not.toContain("check_sunday");
    }, 120_000);
  }

  it("its card is the example's Today card, word for word, and opening the example lands on that Today", async () => {
    neverSetUp();
    const app = await start(PIXEL);
    const card = byId("phone-start-card-a")?.textContent;
    // The example church's Sunday, November 22, with its operations: 3 open decisions, in Today's own words.
    expect(card).toBe("Not yet. Sunday has 3 things to decide.");
    await app.press("Look around an example church");
    expect(app.heading()).toBe("Today");
    expect(shown()).toContain("Example church, not real.");
    expect(byId("phone-answer-text")?.textContent).toBe(card);
    // Tapping the card itself opens it too (its target is for a finger; the button above is the one a screen reader uses).
    await app.press("Leave the example");
    const open = all(page()).find(n => n.tagName === "BUTTON" && String(attr(n, "class")).includes("phone-start-card-open"));
    expect(open, "the card's own target").toBeDefined();
    expect(attr(open, "aria-hidden")).toBe("true");
    expect(attr(open, "tabindex")).toBe("-1");
    const { act } = await import("react");
    await act(async () => { dom.press(open as never); await tick(); });
    await app.settle();
    expect(app.heading()).toBe("Today");
    expect(byId("phone-answer-text")?.textContent).toBe(card);
  }, 120_000);
});

describe("\"Ozzie reads your Planning Center\", then Today (getting started 8)", () => {
  it("the sheet says what Ozzie reads; Not now goes back to the welcome; Open Planning Center starts the sign-in", async () => {
    neverSetUp();
    const app = await start(PIXEL);
    await app.press("Connect Planning Center");
    const sheet = app.dialog();
    expect(sheet, "the sheet").toBeDefined();
    const t = shown(sheet!);
    expect(t).toContain("Ozzie reads your Planning Center");
    expect(t).toContain("Your password stays with Planning Center. Ozzie never sees it, and you can disconnect any time.");
    expect(t).toContain("Planning Center's page may say Ozzie could also make changes. That's how Planning Center words every connection.");
    expect(t).toContain("What will Ozzie read?");
    expect(t).not.toMatch(PRICES);
    expect((dom.focused() as unknown as El | null)?.textContent).toBe("Ozzie reads your Planning Center");
    await app.press("Not now");
    expect(app.dialog()).toBeUndefined();
    expect(shown()).toContain(WELCOME_TITLES[0]);
    expect(native.sent.map(c => c.command)).not.toContain("connect_planning_center_app");
    await app.press("Connect Planning Center");
    await app.press("Open Planning Center");
    expect(native.sent.map(c => c.command)).toContain("connect_planning_center_app");
    expect(shown()).toContain("Waiting for you to choose Allow in Planning Center");
    // No step counter on a phone, whose getting started has no counted steps (review of bfa50888, L1).
    expect(shown()).not.toMatch(/Step \d of \d/u);
    // Cancel while waiting: back to the welcome and its sheet, saying nothing was connected.
    await app.press("Cancel");
    expect(shown(app.dialog()!)).toContain("Nothing was connected.");
    expect(shown()).toContain(WELCOME_TITLES[0]);
  }, 120_000);

  it("after Allow: Today names the church with Not your church?, reads the soonest service with counts only, then shows Today's own answer; no result screen, Next or AI screen", async () => {
    neverSetUp();
    // Two services, the soonest listed second: Ozzie reads Saturday Night's without asking first (getting started 4).
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    let release = () => {};
    native.hold = new Promise<void>(r => { release = r; });
    const app = await start(PIXEL);
    await app.press("Connect Planning Center");
    await app.press("Open Planning Center");
    await app.allow();
    expect(app.heading()).toBe("Today");
    expect(shown()).not.toContain("Which service should Ozzie watch?");
    // The church, named over the answer, with a quiet way out.
    const sub = all(page()).find(n => String(attr(n, "class")).includes("phone-sub"));
    expect(sub?.textContent).toContain("Fictional Grace Church");
    expect(app.button("Not your church?")).toBeDefined();
    // Reading: the soonest service's plan, watched as Settings keep it.
    const read = native.sent.filter(c => c.command === "check_sunday");
    expect(read.map(c => c.args.planId)).toEqual([SATURDAY_NIGHT.next.id]);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ serviceTypeId: SATURDAY_NIGHT.id, planId: SATURDAY_NIGHT.next.id });
    await app.progress("plan", "done", 1);
    await app.progress("teams", "done", 12);
    await app.progress("people", "start", 41);
    const reading = shown(all(page()).find(n => String(attr(n, "class")).includes("phone-first"))!);
    expect(reading).toContain("Read 12 teams and their roles.");
    expect(reading).toContain("Checking who said yes: 41 people scheduled so far…");
    // A phone pauses Ozzie once it is left, so it never says the read keeps going in the background (getting started 6).
    expect(reading).toContain("This can take a minute or two. Keep Ozzie open until this finishes.");
    expect(shown()).not.toContain("Ozzie keeps going in the background");
    // The card saying the service hasn't been checked yet is left out while its answer fills in.
    const needsYou = all(page()).find(n => String(attr(n, "class")).includes("today-attention"));
    expect(needsYou ? shown(needsYou) : "").not.toContain("hasn't been checked yet");
    for (const name of NAMES) expect(reading, name).not.toContain(name);
    // The answer: Today's own card, in place, with nothing to press to go on.
    release();
    await app.settle(8);
    // The fictional church's Sunday, November 22, as the fake check reads every plan: its 2 open decisions (the Mac's
    // walk below shows the same check as "2 things need a decision for Sunday, November 22."), in Today's own words.
    expect(byId("phone-answer-text")?.textContent).toBe("Not yet. Sunday has 2 things to decide.");
    // Connecting is the person's own: What happened says "started by you" (review round 2, M1).
    expect(lastRun()).toMatchObject(BY_PERSON);
    expect(ledgerStarts()[0]).toBe("manual");
    expect(all(page()).some(n => String(attr(n, "class")).includes("phone-first"))).toBe(false);
    expect(app.heading()).toBe("Today");
    for (const gone of ["Next", "Next: choose how Ozzie uses AI", "Continue without AI"]) expect(app.button(gone), gone).toBeUndefined();
    expect(shown()).not.toContain("AI can't be set up on this phone yet");
    expect(shown()).not.toMatch(PRICES);
    expect(app.button("Not your church?")).toBeDefined();
    // Leaving Today ends the first answer's own line.
    const services = all(page()).find(n => n.tagName === "A" && String(attr(n, "class")).includes("phone-tab") && n.textContent.includes("Services"));
    await (await import("react")).act(async () => { app.props(services).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    const today = all(page()).find(n => n.tagName === "A" && String(attr(n, "class")).includes("phone-tab") && n.textContent.includes("Today"));
    await (await import("react")).act(async () => { app.props(today).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    expect(app.button("Not your church?")).toBeUndefined();
  }, 120_000);

  it("Not your church? opens the Disconnect sheet; Disconnect and try again signs out and goes back to connecting", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING);
    native.hold = new Promise<void>(() => {});
    const app = await start(PIXEL);
    await app.press("Connect Planning Center");
    await app.press("Open Planning Center");
    await app.allow();
    await app.press("Not your church?");
    expect(shown(app.dialog()!)).toContain("Disconnect Fictional Grace Church?");
    await app.press("Keep Fictional Grace Church");
    expect(app.dialog()).toBeUndefined();
    await app.press("Not your church?");
    await app.press("Disconnect and try again");
    expect(native.sent.map(c => c.command)).toContain("disconnect_planning_center");
    expect(app.button("Open Planning Center")).toBeDefined();
    expect(shown()).toContain("Ozzie reads your Planning Center");
  }, 120_000);

  it("a problem finding the services says its fixed sentence in the answer's place, with Try again", async () => {
    neverSetUp();
    native.pick = { services: [], time_zone: "America/Chicago", more: false };
    const app = await start(PIXEL);
    await app.press("Connect Planning Center");
    await app.press("Open Planning Center");
    await app.allow();
    expect(app.heading()).toBe("Today");
    expect(shown()).toContain("Planning Center shows no services this account can see.");
    expect(app.button("Try again")).toBeDefined();
  }, 120_000);
});

describe("on a phone, the Mac's service step never comes back, and the look reads the soonest (review of bfa50888)", () => {
  it("no tabs under the welcome, the sheet or the wait; Back leaves Ozzie from the welcome and closes the sheet; the tabs come with Today (S3)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING);
    native.hold = new Promise<void>(() => {});
    const app = await start(PIXEL);
    const shell = () => String(attr(all(page()).find(n => String(attr(n, "class")).includes("phone-shell")), "class"));
    expect(tabsBar()).toBeUndefined();
    expect(shell()).toContain("phone-bare");
    // Nothing to close and Today is home: Android's own Back, which leaves Ozzie, as it did with the tabs.
    expect(back.handler).toBeNull();
    await app.press("Connect Planning Center");
    expect(tabsBar()).toBeUndefined();
    expect(back.handler, "Back, while the sheet is open").not.toBeNull();
    const { act } = await import("react");
    await act(async () => { back.handler!(); await tick(); });
    await app.settle();
    expect(app.dialog()).toBeUndefined();
    expect(shown()).toContain(WELCOME_TITLES[0]);
    await app.press("Connect Planning Center");
    await app.press("Open Planning Center");
    expect(shown()).toContain("Waiting for you to choose Allow in Planning Center");
    expect(tabsBar()).toBeUndefined();
    await app.allow();
    expect(app.heading()).toBe("Today");
    expect(tabsBar(), "the tabs, on Today").toBeDefined();
    expect(shell()).not.toContain("phone-bare");
  }, 120_000);

  it("More during the first read has no Setting up; the read goes on, and Today still shows it (M1)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.hold = new Promise<void>(() => {});
    const app = await start(PIXEL);
    await app.connect();
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
    await app.tab("More");
    expect(app.moreRow("Settings"), "More's list").toBeDefined();
    expect(app.moreRow("Setting up")).toBeUndefined();
    for (const w of MAC_STEP) expect(shown(), w).not.toContain(w);
    await app.tab("Today");
    expect(all(page()).some(n => String(attr(n, "class")).includes("phone-first"))).toBe(true);
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
  }, 120_000);

  it("a problem finding the services, then Not now: Not your church? stays, and More's Setting up reads the soonest on Today, with no Mac step (M1, L2)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.pickFails = 1;
    const app = await start(PIXEL);
    await app.connect();
    expect(shown()).toContain("Try again");
    await app.press("Not now");
    expect(checks()).toEqual([]);
    expect(app.button("Not your church?"), "Not your church?, connected with no first answer yet").toBeDefined();
    await app.tab("More");
    expect(app.moreRow("Setting up"), "Setting up, with no first answer yet").toBeDefined();
    const { act } = await import("react");
    await act(async () => { app.props(app.moreRow("Setting up")).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle(8);
    expect(app.heading()).toBe("Today");
    for (const w of MAC_STEP) expect(shown(), w).not.toContain(w);
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
    expect(lastRun(), "Setting up, the person's own check").toMatchObject(BY_PERSON);
  }, 120_000);

  it("a problem finding the services, then Not now: Finish says no service is checked yet, and Check Planning Center now reads the soonest on Today, with no Mac step (M1)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.pickFails = 1;
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    // No choice promised: on a phone, the button reads the soonest (proposed words; existing button).
    expect(shown()).toContain("Ozzie hasn't checked a service yet");
    expect(shown()).toContain("It starts with whichever service has the soonest plan in Planning Center.");
    expect(shown()).not.toContain("Choose which service Ozzie watches");
    expect(app.button("Choose a service")).toBeUndefined();
    await app.press("Check Planning Center now");
    expect(app.heading()).toBe("Today");
    for (const w of MAC_STEP) expect(shown(), w).not.toContain(w);
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
    expect(shown()).not.toContain("Ozzie hasn't checked a service yet");
    expect(lastRun(), "Check Planning Center now, the person's own check").toMatchObject(BY_PERSON);
  }, 120_000);

  it("a problem finding the services, then Not now: Check my setup's Choose a service lists the services, never picking one; the one chosen is the person's, read on Today (review round 4)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.pickFails = 1;
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    expect(checks()).toEqual([]);
    await app.tab("More");
    const { act } = await import("react");
    await act(async () => { app.props(app.moreRow("Settings")).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    await app.press("Check my setup");
    expect(shown()).toContain("No service chosen");
    // Kept as a service Ozzie picked itself (as if from before): the one the person chooses here is theirs.
    kept.set("ozzie.phone.picked-service.v1", SATURDAY_NIGHT.id);
    await app.press("Choose a service");
    // Choosing on purpose: a choice, not the soonest read for the person.
    expect(shown()).toContain("Which service should Ozzie watch?");
    expect(shown()).not.toMatch(/Step \d of \d/u);
    expect(app.button("Saturday Night"), "Saturday Night, to choose").toBeDefined();
    expect(app.button("Sunday Morning"), "Sunday Morning, to choose").toBeDefined();
    expect(checks(), "nothing read before a choice").toEqual([]);
    expect(JSON.parse(kept.get("ozzie.settings.v1") ?? "{}").planId ?? "", "no plan chosen for the person").toBe("");
    await app.press("Sunday Morning");
    expect(app.heading()).toBe("Today");
    for (const w of MAC_STEP) expect(shown(), w).not.toContain(w);
    expect(checks()).toEqual([SUNDAY_MORNING.next.id]);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
    expect(lastRun(), "the person's own check").toMatchObject(BY_PERSON);
    expect(kept.get("ozzie.phone.picked-service.v1"), "the person's choice, no longer Ozzie's pick").toBeUndefined();
  }, 120_000);

  it("past the first 20 services, where the soonest can't be known: Finish asks to choose, and the list chosen from has no step counter; the one chosen is read on Today", async () => {
    neverSetUp();
    native.pick = { ...pickReply(SUNDAY_MORNING, SATURDAY_NIGHT), more: true };
    const app = await start(PIXEL);
    await app.connect();
    expect(checks()).toEqual([]);
    // Here the choice is real: the Finish item's words are as they were.
    expect(shown()).toContain("Choose which service Ozzie watches");
    expect(shown()).not.toContain("Ozzie hasn't checked a service yet");
    await app.press("Choose a service");
    expect(shown()).toContain("Which service should Ozzie watch?");
    expect(shown()).not.toMatch(/Step \d of \d/u);
    // Kept as a service Ozzie picked itself (as if from before): the one the person chooses here is theirs (review round 3).
    kept.set("ozzie.phone.picked-service.v1", SATURDAY_NIGHT.id);
    await app.press("Sunday Morning");
    expect(kept.get("ozzie.phone.picked-service.v1"), "the person's choice, no longer Ozzie's pick").toBeUndefined();
    expect(app.heading()).toBe("Today");
    for (const w of MAC_STEP) expect(shown(), w).not.toContain(w);
    expect(checks()).toEqual([SUNDAY_MORNING.next.id]);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
  }, 120_000);

  it("a problem finding the services, then Not now: the hourly look reads the soonest, never asks; a look that can't reach Planning Center says nothing (M2)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.pickFails = 2;
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    // An hour on, Planning Center still out of reach: the look, as on a Mac, says nothing.
    await app.anHourOn();
    expect(native.pickFails).toBe(0);
    expect(app.button("Try again")).toBeUndefined();
    expect(checks()).toEqual([]);
    // Another hour: it reads the soonest service, without asking which.
    await app.anHourOn();
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
    // Nobody pressed anything: What happened says "an extra check by Ozzie", as for the Mac's look (review round 2, M1).
    expect(lastRun(), "the look's read, Ozzie's own").toMatchObject(BY_OZZIE);
    expect(ledgerStarts()[0]).toBe("automatic");
    expect(shown()).not.toContain("Choose which service Ozzie watches");
    expect(shown()).not.toContain("Which service should Ozzie watch?");
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ serviceTypeId: SATURDAY_NIGHT.id, planId: SATURDAY_NIGHT.next.id });
  }, 120_000);

  it("nothing planned: Today says a phone starts with the soonest, Not your church? stays, and once plans are made the look reads the soonest (M2, L2)", async () => {
    neverSetUp();
    native.pick = pickReply(NOTHING_PLANNED);
    const app = await start(PIXEL);
    await app.connect();
    expect(app.heading()).toBe("Today");
    expect(checks()).toEqual([]);
    expect(shown()).toContain(PHONE_PICK);
    expect(shown()).not.toContain("it asks you on Today");
    expect(app.button("Not your church?"), "Not your church?, with nothing planned").toBeDefined();
    // Plans are made in two services. While the look asks Planning Center, Today stays as it was, as on a Mac.
    let answer: (pick: unknown) => void = () => {};
    native.pick = new Promise(r => { answer = r; });
    await app.anHourOn();
    expect(native.sent.filter(c => c.command === "pick_service").length, "the look asked again").toBeGreaterThan(1);
    expect(shown()).not.toContain("Reading the services your church has planned.");
    expect(all(page()).some(n => String(attr(n, "class")).includes("phone-first"))).toBe(false);
    expect(shown()).toContain(PHONE_PICK);
    // Its answer: the soonest is read, never asking which.
    answer(pickReply(SUNDAY_MORNING, SATURDAY_NIGHT));
    await app.settle(8);
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
    expect(shown()).not.toContain("Choose which service Ozzie watches");
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
    expect(lastRun(), "the look's read, Ozzie's own").toMatchObject(BY_OZZIE);
  }, 120_000);

  it("opened again during its first read (the plan kept, no answer yet): Today reads it again, with no Mac step (M1)", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: SATURDAY_NIGHT.id, planId: SATURDAY_NIGHT.next.id }));
    native.keychain = { ...CHECKED };
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    let release = () => {};
    native.hold = new Promise<void>(r => { release = r; });
    const app = await start(PIXEL);
    expect(app.heading()).toBe("Today");
    for (const w of [...MAC_STEP, "Example church, not real."]) expect(shown(), w).not.toContain(w);
    expect(all(page()).some(n => String(attr(n, "class")).includes("phone-first")), "the first answer, filling in").toBe(true);
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
    expect(app.button("Not your church?")).toBeDefined();
    release();
    await app.settle(8);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
    // Nobody pressed anything: Today's read joined the check Ozzie makes as it opens, recorded as that (review round 2, M1).
    expect(lastRun(), "Ozzie's check as it opened").toMatchObject({ trigger: "launch", outcome: "ok" });
    expect(lastRun()?.by).toBeUndefined();
    expect(ledgerStarts()[0]).toBe("automatic");
  }, 120_000);

  it("opened again within the hour of a check, with no first answer yet: Today's own read is Ozzie's, never the person's (M1)", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: SATURDAY_NIGHT.id, planId: SATURDAY_NIGHT.next.id }));
    checkedAnHourAgo();
    native.keychain = { ...CHECKED };
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    const app = await start(PIXEL);
    await app.settle(8);
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
    expect(lastRun(), "the read as Ozzie opened, Ozzie's own").toMatchObject(BY_OZZIE);
    expect(ledgerStarts()[0]).toBe("automatic");
  }, 120_000);

  it("Not your church? during the read, then another church: its own plan is read, not the first church's check still under way (L3)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING);
    let releaseFirst = () => {};
    native.hold = new Promise<void>(r => { releaseFirst = r; });
    const app = await start(PIXEL);
    await app.connect();
    expect(checks()).toEqual([SUNDAY_MORNING.next.id]);
    await app.press("Not your church?");
    await app.press("Disconnect and try again");
    // The other church, with its own service.
    native.pick = pickReply(YOUTH_NIGHT);
    await app.press("Open Planning Center");
    const OTHER = { ...CHECKED, organization: "2002", in_use: { organization: "2002", client_id: "", name: "Fictional Hope Church" }, organization_name: "Fictional Hope Church" };
    native.status = { ...OTHER }; native.keychain = { ...OTHER };
    await app.settle(8);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ organization: "2002", serviceTypeId: YOUTH_NIGHT.id, planId: YOUTH_NIGHT.next.id });
    // The first church's check finishes now: it isn't this church's, so this church's plan is read.
    releaseFirst();
    await app.settle(8);
    expect(checks()).toEqual([SUNDAY_MORNING.next.id, YOUTH_NIGHT.next.id]);
    expect(all(page()).some(n => String(attr(n, "class")).includes("phone-first"))).toBe(false);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
    expect(needsYouText()).not.toContain("hasn't been checked yet");
    const sub = all(page()).find(n => String(attr(n, "class")).includes("phone-sub"));
    expect(sub?.textContent).toContain("Fictional Hope Church");
  }, 120_000);

  it("Allow refused in Planning Center: the sheet says so over the welcome, with Try again; nothing read", async () => {
    neverSetUp();
    const app = await start(PIXEL);
    await app.press("Connect Planning Center");
    await app.press("Open Planning Center");
    native.status = { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: "denied" };
    await app.settle(8);
    expect(shown(app.dialog()!)).toContain("You chose not to allow Ozzie in Planning Center, so nothing was connected. Ozzie can't show your service without it.");
    expect(app.button("Try again")).toBeDefined();
    expect(shown()).toContain(WELCOME_TITLES[0]);
    expect(tabsBar()).toBeUndefined();
    expect(native.sent.map(c => c.command)).not.toContain("pick_service");
    expect(checks()).toEqual([]);
  }, 120_000);

  it("offline: Open Planning Center waits, with the phone's sentence, and comes back when the phone is online again", async () => {
    neverSetUp();
    const win = globalThis.window as unknown as Record<string, unknown>;
    const heard = new Map<string, Set<() => void>>();
    const [add, remove] = [win.addEventListener, win.removeEventListener];
    win.addEventListener = (type: string, h: () => void) => { const set = heard.get(type) ?? new Set(); set.add(h); heard.set(type, set); };
    win.removeEventListener = (type: string, h: () => void) => { heard.get(type)?.delete(h); };
    Object.defineProperty(globalThis.navigator, "onLine", { value: false, configurable: true });
    try {
      const app = await start(PIXEL);
      await app.press("Connect Planning Center");
      expect(attr(app.button("Open Planning Center"), "disabled")).not.toBeNull();
      expect(shown(app.dialog()!)).toContain("This phone isn't connected to the internet. Connect to Wi-Fi or mobile data, then try again.");
      Object.defineProperty(globalThis.navigator, "onLine", { value: true, configurable: true });
      const { act } = await import("react");
      await act(async () => { for (const h of heard.get("online") ?? []) h(); await tick(); });
      await app.settle();
      expect(attr(app.button("Open Planning Center"), "disabled")).toBeNull();
      expect(shown(app.dialog()!)).not.toContain("This phone isn't connected to the internet.");
    } finally {
      delete (globalThis.navigator as unknown as Record<string, unknown>).onLine;
      win.addEventListener = add; win.removeEventListener = remove;
    }
  }, 120_000);
});

describe("who started each read, a plan whose day passes, a look that fails, and the Services tab (review round 2)", () => {
  const phoneFirst = () => all(page()).some(n => String(attr(n, "class")).includes("phone-first"));
  it("Try again after a read that failed is the person's own check, as Connect was (M1)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.checkFails = 1;
    const app = await start(PIXEL);
    await app.connect();
    // The person connected, so what stopped the read is said, with Try again.
    expect(app.button("Try again")).toBeDefined();
    expect(lastRun()).toMatchObject({ trigger: "manual", by: "person", outcome: "failed" });
    await app.press("Try again");
    await app.settle(8);
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id, SATURDAY_NIGHT.next.id]);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
    expect(lastRun()).toMatchObject(BY_PERSON);
    expect(ledgerStarts().slice(0, 2)).toEqual(["manual", "manual"]);
  }, 120_000);

  it("the hourly look's read that fails says nothing, as the Mac's look says nothing; What happened records it, as Ozzie's (L2)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.pickFails = 1;
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    const before = shown();
    native.checkFails = 1;
    await app.anHourOn();
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
    expect(app.button("Try again")).toBeUndefined();
    expect(phoneFirst(), "no first-answer card left on Today").toBe(false);
    expect(all(page()).some(n => attr(n, "role") === "alert"), "no problem said").toBe(false);
    // Recorded all the same: the failed check, Ozzie's own, in What happened's list and in the task ledger.
    expect(lastRun()).toMatchObject({ trigger: "manual", by: "ozzie", outcome: "failed" });
    expect(history()).toContainEqual({ kind: "failed", trigger: "manual" });
    expect(ledgerStarts()[0]).toBe("automatic");
    expect(before.length, "Today was on screen before").toBeGreaterThan(0);
  }, 120_000);

  it("kept a plan whose day has passed (November 14), with no first answer, and opened again: Saturday Night's next plan is read, never the passed one, and the answer ends (M3)", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: SATURDAY_NIGHT.id, planId: "93000000" }));
    kept.set("ozzie.watched-day.v1", JSON.stringify({ planId: "93000000", sort_date: "2026-11-14T17:00:00", times: ["2026-11-14T23:00:00Z"], zone: "America/Chicago", service: "Saturday Night" }));
    native.keychain = { ...CHECKED };
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    let release = () => {};
    native.hold = new Promise<void>(r => { release = r; });
    const app = await start(PIXEL);
    await app.settle(8);
    // The first answer names Saturday Night's next plan as it reads, never November 14's, nor a plan with no date.
    const card = shown(all(page()).find(n => String(attr(n, "class")).includes("phone-first"))!);
    expect(card).toContain("November 21");
    for (const not of ["November 14", "Date not set"]) expect(card, not).not.toContain(not);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ serviceTypeId: SATURDAY_NIGHT.id, planId: SATURDAY_NIGHT.next.id });
    // (Its name kept with its service before anything has been read, whatever version 0.18.1 kept.)
    expect(JSON.parse(kept.get("ozzie.watched-day.v1")!)).toMatchObject({ planId: SATURDAY_NIGHT.next.id, service: "Saturday Night", serviceTypeId: SATURDAY_NIGHT.id });
    release();
    await app.settle(8);
    // Ozzie's own check as it opens read what Settings held then (as on a Mac); the first answer's read is the next plan.
    expect(checks().at(-1)).toBe(SATURDAY_NIGHT.next.id);
    expect(phoneFirst(), "the first answer's card, ended").toBe(false);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
  }, 120_000);

  it("the watched plan's day passes while its first answer is read: Ozzie moves on, the read follows the next plan, and the answer ends (M3)", async () => {
    const TONIGHT = planNext("93000000", "2026-11-20T17:00:00", ["2026-11-20T23:00:00Z"]);
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: SATURDAY_NIGHT.id, planId: TONIGHT.id }));
    native.keychain = { ...CHECKED };
    native.pick = pickReply(SUNDAY_MORNING, { ...SATURDAY_NIGHT, next: TONIGHT });
    native.next = SATURDAY_NIGHT.next;
    let release = () => {};
    native.hold = new Promise<void>(r => { release = r; });
    const app = await start(PIXEL);
    expect(checks()).toEqual([TONIGHT.id]);
    expect(phoneFirst()).toBe(true);
    // Past midnight in the church's zone: tonight's plan has passed, and Ozzie watches Saturday Night's next.
    vi.setSystemTime(new Date("2026-11-21T06:30:00Z"));
    await app.settle(8);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ planId: SATURDAY_NIGHT.next.id });
    expect(phoneFirst(), "still reading, now the next plan").toBe(true);
    release();
    await app.settle(12);
    expect(checks().at(-1)).toBe(SATURDAY_NIGHT.next.id);
    expect(phoneFirst(), "the first answer's card, ended").toBe(false);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
  }, 120_000);

  // Saturday Night's plan of November 14 kept, with nothing planned after it in Saturday Night (review round 3).
  const keptNov14 = () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: SATURDAY_NIGHT.id, planId: "93000000" }));
    kept.set("ozzie.watched-day.v1", JSON.stringify({ planId: "93000000", sort_date: "2026-11-14T17:00:00", times: ["2026-11-14T23:00:00Z"], zone: "America/Chicago", service: "Saturday Night" }));
    checkedAnHourAgo();
    native.keychain = { ...CHECKED };
    native.pick = pickReply(SUNDAY_MORNING, { ...SATURDAY_NIGHT, next: null });
    native.next = null;
  };
  it("the service the person chose (or not known to be Ozzie's) has nothing planned after its passed plan: kept, and Today says Ozzie is waiting for it, in the Mac's words (review round 3)", async () => {
    keptNov14();
    const app = await start(PIXEL);
    await app.settle(8);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ serviceTypeId: SATURDAY_NIGHT.id, planId: "93000000" });
    expect(checks()).not.toContain(SUNDAY_MORNING.next.id);
    expect(phoneFirst(), "no first-answer card left reading").toBe(false);
    expect(shown()).toContain("Ozzie is waiting for the next Saturday Night plan in Planning Center.");
  }, 120_000);

  /** Settings › Check my setup. */
  const checkMySetup = async (app: Awaited<ReturnType<typeof start>>) => {
    await app.tab("More");
    const { act } = await import("react");
    await act(async () => { app.props(app.moreRow("Settings")).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    await app.press("Check my setup");
  };
  it("the person's service waiting: Check my setup's Choose a different one, then the waiting screen's own, list the services; the one picked is read on Today, as the person's (review round 4)", async () => {
    keptNov14();
    const app = await start(PIXEL);
    await app.settle(8);
    await checkMySetup(app);
    await app.press("Choose a different one");
    expect(shown()).toContain("Ozzie is waiting for the next Saturday Night plan in Planning Center.");
    await app.press("Choose a different one");
    expect(shown()).toContain("Which service should Ozzie watch?");
    expect(app.button("Sunday Morning"), "Sunday Morning, to choose").toBeDefined();
    expect(checks()).not.toContain(SUNDAY_MORNING.next.id);
    await app.press("Sunday Morning");
    expect(app.heading()).toBe("Today");
    expect(checks().at(-1)).toBe(SUNDAY_MORNING.next.id);
    expect(lastRun(), "the person's own check").toMatchObject(BY_PERSON);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ serviceTypeId: SUNDAY_MORNING.id, planId: SUNDAY_MORNING.next.id });
  }, 120_000);
  it("a passed plan kept, its service planned after it: Check my setup's Choose a different one lists the services, and nothing is read until the person picks (review round 4)", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: SATURDAY_NIGHT.id, planId: "93000000" }));
    kept.set("ozzie.watched-day.v1", JSON.stringify({ planId: "93000000", sort_date: "2026-11-14T17:00:00", times: ["2026-11-14T23:00:00Z"], zone: "America/Chicago", service: "Saturday Night" }));
    // A saved check of it (its first result seen), so nothing reads as it opens; the move-on's own look for the next plan
    // never answers, so the passed plan stays kept.
    const path = `sunday-${ORG}-93000000-1763218810000.json`;
    native.recordings = [{ organization: ORG, plan_id: "93000000", completed_at: "2026-11-14T15:00:10Z", path_id: path }];
    native.saved.set(path, { ...withFictionalOperationsOff(nov22Capture()), plan_id: "93000000", kind: "recording" });
    checkedAnHourAgo();
    native.keychain = { ...CHECKED };
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    const app = await start(PIXEL);
    await app.settle(8);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!).planId, "the passed plan, still kept").toBe("93000000");
    const before = checks();
    await checkMySetup(app);
    await app.press("Choose a different one");
    expect(shown()).toContain("Which service should Ozzie watch?");
    expect(app.button("Saturday Night"), "Saturday Night's next plan, to choose").toBeDefined();
    expect(checks(), "nothing read before a choice").toEqual(before);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!).planId, "nothing chosen for the person").toBe("93000000");
    await app.press("Saturday Night");
    expect(app.heading()).toBe("Today");
    expect(checks().at(-1)).toBe(SATURDAY_NIGHT.next.id);
    expect(lastRun(), "the person's own check").toMatchObject(BY_PERSON);
  }, 120_000);

  it("the service Ozzie picked itself has nothing planned after its passed plan: the soonest is read, as Ozzie's own pick (review round 3)", async () => {
    keptNov14();
    kept.set("ozzie.phone.picked-service.v1", SATURDAY_NIGHT.id);
    const app = await start(PIXEL);
    await app.settle(8);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ serviceTypeId: SUNDAY_MORNING.id, planId: SUNDAY_MORNING.next.id });
    expect(checks()).toEqual([SUNDAY_MORNING.next.id]);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
    expect(kept.get("ozzie.phone.picked-service.v1")).toBe(SUNDAY_MORNING.id);
    expect(shown()).not.toContain("Ozzie is waiting for the next Saturday Night plan");
  }, 120_000);

  it("Ozzie's first pick is recorded as its own; a plan the person chooses in Settings makes the service theirs (review round 3)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    const app = await start(PIXEL);
    await app.connect();
    expect(kept.get("ozzie.phone.picked-service.v1")).toBe(SATURDAY_NIGHT.id);
    await app.tab("More");
    const { act } = await import("react");
    await act(async () => { app.props(app.moreRow("Settings")).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    // The plan picker's own plan, as the person chooses it there (sunday-picker.tsx).
    const radio = all(page()).find(n => n.tagName === "INPUT" && (app.props(n) as unknown as { type?: string }).type === "radio" && n.parentNode?.textContent.includes("November 22"));
    expect(radio, "a plan to choose in Settings").toBeDefined();
    await act(async () => { app.props(radio).onChange!({ target: radio }); await tick(); });
    await app.settle();
    expect(JSON.parse(kept.get("ozzie.settings.v1")!).planId).toBe("92902197");
    expect(kept.get("ozzie.phone.picked-service.v1")).toBeUndefined();
  }, 120_000);

  it("a problem finding the services, then Not now: the Services tab promises no choice, and Check Planning Center now reads the soonest on Today (M2)", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING, SATURDAY_NIGHT);
    native.pickFails = 1;
    const app = await start(PIXEL);
    await app.connect();
    await app.press("Not now");
    await app.tab("Services");
    expect(shown()).toContain("Ozzie hasn't checked a service yet. It starts with whichever service has the soonest plan in Planning Center.");
    expect(shown()).not.toContain("Choose which service Ozzie watches");
    expect(app.button("Choose a service")).toBeUndefined();
    await app.press("Check Planning Center now");
    await app.settle(8);
    expect(app.heading()).toBe("Today");
    for (const w of MAC_STEP) expect(shown(), w).not.toContain(w);
    expect(checks()).toEqual([SATURDAY_NIGHT.next.id]);
    expect(byId("phone-answer-text")?.textContent, "Today's answer").toBeTruthy();
    expect(lastRun()).toMatchObject(BY_PERSON);
  }, 120_000);

  it("past the first 20 services, where Ozzie asks: the Services tab asks to choose, as it did (M2)", async () => {
    neverSetUp();
    native.pick = { ...pickReply(SUNDAY_MORNING, SATURDAY_NIGHT), more: true };
    const app = await start(PIXEL);
    await app.connect();
    await app.tab("Services");
    expect(shown()).toContain("Choose which service Ozzie watches.");
    expect(shown()).not.toContain("Ozzie hasn't checked a service yet");
    await app.press("Choose a service");
    expect(shown()).toContain("Which service should Ozzie watch?");
  }, 120_000);
});

describe("returning and upgrading phones never see the welcome again", () => {
  /** A phone set up before: its church kept, a saved check, and the first result kept as seen. */
  const setUpBefore = () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: "1500", planId: "92902197" }));
    const path = `sunday-${ORG}-92902197-1763218810000.json`;
    native.recordings = [{ organization: ORG, plan_id: "92902197", completed_at: "2026-11-15T15:00:10Z", path_id: path }];
    native.saved.set(path, { ...withFictionalOperationsOff(nov22Capture()), kind: "recording" });
    kept.set("ozzie.setup.v2", JSON.stringify({ aiOffered: false, exampleSeen: false, lastAttempt: "cancelled", aiAnswer: null, resultSeen: true }));
  };
  const noWelcome = () => {
    expect(shown()).not.toContain("Example church, not real.");
    expect(shown()).not.toContain("1 of 3");
    expect(shown()).not.toContain("Look around an example church");
  };

  it("a phone set up before goes to the sheet's words, as Connect Planning Center again, when it needs to connect again", async () => {
    // Its sign-in ended (Planning Center's own Cancel): setup opens at connecting again, never at the welcome.
    setUpBefore();
    native.keychain = { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: null };
    const app = await start(PIXEL);
    expect(app.heading()).toBe("Connect Planning Center again");
    expect(shown()).toContain("Nothing was connected.");
    expect(shown()).toContain("Your password stays with Planning Center. Ozzie never sees it, and you can disconnect any time.");
    expect(app.button("Open Planning Center")).toBeDefined();
    noWelcome();
    await app.press("Not now");
    expect(app.heading()).toBe("Today");
  }, 120_000);

  it("and from Today's own Connect Planning Center, with its sign-in gone, says the sign-in that didn't finish", async () => {
    setUpBefore();
    native.keychain = null;
    const app = await start(PIXEL);
    expect(app.heading()).toBe("Today");
    await app.press("Connect Planning Center");
    expect(app.heading()).toBe("Connect Planning Center again");
    expect(shown()).toContain("Last time, Planning Center didn't finish connecting. Nothing was connected.");
    noWelcome();
    await app.press("Open Planning Center");
    expect(native.sent.map(c => c.command)).toContain("connect_planning_center_app");
  }, 120_000);

  it("a phone set up by an earlier build (its first result kept as seen, its church kept) is never sent through the welcome", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: "", planId: "" }));
    kept.set("ozzie.setup.v2", JSON.stringify({ aiOffered: true, exampleSeen: false, lastAttempt: null, aiAnswer: "none", resultSeen: true }));
    const app = await start(PIXEL);
    expect(shown()).not.toContain("Example church, not real.");
    expect(shown()).not.toContain("1 of 3");
    expect(app.heading()).toBe("Ozzie reads your Planning Center");
    expect(app.button("Open Planning Center")).toBeDefined();
  }, 120_000);

  it("a phone connected and watching opens on Today, as before", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: "1500", planId: "92902197" }));
    const path = `sunday-${ORG}-92902197-1763218810000.json`;
    native.recordings = [{ organization: ORG, plan_id: "92902197", completed_at: "2026-11-15T15:00:10Z", path_id: path }];
    native.saved.set(path, { ...withFictionalOperationsOff(nov22Capture()), kind: "recording" });
    native.keychain = { ...CHECKED };
    const app = await start(PIXEL);
    expect(app.heading()).toBe("Today");
    expect(shown()).not.toContain("Example church, not real.");
    expect(app.button("Not your church?")).toBeUndefined();
  }, 120_000);
});

describe("Settings on a phone (getting started 1 and 7)", () => {
  it("says the other systems can't be used on this phone yet, and that AI can't be set up on it", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: "1500", planId: "92902197" }));
    native.keychain = { ...CHECKED };
    const app = await start(PIXEL);
    const more = all(page()).find(n => n.tagName === "A" && String(attr(n, "class")).includes("phone-tab") && n.textContent.includes("More"));
    await (await import("react")).act(async () => { app.props(more).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    const settings = all(page()).find(n => n.tagName === "A" && String(attr(n, "class")).includes("phone-list-row") && n.textContent.includes("Settings"));
    await (await import("react")).act(async () => { app.props(settings).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    const t = shown();
    expect(t.split("B1 Church, Breeze and Genesis connect with a key that can't be entered on this phone yet, so for now this phone works with Planning Center only.").length - 1).toBe(1);
    expect(t.split("AI can't be set up on this phone yet. Everything else in Ozzie works without it.").length - 1).toBe(1);
    // A phone's setup is the sheet and Today's first answer: no guided setup to walk through again; Check my setup stays,
    // and its service row is where a service is chosen (review round 2, L1).
    expect(app.button("Walk through setup again")).toBeUndefined();
    expect(app.button("Check my setup")).toBeDefined();
  }, 120_000);
});

describe("the Mac's first run is as it was", () => {
  it("asks which system, shows the three first screens with Next and Get started, the browser step, then the service's result with Next", async () => {
    neverSetUp();
    native.pick = pickReply(SUNDAY_MORNING);
    const app = await start(MAC);
    expect(shown()).toContain("What does your church use?");
    for (const system of ["Planning Center", "B1 Church", "Breeze", "Genesis"]) expect(app.button(system), system).toBeDefined();
    const phoneWords = ["Example church, not real.", "Look around an example church", "Ozzie reads your Planning Center", "Not your church?", "Keep Ozzie open"];
    for (const w of phoneWords) expect(shown(), w).not.toContain(w);
    await app.press("Planning Center");
    expect(shown()).toContain(WELCOME_TITLES[0]);
    await app.press("Next"); await app.press("Next");
    expect(shown()).toContain("Choose whether Ozzie uses AI. It works without it.");
    await app.press("Get started");
    expect(shown()).toContain("Next, allow Ozzie to read your Planning Center");
    await app.press("Open Planning Center in my browser");
    expect(shown()).toContain("Waiting for you to choose Allow in your browser");
    await app.allow();
    await app.settle(8);
    // The service step and its result screen, then Next to the AI screen, as before.
    expect(shown()).toContain("Step 3 of 3");
    expect(shown()).toContain("2 things need a decision for Sunday, November 22.");
    expect(app.button("Next: choose how Ozzie uses AI")).toBeDefined();
    expect(native.sent.map(c => c.command)).toContain("pick_service");
    for (const w of phoneWords) expect(shown(), w).not.toContain(w);
    // Settings on a Mac has no sentence about what a phone can't use.
    const settings = all(page()).find(n => n.tagName === "A" && attr(n, "href") === "#connection");
    expect(settings, "the sidebar's Settings").toBeDefined();
    await (await import("react")).act(async () => { app.props(settings).onClick!({ preventDefault() {} }); await tick(); });
    await app.settle();
    expect(app.heading()).toBe("How Ozzie is set up on this Mac");
    expect(shown()).not.toContain("can't be entered on this phone yet");
    expect(shown()).not.toContain("AI can't be set up on this phone yet");
  }, 120_000);
});

describe("first-run Cancel while Android's opener hasn't answered (review round 5, finding 3)", () => {
  it("Cancel works while connect_planning_center_app is still withheld, and a late answer or error never clobbers the sheet", async () => {
    neverSetUp();
    const { invoke } = await import("@tauri-apps/api/core");
    const base = vi.mocked(invoke).getMockImplementation()!;
    let resolveFirst: ((v: unknown) => void) | null = null;
    let rejectSecond: ((e: unknown) => void) | null = null;
    let opens = 0;
    try {
      vi.mocked(invoke).mockImplementation((async (command: string, args?: unknown) => {
        if (command === "connect_planning_center_app") {
          opens += 1;
          if (opens <= 2) {
            native.sent.push({ command, args: (args ?? {}) as Record<string, unknown> });
            native.status = { state: "waiting", organization: "", checked_at_ms: null, source: "", problem: null };
            if (opens === 1) return await new Promise(resolve => { resolveFirst = resolve; });
            return await new Promise((_resolve, reject) => { rejectSecond = reject; });
          }
        }
        return await base(command, args as never);
      }) as typeof base);
      const app = await start(PIXEL);
      await app.press("Connect Planning Center");
      await app.press("Open Planning Center");
      // Native published waiting while connect_planning_center_app has not resolved yet.
      await app.settle(3);
      expect(shown()).toContain("Waiting for you to choose Allow in Planning Center");
      expect(attr(app.button("Cancel"), "disabled"), "Cancel must be enabled").toBeNull();
      expect(attr(app.button("Open the page again"), "disabled"), "Open again must be enabled").toBeNull();
      await app.press("Cancel");
      expect(native.sent.map(c => c.command)).toContain("cancel_connection");
      expect(shown()).toContain("Nothing was connected.");
      expect(attr(app.button("Open Planning Center"), "disabled")).toBeNull();
      // A late answer from that abandoned open never sends the sheet back to Waiting.
      const { act } = await import("react");
      await act(async () => { resolveFirst!({ state: "waiting", organization: "", checked_at_ms: null, source: "", problem: null, began: 2, revision: 2 }); await tick(); });
      await app.settle(3);
      expect(shown()).toContain("Nothing was connected.");
      expect(shown()).not.toContain("Waiting for you to choose Allow");
      // Second attempt withheld then rejected late after Cancel: the late error never overwrites "Nothing was connected."
      await app.press("Open Planning Center");
      await app.settle(3);
      expect(shown()).toContain("Waiting for you to choose Allow in Planning Center");
      await app.press("Cancel");
      expect(shown()).toContain("Nothing was connected.");
      await act(async () => { rejectSecond!({ connect: "browser-unavailable" }); await tick(); });
      await app.settle(3);
      expect(shown()).toContain("Nothing was connected.");
      expect(shown()).not.toContain("sign-in page didn't open");
      expect(attr(app.button("Open Planning Center"), "disabled")).toBeNull();
      // Pressing Open Planning Center afterwards works normally.
      native.pick = pickReply(SUNDAY_MORNING);
      native.hold = new Promise<void>(() => {});
      await app.press("Open Planning Center");
      expect(opens).toBe(3);
      await app.allow();
      expect(app.heading()).toBe("Today");
    } finally {
      vi.mocked(invoke).mockImplementation(base);
    }
  }, 120_000);
});

describe("first-run Not now while opening answer is still out (review round 8, finding 4)", () => {
  it("Not now before Waiting appears cancels the native sign-in so status polls and a late open never jump back to Waiting", async () => {
    neverSetUp();
    const { invoke } = await import("@tauri-apps/api/core");
    const { act } = await import("react");
    const base = vi.mocked(invoke).getMockImplementation()!;
    let resolveFirst: ((v: unknown) => void) | null = null;
    try {
      vi.mocked(invoke).mockImplementation((async (command: string, args?: unknown) => {
        if (command === "connect_planning_center_app") {
          native.sent.push({ command, args: (args ?? {}) as Record<string, unknown> });
          native.status = { state: "waiting", organization: "", checked_at_ms: null, source: "", problem: null, began: 2, revision: 2 };
          return await new Promise(resolve => { resolveFirst = resolve; });
        }
        return await base(command, args as never);
      }) as typeof base);
      const app = await start(PIXEL);
      await app.press("Connect Planning Center");
      expect(app.dialog()).toBeDefined();
      // Person starts opening Planning Center, then immediately taps Not now before any poll switches to Waiting.
      await act(async () => { dom.press(app.button("Open Planning Center")! as never); await tick(); });
      expect(app.button("Not now")).toBeDefined();
      await act(async () => { dom.press(app.button("Not now")! as never); await tick(); });
      expect(app.dialog()).toBeUndefined();
      expect(shown()).toContain(WELCOME_TITLES[0]);
      // Subsequent status polls and the late opening answer leave the person on Welcome, never Waiting.
      await app.settle(3);
      expect(native.sent.map(c => c.command)).toContain("cancel_connection");
      expect(shown()).toContain(WELCOME_TITLES[0]);
      expect(shown()).not.toContain("Waiting for you to choose Allow");
      await act(async () => { resolveFirst!({ state: "waiting", organization: "", checked_at_ms: null, source: "", problem: null, began: 2, revision: 2 }); await tick(); });
      await app.settle(3);
      expect(app.dialog()).toBeUndefined();
      expect(shown()).toContain(WELCOME_TITLES[0]);
      expect(shown()).not.toContain("Waiting for you to choose Allow");
    } finally {
      vi.mocked(invoke).mockImplementation(base);
    }
  }, 120_000);

  it("on a returning phone too, Not now during an unanswered open ends the native attempt and stays on Today", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: "1500", planId: "92902197" }));
    const path = `sunday-${ORG}-92902197-1763218810000.json`;
    native.recordings = [{ organization: ORG, plan_id: "92902197", completed_at: "2026-11-15T15:00:10Z", path_id: path }];
    native.saved.set(path, { ...withFictionalOperationsOff(nov22Capture()), kind: "recording" });
    kept.set("ozzie.setup.v2", JSON.stringify({ aiOffered: false, exampleSeen: false, lastAttempt: "cancelled", aiAnswer: null, resultSeen: true }));
    native.keychain = { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: null };

    const { invoke } = await import("@tauri-apps/api/core");
    const { act } = await import("react");
    const base = vi.mocked(invoke).getMockImplementation()!;
    let resolveOpen: ((v: unknown) => void) | null = null;
    try {
      vi.mocked(invoke).mockImplementation((async (command: string, args?: unknown) => {
        if (command === "connect_planning_center_app") {
          native.sent.push({ command, args: (args ?? {}) as Record<string, unknown> });
          native.status = { state: "waiting", organization: "", checked_at_ms: null, source: "", problem: null, began: 3, revision: 3 };
          return await new Promise(resolve => { resolveOpen = resolve; });
        }
        return await base(command, args as never);
      }) as typeof base);
      const app = await start(PIXEL);
      expect(app.heading()).toBe("Connect Planning Center again");
      await act(async () => { dom.press(app.button("Open Planning Center")! as never); await tick(); });
      await act(async () => { dom.press(app.button("Not now")! as never); await tick(); });
      expect(app.heading()).toBe("Today");
      await app.settle(3);
      expect(native.sent.map(c => c.command)).toContain("cancel_connection");
      expect(app.heading()).toBe("Today");
      await act(async () => { resolveOpen!({ state: "waiting", organization: "", checked_at_ms: null, source: "", problem: null, began: 3, revision: 3 }); await tick(); });
      await app.settle(3);
      expect(app.heading()).toBe("Today");
      expect(shown()).not.toContain("Waiting for you to choose Allow");
    } finally {
      vi.mocked(invoke).mockImplementation(base);
    }
  }, 120_000);
});

describe("first-run self-built ConnectForm dismissal before Waiting (review round 9, finding 2)", () => {
  const PHONE_RETURN = "https://ozzie.church/auth/callback/planning-center";
  const setReactProp = (node: El, prop: string, arg: unknown) => {
    const key = Object.keys(node).find(k => k.startsWith("__reactProps$"))!;
    (node as unknown as Record<string, Record<string, (e: unknown) => void>>)[key]![prop]!(arg);
  };
  const fillSelfBuilt = async (act: typeof import("react").act) => {
    const inputs = all(page()).filter(n => n.tagName === "INPUT");
    const client = inputs.find(n => attr(n, "id")?.endsWith("-client"))!;
    const org = inputs.find(n => attr(n, "id")?.endsWith("-org"))!;
    const box = inputs.find(n => (n.type ?? attr(n, "type")) === "checkbox")!;
    await act(async () => {
      setReactProp(client, "onChange", { target: { value: "fictional-client" } });
      await tick();
    });
    await act(async () => {
      setReactProp(org, "onChange", { target: { value: ORG } });
      await tick();
    });
    await act(async () => {
      setReactProp(box, "onChange", { target: { checked: true } });
      await tick();
    });
  };

  it("Back or tapping outside while self-built connect_planning_center is withheld cancels the sign-in and stays on Welcome", async () => {
    neverSetUp();
    const { invoke } = await import("@tauri-apps/api/core");
    const { act } = await import("react");
    const base = vi.mocked(invoke).getMockImplementation()!;
    let resolveFirst: ((v: unknown) => void) | null = null;
    let resolveSecond: ((v: unknown) => void) | null = null;
    let selfOpens = 0;
    try {
      vi.mocked(invoke).mockImplementation((async (command: string, args?: unknown) => {
        if (command === "planning_center_app") return false;
        if (command === "planning_center_return_address") return PHONE_RETURN;
        if (command === "connect_planning_center") {
          selfOpens += 1;
          native.sent.push({ command, args: (args ?? {}) as Record<string, unknown> });
          if (selfOpens === 1) return await new Promise(resolve => { resolveFirst = resolve; });
          return await new Promise(resolve => { resolveSecond = resolve; });
        }
        return await base(command, args as never);
      }) as typeof base);

      const app = await start(PIXEL);
      await app.press("Connect Planning Center");
      expect(app.dialog()).toBeDefined();
      await fillSelfBuilt(act);

      // 1) Self-built Connect Planning Center clicked, then dismissed via Android Back before Waiting poll.
      const dialogConnect = () => all(app.dialog()!).find(n => n.tagName === "BUTTON" && n.textContent.trim() === "Connect Planning Center")!;
      expect(attr(dialogConnect(), "disabled")).toBeNull();
      await act(async () => { dom.press(dialogConnect() as never); await tick(); });
      expect(selfOpens).toBe(1);
      expect(back.handler).not.toBeNull();
      await act(async () => { back.handler!(); await tick(); });
      expect(app.dialog()).toBeUndefined();
      expect(shown()).toContain(WELCOME_TITLES[0]);
      await app.settle(3);
      expect(native.sent.map(c => c.command)).toContain("cancel_connection");
      expect(shown()).not.toContain("Waiting for you to choose Allow");
      await act(async () => { resolveFirst!({ state: "waiting", organization: ORG, checked_at_ms: null, source: "", problem: null, began: 11, revision: 11 }); await tick(); });
      await app.settle(3);
      expect(app.dialog()).toBeUndefined();
      expect(shown()).not.toContain("Waiting for you to choose Allow");

      // 2) Reopen sheet, click self-built Connect Planning Center, then dismiss by tapping outside (.phone-sheet-shade).
      native.sent = [];
      await app.press("Connect Planning Center");
      expect(app.dialog()).toBeDefined();
      expect(attr(dialogConnect(), "disabled")).toBeNull();
      await act(async () => { dom.press(dialogConnect() as never); await tick(); });
      expect(selfOpens).toBe(2);
      const shade = all(page()).find(n => String(attr(n, "class")).includes("phone-sheet-shade"))!;
      expect(shade).toBeDefined();
      await act(async () => { dom.press(shade as never); await tick(); });
      expect(app.dialog()).toBeUndefined();
      await app.settle(3);
      expect(native.sent.map(c => c.command)).toContain("cancel_connection");
      await act(async () => { resolveSecond!({ state: "waiting", organization: ORG, checked_at_ms: null, source: "", problem: null, began: 12, revision: 12 }); await tick(); });
      await app.settle(3);
      expect(shown()).not.toContain("Waiting for you to choose Allow");
    } finally {
      vi.mocked(invoke).mockImplementation(base);
    }
  }, 120_000);

  it("Not now on a self-built phone page before Waiting also cancels the sign-in and stays off Waiting", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "fictional-client", organization: ORG, serviceTypeId: "1500", planId: "92902197" }));
    const path = `sunday-${ORG}-92902197-1763218810000.json`;
    native.recordings = [{ organization: ORG, plan_id: "92902197", completed_at: "2026-11-15T15:00:10Z", path_id: path }];
    native.saved.set(path, { ...withFictionalOperationsOff(nov22Capture()), kind: "recording" });
    kept.set("ozzie.setup.v2", JSON.stringify({ aiOffered: false, exampleSeen: false, lastAttempt: "cancelled", aiAnswer: null, resultSeen: true }));
    native.keychain = { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: null };

    const { invoke } = await import("@tauri-apps/api/core");
    const { act } = await import("react");
    const base = vi.mocked(invoke).getMockImplementation()!;
    let resolveOpen: ((v: unknown) => void) | null = null;
    try {
      vi.mocked(invoke).mockImplementation((async (command: string, args?: unknown) => {
        if (command === "planning_center_app") return false;
        if (command === "planning_center_return_address") return PHONE_RETURN;
        if (command === "connect_planning_center") {
          native.sent.push({ command, args: (args ?? {}) as Record<string, unknown> });
          return await new Promise(resolve => { resolveOpen = resolve; });
        }
        return await base(command, args as never);
      }) as typeof base);

      const app = await start(PIXEL);
      expect(app.heading()).toBe("Connect Planning Center again");
      const box = all(page()).find(n => n.tagName === "INPUT" && (n.type ?? attr(n, "type")) === "checkbox")!;
      await act(async () => { setReactProp(box, "onChange", { target: { checked: true } }); await tick(); });
      await act(async () => { dom.press(app.button("Connect Planning Center")! as never); await tick(); });
      expect(app.button("Not now")).toBeDefined();
      await act(async () => { dom.press(app.button("Not now")! as never); await tick(); });
      expect(app.heading()).toBe("Today");
      await app.settle(3);
      expect(native.sent.map(c => c.command)).toContain("cancel_connection");
      await act(async () => { resolveOpen!({ state: "waiting", organization: ORG, checked_at_ms: null, source: "", problem: null, began: 13, revision: 13 }); await tick(); });
      await app.settle(3);
      expect(app.heading()).toBe("Today");
      expect(shown()).not.toContain("Waiting for you to choose Allow");
    } finally {
      vi.mocked(invoke).mockImplementation(base);
    }
  }, 120_000);

  it("delayed self-built opening disables Check the connection and Disconnect while keeping Not now active (review round 10, finding 1)", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "fictional-client", organization: ORG, serviceTypeId: "1500", planId: "92902197" }));
    const path = `sunday-${ORG}-92902197-1763218810000.json`;
    native.recordings = [{ organization: ORG, plan_id: "92902197", completed_at: "2026-11-15T15:00:10Z", path_id: path }];
    native.saved.set(path, { ...withFictionalOperationsOff(nov22Capture()), kind: "recording" });
    kept.set("ozzie.setup.v2", JSON.stringify({ aiOffered: false, exampleSeen: false, lastAttempt: "cancelled", aiAnswer: null, resultSeen: true }));
    native.keychain = { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: null };

    const { invoke } = await import("@tauri-apps/api/core");
    const { act } = await import("react");
    const base = vi.mocked(invoke).getMockImplementation()!;
    let resolveOpen: ((v: unknown) => void) | null = null;
    try {
      vi.mocked(invoke).mockImplementation((async (command: string, args?: unknown) => {
        if (command === "planning_center_app") return false;
        if (command === "planning_center_return_address") return PHONE_RETURN;
        if (command === "connect_planning_center") {
          native.sent.push({ command, args: (args ?? {}) as Record<string, unknown> });
          return await new Promise(resolve => { resolveOpen = resolve; });
        }
        return await base(command, args as never);
      }) as typeof base);

      const app = await start(PIXEL);
      expect(app.heading()).toBe("Connect Planning Center again");
      expect(attr(app.button("Check the connection"), "disabled")).toBeNull();
      expect(attr(app.button("Disconnect Planning Center"), "disabled")).toBeNull();

      const box = all(page()).find(n => n.tagName === "INPUT" && (n.type ?? attr(n, "type")) === "checkbox")!;
      await act(async () => { setReactProp(box, "onChange", { target: { checked: true } }); await tick(); });
      expect(attr(app.button("Connect Planning Center"), "disabled")).toBeNull();
      native.sent = [];

      await act(async () => { dom.press(app.button("Connect Planning Center")! as never); await tick(); });

      // While connect_planning_center is still withheld, Check the connection and Disconnect must wait (disabled),
      // while Not now stays available and still cancels the sign-in.
      expect(attr(app.button("Connect Planning Center"), "disabled")).not.toBeNull();
      expect(attr(app.button("Check the connection"), "disabled")).not.toBeNull();
      expect(attr(app.button("Disconnect Planning Center"), "disabled")).not.toBeNull();
      expect(attr(app.button("Not now"), "disabled")).toBeNull();
      expect(native.sent.map(c => c.command)).not.toContain("check_saved_connection");

      await act(async () => { dom.press(app.button("Not now")! as never); await tick(); });
      expect(app.heading()).toBe("Today");
      await app.settle(3);
      expect(native.sent.map(c => c.command)).toContain("cancel_connection");
      await act(async () => { resolveOpen!({ state: "waiting", organization: ORG, checked_at_ms: null, source: "", problem: null, began: 14, revision: 14 }); await tick(); });
      await app.settle(3);
      expect(app.heading()).toBe("Today");
      expect(shown()).not.toContain("Waiting for you to choose Allow");
    } finally {
      vi.mocked(invoke).mockImplementation(base);
    }
  }, 120_000);

  it("run() for an unrelated operation never clears an active opening marker; only its own answer, Cancel or Not now ends it (review round 10, finding 1)", async () => {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { useConnectionControl } = await import("../src/planning-center-forms.js");
    const statuses: unknown[] = [];
    let latest!: ReturnType<typeof useConnectionControl>;
    function Harness() {
      const control = useConnectionControl(
        { clientId: "fictional-client", organization: ORG, serviceTypeId: "1500", planId: "92902197" },
        s => statuses.push(s),
        { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: null },
        false,
      );
      latest = control;
      return React.createElement("div", null, control.opening ? "opening" : "idle");
    }
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(React.createElement(Harness)); await tick(); });
    unmount = async () => { await act(async () => { root.unmount(); }); };

    let resolveOpen: ((v: never) => void) | null = null;
    await act(async () => {
      void latest.openSignIn(() => new Promise(resolve => { resolveOpen = resolve as never; }));
      await tick();
    });
    expect(latest.opening).toBe(true);

    // An unrelated run() must neither clear `opening` nor invalidate the in-flight openSignIn attempt.
    await act(async () => {
      await latest.run(async () => undefined);
      await tick();
    });
    expect(latest.opening).toBe(true);

    // Cancel still sees `opening` and invalidates the late opening answer.
    await act(async () => {
      await latest.cancelOpening();
      await tick();
    });
    expect(latest.opening).toBe(false);
    expect(native.sent.map(c => c.command)).toContain("cancel_connection");
    const countBeforeLate = statuses.length;
    await act(async () => {
      resolveOpen!({ state: "waiting", organization: ORG, checked_at_ms: null, source: "", problem: null, began: 22, revision: 22 } as never);
      await tick();
    });
    expect(statuses.length).toBe(countBeforeLate);
  });
});

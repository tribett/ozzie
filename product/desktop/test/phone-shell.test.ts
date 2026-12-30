// Ozzie's frame on a phone (owner decision 2026-12-09, phone-native design, slice 1): four tabs in place of the sidebar,
// More's list of the other pages, Today's answer with what needs you, a finding as a sheet and its note handed to the
// phone's own share sheet; Android's Back closing the sheet, then the note's page, then going back, then leaving. The
// Mac draws none of it: its sidebar, pages and words are pinned here as they were.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { fieldsSaying } from "./field-words.js";
import { nov22Capture, nov22LaterCapture, PEOPLE, TEAMS, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import type { SundayCapture, SundayRead } from "../../../core/src/sunday-capture.js";
import { decide, decisionsStorageKey } from "../../../core/src/sunday-decisions.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import { briefTarget, correctionEntry } from "../../../core/src/finding-feedback.js";
import { withFictionalOperationsOff } from "../../../core/src/fictional-operations.js";

const ORG = "1001";
const native = vi.hoisted(() => ({
  status: null as Record<string, unknown> | null, keychain: null as Record<string, unknown> | null,
  recordings: [] as { organization: string; plan_id: string; completed_at: string; path_id: string }[], saved: new Map<string, unknown>(),
  sent: [] as { command: string; args: Record<string, unknown> }[], phone: false,
  /** What the phone's share sheet answers: shown, a refusal's code (phone_share.rs ShareError), or never an answer. */
  share: "shown" as "shown" | "failed" | "hang",
  /** The page an ozzie:// link asked for, as native keeps it until the page takes it (siri-shortcuts.ts). */
  opened: null as string | null,
  /** What the next live checks read, when not the fictional church's Sunday as first read (nov22LaterCapture, for one). */
  next: null as null | (() => SundayCapture),
  /** The church with "Adding people in Planning Center" switched on, and a second service to choose in Settings. */
  changes: null as string | null, second: false,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    native.sent.push({ command, args });
    switch (command) {
      case "connection_status": return native.status;
      case "check_saved_connection": { native.status = native.keychain ? { ...native.keychain } : null; return native.status; }
      case "list_service_types": return { items: [{ id: "1500", name: "Weekend Service" }, ...(native.second ? [{ id: "1600", name: "East Campus" }] : [])], more: false };
      case "list_upcoming_plans": if (args.serviceTypeId === "1600") return { items: [{ id: "92902333", title: null, series_title: null, dates: "November 22, 2026", sort_date: "2026-11-22T14:30:00Z" }], more: false };
        return { items: [{ id: "92902197", title: null, series_title: null, dates: "November 22, 2026", sort_date: "2026-11-22T14:30:00Z" }], more: false };
      case "dev_defaults": return { clientId: "", organization: "", serviceTypeId: "", planId: "", autopilot: false };
      case "list_sunday_recordings": return native.recordings.filter(r => r.organization === args.organization);
      case "load_sunday_recording": { const c = native.saved.get(String(args.pathId)); if (!c) throw { recording: "not-found" }; return c; }
      case "check_sunday": return { ...withFictionalOperationsOff(native.next?.() ?? nov22Capture()), plan_id: String(args.planId), completed_at: new Date().toISOString() };
      case "background_info": return { fastSchedule: false, probe: false, tickMs: 30_000 };
      case "update_status": return native.phone ? { current: "0.17.2", automatic: false, lastCheckedMs: null, phase: "idle", available: null, problem: null, place: "not-an-app", autopilot: false, probe: false } : null;
      case "phone_on_screen": return true;
      case "notification_permission": return "unknown";
      // A check that finds more people needed waits for the phone to answer before Today shows it.
      case "notify_sunday_attention": return null;
      case "responsibility_list": return [];
      case "model_status": return { configured: false, route: "none", label: "No AI model set up", setup: "no-route" };
      case "managed_offer": return { open: false, reason: "closed" };
      case "planning_center_app": return true;
      case "operations_reads": return false;
      case "voice_status_check": return { status: "ready" };
      case "changes_status": return native.changes ? { organization: native.changes, on: true } : new Promise(() => {});
      case "setup_check": throw "unavailable";
      case "autostart_get": if (native.phone) throw "unavailable"; return false;
      // The phone's share sheet (phone_share.rs): shown, or a closed code; the Mac's answers unavailable and is never asked.
      case "share_note": if (native.share === "hang") return new Promise(() => {}); if (native.share === "shown") return null; throw native.share;
      case "take_opened_page": { const p = native.opened; native.opened = null; return p; }
      default: return new Promise(() => {});
    }
  }),
}));
/** What the page listens for from native, by event name, so a test can say it happened. */
const events = vi.hoisted(() => new Map<string, () => void>());
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async (name: string, handler: () => void) => { events.set(name, handler); return () => {}; }) }));
const back = vi.hoisted(() => ({ handler: null as null | (() => void), registered: 0 }));
vi.mock("@tauri-apps/api/app", () => ({
  onBackButtonPress: vi.fn(async (handler: () => void) => {
    back.registered++;
    back.handler = handler;
    return { unregister: async () => { if (back.handler === handler) back.handler = null; } };
  }),
}));

const dom = installFakeDom();
Object.assign(globalThis.document as object, { visibilityState: "visible" });
const kept = new Map<string, string>();
const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, String(v)); },
  removeItem: (k: string) => { kept.delete(k); }, clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
Object.assign(globalThis, { localStorage: storage });
Object.assign(globalThis.window as object, { localStorage: storage });

type El = { tagName?: string; textContent: string; childNodes: El[]; parentNode: El | null } & Record<string, unknown>;
const all = (n: El): El[] => [n, ...n.childNodes.flatMap(all)];
const page = () => dom.root as unknown as El;
const tick = () => vi.advanceTimersByTimeAsync(0);
const attr = (n: El | undefined, a: string) => (n as unknown as { getAttribute?: (a: string) => string | null } | undefined)?.getAttribute?.(a) ?? null;
const classed = (n: El, c: string) => (attr(n, "class") ?? "").split(/\s+/u).includes(c);
const byClass = (c: string, under: El = page()) => all(under).filter(n => classed(n, c));
const CHECKED = { state: "connected", organization: ORG, checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), source: "Planning Center /oauth/userinfo", problem: null,
  in_use: { organization: ORG, client_id: "", name: "Fictional Grace Church" }, organization_name: "Fictional Grace Church", scopes: "services", revision: 1 };
const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
const NAMES = Object.values(nov22Capture().names);

/** What a person can see: hidden parts left out. */
const shown = (n: El = page()): string => {
  const e = n as unknown as { nodeType: number; nodeValue: string | null; childNodes: El[] };
  if (e.nodeType === 3) return e.nodeValue ?? "";
  if (attr(n, "hidden") != null) return "";
  const block = e.nodeType === 1 && /^(P|LI|H\d|BUTTON|SUMMARY|DIV|SPAN|LABEL|A|OPTION|DT|DD)$/iu.test(String(n.tagName));
  return e.childNodes.map(shown).join("") + (block ? " " : "");
};
/** Words never on a person's screen (AGENTS.md, product language rules), nor a person scored or labelled. */
const FORBIDDEN = /\b(?:skills?|sessions?|agents?|logs?|connectors?|harness|Approve|Block|at risk|drifting|score[ds]?|rank(?:ed|ing)?)\b/u;
/** Ozzie's promise that people are "not ranked" (PEOPLE_ORDER, core's why lines) is the only use of "ranked" allowed. */
const forbidden = (text: string) => text.replace(/\bnot ranked\b/gu, "").match(FORBIDDEN)?.[0] ?? null;

let unmount: (() => Promise<void>) | null = null;
beforeEach(() => {
  vi.resetModules();
  // Just after the fictional church's check, before its Sunday (core fictional-sunday.ts), as the Services tests are.
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-20T15:05:00Z"));
  kept.clear(); native.saved.clear(); native.sent = []; native.status = null; native.share = "shown"; native.opened = null; native.next = null; native.changes = null; native.second = false; events.clear();
  back.handler = null; back.registered = 0;
});
afterEach(async () => {
  await unmount?.(); unmount = null; vi.useRealTimers();
  const { markPhone } = await import("../src/phone.js");
  markPhone({ classList: { add: () => {} } }, MAC);
});
/**
 * Quits Ozzie within a test, so the next `start` opens it afresh as a person opening it again does: only what is kept on
 * the device stays (storage, the saved sign-in and checks); native's own state of the connection starts over.
 */
async function closeApp() {
  await unmount?.(); unmount = null;
  native.status = null; events.clear(); back.handler = null;
  vi.resetModules();
}

/** The person pending on Lyrics blocks out every week: their blockouts can't be checked for Sunday's time, so the check is read in part. */
const repeating = (c: SundayCapture): SundayCapture => ({ ...c, reads: c.reads.map(r => r.collection === "person_blockouts" && r.person_id === "503"
  ? { ...r, body: { data: [{ type: "Blockout", id: "899", attributes: { starts_at: "2026-10-04T13:00:00Z", ends_at: "2026-10-04T17:00:00Z", repeat_frequency: "every_1_week" } }], meta: { count: 1, total_count: 1 } } }
  : r) });

function connected() {
  kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: "1500", planId: "92902197" }));
  const path = `sunday-${ORG}-92902197-1763218810000.json`;
  native.recordings = [{ organization: ORG, plan_id: "92902197", completed_at: "2026-11-15T15:00:10Z", path_id: path }];
  native.saved.set(path, { ...withFictionalOperationsOff(nov22Capture()), kind: "recording" });
  native.keychain = { ...CHECKED };
}

async function start(nav: { userAgent: string; maxTouchPoints: number }, onRender?: () => void) {
  const { markPhone } = await import("../src/phone.js");
  native.phone = markPhone({ classList: { add: () => {} } }, nav);
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { App } = await import("../src/App.js");
  const root = createRoot(dom.root as unknown as Element);
  const app = React.createElement(App);
  await act(async () => { root.render(onRender ? React.createElement(React.Profiler, { id: "phone", onRender }, app) : app); });
  unmount = async () => { await act(async () => { root.unmount(); }); };
  const settle = async (rounds = 6) => {
    for (let i = 0; i < rounds; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      for (let j = 0; j < 5; j++) await act(async () => { await tick(); });
    }
  };
  await settle(20);
  const props = (n: unknown) => (n as Record<string, Record<string, (e: unknown) => void>>)[Object.keys(n as object).find(k => k.startsWith("__reactProps$"))!]!;
  const click = async (n: El) => { await act(async () => { props(n).onClick!({ preventDefault() {}, stopPropagation() {}, currentTarget: n, target: n }); await tick(); }); await settle(); };
  const tabs = () => byClass("phone-tab");
  const tab = (label: string) => tabs().find(t => byClass("phone-tab-label", t)[0]?.textContent === label);
  const current = () => tabs().filter(t => attr(t, "aria-current") === "page").map(t => byClass("phone-tab-label", t)[0]?.textContent);
  const rows = () => byClass("phone-list-row");
  const row = (label: string) => rows().find(r => byClass("phone-list-label", r)[0]?.textContent === label);
  const button = (label: string, under: El = page()) => all(under).find(n => n.tagName === "BUTTON" && n.textContent.trim().startsWith(label));
  const press = async (label: string, under: El = page()) => { const b = button(label, under); expect(b, `a button "${label}"`).toBeDefined(); await click(b!); };
  /** Types into a field as a person does: its words become `value`. */
  const change = async (n: El, value: string) => { await act(async () => { props(n).onChange!({ target: { value }, currentTarget: { value } }); await tick(); }); await settle(); };
  const toggle = async (n: El, checked: boolean) => { await act(async () => { props(n).onChange!({ target: { checked }, currentTarget: { checked } }); await tick(); }); await settle(1); };
  /** Native says something happened (an ozzie:// link, …): the page's listener runs. */
  const emit = async (name: string) => { const h = events.get(name); expect(h, `the page listening for ${name}`).toBeDefined(); await act(async () => { h!(); await tick(); }); await settle(); };
  const pressBack = async () => { const h = back.handler; expect(h, "the page listening for Back").not.toBeNull(); await act(async () => { h!(); await tick(); }); await settle(); };
  const heading = () => all(page()).find(n => n.tagName === "H1")?.textContent ?? "";
  const sheet = () => all(page()).find(n => attr(n, "role") === "dialog" && classed(n, "phone-sheet"));
  const sheetTitle = () => { const s = sheet(); return s ? all(s).find(n => n.tagName === "H2")?.textContent ?? "" : null; };
  return { props, settle, click, change, toggle, emit, tabs, tab, current, rows, row, button, press, pressBack, heading, sheet, sheetTitle };
}
type App = Awaited<ReturnType<typeof start>>;

const TABS = ["Today", "Services", "Visitor cards", "More"];
const MORE = ["Church rules", "Church lists", "What happened", "Keeping watch", "Settings"];

describe("on a phone, four tabs in place of the sidebar", () => {
  for (const [device, nav, kind] of [["an Android phone", PIXEL, "phone-android"], ["an iPhone", IPHONE, "phone-ios"]] as const) {
    it(`on ${device}: Today, Services, Visitor cards and More, each going to its page and marked while it is shown`, async () => {
      connected();
      const app = await start(nav);
      // No sidebar and no Menu: the tabs are the way round.
      expect(all(page()).some(n => n.tagName === "ASIDE" && classed(n, "side"))).toBe(false);
      expect(app.button("Menu")).toBeUndefined();
      expect(byClass(kind).length).toBe(1);
      expect(byClass(kind === "phone-ios" ? "phone-android" : "phone-ios")).toEqual([]);
      const nav_ = all(page()).find(n => n.tagName === "NAV" && classed(n, "phone-tabs"))!;
      expect(attr(nav_, "aria-label")).toBe("Pages");
      expect(app.tabs().map(t => byClass("phone-tab-label", t)[0]?.textContent)).toEqual(TABS);
      expect(app.current()).toEqual(["Today"]);
      expect(app.heading()).toBe("Today");
      // Things to decide are counted on Today's tab, as a screen reader hears them too.
      const badge = byClass("phone-tab-badge", app.tab("Today")!)[0];
      expect(Number(badge?.textContent)).toBeGreaterThan(0);
      expect(shown(app.tab("Today")!)).toMatch(/, \d+ things? to decide/u);
      await app.click(app.tab("Services")!);
      expect(app.current()).toEqual(["Services"]);
      expect(app.heading()).not.toBe("Today");
      const services = app.heading();
      await app.click(app.tab("Visitor cards")!);
      expect(app.current()).toEqual(["Visitor cards"]);
      expect(app.heading()).toBe("Read visitor cards");
      await app.click(app.tab("More")!);
      expect(app.current()).toEqual(["More"]);
      expect(app.heading()).toBe("More");
      await app.click(app.tab("Today")!);
      expect(app.current()).toEqual(["Today"]);
      expect(app.heading()).toBe("Today");
      await app.click(app.tab("Services")!);
      expect(app.heading()).toBe(services);
    }, 60_000);
  }

  it("More lists Church rules, Church lists, What happened, Keeping watch and Settings, each opening its page, with the way back to More", async () => {
    connected();
    const app = await start(IPHONE);
    await app.click(app.tab("More")!);
    // The existing five pages still open their pages. The two getting-started share actions are buttons, not pages.
    expect(app.rows().map(r => byClass("phone-list-label", r)[0]?.textContent))
      .toEqual([...MORE, "Send me the Mac link", "Tell a teammate about Ozzie"]);
    expect(app.rows().map(r => r.tagName)).toEqual([...MORE.map(() => "A"), "BUTTON", "BUTTON"]);
    // What Ozzie reads and that names stay here, at the foot of More as of every page, and the church in use.
    expect(shown()).toContain("The names Ozzie reads stay on this iPhone");
    const seen: string[] = [];
    for (const label of MORE) {
      await app.click(app.row(label)!);
      // Its own page, under More's tab, with More's way back at the top.
      expect(app.heading(), label).not.toBe("More");
      expect(seen, label).not.toContain(app.heading());
      seen.push(app.heading());
      expect(app.current(), label).toEqual(["More"]);
      const top = byClass("phone-back")[0];
      expect(top?.textContent, label).toBe("More");
      // Find and Ask are Today's: not over any other page.
      expect(app.button("Find"), label).toBeUndefined();
      expect(app.button("Ask Ozzie"), label).toBeUndefined();
      await app.click(top!);
      expect(app.heading()).toBe("More");
    }
    // More's tab from a page under it goes back to More's list.
    await app.click(app.row("Settings")!);
    await app.click(app.tab("More")!);
    expect(app.heading()).toBe("More");
  }, 60_000);

  it("says what Ozzie reads, and that the names it reads stay here, at the foot of every page, as the sidebar did", async () => {
    connected();
    const app = await start(PIXEL);
    const foot = () => { const f = byClass("phone-promise"); expect(f.length, app.heading()).toBe(1); return shown(f[0]!); };
    for (const label of TABS) {
      await app.click(app.tab(label)!);
      expect(foot(), label).toMatch(/ The names Ozzie reads stay on this phone\.\s*$/u);
    }
    for (const label of MORE) {
      await app.click(app.tab("More")!);
      await app.click(app.row(label)!);
      expect(foot(), label).toContain("The names Ozzie reads stay on this phone.");
    }
  }, 60_000);
});

describe("Today on a phone: the answer first, then what needs you", () => {
  it("says the answer in one sentence, counts things (never people), says where and when it was read, and lists what needs you", async () => {
    connected();
    const app = await start(PIXEL);
    const answer = byClass("phone-answer")[0]!;
    expect(answer, "the answer card").toBeDefined();
    // First, under the title: before Finish setting up and everything else on Today.
    const today = byClass("phone-today")[0]!;
    expect(today.childNodes.map(n => (attr(n, "class") ?? "").split(" ")[0]).slice(0, 2)).toEqual(["phone-title", "phone-answer"]);
    expect(byClass("phone-answer-q", answer)[0]?.textContent).toMatch(/\?$/u);
    const said = byClass("phone-answer-text", answer)[0]?.textContent ?? "";
    expect(said).toMatch(/^Not yet\. .+ has \d+ things? to decide\.$/u);
    const chips = byClass("phone-chip", answer).map(c => c.textContent);
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) expect(chip).toMatch(/^\d+ (?:things? to decide|worth a look)$/u);
    for (const name of NAMES) expect(shown(answer)).not.toContain(name);
    expect(byClass("phone-answer-src", answer)[0]?.textContent).toMatch(/Checked /u);
    // Needs you, counted; each row opens its finding.
    expect(all(page()).find(n => n.tagName === "H2" && n.textContent.startsWith("Needs you"))).toBeDefined();
    expect(byClass("phone-row").filter(r => classed(r, "is-attn")).length).toBeGreaterThan(0);
    // Each row's words are beside its one button, which says Open and is described by them: no name in a button.
    for (const r of byClass("phone-row")) {
      const buttons = all(r).filter(n => n.tagName === "BUTTON");
      expect(buttons.map(b => b.textContent)).toEqual(["Open"]);
      const said = (attr(buttons[0], "aria-describedby") ?? "").split(" ").map(id => all(page()).find(n => attr(n, "id") === id)?.textContent);
      expect(said[0]).toBe(byClass("phone-row-title", r)[0]!.textContent);
    }
    // Find and Ask are in Today's top bar.
    expect(app.button("Find")).toBeDefined();
    expect(app.button("Ask Ozzie")).toBeDefined();
    expect(forbidden(shown())).toBeNull();
  }, 60_000);
});

/** The titles of Needs you's rows, in order. */
const needsYouTitles = () => byClass("phone-row").filter(r => classed(r, "is-attn") && !classed(r, "is-skipped")).map(r => byClass("phone-row-title", r)[0]!.textContent);
/** Opens the first Needs you row's finding. */
async function openFirst(app: App) {
  const first = byClass("phone-row").find(r => classed(r, "is-attn"));
  expect(first, "a Needs you row").toBeDefined();
  const title = byClass("phone-row-title", first)[0]!.textContent;
  await app.click(byClass("phone-row-open", first)[0]!);
  return title;
}

describe("a finding as a sheet", () => {
  it("opens from its row with why, where from, when and the Church rule, and Skip it, × and the dimmed page each close it", async () => {
    connected();
    const app = await start(IPHONE);
    const title = await openFirst(app);
    const sheet = app.sheet()!;
    expect(sheet, "the sheet").toBeDefined();
    expect(attr(sheet, "aria-modal")).toBe("true");
    expect(byClass("phone-grabber", sheet).length).toBe(1);
    // The finding the row is about, titled as its card on the Services page titles it.
    expect(app.sheetTitle()).toMatch(new RegExp(`^${title.split(":")[0]} `, "u"));
    expect(shown(sheet)).toContain("Why I flagged this");
    const facts = all(sheet).filter(n => n.tagName === "DT").map(n => n.textContent);
    expect(facts.slice(0, 2)).toEqual(["Source", "Checked"]);
    expect(shown(sheet)).toContain("Planning Center");
    for (const label of ["Draft a note", "Skip it", "This isn't right"]) expect(app.button(label, sheet), label).toBeDefined();
    // The one filled button is Draft a note.
    expect(all(sheet).filter(n => n.tagName === "BUTTON" && classed(n, "btn-primary")).map(b => b.textContent)).toEqual(["Draft a note"]);
    expect(forbidden(shown(sheet))).toBeNull();
    // The page under it can't be used while it is open.
    expect(all(page()).find(n => n.tagName === "MAIN")).toBeDefined();
    await app.press("Skip it", sheet);
    expect(app.sheet()).toBeUndefined();
    // Skip it takes the row out of Needs you, to the Skipped line (below: "Skip it" skips until it changes).
    expect(needsYouTitles()).not.toContain(title);
    await openFirst(app);
    await app.click(all(app.sheet()!).find(n => attr(n, "aria-label") === "Close")!);
    expect(app.sheet()).toBeUndefined();
    await openFirst(app);
    await app.click(byClass("phone-sheet-shade")[0]!);
    expect(app.sheet()).toBeUndefined();
  }, 60_000);

  it("a stray tap on the dimmed page never loses words being written: a note, a correction, or an edited note gone back from", async () => {
    connected();
    const app = await start(PIXEL);
    // The shade takes no click at all while there are words to lose.
    const beside = () => expect(app.props(byClass("phone-sheet-shade")[0]!).onClick).toBeUndefined();
    await openFirst(app);
    await app.press("This isn't right", app.sheet()!);
    beside();
    expect(app.sheetTitle()).toBe("This isn't right");
    await app.click(byClass("phone-sheet-back")[0]!);
    await app.press("Draft a note", app.sheet()!);
    beside();
    expect(app.sheetTitle()).toBe("Draft a note");
    const field = () => all(app.sheet()!).find(n => n.tagName === "TEXTAREA")!;
    const pick = byClass("phone-to-pick", app.sheet()!)[0];
    if (pick) await app.click(pick);
    await app.press("Change the wording", app.sheet()!);
    await app.change(field(), "My own words.");
    beside();
    expect(app.props(field()).value).toBe("My own words.");
    await app.click(byClass("phone-sheet-back")[0]!);
    beside();
    expect(app.sheet(), "the edited note is still kept by the sheet").toBeDefined();
    await app.press("Draft a note", app.sheet()!);
    await app.press("Change the wording", app.sheet()!);
    expect(app.props(field()).value).toBe("My own words.");
    await app.click(all(app.sheet()!).find(n => attr(n, "aria-label") === "Close")!);
    expect(app.sheet()).toBeUndefined();
  }, 60_000);

  it("closes when the page changes under it, as an ozzie:// link changes it", async () => {
    connected();
    const app = await start(PIXEL);
    await openFirst(app);
    expect(app.sheet()).toBeDefined();
    native.opened = "sunday";
    await app.emit("ozzie:open-page");
    expect(app.sheet()).toBeUndefined();
    expect(app.current()).toEqual(["Services"]);
    // And Today opens with no sheet over it.
    await app.click(app.tab("Today")!);
    expect(app.sheet()).toBeUndefined();
  }, 60_000);

  it("This isn't right opens the finding's own form in the sheet, with no name in any field's words", async () => {
    connected();
    const app = await start(PIXEL);
    await openFirst(app);
    await app.press("This isn't right", app.sheet()!);
    expect(app.sheetTitle()).toBe("This isn't right");
    expect(shown(app.sheet()!)).toContain("What should Ozzie have seen? (optional)");
    expect(fieldsSaying(page() as never, NAMES)).toEqual([]);
  }, 60_000);
});

describe("\"Skip it\" skips a finding until it changes (owner decision 2026-12-09)", () => {
  const SKIPS = "ozzie.phone.skips.v1";
  const answerText = () => byClass("phone-answer-text")[0]?.textContent ?? "";
  const chips = () => byClass("phone-chip").map(c => c.textContent);
  const todayBadge = (app: App) => { const b = byClass("phone-tab-badge", app.tab("Today")!)[0]; return b ? Number(b.textContent) : 0; };
  const skippedLine = () => byClass("phone-skipped")[0];
  const skippedRows = () => { const s = skippedLine(); return s ? byClass("phone-row", s) : []; };
  const skippedTitles = () => skippedRows().map(r => byClass("phone-row-title", r)[0]!.textContent);
  /** What the app's status line said last (announce.tsx); Ask's own says nothing while Ask is closed. */
  const said = () => all(page()).filter(n => attr(n, "role") === "status" && classed(n, "sr-only")).map(n => n.textContent.trim()).filter(Boolean).join(" | ");
  const things = (n: number) => `${n} ${n === 1 ? "thing" : "things"}`;
  /** Skips the first Needs you row's finding from its sheet. */
  async function skipFirst(app: App) { const title = await openFirst(app); await app.press("Skip it", app.sheet()!); return title; }
  /** "Check Planning Center now" on Services, then back to Today. */
  async function checkNow(app: App) {
    await app.click(app.tab("Services")!);
    await app.press("Check Planning Center now");
    await app.click(app.tab("Today")!);
  }
  /** Opens a row's finding from its row, by the row's title. */
  async function openRow(app: App, title: string) {
    const r = byClass("phone-row").find(x => byClass("phone-row-title", x)[0]?.textContent === title);
    expect(r, title).toBeDefined();
    await app.click(byClass("phone-row-open", r)[0]!);
  }

  it("isn't offered once the plan's last day has passed, where it would never be kept (review of 0506a826, L3)", async () => {
    connected();
    // Read at 11:50 PM on the plan's own Sunday, on the church's clock (New York).
    vi.setSystemTime(new Date("2026-11-23T04:50:00Z"));
    native.next = () => { const c = nov22Capture(); return { ...c, reads: c.reads.map(r => ({ ...r, checked_at: new Date().toISOString() })) }; };
    const app = await start(PIXEL);
    await openFirst(app);
    expect(app.button("Skip it", app.sheet()!)).toBeDefined();
    // Monday, fifteen minutes later, with the sheet still open.
    vi.setSystemTime(new Date("2026-11-23T05:05:00Z"));
    await app.settle();
    expect(app.sheet()).toBeDefined();
    expect(app.button("Skip it", app.sheet()!)).toBeUndefined();
    expect(app.button("This isn't right", app.sheet()!)).toBeDefined();
    // Closed, there is no row to open it from again: a service that has passed counts nowhere (issue 229).
    await app.click(all(app.sheet()!).find(n => attr(n, "aria-label") === "Close")!);
    await app.click(app.tab("Services")!);
    await app.click(app.tab("Today")!);
    expect(byClass("phone-row").filter(r => classed(r, "is-attn"))).toEqual([]);
    expect(app.button("Skip it")).toBeUndefined();
    expect(kept.has(SKIPS)).toBe(false);
  }, 60_000);

  it("moves it out of Needs you to the Skipped line, says so, and the answer, chips and Today's tab count it apart", async () => {
    connected();
    const app = await start(PIXEL);
    const before = { answer: answerText(), chips: chips(), badge: todayBadge(app), rows: needsYouTitles() };
    expect(before.rows.length).toBeGreaterThanOrEqual(2);
    expect(before.badge).toBe(before.rows.length);
    expect(skippedLine()).toBeUndefined();
    const title = await skipFirst(app);
    expect(app.sheet()).toBeUndefined();
    // Said for a screen reader, and the sheet closed.
    expect(said()).toBe("Skipped. It comes back by itself if anything about it changes.");
    expect(needsYouTitles()).toEqual(before.rows.filter(t => t !== title));
    const left = before.rows.length - 1;
    // How many there are, then that one of them is skipped: never read as one more to decide (review of 0506a826, L2).
    expect(answerText()).toBe(`Not yet. Sunday has ${things(before.rows.length)} to decide. You skipped 1 of them.`);
    expect(chips()).toEqual([`${things(left)} to decide`, ...before.chips.filter(c => !/to decide$/u.test(c)), "1 skipped"]);
    // The tab counts only what isn't skipped, as a screen reader hears it too.
    expect(todayBadge(app)).toBe(left);
    expect(shown(app.tab("Today")!)).toContain(`, ${things(left)} to decide`);
    // The Skipped line, below Needs you and Worth a look: its count, and its item's title with Undo, always in view, with
    // nothing to unfold (owner decision 2026-12-09, "always visible, with Undo"; review of 0506a826, L5).
    const line = skippedLine()!;
    expect(byClass("phone-group").at(-1)).toBe(line);
    expect(shown(all(line).find(n => n.tagName === "H2")!).replace(/\s+/gu, " ").trim()).toBe("Skipped1 , 1 item");
    expect(skippedTitles()).toEqual([title]);
    expect(shown(line)).toContain(title);
    expect(all(line).filter(n => n.tagName === "BUTTON").map(b => b.textContent)).toEqual(["Undo", "Open"]);
    expect(all(line).some(n => attr(n, "hidden") !== null || attr(n, "aria-expanded") !== null)).toBe(false);
    // Undo brings it back at once, and everything counts it again.
    await app.press("Undo", skippedLine()!);
    expect(said()).toBe("Back in Needs you.");
    expect(needsYouTitles()).toEqual(before.rows);
    expect(skippedLine()).toBeUndefined();
    expect(answerText()).toBe(before.answer);
    expect(chips()).toEqual(before.chips);
    expect(todayBadge(app)).toBe(before.badge);
    expect(JSON.parse(kept.get(SKIPS)!)).toEqual({ version: 1, skips: [] });
  }, 60_000);

  it("with every decision skipped, never says nothing needs you or that it is covered: it says how many are skipped", async () => {
    connected();
    const app = await start(IPHONE);
    const decisions = needsYouTitles().length;
    for (let i = 0; i < decisions; i++) await skipFirst(app);
    expect(needsYouTitles()).toEqual([]);
    expect(all(page()).find(n => n.tagName === "H2" && n.textContent.startsWith("Needs you"))).toBeUndefined();
    const them = decisions === 1 ? "it for now" : decisions === 2 ? "both for now" : `all ${decisions} for now`;
    expect(answerText()).toBe(`Not yet. Sunday has ${things(decisions)} to decide. You skipped ${them}.`);
    expect(answerText()).not.toMatch(/\bnothing\b|\bcovered\b|\bclear\b/iu);
    expect(chips()).toContain(`${decisions} skipped`);
    expect(chips().some(c => /to decide/u.test(c))).toBe(false);
    // Today's tab has nothing unskipped to count.
    expect(byClass("phone-tab-badge", app.tab("Today")!)).toEqual([]);
    // A Worth a look row skipped too: out of Worth a look, counted with the others.
    const look = byClass("phone-row").find(r => classed(r, "is-look") && !classed(r, "is-skipped"))!;
    expect(look, "a Worth a look row").toBeDefined();
    const lookTitle = byClass("phone-row-title", look)[0]!.textContent;
    await app.click(byClass("phone-row-open", look)[0]!);
    await app.press("Skip it", app.sheet()!);
    // Counted by kind: never as one more to decide.
    expect(answerText()).toBe(`Not yet. Sunday has ${things(decisions)} to decide. You skipped ${them}, and also 1 thing worth a look.`);
    expect(byClass("phone-row").filter(r => classed(r, "is-look")).map(r => byClass("phone-row-title", r)[0]!.textContent)).not.toContain(lookTitle);
    expect(shown(all(skippedLine()!).find(n => n.tagName === "H2")!)).toContain(`, ${decisions + 1} items`);
    // Above 3 the line shows the first 3 and "See all N skipped", which shows the rest; the Worth a look one is last.
    if (decisions + 1 > 3) await app.press(`See all ${decisions + 1} skipped`, skippedLine()!);
    expect(skippedTitles()).toContain(lookTitle);
    // Undo on the Worth a look one: back in Worth a look.
    const row = skippedRows().find(r => byClass("phone-row-title", r)[0]!.textContent === lookTitle)!;
    await app.press("Undo", row);
    expect(said()).toBe("Back in Worth a look.");
    expect(byClass("phone-row").filter(r => classed(r, "is-look")).map(r => byClass("phone-row-title", r)[0]!.textContent)).toContain(lookTitle);
    expect(forbidden(shown())).toBeNull();
  }, 60_000);

  it("shows up to 3 skipped at once, each with Undo; above 3, the first 3 and \"See all N skipped\", which shows the rest (review of 0506a826, L5)", async () => {
    connected();
    const app = await start(PIXEL);
    /** Skips the first row still in Needs you or Worth a look, from its sheet. */
    const skipNext = async () => {
      const r = byClass("phone-row").find(x => classed(x, "is-attn") || classed(x, "is-look"))!;
      await app.click(byClass("phone-row-open", r)[0]!);
      await app.press("Skip it", app.sheet()!);
    };
    const seeAll = () => all(skippedLine()!).find(n => n.tagName === "BUTTON" && /^See all /u.test(n.textContent));
    for (let n = 1; n <= 3; n++) {
      await skipNext();
      expect(skippedRows().length, `${n} skipped`).toBe(n);
      expect(seeAll(), `${n} skipped`).toBeUndefined();
      expect(skippedRows().every(r => app.button("Undo", r)), `${n} skipped, each with Undo`).toBe(true);
    }
    // A fourth (the example church has four findings with a sheet): the first 3, each with Undo, and "See all 4 skipped".
    await skipNext();
    expect(shown(all(skippedLine()!).find(n => n.tagName === "H2")!)).toContain(", 4 items");
    expect(skippedRows().length).toBe(3);
    expect(seeAll()?.textContent).toBe("See all 4 skipped");
    const first = skippedTitles();
    const doc = document as unknown as { keepsFocus: boolean };
    doc.keepsFocus = true;
    try {
      await app.click(seeAll()!);
      expect(skippedRows().length).toBe(4);
      expect(skippedTitles().slice(0, 3)).toEqual(first);
      expect(seeAll()).toBeUndefined();
      // The keyboard goes to the first row it showed (compared as true or false: a failing match would print the page).
      const at = dom.focused() as unknown as El | null;
      expect(at === byClass("phone-row-open", skippedRows()[3]!)[0], at ? `${attr(at, "class")} "${at.textContent}"` : "nothing").toBe(true);
    } finally { doc.keepsFocus = false; }
    // Undo down to 3: all 3 in view, nothing to unfold.
    const fourth = skippedTitles()[3]!;
    await app.press("Undo", skippedRows()[3]!);
    expect(skippedRows().length).toBe(3);
    expect(seeAll()).toBeUndefined();
    // Skipped again, above 3 again: the first 3 and "See all 4 skipped" once more.
    await openRow(app, fourth);
    await app.press("Skip it", app.sheet()!);
    expect(skippedRows().length).toBe(3);
    expect(seeAll()?.textContent).toBe("See all 4 skipped");
    expect(forbidden(shown())).toBeNull();
  }, 90_000);

  it("opened from the Skipped line, its own sheet says it is skipped, with Undo, which brings it back at once", async () => {
    connected();
    const app = await start(PIXEL);
    const title = await skipFirst(app);
    await app.click(byClass("phone-row-open", skippedRows()[0]!)[0]!);
    const sheet = app.sheet()!;
    expect(sheet, "the sheet").toBeDefined();
    expect(app.sheetTitle()).toMatch(new RegExp(`^${title.split(":")[0]} `, "u"));
    // Its normal sheet: why, where from and when, Draft a note and This isn't right; and that it is skipped, with Undo.
    expect(shown(sheet)).toContain("Why I flagged this");
    expect(app.button("Draft a note", sheet)).toBeDefined();
    expect(app.button("This isn't right", sheet)).toBeDefined();
    expect(app.button("Skip it", sheet)).toBeUndefined();
    expect(shown(sheet)).toContain("Skipped. It comes back by itself if anything about it changes.");
    const undo = app.button("Undo", sheet)!;
    expect(undo.textContent).toBe("Undo");
    await app.click(undo);
    expect(said()).toBe("Back in Needs you.");
    // Back at once: the sheet stays on it, offering Skip it again; Today has it in Needs you.
    expect(app.sheet()).toBeDefined();
    expect(app.button("Skip it", app.sheet()!)).toBeDefined();
    expect(shown(app.sheet()!)).not.toContain("Skipped.");
    await app.click(all(app.sheet()!).find(n => attr(n, "aria-label") === "Close")!);
    expect(needsYouTitles()).toContain(title);
    expect(skippedLine()).toBeUndefined();
  }, 60_000);

  it("after Undo in its sheet, closing it takes the keyboard to its row, back in Needs you (review of 0506a826, L4)", async () => {
    connected();
    const app = await start(PIXEL);
    const title = await skipFirst(app);
    // Where the keyboard goes is kept for this test only (the fake page keeps none otherwise).
    const doc = document as unknown as { keepsFocus: boolean };
    doc.keepsFocus = true;
    try {
      // A tap on the row puts the keyboard on its button, as Android's WebView does; the sheet returns it there on closing.
      const open = byClass("phone-row-open", skippedRows()[0]!)[0]!;
      (open as unknown as { focus(): void }).focus();
      await app.click(open);
      await app.press("Undo", app.sheet()!);
      await app.click(all(app.sheet()!).find(n => attr(n, "aria-label") === "Close")!);
      expect(app.sheet()).toBeUndefined();
      // That row is gone with the Skipped line: the keyboard is on the item's row in Needs you instead.
      const row = byClass("phone-row").find(r => !classed(r, "is-skipped") && byClass("phone-row-title", r)[0]?.textContent === title);
      expect(row, "its row, back in Needs you").toBeDefined();
      // Compared as true or false: a failing match of two elements would print the whole page.
      const at = dom.focused() as unknown as El | null;
      const on = at ? `${attr(at, "class") ?? at.tagName} "${at.textContent.slice(0, 60)}", on the page: ${(document as unknown as { contains(n: unknown): boolean }).contains(at)}` : "nothing";
      expect(at === byClass("phone-row-open", row)[0], on).toBe(true);
    } finally { doc.keepsFocus = false; }
  }, 60_000);

  it("is kept on this phone by ids, a date and a print, never a name, and is still skipped when Ozzie opens again and checks", async () => {
    connected();
    const title = await skipFirst(await start(PIXEL));
    const stored = kept.get(SKIPS)!;
    for (const name of NAMES.flatMap(n => [n, ...n.split(" ")])) expect(stored, name).not.toContain(name);
    const skips = (JSON.parse(stored) as { version: number; skips: Record<string, unknown>[] }).skips;
    expect(skips).toEqual([{ church: '["church","1001"]', plan_id: "92902197", plan_date: "2026-11-22", key: expect.stringMatching(/^\["need",/u) as unknown,
      print: expect.stringMatching(/^[0-9a-z]+-[0-9a-z]+$/u) as unknown, at: expect.any(String) as unknown }]);
    await closeApp();
    // Opened again within the hour, this harness shows no check until one is made (its native answers the sign-in check at
    // once, before a saved check is shown). A check of the same facts: still skipped, and the skip kept as it was.
    const app = await start(PIXEL);
    await checkNow(app);
    expect(needsYouTitles().length).toBeGreaterThan(0);
    expect(needsYouTitles()).not.toContain(title);
    expect(skippedTitles()).toEqual([title]);
    expect(kept.get(SKIPS)).toBe(stored);
  }, 60_000);

  it("comes back by itself when a later check finds something changed about it, and stays skipped while nothing did", async () => {
    connected();
    const app = await start(PIXEL);
    const rows = needsYouTitles();
    const greeter = rows.find(t => t.startsWith("Greeter"))!, nursery = rows.find(t => t.startsWith("Nursery"))!;
    expect([greeter, nursery].every(Boolean)).toBe(true);
    for (const t of [greeter, nursery]) { await openRow(app, t); await app.press("Skip it", app.sheet()!); }
    expect(skippedTitles().sort()).toEqual([greeter, nursery].sort());
    const both = kept.get(SKIPS);
    // Two hours on, the check on screen is out of date (it says nothing of either role then): nothing is forgotten for it.
    vi.setSystemTime(new Date("2026-11-20T17:15:30Z"));
    await app.click(app.tab("Services")!);
    await app.click(app.tab("Today")!);
    expect(kept.get(SKIPS)).toBe(both);
    // Read again: Nursery's volunteer has declined and two are needed; Greeter is as it was.
    native.next = nov22LaterCapture;
    await checkNow(app);
    expect(needsYouTitles().filter(t => t.startsWith("Nursery")).length).toBe(1);
    expect(skippedTitles()).toEqual([greeter]);
    expect(answerText()).toBe("Not yet. Sunday has 2 things to decide. You skipped 1 of them.");
    expect(todayBadge(app)).toBe(1);
    // Forgotten for good: only Greeter's skip is kept, so Nursery's never hides again when its facts change back.
    const keys = (JSON.parse(kept.get(SKIPS)!) as { skips: { key: string }[] }).skips.map(s => s.key);
    expect(keys).toEqual([JSON.stringify(["need", "7593350", "Greeter"])]);
    vi.setSystemTime(new Date("2026-11-20T17:20:30Z"));
    native.next = () => { const c = nov22Capture(); c.reads = c.reads.map(r => ({ ...r, checked_at: "2026-11-20T17:20:00Z" })); return c; };
    await checkNow(app);
    expect(needsYouTitles().some(t => t.startsWith("Nursery"))).toBe(true);
    expect(skippedTitles()).toEqual([greeter]);
  }, 90_000);

  // Round 2 of the review, L: a church whose every check is read in part (one repeating blockout) had no skip forgotten,
  // so a changed item showed, then hid again by itself when its facts changed back.
  it("read in part, a check showing it changed forgets its skip for good: changed back, it shows", async () => {
    connected();
    const app = await start(PIXEL);
    const nursery = needsYouTitles().find(t => t.startsWith("Nursery"))!;
    expect(nursery).toBeTruthy();
    await openRow(app, nursery);
    await app.press("Skip it", app.sheet()!);
    expect(skippedTitles()).toEqual([nursery]);
    // Read in part two hours on: Nursery's volunteer has declined and two are needed.
    vi.setSystemTime(new Date("2026-11-20T17:15:30Z"));
    await app.click(app.tab("Services")!);
    await app.click(app.tab("Today")!);
    native.next = () => repeating(nov22LaterCapture());
    await checkNow(app);
    // A repeating blockout stands from check to check, so the answer names it (owner decision 2026-12-09).
    expect(answerText(), shown(byClass("phone-answer")[0]!)).toMatch(/ Ozzie couldn't check 1 person's repeating blockouts\.$/u);
    expect(needsYouTitles().filter(t => t.startsWith("Nursery")).length).toBe(1);
    expect(skippedLine()).toBeUndefined();
    expect((JSON.parse(kept.get(SKIPS)!) as { skips: unknown[] }).skips).toEqual([]);
    // Read in part again, its facts back as they were when skipped: it shows, never hidden again by itself.
    vi.setSystemTime(new Date("2026-11-20T17:20:30Z"));
    native.next = () => { const c = repeating(nov22Capture()); return { ...c, reads: c.reads.map(r => ({ ...r, checked_at: "2026-11-20T17:20:00Z" })) }; };
    await checkNow(app);
    expect(needsYouTitles()).toContain(nursery);
    expect(skippedLine()).toBeUndefined();
  }, 90_000);

  it("never applies one church's skip, or the example's, to another church's plan, even with the same plan and role", async () => {
    connected();
    const title = await skipFirst(await start(PIXEL));
    const stored = JSON.parse(kept.get(SKIPS)!) as { version: number; skips: { church: string }[] };
    await closeApp();
    for (const church of ['["church","2002"]', '["fictional","1001"]']) {
      kept.set(SKIPS, JSON.stringify({ ...stored, skips: stored.skips.map(s => ({ ...s, church })) }));
      await checkNow(await start(PIXEL));
      expect(needsYouTitles(), church).toContain(title);
      expect(skippedLine(), church).toBeUndefined();
      await closeApp();
    }
  }, 90_000);

  it("the example church's skips last for the visit only: nothing is written, and leaving the example forgets them", async () => {
    const app = await start(PIXEL);
    // A phone's welcome (getting started 1, owner decisions 2026-12-09) opens the example on Today.
    await app.press("Look around an example church");
    await app.click(app.tab("Today")!);
    const title = await skipFirst(app);
    expect(skippedTitles()).toEqual([title]);
    expect(answerText()).toMatch(/ to decide\. You skipped 1 of them\.$/u);
    expect(kept.has(SKIPS)).toBe(false);
    await app.press("Leave the example");
    const again = app.button("Look around an example church") ?? app.button("See the example church") ?? app.button("See an example church");
    expect(again, "a way back into the example").toBeDefined();
    await app.click(again!);
    await app.click(app.tab("Today")!);
    expect(skippedLine()).toBeUndefined();
    expect(needsYouTitles()).toContain(title);
    expect(kept.has(SKIPS)).toBe(false);
  }, 60_000);

  it("puts no name in any button or field: each Undo says Undo and points at its title; no forbidden word", async () => {
    connected();
    const app = await start(PIXEL);
    await skipFirst(app);
    await skipFirst(app);
    expect(skippedRows().length).toBe(2);
    for (const r of skippedRows()) {
      const buttons = all(r).filter(n => n.tagName === "BUTTON");
      expect(buttons.map(b => b.textContent)).toEqual(["Undo", "Open"]);
      for (const b of buttons) {
        const describedBy = (attr(b, "aria-describedby") ?? "").split(" ").map(id => all(page()).find(n => attr(n, "id") === id)?.textContent);
        expect(describedBy[0]).toBe(byClass("phone-row-title", r)[0]!.textContent);
      }
    }
    const buttonsSayNoName = () => {
      for (const b of all(page()).filter(n => n.tagName === "BUTTON")) for (const name of NAMES) {
        expect(b.textContent, name).not.toContain(name);
        expect(attr(b, "aria-label") ?? "", name).not.toContain(name);
      }
    };
    buttonsSayNoName();
    expect(fieldsSaying(page() as never, NAMES)).toEqual([]);
    expect(forbidden(shown())).toBeNull();
    await app.click(byClass("phone-row-open", skippedRows()[0]!)[0]!);
    buttonsSayNoName();
    expect(fieldsSaying(page() as never, NAMES)).toEqual([]);
    expect(forbidden(shown(app.sheet()!))).toBeNull();
  }, 60_000);
});

// A read that failed is said as not checked, never as none (MASTER-SPEC §2): a check out of date (read more than 30
// minutes ago) shows no decisions at all, and one that couldn't read a part may show fewer than there are.
describe("Today's answer on a check out of date or not fully read: never none, never covered", () => {
  const SKIPS = "ozzie.phone.skips.v1";
  const OUT_OF_DATE = "This check is out of date, so it isn't a current picture.";
  const NOT_FULL = "Part of this Sunday couldn't be checked, so this isn't a full picture.";
  const ONE_REPEATING = "Ozzie couldn't check 1 person's repeating blockouts.";
  const answer = () => byClass("phone-answer")[0]!;
  const answerText = () => byClass("phone-answer-text")[0]?.textContent ?? "";
  const chips = () => byClass("phone-chip").map(c => c.textContent);
  /** Today's tab: its badge and what a screen reader hears after its name. */
  const todayCount = (app: App) => { const t = app.tab("Today")!; return { badge: byClass("phone-tab-badge", t).map(b => b.textContent), said: byClass("sr-only", t).map(s => s.textContent) }; };
  const skippedTitles = () => { const s = byClass("phone-skipped")[0]; return s ? byClass("phone-row-title", s).map(r => r.textContent) : []; };
  /**
   * Never none, never covered, never a zero to decide: the answer, Today's calm line, the chips and Today's tab. (The page
   * may say what Ozzie won't call covered: "Ozzie won't call Sunday covered until every part is read.") `named`: the gaps
   * that stand from check to check, named after the answer that nothing in what was read needs a decision (owner decision
   * 2026-12-09), which says what was read, never all of it.
   */
  function neverNone(app: App, named?: string) {
    if (named) expect(answerText()).toBe(`Nothing in what was read needs a decision. ${named}`);
    expect(named ? answerText().slice("Nothing in what was read needs a decision.".length) : answerText())
      .not.toMatch(/\bnothing\b|\bcovered\b|\bclear\b|\b0 things\b/iu);
    expect(shown(page())).not.toMatch(/Nothing (?:on \w+|in your services) needs a decision|\b0 things to decide\b/u);
    expect(chips().filter(c => /^0\b|to decide/u.test(c))).toEqual([]);
    expect(todayCount(app)).toEqual({ badge: [], said: [] });
    // The answer marked as Worth a look marks what is uncertain (MASTER-SPEC §2), not as an all-clear.
    expect(classed(answer(), "is-look")).toBe(true);
  }
  async function goStale(app: App) {
    vi.setSystemTime(new Date("2026-11-20T17:15:30Z"));
    await app.click(app.tab("Services")!);
    await app.click(app.tab("Today")!);
  }

  for (const device of [PIXEL, IPHONE]) it(`out of date, on ${device === PIXEL ? "Android" : "an iPhone"}: says so, and never that nothing needs a decision`, async () => {
    connected();
    const app = await start(device);
    expect(answerText()).toMatch(/^Not yet\. Sunday has \d things to decide\.$/u);
    expect(classed(answer(), "is-look")).toBe(false);
    await goStale(app);
    expect(answerText()).toBe(OUT_OF_DATE);
    neverNone(app);
  }, 60_000);

  it("not fully read: says part couldn't be checked, never that nothing needs a decision", async () => {
    const failing = (): SundayCapture => {
      const c = nov22Capture();
      c.reads = c.reads.map(r => { if (r.collection !== "needed_positions") return r; const t: SundayRead = { ...r, outcome: "timeout" }; delete t.body; return t; });
      return c;
    };
    native.next = failing;
    connected();
    const app = await start(PIXEL);
    expect(answerText()).toBe(NOT_FULL);
    neverNone(app);
  }, 60_000);

  // Round 2 of the review, M: a check that read every Services collection but not all of someone's blockouts (one that
  // repeats can't be placed on Sunday's time) is partial without anything failed or Worth a look to say so. A repeating
  // blockout stands from check to check, so the answer names it after what was read (owner decision 2026-12-09).
  it("read in part with nothing failed and nothing known to decide: nothing in what was read, then the gap that stands, never that nothing needs a decision", async () => {
    // Every role filled: Planning Center reports no open positions.
    native.next = () => repeating({ ...nov22Capture(), reads: nov22Capture().reads.map(r => r.collection === "needed_positions"
      ? { ...r, body: { data: [], meta: { count: 0, total_count: 0 } } } : r) });
    connected();
    const app = await start(IPHONE);
    neverNone(app, ONE_REPEATING);
  }, 60_000);
  it("read in part with things to decide: the count, then the gap that stands", async () => {
    native.next = () => repeating(nov22Capture());
    connected();
    await start(PIXEL);
    expect(answerText()).toMatch(/^Not yet\. Sunday has \d things to decide\. /u);
    expect(answerText().endsWith(` decide. ${ONE_REPEATING}`), answerText()).toBe(true);
    expect(classed(answer(), "is-attn")).toBe(true);
  }, 60_000);
  it("a Services read that failed beside a gap that stands: part couldn't be checked, as before", async () => {
    // Every role filled, someone's blockouts repeat, and one person's blockouts didn't finish reading: a Services read.
    native.next = () => {
      const c = repeating({ ...nov22Capture(), reads: nov22Capture().reads.map(r => r.collection === "needed_positions"
        ? { ...r, body: { data: [], meta: { count: 0, total_count: 0 } } } : r) });
      let once = false;
      c.reads = c.reads.map(r => { if (once || r.collection !== "person_blockouts" || r.person_id === "503") return r; once = true; const t: SundayRead = { ...r, outcome: "timeout" }; delete t.body; return t; });
      return c;
    };
    connected();
    const app = await start(IPHONE);
    expect(answerText()).toBe(NOT_FULL);
    neverNone(app);
  }, 60_000);
  // Review of ce3a5226, L2 and L4: with kids teams in Church rules, Blake's background-check read beside Cameron's repeating
  // blockout, every Services read whole. Only a read that ends the same way on every check is named; one that may finish
  // next time, or none made for him (in a live check, a kids team marked after it), keeps the general words.
  const blakes = (r: SundayRead) => r.collection === "people_background_checks" && r.people_person_id === PEOPLE.nurseryConfirmed;
  const blakeAs: [string, (r: SundayRead) => SundayRead[], string][] = [
    ["took too long", r => { const t: SundayRead = { ...r, outcome: "timeout" }; delete t.body; return [t]; }, NOT_FULL],
    ["not made", () => [], NOT_FULL],
    ["denied", r => { const t: SundayRead = { ...r, outcome: "denied" }; delete t.body; return [t]; },
      "Ozzie couldn't check 1 person's repeating blockouts and 1 person's background check."],
  ];
  for (const [name, read, said] of blakeAs) it(`kids teams, Blake's background-check read ${name}, beside a repeating blockout: ${said === NOT_FULL ? "the general words" : "named"}`, async () => {
    kept.set("ozzie.rules.v1", JSON.stringify({ sundayLeads: [], checkInAfterSundaysInARow: 3,
      kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] }));
    native.next = () => { const c = repeating(withFictionalBackgroundChecks(nov22Capture())); return { ...c, reads: c.reads.flatMap(r => blakes(r) ? read(r) : [r]) }; };
    connected();
    await start(PIXEL);
    expect(answerText().endsWith(` ${said}`) || answerText() === said, answerText()).toBe(true);
    if (said === NOT_FULL) expect(answerText()).not.toContain("Ozzie couldn't check");
  }, 60_000);

  it("out of date with skips: counts what is still skipped, says it is out of date, and forgets no skip", async () => {
    connected();
    const app = await start(PIXEL);
    const greeter = needsYouTitles().find(t => t.startsWith("Greeter"))!;
    const streak = byClass("phone-row").filter(r => classed(r, "is-look")).map(r => byClass("phone-row-title", r)[0]!.textContent).find(t => /in a row\.$/u.test(t))!;
    expect([greeter, streak].every(Boolean)).toBe(true);
    for (const t of [greeter, streak]) {
      await app.click(byClass("phone-row-open", byClass("phone-row").find(r => byClass("phone-row-title", r)[0]?.textContent === t))[0]!);
      await app.press("Skip it", app.sheet()!);
    }
    const both = kept.get(SKIPS);
    await goStale(app);
    // Out of date, the check shows no decisions, so Greeter's skip has nothing to stand for; the streak is as it was.
    expect(skippedTitles()).toEqual([streak]);
    // Every Worth a look counted, those not skipped too (review of 0506a826, L2), then that one of them is skipped.
    const open = Number(/^(\d+) worth a look$/u.exec(chips().find(c => /worth a look$/u.test(c)) ?? "0 worth a look")![1]);
    expect(open, "Worth a look not skipped: at least the out-of-date check itself").toBeGreaterThan(0);
    expect(answerText()).toBe(`Sunday has ${open + 1} things worth a look. You skipped 1 of them. ${OUT_OF_DATE}`);
    expect(chips()).toContain("1 skipped");
    neverNone(app);
    expect(kept.get(SKIPS)).toBe(both);
  }, 90_000);
});

describe("a note from the sheet, handed to the phone's own share sheet", () => {
  /** Opens the first finding whose note goes to someone, and chooses the first person offered. */
  async function note(app: App) {
    await openFirst(app);
    await app.press("Draft a note", app.sheet()!);
    expect(app.sheetTitle()).toBe("Draft a note");
    const sheet = app.sheet()!;
    const people = byClass("phone-to-pick", sheet);
    if (people.length) {
      // Several: listed in the Services page's order and words, none chosen for the person.
      expect(shown(sheet)).toContain("Grouped by what Ozzie found, alphabetical within each group, not ranked.");
      expect(people.every(p => attr(p, "aria-pressed") === "false")).toBe(true);
      expect(app.button("Looks good — I'll send it", sheet)).toBeUndefined();
      // No name in a field's words, nor in a button's: the choice is buttons saying Choose, beside the names (M1a).
      expect(all(sheet).some(n => n.tagName === "INPUT")).toBe(false);
      expect(people.map(p => p.textContent)).toEqual(people.map(() => "Choose"));
      for (const name of NAMES) for (const b of all(page()).filter(n => n.tagName === "BUTTON")) expect(b.textContent, name).not.toContain(name);
      await app.click(people[0]!);
      expect(attr(byClass("phone-to-pick", app.sheet()!)[0]!, "aria-pressed")).toBe("true");
    }
    return app.sheet()!;
  }

  for (const [device, nav, phoneWord] of [["an Android phone", PIXEL, "phone"], ["an iPhone", IPHONE, "iPhone"]] as const) {
    it(`on ${device}: Looks good — I'll send it marks it and hands the note's words to the share sheet; Ozzie sends nothing`, async () => {
      connected();
      const app = await start(nav);
      const sheet = await note(app);
      const body = byClass("draft-body", sheet)[0]!;
      const words = body.childNodes.map(p => p.textContent).join("\n\n");
      expect(words.length).toBeGreaterThan(0);
      expect(app.button("Change the wording", sheet)).toBeDefined();
      expect(app.button("Copy draft", sheet)).toBeUndefined();
      expect(shown(sheet)).toContain(`Opens your ${phoneWord}'s share sheet so you can choose how to send the note. Ozzie never sends it.`);
      const thisWord = phoneWord === "iPhone" ? "This iPhone" : "This phone";
      expect(shown(sheet)).toContain(`${thisWord} also notes that you said you'd ask, so this page and Today show it. Nothing changes in Planning Center.`);
      expect(forbidden(shown(sheet))).toBeNull();
      const before = native.sent.length;
      await app.press("Looks good — I'll send it", sheet);
      const asked = native.sent.slice(before).filter(s => s.command === "share_note");
      expect(asked).toEqual([{ command: "share_note", args: { text: words } }]);
      // Nothing else was handed anywhere: no draft opened in another app, no change got ready for Planning Center (the
      // app's own reads go on as ever, so only what could send or change is looked for).
      expect(native.sent.slice(before).map(s => s.command).filter(c => /share|send|draft|change_|mail|message|clipboard/u.test(c))).toEqual(["share_note"]);
      // Marked, as the Services page's note marks it, with its Undo: one mark.
      expect(shown(app.sheet()!)).toMatch(/ you said you'd ask /u);
      expect(byClass("asked-line", app.sheet()!).length).toBe(1);
      expect(app.button("Undo", app.sheet()!)).toBeDefined();
      // Pressed again (a share sheet closed by mistake): handed over again, and still the one mark.
      await app.press("Looks good — I'll send it", app.sheet()!);
      expect(native.sent.slice(before).filter(s => s.command === "share_note").length).toBe(2);
      expect(byClass("asked-line", app.sheet()!).length).toBe(1);
    }, 60_000);
  }

  it("when the share sheet doesn't open, says so and offers Copy draft instead", async () => {
    connected();
    native.share = "failed";
    const app = await start(PIXEL);
    const sheet = await note(app);
    await app.press("Looks good — I'll send it", sheet);
    const alert = all(app.sheet()!).find(n => attr(n, "role") === "alert")!;
    expect(shown(alert)).toContain("Your phone's share sheet didn't open. You can copy the note instead.");
    expect(app.button("Copy draft", alert)).toBeDefined();
    // The press made the mark, as it always has (marked on press): one, with its Undo, whatever the share sheet did.
    expect(byClass("asked-line", app.sheet()!).length).toBe(1);
  }, 60_000);

  it("a share sheet that never answers: one at a time, then after 10 seconds the note can be copied instead", async () => {
    connected();
    native.share = "hang";
    const app = await start(IPHONE);
    const sheet = await note(app);
    const asked = () => native.sent.filter(s => s.command === "share_note").length;
    await app.press("Looks good — I'll send it", sheet);
    // A second tap while the first is on its way asks nothing more of the phone.
    await app.press("Looks good — I'll send it", app.sheet()!);
    expect(asked()).toBe(1);
    expect(all(app.sheet()!).find(n => attr(n, "role") === "alert")).toBeUndefined();
    await app.settle(10);
    const alert = all(app.sheet()!).find(n => attr(n, "role") === "alert")!;
    expect(alert, "said once 10 seconds have gone by").toBeDefined();
    expect(shown(alert)).toContain("Your iPhone's share sheet didn't open. You can copy the note instead.");
    expect(app.button("Copy draft", alert)).toBeDefined();
    // And it can be tried again.
    await app.press("Looks good — I'll send it", app.sheet()!);
    expect(asked()).toBe(2);
  }, 60_000);

  it("the example church's note marks nothing, so says nothing of a mark, and still hands its words over", async () => {
    const app = await start(PIXEL);
    // A phone's welcome (getting started 1, owner decisions 2026-12-09) opens the example on Today.
    await app.press("Look around an example church");
    await app.click(app.tab("Today")!);
    const sheet = await note(app);
    expect(shown(sheet)).toContain("Opens your phone's share sheet so you can choose how to send the note");
    expect(shown(sheet)).not.toContain("also marked");
    expect(shown(sheet)).not.toContain("also notes");
    await app.press("Looks good — I'll send it", sheet);
    expect(native.sent.filter(s => s.command === "share_note").length).toBe(1);
    expect(shown()).not.toContain("Marked “Looks good");
    expect(byClass("asked-line")).toEqual([]);
    expect(app.button("Undo")).toBeUndefined();
  }, 60_000);
});

describe("Today no longer having the finding while the person is writing (issue 147)", () => {
  const GONE = "Today no longer lists this. It may already be taken care of, or the check may be out of date. What you wrote stays here until you close this.";
  const CHANGED = "This has changed since you started writing. What you wrote stays here until you close this. Today shows how it is now.";
  const STOPPED = "You asked Ozzie to stop flagging this, so Today no longer lists it. What you wrote stays here until you close this.";
  const announcement = () => all(page()).filter(n => attr(n, "role") === "status" && classed(n, "sr-only")).map(n => n.textContent).join("");
  // Read the live region at each React commit, before settling the check can expire its words.
  async function startListening() {
    const warnings: string[] = [];
    let last = "";
    const app = await start(PIXEL, () => {
      const words = announcement();
      // Compare the raw line first so the announcer's repeat mark counts as another utterance.
      const spoken = words.replace(/\u00a0$/u, "");
      if (words !== last && [GONE, CHANGED, STOPPED].includes(spoken)) warnings.push(spoken);
      last = words;
    });
    return { app, warnings };
  }
  /** Every open role filled in Planning Center since. */
  const covered = () => { const c = nov22Capture(); for (const r of c.reads) { r.checked_at = new Date().toISOString(); if (r.collection === "needed_positions") for (const n of (r.body as { data: { attributes: { quantity: number } }[] }).data) n.attributes.quantity = 0; } return c; };
  const original = () => {
    const c = nov22Capture();
    for (const r of c.reads) r.checked_at = new Date().toISOString();
    return c;
  };
  const renamed = () => {
    const c = original();
    c.names[PEOPLE.riley] = "New name";
    return c;
  };
  /** The hour's own check, with the sheet still open over Today. */
  async function hourly(app: App, during?: () => void) {
    const checks = () => native.sent.filter(s => s.command === "check_sunday").length, before = checks();
    vi.setSystemTime(new Date(Date.now() + (during ? 56 : 60) * 60_000));
    for (let i = 0; i < 20 && checks() === before; i++) {
      await app.settle(4);
      during?.();
      vi.setSystemTime(new Date(Date.now() + 60_000));
    }
    expect(checks(), "the hour's check").toBeGreaterThan(before);
    await app.settle();
  }
  async function openGreeter(app: App) {
    const r = byClass("phone-row").find(x => byClass("phone-row-title", x)[0]?.textContent.startsWith("Greeter"))!;
    expect(r, "Greeter on Today").toBeDefined();
    await app.click(byClass("phone-row-open", r)[0]!);
  }
  const field = (app: App, tag: string) => all(app.sheet()!).find(n => n.tagName === tag) as unknown as El & { value?: string };

  function expectReadOnly(app: App, words: string) {
    const input = byClass("input", app.sheet()!)[0]!;
    expect(input.value).toBe(words);
    expect(attr(input, "readOnly")).not.toBeNull();
    expect(attr(input, "disabled")).toBeNull();
    expect(field(app, "FORM")).toBeUndefined();
    expect(app.button("Never mind", app.sheet()!)).toBeUndefined();
  }

  async function submitForm(app: App) {
    const { act } = await import("react");
    await act(async () => { app.props(field(app, "FORM")).onSubmit!({ preventDefault() {} }); await tick(); });
    await app.settle();
  }

  async function showSaved(app: App) {
    await app.click(app.tab("Services")!);
    await app.press("Show the last saved check");
    expect(shown().includes("Saved copy of the check")).toBe(true);
    await app.click(app.tab("Today")!);
  }

  async function switchChurch(app: App) {
    native.next = () => {
      native.status = { ...CHECKED, revision: 2, organization: "2002", organization_name: "Second Church",
        in_use: { organization: "2002", client_id: "", name: "Second Church" } };
      return { ...nov22Capture(), organization: "2002" };
    };
    await hourly(app);
  }

  function expectCleared(app: App, words: string) {
    expect(app.sheet() === undefined, "sheet closed").toBe(true);
    const contents = [page().textContent, ...all(page()).map(n => n.value)].join(" ");
    for (const text of [words, ...NAMES]) expect(contents).not.toContain(text);
  }

  // On an iPhone a tap leaves the keyboard with the page itself. A sheet closed by another church's check or lost access
  // isn't about its row: the keyboard stays there.
  const keyboardOnPage = () => {
    const doc = document as unknown as { keepsFocus: boolean; activeElement: unknown };
    doc.keepsFocus = true;
    onTestFinished(() => { doc.keepsFocus = false; });
    doc.activeElement = document.body;
  };

  it("clears the open note and its edits when the next check belongs to another church", async () => {
    connected();
    const app = await start(PIXEL);
    keyboardOnPage();
    await openGreeter(app);
    await app.press("Draft a note", app.sheet()!);
    const person = byClass("phone-to-pick", app.sheet()!)[0];
    if (person) await app.click(person);
    await app.press("Change the wording", app.sheet()!);
    const words = "Please arrive by nine.";
    await app.change(field(app, "TEXTAREA"), words);
    expect(field(app, "TEXTAREA").value).toBe(words);
    await switchChurch(app);
    expectCleared(app, words);
    expect((dom.focused() as unknown) === document.body).toBe(true);
  }, 120_000);

  it.each(["disconnected", "invalid-token", "scope-mismatch"])("clears the correction on access loss (%s), leaving the saved check available", async reason => {
    connected();
    const app = await start(PIXEL);
    keyboardOnPage();
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    const words = "Both entrances are covered.";
    await app.change(byClass("input", app.sheet()!)[0]!, words);
    expect(byClass("input", app.sheet()!)[0]!.value).toBe(words);
    native.keychain = null;
    native.status = { state: reason === "disconnected" ? reason : "failed", organization: "", checked_at_ms: null,
      source: "", problem: reason === "disconnected" ? null : reason, revision: 2 };
    await app.settle();
    expect(app.sheet() === undefined, "sheet closed").toBe(true);
    expect((dom.focused() as unknown) === document.body).toBe(true);
    await showSaved(app);
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    expect(byClass("input", app.sheet()!)[0]!.value).toBe("");
  }, 120_000);

  it("a saved real finding and the same example role never share a correction", async () => {
    connected();
    native.keychain = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null, revision: 2 };
    const app = await start(PIXEL);
    await app.click(app.tab("Services")!);
    await app.press("See a fictional example");
    native.status = { ...CHECKED, revision: 3 };
    await app.settle();
    // The real check finishes loading after the person has returned to the example's Today.
    const path = native.recordings[0]!.path_id, saved = native.saved.get(path);
    let finish!: () => void;
    native.saved.set(path, new Promise(resolve => { finish = () => resolve(saved); }));
    await app.press("Show the last saved check");
    await app.click(app.tab("Today")!);
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    await app.change(byClass("input", app.sheet()!)[0]!, "Example only.");
    const { act } = await import("react");
    await act(async () => { finish(); await tick(); });
    await app.settle();
    expect(app.sheetTitle()).toBeNull();
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    expect(byClass("input", app.sheet()!)[0]!.value).toBe("");
  }, 120_000);

  it.each(["gone", "changed"])("a saved check going live protects an unfinished correction (%s)", async result => {
    connected();
    const app = await start(PIXEL);
    await showSaved(app);
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    await app.change(byClass("input", app.sheet()!)[0]!, "Both entrances.");
    const other = all(app.sheet()!).find(n => n.tagName === "LABEL" && n.textContent.includes("Something else"))!;
    await app.toggle(all(other).find(n => n.tagName === "INPUT")!, true);
    native.next = result === "gone" ? covered : renamed;
    await hourly(app);
    expect(app.sheetTitle()).toBe("This isn't right");
    expectReadOnly(app, "Both entrances.");
    expect(shown(app.sheet()!)).toContain("Something else");
    expect(shown(app.sheet()!)).toContain(result === "gone" ? GONE : CHANGED);
  }, 120_000);

  it("a note being changed stays, word for word, says the finding is no longer listed, can only be copied, and goes when closed", async () => {
    connected();
    const { app, warnings } = await startListening();
    await openGreeter(app);
    await app.press("Draft a note", app.sheet()!);
    const people = byClass("phone-to-pick", app.sheet()!);
    if (people.length) await app.click(people[0]!);
    await app.press("Change the wording", app.sheet()!);
    await app.change(field(app, "TEXTAREA"), "My own words for Sunday.");
    native.next = covered;
    await hourly(app);
    expect(app.sheet(), "the sheet").toBeDefined();
    expect(shown(app.sheet()!)).toContain(GONE);
    expect(field(app, "TEXTAREA").value).toBe("My own words for Sunday.");
    const draft = byClass("draft", app.sheet()!)[0]!;
    // Said once, over the words it is about.
    expect(shown(app.sheet()!).split(GONE)).toHaveLength(2);
    expect(shown(app.sheet()!).indexOf(GONE)).toBeLessThan(shown(app.sheet()!).indexOf(shown(draft)));
    expect(byClass("phone-to-pick", app.sheet()!)).toEqual([]);
    expect(app.button("Looks good — I'll send it", app.sheet()!)).toBeUndefined();
    expect(shown(app.sheet()!)).not.toContain("Ask Ozzie to reword");
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    try { await app.press("Copy draft", draft); } finally { vi.unstubAllGlobals(); }
    expect(writeText).toHaveBeenCalledWith("My own words for Sunday.");
    native.next = renamed;
    await hourly(app);
    expect(shown(app.sheet()!)).toContain(CHANGED);
    expect(shown(app.sheet()!)).not.toContain(GONE);
    expect(warnings.splice(0)).toEqual([GONE, CHANGED]);
    expect(field(app, "TEXTAREA").value).toBe("My own words for Sunday.");
    native.next = covered;
    await hourly(app);
    expect(warnings.splice(0)).toEqual([GONE]);
    await app.settle(20); // Ten seconds later the visible warning remains, the live region is quiet.
    expect(announcement()).toBe("");
    expect(shown(app.sheet()!)).toContain(GONE);
    // Nothing is kept about a finding that is over: no mark, no skip, no correction.
    expect(byClass("asked-line", app.sheet()!)).toEqual([]);
    await app.click(byClass("phone-sheet-back", app.sheet()!)[0]!);
    expect(shown(app.sheet()!)).toContain(GONE);
    expect(app.button("Draft a note", app.sheet()!)).toBeUndefined();
    expect(field(app, "TEXTAREA").value).toBe("My own words for Sunday.");
    expect(app.button("Skip it", app.sheet()!)).toBeUndefined();
    expect(app.button("This isn't right", app.sheet()!)).toBeUndefined();
    await app.click(all(app.sheet()!).find(n => attr(n, "aria-label") === "Close")!);
    expect(app.sheet()).toBeUndefined();
    expect(byClass("phone-row-title").some(t => t.textContent.startsWith("Greeter"))).toBe(false);
  }, 120_000);

  const lyricsSent = () => {
    const c = original();
    const members = c.reads.find(r => r.collection === "team_members")!.body!.data as { id: string; attributes: { notification_sent_at: string } }[];
    members.find(m => m.id === "403")!.attributes.notification_sent_at = "2026-11-14T12:00:00Z";
    return c;
  };

  it.each(["stop", "correction"])("keeps an edited reminder when a %s hides the finding", async action => {
    connected();
    native.next = lyricsSent;
    const app = await start(PIXEL);
    const row = byClass("phone-row").find(r => byClass("phone-row-title", r)[0]!.textContent.includes("Lyrics"))!;
    await app.click(byClass("phone-row-open", row)[0]!);
    await app.press("Draft a note", app.sheet()!);
    await app.press("Change the wording", app.sheet()!);
    await app.change(field(app, "TEXTAREA"), "Can you let me know by Friday?");
    await app.pressBack();
    await app.press("This isn't right", app.sheet()!);
    if (action === "stop") await app.press("Stop flagging this", app.sheet()!);
    else await app.toggle(field(app, "INPUT"), true);
    await submitForm(app);
    expect(app.sheet()).toBeDefined();
    expect(shown(app.sheet()!)).toContain(action === "stop" ? STOPPED : GONE);
    expect(field(app, "TEXTAREA").value).toBe("Can you let me know by Friday?");
    if (action === "stop") {
      expect(announcement()).toBe(STOPPED);
      await app.click(byClass("phone-sheet-x", app.sheet()!)[0]!);
      expect(announcement()).toBe("");
      await app.press("Undo", byClass("feedback-note")[0]!);
      expect(announcement()).toBe("");
    }
  });

  it.each(["skip", "hide"])("Undo restores the row without reopening its old correction (%s)", async action => {
    connected();
    const app = await start(PIXEL);
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    await app.change(byClass("input", app.sheet()!)[0]!, "Only for this role.");
    if (action === "skip") {
      await app.pressBack();
      await app.press("Skip it", app.sheet()!);
    } else {
      await app.toggle(all(app.sheet()!).find(n => n.tagName === "INPUT" && !classed(n, "input"))!, true);
      await submitForm(app);
    }
    expect(app.sheetTitle()).toBeNull();
    expect(needsYouTitles().some(t => t.startsWith("Greeter"))).toBe(false);
    await app.press("Undo", byClass(action === "skip" ? "phone-skipped" : "feedback-note")[0]!);
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    expect(byClass("input", app.sheet()!)[0]!.value).toBe("");
  }, 120_000);

  it("keeps the correction and its choice through both notice preferences and Undo", async () => {
    connected();
    const app = await start(PIXEL);
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    await app.press("Always tell me right away", app.sheet()!);
    expect(app.sheetTitle()).toMatch(/^Greeter/u);
    await app.press("This isn't right", app.sheet()!);
    await app.change(byClass("input", app.sheet()!)[0]!, "Both entrances.");
    await app.toggle(field(app, "INPUT"), true);
    for (const action of ["Put this in the briefing", "Always tell me right away", "Always tell me right away", "Undo"]) {
      await app.press(action, app.sheet()!);
      expect(app.sheetTitle()).toBe("This isn't right");
      await app.pressBack();
      await app.press("This isn't right", app.sheet()!);
      expect(byClass("input", app.sheet()!)[0]!.value).toBe("Both entrances.");
      expect(field(app, "INPUT").checked).toBe(true);
    }
    await app.press("Never mind", app.sheet()!);
    await app.press("This isn't right", app.sheet()!);
    expect(byClass("input", app.sheet()!)[0]!.value).toBe("");
    expect(field(app, "INPUT").checked).toBe(false);
  });

  it.each(["Always do this", "Stop flagging this", "Stop while skipped"])("keeps a correction through cancelling and saving %s", async choice => {
    connected();
    const { app, warnings } = await startListening();
    const skipped = choice === "Stop while skipped";
    const action = skipped ? "Stop flagging this" : choice;
    const stop = action === "Stop flagging this";
    const row = () => byClass("phone-row").find(r => (stop ? /in a row\.$/u : /^Nursery/u).test(byClass("phone-row-title", r)[0]!.textContent))!;
    await app.click(byClass("phone-row-open", row())[0]!);
    if (skipped) {
      await app.press("Skip it", app.sheet()!);
      await app.click(byClass("phone-row-open", row())[0]!);
    }
    await app.press("This isn't right", app.sheet()!);
    await app.change(byClass("input", app.sheet()!)[0]!, "Check the date.");
    await app.toggle(field(app, "INPUT"), true);
    await app.press(action, app.sheet()!);
    await app.press("Never mind", app.sheet()!);
    await app.press("This isn't right", app.sheet()!);
    expect(byClass("input", app.sheet()!)[0]!.value).toBe("Check the date.");
    await app.press(action, app.sheet()!);
    if (stop) {
      const doc = document as unknown as { keepsFocus: boolean };
      doc.keepsFocus = true;
      onTestFinished(() => { doc.keepsFocus = false; });
      (app.button("Stop flagging it", app.sheet()!) as unknown as { focus(): void }).focus();
    }
    await submitForm(app);
    expect(app.sheetTitle()).toBe("This isn't right");
    expect(byClass("input", app.sheet()!)[0]!.value).toBe("Check the date.");
    if (stop) {
      expectReadOnly(app, "Check the date.");
      expect(shown(app.sheet()!)).toContain(`${STOPPED} Undo`);
      expect(shown(app.sheet()!)).not.toContain(GONE);
      expect(warnings).toEqual([STOPPED]);
      expect((dom.focused() as unknown) === byClass("phone-sheet-title", app.sheet()!)[0]).toBe(true);
      const undo = app.button("Undo", app.sheet()!)!;
      (undo as unknown as { focus(): void }).focus();
      await app.click(undo);
      expect((dom.focused() as unknown) === field(app, "INPUT")).toBe(true);
      expect(announcement()).toBe("");
      expect(shown(app.sheet()!)).not.toContain(STOPPED);
      expect(app.button("Undo", app.sheet()!)).toBeUndefined();
      expect(byClass("input", app.sheet()!)[0]!.value).toBe("Check the date.");
    }
    expect(field(app, "INPUT").checked).toBe(true);
    if (stop) {
      await app.click(byClass("phone-sheet-x", app.sheet()!)[0]!);
      const restored = row();
      expect(classed(restored, "is-skipped")).toBe(skipped);
      expect((dom.focused() as unknown) === byClass("phone-row-open", restored)[0]).toBe(true);
    }
  });

  it.each(["automatic", "manual"])("returns focus to Today's heading on %s close after a stop", async close => {
    connected();
    const app = await start(PIXEL);
    const doc = document as unknown as { keepsFocus: boolean };
    doc.keepsFocus = true;
    onTestFinished(() => { doc.keepsFocus = false; });
    const row = byClass("phone-row").find(r => byClass("phone-row-title", r)[0]!.textContent.endsWith("in a row."))!;
    const open = byClass("phone-row-open", row)[0]!;
    (open as unknown as { focus(): void }).focus();
    await app.click(open);
    await app.press("This isn't right", app.sheet()!);
    if (close === "manual") await app.change(byClass("input", app.sheet()!)[0]!, "Check the date.");
    await app.press("Stop flagging this", app.sheet()!);
    await submitForm(app);
    if (close === "manual") {
      expect(shown(app.sheet()!)).toContain(`${STOPPED} Undo`);
      await app.click(byClass("phone-sheet-x", app.sheet()!)[0]!);
    }
    expect(byClass("phone-row-title").some(t => t.textContent.endsWith("in a row."))).toBe(false);
    expect(app.sheet()).toBeUndefined();
    const heading = all(page()).find(n => n.tagName === "H1" && n.textContent === "Today");
    expect(heading).toBeDefined();
    expect((dom.focused() as unknown) === heading).toBe(true);
  });

  it("returns focus to the row drawn again when a hidden finding comes back before its sheet closes", async () => {
    connected();
    native.next = lyricsSent;
    const app = await start(PIXEL);
    const doc = document as unknown as { keepsFocus: boolean };
    doc.keepsFocus = true;
    onTestFinished(() => { doc.keepsFocus = false; });
    const lyrics = () => byClass("phone-row").find(r => byClass("phone-row-title", r)[0]!.textContent.includes("Lyrics"));
    const focusOn = (n: unknown) => (n as { focus(): void }).focus();
    // What had the keyboard when the row was opened (a key on a hardware keyboard, say) keeps it, with no second move.
    const heading = all(page()).find(n => n.tagName === "H1" && n.textContent === "Today");
    focusOn(heading);
    await app.click(byClass("phone-row-open", lyrics()!)[0]!);
    await app.click(byClass("phone-sheet-x", app.sheet()!)[0]!);
    expect((dom.focused() as unknown) === heading).toBe(true);
    // On an iPhone a tap leaves the keyboard with the page itself: it stays there, and the page isn't scrolled to the row.
    (document as unknown as { activeElement: unknown }).activeElement = document.body;
    await app.click(byClass("phone-row-open", lyrics()!)[0]!);
    await app.click(byClass("phone-sheet-x", app.sheet()!)[0]!);
    expect((dom.focused() as unknown) === document.body).toBe(true);
    // An ordinary close lands on the row the sheet was opened from.
    const first = byClass("phone-row-open", lyrics()!)[0]!;
    focusOn(first);
    await app.click(first);
    await app.click(byClass("phone-sheet-x", app.sheet()!)[0]!);
    expect((dom.focused() as unknown) === byClass("phone-row-open", lyrics()!)[0]).toBe(true);
    // An edited note keeps the sheet open when a correction hides the row.
    const opener = byClass("phone-row-open", lyrics()!)[0]!;
    focusOn(opener);
    await app.click(opener);
    await app.press("Draft a note", app.sheet()!);
    await app.press("Change the wording", app.sheet()!);
    await app.change(field(app, "TEXTAREA"), "Can you let me know by Friday?");
    await app.pressBack();
    await app.press("This isn't right", app.sheet()!);
    await app.toggle(field(app, "INPUT"), true);
    await submitForm(app);
    expect(app.sheet()).toBeDefined();
    expect(lyrics()).toBeUndefined();
    // The correction was for a sent request. Unsent again, the finding comes back as a new row.
    native.next = original;
    await hourly(app);
    const back = byClass("phone-row-open", lyrics()!)[0]!;
    expect(back === opener).toBe(false);
    await app.click(byClass("phone-sheet-x", app.sheet()!)[0]!);
    expect(app.sheet()).toBeUndefined();
    expect((dom.focused() as unknown) === back).toBe(true);
  }, 120_000);

  it("leaves the keyboard where it is when lost access closes a sheet whose row was hidden", async () => {
    connected();
    native.next = lyricsSent;
    const app = await start(PIXEL);
    keyboardOnPage();
    const lyrics = () => byClass("phone-row").find(r => byClass("phone-row-title", r)[0]!.textContent.includes("Lyrics"));
    await app.click(byClass("phone-row-open", lyrics()!)[0]!);
    await app.press("Draft a note", app.sheet()!);
    await app.press("Change the wording", app.sheet()!);
    await app.change(field(app, "TEXTAREA"), "Can you let me know by Friday?");
    await app.pressBack();
    await app.press("This isn't right", app.sheet()!);
    await app.toggle(field(app, "INPUT"), true);
    await submitForm(app);
    expect(app.sheet()).toBeDefined();
    expect(lyrics()).toBeUndefined();
    native.keychain = null;
    native.status = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null, revision: 2 };
    await app.settle();
    expect(app.sheet()).toBeUndefined();
    expect((dom.focused() as unknown) === document.body).toBe(true);
  }, 120_000);

  it.each([1, 200])("withdraws Undo when the current facts match the oldest correction among %i entries", async count => {
    connected();
    const now = new Date().toISOString();
    const brief = buildSundayBrief(original(), { sundayLeads: [], checkInAfterSundaysInARow: 3 }, now);
    const lyrics = brief.findings.find(f => f.kind === "pending" && f.person_id === PEOPLE.lyricsPending)!;
    const correction = correctionEntry(briefTarget(lyrics, brief.plan.id), "Already asked.", now);
    // At capacity, saving the stop displaces the Lyrics correction and Undo restores it.
    const others = Array.from({ length: count - 1 }, (_, i) => ({ ...correction, id: String(i), key: `other-${i}` }));
    kept.set("ozzie.rules.v1", JSON.stringify({ sundayLeads: [], feedback: [correction, ...others] }));
    // The correction was for an unsent request. While it shows as sent, only the new stop hides it.
    native.next = lyricsSent;
    const { app, warnings } = await startListening();
    const row = byClass("phone-row").find(r => byClass("phone-row-title", r)[0]!.textContent.includes("Lyrics"))!;
    await app.click(byClass("phone-row-open", row)[0]!);
    await app.press("This isn't right", app.sheet()!);
    await app.change(byClass("input", app.sheet()!)[0]!, "Check the request.");
    await app.press("Stop flagging this", app.sheet()!);
    await submitForm(app);
    expect(shown(app.sheet()!)).toContain(`${STOPPED} Undo`);
    native.next = original;
    await hourly(app);
    expectReadOnly(app, "Check the request.");
    expect(warnings).toEqual([STOPPED, GONE]);
    expect(shown(app.sheet()!)).toContain(GONE);
    expect(app.button("Undo", app.sheet()!)).toBeUndefined();
  });

  it("withdraws Undo when a returning pending lead makes an earlier decision apply again", async () => {
    connected();
    const rules = { sundayLeads: [{ team_id: TEAMS.nursery, lead_position: "Nursery" }], checkInAfterSundaysInARow: 3 };
    kept.set("ozzie.rules.v1", JSON.stringify(rules));
    const nursery = (status: "U" | "D") => {
      const c = original();
      const members = c.reads.find(r => r.collection === "team_members")!.body!.data as { id: string; attributes: { status: string } }[];
      members.find(m => m.id === "402")!.attributes.status = status;
      return c;
    };
    const now = new Date().toISOString();
    const brief = buildSundayBrief(nursery("U"), rules, now);
    const lead = brief.findings.find(f => f.kind === "lead-missing")!;
    const decision = decide(lead, "lead-expected", "Already arranged.", now, null, brief.plan.date);
    kept.set(decisionsStorageKey("live", ORG, brief.plan.id), JSON.stringify([decision]));
    native.next = () => nursery("D");
    const { app, warnings } = await startListening();
    const row = byClass("phone-row").find(r => r.textContent.includes("No one is scheduled to lead"))!;
    await app.click(byClass("phone-row-open", row)[0]!);
    await app.press("This isn't right", app.sheet()!);
    await app.change(byClass("input", app.sheet()!)[0]!, "Check the lead.");
    await app.press("Stop flagging this", app.sheet()!);
    await submitForm(app);
    expect(shown(app.sheet()!)).toContain(`${STOPPED} Undo`);
    native.next = () => nursery("U");
    await hourly(app);
    expect(warnings).toEqual([STOPPED, GONE]);
    expect(app.button("Undo", app.sheet()!)).toBeUndefined();
  });

  it("doesn't offer Undo for an older stop when a blockout moves to another role", async () => {
    connected();
    const other = { type: "stop", id: "other", kind: "blockout", scope: { team_id: TEAMS.nursery, position: "Nursery" }, labels: {}, at: new Date().toISOString() };
    kept.set("ozzie.rules.v1", JSON.stringify({ sundayLeads: [], feedback: [other] }));
    // Sam has a blockout across the weekend. The finding follows Sam from Greeter to Nursery.
    const scheduled = (index: number) => {
      const c = original();
      const members = c.reads.find(r => r.collection === "team_members")!.body!.data as { relationships: { person: { data: { id: string } } } }[];
      members[index]!.relationships.person.data.id = PEOPLE.sam;
      return c;
    };
    native.next = () => scheduled(0);
    const app = await start(PIXEL);
    const row = byClass("phone-row").find(r => /blockout/iu.test(r.textContent));
    expect(row, shown()).toBeDefined();
    await app.click(byClass("phone-row-open", row!)[0]!);
    await app.press("This isn't right", app.sheet()!);
    await app.change(byClass("input", app.sheet()!)[0]!, "Check the date.");
    native.next = () => scheduled(1);
    await hourly(app);
    expectReadOnly(app, "Check the date.");
    expect(shown(app.sheet()!)).toContain(GONE);
    expect(app.button("Undo", app.sheet()!)).toBeUndefined();
  });

  it.each(["changed", "gone"])("Stop flagging this explains a finding while the stop hides it (%s)", async result => {
    connected();
    // A stop for the same kind but another person must never explain this finding or be undone with it.
    const other = { type: "stop", id: "other", kind: "streak", scope: { person_id: PEOPLE.nurseryConfirmed }, labels: {}, at: new Date().toISOString() };
    kept.set("ozzie.rules.v1", JSON.stringify({ sundayLeads: [], checkInAfterSundaysInARow: 3, feedback: [other] }));
    const { app, warnings } = await startListening();
    const row = byClass("phone-row").find(r => byClass("phone-row-title", r)[0]!.textContent.endsWith("in a row."))!;
    await app.click(byClass("phone-row-open", row)[0]!);
    await app.press("This isn't right", app.sheet()!);
    await app.change(byClass("input", app.sheet()!)[0]!, "Check the date.");
    await app.press("Stop flagging this", app.sheet()!);
    await submitForm(app);
    if (result === "gone") {
      const doc = document as unknown as { keepsFocus: boolean };
      doc.keepsFocus = true;
      onTestFinished(() => { doc.keepsFocus = false; });
      (app.button("Undo", app.sheet()!) as unknown as { focus(): void }).focus();
    }
    native.next = () => {
      const c = original();
      if (result === "changed") {
        const plan = c.reads.find(r => r.collection === "plan")!.body!.data as { attributes: { dates: string } };
        plan.attributes.dates = "November 22–23, 2026";
      } else {
        const schedules = c.reads.find(r => r.collection === "person_schedules" && r.person_id === PEOPLE.greeterConfirmed)!;
        (schedules.body!.data as unknown[]).shift();
      }
      return c;
    };
    await hourly(app);
    const listed = () => byClass("phone-row-title").some(t => t.textContent.endsWith("in a row."));
    expect(listed()).toBe(false);
    expectReadOnly(app, "Check the date.");
    if (result === "changed") {
      expect(warnings).toEqual([STOPPED, GONE, STOPPED]);
      expect(shown(app.sheet()!)).toContain(`${STOPPED} Undo`);
      await app.press("Undo", app.sheet()!);
      expect(listed()).toBe(true);
      expect(announcement()).toBe(CHANGED);
      expect(shown(app.sheet()!)).toContain(CHANGED);
      expectReadOnly(app, "Check the date.");
    } else {
      expect(warnings).toEqual([STOPPED, GONE]);
      expect(shown(app.sheet()!)).toContain(GONE);
      expect(app.button("Undo", app.sheet()!)).toBeUndefined();
      expect((dom.focused() as unknown) === byClass("phone-sheet-title", app.sheet()!)[0]).toBe(true);
      await app.click(byClass("phone-sheet-x", app.sheet()!)[0]!);
      await openGreeter(app);
      expect(app.button("Undo", app.sheet()!)).toBeUndefined();
      await app.click(byClass("phone-sheet-x", app.sheet()!)[0]!);
      await app.press("Undo", byClass("feedback-note")[0]!);
    }
    expect(JSON.parse(kept.get("ozzie.rules.v1")!).feedback).toEqual([other]);
  });

  it("protects a second correction after keeping the first finding showing", async () => {
    connected();
    const app = await start(PIXEL);
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    const input = () => byClass("input", app.sheet()!)[0]!;
    await app.change(input(), "First correction.");
    const other = all(app.sheet()!).find(n => n.tagName === "LABEL" && n.textContent.includes("Something else"))!;
    await app.toggle(all(other).find(n => n.tagName === "INPUT")!, true);
    expect(app.button("Keep it showing", app.sheet()!)).toBeDefined();
    await submitForm(app);
    expect(shown(app.sheet()!)).toContain("Got it");
    await app.press("This isn't right", app.sheet()!);
    expect(input().value).toBe("");
    await app.change(input(), "Second correction.");
    native.next = covered;
    await hourly(app);
    expect(app.sheetTitle()).toBe("This isn't right");
    expect(input().value).toBe("Second correction.");
    expect(shown(app.sheet()!)).toContain(GONE);
    await switchChurch(app);
    expect(app.sheetTitle()).toBeNull();
    expect(byClass("feedback-note").length).toBe(0);
  }, 120_000);

  it("a correction stays read-only until the same finding returns, then saving closes the sheet", async () => {
    connected();
    const app = await start(PIXEL);
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    const words = () => all(app.sheet()!).find(n => n.tagName === "INPUT" && classed(n, "input")) as unknown as El & { value?: string };
    await app.change(words(), "We only need one greeter.");
    const choice = () => all(app.sheet()!).find(n => n.tagName === "INPUT" && !classed(n, "input"))!;
    await app.toggle(choice(), true);
    const { act } = await import("react");
    const escape = () => act(async () => { document.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key: "Escape" })); });
    for (const gone of [false, true]) {
      if (gone) { native.next = covered; await hourly(app); }
      for (const leave of [() => app.press("Why I flagged this", app.sheet()!), app.pressBack, escape]) {
        await leave();
        expect(app.sheetTitle()).toMatch(/^Greeter/u);
        expect(shown(app.sheet()!).includes(GONE)).toBe(gone);
        await app.press("This isn't right", app.sheet()!);
        expect(words().value).toBe("We only need one greeter.");
        if (gone) expectReadOnly(app, "We only need one greeter.");
        else expect(choice().checked).toBe(true);
        expect(shown()).not.toContain("Got it.");
      }
    }
    native.next = renamed;
    await hourly(app);
    expect(shown(app.sheet()!)).toContain(CHANGED);
    expectReadOnly(app, "We only need one greeter.");
    native.next = original;
    await hourly(app);
    expect(choice().checked).toBe(true);
    expect(words().value).toBe("We only need one greeter.");
    expect(attr(words(), "readOnly")).toBeNull();
    await submitForm(app);
    expect(app.sheet()).toBeUndefined();
    expect(shown()).toContain("Got it");
  }, 120_000);

  it.each(["same", "count", "recipient"])("after a check expires, only the same finding resumes the correction (%s)", async change => {
    connected();
    const { app, warnings } = await startListening();
    await openGreeter(app);
    await app.press("This isn't right", app.sheet()!);
    await app.change(byClass("input", app.sheet()!)[0]!, "Already filled.");
    const says = () => shown(app.sheet()!).includes(GONE);
    expect(says()).toBe(false);
    let was = false;
    const next = nov22Capture();
    if (change === "count") {
      const needs = next.reads.find(r => r.collection === "needed_positions")!.body!.data as { attributes: { team_position_name: string; quantity: number } }[];
      needs.find(n => n.attributes.team_position_name === "Greeter")!.attributes.quantity = 2;
    }
    if (change === "recipient") next.names[PEOPLE.riley] = "New name";
    const refreshed = () => {
      for (const r of next.reads) r.checked_at = new Date().toISOString();
      return next;
    };
    native.next = refreshed;
    await hourly(app, () => { expect(app.sheetTitle()).toBe("This isn't right"); was ||= says(); });
    expect(needsYouTitles()).toContainEqual(expect.stringMatching(/^Greeter/u));
    expect(was, "said while the check was out of date").toBe(true);
    expect(app.sheetTitle()).toBe("This isn't right");
    expect(says()).toBe(false);
    expect(shown(app.sheet()!).includes(CHANGED)).toBe(change !== "same");
    expect(byClass("input", app.sheet()!)[0]!.value).toBe("Already filled.");
    expect(shown(app.sheet()!)).toContain("Greeter still needs one more person.");
    expect(warnings.splice(0)).toEqual(change === "same" ? [GONE] : [GONE, CHANGED]);
    if (change !== "same") {
      expectReadOnly(app, "Already filled.");
      native.next = covered;
      await hourly(app);
      expect(warnings.splice(0)).toEqual([GONE]);
      expect(shown(app.sheet()!)).not.toContain(CHANGED);
      expectReadOnly(app, "Already filled.");
      native.next = refreshed;
      await hourly(app);
      expect(warnings).toEqual([CHANGED]);
      await app.click(all(app.sheet()!).find(n => attr(n, "aria-label") === "Close")!);
      await openGreeter(app);
      expect(app.sheetTitle()).toBe(change === "count" ? "Greeter still needs 2 more people." : "Greeter still needs one more person.");
      expect(says()).toBe(false);
      await app.press("This isn't right", app.sheet()!);
      expect(byClass("input", app.sheet()!)[0]!.value).toBe("");
    }
  }, 120_000);

  it("with nothing being written, the sheet closes with its finding, as before", async () => {
    connected();
    const app = await start(PIXEL);
    const doc = document as unknown as { keepsFocus: boolean };
    doc.keepsFocus = true;
    onTestFinished(() => { doc.keepsFocus = false; });
    const greeter = byClass("phone-row").find(x => byClass("phone-row-title", x)[0]?.textContent.startsWith("Greeter"))!;
    (byClass("phone-row-open", greeter)[0] as unknown as { focus(): void }).focus();
    await openGreeter(app);
    native.next = covered;
    await hourly(app);
    expect(app.sheet()).toBeUndefined();
    // Its row went with it: the keyboard goes to Today's title, not nowhere.
    const heading = all(page()).find(n => n.tagName === "H1" && n.textContent === "Today");
    expect((dom.focused() as unknown) === heading).toBe(true);
  }, 120_000);
});

describe("Android's Back: the sheet first, then the page before, then Android's own", () => {
  it("closes the note to its finding, then the sheet, then goes back page by page to Today, and leaves from there", async () => {
    connected();
    const app = await start(PIXEL);
    // On Today with nothing open, Android's own Back: the page doesn't listen.
    expect(back.handler).toBeNull();
    const title = await openFirst(app);
    await app.press("Draft a note", app.sheet()!);
    expect(app.sheetTitle()).toBe("Draft a note");
    await app.pressBack();
    expect(app.sheetTitle()).toMatch(new RegExp(`^${title.split(":")[0]} `, "u"));
    await app.pressBack();
    expect(app.sheet()).toBeUndefined();
    expect(app.heading()).toBe("Today");
    expect(back.handler).toBeNull();
    // Tabs and More's pages go back in the order they were shown.
    await app.click(app.tab("Services")!);
    const services = app.heading();
    await app.click(app.tab("More")!);
    await app.click(app.row("Church rules")!);
    const rules = app.heading();
    await app.pressBack();
    expect(app.heading()).toBe("More");
    await app.pressBack();
    expect(app.heading()).toBe(services);
    expect(app.current()).toEqual(["Services"]);
    await app.pressBack();
    expect(app.heading()).toBe("Today");
    expect(back.handler).toBeNull();
    // More's own way back goes back as Back does, so Back doesn't return to the page just left.
    await app.click(app.tab("More")!);
    await app.click(app.row("Church rules")!);
    expect(app.heading()).toBe(rules);
    await app.click(byClass("phone-back")[0]!);
    expect(app.heading()).toBe("More");
    await app.pressBack();
    expect(app.heading()).toBe("Today");
    expect(back.handler).toBeNull();
  }, 60_000);

  it("from the note, keeps its changed wording for when the note is opened again", async () => {
    connected();
    const app = await start(PIXEL);
    await openFirst(app);
    await app.press("Draft a note", app.sheet()!);
    const pick = byClass("phone-to-pick", app.sheet()!)[0];
    if (pick) await app.click(pick);
    await app.press("Change the wording", app.sheet()!);
    const box = all(app.sheet()!).find(n => n.tagName === "TEXTAREA")!;
    expect(box, "the wording to change").toBeDefined();
    const words = "Could you help with this one on Sunday? Thank you.";
    await app.change(box, words);
    await app.pressBack();
    expect(app.sheetTitle()).not.toBe("Draft a note");
    await app.press("Draft a note", app.sheet()!);
    expect(shown(app.sheet()!)).toContain(words);
  }, 60_000);

  it("a note opened again starts as it was left: its words, that they were changed, and the version rewording starts from", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { buildSundayBrief } = await import("../../../core/src/sunday-brief.js");
    const { Draft } = await import("../src/sunday-page.js");
    const capture = nov22Capture();
    const greeter = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true).findings.find(f => f.kind === "needs-people" && f.position?.name === "Greeter")!;
    const person = greeter.people!.suggestions[0]!.person_id;
    const words = "Could you help with this one on Sunday? Thank you.";
    // As read: the markup's escaped apostrophes made plain again.
    const draft = (note?: { body: string; edited?: boolean }) => renderToStaticMarkup(React.createElement(Draft, {
      finding: greeter, person, names: capture.names, sender: "Pat", sunday: null, canReword: true, onClose() {},
      ...(note ? { kept: { note, keep() {} } } : {}) })).replaceAll("&#x27;", "'");
    expect(draft()).not.toContain(words);
    expect(draft()).not.toContain("Rewording starts from Ozzie's last version.");
    const again = draft({ body: words, edited: true });
    expect(again).toContain(words);
    expect(again).toContain("Rewording starts from Ozzie's last version.");
  });

  it("a note opened again whose words the person didn't change starts from a fresh draft, so a check since can change a time or a name", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { buildSundayBrief } = await import("../../../core/src/sunday-brief.js");
    const { Draft, ReminderNote } = await import("../src/sunday-page.js");
    const capture = nov22Capture();
    const findings = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true).findings;
    const greeter = findings.find(f => f.kind === "needs-people" && f.position?.name === "Greeter")!;
    // A request Planning Center records as sent, with no answer yet: what a reminder is prepared for.
    const asked = findings.find(f => f.kind === "pending" && f.person_id)!;
    expect(asked, "a request with no answer yet, for a reminder").toBeDefined();
    const pending = { ...asked, notification: "sent" as const };
    const stale = "Hi, this was drafted before the last check.";
    const markup = (el: React.ReactElement) => renderToStaticMarkup(el).replaceAll("&#x27;", "'");
    const draft = (note?: { body: string; edited?: boolean }) => markup(React.createElement(Draft, {
      finding: greeter, person: greeter.people!.suggestions[0]!.person_id, names: capture.names, sender: "Pat", sunday: null, canReword: true, onClose() {},
      ...(note ? { kept: { note, keep() {} } } : {}) }));
    const reminder = (note?: { body: string; edited?: boolean }) => markup(React.createElement(ReminderNote, {
      finding: pending, names: capture.names, sender: "Pat", onClose() {}, ...(note ? { kept: { note, keep() {} } } : {}) }));
    // Unchanged: the fresh draft, never the kept words.
    expect(draft({ body: stale, edited: false })).toBe(draft());
    expect(draft({ body: stale })).toBe(draft());
    expect(reminder({ body: stale, edited: false })).toBe(reminder());
    expect(reminder({ body: stale })).toBe(reminder());
    // Changed by the person: their words.
    expect(draft({ body: stale, edited: true })).toContain(stale);
    expect(reminder({ body: stale, edited: true })).toContain(stale);
  });

  it("from a page under More reached another way, goes to More as the page's own ‹ More does, then back", async () => {
    connected();
    const app = await start(PIXEL);
    const watchFromToday = async () => {
      const b = all(page()).find(n => n.tagName === "BUTTON" && /^(?:See what Ozzie can keep an eye on|Change what Ozzie keeps an eye on)$/u.test(n.textContent.trim()));
      expect(b, "Today's way to Keeping watch").toBeDefined();
      await app.click(b!);
      expect(app.current()).toEqual(["More"]);
      expect(byClass("phone-back")[0]?.textContent).toBe("More");
    };
    await watchFromToday();
    await app.pressBack();
    expect(app.heading()).toBe("More");
    await app.pressBack();
    expect(app.heading()).toBe("Today");
    await watchFromToday();
    await app.click(byClass("phone-back")[0]!);
    expect(app.heading()).toBe("More");
    await app.pressBack();
    expect(app.heading()).toBe("Today");
  }, 60_000);

  it("an iPhone has no Back button: nothing listens for one", async () => {
    connected();
    const app = await start(IPHONE);
    await openFirst(app);
    await app.press("Draft a note", app.sheet()!);
    expect(back.registered).toBe(0);
  }, 60_000);
});

describe("on a Mac, nothing of the phone's frame", () => {
  it("keeps its sidebar, its pages in their order, Today's own heading and Copy draft, and draws no phone part", async () => {
    connected();
    const app = await start(MAC);
    const aside = all(page()).find(n => n.tagName === "ASIDE")!;
    expect(aside, "the sidebar").toBeDefined();
    const links = all(aside).filter(n => n.tagName === "A").map(a => byClass("nav-label", a)[0]?.textContent ?? a.textContent);
    expect(links).toEqual(["Today", "Services", "Visitor cards", "Church rules", "Church lists", "Keeping watch", "What happened", "Settings"]);
    expect(app.heading()).toBe("What needs you today");
    expect(shown()).toContain("The names Ozzie reads stay on this Mac.");
    expect(app.button("Ask Ozzie", aside)).toBeDefined();
    expect(app.button("Find", aside)).toBeDefined();
    const phoneParts = () => all(page()).filter(n => (attr(n, "class") ?? "").split(/\s+/u).some(c => c.startsWith("phone-")));
    expect(phoneParts()).toEqual([]);
    // Services' notes are the Mac's: Copy draft and Open in Mail or Messages, and the share sheet is never asked for.
    const go = (label: string) => all(aside).find(n => n.tagName === "A" && n.textContent.startsWith(label))!;
    await app.click(go("Services"));
    await app.press("Prepare a note");
    expect(app.button("Copy draft")).toBeDefined();
    expect(phoneParts()).toEqual([]);
    expect(native.sent.some(s => s.command === "share_note")).toBe(false);
    expect(back.registered).toBe(0);
  }, 60_000);

  it("never reads a skip kept on this device: Today, Services and their counts are as they were, and the skip is left as it was", async () => {
    const SKIPS = "ozzie.phone.skips.v1";
    // A skip made on a phone, in the device's own storage.
    connected();
    const phoneApp = await start(PIXEL);
    await openFirst(phoneApp);
    await phoneApp.press("Skip it", phoneApp.sheet()!);
    const skips = kept.get(SKIPS)!;
    expect(skips).toBeDefined();
    await closeApp();
    /** The whole page as markup: every element, its attributes and its words. */
    const tree = (n: El): string => {
      const e = n as unknown as { nodeType: number; nodeValue: string | null; attributes?: Map<string, string> };
      if (e.nodeType === 3) return e.nodeValue ?? "";
      const attrs = [...(e.attributes ?? new Map<string, string>()).entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ` ${k}="${v}"`).join("");
      return `<${String(n.tagName)}${attrs}>${n.childNodes.map(tree).join("")}</${String(n.tagName)}>`;
    };
    // React's own ids ("_r_2i_") count every useId since its module loaded, so only their order is the page's: each is
    // named by where it first appears, and every reference to it follows.
    const markup = (n: El): string => {
      const ids = new Map<string, string>();
      return tree(n).replace(/_r_[0-9a-z]+_/gu, id => { if (!ids.has(id)) ids.set(id, `id${ids.size}`); return ids.get(id)!; });
    };
    const onMac = async (withSkip: boolean) => {
      kept.clear(); connected();
      if (withSkip) kept.set(SKIPS, skips);
      vi.setSystemTime(new Date("2026-11-20T15:05:00Z"));
      const app = await start(MAC);
      const today = markup(page());
      const aside = all(page()).find(n => n.tagName === "ASIDE")!;
      await app.click(all(aside).find(n => n.tagName === "A" && n.textContent.startsWith("Services"))!);
      const services = markup(page());
      await closeApp();
      return { today, services, kept: kept.get(SKIPS) ?? null };
    };
    const plain = await onMac(false), withSkip = await onMac(true);
    expect(withSkip.today).toBe(plain.today);
    expect(withSkip.services).toBe(plain.services);
    expect(withSkip.kept).toBe(skips);
    expect(plain.kept).toBeNull();
    expect(plain.today).toContain("What needs you today");
    expect(plain.today).not.toMatch(/\bSkip(?:ped| it)\b/u);
  }, 90_000);
});

describe("the phone's frame, its words and its style", () => {
  it("names no Mac, never says a forbidden word, and puts no name in a field on any tab or in More", async () => {
    connected();
    const app = await start(PIXEL);
    for (const label of TABS) {
      await app.click(app.tab(label)!);
      expect(forbidden(shown(app.tabs()[0]!.parentNode!)), label).toBeNull();
      expect(fieldsSaying(page() as never, NAMES), label).toEqual([]);
    }
    expect(forbidden(shown())).toBeNull();
    expect(shown()).not.toMatch(/\b[Tt]his Mac\b|\bMenu\b/u);
  }, 60_000);

  /** Keeps the keyboard where it is put, as a web view does: on the page's body once what had it is gone. */
  function keepFocus() {
    const doc = globalThis.document as unknown as { keepsFocus: boolean; activeElement: El | null; body: El };
    const top = (n: El): El => n.parentNode ? top(n.parentNode) : n;
    let at: El | null = null;
    const body = doc.body;
    Object.defineProperty(doc, "activeElement", { configurable: true, get: () => at && top(at) === top(body) ? at : body, set: (n: El | null) => { at = n; } });
    doc.keepsFocus = true;
    return {
      on: () => doc.activeElement === body ? null : doc.activeElement!,
      none: () => { at = null; },
      done: () => { Object.defineProperty(doc, "activeElement", { configurable: true, writable: true, value: body }); doc.keepsFocus = false; },
    };
  }

  it("puts the keyboard and TalkBack on each page that opens, through the app's own buttons (issue 132)", async () => {
    connected();
    const keys = keepFocus();
    try {
      const app = await start(IPHONE);
      // A tab keeps its place: an iPhone gives a tapped tab no keyboard, and nothing takes it.
      keys.none();
      await app.click(app.tab("Services")!);
      expect(keys.on()).toBeNull();
      // Pressed again on its own page, it changes nothing for the next page opened another way.
      // (Both at once: App draws itself every second, and one draw between them would hide a tab's mark left behind.)
      keys.none();
      native.opened = "today";
      const { act } = await import("react");
      await act(async () => { app.props(app.tab("Services")).onClick!({ preventDefault() {}, stopPropagation() {} }); });
      await act(async () => { events.get("ozzie:open-page")!(); await tick(); await tick(); });
      expect(app.current()).toEqual(["Today"]);
      expect(keys.on()?.textContent).toBe(app.heading());
      expect(keys.on()?.tagName).toBe("H1");
      // From More: the page's title, and back on the row it was opened from.
      await app.click(app.tab("More")!);
      keys.none();
      await app.click(app.row("Settings")!);
      expect(keys.on()?.textContent).toBe(app.heading());
      await app.click(byClass("phone-back")[0]!);
      expect(attr(keys.on() ?? undefined, "id")).toBe(attr(app.row("Settings"), "id"));
      expect(attr(keys.on() ?? undefined, "id")).not.toBeNull();
    } finally { keys.done(); }
  }, 60_000);

  it("comes back to the page's title from what was open over it: Check my setup, and connecting again (issue 132)", async () => {
    connected();
    const keys = keepFocus();
    try {
      const app = await start(PIXEL);
      await app.click(app.tab("More")!);
      await app.click(app.row("Settings")!);
      const settings = app.heading();
      const last = (label: string) => all(page()).filter(n => n.tagName === "BUTTON" && n.textContent.trim() === label).at(-1)!;
      await app.click(last("Check my setup"));
      expect(shown()).not.toContain(settings);
      expect(keys.on()?.textContent).toBe("Check my setup");
      // Scrolled down the checklist, Back shows Settings from its top, where its title is.
      const pane = all(page()).find(n => n.tagName === "MAIN")! as El & { scrollTop: number };
      pane.scrollTop = 300;
      await app.pressBack();
      expect(pane.scrollTop).toBe(0);
      expect(app.heading()).toBe(settings);
      expect(keys.on()?.textContent).toBe(settings);
      // A sign-in that ended: connecting again from Today is over Today, and "Not now" comes back to Today's title.
      await closeApp();
      connected();
      native.keychain = null;
      const again = await start(PIXEL);
      const today = again.heading();
      await again.press("Connect Planning Center");
      expect(again.heading()).not.toBe(today);
      expect(keys.on()?.textContent).toBe(again.heading());
      await again.press("Not now");
      expect(again.heading()).toBe(today);
      expect(keys.on()?.textContent).toBe(today);
      // Into the example and out of it, on the same page: what was pressed goes, and the page's title has the keyboard.
      await again.click(again.tab("Services")!);
      for (const label of ["See a fictional example", "Leave the example"]) {
        keys.none();
        await again.press(label);
        expect(keys.on()?.tagName, label).toBe("H1");
        expect(keys.on()?.textContent, label).toBe(again.heading());
      }
      // Ask opens Services from under itself: the page is gone to once Ask has closed over it.
      await again.click(again.tab("Today")!);
      await again.press("Ask Ozzie");
      await again.press("Open Services");
      expect(again.heading()).not.toBe(today);
      await again.pressBack();
      expect(keys.on()?.tagName).toBe("H1");
      expect(keys.on()?.textContent).toBe(again.heading());
      // A sign-in stopped part way: setup opens by itself, "Not now" leaves it, and More keeps a way back to it.
      await closeApp();
      connected();
      native.keychain = { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: null };
      const stopped = await start(PIXEL);
      await stopped.press("Not now");
      // Opened from More, Android's Back comes back to its row.
      await stopped.click(stopped.tab("More")!);
      await stopped.click(stopped.row("Setting up")!);
      expect(stopped.row("Setting up")).toBeUndefined();
      await stopped.pressBack();
      expect(stopped.heading()).toBe("More");
      expect(attr(keys.on() ?? undefined, "id")).toBe(attr(stopped.row("Setting up"), "id"));
      expect(attr(keys.on() ?? undefined, "id")).not.toBeNull();
    } finally { keys.done(); }
  }, 60_000);

  it("a page opened under Find, and Check my setup chosen there over Visitor cards, keep TalkBack's place (issue 132)", async () => {
    connected();
    const keys = keepFocus();
    const pressed: ((e: unknown) => void)[] = [];
    const doc = globalThis.document, real = doc.addEventListener;
    doc.addEventListener = ((type: string, f: (e: unknown) => void) => { if (type === "keydown") pressed.push(f); real.call(doc, type, f as never); }) as typeof real;
    try {
      const app = await start(PIXEL);
      await app.press("Find");
      expect(keys.on()?.tagName).toBe("INPUT");
      native.opened = "sunday";
      await app.emit("ozzie:open-page");
      expect(app.current()).toEqual(["Services"]);
      expect(keys.on()?.tagName, "still typing").toBe("INPUT");
      await app.pressBack();
      expect(keys.on()?.textContent).toBe(app.heading());
      // Over Visitor cards (a keyboard's ⌘K), Check my setup chosen: the cards are put away, and its own heading is gone to.
      await app.click(app.tab("Visitor cards")!);
      const { act } = await import("react");
      await act(async () => { for (const f of pressed) f({ key: "k", metaKey: true, shiftKey: false, altKey: false, ctrlKey: false, preventDefault() {}, stopPropagation() {} }); });
      await app.settle(1);
      const box = keys.on()!;
      expect(box.tagName).toBe("INPUT");
      await app.change(box, "check my setup");
      const row = all(page()).filter(n => attr(n, "role") === "option");
      await app.click(row.find(r => r.textContent === "Check my setup")!);
      expect(keys.on()?.textContent).toBe("Check my setup");
      expect(attr(byClass("cards-kept")[0], "hidden")).not.toBeNull();
      await app.pressBack();
      expect(attr(byClass("cards-kept")[0], "hidden")).toBeNull();
    } finally { keys.done(); doc.addEventListener = real; }
  }, 60_000);

  it("the briefing's choice of names is said once, when it is made, and its line is no status of its own (issue 132)", async () => {
    connected();
    const app = await start(PIXEL);
    const { BRIEFING_PHONE } = await import("../src/briefing.js");
    const { onThisPhone } = await import("../src/phone-words.js");
    const live = () => all(page()).filter(n => attr(n, "role") === "status" || attr(n, "role") === "alert" || attr(n, "aria-live") != null).map(n => n.textContent);
    const says = (words: string) => live().filter(t => t.includes(onThisPhone(words))).length;
    const written = (words: string) => all(page()).filter(n => n.tagName === "P" && n.textContent === onThisPhone(words)).length;
    expect(written(BRIEFING_PHONE.noNames)).toBe(1);
    expect(says(BRIEFING_PHONE.noNames)).toBe(0);
    const box = all(byClass("listen-names")[0]!).find(n => n.tagName === "INPUT")!;
    for (const [checked, words] of [[true, BRIEFING_PHONE.names], [false, BRIEFING_PHONE.noNames]] as const) {
      await app.toggle(box, checked);
      expect(says(words), words).toBe(1);
    }
    // Names on, then away and straight back: the briefing starts with them off, and nothing still says they're on (round 11, L1).
    await app.toggle(box, true);
    await app.click(app.tab("More")!);
    await app.click(app.tab("Today")!);
    expect(written(BRIEFING_PHONE.noNames)).toBe(1);
    expect(says(BRIEFING_PHONE.names)).toBe(0);
    const again = all(byClass("listen-names")[0]!).find(n => n.tagName === "INPUT")!;
    await app.toggle(again, true);
    await app.toggle(again, false);
    // Said, then gone: nothing is read out again by whoever comes to the end of the page.
    await app.settle(24);
    expect(says(BRIEFING_PHONE.noNames)).toBe(0);
    expect(written(BRIEFING_PHONE.noNames)).toBe(1);
  }, 60_000);

  it("is styled under html.on-phone only, loads its one serif from Ozzie itself with its license, and honors reduced motion", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const css = readFileSync(new URL("../src/phone-shell.css", import.meta.url), "utf8");
    const rules = css.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/gu, "");
    const selectors = [...rules.matchAll(/(^|[}{])\s*([^{}@]+)\{/gu)].map(m => m[2]!.trim()).filter(s => !/^(?:from|to)$/u.test(s));
    expect(selectors.length).toBeGreaterThan(40);
    // A row's second line is never cut off: at 200% text two lines held less than half of it (issue 132).
    expect(rules).toMatch(/\.phone-row-meta \{/u);
    expect(rules).not.toContain("line-clamp");
    // Commas inside :is() separate alternatives within one scoped selector.
    for (const group of selectors) {
      const outer = group.replace(/:is\((?:[^()]|\([^()]*\))*\)/gu, ":is()");
      for (const s of outer.split(",")) expect(s.trim(), s).toMatch(/^html\.on-phone /u);
    }
    // One font, from the app's own files: no request leaves the phone for it, and its license is beside it.
    expect([...css.matchAll(/url\(([^)]+)\)/gu)].map(m => m[1])).toEqual(['"/fonts/newsreader.ttf"']);
    expect(css).toContain('font-family: "Ozzie Newsreader"');
    expect(css).not.toMatch(/https?:|@import/u);
    expect(readFileSync(new URL("../public/fonts/newsreader-OFL.txt", import.meta.url), "utf8")).toContain("SIL OPEN FONT LICENSE");
    // The serif is the answer's and empty states' only.
    const serif = [...rules.matchAll(/([^{}]+)\{[^}]*var\(--f-answer\)[^}]*\}/gu)].map(m => m[1]!.trim());
    expect(serif).toEqual(["html.on-phone .oz.phone-shell .today-empty", "html.on-phone .oz.phone-shell .phone-answer-text"]);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*animation: none;[^@]*transition: none;/u);
    // Targets of 48 points at least, every one the frame draws.
    for (const target of ["phone-top-btn", "phone-sheet-x"]) expect(css).toMatch(new RegExp(`\\.${target} \\{[^}]*width: 48px; height: 48px;`, "u"));
    // A sheet's and Ask Ozzie's close button keep their size beside words grown by the phone's text size (at 200% on a
    // 360-wide phone a sheet's was squeezed to 44), and Ask Ozzie's second line wraps instead of being cut (issue 132).
    const pages = readFileSync(new URL("../src/phone-pages.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.phone-sheet-x \{[^}]*flex: none;/u);
    expect(pages).toMatch(/\.ask-panel \.convo-head \.ibtn \{ width: 48px; height: 48px; flex: none;/u);
    expect(pages).toMatch(/\.phone-shell \.ask-panel \.convo-head \{ height: auto; min-height: 52px;/u);
    expect(pages).toContain("html.on-phone .oz.phone-shell .ask-panel .ask-head-scope { white-space: normal; overflow: visible; }");
    for (const target of ["phone-back", "phone-sheet-back", "phone-to-row", "phone-sheet-head"]) expect(css).toMatch(new RegExp(`\\.${target} \\{[^}]*min-height: 48px;`, "u"));
    expect(css).toMatch(/\.phone-tab \{[^}]*min-height: 52px; min-width: 48px;/u);
    // Safe areas: every page and its top bar under the status bar, the tabs above the home indicator.
    // The inset is inside the frame's height (100dvh, styles.css), never added to it: hearth.css makes only what is inside
    // .oz border-box, and a frame taller than the screen by the status bar hid that much of every page's foot.
    expect(css).toContain("html.on-phone .oz.app.phone-shell { box-sizing: border-box; padding-top: env(safe-area-inset-top); }");
    expect(css).toMatch(/\.phone-shell \.main \{[^}]*padding: 0 16px calc\([^}]*env\(safe-area-inset-bottom\)/u);
    expect(css).toMatch(/\.phone-top \{ position: sticky; top: 0;/u);
    expect(css).toMatch(/\.phone-tabs \{[^}]*env\(safe-area-inset-bottom\)/u);
    expect(css).toMatch(/\.phone-sheet \{[^}]*env\(safe-area-inset-bottom\)/u);
    // WebKit before iOS 15.4 doesn't know dvh (Ozzie needs iOS 16.4 since 2026-12-19, so this is only a fallback now). The
    // frame's height follows the same height in vh, which it keeps. A cap with env() in it is only checked at layout, too
    // late to fall back to the vh one, so each dvh cap is under @supports, its rule keeping the vh cap.
    // Every stylesheet the app loads (each is imported once, in main.tsx or a page).
    const cssFiles = readdirSync(new URL("../src/", import.meta.url)).filter(f => f.endsWith(".css")).sort();
    expect(cssFiles).toContain("phone-start.css");
    /** A selector with its spaces made even, so `a>b` and `a > b` read the same. */
    const evenly = (sel: string) => sel.replace(/\s*>\s*/gu, " > ").replace(/\s+/gu, " ").trim();
    const bare = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
    /** The at-rules (`@media …`, `@supports …`) open around `at`, outermost first. */
    const around = (text: string, at: number) => {
      const open: string[] = [];
      let start = 0;
      for (let i = 0; i < at; i++) {
        if (text[i] === "{") { open.push(text.slice(start, i).trim()); start = i + 1; }
        else if (text[i] === "}") { open.pop(); start = i + 1; }
        else if (text[i] === ";") start = i + 1;
      }
      return open;
    };
    const frame = bare("styles.css").indexOf("html.on-phone .oz.app { height: 100vh; height: 100dvh; padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left); }");
    expect(frame).toBeGreaterThan(0);
    expect(around(bare("styles.css"), frame)).toEqual([]);
    // The phone frame's own top inset (styles.css drops it on a narrow screen) is under no @supports either.
    const shellFrame = bare("phone-shell.css").indexOf("html.on-phone .oz.app.phone-shell { box-sizing: border-box; padding-top: env(safe-area-inset-top); }");
    expect(shellFrame).toBeGreaterThanOrEqual(0);
    expect(around(bare("phone-shell.css"), shellFrame).filter(r => r.startsWith("@supports"))).toEqual([]);
    // Each with the at-rules it is meant to have, so none is narrowed to fewer screens: the menu is the narrow layout's.
    const caps: [string, string, string, string[]][] = [
      ["styles.css", "html.on-phone .oz .side.is-menu .side-pages", "100% - 120px - env(safe-area-inset-top)", ["@media (max-width: 760px)"]],
      ["phone-pages.css", "html.on-phone .oz.phone-shell .fr-sheet", "100% - env(safe-area-inset-top) - 16px", []],
      ["phone-shell.css", "html.on-phone .oz.phone-shell .phone-sheet", "100% - env(safe-area-inset-top) - 24px", []],
    ];
    for (const [file, selector, cap, within] of caps) {
      const text = bare(file);
      const at = text.indexOf(`${selector} {`);
      const rule = text.slice(at, text.indexOf("}", at));
      expect(rule, selector).toContain(`max-height: calc(${cap.replace("100%", "100vh")});`);
      expect(rule, selector).not.toContain("dvh");
      expect(rule.match(/(?:^|[;{\s])max-height:/gu)?.length, selector).toBe(1);
      // The vh rule itself is under no @supports, and the dvh one follows it under the same at-rules plus its own.
      expect(around(text, at), selector).toEqual(within);
      const override = `@supports (height: 100dvh) { ${selector} { max-height: calc(${cap.replace("100%", "100dvh")}); } }`;
      const guarded = text.indexOf(override);
      expect(guarded, selector).toBeGreaterThan(at);
      expect(around(text, guarded), selector).toEqual(around(text, at));
    }
    for (const file of ["styles.css", "phone-shell.css", "phone-pages.css"]) {
      // No other dvh height anywhere.
      expect(bare(file).match(/(?<!\()height: (?:calc\()?100dvh/gu)?.length ?? 0, file).toBe(file === "styles.css" ? 2 : 1);
    }
    // Capped, the sheet scrolls rather than squeezing what is in it (its facts box hides its overflow).
    const shrink = bare("phone-shell.css").indexOf("html.on-phone .oz.phone-shell .phone-sheet > * { flex-shrink: 0; }");
    expect(shrink).toBeGreaterThan(0);
    expect(around(bare("phone-shell.css"), shrink)).toEqual(around(bare("phone-shell.css"), bare("phone-shell.css").indexOf("html.on-phone .oz.phone-shell .phone-sheet {")));
    expect(rules).toMatch(/\.phone-sheet \{[^}]*overflow-y: auto;/u);
    // Every padding, height, overflow and flex said on the frame, the two sheets, the menu, the facts box and the sheet's
    // children, with the at-rules around it: one more anywhere (a later override, a landscape-only copy) fails here.
    const layout: string[] = [];
    for (const file of cssFiles) {
      const text = bare(file);
      const open: [string, number][] = [];
      let start = 0;
      for (let i = 0; i < text.length; i++) {
        if (text[i] === "{") { open.push([text.slice(start, i).trim(), i + 1]); start = i + 1; }
        else if (text[i] === ";") start = i + 1;
        else if (text[i] === "}") {
          const [head, from] = open.pop()!;
          const body = text.slice(from, i);
          start = i + 1;
          if (body.includes("{") || head.startsWith("@")) continue;
          if (!head.split(",").some(sel => /(?:\.oz\.app|\.oz\.app\.phone-shell|\.phone-sheet|\.phone-sheet > \*|\.fr-sheet|\.side-pages|\.phone-facts)$/u.test(evenly(sel)))) continue;
          for (const decl of body.split(";").map(d => d.trim())) {
            if (/^(?:padding|(?:min-|max-)?height|overflow|flex)(?:-[a-z-]+)?\s*:/u.test(decl)) {
              layout.push(`${file} | ${open.map(([h]) => h).join(" ")} | ${head.split(",").map(evenly).join(", ")} | ${decl}`.replace(/\s+/gu, " "));
            }
          }
        }
      }
    }
    expect(layout).toEqual([
      "first-run.css | | .oz .fr-sheet | max-height: calc(100vh - 32px)",
      "first-run.css | | .oz .fr-sheet | overflow: auto",
      "first-run.css | | .oz .fr-sheet | padding: 24px",
      "first-run.css | | .oz .fr-sheet | flex-direction: column",
      "phone-pages.css | | html.on-phone .oz.phone-shell .main .col > .phone-facts, html.on-phone .oz.phone-shell .main .services > .phone-facts | overflow: hidden",
      "phone-pages.css | | html.on-phone .oz.phone-android .main .col > .phone-facts, html.on-phone .oz.phone-android .main .services > .phone-facts | padding: 6px 16px",
      "phone-pages.css | | html.on-phone .oz.phone-shell .fr-sheet | max-height: calc(100vh - env(safe-area-inset-top) - 16px)",
      "phone-pages.css | | html.on-phone .oz.phone-shell .fr-sheet | padding: 20px calc(16px + env(safe-area-inset-right)) calc(20px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left))",
      "phone-pages.css | @supports (height: 100dvh) | html.on-phone .oz.phone-shell .fr-sheet | max-height: calc(100dvh - env(safe-area-inset-top) - 16px)",
      "phone-shell.css | | html.on-phone .oz.app.phone-shell | padding-top: env(safe-area-inset-top)",
      "phone-shell.css | | html.on-phone .oz.phone-shell .phone-sheet | flex-direction: column",
      "phone-shell.css | | html.on-phone .oz.phone-shell .phone-sheet | max-height: calc(100vh - env(safe-area-inset-top) - 24px)",
      "phone-shell.css | | html.on-phone .oz.phone-shell .phone-sheet | overflow-y: auto",
      "phone-shell.css | | html.on-phone .oz.phone-shell .phone-sheet | padding: 8px max(20px, env(safe-area-inset-right)) calc(20px + env(safe-area-inset-bottom) + var(--keyboard, 0px)) max(20px, env(safe-area-inset-left))",
      "phone-shell.css | @supports (height: 100dvh) | html.on-phone .oz.phone-shell .phone-sheet | max-height: calc(100dvh - env(safe-area-inset-top) - 24px)",
      "phone-shell.css | | html.on-phone .oz.phone-shell .phone-sheet > * | flex-shrink: 0",
      "phone-shell.css | | html.on-phone .oz.phone-ios .phone-facts | overflow: hidden",
      "styles.css | | .oz.app | height: 100vh",
      "styles.css | | .oz.app | overflow: clip",
      "styles.css | @media (max-width: 760px) | .oz .side.is-menu .side-pages | flex-direction: column",
      "styles.css | @media (max-width: 760px) | .oz .side.is-menu .side-pages | max-height: calc(100vh - 64px)",
      "styles.css | @media (max-width: 760px) | .oz .side.is-menu .side-pages | overflow-y: auto",
      "styles.css | @media (max-width: 760px) | .oz .side.is-menu .side-pages | padding: 10px 16px 14px",
      "styles.css | | html.on-phone .oz.app | height: 100vh",
      "styles.css | | html.on-phone .oz.app | height: 100dvh",
      "styles.css | | html.on-phone .oz.app | padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left)",
      "styles.css | @media (max-width: 760px) | html.on-phone .oz.app | padding-top: 0",
      "styles.css | @media (max-width: 760px) | html.on-phone .oz .side.is-menu .side-pages | max-height: calc(100vh - 120px - env(safe-area-inset-top))",
      "styles.css | @media (max-width: 760px) @supports (height: 100dvh) | html.on-phone .oz .side.is-menu .side-pages | max-height: calc(100dvh - 120px - env(safe-area-inset-top))",
    ]);
    // Fixed to the screen, outside the page's own side padding: in landscape its sides stay clear of the Dynamic Island.
    const sheetAt = bare("phone-shell.css").indexOf("html.on-phone .oz.phone-shell .phone-sheet { position: relative;");
    expect(sheetAt).toBeGreaterThanOrEqual(0);
    expect(around(bare("phone-shell.css"), sheetAt)).toEqual([]);
    const sheetRule = bare("phone-shell.css").slice(sheetAt, bare("phone-shell.css").indexOf("}", sheetAt));
    expect(sheetRule).toContain("padding: 8px max(20px, env(safe-area-inset-right)) calc(20px + env(safe-area-inset-bottom) + var(--keyboard, 0px)) max(20px, env(safe-area-inset-left));");
    // It scrolls (one overflow, auto), and nothing else lets a box in it shrink: no rule on a box that hides its overflow
    // (the facts box) sets its flex.
    expect(sheetRule.match(/(?:^|[;{\s])overflow(?:-[xy])?:/gu)?.length).toBe(1);
    const sheetRules: string[] = [];
    for (const file of cssFiles) {
      for (const [, selectors, body] of bare(file).matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
        if (selectors!.split(",").some(sel => /\.phone-facts$/u.test(evenly(sel)))) expect(body, `${file}: ${selectors!.trim()}`).not.toMatch(/(?:^|[;{\s])flex(?:-shrink|-grow|-basis)?:/u);
        // The sheet itself: every rule on it is in phone-shell.css.
        if (selectors!.split(",").some(sel => /\.phone-sheet$/u.test(evenly(sel)))) {
          expect(file, selectors!.trim()).toBe("phone-shell.css");
          sheetRules.push(body!);
        }
      }
    }
    // The base rule, the dvh cap and reduced motion's; only one pads it and only one sets its overflow.
    expect(sheetRules).toHaveLength(3);
    expect(sheetRules.filter(body => /(?:^|[;{\s])padding(?:-[a-z-]+)?:/u.test(body))).toHaveLength(1);
    expect(sheetRules.filter(body => /(?:^|[;{\s])overflow(?:-[a-z-]+)?:/u.test(body))).toHaveLength(1);
    // Said once: no later padding (or one side of it) in the rule undoes it.
    expect(sheetRule.match(/(?:^|[;{\s])padding(?:-[a-z-]+)?:/gu)?.length).toBe(1);
    expect(bare("phone-shell.css").match(/\.phone-sheet \{/gu)?.length).toBe(2);
    // Ozzie green fills only the one button, the current tab and the chosen person.
    const green = [...rules.matchAll(/([^{}]+)\{[^}]*background: var\(--accent(?:-tint)?\)[^}]*\}/gu)].map(m => m[1]!.trim());
    expect(green).toEqual([
      'html.on-phone .oz.phone-android .phone-tab[aria-current="page"] .phone-tab-pill',
      "html.on-phone .oz.phone-shell .phone-to-row.is-chosen .phone-to-check",
    ]);
  });
});

describe("Android's tabs at a large text size (owner decision 2026-12-14)", () => {
  // Android's web view grows text, and px line heights with it, by the phone's text size; lh, ch, cap and ex grow too,
  // but em, rem and px boxes stay (measured on the owner's Pixel, 2026-12-14). At 200% there "Visitor cards" was cut to
  // "Visitor …", "Services" and "Visitor" touched, and the badge's number was clipped. The owner chose: labels wrap to two
  // lines, a gap between tabs, and the badge grows with its number.
  it("wraps a label instead of cutting it, keeps labels apart, sizes the badge by its line on the screen, and keeps clear what the taller bar covers", async () => {
    const { readFileSync } = await import("node:fs");
    const rules = readFileSync(new URL("../src/phone-shell.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
    const bodies = (selector: string) => [...rules.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].filter(m => m[1]!.trim() === selector).map(m => m[2]!);
    const rule = (selector: string) => {
      const found = bodies(selector);
      expect(found, selector).toHaveLength(1);
      return found[0]!;
    };
    // Android's rules say it last: each has the same weight as the shared rule it overrides, so the later one wins.
    const at = (selector: string) => rules.indexOf(`${selector} {`);
    for (const part of ["phone-tab", "phone-tab-label", "phone-tab-badge"]) {
      expect(at(`html.on-phone .oz.phone-shell .${part}`)).toBeGreaterThan(0);
      expect(at(`html.on-phone .oz.phone-android .${part}`)).toBeGreaterThan(at(`html.on-phone .oz.phone-shell .${part}`));
    }
    expect(rule("html.on-phone .oz.phone-shell .phone-tab-label")).toBe(" font: 600 11px/13px var(--f-ui); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; ");
    expect(rule("html.on-phone .oz.phone-android .phone-tab-label")).toBe(" font: 500 12px/16px var(--f-ui); white-space: normal; overflow: visible; text-overflow: clip;\n  overflow-wrap: break-word; text-align: center; padding: 0 2px; ");
    // The space between labels is inside each tab: the tracks are the four equal ones they were, so at 100% no tab moves.
    const bars = bodies("html.on-phone .oz.phone-android .phone-tabs");
    expect(bars).toHaveLength(2);
    expect(bars.join("")).not.toMatch(/gap/u);
    expect(rules).toMatch(/\.phone-shell \.phone-tabs \{[^}]*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/u);
    // Services takes more than its quarter where its word needs it and the others keep theirs (issue 132).
    expect(bars[1]!.replace(/\s+/gu, " ").trim()).toBe("--bar: calc(100vw - env(safe-area-inset-left) - env(safe-area-inset-right)); --tab-line: calc((var(--phone-tabs-more) + 16px) * .75); "
      + "--services: max(var(--bar) / 4, min(var(--tab-line) * 2.2, var(--bar) - var(--tab-line) * 5.1)); grid-template-columns: minmax(0, 1fr) minmax(0, var(--services)) repeat(2, minmax(0, 1fr));");
    // A wrapped label doesn't lift its tab's icon above the others': Android's tabs line their icons up along the top.
    expect(rule("html.on-phone .oz.phone-android .phone-tab")).toBe(" gap: 4px; justify-content: flex-start; ");
    // The badge on Android: as tall as its own 18px line (font: 700 11px/18px, the shared rule's, with its 5px sides and
    // 2px border), at least as wide, so at 100% it is the 32 by 22 it was and it grows with its number. The shared rule
    // keeps px for an iPhone (lh is iOS 16.4 and later).
    expect(rule("html.on-phone .oz.phone-shell .phone-tab-badge")).toBe(" position: absolute; top: -6px; left: calc(50% + 4px); min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px;\n  background: var(--attn); color: var(--on-attn); font: 700 11px/18px var(--f-ui); text-align: center; border: 2px solid var(--surface); box-sizing: content-box; ");
    expect(rule("html.on-phone .oz.phone-android .phone-tab-badge")).toBe(" top: -2px; left: calc(50% + 6px); border-color: var(--sunken); z-index: 1; pointer-events: none;\n  min-width: max(18px, calc(1lh - 10px)); height: 1lh; border-radius: calc(1lh / 2); ");
    expect(rule("html.on-phone .oz.phone-android .phone-tab:last-child .phone-tab-badge")).toBe("\n  translate: min(0px, calc((var(--bar) - var(--services)) / 6 - 8px - 100%)); ");
    expect(rules).toMatch(/html\.on-phone \.oz\.phone-android \.phone-tabs \{ left: 0; right: 0; bottom: 0; padding: 12px env\(safe-area-inset-right\) calc\(16px \+ env\(safe-area-inset-bottom\)\) env\(safe-area-inset-left\);/u);
    // Widths of Services and of each other tab, for a bar (the screen less its safe-area sides) and a text size.
    const kept = (zoom: number) => { const lh = 24 * zoom; return Math.max(0, Math.min(lh * 4 / 3 - 16, (lh - 24) * 6)); };
    const services = (bar: number, zoom: number) => { const line = (kept(zoom) + 16) * .75; return Math.max(bar / 4, Math.min(line * 2.2, bar - line * 5.1)); };
    const other = (bar: number, zoom: number) => (bar - services(bar, zoom)) / 3;
    for (const bar of [280, 320, 360, 411, 700, 923]) {
      expect(services(bar, 1), `${bar}: four quarters at 100%`).toBe(bar / 4);
      for (const zoom of [.85, 1, 1.15, 1.3, 1.5, 1.8, 2]) expect(other(bar, zoom), `${bar} ${zoom}`).toBeGreaterThan(0);
    }
    // Roboto at 200% (the emulator): "Services" in bold fits its tab's 2px sides, and "Visitor" its own.
    expect(services(360, 2)).toBeCloseTo(105.6);
    expect(other(360, 2)).toBeGreaterThan(81.6);
    expect(services(320, 2)).toBe(80);
    // Geometry, pill-relative (64px pill centred in its tab; the badge starts 38px in, the icon is 20 to 44).
    // A one- or two-digit badge (text up to 18px wide at 100%) is 32 wide at 100%, 40 at 200%.
    const wide = (zoom: number, text: number) => Math.max(18, 18 * zoom - 10, text * zoom) + 10 + 4;
    expect(wide(1, 13)).toBe(32);
    expect(wide(2, 13)).toBe(40);
    const left = (screen: number, width: number, last: boolean, zoom: number) => 38 + (last ? Math.min(0, other(screen, zoom) / 2 - 8 - width) : 0);
    for (const screen of [320, 360, 411, 923]) for (const zoom of [1, 1.5, 2]) for (const text of [7, 13, 20]) {
      const width = wide(zoom, text), tab = other(screen, zoom), next = (tab + services(screen, zoom)) / 2;
      // More's stays inside its tab, 2px from its edge.
      expect(left(screen, width, true, zoom) + width, `${screen} ${zoom} ${text}`).toBeLessThanOrEqual(32 + tab / 2 - 2 + 1e-9);
      // Today's, with one or two digits, stays clear of Services' pill (a whole tab to the right of Today's); a wider one
      // paints over it (z-index), never under.
      if (text <= 13) expect(left(screen, width, false, zoom) + width, `${screen} ${zoom} ${text}`).toBeLessThanOrEqual(next);
    }
    expect(rules).toContain("html.on-phone .oz.phone-android .phone-tab-pill { width: 64px;");
    // lh only in Android's badge (3) and what is kept clear for Android's bar (2), never in an iPhone's rule.
    expect(rules.match(/\dlh\b/gu)?.length).toBe(5);
    expect(rules).not.toMatch(/\.phone-ios[^{]*\{[^}]*\dlh\b/u);
    // What is kept clear for the bar (the page's foot, the buttons pinned over it) grows with it: worked out once from
    // Ozzie's own 24px line (16px text, line-height 1.5), as px the pages inherit. Nothing at 100%; from 115% (Android's
    // next size) up, two lines of a label's 16px line less the 16px the bar has to spare at 100% (52px tab, 32+4+16).
    const hearth = readFileSync(new URL("../src/hearth.css", import.meta.url), "utf8");
    expect(hearth).toMatch(/\n\.oz\{[^}]*font-size:var\(--t-md\);line-height:1\.5;/u);
    expect(hearth).toContain("--t-md:16px;");
    expect(rules).toContain('@property --phone-tabs-more { syntax: "<length>"; inherits: true; initial-value: 0px; }');
    const android = bodies("html.on-phone .oz.phone-shell.phone-android").map(body => body.trim());
    expect(android).toEqual(["--phone-tabs: calc(80px + var(--phone-tabs-more));", "--phone-tabs-more: max(0px, min(calc(1lh * 4 / 3 - 16px), calc((1lh - 24px) * 6)));"]);
    expect(rules).not.toMatch(/\.main::(?:after|before)/u);
    const more = kept;
    const grown = (zoom: number, lines: number) => Math.max(0, 32 + 4 + lines * 16 * zoom - 52);
    expect(more(1)).toBe(0);
    expect(more(0.85)).toBe(0);
    for (const zoom of [1.15, 1.3, 1.5, 1.8, 2]) for (const lines of [1, 2]) expect(more(zoom) + 1e-9, `${zoom} ${lines}`).toBeGreaterThanOrEqual(grown(zoom, lines));
    // A tab's icon moves left by a sixth of what is kept clear for the bar (0 at 100%, 8px at 200%) when it has a badge.
    expect(rule("html.on-phone .oz.phone-android .phone-tab-pill:has(.phone-tab-badge) .ic")).toBe(" translate: calc(var(--phone-tabs-more) / -6); ");
    // Its three dots (icons.tsx: round-capped points at 5.5, 12 and 18.5 of 24; hearth.css: stroke 1.6, so 0.8 either side,
    // in a 24px icon 20px into the pill): with one or two digits the last dot stays clear of the badge, from 360px wide
    // up.
    expect(readFileSync(new URL("../src/icons.tsx", import.meta.url), "utf8")).toContain('more: "M5.5 12h.01M12 12h.01M18.5 12h.01",');
    expect(readFileSync(new URL("../src/hearth.css", import.meta.url), "utf8")).toContain(".ic{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;");
    expect(rule("html.on-phone .oz.phone-shell .phone-tab-pill .ic")).toBe(" width: 24px; height: 24px; ");
    const shift = (zoom: number) => more(zoom) / 6;
    expect(shift(1)).toBe(0);
    expect(shift(2)).toBe(8);
    // At 100%, as before this change, the badge (32 by 22 from 2px above the pill, its border box rounded 9px) is beside
    // the last dot (18.5 to 18.51, at 16): the dot is outside its lower-left corner's round, centred at (47, 11).
    expect(Math.hypot(38 + 9 - 38.51, 20 - 9 - 16) - 0.8).toBeGreaterThan(9);
    // From 150% up the badge is as tall as the icon's middle and beyond, so the dot clears it to its left.
    for (const screen of [360, 411, 923]) for (const zoom of [1.5, 2]) {
      expect(20 + 18.51 + 0.8 - shift(zoom), `${screen} ${zoom}`).toBeLessThanOrEqual(left(screen, wide(zoom, 13), true, zoom));
    }
    // Today's calendar (icons.tsx: a square from 5 to 19 of 24, stroke 1.6) clears its badge, which doesn't move, at 200%.
    expect(readFileSync(new URL("../src/icons.tsx", import.meta.url), "utf8")).toContain('today: "M5 6h14v14H5z');
    expect(20 + 19 + 0.8 - shift(2)).toBeLessThanOrEqual(left(411, wide(2, 7), false, 2));
    // A short Android window gives up its tabs only for writable text entry.
    const writing = 'html.on-phone .oz.phone-android:has(:is(textarea, input:not([type]), input[type="text"], input[type="search"], input[type="tel"], input[type="url"], input[type="email"], input[type="password"], input[type="number"]):read-write:focus)';
    expect(rule(writing)).toContain("--phone-tabs: 0px");
    expect(rule(writing + " .phone-tabs")).toContain("display: none");
    expect(rules.match(/var\(--phone-tabs\)/gu)?.length).toBe(1);
    expect(rule("html.on-phone .oz.phone-shell .main")).toContain("padding: 0 16px calc(var(--phone-tabs) + 32px + env(safe-area-inset-bottom) + var(--keyboard, 0px));");
    // The welcome's paper under its pinned buttons covers that padding and the 8px they stick above it (issue 132).
    const start = readFileSync(new URL("../src/phone-start.css", import.meta.url), "utf8");
    expect(start).toMatch(/\.phone-start:not\(\.pins-first\):not\(\.pins-none\) \.phone-start-acts::after,\n[^{]*\.phone-start\.pins-first \.phone-start-first::after \{ content: ""; position: absolute; top: 100%; left: 0; right: 0;\n\s+height: calc\(env\(safe-area-inset-bottom\) \* 2 \+ 40px\); background: var\(--paper\); \}/u);
    expect(start).toContain("html.on-phone .oz.phone-shell.phone-bare .phone-promise { position: relative; z-index: 6; }");
    expect(start).toMatch(/\.pins-first \.phone-start-first \{ position: sticky; bottom: calc\(var\(--phone-tabs\) \+ env\(safe-area-inset-bottom\) \+ 8px\);/u);
    expect(readFileSync(new URL("../src/phone-start.css", import.meta.url), "utf8")).toMatch(/\.phone-start-acts \{ position: sticky; bottom: calc\(var\(--phone-tabs\) \+ env\(safe-area-inset-bottom\) \+ 8px\);/u);
  });
});

describe("a change is offered only on a check of the service Settings names (safety review of NEVER-LIST item 11, round 5)", () => {
  it("after another service is picked in Settings and before a check of it comes in, the old check's people have no Add", async () => {
    connected();
    native.changes = ORG; native.second = true;
    native.keychain = { ...CHECKED, scopes: "services-and-operations" } as typeof native.keychain;
    const app = await start(PIXEL);
    const openPeople = async () => {
      await app.click(app.tab("Services")!);
      for (const b of all(page()).filter(n => n.tagName === "BUTTON" && /who could/iu.test(n.textContent) && attr(n, "aria-expanded") !== "true")) await app.click(b);
    };
    const adds = () => all(page()).filter(n => n.tagName === "BUTTON" && /^Add .+ in Planning Center…$/u.test(n.textContent.trim())).map(n => n.textContent.trim());
    await openPeople();
    expect(adds().length).toBeGreaterThan(0);
    // No check from here on comes back.
    native.next = () => { throw "unavailable"; };
    await app.click(app.tab("More")!);
    await app.click(app.row("Settings")!);
    const select = all(page()).find(n => n.tagName === "SELECT" && all(n).some(o => attr(o, "value") === "1600"))!;
    expect(select, "the service choice").toBeDefined();
    await app.change(select, "1600");
    const plan = byClass("picker-plans").flatMap(all).find(n => n.tagName === "INPUT")!;
    await app.toggle(plan, true);
    await app.settle();
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ serviceTypeId: "1600", planId: "92902333" });
    await openPeople();
    expect(adds()).toEqual([]);
    expect(native.sent.some(c => c.command === "change_prepare")).toBe(false);
  }, 120_000);
});

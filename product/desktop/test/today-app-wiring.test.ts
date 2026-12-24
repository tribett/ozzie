// FLO-3488: App's wiring of Today, mounted as the restyle goldens mount it (phone-restyle-a.test.ts's harness).
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { onZone } from "./zone.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { withFictionalOperationsOff } from "../../../core/src/fictional-operations.js";
import { wednesdayCapture, WEDNESDAY_PLAN, WEDNESDAY_ZONE } from "../../../core/test/fixtures/service-days/wednesday.js";

const ORG = "1001";
const YOUTH_PLAN = "94000001";
const native = vi.hoisted(() => ({
  status: null as Record<string, unknown> | null, keychain: null as Record<string, unknown> | null,
  recordings: [] as { organization: string; plan_id: string; completed_at: string; path_id: string }[], saved: new Map<string, unknown>(),
  sent: [] as { command: string; args: Record<string, unknown> }[], phone: false, youthAt: "", youthFails: false, mainFails: false, allFilled: false,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    native.sent.push({ command, args });
    switch (command) {
      case "connection_status": return native.status;
      case "check_saved_connection": { native.status = native.keychain ? { ...native.keychain } : null; return native.status; }
      case "list_service_types": return { items: [{ id: "1500", name: "Weekend Service" }], more: false };
      case "list_upcoming_plans": return { items: [{ id: "92902197", title: null, series_title: null, dates: "November 22, 2026", sort_date: "2026-11-22T14:30:00Z" }], more: false };
      case "dev_defaults": return { clientId: "", organization: "", serviceTypeId: "", planId: "", autopilot: false };
      case "list_sunday_recordings": return native.recordings.filter(r => r.organization === args.organization);
      case "load_sunday_recording": { const c = native.saved.get(String(args.pathId)); if (!c) throw { recording: "not-found" }; return c; }
      case "check_sunday": {
        const plan = String(args.planId);
        if (plan === "94000001" && native.youthFails) throw { network: "Planning Center didn't answer." };
        if (plan === "94000001" && native.youthAt) return { ...withFictionalOperationsOff({ ...wednesdayCapture(), service_type_id: String(args.serviceTypeId) }), plan_id: plan, completed_at: native.youthAt };
        if (plan !== "94000001" && native.mainFails) throw { network: "Planning Center didn't answer." };
        // Every role filled: nothing to decide, so no Sunday card on Today.
        if (plan !== "94000001" && native.allFilled) {
          const c = { ...structuredClone(withFictionalOperationsOff(nov22Capture())), plan_id: plan, completed_at: new Date().toISOString() };
          for (const r of c.reads.filter(r => r.collection === "needed_positions")) (r.body as { data: unknown[] }).data = [];
          return c;
        }
        // The other service watched is the fictional Wednesday, of its own service type (core's service-days fixture).
        const base = plan === "94000001" ? { ...wednesdayCapture(), service_type_id: String(args.serviceTypeId) } : nov22Capture();
        return { ...withFictionalOperationsOff(base), plan_id: plan, completed_at: new Date().toISOString() };
      }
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
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/app", () => ({ onBackButtonPress: vi.fn(async () => ({ unregister: async () => {} })) }));

const dom = installFakeDom();
// The goldens were written on a Mac on New York time, and the pages say times in this Mac's zone: every test here runs on
// that zone, so a run on UTC (or anywhere else) compares like with like (review C5 M1).
onZone("America/New_York");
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
const attr = (n: El | undefined, a: string) => (n as unknown as { getAttribute?: (a: string) => string | null } | undefined)?.getAttribute?.(a) ?? null;
const classed = (n: El, c: string) => (attr(n, "class") ?? "").split(/\s+/u).includes(c);
const byClass = (c: string, under: El = page()) => all(under).filter(n => classed(n, c));
const CHECKED = { state: "connected", organization: ORG, checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), source: "Planning Center /oauth/userinfo", problem: null,
  in_use: { organization: ORG, client_id: "", name: "Fictional Grace Church" }, organization_name: "Fictional Grace Church", scopes: "services", revision: 1 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };

let unmount: (() => Promise<void>) | null = null;
beforeEach(() => {
  vi.resetModules();
  // Just after the fictional church's check, before its Sunday (core fictional-sunday.ts), as the Services tests are.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-11-20T15:05:00Z"));
  kept.clear(); native.saved.clear(); native.sent = []; native.status = null; native.keychain = null; native.recordings = []; native.youthAt = ""; native.youthFails = false; native.mainFails = false; native.allFilled = false;
});
afterEach(async () => {
  await unmount?.(); unmount = null; vi.useRealTimers();
  const { markPhone } = await import("../src/phone.js");
  markPhone({ classList: { add: () => {} } }, MAC);
});

/** A church connected and checked, with its last check saved (phone-shell.test.ts's own). */
function connected() {
  kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: "1500", planId: "92902197" }));
  const path = `sunday-${ORG}-92902197-1763218810000.json`;
  native.recordings = [{ organization: ORG, plan_id: "92902197", completed_at: "2026-11-15T15:00:10Z", path_id: path }];
  native.saved.set(path, { ...withFictionalOperationsOff(nov22Capture()), kind: "recording" });
  native.keychain = { ...CHECKED };
}
/** The same church watching a second service, Youth Night on Wednesday (watched-services.ts), with its own saved check. */
function twoServices() {
  connected();
  kept.set("ozzie.also-watched.v1", JSON.stringify({ organization: ORG, services: [{ serviceTypeId: "2200", planId: YOUTH_PLAN, name: "Youth Night",
    sort_date: WEDNESDAY_PLAN.sort_date, times: [...WEDNESDAY_PLAN.times], zone: WEDNESDAY_ZONE, past: [] }] }));
  const path = `sunday-${ORG}-${YOUTH_PLAN}-1763218811000.json`;
  native.recordings.push({ organization: ORG, plan_id: YOUTH_PLAN, completed_at: "2026-11-15T15:00:11Z", path_id: path });
  native.saved.set(path, { ...withFictionalOperationsOff({ ...wednesdayCapture(), service_type_id: "2200" }), plan_id: YOUTH_PLAN, kind: "recording" });
}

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
  const click = async (n: El) => { await act(async () => { props(n).onClick!({ preventDefault() {}, stopPropagation() {}, currentTarget: n, target: n }); await tick(); }); await settle(); };
  const button = (label: string, under: El = page()) => all(under).find(n => n.tagName === "BUTTON" && n.textContent.trim().startsWith(label));
  const press = async (label: string, under: El = page()) => { const b = button(label, under); expect(b, `a button "${label}"`).toBeDefined(); await click(b!); };
  const heading = () => all(page()).find(n => n.tagName === "H1")?.textContent ?? "";
  /** A page by its name: the Mac's sidebar link, or a phone's tab, or More's row. */
  const go = async (label: string) => {
    const aside = all(page()).find(n => n.tagName === "ASIDE");
    if (aside) { await click(all(aside).find(n => n.tagName === "A" && n.textContent.startsWith(label))!); return; }
    const tab = byClass("phone-tab").find(t => byClass("phone-tab-label", t)[0]?.textContent === label);
    if (tab) { await click(tab); return; }
    await click(byClass("phone-tab").find(t => byClass("phone-tab-label", t)[0]?.textContent === "More")!);
    await click(byClass("phone-list-row").find(r => byClass("phone-list-label", r)[0]?.textContent === label)!);
  };
  return { settle, click, button, press, heading, go };
}
async function closeApp() { await unmount?.(); unmount = null; native.status = null; vi.resetModules(); }


// App's own wiring of Today (FLO-3488 review, round 7): what Services shows is taken as seen, and the card hears every
// watched service's check and its problem. The pieces are tested on their own in today-groups.test.ts; this is App.

describe("App wires Today to Services and to every watched service (FLO-3488)", () => {
  it("F3: a newer check's marks on the Sunday card go once Services has been on screen", async () => {
    connected();
    const app = await start(MAC);
    await app.go("Visitor cards");
    // Today last showed this plan at an older check, with no decision lines: every line of this check is new to it.
    kept.set("ozzie.today.sunday-shown.v1", JSON.stringify({ version: 1, shown: { plan_id: "92902197", checked_at: "2026-11-14T15:00:00Z", values: {}, marks: {},
      checks: { "": "2026-11-14T15:00:00Z" } } }));
    await app.go("Today");
    expect(app.heading()).toBe("What needs you today");
    expect(byClass("today-mark").map(n => n.textContent)).toContain("New");
    // Services on screen: what it shows is seen, so back on Today the marks are gone.
    await app.go("Services");
    await app.go("Today");
    expect(byClass("today-mark").map(n => n.textContent)).toEqual([]);
    await closeApp();
  }, 120_000);

  it("F2: the card says the older of two services' checks, and offers Check now for it", async () => {
    twoServices();
    // Youth Night's check, read this round, finished three hours ago; the first service's just now.
    native.youthAt = "2026-11-20T12:05:00Z";
    const app = await start(MAC);
    await app.go("Today");
    expect(app.heading()).toBe("What needs you today");
    const where = byClass("find-where").map(n => n.textContent).find(t => t.startsWith("Planning Center Services · Checked"));
    expect(where).toBe("Planning Center Services · Checked 7:05 AM");
    expect(app.button("Check now")).toBeDefined();
    await closeApp();
  }, 120_000);

  it("another service's check that failed: Today says so beside Check now, and that the picture isn't full (Antigravity round 10)", async () => {
    twoServices();
    // The first service has nothing to decide; Youth Night's check fails, so its part isn't on the page.
    native.youthFails = true;
    native.allFilled = true;
    const app = await start(MAC);
    await app.go("Today");
    expect(app.button("Check now")).toBeDefined();
    expect(byClass("today-check-problem")[0]?.textContent).toMatch(/\S/u);
    expect(page().textContent).toMatch(/couldn't be checked, so this isn't a full picture\./u);
    expect(page().textContent).not.toMatch(/Nothing (in your services|on Sunday) needs a decision\./u);
    await closeApp();
  }, 120_000);

  it("F2: a Check now that fails says why beside the button", async () => {
    twoServices();
    native.youthAt = "2026-11-20T12:05:00Z";
    const app = await start(MAC);
    await app.go("Today");
    expect(byClass("today-check-problem")[0]?.textContent ?? "").toBe("");
    // Planning Center stops answering, and the person asks for a check from Today.
    native.mainFails = true;
    await app.press("Check now");
    expect(byClass("today-check-problem")[0]?.textContent).toMatch(/\S/u);
    await closeApp();
  }, 120_000);

  it("F19: a Sunday card that leaves Today while Services is on screen, and comes back later, is on Today since it came back", async () => {
    connected();
    const app = await start(MAC);
    await app.go("Today");
    expect(JSON.parse(kept.get("ozzie.today.first-seen.v1") ?? "{}").items).toHaveProperty(["sunday:92902197"]);
    // On Services, a check finds every role filled: the card is gone from Today, which isn't on screen.
    await app.go("Services");
    native.allFilled = true;
    await app.press("Check Planning Center now");
    expect(JSON.parse(kept.get("ozzie.today.gone.v1") ?? "{}").items).toHaveProperty(["sunday:92902197"]);
    // As if the card was first on Today on Monday and left two hours ago (the fixture's reads keep their own times, so
    // the clock stays): someone declines, and back on Today the card's age starts again.
    kept.set("ozzie.today.first-seen.v1", JSON.stringify({ version: 1, items: { "sunday:92902197": "2026-11-16T15:00:00.000Z" } }));
    kept.set("ozzie.today.gone.v1", JSON.stringify({ version: 1, items: { "sunday:92902197": "2026-11-20T13:00:00.000Z" } }));
    native.allFilled = false;
    await app.press("Check Planning Center now");
    await app.go("Today");
    expect(byClass("find-age").map(n => n.textContent).find(t => t.startsWith("On Today"))).toBe("On Today since 10:05 AM");
    await closeApp();
  }, 120_000);

  it("F19: a check gone out of date while Services is on screen is not the Sunday card leaving (Fable round 9)", async () => {
    connected();
    const app = await start(MAC);
    await app.go("Today");
    await app.go("Services");
    // Planning Center stops answering and the check on screen goes out of date: it shows no decisions, but says nothing.
    native.mainFails = true;
    vi.setSystemTime(new Date("2026-11-20T15:50:00Z"));
    await app.settle(10);
    expect(page().textContent).toContain("out of date");
    expect(JSON.parse(kept.get("ozzie.today.gone.v1") ?? "{}").items ?? {}).not.toHaveProperty(["sunday:92902197"]);
    await closeApp();
  }, 120_000);
});

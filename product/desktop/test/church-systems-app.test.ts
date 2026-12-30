// The whole app for a church on B1 Church or Breeze, on a fake native side (fictional data only; no key, no Keychain,
// no network): a brand-new Mac's first run through "What does your church use?", B1 Church's key and address, the plan
// Ozzie picks, the time zone question, and the first result; then a relaunch that reads the service once on opening;
// and every page a pastor on another system reaches, said in that system's words, with nothing of Planning Center's.
import { readFileSync } from "node:fs";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { b1Capture, b1KidsCapture, breezeCapture, breezeKidsCapture, breezeUntimedCapture } from "../../../core/test/church-systems/fixtures.js";
import { fictionalGenesis } from "../../../core/src/church-systems/fictional.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { promise } from "../src/promises.js";
import { pickReply, SUNDAY_MORNING } from "./onboarding-fakes.js";
import { storesWithNames } from "./name-stores.js";

const STORES = await storesWithNames();

const native = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], connect: [] as string[], capture: "" as string, keyGone: false, failForget: false, forgetting: null as Promise<void> | null,
  choices: null as unknown, pcSaved: null as unknown, pcStatus: null as unknown, saved: "" as string, savedList: null as unknown, loadDelay: 0,
  checkHold: null as Promise<void> | null, sharing: false,
  /** Planning Center's live check, for a case that reads it; without one it never answers, nor does a sign-out. `pcHold`: what it waits for. */
  pcCheck: null as unknown, pcHold: null as Promise<void> | null,
  /** Planning Center's list of services, for the first time a case asks for it. */
  pick: null as unknown,
  /** An AI model set up on this Mac, and every request it was sent. */
  model: false, steps: [] as unknown[],
  /** This Mac's own record of the changes made in Planning Center, newest first (native's change_history, a page of it, and change_roles, every role in it). */
  changesMade: null as unknown,
  /** The AI's answer to each step waits until this settles. */
  stepHold: null as Promise<void> | null }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    native.calls.push([command, args]);
    if (command === "dev_defaults" || command === "connection_status") await new Promise(r => setTimeout(r, 20));
    switch (command) {
      case "connection_status": return native.pcStatus;
      case "check_saved_connection": return native.pcStatus;
      case "dev_defaults": return { clientId: "", organization: "", serviceTypeId: "", planId: "", autopilot: false };
      case "planning_center_app": return true;
      // A Mac that used Planning Center before switching keeps its saved Planning Center checks (native's, per church).
      case "pick_service": { const pick = native.pick; native.pick = null; return await pick ?? new Promise(() => {}); }
      case "check_sunday": await native.pcHold; return native.pcCheck ?? new Promise(() => {});
      case "disconnect_planning_center": if (!native.pcCheck) return new Promise(() => {}); native.pcStatus = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null }; return native.pcStatus;
      case "delete_sunday_recordings": if (args["organization"] === "1001") native.pcSaved = null; return null;
      case "list_sunday_recordings": return native.pcSaved && args["organization"] === ((native.pcSaved as { organization?: string }).organization ?? "1001") ? [{ organization: args["organization"], plan_id: "9001", completed_at: "2026-11-20T15:00:00Z", path_id: "saved-1" }] : [];
      case "load_sunday_recording": return native.pcSaved ? { ...native.pcSaved as object, kind: "recording" } : Promise.reject("not-found");
      case "change_history": return native.changesMade ? (native.changesMade as unknown[]).slice(0, args["limit"] as number) : new Promise(() => {});
      case "change_roles": return [...new Set((native.changesMade as { role: string }[] ?? []).map(r => r.role))];
      case "background_info": return { fastSchedule: false, probe: false, tickMs: 30_000 };
      case "update_status": return null;
      case "notification_permission": return "unknown";
      case "ledger_admit": case "ledger_transition": case "ledger_event": return native.model ? null : new Promise(() => {});
      case "agent_step": native.steps.push(structuredClone(args.request)); await native.stepHold; return { content: '{"answer":"not-covered"}', tool_calls: [], finish: "stop" };
      case "reword_draft": return "Hi [Volunteer A],\n\nCould you help as [Role]? No pressure at all.\n\nThank you,\n[Your name]";
      case "remember_watched_services": return null;
      case "model_status": return native.model ? { configured: true, route: "local", label: "AI model on this Mac (qwen3:8b)", setup: "ready", key_account: null, checked_at_ms: Date.parse("2026-11-20T15:00:00Z") } : { configured: false, route: "none", label: "", setup: "no-route" };
      case "responsibility_list": throw "unavailable";
      case "set_no_ai": return { configured: false, route: "none", label: "", setup: "no-route" };
      case "own_key_providers": return [];
      case "managed_offer": return { open: false, reason: "closed" };
      // No key kept and no Ollama installed by Ozzie: a Mac with nothing of AI's on it.
      case "own_key_count": return 0;
      case "ollama_install_history": return null;
      // The church systems' commands (src-tauri/src/church_systems.rs), with fictional answers.
      case "church_system_connect": {
        const outcome = native.connect.shift() ?? "works";
        return outcome === "works" ? { outcome, church: { id: "CHU0000cedar", name: "Cedar Hollow Fellowship" } } : { outcome, church: null };
      }
      case "church_system_choices": return native.choices ?? { outcome: "ok", choices: [{ id: "PLA0000nov22", day: "2099-11-22", name: "Sunday Gathering", shared: true }] };
      case "church_system_check": {
        await native.checkHold;
        if (native.keyGone) return { outcome: "key-refused", capture: null };
        // B1 Church's own zone is back-filled; the confirmed zone (an argument) is what the check is placed in.
        const zone = typeof args.zone === "string" ? args.zone : null;
        // Genesis's events are placed in the zone the person gave (native genesis.rs), as its capture says.
        const given = native.capture ? JSON.parse(native.capture) as { system: string; church: { time_zone: string | null } } : null;
        if (given?.system === "genesis" && zone) given.church.time_zone = zone;
        return { outcome: "ok", capture: given ? JSON.stringify(given) : JSON.stringify(b1Capture({ church: { id: "CHU0000cedar", time_zone: zone ?? "America/Chicago" } })) };
      }
      case "church_system_verify": return { outcome: "works", church: { id: "CHU0000cedar", name: "Cedar Hollow Fellowship" } };
      case "church_system_forget": await native.forgetting; return native.failForget ? "locked" : null;
      case "prepare_card_reader": return "not-available";
      case "choose_card_photos": return new Uint8Array([1, 0, 0, 0, 12, 137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
      case "church_system_saved": return [];
      // A check kept on this Mac (native's saved checks), when the case sets one.
      case "church_system_saved_checks": return native.savedList ?? (native.saved ? [{ path_id: "b1.CHU0000cedar.PLA0000nov22.1795014004000.json", service_id: "PLA0000nov22", completed_at: "2026-11-19T15:00:04Z" }] : []);
      case "church_system_load_check": { const read = native.saved; if (native.loadDelay) await new Promise(r => setTimeout(r, native.loadDelay)); return read ? { outcome: "ok", capture: read } : { outcome: "not-found", capture: null }; }
      case "church_system_delete_checks": { const had = native.saved ? 1 : 0; native.saved = ""; return had; }
      // The copies for other AI apps and for Siri, both on when the case says so.
      case "sharing_check_status": case "shortcuts_status": return native.sharing;
      case "share_last_check": case "clear_shared_check": case "save_shortcuts_check": case "clear_shortcuts_check": return null;
      // The coverage notice: native shows its own fixed words.
      case "notify_sunday_attention": return null;
      // Ozzie is on screen, as when a person opens it: what an iPhone or iPad waits for before it checks (on-screen-first.ts).
      case "phone_on_screen": return true;
      default: return new Promise(() => {});
    }
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

const dom = installFakeDom();
// The page is on screen, as an iPhone's or iPad's waits for before it checks (on-screen-first.ts).
Object.assign(globalThis.document as object, { visibilityState: "visible" });
const kept = new Map<string, string>();
const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, String(v)); },
  removeItem: (k: string) => { kept.delete(k); }, clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
Object.assign(globalThis, { localStorage: storage });
Object.assign(globalThis.window as object, { localStorage: storage });

const tick = () => new Promise(r => setTimeout(r, 0));
const all = (n: { childNodes: unknown[] }): unknown[] => [n, ...n.childNodes.flatMap(c => all(c as { childNodes: unknown[] }))];
const buttonStarting = (text: string) => all(dom.root as unknown as { childNodes: unknown[] })
  .find(n => (n as { tagName?: string }).tagName === "BUTTON" && ((n as { textContent: string }).textContent ?? "").startsWith(text)) as Parameters<typeof dom.press>[0] | undefined;
type Props = Record<string, { onClick?: (e: unknown) => void; onChange?: (e: unknown) => void }>;
const propsOf = (el: unknown) => { const o = el as Props; return o[Object.keys(o).find(k => k.startsWith("__reactProps$"))!]; };
const byId = (id: string) => all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { getAttribute?: (a: string) => string | null }).getAttribute?.("id") === id);
/** A second Planning Center service a Mac watched before it switched systems, and anything that would show it. */
const WATCHED_TOO = { serviceTypeId: "8002", planId: "9002", name: "Saturday Vigil", sort_date: "2026-11-21T18:00:00Z", times: [], zone: "America/Chicago", past: [] };
const SEVERAL_SERVICES = /Saturday Vigil|Watch another service|Which services Ozzie watches|across \d+ services|Your services have|in your services/u;
const byIdIn = (root: unknown, id: string) => all(root as { childNodes: unknown[] }).some(n => (n as { getAttribute?: (a: string) => string | null }).getAttribute?.("id") === id);

/**
 * Where a page says Planning Center by name, other than its own plain lines that something works with Planning Center
 * only (which a pastor on another system is meant to read): a few words around each, so a failure shows where.
 */
const misnamed = (text: string) => {
  const rest = text.replace(/[^.]*(?:work|works) with Planning Center only for now[^.]*\./gu, "").replace(/Ozzie can't do (?:this|these) with [A-Za-z0-9 ]+ yet\./gu, "");
  return [...rest.matchAll(/Planning Center/gu)].map(m => rest.slice(Math.max(0, m.index - 60), m.index + 60));
};
let unmount: (() => Promise<void>) | null = null;
// The fixtures' checks were read at 15:00 UTC on November 20: the app's clock is just after.
// Each case is a fresh app: the page's module-level schedulers (proactive.ts, the jobs' runner) never carry over.
beforeEach(() => { vi.resetModules(); vi.useFakeTimers({ shouldAdvanceTime: true }); vi.setSystemTime(new Date("2026-11-20T15:05:00Z")); kept.clear(); native.calls = []; native.connect = []; native.capture = ""; native.keyGone = false; native.failForget = false; native.forgetting = null;
  native.stepHold = null; native.choices = null; native.pcSaved = null; native.pcStatus = null; native.saved = ""; native.savedList = null; native.loadDelay = 0; native.checkHold = null; native.sharing = false; native.changesMade = null; native.model = false; native.steps = []; native.pcCheck = null; native.pcHold = null; native.pick = null; });
afterEach(async () => { await unmount?.(); unmount = null; vi.useRealTimers(); });

async function launch() {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { App } = await import("../src/App.js");
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(React.createElement(App)); });
  const settle = async (n = 30) => { for (let i = 0; i < n; i++) await act(async () => { await tick(); }); };
  await settle();
  unmount = async () => { await act(async () => { root.unmount(); }); };
  const press = async (label: string) => {
    const b = dom.button(label) ?? buttonStarting(label);
    if (!b) throw new Error(`no button "${label}" in: ${dom.seen().slice(0, 700)}`);
    await act(async () => { dom.press(b); await tick(); });
    await settle();
  };
  const type = async (id: string, value: string) => { await act(async () => { propsOf(byId(id))?.onChange?.({ target: { value } }); await tick(); }); await settle(); };
  const waitFor = async (text: string) => {
    for (let i = 0; i < 40 && !dom.seen().includes(text); i++) { await act(async () => { await vi.advanceTimersByTimeAsync(250); }); await settle(5); }
    if (!dom.seen().includes(text)) throw new Error(`never saw "${text}" in: ${dom.seen().slice(0, 900)}`);
  };
  const link = (label: string) => all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "A" && (n as { textContent: string }).textContent.startsWith(label));
  const follow = async (a: unknown) => {
    await act(async () => { propsOf(a)?.onClick?.({ preventDefault() {} }); await tick(); });
    await settle();
  };
  /** The sidebar's link; on a phone its tab, or More's tab and then More's row (owner decision 2026-12-09). */
  const go = async (label: string) => {
    if (!link(label)) {
      const more = all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "A" && (n as { getAttribute?: (a: string) => string | null }).getAttribute?.("class") === "phone-tab"
        && (n as { textContent: string }).textContent.startsWith("More"));
      if (more) await follow(more);
    }
    await follow(link(label));
  };
  return { press, type, waitFor, go, settle };
}

describe("a brand-new Mac on B1 Church", () => {
  it("asks which system, connects B1 Church with its key and address, picks the plan, asks the time zone, and shows the first result", async () => {
    const app = await launch();
    await app.waitFor("What does your church use?");
    await app.press("B1 Church");
    // The three first screens in B1 Church's words come first (issue 64).
    expect(dom.seen()).toContain("1 of 3: Ozzie helps you get ready for Sunday");
    expect(dom.seen()).toContain("Each week Ozzie reads your church's B1 Church");
    await app.press("Next"); await app.press("Next"); await app.press("Get started");
    expect(dom.seen()).toContain("Connect B1 Church");
    expect(dom.seen()).toContain("Ozzie reads your church's B1 Church account from api.churchapps.org.");
    await app.type("fr-system-address", "cedarhollow.b1.church");
    native.connect = ["not-found"];
    await app.press("Paste my key");
    expect(dom.seen()).toContain("B1 Church doesn't know a church at cedarhollow.b1.church.");
    await app.press("Paste my key");
    const connects = native.calls.filter(([c]) => c === "church_system_connect").map(([, a]) => a);
    expect(connects).toEqual([{ system: "b1", address: "cedarhollow", how: "paste" }, { system: "b1", address: "cedarhollow", how: "paste" }]);
    // The plan Ozzie picked, read at once; B1 Church's back-filled zone is asked about before anything is checked.
    await app.waitFor("Is that right?");
    // Named by its everyday name and city (round 3); the IANA name is what is kept.
    expect(dom.seen()).toContain("B1 Church says your church's time zone is Central Time (Chicago).");
    await app.press("Use Central Time (Chicago)");
    await app.waitFor("3 things need a decision");
    const checks = native.calls.filter(([c]) => c === "church_system_check").map(([, a]) => a);
    expect(checks.at(-1)).toEqual({ system: "b1", churchId: "CHU0000cedar", serviceId: "PLA0000nov22", zone: "America/Chicago" });
    expect(dom.seen()).toContain("B1 Church: Cedar Hollow Fellowship");
    expect(dom.seen()).not.toContain("Planning Center not connected");
    // No Planning Center call was made on the way.
    expect(native.calls.map(([c]) => c)).not.toContain("connect_planning_center_app");
    expect(native.calls.map(([c]) => c)).not.toContain("check_sunday");
  }, 60_000);
});

describe("a fresh Mac that hasn't chosen what its church uses (round 5)", () => {
  it("Planning Center's first screen leads back to the choice, for someone who picked it by mistake (stranger walkthrough 2026-11-30)", async () => {
    const app = await launch();
    await app.waitFor("What does your church use?");
    await app.press("Planning Center");
    await app.waitFor("Ozzie helps you get ready for Sunday");
    await app.press("Use a different system");
    await app.waitFor("What does your church use?");
    expect(dom.seen()).not.toContain("Ozzie helps you get ready for Sunday");
    expect(dom.seen()).toContain("No church system connected yet");
  }, 60_000);

  it("speaks neutrally everywhere and leads back to the choice, never assuming Planning Center", async () => {
    const app = await launch();
    await app.waitFor("What does your church use?");
    expect(dom.seen()).toContain("No church system connected yet");
    expect(dom.seen()).not.toContain("Planning Center not connected");
    expect(dom.seen()).toContain("The example church uses Planning Center.");
    await app.press("See an example church first");
    await app.waitFor("Example church, not real.");
    await app.press("Leave the example");
    // Back to the choice, not Planning Center's own service page.
    await app.waitFor("What does your church use?");
    for (const page of ["Today", "Services", "Keeping watch", "What happened", "Visitor cards"]) {
      await app.go(page);
      // Planning Center is named only among the choices ("Ozzie reads Planning Center, B1 Church or Breeze"), and as where
      // the one change a church may turn on is made (promises.ts systemsRead), which assumes no system.
      expect(misnamed(dom.seen().replaceAll(promise("systemsRead"), "").replace(/Ozzie reads Planning Center, B1 Church, Breeze or Genesis/gu, "")), page).toEqual([]);
    }
    await app.go("Today");
    expect(dom.seen()).toContain("Choose what your church uses to see your service");
    expect(dom.seen()).toContain("Nothing runs yet. Ozzie keeps an eye on your services once your church's system is connected");
    await app.press("Choose what your church uses");
    await app.waitFor("What does your church use?");
    await app.go("Settings");
    expect(dom.seen()).toContain("No church system connected yet. Ozzie reads Planning Center, B1 Church, Breeze or Genesis");
    expect(dom.seen()).not.toContain("Planning Center now.");
    // AI help and Check my setup's line name no system yet (polish 2026-11-21, item 7).
    expect(dom.seen()).toContain("Whichever you choose, the AI never sees the names Ozzie reads from your church's system.");
    expect(dom.seen()).toContain("See at a glance whether your church's system, the service Ozzie watches, AI, notices and starting with this Mac are working");
    expect(dom.seen()).not.toContain("names Ozzie reads from Planning Center");
    expect(dom.seen()).not.toContain("whether Planning Center, the service Ozzie watches");
    // Church rules' first lines too: the scheduled lead is typed as it appears in the church's own system.
    await app.go("Church rules");
    expect(dom.seen()).toContain("These are your church's choices. Changing one updates the Services page right away using what was already read. Nothing in your church's system changes.");
    expect(dom.seen()).toContain("or type its name as it appears in your church's system. A team leader in your church's system isn't the same as someone scheduled to lead.");
    expect(dom.seen()).not.toContain("as it appears in Planning Center");
  }, 60_000);
});

describe("a church that uses only Genesis (round 5)", () => {
  it("chooses Genesis, connects with its key, gives its time zone, and sees what Genesis shares, never a covered service", async () => {
    native.capture = JSON.stringify(fictionalGenesis());
    const app = await launch();
    await app.waitFor("What does your church use?");
    await app.press("Genesis");
    // Genesis keeps its own path: straight to its connect step, never the three first screens (issue 64).
    expect(dom.seen()).toContain("Connect Genesis");
    expect(dom.seen()).not.toMatch(/\d of 3: |Ozzie helps you get ready for Sunday|What happens next/u);
    expect(dom.seen()).toContain("tick Read for Groups, Events and Forms only");
    await app.press("Paste my key");
    expect(native.calls.filter(([c]) => c === "church_system_connect").map(([, a]) => a)).toEqual([{ system: "genesis", address: null, how: "paste" }]);
    await app.waitFor("Which time zone does your church meet in?");
    await app.press("Use ");
    await app.waitFor("3 events in the next four weeks, 2 forms, 3 groups.");
    expect(dom.seen()).toContain("Genesis doesn't share volunteer schedules, so Ozzie can't check whether a service is covered.");
    expect(dom.seen()).not.toContain("Planning Center not connected");
    // On Genesis alone nothing uses AI: first run goes straight on, never to the AI screen (owner, 2026-12-01).
    expect(dom.seen()).not.toContain("Next: choose how Ozzie uses AI");
    await app.press("Open Services");
    expect(dom.seen()).not.toContain("Ozzie can do more with AI");
    await app.go("Today");
    await app.waitFor("From Genesis: 3 events in the next four weeks, 2 forms, 3 groups.");
    // Nor anywhere after: no Finish setting up item, no AI line in the sidebar.
    expect(dom.seen()).not.toContain("Choose how Ozzie uses AI");
    expect(dom.seen()).not.toMatch(/\bAI: /u);
    expect(dom.seen()).not.toMatch(/Nothing on [^.]* needs a decision|hasn't been checked yet/u);
    expect(dom.seen()).toContain("Genesis: Cedar Hollow Fellowship");
    // Review of e9cbd97d, H1: a connected Genesis church is never asked to connect, and its own reads are what runs.
    expect(dom.seen()).not.toContain("Not connected yet");
    expect(dom.seen()).not.toContain("Nothing runs yet");
    expect(dom.seen()).toContain("Ozzie reads Genesis on its own");
    expect(dom.seen()).toContain("Checks Genesis at least every hour while Ozzie is open, and when it opens.");
    // M6: first run's read is the one recorded; finishing doesn't read again.
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(1);
    expect(JSON.parse(kept.get("ozzie.church-system.v1")!).genesis.result_seen).toBe(true);
    // The Services page, as every church's (owner decision 2026-11-19): Genesis's events, never a coverage question.
    await app.go("Services");
    expect(dom.seen()).toContain("Coming up in Genesis");
    expect(dom.seen()).toContain("What Genesis shares");
    expect(dom.seen()).toContain("Live read from Genesis");
    expect(dom.seen()).toContain("Prayer Card: 7 entries");
    expect(dom.seen()).not.toMatch(/Are your services covered\?|Your service\b|Sunday page/u);
    // Ask answers here from what was read: nothing goes to an AI, and who is serving is plainly not shared.
    await app.press("Ask Ozzie");
    // M1: no "nothing checked" or "needs AI" over answers made here, and Genesis's own questions are offered.
    expect(dom.seen()).not.toContain("Nothing has been checked yet");
    expect(dom.seen()).not.toContain("Ask Ozzie needs AI");
    expect(dom.seen()).toContain("How many times was each form filled in?");
    expect(dom.seen()).toContain("Questions about what Genesis shares");
    const { act } = await import("react");
    const ask = async (q: string) => {
      await app.type("ask-input", q);
      const form = all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "FORM" && byIdIn(n, "ask-input"));
      await act(async () => { (propsOf(form) as unknown as { onSubmit: (e: unknown) => void }).onSubmit({ preventDefault() {} }); });
      await app.settle();
    };
    await ask("What events are coming up?");
    // The fixture's times carry Denver's offset, while native places Genesis's local times in the zone given (this Mac's,
    // chosen above with "Use …"); the fake doesn't, so the event is said at its fixed instant in that zone.
    const given = (native.calls.find(([c]) => c === "church_system_check")![1] as { zone: string }).zone;
    const sunday = new Date("2026-11-22T09:00:00-07:00").toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: given });
    expect(dom.seen()).toContain(`Sunday Service, ${sunday}.`);
    await ask("Who is serving on Sunday?");
    expect(dom.seen()).toContain("Genesis doesn't share volunteer schedules, so Ozzie can't check whether a service is covered.");
    // Review of 4c3d32ac, H: a visitor card asked about by count is Genesis's form, never the cards page.
    await ask("How many times was the visitor card filled in?");
    expect(dom.seen()).toContain("Prayer Card: filled in 7 times.");
    expect(dom.seen()).not.toContain("Visitor cards are read on this Mac, on the Visitor cards page");
    // Jobs: where they work, and why none reads Genesis (review of 0.8.0, M2), never "Planning Center only".
    await ask("Keep an eye on Sunday for me");
    expect(dom.seen()).toContain("Keep services covered and the morning briefing work with Planning Center, B1 Church and Breeze. Genesis shares no volunteer schedules, so no job reads it.");
    expect(native.calls.map(([c]) => c)).not.toContain("agent_step");
    await app.go("What happened");
    expect(dom.seen()).toContain("Every read in the latest check");
    // M6: first run's read went through the recorder (What happened's ledger), once.
    expect(native.calls.filter(([c, a]) => c === "ledger_admit" && (a as { kind?: string }).kind === "check")).toHaveLength(1);
    await app.go("Settings");
    expect(dom.seen()).toContain("Connected to Cedar Hollow Fellowship in Genesis.");
    // AI help says only that nothing uses AI: no cards, no way to choose (owner, 2026-12-01).
    expect(dom.seen()).toContain("For a church on Genesis, nothing in Ozzie uses AI yet, so there's nothing to set up.");
    expect(dom.seen()).not.toMatch(/Ozzie can do more with AI|With AI you can also|Choose how Ozzie uses AI|No AI for now/u);
    expect(dom.seen()).not.toContain("Also read Genesis");
    // What Ozzie runs and notices: the same sentence about jobs (M2).
    expect(dom.seen()).toContain("Keep services covered and the morning briefing work with Planning Center, B1 Church and Breeze. Genesis shares no volunteer schedules, so no job reads it.");
    expect(dom.seen()).not.toMatch(/morning briefing work with Planning Center only/u);
    // M3: switching away keeps Genesis as Also read Genesis, and says so.
    await app.press("Switch to Breeze");
    expect(dom.seen()).toContain("Genesis stays connected: Ozzie reads it beside the system you switch to, under Also read Genesis in Settings");
    await app.press("Keep Genesis");
  }, 90_000);

  it("after a switch from Planning Center, nothing of Planning Center's check shows or runs on Genesis (review of e9cbd97d, H2, M4)", async () => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "genesis", connection: null,
      genesis: { system: "genesis", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship", zone: "America/Denver", result_seen: true } }));
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "8001", planId: "9001" }));
    native.pcSaved = withFictionalOperations(nov22Capture());
    // Planning Center still signed in on this Mac: its scheduled checks must not run, nor its check show.
    native.pcStatus = { state: "connected", organization: "1001", checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), source: "", problem: null };
    native.capture = JSON.stringify(fictionalGenesis());
    // A second Planning Center service watched before the switch: nothing of it reaches Genesis (review of the Services merge).
    kept.set("ozzie.also-watched.v1", JSON.stringify({ organization: "1001", services: [WATCHED_TOO] }));
    const app = await launch();
    await app.waitFor("From Genesis: 3 events in the next four weeks, 2 forms, 3 groups.");
    const t = dom.seen();
    expect(t).not.toMatch(/things? to decide|See who could help|Greeter|Planning Center check/u);
    expect(t).not.toMatch(SEVERAL_SERVICES);
    await app.go("Services");
    expect(dom.seen()).not.toMatch(SEVERAL_SERVICES);
    const { act } = await import("react");
    for (let i = 0; i < 8; i++) await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    await app.settle();
    expect(native.calls.map(([c]) => c)).not.toContain("check_sunday");
    expect(native.calls.map(([c]) => c)).not.toContain("load_sunday_recording");
    // Review of 4c3d32ac, M-c: Check my setup asks native about no Planning Center service on Genesis.
    await app.go("Settings");
    expect(dom.seen()).not.toMatch(SEVERAL_SERVICES);
    await app.press("Check my setup");
    await app.settle();
    const setupChecks = native.calls.filter(([c]) => c === "setup_check").map(([, a]) => a as Record<string, unknown>);
    expect(setupChecks.length).toBeGreaterThan(0);
    for (const a of setupChecks) { expect(a.serviceTypeId).toBeUndefined(); expect(a.planId).toBeUndefined(); }
    // M4: disconnecting Genesis leaves nothing of its last read on Today.
    await app.go("Settings");
    await app.press("Disconnect Genesis and forget its key");
    await app.go("Today");
    await app.settle();
    expect(dom.seen()).not.toContain("From Genesis: 3 events");
    expect(dom.seen()).toContain("Connect Genesis");
  }, 90_000);

  it("switching back to Genesis reads it once, recorded once (review of 4c3d32ac, M-d)", async () => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "breeze", connection: null,
      genesis: { system: "genesis", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship", zone: "America/Denver", result_seen: true } }));
    native.capture = JSON.stringify(fictionalGenesis());
    const app = await launch();
    await app.waitFor("Connect Breeze");
    await app.go("Settings");
    await app.press("Switch to Genesis");
    await app.press("Switch to Genesis");
    await app.waitFor("3 events in the next four weeks, 2 forms, 3 groups.");
    await app.settle();
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(1);
    expect(native.calls.filter(([c, a]) => c === "ledger_admit" && (a as { kind?: string }).kind === "check")).toHaveLength(1);
  }, 90_000);

  it("shows its own fictional example church from the connect screen", async () => {
    const app = await launch();
    await app.waitFor("What does your church use?");
    await app.press("Genesis");
    await app.press("See an example church first");
    await app.waitFor("Example church, not real.");
    expect(dom.seen()).toContain("What Genesis shares");
    expect(dom.seen()).toContain("Prayer Card was filled in 2 more times since the last check (7 in all).");
    expect(native.calls.map(([c]) => c)).not.toContain("church_system_check");
  }, 60_000);
});

describe("choosing AI from the example church isn't being set up (issue 64 re-review, M2)", () => {
  for (const [system, words] of [["Planning Center", "Each week Ozzie reads your church's Planning Center"], ["B1 Church", "Each week Ozzie reads your church's B1 Church"]] as const) {
    it(`the example, No AI for now, then Set up my church: ${system} still opens on the three first screens`, async () => {
      const app = await launch();
      await app.waitFor("What does your church use?");
      await app.press("See an example church first");
      await app.waitFor("Example church, not real.");
      // The AI line in the sidebar, as anyone looking at the example can press it.
      await app.press("Change");
      await app.waitFor("Ozzie can do more with AI");
      await app.press("No AI for now");
      expect(JSON.parse(storage.getItem("ozzie.setup.v2")!)).toMatchObject({ aiOffered: true, aiAnswer: "none", resultSeen: false });
      await app.press("Set up my church");
      await app.waitFor("What does your church use?");
      await app.press(system);
      await app.waitFor(words);
      expect(dom.seen()).toContain("1 of 3: Ozzie helps you get ready for Sunday");
    }, 90_000);
  }
});

describe("each system's fictional example church", () => {
  it("B1 Church's connect screen offers its own example, said as fictional, in B1 Church's words", async () => {
    const app = await launch();
    await app.waitFor("What does your church use?");
    await app.press("B1 Church");
    // Offered on the last of the three first screens (issue 64), and on the connect step after it.
    await app.press("Next"); await app.press("Next");
    await app.press("See an example church first");
    await app.waitFor("Fictional example data");
    const t = dom.seen();
    expect(t).toContain("Lark Fictional is pending for Greeter.");
    expect(t).toContain("Example church, not real.");
    expect(misnamed(t)).toEqual([]);
    expect(native.calls.map(([c]) => c)).not.toContain("church_system_check");
    await app.go("Visitor cards");
    expect(dom.seen()).toContain("You switch to another church system in Settings. Ozzie asks first.");
  }, 60_000);
});

describe("a Mac set up on B1 Church, opened again", () => {
  const seed = (system: "b1" | "breeze") => kept.set("ozzie.church-system.v1", JSON.stringify({
    main: system, genesis: null,
    connection: system === "b1"
      ? { system, church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship", address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22",
        service_name: "Sunday Gathering", zone: "America/Chicago", result_seen: true }
      : { system, church_id: "juniperstreet", church_name: "Juniper Street Church", address: "juniperstreet", service_id: "88120031", service_day: "2026-11-22",
        service_name: null, zone: null, result_seen: true },
  }));

  const withCard = async (phone = false, deferLoad?: (load: () => void) => void) => {
    Object.assign(document, { hasFocus: () => true });
    vi.stubGlobal("Image", class {
      naturalWidth = 1; naturalHeight = 1;
      onload?: () => void;
      set src(_url: string) { (deferLoad ?? queueMicrotask)(() => this.onload?.()); }
      removeAttribute() {}
    });
    if (phone) (await import("../src/phone.js")).markPhone({ classList: { add: () => {} } }, { userAgent: "Android 16 Mobile", maxTouchPoints: 5 });
    const app = await launch();
    await app.go("Visitor cards");
    expect(dom.seen()).toContain("Ozzie switches to another church or church system, or you disconnect the one you use. Ozzie asks first.");
    await app.press(phone ? "Take or choose card photos" : "Choose card photos");
    if (!deferLoad) await app.type("card-1-name", "Jordan Fictional");
    await app.go("Settings");
    return app;
  };
  afterEach(() => vi.unstubAllGlobals());

  const seedCards = (system: "b1" | "breeze" | "genesis" | "also") => {
    seed(system === "breeze" ? "breeze" : "b1");
    if (system === "genesis" || system === "also") {
      const main = system === "genesis" ? { main: "genesis", connection: null } : JSON.parse(kept.get("ozzie.church-system.v1")!);
      kept.set("ozzie.church-system.v1", JSON.stringify({ ...main,
        genesis: { system: "genesis", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship", zone: "America/Denver", result_seen: true } }));
    }
  };

  it.each(["photo", "disconnect"])("ends pending cards when secondary Genesis is removed, %s finishes first", async first => {
    seedCards("also");
    let load!: () => void;
    let forget!: () => void;
    native.forgetting = new Promise(resolve => { forget = resolve; });
    const app = await withCard(false, ready => { load = ready; });
    expect(load).toBeTypeOf("function");
    await app.press("Stop reading Genesis and forget its key");
    expect(native.calls.map(([command]) => command)).toContain("church_system_forget");
    const { act } = await import("react");
    if (first === "photo") {
      await act(async () => load());
      expect(byId("card-1-name")).toBeDefined();
    }
    await act(async () => forget());
    await app.waitFor("Also read Genesis: groups, events and forms");
    if (first === "disconnect") await act(async () => load());
    await app.go("Visitor cards");
    expect(Boolean(byId("card-1-name"))).toBe(false);
  }, 60_000);

  it.each(["b1", "breeze", "genesis", "also"] as const)("keeps an edited visitor card until %s disconnect is confirmed and succeeds", async system => {
    seedCards(system);
    if (system === "genesis") native.capture = JSON.stringify(fictionalGenesis());
    if (system === "breeze") native.capture = JSON.stringify(breezeCapture());
    const app = await withCard(system === "breeze");
    if (system === "b1" || system === "breeze") await app.press(system === "b1" ? "Disconnect B1 Church" : "Disconnect Breeze");
    const label = system === "genesis" ? "Disconnect Genesis and forget its key" : system === "also" ? "Stop reading Genesis and forget its key" : "Disconnect and forget the key";
    const forgets = () => native.calls.filter(([command]) => command === "church_system_forget");
    await app.press(label);
    expect(forgets()).toHaveLength(0);
    expect(dom.seen()).toContain("You have 1 visitor card open. Disconnecting discards it.");
    await app.press("Keep the cards and stay connected");
    expect(forgets()).toHaveLength(0);
    native.failForget = true;
    await app.press(label);
    await app.press("Disconnect and discard the card");
    expect(forgets()).toHaveLength(1);
    expect(propsOf(byId("card-1-name"))).toMatchObject({ value: "Jordan Fictional" });
    native.failForget = false;
    await app.press(label);
    await app.press("Disconnect and discard the card");
    expect(forgets()).toHaveLength(2);
    expect(byId("card-1-name")).toBeUndefined();
  }, 60_000);

  it("discards an edited visitor card only after a confirmed new key works, even for the same church", async () => {
    seed("b1");
    const app = await withCard();
    await app.press("Connect again with a new key");
    await app.type("fr-system-address", "cedarhollow.b1.church");
    await app.press("Paste my key");
    expect(native.calls.map(([command]) => command)).not.toContain("church_system_connect");
    expect(dom.seen()).toContain("You have 1 visitor card open. If the new key works, Ozzie discards it, even if it's for the same church.");
    await app.press("Keep the cards and stay connected");
    expect(native.calls.map(([command]) => command)).not.toContain("church_system_connect");
    native.connect = ["not-found"];
    await app.press("Type or paste it in a window");
    await app.press("Yes, discard it");
    expect(dom.seen()).toContain("B1 Church doesn't know a church at cedarhollow.b1.church.");
    expect(propsOf(byId("card-1-name"))).toMatchObject({ value: "Jordan Fictional" });
    await app.press("Paste my key");
    await app.press("Yes, discard it");
    expect(native.calls.filter(([command]) => command === "church_system_connect")).toHaveLength(2);
    expect(byId("card-1-name")).toBeUndefined();
  }, 60_000);

  it("updating from 0.13 (no resultSeen kept): a connected B1 Mac keeps that a result was seen, and after its church goes, no three first screens (issue 64, L12)", async () => {
    // 0.13's own shape, from a Mac whose AI screen was never offered (so nothing is read into the old aiOffered).
    kept.set("ozzie.setup.v2", JSON.stringify({ aiOffered: false, exampleSeen: false, lastAttempt: null, aiAnswer: null }));
    seed("b1");
    const app = await launch();
    await app.waitFor("B1 Church: Cedar Hollow Fellowship");
    expect(JSON.parse(storage.getItem("ozzie.setup.v2")!)).toMatchObject({ resultSeen: true });
    for (const title of ["Ozzie helps you get ready for Sunday", "What happens next"]) expect(dom.seen()).not.toContain(title);
    // The church let go (a Disconnect), then Ozzie opened again: its connect step, never the three first screens.
    await unmount?.(); unmount = null;
    vi.resetModules();
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: null }));
    const again = await launch();
    await again.waitFor("Connect B1 Church");
    expect(dom.seen()).not.toContain("Ozzie helps you get ready for Sunday");
  }, 90_000);

  it("updating from 0.13 with a Planning Center church kept in Settings: no three first screens, and no result claimed (issue 64, L12)", async () => {
    kept.set("ozzie.setup.v2", JSON.stringify({ aiOffered: false, exampleSeen: false, lastAttempt: null, aiAnswer: null }));
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "8001", planId: "9001" }));
    native.pcStatus = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null };
    const app = await launch();
    await app.waitFor("allow Ozzie to read your Planning Center");
    expect(dom.seen()).not.toMatch(/Ozzie helps you get ready for Sunday|What does your church use\?/u);
    // Nothing was seen here, so nothing is kept as seen: the church kept in Settings is what says it was set up.
    expect(JSON.parse(storage.getItem("ozzie.setup.v2") ?? "{}")).not.toMatchObject({ resultSeen: true });
  }, 90_000);

  it("reads the service once on opening and every page speaks B1 Church's name", async () => {
    seed("b1");
    const app = await launch();
    await app.waitFor("B1 Church: Cedar Hollow Fellowship");
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(1);
    expect(dom.seen()).not.toContain("What does your church use?");
    await app.go("Services");
    await app.waitFor("Live read from B1 Church");
    const sunday = dom.seen();
    expect(sunday).toContain("Check B1 Church now");
    expect(misnamed(sunday)).toEqual([]);
    // Keeping watch: B1 Church is checked on a schedule, as Planning Center is.
    await app.go("Keeping watch");
    expect(dom.seen()).toContain("Ozzie checks B1 Church for you and tells you privately when something needs you.");
    expect(dom.seen()).toContain("B1 Church, Cedar Hollow Fellowship");
    expect(dom.seen()).toContain("On schedule");
    expect(dom.seen()).not.toMatch(/(?:schedule|notices?)[^.]*only for now/u);
    expect(misnamed(dom.seen())).toEqual([]);
    await app.go("Church rules");
    expect(dom.seen()).toContain("What Ozzie checks with B1 Church");
    expect(misnamed(dom.seen())).toEqual([]);
    await app.go("What happened");
    expect(dom.seen()).not.toContain("aren't listed under Recent work");
    expect(misnamed(dom.seen())).toEqual([]);
    await app.go("Settings");
    expect(dom.seen()).toContain("Connected to Cedar Hollow Fellowship in B1 Church, at cedarhollow.b1.church.");
    expect(dom.seen()).toContain("Other church systems");
    expect(dom.seen()).toContain("Also read Genesis: groups, events and forms");
    // Check now reads B1 Church again, never Planning Center.
    await app.go("Services");
    await app.press("Check B1 Church now");
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(2);
    expect(native.calls.map(([c]) => c)).not.toContain("check_sunday");
  }, 60_000);

  it("moves on to B1 Church's next plan by itself once the watched one has passed, says so on Today, and reads that one", async () => {
    seed("b1");
    vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
    native.choices = { outcome: "ok", choices: [{ id: "PLA0000nov22", day: "2026-11-22", name: "Sunday Gathering", shared: true },
      { id: "PLA0000nov29", day: "2026-11-29", name: "Sunday Gathering", shared: true }] };
    const app = await launch();
    await app.waitFor("Moved on to");
    expect(dom.seen()).toContain("Moved on to Sunday, November 29 · Sunday Gathering because Sunday, November 22 has passed.");
    const saved = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: { service_id: string; service_day: string } };
    expect(saved.connection).toMatchObject({ service_id: "PLA0000nov29", service_day: "2026-11-29" });
    // The new plan is the one read; a capture of any other plan is never shown for it.
    expect(native.calls.filter(([c]) => c === "church_system_check").map(([, a]) => a.serviceId)).toEqual(["PLA0000nov29"]);
    expect(dom.seen()).not.toContain("needs a decision for Sunday, November 22");
  }, 60_000);

  it("Use a different system on a Mac that once used Planning Center speaks neutrally while it chooses (release review L3)", async () => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "breeze", genesis: null, connection: null }));
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "8001", planId: "9001" }));
    native.pcStatus = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null };
    const app = await launch();
    // A Planning Center church is still kept in Settings: this Mac was set up before, so Breeze opens at its connect step
    // (S0b), never the three first screens (issue 64, third review M3).
    await app.waitFor("Connect Breeze");
    expect(dom.seen()).not.toContain("Ozzie helps you get ready for Sunday");
    await app.press("Use a different system");
    await app.waitFor("What does your church use?");
    expect(dom.seen()).toContain("No church system connected yet");
    expect(dom.seen()).not.toContain("Planning Center not connected");
    // Quit before choosing, then open Ozzie again: still choosing, never back on Planning Center (polish 2026-11-21, item 7).
    expect(JSON.parse(storage.getItem("ozzie.church-system.v1")!)).toMatchObject({ main: null, choosing: true });
    await unmount?.(); unmount = null;
    vi.resetModules();
    // A saved Planning Center check from before the switch is never shown while it chooses (review of the polish, L2).
    native.pcSaved = withFictionalOperations(nov22Capture());
    native.calls = [];
    const again = await launch();
    await again.waitFor("What does your church use?");
    expect(native.calls.map(([c]) => c)).not.toContain("load_sunday_recording");
    expect(dom.seen()).not.toContain("Checking Planning Center");
    expect(dom.seen()).toContain("No church system connected yet");
    expect(dom.seen()).not.toContain("Planning Center not connected");
    expect(dom.seen()).not.toContain("Connect Planning Center");
    expect(JSON.parse(storage.getItem("ozzie.church-system.v1")!)).toMatchObject({ main: null, choosing: true });
    // Choosing a system ends it.
    await again.press("B1 Church");
    // This Mac keeps a saved Planning Center check: a first result was seen here, so no three first screens (issue 64).
    expect(dom.seen()).toContain("Connect B1 Church");
    expect(dom.seen()).not.toContain("Ozzie helps you get ready for Sunday");
    expect(JSON.parse(storage.getItem("ozzie.setup.v2")!)).toMatchObject({ resultSeen: true });
    const chosen = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as Record<string, unknown>;
    expect(chosen.main).toBe("b1");
    expect(chosen).not.toHaveProperty("choosing");
  }, 60_000);

  it("a Mac on Planning Center that never pressed Use a different system still opens on Planning Center (polish 2026-11-21, item 7)", async () => {
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "8001", planId: "9001" }));
    native.pcStatus = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null };
    await launch();
    await vi.advanceTimersByTimeAsync(1000);
    expect(JSON.parse(storage.getItem("ozzie.church-system.v1")!)).toMatchObject({ main: "planning-center" });
    expect(dom.seen()).not.toContain("What does your church use?");
    // A Mac that has been a Planning Center church changes system in Settings, which also lets Planning Center go: the
    // first screen's own way back is only for a Mac that never was one (review M1).
    expect(dom.seen()).not.toContain("Use a different system");
  }, 60_000);

  it("after a switch from Planning Center, nothing of a saved Planning Center check shows beside B1 Church's", async () => {
    seed("b1");
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "8001", planId: "9001" }));
    native.pcSaved = withFictionalOperations(nov22Capture());
    // Planning Center was signed out by the switch.
    native.pcStatus = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null };
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Live read from B1 Church");
    const t = dom.seen();
    // The sidebar's count is B1 Church's, whatever Planning Center's status says.
    expect(t).toContain("3 things to decide");
    expect(t).not.toContain("Room use");
    expect(t).not.toContain("Saved copy");
    expect(misnamed(t)).toEqual([]);
    await app.go("Today");
    expect(misnamed(dom.seen())).toEqual([]);
    // Settings counts and deletes the checks of the church on screen alone: the one saved from Planning Center before the
    // switch stays, as the switch said, to be opened once it is back (Codex review 18, #3).
    native.saved = JSON.stringify(b1Capture());
    await app.press("Check B1 Church now").catch(() => undefined);
    await app.go("Services");
    await app.press("Check B1 Church now");
    await app.go("Settings");
    await app.waitFor("1 saved for this church.");
    await app.press("Delete saved checks");
    await app.press("Yes, delete it");
    expect(native.calls.filter(([c]) => c === "church_system_delete_checks").map(([, a]) => a)).toEqual([expect.objectContaining({ system: "b1", churchId: "CHU0000cedar" })]);
    expect(native.calls.filter(([c]) => c === "delete_sunday_recordings")).toEqual([]);
  }, 60_000);

  it("shows what else the check read from B1 Church, and Planning Center's scheduled checks never run, even if it is still signed in", async () => {
    seed("b1");
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "8001", planId: "9001" }));
    native.pcStatus = { state: "connected", organization: "1001", checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), source: "", problem: null };
    // A second Planning Center service watched before the switch: B1 Church stays one service (review of the Services merge).
    kept.set("ozzie.also-watched.v1", JSON.stringify({ organization: "1001", services: [WATCHED_TOO] }));
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Also read from B1 Church");
    expect(dom.seen()).toContain("Youth Night");
    const { act } = await import("react");
    for (let i = 0; i < 8; i++) await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    await app.settle();
    expect(native.calls.map(([c]) => c)).not.toContain("check_sunday");
    expect(misnamed(dom.seen())).toEqual([]);
    // B1 Church's own count, on the page and the sidebar; nothing of the other service anywhere.
    expect(dom.seen()).toContain("3 things to decide");
    expect(dom.seen()).not.toMatch(SEVERAL_SERVICES);
    for (const page of ["Today", "Settings"]) { await app.go(page); expect(dom.seen()).not.toMatch(SEVERAL_SERVICES); }
  }, 60_000);

  it("moves on to B1 Church's next plan of the same plan type when its plans are named by date, as B1 names them (live 2026-11-30)", async () => {
    seed("b1");
    vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
    // No later plan has the watched plan's name: B1 says which service each is one week of, the watched one included.
    native.choices = { outcome: "ok", watched_kind: "TYPsunday", watched_ministry: "MINworship", choices: [
      { id: "PLA0000youth", day: "2026-11-25", name: "Nov 25, 2026", shared: true, kind: "TYPyouth", ministry: "MINworship" },
      { id: "PLA0000nov29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" }] };
    const app = await launch();
    await app.waitFor("Moved on to");
    expect(dom.seen()).toContain("Moved on to Sunday, November 29 · Nov 29, 2026 because Sunday, November 22 has passed.");
    // The list is asked about the plan watched now, so B1 can say its plan type.
    const asked = native.calls.filter(([c]) => c === "church_system_choices").map(([, a]) => a.watched);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked[0]).toBe("PLA0000nov22");
    const saved = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: { service_id: string; service_day: string } };
    expect(saved.connection).toMatchObject({ service_id: "PLA0000nov29", service_day: "2026-11-29" });
    expect(native.calls.filter(([c]) => c === "church_system_check").map(([, a]) => a.serviceId)).toEqual(["PLA0000nov29"]);
  }, 60_000);

  it("Breeze: of two events with the watched name on one day, Ozzie moves on to the one at the watched event's time (issue 55)", async () => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "breeze", genesis: null, connection: { system: "breeze", church_id: "juniperstreet",
      church_name: "Juniper Street Church", address: "juniperstreet", service_id: "88120031", service_day: "2026-11-29", service_name: "Sunday Worship", zone: null, result_seen: true } }));
    vi.setSystemTime(new Date("2026-11-30T15:05:00Z"));
    native.capture = JSON.stringify(breezeCapture());
    // Breeze lists from yesterday, so the watched 11:00 event is still listed with its time; next Sunday's 9:00 sorts first by id.
    native.choices = { outcome: "ok", choices: [
      { id: "88120031", day: "2026-11-29", name: "Sunday Worship", shared: null, time: "11:00" },
      { id: "88120900", day: "2026-12-06", name: "Sunday Worship", shared: null, time: "09:00" },
      { id: "88121100", day: "2026-12-06", name: "Sunday Worship", shared: null, time: "11:00" }] };
    const app = await launch();
    await app.waitFor("Moved on to");
    expect(dom.seen()).toContain("Moved on to Sunday, December 6 at 11:00 AM · Sunday Worship because Sunday, November 29 has passed.");
    const saved = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: { service_id: string } };
    expect(saved.connection.service_id).toBe("88121100");
  }, 60_000);

  it("Breeze: with the watched event no longer listed, its start comes from its saved check, read before choosing (review L1)", async () => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "breeze", genesis: null, connection: { system: "breeze", church_id: "juniperstreet",
      church_name: "Juniper Street Church", address: "juniperstreet", service_id: "88120031", service_day: "2026-11-22", service_name: "Sunday Worship", zone: null, result_seen: true } }));
    vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
    native.capture = JSON.stringify(breezeCapture());
    // The watched event started at 10:30 AM New York time (its saved check); Breeze lists from yesterday, so not it.
    native.saved = JSON.stringify(breezeCapture());
    native.savedList = [{ path_id: "breeze.juniperstreet.88120031.1795014004000.json", service_id: "88120031", completed_at: "2026-11-22T17:00:00Z" }];
    // Reading it back takes a moment: the list is in before it, so it can't already be on screen (the reviewer's probe).
    native.loadDelay = 2_000;
    native.choices = { outcome: "ok", choices: [
      { id: "88120900", day: "2026-11-29", name: "Sunday Worship", shared: null, time: "09:00" },
      { id: "88121030", day: "2026-11-29", name: "Sunday Worship", shared: null, time: "10:30" }] };
    const app = await launch();
    await app.waitFor("Moved on to");
    expect(dom.seen()).toContain("Moved on to Sunday, November 29 at 10:30 AM · Sunday Worship because Sunday, November 22 has passed.");
    const saved = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: { service_id: string } };
    expect(saved.connection.service_id).toBe("88121030");
  }, 60_000);

  it("with Genesis read beside B1 Church, AI is offered as for B1 Church: Genesis alone is what has none (owner, 2026-12-01)", async () => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
      address: "cedarhollow", service_id: "PLA0000nov29", service_day: "2026-11-29", service_name: "Nov 29, 2026", zone: "America/Chicago", result_seen: true },
      genesis: { system: "genesis", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship", zone: "America/Chicago", result_seen: true } }));
    native.capture = JSON.stringify(fictionalGenesis());
    const app = await launch();
    await app.go("Settings");
    await app.waitFor("With AI you can also:");
    expect(dom.seen()).toContain("Everything else in Ozzie works without AI. With AI you can also:");
    expect(dom.seen()).toContain("Ask in your own words: “Who could cover Greeter this Sunday?” or “Who hasn't answered yet?”");
    expect(dom.seen()).not.toContain("For a church on Genesis, nothing in Ozzie uses AI yet");
  }, 60_000);

  it("the Monday after its Sunday, with the watched plan still listed, Ozzie moves on to the next one (review H1)", async () => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
      address: "cedarhollow", service_id: "PLA0000nov29", service_day: "2026-11-29", service_name: "Nov 29, 2026", zone: "America/Chicago", result_seen: true } }));
    vi.setSystemTime(new Date("2026-11-30T15:05:00Z"));
    // Native lists plans from yesterday, so the plan watched now is still in the list, with its own name.
    native.choices = { outcome: "ok", watched_kind: "TYPsunday", watched_ministry: "MINworship", choices: [
      { id: "PLA0000nov29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" },
      { id: "PLA0000dec06", day: "2026-12-06", name: "Dec 6, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" }] };
    const app = await launch();
    await app.waitFor("Moved on to");
    expect(dom.seen()).toContain("Moved on to Sunday, December 6 · Dec 6, 2026 because Sunday, November 29 has passed.");
    expect(dom.seen()).not.toContain("Ozzie is waiting for the next plan");
    const saved = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: { service_id: string } };
    expect(saved.connection.service_id).toBe("PLA0000dec06");
    expect(native.calls.filter(([c]) => c === "church_system_check").map(([, a]) => a.serviceId)).toEqual(["PLA0000dec06"]);
  }, 60_000);

  it("where B1 Church lists several plans Ozzie can't tell apart, it asks the person to choose, and doesn't say \"yet\" (review of 47ec6528)", async () => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
      address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22", service_name: "Nov 22, 2026", zone: "America/Chicago", result_seen: true } }));
    vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
    // The watched plan has no plan type, only its ministry; next Sunday that ministry has a kids plan and a Sunday plan.
    native.choices = { outcome: "ok", watched_ministry: "MINworship", choices: [
      { id: "PLA0000kid29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPkids", ministry: "MINworship" },
      { id: "PLA0000sun29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" }] };
    const app = await launch();
    // The next plan exists and has to be chosen: the item says so, never that Ozzie is waiting for one to be made.
    await app.waitFor("Choose which plan Ozzie watches");
    // Said once, on Today's own card: Finish setting up leaves it to that card, never repeating its title or its
    // sentence (issue 58, item 5).
    const times = (said: string) => dom.seen().split(said).length - 1;
    const sentence = "B1 Church lists more than one plan on Sunday, November 29, and Ozzie can't tell which one is this service. In Settings, under Which service Ozzie watches, press Choose a different one, then Watch this one beside your service's plan. If the plans look the same there, give your service's plan its own name in B1 Church first.";
    expect(times("Choose which plan Ozzie watches")).toBe(1);
    expect(times(sentence)).toBe(1);
    expect(dom.seen()).toContain("Finish setting up");
    expect(dom.button("Choose which plan Ozzie watches")).toBeNull();
    expect(dom.seen()).not.toContain("adds the next plan for this service");
    expect(dom.seen()).not.toContain("Ozzie is waiting for the next plan");
    // Today asks too, on a card of its own with the way to Settings: the Finish setting up list may be hidden, a check
    // of last week's plan is still on screen, and this never ends by itself (review of 2f40ed45).
    expect(dom.seen()).toContain("Open Settings");
    await app.press("Hide this list");
    expect(dom.seen()).toContain("Choose which plan Ozzie watches");
    expect(dom.seen()).toContain("B1 Church lists more than one plan on Sunday, November 29");
    // Settings opens at "Which service Ozzie watches" itself, not at the top of B1 Church's section (issue 58, item 4).
    const doc = globalThis.document as unknown as { keepsFocus: boolean };
    doc.keepsFocus = true;
    try { await app.press("Open Settings"); } finally { doc.keepsFocus = false; }
    const landed = dom.focused() as unknown as { tagName: string; textContent: string; getAttribute: (a: string) => string | null };
    expect([landed.tagName, landed.getAttribute("aria-labelledby")]).toEqual(["SECTION", "system-service-title"]);
    expect(landed.textContent.startsWith("Which service Ozzie watches")).toBe(true);
    expect(dom.seen()).toContain("Choose a different one");
    const saved = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: { service_id: string } };
    expect(saved.connection.service_id).toBe("PLA0000nov22");
  }, 60_000);

  it("a lone plan with a plan type, where the watched plan has none, is asked about in words for one plan (review M1)", async () => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
      address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22", service_name: "Nov 22, 2026", zone: "America/Chicago", result_seen: true } }));
    vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
    native.choices = { outcome: "ok", watched_ministry: "MINworship", choices: [
      { id: "PLA0000sun29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" }] };
    const app = await launch();
    await app.waitFor("Choose which plan Ozzie watches");
    expect(dom.seen()).toContain("B1 Church lists one plan on Sunday, November 29, and Ozzie can't tell whether it is this service. If it is, in Settings, under Which service Ozzie watches, press Choose a different one, then Watch this one beside it. If it isn't, Ozzie looks past it once that day has passed.");
    const saved = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: { service_id: string } };
    expect(saved.connection.service_id).toBe("PLA0000nov22");
  }, 60_000);

  it("an unclear day with a plan of another ministry too is said with the words for several plans, as Settings lists both (re-review M2′)", async () => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
      address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22", service_name: "Nov 22, 2026", zone: "America/Chicago", result_seen: true } }));
    vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
    native.choices = { outcome: "ok", watched_ministry: "MINworship", choices: [
      { id: "PLA0000sun29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" },
      { id: "PLA0000kid29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPkids", ministry: "MINkids" }] };
    const app = await launch();
    await app.waitFor("Choose which plan Ozzie watches");
    expect(dom.seen()).toContain("B1 Church lists more than one plan on Sunday, November 29, and Ozzie can't tell which one is this service.");
    expect(dom.seen()).not.toContain("B1 Church lists one plan");
  }, 60_000);

  describe("Watch this one on an untyped plan beside a typed one is remembered for its series (review of M1)", () => {
    const plan = (id: string, day: string, kind?: string) => ({ id, day, name: `${new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`,
      shared: true, ministry: "MINworship", ...(kind ? { kind } : {}) });
    const stored = () => (JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: Record<string, unknown> | null }).connection;
    const buttons = (label: string) => all(dom.root as unknown as { childNodes: unknown[] }).filter(n => (n as { tagName?: string }).tagName === "BUTTON"
      && (n as { textContent: string }).textContent === label) as Parameters<typeof dom.press>[0][];
    /** Week 1: asked; the person presses Watch this one beside the untyped plan in Settings. */
    const chooseUntyped = async () => {
      kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
        address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22", service_name: "Nov 22, 2026", zone: "America/Chicago", result_seen: true } }));
      vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
      native.choices = { outcome: "ok", watched_ministry: "MINworship", choices: [plan("PLA0000kid29", "2026-11-29", "TYPkids"), plan("PLA0000sun29", "2026-11-29")] };
      const app = await launch();
      await app.waitFor("Choose which plan Ozzie watches");
      expect(dom.seen()).toContain("B1 Church lists more than one plan on Sunday, November 29");
      await app.press("Open Settings");
      await app.press("Choose a different one");
      await app.waitFor("Watch this one");
      const { act } = await import("react");
      await act(async () => { dom.press(buttons("Watch this one")[1]!); await tick(); });
      await app.settle();
      expect(stored()).toMatchObject({ service_id: "PLA0000sun29", untyped_series: true });
      await app.go("Today");
      expect(dom.seen()).not.toContain("Choose which plan Ozzie watches");
      return app;
    };
    /** A week on: the schedule checks again by itself. */
    const nextWeek = async (app: Awaited<ReturnType<typeof launch>>, choices: unknown[]) => {
      native.choices = { outcome: "ok", watched_ministry: "MINworship", choices };
      vi.setSystemTime(new Date("2026-11-30T15:05:00Z"));
      const { act } = await import("react");
      for (let i = 0; i < 9; i++) await act(async () => { await vi.advanceTimersByTimeAsync(8 * 60_000); });
      await app.settle();
    };

    it("the next week, with the same shape, moves on to its untyped plan with nothing asked", async () => {
      const app = await chooseUntyped();
      await nextWeek(app, [plan("PLA0000kid06", "2026-12-06", "TYPkids"), plan("PLA0000sun06", "2026-12-06")]);
      await app.waitFor("Moved on to");
      expect(dom.seen()).toContain("Moved on to Sunday, December 6 · Dec 6, 2026 because Sunday, November 29 has passed.");
      expect(dom.seen()).not.toContain("Choose which plan Ozzie watches");
      expect(stored()).toMatchObject({ service_id: "PLA0000sun06", untyped_series: true });
    }, 90_000);

    it("the next week with another untyped plan of B1's date name on that day (a one-off nobody renamed) is asked about", async () => {
      const app = await chooseUntyped();
      await nextWeek(app, [plan("PLA0000kid06", "2026-12-06", "TYPkids"), plan("PLA0000sun06", "2026-12-06"), plan("PLA0000fun06", "2026-12-06")]);
      await app.waitFor("Choose which plan Ozzie watches");
      expect(stored()).toMatchObject({ service_id: "PLA0000sun29", untyped_series: true });
    }, 90_000);

    it("choosing a plan with a plan type, Disconnect, and switching church each forget it", async () => {
      const app = await chooseUntyped();
      await app.go("Settings");
      await app.press("Choose a different one");
      await app.waitFor("Watch this one");
      const { act } = await import("react");
      await act(async () => { dom.press(buttons("Watch this one")[0]!); await tick(); });
      await app.settle();
      expect(stored()).toMatchObject({ service_id: "PLA0000kid29" });
      expect(stored()).not.toHaveProperty("untyped_series");
      // Chosen again, then the church is disconnected: it goes with the connection, and connecting again doesn't bring it back.
      await app.press("Choose a different one");
      await app.waitFor("Watch this one");
      await act(async () => { dom.press(buttons("Watch this one")[1]!); await tick(); });
      await app.settle();
      expect(stored()).toMatchObject({ untyped_series: true });
      await app.press("Disconnect B1 Church");
      await app.press("Disconnect and forget the key");
      expect(stored()).toBeNull();
      await app.go("Today");
      await app.press("Connect B1 Church");
      native.choices = { outcome: "ok", watched_ministry: "MINworship", choices: [plan("PLA0000sun29", "2026-11-29")] };
      await app.waitFor("Connect B1 Church");
      await app.type("fr-system-address", "cedarhollow.b1.church");
      await app.press("Paste my key");
      await app.settle();
      expect(stored()).not.toBeNull();
      expect(stored()).not.toHaveProperty("untyped_series");
    }, 90_000);

    it("switching to another system forgets it", async () => {
      const app = await chooseUntyped();
      await app.go("Settings");
      await app.press("Switch to Breeze");
      await app.press("Switch to Breeze");
      expect(stored()).toBeNull();
    }, 90_000);
  });

  describe("what ends the unclear day's card (issue 58, item 6)", () => {
    /** A Mac whose watched B1 plan has passed, with next Sunday's two plans of its ministry not told apart: Today asks. */
    const unclear = async () => {
      kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
        address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22", service_name: "Nov 22, 2026", zone: "America/Chicago", result_seen: true } }));
      vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
      native.choices = { outcome: "ok", watched_ministry: "MINworship", choices: [
        { id: "PLA0000kid29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPkids", ministry: "MINworship" },
        { id: "PLA0000sun29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" }] };
      const app = await launch();
      await app.waitFor("Choose which plan Ozzie watches");
      return app;
    };
    /** Nothing of the unclear day, nor of waiting, is said. */
    const noneSaid = () => {
      expect(dom.seen()).not.toContain("Choose which plan Ozzie watches");
      expect(dom.seen()).not.toContain("Ozzie can't tell which one is this service");
      expect(dom.seen()).not.toContain("Ozzie is waiting for the next plan");
    };
    /** Connected again on `system`'s first run, with its list not read (so no check runs that could clear anything itself), then Not now. */
    const connectAgain = async (app: Awaited<ReturnType<typeof launch>>, system: "B1 Church" | "Breeze", address: string) => {
      native.choices = { outcome: "unavailable", choices: [] };
      await app.waitFor(`Connect ${system}`);
      await app.type("fr-system-address", address);
      await app.press("Paste my key");
      await app.waitFor("Try again");
      await app.press("Not now");
      await app.waitFor("What needs you today");
    };

    it("\"Watch this one\" in Settings: the plan chosen is watched, and Today no longer asks", async () => {
      const app = await unclear();
      await app.press("Open Settings");
      await app.press("Choose a different one");
      await app.waitFor("Watch this one");
      // The two plans read alike (issue 58, item 1); the second is the Sunday plan.
      const watch = all(dom.root as unknown as { childNodes: unknown[] }).filter(n => (n as { tagName?: string }).tagName === "BUTTON"
        && (n as { textContent: string }).textContent === "Watch this one") as Parameters<typeof dom.press>[0][];
      expect(watch).toHaveLength(2);
      const { act } = await import("react");
      await act(async () => { dom.press(watch[1]!); await tick(); });
      await app.settle();
      const saved = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: { service_id: string; service_day: string } };
      expect(saved.connection).toMatchObject({ service_id: "PLA0000sun29", service_day: "2026-11-29" });
      expect(native.calls.filter(([c]) => c === "church_system_check").map(([, a]) => a.serviceId).at(-1)).toBe("PLA0000sun29");
      await app.go("Today");
      noneSaid();
    }, 60_000);

    it("Disconnect: once connected again, nothing of the old church's unclear day is said", async () => {
      const app = await unclear();
      await app.go("Settings");
      await app.press("Disconnect B1 Church");
      await app.press("Disconnect and forget the key");
      await app.go("Today");
      await app.press("Connect B1 Church");
      await connectAgain(app, "B1 Church", "cedarhollow.b1.church");
      noneSaid();
    }, 60_000);

    it("a list still being read across a Disconnect never brings the old church's unclear day back", async () => {
      kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
        address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22", service_name: "Nov 22, 2026", zone: "America/Chicago", result_seen: true } }));
      vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
      // B1 Church answers the list only after the person has disconnected.
      let answer: (list: unknown) => void = () => {};
      native.choices = new Promise(resolve => { answer = resolve; });
      const app = await launch();
      await app.waitFor("What needs you today");
      expect(native.calls.some(([c]) => c === "church_system_choices")).toBe(true);
      await app.go("Settings");
      await app.press("Disconnect B1 Church");
      await app.press("Disconnect and forget the key");
      const { act } = await import("react");
      await act(async () => { answer({ outcome: "ok", watched_ministry: "MINworship", choices: [
        { id: "PLA0000kid29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPkids", ministry: "MINworship" },
        { id: "PLA0000sun29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" }] }); await tick(); });
      await app.settle();
      await app.go("Today");
      await app.press("Connect B1 Church");
      await connectAgain(app, "B1 Church", "cedarhollow.b1.church");
      noneSaid();
    }, 60_000);

    it("switching to another system: once it is connected, nothing of the old church's unclear day is said", async () => {
      const app = await unclear();
      await app.go("Settings");
      await app.press("Switch to Breeze");
      await app.press("Switch to Breeze");
      await connectAgain(app, "Breeze", "juniperstreet.breezechms.com");
      noneSaid();
    }, 60_000);
  });

  it("waiting for B1 Church's next plan, Ozzie never calls it by last week's name or says nothing is listed", async () => {
    seed("b1");
    vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
    // Another service's plan is listed, none of the watched plan's type.
    native.choices = { outcome: "ok", watched_kind: "TYPsunday", choices: [{ id: "PLA0000youth", day: "2026-11-25", name: "Nov 25, 2026", shared: true, kind: "TYPyouth" }] };
    const app = await launch();
    await app.waitFor("Ozzie is waiting for the next plan");
    expect(dom.seen()).not.toContain("Sunday Gathering plan");
    expect(dom.seen()).not.toContain("No upcoming");
    await app.go("Services");
    expect(dom.seen()).not.toContain("No upcoming");
    const saved = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: { service_id: string } };
    expect(saved.connection.service_id).toBe("PLA0000nov22");
  }, 60_000);

  it("moves on only to the next one of the same service; with none listed yet, it waits and says so", async () => {
    seed("b1");
    vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
    native.choices = { outcome: "ok", choices: [{ id: "PLA0000youth", day: "2026-11-25", name: "Youth Night", shared: true }] };
    const app = await launch();
    // Finish setting up says Ozzie is waiting for the next one, as it does for Planning Center.
    await app.waitFor("Ozzie is waiting for the next plan");
    const saved = JSON.parse(storage.getItem("ozzie.church-system.v1")!) as { connection: { service_id: string } };
    expect(saved.connection.service_id).toBe("PLA0000nov22");
    // Until the next one is listed, the service it has is the one read, as Planning Center's plan is (round 2: every check is
    // the schedule's, and each one looks for the next service first).
    const read = native.calls.filter(([c]) => c === "church_system_check").map(([, a]) => a.serviceId);
    expect(read.length).toBeGreaterThan(0);
    expect(read.every(id => id === "PLA0000nov22")).toBe(true);
  }, 60_000);

  it("a key B1 Church no longer accepts is said plainly on the service's page", async () => {
    seed("b1");
    native.keyGone = true;
    const app = await launch();
    await app.go("Services");
    await app.waitFor("B1 Church no longer accepts the key Ozzie has");
  }, 60_000);

  it("checks again on its own on its interval, and tells a decline on Keeping watch with no name in the notice", async () => {
    seed("b1");
    const app = await launch();
    await app.waitFor("B1 Church: Cedar Hollow Fellowship");
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(1);
    // Rowan, who had said yes to Vocals, says no; an hour on, the schedule reads again by itself.
    native.capture = JSON.stringify(b1Capture({ church: { id: "CHU0000cedar", time_zone: "America/Chicago" }, started_at: "2026-11-20T16:05:30Z", completed_at: "2026-11-20T16:05:34Z",
      reads: b1Capture().reads.map(r => ({ ...r, checked_at: "2026-11-20T16:05:32Z" })),
      assignments: b1Capture().assignments.map(a => a.id === "ASN-rowan" ? { ...a, status: "declined" as const } : a) }));
    const { act } = await import("react");
    for (let i = 0; i < 8; i++) await act(async () => { await vi.advanceTimersByTimeAsync(8 * 60_000); });
    await app.settle();
    expect(native.calls.filter(([c]) => c === "church_system_check").length).toBeGreaterThanOrEqual(2);
    expect(native.calls.map(([c]) => c)).not.toContain("check_sunday");
    await app.go("Keeping watch");
    await app.waitFor("Rowan Fictional declined Vocals after confirming.");
    // The notice, sent now or held for quiet hours on this Mac's clock, is native's fixed words: the page passes no name.
    const notices = native.calls.filter(([c]) => c === "notify_sunday_attention").map(([, a]) => a);
    // Told: sent, held for quiet hours on this Mac's clock, or seen in Ozzie when its window's own re-read found it (as for
    // Planning Center). Keeping watch says which; never none of them.
    expect(notices.length > 0 || /Notice waiting for quiet hours to end|Notice sent|Seen in Ozzie/u.test(dom.seen())).toBe(true);
    for (const args of notices) expect(Object.keys(args).every(k => k === "localOnly" || k === "day")).toBe(true);
    expect(JSON.stringify(notices)).not.toMatch(/Fictional|Vocals|Cedar/u);
    expect(misnamed(dom.seen())).toEqual([]);
  }, 60_000);

  it("reads again while its window is on screen once what it shows is out of date, before the hour is up", async () => {
    seed("b1");
    const app = await launch();
    await app.waitFor("B1 Church: Cedar Hollow Fellowship");
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(1);
    const { act } = await import("react");
    // The fixture's check finished at 15:00:04 (the clock starts at 15:05): still current twenty minutes on.
    for (let i = 0; i < 4; i++) await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    await app.settle();
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(1);
    // Past half an hour it is out of date, well before the next hourly check: read again (the fake's answer keeps its old time).
    for (let i = 0; i < 2; i++) await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    await app.settle();
    expect(native.calls.filter(([c]) => c === "church_system_check").length).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it("shows the last saved check, labeled as one, when B1 Church can't be read", async () => {
    seed("b1");
    native.keyGone = true;
    native.saved = JSON.stringify(b1Capture({ started_at: "2026-11-19T14:59:58Z", completed_at: "2026-11-19T15:00:04Z", reads: b1Capture().reads.map(r => ({ ...r, checked_at: "2026-11-19T15:00:00Z" })) }));
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Saved copy of a check of B1 Church");
    expect(dom.seen()).toContain("This is not a current check.");
    await app.waitFor("B1 Church no longer accepts the key Ozzie has");
    expect(native.calls.filter(([c]) => c === "church_system_load_check").map(([, a]) => a)).toEqual([{ system: "b1", churchId: "CHU0000cedar", pathId: "b1.CHU0000cedar.PLA0000nov22.1795014004000.json" }]);
    expect(misnamed(dom.seen())).toEqual([]);
    // Settings counts it, and deleting it removes it from this Mac.
    await app.go("Settings");
    expect(dom.seen()).toContain("1 saved for this church.");
    expect(dom.seen()).toContain("so your services can still be shown if B1 Church can't be reached");
    await app.press("Delete saved checks");
    await app.press("Yes, delete it");
    expect(native.calls.filter(([c]) => c === "church_system_delete_checks").map(([, a]) => a)).toEqual([{ system: "b1", churchId: "CHU0000cedar" }]);
    expect(dom.seen()).toContain("No saved checks for this church.");
  }, 60_000);

  // (One named by a sign alone, too: Codex review 6, H1.)
  it.each(["Sunday Gathering", "🎸"])("names its own check read behind the example are never sent from it, nor its service's (%s)", async service => {
    seed("b1");
    kept.set("ozzie.church-system.v1", kept.get("ozzie.church-system.v1")!.replace("Sunday Gathering", service));
    native.model = true;
    native.capture = JSON.stringify(b1Capture()).replaceAll("Rowan Fictional", "Corin Ashvale").replaceAll('"Greeter"', '"Candle Lighter"');
    let read!: () => void;
    native.checkHold = new Promise(r => { read = r; });
    const app = await launch();
    await app.go("Services");
    await app.press("See a fictional example");
    await app.waitFor("Example church, not real.");
    read();
    await app.settle();
    await app.press("Ask Ozzie");
    const typed = async (question: string) => {
      const { act } = await import("react");
      await app.type("ask-input", question);
      const form = all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "FORM" && byIdIn(n, "ask-input"));
      await act(async () => { (propsOf(form) as { onSubmit?: (e: unknown) => void }).onSubmit!({ preventDefault() {} }); await tick(); });
      await app.settle(60);
    };
    await typed("Could Corin Ashvale be a Candle Lighter?");
    expect(native.steps.length).toBeGreaterThan(0);
    const sent = native.steps.length;
    await typed(`Is ${service} covered?`);
    expect(native.steps).toHaveLength(sent);
    await typed("What still needs a decision?");
    expect(native.steps.length).toBeGreaterThan(sent);
    expect(JSON.stringify(native.steps)).not.toMatch(/Corin|Ashvale|Candle|Sunday Gathering|🎸/u);
  }, 60_000);

  it("B1 Church and Breeze keep every service name out of notes, and out of Ask but one only a day or date (Codex review 12, #H1; review 14, #2)", async () => {
    const { PREPARE_NOTE, REWORD_LABEL } = await import("../src/sunday-page.js");
    const pressIn = async (app: Awaited<ReturnType<typeof launch>>, label: string, within: unknown = dom.root) => {
      const { act } = await import("react");
      const b = all(within as { childNodes: unknown[] }).filter(n => (n as { tagName?: string }).tagName === "BUTTON" && (n as { textContent: string }).textContent === label).at(-1) as Parameters<typeof dom.press>[0] | undefined;
      if (!b) throw new Error(`no button "${label}" in: ${dom.seen().slice(0, 1200)}`);
      await act(async () => { dom.press(b); await tick(); });
      await app.settle();
    };
    const askTyped = async (app: Awaited<ReturnType<typeof launch>>, question: string) => {
      const { act } = await import("react");
      await app.type("ask-input", question);
      const form = all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "FORM" && byIdIn(n, "ask-input"));
      await act(async () => { (propsOf(form) as { onSubmit?: (e: unknown) => void }).onSubmit!({ preventDefault() {} }); await tick(); });
      await app.settle(60);
    };
    for (const [svc, masked] of [["Sunday +", true], ["Sunday 晨光", true], ["❶ Sunday", true], ["Sunday", false], ["Nov 22, 2026", false]] as const) {
      // Exact H1 repro on B1 Church: plan named `svc`, opening `${svc} Host` with available volunteer from its linked group, Warmer.
      vi.resetModules(); kept.clear(); native.calls = []; native.steps = []; native.model = true;
      const role = `${svc} Host`;
      native.capture = JSON.stringify(b1Capture({ names: { ...b1Capture().names, "PER-ember": "Clover Fictional" }, labels: { ...b1Capture().labels, service: svc, "position:POS-guitar": role } }));
      kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
        address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22", service_name: svc, zone: "America/Chicago", result_seen: true } }));
      let app = await launch();
      await app.go("Services");
      await app.waitFor(role);
      const card = () => all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "ARTICLE" && (n as { textContent: string }).textContent.includes(role) && (n as { textContent: string }).textContent.includes("still needs"))!;
      if (all(card() as { childNodes: unknown[] }).some(n => (n as { tagName?: string }).tagName === "BUTTON" && (n as { textContent: string }).textContent === "See who could help")) await pressIn(app, "See who could help", card());
      await pressIn(app, PREPARE_NOTE, card());
      await pressIn(app, REWORD_LABEL.warmer);
      const sent = native.calls.filter(([c]) => c === "reword_draft").map(([, a]) => JSON.stringify(a));
      expect(sent, `b1 ${svc}`).toHaveLength(1);
      expect(sent[0], `b1 ${svc} masked`).toContain("We still need someone for [Role] on ");
      expect(sent[0], `b1 ${svc} no leak`).not.toContain(role);
      if (masked) expect(sent[0], `b1 ${svc} no svc`).not.toContain(svc);
      await unmount!(); unmount = null;

      // Breeze real path: event named `svc` read behind the example keeps its name out of Ask and tells native; "Sunday" and a date stay sent.
      vi.resetModules(); kept.clear(); native.calls = []; native.steps = []; native.model = true;
      native.capture = JSON.stringify(breezeCapture({ church: { id: "juniperstreet", time_zone: "America/Chicago" }, labels: { ...breezeCapture().labels, service: svc, "position:9627": role } }));
      kept.set("ozzie.church-system.v1", JSON.stringify({ main: "breeze", genesis: null, connection: { system: "breeze", church_id: "juniperstreet", church_name: "Juniper Street Church",
        address: "juniperstreet", service_id: "88120031", service_day: "2026-11-22", service_name: svc, zone: "America/Chicago", result_seen: true } }));
      let read!: () => void;
      native.checkHold = new Promise(r => { read = r; });
      app = await launch();
      await app.go("Services");
      await app.press("See a fictional example");
      await app.waitFor("Example church, not real.");
      read();
      await app.settle();
      await app.press("Ask Ozzie");
      const before = native.steps.length;
      await askTyped(app, `Is ${svc} covered?`);
      const afterExample = native.calls.filter(([c]) => c === "remember_watched_services").at(-1)?.[1]?.names as string[] | undefined;
      if (masked) {
        expect(afterExample, `breeze remembered ${svc}`).toContain(svc);
        expect(native.steps, `breeze ask refused ${svc}`).toHaveLength(before);
      } else {
        expect(afterExample ?? [], `breeze not remembered ${svc}`).not.toContain(svc);
        expect(native.steps.length, `breeze ask sent ${svc}`).toBeGreaterThan(before);
      }
      await unmount!(); unmount = null;
    }
  }, 120_000);

  // A question is answered over the check held when it was asked: one chosen instead stops it, Ozzie moving on doesn't (Codex review 46).
  it.each([["the person chooses another service", true], ["Ozzie moves on by itself", false]] as const)("a question in progress when %s: stopped is %s", async (what, stops) => {
    seed("b1");
    native.model = true;
    native.choices = { outcome: "ok", choices: [{ id: "PLA0000nov22", day: "2026-11-22", name: "Sunday Gathering", shared: true }, { id: "PLA0000nov29", day: "2026-11-29", name: "Sunday Gathering", shared: true }] };
    const app = await launch();
    await app.go("Services");
    let release = () => {};
    native.stepHold = new Promise<void>(done => { release = done; });
    const { act } = await import("react");
    await app.press("Ask Ozzie");
    await app.type("ask-input", "What still needs a decision?");
    const form = all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "FORM" && byIdIn(n, "ask-input"));
    await act(async () => { (propsOf(form) as { onSubmit?: (e: unknown) => void }).onSubmit!({ preventDefault() {} }); await tick(); });
    await app.settle(60);
    expect(native.steps).toHaveLength(1);
    if (stops) {
      await app.go("Settings");
      await app.press("Choose a different one");
      await app.waitFor("Watch this one");
      const next = (all(dom.root as unknown as { childNodes: unknown[] }) as { tagName?: string; textContent?: string; childNodes: unknown[] }[]).find(n => n.tagName === "LI" && n.textContent?.includes("November 29") && n.textContent.includes("Watch this one"))!;
      await act(async () => { dom.press((all(next) as { tagName?: string }[]).find(n => n.tagName === "BUTTON") as Parameters<typeof dom.press>[0]); await tick(); });
    } else {
      vi.setSystemTime(new Date("2026-11-24T15:05:00Z"));
      await app.go("Services");
      await app.press("Check B1 Church now");
    }
    await app.settle(60);
    expect(storage.getItem("ozzie.church-system.v1")).toContain("PLA0000nov29");
    release();
    await app.settle(60);
    const panel = (all(dom.root as unknown as { childNodes: unknown[] }) as { getAttribute?: (k: string) => string | null; textContent?: string }[]).find(n => n.getAttribute?.("id") === "ask-panel")!.textContent!;
    if (stops) expect(panel).toContain("Stopped"); else expect(panel).not.toContain("Stopped");
  }, 60_000);

  it.each(["held", "still being opened"] as const)("a saved check of a service watched before, %s when the saved checks are deleted, is never shown or shared once that service is chosen again (Codex review 2, H7)", async how => {
    seed("b1");
    native.sharing = true;
    native.saved = JSON.stringify(b1Capture());
    if (how === "still being opened") native.loadDelay = 15_000;
    const NEXT = { id: "PLA0000nov29", day: "2099-11-29", name: "Evening Gathering", shared: true };
    native.choices = { outcome: "ok", choices: [{ id: "PLA0000nov22", day: "2099-11-22", name: "Sunday Gathering", shared: true }, NEXT] };
    /** Holds every check until it is let go. */
    const holding = () => { let go!: () => void; native.checkHold = new Promise(r => { go = r; }); return go; };
    const sent = () => native.calls.filter(([c]) => c === "share_last_check" || c === "save_shortcuts_check").length;
    const { act } = await import("react");
    const wait = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
    let land = holding();
    const app = await launch();
    const choose = async (name: string) => {
      await app.go("Settings");
      await app.press("Choose a different one");
      await wait(500);
      const rows = all(dom.root as unknown as { childNodes: unknown[] }) as { tagName?: string; textContent?: string; childNodes: unknown[] }[];
      const row = rows.find(n => n.tagName === "LI" && n.textContent?.includes(name) && n.textContent.includes("Watch this one"))!;
      const button = (all(row) as { tagName?: string }[]).find(n => n.tagName === "BUTTON");
      await act(async () => { dom.press(button as Parameters<typeof dom.press>[0]); await tick(); });
      await app.settle();
    };
    if (how === "held") { await wait(1000); await app.go("Services"); expect(dom.seen()).toContain("Saved copy"); }
    // The other service's own check lands, and stands on screen in its place.
    const b = b1Capture();
    native.capture = JSON.stringify({ ...b, service: { ...b.service!, id: NEXT.id } });
    if (how === "held") { await choose(NEXT.name); land(); await wait(3000); }
    await app.go("Settings");
    await app.press("Delete saved checks");
    await app.press("Yes, delete");
    const before = sent();
    // The first is chosen again, and its new check is slow.
    if (how === "held") { land = holding(); await choose("Sunday Gathering"); }
    await wait(20_000);
    await app.go("Services");
    expect(dom.seen()).not.toContain("Saved copy");
    expect(sent()).toBe(before);
    land();
  }, 60_000);

  it("a check deleted while the example is on screen never goes out to other apps once the example is left", async () => {
    seed("b1");
    native.sharing = true;
    native.savedList = [{ path_id: "b1.CHU0000cedar.PLA0000nov22.1795014004000.json", service_id: "PLA0000nov22", completed_at: "2026-11-19T15:00:04Z" }];
    let read!: () => void;
    native.checkHold = new Promise(r => { read = r; });
    const app = await launch();
    await app.go("Services");
    await app.press("See a fictional example");
    await app.waitFor("Example church, not real.");
    // The check of the church itself finishes behind the example, and the leader deletes what was read.
    read();
    await app.settle();
    await app.go("Settings");
    await app.press("Delete saved checks");
    await app.press("Yes, delete");
    const sent = () => native.calls.filter(([c]) => c === "share_last_check" || c === "save_shortcuts_check").length;
    const before = sent();
    expect(before).toBeGreaterThan(0);
    await app.press("Leave the example");
    const { act } = await import("react");
    for (let i = 0; i < 4; i++) await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    await app.settle();
    expect(sent()).toBe(before);
    // The next check is a new one, and goes out as always.
    // (Begun after the deletion, as native says of one asked for then.)
    const began = new Date().toISOString();
    native.capture = JSON.stringify(b1Capture({ started_at: began, completed_at: began, reads: b1Capture().reads.map(r => ({ ...r, checked_at: began })) }));
    await app.go("Services");
    await app.press("Check B1 Church now");
    await app.settle();
    expect(sent()).toBeGreaterThan(before);
  }, 60_000);

  it("a live check replaces the saved one, and Show the last saved check brings it back on request", async () => {
    seed("b1");
    native.saved = JSON.stringify(b1Capture({ started_at: "2026-11-19T14:59:58Z", completed_at: "2026-11-19T15:00:04Z", reads: b1Capture().reads.map(r => ({ ...r, checked_at: "2026-11-19T15:00:00Z" })) }));
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Live read from B1 Church");
    // Today follows the live check once it lands, with no restart (round 5).
    await app.go("Today");
    expect(dom.seen()).not.toContain("Saved copy of the check from");
    await app.go("Services");
    await app.press("Show the last saved check");
    await app.waitFor("Saved copy of a check of B1 Church");
    await app.press("Check B1 Church now");
    await app.waitFor("Live read from B1 Church");
  }, 60_000);

  it("Today shows B1 Church's own schedule; Keeping watch and Ask offer its jobs, and say plainly which need Planning Center", async () => {
    seed("b1");
    // This Mac on another zone than the church's (Chicago), so the briefing's times are shown to follow the church's
    // clock and not this Mac's (review of round 3, L9).
    const tz = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    let app: Awaited<ReturnType<typeof launch>>;
    try {
      app = await launch();
      await app.waitFor("Checks B1 Church at least every hour while Ozzie is open, and when it opens.");
      // The briefing says the service's time on the church's clock, as the cards above it do (round 3).
      expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("America/Los_Angeles");
      expect(dom.seen()).toContain("Vocals: 1 more person needed, Sun 9:00 AM.");
      expect(dom.seen()).toContain("Vocals still needs one more person at the 9:00 AM service.");
    } finally {
      if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
    }
    expect(misnamed(dom.seen())).toEqual([]);
    // Keeping watch: jobs work with B1 Church too (0.8.0); nothing says they need Planning Center. (This Mac's list of jobs
    // can't be read in this fake, so none is offered here: system-jobs-app.test.ts sets one up.)
    await app.go("Keeping watch");
    expect(dom.seen()).not.toContain("Keep services covered, the morning briefing and other jobs work with Planning Center only for now.");
    expect(dom.seen()).toContain("What Ozzie is watching");
    expect(misnamed(dom.seen())).toEqual([]);
    // Asked to take something on, Ask shows the plan to confirm in B1 Church's words, here, and sends nothing.
    await app.press("Ask Ozzie");
    const { act } = await import("react");
    const send = async (typed: string) => {
      await app.type("ask-input", typed);
      const form = all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "FORM" && byIdIn(n, "ask-input"));
      await act(async () => { (propsOf(form) as unknown as { onSubmit: (e: unknown) => void }).onSubmit({ preventDefault() {} }); });
      await app.settle();
    };
    await send("Keep an eye on Sunday for me");
    expect(dom.seen()).toContain("Plan · not started yetB1 ChurchKeep services covered");
    expect(dom.seen()).toContain("B1 Church, Cedar Hollow Fellowship. Reads only.");
    expect(dom.seen()).toContain("It only reads. It never changes anything in B1 Church.");
    expect(dom.seen()).not.toContain("Keep services covered, the morning briefing and other jobs work with Planning Center only for now.");
    // What reads Planning Center's Calendar, People or Groups is said plainly to need Planning Center.
    await send("Watch room bookings for me");
    expect(dom.seen()).toContain("Watching room bookings, follow-ups and group meetings works with Planning Center only for now. Ozzie can't do this with B1 Church yet.");
    expect(native.calls.map(([c]) => c)).not.toContain("agent_step");
  }, 60_000);

  it("Ask reads B1 Church's check, says so, and keeps names on this Mac", async () => {
    seed("b1");
    const app = await launch();
    await app.waitFor("B1 Church: Cedar Hollow Fellowship");
    await app.go("Services");
    await app.waitFor("Live read from B1 Church");
    await app.press("Ask Ozzie");
    const t = dom.seen();
    expect(t).toContain("Based on: B1 Church check at");
    expect(t).toContain("Ozzie replaces the names it read from B1 Church with labels before asking the AI.");
    expect(t).not.toContain("Ask Ozzie works with Planning Center only for now");
    // Without AI help set up, Ask says so, as it does for Planning Center; what Ozzie can do is answered here.
    await app.press("What can you do?");
    const help = dom.seen();
    expect(help).toContain("Here is what Ozzie can do for you, from what it reads in B1 Church:");
    expect(help).toContain("Show who on a team could help with an open role");
    expect(help).not.toContain("kids team counts and background checks");
    expect(misnamed(help)).toEqual([]);
  }, 60_000);

  it("Disconnect forgets the key and deletes the church's saved checks, and Keeping watch lets the church go", async () => {
    seed("b1");
    native.saved = JSON.stringify(b1Capture());
    const app = await launch();
    await app.waitFor("B1 Church: Cedar Hollow Fellowship");
    await app.go("Settings");
    await app.press("Disconnect B1 Church");
    expect(dom.seen()).toContain("Ozzie forgets its B1 Church key and the checks it saved on this Mac");
    await app.press("Disconnect and forget the key");
    const order = native.calls.map(([c]) => c).filter(c => c === "church_system_forget" || c === "church_system_delete_checks");
    expect(order).toEqual(["church_system_forget", "church_system_delete_checks"]);
    expect(native.calls.filter(([c]) => c === "church_system_delete_checks").map(([, a]) => a)).toEqual([{ system: "b1", churchId: "CHU0000cedar" }]);
    // Nothing runs for the church let go of, and Keeping watch starts afresh.
    const before = native.calls.filter(([c]) => c === "church_system_check").length;
    const { act } = await import("react");
    for (let i = 0; i < 8; i++) await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
    await app.settle();
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(before);
    await app.go("Keeping watch");
    expect(dom.seen()).not.toContain("First check for");
  }, 60_000);

  it("Breeze, as the live test church showed it: no page prints midnight or lists what Ozzie doesn't know (round 4)", async () => {
    seed("breeze");
    const live = breezeUntimedCapture();
    // Read at seven to the hour, before this app's clock (five past): when Ozzie checked is on this Mac's clock, and the
    // fixture's 3:00 PM UTC is a true 12:00 AM on a Mac in Tokyo. Neither is ever on the hour in any zone, so a 12:00 AM left
    // is one said of the untimed service or a role on it.
    native.capture = JSON.stringify(breezeUntimedCapture({ church: { id: "juniperstreet", time_zone: "America/Chicago" },
      service: { ...live.service!, id: "88120031" }, started_at: "2026-11-20T14:52:58Z", completed_at: "2026-11-20T14:53:04Z",
      reads: live.reads.map(r => ({ ...r, checked_at: "2026-11-20T14:53:00Z" })) }));
    const app = await launch();
    await app.waitFor("Breeze: Juniper Street Church");
    const clean = (where: string) => {
      const seen = dom.seen();
      expect(seen, where).not.toMatch(/12:00\s?AM/u);
      expect(seen, where).not.toMatch(/doesn't read this number|didn't count this one|couldn't be checked/u);
      // Settings offers other systems by name, Planning Center among them, as for B1 Church.
      if (where !== "Settings") expect(misnamed(seen), where).toEqual([]);
    };
    clean("Today");
    // Today never reassures where Breeze can't say (round 5): what is known, and what needs a look.
    expect(dom.seen()).not.toMatch(/Nothing needs you right now|needs a decision\./u);
    expect(dom.seen()).toContain("1 thing needs your attention.");
    expect(dom.seen()).toContain("On Sunday, 4 people are listed: 2 said yes, 1 hasn't answered, 1 said no.");
    expect(dom.seen()).toContain("Greeter: Wren Fictional hasn't answered yet.");
    expect(dom.seen()).toContain("Breeze doesn't share how many people each role needs, so Ozzie can't say whether this Sunday is covered.");
    await app.go("Services");
    await app.waitFor("Live read from Breeze");
    expect(dom.seen()).toContain("Breeze doesn't share how many people each role needs, so Ozzie can't say whether this Sunday is covered.");
    expect(dom.seen()).toContain("Wren Fictional hasn't answered yet.");
    expect(dom.seen()).toContain("Also read from Breeze:");
    clean("Sunday");
    for (const page of ["Keeping watch", "What happened", "Settings"]) {
      await app.go(page);
      clean(page);
    }
  }, 60_000);

  it("Breeze: its own words, and the request it doesn't report said as unknown", async () => {
    seed("breeze");
    native.capture = JSON.stringify(breezeCapture({ assignments: [
      { id: "71001", position_id: "9627", person_id: "157801", status: "unconfirmed", asked: null },
      { id: "71002", position_id: "9628", person_id: "157802", status: "accepted", asked: null }] }));
    const app = await launch();
    await app.waitFor("Breeze: Juniper Street Church");
    await app.go("Services");
    await app.waitFor("Live read from Breeze");
    expect(dom.seen()).toContain("Breeze doesn't say whether the request was sent.");
    expect(misnamed(dom.seen())).toEqual([]);
    await app.go("Today");
    expect(dom.seen()).toContain("Breeze");
    expect(misnamed(dom.seen())).toEqual([]);
    // Ask: Breeze ties no team to its roles, so what Ozzie can do doesn't offer who could help.
    await app.press("Ask Ozzie");
    expect(dom.seen()).toContain("Based on: Breeze check at");
    await app.press("What can you do?");
    expect(dom.seen()).toContain("from what it reads in Breeze:");
    expect(dom.seen()).not.toContain("Show who on a team could help");
  }, 60_000);
});

describe("the kids rule on B1 Church and Breeze, through the whole app (0.10.0)", () => {
  const seed = (connection: Record<string, unknown>) => kept.set("ozzie.church-system.v1", JSON.stringify({ main: connection["system"], genesis: null, connection }));
  /** Ticks a checkbox on the page by its id, as a person would. */
  const tickBox = async (id: string, checked: boolean) => {
    const { act } = await import("react");
    await act(async () => { propsOf(byId(id))?.onChange?.({ target: { checked } }); await tick(); });
  };

  it("B1 Church: a team marked on Church rules is checked on the Services page and Today, with nothing new read", async () => {
    native.capture = JSON.stringify(b1KidsCapture());
    seed({ system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship", address: "cedarhollow", service_id: "PLA0000nov22",
      service_day: "2026-11-22", service_name: "Sunday Gathering", zone: "America/Chicago", result_seen: true });
    const app = await launch();
    await app.waitFor("B1 Church: Cedar Hollow Fellowship");
    await app.go("Church rules");
    expect(dom.seen()).toContain("Mark the B1 Church teams that serve with children");
    expect(dom.seen()).toContain("Kids Ministry serves with kids");
    expect(dom.seen()).toContain("Ozzie can't read background checks from B1 Church, so this rule doesn't check them.");
    await tickBox("kids-b1-2", true);
    await app.settle();
    expect((JSON.parse(kept.get("ozzie.rules.v1") ?? "{}") as { systemKids?: unknown }).systemKids)
      .toEqual({ "b1:CHU0000cedar": [{ id: "GRP-kids", min_confirmed: 2, name: "Kids Ministry" }] });
    expect(misnamed(dom.seen())).toEqual([]);
    await app.go("Services");
    await app.waitFor("Only 1 person has accepted in Kids Ministry");
    expect(dom.seen()).toContain("Your Church rules ask for at least 2 confirmed. Ozzie counts people who accepted in B1 Church as confirmed; it doesn't check ages.");
    expect(misnamed(dom.seen())).toEqual([]);
    await app.go("Today");
    expect(dom.seen()).toContain("Kids Ministry: fewer confirmed people than your rule asks");
    // Marking re-checked what was already read: B1 Church was read once, on opening.
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(1);
  }, 60_000);

  it("Breeze: a role marked by name, said without claiming a request was or wasn't sent", async () => {
    native.capture = JSON.stringify(breezeKidsCapture());
    seed({ system: "breeze", church_id: "juniperstreet", church_name: "Juniper Street Church", address: "juniperstreet", service_id: "88120031",
      service_day: "2026-11-22", service_name: null, zone: null, result_seen: true });
    const app = await launch();
    await app.waitFor("Breeze: Juniper Street Church");
    await app.go("Church rules");
    expect(dom.seen()).toContain("Kids roles");
    expect(dom.seen()).toContain("Breeze doesn't tie a team to its roles, so mark the roles that serve with children, by name");
    await tickBox("kids-breeze-2", true);
    await app.settle();
    await app.go("Services");
    await app.waitFor("Only 1 person has accepted in Nursery");
    expect(dom.seen()).toContain("1 more hasn't answered yet; Breeze doesn't say whether the request was sent.");
    expect(misnamed(dom.seen())).toEqual([]);
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(1);
  }, 60_000);
});

// Ozzie on a phone (issue 76): the app's own wiring says on Today and in Settings how a phone really checks, which pauses
// Ozzie soon after it is left (review 3, L4: these fail if App.tsx stops telling its checks it is on a phone).
describe("on a phone", () => {
  const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
  // An iPhone. Its notices came with its checks while Ozzie is closed (slice 5 of docs/planning/mobile-checks-while-closed.md,
  // as Android's in slice 4), so its Keeping watch and Settings also say notices and quiet hours.
  const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
  /** Marks this app's page a phone's, as main.tsx does before the first render (the module App will import). */
  const asPhone = async (nav: { userAgent: string; maxTouchPoints: number } = IPHONE) => {
    const { markPhone } = await import("../src/phone.js");
    markPhone({ classList: { add: () => {} } }, nav);
  };
  // What only a Mac does: a phone that shows notices (an iPhone or Android phone) says nothing of these.
  const MAC_WORDS = /window|quit|this Mac|while Ozzie is open|while it is running|at least every|at most/u;
  /** Keeping watch as shown, from its heading to the Ask panel beside it. */
  const keepingWatch = (heading = "What Ozzie does on its own") => { const t = dom.seen(); const from = t.indexOf(heading); return from < 0 ? "" : t.slice(from, t.indexOf("Ask Ozzie", from)); };

  it("B1 Church: Today, Settings and Keeping watch say a check runs when Ozzie is opened or brought back, about every hour, with its notices and quiet hours (slice 5), and nothing a phone doesn't do", async () => {
    native.capture = JSON.stringify(b1Capture());
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
      address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22", service_name: "Sunday Gathering", zone: "America/Chicago", result_seen: true } }));
    await asPhone();
    const app = await launch();
    // Today's line is the phone's: no check on every opening (runOnLaunch && !onPhone()), the phone's words (phone: onPhone()).
    await app.waitFor("Checks B1 Church when you open Ozzie and while it is on your screen, about every hour.");
    expect(dom.seen()).not.toContain("Checks B1 Church at least every hour while Ozzie is open");
    expect(dom.seen()).not.toContain("Checks B1 Church when Ozzie opens");
    await app.go("Settings");
    expect(dom.seen()).toContain(": when you open Ozzie and while it is on your screen, about every hour. Checks wait while you are away from Ozzie. Quiet hours 9:00 PM to 7:00 AM. Notices wait until they end.");
    expect(dom.seen()).not.toContain("Nothing runs after you quit Ozzie.");
    // Never a check while closed for a church on B1 Church: only Planning Center's are (closed_check.rs).
    expect(dom.seen()).not.toContain("while it is closed");
    // No section about closing a window, which a phone doesn't have (its login item answers unavailable).
    expect(dom.seen()).not.toContain("When the window is closed");
    expect(/Ozzie keeps an eye on [^:]*: when you open Ozzie and while it is on your screen, .*?Change these in Keeping watch/u.exec(dom.seen())?.[0]).not.toMatch(MAC_WORDS);
    // Keeping watch itself, as the app shows it with its list (final review, F).
    await app.go("Keeping watch");
    await app.waitFor("Runs when you open Ozzie or come back to it, and while it is on your screen.");
    const watch = keepingWatch();
    expect(watch).toContain("Ozzie checks B1 Church for you and tells you privately when something needs you.");
    expect(watch).toContain("Ozzie only reads.");
    expect(watch).toContain("How oftenWhen you open Ozzie or come back to it, and while it is on your screen, about every hour. Checks wait while you are away from Ozzie.");
    // "this iPhone" wherever the phone's words say this phone (owner decision 2026-12-09, item 2).
    expect(watch).toContain("Telling youWhen something gets worse, a private notice on this iPhone:");
    for (const row of ["Schedule and quiet hoursCheck your services about every", "Quiet hours start", "Let urgent changes through during quiet hours"]) expect(watch).toContain(row);
    expect(watch).toContain("couldn't be read on this iPhone right now.");
    expect(watch).not.toMatch(MAC_WORDS);
    // None of an iPhone's words for checks while Ozzie is closed (Planning Center's only), and never "this phone".
    expect(watch).not.toMatch(/Ozzie keeps checking|while it is closed|iPhone decides|app switcher|Low Power Mode|Background App Refresh/u);
    expect(watch).not.toMatch(/\b([Tt]his|[Yy]our|[Tt]he) phone\b/u);

  }, 60_000);

  it("B1 Church on Android: the same, with its notices and quiet hours (slice 4), and still nothing only a Mac does", async () => {
    native.capture = JSON.stringify(b1Capture());
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
      address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22", service_name: "Sunday Gathering", zone: "America/Chicago", result_seen: true } }));
    await asPhone(PIXEL);
    const app = await launch();
    await app.waitFor("Checks B1 Church when you open Ozzie and while it is on your screen, about every hour.");
    await app.go("Settings");
    expect(dom.seen()).toContain(": when you open Ozzie and while it is on your screen, about every hour. Checks wait while you are away from Ozzie. Quiet hours 9:00 PM to 7:00 AM. Notices wait until they end.");
    // Never a check while closed for a church on B1 Church: only Planning Center's are (closed_check.rs).
    expect(dom.seen()).not.toContain("while it is closed");
    await app.go("Keeping watch");
    await app.waitFor("Runs when you open Ozzie or come back to it, and while it is on your screen.");
    const watch = keepingWatch();
    expect(watch).toContain("Ozzie checks B1 Church for you and tells you privately when something needs you.");
    expect(watch).toContain("Telling youWhen something gets worse, a private notice on this phone:");
    for (const row of ["Schedule and quiet hours", "Quiet hours start", "Let urgent changes through during quiet hours"]) expect(watch).toContain(row);
    expect(watch).not.toMatch(MAC_WORDS);
    expect(watch).not.toContain("while it is closed");
  }, 60_000);

  it("Genesis: Today and Settings both say it reads when Ozzie opens, as it does, and on the interval while on screen (review 3, L2)", async () => {
    native.capture = JSON.stringify(fictionalGenesis());
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "genesis", connection: null,
      genesis: { system: "genesis", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship", zone: "America/Denver", result_seen: true } }));
    await asPhone();
    const app = await launch();
    await app.waitFor("From Genesis: 3 events in the next four weeks, 2 forms, 3 groups.");
    await app.waitFor("Checks Genesis when Ozzie opens, and every hour while it is on your screen.");
    // It did read on opening, as both lines say.
    expect(native.calls.filter(([c]) => c === "church_system_check")).toHaveLength(1);
    await app.go("Settings");
    expect(dom.seen()).toContain("Ozzie reads Genesis on its own: when Ozzie opens, and every hour while it is on your screen. Quiet hours 9:00 PM to 7:00 AM. Notices wait until they end.Keep services covered");
    expect(dom.seen()).not.toContain("Checks wait while you are away from Ozzie.");
    // Settings' Keeping watch card (its other sections, such as when the window is closed, are the Mac's for now: mobile-basics.md).
    expect(/Ozzie reads Genesis on its own: .*?Change these in Keeping watch/u.exec(dom.seen())?.[0]).not.toMatch(MAC_WORDS);
    await app.go("Keeping watch");
    await app.waitFor("Ozzie reads Genesis when it opens and every hour while it is on your screen, and says on Today when a form has been filled in again.");
    expect(keepingWatch("What Ozzie keeps an eye on")).not.toMatch(MAC_WORDS);
    expect(keepingWatch("What Ozzie keeps an eye on")).toContain("Keep services covered and the morning briefing work with Planning Center, B1 Church and Breeze.");

  }, 60_000);

  it("never reads again only because the window has been on screen a while: both stale reads are told it is a phone", () => {
    // The stale re-read's inputs (stale-refresh.ts `phone`) can't be reached through this fake page without a live Planning
    // Center check, so they are pinned by text, with Today's two lines above checked through the app itself.
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toMatch(/const refreshInput = \{[^}]*\bphone: onPhone\(\) \};/u);
    expect(app).toMatch(/const maySystemRefresh = shouldRefreshStale\(\{[^}]*\bphone: onPhone\(\), nowMs/u);
  });
});

// Whatever Ozzie keeps of a church is shown, counted and sent only while that church is the one in use (Codex review 18, part C).
describe("what is kept of one church, while another is in use", () => {
  const connected = (organization: string) => ({ state: "connected", organization, checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), source: "Planning Center /oauth/userinfo", problem: null,
    in_use: { organization, client_id: "", name: organization === "1001" ? "Fictional Grace Church" : "Fictional Hill Church" }, organization_name: organization === "1001" ? "Fictional Grace Church" : "Fictional Hill Church" });
  /** A Mac on Planning Center, this church in use, with a check of it to read. */
  const onPc = (organization = "1001") => {
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "planning-center", genesis: null, connection: null }));
    kept.set("ozzie.setup.v2", JSON.stringify({ version: 2, resultSeen: true, aiOffered: true, aiAnswer: "none" }));
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization, serviceTypeId: "1500", planId: "92902197" }));
    native.pcStatus = connected(organization);
    native.pcCheck = { ...withFictionalOperations(nov22Capture()), organization };
  };
  const ROLE = "Courtyard Greeter";
  /** What changed as version 0.18.1 kept it for church 1001: an opening on a plan of its own, not seen yet. */
  const changed = (church?: string) => {
    kept.set("ozzie.proactive.history.v1", JSON.stringify({ version: 1, entries: [{ at: "2026-11-20T14:00:00Z", kind: "changes", trigger: "scheduled", plan_id: "95550000", plan_dates: "November 29, 2026", notice: "sent",
      changes: [{ id: "x", kind: "need-opened", effect: "worse", urgency: "attention", position: ROLE, to: 1 }], ...(church ? { church } : {}) }] }));
    kept.set("ozzie.proactive.sundays.v1", JSON.stringify({ version: 1, sundays: { "1001:95550000": { latest: { version: 2, organization: "1001", plan_id: "95550000", completed_at: "2026-11-20T14:00:00Z", findings: [] }, known: { version: 2 } } } }));
  };
  const ask = async (app: Awaited<ReturnType<typeof launch>>, question: string) => {
    const { act } = await import("react");
    await app.type("ask-input", question);
    const form = all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "FORM" && byIdIn(n, "ask-input"));
    await act(async () => { (propsOf(form) as { onSubmit?: (e: unknown) => void }).onSubmit!({ preventDefault() {} }); await tick(); });
    await app.settle(60);
  };

  it.each(["1001", "2002"])("What changed of church 1001, with no church written on it, is on Keeping watch only while that one is in use: %s (Codex review 18, #1)", async organization => {
    onPc(organization); changed();
    const app = await launch();
    await app.waitFor(organization === "1001" ? "Fictional Grace Church" : "Fictional Hill Church");
    await app.go("Keeping watch");
    if (organization === "1001") expect(dom.seen()).toContain(ROLE); else expect(dom.seen()).not.toContain(ROLE);
  }, 60_000);

  it("a role only What changed still names never goes to an AI (Codex review 18, #1)", async () => {
    onPc(); changed("1001"); native.model = true;
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Live read from Planning Center");
    await app.press("Ask Ozzie");
    await ask(app, `Is ${ROLE} covered?`);
    await ask(app, "What still needs a decision?");
    expect(native.steps.length).toBeGreaterThan(0);
    expect(JSON.stringify(native.steps)).not.toMatch(/Courtyard/iu);
  }, 60_000);

  it("Planning Center's kept changes and \"Moved on to\" wait for its sign-in after a switch and back, and are new still then (Codex review 19, #2)", async () => {
    onPc(); changed("1001");
    kept.set("ozzie.moved-on.v1", JSON.stringify({ line: "Moved on to Wednesday, November 25 (Recovery Night) because November 19 has passed.", at: Date.now(), service: "1500", church: "1001" }));
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Live read from Planning Center");
    await app.go("Today");
    const badge = () => /Keeping watch\s*1/u.test(dom.seen());
    expect(dom.seen()).toContain("Recovery Night"); expect(badge()).toBe(true);
    await app.go("Settings");
    await app.press("Switch to Breeze"); await app.press("Switch to Breeze");
    await app.press("Not now").catch(() => undefined);
    await app.go("Settings");
    await app.press("Switch to Planning Center"); await app.press("Switch to Planning Center");
    await app.press("Not now").catch(() => undefined);
    expect(badge()).toBe(false);
    await app.go("Today");
    expect(dom.seen()).not.toContain("Recovery Night");
    await app.go("Keeping watch");
    expect(dom.seen()).not.toContain(ROLE);
    await app.go("Settings");
    native.pcStatus = connected("1001");
    await app.waitFor("Fictional Grace Church");
    expect(badge()).toBe(true);
    await app.go("Keeping watch");
    expect(dom.seen()).toContain(ROLE);
  }, 60_000);

  it("a notice held for quiet hours goes with a Disconnect in Settings, and what changed stays for when it is back (Codex review 19, #2)", async () => {
    onPc(); changed("1001");
    const history = JSON.parse(kept.get("ozzie.proactive.history.v1")!) as { entries: { notice: string }[] };
    history.entries[0]!.notice = "held";
    kept.set("ozzie.proactive.history.v1", JSON.stringify(history));
    kept.set("ozzie.proactive.prefs.v1", JSON.stringify({ intervalMinutes: 60, runOnLaunch: false, quietStart: "00:00", quietEnd: "23:59", urgentDuringQuiet: false }));
    kept.set("ozzie.proactive.schedule.v1", JSON.stringify({ version: 1, paused: false, next_run_at: "2026-11-21T15:00:00Z", last_run: null, failures: 0, held: { since: "2026-11-20T14:00:00Z", urgent: false }, church: "1001" }));
    const app = await launch();
    await app.waitFor("Fictional Grace Church");
    const held = () => (JSON.parse(kept.get("ozzie.proactive.schedule.v1")!) as { held: unknown }).held;
    expect(held()).not.toBeNull();
    await app.go("Settings");
    await app.press("Disconnect Planning Center");
    await app.settle();
    expect(held()).toBeNull();
    expect(kept.get("ozzie.proactive.history.v1")).toContain(ROLE);
    expect(kept.get("ozzie.proactive.history.v1")).not.toContain('"held"');
  }, 60_000);

  it.each(STORES.map(s => [s.title, s] as const))("a name only kept in %s never goes to an AI (Codex review 19, #1)", async (_title, store) => {
    onPc(); kept.set(store.key, store.value); native.model = true;
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Live read from Planning Center");
    await app.press("Ask Ozzie");
    for (const name of store.names) await ask(app, `Is anyone still needed for ${name}?`);
    await ask(app, "What still needs a decision?");
    expect(native.steps.length).toBeGreaterThan(0);
    // (By its first word: the check held has a Greeter of its own, whose name alone would be kept in.)
    for (const name of store.names) expect(JSON.stringify(native.steps), name).not.toMatch(new RegExp(`\\b${name.split(" ")[0]!}\\b`, "iu"));
  }, 60_000);

  it("a team's roles put together for its rule are asked about each, never as one name (Codex review 21, #5)", async () => {
    onPc(); native.model = true;
    kept.set("ozzie.rules.v1", JSON.stringify({ sundayLeads: [], checkInAfterSundaysInARow: 3, kidsTeams: [{ team_id: "77", min_confirmed: 2, name: "Greeter and Pavilion Host and Trellis Guide" }] }));
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Live read from Planning Center");
    await app.press("Ask Ozzie");
    await ask(app, "Greeter and Pavilion Host?");
    expect(JSON.stringify(native.steps)).toMatch(/\[Role \d+\] and \[Role \d+\]\?/u);
    expect(JSON.stringify(native.steps)).not.toMatch(/Pavilion|Trellis/iu);
  }, 60_000);

  it.each([true, false])("nor one of a change made long ago, whichever church it was made for, connected %s (Codex review 20, #5)", async on => {
    onPc(); native.model = true;
    const made = (person: number, role: string, organization = "1001") => ({ action: "added-unconfirmed", organization, service_type: "1500", plan: "9", team: "77", person: String(person), role, sunday: "2026-11-15" });
    native.changesMade = [...Array.from({ length: 400 }, (_, i) => made(i + 1, "Greeter")), made(900, "Pavilion Host"), made(901, "Trellis Guide", "2002")];
    if (!on) { native.pcSaved = native.pcCheck; native.pcStatus = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null }; }
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Greeter");
    await app.press("Ask Ozzie");
    for (const name of ["Pavilion Host", "Trellis Guide"]) await ask(app, `Is anyone still needed for ${name}?`);
    await ask(app, "What still needs a decision?");
    expect(native.steps.length).toBeGreaterThan(0);
    expect(JSON.stringify(native.steps)).not.toMatch(/Pavilion|Trellis/iu);
  }, 60_000);

  /** Another church's Organization ID typed under Advanced in Settings, over the one signed in to. */
  const typeOrganization = async (organization: string) => {
    const { act } = await import("react");
    const field = all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "INPUT" && (n as { getAttribute: (a: string) => string | null }).getAttribute("id")?.endsWith("-org"));
    await act(async () => { propsOf(field)!.onChange!({ target: { value: organization } }); await tick(); });
    return () => (propsOf(field) as unknown as { value: string }).value;
  };
  it.each([[true, "1001"], [false, "1001"]] as const)("another church's Organization ID typed in Settings shows, counts and marks seen nothing of it, connected %s (Codex review 20, #2)", async (on, typed) => {
    onPc("2002"); changed("1001");
    if (!on) { kept.set("ozzie.church-in-use-seen.v1", "2002|"); native.pcStatus = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null }; }
    kept.set("ozzie.moved-on.v1", JSON.stringify({ line: "Moved on to Wednesday, November 25 (Recovery Night) because November 19 has passed.", at: Date.now(), service: "1500", church: "1001" }));
    const app = await launch();
    if (on) await app.waitFor("Fictional Hill Church");
    await app.go("Settings");
    const seen = kept.get("ozzie.proactive.seen.v1"), said = await typeOrganization(typed);
    await app.settle(60);
    // (What is typed stays in its box, for "Connect with these IDs".)
    expect(said()).toBe(typed);
    expect(dom.seen()).not.toMatch(/Keeping watch\s*1/u);
    await app.go("Keeping watch");
    expect(dom.seen()).not.toContain(ROLE);
    await app.go("Today");
    expect(dom.seen()).not.toContain("Recovery Night");
    // (Opened for the church in use, the page keeps the other one's as new; for none, it marks nothing.)
    if (on) expect(kept.get("ozzie.proactive.history.v1")).toContain('"unseen":true'); else expect(kept.get("ozzie.proactive.seen.v1")).toBe(seen);
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ organization: "2002", serviceTypeId: "1500", planId: "92902197" });
  }, 60_000);

  it("another church's Organization ID typed in Settings leaves its saved checks alone, and Delete saved checks is of the church signed in to (Codex review 20, #3)", async () => {
    onPc("2002"); native.pcSaved = { ...native.pcCheck as object, organization: "1001" };
    const app = await launch();
    await app.waitFor("Fictional Hill Church");
    await app.go("Settings");
    await typeOrganization("1001");
    await app.settle(60);
    expect(native.calls.filter(([c, a]) => c === "list_sunday_recordings" && a["organization"] === "1001")).toEqual([]);
    expect(buttonStarting("Delete saved checks")).toBeUndefined();
    native.pcSaved = { ...native.pcCheck as object, organization: "2002" };
    await app.go("Services");
    await app.press("Check Planning Center now");
    await app.settle(60);
    await app.go("Settings");
    await typeOrganization("1001");
    await app.press("Delete saved checks");
    await app.press("Yes, delete");
    expect(native.calls.filter(([c]) => c === "delete_sunday_recordings").map(([, a]) => a["organization"])).toEqual(["2002"]);
  }, 60_000);

  it("while disconnected, Delete saved checks is still of the church last signed in to (Codex review 20, #3)", async () => {
    onPc(); native.pcSaved = native.pcCheck;
    const app = await launch();
    await app.waitFor("Fictional Grace Church");
    await app.go("Settings");
    await app.press("Disconnect Planning Center");
    await app.settle();
    await typeOrganization("2002");
    await app.press("Delete saved checks");
    await app.press("Yes, delete");
    expect(native.calls.filter(([c]) => c === "delete_sunday_recordings").map(([, a]) => a["organization"])).toEqual(["1001"]);
  }, 60_000);

  it("a church whose number was typed before its sign-in starts with no service of the last one's (Codex review 20, #2)", async () => {
    onPc();
    const app = await launch();
    await app.waitFor("Fictional Grace Church");
    await app.go("Services");
    await app.waitFor("Live read from Planning Center");
    await app.go("Settings");
    await typeOrganization("2002");
    native.pcStatus = connected("2002");
    await app.waitFor("Fictional Hill Church");
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toEqual({ clientId: "", organization: "2002", serviceTypeId: "", planId: "" });
  }, 60_000);

  it("a number version 0.18.1 kept typed over the church in use is still only typed, and stays in its box while disconnected (Codex review 20, #2)", async () => {
    onPc(); changed("2002");
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "2002", serviceTypeId: "1500", planId: "92902197" }));
    kept.set("ozzie.church-in-use-seen.v1", "1001|");
    // What it kept of the watched plan says no church: it is the one in use's, never the one typed.
    kept.set("ozzie.watched-day.v1", JSON.stringify({ planId: "92902197", sort_date: "2026-11-22T14:00:00Z", times: [], zone: "America/Chicago", service: "Weekend Service" }));
    native.pcSaved = { ...native.pcCheck as object, organization: "2002" };
    native.pcStatus = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null };
    const app = await launch();
    await app.go("Keeping watch");
    expect(dom.seen()).not.toContain(ROLE);
    expect(native.calls.filter(([c, a]) => c === "list_sunday_recordings" && a["organization"] === "2002")).toEqual([]);
    expect(JSON.parse(kept.get("ozzie.watched-day.v1")!)).toMatchObject({ organization: "1001" });
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ organization: "1001", planId: "92902197", typed: { organization: "2002" } });
    await app.go("Settings");
    const { act } = await import("react");
    const field = all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { tagName?: string }).tagName === "INPUT" && (n as { getAttribute: (a: string) => string | null }).getAttribute("id")?.endsWith("-org"));
    await act(async () => { await tick(); });
    expect((propsOf(field) as unknown as { value: string }).value).toBe("2002");
  }, 60_000);

  // (Named only by words every church uses, with a number in it, and with a day in it: a service watched before keeps to the rules
  // for services wherever it is kept, never those for forms and groups.)
  const EVERYDAY = ["Student Worship", "Youth Night", "Kids Team", "Service 2", "Worship 1115", "Wednesday Youth", "Kids Church Sunday"];
  const service = (serviceTypeId: string, name: string) => ({ serviceTypeId, planId: `9${serviceTypeId}`, name, sort_date: null, times: [], zone: null, past: [] });
  const EVERYDAY_IN = [
    ["the services' own names kept with the plan", () => kept.set("ozzie.watched-day.v1", JSON.stringify({ planId: "92902197", serviceTypeId: "1500", organization: "1001", sort_date: null, times: [], zone: null, service: null,
      names: Object.fromEntries(EVERYDAY.map((n, i) => [String(1800 + i), n])) }))],
    ["another church's services watched", () => kept.set("ozzie.also-watched.v1", JSON.stringify({ organization: "2002", services: EVERYDAY.slice(0, 3).map((n, i) => service(String(8002 + i), n)) })), EVERYDAY.slice(0, 3)],
    ["roles", () => kept.set("ozzie.rules.v1", JSON.stringify({ sundayLeads: EVERYDAY.map((n, i) => ({ team_id: String(70 + i), lead_position: n })), checkInAfterSundaysInARow: 3, feedback: [] }))],
  ] as const;
  it.each(EVERYDAY_IN)("a name every church could use is kept in whatever kind it is: %s (Codex review 20, #1)", async (_kind, keep, names = EVERYDAY) => {
    onPc(); keep(); native.model = true;
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Live read from Planning Center");
    await app.press("Ask Ozzie");
    for (const name of names) await ask(app, `Is anyone still needed for ${name}?`);
    await ask(app, "What still needs a decision?");
    expect(native.steps.length).toBeGreaterThan(0);
    for (const name of names) expect(JSON.stringify(native.steps), name).not.toContain(name);
  }, 60_000);

  it("the name another system's service had until it was renamed never goes to an AI (Codex review 20, #1)", async () => {
    native.model = true;
    kept.set("ozzie.church-system.v1", JSON.stringify({ main: "b1", genesis: null, connection: { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship",
      address: "cedarhollow", service_id: "PLA0000nov22", service_day: "2026-11-22", service_name: "Sunday Gathering", zone: "America/Chicago", result_seen: true } }));
    const named = (service: string) => JSON.stringify(b1Capture({ labels: { ...b1Capture().labels, service } }));
    native.capture = named("Youth Night 2");
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Live read from B1 Church");
    native.capture = named("Sunday Gathering");
    await app.press("Check B1 Church now");
    await app.waitFor("Live read from B1 Church");
    await app.press("Ask Ozzie");
    await ask(app, "Is anyone still needed for Youth Night 2?");
    await ask(app, "What still needs a decision?");
    expect(native.steps.length).toBeGreaterThan(0);
    expect(JSON.stringify(native.steps)).not.toContain("Youth Night");
  }, 60_000);

  it("nor one of a change Ozzie made, before What happened is ever opened, nor of a check another took the place of (Codex review 19, #1)", async () => {
    onPc(); native.model = true; native.changesMade = [{ action: "added-unconfirmed", organization: "1001", service_type: "1500", plan: "9", team: "77", person: "6", role: "Pavilion Host", sunday: "2026-11-15" }];
    const usual = native.pcCheck;
    native.pcCheck = JSON.parse(JSON.stringify(usual).replaceAll("Greeter", ROLE)) as unknown;
    const app = await launch();
    await app.go("Services");
    await app.waitFor(ROLE);
    native.pcCheck = usual;
    await app.press("Check Planning Center now");
    await app.waitFor("Greeter");
    expect(dom.seen()).not.toContain(ROLE);
    await app.press("Ask Ozzie");
    for (const name of ["Pavilion Host", ROLE]) await ask(app, `Is anyone still needed for ${name}?`);
    await ask(app, "What still needs a decision?");
    expect(native.steps.length).toBeGreaterThan(0);
    expect(JSON.stringify(native.steps)).not.toMatch(/Pavilion|Courtyard/iu);
  }, 60_000);

  it.each([["1001", undefined, "1500", true], ["2002", "1001", "1500", false], ["2002", undefined, "1700", false], ["2002", "2002", "1700", true]] as const)(
    "\"Moved on to\" is on Today only for the church it was said of: %s in use, said of %s (Codex review 18, #2)", async (organization, church, service, shown) => {
      onPc(organization); native.pcSaved = native.pcCheck;
      kept.set("ozzie.moved-on.v1", JSON.stringify({ line: "Moved on to Wednesday, November 25 (Recovery Night) because November 19 has passed.", at: Date.now(), service, ...(church ? { church } : {}) }));
      await launch();
      if (shown) expect(dom.seen()).toContain("Recovery Night"); else expect(dom.seen()).not.toContain("Recovery Night");
    }, 60_000);

  it("Ask's list of questions is empty in the example, after it, and once saved checks are deleted (Codex review 18, #4)", async () => {
    // (Its live check takes its time: only the saved one is there to be asked about, or deleted.)
    onPc(); native.pcSaved = native.pcCheck; native.pcHold = new Promise(() => {});
    const app = await launch();
    await app.go("Services");
    await app.press("Ask Ozzie");
    const REAL = "Has Zebulon Ashvale answered?", MADE = "Has Bartholomew Pike answered?";
    await ask(app, REAL);
    expect(dom.seen()).toContain("Zebulon");
    await app.go("Settings");
    await app.press("Delete saved checks");
    await app.press("Yes, delete");
    expect(dom.seen()).not.toContain("Zebulon");
    await ask(app, REAL);
    expect(dom.seen()).toContain("Zebulon");
    await app.go("Services");
    await app.press("See a fictional example");
    await app.waitFor("Example church, not real.");
    expect(dom.seen()).not.toContain("Zebulon");
    await ask(app, MADE);
    expect(dom.seen()).toContain("Bartholomew");
    await app.press("Leave the example");
    expect(dom.seen()).not.toMatch(/Zebulon|Bartholomew/u);
  }, 60_000);

  it("a switch to another system and back leaves Planning Center's saved check openable, with nothing of it on screen or shared meanwhile (Codex review 18, #5)", async () => {
    onPc(); native.sharing = true;
    native.pcSaved = { ...native.pcCheck as object, plan_id: "9001" };
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "1500", planId: "9001" }));
    native.pcCheck = native.pcSaved;
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Live read from Planning Center");
    await app.go("Settings");
    await app.press("Switch to Breeze"); await app.press("Switch to Breeze");
    // (Breeze's own fictional example may go out, as always.)
    const sent = () => native.calls.filter(([c, a]) => (c === "share_last_check" || c === "save_shortcuts_check") && JSON.stringify(a).includes("Planning Center Services")).length;
    const before = sent();
    expect(before).toBeGreaterThan(0);
    await app.go("Services");
    await app.press("See a fictional example");
    await app.press("Leave the example");
    await app.go("Settings");
    await app.press("Switch to Planning Center"); await app.press("Switch to Planning Center");
    await app.go("Services");
    // Nothing of the check from before the switch is there by itself.
    expect(dom.seen()).not.toContain("Live read from Planning Center");
    expect(sent()).toBe(before);
    await app.press("Show the last saved check");
    expect(dom.seen()).toContain("Saved copy");
  }, 60_000);

  it("a check still being read when the church switches lands nowhere after it, and its saved copy stays (Codex review 18, #5)", async () => {
    onPc();
    const app = await launch();
    await app.go("Services");
    await app.waitFor("Live read from Planning Center");
    let land!: () => void;
    native.pcHold = new Promise(r => { land = r; });
    native.pcCheck = JSON.parse(JSON.stringify(native.pcCheck).replaceAll("Greeter", ROLE)) as unknown;
    await app.press("Check Planning Center now");
    await app.go("Settings");
    await app.press("Switch to Breeze"); await app.press("Switch to Breeze");
    const reads = native.calls.filter(([c]) => c === "check_sunday").length;
    land();
    await app.settle();
    await app.press("Not now").catch(() => undefined);
    await app.go("Settings");
    await app.press("Switch to Planning Center"); await app.press("Switch to Planning Center");
    await app.go("Services");
    expect(dom.seen()).not.toContain(ROLE);
    expect(native.calls.filter(([c]) => c === "check_sunday")).toHaveLength(reads);
    expect(native.calls.filter(([c]) => c === "delete_sunday_recordings")).toEqual([]);
    expect(kept.get("ozzie.proactive.history.v1") ?? "").not.toContain(ROLE);
  }, 60_000);

  it("a list of services asked for before another church was signed in to picks nothing for that one (Codex review 18, #5)", async () => {
    onPc(); native.pcSaved = native.pcCheck;
    kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "", planId: "" }));
    let answer!: (pick: unknown) => void;
    native.pick = new Promise(r => { answer = r; });
    const app = await launch();
    await app.press("Not now").catch(() => undefined);
    expect(native.calls.map(([c]) => c)).toContain("pick_service");
    native.pcStatus = connected("2002");
    await app.waitFor("Fictional Hill Church");
    answer(pickReply(SUNDAY_MORNING));
    await app.settle();
    expect(JSON.parse(kept.get("ozzie.settings.v1")!)).toMatchObject({ organization: "2002", planId: "" });
    expect(kept.get("ozzie.watched-day.v1") ?? "").not.toContain("Sunday Morning");
  }, 60_000);

  it("\"not checked yet\", set aside for one church, is back on Today for another (Codex review 18, #1)", async () => {
    const aside = () => Object.keys((JSON.parse(kept.get("ozzie.today.set-aside.v1") ?? "{}") as { items?: object }).items ?? {});
    onPc(); native.pcSaved = native.pcCheck;
    kept.set("ozzie.today.set-aside.v1", JSON.stringify({ version: 1, items: { "sunday-unchecked": "2126-11-25T14:00:00Z", "sunday:93000001": "2126-11-25T14:00:00Z" } }));
    const app = await launch();
    expect(aside()).toEqual(["sunday-unchecked", "sunday:93000001"]);
    native.pcStatus = connected("2002");
    await app.waitFor("Fictional Hill Church");
    expect(aside()).toEqual(["sunday:93000001"]);
  }, 60_000);
});

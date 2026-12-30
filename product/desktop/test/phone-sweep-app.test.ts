// The whole app on a phone (issue 76, docs/planning/mobile-basics.md section 4 "Phone pass"): every page in the sidebar,
// Check my setup, the AI screen, Ask and the first-run screens, with nothing that names a Mac or offers what a phone can't
// do. The same walk on a Mac keeps its own words and the features a phone hides, so the Mac is unchanged.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { fieldsSaying, fieldWords } from "./field-words.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { withFictionalOperationsOff } from "../../../core/src/fictional-operations.js";
import { defaultPlan, TEMPLATES } from "../../../core/src/harness/responsibilities.js";

const ORG = "1001";
const PHONE_UPDATES = vi.hoisted(() => ({ current: "0.17.2", automatic: false, lastCheckedMs: null, phase: "idle", available: null, problem: null, place: "not-an-app", autopilot: false, probe: false }));
const native = vi.hoisted(() => ({
  status: null as Record<string, unknown> | null, keychain: null as Record<string, unknown> | null,
  recordings: [] as { organization: string; plan_id: string; completed_at: string; path_id: string }[], saved: new Map<string, unknown>(),
  sent: [] as string[], phone: false, changesOn: false,
  /** Keeping watch's jobs as native lists them (none unless a test adds one). */
  jobs: [] as unknown[],
  /** Ozzie's own pages asked for (open_help_page), and whether the browser opens them. */
  helpPages: [] as unknown[], helpFails: false,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    native.sent.push(command);
    switch (command) {
      case "connection_status": return native.status;
      case "check_saved_connection": { native.status = native.keychain ? { ...native.keychain } : null; return native.status; }
      case "list_service_types": return { items: [{ id: "1500", name: "Weekend Service" }], more: false };
      case "list_upcoming_plans": return { items: [{ id: "92902197", title: null, series_title: null, dates: "December 6, 2026", sort_date: "2026-12-06T09:30:00Z" }], more: false };
      case "dev_defaults": return { clientId: "", organization: "", serviceTypeId: "", planId: "", autopilot: false };
      case "list_sunday_recordings": return native.recordings.filter(r => r.organization === args.organization);
      case "load_sunday_recording": { const c = native.saved.get(String(args.pathId)); if (!c) throw { recording: "not-found" }; return c; }
      case "check_sunday": return { ...withFictionalOperationsOff(nov22Capture()), plan_id: String(args.planId), completed_at: new Date().toISOString() };
      case "background_info": return { fastSchedule: false, probe: false, tickMs: 30_000 };
      // As each answers: the Mac's updater has nothing to say here; a phone's (updater_phone.rs `view`) always answers,
      // with nothing offered, so Updates is hidden on a phone by what it is, never by a null.
      case "update_status": return native.phone ? PHONE_UPDATES : null;
      // Every walk is of Ozzie on screen: on an iPhone or iPad the page starts its checks once iOS says so (on-screen-first.ts).
      case "phone_on_screen": return true;
      case "notification_permission": return "unknown";
      case "responsibility_list": return native.jobs.length ? { paused_all: false, items: native.jobs } : [];
      case "model_status": return { configured: false, route: "none", label: "No AI model set up", setup: "no-route" };
      case "managed_offer": return { open: false, reason: "closed" };
      case "planning_center_app": return true;
      case "operations_reads": return false;
      case "voice_status_check": return { status: "ready" };
      // Adding people, off unless a test turns it on.
      case "changes_status": return native.changesOn ? { organization: ORG, on: true } : new Promise(() => {});
      // Native's own check isn't there to answer, so Check my setup's rows come from what the page knows.
      case "setup_check": throw "unavailable";
      // A phone has no login item (always_on.rs): its command answers unavailable there.
      case "autostart_get": if (native.phone) throw "unavailable"; return false;
      case "open_help_page": native.helpPages.push(args.page); if (native.helpFails) throw "browser-unavailable"; return null;
      default: return new Promise(() => {});
    }
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
// Android's Back button (back-button.ts): the handler the page registers, while it listens.
const back = vi.hoisted(() => ({ handler: null as null | (() => void), registered: 0 }));
vi.mock("@tauri-apps/api/app", () => ({
  onBackButtonPress: vi.fn(async (handler: () => void) => {
    back.registered++;
    back.handler = handler;
    return { unregister: async () => { if (back.handler === handler) back.handler = null; } };
  }),
}));

const dom = installFakeDom();
// The page is on screen, as an iPhone's or iPad's waits for before it checks (on-screen-first.ts).
Object.assign(globalThis.document as object, { visibilityState: "visible" });
const kept = new Map<string, string>();
const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, String(v)); },
  removeItem: (k: string) => { kept.delete(k); }, clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
Object.assign(globalThis, { localStorage: storage });
Object.assign(globalThis.window as object, { localStorage: storage });

type El = { tagName?: string; textContent: string; childNodes: El[] } & Record<string, unknown>;
const all = (n: El): El[] => [n, ...n.childNodes.flatMap(all)];
const page = () => dom.root as unknown as El;
const tick = () => new Promise(r => setTimeout(r, 0));
const CHECKED = { state: "connected", organization: ORG, checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), source: "Planning Center /oauth/userinfo", problem: null,
  in_use: { organization: ORG, client_id: "", name: "Fictional Grace Church" }, organization_name: "Fictional Grace Church", scopes: "services", revision: 1 };
const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };

/** Mac words, and what only a Mac has: none may be on a phone's screen. */
const MAC_WORDS = new RegExp([
  "this Mac", "your Mac", "the Mac", "Mac's", "macOS", "Keychain", "while it's open", "at least every", "login item", "Spotlight", "Siri",
  "Shortcuts", "menu bar", "window", "Finder", "\\bquit", "Applications folder", "System Settings", "Ollama", "⌘", "Mail or Messages",
  "Ozzie for Mac", "Wi-Fi\\.", "[Oo]ther AI apps", "on a Mac", "list file", "read aloud", "Read it aloud", "\\bnotices?\\b",
  "iPhone photos", "Universal Clipboard", "Command-Q", "\\bDock\\b", "minimized", "fill(?:s|ing)? in To",
].join("|"), "u");
/**
 * Procedure text quotes Ozzie's own procedures word for word; on a phone a note says what their "this Mac" means (on an
 * iPhone "this iPhone": owner decision 2026-12-09, item 2).
 */
const MAC_MEANS_PHONE = "Where they say this Mac or your Mac, they mean this phone.";
const MAC_MEANS = [MAC_MEANS_PHONE, MAC_MEANS_PHONE.replace("this phone", "this iPhone")];
const PAGES = ["Today", "Services", "Church rules", "Church lists", "Keeping watch", "What happened", "Settings"] as const;
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };

/** What a person can see: hidden parts and procedure text (quoted word for word, see above) left out. */
const shown = (n: El): string => {
  const e = n as unknown as { nodeType: number; nodeValue: string | null; getAttribute?: (a: string) => string | null; childNodes: El[] };
  if (e.nodeType === 3) return e.nodeValue ?? "";
  if (e.getAttribute?.("hidden") != null) return "";
  if ((e.getAttribute?.("class") ?? "").includes("procedure-body")) return "";
  const block = e.nodeType === 1 && /^(P|LI|H\d|BUTTON|SUMMARY|DIV|SPAN|LABEL|A|OPTION|TEXT)$/i.test(String((n as { tagName?: string }).tagName));
  return e.childNodes.map(shown).join("") + (block ? " " : "");
};
/**
 * The fictional church's people: none may be in a form field's attributes, label or the text a browser takes as its
 * label (privacy review of the phone apps, M1a; test/field-words.ts).
 */
const NAMES = Object.values(nov22Capture().names);
const fieldsNaming = () => fieldsSaying(page() as never, NAMES);
const sentences = (text: string) => text.split(/(?<=[.!?:])\s+/u).map(s => s.trim()).filter(Boolean);
/**
 * A phone's own notices (docs/planning/mobile-checks-while-closed.md 2.7; Android's in slice 4, an iPhone's in slice 5):
 * Keeping watch's Telling you row, the Mac's words with "this phone" ("this iPhone" on an iPhone: owner decision
 * 2026-12-09, item 2). Allowed word for word on each phone's walk.
 */
const phoneNotices = (device: "phone" | "iPhone") => [`Telling you When something gets worse, a private notice on this ${device}:`, "notices wait until they end."];
const PHONE_NOTICES = phoneNotices("phone");
const IPHONE_NOTICES = phoneNotices("iPhone");
/**
 * Settings' section on what Ozzie runs, by the Mac's name on every phone now that each has its own notices (review
 * round 1, P6): the name itself is allowed wherever it is drawn (the section and Settings' index), nothing else by it.
 */
const RUNS_TITLE = "What Ozzie runs and notices";
/** The welcome's answer for a church on another system (issue 142): the Mac is named on purpose, in these words alone. */
const OTHERS_ANSWER = "Use Ozzie for Mac for now";
/** The sentences on screen that name a Mac (the procedure note aside, and `allowed`, said word for word). */
const macSentences = (allowed: readonly string[] = []) =>
  [...new Set(sentences(shown(page())).filter(s => MAC_WORDS.test(s.replaceAll(RUNS_TITLE, "").replaceAll(OTHERS_ANSWER, "")) && !MAC_MEANS.some(note => s.includes(note)) && !allowed.includes(s)))];
/** Something Ozzie keeps "stays on this phone", or on this iPhone (phone-words.ts STAYS_ON_PHONE). */
const STAYS = /\b(stays?|[Kk]ept)( in Ozzie)?( only)? on this (?:phone|iPhone)\b/u;
/**
 * Said only of what Ozzie holds in memory, never saved, so true on an iPhone without the backups clause: open visitor
 * cards (cards-page.tsx KEPT_TITLE), what a calendar says (calendars.ts, read into memory only) and a note's own edits
 * (sunday-page.tsx, the draft's state only). What Ozzie reads just before a change is saved in the change's record
 * (change.rs, rule 10), so first run's line about it has the clause (phone-words.test.ts).
 */
const MEMORY_ONLY = ["Kept on this phone until you discard them", "what's on your calendars stays on this phone", "What's on your calendars stays on this phone", "what's on them stays on this phone", "Your own changes stay on this phone"];
const ASKED = (device: string) => `on this ${device} (Ozzie asks your ${device} to leave`;
/** The sentences on an iPhone's screen that say something Ozzie keeps stays on this phone or iPhone, with no word on backups. */
const staysUnasked = () => [...new Set(sentences(shown(page())).filter(s => STAYS.test(s) && !s.includes(ASKED("iPhone"))
  && !MEMORY_ONLY.some(m => s.includes(m.replace("this phone", "this iPhone")))))];
/** Every sentence on screen with the iPhone's backups clause. */
const asked = () => sentences(shown(page())).filter(s => s.includes("out of backups)"));

let unmount: (() => Promise<void>) | null = null;
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // Before the fictional church's Sunday (one whose day has passed counts nowhere, issue 229), its reads two hours old, so
  // out of date as on any later day: no number on the Today tab.
  vi.setSystemTime(new Date("2026-11-20T17:05:00Z"));
  kept.clear(); native.saved.clear(); native.sent = []; native.status = null; native.helpPages = []; native.helpFails = false;
  back.handler = null; back.registered = 0; native.changesOn = false; native.jobs = [];
});
afterEach(async () => {
  await unmount?.(); unmount = null; vi.useRealTimers();
  // Back to a Mac for every other test file, whatever happened here.
  const { markPhone } = await import("../src/phone.js");
  markPhone({ classList: { add: () => {} } }, MAC);
});

function connected() {
  kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: "1500", planId: "92902197" }));
  const path = `sunday-${ORG}-92902197-1763218810000.json`;
  native.recordings = [{ organization: ORG, plan_id: "92902197", completed_at: "2026-11-15T15:00:10Z", path_id: path }];
  native.saved.set(path, { ...withFictionalOperationsOff(nov22Capture()), kind: "recording" });
  native.keychain = { ...CHECKED };
}
/**
 * A job whose last check found something, and whose notice wasn't shown (responsibility-runner.ts: sending it failed,
 * as it does on a phone before its notices are allowed): Today has its card, saying so (review round 1, P1).
 */
function unshownJobNotice() {
  const now = new Date().toISOString();
  const id = "00000000-0000-4000-8000-000000000071";
  const plan = defaultPlan("follow-ups-without-owner", now, "America/Chicago");
  native.jobs = [{ ...plan, id, title: TEMPLATES["follow-ups-without-owner"].title, skill_id: TEMPLATES["follow-ups-without-owner"].skill_id,
    status: "active", created_at: now, confirmed_at: now, runs: [], open_run: null }];
  kept.set("ozzie.responsibilities.noticed.v1", JSON.stringify({ version: 1, items: [{ id: "noticed-71", responsibility_id: id,
    template: "follow-ups-without-owner", at: now, kind: "found", trigger: "scheduled", looks: 1, findings: { follow_ups: 1 }, notice: "unavailable" }] }));
}
function firstRun() {
  native.recordings = []; native.keychain = null;
}

async function start(nav: { userAgent: string; maxTouchPoints: number }, size?: { width: number; height: number }) {
  const { markPhone } = await import("../src/phone.js");
  native.phone = markPhone({ classList: { add: () => {} } }, nav, size);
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
  const classed = (n: El, c: string) => String((n as unknown as { getAttribute?: (a: string) => string | null }).getAttribute?.("class") ?? "").split(/\s+/u).includes(c);
  const linkIn = (label: string, where: (a: El) => boolean) => all(page()).find(n => n.tagName === "A" && n.textContent.startsWith(label) && where(n));
  /**
   * The way to a page: the Mac's sidebar; on a phone its tabs (Today, Services, Visitor cards, More) or, on More, More's
   * list (owner decision 2026-12-09, phone-native design 1 and 5).
   */
  const link = (label: string) => linkIn(label, n => all(page()).some(a => a.tagName === "ASIDE" && classed(a, "side") && all(a).includes(n)))
    ?? linkIn(label, n => classed(n, "phone-tab") || classed(n, "phone-list-row"));
  const follow = async (a: El) => {
    const props = a[Object.keys(a).find(k => k.startsWith("__reactProps$"))!] as { onClick: (e: unknown) => void };
    await act(async () => { props.onClick({ preventDefault() {} }); await tick(); });
    await settle();
  };
  /** Goes to a page as a person would: by the sidebar, or a phone's tab, or More's tab and then its row. */
  const go = async (label: string) => {
    let a = link(label);
    if (!a && native.phone) { const more = linkIn("More", n => classed(n, "phone-tab")); expect(more, "a phone's More tab").toBeDefined(); await follow(more!); a = link(label); }
    expect(a, `the way to ${label}`).toBeDefined();
    await follow(a!);
  };
  const button = (label: string) => all(page()).find(n => n.tagName === "BUTTON" && n.textContent.trim().startsWith(label));
  const press = async (label: string) => {
    const b = button(label);
    expect(b, `a button "${label}"`).toBeDefined();
    await act(async () => { dom.press(b as never); await tick(); });
    await settle();
  };
  const mic = () => all(page()).find(n => n.tagName === "BUTTON" && (n as unknown as { getAttribute(a: string): string | null }).getAttribute("aria-label") === "Speak your question");
  const byId = (id: string) => all(page()).find(n => (n as unknown as { getAttribute?: (a: string) => string | null }).getAttribute?.("id") === id);
  const props = (n: unknown) => (n as Record<string, Record<string, (e: unknown) => void>>)[Object.keys(n as object).find(k => k.startsWith("__reactProps$"))!]!;
  const type = async (id: string, value: string) => { await act(async () => { props(byId(id)).onChange!({ target: { value } }); await tick(); }); await settle(3); };
  /** Asks Ask a question as typed and sent. */
  const ask = async (q: string) => {
    await type("ask-input", q);
    const form = all(page()).find(n => n.tagName === "FORM" && all(n).some(c => (c as unknown as { getAttribute?: (a: string) => string | null }).getAttribute?.("id") === "ask-input"));
    await act(async () => { props(form).onSubmit!({ preventDefault() {} }); await tick(); });
    await settle();
  };
  /** One press of Android's Back, as the page hears it (none while it doesn't listen). */
  const pressBack = async () => { const h = back.handler; expect(h, "the page listening for Back").not.toBeNull(); await act(async () => { h!(); await tick(); }); await settle(); };
  /** Two presses of Back with no draw between them. */
  const pressBackTwice = async () => { const h = back.handler; expect(h, "the page listening for Back").not.toBeNull(); await act(async () => { h!(); h!(); await tick(); }); await settle(); };
  const heading = () => all(page()).find(n => n.tagName === "H1")?.textContent ?? "";
  /** Opens Ask: from the Mac's sidebar on any page; on a phone from Today's top bar, where it is (phone-shell.tsx). */
  const openAsk = async () => { if (native.phone && heading() !== "Today") await go("Today"); await press("Ask Ozzie"); };
  return { link, go, openAsk, button, press, mic, type, ask, pressBack, pressBackTwice, heading, settle };
}

describe("on a phone, the whole app", () => {
  it("visits every page, Check my setup, Settings' AI and Ask, and none names a Mac or offers what a phone can't do, AI included", async () => {
    connected();
    const app = await start(PIXEL);
    const seen: Record<string, string[]> = {};
    const headings: string[] = [];
    // Android reads visitor cards (docs/planning/mobile-cards.md, slice 4): its page is walked too.
    for (const label of [...PAGES, "Visitor cards"]) {
      // Every page is there: a page that went missing fails here (go: its tab, or More's row) rather than passing unseen.
      await app.go(label);
      // And each drew its own heading, so a page that didn't change can't pass as seen.
      expect(app.heading(), `${label}'s heading`).not.toBe("");
      expect(headings, `${label}'s heading`).not.toContain(app.heading());
      headings.push(app.heading());
      seen[label] = macSentences(PHONE_NOTICES);
      expect(fieldsNaming(), `${label}'s fields`).toEqual([]);
      // Android's "stays on this phone" sentences are as they were: no word on backups (owner decision 2026-12-04).
      expect(asked(), `${label}'s backups clause`).toEqual([]);
    }
    // Android's notices are said on Keeping watch, so the sentences allowed above were seen, not merely allowed.
    await app.go("Keeping watch");
    for (const line of PHONE_NOTICES) expect(sentences(shown(page()))).toContain(line);
    // A finding's own form ("This isn't right", with a note box), opened on a page that names people: no field names
    // anyone there either.
    await app.go("Services");
    expect(NAMES.some(n => shown(page()).includes(n)), "the page names someone").toBe(true);
    await app.press("This isn't right");
    expect(fieldWords(page() as never).some(f => f.words.includes("What should Ozzie have seen? (optional)")), "the note box").toBe(true);
    expect(fieldsNaming()).toEqual([]);
    // Visitor cards in the phone's words: take or choose the photos, and a chosen photo is never changed or deleted.
    await app.go("Visitor cards");
    expect(app.heading()).toBe("Read visitor cards");
    expect(app.button("Take or choose card photos")).toBeDefined();
    expect(shown(page())).toContain("Ozzie only reads the photos you choose and never changes or deletes them. They stay as they were, in your photos and any backups.");
    expect(shown(page())).toContain("Kept on this phone until you discard them");
    // Android's reader reads handwriting poorly, and says so (owner decision 2026-12-05).
    expect(shown(page())).toContain("Every field still needs a person to check it. This phone reads printed writing best; you may need to type handwritten cards.");
    expect(app.button("Choose card photos")).toBeUndefined();
    await app.go("Settings");
    // Looking up the names on the cards is said where People is allowed, as on the Mac.
    expect(shown(page())).toContain("While you check cards on the Visitor cards page, Ozzie looks up the name on each card in Planning Center People");
    // The phone's own words, so a walk that saw nothing can't pass.
    expect(shown(page())).toContain("How Ozzie is set up on this phone");
    expect(shown(page())).toContain("Ozzie reads stay on this phone.");
    expect(shown(page())).toContain("The connection is kept safely on this phone.");
    expect(shown(page())).toContain("It stays on this phone, and Ozzie never sends it to an AI.");
    expect(shown(page())).toContain("These saved checks include volunteers' names and stay only on this phone.");
    expect(asked()).toEqual([]);
    expect(shown(page())).toContain("Which church and service Ozzie reads, what it runs, how it tells you things, and what it keeps here.");
    // Nothing a phone can't do is offered in Settings.
    for (const gone of ["Other AI apps", "Siri", "Updates", "A notice on your phone", "Apple Calendar", "Switch to", "Also read Genesis"]) {
      expect(shown(page()), gone).not.toContain(gone);
    }
    await app.press("Check my setup");
    expect(shown(page())).toContain("Checked at");
    seen["Check my setup"] = macSentences();
    expect(shown(page())).not.toContain("Starting with this");
    expect(shown(page())).toContain("AI can't be set up on this phone yet. Everything else in Ozzie works without it.");
    expect(shown(page())).not.toMatch(/\bNotices\b/u);
    await app.go("Settings");
    // No way to turn AI on from a phone yet (Ozzie's AI connects with the Mac's /usr/bin/open; a key needs the Mac's key
    // window): Settings says so, and nothing anywhere offers a choice or a card.
    expect(shown(page())).toContain("AI can't be set up on this phone yet. Everything else in Ozzie works without it.");
    seen["Settings' AI"] = macSentences();
    for (const offer of ["Choose how Ozzie uses AI", "Get Ozzie's AI", "Ozzie's AI", "your church's own AI", "No AI for now"]) {
      expect(shown(page()), offer).not.toContain(offer);
    }
    expect(all(page()).some(n => String((n as unknown as { getAttribute?: (a: string) => string | null }).getAttribute?.("class") ?? "").includes("ai-card"))).toBe(false);
    // The sidebar's AI line and its Change aren't there either.
    expect(all(page()).some(n => n.tagName === "BUTTON" && n.textContent.trim() === "Change")).toBe(false);
    await app.openAsk();
    expect(shown(page())).toContain("AI can't be set up on this phone yet, so Ozzie sends nothing you ask here to an AI.");
    await app.press("What can you do?");
    // Only what Ozzie does without AI: no look at who could help, visitor cards on this phone, and a request it takes on.
    expect(shown(page())).toContain("Prepare a note for you to read, copy and send yourself.");
    expect(shown(page())).toContain("Read visitor cards on this phone, on the Visitor cards page.");
    expect(shown(page())).not.toContain("Show who on a team could help");
    expect(shown(page())).toContain("You could say “Keep an eye on the service”.");
    expect(shown(page())).not.toContain("Choose how Ozzie uses AI");
    seen.Ask = macSentences();
    // A kids-team question is answered here with no AI (harness-bridge.ts askOzzie), and says so in the phone's words.
    await app.ask("Is the nursery covered?");
    expect(shown(page())).toContain("Answered on this phone without the AI. Nothing was sent.");
    await app.press("See how this works");
    expect(shown(page())).toContain("Ozzie answered this on this phone from its last check, without asking the AI.");
    seen["Ask, a kids-team question"] = macSentences();
    // No microphone on a phone: listening is the Mac's own helper (local_tools.rs, helpers/listen.swift).
    expect(app.mic()).toBeUndefined();
    expect(native.sent).not.toContain("voice_status_check");
    expect(seen).toEqual(Object.fromEntries(Object.keys(seen).map(k => [k, []])));
  }, 120_000);

  it("Find offers only the Settings sections a phone shows, and Ask only for what it does without AI", async () => {
    connected();
    const app = await start(PIXEL);
    await app.press("Find");
    const options = () => all(page()).filter(n => (n as unknown as { getAttribute?: (a: string) => string | null }).getAttribute?.("role") === "option").map(n => shown(n).trim());
    const find = async (words: string) => { await app.type("find-input", words); return options(); };
    // Sections a phone never shows aren't offered (connection-page.tsx `settingsSections`); what Ozzie runs has the Mac's
    // name, notices and all, now that every phone has its own (review round 1, P6).
    expect((await find("Spotlight")).some(o => o.startsWith("Other AI apps, Spotlight and Shortcuts"))).toBe(false);
    expect((await find("Updates")).some(o => o.startsWith("Updates"))).toBe(false);
    expect((await find("church systems")).some(o => o.startsWith("Other church systems"))).toBe(false);
    const runs = await find("What Ozzie runs");
    expect(runs.some(o => o.startsWith("What Ozzie runs and notices"))).toBe(true);
    // The phone's own privacy policy row is offered, by its title and its search words (find-items.ts SETTINGS_WORDS).
    expect((await find("Privacy")).some(o => o.startsWith("Privacy policy"))).toBe(true);
    expect((await find("what Ozzie keeps")).some(o => o.startsWith("Privacy policy"))).toBe(true);
    // What Ask does without AI keeps its row, saying so; a question that needs AI has none, since AI can't be set up here.
    for (const words of ["Is the nursery covered?", "What can you do?", "Keep an eye on the service"]) {
      const row = (await find(words)).find(o => o.startsWith("Ask Ozzie:"));
      expect(row, words).toContain("Ask can do this without AI. Ozzie sends nothing you type here to an AI.");
    }
    expect((await find("Who could cover the greeter role?")).some(o => o.startsWith("Ask Ozzie:"))).toBe(false);
    // Re-review L2: visitor cards are only pointed to (the Mac's page), so they get no row saying Ask does them.
    expect((await find("Read the visitor cards")).some(o => o.startsWith("Ask Ozzie:") && o.includes("without AI"))).toBe(false);
    expect(macSentences()).toEqual([]);
  }, 120_000);

  it("Android's Back closes what is open, then goes back a page, and on Today leaves Ozzie to Android", async () => {
    connected();
    const app = await start(PIXEL);
    // On Today with nothing open the page doesn't listen, so Android's own Back happens (back-button.ts).
    expect(back.handler).toBeNull();
    const today = app.heading();
    // Ask is on Today's top bar (phone-shell.tsx): Back closes it, and the page is still Today.
    await app.openAsk();
    expect(shown(page())).toContain("Your question");
    await app.pressBack();
    expect(shown(page())).not.toContain("Your question");
    expect(app.heading()).toBe(today);
    expect(back.handler).toBeNull();
    // Church rules is under More (owner decision 2026-12-09): going there shows More, then the page.
    await app.go("Services");
    const services = app.heading();
    await app.go("Church rules");
    await app.pressBack();
    expect(app.heading()).toBe("More");
    await app.pressBack();
    expect(app.heading()).toBe(services);
    await app.pressBack();
    expect(app.heading()).toBe(today);
    // Re-review M1: on Today, Back leaves Ozzie, whatever came before; the page has stopped listening.
    expect(back.handler).toBeNull();
    await app.go("Services");
    await app.go("Settings");
    await app.pressBack();
    expect(app.heading()).toBe("More");
    await app.go("Church rules");
    // Re-review L4: two quick presses before the page is drawn again go back two pages (Church rules, then More), and
    // lose none: Settings, left by Back above, isn't one of them.
    await app.pressBackTwice();
    expect(app.heading()).toBe(services);
    await app.pressBack();
    expect(app.heading()).toBe(today);
    expect(back.handler).toBeNull();
  }, 120_000);

  it("setup at launch on a phone never set up is its welcome alone, with no tabs under it, and Back leaves Ozzie from it", async () => {
    firstRun();
    await start(PIXEL);
    // A phone's first run is its welcome (owner decisions 2026-12-09, getting started 1), with its own button to the example.
    expect(shown(page())).toContain("Look around an example church");
    // Only the welcome: no tabs under it (review of bfa50888, S3), so no page is open under it either.
    expect(all(page()).some(n => n.tagName === "NAV" && String((n as unknown as { getAttribute(a: string): string | null }).getAttribute("class")).includes("phone-tabs"))).toBe(false);
    // Setup at launch is where Ozzie starts, with no page under it: Android's own Back leaves from it.
    expect(back.handler).toBeNull();
  }, 120_000);

  it("Back closes setup opened over a page, and that page is there again; setup at launch leaves Ozzie, as Today does", async () => {
    // A phone set up before, whose sign-in has ended: setup at launch is Connect Planning Center again, with the tabs
    // (a phone never set up has none under its welcome; the test above).
    connected();
    native.keychain = { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: null };
    const app = await start(PIXEL);
    const again = "Connect Planning Center again";
    expect(shown(page())).toContain(again);
    // Setup at launch is where Ozzie starts, with no page under it: Android's own Back leaves from it.
    expect(back.handler).toBeNull();
    await app.go("Services");
    const services = app.heading();
    expect(shown(page())).not.toContain(again);
    // Re-review L5: setup opened again over a page (on a phone More's, whose list has Setting up: owner decision
    // 2026-12-09); Back closes it, and that page is there, not the page before it.
    await app.go("Setting up");
    expect(shown(page())).toContain(again);
    await app.pressBack();
    expect(shown(page())).not.toContain(again);
    expect(app.heading()).toBe("More");
    await app.pressBack();
    expect(app.heading()).toBe(services);
    await app.pressBack();
    expect(back.handler).toBeNull();
  }, 120_000);

  it("setup that opens again after the example is left is over a page, so Back closes it", async () => {
    firstRun();
    const app = await start(PIXEL);
    const choose = "Look around an example church";
    expect(shown(page())).toContain(choose);
    expect(back.handler).toBeNull();
    await app.press(choose);
    expect(shown(page())).toContain("Example church, not real.");
    const under = app.heading();
    // Leaving the example with nothing chosen opens setup again (App leaveExample), no longer where Ozzie started.
    await app.press("Leave the example");
    expect(shown(page())).toContain(choose);
    await app.pressBack();
    // Back closed setup itself: the page under it is there again, not another page Back went to.
    expect(shown(page())).not.toContain(choose);
    expect(app.heading()).toBe(under);
  }, 120_000);

  it("first run offers Planning Center only, and its screens name no Mac", async () => {
    firstRun();
    const app = await start(PIXEL);
    // No "What does your church use?" on a phone (owner decisions 2026-12-09, getting started 1): its welcome, whose one
    // way on is Planning Center.
    expect(shown(page())).not.toContain("What does your church use?");
    expect(shown(page())).toContain("Look around an example church");
    const screens: Record<string, string[]> = { welcome: macSentences() };
    // No other system is offered: the one button naming them says to use Ozzie for Mac (issue 142).
    expect(all(page()).filter(n => n.tagName === "BUTTON" && /B1|Breeze|Genesis/u.test(n.textContent)).map(n => n.textContent)).toEqual(["B1 Church, Breeze or Genesis? Use Ozzie for Mac for now"]);
    await app.press("Connect Planning Center");
    screens.connect = macSentences();
    expect(shown(page())).toContain("Ozzie reads your Planning Center");
    expect(screens).toEqual({ welcome: [], connect: [] });
  }, 120_000);
});

describe("on an iPhone, which reads visitor cards too (slice 5)", () => {
  it("visits every page, Visitor cards included, in the phone's words and the iPhone's own, and Ask points to this iPhone's page", async () => {
    connected();
    const app = await start(IPHONE);
    const seen: Record<string, string[]> = {};
    const unasked: Record<string, string[]> = {};
    const headings: string[] = [];
    for (const label of [...PAGES, "Visitor cards"]) {
      await app.go(label);
      expect(app.heading(), `${label}'s heading`).not.toBe("");
      expect(headings, `${label}'s heading`).not.toContain(app.heading());
      headings.push(app.heading());
      seen[label] = macSentences(IPHONE_NOTICES);
      expect(fieldsNaming(), `${label}'s fields`).toEqual([]);
      // Owner decision 2026-12-04: every iPhone sentence that says something Ozzie keeps stays on this phone says that
      // Ozzie asks the iPhone to leave it out of backups (phone-words.ts staysOnPhone), unless it is held in memory only.
      unasked[label] = staysUnasked();
    }
    expect(seen).toEqual(Object.fromEntries([...PAGES, "Visitor cards"].map(label => [label, []])));
    expect(unasked).toEqual(Object.fromEntries([...PAGES, "Visitor cards"].map(label => [label, []])));
    // The walk saw the clause: the sidebar's line on every page, and Settings' own.
    expect(shown(page())).toContain("The names Ozzie reads stay on this iPhone (Ozzie asks your iPhone to leave them out of backups).");
    // An iPhone's notices are said on Keeping watch (slice 5), so the sentences allowed above were seen, not merely allowed.
    await app.go("Keeping watch");
    for (const line of IPHONE_NOTICES) expect(sentences(shown(page()))).toContain(line);
    // Visitor cards in the phone's words, with an iPhone's own way out: the app switcher, never Android's recent apps.
    await app.go("Visitor cards");
    expect(app.heading()).toBe("Read visitor cards");
    expect(app.button("Take or choose card photos")).toBeDefined();
    expect(app.button("Choose card photos")).toBeUndefined();
    expect(shown(page())).toContain("Ozzie only reads the photos you choose and never changes or deletes them. They stay as they were, in your photos and any backups.");
    expect(shown(page())).toContain("Kept on this iPhone until you discard them");
    expect(shown(page())).not.toMatch(/Android|recent apps/u);
    // Apple Vision reads handwriting, so the iPhone says nothing of Android's limit (owner decision 2026-12-05).
    expect(shown(page())).toContain("Every field still needs a person to check it.");
    expect(shown(page())).not.toContain("handwritten");
    // Read more (the church is connected with Services only): its offer says the card-name lookup, as Android's does.
    await app.go("Services");
    expect(shown(page())).toContain("Let Ozzie read more in Planning Center");
    expect(shown(page())).toContain("With People, Ozzie also looks up the names on visitor cards.");
    await app.go("Settings");
    expect(shown(page())).toContain("While you check cards on the Visitor cards page, Ozzie looks up the name on each card in Planning Center People");
    // Settings' own: the name for notes, and the saved checks, whose "only" goes (owner decision 2026-12-04).
    expect(shown(page())).toContain("It stays on this iPhone (Ozzie asks your iPhone to leave it out of backups), and Ozzie never sends it to an AI.");
    expect(shown(page())).toContain("These saved checks include volunteers' names and stay on this iPhone (Ozzie asks your iPhone to leave them out of backups).");
    expect(staysUnasked()).toEqual([]);
    await app.openAsk();
    await app.press("What can you do?");
    expect(shown(page())).toContain("Read visitor cards on this iPhone, on the Visitor cards page.");
    await app.ask("Read the visitor cards");
    expect(shown(page())).toContain("Visitor cards are read on this iPhone, on the Visitor cards page: take or choose the photos there");
    expect(app.button("Open Visitor cards")).toBeDefined();
  }, 120_000);
});

describe("each phone is called what it is: an iPad \"this iPad\", an iPhone \"this iPhone\" (owner decision 2026-12-09), an Android phone \"this phone\" (review of 2026-12-04, M2)", () => {
  const IPAD = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 5 };
  /** Every place a person can see, as this walk reaches them: each page, Check my setup, Ask and its answers. */
  async function walk(nav: typeof IPAD, wrong: (sentence: string) => boolean, size?: { width: number; height: number }) {
    const found: Record<string, string[]> = {};
    const look = (label: string) => { found[label] = [...new Set(sentences(shown(page())).filter(wrong))]; };
    connected();
    const app = await start(nav, size);
    for (const label of [...PAGES, "Visitor cards"]) { await app.go(label); look(label); if (label === "Keeping watch") seenOnKeepingWatch = sentences(shown(page())); }
    await app.go("Settings");
    await app.press("Check my setup"); look("Check my setup");
    await app.openAsk(); look("Ask");
    await app.press("What can you do?"); look("Ask, what can you do");
    await app.ask("Is the nursery covered?"); look("Ask, a kids-team question");
    await app.press("See how this works"); look("Ask, see how this works");
    await app.ask("Read the visitor cards"); look("Ask, visitor cards");
    await unmount?.(); unmount = null;
    vi.resetModules(); kept.clear(); native.status = null; firstRun();
    const first = await start(nav, size);
    // A phone's welcome holds the three first screens at once, the promises step among them (getting started 1).
    look("First run");
    await first.press("Read all of Ozzie's promises"); look("First run, every promise and read");
    await first.press("Back to setup");
    await first.press("Connect Planning Center"); look("First run, Ozzie reads your Planning Center");
    return found;
  }
  const none = (found: Record<string, string[]>) => Object.fromEntries(Object.keys(found).map(k => [k, []]));
  /** Keeping watch's sentences, as the last walk saw them. */
  let seenOnKeepingWatch: string[] = [];

  /** An iPad's saved data, said as on an iPhone: "stays on this iPad" has its backups clause (but the memory-only). */
  const STAYS_IPAD = /\b(stays?|[Kk]ept)( in Ozzie)?( only)? on this iPad\b/u;
  const unaskedOnIPad = (s: string) => STAYS_IPAD.test(s) && !s.includes("on this iPad (Ozzie asks your iPad to leave")
    && !MEMORY_ONLY.some(m => s.includes(m.replace("this phone", "this iPad")));

  it("an iPad says this iPad and your iPad, never this phone, your phone or the phone, nor an iPhone, and keeps the backups clause", async () => {
    const found = await walk(IPAD, s => /\b(?:[Tt]his|[Yy]our|[Tt]he) phone\b|\biPhone\b/u.test(s) || unaskedOnIPad(s));
    expect(found).toEqual(none(found));
    // Its notices too (slice 5): Keeping watch's Telling you row says this iPad.
    expect(seenOnKeepingWatch).toContain("Telling you When something gets worse, a private notice on this iPad:");
  }, 180_000);

  it("an iPhone says this iPhone and your iPhone, never this phone, your phone or the phone, nor an iPad (owner decision 2026-12-09, item 2)", async () => {
    const found = await walk(IPHONE, s => /\b(?:[Tt]his|[Yy]our|[Tt]he) phone\b|\biPad\b/u.test(s));
    expect(found).toEqual(none(found));
    // Its notices too: Keeping watch's Telling you row says this iPhone.
    expect(seenOnKeepingWatch).toContain("Telling you When something gets worse, a private notice on this iPhone:");
  }, 180_000);

  it("an Android tablet says this tablet and your tablet, never this phone, your phone or the phone, nor one of Apple's (owner decision 2026-12-23)", async () => {
    const found = await walk(PIXEL, s => /\b(?:[Tt]his|[Yy]our|[Tt]he) phone\b|\biPhone\b|\biPad\b|leave (?:it|them) out of backups/u.test(s), { width: 800, height: 1280 });
    expect(found).toEqual(none(found));
    expect(seenOnKeepingWatch).toContain("Telling you When something gets worse, a private notice on this tablet:");
  }, 180_000);
});

describe("a job's notice that wasn't shown says which device didn't show it, and a job tells you on a phone as on a Mac (review round 1, P1 and P6)", () => {
  const IPAD = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 5 };
  const tells = (device: string) => `Tells you Only when something needs a decision. A private notice on this ${device} with no names or details; quiet hours hold it until they end.`;
  for (const [device, nav, said, where] of [["an Android phone", PIXEL, "This phone didn't show the notice", "phone"], ["an iPhone", IPHONE, "This iPhone didn't show the notice", "iPhone"],
    ["an iPad", IPAD, "This iPad didn't show the notice", "iPad"], ["a Mac", MAC, "The Mac didn't show the notice", "Mac"]] as const) {
    it(`on ${device}: "${said}"`, async () => {
      connected();
      unshownJobNotice();
      const app = await start(nav);
      // Keeping watch lists the job (its card, so a walk that saw nothing can't pass), then Today, drawn again with it.
      await app.go("Keeping watch");
      expect(shown(page())).toContain("Follow-ups without an owner");
      expect(shown(page())).toContain(tells(where));
      if (nav !== MAC) expect(shown(page())).not.toMatch(/\b[Tt](?:his|he) Mac\b|\bMac's\b/u);
      await app.go("Today");
      expect(shown(page())).toContain(said);
      if (nav !== MAC) expect(shown(page())).not.toMatch(/\b[Tt](?:his|he) Mac\b|\bMac's\b/u);
      for (const other of ["This phone didn't show the notice", "This iPhone didn't show the notice", "This iPad didn't show the notice", "The Mac didn't show the notice"].filter(o => o !== said)) {
        expect(shown(page())).not.toContain(other);
      }
    }, 60_000);
  }
});

describe("on a phone, Settings' privacy policy row", () => {
  it("opens only Ozzie's fixed privacy page in the browser, and says the address when the browser didn't open; a Mac has none", async () => {
    connected();
    const app = await start(IPHONE);
    await app.go("Settings");
    expect(shown(page())).toContain("Privacy policy");
    expect(shown(page())).toContain("What Ozzie keeps on this iPhone, what it sends, and where. It opens in your browser.");
    await app.press("Read the privacy policy");
    expect(native.helpPages).toEqual(["ozzie-privacy"]);
    expect(shown(page())).not.toContain("Your browser didn't open.");
    native.helpFails = true;
    await app.press("Read the privacy policy");
    expect(native.helpPages).toEqual(["ozzie-privacy", "ozzie-privacy"]);
    expect(shown(page())).toContain("Your browser didn't open. Go to ozzie.church/privacy in your browser.");
    // Pressing again clears the sentence before trying, and a browser that opens leaves none.
    native.helpFails = false;
    await app.press("Read the privacy policy");
    expect(native.helpPages).toEqual(["ozzie-privacy", "ozzie-privacy", "ozzie-privacy"]);
    expect(shown(page())).not.toContain("Your browser didn't open.");
    await unmount?.(); unmount = null;
    connected();
    const mac = await start(MAC);
    await mac.go("Settings");
    expect(mac.button("Read the privacy policy")).toBeUndefined();
  }, 120_000);
});

describe("on a Mac, the same walk is unchanged", () => {
  it("keeps Visitor cards, the Mac's own words and what only a Mac does", async () => {
    connected();
    const app = await start(MAC);
    for (const label of [...PAGES, "Visitor cards"]) expect(app.link(label), `the sidebar's ${label}`).toBeDefined();
    await app.go("Today");
    expect(shown(page())).toContain("The names Ozzie reads stay on this Mac.");
    await app.go("Settings");
    for (const kept of ["How Ozzie is set up on this Mac", "Other AI apps", "A notice on your phone"]) expect(shown(page()), kept).toContain(kept);
    // Word for word, as the Mac has always said them (review of the phone pass, L4).
    expect(shown(page())).toContain("The connection is kept safely on this Mac.");
    expect(shown(page())).toContain("Which church and service Ozzie reads, how it uses AI and tells you things, and what it keeps here.");
    expect(shown(page())).not.toContain("AI can't be set up on this phone yet");
    // The AI choice is still there on a Mac: the sidebar's Change opens its three cards.
    await app.press("Change");
    for (const card of ["Ozzie's AI", "Free: your church's own AI", "No AI for now"]) expect(shown(page()), card).toContain(card);
    expect(all(page()).some(n => String((n as unknown as { getAttribute?: (a: string) => string | null }).getAttribute?.("class") ?? "").includes("ai-card"))).toBe(true);
    await app.go("Settings");
    await app.press("Check my setup");
    expect(shown(page())).toContain("Checked at");
    expect(shown(page())).toContain("Starting with this Mac");
    expect(shown(page())).toMatch(/\bNotices\b/u);
    await app.openAsk();
    expect(app.mic()).toBeDefined();
    expect(native.sent).toContain("voice_status_check");
  }, 120_000);

  it("Find still offers every Settings section, and nothing listens for a Back button", async () => {
    connected();
    const app = await start(MAC);
    await app.press("Find");
    await app.type("find-input", "Spotlight");
    expect(shown(page())).toContain("Other AI apps, Spotlight and Shortcuts");
    await app.type("find-input", "What Ozzie runs");
    expect(shown(page())).toContain("What Ozzie runs and notices");
    // A Mac has no privacy policy row in Settings, so Find doesn't offer one (connection-page.tsx NOT_ON_MAC).
    await app.type("find-input", "Privacy policy");
    expect(shown(page())).toContain("Nothing in Ozzie matches “Privacy policy”.");
    expect(back.registered).toBe(0);
  }, 120_000);

  it("with adding people on, the sidebar and Settings say their on forms word for word, and a phone its own", async () => {
    // Rendered, as App draws them (planning-center-changes.ts SIDEBAR_ON and SETTINGS_BANNER_ON; review of the phone pass, L4).
    for (const [nav, names, kept] of [[MAC, "Names Ozzie reads stay on this Mac.", "The connection stays on this Mac, in its Keychain."],
      [PIXEL, "Names Ozzie reads stay on this phone.", "The connection stays on this phone, in its own secure storage."]] as const) {
      connected();
      native.changesOn = true;
      const app = await start(nav);
      expect(shown(page())).toContain(`Reads Planning Center; changes it only when you confirm. ${names}`);
      await app.go("Settings");
      expect(shown(page())).toContain(kept);
      await unmount?.(); unmount = null;
    }
  }, 120_000);

  it("first run still offers all four systems", async () => {
    firstRun();
    const app = await start(MAC);
    for (const system of ["Planning Center", "B1 Church", "Breeze", "Genesis"]) expect(app.button(system), system).toBeDefined();
    expect(shown(page())).toContain("The example church uses Planning Center. B1 Church, Breeze and Genesis each show their own example church on their next screen.");
  }, 120_000);
});

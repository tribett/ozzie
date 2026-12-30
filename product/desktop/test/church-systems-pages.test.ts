// A church on B1 Church or Breeze (onboarding decision 21; docs/design/church-systems-design.md): "What does your church
// use?", each system's connect screen with what Ozzie reads, what it can't see there and the one host it contacts, every
// key check's outcome in its own words, the time zone question, the service step, the service's page in the system's own
// words, and Settings. Rendered without native code: the native calls are stand-ins. Fictional data only.
import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
import { installFakeDom } from "./fake-dom.js";
import { inZone } from "./zone.js";
import {
  addressLabel, churchSystemStore, CONNECT, connectProblem, HOST_SENTENCE, keyGoesTo, readChurchSystem, readProblemText, SystemWordsContext, systemWords,
  type ChurchSystemState, type Connected, type ServiceChoice, type SystemConnection,
} from "../src/church-system.js";
import { CHOOSE, ChooseSystem, choiceLine, clockWords, nextOf, pickService, sameService, seriesBesideTyped, unclearAt, unclearDay, waitingForNext, watchedClock, type WatchedService, SystemConnect, SystemService, systemCounts, systemFirstRunAt, soonest, TimeZoneQuestion, type SystemResultView } from "../src/system-setup.js";
import { OtherSystems, SystemFactsList, SystemSettings, switchForgets } from "../src/system-settings.js";
import { formatAt, NOT_CHOSEN, validChoices, validConnected } from "../src/church-system.js";
import { helpFor } from "../src/ask-panel.js";
import { HELP } from "../src/harness-words.js";
import { startIn } from "../src/system-setup.js";
import { refusalLine } from "../src/system-pages.js";
import { ofConnection, readSystem } from "../src/system-church.js";
import { SundayPage, Why } from "../src/sunday-page.js";
import { canRemind, reminderDraft } from "../../../core/src/reminder-draft.js";
import { buildSystemBrief } from "../../../core/src/church-systems/brief.js";
import { cannotSee, howToConnect } from "../../../core/src/church-systems/facts.js";
import { applyDecisions } from "../../../core/src/sunday-decisions.js";
import { sundayShownCount } from "../../../core/src/sunday-brief.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { B1_READS, b1Capture, b1NobodyClearCapture, b1NoGroupCapture, breezeCapture, breezeUntimedCapture, factsCapture, NOW, readsOf } from "../../../core/test/church-systems/fixtures.js";
import { systemPromises } from "../src/system-setup.js";
import { decisionLines } from "../src/today-groups.js";
import { dayWords } from "../src/day-words.js";

const dom = installFakeDom();
const text = (html: string) => html.replace(/<[^>]+>/gu, " ").replace(/&#x27;/gu, "'").replace(/&amp;/gu, "&").replace(/&quot;/gu, "\"").replace(/&gt;/gu, ">").replace(/\s+/gu, " ");
const tick = () => new Promise(r => setTimeout(r, 0));
const none = () => {};
const B1: SystemConnection = { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship", address: "cedarhollow", service_id: "PLA0000nov22",
  service_day: "2026-11-22", service_name: "Sunday Gathering", zone: "America/Chicago", result_seen: true };
const BREEZE: SystemConnection = { system: "breeze", church_id: "juniperstreet", church_name: "Juniper Street Church", address: "juniperstreet", service_id: "88120031",
  service_day: "2026-11-22", service_name: null, zone: null, result_seen: true };
const all = (n: { childNodes: unknown[] }): unknown[] => [n, ...n.childNodes.flatMap(c => all(c as { childNodes: unknown[] }))];
type Props = Record<string, { onClick?: (e: unknown) => void; onChange?: (e: unknown) => void }>;
const propsOf = (el: unknown) => { const o = el as Props; return o[Object.keys(o).find(k => k.startsWith("__reactProps$"))!]; };
const byId = (id: string) => all(dom.root as unknown as { childNodes: unknown[] }).find(n => (n as { getAttribute?: (a: string) => string | null }).getAttribute?.("id") === id);
const buttonStarting = (label: string) => all(dom.root as unknown as { childNodes: unknown[] })
  .find(n => (n as { tagName?: string }).tagName === "BUTTON" && ((n as { textContent: string }).textContent ?? "").startsWith(label)) as Parameters<typeof dom.press>[0] | undefined;

async function mount(element: React.ReactElement) {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(element); });
  const settle = async (n = 10) => { for (let i = 0; i < n; i++) await act(async () => { await tick(); }); };
  await settle();
  return {
    settle, unmount: () => act(async () => { root.unmount(); }),
    press: async (label: string) => { const b = dom.button(label) ?? buttonStarting(label); if (!b) throw new Error(`no button ${label}: ${dom.seen().slice(0, 400)}`); await act(async () => { dom.press(b); await tick(); }); await settle(); },
    type: async (id: string, value: string) => { await act(async () => { propsOf(byId(id))?.onChange?.({ target: { value } }); await tick(); }); await settle(); },
  };
}

describe("what this Mac keeps about the church's system", () => {
  it("reads only what has the right shape, and never another system's connection", () => {
    expect(readChurchSystem(null)).toEqual({ main: null, connection: null, genesis: null });
    expect(readChurchSystem("not json")).toEqual({ main: null, connection: null, genesis: null });
    const kept = readChurchSystem(JSON.stringify({ main: "b1", connection: B1, genesis: { system: "genesis", church_id: "ORG-maple", church_name: null, zone: "America/Denver" } }));
    expect(kept.connection).toEqual(B1);
    expect(kept.genesis?.zone).toBe("America/Denver");
    // A Breeze connection under B1 Church as the main system is never used; a bad id or zone is left out, never guessed.
    expect(readChurchSystem(JSON.stringify({ main: "b1", connection: BREEZE })).connection).toBeNull();
    expect(readChurchSystem(JSON.stringify({ main: "b1", connection: { ...B1, church_id: "../x" } })).connection).toBeNull();
    expect(readChurchSystem(JSON.stringify({ main: "b1", connection: { ...B1, zone: "not a zone" } })).connection?.zone).toBeNull();
    expect(readChurchSystem(JSON.stringify({ main: "subsystem" })).main).toBeNull();
  });

  it("keeps \"Use a different system\" only while nothing is chosen, and only as true (polish 2026-11-21, item 7)", () => {
    expect(readChurchSystem(JSON.stringify({ main: null, choosing: true }))).toEqual({ main: null, connection: null, genesis: null, choosing: true });
    expect(readChurchSystem(JSON.stringify({ main: "b1", choosing: true }))).not.toHaveProperty("choosing");
    expect(readChurchSystem(JSON.stringify({ main: null, choosing: "yes" }))).not.toHaveProperty("choosing");
    const saved = new Map<string, string>();
    const store = churchSystemStore({ getItem: k => saved.get(k) ?? null, setItem: (k, v) => { saved.set(k, v); } });
    expect(store.set({ main: null, connection: null, genesis: null, choosing: true }).choosing).toBe(true);
    // Choosing a system drops it from what is kept, not only from what is read.
    store.set({ main: "breeze", connection: null, genesis: null, choosing: true });
    expect(JSON.parse(saved.get("ozzie.church-system.v1")!)).not.toHaveProperty("choosing");
  });

  it("first run opens at connect, then the service, then never again", () => {
    const state = (connection: SystemConnection | null): ChurchSystemState => ({ main: "b1", connection, genesis: null });
    expect(systemFirstRunAt(state(null), false)).toBe("connect");
    expect(systemFirstRunAt(state({ ...B1, service_id: null }), false)).toBe("service");
    expect(systemFirstRunAt(state(B1), false)).toBe("service");
    expect(systemFirstRunAt(state(B1), true)).toBeNull();
    expect(systemFirstRunAt({ main: "planning-center", connection: null, genesis: null }, false)).toBeNull();
  });
});

describe("one source of each system's words", () => {
  it("Planning Center's are exactly the words the pages said before", () => {
    const pc = systemWords(null);
    expect(pc).toBe(systemWords("planning-center"));
    expect([pc.liveRead, pc.savedCopy, pc.checkNow, pc.checking, pc.connect, pc.openIn]).toEqual([
      "Live read from Planning Center Services", "Saved copy of a check of Planning Center Services", "Check Planning Center now", "Checking Planning Center…",
      "Connect Planning Center", "Open in Planning Center"]);
    expect(pc.say("Nothing in Planning Center changed.")).toBe("Nothing in Planning Center changed.");
    expect(pc.reads).toBeNull();
  });

  it("B1 Church and Breeze name themselves, have no link into the system, and say what works with Planning Center only", () => {
    for (const [system, name] of [["b1", "B1 Church"], ["breeze", "Breeze"]] as const) {
      const w = systemWords(system);
      expect([w.liveRead, w.checkNow, w.checking, w.connect]).toEqual([`Live read from ${name}`, `Check ${name} now`, `Checking ${name}…`, `Connect ${name}`]);
      expect(w.openIn).toBeNull();
      // Checks on their own and saved checks work with B1 Church and Breeze too (round 2), and so do jobs (Keep services
      // covered and the morning briefing, 0.8.0) and sharing with Siri, Shortcuts and other AI apps (0.10.0); the extras don't yet.
      expect([w.checksOnItsOwn, w.savedChecks, w.jobs, w.askAndShare, w.extras]).toEqual([true, true, true, true, false]);
      expect(w.say("Nothing in Planning Center Services changed, and Planning Center still counts them.")).toBe(`Nothing in ${name} changed, and ${name} still counts them.`);
      expect(w.notHere("Ask Ozzie")).toBe(`Ask Ozzie works with Planning Center only for now. Ozzie can't do this with ${name} yet.`);
    }
    // Breeze doesn't say whether a request was sent, and ties no team to a role; B1 Church says both.
    expect(systemWords("breeze").sentUnknown).toBe("Breeze doesn't say whether the request was sent.");
    expect(systemWords("b1").sentUnknown).toBeNull();
    expect(systemWords("breeze").noTeam).toBe("Breeze doesn't tie a team to each role, so Ozzie can't suggest who could help.");
    expect(systemWords("b1").noTeam).toBeNull();
    // Genesis shares no volunteer schedules: no job reads it, and it has no check to share.
    expect(systemWords("genesis").jobs).toBe(false);
    expect(systemWords("genesis").askAndShare).toBe(false);
  });

  it("each host is disclosed in the design's own sentence (design §7)", () => {
    expect(HOST_SENTENCE).toEqual({
      b1: "Ozzie reads your church's B1 Church account from api.churchapps.org.",
      breeze: "Ozzie reads your church's Breeze account at its own breezechms.com address.",
      genesis: "Ozzie reads your church's Genesis account from the address Genesis publishes for its API.",
    });
    expect(keyGoesTo("breeze", "juniperstreet")).toBe("Ozzie sends the key only to juniperstreet.breezechms.com.");
    expect(keyGoesTo("b1", "cedarhollow")).toBe("Ozzie sends the key only to api.churchapps.org.");
  });

  it("takes the church's address as people type it, and nothing that isn't one", () => {
    expect(addressLabel("b1", "cedarhollow.b1.church")).toBe("cedarhollow");
    expect(addressLabel("b1", " https://CedarHollow.b1.church/settings ")).toBe("cedarhollow");
    expect(addressLabel("breeze", "juniperstreet.breezechms.com")).toBe("juniperstreet");
    expect(addressLabel("breeze", "juniperstreet")).toBe("juniperstreet");
    for (const bad of ["", "two words", "-lead", "xn--evil", "pastor@grace.org", "under_score"]) expect(addressLabel("breeze", bad), bad).toBeNull();
  });
});

describe("every key check's outcome in its own words", () => {
  it("a wrong key, a wrong church address, no permission and can't reach it are each said differently, and none quotes native text", () => {
    const said = (outcome: string, system: "b1" | "breeze" = "b1") => connectProblem(system, outcome, "cedarhollow")?.text ?? null;
    expect(said("works")).toBeNull();
    expect(said("key-refused")).toBe("B1 Church didn't accept this key for cedarhollow.b1.church. Check that you copied the whole key, that it was made in this church's B1 Church, and that it hasn't been deleted or passed its expiry date. Nothing was saved.");
    expect(said("not-found")).toBe("B1 Church doesn't know a church at cedarhollow.b1.church. Check the address, then try again. Nothing was saved.");
    expect(said("refused")).toContain("didn't let Ozzie read your church's account");
    expect(said("unreachable")).toBe("Ozzie couldn't reach B1 Church just now, so nothing was saved. Check that this Mac is online, then try again.");
    expect(said("format")).toContain("(it starts with cak_)");
    expect(said("address", "breeze")).toBe("That doesn't look like a Breeze address. Type the address you sign in to Breeze at, like yourchurch.breezechms.com.");
    expect(said("locked")).toContain("this Mac didn't let Ozzie keep it");
    expect(connectProblem("b1", "cancelled", null)).toEqual({ text: "Nothing was saved.", alert: false });
    const words = ["key-refused", "not-found", "refused", "unreachable", "rate-limited", "invalid-response", "format", "address", "empty", "busy", "locked"];
    expect(new Set(words.map(w => said(w))).size).toBe(words.length);
    // Something native never says is still one fixed sentence.
    expect(said("<script>")).toBe("B1 Church couldn't be checked just now, so nothing was saved. Try again in a moment.");
    expect(readProblemText("breeze", "key-refused")).toBe("Breeze no longer accepts the key Ozzie has, so nothing was read. Connect Breeze again in Settings with a new key.");
  });
});

describe("What does your church use? (decision 21)", () => {
  it("asks first: Planning Center, B1 Church, Breeze, then Genesis, said plainly as no service check (round 5)", () => {
    const t = text(renderToStaticMarkup(React.createElement(ChooseSystem, { onChoose: none, onExample: none })));
    expect(t).toContain(CHOOSE.title);
    expect(t.indexOf("Planning Center")).toBeLessThan(t.indexOf("B1 Church"));
    expect(t.indexOf("B1 Church")).toBeLessThan(t.indexOf("Breeze"));
    expect(t.indexOf("Breeze")).toBeLessThan(t.indexOf("Genesis"));
    expect(t).toContain("Groups, events with attendance, and forms. Genesis doesn't share volunteer schedules, so Ozzie can't check whether a service is covered.");
    expect(t).toContain("See an example church first");
    // Exactly these four, in this order: no other system is offered.
    expect(CHOOSE.systems.map(s => s.id)).toEqual(["planning-center", "b1", "breeze", "genesis"]);
  });

  it("choosing one says which", async () => {
    const chosen: string[] = [];
    const app = await mount(React.createElement(ChooseSystem, { onChoose: s => chosen.push(s), onExample: none }));
    await app.press("B1 Church");
    await app.press("Planning Center");
    expect(chosen).toEqual(["b1", "planning-center"]);
    await app.unmount();
  });
});

describe("each system's connect screen", () => {
  const connect = (system: "b1" | "breeze" | "genesis") => text(renderToStaticMarkup(React.createElement(SystemConnect, {
    system, step: "Step 1 of 2", connect: () => new Promise<Connected>(() => {}), onConnected: none, onBack: none,
  })));

  it("B1 Church: it only reads, names stay here, the host, what it can't see, and where the key is, in B1 Church's own words", () => {
    const t = connect("b1");
    expect(t).toContain("Ozzie only reads. It can't change anything in B1 Church.");
    expect(t).toContain("The names Ozzie reads from B1 Church stay on this Mac. The AI sees stand-ins instead.");
    expect(t).toContain(HOST_SENTENCE.b1);
    expect(t).toContain("Ozzie can't read background checks from B1 Church");
    for (const line of howToConnect("b1")) expect(t).toContain(line);
    for (const line of cannotSee("b1")) expect(t).toContain(line);
    expect(t).toContain("Your church's B1 Church address");
    expect(t).toContain("Paste my key");
    expect(t).not.toContain("Planning Center");
  });

  it("Breeze: says plainly it can't see blockout dates, who could help, the newer scheduling page or background checks", () => {
    const t = connect("breeze");
    for (const line of CONNECT.breeze.cantSee) expect(t).toContain(line);
    expect(t).toContain("Ozzie can't read blockout dates from Breeze.");
    expect(t).toContain(HOST_SENTENCE.breeze);
    expect(t).toContain("Breeze is becoming Tithely Church Management");
  });

  it("Genesis: no address to type, and no service check", () => {
    const t = connect("genesis");
    expect(t).not.toContain("Your church's Genesis address");
    expect(t).not.toContain("breezechms.com");
    expect(t).toContain("Ozzie can't check whether your service is covered from Genesis");
    expect(t).toContain(HOST_SENTENCE.genesis);
  });

  it("asks native with the address as typed, says a refused key in its own words, and hands on a key that works", async () => {
    const calls: [string | null, string][] = [];
    const answers: Connected[] = [{ outcome: "key-refused", church: null }, { outcome: "works", church: { id: "CHU0000cedar", name: "Cedar Hollow Fellowship" } }];
    const connected: unknown[] = [];
    const app = await mount(React.createElement(SystemConnect, {
      system: "b1", step: "Step 1 of 2", connect: async (address, how) => { calls.push([address, how]); return answers.shift()!; },
      onConnected: (church, address) => connected.push([church, address]),
    }));
    await app.type("fr-system-address", "https://cedarhollow.b1.church/");
    await app.press("Paste my key");
    expect(calls).toEqual([["cedarhollow", "paste"]]);
    expect(dom.seen()).toContain("B1 Church didn't accept this key for cedarhollow.b1.church.");
    expect(connected).toEqual([]);
    await app.press("Type or paste it in a window");
    expect(calls[1]).toEqual(["cedarhollow", "enter"]);
    expect(connected).toEqual([[{ id: "CHU0000cedar", name: "Cedar Hollow Fellowship" }, "cedarhollow"]]);
    await app.unmount();
  });
});

describe("the church's time zone, asked once", () => {
  it("B1 Church's own zone is asked about by name, with the start it gives", () => {
    const t = text(renderToStaticMarkup(React.createElement(TimeZoneQuestion, { system: "b1", systemZone: "America/Chicago", startsAt: "2026-11-22T15:00:00Z", onConfirm: none })));
    expect(t).toContain("B1 Church says your church's time zone is Central Time (Chicago). That makes this service start at Sunday, November 22 at 9:00 AM. Is that right?");
    expect(t).toContain("Use Central Time (Chicago)");
    // The menu lists each zone by the same name, its value the IANA name.
    expect(renderToStaticMarkup(React.createElement(TimeZoneQuestion, { system: "b1", systemZone: "America/Chicago", startsAt: null, onConfirm: none })))
      .toContain('<option value="America/New_York">Eastern Time (New York)</option>');
  });
  it("with no zone from the system, it asks which, with this Mac's zone as the default and the start that gives", () => {
    const t = text(renderToStaticMarkup(React.createElement(TimeZoneQuestion, { system: "b1", systemZone: null, startsAt: "2026-11-22T15:00:00Z", initial: "America/New_York", onConfirm: none })));
    expect(t).toContain("Which time zone does your church meet in? In Eastern Time (New York), this service starts Sunday, November 22 at 10:00 AM.");
    expect(t).not.toMatch(/America\/New/u);
  });
});

/** The first result as App builds it. */
function resultOf(capture = b1Capture(), zone: string | null = "America/Chicago"): SystemResultView {
  const built = buildSystemBrief(capture, { confirmedZone: zone }, NOW);
  if (!built.ok) throw new Error(built.reason);
  const decided = applyDecisions(built.brief, []);
  const counts = sundayShownCount(decided, null);
  return { brief: built.brief, capture, counts: { decisions: counts.decisions, looks: counts.looks },
    lines: decisionLines(decided.items, { rooms: 0, followUps: 0 }, "America/Chicago", built.brief.day).named, notices: built.notices, waitingForZone: built.coverage.waiting_for_zone };
}

describe("the service step for a system", () => {
  it("picks the soonest service itself, reads it, and shows the first result in the system's own words", async () => {
    const reads: SystemConnection[] = [];
    let connection: SystemConnection = { ...B1, service_id: null, service_day: null, service_name: null, result_seen: false };
    const result = resultOf();
    const app = await mount(React.createElement(SystemService, {
      connection, onConnection: next => { connection = next; }, nowMs: Date.parse(NOW), aiOffered: true, onNext: none,
      list: async () => ({ outcome: "ok", choices: [{ id: "PLA0000nov29", day: "2099-11-29", name: "Later", shared: true }, { id: "PLA0000nov22", day: "2099-11-22", name: "Sunday Gathering", shared: true },
        { id: "PLA0000old", day: "2000-01-02", name: "Past", shared: true }] }),
      read: async c => { reads.push(c); return "ok"; }, result: null, day: result.brief.day!,
    }));
    expect(connection.service_id).toBe("PLA0000nov22");
    expect(reads.map(r => r.service_id)).toEqual(["PLA0000nov22"]);
    await app.unmount();
    // The result, once App has it: the answer, its lines, the system as the source, and no promise of checks on its own.
    const done = await mount(React.createElement(SystemService, {
      connection: B1, onConnection: none, nowMs: Date.parse(NOW), aiOffered: true, onNext: none,
      list: async () => ({ outcome: "ok", choices: [] }), read: async () => "ok", result, day: result.brief.day!,
    }));
    const t = dom.seen();
    expect(t).toContain("Are your services covered?");
    expect(t).toContain("3 things need a decision for Sunday, November 22.");
    expect(t).toContain("B1 Church · checked");
    // Kept watch over on a schedule, as Planning Center's first result says (round 2).
    expect(t).toContain("Ozzie keeps an eye on your services at least every hour while it's open, and moves on to the next plan by itself after this one. To read it now, press Check B1 Church now on");
    expect(t).not.toContain("Planning Center Services");
    await done.unmount();
    // On a phone, the same result says when a phone looks (Pixel, 2026-12-03; issue 76).
    const { markPhone } = await import("../src/phone.js");
    markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Linux; Android 17; Pixel 10) AppleWebKit/537.36", maxTouchPoints: 5 });
    try {
      const onPhone = await mount(React.createElement(SystemService, {
        connection: B1, onConnection: none, nowMs: Date.parse(NOW), aiOffered: true, onNext: none,
        list: async () => ({ outcome: "ok", choices: [] }), read: async () => "ok", result, day: result.brief.day!,
      }));
      expect(dom.seen()).toContain("Ozzie keeps an eye on your services when you open Ozzie and while it is on your screen, about every hour, and moves on to the next plan by itself after this one. To read it now, press Check B1 Church now on");
      expect(dom.seen()).not.toContain("while it's open");
      await onPhone.unmount();
    } finally {
      markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 });
    }
  });

  it("says plainly when nothing is planned, and when the list couldn't be read", async () => {
    const app = await mount(React.createElement(SystemService, {
      connection: { ...BREEZE, service_id: null }, onConnection: none, nowMs: Date.parse(NOW), aiOffered: true, onNext: none,
      list: async () => ({ outcome: "ok", choices: [] }), read: async () => "ok", result: null, day: dayWords(null, null),
    }));
    expect(dom.seen()).toContain("Breeze has no events in the next four weeks");
    await app.unmount();
    const refused = await mount(React.createElement(SystemService, {
      connection: { ...BREEZE, service_id: null }, onConnection: none, nowMs: Date.parse(NOW), aiOffered: true, onNext: none,
      list: async () => ({ outcome: "key-refused", choices: [] }), read: async () => "ok", result: null, day: dayWords(null, null),
    }));
    expect(dom.seen()).toContain("Breeze no longer accepts the key Ozzie has");
    await refused.unmount();
  });

  it("counts the people scheduled once each, from the answers", () => {
    expect(systemCounts(b1Capture())).toEqual({ scheduled: 2, yes: 1, waiting: 1 });
    expect(soonest([{ id: "a", day: "2026-11-29", name: null, shared: null }, { id: "b", day: "2026-11-22", name: null, shared: null }], "2026-11-21")?.id).toBe("b");
  });
});

describe("the service's page on another system", () => {
  const page = (system: "b1" | "breeze", brief: ReturnType<typeof resultOf>["brief"], names: Record<string, string>) => text(renderToStaticMarkup(
    React.createElement(SystemWordsContext.Provider, { value: systemWords(system) }, React.createElement(SundayPage, {
      brief, names, busy: false, problem: "", sender: "Pat", connected: true, hasRecording: false, configured: true, canReword: false, decisions: [],
      onDecisions: none, operations: null, onCheck: none, onRecording: none, onExample: none, openInPlanningCenter: null,
    }))));

  it("B1 Church: a live read from B1 Church, its own check button, and not a word of Planning Center", () => {
    const capture = b1Capture({ blockouts: [{ person_id: "PER-rowan", starts_at: "2026-11-21T00:00:00-06:00", ends_at: "2026-11-23T00:00:00-06:00" }] });
    const t = page("b1", resultOf(capture).brief, capture.names);
    expect(t).toContain("Live read from B1 Church");
    expect(t).toContain("Check B1 Church now");
    expect(t).toContain("Rowan Fictional is scheduled for Vocals");
    expect(t).toContain("has a blockout in B1 Church");
    expect(t).toContain("B1 Church shows the request hasn't been sent yet. Is that expected?");
    expect(t).toContain("Ozzie can't read background checks from B1 Church");
    expect(t).not.toContain("Planning Center");
    expect(t).not.toContain("Open in");
  });

  it("names the plan's own title beside its date only when it adds something (round 3)", () => {
    // Drawn on a Mac on the church's own clock (Chicago), so the date line names no zone; on another clock it does, after
    // the time (the next test).
    const titled = (title: string) => { const c = b1Capture({ labels: { ...b1Capture().labels, service: title } }); return inZone("America/Chicago", () => page("b1", resultOf(c).brief, c.names)); };
    expect(titled("Sunday Gathering")).toContain("Sunday, November 22 · 9:00 AM · Sunday Gathering");
    expect(titled("Sunday Nov 22")).not.toContain("Sunday Nov 22");
    expect(titled("Sunday Nov 22")).toContain("Sunday, November 22");
  });

  it("a B1 Church plan with several start times says each role by its day, never the plan's earliest time (issue 45)", () => {
    const one = b1Capture(), service = one.service!;
    const two = b1Capture({ service: { ...service, ends_at: "2026-11-22T12:30:00-06:00", times: 2 } });
    const drawn = inZone("America/Chicago", () => page("b1", resultOf(two).brief, two.names));
    // B1 merges the plan's times into one span and doesn't say which a role serves: the date line and each role name the
    // day. (The check's own time, "Checked Fri, Nov 20, 9:00 AM", is this Mac's clock, not the service's.)
    expect(drawn).toContain("Sunday, November 22 · Sunday Gathering");
    for (const role of ["Vocals", "Guitar", "Greeter"]) expect(drawn).toContain(`${role} · this Sunday`);
    expect(drawn).not.toMatch(/November 22 (?:·|at) \d|12:30 PM/u);
    // A blockout over such a plan is "during the service": no time was named to call "that time" (review M1).
    const blocked = b1Capture({ service: { ...service, ends_at: "2026-11-22T12:30:00-06:00", times: 2 },
      blockouts: [{ person_id: "PER-rowan", starts_at: "2026-11-21T00:00:00-06:00", ends_at: "2026-11-23T00:00:00-06:00" }] });
    const away = inZone("America/Chicago", () => page("b1", resultOf(blocked).brief, blocked.names));
    expect(away).toContain("Rowan Fictional is scheduled for Vocals and has a blockout in B1 Church during the service.");
    expect(away).not.toMatch(/at that time|at those times/u);
    // One start time: as before.
    const single = b1Capture({ service: { ...service, times: 1 } });
    const before = inZone("America/Chicago", () => page("b1", resultOf(single).brief, single.names));
    expect(before).toContain("Sunday, November 22 · 9:00 AM · Sunday Gathering");
    expect(before).toContain("Vocals · Sunday, November 22 at 9:00 AM");
  });

  it("a B1 Church role with a time of its own says it on its card; one without still says its day (issue 46)", () => {
    const base = b1Capture(), service = base.service!;
    const ELEVEN = { starts_at: "2026-11-22T11:00:00-06:00", ends_at: "2026-11-22T12:30:00-06:00" };
    const NINE = { starts_at: "2026-11-22T09:00:00-06:00", ends_at: "2026-11-22T10:30:00-06:00" };
    const timed = { ...base, service: { ...service, ends_at: ELEVEN.ends_at, times: 2 },
      positions: base.positions.map(p => p.id === "POS-greeter" ? { ...p, time: ELEVEN } : p.id === "POS-vocals" ? { ...p, time: NINE } : p) };
    // On the church's clock on any Mac (Tokyo's would be 2:00 AM Monday).
    for (const zone of ["America/Chicago", "Asia/Tokyo"]) {
      const drawn = inZone(zone, () => page("b1", resultOf(timed).brief, timed.names));
      expect(drawn, zone).toContain("Greeter · Sunday, November 22 at 11:00 AM");
      expect(drawn, zone).toContain("Vocals · Sunday, November 22 at 9:00 AM");
      expect(drawn, zone).toContain("Guitar · this Sunday");
      expect(drawn, zone).not.toMatch(/Monday|\b2:00 AM/u);
      // The service's own line names no one time: it has two.
      expect(drawn, zone).toContain("Sunday, November 22 · Sunday Gathering");
      expect(drawn, zone).not.toMatch(/12:30 PM/u);
    }
    // Opened, the Greeter card's Why I flagged this says where its time came from (review of e0563cb6, L-a, L-e): the
    // category B1 ticks as needed on that time, never "team" (the role's volunteer group, said on the line before).
    const brief = resultOf(timed).brief;
    const why = (id: string) => inZone("Asia/Tokyo", () => text(renderToStaticMarkup(React.createElement(SystemWordsContext.Provider, { value: systemWords("b1") },
      React.createElement(Why, { finding: brief.findings.find(f => f.id === id)!, checkedAt: null, defaultOpen: true })))));
    const greeter = why("need:POS-greeter");
    expect(greeter).toMatch(/^ ?Why I flagged this B1 Church .*People are listed from this role's team in B1 Church/u);
    expect(greeter).toContain("They are not ranked. The 11:00 AM service time is the only one in B1 Church that lists this role's category as needed.");
    expect(why("need:POS-guitar")).not.toMatch(/category as needed/u);
  });

  it("on any Mac clock, the service's and its roles' times are the church's, and another clock is told which zone that is (0.5.4 used the Mac's on the cards)", () => {
    const b1 = b1Capture(), breeze = breezeCapture(), untimed = breezeUntimedCapture();
    for (const zone of ["America/Chicago", "America/New_York", "UTC", "Asia/Tokyo"]) {
      const at = (system: "b1" | "breeze", r: ReturnType<typeof resultOf>, names: Record<string, string>) => inZone(zone, () => page(system, r.brief, names));
      // B1 Church, its zone confirmed (Chicago): every role at 9:00 AM, the zone named off Chicago's clock.
      const confirmed = at("b1", resultOf(b1), b1.names);
      expect(confirmed, zone).toContain(`Sunday, November 22 · 9:00 AM${zone === "America/Chicago" ? "" : " Central Time (Chicago)"} · Sunday Gathering`);
      for (const role of ["Vocals", "Guitar", "Greeter"]) expect(confirmed, zone).toContain(`${role} · Sunday, November 22 at 9:00 AM`);
      // Still waiting for the leader to confirm it: no role time is said, and the date line's time names the zone B1
      // gave, the one the time zone question asks about.
      const waiting = at("b1", resultOf(b1, null), b1.names);
      expect(waiting, zone).toContain(`Sunday, November 22 · 9:00 AM${zone === "America/Chicago" ? "" : " Central Time (Chicago)"} · Sunday Gathering`);
      expect(waiting, zone).not.toMatch(/ · Sunday, November 2\d at /u);
      // Breeze with a time (New York's 10:30 AM), and with none: never a time, never a zone.
      expect(at("breeze", resultOf(breeze, null), breeze.names), zone).toContain(`Sunday, November 22 · 10:30 AM${zone === "America/New_York" ? "" : " Eastern Time (New York)"} Are your services covered?`);
      const day = at("breeze", resultOf(untimed, null), untimed.names);
      expect(day, zone).toContain(" Sunday, November 22 · Event Location limit Are your services covered?");
      expect(day, zone).toContain("Greeter · this Sunday");
      expect(day, zone).not.toMatch(/ · Sunday, November 2\d at /u);
    }
  });

  describe("an open role Ozzie can list no one for, or whose group has nobody clear, is said once (issue 54)", () => {
    // One card's words, from its title to its Why I flagged this (folded, so its reasons aren't drawn).
    const card = (t: string, role: string) => { const at = t.indexOf(`${role} still needs`); return t.slice(at, t.indexOf("Why I flagged this", at)); };
    const times = (t: string, re: RegExp) => t.match(re)?.length ?? 0;
    const NO_GROUP = "No volunteer group is set for this role in B1 Church, so Ozzie can't suggest who could help.";

    it("B1 Church, a role with no volunteer group: one true sentence, nothing about a team, and Today says nothing about one", () => {
      const capture = b1NoGroupCapture();
      const result = resultOf(capture);
      const sound = card(inZone("America/Chicago", () => page("b1", result.brief, capture.names)), "Sound");
      expect(sound).toContain("Sound still needs one more person.");
      expect(times(sound, /No volunteer group is set for this role in B1 Church, so Ozzie can't suggest who could help\./gu)).toBe(1);
      expect(sound).not.toMatch(/is clear|on this team|role's team|See who could help/u);
      expect(systemWords("b1").noGroup).toBe(NO_GROUP);
      // Today's line: the role, how many and when, and no word about a team.
      expect(result.lines.find(l => l.key === result.brief.findings.find(f => f.id === "need:POS-sound")!.key)?.text).toBe("Sound: 1 more person needed, Sun 9:00 AM.");
    });

    it("B1 Church, a role whose group has nobody clear: said once, not again under it", () => {
      const capture = b1NobodyClearCapture();
      const keys = card(inZone("America/Chicago", () => page("b1", resultOf(capture).brief, capture.names)), "Keys");
      expect(keys).toContain("No one else on this team is clear for this time.");
      expect(times(keys, /is clear/gu)).toBe(1);
      expect(keys).not.toContain("No volunteer group");
      // On a plan with several start times the role has no time of its own: "for this time" is never said of none.
      const base = b1NobodyClearCapture();
      const several = { ...base, service: { ...base.service!, times: 2 } };
      const noTime = card(inZone("America/Chicago", () => page("b1", resultOf(several).brief, several.names)), "Keys");
      expect(noTime).toContain("No one else on this team is clear.");
      expect(noTime).not.toContain("for this time");
    });

    it("Breeze keeps its own one sentence, and Planning Center its two lines", () => {
      const capture = breezeCapture({ assignments: [
        { id: "71001", position_id: "9627", person_id: "157801", status: "accepted", asked: null },
        { id: "71002", position_id: "9628", person_id: "157802", status: "accepted", asked: null }] });
      const teacher = card(page("breeze", resultOf(capture, null).brief, capture.names), "Teacher");
      expect(times(teacher, /Breeze doesn't tie a team to each role, so Ozzie can't suggest who could help\./gu)).toBe(1);
      expect(teacher).not.toMatch(/is clear|No volunteer group/u);
      expect(systemWords("breeze").noGroup).toBeNull();
      // Planning Center, unchanged: nobody on the team is clear, then who else could help find someone.
      const pc = nov22Capture();
      const nursery = card(text(renderToStaticMarkup(React.createElement(SundayPage, {
        brief: buildSundayBrief(pc, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, pc.completed_at, true), names: pc.names, busy: false, problem: "",
        sender: "Pat", connected: false, hasRecording: false, configured: false, canReword: false, decisions: [], onDecisions: none, operations: null,
        onCheck: none, onRecording: none, onExample: none,
      }))), "Nursery");
      expect(nursery).toContain("No one else on this team is clear for this time. You could ask the team's leader who else could help.");
      expect(nursery).not.toContain("No volunteer group");
      expect(systemWords("planning-center").noGroup).toBeNull();
    });
  });

  it("Breeze: a request it doesn't report is unknown, and no team is claimed", () => {
    const capture = breezeCapture({ assignments: [
      { id: "71001", position_id: "9627", person_id: "157801", status: "unconfirmed", asked: null },
      { id: "71002", position_id: "9628", person_id: "157802", status: "accepted", asked: null }] });
    const t = page("breeze", resultOf(capture, null).brief, capture.names);
    expect(t).toContain("Breeze doesn't say whether the request was sent.");
    expect(t).toContain("Breeze doesn't tie a team to each role, so Ozzie can't suggest who could help.");
    expect(t).not.toContain("hasn't been sent yet");
    expect(t).not.toContain("on this team");
    expect(t).toContain("Ozzie can't read blockout dates from Breeze.");
    expect(t).not.toContain("Planning Center");
  });
});

describe("Settings and Keeping watch for another system", () => {
  it("the place Today's card opens Settings at draws no focus ring around the whole box, as Settings' other places don't (review L3)", () => {
    const html = renderToStaticMarkup(React.createElement(SystemSettings, { connection: B1, onConnection: () => {}, onForget: () => {}, onConnect: () => {}, startsAt: null, systemZone: null }));
    expect(html).toMatch(/<section class="find settings-place" aria-labelledby="system-service-title" tabindex="-1">/u);
    const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
    expect(css).toContain(".oz .settings-slot:focus, .oz .settings-place:focus { outline: none; }");
  });

  it("shows the church, checks the connection, disconnects only after saying what it forgets, and says what it can't see", async () => {
    const verify = vi.fn(async (): Promise<Connected> => ({ outcome: "works", church: { id: "CHU0000cedar", name: "Cedar Hollow Fellowship" } }));
    const forget = vi.fn(async () => "forgotten");
    const forgot = vi.fn();
    const app = await mount(React.createElement(SystemSettings, { connection: B1, onConnection: none, onForget: forgot, onConnect: none, startsAt: null, systemZone: null,
      bridge: { verify, forget, choices: async () => ({ outcome: "ok", choices: [] }), check: async () => ({ outcome: "ok", capture: null }), connect: async () => ({ outcome: "cancelled", church: null }), saved: async () => [] } }));
    expect(dom.seen()).toContain("Connected to Cedar Hollow Fellowship in B1 Church, at cedarhollow.b1.church.");
    expect(dom.seen()).toContain(HOST_SENTENCE.b1);
    expect(dom.seen()).toContain("Ozzie uses Central Time (Chicago) for Cedar Hollow Fellowship's times and days.");
    await app.press("Check the connection");
    expect(verify).toHaveBeenCalledWith("b1", "CHU0000cedar");
    expect(dom.seen()).toContain("It works: B1 Church accepts Ozzie's key for Cedar Hollow Fellowship.");
    await app.press("Disconnect B1 Church");
    expect(dom.seen()).toContain("Ozzie forgets its B1 Church key and the checks it saved on this Mac, and stops reading B1 Church. Nothing changes in B1 Church.");
    expect(forget).not.toHaveBeenCalled();
    await app.press("Disconnect and forget the key");
    expect(forget).toHaveBeenCalledWith("b1", "CHU0000cedar");
    expect(forgot).toHaveBeenCalled();
    await app.unmount();
  });

  it("switching says what it forgets before it does anything", async () => {
    expect(switchForgets("b1", "Cedar Hollow Fellowship")).toBe("Switching forgets Cedar Hollow Fellowship in B1 Church on this Mac: the key in this Mac's Keychain, the church, the service Ozzie watches and its saved checks. Nothing changes in B1 Church.");
    expect(switchForgets("planning-center", null)).toBe("Switching signs Ozzie out of Planning Center on this Mac. Nothing changes in Planning Center, and your Church rules stay here. Its saved checks stay on this Mac until you delete them in Settings. Switching back asks you to allow Ozzie in Planning Center again.");
    const switched: string[] = [];
    // The first try can't let B1 Church go (this Mac refused): it says so and nothing switches; the second works.
    const answers = ["This Mac didn't let Ozzie remove the B1 Church key just now, so nothing was switched.", null];
    const app = await mount(React.createElement(OtherSystems, { state: { main: "b1", connection: B1, genesis: null },
      onSwitch: async to => { switched.push(to); return answers.shift() ?? null; }, genesis: null }));
    await app.press("Switch to Breeze");
    expect(switched).toEqual([]);
    expect(dom.seen()).toContain("Switch to Breeze? Switching forgets Cedar Hollow Fellowship in B1 Church");
    await app.press("Keep B1 Church");
    await app.press("Switch to Planning Center");
    await app.press("Switch to Planning Center");
    expect(dom.seen()).toContain("so nothing was switched.");
    await app.press("Switch to Planning Center");
    expect(switched).toEqual(["planning-center", "planning-center"]);
    expect(dom.seen()).not.toContain("so nothing was switched.");
    await app.unmount();
  });


});

describe("reading a system's check on the page", () => {
  it("keeps only a capture the page accepts, of the church and service watched", async () => {
    const good = await readSystem(B1, { check: async () => ({ outcome: "ok", capture: JSON.stringify(b1Capture()) }) });
    expect(good.outcome).toBe("ok");
    expect(ofConnection(good.capture, B1)).toBe(true);
    expect(ofConnection(good.capture, { ...B1, service_id: "another" })).toBe(false);
    expect(ofConnection(good.capture, { ...B1, church_id: "CHU0000other" })).toBe(false);
    const broken = await readSystem(B1, { check: async () => ({ outcome: "ok", capture: "{\"names\":{\"p\":Avery}}" }) });
    expect(broken).toEqual({ outcome: "invalid-response", capture: null });
    expect(await readSystem(B1, { check: async () => ({ outcome: "key-refused", capture: null }) })).toEqual({ outcome: "key-refused", capture: null });
    expect(await readSystem({ ...B1, service_id: null }, { check: async () => ({ outcome: "ok", capture: null }) })).toEqual({ outcome: "bad-id", capture: null });
  });
});

describe("a zone, date or name a church system sends is never trusted to format (coordinator's security finding)", () => {
  const BAD_ZONES = ["Not/AZone", "", "A/".padEnd(300, "x"), "Etc/../../x"];

  it("formats with a zone only when this Mac knows it, never throws, and says nothing for a date it can't read", () => {
    const at = "2026-11-22T15:00:00Z";
    for (const zone of BAD_ZONES) expect(formatAt(at, { hour: "numeric", minute: "2-digit" }, zone)).toBe(formatAt(at, { hour: "numeric", minute: "2-digit" }));
    expect(formatAt(at, { hour: "numeric", minute: "2-digit" }, "Not/AZone", "America/Chicago")).toBe("9:00 AM");
    for (const bad of ["not a date", "", "2026-13-45T99:00:00Z", Number.NaN]) expect(formatAt(bad, { hour: "numeric" }, "America/Chicago")).toBeNull();
    for (const zone of BAD_ZONES) expect(startIn(at, zone)).toBeNull();
    expect(startIn("not a date", "America/Chicago")).toBeNull();
  });

  it("the also-read list renders with a bad zone and a bad date in the capture, as the system sent them", () => {
    for (const zone of [...BAD_ZONES, null]) {
      const capture = { ...b1Capture(), church: { id: "CHU0000cedar", time_zone: zone },
        events: [{ id: "SES-bad", starts_at: "not a date", ends_at: null, attendance: null }, { id: "SES-nov15", starts_at: "2026-11-15T09:00:00-06:00", ends_at: null, attendance: null }],
        labels: { ...b1Capture().labels, "event:SES-bad": "Odd Event" } };
      for (const confirmed of [...BAD_ZONES, null]) {
        const t = text(renderToStaticMarkup(React.createElement(SystemFactsList, { capture, zone: confirmed })));
        expect(t).toContain("Odd Event, a time Ozzie couldn't read");
        expect(t).toContain("Live read from B1 Church");
      }
    }
  });

  it("the time zone question takes no bad zone as its answer, whatever the system or this Mac's storage says", () => {
    for (const zone of BAD_ZONES) {
      const t = text(renderToStaticMarkup(React.createElement(TimeZoneQuestion, { system: "b1", systemZone: zone, startsAt: "not a date", initial: zone, onConfirm: none })));
      expect(t).toContain("Which time zone does your church meet in?");
      if (zone) expect(t).not.toContain(`Use ${zone.replace(/_/gu, " ")}`);
    }
  });

  it("what this Mac keeps drops a zone it doesn't know and a date that isn't one", () => {
    const kept = readChurchSystem(JSON.stringify({ main: "b1", connection: { ...B1, zone: "Not/AZone", service_day: "2026-13-45" },
      genesis: { system: "genesis", church_id: "ORG-maple", church_name: null, zone: "A/".padEnd(300, "x") } }));
    expect(kept.connection).toMatchObject({ zone: null, service_day: null });
    expect(kept.genesis?.zone).toBeNull();
  });

  it("native's lists and church answers are checked before the page uses them", () => {
    expect(validChoices({ outcome: "ok", choices: [
      { id: "PLA1", day: "2026-11-22", name: "Sunday", shared: true },
      { id: "../x", day: "2026-11-22", name: null, shared: null },
      { id: "PLA2", day: "2026-13-45", name: null, shared: null },
      { id: "PLA3", day: "not a date", name: "x".repeat(500), shared: "yes" },
      { id: "PLA4", day: "2026-11-29", name: "x".repeat(500), shared: "yes" },
    ] })).toEqual({ outcome: "ok", choices: [{ id: "PLA1", day: "2026-11-22", name: "Sunday", shared: true }, { id: "PLA4", day: "2026-11-29", name: null, shared: null }] });
    expect(validChoices("nonsense")).toEqual({ outcome: "invalid-response", choices: [] });
    // B1 Church's kinds and ministries are ids of B1's: anything else is left out, and the list is still used.
    expect(validChoices({ outcome: "ok", watched_kind: "TYPsunday", watched_ministry: "MINworship", choices: [
      { id: "PLA1", day: "2026-12-06", name: "Dec 6, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" },
      { id: "PLA2", day: "2026-12-06", name: "Youth", shared: true, kind: "<b>x</b>", ministry: "a b" },
    ] })).toEqual({ outcome: "ok", watched_kind: "TYPsunday", watched_ministry: "MINworship", choices: [
      { id: "PLA1", day: "2026-12-06", name: "Dec 6, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" }, { id: "PLA2", day: "2026-12-06", name: "Youth", shared: true }] });
    expect(validChoices({ outcome: "ok", watched_kind: "a b", watched_ministry: "../x", choices: [] })).toEqual({ outcome: "ok", choices: [] });
    expect(validConnected({ outcome: "works", church: { id: "CHU0000cedar", name: "Cedar Hollow" } })).toEqual({ outcome: "works", church: { id: "CHU0000cedar", name: "Cedar Hollow" } });
    expect(validConnected({ outcome: "works", church: { id: "a b", name: "x" } })).toEqual({ outcome: "invalid-response", church: null });
    expect(validConnected({ outcome: "<b>bold</b>", church: null })).toEqual({ outcome: "invalid-response", church: null });
    expect(validConnected({ outcome: "key-refused", church: { id: "CHU0000cedar", name: "x" } })).toEqual({ outcome: "key-refused", church: null });
  });

  it("moves on to the next plan of the same B1 plan type, whatever the plans are named (live 2026-11-30)", () => {
    // B1 names a new plan by its date, so last week's name ("Nov 29, 2026") is never on a later plan: by name alone
    // Ozzie waited for ever on a Sunday that had passed. B1's own plan type says which plans are the same service.
    const nov29 = { name: "Nov 29, 2026", day: "2026-11-29" };
    const sundayType = { ...nov29, kind: "TYPsunday", ministry: "MIN1" };
    const next = (list: Parameters<typeof sameService>[0], watched: Parameters<typeof sameService>[1], today = "2026-11-30") =>
      nextOf(sameService(list, watched, "b1"), watched.name, today)?.id ?? null;
    // The day after the service the list still holds the watched plan itself (native lists from yesterday): it is
    // never its own "next one" (review H1).
    const listed = [
      { id: "PLAnov29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, kind: "TYPsunday", ministry: "MIN1" },
      { id: "PLAyouth", day: "2026-12-02", name: "Dec 2, 2026", shared: true, kind: "TYPyouth", ministry: "MIN1" },
      { id: "PLAdec06", day: "2026-12-06", name: "Dec 6, 2026", shared: true, kind: "TYPsunday", ministry: "MIN1" },
      { id: "PLAdec13", day: "2026-12-13", name: "Dec 13, 2026", shared: false, kind: "TYPsunday", ministry: "MIN1" },
    ];
    expect(sameService(listed, sundayType, "b1").map(c => c.id)).toEqual(["PLAdec06", "PLAdec13"]);
    expect(next(listed, sundayType)).toBe("PLAdec06");
    // East of Greenwich the page still counts the watched day as today for a while: the watched plan is still not it.
    expect(next(listed, sundayType, "2026-11-29")).toBe("PLAdec06");
    // Never another kind of plan, even a sooner one with the same name; none of the kind: Ozzie waits.
    expect(next([{ id: "PLAy", day: "2026-12-02", name: "Nov 29, 2026", shared: true, kind: "TYPyouth", ministry: "MIN1" }], sundayType)).toBeNull();
    expect(next(listed.slice(0, 2), sundayType)).toBeNull();
    // The type's next plan is its soonest, on any weekday: Christmas Eve is never skipped for the Sunday after.
    const christmas = [
      { id: "PLAdec27", day: "2026-12-27", name: "Dec 27, 2026", shared: true, kind: "TYPsunday" },
      { id: "PLAdec24", day: "2026-12-24", name: "Dec 24, 2026", shared: true, kind: "TYPsunday" },
    ];
    expect(next(christmas, { name: "Dec 20, 2026", day: "2026-12-20", kind: "TYPsunday", ministry: null }, "2026-12-21")).toBe("PLAdec24");
    // A week with a name of its own is never skipped for a later one with the usual name.
    const advent = [
      { id: "PLAdec06", day: "2026-12-06", name: "Advent Sunday", shared: true, kind: "TYPsunday" },
      { id: "PLAdec13", day: "2026-12-13", name: "Sunday Service", shared: true, kind: "TYPsunday" },
    ];
    expect(next(advent, { name: "Sunday Service", day: "2026-11-29", kind: "TYPsunday", ministry: null })).toBe("PLAdec06");
    // Two services of one type on the same day stay apart by name, never by which id sorts first (review M3).
    const twice = [
      { id: "PLAaaa11", day: "2026-12-06", name: "11am", shared: true, kind: "TYPsunday" },
      { id: "PLAzzz09", day: "2026-12-06", name: "9am", shared: true, kind: "TYPsunday" },
    ];
    expect(next(twice, { name: "9am", day: "2026-11-29", kind: "TYPsunday", ministry: null })).toBe("PLAzzz09");
    expect(next(twice, { name: "11am", day: "2026-11-29", kind: "TYPsunday", ministry: null })).toBe("PLAaaa11");
    // Watching the 9am plan, the 11am plan of the same day is not its next one.
    expect(next(twice, { name: "9am", day: "2026-12-06", kind: "TYPsunday", ministry: null }, "2026-12-07")).toBeNull();
  });

  it("a B1 plan with no plan type moves on within its ministry only to a plan with its name or on its weekday (review M1)", () => {
    // A ministry may hold several services: "Sunday AM" and "Wednesday PM" plans, none with a type, all named by date.
    const ministry = [
      { id: "PLAsun29", day: "2026-11-29", name: "Nov 29, 2026", shared: true, ministry: "MINworship" },
      { id: "PLAwed02", day: "2026-12-02", name: "Dec 2, 2026", shared: true, ministry: "MINworship" },
      { id: "PLAsun06", day: "2026-12-06", name: "Dec 6, 2026", shared: true, ministry: "MINworship" },
      { id: "PLAother", day: "2026-12-06", name: "Dec 6, 2026", shared: true, ministry: "MINkids" },
    ];
    const sunday = { name: "Nov 29, 2026", day: "2026-11-29", kind: null, ministry: "MINworship" };
    const next = (list: Parameters<typeof sameService>[0], watched: Parameters<typeof sameService>[1]) => nextOf(sameService(list, watched, "b1"), watched.name, "2026-11-30")?.id ?? null;
    expect(next(ministry, sunday)).toBe("PLAsun06");
    expect(next(ministry, { ...sunday, name: "Nov 25, 2026", day: "2026-11-25" })).toBe("PLAwed02");
    // Only the watched plan and the other weekday's plan are listed: Ozzie waits, and never takes Wednesday's for Sunday's.
    expect(next(ministry.slice(0, 2), sunday)).toBeNull();
    // Named by service: the name finds it, on any weekday.
    expect(next([{ id: "PLAsat", day: "2026-12-05", name: "Sunday AM", shared: true, ministry: "MINworship" }], { ...sunday, name: "Sunday AM" })).toBe("PLAsat");
    // The watched plan predates the church's plan types and the new ones have a type: which of them is this service is
    // asked once, even of one plan alone (review M1); once chosen, its plan type finds the weeks after it.
    expect(next([{ id: "PLAnew", day: "2026-12-06", name: "Dec 6, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" }], sunday)).toBeNull();
    // The church took up plan types after this plan was chosen, and two typed services meet that weekday: which one is
    // this service can't be told, so Ozzie waits, and doesn't skip to a later week either (issue 55).
    const typed = [
      { id: "PLAkids06", day: "2026-12-06", name: "Dec 6, 2026", shared: true, kind: "TYPkids", ministry: "MINworship" },
      { id: "PLAsund06", day: "2026-12-06", name: "Dec 6, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" },
      { id: "PLAsund13", day: "2026-12-13", name: "Dec 13, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" },
    ];
    expect(next(typed, sunday)).toBeNull();
    // That waiting would never end by itself, so Ozzie says which day it is stuck on and asks the person to choose,
    // never "hasn't found it yet" (review of 47ec6528).
    expect(unclearDay(typed, sunday, "2026-11-30")).toBe("2026-12-06");
    expect(waitingForNext("b1", sunday.name, "B1 Church", unclearDay(typed, sunday, "2026-11-30")))
      .toBe("B1 Church lists more than one plan on Sunday, December 6, and Ozzie can't tell which one is this service. In Settings, under Which service Ozzie watches, press Choose a different one, then Watch this one beside your service's plan. If the plans look the same there, give your service's plan its own name in B1 Church first.");
    // The day's one plan without a type, beside a typed one, may be a one-off with B1's own date name: asked (review M1).
    const mixed = [{ ...typed[0]! }, { id: "PLAplain06", day: "2026-12-06", name: "Dec 6, 2026", shared: true, ministry: "MINworship" }];
    expect(next(mixed, sunday)).toBeNull();
    expect(unclearDay(mixed, sunday, "2026-11-30")).toBe("2026-12-06");
    // Two without a type beside a typed one can't be told apart either.
    expect(unclearDay([...mixed, { ...mixed[1]!, id: "PLAplain06b" }], sunday, "2026-11-30")).toBe("2026-12-06");
    // An unclear day that has passed (the list still holds yesterday) never holds up the days after it.
    const after = [typed[0]!, typed[1]!, { id: "PLAplain13", day: "2026-12-13", name: "Dec 13, 2026", shared: true, ministry: "MINworship" }];
    expect(nextOf(sameService(after, sunday, "b1", "2026-12-07"), sunday.name, "2026-12-07")?.id).toBe("PLAplain13");
    expect(unclearDay(after, sunday, "2026-12-07")).toBeNull();
    // The day after it is asked about in its turn when it has a typed plan (review M1).
    expect(unclearDay(typed, sunday, "2026-12-07")).toBe("2026-12-13");
    // No unclear day where the watched plan's type is known, or with no types at all; plans of one type are asked about (review M1).
    expect(unclearDay(typed, { ...sunday, kind: "TYPsunday" }, "2026-11-30")).toBeNull();
    expect(unclearDay([typed[1]!, typed[2]!], sunday, "2026-11-30")).toBe("2026-12-06");
    expect(unclearDay(ministry, sunday, "2026-11-30")).toBeNull();
    // A clear earlier day is still taken.
    // A typed plan with the watched name beside another typed plan is asked about once (re-review L1′); alone, it is taken.
    expect(next([{ ...typed[0]!, name: "Kids" }, { ...typed[1]!, name: "Sunday AM" }], { ...sunday, name: "Sunday AM" })).toBeNull();
    expect(next([{ ...typed[1]!, name: "Sunday AM" }], { ...sunday, name: "Sunday AM" })).toBe("PLAsund06");
    expect(next([{ id: "PLAsun06b", day: "2026-12-06", name: "Dec 6, 2026", shared: true, ministry: "MINworship" }, { ...typed[0]!, day: "2026-12-13" }, typed[2]!], sunday)).toBe("PLAsun06b");
    // With no day kept for the watched plan, only its name can tell.
    expect(sameService(ministry, { ...sunday, day: null }, "b1").map(c => c.id)).toEqual(["PLAsun29"]);
    expect(sameService(ministry, { ...sunday, day: null, name: null }, "b1")).toEqual([]);
  });

  it("beside a plan with a plan type, no plan is taken for an untyped watched plan's series by its date name: Ozzie asks, once (review M1)", () => {
    // The watched plan predates the church's plan types. B1 names every new plan by its date, so a funeral nobody
    // renamed is "Dec 6, 2026" too, in the same style as the watched "Nov 29, 2026".
    const sunday = { name: "Nov 29, 2026", day: "2026-11-29", kind: null, ministry: "MINworship" };
    const sun = { id: "PLAsun", day: "2026-12-06", name: "Dec 6, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" };
    const plain = (name: string | null) => ({ id: "PLAplain06", day: "2026-12-06", name, shared: true, ministry: "MINworship" });
    const next = (list: ServiceChoice[], watched: WatchedService = sunday) => nextOf(sameService(list, watched, "b1", "2026-11-30"), watched.name, "2026-11-30")?.id ?? null;
    // The reviewer's probe: before, PLAplain06 (the funeral) was taken and nothing was asked.
    expect(next([sun, plain("Dec 6, 2026")])).toBeNull();
    expect(unclearAt([sun, plain("Dec 6, 2026")], sunday, "2026-11-30")).toEqual({ day: "2026-12-06", plans: 2 });
    for (const name of ["Funeral - Rowan Fictional", "Funeral Dec 6, 2026", null]) {
      expect(next([sun, plain(name)]), String(name)).toBeNull();
      expect(unclearDay([sun, plain(name)], sunday, "2026-11-30"), String(name)).toBe("2026-12-06");
    }
    // A lone plan with a plan type is asked about too, in words for one plan.
    expect(next([sun])).toBeNull();
    expect(unclearAt([sun], sunday, "2026-11-30")).toEqual({ day: "2026-12-06", plans: 1 });
    expect(waitingForNext("b1", sunday.name, "B1 Church", "2026-12-06", 1))
      .toBe("B1 Church lists one plan on Sunday, December 6, and Ozzie can't tell whether it is this service. If it is, in Settings, under Which service Ozzie watches, press Choose a different one, then Watch this one beside it. If it isn't, Ozzie looks past it once that day has passed.");
    // Asked once: the plan chosen has a plan type, and from then on its next one is found by it.
    const dec13 = { ...sun, id: "PLAsun13", day: "2026-12-13", name: "Dec 13, 2026" };
    expect(next([{ ...sun, id: "PLAkids", kind: "TYPkids" }, dec13], { ...sunday, name: "Dec 6, 2026", day: "2026-12-06", kind: "TYPsunday" })).toBe("PLAsun13");
    // A series the church named itself keeps its own name beside typed plans: that one plan is found by it.
    expect(next([sun, plain("Sunday AM")], { ...sunday, name: "Sunday AM" })).toBe("PLAplain06");
    // Only an untyped plan, or the day's only plan, is taken by the watched name beside typed plans (re-review L1′).
    expect(next([{ ...sun, name: "Sunday AM" }, { ...sun, id: "PLAkids", kind: "TYPkids", name: "Kids" }], { ...sunday, name: "Sunday AM" })).toBeNull();
    expect(next([{ ...sun, name: "Sunday AM" }], { ...sunday, name: "Sunday AM" })).toBe("PLAsun");
    // The re-review's probe: a typed kids plan also named "Sunday AM" beside the untyped series' date-named plan.
    const probe = [{ ...sun, id: "Pkids", day: "2026-12-13", kind: "TYPkids", name: "Sunday AM" }, { ...plain("Dec 13, 2026"), id: "Pseries", day: "2026-12-13" }];
    expect(next(probe, { ...sunday, name: "Sunday AM" })).toBeNull();
    expect(unclearDay(probe, { ...sunday, name: "Sunday AM" }, "2026-11-30")).toBe("2026-12-13");
    expect(next([sun, plain("Sunday AM"), { ...plain("Sunday AM"), id: "PLAplain06b" }], { ...sunday, name: "Sunday AM" })).toBeNull();
  });

  it("once the person chose an untyped plan beside typed ones, its later weeks are found beside typed plans without asking (review of M1)", () => {
    // Week 1: the watched plan has no plan type, and Sunday's ministry has a typed kids plan beside an untyped one: asked.
    const kids = (day: string) => ({ id: `PLAkids${day.slice(8)}`, day, name: `${day}`, shared: true, kind: "TYPkids", ministry: "MINworship" });
    const plain = (id: string, day: string, name: string) => ({ id, day, name, shared: true, ministry: "MINworship" });
    const week1 = [kids("2026-11-29"), plain("PLAsun29", "2026-11-29", "Nov 29, 2026")];
    // The person pressed Watch this one on the untyped plan: that is remembered with the watched service.
    expect(seriesBesideTyped(week1, week1[1]!)).toBe(true);
    // A typed plan chosen, a plan alone on its day, or one in another ministry: nothing to remember.
    expect(seriesBesideTyped(week1, week1[0]!)).toBe(false);
    expect(seriesBesideTyped([week1[1]!], week1[1]!)).toBe(false);
    expect(seriesBesideTyped([{ ...kids("2026-11-29"), ministry: "MINkids" }, week1[1]!], week1[1]!)).toBe(false);
    const chosen: WatchedService = { name: "Nov 29, 2026", day: "2026-11-29", kind: null, ministry: "MINworship", besideTyped: true };
    const next = (list: ServiceChoice[], watched: WatchedService = chosen) => nextOf(sameService(list, watched, "b1", "2026-11-30"), watched.name, "2026-11-30")?.id ?? null;
    // Week 2, the same shape: its one untyped plan named in the same date style is taken, with nothing asked.
    const week2 = [kids("2026-12-06"), plain("PLAsun06", "2026-12-06", "Dec 6, 2026")];
    expect(next(week2)).toBe("PLAsun06");
    expect(unclearAt(week2, chosen, "2026-11-30")).toBeNull();
    // A one-off named otherwise beside it changes nothing; another untyped plan with B1's date name (a funeral nobody
    // renamed), or no untyped plan in that style, is asked about.
    expect(next([...week2, plain("PLAfun06", "2026-12-06", "Funeral - Rowan Fictional")])).toBe("PLAsun06");
    expect(next([...week2, plain("PLAfun06", "2026-12-06", "Dec 6, 2026")])).toBeNull();
    expect(unclearAt([...week2, plain("PLAfun06", "2026-12-06", "Dec 6, 2026")], chosen, "2026-11-30")).toEqual({ day: "2026-12-06", plans: 3 });
    expect(next([kids("2026-12-06")])).toBeNull();
    expect(next([kids("2026-12-06"), plain("PLAfun06", "2026-12-06", "Funeral - Rowan Fictional")])).toBeNull();
    // Without that choice remembered, the same week is asked about (review M1).
    expect(next(week2, { ...chosen, besideTyped: false })).toBeNull();
    // Kept on this Mac with the church's watched service only when true; anything else is left out.
    const kept = (v: unknown) => readChurchSystem(JSON.stringify({ main: "b1", connection: { ...B1, untyped_series: v }, genesis: null })).connection;
    expect(kept(true)).toMatchObject({ untyped_series: true });
    for (const v of [false, "yes", 1, null]) expect(kept(v), String(v)).not.toHaveProperty("untyped_series");
  });

  it("the one-plan words are used only when B1 Church lists one plan that day in every ministry (re-review M2′)", () => {
    const sunday = { name: "Nov 29, 2026", day: "2026-11-29", kind: null, ministry: "MINworship" };
    const worship = { id: "PLAworship13", day: "2026-12-13", name: "Dec 13, 2026", shared: true, kind: "TYPsunday", ministry: "MINworship" };
    const kids = { id: "PLAkids13", day: "2026-12-13", name: "Dec 13, 2026", shared: true, kind: "TYPkids", ministry: "MINkids" };
    // The probe: one plan in the watched ministry, another in the kids ministry; Settings lists both, alike.
    expect(unclearAt([worship, kids], sunday, "2026-11-30")).toEqual({ day: "2026-12-13", plans: 2 });
    expect(unclearAt([worship], sunday, "2026-11-30")).toEqual({ day: "2026-12-13", plans: 1 });
    // Plans of other days don't count.
    expect(unclearAt([worship, { ...kids, day: "2026-12-16" }], sunday, "2026-11-30")).toEqual({ day: "2026-12-13", plans: 1 });
  });

  it("on a day with no plan types, an untyped watched plan's series is the one plan named in its style, or by its own name (review M2)", () => {
    const sunday = { name: "Nov 29, 2026", day: "2026-11-29", kind: null, ministry: "MINworship" };
    const plan = (id: string, name: string | null, day = "2026-12-06") => ({ id, day, name, shared: true, ministry: "MINworship" });
    const next = (list: ServiceChoice[], watched: WatchedService = sunday) => nextOf(sameService(list, watched, "b1", "2026-11-30"), watched.name, "2026-11-30")?.id ?? null;
    const asked = (list: ServiceChoice[], watched: WatchedService = sunday) => unclearAt(list, watched, "2026-11-30");
    // The reviewer's probe: before, the funeral was taken because its id sorts first.
    expect(next([plan("PLA1funeral", "Funeral - Rowan Fictional"), plan("PLA2series", "Dec 6, 2026")])).toBe("PLA2series");
    expect(asked([plan("PLA1funeral", "Funeral - Rowan Fictional"), plan("PLA2series", "Dec 6, 2026")])).toBeNull();
    // A lone one-off on the weekday, or one with no name: asked about, never taken.
    expect(next([plan("PLA1funeral", "Funeral - Rowan Fictional")])).toBeNull();
    expect(asked([plan("PLA1funeral", "Funeral - Rowan Fictional")])).toEqual({ day: "2026-12-06", plans: 1 });
    expect(asked([plan("PLA1", null)])).toEqual({ day: "2026-12-06", plans: 1 });
    // Two named in its style (a funeral nobody renamed beside the series): which is which can't be told.
    expect(next([plan("PLA1funeral", "Dec 6, 2026"), plan("PLA2series", "Dec 6, 2026")])).toBeNull();
    expect(asked([plan("PLA1funeral", "Dec 6, 2026"), plan("PLA2series", "Dec 6, 2026")])).toEqual({ day: "2026-12-06", plans: 2 });
    // The ordinary weekly series moves on with nothing asked, week after week; another date style is not it.
    expect(next([plan("PLAdec06", "Dec 6, 2026"), plan("PLAdec13", "Dec 13, 2026", "2026-12-13")])).toBe("PLAdec06");
    expect(next([plan("PLAdec13", "Dec 13, 2026", "2026-12-13")], { ...sunday, name: "Dec 6, 2026", day: "2026-12-06" })).toBe("PLAdec13");
    expect(asked([plan("PLAdec06", "Dec 6, 2026")])).toBeNull();
    expect(next([plan("PLAdec06", "12/6/2026")])).toBeNull();
    expect(next([plan("PLAdec06", "12/6/2026")], { ...sunday, name: "11/29/2026" })).toBe("PLAdec06");
    // A series the church renamed is found by its own name, every week, with nothing asked; anything else on that day is asked about.
    const am = { ...sunday, name: "Sunday AM" };
    expect(next([plan("PLA1funeral", "Funeral - Rowan Fictional"), plan("PLA2am", "Sunday AM")], am)).toBe("PLA2am");
    expect(asked([plan("PLA2am", "Sunday AM")], am)).toBeNull();
    expect(next([plan("PLA2dec", "Dec 6, 2026")], am)).toBeNull();
    expect(next([plan("PLA2am", "Sunday AM"), plan("PLA3am", "Sunday AM")], am)).toBeNull();
    // With no name kept, nothing is taken.
    expect(next([plan("PLAdec06", "Dec 6, 2026")], { ...sunday, name: null })).toBeNull();
    // Breeze has no ministry or plan type: its events are still found by the service's name, as before.
    const events = [{ id: "E1", day: "2026-12-06", name: "Funeral - Rowan Fictional", shared: null }, { id: "E2", day: "2026-12-06", name: "Sunday Worship", shared: null }];
    expect(nextOf(sameService(events, { name: "Sunday Worship", day: "2026-11-29", kind: null, ministry: null }), "Sunday Worship", "2026-11-30")?.id).toBe("E2");
  });

  it("two of the same name on one day are told apart by the watched service's start time where both are known (issue 55)", () => {
    // Breeze: the 9:00 and the 11:00 "Sunday Worship" of one Sunday; the ids sort the other way round from the times.
    const dec06 = [
      { id: "E900zzz", day: "2026-12-06", name: "Sunday Worship", shared: null, time: "09:00" },
      { id: "E1100aa", day: "2026-12-06", name: "Sunday Worship", shared: null, time: "11:00" },
    ];
    const watched = { name: "Sunday Worship", day: "2026-11-29", kind: null, ministry: null };
    const next = (list: ServiceChoice[], time: string | null) => nextOf(sameService(list, watched), watched.name, "2026-11-30", time)?.id ?? null;
    expect(next(dec06, "09:00")).toBe("E900zzz");
    expect(next(dec06, "11:00")).toBe("E1100aa");
    // Its start time not known, or none of that day's at it, or their times not known: the first by id, as before.
    expect(next(dec06, null)).toBe("E1100aa");
    expect(next(dec06, "10:30")).toBe("E1100aa");
    expect(next(dec06.map(x => ({ ...x, time: null })), "09:00")).toBe("E1100aa");
    // The time only tells apart those the name left: never a sooner day's one, never another name at that time.
    expect(next([...dec06, { id: "E0", day: "2026-12-13", name: "Sunday Worship", shared: null, time: "11:00" }], "11:00")).toBe("E1100aa");
    const renamed = [{ id: "E1", day: "2026-12-06", name: "Carols", shared: null, time: "09:00" }, { id: "E2", day: "2026-12-06", name: "Sunday Worship", shared: null, time: "11:00" }];
    expect(nextOf(renamed, "Sunday Worship", "2026-11-30", "09:00")?.id).toBe("E2");
    // B1 Church lists no plan's time: two plans of one name and day stay apart by id, as before.
    const plans = [{ id: "PLAb", day: "2026-12-06", name: "Dec 6, 2026", shared: true, kind: "TYPsunday" }, { id: "PLAa", day: "2026-12-06", name: "Dec 6, 2026", shared: true, kind: "TYPsunday" }];
    expect(nextOf(plans, "Dec 6, 2026", "2026-11-30", "09:00")?.id).toBe("PLAa");
  });

  it("the watched service's start time: the list's own clock for it, else the last check's start in the church's zone (issue 55)", () => {
    const listed = [{ id: "E1", day: "2026-11-29", name: "Sunday Worship", shared: null, time: "11:00" }];
    const held = { church: { time_zone: "America/New_York" }, service: { id: "E1", starts_at: "2026-11-29T14:00:00Z" } };
    // The list's clock is the church's own, as Breeze writes it.
    expect(watchedClock(listed, "E1", held, null)).toBe("11:00");
    // Not in the list (its day is more than a day past): the last check of it, on the church's clock.
    expect(watchedClock([], "E1", held, null)).toBe("09:00");
    // The zone the person confirmed comes first (B1 Church asks it).
    expect(watchedClock([], "E1", held, "America/Chicago")).toBe("08:00");
    expect(watchedClock([], "E1", { ...held, service: { id: "E1", starts_at: "2026-11-29T23:30:00Z" } }, null)).toBe("18:30");
    // A check of another service, no check, no zone, or a zone Ozzie doesn't know: not known.
    expect(watchedClock([], "E2", held, null)).toBeNull();
    expect(watchedClock([], "E1", null, null)).toBeNull();
    expect(watchedClock([], "E1", { ...held, church: { time_zone: null } }, null)).toBeNull();
    expect(watchedClock([], "E1", held, "Not/AZone")).toBeNull();
    expect(watchedClock([{ ...listed[0]!, time: null }], "E1", null, null)).toBeNull();
  });

  it("with neither a plan type nor a ministry known, the next one is found by the service's own name", () => {
    const events = [{ id: "E1", day: "2026-12-06", name: "Sunday Worship", shared: null }, { id: "E2", day: "2026-12-06", name: "Potluck", shared: null }];
    const unknown = { day: "2026-11-29", kind: null, ministry: null };
    expect(sameService(events, { ...unknown, name: "Sunday Worship" }).map(c => c.id)).toEqual(["E1"]);
    expect(sameService(events, { ...unknown, name: "Nov 29, 2026" }, "b1")).toEqual([]);
    // No name kept either: Breeze's events are all taken, as before; for B1 Church Ozzie waits.
    expect(sameService(events, { ...unknown, name: null }, "breeze")).toHaveLength(2);
    expect(sameService(events, { ...unknown, name: null }, "b1")).toEqual([]);
    // The waiting lines: B1's says what Ozzie found and never a plan's name; Breeze's is as it was.
    expect(waitingForNext("b1", "Nov 29, 2026", "B1 Church")).toBe("Ozzie hasn't found the next plan for this service in B1 Church yet. It looks again each time it checks.");
    expect(waitingForNext("breeze", "Sunday Worship", "Breeze")).toBe("No upcoming Sunday Worship event is listed in Breeze yet. Ozzie looks again each time it checks.");
    expect(waitingForNext("breeze", null, "Breeze")).toBe("No upcoming event is listed in Breeze yet. Ozzie looks again each time it checks.");
  });
});

describe("a check that builds no service check, and answers not read whole (final review M1, M3)", () => {
  it("says why in place of \"hasn't been checked yet\", on the service's page and in first run", async () => {
    expect(refusalLine("breeze", "no-roles")).toContain("Ozzie found no roles for this service in Breeze.");
    expect(refusalLine("b1", "no-service")).toBe("Ozzie couldn't read this service's times from B1 Church, so it couldn't check it. Check B1 Church again in a moment; What happened lists which read didn't finish.");
    expect(refusalLine("b1", null)).toBeNull();
    const t = text(renderToStaticMarkup(React.createElement(SystemWordsContext.Provider, { value: systemWords("breeze") }, React.createElement(SundayPage, {
      brief: null, names: {}, busy: false, problem: "", sender: "", connected: true, hasRecording: false, configured: true, canReword: false, decisions: [],
      onDecisions: none, operations: null, onCheck: none, onRecording: none, onExample: none, uncheckedLine: refusalLine("breeze", "no-roles"),
    }))));
    expect(t).toContain("Ozzie found no roles for this service in Breeze.");
    expect(t).not.toContain("hasn't been checked yet");
    const app = await mount(React.createElement(SystemService, {
      connection: BREEZE, onConnection: none, nowMs: Date.parse(NOW), aiOffered: true, onNext: none,
      list: async () => ({ outcome: "ok", choices: [] }), read: async () => "ok", result: null, day: dayWords(null, null), refusal: refusalLine("breeze", "no-roles"),
    }));
    expect(dom.seen()).toContain("Ozzie found no roles for this service in Breeze.");
    expect(dom.button("Go to Today")).not.toBeNull();
    await app.unmount();
  });

  it("never says nobody is scheduled when who is scheduled wasn't read whole", async () => {
    const capture = b1Capture({ assignments: [], reads: readsOf(B1_READS, { "b1.assignments": "timeout" }) });
    const result = resultOf(capture);
    const app = await mount(React.createElement(SystemService, {
      connection: B1, onConnection: none, nowMs: Date.parse(NOW), aiOffered: true, onNext: none,
      list: async () => ({ outcome: "ok", choices: [] }), read: async () => "ok", result, day: result.brief.day!,
    }));
    expect(dom.seen()).not.toContain("Nobody is scheduled");
    expect(dom.seen()).toContain("Part of Sunday couldn't be checked");
    await app.unmount();
  });
});

/**
 * The same capture, read at seven minutes to the hour. When Ozzie checked is said on this Mac's clock, so the fixture's
 * 3:00 PM UTC check is 12:00 AM on a Mac in Tokyo: a true time, and not what the midnight checks below are about (an
 * untimed service, role or event said as midnight). Seven to the hour is never on the hour in any zone (every offset is a
 * whole, half or three-quarter hour), so any 12:00 AM left is one said of something with no time.
 */
const offTheHour = <C extends { started_at: string; completed_at: string; reads: { checked_at: string }[] }>(c: C): C =>
  ({ ...c, started_at: "2026-11-20T14:52:58Z", completed_at: "2026-11-20T14:53:04Z", reads: c.reads.map(r => ({ ...r, checked_at: "2026-11-20T14:53:00Z" })) });

describe("a Breeze service, as the live test church showed it (round 4)", () => {
  const capture = breezeUntimedCapture();
  const sunday = (c = capture) => text(renderToStaticMarkup(React.createElement(SystemWordsContext.Provider, { value: systemWords("breeze") }, React.createElement(SundayPage, {
    brief: resultOf(c, null).brief, names: c.names, busy: false, problem: "", sender: "Pat", connected: true, hasRecording: false, configured: true,
    canReword: false, decisions: [], onDecisions: none, operations: null, onCheck: none, onRecording: none, onExample: none, openInPlanningCenter: null,
  }))));

  it("says once that Breeze shares no number needed, never that part couldn't be checked, and who said yes, hasn't answered or said no", () => {
    const t = sunday();
    // The facts first, adding up to the whole; the limit on a quieter line of its own (round 5).
    expect(t).toContain("4 people are listed: 2 said yes, 1 hasn't answered, 1 said no. 1 thing is worth a look.");
    expect(t).toContain("Breeze doesn't share how many people each role needs, so Ozzie can't say whether this Sunday is covered.");
    expect(t).not.toMatch(/couldn't be checked|isn't a full picture/u);
    expect(t).toContain("Greeter : Wren Fictional hasn't answered yet.");
    expect(t).toContain("Usher : Sam Fictional said yes; Lee Fictional said no.");
    expect(t).toContain("Sound : Ivy Fictional said yes.");
    expect(t).toContain("On the service with no role: Kit Fictional.");
    expect(t).toContain("All 3 roles, and who answered");
    // Said as the page's second line, and once in What I didn't check; never beside each role.
    expect(t.match(/Breeze doesn't share how many people each role needs/gu)).toHaveLength(2);
    // Someone with no role is said once, in the card (round 5).
    expect(t.match(/with no role|without a role/gu)).toHaveLength(1);
    // The rarer limits are folded under their own line.
    expect(t).toContain("More that Ozzie can't see in Breeze");
    expect(t.match(/Breeze doesn't share how many people each role needs, so Ozzie can't say whether a role is full/gu)).toHaveLength(1);
  });

  it("a read that truly failed is named, with what to do", () => {
    const failed = breezeUntimedCapture({ reads: capture.reads.map(r => r.read === "breeze.volunteers" ? { ...r, outcome: "timeout" as const } : r) });
    const t = text(renderToStaticMarkup(React.createElement(SystemWordsContext.Provider, { value: systemWords("breeze") }, React.createElement(SundayPage, {
      brief: resultOf(failed, null).brief, names: failed.names, busy: false, problem: "", sender: "Pat", connected: true, hasRecording: false, configured: true,
      canReword: false, decisions: [], onDecisions: none, operations: null, onCheck: none, onRecording: none, onExample: none, openInPlanningCenter: null,
    }))));
    expect(t).toContain("Part of this Sunday couldn't be checked.");
    expect(t).toContain("Breeze didn't give Ozzie every part this time. What's missing, and what to do, is listed below.");
    expect(t).toContain("Who is scheduled: took too long. Check Breeze again in a moment.");
  });

  it("the pending card offers a reminder, worded so it never claims a request was sent (round 5)", () => {
    expect(sunday()).toContain("Prepare a reminder");
    const pending = resultOf(capture, null).brief.findings.find(f => f.kind === "pending")!;
    expect(canRemind(pending)).toBe(true);
    expect(reminderDraft(pending, "2026-11-22").text).toContain("Breeze has you down to serve as [Role] on Sunday, November 22, with no answer yet.");
    // Planning Center's rule is unchanged: only a request it shows as sent.
    const { source: _ignored, ...planningCenter } = pending;
    void _ignored;
    expect(canRemind(planningCenter)).toBe(false);
  });

  it("never prints midnight for an event with no time of day", () => {
    for (const zone of ["America/Chicago", "Asia/Tokyo", "Pacific/Auckland", "UTC"]) {
      const t = inZone(zone, () => sunday(offTheHour(capture)));
      expect(t, zone).not.toMatch(/12:00\s?AM/u);
      expect(t, zone).toContain("Greeter · this Sunday");
    }
  });

  it("the first result says the same, and never calls the service covered", async () => {
    const app = await mount(React.createElement(SystemService, {
      connection: { ...BREEZE, church_id: "perlandera", service_id: "90001" }, onConnection: none, nowMs: Date.parse(NOW), aiOffered: true, onNext: none,
      list: async () => ({ outcome: "ok", choices: [{ id: "90001", day: "2026-11-22", name: "Event Location limit", shared: null }] }),
      read: async () => "ok", result: resultOf(capture, null), day: dayWords(null, null),
    }));
    await new Promise(r => setTimeout(r, 0));
    expect(dom.seen()).toContain("4 people are listed: 2 said yes, 1 hasn't answered, 1 said no.");
    expect(dom.seen()).toContain("Breeze doesn't share how many people each role needs, so Ozzie can't say whether");
    expect(dom.seen()).toContain("1 person is listed on this service without a role.");
    expect(dom.seen()).not.toContain("Everything Ozzie checks is covered");
    expect(dom.seen()).not.toContain("couldn't be checked");
    await app.unmount();
  });

  it("the first result never calls covered a check read in part with nothing to show for it (Codex review 7, sweep)", async () => {
    // As with a blockout whose times can't be read: the check is read in part, with no Worth a look finding and no failed read.
    const whole = resultOf(capture, null), shown = { ...whole, counts: { decisions: 0, looks: 0 }, lines: [], brief: { ...whole.brief, findings: [], roster: undefined, sources: { ...whole.brief.sources, failed: [] } } };
    const said = async (partial: boolean) => {
      const app = await mount(React.createElement(SystemService, {
        connection: { ...BREEZE, church_id: "perlandera", service_id: "90001" }, onConnection: none, nowMs: Date.parse(NOW), aiOffered: true, onNext: none,
        list: async () => ({ outcome: "ok", choices: [{ id: "90001", day: "2026-11-22", name: "Event Location limit", shared: null }] }),
        read: async () => "ok", result: { ...shown, brief: { ...shown.brief, ...(partial ? { partial: true as const } : { partial: undefined }) } } as never, day: dayWords(null, null),
      }));
      await new Promise(r => setTimeout(r, 0));
      const seen = dom.seen();
      await app.unmount();
      return seen;
    };
    expect(await said(false)).toContain("Everything Ozzie checks is covered");
    const part = await said(true);
    expect(part).toContain("Nothing in what Ozzie could read needs a decision");
    expect(part).not.toContain("Everything Ozzie checks is covered");
  });
});

describe("Also read, redesigned for every system (round 4)", () => {
  const many = breezeUntimedCapture({
    groups: Array.from({ length: 10 }, (_, i) => ({ id: `T${i}`, members: null })),
    events: Array.from({ length: 20 }, (_, i) => ({ id: `E${i}`, starts_at: "2026-11-22T00:00:00-06:00", ends_at: null, attendance: null })),
    forms: Array.from({ length: 20 }, (_, i) => ({ id: `F${i}`, submissions: i < 5 ? i + 1 : null })),
    labels: {
      ...breezeUntimedCapture().labels,
      ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`group:T${i}`, `Tag ${i}`])),
      ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`event:E${i}`, `Event ${i}`])),
      ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`form:F${i}`, `Form ${i}`])),
    },
  });
  const list = (capture = many) => text(renderToStaticMarkup(React.createElement(SystemFactsList, { capture, zone: null })));
  /** As `list`, read at seven to the hour (offTheHour) and shown on a Mac in each zone: an untimed event is never said as midnight. */
  const untimedNeverMidnight = () => {
    for (const zone of ["America/Chicago", "Asia/Tokyo", "Pacific/Auckland", "UTC"]) expect(inZone(zone, () => list(offTheHour(many))), zone).not.toMatch(/12:00\s?AM/u);
  };

  it("is one folded line, with what it read in counts", () => {
    const html = renderToStaticMarkup(React.createElement(SystemFactsList, { capture: many, zone: null }));
    expect(html.startsWith("<details")).toBe(true);
    expect(html).not.toMatch(/<details[^>]* open/u);
    expect(text(html)).toContain("Also read from Breeze: 10 tags, 20 events in the next four weeks, 20 forms");
  });

  it("lists only what Ozzie has, says each limit once, and caps long lists", () => {
    const t = list();
    expect(t).not.toMatch(/doesn't read this number|didn't count this one/u);
    expect(t.match(/Ozzie doesn't read how many people have each tag from Breeze yet\./gu)).toHaveLength(1);
    expect(t.match(/Ozzie counts entries for the 5 newest Breeze forms\./gu)).toHaveLength(1);
    expect(t.match(/Ozzie counts the people checked in by name only for the service it watches, once it has ended\./gu)).toHaveLength(1);
    // Tag names on one wrapped line; five events shown, then Show all; counted forms with their counts.
    expect(t).toContain("Tag 0, Tag 1, Tag 2");
    expect(t).toContain("Event 0, Sun, Nov 22");
    expect(t).not.toContain("Event 5,");
    expect(t).toContain("Show all 20");
    expect(t).toContain("Form 4: 5 entries");
    untimedNeverMidnight();
  });

  it("a list read cut short still lists what it read, says so once, and is counted as \"at least\" (review of round 4, L3)", () => {
    const cut = { ...many, reads: many.reads.map(r => r.read === "breeze.forms" ? { ...r, outcome: "truncated" as const } : r) };
    const t = list(cut);
    expect(t).toContain("Also read from Breeze: 10 tags, 20 events in the next four weeks, at least 20 forms");
    expect(t).toContain("Ozzie read only part of this from Breeze.");
    expect(t).toContain("Form 4: 5 entries");
    // B1 Church's forms are always cut by design: listed, with why, never as the church's whole list.
    const b1 = text(renderToStaticMarkup(React.createElement(SystemFactsList, { capture: b1Capture({ reads: readsOf(B1_READS, { "b1.forms": "truncated" }) }), zone: "America/Chicago" })));
    expect(b1).toContain("Ozzie sees only the forms the person who made the key can manage.");
    expect(b1).toContain("Serve Sign-up");
    expect(b1).toMatch(/at least 1 form\b/u);
  });

  it("B1 Church and Genesis read the same way: counts where known, names otherwise", () => {
    const b1 = text(renderToStaticMarkup(React.createElement(SystemFactsList, { capture: b1Capture(), zone: "America/Chicago" })));
    expect(b1).toContain("Also read from B1 Church:");
    expect(b1).not.toMatch(/doesn't read this number/u);
  });
});

describe("the event Ozzie picks by itself on Breeze (round 4)", () => {
  const day = [
    { id: "6001", day: "2026-11-22", name: "Event Location limit", shared: null },
    { id: "6002", day: "2026-11-22", name: "Breeze Sunday", shared: null, time: "09:35" },
    { id: "6003", day: "2026-11-22", name: "Youth Night", shared: null, time: "18:00" },
    { id: "6004", day: "2026-11-29", name: "Advent One", shared: null, time: "09:00" },
  ];

  it("prefers the one with people on it, then one with a start time, then a name like a service, and says how many there were", () => {
    expect(pickService(day.map(c => ({ ...c, people: c.id === "6003" ? 4 : 0 })), "2026-11-21")).toEqual({ choice: { ...day[2], people: 4 }, sameDay: 3, because: "people" });
    // Not every event that day counted (native counts at most 4): people never decide, so an uncounted service isn't lost.
    const five = [...day.slice(0, 3).map(c => ({ ...c, people: c.id === "6003" ? 12 : 1 })), { id: "6005", day: "2026-11-22", name: "Worship Service", shared: null, time: "10:30" }];
    expect(pickService(five, "2026-11-21")).toMatchObject({ choice: { id: "6002" }, because: "time" });
    expect(pickService(five.map(c => c.id === "6002" ? { ...c, time: null } : c), "2026-11-21")).toMatchObject({ choice: { id: "6005" }, because: "time" });
    // No counts (more than native counts, or the count failed): the timed ones first, the earliest of them.
    expect(pickService(day, "2026-11-21")).toMatchObject({ choice: { id: "6002" }, sameDay: 3, because: "time" });
    expect(pickService([{ id: "1", day: "2026-11-22", name: "Fellowship Lunch", shared: null }, { id: "2", day: "2026-11-22", name: "Sunday Worship", shared: null }], "2026-11-21"))
      .toMatchObject({ choice: { id: "2" }, because: "name" });
    // One that day: as before.
    expect(pickService([day[3]!], "2026-11-21")).toEqual({ choice: day[3], sameDay: 1, because: "first" });
    expect(pickService(day, "2026-12-01")).toBeNull();
  });

  it("says the time of day only when the event has one, never midnight", () => {
    expect(clockWords("09:35")).toBe("9:35 AM");
    expect(clockWords("18:00")).toBe("6:00 PM");
    expect(clockWords("00:30")).toBe("12:30 AM");
    expect(clockWords(null)).toBeNull();
    expect(choiceLine(day[1]!)).toBe("Sunday, November 22 at 9:35 AM · Breeze Sunday");
    expect(choiceLine(day[0]!)).toBe("Sunday, November 22 · Event Location limit");
  });

  it("the first result names how many there were that day and offers the others as a real button", async () => {
    const choices = day.map(c => ({ ...c, people: c.id === "6002" ? 2 : 0 }));
    const Host = () => {
      const [connection, setConnection] = React.useState<SystemConnection>({ ...BREEZE, church_id: "perlandera", service_id: null, service_day: null, service_name: null, result_seen: false });
      return React.createElement(SystemService, { connection, onConnection: setConnection, nowMs: Date.parse(NOW), aiOffered: true, onNext: none,
        list: async () => ({ outcome: "ok", choices }), read: async () => "ok", result: null, day: dayWords(null, null) });
    };
    const app = await mount(React.createElement(Host));
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    expect(dom.seen()).toContain("Ozzie found 3 events on Sunday, November 22. It picked Breeze Sunday at 9:35 AM, the one with the most people listed on it.");
    expect(dom.button("Choose a different one")).not.toBeNull();
    await app.unmount();
  });
});

describe("What can you do? before anything is chosen (release review L5)", () => {
  it("says no system by name on a fresh Mac, and Planning Center's own list is unchanged", () => {
    const fresh = helpFor(NOT_CHOSEN);
    expect(fresh.intro).toBe("Here is what Ozzie can do for you, from what it reads in your church's system:");
    expect(fresh.first).toMatch(/^To start, choose what your church uses in Settings, or open the fictional example/u);
    expect(`${fresh.intro} ${fresh.never} ${fresh.first}`).not.toContain("Planning Center");
    expect(helpFor(systemWords("planning-center"))).toBe(HELP);
  });
});

describe("Also read Genesis as seen live (2026-11-19)", () => {
  it("says no attendance for an event to come, a form's slug readably, and no names promise it doesn't need", () => {
    const capture = factsCapture("genesis", {
      church: { id: "ORG-maple", time_zone: "America/New_York" }, completed_at: "2026-11-25T17:00:00Z",
      events: [{ id: "picnic", starts_at: "2026-12-02T11:00:00-05:00", ends_at: "2026-12-02T14:00:00-05:00", attendance: 0 },
        { id: "dinner", starts_at: "2026-11-24T18:00:00-05:00", ends_at: "2026-11-24T20:00:00-05:00", attendance: 31 }],
      forms: [{ id: "FRMv", submissions: 18 }],
      labels: { ...factsCapture("genesis").labels, "event:picnic": "Spring Family Picnic", "event:dinner": "Harvest Dinner", "form:FRMv": "visitor-connection-card" },
    });
    const t = text(renderToStaticMarkup(React.createElement(SystemFactsList, { capture, zone: "America/New_York", folded: false })));
    // The picnic to come: its day and time, then straight on to the next event, with nothing about attendance.
    expect(t).toContain("Spring Family Picnic, Wed, Dec 2, 11:00 AM Harvest Dinner");
    expect(t).not.toContain("0 attended");
    expect(t).toContain("Harvest Dinner, Tue, Nov 24, 6:00 PM: 31 attended");
    expect(t).toContain("Visitor connection card: 18 entries");
    expect(t).not.toContain("visitor-connection-card");
    expect(t).not.toContain("hasn't happened");
    // Genesis's key reads no People: no promise about names it never reads; B1 Church and Breeze keep theirs.
    expect(systemPromises("genesis")).toContain("Ozzie reads no one's name from Genesis.");
    expect(systemPromises("genesis").join(" ")).not.toContain("stand-ins");
    for (const system of ["b1", "breeze"] as const) expect(systemPromises(system).join(" ")).toContain("The AI sees stand-ins instead.");
    expect(howToConnect("genesis")).toContain("Untick Read for People, which Genesis ticks for you: Ozzie doesn't read anyone's name from Genesis.");
  });
});

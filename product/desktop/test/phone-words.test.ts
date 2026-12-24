// The phone pass (issue 76, docs/planning/mobile-basics.md section 4 "Phone pass"): each sentence that names a Mac has a
// phone form, and the Mac's form stays word for word. Each pair is pinned here; the whole app on a phone is walked in
// phone-sweep-app.test.ts.
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})), Channel: class {} }));
import { markPhone, phoneKind } from "../src/phone.js";
import { onDevice, onDeviceStore, onThisDevice, onThisPhone, ozzieListedAs, PHONE_STORE, ThisDevice, thisDevice, PHONE_STORE_AGAIN, REMOVE_KEY_PHONE, staysOnPhone } from "../src/phone-words.js";
import { disconnectNote, leftBehindCopy, onDeviceSaid, switchProblem as churchSwitchProblem } from "../src/connection.js";
import { setupRows, type CheckFacts, type SetupKnown } from "../src/check-setup.js";
import { confirmUndoEnds, HISTORY_WHO, HISTORY_WHO_PHONE, switchBody, switchProblem } from "../src/planning-center-changes.js";
import { calendarsHow, CALENDARS_HOW } from "../src/calendar-settings.js";
import { LINK_PROBLEMS, onThisCalendarDevice } from "../src/calendars.js";
import { onThisListDevice } from "../src/church-link-form.js";
import { FIRST_RUN, readsShown } from "../src/first-run-screens.js";
import { SHARE_HELP, SHARE_MARK_HELP } from "../src/sunday-page.js";
import { noticedTitle, onlyWhile, ONLY_WHILE, ONLY_WHILE_PHONE, purposeText, reportText } from "../src/responsibility-words.js";
import { allPromises, introPromises, promise } from "../src/promises.js";
import { CARDS_POINTER, CARDS_POINTER_PHONE } from "../src/ask-panel.js";
import { CHOOSE, CHOOSE_PHONE } from "../src/system-setup.js";
import { MAC_MEANS_PHONE, saysMac } from "../src/procedure-text.js";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AiChoice } from "../src/ai-choice.js";
import { CHOICE, NEEDS_AI } from "../src/ai-words.js";
import { finishItems } from "../src/finish-list.js";
import { HELP } from "../src/harness-words.js";
import { helpFor, HELP_TRY_PHONE } from "../src/ask-panel.js";
import { introSteps, INTRO } from "../src/first-run-screens.js";
import { systemWords } from "../src/church-system.js";
import { CHECK_SETUP_BODY_PHONE, CONNECTION_HOW, CONNECTION_HOW_PHONE, SETTINGS_LEDE_PHONE, settingsSections } from "../src/connection-page.js";
import { SETTINGS_BANNER_ON, SETTINGS_BANNER_ON_PHONE, SIDEBAR_ON, SIDEBAR_ON_PHONE } from "../src/planning-center-changes.js";
import { SERVICE_PROBLEM } from "../src/your-service.js";
import { REMOVE_GENESIS_KEY_PHONE } from "../src/phone-words.js";
import { FORGET_ALL, FORGET_ALL_PHONE, FORGET_CONFIRM_PHONE, LISTS_PRIVATE_PHONE, LISTS_STAYS, LISTS_STAYS_PHONE, LISTS_WHEN, LISTS_WHEN_PHONE } from "../src/church-lists-page.js";
import { SOURCE_PROBLEMS } from "../../../core/src/sources/words.js";
import { CALENDARS_BODY_PHONE } from "../src/calendar-settings.js";
import { TODAY_HOW, todayHow } from "../src/calendar-today.js";
import { connectFailure, FAILURE_TEXT as FIRST_RUN_FAILURE, FAILURE_TEXT_PHONE as FIRST_RUN_FAILURE_PHONE } from "../src/first-run-state.js";
import { connectionProblem } from "../src/connection.js";
import { adminMessage, choicesProblem, sundayProblem } from "../src/sunday-source.js";
import { productsAdminMessage } from "../src/read-more.js";
import { stopQuestion } from "../src/watch-another.js";
import { aiText, localSteps } from "../src/harness-words.js";
import { BRIEFING_PHONE } from "../src/briefing.js";

const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
const asPhone = () => markPhone({ classList: { add: () => {} } }, PIXEL);
/** An Android tablet's page: the same web view, on a screen at least 600 dp wide whichever way it is held. */
const asTablet = (size = { width: 1280, height: 800 }) => markPhone({ classList: { add: () => {} } }, PIXEL, size);
const asIphone = () => markPhone({ classList: { add: () => {} } }, IPHONE);
afterEach(() => { markPhone({ classList: { add: () => {} } }, MAC); });

describe("the shared helper (phone-words.ts)", () => {
  it("says this Mac on a Mac and this phone on a phone, and leaves a Mac sentence as it is", () => {
    expect([thisDevice(), ThisDevice(), ozzieListedAs(), onDevice("mac", "phone")]).toEqual(["this Mac", "This Mac", "Ozzie for Mac", "mac"]);
    const mac = "It stays on this Mac. This Mac keeps it in this Mac's Keychain.";
    expect(onThisDevice(mac)).toBe(mac);
    expect(onDeviceStore(mac)).toBe(mac);
    asPhone();
    expect([thisDevice(), ThisDevice(), ozzieListedAs(), onDevice("mac", "phone")]).toEqual(["this phone", "This phone", "Ozzie for phones", "phone"]);
    expect(onThisDevice(mac)).toBe("It stays on this phone. This phone keeps it in this phone's Keychain.");
    expect(onDeviceStore(mac)).toBe("It stays on this phone. This phone keeps it in this phone's secure storage.");
    expect(PHONE_STORE).toBe("in this phone's own secure storage, locked to this phone and never copied to another device");
    // Re-review L3: the phone is unlocked while Ozzie is open, so "Unlock your phone" is never the step.
    expect(PHONE_STORE_AGAIN).toBe("Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(REMOVE_KEY_PHONE).toBe("This phone didn't let Ozzie remove the key just now. Try again in a moment. If it keeps happening, restart your phone, then try again.");
  });

  it("tells a page that takes a plain phone which device it is: an iPhone \"iPhone\", an iPad \"iPad\" (owner decision 2026-12-09, item 2)", () => {
    expect(phoneKind()).toBe(false);
    asPhone();
    expect(phoneKind()).toBe(true);
    asIphone();
    expect(phoneKind()).toBe("iPhone");
    markPhone({ classList: { add: () => {} } }, { userAgent: MAC.userAgent, maxTouchPoints: 5 });
    expect(phoneKind()).toBe("iPad");
  });

  it("an iPad whose web view calls itself an iPhone is an iPad once Ozzie says so; nothing else becomes one (review round 52)", () => {
    const root = { classList: { add: () => {} } };
    markPhone(root, IPHONE, { width: 390, height: 844 }, true);
    expect([phoneKind(), thisDevice()]).toEqual(["iPad", "this iPad"]);
    markPhone(root, IPHONE, { width: 390, height: 844 }, false);
    expect([phoneKind(), thisDevice()]).toEqual(["iPhone", "this iPhone"]);
    markPhone(root, MAC, { width: 1512, height: 982 }, true);
    expect([phoneKind(), thisDevice()]).toEqual([false, "this Mac"]);
    markPhone(root, PIXEL, { width: 412, height: 915 }, true);
    expect([phoneKind(), thisDevice()]).toEqual([true, "this phone"]);
    markPhone(root, PIXEL, { width: 1280, height: 800 }, true);
    expect([phoneKind(), thisDevice()]).toEqual(["tablet", "this tablet"]);
  });

  it("an Android device at least 600 dp wide, whichever way it is held, is a tablet; nothing else is (owner decision 2026-12-23)", () => {
    for (const [size, kind] of [[{ width: 1280, height: 800 }, "tablet"], [{ width: 600, height: 960 }, "tablet"], [{ width: 960, height: 599 }, true], [{ width: 412, height: 915 }, true]] as const) {
      asTablet(size);
      expect([size.width, phoneKind()]).toEqual([size.width, kind]);
    }
    // A folding phone opened while Ozzie runs keeps the word it started with, so one run never says both (review round 49).
    const fold = { width: 412, height: 915 };
    asTablet(fold);
    Object.assign(fold, { width: 850, height: 915 });
    expect([phoneKind(), thisDevice()]).toEqual([true, "this phone"]);
    asTablet(fold);
    expect([phoneKind(), thisDevice()]).toEqual(["tablet", "this tablet"]);
    // Drawn again as a phone, or with no screen said: not a tablet.
    asPhone();
    expect(phoneKind()).toBe(true);
    markPhone({ classList: { add: () => {} } }, IPHONE, { width: 1024, height: 1366 });
    expect(phoneKind()).toBe("iPhone");
    markPhone({ classList: { add: () => {} } }, { userAgent: MAC.userAgent, maxTouchPoints: 5 }, { width: 1024, height: 1366 });
    expect(phoneKind()).toBe("iPad");
    markPhone({ classList: { add: () => {} } }, MAC, { width: 1512, height: 982 });
    expect([phoneKind(), thisDevice()]).toEqual([false, "this Mac"]);
  });
});

describe("an iPhone's \"stays on this phone\" says Ozzie asks it to leave its data out of backups (owner decision 2026-12-04)", () => {
  const IPAD = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 5 };
  const NAMES = "The names Ozzie reads from Planning Center stay on this phone, and Ozzie never sends them to an AI.";
  it("the helper changes only an iPhone's or iPad's sentence, and only where it says something stays on this phone", () => {
    const lines = [NAMES, "It stays on this phone, and Ozzie never sends it to an AI.", "Kept on this phone, and Ozzie never sends it to an AI.",
      "What it finds stays in Ozzie on this phone, and Ozzie never sends it to an AI.",
      "These saved checks include volunteers' names and stay only on this phone.", "Ozzie answered this on this phone."];
    // The Mac and Android: unchanged.
    expect(lines.map(l => staysOnPhone(l, "them"))).toEqual(lines);
    asPhone();
    expect(lines.map(l => staysOnPhone(l, "them"))).toEqual(lines);
    asIphone();
    expect(lines.map((l, i) => staysOnPhone(l, i === 0 || i === 4 ? "them" : "it"))).toEqual([
      "The names Ozzie reads from Planning Center stay on this iPhone (Ozzie asks your iPhone to leave them out of backups), and Ozzie never sends them to an AI.",
      "It stays on this iPhone (Ozzie asks your iPhone to leave it out of backups), and Ozzie never sends it to an AI.",
      "Kept on this iPhone (Ozzie asks your iPhone to leave it out of backups), and Ozzie never sends it to an AI.",
      "What it finds stays in Ozzie on this iPhone (Ozzie asks your iPhone to leave it out of backups), and Ozzie never sends it to an AI.",
      // "only" goes: the mark is a request.
      "These saved checks include volunteers' names and stay on this iPhone (Ozzie asks your iPhone to leave them out of backups).",
      "Ozzie answered this on this iPhone.",
    ]);
    // An iPhone's sentence says "this iPhone" throughout, as an iPad's says "this iPad" (owner decision 2026-12-09, item 2).
    const SAVED = "Each check saves a copy on this phone, so your services can still be shown. These saved checks include volunteers' names and stay only on this phone.";
    expect(staysOnPhone(SAVED, "them")).toBe(
      "Each check saves a copy on this iPhone, so your services can still be shown. These saved checks include volunteers' names and stay on this iPhone (Ozzie asks your iPhone to leave them out of backups).");
    // A sentence a helper already said on this iPhone (onThisDevice) keeps its clause too.
    expect(staysOnPhone(onThisDevice("The names Ozzie reads stay only on this Mac."), "them")).toBe(
      "The names Ozzie reads stay on this iPhone (Ozzie asks your iPhone to leave them out of backups).");
    // An iPad names itself, and the sentence calls it the iPad throughout, never "this phone" beside "your iPad" (reviews
    // of 2026-12-04, L1 and M2); one with nothing that stays still calls it the iPad (onThisPhone).
    markPhone({ classList: { add: () => {} } }, IPAD);
    expect(staysOnPhone(NAMES, "them")).toBe(
      "The names Ozzie reads from Planning Center stay on this iPad (Ozzie asks your iPad to leave them out of backups), and Ozzie never sends them to an AI.");
    expect(staysOnPhone(SAVED, "them")).toBe(
      "Each check saves a copy on this iPad, so your services can still be shown. These saved checks include volunteers' names and stay on this iPad (Ozzie asks your iPad to leave them out of backups).");
    expect(staysOnPhone("This phone keeps it. Kept on this phone.", "it")).toBe("This iPad keeps it. Kept on this iPad (Ozzie asks your iPad to leave it out of backups).");
    expect(staysOnPhone("Ozzie answered this on this phone.", "it")).toBe("Ozzie answered this on this iPad.");
    // A sentence a helper already said on this iPad (onThisDevice) keeps its clause too.
    expect(staysOnPhone(onThisDevice("The names Ozzie reads stay only on this Mac."), "them")).toBe(
      "The names Ozzie reads stay on this iPad (Ozzie asks your iPad to leave them out of backups).");
    for (const said of lines.map(l => staysOnPhone(l, "it")).filter(s => s.includes("your iPad"))) expect(said).not.toMatch(/\b[Tt]his phone\b/u);
  });

  it("what Ozzie holds in memory only says no backups clause: a note's own edits", async () => {
    // A note's own edits are the draft's state only (sunday-page.tsx), shown on a phone only with AI: the sentence is
    // the plain one, never through staysOnPhone (review of 2026-12-04, L2). What Ozzie reads before a change is saved in
    // the change's record (change.rs, rule 10), so first run's line has the clause (below).
    const { readFileSync } = await import("node:fs");
    const sunday = readFileSync(new URL("../src/sunday-page.tsx", import.meta.url), "utf8");
    const line = sunday.split("\n").find(l => l.includes("Your own changes stay on"))!;
    expect(line.trim()).toBe("{`Your own changes stay on ${thisDevice()} and are never sent.`}</p>}");
    expect(sunday).not.toMatch(/staysOnPhone\(`Your own changes/u);
  });

  it("an iPad is \"this iPad\" in every phone helper, an iPhone \"this iPhone\" (owner decision 2026-12-09) and an Android phone \"this phone\" (review of 2026-12-04, M2)", () => {
    const helpers = () => [thisDevice(), ThisDevice(), onThisDevice("It stays on this Mac."), onDevice("Mac", "Restart your phone."),
      onDevice(["Mac"], ["On this phone.", "The phone closes it."]).join(" "), onDevice({ a: "Mac" }, { a: "Kept on this phone." }).a,
      onThisPhone(PHONE_STORE), onThisPhone(PHONE_STORE_AGAIN), onThisPhone(REMOVE_KEY_PHONE), promise("names")];
    expect(helpers()).toEqual(["this Mac", "This Mac", "It stays on this Mac.", "Mac", "Mac", "Mac", PHONE_STORE, PHONE_STORE_AGAIN, REMOVE_KEY_PHONE,
      "The names Ozzie reads from Planning Center stay on this Mac. The AI sees stand-ins instead."]);
    asPhone();
    expect(helpers().join(" ")).not.toMatch(/iPad/u);
    expect(helpers().slice(0, 6)).toEqual(["this phone", "This phone", "It stays on this phone.", "Restart your phone.", "On this phone. The phone closes it.", "Kept on this phone."]);
    asIphone();
    expect(helpers().join(" ")).not.toMatch(/iPad|\b(?:[Tt]his|[Yy]our|[Tt]he) phone\b/u);
    expect(helpers()).toEqual(["this iPhone", "This iPhone", "It stays on this iPhone.", "Restart your iPhone.",
      "On this iPhone. The iPhone closes it.", "Kept on this iPhone.",
      "in this iPhone's own secure storage, locked to this iPhone and never copied to another device",
      "Try again in a moment. If it keeps happening, restart your iPhone, then try again.",
      "This iPhone didn't let Ozzie remove the key just now. Try again in a moment. If it keeps happening, restart your iPhone, then try again.",
      "The names Ozzie reads from Planning Center stay on this iPhone (Ozzie asks your iPhone to leave them out of backups), and Ozzie never sends them to an AI."]);
    markPhone({ classList: { add: () => {} } }, IPAD);
    expect(helpers()).toEqual(["this iPad", "This iPad", "It stays on this iPad.", "Restart your iPad.", "On this iPad. The iPad closes it.", "Kept on this iPad.",
      "in this iPad's own secure storage, locked to this iPad and never copied to another device",
      "Try again in a moment. If it keeps happening, restart your iPad, then try again.",
      "This iPad didn't let Ozzie remove the key just now. Try again in a moment. If it keeps happening, restart your iPad, then try again.",
      "The names Ozzie reads from Planning Center stay on this iPad (Ozzie asks your iPad to leave them out of backups), and Ozzie never sends them to an AI."]);
    // The messages a person copies for their administrator name the device in their hand (review round 47).
    const messages = () => [adminMessage(), productsAdminMessage(["Groups"])].map(m => /an app on my (\w+) that reads/u.exec(m)?.[1]);
    expect(messages()).toEqual(["iPad", "iPad"]);
    // A job's time missed while the device slept, before the job ended or not (review round 48).
    const asleep = (before_end?: true) => noticedTitle({ id: "1", kind: "missed", at: "2026-11-23T15:00:00Z", responsibility: "r1", template: "morning-briefing",
      scheduled_for: "2026-11-23T13:00:00Z", ran_at: "2026-11-23T15:00:00Z", missed_reason: "asleep", ...(before_end ? { before_end } : {}) } as never, "2026-11-23T15:00:00Z");
    expect([asleep(), asleep(true)]).toEqual([expect.stringMatching(/^Your iPad was asleep at /u), expect.stringMatching(/^Your iPad was asleep at .+ ended before Ozzie could check again\.$/u)]);
    // A service's own name is never reworded (review round 49).
    expect(stopQuestion("Watch the phone lines")).toBe("Stop watching Watch the phone lines? Ozzie forgets its saved checks and your decisions for it on this iPad. Planning Center doesn't change.");
    asIphone();
    expect(messages()).toEqual(["iPhone", "iPhone"]);
    asPhone();
    expect(messages()).toEqual(["phone", "phone"]);
    expect(asleep()).toMatch(/^Your phone was asleep at /u);
    // An Android tablet: "this tablet", with nothing about backups (owner decision 2026-12-23).
    asTablet();
    expect(messages()).toEqual(["tablet", "tablet"]);
    expect(asleep()).toMatch(/^Your tablet was asleep at /u);
    expect(helpers()).toEqual(["this tablet", "This tablet", "It stays on this tablet.", "Restart your tablet.", "On this tablet. The tablet closes it.", "Kept on this tablet.",
      "in this tablet's own secure storage, locked to this tablet and never copied to another device",
      "Try again in a moment. If it keeps happening, restart your tablet, then try again.",
      "This tablet didn't let Ozzie remove the key just now. Try again in a moment. If it keeps happening, restart your tablet, then try again.",
      "The names Ozzie reads from Planning Center stay on this tablet, and Ozzie never sends them to an AI."]);
    expect(onThisCalendarDevice(LINK_PROBLEMS.locked, phoneKind())).toBe(
      "This tablet's secure storage couldn't be opened just now. Try again in a moment. If it keeps happening, restart your tablet, then try again.");
    expect(onThisListDevice(SOURCE_PROBLEMS["keychain-locked"], phoneKind())).toBe(
      "This tablet's secure storage couldn't be opened just now. Try again in a moment. If it keeps happening, restart your tablet, then try again.");
    asPhone();
    // "a phone" in general, and words that only contain "phone", are left alone.
    expect(onThisPhone("Ozzie for phones works on a phone; phone notices.")).toBe("Ozzie for phones works on a phone; phone notices.");
  });

  it("the promises, first run's and the full list, and a kids-team answer's step", () => {
    asPhone();
    expect(promise("names")).toBe(NAMES);
    const android = { intro: introPromises(), all: allPromises(), steps: localSteps([], true) };
    expect(android.intro[2]).toBe("Names stay on this phone. If you use AI, it gets stand-ins for the names Ozzie reads, never the real ones.");
    expect(android.all[4]).toMatch(/^Background checks stay on this phone\. If you turn on/u);
    expect(android.steps).toEqual(["Looked at background checks, kept on this phone"]);
    asIphone();
    // "this iPhone" throughout (owner decision 2026-12-09, item 2).
    expect(promise("names")).toBe(staysOnPhone(NAMES, "them"));
    expect(promise("names")).toContain("stay on this iPhone (Ozzie asks your iPhone to leave them out of backups), and");
    expect(introPromises()[2]).toBe(
      "Names stay on this iPhone (Ozzie asks your iPhone to leave them out of backups). If you use AI, it gets stand-ins for the names Ozzie reads, never the real ones.");
    expect(allPromises()[4]).toBe(android.all[4]!.replace("Background checks stay on this phone.",
      "Background checks stay on this iPhone (Ozzie asks your iPhone to leave them out of backups).").replaceAll("this phone", "this iPhone"));
    expect(localSteps([], true)).toEqual(["Looked at background checks, kept on this iPhone (Ozzie asks your iPhone to leave them out of backups)"]);
    // Every other promise is Android's, with "this iPhone" for "this phone".
    expect(allPromises().filter((_, i) => i !== 2 && i !== 4)).toEqual(android.all.filter((_, i) => i !== 2 && i !== 4).map(p => p.replace(/\b([Tt]his|[Yy]our|[Tt]he) phone\b/gu, "$1 iPhone")));
  });
});

describe("each changed sentence, on a Mac and on a phone", () => {
  it("promises: the names stay on this Mac, or this phone", () => {
    expect(promise("names", "A")).toBe("The names Ozzie reads from Planning Center stay on this Mac. The AI sees stand-ins instead.");
    asPhone();
    expect(promise("names", "A")).toBe("The names Ozzie reads from Planning Center stay on this phone, and Ozzie never sends them to an AI.");
    expect(promise("names", "B")).toBe("The names Ozzie reads from Planning Center stay on this phone, and Ozzie never sends them to an AI.");
  });

  it("first run's list of reads: a phone leaves out Mail or Messages and keeps the rest, visitor cards included", () => {
    expect(readsShown()).toEqual(FIRST_RUN.reads);
    const cardsLine = FIRST_RUN.reads.find(line => line.startsWith("Names on visitor cards"))!;
    // Android and the iPhone read visitor cards and look their names up, as the Mac does (slices 4 and 5): that read is
    // said there too.
    asPhone();
    const android = readsShown();
    expect(android).toHaveLength(FIRST_RUN.reads.length - 2);
    expect(android.join(" ")).not.toMatch(/this Mac|Mail or Messages/u);
    // What Ozzie sends, not what reaches an AI (privacy review of the phone apps, M3): the Mac's line is unchanged.
    expect(cardsLine).toContain("and no card's name goes to an AI.");
    expect(android).toContain(cardsLine.replace("and no card's name goes to an AI.", "and Ozzie never sends a card's name to an AI."));
    expect(android[0]).toBe(FIRST_RUN.reads[0]!.replace("It stays on this Mac and never goes to an AI.", "It stays on this phone, and Ozzie never sends it to an AI."));
    // An iPhone says the same, but that Ozzie asks it to leave what it read before a change out of backups: the change's
    // record keeps it, saved in changes-log.jsonl (change.rs, rule 10; owner decision 2026-12-04; re-review M1), word for
    // word as Settings' saved name says it.
    const kept = "It stays on this phone, and Ozzie never sends it to an AI.";
    expect(android.filter(line => line.includes(kept))).toHaveLength(1);
    asIphone();
    // And names itself (owner decision 2026-12-09, item 2).
    expect(readsShown()).toEqual(android.map(line => line.replace(kept,
      "It stays on this iPhone (Ozzie asks your iPhone to leave it out of backups), and Ozzie never sends it to an AI.").replace(/\b([Tt]his|[Yy]our|[Tt]he) phone\b/gu, "$1 iPhone")));
  });

  it("Check my setup: a phone has no Notices or Starting with this Mac rows, and its AI row offers nothing to choose", () => {
    const facts: CheckFacts = { check: null, notices: "unknown", startOn: false };
    const known: SetupKnown = { connection: null, watched: null, ai: { configured: false, route: "own", label: "", setup: "no-key" }, aiCompany: "openai" };
    const mac = setupRows(facts, known, {}, false, false);
    expect(mac.map(r => r.id)).toEqual(["planning-center", "service", "ai", "notices", "start"]);
    expect(mac.find(r => r.id === "ai")!.verdict).toBe("OpenAI has no key saved on this Mac");
    const phone = setupRows(facts, known, {}, false, true);
    expect(phone.map(r => r.id)).toEqual(["planning-center", "service", "ai"]);
    expect(phone.find(r => r.id === "ai")).toEqual({ id: "ai", label: "AI", code: "none", ok: true, fix: null, verdict: CHOICE.phone });
    expect(mac.find(r => r.id === "ai")!.fix).toBe("check-key");
  });

  it("adding people: what ends the undo, the switch's undo line, a refusal and the history's who", () => {
    expect(confirmUndoEnds("Dana")).toBe("You can't take Dana off here after you quit Ozzie, switch churches, disconnect or turn off “Adding people in Planning Center” in Settings; then take Dana off in Planning Center.");
    expect(confirmUndoEnds("Dana", true)).toBe("You can't take Dana off here once Ozzie has been closed, or after you switch churches, disconnect or turn off “Adding people in Planning Center” in Settings; then take Dana off in Planning Center.");
    expect(switchBody(null).undo).toBe("Until you send the request, you can take the person off again from the Services page while Ozzie stays open; quitting Ozzie, switching churches, disconnecting or turning this off ends that.");
    expect(switchBody(null, true).undo).toBe("Until you send the request, you can take the person off again from the Services page while Ozzie stays open. That ends if Ozzie is closed (your phone may close it once you leave it), or if you switch churches, disconnect or turn this off.");
    expect(switchProblem("other-system")).toBe("This Mac keeps a key for B1 Church or Breeze, so Ozzie only reads and this can't be turned on.");
    expect(switchProblem("other-system", true)).toBe("This phone keeps a key for B1 Church or Breeze, so Ozzie only reads and this can't be turned on.");
    expect(HISTORY_WHO_PHONE).toBe(HISTORY_WHO.replace("on this Mac", "on this phone"));
  });

  it("sign-in sentences: the Mac's credential storage is the phone's secure storage, and Keychain Access isn't offered", () => {
    const stored = disconnectNote({ state: "disconnected", problem: { store: "failed" } } as never);
    expect(stored).toContain("You can delete it yourself in Keychain Access");
    const locked = leftBehindCopy({ organization: "1001", name: "Fictional Grace Church", reason: "locked" } as never);
    expect(locked).toBe("Ozzie couldn't sign out of Fictional Grace Church (organization 1001) yet because the Mac's credential storage is locked. That sign-in stays saved on this Mac until Ozzie signs out of it. Unlock it, then try again.");
    expect(onDeviceSaid(stored, false)).toBe(stored);
    asPhone();
    expect(disconnectNote({ state: "disconnected", problem: { store: "failed" } } as never)).toBe("Ozzie signed out of Planning Center, so this sign-in no longer works, but this phone's secure storage didn't let Ozzie remove it from this phone.");
    // Re-review of c7784386: no "is locked … Unlock it" reaches a phone, whatever the sentence around it.
    expect(leftBehindCopy({ organization: "1001", name: "Fictional Grace Church", reason: "locked" } as never)).toBe("Ozzie couldn't sign out of Fictional Grace Church (organization 1001) yet because this phone's secure storage couldn't be opened just now. That sign-in stays saved on this phone until Ozzie signs out of it. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(leftBehindCopy({ organization: "1001", name: "Fictional Grace Church", reason: "denied" } as never)).toBe("Ozzie couldn't sign out of Fictional Grace Church (organization 1001) yet because this phone didn't allow Ozzie to read the sign-ins it needed. That sign-in stays saved on this phone until Ozzie signs out of it. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    const asked = { id: 1, to: "2002", to_name: "Fictional Hope Church", from: "1001", from_name: "Fictional Grace Church", from_client: "", others: [], fresh: true };
    expect(churchSwitchProblem({ "keep-unchecked": "locked" }, asked)).toBe("This phone's secure storage couldn't be opened just now, so Ozzie couldn't check Fictional Grace Church's sign-in. Nothing changed. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(churchSwitchProblem({ "keep-unchecked": "denied" }, asked)).toBe("This phone didn't allow Ozzie to read Fictional Grace Church's sign-in. Nothing changed. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    for (const reason of ["revoke-failed", "refused", "locked", "denied", "unavailable", "unfinished"] as const) {
      expect(leftBehindCopy({ organization: "1001", name: "Fictional Grace Church", reason } as never), reason).not.toMatch(/Unlock|locked|Mac|macOS/u);
    }
    for (const problem of ["locked", "denied", "store"]) {
      for (const said of [churchSwitchProblem({ "keep-unchecked": problem }, asked), churchSwitchProblem({ "switch-unchecked": problem }, asked)]) expect(said, problem).not.toMatch(/Unlock|locked|Mac|macOS/u);
    }
    expect(leftBehindCopy({ organization: "1001", name: "Fictional Grace Church", reason: "revoke-failed" } as never)).toContain("Try again when your phone is online.");
    expect(onDeviceSaid("where it's listed as Ozzie for Mac")).toBe("where it's listed as Ozzie for phones");
  });

  it("calendars and church lists: kept in the phone's own secure storage", () => {
    expect(calendarsHow()).toBe(CALENDARS_HOW);
    const phone = calendarsHow(true);
    expect(phone.join(" ")).not.toMatch(/Mac|Keychain/u);
    expect(phone.join(" ")).toContain(PHONE_STORE);
    expect(onThisCalendarDevice("Kept on this Mac.", false)).toBe("Kept on this Mac.");
    expect(onThisCalendarDevice("Kept on this Mac.", true)).toBe("Kept on this phone.");
    // An iPhone and an iPad name themselves (phone.ts phoneKind; owner decision 2026-12-09, item 2).
    expect(onThisCalendarDevice("Kept on this Mac.", "iPhone")).toBe("Kept on this iPhone.");
    expect(onThisCalendarDevice("Kept on this Mac.", "iPad")).toBe("Kept on this iPad.");
    expect(onThisListDevice("Kept in this Mac's Keychain on this Mac.", "iPhone")).toBe("Kept in this iPhone's secure storage on this iPhone.");
    expect(calendarsHow("iPhone").join(" ")).not.toMatch(/\b(?:[Tt]his|[Yy]our|[Tt]he) phone\b/u);
    expect(todayHow("iPhone").join(" ")).not.toMatch(/\b(?:[Tt]his|[Yy]our|[Tt]he) phone\b/u);
    expect(onThisListDevice("Kept in this Mac's Keychain on this Mac.", false)).toBe("Kept in this Mac's Keychain on this Mac.");
    expect(onThisListDevice("Kept in this Mac's Keychain on this Mac.", true)).toBe("Kept in this phone's secure storage on this phone.");
  });

  it("Keeping watch: when a job runs, and how it tells you", () => {
    const plan = { template: "keep-sunday-covered", report: "decisions-only" } as const;
    expect(onlyWhile()).toBe(ONLY_WHILE);
    expect(reportText(plan)).toBe("Only when something needs a decision. A private notice on this Mac with no names or details; quiet hours hold it until they end.");
    expect(purposeText("morning-briefing")).toContain("if this Mac is awake and Ozzie is running.");
    asPhone();
    expect(onlyWhile()).toBe(ONLY_WHILE_PHONE);
    // Every phone has its own notices (slices 4 and 5): a job's says so, as the Mac's does (review round 1, P6).
    expect(reportText(plan)).toBe("Only when something needs a decision. A private notice on this phone with no names or details; quiet hours hold it until they end.");
    expect(reportText({ template: "morning-briefing", report: "decisions-only" })).toBe("When your morning briefing is ready. A private notice on this phone with no names or details; quiet hours hold it until they end.");
    expect(purposeText("morning-briefing")).toContain("when Ozzie is open on your phone.");
    markPhone({ classList: { add: () => {} } }, { userAgent: MAC.userAgent, maxTouchPoints: 5 });
    expect(reportText(plan)).toBe("Only when something needs a decision. A private notice on this iPad with no names or details; quiet hours hold it until they end.");
  });

  it("Ask's visitor cards answer, first run's systems and the procedure note", () => {
    expect(CARDS_POINTER).toContain("Visitor cards are read on this Mac, on the Visitor cards page");
    expect(CARDS_POINTER_PHONE).toBe("Visitor cards are read on this phone, on the Visitor cards page: take or choose the photos there and check each card against its photo. Ozzie sends nothing from them to an AI model and adds nothing to Planning Center.");
    expect(CHOOSE.systems.map(s => s.name)).toEqual(["Planning Center", "B1 Church", "Breeze", "Genesis"]);
    expect(CHOOSE_PHONE.exampleIs).toBe("The example church uses Planning Center.");
    expect([saysMac("Keep it on this Mac."), saysMac("Keep it here.")]).toEqual([true, false]);
    expect(MAC_MEANS_PHONE).toBe("Where they say this Mac or your Mac, they mean this phone.");
  });
});

describe("AI on a phone: it can't be set up there yet, and nothing offers a choice", () => {
  const ai = () => renderToStaticMarkup(React.createElement(AiChoice, { mode: "first-run", onModel: () => {}, onDone: () => {} })).replace(/&#x27;/gu, "'");
  it("the AI step: three cards on a Mac; on a phone no card, the plain sentence and one way on", () => {
    const mac = ai();
    expect(mac).toContain(CHOICE.title);
    expect(mac.match(/class="ai-card /gu)).toHaveLength(3);
    asPhone();
    const phone = ai();
    expect(phone).not.toContain("ai-card");
    expect(phone).toContain(CHOICE.phoneTitle);
    expect(phone).toContain(CHOICE.phoneBody);
    expect(phone.match(/<button/gu)).toHaveLength(1);
    expect(phone).toContain(`>${CHOICE.phoneGo}</button>`);
    expect(CHOICE.phoneGo).toBe("Continue without AI");
  });

  it("Finish setting up, first run's steps, Ask's help and its needs-AI line", () => {
    const facts = { start: { asked: true, on: true }, service: { deferred: false, watching: true }, kids: { looking: false, answered: false },
      ai: { left: true, chosen: false }, plan: { waiting: false, found: false, unclear: false } } as never;
    expect(finishItems(facts, false, false).map(i => i.id)).toContain("ai");
    expect(finishItems(facts, false, true).map(i => i.id)).not.toContain("ai");
    expect(introSteps("planning-center")).toEqual([INTRO.firstStep["planning-center"], ...INTRO.laterSteps]);
    const words = systemWords("planning-center");
    const mac = helpFor(words, false, false);
    expect(mac.can).toEqual(HELP.can);
    expect(mac.try).toBe(HELP.try);
    // A phone reads visitor cards on this phone (slices 4 and 5).
    const phone = helpFor(words, false, true);
    expect(phone.can).toEqual([...HELP.can.filter((_, i) => i !== 1 && i !== 5), "Read visitor cards on this phone, on the Visitor cards page."]);
    expect(HELP.can[5]).toBe("Read visitor cards on this Mac, on the Visitor cards page.");
    expect(phone.try).toBe(HELP_TRY_PHONE.one);
    expect(NEEDS_AI.ask).toBe("Ask Ozzie needs AI, but everything else in Ozzie works without it.");
    expect(NEEDS_AI.askPhone).toBe("Ask Ozzie needs AI to answer that, and AI can't be set up on this phone yet. Everything else in Ozzie works without it.");
    asPhone();
    // A phone's first step names Planning Center's sign-in page, not the browser (the sign-in sheet, 2026-12-10).
    expect(introSteps("planning-center")).toEqual([INTRO.firstStepPhone, INTRO.laterSteps[0], INTRO.laterAiPhone]);
  });
});

describe("the review of the phone pass (2026-12-03): each phone sentence pinned beside the Mac's, which is unchanged", () => {
  it("Settings, the sidebar and first run: the connection, the on forms, the offline line and the Allow drawing", () => {
    expect(CONNECTION_HOW).toBe("The connection is kept in this Mac's Keychain, where macOS keeps passwords. Ozzie uses it to read your church's Planning Center and, only if you turn on adding people, to make the one change you confirm. Disconnecting removes it.");
    expect(CONNECTION_HOW_PHONE).toBe("The connection is kept in this phone's own secure storage, locked to this phone and never copied to another device. Ozzie uses it to read your church's Planning Center and, only if you turn on adding people, to make the one change you confirm. Disconnecting removes it.");
    expect(SIDEBAR_ON_PHONE).toBe(SIDEBAR_ON.replace("this Mac", "this phone"));
    expect(SETTINGS_BANNER_ON_PHONE.strong).toBe(SETTINGS_BANNER_ON.strong);
    expect(SETTINGS_BANNER_ON_PHONE.rest).toBe(SETTINGS_BANNER_ON.rest.replace("The connection stays on this Mac, in its Keychain.", "The connection stays on this phone, in its own secure storage."));
    expect(FIRST_RUN.offline).toBe("This Mac isn't connected to the internet. Connect to Wi-Fi, then try again.");
    expect(FIRST_RUN.offlinePhone).toBe("This phone isn't connected to the internet. Connect to Wi-Fi or mobile data, then try again.");
    // As drawn (setup-flow.tsx, onDevice): an iPhone and an iPad name themselves (owner decision 2026-12-09, item 2).
    expect(onDevice(FIRST_RUN.offline, FIRST_RUN.offlinePhone)).toBe(FIRST_RUN.offline);
    asPhone();
    expect(onDevice(FIRST_RUN.offline, FIRST_RUN.offlinePhone)).toBe(FIRST_RUN.offlinePhone);
    asIphone();
    expect(onDevice(FIRST_RUN.offline, FIRST_RUN.offlinePhone)).toBe("This iPhone isn't connected to the internet. Connect to Wi-Fi or mobile data, then try again.");
    markPhone({ classList: { add: () => {} } }, { userAgent: MAC.userAgent, maxTouchPoints: 5 });
    expect(onDevice(FIRST_RUN.offline, FIRST_RUN.offlinePhone)).toBe("This iPad isn't connected to the internet. Connect to Wi-Fi or mobile data, then try again.");
    markPhone({ classList: { add: () => {} } }, MAC);
    expect(FIRST_RUN.allowAltPhone).toBe(FIRST_RUN.allowAlt.replace("Ozzie for Mac", "Ozzie for phones"));
    expect(SERVICE_PROBLEM.unreachablePhone).toBe(SERVICE_PROBLEM.unreachable.replace("Check that this Mac is online", "Check that your phone is online"));
    expect(REMOVE_GENESIS_KEY_PHONE).toBe("This phone didn't let Ozzie remove the Genesis key just now. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    // Every phone has its own notices now (slices 4 and 5; review round 1, P6): the lede says how Ozzie tells you things.
    expect(SETTINGS_LEDE_PHONE).toBe("Which church and service Ozzie reads, what it runs, how it tells you things, and what it keeps here.");
    expect(CHECK_SETUP_BODY_PHONE).toBe("See at a glance whether Planning Center and the service Ozzie watches are working, with one button to fix anything that isn't, and whether AI can be set up on this phone.");
  });

  it("Settings' sections, for its index and Find alike: a phone's leave out what it never shows", () => {
    // The Mac's leave out only the phone stores' privacy policy row (public release, owner decision 2026-12-19).
    expect(settingsSections(false).map(s => s.id)).toEqual(["pco-title", "systems-title", "your-name-title", "ai-title", "runs-title", "calendars-title", "lists-title", "other-ai-title", "updates-title", "saved-title", "check-setup"]);
    const phone = settingsSections(true);
    expect(phone.map(s => s.id)).toEqual(["pco-title", "your-name-title", "ai-title", "runs-title", "calendars-title", "lists-title", "saved-title", "check-setup", "privacy-title"]);
    expect(phone.at(-1)!.label).toBe("Privacy policy");
    // The Mac's name, notices and all, now that every phone has its own (review round 1, P6).
    expect(phone.find(s => s.id === "runs-title")!.label).toBe("What Ozzie runs and notices");
  });

  it("church lists: links only, no notes, and the phone's secure storage in their problems", () => {
    expect(LISTS_STAYS).toBe("Your lists and notes stay on this Mac.");
    expect(LISTS_STAYS_PHONE).toBe("Your lists stay on this phone.");
    expect(LISTS_PRIVATE_PHONE).toBe("Ozzie never sends them to an AI or changes them.");
    expect(LISTS_WHEN_PHONE).toBe(LISTS_WHEN.replace(" from its file or link", " from its link").replace("while the window is closed or hidden", "while Ozzie isn't on your screen"));
    expect([FORGET_ALL, FORGET_ALL_PHONE]).toEqual(["Forget all lists and notes", "Forget all lists"]);
    expect(FORGET_CONFIRM_PHONE).toBe("Forget all lists? Ozzie forgets which links you added and every match you made, and deletes the links from this phone's secure storage. The sheets themselves don't change.");
    for (const code of ["keychain-locked", "keychain-denied", "links-left-in-keychain", "list-unreadable", "links-unreadable", "link-missing", "not-on-the-internet", "unavailable"] as const) {
      expect(onThisListDevice(SOURCE_PROBLEMS[code], false), code).toBe(SOURCE_PROBLEMS[code]);
      expect(onThisListDevice(SOURCE_PROBLEMS[code], true), code).not.toMatch(/Mac|Keychain|macOS|notes/u);
    }
    expect(onThisListDevice(SOURCE_PROBLEMS["keychain-locked"], true)).toBe("This phone's secure storage couldn't be opened just now. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(onThisListDevice(SOURCE_PROBLEMS["keychain-denied"], true)).toBe("This phone's secure storage didn't let Ozzie use it just now. Try again in a moment. If it keeps happening, restart your phone, then try again.");
  });

  it("calendars: what stays private, without notices or other AI apps on a phone", () => {
    expect(CALENDARS_BODY_PHONE).toBe("Ozzie shows what's on your calendars on Today. It never adds, changes or deletes an event, and what's on your calendars stays on this phone. Ozzie never sends it to an AI.");
    expect(calendarsHow(true)[3]).toBe("What's on your calendars stays on this phone. Ozzie never sends it to an AI.");
    expect(todayHow(false)).toBe(TODAY_HOW);
    expect(todayHow(true)[3]).toBe("What's on your calendars stays on this phone. Ozzie never sends it to an AI and never changes a calendar.");
    for (const line of [CALENDARS_BODY_PHONE, ...calendarsHow(true), ...todayHow(true)]) expect(line).not.toMatch(/AI apps|notice|Mac|Keychain/u);
    // A link's problems: the phone's own secure storage, with a step that helps on an unlocked phone (re-review L3).
    for (const code of Object.keys(LINK_PROBLEMS) as (keyof typeof LINK_PROBLEMS)[]) {
      expect(onThisCalendarDevice(LINK_PROBLEMS[code], false), code).toBe(LINK_PROBLEMS[code]);
      expect(onThisCalendarDevice(LINK_PROBLEMS[code], true), code).not.toMatch(/Mac|Keychain|macOS/u);
    }
    expect(onThisCalendarDevice(LINK_PROBLEMS.locked, true)).toBe("This phone's secure storage couldn't be opened just now. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(onThisCalendarDevice(LINK_PROBLEMS.denied, true)).toBe("This phone's secure storage didn't let Ozzie use it just now. Try again in a moment. If it keeps happening, restart your phone, then try again.");
  });

  it("sign-in problems: first run's, Settings' and a check's, in a phone's words", () => {
    const stored = (problem: string) => ({ state: "failed", organization: "", checked_at_ms: 1, source: "native", problem }) as never;
    const macBrowser = connectFailure("browser-unavailable")!.text;
    expect(macBrowser).toContain("System Settings › Desktop & Dock");
    expect(connectFailure(stored("locked"))!.text).toBe(FIRST_RUN_FAILURE.keychain);
    expect(connectionProblem({ "switch-unchecked": "locked" })).toBe("The Mac’s credential storage is locked, so Ozzie couldn't check that sign-in. Nothing changed. Unlock it, then try again.");
    expect(sundayProblem({ "sign-in-not-renewed": "denied" })).toContain("this Mac didn't let Ozzie use it, so nothing was read. Allow access when macOS asks, then check again.");
    expect(adminMessage()).toContain("an app on my Mac that reads");
    expect(productsAdminMessage(["Groups"])).toContain("an app on my Mac that reads");
    asPhone();
    expect(connectFailure("browser-unavailable")!.text).toBe(FIRST_RUN_FAILURE_PHONE.browser);
    expect(connectFailure("transport")!.text).toBe("Planning Center said yes, but the internet connection dropped before Ozzie could finish. Nothing was saved. Check that this phone is online, then try again.");
    expect(connectFailure(stored("locked"))!.text).toBe("Planning Center said yes, but this phone didn't let Ozzie keep the connection. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(connectionProblem({ "switch-unchecked": "locked" })).toBe("This phone's secure storage couldn't be opened just now, so Ozzie couldn't check that sign-in. Nothing changed. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(connectionProblem({ "switch-unchecked": "denied" })).toBe("This phone didn't allow Ozzie to read that sign-in. Nothing changed. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(connectionProblem("locked")).toBe("This phone's secure storage couldn't be opened just now. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(connectionProblem("denied")).toBe("This phone refused access to its secure storage. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(connectionProblem("store")).toBe("This phone's secure storage is unavailable. The connection could not be saved or checked. Try again in a moment. If it keeps happening, restart your phone, then try again.");
    expect(sundayProblem({ "sign-in-not-renewed": "denied" })).toBe("Ozzie's sign-in to Planning Center needed renewing, and this phone didn't let Ozzie use it, so nothing was read. Check again in a moment. If it keeps happening, restart your phone, then check again.");
    expect(choicesProblem({ "sign-in-not-renewed": "denied" })).toBe("Ozzie's sign-in to Planning Center needed renewing, and this phone didn't let Ozzie use it, so your services weren't listed. Try again in a moment, or enter the plan by hand. If it keeps happening, restart your phone first.");
    expect(sundayProblem({ "sign-in-not-renewed": "locked" })).toContain("and this phone's secure storage was locked, so nothing was read.");
    expect(choicesProblem({ "sign-in-not-renewed": "store-unavailable" })).toContain("and this phone's secure storage couldn't be read, so your services weren't listed.");
    expect(adminMessage()).toContain("an app on my phone that reads");
    for (const said of [connectionProblem({ "switch-unchecked": "store" }), connectionProblem("registration-required"), sundayProblem({ "sign-in-not-renewed": "store-unavailable" })]) {
      expect(said).not.toMatch(/Mac|macOS|Keychain/u);
    }
    // An iPhone says "iPhone" in the same words (owner decision 2026-12-09, item 2): a check while Ozzie is closed words
    // its failure this way too (engine/closed-cases.ts, "this iPhone didn't let Ozzie use it"; review round 2, L3).
    asIphone();
    expect(sundayProblem({ "sign-in-not-renewed": "denied" })).toBe("Ozzie's sign-in to Planning Center needed renewing, and this iPhone didn't let Ozzie use it, so nothing was read. Check again in a moment. If it keeps happening, restart your iPhone, then check again.");
    expect(sundayProblem({ "sign-in-not-renewed": "locked" })).toContain("and this iPhone's secure storage was locked, so nothing was read.");
  });

  it("Ask's answers written here: on a phone, answered on this phone", () => {
    expect(localSteps([], true)).toEqual(["Looked at background checks, kept on this Mac"]);
    expect(aiText("ask", "on-this-mac", 0, true)).toBe("No AI was used: Ozzie answered this on this Mac from its last check.");
    asPhone();
    expect(localSteps([], true)).toEqual(["Looked at background checks, kept on this phone"]);
    expect(aiText("ask", "on-this-mac", 0, true)).toBe("No AI was used: Ozzie answered this on this phone from its last check.");
    expect(CHOICE.phoneBody).toContain("answer questions about kids teams and background checks from what it read");
    expect(NEEDS_AI.panelPhone).toBe("Without AI, Ask Ozzie can say what it can do, take on keeping an eye on your service, and answer questions about kids teams and background checks. Other questions need AI.");
  });

  it("the written briefing on a phone: nothing read aloud or played", () => {
    expect(Object.values(BRIEFING_PHONE).join(" ")).not.toMatch(/aloud|voice|Play|Mac/u);
  });
});

describe("a phone speaks of no AI it doesn't have (review of a722214a, issue 76)", () => {
  it("the request note's footer says only that Ozzie never sends a message for you", async () => {
    const { Draft, DRAFT_FOOTER, DRAFT_FOOTER_PHONE } = await import("../src/sunday-page.js");
    const { buildSundayBrief } = await import("../../../core/src/sunday-brief.js");
    const { nov22Capture } = await import("../../../core/src/fictional-sunday.js");
    const capture = nov22Capture();
    const need = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true)
      .findings.find(f => f.kind === "needs-people" && f.people?.suggestions.length)!;
    const note = () => renderToStaticMarkup(React.createElement(Draft, {
      finding: need, person: need.people!.suggestions[0]!.person_id, names: capture.names, sender: "Pat", sunday: null,
      canReword: false, onClose: () => undefined }));
    expect(note()).toContain(DRAFT_FOOTER);
    asPhone();
    const phone = note();
    expect(phone).toContain(DRAFT_FOOTER_PHONE);
    expect(phone).not.toContain("The AI sees");
    expect(DRAFT_FOOTER_PHONE).toBe("Ozzie never sends a message for you.");
  });
});

describe("a phone's other AI sentences (sweep after a722214a, issue 76)", () => {
  it("Church rules says a phone doesn't use the AI's steps; a Mac's page is unchanged", async () => {
    const { HowOzzieChecks, PROCEDURES_PHONE } = await import("../src/rules-page.js");
    const page = () => renderToStaticMarkup(React.createElement(HowOzzieChecks, { procedures: [] })).replaceAll("&#x27;", "'");
    expect(page()).not.toContain(PROCEDURES_PHONE);
    asPhone();
    expect(page()).toContain("AI can't be set up on this phone yet, so Ozzie doesn't use these steps here.");
  });

  it("the name for notes: no AI rewording on a phone", async () => {
    const { NAME_HELP_PHONE } = await import("../src/draft-actions.js");
    const { YOUR_NAME_STAYS, YOUR_NAME_STAYS_PHONE } = await import("../src/connection-page.js");
    expect(NAME_HELP_PHONE).toBe("It goes into the note on this phone, and Ozzie never sends it to an AI.");
    expect(YOUR_NAME_STAYS).toBe("It stays on this Mac and goes in after any AI rewording, so it's never sent to an AI.");
    expect(YOUR_NAME_STAYS_PHONE).toBe("It stays on this phone, and Ozzie never sends it to an AI.");
    for (const s of [NAME_HELP_PHONE, YOUR_NAME_STAYS_PHONE]) expect(s).not.toMatch(/rewording|the AI/u);
  });

  it("puts owner-chosen wording for share help, share mark help and system setup through iPhone and iPad names", () => {
    const share = "Opens your phone's share sheet so you can choose how to send the note. Ozzie never sends it.";
    const mark = "This phone also notes that you said you'd ask, so this page and Today show it. Nothing changes in Planning Center.";
    const setup = "B1 Church, Breeze and Genesis connect with a key that can't be entered on this phone yet, so for now this phone works with Planning Center only.";
    asPhone();
    expect(onThisPhone(SHARE_HELP)).toBe(share);
    expect(onThisPhone(SHARE_MARK_HELP)).toBe(mark);
    expect(CHOOSE_PHONE.onlyPlanningCenter).toBe(setup);
    asIphone();
    expect(onThisPhone(SHARE_HELP)).toBe("Opens your iPhone's share sheet so you can choose how to send the note. Ozzie never sends it.");
    expect(onThisPhone(SHARE_MARK_HELP)).toBe("This iPhone also notes that you said you'd ask, so this page and Today show it. Nothing changes in Planning Center.");
    expect(CHOOSE_PHONE.onlyPlanningCenter).toBe("B1 Church, Breeze and Genesis connect with a key that can't be entered on this iPhone yet, so for now this iPhone works with Planning Center only.");
    markPhone({ classList: { add: () => {} } }, { userAgent: MAC.userAgent, maxTouchPoints: 5 });
    expect(onThisPhone(SHARE_HELP)).toBe("Opens your iPad's share sheet so you can choose how to send the note. Ozzie never sends it.");
    expect(onThisPhone(SHARE_MARK_HELP)).toBe("This iPad also notes that you said you'd ask, so this page and Today show it. Nothing changes in Planning Center.");
    expect(CHOOSE_PHONE.onlyPlanningCenter).toBe("B1 Church, Breeze and Genesis connect with a key that can't be entered on this iPad yet, so for now this iPad works with Planning Center only.");
  });
});

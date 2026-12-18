// First run's screens (onboarding spec §2): the three first screens in the owner's words (issue 64); every promise one tap
// away; the step before the browser; waiting for Allow; back with "Connected to {church}"; each Planning Center
// failure in its fixed words. Rendered without native code (the Tauri bridge never answers here). Fictional data only.
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
import { FirstRun } from "../src/setup-flow.js";
import { BrowserStep, ConnectedBanner, FIRST_RUN, INTRO, IntroScreen, NotMyChurchSheet, PromisesSheet, WaitingStep, type IntroAt } from "../src/first-run-screens.js";
import { connectFailure, FAILURE_TEXT, RESUME_LINE, setupMemory } from "../src/first-run-state.js";
import { allPromises, introPromises, promise } from "../src/promises.js";
import type { ConnectionStatus } from "../src/connection.js";
import { App, backToName } from "../src/App.js";
import { dayWords, SUNDAY_WORDS, UNKNOWN_WORDS } from "../src/day-words.js";
import { markPhone } from "../src/phone.js";

const text = (html: string) => html.replace(/<[^>]+>/gu, " ").replace(/&#x27;/gu, "'").replace(/&amp;/gu, "&").replace(/\s+/gu, " ");
const none = () => {};
const status = (state: ConnectionStatus["state"], more: Partial<ConnectionStatus> = {}): ConnectionStatus => ({ state, organization: "", checked_at_ms: null, source: "", problem: null, ...more });
const memoryOf = (raw: string | null) => setupMemory({ getItem: () => raw, setItem: () => {} });
const firstRun = (over: Partial<React.ComponentProps<typeof FirstRun>> = {}) => renderToStaticMarkup(React.createElement(FirstRun, {
  status: null, settings: { clientId: "", organization: "", serviceTypeId: "", planId: "" }, onSettings: none, onStatus: none, start: "first",
  read: () => new Promise<never>(() => {}), result: null, rules: false, intervalMinutes: 60, nowMs: Date.UTC(2026, 10, 20, 15), onExample: none, onLeave: none, onDeferred: none,
  builtIn: true, memory: memoryOf(null), ...over,
}));

const intro = (at: IntroAt, over: Partial<React.ComponentProps<typeof IntroScreen>> = {}) => renderToStaticMarkup(React.createElement(IntroScreen, {
  at, onAt: none, onStart: none, onExample: none, onPromises: none, ...over,
}));

describe("the three first screens (S1, owner decision 2026-12-01, issue 64)", () => {
  it("first run opens on the first of them, in the owner's words", () => {
    const t = text(firstRun());
    expect(t).toContain("1 of 3: Ozzie helps you get ready for Sunday");
    expect(t).toContain("Each week Ozzie reads your church's Planning Center and tells you what needs you before your next service: a role still open, someone who said no, a kids team short of people, a volunteer who's away that week.");
    expect(t).not.toContain("What Ozzie does, and never does");
    expect(t).not.toContain("Get started");
  });

  it("each screen says exactly the approved words, with one primary button", () => {
    const one = text(intro(0));
    expect(one).toContain("Ozzie helps you get ready for Sunday");
    expect(one).toContain(INTRO.body["planning-center"]);
    expect(INTRO.body["planning-center"]).toBe("Each week Ozzie reads your church's Planning Center and tells you what needs you before your next service: a role still open, someone who said no, a kids team short of people, a volunteer who's away that week.");
    const two = text(intro(1));
    expect(two).toContain("What Ozzie does, and never does");
    for (const line of [
      "It reads Planning Center. It changes nothing there, except one change you turn on and confirm.",
      "It never sends a message for you. It can draft a note; you send it yourself.",
      "Names stay on this Mac. If you use AI, it gets stand-ins for the names Ozzie reads, never the real ones.",
      "People decide and people go.",
    ]) expect(two).toContain(line);
    // The check-marked lines are promises.ts's own, in order.
    expect(introPromises()).toEqual(["It reads Planning Center. It changes nothing there, except one change you turn on and confirm.",
      "It never sends a message for you. It can draft a note; you send it yourself.", "Names stay on this Mac. If you use AI, it gets stand-ins for the names Ozzie reads, never the real ones."]);
    expect(intro(1).match(/<li>/gu)).toHaveLength(3);
    const three = text(intro(2));
    expect(three).toContain("What happens next");
    expect(three).toContain("Choose whether Ozzie uses AI. It works without it.");
    expect(three).toContain("Sign in to Planning Center in your browser, then come back here.");
    expect(three).toContain("See your next service: who's confirmed and what's still open.");
    expect(three).toContain("It takes a few minutes.");
    // Numbered 1, 2, 3 by the list itself, in the order first run goes: sign in, the service, then the AI screen.
    expect(intro(2)).toMatch(/<ol[^>]*><li>Sign in to Planning Center in your browser, then come back here\.<\/li><li>See your next service: who&#x27;s confirmed and what&#x27;s still open\.<\/li><li>Choose whether Ozzie uses AI\. It works without it\.<\/li><\/ol>/u);
    for (const at of [0, 1, 2] as const) expect(intro(at).match(/btn-primary/gu)).toHaveLength(1);
  });

  it("B1 Church and Breeze each see the three screens in their own approved words (owner decision 2026-12-01, issue 64)", () => {
    const b1 = [0, 1, 2].map(at => text(intro(at as IntroAt, { system: "b1", onPromises: undefined }))).join(" ");
    expect(b1).toContain("Ozzie helps you get ready for Sunday");
    expect(b1).toContain("Each week Ozzie reads your church's B1 Church and tells you what needs you before your next service: a role still open, someone who said no, a kids team short of people, a volunteer who's away that week.");
    expect(introPromises(undefined, "B1 Church")).toEqual(["It only reads. It never changes B1 Church.",
      "It never sends a message for you. It can draft a note; you send it yourself.", "Names stay on this Mac. If you use AI, it gets stand-ins for the names Ozzie reads, never the real ones."]);
    for (const line of introPromises(undefined, "B1 Church")) expect(b1).toContain(line);
    expect(b1).toContain("People decide and people go.");
    expect(intro(2, { system: "b1" })).toMatch(/<ol[^>]*><li>Sign in to B1 Church: paste your church&#x27;s key here\.<\/li><li>See your next service: who&#x27;s confirmed and what&#x27;s still open\.<\/li><li>Choose whether Ozzie uses AI\. It works without it\.<\/li><\/ol>/u);
    expect(b1).toContain("It takes a few minutes.");
    const breeze = [0, 1, 2].map(at => text(intro(at as IntroAt, { system: "breeze", onPromises: undefined }))).join(" ");
    expect(breeze).toContain("Each week Ozzie reads your church's Breeze and tells you what needs you before your next service: a role still open, someone who said no, a kids role short of people.");
    expect(introPromises(undefined, "Breeze")[0]).toBe("It only reads. It never changes Breeze.");
    for (const line of introPromises(undefined, "Breeze")) expect(breeze).toContain(line);
    expect(intro(2, { system: "breeze" })).toMatch(/<ol[^>]*><li>Connect Breeze: paste your church&#x27;s key here\.<\/li><li>See your next service/u);
    // Breeze has no blockout dates (SYSTEMS.breeze.blockouts), so its sentence never says someone is away.
    expect(breeze).not.toContain("away that week");
    // Neither says Planning Center, its one change, or its promises sheet (which lists Planning Center's reads).
    for (const t of [b1, breeze]) {
      expect(t).not.toMatch(/Planning Center|turn on and confirm|Read all of Ozzie's promises/u);
    }
  });

  it("the names line is about the names Ozzie reads, never every name (NM4)", () => {
    // A name a person types into a question that isn't on the roster can reach the AI, so the line claims only what Ozzie
    // reads, in both forms and for every system.
    for (const line of [promise("introNames", "A"), promise("introNames", "B"), introPromises(undefined, "B1 Church")[2]]) {
      expect(line).toBe("Names stay on this Mac. If you use AI, it gets stand-ins for the names Ozzie reads, never the real ones.");
      expect(line).toContain("stand-ins for the names Ozzie reads");
      expect(line).not.toMatch(/stand-in names|never real ones|never a name|no names?\b|any name/u);
    }
  });

  it("Next on the first two, Get started and the example on the last, Back on all but the first", () => {
    const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/gu)].map(m => m[1]!.replace(/&#x27;/gu, "'"));
    expect(buttons(intro(0))).toEqual(["Next"]);
    expect(buttons(intro(1))).toEqual(["Next", "Back", "Read all of Ozzie's promises"]);
    // The example is a full-size button right under Get started (issue 134).
    expect(buttons(intro(2))).toEqual(["Get started", "See an example church first", "Back"]);
    // Someone who chose Planning Center by mistake can go back to the choice from the first.
    expect(buttons(intro(0, { onChooseAgain: none }))).toEqual(["Next", "Use a different system"]);
  });

  it("a step indicator in words, said with each title; no name field and no Skip for now", () => {
    for (const at of [0, 1, 2] as const) {
      const html = intro(at);
      // Seen as words with three bars, heard once, as part of the title the focus moves to.
      expect(html).toContain(`<span class="sr-only">${at + 1} of 3: </span>`);
      expect(html).toMatch(new RegExp(`<p class="eyebrow fr-intro-step" aria-hidden="true"><span class="fr-bars" aria-hidden="true">(<span[^>]*></span>){3}</span>${at + 1} of 3</p>`, "u"));
      expect(html.match(/class="is-done"/gu)).toHaveLength(at + 1);
      expect(html).toContain('tabindex="-1"');
      expect(html).not.toContain("<input");
      expect(text(html)).not.toContain("Skip for now");
      // Not the browser step's own counter, which comes next.
      expect(text(html)).not.toMatch(/Step \d of/u);
    }
  });

  it("each screen eases in, and stays still when Reduce motion is on", () => {
    const css = readFileSync(new URL("../src/first-run.css", import.meta.url), "utf8");
    expect(css).toContain(".oz .fr-intro { animation: fr-in .22s ease-out; }");
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^\n]*\.oz \.fr-intro \{ animation: none; \}/u);
  });

  it("every promise is one tap away, and the sheet says how to leave it", () => {
    const t = text(renderToStaticMarkup(React.createElement(PromisesSheet, { onClose: none })));
    expect(t).toContain("What Ozzie does, and what it never does");
    for (const line of allPromises()) expect(t).toContain(line);
    expect(t).toContain("Back to setup");
    expect(renderToStaticMarkup(React.createElement(PromisesSheet, { onClose: none }))).toContain('role="dialog"');
  });

  it("lists every read Ozzie can make, before any happens, including one person's contact details for To (review P, L8)", () => {
    const t = text(renderToStaticMarkup(React.createElement(PromisesSheet, { onClose: none })));
    expect(t).toContain("Everything Ozzie can read from Planning Center");
    for (const line of FIRST_RUN.reads) expect(t).toContain(line);
    expect(t).toContain("that person's, and whether Planning Center lists them as a child. One is used to fill in To. They're kept nowhere and never go to an AI.");
    expect(t).toMatch(/Check-Ins and Registrations, as counts only/u);
    // Every read, including the other services those people are scheduled for (review L14), and that allowing People for
    // To also brings Calendar and Groups' reads (review H1).
    expect(t).toContain("and the other services they're scheduled for.");
    expect(t).toContain("Only if you turn them on in Settings: room bookings, follow-ups without an owner and group events");
    expect(t).toContain("Allowing People to fill in To doesn't turn any of these on.");
    expect(t).toMatch(/never a form's answers/u);
  });
});

describe("before the browser (S2)", () => {
  it("two marks, three reassurances, one button, Back, and what Ozzie will read", () => {
    const html = firstRun({ start: "browser" });
    const t = text(html);
    expect(t).toContain("Step 1 of 3");
    // The step is part of the focused title for VoiceOver; the visible eyebrow isn't read twice (review L10).
    expect(firstRun({ start: "browser" })).toMatch(/<h1 id="fr-title"[^>]*><span class="sr-only">Step 1 of 3: <\/span>Next, allow Ozzie/u);
    expect(firstRun({ start: "browser" })).toMatch(/<p class="eyebrow" aria-hidden="true">Step 1 of 3<\/p>/u);
    expect(t).toContain("Next, allow Ozzie to read your Planning Center");
    expect(t).toContain("Your browser will open Planning Center. Sign in as you always do, then choose Allow.");
    expect(t).toContain(promise("connectReads"));
    expect(t).toContain("Your password stays with Planning Center. Ozzie never sees it, and you can disconnect any time.");
    expect(t).toContain("Open Planning Center in my browser");
    expect(t).toContain("Back");
    expect(t).toContain("What will Ozzie read?");
    expect(t).toContain(`Planning Center's page may say Ozzie could also make changes. That's how Planning Center words every connection. ${promise("still")}`);
    expect(html).toContain(`aria-label="${FIRST_RUN.pictureAlt}"`);
  });

  it("offline, the button waits for the internet and says why", () => {
    const html = renderToStaticMarkup(React.createElement(BrowserStep, { failure: null, resume: null, offline: true, working: false, onOpen: none, onBack: none, onNotNow: none }));
    expect(text(html)).toContain("This Mac isn't connected to the internet. Connect to Wi-Fi, then try again.");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Open Planning Center in my browser/u);
  });

  it("offline on an Android phone, the sign-in step says so in the phone's words and waits (slice 6 review round 1, M1)", () => {
    // Since Ozzie's Android app holds ACCESS_NETWORK_STATE (owner decision 2026-12-09), Android's web view follows the
    // network, so the page reads navigator.onLine false with no network, as on an iPhone. Before, it was always true there.
    const android = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
    const root = { classList: { add: () => {} } };
    const signIn = (onLine: boolean) => {
      vi.stubGlobal("navigator", { ...android, onLine });
      markPhone(root, android);
      try {
        return firstRun({ start: "browser" });
      } finally {
        vi.unstubAllGlobals();
        markPhone(root, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 });
      }
    };
    const offline = signIn(false);
    expect(text(offline)).toContain("This phone isn't connected to the internet. Connect to Wi-Fi or mobile data, then try again.");
    expect(text(offline)).not.toContain("This Mac");
    expect(offline).toMatch(/<button[^>]*disabled=""[^>]*>Open Planning Center in my browser/u);
    const online = signIn(true);
    expect(text(online)).not.toContain("isn't connected to the internet");
    expect(online).not.toMatch(/<button[^>]*disabled=""[^>]*>Open Planning Center in my browser/u);
    expect(online).toContain("Open Planning Center in my browser");
  });

  it("after a relaunch mid-attempt: one line saying nothing was connected", () => {
    const t = text(firstRun({ start: "browser", memory: memoryOf('{"lastAttempt":"cancelled"}') }));
    expect(t).toContain("Last time, Planning Center didn't finish connecting. Nothing was connected.");
  });

  it("each failure in its own words, as an alert with Try again (and Not now where a step can wait)", () => {
    const denied = text(firstRun({ start: "browser", status: status("cancelled", { problem: "denied" }) }));
    expect(denied).toContain("You chose not to allow Ozzie in Planning Center, so nothing was connected.");
    expect(denied).toContain("Try again");
    expect(denied).toContain("Not now");
    const keychain = renderToStaticMarkup(React.createElement(BrowserStep, { failure: connectFailure(status("failed", { problem: "locked" })), resume: null, offline: false, working: false,
      onOpen: none, onBack: none, onNotNow: none }));
    expect(keychain).toContain('role="alert"');
    expect(text(keychain)).toContain("this Mac didn't let Ozzie keep the connection");
    expect(text(keychain)).not.toContain("Not now");
    // Cancelled here is a plain line, not an alert.
    const cancelled = firstRun({ start: "browser", status: status("cancelled") });
    expect(text(cancelled)).toContain("Nothing was connected.");
    expect(cancelled).not.toContain('role="alert"');
  });

  it("a church that already saw its result connects again without the step counter, and failures say service (review M8)", () => {
    const html = firstRun({ start: "browser", again: true, status: status("expired") });
    const t = text(html);
    expect(t).toContain("Connect Planning Center again");
    expect(t).not.toMatch(/Step \d of 3|Next, allow Ozzie/u);
    expect(t).not.toContain("Sunday");
    expect(text(firstRun({ start: "browser", status: status("failed", { problem: "invalid-token" }) }))).toContain("Connect again to see your service.");
  });

  it("a copy without Ozzie's own registration shows its own form, under its own name", () => {
    expect(text(firstRun({ start: "browser", builtIn: false }))).toContain("For a copy of Ozzie you built yourself");
  });
});

describe("waiting for Allow (S3) and back (S4)", () => {
  it("says what to do in the browser, with a new attempt and Cancel, and no countdown", () => {
    const t = text(firstRun({ start: "browser", status: status("waiting") }));
    expect(t).toContain("Step 2 of 3");
    expect(t).toContain("Waiting for you to choose Allow in your browser");
    expect(t).toContain("Sign in to Planning Center if it asks.");
    expect(t).toContain("If it asks which church, choose yours.");
    // macOS 14+ may keep the browser in front, so the step says both ways back (review M5).
    expect(t).toContain("Choose Allow. Then come back to Ozzie: it comes to the front, or press Go back to Ozzie on that page.");
    expect(t).not.toContain("comes back to the front by itself");
    expect(t).toContain("Open the page again");
    expect(t).toContain("Cancel");
    expect(t).not.toMatch(/five minutes|5 minutes|seconds left/u);
  });

  it("while Planning Center checks, and after four minutes, one calm line", () => {
    expect(text(renderToStaticMarkup(React.createElement(WaitingStep, { checking: true, slow: false, working: false, onAgain: none, onCancel: none }))))
      .toContain("Planning Center said yes. Checking which church it is…");
    expect(text(renderToStaticMarkup(React.createElement(WaitingStep, { checking: false, slow: true, working: false, onAgain: none, onCancel: none }))))
      .toContain("Still there? Ozzie waits about one more minute, then you can start again.");
  });

  it("back from the browser: the church it connected to, when, and a way out if it's the wrong one", () => {
    const t = text(renderToStaticMarkup(React.createElement(ConnectedBanner, { church: "Fictional Grace Church", checkedAt: "4:43 PM", onNotMine: none })));
    expect(t).toContain("Connected to Fictional Grace Church");
    expect(t).toContain("Signed in to Planning Center as part of Fictional Grace Church · checked 4:43 PM");
    expect(t).toContain("This isn't my church");
    const sheet = text(renderToStaticMarkup(React.createElement(NotMyChurchSheet, { church: "Fictional Grace Church", working: false, onDisconnect: none, onKeep: none })));
    expect(sheet).toContain("Disconnect Fictional Grace Church?");
    expect(sheet).toContain("Disconnect and try again");
    expect(sheet).toContain("Keep Fictional Grace Church");
  });
});

describe("the app", () => {
  it("keeps Settings and Visitor cards, and draws no page on a Mac with nothing saved until launch has decided", () => {
    const html = renderToStaticMarkup(React.createElement(App));
    expect(html).toContain("Visitor cards");
    expect(html).toContain("Settings");
    expect(html).not.toContain(INTRO.titles[0]);
    // A brand-new Mac shows the first screen at once, with no flash of Today before it (0.3.0 live click-through);
    // a Mac with a church saved shows Today straight away (relaunch.test.ts).
    expect(html).not.toContain("What needs you today");
  });

  it("before connecting, no screen assumes the church meets on Sunday: Ozzie can't know its day yet (walk-through, 2026-11-18)", () => {
    // Except the first screen's title, in the owner's words of 2026-12-01 (issue 64); its sentence says "your next service".
    expect(INTRO.titles[0]).toBe("Ozzie helps you get ready for Sunday");
    expect(text(intro(0)).replace(INTRO.titles[0], "")).not.toMatch(/Sunday/u);
    const before = [
      React.createElement(IntroScreen, { at: 1, onAt: none, onStart: none, onExample: none, onPromises: none }),
      React.createElement(IntroScreen, { at: 2, onAt: none, onStart: none, onExample: none, onPromises: none }),
      React.createElement(PromisesSheet, { onClose: none }),
      React.createElement(BrowserStep, { failure: null, resume: null, offline: false, working: false, onOpen: none, onBack: none, onNotNow: none }),
      React.createElement(BrowserStep, { failure: null, resume: null, offline: false, working: false, onOpen: none, onBack: none, onNotNow: none, again: true }),
      React.createElement(WaitingStep, { checking: false, slow: true, working: false, onAgain: none, onCancel: none }),
    ];
    for (const el of before) expect(text(renderToStaticMarkup(el))).not.toMatch(/Sunday/u);
    for (const line of [...Object.values(FAILURE_TEXT), ...Object.values(RESUME_LINE)]) expect(line).not.toMatch(/Sunday/u);
  });

  it("the AI screens over a page name it by its sidebar name: Back to Services, whatever day the service is on", () => {
    const weekend = dayWords({ sort_date: "2026-11-21T17:00:00Z", times: ["2026-11-21T22:00:00Z", "2026-11-22T15:00:00Z"] }, "America/New_York");
    expect(weekend.kind).toBe("weekend");
    expect(backToName("sunday", UNKNOWN_WORDS)).toBe("Services");
    expect(backToName("sunday", weekend)).toBe("Services");
    expect(backToName("sunday", SUNDAY_WORDS)).toBe("Services");
    expect(backToName("today", UNKNOWN_WORDS)).toBe("Today");
    expect(backToName("connection", UNKNOWN_WORDS)).toBe("Settings");
    expect(backToName("automatic", SUNDAY_WORDS)).toBe("Keeping watch");
  });

  it("the first screens never list the old five steps", () => {
    for (const at of [0, 1, 2] as const) expect(text(intro(at))).not.toMatch(/AI help \(optional\)|Automatic checks and quiet hours|Choose the Sunday to check/u);
  });
});

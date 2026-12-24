// The sign-in sheet (2026-12-10, issue 76; docs/planning/mobile-basics.md, "The sign-in sheet"): on a phone Planning
// Center's sign-in page opens in a sheet over Ozzie, or in the phone's browser where there is no sheet, so no phone
// sentence says the person signs in "in your browser". Each phone sentence is pinned beside the Mac's, which stays word
// for word (docs/planning/phone-wording-readthrough.md, "Sign-in sheet").
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})), Channel: class {} }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { markPhone } from "../src/phone.js";
import { FIRST_RUN, INTRO, introSteps, NotMyChurchSheet, WaitingStep } from "../src/first-run-screens.js";
import { connectFailure, FAILURE_TEXT, FAILURE_TEXT_PHONE } from "../src/first-run-state.js";
import { ConnectionPage } from "../src/connection-page.js";
import { SIGN_IN_FIND, SIGN_IN_FIND_PHONE, WAITING_PHONE } from "../src/planning-center-forms.js";
import { ALLOW_PEOPLE, ALLOW_PEOPLE_PHONE, allowPeople, PEOPLE_BROWSER_PHONE, PEOPLE_ENDS, PEOPLE_WAITING, PEOPLE_WAITING_PHONE, peopleWaiting } from "../src/people-question.js";
import { MORE_AGAIN, MORE_AGAIN_PHONE, MORE_BUTTON, moreAccess, moreAgain, ReadMore, type ReadMoreNeed } from "../src/read-more.js";
import { PeopleQuestion } from "../src/people-question.js";
import { resetOperationsReads } from "../src/operations-reads.js";
import { readMoreStore } from "../src/read-more.js";
import { finishStore, type KeyValue } from "../src/moments.js";
import { installFakeDom } from "./fake-dom.js";
import type { ConnectionStatus } from "../src/connection.js";
import { connectBody } from "../src/today-page.js";
import { attemptCopy, connectionProblem, onDeviceSaid, PHONE_SIGN_IN_UNFINISHED } from "../src/connection.js";
import { startedText, type PlanContext } from "../src/responsibility-views.js";
import { defaultPlan } from "../../../core/src/harness/responsibilities.js";
import { promise } from "../src/promises.js";
import { systemWords } from "../src/church-system.js";

const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
const as = (device: typeof MAC) => markPhone({ classList: { add: () => {} } }, device);
afterEach(() => { as(MAC); });
const html = (element: React.ReactElement) => renderToStaticMarkup(element).replace(/&#x27;/gu, "'");

/** The words a phone may not use for signing in: it may be a sheet over Ozzie, not the browser. */
const IN_THE_BROWSER = /in (?:your|my) browser|sign-in browser/u;

describe("first run and getting started", () => {
  it("the welcome's step, the waiting screen and the wrong church's sheet: the Mac's words as they were, a phone's its own", () => {
    expect(INTRO.firstStep["planning-center"]).toBe("Sign in to Planning Center in your browser, then come back here.");
    expect(FIRST_RUN.waitingTitle).toBe("Waiting for you to choose Allow in your browser");
    expect(FIRST_RUN.waitingSteps).toEqual(["Sign in to Planning Center if it asks.", "If it asks which church, choose yours.", "Choose Allow. Then come back to Ozzie: it comes to the front, or press Go back to Ozzie on that page."]);
    expect(FIRST_RUN.disconnectBody("Fictional Grace Church")).toBe("Ozzie signs out of Fictional Grace Church in Planning Center. Then, in your browser, choose your own church when Planning Center asks. If it doesn't ask, sign out of Planning Center in your browser first.");
    expect(INTRO.firstStepPhone).toBe("Sign in on Planning Center's own sign-in page, then choose Allow.");
    expect(FIRST_RUN.waitingTitlePhone).toBe("Waiting for you to choose Allow in Planning Center");
    // There's no Go back to Ozzie on a phone's return page (that is the Mac's own page), and whether Ozzie comes to the
    // front by itself depends on the phone: the steps end at Allow.
    expect(FIRST_RUN.waitingStepsPhone).toEqual(["Sign in to Planning Center if it asks.", "If it asks which church, choose yours.", "Choose Allow."]);
    // An iPhone's private sheet keeps no sign-in, but whether Planning Center asks which church is Planning Center's,
    // for the account: signing out in the browser helps only where the page opened in the browser (2026-12-10 review,
    // finding 5).
    expect(FIRST_RUN.disconnectBodyPhone("Fictional Grace Church")).toBe("Ozzie signs out of Fictional Grace Church in Planning Center. Then choose your own church when Planning Center asks. If the sign-in opens in your phone's browser and goes straight back to Fictional Grace Church, sign out of Planning Center in that browser first.");

    const waiting = () => html(React.createElement(WaitingStep, { checking: false, slow: false, working: false, onAgain: () => {}, onCancel: () => {} }));
    const wrong = () => html(React.createElement(NotMyChurchSheet, { church: "Fictional Grace Church", working: false, onDisconnect: () => {}, onKeep: () => {} }));
    const mac = waiting();
    expect(mac).toContain(FIRST_RUN.waitingTitle);
    for (const step of FIRST_RUN.waitingSteps) expect(mac).toContain(step);
    expect(wrong()).toContain(FIRST_RUN.disconnectBody("Fictional Grace Church"));
    expect(introSteps("planning-center")[0]).toBe(INTRO.firstStep["planning-center"]);

    as(PIXEL);
    const phone = waiting();
    expect(phone).toContain(FIRST_RUN.waitingTitlePhone);
    for (const step of FIRST_RUN.waitingStepsPhone) expect(phone).toContain(step);
    expect(phone).not.toMatch(IN_THE_BROWSER);
    expect(phone).not.toContain("Go back to Ozzie");
    expect(wrong()).toContain(FIRST_RUN.disconnectBodyPhone("Fictional Grace Church"));
    expect(introSteps("planning-center", true)).toEqual([INTRO.firstStepPhone, INTRO.laterSteps[0]]);
    // The other church systems' steps are as they were: a key, pasted in Ozzie.
    expect(introSteps("b1", true)[0]).toBe(INTRO.firstStep.b1);

    as(IPHONE);
    expect(wrong()).toContain("If the sign-in opens in your iPhone's browser and goes straight back to Fictional Grace Church, sign out of Planning Center in that browser first.");
    expect(wrong()).not.toContain("If it doesn't ask");
  });

  it("a page that didn't open: a phone names Planning Center's sign-in page, not the browser", () => {
    expect(FAILURE_TEXT.browser).toBe("Your browser didn't open. Press the button again. If nothing happens, choose a default web browser in System Settings › Desktop & Dock, then try again.");
    expect(FAILURE_TEXT_PHONE.browser).toBe("Planning Center's sign-in page didn't open. Press the button again. If nothing happens, choose a default browser in your phone's settings, then try again.");
    expect(connectFailure("browser-unavailable")?.text).toBe(FAILURE_TEXT.browser);
    as(PIXEL);
    expect(connectFailure("browser-unavailable")?.text).toBe(FAILURE_TEXT_PHONE.browser);
    as(IPHONE);
    expect(connectFailure("browser-unavailable")?.text).toBe("Planning Center's sign-in page didn't open. Press the button again. If nothing happens, choose a default browser in your iPhone's settings, then try again.");
  });
});

describe("Settings' Planning Center", () => {
  const settings = { clientId: "", organization: "", serviceTypeId: "", planId: "" };
  const waiting = { state: "waiting" as const, organization: "", checked_at_ms: null, source: "", problem: null };
  const page = (status: typeof waiting | null) => html(React.createElement(ConnectionPage, { status, settings, onSettings: () => {}, onStatus: () => {}, oneClick: true }));

  it("the one-click form and a sign-in waiting: the Mac's words as they were, a phone's its own", () => {
    expect(SIGN_IN_FIND).toBe("Sign in to Planning Center in your browser and choose Allow. Ozzie finds your church itself; there's nothing to copy or paste.");
    expect(SIGN_IN_FIND_PHONE).toBe("Sign in on Planning Center's sign-in page and choose Allow. Ozzie finds your church itself; there's nothing to copy or paste.");
    expect(WAITING_PHONE).toBe("Finish signing in on Planning Center's sign-in page. This attempt lasts five minutes.");
    expect(page(null)).toContain(SIGN_IN_FIND);
    expect(page(waiting)).toContain("Finish signing in in your browser. This attempt lasts five minutes.");
    as(PIXEL);
    expect(page(null)).toContain(SIGN_IN_FIND_PHONE);
    expect(page(waiting)).toContain(WAITING_PHONE);
    // The sign-in never says the browser on a phone; the privacy policy row does, since that page opens in the phone's
    // browser (public release, owner decision 2026-12-19), so it is left out here.
    const signIn = page(waiting).replace(/<section class="settings-sec" aria-labelledby="privacy-title">.*?<\/section>/su, "");
    expect(signIn).not.toContain("Read the privacy policy");
    expect(signIn).not.toMatch(IN_THE_BROWSER);
    expect(page(waiting)).toContain("It opens in your browser.");
  });

  it("a sign-in that couldn't open, a saved one gone, and a switch of church: said on a phone without the browser", () => {
    expect(connectionProblem("browser-unavailable")).toBe("The sign-in browser could not open. Try again after checking the default browser.");
    expect(connectionProblem("invalid-token")).toBe("No usable saved connection was found. Connect again in your browser.");
    const signIn = "Signing in to organization 6006 opens Planning Center in your browser. After you sign in, Ozzie asks before it stops using Fictional Grace Church.";
    expect(onDeviceSaid(signIn, false)).toBe(signIn);
    as(PIXEL);
    expect(connectionProblem("browser-unavailable")).toBe("Planning Center's sign-in page could not open. Try again after checking the phone's default browser.");
    expect(connectionProblem("invalid-token")).toBe("No usable saved connection was found. Connect again.");
    expect(onDeviceSaid(signIn)).toBe("Signing in to organization 6006 opens Planning Center's sign-in page. After you sign in, Ozzie asks before it stops using Fictional Grace Church.");
    as(IPHONE);
    expect(connectionProblem("browser-unavailable")).toBe("Planning Center's sign-in page could not open. Try again after checking the iPhone's default browser.");
  });
});

describe("a sign-in that didn't finish on Planning Center's sign-in page (2026-12-10 review, finding 4)", () => {
  // An iPhone's sheet that failed, or came back with a return its sign-in refused, ends that sign-in as a failure
  // (native `invalid-callback`, `state-mismatch`), which a phone couldn't reach before. First run, the People question
  // and Calendar, People and Groups say it in their words for a failure already; Settings says this, never the Mac's
  // check-or-revoke sentence, which stays the Mac's.
  const settings = { clientId: "", organization: "", serviceTypeId: "", planId: "" };
  const failed = (problem: string) => ({ state: "failed" as const, organization: "", checked_at_ms: null, source: "", problem });
  it("Settings says the sign-in didn't finish and nothing changed; the Mac's words are as they were", () => {
    const mac = "The connection could not be checked. If you were disconnecting, revocation is unconfirmed; try again.";
    expect(connectionProblem("invalid-callback")).toBe(mac);
    expect(connectionProblem("state-mismatch")).toBe(mac);
    expect(PHONE_SIGN_IN_UNFINISHED).toBe("Planning Center's sign-in didn't finish, so nothing changed. Try again.");
    for (const device of [PIXEL, IPHONE]) {
      as(device);
      for (const problem of ["invalid-callback", "state-mismatch"]) {
        expect(connectionProblem(problem)).toBe(PHONE_SIGN_IN_UNFINISHED);
        const page = html(React.createElement(ConnectionPage, { status: failed(problem), settings, onSettings: () => {}, onStatus: () => {}, oneClick: true }));
        expect(page).toContain(PHONE_SIGN_IN_UNFINISHED);
        expect(page).not.toContain("revocation");
        // The church in use kept: said with it.
        expect(attemptCopy(failed(problem), { organization: "1001", name: "Fictional Grace Church" })).toBe(`${PHONE_SIGN_IN_UNFINISHED} Ozzie still uses Fictional Grace Church.`);
      }
      // Anything else as before.
      expect(connectionProblem("busy")).toBe("The previous connection check is still stopping. Try again shortly.");
    }
  });
});

describe("asking for more access", () => {
  it("People for the cards, and Calendar, People and Groups: the Mac's buttons and lines as they were, a phone's its own", () => {
    expect(ALLOW_PEOPLE).toBe("Allow People access in my browser");
    expect(PEOPLE_WAITING).toBe("Waiting for you to choose Allow in your browser…");
    expect(PEOPLE_ENDS.browser).toBe("Your browser didn't open. Press the button again. If nothing happens, choose a default web browser in System Settings › Desktop & Dock.");
    expect(MORE_AGAIN).toBe("Allow Calendar, People and Groups again in my browser");
    expect([allowPeople(), peopleWaiting(), moreAgain()]).toEqual([ALLOW_PEOPLE, PEOPLE_WAITING, MORE_AGAIN]);
    expect(moreAccess()).toBe(`Planning Center gives Calendar, People and Groups together, in one sign-in in your browser, and words them as read-and-write. ${promise("connectAnd")} ${promise("names")}`);
    expect(ALLOW_PEOPLE_PHONE).toBe("Allow People access in Planning Center");
    expect(PEOPLE_WAITING_PHONE).toBe("Waiting for you to choose Allow in Planning Center…");
    expect(PEOPLE_BROWSER_PHONE).toBe("Planning Center's sign-in page didn't open. Press the button again. If nothing happens, choose a default browser in your phone's settings.");
    expect(MORE_AGAIN_PHONE).toBe("Allow Calendar, People and Groups again in Planning Center");
    as(PIXEL);
    expect([allowPeople(), peopleWaiting(), moreAgain()]).toEqual([ALLOW_PEOPLE_PHONE, PEOPLE_WAITING_PHONE, MORE_AGAIN_PHONE]);
    expect(moreAccess()).toBe(`Planning Center gives Calendar, People and Groups together, in one sign-in, and words them as read-and-write. ${promise("connectAnd")} ${promise("names")}`);
  });
});

// The same words as the page shows them (2026-12-10 review, finding 6): each surface mounted on the fake document, on a
// Mac, an Android phone and an iPhone, so a component that stopped using its phone wording would fail here, not only a
// helper's own test.
describe("asking for more access, as the page shows it", () => {
  const dom = installFakeDom();
  const SETTINGS = { clientId: "", organization: "1001", serviceTypeId: "1500", planId: "92902197" };
  const SERVICES: ConnectionStatus = { state: "connected", organization: "1001", checked_at_ms: 1, source: "native", problem: null, scopes: "services" };
  const WAITING: ConnectionStatus = { state: "waiting", organization: "1001", checked_at_ms: null, source: "", problem: null };
  const kv = (): KeyValue => { const map = new Map<string, string>(); return { getItem: k => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); } }; };
  const DEVICES = [["a Mac", MAC], ["an Android phone", PIXEL], ["an iPhone", IPHONE]] as const;
  async function mounted() {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(dom.root as unknown as Element);
    const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
    return {
      show: async (element: React.ReactElement) => { await act(async () => { root.render(element); }); await settle(); },
      press: async (label: string) => { const b = dom.button(label); if (!b) throw new Error(`no "${label}" in: ${dom.seen()}`); await act(async () => { dom.press(b); }); await settle(); },
      unmount: async () => { await act(async () => { root.unmount(); }); },
    };
  }

  it("Calendar, People and Groups: the offer, its sign-in waiting, and the access lost", async () => {
    for (const [device, agent] of DEVICES) {
      as(agent);
      resetOperationsReads();
      const phone = agent !== MAC;
      const store = readMoreStore(kv), finish = finishStore(kv);
      const card = (need: ReadMoreNeed, status: ConnectionStatus) => React.createElement(ReadMore, {
        need, place: "service", status, settings: SETTINGS, onStatus: () => {}, church: "Fictional Grace Church", oneClick: true, store, finish,
      });
      const page = await mounted();
      await page.show(card("sign-in", SERVICES));
      expect(dom.seen(), device).toContain(moreAccess());
      expect(moreAccess().includes("in your browser"), device).toBe(!phone);
      // Its sign-in, waiting: the People question's waiting line, in the device's words.
      await page.press(MORE_BUTTON);
      await page.show(card("sign-in", WAITING));
      expect(dom.seen(), device).toContain(phone ? PEOPLE_WAITING_PHONE : PEOPLE_WAITING);
      await page.unmount();
      resetOperationsReads();
      const lost = await mounted();
      await lost.show(card("lost", SERVICES));
      expect(dom.button(phone ? MORE_AGAIN_PHONE : MORE_AGAIN), device).not.toBeNull();
      if (phone) expect(dom.seen(), device).not.toMatch(IN_THE_BROWSER);
      await lost.unmount();
    }
  });

  it("People for the cards: the button, its sign-in waiting, and a page that didn't open", async () => {
    for (const [device, agent] of DEVICES) {
      as(agent);
      const phone = agent !== MAC;
      const question = (start: () => Promise<unknown>) => React.createElement(PeopleQuestion, {
        purpose: "cards", onAddressed: () => {}, onClose: () => {}, pollMs: 1,
        access: { start, status: async () => WAITING, cancel: async () => null },
      });
      const waits = await mounted();
      await waits.show(question(async () => WAITING));
      expect(dom.button(phone ? ALLOW_PEOPLE_PHONE : ALLOW_PEOPLE), device).not.toBeNull();
      await waits.press(phone ? ALLOW_PEOPLE_PHONE : ALLOW_PEOPLE);
      expect(dom.seen(), device).toContain(phone ? PEOPLE_WAITING_PHONE : PEOPLE_WAITING);
      await waits.press("Cancel");
      await waits.unmount();
      const closed = await mounted();
      await closed.show(question(async () => { throw "browser-unavailable"; }));
      await closed.press(phone ? ALLOW_PEOPLE_PHONE : ALLOW_PEOPLE);
      const said = agent === IPHONE ? PEOPLE_BROWSER_PHONE.replace("your phone's", "your iPhone's") : phone ? PEOPLE_BROWSER_PHONE : PEOPLE_ENDS.browser;
      expect(dom.seen(), device).toContain(said);
      if (phone) expect(dom.seen(), device).not.toMatch(IN_THE_BROWSER);
      await closed.unmount();
    }
  });
});

describe("Today and Keeping watch", () => {
  it("the not-connected card and a job waiting for the sign-in: the Mac's words as they were, a phone's without the browser", () => {
    expect(connectBody()).toBe(`Nothing on this page is about your church yet. Connecting is a sign-in in your browser, and ${promise("connectAnd")}`);
    const breeze = connectBody(systemWords("breeze"));
    expect(breeze).toMatch(/^Nothing on this page is about your church yet\. Connecting takes a key from your church's Breeze, /u);
    const FRI = "2026-11-20T15:00:00.000Z", ET = "America/New_York";
    const plan = defaultPlan("keep-sunday-covered", FRI, ET);
    const signing: PlanContext = { organization: "1001", granted: ["services"], modelReady: true, connected: true, signingIn: true, zone: ET, now: () => FRI };
    expect(startedText(plan, signing)).toMatch(/^Ozzie will check once the Planning Center sign-in in your browser is done, then /u);
    as(PIXEL);
    expect(connectBody()).toBe(`Nothing on this page is about your church yet. Connecting is a sign-in to Planning Center, and ${promise("connectAnd")}`);
    expect(connectBody(systemWords("planning-center"))).toBe(connectBody());
    // Another church system connects with its key, on a phone as on a Mac.
    expect(connectBody(systemWords("breeze"))).toBe(breeze);
    expect(startedText(plan, signing)).toMatch(/^Ozzie will check once the Planning Center sign-in is done, then /u);
  });
});

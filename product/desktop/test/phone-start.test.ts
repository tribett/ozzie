// Getting started on a phone, part 1 (phone-start.tsx), piece by piece: which service a phone reads first, what a read
// under way says on a phone and on a Mac, and what a screen reader is told of it, the sheet's lines and its offline
// button, and the welcome: its heading, its card's label first, its pages as a list, whose title takes the keyboard when
// a finger swipes to it but not when a screen reader reads on, and its dots over the buttons. The whole flow is walked
// in phone-start-app.test.ts. Fictional data only.
import { readFileSync } from "node:fs";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { installFakeDom } from "./fake-dom.js";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
import { connectLines, dragTo, exampleCard, PHONE_START, PhoneConnectSheet, PhoneFirstReadCard, PhoneWelcome, whatToPin, usePhoneFirstRead, type PhoneFirstRead } from "../src/phone-start.js";
import { pickStep, readingLine, SERVICE, soonestService } from "../src/your-service.js";
import { PageControls } from "../src/sunday-page.js";
import type { Settings } from "../src/sunday-source.js";
import type { SundayCapture } from "../../../core/src/sunday-capture.js";
import { defaultRules } from "../src/sunday-source.js";
import { FIRST_RUN } from "../src/first-run-screens.js";
import { markPhone } from "../src/phone.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { fakeNative, NOTHING_PLANNED, pickReply as reply, planNext, SATURDAY_NIGHT, SUNDAY_MORNING, YOUTH_NIGHT } from "./onboarding-fakes.js";
import { parsePick, type PlanOption, type ServicePick } from "../src/onboarding-bridge.js";

const dom = installFakeDom({ focus: true });
const tick = () => new Promise(r => setTimeout(r, 0));
type El = { tagName?: string; textContent: string; childNodes: El[] } & Record<string, unknown>;
const all = (n: El): El[] => [n, ...n.childNodes.flatMap(all)];
const attr = (n: El | undefined | null, a: string) => (n as unknown as { getAttribute?: (a: string) => string | null } | undefined)?.getAttribute?.(a) ?? null;
const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
/** Words as static markup writes them. */
const html = (s: string) => s.replaceAll("'", "&#x27;");
/** A `pick_service` answer as the page reads it. */
const pickReply = (...services: unknown[]): ServicePick => parsePick(reply(...services))!;
afterEach(() => { markPhone({ classList: { add: () => {} } }, MAC); });

describe("which service a phone reads first (getting started 4: the soonest, without asking)", () => {
  // The Friday before the fictional church's weekend, as the app walks are.
  const NOW = "2026-11-20T15:05:00Z";
  it("reads the service whose next plan is soonest, whatever order native lists them in", () => {
    const d = soonestService(pickReply(YOUTH_NIGHT, SUNDAY_MORNING, SATURDAY_NIGHT), NOW);
    expect(d).toMatchObject({ kind: "one", service: { id: SATURDAY_NIGHT.id }, plan: { id: SATURDAY_NIGHT.next.id }, zone: "America/Chicago" });
  });
  it("leaves out services with nothing planned, and with nothing planned anywhere it waits as the Mac does", () => {
    expect(soonestService(pickReply(NOTHING_PLANNED, SUNDAY_MORNING), NOW)).toMatchObject({ kind: "one", service: { id: SUNDAY_MORNING.id } });
    expect(soonestService(pickReply(NOTHING_PLANNED), NOW)).toMatchObject({ kind: "none" });
    expect(soonestService(pickReply(), NOW)).toEqual({ kind: "no-services" });
  });
  it("a tie goes to the service native listed first", () => {
    const twin = { ...SUNDAY_MORNING, id: "1501", name: "Sunday Morning (second campus)", next: { ...SUNDAY_MORNING.next, id: "92902198" } };
    expect(soonestService(pickReply(twin, SUNDAY_MORNING), NOW)).toMatchObject({ kind: "one", service: { id: "1501" } });
    expect(soonestService(pickReply(SUNDAY_MORNING, twin), NOW)).toMatchObject({ kind: "one", service: { id: SUNDAY_MORNING.id } });
  });
  it("never claims the soonest when native couldn't read every service: past the first 20, or one not read, it asks", () => {
    expect(soonestService({ ...pickReply(SUNDAY_MORNING, SATURDAY_NIGHT), more: true }, NOW)).toEqual({ kind: "several" });
    expect(soonestService({ ...pickReply(SUNDAY_MORNING), more: true }, NOW)).toEqual({ kind: "several" });
    expect(soonestService(pickReply(SATURDAY_NIGHT, { ...YOUTH_NIGHT, next: null, problem: "not-read" }), NOW)).toEqual({ kind: "several" });
  });
  it("skips a next plan whose day has passed in the church's zone", () => {
    // Sunday morning, November 22, in Chicago: Saturday Night's plan of the 21st has passed; Sunday Morning's hasn't.
    const sunday = "2026-11-22T14:00:00Z";
    expect(soonestService(pickReply(SATURDAY_NIGHT, SUNDAY_MORNING), sunday)).toMatchObject({ kind: "one", service: { id: SUNDAY_MORNING.id } });
    // Every plan passed: nothing planned, so it waits.
    expect(soonestService(pickReply(SATURDAY_NIGHT), sunday)).toMatchObject({ kind: "none" });
  });
});

describe("a read under way (getting started 6)", () => {
  it("on a phone says to keep Ozzie open, from the start, and never that it keeps going in the background", () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    for (const elapsed of [0, 30, 90, 600]) {
      expect(readingLine(elapsed)).toBe("This can take a minute or two. Keep Ozzie open until this finishes.");
      expect(readingLine(elapsed)).not.toContain("background");
    }
  });
  it("on a Mac says what it always said", () => {
    expect(readingLine(10, false)).toBe(SERVICE.usually);
    expect(readingLine(90, false)).toBe("Still reading. Larger churches take longer; you can wait here or come back later. Ozzie keeps going in the background.");
  });
});

describe("\"Ozzie reads your Planning Center\" (plan S)", () => {
  it("says the reading promise, the password line and Planning Center's own wording, in that order, and the one change once", () => {
    expect(connectLines()).toEqual([
      "Ozzie reads Planning Center. It changes nothing there, except one change you turn on and confirm.",
      "Your password stays with Planning Center. Ozzie never sees it, and you can disconnect any time.",
      "Planning Center's page may say Ozzie could also make changes. That's how Planning Center words every connection.",
    ]);
    expect(connectLines().join(" ").split("except one change you turn on and confirm").length - 1).toBe(1);
  });
  it("offline, its button waits, with the phone's own sentence", () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const sheet = renderToStaticMarkup(React.createElement(PhoneConnectSheet, { failure: null, resume: null, offline: true, working: false, onOpen() {}, onNotNow() {} }));
    expect(sheet).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${PHONE_START.open}</button>`, "u"));
    expect(sheet).toContain(html(FIRST_RUN.offlinePhone));
    expect(sheet).toContain(`>${FIRST_RUN.notNow}</button>`);
  });
  it("a sign-in that didn't finish says so above the button; a failure with its own Try again replaces the button", () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const resumed = renderToStaticMarkup(React.createElement(PhoneConnectSheet, { failure: null, resume: "Last time, Planning Center didn't finish connecting. Nothing was connected.", offline: false, working: false, onOpen() {}, onNotNow() {} }));
    expect(resumed).toContain(html("Last time, Planning Center didn't finish connecting. Nothing was connected."));
    const failed = renderToStaticMarkup(React.createElement(PhoneConnectSheet, { failure: { row: 2, text: "That took longer than 5 minutes, so Ozzie stopped waiting. Nothing was connected.", alert: true, notNow: true },
      resume: null, offline: false, working: false, onOpen() {}, onNotNow() {} }));
    expect(failed).toContain("That took longer than 5 minutes");
    expect(failed).toContain(">Try again</button>");
    expect(failed).not.toContain(`>${PHONE_START.open}</button>`);
  });
});

describe("the welcome (plan W)", () => {
  it("its card is the example church's answer, labelled as the example, with no one's name", () => {
    const { question, card } = exampleCard(defaultRules);
    expect(question).toMatch(/covered\?$/u);
    expect(card.text).toMatch(/^(?:Not yet\. |Nothing )/u);
    for (const name of Object.values(nov22Capture().names)) expect(card.text).not.toContain(name);
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const welcome = renderToStaticMarkup(React.createElement(PhoneWelcome, { rules: defaultRules, resume: null, onConnect() {}, onExample() {}, onPromises() {} }));
    expect(welcome).toContain("Example church, not real.");
    expect(welcome).toContain(html(card.text));
  });

  it("for a screen reader: a heading of its own, the card's label before its answer, and the pages a list; the dots over the buttons", () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const welcome = renderToStaticMarkup(React.createElement(PhoneWelcome, { rules: defaultRules, resume: null, onConnect() {}, onExample() {}, onPromises() {} }));
    expect(welcome).toMatch(/^<section class="fr phone-start" aria-labelledby="phone-start-title"><h1 id="phone-start-title" class="sr-only">Welcome to Ozzie<\/h1>/u);
    const label = welcome.indexOf("Example church, not real."), question = welcome.indexOf('id="phone-start-card-q"'), answer = welcome.indexOf('id="phone-start-card-a"');
    expect(label).toBeGreaterThan(0);
    expect(label).toBeLessThan(question);
    expect(question).toBeLessThan(answer);
    expect(welcome).toMatch(/<ol class="phone-start-pages" role="list"/u);
    // The dots are the first thing in the pinned buttons' box, so they are never under it.
    expect(welcome).toMatch(/<div class="phone-start-acts"><div class="phone-start-first"><div class="phone-start-place"><button[^>]*aria-label="Page before" disabled="">.*?<\/button><p class="phone-start-dots" aria-hidden="true"><span class="is-at"><\/span><span><\/span><span><\/span><\/p><button[^>]*aria-label="Next page">.*?<\/button><\/div><button[^>]*>Connect Planning Center<\/button>/u);
  });

  it("pins every button only while they leave the page room: else the arrows and Connect alone, else nothing (issue 132)", () => {
    // Heights measured in Chrome: the arrows' row, Connect; then the example and "B1 Church, Breeze or Genesis?". Under
    // them 8px, and the phone's own bar: 24 for Android's gesture bar, 48 for its three buttons, 21 and 34 on an iPhone.
    for (const bar of [0, 24, 48]) expect(whatToPin([28, 50], [50, 48], 8 + bar, 640), `360 by 640 at 100%, bar ${bar}`).toBe("all");
    for (const bar of [0, 24, 48]) expect(whatToPin([28, 102], [102, 120], 8 + bar, 640), `360 by 640 at 200%, bar ${bar}`).toBe("first");
    expect(whatToPin([28, 102], [102, 120], 32, 915), "412 by 915 at 200%").toBe("first");
    expect(whatToPin([28, 50], [50, 48], 32, 412), "a phone on its side").toBe("first");
    expect(whatToPin([28, 96, 62], [62, 80], 29, 375), "on its side at 200%, with a line over the buttons").toBe("none");
    // The phone's own bar counts: 16, 28, 10, 100 and 4 are 158 of 169 on their own, and over it with 21 and 8 under them.
    expect(whatToPin([28, 100], [50, 48], 0, 375)).toBe("first");
    expect(whatToPin([28, 100], [50, 48], 29, 375)).toBe("none");
    // Nothing measured yet, or no screen height: as drawn first.
    expect(whatToPin([], [], 0, 0)).toBe("all");
    expect(whatToPin([28, 50], [50, 48], 8, Number.NaN)).toBe("all");
  });

  it("pins again as the phone's text grows and shrinks, with no resize, and as it is turned (issue 132)", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const watched: unknown[] = [];
    let grown = () => {}, letGo = 0;
    vi.stubGlobal("ResizeObserver", class { constructor(tell: () => void) { grown = tell; } observe(el: unknown) { watched.push(el); } disconnect() { letGo++; } });
    const resized: (() => void)[] = [];
    const listens = vi.spyOn(window, "addEventListener").mockImplementation(((type: string, heard: () => void) => { if (type === "resize") resized.push(heard); }) as never);
    const height = window.innerHeight;
    Object.assign(window, { innerHeight: 640 });
    vi.stubGlobal("getComputedStyle", () => ({ bottom: "8px", overflowY: "auto" }));
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(React.createElement(PhoneWelcome, { rules: defaultRules, resume: null, onConnect() {}, onExample() {}, onPromises() {} })); await tick(); });
    const classed = (c: string) => all(dom.root as unknown as El).find(n => String(attr(n, "class")).split(" ").includes(c))!;
    const section = () => attr(classed("phone-start"), "class");
    const parts = [classed("phone-start-place"), classed("btn-primary"), classed("btn-quiet"), classed("phone-start-others")];
    expect(watched).toEqual(parts);
    const tall = (...heights: number[]) => parts.forEach((p, i) => { Object.assign(p, { offsetHeight: heights[i] }); });
    const told = (by: () => void) => act(async () => { by(); await tick(); });
    expect(section()).toBe("fr phone-start");
    tall(28, 102, 102, 120);
    await told(() => grown());
    expect(section()).toBe("fr phone-start pins-first");
    tall(28, 50, 50, 48);
    await told(() => grown());
    expect(section()).toBe("fr phone-start");
    // Turned on its side: the same buttons, a shorter screen.
    Object.assign(window, { innerHeight: 375 });
    await told(() => { for (const heard of resized) heard(); });
    expect(section()).toBe("fr phone-start pins-first");
    Object.assign(window, { innerHeight: 200 });
    await told(() => { for (const heard of resized) heard(); });
    expect(section()).toBe("fr phone-start pins-none");
    // An arrow's turn brings the title out from under what is pinned now: nothing, then the first button alone.
    const moved: unknown[] = [];
    Object.defineProperty(classed("phone-start-pages"), "parentElement", { value: { scrollHeight: 900, clientHeight: 600, getBoundingClientRect: () => ({ top: 0 }), scrollBy: (by: unknown) => { moved.push(by); } } });
    Object.assign(classed("phone-start-pages"), { clientWidth: 390, scrollTo() {}, getBoundingClientRect: () => ({ top: 90 }) });
    for (const c of ["phone-start-acts", "phone-start-first"]) Object.assign(classed(c), { getBoundingClientRect: () => ({ top: c === "phone-start-first" ? 150 : 0 }) });
    const turn = (l: string) => { const b = all(dom.root as unknown as El).find(n => attr(n, "aria-label") === l)!; (b[Object.keys(b).find(k => k.startsWith("__reactProps$"))!] as Record<string, () => void>).onClick!(); };
    await told(() => turn("Next page"));
    expect(moved).toEqual([]);
    expect(all(dom.root as unknown as El).filter(n => n.tagName === "LI" && String(attr(n, "class")).startsWith("phone-start-page")).map(n => attr(n, "class"))).toEqual(["phone-start-page", "phone-start-page is-at", "phone-start-page"]);
    Object.assign(window, { innerHeight: 375 });
    await told(() => { for (const heard of resized) heard(); });
    expect(section()).toBe("fr phone-start pins-first");
    await told(() => turn("Next page"));
    expect(moved).toEqual([{ top: 82, behavior: "smooth" }]);
    await act(async () => { root.unmount(); });
    expect(letGo).toBe(1);
    listens.mockRestore();
    Object.assign(window, { innerHeight: height });
    vi.unstubAllGlobals();
  });

  it("on an iPhone, a finger's swipe moves the keyboard to the page it brings in; a screen reader reading on doesn't", async () => {
    markPhone({ classList: { add: () => {} } }, IPHONE);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(React.createElement(PhoneWelcome, { rules: defaultRules, resume: null, onConnect() {}, onExample() {}, onPromises() {} })); await tick(); });
    const focused = () => (dom.focused() as unknown as El | null)?.textContent;
    expect(focused()).toBe("1 of 3: Ozzie helps you get ready for Sunday");
    const pages = all(dom.root as unknown as El).find(n => n.tagName === "OL" && String(attr(n, "class")).includes("phone-start-pages"))!;
    const props = pages[Object.keys(pages).find(k => k.startsWith("__reactProps$"))!] as Record<string, (e: unknown) => void>;
    const dots = () => all(dom.root as unknown as El).find(n => String(attr(n, "class")).includes("phone-start-dots"))!.childNodes.map(d => attr(d, "class"));
    // A screen reader reading on scrolls the pages too: the dots follow, and its place stays where it is reading.
    await act(async () => { props.onScroll!({ currentTarget: { scrollLeft: 390, clientWidth: 390 } }); await tick(); });
    expect(dots()).toEqual([null, "is-at", null]);
    expect(focused()).toBe("1 of 3: Ozzie helps you get ready for Sunday");
    // A finger's swipe to the last page: its title takes the keyboard.
    await act(async () => { props.onTouchStart!({}); props.onScroll!({ currentTarget: { scrollLeft: 780, clientWidth: 390 } }); await tick(); });
    expect(dots()).toEqual([null, null, "is-at"]);
    expect(focused()).toBe("3 of 3: What happens next");
    await act(async () => { root.unmount(); });
  });

  it("how far, or how fast, a finger turns Android's page (issue 132)", () => {
    expect(dragTo(0, 140, 900, 390, 2), "past a third").toBe(1);
    expect(dragTo(0, 120, 900, 390, 2), "short and slow").toBe(0);
    expect(dragTo(0, 40, 90, 390, 2), "a flick").toBe(1);
    expect(dragTo(0, 15, 10, 390, 2), "hardly moved").toBe(0);
    expect(dragTo(1, -40, 90, 390, 2)).toBe(0);
    expect(dragTo(0, -300, 200, 390, 2), "nothing before the first").toBe(0);
    expect(dragTo(2, 300, 200, 390, 2), "nor after the last").toBe(2);
  });

  it("on Android the pages are no scrolling list, which TalkBack went round and round in: Ozzie moves them under the finger (issue 132)", async () => {
    const css = readFileSync(new URL("../src/phone-start.css", import.meta.url), "utf8");
    expect(css).toContain("html.on-phone .oz.phone-android .phone-start-pages { overflow: hidden; touch-action: pan-y pinch-zoom; }");
    // The hidden page numbers are placed within the list, so nothing sticks out that could be slid sideways.
    expect(css).toContain("html.on-phone .oz.phone-shell .phone-start-pages { position: relative;");
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    const open = async (device: typeof PIXEL) => {
      markPhone({ classList: { add: () => {} } }, device);
      const root = createRoot(dom.root as unknown as Element);
      await act(async () => { root.render(React.createElement(PhoneWelcome, { rules: defaultRules, resume: null, onConnect() {}, onExample() {}, onPromises() {} })); await tick(); });
      const pages = all(dom.root as unknown as El).find(n => n.tagName === "OL" && String(attr(n, "class")).includes("phone-start-pages"))!;
      const props = pages[Object.keys(pages).find(k => k.startsWith("__reactProps$"))!] as Record<string, ((e: unknown) => void) | undefined>;
      return { root, pages, props };
    };
    // An iPhone scrolls them itself.
    const iphone = await open(IPHONE);
    expect(iphone.props.onPointerMove).toBeUndefined();
    await act(async () => { iphone.root.unmount(); });

    const { root, pages, props } = await open(PIXEL);
    const classes = new Set<string>(), moves: unknown[] = [], caught: number[] = [];
    Object.assign(pages, { clientWidth: 390, scrollLeft: 0, scrollTo: (to: unknown) => { moves.push(to); }, setPointerCapture: (id: number) => { caught.push(id); },
      classList: { add: (c: string) => { classes.add(c); }, remove: (c: string) => { classes.delete(c); } } });
    const point = (type: string, clientX: number, clientY: number, timeStamp: number, more: object = {}) =>
      act(async () => { props[type]!({ currentTarget: pages, isPrimary: true, pointerId: 7, clientX, clientY, timeStamp, ...more }); await tick(); });
    const left = () => (pages as unknown as { scrollLeft: number }).scrollLeft;
    // A tap, and a finger reading on up the page, move nothing.
    await point("onPointerDown", 300, 400, 0);
    await point("onPointerMove", 296, 402, 20);
    await point("onPointerMove", 280, 340, 40);
    expect([left(), moves, caught]).toEqual([0, [], []]);
    await point("onPointerCancel", 280, 340, 50);
    // Across: the pages follow the finger, unsnapped, then go to the next one.
    await point("onPointerDown", 300, 400, 100);
    await point("onPointerMove", 250, 402, 200);
    expect([left(), [...classes], caught]).toEqual([50, ["is-dragged"], [7]]);
    // Another finger changes nothing.
    await point("onPointerMove", 10, 402, 210, { pointerId: 8 });
    expect(left()).toBe(50);
    await point("onPointerMove", 120, 402, 600);
    await point("onPointerUp", 120, 402, 700);
    expect(moves).toEqual([{ left: 390, behavior: "smooth" }]);
    expect([...classes], "unsnapped until it rests").toEqual(["is-dragged"]);
    await act(async () => { await new Promise(r => setTimeout(r, 1_100)); });
    expect([...classes]).toEqual([]);
    // Its title out of sight above, read far down at a large text size: brought back once the finger lets go, never before
    // (review round 8, M1).
    const up: unknown[] = [];
    Object.defineProperty(pages, "parentElement", { configurable: true, value: { scrollHeight: 900, clientHeight: 600, getBoundingClientRect: () => ({ top: 0 }), scrollBy: (by: unknown) => { up.push(by); } } });
    vi.stubGlobal("getComputedStyle", () => ({ overflowY: "auto" }));
    Object.assign(pages, { scrollLeft: 390, getBoundingClientRect: () => ({ top: -130 }) });
    await point("onPointerDown", 300, 400, 1_900);
    await point("onPointerMove", 100, 402, 1_940);
    expect(up).toEqual([]);
    await point("onPointerUp", 100, 402, 1_960);
    expect(up).toEqual([{ top: -138, behavior: "smooth" }]);
    // In sight by its usual room, but a title four lines tall isn't (round 10, L2).
    Object.assign(pages, { scrollLeft: 390, getBoundingClientRect: () => ({ top: 400 }) });
    vi.stubGlobal("window", Object.assign(globalThis.window, { innerHeight: 520 }));
    for (const t of all(pages).filter(n => n.tagName === "H2")) Object.assign(t, { offsetHeight: 180 });
    await point("onPointerDown", 100, 400, 1_970);
    await point("onPointerMove", 300, 402, 1_985);
    await point("onPointerUp", 300, 402, 1_990);
    expect(up.splice(1)).toEqual([{ top: 392, behavior: "smooth" }]);
    // The phone takes the finger mid-way: back to the page it was on, and no move up or down.
    Object.assign(pages, { scrollLeft: 390 });
    await point("onPointerDown", 100, 400, 2_000);
    await point("onPointerMove", 300, 402, 2_100);
    await point("onPointerCancel", 300, 402, 2_150);
    expect(moves.at(-1)).toEqual({ left: 390, behavior: "smooth" });
    expect(up).toHaveLength(1);
    await act(async () => { root.unmount(); });
    vi.unstubAllGlobals();
  });

  it("on Android the keyboard goes to the page a finger lets go on, never to one it only passed (review of 96cdf093f, M3)", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    const resizes: (() => void)[] = [];
    const add = (globalThis.window as unknown as { addEventListener: unknown }).addEventListener;
    Object.assign(globalThis.window, { innerWidth: 390, addEventListener: (type: string, f: () => void) => { if (type === "resize") resizes.push(f); } });
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(React.createElement(PhoneWelcome, { rules: defaultRules, resume: null, onConnect() {}, onExample() {}, onPromises() {} })); await tick(); });
    const pages = all(dom.root as unknown as El).find(n => n.tagName === "OL" && String(attr(n, "class")).includes("phone-start-pages"))! as El & { scrollLeft: number };
    const now = () => pages[Object.keys(pages).find(k => k.startsWith("__reactProps$"))! as keyof typeof pages] as unknown as Record<string, (e: unknown) => void>;
    const focused = () => (dom.focused() as unknown as El | null)?.textContent;
    const dots = () => all(dom.root as unknown as El).find(n => String(attr(n, "class")).includes("phone-start-dots"))!.childNodes.map(d => attr(d, "class"));
    const scrolled = async () => { await act(async () => { now().onScroll!({ currentTarget: pages }); await tick(); }); };
    // The phone's own scroll event after each move, as a web view sends it.
    Object.assign(pages, { clientWidth: 390, scrollLeft: 0, scrollTo: ({ left }: { left: number }) => { pages.scrollLeft = left; }, setPointerCapture: () => {}, classList: { add: () => {}, remove: () => {} } });
    const point = async (type: string, clientX: number, timeStamp: number) => {
      await act(async () => { now()[type]!({ target: pages, currentTarget: pages, isPrimary: true, pointerId: 1, clientX, clientY: 400, timeStamp }); await tick(); });
      await scrolled();
    };
    const titles = () => all(pages).filter(n => n.tagName === "H2");
    const FIRST = "1 of 3: Ozzie helps you get ready for Sunday", SECOND = "2 of 3: What Ozzie does, and never does";
    for (const end of ["onPointerUp", "onPointerCancel"]) {
      // Past halfway, and the dots say so; then back, or the phone takes the finger.
      await point("onPointerDown", 380, 0);
      await point("onPointerMove", 100, 400);
      expect(dots()).toEqual([null, "is-at", null]);
      expect(focused(), "nothing moves under the finger").toBe(FIRST);
      if (end === "onPointerUp") await point("onPointerMove", 360, 900);
      await point(end, 360, 1_000);
      expect(dots(), end).toEqual(["is-at", null, null]);
      expect(focused(), end).toBe(FIRST);
    }
    await point("onPointerDown", 380, 2_000);
    await point("onPointerMove", 100, 2_400);
    await point("onPointerUp", 100, 2_500);
    expect(dots()).toEqual([null, "is-at", null]);
    expect(focused()).toBe(SECOND);
    // Turned on its side under the finger, past halfway: the pages stay on the one the dots say, and the keyboard goes there.
    await point("onPointerDown", 100, 3_000);
    await point("onPointerMove", 380, 3_400);
    expect(dots()).toEqual(["is-at", null, null]);
    expect(focused()).toBe(SECOND);
    Object.assign(pages, { clientWidth: 800 });
    await act(async () => { for (const resized of resizes) resized(); await tick(); });
    expect(pages.scrollLeft).toBe(0);
    expect(focused()).toBe(FIRST);
    await point("onPointerCancel", 380, 3_500);
    expect(focused()).toBe(FIRST);
    // The same with the keyboard on the second page's own button, dragged on to the third.
    Object.assign(pages, { clientWidth: 390 });
    await act(async () => { for (const resized of resizes) resized(); await tick(); });
    pages.scrollLeft = 390;
    await scrolled();
    // (Then with it outside the pages, on the button the other systems' sheet gave it back to: review round 10, L1.)
    for (const of of [all(pages), all(dom.root as unknown as El).filter(n => String(attr(n, "class")).includes("phone-start-others"))]) {
      (of.find(n => n.tagName === "BUTTON") as unknown as { focus(): void }).focus();
      await point("onPointerDown", 380, 3_600);
      await point("onPointerMove", 100, 3_800);
      Object.assign(pages, { clientWidth: 800, getBoundingClientRect: () => ({ top: -130 }) });
      const up: unknown[] = [];
      Object.defineProperty(pages, "parentElement", { configurable: true, value: { scrollHeight: 900, clientHeight: 600, getBoundingClientRect: () => ({ top: 0 }), scrollBy: (by: unknown) => { up.push(by); } } });
      vi.stubGlobal("getComputedStyle", () => ({ overflowY: "auto" }));
      await act(async () => { for (const resized of resizes) resized(); await tick(); });
      expect(up, "its title in sight").toEqual([{ top: -138, behavior: "smooth" }]);
      Object.assign(pages, { getBoundingClientRect: () => ({ top: 20 }) });
      expect(dots()).toEqual([null, null, "is-at"]);
      expect(focused()).toMatch(/^3 of 3: /u);
      Object.assign(pages, { clientWidth: 390 });
      await act(async () => { for (const resized of resizes) resized(); await tick(); });
      pages.scrollLeft = 390;
      await scrolled();
    }
    Object.assign(pages, { clientWidth: 390, scrollLeft: 0 });
    await scrolled();
    // A mouse pressed while a finger moves the pages: the finger keeps them, and they come to rest when it lifts.
    await point("onPointerDown", 380, 4_000);
    await point("onPointerMove", 200, 4_400);
    await act(async () => { now().onPointerDown!({ currentTarget: pages, isPrimary: true, pointerId: 9, pointerType: "mouse", clientX: 200, clientY: 400, timeStamp: 4_450 }); await tick(); });
    await act(async () => { now().onPointerUp!({ currentTarget: pages, isPrimary: true, pointerId: 9, pointerType: "mouse", clientX: 200, clientY: 400, timeStamp: 4_460 }); await tick(); });
    expect(pages.scrollLeft, "still under the finger").toBe(180);
    await point("onPointerUp", 100, 4_500);
    expect(pages.scrollLeft).toBe(390);
    // The same click before the finger had moved them: the swipe is still the finger's.
    pages.scrollLeft = 0;
    await scrolled();
    await point("onPointerDown", 380, 4_600);
    await act(async () => { for (const type of ["onPointerDown", "onPointerUp"]) now()[type]!({ target: pages, currentTarget: pages, isPrimary: true, pointerId: 9, pointerType: "mouse", button: 0, buttons: 1, clientX: 200, clientY: 400, timeStamp: 4_650 }); await tick(); });
    await point("onPointerMove", 160, 4_800);
    await point("onPointerUp", 160, 4_900);
    expect(pages.scrollLeft).toBe(390);
    // A mouse's own press, held and dragged: the arrows are its way.
    await act(async () => {
      now().onPointerDown!({ target: pages, currentTarget: pages, isPrimary: true, pointerId: 9, pointerType: "mouse", button: 0, buttons: 1, clientX: 380, clientY: 400, timeStamp: 4_950 });
      now().onPointerMove!({ target: pages, currentTarget: pages, isPrimary: true, pointerId: 9, pointerType: "mouse", button: -1, buttons: 1, clientX: 100, clientY: 400, timeStamp: 4_960 });
      await tick();
    });
    expect(pages.scrollLeft).toBe(390);
    // Taken from the finger with no cancel: it doesn't keep hold of the pages.
    await point("onPointerDown", 380, 5_000);
    await point("onPointerMove", 300, 5_400);
    await point("onLostPointerCapture", 300, 5_450);
    expect(pages.scrollLeft).toBe(390);
    expect(pages.scrollLeft).toBe(390);
    // A finger's touch belongs to the words it began on until the pages take it: losing it there ends nothing (round 3, H1).
    await point("onPointerDown", 100, 7_000);
    await point("onPointerMove", 140, 7_050);
    await act(async () => { now().onLostPointerCapture!({ target: titles()[1], currentTarget: pages, isPrimary: true, pointerId: 1, clientX: 140, clientY: 400, timeStamp: 7_060 }); await tick(); });
    await point("onPointerMove", 320, 7_400);
    expect(pages.scrollLeft).toBe(170);
    await point("onPointerUp", 320, 7_500);
    expect(pages.scrollLeft).toBe(0);
    expect(focused()).toBe(FIRST);
    // Back to the second for what follows.
    await point("onPointerDown", 380, 8_000);
    await point("onPointerMove", 100, 8_400);
    await point("onPointerUp", 100, 8_500);
    // Two pages in, TalkBack reading back brings a page into view: its place stays its own.
    pages.scrollLeft = 0;
    await scrolled();
    expect(dots()).toEqual(["is-at", null, null]);
    expect(focused()).toBe(SECOND);
    Object.assign(globalThis.window, { addEventListener: add });
    await act(async () => { root.unmount(); });
    vi.unstubAllGlobals();
  });

  it("the arrows turn the pages for anyone who doesn't swipe, and the page's title takes the keyboard (issue 142)", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduced-motion") && still, addEventListener() {}, removeEventListener() {} }));
    let still = false;
    let turnedOnSide = () => {};
    const listens = vi.spyOn(window, "addEventListener").mockImplementation(((type: string, f: () => void) => { if (type === "resize") turnedOnSide = f; }) as typeof window.addEventListener);
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(React.createElement(PhoneWelcome, { rules: defaultRules, resume: null, onConnect() {}, onExample() {}, onPromises() {} })); await tick(); });
    const focused = () => (dom.focused() as unknown as El | null)?.textContent;
    const byLabel = (l: string) => all(dom.root as unknown as El).find(n => attr(n, "aria-label") === l)!;
    const propsOf = (n: El) => n[Object.keys(n).find(k => k.startsWith("__reactProps$"))!] as Record<string, unknown>;
    const pages = all(dom.root as unknown as El).find(n => n.tagName === "OL" && String(attr(n, "class")).includes("phone-start-pages"))! as El;
    const moves: unknown[] = [];
    Object.assign(pages, { clientWidth: 390, scrollTo: (to: unknown) => { moves.push(to); } });
    const press = (l: string) => act(async () => { (propsOf(byLabel(l)).onClick as () => void)(); await tick(); });
    const scrolled = (scrollLeft: number) => act(async () => { (propsOf(pages).onScroll as (e: unknown) => void)({ currentTarget: { scrollLeft, clientWidth: 390 } }); await tick(); });
    const dots = () => all(dom.root as unknown as El).find(n => String(attr(n, "class")).includes("phone-start-dots"))!.childNodes.map(d => attr(d, "class"));
    expect(propsOf(byLabel("Page before")).disabled).toBe(true);
    // Pressed twice before the pages have moved: two pages on, and the ones passed on the way don't pull it back.
    await press("Next page");
    await press("Next page");
    expect(moves).toEqual([{ left: 390, behavior: "smooth" }, { left: 780, behavior: "smooth" }]);
    expect(focused()).toBe("3 of 3: What happens next");
    expect(propsOf(byLabel("Next page")).disabled).toBe(true);
    for (const passing of [60, 390, 780]) { await scrolled(passing); expect(dots(), `at ${passing}`).toEqual([null, null, "is-at"]); }
    // Arrived: a screen reader reading on, with no touch, moves the dots again.
    await scrolled(390);
    expect(dots()).toEqual([null, "is-at", null]);
    await scrolled(780);
    expect(focused()).toBe("3 of 3: What happens next");
    // With less motion asked for, the page changes at once.
    still = true;
    await press("Page before");
    expect(moves.at(-1)).toEqual({ left: 390, behavior: "auto" });
    expect(focused()).toBe("2 of 3: What Ozzie does, and never does");
    // The phone turned on its side mid-turn: that page at its new width, and the pages are believed again.
    Object.assign(pages, { clientWidth: 800 });
    await act(async () => { turnedOnSide(); await tick(); });
    expect(moves.at(-1)).toEqual({ left: 800, behavior: "auto" });
    await scrolled(780);
    expect(dots()).toEqual([null, null, "is-at"]);
    await press("Page before");
    // A change of height alone moves no page.
    const before = moves.length;
    await act(async () => { turnedOnSide(); await tick(); });
    expect(moves.length).toBe(before);
    // Something stops an arrow's turn where it began, with no scroll after: the dots come back to the page in view.
    Object.assign(pages, { scrollLeft: 800 });
    await press("Next page");
    expect(dots()).toEqual([null, null, "is-at"]);
    await act(async () => { await new Promise(r => setTimeout(r, 1_100)); });
    expect(dots()).toEqual([null, "is-at", null]);
    expect(focused()).toBe("2 of 3: What Ozzie does, and never does");
    // Arrived: the timer then moves neither the dots nor the keyboard, wherever a screen reader has read on to.
    await press("Page before");
    await scrolled(0);
    Object.assign(pages, { scrollLeft: 1600 });
    await act(async () => { await new Promise(r => setTimeout(r, 1_100)); });
    expect(dots()).toEqual(["is-at", null, null]);
    expect(focused()).toBe("1 of 3: Ozzie helps you get ready for Sunday");
    await press("Next page");
    // A finger takes over from an arrow still moving the pages.
    await act(async () => { (propsOf(pages).onTouchStart as () => void)(); });
    await scrolled(0);
    expect(dots()).toEqual(["is-at", null, null]);
    await act(async () => { root.unmount(); });
    listens.mockRestore();
    vi.unstubAllGlobals();
  });

  it("an arrow brings the new page's title into sight when it's above the screen or under the buttons, and else moves nothing (issue 142)", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal("getComputedStyle", () => ({ overflowY: "auto" }));
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(React.createElement(PhoneWelcome, { rules: defaultRules, resume: null, onConnect() {}, onExample() {}, onPromises() {} })); await tick(); });
    const classed = (c: string) => all(dom.root as unknown as El).find(n => String(attr(n, "class")).split(" ").includes(c))!;
    const moved: unknown[] = [];
    let pagesTop = 0;
    const box = { scrollHeight: 900, clientHeight: 600, getBoundingClientRect: () => ({ top: 20 }), scrollBy: (by: unknown) => { moved.push(by); } };
    const pages = classed("phone-start-pages");
    // The page's own frame lies between, and doesn't scroll.
    Object.defineProperty(pages, "parentElement", { value: { scrollHeight: 900, clientHeight: 900, parentElement: box } });
    Object.assign(pages, { clientWidth: 390, scrollTo() {}, getBoundingClientRect: () => ({ top: pagesTop }) });
    Object.assign(classed("phone-start-acts"), { getBoundingClientRect: () => ({ top: 400 }) });
    const press = (l: string) => act(async () => {
      const b = all(dom.root as unknown as El).find(n => attr(n, "aria-label") === l)!;
      ((b[Object.keys(b).find(k => k.startsWith("__reactProps$"))!] as Record<string, () => void>).onClick!)(); await tick();
    });
    pagesTop = 230; // In sight.
    await press("Next page");
    expect(moved).toEqual([]);
    pagesTop = -130; // Read to the end of a longer page.
    await press("Next page");
    expect(moved.splice(0)).toEqual([{ top: -158, behavior: "smooth" }]);
    pagesTop = 390; // Under the pinned buttons: large text, or a phone on its side.
    await press("Page before");
    expect(moved.splice(0)).toEqual([{ top: 362, behavior: "smooth" }]);
    // A finger's swipe never moves the page up or down under it.
    const props = pages[Object.keys(pages).find(k => k.startsWith("__reactProps$"))!] as Record<string, (e?: unknown) => void>;
    await act(async () => { props.onTouchStart!(); props.onScroll!({ currentTarget: { scrollLeft: 780, clientWidth: 390 } }); await tick(); });
    expect(moved).toEqual([]);
    await act(async () => { root.unmount(); });
    vi.unstubAllGlobals();
  });

  for (const [device, nav, named] of [["an Android phone", PIXEL, "This phone"], ["an iPhone", IPHONE, "This iPhone"]] as const) {
    it(`on ${device}, a church on B1 Church, Breeze or Genesis is told where Ozzie works for it, and can send itself the Mac link (issue 142)`, async () => {
      markPhone({ classList: { add: () => {} } }, nav);
      const { act } = await import("react");
      const { createRoot } = await import("react-dom/client");
      const { invoke } = await import("@tauri-apps/api/core");
      const root = createRoot(dom.root as unknown as Element);
      let connects = 0;
      await act(async () => { root.render(React.createElement(PhoneWelcome, { rules: defaultRules, resume: null, onConnect() { connects++; }, onExample() {}, onPromises() {} })); await tick(); });
      const press = async (words: string) => {
        const b = all(dom.root as unknown as El).find(n => n.tagName === "BUTTON" && n.textContent === words);
        expect(b, words).toBeDefined();
        await act(async () => { ((b![Object.keys(b!).find(k => k.startsWith("__reactProps$"))!] as Record<string, () => void>).onClick!)(); await tick(); });
      };
      const said = () => (dom.root as unknown as El).textContent;
      expect(said()).not.toContain("works with Planning Center for now");
      await press("B1 Church, Breeze or Genesis? Use Ozzie for Mac for now");
      expect((dom.focused() as unknown as El | null)?.textContent).toBe(`${named} works with Planning Center for now`);
      expect(said()).toContain(`B1 Church, Breeze and Genesis connect with a key that can't be entered on ${named.replace("This", "this")} yet. Ozzie for Mac connects to all three. Get it at ozzie.church/download.`);
      vi.mocked(invoke).mockClear();
      vi.mocked(invoke).mockRejectedValueOnce("unavailable");
      await press("Send me the Mac link");
      expect(vi.mocked(invoke).mock.calls).toEqual([["share_note", { text: "Ozzie for Mac: https://ozzie.church/download" }]]);
      // A share sheet that doesn't open leaves the link to copy.
      expect(said()).toContain("share sheet didn't open. You can copy the link instead.");
      await press("Back");
      expect(said()).not.toContain("works with Planning Center for now");
      expect((dom.focused() as unknown as El | null)?.textContent).toBe("B1 Church, Breeze or Genesis? Use Ozzie for Mac for now");
      // A tap beside the sheet closes it: its shade is left out of the inert page, or a real tap would never reach it.
      await press("B1 Church, Breeze or Genesis? Use Ozzie for Mac for now");
      const classed = (c: string) => all(dom.root as unknown as El).find(n => String(attr(n, "class")).split(" ").includes(c))!;
      expect(attr(classed("phone-sheet-shade"), "inert")).toBeNull();
      expect(attr(classed("phone-start"), "inert")).toBe("");
      // The layer itself takes no click: that is where a press dragged into or out of the sheet ends up.
      const on = (n: El) => n[Object.keys(n).find(k => k.startsWith("__reactProps$"))!] as Record<string, () => void>;
      expect(on(classed("phone-sheet-layer")).onClick).toBeUndefined();
      await act(async () => { on(classed("phone-sheet-shade")).onClick!(); await tick(); });
      expect(said()).not.toContain("works with Planning Center for now");
      expect(connects).toBe(0);
      await act(async () => { root.unmount(); });
    });
  }
});

describe("the first answer filling in on Today (plan T)", () => {
  it("tells a screen reader how long it can take once, not the seconds as they tick", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const read: PhoneFirstRead = { state: { at: "reading", plan: SATURDAY_NIGHT.next, zone: "America/Chicago", service: "Saturday Night", started: Date.parse("2026-11-20T15:05:00Z"), by: "person" },
      events: [], start() {}, retry() {}, end() {}, stop() {}, holds: true };
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(React.createElement(PhoneFirstReadCard, { read, church: "Fictional Grace Church", rules: false, nowMs: Date.parse("2026-11-20T15:05:12Z") })); await tick(); });
    const nodes = all(dom.root as unknown as El);
    const live = nodes.filter(n => attr(n, "aria-live") || attr(n, "role") === "status");
    const told = live.map(n => n.textContent).join(" | ");
    expect(told).toContain("This can take a minute or two. Keep Ozzie open until this finishes.");
    expect(told).not.toContain("seconds so far");
    // Still on screen, where a screen reader can read it.
    expect((dom.root as unknown as El).textContent).toContain("12 seconds so far.");
    await act(async () => { root.unmount(); });
  });
});

describe("a phone's watched plan whose day has passed is never read as its first answer (review round 2, M3)", () => {
  const NOW = "2026-11-20T15:05:00Z";
  // Saturday Night's plan of November 14, kept from before; its next is November 21.
  const KEPT = { clientId: "", organization: "1001", serviceTypeId: SATURDAY_NIGHT.id, planId: "93000000" };
  const past = (id: string) => id === "93000000" ? { sort_date: "2026-11-14T17:00:00", times: [] } : null;
  // Who chose Saturday Night: Ozzie itself (the soonest, recorded on this phone), or the person (or not known: no record).
  const OZZIE = (id: string) => id === SATURDAY_NIGHT.id;
  const PERSON = () => false;
  it("on a phone, the same service's next plan, as moving on would, whoever chose it; with its day unknown or to come, read as it is", () => {
    for (const pickedItself of [OZZIE, PERSON]) {
      expect(pickStep(pickReply(SUNDAY_MORNING, SATURDAY_NIGHT), KEPT, p => soonestService(p, NOW), { now: NOW, planOf: past, pickedItself }))
        .toMatchObject({ kind: "one", service: { id: SATURDAY_NIGHT.id }, plan: { id: SATURDAY_NIGHT.next.id } });
    }
    expect(pickStep(pickReply(SUNDAY_MORNING, SATURDAY_NIGHT), KEPT, p => soonestService(p, NOW), { now: NOW, planOf: () => null, pickedItself: PERSON }))
      .toMatchObject({ kind: "watched", plan: { id: "93000000" }, exact: false });
    expect(pickStep(pickReply(SUNDAY_MORNING, SATURDAY_NIGHT), KEPT, p => soonestService(p, NOW), { now: "2026-11-13T15:00:00Z", planOf: past, pickedItself: PERSON }))
      .toMatchObject({ kind: "watched", plan: { id: "93000000", sort_date: "2026-11-14T17:00:00" }, exact: false });
  });
  it("its service with no next plan: the soonest only when Ozzie picked that service itself; the person's (or not known) is kept, and Ozzie waits, as a Mac does (review round 3)", () => {
    const none = pickReply(SUNDAY_MORNING, { ...SATURDAY_NIGHT, next: null });
    expect(pickStep(none, KEPT, p => soonestService(p, NOW), { now: NOW, planOf: past, pickedItself: OZZIE }))
      .toMatchObject({ kind: "one", service: { id: SUNDAY_MORNING.id }, plan: { id: SUNDAY_MORNING.next.id } });
    expect(pickStep(none, KEPT, p => soonestService(p, NOW), { now: NOW, planOf: past, pickedItself: PERSON }))
      .toMatchObject({ kind: "waiting", service: { id: SATURDAY_NIGHT.id }, plan: { id: "93000000", sort_date: "2026-11-14T17:00:00" }, zone: "America/Chicago" });
    // Its next plan's day has passed too: the same.
    const stale = pickReply(SUNDAY_MORNING, { ...SATURDAY_NIGHT, next: planNext("93000000", "2026-11-14T17:00:00") });
    expect(pickStep(stale, { ...KEPT, planId: "92999999" }, p => soonestService(p, NOW),
      { now: NOW, planOf: id => id === "92999999" ? { sort_date: "2026-11-07T17:00:00", times: [] } : null, pickedItself: PERSON })).toMatchObject({ kind: "waiting" });
  });
  it("on a Mac, as it was: the plan chosen before is read as it is", () => {
    expect(pickStep(pickReply(SUNDAY_MORNING, SATURDAY_NIGHT), KEPT)).toEqual({ kind: "watched", service: expect.objectContaining({ id: SATURDAY_NIGHT.id }),
      plan: { id: "93000000", sort_date: "", title: null, series_title: null, times: [] }, zone: "America/Chicago", exact: false });
  });
});

describe("the first answer's read (usePhoneFirstRead): who started it, a plan moved on, a quiet look (review round 2)", () => {
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); vi.setSystemTime(new Date("2026-11-20T15:05:00Z")); });
  afterEach(() => { vi.useRealTimers(); });
  const A = planNext("93000001", "2026-11-21T17:00:00", ["2026-11-21T23:00:00Z"]);
  const B = planNext("93000002", "2026-11-28T17:00:00", ["2026-11-28T23:00:00Z"]);
  const SET: Settings = { clientId: "", organization: "1001", serviceTypeId: SATURDAY_NIGHT.id, planId: A.id };
  const capture = (planId: string): SundayCapture => ({ ...nov22Capture(), organization: "1001", plan_id: planId });
  async function harness(initial: Settings, replies: Record<string, unknown> = {}, kept: { days?: [string, Pick<PlanOption, "sort_date" | "times">][]; picked?: string | null } = {}) {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const native = fakeNative(replies);
    let hook!: PhoneFirstRead;
    let settings = initial;
    let set!: (s: Settings) => void;
    let show!: (c: SundayCapture) => void;
    const days = new Map<string, Pick<PlanOption, "sort_date" | "times">>([[B.id, { sort_date: B.sort_date, times: B.times }], ...kept.days ?? []]);
    // The service this phone's Ozzie picked itself, as App keeps it (review round 3).
    const picked = { id: kept.picked ?? null as string | null, is: (id: string) => picked.id === id, set: vi.fn((id: string) => { picked.id = id; }), forget: vi.fn(() => { picked.id = null; }) };
    const calls: { source: string | undefined; planId: string; resolve: (c: SundayCapture) => void; reject: (e: unknown) => void }[] = [];
    const read = (source?: "automatic") => new Promise<SundayCapture>((resolve, reject) => { calls.push({ source, planId: settings.planId, resolve, reject }); });
    function Host() {
      const [s, setS] = React.useState(initial);
      const [latestCapture, setLatestCapture] = React.useState<SundayCapture | null>(null);
      settings = s; set = setS;
      show = setLatestCapture;
      hook = usePhoneFirstRead({ settings: s, latestCapture, onSettings: setS, onWatching() {}, onUndecided() {}, bridge: native.bridge, kept: { planOf: id => days.get(id) ?? null, picked } });
      return null;
    }
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(React.createElement(Host)); await tick(); });
    const settle = async () => { await act(async () => { await tick(); await tick(); await tick(); }); };
    return {
      hook: () => hook, calls, read, settle, picked, settings: () => settings,
      start: async (...args: Parameters<PhoneFirstRead["start"]>) => { await act(async () => { hook.start(...args); await tick(); }); await settle(); },
      move: async (planId: string) => { await act(async () => { set({ ...settings, planId }); await tick(); }); await settle(); },
      church: async (organization: string) => { await act(async () => { set({ ...settings, organization }); await tick(); }); await settle(); },
      show: async (c: SundayCapture) => { await act(async () => { show(c); await tick(); }); await settle(); },
      done: async (i: number, c = capture(calls[i]!.planId)) => { await act(async () => { calls[i]!.resolve(c); await tick(); }); await settle(); },
      fail: async (i: number) => { await act(async () => { calls[i]!.reject("network: unreachable"); await tick(); }); await settle(); },
      unmount: () => act(async () => { root.unmount(); }),
    };
  }
  const known = { plan: A, zone: "America/Chicago", service: "Saturday Night" };

  it("only a newer live check of the currently watched service clears a first-read problem", async () => {
    const h = await harness(SET);
    await h.start(h.read, known);
    await h.fail(0);
    vi.setSystemTime(new Date(Date.now() + 1000));
    const newer = { ...capture(A.id), service_type_id: SET.serviceTypeId, completed_at: new Date().toISOString() };
    for (const c of [
      { ...newer, completed_at: "2026-11-20T15:00:00Z" },
      { ...newer, kind: "recording" } as const,
      { ...newer, organization: "1002" },
      { ...newer, service_type_id: SUNDAY_MORNING.id },
      { ...newer, plan_id: B.id },
    ]) {
      await h.show(c);
      expect(h.hook().holds).toBe(true);
      expect(h.hook().state.at).toBe("problem");
    }
    await h.show(newer);
    expect(h.hook().state.at).toBe("done");
    expect(h.hook().holds).toBe(false);
    await h.unmount();
  });

  it("Settings moved on to the next plan while the first plan is read: the answer follows it, and ends", async () => {
    const h = await harness(SET);
    await h.start(h.read, known, "ozzie");
    expect(h.calls.map(c => c.planId)).toEqual([A.id]);
    await h.move(B.id);
    expect(h.hook().state).toMatchObject({ at: "reading", plan: { id: B.id, sort_date: B.sort_date } });
    expect(h.calls.map(c => c.planId)).toEqual([A.id, B.id]);
    await h.done(0);
    await h.done(1);
    expect(h.hook().state.at).toBe("done");
    expect(h.hook().holds).toBe(false);
    await h.unmount();
  });

  it("Settings moved on before the read began (a Try again after it): the next plan is read, never the one passed", async () => {
    const h = await harness({ ...SET, planId: B.id });
    await h.start(h.read, known, "person");
    expect(h.calls.map(c => c.planId)).toEqual([B.id]);
    await h.done(0);
    expect(h.hook().state.at).toBe("done");
    await h.unmount();
    const t = await harness(SET);
    await t.start(t.read, known, "person");
    await t.fail(0);
    expect(t.hook().state.at).toBe("problem");
    await t.move(B.id);
    await (await import("react")).act(async () => { t.hook().retry(); await tick(); });
    await t.settle();
    expect(t.calls.map(c => c.planId)).toEqual([A.id, B.id]);
    await t.done(1);
    expect(t.hook().state.at).toBe("done");
    await t.unmount();
  });

  it("another church signed in to while the list of services is asked for: the answer picks nothing of the last one's (Codex review 18, #5)", async () => {
    let answer!: (pick: unknown) => void, asked = 0;
    const h = await harness({ ...SET, serviceTypeId: "", planId: "" }, { pick_service: () => ++asked === 1 ? new Promise(r => { answer = r; }) : pickReply(SATURDAY_NIGHT) });
    await h.start(h.read);
    await h.church("2002");
    answer(pickReply(SUNDAY_MORNING));
    await h.settle(); await h.settle();
    expect(asked).toBe(2);
    expect(h.settings()).toMatchObject({ organization: "2002", serviceTypeId: SATURDAY_NIGHT.id, planId: SATURDAY_NIGHT.next.id });
    await h.unmount();
  });

  it("Settings let go of the plan while it is read (another church): it ends, never spinning", async () => {
    const h = await harness(SET);
    await h.start(h.read, known, "person");
    await h.move("");
    expect(h.hook().state.at).toBe("idle");
    expect(h.hook().holds).toBe(false);
    await h.unmount();
  });

  it("a check Ozzie starts is Ozzie's (automatic); one a person starts, and every Try again, is theirs (M1)", async () => {
    const h = await harness(SET);
    await h.start(h.read, known, "ozzie");
    await h.fail(0);
    expect(h.hook().state.at).toBe("problem");
    await (await import("react")).act(async () => { h.hook().retry(); await tick(); });
    await h.settle();
    await h.done(1);
    expect(h.calls.map(c => c.source)).toEqual(["automatic", undefined]);
    await h.unmount();
    const p = await harness(SET);
    await p.start(p.read, known);
    expect(p.calls.map(c => c.source)).toEqual([undefined]);
    await p.unmount();
  });

  it("the hourly look's read that fails says nothing, as the Mac's look says nothing; a person's says what happened (L2)", async () => {
    const look = await harness({ ...SET, planId: "", serviceTypeId: "" }, { pick_service: reply(SATURDAY_NIGHT) });
    await look.start(look.read, undefined, "look");
    expect(look.calls.map(c => [c.planId, c.source])).toEqual([[SATURDAY_NIGHT.next.id, "automatic"]]);
    await look.fail(0);
    expect(look.hook().state.at).toBe("idle");
    expect(look.hook().holds).toBe(false);
    await look.unmount();
    const person = await harness({ ...SET, planId: "", serviceTypeId: "" }, { pick_service: reply(SATURDAY_NIGHT) });
    await person.start(person.read);
    await person.fail(0);
    expect(person.hook().state.at).toBe("problem");
    await person.unmount();
  });

  // Saturday Night's plan of November 14, kept; Saturday Night has nothing planned after it (review round 3).
  const PASSED: Settings = { ...SET, planId: "93000000" };
  const NOV14: [string, Pick<PlanOption, "sort_date" | "times">] = ["93000000", { sort_date: "2026-11-14T17:00:00", times: [] }];
  const NO_NEXT = { pick_service: reply(SUNDAY_MORNING, { ...SATURDAY_NIGHT, next: null }) };
  it("Ozzie's own pick of the soonest is recorded as its own; the same service's next plan leaves the record as it was (review round 3)", async () => {
    const first = await harness({ ...SET, planId: "", serviceTypeId: "" }, { pick_service: reply(SUNDAY_MORNING, SATURDAY_NIGHT) });
    await first.start(first.read);
    expect(first.picked.set).toHaveBeenCalledWith(SATURDAY_NIGHT.id);
    await first.unmount();
    const next = await harness(PASSED, { pick_service: reply(SUNDAY_MORNING, SATURDAY_NIGHT) }, { days: [NOV14] });
    await next.start(next.read, undefined, "ozzie");
    expect(next.calls.map(c => c.planId)).toEqual([SATURDAY_NIGHT.next.id]);
    expect(next.picked.set).not.toHaveBeenCalled();
    expect(next.picked.forget).not.toHaveBeenCalled();
    await next.unmount();
  });

  it("a service the person chose (or not known to be Ozzie's) with no next plan: nothing is read and Settings keep it, for App's wait (review round 3)", async () => {
    const h = await harness(PASSED, NO_NEXT, { days: [NOV14] });
    await h.start(h.read, undefined, "ozzie");
    expect(h.calls).toEqual([]);
    expect(h.hook().state.at).toBe("idle");
    expect(h.hook().holds).toBe(false);
    expect(h.settings()).toMatchObject({ serviceTypeId: SATURDAY_NIGHT.id, planId: "93000000" });
    expect(h.picked.set).not.toHaveBeenCalled();
    await h.unmount();
  });

  it("the service Ozzie picked itself with no next plan: the soonest is read, and recorded as Ozzie's (review round 3)", async () => {
    const h = await harness(PASSED, NO_NEXT, { days: [NOV14], picked: SATURDAY_NIGHT.id });
    await h.start(h.read, undefined, "ozzie");
    expect(h.calls.map(c => c.planId)).toEqual([SUNDAY_MORNING.next.id]);
    expect(h.settings()).toMatchObject({ serviceTypeId: SUNDAY_MORNING.id, planId: SUNDAY_MORNING.next.id });
    expect(h.picked.set).toHaveBeenCalledWith(SUNDAY_MORNING.id);
    await h.unmount();
  });
});

describe("the Services page on a phone that reads the soonest service itself (review round 2, M2)", () => {
  const base = { brief: null, busy: false, connected: true, configured: false, hasRecording: false, onCheck() {}, onRecording() {}, onExample() {}, problem: "" };
  it("promises no choice: no service checked yet, and Check Planning Center now reads the soonest", async () => {
    const onSetUp = vi.fn(), onCheck = vi.fn();
    const page = renderToStaticMarkup(React.createElement(PageControls, { ...base, onSetUp, readsSoonest: true }));
    expect(page).toContain(html("Ozzie hasn't checked a service yet. It starts with whichever service has the soonest plan in Planning Center."));
    for (const choice of ["Choose which service Ozzie watches", "Choose a service"]) expect(page, choice).not.toContain(choice);
    expect(page).toMatch(/<button type="button" class="btn btn-primary">Check Planning Center now<\/button>/u);
    expect(page.split("Check Planning Center now").length - 1).toBe(1);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(React.createElement(PageControls, { ...base, onCheck, onSetUp, readsSoonest: true })); await tick(); });
    const check = all(dom.root as unknown as El).find(n => n.tagName === "BUTTON" && n.textContent === "Check Planning Center now")!;
    await act(async () => { dom.press(check as never); await tick(); });
    expect(onSetUp).toHaveBeenCalledTimes(1);
    expect(onCheck).not.toHaveBeenCalled();
    await act(async () => { root.unmount(); });
  });
  it("where Ozzie asks which (it couldn't read every service), and on a Mac, as it was", () => {
    const page = renderToStaticMarkup(React.createElement(PageControls, { ...base, onSetUp() {} }));
    expect(page).toContain("Choose which service Ozzie watches.");
    expect(page).toMatch(/>Choose a service<\/button>/u);
    expect(page).toMatch(/<button type="button" class="btn btn-primary" disabled="">Check Planning Center now<\/button>/u);
    expect(page).not.toContain("Ozzie hasn't checked a service yet");
  });
});

// Getting started on a phone, part 1 (owner decisions 2026-12-09, issue 76: "Getting started on a phone" 1, 4, 6, 7 and
// 8). A phone never set up sees one welcome: the example church's answer card on top, three pages that swipe, and
// "Connect Planning Center" pinned under every page. That opens "Ozzie reads your Planning Center", a sheet whose
// "Open Planning Center" starts the sign-in exactly as the Mac's browser step does (setup-flow.tsx `open`). Once
// connected, Ozzie goes to Today and reads the service whose next plan is soonest, without asking first: the progress
// lines (counts only, never names), then Today's own answer card, with the church named and "Not your church?" by it.
// No result screen, no "Next", no AI screen and nothing about plans or prices. The Mac's first run never draws any of
// this (setup-flow.tsx, App.tsx: only on a phone).
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { buildSundayBrief, sundayShownCount } from "../../../core/src/sunday-brief.js";
import { applyDecisions } from "../../../core/src/sunday-decisions.js";
import { sundayOperations } from "../../../core/src/operations-capture.js";
import { exampleCapture } from "../../../core/src/example.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import { exampleNow } from "./example-now.js";
import { UNKNOWN_WORDS, useDay } from "./day-words.js";
import { AnswerCard, cardWords, NOT_YOUR_CHURCH, type CardWords } from "./phone-today.js";
import { Sheet } from "./phone-sheet.js";
import { FailurePanel, FIRST_RUN, INTRO, introSteps } from "./first-run-screens.js";
import { introPromises, promise } from "./promises.js";
import type { Failure } from "./first-run-state.js";
import { onDevice, onThisPhone } from "./phone-words.js";
import { onAndroid } from "./phone.js";
import { PhoneMacLink } from "./phone-start-cards.js";
import { onboarding, type OnboardingBridge, type PlanOption, type ReadProgress, type ServicePick } from "./onboarding-bridge.js";
import { choosesService, PickProblem, pickDay, pickStep, problemOf, progressLines, readingLine, soonestService, type KnownPlan, type PhoneKept, type Problem } from "./your-service.js";
import type { Settings } from "./sunday-source.js";
import { Icon } from "./icons.js";
import "./phone-start.css";

/** The new sentences (proposed, on the owner's wording read-through: docs/planning/phone-wording-readthrough.md). */
export const PHONE_START = {
  /** The welcome's heading, for screen readers only (review of bfa50888, L5): its pages' titles are under it. */
  welcome: "Welcome to Ozzie",
  connect: "Connect Planning Center",
  example: "Look around an example church",
  // Not the plan's first proposal, with "only" before "reads": untrue for a church that turns on adding people (owner
  // decision on issue 64). The line under it says the one change.
  sheetTitle: "Ozzie reads your Planning Center",
  open: "Open Planning Center",
  // The other church systems (issue 142): named on the welcome, so a church on one of them learns here, not at Planning
  // Center's sign-in, that a phone can't connect to it yet.
  others: "B1 Church, Breeze or Genesis? Use Ozzie for Mac for now",
  othersTitle: "This phone works with Planning Center for now",
  othersBody: "B1 Church, Breeze and Genesis connect with a key that can't be entered on this phone yet. Ozzie for Mac connects to all three. Get it at ozzie.church/download.",
  before: "Page before",
  next: "Next page",
  notYours: NOT_YOUR_CHURCH,
} as const;
/** The example card's label: the example band's own title (App.tsx `EXAMPLE_BAND`, approved), the same words. */
export const EXAMPLE_LABEL = "Example church, not real.";

// ---- The example church's answer card -----------------------------------------------------------------------------

/**
 * The example church's answer, as Today shows it once the example is open: its check built as App builds the example's
 * (`buildSundayBrief` as of its own check, `sundayOperations` with no clock), counted as Today counts it
 * (`sundayShownCount`), said by Today's own words (phone-today.tsx `cardWords`). Fictional data in the app only: nothing
 * is read and nothing is sent.
 */
export function exampleCard(rules: SundayRules): { question: string; card: CardWords } {
  const capture = exampleCapture(exampleNow());
  const brief = buildSundayBrief(capture, rules, capture.completed_at, true);
  const counts = sundayShownCount(applyDecisions(brief, []), sundayOperations(capture, rules, {}));
  const words = brief.day ?? UNKNOWN_WORDS;
  return { question: words.question, card: cardWords({ brief, words, many: false, decisions: counts.decisions, needs: counts.decisions, worth: counts.looks }) };
}

/** How long an arrow's turn may take before the pages' own place is believed again, whatever stopped them. */
const TURN_MS = 1_000;
const gently = (): "auto" | "smooth" => matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
/**
 * After a turn, the page's title in sight (review of 25677cbb, H1): the pages share one top, which a longer page read to
 * its end leaves above the screen, and which large text or a phone on its side leaves under the pinned buttons. In sight
 * already, nothing moves. `over` is what is pinned, if anything is.
 */
function showTop(pages: HTMLElement, over: HTMLElement | null, title: HTMLElement | null | undefined) {
  let scroller = pages.parentElement;
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/u.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
  const box = scroller ?? document.scrollingElement;
  if (!box) return;
  const top = scroller ? scroller.getBoundingClientRect().top : 0;
  const at = pages.getBoundingClientRect().top;
  // A long title at a large text size needs more than the usual room.
  const room = Math.max(TITLE_ROOM, (title?.offsetHeight || 0) + 8);
  if (at >= top && at + room <= (over ? over.getBoundingClientRect().top : window.innerHeight)) return;
  box.scrollBy({ top: at - top - 8, behavior: gently() });
}
/** Room for a page's title and the start of what it says. */
const TITLE_ROOM = 96;

/** What stays pinned over the welcome's pages: every button, the arrows and "Connect Planning Center" alone, or nothing. */
export type Pinned = "all" | "first" | "none";
/**
 * Above this share of the screen (by `whatToPin`'s sum) fewer buttons are pinned: a little more than they all need on a
 * 360 by 640 phone at 100% (37%, or 44% over Android's three buttons). The page's own 32px under them isn't in the sum.
 */
export const PINNED_MOST = .45;
/**
 * What to pin, from the heights of the parts and the room kept under them (`foot`: the tabs, the phone's own bar, 8px;
 * issue 132): at 200% text on a small phone, or with a phone on its side, the
 * buttons covered two thirds of the screen and left the page's words no room. The parts are as tall pinned or not, so
 * one answer can't bring on the other.
 */
export function whatToPin(first: readonly number[], rest: readonly number[], foot: number, screen: number): Pinned {
  // Each part with the 10px gap between, and 16px over and 4 under them all (phone-start.css).
  const tall = (parts: readonly number[]) => parts.reduce((sum, h) => sum + h + 10, 10 + foot);
  if (!(screen > 0) || tall([...first, ...rest]) <= screen * PINNED_MOST) return "all";
  return tall(first) <= screen * PINNED_MOST ? "first" : "none";
}

/**
 * How far, in px, a finger moves across before it turns Android's pages, rather than taps or reads on: and how fast a
 * short one must be (px a millisecond) to turn the page all the same, as a flick does.
 */
const DRAG_PX = 10, FLICK = .3;
/** The page a finger leaves `from` for: the next one that way past a third of the width or with a flick, else the same. */
export function dragTo(from: number, moved: number, ms: number, width: number, last: number): number {
  const far = Math.abs(moved) > width / 3, flick = Math.abs(moved) > DRAG_PX * 2 && Math.abs(moved) / Math.max(1, ms) > FLICK;
  return Math.max(0, Math.min(last, from + (far || flick ? Math.sign(moved) : 0)));
}
/**
 * Android's swipe between the welcome's pages (issue 132). Pages the phone itself scrolls are a scrolling list to
 * TalkBack, which scrolls such a list to look for what comes next before reading on: the pages moved ahead, settled back,
 * and the reader was on page 1 again, round and round, never reaching the buttons. So on Android the pages aren't
 * scrolled by a finger (phone-start.css), and Ozzie moves them under it. TalkBack reads them in order, each page brought
 * into view as it is read. An iPhone scrolls them itself, as before.
 */
function useDrag(list: RefObject<HTMLOListElement | null>, on: boolean, begun: () => void, dropped: (from: number, to: number) => void) {
  const at = useRef<{ id: number; x: number; y: number; left: number; from: number; since: number; moving: boolean } | null>(null);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const loose = useRef(false);
  // While it moves, and until it comes to rest, the pages don't snap; then they do, where they already are.
  const rested = () => { clearTimeout(rest.current); if (loose.current) { loose.current = false; list.current?.classList.remove("is-dragged"); } };
  useEffect(() => () => clearTimeout(rest.current), []);
  const end = (e: ReactPointerEvent, given: boolean) => {
    const d = at.current, pages = list.current;
    if (!d || d.id !== e.pointerId) return;
    at.current = null;
    if (!d.moving || !pages) return;
    const to = given ? dragTo(d.from, d.x - e.clientX, e.timeStamp - d.since, pages.clientWidth, INTRO.titles.length - 1) : d.from;
    pages.scrollTo({ left: to * pages.clientWidth, behavior: gently() });
    clearTimeout(rest.current);
    rest.current = setTimeout(rested, TURN_MS);
    dropped(d.from, to);
  };
  return {
    /** An arrow, or the phone turned on its side: the pages are let go of, by a finger still on them too (then the page it began on). */
    settle: (): number | null => { const held = at.current?.moving ? at.current.from : null; at.current = null; rested(); return held; },
    handlers: !on ? {} : {
      onPointerDown: (e: ReactPointerEvent<HTMLOListElement>) => {
        // A finger or a pen, the first one down, until it lifts. A mouse turns the pages with the arrows, as before: it
        // never dragged them, and a press of one can end elsewhere unsaid.
        if (!e.isPrimary || e.pointerType === "mouse" || !e.currentTarget.clientWidth || at.current) return;
        begun();
        at.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: e.currentTarget.scrollLeft, from: Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth), since: e.timeStamp, moving: false };
      },
      onPointerMove: (e: ReactPointerEvent<HTMLOListElement>) => {
        const d = at.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = d.x - e.clientX;
        if (!d.moving) {
          if (Math.abs(dx) < DRAG_PX || Math.abs(dx) < Math.abs(d.y - e.clientY)) return;
          d.moving = true;
          clearTimeout(rest.current);
          loose.current = true;
          e.currentTarget.classList.add("is-dragged");
          // The finger is the pages' until it lifts: what it began on isn't pressed.
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }
        e.currentTarget.scrollLeft = d.left + dx;
      },
      onPointerUp: (e: ReactPointerEvent<HTMLOListElement>) => end(e, true),
      // The phone took the finger to scroll the page up or down.
      onPointerCancel: (e: ReactPointerEvent<HTMLOListElement>) => end(e, false),
      // However else they were taken from it; after a lift there's nothing left to end. A finger's touch first belongs to
      // the words it began on, which lose it to the pages as they begin to move: that one says nothing here.
      onLostPointerCapture: (e: ReactPointerEvent<HTMLOListElement>) => { if (e.target === e.currentTarget) end(e, false); },
    },
  };
}

// ---- W. The welcome -----------------------------------------------------------------------------------------------

/**
 * The welcome (plan W). Its three pages are the Mac's three first screens in their words (first-run-screens.tsx `INTRO`),
 * side by side to swipe, each title saying its place ("2 of 3: …"); in the page they are a list in order, so VoiceOver and
 * TalkBack read them one after another without swiping, and the dots, drawn only, are hidden from them. The keyboard and
 * the screen reader start on the first page's title, and go to a page's title when a swipe brings it in. Tapping the
 * example's card opens the example, as the quiet button under the pages does (the card's own target is for a finger only:
 * the button is the one a screen reader or a keyboard uses).
 *
 * The arrows either side of the dots turn the pages too, for anyone who doesn't think to swipe (issue 142): as after a
 * swipe, the page's title takes the keyboard. Under the two buttons, "B1 Church, Breeze or Genesis? Use Ozzie for Mac for now" opens what a
 * church on one of those can do (`PhoneOtherSystemsSheet`); it is pinned with them, unless the buttons would cover too
 * much of the screen (`whatToPin`): then it and the example's button come after the page's words.
 */
export function PhoneWelcome({ rules, resume, onConnect, onExample, onPromises }: {
  rules: SundayRules;
  /** The line after a sign-in that didn't finish (first-run-state.ts `RESUME_LINE`), over the buttons; null otherwise. */
  resume: string | null;
  onConnect: () => void; onExample: () => void; onPromises: () => void;
}) {
  // Worked out once as the welcome opens (App draws every second; nothing it shows changes while the welcome is up).
  const [example] = useState(() => exampleCard(rules));
  const [at, setAt] = useState(0);
  const titles = useRef<(HTMLHeadingElement | null)[]>([]);
  const swiped = useRef(false);
  const list = useRef<HTMLOListElement>(null);
  const acts = useRef<HTMLDivElement>(null);
  // "Connect Planning Center" with the arrows over it, and whatever is drawn under it.
  const first = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState<Pinned>("all");
  // Before the first paint, so the buttons never show over the page and then move.
  useLayoutEffect(() => {
    const top = first.current, all = acts.current;
    if (!top || !all) return;
    const parts = () => [[...top.children], [...all.children].filter(el => el !== top)] as const;
    const measure = () => {
      const [a, b] = parts().map(els => els.map(el => (el as HTMLElement).offsetHeight || 0)) as [number[], number[]];
      // `bottom` is where the buttons stick (phone-start.css), in px, whether or not they are pinned now.
      setPinned(whatToPin(a, b, parseFloat(getComputedStyle(all).bottom) || 0, window.innerHeight));
    };
    measure();
    window.addEventListener("resize", measure);
    // Android's text size changes under Ozzie without a resize: the buttons grow, and say so themselves.
    const grown = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    for (const el of parts().flat()) grown?.observe(el);
    return () => { window.removeEventListener("resize", measure); grown?.disconnect(); };
  }, [resume]);
  const [others, setOthers] = useState(false);
  // An iPhone doesn't give a tapped button the keyboard, so it is given here: closing the sheet comes back to it.
  const othersButton = useRef<HTMLButtonElement>(null);
  // The page an arrow asked for, until the pages have moved to it: the ones passed on the way aren't where the person is.
  const going = useRef<number | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const turn = (to: number) => {
    drag.settle();
    swiped.current = true;
    const pages = list.current;
    if (pages) pages.scrollTo({ left: to * pages.clientWidth, behavior: gently() });
    goingTo(to);
  };
  const goingTo = (to: number) => {
    going.current = to;
    setAt(to);
    // Should something stop the pages on the way, they're believed again: the dots say where they came to rest.
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      if (going.current === null) return; // Arrived, or a finger took over.
      going.current = null;
      const page = list.current ? place(list.current) : undefined;
      // The keyboard comes back too, if it's still on the title of the page never reached.
      if (page !== undefined && page !== to && document.activeElement === titles.current[to]) titles.current[page]?.focus({ preventScroll: true });
    }, TURN_MS);
  };
  // A finger on the pages takes over from an arrow. On an iPhone the page it brings in takes the keyboard as it comes
  // (below); on Android, where Ozzie moves the pages, only the page it is let go on does, never one it turned back from.
  const touched = () => { swiped.current = !onAndroid(); going.current = null; };
  // What is pinned over the pages now.
  const pinnedNow = useRef(pinned);
  pinnedNow.current = pinned;
  const over = () => pinnedNow.current === "all" ? acts.current : pinnedNow.current === "first" ? first.current : null;
  // The keyboard is on another page than `to`: its title, or the promises button on the second.
  const elsewhere = (to: number) => titles.current.some((t, n) => n !== to && Boolean(t?.parentNode?.contains(document.activeElement)));
  const drag = useDrag(list, onAndroid(), touched, (from, to) => {
    goingTo(to);
    if (to !== from || elsewhere(to)) titles.current[to]?.focus({ preventScroll: true });
    // Turned to another page, its title in sight, as an arrow leaves it: now the finger has let go.
    if (to !== from && list.current) showTop(list.current, over(), titles.current[to]);
  });
  useEffect(() => { titles.current[0]?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!swiped.current) return;
    swiped.current = false;
    titles.current[at]?.focus({ preventScroll: true });
    // An arrow's turn alone: under a finger still swiping, the page never moves up or down.
    if (going.current !== null && list.current) showTop(list.current, over(), titles.current[at]);
  }, [at]);
  // The phone turned on its side: the page in view stays the one in view, at its new width.
  const atNow = useRef(at);
  atNow.current = at;
  useEffect(() => {
    let width = list.current?.clientWidth;
    const turned = () => {
      const pages = list.current;
      // A change of height alone (split screen, the system's bars) moves no page.
      if (!pages || pages.clientWidth === width) return;
      width = pages.clientWidth;
      going.current = null;
      // Turned under a finger moving them: it lets go here, and the keyboard goes to the page they stay on.
      const from = drag.settle(), moved = from !== null && (from !== atNow.current || elsewhere(atNow.current));
      if (moved) titles.current[atNow.current]?.focus({ preventScroll: true });
      pages.scrollTo({ left: atNow.current * pages.clientWidth, behavior: "auto" });
      if (moved) showTop(pages, over(), titles.current[atNow.current]);
    };
    window.addEventListener("resize", turned);
    return () => { window.removeEventListener("resize", turned); clearTimeout(settle.current); };
  }, []);
  // The page in view, from how far the pages have been swiped; only a finger's swipe moves the keyboard (a screen
  // reader reading on scrolls them too, and its place stays where it is reading).
  const place = ({ scrollLeft, clientWidth }: { scrollLeft: number; clientWidth: number }): number | undefined => {
    if (!clientWidth || !Number.isFinite(scrollLeft)) return undefined;
    const page = Math.max(0, Math.min(INTRO.titles.length - 1, Math.round(scrollLeft / clientWidth)));
    if (going.current !== null) { if (page === going.current) going.current = null; return page; }
    setAt(page);
    return page;
  };
  const lines = introPromises();
  // The card's label comes before its answer, so a screen reader says it's the example first; the pages are a list
  // (role="list": a list drawn without bullets stays one to VoiceOver); the dots sit over the first button, in sight on
  // every phone while it is pinned (`whatToPin`).
  return <><section className={`fr phone-start${pinned === "all" ? "" : ` pins-${pinned}`}`} aria-labelledby="phone-start-title">
    <h1 id="phone-start-title" className="sr-only">{PHONE_START.welcome}</h1>
    <AnswerCard questionId="phone-start-card-q" textId="phone-start-card-a" question={example.question} card={example.card} className="phone-start-card"
      lead={<p className="phone-start-label">{EXAMPLE_LABEL}</p>}>
      <button type="button" className="phone-start-card-open" aria-hidden="true" tabIndex={-1} onClick={onExample} />
    </AnswerCard>
    <ol className="phone-start-pages" role="list" ref={list} onScroll={e => { place(e.currentTarget); }} onTouchStart={touched} onPointerDown={touched} {...drag.handlers}>
      {INTRO.titles.map((title, i) => <li key={title} className={`phone-start-page${i === at ? " is-at" : ""}`}>
        <h2 id={`phone-start-${i}`} className="phone-start-title" tabIndex={-1} ref={el => { titles.current[i] = el; }}>
          <span className="sr-only">{INTRO.of(i + 1)}: </span>{title}</h2>
        {i === 0 && <p className="phone-start-body">{INTRO.body["planning-center"]}</p>}
        {i === 1 && <>
          <ul className="fr-checks">{lines.map(line => <li key={line}><Icon name="check" small /><span>{line}</span></li>)}</ul>
          <p className="phone-start-body">{INTRO.people}</p>
          <button type="button" className="fr-link" onClick={onPromises}>{FIRST_RUN.allPromises}</button>
        </>}
        {/* The AI step is left off: AI can't be set up on a phone, and Settings says so (getting started 7). */}
        {i === 2 && <>
          <ol className="fr-steps fr-next-steps">{introSteps("planning-center", true).map(s => <li key={s}>{s}</li>)}</ol>
          <p className="phone-start-body">{INTRO.takes}</p>
        </>}
      </li>)}
    </ol>
    <div className="phone-start-acts" ref={acts}>
      <div className="phone-start-first" ref={first}>
        <div className="phone-start-place">
          <button type="button" className="phone-start-turn is-before" aria-label={PHONE_START.before} disabled={at === 0} onClick={() => turn(at - 1)}><Icon name="chev" /></button>
          <p className="phone-start-dots" aria-hidden="true">{INTRO.titles.map((t, i) => <span key={t} className={i === at ? "is-at" : undefined} />)}</p>
          <button type="button" className="phone-start-turn" aria-label={PHONE_START.next} disabled={at === INTRO.titles.length - 1} onClick={() => turn(at + 1)}><Icon name="chev" /></button>
        </div>
        {resume && <p className="fr-note" role="status">{resume}</p>}
        <button type="button" className="btn btn-primary phone-wide" onClick={onConnect}>{PHONE_START.connect}</button>
      </div>
      <button type="button" className="btn btn-quiet phone-wide" onClick={onExample}>{PHONE_START.example}</button>
      <button type="button" className="fr-link phone-start-others" ref={othersButton} onClick={() => { othersButton.current?.focus({ preventScroll: true }); setOthers(true); }}>{PHONE_START.others}</button>
    </div>
  </section>
  {others && <PhoneOtherSystemsSheet onClose={() => setOthers(false)} />}</>;
}

/**
 * A church on B1 Church, Breeze or Genesis (issue 142): a phone works with Planning Center for now, and Ozzie for Mac
 * connects to all three. "Send me the Mac link" opens the phone's share sheet, as in More (phone-start-cards.tsx); Ozzie
 * opens no page and sends nothing itself.
 */
function PhoneOtherSystemsSheet({ onClose }: { onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  return <Sheet labelledBy="phone-others-title" first={title} onClose={onClose}>
    <h2 id="phone-others-title" className="phone-sheet-title" tabIndex={-1} ref={title}>{onThisPhone(PHONE_START.othersTitle)}</h2>
    <p className="phone-sheet-body">{onThisPhone(PHONE_START.othersBody)}</p>
    <div className="phone-sheet-acts">
      <PhoneMacLink />
      <button type="button" className="btn btn-quiet phone-wide" onClick={onClose}>{FIRST_RUN.back}</button>
    </div>
  </Sheet>;
}

// ---- S. "Ozzie reads your Planning Center" -------------------------------------------------------------------

/**
 * The sheet's three lines (plan S): the promise, the password, and Planning Center's own wording, moved up from the fold.
 * The promise is said once: the first line says the one change, so the third doesn't say it again (review of bfa50888, S1).
 */
export const connectLines = (): string[] => [promise("connectReads"), FIRST_RUN.browserLines[2], FIRST_RUN.readWording];

interface ConnectProps {
  failure: Failure | null; resume: string | null; offline: boolean; working: boolean;
  onOpen: () => void; onNotNow: () => void;
  /** A copy built by hand, with no sign-in of its own built in: its form in place of the button (setup-flow.tsx). */
  selfBuilt?: ReactNode;
}
/** What the sheet says and offers; a failure or the resume line sits above the button, and offline the button waits. */
function ConnectBody({ failure, resume, offline, working, onOpen, onNotNow, selfBuilt }: ConnectProps) {
  return <>
    <ul className="fr-checks">{connectLines().map(line => <li key={line}><Icon name="check" small /><span>{line}</span></li>)}</ul>
    <details className="fr-fold">
      <summary><Icon name="chev" small />{FIRST_RUN.readFold}</summary>
      <p>{FIRST_RUN.readBody}</p>
    </details>
    {failure && <FailurePanel failure={failure} onTryAgain={onOpen} onNotNow={onNotNow} />}
    {!failure && resume && <p className="fr-note" role="status">{resume}</p>}
    {offline && <p className="fr-note" role="status">{onDevice(FIRST_RUN.offline, FIRST_RUN.offlinePhone)}</p>}
    {selfBuilt
      ? <>
        <section className="fr-self" aria-labelledby="fr-self-title"><h3 id="fr-self-title" className="fr-h2">{FIRST_RUN.selfBuilt}</h3>{selfBuilt}</section>
        {!(failure?.alert && failure.notNow) && <div className="phone-sheet-acts"><button type="button" className="btn btn-quiet phone-wide" onClick={onNotNow}>{FIRST_RUN.notNow}</button></div>}
      </>
      : <div className="phone-sheet-acts">
        {(!failure || !failure.alert) && <button type="button" className="btn btn-primary phone-wide" disabled={offline || working} onClick={onOpen}>{PHONE_START.open}</button>}
        {!(failure?.alert && failure.notNow) && <button type="button" className="btn btn-quiet phone-wide" onClick={onNotNow}>{FIRST_RUN.notNow}</button>}
      </div>}
  </>;
}

/** Plan S over the welcome: "Not now" closes it, back to the welcome, and nothing is saved. */
export function PhoneConnectSheet(props: ConnectProps) {
  const title = useRef<HTMLHeadingElement>(null);
  return <Sheet labelledBy="phone-connect-title" first={title} onClose={props.onNotNow}>
    <h2 id="phone-connect-title" className="phone-sheet-title" tabIndex={-1} ref={title}>{PHONE_START.sheetTitle}</h2>
    <ConnectBody {...props} />
  </Sheet>;
}

/**
 * The same for a phone set up before (no welcome again): a page of its own, "Connect Planning Center again" when its
 * church already saw a result (FIRST_RUN.againTitle). "Not now" goes to Today.
 */
export function PhoneConnectPage({ again, ...props }: ConnectProps & { again: boolean }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  return <section className="fr phone-connect" aria-labelledby="fr-title">
    <h1 id="fr-title" className="fr-title" tabIndex={-1} ref={title}>{again ? FIRST_RUN.againTitle : PHONE_START.sheetTitle}</h1>
    <ConnectBody {...props} />
  </section>;
}

// ---- T. The first answer, on Today --------------------------------------------------------------------------------

/**
 * Who started a first read, as What happened says it (proactive.ts `checkNow`, proactive-page.tsx `lastCheckWhy`): a
 * person (Connect, Try again, Check Planning Center now, Setting up, a service chosen), or Ozzie itself: opened again
 * during its first read ("ozzie"), or App's hourly look ("look"), which, as the Mac's look, says nothing when it can't
 * finish (App.tsx `readFirst`; review round 2, M1 and L2).
 */
export type FirstReadBy = "person" | "ozzie" | "look";
export type FirstReadState =
  | { at: "idle" }
  | { at: "finding"; by: FirstReadBy }
  | { at: "reading"; plan: PlanOption; zone: string | null; service: string | null; started: number; by: FirstReadBy }
  | { at: "done" }
  | { at: "problem"; problem: Problem; during: "pick" | "read"; plan: PlanOption | null; zone: string | null; service: string | null; failedAt: number };

export interface PhoneFirstRead {
  state: FirstReadState;
  /** Native's progress for the read under way: stages and counts only. */
  events: readonly ReadProgress[];
  /**
   * Finds the service and reads it with `read` (App's first read, the same check as every other, "automatic" when Ozzie
   * started it); with `known`, the plan just chosen (the service step on a phone, your-service.tsx `onRead`), read at
   * once. `by`: who started it (`FirstReadBy`); a person, unless said.
   */
  start: (read: (source?: "automatic") => Promise<SundayCapture>, known?: KnownPlan, by?: FirstReadBy) => void;
  /** Try again after a problem: the person's own. */
  retry: () => void;
  /** Ends it: Today as it is, with no first-answer card or "Not your church?". A read under way finishes on its own. */
  end: () => void;
  /** Ends it now, a read under way included: its result no longer comes here ("Not your church?" disconnected it). */
  stop: () => void;
  /** Finding or reading the service, or a problem on screen: App's own hourly look waits (App.tsx `serviceLook`). */
  holds: boolean;
}

/** Nothing kept (a test, or a device that keeps nothing): no plan's day known, and no service known to be Ozzie's. */
const NOTHING_KEPT: PhoneKept = { planOf: () => null, picked: { is: () => false, set: () => {}, forget: () => {} } };
/**
 * A phone's first read on Today: which service (the plan chosen before, else the soonest: your-service.tsx `pickStep`
 * and `soonestService`, as the service step decides), watched as the Mac's step watches it (two ids in Settings, its day
 * kept), then read with its progress. With nothing planned, App's look waits and looks again (`onUndecided("waiting")`);
 * when native couldn't read every service, the soonest can't be known, and Today asks (`onUndecided("several")`).
 * `kept`: what this device keeps of the service it watches (App.tsx `watchedDay`, `pickedService`): a plan whose day has
 * passed isn't read; with nothing planned after it, Ozzie turns to the soonest when it picked that service itself, never
 * otherwise: a service the person chose is kept for App to wait for, as a Mac does (review round 3).
 */
export function usePhoneFirstRead({ settings, onSettings, onWatching, onUndecided, onPicked, bridge = onboarding, kept = NOTHING_KEPT, latestCapture = null }: {
  settings: Settings; onSettings: (s: Settings) => void;
  onWatching: (plan: PlanOption, zone: string | null, service: string | null, serviceTypeId: string) => void;
  onUndecided: (kind: "several" | "waiting") => void;
  bridge?: OnboardingBridge;
  onPicked?: ((pick: ServicePick, organization: string) => void) | undefined;
  kept?: PhoneKept;
  /** The current church's latest check on Today, never the example. */
  latestCapture?: SundayCapture | null;
}): PhoneFirstRead {
  const [state, setState] = useState<FirstReadState>({ at: "idle" });
  const [events, setEvents] = useState<ReadProgress[]>([]);
  const read = useRef<((source?: "automatic") => Promise<SundayCapture>) | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const told = useRef({ onSettings, onWatching, onUndecided, onPicked, kept });
  told.current = { onSettings, onWatching, onUndecided, onPicked, kept };
  const begin = (known: KnownPlan, by: FirstReadBy) => {
    setEvents([]);
    setState({ at: "reading", ...known, started: Date.now(), by });
  };
  useEffect(() => {
    if (state.at !== "finding") return;
    const { by } = state;
    const quiet = by === "look";
    let alive = true;
    let { organization } = settingsRef.current;
    const ask = (): Promise<void> => bridge.pickService().then(pick => {
      if (!alive) return;
      const s = settingsRef.current;
      // Another church since it was asked: the answer is about none of its services, so its own are asked for.
      if (organization !== s.organization && organization) { organization = s.organization; return ask(); }
      if (organization === s.organization) told.current.onPicked?.(pick, organization);
      const d = pickStep(pick, s, p => soonestService(p), pickDay(told.current.kept));
      if (d.kind === "watched") {
        if (d.exact) told.current.onWatching(d.plan, d.zone, d.service?.name ?? null, d.service?.id ?? s.serviceTypeId);
        begin({ plan: d.plan, zone: d.zone, service: d.service?.name ?? null }, by);
      } else if (d.kind === "waiting") {
        // The person's service, nothing planned after its passed plan: Settings keep it, and App's move-on waits for its
        // next plan, saying so on Today in the Mac's words (App.tsx `moveOn`; review round 3).
        setState({ at: "idle" });
      } else if (d.kind === "one") {
        if (choosesService(d, s)) told.current.kept.picked.set(d.service.id);
        told.current.onSettings({ ...s, serviceTypeId: d.service.id, planId: d.plan.id });
        told.current.onWatching(d.plan, d.zone, d.service.name, d.service.id);
        begin({ plan: d.plan, zone: d.zone, service: d.service.name }, by);
      } else if (d.kind === "no-services" && !quiet) setState({ at: "problem", problem: { kind: "none" }, during: "pick", plan: null, zone: pick.time_zone, service: null, failedAt: Date.now() });
      else { told.current.onUndecided(d.kind === "several" ? "several" : "waiting"); setState({ at: "idle" }); }
    });
    ask().catch(error => { if (alive) setState(quiet ? { at: "idle" } : { at: "problem", problem: problemOf(error), during: "pick", plan: null, zone: null, service: null, failedAt: Date.now() }); });
    return () => { alive = false; };
  }, [state.at, bridge]);
  // The read runs while Settings hold the plan (App's checks read Settings through a ref set as it renders): the plan the
  // pick watched, set in Settings as the read began. Should Settings move to another plan while it reads (its day passed
  // and App moved on, App.tsx `moveOn`), the read follows them; should they let go of it, it ends. Never left on screen
  // with nothing reading (review round 2, M3).
  const reading = state.at === "reading" ? state : null;
  useEffect(() => {
    if (!reading || !read.current) return;
    if (settings.planId !== reading.plan.id) {
      const id = settings.planId;
      if (!/^\d+$/u.test(id)) { setState({ at: "idle" }); return; }
      const day = told.current.kept.planOf(id);
      begin({ plan: { id, sort_date: day?.sort_date ?? "", title: null, series_title: null, times: day?.times ?? [] },
        zone: day?.zone ?? reading.zone, service: day?.service ?? null }, reading.by);
      return;
    }
    let alive = true;
    const stop = bridge.onProgress(p => { if (alive) setEvents(e => [...e, p]); });
    // A read Ozzie's look started that can't finish says nothing, as the Mac's look says nothing (App.tsx); What happened
    // records it all the same (proactive.ts `run`), and Ozzie's own checks try again (review round 2, L2).
    const failed = (problem: Problem) => setState(reading.by === "look" ? { at: "idle" }
      : { at: "problem", problem, during: "read", plan: reading.plan, zone: reading.zone, service: reading.service, failedAt: Date.now() });
    const source = reading.by === "person" ? undefined : "automatic";
    // A check already under way may be joined, not started again (proactive.ts `checkNow`): after "Not your church?" it can
    // be the other church's, or another plan's. Then this plan is read again, at most twice more; after that, it says
    // Ozzie is busy, with Try again (review of bfa50888, L3).
    const ours = (c: SundayCapture) => c.plan_id === reading.plan.id && (!settingsRef.current.organization || c.organization === settingsRef.current.organization);
    const attempt = (left: number): Promise<void> => read.current!(source).then(c => {
      if (!alive) return;
      if (ours(c)) { setState({ at: "done" }); return; }
      if (left > 0) return attempt(left - 1);
      failed({ kind: "busy" });
    });
    attempt(2).catch(error => { if (alive) failed(problemOf(error)); }).finally(stop);
    return () => { alive = false; stop(); };
  }, [reading?.plan.id, reading?.started, settings.planId]);
  // Keeping watch may recover without the person pressing Try again. Only a newer real check of the service
  // watched now can replace the problem; an older answer or saved copy cannot.
  useEffect(() => {
    if (state.at === "problem" && latestCapture?.kind === "live" && latestCapture.organization === settings.organization
      && latestCapture.service_type_id === settings.serviceTypeId && latestCapture.plan_id === settings.planId
      && Date.parse(latestCapture.completed_at) > state.failedAt) setState({ at: "done" });
  }, [state, latestCapture, settings.organization, settings.serviceTypeId, settings.planId]);
  return {
    state, events,
    start: (r, known, by = "person") => {
      read.current = r;
      if (known) { begin(known, by); return; }
      setState(s => s.at === "finding" || s.at === "reading" ? s : { at: "finding", by });
    },
    retry: () => setState(s => s.at !== "problem" ? s : s.during === "read" && s.plan
      ? { at: "reading", plan: s.plan, zone: s.zone, service: s.service, started: Date.now(), by: "person" } : { at: "finding", by: "person" }),
    end: () => setState(s => s.at === "reading" || s.at === "finding" ? s : { at: "idle" }),
    stop: () => setState({ at: "idle" }),
    holds: state.at === "finding" || state.at === "reading" || state.at === "problem",
  };
}

/**
 * Today's answer card while the first read is under way, or what stopped it: the page's question, the progress lines
 * (stages and counts, never a name: your-service.tsx `progressLines`), how long it can take and to keep Ozzie open; a
 * problem in its fixed sentence, with Try again. Once read, Today's own answer card is shown in its place.
 */
export function PhoneFirstReadCard({ read, church, rules, nowMs }: { read: PhoneFirstRead; church: string; rules: boolean; nowMs: number }) {
  const words = useDay();
  const s = read.state;
  if (s.at === "idle" || s.at === "done") return null;
  const head = <p id="phone-first-q" className="phone-answer-q"><span className="phone-answer-ring" aria-hidden="true" />{words.question}</p>;
  if (s.at === "finding") return <section className="phone-answer phone-first" aria-labelledby="phone-first-q">{head}
    <p className="phone-answer-src" role="status"><Icon name="spinner" small spin /> Reading the services your church has planned.</p>
  </section>;
  if (s.at === "problem") return <section className="phone-answer phone-first" aria-labelledby="phone-first-q">{head}
    <PickProblem stage={s.during} problem={s.during === "read" && s.problem.kind === "none" ? { kind: "lost" } : s.problem} church={church} day={words}
      onTryAgain={read.retry} onNotNow={read.end} />
  </section>;
  const elapsed = Math.max(0, Math.floor((nowMs - s.started) / 1000));
  const lines = progressLines({ plan: s.plan, zone: s.zone, church, events: read.events, rules, finished: false });
  return <section className="phone-answer phone-first" aria-labelledby="phone-first-q">{head}
    <ul className="fr-progress phone-first-progress" aria-live="polite">{lines.map(l => <li key={l.stage} className={l.done ? "is-done" : "is-waiting"}>
      <Icon name={l.done ? "check" : "dot"} small /><span>{l.text}</span></li>)}</ul>
    {/* Said once: the seconds, which change every second, are outside what a screen reader is told of (review L5). */}
    <p className="phone-answer-src"><Icon name="spinner" small spin /> <span aria-live="polite">{readingLine(elapsed)}</span>{read.events.length === 0 && elapsed >= 5 ? ` ${elapsed} seconds so far.` : ""}</p>
  </section>;
}

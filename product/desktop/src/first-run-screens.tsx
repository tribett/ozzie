// First run's screens up to the connection (onboarding spec §2: S1's three screens, S1b, S2, S3, S4's banner and the
// Planning Center failures). Each screen is one calm decision: a title, a few plain lines, one primary button. They only draw; the shell
// (setup-flow.tsx) decides which one shows from facts (first-run-state.ts) and does the work. Promise sentences come from
// promises.ts only.
import { useEffect, useRef, type ReactNode } from "react";
import { DisconnectWithCards } from "./planning-center-forms.js";
import { Icon } from "./icons.js";
import { useModal } from "./modal.js";
import { allPromises, introPromises, promise } from "./promises.js";
import type { Failure } from "./first-run-state.js";
import { onPhone } from "./phone.js";
import { onDevice, onThisPhone, ozzieListedAs, staysOnPhone } from "./phone-words.js";
import { useBackCloses } from "./back-button.js";
import "./first-run.css";

export const FIRST_RUN = {
  example: "See an example church first",
  allPromises: "Read all of Ozzie's promises",
  chooseAgain: "Use a different system",
  free: "Free and open source.",
  promisesTitle: "What Ozzie does, and what it never does",
  readsTitle: "Everything Ozzie can read from Planning Center",
  /**
   * Every read Ozzie can make, before any of it happens (review P, L8): what each one is and when. Settings and the People
   * question say the same where each is turned on or first used.
   */
  reads: [
    "For each service Ozzie watches: its times, the roles, who is scheduled and who said yes, each team's members and leaders, the times those people said they'll be away, and the other services they're scheduled for.",
    "Background checks, only if you turn on the kids-team rule: whether each person scheduled on those teams has a current check, never its details. If you turn on adding people in Settings, adding someone to a team marked as a kids team first reads that person's background check status and end date (cleared and unfinished checks), even when that rule is off.",
    "Only if you turn on adding people in Settings, and only when you add someone: the plan, its open roles and the people on it again, that person's blockouts and other services then, and whether Planning Center lists them as a child and as active, read just before the change. It stays on this Mac and never goes to an AI.",
    "Email addresses or phone numbers, only when you open a note for one person in Mail or Messages and your connection includes People: that person's, and whether Planning Center lists them as a child. One is used to fill in To. They're kept nowhere and never go to an AI.",
    "A note for one person can then open in this Mac's email app or Messages already addressed to them, when Planning Center has one usable email address or mobile number for them, or marks one as primary.",
    "Names on visitor cards, only while you check cards and your connection includes People: Ozzie looks up each card's name in People and reads only the name of each person it finds and the number Planning Center uses for them, to show whether someone with that name is already there. Nothing is kept after the cards end, and no card's name goes to an AI.",
    "Only if you turn them on in Settings: room bookings, follow-ups without an owner and group events (Calendar, People and Groups), and Check-Ins and Registrations, as counts only. Allowing People to fill in To doesn't turn any of these on. For the People forms you choose in Church rules: how many new submissions there are, when each was sent and whom it is for, never a form's answers.",
  ],
  backToSetup: "Back to setup",
  browserEyebrow: "Step 1 of 3",
  browserTitle: "Next, allow Ozzie to read your Planning Center",
  /** A church that already saw its result, whose sign-in needs doing again: no step counter (review M8). */
  againTitle: "Connect Planning Center again",
  browserLines: [
    "Your browser will open Planning Center. Sign in as you always do, then choose Allow.",
    "", // promise("connectReads"), filled in at render so the form follows the build
    "Your password stays with Planning Center. Ozzie never sees it, and you can disconnect any time.",
  ],
  open: "Open Planning Center in my browser",
  back: "Back",
  notNow: "Not now",
  tryAgain: "Try again",
  readFold: "What will Ozzie read?",
  readBody: "For each service Ozzie watches: its times, the roles, who is scheduled and who said yes, each team's members and leaders, the times those people said they'll be away, and the other services they're scheduled for. Nothing more unless you ask for it later, and Ozzie asks first.",
  readWording: "Planning Center's page may say Ozzie could also make changes. That's how Planning Center words every connection.",
  offline: "This Mac isn't connected to the internet. Connect to Wi-Fi, then try again.",
  offlinePhone: "This phone isn't connected to the internet. Connect to Wi-Fi or mobile data, then try again.",
  selfBuilt: "For a copy of Ozzie you built yourself",
  pictureAlt: "Ozzie and Planning Center, about to be connected.",
  waitingEyebrow: "Step 2 of 3",
  waitingTitle: "Waiting for you to choose Allow in your browser",
  waitingSteps: ["Sign in to Planning Center if it asks.", "If it asks which church, choose yours.", "Choose Allow. Then come back to Ozzie: it comes to the front, or press Go back to Ozzie on that page."],
  /**
   * The same on a phone (the sign-in sheet, 2026-12-10): Planning Center's page opens in a sheet over Ozzie, or in the
   * phone's browser where there is no sheet, so it is named for what it is. The last step ends at Allow: a phone's
   * return page on ozzie.church has no Go back to Ozzie (that is the Mac's own page), and whether Ozzie comes to the
   * front by itself depends on the phone (an iPhone's sheet closes onto Ozzie; a browser hands over through the verified
   * link, which an older iPhone may keep in Safari).
   */
  waitingTitlePhone: "Waiting for you to choose Allow in Planning Center",
  waitingStepsPhone: ["Sign in to Planning Center if it asks.", "If it asks which church, choose yours.", "Choose Allow."],
  waitingSmall: "Planning Center's page may list more than reading.",
  allowAlt: "A drawing of Planning Center's page asking whether Ozzie for Mac may use your account. The Allow button is at the bottom.",
  allowAltPhone: "A drawing of Planning Center's page asking whether Ozzie for phones may use your account. The Allow button is at the bottom.",
  openAgain: "Open the page again",
  cancel: "Cancel",
  checking: "Planning Center said yes. Checking which church it is…",
  stillThere: "Still there? Ozzie waits about one more minute, then you can start again.",
  connectedTo: (church: string) => `Connected to ${church}`,
  signedInAs: (church: string, at: string) => `Signed in to Planning Center as part of ${church} · checked ${at}`,
  notMine: "This isn't my church",
  disconnectTitle: (church: string) => `Disconnect ${church}?`,
  disconnectBody: (church: string) => `Ozzie signs out of ${church} in Planning Center. Then, in your browser, choose your own church when Planning Center asks. If it doesn't ask, sign out of Planning Center in your browser first.`,
  /**
   * The same on a phone. Android's tab and a browser keep the browser's own Planning Center sign-in, so signing out
   * there first helps; an iPhone's private sheet keeps none, so the browser is named only where the page opened in it.
   * Whether Planning Center asks which church is Planning Center's, for the account (2026-12-10 review, finding 5).
   */
  disconnectBodyPhone: (church: string) => `Ozzie signs out of ${church} in Planning Center. Then choose your own church when Planning Center asks. If the sign-in opens in your phone's browser and goes straight back to ${church}, sign out of Planning Center in that browser first.`,
  disconnectAgain: "Disconnect and try again",
  keep: (church: string) => `Keep ${church}`,
} as const;

/** Keyboard and VoiceOver focus go to a new screen's title (its ring only for the keyboard: `:focus-visible`). */
export function useTitleFocus<T extends HTMLElement>(key: unknown, enabled = true) {
  const ref = useRef<T>(null);
  useEffect(() => { if (enabled) ref.current?.focus({ preventScroll: false }); }, [key, enabled]);
  return ref;
}

/**
 * A step's eyebrow and title: the step is read as part of the focused title by VoiceOver ("Step 2 of 3: …") and the
 * visible eyebrow isn't read twice (review L10). No step: the title alone.
 */
export function StepHead({ step, titleRef, children }: { step: string | null; titleRef: React.RefObject<HTMLHeadingElement | null>; children: ReactNode }) {
  return <>
    {step && <p className="eyebrow" aria-hidden="true">{step}</p>}
    <h1 id="fr-title" className={`fr-title${step ? " fr-title-step" : ""}`} tabIndex={-1} ref={titleRef}>{step && <span className="sr-only">{step}: </span>}{children}</h1>
  </>;
}

/**
 * A sheet over the page: Escape or its own button closes it; focus starts on its title, the page under it is inert while
 * it is open (accessibility audit S2), and focus returns where it was.
 */
export function Sheet({ title, onClose, children, labelId }: { title: string; onClose: () => void; children: ReactNode; labelId: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useModal(sheet, heading);
  useBackCloses(true, onClose);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); };
  }, [onClose]);
  return <div className="fr-sheet-back" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="fr-sheet" role="dialog" aria-modal="true" aria-labelledby={labelId} ref={sheet}>
      <h2 id={labelId} className="fr-sheet-title" tabIndex={-1} ref={heading}>{title}</h2>
      {children}
    </div>
  </div>;
}

const Checks = ({ lines }: { lines: readonly string[] }) =>
  <ul className="fr-checks">{lines.map(line => <li key={line}><Icon name="check" small /><span>{line}</span></li>)}</ul>;

/**
 * S1, three screens before anything is set up (owner decisions 2026-12-01, issue 64; the owner's own words): what Ozzie
 * is for, what it does and never does, and what happens next. A church on B1 Church or Breeze sees them too, in that
 * system's words. The promise lines come from promises.ts.
 */
export type IntroSystem = "planning-center" | "b1" | "breeze";
const SYSTEM_NAME: Record<IntroSystem, string> = { "planning-center": "Planning Center", b1: "B1 Church", breeze: "Breeze" };
export const INTRO = {
  titles: ["Ozzie helps you get ready for Sunday", "What Ozzie does, and never does", "What happens next"],
  /** Breeze has no blockout dates and ties kids rules to roles, so its sentence says what is true there. */
  body: {
    "planning-center": "Each week Ozzie reads your church's Planning Center and tells you what needs you before your next service: a role still open, someone who said no, a kids team short of people, a volunteer who's away that week.",
    b1: "Each week Ozzie reads your church's B1 Church and tells you what needs you before your next service: a role still open, someone who said no, a kids team short of people, a volunteer who's away that week.",
    breeze: "Each week Ozzie reads your church's Breeze and tells you what needs you before your next service: a role still open, someone who said no, a kids role short of people.",
  } satisfies Record<IntroSystem, string>,
  people: "People decide and people go.",
  /** The third screen's steps, in the order first run goes: the AI screen comes after the first result (told to the owner, 2026-12-01). */
  firstStep: {
    "planning-center": "Sign in to Planning Center in your browser, then come back here.",
    b1: "Sign in to B1 Church: paste your church's key here.",
    breeze: "Connect Breeze: paste your church's key here.",
  } satisfies Record<IntroSystem, string>,
  /** Planning Center's on a phone, where its sign-in page opens in a sheet over Ozzie or in the browser (2026-12-10). */
  firstStepPhone: "Sign in on Planning Center's own sign-in page, then choose Allow.",
  laterSteps: ["See your next service: who's confirmed and what's still open.", "Choose whether Ozzie uses AI. It works without it."],
  /** The second on a phone, where AI can't be set up yet (issue 76). */
  get laterAiPhone() { return onThisPhone("Ozzie works without AI, which can't be set up on this phone yet."); },
  takes: "It takes a few minutes.",
  /** The step indicator, in words: "Step 1 of 3" is the browser step's own counter, which comes next. */
  of: (n: number) => `${n} of 3`,
  next: "Next",
  back: "Back",
  start: "Get started",
} as const;
export type IntroAt = 0 | 1 | 2;
/**
 * The third screen's steps for a system. `aiAnswered`: the AI screen was already offered (e.g. AI chosen from the example
 * church), so first run won't show it after the first result and the AI step is left off (integration review L1).
 */
export const introSteps = (system: IntroSystem, aiAnswered = false): string[] =>
  [system === "planning-center" ? onDevice(INTRO.firstStep[system], INTRO.firstStepPhone) : INTRO.firstStep[system], ...(aiAnswered ? INTRO.laterSteps.slice(0, 1) : onPhone() ? [INTRO.laterSteps[0], INTRO.laterAiPhone] : INTRO.laterSteps)];

/** Three short bars, the screens so far filled in; drawn only (the words say where you are). */
function IntroBars({ at }: { at: IntroAt }) {
  return <span className="fr-bars" aria-hidden="true">{INTRO.titles.map((_, i) => <span key={i} className={i <= at ? "is-done" : undefined} />)}</span>;
}

/**
 * S1's three screens, one at a time, with Next and Back. Focus goes to each screen's title, with its place said there
 * ("2 of 3: …"). The last screen's Get started goes on to connecting. "Read all of Ozzie's promises" is Planning Center's
 * (its sheet lists Planning Center's reads); B1 Church and Breeze say theirs on their own connect screen.
 */
export function IntroScreen({ at, onAt, onStart, onExample, onPromises, onChooseAgain, system = "planning-center", aiAnswered = false }: {
  at: IntroAt; onAt: (at: IntroAt) => void; onStart: () => void; onExample: () => void;
  /** The AI screen was already offered, so step 3 leaves the AI step off (`introSteps`). */
  aiAnswered?: boolean;
  onPromises?: (() => void) | undefined;
  /** Back to "What does your church use?", for someone who chose a system by mistake; absent where there is no choice to go back to. */
  onChooseAgain?: (() => void) | undefined;
  system?: IntroSystem;
}) {
  const title = useTitleFocus<HTMLHeadingElement>(`intro-${at}`);
  const step = INTRO.of(at + 1);
  const lines = introPromises(undefined, system === "planning-center" ? undefined : SYSTEM_NAME[system]);
  return <section key={at} className="fr fr-intro" aria-labelledby="fr-title">
    <p className="eyebrow fr-intro-step" aria-hidden="true"><IntroBars at={at} />{step}</p>
    <h1 id="fr-title" className="fr-title fr-title-step" tabIndex={-1} ref={title}><span className="sr-only">{step}: </span>{INTRO.titles[at]}</h1>
    {at === 0 && <p className="fr-lede">{INTRO.body[system]}</p>}
    {at === 1 && <><Checks lines={lines} /><p className="fr-lede">{INTRO.people}</p></>}
    {at === 2 && <><ol className="fr-steps fr-next-steps">{introSteps(system, aiAnswered).map(s => <li key={s}>{s}</li>)}</ol><p className="fr-note">{INTRO.takes}</p></>}
    <div className="fr-actions">
      {at < 2
        ? <button type="button" className="btn btn-primary fr-primary" onClick={() => onAt((at + 1) as IntroAt)}>{INTRO.next}</button>
        : <><button type="button" className="btn btn-primary fr-primary" onClick={onStart}>{INTRO.start}</button>
          {/* As large as Get started and second to it: the quickest way to see what Ozzie does (issue 134). */}
          <button type="button" className="btn btn-secondary fr-primary" onClick={onExample}>{FIRST_RUN.example}</button></>}
      {at > 0 && <button type="button" className="fr-link" onClick={() => onAt((at - 1) as IntroAt)}>{INTRO.back}</button>}
      {at === 1 && onPromises && <button type="button" className="fr-link" onClick={onPromises}>{FIRST_RUN.allPromises}</button>}
      {at === 0 && onChooseAgain && <button type="button" className="fr-link" onClick={onChooseAgain}>{FIRST_RUN.chooseAgain}</button>}
    </div>
  </section>;
}

/** The reads a phone never makes, by what they say: a note opened in Mail or Messages. */
const NOT_ON_PHONE_READS = /\bin Mail or Messages\b|\bemail app or Messages\b/u;
/**
 * Every read Ozzie can make, as this device makes them. On a phone (issue 76, phone pass) what Ozzie reads before a
 * change stays on this phone; the two about opening a note in Mail or Messages are left out, since a phone can't open
 * a draft in another app yet (draft_apps.rs `open_url`: macOS only). The one about visitor cards stays: Android and the
 * iPhone read cards and look their names up as the Mac does (docs/planning/mobile-cards.md, slices 4 and 5).
 */
export const readsShown = (): readonly string[] => onDevice(FIRST_RUN.reads, FIRST_RUN.reads
  .filter(line => !NOT_ON_PHONE_READS.test(line))
  // What Ozzie reads just before a change goes into the change's record, saved in changes-log.jsonl (change.rs, rule 10):
  // on an iPhone the sentence says Ozzie asks it to leave that out of backups, as Settings' identical sentence does.
  .map(line => line.replace("It stays on this Mac and never goes to an AI.", staysOnPhone("It stays on this phone, and Ozzie never sends it to an AI.", "it"))
    // What Ozzie sends, not what reaches an AI: the phone's own assistant can see the screen when asked (privacy review, M3).
    .replace("and no card's name goes to an AI.", "and Ozzie never sends a card's name to an AI.")));

/** S1b: every promise, one tap from the first screen. */
export function PromisesSheet({ onClose }: { onClose: () => void }) {
  return <Sheet title={FIRST_RUN.promisesTitle} onClose={onClose} labelId="fr-promises-title">
    <Checks lines={allPromises()} />
    <h3 className="fr-h2">{FIRST_RUN.readsTitle}</h3>
    <ul className="fr-reads">{readsShown().map(line => <li key={line}>{line}</li>)}</ul>
    <div className="fr-actions"><button type="button" className="btn btn-primary fr-primary" onClick={onClose}>{FIRST_RUN.backToSetup}</button></div>
  </Sheet>;
}

/** Ozzie's mark, a link line, and Planning Center's name in text (its mark only if its brand rules allow: spec §11.8). */
function ConnectPicture() {
  return <div className="fr-picture" role="img" aria-label={FIRST_RUN.pictureAlt}>
    <span className="fr-tile"><img src="/ozzie.svg" alt="" /></span>
    <span className="fr-line" aria-hidden="true"><Icon name="link" small /></span>
    <span className="fr-tile fr-tile-text" aria-hidden="true">Planning Center</span>
  </div>;
}

/** A Planning Center outcome, in its fixed sentence, with its buttons (spec rows 1–13). */
export function FailurePanel({ failure, onTryAgain, onNotNow }: { failure: Failure; onTryAgain: () => void; onNotNow: () => void }) {
  if (!failure.alert) return <p className="fr-note" role="status">{failure.text}</p>;
  return <div className="fr-failure" role="alert">
    <p>{failure.text}</p>
    <div className="fr-row">
      <button type="button" className="btn btn-primary" onClick={onTryAgain}>{FIRST_RUN.tryAgain}</button>
      {failure.notNow && <button type="button" className="fr-link" onClick={onNotNow}>{FIRST_RUN.notNow}</button>}
    </div>
  </div>;
}

/**
 * S2, before the browser: two marks, three reassurances, one button. A failure or the resume line sits above the
 * button; offline, the button waits for the internet. `selfBuilt`: a copy with no built-in registration shows its own
 * form instead of the button.
 */
export function BrowserStep({ failure, resume, offline, working, onOpen, onBack, onNotNow, selfBuilt, again = false }: {
  failure: Failure | null; resume: string | null; offline: boolean; working: boolean;
  /** A church that already saw a result: "Connect Planning Center again", no step counter. */
  again?: boolean;
  onOpen: () => void; onBack: () => void; onNotNow: () => void; selfBuilt?: ReactNode;
}) {
  const title = useTitleFocus<HTMLHeadingElement>("browser");
  const lines = FIRST_RUN.browserLines.map((l, i) => i === 1 ? promise("connectReads") : l);
  return <section className="fr" aria-labelledby="fr-title">
    {!again && <ConnectPicture />}
    <StepHead step={again ? null : FIRST_RUN.browserEyebrow} titleRef={title}>{again ? FIRST_RUN.againTitle : FIRST_RUN.browserTitle}</StepHead>
    <Checks lines={lines} />
    {failure && <FailurePanel failure={failure} onTryAgain={onOpen} onNotNow={onNotNow} />}
    {!failure && resume && <p className="fr-note" role="status">{resume}</p>}
    {offline && <p className="fr-note" role="status">{onDevice(FIRST_RUN.offline, FIRST_RUN.offlinePhone)}</p>}
    {selfBuilt
      ? <section className="fr-self" aria-labelledby="fr-self-title"><h2 id="fr-self-title" className="fr-h2">{FIRST_RUN.selfBuilt}</h2>{selfBuilt}</section>
      : <div className="fr-actions">
        {(!failure || !failure.alert) && <button type="button" className="btn btn-primary fr-primary" disabled={offline || working} onClick={onOpen}>{FIRST_RUN.open}</button>}
        <button type="button" className="fr-link" onClick={onBack}>{FIRST_RUN.back}</button>
      </div>}
    <details className="fr-fold">
      <summary><Icon name="chev" small />{FIRST_RUN.readFold}</summary>
      <p>{FIRST_RUN.readBody}</p>
      <p>{FIRST_RUN.readWording} {promise("still")}</p>
    </details>
  </section>;
}

/** A drawing of Planning Center's Allow page (not the real page: the clean-Mac capture isn't in the repo yet). */
function AllowPicture() {
  return <svg className="fr-allow" viewBox="0 0 320 180" role="img" aria-label={onDevice(FIRST_RUN.allowAlt, FIRST_RUN.allowAltPhone)}>
    <rect x="1" y="1" width="318" height="178" rx="12" className="fr-allow-page" />
    <rect x="1" y="1" width="318" height="26" rx="12" className="fr-allow-bar" />
    <circle cx="18" cy="14" r="4" className="fr-allow-dot" /><circle cx="32" cy="14" r="4" className="fr-allow-dot" /><circle cx="46" cy="14" r="4" className="fr-allow-dot" />
    <text x="160" y="58" textAnchor="middle" className="fr-allow-h">{ozzieListedAs()}</text>
    <text x="160" y="80" textAnchor="middle" className="fr-allow-t">would like to use your Planning Center account</text>
    <rect x="70" y="96" width="180" height="8" rx="4" className="fr-allow-lines" />
    <rect x="90" y="110" width="140" height="8" rx="4" className="fr-allow-lines" />
    <rect x="118" y="134" width="84" height="30" rx="8" className="fr-allow-btn" />
    <text x="160" y="154" textAnchor="middle" className="fr-allow-btn-t">Allow</text>
    <ellipse cx="160" cy="149" rx="58" ry="24" className="fr-allow-ring" />
  </svg>;
}

/** S3, while Planning Center waits for Allow: what to do there, a new attempt for a closed tab, and Cancel. */
export function WaitingStep({ checking, slow, working, onAgain, onCancel, step = FIRST_RUN.waitingEyebrow }: {
  checking: boolean; slow: boolean; working: boolean; onAgain: () => void; onCancel: () => void;
  /** "Step 2 of 3"; none on a phone, whose getting started has no counted steps (review of bfa50888, L1). */
  step?: string | null | undefined;
}) {
  const title = useTitleFocus<HTMLHeadingElement>("waiting");
  return <section className="fr" aria-labelledby="fr-title">
    <StepHead step={step} titleRef={title}>{onDevice(FIRST_RUN.waitingTitle, FIRST_RUN.waitingTitlePhone)}</StepHead>
    <AllowPicture />
    <ol className="fr-steps">{onDevice<readonly string[], readonly string[]>(FIRST_RUN.waitingSteps, FIRST_RUN.waitingStepsPhone).map(s => <li key={s}>{s}</li>)}</ol>
    <p className="fr-note" aria-live="polite">{checking ? FIRST_RUN.checking : slow ? FIRST_RUN.stillThere : ""}</p>
    <p className="fr-small">{FIRST_RUN.waitingSmall} {promise("still")}</p>
    <div className="fr-actions">
      <button type="button" className="btn btn-secondary" disabled={working || checking} onClick={onAgain}>{FIRST_RUN.openAgain}</button>
      <button type="button" className="fr-link" disabled={working} onClick={onCancel}>{FIRST_RUN.cancel}</button>
    </div>
  </section>;
}

/** S4, back from the browser: which church Ozzie connected to, when it checked, and a way out if it's the wrong one. */
export function ConnectedBanner({ church, checkedAt, onNotMine }: { church: string; checkedAt: string | null; onNotMine: () => void }) {
  return <div className="fr-connected" role="status">
    <Icon name="check" />
    <div>
      <p className="fr-connected-t">{FIRST_RUN.connectedTo(church)}</p>
      {checkedAt && <p className="fr-small">{FIRST_RUN.signedInAs(church, checkedAt)}</p>}
    </div>
    <button type="button" className="fr-link" onClick={onNotMine}>{FIRST_RUN.notMine}</button>
  </div>;
}

/** Row 6: the wrong church. Disconnecting signs Ozzie out; then the person signs in to their own church. */
export function NotMyChurchSheet({ cards = 0, church, working, onDisconnect, onKeep }: { cards?: number; church: string; working: boolean; onDisconnect: () => void; onKeep: () => void }) {
  return <Sheet title={FIRST_RUN.disconnectTitle(church)} onClose={onKeep} labelId="fr-not-mine-title">
    <p>{onDevice(FIRST_RUN.disconnectBody(church), FIRST_RUN.disconnectBodyPhone(church))}</p>
    <div className="fr-actions">
      <DisconnectWithCards cards={cards} className="btn btn-primary fr-primary" working={working} onDisconnect={onDisconnect} label={FIRST_RUN.disconnectAgain} />
      <button type="button" className="fr-link" onClick={onKeep}>{FIRST_RUN.keep(church)}</button>
    </div>
  </Sheet>;
}

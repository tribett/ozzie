// Ozzie's promises, in one place (onboarding spec §0.2). Every sentence that promises what Ozzie does or never does with
// Planning Center, notes or names lives here, so it can't drift between screens; a test fails if one appears anywhere
// else in the app. Each has two forms: A for a build that cannot write to Planning Center, B for a build that contains
// the write-back action (this one), where a person confirms each change. The first screen shows before any church
// exists, so the form follows the build, not a church's switch. A church on B1 Church, Breeze or Genesis, and anything
// that only reads whatever the switch says (a job, a scheduled check), says form A: Ozzie changes nothing there.
import { onPhone } from "./phone.js";
import { onThisDevice, staysOnPhone } from "./phone-words.js";

/**
 * Whether this build contains the write-back action (owner decision 2026-11-21: brought into 0.5.x). True: adding one person
 * to an open role in Planning Center, off by default for each church, made only when a person confirms that one change
 * (core/native-auth/src/change.rs). Every form B sentence is true with that switch off as well as on.
 */
export const WRITE_BACK_BUILD = true;
export type PromiseForm = "A" | "B";
export const BUILD_FORM: PromiseForm = WRITE_BACK_BUILD ? "B" : "A";

const BOTH = {
  // Form B: one Planning Center promise everywhere, the first screens' (owner decision 2026-12-01, issue 70).
  reads: {
    A: "It only reads. It never changes anything in Planning Center.",
    B: "It reads Planning Center. It changes nothing there, except one change you turn on and confirm.",
  },
  readsShort: { A: "Reads only.", B: "Changes only what you turn on and confirm." },
  sends: {
    A: "It never sends a message for you. You send every note yourself.",
    B: "It never sends a message for you. You send every note yourself.",
  },
  // Exactly true: Ozzie replaces the names it reads; a name a person types into a question itself isn't caught (NM4).
  names: { A: "The names Ozzie reads from Planning Center stay on this Mac. The AI sees stand-ins instead.",
    B: "The names Ozzie reads from Planning Center stay on this Mac. The AI sees stand-ins instead." },
  people: {
    A: "It never scores or ranks anyone. It shows facts, where they came from and when it checked.",
    B: "It never scores or ranks anyone. It shows facts, where they came from and when it checked.",
  },
  /** S2's second reassurance: the reads promise, naming Ozzie after a line about the browser (issue 70). */
  connectReads: {
    A: "Ozzie only reads. It can't change anything in Planning Center.",
    B: "Ozzie reads Planning Center. It changes nothing there, except one change you turn on and confirm.",
  },
  /** After "Planning Center's page may say Ozzie could also make changes…" (S2's fold, S3, the People question). */
  still: { A: "Ozzie still only reads.", B: "Ozzie still changes nothing there, except one change you turn on and confirm." },
  /** After a sentence about connecting (Today's not-connected card, the People question). */
  connectAnd: { A: "Ozzie only reads.", B: "Ozzie changes nothing in Planning Center, except one change you turn on and confirm." },
  /** The end of "Copy this request" for Services access (row 7). */
  request: { A: "It only reads.", B: "It changes nothing there, except one change I turn on and confirm." },
  /** A Mac with no church system chosen yet (Today, Settings): every system Ozzie reads, and the one change it may make. */
  systemsRead: {
    A: "Ozzie reads Planning Center, B1 Church, Breeze or Genesis, and only reads: it never changes anything there.",
    // Neutral on a fresh Mac (no system assumed), and never suggesting a change could reach B1 Church, Breeze or Genesis.
    B: "Ozzie reads Planning Center, B1 Church, Breeze or Genesis. It changes nothing in any of them, except one change in Planning Center that you turn on and confirm.",
  },
  /**
   * First run's second screen, "What Ozzie does, and never does" (owner decision 2026-12-01, issue 64: the owner's own
   * words). Form A, for a build with no write-back, is the reads promise as every other screen says it.
   */
  introReads: {
    A: "It only reads. It never changes anything in Planning Center.",
    B: "It reads Planning Center. It changes nothing there, except one change you turn on and confirm.",
  },
  introSends: {
    A: "It never sends a message for you. It can draft a note; you send it yourself.",
    B: "It never sends a message for you. It can draft a note; you send it yourself.",
  },
  // Exactly true: about the names Ozzie reads; a name a person types into a question itself isn't caught (NM4). It names
  // no system, so a church on B1 Church or Breeze says it too.
  introNames: {
    A: "Names stay on this Mac. If you use AI, it gets stand-ins for the names Ozzie reads, never the real ones.",
    B: "Names stay on this Mac. If you use AI, it gets stand-ins for the names Ozzie reads, never the real ones.",
  },
  /** "What does your church use?": what Ozzie does with the system chosen. */
  chooseReads: {
    A: "It only reads: it never changes anything there.",
    B: "It changes nothing there, except one change in Planning Center that you turn on and confirm.",
  },
} as const;
export type PromiseName = keyof typeof BOTH;

/**
 * The names promise on a phone (issue 76): a phone can't set up AI yet, so "The AI sees stand-ins instead" would speak
 * of an AI that isn't there. It says what Ozzie does, not what no AI sees: the phone's own assistant can see the screen
 * when the person asks it to (privacy review of the phone apps, M3). It stays true when phones get AI, which gets
 * stand-ins (NM4).
 */
export const PHONE_NAMES = "The names Ozzie reads from Planning Center stay on this phone, and Ozzie never sends them to an AI.";
/**
 * One promise in the build's form (or the form asked for, in tests). On a phone (issue 76) where names and background
 * checks stay is "this phone", and the names promise is PHONE_NAMES; nothing else in a promise differs, but that an
 * iPhone says it asks to leave them out of backups (phone-words.ts `staysOnPhone`).
 */
export const promise = (name: PromiseName, form: PromiseForm = BUILD_FORM): string =>
  staysOnPhone(name === "names" && onPhone() ? PHONE_NAMES : onThisDevice(BOTH[name][form]), "them");
/** Every promise sentence in both forms, for the test that each lives only here. */
export const ALL_PROMISES: readonly string[] = [...Object.values(BOTH).flatMap(p => [p.A, p.B]), PHONE_NAMES];

/**
 * The same promises for a church on another system (B1 Church, Breeze, Genesis), named for it. Only form A: Ozzie has no
 * way to change anything in another system.
 */
export const systemPromise = (name: "reads" | "names" | "connectReads" | "introReads", system: string): string =>
  name === "reads" ? `It only reads. It never changes anything in ${system}.`
    // First run's second screen for B1 Church or Breeze (owner decision 2026-12-01, issue 64).
    : name === "introReads" ? `It only reads. It never changes ${system}.`
    : name === "names" ? staysOnPhone(onThisDevice(`The names Ozzie reads from ${system} stay on this Mac. The AI sees stand-ins instead.`), "them")
      : `Ozzie only reads. It can't change anything in ${system}.`;

/**
 * First run's second screen, its three lines in order: reads, sends, names (owner decision 2026-12-01, issue 64). For a
 * church on B1 Church or Breeze (`system`, its name), the reads line names it in form A: Ozzie can't change anything there.
 */
export const introPromises = (form: PromiseForm = BUILD_FORM, system?: string) => system
  ? [systemPromise("introReads", system), promise("introSends", "A"), promise("introNames", "A")]
  : [promise("introReads", form), promise("introSends", form), promise("introNames", form)];

/** S1b, "What Ozzie does, and what it never does": the four promises, then the rest. */
export const allPromises = (form: PromiseForm = BUILD_FORM) => [
  promise("reads", form), promise("sends", form), promise("names", form), promise("people", form),
  staysOnPhone(onThisDevice(form === "B"
    ? "Background checks stay on this Mac. If you turn on the kids-team rule, Ozzie reads only whether a scheduled person has a current check, never its details. If you turn on adding people, adding someone to a kids team also reads that person's check status and end date. Ozzie never sends either to an AI."
    : "Background checks stay on this Mac. If you turn on the kids-team rule, Ozzie reads only whether a scheduled person has a current check, never its details, and never sends it to an AI."), "them"),
  "You can disconnect any time in Settings.",
  "Ozzie is open source: anyone can read exactly what it does.",
];

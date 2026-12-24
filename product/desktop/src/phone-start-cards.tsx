// One choice under the phone's first real answer at a time (owner decisions 2026-12-09, issue 76).
// The page provides the facts it already read and saves the choices where those choices normally live.
// This device keeps just which cards were answered, not their contents. Sending is up to the person.
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { KIDS_DEFAULT_MIN } from "../../../core/src/kids-rules.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import { useAnnounce } from "./announce.js";
import { ASK_FOR_NOTICES, noticesOff, OPEN_NOTICE_SETTINGS, type NoticesState } from "./closed-checks.js";
import { deviceStorage, type DeviceStore } from "./device-storage.js";
import { Icon } from "./icons.js";
import { markKidsTeam } from "./kids-question.js";
import { moments, type MomentsStore, type Team } from "./moments.js";
import { hasPassed } from "./move-on.js";
import type { ServicePick } from "./onboarding-bridge.js";
import { onPhone } from "./phone.js";
import { onThisPhone } from "./phone-words.js";
import { shareNote } from "./phone-share.js";
import { copyText } from "./responsibility-views.js";
import { MAX_WATCHED, type AlsoWatched, type ServiceChoice } from "./watched-services.js";
import { comparePlanDates, planWhen } from "./your-service.js";
import "./phone-start.css";

export const START_CARDS = ["services", "kids", "notices", "share"] as const;
export type StartCard = typeof START_CARDS[number];
type CardAnswer = "yes" | "not-now";
type CardDisposition = CardAnswer | "not-applicable";
export type CardAnswers = Partial<Record<Exclude<StartCard, "share">, CardDisposition>> & { share?: CardAnswer };
export const START_CARDS_KEY = "ozzie.phone.start-cards.v1";

export function parseCardAnswers(value: unknown): CardAnswers {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const from = value as Record<string, unknown>;
  const answers: CardAnswers = {};
  for (const card of START_CARDS) {
    const answer = from[card];
    if (answer === "yes" || answer === "not-now") answers[card] = answer;
    else if (card !== "share" && answer === "not-applicable") answers[card] = answer;
  }
  return answers;
}

export function cardAnswersStore(storage: () => DeviceStore | null = deviceStorage) {
  const get = () => {
    try { return parseCardAnswers(JSON.parse(storage()?.getItem(START_CARDS_KEY) ?? "null")); }
    catch { return {}; }
  };
  return {
    get,
    /** Writes `answers` whole, never merged with what the device holds: answers a refused `forget` left behind (another
     *  church's) are replaced, not carried into this church's (issue 104). */
    save(answers: CardAnswers) {
      try { storage()?.setItem(START_CARDS_KEY, JSON.stringify(parseCardAnswers(answers))); }
      catch { /* best effort: this device may be unable to remember */ }
    },
    /** Removes the answers; if the device refuses, writes none over them, so the next start doesn't read them back. */
    forget() {
      try { storage()?.removeItem(START_CARDS_KEY); }
      catch {
        try { storage()?.setItem(START_CARDS_KEY, "{}"); } catch { /* best effort */ }
      }
    },
  };
}

export const startCardAnswers = cardAnswersStore();

export interface ServiceOffer { choices: ServiceChoice[]; beyond: number; zone: string | null; incomplete?: boolean }

/** The next plans that were read, soonest first as in the first service choice, excluding the services watched already. */
export function servicesToOffer(pick: ServicePick, mainTypeId: string, also: readonly AlsoWatched[], now = new Date().toISOString()): ServiceOffer {
  const seen = new Set([mainTypeId, ...also.map(s => s.serviceTypeId)]);
  const choices = pick.services
    .filter(s => s.next && !s.problem && !hasPassed(s.next, pick.time_zone, now) && !seen.has(s.id) && Boolean(seen.add(s.id)))
    .map(s => ({ serviceTypeId: s.id, name: s.name, plan: { id: s.next!.id, sort_date: s.next!.sort_date, times: s.next!.times } }))
    .sort((a, b) => comparePlanDates(a.plan, b.plan));
  const room = Math.max(0, MAX_WATCHED - 1 - also.length);
  return { choices: choices.slice(0, room), beyond: Math.max(0, choices.length - room), zone: pick.time_zone };
}

export const markKidsTeams = (rules: SundayRules, teams: readonly Team[]): SundayRules =>
  teams.reduce((next, team) => team.name === null ? next : markKidsTeam(next, team.id, team.name), rules);

export interface StartCards {
  answers: CardAnswers;
  services: ServiceOffer | "pending" | null;
  kids: readonly (Team & { label?: string })[];
  notices: NoticesState | "pending";
  answer: (card: StartCard, answer: CardDisposition) => void;
  forget: () => void;
}

type Applies = Record<StartCard, boolean | "pending">;
export function cardsApply(cards: StartCards): Applies {
  return {
    services: cards.services === "pending" ? "pending" : Boolean(cards.services?.choices.length || cards.services?.incomplete),
    kids: cards.kids.length > 0,
    // Unknown is not a permission decision; keep a skippable choice even if a read failed.
    notices: cards.notices === "pending" ? "pending" : cards.notices === "prompt" || cards.notices === "unknown",
    share: true,
  };
}

/** Wait for earlier facts; don't replace an applicable unanswered choice someone could be about to make. */
export function cardToShow(answers: CardAnswers, applies: Applies, current: StartCard | null): StartCard | null {
  const remaining = START_CARDS.slice(1 + START_CARDS.reduce((latest, card, index) => answers[card] ? index : latest, -1));
  if (current && remaining.includes(current) && applies[current] === true) return current;
  for (const card of remaining) {
    if (answers[card]) continue;
    if (applies[card] === "pending") return null;
    if (applies[card]) return card;
  }
  return null;
}

export const MAC_LINK_TEXT = "Ozzie for Mac: https://ozzie.church/download";
export const TEAMMATE_TEXT = "Take a look at Ozzie. It connects to your church management system, like Planning Center, and shows what needs a decision before each service: https://ozzie.church";

export const PHONE_CARDS = {
  servicesTitle: "Watch more services?",
  servicesBody: "Planning Center has more services with upcoming plans. Choose which ones to watch too.",
  servicesIncomplete: "Ozzie couldn't check every service for upcoming plans. You can look for more services on the Services page.",
  servicesWhere: "You can change which services Ozzie watches on the Services page.",
  servicesRoom: (n: number) => `There ${n === 1 ? "is 1 more service" : `are ${n} more services`} with upcoming plans. Ozzie can watch up to ${MAX_WATCHED} in all.`,
  servicesWatch: "Watch these too",
  servicesAdded: (n: number) => `Now watching ${n} more ${n === 1 ? "service" : "services"}.`,
  kidsTitle: "Check your kids teams?",
  kidsBody: `These teams look like they serve with kids. Should Ozzie check that each one has at least ${KIDS_DEFAULT_MIN} confirmed people at every service time?`,
  kidsWhere: "You can change the number or the teams in Church rules.",
  kidsYes: "Yes, check these",
  kidsMarked: (n: number) => `${n} kids ${n === 1 ? "team added" : "teams added"} to Church rules.`,
  noticesTitle: "Notices on this phone",
  noticesBody: (line: string) => `When something gets worse, Ozzie can show a notice on this phone, such as: “${line}” It never includes names or other details.`,
  noticesOn: "Notices are on.",
  noticesUnanswered: "The phone didn't finish asking. You can try again or choose Not now.",
  shareTitle: "Ozzie on your Mac and with your team",
  shareBody: "Open your phone's share sheet to send the Mac link to yourself or tell a teammate about Ozzie.",
  macLink: "Send me the Mac link",
  teammate: "Tell a teammate about Ozzie",
  notNow: "Not now",
  shareFailed: (kind: "link" | "message") => `Your phone's share sheet didn't open. You can copy the ${kind} instead.`,
  copyLink: "Copy link",
  copyMessage: "Copy message",
  copied: "Copied",
  copyFailed: "Couldn't copy the text. Select it and copy it yourself.",
  unnamed: "Your service",
} as const;

type ShareKind = "link" | "message";
type ShareEffects = { share?: ((text: string) => Promise<boolean>) | undefined; copy?: ((text: string) => Promise<boolean>) | undefined };
const shareText = (kind: ShareKind) => kind === "link" ? MAC_LINK_TEXT : TEAMMATE_TEXT;

type ShareResult = { failed: ShareKind | null; copied: "yes" | "failed" | null };
type NativeWork = "notices" | "share";
type ChoiceConfirmation = { card: "services" | "kids"; ids: readonly string[] };
type Progress = {
  unticked: Partial<Record<"services" | "kids", ReadonlySet<string>>>;
  working: NativeWork | null;
  status: string | null;
  confirmation: ChoiceConfirmation | null;
  noticeUnanswered: boolean;
  todayShare: ShareResult;
  moreShare: ShareResult;
};
const emptyShare = (): ShareResult => ({ failed: null, copied: null });

/** In-memory progress for one church generation, owned by App, not by a card which can disappear mid-action. */
class PhoneStartProgress {
  #active = true;
  #snapshot: Progress = {
    unticked: {}, working: null, status: null, confirmation: null, noticeUnanswered: false,
    todayShare: emptyShare(), moreShare: emptyShare(),
  };
  #listeners = new Set<() => void>();
  /** The last displayed card, retained even while Today is away or the answer is being checked. */
  lastCard: StartCard | null = null;
  /** The keyboard was sent to Today's heading for the card that went, and no card has been drawn since: kept beside
   *  `lastCard`, so neither a return to Ozzie nor a return to Today sends it there again (issue 104 review). */
  homed = false;
  view = () => this.#snapshot;
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };
  activate() { this.#active = true; }
  invalidate() { this.#active = false; }
  update(patch: Partial<Progress>): boolean {
    if (!this.#active) return false;
    this.#snapshot = { ...this.#snapshot, ...patch };
    for (const listen of this.#listeners) listen();
    return true;
  }
  /** A transition confirmation lasts only while all of the choices it describes still hold. */
  revalidateChoices(watched: ReadonlySet<string>, marked: ReadonlySet<string>) {
    const confirmation = this.#snapshot.confirmation;
    if (confirmation && confirmation.ids.some(id => !(confirmation.card === "services" ? watched : marked).has(id))) {
      this.update({ status: null, confirmation: null });
    }
  }
  /** Lock before asking native, not after the next render; both Today and More share this lock. */
  begin(working: NativeWork, patch: Partial<Progress>): boolean {
    if (this.#snapshot.working) return false;
    return this.update({ ...patch, working });
  }
}

/** Reset abandons pending results too: their callbacks still hold the invalidated older generation. */
export function usePhoneStartProgress() {
  const [progress, setProgress] = useState(() => new PhoneStartProgress());
  const current = useRef(progress);
  useEffect(() => {
    current.current.activate();
    return () => current.current.invalidate();
  }, []);
  const reset = useCallback(() => {
    current.current.invalidate();
    current.current = new PhoneStartProgress();
    setProgress(current.current);
  }, []);
  return { progress, reset };
}

/** Both surfaces hand the same fixed words to the device; each keeps its own fallback, but native has one lock. */
function useShare({ share = shareNote, copy = copyText }: ShareEffects, progress: PhoneStartProgress,
  surface: "todayShare" | "moreShare", onDone?: (result: "opened" | "copied") => void) {
  const announce = useAnnounce();
  const state = useSyncExternalStore(progress.subscribe, progress.view);
  const { failed, copied } = state[surface];
  const busy = state.working !== null;
  const open = async (kind: ShareKind) => {
    if (!progress.begin("share", { [surface]: emptyShare() })) return;
    let ok = false;
    try { ok = await share(shareText(kind)); } catch { /* same fallback */ }
    if (!progress.update({ working: null, [surface]: { failed: ok ? null : kind, copied: null } })) return;
    if (ok) onDone?.("opened");
  };
  const copyFailed = async () => {
    if (!failed || !progress.begin("share", {})) return;
    let ok = false;
    try { ok = await copy(shareText(failed)); } catch { /* say so below */ }
    if (!progress.update({ working: null, [surface]: { failed, copied: ok ? "yes" : "failed" } })) return;
    if (ok) {
      if (onDone) onDone("copied"); else announce(PHONE_CARDS.copied);
    }
  };
  const fallback = failed && <div className="share-failed stack-tight">
    <p role="alert" className="problem">{onThisPhone(PHONE_CARDS.shareFailed(failed))}</p>
    <p className="phone-card-share-text">{shareText(failed)}</p>
    <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { void copyFailed(); }}>
      {copied === "yes" ? PHONE_CARDS.copied : failed === "link" ? PHONE_CARDS.copyLink : PHONE_CARDS.copyMessage}
    </button>
    {copied === "failed" && <p role="alert" className="problem">{PHONE_CARDS.copyFailed}</p>}
  </div>;
  return { open, busy, fallback };
}

type NoticeEffects = { ask: () => Promise<NoticesState>; openSettings: () => void };
interface CardProps extends ShareEffects {
  cards: StartCards;
  noticeLine: string;
  home?: RefObject<HTMLHeadingElement | null>;
  ready?: boolean;
  /** Whether Ozzie is on screen. Off it, the card drawn isn't taken as the one shown (issue 104 review): the person comes
   *  back to the earliest card that applies, not one drawn while no one could see it. */
  onScreen?: boolean;
  progress: PhoneStartProgress;
  kidsMemory?: MomentsStore;
  onWatch: (choices: ServiceChoice[]) => void;
  onKids: (teams: Team[]) => void;
  notices: NoticeEffects;
}

/** On the Mac or before the first real answer (the caller decides when that is), nothing is drawn. */
export function PhoneStartCards(props: CardProps) {
  return onPhone() ? <StartCardSequence {...props} /> : null;
}

function StartCardSequence({ cards, noticeLine, home, ready = true, onScreen = true, progress, kidsMemory = moments, onWatch, onKids, notices, share, copy }: CardProps) {
  const id = useId();
  const head = useRef<HTMLHeadingElement>(null);
  const announce = useAnnounce();
  const state = useSyncExternalStore(progress.subscribe, progress.view);
  const drawn = useRef<StartCard | null>(null);
  const { status, noticeUnanswered, working } = state;
  const asking = working === "notices";
  const applies = cardsApply(cards);
  // Keep the permission card until native has settled the answer, including any overlapping foreground read.
  const card = !ready ? null : asking && !cards.answers.notices ? "notices" : cardToShow(cards.answers, applies, progress.lastCard);
  useEffect(() => {
    if (!ready) { drawn.current = null; return; }
    if (!onScreen) return;
    const previous = progress.lastCard;
    if (previous !== card || (card && drawn.current !== card)) {
      // Once to Today's heading when a card goes, not again each time Ozzie comes back on screen while the next card
      // waits for its facts (issue 104 review, round 3).
      if (previous && (card || !progress.homed)) (card ? head.current : home?.current)?.focus();
      progress.homed = !card && (progress.homed || Boolean(previous));
      // An earlier card may be waiting for facts: preserve focus intent until there is a next card.
      if (card || !START_CARDS.some(which => !cards.answers[which] && applies[which] === "pending")) progress.lastCard = card;
    }
    drawn.current = card;
  }, [card, ready, onScreen, home, progress]);
  const finish = (which: StartCard, answer: CardAnswer, said: string | null = null, confirmation: ChoiceConfirmation | null = null) => {
    if (!progress.update({ status: said, confirmation, ...(which === "notices" || which === "share" ? { noticeUnanswered: false } : {}) })) return;
    if (said) announce(said);
    cards.answer(which, answer);
  };
  const ask = async () => {
    if (!progress.begin("notices", { noticeUnanswered: false })) return;
    let answer: NoticesState = "unknown";
    try { answer = await notices.ask(); } catch { /* a question that couldn't finish */ }
    if (!progress.update({ working: null })) return;
    if (answer === "granted") finish("notices", "yes", PHONE_CARDS.noticesOn);
    else if (answer === "denied") finish("notices", "yes", noticesOff());
    else {
      progress.update({ noticeUnanswered: true });
      announce(onThisPhone(PHONE_CARDS.noticesUnanswered));
    }
  };
  // Selections belong to the church and card, even while no current answer can be shown. New rows start ticked.
  const serviceOffer = typeof cards.services === "object" ? cards.services : null;
  const serviceChoices = serviceOffer?.choices ?? [];
  const rows = card === "services" ? serviceChoices.map(c => ({
    id: c.serviceTypeId, label: `${c.name ?? PHONE_CARDS.unnamed} · ${c.plan ? planWhen(c.plan, serviceOffer?.zone ?? null) : ""}`,
  })) : card === "kids" ? cards.kids.map(t => ({ id: t.id, label: t.label ?? t.name ?? "" })) : [];
  const selection = card === "services" || card === "kids" ? card : null;
  const checked = (rowId: string) => !selection || !state.unticked[selection]?.has(rowId);
  const toggle = (rowId: string) => {
    if (!selection) return;
    const before = progress.view().unticked;
    const next = new Set(before[selection]);
    if (next.has(rowId)) next.delete(rowId); else next.add(rowId);
    progress.update({ unticked: { ...before, [selection]: next } });
  };
  const someTicked = rows.some(r => checked(r.id));
  const watch = () => {
    const choices = serviceChoices.filter(c => checked(c.serviceTypeId));
    if (!choices.length) return;
    onWatch(choices);
    finish("services", "yes", PHONE_CARDS.servicesAdded(choices.length), { card: "services", ids: choices.map(c => c.serviceTypeId) });
  };
  const mark = () => {
    const teams = cards.kids.filter(t => checked(t.id)).map(({ id, name }) => ({ id, name }));
    if (!teams.length) return;
    for (const t of cards.kids) if (!checked(t.id)) kidsMemory.answerKids(t.id);
    onKids(teams);
    finish("kids", "yes", PHONE_CARDS.kidsMarked(teams.length), { card: "kids", ids: teams.map(t => t.id) });
  };
  const sharing = useShare({ share, copy }, progress, "todayShare", result => finish("share", "yes", result === "copied" ? PHONE_CARDS.copied : null));
  const title = card === "services" ? PHONE_CARDS.servicesTitle : card === "kids" ? PHONE_CARDS.kidsTitle
    : card === "notices" ? onThisPhone(PHONE_CARDS.noticesTitle) : PHONE_CARDS.shareTitle;
  const body = card === "services" ? (serviceOffer?.incomplete ? PHONE_CARDS.servicesIncomplete : PHONE_CARDS.servicesBody) : card === "kids" ? PHONE_CARDS.kidsBody
    : card === "notices" ? onThisPhone(PHONE_CARDS.noticesBody(noticeLine)) : onThisPhone(PHONE_CARDS.shareBody);
  // The permission response is a transition to the last card, not a permanent Today status.
  // A foreground read can change the permission; never announce an unknown state as a denial.
  const noticesAnswered = ready && card === "share" && cards.answers.notices === "yes";
  const denied = noticesAnswered && cards.notices === "denied";
  const noticeStatus = noticesAnswered && cards.notices === "granted" ? PHONE_CARDS.noticesOn : null;
  const wasNoticeStatus = status === PHONE_CARDS.noticesOn || status === noticesOff();
  const shownStatus = wasNoticeStatus ? noticeStatus : status ?? noticeStatus;
  return <>
    {shownStatus && <p className="phone-card-status">{shownStatus}</p>}
    {denied && <div className="phone-card-status stack-tight">
      <p>{noticesOff()}</p>
      <button type="button" className="btn btn-secondary" onClick={notices.openSettings}>{OPEN_NOTICE_SETTINGS}</button>
    </div>}
    {card && <section className="phone-card" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`}>
      <h2 tabIndex={-1} id={`${id}-title`} ref={head}>{title}</h2>
      <p id={`${id}-body`}>{body}</p>
      {rows.length > 0 && <ul className="phone-card-choices">{rows.map((row, i) => <li key={row.id} className="phone-card-choice">
        <input type="checkbox" id={`${id}-${card}-${i}`} checked={checked(row.id)} onChange={() => toggle(row.id)} />
        <label htmlFor={`${id}-${card}-${i}`}>{row.label}</label>
      </li>)}</ul>}
      {card === "services" && !serviceOffer?.incomplete && <>
        {!!serviceOffer?.beyond && <p className="small">{PHONE_CARDS.servicesRoom(serviceOffer.beyond)}</p>}
        <p className="small">{PHONE_CARDS.servicesWhere}</p>
        <button className="btn btn-primary" type="button" disabled={!someTicked} onClick={watch}>{PHONE_CARDS.servicesWatch}</button>
      </>}
      {card === "kids" && <>
        <p className="small">{PHONE_CARDS.kidsWhere}</p>
        <button className="btn btn-primary" type="button" disabled={!someTicked} onClick={mark}>{PHONE_CARDS.kidsYes}</button>
      </>}
      {card === "notices" && <>
        <button className="btn btn-primary" type="button" disabled={working !== null} onClick={() => { void ask(); }}>{ASK_FOR_NOTICES}</button>
        {noticeUnanswered && <p className="problem">{onThisPhone(PHONE_CARDS.noticesUnanswered)}</p>}
      </>}
      {card === "share" && <>
        <button className="btn btn-primary" type="button" disabled={sharing.busy} onClick={() => { void sharing.open("link"); }}>{PHONE_CARDS.macLink}</button>
        <button className="btn btn-secondary" type="button" disabled={sharing.busy} onClick={() => { void sharing.open("message"); }}>{PHONE_CARDS.teammate}</button>
        {sharing.fallback}
      </>}
      <button className="btn btn-quiet" type="button" disabled={working !== null} onClick={() => finish(card, "not-now")}>{PHONE_CARDS.notNow}</button>
    </section>}
  </>;
}

/** In More these are actions, not pages, so no chevrons. */
type ShareRowsProps = ShareEffects & { progress: PhoneStartProgress };
export function PhoneShareRows(props: ShareRowsProps) {
  return onPhone() ? <ShareRows {...props} /> : null;
}

function ShareRows({ progress, ...props }: ShareRowsProps) {
  const sharing = useShare(props, progress, "moreShare");
  return <>
    <ul className="phone-list phone-share-rows">
      <li><button type="button" className="phone-list-row" disabled={sharing.busy} onClick={() => { void sharing.open("link"); }}>
        <span className="phone-list-icon"><Icon name="link" /></span><span className="phone-list-label">{PHONE_CARDS.macLink}</span>
      </button></li>
      <li><button type="button" className="phone-list-row" disabled={sharing.busy} onClick={() => { void sharing.open("message"); }}>
        <span className="phone-list-icon"><Icon name="user" /></span><span className="phone-list-label">{PHONE_CARDS.teammate}</span>
      </button></li>
    </ul>
    {sharing.fallback}
  </>;
}

/**
 * "Send me the Mac link" on its own, for a phone never set up whose church uses another system (phone-start.tsx
 * `PhoneOtherSystemsSheet`): the same words, share sheet and fallback as More's row, with progress of its own, as no
 * church is connected yet.
 */
export function PhoneMacLink(effects: ShareEffects) {
  const { progress } = usePhoneStartProgress();
  const sharing = useShare(effects, progress, "moreShare");
  return <>
    <button type="button" className="btn btn-primary phone-wide" disabled={sharing.busy} onClick={() => { void sharing.open("link"); }}>{PHONE_CARDS.macLink}</button>
    {sharing.fallback}
  </>;
}

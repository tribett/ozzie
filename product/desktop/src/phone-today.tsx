// Today on a phone (owner decision 2026-12-09, phone-native design 2): the page's question answered in one sentence, its
// counts as chips (items, never people), where the facts came from and when, then what needs the person and what is
// worth a look as rows, each opening its finding as a sheet (phone-sheet.tsx). Only the presentation is new: the count,
// the lines and their order are Today's own (today-groups.ts `decisionLines`, `sundayCountText`), the titles the
// Services page's (sunday-page.tsx `findingWords`). The Mac's Today is unchanged and never draws this.
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import type { DecidedItem } from "../../../core/src/sunday-decisions.js";
import type { SundayBrief } from "../../../core/src/sunday-brief.js";
import { countText, sundayCountText, type DecisionLine } from "./today-groups.js";
import { AskedNote, findingWords, phoneGap, phoneLimit, type AskedLine } from "./sunday-page.js";
import { DayName, dayName, pageRef } from "./day-phrases.js";
import type { DayWords } from "./day-words.js";
import type { SystemWords } from "./church-system.js";
import { Icon } from "./icons.js";
import { useAnnounce } from "./announce.js";

/** Proposed words, on the owner's wording read-through: the answer's first words while something needs the person. */
export const NOT_YET = "Not yet.";
/**
 * Proposed words, on the owner's wording read-through: under the church's name while a phone's first answer is on Today
 * (getting started on a phone, 8; phone-start.tsx). It opens the "Disconnect {church}?" sheet.
 */
export const NOT_YOUR_CHURCH = "Not your church?";
/** The phone's two lists on Today (owner decision 2026-12-09, design 2). */
export const NEEDS_YOU = "Needs you";
export const WORTH_A_LOOK = "Worth a look";
/** The chip for Worth a look's count: items, never people. */
export const looksChip = (n: number) => `${n} worth a look`;
/** A row's button, said after the row's own words (which it is described by). */
export const OPEN_ROW = "Open";
/** The answer sentence's element, which describes the buttons that set its report aside (today-page.tsx). */
export const PHONE_ANSWER_TEXT = "phone-answer-text";

// "Skip it" (owner decision 2026-12-09, issue 76): proposed words, on the owner's wording read-through.
/** The line under Needs you and Worth a look while anything is skipped, and its chip: items, never people. */
export const SKIPPED = "Skipped";
export const skippedChip = (n: number) => `${n} skipped`;
/**
 * The line shows its items' titles, each with Undo, always in view (owner decision 2026-12-09, "always visible, with
 * Undo"): up to this many; above it, the first ones and "See all N skipped", which shows the rest (review of 0506a826, L5).
 */
export const SKIPPED_SHOWN = 3;
export const seeAll = (n: number) => `See all ${n} skipped`;
/** A skipped item's button, said before its title (which it is described by): never a name in its words (M1a). */
export const UNDO = "Undo";
/** Said when the person skips one (for a screen reader), and in its sheet while it is skipped. */
export const SKIPPED_SAID = "Skipped. It comes back by itself if anything about it changes.";
/** Said when one comes back by Undo: the list it is back in. */
export const backIn = (tone: "decision" | "look") => `Back in ${tone === "decision" ? NEEDS_YOU : WORTH_A_LOOK}.`;

/** How many of the open findings are skipped on this phone, by tone. */
export interface SkippedCount { decisions: number; looks: number }
const NONE_SKIPPED: SkippedCount = { decisions: 0, looks: 0 };
const things = (n: number) => `${n} ${n === 1 ? "thing" : "things"}`;
/** Which of `total` were skipped: "it for now", "both for now", "all 3 for now", or "1 of them". */
const ofThem = (n: number, total: number) => n < total ? `${n} of them` : total === 1 ? "it for now" : total === 2 ? "both for now" : `all ${total} for now`;
export interface AnswerMore {
  /** What is skipped on this phone, by kind (left out of `decisions` and `looks`). */
  skipped?: SkippedCount;
  /** The things worth a look not skipped, as Today counts them. */
  looks?: number;
  /** What the check can't vouch for (`phoneLimit`). */
  limit?: string | null;
  /** `limit` names gaps that stand from check to check (sunday-page.tsx `phoneGap`), rather than being a general warning. */
  named?: boolean;
}
/**
 * What the check can't vouch for, in the same words as the phone's Services page lede (sunday-page.tsx `phoneLimit`).
 * Named gaps (`named`) follow the answer on both Today and the lede. Otherwise the lede says them first, and the answer
 * says them after its count, or general words in its place (`answerText`).
 */
export { phoneLimit };
/**
 * The answer with nothing known to decide while gaps that stand are named (owner decision 2026-12-09, "Answer, then the
 * gap"): what was read is answered, never all of it. As the Services page says it of a check not fully read.
 */
export const NOTHING_READ = "Nothing in what was read needs a decision.";
/**
 * The one answer to the page's question (words.question, "Are your services covered?"). Never "covered": what is said is
 * only what the count says, in Today's own words ("Sunday has 2 things to decide.", "Nothing on Sunday needs a decision.").
 * `decisions` leaves out what is skipped. While anything is skipped the answer says how many there are, skipped ones
 * included, then which kind were skipped, so it is true in every mix (review of 0506a826, L2), and never "Nothing": with a
 * decision skipped it is still "Not yet." ("Not yet. Sunday has 3 things to decide. You skipped 1 of them, and also 2
 * things worth a look."; with only Worth a look skipped and nothing to decide, "Sunday has 3 things worth a look. You
 * skipped 1 of them."). Skipped Worth a look are counted as things, "1 thing worth a look" (round 2 of the review, L).
 * `limit` is said after the count, or alone in its place: a check out of date or not fully read never says nothing needs
 * a decision (MASTER-SPEC §2). Gaps that stand from check to check (`named`) are said after the answer, which with nothing
 * counted is that nothing in what was read needs a decision ("Nothing in what was read needs a decision. Ozzie couldn't
 * check 1 person's repeating blockouts."; owner decision 2026-12-09, not the gap alone, nor a plain answer with the gap
 * below it).
 */
export function answerText(decisions: number, words: DayWords, many: boolean, { skipped = NONE_SKIPPED, looks = 0, limit = null, named = false }: AnswerMore = {}): string {
  const has = many ? "Your services have" : `${DayName(words)} has`;
  const decide = decisions + skipped.decisions, look = WORTH_A_LOOK.toLowerCase();
  const skippedLooks = skipped.looks > 0 ? `${things(skipped.looks)} ${look}` : "";
  const count = decide > 0 ? `${NOT_YET} ${has} ${sundayCountText(decide)}.${skipped.decisions > 0
    ? ` You skipped ${ofThem(skipped.decisions, decide)}${skippedLooks ? `, and also ${skippedLooks}` : ""}.` : skippedLooks ? ` You skipped ${skippedLooks}.` : ""}`
    : skipped.looks > 0 ? `${has} ${things(looks + skipped.looks)} ${look}. You skipped ${ofThem(skipped.looks, looks + skipped.looks)}.` : null;
  if (limit) return count ? `${count} ${limit}` : named ? `${NOTHING_READ} ${limit}` : limit;
  return count ?? (many ? "Nothing in your services needs a decision." : `Nothing on ${dayName(words)} needs a decision.`);
}

/** The answer card's words: its one sentence, its chips (items, never people) and how it is marked. */
export interface CardWords { text: string; mark: "attn" | "look" | null; chips: readonly { tone: "attn" | "look" | "skipped"; text: string }[] }
/**
 * The answer card's words for a check, as Today's answer says them; the welcome's example card (phone-start.tsx) says
 * the fictional example's with this too, so the card a new phone sees first is the one Today shows. `decisions` is
 * Today's count, `needs` and `worth` what is left of it and of Worth a look once skipped items are counted apart.
 */
export function cardWords({ brief, words, many, decisions, needs, worth, skipped = NONE_SKIPPED, unread = null }: {
  brief: SundayBrief; words: DayWords; many: boolean; decisions: number; needs: number; worth: number; skipped?: SkippedCount;
  /** With part of what is counted not read (another service, or rooms and follow-ups), a Mac's words for it: never "nothing needs a decision". */
  unread?: string | null;
}): CardWords {
  // A check out of date or not fully read says so in the answer; with nothing known to decide, the answer is marked as
  // Worth a look is, never as the calm of nothing needing a decision: gaps that stand, named, too.
  const own = phoneGap(brief, words);
  const gap = unread && (!own || own.named) ? { text: unread, named: false } : own;
  const limit = gap?.text ?? null;
  const aside = skipped.decisions + skipped.looks;
  return {
    text: answerText(needs, words, many, { skipped, looks: worth, limit, named: gap?.named ?? false }),
    mark: decisions > 0 ? "attn" : limit ? "look" : null,
    chips: [
      ...(needs > 0 ? [{ tone: "attn" as const, text: sundayCountText(needs) }] : []),
      ...(worth > 0 ? [{ tone: "look" as const, text: looksChip(worth) }] : []),
      ...(aside > 0 ? [{ tone: "skipped" as const, text: skippedChip(aside) }] : []),
    ],
  };
}
/** The answer card: the page's question, its one sentence and its chips; what follows them (where the facts came from) is `children`. */
export function AnswerCard({ questionId, textId, question, card, className = "", lead = null, children }: {
  questionId: string; textId: string; question: string; card: CardWords; className?: string;
  /** Said before the question (the welcome's "Example church, not real."), so a screen reader hears it first. */
  lead?: ReactNode;
  children?: ReactNode;
}) {
  return <section className={`phone-answer${card.mark ? ` is-${card.mark}` : ""}${className ? ` ${className}` : ""}`} aria-labelledby={questionId}>
    {lead}
    <p id={questionId} className="phone-answer-q"><span className="phone-answer-ring" aria-hidden="true" />{question}</p>
    <p id={textId} className="phone-answer-text">{card.text}</p>
    {card.chips.length > 0 && <ul className="phone-chips">{card.chips.map(c => <li key={c.tone} className={`phone-chip is-${c.tone}`}>{c.text}</li>)}</ul>}
    {children}
  </section>;
}

/**
 * A decision line as a row: its first sentence the title, the rest under it ("Sound: 1 more person needed, Sun 9:30 AM." /
 * "1 on the team is clear for that time."). The words are the line's own, split, never changed.
 */
export function rowWords(text: string): { title: string; meta: string | null } {
  const at = text.search(/\.\s+\S/u);
  return at < 0 ? { title: text, meta: null } : { title: text.slice(0, at + 1), meta: text.slice(at + 1).trim() };
}

type Names = Readonly<Record<string, string>>;
/**
 * "Skip it" on this phone (App.tsx keeps them: phone-skips.ts): the keys of Today's findings skipped while their facts
 * are as they were, and Undo, which brings one back at once. Only keys and a function: never what was kept, nor how.
 */
export interface PhoneSkips {
  keys: ReadonlySet<string>;
  undo: (key: string) => void;
  /** Counts each "Skip it": the keyboard goes to the Skipped line's heading once the sheet closes over it. */
  landed: number;
  /** Counts each close of a finding's sheet by ×, Back, the dimmed page or a save that hides it. When what had the keyboard
   * before the sheet opened is gone, it goes to the row as Today draws it now (even a replacement row, or one still
   * skipped), else the Skipped heading, else the page's title. */
  back?: { key: string; n: number } | null;
}
type Tone = "decision" | "look";
export interface PhoneAnswerProps {
  brief: SundayBrief;
  /** The brief with the person's decisions applied (Today's `decided`). */
  items: readonly DecidedItem[];
  /** Every decision line, in the Sunday page's order (decisionLines with no limit). */
  lines: readonly DecisionLine[];
  /** The things to decide, and the things worth a look, as Today counts them (every service watched). */
  decisions: number; looks: number;
  names: Names; words: DayWords; w: SystemWords; zone: string | null;
  /** More than one service watched: the answer names them all, never one day. */
  many: boolean;
  /** What is said when part of what is counted wasn't read (`cardWords`). */
  unread?: string | null;
  /** Where the facts came from and when (a saved check says so: today-page.tsx `savedLine`). */
  source: string;
  /** Opens a row: its finding as a sheet, or the Services page at its card when it has no finding of its own (rooms, follow-ups). */
  onRow: (key: string) => void;
  onServices: () => void;
  /** "Looks good — I'll send it" marks, with Undo, as Today's Sunday card shows them. */
  asked: readonly AskedLine[];
  /** What Keeping watch reported about this Sunday, which the Mac's Sunday card carries (today-page.tsx), under the answer. */
  report?: ReactNode;
  /** What is skipped on this phone; null, or nothing skipped: Today as before. */
  skips?: PhoneSkips | null;
  /** Today's heading, where the keyboard goes when nothing nearer is left to take it. */
  title?: RefObject<HTMLHeadingElement | null>;
  afterAnswer?: ReactNode;
}

export function PhoneAnswer({ brief, items, lines, decisions, looks, names, words, w, zone, many, unread = null, source, onRow, onServices, asked, report = null, skips = null, title, afterAnswer }: PhoneAnswerProps) {
  const id = useId();
  const announce = useAnnounce();
  const skipped = (key: string) => skips?.keys.has(key) ?? false;
  const openLooks = items.filter(i => i.state !== "resolved" && i.finding.tone === "look");
  const lookItems = openLooks.filter(i => !skipped(i.finding.key));
  const unlisted = Math.max(0, looks - openLooks.length);
  // What is skipped leaves Needs you and Worth a look for the Skipped line, decisions first, each in its list's order. The
  // answer and the chips count it apart, so nothing skipped is counted as settled, nor kept out of sight without a word.
  const needLines = lines.filter(l => !skipped(l.key));
  const aside = [
    ...lines.filter(l => skipped(l.key)).map(l => ({ key: l.key, title: rowWords(l.text).title, tone: "decision" as Tone })),
    ...openLooks.filter(i => skipped(i.finding.key)).map(i => ({ key: i.finding.key, tone: "look" as Tone,
      title: findingWords(i.finding, names, words, w, zone, brief.completed_at).title })),
  ];
  const count: SkippedCount = { decisions: aside.filter(a => a.tone === "decision").length, looks: aside.filter(a => a.tone === "look").length };
  const needs = Math.max(0, decisions - count.decisions), worth = Math.max(0, looks - count.looks);
  const card = cardWords({ brief, words, many, decisions, needs, worth, skipped: count, unread });
  // Every skipped item shown, after "See all N skipped"; the first SKIPPED_SHOWN again once no more than that are skipped.
  const [unfolded, setUnfolded] = useState(false);
  useEffect(() => { if (aside.length <= SKIPPED_SHOWN) setUnfolded(false); }, [aside.length]);
  const shownAside = unfolded ? aside : aside.slice(0, SKIPPED_SHOWN);
  // Where the keyboard goes after "Skip it" (the sheet closed over a row that moved) and after Undo (its row moved back):
  // the heading of the list the item is now in; after "See all N skipped", the first row it showed.
  const heads = useRef<Partial<Record<Tone | "skipped", HTMLHeadingElement | null>>>({});
  const firstMore = useRef<HTMLButtonElement | null>(null);
  const [focus, setFocus] = useState<Tone | "skipped" | "more" | null>(null);
  const landed = useRef(skips?.landed ?? 0);
  useEffect(() => {
    if (!skips || skips.landed === landed.current) return;
    landed.current = skips.landed;
    setFocus("skipped");
  }, [skips?.landed]);
  useEffect(() => { if (focus) { (focus === "more" ? firstMore.current : heads.current[focus])?.focus(); setFocus(null); } }, [focus]);
  const undo = (key: string, tone: Tone) => { skips?.undo(key); announce(backIn(tone)); setFocus(tone); };
  const heading = (to: Tone | "skipped") => (h: HTMLHeadingElement | null) => { heads.current[to] = h; };
  const opens = useRef(new Map<string, HTMLButtonElement>());
  const opener = (key: string, n: string) => (b: HTMLButtonElement | null) => {
    if (b) opens.current.set(key, b); else opens.current.delete(key);
    if (n === `s${SKIPPED_SHOWN}`) firstMore.current = b;
  };
  const back = useRef(skips?.back?.n ?? 0);
  // The row button a sheet was last opened from, to tell after it closes whether that row is still the one Today shows.
  const tapped = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const b = skips?.back;
    if (!b || b.n === back.current) return;
    back.current = b.n;
    // The sheet has already given the keyboard back to what had it when it opened, and nothing more is done while that
    // is still on the page, or while the row it was opened from is still the one shown: a second move would scroll the
    // page. On an iPhone a tap takes the keyboard from everything without giving it to the row, so the page itself has
    // it. Only when the row was hidden or drawn again is it found here by its key.
    const had = document.activeElement, row = opens.current.get(b.key);
    if (had && had !== document.body && document.body.contains(had)) return;
    if (row && row === tapped.current) return;
    (row ?? (skipped(b.key) ? heads.current.skipped : null) ?? title?.current)?.focus();
  }, [skips?.back?.n]);
  // A row's words are beside its button, never in it: a finding's title can name someone, and no name may be in a
  // button's words while a field is on the page (Today's "Include names"), which Android's Autofill reads (privacy review
  // of the phone apps, M1a; test/field-words.ts). The button is the whole row (phone-shell.css) and is described by them.
  const row = (key: string, n: string, title: string, meta: string | null, tone: "attn" | "look" | "skipped", open: () => void, before: ReactNode = null) => <li key={key} className={`phone-row is-${tone}`}>
    <span className="phone-row-mark" aria-hidden="true" />
    <span className="phone-row-text"><span id={`${id}-${n}`} className="phone-row-title">{title}</span>
      {meta && <span id={`${id}-${n}-m`} className="phone-row-meta">{meta}</span>}</span>
    {before}
    <button type="button" className="phone-row-open" ref={opener(key, n)} aria-describedby={meta ? `${id}-${n} ${id}-${n}-m` : `${id}-${n}`} onClick={() => { tapped.current = opens.current.get(key) ?? null; open(); }}>
      <span className="sr-only">{OPEN_ROW}</span><Icon name="chev" /></button>
  </li>;
  return <>
    <AnswerCard questionId="phone-answer-q" textId={PHONE_ANSWER_TEXT} question={words.question} card={card}>
      <p className="phone-answer-src">{source}</p>
      {report}
    </AnswerCard>
    {afterAnswer}
    {needLines.length > 0 && <section className="phone-group" aria-labelledby="phone-needs-you">
      <h2 id="phone-needs-you" className="phone-group-h" tabIndex={-1} ref={heading("decision")}>{NEEDS_YOU}<span className="phone-badge is-attn"><span aria-hidden="true">{needs}</span>
        <span className="sr-only">, {countText(needs)}</span></span></h2>
      <ul className="phone-rows">{needLines.map((l, i) => { const r = rowWords(l.text); return row(l.key, `n${i}`, r.title, r.meta, "attn", () => onRow(l.key)); })}</ul>
      {asked.length > 0 && <div className="stack-tight phone-asked">{asked.map(l => <AskedNote key={l.key + l.person_id} line={l} />)}</div>}
    </section>}
    {needLines.length === 0 && asked.length > 0 && <div className="stack-tight phone-asked">{asked.map(l => <AskedNote key={l.key + l.person_id} line={l} />)}</div>}
    {worth > 0 && <section className="phone-group" aria-labelledby="phone-worth-a-look">
      <h2 id="phone-worth-a-look" className="phone-group-h" tabIndex={-1} ref={heading("look")}>{WORTH_A_LOOK}<span className="phone-badge is-look"><span aria-hidden="true">{worth}</span>
        <span className="sr-only">, {countText(worth)}</span></span></h2>
      <ul className="phone-rows">
        {lookItems.map((i, n) => { const f = findingWords(i.finding, names, words, w, zone, brief.completed_at); return row(i.finding.key, `l${n}`, f.title, f.body, "look", () => onRow(i.finding.key)); })}
        {/* Another service's: counted here, listed on its own part of the Services page (Today's own sentence). */}
        {unlisted > 0 && row("also", "also", `Also ${unlisted === 1 ? "1 thing" : `${unlisted} things`} worth a look on ${pageRef()}.`, null, "look", onServices)}
      </ul>
    </section>}
    {/* The Skipped line, there whenever anything is skipped: its count and its items' titles, each opening its sheet, with
        Undo said before the title, which describes it (never a name in a button's words, M1a). Up to SKIPPED_SHOWN are in
        view; above that, the first ones and "See all N skipped" under them, which shows the rest. */}
    {aside.length > 0 && <section className="phone-group phone-skipped" aria-labelledby="phone-skipped">
      <h2 id="phone-skipped" className="phone-group-h" tabIndex={-1} ref={heading("skipped")}>{SKIPPED}<span className="phone-badge is-skipped"><span aria-hidden="true">{aside.length}</span>
        <span className="sr-only">, {countText(aside.length)}</span></span></h2>
      <ul id={`${id}-skipped`} className="phone-rows">
        {shownAside.map((a, n) => row(a.key, `s${n}`, a.title, null, "skipped", () => onRow(a.key),
          <button type="button" className="btn btn-secondary btn-sm phone-row-undo" aria-describedby={`${id}-s${n}`} onClick={() => undo(a.key, a.tone)}>{UNDO}</button>))}
      </ul>
      {shownAside.length < aside.length && <button type="button" className="btn btn-quiet btn-sm phone-skipped-more" aria-controls={`${id}-skipped`}
        onClick={() => { setUnfolded(true); setFocus("more"); }}>{seeAll(aside.length)}</button>}
    </section>}
  </>;
}

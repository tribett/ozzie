// A finding as a sheet on a phone (owner decision 2026-12-09, phone-native design 3 and 4): opened from a row on Today,
// it says what Ozzie found, why (with where the facts came from, when they were read and the Church rule behind it), and
// offers "Draft a note", "Skip it" and "This isn't right". "Draft a note" turns the sheet into the note: the people a note
// can go to, in the Services page's order and words, and the note itself (sunday-page.tsx's Draft, LeaderNote and
// ReminderNote, whose "Looks good — I'll send it" hands it to the phone's share sheet: phone-share.ts). Nothing here
// decides for the person or sends anything. Android's Back and Escape close the note first, then the sheet.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { DecidedItem } from "../../../core/src/sunday-decisions.js";
import { applyFeedback, briefTarget, canCorrect, type StopEntry } from "../../../core/src/finding-feedback.js";
import { canEscalate } from "../../../core/src/escalation-draft.js";
import { canRemind } from "../../../core/src/reminder-draft.js";
import { FindingFeedback, type CorrectionDraft, type FeedbackControls } from "./finding-feedback.js";
import {
  alphabetical, checkedText, Draft, findingWords, LeaderNote, listedPeople, markFor, PEOPLE_ORDER, personName, ReminderNote, useDraftCopy, whereText, type AskedSlot, type KeptNote, type KeptWords, type PeopleAccess,
} from "./sunday-page.js";
import { useSystemWords } from "./church-system.js";
import { useDay } from "./day-words.js";
import { useBackCloses } from "./back-button.js";
import { SHADE, useModal } from "./modal.js";
import { Icon } from "./icons.js";
import { backIn, NEEDS_YOU, SKIPPED_SAID, UNDO, WORTH_A_LOOK } from "./phone-today.js";
import { useAnnounce, useUnsay } from "./announce.js";

/**
 * The sheet's buttons (owner decision 2026-12-09, design 3). "Skip it" skips the finding on this phone until anything about
 * it changes, and closes the sheet (owner decision 2026-12-09, issue 76: App.tsx, phone-skips.ts); nothing is sent.
 */
export const DRAFT_A_NOTE = "Draft a note";
export const SKIP_IT = "Skip it";
export const NOT_RIGHT = "This isn't right";
/** A person's button in the note's To list, said before their name (which it is described by). */
export const CHOOSE = "Choose";
/** Said in a sheet kept open for the person's own words once Today no longer has its finding: taken care of, or its check is out of date (issue 147). */
export const NO_LONGER_LISTED = "Today no longer lists this. It may already be taken care of, or the check may be out of date. What you wrote stays here until you close this.";
export const STOPPED = "You asked Ozzie to stop flagging this, so Today no longer lists it. What you wrote stays here until you close this.";
export const FINDING_CHANGED = "This has changed since you started writing. What you wrote stays here until you close this. Today shows how it is now.";
/** The sheet's section on why, as every card's button says it. */
export const WHY_FLAGGED = "Why I flagged this";
/** A why line that is the church's own rule (core sunday-brief.ts, kids-rules.ts): shown as the sheet's "Church rule". */
const RULE_LINE = /^Your Church rules (?:ask|say)\b/u;

/**
 * The frame every phone sheet shares: a grabber, the page dimmed behind it (a tap there closes it), the page inert while
 * it is open (modal.ts), the keyboard on `first` as it opens, and Android's Back and Escape closing it.
 */
export function Sheet({ labelledBy, first, onClose, onEscape = onClose, writing = false, children }: {
  labelledBy: string; first: RefObject<HTMLElement | null>; onClose: () => void;
  /** Escape: the sheet's own step back (a note goes back to its finding), else closing it. */
  onEscape?: () => void;
  /** Words of the person's own that closing would lose: a stray tap beside the sheet does nothing then. */
  writing?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  useModal(dialog, first);
  useBackCloses(true, onClose);
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); escape.current(); } };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  // The shade stays out of the inert page (modal.ts `SHADE`), or a tap on it would do nothing. A mouse dragged into
  // or out of the sheet clicks the layer, and closes nothing; a finger's tap may end just inside the sheet and still be
  // the shade's, so `writing` is what keeps a person's words.
  return <div className="phone-sheet-layer">
    <div className="phone-sheet-shade" aria-hidden="true" {...{ [SHADE]: "" }} onClick={writing ? undefined : onClose} />
    <div ref={dialog} className="phone-sheet" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      <div className="phone-grabber" aria-hidden="true" />
      {children}
    </div>
  </div>;
}

type Names = Readonly<Record<string, string>>;
/** Someone a note can go to: a person on the role's team, the team's leader, or the person a reminder is for. */
interface Recipient { key: string; kind: "person" | "leader" | "reminder"; id: string; name: string; label: string | null }
/**
 * Who a finding's note can go to, as its card on the Services page offers them: the team's people a note can be drafted
 * to, in that list's order (sunday-page.tsx `listedPeople`: grouped by what Ozzie found, alphabetical in each group, never
 * ranked), then the team's leaders, alphabetically; or the one person a reminder is for.
 */
export function recipientsFor(item: Pick<DecidedItem, "finding">, names: Names): Recipient[] {
  const f = item.finding;
  const people: Recipient[] = f.kind === "needs-people"
    ? listedPeople(f, names).filter(x => x.canDraft).map(x => ({ key: `person:${x.person.person_id}`, kind: "person", id: x.person.person_id, name: personName(names, x.person.person_id), label: x.label }))
    : [];
  const leaders: Recipient[] = (f.kind === "needs-people" || f.kind === "lead-missing") && canEscalate(f)
    ? alphabetical(f.leaders ?? [], names).map(id => ({ key: `leader:${id}`, kind: "leader", id, name: personName(names, id), label: "Team leader in Planning Center" }))
    : [];
  const reminder: Recipient[] = canRemind(f) && f.person_id ? [{ key: `reminder:${f.person_id}`, kind: "reminder", id: f.person_id, name: personName(names, f.person_id), label: null }] : [];
  return [...people, ...leaders, ...reminder];
}

/** Only the words already here can be taken away. The sheet announces the warning once above. */
function SavedWords({ name, body }: { name: string; body: string }) {
  const { copyButton } = useDraftCopy(body, true);
  return <div className="draft">
    <p className="small draft-to">To {name}</p>
    <textarea className="draft-edit" aria-label={DRAFT_A_NOTE} value={body} readOnly rows={9} />
    {copyButton}
  </div>;
}

export interface FindingSheetProps {
  item: DecidedItem; names: Names;
  /** The check's own time, for a finding that has none of its own. */
  checkedAt: string | null;
  /** The church's time zone (the card's ChurchZone), for the role's time. */
  zone: string | null;
  /** The service the finding is on, for "This isn't right" (sunday-page.tsx's Occurrence). */
  occurrence: { id: string; label: string | null };
  /** The plan's date, for a note about a role with no time of its own. */
  sunday: string | null;
  /** The role's team list wasn't read (core sunday-brief.ts teamUnlisted). */
  unlisted?: boolean;
  sender: string; canReword: boolean; people: PeopleAccess | null; asked: AskedSlot | null;
  feedback: FeedbackControls | null;
  /** "Got it…" with Undo, after "This isn't right" is saved: said in the sheet while it is open. */
  notice?: ReactNode;
  /**
   * "Skip it" (App.tsx keeps the skips: phone-skips.ts): whether this finding is skipped now, skipping it (App closes the
   * sheet), and Undo. Null where no church is known to keep a skip for: no "Skip it" is offered then.
   */
  skip?: { skipped: boolean; onSkip: () => void; onUndo: () => void } | null;
  /** Today no longer has this finding. If its facts changed, the old correction must never hide the new finding. */
  gone?: false | "gone" | "changed" | StopEntry;
  /** Told whenever the sheet starts or stops holding words of the person's own. */
  onWriting?: ((writing: boolean) => void) | undefined;
  onClose: () => void;
}

export function FindingSheet({ item, names, checkedAt, zone, occurrence, sunday, unlisted = false, sender, canReword, people, asked, feedback, notice = null, skip = null, gone = false, onWriting, onClose: close }: FindingSheetProps) {
  const onClose = () => close();
  const id = useId();
  const d = useDay(), w = useSystemWords();
  const announce = useAnnounce();
  const finding = item.finding;
  // After Undo the sheet stays on the finding, and the keyboard goes to "Skip it", where Undo was.
  const skipButton = useRef<HTMLButtonElement>(null);
  const [undone, setUndone] = useState(0);
  useEffect(() => { if (undone) skipButton.current?.focus(); }, [undone]);
  const [stage, setStage] = useState<"finding" | "note" | "correct">("finding");
  const [correction, setCorrection] = useState<CorrectionDraft | null>(null);
  const recipients = recipientsFor(item, names);
  const [to, setTo] = useState<string | null>(recipients.length === 1 ? recipients[0]!.key : null);
  const title = useRef<HTMLHeadingElement>(null);
  // Back (and Escape) goes from the note, or the correction, to the finding first; then closes the sheet.
  useBackCloses(stage !== "finding", () => setStage("finding"));
  useEffect(() => { title.current?.focus(); }, [stage]);
  const decision = finding.tone === "decision";
  const { title: heading, body } = findingWords(finding, names, d, w, zone, checkedAt, unlisted);
  const where = whereText(finding, d, zone);
  const rule = finding.why.find(l => RULE_LINE.test(l)) ?? null;
  const why = finding.why.filter(l => l !== rule);
  const at = finding.checked_at ?? checkedAt;
  const target = briefTarget(finding, occurrence.id, occurrence.label);
  const chosen = recipients.find(r => r.key === to) ?? null;
  // Each person's note as the person left it: going back to the finding, or choosing someone else, keeps the wording.
  const [notes, setNotes] = useState<Readonly<Record<string, KeptNote>>>({});
  const kept = (key: string): KeptWords => ({ note: notes[key], keep: n => setNotes(m => {
    const was = m[key];
    return was && was.body === n.body && was.edited === n.edited && was.version === n.version ? m : { ...m, [key]: n };
  }) });
  const back = () => setStage("finding");
  const head = (words: string) => <div className="phone-sheet-head">
    {stage === "finding"
      ? <span className={`phone-tag ${decision ? "is-attn" : "is-look"}`}>{decision ? NEEDS_YOU : WORTH_A_LOOK}</span>
      : <button type="button" className="phone-sheet-back" onClick={back}><Icon name="chev" /><span>{words}</span></button>}
    <span className="spacer" />
    <button type="button" className="phone-sheet-x" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
  </div>;
  const note = chosen && (chosen.kind === "person"
    ? <Draft key={chosen.key} finding={finding} person={chosen.id} names={names} sender={sender} sunday={sunday} canReword={canReword} onClose={back} people={people}
      mark={markFor(asked, finding, chosen.id)} kept={kept(chosen.key)} />
    : chosen.kind === "leader"
    ? <LeaderNote key={chosen.key} finding={finding} leader={chosen.id} unlisted={unlisted} names={names} sender={sender} sunday={sunday} onClose={back} people={people} mark={markFor(asked, finding, chosen.id)} kept={kept(chosen.key)} />
    : <ReminderNote key={chosen.key} finding={finding} names={names} sender={sender} sunday={sunday} onClose={back} people={people} mark={markFor(asked, finding, chosen.id)} kept={kept(chosen.key)} />);
  // The page keeps its last notice across sheets. Only this sheet's own save can offer Undo here.
  const [saved, setSaved] = useState<StopEntry | "notice">();
  const stop = typeof gone === "object" && gone === saved ? gone : null;
  const confirmation = !gone && saved === "notice" && notice;
  const undoRef = useCallback((button: HTMLButtonElement | null) => {
    if (button) return () => { if (document.activeElement === button) title.current?.focus(); };
  }, []);
  const warning = !gone ? null : gone === "changed" ? FINDING_CHANGED : stop ? STOPPED : NO_LONGER_LISTED;
  const unsay = useUnsay();
  const drafts = warning && recipients.map(r => {
    const draft = notes[r.key];
    return draft && (draft.edited || r === chosen) && <SavedWords key={r.key} name={r.name} body={draft.body} />;
  });
  const edited = Object.values(notes).some(n => n.edited);
  const writing = stage !== "finding" || correction !== null || edited;
  useLayoutEffect(() => { onWriting?.(writing); }, [writing, gone]);
  useEffect(() => {
    if (!warning) return;
    if (warning === STOPPED) title.current?.focus();
    announce(warning);
    return () => unsay(warning);
  }, [warning, announce, unsay]);
  const over = stop && feedback?.undoStop
    ? <p className="phone-sheet-skipped"><span>{STOPPED}</span>
      <button type="button" ref={undoRef} className="btn btn-secondary btn-sm" onClick={() => {
        feedback.undoStop?.(stop);
        title.current?.focus();
      }}>{UNDO}</button></p>
    : warning && <div className="panel-info"><Icon name="info" small /><p>{warning}</p></div>;
  return <Sheet labelledBy={`${id}-title`} first={title} onClose={onClose} onEscape={stage === "finding" ? onClose : back} writing={writing}>
    {stage === "finding" && <>
      {head("")}
      <h2 id={`${id}-title`} className="phone-sheet-title" tabIndex={-1} ref={title}>{heading}</h2>
      {over}
      {drafts}
      {where && <p className="phone-sheet-meta">{where}</p>}
      {body && <p className="phone-sheet-body">{body}</p>}
      <h3 className="phone-sheet-h">{WHY_FLAGGED}</h3>
      {why.length > 0 && <ul className="phone-why">{why.map(l => <li key={l}>{l}</li>)}</ul>}
      <dl className="phone-facts">
        <div><dt><Icon name="table" />Source</dt><dd>{finding.source ?? w.name}</dd></div>
        {at && <div><dt><Icon name="clock" />Checked</dt><dd>{checkedText(at)}</dd></div>}
        {rule && <div><dt><Icon name="rules" />Church rule</dt><dd>{rule}</dd></div>}
      </dl>
      {confirmation}
      {/* Opened from the Skipped line: said so, with Undo, which brings it back at once (its title labels the sheet). */}
      {skip?.skipped && <p className="phone-sheet-skipped"><span>{SKIPPED_SAID}</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { skip.onUndo(); announce(backIn(decision ? "decision" : "look")); setUndone(n => n + 1); }}>{UNDO}</button></p>}
      <div className="phone-sheet-acts">
        {!gone && recipients.length > 0 && <button type="button" className="btn btn-primary phone-wide" onClick={() => setStage("note")}>{DRAFT_A_NOTE}</button>}
        <div className="phone-pair">
          {skip && !skip.skipped && <button type="button" ref={skipButton} className="btn btn-secondary" onClick={() => { announce(SKIPPED_SAID); skip.onSkip(); }}>{SKIP_IT}</button>}
          {feedback && (!gone || correction) && canCorrect(target) && <button type="button" className="btn btn-secondary" onClick={() => setStage("correct")}>{NOT_RIGHT}</button>}
        </div>
      </div>
    </>}
    {stage === "note" && <>
      {head(WHY_FLAGGED)}
      <h2 id={`${id}-title`} className="phone-sheet-title" tabIndex={-1} ref={title}>{DRAFT_A_NOTE}</h2>
      {over}
      <p className="phone-sheet-meta">{heading}</p>
      {/* Buttons, never a form field, and the names beside them, never in them: no name may be in a field's words, nor in
          a button's while a field is on the page, which Android's Autofill reads (privacy review of the phone apps, M1a;
          test/field-words.ts). Each button is its whole row (phone-shell.css) and is described by the name. */}
      {!gone && recipients.length > 1 && <div className="phone-to" role="group" aria-labelledby={`${id}-to`}>
        <p id={`${id}-to`} className="bold">To</p>
        <p className="small">{PEOPLE_ORDER}</p>
        <ul className="phone-to-list">{recipients.map((r, n) => <li key={r.key} className={`phone-to-row${to === r.key ? " is-chosen" : ""}`}>
          <span className="phone-to-check" aria-hidden="true">{to === r.key && <Icon name="check" small />}</span>
          <span className="phone-to-text"><span id={`${id}-to${n}`} className="phone-to-name">{r.name}</span>
            {r.label && <span id={`${id}-to${n}-l`} className="small">{r.label}</span>}</span>
          <button type="button" className="phone-to-pick" aria-pressed={to === r.key} aria-describedby={r.label ? `${id}-to${n} ${id}-to${n}-l` : `${id}-to${n}`}
            onClick={() => setTo(r.key)}><span className="sr-only">{CHOOSE}</span></button>
        </li>)}</ul>
      </div>}
      {gone ? drafts : note}
    </>}
    {stage === "correct" && <>
      {head(WHY_FLAGGED)}
      <h2 id={`${id}-title`} className="phone-sheet-title" tabIndex={-1} ref={title}>{NOT_RIGHT}</h2>
      {over}
      <p className="phone-sheet-meta">{heading}</p>
      {confirmation}
      <FindingFeedback target={target} startOpen="correct" state={false} correction={correction} onCorrection={next => { setCorrection(next); if (!next) back(); }} gone={Boolean(gone)}
        feedback={feedback && { ...feedback, change: (next, said) => {
          feedback.change(next, said);
          const hidden = applyFeedback([finding], () => target, next).hidden[0];
          setSaved(hidden?.entry.type === "stop" ? hidden.entry : "notice");
          if (hidden && !edited && (!correction || hidden.entry.type === "correction")) onClose();
        } }} />
    </>}
  </Sheet>;
}

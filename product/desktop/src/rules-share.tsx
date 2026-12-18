// "Share these rules" and "Add rules from a file" on Church rules (issue 67, owner decision 2026-12-01: a rules file the
// person sends themselves; nothing goes through ozzie.church). The file is made and read by core/src/rules-file.ts and
// saved or opened only through Ozzie's own panels (src-tauri rules_file.rs). Adding shows exactly what would be added or
// changed first; nothing changes until the person presses Add these rules, and Cancel keeps every rule as it was.
// Nothing here reads or writes the church's system.
import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import { IMPORT_GROUPS, parseRulesFile, planImport, rulesFileOf, rulesFileText, rulesInFile, rulesLeftOutOfFile, type ImportGroup, type RulesFile, type RulesHere } from "../../../core/src/rules-file.js";
import { Icon } from "./icons.js";
import { useModal } from "./modal.js";
import { useBackCloses } from "./back-button.js";

/** The approved words (owner decision 2026-12-01, issue 67), said once here and tested. */
export const SHARE_WORDS = {
  share: "Share these rules",
  body: "The file has your kids-team counts, notice choices, and what Ozzie stops flagging or always prepares for teams, roles and rooms. It leaves out anything about one person and every note you typed.",
  add: "Add rules from a file",
  title: "Add these rules?",
  nothingYet: "Nothing changes until you press Add these rules. Rules for teams, roles or rooms this church doesn't have are left out.",
  confirm: "Add these rules",
  cancel: "Cancel",
  added: (n: number) => `Added ${n} ${n === 1 ? "rule" : "rules"}.`,
} as const;
/** Ozzie's own words around them (to the owner with this change). */
export const SHARE_MORE = {
  noRules: "There are no rules to share yet.",
  saved: "Saved. Send the file to anyone at your church who uses Ozzie.",
  notSaved: "The file couldn't be saved there. Nothing changed in your Church rules.",
  notRules: "Ozzie can't read this file as Church rules. Nothing changed.",
  tooLarge: "This file is too large to be Church rules. Nothing changed.",
  notRead: "The file couldn't be opened. Nothing changed.",
  instead: (old: string) => `Instead of: ${old}`,
  same: (n: number) => `${n} already in your Church rules.`,
  leftOut: (n: number) => `${n} left out.`,
  full: (n: number) => `${n} left out because Church rules already hold the most Ozzie keeps.`,
  nothingNew: "There's nothing new to add from this file.",
  /** After saving, only when it happens (owner decision 2026-12-02, review N2). */
  notInCheck: (n: number) => `${n} left out because their team, role or room isn't in the latest check.`,
  /** Before the church's first check (owner decision 2026-12-02, issue 73). */
  notCheckedYet: (n: number) => `${n} left out because Ozzie hasn't checked your services yet.`,
  /** The preview's group headings (owner decision 2026-12-02, review L1). */
  groups: { kids: "Kids teams", notices: "Notices", stop: "Stop flagging", always: "Always prepare" } satisfies Record<ImportGroup, string>,
  /** Under Kids teams, for each Planning Center kids team added while the kids rules ask for background checks. */
  backgroundCheck: (team: string) => `Because your kids rules ask for background checks, Ozzie will also read whether each person scheduled on ${team} has a current background check in Planning Center People, never its details.`,
} as const;

/** Ozzie's own save and open panels (rules_file.rs). Tests pass their own. */
export interface RulesFilePanels {
  /** False when the person cancels. */
  save: (text: string) => Promise<boolean>;
  /** Null when the person cancels. */
  open: () => Promise<string | null>;
}
export const nativePanels: RulesFilePanels = {
  save: text => invoke<boolean>("rules_file_save", { text }),
  open: () => invoke<string | null>("rules_file_open"),
};
const code = (error: unknown) => JSON.stringify(error) ?? "";

type Said = { text: string; more?: string; tone: "ok" | "problem" } | null;

export function RulesShare({ rules, onChange, here, panels = nativePanels, now = () => new Date().toISOString(), initial = null }: {
  rules: SundayRules; onChange: (r: SundayRules) => void;
  /** This church: its system and what its latest check has. */
  here: RulesHere;
  panels?: RulesFilePanels;
  now?: () => string;
  /** A file already read, to show its preview at once (the page's tests and the render check). */
  initial?: RulesFile | null;
}) {
  const [file, setFile] = useState<RulesFile | null>(initial);
  const [said, setSaid] = useState<Said>(null);
  const out = rulesFileOf(rules, here);
  const count = rulesInFile(out);
  const leftOut = rulesLeftOutOfFile(rules, here);
  const leftOutLine = (n: number) => here.checked === false ? SHARE_MORE.notCheckedYet(n) : SHARE_MORE.notInCheck(n);
  const share = async () => {
    setSaid(null);
    try {
      if (await panels.save(rulesFileText(out))) {
        setSaid({ text: SHARE_MORE.saved, ...(leftOut > 0 ? { more: leftOutLine(leftOut) } : {}), tone: "ok" });
      }
    } catch (error) {
      if (!code(error).includes("busy")) setSaid({ text: SHARE_MORE.notSaved, tone: "problem" });
    }
  };
  const open = async () => {
    setSaid(null);
    try {
      const text = await panels.open();
      if (text === null) return;
      const read = parseRulesFile(text);
      if ("problem" in read) setSaid({ text: read.problem === "too-large" ? SHARE_MORE.tooLarge : SHARE_MORE.notRules, tone: "problem" });
      else setFile(read.file);
    } catch (error) {
      const c = code(error);
      if (c.includes("busy")) return;
      setSaid({ text: c.includes("too-large") ? SHARE_MORE.tooLarge : c.includes("not-rules") ? SHARE_MORE.notRules : SHARE_MORE.notRead, tone: "problem" });
    }
  };
  return <section className="find rules-share" aria-label={SHARE_WORDS.share}>
    <p className="find-body">{SHARE_WORDS.body}</p>
    <div className="find-next">
      <button type="button" className="btn btn-secondary" disabled={count === 0} onClick={() => { void share(); }}>{SHARE_WORDS.share}</button>
      <button type="button" className="btn btn-quiet" onClick={() => { void open(); }}>{SHARE_WORDS.add}</button>
    </div>
    {/* With nothing to share, says why: no rules yet, or every one is for a team, role or room not in the latest check (review L2). */}
    {count === 0 && <p className="small">{leftOut > 0 ? leftOutLine(leftOut) : SHARE_MORE.noRules}</p>}
    {/* Always there, so what it says next is heard (review L7); empty until something is saved, added or refused. */}
    <div role="status" className={said ? said.tone === "ok" ? "panel-ok rules-share-said" : "small rules-share-said pc-failed" : undefined}>
      {said && <>{said.tone === "ok" && <Icon name="check" small />}<span>{said.text}{said.more && <span className="small rules-share-more">{said.more}</span>}</span></>}</div>
    {file && <AddPreview file={file} rules={rules} here={here} now={now}
      onAdd={(next, n) => { setFile(null); onChange(next); setSaid({ text: SHARE_WORDS.added(n), tone: "ok" }); }}
      onCancel={() => setFile(null)} />}
  </section>;
}

/**
 * "Add these rules?": every rule that would be added or changed, in its own sentence (a change says what it replaces),
 * then how many are already set and how many are left out. The plan is worked out again from the rules as they are when
 * the person presses Add these rules, so nothing set meanwhile is lost.
 */
export function AddPreview({ file, rules, here, now, onAdd, onCancel }: {
  file: RulesFile; rules: SundayRules; here: RulesHere; now: () => string;
  onAdd: (next: SundayRules, count: number) => void; onCancel: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  // Cancel is where the keyboard starts: the safe answer. Everything under the question is inert while it is open.
  useModal(dialog, cancel);
  useBackCloses(true, onCancel);
  const plan = planImport(file, rules, here, now());
  return <div className="quit-scrim">
    <div className="quit-question rules-preview" role="dialog" aria-modal="true" aria-labelledby="rules-preview-title" aria-describedby="rules-preview-body" ref={dialog}
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}>
      <h2 id="rules-preview-title" className="h3">{SHARE_WORDS.title}</h2>
      <p id="rules-preview-body">{SHARE_WORDS.nothingYet}</p>
      {plan.lines.length > 0 ? IMPORT_GROUPS.filter(g => plan.lines.some(l => l.group === g)).map(g => <div key={g} className="rules-preview-group">
        <h3 className="bold" id={`rules-preview-${g}`}>{SHARE_MORE.groups[g]}</h3>
        <ul className="rules-preview-list" aria-labelledby={`rules-preview-${g}`}>
          {plan.lines.filter(l => l.group === g).map((l, i) => <li key={i}><span>{l.text}</span>{l.instead && <span className="small">{SHARE_MORE.instead(l.instead)}</span>}</li>)}
        </ul>
        {g === "kids" && plan.backgroundCheckTeams.map(t => <p key={t.id} className="small">{SHARE_MORE.backgroundCheck(t.said)}</p>)}
      </div>) : <p className="bold">{SHARE_MORE.nothingNew}</p>}
      {(plan.same > 0 || plan.leftOut > 0 || plan.full > 0) && <div className="stack-tight">
        {plan.same > 0 && <p className="small">{SHARE_MORE.same(plan.same)}</p>}
        {plan.leftOut > 0 && <p className="small">{SHARE_MORE.leftOut(plan.leftOut)}</p>}
        {plan.full > 0 && <p className="small">{SHARE_MORE.full(plan.full)}</p>}
      </div>}
      <div className="find-next">
        <button type="button" className="btn btn-primary" disabled={plan.lines.length === 0}
          onClick={() => { const fresh = planImport(file, rules, here, now()); onAdd(fresh.next, fresh.lines.length); }}>{SHARE_WORDS.confirm}</button>
        <button type="button" className="btn btn-quiet" ref={cancel} onClick={onCancel}>{SHARE_WORDS.cancel}</button>
      </div>
    </div>
  </div>;
}

// "Add a list from a private link" on Church lists: the leader names the list and pastes the link Google Sheets (or
// another site) gives for a sheet published as comma-separated values. The link works like a password: it goes to
// native code once, through church-sources.ts, which keeps it in this Mac's Keychain and shows only where it points.
// This form holds it only while it is typed, hidden as a password is, and lets it go once it has been tried, whatever
// the answer. Nothing here talks to native code itself.
import { useId, useState } from "react";
import { MAX_LABEL } from "../../../core/src/sources/types.js";
import { SOURCE_PROBLEMS } from "../../../core/src/sources/words.js";
import type { ChurchSources } from "./church-sources.js";
import { Icon } from "./icons.js";

export const LINK_TITLE = "Add a list from a private link";
export const LINK_HELP = "In Google Sheets choose File › Share › Publish to web, pick the sheet and Comma-separated values, choose Publish, and copy the link. Anyone with that link can read the sheet, so Ozzie keeps it in this Mac's Keychain and shows only where it points.";
/** Beside the link form, before anything is pasted (audit item 26): who can read a published sheet, and the safer way for names. */
export const LINK_WHO_READS = "A published sheet can be read by anyone who has the link. For a list with people's names, use a file on this Mac instead.";
export const LINK_NAME = "Name this list";
export const LINK_ADDRESS = "The sheet's published link";
/** On a phone, which can't add a list from a file (church_sources.rs `run_panel`: macOS only; issue 76). */
export const LINK_WHO_READS_PHONE = "A published sheet can be read by anyone who has the link, so a list with people's names is better not published.";
export const LINK_ADDRESS_HELP = "Ozzie reads it once now to see that it gives back a sheet, then keeps it in this Mac's Keychain. Each time Ozzie reads the list, it asks that address for the sheet and sends nothing about your church. The site in the link, and any site it sends Ozzie on to, sees when it is read, this Mac's internet address and that the request comes from Ozzie.";
export const ADD_THIS_LIST = "Add this list";
export const READING_LINK = "Reading the link…";
export const NOT_NOW = "Not now";

/**
 * A lists sentence as `phone` says it (issue 76, phone pass): "this Mac's Keychain" is this phone's secure storage
 * (mobile-basics.md section 2), and "this Mac" is this phone. The lists code stays apart from the rest of the app
 * (core/test/sources/stays-on-this-mac.test.ts), so App says whether it is a phone and the words are chosen here, as
 * phone-words.ts `onDeviceStore` chooses them elsewhere.
 */
export const onThisListDevice = (mac: string, phone: boolean | "iPhone" | "iPad" | "tablet"): string => !phone ? mac
  : onThisListPhone(LISTS_ON_PHONE.get(mac) ?? mac.replace(/\bthis Mac's Keychain\b/gu, "this phone's secure storage").replace(/\bthis Mac\b/gu, "this phone").replace(/\bThis Mac\b/gu, "This phone"), phone);
/**
 * A phone sentence on an iPhone, an iPad or an Android tablet (phone.ts `phoneKind`): "this iPhone", "your iPad", "this
 * tablet" (review of 2026-12-04, M2; owner decision 2026-12-09, item 2; phone-words.ts `onThisPhone`, spelled out here
 * because this module's imports stay closed).
 */
export const onThisListPhone = (text: string, phone: boolean | "iPhone" | "iPad" | "tablet"): string =>
  typeof phone === "string" ? text.replace(/\b([Tt]his|[Yy]our|[Tt]he) phone\b/gu, `$1 ${phone}`) : text;
/**
 * The lists' problems a phone says in its own words (issue 76): unlocking isn't a step while Ozzie is open
 * (phone-words.ts PHONE_STORE_AGAIN, spelled out here because this module's imports stay closed), there is no macOS to
 * allow anything, and a phone adds lists from links only, with no notes.
 */
export const LISTS_ON_PHONE: ReadonlyMap<string, string> = new Map([
  [SOURCE_PROBLEMS["keychain-locked"], "This phone's secure storage couldn't be opened just now. Try again in a moment. If it keeps happening, restart your phone, then try again."],
  [SOURCE_PROBLEMS["keychain-denied"], "This phone's secure storage didn't let Ozzie use it just now. Try again in a moment. If it keeps happening, restart your phone, then try again."],
  [SOURCE_PROBLEMS["links-left-in-keychain"], "Ozzie forgot your lists, but this phone's secure storage didn't answer, so the private links' addresses are still in it. Ozzie removes them the next time you open Church lists and the storage answers."],
  [SOURCE_PROBLEMS["list-unreadable"], "Ozzie couldn't read which lists you added on this phone (they may have been saved by a newer Ozzie). Nothing was removed."],
]);

export function LinkForm({ sources, onDone, phone = false }: { sources: ChurchSources; onDone: () => void; phone?: boolean | "iPhone" | "iPad" | "tablet" }) {
  const [label, setLabel] = useState("");
  const [address, setAddress] = useState("");
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const add = async () => {
    setAdding(true);
    setProblem(null);
    const result = await sources.addLink(label, address);
    setAdding(false);
    // The link leaves this form once it has been tried: it is pasted again rather than kept here.
    setAddress("");
    if ("problem" in result) setProblem(result.problem);
    else { setLabel(""); onDone(); }
  };
  return <form className="find church-link-form" aria-labelledby={`${id}-t`} onSubmit={e => { e.preventDefault(); void add(); }}>
    <h2 id={`${id}-t`} className="settings-t">{LINK_TITLE}</h2>
    <p className="panel-info link-who"><Icon name="info" small /><span>{phone ? onThisListPhone(LINK_WHO_READS_PHONE, phone) : LINK_WHO_READS}</span></p>
    <p className="find-body">{onThisListDevice(LINK_HELP, phone)}</p>
    <div className="own-field">
      <label className="field-l" htmlFor={`${id}-name`}>{LINK_NAME}</label>
      <input id={`${id}-name`} className="input own-name" value={label} maxLength={MAX_LABEL * 2} autoComplete="off" spellCheck={false} placeholder="Snack rota"
        onChange={e => setLabel(e.target.value)} />
    </div>
    <div className="own-field">
      <label className="field-l" htmlFor={`${id}-link`}>{LINK_ADDRESS}</label>
      <input id={`${id}-link`} className="input own-link" type="password" value={address} autoComplete="off" spellCheck={false} placeholder="https://…"
        aria-describedby={`${id}-help`} onChange={e => setAddress(e.target.value)} />
      <p id={`${id}-help`} className="input-help">{onThisListDevice(LINK_ADDRESS_HELP, phone)}</p>
    </div>
    <div className="row form-actions">
      <button type="submit" className="btn btn-primary" disabled={adding || !label.trim() || !address.trim()}>
        {adding ? <><Icon name="spinner" small spin />{READING_LINK}</> : ADD_THIS_LIST}</button>
      <button type="button" className="btn btn-quiet" disabled={adding} onClick={() => { setAddress(""); onDone(); }}>{NOT_NOW}</button>
    </div>
    {problem && <p role="alert" className="problem">{onThisListDevice(problem, phone)}</p>}
  </form>;
}

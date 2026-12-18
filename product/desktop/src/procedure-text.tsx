// A procedure's exact text (core/skills, pinned) where it is shown: Church rules › What the AI is asked to do, Ask's and
// the who-could-help card's "See how this works". The text is what the AI is given, so it is shown word for word; for a
// service not on a Sunday one line above it says these are the AI's exact words and, above a text that says Sunday, what
// its "Sunday" means (onboarding spec §5, decision 18); Ask's own procedure and the follow-ups one don't say Sunday.
import { useDay } from "./day-words.js";
import { EXACT_WORDS, procedureNote } from "./day-phrases.js";
import { onPhone } from "./phone.js";
import { onThisPhone } from "./phone-words.js";

/** On a phone, above a text that names the Mac (issue 76): the text stays word for word, and this says what it means. */
export const MAC_MEANS_PHONE = "Where they say this Mac or your Mac, they mean this phone.";
/** Whether a procedure's text names the Mac Ozzie runs on ("this Mac", "your Mac"). */
export const saysMac = (body: string): boolean => /\b(?:this|your) Mac\b/u.test(body);

/** Whether a procedure's text says "Sunday" as a word, so the line about what it means belongs above it. */
export const saysSunday = (body: string): boolean => /(?<![\p{L}\p{N}])Sunday(?![\p{L}\p{N}])/u.test(body);

export function ProcedureBody({ body }: { body: string }) {
  const d = useDay();
  const full = procedureNote(d);
  const day = full && !saysSunday(body) ? EXACT_WORDS : full;
  const note = onPhone() && saysMac(body) ? `${day ?? EXACT_WORDS} ${onThisPhone(MAC_MEANS_PHONE)}` : day;
  return <>
    {note && <p className="small">{note}</p>}
    <div className="procedure-body">{body}</div>
  </>;
}

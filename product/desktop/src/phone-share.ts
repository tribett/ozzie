// "Looks good — I'll send it" on a phone (owner decision 2026-12-09, phone-native design 4): the note's words go to the
// phone's own share sheet, where the person chooses the app and sends it themselves. Ozzie never sends anything: the
// app's `share_note` (src-tauri/src/phone_share.rs) asks Ozzie's phone plugin to show Android's chooser (ACTION_SEND,
// no permission) or the iPhone's share sheet (UIActivityViewController), and answers once it is shown. The Mac's
// `share_note` answers unavailable and touches nothing: the Mac keeps Copy draft and Open in Mail or Messages.
import { invoke } from "@tauri-apps/api/core";

/** The longest note handed over, in characters: far past any note Ozzie drafts (phone_share.rs `MAX_NOTE_CHARS`). */
export const MAX_NOTE_CHARS = 8_000;

/**
 * How long the share sheet has to appear before the page says it didn't and offers Copy draft: a phone that never
 * answers (an iPhone whose sheet still closing refuses a new one) never leaves the button waiting.
 */
export const SHARE_WAIT_MS = 10_000;

/**
 * Hands `text` to the phone's share sheet. True once the sheet is shown; false if it couldn't be, didn't appear within
 * `wait`, or the note is empty or too long.
 */
export async function shareNote(text: string, call: typeof invoke = invoke, wait = SHARE_WAIT_MS): Promise<boolean> {
  if (!text.trim() || text.length > MAX_NOTE_CHARS) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      call("share_note", { text }).then(() => true, () => false),
      new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), wait); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

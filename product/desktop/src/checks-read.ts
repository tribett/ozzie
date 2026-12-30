// Told of every check the moment it is read, before anything else is done with it (a notice sent, the page drawn): Ask
// keeps its names in from then on, so a question still being answered can't send one it was typed with (App.tsx,
// Harness.learn; Codex review 48). Nothing is kept here.
import type { SundayCapture } from "../../../core/src/sunday-capture.js";
import type { SystemCapture } from "../../../core/src/church-systems/types.js";

export type CheckRead = { readonly capture: SundayCapture } | { readonly system: SystemCapture };
const listeners = new Set<(read: CheckRead) => void>();
/** Returns what stops it. */
export function onCheckRead(listener: (read: CheckRead) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** Never throws: what a check holds is checked by whoever uses it. */
export function checkRead(read: CheckRead): void {
  for (const listener of listeners) try { listener(read); } catch { /* one that can't be read is never used either */ }
}

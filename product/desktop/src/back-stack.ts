import { useEffect, useRef, useSyncExternalStore } from "react";

/** The things open now that Back closes, bottom first: the last is the one on top. */
const open: { close: () => void }[] = [];
const watchers = new Set<() => void>();
const changed = () => { for (const w of watchers) w(); };

/** Holds `close` on top by default until the returned function lets it go. */
export function holdBack(close: () => void, layer: "page" | "dialog" = "dialog"): () => void {
  const entry = { close };
  if (layer === "page") open.unshift(entry);
  else open.push(entry);
  changed();
  return () => {
    const at = open.indexOf(entry);
    if (at < 0) return;
    open.splice(at, 1);
    changed();
  };
}
/** How many things Back would close, one press each. */
export const openCount = (): number => open.length;
/** Closes the thing on top; false when nothing is open. */
export function closeTop(): boolean {
  const top = open.at(-1);
  if (!top) return false;
  top.close();
  return true;
}
const subscribe = (watch: () => void) => { watchers.add(watch); return () => { watchers.delete(watch); }; };
/** `openCount`, drawn again whenever it changes. */
export const useOpenCount = (): number => useSyncExternalStore(subscribe, openCount, openCount);

/**
 * While `shown`, Back closes a sheet, a question over the page, Find, Ask, the menu. Dialogs stay above a page
 * question even when a refresh remounts it. `close` is what Escape does for it (or nothing, while it mustn't close: an answer on its way).
 */
export function useBackCloses(shown: boolean, close: () => void, layer: "page" | "dialog" = "dialog"): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => shown ? holdBack(() => latest.current(), layer) : undefined, [shown, layer]);
}

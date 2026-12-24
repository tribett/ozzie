// Whether a list this device keeps still holds an entry of a service no longer watched (Stop watching): read as it is kept,
// entries whose day has passed too, which the page itself no longer reads.
import type { KeyValueStore } from "./check-compare.js";

/** Whether any entry of `list` in what `key` holds is one of `theirs`; true when that can't be told. */
export function keptOf(store: KeyValueStore, key: string, list: string, theirs: (entry: Record<string, unknown>) => boolean): boolean {
  try {
    const text = store.strictGet ? store.strictGet(key) : store.get(key);
    if (text === null) return false;
    const entries = (JSON.parse(text) as Record<string, unknown> | null)?.[list];
    return !Array.isArray(entries) || entries.some(e => Boolean(e) && typeof e === "object" && theirs(e as Record<string, unknown>));
  } catch { return true; }
}

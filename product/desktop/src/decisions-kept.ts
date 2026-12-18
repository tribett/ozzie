// A Sunday's decisions are kept for the last 12 Sundays (owner decision 2026-12-05, issue 84): older plans' decisions,
// with any reason the person typed, are deleted, at start and whenever a decision is saved. Which ones is core's rule
// (sunday-decisions.ts expiredDecisionKeys: Planning Center's per-plan decisions only, a Sunday nothing dates kept);
// the deletion goes through the device's storage, so on a phone it reaches watch.json too.
import { DECISIONS_PREFIX, expiredDecisionKeys } from "../../../core/src/sunday-decisions.js";
import { deviceStorage, storedKeys } from "./device-storage.js";

/**
 * Deletes the decisions of plans whose Sunday is more than 12 weeks before `now`, by the church's date in `zone` when it
 * is known, except the plans in `keep` (by storage key: still watched, or their saved check on screen). Returns the keys
 * deleted. Never throws: whatever goes wrong, nothing more is deleted.
 */
export function pruneOldDecisions(now: string, keep: ReadonlySet<string>, zone: string | null = null): string[] {
  try {
    const store = deviceStorage();
    if (!store) return [];
    const entries = storedKeys().filter(k => k.startsWith(DECISIONS_PREFIX)).map(k => [k, store.getItem(k)] as const);
    return expiredDecisionKeys(entries, now, keep, zone).filter(key => {
      try { store.removeItem(key); return true; } catch { return false; }
    });
  } catch { return []; }
}

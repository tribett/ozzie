// What belongs to one church on this Mac (rules-in-use.ts, pure), kept in this device's storage.
import { deviceStorage } from "./device-storage.js";
import { RULES_BY_CHURCH, rulesByChurchOf, type RulesByChurch } from "./rules-in-use.js";
export * from "./rules-in-use.js";

/** Kept on this Mac only, apart from the Church rules (which the AI's facts are built from). */
export function loadRulesByChurch(): RulesByChurch {
  try { return rulesByChurchOf(deviceStorage()?.getItem(RULES_BY_CHURCH)); } catch { return rulesByChurchOf(null); }
}
export function saveRulesByChurch(store: RulesByChurch) {
  try { deviceStorage()?.setItem(RULES_BY_CHURCH, JSON.stringify(store)); } catch { /* per-device convenience only */ }
}

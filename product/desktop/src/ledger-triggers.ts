// Where the closed words kept beside each task of the task ledger live (ledger-words.ts), by task id, as the page keeps
// them: the keys below, each a list of at most 200, newest first. Pure apart from the store it is handed, so a check while
// Ozzie is closed (engine/closed-run.ts) keeps its own exactly as the page does.
import { SYSTEM_IDS, type CapturePart, type SystemId } from "../../../core/src/church-systems/types.js";
import { CAPTURE_PARTS } from "../../../core/src/church-systems/reads.js";
import { CHECK_FOUND, isTaskStart, TASK_ENDS, type CheckFound, type TaskEnd, type TaskStart } from "./ledger-words.js";

/**
 * How each task started ("automatic", "manual", a job's run …), which closed form a verified answer took, and what a check
 * found, by task id, kept on this Mac only (the ledger has no field for any of them). Closed words only: never a
 * question, answer or name.
 */
export interface TriggerStore {
  get(id: string): TaskStart | undefined;
  set(id: string, trigger: TaskStart): void;
  end(id: string): TaskEnd | undefined;
  setEnd(id: string, end: TaskEnd): void;
  found?(id: string): CheckFound | undefined;
  setFound?(id: string, found: CheckFound): void;
  /** The system a check read, when it isn't Planning Center (a church on B1 Church or Breeze). */
  source?(id: string): SystemId | undefined;
  setSource?(id: string, system: SystemId): void;
  /** The parts such a check didn't read in full (reads.ts closed words), when there were any. */
  parts?(id: string): CapturePart[] | undefined;
  setParts?(id: string, parts: readonly CapturePart[]): void;
  /** The Planning Center service type a check read (an id only), so What happened folds each service's quiet checks apart. */
  service?(id: string): string | undefined;
  setService?(id: string, serviceTypeId: string): void;
  /** A service no longer watched (Stop watching): no check is said to have read it any more. False when some still are. */
  forgetService?(serviceTypeId: string): boolean;
}
const TRIGGERS_KEY = "ozzie.ledger.checks.v1";
const TRIGGERS_KEPT = 200;
/**
 * What each check found, under its own key: an earlier Ozzie reading the list above drops any entry with a word it
 * doesn't know, start and all, so these never go there.
 */
const FOUND_LIST = "ozzie.ledger.found.v1";
/** Which system each of a church system's checks read, under its own key for the same reason. */
const SOURCE_LIST = "ozzie.ledger.systems.v1";
/** The parts a church system's check didn't read in full, the same way (closed words only). */
const PARTS_LIST = "ozzie.ledger.system-parts.v1";
/** Which Planning Center service type each check read (ids only), under its own key for the same reason. */
export const SERVICE_LIST = "ozzie.ledger.services.v1";
type Kept = [string, TaskStart | null, TaskEnd?];
/**
 * The closed words kept beside each task, in `store()` (looked up at each use; none: nothing is kept or read). The page
 * keeps them in this device's storage (harness-bridge.ts localTriggers); a check while Ozzie is closed in the values it
 * hands back for watch.json (engine/closed-run.ts).
 */
export function keptTriggers(storeNow: () => { getItem(k: string): string | null; setItem(k: string, v: string): void } | null | undefined): Required<TriggerStore> {
  const read = (): Kept[] => {
    try {
      const raw = JSON.parse(storeNow()?.getItem(TRIGGERS_KEY) ?? "[]") as unknown;
      return Array.isArray(raw) ? raw.filter((e): e is Kept => Array.isArray(e) && typeof e[0] === "string" && (e[1] === null || isTaskStart(e[1]))
        && (e[2] === undefined || (TASK_ENDS as readonly unknown[]).includes(e[2]))) : [];
    } catch { return []; }
  };
  const write = (id: string, change: (e: Kept) => Kept) => {
    try {
      const all = read();
      const next = change(all.find(([k]) => k === id) ?? [id, null]);
      storeNow()?.setItem(TRIGGERS_KEY, JSON.stringify([next, ...all.filter(([k]) => k !== id)].slice(0, TRIGGERS_KEPT)));
    } catch { /* per-device convenience only */ }
  };
  return {
    get: id => read().find(([k]) => k === id)?.[1] ?? undefined,
    // Closed words only, on write as on read (review H, L10).
    set: (id, trigger) => { if (isTaskStart(trigger)) write(id, e => e[2] ? [id, trigger, e[2]] : [id, trigger]); },
    end: id => read().find(([k]) => k === id)?.[2],
    setEnd: (id, end) => { if ((TASK_ENDS as readonly unknown[]).includes(end)) write(id, e => [id, e[1], end]); },
    found: id => readFound().find(([k]) => k === id)?.[1],
    setFound: (id, found) => {
      if (!(CHECK_FOUND as readonly unknown[]).includes(found)) return;
      try { storeNow()?.setItem(FOUND_LIST, JSON.stringify([[id, found], ...readFound().filter(([k]) => k !== id)].slice(0, TRIGGERS_KEPT))); } catch { /* per-device convenience only */ }
    },
    parts: id => readParts().find(([k]) => k === id)?.[1],
    setParts: (id, parts) => {
      const kept = parts.filter(p => (CAPTURE_PARTS as readonly string[]).includes(p));
      if (!kept.length) return;
      try { storeNow()?.setItem(PARTS_LIST, JSON.stringify([[id, kept], ...readParts().filter(([k]) => k !== id)].slice(0, TRIGGERS_KEPT))); } catch { /* per-device convenience only */ }
    },
    service: id => readService().find(([k]) => k === id)?.[1],
    setService: (id, serviceTypeId) => {
      if (!/^[1-9]\d{0,31}$/u.test(serviceTypeId)) return;
      try { storeNow()?.setItem(SERVICE_LIST, JSON.stringify([[id, serviceTypeId], ...readService().filter(([k]) => k !== id)].slice(0, TRIGGERS_KEPT))); } catch { /* per-device convenience only */ }
    },
    forgetService: serviceTypeId => {
      try {
        const store = storeNow();
        if (!store) return false;
        // Read here first: one that can't be read just now fails, never "none kept".
        const text = store.getItem(SERVICE_LIST);
        const left = JSON.stringify(servicesIn(text).filter(([, s]) => s !== serviceTypeId));
        // (Text that can't be parsed goes too: what it says isn't known.)
        if (text !== null && text !== left) store.setItem(SERVICE_LIST, left);
        const after = store.getItem(SERVICE_LIST);
        return after === null || after === left;
      } catch { return false; }
    },
    source: id => readSource().find(([k]) => k === id)?.[1],
    setSource: (id, system) => {
      if (!(SYSTEM_IDS as readonly unknown[]).includes(system)) return;
      try { storeNow()?.setItem(SOURCE_LIST, JSON.stringify([[id, system], ...readSource().filter(([k]) => k !== id)].slice(0, TRIGGERS_KEPT))); } catch { /* per-device convenience only */ }
    },
  };
  function readParts(): [string, CapturePart[]][] {
    try {
      const raw = JSON.parse(storeNow()?.getItem(PARTS_LIST) ?? "[]") as unknown;
      return Array.isArray(raw) ? raw.filter((e): e is [string, CapturePart[]] => Array.isArray(e) && e.length === 2 && typeof e[0] === "string"
        && Array.isArray(e[1]) && e[1].length > 0 && e[1].every(p => (CAPTURE_PARTS as readonly unknown[]).includes(p))) : [];
    } catch { return []; }
  }
  function readService(): [string, string][] {
    try { return servicesIn(storeNow()?.getItem(SERVICE_LIST)); } catch { return []; }
  }
  function readSource(): [string, SystemId][] {
    try {
      const raw = JSON.parse(storeNow()?.getItem(SOURCE_LIST) ?? "[]") as unknown;
      return Array.isArray(raw) ? raw.filter((e): e is [string, SystemId] => Array.isArray(e) && e.length === 2 && typeof e[0] === "string"
        && (SYSTEM_IDS as readonly unknown[]).includes(e[1])) : [];
    } catch { return []; }
  }
  function readFound(): [string, CheckFound][] {
    try {
      const raw = JSON.parse(storeNow()?.getItem(FOUND_LIST) ?? "[]") as unknown;
      return Array.isArray(raw) ? raw.filter((e): e is [string, CheckFound] => Array.isArray(e) && e.length === 2 && typeof e[0] === "string"
        && (CHECK_FOUND as readonly unknown[]).includes(e[1])) : [];
    } catch { return []; }
  }
}

/** Which service each check read, as SERVICE_LIST's text holds it (unreadable text: none). */
export function servicesIn(text: string | null | undefined): [string, string][] {
  try {
    const raw = JSON.parse(text ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((e): e is [string, string] => Array.isArray(e) && e.length === 2 && typeof e[0] === "string"
      && typeof e[1] === "string" && /^[1-9]\d{0,31}$/u.test(e[1])) : [];
  } catch { return []; }
}

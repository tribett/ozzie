// Where the page keeps what it remembers on this device: every page module goes through here, none touches the web
// view's storage itself (device-storage.test.ts holds the source to that). Owner-approved design
// docs/planning/mobile-checks-while-closed.md 2.3, slice 1.
//
// On the Mac it is the web view's own storage, exactly as before. On a phone it is that storage too, and the values a
// check while Ozzie is closed will need (WATCHED_KEYS and WATCHED_PREFIXES: the list native code reads too,
// core/test/watch-keys.json) are also kept in Ozzie's own file, watch.json (core native-auth watch_file.rs), which a
// native run can read without the page:
// - At start, before the first render (main.tsx), the page reads the file. The first time, it copies its own watched
//   values in. Then its storage takes the file's value for every watched key (removing one the file doesn't hold), so
//   the two agree, and whoever keeps one of them in memory is told (`onStoredChange`).
// - Each write goes to the page's storage at once, as before; a watched one is then sent to the file, one at a time and
//   in order, naming the revision last seen for its key. When the file holds a newer value (a later native run wrote
//   it), the file's wins: the page's storage takes it, the page's own writes of that key made before it knew are
//   dropped, and whoever keeps it in memory is told, to read it again.
// - If native code fails, or doesn't answer within START_WAIT_MS, the page starts on its own storage alone: nothing is
//   copied or sent until a later start succeeds, and nothing in the page's storage changes after its first render.
// - What the page wrote that the file may not hold yet (written without a start, still waiting to be sent, refused, or
//   answered reset because the file was set aside) is noted in the page's own storage (NOTE_KEY, never sent), beside
//   the revision the page last saw of each watched key in the file and a short print of the value it has in flight. At
//   the next start, a noted key whose revision in the file is still that one, or whose value there is the one that was
//   in flight (saved, its answer lost when the page closed), is sent, naming the file's revision: the file holds only
//   the page's own older value (if it changes meanwhile, the file's wins). Otherwise the key takes the file's value:
//   another writer changed it since. The page's keys and the native side's alike. A write made while the start is under
//   way is sent once it has started.
// Nothing here is shown to the person, and nothing is logged.
import { invoke } from "@tauri-apps/api/core";
import { onPhone } from "./phone.js";

/** What page modules use of the web view's storage. */
export type DeviceStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** Who writes a watched key: the page when it changes, or (from a later slice) a native run as well. */
export type WatchOwner = "page" | "native";
/** core/test/watch-keys.json `exact`. */
export const WATCHED_KEYS: Readonly<Record<string, WatchOwner>> = Object.freeze({
  "ozzie.settings.v1": "page",
  "ozzie.rules.v1": "page",
  "ozzie.rules-by-church.v1": "page",
  "ozzie.also-watched.v1": "page",
  "ozzie.watched-day.v1": "page",
  "ozzie.moved-on.v1": "page",
  "ozzie.proactive.prefs.v1": "page",
  "ozzie.proactive.everything.v1": "page",
  "ozzie.proactive.seen.v1": "page",
  "ozzie.proactive.schedule.v1": "native",
  "ozzie.proactive.history.v1": "native",
  "ozzie.proactive.sundays.v1": "native",
  "ozzie.ledger.checks.v1": "native",
  "ozzie.ledger.found.v1": "native",
  "ozzie.ledger.services.v1": "native",
  // Changes a check while Ozzie is closed found, waiting for Keep services covered (check-compare.ts WAITING_KEY; slice 3).
  "ozzie.proactive.waiting.v1": "native",
});
/** core/test/watch-keys.json `prefixes`: a key with more after one of these. */
export const WATCHED_PREFIXES: Readonly<Record<string, WatchOwner>> = Object.freeze({
  "ozzie.sunday-decisions.v1:": "page",
});
/** The longest key watch.json takes (watch_file.rs MAX_KEY_BYTES). */
const MAX_KEY_BYTES = 512;
/** Whether watch.json keeps `key` on a phone, by the rule watch_file.rs `owner` keeps. */
export function watched(key: string): boolean {
  if (new TextEncoder().encode(key).length > MAX_KEY_BYTES || /\p{Cc}/u.test(key)) return false;
  return Object.hasOwn(WATCHED_KEYS, key) || Object.keys(WATCHED_PREFIXES).some(p => key.length > p.length && key.startsWith(p));
}

/** The web view's own storage, or null where the page has none or it is blocked. */
function own(): Storage | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}
/** Whether this page's watched writes are sent to watch.json: on a phone, once its start has brought the two in line. */
let mirroring = false;
/**
 * This device's storage for the page: on the Mac the web view's own, as before; on a phone that storage, its watched
 * writes noted until watch.json has them and, once the page has started, sent to it.
 */
export function deviceStorage(): DeviceStore | null {
  const store = own();
  if (!store || !onPhone()) return store;
  // A watched write is noted first, then made, then sent once the page has started (`null`: removed).
  const write = (key: string, value: string | null) => {
    const kept = watched(key);
    if (kept) note(store, key, true);
    if (value === null) store.removeItem(key); else store.setItem(key, value);
    if (kept && mirroring) send(key, value);
  };
  return { getItem: key => store.getItem(key), setItem: (key, value) => write(key, String(value)), removeItem: key => write(key, null) };
}

/** Every key the page keeps on this device (on a phone, its storage already holds watch.json's values once started). */
export function storedKeys(): string[] {
  const store = own();
  try { return store ? keysOf(store) : []; } catch { return []; }
}

/**
 * The page's own key (not watched, never sent) for its note of watch.json: the revision it last saw there of each
 * watched key (`seen`; none: not there), the watched keys it wrote that the file may not hold yet (`unsent`), and a
 * print of each value sent whose answer hasn't come back (`flight`).
 */
export const NOTE_KEY = "ozzie.device-storage.watch-note.v1";
/** The note's first form, never released: dropped at a phone's start. */
const OLD_NOTE_KEY = "ozzie.device-storage.unsent.v1";
interface Note { seen: Map<string, number>; unsent: Set<string>; flight: Map<string, string> }
function readNote(store: Storage): Note {
  const note: Note = { seen: new Map(), unsent: new Set(), flight: new Map() };
  try {
    const raw = JSON.parse(store.getItem(NOTE_KEY) ?? "{}") as { seen?: unknown; unsent?: unknown; flight?: unknown } | null;
    if (raw?.seen && typeof raw.seen === "object") {
      for (const [key, rev] of Object.entries(raw.seen)) if (watched(key) && Number.isSafeInteger(rev) && (rev as number) > 0) note.seen.set(key, rev as number);
    }
    if (Array.isArray(raw?.unsent)) for (const key of raw.unsent) if (typeof key === "string" && watched(key)) note.unsent.add(key);
    if (raw?.flight && typeof raw.flight === "object") {
      for (const [key, sent] of Object.entries(raw.flight)) if (watched(key) && typeof sent === "string" && sent.length <= 32) note.flight.set(key, sent);
    }
  } catch { /* none: every key takes the file's value at the next start */ }
  return note;
}
/** Best effort: a key the note can't keep takes the file's value at the next start. */
function writeNote(store: Storage, note: Note) {
  try {
    if (!note.seen.size && !note.unsent.size && !note.flight.size) store.removeItem(NOTE_KEY);
    else store.setItem(NOTE_KEY, JSON.stringify({ seen: Object.fromEntries(note.seen), unsent: [...note.unsent], flight: Object.fromEntries(note.flight) }));
  } catch { /* as above */ }
}
function edit(store: Storage, change: (note: Note) => void) {
  const kept = readNote(store);
  change(kept);
  writeNote(store, kept);
}
/** Notes `key` as not yet in watch.json, or no longer. */
function note(store: Storage, key: string, waiting: boolean) {
  const kept = readNote(store);
  if (kept.unsent.has(key) === waiting) return;
  if (waiting) kept.unsent.add(key); else kept.unsent.delete(key);
  writeNote(store, kept);
}
/** Notes `value` of `key` as sent, its answer not back yet. */
function sending(store: Storage, key: string, value: string | null) {
  edit(store, kept => { kept.flight.set(key, print(value)); });
}
/** Notes that nothing of `key` is in flight and, when `sent`, that nothing is left to send. */
function done(store: Storage, key: string, sent: boolean) {
  edit(store, kept => { kept.flight.delete(key); if (sent) kept.unsent.delete(key); });
}
/** Notes the revision of `key` the page now knows the file holds (0: none), its answer back, and when `sent`, that nothing is left to send. */
function saw(store: Storage, key: string, rev: number, sent: boolean) {
  edit(store, kept => {
    if (rev > 0) kept.seen.set(key, rev); else kept.seen.delete(key);
    kept.flight.delete(key);
    if (sent) kept.unsent.delete(key);
  });
}
/** A short print of a value (its length and 32-bit FNV-1a hash; `-`: removed), to know the page's own write in the file. */
function print(value: string | null): string {
  if (value === null) return "-";
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 0x01000193);
  return `${value.length}:${(hash >>> 0).toString(16)}`;
}

const listeners = new Set<(keys: readonly string[]) => void>();
/** Tells `listener` which watched keys took the file's value, so what is kept of them in memory is read again. */
export function onStoredChange(listener: (keys: readonly string[]) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function tell(keys: readonly string[]) {
  if (!keys.length) return;
  for (const listener of [...listeners]) try { listener(keys); } catch { /* one listener never stops the others */ }
}

/** What watch_read and watch_copy_once answer. */
interface Snapshot { copied: boolean; entries: Record<string, { value: string; rev: number }> }
/** What watch_write answers; `reset`: nothing written, the file wasn't one the page's values were copied into. */
type Written = { outcome: "saved"; rev: number } | { outcome: "conflict"; value: string | null; rev: number } | { outcome: "reset" };
/** Each watched key's revision as the page last saw it in the file (0: not there). */
const revs = new Map<string, number>();
/** Raised for a key when the file's value wins, so the page's writes of it queued before are dropped. */
const epochs = new Map<string, number>();
/** How many writes of each key are queued: the key stays noted until the last of them is confirmed. */
const queued = new Map<string, number>();
let queue: Promise<void> = Promise.resolve();
function send(key: string, value: string | null) {
  const epoch = epochs.get(key) ?? 0;
  queued.set(key, (queued.get(key) ?? 0) + 1);
  queue = queue.then(async () => {
    try {
      if ((epochs.get(key) ?? 0) !== epoch) return;
      const store = own();
      if (store) sending(store, key, value);
      const written = await invoke<Written>("watch_write", { key, value, expectedRev: revs.get(key) ?? 0 });
      // Set aside (or gone) meanwhile: the page keeps its value, still noted, and its next start copies it in again.
      if (written.outcome === "reset") {
        if (store) done(store, key, false);
        return;
      }
      revs.set(key, written.rev);
      if (written.outcome === "saved") {
        if (store) saw(store, key, written.rev, queued.get(key) === 1);
        return;
      }
      epochs.set(key, epoch + 1);
      if (store) {
        try { if (written.value === null) store.removeItem(key); else store.setItem(key, written.value); } catch { /* the next start takes it */ }
        saw(store, key, written.rev, true);
      }
      tell([key]);
    } catch {
      // Kept in the page's storage and still noted (and its print, in case the file took it): the next start sends it.
    } finally {
      queued.set(key, (queued.get(key) ?? 1) - 1);
    }
  });
}
/** Resolves once every write sent so far (and any sent meanwhile) has been answered. */
export async function whenWritten(): Promise<void> {
  let seen: Promise<void>;
  do { seen = queue; await seen; } while (seen !== queue);
}

/**
 * On a phone, once started: takes what was written to watch.json since the page last saw it (a check while Ozzie was
 * closed, slice 3), so the page never compares or tells from an older copy (reviews 1 and 2, H). Asked by Keeping watch
 * only when it matters (proactive.ts `refresh`): before a check or a release, and when a check comes back, before it is
 * compared; never on every tick. After the page's own writes so far: every watched key whose revision moved
 * takes the file's value, unless a write of it is queued (that write names the old revision and loses to the file, as
 * any write does), and the keys taken are told (`onStoredChange`). A file set aside (not copied into) is skipped.
 * Never throws; on the Mac, nothing.
 */
export function refreshDeviceStorage(): Promise<void> {
  const store = own();
  if (!mirroring || !store) return Promise.resolve();
  const refreshed = queue.then(async () => {
    let snapshot: Snapshot;
    try { snapshot = await invoke<Snapshot>("watch_read"); } catch { return; }
    if (!snapshot.copied) return;
    const entries = new Map(Object.entries(snapshot.entries));
    const changed: string[] = [];
    for (const key of new Set([...revs.keys(), ...entries.keys()].filter(watched))) {
      const entry = entries.get(key);
      const rev = entry?.rev ?? 0;
      if (rev === (revs.get(key) ?? 0) || (queued.get(key) ?? 0) > 0) continue;
      const value = entry?.value ?? null;
      revs.set(key, rev);
      if (store.getItem(key) !== value) {
        try { if (value === null) store.removeItem(key); else store.setItem(key, value); } catch { continue; }
        changed.push(key);
      }
      saw(store, key, rev, true);
    }
    tell(changed);
  }).catch(() => undefined);
  queue = refreshed;
  return refreshed;
}

/** How long a phone's page waits for watch.json at start before starting on its own storage alone. */
export const START_WAIT_MS = 5_000;
/**
 * On a phone, before the first render: brings the page's storage in line with watch.json (copying the page's values in
 * the first time), then keeps it in step. Never throws; on the Mac, nothing.
 */
export async function startDeviceStorage(): Promise<void> {
  const store = own();
  if (!onPhone() || !store || mirroring) return;
  try { store.removeItem(OLD_NOTE_KEY); } catch { /* best effort */ }
  let gaveUp = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>(resolve => { timer = setTimeout(() => { gaveUp = true; resolve(); }, START_WAIT_MS); });
  await Promise.race([sync(store, () => gaveUp).catch(() => undefined), late]);
  clearTimeout(timer);
}
async function sync(store: Storage, gaveUp: () => boolean): Promise<void> {
  let snapshot = await invoke<Snapshot>("watch_read");
  if (gaveUp()) return;
  if (!snapshot.copied) {
    const entries: Record<string, string> = {};
    for (const key of keysOf(store).filter(watched)) {
      const value = store.getItem(key);
      if (value !== null) entries[key] = value;
    }
    snapshot = await invoke<Snapshot>("watch_copy_once", { entries });
    if (gaveUp()) return;
  }
  const entries = new Map(Object.entries(snapshot.entries));
  // What the page wrote that the file may not hold yet. Where the file still holds the revision of a key the page last
  // saw there, or the value it had in flight (saved, its answer lost), the file holds only the page's own older value:
  // the page's is sent, naming the file's revision (if the file's changes meanwhile, it wins). Otherwise another writer
  // changed it since: it takes the file's value below. What the file takes is noted as seen at once, so it stays the
  // page's own even if this start gives up before the end.
  const { seen, unsent, flight } = readNote(store);
  const refused = new Set<string>();
  for (const key of unsent) {
    const entry = entries.get(key);
    const rev = entry?.rev ?? 0;
    const value = store.getItem(key);
    if ((entry?.value ?? null) === value) { saw(store, key, rev, true); continue; }
    if (rev !== (seen.get(key) ?? 0) && flight.get(key) !== print(entry?.value ?? null)) { done(store, key, true); continue; }
    sending(store, key, value);
    let written: Written;
    try { written = await invoke<Written>("watch_write", { key, value, expectedRev: rev }); } catch {
      if (gaveUp()) return;
      refused.add(key);
      continue;
    }
    // Set aside meanwhile: the page starts on its own storage, and its next start copies its values in again.
    if (written.outcome === "reset") { done(store, key, false); return; }
    // Still noted if the page wrote it again meanwhile: that write is sent below.
    if (written.outcome === "saved") saw(store, key, written.rev, store.getItem(key) === value);
    // Past the time limit the page has rendered on its own storage, which stays as it is.
    if (gaveUp()) {
      if (written.outcome === "conflict") done(store, key, false);
      return;
    }
    if (written.outcome === "conflict") done(store, key, true);
    const kept = written.outcome === "conflict" ? written.value : value;
    if (kept === null) entries.delete(key); else entries.set(key, { value: kept, rev: written.rev });
  }
  if (gaveUp()) return;
  // Still noted now: a value the file refused just now (the page keeps it, and the next start sends it again), and a
  // write made while the start was under way (sent once the page has started).
  const now = readNote(store);
  const waiting = now.unsent;
  const changed: string[] = [];
  for (const key of new Set([...Object.keys(WATCHED_KEYS), ...keysOf(store), ...entries.keys()].filter(watched))) {
    const entry = entries.get(key);
    revs.set(key, entry?.rev ?? 0);
    const value = entry?.value ?? null;
    if (waiting.has(key) || store.getItem(key) === value) continue;
    try { if (value === null) store.removeItem(key); else store.setItem(key, value); changed.push(key); } catch { /* kept as it was */ }
  }
  writeNote(store, { seen: new Map([...revs].filter(([, rev]) => rev > 0)), unsent: waiting, flight: new Map([...now.flight].filter(([key]) => waiting.has(key))) });
  mirroring = true;
  for (const key of waiting) if (!refused.has(key)) send(key, store.getItem(key));
  tell(changed);
}
function keysOf(store: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key !== null) keys.push(key);
  }
  return keys;
}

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
    // Not written here (storage full or blocked): the page's own copy is behind what it meant, so the key is out of line
    // until a later write of it here works (nothing of it is sent meanwhile; its older value is never sent again for it).
    try { if (value === null) store.removeItem(key); else store.setItem(key, value); } catch (error) { if (kept) unwritten.add(key); throw error; }
    if (kept) unwritten.delete(key);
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
 * watched key (`seen`; none: not there; UNSEEN: the file's value not taken here), the watched keys it wrote that the file may not hold yet (`unsent`), and a
 * print of each value sent whose answer hasn't come back (`flight`).
 */
export const NOTE_KEY = "ozzie.device-storage.watch-note.v1";
/** The note's first form, never released: dropped at a phone's start. */
const OLD_NOTE_KEY = "ozzie.device-storage.unsent.v1";
interface Note { seen: Map<string, number>; unsent: Set<string>; flight: Map<string, string> }
/** The note as it is now; null when it can't be read just now (one that can't be parsed: empty). */
function readNote(store: Storage): Note | null {
  let raw: string | null;
  try { raw = store.getItem(NOTE_KEY); } catch { return null; }
  return noteOf(raw);
}
/** The note as `raw` holds it (none, or one that can't be parsed: empty). */
function noteOf(text: string | null): Note {
  const note: Note = { seen: new Map(), unsent: new Set(), flight: new Map() };
  try {
    const raw = JSON.parse(text ?? "{}") as { seen?: unknown; unsent?: unknown; flight?: unknown } | null;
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
/** A note that couldn't be written this session: what it says may be behind (inLine answers false from then on). */
let noteLost = false;
/** Best effort: a key the note can't keep takes the file's value at the next start. */
function writeNote(store: Storage, note: Note) {
  try {
    if (!note.seen.size && !note.unsent.size && !note.flight.size) store.removeItem(NOTE_KEY);
    else store.setItem(NOTE_KEY, JSON.stringify({ seen: Object.fromEntries(note.seen), unsent: [...note.unsent], flight: Object.fromEntries(note.flight) }));
  } catch { noteLost = true; }
}
/** A note that can't be read just now is never written over from nothing: left as it is, and counted lost (`noteLost`). */
function edit(store: Storage, change: (note: Note) => void) {
  const kept = readNote(store);
  if (!kept) { noteLost = true; return; }
  change(kept);
  writeNote(store, kept);
}
/** Notes `key` as not yet in watch.json, or no longer. */
function note(store: Storage, key: string, waiting: boolean) {
  const kept = readNote(store);
  if (!kept) { noteLost = true; return; }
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
/**
 * Tells every listener; one that couldn't take them (what it keeps couldn't be read just now) leaves them not taken here:
 * a write of them names UNSEEN (so it conflicts and the file's value is taken), and a refresh tells them again. Returns
 * whether all of them took them.
 */
function tell(keys: readonly string[]): boolean {
  if (!keys.length) return true;
  // (A listener may name which of them it couldn't take, `{ notTaken }`; otherwise all of them.)
  const failed = new Set<string>();
  for (const listener of [...listeners]) try { listener(keys); } catch (error) {
    const named = (error as { notTaken?: unknown } | null)?.notTaken;
    const ours = Array.isArray(named) ? keys.filter(k => named.includes(k)) : [];
    for (const key of ours.length ? ours : keys) failed.add(key);
  }
  if (!failed.size) return true;
  for (const key of failed) {
    untaken.add(key);
    revs.set(key, UNSEEN);
    const store = own();
    if (store) try { saw(store, key, UNSEEN, false); } catch { /* the note: as it was */ }
  }
  return false;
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
/** Keys whose last write this session the file didn't take (refused, failed, set aside, or answered with another value):
 * not in line until a later write of it is taken. */
const unsettled = new Set<string>();

/** Keys whose value from the file the page's storage couldn't take this session: not in line until one is taken. Apart
 * from `unsettled`: a take that works later leaves a write the file didn't take unsettled. */
const untaken = new Set<string>();
/**
 * The revision noted for a key whose value from the file the page couldn't take: one the file never holds (native counts
 * revisions as u64 from 1), kept in the note too, so a write of the page's names it and conflicts (the file's value is
 * taken), and a refresh or the next start takes the file's, never sending the page's copy over it.
 */
const UNSEEN = Number.MAX_SAFE_INTEGER;
/** Keys a write of the page couldn't make in its own storage this session: not in line until a later one works. */
const unwritten = new Set<string>();
/** A write of `key` that found no storage here at all (proactive.ts `browserStore`): not in line until a later one works. */
export function missedWrite(key: string) {
  if (onPhone() && watched(key)) unwritten.add(key);
}
let queue: Promise<void> = Promise.resolve();
function send(key: string, value: string | null) {
  const epoch = epochs.get(key) ?? 0;
  queued.set(key, (queued.get(key) ?? 0) + 1);
  queue = queue.then(async () => {
    try {
      if ((epochs.get(key) ?? 0) !== epoch) return;
      const store = own();
      if (store) sending(store, key, value);
      // A key whose value from the file the page couldn't take is behind here (its write may carry what the page still
      // had, a value the file let go of): it names no revision the file can hold, so it conflicts and the file's is taken.
      const expectedRev = untaken.has(key) ? UNSEEN : revs.get(key) ?? 0;
      const written = await invoke<Written>("watch_write", { key, value, expectedRev });
      // Set aside (or gone) meanwhile: the page keeps its value, still noted, and its next start copies it in again.
      if (written.outcome === "reset") {
        unsettled.add(key);
        if (store) done(store, key, false);
        return;
      }
      unsettled.delete(key);
      revs.set(key, written.rev);
      if (written.outcome === "saved") {
        untaken.delete(key);
        if (store) saw(store, key, written.rev, queued.get(key) === 1);
        return;
      }
      // The file kept another value, or a later write of it queued here is dropped now: what the page wrote didn't take,
      // so not in line until a later write of it does.
      if (written.value !== value || (queued.get(key) ?? 1) > 1) unsettled.add(key);
      epochs.set(key, epoch + 1);
      // Not taken here (no storage just now, or it couldn't write): its revision is UNSEEN, here and in the note, so a
      // refresh (or the next start) takes the file's value again, and no write of the page's older value is taken over
      // it. Still noted unsent: the next start finds the file changed and takes it.
      const notTaken = () => {
        untaken.add(key);
        revs.set(key, UNSEEN);
        if (store) try { saw(store, key, UNSEEN, false); } catch { /* the note: as it was */ }
      };
      if (!store) { notTaken(); return; }
      try {
        if (written.value === null) store.removeItem(key); else store.setItem(key, written.value);
      } catch { notTaken(); return; }
      untaken.delete(key);
      saw(store, key, written.rev, true);
      tell([key]);
    } catch {
      // Kept in the page's storage and still noted (and its print, in case the file took it): the next start sends it.
      unsettled.add(key);
    } finally {
      queued.set(key, (queued.get(key) ?? 1) - 1);
    }
  });
}
/**
 * Whether watch.json holds what the page holds of `keys`: on the Mac always; on a phone, once none of them is waiting to
 * be sent or answered (a check while Ozzie is closed reads the file, so until then it may read an older value). False
 * when that can't be read.
 */
export function inLine(keys: readonly string[]): boolean {
  if (!onPhone()) return true;
  const store = own();
  if (!store) return false;
  if (!mirroring || noteLost) return false;
  // The note read strictly, once (one that parses but isn't a note is refused too: strictNote).
  const kept = strictNote(store);
  if (!kept) return false;
  return keys.every(k => !kept.unsent.has(k) && !kept.flight.has(k) && !queued.get(k) && !unsettled.has(k) && !untaken.has(k) && !unwritten.has(k));
}
/**
 * Sends again, on a phone, the page's value of each of `keys` whose last write the file didn't take this session
 * (refused, failed, set aside, answered with another value), the page's own copy of it being current: a write the page
 * makes only when its value changes (history, marks, skips) is tried again, so a retry can bring it in line. The file's
 * revision decides as for any write.
 */
export function resendOutOfLine(keys: readonly string[]) {
  const store = own();
  if (!store || !onPhone() || !mirroring) return;
  for (const key of keys) {
    // Only a write the file didn't take: never one whose value here is behind (the file's not taken, or the page's own
    // not written here), which would send an older value over it.
    if (!watched(key) || !unsettled.has(key) || untaken.has(key) || unwritten.has(key) || queued.get(key)) continue;
    let value: string | null;
    try { value = store.getItem(key); } catch { continue; }
    note(store, key, true);
    send(key, value);
  }
}
/** As `inLine`, for every key the page keeps in watch.json: none waiting, none the file didn't take. */
export function allInLine(): boolean {
  if (!onPhone()) return true;
  const store = own();
  if (!store || !mirroring || noteLost || unsettled.size || untaken.size || unwritten.size || [...queued.values()].some(n => n > 0)) return false;
  const kept = strictNote(store);
  return Boolean(kept && !kept.unsent.size && !kept.flight.size);
}
/** The note from one read, null when it can't be read or parsed. */
function strictNote(store: Storage): Note | null {
  try {
    const raw = store.getItem(NOTE_KEY);
    if (raw !== null) { const v: unknown = JSON.parse(raw); if (!v || typeof v !== "object" || Array.isArray(v)) return null; }
    return noteOf(raw);
  } catch { return null; }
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
 * Never throws; on the Mac, nothing. Answers whether the file was read and every value it holds that the page takes
 * was taken (a key with a write of it queued is left to that write's answer; true on the Mac, false on a phone not
 * keeping the file).
 */
export function refreshDeviceStorage(): Promise<boolean> {
  const store = own();
  if (!onPhone()) return Promise.resolve(true);
  // A phone keeping no file (or not started on it yet): what the file holds isn't known here, as inLine says.
  if (!mirroring || !store) return Promise.resolve(false);
  let took = false;
  const refreshed = queue.then(async () => {
    let snapshot: Snapshot;
    try { snapshot = await invoke<Snapshot>("watch_read"); } catch { return; }
    if (!snapshot.copied) return;
    took = true;
    const entries = new Map(Object.entries(snapshot.entries));
    const changed: string[] = [];
    // A key whose value from the file couldn't be taken before is tried again, even one the file no longer holds.
    for (const key of new Set([...revs.keys(), ...entries.keys(), ...untaken].filter(watched))) {
      const entry = entries.get(key);
      const rev = entry?.rev ?? 0;
      if ((rev === (revs.get(key) ?? 0) && !untaken.has(key)) || (queued.get(key) ?? 0) > 0) continue;
      const value = entry?.value ?? null;
      // Unreadable or unwritable here just now: not in line (and taken again at the next refresh).
      try {
        // One not taken before is told again even when the page's storage holds it already (whoever keeps it in memory
        // couldn't read it then).
        const before = untaken.has(key);
        if (store.getItem(key) !== value) {
          if (value === null) store.removeItem(key); else store.setItem(key, value);
          changed.push(key);
        } else if (before) changed.push(key);
      } catch {
        // Its revision UNSEEN here and in the note too, so a write of it after a restart names no revision the file holds.
        untaken.add(key); revs.set(key, UNSEEN); took = false;
        try { saw(store, key, UNSEEN, false); } catch { /* the note: as it was */ }
        continue;
      }
      // Page and file agree on it now (a write of it the file didn't take stays unsettled).
      untaken.delete(key);
      revs.set(key, rev);
      saw(store, key, rev, true);
    }
    if (!tell(changed)) took = false;
  }).catch(() => { took = false; });
  queue = refreshed;
  return refreshed.then(() => took);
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
  // The note read as it is (one that can't be parsed: empty, every key then takes the file's value). One that can't be
  // read at all just now: no start on watch.json this time (the page keeps its own storage, as past the time limit), so
  // a later read of it never makes what the page noted before look like a write of this session.
  let first: string | null;
  try { first = store.getItem(NOTE_KEY); } catch { return; }
  const { seen, unsent, flight } = noteOf(first);
  const refused = new Set<string>();
  // Settled here (the file holds it, or the file's is taken), known in memory too: a note write lost just then (noteLost)
  // never leaves it noted as still to send, unless the page wrote it again meanwhile.
  const settled = new Map<string, string | null>();
  for (const key of unsent) {
    const entry = entries.get(key);
    const rev = entry?.rev ?? 0;
    const value = store.getItem(key);
    if ((entry?.value ?? null) === value) { saw(store, key, rev, true); settled.set(key, value); continue; }
    // (One whose take failed before, UNSEEN, is never taken for the page's own by its print: the file's value is taken.)
    if (rev !== (seen.get(key) ?? 0) && (seen.get(key) === UNSEEN || flight.get(key) !== print(entry?.value ?? null))) { done(store, key, true); settled.set(key, value); continue; }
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
    if (written.outcome === "saved") { saw(store, key, written.rev, store.getItem(key) === value); settled.set(key, value); }
    // Past the time limit the page has rendered on its own storage, which stays as it is.
    if (gaveUp()) {
      if (written.outcome === "conflict") done(store, key, false);
      return;
    }
    if (written.outcome === "conflict") { done(store, key, true); settled.set(key, value); }
    const kept = written.outcome === "conflict" ? written.value : value;
    if (kept === null) entries.delete(key); else entries.set(key, { value: kept, rev: written.rev });
  }
  if (gaveUp()) return;
  // Still noted now: a value the file refused just now (the page keeps it, and the next start sends it again), and a
  // write made while the start was under way (sent once the page has started).
  // Read as strictly as the first (one that can't be read just now: no start on watch.json this time, what the page
  // noted kept for the next start).
  let nowText: string | null;
  try { nowText = store.getItem(NOTE_KEY); } catch { return; }
  const now = noteOf(nowText);
  const waiting = new Set([...now.unsent].filter(key => !settled.has(key) || store.getItem(key) !== settled.get(key)));
  const changed: string[] = [];
  for (const key of new Set([...Object.keys(WATCHED_KEYS), ...keysOf(store), ...entries.keys()].filter(watched))) {
    const entry = entries.get(key);
    revs.set(key, entry?.rev ?? 0);
    const value = entry?.value ?? null;
    if (waiting.has(key) || store.getItem(key) === value) continue;
    // Not taken: kept as it was, its revision UNSEEN (in the note too), so a refresh or the next start takes it again.
    try { if (value === null) store.removeItem(key); else store.setItem(key, value); changed.push(key); } catch { untaken.add(key); revs.set(key, UNSEEN); }
  }
  writeNote(store, { seen: new Map([...revs].filter(([, rev]) => rev > 0)), unsent: waiting, flight: new Map([...now.flight].filter(([key]) => waiting.has(key))) });
  mirroring = true;
  // One the file refused just now is known here too (not only in the note): not in line until a write of it is taken.
  for (const key of waiting) if (refused.has(key)) unsettled.add(key); else send(key, store.getItem(key));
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

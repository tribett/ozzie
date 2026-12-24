// Where the page keeps what it remembers (device-storage.ts; docs/planning/mobile-checks-while-closed.md 2.3, slice 1):
// the web view's own storage on the Mac, exactly as before; on a phone the same, with the values a check while Ozzie is
// closed needs also kept in watch.json (core native-auth watch_file.rs), the native file's value winning. Fictional
// values only.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const ANDROID = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 };
const SETTINGS = "ozzie.settings.v1";
const SCHEDULE = "ozzie.proactive.schedule.v1";
const DECISIONS = 'ozzie.sunday-decisions.v1:["church","1001","92902197"]';
const YOUR_NAME = "ozzie.your-name.v1";

/** The web view's storage, with what a real one has that the page's code doesn't use (`length`, `key`). */
class Kept {
  readonly data = new Map<string, string>();
  constructor(entries: Record<string, string> = {}) { for (const [k, v] of Object.entries(entries)) this.data.set(k, v); }
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
}
/** watch.json as watch_file.rs keeps it, in memory: one revision counter, compare-and-set writes, one copy. */
function nativeFile(start: { copied?: boolean; entries?: Record<string, string> } = {}) {
  let last = 0;
  const entries = new Map<string, { value: string; rev: number }>();
  for (const [k, v] of Object.entries(start.entries ?? {})) entries.set(k, { value: v, rev: ++last });
  const file = {
    copied: start.copied ?? false, entries,
    snapshot: () => ({ copied: file.copied, entries: Object.fromEntries(entries) }),
    /** Another writer (a later native run) changes a key. */
    set(key: string, value: string | null) {
      if (value === null) entries.delete(key); else entries.set(key, { value, rev: ++last });
    },
    /** The file can't be parsed and is set aside: a fresh, uncopied one, its revisions starting again. */
    lose() { entries.clear(); file.copied = false; last = 0; },
  };
  invoke.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
    if (command === "watch_read") return file.snapshot();
    if (command === "watch_copy_once") {
      if (!file.copied) for (const [k, v] of Object.entries(args!.entries as Record<string, string>)) if (!entries.has(k)) entries.set(k, { value: v, rev: ++last });
      file.copied = true;
      return file.snapshot();
    }
    if (command === "watch_write") {
      const { key, value, expectedRev } = args as { key: string; value: string | null; expectedRev: number };
      if (!file.copied) return { outcome: "reset" };
      const now = entries.get(key);
      if ((now?.rev ?? 0) !== expectedRev) return { outcome: "conflict", value: now?.value ?? null, rev: now?.rev ?? 0 };
      if (value === null) { entries.delete(key); return { outcome: "saved", rev: 0 }; }
      if (now?.value === value) return { outcome: "saved", rev: now.rev };
      entries.set(key, { value, rev: ++last });
      return { outcome: "saved", rev: last };
    }
    throw new Error(`unexpected ${command}`);
  });
  return file;
}
const writes = () => invoke.mock.calls.filter(([c]) => c === "watch_write").map(([, a]) => a as { key: string; value: string | null; expectedRev: number });
/** The keys device-storage.ts noted as written but not yet in the file (its note, in the page's own storage). */
const NOTE_KEY = "ozzie.device-storage.watch-note.v1";
/** The first form of that note, never released: a phone drops it at its next start. */
const OLD_NOTE_KEY = "ozzie.device-storage.unsent.v1";
const unsentIn = (kept: Kept): string[] => [...(JSON.parse(kept.getItem(NOTE_KEY) ?? "{}") as { unsent?: string[] }).unsent ?? []].sort();

/** device-storage.ts and phone.ts as a fresh page loads them, marked as a phone's or the Mac's. */
async function page(nav: { userAgent: string; maxTouchPoints: number }, kept: Kept | null) {
  vi.resetModules();
  if (kept) vi.stubGlobal("localStorage", kept);
  const phone = await import("../src/phone.js");
  phone.markPhone({ classList: { add: () => {} } }, nav);
  return import("../src/device-storage.js");
}

// A block body: a function returned here would be run as a clean-up, and the mock is one.
beforeEach(() => { invoke.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("the keys kept in watch.json", () => {
  const fixture = JSON.parse(readFileSync(new URL("../../../core/test/watch-keys.json", import.meta.url), "utf8")) as {
    exact: Record<string, string>; prefixes: Record<string, string>;
  };

  it("are the shared list native code reads (core/test/watch-keys.json), each with who writes it", async () => {
    const { WATCHED_KEYS, WATCHED_PREFIXES } = await import("../src/device-storage.js");
    expect(WATCHED_KEYS).toEqual(fixture.exact);
    expect(WATCHED_PREFIXES).toEqual(fixture.prefixes);
  });

  it("are keys the page really keeps: native-written ones are Keeping watch's schedule, memory and What changed, and What happened's", async () => {
    const { watched, WATCHED_KEYS } = await import("../src/device-storage.js");
    const src = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
    // Each where the page reads it (the parts a check while Ozzie is closed shares are their own modules, slice 3).
    const page = ["App.tsx", "sunday-source.ts", "stored-values.ts", "church-in-use.ts", "rules-in-use.ts", "watched-services.ts", "watched-day.ts", "proactive.ts",
      "check-compare.ts", "harness-bridge.ts", "ledger-triggers.ts"].map(src).join("\n");
    for (const key of Object.keys(WATCHED_KEYS)) expect(page, key).toContain(`"${key}"`);
    const { decisionsStorageKey } = await import("../../../core/src/sunday-decisions.js");
    expect(watched(decisionsStorageKey("live", "1001", "92902197"))).toBe(true);
    expect(Object.entries(WATCHED_KEYS).filter(([, owner]) => owner === "native").map(([k]) => k).sort()).toEqual([
      "ozzie.ledger.checks.v1", "ozzie.ledger.found.v1", "ozzie.ledger.services.v1",
      "ozzie.proactive.history.v1", "ozzie.proactive.schedule.v1", "ozzie.proactive.sundays.v1", "ozzie.proactive.waiting.v1",
    ]);
    // A phone connects to Planning Center only: B1 Church's, Breeze's and Genesis's own keys stay in the page.
    const { SYSTEM_KEYS } = await import("../src/proactive.js");
    for (const key of [...Object.values(SYSTEM_KEYS).filter(k => k.includes(".system.")), "ozzie.ledger.systems.v1", "ozzie.ledger.system-parts.v1",
      "ozzie.church-system.v1", "ozzie.genesis.form-counts.v1"]) expect(watched(key), key).toBe(false);
    // The person's feedback on findings ("This isn't right", what not to flag again) is kept with the Church rules.
    expect(src("stored-values.ts")).toContain('RULES = "ozzie.rules.v1"');
    expect(readFileSync(new URL("../../../core/src/sunday-capture.ts", import.meta.url), "utf8")).toMatch(/\n {2}feedback\?: FeedbackEntry\[\];/u);
    expect(watched("ozzie.sunday-decisions.v1:")).toBe(false);
    expect(watched(YOUR_NAME)).toBe(false);
  }, 30_000); // imports the page modules that name these keys; slow when the Mac is busy
});

describe("on the Mac", () => {
  it("is the web view's own storage, as before: nothing is sent to native code, at start or on any write", async () => {
    const kept = new Kept({ [SETTINGS]: "{}", [OLD_NOTE_KEY]: "[]" });
    const storage = await page(MAC, kept);
    expect(storage.deviceStorage()).toBe(kept);
    await storage.startDeviceStorage();
    storage.deviceStorage()!.setItem(SCHEDULE, "{}");
    storage.deviceStorage()!.removeItem(SETTINGS);
    await storage.whenWritten();
    expect(invoke).not.toHaveBeenCalled();
    expect([...kept.data]).toEqual([[OLD_NOTE_KEY, "[]"], [SCHEDULE, "{}"]]);
  });

  it("is none where the page has no storage", async () => {
    const storage = await page(MAC, null);
    vi.stubGlobal("localStorage", undefined);
    expect(storage.deviceStorage()).toBeNull();
  });
});

describe("on a phone", () => {
  it("copies the page's values in once at the first start, then keeps each watched write in step, in order, with the revision last seen", async () => {
    const kept = new Kept({ [SETTINGS]: '{"organization":"1001"}', [DECISIONS]: "[]", [YOUR_NAME]: "Fictional Name", "ozzie.proactive.system.history.v1": "{}" });
    const file = nativeFile();
    const storage = await page(ANDROID, kept);
    // Before the start (the page's modules loading), the web view's storage alone: nothing is sent.
    expect(storage.deviceStorage()!.getItem(SETTINGS)).toBe('{"organization":"1001"}');
    expect(invoke).not.toHaveBeenCalled();
    const told: string[][] = [];
    storage.onStoredChange(keys => told.push([...keys]));
    await storage.startDeviceStorage();
    expect(invoke.mock.calls.map(([c]) => c)).toEqual(["watch_read", "watch_copy_once"]);
    // Only the watched keys are copied: never the person's name or a church system's keys.
    expect(invoke.mock.calls[1]![1]).toEqual({ entries: { [SETTINGS]: '{"organization":"1001"}', [DECISIONS]: "[]" } });
    expect(file.copied).toBe(true);
    expect(told).toEqual([]);

    const device = storage.deviceStorage()!;
    expect(device).not.toBe(kept);
    device.setItem(SETTINGS, '{"organization":"2002"}');
    device.setItem(SCHEDULE, '{"version":1}');
    device.setItem(YOUR_NAME, "Another Name");
    device.removeItem(DECISIONS);
    device.setItem(SCHEDULE, '{"version":1,"paused":true}');
    // The page's own storage has each at once, as before.
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002"}');
    expect(kept.getItem(YOUR_NAME)).toBe("Another Name");
    expect(device.getItem(SCHEDULE)).toBe('{"version":1,"paused":true}');
    await storage.whenWritten();
    expect(writes()).toEqual([
      { key: SETTINGS, value: '{"organization":"2002"}', expectedRev: 1 },
      { key: SCHEDULE, value: '{"version":1}', expectedRev: 0 },
      { key: DECISIONS, value: null, expectedRev: 2 },
      { key: SCHEDULE, value: '{"version":1,"paused":true}', expectedRev: 4 },
    ]);
    expect(file.snapshot().entries).toEqual({ [SETTINGS]: { value: '{"organization":"2002"}', rev: 3 }, [SCHEDULE]: { value: '{"version":1,"paused":true}', rev: 5 } });
    expect(told).toEqual([]);
  });

  it("at a later start takes the file's values, removing a watched one the file doesn't hold, and says which changed", async () => {
    const kept = new Kept({ [SETTINGS]: '{"organization":"1001"}', [SCHEDULE]: '{"old":true}', [DECISIONS]: "[1]", [YOUR_NAME]: "Fictional Name" });
    nativeFile({ copied: true, entries: { [SETTINGS]: '{"organization":"1001"}', [SCHEDULE]: '{"version":1}', "ozzie.proactive.history.v1": "[]" } });
    const storage = await page(ANDROID, kept);
    const told: string[][] = [];
    storage.onStoredChange(keys => told.push([...keys].sort()));
    await storage.startDeviceStorage();
    expect(invoke.mock.calls.map(([c]) => c)).toEqual(["watch_read"]);
    // (Beside them, device-storage.ts's own note of the revisions it saw.)
    expect(Object.fromEntries([...kept.data].filter(([k]) => k !== NOTE_KEY))).toEqual({
      [SETTINGS]: '{"organization":"1001"}', [SCHEDULE]: '{"version":1}', "ozzie.proactive.history.v1": "[]", [YOUR_NAME]: "Fictional Name",
    });
    expect(told).toEqual([[DECISIONS, "ozzie.proactive.history.v1", SCHEDULE].sort()]);
    // Its revisions are the ones the next writes name.
    storage.deviceStorage()!.setItem(SCHEDULE, '{"version":2}');
    storage.deviceStorage()!.setItem(DECISIONS, "[2]");
    await storage.whenWritten();
    expect(writes()).toEqual([{ key: SCHEDULE, value: '{"version":2}', expectedRev: 2 }, { key: DECISIONS, value: "[2]", expectedRev: 0 }]);
  });

  it("when the file holds a newer value, takes it, says so, and drops its own writes of that key made before it knew", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"run":1}' } });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    const told: string[][] = [];
    storage.onStoredChange(keys => told.push([...keys]));
    // A run while Ozzie was closed wrote the schedule after the page read it.
    file.set(SCHEDULE, '{"run":2}');
    const device = storage.deviceStorage()!;
    device.setItem(SCHEDULE, '{"run":1,"seen":true}');
    device.setItem(SCHEDULE, '{"run":1,"seen":true,"again":true}');
    device.setItem(SETTINGS, "{}");
    await storage.whenWritten();
    expect(kept.getItem(SCHEDULE)).toBe('{"run":2}');
    expect(file.snapshot().entries[SCHEDULE]).toEqual({ value: '{"run":2}', rev: 2 });
    expect(told).toEqual([[SCHEDULE]]);
    // What the page wrote didn't take: not in line until a later write of it does.
    expect(storage.inLine([SCHEDULE])).toBe(false);
    expect(storage.allInLine()).toBe(false);
    // The second write was made before the page knew: never sent over the newer value. Other keys go on as before.
    expect(writes().map(w => [w.key, w.expectedRev])).toEqual([[SCHEDULE, 1], [SETTINGS, 0]]);
    // The next write names the file's revision and is kept.
    device.setItem(SCHEDULE, '{"run":2,"seen":true}');
    await storage.whenWritten();
    expect(file.snapshot().entries[SCHEDULE]!.value).toBe('{"run":2,"seen":true}');
    expect(storage.allInLine()).toBe(true);
    // A key the file had removed: the page's storage removes it too.
    file.set(SETTINGS, null);
    device.setItem(SETTINGS, '{"organization":"1001"}');
    await storage.whenWritten();
    expect(kept.getItem(SETTINGS)).toBeNull();
    expect(told.at(-1)).toEqual([SETTINGS]);
  });

  it("starts on the page's own storage alone when native code fails, copies nothing, and tries again at the next start", async () => {
    const kept = new Kept({ [SETTINGS]: "{}" });
    invoke.mockRejectedValue("unavailable");
    let storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    storage.deviceStorage()!.setItem(SETTINGS, '{"organization":"1001"}');
    await storage.whenWritten();
    expect(invoke.mock.calls.map(([c]) => c)).toEqual(["watch_read"]);
    // The page's storage has it, noted as not yet in the file (in a key of its own, never sent).
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"1001"}');
    expect(unsentIn(kept)).toEqual([SETTINGS]);
    expect(storage.NOTE_KEY).toBe(NOTE_KEY);
    expect(storage.watched(NOTE_KEY)).toBe(false);
    // The copy itself refused (a value over its cap): still nothing kept in step.
    invoke.mockReset();
    const file = nativeFile();
    invoke.mockImplementation(async (command: string) => command === "watch_copy_once" ? Promise.reject("too-large") : file.snapshot());
    storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    expect(invoke.mock.calls.map(([c]) => c)).toEqual(["watch_read", "watch_copy_once"]);
    expect(file.copied).toBe(false);
    // The next start copies.
    invoke.mockReset();
    nativeFile();
    storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    expect(invoke.mock.calls.map(([c]) => c)).toEqual(["watch_read", "watch_copy_once"]);
    // The copy holds the page's value, so nothing is left to send; from now on writes are sent.
    expect(unsentIn(kept)).toEqual([]);
    storage.deviceStorage()!.setItem(SETTINGS, "{}");
    await storage.whenWritten();
    expect(writes()).toEqual([{ key: SETTINGS, value: "{}", expectedRev: 1 }]);
  });

  it("never leaves the page waiting: past its time limit it starts on its own storage, and a late answer changes nothing", async () => {
    vi.useFakeTimers();
    const kept = new Kept({ [SETTINGS]: "{}" });
    let answer!: (snapshot: unknown) => void;
    invoke.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    const storage = await page(ANDROID, kept);
    const started = storage.startDeviceStorage();
    await vi.advanceTimersByTimeAsync(storage.START_WAIT_MS);
    await started;
    answer({ copied: true, entries: { [SETTINGS]: '{"organization":"9009"}' } });
    await vi.runAllTimersAsync();
    expect(kept.getItem(SETTINGS)).toBe("{}");
    // Nothing is sent: the page goes on with its own storage, noting what it writes for the next start.
    storage.deviceStorage()!.setItem(SETTINGS, '{"organization":"1001"}');
    await vi.runAllTimersAsync();
    expect(invoke.mock.calls.map(([c]) => c)).toEqual(["watch_read"]);
    expect(unsentIn(kept)).toEqual([SETTINGS]);
  });

  it("a write the file refuses stays in the page's storage, and the next one names the same revision", async () => {
    const kept = new Kept();
    const file = nativeFile({ copied: true });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    invoke.mockImplementationOnce(() => Promise.reject("too-large"));
    storage.deviceStorage()!.setItem(SETTINGS, "x");
    storage.deviceStorage()!.setItem(SETTINGS, "{}");
    await storage.whenWritten();
    expect(kept.getItem(SETTINGS)).toBe("{}");
    expect(writes().map(w => w.expectedRev)).toEqual([0, 0]);
    expect(file.snapshot().entries[SETTINGS]!.value).toBe("{}");
  });
});

describe("whether watch.json holds what the page holds (inLine, for a Stop watching's forget)", () => {
  it("on the Mac, always; on a phone, only once started and none of those keys is waiting to be sent or answered", async () => {
    expect((await page(MAC, new Kept())).inLine([SETTINGS])).toBe(true);
    const kept = new Kept();
    nativeFile({ copied: true });
    const storage = await page(ANDROID, kept);
    expect(storage.inLine([SETTINGS])).toBe(false);
    await storage.startDeviceStorage();
    expect(storage.inLine([SETTINGS])).toBe(true);
    // Refused: still to send.
    invoke.mockImplementationOnce(() => Promise.reject("busy"));
    storage.deviceStorage()!.setItem(SETTINGS, "{}");
    expect(storage.inLine([SETTINGS])).toBe(false);
    await storage.whenWritten();
    expect(storage.inLine([SETTINGS])).toBe(false);
    expect(storage.inLine([YOUR_NAME])).toBe(true);
    // Sent at last: in line.
    storage.deviceStorage()!.setItem(SETTINGS, "{}");
    await storage.whenWritten();
    expect(storage.inLine([SETTINGS])).toBe(true);
  });

  it("a conflict that drops a later write queued here leaves the key out of line, even when the file holds the first value", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"run":1}' } });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    // Another writer wrote the same value the page writes first: its revision moved.
    file.set(SCHEDULE, '{"run":2}');
    const device = storage.deviceStorage()!;
    device.setItem(SCHEDULE, '{"run":2}');
    device.setItem(SCHEDULE, '{"run":3}');
    await storage.whenWritten();
    // The second write never went: the page holds the file's value, and what it wrote last didn't take.
    expect(kept.getItem(SCHEDULE)).toBe('{"run":2}');
    expect(storage.inLine([SCHEDULE])).toBe(false);
  });

  it("a file value the page couldn't take here is never sent over by resendOutOfLine; a refresh takes it", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"run":1}' } });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    // Another writer's newer value; the page writes its own, which conflicts, and taking the file's fails here.
    file.set(SCHEDULE, '{"run":2}');
    const set = kept.setItem.bind(kept);
    let failTake = false;
    kept.setItem = (k: string, v: string) => { if (failTake && k === SCHEDULE) throw new Error("full"); set(k, v); };
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":1,"seen":true}');
    failTake = true;
    await storage.whenWritten();
    failTake = false;
    expect(kept.getItem(SCHEDULE)).toBe('{"run":1,"seen":true}');
    expect(storage.inLine([SCHEDULE])).toBe(false);
    const before = writes().length;
    storage.resendOutOfLine([SCHEDULE]);
    await storage.whenWritten();
    expect(writes().length).toBe(before);
    expect(file.snapshot().entries[SCHEDULE]!.value).toBe('{"run":2}');
    // The revision seen stayed the one before: a refresh takes the file's value.
    await storage.refreshDeviceStorage();
    expect(kept.getItem(SCHEDULE)).toBe('{"run":2}');
  });

  it("a conflict whose take failed notes no newer revision as seen: the next start takes the file's value, never sends over it", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"run":1}' } });
    let storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    file.set(SCHEDULE, '{"run":2}');
    const set = kept.setItem.bind(kept);
    let failTake = false;
    kept.setItem = (k: string, v: string) => { if (failTake && k === SCHEDULE) throw new Error("full"); set(k, v); };
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":1,"seen":true}');
    failTake = true;
    await storage.whenWritten();
    failTake = false;
    expect((JSON.parse(kept.getItem(NOTE_KEY)!) as { seen?: Record<string, number> }).seen?.[SCHEDULE]).not.toBe(file.entries.get(SCHEDULE)!.rev);
    // A later write here works, but watch.json doesn't answer it before Ozzie closes.
    const real = invoke.getMockImplementation()!;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => command === "watch_write" ? Promise.reject("closed") : real(command, args));
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":3}');
    await storage.whenWritten();
    invoke.mockImplementation(real);
    storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    expect(file.entries.get(SCHEDULE)!.value).toBe('{"run":2}');
    expect(kept.getItem(SCHEDULE)).toBe('{"run":2}');
  });

  it("a removal the page couldn't make at start is made by a later refresh", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    nativeFile({ copied: true });
    const remove = kept.removeItem.bind(kept);
    let fail = true;
    kept.removeItem = (k: string) => { if (fail && k === SCHEDULE) throw new Error("busy"); remove(k); };
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    expect(kept.getItem(SCHEDULE)).toBe('{"run":1}');
    expect(storage.inLine([SCHEDULE])).toBe(false);
    fail = false;
    expect(await storage.refreshDeviceStorage()).toBe(true);
    expect(kept.getItem(SCHEDULE)).toBeNull();
    expect(storage.inLine([SCHEDULE])).toBe(true);
  });

  it("a write of a key the page couldn't take yet names no revision the file holds: the file's value is taken, not put back", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    const file = nativeFile({ copied: true });
    const remove = kept.removeItem.bind(kept);
    let fail = true;
    kept.removeItem = (k: string) => { if (fail && k === SCHEDULE) throw new Error("busy"); remove(k); };
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    fail = false;
    // Written from what the page still had, before a refresh: watch.json let it go, so it isn't put back.
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":1,"seen":true}');
    await storage.whenWritten();
    expect(file.entries.has(SCHEDULE)).toBe(false);
    expect(kept.getItem(SCHEDULE)).toBeNull();
  });

  it("a removal the page couldn't make at start stays unseen across a restart: an unanswered write of it isn't put back", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    const file = nativeFile({ copied: true });
    const remove = kept.removeItem.bind(kept);
    let fail = true;
    kept.removeItem = (k: string) => { if (fail && k === SCHEDULE) throw new Error("busy"); remove(k); };
    let storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    fail = false;
    // Written from what the page still had; watch.json doesn't answer before Ozzie closes.
    const real = invoke.getMockImplementation()!;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => command === "watch_write" ? Promise.reject("closed") : real(command, args));
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":1,"seen":true}');
    await storage.whenWritten();
    invoke.mockImplementation(real);
    storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    expect(file.entries.has(SCHEDULE)).toBe(false);
    expect(kept.getItem(SCHEDULE)).toBeNull();
  });

  it("a conflict whose take of the file's removal failed again stays unseen across a restart", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    const file = nativeFile({ copied: true });
    const remove = kept.removeItem.bind(kept);
    let fail = true;
    kept.removeItem = (k: string) => { if (fail && k === SCHEDULE) throw new Error("busy"); remove(k); };
    let storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    // Written from what the page still had: it conflicts, and taking the file's removal fails again.
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":1,"seen":true}');
    await storage.whenWritten();
    expect(file.entries.has(SCHEDULE)).toBe(false);
    fail = false;
    storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    expect(file.entries.has(SCHEDULE)).toBe(false);
    expect(kept.getItem(SCHEDULE)).toBeNull();
  });

  it("a key not taken at start isn't taken for the page's own by a removal still in flight at a quit", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    const file = nativeFile({ copied: true });
    const remove = kept.removeItem.bind(kept);
    let fail = true;
    kept.removeItem = (k: string) => { if (fail && k === SCHEDULE) throw new Error("busy"); remove(k); };
    let storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    fail = false;
    // A removal sent (its answer never comes), then a value written after it; Ozzie closes.
    const real = invoke.getMockImplementation()!;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => command === "watch_write" ? new Promise(() => {}) : real(command, args));
    storage.deviceStorage()!.removeItem(SCHEDULE);
    await Promise.resolve();
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":1,"seen":true}');
    invoke.mockImplementation(real);
    storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    expect(file.entries.has(SCHEDULE)).toBe(false);
    expect(kept.getItem(SCHEDULE)).toBeNull();
  });

  it("a start whose note can't be read just then doesn't start on watch.json, and sends nothing over it", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"page":1}', [NOTE_KEY]: JSON.stringify({ seen: { [SCHEDULE]: 1 }, unsent: [SCHEDULE], flight: {} }) });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"run":1}' } });
    file.set(SCHEDULE, '{"run":2}');
    const get = kept.getItem.bind(kept);
    let fail = 1;
    kept.getItem = (k: string) => { if (k === NOTE_KEY && fail > 0) { fail--; throw new Error("busy"); } return get(k); };
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    await storage.whenWritten();
    expect(file.entries.get(SCHEDULE)!.value).toBe('{"run":2}');
    expect(storage.inLine([SCHEDULE])).toBe(false);
  });

  it("a key whose listener can't take it is not taken here: not in line, a write of it conflicts, and a refresh tells it again", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"page":1}' });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"page":1}' } });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    expect(storage.inLine([SCHEDULE])).toBe(true);
    // The file changes (a closed run); the page's listener can't read what it keeps just then.
    file.set(SCHEDULE, '{"run":2}');
    let refuse = true;
    const told: string[][] = [];
    storage.onStoredChange(keys => { told.push([...keys]); if (refuse) throw new Error("busy"); });
    expect(await storage.refreshDeviceStorage()).toBe(false);
    expect(storage.inLine([SCHEDULE])).toBe(false);
    // A write of the page's (from what it held before) names no revision the file holds: the file's value is kept and taken.
    invoke.mockClear();
    storage.deviceStorage()!.setItem(SCHEDULE, '{"page":3}');
    await storage.whenWritten();
    expect(writes().map(w => w.expectedRev)).toEqual([Number.MAX_SAFE_INTEGER]);
    expect(file.entries.get(SCHEDULE)!.value).toBe('{"run":2}');
    expect(kept.getItem(SCHEDULE)).toBe('{"run":2}');
    // Told again at the next refresh, even though the page's storage holds the file's value by then.
    refuse = false;
    told.length = 0;
    expect(await storage.refreshDeviceStorage()).toBe(true);
    expect(told.flat()).toContain(SCHEDULE);
    // The page's write the file didn't take keeps it out of line until one of its later writes is taken, naming the file's
    // revision now.
    expect(storage.inLine([SCHEDULE])).toBe(false);
    invoke.mockClear();
    storage.deviceStorage()!.setItem(SCHEDULE, '{"page":4}');
    await storage.whenWritten();
    expect(writes().map(w => w.expectedRev)).toEqual([file.entries.get(SCHEDULE)!.rev - 1]);
    expect(file.entries.get(SCHEDULE)!.value).toBe('{"page":4}');
    expect(storage.inLine([SCHEDULE])).toBe(true);
  });

  it("a listener that names the keys it couldn't take leaves only those not taken here", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"page":1}', [SETTINGS]: '{"organization":"1001"}' });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"page":1}', [SETTINGS]: '{"organization":"1001"}' } });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    file.set(SCHEDULE, '{"run":2}');
    file.set(SETTINGS, '{"organization":"1001","x":1}');
    storage.onStoredChange(keys => { if (keys.includes(SCHEDULE)) throw { notTaken: [SCHEDULE] }; });
    expect(await storage.refreshDeviceStorage()).toBe(false);
    expect(storage.inLine([SCHEDULE])).toBe(false);
    expect(storage.inLine([SETTINGS])).toBe(true);
  });

  it("a listener that names none of the keys (or an empty list) leaves all of them not taken", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"page":1}', [SETTINGS]: '{"organization":"1001"}' });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"page":1}', [SETTINGS]: '{"organization":"1001"}' } });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    file.set(SCHEDULE, '{"run":2}');
    file.set(SETTINGS, '{"organization":"1001","x":1}');
    storage.onStoredChange(() => { throw { notTaken: [] }; });
    expect(await storage.refreshDeviceStorage()).toBe(false);
    expect(storage.inLine([SCHEDULE])).toBe(false);
    expect(storage.inLine([SETTINGS])).toBe(false);
  });

  it("a note that can't be read just then is never written over from nothing", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"page":1}', [SETTINGS]: '{"organization":"1001"}' });
    nativeFile({ copied: true, entries: { [SCHEDULE]: '{"page":1}', [SETTINGS]: '{"organization":"1001"}' } });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    const before = kept.getItem(NOTE_KEY);
    expect(before).toContain(SETTINGS);
    const get = kept.getItem.bind(kept);
    kept.getItem = (k: string) => { if (k === NOTE_KEY) throw new Error("busy"); return get(k); };
    storage.deviceStorage()!.setItem(SCHEDULE, '{"page":2}');
    await storage.whenWritten();
    kept.getItem = get;
    expect(kept.getItem(NOTE_KEY)).toBe(before);
    expect(storage.inLine([SCHEDULE])).toBe(false);
  });

  it("a refresh that can't put a key in the page's storage notes it UNSEEN, so a write after a restart conflicts", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"page":1}' });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"page":1}' } });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    file.set(SCHEDULE, null);
    const remove = kept.removeItem.bind(kept);
    kept.removeItem = (k: string) => { if (k === SCHEDULE) throw new Error("busy"); remove(k); };
    expect(await storage.refreshDeviceStorage()).toBe(false);
    kept.removeItem = remove;
    expect((JSON.parse(kept.getItem(NOTE_KEY)!) as { seen: Record<string, number> }).seen[SCHEDULE]).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("a start whose note can't be read the second time doesn't start on watch.json either", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"page":1}', [NOTE_KEY]: JSON.stringify({ seen: { [SCHEDULE]: 1 }, unsent: [SCHEDULE], flight: {} }) });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"run":1}' } });
    // The page's own write is refused at start (kept, noted), then the note can't be read just then.
    const real = invoke.getMockImplementation()!;
    let failNext = false;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "watch_write") { failNext = true; return Promise.reject("busy"); }
      return real(command, args);
    });
    const get = kept.getItem.bind(kept);
    kept.getItem = (k: string) => { if (k === NOTE_KEY && failNext) { failNext = false; throw new Error("busy"); } return get(k); };
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    invoke.mockImplementation(real);
    expect(kept.getItem(SCHEDULE)).toBe('{"page":1}');
    expect(file.entries.get(SCHEDULE)!.value).toBe('{"run":1}');
    expect(storage.inLine([SCHEDULE])).toBe(false);
    expect((JSON.parse(kept.getItem(NOTE_KEY)!) as { unsent: string[] }).unsent).toContain(SCHEDULE);
  });

  it("a start that can't write its note never sends again a value it settled to take the file's", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"page":1}', [NOTE_KEY]: JSON.stringify({ seen: { [SCHEDULE]: 1 }, unsent: [SCHEDULE], flight: {} }) });
    const file = nativeFile({ copied: true, entries: { [SCHEDULE]: '{"run":1}' } });
    file.set(SCHEDULE, '{"run":2}');
    const set = kept.setItem.bind(kept);
    kept.setItem = (k: string, v: string) => { if (k === NOTE_KEY) throw new Error("full"); set(k, v); };
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    await storage.whenWritten();
    expect(file.entries.get(SCHEDULE)!.value).toBe('{"run":2}');
    expect(kept.getItem(SCHEDULE)).toBe('{"run":2}');
  });

  it("a write that found no storage here keeps its key out of line until a later one works", async () => {
    const kept = new Kept();
    nativeFile({ copied: true });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    storage.missedWrite(SCHEDULE);
    expect(storage.inLine([SCHEDULE])).toBe(false);
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":1}');
    await storage.whenWritten();
    expect(storage.inLine([SCHEDULE])).toBe(true);
  });

  it("a refresh on a phone keeping no file answers false", async () => {
    const kept = new Kept();
    nativeFile({ copied: true });
    const storage = await page(ANDROID, kept);
    expect(await storage.refreshDeviceStorage()).toBe(false);
  });

  it("a refresh answers false when watch.json can't be read, or a value can't be taken", async () => {
    const kept = new Kept();
    const file = nativeFile({ copied: true });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    const real = invoke.getMockImplementation()!;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => command === "watch_read" ? Promise.reject("busy") : real(command, args));
    expect(await storage.refreshDeviceStorage()).toBe(false);
    invoke.mockImplementation(real);
    file.set(SCHEDULE, '{"run":5}');
    const set = kept.setItem.bind(kept);
    kept.setItem = (k: string, v: string) => { if (k === SCHEDULE) throw new Error("full"); set(k, v); };
    expect(await storage.refreshDeviceStorage()).toBe(false);
    kept.setItem = set;
    expect(await storage.refreshDeviceStorage()).toBe(true);
    expect(kept.getItem(SCHEDULE)).toBe('{"run":5}');
  });

  it("after a refused write, a later one the page couldn't make in its own storage isn't resent with the older value", async () => {
    const kept = new Kept();
    nativeFile({ copied: true });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    const real = invoke.getMockImplementation()!;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => command === "watch_write" ? Promise.reject("busy") : real(command, args));
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":1}');
    await storage.whenWritten();
    invoke.mockImplementation(real);
    const set = kept.setItem.bind(kept);
    kept.setItem = (k: string, v: string) => { if (k === SCHEDULE) throw new Error("full"); set(k, v); };
    expect(() => storage.deviceStorage()!.setItem(SCHEDULE, '{"run":2}')).toThrow();
    // What the page meant is run 2; its own copy still says run 1, which is never sent again for it.
    const before = writes().length;
    storage.resendOutOfLine([SCHEDULE]);
    await storage.whenWritten();
    expect(writes().length).toBe(before);
    expect(storage.inLine([SCHEDULE])).toBe(false);
    kept.setItem = set;
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":3}');
    await storage.whenWritten();
    expect(writes().filter(w => w.key === SCHEDULE).at(-1)?.value).toBe('{"run":3}');
    expect(storage.inLine([SCHEDULE])).toBe(true);
  });

  it("a key the file refused is sent again by resendOutOfLine, and is in line once taken", async () => {
    const kept = new Kept();
    nativeFile({ copied: true });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    const real = invoke.getMockImplementation()!;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => command === "watch_write" ? Promise.reject("busy") : real(command, args));
    storage.deviceStorage()!.setItem(SCHEDULE, '{"run":1}');
    await storage.whenWritten();
    expect(storage.inLine([SCHEDULE])).toBe(false);
    // Nothing more of it is written by the page; sent again, the file takes it.
    invoke.mockImplementation(real);
    storage.resendOutOfLine([SCHEDULE, SETTINGS]);
    expect(writes().filter(w => w.key === SETTINGS)).toEqual([]);
    await storage.whenWritten();
    expect(writes().filter(w => w.key === SCHEDULE).at(-1)?.value).toBe('{"run":1}');
    expect(storage.inLine([SCHEDULE])).toBe(true);
  });

  it("not when its note can't be read, nor once a write the file refused couldn't be noted", async () => {
    const kept = new Kept();
    nativeFile({ copied: true });
    const storage = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    expect(storage.inLine([SETTINGS])).toBe(true);
    kept.setItem(NOTE_KEY, "{not json");
    expect(storage.inLine([SETTINGS])).toBe(false);
    // One that parses but isn't a note.
    kept.setItem(NOTE_KEY, "[]");
    expect(storage.inLine([SETTINGS])).toBe(false);
    kept.removeItem(NOTE_KEY);
    expect(storage.inLine([SETTINGS])).toBe(true);
    // The note can't be written, and the file refuses the write: the page can't know it from the note.
    const set = kept.setItem.bind(kept);
    kept.setItem = (k: string, v: string) => { if (k === NOTE_KEY) throw new Error("full"); set(k, v); };
    invoke.mockImplementationOnce(() => Promise.reject("busy"));
    storage.deviceStorage()!.setItem(SETTINGS, "{}");
    await storage.whenWritten();
    expect(storage.inLine([SETTINGS])).toBe(false);
  });
});

// What the page wrote that the file may not hold yet (review of slice 1): a change made in a session whose start failed,
// or a write still waiting when the phone closed the page, would otherwise lose to the file's older value at the next
// start. Such keys are noted in the page's own storage, with the revision the page last saw of each key. At the next
// start a noted key whose revision in the file is still that one is sent (the file holds only the page's own older
// write); one whose revision moved takes the file's value (another writer changed it), the page's keys and the native
// side's alike.
describe("on a phone, what the page wrote that watch.json may not hold yet", () => {
  const HISTORY = "ozzie.proactive.history.v1";
  const MEMORY = "ozzie.proactive.sundays.v1";
  /** One page load on the phone, its start, and what it told. */
  async function session(kept: Kept) {
    invoke.mockClear();
    const storage = await page(ANDROID, kept);
    const told: string[][] = [];
    storage.onStoredChange(keys => told.push([...keys].sort()));
    await storage.startDeviceStorage();
    return { storage, told, device: storage.deviceStorage()! };
  }
  /** A first good start copies `kept` in; the page then knows each key's revision. Returns the file and its answers. */
  async function copiedIn(kept: Kept) {
    const file = nativeFile();
    const real = invoke.getMockImplementation()!;
    await session(kept);
    expect(file.copied).toBe(true);
    return { file, real };
  }
  /** A page load whose start fails: native code doesn't answer. */
  async function failedStart(kept: Kept) {
    invoke.mockRejectedValue("unavailable");
    return session(kept);
  }

  it("a setting changed in a session whose start failed is sent at the next good start, over the file's older value", async () => {
    const kept = new Kept({ [SETTINGS]: '{"organization":"1001"}', [DECISIONS]: "[1]" });
    const { file, real } = await copiedIn(kept);
    const failed = await failedStart(kept);
    failed.device.setItem(SETTINGS, '{"organization":"2002"}');
    failed.device.removeItem(DECISIONS);
    await failed.storage.whenWritten();
    expect(writes()).toEqual([]);

    invoke.mockImplementation(real);
    const good = await session(kept);
    const revs = { [SETTINGS]: file.snapshot().entries[SETTINGS]?.rev, [DECISIONS]: 0 };
    expect(writes().sort((a, b) => a.key.localeCompare(b.key))).toEqual([
      { key: DECISIONS, value: null, expectedRev: 2 },
      { key: SETTINGS, value: '{"organization":"2002"}', expectedRev: 1 },
    ].sort((a, b) => a.key.localeCompare(b.key)));
    expect(revs[SETTINGS]).toBe(3);
    expect(file.snapshot().entries).toEqual({ [SETTINGS]: { value: '{"organization":"2002"}', rev: 3 } });
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002"}');
    expect(kept.getItem(DECISIONS)).toBeNull();
    expect(good.told).toEqual([]);
    expect(unsentIn(kept)).toEqual([]);
    // A write the file confirms leaves nothing to send at the next start.
    good.device.setItem(SETTINGS, '{"organization":"2002","more":1}');
    await good.storage.whenWritten();
    expect(unsentIn(kept)).toEqual([]);
    await session(kept);
    expect(invoke.mock.calls.map(([c]) => c)).toEqual(["watch_read"]);
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002","more":1}');
  });

  it("the native side's keys written in a session whose start failed keep the page's newer values too: nothing rolls back", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}', [HISTORY]: '{"entries":[1]}', [MEMORY]: '{"sundays":1}' });
    const { file, real } = await copiedIn(kept);
    const failed = await failedStart(kept);
    failed.device.setItem(SCHEDULE, '{"run":2}');
    failed.device.setItem(HISTORY, '{"entries":[2,1]}');
    failed.device.setItem(MEMORY, '{"sundays":2}');

    invoke.mockImplementation(real);
    const good = await session(kept);
    expect(writes().map(w => [w.key, w.value]).sort()).toEqual([[HISTORY, '{"entries":[2,1]}'], [MEMORY, '{"sundays":2}'], [SCHEDULE, '{"run":2}']].sort());
    for (const [key, value] of [[SCHEDULE, '{"run":2}'], [HISTORY, '{"entries":[2,1]}'], [MEMORY, '{"sundays":2}']] as const) {
      expect(kept.getItem(key), key).toBe(value);
      expect(file.snapshot().entries[key]!.value, key).toBe(value);
    }
    // Nothing the page keeps in memory went back, so nothing is read again (Keeping watch would report it once more).
    expect(good.told).toEqual([]);
    expect(unsentIn(kept)).toEqual([]);
  });

  it("a write still waiting when the phone closed the page is sent at the next start", async () => {
    const kept = new Kept({ [SETTINGS]: '{"organization":"1001"}', [MEMORY]: '{"sundays":1}' });
    const { file, real } = await copiedIn(kept);
    const first = await session(kept);
    // The phone closes the page before the writes are answered.
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => command === "watch_write" ? new Promise(() => {}) : real(command, args));
    first.device.setItem(SETTINGS, '{"organization":"2002"}');
    first.device.setItem(MEMORY, '{"sundays":2}');
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    expect(file.snapshot().entries[SETTINGS]!.value).toBe('{"organization":"1001"}');

    invoke.mockImplementation(real);
    const next = await session(kept);
    expect(writes().map(w => [w.key, w.value, w.expectedRev]).sort()).toEqual([[MEMORY, '{"sundays":2}', 2], [SETTINGS, '{"organization":"2002"}', 1]].sort());
    expect(file.snapshot().entries[SETTINGS]!.value).toBe('{"organization":"2002"}');
    expect(file.snapshot().entries[MEMORY]!.value).toBe('{"sundays":2}');
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002"}');
    expect(next.told).toEqual([]);
  });

  it("a key another writer changed meanwhile takes the file's value, the native side's and the page's alike", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}', [SETTINGS]: '{"organization":"1001"}', [MEMORY]: '{"sundays":1}' });
    const { file, real } = await copiedIn(kept);
    const failed = await failedStart(kept);
    failed.device.setItem(SCHEDULE, '{"run":1,"seen":true}');
    failed.device.setItem(SETTINGS, '{"organization":"2002"}');
    failed.device.setItem(MEMORY, '{"sundays":2}');
    // A run while Ozzie was closed wrote the schedule, and the settings changed in the file too: their revisions moved.
    file.set(SCHEDULE, '{"run":2}');
    file.set(SETTINGS, '{"organization":"3003"}');

    invoke.mockImplementation(real);
    const good = await session(kept);
    expect(writes().map(w => w.key)).toEqual([MEMORY]);
    expect(kept.getItem(SCHEDULE)).toBe('{"run":2}');
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"3003"}');
    expect(kept.getItem(MEMORY)).toBe('{"sundays":2}');
    expect(good.told).toEqual([[SCHEDULE, SETTINGS].sort()]);
    expect(unsentIn(kept)).toEqual([]);
  });

  it("when the file's value changes between the page's read and its push, the push loses: the file's value is kept", async () => {
    const kept = new Kept({ [SETTINGS]: '{"organization":"1001"}' });
    const { file, real } = await copiedIn(kept);
    const failed = await failedStart(kept);
    failed.device.setItem(SETTINGS, '{"organization":"2002"}');

    // A run while Ozzie was closed writes the setting between the page's read and its push.
    let raced = false;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "watch_write" && !raced) { raced = true; file.set(SETTINGS, '{"organization":"3003"}'); }
      return real(command, args);
    });
    const good = await session(kept);
    expect(writes()).toEqual([{ key: SETTINGS, value: '{"organization":"2002"}', expectedRev: 1 }]);
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"3003"}');
    expect(file.snapshot().entries[SETTINGS]).toEqual({ value: '{"organization":"3003"}', rev: 2 });
    expect(good.told).toEqual([[SETTINGS]]);
    expect(unsentIn(kept)).toEqual([]);
    // Its revision is the one the next write names.
    good.device.setItem(SETTINGS, '{"organization":"3003","more":1}');
    await good.storage.whenWritten();
    expect(writes().at(-1)).toEqual({ key: SETTINGS, value: '{"organization":"3003","more":1}', expectedRev: 2 });
  });

  it("a push the file refuses leaves the page's value in place, still to send, and the next start sends it", async () => {
    const kept = new Kept({ [SETTINGS]: '{"organization":"1001"}' });
    const { file, real } = await copiedIn(kept);
    const failed = await failedStart(kept);
    failed.device.setItem(SETTINGS, '{"organization":"2002"}');

    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => command === "watch_write" ? Promise.reject("too-large") : real(command, args));
    const refused = await session(kept);
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002"}');
    expect(unsentIn(kept)).toEqual([SETTINGS]);
    expect(refused.told).toEqual([]);
    // Known in memory too, not only in the note: a note read that fails later can't put it in line.
    expect(refused.storage.inLine([SETTINGS])).toBe(false);
    const note = kept.getItem(NOTE_KEY)!;
    kept.removeItem(NOTE_KEY);
    expect(refused.storage.inLine([SETTINGS])).toBe(false);
    expect(refused.storage.allInLine()).toBe(false);
    kept.setItem(NOTE_KEY, note);

    invoke.mockImplementation(real);
    await session(kept);
    expect(file.snapshot().entries[SETTINGS]!.value).toBe('{"organization":"2002"}');
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002"}');
    expect(unsentIn(kept)).toEqual([]);
  });

  it("past its time limit the start changes nothing in the page's storage, even when a push is answered later", async () => {
    const kept = new Kept({ [SETTINGS]: '{"organization":"1001"}', [SCHEDULE]: '{"run":1}' });
    const { file, real } = await copiedIn(kept);
    const failed = await failedStart(kept);
    failed.device.setItem(SETTINGS, '{"organization":"2002"}');
    file.set(SCHEDULE, '{"run":2}');

    vi.useFakeTimers();
    let refuse!: (why: string) => void;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) =>
      command === "watch_write" ? new Promise((_, reject) => { refuse = reject; }) : real(command, args));
    invoke.mockClear();
    const storage = await page(ANDROID, kept);
    const started = storage.startDeviceStorage();
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(storage.START_WAIT_MS);
    await started;
    // The page has rendered on its own storage; the push is answered afterwards.
    refuse("unavailable");
    await vi.runAllTimersAsync();
    expect(kept.getItem(SCHEDULE)).toBe('{"run":1}');
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002"}');
    // The page goes on noting its writes for the next start, sending none.
    storage.deviceStorage()!.setItem(SETTINGS, '{"organization":"2002","more":1}');
    await vi.runAllTimersAsync();
    expect(writes()).toHaveLength(1);
    expect(unsentIn(kept)).toEqual([SETTINGS]);
  });

  it("a write made while the start is under way is sent once the page has started, not left for the next start", async () => {
    const kept = new Kept({ [SETTINGS]: '{"organization":"1001"}', [DECISIONS]: "[1]" });
    const { file, real } = await copiedIn(kept);
    const failed = await failedStart(kept);
    failed.device.setItem(DECISIONS, "[2]");

    let answer!: () => void;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) =>
      command === "watch_write" && (args as { key: string }).key === DECISIONS ? new Promise(resolve => { answer = () => resolve(real(command, args)); }) : real(command, args));
    invoke.mockClear();
    const storage = await page(ANDROID, kept);
    const started = storage.startDeviceStorage();
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    storage.deviceStorage()!.setItem(SETTINGS, '{"organization":"2002"}');
    answer();
    await started;
    await storage.whenWritten();
    expect(writes().map(w => [w.key, w.value, w.expectedRev])).toEqual([[DECISIONS, "[2]", 2], [SETTINGS, '{"organization":"2002"}', 1]]);
    expect(file.snapshot().entries[SETTINGS]!.value).toBe('{"organization":"2002"}');
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002"}');
    expect(unsentIn(kept)).toEqual([]);
  });

  it("a write the file answers reset (it was set aside meanwhile) keeps the page's value, and the next start copies it in", async () => {
    const kept = new Kept({ [SETTINGS]: '{"organization":"1001"}', [DECISIONS]: "[1]" });
    const { file } = await copiedIn(kept);
    const open = await session(kept);
    file.lose();
    open.device.setItem(SETTINGS, '{"organization":"2002"}');
    open.device.removeItem(DECISIONS);
    await open.storage.whenWritten();
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002"}');
    expect(unsentIn(kept)).toEqual([DECISIONS, SETTINGS].sort());
    expect(open.told).toEqual([]);

    const next = await session(kept);
    expect(invoke.mock.calls.map(([c]) => c)).toEqual(["watch_read", "watch_copy_once"]);
    expect(file.snapshot().entries).toEqual({ [SETTINGS]: { value: '{"organization":"2002"}', rev: 1 } });
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002"}');
    expect(kept.getItem(DECISIONS)).toBeNull();
    expect(next.told).toEqual([]);
    expect(unsentIn(kept)).toEqual([]);
  });

  it("a push at start the file answers reset leaves the page on its own storage, and the next start copies it in", async () => {
    const kept = new Kept({ [SETTINGS]: '{"organization":"1001"}', [SCHEDULE]: '{"run":1}' });
    const { file, real } = await copiedIn(kept);
    const failed = await failedStart(kept);
    failed.device.setItem(SETTINGS, '{"organization":"2002"}');
    file.set(SCHEDULE, '{"run":2}');

    // The file is set aside between the page's read and its push.
    let lost = false;
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "watch_write" && !lost) { lost = true; file.lose(); }
      return real(command, args);
    });
    const reset = await session(kept);
    expect(writes()).toHaveLength(1);
    expect(kept.getItem(SETTINGS)).toBe('{"organization":"2002"}');
    expect(kept.getItem(SCHEDULE)).toBe('{"run":1}');
    expect(reset.told).toEqual([]);
    expect(unsentIn(kept)).toEqual([SETTINGS]);
    // Not started: a later write is noted, not sent.
    reset.device.setItem(SCHEDULE, '{"run":1,"seen":true}');
    await reset.storage.whenWritten();
    expect(writes()).toHaveLength(1);

    invoke.mockImplementation(real);
    const next = await session(kept);
    expect(invoke.mock.calls.map(([c]) => c)).toEqual(["watch_read", "watch_copy_once"]);
    expect(file.snapshot().entries[SETTINGS]!.value).toBe('{"organization":"2002"}');
    expect(file.snapshot().entries[SCHEDULE]!.value).toBe('{"run":1,"seen":true}');
    expect(next.told).toEqual([]);
    expect(unsentIn(kept)).toEqual([]);
  });

  it("a key pushed at a start that then gave up keeps the page's later write at the next good start (round 2, N1)", async () => {
    const MEMORY_1 = '{"sundays":1}', MEMORY_2 = '{"sundays":2}', MEMORY_3 = '{"sundays":3}';
    const kept = new Kept({ [MEMORY]: MEMORY_1, [SCHEDULE]: '{"run":1}' });
    const { file, real } = await copiedIn(kept);
    // 1. A session whose start failed: both keys written, noted.
    const failed = await failedStart(kept);
    failed.device.setItem(MEMORY, MEMORY_2);
    failed.device.setItem(SCHEDULE, '{"run":2}');

    // 2. A start that pushes the memory, then gives up waiting on the schedule's push.
    vi.useFakeTimers();
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) =>
      command === "watch_write" && (args as { key: string }).key === SCHEDULE ? new Promise(() => {}) : real(command, args));
    invoke.mockClear();
    const gaveUp = await page(ANDROID, kept);
    const started = gaveUp.startDeviceStorage();
    await vi.waitFor(() => expect(writes()).toHaveLength(2));
    await vi.advanceTimersByTimeAsync(gaveUp.START_WAIT_MS);
    await started;
    vi.useRealTimers();
    expect(file.snapshot().entries[MEMORY]!.value).toBe(MEMORY_2);

    // 3. Another session whose start fails writes the memory again.
    const again = await failedStart(kept);
    again.device.setItem(MEMORY, MEMORY_3);

    // 4. The next good start keeps it: the file's revision is the one the page's own push gave.
    invoke.mockImplementation(real);
    const good = await session(kept);
    expect(writes().map(w => [w.key, w.value]).sort()).toEqual([[MEMORY, MEMORY_3], [SCHEDULE, '{"run":2}']].sort());
    expect(kept.getItem(MEMORY)).toBe(MEMORY_3);
    expect(file.snapshot().entries[MEMORY]!.value).toBe(MEMORY_3);
    expect(kept.getItem(SCHEDULE)).toBe('{"run":2}');
    expect(good.told).toEqual([]);
    expect(unsentIn(kept)).toEqual([]);
  });

  it("a write the file saved but whose answer was lost at close is still the page's own: a newer one written after it is kept (round 2, N2)", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}', [DECISIONS]: "[1]" });
    const { file, real } = await copiedIn(kept);
    const open = await session(kept);
    // The file saves each write, but the phone closes the page before either answer comes back; newer values follow.
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command !== "watch_write") return real(command, args);
      void real(command, args);
      return new Promise(() => {});
    });
    open.device.setItem(SCHEDULE, '{"run":2}');
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    open.device.setItem(SCHEDULE, '{"run":3}');
    expect(file.snapshot().entries[SCHEDULE]).toEqual({ value: '{"run":2}', rev: 3 });

    invoke.mockImplementation(real);
    const next = await session(kept);
    expect(writes()).toEqual([{ key: SCHEDULE, value: '{"run":3}', expectedRev: 3 }]);
    expect(kept.getItem(SCHEDULE)).toBe('{"run":3}');
    expect(file.snapshot().entries[SCHEDULE]!.value).toBe('{"run":3}');
    expect(next.told).toEqual([]);
    expect(unsentIn(kept)).toEqual([]);

    // A removal whose answer was lost the same way, with the key written again after it.
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command !== "watch_write") return real(command, args);
      void real(command, args);
      return new Promise(() => {});
    });
    next.device.removeItem(DECISIONS);
    await vi.waitFor(() => expect(writes()).toHaveLength(2));
    next.device.setItem(DECISIONS, "[2]");
    expect(file.snapshot().entries[DECISIONS]).toBeUndefined();
    invoke.mockImplementation(real);
    await session(kept);
    expect(kept.getItem(DECISIONS)).toBe("[2]");
    expect(file.snapshot().entries[DECISIONS]!.value).toBe("[2]");
  });

  it("a write whose answer was lost, then changed by another writer, takes the other writer's value", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    const { file, real } = await copiedIn(kept);
    const open = await session(kept);
    invoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command !== "watch_write") return real(command, args);
      void real(command, args);
      return new Promise(() => {});
    });
    open.device.setItem(SCHEDULE, '{"run":2}');
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    open.device.setItem(SCHEDULE, '{"run":3}');
    // A run while Ozzie was closed wrote the schedule after the page's write landed.
    file.set(SCHEDULE, '{"run":9}');

    invoke.mockImplementation(real);
    const next = await session(kept);
    expect(writes()).toEqual([]);
    expect(kept.getItem(SCHEDULE)).toBe('{"run":9}');
    expect(next.told).toEqual([[SCHEDULE]]);
    expect(unsentIn(kept)).toEqual([]);
  });

  it("keeps, after a start, only the prints of keys still noted (round 3, Low)", async () => {
    const kept = new Kept({ [SCHEDULE]: '{"run":1}' });
    await copiedIn(kept);
    // A print left for a key that isn't noted (noting it failed near the storage limit, and its send errored).
    const note = JSON.parse(kept.getItem(NOTE_KEY)!) as Record<string, unknown>;
    kept.setItem(NOTE_KEY, JSON.stringify({ ...note, unsent: [], flight: { [SCHEDULE]: "9:abcdef01" } }));
    await session(kept);
    const after = JSON.parse(kept.getItem(NOTE_KEY) ?? "{}") as { flight?: Record<string, string> };
    expect(after.flight ?? {}).toEqual({});
  });

  it("drops the note's first form, never released, at a phone's start, whether or not the start succeeds", async () => {
    const kept = new Kept({ [SETTINGS]: "{}", [OLD_NOTE_KEY]: `["${SETTINGS}"]` });
    await failedStart(kept);
    expect(kept.getItem(OLD_NOTE_KEY)).toBeNull();
    kept.setItem(OLD_NOTE_KEY, "[]");
    nativeFile();
    await session(kept);
    expect(kept.getItem(OLD_NOTE_KEY)).toBeNull();
  });
});

describe("on a phone, what a check while Ozzie was closed wrote", () => {
  const SETTLED = { clientId: "", organization: "1001", serviceTypeId: "1500", planId: "92902197" };
  const FIRST = "2026-11-20T15:00:00.000Z";
  /**
   * A phone's page with Keeping watch over watch.json, and native code's closed run beside it (closed-run.ts runOf, as
   * the engine answers natively). `hold`: the page's next check waits (for the turn a closed run holds) until `go`.
   */
  async function phonePage() {
    const { captureAt, decline } = await import("../engine/closed-cases.js");
    const { runOf } = await import("../engine/closed-run.js");
    const file = nativeFile();
    const storage = await page(ANDROID, new Kept({ [SETTINGS]: JSON.stringify(SETTLED) }));
    await storage.startDeviceStorage();
    const { createProactive, reloadWhenStored } = await import("../src/proactive.js");
    const { sundayProblem } = await import("../src/sunday-source.js");
    const device = storage.deviceStorage()!;
    const at = { now: FIRST };
    /** Native code's notices on this phone: each shown, and the last held notice shown (held_notice.rs), which answers a
     *  second release of it as sent, showing nothing. */
    const native = { shown: 0, last: null as string | null };
    const show = (held?: string) => {
      if (held && held === native.last) return;
      native.shown++;
      if (held) native.last = held;
    };
    const notify = vi.fn(async (options?: { held?: string }) => { show(options?.held); });
    const onChanges = vi.fn((changes: unknown, about: { told?: boolean }) => { void changes; void about; });
    const refresh = vi.fn(() => storage.refreshDeviceStorage());
    let held: { wait: Promise<void>; go: () => void } | null = null;
    let failure: unknown = null;
    const p = createProactive({ store: { get: k => device.getItem(k), set: (k, v) => device.setItem(k, v) }, now: () => at.now, timeZone: () => "America/Chicago",
      check: async () => {
        const read = captureAt(at.now, at.now === FIRST ? undefined : decline);
        if (held) await held.wait;
        if (failure) throw failure;
        return read;
      },
      notify, problem: sundayProblem, timers: { setInterval: () => 0, clearInterval: () => {} }, phone: () => true, refresh });
    reloadWhenStored([p]);
    p.start({ context: () => ({ settings: SETTLED, rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 },
      status: { state: "connected", organization: "1001", checked_at_ms: null, source: "", problem: null } }), onStatus: () => {}, onCapture: () => {}, onChanges });
    const values = () => Object.fromEntries(Object.entries(file.snapshot().entries).map(([k, e]) => [k, e.value]));
    return {
      storage, file, p, at, notify, onChanges, refresh, native,
      hold() { let go = () => {}; const wait = new Promise<void>(r => { go = r; }); held = { wait, go }; },
      go() { held?.go(); held = null; },
      /** The page's next checks fail with `error` (null: they read again). */
      failWith(error: unknown) { failure = error; },
      /**
       * Native code's run, now: it finds the change, tells it (its notice shown through native code), and writes what it
       * kept; `late`: its write is left for `write()`, as when it lands just after the page read watch.json.
       */
      closedRun(releaseOnly = false, late = false) {
        const input = { device: "android" as const, values: values(), now: at.now, timeZone: "America/Chicago", church: "1001", startedAt: at.now,
          reads: releaseOnly ? [] : [{ serviceTypeId: "1500", planId: "92902197", main: true, capture: captureAt(at.now, decline) }],
          ...(releaseOnly ? { releaseOnly, latest: { 92902197: captureAt(at.now, decline) } } : {}) };
        for (const notice of runOf(input).notices) show(notice.held);
        const run = runOf({ ...input, delivered: ["sent"] });
        const write = () => { for (const [key, value] of Object.entries(run.writes)) file.set(key, value); };
        if (!late) write();
        return { ...run, write };
      },
      changes: () => p.view().history.filter(e => e.kind === "changes"),
      fileChanges: () => (JSON.parse(file.snapshot().entries["ozzie.proactive.history.v1"]!.value) as { entries: { kind: string; notice?: string }[] }).entries.filter(e => e.kind === "changes"),
    };
  }

  it("is taken before the page's next check compares (review 1, H1): the same change is never told twice", async () => {
    const t = await phonePage();
    // The page's first check, kept in watch.json.
    await t.p.tick();
    await t.storage.whenWritten();
    expect(t.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
    // Closed, an hour on: native code's run.
    t.at.now = "2026-11-20T16:00:00.000Z";
    expect(t.closedRun().outcome).toBe("ok");
    // Opened again past the next check's time: it reads the same Planning Center and tells nothing new.
    t.at.now = "2026-11-20T17:01:00.000Z";
    await t.p.tick();
    await t.storage.whenWritten();
    expect(t.notify).not.toHaveBeenCalled();
    expect(t.changes().map(e => e.notice)).toEqual(["sent"]);
  });

  it("is taken when the page's own check comes back, before it compares, though the closed run ended while the page's check waited (review 2, H)", async () => {
    const t = await phonePage();
    await t.p.tick();
    await t.storage.whenWritten();
    // Ozzie opened while a closed run is reading: the page's check is due and waits for the turn the run holds.
    t.at.now = "2026-11-20T16:00:00.000Z";
    t.hold();
    const ticking = t.p.tick();
    await vi.waitFor(() => expect(t.p.view().running).toBe(true));
    await t.storage.whenWritten();
    // The closed run ends: its notice shown, its memory, What changed and waiting changes written.
    expect(t.closedRun().outcome).toBe("ok");
    // Then the page's check reads the same Planning Center.
    t.go();
    await ticking;
    await t.storage.whenWritten();
    expect(t.notify).not.toHaveBeenCalled();
    // Told once, by the closed run; nothing of it lost, in the page or the file.
    expect(t.changes().map(e => e.notice)).toEqual(["sent"]);
    expect(t.fileChanges().map(e => e.notice)).toEqual(["sent"]);
    // Keep services covered is handed the changes once, already told.
    expect(t.onChanges.mock.calls.map(([, about]) => about.told)).toEqual([true]);
  });

  it("is taken before a held notice is released, while the page's own check runs: a notice the closed run sent never goes again (review 2, H)", async () => {
    const t = await phonePage();
    await t.p.tick();
    // 10 PM in the church's zone: the page finds the change in quiet hours and holds its notice.
    t.at.now = "2026-11-21T04:00:00.000Z";
    await t.p.tick();
    await t.storage.whenWritten();
    expect(t.p.view().schedule.held).not.toBeNull();
    // 6:55 AM, still quiet: the page's next check starts and waits for the turn.
    t.at.now = "2026-11-21T12:55:00.000Z";
    t.hold();
    const ticking = t.p.tick();
    await vi.waitFor(() => expect(t.p.view().running).toBe(true));
    await t.storage.whenWritten();
    // 7:01 AM: native code releases the held notice and writes it so.
    t.at.now = "2026-11-21T13:01:00.000Z";
    expect(t.closedRun(true).outcome).toBe("released");
    // The page's tick meanwhile, its check still running: nothing goes out again.
    const again = t.p.tick();
    await t.storage.whenWritten();
    await vi.waitFor(() => expect(t.p.view().schedule.held).toBeNull());
    t.go();
    await Promise.all([ticking, again]);
    await t.storage.whenWritten();
    expect(t.notify).not.toHaveBeenCalled();
    expect(t.changes().map(e => e.notice)).toEqual(["sent-later"]);
  });

  it("a held notice the closed run released just before the page's tick is shown once: the page's release names it, and native code answers it as sent (review 3, M)", async () => {
    const t = await phonePage();
    await t.p.tick();
    // 10 PM in the church's zone: the page finds the change in quiet hours and holds its notice.
    t.at.now = "2026-11-21T04:00:00.000Z";
    await t.p.tick();
    await t.storage.whenWritten();
    const since = t.p.view().schedule.held?.since;
    expect(since).toBe("2026-11-21T04:00:00.000Z");
    // 7:01 AM: native code releases the held notice (shown), but its write lands only after the page's tick read
    // watch.json; the page's tick releases the same notice from its own copy.
    t.at.now = "2026-11-21T13:01:00.000Z";
    const run = t.closedRun(true, true);
    expect(run.outcome).toBe("released");
    expect(t.native.shown).toBe(1);
    await t.p.tick();
    run.write();
    await t.storage.whenWritten();
    // The page's release named it, so native code showed nothing more; both say it was sent later.
    expect(t.notify).toHaveBeenCalledTimes(1);
    expect(t.notify.mock.calls[0]![0]).toMatchObject({ held: since });
    expect(t.native.shown).toBe(1);
    expect(t.changes().map(e => e.notice)).toEqual(["sent-later"]);
    expect(t.fileChanges().map(e => e.notice)).toEqual(["sent-later"]);
  });

  it("a page check that gave up on the turn a closed run held is no failure: nothing recorded or counted, the schedule as it was (review 3, L1)", async () => {
    const t = await phonePage();
    await t.p.tick();
    await t.storage.whenWritten();
    const before = t.p.view().schedule;
    // Due while a long closed run holds the turn: the page's check waits, then gives up on it.
    t.at.now = "2026-11-20T16:00:00.000Z";
    t.failWith({ "sunday-check": "busy-closed" });
    await t.p.tick();
    await t.storage.whenWritten();
    expect(t.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
    expect(t.p.view().schedule).toMatchObject({ failures: 0, running: null, next_run_at: before.next_run_at, last_run: before.last_run });
    // Pressed Check now: the same words as any busy check, and still nothing recorded.
    const { sundayProblem } = await import("../src/sunday-source.js");
    const error = await t.p.checkNow("manual").catch((e: unknown) => e);
    expect(sundayProblem(error)).toBe(sundayProblem({ "sunday-check": "busy" }));
    expect(t.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
    expect(t.p.view().schedule.failures).toBe(0);
    // The closed run ends while the next check waits: what it kept is the page's; the check giving up adds nothing.
    t.hold();
    const ticking = t.p.tick();
    await vi.waitFor(() => expect(t.p.view().running).toBe(true));
    await t.storage.whenWritten();
    t.closedRun();
    t.go();
    await ticking;
    await t.storage.whenWritten();
    expect(t.p.view().history.map(e => [e.kind, e.notice])).toEqual([["changes", "sent"], ["first-check", "none"]]);
    expect(t.p.view().schedule).toMatchObject({ failures: 0, running: null, last_run: { trigger: "closed" } });
    expect(t.fileChanges().map(e => e.notice)).toEqual(["sent"]);
  });

  it("a page check that fails after a closed run wrote keeps its failure on top of what the run kept (review 3, L1)", async () => {
    const t = await phonePage();
    await t.p.tick();
    await t.storage.whenWritten();
    t.at.now = "2026-11-20T16:00:00.000Z";
    t.hold();
    t.failWith({ "sunday-check": "denied" });
    const ticking = t.p.tick();
    await vi.waitFor(() => expect(t.p.view().running).toBe(true));
    await t.storage.whenWritten();
    t.closedRun();
    t.go();
    await ticking;
    await t.storage.whenWritten();
    // The run's What changed kept, the page's failure on top, in the page and the file alike.
    const kinds = ["failed", "changes", "first-check"];
    expect(t.p.view().history.map(e => e.kind)).toEqual(kinds);
    const file = JSON.parse(t.file.snapshot().entries["ozzie.proactive.history.v1"]!.value) as { entries: { kind: string }[] };
    expect(file.entries.map(e => e.kind)).toEqual(kinds);
    expect(t.p.view().schedule.failures).toBe(1);
  });

  it("is looked for only when a check or a release is about to happen, and when a check comes back; never on the Mac (review 2, L3)", async () => {
    const t = await phonePage();
    await t.p.tick();
    await t.storage.whenWritten();
    // Ticks with nothing due and nothing held: watch.json isn't read.
    t.refresh.mockClear();
    t.at.now = "2026-11-20T15:10:00.000Z";
    await t.p.tick();
    await t.p.tick();
    expect(t.refresh).not.toHaveBeenCalled();
    // Due: once before it starts, once when its check comes back.
    t.at.now = "2026-11-20T16:01:00.000Z";
    await t.p.tick();
    expect(t.refresh).toHaveBeenCalledTimes(2);

    // The Mac: never.
    const { createProactive } = await import("../src/proactive.js");
    const { captureAt } = await import("../engine/closed-cases.js");
    const { sundayProblem } = await import("../src/sunday-source.js");
    const refresh = vi.fn(async () => {});
    const store = new Map<string, string>();
    const mac = createProactive({ store: { get: k => store.get(k) ?? null, set: (k, v) => { store.set(k, v); } }, now: () => FIRST, timeZone: () => "America/Chicago",
      check: async () => captureAt(FIRST), notify: async () => {}, problem: sundayProblem, timers: { setInterval: () => 0, clearInterval: () => {} }, phone: () => false, refresh });
    mac.start({ context: () => ({ settings: SETTLED, rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 },
      status: { state: "connected", organization: "1001", checked_at_ms: null, source: "", problem: null } }), onStatus: () => {}, onCapture: () => {} });
    await mac.tick();
    await mac.checkNow("manual").catch(() => undefined);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("no page module touches the web view's storage but device-storage.ts", () => {
  it("names localStorage nowhere else in the app's source, comments aside", async () => {
    const { ALL, code } = await import("../../../core/test/stays-on-this-mac-imports.js");
    expect(ALL).toContain("product/desktop/src/device-storage.ts");
    expect(ALL.filter(p => /\blocalStorage\b/u.test(code(p)))).toEqual(["product/desktop/src/device-storage.ts"]);
  }, 30_000); // reads the whole source tree; slow when the Mac is busy
});

describe("main.tsx", () => {
  it("on a phone, waits for the start after marking the page and before the first render; the Mac renders at once", () => {
    const main = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");
    const start = main.indexOf("\nif (onPhone()) await startDeviceStorage();\n");
    expect(main).toContain("markPhone(document.documentElement, navigator, screen, \"ozzieOnIPad\" in window);");
    expect(start).toBeGreaterThan(main.indexOf("markPhone(document.documentElement,"));
    expect(start).toBeLessThan(main.indexOf("createRoot("));
    expect(main.match(/startDeviceStorage\(/gu)).toHaveLength(1);
  });
});

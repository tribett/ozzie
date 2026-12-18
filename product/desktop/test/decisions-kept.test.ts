// A Sunday's decisions are kept for the last 12 Sundays (owner decision 2026-12-05, issue 84; core sunday-decisions.ts
// expiredDecisionKeys): the page deletes older ones through its device storage, so on a phone they leave watch.json too.
// Fictional ids and dates only.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decisionsStorageKey } from "../../../core/src/sunday-decisions.js";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const ANDROID = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", maxTouchPoints: 0 };
const NOW = "2026-12-06T12:00:00Z";
const OLD = decisionsStorageKey("live", "1001", "80000001");
const RECENT = decisionsStorageKey("live", "1001", "80000002");
const WATCHED = decisionsStorageKey("live", "1001", "80000003");
const decided = (sunday: string) => JSON.stringify([{
  key: '["need","t1","Nursery"]', kind: "needs-people", subject: { team_id: "t1", name: "Nursery", interval: null },
  choice: "covered-outside", reason: "Covered", decided_at: "2026-08-30T15:00:00Z", facts: { remaining: 1 }, earlier: [], sunday,
}]);
const START = { [OLD]: decided("2026-09-06"), [RECENT]: decided("2026-11-29"), [WATCHED]: decided("2026-08-02"), "ozzie.settings.v1": "{}" };

class Kept {
  readonly data = new Map<string, string>();
  constructor(entries: Record<string, string> = {}) { for (const [k, v] of Object.entries(entries)) this.data.set(k, v); }
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
}
async function page(nav: { userAgent: string; maxTouchPoints: number }, kept: Kept) {
  vi.resetModules();
  vi.stubGlobal("localStorage", kept);
  const phone = await import("../src/phone.js");
  phone.markPhone({ classList: { add: () => {} } }, nav);
  return { storage: await import("../src/device-storage.js"), kept: await import("../src/decisions-kept.js") };
}

beforeEach(() => { invoke.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("a Sunday's decisions, kept for the last 12 Sundays", () => {
  it("on the Mac: older plans' decisions leave the web view's storage; recent, watched and other values stay; nothing goes to native code", async () => {
    const kept = new Kept(START);
    const { kept: decisions } = await page(MAC, kept);
    expect(decisions.pruneOldDecisions(NOW, new Set([WATCHED]))).toEqual([OLD]);
    expect([...kept.data.keys()].sort()).toEqual([RECENT, WATCHED, "ozzie.settings.v1"].sort());
    expect(invoke).not.toHaveBeenCalled();
    expect(decisions.pruneOldDecisions(NOW, new Set([WATCHED]))).toEqual([]);
  });

  it("never throws, at start or on save: a stored date that isn't one is kept, and in the church's zone the 12th week back stays", async () => {
    const BAD = decisionsStorageKey("live", "1001", "80000004");
    const kept = new Kept({ ...START, [BAD]: decided("2026-13-01") });
    const { kept: decisions } = await page(MAC, kept);
    expect(() => decisions.pruneOldDecisions(NOW, new Set([WATCHED]))).not.toThrow();
    expect(kept.data.has(BAD)).toBe(true);
    expect(kept.data.has(OLD)).toBe(false);
    for (const bad of ["2026-00-10", "2026-12-32"]) {
      kept.setItem(BAD, decided(bad));
      expect(decisions.pruneOldDecisions(NOW, new Set([WATCHED])), bad).toEqual([]);
      expect(kept.data.has(BAD), bad).toBe(true);
    }
    // Even storage that throws on reading: nothing deleted, nothing thrown.
    kept.getItem = () => { throw new Error("storage gone"); };
    expect(decisions.pruneOldDecisions(NOW, new Set())).toEqual([]);
  });

  it("dates the 12 weeks in the church's zone when it is known", async () => {
    const TWELVE = decisionsStorageKey("live", "1001", "80000005");
    const kept = new Kept({ [TWELVE]: decided("2026-09-13") });
    const { kept: decisions } = await page(MAC, kept);
    expect(decisions.pruneOldDecisions("2026-12-07T01:00:00Z", new Set(), "America/New_York")).toEqual([]);
    expect(decisions.pruneOldDecisions("2026-12-07T01:00:00Z", new Set(), "Asia/Tokyo")).toEqual([TWELVE]);
  });

  it("on a phone: the deletion reaches watch.json too", async () => {
    let rev = 0;
    const file = new Map<string, { value: string; rev: number }>(Object.entries(START).map(([k, v]) => [k, { value: v, rev: ++rev }]));
    invoke.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (command === "watch_read") return { copied: true, entries: Object.fromEntries(file) };
      if (command === "watch_write") {
        const { key, value, expectedRev } = args as { key: string; value: string | null; expectedRev: number };
        if ((file.get(key)?.rev ?? 0) !== expectedRev) return { outcome: "conflict", value: file.get(key)?.value ?? null, rev: file.get(key)?.rev ?? 0 };
        if (value === null) { file.delete(key); return { outcome: "saved", rev: 0 }; }
        file.set(key, { value, rev: ++rev });
        return { outcome: "saved", rev };
      }
      throw new Error(`unexpected ${command}`);
    });
    const kept = new Kept(START);
    const { storage, kept: decisions } = await page(ANDROID, kept);
    await storage.startDeviceStorage();
    expect(decisions.pruneOldDecisions(NOW, new Set([WATCHED]))).toEqual([OLD]);
    await storage.whenWritten();
    expect(invoke.mock.calls.filter(([c]) => c === "watch_write").map(([, a]) => a)).toEqual([{ key: OLD, value: null, expectedRev: 1 }]);
    expect(file.has(OLD)).toBe(false);
    expect(kept.data.has(OLD)).toBe(false);
    expect([...file.keys()].sort()).toEqual([RECENT, WATCHED, "ozzie.settings.v1"].sort());
  });
});

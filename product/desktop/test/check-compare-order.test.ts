// Keeping watch's comparison (check-compare.ts compareCheck) keeps a check's memory even when comparing what it shows
// throws afterwards, as proactive.ts did before the comparison moved into its own module (review 1 of slice 3, L8): the
// next check is compared with this one, never with the one before. Fictional data only.
import { describe, expect, it, vi } from "vitest";

const throwing = vi.hoisted(() => ({ on: false }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../../../core/src/finding-feedback.js", async original => {
  const real = await original<typeof import("../../../core/src/finding-feedback.js")>();
  return { ...real, rightAwayChanges: (...args: Parameters<typeof real.rightAwayChanges>) => {
    if (throwing.on) throw new Error("a comparison that throws");
    return real.rightAwayChanges(...args);
  } };
});

const { captureAt, decline } = await import("../engine/closed-cases.js");
const { createProactive } = await import("../src/proactive.js");
const { sundayProblem } = await import("../src/sunday-source.js");
const { PC_KEYS } = await import("../src/check-compare.js");
const { CHECKED } = await import("../../../core/src/fictional-sunday.js");

describe("a comparison that throws after the memory is worked out", () => {
  it("still keeps this check as the one the next is compared with", async () => {
    const store = new Map<string, string>([["ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "1500", planId: "92902197" })]]);
    let now = CHECKED;
    const p = createProactive({ store: { get: k => store.get(k) ?? null, set: (k, v) => { store.set(k, v); } }, now: () => now, timeZone: () => "America/Chicago",
      check: async () => captureAt(now, now === CHECKED ? undefined : decline), notify: vi.fn(async () => {}), problem: sundayProblem,
      timers: { setInterval: () => 0, clearInterval: () => {} } });
    p.start({ context: () => ({ settings: JSON.parse(store.get("ozzie.settings.v1")!), rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 },
      status: { state: "connected", organization: "1001", checked_at_ms: null, source: "", problem: null } }), onStatus: () => {}, onCapture: () => {} });
    await p.checkNow("automatic");
    now = "2026-11-20T16:00:00.000Z";
    throwing.on = true;
    await p.checkNow("automatic");
    const kept = JSON.parse(store.get(PC_KEYS.memory)!) as { sundays: Record<string, { latest: { completed_at: string } }> };
    expect(Object.values(kept.sundays).map(m => m.latest.completed_at)).toEqual([now]);
  });
});

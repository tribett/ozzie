import { describe, expect, it, vi } from "vitest";

// What native answers for a service's saved checks: the test's own list, in native's order (plan ids as text, ascending).
let answer: unknown = [];
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => answer) }));
const { sundaySource } = await import("../src/sunday-source.js");

describe("the plans a Stop watching is told of (sunday-source planIdsOf)", () => {
  it("keeps the newest (highest) 1024 plan ids, whatever order native answers in, and only whole ids", async () => {
    // 1100 plans: ids 9900 to 10999, in native's text order (so "10000"… sorts before "9900"…).
    const ids = Array.from({ length: 1100 }, (_, i) => String(9900 + i)).sort();
    answer = [...ids, "01", "x", 7, ""];
    const plans = await sundaySource.serviceRecordingPlans("1001", "1700", []);
    expect(plans).toHaveLength(1024);
    expect(plans[0]).toBe("10999");
    expect(plans.at(-1)).toBe(String(10999 - 1023));
    expect(plans.every((p, i) => i === 0 || Number(plans[i - 1]) > Number(p))).toBe(true);
  });
});

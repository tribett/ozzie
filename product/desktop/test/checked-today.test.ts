import { describe, expect, it } from "vitest";
import { checkedToday } from "./checked-today.js";

describe("checkedToday (issue 79)", () => {
  it("is five minutes ago, except in the first five minutes after midnight, when it is midnight", () => {
    expect(checkedToday(new Date(2026, 11, 5, 10, 0, 0))).toEqual(new Date(2026, 11, 5, 9, 55, 0));
    expect(checkedToday(new Date(2026, 11, 5, 0, 3, 0))).toEqual(new Date(2026, 11, 5, 0, 0, 0));
    expect(checkedToday(new Date(2026, 11, 5, 0, 5, 0))).toEqual(new Date(2026, 11, 5, 0, 0, 0));
    expect(checkedToday(new Date(2026, 11, 5, 0, 0, 0))).toEqual(new Date(2026, 11, 5, 0, 0, 0));
  });
});

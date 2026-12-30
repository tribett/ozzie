// What a leader said of cards, through runs of changes nobody wrote down one by one (saved-sequences.ts): 400 seeds of up to
// six steps on Planning Center, B1 Church and Breeze, most of them starting in 0.18.1. Fixed fictional data only.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { checksOf, NOW_TELLER, run, tellOf, tellPrint } from "./saved-sequences.js";

it("a choice never hides another card, an unchanged card keeps its own, Undo brings it back, and badges and changes say its time (Codex review 16, #8, #9, #10)", async () => {
  const wrong: string[] = [];
  for (let seed = 1; seed <= 400; seed++) {
    const problem = run(seed);
    if (problem) wrong.push(problem);
    if (seed % 10 === 0) await new Promise(done => setImmediate(done)); // (The runner hears from this file meanwhile.)
  }
  expect(wrong.slice(0, 5).join("\n")).toBe("");
}, 120_000);

it("every check is kept, compared and told as 0.18.1 did it: records, lines, order, times, urgency, notices, quiet hours and what a held one still brings (Codex review 24, #1 to #3)", async () => {
  // (saved-sequences-0181.json: eight letters for each seed of what 0.18.1's own code kept and told, run once on the same checks.)
  const { print } = JSON.parse(readFileSync(new URL("./saved-sequences-0181.json", import.meta.url), "utf8")) as { print: string[] };
  const differs: number[] = [];
  expect(print).toHaveLength(3000);
  for (const [i, p] of print.entries()) {
    if (tellPrint(tellOf(checksOf(i + 1), NOW_TELLER)) !== p) differs.push(i + 1);
    if (i % 50 === 0) await new Promise(done => setImmediate(done));
  }
  // Only where 0.18.1 kept a card set aside: a missing lead's is now of one service, and one of two like-named roles' hides neither.
  for (const seed of differs) expect(checksOf(seed).rules.feedback!.some(e => e.type !== "urgency" && ["lead-missing", "needs-people"].includes((e as { kind: string }).kind)), String(seed)).toBe(true);
  expect(differs).toEqual([64, 73, 106, 243, 288, 435, 451, 476, 494, 515, 636, 1070, 1368, 1460, 1629, 1646, 1868, 2128, 2136, 2166, 2179, 2574, 2614, 2646, 2792, 2922]);
}, 120_000);

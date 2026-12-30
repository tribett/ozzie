// What 0.18.1 kept of a decision, on this Mac: the page puts it under its card's own key after a check, for the first
// service's and each other's (core settleDecisions; Codex review 16, #8 to #10). Fixed fictional data only.
import React from "react";
import { expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { installFakeDom } from "./fake-dom.js";
const dom = installFakeDom();
import { plainKey, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { decide, decisionsStorageKey, loadDecisions, saveDecisions, type SundayDecision } from "../../../core/src/sunday-decisions.js";
import { useDecisionsMap, useSundayDecisions } from "../src/sunday-page.js";
import { b1Brief, B1_NINE, greeterTwice, NOW } from "./lead-states.js";

const kept = new Map<string, string>(), storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); }, key: () => null, length: 0, clear: () => kept.clear() };
Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
Object.defineProperty(globalThis.window, "localStorage", { value: storage, configurable: true });

it("the page keeps a decision under its card's own key after a check, and shows it still (Codex review 16, #8 to #10)", async () => {
  const { act } = await import("react"), { createRoot } = await import("react-dom/client");
  const pair = greeterTwice(B1_NINE), brief: SundayBrief = b1Brief({ ...pair, positions: pair.positions.slice(0, 1) }), f = brief.findings.find(x => x.id === "need:POS-greeter")!;
  const d = decide(f, "covered-outside", "The youth group has it", NOW, null, brief.plan.date), old: SundayDecision = { ...d, key: plainKey(f.key) };
  const of = { organization: "CHU1", plan_id: brief.plan.id }, key = decisionsStorageKey("live", of.organization, of.plan_id);
  expect(saveDecisions(storage, key, [old])).toBe(true);
  const held: { list: SundayDecision[]; map: Readonly<Record<string, SundayDecision[]>>; set: (key: string, next: SundayDecision[]) => void } = { list: [], map: {}, set: () => {} };
  function Probe() { held.list = useSundayDecisions(of, brief)[0]; [held.map, held.set] = useDecisionsMap(["a", "b"]); return null; }
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(React.createElement(Probe)); });
  expect(held.list.map(x => x.key)).toEqual([f.key]);
  expect(loadDecisions(storage, key).map(x => x.key)).toEqual([f.key]);
  // Two other services' kept in one go: neither takes the other's away.
  await act(async () => { held.set("a", [d]); held.set("b", [old]); });
  expect([held.map["a"], held.map["b"]].map(l => l?.map(x => x.key))).toEqual([[f.key], [old.key]]);
  await act(async () => { root.unmount(); });
});

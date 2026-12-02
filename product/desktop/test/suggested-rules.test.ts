// "Suggested rules" on Church rules (issue 68): the approved words, a suggestion only for this church's own team or role
// that fits, Add making an ordinary kids rule, and each system. Fictional data only.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
import { installFakeDom } from "./fake-dom.js";
import { RulesPage } from "../src/rules-page.js";
import { SuggestedRules, SUGGESTED_WORDS } from "../src/suggested-rules.js";
import { SystemWordsContext, systemWords } from "../src/church-system.js";
import { TEAMS } from "../../../core/src/fictional-sunday.js";
import { kidsTeams, withKidsTeam } from "../../../core/src/kids-rules.js";
import { systemKidsMarks } from "../../../core/src/church-systems/kids.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";

const dom = installFakeDom();
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replace(/\s+/g, " ");
const FORBIDDEN = /\b(approve|block|skills?|sessions?|agent|connector|harness|score|rank(ed|ing)?|at risk|drifting|adults?)\b/i;
const base: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const positions = [
  { position_id: "p1", team_id: TEAMS.greeter, name: "Greeter", interval: null },
  { position_id: "p2", team_id: TEAMS.nursery, name: "Nursery", interval: null },
];
const page = (rules: SundayRules, system: "planning-center" | "genesis" = "planning-center", extra: Record<string, unknown> = {}) => text(renderToStaticMarkup(
  React.createElement(SystemWordsContext.Provider, { value: systemWords(system) }, React.createElement(RulesPage, { rules, onChange: () => undefined, positions, ...extra }))));

describe("Suggested rules, in the approved words", () => {
  it("offers Nursery's rule for this church's Nursery team, and nothing for Greeter", () => {
    const t = page(base);
    expect(t).toContain("Suggested rules");
    expect(t).toContain("Ready-made rules many churches use. Each is added only when you press Add, and you can change or remove it later.");
    expect(t).toContain("Nursery: at least 2 confirmed people at each service time.");
    expect(t).not.toContain("Greeter: at least");
    expect(t).not.toMatch(FORBIDDEN);
  });
  it("is gone once the team is a kids team, and on Genesis", () => {
    expect(page(withKidsTeam(base, TEAMS.nursery, 3, "Nursery"))).not.toContain(SUGGESTED_WORDS.title);
    expect(page(base, "genesis")).not.toContain(SUGGESTED_WORDS.title);
  });
  it("each Add says which rule it adds, for VoiceOver (review L7)", () => {
    expect(renderToStaticMarkup(React.createElement(SuggestedRules, { rules: base, onChange: () => undefined, system: "planning-center",
      candidates: [{ id: TEAMS.nursery, name: "Nursery", words: ["Nursery"] }] }))).toContain('aria-label="Add: Nursery: at least 2 confirmed people at each service time."');
  });
  it("names a team's service while several are watched", () => {
    const html = text(renderToStaticMarkup(React.createElement(SuggestedRules, { rules: base, onChange: () => undefined, system: "planning-center",
      candidates: [{ id: TEAMS.nursery, name: "Nursery · Youth Night", mark: "Nursery", words: ["Nursery"] }] })));
    expect(html).toContain("Nursery · Youth Night: at least 2 confirmed people at each service time.");
  });
});

describe("Add", () => {
  async function mount(el: React.ReactElement) {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => { root.render(el); });
    return { press: async (label: string) => { await act(async () => { dom.press(dom.button(label)!); }); },
      unmount: async () => { await act(async () => { root.unmount(); }); } };
  }
  it("on Planning Center, makes the same kids rule as ticking the team (by the name the kids section keeps)", async () => {
    const changes: SundayRules[] = [];
    const m = await mount(React.createElement(SuggestedRules, { rules: base, onChange: r => { changes.push(r); }, system: "planning-center",
      candidates: [{ id: TEAMS.nursery, name: "Nursery · Youth Night", mark: "Nursery", words: ["Nursery"] }] }));
    await m.press("Add");
    expect(changes).toHaveLength(1);
    expect(kidsTeams(changes[0]!)).toEqual([{ team_id: TEAMS.nursery, min_confirmed: 2, name: "Nursery" }]);
    await m.unmount();
  });
  it("on Breeze, marks the role by name, for that church only, and says each service", async () => {
    const changes: SundayRules[] = [];
    const el = React.createElement(SuggestedRules, { rules: base, onChange: r => { changes.push(r); }, system: "breeze", church: "breeze:4411",
      candidates: [{ id: "nursery", name: "Nursery", words: ["Nursery"] }, { id: "greeter", name: "Greeter", words: ["Greeter"] }] });
    expect(text(renderToStaticMarkup(el))).toContain("Nursery: at least 2 confirmed people at each service.");
    const m = await mount(el);
    await m.press("Add");
    expect(systemKidsMarks(changes[0]!, "breeze:4411")).toEqual([{ id: "nursery", min_confirmed: 2, name: "Nursery" }]);
    expect(systemKidsMarks(changes[0]!, "breeze:9999")).toEqual([]);
    await m.unmount();
  });
  it("on B1 Church, a team fits by its roles' names too; with no church connected, nothing is offered", () => {
    const el = (church: string | null) => text(renderToStaticMarkup(React.createElement(SuggestedRules, { rules: base, onChange: () => undefined, system: "b1", church,
      candidates: [{ id: "GRP-7", name: "Little Ones", words: ["Little Ones", "Nursery Helper"] }] })));
    expect(el("b1:CH-1")).toContain("Little Ones: at least 2 confirmed people at each service.");
    expect(el(null)).toBe("");
  });
});

// "Share these rules" and "Add rules from a file" on Church rules (issue 67): the approved words, the preview, Cancel
// changing nothing, Add adding exactly what was shown, and each system. Fictional data; the panels are stand-ins.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
import { installFakeDom } from "./fake-dom.js";
import { RulesPage } from "../src/rules-page.js";
import { AddPreview, RulesShare, SHARE_MORE, SHARE_WORDS, type RulesFilePanels } from "../src/rules-share.js";
import { SystemWordsContext, systemWords } from "../src/church-system.js";
import { TEAMS } from "../../../core/src/fictional-sunday.js";
import { kidsTeams, withKidsBackgroundChecks, withKidsTeam } from "../../../core/src/kids-rules.js";
import { feedbackOf } from "../../../core/src/finding-feedback.js";
import { parseRulesFile, rulesFileOf, rulesFileText, type RulesHere } from "../../../core/src/rules-file.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";

const dom = installFakeDom();
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replaceAll("&quot;", "\"").replace(/\s+/g, " ");
const FORBIDDEN = /\b(approve|block|skills?|sessions?|agent|connector|harness|score|rank(ed|ing)?|at risk|drifting|log)\b/i;
const base: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const positions = [
  { position_id: "p1", team_id: TEAMS.greeter, name: "Greeter", interval: null },
  { position_id: "p2", team_id: TEAMS.nursery, name: "Nursery", interval: null },
];
const here: RulesHere = { system: "planning-center", church: null, positions, rooms: [], kidsChoices: [] };
const shared: SundayRules = {
  ...withKidsTeam(base, TEAMS.nursery, 2, "Nursery"),
  feedback: [{ type: "urgency", id: "u", kind: "needs-people", level: "right-away", at: "2026-12-01T15:00:00Z" },
    { type: "correction", id: "c", kind: "needs-people", key: "k", occurrence: "1", facts: "[]", scope: { team_id: TEAMS.greeter, position: "Greeter", person_id: "990003" },
      labels: {}, note: "Jordan Vale is away", at: "2026-12-01T15:00:00Z", what: "person" }],
};
const page = (rules: SundayRules, system: "planning-center" | "genesis" | "b1" = "planning-center", fictional = false) => text(renderToStaticMarkup(
  React.createElement(SystemWordsContext.Provider, { value: systemWords(system) }, React.createElement(RulesPage, { rules, onChange: () => undefined, positions, fictional }))));

describe("Church rules offers sharing, in the approved words", () => {
  it("on Planning Center: the sentence and both buttons", () => {
    const t = page(shared);
    expect(t).toContain(SHARE_WORDS.body);
    expect(t).toContain("Share these rules");
    expect(t).toContain("Add rules from a file");
    expect(SHARE_WORDS.body).toBe("The file has your kids-team counts, notice choices, and what Ozzie stops flagging or always prepares for teams, roles and rooms. It leaves out anything about one person and every note you typed.");
    expect(t).not.toMatch(FORBIDDEN);
  });
  it("with no rules yet, says so and can still add from a file", () => {
    const t = page(base);
    expect(t).toContain(SHARE_MORE.noRules);
    expect(renderToStaticMarkup(React.createElement(RulesShare, { rules: base, onChange: () => undefined, here }))).toMatch(/disabled=""[^>]*>Share these rules</u);
  });
  it("never while the example church shows: no file is saved or added, and nothing is suggested (review M2)", () => {
    const t = page(shared, "planning-center", true);
    expect(t).not.toContain(SHARE_WORDS.share);
    expect(t).not.toContain(SHARE_WORDS.add);
    expect(t).not.toContain("Suggested rules");
    expect(page(base, "planning-center", true)).not.toContain("Suggested rules");
    expect(page(base)).toContain("Suggested rules");
  });
  it("on B1 Church too, and never on Genesis, which has no service rules", () => {
    expect(page(base, "b1")).toContain(SHARE_WORDS.add);
    expect(page(shared, "genesis")).not.toContain(SHARE_WORDS.add);
    expect(page(shared, "genesis")).not.toContain(SHARE_WORDS.share);
  });
});

describe("Add these rules?", () => {
  const file = rulesFileOf(shared, here);
  const preview = (rules: SundayRules, h: RulesHere = here) => text(renderToStaticMarkup(React.createElement(AddPreview, {
    file, rules, here: h, now: () => "2026-12-02T09:00:00Z", onAdd: () => undefined, onCancel: () => undefined })));

  it("shows exactly what would be added, with the approved title, words and buttons", () => {
    const t = preview(base);
    expect(t).toContain("Add these rules?");
    expect(t).toContain("Nothing changes until you press Add these rules. Rules for teams, roles or rooms this church doesn't have are left out.");
    expect(t).toContain("Nursery: at least 2 confirmed people at each service time.");
    expect(t).toContain("Always tell me right away about open roles.");
    expect(t).toContain("Add these rules");
    expect(t).toContain("Cancel");
    expect(t).not.toContain("Jordan Vale");
    expect(t).not.toMatch(FORBIDDEN);
  });
  it("says what a change replaces, what is already set, and what is left out", () => {
    const t = preview(withKidsTeam(base, TEAMS.nursery, 3, "Nursery"));
    expect(t).toContain("Instead of: Nursery: at least 3 confirmed people at each service time.");
    expect(preview(shared)).toContain(SHARE_MORE.same(2));
    expect(preview(shared)).toContain(SHARE_MORE.nothingNew);
    expect(renderToStaticMarkup(React.createElement(AddPreview, { file, rules: shared, here, now: () => "", onAdd: () => undefined, onCancel: () => undefined })))
      .toMatch(/disabled=""[^>]*>Add these rules</u);
    expect(preview(base, { ...here, positions: [] })).toContain(SHARE_MORE.leftOut(1));
  });
  it("groups the lines under Kids teams, Notices, Stop flagging and Always prepare, only those with lines (owner decision 2026-12-02, L1)", () => {
    const t = preview(base);
    expect(t).toContain("Kids teams Nursery: at least 2 confirmed people");
    expect(t).toContain("Notices Always tell me right away about open roles.");
    expect(t).not.toContain("Stop flagging");
    expect(t).not.toContain("Always prepare");
    expect(SHARE_MORE.groups).toEqual({ kids: "Kids teams", notices: "Notices", stop: "Stop flagging", always: "Always prepare" });
  });
  it("on Planning Center, says a new kids team's background checks will be read, in the approved words, only when they will (L1)", () => {
    const note = "Because your kids rules ask for background checks, Ozzie will also read whether each person scheduled on Nursery has a current background check in Planning Center People, never its details.";
    const people: RulesHere = { ...here, peopleGranted: true };
    expect(SHARE_MORE.backgroundCheck("Nursery")).toBe(note);
    expect(preview(base, people)).toContain(note);
    // Without People in the connection nothing would be read (review M1).
    expect(preview(base)).not.toContain("background check");
    expect(preview(withKidsBackgroundChecks(base, false), people)).not.toContain("background check");
    expect(preview(withKidsTeam(base, TEAMS.nursery, 3, "Nursery"), people)).not.toContain("background check");
  });
});

describe("sharing and adding, pressed", () => {
  async function mount(rules: SundayRules, panels: RulesFilePanels, at: RulesHere = here) {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const changes: SundayRules[] = [];
    const root = createRoot(dom.root as unknown as Element);
    const render = async (r: SundayRules) => { await act(async () => { root.render(React.createElement(RulesShare, { rules: r, onChange: n => { changes.push(n); }, here: at, panels, now: () => "2026-12-02T09:00:00Z" })); }); };
    await render(rules);
    const press = async (label: string) => { await act(async () => { dom.press(dom.button(label)!); await Promise.resolve(); await Promise.resolve(); }); };
    return { changes, press, render, unmount: async () => { await act(async () => { root.unmount(); }); } };
  }

  it("Share these rules saves the file of rules only, and says so", async () => {
    const saved: string[] = [];
    const m = await mount(shared, { save: async t => { saved.push(t); return true; }, open: async () => null });
    await m.press(SHARE_WORDS.share);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toBe(rulesFileText(rulesFileOf(shared, here)));
    expect(saved[0]).not.toMatch(/990003|Jordan Vale|person_id|note/u);
    expect(dom.seen()).toContain(SHARE_MORE.saved);
    // The status line is there before anything is said, so what it says is heard (review L7).
    expect(renderToStaticMarkup(React.createElement(RulesShare, { rules: shared, onChange: () => undefined, here }))).toContain('role="status"');
    expect(m.changes).toEqual([]);
    // Every stop and always rule is in the check here, so no second line.
    expect(dom.seen()).not.toContain("left out because");
    await m.unmount();
  });

  it("after saving, says how many were left out because their team, role or room isn't in the latest check, only when some were (N2)", async () => {
    const withStops: SundayRules = { ...shared, feedback: [...feedbackOf(shared),
      { type: "stop", id: "s1", kind: "lead-missing", scope: { team_id: "4040404" }, labels: { team: "Old team" }, at: "2026-12-01T15:00:00Z" },
      { type: "stop", id: "s2", kind: "streak", scope: { team_id: TEAMS.greeter, position: "Old role" }, labels: {}, at: "2026-12-01T15:00:00Z" }] };
    const m = await mount(withStops, { save: async () => true, open: async () => null });
    await m.press(SHARE_WORDS.share);
    expect(dom.seen()).toContain(SHARE_MORE.saved);
    expect(dom.seen()).toContain("2 left out because their team, role or room isn't in the latest check.");
    // Inside the status line, so VoiceOver says it too (review M2).
    type Node = { childNodes: Node[]; textContent: string; getAttribute?: (n: string) => string | null };
    const nodes = (n: Node): Node[] => [n, ...n.childNodes.flatMap(nodes)];
    const status = nodes(dom.root as unknown as Node).find(n => n.getAttribute?.("role") === "status");
    expect(status?.textContent).toContain("Saved.");
    expect(status?.textContent).toContain("2 left out because their team, role or room isn't in the latest check.");
    await m.unmount();
    // Before the church's first check, the line inside the status says so instead (issue 73).
    const first = await mount(withStops, { save: async () => true, open: async () => null }, { ...here, checked: false });
    await first.press(SHARE_WORDS.share);
    const said = nodes(dom.root as unknown as Node).find(n => n.getAttribute?.("role") === "status");
    expect(said?.textContent).toContain(SHARE_MORE.notCheckedYet(2));
    expect(said?.textContent).not.toContain("latest check");
    await first.unmount();
    // A cancelled save says nothing at all.
    const c = await mount(withStops, { save: async () => false, open: async () => null });
    await c.press(SHARE_WORDS.share);
    expect(dom.seen()).not.toContain("left out because");
    expect(dom.seen()).not.toContain(SHARE_MORE.saved);
    await c.unmount();
  });

  it("with nothing to share because every rule is for something not in the latest check, says that, not 'no rules' (review L2)", () => {
    const onlyGone: SundayRules = { ...base, feedback: [{ type: "stop", id: "s1", kind: "lead-missing", scope: { team_id: "4040404" }, labels: {}, at: "2026-12-01T15:00:00Z" }] };
    const t = text(renderToStaticMarkup(React.createElement(RulesShare, { rules: onlyGone, onChange: () => undefined, here })));
    expect(t).toContain("1 left out because their team, role or room isn't in the latest check.");
    expect(t).not.toContain(SHARE_MORE.noRules);
  });

  it("before the church's first check, says Ozzie hasn't checked yet instead of 'the latest check' (owner decision 2026-12-02, issue 73)", () => {
    const onlyGone: SundayRules = { ...base, feedback: [{ type: "stop", id: "s1", kind: "lead-missing", scope: { team_id: "4040404" }, labels: {}, at: "2026-12-01T15:00:00Z" }] };
    const t = text(renderToStaticMarkup(React.createElement(RulesShare, { rules: onlyGone, onChange: () => undefined, here: { ...here, positions: [], rooms: [], checked: false } })));
    expect(SHARE_MORE.notCheckedYet(1)).toBe("1 left out because Ozzie hasn't checked your services yet.");
    expect(t).toContain(SHARE_MORE.notCheckedYet(1));
    expect(t).not.toContain("latest check");
    // With a check, the approved sentence as before.
    const after = text(renderToStaticMarkup(React.createElement(RulesShare, { rules: onlyGone, onChange: () => undefined, here: { ...here, checked: true } })));
    expect(after).toContain(SHARE_MORE.notInCheck(1));
  });

  it("Cancel changes nothing; Add these rules adds exactly what was shown, then says how many", async () => {
    const fileText = rulesFileText(rulesFileOf(shared, here));
    const m = await mount(base, { save: async () => true, open: async () => fileText });
    await m.press(SHARE_WORDS.add);
    expect(dom.seen()).toContain("Add these rules?");
    await m.press(SHARE_WORDS.cancel);
    expect(dom.seen()).not.toContain("Add these rules?");
    expect(m.changes).toEqual([]);
    await m.press(SHARE_WORDS.add);
    await m.press(SHARE_WORDS.confirm);
    expect(m.changes).toHaveLength(1);
    expect(kidsTeams(m.changes[0]!)).toEqual([{ team_id: TEAMS.nursery, min_confirmed: 2, name: "Nursery" }]);
    expect(feedbackOf(m.changes[0]!).map(e => e.type)).toEqual(["urgency"]);
    expect(dom.seen()).toContain("Added 2 rules.");
    await m.unmount();
  });

  it("a file that isn't Church rules, or is about one person, changes nothing and says so", async () => {
    const withPerson = JSON.parse(rulesFileText(rulesFileOf(shared, here))) as Record<string, unknown>;
    withPerson.stop = [{ kind: "streak", scope: { team_id: TEAMS.greeter, position: "Greeter", person_id: "990003" } }];
    for (const bad of ["not json", JSON.stringify(withPerson)]) {
      expect("problem" in parseRulesFile(bad)).toBe(true);
      const m = await mount(base, { save: async () => true, open: async () => bad });
      await m.press(SHARE_WORDS.add);
      expect(dom.seen()).toContain(SHARE_MORE.notRules);
      expect(dom.seen()).not.toContain("Add these rules?");
      expect(m.changes).toEqual([]);
      await m.unmount();
    }
  });
});

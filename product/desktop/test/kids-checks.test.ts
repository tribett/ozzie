// Which kids teams a question is about, in whole checks, is what version 0.18.1's own code chose: a role that is on the plan
// only because its team's lead is scheduled in it was never one it chose from (Codex review 23, #4). Fixed fictional data only.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import { bundledSkills } from "../../../core/src/harness/bundled-skills.js";
import { chosenFrom, kidsQuestion } from "../../../core/src/harness/compose.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { askOzzie, createAppHarness } from "../src/harness-bridge.js";
import { chosen, kidsChecks } from "./kids-checks.js";
import { app, made, type On, type Time } from "./lead-states.js";

const skills = await bundledSkills();
/** The answer written on this Mac, or that the question went to the AI. */
const asked = async (a: ReturnType<typeof app>, typed: string) => {
  let sent = false;
  const turn = await askOzzie(createAppHarness({ workspace_id: "1001", data: a.data, skills, session: new HarnessSession(), loop: "ts", step: () => { sent = true; throw new Error("no AI"); } } as never), typed, { skills });
  return sent ? "needs AI" : turn.state === "answered" ? turn.answer.body : turn.state;
};

describe("a question about kids teams, in a whole check (Codex review 23, #4)", () => {
  it("is of the teams 0.18.1 chose, or Ask's as it was then", () => {
    const { chose } = JSON.parse(readFileSync(new URL("./kids-checks-0181.json", import.meta.url), "utf8")) as { chose: string[] }, wrong: string[] = [];
    let i = 0;
    for (const { setup, captures, rules, questions } of kidsChecks(0, chose.length)) {
      const { data } = app(captures, rules), kept = chose[i++]!.split(" ");
      expect(kept, setup).toHaveLength(questions.length);
      questions.forEach((q, k) => { const now = chosen(rules, kidsQuestion(q, chosenFrom(data))); if (now !== kept[k]) wrong.push(`${setup} ${q}: ${now}, and 0.18.1 ${kept[k]}`); });
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it("is answered here though another team has only its lead on the plan, and that role is still answered about", async () => {
    const on = (id: string, role: string, ...at: Time[]): On => ({ id, role, status: "C", at });
    const nursery = made({ people: [on("601", "Nursery Coordinator", "9:30 AM")], times: ["9:30 AM"] }), lead = made({ team: "8593350", people: [on("703", "Coordinator", "9:30 AM")], times: ["9:30 AM"] });
    // One plan with both teams.
    const both = { ...nursery, names: { ...nursery.names, ...lead.names }, reads: nursery.reads.map(r => r.collection === "team_members" ? { ...r, body: { ...r.body!, data: [...r.body!.data as unknown[], ...(lead.reads.find(x => x.collection === "team_members")!.body!.data as { id: string }[]).map(m => ({ ...m, id: "77001" }))], meta: { count: 2, total_count: 2 } } } : r).concat(lead.reads.filter(r => r.team_id || r.person_id)) } as typeof nursery;
    const rules = (kids: string[]) => ({ sundayLeads: [{ team_id: "8593350", lead_position: "Coordinator" }], checkInAfterSundaysInARow: 0, kidsBackgroundChecks: false, kidsTeams: kids.map(team_id => ({ team_id, min_confirmed: 2, name: team_id === "8593350" ? "Coordinator" : "Nursery Coordinator" })) }) as SundayRules;
    expect(await asked(app([both], rules(["7593350"])), "Is Nursery Coordinator covered?")).toMatch(/Nursery Coordinator .*has 1 confirmed person, and your Church rules ask for at least 2/u);
    // The team with only its lead, marked itself: chosen by the rules' own name for it, and said by its role.
    expect(await asked(app([both], rules(["8593350"])), "Is the Coordinator kids team ready?")).toMatch(/Coordinator .*has 1 confirmed person/u);
  });
});

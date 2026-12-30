// Every way a leader names kids teams, by the names churches give them: for each question, the teams that version 0.18.1's own
// code chose are kept in kids-questions-0181.json (Codex review 22, #3, #4). Fixed fictional data only.
import type { HarnessData } from "../../src/harness/tools.js";

type Setup = readonly [source: "" | "B1 Church" | "Breeze", names: readonly string[], marked: readonly number[], named: boolean, role: string];
const NAMES = [["Kids 1", "Kids 2", "Kids 3", "Nursery"], ["Toddlers 1", "Toddlers 2", "Nursery", "Preschool"], ["Kids A Helpers", "Kids B", "Kids C", "Greeters"], ["Kids 1-2", "Kids 3-4", "Kids 5", "Nursery"],
  ["Grade 1", "Grade 2", "Kids 1", "Kids Check-In"], ["Kids Room 1", "Kids Room 2", "Kids Hall", "Greeter Team"], ["1st Grade", "2nd Grade", "Nursery", "Kids 1"], ["Nursery 1", "Nursery 2", "Preschool Upstairs", "Kids Helpers"],
  ["K1", "K2", "Kids 1", "Kids 2"], ["Kids 9", "Kids 10", "Kids 11", "Nursery"], ["Nursery", "First Steps", "Elementary Kids Classes", "Team Lead"], ["Nursery", "Nursery Helpers Upstairs", "Kids Check-In", "Nursery Greeter"]];
const SETUPS: readonly Setup[] = [...NAMES.flatMap(names => [true, false].flatMap(named => ["", " Lead"].flatMap(role => [[0, 1, 2, 3], [0, 1], [0, 3], [2]].map((marked): Setup => ["", names, marked, named, role])))),
  ...NAMES.flatMap(names => [[0, 1, 2, 3], [0, 1]].flatMap((marked): Setup[] => [["B1 Church", names, marked, true, ""], ["Breeze", names, marked, true, ""]])), ["", ["Nursery", "Kids 1", "Greeter", "Toddlers 1"], [], true, ""]];
const data = ([source, names, marked, named, role]: Setup): HarnessData => {
  const id = (i: number) => source === "Breeze" ? `role:${encodeURIComponent(names[i]!.toLowerCase())}` : `90${i}`, team = (i: number) => source === "Breeze" ? "?" : `90${i}`;
  return { brief: { findings: [], positions: names.map((n, i) => ({ team_id: team(i), name: n + role, remaining: 1, pending: 0, lead: "not-required" })) },
    rules: { sundayLeads: [], checkInAfterSundaysInARow: 3, kidsTeams: marked.map(i => ({ team_id: id(i), min_confirmed: 2, ...(named ? { name: names[i]! } : {}) })) },
    ...(source ? { source, kids: marked.map(i => ({ team_id: id(i), name: names[i]!, ...(source === "Breeze" ? { role: names[i]!.toLowerCase() } : {}) })) } : {}) } as unknown as HarnessData;
};
const ASKS = ["Is @ covered?", "Are @ covered this Sunday?", "Who can fill in for @?", "Is @ ready for the 9:30 and 11?", "Are the kids in @ covered at 9 and 11?", "How is @ looking on November 22?", "Do @ have 2 people each?", "Is @ the only one short?", "Is @ one person short?",
  "Does @ still need one or two people?", "Are the kids teams ready, and @?", "@: anyone missing?", "Are the kids teams ready, especially @?", "Which kids teams other than @ need people?", "Is the band ready, including @?", "Is @ ready as well as the band?", "What about @ at both services?",
  "Any background check problems in @?", "Are all the @ volunteers confirmed?", "Is @ ready, and every other kids team?", "Is there anyone else for @ at 9:00?", "Any openings in @, or any other kids team?", "What still needs a decision for @?", "Who could be the team lead for @?",
  "Which kids roles are open in @?", "Is the rest of the @ team ready?", "Are there any kids team openings in @?", "Is @ covered? And all of the kids teams?", "Is each of the @ spots filled, all of them?"];
const JOINS = [" and ", " & ", ", ", " or ", "/", " and the "], TO = ["-", " to ", " through ", " thru "];
/** How one team, two, or a run of them is said: "Kids 1 and Kids 2", "Kids 1 and 2", "Kids A through C". */
const said = (names: readonly string[]): string[] => ["the kids teams", "the kids", ...names, ...names.flatMap(a => names.flatMap(b => {
  if (a === b) return [];
  const at = (n: string) => n.split(" ").slice(0, 2), [x, y] = [at(a), at(b)], numbered = x[1] && y[1] && x[0] === y[0];
  return [...JOINS.flatMap(j => [a + j + b, ...(numbered ? [x.join(" ") + j + y[1]!] : [])]), ...(numbered ? TO.map(t => x.join(" ") + t + y[1]!) : [])];
}))];
/** One in so many is kept there, to stay quick. */
export const KEPT_EVERY = 37;
/** What each setup is asked: every one, or one in `every`. */
export function* kidsAsks(every = 1): Generator<{ setup: string; names: readonly string[]; data: HarnessData; questions: string[] }> {
  let n = 0;
  for (const s of SETUPS) yield { setup: JSON.stringify(s), names: s[1], data: data(s), questions: said(s[1]).flatMap(x => ASKS.map(a => a.replace("@", x))).filter(() => n++ % every === 0) };
}
/** A choice in one letter: "-" is Ask's; else which of the marked teams, in their order. */
export const choiceOf = (d: HarnessData, q: { teams: readonly string[] } | null): string => q ? "0123456789abcdefghijklmnopqrstuv"[(d.kids ?? d.rules!.kidsTeams!).reduce((m, t, i) => m | (q.teams.includes(t.team_id) ? 1 << i : 0), 0)]! : "-";

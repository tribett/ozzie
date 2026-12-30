// Whole checks, built from captures, that a leader asks about kids teams: roles, openings, and teams with a scheduled lead or
// with nothing but one, in one service or two. Which teams version 0.18.1's own code chose for each question is kept in
// kids-checks-0181.json (Codex review 23, #4). Fixed fictional data only.
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";


const ROLES = ["Nursery Coordinator", "Kids Check-In", "Toddlers", "Preschool Host", "Greeter", "Usher", "Nursery", "Kids 1", "Kids 2"], LEADS = ["Coordinator", "Kids Lead", "Team Lead", "Nursery Coordinator", "Toddlers Captain"], TIMES = ["9001", "9002", "9003"];
const ASKS = ["Is @ covered?", "Who can fill in for @?", "Are @ and the kids ready?", "Is the nursery ready, and @?", "Any background check problems in @?", "What still needs a decision for @?", "Is @ short?"];
export interface KidsCheck { setup: string; captures: SundayCapture[]; rules: SundayRules; questions: string[] }
export function* kidsChecks(from = 0, to = 160): Generator<KidsCheck> {
  for (let seed = from; seed < to; seed++) {
    let n = (seed + 1) * 2654435761 % 4294967296;
    const next = () => (n = (n * 1664525 + 1013904223) % 4294967296) / 4294967296, pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!, chance = (p: number) => next() < p;
    const teams = Array.from({ length: 2 + Math.floor(next() * 4) }, (_, i) => ({ id: `90${i}`, role: pick(ROLES), other: chance(0.3) ? pick(ROLES) : null, lead: chance(0.6) ? pick(LEADS) : null }));
    const rel = (type: string, id: string) => ({ data: { type, id } }), rows: string[] = [];
    const capture = (plan: string, k: number): SundayCapture => {
      const c = nov22Capture(), members: unknown[] = [], needs: unknown[] = [];
      const on = (team: string, name: string, status: string, times: readonly string[]) => members.push({ type: "PlanPerson", id: `${plan}4${members.length}`, attributes: { status, team_position_name: name, notification_sent_at: null, notification_prepared_at: null, prepare_notification: false },
        relationships: { person: rel("Person", `7${k}${members.length}`), team: rel("Team", team), times: { data: times.map(id => ({ type: "PlanTime", id })) } } });
      const times = () => pick([[TIMES[0]!], [TIMES[0]!], [TIMES[1]!], [TIMES[2]!], [TIMES[0]!, TIMES[1]!], []]);
      for (const t of teams) {
        // Here with its roles and its lead, its roles alone, its lead alone, or not at all.
        const here = pick(["both", "roles", "lead", "lead", "none"]), was = [members.length, needs.length];
        if (here === "both" || here === "roles") for (const role of [t.role, ...(t.other ? [t.other] : [])]) {
          if (chance(0.8)) on(t.id, role, pick(["C", "C", "U", "D"]), times());
          if (chance(0.4)) needs.push({ type: "NeededPosition", id: `${plan}3${needs.length}`, attributes: { quantity: 1, team_position_name: role }, relationships: { team: rel("Team", t.id), time: rel("PlanTime", pick(TIMES)) } });
        }
        if (t.lead && (here === "both" || here === "lead")) { on(t.id, t.lead, pick(["C", "U", "D", "?"]), times()); if (chance(0.15)) needs.push({ type: "NeededPosition", id: `${plan}3${needs.length}`, attributes: { quantity: 1, team_position_name: t.lead }, relationships: { team: rel("Team", t.id), time: rel("PlanTime", pick(TIMES)) } }); }
        rows.push(`${k}:${t.id} ${here} ${members.length - was[0]!}+${needs.length - was[1]!}`);
      }
      const time = (id: string, starts_at: string, ends_at: string, time_type: string) => ({ type: "PlanTime", id, attributes: { starts_at, ends_at, time_type } });
      const body = (data: unknown[]) => ({ data, meta: { count: data.length, total_count: data.length } });
      c.plan_id = plan;
      c.reads = c.reads.filter(r => !["team_position_assignments", "team_leaders", "person_schedules", "person_blockouts"].includes(r.collection)).map(r => r.collection === "team_members" ? { ...r, body: body(members) } : r.collection === "needed_positions" ? { ...r, body: body(needs) }
        : r.collection === "plan_times" ? { ...r, body: body([time(TIMES[0]!, "2026-11-22T14:30:00Z", "2026-11-22T15:30:00Z", "service"), time(TIMES[1]!, "2026-11-22T16:30:00Z", "2026-11-22T17:30:00Z", "service"), time(TIMES[2]!, "2026-11-22T12:30:00Z", "2026-11-22T13:30:00Z", "other")]) } : r) as typeof c.reads;
      return c;
    };
    const captures = chance(0.4) ? [capture("92902197", 0), capture("94000001", 1)] : [capture("92902197", 0)], named = chance(0.5), marked = teams.filter(() => chance(0.5));
    const rules = { sundayLeads: teams.flatMap(t => t.lead ? [{ team_id: t.id, lead_position: t.lead }] : []), checkInAfterSundaysInARow: 3, kidsBackgroundChecks: chance(0.5),
      kidsTeams: marked.map(t => ({ team_id: t.id, min_confirmed: 2, ...(named ? { name: t.role } : {}) })) } as SundayRules;
    const said = [...new Set([...teams.flatMap(t => [t.role, ...(t.lead ? [t.lead] : [])]), "the kids"])];
    yield { setup: `${seed}: ${JSON.stringify(teams)} ${rows.join(", ")} marked ${marked.map(t => t.id).join(" ")}${named ? " named" : ""}`, captures, rules, questions: said.flatMap(x => ASKS.map(a => a.replace("@", x))) };
  }
}
/** A choice as one letter for each kids team marked, or "-" where the question is Ask's: "AI" is needed for it. */
export const chosen = (rules: SundayRules, q: { teams: readonly string[]; named: boolean; whole: boolean } | null): string =>
  q ? `${rules.kidsTeams!.map(t => q.teams.includes(t.team_id) ? "x" : ".").join("")}${q.teams.filter(t => !rules.kidsTeams!.some(k => k.team_id === t)).join("+")}${q.named ? "n" : ""}${q.whole ? "w" : ""}` : "-";

// Small fictional checks for a team's scheduled lead, and what each surface makes of one, for lead-matrix.test.ts and
// lead-saved.test.ts (Codex review 14). Fixed fictional data only. A test that imports this mocks the native bridge first.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { nov22Capture, SERVICE } from "../../../core/src/fictional-sunday.js";
import { briefTarget, type FeedbackEntry } from "../../../core/src/finding-feedback.js";
import { bundledSkills } from "../../../core/src/harness/bundled-skills.js";
import type { AgentStepReply, AgentStepRequest, ModelStep } from "../../../core/src/harness/contract.js";
import { buildSystemBrief } from "../../../core/src/church-systems/brief.js";
import type { SystemCapture } from "../../../core/src/church-systems/types.js";
import { b1Capture } from "../../../core/test/church-systems/fixtures.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { HarnessTools } from "../../../core/src/harness/tools.js";
import { buildSpokenBriefing } from "../../../core/src/spoken-briefing.js";
import type { SundayCapture, SundayRead, SundayRules } from "../../../core/src/sunday-capture.js";
import { buildSundayBrief, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { checkText } from "../../../core/mcp/render.js";
import { parseSharedCheck, sharedCheckText, sharedEnvelopes, SHARED_TOOLS } from "../../../core/mcp/snapshot.js";
import { askOzzie, buildHarnessData, createAppHarness } from "../src/harness-bridge.js";
import { askServices, findingServices, mergedNames, mergeParts, teamServices } from "../src/services-merge.js";
import { SundayPage } from "../src/sunday-page.js";

export const NOW = "2026-11-20T15:05:00.000Z", ZONE = "America/New_York";
export const NINE = SERVICE, ELEVEN = { starts_at: "2026-11-22T16:30:00Z", ends_at: "2026-11-22T17:30:00Z" };
export const AT = { "9:30 AM": "9001", "11:30 AM": "9002" } as const;
export type Time = keyof typeof AT;
export const TIMES = Object.keys(AT) as Time[];
export const WEEKEND = "Weekend Service", EVENING = "Evening Worship";

// ---- One small check, made whole ----------------------------------------------------------------------

/** Someone on the plan: their role, answer ("C", "U", "D"; "?" is one Ozzie can't read) and service times. */
export interface On { id: string; role: string; status: string; at: readonly Time[] }
export interface Made { team?: string; plan?: string; service?: string; people: readonly On[]; open?: readonly { role: string; at: Time }[]; times?: readonly Time[] }
const rel = (type: string, id: string) => ({ data: { type, id } });
const body = (data: unknown[], included?: unknown[]) => ({ data, meta: { count: data.length, total_count: data.length }, ...(included ? { included } : {}) }) as unknown as NonNullable<SundayRead["body"]>;
/** Every read whole, one team, nobody else who could help, no blockouts. */
export function made({ team = "7593350", plan = "92902197", service = "1500", people, open = [], times = TIMES }: Made): SundayCapture {
  const base = nov22Capture(), at = base.reads[0]!.checked_at;
  const read = (collection: string, b: NonNullable<SundayRead["body"]>, extra: Partial<SundayRead> = {}): SundayRead => ({ collection, offset: 0, checked_at: at, outcome: "ok", body: b, ...extra } as SundayRead);
  const roles = [...new Set([...people.map(p => p.role), ...open.map(o => o.role)])], ids = [...new Set(people.map(p => p.id))];
  const time = (t: Time) => ({ type: "PlanTime", id: AT[t], attributes: { ...(t === "9:30 AM" ? NINE : ELEVEN), time_type: "service" } });
  return { ...base, plan_id: plan, service_type_id: service, names: Object.fromEntries(ids.map(id => [id, NAMES[id]!])), reads: [
    { ...base.reads.find(r => r.collection === "plan")!, body: { data: { type: "Plan", id: plan, attributes: { dates: "November 22, 2026", sort_date: "2026-11-22T09:30:00Z", title: null, series_title: null } } } as never },
    read("plan_times", body(times.map(time))),
    read("needed_positions", body(open.map((o, i) => ({ type: "NeededPosition", id: `${plan}${30 + i}`, attributes: { quantity: 1, team_position_name: o.role }, relationships: { team: rel("Team", team), time: rel("PlanTime", AT[o.at]) } })))),
    read("team_members", body(people.map((p, i) => ({ type: "PlanPerson", id: `${plan}${40 + i}`,
      attributes: { status: p.status === "?" ? "maybe" : p.status, team_position_name: p.role, notification_sent_at: "2026-11-01T12:00:00Z", notification_prepared_at: null, prepare_notification: false },
      relationships: { person: rel("Person", p.id), team: rel("Team", team), times: { data: p.at.map(t => ({ type: "PlanTime", id: AT[t] })) } } })))),
    read("team_position_assignments", body(roles.length ? ids.map((id, i) => ({ type: "PersonTeamPositionAssignment", id: `${team}${i}`, attributes: {},
      relationships: { person: rel("Person", id), team_position: rel("TeamPosition", `6${team}${roles.indexOf(people.find(p => p.id === id)!.role)}`) } })) : [],
    roles.map((name, i) => ({ type: "TeamPosition", id: `6${team}${i}`, attributes: { name } }))), { team_id: team }),
    read("team_leaders", body([]), { team_id: team }),
    ...ids.flatMap(id => [read("person_schedules", body(people.filter(p => p.id === id).map((p, i) => ({ type: "Schedule", id: `${plan}${id}${i}`,
      attributes: { status: p.status === "?" ? "maybe" : p.status, team_position_name: p.role, sort_date: "2026-11-22T09:30:00Z" },
      relationships: { plan: rel("Plan", plan), times: { data: p.at.map(t => ({ type: "PlanTime", id: AT[t] })) } } })), times.map(time)), { person_id: id }),
    read("person_blockouts", body([]), { person_id: id })]),
    base.reads.find(r => r.collection === "organization")!,
  ] };
}
/** Fictional people: who serves, then who leads at each time, the second service's after. */
export const NAMES: Record<string, string> = { 601: "Avery Brightwater", 602: "Blake Ashgrove", 603: "Cameron Larkspur", 604: "Riley Thornbury", 605: "Sam Whitcombe",
  701: "Morgan Ellingsworth", 702: "Casey Pemberly", 703: "Drew Halvorsen", 704: "Jordan Ashdown", 705: "Quinn Marlowe" };

// ---- The states --------------------------------------------------------------------------------------

export const LEADS = ["nobody", "open", "accepted", "pending", "declined", "unreadable"] as const;
export type Lead = typeof LEADS[number];
const ANSWER: Partial<Record<Lead, string>> = { accepted: "C", pending: "U", declined: "D", unreadable: "?" };
export type Aside = "none" | "isn't right" | "stop";
export interface State { rule: boolean; leads: Partial<Record<Time, Lead>>; across: boolean; aside: Aside; second: Lead | null }
export const nameOf = (s: State) => `${s.rule ? "" : "no lead rule; "}${Object.entries(s.leads).map(([t, l]) => `${t} ${l}`).join(", ")}${s.across ? "; one helper across both" : ""}${s.aside === "none" ? "" : `; set aside: ${s.aside}`}${s.second ? `; second service's lead ${s.second}` : ""}`;
export const STATES: State[] = [
  ...LEADS.map((l): State => ({ rule: false, leads: { "9:30 AM": l }, across: false, aside: "none", second: null })),
  ...LEADS.flatMap(l => (["none", "isn't right", "stop"] as const).map((aside): State => ({ rule: true, leads: { "9:30 AM": l }, across: false, aside, second: null }))),
  ...LEADS.flatMap(a => LEADS.flatMap(b => [false, true].flatMap(across => (["none", "isn't right", "stop"] as const).map((aside): State => ({ rule: true, leads: { "9:30 AM": a, "11:30 AM": b }, across, aside, second: null }))))),
  ...LEADS.flatMap(a => LEADS.map((second): State => ({ rule: true, leads: { "9:30 AM": a }, across: false, aside: "none", second }))),
];

export const TEAM = "7593350", SECOND_TEAM = "8593350", LEAD = "Coordinator";
export const planFor = (leads: Partial<Record<Time, Lead>>, across: boolean, second = false): SundayCapture => {
  const times = Object.keys(leads) as Time[], n = second ? 5 : 0, id = (k: number) => `${k + n > 5 ? 7 : 6}0${k + n > 5 ? k + n - 5 : k + n}`;
  const serving: On[] = across ? [{ id: id(1), role: "Greeter", status: "C", at: times }]
    : times.map((t, i) => ({ id: id(i + 1), role: i ? "Usher" : "Greeter", status: "C", at: [t] }));
  return made({ times, ...(second ? { team: SECOND_TEAM, plan: "94000001", service: "1700" } : {}),
    people: [...serving, ...times.flatMap((t, i): On[] => ANSWER[leads[t]!] ? [{ id: id(3 + i), role: LEAD, status: ANSWER[leads[t]!]!, at: [t] }] : [])],
    open: times.filter(t => leads[t] === "open").map(at => ({ role: LEAD, at })) });
};
export const leaders = (t: Time, second = false) => NAMES[second ? (t === "9:30 AM" ? "703" : "704") : t === "9:30 AM" ? "603" : "604"]!;

/** What is so of each service time, from the state alone. */
export interface Said { time: Time; second: boolean; is: "covered" | "uncovered" | "unknown"; waiting: string | null; asideNow: boolean }
export function truth(s: State): Said[] {
  if (!s.rule) return [];
  const of = (time: Time, l: Lead, second: boolean): Said => {
    const is = l === "accepted" ? "covered" as const : l === "unreadable" ? "unknown" as const : "uncovered" as const;
    return { time, second, is, waiting: l === "pending" ? leaders(time, second) : null, asideNow: s.aside !== "none" && is !== "covered" };
  };
  return [...(Object.entries(s.leads) as [Time, Lead][]).map(([t, l]) => of(t, l, false)), ...(s.second ? [of("9:30 AM", s.second, true)] : [])];
}

// ---- What the app makes of one ----------------------------------------------------------------------

export function app(captures: readonly SundayCapture[], rules: SundayRules, aside: Aside = "none", names: readonly string[] = [WEEKEND, EVENING]) {
  const check = (c: SundayCapture): SundayBrief => {
    const b: SundayBrief = { ...buildSundayBrief(c, rules, NOW), mode: "live" };
    if (aside === "none") return b;
    // Every lead card hidden, as its buttons do it: "This isn't right" for this one, "Stop flagging this" for the team.
    const feedback = b.findings.filter(f => f.kind === "lead-missing" || f.kind === "lead-unverified").map((f, i): FeedbackEntry => {
      const { kind, key, occurrence, facts, scope, labels } = briefTarget(f, c.plan_id), base = { id: `e${i}`, kind, at: NOW, scope, labels: labels ?? {} };
      return aside === "stop" ? { ...base, type: "stop" } : { ...base, type: "correction", key, occurrence, facts, note: "" };
    });
    return { ...buildSundayBrief(c, { ...rules, feedback } as SundayRules, NOW), mode: "live" };
  };
  const [main, ...rest] = captures as [SundayCapture, ...SundayCapture[]], brief = check(main);
  const others = rest.map((c, i) => ({ plan_id: c.plan_id, brief: check(c), name: names[i + 1]!, decisions: [], operations: null, roomsWith: null }));
  const merged = mergeParts({ brief, decisions: [] }, others as never)!.brief, first = { brief, name: names[0]! };
  const people = mergedNames(main, rest)!.names, teams = teamServices(first, others);
  const data = buildHarnessData({ capture: mergedNames(main, rest), ...(rest.length ? { captures: captures.map((capture, i) => ({ service: names[i]!, capture })) } : {}),
    fictional: false, rules, decisions: [], status: { state: "connected", organization: "1001", checked_at_ms: 1, source: "test", problem: null, scopes: "services" } as never,
    configured: true, now: NOW, brief: merged, operations: null, ...(teams ? { serviceOfTeam: teams } : {}), ...askServices(first, others) } as never);
  return { captures, brief, others, merged, people, teams, data, findings: findingServices(first, others, []) };
}
export type App = ReturnType<typeof app>;
export const plain = (html: string) => html.replace(/<[^>]+>/gu, " ").replace(/&#x27;/gu, "'").replace(/&quot;/gu, "\"").replace(/&amp;/gu, "&").replace(/\s+/gu, " ");
export const page = (a: App, b: SundayBrief = a.brief, decisions: unknown[] = []) => plain(renderToStaticMarkup(React.createElement(SundayPage, {
  brief: b, names: a.people, busy: false, problem: "", sender: "", connected: true, hasRecording: false, configured: true, canReword: false, decisions,
  onDecisions: () => undefined, operations: null, onCheck: () => undefined, onRecording: () => undefined, onExample: () => undefined } as never))).split("What I didn't check")[0]!;
/** The Services page's part for one service time. */
export const under = (html: string, time: string) => html.split(new RegExp(`(?=(?:9:30|11:30) AM service)`, "u")).find(p => p.startsWith(`${time} service`));
const skills = await bundledSkills();
/** An AI that looks once with `tool` and picks every fact it is given; `seen` keeps what it was sent. */
export function model(tool: string, seen: string[] = [], pick?: string): ModelStep {
  let turn = 0;
  return async (request: AgentStepRequest): Promise<AgentStepReply> => {
    seen.push(JSON.stringify(request));
    if (turn++ === 0) return { content: "", tool_calls: [{ id: "c1", name: tool, arguments: "{}" }], finish: "tool_calls" };
    const last = [...request.messages].reverse().find(m => m.role === "tool") as { content: string };
    return { content: pick ?? JSON.stringify({ answer: "facts", facts: [...last.content.matchAll(/"fact":"(f\d+)"/gu)].map(m => m[1]!).slice(0, 12) }), tool_calls: [], finish: "stop" };
  };
}
export async function ask(a: App, typed: string, tool: string, seen: string[] = [], pick?: string): Promise<string> {
  const turn = await askOzzie(createAppHarness({ workspace_id: "1001", data: a.data, skills, session: new HarnessSession(), loop: "ts", step: model(tool, seen, pick) }), typed, { skills });
  return turn.state === "answered" ? [turn.answer.body, ...turn.answer.gaps].join("\n") : "text" in turn ? turn.text : turn.state;
}
export async function copied(a: App): Promise<string> {
  const envelopes = await sharedEnvelopes(new HarnessTools(a.data, new HarnessSession(), { now: () => NOW }));
  return checkText(parseSharedCheck(sharedCheckText(envelopes, [], NOW, "B4K7Q2X9M3T8")), SHARED_TOOLS, Date.parse(NOW));
}
export const spoken = (a: App) => buildSpokenBriefing({ attention: null, sunday: a.merged, operations: null }, { timeZone: ZONE, names: a.people, ...(a.teams ? { teamServices: a.teams } : {}), ...(a.findings ? { findingServices: a.findings } : {}) }).text;
export const LEAD_RULES = { sundayLeads: [TEAM, SECOND_TEAM].map(team_id => ({ team_id, lead_position: LEAD })), checkInAfterSundaysInARow: 0 } as SundayRules;

/** A B1 Church plan with Greeter twice for one volunteer group: at 9:00 and at 11:00, or both at 9:00 (Codex review 14, #5). */
export const B1_NINE = { starts_at: "2026-11-22T09:00:00-06:00", ends_at: "2026-11-22T10:30:00-06:00" }, B1_ELEVEN = { starts_at: "2026-11-22T11:00:00-06:00", ends_at: "2026-11-22T12:30:00-06:00" };
export function greeterTwice(second: typeof B1_NINE = B1_ELEVEN, needed: readonly [number, number] = [2, 2]): SystemCapture {
  const base = b1Capture();
  return { ...base, service: { ...base.service!, ends_at: B1_ELEVEN.ends_at, times: 2 }, assignments: base.assignments.filter(a => a.position_id !== "POS-greeter"),
    positions: [{ id: "POS-greeter", team_id: "GRP-hosp", needed: needed[0], time: { ...B1_NINE } }, { id: "POS-greeter-2", team_id: "GRP-hosp", needed: needed[1], time: { ...second } }],
    labels: { ...base.labels, "position:POS-greeter-2": "Greeter" } };
}
export function b1Brief(c: SystemCapture, feedback: FeedbackEntry[] = []): SundayBrief {
  const b = buildSystemBrief(c, { confirmedZone: c.church.time_zone, feedback }, NOW);
  if (!b.ok) throw new Error(b.reason);
  return b.brief;
}

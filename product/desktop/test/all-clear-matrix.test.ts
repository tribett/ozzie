// Every surface against every way a part of the check can be missing (Codex review 8: each of eight reviews found one more
// false all-clear). One fully read, fully staffed fictional service, and a second on another day. For each missing part,
// each surface that rests on it never says an all-clear without the limit beside it; with nothing missing, each says it.
// `TABLE` says which parts each surface rests on, with a reason for each it doesn't. Fixed fictional data only.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { nov22Capture, PEOPLE, TEAMS, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import { FICTIONAL_CARDS, FICTIONAL_ROOM, withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { partsUnread, sundayOperations } from "../../../core/src/operations-capture.js";
import { buildSundayBrief, sundayShownCount, type Finding, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { applyDecisions } from "../../../core/src/sunday-decisions.js";
import { briefTarget, type FeedbackEntry } from "../../../core/src/finding-feedback.js";
import { buildSystemBrief } from "../../../core/src/church-systems/brief.js";
import { SYSTEMS, type SystemCapture } from "../../../core/src/church-systems/types.js";
import { b1Capture, breezeCapture } from "../../../core/test/church-systems/fixtures.js";
import { roleNumbersOf, type SharedSystem } from "../../../core/mcp/snapshot.js";
import { systemJobCheck } from "../src/system-jobs.js";
import { BACKGROUND_CHECKS } from "../../../core/src/kids-rules.js";
import type { SundayCapture, SundayRead, SundayRules } from "../../../core/src/sunday-capture.js";
import { bundledSkills } from "../../../core/src/harness/bundled-skills.js";
import { CANT_TELL, checksToDecide, composeAnswer } from "../../../core/src/harness/compose.js";
import type { AgentStepRequest, AgentStepReply, ModelStep } from "../../../core/src/harness/contract.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { HarnessTools } from "../../../core/src/harness/tools.js";
import { buildSpokenBriefing } from "../../../core/src/spoken-briefing.js";
import { sharedCheckText, sharedEnvelopes, parseSharedCheck, SHARED_TOOLS } from "../../../core/mcp/snapshot.js";
import { checkText } from "../../../core/mcp/render.js";
import { shortcutsAnswer, shortcutsEnvelopes } from "../../../core/mcp/shortcuts.js";
import { overviewAnswer, askOzzie, buildHarnessData, composedWriteup, createAppHarness, keptWriteup, systemHarnessCapture, writeupLooked } from "../src/harness-bridge.js";
import { alsoOperations, askServices, findingServices, firstRoomsWith, harnessOperations, MANY_SERVICES, mergedNames, mergeParts, otherOperations, teamServices, withOthers } from "../src/services-merge.js";
import { checkLimit, otherLimit, SundayPage } from "../src/sunday-page.js";
import { servicesLine } from "../src/services-page.js";
import { TodayPage, unreadLines } from "../src/today-page.js";
import { SundayReadyBrief } from "../src/sunday-ready.js";
import { AlsoOperationsContext } from "../src/team-labels.js";
import { DayProvider } from "../src/day-words.js";
import { findingsFor, type AlsoServices } from "../src/responsibility-runner.js";
import { noticedTitle, runText } from "../src/responsibility-words.js";
import type { NoticedItem } from "../src/responsibility-runner.js";
import { othersLine, Result } from "../src/your-service.js";
import { decisionLines } from "../src/today-groups.js";
import { markPhone } from "../src/phone.js";

const CHECKED_NOW = "2026-11-20T15:05:00.000Z";
/** Eight hours on: the same live check, out of date. */
const LATE_NOW = "2026-11-20T23:00:00.000Z";
const ZONE = "America/New_York";
const WEEKEND = "Weekend Service", YOUTH = "Youth Night (fictional)";
const SECOND_NURSERY = "8593352", SECOND_LYRICS = "8593354";
const rules: SundayRules = {
  sundayLeads: [], checkInAfterSundaysInARow: 0, rooms: [{ room_id: FICTIONAL_ROOM, exclusive: true, setup_minutes: 30 }],
  kidsTeams: [TEAMS.nursery, TEAMS.lyrics, SECOND_NURSERY, SECOND_LYRICS].map(team_id => ({ team_id, min_confirmed: 1 })),
};

// ---- The fully read, fully staffed service ------------------------------------------------------------

type Row = { id: string; type: string; attributes: Record<string, unknown>; relationships?: Record<string, unknown> };
const edit = (c: SundayCapture, collection: string, change: (r: SundayRead) => SundayRead, keep: (r: SundayRead) => boolean = () => true): SundayCapture =>
  ({ ...c, reads: c.reads.map(r => r.collection === collection && keep(r) ? change(r) : r) });
const rowsOf = (r: SundayRead) => (r.body?.data ?? []) as Row[];
const withRows = (r: SundayRead, data: Row[]): SundayRead => ({ ...r, body: { ...r.body!, data, meta: { count: data.length, total_count: data.length } } });
/**
 * Every role filled and said yes, no blockouts, two bookings of one room that overlap and were settled in Calendar, the
 * other booking declined (so Calendar's conflict records decide it), the one follow-up owned, no group meeting at serving time, every background check current.
 */
function full(): SundayCapture {
  let c = withFictionalBackgroundChecks(withFictionalOperations(nov22Capture()));
  c = edit(c, "needed_positions", r => withRows(r, []));
  for (const collection of ["team_members", "person_schedules"]) {
    c = edit(c, collection, r => withRows(r, rowsOf(r).map(x => x.attributes.status === "U"
      ? { ...x, attributes: { ...x.attributes, status: "C", ...(collection === "team_members" ? { notification_sent_at: "2026-11-01T12:00:00Z" } : {}) } } : x)));
  }
  c = edit(c, "person_blockouts", r => withRows(r, []));
  c = edit(c, "calendar_resource_bookings", r => ({ ...r, body: { data: rowsOf(r).slice(0, 2), meta: { count: 2, total_count: 2 },
    included: (r.body!.included as Row[]).slice(0, 2).map((x, i) => i ? { ...x, attributes: { approval_status: "R" } } : x) } }));
  c = { ...c, reads: c.reads.filter(r => r.collection !== "calendar_conflicts" || r.event_id === "23167823" || r.event_id === "23167837") };
  c = edit(c, "calendar_conflicts", r => withRows(r, rowsOf(r).map(x => ({ ...x, attributes: { ...x.attributes, resolved_at: "2026-11-20T10:00:00Z" },
    relationships: { ...x.relationships, winner: { data: { type: "Event", id: "23167823" } } } }))));
  c = edit(c, "people_workflow_ready_cards", r => withRows(r, rowsOf(r).filter(x => x.id !== FICTIONAL_CARDS.unowned)));
  c = edit(c, "groups_group_events", r => withRows(r, rowsOf(r).map(x => ({ ...x, attributes: { ...x.attributes, starts_at: "2026-11-22T22:00:00Z", ends_at: "2026-11-22T23:00:00Z" } }))));
  c = edit(c, BACKGROUND_CHECKS, r => withRows(r, [{ type: "BackgroundCheck", id: `95${r.people_person_id}`, attributes: { status: "complete_clear", current: true, expires_on: "2027-12-31" },
    relationships: { person: { data: { type: "Person", id: r.people_person_id! } } } }]));
  return c;
}
/** Another service type of the same church, three days later: teams of its own and bookings of its own, as fully read and staffed. */
function second(base: SundayCapture = full(), sameTeams = false): SundayCapture {
  const text = JSON.stringify(base).replace(/\b75933(5[024])\b/gu, sameTeams ? "75933$1" : "85933$1").replace(/4100000(\d)/gu, "4200000$1").replace(/November 22, 2026/gu, "November 25, 2026")
    .replace(/2026-11-2([123])/gu, (_, d: string) => `2026-11-2${Number(d) + 3}`);
  return { ...JSON.parse(text) as SundayCapture, service_type_id: "1700", plan_id: "94000001" };
}

// ---- Each way a part can be missing -------------------------------------------------------------------

const ended = (outcome: string) => (r: SundayRead): SundayRead => { const t: SundayRead = { ...r, outcome }; delete t.body; return t; };
/** Read in part: the rows are there, with more said to be there than came back. */
const inPart = (r: SundayRead): SundayRead => ({ ...r, outcome: "truncated", body: { ...r.body!, meta: { count: r.body!.meta?.count ?? 0, total_count: (r.body!.meta?.total_count ?? 0) + 100 } } });
const blake = (r: SundayRead) => r.person_id === PEOPLE.nurseryConfirmed || r.people_person_id === PEOPLE.nurseryConfirmed || r.groups_person_id === PEOPLE.nurseryConfirmed;
const failed = (collection: string, keep?: (r: SundayRead) => boolean) => (c: SundayCapture) => edit(c, collection, ended("timeout"), keep);
const partly = (collection: string) => (c: SundayCapture) => edit(c, collection, inPart);

/** What a part is of: what a surface says rests on it. */
type Kind = "needs" | "people" | "clashes" | "rooms" | "followUps" | "groups" | "background" | "age" | "unread" | "repeats";
const PARTS: readonly { id: string; kind: Kind; make: (c: SundayCapture) => SundayCapture }[] = [
  { id: "open needs not read", kind: "needs", make: failed("needed_positions") },
  { id: "open needs read in part", kind: "needs", make: partly("needed_positions") },
  { id: "who is scheduled not read", kind: "people", make: failed("team_members") },
  { id: "who is scheduled read in part", kind: "people", make: partly("team_members") },
  { id: "service times not read", kind: "needs", make: failed("plan_times") },
  { id: "one person's blockouts not read", kind: "clashes", make: failed("person_blockouts", blake) },
  { id: "one blockout unreadable", kind: "clashes", make: c => edit(c, "person_blockouts", r => withRows(r, [{ type: "Blockout", id: "899",
    attributes: { starts_at: "soon", ends_at: "2026-11-22T17:00:00Z", repeat_frequency: "no_repeat" } }]), blake) },
  { id: "one person's schedules not read", kind: "clashes", make: failed("person_schedules", blake) },
  { id: "one repeating blockout", kind: "repeats", make: c => edit(c, "person_blockouts", r => withRows(r, [{ type: "Blockout", id: "898",
    attributes: { starts_at: "2026-10-04T13:00:00Z", ends_at: "2026-10-04T17:00:00Z", repeat_frequency: "every_1_week" } }]), blake) },
  { id: "rooms not read", kind: "rooms", make: failed("calendar_rooms") },
  { id: "bookings read in part", kind: "rooms", make: partly("calendar_resource_bookings") },
  { id: "room conflicts not read", kind: "rooms", make: failed("calendar_conflicts") },
  { id: "follow-up lists not read", kind: "followUps", make: failed("people_workflows") },
  { id: "follow-up cards read in part", kind: "followUps", make: partly("people_workflow_ready_cards") },
  { id: "one person's groups not read", kind: "groups", make: failed("groups_person_memberships", blake) },
  { id: "group meetings read in part", kind: "groups", make: partly("groups_group_events") },
  { id: "one background check not read", kind: "background", make: failed(BACKGROUND_CHECKS, blake) },
  { id: "one background check refused", kind: "background", make: c => edit(c, BACKGROUND_CHECKS, ended("denied"), blake) },
  { id: "one background check never tried", kind: "background", make: c => ({ ...c, reads: c.reads.filter(r => !(r.collection === BACKGROUND_CHECKS && blake(r))) }) },
];
type Of = "first" | "second";
/** A state of the whole: nothing missing (null), a part of one service's check, the check gone out of date, or the second service not read. */
interface State { name: string; kind: Kind | null; of: Of; main: SundayCapture; also: SundayCapture | "unread" | "waiting" | null; now: string }
function states(services: 1 | 2): State[] {
  const also = services === 2 ? second() : null;
  const base: State = { name: `${services} service${services === 2 ? "s" : ""}, nothing missing`, kind: null, of: "first", main: full(), also, now: CHECKED_NOW };
  return [base,
    { ...base, name: `${services}: out of date`, kind: "age", now: LATE_NOW },
    ...PARTS.map(p => ({ ...base, name: `${services}: ${p.id}`, kind: p.kind, main: p.make(full()) })),
    ...(services === 2 ? [
      { ...base, name: "2: the second service not read", kind: "unread" as const, of: "second" as const, also: "unread" as const },
      // (The church's follow-ups are the first service's: the second's own are never read for this.)
      ...PARTS.filter(p => p.kind !== "followUps").map(p => ({ ...base, name: `2: the second service's ${p.id}`, kind: p.kind, of: "second" as const, also: p.make(second()) })),
    ] : [])];
}

// ---- What the app makes of them (App.tsx's own steps) -------------------------------------------------

const live = (c: SundayCapture, now: string, r: SundayRules = rules): SundayBrief => ({ ...buildSundayBrief(c, r, now), mode: "live" });
function app(s: State, rules: SundayRules, [mainName, alsoName]: readonly [string, string] = [WEEKEND, YOUTH]) {
  const { main, now } = s;
  const brief = live(main, now, rules);
  const captures = s.also && typeof s.also !== "string" ? [s.also] : [];
  const named = captures.map(c => ({ plan_id: c.plan_id, brief: live(c, now, rules), name: alsoName }));
  const alsoOps = otherOperations(main, captures, rules, { now });
  const roomsWith = firstRoomsWith(main, captures, rules, now);
  const operations = sundayOperations(main, rules, { now, ...(roomsWith !== null ? { rooms: false as const } : {}) });
  const others = named.map((p, i) => ({ ...p, decisions: [], operations: alsoOps[i]!.operations, roomsWith: alsoOps[i]!.roomsWith }));
  const merged = mergeParts({ brief, decisions: [] }, others).brief;
  const open = withOthers(sundayShownCount(applyDecisions(merged, []), operations), others);
  // ("waiting": its day passed and Planning Center has no next plan yet, which is not the same as not read.)
  const uncounted = s.also === "unread" ? [`${alsoName} hasn't been checked yet.`] : s.also === "waiting" ? [`${alsoName} is waiting for its next plan.`] : [];
  const unread = s.also === "unread";
  const several = named.length > 0 || uncounted.length > 0;
  const first = { brief, name: mainName };
  const asked = askServices(first, named, unread ? [alsoName] : s.also === "waiting" ? [{ name: alsoName, waiting: uncounted[0]!, nothingNewer: true }] : []);
  const alsoOpsWords = alsoOperations(first, named, alsoOps, uncounted);
  const teams = teamServices(first, named);
  const data = buildHarnessData({
    capture: mergedNames(main, captures), ...(several ? { captures: [{ service: mainName, capture: main }, ...captures.map(capture => ({ service: alsoName, capture }))] } : {}),
    fictional: false, rules, decisions: [], status: { state: "connected", organization: "1001", checked_at_ms: 1, source: "test", problem: null, scopes: "services-and-operations" },
    configured: true, now, brief: merged, operations, ...(teams ? { serviceOfTeam: teams } : {}), ...asked,
    ...(others.length ? { alsoOperations: harnessOperations(others) } : {}), ...(unread ? { unread: true } : {}),
  });
  const alsoJobs: AlsoServices | null = others.length || unread ? { firstRooms: roomsWith === null, unread, others } : null;
  const names = mergedNames(main, captures)!.names;
  return { ...s, rules, brief, merged, operations, others, open, uncounted, unread, several, alsoOpsWords, teams, data, alsoJobs, names, findingNames: findingServices(first, named, uncounted) };
}
type App = ReturnType<typeof app>;

const text = (html: string) => html.replace(/<[^>]+>/gu, " ").replace(/&#x27;/gu, "'").replace(/&quot;/gu, "\"").replace(/&amp;/gu, "&").replace(/\s+/gu, " ");
const skills = await bundledSkills();
const NO_STORE = { get: () => null, set: () => undefined };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
const PHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
const device = <T>(phone: boolean, work: () => T): T => {
  markPhone({ classList: { add: () => {} } }, phone ? PHONE : MAC);
  try { return work(); } finally { markPhone({ classList: { add: () => {} } }, MAC); }
};

/** A model that calls one tool and then answers with what `say` makes of its result (native agent_step's two turns). */
function model(tool: string, say: (payload: Record<string, unknown>) => string): ModelStep {
  let turn = 0;
  return async (request: AgentStepRequest): Promise<AgentStepReply> => {
    if (turn++ === 0) return { content: "", tool_calls: [{ id: "c1", name: tool, arguments: "{}" }], finish: "tool_calls" };
    const last = [...request.messages].reverse().find(m => m.role === "tool");
    const content = JSON.parse((last as { content: string }).content) as { payload?: Record<string, unknown> };
    return { content: say(content.payload ?? content as Record<string, unknown>), tool_calls: [], finish: "stop" };
  };
}
const harnessFor = (a: App, step: ModelStep) => createAppHarness({ workspace_id: "1001", data: a.data, skills, session: new HarnessSession(), loop: "ts", step });
const facts = (payload: Record<string, unknown>) => {
  const ids = [...JSON.stringify(payload).matchAll(/"fact":"(f\d+)"/gu)].map(m => m[1]!);
  return JSON.stringify({ answer: "facts", facts: ids.slice(0, 1) });
};
const NOTHING = () => '{"answer":"nothing-needs-a-decision"}';
/** An answer as the panel shows it: its words and the limits under them. Refused or unfinished: what it said instead. */
async function ask(a: App, typed: string, tool = "sunday.overview", say: (p: Record<string, unknown>) => string = facts): Promise<string> {
  const turn = await askOzzie(harnessFor(a, model(tool, say)), typed, { skills });
  return turn.state === "answered" ? [turn.answer.body, ...turn.answer.gaps].join("\n") : "text" in turn ? turn.text : turn.state;
}
const tools = (a: App) => new HarnessTools(a.data, new HarnessSession(), { now: () => a.now });
const shared = async (a: App) => parseSharedCheck(sharedCheckText(await sharedEnvelopes(tools(a)), [], a.now, "B4K7Q2X9M3T8"));
const copy = async (a: App) => checkText(await shared(a), SHARED_TOOLS, Date.parse(a.now));
/** What the sunday_readiness tool answers with (core/mcp/server.ts SUNDAY). */
const SUNDAY = ["sunday.overview", "sunday.open_needs", "sunday.pending_requests", "sunday.rule_checkins", "sunday.not_checked"] as const;
/** One section of the copy for other AI apps, by its heading. */
const section = async (a: App, heading: string) => (await copy(a)).split("\n\n").find(s => s.startsWith(`## ${heading} (`)) ?? "";
async function siri(a: App): Promise<string> {
  const envelopes = shortcutsEnvelopes(await sharedEnvelopes(tools(a)));
  return shortcutsAnswer("sunday", { on: true, text: sharedCheckText(envelopes, [], a.now, "B4K7Q2X9M3T8"), nowMs: Date.parse(a.now), timeZone: ZONE });
}
async function writeup(a: App): Promise<string> {
  const job = harnessFor(a, model("sunday.overview", NOTHING));
  const run = await job.ask("Is there anything I need to decide?");
  if (!run.ok) return run.refusal;
  // (Not verified, the AI's answer is never kept.)
  if (run.outcome.status !== "verified") return "not kept";
  const kept = keptWriteup(job, run.outcome, await writeupLooked(job, run.outcome));
  return [...kept.lines, ...kept.gaps].join("\n");
}
async function composed(a: App): Promise<string> {
  const job = harnessFor(a, model("sunday.overview", NOTHING));
  const run = await job.ask("Is there anything I need to decide?");
  if (!run.ok) return run.refusal;
  const own = composedWriteup(job, run.outcome);
  return own ? [...own.lines, ...own.gaps].join("\n") : "none";
}
const page = (a: App, b: SundayBrief, operations: unknown, part?: string) => renderToStaticMarkup(React.createElement(SundayPage, {
  brief: b, names: a.names, busy: false, problem: "", sender: "", connected: true, hasRecording: false, configured: true, canReword: false, decisions: [],
  onDecisions: () => undefined, operations, onCheck: () => undefined, onRecording: () => undefined, onExample: () => undefined, ...(part ? { part: { name: part } } : {}),
} as never));
const inApp = (a: App, node: React.ReactElement) => renderToStaticMarkup(React.createElement(DayProvider, { value: a.several ? MANY_SERVICES : a.brief.day!,
  children: React.createElement(AlsoOperationsContext.Provider, { value: a.alsoOpsWords }, node) }));
const today = (a: App) => text(inApp(a, React.createElement(TodayPage, {
  brief: a.merged, names: a.names, onSunday: () => undefined, now: a.now, zone: ZONE, store: NO_STORE, operations: a.operations,
  services: a.several && a.others.length ? a.others.length + 1 : 1, alsoUnread: a.unread, ...(a.unread ? { notCounted: a.uncounted } : {}),
  alsoChecks: a.others.map(o => ({ plan_id: o.plan_id, completed_at: a.now, times: o.brief.times, time_zone: o.brief.time_zone, plan: o.brief.plan, failed: o.brief.sources.failed.length > 0 })),
} as never))).split(/Listen to today's briefing|Today's briefing/u)[0]!; // (The briefing under it is its own surface.)
const thursday = (a: App) => text(inApp(a, React.createElement(SundayReadyBrief, {
  brief: a.merged, names: a.names, operations: a.operations, onSunday: () => undefined, unread: a.unread, ...(a.unread ? { notCounted: a.uncounted } : {}),
} as never)));
const spoken = (a: App) => buildSpokenBriefing({ attention: null, sunday: a.merged, operations: a.operations, ...(a.alsoOpsWords ? { alsoOperations: a.alsoOpsWords } : {}),
  ...(a.unread ? { notCounted: a.uncounted, unread: true } : {}) }, { timeZone: ZONE, names: a.names, ...(a.teams ? { teamServices: a.teams } : {}), ...(a.findingNames ? { findingServices: a.findingNames } : {}) }).text;
function job(a: App, template: Parameters<typeof findingsFor>[0]): string {
  const found = findingsFor(template, a.main, a.rules, a.now, [], a.alsoJobs);
  const count = found.decisions + found.looks + (found.findings.rooms ?? 0) + (found.findings.rooms_uncertain ?? 0) + (found.findings.follow_ups ?? 0)
    + (template === "group-night-clashes" ? 0 : found.findings.groups ?? 0);
  const kind: NoticedItem["kind"] = count > 0 ? "found" : "clear";
  const item = { id: "n1", responsibility_id: "r1", template, at: a.now, kind, trigger: "scheduled", run_id: "run1", decisions: found.decisions, looks: found.looks, findings: found.findings,
    changes: [], drafts: 0, ...(found.unnumbered ? { unnumbered: true } : {}), ...(found.unread && kind === "clear" ? { unread: true } : {}), church: "1001" } as unknown as NoticedItem;
  const run = { run_id: "run1", started_at: a.now, trigger: "scheduled", outcome: "ok", noticed: count, drafts: 0 } as unknown as Parameters<typeof runText>[0];
  return [noticedTitle(item, a.now), runText(run, a.now, item)].join("\n");
}
/** First run's result, and its line about the other service (App.tsx firstResult). */
const otherLine = (a: App) => {
  const open = sundayShownCount(applyDecisions(a.brief, []), a.operations);
  const others = [
    ...a.others.map(o => ({ name: o.name, when: o.brief.day!.date, decisions: sundayShownCount(applyDecisions(o.brief, []), o.operations).decisions, limit: otherLimit(o, MANY_SERVICES) })),
    ...(a.unread ? [{ name: YOUTH, when: "Wednesday, November 25", decisions: null, limit: null }] : []),
  ].filter(o => o.decisions !== 0 || !o.limit).map(({ name, when, decisions }) => ({ name, when, decisions }));
  return { open, others };
};
function firstResult(a: App): string {
  const { open, others } = otherLine(a);
  return text(renderToStaticMarkup(React.createElement(Result, {
    view: { brief: a.brief, capture: a.main, counts: { decisions: open.decisions, looks: open.looks }, lines: decisionLines(applyDecisions(a.brief, []).items, { rooms: 0, followUps: 0 }, ZONE).named,
      ...(unreadLines(a.operations, undefined).length ? { unread: true as const } : {}), ...(others.length ? { others, total: a.open.decisions } : {}) },
    day: a.brief.day!, serviceName: WEEKEND, intervalMinutes: 60, aiOffered: false, onNext: () => undefined,
  })));
}

// ---- The all-clears, the limits, and which surface rests on what --------------------------------------

/** Each sentence that says nothing is wrong. "Nothing in what was read needs a decision" says its own limit, so it isn't one. */
const ALL_CLEAR = [
  /Nothing needs a decision/u, /Nothing on (?:Sunday|Wednesday) needs a decision/u, /Nothing in your services needs a decision/u, /Nothing in this check needs a decision/u,
  /nothing needs a decision/u, /Nothing Ozzie read (?:needs a decision|needs you right now)/u, /Nothing new needs a decision/u, /found nothing open/u, /Nothing at .+? needs a decision right now/u, /found nothing (?:for .+? )?that needs a decision or is worth a look/u,
  /found no role that still needs people/u, /No roles for .+? still need people/u, /No room booking overlaps were found/u,
  /No overdue follow-ups without an owner were found/u, /has a group meeting at the same time\./u, /without a current background check/u,
  /Nothing needs (?:you|your attention) right now/u, /Everything Ozzie (?:checked is|checks is) covered/u,
];
const LIMIT = [
  /couldn't (?:be )?(?:read|check|verif|count|confirm)/iu, /(?:wasn't|weren't) (?:read|checked|fully|all)/iu, /out of date/iu, /too old/iu, /Nothing in what (?:was|Ozzie could) read/u,
  /Nothing Ozzie can check/u, /Ozzie can't (?:tell|say|check)/u, /hasn't been checked/u, /didn't (?:finish|complete)/iu, /Nothing new to tell you/iu,
  /nothing new to tell you/u, /part of (?:this|what|the check|Sunday|your services)/iu, /When Ozzie last checked/u, /Worth a look: (?:part|the)/u,
  /: (?:only partly read|took too long|not read|couldn't be read|Planning Center didn't allow it)/u, /only partly read/u,
];
const allClear = (s: string) => ALL_CLEAR.some(r => r.test(s));
// (The copy for other AI apps says this of a line outside its fixed words, a Wednesday's "kids teams aren't on this plan"
// among them: it says nothing was unread, so it never counts as a limit.)
const limited = (s: string) => LIMIT.some(r => r.test(s.replaceAll("a part of the check Ozzie can't describe", "")));

type Rests = Partial<Record<Kind, string>> & { second?: string; first?: string };
const ROLES_ONLY = "it speaks of roles and leads only";
const NO_DECISION = "a group meeting is only ever Worth a look, never a decision, and changes no coverage";
const ROOMS_ONLY = "it speaks of room bookings only";
const FOLLOW_UPS_ONLY = "it speaks of follow-ups only";
const GROUPS_ONLY = "it speaks of group meetings only";
const notRooms = (why: string): Rests => ({ needs: why, people: why, clashes: why, followUps: why, groups: why, background: why });
const notFollowUps = (why: string): Rests => ({ needs: why, people: why, clashes: why, rooms: why, groups: why, background: why });
const notGroups = (why: string): Rests => ({ needs: why, people: why, clashes: why, rooms: why, followUps: why, background: why });
/** What every whole-check surface rests on: everything but what is only ever Worth a look. */
const DECISIONS: Rests = { groups: NO_DECISION };
const FIRST_ONLY = "it speaks of the first service alone";
const CHURCHS = "follow-ups are the church's, read with the first service";
/** The AI can only say "nothing needs a decision" with no findings kept on this Mac (core verify.ts): background checks off. */
const NO_KEPT: SundayRules = { ...rules, kidsBackgroundChecks: false };

interface Surface {
  name: string;
  say: (a: App) => string | Promise<string>;
  /** Parts it doesn't rest on, by what they are of, each with why. `second`: why nothing of the second service is in it. */
  not: Rests;
  /** 1: one service only; 2: with two only. */
  services?: 1 | 2;
  /** Other Church rules for it, where the usual ones leave it no all-clear to say. */
  rules?: SundayRules;
}
const TABLE: readonly Surface[] = [
  { name: "Ask: is there anything to decide (the AI says nothing)", say: a => ask(a, "Is there anything I need to decide?", "sunday.overview", NOTHING), not: { ...DECISIONS, background: "background checks are off here" }, rules: NO_KEPT },
  { name: "Ask: the overview", say: a => ask(a, "How are we doing?"), not: {} },
  { name: "Ask: roles that still need people", say: a => ask(a, "Which roles still need people?", "sunday.open_needs"),
    not: { clashes: ROLES_ONLY, rooms: ROLES_ONLY, followUps: ROLES_ONLY, groups: ROLES_ONLY, background: ROLES_ONLY } },
  { name: "Ask: room bookings", say: a => ask(a, "Are any rooms double booked?", "rooms.conflicts"), not: notRooms(ROOMS_ONLY) },
  { name: "Ask: follow-ups", say: a => ask(a, "Any follow-ups without an owner?", "followups.unowned"), not: { ...notFollowUps(FOLLOW_UPS_ONLY), second: CHURCHS } },
  { name: "Ask: group meetings", say: a => ask(a, "Does any group meet while someone serves?", "groups.clashes"), not: notGroups(GROUPS_ONLY) },
  { name: "Ask: background checks", say: a => ask(a, "Any background check problems?"),
    not: { needs: "it speaks of who is scheduled, not of open roles", clashes: "a blockout changes no background check", rooms: "it speaks of background checks only",
      followUps: "it speaks of background checks only", groups: "it speaks of background checks only" } },
  { name: "Ask: is the nursery ready", say: a => ask(a, "Is the nursery ready?"),
    not: { rooms: "it speaks of the kids team only", followUps: "it speaks of the kids team only" }, services: 1 },
  { name: "Ask: the first service by name", say: a => ask(a, `Is there anything I need to decide for ${WEEKEND}?`, "sunday.overview", NOTHING),
    not: { ...DECISIONS, background: "background checks are off here", second: "it names the first service alone" }, services: 2, rules: NO_KEPT },
  { name: "Ask: the second service by name", say: a => ask(a, `Is there anything I need to decide for ${YOUTH}?`, "sunday.overview", NOTHING), not: { ...DECISIONS, background: "background checks are off here", first: "it names the second service alone" }, services: 2, rules: NO_KEPT },
  { name: "A job's write-up, the AI's", say: writeup, not: { ...DECISIONS, background: "background checks are off here" }, rules: NO_KEPT },
  { name: "A job's write-up, Ozzie's", say: composed, not: {} },
  { name: "Services page, the first service (Mac)", say: a => device(false, () => text(page(a, a.brief, a.operations, a.others.length ? WEEKEND : undefined))),
    not: { ...DECISIONS, second: FIRST_ONLY } },
  { name: "Services page, the first service (phone)", say: a => device(true, () => text(page(a, a.brief, a.operations, a.others.length ? WEEKEND : undefined))),
    not: { ...DECISIONS, second: FIRST_ONLY } },
  { name: "Services page, the line for them all", say: a => servicesLine(a.open, 1 + a.others.length, 1 + a.others.length + (a.unread ? 1 : 0), false,
    a.unread || a.merged.partial === true || Boolean(checkLimit(a.merged, MANY_SERVICES)) || unreadLines(a.operations, a.alsoOpsWords).length > 0) ?? "",
    not: DECISIONS, services: 2 },
  { name: "Today (Mac)", say: a => device(false, () => today(a)), not: DECISIONS },
  { name: "Today (phone)", say: a => device(true, () => today(a)), not: DECISIONS },
  { name: "Thursday's brief", say: thursday, not: DECISIONS },
  { name: "Spoken briefing", say: spoken, not: DECISIONS },
  { name: "Keep services covered: notice and run line", say: a => job(a, "keep-sunday-covered"), not: DECISIONS },
  { name: "Watch room bookings: notice and run line", say: a => job(a, "watch-room-bookings"), not: notRooms(ROOMS_ONLY) },
  { name: "Follow-ups without an owner: notice and run line", say: a => job(a, "follow-ups-without-owner"), not: { ...notFollowUps(FOLLOW_UPS_ONLY), second: CHURCHS } },
  { name: "Group night clashes: notice and run line", say: a => job(a, "group-night-clashes"), not: notGroups(GROUPS_ONLY) },
  { name: "Siri", say: siri, not: { clashes: "it speaks of roles that need people: a blockout opens none", rooms: "its sentence is about roles only and claims nothing of rooms",
    followUps: "its sentence is about roles only", groups: "its sentence is about roles only", background: "its sentence is about roles only; background checks never leave Ozzie" } },
  { name: "Copy for other AI apps: Sunday readiness, the whole answer", say: async a => checkText(await shared(a), SUNDAY, Date.parse(a.now)),
    not: { background: "background checks never leave Ozzie, and the copy says findings are kept there" } },
  { name: "Copy for other AI apps: roles that still need people", say: a => section(a, "Roles that still need people"),
    not: { clashes: ROLES_ONLY, rooms: ROLES_ONLY, followUps: ROLES_ONLY, groups: ROLES_ONLY, background: ROLES_ONLY } },
  { name: "Copy for other AI apps: room bookings", say: a => section(a, "Room bookings"), not: notRooms(ROOMS_ONLY) },
  { name: "Copy for other AI apps: follow-ups", say: a => section(a, "Follow-ups without an owner"), not: { ...notFollowUps(FOLLOW_UPS_ONLY), second: CHURCHS } },
  { name: "Copy for other AI apps: group meetings", say: a => section(a, "Group meetings at serving times"), not: notGroups(GROUPS_ONLY) },
  { name: "First run's result: the first service", say: a => device(false, () => firstResult(a)).split("Nothing needs a decision for")[0]!, not: { ...DECISIONS, second: FIRST_ONLY } },
  { name: "First run's result: its line about the other service", say: a => device(false, () => othersLine(otherLine(a).others, 0, 0) ?? ""),
    not: { ...DECISIONS, first: "it speaks of the other service alone" }, services: 2 },
];

/**
 * A repeating blockout that couldn't be checked takes no headline away (owner decision): these still say the all-clear,
 * with its line beside it (Codex review 9, #H5). Every other surface is left as it was.
 */
const SAYS_REPEATS: ReadonlySet<string> = new Set(["Ask: is there anything to decide (the AI says nothing)", "Ask: the overview", "Ask: is the nursery ready",
  "Ask: the first service by name", "Ask: the second service by name", "A job's write-up, the AI's", "A job's write-up, Ozzie's"]);

// ---- The matrix ---------------------------------------------------------------------------------------

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

// These run for a minute with nothing to wait for: the runner hears from them, and they from it, only in a pause ("Timeout calling onTaskUpdate").
afterEach(() => new Promise<void>(r => setImmediate(r)));

describe("no all-clear about something not read, on any surface (Codex review 8)", () => {
  it("the fixtures are whole: read in full, staffed, nothing open", () => {
    for (const c of [full(), second()]) {
      const b = live(c, CHECKED_NOW), ops = sundayOperations(c, rules, { now: CHECKED_NOW });
      expect(b.findings).toEqual([]);
      expect(b.sources.failed).toEqual([]);
      expect(b.partial).toBeUndefined();
      expect(ops!.result!.findings).toEqual([]);
      expect(partsUnread(ops)).toEqual([]);
    }
  });

  for (const surface of TABLE) {
    it(surface.name, async () => {
      const wrong: string[] = [];
      for (const services of [1, 2] as const) {
        if (surface.services && surface.services !== services) continue;
        for (const state of states(services)) {
          vi.setSystemTime(state.now);
          const a = app(state, surface.rules ?? rules), said = await surface.say(a);
          // Nothing missing, or only of a service it doesn't speak of: the all-clear is said, with no limit beside it.
          const elsewhere = state.kind === null ? "nothing missing" : surface.not[state.of];
          if (elsewhere && state.kind !== "age") {
            if (!allClear(said) || limited(said)) wrong.push(`${state.name}: the all-clear is lost (${elsewhere})\n${said}`);
            continue;
          }
          if (state.kind === "repeats") {
            if (SAYS_REPEATS.has(surface.name) && (!allClear(said) || !limited(said))) wrong.push(`${state.name}: the all-clear without its line, or lost\n${said}`);
            continue;
          }
          if (!surface.not[state.kind!] && allClear(said) && !limited(said)) wrong.push(`${state.name}: an all-clear with no limit\n${said}`);
        }
      }
      expect(wrong.map(w => w.slice(0, 600))).toEqual([]);
    });
  }
});

// ---- A kids team's answer against a count written here (Codex review 9) --------------------------------
// Nursery, and a second kids team (Lyrics), on the fully read service: one thing wrong at a time, with how many things it
// is for each team written beside it. The answer's lines and its set-aside notice must come to that, and "found nothing"
// is said exactly when it comes to none.

const PAIR: SundayRules = { ...rules, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1, name: "Nursery" }, { team_id: TEAMS.lyrics, min_confirmed: 1, name: "Lyrics" }] };
type Edit = (c: SundayCapture) => SundayCapture;
const all = (...edits: Edit[]): Edit => c => edits.reduce((x, e) => e(x), c);
/** Every row of one collection changed, or with more added to its first read. */
const rows = (collection: string, change: (data: Row[]) => Row[], keep?: (r: SundayRead) => boolean): Edit => c => edit(c, collection, r => withRows(r, change(rowsOf(r))), keep);
const one = (id: string, change: (x: Row) => Row) => (data: Row[]) => data.map(x => x.id === id ? change(x) : x);
const ref = (type: string, id: string) => ({ data: { type, id } });
const times = (...ids: string[]) => ({ data: ids.map(id => ({ type: "PlanTime", id })) });
/** The scheduled rows: "402" Blake on Nursery, "403" Cameron on Lyrics, both confirmed at 9:30 ("9001"). */
const member = (id: string, change: (x: Row) => Row) => rows("team_members", one(id, change));
const role = (id: string, name: string) => member(id, x => ({ ...x, attributes: { ...x.attributes, team_position_name: name } }));
const answered = (id: string, status: string) => member(id, x => ({ ...x, attributes: { ...x.attributes, status } }));
const at = (id: string, time: string) => member(id, x => ({ ...x, relationships: { ...x.relationships, times: times(time) } }));
/** Another row for a person: on this team and role, at 9:30. */
const also = (id: string, person: string, team: string, name: string) => rows("team_members", data => [...data, { type: "PlanPerson", id,
  attributes: { status: "C", team_position_name: name, notification_sent_at: "2026-11-01T12:00:00Z" },
  relationships: { person: ref("Person", person), team: ref("Team", team), times: times("9001") } }]);
/** A second service time on the plan, 11:00. */
const later = rows("plan_times", data => [...data, { ...data[0]!, id: "9002", attributes: { ...data[0]!.attributes, starts_at: "2026-11-22T16:00:00Z", ends_at: "2026-11-22T17:00:00Z" } }]);
const needs = (team: string, name: string) => rows("needed_positions", data => [...data, { type: "NeededPosition", id: "309", attributes: { quantity: 1, team_position_name: name },
  relationships: { team: ref("Team", team), time: ref("PlanTime", "9001") } }]);
const of = (person: string) => (r: SundayRead) => r.person_id === person || r.people_person_id === person || r.groups_person_id === person;
const away = (person: string) => rows("person_blockouts", () => [{ type: "Blockout", id: "897", attributes: { starts_at: "2026-11-22T13:00:00Z", ends_at: "2026-11-22T17:00:00Z", repeat_frequency: "no_repeat" } }], of(person));
const unchecked = (person: string) => rows(BACKGROUND_CHECKS, () => [], of(person));
/** Three weeks in a row for one person (the rule below asks for three). */
const weeks = (person: string) => rows("person_schedules", data => [...data, ...["2026-11-08", "2026-11-15"].map((day, i) => ({ type: "Schedule", id: `89${i}`,
  attributes: { status: "C", team_position_name: "Lyrics", sort_date: `${day}T09:30:00Z` }, relationships: { plan: ref("Plan", `929025${i}0`), times: times("9001") } }))], of(person));
/** Group meetings at 9:30, and this person alone in the group (the fixtures put Cameron in it). */
const meeting = (person: string): Edit => all(
  rows("groups_group_events", data => data.map(x => ({ ...x, attributes: { ...x.attributes, starts_at: "2026-11-22T14:30:00Z", ends_at: "2026-11-22T15:00:00Z" } }))),
  rows("groups_person_memberships", () => [], of(PEOPLE.lyricsPending)),
  rows("groups_person_memberships", () => [{ type: "Membership", id: "7100009", attributes: { role: "member" }, relationships: { group: ref("Group", "2879688"), person: ref("Person", person) } }], of(person)));
/** "514" (Casey) scheduled as the nursery's lead, beside Blake's role, with every read of theirs. */
const CASEY = "514";
const lead: Edit = c => {
  const next = also("405", CASEY, TEAMS.nursery, "Nursery Lead")(c);
  const read = (collection: string, data: Row[], extra: Partial<SundayRead>): SundayRead =>
    ({ collection, offset: 0, checked_at: next.completed_at, outcome: "ok", body: { data, meta: { count: data.length, total_count: data.length } }, ...extra }) as SundayRead;
  return { ...next, reads: [...next.reads, read("groups_person_memberships", [], { groups_person_id: CASEY }),
    read(BACKGROUND_CHECKS, [{ type: "BackgroundCheck", id: "95514", attributes: { status: "complete_clear", current: true, expires_on: "2027-12-31" }, relationships: { person: ref("Person", CASEY) } }], { people_person_id: CASEY })] };
};
const LEADS = { sundayLeads: [{ team_id: TEAMS.nursery, lead_position: "Nursery Lead" }] };
const helpers = all(role("402", "Helper"), role("403", "Helper"));

interface Wrong { name: string; make: Edit; rules?: Partial<SundayRules>; nursery: number; lyrics: number }
const WRONG: readonly Wrong[] = [
  { name: "nothing wrong", make: c => c, nursery: 0, lyrics: 0 },
  // Each kind of finding on the second team.
  { name: "the second team needs people", make: needs(TEAMS.lyrics, "Lyrics"), nursery: 0, lyrics: 1 },
  { name: "the second team's lead is missing", make: c => c, rules: { sundayLeads: [{ team_id: TEAMS.lyrics, lead_position: "Lyrics Lead" }] }, nursery: 0, lyrics: 1 },
  // (Unanswered, and so no one confirmed.)
  { name: "the second team's request unanswered", make: answered("403", "U"), nursery: 0, lyrics: 2 },
  { name: "the second team under its rule", make: c => c, rules: { kidsTeams: [PAIR.kidsTeams![0]!, { team_id: TEAMS.lyrics, min_confirmed: 2, name: "Lyrics" }] }, nursery: 0, lyrics: 1 },
  { name: "the second team's background check", make: unchecked(PEOPLE.lyricsPending), nursery: 0, lyrics: 1 },
  { name: "the second team's blockout", make: away(PEOPLE.lyricsPending), nursery: 0, lyrics: 1 },
  { name: "the second team's weeks in a row", make: weeks(PEOPLE.lyricsPending), rules: { checkInAfterSundaysInARow: 3 }, nursery: 0, lyrics: 1 },
  { name: "the second team's group meeting", make: meeting(PEOPLE.lyricsPending), nursery: 0, lyrics: 1 },
  // One person on both teams.
  { name: "one person on both, no background check", make: all(also("404", PEOPLE.nurseryConfirmed, TEAMS.lyrics, "Lyrics"), unchecked(PEOPLE.nurseryConfirmed)), nursery: 1, lyrics: 1 },
  { name: "one person on both, away", make: all(also("404", PEOPLE.nurseryConfirmed, TEAMS.lyrics, "Lyrics"), away(PEOPLE.nurseryConfirmed)), nursery: 1, lyrics: 1 },
  { name: "one person on both, unanswered on the second", make: all(also("404", PEOPLE.nurseryConfirmed, TEAMS.lyrics, "Lyrics"), answered("404", "U")), nursery: 0, lyrics: 1 },
  { name: "one person on both, weeks in a row", make: all(also("404", PEOPLE.lyricsPending, TEAMS.nursery, "Nursery"), weeks(PEOPLE.lyricsPending)), rules: { checkInAfterSundaysInARow: 3 }, nursery: 1, lyrics: 1 },
  { name: "one person on both, a group meeting", make: all(also("404", PEOPLE.nurseryConfirmed, TEAMS.lyrics, "Lyrics"), meeting(PEOPLE.nurseryConfirmed)), nursery: 1, lyrics: 1 },
  { name: "one person on both at two times, a group meeting at the second team's", make: all(later, at("402", "9002"),
    also("404", PEOPLE.nurseryConfirmed, TEAMS.lyrics, "Lyrics"), meeting(PEOPLE.nurseryConfirmed)), nursery: 0, lyrics: 1 },
  // Two teams with a role of the same name.
  { name: "same role name, the second needs people", make: all(helpers, needs(TEAMS.lyrics, "Helper")), nursery: 0, lyrics: 1 },
  { name: "same role name, the second unanswered", make: all(helpers, answered("403", "U")), nursery: 0, lyrics: 2 },
  { name: "same role name, the second away", make: all(helpers, away(PEOPLE.lyricsPending)), nursery: 0, lyrics: 1 },
  { name: "same role name, the second's group meeting", make: all(helpers, meeting(PEOPLE.lyricsPending)), nursery: 0, lyrics: 1 },
  // A scheduled lead beside another role.
  { name: "a lead beside another role", make: lead, rules: LEADS, nursery: 0, lyrics: 0 },
  // (Unanswered: the request, and no lead confirmed.)
  { name: "the lead unanswered", make: all(lead, answered("405", "U")), rules: LEADS, nursery: 2, lyrics: 0 },
  { name: "the lead's background check", make: all(lead, unchecked(CASEY)), rules: LEADS, nursery: 1, lyrics: 0 },
  { name: "the lead away", make: all(lead, away(CASEY)), rules: LEADS, nursery: 1, lyrics: 0 },
  { name: "the lead's group meeting", make: all(lead, meeting(CASEY)), rules: LEADS, nursery: 1, lyrics: 0 },
];

/** Every finding of one check set aside, as a person does it from its card: "This isn't right", or Stop flagging this for a group meeting. */
function allSetAside(c: SundayCapture, r: SundayRules): SundayRules {
  const brief = live(c, CHECKED_NOW, r);
  return { ...r, feedback: [
    ...brief.findings.map((f, i) => ({ type: "correction" as const, id: `c${i}`, at: CHECKED_NOW, note: "", ...briefTarget(f, c.plan_id, brief.plan.dates) })),
    ...(sundayOperations(c, r, { now: CHECKED_NOW })?.group_meetings ?? []).map((m, i) => ({ type: "stop" as const, id: `g${i}`, at: CHECKED_NOW, kind: "group-meeting", scope: { person_id: m.person_id }, labels: {} })),
  ] as never };
}
/** How many things an answer says of a team: its lines, and what its set-aside notice counts. */
function counted(body: string): { listed: number; aside: number; found: boolean } {
  const lines = body.split("\n\n"), found = lines.filter(l => /^This check found nothing for /u.test(l)), notice = lines.filter(l => / set aside by your Church rules, /u.test(l));
  return { listed: lines.length - found.length - notice.length, found: found.length > 0,
    aside: notice.reduce((n, l) => n + (l.startsWith("One ") ? 1 : Number(/^\d+/u.exec(l)![0])), 0) };
}

describe("a kids team's answer counts what is the team's, against a count written here (Codex review 9)", () => {
  for (const w of WRONG) {
    it(w.name, async () => {
      vi.setSystemTime(CHECKED_NOW);
      const capture = w.make(full()), own = { ...PAIR, ...w.rules };
      for (const aside of [false, true]) {
        const a = app({ name: w.name, kind: null, of: "first", main: capture, also: null, now: CHECKED_NOW }, aside ? allSetAside(capture, own) : own);
        for (const [team, n] of [["nursery", w.nursery], ["lyrics", w.lyrics]] as const) {
          const turn = await askOzzie(harnessFor(a, model("sunday.overview", facts)), `Is the ${team} team ready?`, { skills });
          if (turn.state !== "answered") throw new Error(turn.state);
          expect(counted(turn.answer.body), `${team}${aside ? ", set aside" : ""}: ${turn.answer.body}`).toEqual({ listed: aside ? 0 : n, aside: aside ? n : 0, found: n === 0 });
        }
      }
    });
  }

  it("never says \"found nothing\" beside an answer on the team that couldn't be read", async () => {
    vi.setSystemTime(CHECKED_NOW);
    for (const [make, team] of [[answered("403", "X"), "lyrics"], [all(lead, answered("405", "X")), "nursery"]] as const) {
      const a = app({ name: "unread answer", kind: null, of: "first", main: make(full()), also: null, now: CHECKED_NOW }, team === "nursery" ? { ...PAIR, ...LEADS } : PAIR);
      const said = await ask(a, `Is the ${team} team ready?`);
      expect(said, team).not.toContain("found nothing for");
    }
  });
});

// ---- Two services, and some or all of the kids teams named (Codex review 10) ---------------------------
// Two services whose names share a key ("Harbor Worship", "HARBOR WORSHIP"), asked about together: the same people serve on
// both, each thing wrong is on the second alone, and how many things it is for each team is written beside it.

const TWINS = ["Harbor Worship", "HARBOR WORSHIP"] as const;
const DAY2 = "2026-11-25";
/** The second service on the first's own day, so its times overlap the first's. */
const sameDay = (c: SundayCapture): SundayCapture => ({ ...JSON.parse(JSON.stringify(c).replace(/November 25, 2026/gu, "November 22, 2026")
  .replace(/2026-11-2([456])/gu, (_, d: string) => `2026-11-2${Number(d) - 3}`)) as SundayCapture });
const meetingOn = (person: string, day: string): Edit => all(
  rows("groups_group_events", data => data.map(x => ({ ...x, attributes: { ...x.attributes, starts_at: `${day}T14:30:00Z`, ends_at: `${day}T15:00:00Z` } }))),
  rows("groups_person_memberships", () => [], of(PEOPLE.lyricsPending)),
  rows("groups_person_memberships", () => [{ type: "Membership", id: "7100009", attributes: { role: "member" }, relationships: { group: ref("Group", "2879688"), person: ref("Person", person) } }], of(person)));
const awayOn = (person: string, day: string) => rows("person_blockouts", () => [{ type: "Blockout", id: "897", attributes: { starts_at: `${day}T13:00:00Z`, ends_at: `${day}T17:00:00Z`, repeat_frequency: "no_repeat" } }], of(person));
const laterOn = (day: string) => rows("plan_times", data => [...data, { ...data[0]!, id: "9002", attributes: { ...data[0]!.attributes, starts_at: `${day}T16:00:00Z`, ends_at: `${day}T17:00:00Z` } }]);
/** One person on the team at both service times, so their role has no one serving time. */
const atBoth = (id: string) => member(id, x => ({ ...x, relationships: { ...x.relationships, times: times("9001", "9002") } }));
const onTeam = (id: string, team: string, name: string) => member(id, x => ({ ...x, attributes: { ...x.attributes, team_position_name: name }, relationships: { ...x.relationships, team: ref("Team", team) } }));
const needsAt = (team: string, name: string) => rows("needed_positions", data => [...data, { type: "NeededPosition", id: "309", attributes: { quantity: 1, team_position_name: name },
  relationships: { team: ref("Team", team), time: ref("PlanTime", "9001") } }]);

const TWO: SundayRules = { ...rules, kidsTeams: [...PAIR.kidsTeams!, { team_id: SECOND_NURSERY, min_confirmed: 1, name: "Nursery" }, { team_id: SECOND_LYRICS, min_confirmed: 1, name: "Lyrics" }] };
/** Blake is the first service's nursery and, at the second, on a kids team of another name (asked about as "toddlers"). */
const MIXED: SundayRules = { ...rules, kidsTeams: [PAIR.kidsTeams![0]!, { team_id: SECOND_NURSERY, min_confirmed: 1, name: "Nursery" }, { team_id: SECOND_LYRICS, min_confirmed: 1, name: "Toddlers" }] };
/** At the second service: Blake off the nursery and on the other team, with Cameron on its nursery instead. */
const moved = all(onTeam("402", SECOND_LYRICS, "Lyrics"), also("406", PEOPLE.lyricsPending, SECOND_NURSERY, "Nursery"));

/** For each team, the answer's lines for it and whether "found nothing" is said of it; `lyrics` is "toddlers" under MIXED. */
interface Twin { name: string; main?: Edit; also: Edit; rules?: SundayRules; overlap?: true; nursery: [number, boolean]; lyrics: [number, boolean] }
const CLEAN: [number, boolean] = [0, true];
const TWIN: readonly Twin[] = [
  { name: "nothing wrong", also: c => c, nursery: CLEAN, lyrics: CLEAN },
  { name: "the second service's team needs people", also: needsAt(SECOND_LYRICS, "Lyrics"), nursery: CLEAN, lyrics: [1, false] },
  { name: "the second service's request unanswered", also: answered("403", "U"), nursery: CLEAN, lyrics: [2, false] },
  { name: "the second service's team under its rule", also: c => c, rules: { ...TWO, kidsTeams: TWO.kidsTeams!.map(t => t.team_id === SECOND_LYRICS ? { ...t, min_confirmed: 2 } : t) }, nursery: CLEAN, lyrics: [1, false] },
  { name: "the second service's lead is missing", also: c => c, rules: { ...TWO, sundayLeads: [{ team_id: SECOND_LYRICS, lead_position: "Lyrics Lead" }] }, nursery: CLEAN, lyrics: [1, false] },
  { name: "the second service's background check", also: unchecked(PEOPLE.lyricsPending), nursery: CLEAN, lyrics: [1, false] },
  { name: "the second service's blockout", also: awayOn(PEOPLE.lyricsPending, DAY2), nursery: CLEAN, lyrics: [1, false] },
  { name: "the second service's group meeting", also: meetingOn(PEOPLE.lyricsPending, DAY2), nursery: CLEAN, lyrics: [1, false] },
  // One person, on the nursery at one service and elsewhere at the other: what one service found is never the other's team's.
  { name: "a background check of someone on another team at the second service", also: all(moved, unchecked(PEOPLE.nurseryConfirmed)), rules: MIXED, nursery: CLEAN, lyrics: [1, false] },
  { name: "a blockout of someone on another team at the second service", also: all(moved, awayOn(PEOPLE.nurseryConfirmed, DAY2)), rules: MIXED, nursery: CLEAN, lyrics: [1, false] },
  { name: "a group meeting while on another team, the services at the same time", also: all(moved, meetingOn(PEOPLE.nurseryConfirmed, "2026-11-22")), overlap: true, rules: MIXED, nursery: CLEAN, lyrics: [1, false] },
  // A role at two service times has no one serving time: never "found nothing" for its team, and only its team (#H6).
  { name: "the first service's nursery role at two times", main: all(later, atBoth("402")), also: c => c,
    nursery: [0, false], lyrics: CLEAN },
  { name: "the second service's nursery role at two times", also: all(laterOn(DAY2), atBoth("402")), nursery: [0, false], lyrics: CLEAN },
];
/** A kids answer's parts, "Ozzie can't tell" being neither a finding nor "found nothing". */
const twinCounted = (body: string): [number, boolean] => {
  const c = counted(body.split("\n\n").filter(l => l !== CANT_TELL).join("\n\n") || CANT_TELL);
  return [body === CANT_TELL ? 0 : c.listed, c.found];
};
function twins(t: Twin, aside: boolean) {
  const main = (t.main ?? (c => c))(full()), also = t.also(t.overlap ? sameDay(second()) : second()), own = t.rules ?? TWO;
  const hidden = aside ? { ...own, feedback: [allSetAside(main, own), allSetAside(also, own)].flatMap((r, n) => (r.feedback ?? []).map(f => ({ ...f, id: `${n}${f.id}` }))) } : own;
  return app({ name: t.name, kind: null, of: "first", main, also, now: CHECKED_NOW }, hidden, TWINS);
}
const answer = async (a: App, typed: string) => {
  const turn = await askOzzie(harnessFor(a, model("sunday.overview", facts)), typed, { skills });
  if (turn.state !== "answered") throw new Error(`${turn.state}: ${"text" in turn ? turn.text : ""}`);
  return turn.answer;
};

describe("a kids team's answer across two services of one name, against a count written here (Codex review 10, #M1)", () => {
  for (const t of TWIN) {
    it(t.name, async () => {
      vi.setSystemTime(CHECKED_NOW);
      for (const aside of [false, true]) {
        const a = twins(t, aside);
        const other = a.rules.kidsTeams!.some(x => x.name === "Toddlers") ? "toddlers" : "lyrics";
        for (const [team, [n, found]] of [["nursery", t.nursery], [other, t.lyrics]] as const) {
          const { body } = await answer(a, `Is the ${team} team ready?`);
          // (Set aside, a kids team's findings are counted in one notice.)
          const expected = aside && n ? [0, false] : [n, found];
          expect(twinCounted(body), `${team}${aside ? ", set aside" : ""}: ${body}`).toEqual(expected);
          if (aside && n) expect(counted(body).aside, body).toBe(n);
        }
      }
    });
  }
});

describe("a kids team's answer is of its own service's check, as if only that one were watched (Codex review 25, #2, #3)", () => {
  // Blake and Cameron serve on the first service's kids teams and, three days later, on a team of the second's that is no kids team.
  const band = all(onTeam("402", SECOND_LYRICS, "Vocals"), onTeam("403", SECOND_LYRICS, "Drums"));
  const RULED: SundayRules = { ...PAIR, checkInAfterSundaysInARow: 3 };
  const says = async (main: SundayCapture, also: SundayCapture | "unread" | null, r: SundayRules = RULED) => {
    vi.setSystemTime(CHECKED_NOW);
    return Promise.all(["Is the nursery team ready?", "Are the kids teams ready?"].map(async typed => (await answer(app({ name: "own", kind: null, of: "first", main, also, now: CHECKED_NOW }, r), typed)).body));
  };
  const FOUND = ["Nursery", "your kids teams"].map(team => `This check found nothing for ${team} that needs a decision or is worth a look.`);
  const OTHERS: readonly [string, Edit][] = [
    ["nothing wrong", c => c],
    ...band(second()).reads.flatMap((r, i) => [ended("timeout"), inPart].map((end, n): [string, Edit] =>
      [`${r.collection} ${r.person_id ?? r.team_id ?? ""} ${n ? "in part" : "not read"}`, c => ({ ...c, reads: c.reads.map((x, k) => k === i ? end(x) : x) })])),
    ["a plan with no one on it yet", all(rows("team_members", () => []), c => ({ ...c, reads: c.reads.filter(r => r.person_id === undefined && r.people_person_id === undefined && r.groups_person_id === undefined) }))],
    ["a person away", awayOn(PEOPLE.nurseryConfirmed, DAY2)],
    ["an answer that couldn't be read", answered("402", "X")],
    ["a need that couldn't be read", rows("needed_positions", () => [{ type: "NeededPosition", id: "309", attributes: { quantity: null, team_position_name: "Vocals" }, relationships: { team: ref("Team", SECOND_LYRICS) } }])],
  ];
  it("whatever the other service's check didn't read, or lacks", async () => {
    const wrong: string[] = [];
    for (const [name, make] of OTHERS) { const said = await says(full(), make(band(second()))); if (JSON.stringify(said) !== JSON.stringify(FOUND)) wrong.push(`${name}: ${said.join(" | ")}`); }
    expect(wrong).toEqual([]);
    expect(await says(full(), "unread")).toEqual(FOUND);
  });
  it("with a team of the other's marked after both checks, and the team itself marked after its own, as in 0.18.1", async () => {
    const unasked = (c: SundayCapture): SundayCapture => ({ ...c, reads: c.reads.filter(r => r.collection !== BACKGROUND_CHECKS) });
    expect(await says(full(), unasked(band(second())), { ...RULED, kidsTeams: [...RULED.kidsTeams!, { team_id: SECOND_LYRICS, min_confirmed: 1, name: "Band" }] })).toEqual(FOUND);
    expect(await says(unasked(full()), null)).toEqual(FOUND);
    expect(await says(unasked(full()), band(second()))).toEqual(FOUND);
  });
  it("and is what it would be with that service alone, whatever of its own wasn't read", async () => {
    const wrong: string[] = [];
    let held = 0;
    for (const [i, r] of full().reads.entries()) for (const end of [ended("timeout"), inPart]) {
      const main = { ...full(), reads: full().reads.map((x, k) => k === i ? end(x) : x) }, [alone, two] = [await says(main, null), await says(main, band(second()))];
      if (alone.includes(CANT_TELL)) held++;
      if (JSON.stringify(alone) !== JSON.stringify(two)) wrong.push(`${r.collection} ${r.person_id ?? r.team_id ?? ""}: ${alone.join(" | ")} BUT ${two.join(" | ")}`);
    }
    expect(wrong).toEqual([]);
    expect(held).toBeGreaterThan(10);
  });
  it("and of both, where it serves at both, or may", async () => {
    const both: SundayRules = { ...RULED, kidsTeams: [...RULED.kidsTeams!, { team_id: SECOND_NURSERY, min_confirmed: 1, name: "Nursery" }] };
    const [nursery] = await says(full(), failed("person_blockouts", blake)(second()), both);
    expect(nursery).toBe(CANT_TELL);
    expect(await says(full(), failed("team_members")(second()), both)).toEqual([CANT_TELL, CANT_TELL]);
    expect(await says(full(), "unread", both)).toEqual([CANT_TELL, CANT_TELL]);
  });
  it("nor says who is scheduled wasn't read, of a team on none of the plans, when it was", async () => {
    vi.setSystemTime(CHECKED_NOW);
    const r: SundayRules = { ...RULED, kidsTeams: [...RULED.kidsTeams!, { team_id: "7593399", min_confirmed: 1, name: "Toddlers" }] };
    for (const also of [null, band(second())]) {
      const { body, gaps } = await answer(app({ name: "own", kind: null, of: "first", main: full(), also, now: CHECKED_NOW }, r), "Is the toddlers team ready?");
      expect(body).toBe(CANT_TELL);
      expect(gaps.join(" ")).toMatch(/1 kids team isn't on/u);
      expect(gaps.join(" ")).not.toMatch(/didn't fully load/u);
    }
  });
  it("nor is \"no one else on the team\" of a role held back by a service of the same name", async () => {
    vi.setSystemTime(CHECKED_NOW);
    const who = async (main: Edit, also: Edit) => (await answer(app({ name: "own", kind: null, of: "first", main: main(nurseryShort(TEAMS.nursery)(full())), also: also(band(second())), now: CHECKED_NOW }, RULED, TWINS), "Who could cover the nursery?")).body;
    expect(await who(c => c, failed("team_members"))).toContain("The check found no one else on the team for Nursery volunteer (Harbor Worship).");
    expect(await who(failed("team_position_assignments"), c => c)).not.toContain("no one else on the team");
  });
});

describe("each service's rooms and group meetings are its own, whichever checks are gone (Codex review 26, #2)", () => {
  /** A service's check now: read whole, with its group meetings not read, the same two as saved copies, or gone (deleted, let go or not opened). */
  const PARTS_NOW = ["whole", "groups not read", "kept", "kept, groups not read", "gone"] as const;
  type Now = typeof PARTS_NOW[number];
  /** (A saved copy read whole says what it found, as of its own check, as 0.18.1's does.) */
  const WHOLE: ReadonlySet<Now> = new Set(["whole", "kept"]);
  const NAMES = [WEEKEND, YOUTH, "Midweek (fictional)"] as const, KIDS = [TEAMS.nursery, SECOND_NURSERY, "9593352"], TEAM_NAMES = ["Nursery", "Toddlers", "Preschool"];
  const third = (): SundayCapture => ({ ...JSON.parse(JSON.stringify(second()).replace(/\b85933(5[024])\b/gu, "95933$1").replace(/4200000(\d)/gu, "4300000$1")) as SundayCapture, service_type_id: "1800", plan_id: "95000001" });
  const THREE: SundayRules = { ...PAIR, kidsTeams: KIDS.map((team_id, i) => ({ team_id, min_confirmed: 1, name: TEAM_NAMES[i]! })) };
  /** The harness's data as App.tsx makes it of the services watched, the first one's own check among those that may be gone. */
  const dataOf = (now: readonly Now[], drop = false): App => {
    const checks = [full, second, third].slice(0, now.length).map((make, i): SundayCapture | null => {
      const c = now[i]!.endsWith("groups not read") ? failed("groups_person_memberships")(make()) : make();
      return now[i] === "gone" ? null : now[i]!.startsWith("kept") ? { ...c, kind: "recording" } : c;
    });
    const r: SundayRules = { ...THREE, kidsTeams: THREE.kidsTeams!.slice(0, now.length) }, [main, ...rest] = checks as [SundayCapture | null, ...(SundayCapture | null)[]], also = rest.filter(c => c !== null), nameAt = (c: SundayCapture) => NAMES[checks.indexOf(c)]!;
    const briefOf = (c: SundayCapture): SundayBrief => ({ ...buildSundayBrief(c, r, CHECKED_NOW), mode: c.kind === "recording" ? "recording" : "live" });
    const named = also.map(c => ({ plan_id: c.plan_id, brief: briefOf(c), name: nameAt(c) })), ops = otherOperations(main, also, r, { now: CHECKED_NOW });
    const others = named.map((p, i) => ({ ...p, decisions: [], operations: drop ? null : ops[i]!.operations, roomsWith: ops[i]!.roomsWith }));
    const first = main && { brief: briefOf(main), name: NAMES[0] }, lost = NAMES.filter((_, i) => now[i] === "gone"), base = main ?? also[0]!, teams = teamServices(first, named);
    const data = buildHarnessData({ capture: mergedNames(base, also.filter(c => c !== base)), ...(now.length > 1 ? { captures: [...(main ? [main] : []), ...also].map(capture => ({ service: nameAt(capture), capture })) } : {}),
      fictional: false, rules: r, decisions: [], status: { state: "connected", organization: "1001", checked_at_ms: 1, source: "test", problem: null, scopes: "services-and-operations" }, configured: true, now: CHECKED_NOW,
      brief: mergeParts(first && { brief: first.brief, decisions: [] }, others)!.brief, operations: main && sundayOperations(main, r, { now: CHECKED_NOW, ...(firstRoomsWith(main, also, r, CHECKED_NOW) !== null ? { rooms: false as const } : {}) }),
      ...(teams ? { serviceOfTeam: teams } : {}), ...(now.length > 1 ? askServices(first, named, lost) : {}), ...(others.length ? { alsoOperations: harnessOperations(others) } : {}), ...(lost.length ? { unread: true } : {}) });
    return { data } as App;
  };
  const clear = (team: string) => `This check found nothing for ${team} that needs a decision or is worth a look.`;
  const every = (n: number): Now[][] => n ? every(n - 1).flatMap(l => PARTS_NOW.map(p => [...l, p])) : [[]];
  for (const n of [1, 2, 3]) it(`${n} service${n > 1 ? "s" : ""}: a kids team has an all-clear only from its own service's check, read whole`, async () => {
    vi.setSystemTime(CHECKED_NOW);
    const wrong: string[] = [];
    for (const now of every(n)) {
      if (now.every(p => p === "gone")) continue;
      // Of each team: whether its own service's check, read whole, found nothing.
      for (const [i, part] of now.entries()) {
        const { body } = await answer(dataOf(now), `Is the ${TEAM_NAMES[i]!.toLowerCase()} team ready?`), said = body.includes(clear(TEAM_NAMES[i]!));
        if (said !== WHOLE.has(part)) wrong.push(`${now.join(" / ")} | ${TEAM_NAMES[i]}: ${body}`);
      }
      const { body } = await answer(dataOf(now), "Are the kids teams ready?");
      if (body.includes(clear("your kids teams")) !== now.every(p => WHOLE.has(p)) && now.length > 1) wrong.push(`${now.join(" / ")} | all: ${body}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
  it("nor is one said where a check's group meetings weren't read and nothing says so but its own reads", async () => {
    vi.setSystemTime(CHECKED_NOW);
    expect((await answer(dataOf(["whole", "groups not read"], true), "Is the toddlers team ready?")).body).toBe(CANT_TELL);
    expect((await answer(dataOf(["gone", "groups not read"], true), "Is the toddlers team ready?")).body).toBe(CANT_TELL);
  });
});

describe("\"your kids teams\" only of every one of them (Codex review 10, #H7)", () => {
  const THREE: SundayRules = { ...PAIR, kidsBackgroundChecks: false, kidsTeams: [...PAIR.kidsTeams!, { team_id: TEAMS.greeter, min_confirmed: 1, name: "Toddlers" }] };
  const short: SundayRules = { ...THREE, kidsTeams: THREE.kidsTeams!.map(t => t.name === "Toddlers" ? { ...t, min_confirmed: 2 } : t) };
  const found = (team: string) => `This check found nothing for ${team} that needs a decision or is worth a look.`;
  const said = async (r: SundayRules, typed: string) => {
    vi.setSystemTime(CHECKED_NOW);
    return (await answer(app({ name: "kids", kind: null, of: "first", main: full(), also: null, now: CHECKED_NOW }, r), typed)).body.split("\n\n");
  };
  it("names the teams when only some are asked about", async () => {
    expect(await said(THREE, "Are the Nursery and Lyrics teams ready?")).toEqual([found("Nursery"), found("Lyrics")]);
    expect(await said(THREE, "Are Nursery, Lyrics and Toddlers ready?")).toEqual([found("your kids teams")]);
    expect(await said(THREE, "Are the kids teams ready?")).toEqual([found("your kids teams")]);
  });
  it("says so of those it names alone, with kids teams as such asked about too, as 0.18.1 chose them (Codex review 22, #3, #4)", async () => {
    // (Toddlers is the greeter team, one confirmed person against a minimum of two: no all-clear is said of it.)
    for (const [typed, teams] of [["Are the kids teams ready, especially Nursery and Lyrics?", ["Nursery", "Lyrics"]], ["Are the kids teams ready, especially the nursery?", ["Nursery"]],
      ["Is the nursery ready, and the other kids teams?", ["Nursery"]]] as const) expect(await said(short, typed), typed).toEqual(teams.map(found));
    expect(await said(short, "Are the kids teams ready?")).toEqual([expect.stringMatching(/Greeter .* has 1 confirmed person/u)]);
  });
});

describe("two services of one name are asked about together, and every warning of either is said (Codex review 10, #H5)", () => {
  const state = (main: SundayCapture, also: SundayCapture | "unread"): State => ({ name: "twins", kind: null, of: "second", main, also, now: CHECKED_NOW });
  const denied = (person: string) => (c: SundayCapture) => edit(c, BACKGROUND_CHECKS, ended("denied"), of(person));
  const repeating = (person: string) => rows("person_blockouts", () => [{ type: "Blockout", id: "898",
    attributes: { starts_at: "2026-10-04T13:00:00Z", ends_at: "2026-10-04T17:00:00Z", repeat_frequency: "every_1_week" } }], of(person));
  it("says the second's unread background check and repeating blockout, whichever spelling is typed", async () => {
    vi.setSystemTime(CHECKED_NOW);
    for (const name of TWINS) {
      const checks = app(state(full(), denied(PEOPLE.nurseryConfirmed)(second())), TWO, TWINS);
      const said = await ask(checks, `What still needs a decision at ${name}? Any background checks missing?`);
      expect(said, name).toContain("Background checks for 1 person: Planning Center didn't allow it.");
      expect(allClear(said) && !limited(said), said).toBe(false);
      const blockout = app(state(full(), repeating(PEOPLE.nurseryConfirmed)(second())), NO_KEPT, TWINS);
      expect(await ask(blockout, `Is there anything I need to decide for ${name}?`, "sunday.overview", NOTHING), name)
        .toContain("Blockouts for 1 scheduled person couldn't be checked for this service time.");
    }
  });
  it("never says an all-clear for the name while one of the two isn't read", async () => {
    vi.setSystemTime(CHECKED_NOW);
    for (const name of TWINS) {
      for (const [typed, tool, say, r] of [
        [`Is there anything I need to decide for ${name}?`, "sunday.overview", NOTHING, NO_KEPT],
        [`Which roles at ${name} still need people?`, "sunday.open_needs", facts, PAIR],
        [`Are any rooms double booked at ${name}?`, "rooms.conflicts", facts, PAIR],
        [`Does any group meet while someone serves at ${name}?`, "groups.clashes", facts, PAIR],
        [`Any background check problems at ${name}?`, "sunday.overview", facts, PAIR],
      ] as const) {
        const said = await ask(app(state(full(), "unread"), r, TWINS), typed, tool, say);
        expect(allClear(said) && !limited(said), `${typed}\n${said}`).toBe(false);
      }
    }
  });
});

describe("warnings that count people are counted from the checks, once, on the Mac and the phone (Codex review 10, #M2)", () => {
  const repeating = (person: string) => rows("person_blockouts", () => [{ type: "Blockout", id: "898",
    attributes: { starts_at: "2026-10-04T13:00:00Z", ends_at: "2026-10-04T17:00:00Z", repeat_frequency: "every_1_week" } }], of(person));
  const denied = (person: string) => (c: SundayCapture) => edit(c, BACKGROUND_CHECKS, ended("denied"), of(person));
  /** Their row says yes and no time, so whether their group meets while they serve can't be told. */
  const noTime = (id: string) => member(id, x => ({ ...x, relationships: { ...x.relationships, times: times() } }));
  const two = (main: Edit, also: Edit, r: SundayRules) => {
    vi.setSystemTime(CHECKED_NOW);
    return app({ name: "two", kind: null, of: "first", main: main(full()), also: also(second()), now: CHECKED_NOW }, r);
  };
  const everywhere = async (a: App) => ({
    ask: await ask(a, "Is there anything I need to decide?", "sunday.overview", NOTHING), writeup: await writeup(a), thursday: device(false, () => thursday(a)), spoken: spoken(a),
    overview: await ask(a, "How are we doing?"), kids: await ask(a, "Is the nursery team ready?"),
  });
  it("counts each person once across services", async () => {
    for (const [main, also, n] of [[PEOPLE.nurseryConfirmed, PEOPLE.lyricsPending, "2 scheduled people"], [PEOPLE.nurseryConfirmed, PEOPLE.nurseryConfirmed, "1 scheduled person"]] as const) {
      const a = two(repeating(main), repeating(also), NO_KEPT), line = `Blockouts for ${n} couldn't be checked for this service time.`;
      const said = await everywhere(a);
      for (const surface of ["ask", "writeup", "thursday", "spoken", "overview"] as const) {
        expect(said[surface], surface).toContain(line);
        expect(said[surface].match(/Blockouts for \d/gu), surface).toHaveLength(1);
      }
      expect(device(true, () => today(a)), "phone").toContain(main === also ? "1 person's repeating blockouts" : "2 people's repeating blockouts");
      // A question that names one service counts that service's alone.
      expect(await ask(a, `Is there anything I need to decide for ${YOUTH}?`, "sunday.overview", NOTHING)).toContain("Blockouts for 1 scheduled person couldn't be checked");
    }
  });
  it("counts background checks and group meetings the same way", async () => {
    const checks = two(denied(PEOPLE.nurseryConfirmed), denied(PEOPLE.lyricsPending), TWO);
    const said = await ask(checks, "Is the nursery team ready, and any background check problems?");
    expect(said).toContain("Background checks for 2 people: Planning Center didn't allow it.");
    expect(said.match(/Background checks for \d/gu)).toHaveLength(1);
    const groups = two(noTime("402"), noTime("403"), NO_KEPT), line = "Group meetings for 2 people: their serving time couldn't be confirmed.";
    const out = await everywhere(groups);
    for (const surface of ["thursday", "spoken"] as const) expect(out[surface], surface).toContain(line);
    expect(await ask(groups, "Does any group meet while someone serves?", "groups.clashes")).not.toContain("Group meetings for 1 person");
    expect(await section(groups, "What this check couldn't cover")).toContain(line);
  });
});

// ---- Ask against the Services page, case by case (Codex review 10) -------------------------------------
// Whatever a service's page says couldn't be checked or needs a decision, Ask never answers all clear about that service,
// or "found nothing" about that team, without it being said.

/** A page's cards, and its "What I didn't check". */
const parts = (p: string) => { const [cards = "", unchecked = ""] = p.split("What I didn't check"); return { cards, unchecked }; };
/** A team's answer says nothing of rooms or follow-ups, so their lines aren't the team's. */
const NOT_A_TEAMS = /(?:Room list|Room bookings|Follow-up workflows|Follow-ups in \d+ workflows?): [^.]+\./gu;
const WANTS = /(?<!Nothing )(?<!nothing that )(?:Needs a decision|needs? a decision\b)|couldn't (?:be )?check/u;
async function tied(a: App): Promise<string[]> {
  const pages = [device(false, () => text(page(a, a.brief, a.operations, a.others.length ? TWINS[0] : undefined))),
    ...a.others.map(o => device(false, () => text(page(a, o.brief, o.operations, TWINS[1]))))];
  const wrong: string[] = [];
  const concern = a.unread || pages.some(p => WANTS.test(p));
  // Background checks never reach the AI: where they are all that needs a decision, Ask says how many on this Mac, by the
  // pages' own count, and never the overview's "Some findings are shown only in Ozzie on this Mac" (issue 247).
  const checks = (own: readonly string[]) => own.reduce((n, p) => n + Number(/(\d+) things? needs? a decision/u.exec(p)?.[1] ?? 0), 0);
  const onlyChecks = a.merged.findings.some(f => f.kind === "background-check" && f.tone === "decision")
    && a.merged.findings.every(f => f.kind === "background-check" || f.tone !== "decision");
  for (const [typed, say] of [["How are we doing?", facts], [`Is there anything I need to decide for ${TWINS[1]}?`, facts]] as const) {
    if (!a.several && typed !== "How are we doing?") continue;
    const said = await ask(a, typed, "sunday.overview", say);
    // (Asked about one service by name, only its own page: the second's.)
    const mine = typed === "How are we doing?" ? concern : a.unread || WANTS.test(pages[1]!);
    // (What the answer adds from the page, "Also on the Services page, needing a decision", is it being said.)
    const n = onlyChecks ? checks(typed === "How are we doing?" ? pages : [pages[1]!]) : 0;
    const told = n > 0 && said.includes(checksToDecide(n)) && !said.includes("shown only in Ozzie on this Mac");
    if (n > 0 && !told || !n && /about (?:a )?background checks?, so/u.test(said)) wrong.push(`${a.name}: ${typed}, ${n} background checks\n${said}\n${pages.join("\n")}`);
    if (mine && allClear(said) && !limited(said) && !said.includes("needing a decision:")) wrong.push(`${a.name}: ${typed}\n${said}\n${pages.join("\n")}`);
  }
  for (const team of [...new Set(a.rules.kidsTeams!.flatMap(t => t.name ? [t.name] : []))]) {
    const ids = new Set(a.rules.kidsTeams!.filter(t => t.name === team).map(t => t.team_id));
    // (A role name another team holds too doesn't say whose card it is: the counts above cover those.)
    const elsewhere = new Set(a.merged.positions.filter(p => !ids.has(p.team_id)).map(p => p.name));
    const roles = [...new Set([team, ...a.merged.positions.filter(p => ids.has(p.team_id)).map(p => p.name)])].filter(r => !elsewhere.has(r));
    const carded = a.unread || pages.some(p => roles.some(r => parts(p).cards.includes(r)));
    const unchecked = pages.some(p => /couldn't (?:be )?check|: (?:Planning Center didn't allow it|took too long|only partly read|couldn't be read)/u.test(parts(p).unchecked.replace(NOT_A_TEAMS, "")));
    const said = await ask(a, `Is the ${team.toLowerCase()} team ready?`);
    const found = said.includes(`found nothing for ${team} `) || said.includes("found nothing for your kids teams");
    if (found && (carded || (unchecked && !limited(said)))) wrong.push(`${a.name}: ${team}\n${said}\n${pages.join("\n")}`);
  }
  return wrong;
}

describe("Ask never says all clear about what a Services page says wants a look (Codex review 10; issue 247)", () => {
  for (const services of [1, 2] as const) {
    it(`every missing part, ${services} service${services === 2 ? "s" : ""}`, async () => {
      const wrong: string[] = [];
      for (const state of states(services)) {
        vi.setSystemTime(state.now);
        wrong.push(...await tied(app(state, services === 2 ? TWO : PAIR, TWINS)));
      }
      expect(wrong.map(w => w.slice(0, 900))).toEqual([]);
    });
  }
  it("every kids team case, on one service and across two", async () => {
    vi.setSystemTime(CHECKED_NOW);
    const wrong: string[] = [];
    for (const w of WRONG) {
      wrong.push(...await tied(app({ name: w.name, kind: null, of: "first", main: w.make(full()), also: null, now: CHECKED_NOW }, { ...PAIR, ...w.rules }, TWINS)));
    }
    for (const t of TWIN) wrong.push(...await tied(twins(t, false)));
    expect(wrong.map(w => w.slice(0, 900))).toEqual([]);
  });
});

// ---- What a leader types, against the second service in each state (Codex review 11) --------------------
// The first service is read whole and clear. The second is one of seven things, under another name or one that reads the
// same. What each question covers, and what of it was read, is written here as plain facts, not worked out.

/** Everything the app can say to mean "there is none of that": never of something it didn't read. */
const NOT_THERE = [...ALL_CLEAR, /has no open need/u, /(?<![\d,])0 pending requests/u, /(?<![\d,])0 people reached/u, /found no one else/u, /Everyone listed/u, /Nobody listed/u,
  /(?<![\d,])0 roles that still need people/u];
const notThere = (s: string) => NOT_THERE.some(r => r.test(s));

/** A greeter short on the second service's plan. */
const short = (c: SundayCapture): SundayCapture => edit(c, "needed_positions", r => withRows(r, [{ type: "NeededPosition", id: "777",
  attributes: { quantity: 1, team_position_name: "Greeter" }, relationships: { team: { data: { type: "Team", id: "8593350" } } } }]));
/** Read eight hours before the rest, so out of date on its own. */
const old = (c: SundayCapture): SundayCapture => JSON.parse(JSON.stringify(c).replace(/2026-11-20T1\d:/gu, "2026-11-20T03:")) as SundayCapture;

type Second = "clear" | "short" | "read in part" | "failed" | "not read" | "waiting" | "out of date";
const SECONDS: readonly [Second, () => State["also"]][] = [["clear", () => second()], ["short", () => short(second())], ["read in part", () => partly("team_members")(second())],
  ["failed", () => failed("team_members")(second())], ["not read", () => "unread"], ["waiting", () => "waiting"], ["out of date", () => old(second())]];

/**
 * What a question rests on. "needs": open roles, so a short greeter must be said. "people": who is scheduled, so a second
 * service whose team members weren't read whole says nothing is nothing. "calendar": rooms, which its team members don't
 * touch. "first": the church's follow-ups, which the second service holds none of.
 */
type Rest = "needs" | "people" | "calendar" | "first";
interface Shape {
  /** `name`: a service's name, put where the question names one. */
  typed: (name: string) => string;
  tool: string;
  /** The service named, if any. */
  names?: Of;
  rests: Rest;
  /** The AI's part: the facts it picks (every one of the result's), or that nothing needs a decision. */
  say?: "nothing";
  /** A role the model asks about, by the label the question was sent with. */
  role?: true;
  /** Both services named: the second's name is put in. */
  both?: true;
  /** No all-clear is ever the answer to it. */
  never?: true;
  rules?: SundayRules;
}
const CHECKINS: SundayRules = { ...rules, checkInAfterSundaysInARow: 52 };
const SHAPES: readonly Shape[] = [
  { typed: () => "Who could cover Greeter?", tool: "sunday.who_could_help", role: true, rests: "needs" },
  { typed: n => `Who could cover Greeter at ${n}?`, tool: "sunday.who_could_help", role: true, rests: "needs", names: "first" },
  { typed: n => `Who could cover Greeter at ${n}?`, tool: "sunday.who_could_help", role: true, rests: "needs", names: "second" },
  { typed: () => "Is Greeter covered?", tool: "sunday.who_could_help", role: true, rests: "needs" },
  { typed: () => "Are the kids teams ready?", tool: "sunday.overview", rests: "people" },
  // (Naming a service, a kids question gets that service's overview, so its open roles too.)
  { typed: n => `Are the kids teams ready at ${n}?`, tool: "sunday.overview", rests: "needs", names: "second" },
  { typed: () => "Is the nursery ready?", tool: "sunday.overview", rests: "people" },
  { typed: () => "Are the kids roles in Nursery covered?", tool: "sunday.overview", rests: "people" },
  { typed: () => "What wasn't checked?", tool: "sunday.not_checked", rests: "people", never: true },
  { typed: () => "What still needs a decision?", tool: "sunday.overview", say: "nothing", rests: "needs", rules: NO_KEPT },
  { typed: n => `What still needs a decision at ${n}?`, tool: "sunday.overview", say: "nothing", rests: "needs", names: "first", rules: NO_KEPT },
  { typed: n => `What still needs a decision at ${n}?`, tool: "sunday.overview", say: "nothing", rests: "needs", names: "second", rules: NO_KEPT },
  { typed: () => "Is there anything I need to decide?", tool: "sunday.overview", say: "nothing", rests: "needs", rules: NO_KEPT },
  { typed: () => "Is everything ready?", tool: "sunday.overview", say: "nothing", rests: "needs", rules: NO_KEPT },
  { typed: () => "How are we doing?", tool: "sunday.overview", rests: "needs" },
  { typed: () => "What still needs a decision?", tool: "sunday.overview", rests: "needs" },
  { typed: n => `What still needs a decision at ${n}?`, tool: "sunday.open_needs", rests: "needs", names: "second" },
  { typed: n => `How is ${n} looking?`, tool: "sunday.overview", rests: "needs", names: "second" },
  { typed: () => "Any background checks missing?", tool: "sunday.overview", rests: "people" },
  { typed: n => `Any background check problems at ${n}?`, tool: "sunday.overview", rests: "people", names: "second" },
  { typed: () => "Are any rooms double booked?", tool: "rooms.conflicts", rests: "calendar" },
  { typed: n => `Are any rooms double booked at ${n}?`, tool: "rooms.conflicts", rests: "calendar", names: "second" },
  { typed: () => "Any follow-ups without an owner?", tool: "followups.unowned", rests: "first" },
  { typed: () => "Does any group meet while someone serves?", tool: "groups.clashes", rests: "people" },
  { typed: n => `Does any group meet while someone serves at ${n}?`, tool: "groups.clashes", rests: "people", names: "second" },
  { typed: () => "Who hasn't accepted yet?", tool: "sunday.pending_requests", rests: "people" },
  { typed: n => `Who hasn't accepted yet at ${n}?`, tool: "sunday.pending_requests", rests: "people", names: "second" },
  { typed: () => "Is anyone due for a check-in?", tool: "sunday.rule_checkins", rests: "people", rules: CHECKINS },
  { typed: () => "Which roles still need people?", tool: "sunday.open_needs", rests: "needs" },
  { typed: n => `Which roles still need people at ${n}?`, tool: "sunday.open_needs", rests: "needs", names: "second" },
  // (Both named: everything.)
  { typed: n => `Are the kids teams ready at ${WEEKEND} and ${n}?`, tool: "sunday.overview", rests: "needs", both: true },
  { typed: n => `What still needs a decision at ${WEEKEND} and ${n}?`, tool: "sunday.overview", say: "nothing", rests: "needs", both: true, rules: NO_KEPT },
  { typed: n => `Which roles still need people at ${WEEKEND} and ${n}?`, tool: "sunday.open_needs", rests: "needs", both: true },
  { typed: n => `Are any rooms double booked at ${WEEKEND} and ${n}?`, tool: "rooms.conflicts", rests: "calendar", both: true },
  { typed: n => `Does any group meet while someone serves at ${WEEKEND} or ${n}?`, tool: "groups.clashes", rests: "people", both: true },
];

/** As `model`, asking about the role the question was sent with, and picking every fact. */
function picks(shape: Shape): ModelStep {
  let turn = 0;
  return async (request: AgentStepRequest): Promise<AgentStepReply> => {
    if (turn++ === 0) {
      const role = /\[Role \d+\]/u.exec(JSON.stringify(request.messages.filter(m => m.role === "user")))?.[0];
      return { content: "", tool_calls: [{ id: "c1", name: shape.tool, arguments: shape.role && role ? JSON.stringify({ role }) : "{}" }], finish: "tool_calls" };
    }
    const results = request.messages.filter(m => m.role === "tool").map(m => (m as { content: string }).content).join("");
    const ids = [...new Set([...results.matchAll(/"fact":"(f\d+)"/gu)].map(m => m[1]!))];
    return { content: shape.say === "nothing" ? NOTHING() : JSON.stringify({ answer: "facts", facts: ids.slice(0, 20) }), tool_calls: [], finish: "stop" };
  };
}
async function typedAnswer(a: App, typed: string, shape: Shape): Promise<string> {
  const turn = await askOzzie(harnessFor(a, picks(shape)), typed, { skills });
  return turn.state === "answered" ? [turn.answer.body, ...turn.answer.gaps].join("\n") : "text" in turn ? turn.text : turn.state;
}

describe("what a leader types, against the second service in each state (Codex review 11)", () => {
  for (const [spelled, secondName] of [["another name", YOUTH], ["a name that reads the same", "WEEKEND SERVICE"]] as const) {
    it(`${spelled}: nothing is said to be nothing about what wasn't read, and the true all-clear is said`, async () => {
      const wrong: string[] = [];
      vi.setSystemTime(CHECKED_NOW);
      for (const shape of SHAPES) {
        for (const [second, also] of SECONDS) {
          const state: State = { name: second, kind: null, of: "second", main: full(), also: also(), now: CHECKED_NOW };
          const a = app(state, shape.rules ?? rules, [WEEKEND, secondName]);
          const typed = shape.typed(shape.names === "second" || shape.both ? secondName : WEEKEND);
          const said = await typedAnswer(a, typed, shape);
          const say = (why: string) => wrong.push(`${typed} | second ${second}: ${why}\n${said.slice(0, 500)}`);
          // The facts. A name that reads the same covers both services, whichever was typed.
          const same = secondName !== YOUTH;
          const asksSecond = shape.rests !== "first" && (same || shape.names !== "first");
          const unread = second === "read in part" || second === "failed" ? shape.rests === "needs" || shape.rests === "people" : second === "not read" || second === "out of date";
          const found = second === "short" && shape.rests === "needs" && asksSecond;
          if (!asksSecond || (!unread && !found)) {
            // Everything asked about was read and clear (one waiting for its next plan has nothing to read).
            const waits = (shape.names === "second" || shape.both === true) && !same && second === "waiting";
            if (waits && !said.includes("waiting for its next plan")) say("a waiting service named: its line");
            // (Beside a read one, its line stands with the answer about that one: Codex review 32, #4.)
            if (waits && !shape.both) { if (notThere(said)) say("a waiting service named alone: nothing said of it"); }
            // (The church's follow-ups are the first service's, but one out-of-date check leaves the whole marked so.)
            else if (!shape.never && (!notThere(said) || limited(said) && !(second === "out of date" && shape.rests === "first"))) say("the true all-clear is lost");
          } else if (found) {
            // (An AI that answers "nothing" beside it is refused, so nothing false is shown.)
            if (notThere(said)) say("an all-clear beside a short greeter");
            if (!/Greeter|1 (?:thing|role|more)/u.test(said) && !(shape.say === "nothing" && said.includes("couldn't back that answer up"))) say("the short greeter is neither said nor counted");
          } else if (second === "out of date") {
            if (notThere(said) && !limited(said)) say("an all-clear about an out-of-date check, with no limit");
          } else if (notThere(said)) say("says there is none about something not read");
          // A part not read is never put on the service that was read.
          if (shape.role && second !== "short" && second !== "clear" && second !== "waiting" && secondName === YOUTH && said.includes(`(${WEEKEND})`)) say("puts what wasn't read on the other service");
          // Nothing of a service not asked about.
          if (!asksSecond && shape.names === "first" && (said.includes(secondName) || (second === "short" && /still needs/u.test(said)))) say("says something of a service not asked about");
        }
      }
      expect(wrong).toEqual([]);
    }, 300_000);
  }

  it("beside a service not read, still says what the one that was read couldn't check", async () => {
    vi.setSystemTime(CHECKED_NOW);
    const main = failed(BACKGROUND_CHECKS, blake)(full());
    const a = app({ name: "not read", kind: null, of: "second", main, also: "unread", now: CHECKED_NOW }, rules);
    const said = await typedAnswer(a, "How are we doing?", { typed: () => "", tool: "sunday.overview", rests: "needs" });
    expect(said).toContain("Nothing in what was read needs a decision.");
    expect(said).toMatch(/Background checks for /u);
  });

  it("asked about the second service alone, says nothing of the first one's opening", async () => {
    vi.setSystemTime(CHECKED_NOW);
    const main = edit(full(), "needed_positions", r => withRows(r, [{ type: "NeededPosition", id: "778",
      attributes: { quantity: 1, team_position_name: "Greeter" }, relationships: { team: { data: { type: "Team", id: "7593350" } } } }]));
    const wrong: string[] = [];
    for (const shape of SHAPES.filter(x => x.names === "second")) {
      const a = app({ name: "first short", kind: null, of: "first", main, also: second(), now: CHECKED_NOW }, shape.rules ?? rules);
      const said = await typedAnswer(a, shape.typed(YOUTH), shape);
      if (/still needs 1 /u.test(said) || said.includes(WEEKEND) || (!shape.never && !notThere(said))) wrong.push(`${shape.typed(YOUTH)}\n${said.slice(0, 500)}`);
    }
    expect(wrong).toEqual([]);
  });
});

// ---- One kind of read not completed, and what each "none" rests on (Codex review 11, #H5) --------------------
// A church that can't read blockouts must still hear that Greeter has no open need. What each question rests on is written
// here as plain facts: the reads that, not completed, leave it unknown. Every other one leaves the answer true and said.

const ONE_READ = ["person_blockouts", "person_schedules", "team_leaders", "needed_positions", "team_members", "team_position_assignments"] as const;
type OneRead = typeof ONE_READ[number];
/** The nursery asks for one more, with no one on its team's list: "no one else on the team" where that is known. */
const nurseryShort = (team: string) => (c: SundayCapture): SundayCapture => edit(edit(c, "team_position_assignments", r => withRows(r, [])), "needed_positions",
  r => withRows(r, [{ type: "NeededPosition", id: "779", attributes: { quantity: 1, team_position_name: "Nursery volunteer" }, relationships: { team: { data: { type: "Team", id: team } } } }]));
const NONES: readonly (Shape & { none: RegExp; rests: Rest; on: readonly OneRead[]; short?: true })[] = [
  { typed: () => "Who could cover Greeter?", tool: "sunday.who_could_help", role: true, rests: "needs", none: /has no open need/u, on: ["needed_positions", "team_members"] },
  { typed: () => "Which roles still need people?", tool: "sunday.open_needs", rests: "needs", none: /no role that still needs people/u, on: ["needed_positions", "team_members"] },
  { typed: () => "Who hasn't accepted yet?", tool: "sunday.pending_requests", rests: "people", none: /0 pending requests/u, on: ["team_members"] },
  { typed: () => "Is anyone due for a check-in?", tool: "sunday.rule_checkins", rests: "people", rules: CHECKINS, none: /0 people reached/u, on: ["team_members", "person_schedules"] },
  { typed: () => "Are any rooms double booked?", tool: "rooms.conflicts", rests: "calendar", none: /No room booking overlaps were found/u, on: [] },
  { typed: () => "Any follow-ups without an owner?", tool: "followups.unowned", rests: "first", none: /No overdue follow-ups without an owner were found/u, on: [] },
  { typed: () => "Does any group meet while someone serves?", tool: "groups.clashes", rests: "people", none: /has a group meeting at the same time\./u, on: ["team_members"] },
  // (With the need itself not read there is no opening to say it beside.)
  { typed: () => "Who could cover the nursery?", tool: "sunday.overview", rests: "needs", short: true, none: /found no one else on the team/u, on: ["needed_positions", "team_members", "team_position_assignments"] },
];

describe("one kind of read not completed leaves unknown only what rests on it (Codex review 11, #H5)", () => {
  for (const [who, services, of] of [["the only service", 1, "first"], ["the second service", 2, "second"]] as const) {
    it(`${who}: each "none" is still said where its own reads completed, and never where they didn't`, async () => {
      const wrong: string[] = [];
      vi.setSystemTime(CHECKED_NOW);
      for (const q of NONES) for (const part of [null, ...ONE_READ]) {
        const broken = (make: () => SundayCapture, team: string) => {
          const c = q.short ? nurseryShort(team)(make()) : make();
          return part ? failed(part)(c) : c;
        };
        const state: State = services === 1 ? { name: who, kind: null, of, main: broken(full, TEAMS.nursery), also: null, now: CHECKED_NOW }
          : { name: who, kind: null, of, main: full(), also: broken(second, SECOND_NURSERY), now: CHECKED_NOW };
        const said = await typedAnswer(app(state, q.rules ?? rules), q.typed(""), q);
        const known = !part || !q.on.includes(part);
        if (q.none.test(said) !== known) wrong.push(`${q.typed("")} | ${part ?? "nothing"} not read: ${known ? "the true answer is lost" : "said of what wasn't read"}\n${said.slice(0, 500)}`);
        // The kids all-clear and "found nothing" stay as strict as they were.
        if (part && /found nothing for .+ that needs a decision or is worth a look/u.test(said)) wrong.push(`${q.typed("")} | ${part}: a kids all-clear\n${said.slice(0, 500)}`);
      }
      // Asked about the first service alone, the second's reads take nothing from it.
      if (services === 2) for (const q of NONES.filter(x => !x.short && x.rests !== "first")) for (const part of ONE_READ) {
        const state: State = { name: who, kind: null, of, main: full(), also: failed(part)(second()), now: CHECKED_NOW };
        const said = await typedAnswer(app(state, q.rules ?? rules), q.typed("").replace("?", ` at ${WEEKEND}?`), q);
        // (Named, a question about rooms or group meetings keeps to what it rests on there too.)
        if (!q.none.test(said)) wrong.push(`${q.typed("")} at ${WEEKEND} | the second's ${part} not read: the true answer is lost\n${said.slice(0, 500)}`);
      }
      expect(wrong).toEqual([]);
    }, 300_000);
  }
});

// ---- Every count said, against a count written here (Codex review 12) ------------------------------------
// The fully read service with something to count: an unanswered volunteer on Greeter, a Nursery lead who accepted and
// one who hasn't, one person three weeks running, and Greeter and Nursery each still needing one person (no one but
// its own confirmed volunteer is on Nursery's list).

const person = (id: string) => ({ data: { type: "Person", id } });
const scheduled = (id: string, who: string, team: string, position: string, status: string): Row => ({ id, type: "PlanPerson",
  attributes: { status, team_position_name: position, notification_sent_at: "2026-11-01T12:00:00Z" },
  relationships: { person: person(who), team: { data: { type: "Team", id: team } }, times: { data: [{ type: "PlanTime", id: "9001" }] } } });
function withCounts(leadAccepted: boolean): SundayCapture {
  let c = edit(full(), "team_members", r => withRows(r, [...rowsOf(r), scheduled("404", PEOPLE.riley, TEAMS.greeter, "Greeter", "U"),
    scheduled("405", PEOPLE.drew, TEAMS.nursery, "Nursery Lead", "U"), ...(leadAccepted ? [scheduled("406", PEOPLE.casey, TEAMS.nursery, "Nursery Lead", "C")] : [])]));
  c = edit(c, "needed_positions", r => withRows(r, [["301", TEAMS.greeter, "Greeter"], ["302", TEAMS.nursery, "Nursery"]].map(([id, team, name]) => ({ id: id!, type: "NeededPosition",
    attributes: { quantity: 1, team_position_name: name }, relationships: { team: { data: { type: "Team", id: team } }, time: { data: { type: "PlanTime", id: "9001" } } } }))));
  return c;
}
const COUNT_RULES: SundayRules = { ...rules, checkInAfterSundaysInARow: 3, sundayLeads: [TEAMS.nursery, SECOND_NURSERY].map(team_id => ({ team_id, lead_position: "Nursery Lead" })) };
/** Every "pending", "streak" and "no lead" finding of both services set aside with "Stop flagging this". */
function everythingSetAside(captures: readonly SundayCapture[], now: string): SundayRules {
  const feedback = captures.flatMap(c => {
    const b = live(c, now, COUNT_RULES);
    return [...b.findings, ...b.uncarded?.listed ?? []].filter(f => f.kind === "pending" || f.kind === "streak" || f.kind === "lead-missing")
      .map(f => ({ kind: f.kind, scope: briefTarget(f, c.plan_id, b.plan.dates).scope }));
  });
  return { ...COUNT_RULES, feedback: feedback.map((f, i) => ({ type: "stop" as const, id: `s${i}`, at: CHECKED_NOW, labels: {}, ...f })) };
}
async function counts(a: App, asked: "Greeter" | "Nursery" | null): Promise<string> {
  const t = tools(a);
  const answer = async (tool: string, args: Record<string, unknown> = {}) => {
    const e = await t.run(tool, args, new AbortController().signal);
    const ids = [...JSON.stringify(e.payload).matchAll(/"fact":"(f\d+)"/gu)].map(m => m[1]!);
    return composeAnswer(JSON.stringify({ answer: "facts", facts: ids.slice(0, 40) }), [e], null, t).paragraphs.join("\n");
  };
  return asked ? answer("sunday.who_could_help", { role: t.session.role(asked) }) : `${await answer("sunday.pending_requests")}\n${await answer("sunday.rule_checkins")}`;
}
/** Each count an answer can say. */
const COUNTS = {
  pending: /(\d+) pending requests?/gu, leads: /(\d+) scheduled leads? who/gu, weeks: /(\d+) (?:person|people) reached that/gu, listed: /the check listed (\d+) (?:person|people)/gu,
  decisions: /(\d+) things? needs? a decision/gu, looks: /(\d+) (?:are|is|things?) worth a look/gu, more: /still needs (\d+) more/gu,
  team: /(\d+) (?=with no overlap found|whose availability needs|left out)/gu,
};
type Count = keyof typeof COUNTS;
/** Every number in some words, by what it counts. A number that is none of these (and no label, time, date, or the rule's own "3 weeks") fails. */
function numbers(words: string): Record<Count, number[]> {
  let left = words.replace(/\[[^\]]+\]|\d{4}-\d\d-\d\dT[\d:+-]+|\d+:\d\d [AP]M|November \d+|3 weeks in a row|\d+ Planning Center reads? didn't|copy B4K7Q2X9M3T8/gu, "");
  const found = Object.fromEntries((Object.keys(COUNTS) as Count[]).map(k => {
    const all = [...left.matchAll(COUNTS[k])].map(m => Number(m[1]));
    left = left.replace(COUNTS[k], "");
    return [k, all];
  })) as Record<Count, number[]>;
  expect(left.match(/.{0,40}\d.{0,40}/gu) ?? [], `a number nobody counted, in: ${words}`).toEqual([]);
  return found;
}
/** The copy for other AI apps' sections that count findings, their headings (with the time they were read) left out. */
async function countedSections(a: App): Promise<string> {
  const wanted = ["Overview", "Roles that still need people", "Requests without an answer yet", "Check-ins the Church rules suggest"];
  return (await Promise.all(wanted.map(async h => (await section(a, h)).split("\n").slice(1).join("\n")))).join("\n");
}

type Arrangement = "one service" | "two services" | "two services sharing teams";
type Lost = { read: SundayRead; of: "first" | "second" } | null;
/** The counts, written out: the fixture above has, in each service, two unanswered requests, one of them a lead's (another lead accepted), and Greeter and Nursery each one short; the first also has one person three weeks running. */
function expected(arrangement: Arrangement, lost: Lost, late: boolean, aside: boolean) {
  const services = arrangement === "one service" ? 1 : 2;
  const is = (collection: string, team?: string) => lost?.read.collection === collection && (!team || lost.read.team_id!.endsWith(team));
  const members = is("team_members"), needs = is("needed_positions"), first = lost?.of === "first";
  const pending = 2 * services - (members ? 2 : 0), leads = services - (members ? 1 : 0);
  const weeks = first && (members || is("plan") || (is("person_schedules") && lost!.read.person_id === "501")) ? 0 : 1;
  /** A role's "listed N people", a service each: none when the check is old, or the service's own open needs or that team's list weren't read. */
  // (Each service is judged by its own reads: one's lost read takes no other's "0" (Codex review 13, #M8).)
  const listed = (whole: number, whenMembersLost: number, team: string, noZero: boolean) => {
    const each = (["first", "second"] as const).slice(0, services).flatMap(of => {
      const here = lost?.of === of;
      if (late || (here && (needs || is("team_position_assignments", team)))) return [];
      // ("0 people" is said only where what it rests on was read.)
      const n = here && members ? whenMembersLost : whole;
      return n === 0 && here && (members || noZero) ? [] : [n];
    });
    // (Two services with one team between them say one line, and no "0" while either's list of it wasn't read.)
    if (arrangement !== "two services sharing teams" || !each.length) return each;
    const most = Math.max(...each);
    return most === 0 && (is("team_position_assignments", team) || members || noZero) ? [] : [most];
  };
  const services_read = lost !== null && !/^(?:organization|calendar_|people_|groups_)/u.test(lost.read.collection);
  /** The copy's "On the team" numbers added up: a line each service for Greeter (its 4, or 6 with who is scheduled unread), and Nursery's 1 when that is unread. */
  const team = late ? 0 : (["first", "second"] as const).slice(0, services).reduce((sum, of) => {
    const here = lost?.of === of;
    return sum + (here && (needs || is("team_position_assignments", "3350")) ? 0 : here && members ? 6 : 4) + (here && members ? 1 : 0);
  }, 0);
  return {
    team, pending: pending ? [pending] : [], leads: leads ? [leads] : [], weeks: weeks ? [weeks] : [],
    greeter: listed(4, 6, "3350", false), nursery: listed(0, 1, "3352", is("plan")),
    decisions: late || (needs && services === 1) ? [] : [2 * services - (needs ? 2 : 0)],
    // (Old data: one line a service saying so. Else the findings themselves, and one line for a Services read that didn't finish.)
    looks: [late ? services + (aside ? 0 : weeks) : (aside ? 0 : (members ? pending : 2 * services) + weeks) + (services_read ? 1 : 0)].filter(n => n > 0),
  };
}

describe("every count said is the count written here (Codex review 12)", () => {
  for (const arrangement of ["one service", "two services", "two services sharing teams"] as const) {
    it(`${arrangement}: nothing or everything set aside, fresh or old, each single read failed (Codex review 12, #2 to #7)`, async () => {
      const wrong: string[] = [];
      const two = arrangement !== "one service", shared = arrangement === "two services sharing teams";
      const firstWhole = withCounts(true), secondWhole = second(withCounts(true), shared);
      const fail = (c: SundayCapture, at: number) => ({ ...c, reads: c.reads.map((r, i) => i === at ? ended("timeout")(r) : r) });
      const losses: Lost[] = [null, ...firstWhole.reads.map(read => ({ read, of: "first" as const })), ...(two ? secondWhole.reads.map(read => ({ read, of: "second" as const })) : [])];
      for (const lost of losses) {
        const at = lost ? (lost.of === "first" ? firstWhole : secondWhole).reads.indexOf(lost.read) : -1;
        const main = lost?.of === "first" ? fail(firstWhole, at) : firstWhole;
        const also = !two ? null : lost?.of === "second" ? fail(secondWhole, at) : secondWhole;
        for (const now of [CHECKED_NOW, LATE_NOW]) for (const aside of [false, true]) {
          vi.setSystemTime(now);
          const a = app({ name: "x", kind: null, of: "first", main, also, now }, aside ? everythingSetAside([firstWhole, ...(two ? [secondWhole] : [])], now) : COUNT_RULES);
          const name = `${lost ? `${lost.of} ${lost.read.collection} ${lost.read.team_id ?? lost.read.person_id ?? ""}` : "nothing lost"}${now === LATE_NOW ? ", old" : ""}${aside ? ", set aside" : ""}`;
          const whole = numbers(await counts(a, null)), greeter = numbers(await counts(a, "Greeter")), nursery = numbers(await counts(a, "Nursery")), copied = numbers(await countedSections(a));
          const want = expected(arrangement, lost, now === LATE_NOW, aside);
          const got = { team: copied.team.reduce((x, y) => x + y, 0), pending: whole.pending, leads: whole.leads, weeks: whole.weeks, greeter: greeter.listed, nursery: nursery.listed, decisions: copied.decisions, looks: copied.looks };
          if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${name}: said ${JSON.stringify(got)}, counted ${JSON.stringify(want)}`);
          // The copy for other AI apps says Ask's counts.
          for (const k of ["pending", "leads", "weeks"] as const) if (JSON.stringify(copied[k]) !== JSON.stringify(whole[k])) wrong.push(`${name}: the copy says ${k} ${copied[k]}, Ask ${whole[k]}`);
          if ([...greeter.more, ...nursery.more, ...copied.more].some(n => n !== 1)) wrong.push(`${name}: a role needs more than the one it does`);
        }
      }
      expect([wrong.length, wrong.slice(0, 40)]).toEqual([0, []]);
    }, 120_000);
  }
  it("a lead who hasn't answered counts the same with no lead accepted (Codex review 12, #2)", async () => {
    vi.setSystemTime(CHECKED_NOW);
    for (const aside of [false, true]) for (const accepted of [true, false]) {
      const c = withCounts(accepted);
      const a = app({ name: "x", kind: null, of: "first", main: c, also: null, now: CHECKED_NOW }, aside ? everythingSetAside([c], CHECKED_NOW) : COUNT_RULES);
      expect(numbers(await counts(a, null))).toMatchObject({ pending: [2], leads: [1] });
      expect(numbers(await countedSections(a))).toMatchObject({ pending: [2], leads: [1] });
    }
  });
});

// ---- "None" of the four things, against what is true of them (Codex review 13, #M1 to #M3) -------------------
// Open roles, missing leads, unanswered requests and check-ins, on Planning Center (one service and two), B1 Church and
// Breeze: a fully staffed service, then one thing wrong at a time, set aside on this Mac either way, unreadable or not
// counted. What is true of each is written beside it and checked against the capture's own rows.

// (Unanswered requests and leads who haven't accepted are two counts, each said or left out by itself: Codex review 14, #10.)
type None = "needs" | "leads" | "requests" | "lead-answers" | "weeks";
/** Each sentence that says there is none of something. The service page's one line says three at once. */
const NONE_SAID: Record<None, readonly RegExp[]> = {
  needs: [/no role that still needs people/u, /No roles for .+? still need people/u, /has no open need/u],
  leads: [/none without a scheduled lead/u],
  requests: [/(?<!\d)0 pending requests/u, /Everyone listed.*? has answered/u, /Nobody listed.*? is waiting to answer/u],
  "lead-answers": [/(?<!\d)0 scheduled leads who haven't accepted/u],
  weeks: [/(?<!\d)0 people reached/u],
};
const PAGE_NONE = /No open needs, pending requests or Church-rule check-ins|Nothing open for this service time/u;
const saidNone = (said: string, kind: None) => NONE_SAID[kind].some(r => r.test(said)) || PAGE_NONE.test(said);
type Truth = Record<None, boolean>;
const TRUE_NONE: Truth = { needs: true, leads: true, requests: true, "lead-answers": true, weeks: true };
/** What is set aside on this Mac, and how. */
interface SetAsideOne { kinds: readonly Finding["kind"][]; how: "stop" | "correction" }
const entriesFor = (b: SundayBrief, occurrence: string, aside: SetAsideOne | null): FeedbackEntry[] => !aside ? []
  : [...b.findings, ...b.uncarded?.listed ?? []].filter(f => aside.kinds.includes(f.kind)).map((f, i) => {
    const t = briefTarget(f, occurrence, b.plan.dates);
    return aside.how === "stop" ? { type: "stop", id: `s${i}`, kind: f.kind, at: CHECKED_NOW, scope: t.scope, labels: {} }
      : { type: "correction", what: "finding", id: `c${i}`, kind: f.kind, at: CHECKED_NOW, key: t.key, occurrence, facts: t.facts, scope: t.scope, labels: {}, note: "" };
  });

/** A check-in only after nine weeks, which no one here reaches, and a Nursery Lead asked for on each service. */
const NINE: SundayRules = { ...rules, checkInAfterSundaysInARow: 9, sundayLeads: [TEAMS.nursery, SECOND_NURSERY].map(team_id => ({ team_id, lead_position: "Nursery Lead" })) };
const leadRow = (status: string) => rows("team_members", data => [...data, scheduled("406", PEOPLE.casey, TEAMS.nursery, "Nursery Lead", status)]);
const waiting = (status: string) => rows("team_members", data => [...data, scheduled("404", PEOPLE.riley, TEAMS.greeter, "Greeter", status)]);
const greeterNeed = (quantity: number | null) => rows("needed_positions", data => [...data, { id: "301", type: "NeededPosition",
  attributes: { quantity, team_position_name: "Greeter" }, relationships: { team: ref("Team", TEAMS.greeter), time: ref("PlanTime", "9001") } }]);
/** `lead`: the Nursery Lead's answer, null with none scheduled. `said`: the kinds of which "none" is still the truth. */
interface Case { name: string; lead: string | null; make?: Edit; aside?: SetAsideOne; said: Truth }
const none = (...not: None[]): Truth => ({ ...TRUE_NONE, ...Object.fromEntries(not.map(k => [k, false])) });
const PC_CASES: readonly Case[] = [
  { name: "nothing wrong", lead: "C", said: TRUE_NONE },
  ...(["stop", "correction"] as const).map(how => ({ name: `an open role set aside (${how})`, lead: "C", make: greeterNeed(1), aside: { kinds: ["needs-people"] as const, how }, said: none("needs") })),
  ...(["stop", "correction"] as const).map(how => ({ name: `a request waiting, set aside (${how})`, lead: "C", make: waiting("U"), aside: { kinds: ["pending"] as const, how }, said: none("requests") })),
  ...(["stop", "correction"] as const).map(how => ({ name: `a missing lead set aside (${how})`, lead: null, aside: { kinds: ["lead-missing"] as const, how }, said: none("leads") })),
  ...(["stop", "correction"] as const).map(how => ({ name: `a lead who hasn't answered, set aside (${how})`, lead: "U", aside: { kinds: ["pending", "lead-missing"] as const, how }, said: none("leads", "requests", "lead-answers") })),
  // (One lead accepted and another waiting: no card for it at all, and still no "no pending requests".)
  { name: "a second lead who hasn't answered, beside one who has", lead: "C", make: rows("team_members", data => [...data, scheduled("407", PEOPLE.riley, TEAMS.nursery, "Nursery Lead", "U")]), said: none("requests", "lead-answers") },
  { name: "an answer Ozzie couldn't read", lead: "C", make: waiting("X"), said: none("needs", "leads", "requests", "lead-answers", "weeks") },
  { name: "a role that couldn't be counted", lead: "C", make: greeterNeed(null), said: none("needs") },
];
const pcCapture = (c: Case) => all(...(c.lead ? [leadRow(c.lead)] : []), c.make ?? (x => x))(full());

/** The truth counted from the rows themselves, so no case above says more than its capture holds. */
function countedPlainly(c: SundayCapture, leadTeam: string) {
  const rowsNamed = (collection: string) => c.reads.filter(r => r.collection === collection).flatMap(rowsOf);
  const members = rowsNamed("team_members"), asked = rowsNamed("needed_positions");
  return {
    open: asked.reduce((n, r) => n + Number(r.attributes.quantity ?? 0), 0), uncounted: asked.filter(r => r.attributes.quantity === null).length,
    waiting: members.filter(m => m.attributes.status === "U").length, unreadable: members.filter(m => !["C", "U", "D"].includes(m.attributes.status as string)).length,
    leadWaiting: members.filter(m => m.attributes.status === "U" && m.attributes.team_position_name === "Nursery Lead").length,
    noLead: members.some(m => m.attributes.team_position_name === "Nursery Lead" && m.attributes.status === "C" && JSON.stringify(m.relationships).includes(leadTeam)) ? 0 : 1,
  };
}

/** A surface that says "none" of some of the four. `kinds`: those it says when they are true; `together`: some in one sentence, said only when all of them are. */
interface NoneSurface { name: string; kinds: readonly None[]; together?: readonly None[]; say: (a: App) => string | Promise<string> }
const greeter: Shape = { typed: () => "Who could cover Greeter?", tool: "sunday.who_could_help", role: true, rests: "needs" };
const NONE_SURFACES: readonly NoneSurface[] = [
  { name: "Ask: roles that still need people", kinds: ["needs", "leads"], together: ["needs", "leads"], say: a => ask(a, "Which roles still need people?", "sunday.open_needs") },
  { name: "Ask: who could cover Greeter", kinds: ["needs"], say: a => typedAnswer(a, greeter.typed(""), greeter) },
  { name: "Ask: who hasn't accepted", kinds: ["requests", "lead-answers"], say: a => ask(a, "Who hasn't accepted yet?", "sunday.pending_requests") },
  { name: "Ask: check-ins", kinds: ["weeks"], say: a => ask(a, "Is anyone due for a check-in?", "sunday.rule_checkins") },
  { name: "Siri", kinds: ["needs"], say: siri },
  { name: "Copy for other AI apps: Sunday readiness", kinds: ["needs", "leads", "requests", "lead-answers", "weeks"], together: ["needs", "leads"], say: async a => checkText(await shared(a), SUNDAY, Date.parse(a.now)) },
  { name: "Services page", kinds: ["needs", "requests", "weeks"], together: ["needs", "leads", "requests", "lead-answers", "weeks"], say: a => device(false, () => text(page(a, a.brief, a.operations, a.others.length ? WEEKEND : undefined))) },
  { name: "Today", kinds: [], say: a => device(false, () => today(a)) },
  { name: "Thursday's brief", kinds: [], say: thursday },
  { name: "Spoken briefing", kinds: [], say: spoken },
  { name: "Keep services covered: notice and run line", kinds: [], say: a => job(a, "keep-sunday-covered") },
];
/** What one surface said against the truth: each "none" said where it is true, and nowhere it isn't. */
async function against(a: App, surfaces: readonly NoneSurface[], truth: Truth, where: string): Promise<string[]> {
  const wrong: string[] = [];
  for (const surface of surfaces) {
    const said = await surface.say(a);
    for (const kind of Object.keys(truth) as None[]) {
      if (!truth[kind] && saidNone(said, kind)) wrong.push(`${where} | ${surface.name}: says there is none of ${kind}`);
      const due = surface.kinds.includes(kind) && (!surface.together?.includes(kind) || surface.together.every(k => truth[k]));
      if (truth[kind] && due && !saidNone(said, kind)) wrong.push(`${where} | ${surface.name}: the true "none" of ${kind} is lost\n${said.slice(0, 700)}`);
    }
  }
  return wrong;
}

describe("\"none\" of an open role, a missing lead, a request or a check-in is said only where it is true (Codex review 13, #M1 to #M3)", () => {
  for (const [who, services] of [["one service", 1], ["two services", 2]] as const) {
    it(`Planning Center, ${who}`, async () => {
      const wrong: string[] = [];
      vi.setSystemTime(CHECKED_NOW);
      for (const c of PC_CASES) for (const of of (services === 2 ? ["first", "second"] as const : ["first"] as const)) {
        const main = of === "first" ? pcCapture(c) : pcCapture(PC_CASES[0]!);
        const also = services === 1 ? null : second(of === "second" ? pcCapture(c) : pcCapture(PC_CASES[0]!));
        const counted = countedPlainly(pcCapture(c), TEAMS.nursery);
        expect({ needs: !(counted.open || counted.uncounted || counted.unreadable), leads: !(counted.noLead || counted.unreadable), requests: !(counted.waiting || counted.unreadable), "lead-answers": !(counted.leadWaiting || counted.unreadable) }, c.name)
          .toEqual({ needs: c.said.needs, leads: c.said.leads, requests: c.said.requests, "lead-answers": c.said["lead-answers"] });
        const feedback = [main, ...also ? [also] : []].flatMap(x => entriesFor(live(x, CHECKED_NOW, NINE), x.plan_id, c.aside ?? null));
        const a = app({ name: c.name, kind: null, of, main, also, now: CHECKED_NOW }, { ...NINE, feedback });
        const where = `${c.name}${services === 2 ? `, the ${of} service` : ""}`;
        // (The page drawn is the first service's own part, so what is wrong with the second isn't its to say; and "Greeter
        // has no open need" is of Greeter alone, which a lead set aside or waiting isn't.)
        for (const surface of NONE_SURFACES) {
          const truth = surface.name === "Services page" && of === "second" ? TRUE_NONE
            : surface.name === "Ask: who could cover Greeter" ? { ...c.said, needs: c.said.needs || !/open role|couldn't/u.test(c.name) } : c.said;
          wrong.push(...await against(a, [surface], truth, where));
        }
      }
      expect(wrong).toEqual([]);
    }, 300_000);
  }

  // B1 Church and Breeze watch one service, ask for no lead and count no check-ins.
  type SystemCase = { name: string; assignments?: (rows: SystemCapture["assignments"]) => SystemCapture["assignments"]; needed?: number | null; aside?: SetAsideOne; said: Truth };
  const SYSTEM_CASES: readonly SystemCase[] = [
    { name: "nothing wrong", said: TRUE_NONE },
    ...(["stop", "correction"] as const).map(how => ({ name: `an open role set aside (${how})`, needed: 2, aside: { kinds: ["needs-people"] as const, how }, said: none("needs") })),
    ...(["stop", "correction"] as const).map(how => ({ name: `a request waiting, set aside (${how})`,
      assignments: (list: SystemCapture["assignments"]) => [...list, { id: "A3", position_id: "R1", person_id: "P3", status: "unconfirmed" as const, asked: null }],
      aside: { kinds: ["pending"] as const, how }, said: none("requests") })),
    { name: "an answer Ozzie couldn't read", assignments: list => [...list, { id: "A3", position_id: "R1", person_id: "P3", status: "unknown", asked: null }], said: none("needs", "leads", "requests", "lead-answers", "weeks") },
    { name: "a role that couldn't be counted", needed: null, said: none("needs", "leads") },
  ];
  const BASES = { b1: b1Capture, breeze: breezeCapture };
  for (const system of ["b1", "breeze"] as const) {
    it(SYSTEMS[system].name, async () => {
      const wrong: string[] = [];
      vi.setSystemTime(CHECKED_NOW);
      for (const c of SYSTEM_CASES) {
        const base = BASES[system]();
        const filled = [{ id: "A1", position_id: "R1", person_id: "P1", status: "accepted" as const, asked: true }, { id: "A2", position_id: "R2", person_id: "P2", status: "accepted" as const, asked: true }];
        const assignments = c.assignments?.(filled) ?? filled;
        const capture = BASES[system]({ reads: base.reads.map(r => ({ ...r, checked_at: CHECKED_NOW })), started_at: CHECKED_NOW, completed_at: CHECKED_NOW, busy: system === "b1" ? [] : null,
          positions: [{ id: "R1", team_id: system === "b1" ? "GRP-hosp" : null, needed: c.needed === undefined ? 1 : c.needed }, { id: "R2", team_id: system === "b1" ? "GRP-hosp" : null, needed: 1 }],
          assignments, team_members: system === "b1" ? ["P1", "P2", "P3"].map(person_id => ({ team_id: "GRP-hosp", person_id })) : [], blockouts: system === "b1" ? [] : null,
          names: { P1: "Avery Fictional", P2: "Blake Fictional", P3: "Casey Fictional" },
          labels: { ...base.labels, "position:R1": "Greeter", "position:R2": "Usher", "team:GRP-hosp": "Hospitality" } });
        const accepted = (id: string) => assignments.filter(a => a.position_id === id && a.status === "accepted").length;
        expect(!capture.positions.some(p => p.needed === null || p.needed > accepted(p.id)) && !assignments.some(a => a.status === "unknown"), c.name).toBe(c.said.needs);
        const zone = capture.church.time_zone;
        const build = (feedback: FeedbackEntry[]) => { const b = buildSystemBrief(capture, { confirmedZone: zone, feedback }, CHECKED_NOW); if (!b.ok) throw new Error(b.reason); return b.brief; };
        const plain = build([]), feedback = entriesFor(plain, capture.service!.id, c.aside ?? null), brief = build(feedback);
        const mine: SundayRules = { ...NINE, sundayLeads: [], feedback };
        const data = buildHarnessData({ capture: systemHarnessCapture(capture, false), fictional: false, rules: mine, decisions: [], status: null, configured: false,
          now: CHECKED_NOW, brief, operations: null, fictionalImport: false, source: SYSTEMS[system].name });
        const a = { data, brief, merged: brief, main: systemJobCheck(capture, zone), rules: mine, now: CHECKED_NOW, names: capture.names, operations: null,
          others: [], several: false, unread: false, uncounted: [], alsoOpsWords: undefined, teams: undefined, findingNames: undefined, alsoJobs: null } as unknown as App;
        // Its copies are shared as that system, with whether it numbered every role (share-check.ts SystemShare).
        const sharedAs: SharedSystem = { id: system, role_numbers: roleNumbersOf(capture.positions) };
        // (Breeze ties no team to its roles, so it names who is on one and suggests nobody: no "has no open need" there.)
        const surfaces: NoneSurface[] = [...NONE_SURFACES.filter(x => x.name !== "Ask: check-ins" && !(system === "breeze" && x.name === "Ask: who could cover Greeter")).map(x => ({ ...x,
          kinds: x.kinds.filter(k => k !== "leads" && k !== "weeks"),
          ...(x.name === "Siri" ? { say: async () => shortcutsAnswer("sunday", { on: true, nowMs: Date.parse(a.now), timeZone: zone ?? ZONE,
            text: sharedCheckText(shortcutsEnvelopes(await sharedEnvelopes(tools(a))), [], a.now, "B4K7Q2X9M3T8", sharedAs) }) } : {}),
          ...(x.name.startsWith("Copy for") ? { say: async () => checkText(parseSharedCheck(sharedCheckText(await sharedEnvelopes(tools(a)), [], a.now, "B4K7Q2X9M3T8", sharedAs))!, SUNDAY, Date.parse(a.now)) } : {}) })),
          ...(system === "breeze" ? [{ name: "Ask: who hasn't answered", kinds: ["requests"] as const, say: (x: App) => ask(x, "Who hasn't answered for Greeter?") },
            { name: "The reminder note", kinds: ["requests"] as const, say: (x: App) => ask(x, "Draft a note for whoever hasn't answered for Greeter.") }] : [])];
        wrong.push(...await against(a, surfaces, c.said, c.name));
      }
      expect(wrong).toEqual([]);
    }, 300_000);
  }
});

// ---- When background checks are all that needs a decision (issue 247) ----------------------------------

describe("Ask, where background checks are all that needs a decision, says so by how many (issue 247)", () => {
  const ONE = "1 thing needs a decision. It's about a background check, so Ozzie shows it only on the Services page.";
  const TWO_CHECKS = "2 things need a decision. They're about background checks, so Ozzie shows them only on the Services page.";
  /** Blake has no background check on file; with `both`, Cameron's runs out the day before too. */
  const one = (c: SundayCapture) => edit(c, BACKGROUND_CHECKS, r => withRows(r, []), blake);
  const both = (c: SundayCapture) => edit(one(c), BACKGROUND_CHECKS, r => withRows(r, rowsOf(r).map(x => ({ ...x, attributes: { ...x.attributes, expires_on: "2026-11-21" } }))), r => r.people_person_id === PEOPLE.lyricsPending);
  const at = (main: SundayCapture, also: State["also"] = null, own: SundayRules = rules) => app({ name: "247", kind: null, of: "first", main, also, now: CHECKED_NOW }, own);
  const QUESTIONS: readonly [string, string, (p: Record<string, unknown>) => string][] = [
    ["How are we doing?", "sunday.overview", facts], ["What still needs a decision?", "sunday.overview", facts], ["Are we ready for Sunday?", "sunday.overview", facts],
    ["Is anything open?", "sunday.overview", facts], ["Is anything open?", "sunday.open_needs", facts], ["Is there anything I need to decide?", "sunday.open_needs", facts],
    ["What still needs a decision?", "sunday.overview", () => '{"answer":"not-covered"}']];
  const FOUND = /found nothing|Nothing in (?:this check|what was read) needs a decision|shown only in Ozzie on this Mac|needing a decision:/u;
  type FoundOps = NonNullable<NonNullable<App["operations"]>["result"]>["findings"];
  const AT_NINE = { start: "2026-11-22T14:00:00.000Z", end: "2026-11-22T15:00:00.000Z" };
  /** Everyone, every role and team this check holds, by name. */
  const named = (a: App) => [...Object.values(a.names), ...a.merged.positions.map(p => p.name)].filter(n => n && n !== "Services");

  it("in every form of the question, word for word, naming no one, by the Services page's own count", async () => {
    vi.setSystemTime(CHECKED_NOW);
    expect([checksToDecide(1), checksToDecide(2)]).toEqual([ONE, TWO_CHECKS]);
    for (const [make, sentence, count] of [[one, ONE, "1 thing needs a decision"], [both, TWO_CHECKS, "2 things need a decision"]] as const) {
      const a = at(make(full()));
      expect(text(page(a, a.brief, a.operations))).toContain(count);
      for (const [typed, tool, say] of QUESTIONS) {
        const said = await ask(a, typed, tool, say), where = `${typed} (${tool})\n${said}`;
        expect(said.split(sentence), where).toHaveLength(2);
        expect(said, where).not.toMatch(FOUND);
        for (const n of named(a)) expect(said.includes(n), `${n}: ${where}`).toBe(false);
      }
    }
  });
  it("in the answer Ozzie writes itself when the AI picked too much, too", async () => {
    vi.setSystemTime(CHECKED_NOW);
    const signal = new AbortController().signal;
    for (const [make, sentence] of [[one, ONE], [both, TWO_CHECKS]] as const) {
      const h = harnessFor(at(make(full())), model("sunday.overview", facts)), overview = await h.tools.run("sunday.overview", {}, signal, "t");
      const own = (await overviewAnswer(h, { status: "failed", code: "fidelity", answer: null, evidence: [overview], events: [] }, signal))!.answer.body;
      expect(own.split(sentence)).toHaveLength(2);
      expect(own).not.toMatch(FOUND);
      expect(own).not.toMatch(/Ashgrove|Larkspur/u);
    }
  });
  it("adds two services up, and one named is counted alone", async () => {
    vi.setSystemTime(CHECKED_NOW);
    const two = at(one(full()), one(second()));
    expect(await ask(two, "How are we doing?")).toContain(TWO_CHECKS);
    for (const name of [WEEKEND, YOUTH]) expect(await ask(two, `What still needs a decision at ${name}?`)).toContain(ONE);
    const first = at(one(full()), second());
    expect(await ask(first, `What still needs a decision at ${WEEKEND}?`)).toContain(ONE);
    expect(await ask(first, `What still needs a decision at ${YOUTH}?`)).not.toMatch(/background check/u);
  });
  it("one set aside, or skipped on a phone, isn't counted", async () => {
    vi.setSystemTime(CHECKED_NOW);
    const a = at(both(full())), checks = a.brief.findings.filter(f => f.kind === "background-check");
    const t = briefTarget(checks[0]!, a.brief.plan.id), hide: FeedbackEntry = { id: "e1", type: "correction", at: CHECKED_NOW, kind: t.kind, key: t.key, occurrence: t.occurrence, facts: t.facts, scope: t.scope, labels: t.labels ?? {}, note: "" };
    const said = await ask(at(both(full()), null, { ...rules, feedback: [hide] }), "How are we doing?");
    expect(said).toContain(ONE);
    const skipping = async (keys: string[]) => {
      const turn = await askOzzie(harnessFor(a, model("sunday.overview", facts)), "How are we doing?", { skills, skipped: new Set(keys) });
      return turn.state === "answered" ? turn.answer.body : turn.state;
    };
    expect(await skipping([checks[0]!.key])).toContain(ONE);
    expect(await skipping([])).toContain(TWO_CHECKS);
    expect(await skipping(checks.map(f => f.key))).not.toContain("about background checks");
  });
  it("with anything else to decide, or no background check, the answer stays as it was", async () => {
    vi.setSystemTime(CHECKED_NOW);
    const open = edit(one(full()), "needed_positions", r => withRows(r, [{ type: "NeededPosition", id: "301", attributes: { quantity: 1, team_position_name: "Greeter" },
      relationships: { team: { data: { type: "Team", id: TEAMS.greeter } }, time: { data: { type: "PlanTime", id: "9001" } } } }]));
    const more = await ask(at(open), "How are we doing?");
    expect(more).toContain("1 thing needs a decision. Some findings are shown only in Ozzie on this Mac");
    const listed = await ask(at(open), "What still needs a decision?");
    expect(listed).toContain("Also on the Services page, needing a decision:");
    expect(listed).toContain("Blake Ashgrove has no current background check on file.");
    // A follow-up with no owner is a thing to decide too.
    const unowned = { ...one(full()), reads: one(full()).reads.map(r => r.collection === "people_workflow_ready_cards" ? withFictionalOperations(nov22Capture()).reads.find(x => x.collection === r.collection && x.workflow_id === r.workflow_id && x.offset === r.offset) ?? r : r) };
    for (const said of [more, listed, await ask(at(unowned), "How are we doing?"), await ask(at(full()), "How are we doing?")]) expect(said).not.toMatch(/about (?:a )?background checks?, so/u);
    // (No check on file for anyone is only Worth a look: the login may not see them, so nothing is said to need a decision.)
    expect(await ask(at(edit(full(), BACKGROUND_CHECKS, r => withRows(r, []))), "How are we doing?")).toContain("aren't counted here.");
    expect(await ask(at(full()), "How are we doing?")).toContain("this check found nothing that needs a decision or is worth a look.");
  });
  it("never where a confirmed room overlap was left out for length: counted from the full lists, as the Services page counts (Codex review 15, #8)", async () => {
    vi.setSystemTime(CHECKED_NOW);
    // Two background checks to decide, 28 overlaps no Church rule confirms in room 100, and one confirmed in room 200.
    const overlaps = (certainty: "confirmed" | "uncertain", room: string, n: number): FoundOps => {
      const booking = (i: number) => ({ id: `${room}-${i}`, resource_id: `room${room}`, original: AT_NINE, effective: AT_NINE, status: "approved" as const });
      return Array.from({ length: n }, (_, i) => ({ kind: "room-overlap" as const, label: certainty === "confirmed" ? "Room use needs review" as const : "Worth a look" as const, certainty, resource_id: `room${room}`,
        bookings: [booking(2 * i), booking(2 * i + 1)], overlap: AT_NINE, additional_setup_minutes: 0, rule: certainty === "confirmed" ? { exclusive: true } : null, resolution: { state: "unresolved" }, evidence: [] })) as unknown as FoundOps;
    };
    const withRooms = (found: FoundOps, stale = false): App => {
      const a = at(both(full())), operations = { ...a.operations!, stale, clear: [], result: { ...a.operations!.result!, findings: found } };
      return { ...a, operations, data: { ...a.data, operations } };
    };
    const many = withRooms([...overlaps("uncertain", "100", 28), ...overlaps("confirmed", "200", 1)]);
    expect(text(page(many, many.brief, many.operations))).toContain("3 things need a decision");
    for (const [typed, tool, say] of QUESTIONS) expect(await ask(many, typed, tool, say), `${typed} (${tool})`).not.toMatch(/about background checks/u);
    // Everything to decide is in what it says instead, the overlap too.
    const said = await ask(many, "What still needs a decision?");
    for (const one of ["Blake Ashgrove has no current background check on file", "Cameron Larkspur's background check on file expires", "Room use needs review"]) expect(said).toContain(one);
    // Nor where it is another service's own; asked of the first alone, its checks are all there is.
    const two = at(both(full()), second()), alsoOperations = two.data.alsoOperations!.map(o => ({ ...o, operations: { ...o.operations!, stale: false, result: { ...o.operations!.result!, findings: overlaps("confirmed", "200", 1) } } }));
    const elsewhere: App = { ...two, data: { ...two.data, alsoOperations } };
    expect(await ask(elsewhere, "What still needs a decision?")).not.toMatch(/about background checks/u);
    expect(await ask(elsewhere, `What still needs a decision at ${WEEKEND}?`)).toContain(TWO_CHECKS);
    // Overlaps that are only worth a look don't hold it back, and one an out-of-date check found does.
    expect(await ask(withRooms(overlaps("uncertain", "100", 28)), "What still needs a decision?")).toContain(TWO_CHECKS);
    expect(await ask(withRooms(overlaps("confirmed", "200", 1), true), "What still needs a decision?")).not.toMatch(/about background checks/u);
  });
  it("what wasn't read is still said beside it, and what is worth a look", async () => {
    vi.setSystemTime(CHECKED_NOW);
    const without = async (typed: string, main: SundayCapture, also: State["also"] = null) => {
      const said = await ask(at(main, also), typed);
      expect(said).toContain(ONE);
      return said;
    };
    for (const typed of ["How are we doing?", "What still needs a decision?"]) {
      for (const p of PARTS.filter(x => ["rooms", "followUps", "groups"].includes(x.kind))) expect(limited((await without(typed, p.make(one(full())))).replace(ONE, "")), `${typed} ${p.id}`).toBe(true);
      // Another service not read: what of it is known is said beside it.
      expect(limited((await without(typed, one(full()), "unread")).replace(ONE, "")), `${typed} unread`).toBe(true);
    }
  });
  it("is never in what an AI is sent, a tool's result, the copy for Siri and other AI apps, or a job's write-up", async () => {
    vi.setSystemTime(CHECKED_NOW);
    for (const a of [at(one(full())), at(both(full())), at(one(full()), one(second()))]) {
      const sent: string[] = [], step = (tool: string, say: (p: Record<string, unknown>) => string): ModelStep => {
        const inner = model(tool, say);
        return async (request, signal) => { sent.push(JSON.stringify(request)); return inner(request, signal); };
      };
      const harness = harnessFor(a, step("sunday.overview", facts));
      const turn = await askOzzie(harness, "What still needs a decision?", { skills });
      expect(turn.state === "answered" && /about (?:a )?background checks?, so/u.test(turn.answer.body)).toBe(true);
      // Another question in the same conversation, after that answer.
      await askOzzie(createAppHarness({ workspace_id: "1001", data: a.data, skills, session: harness.session, loop: "ts", step: step("sunday.overview", facts) }), "How are we doing?", { skills });
      expect(sent.length).toBeGreaterThan(3);
      const elsewhere = [...sent, JSON.stringify(await sharedEnvelopes(tools(a))), await copy(a), await siri(a), await writeup(a), await composed(a), spoken(a)];
      for (const t of elsewhere) expect(t).not.toMatch(/It's about a background check|They're about background checks/u);
    }
  });
});

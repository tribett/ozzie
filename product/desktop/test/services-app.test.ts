// More than one service watched, through the whole app (owner decision 2026-11-19): first run picks one service by itself
// as always; "Watch another service" on the Services page adds a second; one round reads both; the Services page shows
// each in date order with its own name and findings; the sidebar, Today and the page say the same count across both;
// "Stop watching" says what it forgets, deletes only that service's saved checks, and the count goes back. Another service's
// cards offer "Looks good — I'll send it" (kept by that service's own plan, said on Today with its service) and "Ask Ozzie
// to look at who could help" (about that service's own role, nothing named in what is sent), as the first service's do.
// Fictional data only, on a fake native side.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { nov22Capture, PEOPLE, TEAMS, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import { wednesdayCapture, wednesdayWithOperations } from "../../../core/test/fixtures/service-days/wednesday.js";
import { withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { pickReply, planNext, SUNDAY_MORNING, YOUTH_NIGHT } from "./onboarding-fakes.js";
import type { WatchedState } from "../src/watched-state.js";
import { b1Capture, breezeCapture, factsCapture } from "../../../core/test/church-systems/fixtures.js";
import { decide, decisionsStorageKey } from "../../../core/src/sunday-decisions.js";

const ORG = "1001";
/** Sunday Morning's next plan, a week after the fictional Sunday. */
const NEXT_SUNDAY = planNext("92903333", "2026-11-29T09:00:00Z", ["2026-11-29T15:00:00Z"]);
/** A fictional check's plan, on a day `days` later: every date in what was read (not when it was read). */
const daysLater = <T extends { reads: { body?: unknown }[] }>(c: T, days: number): T => {
  const moved = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  return { ...c, reads: c.reads.map(r => r.body === undefined ? r : { ...r, body: JSON.parse(JSON.stringify(r.body).replace(/2026-11-2\d/gu, moved)) as unknown }) };
};
const native = vi.hoisted(() => ({
  status: null as Record<string, unknown> | null, pick: null as unknown, calls: [] as [string, Record<string, unknown>][],
  /** Keeping watch's jobs as native lists them (none: it doesn't answer), and each AI step of a job's run. */
  jobs: [] as { runs: unknown[] }[], jobSteps: 0, jobRequests: [] as string[], jobReads: null as string | null,
  recordings: [] as { organization: string; plan_id: string; completed_at: string; path_id: string; service_type_id?: string }[],
  /** Stop watching's delete refused this many more times (native couldn't remove the files). */
  serviceDeleteFails: 0,
  /** Stop watching's delete answers only once this settles (a check it waits for is still reading). */
  serviceDeleteHold: null as Promise<void> | null,
  /** Stop watching's delete removes the files of these plans, then fails (a file it couldn't remove). */
  serviceDeletePartly: null as string[] | null,
  /** Listing a service's plans fails this many more times (a file it couldn't read). */
  serviceListFails: 0,
  /** A check answers only once this settles. */
  checkHold: null as Promise<void> | null,
  /** A check of this plan answers only once its hold settles. */
  checkHoldFor: null as { plan: string; hold: Promise<void> } | null,
  /** `next_plan`'s answer (the plan after one whose day has passed); undefined: it never answers. */
  next: undefined as unknown,
  /** The same for one service type, before `next`: null when nothing newer is planned for it. */
  nextFor: {} as Record<string, unknown>,
  /** A check of this plan fails (Planning Center didn't answer). */
  checkFailsFor: null as string | null,
  /** A next plan's check is of its own day (days after the fictional Wednesday), by plan. */
  daysOn: {} as Record<string, number>,
  /** Every read is stamped when the check is made, not at the fictional Friday, so one made days later is still current. */
  readNow: false,
  /** "Use Ozzie's last check in other AI apps" is on (native `sharing_check_status`); otherwise that call never answers. */
  sharing: false,
  /** "Let Siri and Shortcuts ask Ozzie" is on (native `shortcuts_status`); otherwise that call never answers. */
  shortcuts: false,
  /** The first service's check names a role, a room and a person no other service's does (`onlyThere`). */
  ownNames: false,
  /** This plan of the other service holds them instead (`ownNames` off). */
  ownNamesOn: null as string | null,
  /** The first service's Greeter role is called this instead. */
  ownRole: null as string | null,
  /** What the AI answers a note it was asked to reword with (null: it never does). */
  reworded: null as string | null,
  /** Checks of these plans find every role filled: nothing in them needs a decision. */
  covered: [] as string[],
  /** The launch's check of the saved sign-in answers only once this settles. */
  savedHold: null as Promise<void> | null,
  /** A saved check opens as what was read of its own plan (rooms and follow-ups too); otherwise always the fictional Sunday. */
  savedOwn: false,
  /** Telling native what is watched answers only once this settles. */
  watchingHold: null as Promise<void> | null,
  /** Listing a service's plans answers only once this settles. */
  serviceListHold: null as Promise<void> | null,
  /** What the page last said it watches, by church (sunday_watching), as native keeps it. */
  watching: new Map<string, { seq: number; ids: string[] }>(),
  /** As native's stops: when each service's saved checks last went (a counter, not the clock). */
  stops: new Map<string, number>(),
  clock: 0,
  /** Youth Night's teams with ids of their own, as Planning Center gives each service type its own teams (same roles). */
  ownTeams: false,
  /** Changes in Planning Center turned on for the church (native `changes_status`); otherwise that call never answers. */
  changes: false,
  made: false,
  answer: null as (() => void) | null,
  /** An AI model set up on this Mac (native `model_status`), answering every step with a scripted look (`agent_step`). */
  model: false,
  /** Ozzie's AI set up instead, its account cancelled on ozzie.church since native last kept it: every step is refused as paused. */
  cancelled: false,
  kept: null as unknown,
  /** The model's answer to its `at`th step from now waits until `go` settles. */
  stepHold: null as { at: number; go: Promise<void> } | null,
  /** What the next reword_draft waits for, and may be refused with. */
  rewordHold: null as (() => Promise<void>) | null,
  /** The first service's check names its room so, and nothing else changed. */
  roomThere: null as string | null,
  /** Every request the scripted model received, exactly as sent. */
  steps: [] as { messages: { role: string; content: string }[] }[],
  /** Each check also reads rooms, follow-ups and group meetings (the fictional Calendar, People and Groups reads). */
  operations: false,
  /** Youth Night's plan on the first service's own Sunday, November 22, instead of Wednesday. */
  sameDay: false,
  /** The first service's room bookings read times out (review L3). */
  mainRoomsFail: false,
  /** The church has a third service in Planning Center's lists ("Saturday Night", 1600), which nothing watches at first. */
  third: false,
  /** A service's own name in Planning Center's list of services, when another than usual (null: it has none). */
  typeNames: {} as Record<string, string | null>,
  /** What the page listens to native for: its timer's tick among them. */
  heard: {} as Record<string, (e: { payload: unknown }) => void>,
  /** B1 Church or Breeze doesn't answer a check. */
  systemFails: false,
  /** Checks of these plans can't read the church's time zone (its organization read times out). */
  noZone: [] as string[],
  /** Called as a check's answer is given. */
  onRead: null as (() => void) | null,
  /** How many times a check's brief was calculated, by its plan. */
  briefs: {} as Record<string, number>,
  /** With `readNow`, Calendar's reads are stamped ten seconds before the rest, as a check that reads it first. */
  calendarFirst: false,
  /** Checks of these plans don't read their service times (that read timed out). */
  noTimes: [] as string[],
  /** Everyone read for blockouts on Youth Night's plan has one that repeats weekly, which Ozzie can't place. */
  repeats: false,
  /** The first service's check reads its kids teams' background checks too (none on file). */
  background: false,
  /** Checks of these plans don't read the plan itself, so not its date (that read timed out). */
  noPlan: [] as string[],
  /** Youth Night's plan has a second service time, the day after its first. */
  twoDays: false as boolean | "each",
}));
/** Ozzie's AI's account while its plan runs, and once it was cancelled. */
const RUNNING = { plan: "personal", allowance_steps: 1600, used_steps: 10, period_ends: "2026-12-19", warning: null, checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), offline: false };
const ENDED = { ...RUNNING, plan: "none", allowance_steps: 0, used_steps: 0, warning: "paused", plan_reason: "cancelled" };
/** Names only the first service's check holds (`native.ownNames`): its greeters' role, its room and someone it named. */
const ONLY_THERE = { role: "Candle Lighter", room: "Loft Chapel", person: "Juniper Fallowmere" };
const onlyThere = <T extends { names: Record<string, string> }>(c: T): T => {
  const own = JSON.parse(JSON.stringify(c).replaceAll('"Greeter"', `"${ONLY_THERE.role}"`).replaceAll("887596", "887597").replaceAll("Sanctuary (fictional)", ONLY_THERE.room)) as T;
  return { ...own, names: { ...own.names, "99000001": ONLY_THERE.person } };
};
/** The same church's other systems, as each answers: its church, the service offered and a check of it (nothing in Genesis). */
const OTHER_CHURCH = {
  b1: { church: { id: "CHU0000cedar", name: "Cedar Hollow Fellowship" }, choice: { id: "PLA0000nov22", day: "2099-11-22", name: "Sunday Gathering", shared: true },
    check: () => b1Capture({ labels: { ...b1Capture().labels, "position:POS-guitar": "Lantern Strummer" } }) },
  breeze: { church: { id: "juniperstreet", name: "Juniper Street Church" }, choice: { id: "88120031", day: "2099-11-22", name: "Riverside Gathering", shared: null },
    check: () => breezeCapture({ church: { id: "juniperstreet", time_zone: "America/Chicago" }, labels: { ...breezeCapture().labels, service: "Riverside Gathering", "position:9627": "Lantern Strummer" } }) },
  genesis: { church: { id: "ORG-maple", name: "Maple Crossing Church" }, choice: null, check: () => factsCapture("genesis", { labels: { ...factsCapture("genesis").labels, "group:G1": "Lantern Weavers", "event:E1": "Harvest Supper Walk" } }) },
};
/** A check of another system as native stamps one made now. */
const madeNow = <C extends { reads: { checked_at: string }[] }>(c: C): C => { const at = new Date().toISOString(); return { ...c, started_at: at, completed_at: at, reads: c.reads.map(r => ({ ...r, checked_at: at })) }; };
/** The newest result of one tool in a request (the scripted model reads only what it was given). */
function toolResult(request: { messages: { role: string; content: string }[] }, tool: string): Record<string, unknown> | undefined {
  return request.messages.flatMap(m => m.role === "tool" ? [JSON.parse(m.content) as { tool?: string; payload?: Record<string, unknown> }] : [])
    .filter(x => x.tool === tool).at(-1)?.payload;
}
/** Who could help, as a model would look: open roles, then the first one's people, then every person listed and the role's time. */
function lookStep(request: { messages: { role: string; content: string }[] }) {
  const needs = toolResult(request, "sunday.open_needs"), help = toolResult(request, "sunday.who_could_help");
  const call = (name: string, args: Record<string, unknown> = {}) => ({ content: "", tool_calls: [{ id: `call_${request.messages.length}_0`, name, arguments: JSON.stringify(args) }], finish: "tool_calls" });
  if (!needs) return call("sunday.open_needs");
  if (!help) return call("sunday.who_could_help", { role: (needs["needs"] as { role: string }[])[0]!.role });
  const facts = [...(help["people"] as { fact: string }[]).map(p => p.fact), (help["times"] as { fact: string }[])[0]!.fact];
  return { content: JSON.stringify({ answer: "facts", facts }), tool_calls: [], finish: "stop" };
}
/** A job's scripted AI (sunday-ready): reads the overview of every service watched, then answers with its fact. */
function jobStep(request: { messages: { role: string; content: string }[] }) {
  native.jobRequests.push(JSON.stringify(request));
  if (native.jobReads && !toolResult(request, native.jobReads)) return { content: "", tool_calls: [{ id: `call_${request.messages.length}_0`, name: native.jobReads, arguments: "{}" }], finish: "tool_calls" };
  const overview = toolResult(request, "sunday.overview");
  return overview ? { content: JSON.stringify({ answer: "facts", facts: [overview["fact"]] }), tool_calls: [], finish: "stop" }
    : { content: "", tool_calls: [{ id: `call_${request.messages.length}_0`, name: "sunday.overview", arguments: "{}" }], finish: "tool_calls" };
}
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    native.calls.push([command, args]);
    // With a model set up, the task ledger takes each look (admitted, its steps, how it ended).
    if (native.model && ["ledger_admit", "ledger_transition", "ledger_event"].includes(command)) return null;
    switch (command) {
      case "connection_status": return native.savedHold ? null : native.status;
      case "check_saved_connection": await native.savedHold; return native.status;
      case "dev_defaults": return { clientId: "", organization: "", serviceTypeId: "", planId: "", autopilot: false };
      case "planning_center_app": return true;
      case "connect_planning_center_app": native.status = { state: "waiting", organization: "", checked_at_ms: null, source: "", problem: null }; return native.status;
      case "list_sunday_recordings": return native.recordings.filter(r => r.organization === args.organization);
      case "pick_service": return native.pick;
      case "next_plan": {
        const next = Object.hasOwn(native.nextFor, String(args.serviceTypeId)) ? native.nextFor[String(args.serviceTypeId)] : native.next;
        return next === undefined ? new Promise(() => {}) : next;
      }
      case "sunday_watching": {
        await native.watchingHold;
        const held = native.watching.get(args.organization as string);
        if (held && held.seq > (args.seq as number)) return held.seq;
        native.watching.set(args.organization as string, { seq: args.seq as number, ids: args.serviceTypeIds as string[] });
        return args.seq;
      }
      case "list_service_types": return { items: [{ id: "1500", name: "Sunday Morning" }, { id: "1700", name: "Youth Night" }, ...(native.third ? [{ id: "1600", name: "Saturday Night" }] : [])].map(t => Object.hasOwn(native.typeNames, t.id) ? { ...t, name: native.typeNames[t.id] } : t), more: false };
      case "list_upcoming_plans": return { items: args.serviceTypeId === "1600"
        ? [{ id: "95000001", sort_date: "2026-11-25T17:00:00Z", dates: "November 25, 2026", title: null, series_title: null }] : args.serviceTypeId === "1700"
        ? [{ id: "94000002", sort_date: "2026-12-02T19:00:00Z", dates: "December 2, 2026", title: null, series_title: null }]
        : [{ id: "92902197", sort_date: "2026-11-22T09:00:00Z", dates: "November 22, 2026", title: null, series_title: null }], more: false };
      case "changes_status": return native.changes ? { organization: ORG, on: true } : new Promise(() => {});
      case "load_sunday_recording": {
        if (!native.savedOwn) return { ...nov22Capture(), kind: "recording" };
        const youth = String(args.pathId).includes("94000001");
        return { ...(youth ? { ...wednesdayWithOperations(), plan_id: "94000001", service_type_id: "1700" } : withFictionalOperations(nov22Capture())), kind: "recording" };
      }
      case "delete_sunday_recordings": native.recordings = []; return null;
      case "change_confirm": return native.made ? { result: "made", record: {
        action: "added-unconfirmed", organization: ORG, service_type: SUNDAY_MORNING.id, plan: "92902197", team: TEAMS.greeter,
        role: "Greeter", person: PEOPLE.riley, sunday: "2026-11-22", row: "88001", sent_at: new Date().toISOString(),
      } } : new Promise(resolve => { native.answer = () => resolve({ result: "not-made", reason: "already-on-plan" }); });
      // One change got ready, as native answers after reading Planning Center again: for the plan asked about, on its day.
      case "change_prepare": {
        const youth = args.plan === "94000001";
        return { change: youth ? "b".repeat(32) : "a".repeat(32), plan: args.plan, team: args.team, person: args.person, position: args.position,
          sunday: youth ? "2026-11-25" : "2026-11-22", times: [{ starts_at: youth ? "2026-11-26T00:00:00Z" : "2026-11-22T14:30:00Z", ends_at: youth ? "2026-11-26T01:30:00Z" : "2026-11-22T15:30:00Z" }],
          still_needed: 1, kids_team: false, advised_against: false, checked_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 60_000).toISOString() };
      }
      case "check_sunday": {
        const asked = ++native.clock, began = new Date().toISOString();
        await native.checkHold;
        const plan = String(args.planId);
        if (native.checkHoldFor?.plan === plan) await native.checkHoldFor.hold;
        if (native.checkFailsFor === plan || native.checkFailsFor === "*") throw { sundayCheck: "timeout" };
        // The first service is the fictional Sunday; Youth Night's plan is the fictional Wednesday, of its own service type.
        const second = native.sameDay ? nov22Capture() : native.operations ? wednesdayWithOperations() : wednesdayCapture();
        const youth = native.sameDay && native.operations ? withFictionalOperations(second) : second;
        const wednesday = native.ownTeams ? JSON.parse(JSON.stringify(youth).replace(/"75933(5[024])"/gu, '"86044$1"')) as ReturnType<typeof wednesdayCapture> : youth;
        const main = native.operations ? withFictionalOperations(nov22Capture()) : native.background ? withFictionalBackgroundChecks(nov22Capture()) : nov22Capture();
        if (native.noZone.includes(plan)) for (const x of [main, wednesday]) for (const r of x.reads.filter(y => y.collection === "organization")) { r.outcome = "timeout"; delete r.body; }
        if (native.twoDays) for (const x of [wednesday, ...(native.twoDays === "each" ? [main] : [])]) for (const r of x.reads.filter(y => y.collection === "plan_times")) {
          const rows = (r.body as { data: { id: string; attributes: Record<string, unknown> }[] }).data, one = rows.find(x => x.attributes["time_type"] === "service")!;
          rows.push({ ...one, id: "2999999", attributes: { ...one.attributes, starts_at: "2026-11-23T23:00:00Z", ends_at: "2026-11-24T00:30:00Z" } });
        }
        for (const [id, x] of [["92902197", main], ["94000001", wednesday]] as const) if (native.noTimes.includes(plan) && plan === id) for (const r of x.reads.filter(y => y.collection === "plan_times")) { r.outcome = "timeout"; delete r.body; }
        if (native.noPlan.includes(plan)) for (const x of [main, wednesday]) for (const r of x.reads.filter(y => y.collection === "plan")) { r.outcome = "timeout"; delete r.body; }
        if (native.repeats) for (const r of wednesday.reads.filter(y => y.collection === "person_blockouts" && y.outcome === "ok")) r.body = { data: [{ type: "Blockout", id: `9${r.person_id}`, attributes: { starts_at: "2026-10-04T13:00:00Z", ends_at: "2026-10-04T17:00:00Z", repeat_frequency: "every_1_week" } }], meta: { count: 1, total_count: 1 } };
        if (native.mainRoomsFail) for (const r of main.reads.filter(x => x.collection === "calendar_resource_bookings")) { r.outcome = "timeout"; delete r.body; }
        const base = plan === "92902197" ? native.roomThere ? JSON.parse(JSON.stringify(main).replaceAll("Sanctuary (fictional)", native.roomThere)) as typeof main : native.ownNames ? onlyThere(main) : native.ownRole ? JSON.parse(JSON.stringify(main).replaceAll('"Greeter"', `"${native.ownRole}"`)) as typeof main : main : { ...(native.ownNamesOn === plan ? onlyThere(wednesday) : wednesday), service_type_id: String(args.serviceTypeId) };
        const c = { ...(native.daysOn[plan] ? daysLater(base, native.daysOn[plan]) : base), plan_id: plan, started_at: began, completed_at: new Date().toISOString() };
        if (native.covered.includes(plan)) c.reads = c.reads.map(r => r.collection === "needed_positions" ? { ...r, body: { ...(r.body as object), data: [] } } : r);
        if (native.readNow) { c.reads = c.reads.map(r => ({ ...r, checked_at: native.calendarFirst && r.collection.startsWith("calendar_") ? new Date(Date.parse(c.completed_at) - 10_000).toISOString() : c.completed_at })); }
        // As native: a service stopped since it was asked for keeps none, nor one the page's latest word leaves out.
        const word = native.watching.get(ORG);
        if (!((native.stops.get(`${ORG}:${c.service_type_id}`) ?? 0) > asked) && !(word && !word.ids.includes(c.service_type_id))) native.recordings.unshift({ organization: ORG, plan_id: plan, completed_at: c.completed_at, path_id: `sunday-${ORG}-${plan}-${Date.now()}.json`, service_type_id: c.service_type_id });
        native.onRead?.();
        return c;
      }
      case "delete_sunday_plan_recordings": {
        const plans = args.planIds as string[];
        native.recordings = native.recordings.filter(r => r.organization !== args.organization || !plans.includes(r.plan_id));
        return null;
      }
      // As native, deleting nothing: the plans that service's saved checks are of.
      case "sunday_service_recording_plans": {
        await native.serviceListHold;
        if (native.serviceListFails > 0) { native.serviceListFails--; throw { recording: "io" }; }
        const plans = args.planIds as string[];
        // As native: a saved check by the service it says it was of; of the plans named, only a file that isn't one.
        return [...new Set(native.recordings.filter(r => r.organization === args.organization && (r.service_type_id ? r.service_type_id === args.serviceTypeId : plans.includes(r.plan_id))).map(r => r.plan_id))].sort();
      }
      // As native: every saved check that says it was of that service type, and of those plans only a file that isn't one.
      case "delete_sunday_service_recordings": {
        // Refused after a moment, as a slow disk would: the page draws the list without the service meanwhile.
        if (native.serviceDeleteFails > 0) { native.serviceDeleteFails--; await new Promise(r => setTimeout(r, 30)); throw { recording: "io" }; }
        await native.serviceDeleteHold;
        // As native, once it holds the turn: one the page watches now is left alone.
        if (native.watching.get(args.organization as string)?.ids.includes(args.serviceTypeId as string)) throw { sundayCheck: "still-watched" };
        if (native.serviceDeletePartly) {
          const first = native.serviceDeletePartly; native.serviceDeletePartly = null;
          native.recordings = native.recordings.filter(r => !first.includes(r.plan_id));
          throw { recording: "io" };
        }
        const plans = args.planIds as string[];
        const goes = (r: typeof native.recordings[number]) => r.organization === args.organization && (r.service_type_id ? r.service_type_id === args.serviceTypeId : plans.includes(r.plan_id));
        // The plans whose files went, each once, as native answers.
        const went = [...new Set(native.recordings.filter(goes).map(r => r.plan_id))].sort();
        native.recordings = native.recordings.filter(r => !goes(r));
        native.stops.set(`${args.organization as string}:${args.serviceTypeId as string}`, ++native.clock);
        return went;
      }
      case "sharing_check_status": return native.sharing ? true : new Promise(() => {});
      case "shortcuts_status": return native.shortcuts ? true : new Promise(() => {});
      case "share_last_check": case "clear_shared_check": case "save_shortcuts_check": case "clear_shortcuts_check": return null;
      case "background_info": return { fastSchedule: false, probe: false, tickMs: 30_000 };
      case "update_status": return null;
      case "notification_permission": return "unknown";
      // Native answers this from the account it kept for up to a minute; `managed_account_now` asks ozzie.church, and keeps that.
      case "managed_account_now": native.kept = ENDED; return ENDED;
      case "model_status": return native.cancelled ? { configured: true, route: "managed", label: "Ozzie's AI", setup: "ready", managed: "connected", account: native.kept ?? RUNNING } : native.model
        ? { configured: true, route: "local", label: "AI model on this Mac (qwen3:8b)", setup: "ready", key_account: null, checked_at_ms: Date.parse("2026-11-20T15:00:00Z") }
        : { configured: false, route: "none", label: "", setup: "no-route" };
      case "reword_draft": { const held = native.rewordHold; native.rewordHold = null; if (held) await held(); } if (native.cancelled) throw "allowance-paused"; return native.reworded ?? new Promise(() => {});
      case "agent_step": {
        const request = (args as { request: { messages: { role: string; content: string }[] } }).request;
        native.steps.push(structuredClone(request));
        if (native.cancelled) throw "allowance-paused";
        const hold = native.stepHold;
        return hold && --hold.at === 0 ? hold.go.then(() => lookStep(request)) : lookStep(request);
      }
      case "responsibility_list": if (!native.jobs.length) throw "unavailable"; return { paused_all: false, items: structuredClone(native.jobs) };
      case "responsibility_run_begin": return { run_id: "00000000-0000-4000-8000-0000000000aa", ai_steps: 6, checks_left: 5 };
      case "responsibility_run_end": return structuredClone(native.jobs[0]);
      case "responsibility_agent_step": native.jobSteps++; return jobStep((args as { request: Parameters<typeof jobStep>[0] }).request);
      case "set_no_ai": return { configured: false, route: "none", label: "", setup: "no-route" };
      case "own_key_providers": return [];
      // Planning Center signed out of, and another church system's commands (church_systems.rs), its church and check fictional.
      case "disconnect_planning_center": native.status = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null }; return native.status;
      case "church_system_connect": case "church_system_verify": return { outcome: "works", church: OTHER_CHURCH[args.system as keyof typeof OTHER_CHURCH].church };
      case "church_system_choices": return { outcome: "ok", choices: [OTHER_CHURCH[args.system as "b1" | "breeze"].choice] };
      case "church_system_check": if (native.systemFails) return { outcome: "unavailable", capture: null }; return { outcome: "ok", capture: JSON.stringify(madeNow(OTHER_CHURCH[args.system as keyof typeof OTHER_CHURCH].check())) };
      case "church_system_saved": case "church_system_saved_checks": return [];
      case "church_system_delete_checks": return 0;
      case "church_system_forget": return null;
      case "managed_offer": return { open: false, reason: "closed" };
      default: return new Promise(() => {});
    }
  }),
}));
// The calculation itself, only counted (`native.briefs`).
vi.mock("../../../core/src/sunday-brief.js", async original => {
  const real = await original<typeof import("../../../core/src/sunday-brief.js")>();
  return { ...real, buildSundayBrief: (...given: Parameters<typeof real.buildSundayBrief>) => { native.briefs[given[0].plan_id] = (native.briefs[given[0].plan_id] ?? 0) + 1; return real.buildSundayBrief(...given); } };
});
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async (event: string, handler: (e: { payload: unknown }) => void) => { native.heard[event] = handler; return () => {}; }) }));

const dom = installFakeDom();
const kept = new Map<string, string>();
/** The Stop watchings noted (watched-services.ts stopsOwed), by church, and noting some as a start would find them. */
const owedNow = () => Object.fromEntries((JSON.parse(kept.get("ozzie.stop-owed.v1") ?? "[]") as { organization: string; owed: unknown[] }[]).map(c => [c.organization, c.owed]));
const setOwed = (all: Record<string, unknown[]>) => kept.set("ozzie.stop-owed.v1", JSON.stringify(Object.entries(all).map(([organization, owed]) => ({ organization, owed }))));
/** Every write of the watched plan's day by the app that doesn't say which service it is of: none, however it is chosen. */
const unsaid: string[] = [];
/** What version 0.18.1 kept, given the church it is of and nothing else. */
const onlyPlaced = (had: string | null, now: string) => { const { organization, ...rest } = JSON.parse(now) as Record<string, unknown>; return Boolean(organization) && JSON.stringify(rest) === had; };
const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { const had = kept.get(k) ?? null; kept.set(k, String(v)); if (k === "ozzie.watched-day.v1" && !(JSON.parse(v) as { serviceTypeId?: string }).serviceTypeId && !onlyPlaced(had, v)) unsaid.push(v); },
  removeItem: (k: string) => { kept.delete(k); }, clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
Object.assign(globalThis, { localStorage: storage });
Object.assign(globalThis.window as object, { localStorage: storage });

const tick = () => new Promise(r => setTimeout(r, 0));
type Node = { tagName?: string; textContent: string; childNodes: unknown[]; getAttribute?: (a: string) => string | null };
const all = (n: { childNodes: unknown[] }): Node[] => [n as Node, ...n.childNodes.flatMap(c => all(c as { childNodes: unknown[] }))];
const nodes = () => all(dom.root as unknown as { childNodes: unknown[] });
const CONNECTED = { state: "connected", organization: ORG, checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), source: "Planning Center /oauth/userinfo", problem: null,
  found: true, found_at_ms: Date.parse("2026-11-20T15:00:00Z"), in_use: { organization: ORG, client_id: "", name: "Fictional Grace Church" }, organization_name: "Fictional Grace Church" };

/** Another church's sign-in, as its number only typed in Settings is not (Codex review 20, #2, #3). */
const signedInTo2002 = async (app: Mounted) => {
  native.status = { ...CONNECTED, organization: "2002", in_use: { organization: "2002", client_id: "", name: "Fictional Hill Church" }, organization_name: "Fictional Hill Church" };
  await app.act(async () => { await vi.advanceTimersByTimeAsync(5000); await tick(); });
  await app.settle();
};

let unmount: (() => Promise<void>) | null = null;
beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); vi.setSystemTime(new Date("2026-11-20T15:00:00Z")); native.status = null; native.pick = null;
  native.stepHold = null; native.rewordHold = null; native.roomThere = null; native.onRead = null; native.calls = []; native.recordings = []; native.serviceDeleteFails = 0; native.serviceDeleteHold = null; native.serviceDeletePartly = null; native.serviceListFails = 0; native.serviceListHold = null; native.checkHold = null; native.checkHoldFor = null; native.watchingHold = null; native.watching.clear(); native.stops.clear(); native.clock = 0; native.ownTeams = false; native.changes = false; native.made = false; native.model = false; native.steps = []; native.jobs = []; native.jobSteps = 0; native.operations = false;
  native.repeats = false; native.ownRole = null; native.reworded = null; native.cancelled = false; native.kept = null; native.jobRequests = []; native.jobReads = null; native.sameDay = false; native.mainRoomsFail = false; native.third = false; native.typeNames = {}; native.noZone = []; native.noTimes = []; native.noPlan = []; native.background = false; native.ownNamesOn = null; native.calendarFirst = false; native.twoDays = false; native.next = undefined; native.nextFor = {}; native.checkFailsFor = null; native.daysOn = {}; native.readNow = false; native.sharing = false; native.shortcuts = false; native.ownNames = false; native.covered = []; native.savedOwn = false; native.savedHold = null; native.systemFails = false; kept.clear(); });
afterEach(async () => { await unmount?.(); unmount = null; vi.useRealTimers(); expect(unsaid.splice(0)).toEqual([]);
  // A deletion holds for as long as Ozzie runs (deleted-checks.ts): the next test, whose clock starts over, is a run of its own.
  if (native.calls.some(([c]) => c === "delete_sunday_recordings")) vi.resetModules(); });

type Mounted = { settle: (n?: number) => Promise<void>; act: (f: () => Promise<void>) => Promise<void> };
async function launch(): Promise<Mounted> {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { App } = await import("../src/App.js");
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(React.createElement(App)); });
  const settle = async (n = 30) => { for (let i = 0; i < n; i++) await act(async () => { await tick(); }); };
  await settle();
  unmount = async () => { await act(async () => { root.unmount(); }); };
  return { settle, act };
}
async function press(app: Mounted, label: string) {
  const b = dom.button(label) ?? nodes().find(n => n.tagName === "BUTTON" && (n.textContent ?? "").startsWith(label)) as Parameters<typeof dom.press>[0] | undefined;
  if (!b) throw new Error(`no button "${label}" in: ${dom.seen().slice(0, 900)}`);
  await app.act(async () => { dom.press(b as Parameters<typeof dom.press>[0]); await tick(); });
  await app.settle();
}
async function waitFor(app: Mounted, text: string, rounds = 40) {
  const { act } = await import("react");
  for (let i = 0; i < rounds && !dom.seen().includes(text); i++) { await act(async () => { await vi.advanceTimersByTimeAsync(500); }); await app.settle(5); }
  if (!dom.seen().includes(text)) throw new Error(`never saw "${text}" in: ${dom.seen().slice(0, 1200)}`);
}
/** Lets time pass until Youth Night's plan has been read and is on the page (it is read a moment after it is added). */
async function youthRead(app: Mounted) {
  const { act } = await import("react");
  for (let i = 0; i < 40 && !(checked().includes("94000001") && !dom.seen().includes("Youth Night hasn't been checked yet")); i++) {
    await act(async () => { await vi.advanceTimersByTimeAsync(500); }); await app.settle(5);
  }
  expect(checked()).toContain("94000001");
}
async function go(app: Mounted, label: string) {
  const a = nodes().find(n => n.tagName === "A" && n.textContent.startsWith(label)) as unknown as Record<string, { onClick?: (e: unknown) => void }>;
  const props = a[Object.keys(a).find(k => k.startsWith("__reactProps$"))!];
  await app.act(async () => { props?.onClick?.({ preventDefault() {} }); await tick(); });
  await app.settle();
}
/** The sidebar's number beside Services (things to decide), or 0 when it shows none. */
const badge = () => {
  const link = nodes().find(n => n.tagName === "A" && n.getAttribute?.("href") === "#sunday");
  const count = link ? all(link as unknown as { childNodes: unknown[] }).find(n => n.getAttribute?.("class") === "count") : undefined;
  return count ? Number(/^\d+/u.exec(count.textContent)![0]) : 0;
};
const checked = () => native.calls.filter(([c]) => c === "check_sunday").map(([, a]) => a.planId);

/**
 * First run as a church with one service: connect, Allow, the service picked by itself and read, then No AI for now.
 * `scopes`: what the sign-in was granted (People too lets the change be offered).
 */
async function oneService(scopes?: string, first = SUNDAY_MORNING) {
  native.pick = pickReply(first);
  const app = await launch();
  if (dom.seen().includes("What does your church use?")) await press(app, "Planning Center");
  await press(app, "Next"); await press(app, "Next"); await press(app, "Get started");
  if (dom.button("Open Planning Center in my browser")) await press(app, "Open Planning Center in my browser");
  native.status = { ...CONNECTED, ...(scopes ? { scopes } : {}) };
  await waitFor(app, "Next: choose how Ozzie uses AI");
  await press(app, "Next: choose how Ozzie uses AI");
  await waitFor(app, "No AI for now");
  await press(app, "No AI for now");
  return app;
}

describe("watching more than one service (owner decision 2026-11-19)", () => {
  it("first run picks one as always; Watch another service adds a second, read with the first, and every count says both", async () => {
    const app = await oneService();
    expect(checked()).toEqual(["92902197"]);
    await go(app, "Services");
    const one = dom.seen();
    const single = badge();
    expect(single).toBeGreaterThan(0);
    // One service: the page as before, and the offer to watch another at its end.
    expect(one).toContain("Are your services covered?");
    expect(one).not.toContain("across 2 services");
    expect(one).toContain("Which services Ozzie watches");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    // The service already watched isn't offered again.
    expect(dom.button("Watch Sunday Morning")).toBeNull();
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // One round: the first service, then Youth Night's next plan.
    expect(checked().slice(-2)).toEqual(["92902197", "94000001"]);
    const page = dom.seen();
    // Each service under its own name, in date order (Sunday before Wednesday), with its own findings.
    const heads = nodes().filter(n => n.tagName === "H2" && (n.getAttribute?.("class") ?? "") === "h2").map(n => n.textContent);
    expect(heads).toEqual(["Sunday Morning", "Youth Night"]);
    expect(page.indexOf("Sunday Morning")).toBeLessThan(page.indexOf("Youth Night"));
    expect(page).toContain("Room bookings and group meetings aren't checked for this service. Follow-ups without an owner are shown with Sunday Morning.");
    // Each service's cards say its own day under More choices (polish 2026-11-21, item 2).
    const youth = page.slice(page.indexOf("Youth Night", page.indexOf("Sunday Morning") + 1));
    expect(page.slice(0, page.indexOf("Youth Night", page.indexOf("Sunday Morning") + 1))).toContain("For this Sunday only:Covered outside Planning CenterNot needed this Sunday");
    expect(youth).toContain("For this Wednesday only:Covered outside Planning CenterNot needed this Wednesday");
    expect(youth).not.toContain("this Sunday");
    // What the check is and when it was read is said once, above both services, with the one Check button.
    expect(page.match(/Live read from Planning Center Services/gu)).toHaveLength(1);
    expect(page.indexOf("Live read from Planning Center Services")).toBeLessThan(page.indexOf("Sunday Morning"));
    expect(nodes().filter(n => n.tagName === "BUTTON" && n.textContent === "Check Planning Center now")).toHaveLength(1);
    // The same number on the page, the sidebar and Today, now across both services.
    const both = badge();
    expect(both).toBeGreaterThan(single);
    expect(page).toMatch(new RegExp(`${both} things need a decision across 2 services`, "u"));
    await go(app, "Today");
    expect(dom.seen()).toContain(`Your services have ${both} things to decide.`);
    // Nothing of either service's people is kept by name in what the list keeps on this Mac.
    const list = kept.get("ozzie.also-watched.v1")!;
    for (const name of Object.values(nov22Capture().names)) expect(list).not.toContain(name);
  }, 120_000);

  it("moves on to the next Sunday while a check still reads the one that has passed: the new one is read at once, not an hour later", async () => {
    const app = await oneService();
    let answer = () => {};
    native.checkHoldFor = { plan: "92902197", hold: new Promise<void>(r => { answer = r; }) };
    native.next = NEXT_SUNDAY;
    const before = checked().length;
    // Monday morning: the hour's check starts on the passed Sunday, slowly, and Ozzie moves on meanwhile.
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    try {
      await go(app, "Today");
      await waitFor(app, "Moved on to Sunday, November 29", 150);
      await app.act(async () => { await vi.advanceTimersByTimeAsync(3000); });
      await app.settle();
      expect(checked().slice(before)).toEqual(["92902197"]);
    } finally { answer(); }
    for (let i = 0; i < 10 && !checked().includes(NEXT_SUNDAY.id); i++) { await app.act(async () => { await vi.advanceTimersByTimeAsync(500); }); await app.settle(5); }
    expect(checked().slice(before)).toEqual(["92902197", NEXT_SUNDAY.id]);
    // And the page shows that read, not the passed Sunday's.
    await go(app, "Services");
    expect(dom.seen()).not.toContain("Sunday, November 22");
  }, 60_000);

  it("the first result shown again names the other service and says the one count (coordinator's live read of 0.5.0)", async () => {
    const app = await oneService();
    await go(app, "Services");
    const single = badge();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const both = badge();
    expect(both).toBeGreaterThan(single);
    // Step 3 of 3 again, as signing in again shows it: the first service's own answer, then the other service and the total.
    await go(app, "Settings");
    await press(app, "Walk through setup again");
    await waitFor(app, "so your services have");
    const t = dom.seen();
    expect(t).toContain("Ozzie is watching Sunday, November 22");
    expect(t).toContain(`${single} things need a decision for Sunday, November 22.`);
    expect(t).toContain(`And ${both - single} more for Youth Night on Wednesday, November 25, so your services have ${both} things to decide in all.`);
    expect(t).toContain("You'll see every service on the Services page.");
  }, 120_000);

  it("Church rules and the kids question name each team's service, so two teams with the same roles are told apart (polish 2026-11-21, item 1)", async () => {
    native.ownTeams = true;
    const app = await oneService();
    await go(app, "Church rules");
    // One service: the teams as before, with no service named.
    expect(dom.seen()).toContain("Greeter team");
    expect(dom.seen()).not.toContain("Greeter team ·");
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    await go(app, "Church rules");
    const rules = dom.seen();
    // Scheduled leads and Kids teams: every team row says its service; none reads the same as another.
    for (const label of ["Greeter team · Sunday Morning", "Greeter team · Youth Night", "Nursery team · Sunday Morning", "Nursery team · Youth Night"]) {
      expect(rules, label).toContain(label);
    }
    const labels = nodes().filter(n => n.tagName === "LABEL").map(n => n.textContent).filter(t => / team(?: ·|$)/u.test(t));
    expect(labels).toContain("Greeter team · Youth Night");
    expect(labels).toContain("Greeter team · Youth Night serves with kids");
    expect(labels).toContain("Greeter team · Sunday Morning serves with kids");
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.some(t => /^Greeter team(?: serves with kids)?$/u.test(t))).toBe(false);
    // The kids question on the Services page says which service's Nursery it asks about.
    await go(app, "Services");
    expect(dom.seen()).toMatch(/Does Nursery \((?:Sunday Morning|Youth Night)\) serve with kids\?/u);
  }, 120_000);

  /** Each service's part of the page, by its heading (date order: the first service, then Youth Night). */
  const parts = () => { const page = dom.seen(), at = page.indexOf("Youth Night", page.indexOf("Sunday Morning") + 1); return [page.slice(0, at), page.slice(at)] as const; };
  /** One part's own "N things need a decision and M are worth a look." */
  const own = (part: string) => {
    const m = /(\d+|Nothing) (?:things? needs?|in what was read needs)? ?a decision(?: and (\d+) (?:is|are) worth a look)?\./u.exec(part);
    return { decisions: m && m[1] !== "Nothing" ? Number(m[1]) : 0, looks: m?.[2] ? Number(m[2]) : 0 };
  };

  it("each service's own rooms and group meetings show on its own part, and the counts say each once (0.7.0)", async () => {
    native.operations = true;
    const app = await oneService();
    await go(app, "Services");
    const single = dom.seen();
    // One service: the rooms and follow-ups section as always.
    expect(single).toContain("Rooms and follow-ups");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const [sunday, youth] = parts();
    // Youth Night's own rooms (its Wednesday's room clash) and group meeting, in the first service's words.
    expect(youth).toContain("Rooms");
    expect(youth).not.toContain("Rooms and follow-ups");
    expect(youth).toContain("Sanctuary (fictional) has overlapping bookings");
    expect(youth).toContain("Wednesday, November 25 at");
    expect(youth).toContain("has a group meeting at the same time.");
    expect(youth).not.toContain("aren't checked for this service");
    expect(youth).toContain("Follow-ups without an owner are shown with Sunday Morning.");
    expect(youth).not.toContain("“Call a first-time guest” has no owner");
    // The church's follow-up stays with Sunday Morning, once.
    expect(sunday).toContain("“Call a first-time guest” has no owner");
    expect(dom.seen().match(/“Call a first-time guest” has no owner/gu)).toHaveLength(1);
    // The page's count across both is each part's own count added up, and the sidebar and Today say the same.
    const a = own(sunday), b = own(youth);
    expect(b.looks).toBeGreaterThan(0);
    expect(dom.seen()).toContain(`${a.decisions + b.decisions} things need a decision across 2 services, and ${a.looks + b.looks} are worth a look.`);
    expect(badge()).toBe(a.decisions + b.decisions);
    await go(app, "Today");
    expect(dom.seen()).toContain(`Your services have ${a.decisions + b.decisions} things to decide.`);
  }, 120_000);

  it("a second service on the same day: that day's room clash shows once, with the first, and is counted once (0.7.0)", async () => {
    native.operations = true; native.sameDay = true; native.ownTeams = true;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const [sunday, youth] = parts();
    expect(sunday).toContain("Sanctuary (fictional) has overlapping bookings");
    expect(youth).not.toContain("has overlapping bookings");
    expect(dom.seen().match(/Sanctuary \(fictional\) has overlapping bookings/gu)).toHaveLength(1);
    expect(youth).toContain("Room bookings for this day are shown with Sunday Morning.");
    // Its own people's group meeting is still its own.
    expect(youth).toContain("has a group meeting at the same time.");
    const a = own(sunday), b = own(youth);
    expect(dom.seen()).toContain(`${a.decisions + b.decisions} things need a decision across 2 services, and ${a.looks + b.looks} are worth a look.`);
  }, 120_000);

  it("review L3: the first service's room read failed and a same-day service's didn't: the day's clash shows with that one, once (0.7.0)", async () => {
    native.operations = true; native.sameDay = true; native.ownTeams = true; native.mainRoomsFail = true;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // Sunday Morning's part ends with the line naming Youth Night; Youth Night's own part starts after it.
    const page = dom.seen(), line = "Room bookings for this day are shown with Youth Night.";
    expect(page.match(new RegExp(line.replace(/[.]/gu, "\\."), "gu"))).toHaveLength(1);
    const cut = page.indexOf(line) + line.length, sunday = page.slice(0, cut), youth = page.slice(cut);
    expect(youth).toContain("Sanctuary (fictional) has overlapping bookings");
    expect(dom.seen().match(/Sanctuary \(fictional\) has overlapping bookings/gu)).toHaveLength(1);
    expect(sunday).not.toContain("Room bookings: took too long.");
    expect(youth).not.toContain("Room bookings for this day are shown with");
    // The church's follow-up still with Sunday Morning.
    expect(sunday).toContain("“Call a first-time guest” has no owner");
    const a = own(sunday), b = own(youth);
    expect(dom.seen()).toContain(`${a.decisions + b.decisions} things need a decision across 2 services, and ${a.looks + b.looks} are worth a look.`);
  }, 120_000);

  it("Stop watching says what it forgets, deletes only that service's saved checks, and the count goes back", async () => {
    const app = await oneService();
    await go(app, "Services");
    const single = badge();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(true);
    // Older saved checks of each service, from plans no longer remembered: only Youth Night's go.
    native.recordings.push(
      { organization: ORG, plan_id: "93999990", completed_at: "2026-08-01T12:00:00Z", path_id: `sunday-${ORG}-93999990-1785585600000.json`, service_type_id: "1700" },
      { organization: ORG, plan_id: "92800000", completed_at: "2026-08-02T12:00:00Z", path_id: `sunday-${ORG}-92800000-1785672000000.json`, service_type_id: "1500" },
    );
    // A decision kept for an old Youth Night plan no longer remembered, and one for the first service's old plan.
    kept.set(decisionsStorageKey("live", ORG, "93999990"), "[]");
    kept.set(decisionsStorageKey("live", ORG, "92800000"), "[]");
    // Today was opened with both, so what it showed of each is kept, as is which service each check read.
    await go(app, "Today");
    await go(app, "Services");
    const naming = () => [...kept].filter(([k, v]) => /94000001|93999990|"1700"|Youth/u.test(`${k} ${v}`)).map(([k]) => k).sort();
    expect(naming()).toEqual(expect.arrayContaining(["ozzie.ledger.services.v1", "ozzie.today.sunday-shown.v1"]));
    await press(app, "Stop watching");
    expect(dom.seen()).toContain("Stop watching Youth Night? Ozzie forgets its saved checks and your decisions for it on this Mac. Planning Center doesn't change.");
    // Nothing is deleted until the person says so.
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings" || c === "delete_sunday_plan_recordings")).toBe(false);
    await press(app, "Yes, stop watching it");
    await app.settle();
    // All of Youth Night's saved checks, by its plans (those remembered first, then those found) and by its service
    // type; never by plan alone.
    expect(native.calls.filter(([c]) => c === "delete_sunday_service_recordings").map(([, a]) => a)).toEqual([{ organization: ORG, serviceTypeId: "1700", planIds: ["94000001", "93999990"] }]);
    expect(native.calls.some(([c]) => c === "delete_sunday_plan_recordings")).toBe(false);
    expect(native.recordings.map(r => r.plan_id)).not.toContain("94000001");
    expect(native.recordings.map(r => r.plan_id)).not.toContain("93999990");
    expect(native.recordings.map(r => r.plan_id)).toContain("92902197");
    expect(native.recordings.map(r => r.plan_id)).toContain("92800000");
    // Its decisions go with its saved checks, remembered or not; the first service's stay; nothing is left owed.
    expect(kept.has(decisionsStorageKey("live", ORG, "93999990"))).toBe(false);
    expect(kept.has(decisionsStorageKey("live", ORG, "92800000"))).toBe(true);
    expect(owedNow()).toEqual({});
    // Nothing kept in the page's storage names it any more, by id or by name (issue 231); the first service's stay.
    expect(naming()).toEqual([]);
    expect(kept.get("ozzie.ledger.services.v1")).toContain('"1500"');
    expect(kept.get("ozzie.today.sunday-shown.v1")).toContain("92902197");
    expect(dom.seen()).not.toContain("across 2 services");
    expect(badge()).toBe(single);
    // The next round reads the first service only.
    const before = checked().length;
    await press(app, "Check Planning Center now");
    await app.settle();
    expect(checked().slice(before)).toEqual(["92902197"]);
    // Nor does that check, or Today opened after it, bring any of it back.
    await go(app, "Today");
    expect(naming()).toEqual([]);
  }, 120_000);

  it.each([["1700", true, "1001"], [undefined, true, "1001"], ["1500", false, "1001"], ["", false, "1001"], ["1700", true, undefined]])("the line saying which service moved on (kept for %s) goes with a Stop watching of it: %s (issue 231), shown for its own church %s", async (service, goes, church) => {
    const LINE = "ozzie.moved-on.v1", said = `Moved on to Wednesday, November 25 (${service === "1500" ? "Sunday Morning" : "Youth Night"}) because November 19 has passed.`;
    // (Kept a moment ago; one with no service was kept by an earlier version. One whose church isn't known is never shown: Codex review 18.)
    kept.set(LINE, JSON.stringify({ line: said, at: Date.now(), ...(service === undefined ? {} : { service }), ...(church ? { church } : {}) }));
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    await go(app, "Today");
    expect(dom.seen().includes(said)).toBe(church !== undefined);
    await go(app, "Services");
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    expect(owedNow()).toEqual({});
    await go(app, "Today");
    expect(dom.seen().includes(said)).toBe(!goes);
    expect(kept.has(LINE)).toBe(!goes);
  }, 120_000);

  it("a moved-on line too long to be shown again goes with a Stop watching too (issue 231)", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    kept.set("ozzie.moved-on.v1", JSON.stringify({ line: `Moved on to Wednesday, November 25 (${"Youth Night ".repeat(20)}) because November 19 has passed.`, at: Date.now(), service: "1700" }));
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    expect(owedNow()).toEqual({});
    expect(kept.has("ozzie.moved-on.v1")).toBe(false);
  }, 120_000);

  it.each(["ozzie.today.sunday-shown.v1", "ozzie.ledger.services.v1", "ozzie.moved-on.v1", "ozzie.asked.v1", "ozzie.watched-day.v1"])("a Stop watching that couldn't clear %s stays owed, and the next start finishes it (issue 231)", async key => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    await go(app, "Today");
    await go(app, "Services");
    if (key === "ozzie.moved-on.v1") kept.set(key, JSON.stringify({ line: "Moved on to Wednesday, November 25 (Youth Night) because November 19 has passed.", at: Date.now(), service: "1700" }));
    // (A note said to be sent for a plan of it whose day has passed.)
    if (key === "ozzie.asked.v1") kept.set(key, JSON.stringify({ version: 1, marks: [{ plan_id: "94000001", plan_date: "2026-11-01", key: "k", person_id: "501", facts: "f", at: "2026-10-30T12:00:00.000Z" }] }));
    // (Its own name, kept from when it was the first one watched.)
    if (key === "ozzie.watched-day.v1") { const day = JSON.parse(kept.get(key)!) as { names: object }; kept.set(key, JSON.stringify({ ...day, names: { ...day.names, "1700": "Youth Night" } })); }
    const names = () => /94000001|"1700"/u.test(kept.get(key) ?? "");
    expect(names()).toBe(true);
    const set = storage.setItem, remove = storage.removeItem;
    storage.setItem = (k, v) => { if (k === key) throw new Error("full"); set(k, v); };
    storage.removeItem = k => { if (k === key) throw new Error("blocked"); remove(k); };
    try {
      await press(app, "Stop watching");
      await press(app, "Yes, stop watching it");
      await app.settle();
      expect(names()).toBe(true);
      expect(owedNow()[ORG]).toMatchObject([{ serviceTypeId: "1700" }]);
      await unmount?.(); unmount = null;
    } finally { storage.setItem = set; storage.removeItem = remove; }
    const again = await launch();
    await again.settle();
    expect(names()).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("Stop watching forgets the write-up of a job's run that read that service, and one kept before that was said; the first service's own stays (owner decision 2026-12-23)", async () => {
    let app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // A job, and a model: its run reads both services, through App's own `prepare`.
    const { defaultPlan, TEMPLATES } = await import("../../../core/src/harness/responsibilities.js");
    const now = new Date().toISOString(), id = "00000000-0000-4000-8000-000000000071";
    native.jobs = [{ ...defaultPlan("keep-sunday-covered", now, "America/New_York"), id, title: TEMPLATES["keep-sunday-covered"].title, skill_id: TEMPLATES["keep-sunday-covered"].skill_id,
      status: "active", created_at: now, confirmed_at: now, runs: [], open_run: null } as never];
    native.model = true;
    const KEY = "ozzie.responsibilities.writeups.v1";
    const writeups = () => (JSON.parse(kept.get(KEY) ?? "{}") as { items?: { item: string; kind: string; services?: string[]; lines?: string[] }[] }).items ?? [];
    const own = { responsibility_id: id, run_id: "r", organization: ORG, at: now, kind: "written", lines: ["Kept."], based_on: "b", gaps: [], steps: [] };
    kept.set(KEY, JSON.stringify({ version: 1, items: [{ ...own, item: "first-only", services: ["1500"] }, { ...own, item: "before-it-was-said" }] }));
    await unmount!(); vi.resetModules();
    app = await launch();
    await go(app, "Keeping watch");
    // The job's own Check now (after the regular check's).
    const checkNow = nodes().filter(n => n.tagName === "BUTTON" && n.textContent === "Check now").at(-1) as unknown as Parameters<typeof dom.press>[0];
    await app.act(async () => { dom.press(checkNow); await tick(); });
    const both = () => writeups().find(w => w.kind === "written" && w.services?.join() === "1500,1700");
    for (let i = 0; i < 40 && !both(); i++) await app.settle();
    expect(both()?.lines?.length).toBeGreaterThan(0);
    // (Its first run, as Ozzie opened, may have come before Youth Night was read: made from the first service alone.)
    const alone = writeups().filter(w => w.services?.join() === "1500").map(w => w.item);
    expect(alone).toContain("first-only");
    expect(writeups().map(w => w.item)).toContain("before-it-was-said");
    await go(app, "Services");
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    expect(owedNow()).toEqual({});
    expect(writeups().map(w => w.item)).toEqual(alone);
    expect(kept.get(KEY)).not.toMatch(/Youth|1700/u);
    // Nor does anything else a job keeps, or the page, name it (issue 231).
    expect([...kept].filter(([k, v]) => /94000001|"1700"|Youth/u.test(`${k} ${v}`)).map(([k]) => k)).toEqual([]);
  }, 120_000);

  it("while Stop watching waits, nothing is added or stopped; once it answers, Watch another service is offered again", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    // An older saved check of Youth Night, of a plan no longer remembered.
    native.recordings.push({ organization: ORG, plan_id: "93999990", completed_at: "2026-08-01T12:00:00Z", path_id: `sunday-${ORG}-93999990-1785585600000.json`, service_type_id: "1700" });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    const watchAnother = () => nodes().find(n => n.tagName === "BUTTON" && n.textContent === "Watch another service");
    expect(watchAnother()?.getAttribute?.("disabled")).not.toBeNull();
    // Owed until it answers, with every plan its saved checks are of (newest first), found before any went: Ozzie quit
    // now, the next start would finish it and forget all their decisions.
    expect(owedNow()[ORG]).toEqual([{ serviceTypeId: "1700", plans: ["94000001", "93999990"] }]);
    answer();
    await app.settle();
    expect(watchAnother()?.getAttribute?.("disabled")).toBeNull();
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("Ozzie quit while Stop watching waited: the next start deletes its saved checks and decisions, unless it is watched again", async () => {
    const first = await oneService();
    await first.settle();
    await unmount?.(); unmount = null;
    // Owed: Youth Night (no longer watched) and Sunday Morning (watched: the first service).
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"] }, { serviceTypeId: SUNDAY_MORNING.id, plans: ["92902197"] }] });
    native.recordings.push(
      { organization: ORG, plan_id: "94000001", completed_at: "2026-11-19T12:00:00Z", path_id: `sunday-${ORG}-94000001-1795608000000.json`, service_type_id: "1700" },
      { organization: ORG, plan_id: "93999990", completed_at: "2026-08-01T12:00:00Z", path_id: `sunday-${ORG}-93999990-1785585600000.json`, service_type_id: "1700" },
    );
    kept.set(decisionsStorageKey("live", ORG, "93999990"), "[]");
    native.calls = [];
    const again = await launch();
    await again.settle();
    // Youth Night's go, with the decisions of a plan it no longer remembered; the first service's are never asked for.
    // Every plan its saved checks are of, listed first and noted, then named in its delete (newest first).
    expect(native.calls.filter(([c]) => c === "delete_sunday_service_recordings").map(([, a]) => a)).toEqual([{ organization: ORG, serviceTypeId: "1700", planIds: ["94000001", "93999990"] }]);
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(false);
    expect(kept.has(decisionsStorageKey("live", ORG, "93999990"))).toBe(false);
    // The first service's is left alone while Settings watches it (a read of it that comes back keeps it).
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: SUNDAY_MORNING.id, plans: ["92902197"] }] });
  }, 120_000);

  it("an owed Stop watching of a service watched again is kept, not deleted, and one that fails again stays owed", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    await unmount?.(); unmount = null;
    // Youth Night is watched again (the list kept); another service, 1800, isn't, and its delete fails this time.
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"] }, { serviceTypeId: "1800", plans: ["95000001"] }] });
    // It fails once it answers (nothing of it removed).
    native.serviceDeletePartly = [];
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    native.calls = [];
    const again = await launch();
    await again.settle();
    await go(again, "Services");
    await again.settle();
    // While the owed one waits, nothing is added or stopped (as during a Stop watching).
    expect(nodes().find(n => n.tagName === "BUTTON" && n.textContent === "Watch another service")?.getAttribute?.("disabled")).not.toBeNull();
    answer();
    await again.settle();
    expect(native.calls.filter(([c]) => c === "delete_sunday_service_recordings").map(([, a]) => a)).toEqual([{ organization: ORG, serviceTypeId: "1800", planIds: ["95000001"] }]);
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"], kept: true }, { serviceTypeId: "1800", plans: ["95000001"] }] });
    // Nothing waits any more: the list can be changed again.
    expect(nodes().find(n => n.tagName === "BUTTON" && n.textContent === "Watch another service")?.getAttribute?.("disabled") ?? null).toBeNull();
  }, 120_000);

  it("an owed retry whose plans can't be listed deletes nothing; a Stop watching with no room to note it changes nothing", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    await unmount?.(); unmount = null;
    // As many owed as can be noted for this church, none of them watched, and their plans can't be listed.
    const full = Array.from({ length: 8 }, (_, i) => ({ serviceTypeId: String(1801 + i), plans: [String(95000001 + i)] }));
    setOwed({ [ORG]: full });
    native.serviceListFails = 1000;
    native.calls = [];
    const again = await launch();
    await again.settle();
    await go(again, "Services");
    await again.settle();
    const deletes = () => native.calls.filter(([c]) => c === "delete_sunday_service_recordings" || c === "delete_sunday_plan_recordings");
    expect(native.calls.filter(([c]) => c === "sunday_service_recording_plans").length).toBeGreaterThan(0);
    expect(deletes()).toEqual([]);
    expect(owedNow()).toEqual({ [ORG]: full });
    // Stopping Youth Night now (its plans could be listed): no room to note it, so nothing changes, nothing is even
    // listed, and it says so.
    native.serviceListFails = 0;
    const listed = native.calls.filter(([c]) => c === "sunday_service_recording_plans").length;
    await press(again, "Stop watching");
    await press(again, "Yes, stop watching it");
    await again.settle();
    expect(dom.seen()).toContain("couldn't remove that service's saved checks");
    expect(deletes()).toEqual([]);
    expect(native.calls.filter(([c]) => c === "sunday_service_recording_plans")).toHaveLength(listed);
    expect((JSON.parse(kept.get("ozzie.also-watched.v1") ?? "{}") as { services?: { serviceTypeId: string }[] }).services?.some(s => s.serviceTypeId === "1700")).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: full });
  }, 120_000);

  it("watching a service again whose Stop watching is still owed keeps its note at once, so nothing of it is deleted", async () => {
    const app = await oneService();
    // Youth Night's stop is owed (its retry hasn't come round yet).
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["93999990"] }] });
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // Watched again: kept, with its plans, whatever list this church has later.
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["93999990"], kept: true }] });
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
  }, 120_000);

  it("a Stop watching whose shorter list this device didn't keep deletes nothing and keeps the service", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // Writes of the watched list are lost from here on (the rest are kept).
    const set = storage.setItem;
    storage.setItem = (k: string, v: string) => { if (k !== "ozzie.also-watched.v1") set(k, v); };
    try {
      native.calls = [];
      await press(app, "Stop watching");
      await press(app, "Yes, stop watching it");
      await app.settle();
    } finally { storage.setItem = set; }
    expect(dom.seen()).toContain("couldn't remove that service's saved checks");
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings" || c === "delete_sunday_plan_recordings")).toBe(false);
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(true);
    expect((JSON.parse(kept.get("ozzie.also-watched.v1") ?? "{}") as { services?: { serviceTypeId: string }[] }).services?.some(s => s.serviceTypeId === "1700")).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"], kept: true }] });
  }, 120_000);

  it("a refused Stop watching keeps its note only for a service the stored list holds: one watched on screen only stays owed", async () => {
    const app = await oneService();
    await go(app, "Services");
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["93999990"] }] });
    // Writes of the watched list are lost: Youth Night is watched on screen only.
    const set = storage.setItem;
    storage.setItem = (k: string, v: string) => { if (k !== "ozzie.also-watched.v1") set(k, v); };
    const get = storage.getItem;
    try {
      native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
      await press(app, "Watch another service");
      await waitFor(app, "Watch Youth Night");
      await press(app, "Watch Youth Night");
      await youthRead(app);
      // Stop watching: its note is written, then can't be read back (the read after the write fails once).
      let reads = 0;
      storage.getItem = (k: string) => { if (k === "ozzie.stop-owed.v1" && ++reads === 2) throw new Error("busy"); return get(k); };
      native.calls = [];
      await press(app, "Stop watching");
      await press(app, "Yes, stop watching it");
      await app.settle();
    } finally { storage.setItem = set; storage.getItem = get; }
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    expect(dom.seen()).toContain("still watched");
    // Not kept: after a restart the list doesn't hold it, so its stop is finished then.
    expect((owedNow()[ORG] as { kept?: boolean }[]).some(o => o.kept)).toBe(false);
  }, 120_000);

  it("a refused Stop watching of a service the stored list holds keeps its note (nothing of it goes later)", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const get = storage.getItem;
    try {
      let reads = 0;
      storage.getItem = (k: string) => { if (k === "ozzie.stop-owed.v1" && ++reads === 2) throw new Error("busy"); return get(k); };
      native.calls = [];
      await press(app, "Stop watching");
      await press(app, "Yes, stop watching it");
      await app.settle();
    } finally { storage.getItem = get; }
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    expect(dom.seen()).toContain("still watched");
    expect((owedNow()[ORG] as { kept?: boolean }[]).every(o => o.kept)).toBe(true);
  }, 120_000);

  it("a refused Stop watching whose stored list can't be read just then keeps its note a moment later", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const get = storage.getItem;
    let listBlocked = false;
    try {
      let reads = 0;
      // The note can't be read back after its write, and from then the stored list can't be read either, for a while.
      storage.getItem = (k: string) => {
        if (k === "ozzie.stop-owed.v1" && ++reads === 2) { listBlocked = true; throw new Error("busy"); }
        if (k === "ozzie.also-watched.v1" && listBlocked) throw new Error("busy");
        return get(k);
      };
      native.calls = [];
      await press(app, "Stop watching");
      await press(app, "Yes, stop watching it");
      await app.settle();
      expect((owedNow()[ORG] as { kept?: boolean }[]).some(o => o.kept)).toBe(false);
    } finally { storage.getItem = get; }
    // Readable again: kept a moment later.
    await app.act(async () => { vi.advanceTimersByTime(2_500); await tick(); });
    await app.settle();
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    expect((owedNow()[ORG] as { kept?: boolean }[]).every(o => o.kept)).toBe(true);
  }, 120_000);

  it("a service watched again whose list this device didn't keep still counts as watched: its owed retry deletes nothing and it stays owed", async () => {
    const app = await oneService();
    await go(app, "Services");
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["93999990"] }] });
    // Writes of the watched list are lost from here on: Youth Night is watched on screen only.
    const set = storage.setItem;
    storage.setItem = (k: string, v: string) => { if (k !== "ozzie.also-watched.v1") set(k, v); };
    try {
      native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
      await press(app, "Watch another service");
      await waitFor(app, "Watch Youth Night");
      await press(app, "Watch Youth Night");
      await youthRead(app);
      expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(true);
      native.calls = [];
      // Its half-hourly retry.
      await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
      await app.settle();
    } finally { storage.setItem = set; }
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(true);
    // Not kept (after a restart the list doesn't hold it, so its stop is finished then), not even by its own read.
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["93999990"] }] });
  }, 120_000);

  it("a service chosen in Settings while its delete waits for a check is left alone: nothing goes, its note stays until a read keeps it", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    // Native holds a word from a later clock (a page before this one, the clock stepped back since): the page goes past it.
    native.watching.set(ORG, { seq: Number.MAX_SAFE_INTEGER - 1000, ids: [] });
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    kept.set(decisionsStorageKey("live", ORG, "94000001"), "[]");
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    native.calls = [];
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    // Its delete waits (a check under way); meanwhile Settings is changed to Youth Night.
    await go(app, "Settings");
    await app.settle();
    const select = nodes().find(n => n.tagName === "SELECT")!;
    await app.act(async () => { reactProps(select).onChange({ target: { value: "1700" } }); await tick(); });
    await app.settle();
    const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes("December 2"))!;
    const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
    await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
    await app.settle();
    expect((JSON.parse(kept.get("ozzie.settings.v1") ?? "{}") as { serviceTypeId?: string }).serviceTypeId).toBe("1700");
    answer();
    await app.settle();
    // Native was told before its delete got the turn: nothing of it deleted or forgotten, no refusal; its note owed
    // until a read of it comes back.
    expect(native.calls.filter(([c]) => c === "delete_sunday_service_recordings")).toHaveLength(1);
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(true);
    expect(kept.has(decisionsStorageKey("live", ORG, "94000001"))).toBe(true);
    expect(dom.seen()).not.toContain("couldn't remove that service's saved checks");
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"] }] });
    await go(app, "Services");
    await press(app, "Check Planning Center now");
    await app.settle();
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"], kept: true }] });
  }, 120_000);

  it("a service still owed a Stop watching that Settings then reads is kept, not finished later", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    // Owed (Ozzie quit while it waited, say), then chosen in Settings before its retry.
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
    await go(app, "Settings");
    await app.settle();
    const select = nodes().find(n => n.tagName === "SELECT")!;
    await app.act(async () => { reactProps(select).onChange({ target: { value: "1700" } }); await tick(); });
    await app.settle();
    const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes("December 2"))!;
    const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
    await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
    await app.settle();
    // Not kept yet: a number typed by hand passes through the old plan on its way (it looks chosen), so only a read of it
    // that comes back while Settings still watches it keeps its note.
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
    await go(app, "Services");
    const before = checked().length;
    await press(app, "Check Planning Center now");
    await app.settle();
    expect(checked().slice(before)).toEqual(["94000002"]);
    // Its read came back: kept, with its plans, for its next Stop watching.
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"], kept: true }] });
  }, 120_000);

  it("a check of a service that is no longer Settings' own by the time it comes back keeps no owed note", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
    await choose("1700", "December 2");
    // Its check under way; Settings moves back to Sunday Morning before it answers.
    let answer = () => {};
    native.checkHold = new Promise<void>(r => { answer = r; });
    await go(app, "Services");
    const before = checked().length;
    await press(app, "Check Planning Center now");
    expect(checked().slice(before)).toEqual(["94000002"]);
    await choose("1500", "November 22");
    expect((JSON.parse(kept.get("ozzie.settings.v1") ?? "{}") as { serviceTypeId?: string }).serviceTypeId).toBe("1500");
    answer();
    await app.settle();
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
  }, 120_000);

  it("a service half-typed into Settings while its delete waits isn't watched: its stop finishes as asked", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    kept.set(decisionsStorageKey("live", ORG, "94000001"), "[]");
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    // Settings: Youth Night's service type number typed, its plan cleared (Ozzie's own pick finds nothing to fill in).
    native.pick = null;
    await go(app, "Settings");
    await app.settle();
    for (const [end, value] of [["-st", "1700"], ["-plan", ""]] as const) {
      const field = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith(end))!;
      await app.act(async () => { reactProps(field).onChange({ target: { value } }); await tick(); });
      await app.settle();
    }
    answer();
    await app.settle();
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(false);
    expect(kept.has(decisionsStorageKey("live", ORG, "94000001"))).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("a service half-typed into Settings while its refused delete waits isn't put back or kept: its next try finishes it", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    native.serviceDeletePartly = [];
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    // Settings: Youth Night's service type number typed, its plan cleared (Ozzie's own pick finds nothing to fill in).
    native.pick = null;
    await go(app, "Settings");
    await app.settle();
    for (const [end, value] of [["-st", "1700"], ["-plan", ""]] as const) {
      const field = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith(end))!;
      await app.act(async () => { reactProps(field).onChange({ target: { value } }); await tick(); });
      await app.settle();
    }
    answer();
    await app.settle();
    expect(dom.seen()).not.toContain("couldn't remove that service's saved checks");
    expect((JSON.parse(kept.get("ozzie.also-watched.v1") ?? "{}") as { services?: { serviceTypeId: string }[] }).services?.some(s => s.serviceTypeId === "1700") ?? false).toBe(false);
    // Owed, not kept: tried again at once (the refusal was a passing one) and finished.
    expect(native.calls.filter(([c]) => c === "delete_sunday_service_recordings").length).toBeGreaterThanOrEqual(2);
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("another church coming in while a Stop watching lists its plans: native isn't told for a church off screen, nothing goes", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let answer = () => {};
    native.serviceListHold = new Promise<void>(r => { answer = r; });
    native.calls = [];
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await go(app, "Settings");
    await app.settle();
    const orgField = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-org"))!;
    await app.act(async () => { reactProps(orgField).onChange({ target: { value: "2002" } }); await tick(); });
    await signedInTo2002(app);
    await app.settle();
    const switched = native.calls.length;
    answer();
    await app.settle();
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    expect(native.calls.slice(switched).some(([c, a]) => c === "sunday_watching" && a.organization === ORG)).toBe(false);
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(true);
    expect(owedNow()[ORG]).toEqual([{ serviceTypeId: "1700", plans: ["94000001"] }]);
  }, 120_000);

  it("an owed retry reads each note afresh: one kept while another's delete waits is left alone", async () => {
    const app = await oneService();
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }, { serviceTypeId: "1800", plans: ["94000008"] }] });
    for (const [plan, type] of [["94000009", "1700"], ["94000008", "1800"]] as const) native.recordings.unshift({ organization: ORG, plan_id: plan, completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-${plan}-1.json`, service_type_id: type });
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    native.calls = [];
    await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
    await app.settle();
    expect(native.calls.filter(([c]) => c === "delete_sunday_service_recordings")).toHaveLength(1);
    // Meanwhile the second is kept (its service read as Settings' own, say).
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }, { serviceTypeId: "1800", plans: ["94000008"], kept: true }] });
    answer();
    await app.settle();
    expect(native.recordings.some(r => r.plan_id === "94000009")).toBe(false);
    expect(native.recordings.some(r => r.plan_id === "94000008")).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1800", plans: ["94000008"], kept: true }] });
  }, 120_000);

  it("a plan the list on screen reads is never forgotten, even when its write was lost and another service's check names it", async () => {
    const app = await oneService();
    await go(app, "Services");
    const set = storage.setItem;
    storage.setItem = (k: string, v: string) => { if (k !== "ozzie.also-watched.v1") set(k, v); };
    try {
      native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
      await press(app, "Watch another service");
      await waitFor(app, "Watch Youth Night");
      await press(app, "Watch Youth Night");
      await youthRead(app);
      // Owed: a third service, whose one saved check says it was of that service but names Youth Night's plan.
      setOwed({ [ORG]: [{ serviceTypeId: "1800", plans: [] }] });
      native.recordings.unshift({ organization: ORG, plan_id: "94000001", completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-94000001-1.json`, service_type_id: "1800" });
      kept.set(decisionsStorageKey("live", ORG, "94000001"), "[]");
      await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
      await app.settle();
    } finally { storage.setItem = set; }
    // That check went (it says it was the stopped service's); Youth Night's own stays, and so do its plan's decisions.
    expect(native.recordings.some(r => r.service_type_id === "1800")).toBe(false);
    expect(native.recordings.some(r => r.plan_id === "94000001" && r.service_type_id === "1700")).toBe(true);
    expect(kept.has(decisionsStorageKey("live", ORG, "94000001"))).toBe(true);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("a church coming in is told and finished with its own list, never the last church's for a moment", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // The other church stopped watching a service of the same number and still owes it.
    setOwed({ "2002": [{ serviceTypeId: "1700", plans: ["95000001"] }] });
    native.recordings.unshift({ organization: "2002", plan_id: "95000001", completed_at: new Date().toISOString(), path_id: "sunday-2002-95000001-1.json", service_type_id: "1700" });
    await go(app, "Settings");
    await app.settle();
    const orgField = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-org"))!;
    await app.act(async () => { reactProps(orgField).onChange({ target: { value: "2002" } }); await tick(); });
    await signedInTo2002(app);
    await app.settle();
    // Its owed stop finished at once: this church's Youth Night was never counted as that church's.
    expect(native.recordings.some(r => r.organization === "2002")).toBe(false);
    expect(owedNow()["2002"]).toBeUndefined();
    expect(native.recordings.some(r => r.organization === ORG && r.plan_id === "94000001")).toBe(true);
  }, 120_000);

  it("a service chosen in Settings while its delete waits, but whose Settings this device didn't keep, keeps no note", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    // Writes of Settings are lost from here on.
    const set = storage.setItem;
    storage.setItem = (k: string, v: string) => { if (k !== "ozzie.settings.v1") set(k, v); };
    try {
      await choose("1700", "December 2");
      answer();
      await app.settle();
    } finally { storage.setItem = set; }
    // Watched now (nothing of it goes), but owed, not kept: after a restart Settings is Sunday Morning again.
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"] }] });
  }, 120_000);

  it("a service made Settings' own while its check reads keeps its saved checks", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const before = native.recordings.filter(r => r.plan_id === "94000001").length;
    expect(before).toBeGreaterThan(0);
    let answer = () => {};
    native.checkHoldFor = { plan: "94000001", hold: new Promise<void>(r => { answer = r; }) };
    await press(app, "Check Planning Center now");
    await app.settle();
    // Youth Night's check is under way; it is made the first service, on its next plan.
    await choose("1700", "December 2");
    answer();
    await app.settle();
    expect(native.recordings.filter(r => r.plan_id === "94000001").length).toBeGreaterThan(before);
  }, 120_000);
  // (Its twin, the saved checks deleted while it reads: proactive.test.ts, "one made Settings' own while it was read".)

  it("a word native held from before this page is sent again only while its church is on screen", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    native.watching.set(ORG, { seq: Number.MAX_SAFE_INTEGER - 1000, ids: [] });
    let answer = () => {};
    native.watchingHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await go(app, "Settings");
    await app.settle();
    const orgField = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-org"))!;
    await app.act(async () => { reactProps(orgField).onChange({ target: { value: "2002" } }); await tick(); });
    await signedInTo2002(app);
    await app.settle();
    const switched = native.calls.length;
    answer();
    await app.settle();
    expect(native.calls.slice(switched).some(([c, a]) => c === "sunday_watching" && a.organization === ORG)).toBe(false);
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    expect(owedNow()[ORG]).toEqual([{ serviceTypeId: "1700", plans: ["94000001"] }]);
  }, 120_000);

  it("Settings moved away from an owed service, but not kept on this device: still watched, its retry deletes nothing", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await choose("1700", "December 2");
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
    native.recordings.unshift({ organization: ORG, plan_id: "94000009", completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-94000009-1.json`, service_type_id: "1700" });
    const set = storage.setItem;
    storage.setItem = (k: string, v: string) => { if (k !== "ozzie.settings.v1") set(k, v); };
    try {
      await choose("1500", "November 22");
      await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
      await app.settle();
    } finally { storage.setItem = set; }
    // The next start watches Youth Night again (Settings as kept): nothing of it went, and it stays owed.
    expect(native.recordings.some(r => r.plan_id === "94000009")).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
  }, 120_000);

  it("a stopped service's copy that comes back while its stop is still owed is deleted by its service, never another service's check of that plan", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // A saved check of Sunday Morning whose plan id was typed to be Youth Night's.
    native.recordings.unshift({ organization: ORG, plan_id: "94000001", completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-94000001-7.json`, service_type_id: "1500" });
    let answer = () => {};
    native.checkHoldFor = { plan: "94000001", hold: new Promise<void>(r => { answer = r; }) };
    await press(app, "Check Planning Center now");
    await app.settle();
    // Its delete waits (as native's waits for the turn that read holds); the read comes back first, its copy saved.
    let release = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { release = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    answer();
    await app.settle();
    release();
    await app.settle();
    // All of Youth Night's went, by its service; Sunday Morning's check of that plan id stays, and nothing went by plan.
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(false);
    expect(native.recordings.some(r => r.plan_id === "94000001" && r.service_type_id === "1500")).toBe(true);
    expect(native.calls.some(([c]) => c === "delete_sunday_plan_recordings")).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("a service whose number is typed into Settings while its check reads keeps its saved checks", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const before = native.recordings.filter(r => r.plan_id === "94000001").length;
    let answer = () => {};
    native.checkHoldFor = { plan: "94000001", hold: new Promise<void>(r => { answer = r; }) };
    await press(app, "Check Planning Center now");
    await app.settle();
    native.pick = null;
    await go(app, "Settings");
    await app.settle();
    for (const [end, value] of [["-st", "1700"], ["-plan", ""]] as const) {
      const field = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith(end))!;
      await app.act(async () => { reactProps(field).onChange({ target: { value } }); await tick(); });
      await app.settle();
    }
    answer();
    await app.settle();
    expect(native.recordings.filter(r => r.plan_id === "94000001").length).toBeGreaterThanOrEqual(before);
    expect(native.calls.some(([c, a]) => c === "delete_sunday_service_recordings" && a.serviceTypeId === "1700")).toBe(false);
  }, 120_000);

  it("a word held from before this page for one church never counts as taken for another church", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    await app.settle();
    // From a page before this one (the clock stepped back since): both churches' words are later than anything sent now,
    // the first church's the later of the two.
    native.watching.set(ORG, { seq: Number.MAX_SAFE_INTEGER - 1000, ids: [] });
    native.watching.set("2002", { seq: Number.MAX_SAFE_INTEGER - 2000, ids: [] });
    let answer = () => {};
    native.watchingHold = new Promise<void>(r => { answer = r; });
    await go(app, "Settings");
    await app.settle();
    // A word for this church in flight, then another church comes in and its word goes too.
    const st = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-st"))!;
    await app.act(async () => { reactProps(st).onChange({ target: { value: "1700" } }); await tick(); });
    const orgField = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-org"))!;
    await app.act(async () => { reactProps(orgField).onChange({ target: { value: "2002" } }); await tick(); });
    await signedInTo2002(app);
    answer();
    await app.settle();
    // The other church's word was taken in the end (sent again past what native held for it).
    expect(native.watching.get("2002")!.seq).toBeGreaterThan(Number.MAX_SAFE_INTEGER - 2000);
  }, 120_000);

  it("a service whose number is typed into Settings and back while its check reads keeps all its saved checks", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const before = native.recordings.filter(r => r.service_type_id === "1700").length;
    let answer = () => {};
    native.checkHoldFor = { plan: "94000001", hold: new Promise<void>(r => { answer = r; }) };
    await press(app, "Check Planning Center now");
    await app.settle();
    native.pick = null;
    await go(app, "Settings");
    await app.settle();
    const st = () => nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-st"))!;
    for (const value of ["1700", "1500"]) {
      await app.act(async () => { reactProps(st()).onChange({ target: { value } }); await tick(); });
      await app.settle();
    }
    answer();
    await app.settle();
    await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
    await app.settle();
    // Nobody pressed Stop watching: nothing of it goes.
    expect(native.recordings.filter(r => r.service_type_id === "1700").length).toBeGreaterThanOrEqual(before);
    expect(native.calls.some(([c, a]) => c === "delete_sunday_service_recordings" && a.serviceTypeId === "1700")).toBe(false);
    expect(native.calls.some(([c]) => c === "delete_sunday_plan_recordings")).toBe(false);
  }, 120_000);

  it("a stopped service's plan that Settings as kept still watches keeps its decisions", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await choose("1700", "December 2");
    // A saved check of another service, its plan id typed to be the one Settings as kept watches, owed a Stop watching.
    setOwed({ [ORG]: [{ serviceTypeId: "1800", plans: ["94000002"] }] });
    native.recordings.unshift({ organization: ORG, plan_id: "94000002", completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-94000002-3.json`, service_type_id: "1800" });
    kept.set(decisionsStorageKey("live", ORG, "94000002"), "[]");
    const set = storage.setItem;
    storage.setItem = (k: string, v: string) => { if (k !== "ozzie.settings.v1") set(k, v); };
    try {
      await choose("1500", "November 22");
      await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
      await app.settle();
    } finally { storage.setItem = set; }
    // Its saved checks went; the decisions of the plan the next start watches again stay.
    expect(native.recordings.some(r => r.service_type_id === "1800")).toBe(false);
    expect(kept.has(decisionsStorageKey("live", ORG, "94000002"))).toBe(true);
  }, 120_000);

  it("a read of the owed notes that fails just after one is written never lets a Stop watching delete what it would forget too little of", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // A plan an earlier Stop watching of it noted (its files went then; its decisions not yet forgotten): only the note
    // remembers it.
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["93999990"], kept: true }] });
    kept.set(decisionsStorageKey("live", ORG, "93999990"), "[]");
    let release = () => {};
    native.serviceListHold = new Promise<void>(r => { release = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    // Once the listing answers: the note's own two reads work, the next one fails, then they work again.
    const get = storage.getItem;
    let left = 3;
    storage.getItem = (k: string) => { if (k === "ozzie.stop-owed.v1" && left > 0 && --left === 0) throw new Error("busy"); return get(k); };
    try { release(); await app.settle(); } finally { storage.getItem = get; }
    // Never finished (its note gone) with that plan's decisions still kept.
    expect(!(ORG in owedNow()) && kept.has(decisionsStorageKey("live", ORG, "93999990"))).toBe(false);
  }, 120_000);

  it("a read of the owed notes that fails just after an owed retry writes its note never lets it delete what it would forget too little of", async () => {
    const app = await oneService();
    // Its files of one plan went at an earlier try (only the note remembers it); one of another plan is left.
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["93999990"] }] });
    native.recordings.push({ organization: ORG, plan_id: "93999991", completed_at: "2026-08-01T12:00:00Z", path_id: `sunday-${ORG}-93999991-1785585600000.json`, service_type_id: "1700" });
    kept.set(decisionsStorageKey("live", ORG, "93999990"), "[]");
    let release = () => {};
    native.serviceListHold = new Promise<void>(r => { release = r; });
    await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
    await app.settle();
    expect(native.calls.some(([c]) => c === "sunday_service_recording_plans")).toBe(true);
    // Once the listing answers: its own check of the note and the note's two reads work, the next one fails.
    const get = storage.getItem;
    let left = 4;
    storage.getItem = (k: string) => { if (k === "ozzie.stop-owed.v1" && left > 0 && --left === 0) throw new Error("busy"); return get(k); };
    try { release(); await app.settle(); } finally { storage.getItem = get; }
    expect(!(ORG in owedNow()) && kept.has(decisionsStorageKey("live", ORG, "93999990"))).toBe(false);
  }, 120_000);

  it("a service's number typed into Settings over the old plan during an owed retry isn't kept: once Settings moves on, its stop finishes", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
    native.recordings.unshift({ organization: ORG, plan_id: "94000009", completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-94000009-1.json`, service_type_id: "1700" });
    // No read of it comes back meanwhile (let go at the end).
    let unhold = () => {};
    native.checkHold = new Promise<void>(r => { unhold = r; });
    try {
      native.pick = null;
      await go(app, "Settings");
      await app.settle();
      const st = () => nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-st"))!;
      await app.act(async () => { reactProps(st()).onChange({ target: { value: "1700" } }); await tick(); });
      await app.settle();
      // Its retry while Settings (as kept) names it with the old plan: left alone, not kept.
      await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
      await app.settle();
      expect(native.recordings.some(r => r.plan_id === "94000009")).toBe(true);
      expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
      // Typed on to another service: the next retry finishes it.
      await app.act(async () => { reactProps(st()).onChange({ target: { value: "1500" } }); await tick(); });
      await app.settle();
      await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
      await app.settle();
      expect(native.recordings.some(r => r.plan_id === "94000009")).toBe(false);
      expect(owedNow()).toEqual({});
    } finally { unhold(); await app.settle(); }
  }, 120_000);

  it("a stopped service chosen in Settings and read while its stop lists its files stays kept: nothing goes, then or later", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let release = () => {};
    native.serviceListHold = new Promise<void>(r => { release = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    // While its files are listed: chosen in Settings, and a read of it comes back (its note kept).
    await choose("1700", "December 2");
    await go(app, "Services");
    await press(app, "Check Planning Center now");
    await app.settle();
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"], kept: true }] });
    release();
    await app.settle();
    expect((owedNow()[ORG] as { kept?: boolean }[])[0]?.kept).toBe(true);
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    // Settings moves on; the retries leave it be (kept for its next Stop watching).
    await choose("1500", "November 22");
    await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
    await app.settle();
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(true);
  }, 120_000);

  it("a stopped service read while its stop lists its files, Settings moved on before the listing ends, stays stopped and kept, not put back", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let release = () => {};
    native.serviceListHold = new Promise<void>(r => { release = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    // While its files are listed: chosen in Settings, and a read of it comes back (its note kept).
    await choose("1700", "December 2");
    await go(app, "Services");
    await press(app, "Check Planning Center now");
    await app.settle();
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"], kept: true }] });
    await choose("1500", "November 22");
    release();
    await app.settle();
    // Not put back on the list (it was stopped as asked), no refusal; kept, nothing deleted.
    expect((JSON.parse(kept.get("ozzie.also-watched.v1") ?? "{}") as { services?: { serviceTypeId: string }[] }).services?.some(x => x.serviceTypeId === "1700") ?? false).toBe(false);
    expect(dom.seen()).not.toContain("couldn't remove that service's saved checks");
    expect((owedNow()[ORG] as { kept?: boolean }[])[0]?.kept).toBe(true);
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(true);
  }, 120_000);

  it("a stop whose list couldn't be read to take the service off, nor to put it back, stays owed and finishes once it reads", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    await press(app, "Stop watching");
    // The list's next two reads fail (taking it off, then putting it back), then work again.
    const get = storage.getItem;
    let failing = 2;
    storage.getItem = (k: string) => { if (k === "ozzie.also-watched.v1" && failing > 0) { failing--; throw new Error("busy"); } return get(k); };
    try { await press(app, "Yes, stop watching it"); await app.settle(); } finally { storage.getItem = get; }
    expect(failing).toBe(0);
    // Taken off the list kept here again once the list reads (the page shows it stopped), not kept: the try right after
    // it finishes it.
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("a stop whose forget couldn't read what a closed run left for Keep services covered stays owed until it is gone", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const WAITING = "ozzie.proactive.waiting.v1";
    storage.setItem(WAITING, JSON.stringify({ version: 1, entries: [{ at: "2026-11-21T12:00:00.000Z", plan_id: YOUTH_NIGHT.next.id, changes: [], told: false }] }));
    await press(app, "Stop watching");
    // The forget's read of it fails once (it looks empty then), later reads work.
    const get = storage.getItem;
    let failing = 1;
    storage.getItem = (k: string) => { if (k === WAITING && failing > 0) { failing--; throw new Error("busy"); } return get(k); };
    try { await press(app, "Yes, stop watching it"); await app.settle(); } finally { storage.getItem = get; }
    expect(failing).toBe(0);
    // Its note dropped only once nothing of that plan is left there (the try right after forgets it).
    const left = (JSON.parse(storage.getItem(WAITING) ?? '{"entries":[]}') as { entries: { plan_id: string }[] }).entries;
    const owed = owedNow();
    expect(left.some(e => e.plan_id === YOUTH_NIGHT.next.id) && !Object.keys(owed).length).toBe(false);
  }, 120_000);

  it("a stop whose forget couldn't write What changed stays owed until nothing of that plan is left in it (Mac)", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const HISTORY = "ozzie.proactive.history.v1";
    expect(storage.getItem(HISTORY) ?? "").toContain(YOUTH_NIGHT.next.id);
    await press(app, "Stop watching");
    // The forget's write of What changed fails once (storage blocked just then), later ones work.
    const set = storage.setItem;
    let failing = 1;
    storage.setItem = (k: string, v: string) => { if (k === HISTORY && failing > 0) { failing--; throw new Error("busy"); } set(k, v); };
    try { await press(app, "Yes, stop watching it"); await app.settle(); } finally { storage.setItem = set; }
    expect(failing).toBe(0);
    const owed = owedNow();
    expect((storage.getItem(HISTORY) ?? "").includes(YOUTH_NIGHT.next.id) && !Object.keys(owed).length).toBe(false);
  }, 120_000);

  it("Settings as kept that can't be read just then tells native nothing, and nothing is deleted", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await choose("1700", "December 2");
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
    native.recordings.unshift({ organization: ORG, plan_id: "94000009", completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-94000009-1.json`, service_type_id: "1700" });
    // Settings moves away but isn't kept (the next start watches Youth Night again), and can't be read at the retry.
    const set = storage.setItem;
    storage.setItem = (k: string, v: string) => { if (k !== "ozzie.settings.v1") set(k, v); };
    await choose("1500", "November 22");
    const get = storage.getItem;
    storage.getItem = (k: string) => { if (k === "ozzie.settings.v1") throw new Error("busy"); return get(k); };
    try {
      await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
      await app.settle();
    } finally { storage.getItem = get; storage.setItem = set; }
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    expect(native.recordings.some(r => r.plan_id === "94000009")).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
  }, 120_000);

  it("a stopped service chosen in Settings while its delete waits and Settings can't be read is still named to native: nothing of it goes", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    const get = storage.getItem;
    storage.getItem = (k: string) => { if (k === "ozzie.settings.v1") throw new Error("busy"); return get(k); };
    try {
      await choose("1700", "December 2");
      expect(native.watching.get(ORG)?.ids).toContain("1700");
      answer();
      await app.settle();
    } finally { storage.getItem = get; }
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(true);
  }, 120_000);

  it("a stop owed at the next start, its service still on the list kept here, isn't finished while that list can't be read", async () => {
    const first = await oneService();
    await go(first, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(first, "Watch another service");
    await waitFor(first, "Watch Youth Night");
    await press(first, "Watch Youth Night");
    await youthRead(first);
    await unmount?.(); unmount = null;
    // Ozzie quit after its note, before the list let go of it.
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"] }] });
    const get = storage.getItem;
    storage.getItem = (k: string) => { if (k === "ozzie.also-watched.v1") throw new Error("busy"); return get(k); };
    try {
      native.calls = [];
      const again = await launch();
      await again.settle();
      await again.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
      await again.settle();
    } finally { storage.getItem = get; }
    expect(native.calls.some(([c]) => c === "delete_sunday_service_recordings")).toBe(false);
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"] }] });
  }, 120_000);

  it("a stop whose delete went while the list kept here became unreadable forgets nothing then, and finishes later", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const decisions = decisionsStorageKey("live", ORG, "94000001");
    kept.set(decisions, "[]");
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    const get = storage.getItem;
    storage.getItem = (k: string) => { if (k === "ozzie.also-watched.v1") throw new Error("busy"); return get(k); };
    try { answer(); await app.settle(); } finally { storage.getItem = get; }
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(false);
    expect(kept.has(decisions)).toBe(true);
    expect(owedNow()[ORG]?.some(o => (o as { serviceTypeId: string }).serviceTypeId === "1700")).toBe(true);
    await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
    await app.settle();
    expect(kept.has(decisions)).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("storage blocked while a stop's delete waits: the word to native names the service being stopped, and nothing of it goes then", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    const block = (on: boolean) => {
      for (const g of [globalThis, globalThis.window as object]) {
        Object.defineProperty(g, "localStorage", on ? { get() { throw new Error("blocked"); }, configurable: true } : { value: storage, configurable: true, writable: true });
      }
    };
    block(true);
    try {
      await choose("1700", "December 2");
      await choose("1500", "November 22");
      expect(native.watching.get(ORG)?.ids).toContain("1700");
      answer();
      await app.settle();
      expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(true);
    } finally { block(false); }
    await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
    await app.settle();
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("a stop whose decisions couldn't all be removed stays owed, and forgets them at its next try", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const decisions = decisionsStorageKey("live", ORG, "94000001");
    kept.set(decisions, "[]");
    const remove = storage.removeItem;
    storage.removeItem = (k: string) => { if (k === decisions) throw new Error("busy"); remove(k); };
    try {
      await press(app, "Stop watching");
      await press(app, "Yes, stop watching it");
      await app.settle();
    } finally { storage.removeItem = remove; }
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(false);
    expect(kept.has(decisions)).toBe(true);
    expect(owedNow()[ORG]?.some(o => (o as { serviceTypeId: string }).serviceTypeId === "1700")).toBe(true);
    await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
    await app.settle();
    expect(kept.has(decisions)).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("an owed stop noted with more plans than native takes at once names them all, 128 at a time", async () => {
    const first = await oneService();
    await first.settle();
    await unmount?.(); unmount = null;
    const plans = Array.from({ length: 200 }, (_, i) => String(95000199 - i));
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans }] });
    // The oldest plan's file whose start isn't a saved check's: found only by its plan named.
    native.recordings.push({ organization: ORG, plan_id: "95000000", completed_at: "2026-01-01T12:00:00Z", path_id: `sunday-${ORG}-95000000-1.json` });
    native.calls = [];
    const again = await launch();
    await again.settle();
    const deletes = native.calls.filter(([c]) => c === "delete_sunday_service_recordings").map(([, a]) => (a as { planIds: string[] }).planIds);
    expect(deletes.map(d => d.length)).toEqual([128, 72]);
    expect(native.recordings.some(r => r.plan_id === "95000000")).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("an owed stop's later batch isn't sent once another church comes in meanwhile; it stays owed", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const first = await oneService();
    await first.settle();
    await unmount?.(); unmount = null;
    const plans = Array.from({ length: 200 }, (_, i) => String(95000199 - i));
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans }] });
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    native.calls = [];
    const app = await launch();
    await app.settle();
    // The first batch waits; another church comes in meanwhile.
    await go(app, "Settings");
    await app.settle();
    const orgField = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-org"))!;
    await app.act(async () => { reactProps(orgField).onChange({ target: { value: "2002" } }); await tick(); });
    await signedInTo2002(app);
    await app.settle();
    answer();
    await app.settle();
    expect(native.calls.filter(([c, x]) => c === "delete_sunday_service_recordings" && x.organization === ORG)).toHaveLength(1);
    expect(owedNow()[ORG]?.some(o => (o as { serviceTypeId: string }).serviceTypeId === "1700")).toBe(true);
  }, 120_000);

  it("a Stop watching refused after its first batch went stays stopped and owed (what went noted), and finishes later", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // Saved checks of 199 older plans of it: more than one call names.
    for (let i = 0; i < 199; i++) native.recordings.push({ organization: ORG, plan_id: String(93000000 + i), completed_at: "2026-01-01T12:00:00Z", path_id: `sunday-${ORG}-${93000000 + i}-1.json`, service_type_id: "1700" });
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    // While the first batch waits: a copy saved since its plans were listed, and the next call refused (and the retry's
    // straight after it).
    native.recordings.push({ organization: ORG, plan_id: "96000000", completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-96000000-1.json`, service_type_id: "1700" });
    native.serviceDeleteFails = 2;
    answer();
    await app.settle();
    expect(native.serviceDeleteFails).toBe(0);
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(false);
    expect(dom.seen()).not.toContain("couldn't remove that service's saved checks");
    expect((JSON.parse(kept.get("ozzie.also-watched.v1") ?? "{}") as { services?: { serviceTypeId: string }[] }).services?.some(x => x.serviceTypeId === "1700") ?? false).toBe(false);
    const note = (owedNow()[ORG] as { serviceTypeId: string; plans: string[]; kept?: boolean }[]).find(o => o.serviceTypeId === "1700");
    expect(note?.kept).toBeUndefined();
    expect(note?.plans).toContain("96000000");
    await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
    await app.settle();
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("a Stop watching left early after its delete went still notes what went (a copy saved after its plans were listed)", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    // While its delete waits: a copy saved since, and another church comes in.
    native.recordings.push({ organization: ORG, plan_id: "96000000", completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-96000000-1.json`, service_type_id: "1700" });
    await go(app, "Settings");
    await app.settle();
    const orgField = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-org"))!;
    await app.act(async () => { reactProps(orgField).onChange({ target: { value: "2002" } }); await tick(); });
    await signedInTo2002(app);
    await app.settle();
    answer();
    await app.settle();
    expect(native.recordings.some(r => r.plan_id === "96000000")).toBe(false);
    const note = (owedNow()[ORG] as { serviceTypeId: string; plans: string[] }[]).find(o => o.serviceTypeId === "1700");
    expect(note?.plans).toContain("96000000");
  }, 120_000);

  it("an owed stop's later batch naming a plan in use now isn't sent; the stop stays owed, and that plan's decisions stay", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const first = await oneService();
    await first.settle();
    await unmount?.(); unmount = null;
    const plans = Array.from({ length: 200 }, (_, i) => String(95000199 - i));
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans }] });
    const decisions = decisionsStorageKey("live", ORG, "95000050");
    kept.set(decisions, "[]");
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    native.calls = [];
    const app = await launch();
    await app.settle();
    // The first batch waits; Settings' plan is typed as one of the second batch's meanwhile.
    await go(app, "Settings");
    await app.settle();
    const planField = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-plan"))!;
    await app.act(async () => { reactProps(planField).onChange({ target: { value: "95000050" } }); await tick(); });
    await app.settle();
    answer();
    await app.settle();
    expect(native.calls.filter(([c]) => c === "delete_sunday_service_recordings")).toHaveLength(1);
    expect(kept.has(decisions)).toBe(true);
    expect(owedNow()[ORG]?.some(o => (o as { serviceTypeId: string }).serviceTypeId === "1700")).toBe(true);
  }, 120_000);

  it("a stop whose note a check kept while its delete waited: Settings moving on doesn't let native delete what it kept", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    // While its delete waits for its turn, Youth Night is made Settings' own and read: its note is kept.
    await choose("1700", "December 2");
    await go(app, "Services");
    await press(app, "Check Planning Center now");
    await app.settle();
    expect(owedNow()[ORG]).toEqual([expect.objectContaining({ serviceTypeId: "1700", kept: true })]);
    const saved = native.recordings.filter(r => r.service_type_id === "1700").length;
    expect(saved).toBeGreaterThan(0);
    // Then Settings moves back before the delete gets its turn.
    await choose("1500", "November 22");
    expect(native.watching.get(ORG)?.ids).toContain("1700");
    answer();
    await app.settle();
    expect(native.recordings.filter(r => r.service_type_id === "1700").length).toBe(saved);
  }, 120_000);

  it("a check of Settings' service under way when Settings moves off it keeps no copy (native is told it isn't watched)", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await choose("1700", "December 2");
    await go(app, "Services");
    let answer = () => {};
    native.checkHoldFor = { plan: "94000002", hold: new Promise<void>(r => { answer = r; }) };
    await press(app, "Check Planning Center now");
    await app.settle();
    const before = native.recordings.filter(r => r.service_type_id === "1700").length;
    // While Youth Night's check is under way, Settings moves back to Sunday Morning.
    await choose("1500", "November 22");
    expect(native.watching.get(ORG)?.ids).not.toContain("1700");
    answer();
    await app.settle();
    expect(native.recordings.filter(r => r.service_type_id === "1700").length).toBe(before);
  }, 120_000);

  it("a service half-chosen in Settings (no plan yet) isn't watched: its owed Stop watching still finishes", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
    native.recordings.unshift({ organization: ORG, plan_id: "94000009", completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-94000009-1.json`, service_type_id: "1700" });
    await go(app, "Settings");
    await app.settle();
    // The service type's number typed, the plan's cleared and not typed yet (Ozzie's own pick finds nothing to fill in).
    native.pick = null;
    for (const [end, value] of [["-st", "1700"], ["-plan", ""]] as const) {
      const field = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith(end))!;
      await app.act(async () => { reactProps(field).onChange({ target: { value } }); await tick(); });
      await app.settle();
    }
    const typed = JSON.parse(kept.get("ozzie.settings.v1") ?? "{}") as { serviceTypeId?: string; planId?: string };
    expect([typed.serviceTypeId, typed.planId]).toEqual(["1700", ""]);
    // Its half-hourly retry: not watched (Settings names no plan of it), so it finishes.
    await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
    await app.settle();
    expect(native.recordings.some(r => r.plan_id === "94000009")).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("another church coming in while its delete runs leaves it owed, nothing forgotten until that church is back", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    kept.set(decisionsStorageKey("live", ORG, "94000001"), "[]");
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await go(app, "Settings");
    await app.settle();
    const orgField = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-org"))!;
    await app.act(async () => { reactProps(orgField).onChange({ target: { value: "2002" } }); await tick(); });
    await signedInTo2002(app);
    await app.settle();
    answer();
    await app.settle();
    // Its saved checks went; its decisions wait, and it stays owed (not kept) for that church.
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(false);
    expect(kept.has(decisionsStorageKey("live", ORG, "94000001"))).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"] }] });
  }, 120_000);

  it("another church coming in while an owed retry's delete runs leaves it owed, nothing forgotten", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    setOwed({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
    native.recordings.unshift({ organization: ORG, plan_id: "94000009", completed_at: new Date().toISOString(), path_id: `sunday-${ORG}-94000009-1.json`, service_type_id: "1700" });
    kept.set(decisionsStorageKey("live", ORG, "94000009"), "[]");
    await go(app, "Settings");
    await app.settle();
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    native.calls = [];
    await app.act(async () => { vi.advanceTimersByTime(30 * 60_000); await tick(); });
    await app.settle();
    expect(native.calls.filter(([c]) => c === "delete_sunday_service_recordings")).toHaveLength(1);
    const orgField = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-org"))!;
    await app.act(async () => { reactProps(orgField).onChange({ target: { value: "2002" } }); await tick(); });
    await signedInTo2002(app);
    await app.settle();
    answer();
    await app.settle();
    expect(native.recordings.some(r => r.plan_id === "94000009")).toBe(false);
    expect(kept.has(decisionsStorageKey("live", ORG, "94000009"))).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000009"] }] });
  }, 120_000);

  it("a saved check whose ids disagree never brings a plan Settings reads into a Stop watching", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // A check that says it was of Youth Night but of Sunday Morning's plan, beside Sunday Morning's own check of it.
    native.recordings.push(
      { organization: ORG, plan_id: "92902197", completed_at: "2026-11-19T12:00:00Z", path_id: `sunday-${ORG}-92902197-1795608000001.json`, service_type_id: "1700" },
      { organization: ORG, plan_id: "92902197", completed_at: "2026-11-19T13:00:00Z", path_id: `sunday-${ORG}-92902197-1795611600000.json`, service_type_id: "1500" },
    );
    kept.set(decisionsStorageKey("live", ORG, "92902197"), "[]");
    native.calls = [];
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    const deleted = native.calls.filter(([c]) => c === "delete_sunday_service_recordings").map(([, a]) => (a as { planIds: string[] }).planIds);
    expect(deleted).toHaveLength(1);
    expect(deleted[0]).not.toContain("92902197");
    // Sunday Morning's own check and decisions stay; the one that says Youth Night went with Youth Night.
    expect(native.recordings.some(r => r.plan_id === "92902197" && r.service_type_id === "1500")).toBe(true);
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(false);
    expect(kept.has(decisionsStorageKey("live", ORG, "92902197"))).toBe(true);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("a refused stop whose put-back wrote the list but couldn't read it back is taken off the list again, as the page shows it", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const stored = () => (JSON.parse(kept.get("ozzie.also-watched.v1") ?? "{}") as { services?: { serviceTypeId: string }[] }).services ?? [];
    native.serviceDeletePartly = ["94000001"];
    await press(app, "Stop watching");
    // The put-back's write lands; the read after it fails.
    const get = storage.getItem, set = storage.setItem;
    let failing = 0;
    storage.setItem = (k: string, v: string) => { set(k, v); if (k === "ozzie.also-watched.v1" && v.includes('"1700"')) failing = 1; };
    storage.getItem = (k: string) => { if (k === "ozzie.also-watched.v1" && failing > 0) { failing--; throw new Error("busy"); } return get(k); };
    try { await press(app, "Yes, stop watching it"); await app.settle(); } finally { storage.getItem = get; storage.setItem = set; }
    // Stopped, as the page shows it: off the list kept here too, owed (not kept), and finished by the try after it.
    expect(stored().some(s => s.serviceTypeId === "1700")).toBe(false);
    expect(native.recordings.some(r => r.service_type_id === "1700")).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("a stop whose note can't be read while its delete waits stays named to native: Settings moving on doesn't release that delete", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      const select = nodes().find(n => n.tagName === "SELECT")!;
      await app.act(async () => { reactProps(select).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      const radio = all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!;
      await app.act(async () => { reactProps(radio).onChange({}); await tick(); });
      await app.settle();
    };
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    let answer = () => {};
    native.serviceDeleteHold = new Promise<void>(r => { answer = r; });
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    const saved = native.recordings.filter(r => r.service_type_id === "1700").length;
    expect(saved).toBeGreaterThan(0);
    // Its note can't be read while Settings moves to it and back.
    const get = storage.getItem;
    storage.getItem = (k: string) => { if (k === "ozzie.stop-owed.v1") throw new Error("busy"); return get(k); };
    try {
      await choose("1700", "December 2");
      await choose("1500", "November 22");
      expect(native.watching.get(ORG)?.ids).toContain("1700");
      answer();
      await app.settle();
    } finally { storage.getItem = get; }
    expect(native.recordings.filter(r => r.service_type_id === "1700").length).toBe(saved);
  }, 120_000);

  it("a Stop watching refused part way, or whose plans couldn't be listed, keeps the service and every plan it found", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const stored = () => (JSON.parse(kept.get("ozzie.also-watched.v1") ?? "{}") as { services?: { serviceTypeId: string; past: string[] }[] }).services ?? [];
    // An older plan of Youth Night's, not remembered: its file goes, then the delete fails.
    native.recordings.push({ organization: ORG, plan_id: "93999990", completed_at: "2026-08-01T12:00:00Z", path_id: `sunday-${ORG}-93999990-1785585600000.json`, service_type_id: "1700" });
    kept.set(decisionsStorageKey("live", ORG, "93999990"), "[]");
    native.serviceDeletePartly = ["93999990"];
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    expect(dom.seen()).toContain("couldn't remove that service's saved checks");
    // Still watched; its note is kept with the older plan whose file already went, and nothing is deleted for it.
    expect(stored().some(s => s.serviceTypeId === "1700")).toBe(true);
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001", "93999990"], kept: true }] });
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(true);
    // Its plans can't be listed: refused the same way, before anything is deleted.
    native.serviceListFails = 1;
    const deletes = () => native.calls.filter(([c]) => c === "delete_sunday_service_recordings").length;
    const before = deletes();
    // The question stays open after a refusal; asked again otherwise.
    const stopAgain = async () => {
      if (nodes().some(n => n.tagName === "BUTTON" && n.textContent === "Stop watching")) await press(app, "Stop watching");
      await press(app, "Yes, stop watching it");
      await app.settle();
    };
    await stopAgain();
    expect(dom.seen()).toContain("couldn't remove that service's saved checks");
    expect(deletes()).toBe(before);
    expect(stored().some(s => s.serviceTypeId === "1700")).toBe(true);
    // Then it works, and the older plan's decisions go with the rest.
    await stopAgain();
    expect(stored().some(s => s.serviceTypeId === "1700")).toBe(false);
    expect(native.calls.filter(([c]) => c === "delete_sunday_service_recordings").at(-1)?.[1]).toMatchObject({ serviceTypeId: "1700" });
    expect((native.calls.filter(([c]) => c === "delete_sunday_service_recordings").at(-1)?.[1] as { planIds: string[] }).planIds).toContain("93999990");
    expect(kept.has(decisionsStorageKey("live", ORG, "93999990"))).toBe(false);
    expect(owedNow()).toEqual({});
  }, 120_000);

  it("Stop watching that couldn't remove the saved checks keeps the service and says so, where the list now is", async () => {
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    native.serviceDeleteFails = 1;
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    // The only other service: its list moved while the delete ran, and the refusal shows where the list is now.
    expect(dom.seen()).toContain("Ozzie couldn't remove that service's saved checks from this Mac just now, so it is still watched. Try again in a moment.");
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(true);
    // Still watched, so nothing is owed: its note is kept for its next Stop watching.
    expect(owedNow()).toEqual({ [ORG]: [{ serviceTypeId: "1700", plans: ["94000001"], kept: true }] });
    expect(dom.button("Stop watching") ?? nodes().find(n => n.tagName === "BUTTON" && (n.textContent ?? "").startsWith("Stop watching"))).toBeTruthy();
    // Watch another service clears it too (the person moved on).
    await press(app, "Watch another service");
    expect(dom.seen()).not.toContain("couldn't remove that service's saved checks");
    native.serviceDeleteFails = 1;
    await waitFor(app, "Stop watching");
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    expect(dom.seen()).toContain("couldn't remove that service's saved checks");
    // Trying again: pressing Stop watching clears the refusal, and this time it works.
    await press(app, "Stop watching");
    expect(dom.seen()).not.toContain("couldn't remove that service's saved checks");
    await press(app, "Yes, stop watching it");
    await app.settle();
    expect(native.recordings.some(r => r.plan_id === "94000001")).toBe(false);
    expect(dom.seen()).not.toContain("couldn't remove that service's saved checks");
  }, 120_000);
});

describe("the add confirmation names the service it adds to, the first one too (polish 3, item 3; write-back review L1)", () => {
  const RILEY = "Add Riley to Greeter in Planning Center…";
  /** The Add buttons for Riley on Greeter, in page order: the first service's part first (parts are in date order). */
  const addRiley = () => nodes().filter(n => n.tagName === "BUTTON" && n.textContent === RILEY);
  const title = () => nodes().find(n => n.tagName === "H4" && (n.getAttribute?.("class") ?? "").split(" ").includes("change-title"))?.textContent ?? null;
  /** Presses one of those buttons and waits for its confirmation; returns its title, then closes it with Don't add. */
  async function confirmation(app: Mounted, at: number): Promise<string | null> {
    const button = addRiley()[at];
    if (!button) throw new Error(`no "${RILEY}" #${at} in: ${dom.seen().slice(0, 900)}`);
    await app.act(async () => { dom.press(button as unknown as Parameters<typeof dom.press>[0]); await tick(); });
    await waitFor(app, "Don't add Riley");
    const shown = title();
    await press(app, "Don't add Riley");
    return shown;
  }

  it("numbers same-name Add buttons in page order when the additional service is earlier", async () => {
    native.changes = true;
    const later = { ...YOUTH_NIGHT, name: SUNDAY_MORNING.name };
    const app = await oneService("services-and-operations", later);
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, later);
    await press(app, "Watch another service");
    await press(app, "Watch Sunday Morning");
    await waitFor(app, "For this Sunday only");
    expect(addRiley().map(b => {
      const id = b.getAttribute?.("aria-labelledby")?.split(" ")[1];
      return nodes().find(n => n.getAttribute?.("id") === id)?.textContent;
    })).toEqual(["Thornbury, Sunday Morning, 1 of 2", "Thornbury, Sunday Morning, 2 of 2"]);
  }, 120_000);

  it("with one service, the title names that service and its day", async () => {
    native.changes = true;
    const app = await oneService("services-and-operations");
    await go(app, "Services");
    await waitFor(app, RILEY);
    expect(await confirmation(app, 0)).toBe("Add Riley Thornbury to the Sunday Morning plan for Sunday, Nov 22?");
  }, 120_000);

  it("with two, the first chosen by ids only (Settings' picker before): Watch another service learns its name, and each title names its own", async () => {
    native.changes = true;
    await oneService("services-and-operations");
    // As a plan chosen in Settings' picker before this kept its name: the first service's ids and day, and no name; then
    // Ozzie is opened again.
    const kept0 = JSON.parse(kept.get("ozzie.watched-day.v1")!) as Record<string, unknown>;
    kept.set("ozzie.watched-day.v1", JSON.stringify({ ...kept0, service: null, names: {} }));
    await unmount!();
    const app = await launch();
    await go(app, "Services");
    if (!dom.seen().includes(RILEY)) await press(app, "Check Planning Center now");
    await waitFor(app, RILEY);
    expect(await confirmation(app, 0)).toBe("Add Riley Thornbury to the plan for Sunday, Nov 22?");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    // The list of services read for Watch another service named the first one too: kept on this Mac, and shown.
    expect(JSON.parse(kept.get("ozzie.watched-day.v1")!)).toMatchObject({ planId: "92902197", service: "Sunday Morning" });
    const heads = nodes().filter(n => n.tagName === "H2" && (n.getAttribute?.("class") ?? "") === "h2").map(n => n.textContent);
    expect(heads).toEqual(["Sunday Morning", "Youth Night"]);
    expect(addRiley()).toHaveLength(2);
    expect(await confirmation(app, 0)).toBe("Add Riley Thornbury to the Sunday Morning plan for Sunday, Nov 22?");
    expect(await confirmation(app, 1)).toBe("Add Riley Thornbury to the Youth Night plan for Wednesday, Nov 25?");
    // Each Add asked native code for its own plan only.
    expect(native.calls.filter(([c]) => c === "change_prepare").map(([, a]) => a.plan)).toEqual(["92902197", "92902197", "94000001"]);
  }, 120_000);
});

describe("another service's cards: the leader's own mark and the AI look, each about its own service (owner decision 2026-11-19; feature audit 2026-11-22, gap 2)", () => {
  const inside = (n: Node) => all(n as unknown as { childNodes: unknown[] });
  /** One service's part of the Services page, by its heading. */
  const partOf = (name: string): Node => {
    const part = nodes().find(n => n.tagName === "SECTION" && (n.getAttribute?.("class") ?? "").split(" ").includes("service-part")
      && inside(n).some(c => c.tagName === "H2" && c.textContent === name));
    if (!part) throw new Error(`no part "${name}" in: ${dom.seen().slice(0, 900)}`);
    return part;
  };
  /** The page itself, with one service watched (no parts). */
  const page = () => dom.root as unknown as Node;
  /** The open Greeter role's card in one part (or the page). */
  const greeterCard = (where: Node): Node => {
    const card = inside(where).find(n => n.tagName === "ARTICLE" && inside(n).some(c => c.tagName === "H3" && c.textContent.startsWith("Greeter still needs")));
    if (!card) throw new Error(`no Greeter card in: ${where.textContent.slice(0, 900)}`);
    return card;
  };
  const buttonIn = (n: Node, label: string) => inside(n).find(c => c.tagName === "BUTTON" && c.textContent === label) ?? null;
  async function pressIn(app: Mounted, n: Node, label: string) {
    const b = buttonIn(n, label);
    if (!b) throw new Error(`no button "${label}" in: ${n.textContent.slice(0, 900)}`);
    await app.act(async () => { dom.press(b as unknown as Parameters<typeof dom.press>[0]); await tick(); });
    await app.settle();
  }
  /** Shows the Greeter card's people in one part (or the page), unless they are shown already. */
  async function showPeople(app: Mounted, where: () => Node) {
    if (buttonIn(greeterCard(where()), "See who could help")) await pressIn(app, greeterCard(where()), "See who could help");
    expect(buttonIn(greeterCard(where()), "Hide people")).not.toBeNull();
  }
  /** The page's own words, read once App is loaded (the app's modules read this Mac's storage as they load). */
  const words = () => import("../src/sunday-page.js");
  /** Shows the Greeter card's people, opens a note to the first of them (Riley, with no overlap found), and marks it. */
  async function markRiley(app: Mounted, where: () => Node) {
    const { LOOKS_GOOD } = await words();
    await showPeople(app, where);
    if (!greeterCard(where()).textContent.includes("To Riley Thornbury")) await pressIn(app, greeterCard(where()), "Prepare a note");
    expect(greeterCard(where()).textContent).toContain("To Riley Thornbury");
    await pressIn(app, greeterCard(where()), LOOKS_GOOD);
  }
  /** The mark's words, on the day it is made on this Mac's clock. */
  const said = (role: string) => `On ${new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} you said you'd ask Riley about ${role}.`;
  const marksKept = () => (JSON.parse(kept.get("ozzie.asked.v1") ?? '{"marks":[]}') as { marks: { plan_id: string }[] }).marks.map(m => m.plan_id).sort();
  async function watchYouth(app: Mounted) {
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
  }
  /** Lets time pass until Youth Night's part shows its own Greeter card. */
  async function youthShown(app: Mounted) {
    const { act } = await import("react");
    const shown = () => { try { greeterCard(partOf("Youth Night")); return true; } catch { return false; } };
    for (let i = 0; i < 40 && !shown(); i++) { await act(async () => { await vi.advanceTimersByTimeAsync(500); }); await app.settle(5); }
    greeterCard(partOf("Youth Night"));
  }

  it("keeps a real removal out of the fictional example, and within reach everywhere else", async () => {
    native.changes = native.made = true;
    const app = await oneService("services-and-operations");
    await go(app, "Services");
    await press(app, "Add Riley to Greeter in Planning Center…");
    await press(app, "Add Riley — I'll send the request in Planning Center");
    const undo = "Take Riley off again";
    await waitFor(app, undo);
    await press(app, "Show the last saved check");
    expect(dom.seen()).toContain("Saved copy");
    expect(dom.button(undo)).not.toBeNull(); // The same church and the same Riley: still theirs to take off.
    await go(app, "Settings");
    await press(app, "Delete saved checks");
    await press(app, "Yes, delete");
    await go(app, "Services");
    await press(app, "See a fictional example");
    expect(dom.seen()).toContain("Example church, not real.");
    if (dom.button(undo)) await press(app, undo);
    expect(native.calls.filter(([c]) => c === "change_undo")).toEqual([]);
    expect(dom.seen()).not.toContain("Ozzie sent Riley nothing");
    expect(dom.seen()).not.toContain("changes it only when you confirm");
    await go(app, "What happened");
    expect(dom.seen()).not.toContain("Changes you confirmed in Planning Center");
    await go(app, "Settings");
    expect(dom.seen()).toContain("Adding people in Planning Center"); // The church's own switch: always there to turn off.
    await go(app, "Services");
    expect(dom.seen()).not.toContain(undo);
    await press(app, "Leave the example");
    await press(app, undo);
    expect(native.calls.filter(([c]) => c === "change_undo")).toEqual([["change_undo", { row: "88001" }]]);
  }, 120_000);

  const props = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void; onSubmit(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;

  it("a correction keeps the Add question for a note, but hiding the role and undoing leaves it closed", async () => {
    native.changes = true;
    const app = await oneService("services-and-operations");
    await go(app, "Services");
    const add = "Add Riley to Greeter in Planning Center…";
    await press(app, add);
    await waitFor(app, "Don't add Riley");
    const card = greeterCard(page());
    await pressIn(app, card, "More choices");
    const correct = async (choice: string) => {
      await pressIn(app, card, "This isn't right");
      const form = inside(card).find(n => n.tagName === "FORM" && n.textContent.includes("What isn't right?"))!;
      const label = inside(form).find(n => n.tagName === "LABEL" && n.textContent.startsWith(choice))!;
      await app.act(async () => { props(inside(label).find(n => n.tagName === "INPUT")!).onChange({}); });
      await app.act(async () => { props(form).onSubmit({ preventDefault() {} }); });
    };
    await correct("A person's details are wrong");
    expect(dom.button("Don't add Riley")).not.toBeNull();
    await correct("The role isn't open");
    expect(dom.seen()).not.toContain("Don't add Riley");
    await press(app, "Undo");
    await showPeople(app, page);
    expect(dom.seen()).not.toContain("Don't add Riley");
    expect(dom.button(add)).not.toBeNull();
  }, 60_000);

  it("saving a finding decision and undoing it leaves the Add question closed", async () => {
    native.changes = true;
    const app = await oneService("services-and-operations");
    await go(app, "Services");
    const add = "Add Riley to Greeter in Planning Center…";
    await press(app, add);
    await waitFor(app, "Don't add Riley");
    const card = greeterCard(page());
    await pressIn(app, card, "More choices");
    await pressIn(app, card, "Covered outside Planning Center");
    const form = inside(card).find(n => n.tagName === "FORM" && n.textContent.includes("Mark it covered"))!;
    await app.act(async () => { props(inside(form).find(n => n.tagName === "INPUT")!).onChange({ target: { value: "Parent covering" } }); });
    await app.act(async () => { props(form).onSubmit({ preventDefault() {} }); });
    await press(app, "Undo — bring it back to the list");
    await showPeople(app, page);
    expect(dom.seen()).not.toContain("Don't add Riley");
    expect(dom.button(add)).not.toBeNull();
  }, 120_000);

  it("returning to Services after Find opens Check my setup leaves the proposal closed", async () => {
    native.changes = true;
    const app = await oneService("services-and-operations");
    await go(app, "Services");
    const add = "Add Riley to Greeter in Planning Center…";
    await waitFor(app, add);
    await press(app, add);
    await waitFor(app, "Don't add Riley");
    await press(app, "Find⌘K");
    const input = nodes().find(n => n.getAttribute?.("id") === "find-input") as unknown as Record<string, { onChange(e: unknown): void }>;
    await app.act(async () => { input[Object.keys(input).find(k => k.startsWith("__reactProps$"))!]!.onChange({ target: { value: "Check my setup" } }); });
    const option = nodes().find(n => n.getAttribute?.("role") === "option" && n.textContent === "Check my setup");
    await app.act(async () => { dom.press(option as never); });
    expect(dom.seen()).toContain("Check my setup");
    expect(dom.seen()).not.toContain("Don't add Riley");
    await go(app, "Services");
    expect(dom.seen()).not.toContain("Don't add Riley");
    expect(dom.button(add)).not.toBeNull();
  }, 120_000);

  it("Android Back holds a choice only until Hide people, leaving Services or confirming", async () => {
    const { openCount } = await import("../src/back-button.js");
    native.changes = true;
    const app = await oneService("services-and-operations");
    await go(app, "Services");
    const add = "Add Riley to Greeter in Planning Center…";
    await waitFor(app, add);
    const before = openCount();
    await press(app, add);
    await waitFor(app, "Don't add Riley");
    expect(openCount()).toBe(before + 1);
    await pressIn(app, greeterCard(page()), "Hide people");
    expect(openCount()).toBe(before);
    await pressIn(app, greeterCard(page()), "See who could help");
    expect(buttonIn(greeterCard(page()), "Don't add Riley")).toBeNull();
    await press(app, add);
    await go(app, "Today");
    await go(app, "Services");
    expect(openCount()).toBe(before);
    await press(app, add);
    await press(app, "Add Riley — I'll send the request in Planning Center");
    expect(openCount()).toBe(before);
    await go(app, "Today");
    await app.act(async () => { native.answer!(); });
    await go(app, "Services");
    expect(dom.seen()).toContain("Riley is already on this plan in Planning Center.");
  }, 120_000);

  it("Looks good — I'll send it on Youth Night's card marks Youth Night's role only, Today says each with its service, and one service reads as before", async () => {
    native.ownTeams = true;
    const app = await oneService();
    await go(app, "Services");
    // One service: the mark on the card and on Today as before, with no service named.
    await markRiley(app, page);
    expect(greeterCard(page()).textContent).toContain(said("Greeter"));
    expect(marksKept()).toEqual(["92902197"]);
    await go(app, "Today");
    expect(dom.seen()).toContain(said("Greeter"));
    expect(dom.seen()).not.toMatch(/Greeter \(|Greeter —/u);
    await go(app, "Services");
    await watchYouth(app);
    await youthShown(app);
    // The first service's mark stays on its own card; Youth Night's Greeter (the same role, the same people) has none.
    expect(partOf("Sunday Morning").textContent).toContain(said("Greeter"));
    expect(partOf("Youth Night").textContent).not.toContain("you said you'd ask");
    // Youth Night's card offers the mark too, kept by Youth Night's own plan.
    await markRiley(app, () => partOf("Youth Night"));
    expect(greeterCard(partOf("Youth Night")).textContent).toContain(said("Greeter"));
    expect(marksKept()).toEqual(["92902197", "94000001"]);
    // Today says both, each role with its service.
    await go(app, "Today");
    expect(dom.seen()).toContain(said("Greeter (Sunday Morning)"));
    expect(dom.seen()).toContain(said("Greeter (Youth Night)"));
    // A later check of both keeps both (nothing changed for Riley).
    await go(app, "Services");
    const before = checked().length;
    await press(app, "Check Planning Center now");
    const { act } = await import("react");
    for (let i = 0; i < 40 && !checked().slice(before).includes("94000001"); i++) { await act(async () => { await vi.advanceTimersByTimeAsync(500); }); await app.settle(5); }
    expect(checked().slice(before)).toEqual(["92902197", "94000001"]);
    await app.settle();
    expect(marksKept()).toEqual(["92902197", "94000001"]);
    expect(partOf("Youth Night").textContent).toContain(said("Greeter"));
    // Undo on Youth Night's card takes only that one away.
    await pressIn(app, greeterCard(partOf("Youth Night")), "Undo");
    expect(partOf("Youth Night").textContent).not.toContain("you said you'd ask");
    expect(partOf("Sunday Morning").textContent).toContain(said("Greeter"));
    expect(marksKept()).toEqual(["92902197"]);
    // Marked again, then Stop watching: Youth Night's marks are forgotten with its decisions; the first service's stay.
    await markRiley(app, () => partOf("Youth Night"));
    expect(marksKept()).toEqual(["92902197", "94000001"]);
    await press(app, "Stop watching");
    await press(app, "Yes, stop watching it");
    await app.settle();
    expect(marksKept()).toEqual(["92902197"]);
    await go(app, "Today");
    expect(dom.seen()).toContain(said("Greeter"));
    expect(dom.seen()).not.toMatch(/Greeter \(|Greeter —/u);
  }, 180_000);

  it("Ask Ozzie to look at who could help on Youth Night's card looks at Youth Night's own Greeter, and no role's, person's or service's name is sent", async () => {
    native.ownTeams = true;
    let app = await oneService();
    await go(app, "Services");
    await watchYouth(app);
    // An AI model set up on this Mac; Ozzie opened again reads it.
    native.model = true;
    await unmount!();
    app = await launch();
    await go(app, "Services");
    await press(app, "Check Planning Center now");
    await youthShown(app);
    const { LOOK_BUTTON, LOOK_TITLE } = await words();
    // The first service's card offers the look as before; Youth Night's card offers it too.
    await showPeople(app, () => partOf("Sunday Morning"));
    expect(buttonIn(greeterCard(partOf("Sunday Morning")), LOOK_BUTTON)).not.toBeNull();
    await showPeople(app, () => partOf("Youth Night"));
    await pressIn(app, greeterCard(partOf("Youth Night")), LOOK_BUTTON);
    await waitFor(app, LOOK_TITLE);
    // Youth Night's card shows what the AI found, about Youth Night's Greeter on its own day; the first service's has nothing.
    const card = greeterCard(partOf("Youth Night")).textContent;
    expect(card).toContain(LOOK_TITLE);
    expect(card).toMatch(/Greeter at 9:30 AM on November 25 still needs/u);
    expect(card).not.toContain("November 22");
    expect(partOf("Sunday Morning").textContent).not.toContain(LOOK_TITLE);
    // Every request: Youth Night's role at its own time, and no name of a role, a person, a service or a plan in any of them.
    expect(native.steps.length).toBeGreaterThanOrEqual(3);
    const help = toolResult(native.steps.at(-1)!, "sunday.who_could_help")!;
    expect((help["times"] as { time: { starts_at: string } }[]).map(t => t.time.starts_at)).toEqual([expect.stringMatching(/^2026-11-25T09:30/u)]);
    expect(JSON.stringify(help)).not.toContain("2026-11-22");
    const sent = JSON.stringify(native.steps);
    const roles = buildSundayBrief(nov22Capture(), { sundayLeads: [], checkInAfterSundaysInARow: 3 }, nov22Capture().completed_at).positions.map(p => p.name.trim());
    expect(roles).toContain("Greeter");
    for (const role of roles) expect(sent, role).not.toContain(role);
    for (const name of Object.values(nov22Capture().names)) for (const word of name.split(/\s+/u)) expect(sent, word).not.toContain(word);
    for (const named of ["Sunday Morning", "Youth Night", "Ozzie Demo — Main Sunday (fictional)", "Youth Night (fictional)"]) expect(sent, named).not.toContain(named);
  }, 180_000);
});

describe("a service whose day has passed (issues 227 and 229)", () => {
  /** Youth Night's plan after the fictional Wednesday, and how far each next plan is from that Wednesday. */
  const NEXT_YOUTH = planNext("94000002", "2026-12-02T19:00:00Z", ["2026-12-02T14:30:00Z"]);
  const DAYS_ON = { [NEXT_SUNDAY.id]: 4, [NEXT_YOUTH.id]: 7 };
  beforeEach(() => { native.readNow = true; });
  const CHECKING = "Checking Planning Center…";
  const GAPS = /\d+ things? (?:needs?|need) a decision|\d+ things? to decide/u;
  /** Never said while a service has passed and nothing is known to be planned, or is still being read. */
  const CLEAR = /Nothing (?:needs|in your services|on \S+ needs)|Everything Ozzie checked is covered/u;
  async function wait(app: Mounted, ms: number) {
    for (let left = ms; left > 0; left -= 1000) await app.act(async () => { await vi.advanceTimersByTimeAsync(Math.min(1000, left)); });
    await app.settle(10);
  }
  async function until(app: Mounted, done: () => boolean, rounds = 80) {
    for (let i = 0; i < rounds && !done(); i++) await wait(app, 1000);
    expect(done()).toBe(true);
  }
  /** A check of these plans made now (the ones before the clock moved are out of date, and show no decisions). */
  async function readNow(app: Mounted, ...plans: string[]) {
    const before = checked().length;
    await go(app, "Services");
    await press(app, "Check Planning Center now");
    await until(app, () => plans.every(p => checked().slice(before).includes(p)));
    await wait(app, 1000);
  }
  /** One service, then Youth Night watched too (rooms and follow-ups read, so their numbers differ): each one's number. */
  async function twoServices() {
    native.operations = true;
    const app = await oneService();
    await go(app, "Services");
    const sunday = badge();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    const youth = badge() - sunday;
    expect(sunday).toBeGreaterThan(0);
    expect(youth).toBeGreaterThan(0);
    expect(youth).not.toBe(sunday);
    return { app, sunday, youth };
  }

  /** The same with the first service's roles all filled, and no rooms or follow-ups read: Youth Night's number alone. */
  async function twoServicesCovered() {
    const app = await oneService();
    expect(badge()).toBe(0);
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    expect(badge()).toBeGreaterThan(0);
    return { app, youth: badge() };
  }

  it("227: until the next Sunday's results are in, Today, Services and the count say it is being checked, never the passed one's gaps", async () => {
    const app = await oneService();
    const passed = badge();
    expect(passed).toBeGreaterThan(0);
    let late = () => {}, next = () => {};
    native.checkHoldFor = { plan: "92902197", hold: new Promise<void>(r => { late = r; }) };
    native.next = NEXT_SUNDAY; native.daysOn = DAYS_ON;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await waitFor(app, "Moved on to Sunday, November 29", 150);
    const reading = async () => {
      expect(badge()).toBe(0);
      await go(app, "Today");
      expect(dom.seen()).toContain(CHECKING);
      expect(dom.seen()).not.toMatch(GAPS);
      expect(dom.seen()).not.toMatch(CLEAR);
      await go(app, "Services");
      expect(dom.seen()).toContain("Sunday, November 29");
      expect(dom.seen()).toContain(CHECKING);
      expect(dom.seen()).not.toMatch(GAPS);
      expect(dom.seen()).not.toMatch(CLEAR);
      expect(dom.seen()).not.toContain("Greeter");
    };
    try {
      await reading();
      // The passed Sunday's check lands after the move, then the new one is on its way.
      native.checkHoldFor = { plan: NEXT_SUNDAY.id, hold: new Promise<void>(r => { next = r; }) };
      late();
      await until(app, () => checked().includes(NEXT_SUNDAY.id));
      await reading();
    } finally { late(); next(); }
    await until(app, () => badge() > 0);
    await go(app, "Services");
    expect(dom.seen()).not.toContain(CHECKING);
    expect(dom.seen()).toContain("Greeter");
    expect(dom.seen()).toMatch(new RegExp(`${badge()} things? needs? a decision`, "u"));
    await go(app, "Today");
    expect(dom.seen()).toContain(`Sunday has ${badge()} thing`);
    expect(dom.seen()).not.toContain(CHECKING);
  }, 120_000);

  it("227: a next plan whose day is known by its service times alone is kept apart from the passed one the same way", async () => {
    native.savedOwn = true;
    const app = await oneService();
    native.next = NEXT_SUNDAY; native.checkFailsFor = NEXT_SUNDAY.id;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await until(app, () => checked().includes(NEXT_SUNDAY.id), 150);
    // Kept with no date of its own: its times place it, as they do for moving on (move-on.ts planLocalDate).
    const day = JSON.parse(kept.get("ozzie.watched-day.v1")!) as Record<string, unknown>;
    expect(day).toMatchObject({ planId: NEXT_SUNDAY.id, times: ["2026-11-29T15:00:00Z"] });
    await unmount!(); vi.resetModules();
    kept.set("ozzie.watched-day.v1", JSON.stringify({ ...day, sort_date: null }));
    // The passed plan's saved check is the one shown while its sign-in is checked.
    let answer = () => {};
    native.savedHold = new Promise<void>(r => { answer = r; });
    try {
      const again = await launch();
      await wait(again, 1000);
      expect(badge()).toBe(0);
      for (const page of ["Today", "Services"]) {
        await go(again, page);
        expect(dom.seen(), page).not.toMatch(GAPS);
        expect(dom.seen(), page).not.toContain("Greeter");
      }
    } finally { answer(); native.savedHold = null; }
  }, 120_000);

  it("227: when the next Sunday can't be read, it says it isn't checked, never the passed one's gaps", async () => {
    const app = await oneService();
    native.next = NEXT_SUNDAY; native.checkFailsFor = NEXT_SUNDAY.id;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await until(app, () => checked().includes(NEXT_SUNDAY.id), 150);
    await wait(app, 2000);
    expect(badge()).toBe(0);
    for (const page of ["Today", "Services"]) {
      await go(app, page);
      expect(dom.seen(), page).toContain("Sunday hasn't been checked yet.");
      expect(dom.seen(), page).not.toContain(CHECKING);
      expect(dom.seen(), page).not.toMatch(GAPS);
      expect(dom.seen(), page).not.toMatch(CLEAR);
    }
  }, 120_000);

  it("227: with another service watched, its own things to decide still count while the next Sunday is read", async () => {
    const { app, sunday, youth } = await twoServices();
    let next = () => {};
    native.checkHoldFor = { plan: NEXT_SUNDAY.id, hold: new Promise<void>(r => { next = r; }) };
    native.next = NEXT_SUNDAY; native.daysOn = DAYS_ON;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    try {
      await until(app, () => checked().includes(NEXT_SUNDAY.id), 150);
      await until(app, () => badge() > 0);
      expect(badge()).toBe(youth);
      await go(app, "Today");
      expect(dom.seen()).toContain(`Wednesday has ${youth} thing`);
      expect(dom.seen()).toContain(CHECKING);
      await go(app, "Services");
      expect(dom.seen()).toContain("Sunday Morning hasn't been checked yet.");
      expect(dom.seen()).toContain(CHECKING);
      expect(dom.seen()).not.toContain(`${sunday} things need a decision`);
      expect(dom.seen()).not.toContain("across 2 services");
    } finally { next(); }
    await until(app, () => badge() > youth);
    expect(dom.seen()).toContain(`${badge()} things need a decision across 2 services`);
  }, 120_000);

  it("229: another service that has passed, with nothing newer planned, stops counting; its own part stays, and its next plan counts again", async () => {
    const { app } = await twoServices();
    native.nextFor = { "1500": NEXT_SUNDAY, "1700": null }; native.daysOn = DAYS_ON;
    vi.setSystemTime(new Date("2026-11-26T15:00:00Z"));
    await waitFor(app, "Ozzie is waiting for the next Youth Night plan in Planning Center.", 200);
    await until(app, () => checked().at(-1) === "94000001" && checked().includes(NEXT_SUNDAY.id), 150);
    await until(app, () => badge() > 0);
    await readNow(app, NEXT_SUNDAY.id, "94000001");
    const page = dom.seen(), sunday = badge();
    const heads = nodes().filter(n => n.tagName === "H2" && (n.getAttribute?.("class") ?? "") === "h2").map(n => n.textContent);
    // In date order: Youth Night's passed Wednesday, then the next Sunday.
    expect(heads).toEqual(["Youth Night", "Sunday Morning"]);
    // Its part still shows what its check found; only the Sunday's own number is said, the sidebar's.
    expect(page).toContain("Greeter");
    expect([...page.matchAll(/(\d+) things? needs? a decision/gu)].map(m => Number(m[1]))).toEqual([sunday]);
    expect(page).not.toMatch(CLEAR);
    await go(app, "Today");
    expect(dom.seen()).toContain(`Sunday has ${sunday} thing`);
    expect(dom.seen()).not.toContain("Your services have");
    // A next Youth Night is planned: an hour later Ozzie finds it, reads it, and both count.
    native.nextFor["1700"] = NEXT_YOUTH;
    vi.setSystemTime(new Date("2026-11-26T16:05:00Z"));
    await until(app, () => checked().includes(NEXT_YOUTH.id), 200);
    await until(app, () => badge() > sunday);
    expect(dom.seen()).toContain(`Your services have ${badge()} things to decide.`);
  }, 180_000);

  it("229: the only service counts until its own midnight, then waits: nothing to decide, and never called covered", async () => {
    const app = await oneService();
    const count = badge();
    native.next = null;
    // 11 PM on Sunday where the church is (Eastern): its day isn't over.
    vi.setSystemTime(new Date("2026-11-23T04:00:00Z"));
    await go(app, "Today");
    await readNow(app, "92902197");
    expect(badge()).toBe(count);
    await go(app, "Today");
    expect(dom.seen()).toContain(`Sunday has ${count} things to decide.`);
    vi.setSystemTime(new Date("2026-11-23T05:01:00Z"));
    await waitFor(app, "Ozzie is waiting for the next Sunday Morning plan in Planning Center.", 200);
    await readNow(app, "92902197");
    await go(app, "Today");
    expect(badge()).toBe(0);
    expect(dom.seen()).toContain("Ozzie is waiting for the next Sunday Morning plan in Planning Center.");
    expect(dom.seen()).not.toMatch(GAPS);
    expect(dom.seen()).not.toMatch(CLEAR);
    await go(app, "Services");
    // The page keeps what that check found, says it is waiting, and gives no number the sidebar doesn't.
    expect(dom.seen()).toContain("Ozzie is waiting for the next Sunday Morning plan in Planning Center.");
    expect(dom.seen()).toContain("Greeter");
    expect(dom.seen()).not.toMatch(GAPS);
    expect(dom.seen()).not.toMatch(CLEAR);
    await press(app, "Ask Ozzie");
    expect(dom.seen()).not.toMatch(CLEAR);
    expect(dom.seen()).not.toMatch(GAPS);
    // Something was checked: Ask says what Today says, never that nothing was.
    expect(dom.seen()).toContain("Ozzie is waiting for the next Sunday Morning plan in Planning Center. You can open the fictional example");
    expect(dom.seen()).not.toContain("Nothing has been checked yet");
  }, 120_000);

  it("229: a passed service doesn't count while Ozzie can't yet say what comes next, and nothing is called clear", async () => {
    const app = await oneService();
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await readNow(app, "92902197");
    const neither = async (now: Mounted) => {
      expect(badge()).toBe(0);
      await go(now, "Today");
      expect(dom.seen()).not.toMatch(GAPS);
      expect(dom.seen()).not.toMatch(CLEAR);
    };
    await neither(app);
    // Opened again on Monday, and with the saved copy of that Sunday's check shown on purpose: neither counts.
    await unmount!(); vi.resetModules();
    const again = await launch();
    await neither(again);
    await readNow(again, "92902197");
    await neither(again);
    await go(again, "Services");
    await press(again, "Show the last saved check");
    expect(dom.seen()).toContain("Saved copy of the check from");
    expect(dom.seen()).toContain("Greeter");
    expect(dom.seen()).not.toMatch(GAPS);
    await neither(again);
  }, 120_000);

  /** The church's one follow-up with no owner in the fictional reads: it is no service's, so it counts whatever has passed. */
  const FOLLOW_UPS = 1, FOLLOW_UP = "A follow-up has no owner and is past due.";
  /** The page's words without the sidebar's count, which says the follow-ups: no service's number is anywhere else. */
  const besidesTheBadge = () => {
    const count = `Services${FOLLOW_UPS}, ${FOLLOW_UPS} thing to decide`, seen = dom.seen();
    expect(seen.split(count)).toHaveLength(2);
    return seen.replace(count, "Services");
  };
  it("229: with the only service passed, the church's follow-ups still count and are said on Today, and nothing of the service is", async () => {
    native.operations = true;
    const app = await oneService();
    expect(badge()).toBeGreaterThan(FOLLOW_UPS);
    native.next = null;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await waitFor(app, "Ozzie is waiting for the next Sunday Morning plan in Planning Center.", 200);
    await readNow(app, "92902197");
    expect(badge()).toBe(FOLLOW_UPS);
    // The page keeps what that check found, with no number of its own.
    expect(besidesTheBadge()).not.toMatch(GAPS);
    expect(dom.seen()).not.toMatch(CLEAR);
    await go(app, "Today");
    expect(dom.seen()).toContain(FOLLOW_UP);
    expect(dom.seen()).toContain("Ozzie is waiting for the next Sunday Morning plan in Planning Center.");
    expect(besidesTheBadge()).not.toMatch(GAPS);
    expect(dom.seen()).not.toMatch(CLEAR);
    expect(dom.seen()).not.toContain("Greeter");
    // Nor does the briefing say nothing needs a decision beside it.
    expect(dom.seen()).toContain("One follow-up has no owner and is past due.");
    expect(dom.seen()).not.toContain("Nothing Ozzie read needs");
    await press(app, "Open in Services");
    expect(dom.seen()).toContain("has no owner. It was due");
    // Out of date again: nothing is said of them, and the one count agrees.
    await go(app, "Today");
    native.checkFailsFor = "92902197";
    vi.setSystemTime(new Date("2026-11-23T15:45:00Z"));
    await wait(app, 2000);
    expect(badge()).toBe(0);
    expect(dom.seen()).not.toContain(FOLLOW_UP);
    expect(dom.seen()).not.toMatch(CLEAR);
  }, 120_000);

  it("229: a room bookings job's own write-up still reads a service that has passed, as the job's count does; Keep services covered's doesn't", async () => {
    const two = await twoServices(), { youth } = two;
    let app = two.app;
    const { defaultPlan, TEMPLATES } = await import("../../../core/src/harness/responsibilities.js");
    native.nextFor = { "1500": null, "1700": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await waitFor(app, "Ozzie is waiting for the next Sunday Morning plan in Planning Center.", 200);
    await readNow(app, "92902197", "94000001");
    const now = new Date().toISOString();
    native.model = true;
    native.status = { ...CONNECTED, scopes: "services-and-operations" };
    /** What one job's AI was given to write from by one of its reads, the job started with its own Check now. */
    const read = async (template: "watch-room-bookings" | "keep-sunday-covered", tool: string) => {
      native.jobReads = tool;
      native.jobs = [{ ...defaultPlan(template, now, "America/New_York"), id: `00000000-0000-4000-8000-00000000007${template.length % 10}`, title: TEMPLATES[template].title, skill_id: TEMPLATES[template].skill_id,
        status: "active", created_at: now, confirmed_at: now, runs: [], open_run: null } as never];
      native.jobRequests = [];
      await unmount!(); vi.resetModules();
      app = await launch();
      await readNow(app, "92902197", "94000001");
      await go(app, "Keeping watch");
      native.jobRequests = [];
      const checkNow = nodes().filter(n => n.tagName === "BUTTON" && n.textContent === "Check now").at(-1) as unknown as Parameters<typeof dom.press>[0];
      await app.act(async () => { dom.press(checkNow); await tick(); });
      const result = () => native.jobRequests.map(r => toolResult(JSON.parse(r) as { messages: { role: string; content: string }[] }, tool)).find(Boolean);
      for (let i = 0; i < 60 && !result(); i++) await app.settle();
      return result()!;
    };
    // Sunday's overlap, on its own day.
    expect(JSON.stringify(await read("watch-room-bookings", "rooms.conflicts"))).toContain("2026-11-22");
    expect((await read("keep-sunday-covered", "sunday.overview"))["needs_a_decision"]).toBe(youth + FOLLOW_UPS);
  }, 240_000);

  it("229: the first service has passed and another is still to come: only the other and the church's follow-ups count, for other apps too; once both pass, only the follow-ups", async () => {
    // (Its own modules: another test's sharing switch may still be waiting for its answer.)
    vi.resetModules(); native.sharing = true;
    const { app, sunday, youth } = await twoServices();
    /** What the copy for other AI apps says needs a decision; null once it is taken away. */
    const copied = () => {
      const last = native.calls.filter(([c]) => c === "share_last_check" || c === "clear_shared_check").at(-1)!;
      if (last[0] === "clear_shared_check") return null;
      const all = (last[1].envelopes as string[]).map(e => JSON.parse(e) as { tool: string; payload: Record<string, unknown> });
      return all.find(e => e.tool === "sunday.overview")!.payload["needs_a_decision"];
    };
    expect(copied()).toBe(sunday + youth);
    native.nextFor = { "1500": null, "1700": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await waitFor(app, "Ozzie is waiting for the next Sunday Morning plan in Planning Center.", 200);
    await readNow(app, "92902197", "94000001");
    expect(badge()).toBe(youth + FOLLOW_UPS);
    expect(copied()).toBe(youth + FOLLOW_UPS);
    // Both names are still kept from ever being sent.
    expect(native.calls.filter(([c]) => c === "remember_watched_services").at(-1)![1].names).toEqual(expect.arrayContaining(["Sunday Morning", "Youth Night"]));
    // The page's own line says them all, Youth Night's part its own, and the check's end aloud the page's again.
    expect([...dom.seen().matchAll(/(\d+) things? needs? a decision/gu)].map(m => Number(m[1]))).toEqual([youth + FOLLOW_UPS, youth, youth + FOLLOW_UPS]);
    await go(app, "Today");
    expect(dom.seen()).toContain(`Wednesday has ${youth + FOLLOW_UPS} thing`);
    expect(dom.seen()).toContain(FOLLOW_UP);
    vi.setSystemTime(new Date("2026-11-26T15:00:00Z"));
    await go(app, "Services");
    await waitFor(app, "Ozzie is waiting for the next Youth Night plan in Planning Center.", 200);
    await readNow(app, "92902197", "94000001");
    expect(badge()).toBe(FOLLOW_UPS);
    // No check of a service still to come: nothing is kept for other apps, rather than one that would read as covered.
    expect(copied()).toBeNull();
    expect(besidesTheBadge()).not.toMatch(GAPS);
    expect(dom.seen()).not.toMatch(CLEAR);
    await go(app, "Today");
    expect(dom.seen()).toContain("Ozzie is waiting for the next Sunday Morning plan in Planning Center.");
    expect(dom.seen()).toContain(FOLLOW_UP);
    expect(besidesTheBadge()).not.toMatch(GAPS);
    expect(dom.seen()).not.toMatch(CLEAR);
  }, 180_000);

  /** Every copy written for other AI apps, and every one kept for Siri and Shortcuts, so far. */
  const copies = () => ({ apps: native.calls.filter(([c]) => c === "share_last_check").length, siri: native.calls.filter(([c]) => c === "save_shortcuts_check").length });
  it("the copies for other apps are written once per check, and a deleted check never goes out again: not a second later, nor past midnight", async () => {
    vi.resetModules(); native.sharing = true; native.shortcuts = true;
    const { app } = await twoServices();
    await wait(app, 2000);
    const before = copies();
    expect(before.siri).toBeGreaterThan(0);
    await wait(app, 8000);
    // Nothing changed: the one for Siri isn't written again, the other at most for its minute.
    expect(copies().siri).toBe(before.siri);
    expect(copies().apps - before.apps).toBeLessThanOrEqual(1);
    // Any check from here waits, so what is on screen is only what was deleted.
    let read = () => {};
    native.checkHold = new Promise<void>(r => { read = r; });
    native.nextFor = { "1500": null, "1700": null };
    try {
      await go(app, "Settings");
      await press(app, "Delete saved checks");
      await press(app, "Yes, delete");
      const deleted = copies();
      const gone = async () => {
        expect(copies()).toEqual(deleted);
        for (const [write, clear] of [["share_last_check", "clear_shared_check"], ["save_shortcuts_check", "clear_shortcuts_check"]] as const)
          expect(native.calls.filter(([c]) => c === write || c === clear).at(-1)![0]).toBe(clear);
      };
      await wait(app, 8000);
      await gone();
      // Past Sunday's midnight, Youth Night's check stands for both: it was deleted with the first one's.
      vi.setSystemTime(new Date("2026-11-23T05:01:00Z"));
      await wait(app, 70_000);
      await gone();
      native.checkHold = null; read();
      await until(app, () => copies().apps > deleted.apps && copies().siri > deleted.siri, 200);
    } finally { native.checkHold = null; read(); }
  }, 180_000);

  /** The last copy kept for Siri and Shortcuts: what it says needs a decision, and whether all of it was read. */
  const siriCopy = () => {
    const last = native.calls.filter(([c]) => c === "save_shortcuts_check" || c === "clear_shortcuts_check").at(-1)!;
    if (last[0] === "clear_shortcuts_check") return null;
    const overview = (last[1].envelopes as string[]).map(e => JSON.parse(e) as { tool: string; completeness: string; payload: Record<string, unknown> }).find(e => e.tool === "sunday.overview")!;
    return { decide: overview.payload["needs_a_decision"], read: overview.completeness };
  };
  it("the copies are written again when anything they say changes, with no new check of what they are made from", async () => {
    vi.resetModules(); native.sharing = true; native.shortcuts = true; native.operations = true;
    native.covered = ["92902197", "94000001"];
    const app = await oneService();
    await until(app, () => siriCopy()?.read === "complete");
    // A second service whose read fails: the first one's check is the same, and no longer all there is to say.
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT); native.checkFailsFor = "94000001";
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await until(app, () => checked().includes("94000001"));
    await wait(app, 1000);
    expect(siriCopy()!.read).toBe("partial");
    // The first has passed and Planning Center hasn't said what comes next: then that nothing is planned.
    native.checkFailsFor = null;
    let answer: (plan: unknown) => void = () => undefined;
    native.nextFor = { "1500": new Promise(r => { answer = r; }), "1700": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await readNow(app, "92902197", "94000001");
    expect(siriCopy()).toEqual({ decide: FOLLOW_UPS, read: "partial" });
    const read = checked().length;
    await app.act(async () => { answer(null); await tick(); });
    await wait(app, 2000);
    expect(checked()).toHaveLength(read);
    expect(siriCopy()).toEqual({ decide: FOLLOW_UPS, read: "complete" });
    // Then nothing is written while nothing changes.
    const before = copies().siri;
    await wait(app, 8000);
    expect(copies().siri).toBe(before);
  }, 180_000);

  it("the fictional example is no one's saved check: its copy is written when it is opened again after the saved checks were deleted beside it", async () => {
    vi.resetModules(); native.sharing = true; native.shortcuts = true;
    const first = await oneService();
    await readNow(first, "92902197");
    expect(native.recordings).not.toEqual([]);
    // Opened again with nothing read yet, which is when the Services page offers the example.
    native.checkFailsFor = "92902197";
    await unmount!(); vi.resetModules();
    const app = await launch();
    const open = async () => { await go(app, "Services"); await press(app, "See a fictional example"); await wait(app, 2000); };
    await open();
    expect(siriCopy()).not.toBeNull();
    await go(app, "Settings"); await press(app, "Delete saved checks"); await press(app, "Yes, delete");
    await press(app, "Leave the example");
    await wait(app, 2000);
    expect(siriCopy()).toBeNull();
    const before = copies();
    await open();
    expect(copies().apps).toBeGreaterThan(before.apps);
    expect(copies().siri).toBeGreaterThan(before.siri);
  }, 180_000);

  /** The next Sunday's check still on its way when the example is opened; `land` lets it answer. Its roles are all filled. */
  async function exampleOverLateCheck() {
    vi.resetModules(); native.sharing = true; native.shortcuts = true; native.covered = [NEXT_SUNDAY.id];
    const app = await oneService();
    await readNow(app, "92902197");
    let next = () => {};
    native.checkHoldFor = { plan: NEXT_SUNDAY.id, hold: new Promise<void>(r => { next = r; }) };
    native.next = NEXT_SUNDAY; native.daysOn = DAYS_ON;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Services");
    await until(app, () => checked().includes(NEXT_SUNDAY.id), 150);
    await press(app, "See a fictional example");
    await wait(app, 1000);
    return { app, land: async () => { next(); await wait(app, 3000); } };
  }
  const EXAMPLE = "Example church, not real.";
  it("a check that answers while the fictional example is open never takes its place, and is there once the example is left", async () => {
    const { app, land } = await exampleOverLateCheck();
    const example = badge();
    expect(example).toBeGreaterThan(0);
    await land();
    expect(dom.seen()).toContain(EXAMPLE);
    expect(badge()).toBe(example);
    expect(dom.seen()).toContain("Greeter still needs");
    const read = checked().length;
    await press(app, "Leave the example");
    await app.settle();
    expect(checked()).toHaveLength(read);
    expect(badge()).toBe(0);
    await go(app, "Today");
    expect(dom.seen()).toContain("Nothing on Sunday needs a decision.");
    expect(dom.seen()).not.toContain("hasn't been checked yet");
  }, 180_000);

  it("a check that answered behind the example is deleted with the saved checks: it never goes out to another app or Siri after", async () => {
    const { app, land } = await exampleOverLateCheck();
    const example = siriCopy()!;
    expect(example.decide).toBeGreaterThan(0);
    await land();
    native.checkHoldFor = null;
    let read = () => {};
    native.checkHold = new Promise<void>(r => { read = r; });
    try {
      await go(app, "Settings"); await press(app, "Delete saved checks"); await press(app, "Yes, delete");
      await wait(app, 2000);
      expect(siriCopy()).toEqual(example);
      const left = copies();
      await press(app, "Leave the example");
      await wait(app, 70_000);
      expect(copies()).toEqual(left);
      expect(siriCopy()).toBeNull();
      expect(badge()).toBe(0);
    } finally { native.checkHold = null; read(); }
  }, 180_000);

  /** Asks as a person would, with a model set up; every request sent to it since. */
  async function ask(app: Mounted, question: string) {
    const sent = native.steps.length;
    await press(app, "Ask Ozzie");
    const props = (n: Node) => { const r = n as unknown as Record<string, Record<string, (e: unknown) => void>>; return r[Object.keys(r).find(k => k.startsWith("__reactProps$"))!]!; };
    await app.act(async () => { props(nodes().find(n => n.getAttribute?.("id") === "ask-input")!).onChange!({ target: { value: question } }); await tick(); });
    const form = nodes().find(n => n.tagName === "FORM" && all(n as { childNodes: unknown[] }).some(x => x.getAttribute?.("id") === "ask-input"))!;
    await app.act(async () => { props(form).onSubmit!({ preventDefault() {} }); await tick(); });
    await until(app, () => native.steps.length > sent);
    await app.settle();
    return native.steps.slice(sent);
  }
  // A question is answered over the check held when it was asked, so one in progress stops with what it uses (Codex review 45).
  it.each([["nothing", 1], ["a service", 1], ["a service", 2], ["Planning Center", 1], ["Planning Center", 2]] as const)("a question in progress when %s is taken away (while the AI's step %i is awaited) sends and shows nothing more of it", async (gone, at) => {
    vi.resetModules(); native.model = true;
    const { app } = await twoServices();
    await go(app, "Services");
    let release = () => {};
    native.stepHold = { at, go: new Promise<void>(done => { release = done; }) };
    await ask(app, "Who could cover Greeter?");
    await until(app, () => native.steps.length >= at);
    expect(native.steps).toHaveLength(at);
    if (gone === "a service") { await press(app, "Stop watching"); await press(app, "Yes, stop watching it"); }
    if (gone === "Planning Center") { native.status = { ...CONNECTED, state: "disconnected", organization: ORG }; await wait(app, 65_000); }
    await app.settle();
    release();
    await app.settle(); await app.settle();
    if (gone === "nothing") { expect(native.steps.length).toBeGreaterThan(at); return; }
    expect(native.steps).toHaveLength(at);
    const panel = nodes().find(n => n.getAttribute?.("id") === "ask-panel")!.textContent ?? "";
    expect(panel).toContain("Stopped");
    expect(panel).not.toContain("is listed for");
  }, 120_000);

  // Never by anything it didn't use, nor by Ozzie moving on by itself; choosing another plan does (Codex review 46).
  it.each([["a service added since is removed again", false], ["Ozzie moves on to the next plan by itself", false], ["the person chooses another plan", true], ["Ozzie moved on, and the person goes back to the plan before", true]] as const)("a question in progress when %s: stopped is %s", async (what, stops) => {
    vi.resetModules(); native.model = true;
    const app = await oneService();
    await go(app, "Services");
    const settings = () => kept.get("ozzie.settings.v1")!, back = what.startsWith("Ozzie moved on,");
    if (back) {
      native.next = NEXT_SUNDAY; native.daysOn = DAYS_ON;
      vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
      await until(app, () => settings().includes(NEXT_SUNDAY.id), 200);
      await readNow(app, NEXT_SUNDAY.id);
    }
    let release = () => {};
    native.stepHold = { at: 1, go: new Promise<void>(done => { release = done; }) };
    await ask(app, "Who could cover Greeter?");
    expect(native.steps).toHaveLength(1);
    if (what.startsWith("a service")) {
      native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
      await press(app, "Watch another service"); await waitFor(app, "Watch Youth Night"); await press(app, "Watch Youth Night");
      await app.settle();
      expect(kept.get("ozzie.also-watched.v1")).toContain("1700");
      await press(app, "Stop watching"); await press(app, "Yes, stop watching it");
      await app.settle();
      expect(kept.get("ozzie.also-watched.v1")).not.toContain('"serviceTypeId":"1700"');
    } else if (what.startsWith("Ozzie") && !back) {
      native.next = NEXT_SUNDAY; native.daysOn = DAYS_ON;
      vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
      await until(app, () => settings().includes(NEXT_SUNDAY.id), 200);
    } else {
      const chosen = back ? "92902197" : NEXT_SUNDAY.id;
      await go(app, "Settings");
      const label = nodes().find(n => n.tagName === "LABEL" && n.textContent === "Plan ID")!;
      const input = nodes().find(n => n.getAttribute?.("id") === (label as unknown as { getAttribute(k: string): string | null }).getAttribute("for"))! as unknown as Record<string, { onChange(e: unknown): void }>;
      await app.act(async () => { input[Object.keys(input).find(k => k.startsWith("__reactProps$"))!]!.onChange({ target: { value: chosen } }); await tick(); });
      await app.settle();
      expect(settings()).toContain(chosen);
    }
    release();
    await app.settle(); await app.settle();
    const panel = nodes().find(n => n.getAttribute?.("id") === "ask-panel")!.textContent ?? "";
    if (stops) { expect(native.steps).toHaveLength(1); expect(panel).toContain("Stopped"); }
    else { expect(native.steps.length).toBeGreaterThan(1); expect(panel).not.toContain("Stopped"); }
  }, 120_000);

  // A check's own notice goes out before the page is handed it: its names are kept in from the moment it is read (Codex review 48).
  it.each([[`the ${ONLY_THERE.role} team`, false], [`the ${ONLY_THERE.room}`, false], ["the Lantern Desk team", true]] as const)("a question in progress naming %s as a scheduled check that found new names answers, before its notice or the page: sent again is %s", async (named, again) => {
    vi.resetModules(); native.model = true; native.operations = true;
    const app = await oneService();
    let release = () => {};
    native.stepHold = { at: 1, go: new Promise<void>(done => { release = done; }) };
    await ask(app, `Could we use ${named} early?`);
    expect(native.steps).toHaveLength(1);
    // The AI's first reply comes as the check's answer does.
    native.ownNames = true; native.readNow = true; native.onRead = release;
    const told = () => native.calls.some(([c]) => c === "notify_sunday_attention");
    expect(told()).toBe(false);
    // Its own next check, from this Mac's clock: one the open page asks for, once what it shows is an hour old, sends no notice.
    const due = (JSON.parse(kept.get("ozzie.proactive.schedule.v1")!) as { next_run_at: string }).next_run_at;
    vi.setSystemTime(new Date(due));
    await app.act(async () => { native.heard["ozzie:tick"]!({ payload: { at_ms: Date.now(), due: true, slept_ms: null } }); await tick(); });
    await until(app, told, 100);
    await app.settle(); await app.settle();
    expect(native.steps.length > 1).toBe(again);
  }, 120_000);

  it("a note open while a scheduled check that found a room in its role's name waits on its notice is reworded with a label (Codex review 49)", async () => {
    vi.resetModules(); native.model = true; native.operations = true; native.ownRole = `${ONLY_THERE.room} Host`;
    native.reworded = "Hi [Volunteer A],\n\nCould you help as [Role]? No pressure.\n\nThank you,\n[Your name]";
    const app = await oneService();
    const { PREPARE_NOTE, REWORD_LABEL } = await import("../src/sunday-page.js");
    const pressIn = async (label: string, within: Node = dom.root as unknown as Node) => {
      const b = all(within as unknown as { childNodes: unknown[] }).filter(n => n.tagName === "BUTTON" && n.textContent === label).at(-1)!;
      await app.act(async () => { dom.press(b as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await app.settle();
    };
    await go(app, "Services");
    const card = () => nodes().find(n => n.tagName === "ARTICLE" && n.textContent.includes(native.ownRole ?? `${ONLY_THERE.room} Host`) && n.textContent.includes("still needs"))!;
    if (all(card() as { childNodes: unknown[] }).some(n => n.tagName === "BUTTON" && n.textContent === "See who could help")) await pressIn("See who could help", card());
    await pressIn(PREPARE_NOTE, card());
    native.ownRole = null; native.ownNames = true; native.readNow = true;
    vi.setSystemTime(new Date((JSON.parse(kept.get("ozzie.proactive.schedule.v1")!) as { next_run_at: string }).next_run_at));
    await app.act(async () => { native.heard["ozzie:tick"]!({ payload: { at_ms: Date.now(), due: true, slept_ms: null } }); await tick(); });
    await until(app, () => native.calls.some(([c]) => c === "notify_sunday_attention"), 100);
    await pressIn(REWORD_LABEL.warmer);
    const sent = native.calls.filter(([c]) => c === "reword_draft").map(([, x]) => JSON.stringify(x));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("[Role]");
    expect(sent[0]).not.toContain("Loft");
  }, 120_000);

  // Then a room in the note's own words, which stops it here, or a name only native code knows (`then`): what is said of it depends on whether a first try had gone out.
  it.each([
    ["in its role's name goes again with a label (Codex review 50)", null, "names-changed", null, null],
    ["in its role's name after a first try went out goes again too", null, "names-changed-since", null, null],
    ["in its words is never sent", "Thank you", "names-changed", "A name was present in the draft request, so nothing was sent.", null],
    ["in its words after a first try went out isn't said to be unsent (Codex review 53)", "Thank you", "names-changed-since", "The AI couldn't be reached. Your draft is unchanged.", null],
    ["and native code then finds a name", null, "names-changed", "Nothing was sent; your draft is unchanged.", "name-present"],
    ["after a first try went out and native code then finds a name (Codex review 54)", null, "names-changed-since", "The AI couldn't be reached. Your draft is unchanged.", "name-present"],
  ])("a note already with native code when a check finds a room %s", async (_, room, code, said, then) => {
    vi.resetModules(); native.model = true; native.operations = true; const plain = Boolean(room ?? then), role = plain ? "Greeter" : `${ONLY_THERE.room} Host`; native.ownRole = plain ? null : role;
    native.reworded = "Hi [Volunteer A],\n\nCould you help as [Role]? No pressure.\n\nThank you,\n[Your name]";
    const app = await oneService();
    const { PREPARE_NOTE, REWORD_LABEL } = await import("../src/sunday-page.js");
    const pressIn = async (label: string, within: Node = dom.root as unknown as Node) => {
      const b = all(within as unknown as { childNodes: unknown[] }).filter(n => n.tagName === "BUTTON" && n.textContent === label).at(-1)!;
      await app.act(async () => { dom.press(b as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await app.settle();
    };
    await go(app, "Services");
    const card = () => nodes().find(n => n.tagName === "ARTICLE" && n.textContent.includes(role) && n.textContent.includes("still needs"))!;
    if (all(card() as { childNodes: unknown[] }).some(n => n.tagName === "BUTTON" && n.textContent === "See who could help")) await pressIn("See who could help", card());
    await pressIn(PREPARE_NOTE, card());
    let refuse = () => {};
    native.rewordHold = () => new Promise<void>((_, no) => { refuse = () => no(code); }).catch(e => { if (then) native.rewordHold = () => Promise.reject(then); throw e; });
    await pressIn(REWORD_LABEL.warmer);
    const sent = () => native.calls.filter(([c]) => c === "reword_draft").map(([, x]) => JSON.stringify(x));
    expect(sent()).toHaveLength(1);
    native.ownRole = null; native.ownNames = !plain; native.roomThere = room; native.readNow = true;
    const checks = () => native.calls.filter(([c]) => c === "check_sunday").length, before = checks();
    vi.setSystemTime(new Date((JSON.parse(kept.get("ozzie.proactive.schedule.v1")!) as { next_run_at: string }).next_run_at));
    await app.act(async () => { native.heard["ozzie:tick"]!({ payload: { at_ms: Date.now(), due: true, slept_ms: null } }); await tick(); });
    // (A room alone is no news, so there is no notice then.)
    await until(app, () => plain ? checks() > before : native.calls.some(([c]) => c === "notify_sunday_attention"), 100);
    if (plain) await app.settle();
    await app.act(async () => { refuse(); await tick(); });
    if (said) {
      await until(app, () => dom.root.textContent.includes(said), 200);
      expect(sent()).toHaveLength(then ? 2 : 1);
      expect(/nothing was sent/i.test(dom.root.textContent)).toBe(code === "names-changed");
      return;
    }
    await until(app, () => sent().length > 1, 200);
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toContain("[Role]");
    expect(sent()[1]).not.toContain("Loft");
  }, 120_000);

  const QUESTION = `Could the ${ONLY_THERE.role} team meet in ${ONLY_THERE.room} with ${ONLY_THERE.person} next week?`;
  /** Nothing of the names only the uncounted check holds left this Mac, or was kept in what happened or a copy. */
  const nothingNamed = (sent: unknown[]) => {
    const out = JSON.stringify([sent, native.calls.filter(([c]) => /^(?:agent_step|ledger_|share_last|save_shortcuts)/u.test(c))]);
    for (const word of ["Candle", "Lighter", "Loft", "Chapel", "Juniper", "Fallowmere"]) expect(out, word).not.toContain(word);
  };
  it("a question naming a role, a room or a person only a passed service's check holds sends labels, never their names", async () => {
    vi.resetModules(); native.model = true; native.ownNames = true; native.sharing = true; native.shortcuts = true;
    const { app } = await twoServices();
    native.nextFor = { "1500": null, "1700": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await waitFor(app, "Ozzie is waiting for the next Sunday Morning plan in Planning Center.", 200);
    await readNow(app, "92902197", "94000001");
    const sent = await ask(app, QUESTION);
    nothingNamed(sent);
    expect(sent[0]!.messages.find(m => m.role === "user")!.content).toMatch(/Could the \[Role \d+\] team meet in \[Room \d+\] with \[Person \d+\] next week/u);
  }, 180_000);

  it("the same while the first service's next plan is read: what the check left behind named is still never sent", async () => {
    vi.resetModules(); native.model = true; native.ownNames = true; native.sharing = true; native.shortcuts = true;
    const { app, youth } = await twoServices();
    let next = () => {};
    native.checkHoldFor = { plan: NEXT_SUNDAY.id, hold: new Promise<void>(r => { next = r; }) };
    native.next = NEXT_SUNDAY; native.daysOn = DAYS_ON;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    try {
      await until(app, () => checked().includes(NEXT_SUNDAY.id), 150);
      await until(app, () => badge() === youth);
      const sent = await ask(app, QUESTION);
      nothingNamed(sent);
      expect(sent[0]!.messages.find(m => m.role === "user")!.content).toMatch(/Could the \[Role \d+\] team meet in \[Room \d+\] with \[Person \d+\] next week/u);
    } finally { next(); }
  }, 180_000);

  /** Types a question and sends it, with a model set up; what the page says then. */
  async function typed(app: Mounted, question: string) {
    if (!nodes().some(n => n.getAttribute?.("id") === "ask-input")) await press(app, "Ask Ozzie");
    const props = (n: Node) => { const r = n as unknown as Record<string, Record<string, (e: unknown) => void>>; return r[Object.keys(r).find(k => k.startsWith("__reactProps$"))!]!; };
    await app.act(async () => { props(nodes().find(n => n.getAttribute?.("id") === "ask-input")!).onChange!({ target: { value: question } }); await tick(); });
    const form = nodes().find(n => n.tagName === "FORM" && all(n as { childNodes: unknown[] }).some(x => x.getAttribute?.("id") === "ask-input"))!;
    await app.act(async () => { props(form).onSubmit!({ preventDefault() {} }); await tick(); });
    await app.settle(60);
    return dom.seen();
  }
  const WAITS = "Ozzie is waiting for the next Sunday Morning plan in Planning Center.", YOUTH_WAITS = "Ozzie is waiting for the next Youth Night plan in Planning Center.";
  /** Said of a service nothing was ever read of: untrue of one that has passed. */
  const NOT_YET_READ = /hasn't been checked yet|Nothing has been checked yet|hasn't read that service/u;

  it("a passed service is said to be waiting for its next plan before Planning Center has said whether there is one, and when Ozzie is opened again with nothing read", async () => {
    native.model = true;
    const app = await oneService();
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    // (`next_plan` never answers.)
    const says = async (now: Mounted) => {
      await wait(now, 2000);
      for (const page of ["Today", "Services"]) {
        await go(now, page);
        expect(dom.seen(), page).toContain(WAITS);
        expect(dom.seen(), page).not.toMatch(NOT_YET_READ);
        expect(dom.seen(), page).not.toMatch(CLEAR);
        expect(dom.seen(), page).not.toMatch(GAPS);
      }
      await press(now, "Ask Ozzie");
      expect(dom.seen()).toContain(WAITS);
      expect(dom.seen()).not.toMatch(NOT_YET_READ);
      expect(await typed(now, "What still needs a decision for this Sunday?")).not.toMatch(NOT_YET_READ);
      expect(native.steps).toEqual([]);
    };
    await says(app);
    // Opened again with no saved check, and Planning Center not answering: known only by what was kept of the plan's day.
    native.recordings = []; native.checkFailsFor = "92902197";
    await unmount!(); vi.resetModules();
    await says(await launch());
  }, 180_000);

  it("a question naming a service that has passed says that service's own waiting line, sends nothing, and never says it wasn't read: the first, then another", async () => {
    vi.resetModules(); native.model = true;
    const { app } = await twoServices();
    native.nextFor = { "1500": NEXT_SUNDAY, "1700": null }; native.daysOn = DAYS_ON;
    delete native.nextFor["1500"];
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await readNow(app, "92902197", "94000001");
    // (Its next plan hasn't been answered for.) Youth Night still counts, so Ask has a check to read.
    let said = await typed(app, "Is Sunday Morning covered?");
    expect(said).toContain(WAITS);
    expect(said).not.toMatch(NOT_YET_READ);
    expect(native.steps).toEqual([]);
    // Nor is its name in what happened, or in anything sent out.
    expect(JSON.stringify(native.calls.filter(([c]) => /^(?:ledger_|share_last|save_shortcuts)/u.test(c)))).not.toContain("Sunday Morning");
    native.nextFor["1500"] = NEXT_SUNDAY;
    vi.setSystemTime(new Date("2026-11-26T15:00:00Z"));
    await until(app, () => checked().includes(NEXT_SUNDAY.id), 200);
    await readNow(app, NEXT_SUNDAY.id, "94000001");
    said = await typed(app, "Is Youth Night covered?");
    expect(said).toContain(YOUTH_WAITS);
    expect(said).not.toMatch(NOT_YET_READ);
    expect(native.steps).toEqual([]);
  }, 180_000);

  it("Ask still reads the check when another service stands for the first, and when the first counts again", async () => {
    vi.resetModules(); native.model = true;
    const { app } = await twoServices();
    /** The open roles the AI was given for its last question: only a read that was let through gives any. */
    const needs = async () => { const sent = await ask(app, "What still needs a decision?"); await wait(app, 1000); return (toolResult(native.steps.at(-1)!, "sunday.open_needs")?.["needs"] as unknown[] | undefined)?.length ?? `refused: ${JSON.stringify(sent.at(-1)!.messages.at(-1))}`; };
    expect(await needs()).toBeGreaterThan(0);
    native.daysOn = DAYS_ON;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await readNow(app, "92902197", "94000001");
    expect(await needs()).toBeGreaterThan(0);
    native.nextFor = { "1500": NEXT_SUNDAY, "1700": null };
    vi.setSystemTime(new Date("2026-11-26T15:00:00Z"));
    await until(app, () => checked().includes(NEXT_SUNDAY.id), 200);
    await readNow(app, NEXT_SUNDAY.id, "94000001");
    expect(await needs()).toBeGreaterThan(0);
  }, 180_000);

  it("Ask Ozzie to look at who could help on a passed first service's card reads that service's own check, its names still masked", async () => {
    vi.resetModules();
    native.operations = true; native.ownNames = true;
    let app = await oneService();
    native.model = true;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await unmount!(); vi.resetModules();
    app = await launch();
    await readNow(app, "92902197");
    const { LOOK_BUTTON, LOOK_TITLE } = await import("../src/sunday-page.js");
    const card = () => nodes().find(n => n.tagName === "ARTICLE" && n.textContent.includes(`${ONLY_THERE.role} still needs`))!;
    const pressCard = async (label: string) => {
      const b = all(card() as { childNodes: unknown[] }).find(n => n.tagName === "BUTTON" && n.textContent === label);
      if (!b) throw new Error(`no "${label}" in ${card().textContent}`);
      await app.act(async () => { dom.press(b as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await app.settle();
    };
    if (all(card() as { childNodes: unknown[] }).some(n => n.tagName === "BUTTON" && n.textContent === "See who could help")) await pressCard("See who could help");
    await pressCard(LOOK_BUTTON);
    await waitFor(app, LOOK_TITLE);
    expect(card().textContent).toMatch(new RegExp(`${ONLY_THERE.role} at 9:30 AM on November 22 still needs`, "u"));
    const help = toolResult(native.steps.at(-1)!, "sunday.who_could_help")!;
    expect((help["times"] as { time: { starts_at: string } }[]).map(t => t.time.starts_at)).toEqual([expect.stringMatching(/^2026-11-22T09:30/u)]);
    nothingNamed(native.steps);
  }, 180_000);

  it("with one service left to count, Today speaks of that service's own day, never of all of them", async () => {
    vi.resetModules(); native.covered = ["94000001"];
    const app = await oneService();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    native.nextFor = { "1500": null, "1700": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await waitFor(app, WAITS, 200);
    await readNow(app, "92902197", "94000001");
    expect(badge()).toBe(0);
    expect(dom.seen()).not.toMatch(/Nothing needs a decision across/u);
    await go(app, "Today");
    expect(dom.seen()).toContain("Nothing on Wednesday needs a decision.");
    expect(dom.seen()).not.toContain("Nothing in your services needs a decision.");
    // A decision there is Wednesday's too.
    native.covered = [];
    await readNow(app, "92902197", "94000001");
    await go(app, "Today");
    expect(dom.seen()).toContain(`Wednesday has ${badge()} thing`);
    expect(dom.seen()).not.toContain("Your services have");
  }, 180_000);

  it("opened again while its sign-in is checked, another service's saved check is never put where the first service's belongs", async () => {
    native.savedOwn = true;
    vi.resetModules();
    const { app } = await twoServices();
    // The first service has moved on to a plan with no saved check; the newest one kept is Youth Night's.
    native.next = NEXT_SUNDAY; native.checkFailsFor = NEXT_SUNDAY.id;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await until(app, () => checked().includes(NEXT_SUNDAY.id), 150);
    native.recordings = [...native.recordings.filter(r => r.plan_id === "94000001"), ...native.recordings.filter(r => r.plan_id !== "94000001")];
    expect(native.recordings[0]!.plan_id).toBe("94000001");
    await unmount!(); vi.resetModules();
    let answer = () => {};
    native.savedHold = new Promise<void>(r => { answer = r; });
    try {
      const again = await launch();
      await wait(again, 1000);
      for (const page of ["Today", "Services"]) {
        await go(again, page);
        expect(dom.seen(), page).not.toContain("Greeter");
        expect(dom.seen(), page).not.toContain("Saved copy");
      }
      expect(badge()).toBe(0);
    } finally { answer(); native.savedHold = null; }
  }, 180_000);

  it("with nothing of the first service held, another service's check still counts everywhere the Services page shows it, and nothing is called clear", async () => {
    const { app, youth } = await twoServices();
    // The first service's saved copy is on screen when the saved checks are deleted: nothing of it is left to show.
    await go(app, "Services");
    await press(app, "Show the last saved check");
    let read = () => {};
    native.checkHold = new Promise<void>(r => { read = r; });
    try {
      await go(app, "Settings");
      await press(app, "Delete saved checks");
      await press(app, "Yes, delete");
      await go(app, "Services");
      expect(dom.seen()).toContain("Sunday Morning hasn't been checked yet.");
      expect(dom.seen()).toContain("Greeter still needs");
      expect(dom.seen()).not.toContain("across 2 services");
      expect(badge()).toBe(youth);
      await go(app, "Today");
      expect(dom.seen()).toContain(`Wednesday has ${youth} thing`);
      expect(dom.seen()).not.toMatch(CLEAR);
      expect(native.calls.filter(([c]) => c === "remember_watched_services").at(-1)![1].names).toEqual(expect.arrayContaining(["Sunday Morning", "Youth Night"]));
    } finally { native.checkHold = null; read(); }
  }, 180_000);

  it("a service not read yet is never counted in what the Services page says across services", async () => {
    vi.resetModules(); native.covered = ["92902197"];
    const { app } = await (async () => { const app = await oneService(); native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT); return { app }; })();
    native.checkFailsFor = "94000001";
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await until(app, () => checked().includes("94000001"));
    await wait(app, 1000);
    expect(dom.seen()).toContain("Youth Night hasn't been checked yet.");
    expect(dom.seen()).not.toContain("across 2 services");
    native.checkFailsFor = null;
    await readNow(app, "94000001");
    expect(dom.seen()).toContain("across 2 services");
  }, 180_000);

  it("left open, each check's brief is calculated once a minute, however many services share the day's rooms", async () => {
    vi.resetModules(); native.sameDay = true; native.operations = true; native.readNow = true; native.third = true;
    const { app } = await twoServices();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT, SATURDAY_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Saturday Night");
    await press(app, "Watch Saturday Night");
    const PLANS = ["92902197", "94000001", "95000001"];
    vi.setSystemTime(new Date("2026-11-20T15:59:58Z"));
    await readNow(app, ...PLANS);
    await go(app, "Today");
    vi.setSystemTime(new Date("2026-11-20T16:01:02Z"));
    await wait(app, 3000);
    const count = badge();
    expect(count).toBeGreaterThan(0);
    const during = async (seconds: number) => { native.briefs = {}; for (let i = 0; i < seconds; i++) await wait(app, 1000); return PLANS.map(p => native.briefs[p] ?? 0); };
    // The rest of this minute, and the next one.
    expect(await during(20)).toEqual([0, 0, 0]);
    vi.setSystemTime(new Date("2026-11-20T16:02:01Z"));
    expect(await during(20)).toEqual([1, 1, 1]);
    expect(badge()).toBe(count);
  }, 240_000);

  it("with the service passed, its check's follow-ups stop counting when the Services page says that check is out of date, not later", async () => {
    vi.resetModules(); native.operations = true; native.calendarFirst = true; native.readNow = true;
    const app = await oneService();
    native.next = null;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await waitFor(app, WAITS, 200);
    await readNow(app, "92902197");
    const read = Date.parse(native.recordings[0]!.completed_at);
    // Calendar was read ten seconds before People: before half an hour has gone by, half an hour after it alone, and once Ozzie has checked again.
    for (const [after, says] of [[29 * 60_000, true], [30 * 60_000 - 5000, false], [31 * 60_000, true]] as const) {
      vi.setSystemTime(new Date(read + after));
      await wait(app, 1000);
      await go(app, "Services");
      expect(dom.seen().includes("Follow-up needs an owner"), `Services at ${after}`).toBe(says);
      expect(badge(), `the count at ${after}`).toBe(says ? FOLLOW_UPS : 0);
      await go(app, "Today");
      expect(dom.seen().includes(FOLLOW_UP), `Today at ${after}`).toBe(says);
    }
  }, 120_000);

  it("a saved copy of a passed service's check counts no follow-ups", async () => {
    native.operations = true; native.savedOwn = true;
    const app = await oneService();
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Services");
    await press(app, "Show the last saved check");
    expect(dom.seen()).toContain("Saved copy of the check from");
    expect(badge()).toBe(0);
    await go(app, "Today");
    expect(dom.seen()).not.toContain(FOLLOW_UP);
    expect(dom.seen()).not.toMatch(CLEAR);
    // Its own live check counts them again.
    await readNow(app, "92902197");
    expect(badge()).toBe(FOLLOW_UPS);
  }, 120_000);

  async function closeAsk(app: Mounted) {
    const close = nodes().find(n => n.tagName === "BUTTON" && n.getAttribute?.("aria-label") === "Close Ask Ozzie") as unknown as Parameters<typeof dom.press>[0];
    await app.act(async () => { dom.press(close); await tick(); });
    await app.settle();
  }
  /** Every page says the plan just chosen in Settings isn't read yet: never that a next one is waited for, nor the old plan's cards. */
  async function chosenUnread(app: Mounted, name: string | null = null) {
    expect(badge()).toBe(0);
    for (const page of ["Today", "Services"]) {
      await go(app, page);
      expect(dom.seen(), page).toContain("hasn't been checked yet");
      expect(dom.seen(), page).not.toContain("Ozzie is waiting for");
      expect(dom.seen(), page).not.toContain("Greeter");
      expect(dom.seen(), page).not.toMatch(CLEAR);
    }
    await press(app, "Ask Ozzie");
    expect(dom.seen()).toContain("Nothing has been checked yet");
    expect(dom.seen()).not.toContain("Ozzie is waiting for");
    if (name) expect(dom.seen()).not.toContain(`next ${name} plan`);
    await closeAsk(app);
  }
  it("a plan whose number is typed in Settings after the watched one has passed isn't read yet, and each digit on the way says the same", async () => {
    const app = await oneService();
    native.next = null;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await waitFor(app, WAITS, 200);
    const type = async (value: string) => {
      await go(app, "Settings");
      const label = nodes().find(n => n.tagName === "LABEL" && n.textContent === "Plan ID")!;
      const input = nodes().find(n => n.getAttribute?.("id") === (label as unknown as { getAttribute(k: string): string | null }).getAttribute("for"))! as unknown as Record<string, { onChange(e: unknown): void }>;
      await app.act(async () => { input[Object.keys(input).find(k => k.startsWith("__reactProps$"))!]!.onChange({ target: { value } }); await tick(); });
    };
    // Typed over the old number: each part of it on the way is no plan Ozzie knows, so nothing changes until it is read.
    for (const part of ["9", "93", NEXT_SUNDAY.id]) { await type(part); await chosenUnread(app); }
    await readNow(app, NEXT_SUNDAY.id);
    expect(badge()).toBeGreaterThan(0);
    // One typed while the check on screen is still ahead leaves that check there until the new one is read, as before.
    const count = badge();
    for (const part of ["9", "94"]) { await type(part); await go(app, "Today"); expect(badge()).toBe(count); expect(dom.seen()).not.toContain("Ozzie is waiting for"); }
  }, 180_000);

  it("what Ozzie knows of one service's next plan is never said of the service chosen after it, nor is an answer that comes later", async () => {
    const reactProps = (node: Node) => (node as unknown as Record<string, { onChange(e: unknown): void }>)[Object.keys(node).find(k => k.startsWith("__reactProps$"))!]!;
    const app = await oneService();
    native.next = null;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Today");
    await waitFor(app, WAITS, 200);
    /** Another service chosen in Settings, and its plan. */
    const choose = async (value: string, date: string) => {
      await go(app, "Settings");
      await app.settle();
      await app.act(async () => { reactProps(nodes().find(n => n.tagName === "SELECT")!).onChange({ target: { value } }); await tick(); });
      await app.settle();
      const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(date))!;
      await app.act(async () => { reactProps(all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!).onChange({}); await tick(); });
      await app.settle();
    };
    await choose("1700", "December 2");
    // Its plan is ahead and not read yet: it waits for nothing, and the passed Sunday's cards aren't its own.
    await chosenUnread(app, "Youth Night");
    // Back to the passed Sunday, asked about again; the answer comes once Youth Night is watched instead.
    let answer: (plan: unknown) => void = () => undefined;
    native.next = new Promise(r => { answer = r; });
    const asked = () => native.calls.filter(([c]) => c === "next_plan").length, before = asked();
    await choose("1500", "November 22");
    vi.setSystemTime(new Date("2026-11-23T17:00:00Z"));
    await until(app, () => asked() > before, 150);
    await choose("1700", "December 2");
    const settingsKept = () => kept.get("ozzie.settings.v1"), day = kept.get("ozzie.watched-day.v1"), had = settingsKept();
    await app.act(async () => { answer(NEXT_SUNDAY); await tick(); });
    await wait(app, 3000);
    expect(settingsKept()).toBe(had);
    expect(kept.get("ozzie.watched-day.v1")).toBe(day);
    await go(app, "Today");
    expect(dom.seen()).not.toContain("Moved on to");
  }, 180_000);

  it("with the first service's next plan unread and another service passed, Ask says what is being read, never only that the other one waits", async () => {
    vi.resetModules(); native.model = true;
    const { app } = await twoServices();
    native.nextFor = { "1500": NEXT_SUNDAY, "1700": null }; native.daysOn = DAYS_ON;
    let next = () => {};
    native.checkHoldFor = { plan: NEXT_SUNDAY.id, hold: new Promise<void>(r => { next = r; }) };
    try {
      vi.setSystemTime(new Date("2026-11-26T15:00:00Z"));
      await until(app, () => checked().includes(NEXT_SUNDAY.id), 200);
      await press(app, "Ask Ozzie");
      expect(dom.seen()).toContain("Ozzie is checking Planning Center now");
      const intro = () => nodes().find(n => n.getAttribute?.("id") === "ask-input") && dom.seen();
      expect(intro()).toContain("Sunday Morning hasn't been checked yet.");
      const said = await typed(app, "What still needs a decision?");
      expect(said.split("Sunday Morning hasn't been checked yet").length).toBeGreaterThan(1);
      // (The other one was read: never that nothing was.)
      expect(said).not.toMatch(/Nothing has been checked yet|hasn't read anything/u);
      expect(native.steps).toEqual([]);
      await go(app, "Services");
      // Where that service is shown, its own line still is.
      expect(dom.seen()).toContain(YOUTH_WAITS);
      await go(app, "Today");
      expect(dom.seen()).toContain(CHECKING);
      // (Its card; the briefing lists every service's own line.)
      expect(dom.seen()).toContain("Sunday hasn't been checked yet.");
      expect(dom.seen()).not.toContain("Waiting for a plan");
    } finally { native.checkHoldFor = null; next(); }
  }, 180_000);

  it("with the first service passed and another's coming plan unread, Today and Ask say that one isn't checked, never only that the first one waits", async () => {
    vi.resetModules(); native.model = true;
    const app = await oneService();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT); native.checkFailsFor = "94000001"; native.nextFor = { "1500": null };
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await waitFor(app, WAITS, 200);
    await go(app, "Today");
    // (Its card; the briefing lists every service's own line.)
    expect(dom.seen()).toContain("Wednesday hasn't been checked yet.");
    expect(dom.seen()).not.toContain("Waiting for a plan");
    expect(dom.button("Open Services")).toBeTruthy();
    await go(app, "What happened");
    await press(app, "Ask Ozzie");
    // Both, each by its own line: never the waiting line alone, nor that nothing was read when the first one was.
    const both = `${WAITS} Youth Night hasn't been checked yet.`;
    expect(dom.seen()).toContain(both);
    const said = await typed(app, "What still needs a decision?");
    expect(said.slice(said.lastIndexOf("What still needs a decision?"))).toContain(both);
    expect(said).not.toMatch(/Nothing has been checked yet|hasn't read anything/u);
    expect(native.steps).toEqual([]);
    // Each one's own line where it is shown.
    await go(app, "Services");
    expect(dom.seen()).toContain(WAITS);
    expect(dom.seen()).toContain("Youth Night hasn't been checked yet.");
  }, 180_000);

  it("signed out, no service is said to wait for its next plan, the first or another, since nothing is asked for", async () => {
    vi.resetModules(); native.model = true;
    const { app } = await twoServices();
    native.nextFor = { "1500": null, "1700": null };
    vi.setSystemTime(new Date("2026-11-26T15:00:00Z"));
    await waitFor(app, YOUTH_WAITS, 200);
    native.status = { ...CONNECTED, state: "disconnected", organization: ORG };
    await unmount!(); vi.resetModules();
    const again = await launch();
    await wait(again, 2000);
    for (const page of ["Today", "Services"]) {
      await go(again, page);
      expect(dom.seen(), page).not.toContain("Ozzie is waiting for");
      expect(dom.seen(), page).not.toMatch(CLEAR);
    }
    await press(again, "Ask Ozzie");
    expect(dom.seen()).not.toContain("Ozzie is waiting for");
    expect(await typed(again, "Is Youth Night covered?")).not.toContain("Ozzie is waiting for");
  }, 180_000);

  it("Keep services covered's fresh report about the service still to come shows on Today, and nothing is noticed of the passed one", async () => {
    const two = await twoServices(), { youth } = two;
    const { defaultPlan, TEMPLATES } = await import("../../../core/src/harness/responsibilities.js");
    native.nextFor = { "1500": null, "1700": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await waitFor(two.app, WAITS, 200);
    const now = new Date().toISOString();
    native.status = { ...CONNECTED, scopes: "services-and-operations" };
    native.jobs = [{ ...defaultPlan("keep-sunday-covered", now, "America/New_York"), id: "00000000-0000-4000-8000-000000000079", title: TEMPLATES["keep-sunday-covered"].title, skill_id: TEMPLATES["keep-sunday-covered"].skill_id,
      status: "active", created_at: now, confirmed_at: now, runs: [], open_run: null } as never];
    await unmount!(); vi.resetModules();
    const app = await launch();
    await readNow(app, "92902197", "94000001");
    const run = async () => {
      await go(app, "Keeping watch");
      const checkNow = nodes().filter(n => n.tagName === "BUTTON" && n.textContent === "Check now").at(-1) as unknown as Parameters<typeof dom.press>[0];
      const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length, before = ended();
      await app.act(async () => { dom.press(checkNow); await tick(); });
      await until(app, () => ended() > before, 60);
      await app.settle();
    };
    await run();
    await go(app, "Today");
    expect(badge()).toBe(youth + FOLLOW_UPS);
    // Folded into the service's own card, as one service's always is.
    expect(dom.seen()).toContain("while keeping an eye on your services");
    // The first one's next plan is found and can't be read: the service still to come is all that counts, and so is its report.
    native.nextFor["1500"] = NEXT_SUNDAY; native.daysOn = DAYS_ON; native.checkFailsFor = NEXT_SUNDAY.id;
    vi.setSystemTime(new Date("2026-11-23T16:10:00Z"));
    await until(app, () => checked().includes(NEXT_SUNDAY.id), 200);
    await wait(app, 1000);
    await go(app, "Today");
    expect(dom.seen()).toContain(`Wednesday has ${youth} thing`);
    expect(dom.seen()).toContain("while keeping an eye on your services");
    // Both passed: that same report is about neither.
    vi.setSystemTime(new Date("2026-11-26T15:00:00Z"));
    await wait(app, 3000);
    expect(dom.seen()).not.toContain("while keeping an eye on your services");
  }, 240_000);

  it("while the first service's next plan can't be read, Ask's suggestions still move on from a role settled on the other service", async () => {
    vi.resetModules(); native.model = true;
    const { app } = await twoServices();
    native.nextFor = { "1500": null, "1700": null }; native.daysOn = DAYS_ON; native.checkFailsFor = NEXT_SUNDAY.id;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await readNow(app, "94000001");
    native.nextFor["1500"] = NEXT_SUNDAY;
    vi.setSystemTime(new Date("2026-11-23T16:10:00Z"));
    await until(app, () => checked().includes(NEXT_SUNDAY.id), 200);
    await wait(app, 1000);
    const suggested = () => /Who could cover ([^?]+)\?/u.exec(dom.seen())?.[1];
    await press(app, "Ask Ozzie");
    expect(suggested()).toBe("Greeter");
    await closeAsk(app);
    // Settled by the person on that service's own card.
    await go(app, "Services");
    const props = (n: Node) => { const r = n as unknown as Record<string, Record<string, (e: unknown) => void>>; return r[Object.keys(r).find(k => k.startsWith("__reactProps$"))!]!; };
    const card = () => nodes().find(n => n.tagName === "ARTICLE" && n.textContent.includes("Greeter still needs"))!;
    const inCard = () => all(card() as unknown as { childNodes: unknown[] });
    await app.act(async () => { dom.press(inCard().find(n => n.tagName === "BUTTON" && n.textContent === "Covered outside Planning Center") as unknown as Parameters<typeof dom.press>[0]); await tick(); });
    const form = inCard().find(n => n.tagName === "FORM" && n.textContent.includes("Mark it covered"))!;
    await app.act(async () => { props(all(form as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!).onChange!({ target: { value: "Parent covering" } }); await tick(); });
    await app.act(async () => { props(form).onSubmit!({ preventDefault() {} }); await tick(); });
    await app.settle();
    await press(app, "Ask Ozzie");
    expect(suggested()).toBe("Nursery");
  }, 180_000);

  it("on a phone, a note being written on another service's row stays while the first service's next plan is read and its check comes", async () => {
    vi.resetModules();
    await twoServices();
    await unmount!(); vi.resetModules();
    const { markPhone } = await import("../src/phone.js");
    const root = { classList: { add: () => {} } };
    markPhone(root, { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 });
    const reactProps = (n: Node) => { const r = n as unknown as Record<string, Record<string, (e: unknown) => void>>; return r[Object.keys(r).find(k => k.startsWith("__reactProps$"))!]!; };
    let next = () => {}, planned: (plan: unknown) => void = () => undefined;
    try {
      const app = await launch();
      native.nextFor = { "1500": new Promise(r => { planned = r; }), "1700": null }; native.daysOn = DAYS_ON;
      vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
      const before = checked().length;
      await until(app, () => checked().slice(before).includes("94000001"), 200);
      await wait(app, 2000);
      native.checkHoldFor = { plan: NEXT_SUNDAY.id, hold: new Promise<void>(r => { next = r; }) };
      await app.act(async () => { planned(NEXT_SUNDAY); await tick(); });
      await until(app, () => checked().includes(NEXT_SUNDAY.id));
      // Youth Night's open role, as a sheet, and a note begun there.
      expect(dom.seen()).toContain(CHECKING);
      const row = nodes().find(n => n.tagName === "LI" && (n.getAttribute?.("class") ?? "").startsWith("phone-row") && n.textContent.includes("Greeter"))!;
      await app.act(async () => { dom.press(all(row as unknown as { childNodes: unknown[] }).find(n => n.tagName === "BUTTON") as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await app.settle();
      await press(app, "Draft a note");
      const chooses = nodes().find(n => n.tagName === "BUTTON" && (n.getAttribute?.("class") ?? "") === "phone-to-pick");
      if (chooses) { await app.act(async () => { dom.press(chooses as unknown as Parameters<typeof dom.press>[0]); await tick(); }); await app.settle(); }
      await press(app, "Change the wording");
      const words = "Could you greet on Wednesday? Written by hand.";
      const note = () => nodes().find(n => n.tagName === "TEXTAREA" && n.getAttribute?.("id") !== "ask-input");
      await app.act(async () => { reactProps(note()!).onChange!({ target: { value: words } }); await tick(); });
      expect(reactProps(note()!)["value"]).toBe(words);
      native.checkHoldFor = null; next();
      await wait(app, 5000);
      expect(note() && reactProps(note()!)["value"]).toBe(words);
      expect(dom.seen()).not.toContain(CHECKING);
    } finally { native.checkHoldFor = null; next(); markPhone(root, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 }); }
  }, 180_000);

  /** A job of this kind on this Mac, already started. */
  async function job(template: "morning-briefing" | "keep-sunday-covered") {
    const { defaultPlan, TEMPLATES } = await import("../../../core/src/harness/responsibilities.js");
    const now = new Date().toISOString();
    return { ...defaultPlan(template, now, "America/New_York"), id: "00000000-0000-4000-8000-000000000081", title: TEMPLATES[template].title, skill_id: TEMPLATES[template].skill_id,
      status: "active", created_at: now, confirmed_at: now, runs: [], open_run: null } as never;
  }
  it("a job never says nothing needs a decision while another service watched isn't read, and the briefing's preview says what Thursday's would", async () => {
    vi.resetModules(); native.covered = ["92902197"];
    let app = await oneService();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT); native.checkFailsFor = "94000001";
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await until(app, () => checked().includes("94000001"));
    const relaunch = async () => { await unmount!(); vi.resetModules(); app = await launch(); };
    native.jobs = [await job("morning-briefing")];
    await relaunch();
    await readNow(app, "92902197", "94000001");
    await go(app, "Today");
    await press(app, "Preview this briefing");
    const preview = () => nodes().find(n => n.getAttribute?.("aria-label") === "Briefing preview")!.textContent;
    expect(preview()).toContain("Youth Night hasn't been checked yet.");
    expect(preview()).not.toMatch(CLEAR);
    native.jobs = [await job("keep-sunday-covered")];
    await relaunch();
    await readNow(app, "92902197", "94000001");
    await go(app, "Keeping watch");
    const checkNow = nodes().filter(n => n.tagName === "BUTTON" && n.textContent === "Check now").at(-1) as unknown as Parameters<typeof dom.press>[0];
    const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length, before = ended();
    await app.act(async () => { dom.press(checkNow); await tick(); });
    await until(app, () => ended() > before, 60);
    await app.settle();
    expect(dom.seen()).not.toMatch(CLEAR);
    // Said as a job that can't call them covered is (noticed-group.tsx, by `unnumbered`), never as one that found nothing.
    const items = (JSON.parse(kept.get("ozzie.responsibilities.noticed.v1")!) as { items: Record<string, unknown>[] }).items;
    expect(items.find(i => i["template"] === "keep-sunday-covered")).toMatchObject({ decisions: 0, unnumbered: true });
  }, 240_000);

  /**
   * Every state the first service can be in (watched-state.ts), reached as a person would, against what each place says of
   * it: the sidebar's number, Today and its briefing, Services, Ask and its refusal, a job's run, and the copy for Siri.
   */
  const REACHED: Record<WatchedState, (app: Mounted) => Promise<Mounted>> = {
    counts: async app => app,
    example: async () => {
      native.checkFailsFor = "92902197"; native.recordings = [];
      await unmount!(); vi.resetModules();
      const again = await launch();
      await go(again, "Services"); await press(again, "See a fictional example");
      return again;
    },
    waiting: async app => { native.next = null; vi.setSystemTime(new Date("2026-11-23T15:00:00Z")); await waitFor(app, WAITS, 200); await readNow(app, "92902197"); return app; },
    passed: async app => { vi.setSystemTime(new Date("2026-11-23T15:00:00Z")); await waitFor(app, WAITS, 200); await readNow(app, "92902197"); return app; },
    "signed-out": async () => {
      native.next = null; vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
      native.status = { ...CONNECTED, state: "disconnected", organization: ORG };
      await unmount!(); vi.resetModules();
      const again = await launch();
      await wait(again, 2000);
      return again;
    },
    checking: async app => {
      native.next = NEXT_SUNDAY; native.daysOn = DAYS_ON; native.checkHoldFor = { plan: NEXT_SUNDAY.id, hold: new Promise<void>(() => {}) };
      vi.setSystemTime(new Date("2026-11-23T15:00:00Z")); await until(app, () => checked().includes(NEXT_SUNDAY.id), 200); return app;
    },
    unread: async app => {
      native.next = NEXT_SUNDAY; native.daysOn = DAYS_ON; native.checkFailsFor = NEXT_SUNDAY.id;
      vi.setSystemTime(new Date("2026-11-23T15:00:00Z")); await until(app, () => checked().includes(NEXT_SUNDAY.id), 200); await wait(app, 2000); return app;
    },
  };
  /** What each place says in that state: words it must hold, whether anything counts, and what a job run then finds (null: none can run). */
  const SAYS: Record<WatchedState, { count: boolean; today: string; services: string; ask: string; refused: string | null; job: { decisions: boolean; unnumbered: boolean } | null }> = {
    counts: { count: true, today: "Sunday has # things to decide.", services: "# things need a decision", ask: "Who could cover Greeter?", refused: null, job: { decisions: true, unnumbered: false } },
    example: { count: true, today: "Sunday has # things to decide.", services: "# things need a decision", ask: "Fictional example. Answers use invented data.", refused: null, job: null },
    waiting: { count: false, today: `Waiting for a planPlanning Center Services${WAITS}`, services: `Are your services covered?${WAITS}`, ask: WAITS, refused: WAITS, job: { decisions: false, unnumbered: true } },
    passed: { count: false, today: `Waiting for a planPlanning Center Services${WAITS}`, services: `Are your services covered?${WAITS}`, ask: WAITS, refused: WAITS, job: { decisions: false, unnumbered: true } },
    "signed-out": { count: false, today: "Connect Planning Center to see your Sunday", services: "Sunday hasn't been checked yet.", ask: "Nothing has been checked yet. Connect Planning Center in Settings", refused: "Ozzie hasn't read anything from Planning Center yet", job: null },
    checking: { count: false, today: CHECKING, services: CHECKING, ask: "Nothing has been checked yet. Ozzie is checking Planning Center now.", refused: "Ozzie hasn't read anything from Planning Center yet", job: null },
    unread: { count: false, today: "Sunday hasn't been checked yet.", services: "Sunday hasn't been checked yet.", ask: "Nothing has been checked yet. Check Planning Center on", refused: "Ozzie hasn't read anything from Planning Center yet", job: null },
  };
  const SERVICES_NAMED = "Is Youth Night covered, and Sunday Morning?";
  /** No request made since holds a name only the first service's check has, or a watched service's; how many were made. */
  const noRealName = (from: number) => {
    nothingNamed(native.steps.slice(from));
    const out = JSON.stringify(native.steps.slice(from));
    for (const name of ["Youth Night", "Sunday Morning"]) expect(out, name).not.toContain(name);
    return native.steps.length - from;
  };
  const openExample = async (app: Mounted) => { await go(app, "Services"); await press(app, "See a fictional example"); await wait(app, 1000); };
  /** Each question asked in turn, and that no request made for any of them held a real name; whether any was made. */
  const asksSafely = async (app: Mounted, questions: string[]) => {
    const from = native.steps.length;
    for (const question of questions) await typed(app, question);
    return noRealName(from);
  };
  /** The example is still answered about, by the AI. */
  const exampleAnswers = async (app: Mounted) => {
    expect(dom.seen()).toContain(EXAMPLE);
    expect(await asksSafely(app, ["What still needs a decision?"])).toBeGreaterThan(0);
  };
  it.each((Object.keys(REACHED) as WatchedState[]).filter(s => s !== "example"))("%s: with two services watched, no name Ozzie holds for the church is ever sent", async state => {
    vi.resetModules(); native.model = true; native.ownNames = true;
    const app = await REACHED[state]((await twoServices()).app);
    // (Signed out is a relaunch, with no check of the first service held: only the services' names are known then, and the
    // example can be opened.)
    await asksSafely(app, state === "signed-out" ? [SERVICES_NAMED] : [QUESTION, SERVICES_NAMED]);
    if (state !== "signed-out") return;
    await openExample(app);
    await asksSafely(app, [SERVICES_NAMED]);
    await exampleAnswers(app);
    await press(app, "Leave the example");
    await asksSafely(app, [SERVICES_NAMED]);
  }, 180_000);

  it.each(["checking", "unread"] as const)("%s, one service watched: what the check left behind named, and the service, are never sent from the fictional example", async state => {
    vi.resetModules(); native.model = true; native.ownNames = true; native.operations = true;
    const app = await REACHED[state](await oneService());
    await openExample(app);
    expect(await asksSafely(app, [QUESTION])).toBeGreaterThan(0);
    expect(await asksSafely(app, ["Is Sunday Morning covered?"])).toBe(0);
    await exampleAnswers(app);
    await press(app, "Leave the example");
    await asksSafely(app, [QUESTION]);
  }, 180_000);

  it("checks that land behind the fictional example, and a day that passes there: no name of theirs is sent while it is open, or after", async () => {
    vi.resetModules(); native.model = true; native.ownNames = true;
    await twoServices();
    native.checkFailsFor = "92902197"; native.recordings = [];
    await unmount!(); vi.resetModules();
    const app = await launch();
    await openExample(app);
    native.checkFailsFor = null;
    const land = async (at: string) => {
      const before = checked().length;
      vi.setSystemTime(new Date(at));
      await until(app, () => checked().slice(before).includes("92902197"));
      await wait(app, 1000);
    };
    for (const at of ["2026-11-20T17:00:00Z", "2026-11-23T15:00:00Z"]) {
      await land(at);
      // A role, a room and a person go as labels; a service of the church is none of the example's, so nothing is sent about it.
      expect(await asksSafely(app, [QUESTION])).toBeGreaterThan(0);
      expect(await asksSafely(app, [SERVICES_NAMED])).toBe(0);
      await exampleAnswers(app);
    }
    await press(app, "Leave the example");
    await asksSafely(app, [QUESTION, SERVICES_NAMED]);
  }, 180_000);

  it("the first service's name, learnt late: the other's is never sent before, nor its own after", async () => {
    vi.resetModules(); native.model = true;
    await twoServices();
    kept.set("ozzie.watched-day.v1", JSON.stringify({ ...JSON.parse(kept.get("ozzie.watched-day.v1")!) as object, service: null, names: {} }));
    // (Planning Center's list isn't read until it is asked for.)
    native.pick = null;
    await unmount!(); vi.resetModules();
    const app = await launch();
    await until(app, () => badge() > 0);
    await readNow(app, "92902197", "94000001");
    expect((JSON.parse(kept.get("ozzie.watched-day.v1")!) as { service: string | null }).service).toBeNull();
    expect(await asksSafely(app, ["Is Youth Night covered?"])).toBeGreaterThan(0);
    const told = () => native.calls.filter(([c]) => c === "remember_watched_services").at(-1)![1].names as string[];
    expect(new Set(told())).toEqual(new Set(["Youth Night"]));
    // (Two watched, by one name: native counts names only when told two.)
    expect(told()).toHaveLength(2);
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await go(app, "Settings");
    await press(app, "Watch another service");
    await until(app, () => (JSON.parse(kept.get("ozzie.watched-day.v1")!) as { service: string | null }).service === "Sunday Morning");
    expect(await asksSafely(app, [SERVICES_NAMED])).toBeGreaterThan(0);
    expect(new Set(told())).toEqual(new Set(["Sunday Morning", "Youth Night"]));
  }, 180_000);

  const propsOf = (n: Node) => { const r = n as unknown as Record<string, Record<string, (e: unknown) => void>>; return r[Object.keys(r).find(k => k.startsWith("__reactProps$"))!]!; };
  /** Types a service's number or a plan's into Settings' own fields. */
  const type = async (app: Mounted, field: "-st" | "-plan", value: string) => {
    await go(app, "Settings");
    await app.act(async () => { propsOf(nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith(field))!).onChange!({ target: { value } }); await tick(); });
    await app.settle();
  };
  /** Picks a service's plan from Settings' own lists. */
  const choose = async (app: Mounted, service: string, day: string) => {
    await go(app, "Settings");
    await app.act(async () => { propsOf(nodes().find(n => n.tagName === "SELECT")!).onChange!({ target: { value: service } }); await tick(); });
    await app.settle();
    const plan = nodes().find(n => n.tagName === "LABEL" && (n.textContent ?? "").includes(day))!;
    await app.act(async () => { propsOf(all(plan as unknown as { childNodes: unknown[] }).find(n => n.tagName === "INPUT")!).onChange!({}); await tick(); });
    await app.settle();
  };
  /** The services native was last told, each once. */
  const told = () => [...new Set(native.calls.filter(([c]) => c === "remember_watched_services").at(-1)![1].names as string[])].sort();
  /** No request made since holds a word of these; how many were made. */
  const without = (from: number, names: string[]) => {
    const out = JSON.stringify([native.steps.slice(from), native.jobRequests]);
    for (const name of names) expect(out, name).not.toContain(name);
    return native.steps.length - from;
  };
  const HELD_THERE = [ONLY_THERE.role, ONLY_THERE.room, ONLY_THERE.person];
  /** What a person changes of what is watched, the names held until the next check, and those held once it is in (none: one service, as always). */
  const CHANGED: Record<string, { change: (app: Mounted) => Promise<void>; held: string[]; read: string[]; after: string[] }> = {
    "another plan's number typed for the first service": { change: app => type(app, "-plan", "92909999"),
      held: ["Sunday Morning", "Youth Night"], read: ["92909999", "94000001"], after: ["Sunday Morning", "Youth Night"] },
    "a third service picked as the first": { change: app => choose(app, "1600", "November 25"),
      held: ["Saturday Night", "Sunday Morning", "Youth Night"], read: ["95000001", "94000001"], after: ["Saturday Night", "Youth Night"] },
    "a third service's numbers typed as the first": { change: async app => { await type(app, "-st", "1600"); await type(app, "-plan", "95000001"); },
      held: ["Sunday Morning", "Youth Night"], read: ["95000001", "94000001"], after: ["Youth Night"] },
    "the other service picked as the first": { change: app => choose(app, "1700", "December 2"),
      held: ["Sunday Morning", "Youth Night"], read: ["94000002"], after: [] },
    "the other service's numbers typed as the first": { change: async app => { await type(app, "-st", "1700"); await type(app, "-plan", "94000002"); },
      held: ["Sunday Morning", "Youth Night"], read: ["94000002"], after: [] },
    "the other service being stopped, its checks not gone yet": { change: async app => {
      native.serviceDeleteHold = new Promise<void>(() => {});
      await go(app, "Services"); await press(app, "Stop watching"); await press(app, "Yes, stop watching it");
    }, held: ["Sunday Morning", "Youth Night"], read: ["92902197"], after: ["Sunday Morning", "Youth Night"] },
  };
  it.each(Object.keys(CHANGED))("%s: a check still held keeps its service's name, and nothing it names is ever sent", async change => {
    vi.resetModules(); native.model = true; native.ownNames = true; native.third = true;
    const { app } = await twoServices(), { change: make, held, read, after } = CHANGED[change]!;
    await make(app);
    const asked = async (names: string[], more: string[]) => {
      const from = native.steps.length;
      for (const question of [...names.map(n => `What does ${n} need?`), ...(names.length > 1 ? [`Is ${names.join(" covered, and ")} covered?`] : []), ...more]) await typed(app, question);
      without(from, [...names, ...(more.length ? HELD_THERE : [])]);
    };
    await asked(held, [QUESTION]);
    expect(told()).toEqual(held);
    await readNow(app, ...read);
    await asked(after, read.includes("92902197") ? [QUESTION] : []);
    if (after.length > 1) expect(told()).toEqual(after);
  }, 240_000);

  it("a name only an old plan of another service held stays kept in once that plan's check is let go", async () => {
    vi.resetModules(); native.model = true; native.ownNamesOn = "94000001";
    const { app } = await twoServices();
    const LATER = planNext("94000003", "2026-12-09T19:00:00Z", ["2026-12-09T14:30:00Z"]), LAST = planNext("94000004", "2026-12-16T19:00:00Z", ["2026-12-16T14:30:00Z"]);
    native.daysOn = { ...DAYS_ON, "94000003": 14, "94000004": 21 };
    for (const [now, next] of [["2026-11-27T15:00:00Z", NEXT_YOUTH], ["2026-12-03T15:00:00Z", LATER], ["2026-12-10T15:00:00Z", LAST]] as const) {
      native.nextFor = { "1500": null, "1700": next };
      vi.setSystemTime(new Date(now));
      await go(app, "Services");
      await until(app, () => checked().includes(next.id), 200);
      await wait(app, 2000);
    }
    const from = native.steps.length;
    await typed(app, QUESTION); await typed(app, "What still needs a decision?");
    expect(without(from, HELD_THERE)).toBeGreaterThan(0);
  }, 240_000);

  it("with another plan's number typed, no way to the AI holds a name: a question and those after it, who could help, a note reworded and a job's write-up", async () => {
    vi.resetModules(); native.ownNames = true; native.third = true;
    native.jobs = [await job("keep-sunday-covered")];
    await twoServices();
    native.model = true;
    await unmount!(); vi.resetModules();
    const app = await launch();
    await readNow(app, "92902197", "94000001");
    await type(app, "-plan", "92909999");
    const { LOOK_BUTTON, LOOK_TITLE, PREPARE_NOTE, REWORD_LABEL } = await import("../src/sunday-page.js");
    const names = ["Sunday Morning", "Youth Night", ...Object.values(nov22Capture().names)], from = native.steps.length;
    const pressLast = async (label: string | RegExp, within: Node = dom.root as unknown as Node) => {
      const b = all(within as unknown as { childNodes: unknown[] }).filter(n => n.tagName === "BUTTON" && (typeof label === "string" ? n.textContent === label : label.test(n.textContent))).at(-1);
      if (!b) throw new Error(`no ${String(label)} in ${within.textContent.slice(0, 600)}`);
      await app.act(async () => { dom.press(b as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await app.settle();
    };
    // Who could help, and a note reworded, on the first service's card and on the other's.
    await go(app, "Services");
    for (const role of [ONLY_THERE.role, "Greeter"]) {
      const card = () => nodes().find(n => n.tagName === "ARTICLE" && n.textContent.includes(`${role} still needs`) || n.tagName === "ARTICLE" && n.textContent.includes(`${role} at `) && n.textContent.includes("still needs"))!;
      if (all(card() as { childNodes: unknown[] }).some(n => n.tagName === "BUTTON" && n.textContent === "See who could help")) await pressLast("See who could help", card());
      await pressLast(PREPARE_NOTE, card());
      const reworded = native.calls.filter(([c]) => c === "reword_draft").length;
      await pressLast(REWORD_LABEL.warmer);
      expect(native.calls.filter(([c]) => c === "reword_draft").length).toBe(reworded + 1);
      const before = native.steps.length;
      await pressLast(LOOK_BUTTON, card());
      await until(app, () => card().textContent.includes(LOOK_TITLE));
      expect(native.steps.length).toBeGreaterThan(before);
    }
    expect(without(from, [...names, ...HELD_THERE])).toBeGreaterThan(0);
    // (A note's role goes as it is, as the note says it; nobody's name does, nor a service's.)
    const notes = JSON.stringify(native.calls.filter(([c]) => c === "reword_draft").map(([, a]) => a));
    for (const name of [...names, ONLY_THERE.person, ONLY_THERE.room]) expect(notes, name).not.toContain(name);
    // A question, one after it and the first asked again: each request holds its own question alone, never an earlier turn.
    const questions = native.steps.length;
    for (const n of ["Sunday Morning", "Youth Night", "Sunday Morning"]) await typed(app, `What does ${n} need?`);
    expect(without(questions, [...names, ...HELD_THERE])).toBeGreaterThan(2);
    for (const s of native.steps.slice(questions)) expect(s.messages.filter(m => m.role === "user" && m.content.includes(" need?"))).toHaveLength(1);
    // A job's write-up, its check of the plan typed.
    await go(app, "Keeping watch");
    await wait(app, 61_000);
    native.jobRequests = [];
    await pressLast(/^(?:Check|Try again) now$/u);
    await until(app, () => native.jobRequests.length > 1);
    without(native.steps.length, [...names, ...HELD_THERE]);
    expect(told()).toEqual(["Sunday Morning", "Youth Night"]);
  }, 240_000);

  /** Settings' switch to another system, connected and read, as a person does it. */
  const switchTo = async (app: Mounted, system: keyof typeof OTHER_CHURCH, name: string) => {
    await go(app, "Settings");
    await press(app, `Switch to ${name}`); await press(app, `Switch to ${name}`);
    const address = nodes().find(n => n.getAttribute?.("id") === "fr-system-address");
    if (address) { await app.act(async () => { propsOf(address).onChange!({ target: { value: OTHER_CHURCH[system].church.id } }); await tick(); }); await app.settle(); }
    await press(app, "Paste my key");
    for (let i = 0; i < 20 && (!native.calls.some(([c]) => c === "church_system_check") || nodes().some(n => n.tagName === "BUTTON" && n.textContent === "Use Central Time (Chicago)")); i++) {
      if (nodes().some(n => n.tagName === "BUTTON" && n.textContent === "Use Central Time (Chicago)")) await press(app, "Use Central Time (Chicago)");
      await wait(app, 500);
    }
    await wait(app, 1000);
    if (!dom.seen().includes("Ask Ozzie")) throw new Error(dom.seen().slice(0, 1500));
  };
  it.each([["b1", "B1 Church", "Rowan Fictional"], ["breeze", "Breeze", "Linden Fictional"], ["genesis", "Genesis", null]] as const)("switched to %s with Planning Center's checks still held: every name of theirs is kept in there too, and its own", async (system, name, person) => {
    vi.resetModules(); native.model = true; native.ownNames = true; native.operations = true;
    const { app } = await twoServices();
    await switchTo(app, system, name);
    const own = system === "genesis" ? [] : [OTHER_CHURCH[system].choice.name, "Lantern Strummer", person!], from = native.steps.length;
    const names = ["Sunday Morning", "Youth Night", ...HELD_THERE, ...own];
    for (const n of names) await typed(app, `What does ${n} need?`);
    expect(without(from, names)).toBeGreaterThan(system === "genesis" ? -1 : 5);
    // Its own service is still answered about, by a label; one only Planning Center's checks name is refused, as a name is.
    if (own.length) expect(JSON.stringify(native.steps.slice(from))).toMatch(/What does \[Service \d+\] need\?/u);
    expect(told()).toEqual(["Sunday Morning", "Youth Night", ...own.slice(0, 1)].sort());
  }, 180_000);

  it.each(["one service", "two services"])("another church's number typed in Settings, then signed in to, with %s: what the checks still held of the last one name is kept in until they go (Codex review 2, H5)", async watched => {
    vi.resetModules(); native.model = true; native.ownNames = true; native.operations = true;
    const app = watched === "one service" ? await oneService() : (await twoServices()).app;
    await readNow(app, "92902197");
    await go(app, "Settings");
    const field = nodes().find(n => n.tagName === "INPUT" && (n.getAttribute?.("id") ?? "").endsWith("-org"))!;
    await app.act(async () => { propsOf(field).onChange!({ target: { value: "2002" } }); await tick(); });
    await app.settle();
    // (Typed alone it is still the last church's: its checks stay on screen until the sign-in is another's; Codex review 20, #2.)
    await go(app, "Services");
    expect(nodes().some(n => n.tagName === "BUTTON" && n.textContent === "See a fictional example")).toBe(false);
    native.recordings = [];
    await signedInTo2002(app);
    await openExample(app);
    await asksSafely(app, [QUESTION, "Is Sunday Morning covered?"]);
    await exampleAnswers(app);
  }, 180_000);

  it.each([["b1", "B1 Church"], ["breeze", "Breeze"]] as const)("on %s, a watched service with a short name of its own is kept in beside the example (Codex review 2, H6)", async (system, name) => {
    vi.resetModules(); native.model = true;
    const own = OTHER_CHURCH[system].choice, was = own.name;
    own.name = "C3";
    try {
      let app = await oneService();
      await switchTo(app, system, name);
      // Opened again with nothing read, which is when the Services page offers the example.
      native.systemFails = true;
      await unmount!(); vi.resetModules();
      app = await launch();
      await openExample(app);
      const from = native.steps.length;
      for (const q of ["Is C3 covered?", "Is C 3 covered?", "is c3 covered?"]) await typed(app, q);
      expect(JSON.stringify(native.steps.slice(from))).not.toMatch(/c\W?3 covered/iu);
      await typed(app, "What still needs a decision?");
      expect(native.steps.length).toBeGreaterThan(from);
    } finally { own.name = was; }
  }, 180_000);

  it("a note asking for a role that holds another watched service's name is reworded without it, and the role is put back here", async () => {
    vi.resetModules(); native.model = true; native.ownRole = "Youth Night Greeter";
    const { app } = await twoServices();
    const { PREPARE_NOTE, REWORD_LABEL } = await import("../src/sunday-page.js");
    const card = () => nodes().find(n => n.tagName === "ARTICLE" && n.textContent.includes("Youth Night Greeter") && n.textContent.includes("still needs"))!;
    const pressIn = async (label: string, within: Node = dom.root as unknown as Node) => {
      const b = all(within as unknown as { childNodes: unknown[] }).filter(n => n.tagName === "BUTTON" && n.textContent === label).at(-1)!;
      await app.act(async () => { dom.press(b as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await app.settle();
    };
    await go(app, "Services");
    if (all(card() as { childNodes: unknown[] }).some(n => n.tagName === "BUTTON" && n.textContent === "See who could help")) await pressIn("See who could help", card());
    await pressIn(PREPARE_NOTE, card());
    native.reworded = "Hi [Volunteer A],\n\nCould you help as [Role]? A no is just as welcome.\n\nThank you,\n[Your name]";
    await pressIn(REWORD_LABEL.warmer);
    const sent = native.calls.filter(([c]) => c === "reword_draft").map(([, a]) => JSON.stringify(a));
    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toContain("Youth");
    expect(sent[0]).toContain("We still need someone for [Role] on ");
    expect(card().textContent).toContain("Could you help as Youth Night Greeter? A no is just as welcome.");
  }, 180_000);

  it("keeps every service name out of notes across B1 Church, Breeze and Planning Center, one only a day or date too, which a question alone is sent with (Codex review 12, #H1; review 14, #2)", async () => {
    const { PREPARE_NOTE, REWORD_LABEL } = await import("../src/sunday-page.js");
    const pressIn = async (app: Mounted, label: string, within: Node = dom.root as unknown as Node) => {
      const b = all(within as unknown as { childNodes: unknown[] }).filter(n => n.tagName === "BUTTON" && n.textContent === label).at(-1)!;
      await app.act(async () => { dom.press(b as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await app.settle();
    };
    const origB1Name = OTHER_CHURCH.b1.choice.name, origB1Check = OTHER_CHURCH.b1.check;
    const origBreezeName = OTHER_CHURCH.breeze.choice.name, origBreezeCheck = OTHER_CHURCH.breeze.check;
    try {
      // (`masked`: in a question too.)
      for (const [svc, masked] of [["Sunday +", true], ["Sunday 晨光", true], ["❶ Sunday", true], ["Sunday", false], ["Nov 22, 2026", false]] as const) {
        const role = `${svc} Host`;
        // Planning Center real path: one watched service named `svc`, role `${svc} Host`, Warmer.
        vi.resetModules(); kept.clear(); native.status = null; native.calls = []; native.steps = []; native.model = true;
        native.ownRole = role; native.typeNames = { "1500": svc };
        native.reworded = "Hi [Volunteer A],\n\nCould you help as [Role]? No pressure.\n\nThank you,\n[Your name]";
        let app = await oneService(undefined, { ...SUNDAY_MORNING, name: svc });
        await go(app, "Services");
        const pcCard = () => nodes().find(n => n.tagName === "ARTICLE" && n.textContent.includes(role) && n.textContent.includes("still needs"))!;
        if (all(pcCard() as { childNodes: unknown[] }).some(n => n.tagName === "BUTTON" && n.textContent === "See who could help")) await pressIn(app, "See who could help", pcCard());
        await pressIn(app, PREPARE_NOTE, pcCard());
        await pressIn(app, REWORD_LABEL.warmer);
        const pcSent = native.calls.filter(([c]) => c === "reword_draft").map(([, a]) => JSON.stringify(a));
        expect(pcSent, `pc ${svc}`).toHaveLength(1);
        expect(pcSent[0], `pc ${svc}`).toContain("We still need someone for [Role] on ");
        expect(pcSent[0], `pc ${svc}`).not.toContain(role);
        await unmount!(); unmount = null;

        // B1 Church real path: switched to B1 with plan `svc` and opening `${svc} Host`, Warmer.
        vi.resetModules(); kept.clear(); native.status = null; native.calls = []; native.steps = []; native.model = true;
        native.ownRole = null; native.typeNames = {};
        native.reworded = "Hi [Volunteer A],\n\nCould you help as [Role]? No pressure.\n\nThank you,\n[Your name]";
        OTHER_CHURCH.b1.choice.name = svc;
        OTHER_CHURCH.b1.check = () => b1Capture({ names: { ...b1Capture().names, "PER-ember": "Clover Fictional" }, labels: { ...b1Capture().labels, service: svc, "position:POS-guitar": role } });
        app = await oneService();
        await switchTo(app, "b1", "B1 Church");
        await go(app, "Services");
        const b1Card = () => nodes().find(n => n.tagName === "ARTICLE" && n.textContent.includes(role) && n.textContent.includes("still needs"))!;
        if (all(b1Card() as { childNodes: unknown[] }).some(n => n.tagName === "BUTTON" && n.textContent === "See who could help")) await pressIn(app, "See who could help", b1Card());
        await pressIn(app, PREPARE_NOTE, b1Card());
        await pressIn(app, REWORD_LABEL.warmer);
        const b1Sent = native.calls.filter(([c]) => c === "reword_draft").map(([, a]) => JSON.stringify(a));
        expect(b1Sent, `b1 ${svc}`).toHaveLength(1);
        expect(b1Sent[0], `b1 ${svc}`).toContain("We still need someone for [Role] on ");
        expect(b1Sent[0], `b1 ${svc}`).not.toContain(role);
        await unmount!(); unmount = null;

        // Breeze real path: switched to Breeze with event `svc` (Planning Center's check still held -> `remember_watched_services` and Ask).
        vi.resetModules(); kept.clear(); native.status = null; native.calls = []; native.steps = []; native.model = true;
        OTHER_CHURCH.breeze.choice.name = svc;
        OTHER_CHURCH.breeze.check = () => breezeCapture({ church: { id: "juniperstreet", time_zone: "America/Chicago" }, labels: { ...breezeCapture().labels, service: svc, "position:9627": role } });
        app = await oneService();
        await switchTo(app, "breeze", "Breeze");
        const from = native.steps.length;
        await typed(app, `What does ${svc} need?`);
        const breezeTold = told();
        if (masked) {
          expect(breezeTold, `breeze told ${svc}`).toContain(svc);
          expect(JSON.stringify(native.steps.slice(from)), `breeze ask ${svc}`).not.toContain(svc);
        } else {
          expect(breezeTold, `breeze told ${svc}`).not.toContain(svc);
          expect(JSON.stringify(native.steps.slice(from)), `breeze ask ${svc}`).toContain(`What does ${svc} need?`);
        }
        await unmount!(); unmount = null;
      }
    } finally {
      OTHER_CHURCH.b1.choice.name = origB1Name; OTHER_CHURCH.b1.check = origB1Check;
      OTHER_CHURCH.breeze.choice.name = origBreezeName; OTHER_CHURCH.breeze.check = origBreezeCheck;
    }
  }, 240_000);

  it("a plan's number typed in Settings, then Ozzie opened again: the first service's name is still kept in", async () => {
    vi.resetModules(); native.model = true; native.savedOwn = true;
    const { app: first } = await twoServices();
    await type(first, "-plan", "92909999");
    await unmount!(); vi.resetModules();
    const app = await launch();
    await wait(app, 2000);
    const from = native.steps.length;
    for (const question of ["What does Sunday Morning need?", SERVICES_NAMED]) await typed(app, question);
    without(from, ["Sunday Morning", "Youth Night"]);
    expect(told()).toEqual(["Sunday Morning", "Youth Night"]);
    await readNow(app, "92909999", "94000001");
    expect(JSON.parse(kept.get("ozzie.watched-day.v1")!)).toMatchObject({ planId: "92909999", service: "Sunday Morning", serviceTypeId: "1500" });
  }, 180_000);

  /** Quits Ozzie and opens it again. */
  const relaunched = async () => { await unmount!(); vi.resetModules(); return launch(); };
  const dayKept = () => JSON.parse(kept.get("ozzie.watched-day.v1")!) as Record<string, unknown>;
  const SATURDAY_NIGHT = { ...SUNDAY_MORNING, id: "1600", name: "Saturday Night", next: planNext("95000001", "2026-11-25T17:00:00", []) };
  it("a service's name learnt while the plan kept is another service's stays its own: neither is ever sent, then or once Ozzie is opened again", async () => {
    vi.resetModules(); native.model = true; native.savedOwn = true; native.third = true;
    const { app } = await twoServices(), day = dayKept();
    // The service's number alone is changed: the plan is still Sunday Morning's when the list of services names Saturday Night.
    await type(app, "-st", "1600");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT, SATURDAY_NIGHT);
    await press(app, "Watch another service");
    await app.settle();
    const names = ["Saturday Night", "Sunday Morning", "Youth Night"];
    const ask = async (on: Mounted) => {
      const from = native.steps.length;
      for (const n of names) await typed(on, `What does ${n} need?`);
      without(from, names);
      expect(told()).toEqual(names);
    };
    await ask(app);
    expect(dayKept()).toMatchObject({ planId: "92902197", service: "Sunday Morning", serviceTypeId: "1500", sort_date: day.sort_date, zone: day.zone });
    native.pick = null;
    const again = await relaunched();
    await wait(again, 2000);
    await ask(again);
  }, 180_000);

  it.each([
    ["the plan watched", {}, "1500"],
    ["a plan whose number was changed since", { planId: "92909999" }, undefined],
    ["a plan whose service's number was changed since", { serviceTypeId: "1600" }, "1500"],
    ["a plan of neither number watched since", { serviceTypeId: "1600", planId: "95000001" }, undefined],
  ] as const)("what version 0.18.1 kept, with no service said, of %s: its service's name is never sent once Ozzie is opened again", async (_which, changed, of) => {
    vi.resetModules(); native.model = true; native.savedOwn = true;
    await twoServices();
    const old = Object.fromEntries(Object.entries(dayKept()).filter(([k]) => !["serviceTypeId", "names", "organization"].includes(k)));
    kept.set("ozzie.watched-day.v1", JSON.stringify(old));
    kept.set("ozzie.settings.v1", JSON.stringify({ ...JSON.parse(kept.get("ozzie.settings.v1")!) as object, ...changed }));
    await unmount!(); vi.resetModules();
    native.pick = null;
    // Before any check, then with the first one in.
    let release = () => {};
    const app = await launch(), plan = (changed as { planId?: string }).planId ?? "92902197";
    native.checkHoldFor = { plan, hold: new Promise<void>(r => { release = r; }) };
    const ask = async () => {
      const from = native.steps.length;
      for (const n of ["Sunday Morning", "Youth Night"]) await typed(app, `What does ${n} need?`);
      without(from, ["Sunday Morning", "Youth Night"]);
      expect(told()).toEqual(expect.arrayContaining(["Sunday Morning", "Youth Night"]));
    };
    await ask();
    release(); native.checkHoldFor = null;
    await readNow(app, plan, "94000001");
    await ask();
    // Kept with the service it is of once a check says which, else as one that can't be told: never let go.
    expect((dayKept().names as Record<string, string> | undefined)?.[of ?? ""]).toBe("Sunday Morning");
  }, 180_000);

  it.each([["the plan it had there", "94000001"], ["another plan of its", "94000002"]] as const)("a service watched beside the first, made the first one in Settings by its numbers (%s): its name stays kept in once Ozzie is opened again, before any check of it and after", async (_, plan) => {
    vi.resetModules(); native.model = true; native.savedOwn = true; native.third = true;
    const { app } = await twoServices();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT, SATURDAY_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Saturday Night");
    await press(app, "Watch Saturday Night");
    await until(app, () => checked().includes("95000001"));
    native.pick = null;
    // No check answers from here until Ozzie has been opened again.
    native.checkFailsFor = "*";
    await type(app, "-st", "1700"); await type(app, "-plan", plan);
    const again = await relaunched();
    await wait(again, 2000);
    // (Sunday Morning isn't watched any more, and no check of it is held.)
    const names = ["Saturday Night", "Youth Night"];
    const ask = async () => {
      const from = native.steps.length;
      for (const n of names) await typed(again, `What does ${n} need?`);
      expect(told()).toEqual(names);
      return without(from, names);
    };
    await ask();
    expect(dayKept()).toMatchObject({ names: { "1500": "Sunday Morning", "1700": "Youth Night" }, zone: "America/New_York" });
    native.checkFailsFor = null;
    await readNow(again, plan, "95000001");
    expect(await ask()).toBeGreaterThan(0);
    expect(dayKept()).toMatchObject({ planId: plan, service: "Youth Night", serviceTypeId: "1700" });
    // Said on screen by its own name too.
    await go(again, "Services");
    expect(dom.seen()).toContain("Youth Night");
  }, 180_000);

  it("a service that was the first one, watched beside another since and then stopped, leaves no name of its own behind", async () => {
    vi.resetModules(); native.third = true;
    const { app } = await twoServices();
    await choose(app, "1600", "November 25");
    await readNow(app, "95000001", "94000001");
    expect(dayKept()).toMatchObject({ service: "Saturday Night", serviceTypeId: "1600", names: { "1500": "Sunday Morning", "1600": "Saturday Night" } });
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT, SATURDAY_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Sunday Morning");
    await press(app, "Watch Sunday Morning");
    await readNow(app, "92902197");
    await go(app, "Services");
    const part = nodes().filter(n => n.tagName === "BUTTON" && n.textContent === "Stop watching").length;
    expect(part).toBeGreaterThan(1);
    for (let i = 0; i < part && (JSON.parse(kept.get("ozzie.also-watched.v1")!) as { services: { serviceTypeId: string }[] }).services.some(s => s.serviceTypeId === "1500"); i++) {
      await app.act(async () => { dom.press(nodes().filter(n => n.tagName === "BUTTON" && n.textContent === "Stop watching").at(-1) as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await press(app, "Yes, stop watching it");
      await wait(app, 2000);
    }
    expect(dayKept()).toMatchObject({ service: "Saturday Night", serviceTypeId: "1600", names: { "1600": "Saturday Night" } });
    expect(JSON.stringify(dayKept())).not.toContain("Sunday Morning");
  }, 180_000);

  it("a service watched as the first one until its number was changed, added again and then stopped before any other check, leaves no name behind, now or once the next check is in", async () => {
    vi.resetModules(); native.third = true;
    const app = await oneService();
    await type(app, "-st", "1600"); await type(app, "-plan", "95000001");
    expect(dayKept()).toMatchObject({ service: "Sunday Morning", serviceTypeId: "1500" });
    native.checkFailsFor = "*";
    // (The new one isn't in the list: nothing else says what the plan kept is of.)
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Sunday Morning");
    await press(app, "Watch Sunday Morning");
    await wait(app, 2000);
    await go(app, "Services");
    await press(app, "Stop watching"); await press(app, "Yes, stop watching it");
    await wait(app, 2000);
    expect(JSON.stringify(dayKept())).not.toContain("Sunday Morning");
    expect(dayKept()).toMatchObject({ zone: "America/New_York" });
    expect(owedNow()).toEqual({});
    native.checkFailsFor = null;
    await readNow(app, "95000001");
    expect(JSON.stringify(dayKept())).not.toContain("Sunday Morning");
  }, 180_000);

  it.each([
    ["another service's plan picked in Settings", async (app: Mounted) => { native.pick = null; await choose(app, "1600", "November 25"); }],
    ["another service's numbers typed in Settings", async (app: Mounted) => { await type(app, "-st", "1600"); await type(app, "-plan", "95000001"); }],
  ] as const)("%s: the church's time zone is still the one kept, once Ozzie is opened again, on the evening of the day itself", async (_which, change) => {
    vi.resetModules(); native.third = true;
    await change(await oneService());
    expect(dayKept()).toMatchObject({ zone: "America/New_York" });
    native.noZone = ["95000001"]; native.nextFor = { "1500": null, "1600": null };
    const tz = process.env.TZ;
    try {
      // 7:30 PM where the church is, past midnight on this Mac.
      process.env.TZ = "Europe/London"; vi.setSystemTime(new Date("2026-11-26T00:30:00Z"));
      const app = await relaunched();
      await readNow(app, "95000001");
      await go(app, "Services");
      expect(dom.seen()).not.toContain("Ozzie is waiting for");
      expect(badge()).toBeGreaterThan(0);
      expect(dayKept()).toMatchObject({ zone: "America/New_York" });
    } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
  }, 180_000);

  /** What version 0.18.1 kept: no church, no service it is of, no names of others. */
  const keptThen = (planId: string, service: string) => JSON.stringify({ planId, sort_date: "2026-11-22T14:30:00Z", times: [], zone: "Europe/London", service });
  const settingsKept = () => JSON.parse(kept.get("ozzie.settings.v1")!) as Record<string, string>;
  /** The only service watched is asked about by its name, as typed, and another church's or an old one's is no name here. */
  const onlyOne = async (app: Mounted, old: string) => {
    const from = native.steps.length;
    await typed(app, "What does Sunday Morning need?");
    expect(JSON.stringify(native.steps.slice(from))).toContain("What does Sunday Morning need?");
    expect(told()).toEqual([]);
    expect(JSON.stringify(dayKept())).not.toContain(old);
  };
  it("what version 0.18.1 kept at one church is that church's from the first start after it, and never carried into another", async () => {
    vi.resetModules(); native.model = true;
    await oneService();
    const here = settingsKept();
    kept.set("ozzie.watched-day.v1", keptThen("93000001", "Candlelight Vigil"));
    kept.set("ozzie.settings.v1", JSON.stringify({ ...here, organization: "1002", serviceTypeId: "1900", planId: "93000001" }));
    // (As that version kept it once that church was the one signed in to, not only typed; Codex review 20, #2.)
    kept.set("ozzie.church-in-use-seen.v1", "1002|");
    native.status = { ...CONNECTED, state: "disconnected", organization: "1002", in_use: null, organization_name: null }; native.recordings = [];
    await relaunched();
    expect(dayKept()).toMatchObject({ organization: "1002", service: "Candlelight Vigil" });
    // Then this church, watching one service.
    kept.set("ozzie.settings.v1", JSON.stringify(here)); kept.set("ozzie.church-in-use-seen.v1", `${ORG}|`);
    native.status = { ...CONNECTED };
    const app = await relaunched();
    await readNow(app, "92902197");
    expect(dayKept()).toMatchObject({ organization: ORG, service: "Sunday Morning", names: { "1500": "Sunday Morning" }, zone: "America/New_York" });
    await onlyOne(app, "Candlelight Vigil");
  }, 180_000);

  it("what version 0.18.1 kept at a church left before the update, with no service chosen at the next one yet, is not that one's", async () => {
    vi.resetModules(); native.model = true;
    await oneService();
    kept.set("ozzie.watched-day.v1", keptThen("93000001", "Candlelight Vigil"));
    kept.set("ozzie.settings.v1", JSON.stringify({ ...settingsKept(), serviceTypeId: "", planId: "" }));
    native.recordings = [];
    const app = await relaunched();
    await wait(app, 2000);
    native.pick = pickReply(SUNDAY_MORNING);
    await choose(app, "1500", "November 22");
    await readNow(app, "92902197");
    await onlyOne(app, "Candlelight Vigil");
  }, 180_000);

  it("a name kept by version 0.18.1 of a service that can't be told goes once no check held could be its, so one service watched is asked about as always", async () => {
    vi.resetModules(); native.model = true;
    await oneService();
    kept.set("ozzie.watched-day.v1", keptThen("93000001", "Morning Worship"));
    kept.set("ozzie.settings.v1", JSON.stringify({ ...settingsKept(), serviceTypeId: "1400", planId: "93000001" }));
    native.recordings = []; native.checkFailsFor = "93000001";
    const app = await relaunched();
    await wait(app, 2000);
    native.pick = pickReply(SUNDAY_MORNING);
    await choose(app, "1500", "November 22");
    await readNow(app, "92902197");
    await onlyOne(app, "Morning Worship");
  }, 180_000);

  it("the first service changed to the other and back: the only one watched is still answered about, the other's name still kept in while its check is held", async () => {
    vi.resetModules(); native.model = true;
    const { app } = await twoServices();
    await choose(app, "1700", "December 2");
    await readNow(app, "94000002");
    await choose(app, "1500", "November 22");
    await readNow(app, "92902197");
    const from = native.steps.length;
    await typed(app, "What does Sunday Morning need?");
    expect(without(from, ["Sunday Morning"])).toBeGreaterThan(0);
    expect(await asksSafely(app, ["What does Youth Night need?"])).toBe(0);
  }, 180_000);

  it("a plan cancelled a moment ago is said to have ended: Ozzie asks ozzie.church itself once, never what this Mac kept of the account (issue 232)", async () => {
    vi.resetModules(); native.model = true;
    const app = await oneService();
    native.cancelled = true;
    await unmount!(); vi.resetModules();
    const again = await launch();
    await readNow(again, "92902197");
    void app;
    const said = await typed(again, "Who could cover Greeter?");
    expect(said).toContain("Ozzie's AI has ended. Everything else in Ozzie keeps working.");
    expect(said).not.toContain("It starts again by itself");
    expect(native.calls.filter(([c]) => c === "managed_account_now")).toHaveLength(1);
  }, 180_000);

  it("a note reworded after the plan was cancelled a moment ago says the AI has ended and the draft is unchanged, never that it is paused (issue 232)", async () => {
    const { PREPARE_NOTE, REWORD_LABEL } = await import("../src/sunday-page.js");
    const pressLast = async (label: string | RegExp, within: Node = dom.root as unknown as Node) => {
      const b = all(within as unknown as { childNodes: unknown[] }).filter(n => n.tagName === "BUTTON" && (typeof label === "string" ? n.textContent === label : label.test(n.textContent))).at(-1);
      if (!b) throw new Error(`no ${String(label)} in ${within.textContent.slice(0, 600)}`);
      await app.act(async () => { dom.press(b as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await app.settle();
    };
    vi.resetModules(); native.model = true;
    await oneService();
    native.cancelled = true;
    await unmount!(); vi.resetModules();
    const app = await launch();
    await readNow(app, "92902197");
    await go(app, "Services");
    const card = () => nodes().find(n => n.tagName === "ARTICLE" && n.textContent.includes("Greeter") && n.textContent.includes("still needs"))!;
    if (all(card() as { childNodes: unknown[] }).some(n => n.tagName === "BUTTON" && n.textContent === "See who could help")) await pressLast("See who could help", card());
    await pressLast(PREPARE_NOTE, card());
    await pressLast(REWORD_LABEL.warmer);
    await until(app, () => native.calls.some(([c]) => c === "managed_account_now"));
    await until(app, () => card().textContent.includes("Your draft is unchanged."));
    expect(card().textContent).toContain("Ozzie's AI has ended. Everything else in Ozzie keeps working. Your draft is unchanged.");
    expect(card().textContent).not.toContain("paused");
  }, 180_000);

  it.each(["failed", "expired", "cancelled", null] as const)("a passed service isn't said to be waiting for a plan while the connection is %s: nothing is being asked for", async state => {
    vi.resetModules(); native.model = true;
    await oneService();
    native.next = null; vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    native.status = state ? { ...CONNECTED, state, problem: state === "failed" ? "invalid-token" : null } : null;
    let answer = () => {};
    // (No answer at all, for the last: launch goes on without it.)
    native.savedHold = new Promise<void>(r => { answer = r; });
    try {
      await unmount!(); vi.resetModules();
      const app = await launch();
      const waits = async (yes: boolean) => {
        for (const page of ["Services", "Today"]) {
          await go(app, page);
          if (yes) expect(dom.seen(), page).toContain(WAITS); else expect(dom.seen(), page).not.toContain(WAITS);
          expect(dom.seen(), page).not.toMatch(CLEAR);
          expect(dom.seen(), page).not.toMatch(GAPS);
        }
      };
      // While the launch's own check of it is under way, nothing is known to have ended.
      await waits(true);
      if (state) { native.savedHold = null; answer(); }
      await wait(app, 25_000);
      await waits(false);
      await press(app, "Ask Ozzie");
      expect(dom.seen()).not.toContain(WAITS);
      expect(await typed(app, "What still needs a decision?")).not.toContain(WAITS);
      expect(native.steps).toEqual([]);
    } finally { native.savedHold = null; answer(); }
  }, 180_000);

  it("a passed service says it is waiting for its next plan from the moment Ozzie opens until the connection is confirmed, never anything else between", async () => {
    vi.resetModules();
    await oneService();
    native.next = null; vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    let answer = () => {};
    native.savedHold = new Promise<void>(r => { answer = r; });
    try {
      await unmount!(); vi.resetModules();
      const app = await launch();
      await go(app, "Services");
      expect(dom.seen()).toContain(WAITS);
      const { act } = await import("react");
      native.savedHold = null; answer();
      for (let i = 0; i < 60; i++) { await act(async () => { await vi.advanceTimersByTimeAsync(50); }); expect(dom.seen(), `after ${i}`).toContain(WAITS); }
    } finally { native.savedHold = null; answer(); }
  }, 120_000);

  it("a deleted check of a service that has passed, and says nothing now, doesn't hold a fresh one of the first service back from Siri and other apps", async () => {
    vi.resetModules(); native.sharing = true; native.shortcuts = true;
    const { app } = await twoServices();
    await go(app, "Settings"); await press(app, "Delete saved checks"); await press(app, "Yes, delete");
    await wait(app, 2000);
    expect(siriCopy()).toBeNull();
    // Youth Night's day passes with nothing newer, and its read fails, so its deleted check is all there is of it.
    native.nextFor = { "1500": NEXT_SUNDAY, "1700": null }; native.daysOn = DAYS_ON; native.checkFailsFor = "94000001";
    vi.setSystemTime(new Date("2026-11-26T15:00:00Z"));
    await until(app, () => checked().includes(NEXT_SUNDAY.id), 200);
    await readNow(app, NEXT_SUNDAY.id);
    expect(badge()).toBeGreaterThan(0);
    expect(siriCopy()?.decide).toBe(badge());
    expect(native.calls.filter(([c]) => c === "share_last_check" || c === "clear_shared_check").at(-1)![0]).toBe("share_last_check");
  }, 180_000);

  it("a job tells of nothing in another service's deleted check, though its next read failed (Codex review 3, H3)", async () => {
    vi.resetModules(); native.model = true; native.covered = ["92902197"]; native.jobs = [await job("keep-sunday-covered")];
    const { app } = await twoServices();
    await go(app, "Settings"); await press(app, "Delete saved checks"); await press(app, "Yes, delete");
    native.checkFailsFor = "94000001"; native.jobReads = "sunday.overview";
    await go(app, "Keeping watch");
    native.jobRequests = [];
    const checkNow = nodes().filter(n => n.tagName === "BUTTON" && n.textContent === "Check now").at(-1) as unknown as Parameters<typeof dom.press>[0];
    await app.act(async () => { dom.press(checkNow); await tick(); });
    const result = () => native.jobRequests.map(r => toolResult(JSON.parse(r) as { messages: { role: string; content: string }[] }, "sunday.overview")).find(Boolean);
    await until(app, () => Boolean(result()), 150);
    // Only the church's own follow-up, which the first service's fresh check read: every role of that service is filled.
    expect(result()!["needs_a_decision"]).toBe(FOLLOW_UPS);
    expect(JSON.stringify(result()!["findings"])).not.toContain("needs people");
    const items = () => (JSON.parse(kept.get("ozzie.responsibilities.noticed.v1") ?? "{}") as { items?: { decisions?: number }[] }).items ?? [];
    await until(app, () => items().length > 0, 150);
    expect(items()[0]!.decisions ?? 0).toBeLessThanOrEqual(FOLLOW_UPS);
    // The page's own count leaves it out too, and says that service isn't read, never that nothing needs a decision (Codex review 4, M3).
    expect(badge()).toBe(FOLLOW_UPS);
    await go(app, "Today");
    expect(dom.seen()).not.toMatch(CLEAR);
  }, 180_000);

  it("a job never tells of the plan just replaced in Settings, however lately it was checked (Codex review 2, M1)", async () => {
    vi.resetModules(); native.jobs = [await job("keep-sunday-covered")];
    const app = await oneService();
    // A minute before the job's own time, seven in the morning where the church is.
    vi.setSystemTime(new Date("2026-11-21T11:59:00Z"));
    await readNow(app, "92902197");
    // The next Sunday chosen in Settings, every role of it filled. Its own check isn't in yet.
    native.covered = [NEXT_SUNDAY.id]; native.daysOn = DAYS_ON;
    await type(app, "-plan", NEXT_SUNDAY.id);
    const read = checked().length;
    await go(app, "Keeping watch");
    const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length;
    const items = () => (JSON.parse(kept.get("ozzie.responsibilities.noticed.v1") ?? "{}") as { items?: { decisions?: number; check?: { plan_id: string } }[] }).items ?? [];
    const runs = ended();
    // (Its own time shares a check this recent; a person's Check now always reads again.)
    vi.setSystemTime(new Date("2026-11-21T12:00:05Z"));
    await app.act(async () => { native.heard["ozzie:tick"]!({ payload: { at_ms: Date.now(), due: true, slept_ms: null } }); await tick(); });
    await until(app, () => ended() > runs, 150);
    expect(checked().slice(read)).toContain(NEXT_SUNDAY.id);
    expect(items()[0]).toMatchObject({ check: { plan_id: NEXT_SUNDAY.id } });
    expect(items()[0]!.decisions ?? 0).toBe(0);
  }, 180_000);

  it.each([
    ["the first", "1500", "2026-11-23T15:00:00Z", "94000001", "Moved on to Sunday, November 29"],
    ["another", "1700", "2026-11-26T15:00:00Z", NEXT_SUNDAY.id, "Moved on to Wednesday, December 2"],
  ] as const)("once an ask for %s service's next plan fails, the older answer vouches for nothing, and it is asked again in a minute (Codex review 2, M6)", async (_which, passed, day, ahead, movedOn) => {
    vi.resetModules(); native.covered = ["94000001", NEXT_SUNDAY.id]; native.daysOn = DAYS_ON;
    const plans = { "1500": NEXT_SUNDAY, "1700": NEXT_YOUTH };
    const app = await oneService();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await until(app, () => checked().includes("94000001"));
    // One has passed with nothing newer planned; the other's plan, still ahead, needs nothing.
    native.nextFor = { ...plans, [passed]: null };
    vi.setSystemTime(new Date(day));
    await go(app, "Services");
    await until(app, () => checked().includes(ahead), 200);
    await readNow(app, ahead);
    await go(app, "Today");
    await until(app, () => CLEAR.test(dom.seen()));
    // An hour later Planning Center can't say whether that still holds.
    const asks = () => native.calls.filter(([c, a]) => c === "next_plan" && a.serviceTypeId === passed).length;
    let asked = asks();
    native.nextFor = Object.defineProperty({ ...plans } as Record<string, unknown>, passed, { configurable: true, get: () => Promise.reject(new Error("offline")) });
    vi.setSystemTime(new Date(Date.parse(day) + 61 * 60_000));
    await readNow(app, ahead);
    await go(app, "Today");
    await until(app, () => asks() > asked);
    await wait(app, 1000);
    expect(dom.seen()).not.toMatch(CLEAR);
    // Back again, with a plan published meanwhile: found within minutes, not in an hour.
    asked = asks();
    native.nextFor = plans;
    await until(app, () => asks() > asked, 150);
    await waitFor(app, movedOn, 40);
  }, 180_000);

  it.each([
    ["the first", "92902197", "1500", "2026-11-23T15:00:00Z", planNext("92902197", "2026-11-29T09:00:00Z", ["2026-11-29T15:00:00Z"]), 7, "read in full"],
    ["another", "94000001", "1700", "2026-11-26T15:00:00Z", planNext("94000001", "2026-12-02T19:00:00Z", ["2026-12-03T00:00:00Z"]), 7, "read in full"],
    ["the first", "92902197", "1500", "2026-11-23T15:00:00Z", planNext("92902197", "2026-11-29T09:00:00Z", ["2026-11-29T15:00:00Z"]), 7, "its times not read"],
    ["another", "94000001", "1700", "2026-11-26T15:00:00Z", planNext("94000001", "2026-12-02T19:00:00Z", ["2026-12-03T00:00:00Z"]), 7, "its times not read"],
  ] as const)("%s service's plan given a later day in Planning Center is read again and counts, never taken for one with nothing newer planned (Codex review 3, M2)", async (_which, plan, service, day, later, days, how) => {
    vi.resetModules(); native.covered = [plan === "94000001" ? NEXT_SUNDAY.id : "94000001"]; if (how !== "read in full") native.noTimes = [plan];
    const app = await oneService();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await until(app, () => checked().includes("94000001"));
    const before = checked().length;
    let answer: (v: unknown) => void = () => undefined;
    native.nextFor = { "1500": NEXT_SUNDAY, "1700": NEXT_YOUTH, [service]: new Promise(r => { answer = r; }) };
    native.daysOn = { ...DAYS_ON, [plan]: days };
    // Its read of the later day waits, so what is said meanwhile is seen.
    let land = () => {};
    native.checkHoldFor = { plan, hold: new Promise<void>(r => { land = r; }) };
    vi.setSystemTime(new Date(day));
    await go(app, "Today");
    await until(app, () => native.calls.some(([c, a]) => c === "next_plan" && a.serviceTypeId === service), 200);
    await app.act(async () => { answer(later); await tick(); });
    await until(app, () => checked().slice(before).includes(plan), 200);
    expect(dom.seen()).not.toMatch(CLEAR);
    // What was found on the day that is over is never said of the later one (Codex review 4, M1).
    expect(badge()).toBe(0);
    native.noTimes = [];
    await app.act(async () => { native.checkHoldFor = null; land(); await tick(); });
    await until(app, () => badge() > 0, 200);
    expect(dom.seen()).not.toContain("Moved on to " + (service === "1500" ? "Sunday" : "Wednesday"));
  }, 180_000);

  it("Find still finds what another service holds while the first one's next plan is being read (Codex review 3, L1)", async () => {
    vi.resetModules();
    const { app } = await twoServices();
    native.nextFor = { "1500": NEXT_SUNDAY, "1700": null }; native.daysOn = DAYS_ON;
    native.checkHoldFor = { plan: NEXT_SUNDAY.id, hold: new Promise<void>(() => {}) };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await until(app, () => checked().includes(NEXT_SUNDAY.id), 200);
    expect(badge()).toBeGreaterThan(0);
    await press(app, "Find⌘K");
    const input = nodes().find(n => n.getAttribute?.("id") === "find-input") as unknown as Record<string, { onChange(e: unknown): void }>;
    await app.act(async () => { input[Object.keys(input).find(k => k.startsWith("__reactProps$"))!]!.onChange({ target: { value: "Greeter" } }); });
    const found = nodes().filter(n => n.getAttribute?.("role") === "option").map(n => n.textContent ?? "");
    expect(found.some(t => t.includes("Greeter") && t.includes("Youth Night"))).toBe(true);
  }, 120_000);

  it.each([["with its name", "Youth Night"], ["with no name", null]])("a plan chosen in Settings' list keeps its day, %s, so one never read still passes and is moved on from (Codex review 2, L1)", async (_which, name) => {
    vi.resetModules(); // (The test before leaves a check that never answers.)
    native.typeNames = { "1700": name };
    const app = await oneService();
    native.checkFailsFor = "94000002";
    await choose(app, "1700", "December 2");
    await go(app, "Services");
    await press(app, "Check Planning Center now");
    expect(dayKept()).toMatchObject({ planId: "94000002", sort_date: "2026-12-02T19:00:00Z", serviceTypeId: "1700" });
    await until(app, () => checked().includes("94000002"));
    const asks = () => native.calls.filter(([c, a]) => c === "next_plan" && a.serviceTypeId === "1700").length, before = asks();
    native.nextFor = { "1700": planNext("94000003", "2026-12-09T19:00:00Z", ["2026-12-10T00:00:00Z"]) };
    vi.setSystemTime(new Date("2026-12-03T15:00:00Z"));
    await until(app, () => asks() > before, 150);
    await until(app, () => dayKept()["planId"] === "94000003");
  }, 180_000);

  it("a copy with the church's follow-ups beside another service's check is as old as the older of the two reads (Codex review 2, L2)", async () => {
    vi.resetModules(); native.shortcuts = true;
    const { app } = await twoServices();
    native.nextFor = { "1500": null, "1700": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    let land = () => {};
    native.checkHoldFor = { plan: "94000001", hold: new Promise<void>(r => { land = r; }) };
    const before = checked().length;
    await go(app, "Services");
    await press(app, "Check Planning Center now");
    await until(app, () => checked().slice(before).includes("94000001"));
    // Youth Night's answer comes nine minutes after the first one's, which the follow-ups were read with.
    const first = () => native.recordings.filter(r => r.plan_id === "92902197").map(r => r.completed_at).sort().at(-1)!;
    const at = first();
    vi.setSystemTime(new Date(Date.parse(at) + 9 * 60_000));
    // (A round after it reads the first one no more, so its copy stays the one of these two.)
    await app.act(async () => { native.checkFailsFor = "92902197"; native.checkHoldFor = null; land(); await tick(); });
    await wait(app, 3000);
    expect(siriCopy()!.decide).toBeGreaterThan(FOLLOW_UPS);
    const saved = native.calls.filter(([c]) => c === "save_shortcuts_check").at(-1)![1].envelopes as string[];
    expect((JSON.parse(saved[0]!) as { check_time: string }).check_time).toBe(at);
    // Today says the same: as old as the follow-ups it counts (Codex review 3, L2).
    await go(app, "Today");
    const clock = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    expect(dom.seen()).toContain(`${clock(Date.parse(at))}`);
    expect(dom.seen()).not.toContain(`Checked ${clock(Date.parse(at) + 9 * 60_000)}`);
  }, 180_000);

  it.each([["part of one wasn't read", "times"], ["a blockout there repeats", "repeats"], ["everything was read", null]] as const)("Services' line for them all never says nothing needs a decision while %s (Codex review 2, M3)", async (_which, partly) => {
    native.covered = ["92902197", "94000001"]; if (partly === "times") native.noTimes = ["94000001"]; native.repeats = partly === "repeats";
    const app = await oneService();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await until(app, () => checked().includes("94000001"));
    await wait(app, 1000);
    expect(badge()).toBe(0);
    const all = "Nothing needs a decision across 2 services", read = "Nothing in what was read needs a decision and ";
    expect([dom.seen().includes(all), dom.seen().includes(read)]).toEqual([!partly, Boolean(partly)]);
    // Nor Today's (Codex review 5, M2).
    await go(app, "Today");
    expect(CLEAR.test(dom.seen())).toBe(!partly);
  }, 120_000);

  it("Siri's copy of a plan of two days never says its openings are on one of them, nor that it has passed while Ozzie counts it (Codex reviews 2, M5 and 6, M4)", async () => {
    vi.resetModules(); native.shortcuts = true; native.twoDays = "each";
    const app = await oneService();
    const { shortcutsAnswer } = await import("../../../core/mcp/shortcuts.js"), { sharedCheckText } = await import("../../../core/mcp/snapshot.js");
    const said = (at: string) => {
      const { envelopes, copyId } = native.calls.filter(([c]) => c === "save_shortcuts_check").at(-1)![1] as unknown as { envelopes: string[]; copyId: string };
      return shortcutsAnswer("sunday", { on: true, text: sharedCheckText(envelopes.map(e => JSON.parse(e) as never), [], at, copyId), nowMs: Date.parse(at), timeZone: "America/New_York" });
    };
    for (const at of ["2026-11-22T14:00:00Z", "2026-11-23T15:00:00Z"]) {
      vi.setSystemTime(new Date(at));
      await readNow(app, "92902197");
      expect(badge()).toBeGreaterThan(0);
      const answer = said(new Date().toISOString());
      expect(answer).toMatch(/^Your services have \d+ open spots? across/u);
      expect(answer).not.toMatch(/November 2[23]|has passed/u);
      expect(answer).toMatch(/open spot/u);
    }
  }, 120_000);

  it("Siri's copy of a check that couldn't read its plan is of the day its service times say (Codex review 6, L1)", async () => {
    vi.resetModules(); native.shortcuts = true; native.noPlan = ["92902197"];
    const app = await oneService();
    await wait(app, 2000);
    const { shortcutsAnswer } = await import("../../../core/mcp/shortcuts.js"), { sharedCheckText } = await import("../../../core/mcp/snapshot.js");
    const { envelopes, copyId } = native.calls.filter(([c]) => c === "save_shortcuts_check").at(-1)![1] as unknown as { envelopes: string[]; copyId: string }, at = new Date().toISOString();
    const said = shortcutsAnswer("sunday", { on: true, text: sharedCheckText(envelopes.map(e => JSON.parse(e) as never), [], at, copyId), nowMs: Date.parse(at), timeZone: "America/New_York" });
    expect(said).toContain("Sunday, November 22");
    expect(said).not.toContain("the chosen Sunday");
  }, 120_000);

  it.each([["on two days", false], ["on one day", true]] as const)("Siri's copy of two services %s never says one's openings are on the other's day (Codex review 5, M7)", async (_when, sameDay) => {
    vi.resetModules(); native.shortcuts = true; native.sameDay = sameDay; native.ownTeams = sameDay;
    const { app } = await twoServices();
    await wait(app, 2000);
    const { shortcutsAnswer } = await import("../../../core/mcp/shortcuts.js"), { sharedCheckText } = await import("../../../core/mcp/snapshot.js");
    const { envelopes, copyId } = native.calls.filter(([c]) => c === "save_shortcuts_check").at(-1)![1] as unknown as { envelopes: string[]; copyId: string };
    const said = (at: string) => shortcutsAnswer("sunday", { on: true, text: sharedCheckText(envelopes.map(e => JSON.parse(e) as never), [], at, copyId), nowMs: Date.parse(at), timeZone: "America/New_York" });
    const now = said(new Date().toISOString());
    expect(now).toMatch(sameDay ? /^Sunday, November 22 has \d+ open spots? across/u : /^Your services have \d+ open spots? across/u);
    if (!sameDay) expect(now).not.toContain("November");
    // The first day over, it counts no more.
    expect(said("2026-11-23T15:00:00Z")).toContain("Sunday, November 22, which has passed");
  }, 120_000);

  it("a check of Planning Center's still being read when another system is switched to is let go here, and its saved copies are kept (Codex review 5, H1)", async () => {
    vi.resetModules();
    const app = await oneService();
    await readNow(app, "92902197");
    let land = () => {};
    native.checkHold = new Promise<void>(r => { land = r; });
    try {
      const before = checked().length, saved = native.recordings.length;
      await go(app, "Services"); await press(app, "Check Planning Center now");
      await until(app, () => checked().length > before);
      await switchTo(app, "breeze", "Breeze");
      native.checkHold = null; land();
      await wait(app, 3000);
      expect(native.calls.some(([c]) => c === "delete_sunday_recordings")).toBe(false);
      expect(native.recordings.length).toBeGreaterThanOrEqual(saved);
    } finally { native.checkHold = null; land(); }
  }, 180_000);

  it("what \"Also read Genesis\" read is never sent to an AI, on its page or once it is closed (Codex review 5, H2)", async () => {
    vi.resetModules(); native.model = true;
    const app = await oneService();
    await go(app, "Settings");
    await press(app, "Connect Genesis");
    await press(app, "Paste my key");
    for (let i = 0; i < 20 && !native.calls.some(([c]) => c === "church_system_check"); i++) {
      if (nodes().some(n => n.tagName === "BUTTON" && n.textContent === "Use Eastern Time (New York)")) await press(app, "Use Eastern Time (New York)");
      await wait(app, 500);
    }
    await wait(app, 1000);
    expect(dom.seen()).toContain("Lantern Weavers");
    const from = native.steps.length;
    for (const q of ["What does Lantern Weavers need?", "What does Harvest Supper Walk need?", "What still needs a decision?"]) await typed(app, q);
    expect(without(from, ["Lantern Weavers", "Harvest Supper Walk"])).toBeGreaterThan(0);
  }, 180_000);

  it.each([
    ["the first", "92902197", "1500", "2026-11-23T15:00:00Z", planNext("92902197", "2026-11-29T09:00:00Z", ["2026-11-29T15:00:00Z"])],
    ["another", "94000001", "1700", "2026-11-26T15:00:00Z", planNext("94000001", "2026-12-02T19:00:00Z", ["2026-12-03T00:00:00Z"])],
  ] as const)("%s service's plan given a later day, and its read failing, is not read yet: never waiting for a plan, nor the old day's gaps (Codex review 5, M1)", async (_which, plan, service, day, later) => {
    vi.resetModules(); native.covered = [plan === "94000001" ? NEXT_SUNDAY.id : "94000001"];
    const app = await oneService();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await until(app, () => checked().includes("94000001"));
    const before = checked().length;
    native.nextFor = { "1500": NEXT_SUNDAY, "1700": NEXT_YOUTH, [service]: later };
    native.daysOn = { ...DAYS_ON, [plan]: 7 };
    native.checkFailsFor = plan;
    vi.setSystemTime(new Date(day));
    await go(app, "Services");
    await until(app, () => checked().slice(before).includes(plan), 200);
    await wait(app, 3000);
    expect(badge()).toBe(0);
    expect(dom.seen()).not.toContain("Ozzie is waiting for the next");
    await go(app, "Today");
    expect(dom.seen()).not.toMatch(CLEAR);
    expect(dom.seen()).not.toContain("Ozzie is waiting for the next");
    native.checkFailsFor = null;
    await readNow(app, plan);
    expect(badge()).toBeGreaterThan(0);
  }, 180_000);

  it("a check still being read when the saved checks are deleted is never shown, shared or kept, and the next one is (Codex review 2, H8)", async () => {
    vi.resetModules(); native.sharing = true; native.shortcuts = true; native.covered = ["92902197"];
    const app = await oneService();
    await readNow(app, "92902197");
    await wait(app, 2000);
    expect(siriCopy()?.decide).toBe(0);
    // The next one is on its way, with roles open by then.
    let land = () => {};
    native.checkHold = new Promise<void>(r => { land = r; });
    try {
      const before = checked().length;
      vi.setSystemTime(new Date(Date.now() + 2 * 3_600_000));
      await until(app, () => checked().length > before, 200);
      await go(app, "Settings"); await press(app, "Delete saved checks"); await press(app, "Yes, delete");
      await wait(app, 2000);
      const left = copies();
      expect(siriCopy()).toBeNull();
      native.covered = []; native.checkHold = null; land();
      await wait(app, 5000);
      expect(copies()).toEqual(left);
      expect(badge()).toBe(0);
      expect(native.recordings).toEqual([]);
      await readNow(app, "92902197");
      expect(badge()).toBeGreaterThan(0);
      expect(siriCopy()?.decide).toBe(badge());
      expect(native.recordings).toHaveLength(1);
    } finally { native.checkHold = null; land(); }
  }, 180_000);

  it("a deleted check of the first service, passed, whose follow-ups still count never goes out beside another service's fresh one", async () => {
    vi.resetModules(); native.sharing = true; native.shortcuts = true;
    const { app, youth } = await twoServices();
    native.nextFor = { "1500": null, "1700": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Services");
    await waitFor(app, "Ozzie is waiting for the next Sunday Morning plan in Planning Center.", 200);
    // The leader deletes what was saved while the round is still reading Youth Night: only that is a check made since.
    let land = () => {};
    native.checkHoldFor = { plan: "94000001", hold: new Promise<void>(r => { land = r; }) };
    const before = checked().length;
    await press(app, "Check Planning Center now");
    await until(app, () => checked().slice(before).includes("94000001"));
    await go(app, "Settings"); await press(app, "Delete saved checks"); await press(app, "Yes, delete");
    await wait(app, 2000);
    expect(siriCopy()).toBeNull();
    const written = copies();
    native.checkHoldFor = null; land();
    await wait(app, 5000);
    expect(badge()).toBe(youth + FOLLOW_UPS);
    expect(siriCopy()).toBeNull();
    expect(copies()).toEqual(written);
    // The first service's next check is a new one, and its follow-ups go out with Youth Night's again.
    await readNow(app, "92902197", "94000001");
    await until(app, () => siriCopy()?.decide === youth + FOLLOW_UPS);
  }, 180_000);

  /** What Ask answered this question, without the questions listed after it or anything else on screen. */
  const answerTo = async (app: Mounted, question: string) => {
    const seen = await typed(app, question), said = seen.slice(seen.lastIndexOf(question) + question.length);
    return said.slice(0, said.search(/Earlier questions|What can you do\?|About Ask and/u));
  };
  it.each([true, false])("with every service passed, Ask answers about the church's follow-ups from them alone, and says what it waits for of anything else (AI set up: %s)", async ai => {
    vi.resetModules(); native.model = ai; native.operations = true;
    const app = await oneService();
    native.next = null;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Services");
    await waitFor(app, WAITS, 200);
    await readNow(app, "92902197");
    expect(badge()).toBe(FOLLOW_UPS);
    // The step and its due time as the Services page says them.
    const [, step] = /“([^”]+)” has no owner\. It was due/u.exec(dom.seen())!;
    await go(app, "What happened"); await press(app, "Ask Ozzie");
    for (const question of ["Which follow-ups have no owner?", "What still needs a decision?", "Is there anything outstanding?"]) {
      const said = await answerTo(app, question);
      expect(said, question).toMatch(new RegExp(`step ${step}, was due [^.]* and has no owner\\.`, "u"));
      expect(said, question).toContain(WAITS);
      expect(said, question).toMatch(/Planning Center People, checked \w+, \w+ \d/u);
      expect(said, question).not.toMatch(CLEAR);
      expect(said, question).not.toMatch(/nothing open|found nothing|Greeter|\[/iu);
    }
    for (const question of ["Who could cover Greeter?", "Who is serving?", "Write a follow-up note to the greeters", "Did anyone follow up with the greeters?"]) {
      const said = await answerTo(app, question);
      expect(said, question).toContain(WAITS);
      expect(said, question).not.toMatch(/no owner|nothing open|found nothing/iu);
      expect(said, question).not.toMatch(CLEAR);
    }
    expect(native.steps).toEqual([]);
    // Out of date, they count nowhere, and nothing is said of them: never that there are none.
    native.checkFailsFor = "92902197";
    vi.setSystemTime(new Date("2026-11-23T15:45:00Z"));
    await wait(app, 2000);
    expect(badge()).toBe(0);
    const old = await answerTo(app, "Which follow-ups have no owner now?");
    expect(old).toContain(WAITS);
    expect(old).not.toMatch(/no owner\.|without an owner/u);
  }, 180_000);

  it("with the first service passed and another not read yet, Ask answers about the church's follow-ups, and says that one hasn't been checked", async () => {
    vi.resetModules(); native.model = true;
    await twoServices();
    native.recordings = []; native.checkFailsFor = "94000001"; native.nextFor = { "1500": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await unmount!(); vi.resetModules();
    const app = await launch();
    await go(app, "Services");
    await waitFor(app, WAITS, 200);
    await readNow(app, "92902197", "94000001");
    expect(badge()).toBe(FOLLOW_UPS);
    await go(app, "What happened"); await press(app, "Ask Ozzie");
    const said = await answerTo(app, "What still needs a decision?");
    expect(said).toMatch(/, was due \d+:\d\d [AP]M on \w+ \d+ and has no owner\./u);
    expect(said).toContain(`${WAITS} Youth Night hasn't been checked yet.`);
    expect(said).not.toMatch(CLEAR);
    expect(await answerTo(app, "Who could cover Greeter?")).not.toMatch(/no owner/u);
    expect(native.steps).toEqual([]);
  }, 180_000);

  it("a background check question naming the one service read is answered about every service: what was found, and that another's schedule didn't load (Codex reviews 6, M1, and 31)", async () => {
    vi.resetModules(); native.model = true; native.background = true; native.checkFailsFor = "94000001";
    const app = await oneService();
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await until(app, () => checked().includes("94000001"));
    await wait(app, 1000);
    kept.set("ozzie.rules.v1", JSON.stringify({ ...JSON.parse(kept.get("ozzie.rules.v1") ?? "{}"), sundayLeads: [], checkInAfterSundaysInARow: 3, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }] }));
    await unmount!(); vi.resetModules();
    const again = await launch();
    await readNow(again, "92902197");
    const said = await answerTo(again, "Any background check problems at Sunday Morning?");
    expect(said).toContain("Blake Ashgrove has no current background check on file.");
    // (Never kept to the one named, as review 6 had it: what wasn't read of the other is said, and nothing is an all-clear.)
    // (Of the kids teams alone, never that background checks weren't checked: this one's were; Codex review 32, #2.)
    expect(said).toContain("Who is scheduled on your kids teams didn't fully load, so this isn't a full picture.");
    expect(said).not.toMatch(/weren't checked|has a current background check|nothing open/u);
  }, 180_000);

  it("a twin of a service waiting for its next plan is never called unread (Codex review 11, #M3)", async () => {
    vi.resetModules(); native.model = true; native.background = true; native.typeNames = { "1700": "SUNDAY MORNING" };
    const app = await oneService();
    native.pick = pickReply(SUNDAY_MORNING, { ...YOUTH_NIGHT, name: "SUNDAY MORNING" });
    await go(app, "Services");
    await press(app, "Watch another service");
    await waitFor(app, "Watch SUNDAY MORNING");
    await press(app, "Watch SUNDAY MORNING");
    await until(app, () => checked().includes("94000001"));
    await wait(app, 1000);
    kept.set("ozzie.rules.v1", JSON.stringify({ ...JSON.parse(kept.get("ozzie.rules.v1") ?? "{}"), sundayLeads: [], checkInAfterSundaysInARow: 3, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }] }));
    await unmount!(); vi.resetModules();
    const again = await launch();
    // Sunday Morning's day has passed and nothing next is planned; its twin, on Wednesday, is still to come.
    native.nextFor = { "1500": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(again, "Services");
    await waitFor(again, "Ozzie is waiting for the next Sunday Morning plan in Planning Center.", 200);
    await readNow(again, "94000001");
    await go(again, "What happened"); await press(again, "Ask Ozzie");
    const said = await answerTo(again, "Any background check problems at SUNDAY MORNING?");
    expect(said).toMatch(/background check/iu);
    expect(said).not.toMatch(/didn't fully load|part of this couldn't be read/u);
  }, 180_000);

  it("with every service passed, a question about one of them says what that one waits for, never the church's follow-ups or another's (Codex review 6, M3)", async () => {
    vi.resetModules(); native.model = true;
    const { app } = await twoServices();
    native.nextFor = { "1500": null, "1700": null };
    vi.setSystemTime(new Date("2026-11-27T15:00:00Z"));
    await readNow(app, "92902197", "94000001");
    await go(app, "Services");
    await waitFor(app, YOUTH_WAITS, 200);
    expect(badge()).toBe(FOLLOW_UPS);
    await go(app, "What happened"); await press(app, "Ask Ozzie");
    const said = await answerTo(app, "What still needs a decision at Youth Night?");
    expect(said).toContain(YOUTH_WAITS);
    expect(said).not.toMatch(/has no owner|next Sunday Morning plan/u);
    expect(await answerTo(app, "What still needs a decision?")).toContain("has no owner");
    expect(native.steps).toEqual([]);
  }, 180_000);

  it("with the only service passed, a question holding its name is about that service: the church's follow-ups are said only when it asks for them (Codex review 7, #7)", async () => {
    vi.resetModules(); native.model = true; native.operations = true;
    const app = await oneService();
    native.next = null;
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Services");
    await waitFor(app, WAITS, 200);
    await readNow(app, "92902197");
    expect(badge()).toBe(FOLLOW_UPS);
    await go(app, "What happened"); await press(app, "Ask Ozzie");
    const said = await answerTo(app, "What still needs a decision at Sunday Morning?");
    expect(said).toContain(WAITS);
    expect(said).not.toMatch(/has no owner/u);
    expect(await answerTo(app, "Which follow-ups have no owner at Sunday Morning?")).toContain("has no owner");
    expect(await answerTo(app, "What still needs a decision?")).toContain("has no owner");
    expect(native.steps).toEqual([]);
  }, 180_000);

  it("Services says the same total as the sidebar and Today while one service still counts beside the church's follow-ups", async () => {
    vi.resetModules();
    const { app, youth } = await twoServices();
    native.nextFor = { "1500": null, "1700": null };
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    await go(app, "Services");
    await waitFor(app, "Ozzie is waiting for the next Sunday Morning plan in Planning Center.", 200);
    await readNow(app, "92902197", "94000001");
    const total = youth + FOLLOW_UPS;
    expect(badge()).toBe(total);
    // The page's own line says them all, in one service's words, and Youth Night's part its own; the same aloud when the
    // check a leader started ends.
    expect([...dom.seen().matchAll(/(\d+) things? needs? a decision/gu)].map(m => Number(m[1]))).toEqual([total, youth, total]);
    expect(dom.seen()).not.toMatch(/across \d+ service/u);
    expect(dom.seen()).not.toMatch(CLEAR);
    await go(app, "Today");
    expect(dom.seen()).toContain(`Wednesday has ${total} thing`);
  }, 180_000);

  it("a job tells a service's day has passed by the church's own time zone, as the page does, where none was kept with it", async () => {
    vi.resetModules(); native.covered = ["92902197", NEXT_SUNDAY.id];
    await twoServicesCovered();
    // A list kept before zones were, on a Mac to the west of the church: past midnight there, not yet here.
    const list = JSON.parse(kept.get("ozzie.also-watched.v1")!) as { services: Record<string, unknown>[] };
    kept.set("ozzie.also-watched.v1", JSON.stringify({ ...list, services: list.services.map(s => ({ ...s, zone: null })) }));
    native.recordings = []; native.checkFailsFor = "94000001"; native.nextFor = { "1500": NEXT_SUNDAY, "1700": null }; native.daysOn = DAYS_ON;
    native.jobs = [await job("keep-sunday-covered")];
    await unmount!(); vi.resetModules();
    const tz = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      vi.setSystemTime(new Date("2026-11-26T06:30:00Z"));
      const app = await launch();
      await go(app, "Services");
      await waitFor(app, "Ozzie is waiting for the next Youth Night plan in Planning Center.", 200);
      expect(badge()).toBe(0);
      await go(app, "Keeping watch");
      await wait(app, 61_000);
      const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length, runs = ended();
      await app.act(async () => { dom.press(nodes().filter(n => n.tagName === "BUTTON" && /^(?:Check|Try again) now$/u.test(n.textContent)).at(-1) as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await until(app, () => ended() > runs, 60);
      const item = (JSON.parse(kept.get("ozzie.responsibilities.noticed.v1")!) as { items: { decisions?: number; unnumbered?: true }[] }).items[0]!;
      // Waiting for its next plan, it is no service Ozzie hasn't read: the first one's all clear is said.
      expect({ decisions: item.decisions ?? 0, unnumbered: item.unnumbered ?? false }).toEqual({ decisions: 0, unnumbered: false });
    } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
  }, 240_000);

  it.each([["the first", ["92902197"], "2026-11-23T00:30:00Z"], ["another", ["94000001"], "2026-11-26T00:30:00Z"], ["each", ["92902197", "94000001"], "2026-11-26T00:30:00Z"]] as const)(
    "a check of %s service that couldn't read the church's time zone passes by the one kept, not this Mac's, on the evening of the day itself", async (_which, noZone, evening) => {
      vi.resetModules(); native.jobs = [await job("keep-sunday-covered")];
      const { app } = await twoServices();
      native.nextFor = { "1500": null, "1700": null };
      const zones = () => [(JSON.parse(kept.get("ozzie.watched-day.v1")!) as { zone: string | null }).zone, ...(JSON.parse(kept.get("ozzie.also-watched.v1")!) as { services: { zone: string | null }[] }).services.map(s => s.zone)];
      expect(zones()).toEqual(["America/New_York", "America/New_York"]);
      native.noZone = [...noZone];
      const tz = process.env.TZ;
      const readOn = async (zone: string) => {
        process.env.TZ = zone;
        // 7:30 PM where the church is.
        vi.setSystemTime(new Date(evening));
        await readNow(app, "92902197", "94000001");
        await go(app, "Services");
        return { badge: badge(), youth: dom.seen().includes(YOUTH_WAITS), sunday: dom.seen().includes(WAITS), kept: zones() };
      };
      try {
        const there = await readOn("America/New_York");
        expect(there).toMatchObject({ badge: expect.any(Number) as number, youth: false, sunday: evening > "2026-11-24", kept: ["America/New_York", "America/New_York"] });
        // Past midnight on this Mac, which is ahead of the church.
        expect(await readOn("Europe/London")).toEqual(there);
        await go(app, "Keeping watch");
        await wait(app, 61_000);
        const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length, runs = ended();
        await app.act(async () => { dom.press(nodes().filter(n => n.tagName === "BUTTON" && /^(?:Check|Try again) now$/u.test(n.textContent)).at(-1) as unknown as Parameters<typeof dom.press>[0]); await tick(); });
        await until(app, () => ended() > runs, 60);
        expect((JSON.parse(kept.get("ozzie.responsibilities.noticed.v1")!) as { items: { decisions?: number }[] }).items[0]!.decisions).toBe(there.badge);
      } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
    }, 180_000);

  it("a job whose own check first reads the church's time zone counts another service by it, as Today does then", async () => {
    vi.resetModules(); native.covered = ["92902197"];
    await twoServices();
    // Nothing kept, and no check so far, says the church's zone; the first service's plan is a week later.
    for (const [key, blank] of [["ozzie.watched-day.v1", (v: object) => ({ ...v, zone: null })], ["ozzie.also-watched.v1", (v: { services: object[] }) => ({ ...v, services: v.services.map(s => ({ ...s, zone: null })) })]] as const)
      kept.set(key, JSON.stringify(blank(JSON.parse(kept.get(key)!) as never)));
    native.pick = null; native.recordings = []; native.daysOn = { "92902197": 7 }; native.nextFor = { "1500": null, "1700": null }; native.noZone = ["92902197", "94000001"];
    native.jobs = [await job("keep-sunday-covered")];
    const tz = process.env.TZ;
    try {
      // 7:30 PM on Youth Night's day where the church is, past midnight on this Mac.
      process.env.TZ = "Europe/London"; vi.setSystemTime(new Date("2026-11-26T00:30:00Z"));
      const app = await relaunched();
      await readNow(app, "92902197", "94000001");
      const before = badge();
      native.noZone = ["94000001"];
      await go(app, "Keeping watch");
      await wait(app, 61_000);
      const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length, runs = ended();
      await app.act(async () => { dom.press(nodes().filter(n => n.tagName === "BUTTON" && /^(?:Check|Try again) now$/u.test(n.textContent)).at(-1) as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await until(app, () => ended() > runs, 60);
      expect(badge()).toBeGreaterThan(before);
      expect((JSON.parse(kept.get("ozzie.responsibilities.noticed.v1")!) as { items: { decisions?: number }[] }).items[0]!.decisions).toBe(badge());
    } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
  }, 240_000);

  it.each([["the first service", "92902197"], ["another service", "94000001"]] as const)(
    "%s, planned for two days, still counts on its second when the read of its service times fails, everywhere alike, and isn't moved on from", async (_which, plan) => {
      vi.resetModules(); native.sameDay = true; native.twoDays = "each"; native.jobs = [await job("keep-sunday-covered")];
      const { app } = await twoServices();
      native.nextFor = { "1500": NEXT_SUNDAY, "1700": null };
      const asked = () => native.calls.filter(([c]) => c === "next_plan").length;
      // Monday morning, before the last service of the plan.
      vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
      await readNow(app, "92902197", "94000001");
      const whole = badge();
      expect(whole).toBeGreaterThan(0);
      native.noTimes = [plan];
      for (const opened of [app, null]) {
        const page = opened ?? await relaunched();
        await readNow(page, "92902197", "94000001");
        await wait(page, 61_000);
        await go(page, "Services");
        expect(badge()).toBe(whole);
        expect(dom.seen()).not.toContain("Ozzie is waiting for the next");
      }
      expect(asked()).toBe(0);
      const page = await relaunched();
      await readNow(page, "92902197", "94000001");
      await go(page, "Keeping watch");
      await wait(page, 61_000);
      const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length, runs = ended();
      await page.act(async () => { dom.press(nodes().filter(n => n.tagName === "BUTTON" && /^(?:Check|Try again) now$/u.test(n.textContent)).at(-1) as unknown as Parameters<typeof dom.press>[0]); await tick(); });
      await until(page, () => ended() > runs, 60);
      expect((JSON.parse(kept.get("ozzie.responsibilities.noticed.v1")!) as { items: { decisions?: number }[] }).items[0]!.decisions).toBe(whole);
    }, 300_000);

  it("what the leader decided counts in a job's write-up as in its own number, with the fictional example open", async () => {
    vi.resetModules();
    await oneService();
    await go(await relaunched(), "Services");
    const before = badge(), sunday = buildSundayBrief(nov22Capture(), { sundayLeads: [], checkInAfterSundaysInARow: 3 }, nov22Capture().completed_at);
    const needs = sunday.findings.filter(f => f.kind === "needs-people");
    expect(needs.length).toBeGreaterThan(0);
    kept.set(decisionsStorageKey("live", ORG, "92902197"), JSON.stringify(needs.map(f => decide(f, "not-needed", "Covered (fictional)", new Date().toISOString(), null, sunday.plan.date))));
    native.model = true; native.jobReads = "sunday.overview"; native.jobs = [await job("keep-sunday-covered")];
    await readNow(await relaunched(), "92902197");
    const count = badge();
    expect(count).toBe(before - needs.length);
    native.checkFailsFor = "92902197"; native.recordings = [];
    const app = await relaunched();
    await openExample(app);
    native.checkFailsFor = null;
    await go(app, "Keeping watch");
    await wait(app, 61_000);
    native.jobRequests = [];
    const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length, runs = ended();
    await app.act(async () => { dom.press(nodes().filter(n => n.tagName === "BUTTON" && /^(?:Check|Try again) now$/u.test(n.textContent)).at(-1) as unknown as Parameters<typeof dom.press>[0]); await tick(); });
    await until(app, () => ended() > runs, 60);
    expect((JSON.parse(kept.get("ozzie.responsibilities.noticed.v1")!) as { items: { decisions?: number }[] }).items[0]!.decisions).toBe(count);
    const read = native.jobRequests.map(r => toolResult(JSON.parse(r) as { messages: { role: string; content: string }[] }, "sunday.overview")).find(Boolean);
    expect(read!["needs_a_decision"]).toBe(count);
  }, 180_000);

  it("the first service has passed and one that began the same day hasn't: the day's room clash is still counted, once, everywhere", async () => {
    vi.resetModules(); native.sameDay = true; native.ownTeams = true; native.twoDays = true; native.model = true;
    native.jobs = [await job("keep-sunday-covered")]; native.jobReads = "sunday.overview";
    const { app } = await twoServices();
    native.nextFor = { "1500": null };
    const CLASH = "Sanctuary (fictional) has overlapping bookings", clashes = () => dom.seen().split(CLASH).length - 1;
    await go(app, "Services");
    expect(clashes()).toBe(1);
    // Monday morning: Sunday Morning's day has passed, and the other service meets again this evening.
    vi.setSystemTime(new Date("2026-11-23T14:00:00Z"));
    await readNow(app, "92902197", "94000001");
    await go(app, "Services");
    const parts = dom.seen().split("Room bookings for this day are shown with Youth Night.");
    expect(parts).toHaveLength(2);
    expect(parts[0]).not.toContain(CLASH);
    expect(clashes()).toBe(1);
    const alone = buildSundayBrief(nov22Capture(), { sundayLeads: [], checkInAfterSundaysInARow: 3 }, nov22Capture().completed_at).findings.filter(f => f.kind === "needs-people").length;
    expect(badge()).toBe(alone + FOLLOW_UPS);
    const looks = Number(/(\d+) (?:is|are) worth a look/u.exec(dom.seen())![1]);
    await go(app, "Keeping watch");
    await wait(app, 61_000);
    native.jobRequests = [];
    const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length, runs = ended();
    await app.act(async () => { dom.press(nodes().filter(n => n.tagName === "BUTTON" && /^(?:Check|Try again) now$/u.test(n.textContent)).at(-1) as unknown as Parameters<typeof dom.press>[0]); await tick(); });
    await until(app, () => ended() > runs, 60);
    const read = native.jobRequests.map(r => toolResult(JSON.parse(r) as { messages: { role: string; content: string }[] }, "sunday.overview")).find(Boolean);
    expect(read).toMatchObject({ needs_a_decision: badge(), worth_a_look: looks });
    expect((read!["findings"] as { kind: string }[]).filter(f => f.kind === "room use needs review")).toHaveLength(1);
    expect((JSON.parse(kept.get("ozzie.responsibilities.noticed.v1")!) as { items: { decisions?: number }[] }).items[0]!.decisions).toBe(badge());
  }, 180_000);

  it("a job run while the fictional example is open counts every service, and the others are read behind it", async () => {
    vi.resetModules(); native.covered = ["92902197"];
    const { app: first, youth } = await twoServicesCovered();
    void first;
    native.checkFailsFor = "92902197"; native.recordings = [];
    native.jobs = [await job("keep-sunday-covered")];
    await unmount!(); vi.resetModules();
    const app = await launch();
    await openExample(app);
    native.checkFailsFor = null;
    const before = checked().length;
    vi.setSystemTime(new Date("2026-11-20T17:00:00Z"));
    await until(app, () => checked().slice(before).includes("92902197"));
    await wait(app, 5000);
    expect(checked().slice(before)).toContain("94000001");
    const real = /Youth Night|Sunday Morning|across \d+ services/u;
    for (const page of ["Today", "Services"]) { await go(app, page); expect(dom.seen(), page).toContain(EXAMPLE); expect(dom.seen(), page).not.toMatch(real); }
    await go(app, "Keeping watch");
    const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length, runs = ended();
    // (Its run when Ozzie opened failed with the check, so its button may still say Try again.)
    await wait(app, 61_000);
    await app.act(async () => { dom.press(nodes().filter(n => n.tagName === "BUTTON" && /^(?:Check|Try again) now$/u.test(n.textContent)).at(-1) as unknown as Parameters<typeof dom.press>[0]); await tick(); });
    await until(app, () => ended() > runs, 60);
    const item = (JSON.parse(kept.get("ozzie.responsibilities.noticed.v1")!) as { items: { decisions?: number }[] }).items[0]!;
    expect(item.decisions).toBe(youth);
    expect(dom.seen()).not.toContain("Nothing new needs a decision");
    await press(app, "Leave the example");
    await go(app, "Services");
    expect(badge()).toBe(youth);
    expect(dom.seen()).not.toContain("Youth Night hasn't been checked yet");
  }, 240_000);

  /** Planning Center says the connection has ended, while Ozzie is open. */
  const ended = async (app: Mounted, state = "disconnected") => {
    native.status = { ...CONNECTED, state, organization: ORG, problem: state === "failed" ? "invalid-token" : null };
    await go(app, "Settings"); await wait(app, 3000);
    if (dom.button("Check the connection")) { await press(app, "Check the connection"); await wait(app, 3000); }
  };
  /** The same service, its state reached with its own check held or not, whichever REACHED above doesn't. */
  const REACHED_ALSO: Record<string, (app: Mounted) => Promise<Mounted>> = {
    "waiting, its check not held": async app => { native.next = null; vi.setSystemTime(new Date("2026-11-23T15:00:00Z")); await waitFor(app, WAITS, 200); await wait(app, 2000);
      native.checkFailsFor = "92902197"; await unmount!(); vi.resetModules(); const again = await launch(); await wait(again, 5000); return again; },
    "passed, its check not held": async () => { vi.setSystemTime(new Date("2026-11-23T15:00:00Z")); native.checkFailsFor = "92902197"; await unmount!(); vi.resetModules(); const again = await launch(); await wait(again, 2000); return again; },
    "signed-out, its check held": async app => { native.next = null; vi.setSystemTime(new Date("2026-11-23T15:00:00Z")); await waitFor(app, WAITS, 200); await readNow(app, "92902197"); await ended(app); return app; },
    ...Object.fromEntries(["expired", "failed"].map(state => [`signed-out (${state}), its check held`, async (app: Mounted) => { native.next = null; vi.setSystemTime(new Date("2026-11-23T15:00:00Z")); await waitFor(app, WAITS, 200); await readNow(app, "92902197"); await ended(app, state); return app; }])),
  };
  const CONNECT = "Connect Planning Center to check your own service.";
  const HELD: (typeof SAYS)[WatchedState] = { count: false, today: "Connect Planning Center to see your SundayConnecting is a sign-in in your browser", services: CONNECT, ask: `${CONNECT} You can open the fictional example`, refused: CONNECT, job: null };
  const SAYS_ALSO: Record<string, (typeof SAYS)[WatchedState]> = {
    "waiting, its check not held": { ...SAYS.waiting, job: null }, "passed, its check not held": { ...SAYS.passed, job: null },
    "signed-out, its check held": HELD, "signed-out (expired), its check held": HELD, "signed-out (failed), its check held": HELD,
  };
  it.each([...Object.keys(SAYS), ...Object.keys(SAYS_ALSO)])("%s: the sidebar, Today, Services, Ask, a job and the copy for Siri all say the same of it", async state => {
    vi.resetModules(); native.model = true; native.sharing = true; native.shortcuts = true;
    native.jobs = [await job("keep-sunday-covered")];
    const says = SAYS_ALSO[state] ?? SAYS[state as WatchedState], app = await (REACHED_ALSO[state] ?? REACHED[state as WatchedState])(await oneService());
    const count = badge();
    expect(count > 0).toBe(says.count);
    const holds = (text: string, words: string, where: string) => {
      expect(text, where).toContain(words.replace("#", String(count)));
      expect(text, where).not.toMatch(CLEAR);
      if (!says.count) expect(text, where).not.toMatch(GAPS);
      if (!words.includes(WAITS)) expect(text, where).not.toContain(WAITS);
      // Read, but not counted, is never "not read yet".
      if (says.ask === WAITS || says.refused === CONNECT) expect(text, where).not.toMatch(NOT_YET_READ);
      if (says.refused === CONNECT) expect(text, where).not.toMatch(/Nothing on this page is about your church|hasn't read anything/u);
    };
    await go(app, "Services"); holds(dom.seen(), says.services, "Services");
    await go(app, "Today"); holds(dom.seen(), says.today, "Today");
    expect(siriCopy()).toEqual(says.count ? { decide: count, read: "complete" } : null);
    await go(app, "What happened"); await press(app, "Ask Ozzie"); holds(dom.seen(), says.ask, "Ask");
    const steps = native.steps.length, said = await typed(app, "What still needs a decision?");
    if (says.refused) { holds(said.slice(said.lastIndexOf("What still needs a decision?")), says.refused, "a question"); expect(native.steps).toHaveLength(steps); }
    else expect(native.steps.length).toBeGreaterThan(steps);
    if (!says.job) return;
    await go(app, "Keeping watch");
    const ended = () => native.calls.filter(([c]) => c === "responsibility_run_end").length, before = ended();
    await app.act(async () => { dom.press(nodes().filter(n => n.tagName === "BUTTON" && n.textContent === "Check now").at(-1) as unknown as Parameters<typeof dom.press>[0]); await tick(); });
    await until(app, () => ended() > before, 60);
    const item = (JSON.parse(kept.get("ozzie.responsibilities.noticed.v1")!) as { items: { decisions?: number; unnumbered?: true }[] }).items[0]!;
    expect({ decisions: item.decisions ?? 0, unnumbered: item.unnumbered ?? false }).toEqual({ decisions: says.job.decisions ? count : 0, unnumbered: says.job.unnumbered });
  }, 180_000);

  const NOT_READ = "Ozzie hasn't read that service from Planning Center yet", NOTHING_READ = "Ozzie hasn't read anything from Planning Center yet";
  const SUNDAY_UNREAD = "Sunday Morning hasn't been checked yet.", YOUTH_UNREAD = "Youth Night hasn't been checked yet.";
  /** Two services, each in its own state: how it is reached, and what is said of each, of them both, and in the briefing. */
  const TWO: Record<string, { reach: (app: Mounted) => Promise<Mounted>; counts?: true; panel: string; sunday: string; youth: string; both?: string; briefing: string[] }> = {
    "waiting, held, and unread": { reach: async app => { await moved(app, { "1500": null, "1700": NEXT_YOUTH }, NEXT_YOUTH.id); return app; },
      panel: `${WAITS} ${YOUTH_UNREAD} You can open`, sunday: WAITS, youth: NOT_READ, both: `${WAITS} ${YOUTH_UNREAD}`, briefing: [WAITS, YOUTH_UNREAD] },
    "unread, and waiting, held": { reach: async app => { await moved(app, { "1500": NEXT_SUNDAY, "1700": null }, NEXT_SUNDAY.id); return app; },
      panel: `${SUNDAY_UNREAD} ${YOUTH_WAITS} You can open`, sunday: NOT_READ, youth: YOUTH_WAITS, both: `${SUNDAY_UNREAD} ${YOUTH_WAITS}`, briefing: [SUNDAY_UNREAD, YOUTH_WAITS] },
    "unread, and waiting, not held": { reach: async app => { await moved(app, { "1500": NEXT_SUNDAY, "1700": null }, NEXT_SUNDAY.id); native.checkFailsFor = "*"; await unmount!(); vi.resetModules(); const again = await launch(); await wait(again, 5000); return again; },
      panel: `${SUNDAY_UNREAD} ${YOUTH_WAITS} You can open`, sunday: NOT_READ, youth: YOUTH_WAITS, both: `${SUNDAY_UNREAD} ${YOUTH_WAITS}`, briefing: [SUNDAY_UNREAD, YOUTH_WAITS] },
    "signed out, both held": { reach: async app => { await moved(app, { "1500": null, "1700": null }); await ended(app); return app; },
      panel: `${CONNECT} You can open`, sunday: CONNECT, youth: CONNECT, both: CONNECT, briefing: [] },
    "signed out, held, and unread": { reach: async app => { await moved(app, { "1500": null, "1700": NEXT_YOUTH }, NEXT_YOUTH.id); await ended(app); return app; },
      panel: `${CONNECT} ${YOUTH_UNREAD} You can open`, sunday: CONNECT, youth: NOT_READ, both: `${CONNECT} ${YOUTH_UNREAD}`, briefing: [] },
    "signed out, neither held": { reach: async app => { await moved(app, { "1500": null, "1700": null }); native.status = { ...CONNECTED, state: "disconnected", organization: ORG }; await unmount!(); vi.resetModules(); const again = await launch(); await wait(again, 2000); return again; },
      panel: "Nothing has been checked yet. Connect Planning Center in Settings", sunday: NOTHING_READ, youth: NOTHING_READ, both: NOTHING_READ, briefing: [] },
    "signed out, held, and one that counts": { counts: true, reach: async app => { native.nextFor = { "1500": null, "1700": null }; vi.setSystemTime(new Date("2026-11-23T15:00:00Z")); await waitFor(app, WAITS, 200); await readNow(app, "92902197", "94000001"); await ended(app); return app; },
      panel: "", sunday: CONNECT, youth: "", briefing: [CONNECT] },
    "waiting, held, and one that counts": { counts: true, reach: async app => { native.nextFor = { "1500": null, "1700": null }; vi.setSystemTime(new Date("2026-11-23T15:00:00Z")); await waitFor(app, WAITS, 200); await readNow(app, "92902197", "94000001"); return app; },
      panel: "", sunday: WAITS, youth: "", briefing: [WAITS] },
  };
  /** Both days passed, what is planned next for each, and the one of those plans whose check fails. */
  async function moved(app: Mounted, nextFor: typeof native.nextFor, fails: string | null = null) {
    native.nextFor = nextFor; native.daysOn = DAYS_ON; native.checkFailsFor = fails;
    vi.setSystemTime(new Date("2026-11-27T15:00:00Z"));
    await go(app, "Today"); await wait(app, 20_000);
    await go(app, "Services"); await press(app, "Check Planning Center now"); await wait(app, 10_000);
  }
  it.each(Object.keys(TWO))("two services, %s: Ask, its panel and the briefing say each one's own line, never that one read wasn't", async name => {
    vi.resetModules(); native.model = true;
    const row = TWO[name]!, app = await row.reach((await twoServices()).app);
    const steps = native.steps.length;
    const last = (seen: string, question: string) => seen.slice(seen.lastIndexOf(question));
    await go(app, "Today");
    for (const line of row.briefing) expect(dom.seen(), "briefing").toContain(line);
    if (!row.briefing.includes(YOUTH_UNREAD) && !row.briefing.includes(SUNDAY_UNREAD) && row.briefing.length) expect(dom.seen()).not.toMatch(NOT_YET_READ);
    expect(dom.seen()).not.toMatch(CLEAR);
    // (The church's own follow-up is on it.)
    if (row.panel.includes(CONNECT)) expect(dom.seen()).not.toContain("Nothing on this page is about your church yet");
    await go(app, "What happened"); await press(app, "Ask Ozzie");
    if (row.panel) expect(dom.seen(), "the panel").toContain(row.panel);
    for (const [question, said] of [["Is Sunday Morning covered?", row.sunday], ["Is Youth Night covered?", row.youth], ["Is anyone away?", row.both]] as const) {
      if (!said) continue;
      const seen = last(await typed(app, question), question);
      expect(seen, question).toContain(said);
      if (said === WAITS || said === YOUTH_WAITS || said === CONNECT) expect(seen, question).not.toMatch(NOT_YET_READ);
      if (said !== NOTHING_READ) expect(seen, question).not.toContain(NOTHING_READ);
      expect(seen, question).not.toMatch(CLEAR);
    }
    expect(native.steps).toHaveLength(steps);
  }, 180_000);
});

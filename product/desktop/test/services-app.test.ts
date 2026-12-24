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
import { nov22Capture, PEOPLE, TEAMS } from "../../../core/src/fictional-sunday.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import { wednesdayCapture, wednesdayWithOperations } from "../../../core/test/fixtures/service-days/wednesday.js";
import { withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { pickReply, planNext, SUNDAY_MORNING, YOUTH_NIGHT } from "./onboarding-fakes.js";
import { decisionsStorageKey } from "../../../core/src/sunday-decisions.js";

const ORG = "1001";
/** Sunday Morning's next plan, a week after the fictional Sunday. */
const NEXT_SUNDAY = planNext("92903333", "2026-11-29T09:00:00Z", ["2026-11-29T15:00:00Z"]);
const native = vi.hoisted(() => ({
  status: null as Record<string, unknown> | null, pick: null as unknown, calls: [] as [string, Record<string, unknown>][],
  /** Keeping watch's jobs as native lists them (none: it doesn't answer), and each AI step of a job's run. */
  jobs: [] as { runs: unknown[] }[], jobSteps: 0,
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
  /** Every request the scripted model received, exactly as sent. */
  steps: [] as { messages: { role: string; content: string }[] }[],
  /** Each check also reads rooms, follow-ups and group meetings (the fictional Calendar, People and Groups reads). */
  operations: false,
  /** Youth Night's plan on the first service's own Sunday, November 22, instead of Wednesday. */
  sameDay: false,
  /** The first service's room bookings read times out (review L3). */
  mainRoomsFail: false,
}));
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
      case "connection_status": return native.status;
      case "check_saved_connection": return native.status;
      case "dev_defaults": return { clientId: "", organization: "", serviceTypeId: "", planId: "", autopilot: false };
      case "planning_center_app": return true;
      case "connect_planning_center_app": native.status = { state: "waiting", organization: "", checked_at_ms: null, source: "", problem: null }; return native.status;
      case "list_sunday_recordings": return native.recordings.filter(r => r.organization === args.organization);
      case "pick_service": return native.pick;
      case "next_plan": return native.next === undefined ? new Promise(() => {}) : native.next;
      case "sunday_watching": {
        await native.watchingHold;
        const held = native.watching.get(args.organization as string);
        if (held && held.seq > (args.seq as number)) return held.seq;
        native.watching.set(args.organization as string, { seq: args.seq as number, ids: args.serviceTypeIds as string[] });
        return args.seq;
      }
      case "list_service_types": return { items: [{ id: "1500", name: "Sunday Morning" }, { id: "1700", name: "Youth Night" }], more: false };
      case "list_upcoming_plans": return { items: args.serviceTypeId === "1700"
        ? [{ id: "94000002", sort_date: "2026-12-02T19:00:00Z", dates: "December 2, 2026", title: null, series_title: null }]
        : [{ id: "92902197", sort_date: "2026-11-22T09:00:00Z", dates: "November 22, 2026", title: null, series_title: null }], more: false };
      case "changes_status": return native.changes ? { organization: ORG, on: true } : new Promise(() => {});
      case "load_sunday_recording": return { ...nov22Capture(), kind: "recording" };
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
        const asked = ++native.clock;
        await native.checkHold;
        const plan = String(args.planId);
        if (native.checkHoldFor?.plan === plan) await native.checkHoldFor.hold;
        // The first service is the fictional Sunday; Youth Night's plan is the fictional Wednesday, of its own service type.
        const second = native.sameDay ? nov22Capture() : native.operations ? wednesdayWithOperations() : wednesdayCapture();
        const youth = native.sameDay && native.operations ? withFictionalOperations(second) : second;
        const wednesday = native.ownTeams ? JSON.parse(JSON.stringify(youth).replace(/"75933(5[024])"/gu, '"86044$1"')) as ReturnType<typeof wednesdayCapture> : youth;
        const main = native.operations ? withFictionalOperations(nov22Capture()) : nov22Capture();
        if (native.mainRoomsFail) for (const r of main.reads.filter(x => x.collection === "calendar_resource_bookings")) { r.outcome = "timeout"; delete r.body; }
        const base = plan === "92902197" ? main : { ...wednesday, service_type_id: String(args.serviceTypeId) };
        const c = { ...base, plan_id: plan, completed_at: new Date().toISOString() };
        // As native: a service stopped since it was asked for keeps none, nor one the page's latest word leaves out.
        const word = native.watching.get(ORG);
        if (!((native.stops.get(`${ORG}:${c.service_type_id}`) ?? 0) > asked) && !(word && !word.ids.includes(c.service_type_id))) native.recordings.unshift({ organization: ORG, plan_id: plan, completed_at: c.completed_at, path_id: `sunday-${ORG}-${plan}-${Date.now()}.json`, service_type_id: c.service_type_id });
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
      case "background_info": return { fastSchedule: false, probe: false, tickMs: 30_000 };
      case "update_status": return null;
      case "notification_permission": return "unknown";
      case "model_status": return native.model
        ? { configured: true, route: "local", label: "AI model on this Mac (qwen3:8b)", setup: "ready", key_account: null, checked_at_ms: Date.parse("2026-11-20T15:00:00Z") }
        : { configured: false, route: "none", label: "", setup: "no-route" };
      case "agent_step": {
        const request = (args as { request: { messages: { role: string; content: string }[] } }).request;
        native.steps.push(structuredClone(request));
        return lookStep(request);
      }
      case "responsibility_list": if (!native.jobs.length) throw "unavailable"; return { paused_all: false, items: structuredClone(native.jobs) };
      case "responsibility_run_begin": return { run_id: "00000000-0000-4000-8000-0000000000aa", ai_steps: 6, checks_left: 5 };
      case "responsibility_run_end": return structuredClone(native.jobs[0]);
      case "responsibility_agent_step": native.jobSteps++; return jobStep((args as { request: Parameters<typeof jobStep>[0] }).request);
      case "set_no_ai": return { configured: false, route: "none", label: "", setup: "no-route" };
      case "own_key_providers": return [];
      case "managed_offer": return { open: false, reason: "closed" };
      default: return new Promise(() => {});
    }
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

const dom = installFakeDom();
const kept = new Map<string, string>();
/** The Stop watchings noted (watched-services.ts stopsOwed), by church, and noting some as a start would find them. */
const owedNow = () => Object.fromEntries((JSON.parse(kept.get("ozzie.stop-owed.v1") ?? "[]") as { organization: string; owed: unknown[] }[]).map(c => [c.organization, c.owed]));
const setOwed = (all: Record<string, unknown[]>) => kept.set("ozzie.stop-owed.v1", JSON.stringify(Object.entries(all).map(([organization, owed]) => ({ organization, owed }))));
const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, String(v)); },
  removeItem: (k: string) => { kept.delete(k); }, clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
Object.assign(globalThis, { localStorage: storage });
Object.assign(globalThis.window as object, { localStorage: storage });

const tick = () => new Promise(r => setTimeout(r, 0));
type Node = { tagName?: string; textContent: string; childNodes: unknown[]; getAttribute?: (a: string) => string | null };
const all = (n: { childNodes: unknown[] }): Node[] => [n as Node, ...n.childNodes.flatMap(c => all(c as { childNodes: unknown[] }))];
const nodes = () => all(dom.root as unknown as { childNodes: unknown[] });
const CONNECTED = { state: "connected", organization: ORG, checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), source: "Planning Center /oauth/userinfo", problem: null,
  found: true, found_at_ms: Date.parse("2026-11-20T15:00:00Z"), in_use: { organization: ORG, client_id: "", name: "Fictional Grace Church" }, organization_name: "Fictional Grace Church" };

let unmount: (() => Promise<void>) | null = null;
beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); vi.setSystemTime(new Date("2026-11-20T15:00:00Z")); native.status = null; native.pick = null;
  native.calls = []; native.recordings = []; native.serviceDeleteFails = 0; native.serviceDeleteHold = null; native.serviceDeletePartly = null; native.serviceListFails = 0; native.serviceListHold = null; native.checkHold = null; native.checkHoldFor = null; native.watchingHold = null; native.watching.clear(); native.stops.clear(); native.clock = 0; native.ownTeams = false; native.changes = false; native.made = false; native.model = false; native.steps = []; native.jobs = []; native.jobSteps = 0; native.operations = false;
  native.sameDay = false; native.mainRoomsFail = false; native.next = undefined; kept.clear(); });
afterEach(async () => { await unmount?.(); unmount = null; vi.useRealTimers(); });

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

  it.each([["1700", true], [undefined, true], ["1500", false], ["", false]])("the line saying which service moved on (kept for %s) goes with a Stop watching of it: %s (issue 231)", async (service, goes) => {
    const LINE = "ozzie.moved-on.v1", said = `Moved on to Wednesday, November 25 (${service === "1500" ? "Sunday Morning" : "Youth Night"}) because November 19 has passed.`;
    // (Kept a moment ago; one with no service was kept by an earlier version.)
    kept.set(LINE, JSON.stringify({ line: said, at: Date.now(), ...(service === undefined ? {} : { service }) }));
    const app = await oneService();
    await go(app, "Services");
    native.pick = pickReply(SUNDAY_MORNING, YOUTH_NIGHT);
    await press(app, "Watch another service");
    await waitFor(app, "Watch Youth Night");
    await press(app, "Watch Youth Night");
    await youthRead(app);
    await go(app, "Today");
    expect(dom.seen()).toContain(said);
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

  it.each(["ozzie.today.sunday-shown.v1", "ozzie.ledger.services.v1", "ozzie.moved-on.v1", "ozzie.asked.v1"])("a Stop watching that couldn't clear %s stays owed, and the next start finishes it (issue 231)", async key => {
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
    kept.set("ozzie.watched-day.v1", JSON.stringify({ ...kept0, service: null }));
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

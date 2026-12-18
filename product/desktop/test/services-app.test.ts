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
import { pickReply, SUNDAY_MORNING, YOUTH_NIGHT } from "./onboarding-fakes.js";

const ORG = "1001";
const native = vi.hoisted(() => ({
  status: null as Record<string, unknown> | null, pick: null as unknown, calls: [] as [string, Record<string, unknown>][],
  recordings: [] as { organization: string; plan_id: string; completed_at: string; path_id: string }[],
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
        const plan = String(args.planId);
        // The first service is the fictional Sunday; Youth Night's plan is the fictional Wednesday, of its own service type.
        const second = native.sameDay ? nov22Capture() : native.operations ? wednesdayWithOperations() : wednesdayCapture();
        const youth = native.sameDay && native.operations ? withFictionalOperations(second) : second;
        const wednesday = native.ownTeams ? JSON.parse(JSON.stringify(youth).replace(/"75933(5[024])"/gu, '"86044$1"')) as ReturnType<typeof wednesdayCapture> : youth;
        const main = native.operations ? withFictionalOperations(nov22Capture()) : nov22Capture();
        if (native.mainRoomsFail) for (const r of main.reads.filter(x => x.collection === "calendar_resource_bookings")) { r.outcome = "timeout"; delete r.body; }
        const base = plan === "92902197" ? main : { ...wednesday, service_type_id: String(args.serviceTypeId) };
        const c = { ...base, plan_id: plan, completed_at: new Date().toISOString() };
        native.recordings.unshift({ organization: ORG, plan_id: plan, completed_at: c.completed_at, path_id: `sunday-${ORG}-${plan}-${Date.now()}.json` });
        return c;
      }
      case "delete_sunday_plan_recordings": {
        const plans = args.planIds as string[];
        native.recordings = native.recordings.filter(r => r.organization !== args.organization || !plans.includes(r.plan_id));
        return null;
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
      case "responsibility_list": throw "unavailable";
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
  native.calls = []; native.recordings = []; native.ownTeams = false; native.changes = false; native.made = false; native.model = false; native.steps = []; native.operations = false;
  native.sameDay = false; native.mainRoomsFail = false; kept.clear(); });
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
    await press(app, "Stop watching");
    expect(dom.seen()).toContain("Stop watching Youth Night? Ozzie forgets its saved checks and your decisions for it on this Mac. Planning Center doesn't change.");
    // Nothing is deleted until the person says so.
    expect(native.calls.some(([c]) => c === "delete_sunday_plan_recordings")).toBe(false);
    await press(app, "Yes, stop watching it");
    await app.settle();
    expect(native.calls.filter(([c]) => c === "delete_sunday_plan_recordings").map(([, a]) => a)).toEqual([{ organization: ORG, planIds: ["94000001"] }]);
    expect(native.recordings.map(r => r.plan_id)).not.toContain("94000001");
    expect(native.recordings.map(r => r.plan_id)).toContain("92902197");
    expect(dom.seen()).not.toContain("across 2 services");
    expect(badge()).toBe(single);
    // The next round reads the first service only.
    const before = checked().length;
    await press(app, "Check Planning Center now");
    await app.settle();
    expect(checked().slice(before)).toEqual(["92902197"]);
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

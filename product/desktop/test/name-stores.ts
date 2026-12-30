// One made-up name in each store on this device that keeps a name past the check it came from, for church 1001
// (kept-names.test.ts reads each; church-systems-app.test.ts asks about each). Each value is written by the app's own code,
// from a made-up check or plan that holds the names, never by hand, so a name is read out of the shape it is really kept in
// (Codex review 20, #4). Fictional data only. A test that imports this mocks the native bridge first.
import { b1Capture, breezeCapture } from "../../../core/test/church-systems/fixtures.js";
import { kidsChoices, withSystemKids } from "../../../core/src/church-systems/kids.js";
import type { SystemCapture } from "../../../core/src/church-systems/types.js";
import { withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { CHECKED, nov22Capture, TEAMS } from "../../../core/src/fictional-sunday.js";
import { briefTarget, correctionEntry, followUpTarget, groupTarget, roomTarget, stopEntry, stopScopes, withEntry, type FeedbackEntry, type FeedbackTarget } from "../../../core/src/finding-feedback.js";
import type { HarnessData } from "../../../core/src/harness/index.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { bundledSkills } from "../../../core/src/harness/bundled-skills.js";
import { defaultPlan, TEMPLATES, untilLifetime, type Responsibility, type RunRow } from "../../../core/src/harness/responsibilities.js";
import { KIDS_DEFAULT_MIN, withKidsTeam } from "../../../core/src/kids-rules.js";
import { sundayOperations } from "../../../core/src/operations-capture.js";
import { DEFAULT_QUIET_HOURS } from "../../../core/src/schedule.js";
import { buildSundayBrief, type Finding } from "../../../core/src/sunday-brief.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import { decide, decisionsStorageKey, saveDecisions } from "../../../core/src/sunday-decisions.js";
import { runOf, type StoredValues } from "../engine/closed-run.js";
import { askedMark, askedMemory } from "../src/asked.js";
import { composedWriteup, createAppHarness } from "../src/harness-bridge.js";
import { markKidsTeam } from "../src/kids-question.js";
import { movedText } from "../src/move-on.js";
import { skipMemory, skipOf } from "../src/phone-skips.js";
import { createRunner, type ResponsibilityNative } from "../src/responsibility-runner.js";
import { moveRules, NO_CHURCH } from "../src/rules-in-use.js";
import { partKey } from "../src/services-merge.js";
import { choiceLine } from "../src/system-setup.js";
import { createSystemProactive } from "../src/system-watch.js";
import { decisionLines, todayMemory } from "../src/today-groups.js";
import type { WatchedDay } from "../src/watched-day.js";
import { alsoWatched } from "../src/watched-services.js";
import { calls, facts, fictionalData, payloadOf, scripted } from "./harness-fakes.js";

export interface NameStore { title: string; key: string; value: string; names: string[] }
const PLAN = "95550000", LATER = "2026-11-20T17:00:00.000Z", NIGHT = "2026-11-21T04:00:00.000Z", ZONE = "America/New_York";
const RULES: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const skills = await bundledSkills();

/** A store of this device, as the app's own code writes it. */
function device() {
  const data = new Map<string, string>();
  return { data, get: (k: string) => data.get(k) ?? null, set: (k: string, v: string) => { data.set(k, v); }, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
}
/** The same made-up data with its roles, rooms and follow-ups called something else, and the plan its own. */
const called = <T>(of: T, names: Readonly<Record<string, string>>): T =>
  JSON.parse(Object.entries(names).reduce((text, [was, is]) => text.replaceAll(JSON.stringify(was), JSON.stringify(is)), JSON.stringify(of).replaceAll("92902197", PLAN))) as T;
type Row = { id: string; attributes: Record<string, unknown> };
/** The fictional Sunday read at `at`; `worse`: someone confirmed has declined since, one more is needed, and a role is open that wasn't. */
function sunday(at: string, names: Readonly<Record<string, string>>, worse = false): SundayCapture {
  const c = called(withFictionalOperations(nov22Capture()), names), rows = (of: string) => c.reads.find(r => r.collection === of)!.body!.data as Row[];
  if (worse) { rows("team_members").find(m => m.id === "401")!.attributes["status"] = "D"; rows("needed_positions")[0]!.attributes["quantity"] = 2;
    rows("needed_positions").push({ ...structuredClone(rows("needed_positions")[0]!), id: "309", attributes: { quantity: 1, team_position_name: names["Lyrics"] ?? "Lyrics" } }); }
  const shift = (t: string) => new Date(Date.parse(t) + Date.parse(at) - Date.parse(c.completed_at)).toISOString();
  return { ...c, started_at: shift(c.started_at), completed_at: shift(c.completed_at), reads: c.reads.map(r => ({ ...r, checked_at: shift(r.checked_at) })) };
}
const briefOf = (names: Readonly<Record<string, string>>, rules = RULES) => ({ ...buildSundayBrief(sunday(CHECKED, names), rules, CHECKED), mode: "live" as const });
const card = (b: { findings: readonly Finding[] }, kind: Finding["kind"]) => b.findings.find(f => f.kind === kind)!;

/** What Keeping watch keeps of a first check and a worse one after it. */
function watched(names: Readonly<Record<string, string>>, lead?: string): StoredValues {
  const values: StoredValues = { "ozzie.settings.v1": JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "1500", planId: PLAN }),
    "ozzie.rules.v1": JSON.stringify({ ...RULES, sundayLeads: lead ? [{ team_id: TEAMS.nursery, lead_position: lead }] : [] }) };
  return [CHECKED, LATER].reduce((kept, now, i) => ({ ...kept, ...runOf({ device: "iphone", values: kept, now, timeZone: ZONE, church: "1001", startedAt: now,
    reads: [{ serviceTypeId: "1500", planId: PLAN, main: true, capture: sunday(now, names, i > 0) }] }).writes }), values);
}
/** The same of a church on B1 Church, whose vocalist declines. */
async function watchedSystem(names: Readonly<Record<string, string>>) {
  const store = device(), base = called(b1Capture(), names);
  let now = "2026-11-20T15:00:04Z", worse = false;
  const p = createSystemProactive({ store, now: () => now, timeZone: () => "UTC", notify: async () => {}, found: () => {}, timers: { setInterval: () => 0, clearInterval: () => {} },
    check: async (): Promise<SystemCapture> => ({ ...base, started_at: now, completed_at: now, assignments: base.assignments.map(a => worse && a.id === "ASN-rowan" ? { ...a, status: "declined" } : a) }) });
  p.start({ onStatus: () => {}, onCapture: () => {}, onFailure: () => {}, context: () => ({ settings: { clientId: "", organization: "", serviceTypeId: "", planId: "" }, rules: RULES, status: null,
    system: { connection: { system: "b1", church_id: base.church.id, church_name: "", address: "", service_id: base.service!.id, service_day: "2026-11-22", service_name: null, zone: "America/Chicago", result_seen: true }, read: async () => base } }) });
  await p.tick();
  now = LATER; worse = true;
  await p.tick();
  return store.data;
}

/** What the jobs keep of a first run, and of one that night, its notice held for the morning, with its write-up. */
async function jobs(names: Readonly<Record<string, string>>) {
  const store = device(), items: Responsibility[] = [], id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  let now = CHECKED, runs = 0;
  const native: ResponsibilityNative = {
    list: async () => ({ paused_all: false, items: structuredClone(items) }),
    create: async plan => { const t = TEMPLATES[plan.template]; items.push({ ...structuredClone(plan), id: id(1), title: t.title, skill_id: t.skill_id, status: "active", created_at: now, confirmed_at: now, runs: [], open_run: null }); return structuredClone(items[0]!); },
    edit: async () => items[0]!, pause: async () => items[0]!, resume: async () => items[0]!, stop: async () => items[0]!, pauseAll: async () => ({ paused_all: false, items }),
    begin: async (_id, trigger) => { const run: RunRow = { run_id: id(100 + ++runs), trigger, started_at: now, ended_at: null, outcome: null, code: null, noticed: 0, drafts: 0, ai_steps: 0 }; items[0]!.runs.unshift(run); items[0]!.open_run = run; return { run_id: run.run_id, ai_steps: 6, checks_left: 5 }; },
    end: async (_id, _run, outcome) => { Object.assign(items[0]!.runs[0]!, { ended_at: now, outcome }); items[0]!.open_run = null; return structuredClone(items[0]!); },
  };
  const m = scripted([() => calls(["sunday.overview"]), r => facts([String(payloadOf(r, "sunday.overview")?.["fact"])])]);
  const harness = createAppHarness({ workspace_id: "church", data: called(fictionalData(), names) as HarnessData, skills, session: new HarnessSession(), loop: "ts", step: m.model });
  const written = composedWriteup(harness, await harness.runSkill("sunday-ready"))!;
  const runner = createRunner({ native, store, now: () => now, notify: async () => {} });
  runner.keepWriteupsFor("1001");
  runner.start({ context: () => ({ ready: true, granted: ["services"], rules: RULES, zone: ZONE, macZone: ZONE, quiet: DEFAULT_QUIET_HOURS, urgentWithinHours: 48, modelReady: true }),
    check: async () => sunday(now, names, now !== CHECKED), prepare: async () => ({ status: "verified", code: null, ai_steps: 2, writeup: written }) });
  await runner.create({ ...defaultPlan("keep-sunday-covered", CHECKED, ZONE), lifetime: untilLifetime("2026-11-22", ZONE)! });
  await runner.tick();
  now = NIGHT;
  await runner.tick();
  return store.data;
}

/** Church rules as the person's own choices make them: a lead, kids teams marked in Church rules and by Today's question, and cards set aside. */
function churchRules(say: (name: string) => string) {
  const names = { Greeter: say("Plaza Host"), Nursery: say("Foyer Steward"), Lyrics: say("Gable Host"), "Sanctuary (fictional)": say("Cedar Loft"), "Welcome follow-up (fictional)": say("Welcome Walk"), "Call a first-time guest": say("Knock on the door") };
  const capture = sunday(CHECKED, names), rules = { ...RULES, sundayLeads: [{ team_id: TEAMS.nursery, lead_position: say("Terrace Captain") }] };
  // (Someone confirmed as Greeter has a blockout too, whose card says the role with their place in it.)
  Object.assign(capture.reads.find(r => r.collection === "person_blockouts" && r.person_id === "501")!, { body: { data: [{ type: "Blockout", id: "809", attributes: { starts_at: "2026-11-21T05:00:00Z", ends_at: "2026-11-23T05:00:00Z", repeat_frequency: "no_repeat" } }], meta: { count: 1, total_count: 1 } } });
  const brief = buildSundayBrief(capture, rules, CHECKED), ops = sundayOperations(capture, rules, { now: CHECKED })!;
  const quiet = briefTarget(card(briefOf({ Lyrics: say("Patio Host") }), "pending"), PLAN);
  const about = (t: FeedbackTarget) => correctionEntry(t, "", CHECKED);
  const step = ops.result!.findings.find(f => f.kind === "unowned-overdue"), room = ops.result!.findings.find(f => f.kind === "room-overlap");
  const entries: FeedbackEntry[] = [
    ...(["needs-people", "lead-missing", "blockout", "pending"] as const).flatMap(k => { const f = card(brief, k); return f ? [about(briefTarget(f, PLAN))] : []; }),
    ...(room?.kind === "room-overlap" ? [about(roomTarget(room, PLAN, ops.labels))] : []),
    ...(step?.kind === "unowned-overdue" ? [about(followUpTarget(step, PLAN, ops.labels))] : []),
    ...ops.group_meetings.map(m => about(groupTarget(m, PLAN))),
    stopEntry(quiet, stopScopes(quiet).find(s => s.position && !s.person_id)!, CHECKED),
  ];
  // As Church rules marks one (kids-rules-section.tsx), by its roles' names; and as Today's question does (App.tsx teamsSeen).
  const marked = markKidsTeam(withKidsTeam(rules, "79", KIDS_DEFAULT_MIN, [say("Nursery Rocker"), say("Toddler Rocker")].join(", ")), "80", [say("Cradle Helper"), say("Rattle Helper")].join(" and "));
  const breeze = called(breezeCapture(), { Teacher: say("Creche Helper") }), b1 = called(b1Capture(), { Vocals: say("Sandbox Helper"), Guitar: say("Swing Helper") });
  // (A B1 Church team with no name of its own there is called by its roles'.)
  for (const key of Object.keys(b1.labels ?? {})) if (key.startsWith("team:")) delete (b1.labels as Record<string, string>)[key];
  const kids = [["breeze:cedar", breeze], ["b1:cedar", b1]].reduce((r, [church, c]) => kidsChoices(c as SystemCapture).reduce((x, k) => withSystemKids(x, church as string, k.id, KIDS_DEFAULT_MIN, k.name), r), marked);
  return { ...kids, feedback: entries.reduce<FeedbackEntry[]>((list, e) => withEntry(list, e), []) };
}

/** Every such store, each name in it as `say` puts it. */
export async function storesWithNames(say: (name: string) => string = name => name): Promise<NameStore[]> {
  const of = (title: string, key: string, names: string[], value: string | null | undefined): NameStore => ({ title, key, value: value ?? "", names: names.map(say) });
  const roles = (Greeter: string, Nursery = "", Lyrics = "") => ({ Greeter: say(Greeter), ...(Nursery ? { Nursery: say(Nursery) } : {}), ...(Lyrics ? { Lyrics: say(Lyrics) } : {}) });
  const one = (Greeter: string) => { const brief = briefOf(roles(Greeter)); return { brief, need: brief.findings.find(f => f.kind === "needs-people" && f.position?.name === say(Greeter))! }; };
  const system = async (Vocals: string, Guitar: string) => watchedSystem({ Vocals: say(Vocals), Guitar: say(Guitar) });
  const marks = device(), skips = device(), today = device(), decisions = device(), services = device();
  const portico = one("Portico Host");
  askedMemory(marks, () => "2026-11-20").add(askedMark(portico.brief, portico.need, portico.need.people!.suggestions[0]!.person_id, CHECKED, "1001")!);
  const veranda = one("Veranda Host");
  skipMemory(skips, () => "2026-11-20").add(skipOf('["church","1001"]', veranda.brief, veranda.need, CHECKED)!);
  const narthex = one("Narthex Host"), decisionsKey = decisionsStorageKey("live", "1001", PLAN);
  saveDecisions(decisions, decisionsKey, [decide(narthex.need, "covered-outside", "Someone is coming", CHECKED)]);
  // Today shows two services, one changed since, and what the other's check couldn't read.
  const shown = (at: string, n: number) => ({ plan_id: PLAN, checked_at: at, checks: { "": at, 95550001: at },
    values: { ...decisionLines([{ finding: one("Balcony Usher").need, state: "open" }] as never, { rooms: 0, followUps: 0 }, ZONE).values, [partKey("95550001", one("Rotunda Usher").need.key)]: n } });
  const memory = todayMemory(today);
  memory.showSunday(shown(CHECKED, 1)); memory.showSunday(shown(LATER, 2));
  memory.noteSeen([`sunday:${PLAN}`], CHECKED, undefined, [one("Arcade Usher").need.key]);
  alsoWatched(services).set("2002", [{ serviceTypeId: "8002", planId: "9002", name: say("Harvest Vigil"), sort_date: null, times: [], zone: null, past: [] }]);
  const moved = (line: string, service: string, church: string) => JSON.stringify({ line, at: Date.parse(CHECKED), service, church });
  const day: WatchedDay & { planId: string; serviceTypeId: string; organization: string; names: Record<string, string> } =
    { planId: "92902197", serviceTypeId: "1500", organization: "1001", sort_date: null, times: [], zone: null, service: null, names: { 1800: say("Lakeside Gathering") } };
  const quad = moveRules({ ...RULES, sundayLeads: [{ team_id: TEAMS.nursery, lead_position: say("Quad Captain") }] }, { ...NO_CHURCH, church: "2002" }, "1001", "Fictional Hill Church")!;
  return [
    of("what a check is compared with", "ozzie.proactive.sundays.v1", ["Courtyard Greeter", "Lantern Host", "Cello Player"], watched(roles("Courtyard Greeter", "Lantern Host", "Cello Player"), "Coordinator")["ozzie.proactive.sundays.v1"]),
    of("what a B1 Church or Breeze check is compared with", "ozzie.proactive.system.sundays.v1", ["Harbor Usher", "Viola Player"], (await system("Harbor Usher", "Viola Player")).get("ozzie.proactive.system.sundays.v1")),
    of("What changed", "ozzie.proactive.history.v1", ["Trellis Host", "Trumpet Player"], watched(roles("Trellis Host", "", "Trumpet Player"))["ozzie.proactive.history.v1"]),
    of("What changed on another system", "ozzie.proactive.system.history.v1", ["Orchard Host"], (await system("Orchard Host", "Olive Host")).get("ozzie.proactive.system.history.v1")),
    of("a notice held for later", "ozzie.proactive.waiting.v1", ["Belfry Ringer"], watched(roles("Belfry Ringer"))["ozzie.proactive.waiting.v1"]),
    of("a job's memory", "ozzie.responsibilities.state.v1", ["Gazebo Greeter", "Pergola Host"], (await jobs(roles("Gazebo Greeter", "Pergola Host"))).get("ozzie.responsibilities.state.v1")),
    of("what a job noticed", "ozzie.responsibilities.noticed.v1", ["Atrium Host"], (await jobs(roles("Atrium Host"))).get("ozzie.responsibilities.noticed.v1")),
    of("a job's notice held for later", "ozzie.responsibilities.held.v1", ["Cloister Guide"], (await jobs(roles("Greeter", "", "Cloister Guide"))).get("ozzie.responsibilities.held.v1")),
    of("a job's write-up", "ozzie.responsibilities.writeups.v1", ["Marquee Usher", "Juniper Room"], (await jobs({ ...roles("Marquee Usher"), "Sanctuary (fictional)": say("Juniper Room") })).get("ozzie.responsibilities.writeups.v1")),
    of("a decision", decisionsKey, ["Narthex Host"], decisions.get(decisionsKey)),
    of("a \"Looks good — I'll send it\" mark", "ozzie.asked.v1", ["Portico Host"], marks.get("ozzie.asked.v1")),
    of("a phone's skip", "ozzie.phone.skips.v1", ["Veranda Host"], skips.get("ozzie.phone.skips.v1")),
    of("what Today last showed", "ozzie.today.sunday-shown.v1", ["Balcony Usher", "Rotunda Usher"], today.get("ozzie.today.sunday-shown.v1")),
    of("what Today couldn't read then", "ozzie.today.unread-then.v1", ["Arcade Usher"], today.get("ozzie.today.unread-then.v1")),
    of("Church rules", "ozzie.rules.v1", ["Terrace Captain", "Nursery Rocker", "Toddler Rocker", "Cradle Helper", "Rattle Helper", "Plaza Host", "Foyer Steward", "Cedar Loft", "Welcome Walk", "Knock on the door", "Patio Host", "Gable Host", "Creche Helper", "Sandbox Helper", "Swing Helper"], JSON.stringify(churchRules(say))),
    of("Church rules kept for each church", "ozzie.rules-by-church.v1", ["Quad Captain"], JSON.stringify(quad.store)),
    of("\"Moved on to\"", "ozzie.moved-on.v1", ["Recovery Night"], moved(movedText({ sort_date: "2026-11-25T18:00:00Z", times: [] }, say("Recovery Night"), "2026-11-19", ZONE), "1700", "1001")),
    of("\"Moved on to\" on another system", "ozzie.moved-on.v1", ["Vesper Night"], moved(`Moved on to ${choiceLine({ day: "2026-11-25", name: say("Vesper Night"), time: "18:00" })} because November 19, 2026 has passed.`, "", "breeze:cedar")),
    of("a service watched", "ozzie.also-watched.v1", ["Harvest Vigil"], services.get("ozzie.also-watched.v1")),
    of("the first service's own name, kept with its plan", "ozzie.watched-day.v1", ["Lakeside Gathering"], JSON.stringify(day)),
  ];
}

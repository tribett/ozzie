// "Use Ozzie's last check in other AI apps" (harness plan H5): off by default, shares only the agent tools'
// placeholder results through the native check, and says so in plain words. Fictional data only.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
import { ConnectionPage, SHARE_BODY, SHARE_HOW } from "../src/connection-page.js";
import { contentKey, copyIdFor, SHARE_START_PROBLEM, SHARE_STOP_PROBLEM, shareable, SharingControl, syncShared, type ShareContext, type SharingView } from "../src/share-check.js";
import { checksKey, deletedChecks } from "../src/deleted-checks.js";
import type { ConnectionStatus } from "../src/connection.js";
import { exampleCapture, exampleSystem } from "../../../core/src/example.js";
import { systemHarnessCapture } from "../../../core/src/church-systems/index.js";
import type { HarnessData } from "../../../core/src/harness/tools.js";
import { namedIn } from "../../../core/src/harness/names.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { HARNESS_LIMITS } from "../../../core/src/harness/contract.js";
import { checkText } from "../../../core/mcp/render.js";
import { syncShortcuts } from "../src/siri-shortcuts.js";
import { COPY_ID, parseSharedCheck, SHARED_TOOLS, sharedCheckText } from "../../../core/mcp/snapshot.js";
import { harnessData } from "../../../core/test/harness/fixtures.js";
import type { ToolEnvelope } from "../../../core/src/harness/contract.js";
import type { SundayCapture } from "../../../core/src/sunday-capture.js";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replaceAll("&quot;", "\"").replace(/\s+/g, " ");

const ORG = "1001";
const connected = (organization = ORG) => ({ state: "connected", organization, checked_at_ms: 1, source: "", problem: null }) as ConnectionStatus;
const here: ShareContext = { organization: ORG, status: connected() };
const commands = (invoke: { mock: { calls: unknown[][] } }) => invoke.mock.calls.map(c => c[0] as string);

/** The saved checks deleted a moment after this one ended. */
const deletedAfter = (check: { completed_at: string }) => {
  let now = Date.parse(check.completed_at) + 1000;
  const deletions = deletedChecks(() => now);
  deletions.mark();
  now += 3_600_000;
  return { deleted: deletions.has };
};

describe("turning sharing on and off", () => {
  it("is off unless native says it's on, and off when native can't say", async () => {
    for (const [answer, on] of [[false, false], [true, true], [new Error("unavailable"), false]] as const) {
      const shown: SharingView[] = [];
      const control = new SharingControl((async () => { if (answer instanceof Error) throw answer; return answer; }) as never, v => shown.push(v));
      expect(control.view).toEqual({ on: false, problem: null });
      await control.load();
      expect(control.view).toEqual({ on, problem: null });
    }
  });

  it("a choice made while native is still answering wins", async () => {
    let answer!: (on: boolean) => void;
    const invoke = vi.fn(async (command: string) => command === "sharing_check_status" ? new Promise<boolean>(r => { answer = r; }) : undefined);
    const control = new SharingControl(invoke as never, () => {});
    const loading = control.load();
    await new Promise(r => setTimeout(r, 0));
    const choosing = control.change(false);
    answer(true);
    await Promise.all([loading, choosing]);
    expect(control.view).toEqual({ on: false, problem: null });
  });

  it("asks native to turn it on and off; a copy it couldn't remove is said plainly and it stays on to try again", async () => {
    const invoke = vi.fn(async (command: string) => { if (command === "stop_sharing_check" && invoke.mock.calls.length === 2) throw "unavailable"; });
    const control = new SharingControl(invoke as never, () => {});
    await control.change(true);
    expect(control.view).toEqual({ on: true, problem: null });
    await control.change(false);
    expect(control.view).toEqual({ on: true, problem: SHARE_STOP_PROBLEM });
    await control.change(false);
    expect(control.view).toEqual({ on: false, problem: null });
    expect(commands(invoke)).toEqual(["start_sharing_check", "stop_sharing_check", "stop_sharing_check"]);
  });

  it("a failure to turn it on leaves it off and says so", async () => {
    const control = new SharingControl((async () => { throw "unavailable"; }) as never, () => {});
    await control.change(true);
    expect(control.view).toEqual({ on: false, problem: SHARE_START_PROBLEM });
  });
});

describe("sharing the last check", () => {
  it("hands native only the shared tools' placeholder results and one copy id per set of labels, which the server accepts", async () => {
    const invoke = vi.fn(async () => undefined);
    const data = harnessData({ mode: "live" });
    const session = new HarnessSession();
    expect(await syncShared(data, session, here, invoke as never)).toBe(true);
    expect(invoke).toHaveBeenCalledTimes(1);
    const [command, args] = invoke.mock.calls[0] as unknown as [string, { envelopes: string[]; copyId: string }];
    expect(command).toBe("share_last_check");
    const envelopes = args.envelopes.map(e => JSON.parse(e) as ToolEnvelope);
    expect(envelopes.map(e => e.tool)).toEqual([...SHARED_TOOLS]);
    const all = args.envelopes.join("\n");
    expect(namedIn(all, data.capture!.names, "strict")).toBe(false);
    expect(args.copyId).toMatch(COPY_ID);
    expect(copyIdFor(session)).toBe(args.copyId);
    expect(copyIdFor(new HarnessSession())).not.toBe(args.copyId);
    expect(parseSharedCheck(sharedCheckText(envelopes, [], "2026-11-20T15:06:00Z", args.copyId))).not.toBeNull();
  });

  it("says the day still to come of a plan of several days, and nothing else differently (Codex review 3, M7)", async () => {
    const saved = async (context: ShareContext) => {
      const invoke = vi.fn(async () => undefined);
      expect(await syncShared(harnessData({ mode: "live" }), new HarnessSession(), context, invoke as never)).toBe(true);
      return (invoke.mock.calls[0] as unknown as [string, { envelopes: string[] }])[1].envelopes.map(e => JSON.parse(e) as ToolEnvelope);
    };
    const own = await saved(here), later = await saved({ ...here, day: "2026-11-23", through: "2026-11-23T23:59:59-05:00" });
    const sunday = (e: ToolEnvelope) => (e.payload as { sunday?: string }).sunday;
    expect(own.map(sunday).filter(Boolean)).toEqual(["2026-11-22"]);
    expect(later.map(sunday).filter(Boolean)).toEqual(["2026-11-23"]);
    expect(parseSharedCheck(sharedCheckText(later, [], "2026-11-20T15:06:00Z", "B4K7Q2X9M3T8"))).not.toBeNull();
  });

  it("says each day of several services, whose counts are of them all (Codex review 5, M7)", async () => {
    const invoke = vi.fn(async () => undefined);
    expect(await syncShared(harnessData({ mode: "live" }), new HarnessSession(), { ...here, day: ["2026-11-22", "2026-11-25"], through: ["2026-11-22T23:59:59-05:00", "2026-11-25"] }, invoke as never)).toBe(true);
    const envelopes = (invoke.mock.calls[0] as unknown as [string, { envelopes: string[] }])[1].envelopes.map(e => JSON.parse(e) as ToolEnvelope);
    expect(envelopes.map(e => (e.payload as { sunday?: unknown }).sunday).filter(Boolean)).toEqual([["2026-11-22", "2026-11-25"]]);
    expect(parseSharedCheck(sharedCheckText(envelopes, [], "2026-11-20T15:06:00Z", "B4K7Q2X9M3T8"))).not.toBeNull();
  });

  /** Four services of ten teams and forty people each, the most the app watches and reads (watched-services.ts MAX_WATCHED, sunday_check.rs MAX_TEAMS and MAX_PEOPLE), with something to say of every one; `only`: that many pending requests, and nothing else. */
  const largest = (only?: number): HarnessData => {
    const data = harnessData({ mode: "live" }), brief = data.brief!, ops = data.operations!;
    const of = (kind: string) => brief.findings.find(f => f.kind === kind)!, need = of("needs-people"), pending = of("pending"), streak = of("streak");
    const names = ["Early", "Late", "Evening", "Youth"], many = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
    const team = (i: number, name: string) => ({ ...need.position!, id: `${7000 + i}`, team_id: `${7000 + i}`, name });
    const asked = many(only ?? 160, i => ({ ...pending, id: `p${i}`, key: `p${i}`, person_id: `${9000 + i}`, position: team(i % 40, `Role ${i}`) }));
    if (only !== undefined) return { ...data, operations: { ...ops, group_meetings: [], result: { ...ops.result!, findings: [], uncertainties: [] } }, brief: { ...brief, findings: asked } };
    const findings = [...many(40, i => ({ ...need, id: `n${i}`, key: `n${i}`, position: team(i, `Greeter ${i}`) })),
      ...many(40, i => ({ ...need, kind: "lead-missing" as const, id: `l${i}`, key: JSON.stringify(["lead", `${7000 + i}`]), position: team(i, `Greeter ${i}`), pending_leads: [`${9000 + i * 2}`, `${9001 + i * 2}`] })),
      ...asked, ...many(160, i => ({ ...streak, id: `s${i}`, key: `s${i}`, person_id: `${9000 + i}` }))];
    const room = ops.result!.findings.find(f => f.kind === "room-overlap")!, late = ops.result!.findings.find(f => f.kind === "unowned-overdue")!;
    const lines = (what: string) => many(80, i => `${what} ${i + 2} people couldn't be checked for this service time.`);
    return { ...data, serviceOfTeam: Object.fromEntries(many(40, i => [`${7000 + i}`, names[i % 4]!])), services: names.map((name, i) => ({ name, read: true, first: i === 0 })),
      brief: { ...brief, findings: findings as typeof brief.findings, not_checked: lines("Blockouts for") },
      rules: { ...data.rules, sundayLeads: many(40, i => ({ team_id: `${7000 + i}`, lead_position: `Leader ${i}` })), rooms: many(120, i => ({ room_id: `${300 + i}`, exclusive: true, setup_minutes: 15 })) },
      operations: { ...ops, not_checked: lines("Group meetings for"), group_meetings: many(160, i => ({ ...ops.group_meetings[0]!, person_id: `${9000 + i}` })),
        result: { ...ops.result!, findings: [...many(60, i => ({ ...room, resource_id: `room${300 + i}` })), ...many(60, i => ({ ...late, workflow_id: `workflow${400 + i % 10}`, step_id: `step${500 + i}` }))] as NonNullable<typeof ops.result>["findings"] } } };
  };
  /** What native is given for other AI apps and for Siri; it refuses the whole copy for one result over its limit (agent.rs ENVELOPE_CHARS). */
  const given = async (data: HarnessData, context: ShareContext) => {
    const sent: Record<string, string[]> = {};
    const invoke = async (command: string, args: { envelopes: string[] }) => { sent[command] = args.envelopes; };
    await syncShared(data, new HarnessSession(), context, invoke as never);
    await syncShortcuts(data, new HarnessSession(), context, invoke as never);
    return { apps: sent["share_last_check"]!, siri: sent["save_shortcuts_check"]! };
  };
  const DATES = ["2026-11-22", "2026-11-23", "2026-11-25", "2026-11-28", "2026-11-29"];
  const over = (e: string) => e.length > HARNESS_LIMITS.envelopeChars ? [`${(JSON.parse(e) as ToolEnvelope).tool}: ${e.length}`] : [];

  it("a copy of however many rows and days is measured as it is given (Codex review 18, #8)", async () => {
    const wrong: string[] = [];
    for (let n = 20; n <= 45; n++) for (let days = 0; days <= DATES.length; days++) {
      const day = DATES.slice(0, days), context = days ? { ...here, day, through: day.map(d => `${d}T23:59:59-05:00`) } : here;
      const { apps, siri } = await given(largest(n), context);
      wrong.push(...[...apps, ...siri].flatMap(over).map(t => `${n} people, ${days} days: ${t}`));
      const said = [apps, siri].map(list => (JSON.parse(list.find(e => e.includes("sunday.overview"))!) as { payload: { sunday: unknown } }).payload.sunday);
      expect(said).toEqual(days ? [day, day.map(d => `${d}T23:59:59-05:00`)] : ["2026-11-22", "2026-11-22"]);
    }
    expect(wrong).toEqual([]);
  });

  it("the largest church the app reads keeps its copies, every list shortened with its count kept (Codex review 18, part A, L1)", async () => {
    const { apps, siri } = await given(largest(), { ...here, day: DATES, through: DATES.map(d => `${d}T23:59:59-05:00`) });
    expect([...apps, ...siri].flatMap(over)).toEqual([]);
    const envelopes = apps.map(e => JSON.parse(e) as ToolEnvelope), copy = parseSharedCheck(sharedCheckText(envelopes, [], "2026-11-20T15:06:00Z", "B4K7Q2X9M3T8"))!;
    expect(envelopes.map(e => e.tool)).toEqual([...SHARED_TOOLS]);
    const of = (tool: (typeof SHARED_TOOLS)[number]) => checkText(copy, [tool], Date.parse("2026-11-20T15:06:00Z"));
    expect(of("sunday.pending_requests")).toContain("Planning Center shows 160 pending requests and 80 scheduled leads who haven't accepted.");
    expect(of("sunday.rule_checkins")).toContain("160 people reached that");
    expect(of("rooms.conflicts")).toContain("60 room booking overlaps need review.");
    // Each says how many it leaves out: rows listed and left out are all of them, and some of each kind are listed.
    const rows = { "sunday.overview": 40 + 40 + 160 + 160 + 60 + 60 + 160, "sunday.pending_requests": 160 + 80, "sunday.rule_checkins": 160, "sunday.not_checked": 160, "rules.current": 160 } as const;
    for (const [tool, all] of Object.entries(rows)) {
      const p = envelopes.find(e => e.tool === tool)!.payload as Record<string, unknown>, left = p["left_out_for_length"] as number;
      const lists = Object.entries(p).filter(([k, v]) => Array.isArray(v) && k !== "sunday").map(([, v]) => (v as unknown[]).length);
      expect(left, tool).toBeGreaterThan(0);
      expect(lists.reduce((a, b) => a + b, left), tool).toBe(all);
      expect(Math.min(...lists), tool).toBeGreaterThan(0);
      expect(of(tool as (typeof SHARED_TOOLS)[number]), tool).toContain(`${left} findings were left out of this copy.`);
    }
  }, 60_000);

  it("compares the checks of several services by which ones they are, never by all they hold (Codex review 5, L2)", () => {
    const data = harnessData({ mode: "live" }), of = (c: SundayCapture) => ({ ...data, captures: [{ service: "Sunday Morning", capture: data.capture! }, { service: "Youth Night", capture: c }] });
    const other = { ...data.capture! };
    expect(contentKey(of(other))).toBe(contentKey(of(other)));
    expect(contentKey(of(other))).not.toBe(contentKey(of({ ...other })));
    expect(contentKey(of(other))).not.toContain("team_members");
  });

  const cases: [string, HarnessData, ShareContext][] = [
    ["no check yet", { ...harnessData(), capture: null, brief: null, operations: null, mode: "live" }, here],
    ["another church's check", harnessData({ mode: "live" }), { organization: "2002", status: connected("2002") }],
    ["no church in Settings", harnessData({ mode: "live" }), { organization: "", status: connected() }],
    ["the connection not known yet", harnessData({ mode: "live" }), { organization: ORG, status: null }],
    ["Planning Center disconnected", harnessData({ mode: "recording" }), { organization: ORG, status: { ...connected(), state: "disconnected" } }],
    ["a connection bound to another church", harnessData({ mode: "live" }), { organization: ORG, status: connected("2002") }],
  ];
  it.each(cases)("removes the copy, sharing nothing, with %s", async (_label, data, context) => {
    const invoke = vi.fn(async () => undefined);
    expect(shareable(data, context)).toBe(false);
    expect(await syncShared(data, new HarnessSession(), context, invoke as never)).toBe(false);
    expect(commands(invoke)).toEqual(["clear_shared_check"]);
  });

  it("removes the copy once the check's saved recordings are deleted, and shares the next check", async () => {
    const invoke = vi.fn(async () => undefined);
    const data = harnessData({ mode: "live" });
    const { deleted } = deletedAfter(data.capture!);
    expect(await syncShared(data, new HarnessSession(), { ...here, deleted }, invoke as never)).toBe(false);
    expect(commands(invoke)).toEqual(["clear_shared_check"]);
    // The same check in another object is still the deleted one; a check read since is not.
    const again = harnessData({ mode: "live" }), later = (at: string) => new Date(Date.parse(at) + 60_000).toISOString();
    expect(await syncShared(again, new HarnessSession(), { ...here, deleted }, invoke as never)).toBe(false);
    const next = { ...again, capture: { ...again.capture!, started_at: later(again.capture!.completed_at), completed_at: later(later(again.capture!.completed_at)) } };
    expect(await syncShared(next, new HarnessSession(), { ...here, deleted }, invoke as never)).toBe(true);
    // One that ended since, but began before: still a deleted one (Codex review 2, H8).
    expect(await syncShared({ ...next, capture: { ...next.capture, started_at: again.capture!.started_at } }, new HarnessSession(), { ...here, deleted }, invoke as never)).toBe(false);
    // Joined from several services' checks: not while any of them is a deleted one, whichever stands for them all.
    expect(await syncShared(next, new HarnessSession(), { ...here, deleted, checks: [next.capture!, data.capture!] }, invoke as never)).toBe(false);
  });

  it("shares the fictional example whatever church is set, since it holds no church's data", async () => {
    const invoke = vi.fn(async () => undefined);
    expect(await syncShared(harnessData(), new HarnessSession(), { organization: "", status: null }, invoke as never)).toBe(true);
    expect(commands(invoke)).toEqual(["share_last_check"]);
  });

  it("a refused share removes the copy rather than keep an older one, and doesn't stop later shares", async () => {
    const invoke = vi.fn(async (command: string) => { if (command === "share_last_check" && invoke.mock.calls.length === 1) throw "invalid"; });
    expect(await syncShared(harnessData(), new HarnessSession(), here, invoke as never)).toBe(false);
    expect(commands(invoke)).toEqual(["share_last_check", "clear_shared_check"]);
    expect(await syncShared(harnessData(), new HarnessSession(), here, invoke as never)).toBe(true);
  });

  it("a copy that couldn't be removed is reported to the caller", async () => {
    const invoke = vi.fn(async () => { throw "unavailable"; });
    await expect(syncShared(harnessData({ mode: "live" }), new HarnessSession(), { organization: "2002", status: null }, invoke as never)).rejects.toBe("unavailable");
  });

  it("removes the copy only after a share already in flight, so turning it off can't be undone by a late share", async () => {
    const order: string[] = [];
    let release!: () => void;
    const slow = new Promise<void>(r => { release = r; });
    const invoke = vi.fn(async (command: string) => { if (command === "share_last_check") await slow; order.push(command); });
    const sharing = syncShared(harnessData(), new HarnessSession(), here, invoke as never);
    const stopping = new SharingControl(invoke as never, () => {}).change(false);
    await new Promise(r => setTimeout(r, 20));
    expect(order).toEqual([]);
    release();
    await Promise.all([sharing, stopping]);
    expect(order).toEqual(["share_last_check", "stop_sharing_check"]);
  });
});

describe("deleting the saved checks", () => {
  it("takes a check that began before it, whenever it ended, and none that began since; none before anything is deleted", () => {
    let now = Date.parse("2026-11-20T15:00:00.000Z");
    const deletions = deletedChecks(() => now), from = (started_at: string) => deletions.has({ started_at });
    expect(from("2026-11-20T14:00:00.000Z")).toBe(false);
    deletions.mark();
    now += 60_000;
    expect(["2026-11-20T14:59:59.999Z", "2026-11-20T15:00:00.000Z", "2026-11-20T15:00:00.001Z", "not a time"].map(from)).toEqual([true, true, false, true]);
    // The clock put back an hour: what was deleted stays so, and a check from then on is a new one.
    now -= 3_600_000;
    expect(["2026-11-20T15:00:00.000Z", "2026-11-20T14:59:59.000Z"].map(from)).toEqual([true, true]);
    now += 5_000;
    expect(from("2026-11-20T14:01:03.000Z")).toBe(false);
  });
  it("says whose saved copies went: another church's are kept, though what is held of it is shared no more (Codex review 5, H1)", () => {
    const deletions = deletedChecks(() => Date.parse("2026-11-20T15:00:00.000Z")), since = deletions.count();
    const [here, there] = [checksKey("planning-center", "1001"), checksKey("breeze", "1001")], flying = { started_at: "2026-11-20T14:59:59.000Z" };
    deletions.mark([], [there]);
    expect(deletions.has(flying, since)).toBe(true);
    expect([deletions.copiesWent(here, since), deletions.copiesWent(there, since), deletions.copiesWent(there, deletions.count())]).toEqual([false, true, false]);
  });
  it("deletes one church's checks and leaves another church's or system's, held, saved or being read (Codex review 18, #3)", () => {
    const now = Date.parse("2026-11-20T15:00:00.000Z"), times = { started_at: "2026-11-20T14:59:00.000Z", completed_at: "2026-11-20T14:59:20.000Z" };
    const pc = { ...times, organization: "1001" }, other = { ...times, organization: "2002" }, breeze = { ...times, system: "breeze", church: { id: "1001" } };
    // Another system's as a job holds it (harness-bridge.ts systemHarnessCapture).
    const held = { ...times, organization: "breeze:1001" };
    for (const [church, gone] of [[checksKey("planning-center", "1001"), [pc]], [checksKey("breeze", "1001"), [breeze, held]]] as const) {
      const deletions = deletedChecks(() => now), before = deletions.count();
      deletions.mark([pc, other, breeze, held], [church]);
      for (const c of [pc, other, breeze, held]) {
        const went = (gone as readonly unknown[]).includes(c);
        expect([deletions.has(c), deletions.has({ ...c, started_at: "2026-11-20T14:58:00.000Z" }), deletions.has({ ...c, started_at: "2026-11-20T15:00:10.000Z" }, before)], JSON.stringify(c)).toEqual([went, went, went]);
      }
    }
  });
  it("a check being read when the saved checks are deleted is deleted, wherever a clock corrected meanwhile puts it (Codex review 4, H1)", () => {
    // It began at 10:00:00; the clock is put back half a minute, the checks are deleted at 09:59:45, and it ends at 10:00:20.
    let now = Date.parse("2026-11-20T15:00:00.000Z");
    const deletions = deletedChecks(() => now), before = deletions.count(), flying = { started_at: "2026-11-20T15:00:00.000Z", completed_at: "2026-11-20T15:00:20.000Z" };
    now = Date.parse("2026-11-20T14:59:45.000Z");
    deletions.mark();
    now = Date.parse("2026-11-20T15:00:20.000Z");
    expect(deletions.has(flying, before)).toBe(true);
    expect(deletions.has({ ...flying })).toBe(true);
    // The next one, read since, is a new one.
    expect(deletions.has({ started_at: "2026-11-20T15:00:21.000Z", completed_at: "2026-11-20T15:00:40.000Z" }, deletions.count())).toBe(false);
  });
  it("once deleted, always deleted: a clock put back and then right again brings nothing back (Codex review 3, H1)", () => {
    const check = (began: string) => ({ started_at: began, completed_at: began.replace(":00.000Z", ":20.000Z") });
    const start = Date.parse("2026-11-20T15:00:00.000Z"), old = check("2026-11-20T14:59:00.000Z"), flying = check("2026-11-20T14:58:00.000Z");
    // Held at that moment, though nothing asks of it until the clock is right again; or found deleted once; or being read then.
    for (const asked of ["never", "once", "on its way"] as const) {
      let now = start;
      const deletions = deletedChecks(() => now), before = deletions.count();
      deletions.mark(asked === "never" ? [old] : []);
      if (asked === "once") expect(deletions.has({ ...old })).toBe(true);
      now = start - 5 * 60_000;
      // One read since, by the clock as it is then: a new one, asked of now or once the clock is right.
      const since = check("2026-11-20T14:54:30.000Z");
      expect(deletions.has(since, deletions.count())).toBe(false);
      now = start + 60_000;
      expect(deletions.has({ ...since })).toBe(false);
      if (asked === "on its way") expect(deletions.has(flying, before)).toBe(true);
      // Whatever object holds it, and however it is asked from then on.
      expect(deletions.has({ ...(asked === "on its way" ? flying : old) }), asked).toBe(true);
      // One asked for before it is never shown, whenever it says it began (App asks once more); one asked for since is a new one.
      expect(deletions.has(check("2026-11-20T15:00:30.000Z"), before), asked).toBe(true);
      expect(deletions.has(check("2026-11-20T15:00:40.000Z"), deletions.count()), asked).toBe(false);
    }
  });
  const shift = { weeks: 0, back: 0 };
  it("leaves out only what is the example itself, whatever is on screen: a real check beside or behind it is deleted", () => {
    const example = exampleCapture(shift), data = { ...harnessData(), mode: "fictional", capture: example } as HarnessData;
    const { deleted } = deletedAfter(example);
    expect(shareable(data, { ...here, deleted })).toBe(true);
    // The same ids and time, but read from a church: not the example's own, so never let off as it.
    const real = { ...example };
    expect(deleted(real)).toBe(true);
    expect(shareable({ ...data, capture: real }, { ...here, deleted })).toBe(false);
    expect(shareable(data, { ...here, deleted, checks: [real] })).toBe(false);
    // Another system's check held behind its example.
    const other = systemHarnessCapture({ ...exampleSystem("b1", shift) }, false);
    expect(deleted(other)).toBe(true);
  });
});

describe("the Settings line", () => {
  const settings = { clientId: "", organization: "", serviceTypeId: "", planId: "" };
  const page = (on: boolean, problem: string | null = null) => text(renderToStaticMarkup(React.createElement(ConnectionPage, {
    status: null, settings, onSettings: () => {}, onStatus: () => {}, sharing: { on, onChange: () => {}, problem },
  })));

  it("says what it does in plain words, with See how this works", () => {
    const shown = page(false);
    expect(shown).toContain("Other AI apps");
    expect(shown).toContain("Use Ozzie's last check in other AI apps");
    expect(shown).toContain("See how this works");
    expect(shown).toContain("Off unless you turn it on. Turning it off removes the copy.");
    expect(shown).not.toContain(SHARE_STOP_PROBLEM);
    for (const line of SHARE_HOW) expect(shown).toContain(line);
  });

  it("says plainly when the copy couldn't be removed", () => {
    expect(page(true, SHARE_STOP_PROBLEM)).toContain("Ozzie couldn't remove the shared copy. Try turning it off again.");
  });

  it("never uses the words people shouldn't have to know", () => {
    const copy = [SHARE_BODY, ...SHARE_HOW, SHARE_STOP_PROBLEM, SHARE_START_PROBLEM, page(true)].join(" ");
    expect(copy).not.toMatch(/\b(?:MCP|server|connector|skills?|sessions?|agents?|logs?|harness|Approve|Block|protocol|JSON)\b/iu);
  });

  it("is left out when the app doesn't offer it", () => {
    const shown = text(renderToStaticMarkup(React.createElement(ConnectionPage, { status: null, settings, onSettings: () => {}, onStatus: () => {} })));
    expect(shown).not.toContain("Other AI apps");
  });
});

// Keeping watch for a church on B1 Church or Breeze (system-watch.ts): the same Sunday schedule as Planning Center's, with
// its own state. Fictional captures only, a fixed clock and no native side: what a check compares, what it tells and
// when, and that nothing is compared or told about a church let go meanwhile.
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { SYSTEM_KEYS, SystemReadFailure, type KeyValueStore, type ProactiveContext, type ProactiveHooks, type SystemWatch } from "../src/proactive.js";
import { DEFAULT_PREFS, savePrefs, type ProactivePrefs } from "../src/check-compare.js";
import { createSystemProactive, systemCheck, systemDigest, systemProblem, systemReady } from "../src/system-watch.js";
import type { SystemConnection } from "../src/church-system.js";
import type { SystemCapture } from "../../../core/src/church-systems/types.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import type { Settings } from "../src/sunday-source.js";
import { B1_READS, b1Capture, breezeCapture, readsOf } from "../../../core/test/church-systems/fixtures.js";

const settings: Settings = { clientId: "", organization: "", serviceTypeId: "", planId: "" };
const rules: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const B1: SystemConnection = { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship", address: "cedarhollow", service_id: "PLA0000nov22",
  service_day: "2026-11-22", service_name: "Sunday Gathering", zone: "America/Chicago", result_seen: true };
const BREEZE: SystemConnection = { system: "breeze", church_id: "juniperstreet", church_name: "Juniper Street Church", address: "juniperstreet", service_id: "88120031",
  service_day: "2026-11-22", service_name: null, zone: null, result_seen: true };

/** `base` read at `iso`: when it started and finished and when each read ran, every list in another order each time. */
function readAt(iso: string, base: SystemCapture, flip: boolean): SystemCapture {
  const delta = Date.parse(iso) - Date.parse(base.completed_at);
  const shift = (t: string) => new Date(Date.parse(t) + delta).toISOString().replace(/\.000Z$/u, "Z");
  const order = <T>(list: readonly T[]) => flip ? [...list].reverse() : [...list];
  return { ...base, started_at: shift(base.started_at), completed_at: shift(base.completed_at), reads: order(base.reads.map(r => ({ ...r, checked_at: shift(r.checked_at) }))),
    positions: order(base.positions), assignments: order(base.assignments), team_members: order(base.team_members) };
}
function memoryStore(): KeyValueStore & { dump: () => string } {
  const data = new Map<string, string>();
  return { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, dump: () => [...data.entries()].map(([k, v]) => `${k}=${v}`).join("\n") };
}

function harness(start: string, connection: SystemConnection = B1, base: () => SystemCapture = b1Capture, phone?: () => boolean, store = memoryStore()) {
  let now = start;
  let flip = false;
  let shape: (c: SystemCapture) => SystemCapture = c => c;
  let watched: SystemConnection | null = connection;
  let before: (() => void) | null = null;
  const reads = vi.fn(async () => {
    before?.();
    flip = !flip;
    return shape(readAt(now, base(), flip));
  });
  const watch = (): SystemWatch | null => watched ? { connection: watched, read: reads } : null;
  const notify = vi.fn(async (options?: unknown) => { void options; });
  const found = vi.fn();
  const p = createSystemProactive({
    store, now: () => now, timeZone: () => "UTC", notify, found,
    check: (ctx, _s, _t, _source, onTask) => { onTask?.(`task-${reads.mock.calls.length + 1}`); return systemCheck(ctx, w => w.read()); },
    timers: { setInterval: () => 0, clearInterval: () => {} }, ...(phone ? { phone } : {}),
  });
  const context = (): ProactiveContext => ({ settings, rules, status: null, system: watch() });
  const onCapture = vi.fn();
  const onFailure = vi.fn();
  const hooks: ProactiveHooks<SystemCapture> = { context, onStatus: () => {}, onCapture, onFailure };
  return {
    p, reads, notify, found, store, onCapture, onFailure,
    set: (iso: string) => { now = iso; },
    change: (f: (c: SystemCapture) => SystemCapture) => { shape = f; },
    connect: (c: SystemConnection | null) => { watched = c; },
    /** Runs `f` while the next read is under way (a switch or a disconnect mid-check). */
    during: (f: () => void) => { before = () => { before = null; f(); }; },
    launch: async () => { p.start(hooks); await p.tick(); },
  };
}
const rowanDeclines = (c: SystemCapture): SystemCapture => ({ ...c, assignments: c.assignments.map(a => a.id === "ASN-rowan" ? { ...a, status: "declined" } : a) });
const names = Object.values(b1Capture().names);

describe("a church on B1 Church or Breeze, kept watch over on a schedule", () => {
  beforeEach(() => invoke.mockReset());

  it("on a phone (issue 76): back on screen it reads only once the interval has run out, and calls nothing missed", async () => {
    const h = harness("2026-11-20T15:00:04Z", B1, b1Capture, () => true);
    await h.launch();
    expect(h.reads).toHaveBeenCalledTimes(1);
    h.set("2026-11-20T15:20:04Z");
    await h.p.tick();
    expect(h.reads).toHaveBeenCalledTimes(1);
    h.set("2026-11-20T19:00:04Z");
    await h.p.tick();
    expect(h.reads).toHaveBeenCalledTimes(2);
    expect(h.p.view().schedule.last_run).toMatchObject({ trigger: "launch", outcome: "ok" });
    expect(h.p.view().history.map(e => e.kind)).not.toContain("missed");
  });

  it("the app's own controllers both ask phone.ts whether this is a phone", async () => {
    const { readFileSync } = await import("node:fs");
    const source = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    const pc = source("proactive.ts"), system = source("system-watch.ts");
    expect(pc.slice(pc.indexOf("export function desktopProactive("))).toContain("phone: onPhone,");
    expect(system.slice(system.indexOf("export function desktopSystemProactive("))).toContain("phone: onPhone,");
    for (const s of [pc, system]) expect(s).toContain('import { onPhone } from "./phone.js";');
  });

  it("checks at launch and on its interval, finds nothing new when only when things were read differs, and tells a decline once, with no name", async () => {
    const h = harness("2026-11-20T15:00:04Z");
    await h.launch();
    expect(h.reads).toHaveBeenCalledTimes(1);
    expect(h.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
    expect(h.p.view().schedule.next_run_at).toBe("2026-11-20T16:00:04.000Z");
    // An hour later: the same facts, read at other times and listed in another order. Nothing new: nothing listed, no notice.
    h.set("2026-11-20T16:00:04Z");
    await h.p.tick();
    expect(h.reads).toHaveBeenCalledTimes(2);
    expect(h.found).toHaveBeenLastCalledWith("task-2", "nothing-new");
    expect(h.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
    expect(h.notify).not.toHaveBeenCalled();
    // Rowan, who had said yes to Vocals, now says no: one change by person id, and one notice whose words are native's.
    h.change(rowanDeclines);
    h.set("2026-11-20T17:00:04Z");
    await h.p.tick();
    expect(h.found).toHaveBeenLastCalledWith("task-3", "changes");
    const entry = h.p.view().history[0]!;
    expect(entry).toMatchObject({ kind: "changes", plan_id: "PLA0000nov22", notice: "sent" });
    expect(entry.changes!.map(c => [c.kind, c.person_id ?? null])).toContainEqual(["confirmed-declined", "PER-rowan"]);
    expect(h.notify).toHaveBeenCalledTimes(1);
    // The page passes native only closed words: whether it stays on this Mac, and the day. Never a name or a role.
    const options = h.notify.mock.calls[0]![0] as Record<string, unknown> | undefined;
    expect(Object.keys(options ?? {}).every(k => k === "localOnly" || k === "day")).toBe(true);
    expect(options?.day).toBe("sunday");
    // Nothing this Mac keeps for the schedule holds a name: changes and records carry person ids only.
    for (const name of [...names, "Cedar Hollow Fellowship"]) expect(h.store.dump()).not.toContain(name);
    // The same decline read again isn't told twice.
    h.set("2026-11-20T18:00:04Z");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.found).toHaveBeenLastCalledWith("task-4", "nothing-new");
  });

  it("finds nothing new for B1 Church, whose forms list is always cut short by design (live, round 3)", async () => {
    const h = harness("2026-11-20T15:00:04Z", B1, () => b1Capture({ reads: readsOf(B1_READS, { "b1.forms": "truncated" }) }));
    await h.launch();
    h.set("2026-11-20T16:00:04Z");
    await h.p.tick();
    expect(h.found).toHaveBeenLastCalledWith("task-2", "nothing-new");
    // A read that truly didn't finish still keeps it from counting as nothing new.
    h.change(c => ({ ...c, reads: c.reads.map(r => r.read === "b1.events" ? { ...r, outcome: "timeout" as const } : r) }));
    h.set("2026-11-20T17:00:04Z");
    await h.p.tick();
    expect(h.found).not.toHaveBeenLastCalledWith("task-3", "nothing-new");
  });

  it("keeps its state apart from Planning Center's on this Mac", async () => {
    const h = harness("2026-11-20T15:00:04Z");
    await h.launch();
    const keys = h.store.dump().split("\n").map(l => l.slice(0, l.indexOf("=")));
    expect(keys.filter(k => k !== "ozzie.proactive.prefs.v1").every(k => k.startsWith("ozzie.proactive.system."))).toBe(true);
  });

  it("holds a notice for quiet hours, and drops it when the church is let go", async () => {
    const h = harness("2026-11-20T21:30:04Z");
    await h.launch();
    h.change(rowanDeclines);
    h.set("2026-11-20T22:30:04Z");
    await h.p.tick();
    expect(h.p.view().history[0]).toMatchObject({ kind: "changes", notice: "held" });
    expect(h.notify).not.toHaveBeenCalled();
    // The person disconnects (or switches) before quiet hours end: nothing about that church is told afterwards.
    h.connect(null);
    h.p.letGo();
    expect(h.p.view().schedule.held).toBeNull();
    // What changed was that church's: Keeping watch starts afresh for the next one.
    expect(h.p.view().history).toEqual([]);
    expect(h.p.view().schedule.failures).toBe(0);
    h.set("2026-11-21T07:30:00Z");
    await h.p.tick();
    expect(h.notify).not.toHaveBeenCalled();
    // And no check runs without a connection.
    expect(h.reads).toHaveBeenCalledTimes(2);
  });

  it("sends a held notice after quiet hours while the same church is still watched", async () => {
    const h = harness("2026-11-20T21:30:04Z");
    await h.launch();
    h.change(rowanDeclines);
    h.set("2026-11-20T22:30:04Z");
    await h.p.tick();
    h.set("2026-11-21T07:00:30Z");
    await h.p.tick();
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.p.view().history.find(e => e.kind === "changes")!.notice).toBe("sent-later");
  });

  /** Greeter at 9:00 and another role at 11:00 in B1 Church, as `needed` of each, and who said yes to Greeter. */
  const twoRoles = (needed: readonly [number, number], second: string, on: readonly string[] = [], at = "2026-11-22T11:00:00-06:00"): SystemCapture => {
    const base = b1Capture(), nine = { starts_at: "2026-11-22T09:00:00-06:00", ends_at: "2026-11-22T10:00:00-06:00" };
    return { ...base, service: { ...base.service!, starts_at: nine.starts_at, ends_at: "2026-11-22T12:00:00-06:00", times: 2 },
      positions: [{ id: "POS-a", team_id: "GRP-hosp", needed: needed[0], time: nine }, { id: "POS-b", team_id: "GRP-hosp", needed: needed[1], time: { starts_at: at, ends_at: "2026-11-22T12:00:00-06:00" } }],
      labels: { ...base.labels, "position:POS-a": "Greeter", "position:POS-b": second }, assignments: on.map(id => ({ id, position_id: "POS-a", person_id: "PER-rowan", status: "accepted", asked: true })) } as SystemCapture;
  };
  /** Opened at `start` with what 0.18.1 kept of `was` the evening before. */
  const updated = (start: string, was: SystemCapture, now: SystemCapture, prefs: Partial<ProactivePrefs> = {}) => {
    const store = memoryStore(), kept = systemDigest(was, { settings, rules, status: null, system: { connection: B1, read: async () => was } }, was.completed_at)!.record;
    store.set(SYSTEM_KEYS.memory, JSON.stringify({ version: 1, sundays: { [`${kept.organization}:${kept.plan_id}`]: { latest: kept, known: kept } }, found: {}, prints: {}, round: [] }));
    savePrefs(store, { ...DEFAULT_PREFS, ...prefs });
    return harness(start, B1, () => now, undefined, store);
  };
  it("someone taken off the first service since 0.18.1's last check is told before it starts, quiet hours or not (Codex review 21, #3)", async () => {
    // 8:30 at the church, quiet until 9:00: Greeter needed two and had one; now it needs one and has no one.
    const h = updated("2026-11-22T14:30:00Z", twoRoles([2, 1], "Usher", ["ASN-greeter"]), twoRoles([1, 1], "Usher"), { quietStart: "22:00", quietEnd: "15:00", urgentDuringQuiet: true, urgentWithinHours: 1 });
    await h.launch();
    expect(h.p.view().history[0]).toMatchObject({ kind: "changes", notice: "sent", changes: [{ id: "confirmed-removed:ASN-greeter", urgency: "urgent", service_starts_at: "2026-11-22T09:00:00-06:00" }] });
    expect(h.notify).toHaveBeenCalledTimes(1);
  });
  it("the first check after 0.18.1 says nothing of two roles of one name that didn't change (Codex review 21, #4)", async () => {
    for (const at of ["2026-11-22T11:00:00-06:00", "2026-11-22T09:00:00-06:00"]) {
      const same = twoRoles([1, 1], "Greeter", [], at), h = updated("2026-11-20T18:00:00Z", same, same);
      await h.launch();
      expect(h.notify).not.toHaveBeenCalled();
      expect(h.p.view().history.flatMap(e => e.changes ?? [])).toEqual([]);
    }
  });

  it("compares and tells nothing about a check that ends after a switch or a disconnect", async () => {
    for (const next of [null, { ...B1, church_id: "CHU0000other" }, { ...B1, service_id: "PLA0000nov29" }]) {
      const h = harness("2026-11-20T15:00:04Z");
      await h.launch();
      h.change(rowanDeclines);
      h.set("2026-11-20T16:00:04Z");
      h.during(() => h.connect(next));
      await h.p.tick();
      expect(h.reads).toHaveBeenCalledTimes(2);
      expect(h.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
      expect(h.notify).not.toHaveBeenCalled();
      expect(h.found).not.toHaveBeenCalledWith("task-2", expect.anything());
    }
  });

  it("tells nothing while B1 Church's time zone waits to be confirmed", async () => {
    const h = harness("2026-11-20T15:00:04Z", { ...B1, zone: null }, () => b1Capture({ church: { id: "CHU0000cedar", time_zone: null } }));
    // Not on its own: the church's zone isn't confirmed.
    expect(systemReady({ connection: { ...B1, zone: null }, read: h.reads })).toBe(false);
    // Asked (Check now), the check reads, but nothing of it is compared or told.
    h.p.start({ context: () => ({ settings, rules, status: null, system: { connection: { ...B1, zone: null }, read: h.reads } }), onStatus: () => {}, onCapture: h.onCapture });
    await h.p.checkNow();
    expect(h.onCapture).toHaveBeenCalledTimes(1);
    expect(h.p.view().history).toEqual([]);
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("Breeze: the same, by Breeze's own ids", async () => {
    const accepted = () => breezeCapture({ assignments: [
      { id: "71001", position_id: "9627", person_id: "157801", status: "accepted", asked: null },
      { id: "71002", position_id: "9628", person_id: "157802", status: "accepted", asked: null }] });
    const h = harness("2026-11-20T15:00:04Z", BREEZE, accepted);
    await h.launch();
    h.set("2026-11-20T16:00:04Z");
    await h.p.tick();
    expect(h.found).toHaveBeenLastCalledWith("task-2", "nothing-new");
    h.change(c => ({ ...c, assignments: c.assignments.map(a => a.id === "71002" ? { ...a, status: "declined" } : a) }));
    h.set("2026-11-20T17:00:04Z");
    await h.p.tick();
    expect(h.p.view().history[0]!.changes!.map(c => [c.kind, c.person_id ?? null])).toContainEqual(["confirmed-declined", "157802"]);
    expect(h.notify).toHaveBeenCalledTimes(1);
  });

  it("only checks on its own with a service, a first result and, for B1 Church, a confirmed zone; a failed check says why in plain words", async () => {
    const watch = (c: Partial<SystemConnection>): SystemWatch => ({ connection: { ...B1, ...c }, read: async () => b1Capture() });
    expect(systemReady(watch({}))).toBe(true);
    expect(systemReady(watch({ service_id: null }))).toBe(false);
    expect(systemReady(watch({ result_seen: false }))).toBe(false);
    expect(systemReady(watch({ zone: null }))).toBe(false);
    expect(systemReady({ connection: BREEZE, read: async () => breezeCapture() })).toBe(true);
    expect(systemReady(null)).toBe(false);
    await expect(systemCheck({ settings, rules, status: null, system: watch({ service_id: null }) }, w => w.read())).rejects.toBeInstanceOf(SystemReadFailure);
    expect(systemProblem(new SystemReadFailure("b1", "key-refused"))).toMatch(/B1 Church no longer accepts the key Ozzie has/u);
    expect(systemProblem("anything")).toBe("The check couldn't finish just now.");
    // A failure on its own is handed to the page, so it can say why.
    const h = harness("2026-11-20T15:00:04Z");
    h.change(() => { throw new SystemReadFailure("b1", "key-refused"); });
    await h.launch();
    expect(h.onFailure).toHaveBeenCalledTimes(1);
    expect(h.p.view().history[0]).toMatchObject({ kind: "failed" });
    expect(h.p.view().history[0]!.problem).toMatch(/B1 Church no longer accepts the key/u);
  });

  it("charges nothing of a failed check of a church let go of meanwhile to the church watched now", async () => {
    const h = harness("2026-11-20T15:00:04Z");
    await h.launch();
    h.set("2026-11-20T16:00:04Z");
    h.change(() => { throw new SystemReadFailure("b1", "key-refused", "CHU0000cedar"); });
    h.during(() => h.connect({ ...B1, church_id: "CHU0000other" }));
    await h.p.tick();
    expect(h.p.view().schedule.failures).toBe(0);
    expect(h.p.view().history.map(e => e.kind)).toEqual(["first-check"]);
    expect(h.onFailure).not.toHaveBeenCalled();
  });

  it("compares only a check of the church and service watched", () => {
    const ctx = (c: SystemConnection | null): ProactiveContext => ({ settings, rules, status: null, system: c ? { connection: c, read: async () => b1Capture() } : null });
    const at = "2026-11-20T15:10:00Z";
    expect(systemDigest(b1Capture(), ctx(B1), at)).toMatchObject({ owner: "b1:CHU0000cedar", plan_id: "PLA0000nov22", ops: null, complete: true });
    expect(systemDigest(b1Capture(), ctx(null), at)).toBeNull();
    expect(systemDigest(b1Capture(), ctx({ ...B1, church_id: "CHU0000other" }), at)).toBeNull();
    expect(systemDigest(b1Capture(), ctx(BREEZE), at)).toBeNull();
    expect(systemDigest(b1Capture({ reads: b1Capture().reads.map(r => r.read === "b1.blockouts" ? { ...r, outcome: "timeout" } : r) }), ctx(B1), at)?.complete).toBe(false);
  });
});

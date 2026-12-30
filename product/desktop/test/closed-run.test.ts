// A check while Ozzie is closed (docs/planning/mobile-checks-while-closed.md, slice 3): the engine's closedDue, closedPlan
// and closedRun entries (engine/closed-run.ts) answer every fixed case (engine/closed-cases.ts) byte for byte as the
// page's own code does, in a bare script context with the clock taken away, in other zones, and in JavaScriptCore; and a
// run keeps exactly what the page's Keeping watch (proactive.ts) would have kept of the same checks. Fictional data only.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { build, type Rollup } from "vite";
import { describe, expect, it, vi } from "vitest";
import { captureAt, closedCases, decline, otherAt } from "../engine/closed-cases.js";
import { dueNow, NATIVE_KEYS, planOf, runOf, type ClosedPlanInput, type ClosedRunInput } from "../engine/closed-run.js";
import { ENGINE_VERSION } from "../engine/findings.js";
import { CHECKED, nov22Capture } from "../../../core/src/fictional-sunday.js";
import { createProactive, type KeyValueStore, type ProactiveDeps, type ProactiveHooks } from "../src/proactive.js";
import { sundayProblem } from "../src/sunday-source.js";
import { PC_KEYS, WAITING_KEY } from "../src/check-compare.js";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const CONFIG = new URL("../engine/vite.engine.config.ts", import.meta.url).pathname;
const CASES = new URL("../engine/closed-cases.json", import.meta.url);
const JSC_CHECK = new URL("../engine/jsc-check.swift", import.meta.url).pathname;
/** When the cases' notice was held for quiet hours (closed-cases.ts QUIET). */
const QUIET_AT = "2026-11-21T04:00:00.000Z";
interface CasesFile { about: string; version: number; cases: { name: string; entry: string; input: string; output: string }[] }
const ABOUT = "Each case a check while Ozzie is closed must answer as the page's own code does, through the engine entry it names, and that answer (product/desktop/engine/closed-cases.ts; written by test/closed-run.test.ts with OZZIE_WRITE_ENGINE_CASES=1). Fictional data only.";

const built = await build({ configFile: CONFIG, logLevel: "silent", build: { write: false, emptyOutDir: false } });
const script = ((Array.isArray(built) ? built[0]! : built as Rollup.RollupOutput).output[0] as Rollup.OutputChunk).code;
const answerOf = (entry: string, input: ClosedPlanInput | ClosedRunInput) => JSON.stringify(entry === "closedDue" ? dueNow(input.values, input.now, input.church)
  : entry === "closedPlan" ? planOf(input) : runOf(input as ClosedRunInput));
const page: CasesFile = { about: ABOUT, version: ENGINE_VERSION, cases: closedCases().map(({ name, entry, input }) =>
  ({ name, entry, input: JSON.stringify(input), output: answerOf(entry, input) })) };
const file: CasesFile = process.env.OZZIE_WRITE_ENGINE_CASES === "1" || !existsSync(CASES)
  ? (writeFileSync(CASES, JSON.stringify(page) + "\n"), page)
  : JSON.parse(readFileSync(CASES, "utf8")) as CasesFile;
const answers = (name: string) => JSON.parse(page.cases.find(c => c.name === name)!.output) as Record<string, unknown>;

function bundlePath(): string {
  const dir = join(tmpdir(), "ozzie-engine-test");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `ozzie-engine-${createHash("sha256").update(script).digest("hex").slice(0, 16)}.js`);
  if (!existsSync(path)) writeFileSync(path, script);
  return path;
}

describe("a check while Ozzie is closed, in the engine", () => {
  it("closed-cases.json holds every case and the page's own answer to it", () => {
    expect(file.version).toBe(ENGINE_VERSION);
    expect(JSON.stringify(file)).toBe(JSON.stringify(page));
    // Each run is its own: no two come to the same answer.
    const runs = page.cases.filter(c => c.entry === "closedRun");
    expect(new Set(runs.map(c => c.output)).size).toBe(runs.length);
  });

  it("a plan of two days is still read on its second when the newest check of it couldn't read its service times (Codex review, 6)", () => {
    const given = closedCases().find(c => c.name === "plans: the one in Settings and another service, forms off for it")!.input as ClosedPlanInput;
    const day = { planId: "92902197", serviceTypeId: "1500", sort_date: "2026-11-22T09:30:00Z", times: ["2026-11-22T14:30:00Z", "2026-11-23T23:00:00Z"], zone: "America/New_York", service: null };
    const check = nov22Capture();
    for (const r of check.reads.filter(x => x.collection === "plan_times")) { r.outcome = "timeout"; delete r.body; }
    const plans = (at: string) => planOf({ ...given, now: at, values: { ...given.values, "ozzie.watched-day.v1": JSON.stringify(day) }, latest: { 92902197: check } }).plans[0];
    expect(plans("2026-11-23T15:00:00Z")).toEqual(expect.not.objectContaining({ after: expect.anything() as unknown }));
    expect(plans("2026-11-24T15:00:00Z")).toMatchObject({ after: "2026-11-23" });
  });

  it("answers what the page would: due or not, which plans, and what a run keeps and tells", () => {
    expect(page.cases.filter(c => c.entry === "closedDue").map(c => c.output)).toEqual(["true", "false", "false", "false"]);
    expect(answers("plans: the one in Settings and another service, forms off for it")).toEqual({ ready: true, organization: "1001", plans: [
      { serviceTypeId: "1500", planId: "92902197", main: true, kidsTeamIds: [], formIds: ["77"] },
      { serviceTypeId: "1600", planId: "93000001", main: false, kidsTeamIds: [] },
    ] });
    expect((answers("plans: the other service's day has passed, its next plan asked for").plans as object[])[1]).toMatchObject({ planId: "93000001", after: "2026-11-22" });
    expect((answers("plans: the next plan read, and read instead").plans as object[])[1]).toMatchObject({ planId: "93000002", after: "2026-11-22" });
    expect((answers("plans: none planned yet, the plan stays").plans as object[])[1]).toMatchObject({ planId: "93000001" });

    const first = answers("a first check: the baseline, nothing told") as { writes: Record<string, string>; notices: unknown[]; outcome: string };
    expect(first.notices).toEqual([]);
    expect(JSON.parse(first.writes[PC_KEYS.history]!).entries).toEqual([expect.objectContaining({ kind: "first-check", trigger: "closed", notice: "none" })]);
    expect(JSON.parse(first.writes[PC_KEYS.schedule]!)).toMatchObject({ running: null, failures: 0, last_run: { trigger: "closed", outcome: "ok" } });
    expect(JSON.parse(first.writes["ozzie.ledger.checks.v1"]!)[0]).toEqual(["0b5d7a52-6a3f-4c49-9a43-2f1e3c4d5e6f", "while-closed"]);

    const asked = answers("changes an hour later: a notice asked for") as { writes: Record<string, string>; notices: unknown[] };
    expect(asked.notices).toEqual([{ day: "sunday" }]);
    const sent = answers("changes an hour later: the notice sent") as { writes: Record<string, string>; notices: unknown[] };
    expect(sent.notices).toEqual([]);
    expect(JSON.parse(sent.writes[PC_KEYS.history]!).entries[0]).toMatchObject({ kind: "changes", trigger: "closed", notice: "sent" });
    // Keep services covered isn't running: its changes wait for the page, already told.
    expect(JSON.parse(sent.writes[WAITING_KEY]!).entries).toEqual([expect.objectContaining({ plan_id: "92902197", told: true })]);
    const unavailable = answers("changes an hour later: the phone couldn't show it") as { writes: Record<string, string> };
    expect(JSON.parse(unavailable.writes[PC_KEYS.history]!).entries[0]).toMatchObject({ notice: "unavailable" });
    expect(JSON.parse(unavailable.writes[WAITING_KEY]!).entries[0]).toMatchObject({ told: false });

    const held = answers("changes in quiet hours: held") as { writes: Record<string, string>; notices: unknown[] };
    expect(held.notices).toEqual([]);
    expect(JSON.parse(held.writes[PC_KEYS.schedule]!).held).toMatchObject({ urgent: true });

    // One notice a run (2.7), for a held one released and this run's own alike; at most one when quiet hours end. One that
    // brings the held notice names it (when it was held), so native code shows it once whoever releases it (review 3, M).
    const released = answers("quiet hours over, nothing due: the held notice released, nothing read") as { writes: Record<string, string>; notices: unknown[]; outcome: string };
    expect(released).toMatchObject({ notices: [{ day: "sunday", held: QUIET_AT }], outcome: "released" });
    const releasedSent = answers("quiet hours over, nothing due: the held notice sent") as { writes: Record<string, string>; notices: unknown[] };
    expect(releasedSent.notices).toEqual([]);
    expect(JSON.parse(releasedSent.writes[PC_KEYS.schedule]!)).toMatchObject({ held: null, last_run: { trigger: "closed", started_at: "2026-11-21T04:00:00.000Z" } });
    expect(JSON.parse(releasedSent.writes[PC_KEYS.history]!).entries[0]).toMatchObject({ kind: "changes", notice: "sent-later" });
    expect(releasedSent.writes[PC_KEYS.memory]).toBeUndefined();
    expect(answers("quiet hours still on, nothing due: the held notice waits")).toEqual({ writes: {}, notices: [], outcome: "not-due" });
    // Never one held about a church no longer in use (Codex review 18, #1).
    const elsewhere = answers("quiet hours over, another church in use: the first one's held notice is never told") as { writes: Record<string, string>; notices: unknown[] };
    expect(elsewhere.notices).toEqual([]);
    expect((JSON.parse(elsewhere.writes[PC_KEYS.history]!).entries as { church: string; kind: string; notice?: string }[]).map(e => [e.church, e.kind, e.notice]))
      .toEqual([["2002", "failed", undefined], ["1001", "changes", "none"], ["1001", "first-check", "none"]]);
    expect(JSON.parse(elsewhere.writes[PC_KEYS.schedule]!)).toMatchObject({ church: "2002", held: null, failures: 1 });
    const both = answers("quiet hours over, a held notice and new changes: one notice") as { notices: unknown[] };
    // One that also brings the run's own changes says so (`own`): it is shown even when the held one was (review 4).
    expect(both.notices).toEqual([{ day: "sunday", held: QUIET_AT, own: true }]);
    const heldOnly = answers("quiet hours over, a held notice and nothing new: only the held one") as { notices: unknown[]; outcome: string };
    expect(heldOnly).toMatchObject({ notices: [{ day: "sunday", held: QUIET_AT }], outcome: "ok" });
    expect(heldOnly.notices[0]).not.toHaveProperty("own");
    expect(released.notices[0]).not.toHaveProperty("own");
    const bothSent = answers("quiet hours over, a held notice and new changes: the one notice sent") as { writes: Record<string, string> };
    expect((JSON.parse(bothSent.writes[PC_KEYS.history]!).entries as { kind: string; notice?: string }[]).filter(e => e.kind === "changes").map(e => e.notice))
      .toEqual(["sent", "sent-later"]);
    const twoFirst = answers("two services: a first check of each") as { writes: Record<string, string> };
    expect((JSON.parse(twoFirst.writes[PC_KEYS.history]!).entries as { kind: string; plan_id: string }[]).map(e => [e.kind, e.plan_id]))
      .toEqual([["first-check", "93000001"], ["first-check", "92902197"]]);
    const twoWorse = answers("two services worse: one notice") as { notices: unknown[] };
    expect(twoWorse.notices).toEqual([{ day: "sunday" }]);
    // What became of the one notice is each entry's, whichever service it is about.
    const twoUnseen = answers("two services worse: the one notice not shown") as { writes: Record<string, string> };
    expect((JSON.parse(twoUnseen.writes[PC_KEYS.history]!).entries as { kind: string; plan_id: string; notice?: string }[]).filter(e => e.kind === "changes")
      .map(e => [e.plan_id, e.notice])).toEqual([["93000001", "unavailable"], ["92902197", "unavailable"]]);
    for (const name of ["a read cut short by the run's time: interrupted, never compared", "the run's time ran out before a read: interrupted"]) {
      const r = answers(name) as { writes: Record<string, string>; notices: unknown[]; outcome: string };
      expect(r.outcome, name).toBe("interrupted");
      expect(r.notices, name).toEqual([]);
      expect(r.writes[PC_KEYS.memory], name).toBeUndefined();
      // The next check stays when it was: the next wake checks again.
      expect(JSON.parse(r.writes[PC_KEYS.schedule]!), name).toMatchObject({ failures: 0, next_run_at: "2026-11-20T16:00:00.000Z", running: null,
        last_run: { trigger: "closed", outcome: "interrupted" } });
      expect(JSON.parse(r.writes[PC_KEYS.history]!).entries[0], name).toMatchObject({ kind: "interrupted", trigger: "closed" });
    }
    // Nothing could start (an iPhone with no time for a sign-in renewal, wake after wake): recorded once in a row, never a
    // failure, the next check when it was (review 2, M-a).
    const none = answers("nothing could start (no time for a sign-in renewal): interrupted, recorded") as { writes: Record<string, string>; outcome: string };
    expect(none.outcome).toBe("interrupted");
    expect(JSON.parse(none.writes[PC_KEYS.history]!).entries[0]).toMatchObject({ kind: "interrupted", trigger: "closed" });
    const noneAgain = answers("nothing could start again: not recorded again") as { writes: Record<string, string>; outcome: string };
    expect(noneAgain.outcome).toBe("interrupted");
    expect(noneAgain.writes[PC_KEYS.history]).toBeUndefined();
    expect(JSON.parse(noneAgain.writes[PC_KEYS.schedule] ?? JSON.stringify(JSON.parse(none.writes[PC_KEYS.schedule]!)))).toMatchObject({ failures: 0,
      next_run_at: "2026-11-20T16:00:00.000Z", running: null });
    const refused = answers("Planning Center refused the read: a failure") as { writes: Record<string, string> };
    expect(JSON.parse(refused.writes[PC_KEYS.schedule]!)).toMatchObject({ failures: 1, next_trigger: "retry" });
    expect(JSON.parse(refused.writes[PC_KEYS.history]!).entries[0]).toMatchObject({ kind: "failed", trigger: "closed" });
    // An iPhone's own words for a failure, as the page words it there (owner decision 2026-12-09, item 2; review round 2, L3).
    const notRenewed = answers("the sign-in couldn't be renewed on an iPhone: a failure in the iPhone's words") as { writes: Record<string, string> };
    expect(JSON.parse(notRenewed.writes[PC_KEYS.schedule]!)).toMatchObject({ failures: 1, last_run: { outcome: "failed",
      problem: "Ozzie's sign-in to Planning Center needed renewing, and this iPhone didn't let Ozzie use it, so nothing was read. Check again in a moment. If it keeps happening, restart your iPhone, then check again." } });
    expect(JSON.parse(notRenewed.writes[PC_KEYS.history]!).entries[0]).toMatchObject({ kind: "failed", trigger: "closed",
      problem: "Ozzie's sign-in to Planning Center needed renewing, and this iPhone didn't let Ozzie use it, so nothing was read. Check again in a moment. If it keeps happening, restart your iPhone, then check again." });
    const offline = answers("no connection at all: recorded once, not a failure in a row") as { writes: Record<string, string> };
    expect(JSON.parse(offline.writes[PC_KEYS.schedule]!)).toMatchObject({ failures: 0, last_run: { outcome: "failed" } });
    const other = answers("another service couldn't be read: its own failure") as { writes: Record<string, string> };
    expect(JSON.parse(other.writes[PC_KEYS.schedule]!)).toMatchObject({ failures: 0 });
    expect(JSON.parse(other.writes[PC_KEYS.history]!).entries[0]).toMatchObject({ kind: "failed", plan_id: "93000001" });
    // Only native keys are ever written, exactly the list watch.json gives native runs.
    const list = JSON.parse(readFileSync(new URL("../../../core/test/watch-keys.json", import.meta.url), "utf8")) as { exact: Record<string, string> };
    expect([...NATIVE_KEYS].sort()).toEqual(Object.entries(list.exact).filter(([, o]) => o === "native").map(([k]) => k).sort());
    for (const c of page.cases.filter(c => c.entry === "closedRun")) for (const key of Object.keys((JSON.parse(c.output) as { writes: object }).writes)) expect(NATIVE_KEYS.has(key), key).toBe(true);
    // Nothing a run writes holds a name.
    for (const c of page.cases) for (const name of Object.values(nov22Capture().names)) expect(c.output, c.name).not.toContain(name);
  });

  it("keeps what the page's own Keeping watch keeps of the same two checks: the memory byte for byte, What changed but for how it started", async () => {
    const store = new Map<string, string>([["ozzie.settings.v1", JSON.stringify({ clientId: "", organization: "1001", serviceTypeId: "1500", planId: "92902197" })]]);
    const kv: KeyValueStore = { get: k => store.get(k) ?? null, set: (k, v) => { store.set(k, v); } };
    let now = CHECKED;
    const deps: ProactiveDeps = { store: kv, now: () => now, timeZone: () => "America/Chicago", check: async () => captureAt(now, now === CHECKED ? undefined : decline), notify: vi.fn(async () => {}),
      problem: sundayProblem, timers: { setInterval: () => 0, clearInterval: () => {} } };
    const hooks: ProactiveHooks = { context: () => ({ settings: JSON.parse(store.get("ozzie.settings.v1")!), rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 },
      status: { state: "connected", organization: "1001", checked_at_ms: null, source: "", problem: null } }), onStatus: () => {}, onCapture: () => {} };
    const p = createProactive(deps);
    p.start(hooks);
    await p.checkNow("automatic").catch(() => undefined);
    now = "2026-11-20T16:00:00Z";
    await p.checkNow("automatic").catch(() => undefined);
    const pageMemory = store.get(PC_KEYS.memory);
    const pageChanges = (JSON.parse(store.get(PC_KEYS.history)!) as { entries: { kind: string; changes?: unknown }[] }).entries.filter(e => e.kind !== "first-check");

    const values = { "ozzie.settings.v1": store.get("ozzie.settings.v1")! };
    const one = runOf({ device: "iphone", values, now: CHECKED, timeZone: "America/Chicago", church: "1001", startedAt: CHECKED,
      reads: [{ serviceTypeId: "1500", planId: "92902197", main: true, capture: captureAt(CHECKED) }] });
    const two = runOf({ device: "iphone", values: { ...values, ...one.writes }, now, timeZone: "America/Chicago", church: "1001", startedAt: now,
      reads: [{ serviceTypeId: "1500", planId: "92902197", main: true, capture: captureAt(now, decline) }], delivered: ["sent"] });
    expect(two.writes[PC_KEYS.memory]).toBe(pageMemory);
    const runChanges = (JSON.parse(two.writes[PC_KEYS.history]!) as { entries: { kind: string; changes?: unknown }[] }).entries.filter(e => e.kind !== "first-check");
    expect(runChanges.map(e => e.changes)).toEqual(pageChanges.map(e => e.changes));
  });

  it("keeps and tells what the page's own Keeping watch does of two services checked twice: the memory byte for byte, each entry's changes and notice, one notice", async () => {
    const ALSO = JSON.stringify({ organization: "1001", services: [{ serviceTypeId: "1600", planId: "93000001", name: "Youth Night", sort_date: "2026-11-22T18:00:00Z", times: [], zone: null, past: [] }] });
    const settings = { clientId: "", organization: "1001", serviceTypeId: "1500", planId: "92902197" };
    const store = new Map<string, string>([["ozzie.settings.v1", JSON.stringify(settings)], ["ozzie.also-watched.v1", ALSO]]);
    const kv: KeyValueStore = { get: k => store.get(k) ?? null, set: (k, v) => { store.set(k, v); } };
    let now = CHECKED;
    const read = (planId: string) => planId === "93000001" ? otherAt(now, now === CHECKED ? undefined : decline) : captureAt(now, now === CHECKED ? undefined : decline);
    const notify = vi.fn(async () => {});
    const deps: ProactiveDeps = { store: kv, now: () => now, timeZone: () => "America/Chicago", check: async ctx => read(ctx.settings.planId), notify,
      problem: sundayProblem, timers: { setInterval: () => 0, clearInterval: () => {} } };
    const hooks: ProactiveHooks = { context: () => ({ settings, also: [{ serviceTypeId: "1600", planId: "93000001" }], rules: { sundayLeads: [], checkInAfterSundaysInARow: 3 },
      status: { state: "connected", organization: "1001", checked_at_ms: null, source: "", problem: null } }), onStatus: () => {}, onCapture: () => {} };
    const p = createProactive(deps);
    p.start(hooks);
    await p.tick();
    now = "2026-11-20T16:00:00.000Z";
    await p.tick();
    p.stop();
    type Entry = { kind: string; plan_id: string; changes?: unknown; notice?: string };
    const told = (history: string) => (JSON.parse(history) as { entries: Entry[] }).entries.filter(e => e.kind !== "first-check").map(e => [e.plan_id, e.changes, e.notice]);
    expect(notify).toHaveBeenCalledTimes(1);

    const both = (at: string, change?: typeof decline) => [{ serviceTypeId: "1500", planId: "92902197", main: true, capture: captureAt(at, change) },
      { serviceTypeId: "1600", planId: "93000001", main: false, capture: otherAt(at, change) }];
    const values = { "ozzie.settings.v1": store.get("ozzie.settings.v1")!, "ozzie.also-watched.v1": ALSO };
    const one = runOf({ device: "iphone", values, now: CHECKED, timeZone: "America/Chicago", church: "1001", startedAt: CHECKED, reads: both(CHECKED) });
    const round: ClosedRunInput = { device: "iphone", values: { ...values, ...one.writes }, now, timeZone: "America/Chicago", church: "1001", startedAt: now,
      reads: both(now, decline) };
    // One notice asked for, as the page sent one; then what became of it.
    expect(runOf(round).notices).toHaveLength(1);
    const two = runOf({ ...round, delivered: ["sent"] });
    expect(two.writes[PC_KEYS.memory]).toBe(store.get(PC_KEYS.memory));
    expect(told(two.writes[PC_KEYS.history]!)).toEqual(told(store.get(PC_KEYS.history)!));
    expect(told(two.writes[PC_KEYS.history]!).map(e => e[0])).toEqual(["93000001", "92902197"]);
  });

  it("the bundle answers every case byte for byte with only ECMAScript's globals, the clock taken away, in any zone", () => {
    const context = createContext({});
    runInContext(`(() => { const Real = Date, now = () => { throw new Error("the engine read the clock"); };
      globalThis.Date = new Proxy(Real, { construct: (t, a, n) => { if (!a.length) now(); return Reflect.construct(t, a, n); }, apply: () => now(),
        get: (t, k) => k === "now" ? now : Reflect.get(t, k) });
      Math.random = () => { throw new Error("the engine drew a random number"); }; })();`, context);
    runInContext(script, context);
    const engine = context.OzzieEngine as Record<string, (input: string) => string>;
    for (const c of file.cases) expect(engine[c.entry]!(c.input), c.name).toBe(c.output);
    for (const TZ of ["UTC", "Asia/Tokyo", "Pacific/Kiritimati"]) {
      const run = spawnSync(process.execPath, ["-e", `
        const vm = require("node:vm"), fs = require("node:fs"); const context = vm.createContext({});
        vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context);
        process.stdout.write(JSON.stringify(JSON.parse(fs.readFileSync(process.argv[2], "utf8")).cases.map(c => context.OzzieEngine[c.entry](c.input))));
      `, bundlePath(), CASES.pathname], { env: { PATH: process.env.PATH ?? "", TZ, LANG: "sv_SE.UTF-8", LC_ALL: "sv_SE.UTF-8" }, maxBuffer: 256 << 20, timeout: 120_000 });
      expect(run.status, run.stderr.toString()).toBe(0);
      expect(JSON.parse(run.stdout.toString()), TZ).toEqual(file.cases.map(c => c.output));
    }
  }, 120_000);
});

const swiftc = "/usr/bin/xcrun";
const noJsc = process.platform !== "darwin" ? "JavaScriptCore runs on a Mac" : !existsSync(swiftc) ? "no xcrun on this Mac" : null;
describe.skipIf(noJsc !== null)("a check while Ozzie is closed, in JavaScriptCore", () => {
  it("answers every case byte for byte, in the phone's own zone and language", () => {
    const source = readFileSync(JSC_CHECK);
    const dir = join(tmpdir(), "ozzie-engine-test");
    mkdirSync(dir, { recursive: true });
    const binary = join(dir, `jsc-check-${createHash("sha256").update(source).digest("hex").slice(0, 16)}`);
    if (!existsSync(binary)) {
      const made = spawnSync(swiftc, ["--sdk", "macosx", "swiftc", "-O", "-module-cache-path", join(dir, "module-cache"), "-o", binary, JSC_CHECK], { timeout: 300_000 });
      expect(made.status, made.stderr.toString()).toBe(0);
    }
    for (const [TZ, more] of [["UTC", []], ["Asia/Tokyo", ["-AppleLanguages", "(sv)"]]] as const) {
      const run = spawnSync(binary, [bundlePath(), CASES.pathname, ...more], { env: { PATH: process.env.PATH ?? "", TZ }, maxBuffer: 256 << 20, timeout: 120_000 });
      expect(run.status, run.stderr.toString()).toBe(0);
      expect((JSON.parse(run.stdout.toString()) as { outputs: string[] }).outputs, TZ).toEqual(file.cases.map(c => c.output));
    }
  }, 600_000);
});

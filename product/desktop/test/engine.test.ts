// The findings engine for checks while Ozzie is closed (docs/planning/mobile-checks-while-closed.md 2.2, slice 2): the
// page's own findings code, bundled (engine/vite.engine.config.ts), must answer every fixed case (engine/cases.ts) byte
// for byte as the page does: in a bare script context with the clock taken away, in other time zones and languages, and
// in JavaScriptCore on this Mac (engine/jsc-check.swift, as the sharing helper runs its script). engine/cases.json holds
// each case and the page's answer, for the engine runs that aren't Node (Android: EngineParityTest). Fictional data only.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInContext, createContext } from "node:vm";
import { build, type Rollup } from "vite";
import { describe, expect, it, vi } from "vitest";
import { engineCases } from "../engine/cases.js";
import { ENGINE_VERSION, findings } from "../engine/findings.js";
import { checkFindings } from "../src/check-digest.js";
import { sundayDigest, type ProactiveContext } from "../src/proactive.js";

const CONFIG = new URL("../engine/vite.engine.config.ts", import.meta.url).pathname;
const CASES = new URL("../engine/cases.json", import.meta.url);
/** The engine's hash, beside the cases: what EngineParityTest checks its engine against, so a stale build can't pass. */
const HASH = new URL("../engine/engine.sha256", import.meta.url);
const WRITE_HASH = "OZZIE_WRITE_ENGINE_HASH=1 npx vitest run product/desktop/test/engine.test.ts";
const JSC_CHECK = new URL("../engine/jsc-check.swift", import.meta.url).pathname;

/** Each case's input and the page's answer as JSON text, exactly as a native caller hands one over and takes the other back. */
interface CasesFile { about: string; version: number; cases: { name: string; input: string; output: string }[] }
const ABOUT = "Each case the findings engine must answer as the page does, and the page's answer (product/desktop/engine/cases.ts; written by test/engine.test.ts with OZZIE_WRITE_ENGINE_CASES=1). Fictional data only.";

/** The engine as built for a phone: the one script, from the same config the build uses. */
const built = await build({ configFile: CONFIG, logLevel: "silent", build: { write: false, emptyOutDir: false } });
const script = ((Array.isArray(built) ? built[0]! : built as Rollup.RollupOutput).output[0] as Rollup.OutputChunk).code;
/** Each case with the page's own answer: Keeping watch's findings of that check, as JSON text. */
function pageCases(): CasesFile {
  return { about: ABOUT, version: ENGINE_VERSION, cases: engineCases().map(({ name, input }) => ({
    name, input: JSON.stringify(input), output: JSON.stringify(checkFindings(input.capture, input.rules, input.now, input.part ?? {})),
  })) };
}
const page = pageCases();
const file: CasesFile = process.env.OZZIE_WRITE_ENGINE_CASES === "1" || !existsSync(CASES)
  ? (writeFileSync(CASES, JSON.stringify(page) + "\n"), page)
  : JSON.parse(readFileSync(CASES, "utf8")) as CasesFile;


/** A context with ECMAScript's own globals only (no network, files, storage or timers), where reading the clock throws. */
function bareContext() {
  const context = createContext({});
  runInContext(`(() => {
    const Real = Date, now = () => { throw new Error("the engine read the clock"); };
    const Clockless = new Proxy(Real, {
      construct: (target, args, newTarget) => { if (!args.length) now(); return Reflect.construct(target, args, newTarget); },
      apply: () => now(),
      get: (target, key) => key === "now" ? now : Reflect.get(target, key),
    });
    globalThis.Date = Clockless;
    Math.random = () => { throw new Error("the engine drew a random number"); };
  })();`, context);
  runInContext(script, context);
  return context;
}
/** What a run really ran in: its zone, and the language its dates and its sorting take when given none. */
interface RanIn { zone: string; format: string; collator: string }
/** Every case run through the bundle in Node with this environment (TZ, LANG), in a child process. */
function nodeRun(env: Record<string, string>): { about: RanIn; outputs: string[] } {
  const run = spawnSync(process.execPath, ["-e", `
    const vm = require("node:vm"), fs = require("node:fs");
    const context = vm.createContext({});
    vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context);
    const cases = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).cases;
    const about = vm.runInContext("({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone, format: Intl.DateTimeFormat().resolvedOptions().locale, collator: new Intl.Collator().resolvedOptions().locale })", context);
    process.stdout.write(JSON.stringify({ about, outputs: cases.map(c => context.OzzieEngine.findings(c.input)) }));
  `, bundlePath(), CASES.pathname], { env: { PATH: process.env.PATH ?? "", ...env }, maxBuffer: 256 << 20, timeout: 120_000 });
  expect(run.status, run.stderr.toString()).toBe(0);
  return JSON.parse(run.stdout.toString()) as { about: RanIn; outputs: string[] };
}
/**
 * Every call in `text` that sorts, formats or changes case by language, with its arguments at the top level (strings
 * aren't skipped, which the engine's calls don't need).
 */
function languageCalls(text: string): { call: string; args: string[] }[] {
  const found: { call: string; args: string[] }[] = [];
  const named = /\b(localeCompare|toLocale(?:Date|Time)?String|toLocale(?:Upper|Lower)Case|Intl\.(?:Collator|DateTimeFormat|NumberFormat|PluralRules|RelativeTimeFormat|ListFormat|Segmenter|DisplayNames))\(/gu;
  for (const m of text.matchAll(named)) {
    const args: string[] = [];
    let depth = 0, at = m.index + m[0].length, from = at;
    for (; at < text.length; at++) {
      const c = text[at]!;
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) { if (depth === 0) break; depth--; }
      else if (c === "," && depth === 0) { args.push(text.slice(from, at).trim()); from = at + 1; }
    }
    const last = text.slice(from, at).trim();
    if (last || args.length) args.push(last);
    found.push({ call: m[1]!, args });
  }
  return found;
}
/** Why a call takes the device's own language, or null when it names one. */
function takesDeviceLanguage({ call, args }: { call: string; args: string[] }): string | null {
  const given = (arg: string | undefined) => arg !== undefined && arg !== "" && arg !== "undefined" && arg !== "void 0";
  if (call === "localeCompare") return given(args[1]) ? null : `localeCompare(${args.join(", ")})`;
  return given(args[0]) ? null : `${call}(${args.join(", ")})`;
}
/** The bundle written where the runs outside this process can read it. */
function bundlePath(): string {
  const dir = join(tmpdir(), "ozzie-engine-test");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `ozzie-engine-${createHash("sha256").update(script).digest("hex").slice(0, 16)}.js`);
  if (!existsSync(path)) writeFileSync(path, script);
  return path;
}
/** Zones the phone may be in, none of them the example church's (New York). */
const PHONE_ZONES = ["UTC", "America/Los_Angeles", "Asia/Tokyo", "Pacific/Kiritimati", "Australia/Lord_Howe", "Europe/Berlin"];
/** Languages whose own order differs from English's for some letters (Swedish ä after z, Estonian z after s, ...). */
const LANGUAGES = ["sv", "et", "lt", "de", "ja"];
/**
 * The case whose ids and names aren't plain numbers: letters, case and accents that Swedish, Estonian and the rest order
 * differently from English. The page sorts with a fixed language ("en"), so it answers alike whatever the phone's is.
 */
const BY_LANGUAGE = "sort order: ids and names";
/** Each language's answers, from the page's code in Node set to that language. */
const nodeByLanguage = new Map<string, { about: RanIn; outputs: string[] }>();
const inLanguage = (language: string) => {
  if (!nodeByLanguage.has(language)) {
    const LANG = `${language}_${({ sv: "SE", et: "EE", lt: "LT", de: "DE", ja: "JP" } as Record<string, string>)[language]}.UTF-8`;
    nodeByLanguage.set(language, nodeRun({ TZ: "Asia/Tokyo", LANG, LC_ALL: LANG }));
  }
  return nodeByLanguage.get(language)!;
};

describe("the findings engine for checks while Ozzie is closed", () => {
  it("cases.json holds every case and the page's own answer to it, as the page answers today", () => {
    expect(file.version).toBe(ENGINE_VERSION);
    expect(file.cases.map(c => c.name)).toEqual(page.cases.map(c => c.name));
    for (const [i, c] of page.cases.entries()) expect(file.cases[i]!.output, c.name).toBe(c.output);
    expect(JSON.stringify(file)).toBe(JSON.stringify(page));
    // Each case is a check worth comparing: a live check has findings, and the saved copy has none to compare.
    for (const c of page.cases) expect(c.output === "null", c.name).toBe(c.name.startsWith("a saved copy"));
    expect(new Set(page.cases.map(c => c.output)).size).toBe(page.cases.length);
  });

  it("engine.sha256 is the hash of the engine as built, for a run elsewhere (EngineParityTest) to tell a stale build", () => {
    const hash = createHash("sha256").update(script).digest("hex");
    if (process.env.OZZIE_WRITE_ENGINE_HASH === "1") writeFileSync(HASH, `${hash}\n`);
    expect(existsSync(HASH) ? readFileSync(HASH, "utf8") : "(no engine.sha256)", `engine.sha256 is for another build of the engine: run ${WRITE_HASH}`)
      .toBe(`${hash}\n`);
  });

  it("is Keeping watch's own digest of a check, with its kept keys and print (proactive.ts)", () => {
    for (const { name, input } of engineCases()) {
      const ctx = { rules: input.rules } as ProactiveContext;
      const digest = sundayDigest(input.capture, ctx, input.now, input.part ?? {});
      const answer = JSON.parse(findings(JSON.stringify(input))) as Record<string, unknown> | null;
      expect(answer === null ? null : { ...answer, found: undefined, print: undefined }, name)
        .toEqual(digest === null ? null : JSON.parse(JSON.stringify({ ...digest, found: undefined, print: undefined })));
    }
  });

  it("the bundle answers every case byte for byte with only ECMAScript's globals, the clock and random numbers taken away", () => {
    const context = bareContext();
    const engine = context.OzzieEngine as { findings: (input: string) => string; ENGINE_VERSION: number };
    expect(engine.ENGINE_VERSION).toBe(ENGINE_VERSION);
    for (const c of file.cases) expect(engine.findings(c.input), c.name).toBe(c.output);
    // The bundle names no network, storage, file or timer.
    expect(script).not.toMatch(/\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|setTimeout|setInterval|require|importScripts)\b/u);
    expect(script).not.toMatch(/\bimport\s*\(/u);
  });

  it("answers the same in the phone's own zone, whatever it is", () => {
    for (const TZ of PHONE_ZONES) {
      const run = nodeRun({ TZ });
      // Node really ran in that zone.
      expect(run.about.zone, TZ).toEqual(TZ === "UTC" ? expect.stringMatching(/^(?:UTC|Etc\/UTC|GMT)$/u) : TZ);
      expect(run.outputs, TZ).toEqual(file.cases.map(c => c.output));
    }
  }, 120_000);

  it("answers the same in the phone's own language, whatever it is, ids that aren't numbers included", () => {
    for (const language of LANGUAGES) {
      const { about, outputs } = inLanguage(language);
      // Node really ran in that language: its dates and its sorting take it when given none.
      expect(about.format, language).toMatch(new RegExp(`^${language}(?:-|$)`, "u"));
      expect(about.collator, language).toMatch(new RegExp(`^${language}(?:-|$)`, "u"));
      for (const [i, c] of file.cases.entries()) expect(outputs[i], `${language}: ${c.name}`).toBe(c.output);
    }
    // In English order (Swedish alone would put ä after z), as an English Mac has always shown it.
    const order = (answer: string) => Object.keys((JSON.parse(answer) as { record: { positions: Record<string, { people: Record<string, string> }> } })
      .record.positions['["need","7593350","Ñiños"]']!.people);
    expect(order(file.cases.find(c => c.name === BY_LANGUAGE)!.output)).toEqual(["9", "10", "ä", "b", "B"]);
  }, 120_000);

  it("the bundle names a language in every call that sorts, formats or changes case by language", () => {
    const calls = languageCalls(script);
    // Slice 3 adds the comparison (two by time), quiet hours (one) and moving on (one date) of a check while Ozzie is closed.
    expect(calls.map(c => c.call).sort()).toEqual(["Intl.DateTimeFormat", "Intl.DateTimeFormat", "Intl.DateTimeFormat", "localeCompare", "localeCompare", "localeCompare",
      "localeCompare", "localeCompare", "toLocaleDateString", "toLocaleDateString"]);
    expect(calls.flatMap(c => takesDeviceLanguage(c) ?? [])).toEqual([]);
    // The check itself finds the calls that don't.
    expect(languageCalls("a.localeCompare(f(b)); new Intl.Collator(); d.toLocaleDateString(void 0, { x: 1 }); s.toLocaleUpperCase()")
      .map(takesDeviceLanguage)).toEqual(["localeCompare(f(b))", "Intl.Collator()", "toLocaleDateString(void 0, { x: 1 })", "toLocaleUpperCase()"]);
  });

  it("never sorts in the phone's own language: every localeCompare it makes names one", () => {
    const original = String.prototype.localeCompare;
    const unnamed: string[] = [];
    const spy = vi.spyOn(String.prototype, "localeCompare").mockImplementation(function (this: string, that: string, ...rest: unknown[]) {
      if (rest[0] === undefined) unnamed.push(`${this} vs ${that}`);
      return original.call(this, that, ...(rest as [string, Intl.CollatorOptions]));
    });
    try {
      for (const c of file.cases) findings(c.input);
    } finally { spy.mockRestore(); }
    expect(unnamed).toEqual([]);
  });
});

/** Why JavaScriptCore can't be run here, or null when it can. */
const swiftc = "/usr/bin/xcrun";
const noJsc = process.platform !== "darwin" ? "JavaScriptCore runs on a Mac" : !existsSync(swiftc) ? "no xcrun on this Mac" : null;
if (noJsc) console.warn(`Skipping the JavaScriptCore engine tests: ${noJsc}`);

describe.skipIf(noJsc !== null)("the findings engine in JavaScriptCore (as the sharing helper runs its script)", () => {
  /** jsc-check.swift, compiled once per version of its source. */
  function jscCheck(): string {
    const source = readFileSync(JSC_CHECK);
    const dir = join(tmpdir(), "ozzie-engine-test");
    mkdirSync(dir, { recursive: true });
    const binary = join(dir, `jsc-check-${createHash("sha256").update(source).digest("hex").slice(0, 16)}`);
    if (!existsSync(binary)) {
      const made = spawnSync(swiftc, ["--sdk", "macosx", "swiftc", "-O", "-module-cache-path", join(dir, "module-cache"), "-o", binary, JSC_CHECK], { timeout: 300_000 });
      expect(made.status, made.stderr.toString()).toBe(0);
    }
    return binary;
  }
  function jscRun(env: Record<string, string>, more: string[] = []): { about: { zone: string; locale: string; offset: number }; outputs: string[] } {
    const run = spawnSync(jscCheck(), [bundlePath(), CASES.pathname, ...more], { env: { PATH: process.env.PATH ?? "", ...env }, maxBuffer: 256 << 20, timeout: 120_000 });
    expect(run.status, run.stderr.toString()).toBe(0);
    const report = JSON.parse(run.stdout.toString()) as { about: string; outputs: string[] };
    return { about: JSON.parse(report.about) as { zone: string; locale: string; offset: number }, outputs: report.outputs };
  }

  it("answers every case byte for byte, in the phone's own zone and language, whatever they are", () => {
    for (const TZ of PHONE_ZONES) {
      const run = jscRun({ TZ });
      // JavaScriptCore really ran in that zone (the page's answers don't depend on it).
      expect(run.about.zone, TZ).toEqual(TZ === "UTC" ? expect.stringMatching(/^(?:UTC|Etc\/UTC|GMT)$/u) : TZ);
      for (const [i, c] of file.cases.entries()) expect(run.outputs[i], `${TZ}: ${c.name}`).toBe(c.output);
    }
    // In another language (the user's chosen languages, which JavaScriptCore takes; LANG it doesn't): the same answers.
    for (const language of LANGUAGES) {
      const run = jscRun({ TZ: "Asia/Tokyo" }, ["-AppleLanguages", `(${language})`]);
      expect(run.about.locale, language).toMatch(new RegExp(`^${language}(?:-|$)`, "u"));
      expect(run.outputs, language).toEqual(file.cases.map(c => c.output));
    }
  }, 600_000);
});

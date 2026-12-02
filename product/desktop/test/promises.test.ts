// Ozzie's promises live in one module (onboarding spec §0.2, lane T): no screen retypes one, so a promise can't drift
// between screens; and a write-back build gets every promise in its form B, each exactly true of that build.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_PROMISES, allPromises, BUILD_FORM, introPromises, promise, systemPromise, WRITE_BACK_BUILD } from "../src/promises.js";

const src = new URL("../src/", import.meta.url);
const files = readdirSync(src).filter(f => /\.(ts|tsx)$/u.test(f) && f !== "promises.ts");
/** The sentences long enough to be a promise rather than a common phrase ("Reads only." is checked on its own). */
const sentences = [...new Set(ALL_PROMISES)].filter(s => s.length > 20);

/** Every file under `dir` (a URL ending in "/"), skipping installed packages, build output and tests. */
const walk = (dir: URL): URL[] => readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? (["node_modules", "target", "dist", "test", "tests"].includes(e.name) ? [] : walk(new URL(`${e.name}/`, dir)))
    : /\.(ts|tsx|rs|md|json)$/u.test(e.name) && !/(\.test\.tsx?|_tests\.rs)$/u.test(e.name) ? [new URL(e.name, dir)] : []);

describe("promises", () => {
  it("the old Planning Center promise is gone from the app and core, comments included (owner decision 2026-12-01, issue 70)", () => {
    const roots = ["../src/", "../src-tauri/src/", "../../../core/"].map(r => new URL(r, import.meta.url));
    const files = roots.flatMap(walk);
    expect(files.length).toBeGreaterThan(100);
    const found = files.filter(f => /unless you confirm that one change/iu.test(readFileSync(f, "utf8").replace(/\s+/gu, " "))).map(f => f.pathname);
    expect(found).toEqual([]);
  });


  it("each promise sentence appears only in promises.ts", () => {
    const found: string[] = [];
    for (const f of files) {
      // What a screen can show: code and strings, not comments.
      const code = readFileSync(new URL(f, src), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "").replace(/^\s*\/\/.*$/gmu, "");
      for (const s of sentences) if (code.includes(s)) found.push(`${f}: ${s}`);
      if (/["'`>]Reads only\.\s/u.test(code)) found.push(`${f}: Reads only.`);
    }
    expect(found).toEqual([]);
  });

  it("this build holds the one change a person confirms (owner decision 2026-11-21), so every promise is in form B", () => {
    expect(WRITE_BACK_BUILD).toBe(true);
    expect(BUILD_FORM).toBe("B");
    // The three lines the first screen said until issue 64, still the names and sends promises everywhere else; the reads
    // promise is the first screens' own everywhere (owner decision 2026-12-01, issue 70).
    expect([promise("reads"), promise("names"), promise("sends")]).toEqual([
      "It reads Planning Center. It changes nothing there, except one change you turn on and confirm.",
      "The names Ozzie reads from Planning Center stay on this Mac. The AI sees stand-ins instead.",
      "It never sends a message for you. You send every note yourself.",
    ]);
    // First run's second screen, in the owner's words (owner decision 2026-12-01, issue 64).
    expect(introPromises()).toEqual([
      "It reads Planning Center. It changes nothing there, except one change you turn on and confirm.",
      "It never sends a message for you. It can draft a note; you send it yourself.",
      "Names stay on this Mac. If you use AI, it gets stand-ins for the names Ozzie reads, never the real ones.",
    ]);
    expect(promise("readsShort")).toBe("Changes only what you turn on and confirm.");
  });

  it("a church on another system, and anything that only reads whatever the switch says, says form A (it only reads)", () => {
    const src = (f: string) => readFileSync(new URL(f, src0), "utf8");
    const src0 = new URL("../src/", import.meta.url);
    // A job, and the scheduled check's "What it can do": they never make a change.
    expect(src("responsibility-words.ts")).toContain("`${promise(\"reads\", \"A\")} It won't contact anyone; you decide what happens next.`");
    expect(src("responsibility-words.ts")).toContain("${promise(\"readsShort\", \"A\")}");
    expect(src("proactive-page.tsx")).toContain("{promise(\"readsShort\", \"A\")} It never sends a message for you.");
    // The sidebar and Keeping watch: form A off Planning Center (B1 Church, Breeze, Genesis).
    expect(src("App.tsx")).toContain("promise(\"readsShort\", offPc ? \"A\" : BUILD_FORM)");
    expect(src("proactive-page.tsx")).toContain("w.system === \"planning-center\" ? promise(\"readsShort\") : promise(\"connectAnd\", \"A\")");
    // What happened on another system: that system's own promise, and form A's never-sends line.
    expect(src("activity-page.tsx")).toContain("system ? systemPromise(\"reads\", system.name)");
    expect(src("activity-page.tsx")).toContain("system ? promise(\"sends\", \"A\") : promise(\"sends\")");
    // Owner decision 2026-12-01: "never sends anything" was stronger than true, so both forms say the first screen's line.
    expect(promise("sends", "A")).toBe("It never sends a message for you. You send every note yourself.");
    expect(promise("sends", "B")).toBe(promise("sends", "A"));
  });

  it("a write-back build says form B, with no reads-only promise left anywhere", () => {
    const b = allPromises("B");
    expect(b).toContain("It reads Planning Center. It changes nothing there, except one change you turn on and confirm.");
    expect(b).toContain("It never sends a message for you. You send every note yourself.");
    expect(promise("readsShort", "B")).toBe("Changes only what you turn on and confirm.");
    expect(promise("connectReads", "B")).toBe("Ozzie reads Planning Center. It changes nothing there, except one change you turn on and confirm.");
    // One Planning Center promise everywhere (issue 70): the reads promise is the first screens' line, and the old one is gone.
    expect(promise("reads", "B")).toBe(promise("introReads", "B"));
    for (const line of ALL_PROMISES) expect(line).not.toContain("unless you confirm that one change");
    for (const line of [...b, ...introPromises("B"), ...(["readsShort", "connectReads", "still", "connectAnd", "request", "systemsRead", "chooseReads"] as const).map(n => promise(n, "B"))]) {
      expect(line).not.toMatch(/only reads|never changes anything|Reads only/u);
    }
    // First run's second screen (owner decision 2026-12-01, issue 64).
    expect(promise("introReads", "B")).toBe("It reads Planning Center. It changes nothing there, except one change you turn on and confirm.");
    // Never more than the one change, and only for Planning Center.
    expect(promise("systemsRead", "B")).toBe("Ozzie reads Planning Center, B1 Church, Breeze or Genesis. It changes nothing in any of them, except one change in Planning Center that you turn on and confirm.");
    expect(promise("chooseReads", "B")).toBe("It changes nothing there, except one change in Planning Center that you turn on and confirm.");
  });

  it("\"It only reads\" stays exactly true for B1 Church and Breeze: their one way in is a GET, and nothing else is let through (issue 64)", () => {
    const dir = new URL("../../../core/church-systems/src/", import.meta.url);
    const rust = readdirSync(dir).filter(f => f.endsWith(".rs") && !f.endsWith("_tests.rs")).map(f => ({ f, code: readFileSync(new URL(f, dir), "utf8") }));
    // No request but a GET is built anywhere in the crate that reads B1 Church, Breeze and Genesis.
    for (const { f, code } of rust) expect(code, f).not.toMatch(/\.(?:post|put|patch|delete)\(|Method::(?:POST|PUT|PATCH|DELETE)\b/u);
    const http = rust.find(r => r.f === "http.rs")!.code;
    // Its guard, run on every built request, lets a GET with no body through and refuses every other method.
    const guard = http.slice(http.indexOf("pub(crate) fn allowed("), http.indexOf("fn send("));
    expect(guard).toMatch(/match built\.method\(\)\.as_str\(\) \{\s*"GET" => \{/u);
    expect(guard).toContain("built.body().is_none()");
    expect(guard).toMatch(/_ => false,\s*\};\s*if ok \{ Ok\(\(\)\) \} else \{ Err\(ReadError::Refused\) \}/u);
    // And no other native code talks to their hosts: the AI settings name them only to refuse them as an AI address.
    const elsewhere = [new URL("../../../core/native-auth/src/", import.meta.url), new URL("../src-tauri/src/", import.meta.url)]
      .flatMap(d => readdirSync(d).filter(f => f.endsWith(".rs") && !f.endsWith("_tests.rs")).map(f => ({ f, code: readFileSync(new URL(f, d), "utf8") })))
      .filter(({ code }) => /breezechms|churchapps|b1\.church/u.test(code)).map(({ f }) => f);
    expect(elsewhere).toEqual(["model.rs"]);
    expect(systemPromise("introReads", "B1 Church")).toBe("It only reads. It never changes B1 Church.");
    expect(systemPromise("introReads", "Breeze")).toBe("It only reads. It never changes Breeze.");
  });

  it("form A stays exactly true: while this build says it only reads, nothing in it can write to Planning Center (review M12)", () => {
    const dir = (rel: string) => new URL(rel, import.meta.url);
    const rust = (rel: string) => readdirSync(dir(rel)).filter(f => f.endsWith(".rs") && !f.endsWith("_tests.rs")).map(f => ({ f, code: readFileSync(new URL(f, dir(rel)), "utf8") }));
    const native = [...rust("../../../core/native-auth/src/"), ...rust("../src-tauri/src/")];
    // Planning Center's data is read through one request shape only: a GET (source.rs NativeSourceHttp::build).
    const source = native.find(n => n.f === "source.rs")!.code;
    const build = source.slice(source.indexOf("impl NativeSourceHttp {"), source.indexOf("impl SourceHttp for NativeSourceHttp"));
    expect(build).toContain(".get(request.url())");
    expect(build).not.toMatch(/\.(?:post|put|patch|delete|request)\(/u);
    // The only other Planning Center addresses are sign-in's own: token, user info and revoke.
    for (const { f, code } of native) {
      const addresses = [...code.matchAll(/https:\/\/api\.planningcenteronline\.com(\/[\w/.-]*)/gu)].map(m => m[1]);
      if (f === "provider.rs") expect(addresses.sort()).toEqual(["/oauth/revoke", "/oauth/token", "/oauth/userinfo"]);
      else if (f === "source.rs" || f === "sunday_picker.rs" || f === "contact.rs") for (const a of addresses) expect(a, f).toMatch(/^\/(?:services|people|calendar|groups|check-ins|registrations)\/v2\b|^\/?$/u);
    }
    // No write-back action (docs/design/write-back-design.md: prepare and carry_out a change) in this build.
    const hasWrite = native.some(({ code }) => /\bcarry_out\b|write_back|confirm_change/u.test(code));
    expect(hasWrite).toBe(WRITE_BACK_BUILD);
  });
});

// The findings engine (findings.ts, bundled) in JavaScriptCore, as Ozzie's sharing helper runs its script
// (helpers/share.swift: JSContext, evaluateScript): every case in cases.json, run as a native caller will, each answer
// handed back as text (closed-cases.json's cases, each through the entry it names, too). Test-only (engine.test.ts compiles and runs it, comparing every answer byte for byte with the
// page's); never part of the app. Usage: jsc-check <ozzie-engine.js> <cases.json>. Prints one JSON object: the zone,
// locale and offset JavaScriptCore runs in, and each case's answer (or what it threw). Arguments after the two files are left
// to Foundation (`-AppleLanguages "(sv)"`: the language a Mac or iPhone user has chosen, which JavaScriptCore takes).
import Foundation
import JavaScriptCore

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}
let args = CommandLine.arguments
guard args.count >= 3,
      let script = try? String(contentsOfFile: args[1], encoding: .utf8),
      let cases = try? String(contentsOfFile: args[2], encoding: .utf8) else { fail("usage: jsc-check <ozzie-engine.js> <cases.json>") }
guard let context = JSContext() else { fail("JavaScriptCore isn't available") }
context.evaluateScript(script)
guard context.exception == nil, let engine = context.objectForKeyedSubscript("OzzieEngine"), engine.isObject else { fail("the engine script couldn't start") }
// Each case names its entry (closed-cases.json: closedDue, closedPlan, closedRun); findings when it names none (cases.json).
guard let parsed = context.evaluateScript("(text => JSON.parse(text).cases.map(c => [c.entry || 'findings', c.input]))")?.call(withArguments: [cases]),
      context.exception == nil, let inputs = parsed.toArray() as? [[String]] else { fail("the cases couldn't be read") }
// Each input goes in as text and each answer comes back as text, as a native run hands them over.
var outputs: [String] = []
for pair in inputs {
    context.exception = nil
    guard pair.count == 2, let entry = engine.objectForKeyedSubscript(pair[0]), !entry.isUndefined else { outputs.append("NO ENTRY"); continue }
    let answer = entry.call(withArguments: [pair[1]])
    if let thrown = context.exception { outputs.append("THREW: \(thrown.toString() ?? "")"); continue }
    outputs.append(answer?.toString() ?? "NO ANSWER")
}
let about = context.evaluateScript("""
  JSON.stringify({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone, locale: Intl.DateTimeFormat().resolvedOptions().locale,
    offset: new Date(Date.UTC(2026, 10, 22, 15)).getTimezoneOffset() })
  """)?.toString() ?? "{}"
let report: [String: Any] = ["about": about, "outputs": outputs]
guard let data = try? JSONSerialization.data(withJSONObject: report) else { fail("the answers couldn't be written") }
FileHandle.standardOutput.write(data)

//! The findings engine through this device's script engine: every fixed case of the page's (product/desktop/engine
//! cases.json and closed-cases.json) answered byte for byte, and every failure a closed error. The bundle is built by
//! `pnpm build:engine`; a build that isn't the one engine.sha256 names fails, and without one the cases are skipped,
//! saying so (engine.test.ts and closed-run.test.ts run them on every vitest run).
use super::*;
use serde_json::Value;
use sha2::{Digest, Sha256};

const ENGINE_DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../product/desktop/engine");

fn bundle() -> Option<String> {
    let script = std::fs::read_to_string(format!("{ENGINE_DIR}/dist-engine/ozzie-engine.js")).ok()?;
    let hash: String = Sha256::digest(script.as_bytes()).iter().map(|b| format!("{b:02x}")).collect();
    let named = std::fs::read_to_string(format!("{ENGINE_DIR}/engine.sha256")).unwrap();
    assert_eq!(hash, named.trim(), "the built engine isn't the one engine.sha256 names: run pnpm build:engine");
    Some(script)
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[test]
fn answers_every_case_byte_for_byte_as_the_page_does() {
    let Some(script) = bundle() else {
        eprintln!("Skipping the engine cases in JavaScriptCore: no engine built (pnpm build:engine)");
        return;
    };
    let mut engine = load(&script).unwrap();
    let mut counted = 0;
    for file in ["cases.json", "closed-cases.json"] {
        let cases: Value = serde_json::from_str(&std::fs::read_to_string(format!("{ENGINE_DIR}/{file}")).unwrap()).unwrap();
        for c in cases["cases"].as_array().unwrap() {
            let entry = c["entry"].as_str().unwrap_or("findings");
            let answer = engine.call(entry, c["input"].as_str().unwrap()).unwrap();
            assert_eq!(answer, c["output"].as_str().unwrap(), "{file}: {}", c["name"]);
            counted += 1;
        }
    }
    // The 25 findings cases and every closed-run case.
    assert!(counted >= 25 + 18, "{counted}");
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[test]
fn every_failure_is_a_closed_error_and_the_clock_is_never_read() {
    let ok = "var OzzieEngine = { echo: t => t, number: () => 4, thrown: () => { throw new Error('no'); }, clock: () => String(Date.now()), made: () => String(new Date()), random: () => String(Math.random()), dated: t => new Date(t).toISOString() };";
    let mut engine = load(ok).unwrap();
    assert_eq!(engine.call("echo", r#"{"a":"é ✓"}"#), Ok(r#"{"a":"é ✓"}"#.to_owned()));
    assert_eq!(engine.call("dated", "2026-11-20T15:00:00Z"), Ok("2026-11-20T15:00:00.000Z".to_owned()));
    assert_eq!(engine.call("missing", "{}"), Err(ScriptError::NoEntry));
    assert_eq!(engine.call("number", "{}"), Err(ScriptError::NotText));
    assert_eq!(engine.call("thrown", "{}"), Err(ScriptError::Threw));
    for clock in ["clock", "made", "random"] {
        assert_eq!(engine.call(clock, "{}"), Err(ScriptError::Threw), "{clock}");
    }
    assert_eq!(engine.call("echo", "a\0b"), Err(ScriptError::Threw));
    assert!(matches!(load("this is not a script ("), Err(ScriptError::Load)));
    assert!(matches!(load("var Other = {};"), Err(ScriptError::Load)));
    assert!(matches!(load("throw new Error('at load')"), Err(ScriptError::Load)));
    // No network, storage or timers to reach for.
    let mut bare = load("var OzzieEngine = { has: () => JSON.stringify(['fetch','XMLHttpRequest','localStorage','setTimeout','require'].filter(n => typeof globalThis[n] !== 'undefined')) };").unwrap();
    assert_eq!(bare.call("has", ""), Ok("[]".to_owned()));
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
#[test]
fn is_unavailable_without_a_script_engine() {
    assert!(matches!(load("var OzzieEngine = {};"), Err(ScriptError::Unavailable)));
}

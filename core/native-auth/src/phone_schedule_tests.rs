use super::*;
use serde_json::Value;

/// core/test/phone-schedule.json: the page's own answers (core/test/phone-schedule.test.ts writes and checks them).
fn cases() -> Value {
    serde_json::from_str(include_str!("../../test/phone-schedule.json")).unwrap()
}
fn schedule(v: &Value) -> Schedule {
    serde_json::from_value(v.clone()).unwrap()
}
fn settings(v: &Value) -> ScheduleSettings {
    serde_json::from_value(v.clone()).unwrap()
}

#[test]
fn decides_every_tick_as_the_page_does() {
    let cases = cases();
    let ticks = cases["ticks"].as_array().unwrap();
    assert!(ticks.len() > 10);
    for t in ticks {
        let name = t["name"].as_str().unwrap();
        let step = phone_tick_schedule(&schedule(&t["state"]), t["now"].as_str().unwrap(), t["ready"].as_bool().unwrap(), &settings(&t["settings"]));
        assert_eq!(serde_json::to_value(&step.state).unwrap(), t["step"]["state"], "{name}");
        assert_eq!(step.start.as_deref(), t["step"]["start"].as_str(), "{name}");
        assert_eq!(step.missed.as_deref(), t["step"]["missed"].as_str(), "{name}");
    }
}

#[test]
fn ends_a_run_and_waits_to_retry_as_the_page_does() {
    let cases = cases();
    for f in cases["finishes"].as_array().unwrap() {
        let name = f["name"].as_str().unwrap();
        let problem = f["result"]["problem"].as_str();
        let after = finish_run(&schedule(&f["state"]), &settings(&f["settings"]), f["now"].as_str().unwrap(), problem);
        assert_eq!(serde_json::to_value(&after).unwrap(), f["state_after"], "{name}");
    }
    for r in cases["retries"].as_array().unwrap() {
        let (failures, minutes) = (r["failures"].as_u64().unwrap() as u32, r["interval_minutes"].as_i64().unwrap());
        assert_eq!(retry_delay_ms(failures, minutes * 60_000), r["delay_ms"].as_i64().unwrap(), "{failures} {minutes}");
    }
}

#[test]
fn reads_the_pages_times_as_date_parse_does() {
    assert_eq!(iso_ms("1970-01-01T00:00:00.000Z"), Some(0));
    assert_eq!(iso_ms("2026-11-20T15:00:00Z"), Some(1_795_186_800_000));
    assert_eq!(iso_ms("2026-11-20T09:00:00-06:00"), iso_ms("2026-11-20T15:00:00.000Z"));
    assert_eq!(iso_ms("2026-11-20T15:00:00.5Z"), Some(1_795_186_800_500));
    for bad in ["", "2026-11-20", "2026-13-20T15:00:00Z", "2026-11-20T15:00:00", "2026-11-20T15:00:00.Z", "not a time at all!!"] {
        assert_eq!(iso_ms(bad), None, "{bad}");
    }
}

#[test]
fn a_closed_run_is_due_only_when_the_page_would_start_one() {
    let hour = ScheduleSettings { interval_minutes: 60, run_on_launch: false };
    let due = Schedule {
        version: 1, paused: false, next_run_at: Some("2026-11-20T14:30:00.000Z".into()), next_trigger: "scheduled".into(), waiting_since: None,
        running: None, last_run: None, failures: 0, held: None,
    };
    let now = "2026-11-20T15:00:00.000Z";
    assert!(closed_run_due(&due, now, true, &hour));
    assert!(!closed_run_due(&due, now, false, &hour), "not set up");
    assert!(!closed_run_due(&Schedule { paused: true, ..due.clone() }, now, true, &hour), "paused");
    assert!(!closed_run_due(&Schedule { next_run_at: Some("2026-11-20T15:30:00.000Z".into()), ..due.clone() }, now, true, &hour));
    let running = |at: &str| Schedule { running: Some(Running { trigger: "scheduled".into(), started_at: at.into(), by: None }), ..due.clone() };
    assert!(!closed_run_due(&running("2026-11-20T14:55:00.000Z"), now, true, &hour), "a check under way");
    assert!(closed_run_due(&running("2026-11-20T14:40:00.000Z"), now, true, &hour), "a check cut off long ago");
}

#[test]
fn a_closed_run_is_due_as_the_page_decides_from_the_shared_cases() {
    let cases = cases();
    let closed = cases["closed"].as_array().unwrap();
    assert!(closed.len() > 5);
    for c in closed {
        let name = c["name"].as_str().unwrap();
        let due = closed_run_due(&schedule(&c["state"]), c["now"].as_str().unwrap(), c["ready"].as_bool().unwrap(), &settings(&c["settings"]));
        assert_eq!(due, c["due"].as_bool().unwrap(), "{name}");
    }
}

#[test]
fn a_time_that_isnt_one_is_never_read_past_a_character() {
    for odd in ["2026-11-20T15:00:00+0\u{e9}00", "2026-11-20T15:00:00+\u{e9}:00", "2026-11-20T15:00:00.\u{e9}", "2026-11-20T15:00:00\u{e9}", "2026-11-20T15:\u{e9}0:00Z", "\u{e9}\u{e9}\u{e9}\u{e9}\u{e9}\u{e9}\u{e9}\u{e9}\u{e9}\u{e9}"] {
        assert_eq!(iso_ms(odd), None, "{odd}");
    }
}

#[test]
fn takes_the_interval_as_the_page_keeps_it() {
    assert_eq!(interval_of_prefs(None).interval_minutes, 60);
    assert_eq!(interval_of_prefs(Some(r#"{"intervalMinutes":15}"#)).interval_minutes, 15);
    assert_eq!(interval_of_prefs(Some(r#"{"intervalMinutes":240}"#)).interval_minutes, 240);
    for odd in [r#"{"intervalMinutes":5}"#, r#"{"intervalMinutes":30.5}"#, r#"{"intervalMinutes":"30"}"#, "not json", r#"{"intervalMinutes":9999}"#] {
        assert_eq!(interval_of_prefs(Some(odd)).interval_minutes, 60, "{odd}");
    }
}

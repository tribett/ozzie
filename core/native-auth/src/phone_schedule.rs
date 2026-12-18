//! Whether a check is due on a phone, natively, for a check while Ozzie is closed (docs/planning/mobile-checks-while-closed.md,
//! slice 3): the page's own phone schedule (core/src/schedule.ts `phoneTickSchedule`, `finishRun`, `retryDelayMs`),
//! ported. core/test/phone-schedule.json holds the page's answers for fixed states and times, and both sides run it
//! (core/test/phone-schedule.test.ts and phone_schedule_tests.rs), so the two can't drift apart. Times are the page's
//! ISO text; nothing here reads the clock.
use serde::{Deserialize, Serialize};

pub const MISSED_AFTER_MS: i64 = 5 * 60_000;
pub const FIRST_RETRY_MS: i64 = 5 * 60_000;
pub const MAX_RETRY_MS: i64 = 4 * 3_600_000;
/// Drift between the check that saved a schedule and now that isn't a clock set back (schedule.ts CLOCK_SLACK_MS).
const CLOCK_SLACK_MS: i64 = 15 * 60_000;
/// A run still marked running this long after it began was cut off (schedule.ts STALE_RUN_MS).
pub const STALE_RUN_MS: i64 = 10 * 60_000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Running {
    pub trigger: String,
    pub started_at: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub by: Option<String>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RunRecord {
    pub trigger: String,
    pub started_at: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub by: Option<String>,
    pub finished_at: String,
    pub outcome: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub problem: Option<String>,
}
/// The page's schedule (schedule.ts ScheduleState), as watch.json keeps it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Schedule {
    pub version: u8,
    pub paused: bool,
    pub next_run_at: Option<String>,
    pub next_trigger: String,
    pub waiting_since: Option<String>,
    pub running: Option<Running>,
    pub last_run: Option<RunRecord>,
    pub failures: u32,
    pub held: Option<serde_json::Value>,
}
/// How often checks run (the person's preference) and whether one runs as Ozzie opens.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct ScheduleSettings {
    #[serde(rename = "intervalMinutes")]
    pub interval_minutes: i64,
    #[serde(rename = "runOnLaunch", default)]
    pub run_on_launch: bool,
}
/// A transition's result: the new state, and the check to start, when one is due.
#[derive(Clone, Debug, PartialEq)]
pub struct Step {
    pub state: Schedule,
    pub start: Option<String>,
    pub missed: Option<String>,
}

/// Milliseconds since 1970 of the page's ISO time (`2026-11-20T15:00:00.000Z`, or with an offset), as `Date.parse` reads it.
pub fn iso_ms(text: &str) -> Option<i64> {
    // ASCII only: every part below is then cut at a character's edge (watch.json's values are read before anything else).
    if !text.is_ascii() {
        return None;
    }
    let b = text.as_bytes();
    if b.len() < 19 || b[4] != b'-' || b[7] != b'-' || (b[10] != b'T' && b[10] != b't') || b[13] != b':' || b[16] != b':' {
        return None;
    }
    let num = |r: std::ops::Range<usize>| -> Option<i64> {
        let s = text.get(r)?;
        if !s.bytes().all(|c| c.is_ascii_digit()) {
            return None;
        }
        s.parse().ok()
    };
    let (y, mo, d, h, mi, s) = (num(0..4)?, num(5..7)?, num(8..10)?, num(11..13)?, num(14..16)?, num(17..19)?);
    if !(1..=12).contains(&mo) || h > 23 || mi > 59 || s > 59 {
        return None;
    }
    let day = crate::civil::day_of_date(y, mo as u32, d as u32)? as i64;
    let mut rest = &text[19..];
    let mut ms = 0i64;
    if let Some(frac) = rest.strip_prefix('.') {
        let digits = frac.bytes().take_while(u8::is_ascii_digit).count();
        if digits == 0 {
            return None;
        }
        let first3 = &frac[..digits.min(3)];
        ms = first3.parse::<i64>().ok()? * 10i64.pow(3 - first3.len() as u32);
        rest = &frac[digits..];
    }
    let offset = match rest {
        "Z" | "z" => 0,
        _ if rest.len() == 6 && (rest.starts_with('+') || rest.starts_with('-')) && rest.get(3..4) == Some(":") => {
            let (oh, om) = (num_of(rest.get(1..3)?)?, num_of(rest.get(4..6)?)?);
            let sign = if rest.starts_with('-') { -1 } else { 1 };
            sign * (oh * 60 + om) * 60_000
        }
        _ => return None,
    };
    Some(((day * 86_400 + h * 3600 + mi * 60 + s) * 1000) + ms - offset)
}
fn num_of(s: &str) -> Option<i64> {
    if s.bytes().all(|c| c.is_ascii_digit()) { s.parse().ok() } else { None }
}
fn iso(ms: i64) -> String {
    crate::sunday_check::rfc3339(ms.max(0) as u64)
}
fn interval_ms(settings: &ScheduleSettings) -> i64 {
    settings.interval_minutes.max(1) * 60_000
}

/// Exponential backoff after failures: 5, 10, 20… minutes, capped at the longer of 4 hours and the regular interval.
pub fn retry_delay_ms(failures: u32, regular_ms: i64) -> i64 {
    let doubled = FIRST_RETRY_MS.saturating_mul(1i64.checked_shl(failures.saturating_sub(1).min(40)).unwrap_or(i64::MAX));
    doubled.min(regular_ms.max(MAX_RETRY_MS))
}

/// schedule.ts `tickSchedule`: starts the due check unless paused, already running, or not ready. A next check time that
/// isn't one is due, as the page's `Date.parse` leaves it (every comparison with NaN is false).
pub fn tick_schedule(state: &Schedule, now: &str, ready: bool) -> Step {
    let same = || Step { state: state.clone(), start: None, missed: None };
    let (Some(t), Some(next)) = (iso_ms(now), state.next_run_at.as_deref()) else { return same() };
    let next = iso_ms(next);
    if state.paused || state.running.is_some() || next.is_some_and(|n| t < n) {
        return same();
    }
    if !ready {
        if state.waiting_since.is_some() {
            return same();
        }
        return Step { state: Schedule { waiting_since: Some(now.to_owned()), ..state.clone() }, start: None, missed: None };
    }
    let late = next.is_some_and(|n| t - n > MISSED_AFTER_MS);
    let missed = (late && state.waiting_since.is_none() && (state.next_trigger == "scheduled" || state.next_trigger == "retry"))
        .then(|| state.next_run_at.clone())
        .flatten();
    let trigger = if missed.is_some() { "catch-up".to_owned() } else { state.next_trigger.clone() };
    let running = Running { trigger: trigger.clone(), started_at: now.to_owned(), by: None };
    Step { state: Schedule { waiting_since: None, running: Some(running), ..state.clone() }, start: Some(trigger), missed }
}

/// schedule.ts `possibleOnPhone`: a schedule the phone's own clock can't have made is due now, as Ozzie opening.
fn possible_on_phone(state: &Schedule, settings: &ScheduleSettings, now: &str) -> Schedule {
    let Some(t) = iso_ms(now) else { return state.clone() };
    if state.paused || state.running.is_some() {
        return state.clone();
    }
    let longest = if state.next_trigger == "retry" { interval_ms(settings).max(MAX_RETRY_MS) } else { interval_ms(settings) };
    let ends_later = state.last_run.as_ref().and_then(|r| iso_ms(&r.finished_at)).is_some_and(|f| f > t + CLOCK_SLACK_MS);
    let too_far = state.next_run_at.as_deref().and_then(iso_ms).is_some_and(|n| n > t + longest + CLOCK_SLACK_MS);
    if ends_later || too_far {
        Schedule { next_run_at: Some(now.to_owned()), next_trigger: "launch".to_owned(), ..state.clone() }
    } else {
        state.clone()
    }
}

/// schedule.ts `phoneTickSchedule`: `tick_schedule`, except a check long overdue starts as Ozzie opening's, never missed.
pub fn phone_tick_schedule(state: &Schedule, now: &str, ready: bool, settings: &ScheduleSettings) -> Step {
    let step = tick_schedule(&possible_on_phone(state, settings, now), now, ready);
    let Some(running) = step.state.running.clone().filter(|_| step.missed.is_some()) else { return step };
    let trigger = if state.next_trigger == "retry" { "retry" } else { "launch" }.to_owned();
    let running = Running { trigger: trigger.clone(), ..running };
    Step { state: Schedule { running: Some(running), ..step.state }, start: Some(trigger), missed: None }
}

/// schedule.ts `finishRun`.
pub fn finish_run(state: &Schedule, settings: &ScheduleSettings, now: &str, problem: Option<&str>) -> Schedule {
    let Some(running) = state.running.as_ref() else { return state.clone() };
    let failures = if problem.is_none() { 0 } else { state.failures + 1 };
    let delay = if problem.is_none() { interval_ms(settings) } else { retry_delay_ms(failures, interval_ms(settings)) };
    let next = iso_ms(now).map(|t| iso(t + delay));
    Schedule {
        running: None,
        failures,
        last_run: Some(RunRecord {
            trigger: running.trigger.clone(),
            started_at: running.started_at.clone(),
            by: running.by.clone(),
            finished_at: now.to_owned(),
            outcome: if problem.is_none() { "ok" } else { "failed" }.to_owned(),
            problem: problem.map(str::to_owned),
        }),
        next_run_at: if state.paused { None } else { next },
        next_trigger: if problem.is_none() { "scheduled" } else { "retry" }.to_owned(),
        ..state.clone()
    }
}

/// schedule.ts `closedRunDue`: never while paused or not set up (`ready`); a run cut off long ago, or one that begins
/// further in the future than a clock's drift (the clock was set back after it was cut off), no longer counts as running.
pub fn closed_run_due(state: &Schedule, now: &str, ready: bool, settings: &ScheduleSettings) -> bool {
    if state.paused || !ready {
        return false;
    }
    let mut s = state.clone();
    if let (Some(r), Some(t)) = (s.running.as_ref(), iso_ms(now)) {
        if iso_ms(&r.started_at).is_some_and(|started| t - started > STALE_RUN_MS || started - t > CLOCK_SLACK_MS) {
            s.running = None;
        }
    }
    phone_tick_schedule(&s, now, true, settings).start.is_some()
}

/// The person's check interval as the page keeps it (check-compare.ts `cleanPrefs`): a whole number of minutes from 15
/// to 1440, else an hour. Whether a check runs as Ozzie opens never matters on a phone (phoneLaunchSchedule).
pub fn interval_of_prefs(prefs: Option<&str>) -> ScheduleSettings {
    let minutes = prefs
        .and_then(|p| serde_json::from_str::<serde_json::Value>(p).ok())
        .and_then(|v| v.get("intervalMinutes").and_then(serde_json::Value::as_f64))
        .filter(|m| m.fract() == 0.0 && (15.0..=1440.0).contains(m))
        .map_or(60, |m| m as i64);
    ScheduleSettings { interval_minutes: minutes, run_on_launch: false }
}

#[cfg(test)]
#[path = "phone_schedule_tests.rs"]
mod tests;

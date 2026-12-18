// A check while Ozzie is closed (docs/planning/mobile-checks-while-closed.md, slice 3), wired to the real Planning Center
// reads, with no window and no AppHandle: the phone's background task calls it with the app data folder, the engine
// (the bundle's text for `closed_check`, the Mac's tests; one opened when first needed for `closed_check_opening`,
// Android's WorkManager in slice 4, closed_android.rs, and the iPhone's background tasks in slice 5, closed_ios.rs),
// its own time and its notifier. While Ozzie is on an iPhone's screen, `on_screen` renews the sign-in once it runs out
// within an hour and a half (owner decision 2026-12-08), so a refresh after it finds it fresh. It uses
// the process's one connection and turn (main.rs `shared_consumer`, `shared_turns`) and the one task ledger
// (`shared_ledger`), so the page and a closed check never read at once and never hold two copies of the sign-in.
// Planning Center only, read only; nothing logged.
use crate::{
    current_church, read_switches, renewed_auth_due_within, renewed_auth_unless, session_auth, shared_consumer, shared_ledger, shared_turns, ConsumerError,
    RENEWAL_WAITS,
};
use ozzie_native_auth::closed_run::{
    self, ChurchError, CheckLedger, ClosedReads, ClosedRun, Clock, Device, LedgerEnd, Notifier, PlanToRead, ReadResult, RunEnd, TaskLedgerChecks,
    NEXT_PLAN_MS, READ_START_MS, RENEWAL_WORST_MS,
};
use ozzie_native_auth::held_notice::HeldOnce;
use ozzie_native_auth::oauth::{AuthController, AuthError, ConnectionState, ConnectionStatus};
use ozzie_native_auth::phone_schedule::{closed_run_due, interval_of_prefs, Schedule};
use ozzie_native_auth::source::SourceError;
#[cfg(test)]
use ozzie_native_auth::script_engine;
use ozzie_native_auth::script_engine::{ScriptEngine, ScriptError};
use ozzie_native_auth::{sunday_check, sunday_picker, watch_file};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Whole-check failures that mean Planning Center couldn't be reached at all (no network, or no answer before verify):
/// a closed check records them once, never as a failure in a row (mobile-checks-while-closed.md 2.5: with no network
/// permission a Planning Center outage looks the same, and is shown once too until Ozzie is opened).
fn unreachable(error: SourceError) -> bool {
    matches!(error, SourceError::ProviderFailure | SourceError::Timeout)
}
/// A read that ended before Planning Center was read: why, in the page's own closed words. A renewal of the sign-in that
/// couldn't reach Planning Center is "can't connect" too, as the read itself would be.
fn failed_before_reading(error: &ConsumerError) -> ReadResult {
    let connect = matches!(error, ConsumerError::SignInNotRenewed(reason)
        if *reason == SourceError::ProviderFailure.reason() || *reason == SourceError::Timeout.reason());
    ReadResult::Failed { error: serde_json::to_value(error).unwrap_or(json!("unavailable")), connect }
}
/// How long a renewal (or restoring the saved sign-in, which renews it) may wait for the sign-in's lock within `left_ms`:
/// what is left once the renewal's own worst case and a read's start are kept back, at most `RENEWAL_WAITS`. None when
/// even that doesn't fit: the renewal isn't started, so it can never be cut off after Planning Center replaced the
/// renewal token and before the Keychain kept the new one (2.4), and the read after it can still start.
fn renewal_wait(left_ms: u64) -> Option<Duration> {
    let spare = left_ms.checked_sub(RENEWAL_WORST_MS + READ_START_MS)?;
    Some(Duration::from_millis(spare.min(RENEWAL_WAITS.as_millis() as u64)))
}
/// What to do about the sign-in before something that begins with the identity check, within `left_ms`.
#[derive(Debug, PartialEq, Eq)]
enum Step {
    /// Start it now: no renewal due.
    Go,
    /// Renew first, waiting this long at most for the sign-in's lock.
    Renew(Duration),
    /// Not started: the time can't hold it (review 2, M-b).
    NoTime,
}
/// Before a plan's read: its identity check's worst case and a read (READ_START_MS), a renewal's before that if due.
fn read_step(renewal_due: bool, left_ms: u64) -> Step {
    if left_ms < READ_START_MS {
        Step::NoTime
    } else if !renewal_due {
        Step::Go
    } else {
        renewal_wait(left_ms).map_or(Step::NoTime, Step::Renew)
    }
}
/// Before the next plan's lookup (NEXT_PLAN_MS: two identity checks and pages); never with a renewal of its own: a
/// renewal and the lookup never fit a phone's time together where the reads still need it.
fn lookup_step(renewal_due: bool, left_ms: u64) -> Step {
    if renewal_due || left_ms < NEXT_PLAN_MS { Step::NoTime } else { Step::Go }
}
/// Restoring the saved sign-in that couldn't reach Planning Center (no network, or no answer): the check's can't-connect
/// failure, in the closed words a renewal's has (review 2, L1). None for any other end.
fn restore_unreachable(result: &Result<ConnectionStatus, AuthError>) -> Option<Value> {
    matches!(result, Err(AuthError::ProviderFailure)).then(|| json!({ "sign-in-not-renewed": SourceError::ProviderFailure.reason() }))
}
/// The connection for one read, its sign-in renewed first only when it needs renewing and `left_ms` holds a renewal.
enum Connection {
    Ready(Arc<AuthController>, bool),
    NoTime,
    Failed(ConsumerError),
}

struct Reads {
    dir: PathBuf,
    consumer: crate::Consumer,
    /// Settings as watch.json keeps them: the church and sign-in to restore when none is in use yet.
    settings: Value,
    /// Set half the margin before the run's deadline, or when Android takes the run's time back: a read still running
    /// stops at its next page (`ReadResult::OutOfTime`), and nothing more is started, no restore, renewal, lookup or read
    /// (`church`, `connection`; review 2, L1). It can't cut a request short: none is started without the time for it to
    /// finish (`read_step`, `renewal_wait`), and a renewal already under way finishes.
    stop: Arc<AtomicBool>,
    /// When the run's first read began (milliseconds since 1970; 0: none yet), for an iPhone's debug note: how much of a
    /// refresh's time came before it (closed_ios.rs `timing`; review round 1, N5).
    read_at: Arc<AtomicU64>,
    /// Set when an iPhone's longer run wakes while this refresh runs (closed_ios.rs `give_way`): the run starts nothing more
    /// (core `ClosedReads::gave_way`). Unlike `stop`, it never cuts a read short. Never set on Android.
    gave_way: Arc<AtomicBool>,
}
impl Reads {
    fn stopped(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }
    fn recordings(&self) -> PathBuf {
        self.dir.join("recordings")
    }
    /// The connection for what comes next, as `step` decides it from whether a renewal is due.
    fn connection(&self, step: impl FnOnce(bool) -> Step) -> Connection {
        if self.stopped() {
            return Connection::NoTime;
        }
        let auth = match session_auth(&self.consumer) {
            Ok(auth) => auth,
            Err(error) => return Connection::Failed(error),
        };
        match step(auth.renewal_due()) {
            Step::Go => Connection::Ready(auth, false),
            Step::NoTime => Connection::NoTime,
            Step::Renew(wait) => match renewed_auth_unless(&self.consumer, wait, &self.stop) {
                Ok((auth, renewed)) => Connection::Ready(auth, renewed),
                // Stopped before the renewal started (while it waited for the sign-in's lock): not started.
                Err(_) if self.stopped() => Connection::NoTime,
                Err(error) => Connection::Failed(error),
            },
        }
    }
    fn check(&self, auth: &AuthController, plan: &PlanToRead, budget_ms: u64, operations: bool) -> Result<sunday_check::SundayCapture, SourceError> {
        sunday_check::check_sunday_with(
            auth,
            &plan.service_type_id,
            &plan.plan_id,
            &plan.kids_team_ids,
            sunday_check::ChurchReads {
                forms: plan.form_ids.as_deref(),
                checkins_event: plan.checkins_event_id.as_deref(),
                operations,
                budget_ms: Some(budget_ms),
            },
            &self.stop,
        )
        .map(|(capture, _)| capture)
    }
}
impl ClosedReads for Reads {
    fn church(&mut self, left_ms: u64) -> Result<Option<String>, ChurchError> {
        // Android took the run's time back (before the run began, even): nothing more is started (review 2, L1).
        if self.stopped() {
            return Err(ChurchError::NoTime);
        }
        if let Some((organization, _)) = current_church(&self.consumer) {
            return Ok(Some(organization));
        }
        // None in use yet (the phone started Ozzie for this run): the saved sign-in for the church in Settings is
        // restored, as the page's own start does (`check_saved_connection`), a renewal at most, read only.
        let (Some(client_id), Some(organization)) = (self.settings["clientId"].as_str(), self.settings["organization"].as_str()) else { return Ok(None) };
        if self.consumer.0.held(organization).is_none() {
            return Ok(None);
        }
        let Some(wait) = renewal_wait(left_ms) else { return Err(ChurchError::NoTime) };
        let Some((_transition, generation)) = self.consumer.1.enter_within(wait) else { return Ok(None) };
        // Looked at again inside the lock: a sign-in the person just started (in the browser) is theirs, never cancelled.
        if self.consumer.0.current().is_some() {
            return Ok(current_church(&self.consumer).map(|(organization, _)| organization));
        }
        // Stopped while it waited for the lock: the restore (a renewal) isn't started either.
        if self.stopped() {
            return Err(ChurchError::NoTime);
        }
        let Ok(auth) = self.consumer.0.prepare_check(client_id.to_owned(), organization.to_owned(), true) else { return Ok(None) };
        if !self.consumer.1.current(generation) {
            auth.cancel();
            return Ok(None);
        }
        // Restoring renews the saved sign-in: on an iPhone, time is asked of iOS for it (main.rs `renewal_hold`).
        let restored = {
            let _hold = crate::renewal_hold();
            auth.refresh()
        };
        if let Some(error) = restore_unreachable(&restored) {
            return Err(ChurchError::Unreachable(error));
        }
        if restored.is_ok_and(|status| status.state == ConnectionState::Connected) {
            self.consumer.0.after_check(&auth);
        }
        Ok(current_church(&self.consumer).map(|(organization, _)| organization))
    }
    fn time_needed(&mut self) -> u64 {
        session_auth(&self.consumer).map_or(0, |auth| if auth.renewal_due() { RENEWAL_WORST_MS } else { 0 })
    }
    fn take_turn(&mut self) -> Option<Box<dyn Send>> {
        shared_turns().take_now(sunday_check::Reader::Closed).ok().map(|turn| Box::new(turn) as Box<dyn Send>)
    }
    fn latest(&mut self, organization: &str, plan_id: &str) -> Option<Value> {
        let dir = self.recordings();
        let newest = sunday_check::list_recordings(&dir, organization).ok()?.into_iter().filter(|e| e.plan_id == plan_id).max_by(|a, b| a.completed_at.cmp(&b.completed_at))?;
        serde_json::to_value(sunday_check::load_recording(&dir, organization, &newest.path_id).ok()?).ok()
    }
    fn next_plan(&mut self, service_type_id: &str, after_date: &str, left_ms: u64) -> Result<Option<Value>, ()> {
        // A read of its own, within the same rule: a renewal only with the time for it.
        let Connection::Ready(auth, _) = self.connection(|due| lookup_step(due, left_ms)) else { return Err(()) };
        match sunday_picker::next_plan(&auth, service_type_id, after_date, &self.stop) {
            Ok(next) => next.map(|n| serde_json::to_value(n).map_err(|_| ())).transpose(),
            Err(_) => Err(()),
        }
    }
    fn read(&mut self, plan: &PlanToRead, budget_ms: u64) -> ReadResult {
        let started = Instant::now();
        let left = || budget_ms.saturating_sub(started.elapsed().as_millis() as u64);
        // Rooms, follow-ups and group events only when this church's switch is on; a closed check never decides it.
        let operations = current_church(&self.consumer).and_then(|(org, _)| read_switches(&self.dir).get(&org).copied()).unwrap_or(false);
        let (auth, renewed) = match self.connection(|due| read_step(due, budget_ms)) {
            Connection::Ready(auth, renewed) => (auth, renewed),
            Connection::NoTime => return ReadResult::NotStarted,
            Connection::Failed(error) => return failed_before_reading(&error),
        };
        // The read gets what the renewal left of the run's time, and starts only with the time its identity check can take.
        if left() < READ_START_MS {
            return ReadResult::NotStarted;
        }
        let _ = self.read_at.compare_exchange(0, sunday_check::unix_ms(), Ordering::SeqCst, Ordering::SeqCst);
        let mut result = self.check(&auth, plan, left(), operations);
        // Planning Center no longer took the access token though Ozzie's clock gave it time (read_renewing): renewed and
        // read once more, for the same church, only with the time for both.
        if matches!(result, Err(SourceError::OrganizationUnverified)) && !renewed && auth.renewal_due() {
            match self.connection(|due| read_step(due, left())) {
                Connection::Ready(again, _) if again.bound_to().1 == auth.bound_to().1 && left() >= READ_START_MS => {
                    result = self.check(&again, plan, left(), operations);
                }
                Connection::Ready(..) | Connection::NoTime => return ReadResult::NotStarted,
                Connection::Failed(error) => return failed_before_reading(&error),
            }
        }
        match result {
            _ if self.stop.load(Ordering::SeqCst) => ReadResult::OutOfTime,
            Ok(capture) => match serde_json::to_value(&capture) {
                Ok(value) => ReadResult::Capture(value),
                Err(_) => ReadResult::Failed { error: json!({ "sunday-check": "invalid-response" }), connect: false },
            },
            Err(error) => ReadResult::Failed { error: json!({ "sunday-check": error.reason() }), connect: unreachable(error) },
        }
    }
    fn save(&mut self, capture: &Value) {
        if let Ok(capture) = serde_json::from_value::<sunday_check::SundayCapture>(capture.clone()) {
            let _ = sunday_check::save_recording(&self.recordings(), &capture);
        }
    }
    fn gave_way(&mut self) -> bool {
        self.gave_way.load(Ordering::SeqCst)
    }
}

struct Since(Instant);
impl Clock for Since {
    fn now_ms(&self) -> u64 {
        sunday_check::unix_ms()
    }
    fn elapsed_ms(&self) -> u64 {
        self.0.elapsed().as_millis() as u64
    }
}
/// No ledger to keep: the check still runs.
struct NoLedger;
impl CheckLedger for NoLedger {
    fn begin(&mut self) -> Option<String> {
        None
    }
    fn end(&mut self, _: &str, _: LedgerEnd) {}
}

/// One check while Ozzie is closed. `dir`: the app data folder; `bundle`: the engine script; `time_zone`: the phone's;
/// `deadline_ms`: the phone's time for the whole run. Callable with no window. Never panics. The engine is loaded at once:
/// the Mac's tests; the phones open theirs when first needed (`closed_check_opening`).
#[cfg(test)]
pub fn closed_check(dir: &Path, bundle: &str, device: Device, time_zone: &str, deadline_ms: u64, notifier: &mut dyn Notifier) -> RunEnd {
    let Ok(mut engine) = script_engine::load(bundle) else { return RunEnd::Unavailable("engine") };
    run_with(dir, engine.as_mut(), device, time_zone, deadline_ms, notifier, Arc::new(AtomicBool::new(false)), Arc::default(), Arc::default())
}

/// The same run with an engine opened only when the run first calls it, and a stop the phone can set before the
/// deadline: Android's (slice 4), whose engine is the web view's sandbox, tested each time it is opened, and the
/// iPhone's (slice 5), JavaScriptCore tested on one known case each time (`answers_known_case`), so a wake with nothing
/// due, someone else reading, or another church never starts it. A stop set early ends a read at its next page, as the
/// deadline's does (`Worker.onStopped`, the background task's expiration: the phone took the run's time back).
/// `gave_way`: an iPhone's longer run asked this refresh to give way (closed_ios.rs `give_way`): nothing more starts.
/// `read_at` is set when the first read begins (milliseconds since 1970).
#[cfg_attr(not(any(target_os = "android", target_os = "ios")), allow(dead_code))]
#[allow(clippy::too_many_arguments)]
pub fn closed_check_opening(
    dir: &Path,
    open: impl FnOnce() -> Result<Box<dyn ScriptEngine>, ScriptError>,
    device: Device,
    time_zone: &str,
    deadline_ms: u64,
    notifier: &mut dyn Notifier,
    stop: Arc<AtomicBool>,
    gave_way: Arc<AtomicBool>,
    read_at: Arc<AtomicU64>,
) -> RunEnd {
    let mut engine = Opened::Not(Some(open));
    run_with(dir, &mut engine, device, time_zone, deadline_ms, notifier, stop, gave_way, read_at)
}

/// An engine opened at its first call. One that couldn't be opened answers unavailable to every call, and isn't opened
/// again in the same run.
enum Opened<F> {
    Not(Option<F>),
    Open(Box<dyn ScriptEngine>),
}
impl<F: FnOnce() -> Result<Box<dyn ScriptEngine>, ScriptError>> ScriptEngine for Opened<F> {
    fn call(&mut self, entry: &str, input: &str) -> Result<String, ScriptError> {
        if let Self::Not(open) = self {
            match open.take().map(|open| open()) {
                Some(Ok(engine)) => *self = Self::Open(engine),
                _ => return Err(ScriptError::Unavailable),
            }
        }
        match self {
            Self::Open(engine) => engine.call(entry, input),
            Self::Not(_) => Err(ScriptError::Unavailable),
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn run_with(
    dir: &Path,
    engine: &mut dyn ScriptEngine,
    device: Device,
    time_zone: &str,
    deadline_ms: u64,
    notifier: &mut dyn Notifier,
    stop: Arc<AtomicBool>,
    gave_way: Arc<AtomicBool>,
    read_at: Arc<AtomicU64>,
) -> RunEnd {
    let clock = Since(Instant::now());
    let Ok(snapshot) = watch_file::read(dir) else { return RunEnd::Unavailable("watch-file") };
    let value = |key: &str| snapshot.entries.get(key).map(|e| e.value.as_str());
    // Nothing due by the schedule alone, and no notice held for the end of quiet hours: the run ends here, before
    // anything reaches Planning Center (not even a renewal).
    let schedule = value(closed_run::SCHEDULE).and_then(|s| serde_json::from_str::<Schedule>(s).ok());
    let now = sunday_check::rfc3339(clock.now_ms());
    let held = schedule.as_ref().is_some_and(|s| s.held.is_some() && !s.paused);
    if !held && !schedule.is_some_and(|s| closed_run_due(&s, &now, true, &interval_of_prefs(value(closed_run::PREFS)))) {
        return RunEnd::NotDue;
    }
    let consumer = shared_consumer();
    // The hard deadline, from the start: a read still running then stops; the run is kept as interrupted.
    let at = deadline_ms.saturating_sub(closed_run::MARGIN_MS / 2);
    let watchdog = {
        let stop = stop.clone();
        std::thread::Builder::new().spawn(move || {
            std::thread::sleep(Duration::from_millis(at));
            stop.store(true, Ordering::SeqCst);
        })
    };
    if watchdog.is_err() {
        return RunEnd::Unavailable("deadline");
    }
    let settings = value(closed_run::SETTINGS).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(Value::Null);
    let mut reads = Reads { dir: dir.to_owned(), consumer, settings, stop: stop.clone(), read_at, gave_way };
    let ledger = shared_ledger(dir);
    let mut tasks = ledger.as_deref().map(TaskLedgerChecks);
    let mut none = NoLedger;
    let ledger: &mut dyn CheckLedger = match tasks.as_mut() { Some(t) => t, None => &mut none };
    // The page's own release of a held notice goes through the same record (main.rs `notify_sunday_attention`).
    let held = HeldOnce::shared();
    let end = ClosedRun { dir, engine, reads: &mut reads, notifier, held, ledger, clock: &clock, device, time_zone: time_zone.to_owned(), deadline_ms }
        .run();
    stop.store(true, Ordering::SeqCst);
    drop(watchdog);
    end
}

/// Whether a check while Ozzie is closed has anything to do on this phone: watch.json's part (`wanted_church`), then
/// that church's sign-in saved. Android asks at each wake; with nothing to do the wake ends there. An iPhone asks before
/// asking iOS for the next wake, and as Ozzie leaves the screen.
#[cfg_attr(not(any(target_os = "android", target_os = "ios")), allow(dead_code))]
pub fn closed_checks_wanted(dir: &Path) -> bool {
    closed_checks_known(dir) == Wanted::Yes
}

/// Whether a check while Ozzie is closed has anything to do, as `closed_checks_wanted`, telling nothing to check from
/// couldn't tell just now.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
#[cfg_attr(not(any(test, target_os = "ios")), allow(dead_code))]
pub enum Wanted {
    Yes,
    /// Nothing set up, paused, or the church's sign-in not saved.
    Nothing,
    /// watch.json or the church's saved sign-in couldn't be read just now (an iPhone's files and Keychain while the
    /// phone is locked).
    Unknown,
}
/// `closed_checks_wanted`'s three answers: an iPhone cancels its wakes only for nothing to check, never for couldn't tell
/// (closed_ios.rs `wakes`; review round 1, N7).
#[cfg_attr(not(any(target_os = "android", target_os = "ios")), allow(dead_code))]
pub fn closed_checks_known(dir: &Path) -> Wanted {
    closed_checks_known_with(dir, |organization| shared_consumer().0.held_known(organization).map(|held| held.is_some()))
}
/// `closed_checks_known` with `saved` answering whether the church's sign-in is saved (Err: couldn't tell).
#[cfg_attr(not(any(test, target_os = "android", target_os = "ios")), allow(dead_code))]
fn closed_checks_known_with(dir: &Path, saved: impl Fn(&str) -> Result<bool, ()>) -> Wanted {
    let Ok(snapshot) = watch_file::read(dir) else { return Wanted::Unknown };
    let Some(organization) = wanted_church_in(&snapshot) else { return Wanted::Nothing };
    match saved(&organization) {
        Ok(true) => Wanted::Yes,
        Ok(false) => Wanted::Nothing,
        Err(()) => Wanted::Unknown,
    }
}

/// The church a check while Ozzie is closed would read, from watch.json alone: a schedule saved that isn't paused, and
/// Settings naming a church, a service and a plan by Planning Center's numbers. None otherwise.
#[cfg(test)]
fn wanted_church(dir: &Path) -> Option<String> {
    wanted_church_in(&watch_file::read(dir).ok()?)
}
#[cfg_attr(not(any(test, target_os = "android", target_os = "ios")), allow(dead_code))]
fn wanted_church_in(snapshot: &watch_file::Snapshot) -> Option<String> {
    let value = |key: &str| snapshot.entries.get(key).map(|e| e.value.as_str());
    let schedule = value(closed_run::SCHEDULE).and_then(|s| serde_json::from_str::<Schedule>(s).ok())?;
    let settings = value(closed_run::SETTINGS).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(Value::Null);
    let set = |key: &str| settings[key].as_str().is_some_and(|v| !v.is_empty() && v.len() <= 32 && v.bytes().all(|c| c.is_ascii_digit()));
    (!schedule.paused && set("organization") && set("serviceTypeId") && set("planId")).then(|| settings["organization"].as_str().unwrap_or_default().to_owned())
}

/// The church's own time zone, for the engine's test before a run (mobile-checks-while-closed.md section 4, item 6): the
/// organization read of the newest saved check of the church in Settings. None before any check of it was saved.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn church_zone(dir: &Path) -> Option<String> {
    let snapshot = watch_file::read(dir).ok()?;
    let settings: Value = serde_json::from_str(&snapshot.entries.get(closed_run::SETTINGS)?.value).ok()?;
    let organization = settings["organization"].as_str()?;
    let recordings = dir.join("recordings");
    let newest = sunday_check::list_recordings(&recordings, organization).ok()?.into_iter().max_by(|a, b| a.completed_at.cmp(&b.completed_at))?;
    let capture = sunday_check::load_recording(&recordings, organization, &newest.path_id).ok()?;
    let read = capture.reads.iter().find(|r| r.collection == "organization")?;
    let zone = serde_json::to_value(read).ok()?["body"]["data"]["attributes"]["time_zone"].as_str()?.to_owned();
    // An IANA name, as Planning Center gives it: nothing else is handed to the engine's test.
    (!zone.is_empty() && zone.len() <= 64 && zone.bytes().all(|c| c.is_ascii_alphanumeric() || b"/_+-".contains(&c))).then_some(zone)
}

/// How far ahead Ozzie renews the sign-in while it is on an iPhone's screen (owner decision 2026-12-08, question 1 of
/// slice 5: A): when its access token runs out within an hour and a half, so the checks while Ozzie is closed after it
/// find it fresh for at least that long (a refresh never has the time to renew it; 2.6).
pub const RENEW_ON_SCREEN_MS: u64 = 90 * 60_000;

/// What Ozzie did about the sign-in while on an iPhone's screen (`on_screen`), in closed words for a debug build's
/// note; never shown, never logged.
#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(not(any(test, target_os = "ios")), allow(dead_code))]
pub enum OnScreen {
    /// Nothing to keep fresh: checks while closed are off or have nothing to check, or no sign-in is in use.
    NotWanted,
    /// The sign-in runs out after `RENEW_ON_SCREEN_MS`, or was renewed meanwhile: left as it is.
    Fresh,
    Renewed,
    /// Refused, unreachable, busy past the wait, or Ozzie left the screen before it started.
    NotRenewed,
}
#[cfg_attr(not(any(test, target_os = "ios")), allow(dead_code))]
impl OnScreen {
    pub fn word(&self) -> &'static str {
        match self {
            Self::NotWanted => "not-wanted",
            Self::Fresh => "fresh",
            Self::Renewed => "renewed",
            Self::NotRenewed => "not-renewed",
        }
    }
}

/// While Ozzie is on an iPhone's or iPad's screen, as it opens or comes back and every few minutes after (Swift's
/// `shown`): the sign-in in use renewed when it runs out within `RENEW_ON_SCREEN_MS`, only when checks while closed are
/// wanted. Under the sign-in's lock (`renewed_auth_due_within`), so never beside the page's own renewal, a sign-in or
/// Disconnect: one that held it leaves the sign-in renewed, and this one renews nothing. `stop` (Ozzie left the screen)
/// starts nothing more; a renewal already under way finishes (Swift holds the time for it). Reads nothing else. Never
/// panics.
#[cfg_attr(not(target_os = "ios"), allow(dead_code))]
pub fn on_screen(dir: &Path, stop: &AtomicBool) -> OnScreen {
    if stop.load(Ordering::SeqCst) || !closed_checks_wanted(dir) {
        return OnScreen::NotWanted;
    }
    on_screen_with(&shared_consumer(), RENEWAL_WAITS, stop)
}
/// `on_screen` on `consumer`, once checks while closed are wanted, waiting at most `wait` for the sign-in's lock.
#[cfg_attr(not(any(test, target_os = "ios")), allow(dead_code))]
pub(crate) fn on_screen_with(consumer: &crate::Consumer, wait: Duration, stop: &AtomicBool) -> OnScreen {
    if session_auth(consumer).is_err() {
        return OnScreen::NotWanted;
    }
    match renewed_auth_due_within(consumer, wait, stop, RENEW_ON_SCREEN_MS) {
        Ok((_, true)) => OnScreen::Renewed,
        Ok((_, false)) => OnScreen::Fresh,
        Err(_) => OnScreen::NotRenewed,
    }
}

/// The engine's test on an iPhone before a run first uses it (section 4, item 6; Android's is ClosedEngine's): one known
/// case (`probe`: the first of engine/cases.json, `{"input", "output"}`, build.rs) answered byte for byte as the page
/// answers it. False for any other answer, or a probe that isn't one.
#[cfg_attr(not(any(test, target_os = "ios")), allow(dead_code))]
pub fn answers_known_case(engine: &mut dyn ScriptEngine, probe: &str) -> bool {
    let Ok(known) = serde_json::from_str::<Value>(probe) else { return false };
    let (Some(input), Some(output)) = (known["input"].as_str(), known["output"].as_str()) else { return false };
    engine.call("findings", input).is_ok_and(|answer| answer == output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ozzie_native_auth::phone_notice::Line;

    struct Never;
    impl Notifier for Never {
        fn notify(&mut self, _: Line, _: bool) -> bool {
            panic!("a notice with nothing checked")
        }
    }
    const BUNDLE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../engine/dist-engine/ozzie-engine.js");
    const CASES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../engine/cases.json");

    #[test]
    fn with_no_window_and_nothing_set_up_it_reads_and_writes_nothing() {
        let dir = std::env::temp_dir().join(format!("ozzie-closed-check-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // No engine: nothing more.
        assert_eq!(closed_check(&dir, "this is not the engine", Device::IPhone, "America/Chicago", 25_000, &mut Never), RunEnd::Unavailable("engine"));
        let Ok(bundle) = std::fs::read_to_string(BUNDLE) else {
            eprintln!("Skipping the closed check with the engine: no engine built (pnpm build:engine)");
            return;
        };
        // No watch.json yet (the page hasn't run on this phone), and no sign-in: not due; nothing written, the
        // operations switch never decided.
        assert_eq!(closed_check(&dir, &bundle, Device::IPhone, "America/Chicago", 25_000, &mut Never), RunEnd::NotDue);
        assert!(!dir.join("watch.json").exists());
        assert!(!dir.join(crate::OPERATIONS_FILE).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// An engine that counts its calls.
    struct Counted(std::rc::Rc<std::cell::Cell<usize>>);
    impl ScriptEngine for Counted {
        fn call(&mut self, _: &str, _: &str) -> Result<String, ScriptError> {
            self.0.set(self.0.get() + 1);
            Ok("{}".into())
        }
    }

    #[test]
    fn androids_engine_is_opened_only_when_the_run_first_calls_it_and_once() {
        let dir = std::env::temp_dir().join(format!("ozzie-closed-opening-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // Nothing set up (no watch.json): not due, and the engine (the web view's sandbox, tested when opened) never
        // opened; nothing written.
        let stop = Arc::new(AtomicBool::new(false));
        let never = || -> Result<Box<dyn ScriptEngine>, ScriptError> { panic!("opened with nothing due") };
        let read_at = Arc::new(AtomicU64::new(0));
        assert_eq!(closed_check_opening(&dir, never, Device::Android, "America/Chicago", 240_000, &mut Never, stop, Arc::default(), read_at.clone()), RunEnd::NotDue);
        assert_eq!(read_at.load(Ordering::SeqCst), 0);
        assert!(!dir.join("watch.json").exists());
        let _ = std::fs::remove_dir_all(&dir);
        // Opened at the first call, then the same engine for every call after it.
        let (opened, calls) = (std::rc::Rc::new(std::cell::Cell::new(0)), std::rc::Rc::new(std::cell::Cell::new(0)));
        let mut engine = Opened::Not(Some(|| {
            opened.set(opened.get() + 1);
            Ok(Box::new(Counted(calls.clone())) as Box<dyn ScriptEngine>)
        }));
        assert_eq!(opened.get(), 0);
        assert_eq!(engine.call("closedPlan", "{}"), Ok("{}".into()));
        assert_eq!(engine.call("closedRun", "{}"), Ok("{}".into()));
        assert_eq!((opened.get(), calls.get()), (1, 2));
        // One that couldn't be opened (its test failed, or the sandbox died) answers unavailable, and isn't tried again.
        let tries = std::cell::Cell::new(0);
        let mut failed = Opened::Not(Some(|| {
            tries.set(tries.get() + 1);
            Err::<Box<dyn ScriptEngine>, _>(ScriptError::Unavailable)
        }));
        assert_eq!(failed.call("closedPlan", "{}"), Err(ScriptError::Unavailable));
        assert_eq!(failed.call("closedPlan", "{}"), Err(ScriptError::Unavailable));
        assert_eq!(tries.get(), 1);
    }

    #[test]
    fn the_engines_test_uses_the_churchs_zone_from_its_newest_saved_check() {
        let dir = std::env::temp_dir().join(format!("ozzie-closed-zone-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // Nothing saved: none (the run's test then uses the phone's own zone).
        assert_eq!(church_zone(&dir), None);
        assert!(!closed_checks_wanted(&dir));
        // A saved check with the organization read alone, as Planning Center answers it.
        let saved = |completed_ms: u64, zone: &str| -> sunday_check::SundayCapture {
            let at = sunday_check::rfc3339(completed_ms);
            serde_json::from_value(json!({ "version": 1, "kind": "live", "organization": "1001", "service_type_id": "1500",
                "plan_id": "92902197", "started_at": at, "completed_at": at, "names": {},
                "reads": [{ "collection": "organization", "offset": 0, "checked_at": at, "outcome": "ok",
                    "body": { "data": { "type": "Organization", "id": "1001", "attributes": { "time_zone": zone } } } }] }))
            .unwrap()
        };
        let capture = saved(1_795_000_000_000, "America/Chicago");
        // Settings name another church: none.
        let settings = |org: &str| std::collections::BTreeMap::from([(closed_run::SETTINGS.to_owned(), json!({ "organization": org }).to_string())]);
        watch_file::copy_once(&dir, &settings("2002")).unwrap();
        sunday_check::save_recording(&dir.join("recordings"), &capture).unwrap();
        assert_eq!(church_zone(&dir), None);
        let _ = std::fs::remove_file(dir.join("watch.json"));
        watch_file::copy_once(&dir, &settings("1001")).unwrap();
        assert_eq!(church_zone(&dir).as_deref(), Some("America/Chicago"));
        // A newer check with another zone wins; a zone that isn't a plain IANA name is never handed to the engine.
        for (later, zone_now, expected) in [(1, "Europe/London", Some("Europe/London")), (2, "x\");alert(1)//", None)] {
            let capture = saved(1_795_000_000_000 + later * 60_000, zone_now);
            // One Planning Center wouldn't give isn't kept at all, so it is written as a check would be, by hand.
            if sunday_check::save_recording(&dir.join("recordings"), &capture).is_err() {
                let name = format!("sunday-1001-92902197-{}.json", 1_795_000_000_000 + later * 60_000);
                std::fs::write(dir.join("recordings").join(name), serde_json::to_vec(&capture).unwrap()).unwrap();
            }
            assert_eq!(church_zone(&dir).as_deref(), expected);
        }
        // No schedule, so nothing for a check while closed to do, whatever Settings say.
        assert!(!closed_checks_wanted(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_wake_has_something_to_check_only_with_a_schedule_not_paused_and_a_church_service_and_plan() {
        // watch.json's part alone; the church's saved sign-in is looked up apart, only after it (review 1, C6).
        let dir = std::env::temp_dir().join(format!("ozzie-closed-wanted-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let schedule = |paused: bool| {
            json!({ "version": 1, "paused": paused, "next_run_at": null, "next_trigger": "launch", "waiting_since": null,
                "running": null, "last_run": null, "failures": 0, "held": null })
            .to_string()
        };
        let settings = |organization: &str, service: &str, plan: Option<&str>| {
            let mut s = json!({ "organization": organization, "serviceTypeId": service });
            if let Some(plan) = plan {
                s["planId"] = json!(plan);
            }
            s.to_string()
        };
        let saved = |entries: &[(&str, String)]| {
            let _ = std::fs::remove_file(dir.join("watch.json"));
            let entries = entries.iter().map(|(k, v)| ((*k).to_owned(), v.clone())).collect();
            watch_file::copy_once(&dir, &entries).unwrap();
            wanted_church(&dir)
        };
        // Nothing saved yet (the page hasn't run on this phone): nothing.
        assert_eq!(wanted_church(&dir), None);
        assert!(!closed_checks_wanted(&dir));
        let ready = settings("1001", "1500", Some("92902197"));
        assert_eq!(saved(&[(closed_run::SCHEDULE, schedule(false)), (closed_run::SETTINGS, ready.clone())]).as_deref(), Some("1001"));
        // Paused.
        assert_eq!(saved(&[(closed_run::SCHEDULE, schedule(true)), (closed_run::SETTINGS, ready.clone())]), None);
        // No schedule saved (never set up), or one that isn't the page's.
        assert_eq!(saved(&[(closed_run::SETTINGS, ready.clone())]), None);
        assert_eq!(saved(&[(closed_run::SCHEDULE, "{\"paused\":false}".into()), (closed_run::SETTINGS, ready.clone())]), None);
        // No church, service or plan chosen, or one that isn't Planning Center's number.
        assert_eq!(saved(&[(closed_run::SCHEDULE, schedule(false))]), None);
        for unset in [
            settings("1001", "1500", None),
            settings("1001", "1500", Some("")),
            settings("1001", "", Some("92902197")),
            settings("", "1500", Some("92902197")),
            settings("1001x", "1500", Some("92902197")),
            settings("1001", "1500", Some(&"9".repeat(33))),
        ] {
            assert_eq!(saved(&[(closed_run::SCHEDULE, schedule(false)), (closed_run::SETTINGS, unset.clone())]), None, "{unset}");
        }
        // An iPhone asks which (review round 1, N7): something to check, nothing to check, or couldn't tell just now. Only
        // the second ever cancels its wakes.
        let _ = std::fs::remove_file(dir.join("watch.json"));
        let saved_sign_in = |answer: Result<bool, ()>| move |organization: &str| {
            assert_eq!(organization, "1001");
            answer
        };
        // Nothing saved yet: nothing to check, the sign-in never looked up.
        assert_eq!(closed_checks_known_with(&dir, |_| unreachable!()), Wanted::Nothing);
        watch_file::copy_once(&dir, &[(closed_run::SCHEDULE, schedule(false)), (closed_run::SETTINGS, ready.clone())]
            .iter().map(|(k, v)| ((*k).to_owned(), v.clone())).collect()).unwrap();
        assert_eq!(closed_checks_known_with(&dir, saved_sign_in(Ok(true))), Wanted::Yes);
        assert_eq!(closed_checks_known_with(&dir, saved_sign_in(Ok(false))), Wanted::Nothing);
        // The church's saved sign-in couldn't be read just now (an iPhone's Keychain while the phone is locked).
        assert_eq!(closed_checks_known_with(&dir, saved_sign_in(Err(()))), Wanted::Unknown);
        // watch.json couldn't be read (protected while the phone is locked): couldn't tell, nothing looked up.
        let _ = std::fs::remove_file(dir.join("watch.json"));
        std::fs::create_dir_all(dir.join("watch.json")).unwrap();
        assert_eq!(closed_checks_known_with(&dir, |_| unreachable!()), Wanted::Unknown);
        assert!(!closed_checks_wanted(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_ledger_that_couldnt_be_opened_is_tried_again_at_its_next_use() {
        let slot = std::sync::Mutex::new(None);
        let tries = std::cell::Cell::new(0);
        let open = |works: bool| {
            tries.set(tries.get() + 1);
            works.then_some("ledger")
        };
        // The first use couldn't open it (a full disk, a locked file): none, and not kept as none.
        assert_eq!(crate::kept_or_opened(&slot, || open(false)), None);
        assert_eq!(crate::kept_or_opened(&slot, || open(true)).as_deref(), Some(&"ledger"));
        // Opened once, it is the one every later use gets: never opened again.
        let kept = crate::kept_or_opened(&slot, || open(true)).unwrap();
        assert_eq!((tries.get(), Arc::strong_count(&kept)), (2, 2));
    }

    /// A saved sign-in for church 1001 in a store of the test's own (never the Keychain).
    struct Saved;
    impl ozzie_native_auth::credentials::CredentialStore for Saved {
        fn put(&self, _: &str, _: &str, _: &[u8]) -> Result<(), ozzie_native_auth::credentials::StoreError> {
            Ok(())
        }
        fn get(&self, _: &str, organization: &str) -> Result<Option<Vec<u8>>, ozzie_native_auth::credentials::StoreError> {
            Ok((organization == "1001").then(|| {
                br#"{"client_id":"fictional-client","organization":"1001","tokens":{"access_token":"fictional-access-0","refresh_token":"fictional-refresh-0","token_type":"bearer","expires_in":7200}}"#.to_vec()
            }))
        }
        fn delete(&self, _: &str, _: &str) -> Result<(), ozzie_native_auth::credentials::StoreError> {
            Ok(())
        }
    }

    #[test]
    fn once_android_takes_the_time_back_no_restore_renewal_lookup_or_read_is_started() {
        // Review 2, L1: a run stopped (Android took its time back, ClosedNative.stop or the worker's bridge stopped before
        // the run began) starts nothing that reaches Planning Center, whatever time is left: a cold wake's restore of
        // the saved sign-in (it renews it) or a renewal cut off part way could sign the person out. Only a renewal already
        // under way finishes.
        let dir = std::env::temp_dir().join(format!("ozzie-closed-stopped-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let consumer = crate::Consumer(
            Arc::new(ozzie_native_auth::connections::Connections::new(
                crate::WORKSPACE_PREFIX,
                None,
                Arc::new(Saved),
                Box::new(|| panic!("Planning Center reached with the run stopped")),
                Box::new(ozzie_native_auth::oauth::system_clock),
            )),
            Arc::default(),
        );
        let settings = json!({ "clientId": "fictional-client", "organization": "1001" });
        let mut reads = Reads { dir: dir.clone(), consumer, settings, stop: Arc::new(AtomicBool::new(true)), read_at: Arc::default(), gave_way: Arc::default() };
        // The saved sign-in is there to restore, with a whole run's time: still not restored.
        assert!(reads.consumer.0.held("1001").is_some());
        assert_eq!(reads.church(240_000), Err(ChurchError::NoTime));
        // No connection decided on, so no renewal started; no plan looked up; no read started.
        assert!(matches!(reads.connection(|_| panic!("decided with the run stopped")), Connection::NoTime));
        assert_eq!(reads.next_plan("1", "2026-11-22", 240_000), Err(()));
        let plan = PlanToRead { service_type_id: "1".into(), plan_id: "2".into(), main: true, kids_team_ids: vec![], form_ids: None, checkins_event_id: None };
        assert!(matches!(reads.read(&plan, 240_000), ReadResult::NotStarted));
        // A read that never began says so in an iPhone's debug note (closed_ios.rs `timing`).
        assert_eq!(reads.read_at.load(Ordering::SeqCst), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_renewal_is_started_only_with_the_time_to_finish_it_and_read_after() {
        // Its lock wait is what is left once the renewal's worst case and a read's start are kept back, at most
        // RENEWAL_WAITS (reviews 1 and 2, M2, M-b).
        let least = RENEWAL_WORST_MS + READ_START_MS;
        assert_eq!(renewal_wait(least - 1), None);
        assert_eq!(renewal_wait(least), Some(Duration::ZERO));
        assert_eq!(renewal_wait(least + 3_000), Some(Duration::from_millis(3_000)));
        assert_eq!(renewal_wait(600_000), Some(RENEWAL_WAITS));
        // An iPhone's whole run (25 s, less the margin) never holds one: such a run ends out of time, renewing nothing.
        assert_eq!(renewal_wait(25_000 - closed_run::MARGIN_MS), None);
    }

    #[test]
    fn on_screen_with_nothing_to_check_or_stopped_nothing_is_touched() {
        let dir = std::env::temp_dir().join(format!("ozzie-on-screen-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // No watch.json (nothing set up, so checks while closed have nothing to check): no sign-in looked at, nothing
        // renewed, nothing written.
        assert_eq!(on_screen(&dir, &AtomicBool::new(false)), OnScreen::NotWanted);
        // Ozzie left the screen before it began: nothing at all.
        assert_eq!(on_screen(&dir, &AtomicBool::new(true)), OnScreen::NotWanted);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(
            [OnScreen::NotWanted, OnScreen::Fresh, OnScreen::Renewed, OnScreen::NotRenewed].map(|c| c.word()),
            ["not-wanted", "fresh", "renewed", "not-renewed"]
        );
        // A sign-in renewed while Ozzie is on screen keeps the runs after it reading for at least an hour and a half,
        // and renewing it then is never the 10 minutes a read renews within.
        const { assert!(RENEW_ON_SCREEN_MS >= 90 * 60_000 && RENEW_ON_SCREEN_MS < 2 * 60 * 60_000) };
        const { assert!(RENEW_ON_SCREEN_MS > ozzie_native_auth::oauth::RENEW_BEFORE_MS) };
    }

    #[test]
    fn the_iphones_engine_test_answers_its_known_case_byte_for_byte_in_javascriptcore() {
        let (Ok(bundle), Ok(cases)) = (std::fs::read_to_string(BUNDLE), std::fs::read_to_string(CASES)) else {
            eprintln!("Skipping the engine's known case: no engine built (pnpm build:engine)");
            return;
        };
        let cases: Value = serde_json::from_str(&cases).unwrap();
        let known = &cases["cases"][0];
        // As build.rs writes it for an iPhone.
        let probe = json!({ "input": known["input"], "output": known["output"] }).to_string();
        let mut engine = script_engine::load(&bundle).unwrap();
        assert!(answers_known_case(engine.as_mut(), &probe));
        // Any other answer, or no probe at all, fails the test: the run then starts nothing.
        let changed = json!({ "input": known["input"], "output": format!("{} ", known["output"].as_str().unwrap()) }).to_string();
        assert!(!answers_known_case(engine.as_mut(), &changed));
        for broken in ["", "{}", "not json", r#"{"input": 1, "output": 2}"#] {
            assert!(!answers_known_case(engine.as_mut(), broken), "{broken}");
        }
        // The engine that answered the probe still answers a run's calls afterwards.
        assert!(answers_known_case(engine.as_mut(), &probe));
    }

    #[test]
    fn a_read_starts_only_with_the_time_its_identity_check_can_take_and_renews_only_with_the_time_for_both() {
        // No renewal due: a read needs its identity check's worst case and a read (review 2, M-b).
        assert_eq!(read_step(false, READ_START_MS - 1), Step::NoTime);
        assert_eq!(read_step(false, READ_START_MS), Step::Go);
        // A renewal due: started only with the time for it and the read after it.
        assert_eq!(read_step(true, READ_START_MS), Step::NoTime);
        assert_eq!(read_step(true, RENEWAL_WORST_MS + READ_START_MS - 1), Step::NoTime);
        assert_eq!(read_step(true, RENEWAL_WORST_MS + READ_START_MS + 500), Step::Renew(Duration::from_millis(500)));
        // The next plan's lookup: two identity checks and pages.
        assert_eq!(lookup_step(false, closed_run::NEXT_PLAN_MS - 1), Step::NoTime);
        assert_eq!(lookup_step(false, closed_run::NEXT_PLAN_MS), Step::Go);
        assert_eq!(lookup_step(true, closed_run::NEXT_PLAN_MS), Step::NoTime);
    }

    #[test]
    fn restoring_a_saved_sign_in_that_couldnt_reach_planning_center_is_cant_connect() {
        // Review 2, L1: offline at a cold start is can't connect, not "not set up".
        assert_eq!(restore_unreachable(&Err(AuthError::ProviderFailure)), Some(json!({ "sign-in-not-renewed": "provider-failure" })));
        // Planning Center answered (a refused or revoked sign-in), or the phone said no: not can't connect.
        for error in [AuthError::InvalidToken, AuthError::Busy, AuthError::Cancelled, AuthError::OrganizationUnverified] {
            assert_eq!(restore_unreachable(&Err(error)), None);
        }
    }

    #[test]
    fn a_renewal_that_couldnt_reach_planning_center_is_cant_connect() {
        let connect = |error: ConsumerError| match failed_before_reading(&error) {
            ReadResult::Failed { connect, error } => (connect, error),
            _ => panic!("not a failure"),
        };
        assert_eq!(connect(ConsumerError::SignInNotRenewed("provider-failure")), (true, json!({ "sign-in-not-renewed": "provider-failure" })));
        assert!(connect(ConsumerError::SignInNotRenewed("timeout")).0);
        // Planning Center answered, or the phone itself said no: a failure like any other.
        for reason in ["invalid-credentials", "locked", "denied", "busy", "cancelled"] {
            assert!(!connect(ConsumerError::SignInNotRenewed(reason)).0, "{reason}");
        }
        assert!(!connect(ConsumerError::NotConnected).0);
    }
}

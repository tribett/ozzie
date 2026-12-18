//! Checks while Ozzie is closed on an iPhone or iPad (docs/planning/mobile-checks-while-closed.md 2.6 and 2.7, slice 5;
//! owner decision 2026-12-08), Rust's half. Swift's half is in Ozzie's own plugin
//! (plugins/cards/ios/Sources/OzzieCards/ClosedChecks.swift), reached through `tauri_plugin_ozzie_cards::closed`:
//!
//! - **The runs.** iOS wakes Ozzie for a background refresh (about 30 seconds, when iOS chooses) and, now and then,
//!   for a longer run while the phone charges (usually overnight). Each is `closed_check_opening`, as Android's run is,
//!   with the app data folder, JavaScriptCore and Ozzie's own engine (built in, its hash checked when the app is built:
//!   build.rs), tested on one known case when the run first needs it, and Ozzie's own notices. Its own time: 25 seconds
//!   for a refresh (`REFRESH_MS`), 4 minutes for the longer run (`OVERNIGHT_MS`), which has the time to restore or
//!   renew the sign-in and to look up the next plan, each counted from when iOS handed the task over (`time_left`). iOS
//!   taking the time back sets that wake's own stop, as Android's does (`TaskStop`, by launch, so a stop before the run
//!   began is never lost). Before each run, beside it, the woken wake is asked for again at the interval
//!   (`before_run`); after the run, as Ozzie leaves the screen and when Keeping watch changes, the next of both (`ask`,
//!   `wake_times`): the refresh in place of the one iOS holds, the longer run only when iOS holds none or a later one
//!   (`asks_again`); cancelled only when Keeping watch has them off or there is nothing to check, never at a wake. A
//!   longer run that begins while a refresh runs asks it to give way and waits for it (`TaskStop::give_way`): the refresh
//!   starts nothing more, ends busy writing nothing if it hadn't read yet, and keeps a read under way.
//!   Every renewal or restore of the sign-in runs with time asked of iOS (main.rs `renewal_hold`).
//! - **While Ozzie is on screen** (`shown`: as it opens or comes back, and every five minutes while it stays): the page
//!   told (it waits for this on a launch; App.tsx), then, while Keeping watch has checks on, closed_check.rs
//!   `on_screen`, the sign-in renewed once it runs out within an hour and a half (owner decision 2026-12-08), so the
//!   runs after it find it fresh. Ozzie leaving the screen stops one not yet started. One at a time.
//! - **As Ozzie leaves the screen** (`left`): iOS asked for the next wakes from the page's latest schedule. Nothing
//!   else: the 30 seconds iOS gives then never hold a renewal (32 s), so none is started then.
//! - **Keeping watch's commands** (closed_android.rs answers for both phones): whether iOS is asked to wake Ozzie;
//!   whether Ozzie may show notices, asking only when the person presses the button for it; Settings' Notifications.
//! - **Notices**, a run's and the page's own (main.rs `notify_sunday_attention`, always_on.rs `notify_ozzie`): Ozzie's
//!   own, titled "Ozzie", one of the fixed sentences, shown only while the person allows them; a tapped one opens Today.
//!
//! Planning Center is the only thing a run reaches, read only. Nothing here logs; a debug build's notes (never a
//! release's) say how a run, a renewal on screen or a leaving went in closed words and timings, never a value.
// Its decisions are tested on the Mac; the rest is the iPhone's alone.
#![cfg_attr(not(target_os = "ios"), allow(dead_code))]
use crate::closed_check::Wanted;
use ozzie_native_auth::closed_run::{RunEnd, SCHEDULE};
use ozzie_native_auth::phone_schedule::{iso_ms, Schedule};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

/// A refresh's own time: iOS gives "up to 30 seconds", and the run stops itself at 25 (design 2.6).
pub const REFRESH_MS: u64 = 25_000;
/// The longer run's own time, while the phone charges: Android's 4 minutes (ClosedCheckWorker.DEADLINE_MS). It holds
/// restoring or renewing the sign-in, the next plan's lookup and the longest read; iOS ending it sooner (the phone
/// unplugged or picked up) stops it as Android's stop does.
pub const OVERNIGHT_MS: u64 = 240_000;
/// The soonest iOS is asked to wake Ozzie again (the shortest Android's WorkManager allows too).
pub const SOONEST_MS: u64 = 15 * 60_000;
/// How long after the refresh's time iOS is asked for the longer run's: the two never asked for at once, so a refresh
/// never takes the turn the longer run would read with (review round 1, N2).
pub const OVERNIGHT_AFTER_MS: u64 = 15 * 60_000;
/// Where Keeping watch's choice is kept, in the app data folder: "on <minutes>" or "off".
const KEPT: &str = "closed-checks";

/// A run's own time, by its wake as Swift names it: 0 the refresh, 1 the longer run. None for any other.
pub fn deadline(wake: u8) -> Option<u64> {
    match wake {
        0 => Some(REFRESH_MS),
        1 => Some(OVERNIGHT_MS),
        _ => None,
    }
}

/// What is left of a run's own time (`deadline`), counted from when iOS handed Ozzie the task (`handed_ms`: Swift's
/// clock in the launch handler), not from when the run began; a clock set back meanwhile counts as no time spent
/// (review round 1, N5). None for any other wake.
pub fn time_left(wake: u8, handed_ms: u64, now_ms: u64) -> Option<u64> {
    Some(deadline(wake)?.saturating_sub(now_ms.saturating_sub(handed_ms)))
}

/// How a run's time went, for a debug build's note: when the run began, and when its first read began, after iOS
/// handed Ozzie the task (`read_at` 0: none began). Timings only, never a value.
pub fn timing(handed_ms: u64, started_ms: u64, read_at_ms: u64) -> String {
    let after = |ms: u64| ms.saturating_sub(handed_ms);
    let read = if read_at_ms == 0 { "no read".to_owned() } else { format!("first read after {} ms", after(read_at_ms)) };
    format!("began after {} ms, {read}", after(started_ms))
}

/// When iOS is asked to wake Ozzie next (milliseconds since 1970): the schedule's next check (watch.json's
/// `next_run_at`), no sooner than `SOONEST_MS` from now and no later than the person's interval (at least an hour, as
/// Android's). With none saved, the interval from now.
pub fn next_wake(next_run_at: Option<&str>, interval_minutes: i64, now_ms: u64) -> u64 {
    let soonest = now_ms + SOONEST_MS;
    let latest = now_ms + interval_minutes.max(60) as u64 * 60_000;
    next_run_at.and_then(iso_ms).map_or(latest, |at| (at.max(0) as u64).clamp(soonest, latest))
}

/// The times iOS is asked for, from `next_wake`'s: the refresh's, then the longer run's `OVERNIGHT_AFTER_MS` later.
pub fn wake_times(at: u64) -> (u64, u64) {
    (at, at + OVERNIGHT_AFTER_MS)
}

/// Whether a run was a refresh that started nothing: its time ran out before anything began (core's "nothing started":
/// no sign-in in use in this process, and restoring the saved one takes longer than a refresh has; or a renewal due
/// that it can't hold), so it read nothing.
pub fn started_nothing(wake: u8, end: &RunEnd, read_at_ms: u64) -> bool {
    wake == 0 && read_at_ms == 0 && matches!(end, RunEnd::Ran { outcome, .. } if outcome == "interrupted")
}
/// The times iOS is asked for, from `ask`'s: `wake_times`, except after a refresh that started nothing. Its next
/// refresh is then at the interval from now (as `before_run` asked): the schedule's next check stays overdue after it,
/// so it would bring a refresh every 15 minutes, each again starting nothing, for as long as Ozzie stays closed (review
/// round 4, A). The longer run, which can restore the sign-in, as always. Where the interval would bring the two within
/// 15 minutes of each other (`ask`'s time within half an hour of the interval, not an overdue check's), as
/// `wake_times`.
pub fn times_after(at: u64, started_nothing: bool, keeping: Keeping, now_ms: u64) -> (u64, u64) {
    let (refresh, overnight) = wake_times(at);
    let interval = if let Keeping::On(interval) = keeping { interval } else { 60 };
    let later = next_wake(None, interval, now_ms);
    if started_nothing && later.abs_diff(overnight) >= OVERNIGHT_AFTER_MS { (later, overnight) } else { (refresh, overnight) }
}

/// Keeping watch's choice as kept.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Keeping {
    /// On, with the person's interval in minutes.
    On(i64),
    /// Off, never chosen, or not what Ozzie writes.
    Off,
    /// Couldn't be read just now: never taken for off (review round 1, N7).
    Unknown,
}
fn keeping(dir: &Path) -> Keeping {
    match std::fs::read_to_string(dir.join(KEPT)) {
        Ok(text) => text
            .trim()
            .strip_prefix("on ")
            .and_then(|m| m.parse().ok())
            .filter(|m| (1..=10_080).contains(m))
            .map_or(Keeping::Off, Keeping::On),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Keeping::Off,
        Err(_) => Keeping::Unknown,
    }
}
fn keep(dir: &Path, on: bool, interval_minutes: u32) -> bool {
    let text = if on { format!("on {}\n", interval_minutes.clamp(1, 10_080)) } else { "off\n".into() };
    std::fs::create_dir_all(dir).and_then(|()| std::fs::write(dir.join(KEPT), text)).is_ok()
}

/// When iOS is asked: as Ozzie leaves the screen or Keeping watch changes (`Now`), or before and after a wake.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum When {
    Now,
    AfterWake,
}
/// What iOS is asked for both wakes.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Ask {
    /// A wake no earlier than this (`next_wake`).
    At(u64),
    /// No more wakes.
    Cancel,
    /// Nothing asked: what iOS holds stays as it is.
    Keep,
}

/// What iOS is asked (review round 1, N7). Cancelled only when Keeping watch turned checks while closed off or there
/// is nothing to check (nothing set up, paused, signed out); when either couldn't be read just now (the phone locked),
/// what iOS holds stays. A wake never cancels, as Android's never does: the next one at the interval, to find what
/// changed by then. `wanted` is asked only while Keeping watch has checks on (it reads the Keychain).
pub fn ask(when: When, keeping: Keeping, wanted: impl FnOnce() -> Wanted, next_run_at: Option<&str>, now_ms: u64) -> Ask {
    match (when, keeping) {
        // Keeping watch cancelled them as it turned them off.
        (When::Now, Keeping::Off) => Ask::Cancel,
        (When::AfterWake, Keeping::Off) | (When::Now, Keeping::Unknown) => Ask::Keep,
        (When::AfterWake, Keeping::Unknown) => Ask::At(next_wake(None, 60, now_ms)),
        (when, Keeping::On(interval)) => match (when, wanted()) {
            (_, Wanted::Yes) => Ask::At(next_wake(next_run_at, interval, now_ms)),
            (When::Now, Wanted::Nothing) => Ask::Cancel,
            (When::Now, Wanted::Unknown) => Ask::Keep,
            (When::AfterWake, Wanted::Nothing | Wanted::Unknown) => Ask::At(next_wake(None, interval, now_ms)),
        },
    }
}

/// The schedule's next check (watch.json's `next_run_at`), when there is one to read.
fn next_run_at(dir: &Path) -> Option<String> {
    let snapshot = ozzie_native_auth::watch_file::read(dir).ok()?;
    let schedule = serde_json::from_str::<Schedule>(&snapshot.entries.get(SCHEDULE)?.value).ok()?;
    schedule.next_run_at
}

/// A request iOS holds for one wake: none, one no earlier than this (milliseconds since 1970), or couldn't tell.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Pending {
    None,
    At(u64),
    Unknown,
}
/// Swift's answer: seconds since 1970; 0 none; less than 0 couldn't tell.
pub fn pending_of(seconds: f64) -> Pending {
    if seconds.is_nan() || seconds < 0.0 {
        Pending::Unknown
    } else if seconds == 0.0 {
        Pending::None
    } else {
        Pending::At((seconds * 1000.0) as u64)
    }
}
/// Whether iOS is asked again for the longer run: only when it holds none for it, or the new time is sooner. Asking
/// again replaces the request and its earliest time, so asking for a later one each time Ozzie leaves the screen would
/// put the longer run off night after night (review round 1, N8). Couldn't tell: asked.
pub fn needs_asking(pending: Pending, at_ms: u64) -> bool {
    match pending {
        Pending::At(held) => at_ms < held,
        Pending::None | Pending::Unknown => true,
    }
}
/// Whether iOS is asked again for `wake` at `at_ms`: the refresh always, in place of the one it holds (iOS decides
/// when anyway, and one held sooner than the schedule's next check would only wake Ozzie to find nothing due; review
/// round 2, R1), so `held`, iOS's list, isn't even looked at for it; the longer run only as `needs_asking` says.
pub fn asks_again(wake: u8, held: impl FnOnce() -> Pending, at_ms: u64) -> bool {
    wake == 0 || needs_asking(held(), at_ms)
}
/// Before a run, the woken wake's next time (`wake_times` of the interval from now), asked for at once whatever iOS
/// held, since iOS used that request up launching it: a run cut off still leaves a next one, and the ask after the run
/// brings it sooner (review round 2, R1). Keeping watch only, never the Keychain or iOS's list, so the run's own time
/// is hardly touched. None when Keeping watch has checks while closed off (it cancelled them then), or another wake.
pub fn before_run(keeping: Keeping, wake: u8, now_ms: u64) -> Option<u64> {
    let interval = match keeping {
        Keeping::On(interval) => interval,
        Keeping::Unknown => 60,
        Keeping::Off => return None,
    };
    let (refresh, overnight) = wake_times(next_wake(None, interval, now_ms));
    match wake {
        0 => Some(refresh),
        1 => Some(overnight),
        _ => None,
    }
}

/// One renewal on screen at a time: `begin` gives the turn, or None while one is under way. The turn ends when it is
/// dropped, as a renewal that panicked unwinds too, so none ever leaves the next one waiting.
pub(crate) struct OneAtATime(AtomicBool);
impl OneAtATime {
    pub(crate) const fn new() -> Self {
        Self(AtomicBool::new(false))
    }
    pub(crate) fn begin(&self) -> Option<Turn<'_>> {
        (!self.0.swap(true, Ordering::SeqCst)).then_some(Turn(&self.0))
    }
}
pub(crate) struct Turn<'a>(&'a AtomicBool);
impl Drop for Turn<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// A run's three flags: `stop`, set by iOS taking its time back or by the run's own deadline (nothing more starts, a read
/// under way stops at its next page); `expired`, set only by iOS, which alone refuses the run's notice (Android's
/// `limit.tell()`; review round 1, N9); and `gave_way`, set when the longer run wakes while this refresh runs
/// (`give_way`): nothing more starts, a refresh that hasn't read yet ends busy and writes nothing, and a read under way
/// finishes and is kept (core closed_run.rs `ClosedReads::gave_way`; review round 3, N3).
#[derive(Clone)]
pub struct Stops {
    pub stop: Arc<AtomicBool>,
    pub expired: Arc<AtomicBool>,
    pub gave_way: Arc<AtomicBool>,
}
/// Launch `.1`'s run under way until this is dropped, a panic part way included, so a wake is never left marked under
/// way for good (review round 3, N1).
pub struct UnderWay<'a>(&'a TaskStop, u64);
impl Drop for UnderWay<'_> {
    fn drop(&mut self) {
        self.0.end(self.1);
    }
}
/// One wake's stop (review round 1, N2 and N4): each wake has its own, so a refresh never clears or sets the longer
/// run's. Swift names each launch (`task`, its count of them), so iOS taking the time back before the run put its own
/// stop in place is never lost: the run begins stopped.
pub struct TaskStop(Mutex<TaskSlot>);
struct TaskSlot {
    running: Option<(u64, Stops)>,
    /// The last launch iOS took the time back from (0: none).
    expired: u64,
}
impl TaskStop {
    pub const fn new() -> Self {
        Self(Mutex::new(TaskSlot { running: None, expired: 0 }))
    }
    fn slot(&self) -> MutexGuard<'_, TaskSlot> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
    /// Launch `task`'s run begins: its flags, `stop` and `expired` set already when iOS took its time back before now, and
    /// what keeps it under way until dropped.
    pub fn begin(&self, task: u64) -> (Stops, UnderWay<'_>) {
        let mut slot = self.slot();
        let gone = task != 0 && slot.expired == task;
        let stops = Stops { stop: Arc::new(AtomicBool::new(gone)), expired: Arc::new(AtomicBool::new(gone)), gave_way: Arc::default() };
        slot.running = Some((task, stops.clone()));
        (stops, UnderWay(self, task))
    }
    /// Launch `task`'s run ended (its `UnderWay` dropped): cleared only while it is still the one running.
    fn end(&self, task: u64) {
        let mut slot = self.slot();
        if slot.running.as_ref().is_some_and(|(running, _)| *running == task) {
            slot.running = None;
        }
    }
    /// iOS took launch `task`'s time back: its run stops, now or as it begins.
    pub fn expire(&self, task: u64) {
        let mut slot = self.slot();
        slot.expired = task;
        if let Some((running, stops)) = slot.running.as_ref()
            && *running == task
        {
            stops.stop.store(true, Ordering::SeqCst);
            stops.expired.store(true, Ordering::SeqCst);
        }
    }
    /// Whether a run of this wake is under way.
    pub fn running(&self) -> bool {
        self.slot().running.is_some()
    }
    /// The run of this wake under way is asked to give way (it starts nothing more; a read under way finishes and is kept;
    /// one that hasn't read yet ends busy and writes nothing, never "ran out of time"), then this waits up to `within` for
    /// it to end. True once none is under way. The longer run asks so, rather than find a refresh holding the turn and
    /// lose the night's run (review round 2, R2; round 3, N3).
    pub fn give_way(&self, within: std::time::Duration) -> bool {
        if let Some((_, stops)) = self.slot().running.as_ref() {
            stops.gave_way.store(true, Ordering::SeqCst);
        }
        let began = std::time::Instant::now();
        while self.running() {
            if began.elapsed() >= within {
                return false;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        true
    }
}

/// Swift's answer about notices, as Keeping watch's words.
pub fn notices_word(state: u8) -> &'static str {
    match state {
        0 => "granted",
        1 => "prompt",
        2 => "denied",
        _ => "unknown",
    }
}

/// Swift's answer about Background App Refresh for Ozzie, as Keeping watch's words (owner decision 2026-12-09, item 7):
/// "off" (off for Ozzie, or every app, or not allowed it), "low-power" (Low Power Mode turns it off for every app for now;
/// How often says Ozzie waits then), "on", or "unknown".
pub fn refresh_word(state: u8) -> &'static str {
    match state {
        0 => "on",
        1 => "off",
        2 => "low-power",
        _ => "unknown",
    }
}

/// Keeping watch's word after a sync: `on` the person's wish, `answer` what asking iOS came to (`reschedule`), `refresh`
/// Background App Refresh's word, read only when checks while closed are wanted on. "refresh" whenever it is off then,
/// whatever iOS answered (a wake held from before isn't run while it is off); "on" once iOS took the wakes, "off" once
/// they are cancelled; "unknown" otherwise (Low Power Mode, a simulator, nothing to check, couldn't tell; review
/// round 1, N7).
pub fn closed_word(on: bool, answer: &str, refresh: impl FnOnce() -> &'static str) -> &'static str {
    match (on, answer) {
        (true, _) if refresh() == "off" => "refresh",
        (true, "asked") => "on",
        (false, "cancelled") => "off",
        _ => "unknown",
    }
}

#[cfg(target_os = "ios")]
pub use ios::*;

#[cfg(target_os = "ios")]
mod ios {
    use super::{ask, asks_again, before_run, closed_word, keep, keeping, next_run_at, notices_word, pending_of, refresh_word, started_nothing, time_left};
    use super::{timing, times_after};
    use super::{Ask, Keeping, OneAtATime, Stops, TaskStop, When, REFRESH_MS};
    use crate::closed_android::{page_notice_shown, words, RunStop};
    use crate::closed_check;
    use ozzie_native_auth::closed_run::{Device, Notifier, RunEnd};
    use ozzie_native_auth::phone_notice::Line;
    use ozzie_native_auth::script_engine::{self, ScriptEngine, ScriptError};
    use ozzie_native_auth::sunday_check::unix_ms;
    use std::ffi::{c_char, CStr};
    use std::panic::{catch_unwind, AssertUnwindSafe};
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::{Arc, Mutex, OnceLock, PoisonError};
    use tauri::{Emitter, Manager};
    use tauri_plugin_ozzie_cards::closed;

    /// Ozzie's engine, built in: build.rs copies engine/dist-engine's engine beside the build and checks that copy's
    /// hash against engine/engine.sha256, so these are the bytes checked. And its known case.
    const ENGINE: &str = include_str!(concat!(env!("OUT_DIR"), "/ozzie-engine.js"));
    const PROBE: &str = include_str!(concat!(env!("OUT_DIR"), "/engine-probe.json"));

    /// The app data folder, and whether this is an iPad, found at start on the main thread.
    static DIR: OnceLock<(PathBuf, bool)> = OnceLock::new();
    /// Each wake's stop (0 the refresh, 1 the longer run), and a renewal's while on screen (Ozzie left the screen, or iOS
    /// took back the time held for it).
    static RUN_STOPS: [TaskStop; 2] = [TaskStop::new(), TaskStop::new()];
    static SHOWN_STOP: RunStop = RunStop::new();
    /// A renewal while on screen is under way: another call meanwhile (the timer and a return at once) does nothing.
    static RENEWING: OneAtATime = OneAtATime::new();
    /// iOS asked one way at a time: before and after a run, as Ozzie leaves the screen, and Keeping watch's.
    static ASKING: Mutex<()> = Mutex::new(());
    /// The app, for a tapped notice and for telling the page Ozzie is on screen.
    static OPENED: Mutex<Option<tauri::AppHandle>> = Mutex::new(None);

    /// At start, on the main thread, while iOS is still launching Ozzie (tao runs Tauri's setup inside
    /// `didFinishLaunching`): the launch handlers and the notices' handler, which Apple wants in place by then.
    pub fn setup(app: &tauri::App) {
        if let Ok(dir) = app.path().app_data_dir() {
            let _ = DIR.set((dir, closed::on_ipad()));
        }
        if let Ok(mut opened) = OPENED.lock() {
            *opened = Some(app.handle().clone());
        }
        closed::setup(run, shown, left, stop, opened);
        #[cfg(debug_assertions)]
        run_check(app);
    }

    fn folder() -> Option<&'static (PathBuf, bool)> {
        DIR.get()
    }

    /// Asks iOS (`ask`) for both wakes: the refresh in place of the one it holds, the longer run only when it holds none
    /// or a later one (`asks_again`); after a refresh that started nothing, the next refresh at the interval
    /// (`times_after`). Never on the main thread: Swift waits for iOS's list of what it holds. In closed words:
    /// "asked", "refused" (iOS refused either: Background App Refresh off for Ozzie, Low Power Mode, a simulator),
    /// "cancelled", "kept" (nothing asked).
    fn reschedule(dir: &Path, when: When, started_nothing: bool) -> &'static str {
        let _one = ASKING.lock().unwrap_or_else(PoisonError::into_inner);
        let now = unix_ms();
        let kept = keeping(dir);
        match ask(when, kept, || closed_check::closed_checks_known(dir), next_run_at(dir).as_deref(), now) {
            Ask::At(at) => {
                let (refresh, overnight) = times_after(at, started_nothing, kept, now);
                let asked = [(0, refresh), (1, overnight)]
                    .map(|(wake, at)| !asks_again(wake, || pending_of(closed::pending(wake)), at) || closed::submit(wake, at));
                if asked == [true, true] { "asked" } else { "refused" }
            }
            Ask::Cancel => {
                closed::cancel();
                "cancelled"
            }
            Ask::Keep => "kept",
        }
    }

    /// Before a run, beside it: the woken wake asked for again at once (`before_run`), whatever iOS held for it.
    fn ask_before(dir: &Path, wake: u8) {
        let _one = ASKING.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(at) = before_run(keeping(dir), wake, unix_ms()) {
            closed::submit(wake, at);
        }
    }

    struct Engine;
    impl Engine {
        /// JavaScriptCore with Ozzie's engine, tested on its known case first.
        fn open() -> Result<Box<dyn ScriptEngine>, ScriptError> {
            let mut engine = script_engine::load(ENGINE)?;
            if closed_check::answers_known_case(engine.as_mut(), PROBE) { Ok(engine) } else { Err(ScriptError::Unavailable) }
        }
    }

    /// A run's notice: Ozzie's own, on this phone alone, never once iOS took the run's time back (what it told might
    /// not be written then, and would be told again). The run's own deadline never refuses it (`Stops::expired`).
    struct Notices(Arc<AtomicBool>);
    impl Notifier for Notices {
        fn notify(&mut self, line: Line, _local_only: bool) -> bool {
            !self.0.load(Ordering::SeqCst) && closed::show_notice(crate::SUNDAY_NOTICE_TITLE, line.text())
        }
    }

    /// One run, start to end, and when its first read began (0: none).
    fn run_now(dir: &Path, ipad: bool, zone: &str, left_ms: u64, stops: Stops) -> (RunEnd, u64) {
        let device = if ipad { Device::IPad } else { Device::IPhone };
        let mut notices = Notices(stops.expired);
        let read_at = Arc::new(AtomicU64::new(0));
        let end = closed_check::closed_check_opening(dir, Engine::open, device, zone, left_ms, &mut notices, stops.stop, stops.gave_way, read_at.clone());
        (end, read_at.load(Ordering::SeqCst))
    }

    /// iOS woke Ozzie (Swift's thread for the run; `task` names this launch, `handed_ms` when iOS handed it over): this
    /// wake's stop put in place first; this wake asked for again beside the run, on a thread of its own, so a run cut
    /// off still leaves a next one and the run's time isn't spent on it (review round 2, R1); the run unless Ozzie is on
    /// screen (the page checks itself then) or, for a refresh, while the longer run is under way (it reads; review round
    /// 1, N2), with what is left of its time since it was handed over, the longer run first asking a refresh under way to
    /// give way and waiting for it (R2; round 3, N3); this wake's run ended, then both wakes asked for from what it left.
    extern "C" fn run(wake: u8, on_screen: bool, zone: *const c_char, task: u64, handed_ms: u64) -> bool {
        catch_unwind(AssertUnwindSafe(|| {
            let (Some((dir, ipad)), Some(stops)) = (folder(), RUN_STOPS.get(usize::from(wake))) else { return false };
            // Before anything else, so iOS taking the time back meanwhile is never lost (review round 1, N4); under way until
            // `under_way` is dropped, even by a panic part way (review round 3, N1).
            let (taken, under_way) = stops.begin(task);
            let asking = std::thread::spawn(move || ask_before(dir, wake));
            let ended = if on_screen {
                None
            } else if wake == 0 && RUN_STOPS[1].running() {
                Some(("longer run under way".to_owned(), false))
            } else {
                // The night's run never finds a refresh holding the turn: it gives way, and this waits for it, at most a
                // refresh's own time (review round 2, R2; round 3, N3).
                if wake == 1 {
                    RUN_STOPS[0].give_way(std::time::Duration::from_millis(REFRESH_MS));
                }
                // SAFETY: Swift's NUL-terminated copy of the phone's zone, alive for this call.
                let zone = if zone.is_null() { String::new() } else { unsafe { CStr::from_ptr(zone) }.to_string_lossy().into_owned() };
                let started = unix_ms();
                let left_ms = time_left(wake, handed_ms, started).unwrap_or(0);
                let (end, read_at) = run_now(dir, *ipad, &zone, left_ms, taken);
                // In closed words (never shown, never logged).
                Some((format!("{}; {}", words(&end), timing(handed_ms, started, read_at)), started_nothing(wake, &end, read_at)))
            };
            drop(under_way);
            let _ = asking.join();
            let Some((ended, started_nothing)) = ended else { return true };
            reschedule(dir, When::AfterWake, started_nothing);
            note(dir, "closed-run.txt", &ended);
            !ended.starts_with("unavailable")
        }))
        .unwrap_or(false)
    }

    /// Ozzie is on screen (Swift's thread, with time held for it): the page told (it waits for this before it checks the
    /// saved sign-in or starts its checks; App.tsx, review round 1, N1), then, only while Keeping watch has checks while
    /// closed on (review round 1, N10), the sign-in kept fresh for the checks while Ozzie is closed after it. One at a
    /// time.
    extern "C" fn shown() {
        let _ = catch_unwind(AssertUnwindSafe(|| {
            if let Ok(opened) = OPENED.lock()
                && let Some(app) = opened.as_ref()
            {
                let _ = app.emit("ozzie:on-screen", ());
            }
            let Some((dir, _)) = folder() else { return };
            if !matches!(keeping(dir), Keeping::On(_)) {
                note(dir, "closed-shown.txt", "off");
                return;
            }
            let Some(_turn) = RENEWING.begin() else { return };
            let stop = Arc::new(AtomicBool::new(false));
            SHOWN_STOP.register(&stop);
            // Left the screen before the stop was in place: as if stopped then. Holding nothing while Swift asks.
            if !closed::on_screen() {
                stop.store(true, Ordering::SeqCst);
            }
            let shown = closed_check::on_screen(dir, &stop);
            SHOWN_STOP.end(&stop);
            note(dir, "closed-shown.txt", shown.word());
        }));
    }

    /// Ozzie left the screen (Swift's thread, with time held for it): iOS asked for the next wakes from the page's latest
    /// schedule.
    extern "C" fn left() {
        let _ = catch_unwind(AssertUnwindSafe(|| {
            let Some((dir, _)) = folder() else { return };
            note(dir, "closed-left.txt", reschedule(dir, When::Now, false));
        }));
    }

    /// What is under way starts nothing more. 0 or 1: iOS took that wake's time back, from launch `task`; any other: a
    /// renewal while on screen (Ozzie left the screen, or iOS took back the time held for it).
    extern "C" fn stop(kind: u8, task: u64) {
        let _ = catch_unwind(|| match RUN_STOPS.get(usize::from(kind)) {
            Some(stops) => stops.expire(task),
            None => SHOWN_STOP.stop(),
        });
    }

    /// A notice was tapped: Today opens, at once when the page is there, else when it loads (as Android's).
    extern "C" fn opened() {
        let _ = catch_unwind(|| {
            let Ok(opened) = OPENED.lock() else { return };
            if let Some(app) = opened.as_ref() {
                crate::shortcuts::keep_opened_page(app, "today");
                let _ = app.emit("ozzie:open-page", ());
            }
        });
    }

    /// Keeping watch: kept, then iOS asked for the next wakes, or for none (`closed_word`). "on" only once iOS took them
    /// (or holds sooner ones), "off" once they are cancelled, "refresh" when Background App Refresh is off for Ozzie
    /// (owner decision 2026-12-09, item 7; read after asking, outside `ASKING`); "unknown" otherwise: iOS refused (Low
    /// Power Mode, a simulator), nothing to check, or couldn't tell (review round 1, N7).
    pub fn sync(dir: Option<PathBuf>, on: bool, interval_minutes: u32) -> &'static str {
        let Some(dir) = dir else { return "unknown" };
        if !keep(&dir, on, interval_minutes) {
            return "unknown";
        }
        closed_word(on, reschedule(&dir, When::Now, false), refresh_state)
    }

    /// Whether Background App Refresh is off for Ozzie now (`refresh_word`), read by Swift on the main thread. Never call
    /// it on the main thread holding anything the main thread waits for.
    pub fn refresh_state() -> &'static str {
        refresh_word(closed::refresh_state())
    }

    /// Ozzie's page in Settings, where its Background App Refresh is (Keeping watch's "Open Settings").
    pub fn open_refresh_settings() -> bool {
        closed::open_settings()
    }

    pub fn notices(ask: bool) -> &'static str {
        notices_word(if ask { closed::notices_ask() } else { closed::notices_state() })
    }

    pub fn open_settings() -> bool {
        closed::open_notice_settings()
    }

    /// One of the page's own notices (main.rs `notify_sunday_attention`, always_on.rs `notify_ozzie`, each on a blocking
    /// thread: it waits for iOS): Ozzie's own, as a run's, shown only while the person allows them; counted as shown only
    /// when iOS took it.
    pub fn show_notice(title: &str, text: &str) -> Result<(), &'static str> {
        page_notice_shown(Some(closed::show_notice(title, text)))
    }

    /// Debug builds only (a release never writes it): how the last run, renewal on screen or leaving went, in closed
    /// words and timings, beside the app's data, so a simulator test can see it.
    fn note(dir: &Path, name: &str, words: &str) {
        #[cfg(debug_assertions)]
        let _ = std::fs::write(dir.join(name), format!("{words}\n"));
        #[cfg(not(debug_assertions))]
        let _ = (dir, name, words);
    }

    /// Debug builds only, never a release: a run as iOS would start it, when a file named `closed-run.request` is in
    /// the app's data folder (put there with simctl; its text: the wake, 0 or 1, and a time zone). The simulator can't
    /// wake an app for a background task, so this is how a run is tried there; it answers in `closed-run.txt`.
    #[cfg(debug_assertions)]
    fn run_check(app: &tauri::App) {
        let Ok(dir) = app.path().app_data_dir() else { return };
        let Ok(asked) = std::fs::read_to_string(dir.join("closed-run.request")) else { return };
        let _ = std::fs::remove_file(dir.join("closed-run.request"));
        let mut parts = asked.split_whitespace();
        let wake = parts.next().and_then(|w| w.parse().ok()).unwrap_or(0);
        let zone = std::ffi::CString::new(parts.next().unwrap_or("UTC")).unwrap_or_default();
        // On a stack as large as a real wake's (Swift's `onThread`; review round 4, C).
        let _ = std::thread::Builder::new().stack_size(8 << 20).spawn(move || run(wake, false, zone.as_ptr(), 0, unix_ms()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_refresh_stops_itself_at_25_seconds_and_the_longer_run_has_four_minutes() {
        use ozzie_native_auth::closed_run::{MARGIN_MS, NEXT_PLAN_MS, READ_START_MS, RENEWAL_WORST_MS};
        assert_eq!(deadline(0), Some(25_000));
        assert_eq!(deadline(1), Some(240_000));
        for other in [2, 3, 255] {
            assert_eq!(deadline(other), None);
        }
        // The refresh can never renew or restore the sign-in, nor look up the next plan (slice 3's finding); the longer
        // run has the time for a renewal, the lookup and a read after them, its margin kept back.
        assert!(REFRESH_MS - MARGIN_MS < RENEWAL_WORST_MS + READ_START_MS);
        assert!(REFRESH_MS - MARGIN_MS < NEXT_PLAN_MS);
        assert!(OVERNIGHT_MS - MARGIN_MS >= RENEWAL_WORST_MS + NEXT_PLAN_MS + READ_START_MS);
        // Still so after waiting a whole refresh's time for one to give way first (review round 2, R2; round 4, D).
        assert!(OVERNIGHT_MS - REFRESH_MS - MARGIN_MS >= RENEWAL_WORST_MS + NEXT_PLAN_MS + READ_START_MS);
    }

    #[test]
    fn after_a_refresh_that_started_nothing_the_next_refresh_is_at_the_interval_and_the_longer_run_as_always() {
        use ozzie_native_auth::closed_run::RunEnd;
        let interrupted = RunEnd::Ran { outcome: "interrupted".into(), notices: 0 };
        // A refresh that ran out of time before anything started (no sign-in in use in this process, and restoring the
        // saved one takes longer than a refresh has; or a renewal due that it can't hold): nothing read (review round
        // 4, A).
        assert!(started_nothing(0, &interrupted, 0));
        // One that read before its time ran out, any other end, or the longer run: as before.
        assert!(!started_nothing(0, &interrupted, 1_700_000_000_000));
        for other in [RunEnd::NotDue, RunEnd::Busy, RunEnd::Ran { outcome: "ok".into(), notices: 0 }, RunEnd::Ran { outcome: "failed".into(), notices: 0 }] {
            assert!(!started_nothing(0, &other, 0), "{other:?}");
        }
        assert!(!started_nothing(1, &interrupted, 0));
        // The schedule's next check stays overdue after it (the engine keeps an interrupted run's schedule as it was):
        // asked for as always, the next refresh would be 15 minutes from now, wake after wake, each again starting
        // nothing for as long as Ozzie stays closed. Instead: the interval from now, as before the run; the longer run,
        // which can restore the sign-in, as always.
        let now = 1_764_000_000_000;
        let minute = 60_000;
        let overdue = next_wake(Some("2025-11-01T00:00:00Z"), 120, now);
        assert_eq!(overdue, now + 15 * minute);
        assert_eq!(times_after(overdue, true, Keeping::On(120), now), (now + 120 * minute, now + 30 * minute));
        assert_eq!(times_after(overdue, true, Keeping::Unknown, now), (now + 60 * minute, now + 30 * minute));
        assert_eq!(times_after(overdue, false, Keeping::On(120), now), wake_times(overdue));
        // Never asked for at once with the longer run (review round 1, N2), and never sooner than `ask`'s time,
        // whatever that is: at the interval, or as before where that would bring the two within 15 minutes.
        for interval in [60, 120, 240] {
            for minutes in 15..=interval as u64 {
                let at = now + minutes * minute;
                let (refresh, overnight) = times_after(at, true, Keeping::On(interval), now);
                assert!(refresh.abs_diff(overnight) >= OVERNIGHT_AFTER_MS, "{interval} {minutes}");
                assert!(refresh >= at, "{interval} {minutes}");
                assert_eq!(overnight, at + OVERNIGHT_AFTER_MS);
            }
        }
        assert_eq!(times_after(now + 100 * minute, true, Keeping::On(120), now), wake_times(now + 100 * minute));
    }

    #[test]
    fn one_renewal_on_screen_at_a_time_and_one_that_panicked_never_leaves_the_next_waiting() {
        let renewals = OneAtATime::new();
        let first = renewals.begin().expect("nothing under way");
        // The timer and a return to the screen at once: the second does nothing.
        assert!(renewals.begin().is_none());
        drop(first);
        assert!(renewals.begin().is_some());
        // A renewal that panicked (caught as `shown` catches it) ends its turn as it unwinds.
        let caught = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _turn = renewals.begin().expect("nothing under way");
            panic!("a renewal that panicked");
        }));
        assert!(caught.is_err());
        assert!(renewals.begin().is_some());
    }

    #[test]
    fn ios_is_asked_for_the_next_check_no_sooner_than_15_minutes_and_no_later_than_the_interval() {
        let now = 1_795_000_000_000u64; // 2026-11-18
        let at = |ms: u64| ozzie_native_auth::sunday_check::rfc3339(ms);
        // Due in 40 minutes: then.
        assert_eq!(next_wake(Some(&at(now + 40 * 60_000)), 60, now), now + 40 * 60_000);
        // Due now, or overdue: 15 minutes from now.
        assert_eq!(next_wake(Some(&at(now)), 60, now), now + 15 * 60_000);
        assert_eq!(next_wake(Some(&at(now - 3 * 3_600_000)), 60, now), now + 15 * 60_000);
        // Far off (a clock set back, a long interval since changed): the interval, at least an hour, as Android's.
        assert_eq!(next_wake(Some(&at(now + 9 * 3_600_000)), 120, now), now + 120 * 60_000);
        assert_eq!(next_wake(Some(&at(now + 9 * 3_600_000)), 30, now), now + 60 * 60_000);
        // None saved, or one that isn't a time: the interval from now.
        assert_eq!(next_wake(None, 180, now), now + 180 * 60_000);
        assert_eq!(next_wake(Some("not a time"), 60, now), now + 60 * 60_000);
    }

    #[test]
    fn keeping_watchs_choice_is_kept_and_one_that_couldnt_be_read_is_never_taken_for_off() {
        let dir = std::env::temp_dir().join(format!("ozzie-closed-ios-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(keeping(&dir), Keeping::Off, "never chosen");
        assert!(keep(&dir, true, 90));
        assert_eq!(keeping(&dir), Keeping::On(90));
        assert!(keep(&dir, false, 90));
        assert_eq!(keeping(&dir), Keeping::Off);
        for text in ["on", "on x", "on 0", "on 99999", "yes 60", ""] {
            std::fs::write(dir.join(KEPT), text).unwrap();
            assert_eq!(keeping(&dir), Keeping::Off, "{text}");
        }
        // Couldn't be read (as an iPhone's protected file while the phone is locked): not known, never off.
        std::fs::remove_file(dir.join(KEPT)).unwrap();
        std::fs::create_dir_all(dir.join(KEPT)).unwrap();
        assert_eq!(keeping(&dir), Keeping::Unknown);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn ios_is_asked_again_cancelled_only_for_nothing_to_check_or_off_and_a_wake_never_cancels() {
        let now = 1_795_000_000_000u64;
        let due = ozzie_native_auth::sunday_check::rfc3339(now + 40 * 60_000);
        let due = Some(due.as_str());
        let never = || -> Wanted { unreachable!("the Keychain is read only while checks while closed are on") };
        // As Ozzie leaves the screen, or Keeping watch changes.
        assert_eq!(ask(When::Now, Keeping::On(60), || Wanted::Yes, due, now), Ask::At(now + 40 * 60_000));
        assert_eq!(ask(When::Now, Keeping::On(60), || Wanted::Nothing, due, now), Ask::Cancel);
        assert_eq!(ask(When::Now, Keeping::On(60), || Wanted::Unknown, due, now), Ask::Keep);
        assert_eq!(ask(When::Now, Keeping::Off, never, due, now), Ask::Cancel);
        assert_eq!(ask(When::Now, Keeping::Unknown, never, due, now), Ask::Keep);
        // After a wake: never cancelled; the next at the interval when there is nothing to check or it couldn't tell.
        assert_eq!(ask(When::AfterWake, Keeping::On(60), || Wanted::Yes, due, now), Ask::At(now + 40 * 60_000));
        assert_eq!(ask(When::AfterWake, Keeping::On(120), || Wanted::Nothing, due, now), Ask::At(now + 120 * 60_000));
        assert_eq!(ask(When::AfterWake, Keeping::On(120), || Wanted::Unknown, due, now), Ask::At(now + 120 * 60_000));
        assert_eq!(ask(When::AfterWake, Keeping::Unknown, never, due, now), Ask::At(now + 60 * 60_000));
        // Turned off: Keeping watch cancelled them then.
        assert_eq!(ask(When::AfterWake, Keeping::Off, never, due, now), Ask::Keep);
    }

    #[test]
    fn the_longer_run_is_asked_for_a_quarter_hour_after_the_refresh_and_never_put_off() {
        let at = 1_795_000_000_000u64;
        assert_eq!(wake_times(at), (at, at + 15 * 60_000));
        // Asked again only when iOS holds none for that wake, or the new time is sooner (review round 1, N8).
        assert!(needs_asking(Pending::None, at));
        assert!(needs_asking(Pending::Unknown, at));
        assert!(needs_asking(Pending::At(at + 1), at));
        assert!(!needs_asking(Pending::At(at), at));
        // One already due, still waiting for the phone to charge: kept, never pushed later.
        assert!(!needs_asking(Pending::At(at - 3 * 3_600_000), at));
        // Swift's answers.
        assert_eq!(pending_of(0.0), Pending::None);
        assert_eq!(pending_of(-1.0), Pending::Unknown);
        assert_eq!(pending_of(f64::NAN), Pending::Unknown);
        assert_eq!(pending_of(1_795_000_000.5), Pending::At(1_795_000_000_500));
        // As asked, read back: the same time is never asked for again.
        assert!(!needs_asking(pending_of(at as f64 / 1000.0), at));
    }

    #[test]
    fn the_refresh_is_always_asked_again_and_only_the_longer_run_is_never_put_off() {
        let at = 1_795_000_000_000u64;
        // The refresh: asked again whatever iOS holds, without even looking (review round 2, R1).
        let unlooked = || -> Pending { unreachable!("iOS's list isn't needed for the refresh") };
        assert!(asks_again(0, unlooked, at));
        // The longer run: only when iOS holds none, couldn't tell, or the new time is sooner (N8).
        assert!(asks_again(1, || Pending::None, at));
        assert!(asks_again(1, || Pending::Unknown, at));
        assert!(asks_again(1, || Pending::At(at + 1), at));
        assert!(!asks_again(1, || Pending::At(at), at));
        assert!(!asks_again(1, || Pending::At(at - 3 * 3_600_000), at));
    }

    #[test]
    fn before_a_run_only_the_woken_wake_is_asked_for_again_at_the_interval_without_the_keychain() {
        let now = 1_795_000_000_000u64;
        // iOS used up the request it held for the wake it launched: that one is asked for again at once, at the
        // interval, so a run cut off still leaves a next one; the run's own ask after it brings it sooner (R1).
        assert_eq!(before_run(Keeping::On(60), 0, now), Some(now + 60 * 60_000));
        assert_eq!(before_run(Keeping::On(120), 1, now), Some(now + 120 * 60_000 + 15 * 60_000));
        assert_eq!(before_run(Keeping::On(30), 0, now), Some(now + 60 * 60_000), "at least an hour, as Android's");
        assert_eq!(before_run(Keeping::Unknown, 0, now), Some(now + 60 * 60_000));
        // Turned off: Keeping watch cancelled them then. Another wake: none.
        assert_eq!(before_run(Keeping::Off, 0, now), None);
        assert_eq!(before_run(Keeping::On(60), 7, now), None);
    }

    /// What iOS holds for each wake, as these tests keep it, asked as `reschedule` asks.
    fn asked(held: &mut [Option<u64>; 2], at: u64) {
        let (refresh, overnight) = wake_times(at);
        for (wake, at) in [(0u8, refresh), (1u8, overnight)] {
            let slot = &mut held[usize::from(wake)];
            let was = *slot;
            if asks_again(wake, || was.map_or(Pending::None, Pending::At), at) {
                *slot = Some(at);
            }
        }
    }

    #[test]
    fn after_a_run_and_as_ozzie_leaves_the_refresh_is_the_schedules_next_never_a_wake_that_finds_nothing_due() {
        let minute = 60_000u64;
        let now = 1_795_000_000_000u64;
        let rfc = |ms: u64| ozzie_native_auth::sunday_check::rfc3339(ms);
        // iOS launched the refresh; it still holds the longer run for later tonight.
        let mut held = [None, Some(now + 5 * 60 * minute)];
        // Before the run: the refresh again at the interval (the run's schedule was overdue: that woke it).
        held[0] = before_run(Keeping::On(60), 0, now);
        assert_eq!(held, [Some(now + 60 * minute), Some(now + 5 * 60 * minute)]);
        // After the run: its schedule's next check in 40 minutes. The refresh then, not 15 minutes from now; the
        // longer run brought sooner, to a quarter hour after it.
        let Ask::At(at) = ask(When::AfterWake, Keeping::On(60), || Wanted::Yes, Some(&rfc(now + 40 * minute)), now) else { panic!() };
        asked(&mut held, at);
        assert_eq!(held, [Some(now + 40 * minute), Some(now + 55 * minute)]);
        // Ozzie leaves the screen 10 minutes later, after the page checked and its schedule moved on to 70 minutes:
        // the refresh follows it, later; the longer run is never put off.
        let later = now + 10 * minute;
        let Ask::At(at) = ask(When::Now, Keeping::On(60), || Wanted::Yes, Some(&rfc(later + 60 * minute)), later) else { panic!() };
        asked(&mut held, at);
        assert_eq!(held, [Some(later + 60 * minute), Some(now + 55 * minute)]);
        // The longer run launched: before it, itself again at the interval and a quarter hour; after it, sooner.
        let night = now + 55 * minute;
        held[1] = before_run(Keeping::On(60), 1, night);
        assert_eq!(held[1], Some(night + 75 * minute));
        let Ask::At(at) = ask(When::AfterWake, Keeping::On(60), || Wanted::Yes, Some(&rfc(night + 30 * minute)), night) else { panic!() };
        asked(&mut held, at);
        assert_eq!(held, [Some(night + 30 * minute), Some(night + 45 * minute)]);
    }

    #[test]
    fn a_longer_run_that_begins_while_a_refresh_runs_asks_it_to_give_way_and_waits_for_its_turn() {
        use std::time::{Duration, Instant};
        let refresh = TaskStop::new();
        // None under way: nothing to wait for.
        assert!(refresh.give_way(Duration::from_millis(1)));
        // A refresh under way: the longer run asks it to give way (it starts nothing more; a read under way finishes and
        // is kept, never "ran out of time") and waits until it ends, so the night's run isn't lost to a busy turn (review
        // round 2, R2; round 3, N3).
        let (reading, under_way) = refresh.begin(5);
        std::thread::scope(|threads| {
            let asked = reading.gave_way.clone();
            threads.spawn(move || {
                while !asked.load(Ordering::SeqCst) {
                    std::thread::sleep(Duration::from_millis(5));
                }
                std::thread::sleep(Duration::from_millis(30));
                drop(under_way);
            });
            let began = Instant::now();
            assert!(refresh.give_way(Duration::from_secs(5)));
            assert!(began.elapsed() >= Duration::from_millis(30));
        });
        assert!(reading.gave_way.load(Ordering::SeqCst));
        assert!(!reading.stop.load(Ordering::SeqCst), "a read under way is never cut short by giving way");
        assert!(!reading.expired.load(Ordering::SeqCst), "the refresh's own notice is still allowed");
        // One that doesn't end in time: given up after the wait (the run then finds the turn busy, as before).
        let (stuck, under_way) = refresh.begin(6);
        assert!(!refresh.give_way(Duration::from_millis(40)));
        assert!(stuck.gave_way.load(Ordering::SeqCst));
        drop(under_way);
        assert!(!refresh.running());
    }

    #[test]
    fn a_run_that_panics_part_way_is_never_left_under_way() {
        // Between its start and its end a run is under way; a panic part way (caught, as Swift's call is) still ends it,
        // so refreshes never say "longer run under way" for days, nor does a longer run wait for a refresh long gone
        // (review round 3, N1).
        let (refresh, longer) = (TaskStop::new(), TaskStop::new());
        for (stops, task) in [(&refresh, 5), (&longer, 9)] {
            let caught = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let (_taken, _under_way) = stops.begin(task);
                assert!(stops.running());
                panic!("part way");
            }));
            assert!(caught.is_err());
            assert!(!stops.running());
        }
        assert!(refresh.give_way(std::time::Duration::ZERO));
        // Its end is only its own: a later launch's run, begun meanwhile, stays under way.
        let (_first, first_under_way) = refresh.begin(7);
        let (_second, second_under_way) = refresh.begin(8);
        drop(first_under_way);
        assert!(refresh.running());
        drop(second_under_way);
        assert!(!refresh.running());
    }

    #[test]
    fn each_wake_has_its_own_stop_and_one_ios_set_before_the_run_began_is_never_lost() {
        let (refresh, longer) = (TaskStop::new(), TaskStop::new());
        // iOS took launch 3's time back before its run put its stop in place: it begins stopped (N4).
        refresh.expire(3);
        let (early, under_way) = refresh.begin(3);
        assert!(early.stop.load(Ordering::SeqCst) && early.expired.load(Ordering::SeqCst));
        drop(under_way);
        assert!(!refresh.running());
        // An earlier launch's stop never stops a later one.
        let (next, next_under_way) = refresh.begin(4);
        assert!(!next.stop.load(Ordering::SeqCst));
        // The longer run, at the same time, has its own (N2): the refresh's stop and end leave it as it is.
        let (night, night_under_way) = longer.begin(9);
        refresh.expire(4);
        assert!(next.stop.load(Ordering::SeqCst) && next.expired.load(Ordering::SeqCst));
        assert!(!night.stop.load(Ordering::SeqCst));
        drop(next_under_way);
        assert!(longer.running());
        // The run's own deadline stops it but never refuses its notice; only iOS does (N9).
        night.stop.store(true, Ordering::SeqCst);
        assert!(!night.expired.load(Ordering::SeqCst));
        // A stop for another launch of the same wake leaves this one running.
        longer.expire(8);
        assert!(!night.expired.load(Ordering::SeqCst));
        assert!(longer.running());
        drop(night_under_way);
        assert!(!longer.running());
        // Launch 0 (a debug build's own run) is never taken for one iOS stopped.
        assert!(!TaskStop::new().begin(0).0.stop.load(Ordering::SeqCst));
    }

    #[test]
    fn a_runs_time_counts_from_when_ios_handed_it_over() {
        let now = 1_795_000_000_000u64;
        assert_eq!(time_left(0, now - 2_000, now), Some(23_000));
        assert_eq!(time_left(1, now, now), Some(240_000));
        assert_eq!(time_left(0, now - 30_000, now), Some(0));
        // A clock set back since: no time counted as spent.
        assert_eq!(time_left(0, now + 5_000, now), Some(25_000));
        assert_eq!(time_left(2, now, now), None);
        // What a refresh has before its first read must begin, the margin kept back: about a second (slice 5's finding,
        // review round 1, N5; not yet measured on a phone). A debug build's note says how long it took.
        use ozzie_native_auth::closed_run::{MARGIN_MS, READ_START_MS};
        assert_eq!(REFRESH_MS - MARGIN_MS - READ_START_MS, 1_000);
        assert_eq!(timing(now, now + 120, now + 900), "began after 120 ms, first read after 900 ms");
        assert_eq!(timing(now, now + 40, 0), "began after 40 ms, no read");
    }

    #[test]
    fn swifts_notice_answers_are_keeping_watchs_words() {
        assert_eq!(notices_word(0), "granted");
        assert_eq!(notices_word(1), "prompt");
        assert_eq!(notices_word(2), "denied");
        for other in [3, 4, 255] {
            assert_eq!(notices_word(other), "unknown");
        }
    }

    #[test]
    fn swifts_background_app_refresh_answers_are_keeping_watchs_words() {
        // Owner decision 2026-12-09, item 7: off for Ozzie (or every app, or not allowed it), and Low Power Mode apart.
        assert_eq!(refresh_word(0), "on");
        assert_eq!(refresh_word(1), "off");
        assert_eq!(refresh_word(2), "low-power");
        for other in [3, 4, 255] {
            assert_eq!(refresh_word(other), "unknown");
        }
    }

    #[test]
    fn keeping_watch_hears_refresh_when_background_app_refresh_is_off_for_ozzie_whatever_ios_answered() {
        let read = std::cell::Cell::new(0);
        let off = || {
            read.set(read.get() + 1);
            "off"
        };
        // Wanted on with Background App Refresh off: "refresh", even if iOS still holds a wake asked for before (which it
        // doesn't run then); nothing else says it.
        for answer in ["asked", "refused", "kept", "cancelled"] {
            assert_eq!(closed_word(true, answer, off), "refresh", "{answer}");
        }
        assert_eq!(read.get(), 4);
        // On, Low Power Mode, or not known: as before ("on" once iOS took the wakes; otherwise not known).
        for refresh in ["on", "low-power", "unknown"] {
            assert_eq!(closed_word(true, "asked", || refresh), "on", "{refresh}");
            assert_eq!(closed_word(true, "refused", || refresh), "unknown", "{refresh}");
            assert_eq!(closed_word(true, "kept", || refresh), "unknown", "{refresh}");
        }
        // Turned off: never asks for the status, and says off once iOS's wakes are cancelled.
        let never = || -> &'static str { panic!("read with checks while closed turned off") };
        assert_eq!(closed_word(false, "cancelled", never), "off");
        assert_eq!(closed_word(false, "kept", never), "unknown");
    }
}

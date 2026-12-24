//! Checks while Ozzie is closed on an iPhone (docs/planning/mobile-checks-while-closed.md 2.6 and 2.7, slice 5): Rust's
//! way to Ozzie's Swift for them (ios/Sources/OzzieCards/ClosedChecks.swift), which is linked through this crate. The
//! app's src/closed_ios.rs decides everything; this only crosses over. iPhone only.
use std::ffi::{CString, c_char};

/// A run: which wake (0 the refresh, 1 the longer run while charging), whether Ozzie is on screen, the phone's time zone,
/// which launch it is (Swift's count of them, from 1) and when iOS handed it over (milliseconds since 1970).
pub type Run = extern "C" fn(wake: u8, on_screen: bool, zone: *const c_char, task: u64, handed_ms: u64) -> bool;
/// Ozzie is on screen: as it opens or comes back, and every few minutes while it stays (the sign-in kept fresh).
pub type Shown = extern "C" fn();
/// Ozzie left the screen (a thread of its own, with time held: iOS is asked for the next wakes).
pub type Left = extern "C" fn();
/// A stop: 0 or 1, iOS took that wake's time back, from launch `task`; 2, Ozzie left the screen or iOS took back the time
/// held for a renewal on screen.
pub type Stop = extern "C" fn(kind: u8, task: u64);
/// A notice was tapped.
pub type Opened = extern "C" fn();

unsafe extern "C" {
    fn ozzie_closed_setup(run: Run, shown: Shown, left: Left, stop: Stop, opened: Opened);
    fn ozzie_closed_pending(wake: u8) -> f64;
    fn ozzie_closed_submit(wake: u8, at: f64) -> bool;
    fn ozzie_closed_cancel();
    fn ozzie_hold_begin() -> isize;
    fn ozzie_hold_end(hold: isize);
    fn ozzie_notices_state() -> u8;
    fn ozzie_notices_ask() -> u8;
    fn ozzie_notice_show(title: *const c_char, body: *const c_char) -> bool;
    fn ozzie_notice_settings_open() -> bool;
    fn ozzie_refresh_state() -> u8;
    fn ozzie_settings_open() -> bool;
    fn ozzie_closed_on_ipad() -> bool;
    fn ozzie_closed_on_screen() -> bool;
}

/// Once, at start, on the main thread before iOS finishes launching Ozzie: the runs' launch handlers, the notices'
/// handler and the watch for Ozzie coming on screen and leaving it, each calling back into the app.
pub fn setup(run: Run, shown: Shown, left: Left, stop: Stop, opened: Opened) {
    // SAFETY: plain function pointers that live as long as the program; Swift keeps them.
    unsafe { ozzie_closed_setup(run, shown, left, stop, opened) }
}

/// Whether Ozzie runs on an iPad: a run while closed and the page (phone.rs `make_window`) both name the device by it.
/// On the main thread.
pub fn on_ipad() -> bool {
    // SAFETY: no arguments; Swift reads the device's idiom and model.
    unsafe { ozzie_closed_on_ipad() }
}

/// Whether Ozzie is on screen now (asked of the main thread; never call it holding anything the main thread waits for).
pub fn on_screen() -> bool {
    // SAFETY: no arguments; Swift reads the app's state on the main thread.
    unsafe { ozzie_closed_on_screen() }
}

/// The earliest time of the request iOS holds for a wake (0 the refresh, 1 the longer run), in seconds since 1970: 0
/// none, less than 0 couldn't tell. Waits for iOS (at most 5 seconds), so never on the main thread.
pub fn pending(wake: u8) -> f64 {
    // SAFETY: a number; Swift answers once iOS has, or gives up.
    unsafe { ozzie_closed_pending(wake) }
}

/// Asks iOS for a wake (0 the refresh, 1 the longer run while charging and online) no earlier than `at_ms`
/// (milliseconds since 1970), in place of the one it holds. False when iOS refused.
pub fn submit(wake: u8, at_ms: u64) -> bool {
    // SAFETY: two numbers.
    unsafe { ozzie_closed_submit(wake, at_ms as f64 / 1000.0) }
}

/// Asks iOS for no more wakes.
pub fn cancel() {
    // SAFETY: no arguments.
    unsafe { ozzie_closed_cancel() }
}

/// Time asked of iOS while a renewal or restore of the sign-in runs (`beginBackgroundTask`), so Ozzie isn't suspended
/// part way: given back when dropped, or when iOS ends it first. iOS decides how long; it promises nothing.
pub struct Hold(isize);
impl Hold {
    pub fn begin() -> Self {
        // SAFETY: no arguments; Swift asks iOS, from any thread.
        Self(unsafe { ozzie_hold_begin() })
    }
}
impl Drop for Hold {
    fn drop(&mut self) {
        if self.0 != 0 {
            // SAFETY: the hold Swift gave; Swift ends it once, whoever comes first.
            unsafe { ozzie_hold_end(self.0) }
        }
    }
}

/// Whether Ozzie may show notices: 0 allowed, 1 iOS can still ask, 2 turned off, 3 not known. Waits for iOS, so never
/// on the main thread.
pub fn notices_state() -> u8 {
    // SAFETY: no arguments; Swift answers once iOS has.
    unsafe { ozzie_notices_state() }
}

/// iOS's own question (only when it can still ask), then `notices_state`. Waits for the person, so never on the main
/// thread.
pub fn notices_ask() -> u8 {
    // SAFETY: as above.
    unsafe { ozzie_notices_ask() }
}

/// One notice, while the person allows them; true once iOS took it.
pub fn show_notice(title: &str, body: &str) -> bool {
    let (Ok(title), Ok(body)) = (CString::new(title), CString::new(body)) else { return false };
    // SAFETY: two NUL-terminated strings that outlive the call; Swift copies them.
    unsafe { ozzie_notice_show(title.as_ptr(), body.as_ptr()) }
}

/// Settings' Notifications for Ozzie.
pub fn open_notice_settings() -> bool {
    // SAFETY: no arguments; Swift opens Settings on the main thread.
    unsafe { ozzie_notice_settings_open() }
}

/// Background App Refresh for Ozzie (owner decision 2026-12-09, item 7): 0 on, 1 off for Ozzie (or every app, or not
/// allowed it), 2 off for every app while Low Power Mode is on, 3 not known. Read on the main thread (asked of it from
/// any other; never call it holding anything the main thread waits for).
pub fn refresh_state() -> u8 {
    // SAFETY: no arguments; Swift reads the app's status on the main thread.
    unsafe { ozzie_refresh_state() }
}

/// Ozzie's page in Settings (Keeping watch's "Open Settings", for Background App Refresh).
pub fn open_settings() -> bool {
    // SAFETY: no arguments; Swift opens Settings on the main thread.
    unsafe { ozzie_settings_open() }
}

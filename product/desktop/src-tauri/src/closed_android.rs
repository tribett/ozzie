//! Checks while Ozzie is closed on Android (docs/planning/mobile-checks-while-closed.md 2.5, 2.7, slice 4), Rust's half.
//! Kotlin's half is in the Android project (ClosedChecks, ClosedCheckWorker, ClosedEngine, ClosedNotices):
//!
//! - **The run.** WorkManager wakes Ozzie, often with no window; `ClosedCheckWorker` calls `ClosedNative.runCheck`,
//!   which hands the key store the application Context (ndk-context is the window's to set, once) and runs
//!   `closed_check_opening` with the app data folder. Its engine is Kotlin's (the web view's sandbox, through the
//!   worker's bridge object), opened and tested only when the run first calls it, its every wait held to the run's own
//!   time; its notices are Kotlin's too, Ozzie's own, shown on this phone alone. `ClosedNative.stop` (Android took the
//!   time back) stops the run's reads at their next page and starts nothing more; the worker closes the engine's sandbox
//!   then too, unless the run's notice was shown: then the run only works out what it told and writes it, within its
//!   own time (review 3, L2).
//! - **Keeping watch's commands** (the page on a phone; on an iPhone closed_ios.rs answers them, slice 5; on a Mac they
//!   answer "off" or "unknown" and do nothing): whether Android should wake Ozzie, and how often (`closed_checks_sync`,
//!   which tests the engine first when this web view hasn't been tested); whether Ozzie may show notices, asking only
//!   when the person presses the button for it; and Android's notification settings for Ozzie. Since slice 6, also
//!   whether Android blocks Ozzie's background data (then the work waits for a network Ozzie may use, usually Wi-Fi, and
//!   Keeping watch says why) and Android's page for that setting (`background_data_state`,
//!   `open_background_data_settings`; on an iPhone and a Mac "unknown" and nothing opened); and, on an iPhone or iPad,
//!   whether Background App Refresh is off for Ozzie and Ozzie's page in Settings (`background_refresh_state`,
//!   `open_background_refresh_settings`; owner decision 2026-12-09, item 7; on Android and a Mac "unknown" and nothing
//!   opened). Android's window getting focus back is told to the page too (`FOCUS_BACK`, sent by always_on.rs).
//! - **The page's own notices** (Ozzie open: a check the page runs itself as Ozzie opens or comes back or on its
//!   schedule, and its other notices) are Ozzie's own on Android too, through the same Kotlin notice as a run's
//!   (`show_notice`).
//! - **A tapped notice** opens Ozzie on Today (`noticeOpened`, through the same opened page a link uses).
//!
//! Planning Center is the only thing a run reaches, read only. Nothing here logs, and no Java message or stack trace
//! leaves it.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

/// Whether Android wakes Ozzie for checks while it is closed, for Keeping watch's words: "on", "off" (not watching:
/// paused, signed out, not set up, or not Android), "webview" or "chrome" (the engine's test failed on this web view),
/// "android" (Android 7, where the engine can't run), or "unknown" (couldn't tell just now).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub const STATES: [&str; 6] = ["on", "off", "webview", "chrome", "android", "unknown"];

/// Keeping watch on Android, at each opening and whenever what it watches changes: `on` when Planning Center's check is
/// set up, connected and not paused; `interval_minutes` the person's. Android is asked to wake Ozzie every hour, or the
/// interval if longer; the engine is tested first when this web view hasn't been. On an iPhone, iOS is asked for its
/// next wakes (closed_ios.rs `sync`). On a Mac: "off", nothing done.
#[tauri::command]
pub async fn closed_checks_sync<R: tauri::Runtime>(app: tauri::AppHandle<R>, on: bool, interval_minutes: u32) -> &'static str {
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        let dir = app.path().app_data_dir().ok();
        tauri::async_runtime::spawn_blocking(move || android::sync(dir, on, interval_minutes)).await.unwrap_or("unknown")
    }
    #[cfg(target_os = "ios")]
    {
        use tauri::Manager;
        let dir = app.path().app_data_dir().ok();
        tauri::async_runtime::spawn_blocking(move || crate::closed_ios::sync(dir, on, interval_minutes)).await.unwrap_or("unknown")
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let _ = (app, on, interval_minutes);
        "off"
    }
}

/// Whether Ozzie is on screen now. On an iPhone or iPad, iOS's word: it can start Ozzie in the background for a check
/// while it is closed, and the page loads then too, so the page waits for this before it checks the saved sign-in or
/// starts its own checks (App.tsx; review round 1, N1). Elsewhere always.
#[tauri::command]
pub async fn phone_on_screen() -> bool {
    #[cfg(target_os = "ios")]
    {
        tauri::async_runtime::spawn_blocking(tauri_plugin_ozzie_cards::closed::on_screen).await.unwrap_or(true)
    }
    #[cfg(not(target_os = "ios"))]
    {
        true
    }
}

/// Whether Ozzie may show notices on this phone: "granted", "prompt" (the phone will ask the person), "denied" (only
/// the phone's settings can turn them on). On a Mac "unknown".
#[tauri::command]
pub async fn notices_state<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> &'static str {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(move || android::notices(&app, false)).await.unwrap_or("unknown")
    }
    #[cfg(target_os = "ios")]
    {
        let _ = app;
        tauri::async_runtime::spawn_blocking(|| crate::closed_ios::notices(false)).await.unwrap_or("unknown")
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let _ = app;
        "unknown"
    }
}

/// "Tell me when something needs a decision": the phone's own question (Android 13 and later, every iPhone), only when
/// the person pressed the button, never at launch; then the same answer as `notices_state`. On a Mac "unknown", nothing
/// asked.
#[tauri::command]
pub async fn ask_for_notices<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> &'static str {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(move || android::notices(&app, true)).await.unwrap_or("unknown")
    }
    #[cfg(target_os = "ios")]
    {
        let _ = app;
        tauri::async_runtime::spawn_blocking(|| crate::closed_ios::notices(true)).await.unwrap_or("unknown")
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let _ = app;
        "unknown"
    }
}

/// The phone's notification settings for Ozzie, after the person said no. On a Mac unavailable.
#[tauri::command]
pub async fn open_notice_settings() -> Result<(), &'static str> {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(android::open_settings).await.unwrap_or(false).then_some(()).ok_or("unavailable")
    }
    #[cfg(target_os = "ios")]
    {
        tauri::async_runtime::spawn_blocking(crate::closed_ios::open_settings).await.unwrap_or(false).then_some(()).ok_or("unavailable")
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        Err("unavailable")
    }
}

/// Whether Android blocks Ozzie's background data (slice 6; owner decisions 2026-12-08 and 2026-12-09), for Keeping
/// watch's words: "blocked" (Ozzie's own "Background data" off, or Data Saver on without Ozzie let through: checks while
/// closed then wait for a network Ozzie may use, usually Wi-Fi), "allowed", or "unknown" (couldn't tell).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub const DATA_STATES: [&str; 3] = ["blocked", "allowed", "unknown"];

/// Kotlin's answer (`ClosedChecks.backgroundData`) as one of `DATA_STATES`: anything else, or none, is "unknown".
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn data_word(answer: Option<String>) -> &'static str {
    answer.and_then(|a| DATA_STATES.iter().copied().find(|k| *k == a)).unwrap_or("unknown")
}

/// Keeping watch on Android, at each opening and each return (a change made in the phone's settings is seen on coming
/// back): whether Android blocks Ozzie's background data. On an iPhone and a Mac "unknown": nothing like it is shown.
#[tauri::command]
pub async fn background_data_state() -> &'static str {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(android::background_data).await.unwrap_or("unknown")
    }
    #[cfg(not(target_os = "android"))]
    {
        "unknown"
    }
}

/// Keeping watch's "Open data settings": Android's page for Ozzie's background data, or Ozzie's app details where a
/// phone has none. On an iPhone and a Mac unavailable.
#[tauri::command]
pub async fn open_background_data_settings() -> Result<(), &'static str> {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(android::open_data_settings).await.unwrap_or(false).then_some(()).ok_or("unavailable")
    }
    #[cfg(not(target_os = "android"))]
    {
        Err("unavailable")
    }
}

/// Keeping watch on an iPhone or iPad, as it opens and on focus (a sync at each return says it too): whether Background
/// App Refresh is off for Ozzie ("off"), off for every app while Low Power Mode is on ("low-power"), or "on" (owner
/// decision 2026-12-09, item 7). On Android and a Mac "unknown": nothing like it is shown.
#[tauri::command]
pub async fn background_refresh_state() -> &'static str {
    #[cfg(target_os = "ios")]
    {
        tauri::async_runtime::spawn_blocking(crate::closed_ios::refresh_state).await.unwrap_or("unknown")
    }
    #[cfg(not(target_os = "ios"))]
    {
        "unknown"
    }
}

/// Keeping watch's "Open Settings" on an iPhone or iPad: Ozzie's page in Settings, where its Background App Refresh is.
/// On Android and a Mac unavailable.
#[tauri::command]
pub async fn open_background_refresh_settings() -> Result<(), &'static str> {
    #[cfg(target_os = "ios")]
    {
        tauri::async_runtime::spawn_blocking(crate::closed_ios::open_refresh_settings).await.unwrap_or(false).then_some(()).ok_or("unavailable")
    }
    #[cfg(not(target_os = "ios"))]
    {
        Err("unavailable")
    }
}

/// What the page hears when Ozzie's window has focus back on Android (always_on.rs `on_window_event`): the web view's own
/// `focus` doesn't come as the shade or Quick Settings closes, so Keeping watch reads again on this (closed-checks.ts).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub const FOCUS_BACK: &str = "ozzie:focus-back";

/// What the page hears as Android's window covers Ozzie's screen (MainActivity.kt `coverIfLeaving`): the person left, or
/// opened the app switcher or the shade, so a change not yet confirmed closes (change-card.tsx). Nothing comes with it.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub const LEFT_OZZIE: &str = "ozzie:left";

/// Before Tauri's setup: nothing kept yet, so a notice tapped as Ozzie starts waits for it.
#[cfg(target_os = "android")]
pub fn setup(app: &tauri::App) {
    android::setup(app.handle().clone());
}

/// One of the page's own notices on Android (main.rs `notify_sunday_attention`, from a check the page runs itself;
/// Check now never sends one, the person is looking; always_on.rs `notify_ozzie`): Ozzie's own, as a closed run's
/// (ClosedNotices.show; review 1c, design 2.7): titled "Ozzie", one of the fixed lines, private on the lock screen,
/// gone when tapped, its tap an intent no other app can change that opens Ozzie on Today. Shown only when Android shows
/// it: with notices off or their channel turned off it isn't counted as shown. Called from any thread, never waiting
/// for the main one. An iPhone shows its own as well (closed_ios.rs `show_notice`); the Mac shows its through the
/// notification plugin, as always.
#[cfg(target_os = "android")]
pub fn show_notice(title: &str, text: &str) -> Result<(), &'static str> {
    page_notice_shown(android::show(title, text))
}

/// Kotlin's answer for a page's notice (Swift's on an iPhone, closed_ios.rs): shown, or "notification-unavailable" (the
/// page's "This phone didn't show the notice"): notices off, their channel turned off, showing failed, or no answer.
#[cfg_attr(not(any(target_os = "android", target_os = "ios")), allow(dead_code))]
pub(crate) fn page_notice_shown(shown: Option<bool>) -> Result<(), &'static str> {
    if shown == Some(true) { Ok(()) } else { Err("notification-unavailable") }
}

/// The closed words a run ended with, for the worker (never shown, never logged); an iPhone's debug note too.
#[cfg_attr(not(any(target_os = "android", target_os = "ios")), allow(dead_code))]
pub(crate) fn words(end: &ozzie_native_auth::closed_run::RunEnd) -> String {
    use ozzie_native_auth::closed_run::RunEnd;
    match end {
        RunEnd::NotDue => "not-due".into(),
        RunEnd::Busy => "busy".into(),
        RunEnd::Ran { outcome, notices } => format!("ran {outcome} {notices}"),
        RunEnd::Unavailable(what) => format!("unavailable {what}"),
        RunEnd::Conflicted => "conflicted".into(),
    }
}

/// An entry's answer as Kotlin marks it (ClosedEngine.Session.call): "T" and the text, or why there is none.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn answer(marked: Option<String>) -> Result<String, ozzie_native_auth::script_engine::ScriptError> {
    use ozzie_native_auth::script_engine::ScriptError;
    match marked.as_deref() {
        Some(text) if text.starts_with('T') => Ok(text[1..].to_owned()),
        Some("E") => Err(ScriptError::NoEntry),
        Some("N") => Err(ScriptError::NotText),
        Some("X") => Err(ScriptError::Threw),
        _ => Err(ScriptError::Unavailable),
    }
}

/// Keeping watch's notices answer before any question (`android::notices`), apart from Android so it is tested on the
/// Mac (review 1, C6): either the answer, or the phone's own question first.
#[derive(Debug, PartialEq)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
enum NoticesStep {
    Answer(&'static str),
    Ask,
}

/// `allowed`: whether Android lets Ozzie show notices now, its switch for Ozzie and the notices' channel both on
/// (`ClosedChecks.noticesAllowed`), None when that couldn't be read; `state`: the notification plugin's permission
/// state, read only when not allowed (its request never answers when already allowed), None when it couldn't tell.
/// Asked only when Android can still ask (13 and later, before any answer) and the person pressed the button. After a
/// no, once (the plugin's "prompt with rationale": Android would ask once more) or for good, and with a channel turned
/// off, Keeping watch says notices are off and offers the phone's settings (2.7; emulator, Android 13, 2026-12-06).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn notices_before_asking(allowed: Option<bool>, state: impl FnOnce() -> Option<tauri::plugin::PermissionState>, ask: bool) -> NoticesStep {
    use tauri::plugin::PermissionState;
    if allowed == Some(true) {
        return NoticesStep::Answer("granted");
    }
    if state() != Some(PermissionState::Prompt) {
        return NoticesStep::Answer(if allowed.is_some() { "denied" } else { "unknown" });
    }
    if ask { NoticesStep::Ask } else { NoticesStep::Answer("prompt") }
}

/// After the phone's question: the person's answer, then Android read again (`allowed`, as above): a yes with the
/// channel turned off still leaves notices off (review 1, P3).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn notices_asked(answer: Option<tauri::plugin::PermissionState>, allowed: Option<bool>) -> &'static str {
    match answer {
        Some(tauri::plugin::PermissionState::Granted) if allowed == Some(false) => "denied",
        Some(tauri::plugin::PermissionState::Granted) => "granted",
        Some(_) => "denied",
        None => "unknown",
    }
}

/// The stop of the run under way, for `ClosedNative.stop` (Android took the run's time back). WorkManager can start the
/// work again while a run it stopped is still ending (it lets the work go before that run returns, and the run may
/// still wait for the sign-in's lock or finish a renewal), so a run ending clears only its own stop: a newer run's stays,
/// for Android's stop of it (review 3, L1). A late stop of an older run that reached a newer one would only end it early.
/// An iPhone's runs, and its time as Ozzie leaves the screen, have one each too (closed_ios.rs).
#[cfg_attr(not(any(target_os = "android", target_os = "ios")), allow(dead_code))]
pub(crate) struct RunStop(Mutex<Option<Arc<AtomicBool>>>);
#[cfg_attr(not(any(target_os = "android", target_os = "ios")), allow(dead_code))]
impl RunStop {
    pub(crate) const fn new() -> Self {
        Self(Mutex::new(None))
    }
    fn slot(&self) -> MutexGuard<'_, Option<Arc<AtomicBool>>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
    /// A run begins: Android's stop sets its stop from now on.
    pub(crate) fn register(&self, stop: &Arc<AtomicBool>) {
        *self.slot() = Some(stop.clone());
    }
    /// A run ends: the slot is cleared only while it still holds this run's own stop.
    pub(crate) fn end(&self, stop: &Arc<AtomicBool>) {
        let mut slot = self.slot();
        if slot.as_ref().is_some_and(|held| Arc::ptr_eq(held, stop)) {
            *slot = None;
        }
    }
    /// Android took the time back: the run under way, if any, stops.
    pub(crate) fn stop(&self) {
        if let Some(stop) = self.slot().as_ref() {
            stop.store(true, Ordering::SeqCst);
        }
    }
}

#[cfg(target_os = "android")]
mod android {
    use super::{answer, data_word, notices_asked, notices_before_asking, words, NoticesStep, RunStop, STATES};
    use crate::closed_check;
    use jni::objects::{GlobalRef, JClass, JObject, JString, JValue};
    use jni::sys::{jboolean, jlong, jstring, JNI_FALSE, JNI_TRUE};
    use jni::{JNIEnv, JavaVM};
    use ozzie_native_auth::closed_run::{Device, Notifier};
    use ozzie_native_auth::phone_notice::Line;
    use ozzie_native_auth::script_engine::{ScriptEngine, ScriptError, CLOCKLESS};
    use std::panic::{catch_unwind, AssertUnwindSafe};
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use tauri::Emitter;

    /// The stop of the run under way, for `ClosedNative.stop`.
    static RUN_STOP: RunStop = RunStop::new();
    /// The app once Tauri has set it up, and whether a notice was tapped before then.
    static OPENED: Mutex<(Option<tauri::AppHandle>, bool)> = Mutex::new((None, false));

    fn text(env: &mut JNIEnv, value: &JString) -> Option<String> {
        let text = env.get_string(value).ok().map(String::from);
        if env.exception_check().unwrap_or(true) {
            let _ = env.exception_clear();
        }
        text
    }

    /// The worker's bridge object (Kotlin `ClosedBridge`): the engine and the notice. Called on the worker's own thread.
    struct Bridge {
        vm: JavaVM,
        bridge: GlobalRef,
    }
    impl Bridge {
        fn with<T>(&self, f: impl FnOnce(&mut JNIEnv, &JObject) -> jni::errors::Result<T>) -> Option<T> {
            let mut env = self.vm.attach_current_thread().ok()?;
            let result = env.with_local_frame(8, |env| f(env, self.bridge.as_obj()));
            if env.exception_check().unwrap_or(true) {
                let _ = env.exception_clear();
            }
            result.ok()
        }
        fn boolean(&self, method: &str, first: &str, second: &str) -> bool {
            self.with(|env, bridge| {
                let (first, second) = (env.new_string(first)?, env.new_string(second)?);
                env.call_method(bridge, method, "(Ljava/lang/String;Ljava/lang/String;)Z", &[JValue::Object(&first), JValue::Object(&second)])?
                    .z()
            })
            .unwrap_or(false)
        }
        /// Whether Android took the run's time back already (the worker's `onStopped`).
        fn stopped(&self) -> bool {
            self.with(|env, bridge| env.call_method(bridge, "stopped", "()Z", &[])?.z()).unwrap_or(false)
        }
        fn string(&self, method: &str, first: &str, second: &str) -> Option<String> {
            self.with(|env, bridge| {
                let (first, second) = (env.new_string(first)?, env.new_string(second)?);
                let value = env
                    .call_method(bridge, method, "(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;", &[JValue::Object(&first), JValue::Object(&second)])?
                    .l()?;
                if value.is_null() {
                    return Err(jni::errors::Error::NullPtr("answer"));
                }
                Ok(String::from(env.get_string(&JString::from(value))?))
            })
        }
    }

    struct Engine(Arc<Bridge>);
    impl ScriptEngine for Engine {
        fn call(&mut self, entry: &str, input: &str) -> Result<String, ScriptError> {
            answer(self.0.string("call", entry, input))
        }
    }
    struct Notices(Arc<Bridge>);
    impl Notifier for Notices {
        // On Android every notice is local: nothing goes off the phone, whatever `local_only` says.
        fn notify(&mut self, line: Line, _local_only: bool) -> bool {
            self.0.boolean("show", crate::SUNDAY_NOTICE_TITLE, line.text())
        }
    }

    fn run(env: &mut JNIEnv, context: &JObject, bridge: &JObject, data_dir: &JString, time_zone: &JString, deadline_ms: jlong) -> String {
        let (Some(dir), Some(zone)) = (text(env, data_dir), text(env, time_zone)) else { return "unavailable arguments".into() };
        ozzie_native_auth::phone_store_use_worker_context(env, context);
        let (Ok(vm), Ok(bridge)) = (env.get_java_vm(), env.new_global_ref(bridge)) else { return "unavailable bridge".into() };
        let bridge = Arc::new(Bridge { vm, bridge });
        let stop = Arc::new(AtomicBool::new(false));
        RUN_STOP.register(&stop);
        // A `ClosedNative.stop` that came before the stop above was registered found none to set; the worker stops the
        // bridge first, so it is asked once the stop is registered: stopped already, the run starts nothing (review 2, L1).
        if bridge.stopped() {
            stop.store(true, Ordering::SeqCst);
        }
        let dir = PathBuf::from(dir);
        // Opened (and tested, in the church's own zone, else the phone's) only when the run first calls the engine.
        let open = {
            let (bridge, dir, zone) = (bridge.clone(), dir.clone(), zone.clone());
            move || -> Result<Box<dyn ScriptEngine>, ScriptError> {
                let church = closed_check::church_zone(&dir).unwrap_or(zone);
                if bridge.boolean("open", CLOCKLESS, &church) { Ok(Box::new(Engine(bridge))) } else { Err(ScriptError::Unavailable) }
            }
        };
        let mut notices = Notices(bridge.clone());
        let end = closed_check::closed_check_opening(&dir, open, Device::Android, &zone, deadline_ms.max(0) as u64, &mut notices, stop.clone(), Arc::default(), Arc::default());
        RUN_STOP.end(&stop);
        words(&end)
    }

    #[unsafe(no_mangle)]
    pub extern "system" fn Java_church_ozzie_app_ClosedNative_runCheck<'local>(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        context: JObject<'local>,
        bridge: JObject<'local>,
        data_dir: JString<'local>,
        time_zone: JString<'local>,
        deadline_ms: jlong,
    ) -> jstring {
        let ended = catch_unwind(AssertUnwindSafe(|| run(&mut env, &context, &bridge, &data_dir, &time_zone, deadline_ms)))
            .unwrap_or_else(|_| "unavailable".into());
        if env.exception_check().unwrap_or(true) {
            let _ = env.exception_clear();
        }
        env.new_string(ended).map(JString::into_raw).unwrap_or(std::ptr::null_mut())
    }

    #[unsafe(no_mangle)]
    pub extern "system" fn Java_church_ozzie_app_ClosedNative_wanted<'local>(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        context: JObject<'local>,
        data_dir: JString<'local>,
    ) -> jboolean {
        let wanted = catch_unwind(AssertUnwindSafe(|| {
            let dir = text(&mut env, &data_dir)?;
            ozzie_native_auth::phone_store_use_worker_context(&env, &context);
            Some(closed_check::closed_checks_wanted(Path::new(&dir)))
        }));
        if matches!(wanted, Ok(Some(true))) { JNI_TRUE } else { JNI_FALSE }
    }

    #[unsafe(no_mangle)]
    pub extern "system" fn Java_church_ozzie_app_ClosedNative_stop<'local>(_env: JNIEnv<'local>, _class: JClass<'local>) {
        RUN_STOP.stop();
    }

    /// MainActivity: a notice was tapped. Today opens: at once when the page is there, else when it loads.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_church_ozzie_app_MainActivity_noticeOpened<'local>(_env: JNIEnv<'local>, _activity: JObject<'local>) {
        let _ = catch_unwind(|| {
            let Ok(mut opened) = OPENED.lock() else { return };
            match opened.0.clone() {
                Some(app) => open_today(&app),
                None => opened.1 = true,
            }
        });
    }

    /// MainActivity: Ozzie's screen was covered. The page is told; with no page yet there is nothing to close.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_church_ozzie_app_MainActivity_ozzieCovered<'local>(_env: JNIEnv<'local>, _activity: JObject<'local>) {
        let _ = catch_unwind(|| {
            let app = OPENED.lock().ok().and_then(|opened| opened.0.clone());
            if let Some(app) = app {
                let _ = app.emit(super::LEFT_OZZIE, ());
            }
        });
    }

    pub fn setup(app: tauri::AppHandle) {
        let Ok(mut opened) = OPENED.lock() else { return };
        if std::mem::take(&mut opened.1) {
            open_today(&app);
        }
        opened.0 = Some(app);
    }

    fn open_today(app: &tauri::AppHandle) {
        crate::shortcuts::keep_opened_page(app, "today");
        let _ = app.emit("ozzie:open-page", ());
    }

    /// ClosedChecks.kt by its JNI name; the app's class loader takes it with dots.
    const CLOSED_CHECKS: &str = "church/ozzie/app/ClosedChecks";

    /// Runs `f` with Ozzie's `ClosedChecks` class and the application Context Tauri's runtime gave ndk-context, loaded
    /// through the app's own class loader (this thread may not be one Java started). Every failure is None.
    fn with_closed_checks<T>(f: impl FnOnce(&mut JNIEnv, &JObject, &JClass) -> jni::errors::Result<T>) -> Option<T> {
        let context = catch_unwind(ndk_context::android_context).ok()?;
        if context.vm().is_null() || context.context().is_null() {
            return None;
        }
        // SAFETY: the JavaVM pointer Tauri's Android runtime gave ndk-context; valid for the life of the process.
        let vm = unsafe { JavaVM::from_raw(context.vm().cast()) }.ok()?;
        let mut env = vm.attach_current_thread().ok()?;
        // SAFETY: a global reference to the application Context, held by the runtime for the life of the process; never
        // deleted here.
        let app = unsafe { JObject::from_raw(context.context().cast()) };
        let result = env.with_local_frame(16, |env| {
            let loader = env.call_method(&app, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?.l()?;
            let name = env.new_string(CLOSED_CHECKS.replace('/', "."))?;
            let class = env.call_method(&loader, "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;", &[JValue::Object(&name)])?.l()?;
            f(env, &app, &JClass::from(class))
        });
        if env.exception_check().unwrap_or(true) {
            let _ = env.exception_clear();
        }
        result.ok()
    }

    pub fn sync(dir: Option<PathBuf>, on: bool, interval_minutes: u32) -> &'static str {
        // The church's own zone for the engine's test; none yet (no check of it saved): the phone's, Kotlin's default.
        let zone = dir.as_deref().and_then(closed_check::church_zone).unwrap_or_else(|| "".into());
        let state = with_closed_checks(|env, app, class| {
            let (zone, prelude) = (env.new_string(&zone)?, env.new_string(CLOCKLESS)?);
            let state = env
                .call_static_method(
                    class,
                    "sync",
                    "(Landroid/content/Context;ZJLjava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
                    &[JValue::Object(app), JValue::Bool(on.into()), JValue::Long(interval_minutes.into()), JValue::Object(&zone), JValue::Object(&prelude)],
                )?
                .l()?;
            Ok(String::from(env.get_string(&JString::from(state))?))
        });
        state.and_then(|s| STATES.iter().copied().find(|k| *k == s)).unwrap_or("unknown")
    }

    /// Whether Ozzie may show notices (`notices_before_asking`, `notices_asked`), asking the phone's question only when
    /// `ask` (the person pressed the button).
    pub fn notices<R: tauri::Runtime>(app: &tauri::AppHandle<R>, ask: bool) -> &'static str {
        use tauri_plugin_notification::NotificationExt;
        let allowed = || {
            with_closed_checks(|env, app, class| {
                env.call_static_method(class, "noticesAllowed", "(Landroid/content/Context;)Z", &[JValue::Object(app)])?.z()
            })
        };
        let notification = app.notification();
        match notices_before_asking(allowed(), || notification.permission_state().ok(), ask) {
            NoticesStep::Answer(words) => words,
            NoticesStep::Ask => notices_asked(notification.request_permission().ok(), allowed()),
        }
    }

    /// A page's notice through ClosedNotices.show (`show_notice`); None when Kotlin couldn't be asked.
    pub fn show(title: &str, text: &str) -> Option<bool> {
        with_closed_checks(|env, app, class| {
            let (title, text) = (env.new_string(title)?, env.new_string(text)?);
            env.call_static_method(class, "showNotice", "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)Z", &[
                JValue::Object(app),
                JValue::Object(&title),
                JValue::Object(&text),
            ])?
            .z()
        })
    }

    pub fn open_settings() -> bool {
        with_closed_checks(|env, app, class| {
            env.call_static_method(class, "openNoticeSettings", "(Landroid/content/Context;)Z", &[JValue::Object(app)])?.z()
        })
        .unwrap_or(false)
    }

    /// Whether Android blocks Ozzie's background data (`ClosedChecks.backgroundData`, slice 6), as a closed word.
    pub fn background_data() -> &'static str {
        data_word(with_closed_checks(|env, app, class| {
            let state = env.call_static_method(class, "backgroundData", "(Landroid/content/Context;)Ljava/lang/String;", &[JValue::Object(app)])?.l()?;
            Ok(String::from(env.get_string(&JString::from(state))?))
        }))
    }

    /// Android's page for Ozzie's background data (`ClosedChecks.openDataSettings`, slice 6).
    pub fn open_data_settings() -> bool {
        with_closed_checks(|env, app, class| {
            env.call_static_method(class, "openDataSettings", "(Landroid/content/Context;)Z", &[JValue::Object(app)])?.z()
        })
        .unwrap_or(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ozzie_native_auth::closed_run::RunEnd;
    use ozzie_native_auth::script_engine::ScriptError;

    #[test]
    fn a_run_ending_never_takes_away_a_newer_runs_stop() {
        // Review 3, L1: Android stops run A, and WorkManager starts the work again (run B) while A is still ending.
        let runs = RunStop::new();
        let (a, b) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
        runs.register(&a);
        runs.stop();
        assert!(a.load(Ordering::SeqCst));
        runs.register(&b);
        // A ends after B began: B's stop stays, so Android's stop of B reaches it.
        runs.end(&a);
        assert!(!b.load(Ordering::SeqCst));
        runs.stop();
        assert!(b.load(Ordering::SeqCst));
        // B ends: no run under way, nothing for a stop to set.
        runs.end(&b);
        assert!(runs.slot().is_none());
        runs.stop();
    }

    #[test]
    fn kotlins_marked_answers_are_the_engines_closed_errors() {
        assert_eq!(answer(Some("T{\"a\":1}".into())), Ok("{\"a\":1}".into()));
        assert_eq!(answer(Some("T".into())), Ok(String::new()));
        assert_eq!(answer(Some("E".into())), Err(ScriptError::NoEntry));
        assert_eq!(answer(Some("N".into())), Err(ScriptError::NotText));
        assert_eq!(answer(Some("X".into())), Err(ScriptError::Threw));
        for gone in [Some("U".into()), Some(String::new()), Some("ok".into()), None] {
            assert_eq!(answer(gone), Err(ScriptError::Unavailable));
        }
    }

    #[test]
    fn a_runs_end_is_told_to_the_worker_in_closed_words() {
        assert_eq!(words(&RunEnd::NotDue), "not-due");
        assert_eq!(words(&RunEnd::Busy), "busy");
        assert_eq!(words(&RunEnd::Ran { outcome: "ok".into(), notices: 1 }), "ran ok 1");
        assert_eq!(words(&RunEnd::Unavailable("engine")), "unavailable engine");
        assert_eq!(words(&RunEnd::Conflicted), "conflicted");
    }

    #[test]
    fn keeping_watch_is_told_granted_prompt_or_denied_from_what_android_says_and_asks_only_when_told() {
        use tauri::plugin::PermissionState::{Denied, Granted, Prompt, PromptWithRationale};
        let never = || -> Option<tauri::plugin::PermissionState> { panic!("the plugin asked with notices allowed") };
        // Allowed (Android's switch for Ozzie and its channel both on): granted, nothing else asked of Android.
        for ask in [false, true] {
            assert_eq!(notices_before_asking(Some(true), never, ask), NoticesStep::Answer("granted"));
        }
        // Not allowed and Android can't ask (said no, once or for good; allowed but the channel turned off; or the
        // plugin couldn't tell): off, and the phone's settings offered. Never asked, even when told to.
        for state in [Some(Denied), Some(PromptWithRationale), Some(Granted), None] {
            for ask in [false, true] {
                assert_eq!(notices_before_asking(Some(false), || state, ask), NoticesStep::Answer("denied"), "{state:?}");
            }
        }
        // Android can still ask (13 and later, before any answer): the button, and the question only when it is pressed.
        assert_eq!(notices_before_asking(Some(false), || Some(Prompt), false), NoticesStep::Answer("prompt"));
        assert_eq!(notices_before_asking(Some(false), || Some(Prompt), true), NoticesStep::Ask);
        // Ozzie's own check couldn't be read: unknown, unless Android can still ask.
        for state in [Some(Denied), Some(PromptWithRationale), Some(Granted), None] {
            assert_eq!(notices_before_asking(None, || state, true), NoticesStep::Answer("unknown"), "{state:?}");
        }
        assert_eq!(notices_before_asking(None, || Some(Prompt), false), NoticesStep::Answer("prompt"));
        // After the question: what the person answered, and Android read again (review 1, P3: a channel turned off
        // still keeps notices off after a yes).
        assert_eq!(notices_asked(Some(Granted), Some(true)), "granted");
        assert_eq!(notices_asked(Some(Granted), None), "granted");
        assert_eq!(notices_asked(Some(Granted), Some(false)), "denied");
        for no in [Denied, PromptWithRationale, Prompt] {
            for allowed in [Some(true), Some(false), None] {
                assert_eq!(notices_asked(Some(no), allowed), "denied", "{no:?}");
            }
        }
        assert_eq!(notices_asked(None, Some(false)), "unknown");
    }

    #[test]
    fn a_page_notice_counts_as_shown_only_when_android_showed_it() {
        // ClosedNotices.show's answer (review 1c): shown, or not (notices off, the channel turned off, or showing failed),
        // or no answer from Kotlin at all.
        assert_eq!(page_notice_shown(Some(true)), Ok(()));
        assert_eq!(page_notice_shown(Some(false)), Err("notification-unavailable"));
        assert_eq!(page_notice_shown(None), Err("notification-unavailable"));
    }

    #[test]
    fn on_the_mac_keeping_watchs_phone_commands_do_nothing() {
        let app = tauri::test::mock_app();
        let handle = app.handle().clone();
        tauri::async_runtime::block_on(async {
            assert_eq!(closed_checks_sync(handle.clone(), true, 60).await, "off");
            assert_eq!(notices_state(handle.clone()).await, "unknown");
            assert_eq!(ask_for_notices(handle.clone()).await, "unknown");
            assert_eq!(open_notice_settings().await, Err("unavailable"));
            // Slice 6: only Android blocks an app's background data; a Mac (and an iPhone) can't say, and opens nothing.
            assert_eq!(background_data_state().await, "unknown");
            assert_eq!(open_background_data_settings().await, Err("unavailable"));
            // Owner decision 2026-12-09, item 7: only an iPhone or iPad says whether Background App Refresh is off.
            assert_eq!(background_refresh_state().await, "unknown");
            assert_eq!(open_background_refresh_settings().await, Err("unavailable"));
        });
        assert!(STATES.contains(&"off") && STATES.contains(&"unknown"));
    }

    #[test]
    fn whether_android_blocks_ozzies_background_data_is_one_of_three_closed_words() {
        // Slice 6: Kotlin's ClosedChecks.backgroundData answers one of these; anything else, or no answer, is unknown.
        assert_eq!(DATA_STATES, ["blocked", "allowed", "unknown"]);
        for word in DATA_STATES {
            assert_eq!(data_word(Some(word.into())), word);
        }
        for odd in [Some("BLOCKED".into()), Some("restricted".into()), Some(String::new()), Some(" blocked".into()), None] {
            assert_eq!(data_word(odd.clone()), "unknown", "{odd:?}");
        }
    }
}

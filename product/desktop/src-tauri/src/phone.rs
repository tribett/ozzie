//! Ozzie on iPhone and Android (issue 76; docs/planning/mobile-basics.md): what only the phone apps do. Not in the Mac
//! app at all (main.rs has `#[cfg(mobile)] mod phone;`).
//!
//! Signing in to Planning Center: a phone has no loopback receiver, so the sign-in page opens in a sheet over Ozzie
//! (`open_sign_in`; sign_in_sheet.rs, 2026-12-10), or in the phone's browser where there is no sheet, and Planning
//! Center returns to `oauth::PHONE_REDIRECT_URI` on ozzie.church. An iPhone's sheet ends on that address and hands it
//! back to the sign-in it was opened for; otherwise the phone opens Ozzie for it through its verified link (the intent
//! filter in AndroidManifest.xml and the `applinks:ozzie.church` entitlement; ozzie.church's `.well-known` files name
//! the app), which goes to the sign-in waiting (`take_link`). Either way the address is checked by that sign-in as the
//! Mac's loopback checks its callback (core `phone_return::hand_over`). main.rs `watch_sign_in` then brings Ozzie
//! forward and tells the page, as on the Mac.
//!
//! The address carries Planning Center's one-time code and state, so it stays native: it arrives in Rust straight from
//! the platform (iOS: the sheet's answer, or tao's `RunEvent::Opened`; Android: `MainActivity.onNewIntent`, through
//! `Java_church_ozzie_app_MainActivity_signInReturned`), and no event the page can listen to ever carries it. That is
//! why Tauri's deep-link plugin is not used: it sends every link it sees to the page as `deep-link://new-url`.
use crate::sign_in_sheet::{self, Then};
use ozzie_native_auth::oauth::{AuthController, AuthError, ConnectionStatus};
use ozzie_native_auth::phone_return;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

/// The app, once started, for a link that arrives from the platform; and in debug builds where `note_link` writes.
struct Returns {
    app: tauri::AppHandle,
    notes: Option<PathBuf>,
}
static RETURNS: OnceLock<Returns> = OnceLock::new();

/// The phone's plugins: the browser for the sign-in page, and Ozzie's own plugin for Visitor cards (phone_cards.rs;
/// Kotlin on Android, Swift on an iPhone). Their commands are granted to no page (capabilities/main.json); the cards
/// plugin has none.
pub fn plugins(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    let builder = builder.plugin(tauri_plugin_opener::init());
    let builder = builder.plugin(tauri_plugin_ozzie_cards::init());
    builder
}

/// First, before anything reads a secret: on an iPhone, Ozzie's folders and the web view's are marked to be left out of
/// its backups (phone_backups.rs; on Android the manifest does it), and the first start of a new install removes
/// Ozzie's Keychain items an earlier, deleted install left, so deleting Ozzie signs it out (core device_store.rs).
/// Until that and its marker have both worked, core refuses every secret and each later use tries again (a phone locked
/// at launch), so a failure here needs nothing more from the app. Without a data folder it can't work, and secrets stay
/// shut.
pub fn first_start(app: &tauri::App) {
    #[cfg(target_os = "ios")]
    if let Ok(home) = app.path().home_dir() {
        let _ = crate::phone_backups::keep_out_of_backups(&home);
    }
    #[cfg(target_os = "ios")]
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = ozzie_native_auth::phone_store_forget_after_reinstall(&dir);
    }
    #[cfg(not(target_os = "ios"))]
    let _ = app;
}

/// At start, on a phone.
pub fn setup(app: &tauri::App) {
    // Debug builds: where `note_link` writes, found now on the main thread (on Android the path comes from Kotlin).
    #[cfg(debug_assertions)]
    let notes = app.path().app_data_dir().ok();
    #[cfg(not(debug_assertions))]
    let notes = None;
    let _ = RETURNS.set(Returns {
        app: app.handle().clone(),
        notes,
    });
    crate::phone_cards::manage(app);
    #[cfg(debug_assertions)]
    store_check(app);
    #[cfg(debug_assertions)]
    sheet_check(app);
}

/// iPhone, on the scene lifecycle (issue 188): Ozzie's window is made once iOS connects the scene it belongs in
/// (`RunEvent::SceneRequested`, from the patched tao in vendor/tao), never at start, so it is made inside its scene: on
/// iOS 26 a window made before its scene and attached to it later draws the share sheet and other system sheets wrongly.
/// Ozzie itself still starts at launch, so the launch handlers for checks while closed are in place in time, and a launch
/// for a check while closed makes no window at all. If iOS later takes the scene away to free memory, the window goes with
/// it (main.rs keeps Ozzie running) and the scene that replaces it gets a new one.
///
/// A link the phone opened Ozzie with (a verified universal link) comes as `RunEvent::Opened`, in Rust only, after the
/// window when it launched Ozzie.
pub fn on_run_event(app: &tauri::AppHandle, event: &tauri::RunEvent) {
    #[cfg(target_os = "ios")]
    match event {
        tauri::RunEvent::SceneRequested { .. } => make_window(app),
        tauri::RunEvent::Opened { urls } => {
            // tao has already parsed the address (an explicit :443 would be gone); Android hands over the original
            // text.
            for url in urls {
                link_arrived(url.as_str());
            }
        }
        _ => {}
    }
    #[cfg(not(target_os = "ios"))]
    let _ = (app, event);
}

/// What the page is told on an iPad, and nothing else: the web view of an iPhone-only app, as Ozzie is, may call an iPad
/// an iPhone (WebKit's UserAgentIOS.mm, for an app iPadOS runs in its older iPhone mode; read 2026-12-23).
#[cfg(target_os = "ios")]
const ON_IPAD: &str = "window.ozzieOnIPad = true;";

/// The window described in tauri.ios.conf.json (`create: false` there), once, in the scene iOS just connected.
#[cfg(target_os = "ios")]
fn make_window(app: &tauri::AppHandle) {
    if app.get_webview_window("main").is_some() {
        return;
    }
    let Some(config) = app.config().app.windows.iter().find(|window| window.label == "main") else {
        return;
    };
    let made = tauri::WebviewWindowBuilder::from_config(app, config).and_then(|window| {
        // Before the page starts, so its words and Swift's name one device (phone.ts `markPhone`).
        let window = if tauri_plugin_ozzie_cards::closed::on_ipad() { window.initialization_script(ON_IPAD) } else { window };
        window.build()
    });
    if let Err(error) = made {
        // Never expected: Tauri's own start would have stopped Ozzie here. Debug builds say so (`notes`).
        if let Some(dir) = RETURNS.get().and_then(|returns| returns.notes.clone()) {
            let _ = std::fs::create_dir_all(&dir);
            let _ = std::fs::write(dir.join("window.txt"), format!("not made: {error}\n"));
        }
    }
}

/// Android: `MainActivity` hands over the address of a link the phone opened Ozzie with (an App Link), as the phone
/// gave it, before any parsing: from `onNewIntent`, and from `onCreate` for a new launch only (not a window Android
/// restores from saved state or Recents relaunches with its old intent). Before the app has started (`RETURNS` unset)
/// it is ignored, as is a link with no sign-in waiting (`take_link`); a link replayed to a sign-in waiting is refused
/// by that sign-in's state check.
#[cfg(target_os = "android")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_church_ozzie_app_MainActivity_signInReturned(
    mut env: jni::JNIEnv<'_>,
    _activity: jni::objects::JObject<'_>,
    link: jni::objects::JString<'_>,
) {
    let link = match env.get_string(&link) {
        Ok(text) => zeroize::Zeroizing::new(String::from(text)),
        Err(_) => {
            let _ = env.exception_clear();
            return;
        }
    };
    link_arrived(&link);
}

/// Opens one of Ozzie's fixed pages in the phone's browser: "Open in Planning Center" (planning_center_pages.rs) and the
/// AI companies' and Ozzie's own pages (key_sheet.rs `open_help_page`), each address built and checked in native code
/// before it gets here. Blocks until the phone answers, so it is called off the main thread. False when it wouldn't.
pub fn open_in_browser(app: &tauri::AppHandle, url: &str) -> bool {
    app.opener().open_url(url, None::<&str>).is_ok()
}

/// Opens Planning Center's sign-in page (an authorization address holding the challenge and state only) for `auth`'s
/// sign-in, in a sheet over Ozzie (sign_in_sheet.rs), or as before, in the phone's browser, where the phone has no
/// sheet. Off the main thread. False only when nothing could open it, which has ended that sign-in's own attempt
/// (sign_in_sheet.rs `Attempt::end`): `sign_in` then says so, and stops nothing else (review round 2, finding 3).
///
/// The sheet is for the attempt `auth` began, and only that attempt (sign_in_sheet.rs `Attempt`): asked for only while
/// it still waits, and its answer goes to it alone, never to whichever sign-in is current by then. One already over
/// (Cancel came first) opens nothing, and its own status tells the page. Android answers once its Custom Tab is open;
/// the return comes as the verified link. An iPhone answers only when the sheet ends, so it is asked on a thread of its
/// own and the sign-in goes on at once (sign_in_sheet.rs `sheet_until_it_ends`): its return goes to its own sign-in,
/// a sheet closed or failed ends that attempt alone (core `AuthController::end_waiting`), and Ozzie closes a sheet
/// still showing once its attempt is over. Nothing is held while the phone opens a page, so Cancel never waits for it;
/// a page that can't be closed once open (Android's tab, the browser) and whose attempt was stopped just then may still
/// show, stale; its return is refused, with no code exchanged, and ends no other sign-in (sign_in_sheet.rs
/// `Attempt::open`; review round 3).
pub fn open_sign_in(app: &tauri::AppHandle, url: &str, auth: &Arc<AuthController>) -> bool {
    let Some(attempt) = sign_in_sheet::Attempt::of(auth) else {
        return true;
    };
    if !sign_in_sheet::is_sign_in_page(url) {
        return !attempt.end(None);
    }
    #[cfg(target_os = "ios")]
    {
        let (app, url) = (app.clone(), url.to_owned());
        std::thread::spawn(move || {
            let phone = Phone::of(&app);
            sign_in_sheet::sheet_until_it_ends(&phone, &attempt, &url, sign_in_sheet::CLOSE_EVERY);
        });
        true
    }
    #[cfg(not(target_os = "ios"))]
    {
        sign_in_sheet::open_tab(&Phone::of(app), &attempt, url)
    }
}

/// The phone as the sheet needs it (sign_in_sheet.rs `Phone`): Ozzie's plugin, the browser, core's hand-over, and in
/// debug builds where `note_sheet` and `note_link` write.
struct Phone<'a> {
    app: &'a tauri::AppHandle,
    native: Option<tauri_plugin_ozzie_cards::Native<tauri::Wry>>,
    notes: Option<PathBuf>,
}
impl<'a> Phone<'a> {
    fn of(app: &'a tauri::AppHandle) -> Phone<'a> {
        Phone {
            app,
            native: native(app),
            notes: RETURNS.get().and_then(|returns| returns.notes.clone()),
        }
    }
}
impl sign_in_sheet::Phone for Phone<'_> {
    /// The plugin's sheet, and its answer as what happened. Waits for the answer, so never on the main thread. No
    /// plugin (never expected): no sheet, so the browser, as before.
    fn sheet(&self, ask: serde_json::Value) -> Then {
        match &self.native {
            Some(native) => sign_in_sheet::then(native.run("openSignInSheet", ask)),
            None => Then::Fallback,
        }
    }
    /// An iPhone's sheet, closed by its ticket if it still shows. (Android's tab can't be closed: it closes on the
    /// return, or the person closes it, and its sign-in waits until Cancel or its five minutes.)
    #[cfg(target_os = "ios")]
    fn close(&self, ticket: u64) {
        if let Some(native) = &self.native {
            let _ = native.run::<serde::de::IgnoredAny>("closeSignInSheet", sign_in_sheet::close(ticket));
        }
    }
    /// The phone's browser, where it has no sheet. An iPhone asks Ozzie's plugin (`openSignInPage`), which answers once
    /// iOS says whether the phone's default browser has the page, or after a few seconds as opened (review round 3,
    /// finding 3); Android, and an iPhone without the plugin (never expected), Tauri's opener, as before.
    fn browser(&self, page: &str) -> bool {
        #[cfg(target_os = "ios")]
        if let Some(native) = &self.native {
            return sign_in_sheet::opened(native.run("openSignInPage", sign_in_sheet::ask_browser(page)));
        }
        open_in_browser(self.app, page)
    }
    /// A return the sheet handed back, to its own sign-in (already off the main thread).
    fn hand_over(&self, auth: &AuthController, link: &str) -> Result<ConnectionStatus, AuthError> {
        let outcome = phone_return::hand_over(auth, link);
        note_link(self.notes.clone(), &match &outcome {
            Ok(status) => format!("{:?}", status.state),
            Err(error) => format!("{error:?}"),
        });
        outcome
    }
    fn note(&self, word: &str) {
        note_sheet(self.notes.clone(), word);
    }
}

/// Ozzie's phone plugin, once it is set up.
fn native(app: &tauri::AppHandle) -> Option<tauri_plugin_ozzie_cards::Native<tauri::Wry>> {
    app.try_state::<tauri_plugin_ozzie_cards::Native<tauri::Wry>>()
        .map(|native| native.inner().clone())
}

fn link_arrived(link: &str) {
    if let Some(returns) = RETURNS.get() {
        take_link(&returns.app, link, returns.notes.clone());
    }
}

/// A link the phone opened Ozzie with. Only the sign-in return is looked at, as the text it arrived as; it goes to the
/// sign-in waiting, off the main thread, and nothing of it is kept, written or sent to the page. A link that starts
/// Ozzie afresh (the phone closed it while the browser was open) is not acted on: an attempt's secret lives only in
/// memory, so a fresh start has no sign-in waiting, and the person signs in again.
fn take_link(app: &tauri::AppHandle, link: &str, notes: Option<PathBuf>) {
    if !phone_return::is_return_link(link) {
        return;
    }
    let Some(auth) = app.state::<crate::Consumer>().0.current() else {
        note_link(notes, "no sign-in waiting");
        return;
    };
    let link = zeroize::Zeroizing::new(link.to_owned());
    std::thread::spawn(move || {
        let outcome = phone_return::hand_over(&auth, &link);
        note_link(
            notes,
            &match outcome {
                Ok(status) => format!("{:?}", status.state),
                Err(error) => format!("{error:?}"),
            },
        );
    });
}

/// Debug phone builds only (`notes` is None in a release): how the last return link went, in a word (never the link,
/// its code or its state), in `sign-in-link.txt` in the app's data folder, so a test can see the link reached the
/// sign-in.
fn note_link(notes: Option<PathBuf>, outcome: &str) {
    if let Some(dir) = notes {
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join("sign-in-link.txt"), format!("{outcome}\n"));
    }
}

/// Debug phone builds only (`notes` is None in a release): how the last sign-in sheet went, in a word (never an address
/// it opened or returned), in `sign-in-sheet.txt` beside `sign-in-link.txt`.
fn note_sheet(notes: Option<PathBuf>, outcome: &str) {
    if let Some(dir) = notes {
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join("sign-in-sheet.txt"), format!("{outcome}\n"));
    }
}

/// Debug phone builds only, never a release: the sheet's way back, checked without Planning Center. When a file named
/// `sign-in-sheet.request` is in the app's data folder at start (put there with adb or simctl), it is read and removed,
/// and a few seconds later, once Ozzie's window is up, the sheet opens at the address it holds, which must be a page on
/// the phone itself (sign_in_sheet.rs `ask_loopback`), through the same plugin call as a sign-in, with a ticket of its
/// own. A page there that sends the sheet on to the return address with a fictional code and state shows the return
/// reaching the sign-in path (as a verified link goes, there being no attempt of its own): `sign-in-link.txt` says how
/// it went ("no sign-in waiting", or the waiting sign-in's refusal), and `sign-in-sheet.txt` how the sheet ended
/// (sign_in_sheet.rs `word`; "refused" when the address wasn't such a page).
#[cfg(debug_assertions)]
fn sheet_check(app: &tauri::App) {
    let Ok(dir) = app.path().app_data_dir() else {
        return;
    };
    let request = dir.join("sign-in-sheet.request");
    let Ok(page) = std::fs::read_to_string(&request) else {
        return;
    };
    if std::fs::remove_file(&request).is_err() {
        return;
    }
    let Some(ask) = sign_in_sheet::ask_loopback(page.trim(), sign_in_sheet::next_ticket()) else {
        note_sheet(Some(dir), "refused");
        return;
    };
    let app = app.handle().clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(3));
        let phone = Phone::of(&app);
        if phone.native.is_none() {
            return;
        }
        let then = sign_in_sheet::Phone::sheet(&phone, ask);
        sign_in_sheet::Phone::note(&phone, sign_in_sheet::word(&then));
        if let Then::HandOver(link) = then {
            take_link(&app, &link, phone.notes.clone());
        }
    });
}

/// Debug phone builds only, never a release: the key store's round trip with a fictional value
/// (`ozzie_native_auth::phone_store_round_trip`), run when a file named `store-check.request` is in the app's data
/// folder (put there with adb or simctl). How each step went, never a value, is written beside it as `store-check.txt`.
#[cfg(debug_assertions)]
fn store_check(app: &tauri::App) {
    let Ok(dir) = app.path().app_data_dir() else {
        return;
    };
    // iPhone: `store-keep.request` saves one fictional item, answered in `store-keep.txt`, which the round trip then
    // reports as present (a restart keeps it) or gone (a new install forgot it).
    #[cfg(target_os = "ios")]
    if std::fs::remove_file(dir.join("store-keep.request")).is_ok() {
        let answer = ozzie_native_auth::phone_store_keep_for_reinstall_check();
        let _ = std::fs::write(dir.join("store-keep.txt"), format!("{answer}\n"));
    }
    if std::fs::remove_file(dir.join("store-check.request")).is_err() {
        return;
    }
    std::thread::spawn(move || {
        let answer = ozzie_native_auth::phone_store_round_trip();
        let _ = std::fs::write(dir.join("store-check.txt"), format!("{answer}\n"));
    });
}

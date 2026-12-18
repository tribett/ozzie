//! Ozzie's phone plugin for Visitor cards (issue 76; docs/planning/mobile-cards.md, slices 1 to 5). Its Kotlin side
//! (android/) and its Swift side (ios/, slice 5) answer the same calls with the same codes: `readCardText` (a photo
//! in, pieces of text out: on Android ML Kit in an isolated process with no network, on an iPhone Apple Vision in
//! Ozzie's own process, as on the Mac) and `stopReader` (the reading ends), and for "Choose card photos"
//! `chooseCardPhotos` (Ozzie's own question: the camera or the phone's photos, the photos kept in memory),
//! `nextCardPhoto` (one of them, handed over once) and `forgetCardPhotos`, and `copyCardList` (slice 4: "Copy the
//! reviewed list" on the clipboard, marked sensitive on Android, kept off other devices on an iPhone), and `shareNote`
//! ("Looks good — I'll send it": a note in the phone's own share sheet, the app's src/phone_share.rs). The page never
//! calls it: it has no commands and no permissions (build.rs), and Ozzie's own card commands (the app's
//! src/phone_cards.rs) call it from Rust through `Native::run`.
use serde::Serialize;
use serde::de::DeserializeOwned;
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Manager, Runtime};

/// The Kotlin plugin's class (android/src/main/java/church/ozzie/cards/CardsPlugin.kt).
#[cfg(target_os = "android")]
const KOTLIN_PACKAGE: &str = "church.ozzie.cards";
#[cfg(target_os = "android")]
const KOTLIN_CLASS: &str = "CardsPlugin";

// The Swift plugin (ios/Sources/OzzieCards/CardsPlugin.swift, `@_cdecl("init_plugin_ozzie_cards")`).
#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_ozzie_cards);

/// Checks while Ozzie is closed on an iPhone (slice 5 of docs/planning/mobile-checks-while-closed.md): Ozzie's Swift
/// for them is in this package too (ios/Sources/OzzieCards/ClosedChecks.swift), so the app reaches it through here.
#[cfg(target_os = "ios")]
pub mod closed;

/// The way to the Kotlin or Swift plugin, managed by the app once the plugin is set up.
pub struct Native<R: Runtime> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    handle: tauri::plugin::PluginHandle<R>,
    _runtime: std::marker::PhantomData<fn() -> R>,
}

impl<R: Runtime> Clone for Native<R> {
    fn clone(&self) -> Self {
        Self {
            #[cfg(any(target_os = "android", target_os = "ios"))]
            handle: self.handle.clone(),
            _runtime: std::marker::PhantomData,
        }
    }
}

impl<R: Runtime> Native<R> {
    /// Runs one of the plugin's calls and waits for its answer, so never on the main thread (Kotlin answers there, and
    /// the Swift plugin shows its screens there). A refusal gives back the plugin's code alone, never its message;
    /// anything else that goes wrong gives back no code.
    pub fn run<T: DeserializeOwned>(
        &self,
        command: &str,
        payload: impl Serialize,
    ) -> Result<T, Option<String>> {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            self.handle
                .run_mobile_plugin(command, payload)
                .map_err(|error| match error {
                    tauri::plugin::mobile::PluginInvokeError::InvokeRejected(refusal) => {
                        refusal.code
                    }
                    _ => None,
                })
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let _ = (command, payload);
            Err(None)
        }
    }
}

/// The plugin, named `ozzie-cards`. On Android it loads the Kotlin plugin, on an iPhone the Swift one, and manages a
/// `Native` for the app.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ozzie-cards")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let native = Native {
                handle: api.register_android_plugin(KOTLIN_PACKAGE, KOTLIN_CLASS)?,
                _runtime: std::marker::PhantomData,
            };
            #[cfg(target_os = "ios")]
            let native = Native {
                handle: api.register_ios_plugin(init_plugin_ozzie_cards)?,
                _runtime: std::marker::PhantomData,
            };
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            let native = {
                let _ = api;
                Native::<R> {
                    _runtime: std::marker::PhantomData,
                }
            };
            app.manage(native);
            Ok(())
        })
        .build()
}

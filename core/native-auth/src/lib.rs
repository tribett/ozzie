//! Native authentication and Planning Center reads (GET-only), plus the one change a person
//! confirms (`change`); Sunday production issuance remains unavailable.
pub mod agent;
// Claude through Anthropic's own Messages API: Ozzie's Chat Completions requests and replies, translated.
pub mod anthropic;
pub mod background;
pub mod calendar_link;
pub mod callback;
// Visitor cards: the name on one card looked up in Planning Center People while cards are checked.
pub mod card_lookup;
// Changes in Planning Center, one at a time, with a person's yes: the closed list of writes.
pub mod change;
// Whole-day calendar arithmetic: the own-key route's month, a plan's weekday.
pub mod civil;
pub mod closed_run;
pub mod connections;
pub mod contact;
pub mod credentials;
// iPhone and Android (issue 76): the phone's own store for every secret above, the iPhone Keychain or the Android
// Keystore; nowhere else is there one.
mod device_store;
/// Debug phone builds only: the store's save, read, list, replace and delete, with a fictional value (issue 76).
#[cfg(all(debug_assertions, any(target_os = "ios", target_os = "android")))]
pub use device_store::round_trip as phone_store_round_trip;
/// Debug iPhone builds only: one fictional item kept, to show a new install starts without it (issue 76).
#[cfg(all(debug_assertions, target_os = "ios"))]
pub use device_store::keep_for_reinstall_check as phone_store_keep_for_reinstall_check;
/// iPhone only: a new install of Ozzie starts signed out, though the Keychain outlived the app that was deleted.
#[cfg(target_os = "ios")]
pub use device_store::forget_after_reinstall as phone_store_forget_after_reinstall;
/// Android only: the JavaVM and Context for the store in a process a check while Ozzie is closed started, with no window.
#[cfg(target_os = "android")]
pub use device_store::use_worker_context as phone_store_use_worker_context;
// Where native AI requests may go: the closed list, pinned by tests.
pub mod destinations;
pub mod fixed;
// iPhone and Android: a notice held for quiet hours shown once, by the page or a check while Ozzie is closed.
pub mod held_notice;
pub mod hosted;
pub mod in_use;
pub mod just_read;
pub mod ledger;
pub mod lifetime;
// AI on this Mac: Ollama or LM Studio on 127.0.0.1 only, found, chosen and checked before it is in use.
pub mod local_ai;
// AI on this Mac that Ozzie downloads and sets up itself: the catalogue's three models through Ollama on 127.0.0.1.
pub mod local_models;
pub mod model;
pub mod name_guard;
pub mod oauth;
// Getting Ollama itself, when the person asks: its official macOS app from ollama.com, proved to be Ollama's own signed
// and notarized app before it is moved into Applications or opened.
pub mod ollama_install;
// The church's own AI key: company presets (providers.json), request rules, the key check and its save.
pub mod own_key;
// "A notice on your phone": the fixed line, the channel and the one request to ntfy.sh.
pub mod phone_notice;
pub mod phone_schedule;
// iPhone and Android (issue 76): a sign-in's way back through ozzie.church's verified link, with the loopback's checks.
pub mod phone_return;
pub mod provider;
pub mod responsibilities;
pub mod script_engine;
pub mod shared_check;
// "Add a list from a private link": a published sheet read through the calendar links' guarded client and store.
pub mod sheet_link;
pub mod shortcuts_check;

pub mod source;

pub mod sunday;
pub mod sunday_check;
pub mod sunday_picker;
pub mod sunday_read;
// Which copy of Ozzie this build is (the real app or the test copy) and the Keychain names that follow from it.
pub mod variant;
// iPhone and Android: what a check while Ozzie is closed needs of the page's stored values, kept in watch.json.
pub mod watch_file;

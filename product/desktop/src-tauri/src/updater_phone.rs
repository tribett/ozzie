//! New versions of Ozzie on a phone (spike, issue 76; docs/planning/mobile-spike.md): none from Ozzie itself. A phone
//! gets new versions from the App Store or Google Play, and tauri-plugin-updater is empty on iOS and Android, so this
//! stands in for updater.rs there with the same names the rest of the app uses. The page's four commands answer that
//! nothing is offered here, and nothing is ever checked, downloaded or installed.
use std::path::{Path, PathBuf};

/// The same places as updater.rs; on a phone Ozzie is never an app it may replace.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Place {
    App,
    NotAnApp,
    MoveToApplications,
}
/// On a phone there is no `<name>.app/Contents/MacOS/<file>` to find.
pub fn bundle_of(_exe: &Path) -> (Place, Option<PathBuf>) {
    (Place::NotAnApp, None)
}
/// The view updater.rs's `update_status` gives, as the page reads it: nothing to check and nowhere to install.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateView {
    pub current: String,
    pub automatic: bool,
    pub last_checked_ms: Option<u64>,
    pub phase: &'static str,
    pub available: Option<String>,
    pub problem: Option<&'static str>,
    pub place: Place,
    pub autopilot: bool,
    pub probe: bool,
}
fn view(app: &tauri::AppHandle) -> UpdateView {
    UpdateView {
        current: app.package_info().version.to_string(),
        automatic: false,
        last_checked_ms: None,
        phase: "idle",
        available: None,
        problem: None,
        place: Place::NotAnApp,
        autopilot: false,
        probe: false,
    }
}
pub fn manage(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
}
pub fn setup(_app: &tauri::App) {}
pub fn on_wake(_app: &tauri::AppHandle, _now_ms: u64) {}

#[tauri::command]
pub fn update_status(app: tauri::AppHandle) -> UpdateView {
    view(&app)
}
#[tauri::command]
pub async fn update_check(app: tauri::AppHandle) -> Result<UpdateView, ()> {
    Ok(view(&app))
}
#[tauri::command]
pub fn update_set_automatic(app: tauri::AppHandle, on: bool) -> UpdateView {
    let _ = on;
    view(&app)
}
#[tauri::command]
pub fn update_install(app: tauri::AppHandle) -> UpdateView {
    view(&app)
}

//! Where Ozzie runs, on a phone (spike, issue 76; docs/planning/mobile-spike.md): always where the store put it. This
//! stands in for install_place.rs (a Mac's disk image, Downloads and "Move Ozzie to your Applications folder"), with the
//! same names the rest of the app uses, so the page never asks to move Ozzie and nothing is ever moved.

/// The same places as install_place.rs; a phone's copy is never one to ask about.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Opened {
    InPlace,
    NotAnApp,
    DiskImage,
    Translocated,
}
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceView {
    pub opened: Opened,
    pub asks: bool,
}
/// The same answers as install_place.rs; on a phone the only one is "nothing to do".
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Moved {
    Reopening,
    OpeningInstalled,
    InUse,
    Taken,
    Failed,
    NotNeeded,
}
pub fn setup(_app: &tauri::App) {}

#[tauri::command]
pub async fn install_place() -> PlaceView {
    PlaceView {
        opened: Opened::InPlace,
        asks: false,
    }
}
#[tauri::command]
pub async fn install_place_move(app: tauri::AppHandle) -> Moved {
    let _ = app;
    Moved::NotNeeded
}

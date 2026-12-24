//! The page's side of watch.json on a phone (core native-auth watch_file.rs; docs/planning/mobile-checks-while-closed.md
//! 2.3, slice 1): read it, write one key with the revision last seen, and copy the page's values in once. The page calls
//! these only on a phone (product/desktop/src/device-storage.ts).
use ozzie_native_auth::watch_file::{self, Snapshot, WatchError, Written};
use std::collections::BTreeMap;
use std::path::PathBuf;

/// Whether watch.json still lists `service_type_id` as watched for `organization` (closed_run.rs `lists_service`).
#[cfg(mobile)]
pub fn lists_service(
    app: &tauri::AppHandle,
    organization: &str,
    service_type_id: &str,
) -> Result<bool, WatchError> {
    let snapshot = watch_file::read(&folder(app)?)?;
    Ok(ozzie_native_auth::closed_run::lists_service(
        &snapshot,
        organization,
        service_type_id,
    ))
}

#[tauri::command]
pub async fn watch_read(app: tauri::AppHandle) -> Result<Snapshot, WatchError> {
    let dir = folder(&app)?;
    blocking(move || watch_file::read(&dir)).await
}

#[tauri::command]
pub async fn watch_write(
    app: tauri::AppHandle,
    key: String,
    value: Option<String>,
    expected_rev: u64,
) -> Result<Written, WatchError> {
    let dir = folder(&app)?;
    blocking(move || watch_file::write(&dir, &key, value.as_deref(), expected_rev)).await
}

#[tauri::command]
pub async fn watch_copy_once(
    app: tauri::AppHandle,
    entries: BTreeMap<String, String>,
) -> Result<Snapshot, WatchError> {
    let dir = folder(&app)?;
    blocking(move || watch_file::copy_once(&dir, &entries)).await
}

/// Runs the file work (a read, or a write and its sync, under watch_file's lock) on the blocking pool, off the async
/// runtime's own threads; one that couldn't finish answers unavailable.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, WatchError> + Send + 'static,
) -> Result<T, WatchError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .unwrap_or(Err(WatchError::Unavailable))
}

fn folder(app: &tauri::AppHandle) -> Result<PathBuf, WatchError> {
    use tauri::Manager;
    folder_of(cfg!(mobile), app.path().app_data_dir().ok())
}
/// Where watch.json is: Ozzie's app data folder, on a phone only. On the Mac the page keeps these values in its own
/// storage alone, as before, and no file is made.
fn folder_of(on_phone: bool, data: Option<PathBuf>) -> Result<PathBuf, WatchError> {
    data.filter(|_| on_phone).ok_or(WatchError::Unavailable)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_file_is_kept_in_the_app_data_folder_on_a_phone_and_nowhere_on_the_mac() {
        let data = std::env::temp_dir().join("ozzie-watch-command");
        assert_eq!(folder_of(true, Some(data.clone())), Ok(data.clone()));
        assert_eq!(folder_of(true, None), Err(WatchError::Unavailable));
        assert_eq!(folder_of(false, Some(data)), Err(WatchError::Unavailable));
        // These tests run on the Mac: its commands answer unavailable and touch nothing.
        assert!(!cfg!(mobile));
    }

    #[test]
    fn the_three_commands_are_registered_and_run_off_the_main_thread() {
        let main = include_str!("main.rs");
        let list = &main[main.find("tauri::generate_handler![").unwrap()..];
        let list = &list[..list.find("])").unwrap()];
        for command in ["watch_read", "watch_write", "watch_copy_once"] {
            assert!(list.contains(&format!("watch::{command},")), "{command}");
        }
        let own = include_str!("watch.rs");
        assert_eq!(
            own.matches("#[tauri::command]\npub async fn watch_")
                .count(),
            3
        );
        // The file work blocks (a read, a write and its sync), so it runs on the blocking pool, never on the runtime's
        // own threads (review of slice 1, L3).
        for command in ["watch_read", "watch_write", "watch_copy_once"] {
            let body = &own[own.find(&format!("pub async fn {command}(")).unwrap()..];
            let body = &body[..body.find("\n}\n").unwrap()];
            assert!(body.contains("blocking(move ||"), "{command}");
        }
        assert!(own.contains("tauri::async_runtime::spawn_blocking(work)"));
    }
}

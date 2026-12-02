//! "Share these rules" and "Add rules from a file" on Church rules (issue 67, owner decision 2026-12-01: a rules file the
//! person sends themselves; nothing goes through ozzie.church). Two of Ozzie's own panels, and nothing else:
//!
//! - Saving: the page makes the file's text (core/src/rules-file.ts `rulesFileOf`); this side checks it is a Church rules
//!   file that names only what such a file may hold (`check_outgoing`: the schema marker, and no field outside the closed
//!   list, so an entry about one person or a typed note can't be written even if the page sent one), then shows the save
//!   panel and writes that text to the one place the person chose, never through a link put there. Nowhere else is
//!   written: no partial file beside it, no copy, nothing kept.
//! - Adding: the open panel, for one JSON file; the chosen file is read once, as a regular file not followed through a
//!   link, at most `MAX_BYTES`, and its text goes to the page, which reads it strictly (`parseRulesFile`) and shows what
//!   would change before anything does. No path is kept or given to the page.
//!
//! Nothing here reads or writes the church's system or the network.
use std::io::{Read as _, Write as _};
use std::os::unix::fs::OpenOptionsExt as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

/// The most a rules file may hold (core/src/rules-file.ts `RULES_FILE_MAX_BYTES`).
pub const MAX_BYTES: usize = 64 * 1024;
/// The schema marker and version every rules file starts with (core `RULES_FILE_FORMAT`, `RULES_FILE_VERSION`).
pub const FORMAT: &str = "ozzie-church-rules";
pub const VERSION: u64 = 1;
/// The fields each level of a rules file may have (core/src/rules-file.ts `RulesFile`), and nothing else: never
/// `person_id`, `note`, `workflow_id`, `step_id` or any other, at any level (review L4).
const KIDS_FIELDS: [&str; 3] = ["id", "min_confirmed", "name"];
const NOTICE_FIELDS: [&str; 2] = ["kind", "level"];
const STOP_FIELDS: [&str; 3] = ["kind", "scope", "labels"];
const ALWAYS_FIELDS: [&str; 4] = ["kind", "action", "scope", "labels"];
const SCOPE_FIELDS: [&str; 3] = ["team_id", "position", "room_id"];
const LABEL_FIELDS: [&str; 2] = ["team", "room"];
const TOP: [&str; 7] = [
    "format", "version", "system", "kids", "notices", "stop", "always",
];
/// The name the save panel offers.
const FILE_NAME: &str = "Church rules.json";

/// Closed codes only (the page has the words for each); never a path or anything from a file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum RulesFileError {
    /// Another of these panels is open.
    Busy,
    /// Not a Church rules file, or not one this version reads (also a file that isn't text).
    NotRules,
    /// Over `MAX_BYTES`.
    TooLarge,
    /// The chosen place couldn't be written (a link there, a folder, permissions).
    NotSaved,
    /// The chosen file couldn't be read (gone, a link, a folder, permissions).
    NotRead,
    /// The panel couldn't be shown.
    Unavailable,
}

/// The text the page asks to save, checked: within the size, the schema marker and version, the seven lists and nothing
/// else at the top, and no field anywhere outside `FIELDS`. The page's own parser is stricter still; this is the last
/// look before anything leaves Ozzie.
pub fn check_outgoing(text: &str) -> Result<(), RulesFileError> {
    if text.len() > MAX_BYTES {
        return Err(RulesFileError::TooLarge);
    }
    let value: serde_json::Value =
        serde_json::from_str(text).map_err(|_| RulesFileError::NotRules)?;
    let top = value.as_object().ok_or(RulesFileError::NotRules)?;
    if top.len() != TOP.len() || !TOP.iter().all(|k| top.contains_key(*k)) {
        return Err(RulesFileError::NotRules);
    }
    if top["format"] != FORMAT || top["version"] != VERSION {
        return Err(RulesFileError::NotRules);
    }
    if !top["system"].is_string() {
        return Err(RulesFileError::NotRules);
    }
    use serde_json::Value;
    let scalar = |v: &Value| v.is_string() || v.is_number();
    // An object with only `fields`, each of them a string or a number.
    let flat = |v: &Value, fields: &[&str]| {
        v.as_object().is_some_and(|m| {
            m.iter()
                .all(|(k, v)| fields.contains(&k.as_str()) && scalar(v))
        })
    };
    // A stop or always entry: its own fields, its kind and action plain, its scope and labels flat.
    let entry = |v: &Value, fields: &[&str]| {
        v.as_object().is_some_and(|m| {
            m.iter().all(|(k, v)| {
                fields.contains(&k.as_str())
                    && match k.as_str() {
                        "scope" => flat(v, &SCOPE_FIELDS),
                        "labels" => flat(v, &LABEL_FIELDS),
                        _ => v.is_string(),
                    }
            })
        })
    };
    let list = |key: &str, ok: &dyn Fn(&Value) -> bool| {
        top[key]
            .as_array()
            .is_some_and(|items| items.iter().all(ok))
    };
    if list("kids", &|v| flat(v, &KIDS_FIELDS))
        && list("notices", &|v| flat(v, &NOTICE_FIELDS))
        && list("stop", &|v| entry(v, &STOP_FIELDS))
        && list("always", &|v| entry(v, &ALWAYS_FIELDS))
    {
        Ok(())
    } else {
        Err(RulesFileError::NotRules)
    }
}

/// Writes `text` to exactly `path`, the place the person chose (the save panel already asked before replacing a file
/// there). A link at that place is never followed, nothing that isn't a regular file is written into (review L5), and
/// nothing is written anywhere else.
pub fn write_chosen(path: &Path, text: &str) -> Result<(), RulesFileError> {
    if std::fs::symlink_metadata(path).is_ok_and(|meta| !meta.file_type().is_file()) {
        return Err(RulesFileError::NotSaved);
    }
    let mut out = std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .mode(0o644)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .map_err(|_| RulesFileError::NotSaved)?;
    // What was opened is the regular file chosen, before a byte of it is replaced.
    if !out.metadata().is_ok_and(|m| m.file_type().is_file()) {
        return Err(RulesFileError::NotSaved);
    }
    out.set_len(0)
        .and_then(|()| out.write_all(text.as_bytes()))
        .and_then(|()| out.sync_all())
        .map_err(|_| RulesFileError::NotSaved)
}

/// The chosen file's text: a regular file, not followed through a link, at most `MAX_BYTES`, UTF-8.
pub fn read_chosen(path: &Path) -> Result<String, RulesFileError> {
    let meta = std::fs::symlink_metadata(path).map_err(|_| RulesFileError::NotRead)?;
    if !meta.file_type().is_file() {
        return Err(RulesFileError::NotRead);
    }
    if meta.len() > MAX_BYTES as u64 {
        return Err(RulesFileError::TooLarge);
    }
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .map_err(|_| RulesFileError::NotRead)?;
    if !file.metadata().is_ok_and(|m| m.file_type().is_file()) {
        return Err(RulesFileError::NotRead);
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| RulesFileError::NotRead)?;
    if bytes.len() > MAX_BYTES {
        return Err(RulesFileError::TooLarge);
    }
    String::from_utf8(bytes).map_err(|_| RulesFileError::NotRules)
}

/// One panel at a time.
static PICKING: AtomicBool = AtomicBool::new(false);
struct Picking;
impl Picking {
    fn begin() -> Result<Self, RulesFileError> {
        PICKING
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .map(|_| Self)
            .map_err(|_| RulesFileError::Busy)
    }
}
impl Drop for Picking {
    fn drop(&mut self) {
        PICKING.store(false, Ordering::SeqCst);
    }
}

/// The panels' own words: the approved ones (owner decision 2026-12-01, issue 67).
const SAVE_TITLE: &str = "Share these rules";
const SAVE_MESSAGE: &str = "The file has your kids-team counts, notice choices, and what Ozzie stops flagging or always prepares for teams, roles and rooms. It leaves out anything about one person and every note you typed.";
const OPEN_TITLE: &str = "Add rules from a file";
const OPEN_MESSAGE: &str = "Nothing changes until you press Add these rules.";

/// The JSON type, for both panels.
#[cfg(target_os = "macos")]
fn json_type(
) -> Result<objc2::rc::Retained<objc2_foundation::NSArray<objc2::runtime::AnyObject>>, RulesFileError>
{
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2_foundation::{NSArray, NSString};
    let ut_type = AnyClass::get(c"UTType").ok_or(RulesFileError::Unavailable)?;
    let identifier = NSString::from_str("public.json");
    // SAFETY: +[UTType typeWithIdentifier:] takes an NSString and returns a UTType or nil.
    let found: Option<Retained<AnyObject>> =
        unsafe { msg_send![ut_type, typeWithIdentifier: &*identifier] };
    Ok(NSArray::from_retained_slice(&[
        found.ok_or(RulesFileError::Unavailable)?
    ]))
}

/// The save panel, on the main thread. `Ok(None)` when the person cancels.
#[cfg(target_os = "macos")]
fn run_save_panel() -> Result<Option<PathBuf>, RulesFileError> {
    use objc2::msg_send;
    use objc2_app_kit::{NSModalResponseOK, NSSavePanel};
    use objc2_foundation::{MainThreadMarker, NSString};
    let mtm = MainThreadMarker::new().ok_or(RulesFileError::Unavailable)?;
    let types = json_type()?;
    let panel = NSSavePanel::savePanel(mtm);
    panel.setCanCreateDirectories(true);
    panel.setShowsHiddenFiles(false);
    panel.setExtensionHidden(false);
    // SAFETY: -[NSSavePanel setAllowedContentTypes:] takes an NSArray of UTType, which `types` is.
    let _: () = unsafe { msg_send![&*panel, setAllowedContentTypes: &*types] };
    panel.setNameFieldStringValue(&NSString::from_str(FILE_NAME));
    panel.setTitle(Some(&NSString::from_str(SAVE_TITLE)));
    panel.setMessage(Some(&NSString::from_str(SAVE_MESSAGE)));
    if panel.runModal() != NSModalResponseOK {
        return Ok(None);
    }
    let url = panel.URL().ok_or(RulesFileError::Unavailable)?;
    if !url.isFileURL() {
        return Err(RulesFileError::Unavailable);
    }
    url.to_file_path()
        .map(Some)
        .ok_or(RulesFileError::Unavailable)
}
/// The open panel, on the main thread: one JSON file. `Ok(None)` when the person cancels.
#[cfg(target_os = "macos")]
fn run_open_panel() -> Result<Option<PathBuf>, RulesFileError> {
    use objc2::msg_send;
    use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};
    use objc2_foundation::{MainThreadMarker, NSString};
    let mtm = MainThreadMarker::new().ok_or(RulesFileError::Unavailable)?;
    let types = json_type()?;
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseFiles(true);
    panel.setCanChooseDirectories(false);
    panel.setAllowsMultipleSelection(false);
    panel.setTreatsFilePackagesAsDirectories(false);
    panel.setCanCreateDirectories(false);
    panel.setShowsHiddenFiles(false);
    panel.setResolvesAliases(true);
    // SAFETY: -[NSSavePanel setAllowedContentTypes:] takes an NSArray of UTType, which `types` is.
    let _: () = unsafe { msg_send![&*panel, setAllowedContentTypes: &*types] };
    panel.setTitle(Some(&NSString::from_str(OPEN_TITLE)));
    panel.setMessage(Some(&NSString::from_str(OPEN_MESSAGE)));
    if panel.runModal() != NSModalResponseOK {
        return Ok(None);
    }
    let url = panel.URL().ok_or(RulesFileError::Unavailable)?;
    if !url.isFileURL() {
        return Err(RulesFileError::Unavailable);
    }
    url.to_file_path()
        .map(Some)
        .ok_or(RulesFileError::Unavailable)
}
#[cfg(not(target_os = "macos"))]
fn run_save_panel() -> Result<Option<PathBuf>, RulesFileError> {
    Err(RulesFileError::Unavailable)
}
#[cfg(not(target_os = "macos"))]
fn run_open_panel() -> Result<Option<PathBuf>, RulesFileError> {
    Err(RulesFileError::Unavailable)
}

/// A panel on the main thread, its answer back here.
fn on_main<T: Send + 'static>(
    app: &tauri::AppHandle,
    panel: fn() -> Result<Option<T>, RulesFileError>,
) -> Result<std::sync::mpsc::Receiver<Result<Option<T>, RulesFileError>>, RulesFileError> {
    let (send, receive) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = send.send(panel());
    })
    .map_err(|_| RulesFileError::Unavailable)?;
    Ok(receive)
}
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, RulesFileError> + Send + 'static,
) -> Result<T, RulesFileError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .unwrap_or(Err(RulesFileError::Unavailable))
}

/// "Share these rules": the text checked first, then the save panel, then that text written where the person chose.
/// False when the person cancels.
#[tauri::command]
pub async fn rules_file_save(app: tauri::AppHandle, text: String) -> Result<bool, RulesFileError> {
    check_outgoing(&text)?;
    let _picking = Picking::begin()?;
    let receive = on_main(&app, run_save_panel)?;
    blocking(move || {
        let Some(path) = receive.recv().map_err(|_| RulesFileError::Unavailable)?? else {
            return Ok(false);
        };
        write_chosen(&path, &text).map(|()| true)
    })
    .await
}

/// "Add rules from a file": the open panel, then the chosen file's text for the page to read. None when the person
/// cancels.
#[tauri::command]
pub async fn rules_file_open(app: tauri::AppHandle) -> Result<Option<String>, RulesFileError> {
    let _picking = Picking::begin()?;
    let receive = on_main(&app, run_open_panel)?;
    blocking(move || {
        let Some(path) = receive.recv().map_err(|_| RulesFileError::Unavailable)?? else {
            return Ok(None);
        };
        read_chosen(&path).map(Some)
    })
    .await
}

#[cfg(test)]
#[path = "rules_file_tests.rs"]
mod tests;

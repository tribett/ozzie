//! What a check while Ozzie is closed needs of the page's stored values, kept natively on a phone (owner-approved design
//! docs/planning/mobile-checks-while-closed.md 2.3, slice 1): `watch.json` in Ozzie's app data folder, which both
//! phones leave out of backups (Android's data_extraction_rules.xml; the iPhone's mark, desktop phone_backups.rs). The
//! page keeps its own storage as before and, on a phone, sends each of these values here as well
//! (product/desktop/src/device-storage.ts), so a later native run can read them without the page.
//!
//! - Only the keys on the shared list (core/test/watch-keys.json; the page's tests hold the page to the same list),
//!   each holding the page's own stored text as it is: nothing here looks inside a value.
//! - Every write names the revision it last saw for its key (0: none). A write whose revision isn't the key's current
//!   one is turned away with the current value and revision, so neither the page nor a later native run overwrites
//!   the other's newer value unseen. A revision is never given twice, a removed key's included: the file
//!   keeps the last one it gave.
//! - The page's values are copied in once, at the first start on a phone after this update (`copy_once`); a value the
//!   file already holds stays.
//! - One lock in the process around every operation. The file is written aside, synced and renamed into place, readable
//!   by this user only, at most `MAX_VALUE_BYTES` a value and `MAX_FILE_BYTES` in all. A file that can't be parsed as
//!   one (or is of another version) is set aside as `watch.json.bad` (replacing an older one) and Ozzie starts again
//!   from an empty, uncopied file; one that can't be read at all answers `Unavailable` and stays. A write to a file the
//!   page's values weren't copied into (none, set aside, or never copied) is answered `Reset` and leaves the file as it
//!   is: the page keeps its value and copies its values in again at its next start. A file of another version still
//!   says which revisions it gave, so none of them is given again; one that can't be parsed doesn't, and revisions start
//!   again from that copy. The page reads them afresh at that start, and every write between the set-aside and that
//!   start is answered `Reset`, so it never names an older file's revision to the new one.
//! - Values are never logged; what the page is told is closed words.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs::OpenOptions;
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::{Mutex, MutexGuard, OnceLock};

/// The file, in Ozzie's app data folder.
pub const FILE: &str = "watch.json";
/// Where a file that doesn't read as one is moved, replacing an older one.
pub const SET_ASIDE: &str = "watch.json.bad";
/// Written here first, then renamed over `FILE`.
const PARTIAL: &str = "watch.json.partial";
/// The most one value may hold (UTF-8 bytes): over six times the largest a large church's page keeps, Keeping watch's
/// memory of its newest twelve checks, about 1.35 MB (product/desktop/test/watch-sizes.test.ts, which holds this to at
/// least four times; docs/planning/mobile-checks-while-closed.md "Slice 1, as built").
pub const MAX_VALUE_BYTES: usize = 8 * 1024 * 1024;
/// The most the whole file may hold: over five times a large church's year of values, every service's decisions
/// included, about 4.4 MB (the same test).
pub const MAX_FILE_BYTES: usize = 24 * 1024 * 1024;
/// The longest key (a Sunday's decisions name its church and plan after the prefix).
pub const MAX_KEY_BYTES: usize = 512;
const VERSION: u32 = 1;
/// The shared list of keys: core/test/watch-keys.json.
const LIST: &str = include_str!("../../test/watch-keys.json");

/// Who writes a key: the page when its value changes, or (from a later slice) a native run as well.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Owner {
    Page,
    Native,
}
#[derive(Default, Deserialize)]
struct List {
    exact: BTreeMap<String, Owner>,
    prefixes: BTreeMap<String, Owner>,
}
fn list() -> &'static List {
    static READ: OnceLock<List> = OnceLock::new();
    // A list that didn't read would hold no keys, so every write is refused; the tests read it.
    READ.get_or_init(|| serde_json::from_str(LIST).unwrap_or_default())
}
/// Every exact key on the list (a run reads each, there or not: one the page adds meanwhile is a change it must see).
pub fn exact_keys() -> impl Iterator<Item = &'static str> {
    list().exact.keys().map(String::as_str)
}
/// Who writes `key`, when it is one the file may hold: an exact key on the list, or a prefix on it with more after.
pub fn owner(key: &str) -> Option<Owner> {
    if key.len() > MAX_KEY_BYTES || key.chars().any(char::is_control) {
        return None;
    }
    let list = list();
    list.exact.get(key).copied().or_else(|| {
        list.prefixes
            .iter()
            .find(|(prefix, _)| key.len() > prefix.len() && key.starts_with(prefix.as_str()))
            .map(|(_, owner)| *owner)
    })
}

/// One key's value, as the page stored it, and its revision (never 0: 0 is a key not there).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    pub value: String,
    pub rev: u64,
}
/// Everything the file holds, as the page reads it.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Snapshot {
    /// Whether the page's values were copied in (`copy_once`).
    pub copied: bool,
    pub entries: BTreeMap<String, Entry>,
}
/// What a write did: saved, with the key's revision now (0 once removed), or nothing, because the key's revision wasn't
/// the one the writer saw; then its value now (none: not there) and that revision.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "outcome", rename_all = "kebab-case")]
pub enum Written {
    Saved {
        rev: u64,
    },
    Conflict {
        value: Option<String>,
        rev: u64,
    },
    /// Nothing written: the file isn't one the page's values were copied into (there is none, it was set aside, or it
    /// was never copied into). The page keeps its value and copies its values in again at its next start.
    Reset,
}
/// Closed words only; never a key's value.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum WatchError {
    /// Not a key on the shared list.
    NotWatched,
    /// A value over `MAX_VALUE_BYTES`, or a file that would be over `MAX_FILE_BYTES`.
    TooLarge,
    /// The folder or the file couldn't be read or written.
    Unavailable,
}

/// The file as it is kept.
#[derive(Serialize, Deserialize)]
struct Kept {
    version: u32,
    copied: bool,
    /// The last revision given, so none is given twice.
    #[serde(default)]
    last_rev: u64,
    entries: BTreeMap<String, Entry>,
}
impl Kept {
    fn fresh() -> Self {
        Self {
            version: VERSION,
            copied: false,
            last_rev: 0,
            entries: BTreeMap::new(),
        }
    }
    fn snapshot(&self) -> Snapshot {
        Snapshot {
            copied: self.copied,
            entries: self.entries.clone(),
        }
    }
    fn next_rev(&mut self) -> Result<u64, WatchError> {
        self.last_rev = self
            .last_rev
            .checked_add(1)
            .ok_or(WatchError::Unavailable)?;
        Ok(self.last_rev)
    }
}

/// One operation at a time in this process, whoever asks: the page's commands or a later native run.
fn locked() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    // The lock guards no data, only whose turn it is: one that panicked leaves the file as its last rename left it.
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// Everything in the file at `dir`. Nothing there yet reads as empty and not copied, and makes nothing.
pub fn read(dir: &Path) -> Result<Snapshot, WatchError> {
    let _turn = locked();
    Ok(load(dir)?.snapshot())
}

/// Sets `key` to `value` (`None` removes it) if its revision is still `expected_rev`, the one the writer last saw (0:
/// not there). The same value again leaves the key and its revision as they are.
pub fn write(
    dir: &Path,
    key: &str,
    value: Option<&str>,
    expected_rev: u64,
) -> Result<Written, WatchError> {
    if owner(key).is_none() {
        return Err(WatchError::NotWatched);
    }
    if value.is_some_and(|v| v.len() > MAX_VALUE_BYTES) {
        return Err(WatchError::TooLarge);
    }
    let _turn = locked();
    let mut kept = load(dir)?;
    if !kept.copied {
        return Ok(Written::Reset);
    }
    let current = kept.entries.get(key);
    let rev = current.map_or(0, |e| e.rev);
    if rev != expected_rev {
        return Ok(Written::Conflict {
            value: current.map(|e| e.value.clone()),
            rev,
        });
    }
    if current.map(|e| e.value.as_str()) == value {
        return Ok(Written::Saved { rev });
    }
    let rev = match value {
        Some(value) => {
            let rev = kept.next_rev()?;
            kept.entries.insert(
                key.to_string(),
                Entry {
                    value: value.to_string(),
                    rev,
                },
            );
            rev
        }
        None => {
            kept.entries.remove(key);
            0
        }
    };
    save(dir, &kept)?;
    Ok(Written::Saved { rev })
}

/// What an all-or-nothing write did (`write_all`): every value saved, or none, because a key read for it has changed
/// since; then everything the file holds now, for the writer to work out again.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WrittenAll {
    Saved,
    Conflict(Snapshot),
    /// Nothing written: the page's values were never copied in (`Written::Reset`).
    Reset,
}

/// A native run's writes, all or nothing (docs/planning/mobile-checks-while-closed.md 2.3, slice 3): each of `values` is
/// set, in one save, only if every key in `seen` still has the revision the run read (0: not there), the keys it
/// writes and the keys it read alike. Only native keys may be written here; the page's own are never touched by a run.
pub fn write_all(
    dir: &Path,
    values: &BTreeMap<String, String>,
    seen: &BTreeMap<String, u64>,
) -> Result<WrittenAll, WatchError> {
    if values.keys().any(|key| owner(key) != Some(Owner::Native)) || seen.keys().any(|key| owner(key).is_none()) {
        return Err(WatchError::NotWatched);
    }
    if values.values().any(|v| v.len() > MAX_VALUE_BYTES) {
        return Err(WatchError::TooLarge);
    }
    let _turn = locked();
    let mut kept = load(dir)?;
    if !kept.copied {
        return Ok(WrittenAll::Reset);
    }
    let rev_of = |kept: &Kept, key: &str| kept.entries.get(key).map_or(0, |e| e.rev);
    if seen.iter().any(|(key, rev)| rev_of(&kept, key) != *rev)
        || values.keys().any(|key| !seen.contains_key(key) && rev_of(&kept, key) != 0)
    {
        return Ok(WrittenAll::Conflict(kept.snapshot()));
    }
    let mut changed = false;
    for (key, value) in values {
        if kept.entries.get(key).is_some_and(|e| &e.value == value) {
            continue;
        }
        let rev = kept.next_rev()?;
        kept.entries.insert(key.clone(), Entry { value: value.clone(), rev });
        changed = true;
    }
    if changed {
        save(dir, &kept)?;
    }
    Ok(WrittenAll::Saved)
}

/// The page's values, copied in once: unless that was done, each of `entries` the file doesn't hold yet is added and the
/// file is marked copied. Either way, everything the file then holds. Any key not on the list, or any value over its
/// cap, and the file is left as it was.
pub fn copy_once(dir: &Path, entries: &BTreeMap<String, String>) -> Result<Snapshot, WatchError> {
    if entries.keys().any(|key| owner(key).is_none()) {
        return Err(WatchError::NotWatched);
    }
    if entries.values().any(|v| v.len() > MAX_VALUE_BYTES) {
        return Err(WatchError::TooLarge);
    }
    let _turn = locked();
    let mut kept = load(dir)?;
    if kept.copied {
        return Ok(kept.snapshot());
    }
    for (key, value) in entries {
        if kept.entries.contains_key(key) {
            continue;
        }
        let rev = kept.next_rev()?;
        kept.entries.insert(
            key.clone(),
            Entry {
                value: value.clone(),
                rev,
            },
        );
    }
    kept.copied = true;
    save(dir, &kept)?;
    Ok(kept.snapshot())
}

/// The file at `dir`, read under the lock. One that can't be parsed as one is set aside first; when it still says which
/// revisions it gave (another version's), a fresh file keeping the last of them is saved in its place.
fn load(dir: &Path) -> Result<Kept, WatchError> {
    let file = match std::fs::File::open(dir.join(FILE)) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Kept::fresh()),
        Err(_) => return Err(WatchError::Unavailable),
    };
    let mut bytes = Vec::new();
    file.take(MAX_FILE_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| WatchError::Unavailable)?;
    match parse(&bytes) {
        Some(kept) => Ok(kept),
        None => {
            std::fs::rename(dir.join(FILE), dir.join(SET_ASIDE))
                .map_err(|_| WatchError::Unavailable)?;
            let fresh = Kept {
                last_rev: highest_rev(&bytes),
                ..Kept::fresh()
            };
            if fresh.last_rev > 0 {
                save(dir, &fresh)?;
            }
            Ok(fresh)
        }
    }
}
/// The last revision a set-aside file gave, when it still parses as JSON (another version's): its `last_rev` or its
/// entries' highest `rev`. 0 when it can't be told.
fn highest_rev(bytes: &[u8]) -> u64 {
    let Ok(file) = serde_json::from_slice::<serde_json::Value>(bytes) else {
        return 0;
    };
    let last = file
        .get("last_rev")
        .and_then(serde_json::Value::as_u64)
        .unwrap_or(0);
    file.get("entries")
        .and_then(serde_json::Value::as_object)
        .map_or(last, |entries| {
            entries
                .values()
                .filter_map(|entry| entry.get("rev").and_then(serde_json::Value::as_u64))
                .fold(last, u64::max)
        })
}
/// A file Ozzie could have written: within the cap, this version, every value text. A key no longer on the list (one a
/// newer Ozzie kept) is left out; the revisions it was given are still never given again.
fn parse(bytes: &[u8]) -> Option<Kept> {
    if bytes.len() > MAX_FILE_BYTES {
        return None;
    }
    let mut kept: Kept = serde_json::from_slice(bytes).ok()?;
    if kept.version != VERSION {
        return None;
    }
    kept.last_rev = kept
        .entries
        .values()
        .map(|e| e.rev)
        .fold(kept.last_rev, u64::max);
    kept.entries.retain(|key, entry| {
        owner(key).is_some() && entry.rev > 0 && entry.value.len() <= MAX_VALUE_BYTES
    });
    Some(kept)
}
/// Replaces the file whole: written aside, synced, renamed into place, readable by this user only.
fn save(dir: &Path, kept: &Kept) -> Result<(), WatchError> {
    let text = serde_json::to_vec(kept).map_err(|_| WatchError::Unavailable)?;
    if text.len() > MAX_FILE_BYTES {
        return Err(WatchError::TooLarge);
    }
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(dir).map_err(|_| WatchError::Unavailable)?;
    let partial = dir.join(PARTIAL);
    let _ = std::fs::remove_file(&partial);
    let mut options = OpenOptions::new();
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let written = options
        .write(true)
        .create_new(true)
        .open(&partial)
        .and_then(|mut file| {
            file.write_all(&text)?;
            file.sync_all()
        });
    if written
        .and_then(|()| std::fs::rename(&partial, dir.join(FILE)))
        .is_err()
    {
        let _ = std::fs::remove_file(&partial);
        return Err(WatchError::Unavailable);
    }
    // The rename itself, kept through a sudden power loss where the system allows it.
    #[cfg(unix)]
    if let Ok(folder) = std::fs::File::open(dir) {
        let _ = folder.sync_all();
    }
    Ok(())
}

#[cfg(test)]
#[path = "watch_file_tests.rs"]
mod tests;

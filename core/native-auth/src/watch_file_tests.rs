//! watch.json: the keys come from the shared list, a write never overwrites a newer value it hasn't seen, the page's
//! values are copied in once, the caps hold, and a damaged file is set aside. Fictional values only.
use super::*;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// A folder of its own under the system's temporary folder, removed afterwards.
struct Folder(PathBuf);
impl Folder {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "ozzie-watch-{name}-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        Self(dir)
    }
    /// Ozzie's app data folder as Tauri gives it: not made until something is written.
    fn data(&self) -> PathBuf {
        self.0.join("app")
    }
}
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
const SETTINGS: &str = "ozzie.settings.v1";
const SCHEDULE: &str = "ozzie.proactive.schedule.v1";
const DECISIONS: &str = r#"ozzie.sunday-decisions.v1:["church","1001","92902197"]"#;
fn saved(written: Written) -> u64 {
    match written {
        Written::Saved { rev } => rev,
        other => panic!("not saved: {other:?}"),
    }
}
fn value(snapshot: &Snapshot, key: &str) -> Option<String> {
    snapshot.entries.get(key).map(|e| e.value.clone())
}
/// A file the page's values were copied into, as every start on a phone leaves it: writes need one.
fn copied(dir: &Path) {
    assert!(copy_once(dir, &BTreeMap::new()).unwrap().copied);
}
fn entries(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
    pairs
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

#[test]
fn the_keys_are_the_shared_lists_and_nothing_else() {
    for key in [
        "ozzie.settings.v1",
        "ozzie.rules.v1",
        "ozzie.rules-by-church.v1",
        "ozzie.also-watched.v1",
        "ozzie.watched-day.v1",
        "ozzie.moved-on.v1",
        "ozzie.proactive.prefs.v1",
        "ozzie.proactive.everything.v1",
        "ozzie.proactive.seen.v1",
        DECISIONS,
    ] {
        assert_eq!(owner(key), Some(Owner::Page), "{key}");
    }
    for key in [
        "ozzie.proactive.schedule.v1",
        "ozzie.proactive.history.v1",
        "ozzie.proactive.sundays.v1",
        "ozzie.ledger.checks.v1",
        "ozzie.ledger.found.v1",
        "ozzie.ledger.services.v1",
        "ozzie.proactive.waiting.v1",
    ] {
        assert_eq!(owner(key), Some(Owner::Native), "{key}");
    }
    // B1 Church, Breeze and Genesis are not on a phone; nor is anything else the page keeps.
    for key in [
        "ozzie.proactive.system.schedule.v1",
        "ozzie.proactive.system.history.v1",
        "ozzie.ledger.systems.v1",
        "ozzie.ledger.system-parts.v1",
        "ozzie.church-system.v1",
        "ozzie.your-name.v1",
        "ozzie.responsibilities.state.v1",
        // A prefix alone is no key, and an exact key is exact.
        "ozzie.sunday-decisions.v1:",
        "ozzie.settings.v1:x",
        "ozzie.settings.v2",
        "",
    ] {
        assert_eq!(owner(key), None, "{key}");
    }
    let long = format!("ozzie.sunday-decisions.v1:{}", "9".repeat(MAX_KEY_BYTES));
    assert_eq!(owner(&long), None);
    assert_eq!(owner("ozzie.sunday-decisions.v1:a\nb"), None);
}

#[test]
fn nothing_kept_reads_as_empty_and_not_copied_without_making_anything() {
    let folder = Folder::new("empty");
    let snapshot = read(&folder.data()).unwrap();
    assert_eq!(snapshot, Snapshot::default());
    assert!(!snapshot.copied);
    assert!(!folder.data().exists(), "a read makes no folder or file");
}

#[test]
fn a_write_reads_back_with_a_revision_and_a_stale_one_is_told_the_newer_value() {
    let folder = Folder::new("write");
    let dir = folder.data();
    copied(&dir);
    let first = saved(write(&dir, SETTINGS, Some(r#"{"organization":"1001"}"#), 0).unwrap());
    assert!(first > 0);
    let second = saved(write(&dir, SETTINGS, Some(r#"{"organization":"2002"}"#), first).unwrap());
    assert!(second > first);
    let snapshot = read(&dir).unwrap();
    assert_eq!(
        snapshot.entries.get(SETTINGS),
        Some(&Entry {
            value: r#"{"organization":"2002"}"#.into(),
            rev: second
        })
    );
    // A writer that last saw the first value (or none) is told what is there now, and nothing changes.
    for stale in [0, first, second + 1] {
        assert_eq!(
            write(&dir, SETTINGS, Some(r#"{"organization":"3003"}"#), stale).unwrap(),
            Written::Conflict {
                value: Some(r#"{"organization":"2002"}"#.into()),
                rev: second
            },
            "{stale}"
        );
    }
    assert_eq!(read(&dir).unwrap(), snapshot);
    // The same value again changes nothing, its revision included.
    assert_eq!(
        write(&dir, SETTINGS, Some(r#"{"organization":"2002"}"#), second).unwrap(),
        Written::Saved { rev: second }
    );
    // Other keys have their own revisions: a first write expects none.
    let schedule = saved(write(&dir, SCHEDULE, Some("{}"), 0).unwrap());
    assert!(schedule > second);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(dir.join(FILE))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
    }
    let left: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    assert_eq!(left, vec![FILE.to_string()], "nothing half-written is left");
}

#[test]
fn a_removed_key_reads_as_absent_and_its_revision_is_never_given_again() {
    let folder = Folder::new("remove");
    let dir = folder.data();
    copied(&dir);
    let one = saved(write(&dir, DECISIONS, Some("[1]"), 0).unwrap());
    // Removing needs the revision last seen too.
    assert_eq!(
        write(&dir, DECISIONS, None, 0).unwrap(),
        Written::Conflict {
            value: Some("[1]".into()),
            rev: one
        }
    );
    assert_eq!(saved(write(&dir, DECISIONS, None, one).unwrap()), 0);
    assert_eq!(value(&read(&dir).unwrap(), DECISIONS), None);
    // Removing what isn't there is nothing to do.
    assert_eq!(saved(write(&dir, DECISIONS, None, 0).unwrap()), 0);
    // Written again, it gets a new revision: a writer that saw the first value can't take this one for it.
    let again = saved(write(&dir, DECISIONS, Some("[2]"), 0).unwrap());
    assert!(again > one);
    assert_eq!(
        write(&dir, DECISIONS, Some("[3]"), one).unwrap(),
        Written::Conflict {
            value: Some("[2]".into()),
            rev: again
        }
    );
    // Even with every key removed, the file remembers the last revision it gave.
    assert_eq!(saved(write(&dir, DECISIONS, None, again).unwrap()), 0);
    let later = saved(write(&dir, DECISIONS, Some("[4]"), 0).unwrap());
    assert!(later > again);
}

#[test]
fn a_key_not_on_the_list_is_refused_and_nothing_is_written() {
    let folder = Folder::new("not-watched");
    let dir = folder.data();
    assert_eq!(
        write(&dir, "ozzie.your-name.v1", Some("Fictional Name"), 0),
        Err(WatchError::NotWatched)
    );
    assert_eq!(
        write(&dir, "ozzie.proactive.system.history.v1", None, 0),
        Err(WatchError::NotWatched)
    );
    assert!(!dir.exists());
    assert_eq!(
        copy_once(
            &dir,
            &entries(&[(SETTINGS, "{}"), ("ozzie.dev.loop", "ts")])
        ),
        Err(WatchError::NotWatched)
    );
    assert!(
        !dir.exists(),
        "a copy with any key not on the list writes none"
    );
}

#[test]
fn the_page_values_are_copied_in_once_and_the_file_keeps_what_it_already_holds() {
    let folder = Folder::new("copy");
    let dir = folder.data();
    let copied = copy_once(
        &dir,
        &entries(&[(SETTINGS, r#"{"organization":"1001"}"#), (DECISIONS, "[]")]),
    )
    .unwrap();
    assert!(copied.copied);
    assert_eq!(
        value(&copied, SETTINGS).as_deref(),
        Some(r#"{"organization":"1001"}"#)
    );
    assert_eq!(value(&copied, DECISIONS).as_deref(), Some("[]"));
    assert!(copied.entries.values().all(|e| e.rev > 0));
    assert_eq!(read(&dir).unwrap(), copied);
    // Copied once: a second copy (another start, a page that lost its storage) changes nothing.
    let again = copy_once(&dir, &entries(&[(SETTINGS, r#"{"organization":"9009"}"#)])).unwrap();
    assert_eq!(again, copied);
    assert_eq!(read(&dir).unwrap(), copied);

    // A file written before it was ever copied into keeps its own value; the copy fills in the rest.
    let other = Folder::new("copy-fill");
    let dir = other.data();
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join(FILE),
        r#"{"version":1,"copied":false,"last_rev":4,"entries":{"ozzie.proactive.schedule.v1":{"value":"{\"version\":1}","rev":4}}}"#,
    )
    .unwrap();
    let rev = 4;
    assert!(!read(&dir).unwrap().copied);
    let filled = copy_once(
        &dir,
        &entries(&[(SCHEDULE, r#"{"version":0}"#), (SETTINGS, "{}")]),
    )
    .unwrap();
    assert_eq!(
        filled.entries.get(SCHEDULE),
        Some(&Entry {
            value: r#"{"version":1}"#.into(),
            rev
        })
    );
    assert_eq!(value(&filled, SETTINGS).as_deref(), Some("{}"));
    // Nothing to copy still marks it copied.
    let none = Folder::new("copy-none");
    assert!(copy_once(&none.data(), &BTreeMap::new()).unwrap().copied);
    assert!(read(&none.data()).unwrap().copied);
}

#[test]
fn a_value_or_a_file_over_its_cap_is_refused_and_nothing_changes() {
    let folder = Folder::new("caps");
    let dir = folder.data();
    let big = "x".repeat(MAX_VALUE_BYTES + 1);
    assert_eq!(
        write(&dir, SETTINGS, Some(&big), 0),
        Err(WatchError::TooLarge)
    );
    assert_eq!(
        copy_once(&dir, &entries(&[(SETTINGS, &big)])),
        Err(WatchError::TooLarge)
    );
    assert!(!dir.exists());
    copied(&dir);
    // Values each within their cap that together would pass the file's.
    let most = "x".repeat(MAX_VALUE_BYTES);
    let mut last = 0;
    let mut refused = None;
    for n in 0..(MAX_FILE_BYTES / MAX_VALUE_BYTES + 1) {
        let key = format!("ozzie.sunday-decisions.v1:{n}");
        match write(&dir, &key, Some(&most), 0) {
            Ok(written) => last = saved(written),
            Err(error) => {
                refused = Some((n, error));
                break;
            }
        }
    }
    let (n, error) = refused.expect("the file's cap is reached");
    assert_eq!(error, WatchError::TooLarge);
    assert!(n >= MAX_FILE_BYTES / MAX_VALUE_BYTES - 1);
    let snapshot = read(&dir).unwrap();
    assert_eq!(snapshot.entries.len(), n);
    assert_eq!(snapshot.entries.values().map(|e| e.rev).max(), Some(last));
    assert!(std::fs::metadata(dir.join(FILE)).unwrap().len() <= MAX_FILE_BYTES as u64);
}

#[test]
fn a_damaged_file_is_set_aside_and_the_page_values_are_copied_in_again() {
    let folder = Folder::new("damaged");
    let dir = folder.data();
    std::fs::create_dir_all(&dir).unwrap();
    // Each with the last revision it still says it gave (0: none, or it can't be parsed at all).
    for (n, (text, gave)) in [
        ("", 0),
        ("{", 0),
        ("[]", 0),
        (r#"{"version":2,"copied":true,"entries":{}}"#, 0),
        (r#"{"version":1,"copied":"yes","entries":{}}"#, 0),
        (
            r#"{"version":1,"copied":true,"entries":{"ozzie.settings.v1":{"value":1,"rev":1}}}"#,
            1,
        ),
    ]
    .iter()
    .enumerate()
    {
        let _ = std::fs::remove_file(dir.join(FILE));
        std::fs::write(dir.join(FILE), text).unwrap();
        std::fs::write(dir.join(SET_ASIDE), format!("older {n}")).unwrap();
        assert_eq!(read(&dir).unwrap(), Snapshot::default(), "{text:?}");
        // The damaged file replaces any older one set aside.
        assert_eq!(std::fs::read_to_string(dir.join(SET_ASIDE)).unwrap(), *text);
        // A fresh, uncopied file keeps the last revision it gave, when it said one; otherwise none is made.
        assert_eq!(dir.join(FILE).exists(), *gave > 0, "{text:?}");
        if *gave > 0 {
            let copy = copy_once(&dir, &entries(&[(SETTINGS, "{}")])).unwrap();
            assert_eq!(
                copy.entries.get(SETTINGS).map(|e| e.rev),
                Some(gave + 1),
                "{text:?}"
            );
        }
    }
    let _ = std::fs::remove_file(dir.join(FILE));
    // A file past the whole cap isn't one Ozzie wrote either.
    std::fs::write(dir.join(FILE), vec![b' '; MAX_FILE_BYTES + 1]).unwrap();
    assert_eq!(read(&dir).unwrap(), Snapshot::default());
    assert!(!dir.join(FILE).exists());
    // A write meeting a damaged file sets it aside and writes nothing: the file isn't one the page's values were
    // copied into, so the page keeps its own value until its next start copies them in once more.
    std::fs::write(dir.join(FILE), "{").unwrap();
    assert_eq!(
        write(&dir, SETTINGS, Some("{}"), 7).unwrap(),
        Written::Reset
    );
    assert!(!dir.join(FILE).exists());
    // A file that can't be parsed says nothing of the revisions it gave: they start again, from the copy.
    let again = copy_once(&dir, &entries(&[(SETTINGS, "{}")])).unwrap();
    assert_eq!(again.entries.get(SETTINGS).map(|e| e.rev), Some(1));
}

#[test]
fn a_write_to_a_file_the_page_values_were_not_copied_into_is_answered_reset_and_writes_nothing() {
    let folder = Folder::new("reset");
    let dir = folder.data();
    // No file at all (a new phone, or one removed while Ozzie was open).
    assert_eq!(
        write(&dir, SETTINGS, Some("{}"), 3).unwrap(),
        Written::Reset
    );
    assert_eq!(write(&dir, DECISIONS, None, 0).unwrap(), Written::Reset);
    assert!(!dir.exists(), "nothing is made");
    // Once copied into, writes are kept as before.
    copied(&dir);
    assert!(saved(write(&dir, SETTINGS, Some("{}"), 0).unwrap()) > 0);
}

#[test]
fn a_file_of_another_version_is_set_aside_and_its_revisions_are_never_given_again() {
    let folder = Folder::new("other-version");
    let dir = folder.data();
    std::fs::create_dir_all(&dir).unwrap();
    let newer = r#"{"version":2,"copied":true,"last_rev":40,"entries":{"ozzie.settings.v1":{"text":"{}","rev":45}}}"#;
    std::fs::write(dir.join(FILE), newer).unwrap();
    assert_eq!(read(&dir).unwrap(), Snapshot::default());
    assert_eq!(std::fs::read_to_string(dir.join(SET_ASIDE)).unwrap(), newer);
    // A write is answered reset, and the copy that follows gives revisions after every one the old file gave.
    assert_eq!(
        write(&dir, SETTINGS, Some("{}"), 45).unwrap(),
        Written::Reset
    );
    let copy = copy_once(&dir, &entries(&[(SETTINGS, "{}")])).unwrap();
    assert_eq!(copy.entries.get(SETTINGS).map(|e| e.rev), Some(46));
}

#[test]
fn a_key_a_newer_ozzie_kept_is_left_out_on_reading() {
    let folder = Folder::new("unknown-key");
    let dir = folder.data();
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join(FILE),
        r#"{"version":1,"copied":true,"last_rev":7,"entries":{"ozzie.settings.v1":{"value":"{}","rev":3},"ozzie.later.v1":{"value":"x","rev":7}}}"#,
    )
    .unwrap();
    let snapshot = read(&dir).unwrap();
    assert!(snapshot.copied);
    assert_eq!(snapshot.entries.keys().collect::<Vec<_>>(), vec![SETTINGS]);
    // Revisions given before are never given again.
    assert_eq!(saved(write(&dir, SCHEDULE, Some("{}"), 0).unwrap()), 8);
}

#[test]
fn writers_on_many_threads_never_lose_a_write_or_both_win_one_revision() {
    let folder = Folder::new("threads");
    let dir = folder.data();
    copied(&dir);
    let start = saved(write(&dir, SETTINGS, Some("0"), 0).unwrap());
    // Each thread tries once to replace the value it saw with its own: exactly one wins.
    let wins: usize = std::thread::scope(|scope| {
        let handles: Vec<_> = (1..=8)
            .map(|n| {
                let dir = &dir;
                scope.spawn(move || {
                    matches!(
                        write(dir, SETTINGS, Some(&n.to_string()), start).unwrap(),
                        Written::Saved { .. }
                    )
                })
            })
            .collect();
        handles
            .into_iter()
            .map(|h| h.join().unwrap() as usize)
            .sum()
    });
    assert_eq!(wins, 1);
    // Different keys at once: every one is kept.
    std::thread::scope(|scope| {
        for n in 0..8 {
            let dir = &dir;
            scope.spawn(move || {
                let key = format!("ozzie.sunday-decisions.v1:{n}");
                saved(write(dir, &key, Some("[]"), 0).unwrap());
            });
        }
    });
    assert_eq!(read(&dir).unwrap().entries.len(), 9);
}

#[test]
fn what_the_page_is_told_is_in_closed_words() {
    assert_eq!(
        serde_json::to_value(WatchError::NotWatched).unwrap(),
        "not-watched"
    );
    assert_eq!(
        serde_json::to_value(WatchError::TooLarge).unwrap(),
        "too-large"
    );
    assert_eq!(
        serde_json::to_value(WatchError::Unavailable).unwrap(),
        "unavailable"
    );
    assert_eq!(
        serde_json::to_value(Written::Reset).unwrap(),
        serde_json::json!({ "outcome": "reset" })
    );
    assert_eq!(
        serde_json::to_value(Written::Saved { rev: 3 }).unwrap(),
        serde_json::json!({ "outcome": "saved", "rev": 3 })
    );
    assert_eq!(
        serde_json::to_value(Written::Conflict {
            value: None,
            rev: 0
        })
        .unwrap(),
        serde_json::json!({ "outcome": "conflict", "value": null, "rev": 0 })
    );
    let mut snapshot = Snapshot::default();
    snapshot.entries.insert(
        SETTINGS.into(),
        Entry {
            value: "{}".into(),
            rev: 1,
        },
    );
    assert_eq!(
        serde_json::to_value(&snapshot).unwrap(),
        serde_json::json!({ "copied": false, "entries": { SETTINGS: { "value": "{}", "rev": 1 } } })
    );
}

/// A native run's writes (slice 3): every value or none, only while nothing it read has changed, native keys only.
#[test]
fn a_runs_writes_are_all_or_nothing_and_never_over_a_newer_value() {
    const HISTORY: &str = "ozzie.proactive.history.v1";
    let folder = Folder::new("write-all");
    let dir = folder.data();
    let revs = |dir: &Path| -> BTreeMap<String, u64> { read(dir).unwrap().entries.into_iter().map(|(k, e)| (k, e.rev)).collect() };
    assert_eq!(write_all(&dir, &entries(&[(SCHEDULE, "s1")]), &BTreeMap::new()).unwrap(), WrittenAll::Reset);
    copy_once(&dir, &entries(&[(SETTINGS, "{}"), (SCHEDULE, "s0")])).unwrap();
    let seen = revs(&dir);
    assert_eq!(write_all(&dir, &entries(&[(SCHEDULE, "s1"), (HISTORY, "h1")]), &seen).unwrap(), WrittenAll::Saved);
    let now = read(&dir).unwrap();
    assert_eq!((value(&now, SCHEDULE).as_deref(), value(&now, HISTORY).as_deref()), (Some("s1"), Some("h1")));

    // The page changed its Settings meanwhile: nothing is written, and the run is told everything as it is now.
    let stale = revs(&dir);
    saved(write(&dir, SETTINGS, Some(r#"{"planId":"2"}"#), stale[SETTINGS]).unwrap());
    let WrittenAll::Conflict(then) = write_all(&dir, &entries(&[(SCHEDULE, "s2"), (HISTORY, "h2")]), &stale).unwrap() else { panic!("not a conflict") };
    assert_eq!(value(&then, SETTINGS).as_deref(), Some(r#"{"planId":"2"}"#));
    let now = read(&dir).unwrap();
    assert_eq!((value(&now, SCHEDULE).as_deref(), value(&now, HISTORY).as_deref()), (Some("s1"), Some("h1")));
    // A key it writes that appeared meanwhile, unseen, is a conflict too.
    let mut without = revs(&dir);
    without.remove(HISTORY);
    assert!(matches!(write_all(&dir, &entries(&[(HISTORY, "h3")]), &without).unwrap(), WrittenAll::Conflict(_)));
    // Worked out again with what is there now, it is saved; the same values again change no revision.
    let fresh = revs(&dir);
    assert_eq!(write_all(&dir, &entries(&[(SCHEDULE, "s2"), (HISTORY, "h2")]), &fresh).unwrap(), WrittenAll::Saved);
    let after = revs(&dir);
    assert_eq!(write_all(&dir, &entries(&[(SCHEDULE, "s2")]), &after).unwrap(), WrittenAll::Saved);
    assert_eq!(revs(&dir), after);

    // Never a page key, nor one off the list: the file is left as it was.
    assert_eq!(write_all(&dir, &entries(&[(SETTINGS, "{}")]), &after), Err(WatchError::NotWatched));
    assert_eq!(write_all(&dir, &entries(&[(DECISIONS, "{}")]), &after), Err(WatchError::NotWatched));
    assert_eq!(write_all(&dir, &entries(&[(SCHEDULE, "x")]), &BTreeMap::from([("ozzie.nope".to_string(), 0)])), Err(WatchError::NotWatched));
    assert_eq!(revs(&dir), after);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(dir.join(FILE)).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
    }
}

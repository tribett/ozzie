//! The phone store's parts that run off the phone: the Android file layout, the names it refuses, and that nothing is
//! ever kept where there is no secure store. The Keychain and Keystore themselves were proved on the iOS simulator and
//! the Android emulator (docs/planning/mobile-basics.md). Fictional values only.
use super::envelope::{self, IV_LEN, MAGIC, Opened, TAG_LEN};
use super::*;

const SERVICE: &str = "church.ozzie.planning-center.v1";
const ACCOUNT: &str = r#"["local:1001","1001"]"#;

fn sealed(service: &str, account: &str) -> Vec<u8> {
    let header = envelope::header(service, account).unwrap();
    envelope::seal(&header, &[7u8; IV_LEN], &[9u8; TAG_LEN + 5]).unwrap()
}

#[test]
fn a_file_reads_back_as_its_names_iv_and_ciphertext() {
    let bytes = sealed(SERVICE, ACCOUNT);
    assert!(bytes.starts_with(MAGIC));
    let opened = envelope::open(&bytes).unwrap();
    assert_eq!(
        opened,
        Opened {
            service: SERVICE,
            account: ACCOUNT,
            header: &envelope::header(SERVICE, ACCOUNT).unwrap(),
            iv: &[7u8; IV_LEN],
            ciphertext: &[9u8; TAG_LEN + 5],
        }
    );
}

#[test]
fn the_names_are_the_encryptions_additional_data_so_each_file_is_bound_to_its_own_slot() {
    // The header is everything before the IV, and it differs for every (service, account), including the split
    // between them: "ab" + "c" is not "a" + "bc".
    let a = envelope::header("ab", "c").unwrap();
    let b = envelope::header("a", "bc").unwrap();
    assert_ne!(a, b);
    assert_ne!(
        envelope::header(SERVICE, ACCOUNT),
        envelope::header(SERVICE, r#"["local:1002","1002"]"#)
    );
    let bytes = sealed(SERVICE, ACCOUNT);
    assert_eq!(envelope::open(&bytes).unwrap().header, &bytes[..bytes.len() - IV_LEN - TAG_LEN - 5]);
}

#[test]
fn file_names_are_hashes_that_never_show_the_names() {
    let name = envelope::file_name(SERVICE, ACCOUNT);
    assert!(name.ends_with(envelope::SUFFIX));
    assert_eq!(name.len(), 64 + envelope::SUFFIX.len());
    assert!(!name.contains("ozzie") && !name.contains("1001"));
    assert!(name[..64].bytes().all(|b| b.is_ascii_hexdigit()));
    assert_ne!(name, envelope::file_name(SERVICE, r#"["local:1002","1002"]"#));
    assert_ne!(envelope::file_name("ab", "c"), envelope::file_name("a", "bc"));
    assert_eq!(name, envelope::file_name(SERVICE, ACCOUNT));
}

#[test]
fn anything_but_exactly_this_layout_is_refused() {
    let good = sealed(SERVICE, ACCOUNT);
    // Cut short anywhere, so the ciphertext would be shorter than its tag or a name runs off the end.
    for cut in 0..good.len() - 5 {
        assert_eq!(envelope::open(&good[..cut]), None, "cut at {cut}");
    }
    // Another version.
    let mut other = good.clone();
    other[3] = b'2';
    assert_eq!(envelope::open(&other), None);
    // A name that isn't UTF-8.
    let mut bad = envelope::header("s", "a").unwrap();
    bad[6] = 0xff;
    bad.extend_from_slice(&[0u8; IV_LEN + TAG_LEN]);
    assert_eq!(envelope::open(&bad), None);
    // Empty names.
    let mut empty = Vec::from(MAGIC.as_slice());
    empty.extend_from_slice(&[0, 0, 0, 0]);
    empty.extend_from_slice(&[0u8; IV_LEN + TAG_LEN]);
    assert_eq!(envelope::open(&empty), None);
    // An IV of the wrong length or a ciphertext without its tag is never written.
    let header = envelope::header(SERVICE, ACCOUNT).unwrap();
    assert_eq!(envelope::seal(&header, &[0u8; 16], &[0u8; TAG_LEN]), None);
    assert_eq!(envelope::seal(&header, &[0u8; IV_LEN], &[0u8; TAG_LEN - 1]), None);
    // Names too long for two length bytes.
    assert_eq!(envelope::header(&"s".repeat(70_000), "a"), None);
}

#[test]
fn listing_reads_only_headers_and_only_files_under_their_own_name() {
    let bytes = sealed(SERVICE, ACCOUNT);
    let right = envelope::file_name(SERVICE, ACCOUNT);
    assert_eq!(envelope::listed(&right, &bytes, SERVICE).as_deref(), Some(ACCOUNT));
    // Another service's file isn't listed for this one.
    assert_eq!(envelope::listed(&right, &bytes, "church.ozzie.model.v1"), None);
    // A file copied or renamed to another slot's name isn't listed.
    let other = envelope::file_name(SERVICE, r#"["local:1002","1002"]"#);
    assert_eq!(envelope::listed(&other, &bytes, SERVICE), None);
    assert_eq!(envelope::listed("stray.secret", &bytes, SERVICE), None);
    assert_eq!(envelope::listed(&right, b"not a secret", SERVICE), None);
}

#[test]
fn names_the_store_refuses_before_it_is_asked() {
    assert!(names_ok(SERVICE, ACCOUNT));
    assert!(!names_ok("", ACCOUNT));
    assert!(!names_ok(SERVICE, ""));
    assert!(!names_ok(&"s".repeat(NAME_MAX + 1), ACCOUNT));
    assert!(!names_ok(SERVICE, &"a".repeat(NAME_MAX + 1)));
    assert_eq!(put("", ACCOUNT, b"fictional"), Err(StoreError::Unavailable));
    assert_eq!(put(SERVICE, ACCOUNT, &vec![0u8; VALUE_MAX + 1]), Err(StoreError::Unavailable));
    assert_eq!(get(SERVICE, ""), Err(StoreError::Unavailable));
    assert_eq!(delete("", ""), Err(StoreError::Unavailable));
    assert_eq!(accounts(""), Err(StoreError::Unavailable));
}

/// Off the phones (this Mac's tests, Linux) there is no phone store: nothing is saved, found or listed, and nothing
/// falls back to a file.
#[cfg(not(any(target_os = "ios", target_os = "android")))]
#[test]
fn without_a_secure_store_every_call_is_unavailable_and_nothing_is_written() {
    let before = std::env::current_dir()
        .ok()
        .and_then(|dir| std::fs::read_dir(dir).ok())
        .map(|entries| entries.count());
    assert_eq!(put(SERVICE, ACCOUNT, b"fictional-secret"), Err(StoreError::Unavailable));
    assert_eq!(get(SERVICE, ACCOUNT), Err(StoreError::Unavailable));
    assert_eq!(delete(SERVICE, ACCOUNT), Err(StoreError::Unavailable));
    assert_eq!(accounts(SERVICE), Err(StoreError::Unavailable));
    let after = std::env::current_dir()
        .ok()
        .and_then(|dir| std::fs::read_dir(dir).ok())
        .map(|entries| entries.count());
    assert_eq!(before, after);
}

#[test]
fn nothing_larger_than_the_store_writes_is_sealed_or_opened() {
    // The largest file the store can write opens; one byte more of anything doesn't.
    let longest = "n".repeat(NAME_MAX);
    let header = envelope::header(&longest, &longest).unwrap();
    let largest = envelope::seal(&header, &[7u8; IV_LEN], &vec![9u8; envelope::CIPHERTEXT_MAX]).unwrap();
    assert_eq!(largest.len(), envelope::FILE_MAX);
    assert!(envelope::open(&largest).is_some());
    let mut over = largest.clone();
    over.push(9);
    assert_eq!(envelope::open(&over), None);
    assert_eq!(envelope::seal(&header, &[7u8; IV_LEN], &vec![9u8; envelope::CIPHERTEXT_MAX + 1]), None);
    assert_eq!(envelope::header(&"n".repeat(NAME_MAX + 1), ACCOUNT), None);
    assert_eq!(envelope::header(SERVICE, &"n".repeat(NAME_MAX + 1)), None);
    // A name longer than the store keeps, written by hand within a small file, is refused too.
    let mut long_name = MAGIC.to_vec();
    long_name.extend_from_slice(&((NAME_MAX + 1) as u16).to_be_bytes());
    long_name.extend(std::iter::repeat_n(b'n', NAME_MAX + 1));
    long_name.extend_from_slice(&1u16.to_be_bytes());
    long_name.push(b'a');
    long_name.extend_from_slice(&[0u8; IV_LEN + TAG_LEN]);
    assert_eq!(envelope::open(&long_name), None);
}

/// A folder of its own under the system's temporary folder, removed when dropped.
struct Scratch(std::path::PathBuf);
impl Scratch {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("ozzie-device-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }
}
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn a_file_is_read_whole_up_to_the_largest_the_store_writes_and_never_beyond() {
    let scratch = Scratch::new("read");
    assert_eq!(envelope::read(&scratch.0.join("missing.secret")).unwrap(), None);
    let fits = scratch.0.join("fits.secret");
    std::fs::write(&fits, vec![1u8; envelope::FILE_MAX]).unwrap();
    assert_eq!(envelope::read(&fits).unwrap().map(|bytes| bytes.len()), Some(envelope::FILE_MAX));
    let over = scratch.0.join("over.secret");
    std::fs::write(&over, vec![1u8; envelope::FILE_MAX + 1]).unwrap();
    assert!(envelope::read(&over).is_err());
}

#[test]
fn a_new_install_forgets_first_and_marks_only_after_forgetting_worked() {
    let scratch = Scratch::new("first-start");
    let data = scratch.0.join("app-data");
    // A refusal (a locked phone) leaves no marker, so the next start forgets again.
    assert_eq!(on_first_start(&data, || Err(StoreError::Locked)), Err(StoreError::Locked));
    assert!(!data.join(INSTALL_MARKER).exists());
    let mut forgot = 0;
    assert_eq!(
        on_first_start(&data, || {
            forgot += 1;
            Ok(())
        }),
        Ok(true)
    );
    assert!(data.join(INSTALL_MARKER).exists());
    // Every later start of the same install keeps what is saved.
    assert_eq!(
        on_first_start(&data, || {
            forgot += 1;
            Ok(())
        }),
        Ok(false)
    );
    assert_eq!(forgot, 1);
}

#[test]
fn the_store_stays_shut_until_forgetting_and_the_marker_both_worked_then_never_forgets_again() {
    let scratch = Scratch::new("gate");
    let data = scratch.0.join("app-data");
    let gate = FirstStart::new();
    // Before the app has said where its data is, nothing may be used.
    assert_eq!(gate.ready(|| Ok(())), Err(StoreError::Unavailable));
    // A locked phone at start: still shut, no marker, and the next use tries again.
    assert_eq!(gate.begin(&data, || Err(StoreError::Locked)), Err(StoreError::Locked));
    assert!(!data.join(INSTALL_MARKER).exists());
    assert_eq!(gate.ready(|| Err(StoreError::Locked)), Err(StoreError::Locked));
    // Forgetting works but the marker can't be written (a data folder that refuses writes): still shut, and the next
    // use forgets again, since nothing could have been saved in between.
    use std::os::unix::fs::PermissionsExt;
    let shut = scratch.0.join("read-only");
    std::fs::create_dir_all(&shut).unwrap();
    std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(0o500)).unwrap();
    let gate_shut = FirstStart::new();
    let mut tries = 0;
    for _ in 0..2 {
        let result = gate_shut.begin(&shut, || {
            tries += 1;
            Ok(())
        });
        assert_eq!(result, Err(StoreError::Unavailable));
    }
    assert_eq!(tries, 2);
    assert!(!shut.join(INSTALL_MARKER).exists());
    std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(0o700)).unwrap();
    // After unlocking, the next use forgets, marks, and opens the store.
    let mut forgot = 0;
    assert_eq!(
        gate.ready(|| {
            forgot += 1;
            Ok(())
        }),
        Ok(())
    );
    assert!(data.join(INSTALL_MARKER).exists());
    // From then on, in this process and in every later one of this install, nothing is forgotten again.
    assert_eq!(gate.ready(|| panic!("forgot after the store opened")), Ok(()));
    let later = FirstStart::new();
    assert_eq!(later.begin(&data, || panic!("forgot in a later start of the same install")), Ok(()));
    assert_eq!(forgot, 1);
}

#[test]
fn the_store_check_waits_for_the_first_start_before_anything_else() {
    // `round_trip` builds only for the phones, so its order is held here as text (review 2026-12-02, round 4): the
    // iPhone's first-start gate returns before the store is made, and before the probe and the attribute check, which
    // go to the Keychain directly.
    let source = include_str!("device_store.rs");
    let body = &source[source.find("pub fn round_trip() -> String {").unwrap()..];
    let body = &body[..body.find("\n}\n").unwrap()];
    let gate = body
        .find("if let Err(error) = first_start_done() {\n        return ")
        .unwrap();
    assert_eq!(body.matches("first_start_done()").count(), 1);
    for later in ["let store = MacKeychain {", "platform::protected_as_asked(", "platform::probe_status()"] {
        assert!(gate < body.find(later).unwrap(), "{later}");
    }
}

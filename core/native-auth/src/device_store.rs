//! A phone's own secure store (issue 76; docs/planning/mobile-basics.md): where Ozzie on iPhone and Android keeps
//! what the Mac keeps in its Keychain, behind the same `credentials::MacKeychain`, `model::KeychainKeys`,
//! `hosted::TokenStore` and `own_key::KeyStore`, so no caller changes. One secret per (service, account), as a
//! Keychain generic password is.
//!
//! - **iPhone:** the iPhone Keychain, generic passwords readable after the first unlock on this device only
//!   (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`), never synchronized through iCloud and never in a backup that
//!   another device restores.
//! - **Android:** each value encrypted with AES-256-GCM under one key that the Android Keystore makes and keeps (it
//!   never leaves the Keystore; Ozzie only asks it to encrypt and decrypt), in one file per secret in the app's own
//!   no-backup folder. The file names the service and account (as a Keychain item's attributes do) and both are bound
//!   into the encryption, so a file moved to another name doesn't decrypt.
//!
//! Nothing is ever written in plain text: when the secure store can't be used, every call answers `Unavailable`, as
//! the Mac's Keychain does off the Mac. Elsewhere (Linux, Windows) there is no store and every call answers
//! `Unavailable`, as before.
use crate::credentials::StoreError;

/// The longest service or account name kept (Ozzie's own are far shorter).
const NAME_MAX: usize = 512;
/// The largest value kept (a Planning Center sign-in record is a few kilobytes).
const VALUE_MAX: usize = 64 * 1024;

fn names_ok(service: &str, account: &str) -> bool {
    !service.is_empty() && !account.is_empty() && service.len() <= NAME_MAX && account.len() <= NAME_MAX
}

/// Saves `value` for (service, account), replacing what was there.
#[cfg_attr(not(any(target_os = "ios", target_os = "android")), allow(dead_code))]
pub(crate) fn put(service: &str, account: &str, value: &[u8]) -> Result<(), StoreError> {
    if !names_ok(service, account) || value.len() > VALUE_MAX {
        return Err(StoreError::Unavailable);
    }
    first_start_done()?;
    platform::put(service, account, value)
}
/// The value for (service, account), or None when nothing is saved there.
#[cfg_attr(not(any(target_os = "ios", target_os = "android")), allow(dead_code))]
pub(crate) fn get(service: &str, account: &str) -> Result<Option<Vec<u8>>, StoreError> {
    if !names_ok(service, account) {
        return Err(StoreError::Unavailable);
    }
    first_start_done()?;
    platform::get(service, account)
}
/// Removes (service, account); nothing saved there is not an error.
#[cfg_attr(not(any(target_os = "ios", target_os = "android")), allow(dead_code))]
pub(crate) fn delete(service: &str, account: &str) -> Result<(), StoreError> {
    if !names_ok(service, account) {
        return Err(StoreError::Unavailable);
    }
    first_start_done()?;
    platform::delete(service, account)
}
/// Every account saved under `service`, from the store's names alone: no value is read or decrypted.
#[cfg_attr(not(any(target_os = "ios", target_os = "android")), allow(dead_code))]
pub(crate) fn accounts(service: &str) -> Result<Vec<String>, StoreError> {
    if service.is_empty() || service.len() > NAME_MAX {
        return Err(StoreError::Unavailable);
    }
    first_start_done()?;
    platform::accounts(service)
}

/// The Android file for one secret, without the encryption itself (which only the Keystore does): its name, its
/// header and the parts read back. Plain Rust, so it is tested on the Mac (device_store_tests.rs).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) mod envelope {
    use sha2::{Digest, Sha256};

    /// The first bytes of every file: what it is and this layout's version.
    pub const MAGIC: &[u8; 4] = b"OZS1";
    /// The folder, inside the app's no-backup folder.
    pub const FOLDER: &str = "ozzie-secure-store";
    /// Each secret's file ends in this.
    pub const SUFFIX: &str = ".secret";
    /// AES-GCM's IV as the Android Keystore makes it.
    pub const IV_LEN: usize = 12;
    /// AES-GCM's tag, at the end of the ciphertext.
    pub const TAG_LEN: usize = 16;
    /// The longest ciphertext kept: the largest value and its tag.
    pub const CIPHERTEXT_MAX: usize = super::VALUE_MAX + TAG_LEN;
    /// The largest file there can be: MAGIC, both names at their longest with their lengths, the IV and the longest
    /// ciphertext. A larger file is never read in.
    pub const FILE_MAX: usize = MAGIC.len() + 2 * (2 + super::NAME_MAX) + IV_LEN + CIPHERTEXT_MAX;

    /// The file name for (service, account): a hash, so any name is a safe file name and the folder lists no names.
    pub fn file_name(service: &str, account: &str) -> String {
        let mut hash = Sha256::new();
        hash.update((service.len() as u64).to_be_bytes());
        hash.update(service.as_bytes());
        hash.update((account.len() as u64).to_be_bytes());
        hash.update(account.as_bytes());
        let hex: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
        format!("{hex}{SUFFIX}")
    }
    /// The header: MAGIC, then the service and the account, each with its length (two bytes, big-endian). It is the
    /// encryption's additional data, so the value decrypts only under these names.
    pub fn header(service: &str, account: &str) -> Option<Vec<u8>> {
        if service.len() > super::NAME_MAX || account.len() > super::NAME_MAX {
            return None;
        }
        let service_len = u16::try_from(service.len()).ok()?;
        let account_len = u16::try_from(account.len()).ok()?;
        let mut out = Vec::with_capacity(8 + service.len() + account.len());
        out.extend_from_slice(MAGIC);
        out.extend_from_slice(&service_len.to_be_bytes());
        out.extend_from_slice(service.as_bytes());
        out.extend_from_slice(&account_len.to_be_bytes());
        out.extend_from_slice(account.as_bytes());
        Some(out)
    }
    /// A whole file: the header, the IV and the ciphertext with its tag.
    pub fn seal(header: &[u8], iv: &[u8], ciphertext: &[u8]) -> Option<Vec<u8>> {
        if iv.len() != IV_LEN || ciphertext.len() < TAG_LEN || ciphertext.len() > CIPHERTEXT_MAX {
            return None;
        }
        let mut out = Vec::with_capacity(header.len() + iv.len() + ciphertext.len());
        out.extend_from_slice(header);
        out.extend_from_slice(iv);
        out.extend_from_slice(ciphertext);
        Some(out)
    }
    /// A file read back.
    #[derive(Debug, PartialEq, Eq)]
    pub struct Opened<'a> {
        pub service: &'a str,
        pub account: &'a str,
        /// Everything before the IV: the additional data the value was encrypted with.
        pub header: &'a [u8],
        pub iv: &'a [u8],
        pub ciphertext: &'a [u8],
    }
    /// Reads a file's parts, or None for anything that isn't exactly this layout (another version, cut short, names
    /// that aren't UTF-8 or are longer than the store keeps, a ciphertext shorter than its tag or longer than the
    /// largest value's, a file larger than `FILE_MAX`).
    pub fn open(bytes: &[u8]) -> Option<Opened<'_>> {
        if bytes.len() > FILE_MAX {
            return None;
        }
        let rest = bytes.strip_prefix(MAGIC.as_slice())?;
        let (service, rest) = name(rest)?;
        let (account, rest) = name(rest)?;
        let header = &bytes[..bytes.len() - rest.len()];
        if rest.len() < IV_LEN + TAG_LEN
            || rest.len() > IV_LEN + CIPHERTEXT_MAX
            || service.is_empty()
            || account.is_empty()
            || service.len() > super::NAME_MAX
            || account.len() > super::NAME_MAX
        {
            return None;
        }
        let (iv, ciphertext) = rest.split_at(IV_LEN);
        Some(Opened {
            service,
            account,
            header,
            iv,
            ciphertext,
        })
    }
    fn name(bytes: &[u8]) -> Option<(&str, &[u8])> {
        let (len, rest) = bytes.split_first_chunk::<2>()?;
        let len = usize::from(u16::from_be_bytes(*len));
        if rest.len() < len {
            return None;
        }
        let (name, rest) = rest.split_at(len);
        Some((std::str::from_utf8(name).ok()?, rest))
    }
    /// A file of the store read whole, never more than `FILE_MAX` bytes: None when it isn't there, an error when it
    /// can't be read or is larger (a file that size was never written by the store).
    pub fn read(path: &std::path::Path) -> std::io::Result<Option<Vec<u8>>> {
        use std::io::Read;
        let file = match std::fs::File::open(path) {
            Ok(file) => file,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error),
        };
        let mut bytes = Vec::new();
        file.take(FILE_MAX as u64 + 1).read_to_end(&mut bytes)?;
        if bytes.len() > FILE_MAX {
            return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "larger than the store writes"));
        }
        Ok(Some(bytes))
    }
    /// The account a file in the folder holds for `service`, read from its header alone (nothing is decrypted). Only a
    /// file whose name is the one `file_name` gives its own names counts, so a renamed or stray file is never listed.
    pub fn listed(file: &str, bytes: &[u8], service: &str) -> Option<String> {
        let opened = open(bytes)?;
        (opened.service == service && file == file_name(opened.service, opened.account))
            .then(|| opened.account.to_owned())
    }
}

#[cfg(target_os = "ios")]
#[path = "device_store_ios.rs"]
mod platform;
#[cfg(target_os = "android")]
#[path = "device_store_android.rs"]
mod platform;
#[cfg(target_os = "android")]
pub use platform::use_worker_context;

/// No secure store on this system: nothing is saved, found or listed.
#[cfg(not(any(target_os = "ios", target_os = "android")))]
mod platform {
    use crate::credentials::StoreError;
    pub fn put(_: &str, _: &str, _: &[u8]) -> Result<(), StoreError> {
        Err(StoreError::Unavailable)
    }
    pub fn get(_: &str, _: &str) -> Result<Option<Vec<u8>>, StoreError> {
        Err(StoreError::Unavailable)
    }
    pub fn delete(_: &str, _: &str) -> Result<(), StoreError> {
        Err(StoreError::Unavailable)
    }
    pub fn accounts(_: &str) -> Result<Vec<String>, StoreError> {
        Err(StoreError::Unavailable)
    }
}

/// The file whose absence in the app's data folder says this is the first start of this install of Ozzie.
pub const INSTALL_MARKER: &str = "secure-store.installed";

/// At start: when `INSTALL_MARKER` is missing from `data_dir` (a new install, or the app's data removed), `forget` runs
/// first and the marker is written only after it worked, so a failed attempt is made again next start. True when
/// `forget` ran. An iPhone keeps Keychain items after an app is deleted; deleting Ozzie should sign it out.
#[cfg_attr(not(target_os = "ios"), allow(dead_code))]
pub(crate) fn on_first_start(
    data_dir: &std::path::Path,
    forget: impl FnOnce() -> Result<(), StoreError>,
) -> Result<bool, StoreError> {
    let marker = data_dir.join(INSTALL_MARKER);
    match std::fs::symlink_metadata(&marker) {
        Ok(_) => return Ok(false),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return Err(StoreError::Unavailable),
    }
    forget()?;
    std::fs::create_dir_all(data_dir).map_err(|_| StoreError::Unavailable)?;
    std::fs::write(&marker, b"").map_err(|_| StoreError::Unavailable)?;
    Ok(true)
}

/// Whether this process may use the store yet (iPhone; review 2026-12-02): only once this install's first start has
/// forgotten what an earlier install left *and* written the marker. Until then every save, read, list and removal is
/// refused, and each tries the first start again first (a phone locked at launch gets there at the next use after
/// unlocking). Once it has worked it is never run again in this process, and with the marker written never again in
/// this install, so nothing saved after it is ever removed by it.
#[cfg_attr(not(target_os = "ios"), allow(dead_code))]
pub(crate) struct FirstStart {
    /// The app's data folder, once the app has said where it is.
    data_dir: std::sync::Mutex<Option<std::path::PathBuf>>,
    done: std::sync::atomic::AtomicBool,
}
#[cfg_attr(not(target_os = "ios"), allow(dead_code))]
impl FirstStart {
    pub(crate) const fn new() -> Self {
        Self {
            data_dir: std::sync::Mutex::new(None),
            done: std::sync::atomic::AtomicBool::new(false),
        }
    }
    /// The app says where its data folder is, and the first start is tried now.
    pub(crate) fn begin(
        &self,
        data_dir: &std::path::Path,
        forget: impl FnOnce() -> Result<(), StoreError>,
    ) -> Result<(), StoreError> {
        {
            let mut known = self.data_dir.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            if known.is_none() {
                *known = Some(data_dir.to_owned());
            }
        }
        self.ready(forget)
    }
    /// Ok when the store may be used: the first start has worked, now or earlier. Otherwise it is tried (one caller at
    /// a time), and the store stays shut while it fails or before the app has said where its data folder is.
    pub(crate) fn ready(&self, forget: impl FnOnce() -> Result<(), StoreError>) -> Result<(), StoreError> {
        use std::sync::atomic::Ordering;
        if self.done.load(Ordering::Acquire) {
            return Ok(());
        }
        let known = self.data_dir.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if self.done.load(Ordering::Acquire) {
            return Ok(());
        }
        let data_dir = known.as_deref().ok_or(StoreError::Unavailable)?;
        on_first_start(data_dir, forget)?;
        self.done.store(true, Ordering::Release);
        Ok(())
    }
}

/// This process's first-start state (iPhone).
#[cfg_attr(not(target_os = "ios"), allow(dead_code))]
static FIRST_START: FirstStart = FirstStart::new();

/// The iPhone's gate in front of every store call (`FirstStart`); nothing anywhere else.
fn first_start_done() -> Result<(), StoreError> {
    #[cfg(target_os = "ios")]
    return FIRST_START.ready(platform::forget_all);
    #[cfg(not(target_os = "ios"))]
    Ok(())
}

/// iPhone only, called by the app first at start: says where the app's data folder is and runs the first start of this
/// install (removes Ozzie's own Keychain items an earlier install left; they outlive deleting the app there), then
/// writes the marker. If it fails, the store stays shut and the next use tries again.
#[cfg(target_os = "ios")]
pub fn forget_after_reinstall(data_dir: &std::path::Path) -> Result<(), StoreError> {
    FIRST_START.begin(data_dir, platform::forget_all)
}

/// Debug iPhone builds only: the fictional item `keep_for_reinstall_check` saves and `round_trip` looks for, to show an
/// item outlives a restart but not a new install (`forget_after_reinstall`).
#[cfg(all(debug_assertions, target_os = "ios"))]
const KEPT: (&str, &str) = ("fictional-kept-workspace", "1002");
/// Debug iPhone builds only: a fictional item under a service that is not Ozzie's, which a new install must leave alone
/// (`variant::KEYCHAIN_SERVICES`; the team's other apps).
#[cfg(all(debug_assertions, target_os = "ios"))]
const NOT_OZZIES: &str = "fictional.not-ozzie.v1";

/// Debug iPhone builds only (never a release): saves the fictional `KEPT` item, and one under `NOT_OZZIES`, and says
/// whether that worked.
#[cfg(all(debug_assertions, target_os = "ios"))]
pub fn keep_for_reinstall_check() -> String {
    use crate::credentials::{CredentialStore, MacKeychain};
    let store = MacKeychain {
        service: crate::keychain_service!("church.ozzie.store-check.v1").into(),
    };
    let other = MacKeychain { service: NOT_OZZIES.into() };
    match (
        store.put(KEPT.0, KEPT.1, b"fictional-value-kept-across-starts"),
        other.put(KEPT.0, KEPT.1, b"fictional-value-of-another-service"),
    ) {
        (Ok(()), Ok(())) => "kept: ok".into(),
        (ours, theirs) => format!("kept: FAILED ({ours:?}, {theirs:?})"),
    }
}

/// Debug phone builds only (issue 76; never a release, never the Mac): saves, reads, lists, replaces and deletes one
/// fictional value through `credentials::MacKeychain`, the API every caller uses, and says how each step went in a
/// line each, never with the value. On Android it also reads the store's files to see the value is in none of them as
/// plain text.
#[cfg(all(debug_assertions, any(target_os = "ios", target_os = "android")))]
pub fn round_trip() -> String {
    use crate::credentials::{CredentialStore, MacKeychain};
    const WORKSPACE: &str = "fictional-workspace";
    const ORGANIZATION: &str = "1001";
    const FIRST: &[u8] = b"fictional-value-for-the-store-check-1";
    const SECOND: &[u8] = b"fictional-value-for-the-store-check-2";
    // The iPhone's first-start gate first (review 2026-12-02, round 3): the probe and the attribute check below go to
    // the Keychain directly, so nothing here may run before the store is open.
    if let Err(error) = first_start_done() {
        return format!("first start not done yet: FAILED ({error:?})");
    }
    let store = MacKeychain {
        service: crate::keychain_service!("church.ozzie.store-check.v1").into(),
    };
    let mut lines = Vec::new();
    // How a step went: "ok", or what failed (the store's refusal, or a value other than the one expected), never a value.
    let mut step = |name: &str, outcome: Result<bool, StoreError>| {
        lines.push(match outcome {
            Ok(true) => format!("{name}: ok"),
            Ok(false) => format!("{name}: FAILED (not what was saved)"),
            Err(error) => format!("{name}: FAILED ({error:?})"),
        })
    };
    let _ = store.delete(WORKSPACE, ORGANIZATION);
    step("nothing saved at first", store.get(WORKSPACE, ORGANIZATION).map(|v| v.is_none()));
    step("save", store.put(WORKSPACE, ORGANIZATION, FIRST).map(|()| true));
    step("read back", store.get(WORKSPACE, ORGANIZATION).map(|v| v.as_deref() == Some(FIRST)));
    step(
        "listed by name alone",
        store
            .accounts()
            .map(|all| all.contains(&(WORKSPACE.to_owned(), ORGANIZATION.to_owned()))),
    );
    #[cfg(target_os = "ios")]
    step(
        "after first unlock, this device only, not in iCloud",
        platform::protected_as_asked(&store.service, &serde_json::to_string(&(WORKSPACE, ORGANIZATION)).unwrap_or_default()),
    );
    step("replace", store.put(WORKSPACE, ORGANIZATION, SECOND).map(|()| true));
    step("read the new value", store.get(WORKSPACE, ORGANIZATION).map(|v| v.as_deref() == Some(SECOND)));
    #[cfg(target_os = "android")]
    step("no plain text in the files", platform::files_hold(SECOND).map(|held| !held));
    step("delete", store.delete(WORKSPACE, ORGANIZATION).map(|()| true));
    step("gone after delete", store.get(WORKSPACE, ORGANIZATION).map(|v| v.is_none()));
    step("delete again is fine", store.delete(WORKSPACE, ORGANIZATION).map(|()| true));
    #[cfg(target_os = "ios")]
    lines.push(format!("Keychain status of a probe save: {}", platform::probe_status()));
    #[cfg(target_os = "ios")]
    {
        let other = MacKeychain { service: NOT_OZZIES.into() };
        for (name, kept) in [("the item kept earlier", &store), ("another service's item kept earlier", &other)] {
            lines.push(format!(
                "{name}: {}",
                match kept.get(KEPT.0, KEPT.1) {
                    Ok(Some(_)) => "present".to_owned(),
                    Ok(None) => "gone".to_owned(),
                    Err(error) => format!("FAILED ({error:?})"),
                }
            ));
        }
    }
    lines.join("\n")
}

#[cfg(test)]
#[path = "device_store_tests.rs"]
mod tests;

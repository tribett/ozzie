//! What an iPhone backs up of Ozzie (issue 76; docs/planning/mobile-basics.md "Backups"). An iPhone's iCloud and
//! computer backups take everything in the app's `Documents` and `Library` except `Library/Caches` (and `tmp`), so
//! Ozzie's own files (Tauri's `app_data_dir`, `Library/Application Support/<identifier>`) and the web view's saved data
//! (WebKit's `Library/WebKit`, with `Library/Cookies` and `Library/HTTPStorages` beside it) would go into them. At
//! every start, just after Tauri has made the window and before any secret is read, each of those folders is marked to
//! be left out (`kCFURLIsExcludedFromBackupKey`, the Core Foundation form of `URLResourceValues.isExcludedFromBackup`);
//! a folder's mark covers what is in it, and marking again each start puts back a mark a file operation reset.
//!
//! Apple calls the mark guidance to the system, not a guarantee that nothing appears in a backup, so this is what Ozzie
//! can do, not a promise: mobile-basics.md says what is verified. The secrets aren't here at all: they are Keychain
//! items readable on this device only, which Apple says never move to another device (device_store_ios.rs).
//! Android needs none of this: its manifest and data_extraction_rules.xml turn backups and moves off.
use std::path::{Path, PathBuf};

/// The folders left out of backups, under the app's home folder (its container).
pub const LEFT_OUT: [&str; 5] = [
    "Documents",
    "Library/Application Support",
    "Library/WebKit",
    "Library/Cookies",
    "Library/HTTPStorages",
];

/// Each folder in `LEFT_OUT`, under `home`.
pub fn left_out(home: &Path) -> Vec<PathBuf> {
    LEFT_OUT.iter().map(|folder| home.join(folder)).collect()
}

/// Marks each folder in `LEFT_OUT` to be left out of backups, making it first if it isn't there yet (WebKit and the
/// URL loading system make theirs only when first used; a mark on a folder also covers what is already in it). How many
/// were marked; one that couldn't be is tried again at the next start.
#[cfg(target_os = "ios")]
pub fn keep_out_of_backups(home: &Path) -> usize {
    left_out(home)
        .iter()
        .filter(|folder| std::fs::create_dir_all(folder).is_ok() && exclude(folder))
        .count()
}

#[cfg(target_os = "ios")]
#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    // In core-foundation-sys only behind a macOS feature; declared here as device_store_ios.rs declares its own.
    static kCFURLIsExcludedFromBackupKey: core_foundation_sys::string::CFStringRef;
}

/// Sets `kCFURLIsExcludedFromBackupKey` to true on `path`.
#[cfg(target_os = "ios")]
fn exclude(path: &Path) -> bool {
    use core_foundation_sys::base::{CFRelease, CFTypeRef, kCFAllocatorDefault};
    use core_foundation_sys::error::CFErrorRef;
    use core_foundation_sys::number::kCFBooleanTrue;
    use core_foundation_sys::url::{
        CFURLCreateFromFileSystemRepresentation, CFURLSetResourcePropertyForKey,
    };
    use std::os::unix::ffi::OsStrExt;

    let bytes = path.as_os_str().as_bytes();
    let Ok(len) = isize::try_from(bytes.len()) else {
        return false;
    };
    // SAFETY: the bytes are a valid buffer of `len` bytes for the call's duration; the URL it returns is owned here and
    // released below, as is any error the set returns.
    unsafe {
        let url =
            CFURLCreateFromFileSystemRepresentation(kCFAllocatorDefault, bytes.as_ptr(), len, 1);
        if url.is_null() {
            return false;
        }
        let mut error: CFErrorRef = std::ptr::null_mut();
        let set = CFURLSetResourcePropertyForKey(
            url,
            kCFURLIsExcludedFromBackupKey,
            kCFBooleanTrue as CFTypeRef,
            &mut error,
        );
        if !error.is_null() {
            CFRelease(error as CFTypeRef);
        }
        CFRelease(url as CFTypeRef);
        set != 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_out_ozzies_own_folder_and_the_web_views_and_nothing_apple_already_leaves_out() {
        let home = Path::new("/var/mobile/Containers/Data/Application/FICTIONAL");
        let folders = left_out(home);
        assert_eq!(folders.len(), LEFT_OUT.len());
        // Tauri's app_data_dir on an iPhone is Library/Application Support/<identifier> (dirs' data_dir, then the
        // identifier): inside a folder left out.
        let data = home.join("Library/Application Support/church.ozzie.app");
        assert!(folders.iter().any(|f| data.starts_with(f)));
        assert!(folders.contains(&home.join("Library/WebKit")));
        // Caches and tmp are never backed up, and Library itself isn't Ozzie's to mark.
        for not in ["Library/Caches", "tmp", "Library", "Library/Preferences"] {
            assert!(!folders.contains(&home.join(not)), "{not}");
        }
        assert!(folders.iter().all(|f| f.starts_with(home)));
    }
}

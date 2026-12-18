//! A notice held for quiet hours goes out once (docs/planning/mobile-checks-while-closed.md 2.7; review 3, M). On a phone
//! the page's tick and a check while Ozzie is closed can each release the same held notice, from copies of watch.json read
//! moments apart. Each release is shown through here with the held notice's identity: when it was first held (the
//! schedule's `held.since`, a closed ISO time, never text). The last one shown is kept, in memory and in a small file
//! beside watch.json (readable by this user only), under one lock, and the same one is never shown twice: a second
//! release of it is answered as already sent. A notice that couldn't be shown isn't kept, so the other side may still
//! show it. A Mac never passes one, so nothing here changes there. A notice that also brings news of its own is shown even
//! when its held one was (`release_with_news`; review 4).
//!
//! The lock is held while the notice is shown. So whatever shows it (a closed run's `Notifier`, the page's notice command)
//! must not need the main thread while it waits for the lock or holds it: the app's notice command is async for this,
//! and a closed run's notifier (slices 4 and 5) must not wait on the main thread either (review 4).
use std::io::Read;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

/// The last held notice shown, in Ozzie's app data folder: its `since`, nothing else.
pub const FILE: &str = "held-notice.sent";

/// A held notice's identity: its `since`, an ISO time as the page and native code write it
/// (`2026-11-21T04:00:00.000Z`: date, time, an optional fraction, UTC).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Episode(String);
impl Episode {
    /// None for anything but such a time.
    pub fn of(since: &str) -> Option<Self> {
        let b = since.as_bytes();
        let digits = |r: std::ops::Range<usize>| b.get(r).is_some_and(|d| d.iter().all(u8::is_ascii_digit));
        let fixed = b.len() >= 20
            && digits(0..4)
            && b[4] == b'-'
            && digits(5..7)
            && b[7] == b'-'
            && digits(8..10)
            && b[10] == b'T'
            && digits(11..13)
            && b[13] == b':'
            && digits(14..16)
            && b[16] == b':'
            && digits(17..19);
        let rest = b.get(19..).unwrap_or_default();
        let tail = match rest {
            [b'Z'] => true,
            [b'.', fraction @ .., b'Z'] => (1..=9).contains(&fraction.len()) && fraction.iter().all(u8::is_ascii_digit),
            _ => false,
        };
        (fixed && tail).then(|| Self(since.to_owned()))
    }
}

/// What became of a release.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Released {
    Shown,
    /// This held notice was shown already (by the page, or by a check while Ozzie was closed): nothing shown now.
    AlreadySent,
    /// The phone couldn't show it; not kept.
    NotShown,
}

/// The last held notice shown, for the whole process: the page's notices and a check while Ozzie is closed alike.
#[derive(Default)]
pub struct HeldOnce(Mutex<Option<Episode>>);
impl HeldOnce {
    /// The process's one.
    pub fn shared() -> &'static HeldOnce {
        static ONE: OnceLock<HeldOnce> = OnceLock::new();
        ONE.get_or_init(HeldOnce::default)
    }
    /// `show` the held notice `episode`, unless it was shown already. `dir`: Ozzie's app data folder.
    pub fn release(&self, dir: &Path, episode: &Episode, show: impl FnOnce() -> bool) -> Released {
        let mut last = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if last.is_none() {
            *last = kept(dir);
        }
        if last.as_ref() == Some(episode) {
            return Released::AlreadySent;
        }
        if !show() {
            return Released::NotShown;
        }
        *last = Some(episode.clone());
        // Kept in memory whatever becomes of the file: a file that couldn't be written only forgets it at a restart.
        let _ = crate::model::write_private(&dir.join(FILE), episode.0.as_bytes());
        Released::Shown
    }
    /// `show` a notice that brings the held notice `episode` and news of its own, whether or not that held one was shown
    /// already: the news is never dropped for it (a held one shown whose write was lost, say; review 4). Shown, the held
    /// one is kept as shown all the same, so a late release of it alone shows nothing.
    pub fn release_with_news(&self, dir: &Path, episode: &Episode, show: impl FnOnce() -> bool) -> Released {
        let mut last = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if !show() {
            return Released::NotShown;
        }
        if last.as_ref() != Some(episode) {
            *last = Some(episode.clone());
            let _ = crate::model::write_private(&dir.join(FILE), episode.0.as_bytes());
        }
        Released::Shown
    }
}
/// The file's episode; none when there is no file or it holds anything else.
fn kept(dir: &Path) -> Option<Episode> {
    let mut text = String::new();
    std::fs::File::open(dir.join(FILE)).ok()?.take(64).read_to_string(&mut text).ok()?;
    Episode::of(&text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn folder(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("ozzie-held-{name}-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn only_a_closed_iso_time_names_a_held_notice() {
        for ok in ["2026-11-21T04:00:00.000Z", "2026-11-21T04:00:00Z", "2026-11-21T04:00:00.123456789Z"] {
            assert!(Episode::of(ok).is_some(), "{ok}");
        }
        for bad in ["", "2026-11-21", "2026-11-21T04:00:00", "2026-11-21T04:00:00.Z", "2026-11-21T04:00:00.0000000000Z",
            "2026-11-21T04:00:00+01:00", "2026-11-21 04:00:00Z", "2026-11-21T04:00:00.000Z\n", "someone's notice", "２026-11-21T04:00:00Z"] {
            assert!(Episode::of(bad).is_none(), "{bad:?}");
        }
    }

    #[test]
    fn a_held_notice_is_shown_once_even_after_a_restart() {
        let dir = folder("once");
        let (first, second) = (Episode::of("2026-11-21T04:00:00.000Z").unwrap(), Episode::of("2026-11-22T04:00:00.000Z").unwrap());
        let shown = Cell::new(0);
        let show = || {
            shown.set(shown.get() + 1);
            true
        };
        let held = HeldOnce::default();
        assert_eq!(held.release(&dir, &first, show), Released::Shown);
        assert_eq!(held.release(&dir, &first, show), Released::AlreadySent);
        // Ozzie started again: the file remembers it.
        let again = HeldOnce::default();
        assert_eq!(again.release(&dir, &first, show), Released::AlreadySent);
        assert_eq!(shown.get(), 1);
        // The file: the time only, this user's only.
        assert_eq!(std::fs::read_to_string(dir.join(FILE)).unwrap(), "2026-11-21T04:00:00.000Z");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(dir.join(FILE)).unwrap().permissions().mode() & 0o777, 0o600);
        }
        // Another held notice goes out, and is then the one kept.
        assert_eq!(again.release(&dir, &second, show), Released::Shown);
        assert_eq!(again.release(&dir, &first, show), Released::Shown);
        assert_eq!(shown.get(), 3);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn news_with_a_held_notice_is_shown_though_that_one_was_and_it_stays_kept() {
        let dir = folder("news");
        let episode = Episode::of("2026-11-21T04:00:00.000Z").unwrap();
        let held = HeldOnce::default();
        assert_eq!(held.release(&dir, &episode, || true), Released::Shown);
        assert_eq!(held.release_with_news(&dir, &episode, || true), Released::Shown);
        assert_eq!(held.release(&dir, &episode, || panic!("shown twice")), Released::AlreadySent);
        // First shown with news: kept, so a release of it alone after shows nothing; one not shown keeps nothing.
        let other = Episode::of("2026-11-22T04:00:00.000Z").unwrap();
        assert_eq!(held.release_with_news(&dir, &other, || false), Released::NotShown);
        assert_eq!(held.release_with_news(&dir, &other, || true), Released::Shown);
        assert_eq!(HeldOnce::default().release(&dir, &other, || panic!("shown twice")), Released::AlreadySent);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn one_that_couldnt_be_shown_isnt_kept_and_a_bad_file_is_none() {
        let dir = folder("unshown");
        let episode = Episode::of("2026-11-21T04:00:00.000Z").unwrap();
        let held = HeldOnce::default();
        assert_eq!(held.release(&dir, &episode, || false), Released::NotShown);
        assert!(!dir.join(FILE).exists());
        assert_eq!(held.release(&dir, &episode, || true), Released::Shown);
        // A file holding anything else names nothing: the notice is shown.
        std::fs::write(dir.join(FILE), "not a time").unwrap();
        assert_eq!(HeldOnce::default().release(&dir, &episode, || true), Released::Shown);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn two_releases_at_once_show_it_once() {
        let dir = folder("race");
        let episode = Episode::of("2026-11-21T04:00:00.000Z").unwrap();
        let held = HeldOnce::default();
        let shown = std::sync::atomic::AtomicUsize::new(0);
        std::thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| {
                    held.release(&dir, &episode, || {
                        std::thread::sleep(std::time::Duration::from_millis(5));
                        shown.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                        true
                    })
                });
            }
        });
        assert_eq!(shown.into_inner(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

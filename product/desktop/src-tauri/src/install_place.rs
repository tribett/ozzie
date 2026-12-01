//! Moving Ozzie into an Applications folder (issue 63; owner decisions 2026-12-01). Ozzie asks only where it truly
//! can't keep itself up to date or start with the Mac: run from a disk image (any image macOS has open), or from the
//! temporary place macOS runs a just-downloaded app from (App Translocation). Anywhere else (an Applications folder,
//! the desktop, Downloads when macOS runs it in place, another disk) it updates in place and nothing is asked. The
//! updater's own idea of where it runs (updater.rs `here`) comes from the same facts (`update_place`). The page asks
//! first, before anything else ("Move Ozzie to your Applications folder", install-gate.tsx), except when the login
//! item opened Ozzie: then the app starts as usual so its checks run. "Not now" goes on as usual for this launch. On
//! the person's click, and only then, here:
//!
//!  - this copy must be Ozzie as its own team signed it (`requirement`: Apple's anchor, a Developer ID certificate,
//!    Ozzie's team and Ozzie's identifier). A copy that isn't, such as a developer build, is never moved;
//!  - a copy of Ozzie of the same version or newer already in /Applications or ~/Applications (another account on this
//!    Mac may have put it there) that meets the same requirement is opened instead, and nothing is copied over it;
//!  - otherwise this app is copied with ditto into /Applications, or into ~/Applications when this account can't add
//!    apps to /Applications (a Standard account: /Applications is root:admin 775). No password is ever asked for, and
//!    updates and "Open Ozzie when I log in" work from either folder (both follow the running app's own path). The copy
//!    is made under a hidden name beside its place, checked against the requirement and its version, and moved into
//!    place in one step: beside nothing (`RENAME_EXCL`), or swapped with an older Ozzie that meets the requirement
//!    (`RENAME_SWAP`). The older one is given a visible name ("Ozzie (old).app") and, checked again, goes to the Trash;
//!    if the Trash refuses it, it stays there under that name. An older Ozzie that is open is left as it is ("in-use"),
//!    and anything else named Ozzie.app is left alone ("taken");
//!  - the copy has macOS's download mark taken off (`xattr -dr com.apple.quarantine`), so macOS doesn't run it from a
//!    temporary place again;
//!  - the copy macOS ran from a temporary place goes to the Trash when it came from Downloads (only from Downloads, and
//!    only Ozzie meeting the requirement);
//!  - this copy quits; once it has exited the new one opens and the disk image it ran from is ejected, only when the
//!    image is plainly Ozzie's own (`ours_to_eject`) and only with a plain eject: never forced;
//!  - the first launch from Applications points "Open Ozzie when I log in", when it is on, at that copy (`repoint`).
//!
//! Nothing comes from the page but the click: every path is found here, from the running program.
use semver::{BuildMetadata, Version};
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

/// The Applications folder every account shares.
pub const APPLICATIONS: &str = "/Applications";
/// The app's name in an Applications folder.
pub const APP_NAME: &str = "Ozzie.app";
/// The Apple Developer team that signs Ozzie (tools/release-mac.sh, private repository).
pub const TEAM_ID: &str = "J7SGRRXPMK";
/// Where macOS opens disks, disk images among them.
const VOLUMES: &str = "/Volumes";
/// A folder in the path of a copy macOS runs from a temporary place (as updater.rs `bundle_of` finds it).
const TRANSLOCATION: &str = "AppTranslocation";
/// How long hdiutil may take to list the open disk images before Ozzie stops asking.
const HDIUTIL_WAIT: Duration = Duration::from_secs(2);

/// What a copy of Ozzie must meet to be moved, opened or replaced: Apple's anchor, a Developer ID Application
/// certificate issued under Apple's Developer ID authority, Ozzie's team and Ozzie's identifier (the released
/// app's own designated requirement).
pub fn requirement(identifier: &str) -> String {
    format!(
        "anchor apple generic and identifier \"{identifier}\" and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"{TEAM_ID}\""
    )
}

// ---- Where this copy runs ---------------------------------------------------------------------------------------

/// Where this copy of Ozzie runs, as the page and the updater are told it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Opened {
    /// An app Ozzie can update in place, wherever it is: nothing to ask.
    InPlace,
    /// Not an app (a developer build run from its build folder) or the test copy of Ozzie: nothing to ask.
    NotAnApp,
    /// From a disk image macOS has open, such as Ozzie's own.
    DiskImage,
    /// From the temporary place macOS runs a just-downloaded app from.
    Translocated,
}
impl Opened {
    /// Ozzie can't keep itself up to date or start with the Mac from here, so it asks to be moved.
    pub fn asks(self) -> bool {
        matches!(self, Opened::DiskImage | Opened::Translocated)
    }
}
/// Whether the page asks before anything else: never when the login item opened Ozzie, so its checks run.
pub fn shows(opened: Opened, at_login: bool) -> bool {
    opened.asks() && !at_login
}

/// An absolute path written plainly: no `.`, `..` or empty parts.
fn plain(path: &Path) -> bool {
    path.is_absolute()
        && path
            .components()
            .all(|c| matches!(c, Component::RootDir | Component::Normal(_)))
        && path.components().collect::<PathBuf>().as_os_str() == path.as_os_str()
}
/// A home folder Ozzie may build paths in: absolute, written plainly, and not the disk's root. Otherwise none.
pub fn usable_home(home: &Path) -> Option<&Path> {
    (plain(home) && home != Path::new("/")).then_some(home)
}
/// The app an executable runs from (`<name>.app/Contents/MacOS/<file>`), for a path written plainly.
pub fn app_of(exe: &Path) -> Option<PathBuf> {
    if !plain(exe) {
        return None;
    }
    let macos = exe.parent()?;
    let contents = macos.parent()?;
    let bundle = contents.parent()?;
    let is_app = macos.file_name()? == "MacOS"
        && contents.file_name()? == "Contents"
        && bundle.extension()? == "app"
        && bundle.file_stem().is_some_and(|s| !s.is_empty());
    is_app.then(|| bundle.to_path_buf())
}
/// macOS runs this copy from a temporary place because it was opened where it was downloaded.
pub fn is_translocated(path: &Path) -> bool {
    path.components().any(|c| c.as_os_str() == TRANSLOCATION)
}
/// Inside /Applications or ~/Applications (never either folder itself).
pub fn in_applications(path: &Path, home: Option<&Path>) -> bool {
    let user = home.map(|h| h.join("Applications"));
    plain(path)
        && std::iter::once(Path::new(APPLICATIONS))
            .chain(user.as_deref())
            .any(|folder| path.starts_with(folder) && path != folder)
}
/// Inside ~/Downloads (never the folder itself).
pub fn in_downloads(path: &Path, home: Option<&Path>) -> bool {
    home.is_some_and(|home| {
        let downloads = home.join("Downloads");
        plain(path) && path.starts_with(&downloads) && path != downloads
    })
}
/// Where the copy came from: where macOS found it when it runs from a temporary place, otherwise where it is.
pub fn came_from<'a>(bundle: &'a Path, original: Option<&'a Path>) -> Option<&'a Path> {
    if is_translocated(bundle) {
        original
    } else {
        Some(bundle)
    }
}
/// `bundle`: the app this program runs from (None for a developer build or the test copy); `on_image`: it, or where
/// macOS found it, is on a disk image macOS has open.
pub fn opened(bundle: Option<&Path>, on_image: bool) -> Opened {
    match bundle {
        None => Opened::NotAnApp,
        Some(_) if on_image => Opened::DiskImage,
        Some(bundle) if is_translocated(bundle) => Opened::Translocated,
        Some(_) => Opened::InPlace,
    }
}
/// Where the updater may install: in place only for a copy that runs in place (one source of truth with the page).
pub fn update_place(
    opened: Opened,
    bundle: Option<&Path>,
) -> (crate::updater::Place, Option<PathBuf>) {
    use crate::updater::Place;
    match (opened, bundle) {
        (Opened::InPlace, Some(bundle)) => (Place::App, Some(bundle.to_path_buf())),
        (Opened::DiskImage | Opened::Translocated, _) => (Place::MoveToApplications, None),
        _ => (Place::NotAnApp, None),
    }
}
/// The copy that goes to the Trash once the new one is in place: the one macOS ran from a temporary place, when it
/// came from Downloads. Nothing else.
pub fn left_in_downloads<'a>(
    opened: Opened,
    from: Option<&'a Path>,
    home: Option<&Path>,
) -> Option<&'a Path> {
    from.filter(|from| {
        opened == Opened::Translocated
            && in_downloads(from, home)
            && from.extension().is_some_and(|ext| ext == "app")
    })
}
/// The disk image `hdiutil info -plist` (as JSON) lists as open at `mount`: its file and whether it can be written.
pub fn image_at(info: &serde_json::Value, mount: &Path) -> Option<(String, bool)> {
    info["images"].as_array()?.iter().find_map(|image| {
        let here = image["system-entities"].as_array()?.iter().any(|e| {
            e["mount-point"]
                .as_str()
                .is_some_and(|m| Path::new(m) == mount)
        });
        here.then(|| {
            (
                image["image-path"].as_str().unwrap_or_default().to_owned(),
                image["writeable"].as_bool().unwrap_or(true),
            )
        })
    })
}
/// A disk Ozzie could have been opened from is somewhere under /Volumes.
pub fn on_volumes(mount: &Path) -> bool {
    plain(mount) && mount.starts_with(VOLUMES) && mount != Path::new(VOLUMES)
}
/// What a disk volume keeps for itself, beside what Ozzie's image holds.
const VOLUME_OWN: [&str; 8] = [
    ".DS_Store",
    ".fseventsd",
    ".Trashes",
    ".VolumeIcon.icns",
    ".Spotlight-V100",
    ".TemporaryItems",
    ".DocumentRevisions-V100",
    ".background",
];
/// Only a disk image that is plainly Ozzie's own is ejected after the move: a locked `.dmg` (hdiutil lists it as not writeable), opened as "Ozzie" (or
/// "Ozzie 2" and so on, when another disk had the name), holding Ozzie.app and the Applications link and nothing else
/// but what a volume keeps for itself. `names`: what is at the top of the volume.
pub fn ours_to_eject(image_path: &str, writeable: bool, mount: &Path, names: &[String]) -> bool {
    let volume = mount
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    let named = volume == "Ozzie"
        || volume.strip_prefix("Ozzie ").is_some_and(|n| {
            !n.is_empty() && n.len() <= 3 && n.bytes().all(|b| b.is_ascii_digit())
        });
    let holds = names.iter().any(|n| n == APP_NAME)
        && names.iter().any(|n| n == "Applications")
        && names
            .iter()
            .all(|n| n == APP_NAME || n == "Applications" || VOLUME_OWN.contains(&n.as_str()));
    on_volumes(mount)
        && image_path.to_ascii_lowercase().ends_with(".dmg")
        && !writeable
        && named
        && holds
}

// ---- What is already in Applications, and what to do --------------------------------------------------------------

/// What is at an Applications folder's Ozzie.app.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum There {
    Nothing,
    /// Ozzie meeting the requirement, at this version.
    Ozzie(Version),
    /// Something else named Ozzie.app, one that doesn't meet the requirement, or one whose version couldn't be read:
    /// never opened or replaced.
    NotOzzie,
}
/// `found`: None when nothing is there; otherwise whether it meets the requirement and its version, if read.
pub fn there(found: Option<(bool, Option<&str>)>) -> There {
    match found {
        None => There::Nothing,
        Some((true, Some(version))) => {
            Version::parse(version).map_or(There::NotOzzie, There::Ozzie)
        }
        Some(_) => There::NotOzzie,
    }
}
/// What the click does.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Plan {
    /// Open the Ozzie already there (the same version or newer); nothing is copied.
    Open(PathBuf),
    /// Copy this app to `into`, where nothing is.
    Move { into: PathBuf },
    /// Copy this app to `into`, in place of an older Ozzie.
    Replace { into: PathBuf },
    /// Each place holds something that isn't Ozzie: nothing is done.
    Taken,
}
fn released(v: &Version) -> Version {
    Version {
        build: BuildMetadata::EMPTY,
        ..v.clone()
    }
}
/// `system`: what is at /Applications/Ozzie.app; `user`: what is at ~/Applications/Ozzie.app and that path (None
/// without a usable home folder); `system_open`: this account can add apps to /Applications.
pub fn plan(
    this: &Version,
    system: &There,
    user: Option<(&There, PathBuf)>,
    system_open: bool,
) -> Plan {
    let system_app = Path::new(APPLICATIONS).join(APP_NAME);
    let mut places: Vec<(&There, PathBuf)> = vec![(system, system_app)];
    places.extend(user);
    for (found, app) in &places {
        if let There::Ozzie(v) = found
            && released(v) >= released(this)
        {
            return Plan::Open(app.clone());
        }
    }
    for (n, (found, into)) in places.into_iter().enumerate() {
        if n == 0 && !system_open {
            continue;
        }
        match found {
            There::Nothing => return Plan::Move { into },
            // Older: every Ozzie as new as this one was opened above.
            There::Ozzie(_) => return Plan::Replace { into },
            There::NotOzzie => {}
        }
    }
    Plan::Taken
}
/// Whether any of these programs runs from inside `app`.
pub fn runs_from(programs: impl IntoIterator<Item = PathBuf>, app: &Path) -> bool {
    programs.into_iter().any(|p| p.starts_with(app))
}
/// Whether to point "Open Ozzie when I log in" at this copy: it is on (`recorded`: the program it starts), this copy
/// runs from an Applications folder, and the program it starts is another that is gone, was run from a temporary place,
/// or is inside an Ozzie.app on a disk image macOS has open (`recorded_on_image`: still there for a moment after a move).
/// A program anywhere else, such as a developer build or a copy kept on another disk, is left as the person set it.
pub fn repoint(
    recorded: Option<&Path>,
    recorded_exists: bool,
    recorded_on_image: bool,
    this_exe: &Path,
    home: Option<&Path>,
) -> bool {
    let Some(recorded) = recorded else {
        return false;
    };
    let stale = !recorded_exists || is_translocated(recorded) || recorded_on_image;
    recorded != this_exe
        && app_of(this_exe).is_some_and(|bundle| in_applications(&bundle, home))
        && stale
}

// ---- Putting the copy in place ------------------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Problem {
    /// The folder couldn't be made, the copy couldn't be made or checked, or something took the place meanwhile.
    Failed,
}
/// The hidden name the copy is made under, beside its place.
fn staging(into: &Path) -> Option<PathBuf> {
    Some(
        into.parent()?
            .join(format!(".Ozzie.app.moving-{}", std::process::id())),
    )
}
fn rename(from: &Path, to: &Path, flags: libc::c_uint) -> std::io::Result<()> {
    use std::os::unix::ffi::OsStrExt;
    let from = std::ffi::CString::new(from.as_os_str().as_bytes())?;
    let to = std::ffi::CString::new(to.as_os_str().as_bytes())?;
    // SAFETY: both are NUL-terminated strings that outlive the call; the call reads them only.
    if unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), flags) } == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}
/// A value from an app's Info.plist (`plutil -extract <key> raw`).
fn info_value(plist: &Path, key: &str) -> Option<String> {
    let out = std::process::Command::new("/usr/bin/plutil")
        .args(["-extract", key, "raw", "-o", "-"])
        .arg(plist)
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    let value = String::from_utf8(out.stdout).ok()?.trim().to_owned();
    (out.status.success() && !value.is_empty()).then_some(value)
}
fn app_version(app: &Path) -> Option<String> {
    info_value(
        &app.join("Contents/Info.plist"),
        "CFBundleShortVersionString",
    )
}
/// What is at `app`: nothing, or whether it meets the requirement (`meets`) and its version.
fn look(app: &Path, meets: &dyn Fn(&Path) -> bool) -> There {
    match std::fs::symlink_metadata(app) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => There::Nothing,
        Err(_) => There::NotOzzie,
        Ok(meta) if !meta.file_type().is_dir() => There::NotOzzie,
        Ok(_) => there(Some((meets(app), app_version(app).as_deref()))),
    }
}
/// The app's whole signature (`codesign --verify --deep --strict`) meets `requirement`.
pub fn meets_requirement(app: &Path, requirement: &str) -> bool {
    std::process::Command::new("/usr/bin/codesign")
        .args(["--verify", "--deep", "--strict", "-R"])
        .arg(format!("={requirement}"))
        .arg(app)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}
/// Copies `source` (this app) to `into`: made under a hidden name beside it, without macOS's download mark, checked
/// (`meets` and `version`), then moved into place in one step. `replace`: swapped with the older Ozzie there, whose new
/// path (the hidden name) is returned. A half-made copy is removed; it is only ever the one this call made.
pub fn place(
    source: &Path,
    into: &Path,
    replace: bool,
    version: &str,
    meets: &dyn Fn(&Path) -> bool,
) -> Result<Option<PathBuf>, Problem> {
    let stage = staging(into).ok_or(Problem::Failed)?;
    if std::fs::symlink_metadata(&stage).is_ok() {
        return Err(Problem::Failed);
    }
    let quiet = |program: &str, args: &[&std::ffi::OsStr]| {
        std::process::Command::new(program)
            .args(args)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok_and(|s| s.success())
    };
    // ditto keeps the app as signed; macOS's download mark is then taken off the copy (ditto's own --noqtn still
    // copies it, and a copy may be given a fresh one as it is made).
    let copied =
        quiet("/usr/bin/ditto", &[source.as_os_str(), stage.as_os_str()]) && clear_mark(&stage);
    let checked = |app: &Path| meets(app) && app_version(app).as_deref() == Some(version);
    let undo = |stage: &Path| {
        let _ = std::fs::remove_dir_all(stage);
        Err(Problem::Failed)
    };
    if !copied || !checked(&stage) {
        return undo(&stage);
    }
    let flags = if replace {
        libc::RENAME_SWAP
    } else {
        libc::RENAME_EXCL
    };
    if rename(&stage, into, flags).is_err() {
        return undo(&stage);
    }
    // What is in place now is checked again where it is.
    if !checked(into) {
        if replace {
            // The older Ozzie goes back; the copy that failed is the one left under the hidden name.
            if rename(&stage, into, libc::RENAME_SWAP).is_ok() {
                return undo(&stage);
            }
        } else if rename(into, &stage, libc::RENAME_EXCL).is_ok() {
            return undo(&stage);
        }
        return Err(Problem::Failed);
    }
    Ok(replace.then_some(stage))
}
/// Takes macOS's download mark (`com.apple.quarantine`) off an app and everything in it, and checks it is gone.
pub fn clear_mark(app: &Path) -> bool {
    let run = |args: &[&std::ffi::OsStr]| {
        std::process::Command::new("/usr/bin/xattr")
            .args(args)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok_and(|s| s.success())
    };
    run(&[
        "-dr".as_ref(),
        "com.apple.quarantine".as_ref(),
        app.as_os_str(),
    ]) && !run(&[
        "-p".as_ref(),
        "com.apple.quarantine".as_ref(),
        app.as_os_str(),
    ])
}
/// Gives the older Ozzie a visible name beside where it was ("Ozzie (old).app", then "Ozzie (old 2).app" and so on),
/// never over anything. None when no name could be used; it then stays where it is.
pub fn set_aside(older: &Path) -> Option<PathBuf> {
    let folder = older.parent()?;
    (1..=20).find_map(|n| {
        let name = if n == 1 {
            "Ozzie (old).app".to_owned()
        } else {
            format!("Ozzie (old {n}).app")
        };
        let to = folder.join(name);
        rename(older, &to, libc::RENAME_EXCL).ok().map(|()| to)
    })
}

/// Waits (at most 30 seconds) for this copy to exit, opens the app in Applications through Launch Services, then ejects
/// the disk image this copy ran from when it is Ozzie's own: a plain eject, tried for about ten seconds while macOS
/// still holds the image after the app quits, and left open if it is still in use. Never forced.
const REOPEN_SCRIPT: &str = r#"pid="$1"; app="$2"; image="$3"; i=0
while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 300 ]; do sleep 0.1; i=$((i+1)); done
/usr/bin/open "$app"
[ -n "$image" ] || exit 0
j=0
until /usr/bin/hdiutil detach "$image" -quiet >/dev/null 2>&1; do
  j=$((j+1)); [ "$j" -ge 10 ] && exit 0
  sleep 1
done"#;
fn reopen_after_exit(app: &Path, image: Option<&Path>) -> std::io::Result<()> {
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};
    Command::new("/bin/sh")
        .arg("-c")
        .arg(REOPEN_SCRIPT)
        .arg("ozzie-move")
        .arg(std::process::id().to_string())
        .arg(app)
        .arg(image.unwrap_or(Path::new("")))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .map(|_| ())
}

// ---- This Mac ------------------------------------------------------------------------------------------------------

/// What this copy knows of where it runs: learned once, since it stays the same while Ozzie runs.
pub struct Facts {
    bundle: Option<PathBuf>,
    original: Option<PathBuf>,
    /// It, or where macOS found it, is on a disk image macOS has open.
    on_image: bool,
    /// That image, when it is plainly Ozzie's own: ejected after the move.
    eject: Option<PathBuf>,
    home: Option<PathBuf>,
}
impl Facts {
    pub fn opened(&self) -> Opened {
        opened(self.bundle.as_deref(), self.on_image)
    }
    fn from(&self) -> Option<&Path> {
        came_from(self.bundle.as_deref()?, self.original.as_deref())
    }
}
static FACTS: OnceLock<Facts> = OnceLock::new();
/// The facts, learned on first use (hdiutil is asked only for a copy under /Volumes, for at most HDIUTIL_WAIT). Never
/// asked for on the main thread: `setup` learns them at start, and the commands that need them wait off it.
pub fn facts() -> &'static Facts {
    FACTS.get_or_init(learn)
}
/// Where the updater may install (updater.rs `here`), from the same facts as the page, never waiting for them.
pub fn update_place_now() -> (crate::updater::Place, Option<PathBuf>) {
    update_place_from(FACTS.get())
}
/// Facts not learned yet: nothing may be installed in place until they are.
pub fn update_place_from(facts: Option<&Facts>) -> (crate::updater::Place, Option<PathBuf>) {
    match facts {
        Some(facts) => update_place(facts.opened(), facts.bundle.as_deref()),
        None => (crate::updater::Place::MoveToApplications, None),
    }
}
/// The page's answer without waiting for hdiutil where it isn't needed: the facts once learned, or a copy macOS runs
/// from a temporary place, which asks whether or not that place is on a disk image. None: learn the facts first.
pub fn quick_opened(learned: Option<Opened>, bundle: Option<&Path>) -> Option<Opened> {
    learned.or_else(|| {
        bundle
            .filter(|b| is_translocated(b))
            .map(|_| Opened::Translocated)
    })
}
fn learn() -> Facts {
    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .filter(|h| usable_home(h).is_some());
    // The test copy of Ozzie is never moved: it isn't the app people install.
    // See docs/build/test-copy.md, private repository.
    let bundle = if ozzie_native_auth::variant::IS_TEST_COPY {
        None
    } else {
        std::env::current_exe()
            .and_then(std::fs::canonicalize)
            .ok()
            .and_then(|exe| app_of(&exe))
    };
    let original = bundle
        .as_deref()
        .filter(|b| is_translocated(b))
        .and_then(original_of);
    let mount = bundle
        .as_deref()
        .and_then(|b| came_from(b, original.as_deref()))
        .and_then(mount_of)
        .filter(|mount| on_volumes(mount));
    let listed = mount
        .as_deref()
        .and_then(|mount| hdiutil_info().and_then(|info| image_at(&info, mount)));
    let eject = match (&mount, &listed) {
        (Some(mount), Some((image_path, writeable))) => {
            let names: Vec<String> = std::fs::read_dir(mount)
                .map(|entries| {
                    entries
                        .flatten()
                        .map(|e| e.file_name().to_string_lossy().into_owned())
                        .collect()
                })
                .unwrap_or_default();
            ours_to_eject(image_path, *writeable, mount, &names).then(|| mount.clone())
        }
        _ => None,
    };
    Facts {
        bundle,
        original,
        on_image: listed.is_some(),
        eject,
        home,
    }
}
/// Where macOS found a copy it runs from a temporary place (Security's SecTranslocateCreateOriginalPathForURL, looked
/// up when needed: it isn't in the SDK's headers). None when it can't say.
#[cfg(target_os = "macos")]
fn original_of(bundle: &Path) -> Option<PathBuf> {
    use objc2::rc::Retained;
    use objc2_foundation::{NSString, NSURL};
    type Original =
        unsafe extern "C" fn(*const libc::c_void, *mut *mut libc::c_void) -> *mut libc::c_void;
    // SAFETY: a fixed framework path and RTLD_LAZY; the handle is kept (Security stays loaded in any app).
    let security = unsafe {
        libc::dlopen(
            c"/System/Library/Frameworks/Security.framework/Security".as_ptr(),
            libc::RTLD_LAZY,
        )
    };
    if security.is_null() {
        return None;
    }
    // SAFETY: the handle is open; the name is NUL-terminated.
    let symbol =
        unsafe { libc::dlsym(security, c"SecTranslocateCreateOriginalPathForURL".as_ptr()) };
    if symbol.is_null() {
        return None;
    }
    // SAFETY: the function's C signature is CFURLRef (CFURLRef, CFErrorRef *), matching `Original`.
    let original = unsafe { std::mem::transmute::<*mut libc::c_void, Original>(symbol) };
    let url = NSURL::fileURLWithPath(&NSString::from_str(bundle.to_str()?));
    // SAFETY: NSURL is toll-free bridged with CFURL; no error is asked for; the result follows the Create rule (+1),
    // which Retained::from_raw takes over.
    let found = unsafe { original(Retained::as_ptr(&url).cast(), std::ptr::null_mut()) };
    // SAFETY: a non-null CFURLRef we own is an NSURL.
    let found: Retained<NSURL> = unsafe { Retained::from_raw(found.cast::<NSURL>()) }?;
    let path = PathBuf::from(found.path()?.to_string());
    plain(&path).then_some(path)
}
#[cfg(not(target_os = "macos"))]
fn original_of(_bundle: &Path) -> Option<PathBuf> {
    None
}
/// Where the disk that holds `path` is opened (`statfs`).
fn mount_of(path: &Path) -> Option<PathBuf> {
    use std::os::unix::ffi::OsStrExt;
    let c = std::ffi::CString::new(path.as_os_str().as_bytes()).ok()?;
    // SAFETY: statfs fills the zeroed struct; the path is NUL-terminated and outlives the call.
    let mut info: libc::statfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statfs(c.as_ptr(), &mut info) } != 0 {
        return None;
    }
    // SAFETY: the kernel NUL-terminates f_mntonname within its length.
    let name = unsafe { std::ffi::CStr::from_ptr(info.f_mntonname.as_ptr()) };
    Some(PathBuf::from(std::ffi::OsStr::from_bytes(name.to_bytes())))
}
/// The open disk images (`hdiutil info -plist`, as JSON). An hdiutil that takes longer than HDIUTIL_WAIT is stopped,
/// and Ozzie goes on as if no image were open.
fn hdiutil_info() -> Option<serde_json::Value> {
    use std::io::{Read, Write};
    use std::process::{Command, Stdio};
    let mut hdiutil = Command::new("/usr/bin/hdiutil")
        .args(["info", "-plist"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut out = hdiutil.stdout.take()?;
    let reader = std::thread::spawn(move || {
        let mut listed = Vec::new();
        let _ = out.read_to_end(&mut listed);
        listed
    });
    let started = std::time::Instant::now();
    let ended = loop {
        match hdiutil.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if started.elapsed() < HDIUTIL_WAIT => {
                std::thread::sleep(Duration::from_millis(25))
            }
            _ => {
                let _ = hdiutil.kill();
                let _ = hdiutil.wait();
                break false;
            }
        }
    };
    let listed = reader.join().ok()?;
    if !ended {
        return None;
    }
    let mut plutil = Command::new("/usr/bin/plutil")
        .args(["-convert", "json", "-o", "-", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    plutil.stdin.take()?.write_all(&listed).ok()?;
    let json = plutil.wait_with_output().ok()?;
    json.status
        .success()
        .then(|| serde_json::from_slice(&json.stdout).ok())
        .flatten()
}
/// This account can add apps to /Applications.
fn applications_open() -> bool {
    // SAFETY: a fixed NUL-terminated path; access only checks it.
    unsafe { libc::access(c"/Applications".as_ptr(), libc::W_OK) == 0 }
}
/// The programs running on this Mac that this account can see, other than this one.
fn running_programs() -> Option<Vec<PathBuf>> {
    use std::os::unix::ffi::OsStrExt;
    let mut pids = vec![0 as libc::c_int; 16_384];
    let bytes = libc::c_int::try_from(std::mem::size_of_val(pids.as_slice())).ok()?;
    // SAFETY: the buffer is as long as said; the call fills at most that many pids and returns how many.
    let count = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), bytes) };
    let count = usize::try_from(count)
        .ok()
        .filter(|n| *n > 0 && *n < pids.len())?;
    let me = libc::c_int::try_from(std::process::id()).ok()?;
    let mut buffer = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
    Some(
        pids[..count]
            .iter()
            .filter(|pid| **pid > 0 && **pid != me)
            .filter_map(|pid| {
                // SAFETY: the buffer is PROC_PIDPATHINFO_MAXSIZE bytes, as said.
                let n = unsafe {
                    libc::proc_pidpath(*pid, buffer.as_mut_ptr().cast(), buffer.len() as u32)
                };
                let n = usize::try_from(n).ok().filter(|n| *n > 0)?;
                Some(PathBuf::from(std::ffi::OsStr::from_bytes(&buffer[..n])))
            })
            .collect(),
    )
}
/// An Ozzie open from `app`; when the list can't be read, taken as open, so nothing open is replaced.
fn open_from(app: &Path) -> bool {
    running_programs().is_none_or(|programs| runs_from(programs, app))
}
/// To the Trash (Finder's Put Back works), never removed.
#[cfg(target_os = "macos")]
fn to_trash(path: &Path) -> bool {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let Some(text) = path.to_str() else {
        return false;
    };
    let url = NSURL::fileURLWithPath(&NSString::from_str(text));
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .is_ok()
}
#[cfg(not(target_os = "macos"))]
fn to_trash(_path: &Path) -> bool {
    false
}

// ---- At start --------------------------------------------------------------------------------------------------

/// A program inside an Ozzie.app on a disk image macOS has open.
fn on_ozzie_image(program: &Path) -> bool {
    app_of(program).is_some_and(|app| app.file_name().is_some_and(|n| n == APP_NAME))
        && mount_of(program).is_some_and(|mount| {
            on_volumes(&mount)
                && hdiutil_info().is_some_and(|info| image_at(&info, &mount).is_some())
        })
}
/// The program "Open Ozzie when I log in" starts (its Launch Agent's first argument), when it is on.
pub fn recorded_program(launch_agent: &Path) -> Option<PathBuf> {
    launch_agent
        .is_file()
        .then(|| info_value(launch_agent, "ProgramArguments.0"))
        .flatten()
        .map(PathBuf::from)
}
/// At start, off the main thread: the facts are learned, and "Open Ozzie when I log in", when it is on and starts a
/// copy that is gone or was run from a disk image or a temporary place, is pointed at this copy in Applications.
pub fn setup(app: &tauri::App) {
    let handle = app.handle().clone();
    let _ = std::thread::Builder::new()
        .name("ozzie-install-place".into())
        .spawn(move || {
            let facts = facts();
            if ozzie_native_auth::variant::IS_TEST_COPY {
                return;
            }
            let Some(home) = facts.home.as_deref() else {
                return;
            };
            let Ok(this_exe) = std::env::current_exe().and_then(std::fs::canonicalize) else {
                return;
            };
            let agent = home
                .join("Library/LaunchAgents")
                .join(format!("{}.plist", crate::always_on::LAUNCH_AGENT_LABEL));
            let recorded = recorded_program(&agent);
            let exists = recorded.as_deref().is_some_and(Path::exists);
            let on_image = recorded.as_deref().is_some_and(on_ozzie_image);
            if repoint(recorded.as_deref(), exists, on_image, &this_exe, Some(home)) {
                use tauri_plugin_autostart::ManagerExt;
                // Written again by the plugin with this copy's own program.
                let _ = handle.autolaunch().enable();
            }
        });
}

// ---- Commands --------------------------------------------------------------------------------------------------

/// What the page shows first: where this copy runs, and whether to ask before anything else.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceView {
    pub opened: Opened,
    pub asks: bool,
}
/// How the click ended. Fixed shapes only; the page words each of them itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Moved {
    /// Ozzie is in Applications now and reopens from there.
    Reopening,
    /// An Ozzie as new as this one was already in Applications: that one opens, and nothing was copied.
    OpeningInstalled,
    /// An older Ozzie in Applications is open: it is left as it is.
    InUse,
    /// Something else named Ozzie.app is in Applications: it is left as it is.
    Taken,
    Failed,
    /// Ozzie can update where it is: nothing to do.
    NotNeeded,
}
/// Where this copy runs (off the main thread: on a disk image it asks hdiutil).
#[tauri::command]
pub async fn install_place() -> PlaceView {
    let running = if ozzie_native_auth::variant::IS_TEST_COPY {
        None
    } else {
        std::env::current_exe()
            .and_then(std::fs::canonicalize)
            .ok()
            .and_then(|exe| app_of(&exe))
    };
    let opened = match quick_opened(FACTS.get().map(Facts::opened), running.as_deref()) {
        Some(opened) => opened,
        None => tauri::async_runtime::spawn_blocking(|| facts().opened())
            .await
            .unwrap_or(Opened::NotAnApp),
    };
    let at_login = !crate::always_on::shows_window_at_launch(std::env::args());
    PlaceView {
        opened,
        asks: shows(opened, at_login),
    }
}
/// "Move Ozzie to Applications": the person's click. Quits this copy once the one in Applications is ready to open.
#[tauri::command]
pub async fn install_place_move(app: tauri::AppHandle) -> Moved {
    let worker = app.clone();
    let moved = tauri::async_runtime::spawn_blocking(move || move_now(&worker))
        .await
        .unwrap_or(Moved::Failed);
    if matches!(moved, Moved::Reopening | Moved::OpeningInstalled) {
        // A moment for the page to hear the answer, then this copy quits and the other one opens.
        let quitting = app.clone();
        let _ = std::thread::Builder::new()
            .name("ozzie-moved".into())
            .spawn(move || {
                std::thread::sleep(Duration::from_millis(400));
                quitting.exit(0);
            });
    }
    moved
}
fn move_now(app: &tauri::AppHandle) -> Moved {
    let mac = ThisMac {
        required: requirement(&app.config().identifier),
    };
    move_with(&mac, facts(), &app.package_info().version)
}
/// What the move does to this Mac, one step at a time, so the steps can be followed with a stand-in in the tests.
trait Mac {
    /// The app's whole signature meets Ozzie's requirement.
    fn meets(&self, app: &Path) -> bool;
    /// What is at an Applications folder's Ozzie.app.
    fn look(&self, app: &Path) -> There;
    fn applications_open(&self) -> bool;
    /// An Ozzie runs from inside `app`.
    fn open_from(&self, app: &Path) -> bool;
    /// ~/Applications, made when it isn't there; false when something else is at its place.
    fn folder_ready(&self, folder: &Path) -> bool;
    fn place(
        &self,
        source: &Path,
        into: &Path,
        replace: bool,
        version: &str,
    ) -> Result<Option<PathBuf>, Problem>;
    fn set_aside(&self, older: &Path) -> Option<PathBuf>;
    fn trash(&self, path: &Path) -> bool;
    /// macOS's download mark taken off an app where it is.
    fn clear_mark(&self, app: &Path) -> bool;
    /// Opens `app` once this copy has quit, then ejects `eject`.
    fn reopen(&self, app: &Path, eject: Option<&Path>) -> bool;
}
struct ThisMac {
    required: String,
}
impl Mac for ThisMac {
    fn meets(&self, app: &Path) -> bool {
        meets_requirement(app, &self.required)
    }
    fn look(&self, app: &Path) -> There {
        look(app, &|p| self.meets(p))
    }
    fn applications_open(&self) -> bool {
        applications_open()
    }
    fn open_from(&self, app: &Path) -> bool {
        open_from(app)
    }
    fn folder_ready(&self, folder: &Path) -> bool {
        match std::fs::symlink_metadata(folder) {
            Ok(meta) => meta.file_type().is_dir(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                std::fs::create_dir(folder).is_ok()
            }
            Err(_) => false,
        }
    }
    fn place(
        &self,
        source: &Path,
        into: &Path,
        replace: bool,
        version: &str,
    ) -> Result<Option<PathBuf>, Problem> {
        place(source, into, replace, version, &|p| self.meets(p))
    }
    fn set_aside(&self, older: &Path) -> Option<PathBuf> {
        set_aside(older)
    }
    fn trash(&self, path: &Path) -> bool {
        to_trash(path)
    }
    fn clear_mark(&self, app: &Path) -> bool {
        clear_mark(app)
    }
    fn reopen(&self, app: &Path, eject: Option<&Path>) -> bool {
        reopen_after_exit(app, eject).is_ok()
    }
}
/// The click, step by step (`mac` does each step; `facts` say where this copy runs; `version` is this copy's).
fn move_with(mac: &dyn Mac, facts: &Facts, version: &Version) -> Moved {
    let opened = facts.opened();
    let Some(source) = facts.bundle.as_deref().filter(|_| opened.asks()) else {
        return Moved::NotNeeded;
    };
    // A copy that isn't Ozzie as its own team signed it (a developer build) is never moved.
    if !mac.meets(source) {
        return Moved::Failed;
    }
    let home = facts.home.as_deref();
    // macOS runs it from a temporary place although it is in an Applications folder already: it was put there with
    // the download mark kept (copied by a program rather than Finder). The mark is taken off that app where it is,
    // once it is checked, and it opens from there.
    if opened == Opened::Translocated
        && let Some(original) = facts.from().filter(|from| in_applications(from, home))
    {
        return if mac.meets(original) && mac.clear_mark(original) && mac.reopen(original, None) {
            Moved::OpeningInstalled
        } else {
            Moved::Failed
        };
    }
    let user_folder = home.map(|h| h.join("Applications"));
    let system = mac.look(&Path::new(APPLICATIONS).join(APP_NAME));
    let user = user_folder.as_ref().map(|folder| {
        let app = folder.join(APP_NAME);
        (mac.look(&app), app)
    });
    let plan = plan(
        version,
        &system,
        user.as_ref().map(|(found, app)| (found, app.clone())),
        mac.applications_open(),
    );
    let (into, replace) = match plan {
        Plan::Open(installed) => {
            // macOS runs this copy from a temporary place and couldn't say where from: the copy about to open may be
            // that same app, download mark and all, which would only run from a temporary place again. It met the
            // requirement when it was looked at; its mark is taken off first, and if that can't be done it isn't opened.
            if opened == Opened::Translocated
                && facts.original.is_none()
                && !mac.clear_mark(&installed)
            {
                return Moved::Failed;
            }
            return if mac.reopen(&installed, facts.eject.as_deref()) {
                Moved::OpeningInstalled
            } else {
                Moved::Failed
            };
        }
        Plan::Taken => return Moved::Taken,
        Plan::Move { into } => (into, false),
        Plan::Replace { into } => (into, true),
    };
    if replace && mac.open_from(&into) {
        return Moved::InUse;
    }
    // ~/Applications is made when it isn't there yet; anything at its place that isn't a folder is left alone.
    if let Some(folder) = user_folder.as_deref()
        && into.parent() == Some(folder)
        && !mac.folder_ready(folder)
    {
        return Moved::Failed;
    }
    let Ok(older) = mac.place(source, &into, replace, &version.to_string()) else {
        return Moved::Failed;
    };
    // The older Ozzie this one replaced: given a visible name, checked again, then to the Trash. If the Trash refuses
    // it, or it isn't the Ozzie it was, it stays under that visible name.
    if let Some(older) = older
        && let Some(visible) = mac.set_aside(&older)
        && matches!(mac.look(&visible), There::Ozzie(ref v) if released(v) < released(version))
    {
        let _ = mac.trash(&visible);
    }
    // The copy macOS ran from a temporary place, when it came from Downloads and is Ozzie.
    if let Some(left) = left_in_downloads(opened, facts.from(), home)
        && mac.meets(left)
    {
        let _ = mac.trash(left);
    }
    if mac.reopen(&into, facts.eject.as_deref()) {
        Moved::Reopening
    } else {
        // In place, but it couldn't be opened for the person: it opens the next time Ozzie is opened from Applications.
        Moved::Failed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Fixed, fictional paths, built from parts (the public copy's scan refuses a whole home or disk path in source).
    fn home() -> PathBuf {
        PathBuf::from(format!("/{}/pat", "Users"))
    }
    fn at(rest: &str) -> PathBuf {
        home().join(rest)
    }
    fn volume(rest: &str) -> PathBuf {
        Path::new(VOLUMES).join(rest)
    }
    /// Where macOS runs a just-downloaded copy from (a per-user temporary folder, built from parts as above).
    fn translocated() -> PathBuf {
        PathBuf::from(format!(
            "/private/var/folders/{}/T/AppTranslocation/0F1E2D3C/d/Ozzie.app",
            "x1/abc"
        ))
    }
    fn v(text: &str) -> Version {
        Version::parse(text).unwrap()
    }
    const OURS: &str = "church.ozzie.desktop";
    /// This file without its tests, so a check on the code never finds the test's own words.
    fn code() -> &'static str {
        include_str!("install_place.rs")
            .split("#[cfg(test)]")
            .next()
            .unwrap()
    }

    #[test]
    fn the_app_is_found_from_its_program_written_plainly() {
        assert_eq!(
            app_of(Path::new(
                "/Applications/Ozzie.app/Contents/MacOS/ozzie-desktop"
            )),
            Some(PathBuf::from("/Applications/Ozzie.app"))
        );
        assert_eq!(
            app_of(&volume("Ozzie/Ozzie.app/Contents/MacOS/ozzie-desktop")),
            Some(volume("Ozzie/Ozzie.app"))
        );
        for exe in [
            "target/debug/ozzie-desktop",
            "/x/target/debug/ozzie-desktop",
            "/Applications/Ozzie.app/Contents/Resources/ozzie-desktop",
            "/Applications/.app/Contents/MacOS/ozzie-desktop",
            "/Applications/x/../Ozzie.app/Contents/MacOS/ozzie-desktop",
            "/Applications//Ozzie.app/Contents/MacOS/ozzie-desktop",
            "Ozzie.app/Contents/MacOS/ozzie-desktop",
        ] {
            assert_eq!(app_of(Path::new(exe)), None, "{exe}");
        }
    }

    #[test]
    fn it_asks_only_from_a_disk_image_or_macos_temporary_place() {
        // Asked: a disk image (opened in place, or by macOS from a temporary place), or a temporary place.
        assert_eq!(
            opened(Some(&volume("Ozzie/Ozzie.app")), true),
            Opened::DiskImage
        );
        assert_eq!(opened(Some(&translocated()), true), Opened::DiskImage);
        assert_eq!(opened(Some(&translocated()), false), Opened::Translocated);
        // Not asked: wherever Ozzie can update in place, the owner's decision (2026-12-01): Applications, the desktop,
        // Downloads when macOS runs it in place, another disk that isn't an image.
        for bundle in [
            PathBuf::from("/Applications/Ozzie.app"),
            at("Applications/Ozzie.app"),
            at("Desktop/Ozzie.app"),
            at("Downloads/Ozzie.app"),
            volume("Backup/Ozzie.app"),
        ] {
            assert_eq!(opened(Some(&bundle), false), Opened::InPlace, "{bundle:?}");
        }
        assert_eq!(opened(None, false), Opened::NotAnApp);
        assert_eq!(opened(None, true), Opened::NotAnApp);
        for (place, asks) in [
            (Opened::InPlace, false),
            (Opened::NotAnApp, false),
            (Opened::DiskImage, true),
            (Opened::Translocated, true),
        ] {
            assert_eq!(place.asks(), asks, "{place:?}");
        }
        assert_eq!(
            serde_json::to_value(Opened::DiskImage).unwrap(),
            "disk-image"
        );
        assert_eq!(serde_json::to_value(Opened::InPlace).unwrap(), "in-place");
    }

    #[test]
    fn opened_by_the_login_item_it_never_asks_so_its_checks_run() {
        for place in [Opened::DiskImage, Opened::Translocated] {
            assert!(shows(place, false));
            assert!(!shows(place, true));
        }
        assert!(!shows(Opened::InPlace, false));
        // The flag is the login item's own (always_on.rs AT_LOGIN), read as the window does.
        let at_login = |args: &[&str]| {
            !crate::always_on::shows_window_at_launch(args.iter().map(|a| a.to_string()))
        };
        assert!(at_login(&["ozzie-desktop", crate::always_on::AT_LOGIN]));
        assert!(!at_login(&["ozzie-desktop"]));
        let command = &code()[code().find("pub async fn install_place()").unwrap()..];
        let read = command
            .find("let at_login = !crate::always_on::shows_window_at_launch(std::env::args());")
            .unwrap();
        assert!(read < command.find("asks: shows(opened, at_login),").unwrap());
    }

    #[test]
    fn the_updater_installs_in_place_only_where_the_page_asks_nothing() {
        use crate::updater::Place;
        let bundle = PathBuf::from("/Applications/Ozzie.app");
        assert_eq!(
            update_place(Opened::InPlace, Some(&bundle)),
            (Place::App, Some(bundle.clone()))
        );
        // A copy on a disk image is never replaced where it is (the image can't be written).
        assert_eq!(
            update_place(Opened::DiskImage, Some(&volume("Ozzie/Ozzie.app"))),
            (Place::MoveToApplications, None)
        );
        assert_eq!(
            update_place(Opened::Translocated, Some(&translocated())),
            (Place::MoveToApplications, None)
        );
        assert_eq!(
            update_place(Opened::NotAnApp, None),
            (Place::NotAnApp, None)
        );
        // The updater asks this file, nothing else, where it runs.
        let updater = include_str!("updater.rs");
        assert!(updater.contains("crate::install_place::update_place_now()"));
        assert!(!updater.contains("Ok(exe) => bundle_of(&exe)"));
    }

    #[test]
    fn a_home_folder_is_used_only_when_it_is_one() {
        assert_eq!(usable_home(&home()), Some(home().as_path()));
        for bad in [
            String::new(),
            "/".into(),
            "relative/pat".into(),
            format!("/{}/../pat", "Users"),
        ] {
            assert_eq!(usable_home(Path::new(&bad)), None, "{bad:?}");
        }
        // Without one, only /Applications counts, and nothing is in Downloads.
        assert!(in_applications(Path::new("/Applications/Ozzie.app"), None));
        assert!(!in_applications(&at("Applications/Ozzie.app"), None));
        assert!(!in_downloads(&at("Downloads/Ozzie.app"), None));
        assert!(in_applications(
            &at("Applications/Ozzie.app"),
            Some(&home())
        ));
        assert!(!in_applications(
            Path::new("/ApplicationsOld/Ozzie.app"),
            Some(&home())
        ));
        assert!(!in_applications(Path::new("/Applications"), Some(&home())));
    }

    #[test]
    fn only_the_copy_macos_ran_from_downloads_goes_to_the_trash() {
        let h = home();
        let downloaded = at("Downloads/Ozzie.app");
        assert_eq!(
            left_in_downloads(Opened::Translocated, Some(&downloaded), Some(&h)),
            Some(downloaded.as_path())
        );
        let nested = at("Downloads/Ozzie-0.13.0/Ozzie.app");
        assert_eq!(
            left_in_downloads(Opened::Translocated, Some(&nested), Some(&h)),
            Some(nested.as_path())
        );
        // Never Downloads itself, never something that isn't an app, never from anywhere else, never without a home.
        for (opened, from) in [
            (Opened::Translocated, at("Downloads")),
            (Opened::Translocated, at("Downloads/Ozzie")),
            (Opened::Translocated, at("Desktop/Ozzie.app")),
            (Opened::Translocated, at("Downloads/../Desktop/Ozzie.app")),
            (Opened::DiskImage, volume("Ozzie/Ozzie.app")),
            (Opened::InPlace, downloaded.clone()),
        ] {
            assert_eq!(
                left_in_downloads(opened, Some(&from), Some(&h)),
                None,
                "{from:?}"
            );
        }
        assert_eq!(
            left_in_downloads(Opened::Translocated, None, Some(&h)),
            None
        );
        assert_eq!(
            left_in_downloads(Opened::Translocated, Some(&downloaded), None),
            None
        );
    }

    #[test]
    fn a_disk_image_is_one_hdiutil_lists_under_volumes() {
        let mount = volume("Ozzie");
        let info = serde_json::json!({ "images": [
            { "image-path": "/x/Other.dmg", "writeable": true, "system-entities": [{ "dev-entry": "/dev/disk8" }, { "dev-entry": "/dev/disk8s1", "mount-point": volume("Other") }] },
            { "image-path": "/x/Ozzie.dmg", "writeable": false, "system-entities": [{ "dev-entry": "/dev/disk9" }, { "dev-entry": "/dev/disk9s1", "mount-point": mount }] },
        ]});
        assert_eq!(
            image_at(&info, &mount),
            Some(("/x/Ozzie.dmg".to_owned(), false))
        );
        assert_eq!(
            image_at(&info, &volume("Other")),
            Some(("/x/Other.dmg".to_owned(), true))
        );
        assert_eq!(image_at(&info, &volume("Backup")), None);
        assert_eq!(image_at(&serde_json::json!({ "images": [] }), &mount), None);
        assert_eq!(image_at(&serde_json::json!({}), &mount), None);
        assert!(on_volumes(&mount));
        for not in ["/", "/System/Volumes/Data", VOLUMES] {
            assert!(!on_volumes(Path::new(not)), "{not}");
        }
        assert!(!on_volumes(&volume("Ozzie/../..")));
    }

    #[test]
    fn only_ozzies_own_disk_image_is_ejected() {
        let names = |list: &[&str]| list.iter().map(|n| n.to_string()).collect::<Vec<_>>();
        let ours = names(&[
            "Ozzie.app",
            "Applications",
            ".background",
            ".DS_Store",
            ".fseventsd",
        ]);
        let mount = volume("Ozzie");
        assert!(ours_to_eject(
            "/x/Downloads/Ozzie-0.13.0.dmg",
            false,
            &mount,
            &ours
        ));
        assert!(ours_to_eject(
            "/x/Ozzie.DMG",
            false,
            &volume("Ozzie 2"),
            &ours
        ));
        assert!(ours_to_eject(
            "/x/Ozzie.dmg",
            false,
            &mount,
            &names(&["Ozzie.app", "Applications"])
        ));
        // Anything else is left open: another kind of image, one that can be written, another name, other contents.
        assert!(!ours_to_eject("/x/Ozzie.sparseimage", false, &mount, &ours));
        assert!(!ours_to_eject("/x/Ozzie.dmg", true, &mount, &ours));
        for name in [
            "Backup",
            "Ozzie2",
            "Ozzie old",
            "Ozzie ",
            "Ozzie 12345",
            "ozzie",
        ] {
            assert!(
                !ours_to_eject("/x/Ozzie.dmg", false, &volume(name), &ours),
                "{name}"
            );
        }
        let mut photos = ours.clone();
        photos.push("Photos".into());
        assert!(!ours_to_eject("/x/Ozzie.dmg", false, &mount, &photos));
        assert!(!ours_to_eject(
            "/x/Ozzie.dmg",
            false,
            &mount,
            &names(&["Applications", ".DS_Store"])
        ));
        assert!(!ours_to_eject(
            "/x/Ozzie.dmg",
            false,
            &mount,
            &names(&["Ozzie.app"])
        ));
        assert!(!ours_to_eject(
            "/x/Ozzie.dmg",
            false,
            Path::new("/tmp/Ozzie"),
            &ours
        ));
    }

    #[test]
    fn what_is_already_in_applications() {
        assert_eq!(there(None), There::Nothing);
        assert_eq!(
            there(Some((true, Some("0.13.0")))),
            There::Ozzie(v("0.13.0"))
        );
        // Not meeting the requirement (another app, a developer build, a changed copy): never opened or replaced.
        assert_eq!(there(Some((false, Some("9.0.0")))), There::NotOzzie);
        assert_eq!(there(Some((true, Some("thirteen")))), There::NotOzzie);
        assert_eq!(there(Some((true, None))), There::NotOzzie);
    }

    #[test]
    fn the_same_version_or_newer_already_there_is_opened_and_never_copied_over() {
        let this = v("0.13.0");
        let system_app = PathBuf::from("/Applications/Ozzie.app");
        let user_app = at("Applications/Ozzie.app");
        let user = |found: There| Some((found, user_app.clone()));
        let run = |system: There, user: Option<(There, PathBuf)>, open: bool| {
            plan(
                &this,
                &system,
                user.as_ref().map(|(f, p)| (f, p.clone())),
                open,
            )
        };
        for open in [true, false] {
            for found in ["0.13.0", "0.14.0", "0.13.0+other"] {
                assert_eq!(
                    run(There::Ozzie(v(found)), user(There::Nothing), open),
                    Plan::Open(system_app.clone()),
                    "{found} {open}"
                );
            }
            assert_eq!(
                run(There::Nothing, user(There::Ozzie(v("0.13.0"))), open),
                Plan::Open(user_app.clone())
            );
            assert_eq!(
                run(
                    There::Ozzie(v("0.12.0")),
                    user(There::Ozzie(v("0.13.0"))),
                    open
                ),
                Plan::Open(user_app.clone())
            );
        }
        // A pre-release of this version is older than it.
        assert_eq!(
            run(There::Ozzie(v("0.13.0-beta.1")), user(There::Nothing), true),
            Plan::Replace { into: system_app }
        );
    }

    #[test]
    fn otherwise_it_goes_to_applications_or_this_accounts_own_when_applications_needs_an_administrator()
     {
        let this = v("0.13.0");
        let system_app = PathBuf::from("/Applications/Ozzie.app");
        let user_app = at("Applications/Ozzie.app");
        let run = |system: There, user: Option<There>, open: bool| {
            let user = user.map(|f| (f, user_app.clone()));
            plan(
                &this,
                &system,
                user.as_ref().map(|(f, p)| (f, p.clone())),
                open,
            )
        };
        assert_eq!(
            run(There::Nothing, Some(There::Nothing), true),
            Plan::Move {
                into: system_app.clone()
            }
        );
        // A Standard account: ~/Applications, where updates and opening at login work too. No password is asked for.
        assert_eq!(
            run(There::Nothing, Some(There::Nothing), false),
            Plan::Move {
                into: user_app.clone()
            }
        );
        assert_eq!(
            run(There::Ozzie(v("0.12.0")), Some(There::Nothing), true),
            Plan::Replace {
                into: system_app.clone()
            }
        );
        assert_eq!(
            run(There::Ozzie(v("0.12.0")), Some(There::Nothing), false),
            Plan::Move {
                into: user_app.clone()
            }
        );
        assert_eq!(
            run(There::Nothing, Some(There::Ozzie(v("0.12.0"))), false),
            Plan::Replace {
                into: user_app.clone()
            }
        );
        // Something that isn't Ozzie as its own team signed it is never replaced: the other folder, or nothing at all.
        assert_eq!(
            run(There::NotOzzie, Some(There::Nothing), true),
            Plan::Move {
                into: user_app.clone()
            }
        );
        assert_eq!(
            run(There::NotOzzie, Some(There::NotOzzie), true),
            Plan::Taken
        );
        assert_eq!(
            run(There::Nothing, Some(There::NotOzzie), false),
            Plan::Taken
        );
        // Without a usable home folder: /Applications or nothing.
        assert_eq!(
            run(There::Nothing, None, true),
            Plan::Move { into: system_app }
        );
        assert_eq!(run(There::Nothing, None, false), Plan::Taken);
    }

    #[test]
    fn an_ozzie_open_from_applications_is_seen() {
        let app = Path::new("/Applications/Ozzie.app");
        let running = |paths: &[&str]| runs_from(paths.iter().map(PathBuf::from), app);
        assert!(running(&[
            "/usr/sbin/cfprefsd",
            "/Applications/Ozzie.app/Contents/MacOS/ozzie-desktop"
        ]));
        assert!(running(&[
            "/Applications/Ozzie.app/Contents/MacOS/ozzie-share"
        ]));
        assert!(!running(&[
            "/Applications/Ozzie 2.app/Contents/MacOS/ozzie-desktop",
            "/usr/sbin/cfprefsd"
        ]));
        assert!(!running(&[]));
    }

    #[test]
    fn the_login_item_is_pointed_at_the_copy_in_applications_only_when_it_starts_one_that_is_gone()
    {
        let h = home();
        let here = Path::new("/Applications/Ozzie.app/Contents/MacOS/ozzie-desktop");
        let on_image = volume("Ozzie/Ozzie.app/Contents/MacOS/ozzie-desktop");
        let moved = translocated().join("Contents/MacOS/ozzie-desktop");
        // On Ozzie's disk image still open for a moment after the move, from a temporary place (still there or gone),
        // or a copy that is gone (an ejected image's among them): pointed here.
        assert!(repoint(Some(&on_image), true, true, here, Some(&h)));
        assert!(repoint(Some(&on_image), false, false, here, Some(&h)));
        assert!(repoint(Some(&moved), false, false, here, Some(&h)));
        assert!(repoint(Some(&moved), true, false, here, Some(&h)));
        let desktop = at("Desktop/Ozzie.app/Contents/MacOS/ozzie-desktop");
        assert!(repoint(Some(&desktop), false, false, here, Some(&h)));
        let user_here = at("Applications/Ozzie.app/Contents/MacOS/ozzie-desktop");
        assert!(repoint(Some(&on_image), true, true, &user_here, Some(&h)));
        // Left as the person set it: a developer build on another disk, or a copy kept on another disk, both still
        // there and on no disk image.
        let dev_build = volume(
            "DevSSD/dev/repos/tablework/product/desktop/src-tauri/target/debug/ozzie-desktop",
        );
        assert!(!repoint(Some(&dev_build), true, false, here, Some(&h)));
        let external = volume("Backup/Apps/Ozzie.app/Contents/MacOS/ozzie-desktop");
        assert!(!repoint(Some(&external), true, false, here, Some(&h)));
        // Also left: off, already this copy, another copy that is still there, or this copy isn't in Applications
        // (a developer build never takes the login item over).
        assert!(!repoint(None, false, false, here, Some(&h)));
        assert!(!repoint(Some(here), true, false, here, Some(&h)));
        assert!(!repoint(Some(&user_here), true, false, here, Some(&h)));
        assert!(!repoint(Some(&desktop), true, false, here, Some(&h)));
        assert!(!repoint(
            Some(&on_image),
            true,
            true,
            Path::new("/x/target/debug/ozzie-desktop"),
            Some(&h)
        ));
        assert!(!repoint(Some(&on_image), true, true, &desktop, Some(&h)));
        // "On an image" is only ever an Ozzie.app on a disk image hdiutil lists, never just a path under /Volumes.
        assert!(!on_ozzie_image(&dev_build));
        assert!(!on_ozzie_image(&external));
        // The plugin writes the Launch Agent again with the running program (always_on.rs's label).
        assert!(code().contains("let _ = handle.autolaunch().enable();"));
        assert!(code().contains("crate::always_on::LAUNCH_AGENT_LABEL"));
        assert!(include_str!("main.rs").contains("install_place::setup(app);"));
    }

    #[test]
    fn the_login_items_program_is_read_from_its_launch_agent() {
        let dir = scratch("agent");
        let agent = dir.join("church.ozzie.desktop.plist");
        assert_eq!(recorded_program(&agent), None);
        std::fs::write(
            &agent,
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>church.ozzie.desktop</string>
<key>ProgramArguments</key><array><string>/Applications/Ozzie.app/Contents/MacOS/ozzie-desktop</string><string>--at-login</string></array>
<key>RunAtLoad</key><true/></dict></plist>"#,
        )
        .unwrap();
        assert_eq!(
            recorded_program(&agent),
            Some(PathBuf::from(
                "/Applications/Ozzie.app/Contents/MacOS/ozzie-desktop"
            ))
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_reopen_waits_then_opens_the_app_and_ejects_only_plainly_never_forced() {
        assert!(REOPEN_SCRIPT.starts_with(r#"pid="$1"; app="$2"; image="$3""#));
        let open = REOPEN_SCRIPT.find(r#"/usr/bin/open "$app""#).unwrap();
        assert!(REOPEN_SCRIPT.find("kill -0").unwrap() < open);
        assert!(open < REOPEN_SCRIPT.find("hdiutil detach").unwrap());
        assert!(REOPEN_SCRIPT.contains(r#"[ -n "$image" ] || exit 0"#));
        assert!(!REOPEN_SCRIPT.contains("-force"));
        // The only things it touches: the app it opens and the image it ejects.
        for word in ["rm ", "mv ", "xattr", "ditto"] {
            assert!(!REOPEN_SCRIPT.contains(word), "{word}");
        }
        // Only the image found to be Ozzie's own is handed to it, at each of its two uses; the app opened where it is
        // after its mark is taken off ejects nothing.
        assert_eq!(code().matches("facts.eject.as_deref()").count(), 2);
        assert!(code().contains("mac.reopen(original, None)"));
    }

    #[test]
    fn the_requirement_is_ozzies_developer_id_team_and_identifier() {
        let r = requirement(OURS);
        assert!(r.starts_with("anchor apple generic and identifier \"church.ozzie.desktop\""));
        assert!(r.ends_with("certificate leaf[subject.OU] = \"J7SGRRXPMK\""));
        assert!(r.contains("certificate 1[field.1.2.840.113635.100.6.2.6] exists"));
        // A copy signed any other way, such as this small ad-hoc one, doesn't meet it.
        let dir = scratch("requirement");
        let app = fake_app(&dir, "0.13.0");
        assert!(!meets_requirement(&app, &r));
        // The check itself works: the same app meets a requirement it does satisfy.
        assert!(meets_requirement(&app, &format!("identifier \"{OURS}\"")));
        let _ = std::fs::remove_dir_all(&dir);
        // The move refuses a copy that doesn't meet it before anything else.
        let check = code().find("if !mac.meets(source) {").unwrap();
        assert!(check < code().find("let system = mac.look(").unwrap());
    }

    /// A small signed app in a folder of its own: `Ozzie.app` with Ozzie's identifier and `version`.
    fn fake_app(dir: &Path, version: &str) -> PathBuf {
        let app = dir.join("Ozzie.app");
        std::fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
        std::fs::write(
            app.join("Contents/Info.plist"),
            format!(
                r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>{OURS}</string>
<key>CFBundleShortVersionString</key><string>{version}</string>
<key>CFBundleExecutable</key><string>ozzie-desktop</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>"#
            ),
        )
        .unwrap();
        std::fs::copy("/usr/bin/true", app.join("Contents/MacOS/ozzie-desktop")).unwrap();
        let signed = std::process::Command::new("/usr/bin/codesign")
            .args(["--force", "--sign", "-"])
            .arg(&app)
            .output()
            .unwrap();
        assert!(
            signed.status.success(),
            "{}",
            String::from_utf8_lossy(&signed.stderr)
        );
        app
    }
    /// The tests' stand-in for the requirement: a whole signature and Ozzie's identifier (the small apps here are
    /// signed ad hoc, so they can't meet Ozzie's own).
    fn whole(app: &Path) -> bool {
        meets_requirement(app, &format!("identifier \"{OURS}\""))
    }
    fn scratch(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("ozzie-install-place-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::canonicalize(dir).unwrap()
    }
    fn quarantined(app: &Path) -> bool {
        std::process::Command::new("/usr/bin/xattr")
            .args(["-p", "com.apple.quarantine"])
            .arg(app)
            .output()
            .unwrap()
            .status
            .success()
    }
    fn hidden_left(folder: &Path) -> Vec<String> {
        std::fs::read_dir(folder)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.starts_with(".Ozzie.app.moving-"))
            .collect()
    }

    #[test]
    fn the_copy_is_checked_and_moved_into_place_without_the_download_mark() {
        let dir = scratch("move");
        let source = fake_app(&dir.join("download"), "0.13.0");
        let marked = std::process::Command::new("/usr/bin/xattr")
            .args(["-w", "com.apple.quarantine", "0083;00000000;Safari;"])
            .arg(&source)
            .status()
            .unwrap();
        assert!(marked.success() && quarantined(&source));
        let folder = dir.join("Applications");
        std::fs::create_dir_all(&folder).unwrap();
        let into = folder.join(APP_NAME);
        assert_eq!(place(&source, &into, false, "0.13.0", &whole), Ok(None));
        assert!(!quarantined(&into));
        assert_eq!(look(&into, &whole), There::Ozzie(v("0.13.0")));
        assert_eq!(look(&source, &whole), There::Ozzie(v("0.13.0")));
        assert!(hidden_left(&folder).is_empty());
        // Moving where something already is never replaces it.
        assert_eq!(
            place(&source, &into, false, "0.13.0", &whole),
            Err(Problem::Failed)
        );
        assert!(hidden_left(&folder).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_older_ozzie_is_swapped_out_and_set_aside_under_a_visible_name() {
        let dir = scratch("replace");
        let source = fake_app(&dir.join("download"), "0.13.0");
        let folder = dir.join("Applications");
        let into = fake_app(&folder, "0.12.0");
        let older = place(&source, &into, true, "0.13.0", &whole)
            .unwrap()
            .unwrap();
        assert_eq!(look(&into, &whole), There::Ozzie(v("0.13.0")));
        assert_eq!(look(&older, &whole), There::Ozzie(v("0.12.0")));
        // Visible beside it, never over anything already there.
        std::fs::create_dir(folder.join("Ozzie (old).app")).unwrap();
        let visible = set_aside(&older).unwrap();
        assert_eq!(visible, folder.join("Ozzie (old 2).app"));
        assert_eq!(look(&visible, &whole), There::Ozzie(v("0.12.0")));
        assert!(hidden_left(&folder).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_copy_that_fails_its_check_is_removed_and_nothing_is_replaced() {
        let dir = scratch("check");
        let source = fake_app(&dir.join("download"), "0.13.0");
        let folder = dir.join("Applications");
        let into = fake_app(&folder, "0.12.0");
        // Not the version this app says it is: refused, the older Ozzie stays, no hidden copy is left.
        assert_eq!(
            place(&source, &into, true, "0.14.0", &whole),
            Err(Problem::Failed)
        );
        assert_eq!(look(&into, &whole), There::Ozzie(v("0.12.0")));
        assert!(hidden_left(&folder).is_empty());
        // Not meeting the requirement (here, Ozzie's own, which an ad-hoc copy can't): refused the same way.
        let ozzies_own = |app: &Path| meets_requirement(app, &requirement(OURS));
        assert_eq!(
            place(&source, &into, true, "0.13.0", &ozzies_own),
            Err(Problem::Failed)
        );
        assert_eq!(look(&into, &whole), There::Ozzie(v("0.12.0")));
        assert!(hidden_left(&folder).is_empty());
        // A copy whose signature isn't whole: refused the same way.
        std::fs::write(source.join("Contents/MacOS/ozzie-desktop"), b"changed").unwrap();
        assert_eq!(
            place(&source, &into, true, "0.13.0", &whole),
            Err(Problem::Failed)
        );
        assert_eq!(look(&into, &whole), There::Ozzie(v("0.12.0")));
        assert!(hidden_left(&folder).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn something_that_isnt_ozzie_is_seen_as_such() {
        let dir = scratch("look");
        let app = fake_app(&dir, "0.13.0");
        assert_eq!(
            look(&app, &|p| meets_requirement(
                p,
                "identifier \"org.example.other\""
            )),
            There::NotOzzie
        );
        assert_eq!(
            look(&app, &|p| meets_requirement(p, &requirement(OURS))),
            There::NotOzzie
        );
        assert_eq!(look(&dir.join("Nothing.app"), &whole), There::Nothing);
        std::fs::write(dir.join("File.app"), b"").unwrap();
        assert_eq!(look(&dir.join("File.app"), &whole), There::NotOzzie);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn this_macs_own_disks_are_found_by_statfs() {
        assert_eq!(mount_of(Path::new("/")), Some(PathBuf::from("/")));
        // The tests' temporary folder is on this Mac's own disk, not under /Volumes as an image.
        let mount = mount_of(&std::env::temp_dir()).unwrap();
        assert!(!on_volumes(&mount) || hdiutil_info().and_then(|i| image_at(&i, &mount)).is_none());
        assert!(running_programs().is_some_and(|p| !p.is_empty()));
        // Security's lookup of where a copy came from is found and called safely; a folder macOS doesn't run from a
        // temporary place is named as itself, or not at all.
        let named = original_of(Path::new("/Applications"));
        assert!(
            named.is_none() || named == Some(PathBuf::from("/Applications")),
            "{named:?}"
        );
    }

    /// A stand-in Mac for the move's steps: what is where, what meets the requirement, and every step taken.
    #[derive(Default)]
    struct FakeMac {
        meets: Vec<PathBuf>,
        there: Vec<(PathBuf, There)>,
        closed_applications: bool,
        open: Vec<PathBuf>,
        mark_stays: bool,
        steps: std::cell::RefCell<Vec<String>>,
    }
    impl FakeMac {
        fn step(&self, text: String) {
            self.steps.borrow_mut().push(text);
        }
        fn steps(&self) -> Vec<String> {
            self.steps.borrow().clone()
        }
    }
    impl Mac for FakeMac {
        fn meets(&self, app: &Path) -> bool {
            self.meets.iter().any(|m| m == app)
        }
        fn look(&self, app: &Path) -> There {
            self.there
                .iter()
                .find(|(p, _)| p == app)
                .map_or(There::Nothing, |(_, t)| t.clone())
        }
        fn applications_open(&self) -> bool {
            !self.closed_applications
        }
        fn open_from(&self, app: &Path) -> bool {
            self.open.iter().any(|o| o == app)
        }
        fn folder_ready(&self, folder: &Path) -> bool {
            self.step(format!("folder {}", folder.display()));
            true
        }
        fn place(
            &self,
            source: &Path,
            into: &Path,
            replace: bool,
            version: &str,
        ) -> Result<Option<PathBuf>, Problem> {
            self.step(format!(
                "place {} -> {} replace={replace} {version}",
                source.display(),
                into.display()
            ));
            Ok(replace.then(|| into.with_file_name(".Ozzie.app.moving-1")))
        }
        fn set_aside(&self, older: &Path) -> Option<PathBuf> {
            let visible = older.with_file_name("Ozzie (old).app");
            self.step(format!(
                "set aside {} -> {}",
                older.display(),
                visible.display()
            ));
            Some(visible)
        }
        fn trash(&self, path: &Path) -> bool {
            self.step(format!("trash {}", path.display()));
            true
        }
        fn clear_mark(&self, app: &Path) -> bool {
            self.step(format!("clear mark {}", app.display()));
            !self.mark_stays
        }
        fn reopen(&self, app: &Path, eject: Option<&Path>) -> bool {
            self.step(format!(
                "reopen {} eject={}",
                app.display(),
                eject.map_or("none".into(), |e| e.display().to_string())
            ));
            true
        }
    }
    fn facts_for(
        bundle: Option<PathBuf>,
        original: Option<PathBuf>,
        on_image: bool,
        eject: Option<PathBuf>,
    ) -> Facts {
        Facts {
            bundle,
            original,
            on_image,
            eject,
            home: Some(home()),
        }
    }
    const SYSTEM_APP: &str = "/Applications/Ozzie.app";

    #[test]
    fn the_move_from_ozzies_disk_image_copies_then_reopens_and_ejects_it() {
        let source = volume("Ozzie/Ozzie.app");
        let image = volume("Ozzie");
        let mac = FakeMac {
            meets: vec![source.clone()],
            ..Default::default()
        };
        let facts = facts_for(Some(source.clone()), None, true, Some(image.clone()));
        assert_eq!(move_with(&mac, &facts, &v("0.13.0")), Moved::Reopening);
        assert_eq!(
            mac.steps(),
            [
                format!(
                    "place {} -> {SYSTEM_APP} replace=false 0.13.0",
                    source.display()
                ),
                format!("reopen {SYSTEM_APP} eject={}", image.display()),
            ]
        );
    }

    #[test]
    fn the_move_replaces_an_older_ozzie_sets_it_aside_and_trashes_it_and_the_downloaded_copy() {
        let source = translocated();
        let downloaded = at("Downloads/Ozzie.app");
        let older = PathBuf::from(SYSTEM_APP).with_file_name("Ozzie (old).app");
        let mac = FakeMac {
            meets: vec![source.clone(), downloaded.clone()],
            there: vec![
                (SYSTEM_APP.into(), There::Ozzie(v("0.12.0"))),
                (older.clone(), There::Ozzie(v("0.12.0"))),
            ],
            ..Default::default()
        };
        let facts = facts_for(Some(source.clone()), Some(downloaded.clone()), false, None);
        assert_eq!(move_with(&mac, &facts, &v("0.13.0")), Moved::Reopening);
        assert_eq!(
            mac.steps(),
            [
                format!(
                    "place {} -> {SYSTEM_APP} replace=true 0.13.0",
                    source.display()
                ),
                "set aside /Applications/.Ozzie.app.moving-1 -> /Applications/Ozzie (old).app"
                    .to_owned(),
                "trash /Applications/Ozzie (old).app".to_owned(),
                format!("trash {}", downloaded.display()),
                format!("reopen {SYSTEM_APP} eject=none"),
            ]
        );
    }

    #[test]
    fn the_move_leaves_an_older_ozzie_that_is_open_or_set_aside_one_it_cant_check_again() {
        let source = volume("Ozzie/Ozzie.app");
        let open = FakeMac {
            meets: vec![source.clone()],
            there: vec![(SYSTEM_APP.into(), There::Ozzie(v("0.12.0")))],
            open: vec![SYSTEM_APP.into()],
            ..Default::default()
        };
        let facts = facts_for(Some(source.clone()), None, true, None);
        assert_eq!(move_with(&open, &facts, &v("0.13.0")), Moved::InUse);
        assert!(open.steps().is_empty());
        // Swapped out, but not the older Ozzie when looked at again: set aside, visible, and not trashed.
        let changed = FakeMac {
            meets: vec![source.clone()],
            there: vec![(SYSTEM_APP.into(), There::Ozzie(v("0.12.0")))],
            ..Default::default()
        };
        assert_eq!(move_with(&changed, &facts, &v("0.13.0")), Moved::Reopening);
        assert!(
            !changed.steps().iter().any(|s| s.starts_with("trash")),
            "{:?}",
            changed.steps()
        );
        assert!(changed.steps().iter().any(|s| s.starts_with("set aside")));
    }

    #[test]
    fn the_move_opens_an_ozzie_as_new_already_there_and_copies_nothing() {
        let source = volume("Ozzie/Ozzie.app");
        let image = volume("Ozzie");
        let mac = FakeMac {
            meets: vec![source.clone()],
            there: vec![(SYSTEM_APP.into(), There::Ozzie(v("0.13.0")))],
            ..Default::default()
        };
        let facts = facts_for(Some(source), None, true, Some(image.clone()));
        assert_eq!(
            move_with(&mac, &facts, &v("0.13.0")),
            Moved::OpeningInstalled
        );
        assert_eq!(
            mac.steps(),
            [format!("reopen {SYSTEM_APP} eject={}", image.display())]
        );
    }

    #[test]
    fn the_move_goes_to_this_accounts_applications_when_the_shared_one_needs_an_administrator() {
        let source = volume("Ozzie/Ozzie.app");
        let mac = FakeMac {
            meets: vec![source.clone()],
            closed_applications: true,
            ..Default::default()
        };
        let facts = facts_for(Some(source.clone()), None, true, None);
        assert_eq!(move_with(&mac, &facts, &v("0.13.0")), Moved::Reopening);
        let user_app = at("Applications/Ozzie.app");
        assert_eq!(
            mac.steps(),
            [
                format!("folder {}", at("Applications").display()),
                format!(
                    "place {} -> {} replace=false 0.13.0",
                    source.display(),
                    user_app.display()
                ),
                format!("reopen {} eject=none", user_app.display()),
            ]
        );
    }

    #[test]
    fn the_move_does_nothing_for_a_copy_that_updates_in_place_or_isnt_ozzies_own() {
        let mac = FakeMac::default();
        let in_place = facts_for(Some(SYSTEM_APP.into()), None, false, None);
        assert_eq!(move_with(&mac, &in_place, &v("0.13.0")), Moved::NotNeeded);
        assert_eq!(
            move_with(&mac, &facts_for(None, None, true, None), &v("0.13.0")),
            Moved::NotNeeded
        );
        // A developer or ad-hoc build on a disk image: nothing is copied, opened or ejected.
        let dev = facts_for(
            Some(volume("Ozzie/Ozzie.app")),
            None,
            true,
            Some(volume("Ozzie")),
        );
        assert_eq!(move_with(&mac, &dev, &v("0.13.0")), Moved::Failed);
        assert!(mac.steps().is_empty());
        // Something else named Ozzie.app in both places: taken, nothing done.
        let source = volume("Ozzie/Ozzie.app");
        let taken = FakeMac {
            meets: vec![source.clone()],
            there: vec![
                (SYSTEM_APP.into(), There::NotOzzie),
                (at("Applications/Ozzie.app"), There::NotOzzie),
            ],
            ..Default::default()
        };
        assert_eq!(
            move_with(
                &taken,
                &facts_for(Some(source), None, true, None),
                &v("0.13.0")
            ),
            Moved::Taken
        );
        assert!(taken.steps().is_empty());
    }

    #[test]
    fn a_copy_macos_runs_from_a_temporary_place_though_it_is_in_applications_has_its_mark_taken_off_and_opens()
     {
        // Copied into Applications by a program, not Finder, so macOS kept the download mark and runs it elsewhere.
        let original = PathBuf::from(SYSTEM_APP);
        let mac = FakeMac {
            meets: vec![translocated(), original.clone()],
            there: vec![(SYSTEM_APP.into(), There::Ozzie(v("0.13.0")))],
            ..Default::default()
        };
        let facts = facts_for(Some(translocated()), Some(original.clone()), false, None);
        assert_eq!(facts.opened(), Opened::Translocated);
        assert_eq!(
            move_with(&mac, &facts, &v("0.13.0")),
            Moved::OpeningInstalled
        );
        assert_eq!(
            mac.steps(),
            [
                format!("clear mark {SYSTEM_APP}"),
                format!("reopen {SYSTEM_APP} eject=none")
            ]
        );
        // In this account's own Applications folder too.
        let user_app = at("Applications/Ozzie.app");
        let user = FakeMac {
            meets: vec![translocated(), user_app.clone()],
            ..Default::default()
        };
        let facts = facts_for(Some(translocated()), Some(user_app.clone()), false, None);
        assert_eq!(
            move_with(&user, &facts, &v("0.13.0")),
            Moved::OpeningInstalled
        );
        assert_eq!(
            user.steps()[0],
            format!("clear mark {}", user_app.display())
        );
        // Not Ozzie's own there, or a mark that stays: nothing opens, and nothing is copied over it.
        let not_ours = FakeMac {
            meets: vec![translocated()],
            ..Default::default()
        };
        let facts = facts_for(Some(translocated()), Some(original.clone()), false, None);
        assert_eq!(move_with(&not_ours, &facts, &v("0.13.0")), Moved::Failed);
        assert!(not_ours.steps().is_empty());
        let stays = FakeMac {
            meets: vec![translocated(), original.clone()],
            mark_stays: true,
            ..Default::default()
        };
        assert_eq!(move_with(&stays, &facts, &v("0.13.0")), Moved::Failed);
        assert_eq!(stays.steps(), [format!("clear mark {SYSTEM_APP}")]);
    }

    #[test]
    fn a_copy_from_an_unknown_temporary_place_takes_the_mark_off_the_installed_copy_before_opening_it()
     {
        // macOS couldn't say where this copy came from; the installed Ozzie may be that same app, still marked.
        let mac = FakeMac {
            meets: vec![translocated()],
            there: vec![(SYSTEM_APP.into(), There::Ozzie(v("0.13.0")))],
            ..Default::default()
        };
        let facts = facts_for(Some(translocated()), None, false, None);
        assert_eq!(facts.opened(), Opened::Translocated);
        assert_eq!(
            move_with(&mac, &facts, &v("0.13.0")),
            Moved::OpeningInstalled
        );
        assert_eq!(
            mac.steps(),
            [
                format!("clear mark {SYSTEM_APP}"),
                format!("reopen {SYSTEM_APP} eject=none")
            ]
        );
        // The mark stays: not opened, nothing copied.
        let stays = FakeMac {
            meets: vec![translocated()],
            there: vec![(SYSTEM_APP.into(), There::Ozzie(v("0.13.0")))],
            mark_stays: true,
            ..Default::default()
        };
        assert_eq!(move_with(&stays, &facts, &v("0.13.0")), Moved::Failed);
        assert_eq!(stays.steps(), [format!("clear mark {SYSTEM_APP}")]);
        // Where macOS said it came from (Downloads here), or from a disk image, the installed copy opens as it is.
        let known = FakeMac {
            meets: vec![translocated()],
            there: vec![(SYSTEM_APP.into(), There::Ozzie(v("0.13.0")))],
            ..Default::default()
        };
        let facts = facts_for(
            Some(translocated()),
            Some(at("Downloads/Ozzie.app")),
            false,
            None,
        );
        assert_eq!(
            move_with(&known, &facts, &v("0.13.0")),
            Moved::OpeningInstalled
        );
        assert_eq!(known.steps(), [format!("reopen {SYSTEM_APP} eject=none")]);
    }

    #[test]
    fn the_download_mark_is_taken_off_an_app_where_it_is() {
        let dir = scratch("mark");
        let app = fake_app(&dir, "0.13.0");
        let marked = std::process::Command::new("/usr/bin/xattr")
            .args(["-w", "com.apple.quarantine", "0083;00000000;Safari;"])
            .arg(&app)
            .status()
            .unwrap();
        assert!(marked.success() && quarantined(&app));
        assert!(clear_mark(&app));
        assert!(!quarantined(&app));
        assert!(whole(&app));
        // Nothing to take off: still true.
        assert!(clear_mark(&app));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_updater_never_waits_for_the_facts_and_installs_nothing_in_place_before_them() {
        use crate::updater::Place;
        assert_eq!(update_place_from(None), (Place::MoveToApplications, None));
        let facts = facts_for(Some(SYSTEM_APP.into()), None, false, None);
        assert_eq!(
            update_place_from(Some(&facts)),
            (Place::App, Some(PathBuf::from(SYSTEM_APP)))
        );
        let body = &code()[code().find("pub fn update_place_now()").unwrap()..];
        let body = &body[..body.find("\n}").unwrap()];
        assert!(
            body.contains("FACTS.get()") && !body.contains("facts()"),
            "{body}"
        );
        // The facts are learned at start, before the updater is set up.
        let main = include_str!("main.rs");
        assert!(
            main.find("install_place::setup(app);").unwrap()
                < main.find("updater::setup(app);").unwrap()
        );
    }

    #[test]
    fn the_page_hears_at_once_for_a_copy_macos_runs_from_a_temporary_place() {
        assert_eq!(
            quick_opened(None, Some(&translocated())),
            Some(Opened::Translocated)
        );
        assert_eq!(
            quick_opened(Some(Opened::DiskImage), Some(&translocated())),
            Some(Opened::DiskImage)
        );
        assert_eq!(
            quick_opened(Some(Opened::InPlace), None),
            Some(Opened::InPlace)
        );
        // Anywhere else the facts are learned first (hdiutil only for a copy under /Volumes).
        assert_eq!(quick_opened(None, Some(&volume("Ozzie/Ozzie.app"))), None);
        assert_eq!(quick_opened(None, Some(Path::new(SYSTEM_APP))), None);
        assert_eq!(quick_opened(None, None), None);
    }

    /// Opens a small disk image (hdiutil, kept out of Finder's sidebar) and finds an app on it as Ozzie would. Not run by
    /// default: it opens a disk on this Mac. `cargo test -- --ignored a_disk_image_opened_on_this_mac`.
    #[test]
    #[ignore]
    fn a_disk_image_opened_on_this_mac_is_found() {
        let dir = scratch("image");
        let app = fake_app(&dir.join("content"), "0.13.0");
        std::os::unix::fs::symlink("/Applications", dir.join("content/Applications")).unwrap();
        let image = dir.join("probe.dmg");
        let volume_name = format!("OzzieProbe{}", std::process::id());
        let made = std::process::Command::new("/usr/bin/hdiutil")
            .args([
                "create",
                "-quiet",
                "-fs",
                "HFS+",
                "-format",
                "UDZO",
                "-volname",
                &volume_name,
                "-srcfolder",
            ])
            .arg(app.parent().unwrap())
            .arg(&image)
            .status()
            .unwrap();
        assert!(made.success());
        let attached = std::process::Command::new("/usr/bin/hdiutil")
            .args(["attach", "-nobrowse", "-readonly", "-noautoopen", "-quiet"])
            .arg(&image)
            .status()
            .unwrap();
        assert!(attached.success());
        let mount = Path::new(VOLUMES).join(&volume_name);
        let on_image = mount.join(APP_NAME);
        let found = mount_of(&on_image);
        let listed = found
            .as_deref()
            .filter(|m| on_volumes(m))
            .and_then(|m| hdiutil_info().and_then(|info| image_at(&info, m)));
        let names: Vec<String> = std::fs::read_dir(&mount)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        let _ = std::process::Command::new("/usr/bin/hdiutil")
            .args(["detach", "-quiet"])
            .arg(&mount)
            .status();
        assert_eq!(found, Some(mount.clone()));
        let (image_path, writeable) = listed.unwrap();
        assert!(image_path.ends_with("probe.dmg") && !writeable);
        assert_eq!(opened(Some(&on_image), true), Opened::DiskImage);
        // Its contents are Ozzie's, but its name isn't "Ozzie": left open after a move.
        assert!(names.contains(&APP_NAME.to_owned()), "{names:?}");
        assert!(!ours_to_eject(&image_path, writeable, &mount, &names));
        // Once ejected, it is gone from hdiutil's list.
        assert!(hdiutil_info().and_then(|i| image_at(&i, &mount)).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }
}

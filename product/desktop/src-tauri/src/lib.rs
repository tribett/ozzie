// Ozzie on iPhone and Android (spike, issue 76; docs/planning/mobile-spike.md): Tauri's phone projects load the app as
// a library, so on a phone this library is the whole of main.rs, included as written so its `crate::` paths and `mod`
// files are the same. On the Mac it is empty, and Ozzie stays the program main.rs alone.
#[cfg(mobile)]
include!("main.rs");

/// Where the phone projects start Ozzie: main.rs's own `main`.
#[cfg(mobile)]
#[tauri::mobile_entry_point]
pub fn run() {
    main()
}

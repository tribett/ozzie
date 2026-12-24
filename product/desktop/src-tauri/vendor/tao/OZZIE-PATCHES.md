# tao 0.37.2, patched for Ozzie (issue 188)

This is tao 0.37.2 exactly as published on crates.io (Apache-2.0 OR MIT, see LICENSE), with three changes to its iPhone
code, each marked `Ozzie patch (issue 188)`. `product/desktop/src-tauri/Cargo.toml` uses it through
`[patch.crates-io]`. Nothing outside `src/platform_impl/ios/` changes, so the Mac app is built exactly as before.

1. **Start at launch on the scene lifecycle** (`app_state.rs`, `did_finish_launching`). Upstream waits for the first
   scene before it starts the app. Ozzie must register its background task launch handlers before launching ends, and a
   launch for a background check may connect no scene at all, so it starts at launch, as without scenes.
2. **Announce a first scene that has no window** (`app_state.rs`, `connect_scene`). Upstream sends `SceneRequested` only
   for scenes after the first. Ozzie makes no window at start and makes it on this event, inside the scene: on iOS 26 a
   window made before its scene and attached later draws the share sheet and other system sheets wrongly (issue 188,
   shown on rented iPhones). The event is sent only for a scene of the
   app's own screen (`is_own_screen`: `UIWindowSceneSessionRoleApplication`), never an external display's, and windows
   still without a scene are adopted again after it (upstream's adoption loop, made `adopt_scene_less_windows`). The
   scenes a new window is put in (`unitialized_scene`, `first_window_scene`) are of the app's own screen too.
3. **Links that launch the app** (`app_state.rs`, `connect_scene`; `scene.rs`), from tao 0.38.0. On the scene
   lifecycle a link that launches the app arrives in the scene's connection options, which 0.37.2 drops; phone sign-in
   returns through such a link. `scene.rs` takes 0.38.0's `urls_from_contexts` and `universal_link_url` as they are.

To check it against upstream: `diff -r` with the tao-0.37.2 crate source shows only `src/platform_impl/ios/app_state.rs`,
`src/platform_impl/ios/scene.rs` and this file.

Left as upstream has it: an exit request on iOS leaves tao's event loop without its handler (the
`ControlFlow::ExitWithCode` arm of `events_cleared_transition`), so the next wake panics. On an iPhone Ozzie holds the
one exit request it can meet there, the one with no code that Tauri sends when its last window is gone (`src/main.rs`).
An exit with a code (`app.exit`) would still end this way; nothing on the phone asks for one (the quit question is the
Mac's).

Also left as upstream has it: tao answers the scene request for every session role, so an external display (AirPlay, a
cable) may get a scene of Ozzie's that stays empty, instead of mirroring the phone. Not checked on a device.

Also left as upstream has it: when iOS takes a scene away, Tauri drops its window and tao's `Inner::drop` (`window.rs`) asks
iOS to destroy that scene's session, as for a window the app closed. The next time the person opens Ozzie it gets a new
session and window; only the saved app-switcher picture of the old one may go.

Remove it, and the `[patch.crates-io]` entry, once a stable Tauri 2 uses a tao that has all three.

// No commands: the page can't call this plugin, so no permission exists that a capability could grant. Ozzie's own
// commands (src/phone_cards.rs) call it from Rust.
const COMMANDS: &[&str] = &[];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        // The Swift package (slice 5), built for an iPhone and linked into the app; nothing on Android or the Mac.
        .ios_path("ios")
        .build();
}

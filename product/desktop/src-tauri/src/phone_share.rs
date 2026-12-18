//! "Looks good — I'll send it" on a phone (owner decision 2026-12-09, phone-native design 4; the page's
//! src/phone-share.ts): the note's words go to the phone's own share sheet, where the person chooses the app and sends
//! it themselves. Ozzie never sends: this asks Ozzie's phone plugin (plugins/cards) to show Android's chooser
//! (`Intent.ACTION_SEND` inside `Intent.createChooser`, which needs no permission) or the iPhone's share sheet
//! (`UIActivityViewController`), and answers once it is shown. Nothing is kept, written or logged here, and nothing of
//! the note reaches a model: it is the note as the page shows it, names restored on the phone, handed to the person.
//! On the Mac the command answers `unavailable` and touches nothing: the Mac keeps Copy draft and Open in Mail or
//! Messages (draft_apps.rs).

/// The longest note handed over, in characters (the page's `MAX_NOTE_CHARS`): far past any note Ozzie drafts.
#[cfg_attr(desktop, allow(dead_code))]
pub const MAX_NOTE_CHARS: usize = 8_000;

/// Why a note wasn't handed over: closed codes only, never the note's words.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ShareError {
    /// No share sheet here: the Mac, or a phone whose plugin didn't start or has no screen to show it on.
    Unavailable,
    /// A phone only: blank, or longer than `MAX_NOTE_CHARS`.
    #[cfg_attr(desktop, allow(dead_code))]
    InvalidInput,
    /// A phone only: the share sheet couldn't be shown.
    #[cfg_attr(desktop, allow(dead_code))]
    Failed,
}

/// Whether `text` is a note to hand over: not blank, and not longer than any note Ozzie drafts.
#[cfg_attr(desktop, allow(dead_code))]
pub fn fits(text: &str) -> bool {
    !text.trim().is_empty() && text.chars().count() <= MAX_NOTE_CHARS
}

/// A refusal's code from the plugin, as the page is told it.
#[cfg_attr(desktop, allow(dead_code))]
fn share_error(code: Option<String>) -> ShareError {
    match code.as_deref() {
        Some("unavailable") => ShareError::Unavailable,
        Some("invalid-input") => ShareError::InvalidInput,
        _ => ShareError::Failed,
    }
}

/// The Mac never calls this (its page offers Copy draft and Open in Mail or Messages): here so one list of commands
/// serves the Mac and a phone (main.rs), it answers `unavailable` and touches nothing.
#[cfg(desktop)]
#[tauri::command]
pub fn share_note(text: String) -> Result<(), ShareError> {
    drop(text);
    Err(ShareError::Unavailable)
}

/// The note to the phone's share sheet, through Ozzie's plugin (`shareNote`), off the main thread, which the plugin
/// answers on.
#[cfg(mobile)]
#[tauri::command]
pub async fn share_note(app: tauri::AppHandle, text: String) -> Result<(), ShareError> {
    use tauri::Manager;
    if !fits(&text) {
        return Err(ShareError::InvalidInput);
    }
    let native = app
        .try_state::<tauri_plugin_ozzie_cards::Native<tauri::Wry>>()
        .ok_or(ShareError::Unavailable)?
        .inner()
        .clone();
    tauri::async_runtime::spawn_blocking(move || {
        native.run::<serde::de::IgnoredAny>("shareNote", serde_json::json!({ "text": text }))
    })
    .await
    .map_err(|_| ShareError::Failed)?
    .map(|_| ())
    .map_err(share_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_note_with_words_and_no_longer_than_any_ozzie_drafts_is_handed_over() {
        assert!(fits("Hi Riley, could you help on Sunday?"));
        assert!(!fits(""));
        assert!(!fits(" \n\t "));
        assert!(fits(&"a".repeat(MAX_NOTE_CHARS)));
        assert!(!fits(&"a".repeat(MAX_NOTE_CHARS + 1)));
        // Counted in characters here, never bytes. The counts differ: the page's and Android's are UTF-16 units, the
        // strictest; an iPhone's are characters as a person sees them, the loosest. So whatever the page hands over fits
        // here and on both phones.
        assert!(fits(&"é".repeat(MAX_NOTE_CHARS)));
    }

    #[test]
    fn a_refusal_is_a_closed_code() {
        assert_eq!(share_error(Some("unavailable".into())), ShareError::Unavailable);
        assert_eq!(share_error(Some("invalid-input".into())), ShareError::InvalidInput);
        assert_eq!(share_error(Some("failed".into())), ShareError::Failed);
        assert_eq!(share_error(Some("anything else".into())), ShareError::Failed);
        assert_eq!(share_error(None), ShareError::Failed);
        assert_eq!(serde_json::to_string(&ShareError::InvalidInput).unwrap(), "\"invalid-input\"");
    }

    #[cfg(desktop)]
    #[test]
    fn the_macs_answers_unavailable_and_touches_nothing() {
        assert_eq!(share_note("Hi Riley".into()), Err(ShareError::Unavailable));
        let ours = include_str!("phone_share.rs");
        let mac = &ours[ours.find("pub fn share_note(").unwrap()..];
        assert!(mac.starts_with("pub fn share_note(text: String) -> Result<(), ShareError> {\n    drop(text);\n    Err(ShareError::Unavailable)\n}"));
        // The Mac's is only on the Mac and the phone's only on a phone, so the two are never built together.
        assert!(ours[..ours.find("pub fn share_note(").unwrap()].ends_with("#[cfg(desktop)]\n#[tauri::command]\n"));
        assert!(ours[..ours.find("pub async fn share_note(").unwrap()].ends_with("#[cfg(mobile)]\n#[tauri::command]\n"));
    }
}

//! Visitor cards on a phone (issue 76; docs/planning/mobile-cards.md, slices 1 to 5): the four commands the Visitor
//! cards page calls, with the Mac's names and the Mac's answers (`CardReaderStatus`, `CardText`, `LocalToolError`,
//! `CardPickError`), so the page needs no phone branch for them. These are built only on a phone and the Mac's own
//! (local_tools.rs, card_picker.rs) only on the Mac, so the two never meet: Tauri's command macro names its helpers
//! after the function, crate-wide. main.rs takes the right four with `use`. The Mac's are otherwise unchanged.
//!
//! On Android the reading is done by Ozzie's own plugin (plugins/cards): ML Kit's on-device text recognition in an
//! isolated process, which has no permissions and so no network, and can't write a file. The photo goes in through a
//! pipe and ML Kit's pieces of text come back as the same JSON lines the Mac's reader prints, so the Mac's
//! `card_lines` puts them into lines, with ML Kit's own unclear threshold. Ending a reading ends that process.
//! "Choose card photos" opens the plugin's own window, which offers the camera (Ozzie's own camera screen, the photos
//! held in memory only) or the phone's photos (Android's photo picker, which needs no permission). The photos come
//! back here one at a time and go to the page in the Mac's reply (card_picker.rs `frame`), checked as the Mac checks a
//! chosen file. Only an implicit Android camera return prefixes the frame with 0xff for the page's veil.
//!
//! On an iPhone (slice 5) the same plugin's Swift side answers the same calls: Apple Vision reads the card in Ozzie's
//! own process with the Mac reader's checks, settings and output (an iPhone app can't start a child process; Vision
//! reads on the phone), so its pieces go through `card_lines` with the Mac's own threshold. "Choose card photos" asks
//! "Add visitor cards" and opens Apple's document camera (the pages kept in memory) or Apple's photo picker (no photo
//! permission). The iPhone's reader opens HEIC itself.
//!
//! A fifth, `copy_card_list`, is the phones' alone (the Mac's answers `unavailable`, card_picker.rs): "Copy the
//! reviewed list" puts the list on the phone's clipboard, marked sensitive on Android, so Android 13 and later show no
//! names in their copy preview, and on an iPhone kept off the person's other devices and removed after ten minutes.
//! The list goes to the plugin and nowhere else; nothing here keeps or logs it.
//!
//! Ozzie's screens are left out of the picture a phone keeps of it for its recent apps on every screen, not only while
//! cards are open (owner decision 2026-12-04): Android's MainActivity.kt and the iPhone plugin's ScreenCover.swift do
//! that by themselves, so the page says nothing about it.
//!
//! Errors are closed codes only. The plugin's refusals carry a code and nothing else reaches Rust (its messages are
//! dropped in plugins/cards), and an unknown code is `failed`, so nothing from a photo can reach the page that way.
use crate::card_picker::{CardCopyError, CardPickError, MAX_BATCH_BYTES, MAX_CARDS, card_photo, frame};
use crate::local_tools::{
    CardImageKind, CardLines, CardReaderStatus, CardText, ChoiceId, LocalToolError, MAX_IMAGE_BYTES, MAX_PIECES_BYTES,
    PRACTICE_PICTURE, UNCLEAR_AT_OR_BELOW, card_image_check, card_lines_with,
};
use std::collections::VecDeque;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};

/// A piece ML Kit reads with this confidence or less is unclear. Set from ML Kit 16.0.1 on the fictional cards in the
/// slice 0 spike (docs/planning/mobile-cards.md; recorded below in the tests): every misread line came back at 0.754
/// or less ("Alex HHarbor" 0.718, "Please oal me about the orentatio." 0.754, "tnterested in the choir." 0.732, the
/// script card's three lines 0.47 to 0.53), and every printed label at 0.785 or more. Handwriting read right came back
/// from 0.656 up, so some of it is flagged too: a person checks it against the photo. As on the Mac, a clear piece is
/// never proof the reading is right.
pub const ML_KIT_UNCLEAR_AT_OR_BELOW: f64 = 0.76;

/// The longest list "Copy the reviewed list" sends: 8 cards at the page's field limits (256 characters each for name,
/// phone and email, 2000 for the request; cards-page.tsx `LIMIT`) with their labels and prepared follow-ups come to
/// well under this, at up to 4 bytes a character.
pub const MAX_LIST_BYTES: usize = 256 * 1024;

/// A plugin's answer when it refuses: its closed code, if it gave one, and never its message.
pub type Refusal = Option<String>;

/// Android marks completed shots returned by the system closing the camera without Done.
#[derive(serde::Deserialize)]
pub struct Chosen {
    count: usize,
    #[serde(default)]
    implicit: bool,
}

/// A phone's own reader and camera: Ozzie's plugin (plugins/cards), Kotlin on Android and Swift on an iPhone. Each call
/// blocks until the plugin answers, so it is made off the main thread.
pub trait CardPlugin: Send + Sync {
    /// One photo's pieces of text, as JSON lines like the Mac's reader prints, for a card of review `generation`
    /// (`PhoneCards::asked`). The plugin refuses it if a stop for a later review has already come, so a review that
    /// closes while its card is on the way never starts the reader again.
    fn read(&self, image: &[u8], generation: u64) -> Result<String, Refusal>;
    /// End the reader and the photo choice for reviews before `generation`.
    /// A delayed stop leaves later reviews alone.
    fn stop(&self, generation: u64);
    /// "Choose card photos": the plugin's window, offering the camera or the phone's photos. Blocks until the person
    /// is done. How many photos they chose (none when they went back); the photos wait in the plugin, in memory, until
    /// `next_photo` takes them.
    fn choose_photos(&self, generation: u64) -> Result<Chosen, Refusal>;
    /// The next waiting photo, each handed over once. None if what came isn't a photo's bytes.
    fn next_photo(&self) -> Result<Option<Vec<u8>>, Refusal>;
    /// Any photo still waiting is dropped.
    fn forget_photos(&self);
    /// Whether the reader opens HEIC photos. Android's can't: it decodes in an isolated process, which can't reach
    /// the media codecs HEIC needs (on the emulator the process aborted). An iPhone's can (ImageIO, as on the Mac).
    fn reads_heic(&self) -> bool;
    /// A piece read with this confidence or less is unclear: ML Kit's own scale on Android, Vision's (the Mac's) on an
    /// iPhone.
    fn unclear_at_or_below(&self) -> f64;
    /// "Copy the reviewed list": `text` on the phone's clipboard, marked sensitive on Android
    /// (ClipDescription.EXTRA_IS_SENSITIVE), so the system's copy preview doesn't show it; on an iPhone on this phone
    /// only (UIPasteboard `localOnly`) and removed after ten minutes (`expirationDate`).
    fn copy_list(&self, text: &str) -> Result<(), Refusal>;
}

/// The phone's card reader, one per launch, like the Mac's `Cards`.
pub struct PhoneCards {
    plugin: Option<Box<dyn CardPlugin>>,
    /// Unset until a reading of the practice picture decides; then whether this phone reads cards, for the rest of
    /// this launch.
    ready: Mutex<Option<bool>>,
    /// Bumped when a review closes: a reading that started before is thrown away.
    generation: AtomicU64,
    busy: AtomicBool,
    /// Serializes the plugin's untagged next and forget calls through the end of each choice.
    choosing: Mutex<()>,
    choices: Mutex<Choices>,
}

// Tauri can deliver a close before its choice. Keep the page identity through reading,
// so a delayed close cannot advance the generation of another review.
#[derive(Default)]
struct Choices {
    current: Option<ChoiceId>,
    cancelled: VecDeque<ChoiceId>,
}

/// Holds the reading slot; lets it go however that ends.
struct Reading<'a>(&'a AtomicBool);
impl Drop for Reading<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl PhoneCards {
    pub fn new(plugin: Option<Box<dyn CardPlugin>>) -> Self {
        PhoneCards {
            plugin,
            ready: Mutex::new(None),
            generation: AtomicU64::new(0),
            busy: AtomicBool::new(false),
            choosing: Mutex::new(()),
            choices: Mutex::default(),
        }
    }

    /// Whether this phone reads cards, decided once, as on the Mac, by reading Ozzie's practice picture (never a
    /// card). A reading cut short (too slow, or a review closed meanwhile) is tried again next time; one that fails
    /// leaves the reader out until Ozzie is opened again, and the page offers empty fields beside each photo.
    fn ready(&self, plugin: &dyn CardPlugin) -> bool {
        let mut decided = self.ready.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(ready) = *decided {
            return ready;
        }
        let since = self.generation.load(Ordering::SeqCst);
        let read = plugin.read(PRACTICE_PICTURE, since).map_err(reader_error);
        let cut_short = self.generation.load(Ordering::SeqCst) != since;
        match read.and_then(|pieces| lines(&pieces, plugin.unclear_at_or_below())) {
            // The practice picture has words on it: reading none means the reader can't work here.
            Ok(CardLines { text, .. }) if !text.is_empty() => {
                *decided = Some(true);
                true
            }
            Err(LocalToolError::Timeout | LocalToolError::Cancelled) => false,
            _ if cut_short => false,
            _ => {
                *decided = Some(false);
                false
            }
        }
    }

    /// The Visitor cards page opened: get the reader ready before the first card.
    pub fn prepare(&self) -> CardReaderStatus {
        match self.plugin.as_deref() {
            Some(plugin) if self.ready(plugin) => CardReaderStatus::Ready,
            _ => CardReaderStatus::NotAvailable,
        }
    }

    /// `read_since` for a card asked for now.
    #[cfg(test)]
    pub fn read(&self, image: Vec<u8>) -> Result<CardText, LocalToolError> {
        self.read_since(image, self.asked())
    }

    /// Which review a card belongs to, taken as its command arrives: a review that closes after that drops the card,
    /// even if the photo is still being turned back into bytes (Android) or the reader is still being prepared.
    pub fn asked(&self) -> u64 {
        self.generation.load(Ordering::SeqCst)
    }

    // Pair the identity check and generation snapshot under the same lock as cancel and replace.
    fn asked_for(&self, choice: ChoiceId) -> Result<u64, LocalToolError> {
        let choices = self.choices.lock().unwrap_or_else(|e| e.into_inner());
        if choices.current != Some(choice) {
            return Err(LocalToolError::Cancelled);
        }
        Ok(self.asked())
    }

    /// One card, asked for in review `since` (`asked`). The photo is checked as on the Mac (a PNG, JPEG or HEIC by its
    /// bytes, at most 8 MB and 40 million pixels) before it goes anywhere.
    pub fn read_since(&self, image: Vec<u8>, since: u64) -> Result<CardText, LocalToolError> {
        let kind = card_image_check(&image).map_err(LocalToolError::from)?;
        let Some(plugin) = self.plugin.as_deref() else {
            return Ok(CardText::NotAvailable);
        };
        // Refused here, before the photo is encoded and sent (the plugin refuses it too).
        if kind == CardImageKind::Heic && !plugin.reads_heic() {
            return Err(LocalToolError::Unreadable);
        }
        if !self.ready(plugin) {
            return Ok(CardText::NotAvailable);
        }
        // A reading that was just cancelled ends within moments, so the next review's first card waits briefly.
        let waited = Instant::now();
        while self.busy.swap(true, Ordering::SeqCst) {
            if waited.elapsed() > Duration::from_secs(1) {
                return Err(LocalToolError::Busy);
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        let _reading = Reading(&self.busy);
        let cancelled = || self.generation.load(Ordering::SeqCst) != since;
        if cancelled() {
            return Err(LocalToolError::Cancelled);
        }
        let read = plugin.read(&image, since);
        drop(image);
        if cancelled() {
            // The review closed while this card was on its way or being read. The plugin refuses a card that reaches it
            // after the close's stop; the reader is stopped here too, whichever reached the plugin first.
            plugin.stop(self.asked());
            return Err(LocalToolError::Cancelled);
        }
        let CardLines { text, unclear } = lines(&read.map_err(reader_error)?, plugin.unclear_at_or_below())?;
        Ok(CardText::Read {
            text,
            unclear_lines: unclear,
        })
    }

    /// The review closed (finished, discarded, interrupted or left): a reading in flight is thrown away.
    pub fn cancel(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);
    }

    /// After `cancel`: the reader's process ends, so no photo stays in it. Blocks until the plugin answers.
    pub fn stop(&self) {
        if let Some(plugin) = self.plugin.as_deref() {
            plugin.stop(self.asked());
        }
    }

    fn cancel_choice(&self, choice: ChoiceId) -> bool {
        let mut choices = self.choices.lock().unwrap_or_else(|e| e.into_inner());
        if choices.current == Some(choice) {
            choices.current = None;
            self.cancel();
            return true;
        }
        if !choices.cancelled.contains(&choice) {
            if choices.cancelled.len() == 64 {
                choices.cancelled.pop_front();
            }
            choices.cancelled.push_back(choice);
        }
        false
    }

    #[cfg(test)]
    fn choose(&self) -> Result<Vec<u8>, CardPickError> {
        self.choose_for(ChoiceId::MIN)
    }

    /// "Choose card photos": the Mac's reply (card_picker.rs `frame`), empty when the person went back. Each photo is
    /// checked as the Mac checks a chosen file (`card_photo`: at most 8 MB, a PNG, JPEG or HEIC by its bytes, at most
    /// 40 million pixels), and the Mac's limits hold: at most 8, 24 MB together. One that fails refuses the whole
    /// choice, as on the Mac, and every photo still waiting in the plugin is dropped, however this ends.
    fn choose_for(&self, choice: ChoiceId) -> Result<Vec<u8>, CardPickError> {
        let mut choices = self.choices.lock().unwrap_or_else(|e| e.into_inner());
        if choices.cancelled.contains(&choice) {
            return Ok(Vec::new());
        }
        let Some(plugin) = self.plugin.as_deref() else {
            return Err(CardPickError::Unavailable);
        };
        let slot = self.choosing.try_lock().ok();
        if slot.is_none() && choices.current == Some(choice) {
            return Err(CardPickError::Busy);
        }
        // A new choice can overtake the previous close while its reader is still running.
        let replacing = choices.current.replace(choice).is_some();
        if replacing {
            self.cancel();
        }
        let since = self.asked();
        drop(choices);
        // Stop before waiting for the old window. Its answer wakes the old worker, which must
        // finish forgetting its photos before the plugin can accept the next choice.
        // The close may have advanced the generation without delivering its stop yet.
        if replacing || slot.is_none() {
            plugin.stop(since);
        }
        let _choosing = slot.unwrap_or_else(|| self.choosing.lock().unwrap_or_else(|e| e.into_inner()));
        let closed = || self.asked() != since;
        if closed() {
            return Ok(Vec::new());
        }
        let Chosen { count, implicit } = plugin.choose_photos(since).map_err(pick_error)?;
        let forget = Forget(plugin);
        if count > MAX_CARDS {
            return Err(CardPickError::TooMany);
        }
        let mut photos = Vec::with_capacity(count);
        let mut total = 0usize;
        for _ in 0..count {
            if closed() {
                return Ok(Vec::new());
            }
            let photo = plugin.next_photo();
            if closed() {
                return Ok(Vec::new());
            }
            let bytes = photo.map_err(pick_error)?.ok_or(CardPickError::Unreadable)?;
            let (kind, bytes) = card_photo(bytes)?;
            // Both plugins turn a HEIC from the phone's photos into a JPEG; a reader that can't open one never gets
            // one.
            if kind == CardImageKind::Heic && !plugin.reads_heic() {
                return Err(CardPickError::Unreadable);
            }
            total += bytes.len();
            if total > MAX_BATCH_BYTES {
                return Err(CardPickError::TooMuchTogether);
            }
            photos.push((kind, bytes));
        }
        let mut reply = frame(&photos);
        drop(photos);
        // No photo kind uses 0xff. A cancelled choice always stays empty.
        if implicit && !reply.is_empty() {
            reply.insert(0, 0xff);
        }
        drop(forget); // The plugin call blocks. The review can close even here.
        Ok(if closed() { Vec::new() } else { reply })
    }

    // The blocking worker has released its slot. A close or another choice may have overtaken its reply.
    fn deliver(&self, choice: ChoiceId, frame: Vec<u8>) -> Vec<u8> {
        if self.asked_for(choice).is_ok() { frame } else { Vec::new() }
    }
}

impl PhoneCards {
    /// "Copy the reviewed list" (slice 4): the plugin's copy, or `unavailable` with no plugin.
    /// An empty list or one longer than `MAX_LIST_BYTES` never goes to it.
    pub fn copy(&self, text: &str) -> Result<(), CardCopyError> {
        if text.is_empty() || text.len() > MAX_LIST_BYTES {
            return Err(CardCopyError::InvalidInput);
        }
        let Some(plugin) = self.plugin.as_deref() else {
            return Err(CardCopyError::Unavailable);
        };
        plugin.copy_list(text).map_err(|code| match code.as_deref() {
            Some("unavailable") => CardCopyError::Unavailable,
            Some("invalid-input") => CardCopyError::InvalidInput,
            _ => CardCopyError::Failed,
        })
    }
}

/// Drops the photos still waiting in the plugin when a choice ends, however it ends.
struct Forget<'a>(&'a dyn CardPlugin);
impl Drop for Forget<'_> {
    fn drop(&mut self) {
        self.0.forget_photos();
    }
}

/// The plugin's closed codes for a choice of photos (plugins/cards: Android's and the iPhone's `PhotoCodes`); anything
/// else, a missing code included, is `unavailable`, never text.
fn pick_error(code: Refusal) -> CardPickError {
    match code.as_deref() {
        Some("busy") => CardPickError::Busy,
        Some("camera-off") => CardPickError::CameraOff,
        Some("no-camera") => CardPickError::NoCamera,
        Some("too-many") => CardPickError::TooMany,
        Some("too-large") => CardPickError::TooLarge,
        Some("too-much-together") => CardPickError::TooMuchTogether,
        Some("not-a-photo") => CardPickError::NotAPhoto,
        Some("too-many-pixels") => CardPickError::TooManyPixels,
        Some("unreadable") => CardPickError::Unreadable,
        _ => CardPickError::Unavailable,
    }
}

/// The plugin's closed codes (plugins/cards: Android's `ReaderCodes`, the iPhone's `ReaderCode`); anything else, a
/// missing code included, is a failure.
fn reader_error(code: Refusal) -> LocalToolError {
    match code.as_deref() {
        Some("unavailable") => LocalToolError::Unavailable,
        Some("unreadable") => LocalToolError::Unreadable,
        Some("too-much-text") => LocalToolError::TooMuchText,
        Some("timeout") => LocalToolError::Timeout,
        Some("invalid-input") => LocalToolError::InvalidInput,
        _ => LocalToolError::Failed,
    }
}

/// The reader's pieces into the card's lines, with its own unclear threshold, held to the Mac's limit on the reader's
/// output.
fn lines(pieces: &str, unclear_at_or_below: f64) -> Result<CardLines, LocalToolError> {
    if pieces.len() > MAX_PIECES_BYTES {
        return Err(LocalToolError::TooMuchText);
    }
    card_lines_with(pieces.as_bytes(), unclear_at_or_below)
}

/// The phone's reader's unclear threshold: ML Kit's on Android, Vision's (the Mac's) on an iPhone.
#[cfg(any(test, mobile))]
const fn phone_unclear_at_or_below(android: bool) -> f64 {
    if android { ML_KIT_UNCLEAR_AT_OR_BELOW } else { UNCLEAR_AT_OR_BELOW }
}

/// The plugin's calls, the same on Android (Kotlin) and an iPhone (Swift). A photo goes as base64 text (plugin calls
/// carry JSON, not bytes).
#[cfg(any(target_os = "android", target_os = "ios"))]
impl CardPlugin for tauri_plugin_ozzie_cards::Native<tauri::Wry> {
    fn read(&self, image: &[u8], generation: u64) -> Result<String, Refusal> {
        use base64::Engine;
        #[derive(serde::Serialize)]
        struct Photo {
            image: String,
            generation: u64,
        }
        #[derive(serde::Deserialize)]
        struct Pieces {
            pieces: String,
        }
        let photo = Photo {
            image: base64::engine::general_purpose::STANDARD.encode(image),
            generation,
        };
        self.run::<Pieces>("readCardText", photo)
            .map(|read| read.pieces)
    }
    fn stop(&self, generation: u64) {
        let _ = self.run::<serde::de::IgnoredAny>("stopReader", serde_json::json!({ "generation": generation }));
    }
    fn choose_photos(&self, generation: u64) -> Result<Chosen, Refusal> {
        self.run::<Chosen>("chooseCardPhotos", serde_json::json!({ "generation": generation }))
    }
    fn next_photo(&self) -> Result<Option<Vec<u8>>, Refusal> {
        #[derive(serde::Deserialize)]
        struct Photo {
            image: String,
        }
        self.run::<Photo>("nextCardPhoto", serde_json::json!({}))
            .map(|photo| photo_from_base64(&photo.image))
    }
    fn forget_photos(&self) {
        let _ = self.run::<serde::de::IgnoredAny>("forgetCardPhotos", serde_json::json!({}));
    }
    fn reads_heic(&self) -> bool {
        cfg!(target_os = "ios")
    }
    fn unclear_at_or_below(&self) -> f64 {
        phone_unclear_at_or_below(cfg!(target_os = "android"))
    }
    fn copy_list(&self, text: &str) -> Result<(), Refusal> {
        self.run::<serde::de::IgnoredAny>("copyCardList", serde_json::json!({ "text": text }))
            .map(|_| ())
    }
}

/// At start, on a phone: the card reader the commands below use (with the phone's plugin, set up by `phone::plugins`).
#[cfg(mobile)]
pub fn manage(app: &tauri::App) {
    use tauri::Manager;
    let plugin = app
        .try_state::<tauri_plugin_ozzie_cards::Native<tauri::Wry>>()
        .map(|native| Box::new(native.inner().clone()) as Box<dyn CardPlugin>);
    app.manage(std::sync::Arc::new(PhoneCards::new(plugin)));
}

#[cfg(mobile)]
type Cards<'a> = tauri::State<'a, std::sync::Arc<PhoneCards>>;

/// The Visitor cards page opened: prepare the reader (under a second on the emulator; slice 0).
#[cfg(mobile)]
#[tauri::command]
pub async fn prepare_card_reader(cards: Cards<'_>) -> Result<CardReaderStatus, LocalToolError> {
    let cards = cards.inner().clone();
    tauri::async_runtime::spawn_blocking(move || cards.prepare())
        .await
        .map_err(|_| LocalToolError::Failed)
}

/// The review closed: stop any card being read, and end the reader's process. Answers once the plugin has.
#[cfg(mobile)]
#[tauri::command]
pub async fn cancel_card_reading(app: tauri::AppHandle, choice: ChoiceId) {
    use tauri::Manager;
    let cards = app.state::<std::sync::Arc<PhoneCards>>().inner().clone();
    if cards.cancel_choice(choice) {
        let _ = tauri::async_runtime::spawn_blocking(move || cards.stop()).await;
    }
}

/// The page sends the photo as it does on the Mac, a Uint8Array, and an iPhone's web view hands it over as a raw body.
/// Android's can't (its web view doesn't let an app read a request's body): Tauri would carry the bytes as a JSON array
/// of numbers, parsed whole before any limit (a 7.5 MB photo raised Ozzie's peak memory by 440 MB on the emulator). So
/// on Android the page sends `{ image }`, the photo as base64 text (cards-page.tsx `cardReader`), decoded here.
#[cfg(mobile)]
#[tauri::command]
pub async fn read_card_text(
    request: tauri::ipc::Request<'_>,
    cards: Cards<'_>,
) -> Result<CardText, LocalToolError> {
    let since = cards.asked_for(crate::local_tools::card_choice(&request)?)?;
    let image = photo_bytes(request.body()).ok_or(LocalToolError::InvalidInput)?;
    let cards = cards.inner().clone();
    tauri::async_runtime::spawn_blocking(move || cards.read_since(image, since))
        .await
        .map_err(|_| LocalToolError::Failed)?
}

/// A photo from the page: a raw body, or (Android) `{ "image": base64 }` and nothing else, its text no longer than an
/// 8 MB photo's base64, measured before it is decoded. Anything else isn't a photo.
fn photo_bytes(body: &tauri::ipc::InvokeBody) -> Option<Vec<u8>> {
    match body {
        tauri::ipc::InvokeBody::Raw(image) => Some(image.clone()),
        tauri::ipc::InvokeBody::Json(serde_json::Value::Object(fields)) if fields.len() == 1 => {
            photo_from_base64(fields.get("image")?.as_str()?)
        }
        tauri::ipc::InvokeBody::Json(_) => None,
    }
}

/// A photo as base64 text (from the page on Android, or from the plugin): decoded only if the text is no longer than
/// an 8 MB photo's, measured before it is decoded.
fn photo_from_base64(text: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    if text.len() > MAX_IMAGE_BYTES.div_ceil(3) * 4 {
        return None;
    }
    base64::engine::general_purpose::STANDARD.decode(text).ok()
}

/// "Copy the reviewed list" on a phone (`PhoneCards::copy`): the page sends the list it built from the checked cards.
#[cfg(mobile)]
#[tauri::command]
pub async fn copy_card_list(cards: Cards<'_>, text: String) -> Result<(), CardCopyError> {
    let cards = cards.inner().clone();
    tauri::async_runtime::spawn_blocking(move || cards.copy(&text))
        .await
        .map_err(|_| CardCopyError::Failed)?
}

/// "Choose card photos" on a phone: the camera or the phone's photos, in the Mac's reply (`PhoneCards::choose_for`).
#[cfg(mobile)]
#[tauri::command]
pub async fn choose_card_photos(cards: Cards<'_>, choice: ChoiceId) -> Result<tauri::ipc::Response, CardPickError> {
    let worker = cards.inner().clone();
    let frame = tauri::async_runtime::spawn_blocking(move || worker.choose_for(choice))
        .await
        .map_err(|_| CardPickError::Unavailable)??;
    Ok(tauri::ipc::Response::new(cards.deliver(choice, frame)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_tools::tests::{heic, jpeg, png};
    use serde_json::json;
    use std::sync::Arc;
    use std::sync::atomic::AtomicUsize;

    /// ML Kit 16.0.1's pieces of the practice picture's two lines (made up for these tests in ML Kit's shape).
    const PRACTICE_PIECES: &str = concat!(
        r#"{"t":"Ozzie is getting ready","c":0.91,"x":0.1,"y":0.3,"w":0.6,"h":0.12}"#,
        "\n",
        r#"{"t":"to read cards on this Mac","c":0.9,"x":0.1,"y":0.5,"w":0.7,"h":0.12}"#,
    );

    /// Recorded from ML Kit 16.0.1 in the isolated process on the emulator (slice 0 spike, run 6): the fictional
    /// labeled card (helpers/fixtures/fictional-labeled-card.png, an invented person with reserved example details)
    /// and a fictional card in a script font.
    const ALEX_PIECES: &str = r#"{"t":"VISITOR CARD - FICTIONAL TEST SAMPLE C","c":0.7994384765625,"x":0.04357142857142857,"y":0.07555555555555556,"w":0.4542857142857143,"h":0.025555555555555557}
{"t":"Invented person, reserved example address and phone. Not real handwriting.","c":0.8734375238418579,"x":0.04428571428571428,"y":0.1322222222222222,"w":0.535,"h":0.022222222222222223}
{"t":"Name:","c":0.7984374761581421,"x":0.04428571428571428,"y":0.25333333333333335,"w":0.060714285714285714,"h":0.025555555555555557}
{"t":"Phone:","c":0.8828125,"x":0.04357142857142857,"y":0.3622222222222222,"w":0.06571428571428571,"h":0.028888888888888888}
{"t":"Email:","c":0.853515625,"x":0.04357142857142857,"y":0.47333333333333333,"w":0.05714285714285714,"h":0.02666666666666667}
{"t":"Prayer request:","c":0.8850446343421936,"x":0.04428571428571428,"y":0.5866666666666667,"w":0.14357142857142857,"h":0.03222222222222222}
{"t":"Alex HHarbor","c":0.7176846861839294,"x":0.285,"y":0.23666666666666666,"w":0.14642857142857144,"h":0.03777777777777778}
{"t":"202-555-0142","c":0.6640625,"x":0.285,"y":0.35888888888888887,"w":0.19071428571428573,"h":0.02666666666666667}
{"t":"alex.harbor@example.org","c":0.7111073136329651,"x":0.2864285714285714,"y":0.45555555555555555,"w":0.29714285714285715,"h":0.05333333333333334}
{"t":"Please oal me about the orentatio.","c":0.7535021305084229,"x":0.285,"y":0.5722222222222222,"w":0.4421428571428571,"h":0.034444444444444444}
"#;
    const SCRIPT_PIECES: &str = r#"{"t":"WELCOME CARD - FICTIONAL SPIKE SAMPLE","c":0.8240966796875,"x":0.04285714285714286,"y":0.06777777777777778,"w":0.5321428571428571,"h":0.035555555555555556}
{"t":"Invented person. Reserved 555 phone and example.org address.","c":0.8801591992378235,"x":0.04428571428571428,"y":0.1322222222222222,"w":0.44285714285714284,"h":0.022222222222222223}
{"t":"Name:","c":0.793749988079071,"x":0.04357142857142857,"y":0.2511111111111111,"w":0.06142857142857143,"h":0.028888888888888888}
{"t":"Phone:","c":0.8580729365348816,"x":0.04357142857142857,"y":0.3622222222222222,"w":0.06642857142857143,"h":0.027777777777777776}
{"t":"Email:","c":0.8274739384651184,"x":0.04357142857142857,"y":0.47333333333333333,"w":0.05714285714285714,"h":0.02666666666666667}
{"t":"Note:","c":0.8140624761581421,"x":0.04428571428571428,"y":0.5866666666666667,"w":0.04857142857142857,"h":0.024444444444444446}
{"t":"Gasey honted","c":0.47265625,"x":0.2892857142857143,"y":0.23222222222222222,"w":0.18714285714285714,"h":0.06111111111111111}
{"t":"677-656-0149","c":0.533203125,"x":0.29,"y":0.35333333333333333,"w":0.16785714285714284,"h":0.04111111111111111}
{"t":"Tisiting rom out oftown.","c":0.5256696343421936,"x":0.29714285714285715,"y":0.5755555555555556,"w":0.24285714285714285,"h":0.05}
"#;

    /// A stand-in for the Kotlin plugin (or, with `iphone`, the Swift one): answers as told and counts its calls.
    #[derive(Default)]
    struct Fake {
        practice: Mutex<Vec<Result<String, Refusal>>>,
        card: Mutex<Option<Result<String, Refusal>>>,
        /// What the window for choosing photos answers: the photos chosen, or a refusal (the default: `unavailable`).
        photos: Option<Result<Vec<Option<Vec<u8>>>, Refusal>>,
        /// The photos still waiting in the plugin, and how many times they were taken and dropped.
        waiting: Mutex<Vec<Option<Vec<u8>>>>,
        taken: AtomicUsize,
        forgotten: AtomicUsize,
        reads: AtomicUsize,
        stops: AtomicUsize,
        /// The review each card and practice picture was sent for, and each stop's, in order.
        read_generations: Mutex<Vec<u64>>,
        stop_generations: Mutex<Vec<u64>>,
        /// Run while choosing or reading a card (a review closing meanwhile).
        during: Mutex<Option<Box<dyn Fn() + Send>>>,
        during_next: Mutex<Option<Box<dyn FnOnce() + Send>>>,
        during_forget: Mutex<Option<Box<dyn FnOnce() + Send>>>,
        /// What "Copy the reviewed list" sent, and the plugin's answer (the default: copied).
        copied: Mutex<Vec<String>>,
        copy: Option<Refusal>,
        /// The iPhone's plugin: Vision's threshold, and HEIC read.
        iphone: bool,
        implicit: bool,
        choices: Mutex<Vec<u64>>,
    }
    impl CardPlugin for Arc<Fake> {
        fn read(&self, image: &[u8], generation: u64) -> Result<String, Refusal> {
            self.reads.fetch_add(1, Ordering::SeqCst);
            self.read_generations.lock().unwrap().push(generation);
            if image == PRACTICE_PICTURE {
                let mut practice = self.practice.lock().unwrap();
                return if practice.is_empty() {
                    Ok(PRACTICE_PIECES.into())
                } else {
                    practice.remove(0)
                };
            }
            if let Some(during) = self.during.lock().unwrap().as_ref() {
                during();
            }
            self.card.lock().unwrap().clone().unwrap_or(Ok(String::new()))
        }
        fn stop(&self, generation: u64) {
            self.stops.fetch_add(1, Ordering::SeqCst);
            self.stop_generations.lock().unwrap().push(generation);
        }
        fn choose_photos(&self, generation: u64) -> Result<Chosen, Refusal> {
            self.choices.lock().unwrap().push(generation);
            let chosen = self.photos.clone().unwrap_or(Err(Some("unavailable".into())))?;
            let count = chosen.len();
            *self.waiting.lock().unwrap() = chosen;
            if let Some(during) = self.during.lock().unwrap().take() {
                during();
            }
            Ok(Chosen { count, implicit: self.implicit })
        }
        fn next_photo(&self) -> Result<Option<Vec<u8>>, Refusal> {
            self.taken.fetch_add(1, Ordering::SeqCst);
            if let Some(close) = self.during_next.lock().unwrap().take() {
                close();
            }
            let mut waiting = self.waiting.lock().unwrap();
            if waiting.is_empty() { Err(Some("unreadable".into())) } else { Ok(waiting.remove(0)) }
        }
        fn forget_photos(&self) {
            self.forgotten.fetch_add(1, Ordering::SeqCst);
            self.waiting.lock().unwrap().clear();
            if let Some(close) = self.during_forget.lock().unwrap().take() {
                close();
            }
        }
        fn reads_heic(&self) -> bool {
            self.iphone
        }
        fn unclear_at_or_below(&self) -> f64 {
            phone_unclear_at_or_below(!self.iphone)
        }
        fn copy_list(&self, text: &str) -> Result<(), Refusal> {
            self.copied.lock().unwrap().push(text.to_string());
            match &self.copy {
                Some(refusal) => Err(refusal.clone()),
                None => Ok(()),
            }
        }
    }
    fn cards(fake: &Arc<Fake>) -> PhoneCards {
        PhoneCards::new(Some(Box::new(fake.clone())))
    }
    fn answer<T: serde::Serialize>(value: T) -> serde_json::Value {
        serde_json::to_value(value).unwrap()
    }

    /// The photo as each phone's web view hands it over: raw (an iPhone), or `{ image }` as base64 text (Android, whose
    /// web view can't send a raw body; a JSON array of numbers cost 440 MB of memory for one 7.5 MB photo on the
    /// emulator, so it is no longer accepted), and nothing else.
    #[test]
    fn a_photo_arrives_raw_or_as_base64_and_nothing_else_is_a_photo() {
        use base64::Engine;
        use tauri::ipc::InvokeBody;
        let base64 = |bytes: &[u8]| base64::engine::general_purpose::STANDARD.encode(bytes);
        let photo = png(64, 64);
        assert_eq!(photo_bytes(&InvokeBody::Raw(photo.clone())), Some(photo.clone()));
        assert_eq!(photo_bytes(&InvokeBody::Json(json!({ "image": base64(&photo) }))), Some(photo.clone()));
        assert_eq!(photo_bytes(&InvokeBody::Json(json!({ "image": "" }))), Some(vec![]));
        for not_a_photo in [
            json!(photo),
            json!([0, 255]),
            json!({ "image": base64(&photo), "more": 1 }),
            json!({ "photo": base64(&photo) }),
            json!({ "image": [1, 2] }),
            json!({ "image": "not base64!" }),
            json!(base64(&photo)),
            json!(null),
        ] {
            assert_eq!(photo_bytes(&InvokeBody::Json(not_a_photo.clone())), None, "{not_a_photo}");
        }
        // No longer than an 8 MB photo's text, measured before decoding: text any longer isn't decoded at all. (The
        // photo check after it refuses a byte over 8 MB, as on the Mac.)
        let most = base64(&vec![0; MAX_IMAGE_BYTES]);
        assert_eq!(most.len(), MAX_IMAGE_BYTES.div_ceil(3) * 4);
        assert_eq!(photo_bytes(&InvokeBody::Json(json!({ "image": most }))).map(|b| b.len()), Some(MAX_IMAGE_BYTES));
        let more = base64(&vec![0; MAX_IMAGE_BYTES + 3]);
        assert_eq!(photo_bytes(&InvokeBody::Json(json!({ "image": more.clone() }))), None);
        // A photo from the plugin's window (`next_photo` on Android) is held to the same length, by the same function.
        assert_eq!(photo_from_base64(&more), None);
        assert_eq!(photo_from_base64(&base64(&photo)), Some(photo));
        assert_eq!(photo_from_base64("not base64!"), None);
    }

    /// Android's reader can't open HEIC: refused before it is encoded or sent, and the reader isn't prepared for it.
    #[test]
    fn a_heic_photo_is_refused_before_it_goes_to_a_reader_that_cant_open_it() {
        let fake = Arc::new(Fake::default());
        let phone = cards(&fake);
        // A HEIC as the Mac's tests build it (a photo's size, and one turned sideways); the emulator ran the real
        // fixtures (docs/planning/mobile-cards.md, L4).
        for photo in [heic(4032, 3024), heic(3024, 4032)] {
            assert_eq!(phone.read(photo).unwrap_err(), LocalToolError::Unreadable);
        }
        assert_eq!(fake.reads.load(Ordering::SeqCst), 0);
        // A JPEG is read.
        assert!(matches!(phone.read(jpeg(0xC0, 1200, 800)).unwrap(), CardText::Read { .. }));
    }

    /// The close's stop can reach the plugin before a card of the closed review does (review M2). The card goes with
    /// its review's generation and the stop with the next one, so the plugin refuses the card instead of starting the
    /// reader again (plugins/cards ReaderConnection, `Generations`, tested in GenerationsTest). And a card that came
    /// back after the close stops the reader from here too.
    #[test]
    fn a_review_closing_before_its_card_reaches_the_plugin_never_leaves_a_reader_running() {
        let fake = Arc::new(Fake::default());
        *fake.card.lock().unwrap() = Some(Ok(ALEX_PIECES.into()));
        let phone = Arc::new(cards(&fake));
        assert_eq!(phone.prepare(), CardReaderStatus::Ready);
        let since = phone.asked();
        let closing = Arc::downgrade(&phone);
        *fake.during.lock().unwrap() = Some(Box::new(move || {
            if let Some(phone) = closing.upgrade() {
                phone.cancel();
                phone.stop();
            }
        }));
        assert_eq!(phone.read_since(png(1200, 800), since).unwrap_err(), LocalToolError::Cancelled);
        assert_eq!(*fake.read_generations.lock().unwrap(), vec![since, since]);
        // The close's own stop, then the one from the card that came back late: both for the next review.
        assert_eq!(*fake.stop_generations.lock().unwrap(), vec![since + 1, since + 1]);
        // The next review's card goes with its own generation, which a late stop for it doesn't end.
        *fake.during.lock().unwrap() = None;
        assert!(matches!(phone.read(png(1200, 800)).unwrap(), CardText::Read { .. }));
        assert_eq!(fake.read_generations.lock().unwrap().last(), Some(&(since + 1)));
    }

    #[test]
    fn the_answers_have_the_macs_shapes() {
        let fake = Arc::new(Fake::default());
        *fake.card.lock().unwrap() = Some(Ok(ALEX_PIECES.into()));
        let phone = cards(&fake);
        assert_eq!(answer(phone.prepare()), json!("ready"));
        let read = phone.read(png(1400, 900)).unwrap();
        let read = answer(read);
        assert_eq!(read["status"], json!("read"));
        assert!(read["text"].is_string());
        assert!(read["unclearLines"].is_array());
        assert_eq!(read.as_object().unwrap().len(), 3);
        assert_eq!(answer(CardText::NotAvailable), json!({"status": "not-available"}));
        assert_eq!(answer(phone.choose().unwrap_err()), json!("unavailable"));
        assert_eq!(
            answer(phone.read(b"not an image".to_vec()).unwrap_err()),
            json!("invalid-input")
        );
    }

    #[test]
    fn ml_kits_pieces_become_the_cards_lines_with_ml_kits_threshold() {
        let alex = lines(ALEX_PIECES, ML_KIT_UNCLEAR_AT_OR_BELOW).unwrap();
        assert_eq!(
            alex.text,
            [
                "VISITOR CARD - FICTIONAL TEST SAMPLE C",
                "Invented person, reserved example address and phone. Not real handwriting.",
                "Name: Alex HHarbor",
                "Phone: 202-555-0142",
                "Email: alex.harbor@example.org",
                "Prayer request: Please oal me about the orentatio.",
            ]
            .join("\n")
        );
        // Every line with a misreading is flagged ("HHarbor", "oal … orentatio."), and the phone number read right
        // at 0.664 is flagged as well; the printed lines are not.
        assert_eq!(alex.unclear, vec![2, 3, 4, 5]);
        let script = lines(SCRIPT_PIECES, ML_KIT_UNCLEAR_AT_OR_BELOW).unwrap();
        assert_eq!(
            script.text,
            [
                "WELCOME CARD - FICTIONAL SPIKE SAMPLE",
                "Invented person. Reserved 555 phone and example.org address.",
                "Name: Gasey honted",
                "Phone: 677-656-0149",
                "Email:",
                "Note: Tisiting rom out oftown.",
            ]
            .join("\n")
        );
        // The script font's three lines, each misread, are flagged; "Email:" with nothing read beside it is not.
        assert_eq!(script.unclear, vec![2, 3, 5]);
        // With the Mac's threshold (Vision's scale) ML Kit's misreadings at 0.7 would pass as clear.
        assert!(card_lines_with(ALEX_PIECES.as_bytes(), 0.5).unwrap().unclear.is_empty());
        assert_eq!(crate::local_tools::card_lines(ALEX_PIECES.as_bytes()).unwrap().unclear, Vec::<usize>::new());
    }

    #[test]
    fn the_readers_output_is_held_to_the_macs_limit_and_never_guessed() {
        let piece = r#"{"t":"x","c":0.9,"x":0.1,"y":0.1,"w":0.1,"h":0.1}"#;
        let too_much = format!("{piece}\n").repeat(MAX_PIECES_BYTES / piece.len() + 1);
        assert_eq!(lines(&too_much, ML_KIT_UNCLEAR_AT_OR_BELOW).unwrap_err(), LocalToolError::TooMuchText);
        assert_eq!(lines("not json", ML_KIT_UNCLEAR_AT_OR_BELOW).unwrap_err(), LocalToolError::Failed);
        assert_eq!(
            lines(r#"{"t":"x","c":1.5,"x":0.1,"y":0.1,"w":0.1,"h":0.1}"#, ML_KIT_UNCLEAR_AT_OR_BELOW).unwrap_err(),
            LocalToolError::Failed
        );
    }

    #[test]
    fn the_plugins_refusals_become_closed_codes_and_carry_nothing_else() {
        for (code, error) in [
            ("unavailable", LocalToolError::Unavailable),
            ("unreadable", LocalToolError::Unreadable),
            ("too-much-text", LocalToolError::TooMuchText),
            ("timeout", LocalToolError::Timeout),
            ("invalid-input", LocalToolError::InvalidInput),
            ("failed", LocalToolError::Failed),
        ] {
            assert_eq!(reader_error(Some(code.into())), error);
        }
        // Anything else is a failure, whatever it says: a code is never passed on as text.
        assert_eq!(reader_error(Some("Name: Alex Harbor".into())), LocalToolError::Failed);
        assert_eq!(reader_error(None), LocalToolError::Failed);
        let fake = Arc::new(Fake::default());
        *fake.card.lock().unwrap() = Some(Err(Some("Alex Harbor 202-555-0142".into())));
        let phone = cards(&fake);
        let error = phone.read(jpeg(0xC0, 1200, 800)).unwrap_err();
        assert_eq!(error, LocalToolError::Failed);
        assert_eq!(answer(error), json!("failed"));
        let fake = Arc::new(Fake {
            photos: Some(Err(Some("Alex Harbor".into()))),
            ..Fake::default()
        });
        assert_eq!(cards(&fake).choose().unwrap_err(), CardPickError::Unavailable);
        let fake = Arc::new(Fake {
            photos: Some(Err(Some("busy".into()))),
            ..Fake::default()
        });
        assert_eq!(cards(&fake).choose().unwrap_err(), CardPickError::Busy);
    }

    /// "Choose card photos" (slice 3): the photos come back in the Mac's reply, one kind byte, four length bytes and
    /// the bytes each, in the order taken, so the page can't tell a phone's camera or photos from the Mac's panel. The
    /// plugin's waiting photos are dropped once they're taken.
    #[test]
    fn photos_from_the_camera_or_the_phones_photos_come_back_in_the_macs_reply() {
        let camera = jpeg(0xC0, 1800, 2400);
        let picked = png(1200, 800);
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(camera.clone()), Some(picked.clone())])),
            ..Fake::default()
        });
        let reply = cards(&fake).choose().unwrap();
        let mut expected = vec![2];
        expected.extend_from_slice(&(camera.len() as u32).to_be_bytes());
        expected.extend_from_slice(&camera);
        expected.push(1);
        expected.extend_from_slice(&(picked.len() as u32).to_be_bytes());
        expected.extend_from_slice(&picked);
        assert_eq!(reply, expected);
        assert_eq!(reply, frame(&[(CardImageKind::Jpeg, camera), (CardImageKind::Png, picked)]));
        assert_eq!(fake.taken.load(Ordering::SeqCst), 2);
        assert_eq!(fake.forgotten.load(Ordering::SeqCst), 1);
        // The person went back: an empty reply, as when the Mac's panel is cancelled, and nothing taken.
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![])),
            ..Fake::default()
        });
        assert_eq!(cards(&fake).choose().unwrap(), Vec::<u8>::new());
        assert_eq!(fake.taken.load(Ordering::SeqCst), 0);
        assert_eq!(fake.forgotten.load(Ordering::SeqCst), 1);
    }

    /// The Mac's limits on a choice: at most 8 photos, 8 MB each, 24 MB together, each a PNG, JPEG or HEIC by its
    /// bytes of at most 40 million pixels. One that fails refuses the whole choice, and the rest waiting are dropped.
    #[test]
    fn a_choice_of_photos_is_held_to_the_macs_limits_and_the_rest_are_dropped() {
        let refused = |photos: Vec<Option<Vec<u8>>>| {
            let fake = Arc::new(Fake {
                photos: Some(Ok(photos)),
                ..Fake::default()
            });
            let error = cards(&fake).choose().unwrap_err();
            assert_eq!(fake.forgotten.load(Ordering::SeqCst), 1, "{error:?}");
            assert!(fake.waiting.lock().unwrap().is_empty());
            error
        };
        let card = || Some(jpeg(0xC0, 1800, 2400));
        // Nine photos: refused before any is taken.
        assert_eq!(refused(vec![card(); 9]), CardPickError::TooMany);
        // Eight is the most.
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![card(); 8])),
            ..Fake::default()
        });
        assert_eq!(photo_count(&cards(&fake).choose().unwrap()), 8);
        // A photo over 8 MB.
        let mut large = jpeg(0xC0, 1800, 2400);
        large.resize(MAX_IMAGE_BYTES + 1, 0);
        assert_eq!(refused(vec![card(), Some(large)]), CardPickError::TooLarge);
        // Four of 7 MB each: over 24 MB together at the fourth.
        let mut seven = jpeg(0xC0, 1800, 2400);
        seven.resize(7 * 1024 * 1024, 0);
        assert_eq!(refused(vec![Some(seven.clone()); 4]), CardPickError::TooMuchTogether);
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(seven); 3])),
            ..Fake::default()
        });
        assert_eq!(photo_count(&cards(&fake).choose().unwrap()), 3);
        // Not a photo, too many pixels, a HEIC (the plugin turns those into JPEGs; the reader can't open one), and
        // bytes that weren't a photo's base64.
        assert_eq!(refused(vec![card(), Some(b"GIF89a".to_vec())]), CardPickError::NotAPhoto);
        assert_eq!(refused(vec![Some(png(8000, 5001))]), CardPickError::TooManyPixels);
        assert_eq!(refused(vec![Some(heic(4032, 3024))]), CardPickError::Unreadable);
        assert_eq!(refused(vec![card(), None]), CardPickError::Unreadable);
    }

    /// How many photos a reply holds, read as the page reads it (`cardPhotoFiles`, cards-page.tsx).
    fn photo_count(reply: &[u8]) -> usize {
        let (mut at, mut count) = (0, 0);
        while at < reply.len() {
            let length = u32::from_be_bytes(reply[at + 1..at + 5].try_into().unwrap()) as usize;
            assert!(matches!(reply[at], 1..=3));
            at += 5 + length;
            count += 1;
        }
        assert_eq!(at, reply.len());
        count
    }

    /// The window's refusals are closed codes, two of them new for a phone's camera; anything else is `unavailable`,
    /// whatever it says. One window at a time.
    #[test]
    fn the_windows_refusals_are_closed_codes_and_one_window_opens_at_a_time() {
        for (code, error, text) in [
            ("busy", CardPickError::Busy, "busy"),
            ("camera-off", CardPickError::CameraOff, "camera-off"),
            ("no-camera", CardPickError::NoCamera, "no-camera"),
            ("too-many", CardPickError::TooMany, "too-many"),
            ("too-large", CardPickError::TooLarge, "too-large"),
            ("too-much-together", CardPickError::TooMuchTogether, "too-much-together"),
            ("not-a-photo", CardPickError::NotAPhoto, "not-a-photo"),
            ("too-many-pixels", CardPickError::TooManyPixels, "too-many-pixels"),
            ("unreadable", CardPickError::Unreadable, "unreadable"),
            ("unavailable", CardPickError::Unavailable, "unavailable"),
        ] {
            assert_eq!(pick_error(Some(code.into())), error);
            assert_eq!(answer(&error), json!(text));
        }
        for other in [Some("Camera permission denied by user".into()), Some("CAMERA-OFF".into()), None] {
            assert_eq!(pick_error(other), CardPickError::Unavailable);
        }
        // The camera refused: the page gets the new code, and nothing waits in the plugin.
        let fake = Arc::new(Fake {
            photos: Some(Err(Some("camera-off".into()))),
            ..Fake::default()
        });
        assert_eq!(answer(cards(&fake).choose().unwrap_err()), json!("camera-off"));
        assert_eq!(fake.taken.load(Ordering::SeqCst), 0);
        // While a window is open, a duplicate is refused as `busy` before it reaches the plugin.
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(png(64, 64))])),
            ..Fake::default()
        });
        let phone = cards(&fake);
        phone.choices.lock().unwrap().current = Some(ChoiceId::MIN);
        let open = phone.choosing.lock().unwrap();
        assert_eq!(phone.choose().unwrap_err(), CardPickError::Busy);
        assert!(fake.waiting.lock().unwrap().is_empty());
        drop(open);
        assert_eq!(photo_count(&phone.choose().unwrap()), 1);
        assert!(phone.choosing.try_lock().is_ok());
    }

    #[test]
    fn an_implicit_camera_return_marks_the_whole_frame_for_the_veil() {
        let iphone: Chosen = serde_json::from_value(json!({ "count": 2 })).unwrap();
        assert!(!iphone.implicit);
        let android: Chosen = serde_json::from_value(json!({ "count": 2, "implicit": true })).unwrap();
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(png(64, 64)), Some(png(32, 32))])),
            implicit: android.implicit,
            ..Fake::default()
        });
        let reply = cards(&fake).choose().unwrap();
        assert_eq!(reply[0], 0xff);
        assert_eq!(photo_count(&reply[1..]), 2);
    }

    #[test]
    fn the_page_choice_must_be_a_positive_32_bit_integer() {
        for bad in [json!(null), json!(true), json!("1"), json!(-1), json!(0), json!(1.5), json!(4294967296u64)] {
            assert!(serde_json::from_value::<ChoiceId>(bad.clone()).is_err(), "{bad}");
        }
        assert!(serde_json::from_value::<ChoiceId>(json!(u32::MAX)).is_ok());
    }

    #[test]
    fn cancellation_before_dispatch_opens_no_window_and_leaves_the_next_choice_alone() {
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(png(64, 64))])),
            ..Fake::default()
        });
        let phone = Arc::new(cards(&fake));
        let first = ChoiceId::new(17).unwrap();
        let next = ChoiceId::new(18).unwrap();
        if phone.cancel_choice(first) {
            phone.stop();
        }
        assert!(phone.choose_for(first).unwrap().is_empty());
        assert!(fake.choices.lock().unwrap().is_empty());

        let closing = phone.clone();
        *fake.during.lock().unwrap() = Some(Box::new(move || {
            if closing.cancel_choice(first) {
                closing.stop();
            }
        }));
        assert_eq!(photo_count(&phone.choose_for(next).unwrap()), 1);
        assert_eq!(fake.choices.lock().unwrap().len(), 1);
        assert_eq!(fake.stops.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn late_card_cannot_borrow_the_next_choices_generation() {
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(png(64, 64))])),
            ..Fake::default()
        });
        let phone = cards(&fake);
        let first = ChoiceId::MIN;
        let next = ChoiceId::new(2).unwrap();
        phone.prepare();
        phone.choose_for(first).unwrap();
        let dispatched = phone.asked_for(first).unwrap();
        assert!(phone.cancel_choice(first));
        phone.choose_for(next).unwrap();
        // Close after dispatch but before the worker starts, and close before dispatch.
        assert_eq!(phone.read_since(png(64, 64), dispatched).unwrap_err(), LocalToolError::Cancelled);
        assert_eq!(phone.asked_for(first), Err(LocalToolError::Cancelled));
        assert_eq!(fake.reads.load(Ordering::SeqCst), 1); // practice only
        phone.read_since(png(64, 64), phone.asked_for(next).unwrap()).unwrap();
        assert_eq!(fake.reads.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn a_replacement_stops_the_open_window_then_waits_for_its_forget() {
        for close_already_arrived in [false, true] {
            let fake = Arc::new(Fake {
                photos: Some(Ok(vec![Some(png(64, 64))])),
                ..Fake::default()
            });
            let phone = Arc::new(cards(&fake));
            let (opened, ready) = std::sync::mpsc::channel();
            let window = fake.clone();
            *fake.during.lock().unwrap() = Some(Box::new(move || {
                opened.send(()).unwrap();
                let start = Instant::now();
                while window.stops.load(Ordering::SeqCst) == 0 {
                    assert!(start.elapsed() < Duration::from_secs(3));
                    std::thread::sleep(Duration::from_millis(1));
                }
            }));
            // The replacement has sent its stop by now; it may not reach the plugin until this forget is done.
            let window = (fake.clone(), phone.clone());
            *fake.during_forget.lock().unwrap() = Some(Box::new(move || {
                assert!(matches!(window.1.choosing.try_lock(), Err(std::sync::TryLockError::WouldBlock)));
                assert_eq!(*window.0.choices.lock().unwrap(), vec![0]);
            }));
            let old = phone.clone();
            let first = std::thread::spawn(move || old.choose_for(ChoiceId::MIN));
            ready.recv_timeout(Duration::from_secs(3)).unwrap();
            if close_already_arrived {
                // cancel_card_reading has marked it closed, but its blocking stop hasn't run yet.
                assert!(phone.cancel_choice(ChoiceId::MIN));
            }
            assert_eq!(photo_count(&phone.choose_for(ChoiceId::new(2).unwrap()).unwrap()), 1);
            assert!(first.join().unwrap().unwrap().is_empty());
            assert_eq!(*fake.choices.lock().unwrap(), vec![0, 1]);
            assert_eq!(fake.forgotten.load(Ordering::SeqCst), 2);
        }
    }

    #[test]
    fn a_new_choice_overtaking_the_previous_close_stops_only_the_previous_reader() {
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(png(64, 64))])),
            ..Fake::default()
        });
        let phone = cards(&fake);
        phone.choose_for(ChoiceId::MIN).unwrap();
        let old = phone.asked();
        assert_eq!(photo_count(&phone.choose_for(ChoiceId::new(2).unwrap()).unwrap()), 1);
        assert!(!phone.cancel_choice(ChoiceId::MIN));
        assert_eq!(*fake.choices.lock().unwrap(), vec![old, old + 1]);
        assert_eq!(*fake.stop_generations.lock().unwrap(), vec![old + 1]);
        assert_eq!(phone.asked(), old + 1);
    }

    #[test]
    fn a_completed_frame_cannot_follow_a_new_choice_after_the_worker_returns() {
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(png(64, 64))])),
            ..Fake::default()
        });
        let phone = cards(&fake);
        let first = ChoiceId::MIN;
        let next = ChoiceId::new(2).unwrap();
        let old = phone.choose_for(first).unwrap();
        let new = phone.choose_for(next).unwrap();
        assert!(phone.deliver(first, old).is_empty());
        assert_eq!(photo_count(&phone.deliver(next, new)), 1);
    }

    #[test]
    fn a_photo_returning_after_close_is_dropped_before_validation() {
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(vec![0]), Some(png(64, 64))])),
            ..Fake::default()
        });
        let phone = Arc::new(cards(&fake));
        let closing = phone.clone();
        *fake.during_next.lock().unwrap() = Some(Box::new(move || {
            assert!(closing.cancel_choice(ChoiceId::MIN));
        }));
        assert!(phone.choose().unwrap().is_empty());
        assert_eq!(fake.taken.load(Ordering::SeqCst), 1);
        assert!(fake.waiting.lock().unwrap().is_empty());
    }

    #[test]
    fn closing_during_forget_drops_the_completed_implicit_frame() {
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(png(64, 64))])),
            implicit: true,
            ..Fake::default()
        });
        let phone = Arc::new(cards(&fake));
        let closing = phone.clone();
        *fake.during_forget.lock().unwrap() = Some(Box::new(move || {
            assert!(closing.cancel_choice(ChoiceId::MIN));
        }));
        assert!(phone.choose().unwrap().is_empty());
        assert_eq!(fake.taken.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn closing_the_review_while_choosing_drops_the_reply_before_taking_any_photo() {
        let fake = Arc::new(Fake {
            photos: Some(Ok(vec![Some(png(64, 64))])),
            ..Fake::default()
        });
        let phone = Arc::new(cards(&fake));
        let closing = Arc::downgrade(&phone);
        *fake.during.lock().unwrap() = Some(Box::new(move || {
            let phone = closing.upgrade().unwrap();
            if phone.cancel_choice(ChoiceId::MIN) {
                phone.stop();
            }
        }));
        assert!(phone.choose().unwrap().is_empty());
        assert_eq!(fake.taken.load(Ordering::SeqCst), 0);
        assert_eq!(fake.forgotten.load(Ordering::SeqCst), 1);
        assert!(fake.waiting.lock().unwrap().is_empty());
        assert_eq!(photo_count(&phone.choose().unwrap()), 1);
        assert_eq!(*fake.choices.lock().unwrap(), vec![0, 1]);
        assert_eq!(*fake.stop_generations.lock().unwrap(), vec![1]);
    }

    #[test]
    fn a_photo_is_checked_before_it_goes_to_the_plugin() {
        let fake = Arc::new(Fake::default());
        let phone = cards(&fake);
        assert_eq!(phone.read(b"GIF89a".to_vec()).unwrap_err(), LocalToolError::InvalidInput);
        assert_eq!(
            phone.read(png(8000, 5001)).unwrap_err(),
            LocalToolError::TooManyPixels
        );
        assert_eq!(fake.reads.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn the_practice_picture_decides_once_and_a_reading_cut_short_is_tried_again() {
        // Too slow the first time: not decided, so the next preparation tries again and succeeds.
        let fake = Arc::new(Fake::default());
        fake.practice.lock().unwrap().push(Err(Some("timeout".into())));
        let phone = cards(&fake);
        assert_eq!(phone.prepare(), CardReaderStatus::NotAvailable);
        assert_eq!(phone.prepare(), CardReaderStatus::Ready);
        assert_eq!(phone.prepare(), CardReaderStatus::Ready);
        assert_eq!(fake.reads.load(Ordering::SeqCst), 2);
        // The reader failing (its process crashed, say) leaves it out for this launch: cards then offer empty fields.
        let fake = Arc::new(Fake::default());
        fake.practice.lock().unwrap().push(Err(Some("failed".into())));
        let phone = cards(&fake);
        assert_eq!(phone.prepare(), CardReaderStatus::NotAvailable);
        assert_eq!(phone.prepare(), CardReaderStatus::NotAvailable);
        assert_eq!(phone.read(png(1200, 800)).unwrap(), CardText::NotAvailable);
        assert_eq!(fake.reads.load(Ordering::SeqCst), 1);
        // Reading no words on the practice picture means the reader can't work here.
        let fake = Arc::new(Fake::default());
        fake.practice.lock().unwrap().push(Ok(String::new()));
        assert_eq!(cards(&fake).prepare(), CardReaderStatus::NotAvailable);
        // No plugin (an iPhone, for now): never ready, nothing read, no photos.
        let phone = PhoneCards::new(None);
        assert_eq!(phone.prepare(), CardReaderStatus::NotAvailable);
        assert_eq!(phone.read(png(1200, 800)).unwrap(), CardText::NotAvailable);
        assert_eq!(phone.choose().unwrap_err(), CardPickError::Unavailable);
        phone.cancel();
        phone.stop();
    }

    #[test]
    fn a_review_that_closes_mid_reading_throws_the_text_away_and_ends_the_readers_process() {
        let fake = Arc::new(Fake::default());
        *fake.card.lock().unwrap() = Some(Ok(ALEX_PIECES.into()));
        let phone = Arc::new(cards(&fake));
        assert_eq!(phone.prepare(), CardReaderStatus::Ready);
        let closing = Arc::downgrade(&phone);
        *fake.during.lock().unwrap() = Some(Box::new(move || {
            if let Some(phone) = closing.upgrade() {
                phone.cancel();
            }
        }));
        assert_eq!(phone.read(png(1200, 800)).unwrap_err(), LocalToolError::Cancelled);
        phone.stop();
        // Once from the card that came back after the close, once from the close.
        assert_eq!(fake.stops.load(Ordering::SeqCst), 2);
        // The next card isn't refused because of the old one.
        *fake.during.lock().unwrap() = None;
        assert!(matches!(phone.read(png(1200, 800)).unwrap(), CardText::Read { .. }));
        // A second card waits its turn.
        phone.busy.store(true, Ordering::SeqCst);
        assert_eq!(phone.read(png(1200, 800)).unwrap_err(), LocalToolError::Busy);
        phone.busy.store(false, Ordering::SeqCst);
        // A card asked for before the review closed, still being turned back into bytes when it closed (Android, on the
        // emulator: an 800 KB photo was read whole after the close), is dropped before it reaches the reader.
        let reads = fake.reads.load(Ordering::SeqCst);
        let since = phone.asked();
        phone.cancel();
        assert_eq!(phone.read_since(png(1200, 800), since).unwrap_err(), LocalToolError::Cancelled);
        assert_eq!(fake.reads.load(Ordering::SeqCst), reads);
    }

    #[test]
    fn a_review_closing_while_the_reader_is_prepared_is_tried_again() {
        /// Its first practice reading is ended by a review closing (the reader's process stopped), so it fails.
        struct CancelledOnce {
            phone: Mutex<std::sync::Weak<PhoneCards>>,
            reads: AtomicUsize,
        }
        impl CardPlugin for Arc<CancelledOnce> {
            fn read(&self, _image: &[u8], _generation: u64) -> Result<String, Refusal> {
                if self.reads.fetch_add(1, Ordering::SeqCst) == 0 {
                    if let Some(phone) = self.phone.lock().unwrap().upgrade() {
                        phone.cancel();
                    }
                    return Err(Some("failed".into()));
                }
                Ok(PRACTICE_PIECES.into())
            }
            fn stop(&self, _generation: u64) {}
            fn choose_photos(&self, _generation: u64) -> Result<Chosen, Refusal> {
                Err(None)
            }
            fn next_photo(&self) -> Result<Option<Vec<u8>>, Refusal> {
                Err(None)
            }
            fn forget_photos(&self) {}
            fn reads_heic(&self) -> bool {
                false
            }
            fn unclear_at_or_below(&self) -> f64 {
                ML_KIT_UNCLEAR_AT_OR_BELOW
            }
            fn copy_list(&self, _text: &str) -> Result<(), Refusal> {
                Err(None)
            }
        }
        let plugin = Arc::new(CancelledOnce {
            phone: Mutex::new(std::sync::Weak::new()),
            reads: AtomicUsize::new(0),
        });
        let phone = Arc::new(PhoneCards::new(Some(Box::new(plugin.clone()))));
        *plugin.phone.lock().unwrap() = Arc::downgrade(&phone);
        assert_eq!(phone.prepare(), CardReaderStatus::NotAvailable);
        assert_eq!(phone.prepare(), CardReaderStatus::Ready);
    }

    /// "Copy the reviewed list" (slice 4): the list goes to the plugin's sensitive copy as it is, once; an empty or
    /// overlong list never goes; refusals are closed codes; with no plugin (an iPhone) it is `unavailable`.
    #[test]
    fn the_reviewed_list_is_copied_by_the_plugin_or_refused_with_a_closed_code() {
        // Invented names only.
        let list = "Visitor cards checked in Ozzie: 1\n\nCard 1\nName: Riley Thornbury\nPhone: (555) 014-2290\n";
        let fake = Arc::new(Fake::default());
        assert_eq!(cards(&fake).copy(list), Ok(()));
        assert_eq!(*fake.copied.lock().unwrap(), vec![list.to_string()]);
        assert_eq!(cards(&fake).copy("").unwrap_err(), CardCopyError::InvalidInput);
        assert_eq!(cards(&fake).copy(&"a".repeat(MAX_LIST_BYTES + 1)).unwrap_err(), CardCopyError::InvalidInput);
        assert_eq!(fake.copied.lock().unwrap().len(), 1);
        assert_eq!(cards(&fake).copy(&"a".repeat(MAX_LIST_BYTES)), Ok(()));
        // The longest list the page can build, 8 cards at its field limits, in 4-byte characters, fits.
        let card = format!("Card 8\nName: {n}\nPhone: {n}\nEmail: {n}\nRequest: {r}\n\n", n = "😀".repeat(256), r = "😀".repeat(2000));
        assert!(card.len() * 8 + 4096 < MAX_LIST_BYTES);
        for (code, error) in [
            (Some("unavailable".to_string()), CardCopyError::Unavailable),
            (Some("invalid-input".to_string()), CardCopyError::InvalidInput),
            (Some("failed".to_string()), CardCopyError::Failed),
            (Some("Riley Thornbury".to_string()), CardCopyError::Failed),
            (None, CardCopyError::Failed),
        ] {
            let fake = Arc::new(Fake { copy: Some(code), ..Fake::default() });
            assert_eq!(cards(&fake).copy(list).unwrap_err(), error);
        }
        assert_eq!(PhoneCards::new(None).copy(list).unwrap_err(), CardCopyError::Unavailable);
        assert_eq!(answer(CardCopyError::InvalidInput), json!("invalid-input"));
        assert_eq!(answer(CardCopyError::Unavailable), json!("unavailable"));
    }

    /// Apple Vision's pieces of the fictional labeled card, as the Mac's reader printed them (local_tools.rs's own
    /// recorded Vision pieces use the same scale: 0.3, 0.5 or 1.0), and one misread at 0.5.
    const VISION_PIECES: &str = concat!(
        r#"{"t":"Name:","c":1,"x":0.044,"y":0.25,"w":0.06,"h":0.03}"#,
        "\n",
        r#"{"t":"Alex Harbor","c":1,"x":0.285,"y":0.24,"w":0.15,"h":0.04}"#,
        "\n",
        r#"{"t":"Phone:","c":1,"x":0.044,"y":0.36,"w":0.07,"h":0.03}"#,
        "\n",
        r#"{"t":"202-555-0142","c":0.5,"x":0.285,"y":0.36,"w":0.19,"h":0.03}"#,
        "\n",
        r#"{"t":"Email:","c":1,"x":0.044,"y":0.47,"w":0.06,"h":0.03}"#,
        "\n",
        r#"{"t":"alex.harbor@example.org","c":0.51,"x":0.286,"y":0.46,"w":0.3,"h":0.05}"#,
    );

    /// An iPhone (slice 5) reads with Apple Vision, the Mac's recognizer: its pieces get the Mac's threshold (0.5), not
    /// ML Kit's (0.76), so "0.51" is clear and "0.5" is unclear, as on the Mac. Its reader opens HEIC, so a HEIC goes
    /// to it and comes back from a choice as the Mac's kind 3.
    #[test]
    fn an_iphone_reads_with_the_macs_threshold_and_opens_heic() {
        assert_eq!(phone_unclear_at_or_below(true), ML_KIT_UNCLEAR_AT_OR_BELOW);
        assert_eq!(phone_unclear_at_or_below(false), UNCLEAR_AT_OR_BELOW);
        assert_eq!(UNCLEAR_AT_OR_BELOW, 0.5);
        let fake = Arc::new(Fake { iphone: true, ..Fake::default() });
        *fake.card.lock().unwrap() = Some(Ok(VISION_PIECES.into()));
        let phone = cards(&fake);
        assert_eq!(phone.prepare(), CardReaderStatus::Ready);
        let read = phone.read(png(1400, 900)).unwrap();
        assert_eq!(
            read,
            CardText::Read {
                text: "Name: Alex Harbor\nPhone: 202-555-0142\nEmail: alex.harbor@example.org".into(),
                unclear_lines: vec![1],
            }
        );
        // The same pieces on Android's scale would flag every line.
        assert_eq!(lines(VISION_PIECES, ML_KIT_UNCLEAR_AT_OR_BELOW).unwrap().unclear, vec![1, 2]);
        // A HEIC is read, not refused.
        let reads = fake.reads.load(Ordering::SeqCst);
        assert!(matches!(phone.read(heic(4032, 3024)).unwrap(), CardText::Read { .. }));
        assert_eq!(fake.reads.load(Ordering::SeqCst), reads + 1);
        // And a HEIC from a choice reaches the page as the Mac's kind 3 (the Swift plugin turns Photos' HEICs into
        // JPEGs, so this is the reader's own ability, not what the plugin sends).
        let photo = heic(4032, 3024);
        let fake = Arc::new(Fake { iphone: true, photos: Some(Ok(vec![Some(photo.clone())])), ..Fake::default() });
        assert_eq!(cards(&fake).choose().unwrap(), frame(&[(CardImageKind::Heic, photo)]));
    }

    const MAIN: &str = include_str!("main.rs");

    /// The page's card commands (four, and slice 4's copy): the Mac's own on the Mac, these on a
    /// phone, each exactly once on each.
    #[test]
    fn each_card_command_is_registered_once_on_each_platform() {
        let handler = &MAIN[MAIN.find("tauri::generate_handler![").unwrap()..];
        let handler = &handler[..handler.find("])").unwrap()];
        // Listed once, by its bare name, with nothing around it (the page's tests read this list).
        assert!(!handler.contains("#["));
        let mac = "#[cfg(desktop)]\nuse {\n    card_picker::{choose_card_photos, copy_card_list},\n    \
                   local_tools::{cancel_card_reading, prepare_card_reader, read_card_text},\n};";
        let phone = "#[cfg(mobile)]\nuse phone_cards::{\n    cancel_card_reading, choose_card_photos, copy_card_list, prepare_card_reader, \
                     read_card_text,\n};";
        assert_eq!(MAIN.matches(mac).count(), 1);
        assert_eq!(MAIN.matches(phone).count(), 1);
        let ours = include_str!("phone_cards.rs");
        for (file, source) in [
            ("local_tools.rs", include_str!("local_tools.rs")),
            ("card_picker.rs", include_str!("card_picker.rs")),
        ] {
            for name in [
                "prepare_card_reader",
                "read_card_text",
                "cancel_card_reading",
                "choose_card_photos",
                "copy_card_list",
            ] {
                assert_eq!(handler.lines().filter(|l| l.trim() == format!("{name},")).count(), 1, "{name}");
                assert_eq!(handler.matches(name).count(), 1, "{name}");
                // The Mac's only on the Mac and the phone's only on a phone, so the two are never built together.
                let fun = |text: &str| text.find(&format!("pub async fn {name}(")).or(text.find(&format!("pub fn {name}(")));
                if let Some(at) = fun(source) {
                    assert!(source[..at].ends_with("#[cfg(desktop)]\n#[tauri::command]\n"), "{file} {name}");
                }
                let at = fun(ours).unwrap();
                assert!(ours[..at].ends_with("#[cfg(mobile)]\n#[tauri::command]\n"), "{name}");
            }
        }
        assert_eq!(include_str!("local_tools.rs").matches("#[cfg(desktop)]\n#[tauri::command]\n").count(), 3);
        assert_eq!(include_str!("card_picker.rs").matches("#[cfg(desktop)]\n#[tauri::command]\n").count(), 2);
        // The Mac's copy touches nothing: its page copies by itself (cards-page.tsx), and this answers unavailable.
        let picker = include_str!("card_picker.rs");
        let mac_copy = &picker[picker.find("pub fn copy_card_list(").unwrap()..];
        let mac_copy = &mac_copy[..mac_copy.find("\n}\n").unwrap()];
        assert_eq!(mac_copy, "pub fn copy_card_list(text: String) -> Result<(), CardCopyError> {\n    drop(text);\n    Err(CardCopyError::Unavailable)");
    }

    /// The page can't call the cards plugin: it declares no commands, so it has no permission a capability could
    /// grant, and no capability names it. That includes the sign-in sheet (`openSignInSheet`, 2026-12-10) and an iPhone's
    /// Safari where it has none (`openSignInPage`, review round 3), which Rust alone asks for (phone.rs), and the opener
    /// Android's sheet falls back to.
    #[test]
    fn the_page_is_granted_nothing_of_the_cards_plugin() {
        let build = include_str!("../plugins/cards/build.rs");
        assert!(build.contains("const COMMANDS: &[&str] = &[];"));
        assert!(!build.contains("global_api_script"));
        for capability in [
            include_str!("../capabilities/main.json"),
            include_str!("../capabilities/android-back.json"),
        ] {
            for named in ["cards", "sign-in", "SignIn", "sheet", "opener"] {
                assert!(!capability.contains(named), "{named}");
            }
        }
        // The sheet is asked for from Rust only (phone.rs): no command of the app's opens it.
        assert_eq!(MAIN.matches("openSignInSheet").count(), 0);
        assert_eq!(MAIN.matches("openSignInPage").count(), 0);
        assert_eq!(MAIN.matches("sign_in_sheet").count(), 1, "its module, declared once");
        assert!(!include_str!("sign_in_sheet.rs").contains("#[tauri::command]"));
    }

    /// The Mac is built without the plugin or this module, and its four commands are its own as before. Both phones
    /// get the plugin (slice 5 added the iPhone).
    #[test]
    fn the_mac_is_built_without_the_cards_plugin() {
        let cargo = include_str!("../Cargo.toml");
        assert_eq!(cargo.matches("tauri-plugin-ozzie-cards").count(), 1);
        let at = cargo.find("tauri-plugin-ozzie-cards").unwrap();
        let section = &cargo[cargo[..at].rfind("\n[").unwrap()..at];
        assert!(section.starts_with("\n[target.'cfg(any(target_os = \"android\", target_os = \"ios\"))'.dependencies]"));
        assert!(MAIN.contains("#[cfg(any(test, mobile))]\nmod phone_cards;"));
        let phone = include_str!("phone.rs");
        assert_eq!(phone.matches("tauri_plugin_ozzie_cards::init()").count(), 1);
        assert!(phone.contains(
            "    let builder = builder.plugin(tauri_plugin_opener::init());\n    let builder = builder.plugin(tauri_plugin_ozzie_cards::init());\n    builder\n"
        ));
        assert!(phone.contains("crate::phone_cards::manage(app);"));
    }
}

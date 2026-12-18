//! The sign-in sheet on a phone (2026-12-10, issue 76; docs/planning/mobile-basics.md, "The sign-in sheet"): Planning
//! Center's sign-in page opens in a system sheet over Ozzie instead of the phone's browser app. On an iPhone or iPad
//! (iOS 17.4 and later) it is Apple's ASWebAuthenticationSession, private (owner decision 2026-12-10: nothing of it is
//! kept for the next sign-in), which ends on the return address and hands it back; on Android a Custom Tab, whose return
//! still comes as the verified link MainActivity takes. Ozzie's phone plugin (plugins/cards, `openSignInSheet`) shows
//! it; Rust alone calls it (phone.rs), and no page is granted it.
//!
//! Each sheet is for one attempt: the sign-in's controller and the attempt it began (core
//! `AuthController::waiting_attempt`), and a ticket that tells the plugin's sheets apart (`next_ticket`). Its answer
//! reaches that attempt alone, and only while it still waits for its return (`act`): one cancelled, replaced by another
//! sign-in, run out of time or whose return is being checked is left as it is, and nothing of its sheet opens the
//! browser, hands a return over or ends anything (2026-12-10 review, findings 1, 2 and 4). An iPhone's sheet still
//! showing when its sign-in ends is closed by its ticket (`sheet_until_it_ends`).
//!
//! The phone is asked to open a page only while its attempt still waits, looked at just before it is asked, and nothing
//! is held while the phone opens it, so Cancel and another sign-in never wait for the phone (`Attempt::open`; review
//! round 3, which replaced round 2's turn). That leaves one narrow window, accepted (docs/planning/mobile-basics.md,
//! "The sign-in sheet"): an attempt stopped while its page is being handed over. An iPhone's sheet is then closed by its
//! ticket; Android's tab, or the browser, may still show, stale, and its return is refused by the state check of
//! whichever sign-in it reaches, which goes on waiting. An attempt is ended only by core's `end_waiting`, which leaves
//! one a return holds or has taken. Busy, from a return, means another return holds the sign-in, and that one decides.
//!
//! What is here runs on the Mac too, with a stand-in phone (`Phone`), so its rules are tested there; the Mac app is
//! built without it (main.rs `#[cfg(any(test, mobile))]`). The address the sheet opens is checked here before it is
//! asked for, and again by the plugin before it opens anything; the return it hands back goes through the same strict
//! path as a verified link (core `phone_return::hand_over`: the exact address, then the attempt's own state check),
//! never to the page, an event, a log or a file.
use ozzie_native_auth::oauth::{AuthController, AuthError, ConnectionStatus};
use ozzie_native_auth::phone_return;
use serde_json::json;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use zeroize::Zeroizing;

/// The longest address the sheet opens, in bytes. Planning Center's sign-in address is far shorter (its query holds
/// the client ID, the return address, the scopes, the state and the challenge).
pub const MAX_ADDRESS: usize = 4096;

/// Planning Center's sign-in page with its query, as core builds it (`AuthController::begin_with`), and nothing else:
/// the scheme, host and path are fixed, so no user, port or other host can come before the query.
const SIGN_IN_PAGE: &str = "https://api.planningcenteronline.com/oauth/authorize?";

/// The plugin's answer to `openSignInSheet`: `opened` (Android: the tab is up; its return comes as a verified link),
/// `returned` with the return address (an iPhone: the sheet ended on it), or `closed` (an iPhone: the person closed the
/// sheet, or Ozzie did, its sign-in being over). Refusals come as a code alone (`Native::run`): `unavailable` (no sheet
/// on this phone: today's way instead), `stale` (an iPhone: a sheet for a newer sign-in was asked for, or this one's was
/// closed, first), `invalid-input` or `failed`.
#[derive(serde::Deserialize)]
pub struct Answer {
    outcome: String,
    #[serde(default)]
    link: Option<String>,
}

/// What the plugin's answer says happened.
#[derive(PartialEq, Eq)]
pub enum Then {
    /// Android: the tab is open, and the sign-in waits for its return as a verified link (MainActivity).
    Wait,
    /// An iPhone: the sheet ended on the return address.
    HandOver(Zeroizing<String>),
    /// No sheet on this phone (an iPhone before iOS 17.4, one that couldn't start it, or one iOS ended before anyone
    /// could have seen it: SheetTickets.swift `SheetEnd`, review round 3; Android with nothing to open it): the sign-in
    /// page opens in the phone's browser as it did before the sheet (`Phone::browser`).
    Fallback,
    /// An iPhone: the sheet was closed before Planning Center returned.
    Closed,
    /// No usable answer: the sheet failed, refused, or came back with anything but the return address.
    Failed,
}

/// Never shows the return address: only which way a sign-in goes.
impl std::fmt::Debug for Then {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Then::Wait => "Wait",
            Then::HandOver(_) => "HandOver(..)",
            Then::Fallback => "Fallback",
            Then::Closed => "Closed",
            Then::Failed => "Failed",
        })
    }
}

/// The plugin's answer, as what happened. A return is handed over only when it is exactly the return address
/// (`phone_return::is_return_link`); anything else the sheet gives back, or an answer that isn't one of these, is a
/// failure rather than leaving the page waiting for nothing.
pub fn then(answer: Result<Answer, Option<String>>) -> Then {
    match answer {
        Ok(Answer { outcome, link }) => {
            let link = link.map(Zeroizing::new);
            match (outcome.as_str(), link) {
                ("opened", None) => Then::Wait,
                ("returned", Some(link)) if phone_return::is_return_link(&link) => Then::HandOver(link),
                ("closed", None) => Then::Closed,
                _ => Then::Failed,
            }
        }
        Err(Some(code)) if code == "unavailable" => Then::Fallback,
        Err(_) => Then::Failed,
    }
}

/// How the sheet went, in a word (debug builds note it: phone.rs `note_sheet`); never an address.
pub fn word(then: &Then) -> &'static str {
    match then {
        Then::Wait => "opened",
        Then::HandOver(_) => "returned",
        Then::Fallback => "no sheet",
        Then::Closed => "closed",
        Then::Failed => "failed",
    }
}

/// What an answer does to the attempt its sheet was opened for.
#[derive(PartialEq, Eq)]
pub enum Act {
    /// Nothing: the tab is open (Android), or the attempt is over already.
    Nothing,
    /// The return goes to the attempt's own controller (core `phone_return::hand_over`).
    HandOver(Zeroizing<String>),
    /// The page opens in the phone's browser, as before the sheet.
    Browser,
    /// The attempt ends: as Cancel ends it (None), or as a failure the page already says (core
    /// `AuthController::end_waiting`).
    End(Option<AuthError>),
}

/// Never shows the return address.
impl std::fmt::Debug for Act {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Act::Nothing => f.write_str("Nothing"),
            Act::HandOver(_) => f.write_str("HandOver(..)"),
            Act::Browser => f.write_str("Browser"),
            Act::End(problem) => write!(f, "End({problem:?})"),
        }
    }
}

/// What `then` does, while its attempt still `waiting` for its return, or nothing at all once it isn't: an answer for
/// a sign-in that is over never opens the browser, hands a return over or ends anything (it might be another's).
/// Closed by the person: ended as Cancel ends it. A failure: ended as one, in words the page already has.
pub fn act(then: Then, waiting: bool) -> Act {
    if !waiting {
        return Act::Nothing;
    }
    match then {
        Then::Wait => Act::Nothing,
        Then::HandOver(link) => Act::HandOver(link),
        Then::Fallback => Act::Browser,
        Then::Closed => Act::End(None),
        Then::Failed => Act::End(Some(AuthError::InvalidCallback)),
    }
}

/// Whether `url` is Planning Center's sign-in page as core builds it: exactly `SIGN_IN_PAGE` and a query, no longer
/// than `MAX_ADDRESS`, of printable ASCII only, with no fragment. Anything else is never asked of the sheet.
pub fn is_sign_in_page(url: &str) -> bool {
    url.len() <= MAX_ADDRESS
        && url
            .strip_prefix(SIGN_IN_PAGE)
            .is_some_and(|query| !query.is_empty() && query.bytes().all(plain))
}

/// A character an address here may hold after its fixed start: printable ASCII, and none that starts a fragment or
/// that a URL never holds unescaped.
fn plain(byte: u8) -> bool {
    byte.is_ascii_graphic() && !b"#\\\"<>^`{|}".contains(&byte)
}

/// How often an iPhone's showing sheet looks whether its attempt still waits (as main.rs `watch_sign_in` looks).
#[cfg(target_os = "ios")]
pub const CLOSE_EVERY: std::time::Duration = std::time::Duration::from_millis(250);

/// Tickets given out, the last first.
static TICKETS: AtomicU64 = AtomicU64::new(0);

/// A new ticket for a sheet, newer than every one before it: the plugin opens a sheet only for a ticket newer than any
/// it has opened or closed, and closes one by its ticket (SheetTickets.swift).
pub fn next_ticket() -> u64 {
    TICKETS.fetch_add(1, Ordering::SeqCst) + 1
}

/// What `openSignInSheet` is asked: the sign-in page and its ticket, with the debug check's widening always off.
pub fn ask(url: &str, ticket: u64) -> serde_json::Value {
    json!({ "url": url, "ticket": ticket, "loopback": false })
}

/// What `closeSignInSheet` is asked (an iPhone only: Android's tab can't be closed): the ticket of the sheet to close,
/// if it still shows.
#[cfg(any(test, target_os = "ios"))]
pub fn close(ticket: u64) -> serde_json::Value {
    json!({ "ticket": ticket })
}

/// What `openSignInPage` is asked (an iPhone with no sheet: review round 3, finding 3): the sign-in page alone, which the
/// plugin checks again before the phone's default browser is handed it.
#[cfg(any(test, target_os = "ios"))]
pub fn ask_browser(url: &str) -> serde_json::Value {
    json!({ "url": url })
}

/// The plugin's answer to `openSignInPage`, as whether the phone's default browser has the page: `opened` once iOS said
/// so, or once iOS hadn't said within a few seconds (SheetTickets.swift `BrowserAnswer`; the person can still Cancel).
/// Anything else, `failed` (iOS said nothing could open it) included, is that it didn't open.
#[cfg(any(test, target_os = "ios"))]
pub fn opened(answer: Result<Answer, Option<String>>) -> bool {
    matches!(answer, Ok(Answer { outcome, link: None }) if outcome == "opened")
}

/// Debug builds only, never a release (phone.rs `sheet_check`): whether `url` is a page on the phone itself,
/// `http://127.0.0.1:<port>/…` or `http://localhost:<port>/…`, for checking the sheet's way back without Planning
/// Center.
#[cfg(any(test, debug_assertions))]
pub fn is_loopback_page(url: &str) -> bool {
    if url.len() > MAX_ADDRESS {
        return false;
    }
    let Some(rest) = url
        .strip_prefix("http://127.0.0.1:")
        .or_else(|| url.strip_prefix("http://localhost:"))
    else {
        return false;
    };
    let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
    let (port, path) = rest.split_at(digits);
    (1..=5).contains(&digits)
        && port.parse::<u32>().is_ok_and(|port| (1..=65_535).contains(&port))
        && path.starts_with('/')
        && path.bytes().all(plain)
}

/// Debug builds only, never a release: what `openSignInSheet` is asked for the debug check, with the widening on (the
/// plugin honours it only in a debug build of its own), or nothing when `url` isn't a page on the phone itself.
#[cfg(any(test, debug_assertions))]
pub fn ask_loopback(url: &str, ticket: u64) -> Option<serde_json::Value> {
    is_loopback_page(url).then(|| json!({ "url": url, "ticket": ticket, "loopback": true }))
}

/// What the sheet needs of the phone (phone.rs: Ozzie's plugin, the opener and core's hand-over), so its rules run on
/// the Mac too, with a stand-in.
pub trait Phone: Sync {
    /// Asks the plugin for the sheet and waits for its answer: on an iPhone until the sheet ends, on Android until the
    /// tab is up.
    fn sheet(&self, ask: serde_json::Value) -> Then;
    /// An iPhone: closes the sheet for `ticket`, if it still shows.
    #[cfg(any(test, target_os = "ios"))]
    fn close(&self, ticket: u64);
    /// Opens the page in the phone's browser, as before the sheet. False when it wouldn't: on an iPhone, only when iOS
    /// said the browser couldn't (phone.rs, `opened`; review round 3, finding 3).
    fn browser(&self, page: &str) -> bool;
    /// Hands a return to its own attempt's controller (core `phone_return::hand_over`).
    fn hand_over(&self, auth: &AuthController, link: &str) -> Result<ConnectionStatus, AuthError>;
    /// Debug builds: how the sheet went, in a word (`word`, or "over" when it wasn't asked for).
    fn note(&self, word: &str);
}

/// The attempt one sheet is for: its sign-in's controller, the attempt that controller began (core
/// `AuthController::waiting_attempt`) and the sheet's ticket.
pub struct Attempt {
    pub auth: Arc<AuthController>,
    pub id: u64,
    pub ticket: u64,
}
impl Attempt {
    /// The attempt `auth` waits with now, with a new ticket for its sheet; None when it no longer waits (Cancel came
    /// first), and then there is nothing to open.
    pub fn of(auth: &Arc<AuthController>) -> Option<Attempt> {
        Some(Attempt {
            id: auth.waiting_attempt()?,
            auth: auth.clone(),
            ticket: next_ticket(),
        })
    }
    fn waiting(&self) -> bool {
        self.auth.is_waiting(self.id)
    }
    /// Hands the page to the phone with `open` only while this attempt still waits, looked at just before; None when it
    /// no longer waits, and nothing opens. Nothing is held while the phone opens it (review round 3, findings 1, 2 and
    /// 5): Cancel and another sign-in go on at once, even mid-way. One that stops this attempt just then leaves a page
    /// that may still show, stale (Android's tab, the browser; an iPhone's sheet is closed by its ticket), whose return
    /// any sign-in's state check refuses.
    fn open<T>(&self, open: impl FnOnce() -> T) -> Option<T> {
        self.waiting().then(open)
    }
    /// Ends this attempt where its return can't come (core `AuthController::end_waiting`): only while it still waits,
    /// never one a return holds or has taken. True when it ended it.
    pub fn end(&self, problem: Option<AuthError>) -> bool {
        self.auth.end_waiting(self.id, problem)
    }
}

/// An iPhone, on a thread of its own (the plugin answers only when the sheet ends; `sign_in` has already answered the
/// page): the sheet for `attempt`, asked for only while that attempt still waits, and its answer for that attempt
/// alone. Meanwhile, every `every`, whether the attempt still waits is looked at: once it doesn't (Cancel, another
/// sign-in, its five minutes) while the sheet shows, Ozzie closes the sheet by its ticket.
#[cfg(any(test, target_os = "ios"))]
pub fn sheet_until_it_ends(phone: &impl Phone, attempt: &Attempt, page: &str, every: std::time::Duration) {
    if !attempt.waiting() {
        phone.note("over");
        return;
    }
    let answered = std::sync::atomic::AtomicBool::new(false);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            while !answered.load(Ordering::SeqCst) {
                std::thread::sleep(every);
                if !answered.load(Ordering::SeqCst) && !attempt.waiting() {
                    phone.close(attempt.ticket);
                    return;
                }
            }
        });
        let then = phone.sheet(ask(page, attempt.ticket));
        answered.store(true, Ordering::SeqCst);
        phone.note(word(&then));
        match act(then, attempt.waiting()) {
            Act::Nothing => {}
            Act::HandOver(link) => hand_over(phone, attempt, &link),
            // Ozzie's own opener on an iPhone (phone.rs): false only when the phone said it couldn't (review round 3,
            // finding 3).
            Act::Browser => {
                if attempt.open(|| phone.browser(page)) == Some(false) {
                    attempt.end(Some(AuthError::InvalidCallback));
                }
            }
            Act::End(problem) => {
                attempt.end(problem);
            }
        }
    });
}

/// Android, in `sign_in` (which answers the page once this does): the tab for `attempt`, its answer at once, or where
/// there is no tab the browser, each asked for only while the attempt still waits (`Attempt::open`). Neither can be
/// closed once open: one whose attempt Cancel or another sign-in stopped while it was being handed over may still show,
/// stale; its return is refused, with no code exchanged, and ends no other sign-in (review round 3). False only when
/// nothing could open the page and that ended its attempt (`Attempt::end`): `sign_in` then says so, as on the Mac. A
/// return already held or being checked by then (the verified link came anyway) is left to its check, and the sign-in
/// goes on (review round 2, finding 3).
#[cfg(any(test, target_os = "android"))]
pub fn open_tab(phone: &impl Phone, attempt: &Attempt, page: &str) -> bool {
    let Some(then) = attempt.open(|| phone.sheet(ask(page, attempt.ticket))) else {
        phone.note("over");
        return true;
    };
    phone.note(word(&then));
    match act(then, attempt.waiting()) {
        // The tab is up, or the attempt is over.
        Act::Nothing => true,
        // Never from Android's tab, whose return comes as the verified link.
        Act::HandOver(link) => {
            hand_over(phone, attempt, &link);
            true
        }
        Act::Browser => attempt.open(|| phone.browser(page)) != Some(false) || !attempt.end(None),
        // As Cancel ends it: the page didn't open, which `sign_in` says.
        Act::End(_) => !attempt.end(None),
    }
}

/// A return to its own attempt. One that attempt refuses (not its state, no code) leaves it waiting, but its sheet has
/// closed, so nothing else can come: it ends as a failure, unless another return took it meanwhile (`Attempt::end`
/// leaves that one). One refused after its check began has ended already. Busy: another return holds the sign-in, and
/// core waited for it while the attempt still waited (phone_return.rs); that one took it, and its check decides (review
/// round 2, finding 1).
fn hand_over(phone: &impl Phone, attempt: &Attempt, link: &str) {
    match phone.hand_over(&attempt.auth, link) {
        Ok(_) | Err(AuthError::Busy) => {}
        Err(error) => {
            attempt.end(Some(error));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ozzie_native_auth::connections::{Connections, Purpose};
    use ozzie_native_auth::credentials::{CredentialStore, StoreError};
    use ozzie_native_auth::oauth::{
        ATTEMPT_LIFETIME_MS, ConnectionState, LOOPBACK_REDIRECT_URI, PHONE_REDIRECT_URI, Provider, Tokens,
    };
    use std::sync::atomic::AtomicU64;
    use std::sync::{Condvar, Mutex, mpsc};
    use std::time::Duration;

    const RETURN: &str = "https://ozzie.church/auth/callback/planning-center?code=fictional-code&state=fictional-state";
    const PAGE: &str = "https://api.planningcenteronline.com/oauth/authorize?client_id=fictional&state=fictional";

    fn answer(outcome: &str, link: Option<&str>) -> Result<Answer, Option<String>> {
        let mut value = json!({ "outcome": outcome });
        if let Some(link) = link {
            value["link"] = json!(link);
        }
        Ok(serde_json::from_value(value).unwrap())
    }

    #[test]
    fn each_answer_of_the_sheet_says_what_the_sign_in_does_next() {
        assert_eq!(then(answer("opened", None)), Then::Wait);
        assert_eq!(then(answer("returned", Some(RETURN))), Then::HandOver(Zeroizing::new(RETURN.to_owned())));
        assert_eq!(then(answer("closed", None)), Then::Closed);
        assert_eq!(then(Err(Some("unavailable".into()))), Then::Fallback);
        // The plugin couldn't show it after all, refused an address, or the sheet was for a sign-in that is over.
        for code in ["invalid-input", "failed", "stale", "busy", ""] {
            assert_eq!(then(Err(Some(code.into()))), Then::Failed, "{code}");
        }
        assert_eq!(then(Err(None)), Then::Failed);
    }

    #[test]
    fn only_the_exact_return_address_is_handed_over_and_anything_else_is_a_failure() {
        for link in [
            "https://ozzie.church/auth/callback/planning-center?code=fictional-code&state=fictional-state#more",
            "https://ozzie.church.example/auth/callback/planning-center?code=c&state=s",
            "http://ozzie.church/auth/callback/planning-center?code=c&state=s",
            "https://ozzie.church/auth/callback/other?code=c&state=s",
            "https://user@ozzie.church/auth/callback/planning-center?code=c&state=s",
            "ozzie://auth?code=c&state=s",
            "",
        ] {
            assert_eq!(then(answer("returned", Some(link))), Then::Failed, "{link}");
        }
        // A return without its address, an address with any other answer, or an answer nobody sends: ended, never
        // left waiting.
        assert_eq!(then(answer("returned", None)), Then::Failed);
        assert_eq!(then(answer("opened", Some(RETURN))), Then::Failed);
        assert_eq!(then(answer("closed", Some(RETURN))), Then::Failed);
        assert_eq!(then(answer("shown", None)), Then::Failed);
        assert!(serde_json::from_value::<Answer>(json!({ "link": RETURN })).is_err());
    }

    #[test]
    fn the_return_address_never_shows_in_what_the_sign_in_does_next() {
        let handed = then(answer("returned", Some(RETURN)));
        assert_eq!(format!("{handed:?}"), "HandOver(..)");
        assert_eq!(format!("{:?}", act(handed, true)), "HandOver(..)");
        assert_eq!(word(&then(answer("returned", Some(RETURN)))), "returned");
    }

    /// Findings 1 and 2 of the 2026-12-10 review, as a rule: an answer reaches only the attempt its sheet was opened
    /// for, and only while that attempt still waits. Once it is over (Cancel, another sign-in, its five minutes, its
    /// return being checked), no answer opens the browser, hands a return over, or ends anything.
    #[test]
    fn an_answer_does_anything_only_while_its_own_attempt_still_waits() {
        let every = || {
            [Then::Wait, Then::HandOver(Zeroizing::new(RETURN.to_owned())), Then::Fallback, Then::Closed, Then::Failed]
        };
        for then in every() {
            assert_eq!(act(then, false), Act::Nothing);
        }
        let [wait, hand, fallback, closed, failed] = every();
        assert_eq!(act(wait, true), Act::Nothing);
        assert_eq!(act(hand, true), Act::HandOver(Zeroizing::new(RETURN.to_owned())));
        assert_eq!(act(fallback, true), Act::Browser);
        // Closed by the person: as Cancel. Anything else: a failure the page already says.
        assert_eq!(act(closed, true), Act::End(None));
        assert_eq!(act(failed, true), Act::End(Some(AuthError::InvalidCallback)));
    }

    #[test]
    fn each_sheet_is_asked_for_with_a_newer_ticket() {
        let first = next_ticket();
        let second = next_ticket();
        assert!(first > 0 && second > first);
        assert_eq!(close(second), json!({ "ticket": second }));
    }

    #[test]
    fn the_sheet_opens_only_planning_centers_sign_in_page() {
        let page = "https://api.planningcenteronline.com/oauth/authorize?client_id=abc&redirect_uri=https%3A%2F%2Fozzie.church%2Fauth%2Fcallback%2Fplanning-center&response_type=code&scope=services+people&state=Zm9v-_&code_challenge=YmFy-_&code_challenge_method=S256";
        assert!(is_sign_in_page(page));
        for refused in [
            "https://api.planningcenteronline.com/oauth/authorize",
            "https://api.planningcenteronline.com/oauth/authorize?",
            "https://api.planningcenteronline.com/oauth/authorize?a=b#c",
            "https://api.planningcenteronline.com/oauth/authorize?a=b c",
            "https://api.planningcenteronline.com/oauth/authorize?a=\u{e9}",
            "https://api.planningcenteronline.com/oauth/authorize?a=<b>",
            "https://api.planningcenteronline.com:443/oauth/authorize?a=b",
            "https://user@api.planningcenteronline.com/oauth/authorize?a=b",
            "https://API.planningcenteronline.com/oauth/authorize?a=b",
            "https://api.planningcenteronline.com.example/oauth/authorize?a=b",
            "https://api.planningcenteronline.com/oauth/authorize/?a=b",
            "https://api.planningcenteronline.com/oauth/token?a=b",
            "http://api.planningcenteronline.com/oauth/authorize?a=b",
            "https://ozzie.church/auth/callback/planning-center?code=c&state=s",
            "http://127.0.0.1:8799/page",
            "",
        ] {
            assert!(!is_sign_in_page(refused), "{refused}");
        }
        let long = format!("{SIGN_IN_PAGE}{}", "a".repeat(MAX_ADDRESS - SIGN_IN_PAGE.len()));
        assert!(is_sign_in_page(&long));
        assert!(!is_sign_in_page(&format!("{long}a")));
    }

    #[test]
    fn core_builds_the_sign_in_page_the_sheet_opens() {
        let built = include_str!("../../../../core/native-auth/src/oauth.rs");
        assert!(built.contains("url::Url::parse(\"https://api.planningcenteronline.com/oauth/authorize\")"));
        assert!(built.contains("url.query_pairs_mut().extend_pairs(["));
    }

    #[test]
    fn a_sign_in_never_asks_the_sheet_for_anything_but_planning_center() {
        assert_eq!(ask("https://api.planningcenteronline.com/oauth/authorize?a=b", 7), json!({
            "url": "https://api.planningcenteronline.com/oauth/authorize?a=b",
            "ticket": 7,
            "loopback": false,
        }));
    }

    #[test]
    fn the_debug_check_opens_only_a_page_on_the_phone_itself() {
        for page in ["http://127.0.0.1:8799/page", "http://localhost:8799/page", "http://127.0.0.1:1/", "http://localhost:65535/a?b=c"] {
            assert!(is_loopback_page(page), "{page}");
            assert_eq!(ask_loopback(page, 3), Some(json!({ "url": page, "ticket": 3, "loopback": true })));
        }
        for refused in [
            "http://127.0.0.1/page",
            "http://127.0.0.1:/page",
            "http://127.0.0.1:0/page",
            "http://127.0.0.1:65536/page",
            "http://127.0.0.1:123456/page",
            "http://127.0.0.1:8799",
            "http://127.0.0.1:8799/page#a",
            "http://127.0.0.1:8799/a b",
            "http://127.0.0.1.example:8799/page",
            "http://user@127.0.0.1:8799/page",
            "https://127.0.0.1:8799/page",
            "http://10.0.2.2:8799/page",
            "http://[::1]:8799/page",
            "https://api.planningcenteronline.com/oauth/authorize?a=b",
            "",
        ] {
            assert!(!is_loopback_page(refused), "{refused}");
            assert_eq!(ask_loopback(refused, 3), None, "{refused}");
        }
        assert!(!is_loopback_page(&format!("http://127.0.0.1:8799/{}", "a".repeat(MAX_ADDRESS))));
        // A page on the phone itself is never Planning Center's sign-in page, so a sign-in can't ask for one.
        assert!(!is_sign_in_page("http://127.0.0.1:8799/page"));
    }

    /// The widening exists only where the debug check does: in a debug build (or these tests), never a release.
    #[test]
    fn the_debug_checks_widening_is_left_out_of_a_release_build() {
        let source = include_str!("sign_in_sheet.rs");
        let code = source.split("#[cfg(test)]\nmod tests {").next().unwrap();
        assert_eq!(code.matches("#[cfg(any(test, debug_assertions))]\npub fn ").count(), 2);
        for gated in ["pub fn is_loopback_page(", "pub fn ask_loopback("] {
            let at = code.find(gated).unwrap();
            assert!(code[..at].ends_with("#[cfg(any(test, debug_assertions))]\n"), "{gated}");
        }
        assert_eq!(code.matches("\"loopback\": true").count(), 1);
        assert!(code[code.find("pub fn ask_loopback(").unwrap()..].contains("\"loopback\": true"));
        assert_eq!(code.matches("\"loopback\": false").count(), 1);
    }

    // ---- The lifecycle, run: a real sign-in controller (core), a stand-in phone --------------------------------------

    /// One saved item, as the Keychain keeps Ozzie's. With a hold (the second field), the first write says it began,
    /// then waits to be let go (a sign-in's credential being saved, caught mid-way).
    #[derive(Default)]
    struct Store(Mutex<Option<Vec<u8>>>, Mutex<Option<(mpsc::Sender<()>, mpsc::Receiver<()>)>>);
    impl CredentialStore for Store {
        fn put(&self, _: &str, _: &str, value: &[u8]) -> Result<(), StoreError> {
            let hold = self.1.lock().unwrap().take();
            if let Some((began, release)) = hold {
                began.send(()).unwrap();
                // Bounded, so a failing test ends rather than waits for ever.
                release.recv_timeout(Duration::from_secs(10)).unwrap();
            }
            *self.0.lock().unwrap() = Some(value.to_vec());
            Ok(())
        }
        fn get(&self, _: &str, _: &str) -> Result<Option<Vec<u8>>, StoreError> {
            Ok(self.0.lock().unwrap().clone())
        }
        fn delete(&self, _: &str, _: &str) -> Result<(), StoreError> {
            *self.0.lock().unwrap() = None;
            Ok(())
        }
    }
    /// Planning Center: every code it is asked to exchange is kept. With a hold (the second field), each exchange says it
    /// began, then waits to be let go (a return being checked, caught mid-way).
    #[derive(Default)]
    struct Pco(Mutex<Vec<String>>, Mutex<Option<(mpsc::Sender<()>, mpsc::Receiver<()>)>>);
    impl Provider for Pco {
        fn exchange(&self, _: &str, code: &str, _: &str) -> Result<Tokens, AuthError> {
            self.0.lock().unwrap().push(code.to_owned());
            if let Some((began, release)) = self.1.lock().unwrap().as_ref() {
                began.send(()).unwrap();
                release.recv_timeout(Duration::from_secs(10)).unwrap();
            }
            Ok(Tokens {
                access_token: "fictional-access".into(),
                refresh_token: Some("fictional-refresh".into()),
                token_type: "bearer".into(),
                expires_in: 7200,
            })
        }
        fn organization(&self, _: &str) -> Result<String, AuthError> {
            Ok("1001".into())
        }
        fn refresh(&self, _: &str, _: &str) -> Result<Tokens, AuthError> {
            Err(AuthError::ProviderFailure)
        }
        fn revoke(&self, _: &str, _: &str, _: &str) -> Result<(), AuthError> {
            Ok(())
        }
    }
    struct Church {
        now: Arc<AtomicU64>,
        pco: Arc<Pco>,
        store: Arc<Store>,
        connections: Arc<Connections>,
    }
    fn church() -> Church {
        church_with(Pco::default())
    }
    /// A church whose Keychain holds the first credential write until the test lets it go: what it is told as the write
    /// begins, and how to let it go.
    fn saving_church() -> (Church, mpsc::Receiver<()>, mpsc::Sender<()>) {
        let ((began, beginning), (releasing, release)) = (mpsc::channel(), mpsc::channel());
        let church = church_with(Pco::default());
        *church.store.1.lock().unwrap() = Some((began, release));
        (church, beginning, releasing)
    }
    /// A church whose Planning Center holds each exchange until the test lets it go: what it is told as one begins, and
    /// how to let it go.
    fn holding_church() -> (Church, mpsc::Receiver<()>, mpsc::Sender<()>) {
        let ((began, beginning), (releasing, release)) = (mpsc::channel(), mpsc::channel());
        (church_with(Pco(Mutex::default(), Mutex::new(Some((began, release))))), beginning, releasing)
    }
    fn church_with(pco: Pco) -> Church {
        let now = Arc::new(AtomicU64::new(1_000));
        let pco = Arc::new(pco);
        let store = Arc::new(Store::default());
        let (clock, provider) = (now.clone(), pco.clone());
        let connections = Arc::new(Connections::new(
            "local:",
            None,
            store.clone(),
            Box::new(move || Ok(provider.clone() as Arc<dyn Provider>)),
            Box::new(move || {
                let clock = clock.clone();
                Ok(Arc::new(move || clock.load(Ordering::SeqCst)) as Arc<dyn Fn() -> u64 + Send + Sync>)
            }),
        ));
        Church { now, pco, store, connections }
    }
    impl Church {
        /// A sign-in begun as the app's `sign_in` begins one (it replaces any before it), with its sheet's attempt, and
        /// the state Planning Center would return with.
        fn sign_in(&self) -> (Attempt, String) {
            let auth = self
                .connections
                .prepare("fictional-client".into(), "1001".into(), true, Purpose::SignIn)
                .unwrap();
            let url = auth.begin().unwrap();
            let state = url.split("&state=").nth(1).unwrap().split('&').next().unwrap().to_owned();
            (Attempt::of(&auth).unwrap(), state)
        }
        /// The page's Cancel, as main.rs `Consumer::stop` stops the sign-in under way.
        fn cancel(&self) {
            self.connections.stop_current();
        }
    }
    fn state(attempt: &Attempt) -> ConnectionState {
        attempt.auth.status().unwrap().state
    }

    /// The phone, standing in: the plugin answers `answer` (run with what it was asked for, so a test can act while the
    /// sheet shows), or, when that gives nothing, holds the sheet open until Ozzie closes it and then answers `closed`, as
    /// SignInSheet.swift does. The browser opens when `opens`; a return is handed over through the Mac's own loopback
    /// (the phone's address is the Mac's refusal, core phone_return.rs), so the attempt's own state check runs.
    struct Phone {
        answer: Box<dyn Fn(&serde_json::Value) -> Option<Then> + Send + Sync>,
        opens: bool,
        /// Run as the browser is handed the page, before it answers (a test acts while the page is being opened).
        opening: Mutex<Option<Box<dyn FnOnce() + Send>>>,
        /// The hand-over answers that another return holds the sign-in (core's `Busy`), as phone_return.rs answers once
        /// that return has taken the attempt.
        busy: bool,
        asked: Mutex<Vec<serde_json::Value>>,
        closed: (Mutex<Vec<u64>>, Condvar),
        browser: Mutex<Vec<String>>,
        handed: Mutex<Vec<String>>,
        notes: Mutex<Vec<String>>,
    }
    fn stand_in(answer: impl Fn(&serde_json::Value) -> Option<Then> + Send + Sync + 'static) -> Phone {
        Phone {
            answer: Box::new(answer),
            opens: true,
            opening: Mutex::default(),
            busy: false,
            asked: Mutex::default(),
            closed: (Mutex::default(), Condvar::new()),
            browser: Mutex::default(),
            handed: Mutex::default(),
            notes: Mutex::default(),
        }
    }
    impl super::Phone for Phone {
        fn sheet(&self, ask: serde_json::Value) -> Then {
            self.asked.lock().unwrap().push(ask.clone());
            if let Some(then) = (self.answer)(&ask) {
                return then;
            }
            let (closed, signal) = &self.closed;
            let (closed, waited) = signal
                .wait_timeout_while(closed.lock().unwrap(), Duration::from_secs(20), |closed| closed.is_empty())
                .unwrap();
            assert!(!waited.timed_out(), "the sheet was never closed");
            assert_eq!(closed.as_slice(), [ask["ticket"].as_u64().unwrap()]);
            Then::Closed
        }
        fn close(&self, ticket: u64) {
            let (closed, signal) = &self.closed;
            closed.lock().unwrap().push(ticket);
            signal.notify_all();
        }
        fn browser(&self, page: &str) -> bool {
            self.browser.lock().unwrap().push(page.to_owned());
            let opening = self.opening.lock().unwrap().take();
            if let Some(opening) = opening {
                opening();
            }
            self.opens
        }
        fn hand_over(&self, auth: &AuthController, link: &str) -> Result<ConnectionStatus, AuthError> {
            self.handed.lock().unwrap().push(link.to_owned());
            if self.busy {
                return Err(AuthError::Busy);
            }
            auth.callback(&link.replace(PHONE_REDIRECT_URI, LOOPBACK_REDIRECT_URI))
        }
        fn note(&self, word: &str) {
            self.notes.lock().unwrap().push(word.to_owned());
        }
    }
    const EVERY: Duration = Duration::from_millis(5);
    fn returned(state: &str) -> Then {
        Then::HandOver(Zeroizing::new(format!("{PHONE_REDIRECT_URI}?code=fictional-code&state={state}")))
    }

    #[test]
    fn an_iphones_sheet_closed_by_the_person_ends_its_sign_in_as_cancel_does() {
        let church = church();
        let (attempt, _) = church.sign_in();
        let phone = stand_in(|_| Some(Then::Closed));
        sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
        assert_eq!(*phone.asked.lock().unwrap(), [ask(PAGE, attempt.ticket)]);
        assert_eq!(state(&attempt), ConnectionState::Cancelled);
        assert_eq!(attempt.auth.status().unwrap().problem, None);
        assert_eq!(*phone.notes.lock().unwrap(), ["closed"]);
        // It ended by itself: Ozzie had nothing to close.
        assert!(phone.closed.0.lock().unwrap().is_empty());
    }

    #[test]
    fn an_iphones_sheet_that_failed_ends_its_sign_in_as_a_failure_the_page_already_says() {
        let church = church();
        let (attempt, _) = church.sign_in();
        sheet_until_it_ends(&stand_in(|_| Some(Then::Failed)), &attempt, PAGE, EVERY);
        assert_eq!(state(&attempt), ConnectionState::Failed);
        assert_eq!(attempt.auth.status().unwrap().problem, Some(AuthError::InvalidCallback));
    }

    #[test]
    fn an_iphones_return_goes_to_its_own_sign_in_and_connects() {
        let church = church();
        let (attempt, state_) = church.sign_in();
        let phone = stand_in(move |_| Some(returned(&state_)));
        sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
        assert_eq!(state(&attempt), ConnectionState::Connected);
        assert_eq!(*church.pco.0.lock().unwrap(), ["fictional-code"]);
        assert_eq!(phone.handed.lock().unwrap().len(), 1);
    }

    /// Finding 4: the sheet came back on the return address, but with a state that isn't its sign-in's own. The
    /// sign-in refuses it as before (nothing exchanged), and, the sheet being closed, ends as a failure rather than
    /// waiting five minutes for a return that can't come.
    #[test]
    fn a_return_its_sign_in_refused_ends_that_sign_in_as_a_failure() {
        let church = church();
        let (attempt, _) = church.sign_in();
        let phone = stand_in(|_| Some(returned("fictional-other-state")));
        sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
        assert_eq!(phone.handed.lock().unwrap().len(), 1);
        assert!(church.pco.0.lock().unwrap().is_empty());
        assert_eq!(state(&attempt), ConnectionState::Failed);
        assert_eq!(attempt.auth.status().unwrap().problem, Some(AuthError::StateMismatch));
    }

    /// Finding 2: Cancel came before the sheet was asked for (the worker hadn't run yet). Nothing is shown.
    #[test]
    fn a_sign_in_cancelled_before_its_sheet_was_asked_for_shows_nothing() {
        let church = church();
        let (attempt, _) = church.sign_in();
        attempt.auth.cancel();
        let phone = stand_in(|_| Some(Then::Wait));
        sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
        assert!(phone.asked.lock().unwrap().is_empty());
        assert_eq!(*phone.notes.lock().unwrap(), ["over"]);
        assert_eq!(state(&attempt), ConnectionState::Cancelled);
        // Nor on Android.
        let phone = phone_answering(Then::Wait);
        assert!(open_tab(&phone, &attempt, PAGE));
        assert!(phone.asked.lock().unwrap().is_empty());
    }

    /// Finding 2: no sheet on this phone, but by the time the plugin said so the sign-in was cancelled. The browser
    /// isn't opened for it.
    #[test]
    fn no_browser_opens_for_a_sign_in_cancelled_while_the_phone_answered() {
        let church = church();
        let (attempt, _) = church.sign_in();
        let auth = attempt.auth.clone();
        let phone = stand_in(move |_| {
            auth.cancel();
            Some(Then::Fallback)
        });
        sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
        assert!(phone.browser.lock().unwrap().is_empty());
        assert_eq!(state(&attempt), ConnectionState::Cancelled);
        // Android's tab the same: told there's no tab, after Cancel, it opens nothing and the sign-in isn't refused.
        let (attempt, _) = church.sign_in();
        let auth = attempt.auth.clone();
        let phone = stand_in(move |_| {
            auth.cancel();
            Some(Then::Fallback)
        });
        assert!(open_tab(&phone, &attempt, PAGE));
        assert!(phone.browser.lock().unwrap().is_empty());
    }

    #[test]
    fn with_no_sheet_the_page_opens_in_the_browser_while_its_sign_in_waits() {
        let church = church();
        let (attempt, _) = church.sign_in();
        let phone = stand_in(|_| Some(Then::Fallback));
        sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
        assert_eq!(*phone.browser.lock().unwrap(), [PAGE]);
        assert_eq!(state(&attempt), ConnectionState::Waiting);
        // Nothing could open it: the sign-in ends, as a failure.
        let (attempt, _) = church.sign_in();
        let mut nowhere = phone_answering(Then::Fallback);
        nowhere.opens = false;
        sheet_until_it_ends(&nowhere, &attempt, PAGE, EVERY);
        assert_eq!(state(&attempt), ConnectionState::Failed);
        // Android: the browser's answer is the sign-in's (false: nothing could open the page, which ended its attempt,
        // and `sign_in` says so).
        let (attempt, _) = church.sign_in();
        assert!(open_tab(&phone_answering(Then::Fallback), &attempt, PAGE));
        let (attempt, _) = church.sign_in();
        let mut nowhere = phone_answering(Then::Fallback);
        nowhere.opens = false;
        assert!(!open_tab(&nowhere, &attempt, PAGE));
        assert_eq!(state(&attempt), ConnectionState::Cancelled);
    }

    /// Expired, then the sheet's late answer: whatever it says, the sign-in reads as having run out of time, nothing
    /// is opened, handed over or ended.
    #[test]
    fn a_late_answer_after_the_five_minutes_changes_nothing() {
        for late in [Then::Closed, Then::Failed, Then::Fallback, returned("any")] {
            let church = church();
            let (attempt, state_) = church.sign_in();
            let late = match late {
                Then::HandOver(_) => returned(&state_),
                other => other,
            };
            let (now, late) = (church.now.clone(), Mutex::new(Some(late)));
            let phone = stand_in(move |_| {
                now.fetch_add(ATTEMPT_LIFETIME_MS, Ordering::SeqCst);
                late.lock().unwrap().take()
            });
            sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
            assert_eq!(state(&attempt), ConnectionState::Expired);
            assert!(phone.browser.lock().unwrap().is_empty());
            assert!(phone.handed.lock().unwrap().is_empty());
            assert!(church.pco.0.lock().unwrap().is_empty());
        }
    }

    /// Finding 1: sign-in A's sheet shows when sign-in B replaces A (B begins; A is stopped). A's sheet then closes,
    /// fails or returns: B is untouched, still waiting for its own return, which still connects.
    #[test]
    fn a_replaced_sign_ins_sheet_never_touches_the_sign_in_that_replaced_it() {
        for late in [Then::Closed, Then::Failed, Then::Fallback, returned("a")] {
            let church = Arc::new(church());
            let (a, a_state) = church.sign_in();
            let late = match late {
                Then::HandOver(_) => returned(&a_state),
                other => other,
            };
            let (b, late) = (Arc::new(Mutex::new(None)), Mutex::new(Some(late)));
            let (replacing, replaced) = (church.clone(), b.clone());
            let phone = stand_in(move |_| {
                *replaced.lock().unwrap() = Some(replacing.sign_in());
                late.lock().unwrap().take()
            });
            sheet_until_it_ends(&phone, &a, PAGE, EVERY);
            let (b, b_state) = b.lock().unwrap().take().unwrap();
            assert!(Arc::ptr_eq(&church.connections.current().unwrap(), &b.auth));
            assert_eq!(state(&b), ConnectionState::Waiting);
            assert!(b.auth.is_waiting(b.id));
            assert!(phone.browser.lock().unwrap().is_empty());
            assert!(phone.handed.lock().unwrap().is_empty());
            assert!(church.pco.0.lock().unwrap().is_empty());
            // A's own state is what replacing it left: stopped.
            assert_eq!(state(&a), ConnectionState::Cancelled);
            let b_link = format!("{LOOPBACK_REDIRECT_URI}?code=fictional-code&state={b_state}");
            assert_eq!(b.auth.callback(&b_link).unwrap().state, ConnectionState::Connected);
        }
    }

    /// Finding 2: the sign-in ends while its sheet shows (Cancel, here; another sign-in or its five minutes the same).
    /// Ozzie closes that sheet, by its ticket, and its answer then does nothing more.
    #[test]
    fn a_sheet_whose_sign_in_ended_is_closed_by_ozzie() {
        let church = church();
        let (attempt, _) = church.sign_in();
        let phone = stand_in(|_| None);
        std::thread::scope(|scope| {
            let showing = scope.spawn(|| sheet_until_it_ends(&phone, &attempt, PAGE, EVERY));
            while phone.asked.lock().unwrap().is_empty() {
                std::thread::sleep(EVERY);
            }
            // The page's Cancel.
            attempt.auth.cancel();
            showing.join().unwrap();
        });
        assert_eq!(*phone.closed.0.lock().unwrap(), [attempt.ticket]);
        assert_eq!(state(&attempt), ConnectionState::Cancelled);
        assert_eq!(attempt.auth.status().unwrap().problem, None);
        assert_eq!(*phone.notes.lock().unwrap(), ["closed"]);
        // Its five minutes, the same.
        let (attempt, _) = church.sign_in();
        let phone = stand_in(|_| None);
        std::thread::scope(|scope| {
            let showing = scope.spawn(|| sheet_until_it_ends(&phone, &attempt, PAGE, EVERY));
            while phone.asked.lock().unwrap().is_empty() {
                std::thread::sleep(EVERY);
            }
            church.now.fetch_add(ATTEMPT_LIFETIME_MS, Ordering::SeqCst);
            showing.join().unwrap();
        });
        assert_eq!(*phone.closed.0.lock().unwrap(), [attempt.ticket]);
        assert_eq!(state(&attempt), ConnectionState::Expired);
    }

    /// Android's tab answers once it is up; the sign-in then waits for the verified link. A tab that couldn't open ends
    /// its own attempt, as Cancel ends it, and `sign_in` says the page didn't open, as on the Mac (review round 2,
    /// finding 3: never Cancel's stop of whatever sign-in is current).
    #[test]
    fn androids_tab_answers_at_once_and_its_refusal_is_the_sign_ins() {
        let church = church();
        let (attempt, _) = church.sign_in();
        let phone = phone_answering(Then::Wait);
        assert!(open_tab(&phone, &attempt, PAGE));
        assert_eq!(*phone.asked.lock().unwrap(), [ask(PAGE, attempt.ticket)]);
        assert_eq!(state(&attempt), ConnectionState::Waiting);
        assert_eq!(*phone.notes.lock().unwrap(), ["opened"]);
        for refused in [Then::Failed, Then::Closed] {
            let (attempt, _) = church.sign_in();
            assert!(!open_tab(&phone_answering(refused), &attempt, PAGE));
            assert_eq!(state(&attempt), ConnectionState::Cancelled);
            assert_eq!(attempt.auth.status().unwrap().problem, None);
        }
    }

    fn phone_answering(then: Then) -> Phone {
        let then = Mutex::new(Some(then));
        stand_in(move |_| then.lock().unwrap().take())
    }

    // ---- Review round 2 (2026-12-10): findings 1, 2 and 3 -------------------------------------------------------------

    /// A page the phone is being handed, held there until the test lets it open: what the test is told as it is being
    /// handed over, how to let it open, and the hold itself (run by the stand-in as it is handed the page).
    fn handing_over() -> (mpsc::Receiver<()>, mpsc::Sender<()>, Box<dyn FnOnce() + Send>) {
        let ((opening, being_opened), (let_open, opened)) = (mpsc::channel(), mpsc::channel::<()>());
        let hold = Box::new(move || {
            opening.send(()).unwrap();
            // Bounded, so a failing test ends rather than waits for ever.
            opened.recv_timeout(Duration::from_secs(10)).unwrap();
        });
        (being_opened, let_open, hold)
    }

    /// Round 2, finding 1: the sheet handed back its return, but another return (the verified link, carrying the same
    /// one) holds the sign-in: core answers that it is busy. That is no refusal by this attempt, so nothing is ended: the
    /// other return's check decides. Then for real, with the verified return's exchange under way.
    #[test]
    fn a_sheets_return_that_finds_the_sign_in_busy_with_another_return_ends_nothing() {
        let church = church();
        let (attempt, state_) = church.sign_in();
        let mut phone = stand_in(move |_| Some(returned(&state_)));
        phone.busy = true;
        sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
        assert_eq!(phone.handed.lock().unwrap().len(), 1);
        assert_eq!(state(&attempt), ConnectionState::Waiting);
        assert!(attempt.auth.is_waiting(attempt.id));

        let (church, beginning, releasing) = holding_church();
        let (attempt, state_) = church.sign_in();
        let link = format!("{LOOPBACK_REDIRECT_URI}?code=fictional-code&state={state_}");
        std::thread::scope(|scope| {
            let verified = scope.spawn(|| attempt.auth.callback(&link));
            beginning.recv().unwrap();
            let phone = stand_in(move |_| Some(returned(&state_)));
            sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
            assert_eq!(attempt.auth.status_or_busy().unwrap().state, ConnectionState::Checking);
            releasing.send(()).unwrap();
            assert_eq!(verified.join().unwrap().unwrap().state, ConnectionState::Connected);
        });
        assert_eq!(state(&attempt), ConnectionState::Connected);
        assert_eq!(*church.pco.0.lock().unwrap(), ["fictional-code"]);
    }

    // ---- Review round 3 (2026-12-10): no turn; the acceptance boundary, and what a stale page can't do -----------------

    /// Waits up to five seconds for `done`, looking every 10 ms: true once it holds.
    fn soon(done: impl Fn() -> bool) -> bool {
        let started = std::time::Instant::now();
        while started.elapsed() < Duration::from_secs(5) {
            if done() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        done()
    }
    /// Runs `f` on a thread of its own and tells, on the channel returned, once it has finished.
    fn finishing<'s>(
        scope: &'s std::thread::Scope<'s, '_>,
        f: impl FnOnce() + Send + 's,
    ) -> mpsc::Receiver<()> {
        let (finished, finishes) = mpsc::channel();
        scope.spawn(move || {
            f();
            let _ = finished.send(());
        });
        finishes
    }

    /// Round 3, findings 1, 2 and 5: nothing is held while a page is handed to the phone. The attempt is looked at just
    /// before the phone is asked, and Cancel never waits for the phone: pressed while an iPhone without its sheet is
    /// handing the page to the default browser, it returns at once and stops the sign-in. That page may still open,
    /// stale. What it can do is nothing: its return carries this attempt's state, which the sign-in now current (a
    /// newer one) refuses, exchanging nothing and leaving that sign-in waiting, to connect with its own return.
    #[test]
    fn cancel_while_the_browser_is_being_handed_the_page_returns_at_once_and_the_stale_page_changes_nothing() {
        let church = church();
        let (attempt, old_state) = church.sign_in();
        let phone = stand_in(|_| Some(Then::Fallback));
        let (being_opened, let_open, hold) = handing_over();
        *phone.opening.lock().unwrap() = Some(hold);
        std::thread::scope(|scope| {
            let showing = scope.spawn(|| sheet_until_it_ends(&phone, &attempt, PAGE, EVERY));
            being_opened.recv().unwrap();
            let cancelled = finishing(scope, || church.cancel());
            // Returned while the page is still being handed over.
            assert!(cancelled.recv_timeout(Duration::from_secs(5)).is_ok(), "Cancel waited for the phone");
            assert!(!attempt.auth.is_waiting(attempt.id));
            let_open.send(()).unwrap();
            showing.join().unwrap();
        });
        // The page was asked for once; the sign-in reads as cancelled, not failed.
        assert_eq!(*phone.browser.lock().unwrap(), [PAGE]);
        assert_eq!(state(&attempt), ConnectionState::Cancelled);
        stale_return_changes_nothing(&church, &old_state);
    }

    /// The stale page's return, as Ozzie would take it (a verified link goes to the sign-in current then: phone.rs
    /// `take_link`), against a newer sign-in: refused by that sign-in's own state check, nothing exchanged or saved, and
    /// that sign-in still waiting, then connecting with its own return.
    fn stale_return_changes_nothing(church: &Church, old_state: &str) {
        let (newer, newer_state) = church.sign_in();
        let stale = format!("{LOOPBACK_REDIRECT_URI}?code=fictional-stale-code&state={old_state}");
        assert_eq!(newer.auth.callback(&stale).err(), Some(AuthError::StateMismatch));
        assert!(newer.auth.is_waiting(newer.id));
        assert!(church.pco.0.lock().unwrap().is_empty());
        assert!(church.store.0.lock().unwrap().is_none());
        let own = format!("{LOOPBACK_REDIRECT_URI}?code=fictional-code&state={newer_state}");
        assert_eq!(newer.auth.callback(&own).unwrap().state, ConnectionState::Connected);
        assert_eq!(*church.pco.0.lock().unwrap(), ["fictional-code"]);
    }

    /// The same on Android, whose tab and browser can't be closed once open: Cancel, and another sign-in, pressed while
    /// the tab is being handed over, each return at once. The tab still opens, stale; its return is refused and ends
    /// nothing else.
    #[test]
    fn androids_tab_being_handed_over_never_holds_up_cancel_or_another_sign_in() {
        let church = church();
        let (attempt, old_state) = church.sign_in();
        let (being_opened, let_open, hold) = handing_over();
        let hold = Mutex::new(Some(hold));
        let phone = stand_in(move |_| {
            (hold.lock().unwrap().take().unwrap())();
            Some(Then::Wait)
        });
        std::thread::scope(|scope| {
            let tab = scope.spawn(|| open_tab(&phone, &attempt, PAGE));
            being_opened.recv().unwrap();
            let cancelled = finishing(scope, || church.cancel());
            assert!(cancelled.recv_timeout(Duration::from_secs(5)).is_ok(), "Cancel waited for the phone");
            let (replaced, replacing) = mpsc::channel();
            let church = &church;
            scope.spawn(move || replaced.send(church.sign_in().0.id).unwrap());
            assert!(replacing.recv_timeout(Duration::from_secs(5)).is_ok(), "another sign-in waited for the phone");
            let_open.send(()).unwrap();
            assert!(tab.join().unwrap());
        });
        assert_eq!(phone.asked.lock().unwrap().len(), 1);
        assert_eq!(state(&attempt), ConnectionState::Cancelled);
        stale_return_changes_nothing(&church, &old_state);
    }

    /// Round 3, finding 3: an iPhone with no sheet opens the page in the default browser through Ozzie's own plugin
    /// (`openSignInPage`), which answers once iOS says whether the browser has it, or after a few seconds as opened
    /// (SheetTickets.swift `BrowserAnswer`): only `opened` is opened. `failed` (iOS couldn't), a refusal, a missing
    /// plugin, or anything else is that it didn't open, which ends that sign-in's own attempt as a failure the page
    /// already words, and never the sign-in that replaced it while the browser was being asked.
    #[test]
    fn an_iphones_browser_counts_as_open_only_when_ios_said_so_and_its_failure_ends_its_own_attempt() {
        assert!(opened(answer("opened", None)));
        for not in [
            answer("opened", Some(RETURN)),
            answer("returned", Some(RETURN)),
            answer("closed", None),
            answer("", None),
            Err(Some("failed".into())),
            Err(Some("invalid-input".into())),
            Err(Some("unavailable".into())),
            Err(None),
        ] {
            assert!(!opened(not));
        }
        assert_eq!(ask_browser(PAGE), json!({ "url": PAGE }));
        // Failed: its own attempt ends as a failure.
        let church = church();
        let (attempt, _) = church.sign_in();
        let mut phone = phone_answering(Then::Fallback);
        phone.opens = false;
        sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
        assert_eq!(state(&attempt), ConnectionState::Failed);
        assert_eq!(attempt.auth.status().unwrap().problem, Some(AuthError::InvalidCallback));
        // Failed after another sign-in replaced it while the browser was being asked: that one goes on waiting.
        let (attempt, _) = church.sign_in();
        let newer = Arc::new(Mutex::new(None));
        let mut phone = phone_answering(Then::Fallback);
        phone.opens = false;
        let (replacing, church_) = (newer.clone(), Arc::new(church));
        let church = church_.clone();
        *phone.opening.lock().unwrap() = Some(Box::new(move || *replacing.lock().unwrap() = Some(church_.sign_in().0)));
        sheet_until_it_ends(&phone, &attempt, PAGE, EVERY);
        let newer = newer.lock().unwrap().take().unwrap();
        assert!(newer.auth.is_waiting(newer.id));
        assert!(Arc::ptr_eq(&church.connections.current().unwrap(), &newer.auth));
        assert_eq!(state(&attempt), ConnectionState::Cancelled);
    }

    /// Round 3, finding 1: the verified return's credential is being written (core holds the sign-in's own state through
    /// that write, oauth.rs) when Android's tab is asked for. Looking whether the attempt waits takes that state, so the
    /// tab waits for the write; nothing of it holds up Cancel, which reaches the sign-in before the write is let go, as
    /// it always did. Once the write ends, it is undone (core's compensation: nothing saved), the sign-in reads as
    /// cancelled, and no tab opens for it.
    #[test]
    fn cancel_during_a_credential_write_reaches_the_sign_in_while_its_tab_waits_to_be_asked_for() {
        let (church, writing, let_write) = saving_church();
        let (attempt, state_) = church.sign_in();
        let link = format!("{LOOPBACK_REDIRECT_URI}?code=fictional-code&state={state_}");
        let phone = stand_in(|_| Some(Then::Wait));
        std::thread::scope(|scope| {
            let verified = scope.spawn(|| attempt.auth.callback(&link));
            writing.recv_timeout(Duration::from_secs(5)).unwrap();
            let tab = scope.spawn(|| open_tab(&phone, &attempt, PAGE));
            let cancelled = finishing(scope, || church.cancel());
            assert!(soon(|| attempt.auth.is_cancelled()), "Cancel never reached the sign-in during the write");
            let_write.send(()).unwrap();
            assert!(cancelled.recv_timeout(Duration::from_secs(5)).is_ok());
            assert_eq!(verified.join().unwrap().err(), Some(AuthError::Cancelled));
            assert!(tab.join().unwrap());
        });
        assert_eq!(state(&attempt), ConnectionState::Cancelled);
        assert!(church.store.0.lock().unwrap().is_none());
        assert!(phone.asked.lock().unwrap().is_empty());
    }

    /// Round 2, finding 3: Android's page couldn't open (no tab, and the browser wouldn't). That ends this sign-in's own
    /// attempt (core `end_waiting`), so `sign_in` only says so, never stopping whatever sign-in is current. A return
    /// already being checked by then (the verified link came anyway) is left to its check, and the sign-in goes on.
    #[test]
    fn androids_page_that_couldnt_open_ends_its_own_attempt_and_never_a_return_being_checked() {
        let (church, beginning, releasing) = holding_church();
        let (attempt, state_) = church.sign_in();
        let (auth, link) = (attempt.auth.clone(), format!("{LOOPBACK_REDIRECT_URI}?code=fictional-code&state={state_}"));
        let (verifying, verified) = mpsc::channel();
        let mut nowhere = phone_answering(Then::Fallback);
        nowhere.opens = false;
        // The verified link comes while the browser is being asked, and its exchange is under way when it answers.
        *nowhere.opening.lock().unwrap() = Some(Box::new(move || {
            std::thread::spawn(move || verifying.send(auth.callback(&link)).unwrap());
            beginning.recv_timeout(Duration::from_secs(10)).unwrap();
        }));
        assert!(open_tab(&nowhere, &attempt, PAGE));
        assert_eq!(attempt.auth.status_or_busy().unwrap().state, ConnectionState::Checking);
        releasing.send(()).unwrap();
        assert_eq!(verified.recv_timeout(Duration::from_secs(10)).unwrap().unwrap().state, ConnectionState::Connected);
        assert_eq!(state(&attempt), ConnectionState::Connected);
        assert_eq!(*church.pco.0.lock().unwrap(), ["fictional-code"]);
    }
}

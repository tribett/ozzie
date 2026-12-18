//! Ozzie on iPhone and Android (issue 76; docs/planning/mobile-basics.md): the way back from Planning Center's sign-in
//! on a phone. A phone has no loopback receiver (callback.rs). Planning Center sends the browser to
//! `oauth::PHONE_REDIRECT_URI` on ozzie.church instead, and the phone opens Ozzie for that one address through a
//! verified link (iOS Universal Links, Android App Links): ozzie.church's own `.well-known` files name Ozzie's phone app
//! and that path alone, so no other app can claim it, as any app could claim a custom scheme. The link arrives here
//! whole and goes through the same checks the Mac's loopback callback does (`AuthController::callback`): the exact
//! address, no fragment, no repeated name, the state the attempt started with, a code of a sane length. A link that
//! fails any of them changes nothing and exchanges no code.
use crate::oauth::{AuthController, AuthError, ConnectionStatus, PHONE_REDIRECT_URI, REDIRECT_URI};

/// The longest return link taken, as the loopback callback's limit.
const MAX_LINK: usize = 8192;

/// Whether `link` is the sign-in return and nothing else: `https://ozzie.church/auth/callback/planning-center` exactly
/// (that spelling, no port, no user, no other path), then an optional query, with no fragment.
pub fn is_return_link(link: &str) -> bool {
    if link.len() > MAX_LINK || link.contains('#') {
        return false;
    }
    let Some(rest) = link.strip_prefix(PHONE_REDIRECT_URI) else {
        return false;
    };
    if !(rest.is_empty() || rest.starts_with('?')) {
        return false;
    }
    // The prefix alone already fixes all of this; the parser agreeing is the second lock.
    url::Url::parse(link).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str() == Some("ozzie.church")
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
            && url.path() == "/auth/callback/planning-center"
            && url.fragment().is_none()
    })
}

/// Hands a link the phone opened Ozzie with to the sign-in waiting for it. Only a phone build signs in through this
/// address (`oauth::REDIRECT_URI` is `PHONE_REDIRECT_URI` there); on the Mac the loopback is the only way back, and a
/// link is refused (`InvalidCallback`) whatever it holds.
pub fn hand_over(auth: &AuthController, link: &str) -> Result<ConnectionStatus, AuthError> {
    if REDIRECT_URI != PHONE_REDIRECT_URI {
        return Err(AuthError::InvalidCallback);
    }
    return_to(auth, link)
}

/// `hand_over` on any build: off the phone only the tests use it.
///
/// A phone's return can come twice at once, by the sheet and by the verified link, and a closing sheet's end can hold the
/// sign-in for a moment too (`AuthController::end_waiting`). A return that finds the sign-in held by another while an
/// attempt still waits isn't refused for it: it waits for that one, then is checked as any return is. One that finds the
/// attempt already taken is told the sign-in is busy, at once: the return that took it decides (review round 2,
/// finding 1).
pub(crate) fn return_to(auth: &AuthController, link: &str) -> Result<ConnectionStatus, AuthError> {
    if !is_return_link(link) {
        return Err(AuthError::InvalidCallback);
    }
    loop {
        match auth.callback_at(link, PHONE_REDIRECT_URI) {
            Err(AuthError::Busy) if auth.waiting_attempt().is_some() => {
                std::thread::sleep(crate::oauth::HELD_AGAIN)
            }
            outcome => return outcome,
        }
    }
}

#[cfg(test)]
#[path = "phone_return_tests.rs"]
mod tests;

//! The phone's sign-in return (phone_return.rs), on the Mac with fakes: fictional codes, states and organizations only;
//! the store and Planning Center are stand-ins that count what they were asked.
use super::*;
use crate::credentials::{CredentialStore, StoreError};
use crate::oauth::{Binding, ConnectionState, LOOPBACK_REDIRECT_URI, Provider, Tokens};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Default)]
struct Store(Mutex<Option<Vec<u8>>>);
impl CredentialStore for Store {
    fn put(&self, _: &str, _: &str, value: &[u8]) -> Result<(), StoreError> {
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

/// Planning Center: every code exchanged is kept.
#[derive(Default)]
struct Pco(Mutex<Vec<String>>, AtomicUsize);
impl Provider for Pco {
    fn exchange(&self, _: &str, code: &str, _: &str) -> Result<Tokens, AuthError> {
        self.0.lock().unwrap().push(code.to_owned());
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
        self.1.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
}

struct Fixture {
    auth: AuthController,
    store: Arc<Store>,
    pco: Arc<Pco>,
}
fn fixture() -> Fixture {
    let store = Arc::new(Store::default());
    let pco = Arc::new(Pco::default());
    let auth = AuthController::new(
        Binding {
            workspace: "local:1001".into(),
            organization: "1001".into(),
            client_id: "fictional-client".into(),
        },
        store.clone(),
        pco.clone(),
        Arc::new(|| 0),
    )
    .unwrap();
    Fixture { auth, store, pco }
}
/// A sign-in started: the state it is waiting for.
fn started(f: &Fixture) -> String {
    let url = url::Url::parse(&f.auth.begin().unwrap()).unwrap();
    url.query_pairs()
        .find(|(k, _)| k == "state")
        .map(|(_, v)| v.into_owned())
        .unwrap()
}
fn link(query: &str) -> String {
    format!("{PHONE_REDIRECT_URI}?{query}")
}

#[test]
fn the_return_address_is_the_one_ozzie_church_serves() {
    assert_eq!(
        PHONE_REDIRECT_URI,
        "https://ozzie.church/auth/callback/planning-center"
    );
    // The website's sign-in link (`/auth/callback`) is a different address: it never opens the app.
    assert!(!is_return_link("https://ozzie.church/auth/callback?code=fictional&state=fictional"));
}

#[test]
fn takes_the_return_address_with_or_without_a_query() {
    assert!(is_return_link(PHONE_REDIRECT_URI));
    assert!(is_return_link(&link("code=fictional-code&state=fictional-state")));
    assert!(is_return_link(&link("error=access_denied&state=fictional-state")));
}

#[test]
fn refuses_every_lookalike() {
    for bad in [
        "http://ozzie.church/auth/callback/planning-center?code=c&state=s",
        "https://ozzie.church:443/auth/callback/planning-center?code=c&state=s",
        "https://ozzie.church:8443/auth/callback/planning-center?code=c&state=s",
        "https://user@ozzie.church/auth/callback/planning-center?code=c&state=s",
        "https://ozzie.church.example/auth/callback/planning-center?code=c&state=s",
        "https://www.ozzie.church/auth/callback/planning-center?code=c&state=s",
        "https://OZZIE.church/auth/callback/planning-center?code=c&state=s",
        "https://ozzie.church/auth/callback/planning-center/?code=c&state=s",
        "https://ozzie.church/auth/callback/planning-centerx?code=c&state=s",
        "https://ozzie.church/auth/callback/planning-center/../x?code=c&state=s",
        "https://ozzie.church/auth/callback/planning-center#code=c&state=s",
        "https://ozzie.church/auth/callback/planning-center?code=c&state=s#x",
        "ozzie://auth/callback/planning-center?code=c&state=s",
        "church.ozzie.app://auth/callback/planning-center?code=c&state=s",
        "http://127.0.0.1:42819/oauth/callback?code=c&state=s",
        "",
    ] {
        assert!(!is_return_link(bad), "{bad}");
    }
    let long = link(&format!("code={}&state=s", "c".repeat(8192)));
    assert!(!is_return_link(&long));
}

/// ozzie.church's return page offers "Go back to Ozzie" on Android: the return address with nothing after it (web
/// `lib/site.ts` `ANDROID_BACK_TO_OZZIE`). It brings Ozzie forward and leaves a sign-in waiting as it was.
#[test]
fn the_bare_return_address_leaves_a_waiting_sign_in_as_it_was() {
    let f = fixture();
    let state = started(&f);
    assert_eq!(return_to(&f.auth, PHONE_REDIRECT_URI).err(), Some(AuthError::StateMismatch));
    assert!(f.pco.0.lock().unwrap().is_empty());
    let status = return_to(&f.auth, &link(&format!("code=fictional-code&state={state}"))).unwrap();
    assert_eq!(status.state, ConnectionState::Connected);
}

#[test]
fn a_link_that_is_not_the_return_changes_nothing() {
    let f = fixture();
    let state = started(&f);
    let wrong = format!("https://ozzie.church/auth/callback?code=fictional-code&state={state}");
    assert_eq!(return_to(&f.auth, &wrong).err(), Some(AuthError::InvalidCallback));
    assert!(f.pco.0.lock().unwrap().is_empty());
    // Still waiting: the right link still connects.
    let status = return_to(&f.auth, &link(&format!("code=fictional-code&state={state}"))).unwrap();
    assert_eq!(status.state, ConnectionState::Connected);
}

#[test]
fn a_state_that_is_not_the_attempts_exchanges_no_code_and_saves_nothing() {
    let f = fixture();
    let state = started(&f);
    for other in ["fictional-other-state", "", &state[..state.len() - 1]] {
        assert_eq!(
            return_to(&f.auth, &link(&format!("code=fictional-code&state={other}"))).err(),
            Some(AuthError::StateMismatch),
            "{other:?}"
        );
    }
    assert_eq!(
        return_to(&f.auth, &link("code=fictional-code")).err(),
        Some(AuthError::StateMismatch)
    );
    // A state given twice is no answer at all.
    assert_eq!(
        return_to(&f.auth, &link(&format!("code=fictional-code&state={state}&state={state}"))).err(),
        Some(AuthError::InvalidCallback)
    );
    assert!(f.pco.0.lock().unwrap().is_empty());
    assert!(f.store.0.lock().unwrap().is_none());
    assert!(f.auth.callback_waiting().unwrap());
}

#[test]
fn with_no_sign_in_waiting_a_link_is_a_mismatch() {
    let f = fixture();
    assert_eq!(
        return_to(&f.auth, &link("code=fictional-code&state=fictional-state")).err(),
        Some(AuthError::StateMismatch)
    );
    assert!(f.pco.0.lock().unwrap().is_empty());
}

#[test]
fn the_attempts_own_state_exchanges_its_code_once_and_connects() {
    let f = fixture();
    let state = started(&f);
    let status = return_to(&f.auth, &link(&format!("code=fictional-code&state={state}"))).unwrap();
    assert_eq!(status.state, ConnectionState::Connected);
    assert_eq!(*f.pco.0.lock().unwrap(), ["fictional-code"]);
    assert!(f.store.0.lock().unwrap().is_some());
    // The same link again: the attempt is over.
    assert_eq!(
        return_to(&f.auth, &link(&format!("code=fictional-code&state={state}"))).err(),
        Some(AuthError::StateMismatch)
    );
    assert_eq!(f.pco.0.lock().unwrap().len(), 1);
}

#[test]
fn a_refusal_in_the_browser_ends_the_attempt_and_saves_nothing() {
    let f = fixture();
    let state = started(&f);
    assert_eq!(
        return_to(&f.auth, &link(&format!("error=access_denied&state={state}"))).err(),
        Some(AuthError::Denied)
    );
    assert!(f.pco.0.lock().unwrap().is_empty());
    assert!(f.store.0.lock().unwrap().is_none());
}

#[test]
fn on_the_mac_a_phone_link_is_refused_and_the_loopback_stays_the_way_back() {
    // This build is the Mac's (or the tests'): the loopback is the return address and no link signs in.
    assert_eq!(REDIRECT_URI, LOOPBACK_REDIRECT_URI);
    let f = fixture();
    let state = started(&f);
    assert_eq!(
        hand_over(&f.auth, &link(&format!("code=fictional-code&state={state}"))).err(),
        Some(AuthError::InvalidCallback)
    );
    // Nor does the loopback take the phone's address, or the phone's path take the loopback's.
    assert_eq!(
        f.auth.callback(&link(&format!("code=fictional-code&state={state}"))).err(),
        Some(AuthError::InvalidCallback)
    );
    assert_eq!(
        return_to(&f.auth, &format!("{LOOPBACK_REDIRECT_URI}?code=fictional-code&state={state}")).err(),
        Some(AuthError::InvalidCallback)
    );
    assert!(f.pco.0.lock().unwrap().is_empty());
    let status = f
        .auth
        .callback(&format!("{LOOPBACK_REDIRECT_URI}?code=fictional-code&state={state}"))
        .unwrap();
    assert_eq!(status.state, ConnectionState::Connected);
}

// ---- A sign-in that ends where its return can't come any more (2026-12-10 review, findings 1, 2 and 4) ----------------
// A phone's sign-in sheet answers on its own thread, after the sign-in started: it may close, fail, or hand back a
// return its attempt refuses. It then ends that one attempt alone (`end_waiting`), and only while it still waits for its
// return: never one replaced by another sign-in, never one whose return is already being checked, never one that ran out
// of time, never one stopped another way. Each order below is forced, not timed.

/// A clock the test moves.
fn clock() -> (Arc<std::sync::atomic::AtomicU64>, Arc<dyn Fn() -> u64 + Send + Sync>) {
    let now = Arc::new(std::sync::atomic::AtomicU64::new(1_000));
    let read = now.clone();
    (now, Arc::new(move || read.load(Ordering::SeqCst)))
}
fn controller(pco: Arc<dyn Provider>, now: Arc<dyn Fn() -> u64 + Send + Sync>) -> AuthController {
    AuthController::new(
        Binding {
            workspace: "local:1001".into(),
            organization: "1001".into(),
            client_id: "fictional-client".into(),
        },
        Arc::new(Store::default()),
        pco,
        now,
    )
    .unwrap()
}
fn state_of(url: &str) -> String {
    url::Url::parse(url)
        .unwrap()
        .query_pairs()
        .find(|(k, _)| k == "state")
        .map(|(_, v)| v.into_owned())
        .unwrap()
}

#[test]
fn a_sheet_that_closed_ends_its_own_attempt_as_cancel_does() {
    let f = fixture();
    let state = started(&f);
    let attempt = f.auth.waiting_attempt().unwrap();
    assert!(f.auth.is_waiting(attempt));
    assert!(f.auth.end_waiting(attempt, None));
    let status = f.auth.status().unwrap();
    assert_eq!(status.state, ConnectionState::Cancelled);
    assert_eq!(status.problem, None);
    assert!(!f.auth.is_waiting(attempt));
    assert_eq!(f.auth.waiting_attempt(), None);
    // Its return, had it come after all, exchanges nothing.
    assert_eq!(
        return_to(&f.auth, &link(&format!("code=fictional-code&state={state}"))).err(),
        Some(AuthError::StateMismatch)
    );
    assert!(f.pco.0.lock().unwrap().is_empty());
    // Once only.
    assert!(!f.auth.end_waiting(attempt, None));
}

#[test]
fn a_sheet_that_failed_ends_its_own_attempt_as_a_failure_the_page_already_says() {
    let f = fixture();
    started(&f);
    let attempt = f.auth.waiting_attempt().unwrap();
    assert!(f.auth.end_waiting(attempt, Some(AuthError::InvalidCallback)));
    let status = f.auth.status().unwrap();
    assert_eq!(status.state, ConnectionState::Failed);
    assert_eq!(status.problem, Some(AuthError::InvalidCallback));
    assert!(f.pco.0.lock().unwrap().is_empty());
    assert!(f.store.0.lock().unwrap().is_none());
}

/// Finding 4: a return with the attempt's address but a state that isn't its own is refused, as before, and leaves the
/// attempt waiting; the sheet that handed it back has closed, so it then ends that attempt as a failure rather than
/// leaving the page waiting five minutes for a return that can't come.
#[test]
fn a_return_its_attempt_refused_leaves_it_waiting_for_the_sheet_to_end_it() {
    let f = fixture();
    let state = started(&f);
    let attempt = f.auth.waiting_attempt().unwrap();
    for refused in ["code=fictional-code&state=fictional-other-state".to_owned(), "code=fictional-code".to_owned(),
        format!("code=fictional-code&state={state}&state={state}")]
    {
        let error = return_to(&f.auth, &link(&refused)).unwrap_err();
        assert!(matches!(error, AuthError::StateMismatch | AuthError::InvalidCallback), "{refused}");
        assert!(f.auth.is_waiting(attempt), "{refused}");
    }
    assert!(f.auth.end_waiting(attempt, Some(AuthError::StateMismatch)));
    assert_eq!(f.auth.status().unwrap().state, ConnectionState::Failed);
    assert_eq!(f.auth.status().unwrap().problem, Some(AuthError::StateMismatch));
    assert!(f.pco.0.lock().unwrap().is_empty());
}

/// Planning Center, held at the exchange until the test lets it answer: a return being checked, caught mid-way.
struct Held {
    entered: Mutex<std::sync::mpsc::Sender<()>>,
    release: Mutex<std::sync::mpsc::Receiver<()>>,
    codes: Mutex<Vec<String>>,
}
impl Provider for Held {
    fn exchange(&self, _: &str, code: &str, _: &str) -> Result<Tokens, AuthError> {
        self.codes.lock().unwrap().push(code.to_owned());
        self.entered.lock().unwrap().send(()).unwrap();
        self.release.lock().unwrap().recv().unwrap();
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

/// Finding 1, the second order: the verified return took the attempt for checking (its exchange is under way) before
/// the closing sheet's end came. The end changes nothing, and the return goes on to connect.
#[test]
fn a_return_already_being_checked_is_never_ended_by_a_closing_sheet() {
    let (entered, entering) = std::sync::mpsc::channel();
    let (releasing, release) = std::sync::mpsc::channel();
    let pco = Arc::new(Held { entered: Mutex::new(entered), release: Mutex::new(release), codes: Mutex::default() });
    let (_, now) = clock();
    let auth = Arc::new(controller(pco.clone(), now));
    let state = state_of(&auth.begin().unwrap());
    let attempt = auth.waiting_attempt().unwrap();
    let returning = {
        let auth = auth.clone();
        std::thread::spawn(move || return_to(&auth, &link(&format!("code=fictional-code&state={state}"))))
    };
    entering.recv().unwrap();
    assert_eq!(auth.status_or_busy().unwrap().state, ConnectionState::Checking);
    assert!(!auth.is_waiting(attempt));
    assert!(!auth.end_waiting(attempt, None));
    assert!(!auth.end_waiting(attempt, Some(AuthError::InvalidCallback)));
    releasing.send(()).unwrap();
    assert_eq!(returning.join().unwrap().unwrap().state, ConnectionState::Connected);
    assert_eq!(auth.status().unwrap().state, ConnectionState::Connected);
    assert_eq!(*pco.codes.lock().unwrap(), ["fictional-code"]);
}

/// The other order: the sheet's end came first, so the return that follows is refused and nothing is exchanged.
#[test]
fn a_return_after_its_sheet_ended_the_attempt_exchanges_nothing() {
    let f = fixture();
    let state = started(&f);
    let attempt = f.auth.waiting_attempt().unwrap();
    assert!(f.auth.end_waiting(attempt, None));
    assert_eq!(
        return_to(&f.auth, &link(&format!("code=fictional-code&state={state}"))).err(),
        Some(AuthError::StateMismatch)
    );
    assert!(f.pco.0.lock().unwrap().is_empty());
    assert_eq!(f.auth.status().unwrap().state, ConnectionState::Cancelled);
}

/// Expired, then the sheet's late answer: the attempt reads as run out of time, never as closed or failed.
#[test]
fn an_attempt_that_ran_out_of_time_stays_expired_whatever_its_sheet_says_after() {
    let (now, read) = clock();
    let auth = controller(Arc::new(Pco::default()), read);
    auth.begin().unwrap();
    let attempt = auth.waiting_attempt().unwrap();
    now.fetch_add(crate::oauth::ATTEMPT_LIFETIME_MS, Ordering::SeqCst);
    assert!(!auth.is_waiting(attempt));
    assert_eq!(auth.waiting_attempt(), None);
    assert!(!auth.end_waiting(attempt, None));
    assert!(!auth.end_waiting(attempt, Some(AuthError::InvalidCallback)));
    assert_eq!(auth.status().unwrap().state, ConnectionState::Expired);
}

/// Cancel (the page's own), or anything else that stopped the controller, came first: the sheet's end is no longer
/// for anything waiting.
#[test]
fn an_attempt_stopped_another_way_is_left_as_it_ended() {
    let f = fixture();
    started(&f);
    let attempt = f.auth.waiting_attempt().unwrap();
    f.auth.cancel();
    assert!(!f.auth.is_waiting(attempt));
    assert!(!f.auth.end_waiting(attempt, Some(AuthError::InvalidCallback)));
    assert_eq!(f.auth.status().unwrap().state, ConnectionState::Cancelled);
    assert_eq!(f.auth.status().unwrap().problem, None);

    let g = fixture();
    started(&g);
    let attempt = g.auth.waiting_attempt().unwrap();
    g.auth.interrupt();
    assert!(!g.auth.is_waiting(attempt));
    assert!(!g.auth.end_waiting(attempt, None));
}

/// An attempt is one `begin`: a newer one on the same controller is never ended by the older one's sheet.
#[test]
fn an_older_attempts_end_never_ends_a_newer_one() {
    let f = fixture();
    started(&f);
    let older = f.auth.waiting_attempt().unwrap();
    let state = started(&f);
    let newer = f.auth.waiting_attempt().unwrap();
    assert_ne!(older, newer);
    assert!(!f.auth.is_waiting(older));
    assert!(!f.auth.end_waiting(older, None));
    assert!(f.auth.is_waiting(newer));
    assert_eq!(f.auth.status().unwrap().state, ConnectionState::Waiting);
    let status = return_to(&f.auth, &link(&format!("code=fictional-code&state={state}"))).unwrap();
    assert_eq!(status.state, ConnectionState::Connected);
}

/// With no sign-in begun, nothing waits.
#[test]
fn before_a_sign_in_begins_no_attempt_waits() {
    let f = fixture();
    assert_eq!(f.auth.waiting_attempt(), None);
    assert!(!f.auth.is_waiting(0));
    assert!(!f.auth.end_waiting(0, None));
    assert_eq!(f.auth.status().unwrap().state, ConnectionState::Disconnected);
}

/// Finding 1, the first order: sign-in A's sheet is still open (or its worker is about to end A) when sign-in B
/// replaces A. A's end, coming after, ends nothing of B's: B still waits, and its return still connects. And the
/// other way round, A ended first, B starts as any sign-in does.
#[test]
fn a_replaced_sign_ins_sheet_never_ends_the_sign_in_that_replaced_it() {
    use crate::connections::{Connections, Purpose};
    let connections = Connections::new(
        "local:",
        None,
        Arc::new(Store::default()),
        Box::new(|| Ok(Arc::new(Pco::default()) as Arc<dyn Provider>)),
        Box::new(|| Ok(Arc::new(|| 1_000_u64) as Arc<dyn Fn() -> u64 + Send + Sync>)),
    );
    let sign_in = || {
        let auth = connections
            .prepare("fictional-client".into(), "1001".into(), true, Purpose::SignIn)
            .unwrap();
        let state = state_of(&auth.begin().unwrap());
        let attempt = auth.waiting_attempt().unwrap();
        (auth, state, attempt)
    };
    let (a, _, a_attempt) = sign_in();
    let (b, b_state, b_attempt) = sign_in();
    assert!(Arc::ptr_eq(&connections.current().unwrap(), &b));
    // A was stopped as B replaced it.
    assert!(!a.is_waiting(a_attempt));
    assert!(!a.end_waiting(a_attempt, None));
    assert!(!a.end_waiting(a_attempt, Some(AuthError::InvalidCallback)));
    assert!(b.is_waiting(b_attempt));
    assert_eq!(b.status().unwrap().state, ConnectionState::Waiting);
    assert!(Arc::ptr_eq(&connections.current().unwrap(), &b));
    let status = return_to(&b, &link(&format!("code=fictional-code&state={b_state}"))).unwrap();
    assert_eq!(status.state, ConnectionState::Connected);

    // A's sheet ended A before B began: B is a sign-in like any other.
    let (c, _, c_attempt) = sign_in();
    assert!(c.end_waiting(c_attempt, None));
    let (d, d_state, d_attempt) = sign_in();
    assert!(d.is_waiting(d_attempt));
    assert!(!c.end_waiting(c_attempt, None));
    let status = return_to(&d, &link(&format!("code=fictional-code&state={d_state}"))).unwrap();
    assert_eq!(status.state, ConnectionState::Connected);
}

// ---- Holding the sign-in (2026-12-10 review round 2, findings 1 and 3) ------------------------------------------------
// A return takes this controller's one operation before it reads the link and takes the attempt for checking
// (`callback_at`); between the two the attempt still reads as waiting. An end that came then would take the attempt from
// under that return, and neither would connect. So an end waits for whatever holds the sign-in, then decides; and a return
// that finds it held by another waits for that one while the attempt still waits. Each order below is forced, not timed:
// the test holds the operation itself, as a return does, for as long as it needs.

/// Long enough for a thread that would go on to have gone on.
const SETTLE: std::time::Duration = std::time::Duration::from_millis(100);

fn held() -> (Arc<Held>, std::sync::mpsc::Receiver<()>, std::sync::mpsc::Sender<()>) {
    let (entered, entering) = std::sync::mpsc::channel();
    let (releasing, release) = std::sync::mpsc::channel();
    (Arc::new(Held { entered: Mutex::new(entered), release: Mutex::new(release), codes: Mutex::default() }), entering, releasing)
}

/// Finding 1 (round 2): a return holds the sign-in (it has the operation, it hasn't taken the attempt yet) when the
/// closing sheet's end comes. The end waits; the return then takes the attempt, and the end leaves it: it connects.
#[test]
fn an_end_that_comes_while_a_return_holds_the_sign_in_leaves_the_attempt_that_return_takes() {
    let (pco, entering, releasing) = held();
    let (_, now) = clock();
    let auth = controller(pco.clone(), now);
    let state = state_of(&auth.begin().unwrap());
    let attempt = auth.waiting_attempt().unwrap();
    let holding = auth.operation_for_test().unwrap();
    let link = link(&format!("code=fictional-code&state={state}"));
    std::thread::scope(|scope| {
        let ending = scope.spawn(|| auth.end_waiting(attempt, None));
        std::thread::sleep(SETTLE);
        assert!(!ending.is_finished());
        assert!(auth.is_waiting(attempt));
        assert_eq!(auth.status().unwrap().state, ConnectionState::Waiting);
        // The return goes on with the operation it holds: it takes the attempt, and its exchange is held.
        let returning = scope.spawn(|| auth.callback_holding(holding, &link, PHONE_REDIRECT_URI));
        entering.recv().unwrap();
        assert!(!ending.join().unwrap());
        assert_eq!(auth.status_or_busy().unwrap().state, ConnectionState::Checking);
        releasing.send(()).unwrap();
        assert_eq!(returning.join().unwrap().unwrap().state, ConnectionState::Connected);
    });
    assert_eq!(auth.status().unwrap().state, ConnectionState::Connected);
    assert_eq!(*pco.codes.lock().unwrap(), ["fictional-code"]);
}

/// The other way it goes: the return that held the sign-in was refused (not this attempt's state) and let go. The end,
/// having waited, ends the attempt, which no return can reach now its sheet has closed.
#[test]
fn an_end_that_waited_for_a_refused_return_then_ends_the_attempt() {
    let f = fixture();
    started(&f);
    let attempt = f.auth.waiting_attempt().unwrap();
    let holding = f.auth.operation_for_test().unwrap();
    std::thread::scope(|scope| {
        let ending = scope.spawn(|| f.auth.end_waiting(attempt, Some(AuthError::InvalidCallback)));
        std::thread::sleep(SETTLE);
        assert!(!ending.is_finished());
        let refused = f.auth.callback_holding(holding, &link("code=fictional-code&state=fictional-other"), PHONE_REDIRECT_URI);
        assert_eq!(refused.err(), Some(AuthError::StateMismatch));
        assert!(ending.join().unwrap());
    });
    assert_eq!(f.auth.status().unwrap().state, ConnectionState::Failed);
    assert_eq!(f.auth.status().unwrap().problem, Some(AuthError::InvalidCallback));
    assert!(f.pco.0.lock().unwrap().is_empty());
}

/// Finding 1 (round 2), the return's side: a return that finds the sign-in held by another (the same return, by the
/// sheet and by the verified link at once) isn't refused for it. While the attempt still waits it waits too, then is
/// checked as any return is. One that finds the attempt already taken is told the sign-in is busy, at once: the return
/// that took it decides, and nothing is exchanged twice.
#[test]
fn a_return_that_finds_the_sign_in_held_by_another_waits_while_the_attempt_waits() {
    let f = fixture();
    let state = started(&f);
    let holding = f.auth.operation_for_test().unwrap();
    let returned = link(&format!("code=fictional-code&state={state}"));
    std::thread::scope(|scope| {
        let returning = scope.spawn(|| return_to(&f.auth, &returned));
        std::thread::sleep(SETTLE);
        assert!(!returning.is_finished());
        drop(holding);
        assert_eq!(returning.join().unwrap().unwrap().state, ConnectionState::Connected);
    });
    assert_eq!(*f.pco.0.lock().unwrap(), ["fictional-code"]);

    let (pco, entering, releasing) = held();
    let (_, now) = clock();
    let auth = controller(pco.clone(), now);
    let state = state_of(&auth.begin().unwrap());
    let link = link(&format!("code=fictional-code&state={state}"));
    std::thread::scope(|scope| {
        let first = scope.spawn(|| return_to(&auth, &link));
        entering.recv().unwrap();
        assert_eq!(return_to(&auth, &link).err(), Some(AuthError::Busy));
        releasing.send(()).unwrap();
        assert_eq!(first.join().unwrap().unwrap().state, ConnectionState::Connected);
    });
    assert_eq!(*pco.codes.lock().unwrap(), ["fictional-code"]);
}

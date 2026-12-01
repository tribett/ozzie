use ozzie_native_auth::credentials::{CredentialStore, StoreError};
use ozzie_native_auth::oauth::*;
use std::sync::{Arc, Mutex};

#[derive(Default)]
struct MemoryStore(Mutex<std::collections::HashMap<String, Vec<u8>>>);
impl CredentialStore for MemoryStore {
    fn put(&self, w: &str, o: &str, value: &[u8]) -> Result<(), StoreError> {
        self.0
            .lock()
            .unwrap()
            .insert(format!("{w}:{o}"), value.to_vec());
        Ok(())
    }
    fn get(&self, w: &str, o: &str) -> Result<Option<Vec<u8>>, StoreError> {
        Ok(self.0.lock().unwrap().get(&format!("{w}:{o}")).cloned())
    }
    fn delete(&self, w: &str, o: &str) -> Result<(), StoreError> {
        self.0.lock().unwrap().remove(&format!("{w}:{o}"));
        Ok(())
    }
    /// Every saved (workspace, organization), as `MacKeychain` lists them from attributes.
    fn accounts(&self) -> Result<Vec<(String, String)>, StoreError> {
        Ok(self
            .0
            .lock()
            .unwrap()
            .keys()
            .filter_map(|key| key.rsplit_once(':'))
            .map(|(w, o)| (w.to_string(), o.to_string()))
            .collect())
    }
}
struct FictionalProvider;
impl Provider for FictionalProvider {
    fn exchange(&self, _: &str, _: &str, verifier: &str) -> Result<Tokens, AuthError> {
        assert_eq!(verifier.len(), 43);
        Ok(Tokens {
            access_token: "fictional-native-access".into(),
            refresh_token: Some("fictional-native-refresh".into()),
            token_type: "bearer".into(),
            expires_in: 7200,
        })
    }
    fn organization(&self, _: &str) -> Result<String, AuthError> {
        Ok("1001".into())
    }
    fn refresh(&self, _: &str, _: &str) -> Result<Tokens, AuthError> {
        Ok(Tokens {
            access_token: "fictional-refreshed-access".into(),
            refresh_token: Some("fictional-refreshed-refresh".into()),
            token_type: "bearer".into(),
            expires_in: 7200,
        })
    }
    fn revoke(&self, _: &str, _: &str, _: &str) -> Result<(), AuthError> {
        Ok(())
    }
}
fn controller(store: Arc<MemoryStore>) -> AuthController {
    AuthController::new(
        Binding {
            workspace: "fictional-workspace".into(),
            organization: "1001".into(),
            client_id: "fictional-client".into(),
        },
        store,
        Arc::new(FictionalProvider),
        Arc::new(|| 0),
    )
    .unwrap()
}
#[test]
fn public_pkce_callback_verifies_org_stores_privately_and_returns_only_status() {
    let store = Arc::new(MemoryStore::default());
    let auth = controller(store.clone());
    let url = url::Url::parse(&auth.begin().unwrap()).unwrap();
    assert_eq!(
        url.query_pairs()
            .find(|(k, _)| k == "code_challenge_method")
            .unwrap()
            .1,
        "S256"
    );
    let state = url
        .query_pairs()
        .find(|(k, _)| k == "state")
        .unwrap()
        .1
        .into_owned();
    let status = auth
        .callback(&format!("{REDIRECT_URI}?code=fictional-code&state={state}"))
        .unwrap();
    assert_eq!(status.state, ConnectionState::Connected);
    let json = serde_json::to_string(&status).unwrap();
    assert!(!json.contains("access"));
    assert!(!json.contains("refresh"));
    assert!(!json.contains("verifier"));
    assert!(store.get("fictional-workspace", "1001").unwrap().is_some());
}

fn callback_url(auth: &AuthController) -> String {
    let url = url::Url::parse(&auth.begin().unwrap()).unwrap();
    let state = url
        .query_pairs()
        .find(|(k, _)| k == "state")
        .unwrap()
        .1
        .into_owned();
    format!("{REDIRECT_URI}?code=fictional-code&state={state}")
}
#[test]
fn wrong_state_and_reused_callback_never_connect() {
    let auth = controller(Arc::new(MemoryStore::default()));
    let callback = callback_url(&auth);
    assert_eq!(
        auth.callback(&format!("{REDIRECT_URI}?code=fictional-code&state=wrong"))
            .err(),
        Some(AuthError::StateMismatch)
    );
    auth.callback(&callback).unwrap();
    assert_eq!(
        auth.callback(&callback).err(),
        Some(AuthError::StateMismatch)
    );
}
#[test]
fn expires_at_five_minutes_and_consumes_attempt() {
    let clock = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let now = clock.clone();
    let store = Arc::new(MemoryStore::default());
    let auth = AuthController::new(
        Binding {
            workspace: "fictional-workspace".into(),
            organization: "1001".into(),
            client_id: "fictional-client".into(),
        },
        store.clone(),
        Arc::new(FictionalProvider),
        Arc::new(move || now.load(std::sync::atomic::Ordering::SeqCst)),
    )
    .unwrap();
    let callback = callback_url(&auth);
    clock.store(300_000, std::sync::atomic::Ordering::SeqCst);
    assert_eq!(auth.callback(&callback).err(), Some(AuthError::Expired));
    assert!(store.get("fictional-workspace", "1001").unwrap().is_none());
    assert_eq!(
        auth.callback(&callback).err(),
        Some(AuthError::StateMismatch)
    );
}
#[test]
fn refuses_wrong_callback_destination_and_duplicate_parameters() {
    for replacement in [
        "https://unintended.invalid/oauth/callback",
        "http://127.0.0.1:42819/wrong-path",
    ] {
        let auth = controller(Arc::new(MemoryStore::default()));
        let callback = callback_url(&auth).replace(REDIRECT_URI, replacement);
        assert!(auth.callback(&callback).is_err());
    }
    let auth = controller(Arc::new(MemoryStore::default()));
    let callback = callback_url(&auth);
    assert!(
        auth.callback(&format!("{callback}&code=second-code"))
            .is_err()
    );
}

#[test]
fn cancelled_attempt_cannot_exchange() {
    let store = Arc::new(MemoryStore::default());
    let auth = controller(store.clone());
    let callback = callback_url(&auth);
    auth.cancel();
    assert_eq!(
        auth.callback(&callback).err(),
        Some(AuthError::StateMismatch)
    );
    assert!(store.get("fictional-workspace", "1001").unwrap().is_none());
}
#[test]
fn refresh_reverifies_organization_and_disconnect_cleans_up() {
    let store = Arc::new(MemoryStore::default());
    let auth = controller(store.clone());
    auth.callback(&callback_url(&auth)).unwrap();
    assert_eq!(auth.refresh().unwrap().state, ConnectionState::Connected);
    assert_eq!(
        auth.disconnect().unwrap().state,
        ConnectionState::Disconnected
    );
    assert!(store.get("fictional-workspace", "1001").unwrap().is_none());
}
struct BlockingProvider {
    started: std::sync::mpsc::SyncSender<()>,
    release: Mutex<std::sync::mpsc::Receiver<()>>,
}
impl Provider for BlockingProvider {
    fn exchange(&self, c: &str, code: &str, v: &str) -> Result<Tokens, AuthError> {
        self.started.send(()).unwrap();
        self.release.lock().unwrap().recv().unwrap();
        FictionalProvider.exchange(c, code, v)
    }
    fn organization(&self, a: &str) -> Result<String, AuthError> {
        FictionalProvider.organization(a)
    }
    fn refresh(&self, c: &str, r: &str) -> Result<Tokens, AuthError> {
        FictionalProvider.refresh(c, r)
    }
    fn revoke(&self, c: &str, t: &str, h: &str) -> Result<(), AuthError> {
        FictionalProvider.revoke(c, t, h)
    }
}
#[test]
fn cancellation_during_provider_work_prevents_late_storage() {
    let (started_tx, started_rx) = std::sync::mpsc::sync_channel(1);
    let (release_tx, release_rx) = std::sync::mpsc::sync_channel(1);
    let store = Arc::new(MemoryStore::default());
    let auth = Arc::new(
        AuthController::new(
            Binding {
                workspace: "fictional-workspace".into(),
                organization: "1001".into(),
                client_id: "fictional-client".into(),
            },
            store.clone(),
            Arc::new(BlockingProvider {
                started: started_tx,
                release: Mutex::new(release_rx),
            }),
            Arc::new(|| 0),
        )
        .unwrap(),
    );
    let callback = callback_url(&auth);
    let worker_auth = auth.clone();
    let worker = std::thread::spawn(move || worker_auth.callback(&callback));
    started_rx
        .recv_timeout(std::time::Duration::from_secs(2))
        .unwrap();
    auth.cancel();
    release_tx.send(()).unwrap();
    assert_eq!(worker.join().unwrap().err(), Some(AuthError::Cancelled));
    assert!(store.get("fictional-workspace", "1001").unwrap().is_none());
}

struct ChangingOrganization(Mutex<Option<String>>);
impl Provider for ChangingOrganization {
    fn exchange(&self, c: &str, code: &str, v: &str) -> Result<Tokens, AuthError> {
        FictionalProvider.exchange(c, code, v)
    }
    fn organization(&self, _: &str) -> Result<String, AuthError> {
        self.0
            .lock()
            .unwrap()
            .clone()
            .ok_or(AuthError::OrganizationUnverified)
    }
    fn refresh(&self, c: &str, r: &str) -> Result<Tokens, AuthError> {
        FictionalProvider.refresh(c, r)
    }
    fn revoke(&self, c: &str, t: &str, h: &str) -> Result<(), AuthError> {
        FictionalProvider.revoke(c, t, h)
    }
}
#[test]
fn exchange_and_refresh_fail_closed_on_missing_or_mismatched_source_organization() {
    for id in [None, Some("1002".into())] {
        let store = Arc::new(MemoryStore::default());
        let provider = Arc::new(ChangingOrganization(Mutex::new(id.clone())));
        let auth = AuthController::new(
            Binding {
                workspace: "fictional-workspace".into(),
                organization: "1001".into(),
                client_id: "fictional-client".into(),
            },
            store.clone(),
            provider.clone(),
            Arc::new(|| 0),
        )
        .unwrap();
        assert_eq!(
            auth.callback(&callback_url(&auth)).err(),
            Some(AuthError::OrganizationUnverified)
        );
        assert!(store.get("fictional-workspace", "1001").unwrap().is_none());
        *provider.0.lock().unwrap() = Some("1001".into());
        auth.callback(&callback_url(&auth)).unwrap();
        let previous = store.get("fictional-workspace", "1001").unwrap();
        *provider.0.lock().unwrap() = id;
        assert_eq!(
            auth.refresh().err(),
            Some(AuthError::OrganizationUnverified)
        );
        assert_eq!(store.get("fictional-workspace", "1001").unwrap(), previous);
        assert_eq!(auth.status().unwrap().state, ConnectionState::Failed);
    }
}

/// Issue 49: what Planning Center says about a new sign-in's church, and how it answers a revoke.
/// Records every revoke request as (client, token, hint). Fictional values only.
type Identity = Result<String, (AuthError, UserInfoReason)>;
struct Refusing {
    access: &'static str,
    refresh: Option<&'static str>,
    identity: Mutex<Identity>,
    revoke: Mutex<Result<(), AuthError>>,
    revoked: Mutex<Vec<(String, String, String)>>,
}
impl Refusing {
    fn new(refresh: Option<&'static str>, identity: Identity) -> Arc<Self> {
        Arc::new(Self {
            access: "fictional-refused-access",
            refresh,
            identity: Mutex::new(identity),
            revoke: Mutex::new(Ok(())),
            revoked: Mutex::default(),
        })
    }
    fn revoked(&self) -> Vec<(String, String, String)> {
        self.revoked.lock().unwrap().clone()
    }
}
impl Provider for Refusing {
    fn exchange(&self, _: &str, _: &str, _: &str) -> Result<Tokens, AuthError> {
        Ok(Tokens {
            access_token: self.access.into(),
            refresh_token: self.refresh.map(Into::into),
            token_type: "bearer".into(),
            expires_in: 7200,
        })
    }
    fn organization(&self, access: &str) -> Result<String, AuthError> {
        self.organization_detailed(access)
            .map_err(|failure| failure.error)
    }
    fn organization_detailed(&self, _: &str) -> Result<String, OrganizationFailure> {
        self.identity
            .lock()
            .unwrap()
            .clone()
            .map_err(|(error, reason)| OrganizationFailure {
                error,
                diagnostic: OrganizationDiagnostic::userinfo(reason),
                asked_to_wait: None,
            })
    }
    fn refresh(&self, client: &str, refresh: &str) -> Result<Tokens, AuthError> {
        FictionalProvider.refresh(client, refresh)
    }
    fn revoke(&self, client: &str, token: &str, hint: &str) -> Result<(), AuthError> {
        self.revoked
            .lock()
            .unwrap()
            .push((client.into(), token.into(), hint.into()));
        self.revoke.lock().unwrap().clone()
    }
}
/// A store whose reads can be made to fail after the controller has looked once.
/// Or whose listing of saved sign-ins can be made to fail.
#[derive(Default)]
struct Lockable {
    store: MemoryStore,
    locked: std::sync::atomic::AtomicBool,
    unlisted: std::sync::atomic::AtomicBool,
}
impl CredentialStore for Lockable {
    fn put(&self, w: &str, o: &str, value: &[u8]) -> Result<(), StoreError> {
        self.store.put(w, o, value)
    }
    fn get(&self, w: &str, o: &str) -> Result<Option<Vec<u8>>, StoreError> {
        if self.locked.load(std::sync::atomic::Ordering::SeqCst) {
            return Err(StoreError::Locked);
        }
        self.store.get(w, o)
    }
    fn delete(&self, w: &str, o: &str) -> Result<(), StoreError> {
        self.store.delete(w, o)
    }
    fn accounts(&self) -> Result<Vec<(String, String)>, StoreError> {
        if self.unlisted.load(std::sync::atomic::Ordering::SeqCst) {
            return Err(StoreError::Unavailable);
        }
        self.store.accounts()
    }
}
fn bound(store: Arc<dyn CredentialStore>, provider: Arc<Refusing>) -> AuthController {
    bound_as(store, provider, "local:1001", "1001")
}
fn bound_as(
    store: Arc<dyn CredentialStore>,
    provider: Arc<Refusing>,
    workspace: &str,
    organization: &str,
) -> AuthController {
    AuthController::new(
        Binding {
            workspace: workspace.into(),
            organization: organization.into(),
            client_id: "fictional-client".into(),
        },
        store,
        provider,
        Arc::new(|| 0),
    )
    .unwrap()
}
fn one_click(store: Arc<dyn CredentialStore>, provider: Arc<Refusing>) -> AuthController {
    AuthController::find_organization(
        "fictional-app-client".into(),
        "local:",
        store,
        provider,
        Arc::new(|| 0),
    )
    .unwrap()
}
/// A saved sign-in's record, as `save` writes it.
fn saved_record(organization: &str, access: &str, refresh: &str) -> Vec<u8> {
    format!(
        r#"{{"client_id":"fictional-client","organization":"{organization}","tokens":{{"access_token":"{access}","refresh_token":"{refresh}","token_type":"bearer","expires_in":7200}}}}"#
    )
    .into_bytes()
}
/// Planning Center out of reach at the identity read: the revoke would fail too (M2).
fn unreachable(identity: &Identity) -> bool {
    matches!(identity, Err((_, UserInfoReason::TransportFailure)))
}
/// Every way `save` refuses a new sign-in because it couldn't confirm the church, with the error the
/// person was shown before issue 49 and the diagnostic kept beside it.
fn refusals() -> Vec<(Identity, AuthError, OrganizationDiagnostic)> {
    use AuthError::{OrganizationUnverified as Unverified, ProviderFailure as Unreached};
    use UserInfoReason::*;
    vec![
        // The identity read fails, however it fails: the outer error is the one it always was.
        (
            Err((Unverified, Unclassified)),
            Unverified,
            OrganizationDiagnostic::userinfo(Unclassified),
        ),
        (
            Err((Unreached, TransportFailure)),
            Unreached,
            OrganizationDiagnostic::userinfo(TransportFailure),
        ),
        (
            Err((Unreached, ProviderFailure)),
            Unreached,
            OrganizationDiagnostic::userinfo(ProviderFailure),
        ),
        (
            Err((Unverified, AccessDenied)),
            Unverified,
            OrganizationDiagnostic::userinfo(AccessDenied),
        ),
        (
            Err((Unverified, InvalidJson)),
            Unverified,
            OrganizationDiagnostic::userinfo(InvalidJson),
        ),
        (
            Err((Unverified, OrganizationIdMissing)),
            Unverified,
            OrganizationDiagnostic::userinfo(OrganizationIdMissing),
        ),
        (
            Err((Unverified, OrganizationIdInvalid)),
            Unverified,
            OrganizationDiagnostic::userinfo(OrganizationIdInvalid),
        ),
        // Another church than the one typed under Advanced, or an id that isn't a plain number.
        (
            Ok("1002".into()),
            Unverified,
            OrganizationDiagnostic::mismatch(),
        ),
        (
            Ok("fictional-not-a-number".into()),
            Unverified,
            OrganizationDiagnostic::mismatch(),
        ),
    ]
}
/// Nothing the person or a log could see names the refused credential.
fn names_no_credential(texts: &[String]) {
    for text in texts {
        assert!(!text.contains("fictional-refused"), "{text}");
    }
}
#[test]
fn a_sign_in_save_refuses_is_signed_out_saved_nowhere_and_fails_as_before() {
    for (identity, error, diagnostic) in refusals() {
        // Revoked as `discard` revokes a wider grant: by its refresh token, else its access token.
        for (refresh, revoked) in [
            (
                Some("fictional-refused-refresh"),
                ("fictional-refused-refresh", "refresh_token"),
            ),
            (None, ("fictional-refused-access", "access_token")),
        ] {
            // Planning Center accepts the revoke, is out of reach, or refuses it: the outcome is the same.
            for revoke in [
                Ok(()),
                Err(AuthError::ProviderFailure),
                Err(AuthError::RevokeRefused),
            ] {
                let case = format!("{identity:?} {refresh:?} {revoke:?}");
                let store = Arc::new(MemoryStore::default());
                let provider = Refusing::new(refresh, identity.clone());
                *provider.revoke.lock().unwrap() = revoke;
                let auth = bound(store.clone(), provider.clone());
                let result = auth.callback(&callback_url(&auth));
                assert_eq!(result.as_ref().err(), Some(&error), "{case}");
                assert!(store.0.lock().unwrap().is_empty(), "{case}");
                let status = auth.status().unwrap();
                assert_eq!(status.state, ConnectionState::Failed, "{case}");
                assert_eq!(status.problem.as_ref(), Some(&error), "{case}");
                assert_eq!(
                    status.organization_diagnostic.as_ref(),
                    Some(&diagnostic),
                    "{case}"
                );
                // Planning Center out of reach: nothing is sent, so Cancel or the next sign-in
                // never waits on a revoke that would fail too.
                let expected = if unreachable(&identity) {
                    vec![]
                } else {
                    vec![(
                        "fictional-client".to_string(),
                        revoked.0.to_string(),
                        revoked.1.to_string(),
                    )]
                };
                assert_eq!(provider.revoked(), expected, "{case}");
                names_no_credential(&[
                    format!("{result:?}"),
                    format!("{status:?}"),
                    format!("{:?}", auth.status()),
                    serde_json::to_string(&status).unwrap(),
                    serde_json::to_string(&result.err()).unwrap(),
                ]);
            }
        }
    }
}
/// Every refusal a one-click sign-in can meet, with the error it ends with.
fn one_click_refusals() -> Vec<(Identity, AuthError)> {
    use AuthError::{OrganizationUnverified as Unverified, ProviderFailure as Unreached};
    use UserInfoReason::*;
    vec![
        (Ok(String::new()), Unverified),
        (Ok("0".into()), Unverified),
        (Ok("01".into()), Unverified),
        (Ok("fictional-not-a-number".into()), Unverified),
        (Err((Unverified, OrganizationIdInvalid)), Unverified),
        (Err((Unverified, AccessDenied)), Unverified),
        (Err((Unreached, TransportFailure)), Unreached),
        (Err((Unreached, ProviderFailure)), Unreached),
        (Err((Unverified, InvalidJson)), Unverified),
        (Err((Unverified, OrganizationIdMissing)), Unverified),
        (Err((Unverified, Unclassified)), Unverified),
    ]
}
#[test]
fn a_one_click_sign_in_no_saved_sign_in_can_be_is_signed_out_and_saves_nothing() {
    // Whatever Planning Center said, or didn't, about the church: when no sign-in saved on this Mac
    // is this credential, nothing can hold it. Another church's different credential is kept.
    for (identity, error) in one_click_refusals() {
        let store = Arc::new(MemoryStore::default());
        let other = saved_record("1001", "fictional-other-access", "fictional-other-refresh");
        store.put("local:1001", "1001", &other).unwrap();
        let provider = Refusing::new(Some("fictional-refused-refresh"), identity.clone());
        *provider.revoke.lock().unwrap() = Err(AuthError::ProviderFailure);
        let auth = one_click(store.clone(), provider.clone());
        let result = auth.callback(&callback_url(&auth));
        assert_eq!(result.as_ref().err(), Some(&error), "{identity:?}");
        assert_eq!(store.0.lock().unwrap().len(), 1, "{identity:?}");
        assert_eq!(store.get("local:1001", "1001").unwrap(), Some(other));
        assert_eq!(auth.status().unwrap().state, ConnectionState::Failed);
        assert!(auth.adopt_found().is_err());
        let expected = if unreachable(&identity) {
            vec![]
        } else {
            vec![(
                "fictional-app-client".to_string(),
                "fictional-refused-refresh".to_string(),
                "refresh_token".to_string(),
            )]
        };
        assert_eq!(provider.revoked(), expected, "{identity:?}");
        names_no_credential(&[format!("{result:?}"), format!("{:?}", auth.status())]);
    }
}
#[test]
fn a_refused_sign_in_equal_to_any_saved_sign_in_is_never_signed_out() {
    // Planning Center may hand back an existing credential (`same_credential`). A refused sign-in
    // equal to one saved on this Mac, for any church, is that sign-in: revoking it would sign a
    // working church out. Same access token or same refresh token is the same credential.
    for held in [
        ("fictional-refused-access", "fictional-other-refresh"),
        ("fictional-other-access", "fictional-refused-refresh"),
    ] {
        // One-click, whatever the refusal.
        for (identity, _) in one_click_refusals() {
            let store = Arc::new(MemoryStore::default());
            let theirs = saved_record("2002", held.0, held.1);
            store.put("local:2002", "2002", &theirs).unwrap();
            let provider = Refusing::new(Some("fictional-refused-refresh"), identity.clone());
            let auth = one_click(store.clone(), provider.clone());
            assert!(auth.callback(&callback_url(&auth)).is_err());
            assert!(provider.revoked().is_empty(), "{identity:?}");
            assert_eq!(store.get("local:2002", "2002").unwrap(), Some(theirs));
        }
        // Bound, whatever the refusal, the credential saved for this church or for another.
        for slot in ["1001", "2002"] {
            for (identity, _, _) in refusals() {
                let store = Arc::new(MemoryStore::default());
                let theirs = saved_record(slot, held.0, held.1);
                store.put(&format!("local:{slot}"), slot, &theirs).unwrap();
                let provider = Refusing::new(Some("fictional-refused-refresh"), identity.clone());
                let auth = bound(store.clone(), provider.clone());
                assert!(auth.callback(&callback_url(&auth)).is_err());
                assert!(provider.revoked().is_empty(), "{slot} {identity:?}");
                assert_eq!(
                    store.get(&format!("local:{slot}"), slot).unwrap(),
                    Some(theirs)
                );
            }
        }
    }
}
#[test]
fn review_h1_a_sign_in_bound_to_one_saved_church_never_signs_out_the_other() {
    use UserInfoReason::*;
    // The Mac keeps 1001 (in use) and 2002. The person signs in again bound to 2002, picks 1001 at
    // Planning Center, which hands back 1001's saved credential, and the identity read fails.
    for identity in [
        Err((AuthError::ProviderFailure, TransportFailure)),
        Err((AuthError::ProviderFailure, ProviderFailure)),
        Err((AuthError::OrganizationUnverified, InvalidJson)),
    ] {
        let store = Arc::new(MemoryStore::default());
        let in_use = saved_record(
            "1001",
            "fictional-refused-access",
            "fictional-refused-refresh",
        );
        let other = saved_record("2002", "fictional-2002-access", "fictional-2002-refresh");
        store.put("local:1001", "1001", &in_use).unwrap();
        store.put("local:2002", "2002", &other).unwrap();
        let provider = Refusing::new(Some("fictional-refused-refresh"), identity.clone());
        let auth = bound_as(store.clone(), provider.clone(), "local:2002", "2002");
        assert!(auth.callback(&callback_url(&auth)).is_err());
        assert!(provider.revoked().is_empty(), "{identity:?}");
        assert_eq!(store.get("local:1001", "1001").unwrap(), Some(in_use));
        assert_eq!(store.get("local:2002", "2002").unwrap(), Some(other));
    }
}
#[test]
fn a_refused_sign_in_is_left_alone_when_this_mac_cannot_tell_what_it_keeps() {
    use UserInfoReason::*;
    let answered = Err((AuthError::ProviderFailure, ProviderFailure));
    // The saved sign-ins can't be listed.
    let store = Arc::new(Lockable::default());
    store
        .unlisted
        .store(true, std::sync::atomic::Ordering::SeqCst);
    let provider = Refusing::new(Some("fictional-refused-refresh"), answered.clone());
    let auth = one_click(store.clone(), provider.clone());
    assert_eq!(
        auth.callback(&callback_url(&auth)).err(),
        Some(AuthError::ProviderFailure)
    );
    assert!(provider.revoked().is_empty());
    // A saved record can't be read to tell (a locked Keychain).
    let store = Arc::new(Lockable::default());
    store
        .put(
            "local:2002",
            "2002",
            &saved_record("2002", "fictional-other-access", "fictional-other-refresh"),
        )
        .unwrap();
    store
        .locked
        .store(true, std::sync::atomic::Ordering::SeqCst);
    let provider = Refusing::new(Some("fictional-refused-refresh"), answered.clone());
    let auth = one_click(store.clone(), provider.clone());
    assert!(auth.callback(&callback_url(&auth)).is_err());
    assert!(provider.revoked().is_empty());
    // This controller's own record can't be read (it was there at construction).
    let store = Arc::new(Lockable::default());
    store
        .put(
            "local:1001",
            "1001",
            &saved_record("1001", "fictional-other-access", "fictional-other-refresh"),
        )
        .unwrap();
    let provider = Refusing::new(Some("fictional-refused-refresh"), answered.clone());
    let auth = bound(store.clone(), provider.clone());
    store
        .locked
        .store(true, std::sync::atomic::Ordering::SeqCst);
    assert!(auth.callback(&callback_url(&auth)).is_err());
    assert!(provider.revoked().is_empty());
    // A saved record whose tokens this version can't read at all (review L2).
    let store = Arc::new(MemoryStore::default());
    let unreadable =
        br#"{"client_id":"fictional-client","organization":"2002","tokens":{"later":"x"}}"#
            .to_vec();
    store.put("local:2002", "2002", &unreadable).unwrap();
    let provider = Refusing::new(Some("fictional-refused-refresh"), answered.clone());
    let auth = one_click(store.clone(), provider.clone());
    assert!(auth.callback(&callback_url(&auth)).is_err());
    assert!(provider.revoked().is_empty());
    assert_eq!(store.get("local:2002", "2002").unwrap(), Some(unreadable));
    // A workspace that isn't `prefix + church` (review L3): where saved sign-ins are can't be
    // worked out, whether or not Planning Center named a church.
    for identity in [Ok("1002".into()), answered.clone()] {
        let store = Arc::new(MemoryStore::default());
        let provider = Refusing::new(Some("fictional-refused-refresh"), identity.clone());
        let auth = bound_as(
            store.clone(),
            provider.clone(),
            "fictional-workspace",
            "1001",
        );
        assert!(auth.callback(&callback_url(&auth)).is_err());
        assert!(provider.revoked().is_empty(), "{identity:?}");
    }
}
#[test]
fn a_bound_sign_in_naming_a_church_with_another_credential_saved_is_signed_out() {
    // The church Planning Center named has a sign-in saved here, but not this one.
    let store = Arc::new(MemoryStore::default());
    let theirs = saved_record("1002", "fictional-other-access", "fictional-other-refresh");
    store.put("local:1002", "1002", &theirs).unwrap();
    let provider = Refusing::new(Some("fictional-refused-refresh"), Ok("1002".into()));
    let auth = bound(store.clone(), provider.clone());
    assert_eq!(
        auth.callback(&callback_url(&auth)).err(),
        Some(AuthError::OrganizationUnverified)
    );
    assert_eq!(
        provider.revoked(),
        [(
            "fictional-client".to_string(),
            "fictional-refused-refresh".to_string(),
            "refresh_token".to_string()
        )]
    );
    assert_eq!(store.get("local:1002", "1002").unwrap(), Some(theirs));
}
#[test]
fn a_refresh_the_same_check_refuses_signs_nothing_out() {
    use UserInfoReason::*;
    // Issue 49 left refresh as it was: what it would sign out is the saved sign-in's own renewal,
    // and an identity read that didn't finish must never sign a church out.
    for identity in [
        Err((AuthError::ProviderFailure, TransportFailure)),
        Err((AuthError::OrganizationUnverified, AccessDenied)),
        Ok("1002".into()),
    ] {
        let store = Arc::new(MemoryStore::default());
        let provider = Refusing::new(Some("fictional-refused-refresh"), Ok("1001".into()));
        let auth = bound(store.clone(), provider.clone());
        auth.callback(&callback_url(&auth)).unwrap();
        let previous = store.get("local:1001", "1001").unwrap();
        *provider.identity.lock().unwrap() = identity.clone();
        assert!(auth.refresh().is_err());
        assert!(provider.revoked().is_empty(), "{identity:?}");
        assert_eq!(store.get("local:1001", "1001").unwrap(), previous);
    }
}
#[test]
fn provider_denial_callback_is_denied_ends_the_attempt_and_saves_nothing() {
    // Onboarding spec N2: "You chose not to allow Ozzie" is told apart from cancelling on this Mac.
    let store = Arc::new(MemoryStore::default());
    let auth = controller(store.clone());
    let callback = callback_url(&auth).replace("code=fictional-code", "error=access_denied");
    assert_eq!(auth.callback(&callback).err(), Some(AuthError::Denied));
    let status = auth.status().unwrap();
    assert_eq!(status.state, ConnectionState::Cancelled);
    assert_eq!(status.problem, Some(AuthError::Denied));
    assert_eq!(store.get("fictional-workspace", "1001").unwrap(), None);
    assert_eq!(
        serde_json::to_string(&status.problem).unwrap(),
        r#""denied""#
    );
    assert_eq!(
        auth.callback(&callback).err(),
        Some(AuthError::StateMismatch)
    );
    // Any other error from Planning Center still ends it as cancelled.
    let auth = controller(Arc::new(MemoryStore::default()));
    let callback = callback_url(&auth).replace("code=fictional-code", "error=server_error");
    assert_eq!(auth.callback(&callback).err(), Some(AuthError::Cancelled));
    assert_eq!(auth.status().unwrap().problem, Some(AuthError::Cancelled));
}

/// Loopback tests share the fixed callback port; run them one at a time.
static LOOPBACK: Mutex<()> = Mutex::new(());
#[test]
fn actual_loopback_receiver_rejects_wrong_hosts_and_closes_after_one_callback() {
    use std::{
        io::{Read, Write},
        net::TcpStream,
    };
    let _port = LOOPBACK.lock().unwrap_or_else(|e| e.into_inner());
    let auth = Arc::new(controller(Arc::new(MemoryStore::default())));
    let callback = callback_url(&auth);
    let path = callback.strip_prefix("http://127.0.0.1:42819").unwrap();
    let mut receiver = ozzie_native_auth::callback::CallbackServer::start(auth.clone()).unwrap();
    let request = |host: &str| {
        let mut stream = TcpStream::connect("127.0.0.1:42819").unwrap();
        stream
            .set_read_timeout(Some(std::time::Duration::from_secs(3)))
            .unwrap();
        write!(stream, "GET {path} HTTP/1.1\r\nHost: {host}\r\n\r\n").unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        response
    };
    let rejected = request("unintended.invalid");
    assert!(rejected.starts_with("HTTP/1.1 400"));
    assert!(!rejected.contains("fictional-code"));
    let response = request("127.0.0.1:42819");
    assert!(response.starts_with("HTTP/1.1 200"));
    assert!(!response.contains("fictional-native-access"));
    assert_eq!(auth.status().unwrap().state, ConnectionState::Connected);
    receiver.stop();
    assert!(std::net::TcpListener::bind("127.0.0.1:42819").is_ok());
}
#[test]
fn loopback_receiver_waits_for_a_callback_request_that_arrives_after_the_connection() {
    // A browser may open the connection before its request bytes arrive. The accepted
    // socket must honor the read timeout instead of failing on an empty nonblocking read.
    use std::{
        io::{Read, Write},
        net::TcpStream,
    };
    let _port = LOOPBACK.lock().unwrap_or_else(|e| e.into_inner());
    let auth = Arc::new(controller(Arc::new(MemoryStore::default())));
    let callback = callback_url(&auth);
    let path = callback.strip_prefix("http://127.0.0.1:42819").unwrap();
    let mut receiver = ozzie_native_auth::callback::CallbackServer::start(auth.clone()).unwrap();
    let mut stream = TcpStream::connect("127.0.0.1:42819").unwrap();
    stream
        .set_read_timeout(Some(std::time::Duration::from_secs(3)))
        .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(300));
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:42819\r\n\r\n"
    )
    .unwrap();
    let mut response = String::new();
    let read = stream.read_to_string(&mut response);
    receiver.stop();
    assert!(read.is_ok(), "{read:?}");
    assert!(response.starts_with("HTTP/1.1 200"), "{response}");
    assert_eq!(auth.status().unwrap().state, ConnectionState::Connected);
}

struct RejectedProvider;
impl Provider for RejectedProvider {
    fn exchange(&self, _: &str, _: &str, _: &str) -> Result<Tokens, AuthError> {
        Err(AuthError::InvalidToken)
    }
    fn organization(&self, _: &str) -> Result<String, AuthError> {
        panic!("identity must not run after rejected verifier")
    }
    fn refresh(&self, _: &str, _: &str) -> Result<Tokens, AuthError> {
        Err(AuthError::ProviderFailure)
    }
    fn revoke(&self, _: &str, _: &str, _: &str) -> Result<(), AuthError> {
        Err(AuthError::ProviderFailure)
    }
}
#[test]
fn provider_rejected_verifier_does_not_store_and_consumes_attempt() {
    let store = Arc::new(MemoryStore::default());
    let auth = AuthController::new(
        Binding {
            workspace: "fictional-workspace".into(),
            organization: "1001".into(),
            client_id: "fictional-client".into(),
        },
        store.clone(),
        Arc::new(RejectedProvider),
        Arc::new(|| 0),
    )
    .unwrap();
    let callback = callback_url(&auth);
    assert_eq!(
        auth.callback(&callback).err(),
        Some(AuthError::InvalidToken)
    );
    assert_eq!(
        auth.callback(&callback).err(),
        Some(AuthError::StateMismatch)
    );
    assert!(store.get("fictional-workspace", "1001").unwrap().is_none());
}
#[test]
fn another_workspace_cannot_consume_an_attempt_or_receive_its_credential() {
    let store = Arc::new(MemoryStore::default());
    let auth_a = controller(store.clone());
    let auth_b = AuthController::new(
        Binding {
            workspace: "another-workspace".into(),
            organization: "1001".into(),
            client_id: "fictional-client".into(),
        },
        store.clone(),
        Arc::new(FictionalProvider),
        Arc::new(|| 0),
    )
    .unwrap();
    let callback = callback_url(&auth_a);
    assert_eq!(
        auth_b.callback(&callback).err(),
        Some(AuthError::StateMismatch)
    );
    auth_a.callback(&callback).unwrap();
    assert!(store.get("another-workspace", "1001").unwrap().is_none());
}
#[test]
fn failed_revoke_retains_credentials_for_retry() {
    let store = Arc::new(MemoryStore::default());
    let initial = controller(store.clone());
    initial.callback(&callback_url(&initial)).unwrap();
    let denied = AuthController::new(
        Binding {
            workspace: "fictional-workspace".into(),
            organization: "1001".into(),
            client_id: "fictional-client".into(),
        },
        store.clone(),
        Arc::new(RejectedProvider),
        Arc::new(|| 0),
    )
    .unwrap();
    assert_eq!(
        denied.status().unwrap().state,
        ConnectionState::StoredUnchecked
    );
    assert_eq!(denied.disconnect().err(), Some(AuthError::ProviderFailure));
    assert!(store.get("fictional-workspace", "1001").unwrap().is_some());
}
struct DeniedStore;
impl CredentialStore for DeniedStore {
    fn put(&self, _: &str, _: &str, _: &[u8]) -> Result<(), StoreError> {
        Err(StoreError::Denied)
    }
    fn get(&self, _: &str, _: &str) -> Result<Option<Vec<u8>>, StoreError> {
        Ok(None)
    }
    fn delete(&self, _: &str, _: &str) -> Result<(), StoreError> {
        Err(StoreError::Denied)
    }
}
#[test]
fn denied_native_storage_is_not_a_successful_connection() {
    let auth = AuthController::new(
        Binding {
            workspace: "fictional-workspace".into(),
            organization: "1001".into(),
            client_id: "fictional-client".into(),
        },
        Arc::new(DeniedStore),
        Arc::new(FictionalProvider),
        Arc::new(|| 0),
    )
    .unwrap();
    assert_eq!(
        auth.callback(&callback_url(&auth)).err(),
        Some(AuthError::Store(StoreError::Denied))
    );
    assert_eq!(auth.status().unwrap().state, ConnectionState::Failed);
}

fn scope_of(url: &str) -> String {
    url::Url::parse(url)
        .unwrap()
        .query_pairs()
        .find(|(k, _)| k == "scope")
        .unwrap()
        .1
        .into_owned()
}
/// Signs in with the default (`None`) or an explicit scope set.
fn connect_with(auth: &AuthController, scopes: Option<Scopes>) -> ConnectionStatus {
    let url = match scopes {
        None => auth.begin(),
        Some(scopes) => auth.begin_with(scopes),
    }
    .unwrap();
    let state = url::Url::parse(&url)
        .unwrap()
        .query_pairs()
        .find(|(k, _)| k == "state")
        .unwrap()
        .1
        .into_owned();
    auth.callback(&format!("{REDIRECT_URI}?code=fictional-code&state={state}"))
        .unwrap()
}
fn saved(store: &MemoryStore) -> String {
    String::from_utf8(
        store
            .0
            .lock()
            .unwrap()
            .get("fictional-workspace:1001")
            .unwrap()
            .clone(),
    )
    .unwrap()
}

#[test]
fn sign_in_asks_for_services_only_unless_operations_are_explicitly_chosen() {
    // Each Planning Center product scope permits reading and writing in that product. Ozzie's
    // source client only issues GETs, but the default still asks for the least: Services.
    let auth = controller(Arc::new(MemoryStore::default()));
    assert_eq!(scope_of(&auth.begin().unwrap()), "services openid");
    assert_eq!(
        scope_of(&auth.begin_with(Scopes::Services).unwrap()),
        "services openid"
    );
    assert_eq!(
        scope_of(&auth.begin_with(Scopes::ServicesAndOperations).unwrap()),
        "services calendar people groups openid"
    );
    // Nothing is known about a set until a saved connection has been verified.
    assert_eq!(auth.status().unwrap().scopes, None);
}

#[test]
fn the_granted_scope_set_is_saved_reported_and_never_widened_by_refresh() {
    let store = Arc::new(MemoryStore::default());
    let auth = controller(store.clone());
    let status = connect_with(&auth, Some(Scopes::ServicesAndOperations));
    assert_eq!(status.scopes, Some(Scopes::ServicesAndOperations));
    assert_eq!(
        serde_json::to_value(&status).unwrap()["scopes"],
        "services-and-operations"
    );
    assert!(saved(&store).contains(r#""scopes":"services-and-operations""#));
    assert_eq!(
        auth.refresh().unwrap().scopes,
        Some(Scopes::ServicesAndOperations)
    );
    assert!(saved(&store).contains(r#""scopes":"services-and-operations""#));
    // A new session over the saved record knows the set only after its own check.
    let again = controller(store.clone());
    assert_eq!(again.status().unwrap().scopes, None);
    assert_eq!(
        again.refresh().unwrap().scopes,
        Some(Scopes::ServicesAndOperations)
    );
    // Consenting again with the default narrows the set; refresh never widens it back.
    let status = connect_with(&auth, None);
    assert_eq!(status.scopes, Some(Scopes::Services));
    assert_eq!(serde_json::to_value(&status).unwrap()["scopes"], "services");
    // A default connection's record is byte-for-byte the original format.
    assert!(!saved(&store).contains("scopes"));
    assert_eq!(auth.refresh().unwrap().scopes, Some(Scopes::Services));
    assert!(!saved(&store).contains("scopes"));
    // Failure forgets the reported set.
    auth.cancel();
    assert_eq!(auth.status().unwrap().scopes, None);
}

#[test]
fn a_saved_record_naming_an_unknown_scope_set_is_refused() {
    let store = Arc::new(MemoryStore::default());
    connect_with(
        &controller(store.clone()),
        Some(Scopes::ServicesAndOperations),
    );
    let widened = saved(&store).replace("services-and-operations", "everything");
    store
        .put("fictional-workspace", "1001", widened.as_bytes())
        .unwrap();
    let auth = controller(store.clone());
    assert_eq!(auth.refresh().err(), Some(AuthError::InvalidToken));
    assert_eq!(auth.status().unwrap().scopes, None);
}

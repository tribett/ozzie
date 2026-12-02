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
/// Issue 57: a new sign-in Planning Center answered with tokens, then stopped before its save wrote
/// them. Runs a one-time step at a chosen point (as the person cancelling there, or the clock
/// running out there, would), and otherwise answers as `Refusing` does. Fictional values only.
type Step = Box<dyn FnOnce() + Send>;
struct Stopping {
    inner: Arc<Refusing>,
    /// Run once the token exchange is in hand (before it is returned).
    at_exchange: Mutex<Option<Step>>,
    /// Run once the identity read is in hand (before it is returned).
    at_identity: Mutex<Option<Step>>,
    /// The exchange itself fails after its step: Planning Center handed back no tokens.
    exchange_fails: bool,
}
impl Stopping {
    fn new(inner: Arc<Refusing>) -> Arc<Self> {
        Self::failing(inner, false)
    }
    fn failing(inner: Arc<Refusing>, exchange_fails: bool) -> Arc<Self> {
        Arc::new(Self {
            inner,
            at_exchange: Mutex::default(),
            at_identity: Mutex::default(),
            exchange_fails,
        })
    }
}
fn run(step: &Mutex<Option<Step>>) {
    let step = step.lock().unwrap().take();
    if let Some(step) = step {
        step();
    }
}
impl Provider for Stopping {
    fn exchange(&self, c: &str, code: &str, v: &str) -> Result<Tokens, AuthError> {
        run(&self.at_exchange);
        if self.exchange_fails {
            return Err(AuthError::ProviderFailure);
        }
        self.inner.exchange(c, code, v)
    }
    fn organization(&self, a: &str) -> Result<String, AuthError> {
        self.inner.organization(a)
    }
    fn organization_detailed(&self, a: &str) -> Result<String, OrganizationFailure> {
        let answer = self.inner.organization_detailed(a);
        run(&self.at_identity);
        answer
    }
    fn refresh(&self, c: &str, r: &str) -> Result<Tokens, AuthError> {
        self.inner.refresh(c, r)
    }
    fn revoke(&self, c: &str, t: &str, h: &str) -> Result<(), AuthError> {
        self.inner.revoke(c, t, h)
    }
}
/// A store that runs a one-time step at its next read, or refuses every write (a Keychain write
/// that failed, or whose outcome isn't known).
#[derive(Default)]
struct Stalling {
    store: MemoryStore,
    at_read: Mutex<Option<Step>>,
    unwritable: std::sync::atomic::AtomicBool,
    /// How many times the saved sign-ins were listed.
    listed: std::sync::atomic::AtomicUsize,
    /// How many saved sign-ins were read.
    reads: std::sync::atomic::AtomicUsize,
}
impl CredentialStore for Stalling {
    fn put(&self, w: &str, o: &str, value: &[u8]) -> Result<(), StoreError> {
        if self.unwritable.load(std::sync::atomic::Ordering::SeqCst) {
            return Err(StoreError::Unavailable);
        }
        self.store.put(w, o, value)
    }
    fn get(&self, w: &str, o: &str) -> Result<Option<Vec<u8>>, StoreError> {
        self.reads.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        run(&self.at_read);
        self.store.get(w, o)
    }
    fn delete(&self, w: &str, o: &str) -> Result<(), StoreError> {
        self.store.delete(w, o)
    }
    fn accounts(&self) -> Result<Vec<(String, String)>, StoreError> {
        self.listed
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        self.store.accounts()
    }
}
/// How a sign-in is stopped after Planning Center answered it.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Stop {
    /// The person pressed Cancel.
    Cancel,
    /// Another sign-in or a church switch stopped this controller (`interrupt`): its next check refuses.
    Interrupt,
    /// The five minutes a sign-in has ran out.
    Expire,
    /// Ozzie is quitting (`quit`, issue 60).
    Quit,
}
impl Stop {
    fn error(self) -> AuthError {
        match self {
            Stop::Cancel | Stop::Interrupt | Stop::Quit => AuthError::Cancelled,
            Stop::Expire => AuthError::Expired,
        }
    }
    fn step(self, auth: &Arc<AuthController>, clock: &Arc<std::sync::atomic::AtomicU64>) -> Step {
        let (auth, clock) = (Arc::downgrade(auth), clock.clone());
        Box::new(move || match self {
            Stop::Cancel => auth.upgrade().unwrap().cancel(),
            Stop::Interrupt => auth.upgrade().unwrap().interrupt(),
            Stop::Quit => auth.upgrade().unwrap().quit(),
            Stop::Expire => clock.store(ATTEMPT_LIFETIME_MS, std::sync::atomic::Ordering::SeqCst),
        })
    }
}
/// Where, between Planning Center's answer and the Keychain write, the sign-in is stopped.
#[derive(Debug, Clone, Copy, PartialEq)]
enum At {
    /// The token exchange came back.
    Exchange,
    /// The identity read confirmed the church.
    Identity,
    /// The slot it would replace was read, just before the write.
    SlotRead,
}
/// A sign-in controller on a clock the test moves: bound to 1001 as `local:1001`, or one-click.
fn stoppable(
    store: Arc<dyn CredentialStore>,
    provider: Arc<Stopping>,
    one_click: bool,
) -> (Arc<AuthController>, Arc<std::sync::atomic::AtomicU64>) {
    let clock = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let now = clock.clone();
    let now: Arc<dyn Fn() -> u64 + Send + Sync> =
        Arc::new(move || now.load(std::sync::atomic::Ordering::SeqCst));
    let auth = if one_click {
        AuthController::find_organization(
            "fictional-app-client".into(),
            "local:",
            store,
            provider,
            now,
        )
    } else {
        AuthController::new(
            Binding {
                workspace: "local:1001".into(),
                organization: "1001".into(),
                client_id: "fictional-client".into(),
            },
            store,
            provider,
            now,
        )
    };
    (Arc::new(auth.unwrap()), clock)
}
/// Arms `stop` at `at`; false when that point is never reached on this path.
fn arm(
    at: At,
    stop: Stop,
    auth: &Arc<AuthController>,
    clock: &Arc<std::sync::atomic::AtomicU64>,
    provider: &Stopping,
    store: &Stalling,
) {
    let step = Some(stop.step(auth, clock));
    match at {
        At::Exchange => *provider.at_exchange.lock().unwrap() = step,
        At::Identity => *provider.at_identity.lock().unwrap() = step,
        At::SlotRead => *store.at_read.lock().unwrap() = step,
    }
}
#[test]
fn issue_57_a_sign_in_stopped_after_planning_center_answered_is_signed_out_once() {
    // Bound with nothing saved, bound with this church's older sign-in saved (another credential),
    // or one-click. A bound sign-in with nothing saved never reads its slot before the write.
    let kinds = [
        ("bound", false, false),
        ("bound, older saved", false, true),
        ("one-click", true, false),
    ];
    for (kind, one_click, older) in kinds {
        for at in [At::Exchange, At::Identity, At::SlotRead] {
            if at == At::SlotRead && !one_click && !older {
                continue;
            }
            for stop in [Stop::Cancel, Stop::Interrupt, Stop::Expire] {
                for (refresh, revoked) in [
                    (
                        Some("fictional-refused-refresh"),
                        ("fictional-refused-refresh", "refresh_token"),
                    ),
                    (None, ("fictional-refused-access", "access_token")),
                ] {
                    // Planning Center accepts the revoke, is out of reach, or refuses it: one
                    // request, never retried, and the sign-in ends as it would have.
                    for answer in [
                        Ok(()),
                        Err(AuthError::ProviderFailure),
                        Err(AuthError::RevokeRefused),
                    ] {
                        let case = format!("{kind} {at:?} {stop:?} {refresh:?} {answer:?}");
                        let store = Arc::new(Stalling::default());
                        if older {
                            let saved = saved_record(
                                "1001",
                                "fictional-other-access",
                                "fictional-other-refresh",
                            );
                            store.put("local:1001", "1001", &saved).unwrap();
                        }
                        let before = store.store.0.lock().unwrap().clone();
                        let inner = Refusing::new(refresh, Ok("1001".into()));
                        *inner.revoke.lock().unwrap() = answer;
                        let provider = Stopping::new(inner.clone());
                        let (auth, clock) = stoppable(store.clone(), provider.clone(), one_click);
                        let callback = callback_url(&auth);
                        arm(at, stop, &auth, &clock, &provider, &store);
                        let result = auth.callback(&callback);
                        assert_eq!(result.as_ref().err(), Some(&stop.error()), "{case}");
                        assert_eq!(*store.store.0.lock().unwrap(), before, "{case}");
                        let client = if one_click {
                            "fictional-app-client"
                        } else {
                            "fictional-client"
                        };
                        assert_eq!(
                            inner.revoked(),
                            [(
                                client.to_string(),
                                revoked.0.to_string(),
                                revoked.1.to_string()
                            )],
                            "{case}"
                        );
                        let status = auth.status().unwrap();
                        assert_ne!(status.state, ConnectionState::Connected, "{case}");
                        match stop {
                            Stop::Cancel => {
                                assert_eq!(status.state, ConnectionState::Cancelled, "{case}")
                            }
                            Stop::Expire => {
                                assert_eq!(status.state, ConnectionState::Expired, "{case}")
                            }
                            Stop::Interrupt | Stop::Quit => {}
                        }
                        if one_click {
                            assert!(auth.adopt_found().is_err(), "{case}");
                        }
                        names_no_credential(&[
                            format!("{result:?}"),
                            format!("{status:?}"),
                            serde_json::to_string(&status).unwrap(),
                            serde_json::to_string(&result.err()).unwrap(),
                        ]);
                    }
                }
            }
        }
    }
}
#[test]
fn issue_57_a_stopped_sign_in_any_saved_sign_in_may_be_is_never_signed_out() {
    // Planning Center may hand back a credential saved here, for this church or another: same
    // access token or same refresh token is the same credential, and signing it out would sign a
    // working church out.
    for held in [
        ("fictional-refused-access", "fictional-other-refresh"),
        ("fictional-other-access", "fictional-refused-refresh"),
    ] {
        for slot in ["1001", "2002"] {
            for one_click in [false, true] {
                for (at, stop) in [
                    (At::Exchange, Stop::Cancel),
                    (At::Exchange, Stop::Expire),
                    (At::Identity, Stop::Cancel),
                    (At::Identity, Stop::Interrupt),
                    (At::SlotRead, Stop::Cancel),
                ] {
                    if at == At::SlotRead && !one_click && slot != "1001" {
                        continue;
                    }
                    let case = format!("{held:?} {slot} {one_click} {at:?} {stop:?}");
                    let store = Arc::new(Stalling::default());
                    let theirs = saved_record(slot, held.0, held.1);
                    store.put(&format!("local:{slot}"), slot, &theirs).unwrap();
                    let inner = Refusing::new(Some("fictional-refused-refresh"), Ok("1001".into()));
                    let provider = Stopping::new(inner.clone());
                    let (auth, clock) = stoppable(store.clone(), provider.clone(), one_click);
                    let callback = callback_url(&auth);
                    arm(at, stop, &auth, &clock, &provider, &store);
                    assert_eq!(auth.callback(&callback).err(), Some(stop.error()), "{case}");
                    assert!(inner.revoked().is_empty(), "{case}");
                    assert_eq!(
                        store.get(&format!("local:{slot}"), slot).unwrap(),
                        Some(theirs),
                        "{case}"
                    );
                }
            }
        }
    }
    // Nor when this Mac can't tell what it keeps: the saved sign-ins can't be listed, or one
    // can't be read.
    for (unlisted, locked) in [(true, false), (false, true)] {
        for one_click in [false, true] {
            let case = format!("unlisted {unlisted} locked {locked} one-click {one_click}");
            let store = Arc::new(Lockable::default());
            store
                .put(
                    "local:2002",
                    "2002",
                    &saved_record("2002", "fictional-other-access", "fictional-other-refresh"),
                )
                .unwrap();
            let inner = Refusing::new(Some("fictional-refused-refresh"), Ok("1001".into()));
            let provider = Stopping::new(inner.clone());
            let (auth, clock) = stoppable(store.clone(), provider.clone(), one_click);
            let callback = callback_url(&auth);
            *provider.at_exchange.lock().unwrap() = Some(Stop::Cancel.step(&auth, &clock));
            store
                .unlisted
                .store(unlisted, std::sync::atomic::Ordering::SeqCst);
            store
                .locked
                .store(locked, std::sync::atomic::Ordering::SeqCst);
            assert_eq!(
                auth.callback(&callback).err(),
                Some(AuthError::Cancelled),
                "{case}"
            );
            assert!(inner.revoked().is_empty(), "{case}");
        }
    }
}
#[test]
fn issue_57_a_keychain_write_that_failed_is_never_signed_out() {
    // A refused or uncertain Keychain write may still hold the credential: it is left as it is.
    for one_click in [false, true] {
        let store = Arc::new(Stalling::default());
        store
            .unwritable
            .store(true, std::sync::atomic::Ordering::SeqCst);
        let inner = Refusing::new(Some("fictional-refused-refresh"), Ok("1001".into()));
        let provider = Stopping::new(inner.clone());
        let (auth, _clock) = stoppable(store.clone(), provider.clone(), one_click);
        let result = auth.callback(&callback_url(&auth));
        assert_eq!(
            result.as_ref().err(),
            Some(&AuthError::Store(StoreError::Unavailable)),
            "{one_click}"
        );
        assert!(inner.revoked().is_empty(), "{one_click}");
        names_no_credential(&[format!("{result:?}"), format!("{:?}", auth.status())]);
    }
}
#[test]
fn issue_57_a_sign_in_stopped_before_planning_center_answered_has_nothing_to_sign_out() {
    for one_click in [false, true] {
        for stop in [Stop::Cancel, Stop::Expire] {
            let case = format!("{one_click} {stop:?}");
            // Stopped before the browser came back: the callback is not this attempt's any more
            // (cancelled) or arrives too late (expired); nothing is exchanged.
            let store = Arc::new(Stalling::default());
            let inner = Refusing::new(Some("fictional-refused-refresh"), Ok("1001".into()));
            let provider = Stopping::new(inner.clone());
            let (auth, clock) = stoppable(store.clone(), provider.clone(), one_click);
            let callback = callback_url(&auth);
            stop.step(&auth, &clock)();
            assert!(auth.callback(&callback).is_err(), "{case}");
            assert!(inner.revoked().is_empty(), "{case}");
            assert!(store.store.0.lock().unwrap().is_empty(), "{case}");
            // Stopped during the exchange, which then handed back no tokens.
            let store = Arc::new(Stalling::default());
            let inner = Refusing::new(Some("fictional-refused-refresh"), Ok("1001".into()));
            let provider = Stopping::failing(inner.clone(), true);
            let (auth, clock) = stoppable(store.clone(), provider.clone(), one_click);
            let callback = callback_url(&auth);
            arm(At::Exchange, stop, &auth, &clock, &provider, &store);
            assert_eq!(
                auth.callback(&callback).err(),
                Some(AuthError::ProviderFailure),
                "{case}"
            );
            assert!(inner.revoked().is_empty(), "{case}");
            assert!(store.store.0.lock().unwrap().is_empty(), "{case}");
        }
    }
}
#[test]
fn issue_57_a_refresh_stopped_before_its_write_is_unchanged() {
    // A refresh's own stop-before-write revoke (review M, L3) is its own; this issue adds none to
    // it. Cancelled at the identity read: the renewed credential is signed out once, aside.
    let store = Arc::new(Stalling::default());
    let inner = Refusing::new(Some("fictional-refused-refresh"), Ok("1001".into()));
    let provider = Stopping::new(inner.clone());
    let (auth, clock) = stoppable(store.clone(), provider.clone(), false);
    auth.callback(&callback_url(&auth)).unwrap();
    let saved = store.get("local:1001", "1001").unwrap();
    assert!(inner.revoked().is_empty());
    arm(At::Identity, Stop::Cancel, &auth, &clock, &provider, &store);
    assert_eq!(auth.refresh().err(), Some(AuthError::Cancelled));
    assert_eq!(store.get("local:1001", "1001").unwrap(), saved);
    // The aside revoke runs on its own thread; a second one, had this issue added it, would land
    // before `refresh` returned or alongside the aside one.
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while inner.revoked().is_empty() && std::time::Instant::now() < deadline {
        std::thread::sleep(std::time::Duration::from_millis(1));
    }
    std::thread::sleep(std::time::Duration::from_millis(100));
    assert_eq!(
        inner.revoked(),
        [(
            "fictional-client".to_string(),
            "fictional-refreshed-refresh".to_string(),
            "refresh_token".to_string()
        )]
    );
}
#[test]
fn issue_60_a_sign_in_stopped_by_quitting_is_neither_looked_up_nor_signed_out() {
    // Quitting waits on the main thread (the app's `Connections::stop_for_quit`): a sign-in it stops after Planning
    // Center answered lists no saved sign-in and sends no sign-out. Its grant stays live at Planning Center until it
    // runs out, as before issue 57. The same sign-in cancelled is still signed out once (issue 57, above).
    let kinds = [
        ("bound", false, false),
        ("bound, older saved", false, true),
        ("one-click", true, false),
    ];
    for (kind, one_click, older) in kinds {
        for at in [At::Exchange, At::Identity, At::SlotRead] {
            if at == At::SlotRead && !one_click && !older {
                continue;
            }
            for stop in [Stop::Quit, Stop::Cancel] {
                let case = format!("{kind} {at:?} {stop:?}");
                let store = Arc::new(Stalling::default());
                if older {
                    let saved =
                        saved_record("1001", "fictional-other-access", "fictional-other-refresh");
                    store.put("local:1001", "1001", &saved).unwrap();
                }
                let before = store.store.0.lock().unwrap().clone();
                let inner = Refusing::new(Some("fictional-refused-refresh"), Ok("1001".into()));
                let provider = Stopping::new(inner.clone());
                let (auth, clock) = stoppable(store.clone(), provider.clone(), one_click);
                let callback = callback_url(&auth);
                arm(at, stop, &auth, &clock, &provider, &store);
                assert_eq!(
                    auth.callback(&callback).err(),
                    Some(AuthError::Cancelled),
                    "{case}"
                );
                assert_eq!(*store.store.0.lock().unwrap(), before, "{case}");
                let listed = store.listed.load(std::sync::atomic::Ordering::SeqCst);
                if stop == Stop::Quit {
                    assert!(inner.revoked().is_empty(), "{case}");
                    assert_eq!(listed, 0, "{case}");
                } else {
                    assert_eq!(inner.revoked().len(), 1, "{case}");
                    assert!(listed > 0, "{case}");
                }
                assert!(!auth.revoking(), "{case}");
                assert_ne!(
                    auth.status().unwrap().state,
                    ConnectionState::Connected,
                    "{case}"
                );
            }
        }
    }
}
#[test]
fn issue_60_quitting_gives_a_sign_out_under_way_a_moment_never_its_whole_request() {
    // Cancelled once Planning Center answered, the sign-in is signing out (issue 57) on its receiver's thread, and
    // Planning Center is slow to answer. Quitting then waits a moment for it, not the request's own 15 seconds.
    let _port = LOOPBACK.lock().unwrap_or_else(|e| e.into_inner());
    let store = Arc::new(MemoryStore::default());
    let log = Arc::new(Mutex::new(Vec::new()));
    let (auth, provider) = holding("a", &store, &log);
    let (revoking, release) = hold_revoke(&auth, &provider);
    let browser = loopback_browser(callback_url(&auth));
    let mut receiver = ozzie_native_auth::callback::CallbackServer::start(auth.clone()).unwrap();
    revoking
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    assert!(auth.revoking());
    auth.quit();
    auth.cancel();
    let started = std::time::Instant::now();
    let bound = std::time::Duration::from_millis(300);
    assert!(!receiver.stop_within(bound, &|| auth.revoking()));
    let waited = started.elapsed();
    assert!(
        waited >= bound && waited < std::time::Duration::from_secs(3),
        "{waited:?}"
    );
    // Planning Center answers after all: the receiver, left to itself, ends and lets go of the address.
    release.send(()).unwrap();
    assert!(browser.join().unwrap().is_ok());
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while std::net::TcpListener::bind("127.0.0.1:42819").is_err() {
        assert!(
            std::time::Instant::now() < deadline,
            "the receiver kept the address"
        );
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    assert!(!auth.revoking());
    assert_eq!(
        *log.lock().unwrap(),
        ["a exchange", "a revoke", "a revoked"]
    );
}
#[test]
fn issue_60_quitting_still_waits_for_anything_but_a_sign_out() {
    // A token exchange in flight (or a Keychain write) is waited for as before: only a sign-out is left behind.
    let _port = LOOPBACK.lock().unwrap_or_else(|e| e.into_inner());
    let store = Arc::new(MemoryStore::default());
    let log = Arc::new(Mutex::new(Vec::new()));
    let (auth, provider) = holding("a", &store, &log);
    let (exchanging_tx, exchanging) = std::sync::mpsc::sync_channel(1);
    let (release, release_rx) = std::sync::mpsc::sync_channel::<()>(1);
    *provider.at_exchange.lock().unwrap() = Some(Box::new(move || {
        exchanging_tx.send(()).unwrap();
        release_rx
            .recv_timeout(std::time::Duration::from_secs(10))
            .unwrap();
    }));
    let browser = loopback_browser(callback_url(&auth));
    let mut receiver = ozzie_native_auth::callback::CallbackServer::start(auth.clone()).unwrap();
    exchanging
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    auth.quit();
    auth.cancel();
    let releasing = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(500));
        release.send(()).unwrap();
    });
    let started = std::time::Instant::now();
    assert!(receiver.stop_within(std::time::Duration::from_millis(50), &|| auth.revoking()));
    assert!(started.elapsed() >= std::time::Duration::from_millis(400));
    releasing.join().unwrap();
    assert!(browser.join().unwrap().is_ok());
    // Stopped by quitting once Planning Center answered: nothing saved, nothing signed out.
    assert!(store.0.lock().unwrap().is_empty());
    assert_eq!(*log.lock().unwrap(), ["a exchange"]);
    assert!(std::net::TcpListener::bind("127.0.0.1:42819").is_ok());
}
#[test]
fn issue_60_a_quit_that_lands_while_the_saved_sign_ins_are_read_reads_no_more_of_them() {
    // Cancelled once Planning Center answered, the sign-in reads each saved sign-in before signing out (issue 57).
    // Quitting while it reads the first: the second isn't read and nothing is signed out. Without the quit: both are
    // read, and the sign-out is sent.
    for quit in [false, true] {
        let store = Arc::new(Stalling::default());
        for organization in ["1001", "2002"] {
            let saved = saved_record(
                organization,
                &format!("fictional-other-access-{organization}"),
                &format!("fictional-other-refresh-{organization}"),
            );
            store
                .put(&format!("local:{organization}"), organization, &saved)
                .unwrap();
        }
        let inner = Refusing::new(Some("fictional-refused-refresh"), Ok("1001".into()));
        let provider = Stopping::new(inner.clone());
        let (auth, clock) = stoppable(store.clone(), provider.clone(), false);
        let callback = callback_url(&auth);
        *provider.at_exchange.lock().unwrap() = Some(Stop::Cancel.step(&auth, &clock));
        if quit {
            *store.at_read.lock().unwrap() = Some(Stop::Quit.step(&auth, &clock));
        }
        let before = store.reads.load(std::sync::atomic::Ordering::SeqCst);
        assert_eq!(
            auth.callback(&callback).err(),
            Some(AuthError::Cancelled),
            "quit {quit}"
        );
        let reads = store.reads.load(std::sync::atomic::Ordering::SeqCst) - before;
        assert_eq!(
            store.listed.load(std::sync::atomic::Ordering::SeqCst),
            1,
            "quit {quit}"
        );
        assert_eq!(reads, if quit { 1 } else { 2 }, "quit {quit}");
        assert_eq!(
            inner.revoked().len(),
            if quit { 0 } else { 1 },
            "quit {quit}"
        );
    }
}
#[test]
fn issue_60_an_older_sign_in_displaced_is_still_signed_out_when_quitting_and_waited_for_a_moment() {
    // A sign-in saved, replacing this church's older credential, which it signs out (as before issue 57; it may have
    // been granted more). Quitting while that sign-out is under way: it was sent, and quitting waits for it only a moment.
    let _port = LOOPBACK.lock().unwrap_or_else(|e| e.into_inner());
    let store = Arc::new(MemoryStore::default());
    store
        .put(
            "local:1001",
            "1001",
            &saved_record("1001", "fictional-other-access", "fictional-other-refresh"),
        )
        .unwrap();
    let log = Arc::new(Mutex::new(Vec::new()));
    let (auth, provider) = holding("a", &store, &log);
    let (revoking_tx, revoking) = std::sync::mpsc::sync_channel(1);
    let (release, release_rx) = std::sync::mpsc::sync_channel(1);
    *provider.revoking.lock().unwrap() = Some(revoking_tx);
    *provider.release.lock().unwrap() = Some(release_rx);
    let browser = loopback_browser(callback_url(&auth));
    let mut receiver = ozzie_native_auth::callback::CallbackServer::start(auth.clone()).unwrap();
    revoking
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    assert!(store.get("local:1001", "1001").unwrap().is_some_and(|b| {
        String::from_utf8(b)
            .unwrap()
            .contains("fictional-held-access")
    }));
    assert!(auth.revoking());
    auth.quit();
    auth.cancel();
    let started = std::time::Instant::now();
    let bound = std::time::Duration::from_millis(300);
    assert!(!receiver.stop_within(bound, &|| auth.revoking()));
    let waited = started.elapsed();
    assert!(
        waited >= bound && waited < std::time::Duration::from_secs(3),
        "{waited:?}"
    );
    assert_eq!(
        *provider.revoked.lock().unwrap(),
        ["fictional-client/fictional-other-refresh"]
    );
    release.send(()).unwrap();
    assert!(browser.join().unwrap().is_ok());
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while std::net::TcpListener::bind("127.0.0.1:42819").is_err() {
        assert!(
            std::time::Instant::now() < deadline,
            "the receiver kept the address"
        );
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    assert_eq!(
        *log.lock().unwrap(),
        ["a exchange", "a revoke", "a revoked"]
    );
}
/// The browser bringing `callback` back to the loopback receiver, once it listens: the page's response.
fn loopback_browser(callback: String) -> std::thread::JoinHandle<std::io::Result<String>> {
    use std::{
        io::{Read, Write},
        net::TcpStream,
    };
    let path = callback
        .strip_prefix("http://127.0.0.1:42819")
        .unwrap()
        .to_string();
    std::thread::spawn(move || {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        let mut stream = loop {
            match TcpStream::connect("127.0.0.1:42819") {
                Ok(stream) => break stream,
                Err(_) if std::time::Instant::now() < deadline => {
                    std::thread::sleep(std::time::Duration::from_millis(10))
                }
                Err(error) => return Err(error),
            }
        };
        stream.set_read_timeout(Some(std::time::Duration::from_secs(10)))?;
        write!(
            stream,
            "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:42819\r\n\r\n"
        )?;
        let mut response = String::new();
        stream.read_to_string(&mut response).map(|_| response)
    })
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

/// Issue 57, review L1: two sign-ins that Planning Center may answer with the same credential, one
/// stopped and signing it out. Every call is logged in order across both; the revoke can be held
/// until the test releases it. Fictional values only.
struct Holding {
    name: &'static str,
    log: Arc<Mutex<Vec<String>>>,
    at_exchange: Mutex<Option<Step>>,
    revoking: Mutex<Option<std::sync::mpsc::SyncSender<()>>>,
    release: Mutex<Option<std::sync::mpsc::Receiver<()>>>,
    /// Each revoke as `client/token`.
    revoked: Mutex<Vec<String>>,
}
impl Holding {
    fn new(name: &'static str, log: &Arc<Mutex<Vec<String>>>) -> Arc<Self> {
        Arc::new(Self {
            name,
            log: log.clone(),
            at_exchange: Mutex::default(),
            revoking: Mutex::default(),
            release: Mutex::default(),
            revoked: Mutex::default(),
        })
    }
    fn note(&self, what: &str) {
        self.log
            .lock()
            .unwrap()
            .push(format!("{} {what}", self.name));
    }
}
impl Provider for Holding {
    fn exchange(&self, _: &str, _: &str, _: &str) -> Result<Tokens, AuthError> {
        self.note("exchange");
        run(&self.at_exchange);
        Ok(Tokens {
            access_token: "fictional-held-access".into(),
            refresh_token: Some("fictional-held-refresh".into()),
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
    fn revoke(&self, client: &str, token: &str, _: &str) -> Result<(), AuthError> {
        self.note("revoke");
        self.revoked
            .lock()
            .unwrap()
            .push(format!("{client}/{token}"));
        if let Some(revoking) = self.revoking.lock().unwrap().take() {
            revoking.send(()).unwrap();
        }
        let release = self.release.lock().unwrap().take();
        if let Some(release) = release {
            release
                .recv_timeout(std::time::Duration::from_secs(10))
                .unwrap();
        }
        self.note("revoked");
        Ok(())
    }
}
/// A sign-in bound to 1001 as `local:1001`, and its provider; A's is cancelled once its exchange
/// is in hand and holds its revoke until released.
fn holding(
    name: &'static str,
    store: &Arc<MemoryStore>,
    log: &Arc<Mutex<Vec<String>>>,
) -> (Arc<AuthController>, Arc<Holding>) {
    let provider = Holding::new(name, log);
    let auth = Arc::new(
        AuthController::new(
            Binding {
                workspace: "local:1001".into(),
                organization: "1001".into(),
                client_id: "fictional-client".into(),
            },
            store.clone(),
            provider.clone(),
            Arc::new(|| 0),
        )
        .unwrap(),
    );
    (auth, provider)
}
fn hold_revoke(
    auth: &Arc<AuthController>,
    provider: &Holding,
) -> (
    std::sync::mpsc::Receiver<()>,
    std::sync::mpsc::SyncSender<()>,
) {
    let (revoking_tx, revoking_rx) = std::sync::mpsc::sync_channel(1);
    let (release_tx, release_rx) = std::sync::mpsc::sync_channel(1);
    let weak = Arc::downgrade(auth);
    *provider.at_exchange.lock().unwrap() =
        Some(Box::new(move || weak.upgrade().unwrap().cancel()));
    *provider.revoking.lock().unwrap() = Some(revoking_tx);
    *provider.release.lock().unwrap() = Some(release_rx);
    (revoking_rx, release_tx)
}
#[test]
fn issue_57_review_l1_no_second_receiver_listens_while_a_stopped_sign_in_signs_out() {
    // The app's own guard: the revoke runs on the stopped sign-in's receiver thread, which holds the
    // one fixed callback address until it ends. A second sign-in's receiver can't start meanwhile,
    // so its browser callback (and its exchange) can't arrive before that sign-out has finished.
    use std::{
        io::{Read, Write},
        net::TcpStream,
    };
    let _port = LOOPBACK.lock().unwrap_or_else(|e| e.into_inner());
    let store = Arc::new(MemoryStore::default());
    let log = Arc::new(Mutex::new(Vec::new()));
    let (first, first_provider) = holding("a", &store, &log);
    let (second, _) = holding("b", &store, &log);
    let (revoking, release) = hold_revoke(&first, &first_provider);
    let callback = callback_url(&first);
    let path = callback
        .strip_prefix("http://127.0.0.1:42819")
        .unwrap()
        .to_string();
    let mut receiver = ozzie_native_auth::callback::CallbackServer::start(first.clone()).unwrap();
    let browser = std::thread::spawn(move || {
        let mut stream = TcpStream::connect("127.0.0.1:42819").unwrap();
        stream
            .set_read_timeout(Some(std::time::Duration::from_secs(10)))
            .unwrap();
        write!(
            stream,
            "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:42819\r\n\r\n"
        )
        .unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).map(|_| response)
    });
    revoking
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    let _ = callback_url(&second);
    assert!(matches!(
        ozzie_native_auth::callback::CallbackServer::start(second.clone()),
        Err(AuthError::InvalidConfiguration)
    ));
    release.send(()).unwrap();
    assert!(browser.join().unwrap().is_ok());
    receiver.stop();
    assert_eq!(first.status().unwrap().state, ConnectionState::Cancelled);
    // Once the first receiver has ended, the next one listens.
    let mut next = ozzie_native_auth::callback::CallbackServer::start(second.clone()).unwrap();
    next.stop();
    assert_eq!(
        *log.lock().unwrap(),
        ["a exchange", "a revoke", "a revoked"]
    );
}
#[test]
fn issue_57_review_l1_a_second_sign_in_waits_for_a_stopped_one_to_finish_signing_out() {
    // Beyond the receiver's address: a second sign-in's callback, here delivered directly, is not
    // exchanged until the first sign-in's check of the saved sign-ins and its revoke have ended.
    // Otherwise Planning Center could hand the second the credential the first is signing out.
    let store = Arc::new(MemoryStore::default());
    let log = Arc::new(Mutex::new(Vec::new()));
    let (first, first_provider) = holding("a", &store, &log);
    let (second, _) = holding("b", &store, &log);
    let (revoking, release) = hold_revoke(&first, &first_provider);
    let (first_callback, second_callback) = (callback_url(&first), callback_url(&second));
    let worker = first.clone();
    let first_result = std::thread::spawn(move || worker.callback(&first_callback));
    revoking
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    let worker = second.clone();
    let second_result = std::thread::spawn(move || worker.callback(&second_callback));
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(300);
    while !log.lock().unwrap().iter().any(|line| line == "b exchange")
        && std::time::Instant::now() < deadline
    {
        std::thread::sleep(std::time::Duration::from_millis(1));
    }
    release.send(()).unwrap();
    assert_eq!(
        first_result.join().unwrap().err(),
        Some(AuthError::Cancelled)
    );
    assert_eq!(
        second_result.join().unwrap().unwrap().state,
        ConnectionState::Connected
    );
    assert_eq!(
        *log.lock().unwrap(),
        ["a exchange", "a revoke", "a revoked", "b exchange"]
    );
}

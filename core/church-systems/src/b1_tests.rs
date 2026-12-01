use super::*;
use crate::capture::{Outcome, Status};
use crate::test_support::{
    Answer, CHURCH as CHURCH_ID, FakeB1, FakeClock, NOW, PEOPLE as FICTIONAL, PLAN as PLAN_ID,
    fake_b1, id, key, key_text, ok, raw,
};
use serde_json::json;
use std::time::Duration;

fn run_check(fake: &FakeB1, clock: &FakeClock) -> SystemCapture {
    check(
        fake,
        clock,
        &crate::test_support::FakeZones::standard(),
        &key(),
        &id(CHURCH_ID),
        &id(PLAN_ID),
        None,
    )
    .unwrap()
}
fn setup() -> (FakeB1, std::sync::Arc<FakeClock>) {
    let clock = FakeClock::at(NOW);
    (fake_b1(clock.clone()), clock)
}
fn outcomes(capture: &SystemCapture) -> Vec<(&'static str, Outcome)> {
    capture
        .reads()
        .iter()
        .map(|r| (r.read.as_str(), r.outcome))
        .collect()
}
fn outcome(capture: &SystemCapture, word: ReadWord) -> Outcome {
    capture
        .reads()
        .iter()
        .find(|r| r.read == word)
        .map(|r| r.outcome)
        .unwrap()
}

/// Every `Read` variant, one each: `index` is exhaustive, so a new variant fails to compile until it is listed here.
fn every_read() -> Vec<Read> {
    let all = vec![
        Read::Church(id(CHURCH_ID)),
        Read::PlansByIds(vec![id(PLAN_ID)]),
        Read::Plan(id(PLAN_ID)),
        Read::Overview {
            start: Date::parse("2026-11-21").unwrap(),
            end: Date::parse("2026-11-23").unwrap(),
        },
        Read::PlanTimes(vec![id("PLAother")]),
        Read::Positions(id(PLAN_ID)),
        Read::Assignments(id(PLAN_ID)),
        Read::Times(id(PLAN_ID)),
        Read::Blockouts,
        Read::TeamMembers(vec![id("GRPworship"), id("GRPwelcome")]),
        Read::Names(vec![id("PERavery"), id("PERblake")]),
        Read::Groups,
        Read::Events,
        Read::Forms,
        Read::Lookup(id("cedarhollow")),
    ];
    fn index(read: &Read) -> usize {
        match read {
            Read::Church(_) => 0,
            Read::PlansByIds(_) => 1,
            Read::Plan(_) => 2,
            Read::Positions(_) => 3,
            Read::Assignments(_) => 4,
            Read::Times(_) => 5,
            Read::Blockouts => 6,
            Read::TeamMembers(_) => 7,
            Read::Names(_) => 8,
            Read::Groups => 9,
            Read::Events => 10,
            Read::Forms => 11,
            Read::Overview { .. } => 12,
            Read::PlanTimes(_) => 13,
            Read::Lookup(_) => 14,
        }
    }
    let covered: BTreeSet<usize> = all.iter().map(index).collect();
    assert_eq!(covered, (0..=14).collect());
    all
}
/// The closed list of paths, `{id}` for an id.
const PATHS: &[&str] = &[
    "/membership/churches/{id}",
    "/doing/plans/ids",
    "/doing/plans/{id}",
    "/doing/plans/overview",
    "/doing/times/plans",
    "/doing/positions/plan/{id}",
    "/doing/assignments/plan/{id}",
    "/doing/times/plan/{id}",
    "/doing/blockoutDates/upcoming",
    "/membership/groupmembers",
    "/membership/people/names",
    "/membership/groups",
    "/content/events/timeline",
    "/membership/forms",
    "/membership/churches/lookup",
];
/// B1's write routes and sign-in routes: no path may contain one.
const WRITE_WORDS: &[&str] = &[
    "autofill",
    "notifyRange",
    "textRange",
    "issueRequests",
    "copy",
    "accept",
    "decline",
    "signup",
    "respond",
    "login",
    "register",
    "token",
    "authorize",
    "apiKeys",
    "approve",
    "deny",
    "checkin",
    "checkout",
    "log",
    "advancedSearch",
    "duplicates",
    "save",
    "delete",
    "connections",
];

#[test]
fn every_read_is_a_get_of_a_listed_https_path_on_the_one_host() {
    let http = crate::http::NativeHttp::new().unwrap();
    for read in every_read() {
        let get = Get::new(&read, Auth::Bearer(key()));
        let url = get.url();
        assert_eq!(url.scheme(), "https", "{read:?}");
        assert_eq!(url.host_str(), Some(HOST), "{read:?}");
        assert_eq!(url.port(), None, "{read:?}");
        assert_eq!(url.username(), "");
        assert!(url.password().is_none() && url.fragment().is_none());
        assert_eq!(get.method(), "GET");
        let template = url
            .path_segments()
            .unwrap()
            .map(|s| {
                if s == CHURCH_ID || s == PLAN_ID {
                    "{id}"
                } else {
                    s
                }
            })
            .collect::<Vec<_>>()
            .join("/");
        assert!(
            PATHS.contains(&format!("/{template}").as_str()),
            "{read:?}: {template}"
        );
        for segment in url.path_segments().unwrap() {
            for word in WRITE_WORDS {
                assert!(!segment.eq_ignore_ascii_case(word), "{read:?}: {word}");
            }
        }
        for (name, _) in url.query_pairs() {
            assert!(
                [
                    "groupIds",
                    "ids",
                    "startDate",
                    "endDate",
                    "planIds",
                    "subDomain"
                ]
                .contains(&name.as_ref()),
                "{read:?}: {name}"
            );
        }
        assert!(!url.as_str().contains(&key_text()));
        // What the real client would send: a bodiless GET of exactly this address.
        let built = http.build(&get).unwrap();
        assert_eq!(built.method().as_str(), "GET");
        assert!(built.body().is_none());
        assert_eq!(built.url(), url);
        assert_eq!(built.headers()["accept"], "application/json");
        assert!(built.headers()["authorization"].is_sensitive());
        assert_eq!(
            built.headers()["authorization"].to_str().unwrap(),
            format!("Bearer {}", key_text())
        );
    }
}

#[test]
fn an_id_that_is_a_route_word_is_refused_before_anything_is_sent() {
    let (fake, clock) = setup();
    for word in [
        "overview",
        "Overview",
        "ids",
        "presenter",
        "autofill",
        "DECLINE",
    ] {
        assert_eq!(
            check(
                &fake,
                &*clock,
                &crate::test_support::FakeZones::standard(),
                &key(),
                &id(CHURCH_ID),
                &id(word),
                None,
            )
            .unwrap_err(),
            ReadError::NotFound
        );
        assert_eq!(
            plans(&fake, &*clock, &key(), &id(word)).unwrap_err(),
            ReadError::NotFound
        );
    }
    assert!(fake.calls().is_empty());
}

#[test]
fn a_full_check_gives_the_expected_capture() {
    let (fake, clock) = setup();
    let capture = run_check(&fake, &clock);
    // Every read whole, but forms: a read-only key's forms list is never known to be all of them.
    assert_eq!(
        outcomes(&capture),
        READS
            .iter()
            .map(|w| (
                w.as_str(),
                if *w == FORMS {
                    Outcome::Truncated
                } else {
                    Outcome::Ok
                }
            ))
            .collect::<Vec<_>>()
    );
    assert_eq!(capture.church().id, id(CHURCH_ID));
    assert_eq!(
        capture.church().time_zone.as_ref().unwrap().as_str(),
        "America/Chicago"
    );
    assert_eq!(capture.started_at().as_str(), "2026-11-17T15:00:00Z");
    // The service is the plan's own day: the Thursday rehearsal isn't part of it.
    let service = capture.service().unwrap();
    assert_eq!(service.id, id(PLAN_ID));
    assert_eq!(service.starts_at.as_str(), "2026-11-22T15:00:00.000Z");
    assert_eq!(
        service.ends_at.as_ref().unwrap().as_str(),
        "2026-11-22T16:30:00.000Z"
    );
    // Roles with their wanted number; Sound has nobody (an open role).
    let positions: Vec<(&str, Option<&str>, Option<u32>)> = capture
        .positions()
        .iter()
        .map(|p| (p.id.as_str(), p.team_id.as_ref().map(Id::as_str), p.needed))
        .collect();
    assert_eq!(
        positions,
        vec![
            ("POSvocal", Some("GRPworship"), Some(2)),
            ("POSsound", Some("GRPworship"), Some(1)),
            ("POSgreet", Some("GRPwelcome"), Some(2)),
        ]
    );
    assert!(
        !capture
            .assignments()
            .iter()
            .any(|a| a.position_id == id("POSsound"))
    );
    // Accepted, Unconfirmed and Declined, each as itself.
    let answers: Vec<(&str, &str, Status)> = capture
        .assignments()
        .iter()
        .map(|a| (a.position_id.as_str(), a.person_id.as_str(), a.status))
        .collect();
    assert_eq!(
        answers,
        vec![
            ("POSvocal", "PERavery", Status::Accepted),
            ("POSvocal", "PERblake", Status::Unconfirmed),
            ("POSgreet", "PERcasey", Status::Declined),
        ]
    );
    // Drew is on another plan that morning (11:00 CST): busy then. Casey declined hers, so isn't.
    let busy: Vec<(&str, &str, &str)> = capture
        .busy()
        .unwrap()
        .iter()
        .map(|b| {
            (
                b.person_id.as_str(),
                b.starts_at.as_str(),
                b.ends_at.as_str(),
            )
        })
        .collect();
    assert_eq!(
        busy,
        vec![(
            "PERdrew",
            "2026-11-22T17:00:00.000Z",
            "2026-11-22T18:15:00.000Z"
        )]
    );
    assert_eq!(service.day.unwrap().to_string(), "2026-11-22");
    // Drew is on the worship team with no assignment.
    assert!(
        capture
            .team_members()
            .contains(&crate::capture::TeamMember {
                team_id: id("GRPworship"),
                person_id: id("PERdrew"),
            })
    );
    assert!(
        !capture
            .assignments()
            .iter()
            .any(|a| a.person_id == id("PERdrew"))
    );
    assert_eq!(capture.team_members().len(), 5);
    // Drew's blockout covers the Sunday at the service's own offset; Ellis's December one doesn't; Zed's (on no team)
    // is left out.
    let blockouts: Vec<(&str, &str, &str)> = capture
        .blockouts()
        .unwrap()
        .iter()
        .map(|b| {
            (
                b.person_id.as_str(),
                b.starts_at.as_str(),
                b.ends_at.as_str(),
            )
        })
        .collect();
    assert_eq!(
        blockouts,
        vec![
            (
                "PERdrew",
                "2026-11-22T00:00:00-06:00",
                "2026-11-23T00:00:00-06:00"
            ),
            (
                "PERellis",
                "2026-12-01T00:00:00-06:00",
                "2026-12-04T00:00:00-06:00"
            ),
        ]
    );
    let drew = &capture.blockouts().unwrap()[0];
    assert!(drew.starts_at.unix_millis() <= service.starts_at.unix_millis());
    assert!(drew.ends_at.unix_millis() >= service.ends_at.as_ref().unwrap().unix_millis());
    // Names for the people in the capture only.
    let names: Vec<(&str, &str)> = capture
        .names()
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    assert_eq!(
        names,
        vec![
            ("PERavery", "Avery Quillfeather"),
            ("PERblake", "Blake Marrowstone"),
            ("PERcasey", "Casey Thimbleton"),
            ("PERdrew", "Drew Pennywhistle"),
            ("PERellis", "Ellis Brackenfield"),
        ]
    );
    // Groups, events, forms, and the church's words as labels.
    let groups: Vec<(&str, Option<u32>)> = capture
        .groups()
        .iter()
        .map(|g| (g.id.as_str(), g.members))
        .collect();
    assert_eq!(
        groups,
        vec![
            ("GRPworship", Some(3)),
            ("GRPwelcome", Some(2)),
            ("GRPyouth", None)
        ]
    );
    assert_eq!(
        capture.events()[0].starts_at.as_str(),
        "2026-11-28T00:00:00.000Z"
    );
    assert_eq!(capture.events()[0].attendance, None);
    assert_eq!(capture.forms()[0].submissions, None);
    let labels: BTreeMap<String, &str> = capture
        .labels()
        .iter()
        .map(|(k, v)| (k.to_string(), v.as_str()))
        .collect();
    assert_eq!(labels["church"], "Cedar Hollow Fellowship");
    assert_eq!(labels["service"], "Sunday Gathering");
    assert_eq!(labels["position:POSsound"], "Sound");
    assert_eq!(labels["team:GRPworship"], "Worship Team");
    assert_eq!(labels["group:GRPyouth"], "Youth Night");
    assert_eq!(labels["event:EVTsupper"], "Harvest Supper");
    assert_eq!(labels["form:FRMfall"], "Fall Sign-up");
    assert!(!labels.contains_key("team:GRPyouth"));
    capture.valid().unwrap();
    // The JSON parses back to the same capture.
    let text = capture.to_json().unwrap();
    assert_eq!(SystemCapture::from_json(text.as_bytes()).unwrap(), capture);
    // Never a submissions read, never a write: every call a GET, the key only in the header.
    for call in fake.calls() {
        assert_eq!(call.method, "GET");
        assert!(!call.url.contains("formsubmissions"));
        assert!(!call.url.contains(&key_text()));
        assert_eq!(call.auth, format!("Bearer {}", key_text()));
    }
}

#[test]
fn names_are_only_in_names() {
    let (fake, clock) = setup();
    let capture = run_check(&fake, &clock);
    let mut value: Value = serde_json::from_str(&capture.to_json().unwrap()).unwrap();
    value.as_object_mut().unwrap().remove("names");
    let rest = value.to_string();
    for (_, name) in FICTIONAL {
        for part in name.split(' ') {
            assert!(!rest.contains(part), "{part}");
        }
    }
    assert!(!format!("{capture:?}").contains("Quillfeather"));
}

#[test]
fn a_bad_key_stops_the_check_at_the_church_read() {
    for answer in [raw(401, "{}"), raw(403, "[]")] {
        let (fake, clock) = setup();
        fake.set(&format!("/membership/churches/{CHURCH_ID}"), answer);
        let capture = run_check(&fake, &clock);
        assert_eq!(outcome(&capture, CHURCH), Outcome::KeyRefused);
        for read in &capture.reads()[1..] {
            assert_eq!(read.outcome, Outcome::NotRequested, "{:?}", read.read);
        }
        assert_eq!(fake.calls().len(), 1);
        assert!(
            capture.positions().is_empty()
                && capture.service().is_none()
                && capture.blockouts().is_none()
        );
        assert!(capture.names().is_empty());
    }
}

#[test]
fn a_200_that_carries_an_error_is_refused() {
    for body in [
        json!({"error": "Missing required parameters"}),
        json!({"errors": ["Login failed"]}),
    ] {
        let (fake, clock) = setup();
        fake.set(&format!("/doing/positions/plan/{PLAN_ID}"), ok(body));
        let capture = run_check(&fake, &clock);
        assert_eq!(outcome(&capture, POSITIONS), Outcome::Refused);
        assert!(capture.positions().is_empty());
        // What depends on positions isn't asked.
        assert_eq!(outcome(&capture, ASSIGNMENTS), Outcome::NotRequested);
        assert_eq!(outcome(&capture, GROUP_MEMBERS), Outcome::NotRequested);
        assert!(capture.assignments().is_empty() && capture.team_members().is_empty());
    }
}

#[test]
fn each_failure_has_its_word_and_leaves_its_part_empty() {
    let assignments = format!("/doing/assignments/plan/{PLAN_ID}");
    let cases: Vec<(Answer, Outcome)> = vec![
        (raw(401, "{}"), Outcome::Refused),
        (raw(404, "{}"), Outcome::NotFound),
        (raw(500, r#"{"errors":["x"]}"#), Outcome::Refused),
        (raw(302, ""), Outcome::Refused),
        (Answer::Fail(ReadError::Timeout), Outcome::Timeout),
        (Answer::Fail(ReadError::Unreachable), Outcome::Unreachable),
        (Answer::Fail(ReadError::TooLarge), Outcome::TooLarge),
        (raw(200, "[{\"id\": "), Outcome::InvalidResponse),
        (raw(200, "<html>Sign in</html>"), Outcome::InvalidResponse),
        (
            raw(
                200,
                r#"[{"id":"ASGone","positionId":"POSvocal","personId":"PERavery","personId":"PERzed","status":"Accepted"}]"#,
            ),
            Outcome::InvalidResponse,
        ),
        (ok(json!({"id": "ASGone"})), Outcome::InvalidResponse),
        (
            ok(
                json!([{"id": "ASGone", "positionId": "POSvocal", "personId": 42, "status": "Accepted"}]),
            ),
            Outcome::InvalidResponse,
        ),
        (
            ok(
                json!([{"id": "ASG one", "positionId": "POSvocal", "personId": "PERavery", "status": "Accepted"}]),
            ),
            Outcome::InvalidResponse,
        ),
        (
            ok(
                json!([{"id": "ASGone", "positionId": "POSvocal", "personId": "PERavery", "status": true}]),
            ),
            Outcome::InvalidResponse,
        ),
        (
            ok(
                json!([{"id": "ASGone", "positionId": "POSelsewhere", "personId": "PERavery", "status": "Accepted"}]),
            ),
            Outcome::InvalidResponse,
        ),
        (
            ok(
                json!([{"id": "ASGone", "positionId": "POSvocal", "personId": "PERavery", "status": "Accepted",
                       "planId": "PLAother"}]),
            ),
            Outcome::InvalidResponse,
        ),
    ];
    for (answer, expected) in cases {
        let (fake, clock) = setup();
        fake.set(&assignments, answer);
        let capture = run_check(&fake, &clock);
        assert_eq!(outcome(&capture, ASSIGNMENTS), expected);
        assert!(capture.assignments().is_empty(), "{expected:?}");
        // One failure doesn't stop the run; the rest is read (forms are never `ok`, see `the_forms_list_...`).
        assert_eq!(outcome(&capture, FORMS), Outcome::Truncated, "{expected:?}");
        assert!(!capture.positions().is_empty());
    }
}

#[test]
fn a_wrong_type_or_a_bad_id_rejects_the_read_it_is_in() {
    let positions = format!("/doing/positions/plan/{PLAN_ID}");
    for row in [
        json!({"id": "POSvocal", "count": "2"}),
        json!({"id": "POSvocal", "count": -1}),
        json!({"id": "POSvocal", "count": 1.5}),
        json!({"id": "POSvocal", "groupId": "GRP worship"}),
        json!({"id": "POSvocal", "groupId": 7}),
        json!({"id": "POSvocal", "name": ["Vocals"]}),
        json!({"id": "x".repeat(65)}),
        json!({"id": null}),
    ] {
        let (fake, clock) = setup();
        fake.set(&positions, ok(json!([row])));
        let capture = run_check(&fake, &clock);
        assert_eq!(
            outcome(&capture, POSITIONS),
            Outcome::InvalidResponse,
            "{row}"
        );
        assert!(capture.positions().is_empty());
    }
    // A church read for another church is refused too.
    let (fake, clock) = setup();
    fake.set(
        &format!("/membership/churches/{CHURCH_ID}"),
        ok(json!({"id": "CHUother", "name": "Another"})),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, CHURCH), Outcome::InvalidResponse);
    assert!(!capture.labels().contains_key(&LabelKey::Church));
}

#[test]
fn answer_words_are_matched_exactly() {
    for (word, expected) in [
        (json!("Accepted"), Status::Accepted),
        (json!("Unconfirmed"), Status::Unconfirmed),
        (json!("Declined"), Status::Declined),
        (json!("accepted"), Status::Unknown),
        (json!("DECLINED"), Status::Unknown),
        (json!("Tentative"), Status::Unknown),
        (json!(""), Status::Unknown),
        (Value::Null, Status::Unknown),
    ] {
        let (fake, clock) = setup();
        fake.set(
            &format!("/doing/assignments/plan/{PLAN_ID}"),
            ok(json!([{"id": "ASGone", "positionId": "POSvocal", "personId": "PERavery", "status": word}])),
        );
        let capture = run_check(&fake, &clock);
        assert_eq!(outcome(&capture, ASSIGNMENTS), Outcome::Ok);
        assert_eq!(capture.assignments()[0].status, expected, "{word}");
    }
}

#[test]
fn a_time_must_be_an_instant_and_end_after_it_starts() {
    for (start, end) in [
        ("2026-11-22T15:00:00", "2026-11-22T16:30:00"),
        ("2026-11-22 15:00:00", "2026-11-22 16:30:00"),
        ("2026-11-22T15:00:00.000Z", "2026-11-22T15:00:00.000Z"),
        ("2026-11-22T15:00:00.000Z", "2026-11-22T14:00:00.000Z"),
        ("2026-11-22T15:00:00.000000Z", "2026-11-22T16:00:00.000Z"),
    ] {
        let (fake, clock) = setup();
        fake.set(
            &format!("/doing/times/plan/{PLAN_ID}"),
            ok(json!([{"id": "TIMservice", "startTime": start, "endTime": end}])),
        );
        let capture = run_check(&fake, &clock);
        assert_eq!(
            outcome(&capture, TIMES),
            Outcome::InvalidResponse,
            "{start}"
        );
        assert!(capture.service().is_none());
        // With no service there is nothing to place blockouts against: they aren't read.
        assert_eq!(outcome(&capture, BLOCKOUTS), Outcome::NotRequested);
        assert!(capture.blockouts().is_none());
        assert!(!capture.labels().contains_key(&LabelKey::Service));
    }
    // `Z` and a numeric offset are both instants (b1-church-times.md 2.1).
    for (start, end) in [
        ("2026-11-22T15:00:00Z", "2026-11-22T16:30:00Z"),
        ("2026-11-22T09:00:00-06:00", "2026-11-22T10:30:00-06:00"),
    ] {
        let (fake, clock) = setup();
        fake.set(
            &format!("/doing/times/plan/{PLAN_ID}"),
            ok(json!([{"id": "TIMservice", "startTime": start, "endTime": end}])),
        );
        let capture = run_check(&fake, &clock);
        assert_eq!(outcome(&capture, TIMES), Outcome::Ok);
        assert_eq!(
            capture.service().unwrap().starts_at.unix_millis(),
            1_795_359_600_000
        );
    }
    // Only a rehearsal days before: no time on the plan's day, so no service, and the read says the plan's times
    // couldn't be placed.
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(json!([{"id": "TIMrehearse", "startTime": "2026-11-20T01:00:00.000Z", "endTime": null}])),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, TIMES), Outcome::Truncated);
    assert!(capture.service().is_none());
    // A service time without an end: the service has none.
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(json!([{"id": "TIMservice", "startTime": "2026-11-22T15:00:00.000Z"}])),
    );
    let capture = run_check(&fake, &clock);
    assert!(capture.service().unwrap().ends_at.is_none());
    // Without the church's zone (this Mac doesn't know it): times more than a day apart that could each be on the
    // plan's day are kept, and the read says it may hold another day's time (a Saturday morning rehearsal).
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(json!([
            {"id": "TIMsat", "startTime": "2026-11-21T14:00:00.000Z", "endTime": "2026-11-21T15:00:00.000Z"},
            {"id": "TIMsun", "startTime": "2026-11-22T15:00:00.000Z", "endTime": "2026-11-22T16:30:00.000Z"}
        ])),
    );
    let capture = check(
        &fake,
        &*clock,
        &crate::zones::NoZones,
        &key(),
        &id(CHURCH_ID),
        &id(PLAN_ID),
        None,
    )
    .unwrap();
    assert_eq!(outcome(&capture, TIMES), Outcome::Truncated);
    assert_eq!(
        capture.service().unwrap().starts_at.as_str(),
        "2026-11-21T14:00:00.000Z"
    );
}

/// Issue 45: a plan's times are merged into one span, so the capture says how many separate start times it has. The
/// page names a role's time only when there is one.
#[test]
fn the_service_says_how_many_start_times_the_plan_has() {
    for (times, expected) in [
        (
            json!([{"id": "TIMone", "startTime": "2026-11-22T15:00:00.000Z", "endTime": "2026-11-22T16:15:00.000Z"}]),
            1,
        ),
        (
            json!([
                {"id": "TIMfirst", "startTime": "2026-11-22T15:00:00.000Z", "endTime": "2026-11-22T16:15:00.000Z"},
                {"id": "TIMsecond", "startTime": "2026-11-22T17:00:00.000Z", "endTime": "2026-11-22T18:15:00.000Z"},
            ]),
            2,
        ),
        // Two times that start together are one start time.
        (
            json!([
                {"id": "TIMfirst", "startTime": "2026-11-22T15:00:00.000Z", "endTime": "2026-11-22T16:15:00.000Z"},
                {"id": "TIMsame", "startTime": "2026-11-22T15:00:00.000Z", "endTime": "2026-11-22T16:30:00.000Z"},
            ]),
            1,
        ),
        // A rehearsal on another day isn't part of the service, so it isn't counted.
        (
            json!([
                {"id": "TIMrehearse", "startTime": "2026-11-20T01:00:00.000Z", "endTime": "2026-11-20T02:00:00.000Z"},
                {"id": "TIMservice", "startTime": "2026-11-22T15:00:00.000Z", "endTime": "2026-11-22T16:15:00.000Z"},
            ]),
            1,
        ),
    ] {
        let (fake, clock) = setup();
        fake.set(&format!("/doing/times/plan/{PLAN_ID}"), ok(times.clone()));
        let capture = run_check(&fake, &clock);
        assert_eq!(outcome(&capture, TIMES), Outcome::Ok, "{times}");
        assert_eq!(capture.service().unwrap().times, Some(expected), "{times}");
    }
}

/// Issue 46 helpers: the plan's two Sunday service times (9:00 and 11:00 CST) with the teams each lists, and each
/// role's own time in the capture, as (start, end) text.
fn two_times(first: Value, second: Value) -> Value {
    json!([
        {"id": "TIMfirst", "planId": PLAN_ID, "startTime": "2026-11-22T15:00:00.000Z", "endTime": "2026-11-22T16:15:00.000Z",
         "teams": first, "serviceTimeType": "service"},
        {"id": "TIMsecond", "planId": PLAN_ID, "startTime": "2026-11-22T17:00:00.000Z", "endTime": "2026-11-22T18:15:00.000Z",
         "teams": second, "serviceTimeType": "service"},
    ])
}
const FIRST: (&str, &str) = ("2026-11-22T15:00:00Z", "2026-11-22T16:15:00Z");
const SECOND: (&str, &str) = ("2026-11-22T17:00:00Z", "2026-11-22T18:15:00Z");
fn role_times(capture: &SystemCapture) -> Vec<(String, Option<(i64, i64)>)> {
    capture
        .positions()
        .iter()
        .map(|p| {
            (
                p.id.as_str().to_owned(),
                p.time
                    .as_ref()
                    .map(|t| (t.starts_at.unix_millis(), t.ends_at.unix_millis())),
            )
        })
        .collect()
}
fn span(times: (&str, &str)) -> Option<(i64, i64)> {
    Some((
        Time::parse(times.0).unwrap().unix_millis(),
        Time::parse(times.1).unwrap().unix_millis(),
    ))
}
fn expected(
    sound: Option<(i64, i64)>,
    vocal: Option<(i64, i64)>,
    greet: Option<(i64, i64)>,
) -> Vec<(String, Option<(i64, i64)>)> {
    // The capture keeps positions in B1's order: Vocals, Sound, Greeter.
    vec![
        ("POSvocal".to_owned(), vocal),
        ("POSsound".to_owned(), sound),
        ("POSgreet".to_owned(), greet),
    ]
}

/// Issue 46: B1 ties teams to times (each plan time's `teams`, the comma-joined position `categoryName`s B1's admin page
/// calls "Needed Serving Teams"). A role whose category is on exactly one of the plan's service times serves at that
/// time; on several, or on none, its own time isn't known.
#[test]
fn a_role_serves_at_the_one_service_time_that_lists_its_category() {
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(two_times(json!("Worship,Technical"), json!("Worship"))),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, TIMES), Outcome::Ok);
    assert_eq!(capture.service().unwrap().times, Some(2));
    // Sound (Technical) is on the first time only; Vocals (Worship) is on both; Greeter (Hospitality) is on neither.
    assert_eq!(role_times(&capture), expected(span(FIRST), None, None));
    assert!(capture.valid().is_ok());

    // Each on its own time.
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(two_times(json!("Technical,Hospitality"), json!("Worship"))),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(
        role_times(&capture),
        expected(span(FIRST), span(SECOND), span(FIRST))
    );
}

/// With one start time every role serves at it, as before: no role carries a time of its own, so a capture of such a
/// plan is what it was before issue 46.
#[test]
fn a_plan_with_one_start_time_gives_no_role_a_time_of_its_own() {
    let (fake, clock) = setup();
    let capture = run_check(&fake, &clock);
    assert_eq!(capture.service().unwrap().times, Some(1));
    assert_eq!(role_times(&capture), expected(None, None, None));
    let json = capture.to_json().unwrap();
    assert!(!json.contains("\"time\""), "{json}");
}

/// A category is matched whole and exactly, as B1's admin page writes the list (joined by commas, nothing trimmed):
/// never by a part of a name, by letter case, or by spaces around it. ("Worship Technical" on the first time also
/// holds "Worship", which takes Vocals' time away: the next test.)
#[test]
fn a_category_is_matched_whole_and_exactly() {
    for teams in ["Tech", "technical", "Technical Team"] {
        let (fake, clock) = setup();
        fake.set(
            &format!("/doing/times/plan/{PLAN_ID}"),
            ok(two_times(json!(teams), json!("Worship"))),
        );
        let capture = run_check(&fake, &clock);
        assert_eq!(
            role_times(&capture),
            expected(None, span(SECOND), None),
            "{teams:?}"
        );
    }
    // An entry with a space at either end is a name with a comma in it, split apart ("Kids, Nursery" left from a
    // category since renamed): its parts could pass for another category, so no role of the plan gets a time.
    for teams in [" Technical", "Technical ", "Hospitality, Technical"] {
        let (fake, clock) = setup();
        fake.set(
            &format!("/doing/times/plan/{PLAN_ID}"),
            ok(two_times(json!(teams), json!("Worship"))),
        );
        assert_eq!(
            role_times(&run_check(&fake, &clock)),
            expected(None, None, None),
            "{teams:?}"
        );
    }
    // Empty entries (a leading, doubled or trailing comma) are nothing, as B1 drops them.
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(two_times(json!(",Technical,,"), json!("Worship"))),
    );
    assert_eq!(
        role_times(&run_check(&fake, &clock)),
        expected(span(FIRST), span(SECOND), None)
    );
}

/// Review L2: B1's server and volunteer calendar match a category by part of the list's text ("Tech" inside
/// "Technical"), letter case as written. A category whose name is inside an entry of another service time may be placed
/// there by B1 too, so its role gets no time of its own. Ozzie also does so in any letter case ("worship team", "WORSHIP
/// NIGHT"), stricter than B1 on purpose. An entry on the role's own time, or on a rehearsal, changes nothing.
#[test]
fn a_category_inside_an_entry_of_another_service_time_has_no_time_of_its_own() {
    let times_of = |first: Value, second: Value| {
        let (fake, clock) = setup();
        fake.set(
            &format!("/doing/times/plan/{PLAN_ID}"),
            ok(two_times(first, second)),
        );
        role_times(&run_check(&fake, &clock))
    };
    // "Worship" is inside "Worship Technical" and "Worship Leaders" on the other time, and, in lower case, inside "worship
    // team" and "WORSHIP NIGHT": Vocals has no time. Sound (Technical) keeps the one time that names it, whose name is in
    // no entry of the other.
    for (first, second, sound) in [
        ("Worship Technical", "Worship", None),
        ("Worship", "Technical,Worship Leaders", span(SECOND)),
        ("Worship", "Technical,worship team", span(SECOND)),
        ("WORSHIP NIGHT", "Worship,Technical", span(SECOND)),
    ] {
        assert_eq!(
            times_of(json!(first), json!(second)),
            expected(sound, None, None),
            "{first:?} / {second:?}"
        );
    }
    // An entry holding the name on the role's own time is still that time.
    assert_eq!(
        times_of(json!("Worship,Worship Leaders"), json!("Technical")),
        expected(span(SECOND), span(FIRST), None)
    );
    // Every entry counts, whether or not a role of the plan has it: "Hospitality Desk" is no role's category here.
    assert_eq!(
        times_of(json!("Hospitality"), json!("Worship,Hospitality Desk")),
        expected(None, span(SECOND), None)
    );

    // Sound's category "Tech" against "Technical" on the other time: no time. The other way round, "Technical" on one
    // time with "Tech" on the other: B1 never reads "Technical" inside "Tech", so Sound keeps its time.
    let tech = |category: &str, first: &str, second: &str| {
        let (fake, clock) = setup();
        fake.set(
            &format!("/doing/positions/plan/{PLAN_ID}"),
            ok(json!([
                {"id": "POSvocal", "planId": PLAN_ID, "categoryName": "Worship", "name": "Vocals", "count": 2, "groupId": "GRPworship"},
                {"id": "POSsound", "planId": PLAN_ID, "categoryName": category, "name": "Sound", "count": 1, "groupId": "GRPworship"},
                {"id": "POSgreet", "planId": PLAN_ID, "categoryName": "Hospitality", "name": "Greeter", "count": 2, "groupId": "GRPwelcome"},
            ])),
        );
        fake.set(
            &format!("/doing/times/plan/{PLAN_ID}"),
            ok(two_times(json!(first), json!(second))),
        );
        role_times(&run_check(&fake, &clock))
    };
    assert_eq!(
        tech("Tech", "Tech", "Technical,Worship"),
        expected(None, span(SECOND), None)
    );
    assert_eq!(
        tech("Technical", "Technical", "Tech,Worship"),
        expected(span(FIRST), span(SECOND), None)
    );
    // Stricter than B1 on purpose: B1 minds case, so it wouldn't read "Media" inside "Multimedia"; Ozzie still gives
    // Sound no time.
    assert_eq!(
        tech("Media", "Media", "Multimedia,Worship"),
        expected(None, span(SECOND), None)
    );

    // A service time of another day counts (a Saturday "Worship Night" in the same plan); a rehearsal doesn't.
    let with = |extra: Value| {
        let (fake, clock) = setup();
        let mut times = two_times(json!("Technical"), json!("Worship"));
        times.as_array_mut().unwrap().push(extra);
        fake.set(&format!("/doing/times/plan/{PLAN_ID}"), ok(times));
        role_times(&run_check(&fake, &clock))
    };
    assert_eq!(
        with(
            json!({"id": "TIMsat", "startTime": "2026-11-21T23:00:00.000Z", "endTime": "2026-11-22T00:15:00.000Z",
                   "teams": "Worship Night", "serviceTimeType": "service"})
        ),
        expected(span(FIRST), None, None)
    );
    assert_eq!(
        with(
            json!({"id": "TIMrehearse", "startTime": "2026-11-22T13:00:00.000Z", "endTime": "2026-11-22T14:00:00.000Z",
                   "teams": "Worship Team,Technical Crew", "serviceTimeType": "rehearsal"})
        ),
        expected(span(FIRST), span(SECOND), None)
    );
}

/// Three service times, each naming one category: each role at its own. A category on two of the three has none.
#[test]
fn three_service_times_give_each_role_the_one_that_names_it() {
    const THIRD: (&str, &str) = ("2026-11-22T19:00:00Z", "2026-11-22T20:15:00Z");
    let three = |third: &str, second: &str| {
        let mut times = two_times(json!("Technical"), json!(second));
        times.as_array_mut().unwrap().push(
            json!({"id": "TIMthird", "planId": PLAN_ID, "startTime": "2026-11-22T19:00:00.000Z",
                   "endTime": "2026-11-22T20:15:00.000Z", "teams": third, "serviceTimeType": "service"}),
        );
        let (fake, clock) = setup();
        fake.set(&format!("/doing/times/plan/{PLAN_ID}"), ok(times));
        run_check(&fake, &clock)
    };
    let capture = three("Hospitality", "Worship");
    assert_eq!(outcome(&capture, TIMES), Outcome::Ok);
    assert_eq!(capture.service().unwrap().times, Some(3));
    assert_eq!(
        capture
            .service()
            .unwrap()
            .ends_at
            .as_ref()
            .map(Time::unix_millis),
        Some(Time::parse(THIRD.1).unwrap().unix_millis())
    );
    assert_eq!(
        role_times(&capture),
        expected(span(FIRST), span(SECOND), span(THIRD))
    );
    assert!(capture.valid().is_ok());
    // Worship on the second and third times: Vocals has none; the others keep theirs.
    assert_eq!(
        role_times(&three("Hospitality,Worship", "Worship")),
        expected(span(FIRST), None, span(THIRD))
    );
}

/// Times that overlap (a 9:00 to 12:15 time beside 9:00 to 10:15 and 11:00 to 12:15): each category named on one of
/// them serves at that one, the long one included. Two start times, so the service is the whole span.
#[test]
fn overlapping_service_times_give_each_role_the_one_that_names_it() {
    const LONG: (&str, &str) = ("2026-11-22T15:00:00Z", "2026-11-22T18:15:00Z");
    let (fake, clock) = setup();
    let mut times = two_times(json!("Worship"), json!("Technical"));
    times.as_array_mut().unwrap().push(
        json!({"id": "TIMlong", "planId": PLAN_ID, "startTime": "2026-11-22T15:00:00.000Z",
               "endTime": "2026-11-22T18:15:00.000Z", "teams": "Hospitality", "serviceTimeType": "service"}),
    );
    fake.set(&format!("/doing/times/plan/{PLAN_ID}"), ok(times));
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, TIMES), Outcome::Ok);
    assert_eq!(capture.service().unwrap().times, Some(2));
    assert_eq!(
        role_times(&capture),
        expected(span(SECOND), span(FIRST), span(LONG))
    );
    assert!(capture.valid().is_ok());
    // The long time also names Worship: Vocals is on two times, so has none.
    let (fake, clock) = setup();
    let mut times = two_times(json!("Worship"), json!("Technical"));
    times.as_array_mut().unwrap().push(
        json!({"id": "TIMlong", "planId": PLAN_ID, "startTime": "2026-11-22T15:00:00.000Z",
               "endTime": "2026-11-22T18:15:00.000Z", "teams": "Hospitality,Worship", "serviceTimeType": "service"}),
    );
    fake.set(&format!("/doing/times/plan/{PLAN_ID}"), ok(times));
    assert_eq!(
        role_times(&run_check(&fake, &clock)),
        expected(span(SECOND), None, span(LONG))
    );
}

/// Positions cut at the cap: which categories the plan has isn't whole, so no role gets a time of its own, even one
/// whose category is named on exactly one time.
#[test]
fn no_role_gets_its_own_time_when_the_roles_are_cut_at_the_cap() {
    let (fake, clock) = setup();
    let mut many = vec![
        json!({"id": "POSsound", "planId": PLAN_ID, "categoryName": "Technical", "name": "Sound", "count": 1, "groupId": "GRPworship"}),
    ];
    many.extend((0..MAX_POSITIONS).map(|n| {
        json!({"id": format!("POS{n}"), "planId": PLAN_ID, "categoryName": "Worship", "name": "Vocals", "count": 1, "groupId": "GRPworship"})
    }));
    fake.set(
        &format!("/doing/positions/plan/{PLAN_ID}"),
        ok(Value::Array(many)),
    );
    fake.set(&format!("/doing/assignments/plan/{PLAN_ID}"), ok(json!([])));
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(two_times(json!("Technical"), json!("Worship"))),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, POSITIONS), Outcome::Truncated);
    assert_eq!(capture.positions().len(), MAX_POSITIONS);
    assert_eq!(capture.positions()[0].id.as_str(), "POSsound");
    assert_eq!(capture.service().unwrap().times, Some(2));
    assert!(capture.positions().iter().all(|p| p.time.is_none()));
    // One fewer role, read whole: Sound has its time.
    let (fake, clock) = setup();
    let mut whole = vec![
        json!({"id": "POSsound", "planId": PLAN_ID, "categoryName": "Technical", "name": "Sound", "count": 1, "groupId": "GRPworship"}),
    ];
    whole.extend((1..MAX_POSITIONS).map(|n| {
        json!({"id": format!("POS{n}"), "planId": PLAN_ID, "categoryName": "Worship", "name": "Vocals", "count": 1, "groupId": "GRPworship"})
    }));
    fake.set(
        &format!("/doing/positions/plan/{PLAN_ID}"),
        ok(Value::Array(whole)),
    );
    fake.set(&format!("/doing/assignments/plan/{PLAN_ID}"), ok(json!([])));
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(two_times(json!("Technical"), json!("Worship"))),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, POSITIONS), Outcome::Ok);
    let sound = capture.positions()[0].time.as_ref().unwrap();
    assert_eq!(
        Some((sound.starts_at.unix_millis(), sound.ends_at.unix_millis())),
        span(FIRST)
    );
}

/// A plan on New Zealand's clocks-change weekends: B1's stored day can't be told from the real one there (`real_day`),
/// so which times are the service isn't certain and no role gets a time of its own. On a US clocks-back Sunday the day
/// is known and B1's times are exact instants, so each role keeps its time.
#[test]
fn a_clocks_change_weekend_where_the_day_cant_be_told_gives_no_role_a_time() {
    let zoned = |zone: &str, now: &str, stored: &str, first: (&str, &str), second: (&str, &str)| {
        let clock = FakeClock::at(Time::parse(now).unwrap().unix_millis());
        let fake = fake_b1(clock.clone());
        fake.set(
            &format!("/membership/churches/{CHURCH_ID}"),
            ok(json!({"id": CHURCH_ID, "name": "Cedar Hollow Fellowship", "timeZone": zone})),
        );
        fake.set(
            &format!("/doing/plans/{PLAN_ID}"),
            ok(json!({"id": PLAN_ID, "name": "Sunday Gathering", "serviceDate": stored})),
        );
        fake.set(
            &format!("/doing/times/plan/{PLAN_ID}"),
            ok(json!([
                {"id": "TIMfirst", "planId": PLAN_ID, "startTime": first.0, "endTime": first.1, "teams": "Technical", "serviceTimeType": "service"},
                {"id": "TIMsecond", "planId": PLAN_ID, "startTime": second.0, "endTime": second.1, "teams": "Worship", "serviceTimeType": "service"},
            ])),
        );
        let zone = crate::capture::ZoneName::new(zone).unwrap();
        check(
            &fake,
            &*clock,
            &crate::test_support::FakeZones::standard(),
            &key(),
            &id(CHURCH_ID),
            &id(PLAN_ID),
            Some(&zone),
        )
        .unwrap()
    };
    // Auckland, clocks forward on Sunday 2026-09-27 (B1 stores the 26th): 9:00 and 11:00 NZDT.
    let forward = zoned(
        "Pacific/Auckland",
        "2026-09-24T00:00:00Z",
        "2026-09-26T00:00:00.000Z",
        ("2026-09-26T20:00:00.000Z", "2026-09-26T21:15:00.000Z"),
        ("2026-09-26T22:00:00.000Z", "2026-09-26T23:15:00.000Z"),
    );
    assert_eq!(outcome(&forward, TIMES), Outcome::Truncated);
    assert!(forward.positions().iter().all(|p| p.time.is_none()));
    // Auckland, clocks back on Sunday 2026-04-05 (B1 stores the 4th): 9:00 and 11:00 NZST.
    let back = zoned(
        "Pacific/Auckland",
        "2026-04-02T00:00:00Z",
        "2026-04-04T00:00:00.000Z",
        ("2026-04-04T21:00:00.000Z", "2026-04-04T22:15:00.000Z"),
        ("2026-04-04T23:00:00.000Z", "2026-04-05T00:15:00.000Z"),
    );
    assert_eq!(outcome(&back, TIMES), Outcome::Truncated);
    assert!(back.positions().iter().all(|p| p.time.is_none()));
    // Chicago, clocks back on Sunday 2026-11-01: 9:00 and 11:00 CST, the day known.
    let chicago = zoned(
        "America/Chicago",
        "2026-10-29T00:00:00Z",
        "2026-11-01T00:00:00.000Z",
        ("2026-11-01T15:00:00.000Z", "2026-11-01T16:15:00.000Z"),
        ("2026-11-01T17:00:00.000Z", "2026-11-01T18:15:00.000Z"),
    );
    assert_eq!(outcome(&chicago, TIMES), Outcome::Ok);
    assert_eq!(
        role_times(&chicago),
        expected(
            span(("2026-11-01T15:00:00Z", "2026-11-01T16:15:00Z")),
            span(("2026-11-01T17:00:00Z", "2026-11-01T18:15:00Z")),
            None
        )
    );
}

/// A service time with no team ticked (no list, or an empty one) is a plan still being set up: the roles the other
/// times name may serve at it too, so no role gets a time of its own (review M1). A rehearsal's list doesn't matter.
#[test]
fn a_service_time_that_names_no_team_leaves_every_role_without_its_own_time() {
    for second in [json!(null), json!(""), json!(",")] {
        let (fake, clock) = setup();
        fake.set(
            &format!("/doing/times/plan/{PLAN_ID}"),
            ok(two_times(json!("Worship,Technical"), second.clone())),
        );
        let capture = run_check(&fake, &clock);
        assert_eq!(outcome(&capture, TIMES), Outcome::Ok, "{second}");
        assert_eq!(role_times(&capture), expected(None, None, None), "{second}");
    }
    let (fake, clock) = setup();
    let mut times = two_times(json!("Technical"), json!("Worship"));
    times.as_array_mut().unwrap().push(
        json!({"id": "TIMrehearse", "startTime": "2026-11-22T13:00:00.000Z",
        "endTime": "2026-11-22T14:00:00.000Z", "teams": "", "serviceTimeType": "rehearsal"}),
    );
    fake.set(&format!("/doing/times/plan/{PLAN_ID}"), ok(times));
    assert_eq!(
        role_times(&run_check(&fake, &clock)),
        expected(span(FIRST), span(SECOND), None)
    );
}

/// A category named only on a service time of another day (a Saturday service in a Sunday plan) has no time in this
/// service; and two rows of one time (the same start and end) that both name a category are one time.
#[test]
fn a_category_on_another_days_time_only_has_no_time_and_a_repeated_row_is_one_time() {
    let (fake, clock) = setup();
    let mut times = two_times(json!("Hospitality"), json!("Worship"));
    times.as_array_mut().unwrap().push(
        json!({"id": "TIMsat", "startTime": "2026-11-21T23:00:00.000Z",
        "endTime": "2026-11-22T00:15:00.000Z", "teams": "Technical", "serviceTimeType": "service"}),
    );
    fake.set(&format!("/doing/times/plan/{PLAN_ID}"), ok(times));
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, TIMES), Outcome::Ok);
    assert_eq!(
        role_times(&capture),
        expected(None, span(SECOND), span(FIRST))
    );

    let (fake, clock) = setup();
    let mut times = two_times(json!("Technical"), json!("Worship"));
    times.as_array_mut().unwrap().push(
        json!({"id": "TIMagain", "startTime": "2026-11-22T15:00:00.000Z",
        "endTime": "2026-11-22T16:15:00.000Z", "teams": "Technical", "serviceTimeType": "service"}),
    );
    fake.set(&format!("/doing/times/plan/{PLAN_ID}"), ok(times));
    assert_eq!(
        role_times(&run_check(&fake, &clock)),
        expected(span(FIRST), span(SECOND), None)
    );
}

/// A category name with a comma in it can't be split out of the list, and its parts could pass for another category
/// ("Kids" inside "Kids, Nursery"). So when any role of the plan has such a category, no role gets a time of its own.
#[test]
fn a_category_with_a_comma_leaves_every_role_without_its_own_time() {
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/positions/plan/{PLAN_ID}"),
        ok(json!([
            {"id": "POSvocal", "planId": PLAN_ID, "categoryName": "Worship", "name": "Vocals", "count": 2, "groupId": "GRPworship"},
            {"id": "POSsound", "planId": PLAN_ID, "categoryName": "Worship, Technical", "name": "Sound", "count": 1, "groupId": "GRPworship"},
            {"id": "POSgreet", "planId": PLAN_ID, "categoryName": "Hospitality", "name": "Greeter", "count": 2, "groupId": "GRPwelcome"},
        ])),
    );
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(two_times(json!("Worship, Technical"), json!("Hospitality"))),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, TIMES), Outcome::Ok);
    assert_eq!(role_times(&capture), expected(None, None, None));
}

/// A role with no category, and a time with no `teams` (or one that isn't text), say nothing: the role's own time
/// isn't known. Neither refuses the read, which was whole before these fields were looked at.
#[test]
fn a_missing_or_odd_category_or_team_list_says_nothing_and_refuses_nothing() {
    for (first, second) in [
        (json!(null), json!("Worship")),
        (json!(["Technical"]), json!("Worship")),
        (json!(7), json!("Worship")),
    ] {
        let (fake, clock) = setup();
        fake.set(
            &format!("/doing/times/plan/{PLAN_ID}"),
            ok(two_times(first.clone(), second)),
        );
        let capture = run_check(&fake, &clock);
        assert_eq!(outcome(&capture, TIMES), Outcome::Ok, "{first}");
        // A list that is missing or isn't text leaves every role of the plan without a time of its own.
        assert_eq!(role_times(&capture), expected(None, None, None), "{first}");
    }
    for category in [json!(null), json!(""), json!(7)] {
        let (fake, clock) = setup();
        fake.set(
            &format!("/doing/positions/plan/{PLAN_ID}"),
            ok(json!([
                {"id": "POSvocal", "planId": PLAN_ID, "categoryName": "Worship", "name": "Vocals", "count": 2, "groupId": "GRPworship"},
                {"id": "POSsound", "planId": PLAN_ID, "categoryName": category, "name": "Sound", "count": 1, "groupId": "GRPworship"},
                {"id": "POSgreet", "planId": PLAN_ID, "categoryName": "Hospitality", "name": "Greeter", "count": 2, "groupId": "GRPwelcome"},
            ])),
        );
        fake.set(
            &format!("/doing/times/plan/{PLAN_ID}"),
            ok(two_times(json!("Technical,Hospitality"), json!("Worship"))),
        );
        let capture = run_check(&fake, &clock);
        assert_eq!(outcome(&capture, POSITIONS), Outcome::Ok, "{category}");
        // A category that isn't text makes every category on the plan untrusted.
        let (vocal, greet) = if category.is_number() {
            (None, None)
        } else {
            (span(SECOND), span(FIRST))
        };
        assert_eq!(
            role_times(&capture),
            expected(None, vocal, greet),
            "{category}"
        );
    }
}

/// Only the service's own times count. A category also listed on a service time of another day (a Saturday service in
/// the same plan) serves at more than one time, so its role's time isn't known; a rehearsal's list is never read as a
/// service time; and when any of the service's times has no end, no role gets a time (the service has no end then, and
/// the check can't place anyone in it).
#[test]
fn only_whole_service_times_on_the_plans_day_give_a_role_its_time() {
    let third = |extra: Value| {
        let mut times = two_times(json!("Technical"), json!("Worship"));
        times.as_array_mut().unwrap().push(extra);
        times
    };
    // A Saturday 17:00 CST service in the same plan that also needs Technical.
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(third(json!({"id": "TIMsat", "startTime": "2026-11-21T23:00:00.000Z", "endTime": "2026-11-22T00:15:00.000Z",
                        "teams": "Technical", "serviceTimeType": "service"}))),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(capture.service().unwrap().times, Some(2));
    assert_eq!(role_times(&capture), expected(None, span(SECOND), None));

    // A rehearsal that lists Technical changes nothing.
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(third(json!({"id": "TIMrehearse", "startTime": "2026-11-22T13:00:00.000Z", "endTime": "2026-11-22T14:00:00.000Z",
                        "teams": "Technical,Worship", "serviceTimeType": "rehearsal"}))),
    );
    assert_eq!(
        role_times(&run_check(&fake, &clock)),
        expected(span(FIRST), span(SECOND), None)
    );

    // The first time has no end, so the service has none and the check can't place anyone: no role gets a time.
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(json!([
            {"id": "TIMfirst", "startTime": "2026-11-22T15:00:00.000Z", "endTime": null, "teams": "Technical", "serviceTimeType": "service"},
            {"id": "TIMsecond", "startTime": "2026-11-22T17:00:00.000Z", "endTime": "2026-11-22T18:15:00.000Z", "teams": "Worship", "serviceTimeType": "service"},
        ])),
    );
    assert_eq!(
        role_times(&run_check(&fake, &clock)),
        expected(None, None, None)
    );

    // Two rows that start together but end apart, both listing Technical: more than one time, so not known.
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(third(json!({"id": "TIMsame", "startTime": "2026-11-22T15:00:00.000Z", "endTime": "2026-11-22T16:45:00.000Z",
                        "teams": "Technical", "serviceTimeType": "service"}))),
    );
    assert_eq!(
        role_times(&run_check(&fake, &clock)),
        expected(None, span(SECOND), None)
    );
}

/// A role's time is given only from reads that were whole and placed in the church's own zone: with the times read cut
/// short, or no zone this Mac knows, which times are the service isn't certain.
#[test]
fn no_role_gets_its_own_time_from_times_that_arent_certain() {
    // A time of a type B1 doesn't name: the times read is cut short.
    let (fake, clock) = setup();
    let mut times = two_times(json!("Technical"), json!("Worship"));
    times.as_array_mut().unwrap().push(
        json!({"id": "TIModd", "startTime": "2026-11-22T19:00:00.000Z",
        "endTime": "2026-11-22T20:00:00.000Z", "teams": "", "serviceTimeType": "potluck"}),
    );
    fake.set(&format!("/doing/times/plan/{PLAN_ID}"), ok(times));
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, TIMES), Outcome::Truncated);
    assert_eq!(role_times(&capture), expected(None, None, None));

    // No zone: the church has none, and none was supplied.
    let (fake, clock) = setup();
    fake.set(
        &format!("/membership/churches/{CHURCH_ID}"),
        ok(json!({"id": CHURCH_ID, "name": "Cedar Hollow Fellowship", "timeZone": null})),
    );
    fake.set(
        &format!("/doing/times/plan/{PLAN_ID}"),
        ok(two_times(json!("Technical"), json!("Worship"))),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(capture.service().unwrap().times, Some(2));
    assert_eq!(role_times(&capture), expected(None, None, None));
}

#[test]
fn blockouts_follow_b1s_own_day_rule_against_the_service() {
    // Chicago, b1-church-times.md 2.1 and 2.3: Sunday 2026-11-22, 9:00 to 10:15 CST is 15:00Z to 16:15Z; an evening
    // service at 19:00 CST is 01:00Z to 02:00Z on the Monday.
    let day = Date::parse("2026-11-22").unwrap();
    let service = |start: &str, end: &str| crate::capture::Service {
        id: id(PLAN_ID),
        day: Some(day),
        starts_at: Time::parse(start).unwrap(),
        ends_at: Some(Time::parse(end).unwrap()),
        shared: None,
        times: None,
    };
    let morning = service("2026-11-22T15:00:00.000Z", "2026-11-22T16:15:00.000Z");
    let evening = service("2026-11-23T01:00:00.000Z", "2026-11-23T02:00:00.000Z");
    let meets = |first: &str, last: &str, s: &crate::capture::Service| {
        let (a, b) = blockout_moments(
            Date::parse(first).unwrap(),
            Date::parse(last).unwrap(),
            day,
            s,
        )
        .unwrap();
        assert!(b.unix_millis() > a.unix_millis());
        let (s0, s1) = (
            s.starts_at.unix_millis(),
            s.ends_at.as_ref().unwrap().unix_millis(),
        );
        a.unix_millis() < s1 && b.unix_millis() > s0
    };
    for s in [&morning, &evening] {
        // Inclusive of both days: blocked when first <= plan day <= last.
        assert!(meets("2026-11-20", "2026-11-22", s));
        assert!(meets("2026-11-22", "2026-11-22", s));
        assert!(meets("2026-11-22", "2026-11-30", s));
        // Not blocked on the day before or after, however the UTC days fall.
        assert!(!meets("2026-11-21", "2026-11-21", s));
        assert!(!meets("2026-11-23", "2026-11-23", s));
        assert!(!meets("2026-11-23", "2026-12-01", s));
        assert!(!meets("2026-11-01", "2026-11-21", s));
    }
    // The fixture's same-day blockout is written as its UTC day, already covering the morning service.
    let (a, b) = blockout_moments(day, day, day, &morning).unwrap();
    assert_eq!(
        (a.as_str(), b.as_str()),
        ("2026-11-22T00:00:00Z", "2026-11-23T00:00:00Z")
    );
    // For the evening service it is widened to cover it.
    let (_, b) = blockout_moments(day, day, day, &evening).unwrap();
    assert_eq!(b.as_str(), "2026-11-23T02:00:00Z");
}

#[test]
fn repeating_events_are_left_out_by_design_and_the_read_is_whole() {
    let (fake, clock) = setup();
    fake.set(
        "/content/events/timeline",
        ok(json!([
            {"id": "EVTsupper", "title": "Harvest Supper", "start": "2026-11-28T00:00:00.000Z",
             "end": "2026-11-28T02:00:00.000Z", "recurrenceRule": null},
            {"id": "EVTweekly", "title": "Sunday Gathering", "start": "2026-11-22T15:00:00.000Z",
             "end": "2026-11-22T16:15:00.000Z", "recurrenceRule": "FREQ=WEEKLY;BYDAY=SU",
             "exceptionDates": ["2026-12-06T15:00:00.000Z"]}
        ])),
    );
    let capture = run_check(&fake, &clock);
    // Left out by design (facts.ts says so), never a read cut short: the check isn't partial for it (round 3).
    assert_eq!(outcome(&capture, EVENTS), Outcome::Ok);
    assert_eq!(capture.events().len(), 1);
    assert_eq!(capture.events()[0].id, id("EVTsupper"));
    assert!(
        !capture
            .labels()
            .contains_key(&LabelKey::Event(id("EVTweekly")))
    );
}

#[test]
fn a_day_is_accepted_only_where_it_cant_be_a_shifted_day() {
    assert_eq!(b1_day("2026-11-22").unwrap().to_string(), "2026-11-22");
    assert_eq!(
        b1_day("2026-11-22T00:00:00Z").unwrap().to_string(),
        "2026-11-22"
    );
    assert_eq!(
        b1_day("2026-11-22T00:00:00.000Z").unwrap().to_string(),
        "2026-11-22"
    );
    for text in [
        "2026-11-22T06:00:00.000Z",
        "2026-11-21T23:00:00.000Z",
        "2026-11-22T00:00:00-06:00",
        "2026-11-22T00:00:00",
        "2026-02-30",
        "11/22/2026",
        "",
    ] {
        assert!(b1_day(text).is_none(), "{text}");
    }
    let (fake, clock) = setup();
    fake.set(
        "/doing/blockoutDates/upcoming",
        ok(json!([{"personId": "PERdrew", "startDate": "2026-11-22T06:00:00.000Z", "endDate": "2026-11-22"}])),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, BLOCKOUTS), Outcome::InvalidResponse);
    assert!(capture.blockouts().is_none());
    // A blockout that ends before it starts is refused.
    let (fake, clock) = setup();
    fake.set(
        "/doing/blockoutDates/upcoming",
        ok(json!([{"personId": "PERdrew", "startDate": "2026-11-23", "endDate": "2026-11-22"}])),
    );
    assert_eq!(
        outcome(&run_check(&fake, &clock), BLOCKOUTS),
        Outcome::InvalidResponse
    );
}

#[test]
fn rate_limited_stops_the_run_with_a_capped_wait() {
    let (fake, clock) = setup();
    fake.set(
        &format!("/doing/positions/plan/{PLAN_ID}"),
        Answer::Retry(429, "3600"),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, POSITIONS), Outcome::RateLimited);
    let after: Vec<Outcome> = capture.reads()[3..].iter().map(|r| r.outcome).collect();
    assert!(
        after.iter().all(|o| *o == Outcome::NotRequested),
        "{after:?}"
    );
    assert_eq!(fake.calls().len(), 3);
    // The wait it asked for, capped, is what plans() and verify_key() give back.
    let (fake, clock) = setup();
    fake.set("/doing/plans/overview", Answer::Retry(429, "3600"));
    assert_eq!(
        plans(&fake, &*clock, &key(), &id(CHURCH_ID)).unwrap_err(),
        ReadError::RateLimited(Some(Duration::from_secs(60)))
    );
}

#[test]
fn three_failures_in_a_row_stop_the_run() {
    let (fake, clock) = setup();
    fake.set(&format!("/doing/plans/{PLAN_ID}"), raw(500, "{}"));
    fake.set(&format!("/doing/positions/plan/{PLAN_ID}"), raw(500, "{}"));
    fake.set("/membership/groups", Answer::Fail(ReadError::Unreachable));
    let capture = run_check(&fake, &clock);
    assert_eq!(
        outcomes(&capture),
        vec![
            ("b1.church", Outcome::Ok),
            ("b1.plans", Outcome::Refused),
            ("b1.positions", Outcome::Refused),
            // Dependents aren't asked, and aren't failures.
            ("b1.assignments", Outcome::NotRequested),
            ("b1.group_members", Outcome::NotRequested),
            ("b1.times", Outcome::NotRequested),
            ("b1.blockouts", Outcome::NotRequested),
            ("b1.plans_day", Outcome::NotRequested),
            ("b1.people", Outcome::NotRequested),
            ("b1.groups", Outcome::Unreachable),
            ("b1.events", Outcome::NotRequested),
            ("b1.forms", Outcome::NotRequested),
        ]
    );
    assert_eq!(fake.calls().len(), 4);
    // A success between failures resets the count.
    let (fake, clock) = setup();
    fake.set(&format!("/doing/plans/{PLAN_ID}"), raw(500, "{}"));
    fake.set("/membership/groups", raw(500, "{}"));
    fake.set("/content/events/timeline", raw(500, "{}"));
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, POSITIONS), Outcome::Ok);
    assert_eq!(outcome(&capture, GROUPS), Outcome::Refused);
    assert_eq!(outcome(&capture, EVENTS), Outcome::Refused);
    assert_eq!(outcome(&capture, FORMS), Outcome::Truncated);
}

#[test]
fn requests_are_paced_capped_and_inside_the_budget() {
    // Pacing: no two request starts closer than 250 ms, so at most 4 a second.
    let (mut fake, clock) = setup();
    fake.latency = Duration::ZERO;
    run_check(&fake, &clock);
    let starts: Vec<Duration> = fake.calls().iter().map(|c| c.at).collect();
    // 13 reads and whether the other plan is shared (`/doing/plans/ids`, for `busy`).
    assert_eq!(starts.len(), 14);
    for pair in starts.windows(2) {
        assert!(pair[1] - pair[0] >= Duration::from_millis(250), "{pair:?}");
    }
    for window in starts.windows(5) {
        assert!(window[4] - window[0] >= Duration::from_secs(1));
    }
    // The request cap: no more than the limit is sent, the rest not requested.
    let (fake, clock) = setup();
    let limits = Limits {
        max_requests: 4,
        ..LIMITS
    };
    let capture = check_with(
        &fake,
        &*clock,
        &crate::test_support::FakeZones::standard(),
        &key(),
        &id(CHURCH_ID),
        &id(PLAN_ID),
        None,
        limits,
    )
    .unwrap();
    assert_eq!(fake.calls().len(), 4);
    assert_eq!(outcome(&capture, ASSIGNMENTS), Outcome::Ok);
    assert!(
        capture.reads()[4..]
            .iter()
            .all(|r| r.outcome == Outcome::NotRequested)
    );
    // The 40-request default with many people: names are asked 100 at a time and the run never passes 40.
    let (mut fake, clock) = setup();
    let many: Vec<Value> = (0..2000)
        .map(|n| json!({"groupId": "GRPworship", "personId": format!("PERmany{n}")}))
        .collect();
    fake.set("/membership/groupmembers", ok(Value::Array(many)));
    for n in 0..2000 {
        let pid = format!("PERmany{n}");
        fake.people.insert(
            pid.clone(),
            json!({"id": pid, "name": {"display": format!("Fictional Person {n}")}}),
        );
    }
    let capture = run_check(&fake, &clock);
    assert!(fake.calls().len() <= 40);
    assert_eq!(capture.team_members().len(), 2000);
    assert_eq!(outcome(&capture, PEOPLE), Outcome::Ok);
    assert_eq!(capture.names().len(), 2003);
    let names_calls = fake
        .paths()
        .iter()
        .filter(|p| *p == "/membership/people/names")
        .count();
    assert_eq!(names_calls, 21);
    // The budget: a slow system uses it up; the read that would start after it is a timeout, the rest not
    // requested, and no request is given more time than is left.
    let (mut fake, clock) = setup();
    fake.latency = Duration::from_secs(14);
    let capture = run_check(&fake, &clock);
    assert_eq!(fake.calls().len(), 5);
    assert_eq!(outcome(&capture, TIMES), Outcome::Timeout);
    assert!(
        capture.reads()[6..]
            .iter()
            .all(|r| r.outcome == Outcome::NotRequested)
    );
    let first = fake.calls()[0].at;
    for call in fake.calls() {
        assert!(call.limit <= Duration::from_secs(15));
        assert!(call.limit <= LIMITS.budget - (call.at - first));
    }
    assert_eq!(fake.calls()[4].limit, Duration::from_secs(4));
}

#[test]
fn a_run_that_stops_part_way_through_names_keeps_them_as_truncated() {
    let (mut fake, clock) = setup();
    let many: Vec<Value> = (0..250)
        .map(|n| json!({"groupId": "GRPworship", "personId": format!("PERmany{n}")}))
        .collect();
    fake.set("/membership/groupmembers", ok(Value::Array(many)));
    for n in 0..250 {
        let pid = format!("PERmany{n}");
        fake.people.insert(
            pid.clone(),
            json!({"id": pid, "name": {"display": "Fictional Person"}}),
        );
    }
    // Church, plans, positions, assignments, group members, times, blockouts, the overview (nobody here is on another
    // plan, so no plan times), then one names request.
    let limits = Limits {
        max_requests: 9,
        ..LIMITS
    };
    let capture = check_with(
        &fake,
        &*clock,
        &crate::test_support::FakeZones::standard(),
        &key(),
        &id(CHURCH_ID),
        &id(PLAN_ID),
        None,
        limits,
    )
    .unwrap();
    assert_eq!(outcome(&capture, PEOPLE), Outcome::Truncated);
    assert_eq!(capture.names().len(), 100);
    // A names request that fails leaves no names at all.
    let (mut fake, clock) = setup();
    fake.people.insert(
        "PERavery".into(),
        json!({"id": "PERzed", "name": {"display": "Zed Outsider"}}),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, PEOPLE), Outcome::InvalidResponse);
    assert!(capture.names().is_empty());
}

#[test]
fn caps_cut_and_say_so() {
    let (fake, clock) = setup();
    let many: Vec<Value> = (0..250)
        .map(|n| json!({"id": format!("POS{n}"), "count": 1, "groupId": "GRPworship"}))
        .collect();
    fake.set(
        &format!("/doing/positions/plan/{PLAN_ID}"),
        ok(Value::Array(many)),
    );
    fake.set(
        &format!("/doing/assignments/plan/{PLAN_ID}"),
        ok(json!([
            {"id": "ASGkept", "positionId": "POS3", "personId": "PERavery", "status": "Accepted"},
            {"id": "ASGcut", "positionId": "POS240", "personId": "PERblake", "status": "Accepted"}
        ])),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(capture.positions().len(), MAX_POSITIONS);
    assert_eq!(outcome(&capture, POSITIONS), Outcome::Truncated);
    assert_eq!(outcome(&capture, ASSIGNMENTS), Outcome::Truncated);
    assert_eq!(capture.assignments().len(), 1);
    capture.valid().unwrap();
    // A zone Ozzie can't read is left out and the church read says so.
    let (fake, clock) = setup();
    fake.set(
        &format!("/membership/churches/{CHURCH_ID}"),
        ok(json!({"id": CHURCH_ID, "name": "Cedar Hollow Fellowship", "timeZone": "Central Standard Time"})),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, CHURCH), Outcome::Truncated);
    assert!(capture.church().time_zone.is_none());
}

/// The church record as B1 answers it live (2026-11-17, a new church): every field the live read showed, with invented
/// values, and `timeZone` null.
fn live_church_record(time_zone: serde_json::Value) -> Value {
    json!({
        "address1": "1 Fictional Way", "address2": "", "archivedDate": null, "city": "Fictionville",
        "country": "US", "emailApprovedDate": null, "firstDayOfWeek": 0, "id": CHURCH_ID,
        "latitude": null, "longitude": null, "name": "Cedar Hollow Fellowship",
        "registrationDate": "2026-11-17T14:02:11.000Z", "state": "IL", "subDomain": "cedarhollow",
        "timeZone": time_zone, "zip": "00000"
    })
}

#[test]
fn verify_key_reads_the_churchs_own_record() {
    let (fake, clock) = setup();
    fake.set(
        &format!("/membership/churches/{CHURCH_ID}"),
        ok(live_church_record(Value::Null)),
    );
    let church = verify_key(&fake, &*clock, &key(), &id(CHURCH_ID)).unwrap();
    assert_eq!(church.id, id(CHURCH_ID));
    assert_eq!(church.name.unwrap().as_str(), "Cedar Hollow Fellowship");
    assert_eq!(
        fake.paths(),
        vec![format!("/membership/churches/{CHURCH_ID}")]
    );
    for answer in [raw(401, "{}"), raw(403, "{}")] {
        let (fake, clock) = setup();
        fake.set(&format!("/membership/churches/{CHURCH_ID}"), answer);
        assert_eq!(
            verify_key(&fake, &*clock, &key(), &id(CHURCH_ID)).unwrap_err(),
            ReadError::KeyRefused
        );
    }
    for answer in [
        ok(json!({"error": "nope"})),
        ok(json!([])),
        ok(json!({"id": "CHUother01", "name": "Another"})),
        ok(json!({"id": "CHU 1"})),
        ok(json!({"id": CHURCH_ID, "timeZone": 5})),
    ] {
        let (fake, clock) = setup();
        fake.set(&format!("/membership/churches/{CHURCH_ID}"), answer);
        let error = verify_key(&fake, &*clock, &key(), &id(CHURCH_ID)).unwrap_err();
        assert!(
            matches!(error, ReadError::InvalidResponse | ReadError::Refused),
            "{error}"
        );
    }
    // An id that is one of B1's route words is refused before anything is sent.
    let (fake, clock) = setup();
    assert_eq!(
        verify_key(&fake, &*clock, &key(), &id("upcoming")).unwrap_err(),
        ReadError::NotFound
    );
    assert!(fake.calls().is_empty());
}

#[test]
fn a_church_with_no_time_zone_reads_ok_with_a_null_zone() {
    let (fake, clock) = setup();
    fake.set(
        &format!("/membership/churches/{CHURCH_ID}"),
        ok(live_church_record(Value::Null)),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, CHURCH), Outcome::Ok);
    assert!(capture.church().time_zone.is_none());
    // With no zone, B1's own day can't be trusted: the service's day is null.
    assert!(capture.service().unwrap().day.is_none());
    let (fake, clock) = setup();
    fake.set(
        &format!("/membership/churches/{CHURCH_ID}"),
        ok(live_church_record(json!("America/Chicago"))),
    );
    let capture = run_check(&fake, &clock);
    assert_eq!(outcome(&capture, CHURCH), Outcome::Ok);
    assert_eq!(
        capture.church().time_zone.as_ref().unwrap().as_str(),
        "America/Chicago"
    );
}

#[test]
fn plans_lists_upcoming_plans_after_proving_the_key() {
    let (fake, clock) = setup();
    // Whether each is shared: a plan the answer names; one it leaves out couldn't be told (null).
    fake.set(
        "/doing/plans/ids?ids=PLAfict01%2CPLAlate",
        ok(json!([{"id": "PLAfict01", "serviceDate": "2026-11-22T00:00:00.000Z", "prepared": false},
                  {"id": "PLAlate", "serviceDate": "2026-11-22T00:00:00.000Z", "prepared": false}])),
    );
    let choices = plans(&fake, &*clock, &key(), &id(CHURCH_ID)).unwrap();
    let listed: Vec<(String, String, Option<bool>)> = choices
        .iter()
        .map(|c| {
            (
                c.id.as_str().to_owned(),
                c.service_date.to_string(),
                c.shared,
            )
        })
        .collect();
    assert_eq!(
        listed,
        vec![
            (PLAN_ID.to_owned(), "2026-11-22".to_owned(), Some(true)),
            ("PLAlate".to_owned(), "2026-11-22".to_owned(), Some(true)),
        ]
    );
    assert_eq!(choices[1].name.as_ref().unwrap().as_str(), "Late Service");
    assert_eq!(
        fake.paths(),
        vec![
            format!("/membership/churches/{CHURCH_ID}"),
            "/doing/plans/overview".to_owned(),
            "/doing/plans/ids".to_owned()
        ]
    );
    // The plan watched now (last week's, no longer listed) is asked about in the same request, and B1 says which
    // service each plan is one week of: its plan type, or its ministry when it has no type. Names say nothing: B1
    // names a new plan by its date.
    let (fake, clock) = setup();
    fake.set(
        "/doing/plans/ids?ids=PLAfict01%2CPLAlate%2CPLAlastweek",
        ok(json!([
            {"id": "PLAfict01", "prepared": false, "planTypeId": "TYPsunday", "ministryId": "MINfict"},
            {"id": "PLAlate", "prepared": false, "planTypeId": "", "ministryId": "MINfict"},
            {"id": "PLAlastweek", "prepared": false, "planTypeId": "TYPsunday", "ministryId": "MINfict"},
        ])),
    );
    let watched = id("PLAlastweek");
    let list = plans_after(&fake, &*clock, &key(), &id(CHURCH_ID), Some(&watched)).unwrap();
    assert_eq!(list.watched_kind.as_ref().unwrap().as_str(), "TYPsunday");
    assert_eq!(list.watched_ministry.as_ref().unwrap().as_str(), "MINfict");
    // A plan with no type has no kind, only its ministry: a ministry may hold several services.
    let kinds: Vec<(Option<&str>, Option<&str>)> = list
        .choices
        .iter()
        .map(|c| {
            (
                c.kind.as_ref().map(Id::as_str),
                c.ministry.as_ref().map(Id::as_str),
            )
        })
        .collect();
    assert_eq!(
        kinds,
        vec![
            (Some("TYPsunday"), Some("MINfict")),
            (None, Some("MINfict"))
        ]
    );
    assert_eq!(fake.paths().len(), 3);
    // A watched plan that is listed is asked about once; one B1 no longer has, or whose kind isn't an id, says nothing.
    let (fake, clock) = setup();
    fake.set(
        "/doing/plans/ids?ids=PLAfict01%2CPLAlate",
        ok(
            json!([{"id": "PLAfict01", "prepared": false, "planTypeId": 7, "ministryId": "MINfict"},
                  {"id": "PLAlate", "prepared": false}]),
        ),
    );
    let listed = id(PLAN_ID);
    let list = plans_after(&fake, &*clock, &key(), &id(CHURCH_ID), Some(&listed)).unwrap();
    assert_eq!(list.watched_kind, None);
    assert_eq!(list.watched_ministry.as_ref().unwrap().as_str(), "MINfict");
    assert!(list.choices.iter().all(|c| c.kind.is_none()));
    assert_eq!(list.choices[1].ministry, None);
    assert_eq!(list.choices[0].shared, Some(true));
    let (fake, clock) = setup();
    fake.set(
        "/doing/plans/ids?ids=PLAfict01%2CPLAlate%2CPLAgone",
        ok(
            json!([{"id": "PLAfict01", "prepared": false, "planTypeId": "TYPsunday"},
                  {"id": "PLAlate", "prepared": false, "planTypeId": "TYPsunday"}]),
        ),
    );
    let gone = id("PLAgone");
    let list = plans_after(&fake, &*clock, &key(), &id(CHURCH_ID), Some(&gone)).unwrap();
    assert_eq!((&list.watched_kind, &list.watched_ministry), (&None, &None));
    assert_eq!(list.choices[1].kind.as_ref().unwrap().as_str(), "TYPsunday");
    // A route word where the watched plan's id goes is never sent.
    let (fake, clock) = setup();
    fake.set(
        "/doing/plans/ids?ids=PLAfict01%2CPLAlate",
        ok(json!([{"id": "PLAfict01", "prepared": false}, {"id": "PLAlate", "prepared": false}])),
    );
    let word = id("upcoming");
    let list = plans_after(&fake, &*clock, &key(), &id(CHURCH_ID), Some(&word)).unwrap();
    assert_eq!(list.watched_kind, None);
    assert_eq!(list.choices.len(), 2);
    // A bad key: B1 would answer the overview 200 [] (research 2.3), but the church read refuses it first.
    let (fake, clock) = setup();
    fake.set(&format!("/membership/churches/{CHURCH_ID}"), raw(401, "{}"));
    fake.set("/doing/plans/overview", ok(json!([])));
    assert_eq!(
        plans(&fake, &*clock, &key(), &id(CHURCH_ID)).unwrap_err(),
        ReadError::KeyRefused
    );
    assert_eq!(fake.calls().len(), 1);
    // After a good church read, an empty list is a real empty list, and nothing more is asked.
    let (fake, clock) = setup();
    fake.set("/doing/plans/overview", ok(json!([])));
    assert!(
        plans(&fake, &*clock, &key(), &id(CHURCH_ID))
            .unwrap()
            .is_empty()
    );
    assert_eq!(fake.calls().len(), 2);
    // A plan whose day can't be read, or one plan with two days, refuses the list.
    for rows in [
        json!([{"planId": PLAN_ID, "serviceDate": "next Sunday"}]),
        json!([{"planId": PLAN_ID, "serviceDate": "2026-11-22T00:00:00.000Z"},
               {"planId": PLAN_ID, "serviceDate": "2026-11-29T00:00:00.000Z"}]),
    ] {
        let (fake, clock) = setup();
        fake.set("/doing/plans/overview", ok(rows));
        assert_eq!(
            plans(&fake, &*clock, &key(), &id(CHURCH_ID)).unwrap_err(),
            ReadError::InvalidResponse
        );
    }
}

#[test]
fn the_key_never_appears_in_errors_captures_or_requests() {
    let secret = key_text();
    let (fake, clock) = setup();
    let capture = run_check(&fake, &clock);
    let get = Get::new(&Read::Groups, Auth::Bearer(key()));
    let printed = [
        format!("{:?}", key()),
        format!("{get:?}"),
        get.url().to_string(),
        format!("{capture:?}"),
        capture.to_json().unwrap(),
        format!("{:?}", plans(&fake, &*clock, &key(), &id(CHURCH_ID))),
        format!("{:?}", verify_key(&fake, &*clock, &key(), &id(CHURCH_ID))),
        format!(
            "{:?}",
            crate::keys::Key::parse(System::B1, &format!("{secret}x"))
        ),
        serde_json::to_string(
            &crate::keys::Key::parse(System::B1, &format!("{secret}x")).unwrap_err(),
        )
        .unwrap(),
    ];
    for error in [
        ReadError::KeyRefused,
        ReadError::Refused,
        ReadError::NotFound,
        ReadError::RateLimited(Some(Duration::from_secs(5))),
        ReadError::Timeout,
        ReadError::Unreachable,
        ReadError::TooLarge,
        ReadError::InvalidResponse,
    ] {
        for text in [
            format!("{error:?}"),
            format!("{error}"),
            serde_json::to_string(&error).unwrap(),
        ] {
            assert!(!text.contains(&secret));
        }
    }
    for text in printed {
        assert!(!text.contains(&secret), "{text}");
        assert!(!text.contains(&secret[4..20]));
    }
    // The header is the one place it goes.
    assert!(get.auth_header().1.contains(&secret));
}

#[test]
fn a_key_for_another_system_is_refused() {
    // No other system's key can be made yet (keys.rs says `unsupported`); a B1 check only ever takes a B1 key.
    assert!(crate::keys::Key::parse(System::Breeze, &key_text()).is_err());
    assert_eq!(key().system(), System::B1);
}

/// What B1's anonymous lookup answers for a church's address (ChurchController `getBySubDomain`).
fn lookup_answer() -> Value {
    json!({"id": CHURCH_ID, "name": "Cedar Hollow Fellowship", "subDomain": "cedarhollow", "firstDayOfWeek": 0})
}

#[test]
fn connect_looks_the_address_up_then_reads_that_churchs_own_record() {
    let (fake, clock) = setup();
    fake.set("/membership/churches/lookup", ok(lookup_answer()));
    fake.set(
        &format!("/membership/churches/{CHURCH_ID}"),
        ok(live_church_record(Value::Null)),
    );
    let church = connect(&fake, &*clock, &key(), &id("cedarhollow")).unwrap();
    assert_eq!(church.id, id(CHURCH_ID));
    assert_eq!(church.name.unwrap().as_str(), "Cedar Hollow Fellowship");
    let calls = fake.calls();
    assert_eq!(calls.len(), 2);
    assert_eq!(
        calls[0].url,
        "https://api.churchapps.org/membership/churches/lookup?subDomain=cedarhollow"
    );
    assert_eq!(
        calls[1].url,
        format!("https://api.churchapps.org/membership/churches/{CHURCH_ID}")
    );
    // Both go to B1's one host, each a GET with the key's one header, paced like every run.
    assert!(calls.iter().all(|c| c.method == "GET"));
    assert!(calls[1].at - calls[0].at >= Duration::from_millis(250));
}

#[test]
fn connect_says_which_part_failed_in_closed_words() {
    // `{}`: B1 has no church at that address.
    let (fake, clock) = setup();
    fake.set("/membership/churches/lookup", ok(json!({})));
    assert_eq!(
        connect(&fake, &*clock, &key(), &id("nosuchchurch")).unwrap_err(),
        ReadError::NotFound
    );
    assert_eq!(fake.calls().len(), 1);
    // The key doesn't open that church (a bad key, or another church's): 401 on the church's own record.
    for answer in [raw(401, "{}"), raw(403, "{}")] {
        let (fake, clock) = setup();
        fake.set("/membership/churches/lookup", ok(lookup_answer()));
        fake.set(&format!("/membership/churches/{CHURCH_ID}"), answer);
        assert_eq!(
            connect(&fake, &*clock, &key(), &id("cedarhollow")).unwrap_err(),
            ReadError::KeyRefused
        );
    }
    // B1's lookup failing is that read refused (its 500 `{error}`), never a key problem.
    for answer in [
        raw(500, r#"{"error":"Internal server error"}"#),
        ok(json!({"error": "x"})),
    ] {
        let (fake, clock) = setup();
        fake.set("/membership/churches/lookup", answer);
        assert_eq!(
            connect(&fake, &*clock, &key(), &id("cedarhollow")).unwrap_err(),
            ReadError::Refused
        );
    }
    // A lookup answer that isn't a church Ozzie can read: an id that is a route word, a bad id, not an object.
    for answer in [
        ok(json!({"id": "lookup", "name": "x"})),
        ok(json!({"id": "Upcoming"})),
        ok(json!({"id": "CHU 1"})),
        ok(json!({"id": null})),
        ok(json!([])),
        ok(json!({"id": CHURCH_ID, "name": 5})),
    ] {
        let (fake, clock) = setup();
        fake.set("/membership/churches/lookup", answer);
        assert_eq!(
            connect(&fake, &*clock, &key(), &id("cedarhollow")).unwrap_err(),
            ReadError::InvalidResponse
        );
        assert_eq!(fake.calls().len(), 1);
    }
    // The church's record must be the church the address named.
    let (fake, clock) = setup();
    fake.set("/membership/churches/lookup", ok(lookup_answer()));
    fake.set(
        &format!("/membership/churches/{CHURCH_ID}"),
        ok(json!({"id": "CHUother01", "name": "Another"})),
    );
    assert_eq!(
        connect(&fake, &*clock, &key(), &id("cedarhollow")).unwrap_err(),
        ReadError::InvalidResponse
    );
    // Not reached, slowed down, another system's key.
    let (fake, clock) = setup();
    fake.set(
        "/membership/churches/lookup",
        Answer::Fail(ReadError::Unreachable),
    );
    assert_eq!(
        connect(&fake, &*clock, &key(), &id("cedarhollow")).unwrap_err(),
        ReadError::Unreachable
    );
    let (fake, clock) = setup();
    assert_eq!(
        connect(
            &fake,
            &*clock,
            &crate::test_support::breeze_key(),
            &id("cedarhollow")
        )
        .unwrap_err(),
        ReadError::KeyRefused
    );
    assert!(fake.calls().is_empty());
}

#[test]
fn the_lookup_is_a_read_the_guard_lets_out_and_lookup_is_never_a_church_id() {
    let http = crate::http::NativeHttp::new().unwrap();
    let get = Get::new(&Read::Lookup(id("cedarhollow")), Auth::Bearer(key()));
    assert_eq!(
        get.url().as_str(),
        "https://api.churchapps.org/membership/churches/lookup?subDomain=cedarhollow"
    );
    assert_eq!(crate::http::allowed(&http.build(&get).unwrap()), Ok(()));
    // `lookup` as a church id is still refused before anything is sent.
    let (fake, clock) = setup();
    assert_eq!(
        verify_key(&fake, &*clock, &key(), &id("lookup")).unwrap_err(),
        ReadError::NotFound
    );
    assert!(fake.calls().is_empty());
}

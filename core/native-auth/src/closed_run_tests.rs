//! One check while Ozzie is closed, with fixed data: nothing due or someone reading means nothing read or written; a
//! due run reads, keeps, works out and writes exactly what the page's own code answers (closed-cases.json), shows one
//! fixed line a run, works out again when watch.json changed under it, and is kept as interrupted when its time runs
//! out. A held notice goes out once its quiet hours end, with nothing read. The engine is the real bundle in
//! JavaScriptCore (`pnpm build:engine`) and the cases are the desktop page's (product/desktop/engine/closed-cases.json);
//! without either (core on its own, as the public copy may be) those cases are skipped, saying so.
use super::*;
use crate::script_engine::{self, ScriptError};
use std::cell::Cell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Mutex;

const ENGINE_DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../product/desktop/engine");
const LATER: &str = "2026-11-20T16:00:00.000Z";
const MORNING: &str = "2026-11-21T14:00:00.000Z";

struct Folder(PathBuf);
impl Folder {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("ozzie-closed-{name}-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&dir);
        Self(dir)
    }
}
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// closed-cases.json: one case's input and the page's answer, by name; None (said once) without the desktop page's cases.
fn case(name: &str) -> Option<(Value, Value)> {
    let Ok(text) = std::fs::read_to_string(format!("{ENGINE_DIR}/closed-cases.json")) else {
        eprintln!("Skipping a closed run's case: no product/desktop/engine/closed-cases.json here");
        return None;
    };
    let cases: Value = serde_json::from_str(&text).unwrap();
    let c = cases["cases"].as_array().unwrap().iter().find(|c| c["name"] == name).unwrap();
    Some((serde_json::from_str(c["input"].as_str().unwrap()).unwrap(), serde_json::from_str(c["output"].as_str().unwrap()).unwrap()))
}
fn engine() -> Option<Box<dyn ScriptEngine>> {
    let script = std::fs::read_to_string(format!("{ENGINE_DIR}/dist-engine/ozzie-engine.js")).ok();
    if script.is_none() {
        eprintln!("Skipping a closed run through the engine: no engine built (pnpm build:engine)");
    }
    script_engine::load(&script?).ok()
}
/// An engine that must never be asked.
struct NoEngine;
impl ScriptEngine for NoEngine {
    fn call(&mut self, _: &str, _: &str) -> Result<String, ScriptError> {
        panic!("the engine was asked")
    }
}

/// Planning Center as a run sees it: what each plan's read comes to, and the time each takes on the run's own clock.
struct Reads {
    church: Result<Option<String>, ChurchError>,
    turn: bool,
    /// Each plan's read, by plan id: its check, or None for one that fails (`connect`: unreachable).
    captures: HashMap<String, Option<Value>>,
    connect: bool,
    /// The read is stopped at the hard deadline.
    stopped: bool,
    /// What a read needs before it can start (a renewal due).
    needed: u64,
    /// The newest saved check of each plan.
    latest: HashMap<String, Value>,
    /// The run's clock, and how long each read takes on it.
    elapsed: Rc<Cell<u64>>,
    cost_ms: u64,
    taken: usize,
    /// The next plans asked for, with the time left then.
    asked: Vec<u64>,
    read: Vec<(String, u64)>,
    saved: usize,
    /// Run during a read: the page writing meanwhile.
    meanwhile: Option<Box<dyn FnMut()>>,
    /// Run while the turn is waited for: the page writing before the run holds it.
    before_turn: Option<Box<dyn FnMut()>>,
    /// The phone's last held notice shown, which the page's releases go through too.
    held: std::sync::Arc<HeldOnce>,
    /// Another check of the same phone asked this run to give way (an iPhone's longer run waking while a refresh runs).
    gave_way: Rc<Cell<bool>>,
}
impl Reads {
    fn new(captures: &[(&str, Option<Value>)]) -> Self {
        Self {
            church: Ok(Some("1001".into())), turn: true, captures: captures.iter().map(|(p, c)| ((*p).to_owned(), c.clone())).collect(), connect: true,
            stopped: false, needed: 0, latest: HashMap::new(), elapsed: Rc::new(Cell::new(0)), cost_ms: 0, taken: 0, asked: Vec::new(), read: Vec::new(), saved: 0,
            meanwhile: None, before_turn: None, held: Default::default(), gave_way: Rc::default(),
        }
    }
    /// The first service's read only.
    fn main(capture: Option<Value>) -> Self {
        Self::new(&[("92902197", capture)])
    }
}
impl ClosedReads for Reads {
    fn church(&mut self, _: u64) -> Result<Option<String>, ChurchError> {
        self.church.clone()
    }
    fn time_needed(&mut self) -> u64 {
        self.needed
    }
    fn take_turn(&mut self) -> Option<Box<dyn Send>> {
        if let Some(write) = self.before_turn.as_mut() {
            write();
        }
        self.taken += 1;
        self.turn.then(|| Box::new(()) as Box<dyn Send>)
    }
    fn latest(&mut self, _: &str, plan_id: &str) -> Option<Value> {
        self.latest.get(plan_id).cloned()
    }
    fn next_plan(&mut self, _: &str, _: &str, left_ms: u64) -> Result<Option<Value>, ()> {
        self.asked.push(left_ms);
        Err(())
    }
    fn read(&mut self, plan: &PlanToRead, budget_ms: u64) -> ReadResult {
        self.read.push((plan.plan_id.clone(), budget_ms));
        self.elapsed.set(self.elapsed.get() + self.cost_ms);
        if let Some(f) = self.meanwhile.as_mut() {
            f();
        }
        match self.captures.get(&plan.plan_id).cloned().flatten() {
            _ if self.stopped => ReadResult::OutOfTime,
            Some(c) => ReadResult::Capture(c),
            None if self.connect => ReadResult::Failed { error: json!({ "sunday-check": "provider-failure" }), connect: true },
            None => ReadResult::Failed { error: json!({ "sunday-check": "denied" }), connect: false },
        }
    }
    fn save(&mut self, _: &Value) {
        self.saved += 1;
    }
    fn gave_way(&mut self) -> bool {
        self.gave_way.get()
    }
}
/// The phone's notices: each line shown, or (`shows` false) none shown.
struct Shown(Vec<(&'static str, bool)>, bool);
impl Default for Shown {
    fn default() -> Self {
        Self(Vec::new(), true)
    }
}
impl Notifier for Shown {
    fn notify(&mut self, line: Line, local_only: bool) -> bool {
        self.0.push((line.text(), local_only));
        self.1
    }
}
struct Ledger(Mutex<Vec<String>>);
impl CheckLedger for Ledger {
    fn begin(&mut self) -> Option<String> {
        self.0.lock().unwrap().push("begin".into());
        Some("0b5d7a52-6a3f-4c49-9a43-2f1e3c4d5e6f".into())
    }
    fn end(&mut self, _: &str, ended: LedgerEnd) {
        self.0.lock().unwrap().push(format!("{ended:?}"));
    }
}
/// The wall clock fixed at `now`; time since the run began from the shared cell, a little more at each look.
struct At(u64, Rc<Cell<u64>>);
impl Clock for At {
    fn now_ms(&self) -> u64 {
        self.0
    }
    fn elapsed_ms(&self) -> u64 {
        self.1.set(self.1.get() + 100);
        self.1.get()
    }
}
fn ms(iso: &str) -> u64 {
    crate::phone_schedule::iso_ms(iso).unwrap() as u64
}
/// watch.json with the page's values copied in, as a phone's first start leaves it.
fn kept(dir: &Path, values: &Value) {
    let entries: BTreeMap<String, String> = values.as_object().unwrap().iter().map(|(k, v)| (k.clone(), v.as_str().unwrap().to_owned())).collect();
    watch_file::copy_once(dir, &entries).unwrap();
}
fn value(dir: &Path, key: &str) -> Option<String> {
    watch_file::read(dir).unwrap().entries.get(key).map(|e| e.value.clone())
}
fn json_of(dir: &Path, key: &str) -> Value {
    serde_json::from_str(&value(dir, key).unwrap()).unwrap()
}
/// What changed's entries, newest first: (kind, plan, notice).
fn history(dir: &Path) -> Vec<(String, String, String)> {
    let s = |v: &Value| v.as_str().unwrap_or("").to_owned();
    json_of(dir, "ozzie.proactive.history.v1")["entries"].as_array().unwrap().iter().map(|e| (s(&e["kind"]), s(&e["plan_id"]), s(&e["notice"]))).collect()
}
fn run(dir: &Path, engine: &mut dyn ScriptEngine, reads: &mut Reads, shown: &mut dyn Notifier, now: &str, deadline_ms: u64) -> RunEnd {
    run_told(dir, engine, reads, shown, now, deadline_ms).0
}
/// The same, with what What happened's record was told: each check's task begun, and how each ended.
fn run_told(dir: &Path, engine: &mut dyn ScriptEngine, reads: &mut Reads, shown: &mut dyn Notifier, now: &str, deadline_ms: u64) -> (RunEnd, Vec<String>) {
    let mut ledger = Ledger(Mutex::new(Vec::new()));
    reads.elapsed.set(0);
    let clock = At(ms(now), reads.elapsed.clone());
    let held = reads.held.clone();
    let end = ClosedRun { dir, engine, reads, notifier: shown, held: &held, ledger: &mut ledger, clock: &clock, device: Device::IPhone, time_zone: "America/Chicago".into(), deadline_ms }
        .run();
    (end, ledger.0.into_inner().unwrap())
}
fn capture(input: &Value, i: usize) -> Option<Value> {
    Some(input["reads"][i]["capture"].clone())
}

#[test]
fn nothing_due_or_someone_reading_reads_and_writes_nothing() {
    let Some((input, _)) = case("changes an hour later: a notice asked for") else { return };
    let folder = Folder::new("not-due");
    kept(&folder.0, &input["values"]);
    let before = watch_file::read(&folder.0).unwrap();
    // An hour after the last check is due; ten minutes after it is not.
    let mut reads = Reads::main(None);
    assert_eq!(run(&folder.0, &mut NoEngine, &mut reads, &mut Shown::default(), "2026-11-20T15:10:00.000Z", 25_000), RunEnd::NotDue);
    // Not connected, or connected to another church: not due either (nothing held to release).
    for church in [None, Some("2002".to_owned())] {
        let mut reads = Reads { church: Ok(church), ..Reads::main(None) };
        assert_eq!(run(&folder.0, &mut NoEngine, &mut reads, &mut Shown::default(), LATER, 25_000), RunEnd::NotDue);
    }
    // Due, but the page (or anything else) is reading Planning Center: nothing is read.
    let mut busy = Reads { turn: false, ..Reads::main(None) };
    assert_eq!(run(&folder.0, &mut NoEngine, &mut busy, &mut Shown::default(), LATER, 25_000), RunEnd::Busy);
    assert_eq!((busy.taken, busy.read.len()), (1, 0));
    assert_eq!(reads.taken, 0);
    assert_eq!(watch_file::read(&folder.0).unwrap(), before);
}

#[test]
fn a_due_run_keeps_and_tells_exactly_what_the_page_would() {
    let (Some((input, _)), Some((_, sent))) = (case("changes an hour later: a notice asked for"), case("changes an hour later: the notice sent")) else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("due");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads::main(capture(&input, 0));
    let mut shown = Shown::default();
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, LATER, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 1 });
    // One fixed line, naming the plan's day; the plan read within the phone's time, less the margin; kept with the saved checks.
    assert_eq!(shown.0, [(Line::attention("sunday").unwrap().text(), false)]);
    assert_eq!(reads.read.len(), 1);
    assert!(reads.read[0].1 <= 25_000 - MARGIN_MS);
    assert_eq!(reads.saved, 1);
    // Every value written is the page's own answer, byte for byte.
    for (key, v) in sent["writes"].as_object().unwrap() {
        assert_eq!(value(&folder.0, key).as_deref(), v.as_str(), "{key}");
    }
    // Not due again straight after.
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, "2026-11-20T16:05:00.000Z", 25_000), RunEnd::NotDue);
}

/// The engine as Android's is when Android takes the run's time back just after the run's notice is shown: `gone`, it
/// answers nothing from then on (as it did before review 3); else it keeps answering, as it now does to the run's own
/// end. Every call made after the notice is kept.
struct AfterNotice {
    engine: Box<dyn ScriptEngine>,
    told: Rc<Cell<bool>>,
    gone: bool,
    after: Vec<String>,
}
impl ScriptEngine for AfterNotice {
    fn call(&mut self, entry: &str, input: &str) -> Result<String, ScriptError> {
        if self.told.get() {
            self.after.push(entry.to_owned());
            if self.gone {
                return Err(ScriptError::Unavailable);
            }
        }
        self.engine.call(entry, input)
    }
}
/// The phone's notice, shown, and the moment it was.
struct Telling(Rc<Cell<bool>>, usize);
impl Notifier for Telling {
    fn notify(&mut self, _: Line, _: bool) -> bool {
        self.0.set(true);
        self.1 += 1;
        true
    }
}

#[test]
fn once_its_notice_is_shown_a_run_only_works_out_and_writes_what_it_told() {
    // Review 3, L2: the notice is shown before the run works out, with the engine, what to write. An engine gone just
    // after the notice (Android took the time back) left nothing written, so the next run or the page told the same
    // changes again; Android's engine now keeps answering, to the run's own end, once the notice is shown. After the
    // notice the run asks the engine to work out what it told and writes it, and starts nothing else: no read.
    let Some((input, _)) = case("changes an hour later: a notice asked for") else { return };
    let (Some(first), Some(second)) = (engine(), engine()) else { return };
    let told = Rc::new(Cell::new(false));
    let no_read_after_the_notice = |told: Rc<Cell<bool>>| -> Option<Box<dyn FnMut()>> { Some(Box::new(move || assert!(!told.get(), "a read after the notice"))) };
    // Gone after the notice: nothing of it written.
    let folder = Folder::new("told-gone");
    kept(&folder.0, &input["values"]);
    let before = watch_file::read(&folder.0).unwrap();
    let mut gone = AfterNotice { engine: first, told: told.clone(), gone: true, after: Vec::new() };
    let mut reads = Reads { meanwhile: no_read_after_the_notice(told.clone()), ..Reads::main(capture(&input, 0)) };
    let mut telling = Telling(told.clone(), 0);
    assert_eq!(run(&folder.0, &mut gone, &mut reads, &mut telling, LATER, 25_000), RunEnd::Unavailable("engine"));
    assert_eq!((telling.1, gone.after.as_slice()), (1, ["closedRun".to_owned()].as_slice()));
    assert_eq!(watch_file::read(&folder.0).unwrap(), before);
    // Answering after the notice: what it told is written, once; after the notice only closedRun, and no read.
    told.set(false);
    let folder = Folder::new("told-kept");
    kept(&folder.0, &input["values"]);
    let mut kept_on = AfterNotice { engine: second, told: told.clone(), gone: false, after: Vec::new() };
    let mut reads = Reads { meanwhile: no_read_after_the_notice(told.clone()), ..Reads::main(capture(&input, 0)) };
    let mut telling = Telling(told.clone(), 0);
    assert_eq!(run(&folder.0, &mut kept_on, &mut reads, &mut telling, LATER, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 1 });
    assert_eq!((telling.1, kept_on.after.as_slice(), reads.read.len()), (1, ["closedRun".to_owned()].as_slice(), 1));
    assert_ne!(watch_file::read(&folder.0).unwrap().entries, before.entries);
    // Not due again: the next run tells nothing.
    assert_eq!(run(&folder.0, &mut kept_on, &mut reads, &mut telling, "2026-11-20T16:05:00.000Z", 25_000), RunEnd::NotDue);
    assert_eq!(telling.1, 1);
}

#[test]
fn a_page_write_meanwhile_is_worked_out_again_and_nothing_of_it_is_lost() {
    let Some((input, _)) = case("changes an hour later: a notice asked for") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("conflict");
    kept(&folder.0, &input["values"]);
    let dir = folder.0.clone();
    let mut reads = Reads::main(capture(&input, 0));
    // While the run reads, the page saves the person's preferences (a key the run reads, never writes).
    reads.meanwhile = Some(Box::new(move || {
        let rev = watch_file::read(&dir).unwrap().entries.get(PREFS).map_or(0, |e| e.rev);
        let _ = watch_file::write(&dir, PREFS, Some(r#"{"intervalMinutes":30}"#), rev);
    }));
    let mut shown = Shown::default();
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, LATER, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 1 });
    // One notice, never two; the page's value kept; the schedule worked out with it (the next check in 30 minutes).
    assert_eq!(shown.0.len(), 1);
    assert_eq!(value(&folder.0, PREFS).as_deref(), Some(r#"{"intervalMinutes":30}"#));
    assert_eq!(json_of(&folder.0, SCHEDULE)["next_run_at"], "2026-11-20T16:30:00.000Z");
}

#[test]
fn out_of_time_or_unreachable_is_kept_as_the_page_would_keep_it() {
    let Some((input, _)) = case("changes an hour later: a notice asked for") else { return };
    let Some(mut engine) = engine() else { return };
    let interrupted = RunEnd::Ran { outcome: "interrupted".into(), notices: 0 };
    let mut shown = Shown::default();
    // No time for even the first read: interrupted, nothing read, nothing told.
    let folder = Folder::new("late");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads::main(capture(&input, 0));
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, LATER, MARGIN_MS + 500), interrupted);
    assert!(reads.read.is_empty());
    assert_eq!(json_of(&folder.0, SCHEDULE)["last_run"]["outcome"], "interrupted");
    // Stopped at the hard deadline mid-read: interrupted too, nothing compared or told.
    let folder = Folder::new("stopped");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads { stopped: true, ..Reads::main(capture(&input, 0)) };
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, LATER, 25_000), interrupted);
    // The sign-in needs renewing and the time left can't hold it: nothing started, interrupted.
    let folder = Folder::new("renewal");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads { needed: RENEWAL_WORST_MS, ..Reads::main(capture(&input, 0)) };
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, LATER, 25_000), interrupted);
    assert!(reads.read.is_empty());
    // No sign-in in use, and no time to restore the saved one: interrupted, no turn taken, nothing read.
    let folder = Folder::new("restore");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads { church: Err(ChurchError::NoTime), ..Reads::main(capture(&input, 0)) };
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, LATER, 25_000), interrupted);
    assert_eq!((reads.taken, reads.read.len()), (0, 0));
    assert_eq!(history(&folder.0)[0].0, "interrupted");
    assert!(shown.0.is_empty());
}

#[test]
fn nothing_started_wake_after_wake_is_recorded_once_and_a_read_ends_the_row() {
    let Some((input, _)) = case("changes an hour later: a notice asked for") else { return };
    let Some(mut engine) = engine() else { return };
    let interrupted = RunEnd::Ran { outcome: "interrupted".into(), notices: 0 };
    let folder = Folder::new("not-started");
    kept(&folder.0, &input["values"]);
    let entries = |dir: &Path| history(dir).iter().filter(|(kind, ..)| kind == "interrupted").count();
    // An iPhone after a cold launch: no time to restore the sign-in, wake after wake (review 2, M-a).
    let mut reads = Reads { church: Err(ChurchError::NoTime), ..Reads::main(capture(&input, 0)) };
    for at in [LATER, "2026-11-20T16:20:00.000Z", "2026-11-20T16:40:00.000Z"] {
        assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), at, 25_000), interrupted);
    }
    // Then the sign-in needing a renewal the time can't hold: the same row.
    let mut reads = Reads { needed: RENEWAL_WORST_MS, ..Reads::main(capture(&input, 0)) };
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), "2026-11-20T17:00:00.000Z", 25_000), interrupted);
    assert_eq!(entries(&folder.0), 1);
    let schedule = json_of(&folder.0, SCHEDULE);
    assert_eq!((schedule["failures"].as_u64(), schedule["next_run_at"].as_str()), (Some(0), Some("2026-11-20T16:00:00.000Z")));
    // A run that reads ends the row: the next one that can't start is recorded again.
    let mut reads = Reads::main(capture(&input, 0));
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), "2026-11-20T17:10:00.000Z", 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 1 });
    let mut reads = Reads { church: Err(ChurchError::NoTime), ..Reads::main(capture(&input, 0)) };
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), "2026-11-20T18:20:00.000Z", 25_000), interrupted);
    assert_eq!(entries(&folder.0), 2);
}

#[test]
fn a_read_or_the_next_plans_lookup_starts_only_with_the_time_its_identity_check_can_take() {
    let Some((input, _)) = case("changes an hour later: a notice asked for") else { return };
    let Some(mut engine) = engine() else { return };
    // Time for a page or two, but not for the identity check every read begins with (review 2, M-b): nothing started.
    let folder = Folder::new("identity");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads::main(capture(&input, 0));
    let deadline = MARGIN_MS + READ_START_MS - 1_000;
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), LATER, deadline), RunEnd::Ran { outcome: "interrupted".into(), notices: 0 });
    assert!(reads.read.is_empty());
    // Every read that starts has at least that time.
    let mut reads = Reads::main(capture(&input, 0));
    let folder = Folder::new("identity-ok");
    kept(&folder.0, &input["values"]);
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), LATER, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 1 });
    assert!(reads.read.iter().all(|(_, left)| *left >= READ_START_MS));

    // Another service's day has passed: its next plan is asked for only with the time for two identity checks and pages.
    let Some((passed, _)) = case("plans: the other service's day has passed, its next plan asked for") else { return };
    let mut values = passed["values"].clone();
    values[SCHEDULE] = input["values"][SCHEDULE].clone();
    for (deadline, asked) in [(25_000, 0), (120_000, 1)] {
        let folder = Folder::new(&format!("next-{deadline}"));
        kept(&folder.0, &values);
        let mut reads = Reads::main(capture(&input, 0));
        let _ = run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), "2026-11-23T15:00:00.000Z", deadline);
        assert_eq!(reads.asked.len(), asked, "{deadline}");
        assert!(reads.asked.iter().all(|left| *left >= NEXT_PLAN_MS));
    }
}

#[test]
fn unreachable_twice_in_a_row_is_recorded_once_and_never_counts_as_failing() {
    let Some((input, _)) = case("changes an hour later: a notice asked for") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("offline");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads::main(None);
    let failed = RunEnd::Ran { outcome: "failed".into(), notices: 0 };
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), LATER, 25_000), failed);
    // Its retry, five minutes on: unreachable again.
    assert_eq!(json_of(&folder.0, SCHEDULE)["next_run_at"], "2026-11-20T16:05:00.000Z");
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), "2026-11-20T16:06:00.000Z", 25_000), failed);
    let schedule = json_of(&folder.0, SCHEDULE);
    assert_eq!((schedule["failures"].as_u64(), schedule["last_run"]["trigger"].as_str()), (Some(0), Some("closed")));
    assert_eq!(history(&folder.0).iter().filter(|(kind, ..)| kind == "failed").count(), 1);
    assert_eq!(reads.read.len(), 2);
}

#[test]
fn a_saved_sign_in_that_couldnt_reach_planning_center_is_cant_connect_recorded_once() {
    let Some((input, _)) = case("changes an hour later: a notice asked for") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("offline-restore");
    kept(&folder.0, &input["values"]);
    // A cold start offline: no sign-in in use, and restoring the saved one couldn't reach Planning Center (review 2, L1).
    let unreachable = json!({ "sign-in-not-renewed": "provider-failure" });
    let mut reads = Reads { church: Err(ChurchError::Unreachable(unreachable)), ..Reads::main(capture(&input, 0)) };
    let failed = RunEnd::Ran { outcome: "failed".into(), notices: 0 };
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), LATER, 25_000), failed);
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), "2026-11-20T16:06:00.000Z", 25_000), failed);
    // Nothing read, no turn taken; recorded once, never a failure in a row.
    assert_eq!((reads.taken, reads.read.len()), (0, 0));
    let schedule = json_of(&folder.0, SCHEDULE);
    assert_eq!((schedule["failures"].as_u64(), schedule["last_run"]["outcome"].as_str()), (Some(0), Some("failed")));
    assert_eq!(history(&folder.0).iter().filter(|(kind, ..)| kind == "failed").count(), 1);
}

#[test]
fn two_services_worse_bring_one_notice_and_each_says_what_became_of_it() {
    let (Some((input, _)), Some((_, unseen))) = (case("two services worse: one notice"), case("two services worse: the one notice not shown")) else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("two");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads::new(&[("92902197", capture(&input, 0)), ("93000001", capture(&input, 1))]);
    // The phone couldn't show it: both services' entries say so.
    let mut shown = Shown(Vec::new(), false);
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, LATER, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 0 });
    assert_eq!(shown.0.len(), 1);
    assert_eq!(reads.read.iter().map(|(p, _)| p.as_str()).collect::<Vec<_>>(), ["92902197", "93000001"]);
    for (key, v) in unseen["writes"].as_object().unwrap() {
        assert_eq!(value(&folder.0, key).as_deref(), v.as_str(), "{key}");
    }
}

#[test]
fn watch_json_lists_a_service_while_settings_or_the_others_name_it_for_that_church() {
    let snapshot = |settings: Option<&str>, also: Option<&str>| watch_file::Snapshot {
        copied: true,
        entries: [(SETTINGS, settings), (ALSO_WATCHED, also)]
            .into_iter()
            .filter_map(|(k, v)| {
                v.map(|v| {
                    (
                        k.to_owned(),
                        watch_file::Entry {
                            value: v.to_owned(),
                            rev: 1,
                        },
                    )
                })
            })
            .collect(),
    };
    let settings = r#"{"organization":"1001","serviceTypeId":"1500","planId":"1"}"#;
    let also = r#"{"organization":"1001","services":[{"serviceTypeId":"1600","planId":"2"}]}"#;
    let both = snapshot(Some(settings), Some(also));
    assert!(lists_service(&both, "1001", "1500"));
    assert!(lists_service(&both, "1001", "1600"));
    assert!(!lists_service(&both, "1001", "1700"));
    // Another church's list names nothing for this one.
    assert!(!lists_service(&both, "2002", "1600"));
    // Settings half-typed (no plan yet): its service isn't watched.
    let half = snapshot(
        Some(r#"{"organization":"1001","serviceTypeId":"1500","planId":""}"#),
        None,
    );
    assert!(!lists_service(&half, "1001", "1500"));
    // Nor with a plan id that isn't digits; one a run would still read (a leading 0) counts, as the run reads it.
    let odd = |plan: &str| {
        let settings =
            format!(r#"{{"organization":"1001","serviceTypeId":"1500","planId":"{plan}"}}"#);
        lists_service(&snapshot(Some(&settings), None), "1001", "1500")
    };
    assert!(!odd("x1"));
    assert!(odd("01"));
    // Gone from the others: no longer listed.
    let stopped = snapshot(
        Some(settings),
        Some(r#"{"organization":"1001","services":[]}"#),
    );
    assert!(!lists_service(&stopped, "1001", "1600"));
    // Nothing kept, or a value that can't be read: nothing listed (as a run reads it).
    assert!(!lists_service(&snapshot(None, None), "1001", "1600"));
    assert!(!lists_service(
        &snapshot(Some("{"), Some("not json")),
        "1001",
        "1600"
    ));
}

#[test]
fn settings_changed_before_the_run_holds_the_turn_ends_it_busy_too() {
    let Some((input, _)) = case("two services worse: one notice") else {
        return;
    };
    let folder = Folder::new("settings-moved");
    kept(&folder.0, &input["values"]);
    let dir = folder.0.clone();
    let mut reads = Reads::new(&[
        ("92902197", capture(&input, 0)),
        ("93000001", capture(&input, 1)),
    ]);
    reads.before_turn = Some(Box::new(move || {
        let entry = watch_file::read(&dir)
            .unwrap()
            .entries
            .get(SETTINGS)
            .cloned()
            .unwrap();
        let moved = entry.value.replace("92902197", "92902198");
        watch_file::write(&dir, SETTINGS, Some(&moved), entry.rev).unwrap();
    }));
    let (end, told) = run_told(
        &folder.0,
        &mut NoEngine,
        &mut reads,
        &mut Shown::default(),
        LATER,
        240_000,
    );
    assert_eq!(end, RunEnd::Busy);
    assert!(reads.read.is_empty() && reads.saved == 0 && told.is_empty());
}

#[test]
fn a_service_stopped_before_the_run_holds_the_turn_is_never_read_or_kept() {
    let Some((input, _)) = case("two services worse: one notice") else {
        return;
    };
    let folder = Folder::new("stopped");
    kept(&folder.0, &input["values"]);
    assert!(value(&folder.0, ALSO_WATCHED).is_some_and(|v| v.contains("93000001")));
    let dir = folder.0.clone();
    let mut reads = Reads::new(&[
        ("92902197", capture(&input, 0)),
        ("93000001", capture(&input, 1)),
    ]);
    // After the run read watch.json, the page stops watching the second service (and deletes its saved checks while it
    // holds the turn); the run gets the turn after that.
    reads.before_turn = Some(Box::new(move || {
        let rev = watch_file::read(&dir)
            .unwrap()
            .entries
            .get(ALSO_WATCHED)
            .map_or(0, |e| e.rev);
        watch_file::write(
            &dir,
            ALSO_WATCHED,
            Some(r#"{"organization":"1001","services":[]}"#),
            rev,
        )
        .unwrap();
    }));
    let before = watch_file::read(&folder.0).unwrap();
    let (end, told) = run_told(
        &folder.0,
        &mut NoEngine,
        &mut reads,
        &mut Shown::default(),
        LATER,
        240_000,
    );
    // Busy: nothing read, nothing kept, nothing written; the next run reads the new list.
    assert_eq!(end, RunEnd::Busy);
    assert!(
        reads.read.is_empty() && reads.saved == 0,
        "{:?}",
        reads.read
    );
    assert!(told.is_empty(), "{told:?}");
    // Only the page's own write changed watch.json.
    let after = watch_file::read(&folder.0).unwrap();
    let others = |s: &watch_file::Snapshot| {
        s.entries
            .iter()
            .filter(|(k, _)| k.as_str() != ALSO_WATCHED)
            .map(|(k, e)| (k.clone(), e.clone()))
            .collect::<Vec<_>>()
    };
    assert_eq!(others(&after), others(&before));
    assert_eq!(
        value(&folder.0, ALSO_WATCHED).as_deref(),
        Some(r#"{"organization":"1001","services":[]}"#)
    );
    // The same run with nothing changed meanwhile goes on to read both (the check above is what stopped it).
    let Some(mut engine) = engine() else { return };
    let again = Folder::new("stopped-not");
    kept(&again.0, &input["values"]);
    let mut unchanged = Reads::new(&[
        ("92902197", capture(&input, 0)),
        ("93000001", capture(&input, 1)),
    ]);
    unchanged.before_turn = Some(Box::new(|| {}));
    assert!(matches!(
        run(
            &again.0,
            engine.as_mut(),
            &mut unchanged,
            &mut Shown(Vec::new(), false),
            LATER,
            240_000
        ),
        RunEnd::Ran { .. }
    ));
    assert_eq!(unchanged.read.len(), 2);
}

#[test]
fn a_run_that_gives_way_to_another_check_before_it_reads_ends_busy_and_writes_nothing() {
    let Some((input, _)) = case("changes an hour later: a notice asked for") else { return };
    let folder = Folder::new("gave-way");
    kept(&folder.0, &input["values"]);
    let before = watch_file::read(&folder.0).unwrap();
    // An iPhone's longer run woke while this refresh had the turn, and asked it to give way (closed_ios.rs `give_way`):
    // busy, as when someone else reads, never "ran out of time"; the engine never asked, nothing read, nothing written
    // to What changed or What happened, nothing shown (review round 3, N3).
    let mut reads = Reads::main(capture(&input, 0));
    reads.gave_way.set(true);
    let mut shown = Shown::default();
    let (end, told) = run_told(&folder.0, &mut NoEngine, &mut reads, &mut shown, LATER, 240_000);
    assert_eq!(end, RunEnd::Busy);
    assert!(reads.read.is_empty() && reads.asked.is_empty());
    assert!(told.is_empty(), "{told:?}");
    assert_eq!(watch_file::read(&folder.0).unwrap(), before);
    assert!(shown.0.is_empty());
    // The same with no sign-in in use and no time to restore the saved one: busy too, never "interrupted", the turn
    // never taken (review round 4, B).
    let mut restore = Reads { church: Err(ChurchError::NoTime), ..Reads::main(capture(&input, 0)) };
    restore.gave_way.set(true);
    let (end, told) = run_told(&folder.0, &mut NoEngine, &mut restore, &mut shown, LATER, 240_000);
    assert_eq!(end, RunEnd::Busy);
    assert_eq!((restore.taken, restore.read.len()), (0, 0));
    assert!(told.is_empty(), "{told:?}");
    assert_eq!(watch_file::read(&folder.0).unwrap(), before);
}

#[test]
fn a_run_that_gives_way_while_it_reads_keeps_that_check_and_starts_nothing_more() {
    let Some((input, _)) = case("two services worse: one notice") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("gave-way-reading");
    kept(&folder.0, &input["values"]);
    // Asked to give way while the first service's read was under way: that read finishes and is kept and told, as the
    // page's own would be; the other service is only not read, as with no time left for it (2.1; review round 3, N3).
    let mut reads = Reads::new(&[("92902197", capture(&input, 0)), ("93000001", capture(&input, 1))]);
    let asked = reads.gave_way.clone();
    reads.meanwhile = Some(Box::new(move || asked.set(true)));
    let mut shown = Shown::default();
    let (end, told) = run_told(&folder.0, engine.as_mut(), &mut reads, &mut shown, LATER, 25_000);
    assert_eq!(end, RunEnd::Ran { outcome: "ok".into(), notices: 1 });
    assert_eq!(reads.read.iter().map(|(p, _)| p.as_str()).collect::<Vec<_>>(), ["92902197"]);
    assert_eq!(reads.saved, 1);
    assert_eq!(told.len(), 2, "{told:?}");
    assert_eq!(told[0], "begin");
    assert!(!told[1].starts_with("Failed"), "{told:?}");
    assert_eq!(history(&folder.0)[0], ("changes".into(), "92902197".into(), "sent".into()));
    assert_eq!(json_of(&folder.0, SCHEDULE)["last_run"]["outcome"], "ok");
}

#[test]
fn the_first_service_failing_ends_the_round() {
    let Some((input, _)) = case("two services worse: one notice") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("main-fails");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads { connect: false, ..Reads::new(&[("92902197", None), ("93000001", capture(&input, 1))]) };
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut Shown::default(), LATER, 25_000), RunEnd::Ran { outcome: "failed".into(), notices: 0 });
    assert_eq!(reads.read.iter().map(|(p, _)| p.as_str()).collect::<Vec<_>>(), ["92902197"]);
    assert_eq!(json_of(&folder.0, SCHEDULE)["failures"], 1);
}

#[test]
fn no_time_left_for_another_service_only_leaves_it_unread() {
    let Some((input, _)) = case("two services worse: one notice") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("one-of-two");
    kept(&folder.0, &input["values"]);
    // The first service's read takes all but a second of the phone's time.
    let mut reads = Reads { cost_ms: 25_000 - MARGIN_MS - 1_000, ..Reads::new(&[("92902197", capture(&input, 0)), ("93000001", capture(&input, 1))]) };
    let mut shown = Shown::default();
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, LATER, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 1 });
    assert_eq!(reads.read.len(), 1);
    // The first service is compared and told; the other is just not read this time.
    assert_eq!(history(&folder.0)[0], ("changes".into(), "92902197".into(), "sent".into()));
    assert_eq!(json_of(&folder.0, SCHEDULE)["last_run"]["outcome"], "ok");
}

#[test]
fn a_held_notice_goes_out_once_when_quiet_hours_end_with_nothing_read() {
    let Some((input, _)) = case("quiet hours over, nothing due: the held notice released, nothing read") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("held");
    // The next check isn't due yet when quiet hours end.
    let mut values = input["values"].clone();
    let mut schedule: Value = serde_json::from_str(values[SCHEDULE].as_str().unwrap()).unwrap();
    schedule["next_run_at"] = json!("2026-11-21T15:00:00.000Z");
    values[SCHEDULE] = json!(schedule.to_string());
    kept(&folder.0, &values);
    let mut reads = Reads { church: Ok(None), ..Reads::main(None) };
    reads.latest.insert("92902197".into(), input["latest"]["92902197"].clone());
    let mut shown = Shown::default();
    // Still quiet: nothing.
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, "2026-11-21T05:00:00.000Z", 25_000), RunEnd::NotDue);
    assert!(shown.0.is_empty());
    // Over, but the page is checking (it holds the turn): nothing now; the page's own tick releases it.
    let before = watch_file::read(&folder.0).unwrap();
    reads.turn = false;
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, MORNING, 25_000), RunEnd::Busy);
    assert!(shown.0.is_empty());
    assert_eq!(watch_file::read(&folder.0).unwrap(), before);
    // Over, nobody reading: one notice, with the turn, nothing read; then nothing more.
    reads.turn = true;
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, MORNING, 25_000), RunEnd::Ran { outcome: "released".into(), notices: 1 });
    assert_eq!(shown.0, [(Line::attention("sunday").unwrap().text(), false)]);
    // The turn asked for at each release (the engine, not native code, knows when quiet hours end); nothing read.
    assert_eq!((reads.taken, reads.read.len()), (3, 0));
    assert!(json_of(&folder.0, SCHEDULE)["held"].is_null());
    assert_eq!(history(&folder.0)[0].2, "sent-later");
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, "2026-11-21T14:05:00.000Z", 25_000), RunEnd::NotDue);
    assert_eq!(shown.0.len(), 1);
}

#[test]
fn a_held_notice_and_new_changes_in_one_run_bring_one_notice() {
    let Some((input, _)) = case("quiet hours over, a held notice and new changes: one notice") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("held-and-new");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads::main(capture(&input, 0));
    let mut shown = Shown::default();
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, MORNING, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 1 });
    assert_eq!(shown.0.len(), 1);
    let notices: Vec<String> = history(&folder.0).into_iter().filter(|(kind, ..)| kind == "changes").map(|(.., n)| n).collect();
    assert_eq!(notices, ["sent", "sent-later"]);
}

/// The page's tick releasing the held notice, as it writes it once shown: nothing held, its entries sent later.
fn page_releases(dir: &Path) {
    let now = watch_file::read(dir).unwrap();
    let (schedule, history) = (&now.entries[SCHEDULE], &now.entries["ozzie.proactive.history.v1"]);
    let mut s: Value = serde_json::from_str(&schedule.value).unwrap();
    s["held"] = Value::Null;
    let mut h: Value = serde_json::from_str(&history.value).unwrap();
    for e in h["entries"].as_array_mut().unwrap().iter_mut().filter(|e| e["notice"] == "held") {
        e["notice"] = json!("sent-later");
    }
    watch_file::write(dir, SCHEDULE, Some(&s.to_string()), schedule.rev).unwrap();
    watch_file::write(dir, "ozzie.proactive.history.v1", Some(&h.to_string()), history.rev).unwrap();
}

#[test]
fn a_held_notice_the_page_releases_while_a_due_run_reads_goes_out_once() {
    let Some((input, _)) = case("quiet hours over, a held notice and nothing new: only the held one") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("held-meanwhile");
    kept(&folder.0, &input["values"]);
    let (dir, page) = (folder.0.clone(), Rc::new(Cell::new(0)));
    let told = page.clone();
    let mut reads = Reads::main(capture(&input, 0));
    // Due as quiet hours end: while the run reads, the page's tick releases the held notice (shown, then written).
    reads.meanwhile = Some(Box::new(move || {
        told.set(told.get() + 1);
        page_releases(&dir);
    }));
    let mut shown = Shown::default();
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, MORNING, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 0 });
    // The page's one notice; the run, reading watch.json again before it works anything out, sends none.
    assert_eq!((page.get(), shown.0.len()), (1, 0));
    assert!(json_of(&folder.0, SCHEDULE)["held"].is_null());
    assert_eq!(history(&folder.0).iter().filter(|(kind, ..)| kind == "changes").map(|(.., n)| n.as_str()).collect::<Vec<_>>(), ["sent-later"]);
}

#[test]
fn a_held_notice_the_page_shows_just_as_the_run_works_it_out_is_never_shown_twice() {
    let Some((input, _)) = case("quiet hours over, a held notice and nothing new: only the held one") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("held-once");
    kept(&folder.0, &input["values"]);
    let since = json_of(&folder.0, SCHEDULE)["held"]["since"].as_str().unwrap().to_owned();
    let (dir, page) = (folder.0.clone(), Rc::new(Cell::new(0)));
    let told = page.clone();
    let mut reads = Reads::main(capture(&input, 0));
    // The page's tick releases the held notice through native code (shown, its time kept) while the run reads; its
    // write of that comes only after the run has read watch.json again, so the run still finds it held.
    let held = reads.held.clone();
    reads.meanwhile = Some(Box::new(move || {
        let shown = held.release(&dir, &Episode::of(&since).unwrap(), || {
            told.set(told.get() + 1);
            true
        });
        assert_eq!(shown, Released::Shown);
    }));
    let mut shown = Shown::default();
    // The run's release of it is answered as already sent: nothing shown, and it is kept as sent later.
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, MORNING, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 0 });
    assert_eq!((page.get(), shown.0.len()), (1, 0));
    assert!(json_of(&folder.0, SCHEDULE)["held"].is_null());
    assert_eq!(history(&folder.0).iter().filter(|(kind, ..)| kind == "changes").map(|(.., n)| n.as_str()).collect::<Vec<_>>(), ["sent-later"]);
    // A run releasing a held notice through it keeps it too: the page's late release of the same one shows nothing.
    let folder = Folder::new("held-once-run-first");
    kept(&folder.0, &input["values"]);
    let mut reads = Reads::main(capture(&input, 0));
    let mut shown = Shown::default();
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, MORNING, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 1 });
    assert_eq!(shown.0.len(), 1);
    let since = Episode::of("2026-11-21T04:00:00.000Z").unwrap();
    assert_eq!(reads.held.release(&folder.0, &since, || panic!("shown twice")), Released::AlreadySent);
}

#[test]
fn new_changes_are_told_though_the_held_notice_they_come_with_was_shown_already() {
    let Some((input, _)) = case("quiet hours over, a held notice and new changes: one notice") else { return };
    let Some(mut engine) = engine() else { return };
    let folder = Folder::new("held-stale");
    kept(&folder.0, &input["values"]);
    // The held notice was shown at 7:01 (by the page, or a run), but its write never landed: watch.json still holds it.
    let since = Episode::of(json_of(&folder.0, SCHEDULE)["held"]["since"].as_str().unwrap()).unwrap();
    let mut reads = Reads::main(capture(&input, 0));
    assert_eq!(reads.held.release(&folder.0, &since, || true), Released::Shown);
    // A run finds a new change worse: its notice, which brings the held one too, is shown all the same (review 4).
    let mut shown = Shown::default();
    assert_eq!(run(&folder.0, engine.as_mut(), &mut reads, &mut shown, MORNING, 25_000), RunEnd::Ran { outcome: "ok".into(), notices: 1 });
    assert_eq!(shown.0.len(), 1);
    let notices: Vec<String> = history(&folder.0).into_iter().filter(|(kind, ..)| kind == "changes").map(|(.., n)| n).collect();
    assert_eq!(notices, ["sent", "sent-later"]);
    // And the held one stays recorded: a late release of it by the page shows nothing.
    assert_eq!(reads.held.release(&folder.0, &since, || panic!("shown twice")), Released::AlreadySent);
}

#[test]
fn what_happened_keeps_each_closed_check_as_it_keeps_the_pages() {
    let folder = Folder::new("ledger");
    std::fs::create_dir_all(&folder.0).unwrap();
    let ledger = crate::ledger::TaskLedger::open(&folder.0).unwrap();
    let mut checks = TaskLedgerChecks(&ledger);
    let (full, part, failed) = (checks.begin().unwrap(), checks.begin().unwrap(), checks.begin().unwrap());
    for id in [&full, &part, &failed] {
        assert!(id.len() == 36 && id.chars().all(|c| c == '-' || c.is_ascii_hexdigit() && !c.is_ascii_uppercase()), "{id}");
    }
    checks.end(&full, LedgerEnd::Complete);
    checks.end(&part, LedgerEnd::Partial);
    checks.end(&failed, LedgerEnd::Failed(failure_code(&json!({ "sunday-check": "denied" }))));
    let rows = ledger.list(10);
    let row = |id: &str| rows.iter().find(|r| r.task_id == id).unwrap();
    let tools = |id: &str| row(id).events.iter().filter(|e| serde_json::to_value(&e.kind).unwrap() == "tool").map(|e| e.detail.clone()).collect::<Vec<_>>();
    assert_eq!(tools(&full), ["planning_center.refresh complete"]);
    assert_eq!(tools(&part), ["planning_center.refresh partial"]);
    assert!(tools(&failed).is_empty());
    assert_eq!(serde_json::to_value(&row(&full).state).unwrap(), "verified");
    assert_eq!(serde_json::to_value(&row(&failed).state).unwrap(), "failed");
    assert_eq!(serde_json::to_value(&row(&failed).failure).unwrap(), "denied");
    // The page's own codes for a failed check (harness-bridge.ts checkFailure).
    for (error, code) in [(json!({ "sunday-check": "organization-unverified" }), "unverified"), (json!({ "sunday-check": "busy" }), "cancelled"),
        (json!("not-connected"), "denied"), (json!({ "sign-in-not-renewed": "invalid-credentials" }), "denied"), (json!({ "sunday-check": "provider-failure" }), "provider-failure")] {
        assert_eq!(failure_code(&error), code, "{error}");
    }
}

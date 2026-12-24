//! One check while Ozzie is closed, on a phone (docs/planning/mobile-checks-while-closed.md 2.1, slice 3): read
//! watch.json, decide whether a check is due, take the one turn to read Planning Center, read the plans Settings watch
//! within the phone's own time, keep the saved checks, let the findings engine work out what the page's Keeping watch
//! would have kept and told, write that back all or nothing, and hand any notice to the phone as one fixed line.
//! Planning Center is read only, never written; no AI; nothing is logged; no name leaves the captures. No Tauri types:
//! the app wires the real reads, ledger and notices (src-tauri closed_check.rs); tests wire fakes.
use crate::held_notice::{Episode, HeldOnce, Released};
use crate::phone_notice::Line;
use crate::phone_schedule::{closed_run_due, interval_of_prefs, Schedule};
use crate::script_engine::ScriptEngine;
use crate::watch_file::{self, Snapshot, WatchError, WrittenAll};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::Path;

pub const SETTINGS: &str = "ozzie.settings.v1";
pub const SCHEDULE: &str = "ozzie.proactive.schedule.v1";
pub const PREFS: &str = "ozzie.proactive.prefs.v1";
/// The services watched besides Settings' own (the page's watched-services.ts).
pub const ALSO_WATCHED: &str = "ozzie.also-watched.v1";

/// Whether watch.json still has `service_type_id` watched for `organization`: Settings' service, or one of the others
/// (the page's watched-services.ts). Stop watching deletes a service's saved checks only once it is gone from here, so
/// no check while Ozzie is closed that starts afterwards reads it. A value that can't be read lists nothing, as a run
/// reads it.
pub fn lists_service(
    snapshot: &watch_file::Snapshot,
    organization: &str,
    service_type_id: &str,
) -> bool {
    let value = |key: &str| {
        snapshot
            .entries
            .get(key)
            .and_then(|e| serde_json::from_str::<Value>(&e.value).ok())
            .unwrap_or(Value::Null)
    };
    let settings = value(SETTINGS);
    let also = value(ALSO_WATCHED);
    let ours = |v: &Value| v["organization"].as_str() == Some(organization);
    // Settings' own only once it names a plan too, exactly as a run reads it (`configured`: digits): half-typed, it isn't
    // watched. A plan id the page wouldn't take (a leading 0, too long) still counts here, as a run would read it, so a
    // delete is refused (safe) until Settings is corrected.
    let planned = settings["planId"]
        .as_str()
        .is_some_and(|p| !p.is_empty() && p.bytes().all(|c| c.is_ascii_digit()));
    (ours(&settings) && planned && settings["serviceTypeId"].as_str() == Some(service_type_id))
        || (ours(&also)
            && also["services"].as_array().is_some_and(|list| {
                list.iter()
                    .any(|s| s["serviceTypeId"].as_str() == Some(service_type_id))
            }))
}
/// The time kept back from the reads for the engine and the writes after them.
pub const MARGIN_MS: u64 = 7_000;
/// Less time than this left for a read's pages, and it isn't started (READ_START_MS adds its identity check).
pub const MIN_READ_MS: u64 = 2_000;
/// The longest a sign-in renewal can take once started, the wait for the sign-in's lock aside: Planning Center's token
/// request and the identity check after it, each limited to 15 s by the sign-in client (provider.rs), and the Keychain
/// write. A renewal, or restoring a saved sign-in (which renews it), is never started with less time than this left, plus
/// MIN_READ_MS: one cut off after Planning Center replaced the renewal token but before the Keychain kept the new one
/// would leave Ozzie signed out (2.4).
pub const RENEWAL_WORST_MS: u64 = 32_000;
/// The longest the identity check every Planning Center read begins with can take: the sign-in client's 15 s
/// (provider.rs). The run's stop can't cut it short, so nothing that begins with one starts without the time for it.
pub const IDENTITY_WORST_MS: u64 = 15_000;
/// The longest one page of a read can take (source.rs: 2 s to connect, 5 s in all). A page under way when a read's time
/// runs out ends within MARGIN_MS.
pub const PAGE_WORST_MS: u64 = 5_000;
/// The least time a plan's read is started with: its identity check's worst case, and a read (review 2, M-b).
pub const READ_START_MS: u64 = IDENTITY_WORST_MS + MIN_READ_MS;
/// The least time the next plan of a service is asked for with: two lookups (the upcoming plans, then the plan's
/// times), each an identity check and a page, and a read.
pub const NEXT_PLAN_MS: u64 = 2 * (IDENTITY_WORST_MS + PAGE_WORST_MS) + MIN_READ_MS;
/// A write that finds watch.json changed is worked out again this many times at most.
pub const WRITE_TRIES: usize = 3;
/// At most this many plans are read, the one in Settings first (watched-services.ts MAX_WATCHED).
pub const MAX_PLANS: usize = 4;

/// The phone, for the page's own words for a failure.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Device {
    IPhone,
    IPad,
    Android,
}
impl Device {
    fn word(self) -> &'static str {
        match self {
            Self::IPhone => "iphone",
            Self::IPad => "ipad",
            Self::Android => "android",
        }
    }
}

/// One plan to read, as the engine's `closedPlan` names it.
#[derive(Clone, Debug, PartialEq)]
pub struct PlanToRead {
    pub service_type_id: String,
    pub plan_id: String,
    pub main: bool,
    pub kids_team_ids: Vec<String>,
    pub form_ids: Option<Vec<String>>,
    pub checkins_event_id: Option<String>,
}
/// What one read came to: the saved check, or why there is none: `error`, the closed words the page's own check is told
/// (`{"sunday-check": "denied"}` and the like, never provider text); `connect`, Planning Center couldn't be reached at all.
pub enum ReadResult {
    Capture(Value),
    Failed { error: Value, connect: bool },
    /// The read was stopped part way at the run's hard deadline: the run is out of time.
    OutOfTime,
    /// The read wasn't started: the sign-in needed renewing and the time left couldn't hold a renewal (RENEWAL_WORST_MS).
    NotStarted,
}
/// Why the church in use isn't known.
#[derive(Clone, Debug, PartialEq)]
pub enum ChurchError {
    /// The time left can't hold restoring the saved sign-in (RENEWAL_WORST_MS): nothing was started.
    NoTime,
    /// Restoring the saved sign-in for the church in Settings couldn't reach Planning Center: a can't-connect failure of
    /// that church's check (2.5), with the page's closed words for it.
    Unreachable(Value),
}

/// Planning Center, through the process's one shared connection and turn.
pub trait ClosedReads {
    /// The church the held sign-in is for; None with none held. With none in use yet and one saved, it is restored first,
    /// only when `left_ms` holds a renewal (RENEWAL_WORST_MS): otherwise `ChurchError::NoTime`, nothing started.
    fn church(&mut self, left_ms: u64) -> Result<Option<String>, ChurchError>;
    /// The time a read needs before it can start: a renewal's (RENEWAL_WORST_MS) when the sign-in needs renewing, else 0.
    fn time_needed(&mut self) -> u64;
    /// The one turn to read Planning Center, only if nobody holds it now (`Turns::take_now`); dropped when the run ends.
    fn take_turn(&mut self) -> Option<Box<dyn Send>>;
    /// The newest saved check of a plan, for its church's zone and its day.
    fn latest(&mut self, organization: &str, plan_id: &str) -> Option<Value>;
    /// The service type's first plan after `after_date` (native `next_plan`): Ok(None) with none planned yet. A sign-in
    /// renewal for it only when `left_ms` holds one (RENEWAL_WORST_MS); Err when it couldn't be asked.
    fn next_plan(&mut self, service_type_id: &str, after_date: &str, left_ms: u64) -> Result<Option<Value>, ()>;
    /// One plan read within `budget_ms`.
    fn read(&mut self, plan: &PlanToRead, budget_ms: u64) -> ReadResult;
    /// Keeps a finished check with the saved checks (`save_recording`). Best effort.
    fn save(&mut self, capture: &Value);
    /// Another check of the same phone asked this run to give way (an iPhone's longer run waking while a refresh runs;
    /// product closed_ios.rs `give_way`): nothing more is started. A run that hasn't read yet ends busy, as when someone
    /// else reads, writing nothing; a read already under way finishes and is kept, and another service is only not read,
    /// as with no time left for it. Never set by anything else.
    fn gave_way(&mut self) -> bool {
        false
    }
}
/// The phone's notice: one fixed line, nothing else. True when it was shown. A notice bringing a held one is shown under
/// the held record's lock (held_notice.rs), so it must not wait on the main thread (review 4).
pub trait Notifier {
    fn notify(&mut self, line: Line, local_only: bool) -> bool;
}
/// What happened's own record of each check (the task ledger), closed words only.
pub trait CheckLedger {
    /// A check's task, started; None when the ledger can't take one (the check still runs).
    fn begin(&mut self) -> Option<String>;
    /// The task ended: read in full or in part, or failed.
    fn end(&mut self, task: &str, ended: LedgerEnd);
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LedgerEnd {
    Complete,
    Partial,
    /// With the ledger's closed failure code (harness-bridge.ts `checkFailure`).
    Failed(&'static str),
}
/// The ledger's code for a failed check, from the closed words it was told (harness-bridge.ts `checkFailure`).
pub fn failure_code(error: &Value) -> &'static str {
    let known = error.to_string();
    let any = |words: &[&str]| words.iter().any(|w| known.contains(w));
    if known.contains("organization-unverified") {
        "unverified"
    } else if any(&["\"busy\"", "\"cancelled\"", "\"locked\""]) {
        "cancelled"
    } else if any(&["not-connected", "missing-credentials", "invalid-credentials", "invalid-token", "denied", "store-unavailable", "\"unavailable\""]) {
        "denied"
    } else {
        "provider-failure"
    }
}

/// The task ledger (ledger.rs) as What happened keeps a page's check (harness-bridge.ts `#checkTask`, through `ledgerDetail`): admitted and running, one tool event saying whether
/// it read in full, then verified or failed. The task id is a fresh random UUID; nothing else is kept.
pub struct TaskLedgerChecks<'a>(pub &'a crate::ledger::TaskLedger);
impl CheckLedger for TaskLedgerChecks<'_> {
    fn begin(&mut self) -> Option<String> {
        let mut b = [0u8; 16];
        getrandom::fill(&mut b).ok()?;
        b[6] = (b[6] & 0x0f) | 0x40;
        b[8] = (b[8] & 0x3f) | 0x80;
        let hex: String = b.iter().map(|x| format!("{x:02x}")).collect();
        let id = format!("{}-{}-{}-{}-{}", &hex[0..8], &hex[8..12], &hex[12..16], &hex[16..20], &hex[20..32]);
        let skill = crate::fixed::skill("sunday-ready")?;
        self.0.admit(&id, "check", "sunday-ready", &skill.hash).ok()?;
        self.0.transition(&id, "running", None).ok()?;
        Some(id)
    }
    fn end(&mut self, task: &str, ended: LedgerEnd) {
        let _ = match ended {
            LedgerEnd::Failed(code) => self.0.transition(task, "failed", Some(code)),
            done => {
                let detail = if done == LedgerEnd::Complete { "planning_center.refresh complete" } else { "planning_center.refresh partial" };
                let _ = self.0.event(task, "tool", detail);
                self.0.transition(task, "verified", None)
            }
        };
    }
}
/// The phone's clocks: the wall clock for the engine's `now`, and time since the run began for its deadline.
pub trait Clock {
    fn now_ms(&self) -> u64;
    fn elapsed_ms(&self) -> u64;
}

/// How a run ended. Closed words only.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RunEnd {
    /// Nothing due (or paused, or not set up): nothing read or written.
    NotDue,
    /// Something else is reading Planning Center: nothing read or written.
    Busy,
    /// Ran: the engine's outcome ("ok", "failed", "interrupted", "released") and how many notices were shown (at most one).
    Ran { outcome: String, notices: usize },
    /// The script engine or watch.json couldn't be used; nothing written.
    Unavailable(&'static str),
    /// watch.json kept changing under the run: nothing written.
    Conflicted,
}

pub struct ClosedRun<'a> {
    pub dir: &'a Path,
    pub engine: &'a mut dyn ScriptEngine,
    pub reads: &'a mut dyn ClosedReads,
    pub notifier: &'a mut dyn Notifier,
    /// The process's last held notice shown (`HeldOnce::shared`), which the page's own release goes through too.
    pub held: &'a HeldOnce,
    pub ledger: &'a mut dyn CheckLedger,
    pub clock: &'a dyn Clock,
    pub device: Device,
    /// The phone's own zone (IANA), for a church's zone not yet known.
    pub time_zone: String,
    /// The phone's time for the whole run, from its start.
    pub deadline_ms: u64,
}

fn values_of(snapshot: &Snapshot) -> Map<String, Value> {
    snapshot.entries.iter().map(|(k, e)| (k.clone(), Value::String(e.value.clone()))).collect()
}
/// The revision of every key the run read: each listed key (0 when not there, so one added meanwhile is seen) and every
/// key the file holds.
fn revs_of(snapshot: &Snapshot) -> BTreeMap<String, u64> {
    let mut revs: BTreeMap<String, u64> = watch_file::exact_keys().map(|k| (k.to_owned(), 0)).collect();
    revs.extend(snapshot.entries.iter().map(|(k, e)| (k.clone(), e.rev)));
    revs
}
fn iso(ms: u64) -> String {
    crate::sunday_check::rfc3339(ms)
}
fn numeric(text: &str) -> bool {
    !text.is_empty() && text.len() <= 32 && text.bytes().all(|c| c.is_ascii_digit()) && !text.starts_with('0')
}
fn strings(v: &Value) -> Vec<String> {
    v.as_array().into_iter().flatten().filter_map(|x| x.as_str().map(str::to_owned)).collect()
}

impl ClosedRun<'_> {
    fn call(&mut self, entry: &str, input: &Value) -> Result<Value, RunEnd> {
        let answer = self.engine.call(entry, &input.to_string()).map_err(|_| RunEnd::Unavailable("engine"))?;
        serde_json::from_str(&answer).map_err(|_| RunEnd::Unavailable("engine"))
    }
    fn plans_of(answer: &Value) -> Vec<(PlanToRead, Option<String>)> {
        answer["plans"]
            .as_array()
            .into_iter()
            .flatten()
            .take(MAX_PLANS)
            .filter_map(|p| {
                let (st, plan) = (p["serviceTypeId"].as_str()?, p["planId"].as_str()?);
                (numeric(st) && numeric(plan)).then(|| {
                    (
                        PlanToRead {
                            service_type_id: st.to_owned(),
                            plan_id: plan.to_owned(),
                            main: p["main"] == true,
                            kids_team_ids: strings(&p["kidsTeamIds"]),
                            form_ids: p.get("formIds").map(strings),
                            checkins_event_id: p["checkinsEventId"].as_str().map(str::to_owned),
                        },
                        p["after"].as_str().map(str::to_owned),
                    )
                })
            })
            .collect()
    }

    fn left(&self) -> u64 {
        self.deadline_ms.saturating_sub(self.clock.elapsed_ms()).saturating_sub(MARGIN_MS)
    }
    /// The newest saved check of each plan the engine would read now, by plan id: from this phone, nothing read.
    fn latest_of(&mut self, organization: &str, plans: &[(PlanToRead, Option<String>)]) -> Map<String, Value> {
        plans.iter().filter_map(|(p, _)| self.reads.latest(organization, &p.plan_id).map(|c| (p.plan_id.clone(), c))).collect()
    }

    /// The run, start to end. Never panics; every way it can end is a RunEnd.
    pub fn run(&mut self) -> RunEnd {
        let Ok(snapshot) = watch_file::read(self.dir) else { return RunEnd::Unavailable("watch-file") };
        // 2. Due? By the page's own phone schedule, natively; paused or not set up: nothing more, but a held notice whose
        // quiet hours have ended still goes out (2.7), with nothing read.
        let started_at = iso(self.clock.now_ms());
        let entry = |k: &str| snapshot.entries.get(k).map(|e| e.value.as_str());
        let settings: Value = entry(SETTINGS).and_then(|s| serde_json::from_str(s).ok()).unwrap_or(Value::Null);
        let organization = settings["organization"].as_str().unwrap_or("").to_owned();
        let configured = numeric(&organization)
            && ["serviceTypeId", "planId"].iter().all(|k| settings[*k].as_str().is_some_and(|v| !v.is_empty() && v.bytes().all(|c| c.is_ascii_digit())));
        let schedule: Option<Schedule> = entry(SCHEDULE).and_then(|s| serde_json::from_str(s).ok());
        let Some(schedule) = schedule else { return RunEnd::NotDue };
        let held = schedule.held.is_some() && !schedule.paused;
        if !closed_run_due(&schedule, &started_at, configured, &interval_of_prefs(entry(PREFS))) {
            return if held { self.release(&snapshot, &organization) } else { RunEnd::NotDue };
        }
        // The church connected now (a saved sign-in restored when the time left holds it); another church, or none:
        // nothing read. No time to restore it: the run is kept as out of time, nothing read. Restoring it couldn't reach
        // Planning Center: the check failed as can't connect (recorded once, never a failure in a row), nothing read.
        let church = match self.reads.church(self.left()) {
            Ok(church) => church,
            Err(ChurchError::NoTime) => {
                // Asked to give way to another check meanwhile: busy, nothing written, as below (review round 4, B).
                if self.reads.gave_way() {
                    return RunEnd::Busy;
                }
                let input = json!({ "values": values_of(&snapshot), "now": started_at, "timeZone": self.time_zone, "church": null,
                    "device": self.device.word(), "startedAt": started_at, "reads": [], "outOfTime": true, "notStarted": true });
                return self.finish(input);
            }
            Err(ChurchError::Unreachable(error)) => {
                if !configured {
                    return RunEnd::NotDue;
                }
                let mut read = json!({ "serviceTypeId": settings["serviceTypeId"], "planId": settings["planId"], "main": true,
                    "failure": { "error": error, "connect": true } });
                if let Some(task) = self.ledger.begin() {
                    self.ledger.end(&task, LedgerEnd::Failed(failure_code(&error)));
                    read["task"] = json!(task);
                }
                let input = json!({ "values": values_of(&snapshot), "now": started_at, "timeZone": self.time_zone, "church": organization,
                    "device": self.device.word(), "startedAt": started_at, "reads": [read] });
                return self.finish(input);
            }
        };
        if church.as_deref() != Some(organization.as_str()) {
            return if held { self.release(&snapshot, &organization) } else { RunEnd::NotDue };
        }
        // 3. The one turn, only if nobody is reading now; none to keep once asked to give way to another check.
        let Some(_turn) = self.reads.take_turn() else { return RunEnd::Busy };
        if self.reads.gave_way() {
            return RunEnd::Busy;
        }
        // Which services are watched, as they are now that the run holds the turn: the page may have stopped watching one
        // since the run read watch.json (Stop watching deletes its saved checks while it holds this turn). Changed: nothing
        // read this time, as when busy, and the next run starts from the new list, so none keeps a check of a service no
        // longer watched.
        let Ok(now) = watch_file::read(self.dir) else {
            return RunEnd::Unavailable("watch-file");
        };
        let same = |key: &str| {
            now.entries.get(key).map(|e| &e.value) == snapshot.entries.get(key).map(|e| &e.value)
        };
        if !same(SETTINGS) || !same(ALSO_WATCHED) {
            return RunEnd::Busy;
        }

        // 4. Which plans, as the page would read them now: a passed plan's next one asked for, and read instead.
        let values = values_of(&snapshot);
        let base = json!({ "values": values, "now": started_at, "timeZone": self.time_zone, "church": church });
        let first = match self.call("closedPlan", &base) { Ok(v) => v, Err(end) => return end };
        if first["ready"] != true {
            return RunEnd::NotDue;
        }
        let mut plans = Self::plans_of(&first);
        let mut next = Map::new();
        for (plan, after) in &plans {
            if let Some(after) = after {
                // Asked only with the time its two lookups can take: otherwise not asked this time, as when it fails.
                let left = self.left();
                let answer = if left < NEXT_PLAN_MS || self.reads.gave_way() { Err(()) } else { self.reads.next_plan(&plan.service_type_id, after, left) };
                let answer = answer.map_or(json!("failed"), |n| n.unwrap_or(Value::Null));
                next.insert(plan.service_type_id.clone(), answer);
            }
        }
        let mut input = json!({ "values": values, "now": started_at, "timeZone": self.time_zone, "church": church, "next": next,
            "latest": self.latest_of(&organization, &plans) });
        if !next.is_empty() {
            match self.call("closedPlan", &input) {
                Ok(v) => plans = Self::plans_of(&v),
                Err(end) => return end,
            }
            input["latest"] = Value::Object(self.latest_of(&organization, &plans));
        }
        if !plans.first().is_some_and(|(p, _)| p.main) {
            return RunEnd::NotDue;
        }

        // 5. Each plan, the first service first, within the phone's time. Out of time: when the first service wasn't
        // read, or a read was stopped part way; another service with no time left to start is only not read (2.1).
        // Nothing started at all (the first service's read, or the renewal before it, didn't fit): recorded once in a row.
        let (mut out_of_time, mut not_started) = (false, false);
        let mut reads = Vec::new();
        for (plan, _) in &plans {
            // Asked to give way to another check: nothing more starts. Nothing read yet: busy, nothing written; the first
            // service read already: kept, and the others only not read.
            if self.reads.gave_way() {
                if reads.is_empty() {
                    return RunEnd::Busy;
                }
                break;
            }
            let left = self.left();
            if left < READ_START_MS + self.reads.time_needed() {
                out_of_time |= plan.main;
                not_started |= plan.main;
                break;
            }
            let task = self.ledger.begin();
            let mut read = json!({ "serviceTypeId": plan.service_type_id, "planId": plan.plan_id, "main": plan.main });
            if let Some(task) = &task {
                read["task"] = json!(task);
            }
            let mut failed = false;
            match self.reads.read(plan, left) {
                ReadResult::Capture(capture) => {
                    let complete = capture["reads"].as_array().into_iter().flatten().all(|r| r["outcome"] == "ok" || r["outcome"] == "not-requested");
                    // 6. Kept with the saved checks, as the page's own check keeps it.
                    self.reads.save(&capture);
                    if let Some(task) = &task {
                        self.ledger.end(task, if complete { LedgerEnd::Complete } else { LedgerEnd::Partial });
                    }
                    read["capture"] = capture;
                }
                ReadResult::OutOfTime | ReadResult::NotStarted if !plan.main => {
                    if let Some(task) = &task {
                        self.ledger.end(task, LedgerEnd::Failed("cancelled"));
                    }
                    break;
                }
                result @ (ReadResult::OutOfTime | ReadResult::NotStarted) => {
                    if let Some(task) = &task {
                        self.ledger.end(task, LedgerEnd::Failed("cancelled"));
                    }
                    out_of_time = true;
                    not_started = matches!(result, ReadResult::NotStarted);
                    break;
                }
                ReadResult::Failed { error, connect } => {
                    if let Some(task) = &task {
                        self.ledger.end(task, LedgerEnd::Failed(failure_code(&error)));
                    }
                    read["failure"] = json!({ "error": error, "connect": connect });
                    failed = plan.main;
                }
            }
            reads.push(read);
            // The first service failing ends the round, as on the page: the others aren't read.
            if failed {
                break;
            }
        }
        input["device"] = json!(self.device.word());
        input["startedAt"] = json!(started_at);
        input["reads"] = Value::Array(reads);
        if out_of_time {
            input["outOfTime"] = json!(true);
        }
        if not_started {
            input["notStarted"] = json!(true);
        }
        self.finish(input)
    }

    /// Nothing due: a held notice whose quiet hours have ended goes out, rechecked against what is kept, with nothing read
    /// (the page's tick does the same). Only with the turn: while the page checks, its own check and tick decide, so the
    /// two never release the same notice (review 2, H). Still quiet, or nothing held: nothing written.
    fn release(&mut self, snapshot: &Snapshot, organization: &str) -> RunEnd {
        let Some(_turn) = self.reads.take_turn() else { return RunEnd::Busy };
        let now = iso(self.clock.now_ms());
        let values = values_of(snapshot);
        let plans = match self.call("closedPlan", &json!({ "values": values, "now": now, "timeZone": self.time_zone, "church": null })) {
            Ok(v) => Self::plans_of(&v),
            Err(end) => return end,
        };
        let input = json!({ "values": values, "now": now, "timeZone": self.time_zone, "church": null, "device": self.device.word(),
            "startedAt": now, "reads": [], "releaseOnly": true, "latest": self.latest_of(organization, &plans) });
        self.finish(input)
    }

    /// 7–9. What it comes to; its one notice shown, then worked out again with what became of it, and written all or
    /// nothing. Worked out from watch.json as it is now, read again here: what the page wrote while the run read (a held
    /// notice it released, say) is never told again (review 3, M). A write that finds watch.json changed meanwhile is
    /// worked out again, with the same reads and the same notice (never shown twice).
    fn finish(&mut self, mut input: Value) -> RunEnd {
        let Ok(now) = watch_file::read(self.dir) else { return RunEnd::Unavailable("watch-file") };
        let mut values = values_of(&now);
        let mut delivered: Option<Vec<Value>> = None;
        // Shown by this run: one the page had shown already is "sent" to the engine but not counted here.
        let mut notices = 0;
        let mut seen = revs_of(&now);
        for _ in 0..WRITE_TRIES {
            input["now"] = json!(iso(self.clock.now_ms()));
            input["values"] = Value::Object(values.clone());
            if let Some(d) = &delivered {
                input["delivered"] = Value::Array(d.clone());
            }
            let mut answer = match self.call("closedRun", &input) { Ok(v) => v, Err(end) => return end };
            if delivered.is_none() {
                // One notice a run (2.7). One that brings a held notice goes through the process's one record of the last
                // held notice shown: shown already (by the page's own release), it is answered as sent and not shown again,
                // unless it brings this run's own changes too.
                let mut shown: Vec<Value> = Vec::new();
                for n in answer["notices"].as_array().into_iter().flatten().take(1) {
                    let line = Line::attention(n["day"].as_str().unwrap_or("service")).or_else(|| Line::attention("service"));
                    let notifier = &mut *self.notifier;
                    let mut show = || line.is_some_and(|l| notifier.notify(l, n["localOnly"] == true));
                    let released = match n["held"].as_str().and_then(Episode::of) {
                        // It brings this run's own changes too: shown even when the held one was (review 4).
                        Some(episode) if n["own"] == true => self.held.release_with_news(self.dir, &episode, show),
                        Some(episode) => self.held.release(self.dir, &episode, show),
                        None if show() => Released::Shown,
                        None => Released::NotShown,
                    };
                    notices += usize::from(released == Released::Shown);
                    let sent = released != Released::NotShown;
                    shown.push(json!(if sent { "sent" } else { "unavailable" }));
                }
                if !shown.is_empty() {
                    input["delivered"] = Value::Array(shown.clone());
                    delivered = Some(shown);
                    answer = match self.call("closedRun", &input) { Ok(v) => v, Err(end) => return end };
                } else {
                    delivered = Some(Vec::new());
                }
            }
            let outcome = answer["outcome"].as_str().unwrap_or("ok").to_owned();
            if outcome == "not-due" {
                return RunEnd::NotDue;
            }
            let writes: BTreeMap<String, String> = answer["writes"]
                .as_object()
                .into_iter()
                .flatten()
                .filter_map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_owned())))
                .collect();
            match watch_file::write_all(self.dir, &writes, &seen) {
                Ok(WrittenAll::Saved) => return RunEnd::Ran { outcome, notices },
                Ok(WrittenAll::Reset) => return RunEnd::Unavailable("watch-file"),
                Ok(WrittenAll::Conflict(now)) => {
                    values = values_of(&now);
                    seen = revs_of(&now);
                }
                Err(WatchError::NotWatched | WatchError::TooLarge | WatchError::Unavailable) => return RunEnd::Unavailable("watch-file"),
            }
        }
        RunEnd::Conflicted
    }
}

#[cfg(test)]
#[path = "closed_run_tests.rs"]
mod tests;

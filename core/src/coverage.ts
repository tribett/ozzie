export type Completeness = "complete" | "partial" | "stale" | "denied" | "unreadable" | "unverified";
export interface CoverageScope {
  scope_id: string; source: string; check_time: string; valid_until: string;
  completeness: Completeness;
}
export interface Observation<T> { scope_id: string; value: T }
export interface ServingInterval { starts_at: string; ends_at: string }
/** The times a finding covers (sunday-brief.ts Finding `covers`), earliest first and each once, where they are more than one. */
export const covering = (times: readonly ServingInterval[]): { covers?: ServingInterval[] } => {
  const own = [...new Map(times.map(t => [`${t.starts_at} ${t.ends_at}`, { ...t }])).entries()].sort(([a], [b]) => a < b ? -1 : 1).map(([, t]) => t);
  return own.length > 1 ? { covers: own } : {};
};
export interface ServingAssignment {
  assignment_id: string; status: "C" | "U" | "D" | "cancelled" | "unknown";
  notification: "sent" | "unsent" | "unknown";
  intervals: ServingInterval[]; time_semantics: "verified" | "unverified";
}
export interface LeadRequirement {
  mapping: "required" | "not-required" | "unknown";
  // Only IDs of assignments for the explicitly mapped Sunday lead role.
  assignment_ids: string[];
}
export interface CoverageCandidate {
  person_id: string;
  membership: Observation<boolean | null>;
  eligibility: Observation<boolean | null>;
  availability: Observation<"available" | "unavailable" | "unknown">;
  blockouts: Observation<ServingInterval[] | null>;
  assignments: Observation<ServingAssignment[]>;
}
/** Who one of a position's assignments is, with that person's own recorded blockouts (null: couldn't be verified). */
export interface ScheduledPerson {
  assignment_id: string; person_id: string;
  blockouts: Observation<ServingInterval[] | null>;
}
export interface CoveragePosition {
  position_id: string; team_id: string;
  interval: ServingInterval | null;
  remaining_need: Observation<number | null>;
  lead: Observation<LeadRequirement>;
  assignments: Observation<ServingAssignment[]>;
  candidates: CoverageCandidate[];
  /** The people behind `assignments`, for their blockouts. Absent: none supplied, so no scheduled blockout is checked. */
  scheduled?: ScheduledPerson[];
}
/**
 * One team's scheduled lead at one service time the team serves, where its Church rules ask for one (Codex review 14): a
 * thing of its own, never hung on one of the team's positions. `interval`: null when what the team serves here has no time
 * the check could read, and the plan has a service time it isn't known to serve.
 */
export interface LeadNeed {
  team_id: string;
  /** The lead position's own name, as the Church rules have it. */
  role: string;
  interval: ServingInterval | null;
  /** Everyone scheduled to that lead position on this plan, whatever their time or answer. */
  assignments: Observation<ServingAssignment[]>;
  /** The read the times come from. */
  times_scope_id: string;
}
/**
 * Whether that time has its lead: `covered` once someone confirmed leads through it; `uncovered` when no one confirmed
 * does, though someone may be scheduled and not have accepted (`pending_ids`); `unknown` when an answer or a time that
 * could cover it couldn't be read. Someone who declined is no longer scheduled, whatever else is on their row.
 */
export interface LeadAssessment {
  team_id: string; role: string; interval: ServingInterval | null;
  state: "covered" | "uncovered" | "unknown";
  pending_ids: string[];
}
export interface CoverageInput {
  evaluated_at: string;
  required_scope_ids: string[];
  scopes: CoverageScope[];
  positions: CoveragePosition[];
  /** Each team's lead at each service time it serves. Absent: a position's lead is judged at that position alone. */
  leads?: LeadNeed[];
}
export interface CoverageIssue {
  code: string; scope_id: string | null; position_id: string | null;
  person_id: string | null; message: string;
}
export interface CandidateAssessment {
  person_id: string;
  disposition: "suggestion" | "possible-conflict" | "unverified" | "excluded";
  reasons: string[];
}
export interface PositionAssessment {
  position_id: string; team_id: string;
  remaining_need: number | null;
  lead: "not-required" | "confirmed" | "missing" | "unverified";
  pending_assignment_ids: string[];
  /**
   * Confirmed or pending people here whose own recorded blockout overlaps their serving time, with the first time it
   * overlaps, in the source's order (`every`: each of them, where it is more than one). Worth a look: Planning Center still
   * counts them, so remaining_need never changes.
   */
  scheduled_blockouts: { assignment_id: string; person_id: string; interval: ServingInterval; every?: ServingInterval[] }[];
  candidates: CandidateAssessment[];
}
export interface CoverageResult {
  evaluated_at: string; scopes: CoverageScope[];
  status: "checked-scope-clear" | "findings" | "unverified";
  positions: PositionAssessment[];
  issues: CoverageIssue[];
  /** One for each of the input's leads, in its order; absent when it had none to judge. */
  leads?: LeadAssessment[];
}

// Explicit offsets only. Date.parse alone accepts local timestamps and normalizes invalid dates.
function instant(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return NaN;
  const [, year, month, day, hour, minute, second, zone] = match;
  const days = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > days ||
      Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59 ||
      (zone !== "Z" && (Number(zone!.slice(1, 3)) > 23 || Number(zone!.slice(4)) > 59))) return NaN;
  return Date.parse(value);
}

function interval(value: ServingInterval | null): [number, number] | null {
  if (!value) return null;
  const start = instant(value.starts_at), end = instant(value.ends_at);
  return Number.isFinite(start) && Number.isFinite(end) && start < end ? [start, end] : null;
}

function unresolvedResponse(assignment: ServingAssignment): boolean {
  return assignment.status === "unknown" || assignment.time_semantics !== "verified" ||
    !assignment.intervals.length;
}

function unresolvedAssignment(assignment: ServingAssignment): boolean {
  return unresolvedResponse(assignment) || assignment.intervals.some(t => !interval(t));
}

function duplicateAssignmentIds(assignments: ServingAssignment[]): Set<string> {
  const seen = new Set<string>(), duplicates = new Set<string>();
  for (const assignment of assignments) {
    if (seen.has(assignment.assignment_id)) duplicates.add(assignment.assignment_id);
    seen.add(assignment.assignment_id);
  }
  return duplicates;
}

/** Two times overlap when each starts before the other ends; one ending as the other starts doesn't. */
const overlaps = (a: [number, number], b: [number, number]) => a[0] < b[1] && b[0] < a[1];

/**
 * Each recorded blockout against one serving time, in source order: whether it overlaps, or "unverified" when its times
 * (or the serving time) couldn't be verified. The one blockout rule, for people who could help and people already scheduled.
 */
function blockoutMatches(blockouts: ServingInterval[], target: [number, number] | null): ("overlap" | "clear" | "unverified")[] {
  return blockouts.map(blockout => {
    const bounds = interval(blockout);
    return !bounds || !target ? "unverified" : overlaps(bounds, target) ? "overlap" : "clear";
  });
}

function covers(assignment: ServingAssignment, target: [number, number]): boolean {
  // Sort a new bounds array, never the source records or candidate list.
  const times = assignment.intervals.map(t => interval(t)!).sort((a, b) => a[0] - b[0]);
  let coveredUntil = target[0];
  for (const [start, end] of times) {
    if (start > coveredUntil) return false;
    coveredUntil = Math.max(coveredUntil, end);
    if (coveredUntil >= target[1]) return true;
  }
  return false;
}

/** Pure fixed-observation evaluation; no provider, model, clock or I/O. */
export function evaluateCoverage(input: CoverageInput): CoverageResult {
  const issues: CoverageIssue[] = [];
  const report = (code: string, message: string, scope_id: string | null = null, position_id: string | null = null, person_id: string | null = null) =>
    issues.push({ code, message, scope_id, position_id, person_id });
  const now = instant(input.evaluated_at);
  const usableScopes = new Set<string>();
  if (!input.positions.length) report("positions-unverified", "Some coverage couldn't be verified: no positions were supplied.");
  if (!input.required_scope_ids.length || !Number.isFinite(now)) report("scope-unverified", "Some coverage couldn't be verified: missing scope or evaluation clock.");
  for (const id of new Set(input.required_scope_ids)) {
    const matches = input.scopes.filter(s => s.scope_id === id);
    const scope = matches[0];
    if (matches.length === 1 && scope && scope.source.trim() && scope.completeness === "complete" &&
        instant(scope.check_time) <= now && now <= instant(scope.valid_until)) usableScopes.add(id);
    else report("scope-unverified", "Some coverage couldn't be verified: missing, duplicate, incomplete or out-of-date scope.", id);
  }
  const usable = <T>(observation: Observation<T>, position_id: string): boolean => {
    if (usableScopes.has(observation.scope_id)) return true;
    report("observation-unverified", "Some coverage couldn't be verified for this observation.", observation.scope_id, position_id);
    return false;
  };
  const leads: LeadAssessment[] | undefined = input.leads?.map(need => {
    const target = interval(need.interval), rows = need.assignments.value, duplicates = duplicateAssignmentIds(rows);
    const scheduled = rows.filter(a => a.status !== "D" && a.status !== "cancelled");
    const read = (a: ServingAssignment) => !duplicates.has(a.assignment_id) && !unresolvedAssignment(a);
    // Someone who could be here though their own row can't say so: a time of theirs unread, or their answer.
    const could = (a: ServingAssignment) => !read(a) && (!target || a.time_semantics !== "verified" || !a.intervals.length || a.intervals.some(t => !interval(t)) || covers(a, target));
    const covered = target !== null && scheduled.some(a => a.status === "C" && read(a) && covers(a, target));
    const state = !usableScopes.has(need.assignments.scope_id) ? "unknown" as const : covered ? "covered" as const
      : target ? scheduled.some(could) ? "unknown" as const : "uncovered" as const
        : scheduled.length || !usableScopes.has(need.times_scope_id) ? "unknown" as const : "uncovered" as const;
    if (state === "unknown") report("lead-unverified", "Worth a look: scheduled lead responses or times couldn't be verified.", need.assignments.scope_id);
    return { team_id: need.team_id, role: need.role, interval: need.interval, state,
      pending_ids: scheduled.filter(a => a.status === "U" && read(a) && (!target || covers(a, target))).map(a => a.assignment_id) };
  });
  // A position's own word on its team's lead, from those: at its time, or at any the team serves when it has none of its own.
  const teamLead = (position: CoveragePosition): PositionAssessment["lead"] => {
    const own = leads!.filter(l => l.team_id === position.team_id), t = position.interval;
    const here = own.filter(l => t && l.interval && l.interval.starts_at === t.starts_at);
    const states = (here.length ? here : own).map(l => l.state);
    return states.includes("uncovered") ? "missing" : states.includes("unknown") || !states.length ? "unverified" : "confirmed";
  };
  const assessLead = (position: CoveragePosition): PositionAssessment["lead"] => {
    if (leads && position.lead.value.mapping === "required") return teamLead(position);
    if (!usable(position.lead, position.position_id) || position.lead.value.mapping === "unknown") {
      report("lead-unverified", "Worth a look: confirm whether a scheduled Sunday lead is required.", position.lead.scope_id, position.position_id);
      return "unverified";
    }
    if (position.lead.value.mapping === "not-required") return "not-required";
    const target = interval(position.interval);
    if (!target || !usable(position.assignments, position.position_id)) {
      report("lead-unverified", "Worth a look: scheduled lead times couldn't be verified.", position.assignments.scope_id, position.position_id);
      return "unverified";
    }
    const mapped = position.assignments.value.filter(a => position.lead.value.assignment_ids.includes(a.assignment_id));
    const unresolved = position.lead.value.assignment_ids.some(id => !mapped.some(a => a.assignment_id === id)) ||
      duplicateAssignmentIds(mapped).size > 0 || mapped.some(unresolvedAssignment);
    if (unresolved) {
      report("lead-unverified", "Worth a look: scheduled lead responses or times couldn't be verified.", position.assignments.scope_id, position.position_id);
      return "unverified";
    }
    return mapped.some(a => a.status === "C" && covers(a, target)) ? "confirmed" : "missing";
  };
  const assessCandidate = (person: CoverageCandidate, position: CoveragePosition): CandidateAssessment => {
    const reasons: string[] = [];
    let excluded = false, unknown = false, possible = false;
    const target = interval(position.interval);
    if (!target) { unknown = true; reasons.push("Required serving interval couldn't be verified."); }
    if (!input.required_scope_ids.length || usableScopes.size !== new Set(input.required_scope_ids).size) {
      unknown = true; reasons.push("Required related scope couldn't be verified.");
    }
    const check = <T>(fact: Observation<T>, accepted: T, rejected: T, label: string) => {
      if (!usable(fact, position.position_id) || (fact.value !== accepted && fact.value !== rejected)) {
        unknown = true; reasons.push(label + " couldn't be verified.");
      } else if (fact.value === rejected) {
        excluded = true; reasons.push(label + " excludes this suggestion.");
      }
    };
    check(person.membership, true, false, "Team membership");
    check(person.eligibility, true, false, "Required role eligibility");
    check(person.availability, "available", "unavailable", "Recorded availability");
    if (!usable(person.blockouts, position.position_id) || person.blockouts.value === null) {
      unknown = true; reasons.push("Blockouts couldn't be verified.");
    } else {
      for (const match of blockoutMatches(person.blockouts.value, target)) {
        if (match === "unverified") {
          unknown = true; reasons.push("Blockout times couldn't be verified.");
        } else if (match === "overlap") {
          excluded = true; reasons.push("Recorded overlapping blockout.");
        }
      }
    }
    if (!usable(person.assignments, position.position_id)) {
      unknown = true; reasons.push("Serving assignments couldn't be verified.");
    } else {
      const duplicates = duplicateAssignmentIds(person.assignments.value);
      if (duplicates.size) { unknown = true; reasons.push("Duplicate serving assignment identities couldn't be verified."); }
      for (const assignment of person.assignments.value) {
        if (duplicates.has(assignment.assignment_id)) continue;
        if (assignment.status === "D" || assignment.status === "cancelled") continue;
        if (unresolvedResponse(assignment)) {
          unknown = true; reasons.push("Serving response or time semantics couldn't be verified.");
          continue;
        }
        for (const time of assignment.intervals) {
          const bounds = interval(time);
          if (!bounds || !target) {
            unknown = true; reasons.push("Serving times couldn't be verified.");
          } else if (overlaps(bounds, target)) {
            if (assignment.status === "C") {
              excluded = true; reasons.push("Confirmed overlapping serving assignment.");
            } else {
              possible = true;
              reasons.push(assignment.notification === "sent"
                ? "Possible conflict: source records an unanswered sent request."
                : assignment.notification === "unsent"
                  ? "Possible conflict: unconfirmed scheduling record; invitation not sent."
                  : "Possible conflict: unconfirmed scheduling record; sending couldn't be verified.");
            }
          }
        }
      }
    }
    if (unknown) report("candidate-unverified", "Worth a look: " + reasons.join(" "), null, position.position_id, person.person_id);
    return {
      person_id: person.person_id, disposition: excluded ? "excluded" : unknown ? "unverified" : possible ? "possible-conflict" : "suggestion",
      reasons: reasons.length ? reasons : ["Recorded team membership, role eligibility and availability; no overlapping serving assignment in checked scope. Willingness is not established."],
    };
  };
  // People already scheduled (C or U) against their own serving times, with the candidates' blockout rule. Declined,
  // cancelled and unresolved rows are left to the checks above; a blockout that couldn't be checked is never clear.
  const assessScheduledBlockouts = (position: CoveragePosition): PositionAssessment["scheduled_blockouts"] => {
    if (!position.scheduled?.length || !usableScopes.has(position.assignments.scope_id)) return [];
    const found: PositionAssessment["scheduled_blockouts"] = [];
    const duplicates = duplicateAssignmentIds(position.assignments.value);
    for (const assignment of position.assignments.value) {
      if ((assignment.status !== "C" && assignment.status !== "U") || duplicates.has(assignment.assignment_id) || unresolvedAssignment(assignment)) continue;
      const person = position.scheduled.find(s => s.assignment_id === assignment.assignment_id);
      if (!person || !usable(person.blockouts, position.position_id)) continue;
      const blockouts = person.blockouts.value;
      const times = assignment.intervals.map(t => ({ time: t, matches: blockouts === null ? ["unverified" as const] : blockoutMatches(blockouts, interval(t)) }));
      const hits = times.filter(t => t.matches.includes("overlap")).map(t => ({ ...t.time }));
      if (hits[0]) found.push({ assignment_id: assignment.assignment_id, person_id: person.person_id, interval: hits[0], ...(hits.length > 1 ? { every: hits } : {}) });
      else if (times.some(t => t.matches.includes("unverified"))) {
        report("blockout-unverified", "Worth a look: a scheduled person's blockouts couldn't be checked against their serving time.",
          person.blockouts.scope_id, position.position_id, person.person_id);
      }
    }
    return found;
  };
  const positions: PositionAssessment[] = input.positions.map(position => {
    if (!interval(position.interval)) report("time-unverified", "Some coverage couldn't be verified: required serving interval is missing or ambiguous.", null, position.position_id);
    const quantity = position.remaining_need.value;
    const validNeed = usable(position.remaining_need, position.position_id) && quantity !== null && Number.isSafeInteger(quantity) && quantity >= 0;
    if (!validNeed) report("need-unverified", "Remaining need couldn't be verified; no zero is inferred.", position.remaining_need.scope_id, position.position_id);
    if (usable(position.assignments, position.position_id) && duplicateAssignmentIds(position.assignments.value).size) {
      report("assignment-unverified", "Duplicate serving assignment identities couldn't be verified.", position.assignments.scope_id, position.position_id);
    }
    if (usable(position.assignments, position.position_id) && position.assignments.value.some(a =>
      a.status === "unknown" || ((a.status === "C" || a.status === "U") && unresolvedAssignment(a)))) {
      report("assignment-unverified", "Serving responses or time semantics couldn't be verified.", position.assignments.scope_id, position.position_id);
    }
    return {
      position_id: position.position_id, team_id: position.team_id,
      remaining_need: validNeed ? quantity : null,
      lead: assessLead(position),
      pending_assignment_ids: usable(position.assignments, position.position_id) ? position.assignments.value.filter(a => a.status === "U").map(a => a.assignment_id) : [],
      scheduled_blockouts: assessScheduledBlockouts(position),
      candidates: position.candidates.map(c => assessCandidate(c, position)),
    };
  });
  return {
    evaluated_at: input.evaluated_at, scopes: input.scopes.map(scope => ({ ...scope })),
    status: issues.length ? "unverified" : positions.some(p => (p.remaining_need ?? 0) > 0 || p.pending_assignment_ids.length || p.scheduled_blockouts.length ||
      p.lead === "missing" || p.candidates.some(c => c.disposition === "possible-conflict")) || leads?.some(l => l.state === "uncovered") ? "findings" : "checked-scope-clear",
    positions, issues, ...(leads ? { leads } : {}),
  };
}

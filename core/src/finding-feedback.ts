// What a leader tells Ozzie from a finding card, kept as visible, deletable Church rules entries: a
// correction ("This isn't right"), "Stop flagging this", "Always do this", and the notice choices
// "Always tell me right away" and "Put this in the briefing". Each entry names the scope it applies to
// ("Stop flagging this" offers the narrowest first), and nothing is learned without an entry the leader
// can see. Pure: no clock, no storage, no model.
//
// Generic over finding kinds: a finding is described as a FeedbackTarget (its kind, stable key, the
// Sunday it belongs to, and what it is about by id), so a new kind of finding gets every control
// without changes here. Entries are name-free: people are kept by Planning Center id and their names
// are resolved on this Mac at render time. A correction's note is typed by a person; it stays on this
// Mac and is never part of anything sent to an AI model (rules.current reads fixed fields only).
import type { SundayChange } from "./sunday-changes.js";
import { asBefore, cardKeys, everyCard, needKey, savedCard, settledKey, type Finding, type SundayBrief } from "./sunday-brief.js";
import type { GroupMeeting, SundayOperations } from "./operations-capture.js";
import type { FollowUpFinding, RoomFinding } from "./operations-findings/types.js";
import { canEscalate } from "./escalation-draft.js";
import { canRemind } from "./reminder-draft.js";

export const FEEDBACK_MAX = 200;
export const NOTE_MAX = 200;

/** What a finding is about, by id, plus the church's own position name. Never a person's name. */
export interface FeedbackScope {
  team_id?: string; position?: string; person_id?: string; room_id?: string; workflow_id?: string; step_id?: string;
}
const SCOPE_KEYS = ["team_id", "position", "person_id", "room_id", "workflow_id", "step_id"] as const;
/** Display words for the parts of a scope that aren't people, as they read when the entry was made. Local only. */
export interface FeedbackLabels { team?: string; room?: string; workflow?: string; step?: string; occurrence?: string }
const LABEL_KEYS = ["team", "room", "workflow", "step", "occurrence"] as const;

/** Something Ozzie can prepare on its own, every time, once a person says so. Nothing is ever sent. */
export type AlwaysAction = "prepare-reminder" | "prepare-leader-note";
export const ALWAYS_ACTIONS: readonly AlwaysAction[] = ["prepare-reminder", "prepare-leader-note"];

/** A finding as feedback sees it. */
export interface FeedbackTarget {
  /** The finding's kind, e.g. "streak", "pending", "room-overlap", or any new one. */
  kind: string;
  /** Stable across checks of the same Sunday. */
  key: string;
  /** The occurrence it belongs to: the Sunday's plan id. */
  occurrence: string;
  /** The source facts that make this occurrence what it is. A correction stops hiding it when they change. */
  facts: string;
  /** "decision" findings may be told right away; "look" ones are Worth a look and never interrupt. */
  tone: "decision" | "look";
  scope: FeedbackScope;
  labels?: FeedbackLabels;
  /**
   * The facts an earlier version kept a correction of it by, which say no service time: one role or team can have two that
   * fit (Codex review 14, #3, #5).
   */
  before?: readonly string[];
  /** What "Always do this" would prepare for this finding, when anything fits. */
  action?: AlwaysAction | null;
}

interface Base { id: string; kind: string; at: string }
/**
 * What the person said isn't right (audit item 28): the finding itself ("The role isn't open"), which hides this
 * occurrence; or a person's details on it, or something else, which keep it showing and only keep what they said.
 * Entries made before the question was asked have none, and meant the finding.
 */
export type CorrectionWhat = "finding" | "person" | "other";
export const CORRECTION_WHATS: readonly CorrectionWhat[] = ["finding", "person", "other"];
/**
 * "This isn't right": with `what` the finding (or none, from before the question), hides this one occurrence while its
 * facts stay the same; otherwise keeps it showing. Either way it keeps what the person said.
 */
export interface CorrectionEntry extends Base {
  type: "correction"; key: string; occurrence: string; facts: string; scope: FeedbackScope; labels: FeedbackLabels; note: string; what?: CorrectionWhat;
}
/** Whether a correction hides its finding: only one about the finding itself. */
export const hidesFinding = (e: Pick<CorrectionEntry, "what">) => (e.what ?? "finding") === "finding";
/** "Stop flagging this": this kind of finding, for this scope, from the next check on. */
export interface StopEntry extends Base { type: "stop"; scope: FeedbackScope; labels: FeedbackLabels }
/** "Always do this": prepare this for every matching finding. */
export interface AlwaysEntry extends Base { type: "always"; action: AlwaysAction; scope: FeedbackScope; labels: FeedbackLabels }
/** "Always tell me right away" / "Put this in the briefing", for one kind of finding. */
export interface UrgencyEntry extends Base { type: "urgency"; level: "right-away" | "briefing" }
export type FeedbackEntry = CorrectionEntry | StopEntry | AlwaysEntry | UrgencyEntry;

/** A check that couldn't be completed is never set aside: a partial check must never read as all clear. */
const NEVER_HIDDEN: ReadonlySet<string> = new Set(["worth-a-look"]);
/**
 * Open roles are settled one Sunday at a time ("Not needed this Sunday"), never silenced for good. Kids safety
 * rules (kids-rules.ts) are never silenced from a card either, for a team or for one person: a later lapse (a
 * check that expires, a room left with one person) must still show. A Check-Ins room set beside a kids rule
 * (church-reads/checkins.ts) is only Worth a look, so a team's can be stopped like any other. The church changes the rule itself on
 * Church rules, where it stays visible; "This isn't right" still sets aside one Sunday's occurrence.
 */
const NEVER_STOPPED: ReadonlySet<string> = new Set(["worth-a-look", "needs-people", "too-few-confirmed", "background-check"]);

/** Whether "Stop flagging this" can ever apply to a kind (rules-file.ts reads a shared file by the same rule). */
export const stoppableKind = (kind: string) => !NEVER_STOPPED.has(kind);

const hasScope = (s: FeedbackScope) => SCOPE_KEYS.some(k => s[k] !== undefined);
const omit = (s: FeedbackScope, key: keyof FeedbackScope): FeedbackScope => Object.fromEntries(Object.entries(s).filter(([k]) => k !== key)) as FeedbackScope;
/** Every part an entry names matches the finding. An entry that names nothing matches nothing. */
export function scopeMatches(entry: FeedbackScope, finding: FeedbackScope): boolean {
  return hasScope(entry) && SCOPE_KEYS.every(k => entry[k] === undefined || entry[k] === finding[k]);
}
const sameScope = (a: FeedbackScope, b: FeedbackScope) => SCOPE_KEYS.every(k => a[k] === b[k]);

export const canCorrect = (t: Pick<FeedbackTarget, "kind">) => !NEVER_HIDDEN.has(t.kind);
/** Kinds the Sunday comparison follows as changes (changeFindingKind), whatever their card's tone. */
const NOTIFYING_KINDS: ReadonlySet<string> = new Set(["needs-people", "pending", "lead-missing"]);
/** Telling right away is only for solid findings that need a decision; Worth a look never interrupts. */
export const canPromote = (t: Pick<FeedbackTarget, "kind" | "tone">) => t.tone === "decision" && !NEVER_HIDDEN.has(t.kind);
/**
 * Keeping a kind for the briefing is offered where it changes something: kinds that can bring a notice, and
 * the kinds the Sunday comparison follows, which the morning briefing then lists under "Kept for your briefing".
 */
export const canDemote = (t: Pick<FeedbackTarget, "kind" | "tone">) => !NEVER_HIDDEN.has(t.kind) && (t.tone === "decision" || NOTIFYING_KINDS.has(t.kind));
/**
 * The scopes "Stop flagging this" offers, narrowest first: exactly what the finding is about, then one
 * step broader (anyone in that role rather than this person; the whole follow-up rather than this step).
 */
export function stopScopes(t: Pick<FeedbackTarget, "kind" | "scope">): FeedbackScope[] {
  if (NEVER_STOPPED.has(t.kind) || !hasScope(t.scope)) return [];
  const out = [t.scope];
  if (t.scope.person_id && (t.scope.position || t.scope.team_id)) out.push(omit(t.scope, "person_id"));
  else if (t.scope.step_id && t.scope.workflow_id) out.push(omit(t.scope, "step_id"));
  return out;
}
/** "Always do this" applies to the role or team, never to one person. */
export const alwaysScope = (t: Pick<FeedbackTarget, "scope">): FeedbackScope => omit(t.scope, "person_id");

export function urgencyFor(entries: readonly FeedbackEntry[], kind: string): UrgencyEntry["level"] | null {
  if (NEVER_HIDDEN.has(kind)) return null;
  return entries.find((e): e is UrgencyEntry => e.type === "urgency" && e.kind === kind)?.level ?? null;
}
export function stopFor(entries: readonly FeedbackEntry[], t: Pick<FeedbackTarget, "kind" | "scope">): StopEntry | null {
  if (NEVER_STOPPED.has(t.kind)) return null;
  return entries.find((e): e is StopEntry => e.type === "stop" && e.kind === t.kind && scopeMatches(e.scope, t.scope)) ?? null;
}
/** Whether what a correction says is so of this finding (a team's lead was said beside one of its roles: only that one's). */
type Corrected = Pick<FeedbackTarget, "kind" | "key" | "occurrence" | "facts" | "before" | "labels">;
const fits = (e: CorrectionEntry, x: Corrected) => e.kind === x.kind && e.occurrence === x.occurrence && (e.facts === x.facts
  || !!x.before?.includes(e.facts) && (e.labels.team === undefined || x.labels?.team === undefined || e.labels.team === x.labels.team));
/** `among`: every finding the check shows, which one kept by an earlier version is told apart by (sunday-brief.ts savedCard). */
export function correctionFor<T extends Corrected>(entries: readonly FeedbackEntry[], t: T, among: readonly T[] = [t]): CorrectionEntry | null {
  if (NEVER_HIDDEN.has(t.kind)) return null;
  return entries.find((e): e is CorrectionEntry => e.type === "correction" && hidesFinding(e) && savedCard(among, e.key, x => fits(e, x)) === t) ?? null;
}
export function alwaysFor(entries: readonly FeedbackEntry[], t: Pick<FeedbackTarget, "kind" | "scope" | "action">): AlwaysEntry | null {
  if (!t.action) return null;
  return entries.find((e): e is AlwaysEntry => e.type === "always" && e.kind === t.kind && e.action === t.action && scopeMatches(e.scope, t.scope)) ?? null;
}

/** What a person's entries set aside, and which entry did. */
export interface Hidden<T> { item: T; entry: StopEntry | CorrectionEntry }
/** Lay the entries over one check's findings. A stop entry wins over a correction; a check that couldn't be completed always shows. */
export function applyFeedback<T>(items: readonly T[], targetOf: (item: T) => FeedbackTarget, entries: readonly FeedbackEntry[]): { shown: T[]; hidden: Hidden<T>[] } {
  const shown: T[] = [], hidden: Hidden<T>[] = [], targets = entries.length ? items.map(targetOf) : [];
  for (const [i, item] of items.entries()) {
    const t = targets[i], entry = t ? stopFor(entries, t) ?? correctionFor(entries, t, targets) : null;
    if (entry) hidden.push({ item, entry }); else shown.push(item);
  }
  return { shown, hidden };
}

// ---- Findings as feedback sees them --------------------------------------------------------------------

const sorted = (ids: readonly string[] | undefined) => [...new Set(ids ?? [])].sort();
/**
 * A room or follow-up finding's id without its workspace, organization and access epoch (which change
 * from check to check), so the same overlap or follow-up is recognized again.
 */
export function stableFindingKey(findingId: string): string {
  try {
    const parts = JSON.parse(findingId) as unknown;
    return Array.isArray(parts) && parts.length > 3 ? JSON.stringify(parts.slice(3)) : findingId;
  } catch { return findingId; }
}
const factsOf = (f: Finding, ...more: unknown[]): string => JSON.stringify([f.remaining ?? null, f.notification ?? null, f.sundays ?? null, f.person_id ?? null, sorted(f.confirmed), sorted(f.pending_leads),
  ...(f.kind === "too-few-confirmed" || f.kind === "background-check" ? [f.needed ?? null, sorted(f.asked), sorted(f.not_sent), f.check ?? null, f.tone] : []),
  // Who hasn't answered where the system doesn't say whether the request was sent (Breeze): only when there is someone.
  ...(f.waiting?.length ? [sorted(f.waiting)] : []),
  // Whose answer couldn't be read (a kids count, any system): only when there is someone.
  ...(f.unreadable?.length ? [["unreadable", sorted(f.unreadable)]] : []),
  // A blockout adds each role it overlaps and how Planning Center counts the person there.
  ...(f.kind === "blockout" ? [(f.serving ?? []).map(s => [s.team_id, s.name, s.status, s.interval?.starts_at ?? null, s.interval?.ends_at ?? null])] : []), ...more]);
/** A Sunday finding. A missing or unconfirmed lead is about the whole team; everything else about its role, and its person when it has one. */
export function briefTarget(f: Finding, occurrence: string, occurrenceLabel?: string | null): FeedbackTarget {
  const team = f.kind === "lead-missing" || f.kind === "lead-unverified";
  const scope: FeedbackScope = {
    ...(f.position ? team ? { team_id: f.position.team_id } : { team_id: f.position.team_id, position: f.position.name } : {}),
    ...(f.person_id ? { person_id: f.person_id } : {}),
  };
  const timed = team || f.kind === "needs-people";
  const action: AlwaysAction | null = canRemind(f) ? "prepare-reminder" : canEscalate(f) ? "prepare-leader-note" : null;
  return {
    kind: f.kind, key: f.key, occurrence, tone: f.tone, scope, action,
    // Kids findings add what they state (the rule's number, who is pending, the background-check fact), so a
    // correction stops hiding one as soon as that changes. Other kinds keep their facts exactly as before.
    // An open role and a team's lead add the time they are at: what was said of one service time is never said of another.
    facts: timed ? factsOf(f, ["at", f.position?.interval?.starts_at ?? null]) : factsOf(f),
    ...(timed ? { before: [factsOf(f), factsOf(asBefore(f))] } : {}),
    labels: { ...(team && f.position ? { team: f.position.name } : {}), ...(occurrenceLabel ? { occurrence: occurrenceLabel } : {}) },
  };
}
const label = (labels: Readonly<Record<string, string>>, id: string) => Object.hasOwn(labels, id) && labels[id] ? labels[id] : undefined;
/** A room overlap: about the room. Its facts are the two bookings and when they overlap. */
export function roomTarget(f: RoomFinding, occurrence: string, labels: Readonly<Record<string, string>> = {}): FeedbackTarget {
  const room = label(labels, f.resource_id);
  return {
    kind: f.kind, key: stableFindingKey(f.finding_id), occurrence, tone: f.certainty === "confirmed" ? "decision" : "look", scope: { room_id: f.resource_id },
    facts: JSON.stringify([sorted(f.bookings.map(b => b.booking_id)), f.overlap.starts_at, f.overlap.ends_at, f.certainty]), labels: room ? { room } : {},
  };
}
/** A follow-up without an owner: about its step in its workflow. */
export function followUpTarget(f: FollowUpFinding, occurrence: string, labels: Readonly<Record<string, string>> = {}): FeedbackTarget {
  const workflow = label(labels, f.workflow_id), step = label(labels, f.step_id);
  return {
    kind: f.kind, key: stableFindingKey(f.finding_id), occurrence, tone: "decision", scope: { workflow_id: f.workflow_id, step_id: f.step_id },
    facts: JSON.stringify([f.card_id, f.due_at]), labels: { ...(workflow ? { workflow } : {}), ...(step ? { step } : {}) },
  };
}
/** Someone whose group meets while they serve: about that person. Worth a look. */
export function groupTarget(m: GroupMeeting, occurrence: string): FeedbackTarget {
  return {
    kind: "group-meeting", key: `group:${m.person_id}`, occurrence, tone: "look", scope: { person_id: m.person_id },
    facts: JSON.stringify([m.meetings.map(x => [x.starts_at, x.ends_at]), m.serving.map(s => [s.position, s.status, s.interval.starts_at])]),
  };
}

// ---- Notices: how a check's changes are routed --------------------------------------------------------

/** The finding kind a Sunday change is about, or null for changes that aren't about one (better, neutral). */
export function changeFindingKind(kind: SundayChange["kind"]): string | null {
  switch (kind) {
    case "confirmed-declined": case "confirmed-removed": case "need-opened": case "need-increased":
    case "suggestion-conflict": case "suggestion-left-out": return "needs-people";
    case "pending-declined": return "pending";
    case "lead-missing": return "lead-missing";
    case "coverage-unverified": return "worth-a-look";
    default: return null;
  }
}
/**
 * The tone of the card a change is about, as the Sunday page shows it (sunday-brief.ts): an open role is a
 * decision; a declined request, a missing lead and a check that couldn't be completed are Worth a look.
 */
const CHANGE_TONE: Readonly<Record<string, "decision" | "look">> = { "needs-people": "decision", pending: "look", "lead-missing": "look", "worth-a-look": "look" };
/** A new finding told right away carries its card's own tone. */
export const changeTone = (c: Pick<SundayChange, "kind" | "finding">): "decision" | "look" => c.finding?.tone ?? CHANGE_TONE[changeFindingKind(c.kind) ?? ""] ?? "look";
const changeScope = (c: SundayChange): FeedbackScope => ({
  ...(c.team_id ? { team_id: c.team_id } : {}), ...(c.position && c.kind !== "lead-missing" ? { position: c.position } : {}), ...(c.person_id ? { person_id: c.person_id } : {}),
});
export interface RoutedChanges {
  /** Worse changes that may still bring a notice. */
  notify: SundayChange[];
  /** One of them is urgent: a solid fact inside the church's window, or a kind the person asked to hear about right away. */
  urgent: boolean;
  /** Worse changes kept for the briefing instead of a notice. */
  briefing: SundayChange[];
  /** Worse changes about something the person asked Ozzie to stop flagging. */
  stopped: SundayChange[];
  /** Worse changes that are Worth a look: they show in Ozzie and never bring a notice. */
  look: SundayChange[];
}
/**
 * The person's entries applied to one check's changes (owner decision, October 26: the three-part urgency
 * test). Worth a look never interrupts, however close to Sunday: it shows in Ozzie without a notice. "Put
 * this in the briefing" keeps a kind out of notices; "Always tell me right away" marks it urgent (quiet
 * hours still hold it unless the person let urgent notices through) and is the one way a Worth a look kind
 * brings a notice, never an urgent one. A change that couldn't be verified is never kept for the briefing
 * or stopped: it always shows.
 */
export function routeChanges(changes: readonly SundayChange[], entries: readonly FeedbackEntry[]): RoutedChanges {
  const out: RoutedChanges = { notify: [], urgent: false, briefing: [], stopped: [], look: [] };
  for (const c of changes) {
    if (c.effect !== "worse") continue;
    const kind = c.finding?.kind ?? changeFindingKind(c.kind);
    if (kind && stopFor(entries, { kind, scope: changeScope(c) })) { out.stopped.push(c); continue; }
    const level = kind ? urgencyFor(entries, kind) : null;
    if (level === "briefing") { out.briefing.push(c); continue; }
    const look = changeTone(c) === "look";
    if (look && level !== "right-away") { out.look.push(c); continue; }
    out.notify.push(c);
    if (!look && (c.urgency === "urgent" || level === "right-away")) out.urgent = true;
  }
  return out;
}
/** One finding a check shows, as notices see it: its stable key, kind and tone. Ids only. */
export interface FoundKey { key: string; kind: string; tone: "decision" | "look" }
/**
 * Every finding one check shows (the Sunday brief, then rooms, follow-ups and group meetings), with the tone
 * its card shows. What the person's Church rules set aside is already left out. Nothing from an out-of-date
 * operations check, which shows nothing either.
 */
export function foundOf(brief: Pick<SundayBrief, "findings">, ops: Pick<SundayOperations, "result" | "group_meetings" | "stale"> | null): FoundKey[] {
  const fresh = ops && !ops.stale ? ops : null;
  return [
    ...brief.findings.map((f): FoundKey => ({ key: f.key, kind: f.kind, tone: f.tone })),
    ...(fresh?.result?.findings ?? []).map((f): FoundKey => ({ key: stableFindingKey(f.finding_id), kind: f.kind, tone: f.kind === "room-overlap" && f.certainty !== "confirmed" ? "look" : "decision" })),
    ...(fresh?.group_meetings ?? []).map((m): FoundKey => ({ key: `group:${m.person_id}`, kind: "group-meeting", tone: "look" })),
  ];
}
/** Kinds whose changes the Sunday comparison follows itself (sunday-changes.ts). */
const COMPARED_KINDS: ReadonlySet<string> = new Set(["needs-people", "pending", "lead-missing", "worth-a-look"]);
/**
 * "Always tell me right away" for kinds the Sunday comparison doesn't follow (kids teams, background checks,
 * rooms, follow-ups, group meetings): each finding of a kind the person asked about that is new since the
 * last check of the same Sunday (`before`: that check's finding keys), as a change routeChanges can send.
 * Nothing on a first check, which is only a baseline. Ids and kinds only.
 */
export function rightAwayChanges(found: readonly FoundKey[], before: readonly string[] | null, entries: readonly FeedbackEntry[]): SundayChange[] {
  if (!before) return [];
  const seen = new Set(before);
  return found.filter(f => !seen.has(f.key) && !COMPARED_KINDS.has(f.kind) && urgencyFor(entries, f.kind) === "right-away")
    .map(f => ({ id: `finding-new:${f.key}`, kind: "finding-new", effect: "worse", urgency: "attention", finding: { kind: f.kind, key: f.key, tone: f.tone } }));
}
/** What the morning briefing lists under "Kept for your briefing": each kind the person keeps for it, and how many this check shows. */
export function keptForBriefing(found: readonly FoundKey[], entries: readonly FeedbackEntry[]): { kind: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const f of found) if (urgencyFor(entries, f.kind) === "briefing") counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
  return [...counts].map(([kind, count]) => ({ kind, count }));
}
/**
 * New findings by kind, routed the same way: which still bring a notice, whether any was asked for right
 * away, which are kept for the briefing, and which are Worth a look (shown, never a notice).
 */
export function routeFindings(found: readonly FoundKey[], entries: readonly FeedbackEntry[]): { notify: string[]; urgent: boolean; briefing: string[]; look: string[] } {
  const out = { notify: [] as string[], urgent: false, briefing: [] as string[], look: [] as string[] };
  for (const f of found) {
    const level = urgencyFor(entries, f.kind);
    if (level === "briefing") { out.briefing.push(f.key); continue; }
    if (f.tone === "look" && level !== "right-away") { out.look.push(f.key); continue; }
    out.notify.push(f.key);
    if (level === "right-away" && f.tone === "decision") out.urgent = true;
  }
  return out;
}

// ---- Making and keeping entries ------------------------------------------------------------------------

const clean = (s: string) => s.normalize("NFC").replace(/\s+/gu, " ").trim();
const keepLabels = (labels: FeedbackLabels | undefined): FeedbackLabels =>
  Object.fromEntries(LABEL_KEYS.flatMap(k => typeof labels?.[k] === "string" && labels[k]!.trim() ? [[k, labels[k]!.trim().slice(0, 300)]] : [])) as FeedbackLabels;
const idFor = (parts: unknown[]) => JSON.stringify(parts).slice(0, 600);

/** `what`: what isn't right; only "finding" (the default, as before the question was asked) hides it. */
export function correctionEntry(t: FeedbackTarget, note: string, at: string, what: CorrectionWhat = "finding"): CorrectionEntry {
  if (!canCorrect(t)) throw new Error("This can't be set aside: part of the check couldn't be read.");
  if (!CORRECTION_WHATS.includes(what)) throw new Error("That can't be saved.");
  const text = clean(note);
  if (text.length > NOTE_MAX) throw new Error(`Keep it shorter (${NOTE_MAX} characters at most).`);
  return { type: "correction", id: idFor(["correction", t.kind, t.key, t.occurrence, at]), kind: t.kind, key: t.key, occurrence: t.occurrence, facts: t.facts,
    scope: { ...t.scope }, labels: keepLabels(t.labels), note: text, at, ...(what === "finding" ? {} : { what }) };
}
export function stopEntry(t: FeedbackTarget, scope: FeedbackScope, at: string): StopEntry {
  if (!stopScopes(t).some(s => sameScope(s, scope))) throw new Error("That can't be stopped this way.");
  return { type: "stop", id: idFor(["stop", t.kind, scope, at]), kind: t.kind, scope: { ...scope }, labels: keepLabels(t.labels), at };
}
export function alwaysEntry(t: FeedbackTarget, at: string): AlwaysEntry {
  const scope = alwaysScope(t);
  if (!t.action || !hasScope(scope)) throw new Error("There's nothing Ozzie can prepare for this every time.");
  return { type: "always", id: idFor(["always", t.kind, t.action, scope, at]), kind: t.kind, action: t.action, scope, labels: keepLabels(t.labels), at };
}
export function urgencyEntry(t: Pick<FeedbackTarget, "kind" | "tone">, level: UrgencyEntry["level"], at: string): UrgencyEntry {
  if (level === "right-away" ? !canPromote(t) : !canDemote(t)) throw new Error(level === "right-away" ? "Worth a look never interrupts." : "This can't wait for the briefing.");
  return { type: "urgency", id: idFor(["urgency", t.kind, at]), kind: t.kind, level, at };
}

/**
 * Adds an entry, replacing one that says the same thing (one urgency per kind). On one finding, a correction replaces
 * only an earlier one about the same `what`: a note about a person's details never undoes "the finding isn't right", or
 * the other way round (review P, L9). Oldest go first past the limit. `of`: the finding a correction is about, so one an
 * earlier version kept of it goes too (Codex review 16, #9).
 */
export function withEntry(entries: readonly FeedbackEntry[], entry: FeedbackEntry, of?: FeedbackTarget): FeedbackEntry[] {
  const same = (e: FeedbackEntry) => e.type === entry.type && e.kind === entry.kind && (
    entry.type === "urgency" ||
    (entry.type === "stop" && sameScope((e as StopEntry).scope, entry.scope)) ||
    (entry.type === "always" && (e as AlwaysEntry).action === entry.action && sameScope((e as AlwaysEntry).scope, entry.scope)) ||
    (entry.type === "correction" && ((e as CorrectionEntry).key === entry.key && (e as CorrectionEntry).occurrence === entry.occurrence
      || !!of && cardKeys(of.key).includes((e as CorrectionEntry).key) && fits(e as CorrectionEntry, of))
      && ((e as CorrectionEntry).what ?? "finding") === (entry.what ?? "finding")));
  return [...entries.filter(e => !same(e)), entry].slice(-FEEDBACK_MAX);
}
/**
 * The entries as kept after this check, each correction an earlier version kept of its plan now said of its one card: by
 * its own key (sunday-brief.ts settledKey) and with its time. The same list when none changed.
 */
export function settleCorrections(brief: SundayBrief, entries: FeedbackEntry[]): FeedbackEntry[] {
  const next = entries.map((e): FeedbackEntry => {
    if (e.type !== "correction" || e.occurrence !== brief.plan.id || e.facts.includes('["at",')) return e;
    const of = (f: Finding) => briefTarget(f, brief.plan.id), roles = brief.positions.map(p => ({ key: p.key ?? needKey(p.team_id, p.name), at: p.at }));
    // (With no card of its own there now, the role or the lead it was said of, beside the same role; Codex review 17, #4.)
    const gone = [...roles.map(r => r.key), ...(brief.leads ?? []).filter(l => e.labels.team === undefined || e.labels.team === l.beside).flatMap(l => [l.key, l.key.replace('"lead"', '"lead-unverified"')])];
    const key = settledKey(brief, e.key, f => fits(e, of(f)), gone, true);
    if (key === null) return e;
    // (Planning Center's role has one key at every time: only its time says that another opening of the name isn't this one.)
    const card = everyCard(brief).map(of).find(t => t.key === key && fits(e, t));
    const at = roles.find(r => r.key === key)?.at;
    return card ? { ...e, key: card.key, facts: card.facts } : key !== e.key ? { ...e, key } : at === undefined ? e : { ...e, facts: `${e.facts.slice(0, -1)},${JSON.stringify(["at", at])}]` };
  });
  return next.some((e, i) => e !== entries[i]) ? next : entries;
}
export const withoutEntry = (entries: readonly FeedbackEntry[], id: string) => entries.filter(e => e.id !== id);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown, max: number, min = 1): v is string => typeof v === "string" && v.length >= min && v.length <= max;
function isScope(v: unknown): v is FeedbackScope {
  return isRecord(v) && Object.keys(v).every(k => (SCOPE_KEYS as readonly string[]).includes(k)) && Object.values(v).every(x => isText(x, 300));
}
const isLabels = (v: unknown): v is FeedbackLabels => isRecord(v) && Object.keys(v).every(k => (LABEL_KEYS as readonly string[]).includes(k)) && Object.values(v).every(x => isText(x, 300));
function isEntry(v: unknown): v is FeedbackEntry {
  if (!isRecord(v) || !isText(v.id, 600) || !isText(v.kind, 64) || !isText(v.at, 40)) return false;
  switch (v.type) {
    case "correction": return isText(v.key, 600) && isText(v.occurrence, 64) && isText(v.facts, 4000, 0) && isScope(v.scope) && isLabels(v.labels) && isText(v.note, NOTE_MAX, 0)
      && (v.what === undefined || (CORRECTION_WHATS as readonly unknown[]).includes(v.what));
    case "stop": return isScope(v.scope) && hasScope(v.scope) && isLabels(v.labels) && !NEVER_STOPPED.has(v.kind);
    case "always": return isScope(v.scope) && hasScope(v.scope) && isLabels(v.labels) && (ALWAYS_ACTIONS as readonly unknown[]).includes(v.action);
    case "urgency": return (v.level === "right-away" || v.level === "briefing") && !NEVER_HIDDEN.has(v.kind);
    default: return false;
  }
}
/** The entries kept with the Church rules, checked: anything of another shape is dropped. */
export function feedbackOf(rules: { feedback?: unknown }): FeedbackEntry[] {
  return Array.isArray(rules.feedback) ? (rules.feedback as unknown[]).filter(isEntry).slice(-FEEDBACK_MAX) : [];
}

// ---- Plain words -----------------------------------------------------------------------------------------

/** Each kind in a few plain words, as the rules list says it. New kinds read as "findings like this" until named here. */
export const KIND_WORDS: Readonly<Record<string, string>> = Object.freeze({
  "needs-people": "open roles",
  pending: "requests not yet accepted",
  streak: "serving streaks",
  "lead-missing": "a missing lead",
  "lead-unverified": "an unconfirmed lead",
  "room-overlap": "overlapping room bookings",
  "unowned-overdue": "follow-ups without an owner",
  "group-meeting": "group meeting clashes",
  attention: "email and calendar that disagree",
  "too-few-confirmed": "kids teams with fewer confirmed people than your rule asks",
  "background-check": "missing or expiring background checks",
  blockout: "blockouts during serving times",
  "checkins-below-rule": "Check-Ins rooms with fewer volunteers checked in than your kids rule's number",
  "form-submissions": "new form submissions",
  "registration-signup": "signup counts",
});
export const kindWords = (kind: string) => Object.hasOwn(KIND_WORDS, kind) ? KIND_WORDS[kind]! : "findings like this";
type NameOf = (personId: string) => string | undefined;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "for Jordan Lee as Greeter", "for the Greeter team", "in Fellowship Hall". Names come only from `nameOf`, on this Mac. */
export function scopeWords(scope: FeedbackScope, labels: FeedbackLabels, nameOf: NameOf): string {
  const person = scope.person_id ? nameOf(scope.person_id)?.trim() || "someone on the team" : null;
  if (person && scope.position) return `for ${person} as ${scope.position}`;
  if (person) return `for ${person}`;
  if (scope.position) return `for ${scope.position}`;
  if (scope.team_id) return labels.team ? `for the ${labels.team} team` : "for that team";
  if (scope.room_id) return `in ${labels.room ?? "that room"}`;
  if (scope.step_id) return `for “${labels.step ?? "that step"}”${labels.workflow ? ` in ${labels.workflow}` : ""}`;
  if (scope.workflow_id) return `in ${labels.workflow ?? "that follow-up"}`;
  return "";
}
/** "Don't flag serving streaks for Jordan Lee." */
export function stopText(e: Pick<StopEntry, "kind" | "scope" | "labels">, nameOf: NameOf): string {
  return `Don't flag ${kindWords(e.kind)} ${scopeWords(e.scope, e.labels, nameOf)}.`.replace(/\s+\./u, ".");
}
/** "Always prepare a reminder note when a Greeter request has no answer yet." */
export function alwaysText(e: Pick<AlwaysEntry, "kind" | "action" | "scope" | "labels">, nameOf: NameOf): string {
  if (e.action === "prepare-reminder") return `Always prepare a reminder note when a request ${scopeWords(e.scope, e.labels, nameOf)} has no answer yet.`.replace(/\s+has/u, " has");
  return `Always prepare a note to the team's leader about ${kindWords(e.kind)} ${scopeWords(e.scope, e.labels, nameOf)}.`.replace(/\s+\./u, ".");
}
/** "Always tell me right away about open roles." / "Put serving streaks in the briefing." */
export function urgencyText(e: Pick<UrgencyEntry, "kind" | "level">): string {
  return e.level === "right-away" ? `Always tell me right away about ${kindWords(e.kind)}.` : `Put ${kindWords(e.kind)} in the briefing.`;
}
/** "Serving streaks for Jordan Lee", the subject of a correction. */
export function correctionSubject(e: Pick<CorrectionEntry, "kind" | "scope" | "labels">, nameOf: NameOf): string {
  return capital(`${kindWords(e.kind)} ${scopeWords(e.scope, e.labels, nameOf)}`.trim());
}
/** What the person said in a correction, as the rules list says it. */
const CORRECTION_SAID: Readonly<Record<CorrectionWhat, string>> = { finding: "this wasn't right", person: "a person's details were wrong", other: "something else wasn't right" };
/** What one entry says, in a sentence. */
export function entryText(e: FeedbackEntry, nameOf: NameOf): string {
  switch (e.type) {
    case "stop": return stopText(e, nameOf);
    case "always": return alwaysText(e, nameOf);
    case "urgency": return urgencyText(e);
    case "correction": return `${correctionSubject(e, nameOf)}: you said ${CORRECTION_SAID[e.what ?? "finding"]}${e.labels.occurrence ? ` for ${e.labels.occurrence}` : ""}.`;
  }
}

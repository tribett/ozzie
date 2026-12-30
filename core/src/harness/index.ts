// The harness, wired (harness plan H2): tools over the last check, the broker-backed host, the
// skills, the instructions, verification and a replaceable loop (TsLoop or PiLoop). What the app
// uses to run Ask and the procedures as agent tasks.
//
// A person's question goes through the Ask placeholder boundary first (prepareAsk: this plan's
// positions become [Role N] labels before any name is looked for, then roster names become person
// labels while room, follow-up and imported event names are kept whole; contact details, written-out
// email addresses, religious requests, requests to contact people or change records, and ranking are
// refused), and then those place names become their labels too. With more than one service watched, a watched
// service's name becomes that service's [Service N] label with the positions (owner request 2026-11-21), and the task's
// service labels keep its lookups to those services (host.ts). Only that placeholder form
// becomes the task. Names follow the "capitalized only" rule (names.ts). Every task is checked again
// before the loop sees it: an ask whose question still holds a roster name, a position, room,
// follow-up, event or watched service's name as typed, or a contact detail fails as "egress" before any model step.
// Ask tasks are only made by ask(); run() still checks any task it is handed.
import { buildAskContext, clean, hasContactDetailStrict, MAX_SENT_QUESTION_CHARS, personOf, placeKey, prepareAsk, REFUSALS, servicesRefusal, TEAM_MEMBER, type AskedQuestion, type AskWaiting } from "../ask.js";
import { onChurchClock } from "../service-day.js";
import { heldMatches, serviceKey, serviceNamed, thingMatches, thingNamed, wordRuns, type Thing } from "../service-names.js";
import { roleNamesIn } from "../sunday-capture.js";
import type { AgentRuntime, AgentStepReply, AgentStepRequest, AgentTask, FailureCode, ModelStep, RunOptions, RuntimeDeps, Skill, TaskOutcome } from "./contract.js";
import { COMMON_WORDS } from "./fixed.js";
import { HarnessHost, serviceScope } from "./host.js";
import { instructionsFor } from "./instructions.js";
import { DEFAULT_NAME_MODE, nameOptions, namedIn, type NameMode } from "./names.js";
import { BRACKETED, HarnessSession, keptNames, restoreLabels } from "./session.js";
import { ASK_SKILL } from "./skills.js";
import { HarnessTools, LocalNames, type HarnessData, type LocalPlace } from "./tools.js";
import { verifier } from "./verify.js";

export type { HarnessData, Scope } from "./tools.js";
export { serviceScope } from "./host.js";
export type { NameMode } from "./names.js";
export { ASK_SKILL } from "./skills.js";
/** What happened: runtime events in the native ledger's grammar (review A6). */
export { ledgerDetail, ledgerDetailOk } from "./ledger-events.js";
/** The answer, written on this Mac from the facts the model chose (structured answers). */
export { composeAnswer, type ComposedAnswer } from "./compose.js";

export type AgentQuestion = ({ ok: true; question: string; asked: AskedQuestion } | { ok: false; refusal: string; /** `uncountedNamed` */ loosely?: true }) & AskWaiting;

/** What of a check the names below are read from. */
type Named = Pick<HarnessData, "capture" | "brief" | "operations" | "alsoOperations" | "rules" | "masked"> & Partial<Pick<HarnessData, "attention">>;
/** Every position name of this plan: its scheduled positions, the findings, the lead rules and the people serving this Sunday. Local only. */
function planPositions(data: Named): string[] {
  const out = new Set<string>();
  const add = (v: unknown) => { if (typeof v === "string" && v.trim()) out.add(v.trim()); };
  for (const p of data.brief?.positions ?? []) add(p.name);
  for (const f of data.brief?.findings ?? []) add(f.position?.name);
  for (const l of data.rules.sundayLeads) add(l.lead_position);
  for (const m of data.operations?.group_meetings ?? []) for (const s of m.serving) add(s.position);
  for (const o of data.alsoOperations ?? []) for (const m of o.operations?.group_meetings ?? []) for (const s of m.serving) add(s.position);
  return [...out];
}
/** Every role name only kept in: another check's held here (`masked`), and any other this one's reads hold (roleNamesIn). Local only. */
function keptRoles(data: Named): string[] {
  const own = new Set(planPositions(data));
  return [...new Set([...(data.masked?.roles ?? []), ...(data.capture ? roleNamesIn(data.capture) : [])].map(name => name.trim()))].filter(name => name && !own.has(name));
}
/**
 * Room, workflow and step display names by key (capture.labels `room:<id>`, operations.labels `room<id>`): the first
 * service's check, then each other service's own rooms (HarnessData `alsoOperations`), then any other check's (`masked`).
 * Local only.
 */
const placeLabels = (data: Pick<HarnessData, "capture" | "operations" | "alsoOperations" | "masked">): Record<string, string> =>
  Object.assign({}, ...(data.masked?.places ?? []).map(p => ({ [`${p.kind}:${p.id}`]: p.name })), ...(data.alsoOperations ?? []).map(o => o.operations?.labels ?? {}),
    checkInsRooms(data.capture?.labels ?? {}), data.capture?.labels ?? {}, data.operations?.labels ?? {}) as Record<string, string>;
/** A room read from Check-Ins (`checkins_location:<id>`) is a room as one from Calendar is, by an id no Calendar room has. */
const checkInsRooms = (labels: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(labels).flatMap(([key, name]) =>
  key.startsWith("checkins_location:") ? [[`room:checkins-${key.slice("checkins_location:".length)}`, name]] : []));
type Place = LocalPlace;
const ofCheckIns = (p: Place) => p.kind === "room" && p.id.startsWith("checkins-");
/** Room, follow-up workflow and step names this check read, and the imported event titles. Local only. */
function placeNames(data: Named): Place[] {
  const out = new Map<string, Place>();
  const labels = placeLabels(data);
  for (const [key, name] of Object.entries(labels)) {
    const m = /^(room|workflow|step):?(.+)$/u.exec(key);
    if (m && typeof name === "string" && name.trim()) out.set(`${m[1]}\u0000${m[2]}`, { kind: m[1] as Place["kind"], id: m[2]!, name: name.trim() });
  }
  for (const s of data.attention?.sources ?? []) if ("title" in s && s.title.trim()) out.set(`event\u0000${s.id}`, { kind: "event", id: s.id, name: s.title.trim() });
  // Another check's own name for the same room or step (renamed between the two) is masked too, by the same label.
  const own = new Set([...out.values()].map(p => placeKey(p.name)));
  return [...out.values(), ...(data.masked?.places ?? []).filter(p => !own.has(placeKey(p.name)))];
}
/**
 * What else a check names in the church's own words: forms, signups, Check-Ins events, and another system's groups and
 * events. None is in a fact, so one is only kept in (ask.ts PrepareOptions `kept`), by an [Event N] label of its own; one
 * called as a team of the same check is goes as the team's name does. Local only.
 */
function thingNames(data: Pick<HarnessData, "capture" | "masked">): Thing[] {
  const labels = Object.entries(data.capture?.labels ?? {});
  const teams = new Set(labels.flatMap(([key, name]) => key.startsWith("team:") ? [serviceKey(name)] : []));
  const typed = new Set((data.masked?.asTyped ?? []).map(serviceKey));
  const own = labels.flatMap(([key, name]) => /^(?:form|signup|checkins_event|group|event):/u.test(key) && !teams.has(serviceKey(name))
    ? thingNamed(`named:${name.trim()}`, name, COMMON_WORDS) ?? [] : []);
  return [...new Map([...own, ...(data.masked?.things ?? [])].map(t => [t.id, t])).values()].filter(t => !typed.has(serviceKey(t.name)));
}
/**
 * People by id from several lists, the first list's own; one whose name differs between two (renamed) is kept under each,
 * the others by the id and a number ("12-2"). A list joined already is read by whose names those are, so joining it again
 * never keeps one name of a person twice.
 */
function joinPeople(lists: readonly Readonly<Record<string, string>>[]): Record<string, string> {
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const names of lists) for (const [id, name] of Object.entries(names)) {
    const of = personOf(id, names);
    let key = of;
    for (let n = 2; key in out && out[key] !== name; n++) key = `${of}-${n}`;
    out[key] = name;
  }
  return out;
}
/** Every person's name held here: this check's own, then every other check's (`masked`). Local only. */
const peopleNames = (data: Pick<HarnessData, "capture" | "masked">): Readonly<Record<string, string>> =>
  data.masked ? joinPeople([data.capture?.names ?? {}, data.masked.people]) : data.capture?.names ?? {};
/**
 * The names of every check given, and of the services watched, for HarnessData `masked`: read exactly as the check on
 * screen's own are. Local only.
 */
export const localNames = (checks: readonly Named[], services: readonly string[] = [], asTyped: readonly string[] = []): LocalNames =>
  new LocalNames([...new Set(checks.flatMap(c => [...planPositions(c), ...keptRoles(c)]))], checks.flatMap(placeNames), joinPeople(checks.map(c => c.capture?.names ?? {})), services,
    checks.flatMap(thingNames), asTyped);
/**
 * These names with those of checks no longer held (`gone`: each one's `localNames`, all that is kept of it), so a name is
 * kept in for as long as before its check was let go. The services' names are the first's. Local only.
 */
export function withNames(names: LocalNames, gone: readonly LocalNames[]): LocalNames {
  if (!gone.length) return names;
  const all = [names, ...gone], typed = new Set(names.asTyped.map(serviceKey));
  const places = new Map(all.flatMap(n => n.places).map(p => [`${p.kind}\u0000${p.id}\u0000${p.name}`, p]));
  const things = new Map(all.flatMap(n => n.things).filter(t => !typed.has(serviceKey(t.name))).map(t => [t.id, t]));
  return new LocalNames([...new Set(all.flatMap(n => n.roles))], [...places.values()], joinPeople(all.map(n => n.people)), names.services, [...things.values()], names.asTyped);
}
/** Whether these names hold every one of `of` already, one sent as typed (`asTyped`) aside. Local only. */
export function holdsNames(names: LocalNames | undefined, of: LocalNames): boolean {
  if (!names) return false;
  const roles = new Set(names.roles), people = new Set(Object.values(names.people)), key = (p: LocalPlace) => `${p.kind}\u0000${p.id}\u0000${p.name}`;
  const places = new Set(names.places.map(key)), things = new Set([...names.things.map(t => serviceKey(t.name)), ...names.asTyped.map(serviceKey)]);
  return of.roles.every(r => roles.has(r)) && of.places.every(p => places.has(key(p))) && Object.values(of.people).every(n => people.has(n)) && of.things.every(t => things.has(serviceKey(t.name)));
}
/**
 * With more than one service watched (HarnessData `services`), every watched service's own name, those no check counted here
 * holds, and what is said of one of them that is waiting for its next plan; none with one, so a church with one service
 * reads exactly as before. One held only as a name to keep in (`masked`: beside the example, whose check is none of theirs)
 * is refused as any name is. Local only.
 */
function watchedServices(data: HarnessData): { names: string[]; unread: string[]; waiting: Map<string, string> } | null {
  const own = (data.services ?? []).filter(s => typeof s.name === "string" && serviceKey(s.name));
  const kept = (data.masked?.services ?? []).filter(n => serviceKey(n) && !own.some(s => serviceKey(s.name) === serviceKey(n)));
  const list: { name: string; read: boolean; waiting?: string }[] = [...own, ...kept.map(name => ({ name, read: false, waiting: REFUSALS.name }))];
  // Several watched, by one known name: given twice, as two that read the same are (service-names.ts), so it counts.
  if (list.length === 1 && (data.masked?.services.length ?? 0) > 1) list.push(list[0]!);
  if (list.length < 2) return null;
  // Not read yet only when no read service has a name that reads the same (review A, round 2, L2).
  const unread = list.filter(s => !s.read && !list.some(o => o.read && serviceKey(o.name) === serviceKey(s.name)));
  return { names: list.map(s => s.name.trim()), unread: unread.map(s => s.name.trim()),
    waiting: new Map(unread.flatMap(s => s.waiting ? [[s.name.trim(), s.waiting] as const] : [])) };
}
/**
 * With no service counted but something read of one (`waiting`): the line of the service the question names, or null. One found only without its
 * capitals chooses which line is said, and no more (`loosely`): it may be an everyday word (Codex review 32, #3).
 */
function uncountedNamed(data: HarnessData, typed: string, mode: NameMode): { refusal: string; loosely?: true } | null {
  const watched = data.services?.some(s => s.waiting) ? watchedServices(data) : null;
  const line = (common?: ReadonlySet<string>) => watched && servicesRefusal(typed, watched, Object.values(peopleNames(data)), common), named = line(nameOptions(mode).common), loosely = named ?? line();
  return named ? { refusal: named } : loosely ? { refusal: loosely, loosely: true } : null;
}

/**
 * Whether a question holds the name of the only service watched, found as with several (askServices gives no list with one):
 * an answer written here keeps to that service. Its name is still sent as typed in a question that goes to the AI. Local only.
 */
export const namesOnlyService = (data: Pick<HarnessData, "capture" | "masked">, typed: string, name: string | null, mode: NameMode = DEFAULT_NAME_MODE): boolean =>
  Boolean(name && serviceKey(name)) && serviceNamed(clean(typed), [name!, name!], { ...nameOptions(mode), exclude: new Set(Object.values(peopleNames(data)).flatMap(wordRuns)) });

/** The leader's typed question in placeholder form, through the same boundary as Ask. Refusals send nothing. */
export function prepareAgentQuestion(session: HarnessSession, data: HarnessData, typed: string, mode: NameMode = DEFAULT_NAME_MODE): AgentQuestion {
  const { brief, capture } = data;
  if (!brief || !capture) return { ok: false, refusal: REFUSALS.nothing, ...uncountedNamed(data, typed, mode) };
  // Service and role times on the church's clock, as the tools give them (tools.ts localIso), not this Mac's (issue 62).
  const context = buildAskContext(session.ask, {
    brief, names: peopleNames(data), organization: capture.organization, decisions: data.decisions,
    attention: data.mode === "fictional" ? data.attention : null,
  }, onChurchClock(brief.time_zone));
  if (!context) return { ok: false, refusal: REFUSALS.nothing };
  // This plan's positions are labelled before any name is looked for (review B-S6), by name as Ask labels them.
  const roles = new Map(planPositions(data).map(name => [session.role(name), name]));
  // One only kept in gets its label when the question names it, so it moves no other's number and changes no answer.
  const things = thingNames(data), roleKept = keptRoles(data), isRole = new Set(roleKept);
  const kept = { names: roleKept, things, beside: data.masked?.asTyped, label: (name: string) => isRole.has(name) ? session.role(name) : session.event(`named:${name}`) };
  // Room, follow-up and event names are found and labelled there too, whole (reviews B-S5 and C5: "Thornbury Hall").
  const places = placeNames(data), byKey = new Map(places.map(p => [placeKey(p.name), p]));
  // With more than one service watched, each watched service's name becomes its own label (ask.ts PrepareOptions `services`).
  const watched = watchedServices(data);
  const prepared = prepareAsk(session.ask, context, typed, { roles, kept, protect: places.map(p => p.name), locations: new Set(places.filter(p => ofCheckIns(p) && !places.some(q => q.name === p.name && !ofCheckIns(q))).map(p => p.name)), ...nameOptions(mode),
    placeLabel: name => { const p = byKey.get(placeKey(name))!; return session[p.kind](p.id); },
    ...(watched ? { services: { ...watched, label: (name: string) => session.service(name) } } : {}) });
  if (!prepared.ok) return prepared;
  session.record(prepared.asked, capture.organization);
  return { ...prepared, question: prepared.asked.placed };
}

/**
 * A model step that also takes `recheck`, to be called right before each time the request is really sent (after any wait, and
 * for each retry): it throws, with the FailureCode, when the question may no longer be sent. A plain ModelStep is checked once.
 */
export type GuardedStep = (request: AgentStepRequest, signal: AbortSignal, recheck?: () => void) => Promise<AgentStepReply>;

export interface HarnessOptions {
  workspace_id: string;
  data: HarnessData;
  skills: ReadonlyMap<string, Skill>;
  runtime: AgentRuntime;
  /** Production: the native `agent_step` command. Tests: a scripted model. */
  model: GuardedStep;
  session?: HarnessSession;
  /** The Planning Center service types this workspace reads (HostOptions.serviceTypes). */
  serviceTypes?: readonly string[];
  /** How names are matched in questions and answers (names.ts). Defaults to the owner's "capitalized only" rule. */
  nameMode?: NameMode;
  /** This Mac's zone, for the times in an answer that say when Ozzie checked (session.ts CHECK_TIME). Defaults to this Mac's own. */
  macZone?: string;
  now?: () => string;
  newId?: () => string;
}
export type AskResult = { ok: false; refusal: string } | { ok: true; task: AgentTask; asked: AskedQuestion; outcome: TaskOutcome };

export class Harness {
  readonly session: HarnessSession;
  readonly tools: HarnessTools;
  readonly host: HarnessHost;
  readonly deps: RuntimeDeps;
  readonly nameMode: NameMode;
  readonly #workspace: string;
  readonly #skills: ReadonlyMap<string, Skill>;
  readonly #runtime: AgentRuntime;
  readonly #now: () => string;
  readonly #newId: () => string;
  readonly #macZone: string | undefined;
  readonly #options: HarnessOptions;
  /** For one question's own harness (forQuestion): the one it was made from, which keeps up with each new check. */
  #from: Harness | null = null;
  /** The names of checks read that the app hasn't brought yet (`learn`). */
  #learned: LocalNames | null = null;

  constructor(options: HarnessOptions) {
    this.#options = options;
    this.#workspace = options.workspace_id;
    this.#skills = options.skills;
    this.#runtime = options.runtime;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#newId = options.newId ?? (() => globalThis.crypto.randomUUID());
    this.nameMode = options.nameMode ?? DEFAULT_NAME_MODE;
    this.#macZone = options.macZone;
    this.session = options.session ?? new HarnessSession();
    this.tools = new HarnessTools(options.data, this.session, { now: this.#now });
    this.host = new HarnessHost({ workspace_id: options.workspace_id, tools: this.tools, skills: options.skills,
      ...(options.serviceTypes ? { serviceTypes: options.serviceTypes } : {}) });
    this.deps = Object.freeze({
      tools: this.host, model: options.model, instructions: instructionsFor(options.skills),
      verify: verifier, now: this.#now,
    });
  }

  get data(): HarnessData { return this.tools.data; }
  /** The app's newest check. */
  update(data: HarnessData): void {
    if (this.#learned && holdsNames(data.masked, this.#learned)) this.#learned = null;
    this.#hold(data);
  }
  #hold(data: HarnessData): void {
    this.tools.update(this.#learned ? { ...data, masked: withNames(data.masked ?? new LocalNames([], []), [this.#learned]) } : data);
  }
  /**
   * The names of a check just read, kept in at once: the app may take a while to show it (a notice is sent first), and a
   * question still being answered sends itself again meanwhile (Codex review 48). Let go once `update` brings them.
   */
  learn(names: LocalNames): void {
    this.#learned = this.#learned ? withNames(names, [this.#learned]) : names;
    this.#hold(this.tools.data);
  }
  /**
   * This harness as it is now, for one question: a check that finishes while the AI is answering is never part of that answer, so
   * its counts, what it lists and what Ozzie adds are all of one check (Codex reviews 43 and 44). The labels are the same ones.
   */
  forQuestion(): Harness {
    const one = new Harness({ ...this.#options, session: this.session, data: this.tools.data });
    one.#from = this.#from ?? this;
    return one;
  }

  prepare(typed: string): AgentQuestion { return prepareAgentQuestion(this.session, this.tools.data, typed, this.nameMode); }
  /** The services an ask task's question names (host.ts serviceScope), for what Ozzie adds to its answer on this Mac. */
  scope(task: AgentTask): readonly string[] { return task.kind === "ask" ? serviceScope(task.question, this.session) : []; }
  #task(kind: AgentTask["kind"], skill_id: string, question?: string): AgentTask {
    return { id: this.#newId(), kind, skill_id, ...(question !== undefined ? { question } : {}), workspace_id: this.#workspace, created_at: this.#now() };
  }
  skillTask(skill_id: string): AgentTask { return this.#task("skill", skill_id); }

  /** Why a task can't be handed to the loop, or null. Unknown kinds are left to the loop, which fails them the same way. */
  check(task: AgentTask): FailureCode | null {
    if (task.workspace_id !== this.#workspace) return "invalid-task";
    if (task.kind === "ask") {
      if (task.skill_id !== ASK_SKILL || typeof task.question !== "string" || task.question.length > MAX_SENT_QUESTION_CHARS) return "invalid-task";
      const data = this.tools.data;
      const q = task.question;
      if (namedIn(q, peopleNames(data), this.nameMode) || hasContactDetailStrict(q) || hasContactDetailStrict(q.normalize("NFKC"))) return "egress";
      // Every held position, room, follow-up, event, form, signup or group asks the same decision as masking (Codex review 13, #H1, #H2).
      const unlabelled = q.replace(BRACKETED, " ");
      const held = [...planPositions(data), ...keptRoles(data), ...placeNames(data).map(p => p.name)];
      if (heldMatches(unlabelled, held).length || thingMatches(unlabelled, thingNames(data), false, { beside: data.masked?.asTyped, ...nameOptions(this.nameMode) }).length) return "egress";
      // A watched service's name as prepareAsk would label it (owner request 2026-11-21), outside the labels.
      const watched = watchedServices(data);
      if (watched && serviceNamed(unlabelled, watched.names, { ...nameOptions(this.nameMode), exclude: new Set(Object.values(peopleNames(data)).flatMap(wordRuns)) })) return "egress";
      for (const m of q.matchAll(BRACKETED)) if (!this.session.has(m[0]) && m[0] !== TEAM_MEMBER) return "invalid-task";
    }
    if (task.kind === "skill" && (task.skill_id === ASK_SKILL || !this.#skills.has(task.skill_id) || task.question !== undefined)) return "invalid-task";
    return null;
  }

  async run(task: AgentTask, options: RunOptions = {}): Promise<TaskOutcome> {
    const refused = this.check(task);
    if (refused) {
      const event = { task_id: task.id, sequence: 1, at: this.#now(), type: "failed" as const, detail: refused };
      try { options.onEvent?.(event); } catch { /* metadata only */ }
      return { status: "failed", code: refused, answer: null, evidence: [], events: [event] };
    }
    // Each step sends the question again, so each is checked again, against every name known by then: a check that finished since
    // it was asked may hold one the question has as typed (Codex review 46). Nothing is sent then.
    const known = this.#from ?? this;
    const recheck = () => {
      const code = known.check(task);
      if (code) throw Object.assign(new Error(code), { code });
    };
    const model: ModelStep = async (request, signal) => { recheck(); return this.#options.model(request, signal, recheck); };
    return this.#runtime.run(task, { ...this.deps, model }, options);
  }

  /** Ask Ozzie as an agent task. A refusal sends nothing and runs nothing. */
  async ask(typed: string, options: RunOptions = {}): Promise<AskResult> {
    const prepared = this.prepare(typed);
    if (!prepared.ok) return prepared;
    const task = this.#task("ask", ASK_SKILL, prepared.question);
    return { ok: true, task, asked: prepared.asked, outcome: await this.run(task, options) };
  }

  runSkill(skill_id: string, options: RunOptions = {}): Promise<TaskOutcome> { return this.run(this.skillTask(skill_id), options); }

  /**
   * On this Mac only: a verified answer's labels back to names and places, and its ISO times in plain words in the church's
   * zone; a time that says when Ozzie checked (session.ts CHECK_TIME) on this Mac's clock.
   */
  restore(text: string, options: { sender?: string; firstNames?: boolean } = {}): string {
    return this.#restore(text, peopleNames(this.tools.data), options);
  }
  /**
   * As restore, but each person is kept as their id token (session.ts PERSON_TOKEN), never their name: the form a
   * write-up is kept in on this Mac, filled in with names only when shown (fillPeople).
   */
  keep(text: string): string { return this.#restore(text, keptNames(peopleNames(this.tools.data))); }
  #restore(text: string, names: Readonly<Record<string, string>>, options: { sender?: string; firstNames?: boolean } = {}): string {
    const { capture, attention, brief, serviceOfTeam } = this.tools.data;
    const events = Object.fromEntries([...(attention?.sources ?? []).flatMap(s => "title" in s ? [[s.id, s.title]] : []), ...thingNames(this.tools.data).map(t => [t.id, t.name])]);
    // Several services watched: a role is said with its service, by its team, or by its name when only one service has it.
    const roleService = serviceOfTeam ? (name: string, team?: string): string | null => {
      if (team !== undefined) return Object.hasOwn(serviceOfTeam, team) ? serviceOfTeam[team]! : null;
      const services = new Set((brief?.positions ?? []).filter(p => p.name.trim() === name && Object.hasOwn(serviceOfTeam, p.team_id)).map(p => serviceOfTeam[p.team_id]!));
      // (Two services of one name are one, as everywhere else, service-names.ts serviceKey.)
      return new Set([...services].map(serviceKey)).size === 1 ? [...services][0]! : null;
    } : undefined;
    return restoreLabels(text, this.session, {
      ...(roleService ? { roleService } : {}),
      names, places: placeLabels(this.tools.data), events,
      ...(capture ? { organization: capture.organization } : {}), timeZone: brief?.time_zone ?? null, macZone: this.#macZone ?? null,
      ...(options.sender !== undefined ? { sender: options.sender } : {}), ...(options.firstNames ? { firstNames: true } : {}),
    });
  }
}

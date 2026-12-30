// The broker-backed ToolHost (build contract §2.1, harness contract ToolHost). What a task may use is
// decided here, outside model control:
//   admitted(task) = skill.tools ∩ NATIVE_TOOL_ALLOWLIST ∩ what the connection was granted
// (Calendar/People/Groups tools only with that grant; a Planning Center refresh only when a
// connection is usable and the skill lists it), for this workspace only.
// run() denies anything not admitted, checks arguments against the fixed schema (labels must be ones
// this session issued), allows one Planning Center refresh per task, bounds each tool by
// HARNESS_LIMITS.toolMs and the task's signal, and maps every failure to the contract's ToolError
// codes. Each run goes through an AuthorizationBroker bound to the workspace and to the service types
// this host was set up for, else those of the checks held for the church now (HarnessData `serviceTypes`), so a task for
// another workspace, or data from another service type passed in later, is denied there too.
// An ask task whose question holds a watched service's [Service N] label (ask.ts prepareAsk) reads the services tools for
// that service only: the services its question's own labels stand for in this session are the tools' `scope` (tools.ts),
// decided here from the checked task, never from anything the model says.
import { AuthorizationBroker, ToolFailure } from "../broker.js";
import { HARNESS_LIMITS, type AgentTask, type Skill, type ToolEnvelope, type ToolHost, type ToolResult, type ToolSpec } from "./contract.js";
import type { HarnessSession } from "./session.js";
import { checkArguments, isToolName, OPERATIONS_TOOLS, TOOL_SPECS, type HarnessTools, type Scope } from "./tools.js";

/** The services an ask task's question names, by their own names, from its [Service N] labels this session issued; none where it is about every one (session.ts `ofEvery`). */
export function serviceScope(question: string | undefined, session: HarnessSession): Scope {
  const names = new Set<string>();
  if (question !== undefined && !session.ofEvery(question)) for (const m of question.matchAll(/\[Service [1-9]\d{0,3}\]/gu)) {
    const t = session.target(m[0]);
    if (t?.kind === "service") names.add(t.name);
  }
  return [...names];
}

export interface HostOptions {
  /** The workspace this host serves; tasks for any other are admitted nothing. */
  workspace_id: string;
  tools: HarnessTools;
  skills: ReadonlyMap<string, Skill>;
  /**
   * The Planning Center service types this workspace reads. Defaults to those of the checks held now, as the data says them
   * (HarnessData `serviceTypes`), else the service type of the first check the host sees.
   */
  serviceTypes?: readonly string[];
  /** Defaults to HARNESS_LIMITS.toolMs. */
  toolMs?: number;
}

export class HarnessHost implements ToolHost {
  readonly #workspace: string;
  readonly #tools: HarnessTools;
  readonly #skills: ReadonlyMap<string, Skill>;
  /** The types this host was told it serves; null: the data's own (`serviceTypes`), else the first one seen. */
  readonly #told: readonly string[] | null;
  #first: string | null;
  readonly #toolMs: number;
  /** Tasks that already checked Planning Center again (review B-S8: one refresh per task). */
  readonly #refreshed = new Set<string>();
  constructor(options: HostOptions) {
    this.#workspace = options.workspace_id;
    this.#tools = options.tools;
    this.#skills = options.skills;
    // Fixed once, never re-read from later data (review N7: binding to each check's own service type checked nothing).
    const own = options.tools.data.capture?.service_type_id;
    this.#told = options.serviceTypes ? Object.freeze([...options.serviceTypes]) : null;
    this.#first = own ?? null;
    this.#toolMs = options.toolMs ?? HARNESS_LIMITS.toolMs;
  }

  admitted(task: AgentTask): ToolSpec[] {
    if (task.workspace_id !== this.#workspace) return [];
    const skill = this.#skills.get(task.skill_id);
    if (!skill) return [];
    const data = this.#tools.data;
    const operations = data.granted.includes("operations");
    const refresh = data.connected && typeof data.refresh === "function";
    return [...new Set<string>(skill.tools)].flatMap(name => {
      if (!isToolName(name)) return [];
      if (OPERATIONS_TOOLS.has(name) && !operations) return [];
      // A church on B1 Church or Breeze: Ozzie doesn't count weeks in a row there, so check-ins aren't offered.
      if (name === "sunday.rule_checkins" && data.source !== undefined) return [];
      if (name === "planning_center.refresh" && !refresh) return [];
      return [TOOL_SPECS[name]];
    });
  }

  async run(task: AgentTask, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult> {
    if (signal.aborted) return { ok: false, error: "unverified" };
    if (!isToolName(name) || !this.admitted(task).some(s => s.name === name)) return { ok: false, error: "denied" };
    const checked = checkArguments(TOOL_SPECS[name], args, this.#tools.session);
    if (!checked) return { ok: false, error: "denied" };
    if (name === "planning_center.refresh") {
      if (this.#refreshed.has(task.id)) return { ok: false, error: "denied" };
      this.#refreshed.add(task.id);
    }

    // The service type of the data the tool will read, checked against the types this host serves. With several services
    // watched, another one's check stands for the first once its day has passed (issue 229): the data says which are held.
    const serviceType = this.#tools.data.capture?.service_type_id ?? "none";
    this.#first ??= this.#tools.data.capture?.service_type_id ?? null;
    const broker = new AuthorizationBroker(this.#workspace, [...(this.#told ?? this.#tools.data.serviceTypes ?? (this.#first ? [this.#first] : []))]);
    const tools = this.#tools;
    const scope = task.kind === "ask" ? serviceScope(task.question, tools.session) : [];
    broker.register({ name, read: (_args, context) => tools.run(name, checked, context?.signal ?? signal, task.id, scope) });

    // One controller per tool: aborted by the task's signal or when the tool runs past toolMs.
    const controller = new AbortController();
    let cancelled = () => {};
    const onAbort = () => { controller.abort(); cancelled(); };
    signal.addEventListener("abort", onAbort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopped = new Promise<ToolResult>(resolve => {
      timer = setTimeout(() => { controller.abort(); resolve({ ok: false, error: "provider-failure" }); }, this.#toolMs);
      cancelled = () => resolve({ ok: false, error: "unverified" });
    });
    try {
      const ran = broker.run({ workspace_id: task.workspace_id, tool: name, args: { ...checked, workspace_id: task.workspace_id, service_type_id: serviceType } },
        { signal: controller.signal }).then((r): ToolResult => r.ok ? { ok: true, envelope: r.envelope as ToolEnvelope } : { ok: false, error: r.error });
      return await Promise.race([ran, stopped]);
    } catch (e) {
      return { ok: false, error: e instanceof ToolFailure ? e.code : "provider-failure" };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    }
  }
}

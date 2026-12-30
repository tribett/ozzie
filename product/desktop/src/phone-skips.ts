// "Skip it" on a phone (owner decision 2026-12-09, issue 76): a finding the person skips leaves Needs you (or Worth a look)
// for Today's short "Skipped" line, which shows while anything is skipped, each with Undo. It comes back by itself once
// anything about it changes: someone declines, a new plan, a check that finds something new about it. Nothing is hidden
// silently: Today's answer, its chips and the line say how many are skipped, and the Services page still shows it.
//
// A skip is kept on this phone by ids, a date and a print: the church and plan it was made on, the finding's stable key,
// and a short hash of the finding's facts (`skipPrint`). It holds only while that church's plan shows a finding with that
// key whose facts print the same: the people in it and where each stands, its counts, its role and time, its kind and
// tone, why it was flagged, and the plan. When they read are not facts and are left out, so a later check that shows the
// same keeps it skipped. A live check that read everything and is current, whose finding is gone or different, forgets
// the skip for good (App.tsx), so it never hides again if the facts change back; so do the plan's day passing and Stop
// watching that service. A check out of date or incomplete forgets nothing: it says nothing of most findings.
//
// Each church's skips are its own (`skipChurch`, as decisions are kept: sunday-decisions.ts decisionsStorageKey), so one
// church's never applies to another's plan; the example church's are never written here (App keeps them in memory for
// the visit). Only App.tsx imports this module and hands Today its keys and Undo; nothing that builds a model request, a
// notice, the copy for other AI apps or Siri can reach it (product/desktop/test/phone-skips.test.ts). Pure apart from the
// small store it is given. The Mac has no "Skip it": it keeps no skips and reads none.
import { asBefore, cardKeys, everyCard, plainKey, savedCard, type Finding, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { ownWords } from "../../../core/src/kids-rules.js";
import { isTimeZone, localDate } from "../../../core/src/church-time.js";
import { keptOf } from "./kept-list.js";
import type { KeyValueStore } from "./proactive.js";

/** One skip, by ids, a date and a print: never a name, never a person's words. */
export interface Skip {
  /** The church it was made for (`skipChurch`): a real church's, or the example's, never both. */
  church: string;
  /**
   * The plan it was made on, and the plan's last day on the church's clock ("2026-11-22": a weekend's Sunday, never its
   * Saturday), so it is forgotten once that day has passed (review of 0506a826, L3).
   */
  plan_id: string; plan_date: string | null;
  /** The finding's stable key (core sunday-brief.ts Finding.key), as its own service's check has it. */
  key: string;
  /** Its facts when it was skipped (`skipPrint`): a change brings it back. */
  print: string;
  /** When the person skipped it. */
  at: string;
}

/** Whose skip: a church by its organization (Planning Center's, or `<system>:<church id>`), or the example's. */
export const skipChurch = (mode: SundayBrief["mode"], organization: string): string =>
  JSON.stringify([mode === "fictional" ? "fictional" : "church", organization]);
const isExample = (church: string) => church.startsWith('["fictional",');

/** Left out of a finding's print: its row-order id, its key (kept beside the print), when its facts were read, and
 *  `role_gaps`, which repeats its "Why I flagged this" lines: a card skipped before an update stays skipped. */
const NOT_FACTS: ReadonlySet<string> = new Set(["id", "key", "checked_at", "role_gaps", "was", "several", "led_elsewhere"]);
/**
 * The facts as one text, the same whatever order they were listed in: object keys sorted, lists sorted, nothing absent.
 * A list's order isn't a fact about a finding (Planning Center's row order can move between checks); what is in it is.
 */
function canonical(value: unknown, top: boolean): string {
  if (Array.isArray(value)) return `[${value.map(v => canonical(v, false)).sort().join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([k, v]) => v !== undefined && !(top && NOT_FACTS.has(k)));
    return `{${entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v, false)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
/** cyrb53 with a seed: two seeds make the print, so two different sets of facts printing the same is about 1 in 10^31. */
function cyrb53(text: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
/**
 * A finding's facts on a plan, as a short print: the plan, and everything the finding says except its row-order id, its
 * key and when it was read. Only the hash is kept: nothing of the facts (a person id, a role) can be read back from it.
 */
export function skipPrint(finding: Finding, plan_id: string): string {
  const position: Partial<NonNullable<Finding["position"]>> = { ...finding.position };
  // (Where its role is in Planning Center's order isn't a fact about it, nor which role a team's lead is said beside.)
  delete position.id;
  if (finding.kind.startsWith("lead-")) delete position.name;
  return printOf({ ...ownWords(finding), ...(finding.position ? { position } : {}) }, plan_id);
}
/** (Exported for the tests that keep a skip as an earlier version printed it.) */
export const printOf = (facts: object, plan_id: string): string => {
  const text = `${JSON.stringify(plan_id)}|${canonical(facts, true)}`;
  return `${cyrb53(text, 0)}-${cyrb53(text, 0x9e3779b9)}`;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/u;
/**
 * The plan's last day on the church's clock: its last service time's date there, when that is after the plan's own date
 * (a weekend's Sunday); else the plan's own date. A time with no zone to place it in is never read as a day.
 */
function lastDay(brief: Pick<SundayBrief, "plan" | "times" | "time_zone">): string | null {
  const first = brief.plan.date && DATE.test(brief.plan.date) ? brief.plan.date : null;
  const last = brief.times?.at(-1);
  const end = last && isTimeZone(brief.time_zone) ? localDate(last, brief.time_zone) : null;
  return end && DATE.test(end) && (!first || end > first) ? end : first;
}
/** A skip of this finding on this plan, for this church, now. Null for anything that can't be kept. */
export function skipOf(church: string, brief: Pick<SundayBrief, "plan" | "times" | "time_zone">, finding: Finding, at: string): Skip | null {
  const skip: Skip = { church, plan_id: brief.plan.id, plan_date: lastDay(brief), key: finding.key, print: skipPrint(finding, brief.plan.id), at };
  return isSkip(skip) ? skip : null;
}

/**
 * Whether a skip is of this finding as it reads now. One made before a team's leads at two times, or two roles of one name,
 * had keys of their own is kept by the one they shared: it is of the card whose facts print as they did then, its time and
 * role among them, so never of the other (Codex review 14).
 */
const holds = (s: Pick<Skip, "key" | "print">, f: Finding, plan_id: string): boolean => s.key === f.key && skipPrint(f, plan_id) === s.print
  || s.key === plainKey(f.key) && printedBefore(ownWords(asBefore(f)), plan_id, s.print);
/** As that version printed it: with the role's place in Planning Center's list, which a role added or moved since changes. */
const printedBefore = (f: Finding, plan_id: string, print: string): boolean => {
  const { position } = f;
  if (printOf(f, plan_id) === print) return true;
  if (!position || !/^position:\d+$/u.test(position.id)) return false;
  for (let row = 1; row <= ROWS; row++) if (printOf({ ...f, position: { ...position, id: `position:${row}` } }, plan_id) === print) return true;
  return false;
};
/** The most roles a check can hold: three pages of a hundred open positions and as many of who is scheduled (core/native-auth sunday_check.rs MAX_PAGES). */
const ROWS = 600;
/** The keys (as `brief` has them) of the findings this church skipped on this plan whose facts still print the same. */
export function skippedKeys(skips: readonly Skip[], church: string | null, brief: Pick<SundayBrief, "plan" | "findings" | "hidden"> | null): Set<string> {
  const keys = new Set<string>();
  if (!church || !brief) return keys;
  for (const s of skips) {
    if (s.church !== church || s.plan_id !== brief.plan.id) continue;
    const f = savedCard(everyCard(brief), s.key, x => holds(s, x, brief.plan.id));
    if (f) keys.add(f.key);
  }
  return keys;
}

const KEY = "ozzie.phone.skips.v1";
const KEPT = 200;
const PRINT = /^[0-9a-z]{1,12}-[0-9a-z]{1,12}$/u;
const PLAN = /^[\w:.-]{1,64}$/u;
const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
function isSkip(v: unknown): v is Skip {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const s = v as Record<string, unknown>;
  return Object.keys(s).every(k => ["church", "plan_id", "plan_date", "key", "print", "at"].includes(k))
    && isText(s.church, 300) && typeof s.plan_id === "string" && PLAN.test(s.plan_id) && (s.plan_date === null || (typeof s.plan_date === "string" && DATE.test(s.plan_date)))
    && isText(s.key, 600) && typeof s.print === "string" && PRINT.test(s.print) && typeof s.at === "string" && Number.isFinite(Date.parse(s.at));
}
/** The same finding on the same plan for the same church: one skip at most. */
const same = (a: Pick<Skip, "church" | "plan_id" | "key">, b: Pick<Skip, "church" | "plan_id" | "key">) =>
  a.church === b.church && a.plan_id === b.plan_id && a.key === b.key;

/**
 * Whether a check can make a skip forgotten: live, current, and with everything a finding could come from read whole
 * (review of 0506a826, M1). A finding missing from a check that read part of the plan, or held it back, isn't gone.
 */
export const checkedWhole = (b: Pick<SundayBrief, "mode" | "stale" | "partial" | "sources" | "findings">): boolean =>
  b.mode === "live" && !b.stale && !b.partial && b.sources.failed.length === 0 && !b.findings.some(f => f.kind === "worth-a-look");

/**
 * The skips kept in `store`: read, add, undo, settle after a live check, forget a service's plans. One whose plan's day
 * has passed is forgotten when they are read. `example`: the store is the example church's, kept for the visit only, and
 * holds nothing else; any other store never holds an example's skip.
 */
export function skipMemory(store: KeyValueStore, today: () => string, example = false) {
  const ours = (s: Skip) => isExample(s.church) === example;
  const current = (s: Skip) => !s.plan_date || s.plan_date >= today();
  const read = (): Skip[] => {
    try {
      const raw = JSON.parse(store.get(KEY) ?? "null") as { version?: unknown; skips?: unknown } | null;
      if (!raw || raw.version !== 1 || !Array.isArray(raw.skips)) return [];
      return (raw.skips as unknown[]).filter(isSkip).filter(ours).filter(current).slice(-KEPT);
    } catch { return []; }
  };
  const textOf = (skips: Skip[]) => JSON.stringify({ version: 1, skips: skips.slice(-KEPT) });
  const write = (skips: Skip[]) => { store.set(KEY, textOf(skips)); return skips.slice(-KEPT); };
  const without = (skip: Pick<Skip, "church" | "plan_id" | "key">, finding?: Finding) => read().filter(s => !same(s, skip)
    && !(finding && s.church === skip.church && s.plan_id === skip.plan_id && holds(s, finding, s.plan_id)));
  /** Whether this store keeps `skip`: never one whose plan's last day has passed (App offers no "Skip it" then). */
  const takes = (skip: Skip): boolean => isSkip(skip) && ours(skip) && current(skip);
  return {
    all: read,
    takes,
    /** `finding`: as the check shows it, so a skip kept by an earlier key goes too. */
    add: (skip: Skip, finding?: Finding): Skip[] => takes(skip) ? write([...without(skip, finding), skip]) : read(),
    undo: (skip: Pick<Skip, "church" | "plan_id" | "key">, finding?: Finding): Skip[] => write(without(skip, finding)),
    /**
     * After a live check of one church's plan, that plan's skips that no longer hold are forgotten for good, so one never
     * hides again when the facts change back. One whose finding the check shows with other facts, after a current check
     * with no read failed, though it read the plan in part for what isn't a failure (a repeating blockout,
     * background checks not asked for): seen changed is changed (round 2 of the review, L). Not after a read that failed,
     * which changes what a finding says with nothing changed in Planning Center (someone's blockouts unread, a team's
     * leaders left off; round 3, L), nor out of date. A background check's, also not while anyone's background-check read
     * didn't finish: each one's turns on everyone's (round 4, L); a gap that stands from check to check doesn't hold it
     * (`background_checks_unfinished`, round 5). One whose finding the check doesn't show only after
     * a check read whole (`checkedWhole`), for what it didn't read isn't gone. Other plans' and churches' are kept, and a
     * saved copy of a check forgets nothing.
     */
    settle(church: string, brief: Pick<SundayBrief, "plan" | "findings" | "hidden" | "mode" | "stale" | "partial" | "background_checks_unfinished" | "sources">): Skip[] {
      const all = read();
      if (brief.mode !== "live") return all;
      const whole = checkedWhole(brief), current = !brief.stale && brief.sources.failed.length === 0;
      const seen = (f: Finding) => current && !(f.kind === "background-check" && brief.background_checks_unfinished);
      const next = all.filter(s => {
        if (s.church !== church || s.plan_id !== brief.plan.id) return true;
        const theirs = everyCard(brief).filter(x => cardKeys(x.key).includes(s.key));
        return theirs.length ? theirs.some(f => !seen(f) || holds(s, f, brief.plan.id)) : !whole;
      });
      return next.length === all.length ? all : write(next);
    },
    /** A service no longer watched (Stop watching): its plans' skips go with its decisions; every other plan's stay. */
    forget(church: string, plans: readonly string[]): Skip[] {
      const next = read().filter(s => s.church !== church || !plans.includes(s.plan_id));
      // Compared with what is kept, not with what was read: a skip whose day has passed is kept until the next write.
      const kept = store.get(KEY);
      return kept === null || kept === textOf(next) ? next : write(next);
    },
    /** Whether a skip of that church's plans may still be kept (a write lost, or storage that can't be read just now). */
    holds: (church: string, plans: readonly string[]): boolean =>
      keptOf(store, KEY, "skips", s => s.church === church && plans.includes(s.plan_id as string)),
  };
}
export type SkipMemory = ReturnType<typeof skipMemory>;

/** A store held in memory only: the example church's skips, for the visit. */
export function memoryOnly(): KeyValueStore {
  const kept = new Map<string, string>();
  return { get: key => kept.get(key) ?? null, set: (key, value) => { kept.set(key, value); } };
}

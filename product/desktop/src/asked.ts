// "Looks good — I'll send it" on a prepared note (audit item 18): the leader's own mark that they will ask that person,
// kept on this Mac so the Sunday page's row for them and Today can say so quietly, with Undo. It is a mark only: nothing
// is sent, nothing is written to Planning Center, and opening a note in Mail or Messages never makes one; only the
// leader's click does. It is kept by ids and times alone (the person's Planning Center id, the finding's key, the
// Sunday's plan id), with the person's name put in on this Mac when it is shown.
//
// A mark lasts while that person's place in that finding stays as it was when the leader made it: once the plan changes
// for them (they accept, decline or are scheduled elsewhere, the role is filled, the finding is gone) or the Sunday has
// passed, it is dropped. With several services watched (owner decision 2026-11-19), each service's marks are its own
// plan's: a mark holds only for the plan it was made on, so one service's never shows on another's role of the same name;
// each service's live check settles its own; Stop watching a service forgets its marks with its decisions.
//
// Only App.tsx imports this module, and it hands the Sunday page and Today the words to show and Undo through their props
// (sunday-page.tsx `AskedSlot`); nothing that builds a model request, a notice, the copy for other AI apps or Siri imports
// it (product/desktop/test/asked.test.ts). Pure apart from the small store it is given.
import { cardKeys, everyCard, savedCard, settledKey, type Finding, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { keptOf } from "./kept-list.js";
import type { KeyValueStore } from "./proactive.js";

/** One mark, by ids and times only. */
export interface AskedMark {
  /** The Sunday's plan id and its church-local date ("2026-11-22"), so the mark is dropped once the Sunday passes. */
  plan_id: string; plan_date: string | null;
  /** The finding the note was for (its stable key) and the person the note was for (a Planning Center id). */
  key: string; person_id: string;
  /** That person's place in that finding when the mark was made: a change drops the mark. */
  facts: string;
  /** When the leader said it. */
  at: string;
  /** The church it was made for (Planning Center's organization, or `<system>:<church id>`); none from an earlier version. */
  church?: string;
}
/** Whether a mark may be of a church: its own say, or none, when only its plan, finding and person's place say so (`settle` then writes it down). */
const maybeOf = (m: Pick<AskedMark, "church">, church: string | null | undefined) => m.church === undefined || m.church === church;

const KEY = "ozzie.asked.v1";
const KEPT = 200;
const ID = /^[1-9]\d{0,31}$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const isMark = (v: unknown): v is AskedMark => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const m = v as Record<string, unknown>;
  return Object.keys(m).every(k => ["plan_id", "plan_date", "key", "person_id", "facts", "at", "church"].includes(k))
    && typeof m.plan_id === "string" && ID.test(m.plan_id) && (m.plan_date === null || (typeof m.plan_date === "string" && DATE.test(m.plan_date)))
    && isText(m.key, 600) && typeof m.person_id === "string" && ID.test(m.person_id) && isText(m.facts, 600)
    && typeof m.at === "string" && Number.isFinite(Date.parse(m.at)) && (m.church === undefined || isText(m.church, 300));
};

/** Where a person stands in a finding, as the mark keeps it: their place in it, never anything said about them. */
export function placeIn(finding: Finding, person: string): string {
  const p = finding.people;
  const where = p?.suggestions.some(x => x.person_id === person) ? "no-overlap" : p?.conflicts.some(x => x.person_id === person) ? "conflict"
    : p?.unverified.some(x => x.person_id === person) ? "unverified" : p?.left_out.some(x => x.person_id === person) ? "left-out"
      : finding.person_id === person ? `the-person:${finding.notification ?? ""}` : finding.leaders?.includes(person) ? "leader" : "none";
  return JSON.stringify([finding.kind, where, finding.confirmed?.includes(person) ?? false]);
}

/** A mark for this note: the finding and the person it was for, on the Sunday shown. */
export function askedMark(brief: Pick<SundayBrief, "plan">, finding: Finding, person: string, at: string, church: string): AskedMark | null {
  if (!ID.test(person) || !ID.test(brief.plan.id)) return null;
  return { plan_id: brief.plan.id, plan_date: brief.plan.date && DATE.test(brief.plan.date) ? brief.plan.date : null, key: finding.key, person_id: person, facts: placeIn(finding, person), at, church };
}

/** The finding a mark is of, while that person's place in it is unchanged (core sunday-brief.ts savedCard: never one of two that fit). */
export const markedIn = (brief: Pick<SundayBrief, "findings" | "hidden">, m: Pick<AskedMark, "key" | "person_id" | "facts">): Finding | undefined => {
  const f = savedCard(everyCard(brief), m.key, x => placeIn(x, m.person_id) === m.facts);
  return f && brief.findings.includes(f) ? f : undefined;
};
/** The marks that still hold for this Sunday of `church` as it reads now: its plan, the finding still there, the person's place unchanged. */
export function holding(marks: readonly AskedMark[], brief: Pick<SundayBrief, "plan" | "findings" | "hidden"> | null, church: string | null): AskedMark[] {
  if (!brief) return [];
  return marks.filter(m => maybeOf(m, church) && m.plan_id === brief.plan.id && markedIn(brief, m) !== undefined);
}

/** "On Mon, Nov 16 you said you'd ask Riley about Greeter.": the first name, from the names read on this Mac. */
export function askedText(mark: Pick<AskedMark, "at" | "person_id"> & Partial<Pick<AskedMark, "facts">>, names: Readonly<Record<string, string>>, role: string | null): string {
  const full = Object.hasOwn(names, mark.person_id) ? names[mark.person_id]?.trim() : "";
  // A team's leader who isn't on the plan has no name read on this Mac: said as the note's own To line says it.
  const first = full ? full.split(/\s+/u)[0]! : mark.facts?.includes('"leader"') ? "the team's leader" : "this person";
  const d = new Date(mark.at);
  const day = Number.isNaN(d.getTime()) ? "earlier" : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return `On ${day} you said you'd ask ${first}${role ? ` about ${role}` : ""}.`;
}

/** The marks kept on this Mac: read, add, undo; a mark whose Sunday has passed is forgotten when they are read. */
export function askedMemory(store: KeyValueStore, today: () => string) {
  const read = (): AskedMark[] => {
    try {
      const raw = JSON.parse(store.get(KEY) ?? "null") as { version?: unknown; marks?: unknown } | null;
      if (!raw || raw.version !== 1 || !Array.isArray(raw.marks)) return [];
      return (raw.marks as unknown[]).filter(isMark).filter(m => !m.plan_date || m.plan_date >= today()).slice(-KEPT);
    } catch { return []; }
  };
  const textOf = (marks: AskedMark[]) => JSON.stringify({ version: 1, marks: marks.slice(-KEPT) });
  const write = (marks: AskedMark[]) => { store.set(KEY, textOf(marks)); return marks; };
  /** Every mark but this one's, and those an earlier version kept of its card (`key`) that say the same of that person (Codex review 16, #9). */
  const without = (mark: Pick<AskedMark, "plan_id" | "key" | "person_id" | "facts" | "church">, key = mark.key) => read().filter(m => !(maybeOf(m, mark.church) || maybeOf(mark, m.church)) || m.plan_id !== mark.plan_id || m.person_id !== mark.person_id
    || m.key !== mark.key && !(cardKeys(key).includes(m.key) && m.facts === mark.facts));
  return {
    all: read,
    add: (mark: AskedMark) => write([...without(mark), mark]),
    undo: (mark: Pick<AskedMark, "plan_id" | "key" | "person_id" | "facts" | "church">, key?: string) => write(without(mark, key)),
    /**
     * After a live check of a Sunday: its marks that no longer hold are dropped for good, so a mark never comes back when
     * the plan changes back. Marks for other Sundays, and other churches', are kept as they are.
     */
    settle(brief: SundayBrief, church: string): AskedMark[] {
      const all = read();
      const kept = new Set(holding(all, brief, church)), other = (m: AskedMark) => m.plan_id !== brief.plan.id || !maybeOf(m, church);
      const next = all.filter(m => other(m) || kept.has(m)).map(m => other(m) ? m : { ...m, key: settledKey(brief, m.key, x => placeIn(x, m.person_id) === m.facts) ?? m.key, church });
      return JSON.stringify(next) === JSON.stringify(all) ? all : write(next);
    },
    /** A service no longer watched (Stop watching): the marks for its plans go with its decisions; every other plan's stay. */
    forget(plans: readonly string[], church?: string): AskedMark[] {
      const next = read().filter(m => !plans.includes(m.plan_id) || (church !== undefined && !maybeOf(m, church)));
      // Compared with what is kept, not with what was read: a mark whose Sunday has passed is kept until the next write.
      const kept = store.get(KEY);
      return kept === null || kept === textOf(next) ? next : write(next);
    },
    /** Whether a mark of those plans may still be kept (a write lost, or storage that can't be read just now). */
    holds: (plans: readonly string[], church?: string): boolean => keptOf(store, KEY, "marks", m => plans.includes(m.plan_id as string) && (church === undefined || maybeOf(m, church))),
  };
}

// The services Ozzie watches besides the one Settings names (owner decision 2026-11-19: "some churches have multiple
// services and we need to account for that"). Planning Center service types only: the first is Settings' own
// serviceTypeId and planId, unchanged, so a church with one service sees exactly what it saw before; up to three more are
// kept here, each with the plan Ozzie watches now and the plans it watched before (so removing one can forget its saved
// checks). Bound to one church: another church's list is never read. Names are Planning Center's own service names,
// display text for this Mac only. Pure apart from the store it is handed.
import { KEEP_SUNDAYS } from "../../../core/src/sunday-decisions.js";
import type { KeyValueStore } from "./proactive.js";
import { keptSince, keptTimes } from "./watched-day.js";

/** At most this many services are watched at once, the one in Settings included. */
export const MAX_WATCHED = 4;
/**
 * How many earlier plans of a service are remembered, so Stop watching forgets what is kept by plan: decisions (kept
 * KEEP_SUNDAYS weeks), here enough for a service with up to eight plans a week. Its saved checks go by service type too,
 * however old (native `delete_service_recordings`); its marks and skips end once their day passes.
 */
export const PAST_KEPT = KEEP_SUNDAYS * 8;
const KEY = "ozzie.also-watched.v1";
const ID = /^[1-9]\d{0,31}$/u;

/** One more service Ozzie watches: its service type, the plan it watches now, and what is known of that plan's day. */
export interface AlsoWatched {
  serviceTypeId: string;
  planId: string;
  /** The service's own Planning Center name ("Youth Night"); null when it has none. Display text, this Mac only. */
  name: string | null;
  /** Planning Center's local wall-clock date and time of the plan (a misleading `Z`), when known. */
  sort_date: string | null;
  /** The plan's service-time starts, as instants, when a check or the list has read them. */
  times: string[];
  /** The church's zone as last read, for placing the plan's day. */
  zone: string | null;
  /** When its plan was given this day in the place of one that was over (move-on.ts KeptDay). */
  since?: string;
  /** Earlier plans of this service Ozzie watched (newest first), whose saved checks go with it when it is removed. */
  past: string[];
}

const text = (v: unknown, max: number): string | null => typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const ids = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && ID.test(x)) : [];

function clean(v: unknown): AlsoWatched | null {
  const o = v as Partial<Record<keyof AlsoWatched, unknown>> | null;
  if (!o || typeof o !== "object" || typeof o.serviceTypeId !== "string" || !ID.test(o.serviceTypeId) || typeof o.planId !== "string" || !ID.test(o.planId)) return null;
  return {
    serviceTypeId: o.serviceTypeId, planId: o.planId, name: text(o.name, 120), sort_date: text(o.sort_date, 40),
    times: Array.isArray(o.times) ? keptTimes(o.times.filter((t): t is string => typeof t === "string" && Number.isFinite(Date.parse(t)))) : [],
    zone: text(o.zone, 64), past: ids(o.past).filter(p => p !== o.planId).slice(0, PAST_KEPT), ...keptSince(o.since),
  };
}

/** The list kept on this Mac, for one church (Planning Center's organization id). Best effort: unreadable is empty. */
export function alsoWatched(store: KeyValueStore) {
  return {
    get(organization: string): AlsoWatched[] {
      if (!ID.test(organization)) return [];
      try {
        const v = JSON.parse(store.get(KEY) ?? "null") as { organization?: unknown; services?: unknown } | null;
        if (!v || v.organization !== organization || !Array.isArray(v.services)) return [];
        const seen = new Set<string>();
        return v.services.map(clean).filter((s): s is AlsoWatched => s !== null && !seen.has(s.serviceTypeId) && Boolean(seen.add(s.serviceTypeId)))
          .slice(0, MAX_WATCHED - 1);
      } catch { return []; }
    },
    set(organization: string, services: readonly AlsoWatched[]): void {
      if (!ID.test(organization)) return;
      store.set(KEY, JSON.stringify({ organization, services: services.slice(0, MAX_WATCHED - 1) }));
    },
  };
}

/**
 * This church's list as kept in `store`, from one read: null when it can't be read just now (a store whose reads throw
 * says so); `theirs` false when the list kept is another church's, or none.
 */
export function readWatched(store: KeyValueStore, organization: string): { theirs: boolean; list: AlsoWatched[] } | null {
  let raw: string | null;
  try { raw = store.get(KEY); } catch { return null; }
  let theirs = false;
  try { theirs = ID.test(organization) && (JSON.parse(raw ?? "null") as { organization?: unknown } | null)?.organization === organization; } catch { /* damaged: lists nothing */ }
  return { theirs, list: theirs ? alsoWatched({ get: () => raw, set: () => undefined }).get(organization) : [] };
}
/**
 * Takes `serviceTypeId` off this church's list kept in `store`, the rest exactly as read (a list another church's is left
 * as it is: it doesn't list it). False when the list couldn't be read, before or after (a list it couldn't read is
 * left as it was, so no other service is lost), or still lists it (a store that can't be written to). Apart from
 * `alsoWatched`, whose list a check while Ozzie is closed reads (engine/closed-run.ts), so that engine needs neither.
 */
export function removeWatched(store: KeyValueStore, organization: string, serviceTypeId: string): boolean {
  const now = readWatched(store, organization);
  if (!now) return false;
  if (now.theirs) alsoWatched(store).set(organization, now.list.filter(s => s.serviceTypeId !== serviceTypeId));
  const after = readWatched(store, organization);
  return after !== null && !after.list.some(s => s.serviceTypeId === serviceTypeId);
}
/**
 * Puts `service` back at the end of this church's list (a Stop watching that couldn't finish), the rest exactly as read,
 * only while the list kept is this church's (it keeps one church's at a time, and another church's is never replaced)
 * and has room for it. True once it reads back as watched; false when the list couldn't be read (nothing written).
 */
export function putBackWatched(store: KeyValueStore, organization: string, service: AlsoWatched): boolean {
  const now = readWatched(store, organization);
  if (!now?.theirs) return false;
  const rest = now.list.filter(s => s.serviceTypeId !== service.serviceTypeId);
  if (rest.length >= MAX_WATCHED - 1) return false;
  alsoWatched(store).set(organization, [...rest, service]);
  return Boolean(readWatched(store, organization)?.list.some(s => s.serviceTypeId === service.serviceTypeId));
}

/** A service someone can add: its type, its name, and its next plan. */
export interface ServiceChoice { serviceTypeId: string; name: string | null; plan: { id: string; sort_date: string; times: string[] } | null }

/**
 * Adding one: never the service Settings already names, never one already watched, never past MAX_WATCHED, and only with
 * a plan to watch. Null when it can't be added (the caller says why).
 */
export function addService(list: readonly AlsoWatched[], choice: ServiceChoice, mainTypeId: string, zone: string | null): AlsoWatched[] | null {
  if (!ID.test(choice.serviceTypeId) || !choice.plan || !ID.test(choice.plan.id)) return null;
  if (choice.serviceTypeId === mainTypeId || list.some(s => s.serviceTypeId === choice.serviceTypeId)) return null;
  if (list.length + 1 >= MAX_WATCHED) return null;
  return [...list, { serviceTypeId: choice.serviceTypeId, planId: choice.plan.id, name: choice.name, sort_date: choice.plan.sort_date, times: [...choice.plan.times], zone, past: [] }];
}
/**
 * Adding several at once (getting started on a phone, "Watch these too"; owner decisions 2026-12-09, issue 76): each in
 * turn exactly as `addService` adds one, so "Watch another service" with one choice is the same. One that can't be added
 * is left out, as that button leaves the list as it was; the same list (by reference) when none could be.
 */
export function addServices(list: readonly AlsoWatched[], choices: readonly ServiceChoice[], mainTypeId: string, zone: string | null): AlsoWatched[] {
  return choices.reduce<AlsoWatched[]>((next, choice) => addService(next, choice, mainTypeId, zone) ?? next, list as AlsoWatched[]);
}
/** Removing one: the list without it, and every plan of it Ozzie watched, whose saved checks are forgotten. */
export function removeService(list: readonly AlsoWatched[], serviceTypeId: string): { list: AlsoWatched[]; plans: string[] } {
  const gone = list.find(s => s.serviceTypeId === serviceTypeId);
  return { list: list.filter(s => s.serviceTypeId !== serviceTypeId), plans: gone ? [gone.planId, ...gone.past] : [] };
}
/**
 * Moving one on to its next plan (move-on.ts), keeping the passed plan among its past ones. `since`: the same plan, given
 * a later day (`rescheduled`), and the moment every check of it until then is of the day that is over.
 */
export function movedOn(list: readonly AlsoWatched[], serviceTypeId: string, fromPlan: string, plan: { id: string; sort_date: string; times: string[] }, zone: string | null, since?: string): AlsoWatched[] {
  return list.map(s => {
    if (s.serviceTypeId !== serviceTypeId || s.planId !== fromPlan) return s;
    const { since: _was, ...rest } = s;
    void _was;
    return { ...rest, planId: plan.id, sort_date: plan.sort_date, times: [...plan.times], zone, ...keptSince(since),
      past: [fromPlan, ...s.past].filter((p, i, all) => p !== plan.id && all.indexOf(p) === i).slice(0, PAST_KEPT) };
  });
}
/**
 * What a check of one of them read of its plan's day: kept so the page names its day before the next check. The same list
 * (by reference) when nothing changed, so App doesn't save or render again.
 */
export function readDay(list: AlsoWatched[], planId: string, read: string | null, readTimes: readonly string[], readZone: string | null): AlsoWatched[] {
  let changed = false;
  const next = list.map(s => {
    if (s.planId !== planId) return s;
    // A read that couldn't place the plan (its plan read failed) never forgets what was known of its day; one that did
    // hands the times the plan has now (move-on.ts checkDay), none when none is left on it.
    const sort_date = read ?? s.sort_date, times = read || readTimes.length ? keptTimes(readTimes) : s.times, zone = readZone ?? s.zone;
    const same = s.since === undefined && s.sort_date === sort_date && s.zone === zone && s.times.length === times.length && s.times.every((t, i) => t === times[i]);
    if (same) return s;
    changed = true;
    const { since: _was, ...rest } = s;
    void _was;
    return { ...rest, sort_date, times, zone };
  });
  return changed ? next : list;
}

/** As many plans as native takes at once for one service's delete (it finds older ones by their service type). */
export const MAX_PLANS = 128;
/** As many plans as are forgotten for one stopped service (native answers at most this many). */
export const MAX_FORGOTTEN = 1024;
/** Plan ids, each once, the newest (highest) first, at most `max`. */
export function newestPlans(plans: readonly string[], max = MAX_FORGOTTEN): string[] {
  return [...new Set(plans.filter(p => ID.test(p)))].sort((a, b) => (BigInt(b) > BigInt(a) ? 1 : BigInt(b) < BigInt(a) ? -1 : 0)).slice(0, max);
}
/**
 * A Stop watching whose saved checks weren't all deleted yet: the service, and every plan its saved checks were found to
 * be of. `kept`: it is watched again (the Stop watching was refused, or it was chosen again), so nothing is deleted, but
 * its plans are kept for its next Stop watching, which forgets them all, even those whose files went already.
 */
export interface StopOwed { serviceTypeId: string; plans: string[]; kept?: true }
const OWED_KEY = "ozzie.stop-owed.v1";
/** At most this many noted per church (more than can be watched at once), and this many churches. */
const OWED_PER_CHURCH = MAX_WATCHED * 2, OWED_CHURCHES = 8;
/**
 * The Stop watchings not finished yet, by church (Planning Center's organization id): noted before the delete, dropped
 * only once it is done. Ozzie quit while one waited, or the delete was refused once another church came in: the next
 * time that church is on screen, its saved checks are deleted then (App), so no stopped service keeps them. Ids only;
 * unreadable is none. A note that can't be made room for, or written, is refused (false): the Stop watching then waits.
 */
export function stopsOwed(store: KeyValueStore) {
  // Kept as a list of churches, the one noted longest ago first (an object's numeric keys would sort by id).
  type Church = { organization: string; owed: StopOwed[] };
  // null: the store couldn't be read just now (a store whose reads throw says so): add refuses, keep and drop wait, so
  // no note it couldn't read is lost.
  const read = (): Church[] | null => {
    let raw: string | null;
    try { raw = store.get(OWED_KEY); } catch { return null; }
    try {
      const v = JSON.parse(raw ?? "null") as unknown;
      if (!Array.isArray(v)) return [];
      const seen = new Set<string>();
      return v.flatMap((c: unknown): Church[] => {
        const e = c as { organization?: unknown; owed?: unknown } | null;
        if (!e || typeof e.organization !== "string" || !ID.test(e.organization) || seen.has(e.organization) || !Array.isArray(e.owed)) return [];
        seen.add(e.organization);
        const services = new Set<string>();
        const owed = e.owed.flatMap((o: unknown): StopOwed[] => {
          const n = o as { serviceTypeId?: unknown; plans?: unknown; kept?: unknown } | null;
          if (!n || typeof n.serviceTypeId !== "string" || !ID.test(n.serviceTypeId) || services.has(n.serviceTypeId) || !Array.isArray(n.plans)) return [];
          services.add(n.serviceTypeId);
          const plans = n.plans.filter((p): p is string => typeof p === "string" && ID.test(p)).slice(0, MAX_FORGOTTEN);
          return [n.kept === true ? { serviceTypeId: n.serviceTypeId, plans, kept: true } : { serviceTypeId: n.serviceTypeId, plans }];
        }).slice(0, OWED_PER_CHURCH);
        return owed.length ? [{ organization: e.organization, owed }] : [];
      }).slice(0, OWED_CHURCHES);
    } catch { return []; }
  };
  const write = (all: readonly Church[]) => { store.set(OWED_KEY, JSON.stringify(all.filter(c => c.owed.length))); };
  const find = (organization: string, serviceTypeId: string) => read()?.find(c => c.organization === organization)?.owed.find(o => o.serviceTypeId === serviceTypeId);
  const change = (organization: string, serviceTypeId: string, f: (o: StopOwed) => StopOwed | null) => {
    const all = read();
    const church = all?.find(c => c.organization === organization);
    if (!all || !church?.owed.some(o => o.serviceTypeId === serviceTypeId)) return;
    church.owed = church.owed.flatMap(o => o.serviceTypeId === serviceTypeId ? (f(o) ?? []) : [o]);
    write(all);
  };
  return {
    get(organization: string): StopOwed[] { return ID.test(organization) ? read()?.find(c => c.organization === organization)?.owed ?? [] : []; },
    /**
     * Notes the service's Stop watching as owed, with `plans` and any it was noted with before (kept or owed), newest
     * first; its church becomes the one noted last. Room is made only by letting go of the oldest kept note (a
     * church's, or a whole church whose notes are all kept, the one noted longest ago), never an owed one. True once it
     * reads back as owed.
     */
    add(organization: string, owed: { serviceTypeId: string; plans: readonly string[] }): boolean { return this.addNoted(organization, owed) !== null; },
    /** As `add`, answering every plan it is now noted with, as read back (null: not noted), so no later read is needed. */
    addNoted(organization: string, owed: { serviceTypeId: string; plans: readonly string[] }, again = false): string[] | null {
      if (!ID.test(organization) || !ID.test(owed.serviceTypeId)) return null;
      const all = read();
      if (!all) return null;
      const church = all.find(c => c.organization === organization);
      const before = church?.owed.find(o => o.serviceTypeId === owed.serviceTypeId);
      // `again`: only to a stop still owed (one kept meanwhile, by a read of it, stays kept).
      if (again && (!before || before.kept)) return null;
      const plans = newestPlans([...(before?.plans ?? []), ...owed.plans]);
      const rest = (church?.owed ?? []).filter(o => o.serviceTypeId !== owed.serviceTypeId);
      if (rest.length >= OWED_PER_CHURCH) {
        const k = rest.findIndex(o => o.kept);
        if (k < 0) return null;
        rest.splice(k, 1);
      }
      const others = all.filter(c => c.organization !== organization);
      if (!church && others.length >= OWED_CHURCHES) {
        const idle = others.findIndex(c => c.owed.every(o => o.kept));
        if (idle < 0) return null;
        others.splice(idle, 1);
      }
      write([...others, { organization, owed: [...rest, { serviceTypeId: owed.serviceTypeId, plans }] }]);
      const now = find(organization, owed.serviceTypeId);
      return now && !now.kept && plans.every(p => now.plans.includes(p)) ? [...now.plans] : null;
    },
    /** The service is watched again: nothing of it is deleted, but its plans are kept for its next Stop watching. */
    keep(organization: string, serviceTypeId: string): void {
      if (find(organization, serviceTypeId)?.kept) return;
      change(organization, serviceTypeId, o => ({ ...o, kept: true }));
    },
    /** Its Stop watching is done: every saved check of it went and its plans were forgotten. */
    drop(organization: string, serviceTypeId: string): void { change(organization, serviceTypeId, () => null); },
  };
}

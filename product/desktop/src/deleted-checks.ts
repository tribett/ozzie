// "Delete saved checks" (Settings), a disconnect and a switch away from another system, which delete a church's saved checks,
// take every check of that church read before that moment, wherever it is held: saved, hidden behind another one, of another
// service, or still being read or opened. Another church's stay, and can be opened (Codex review 18, C3 and C5). One rule for all of them
// (Codex review 2, H7 and H8): a check that began before the moment is deleted, so it is never brought to a page, handed to
// a job, or shared with other AI apps or Siri after it. A live one already on screen stays there until the next, unshared.
// For as long as Ozzie runs: the saved copies themselves are deleted natively, so nothing of them is left to a relaunch.
// Once deleted, always deleted (Codex review 3, H1): those held at the moment, those under way then, and any once found
// deleted are kept by which check they are, so a clock put back, and forward again, never brings one back. So is one
// known to be read since, until the next deletion. Only of any other does the clock say.
import { isExample } from "../../../core/src/example.js";

/** What a check says of when it was read and of which church (Planning Center's, another system's, or that one's as a job holds it): together, which check it is, whatever object holds it. */
type Began = { started_at: string; completed_at?: string; organization?: string; system?: string; church?: { id: string } };
export interface DeletedChecks {
  /**
   * The person deleted the saved checks of `churches` now (`checksKey`; none said: every one's). `held`: every check held
   * here at this moment, whichever church it is of: only those churches' are deleted, another's stay (Codex review 18, C3).
   */
  mark(held?: readonly Began[], churches?: readonly string[]): void;
  /** How many times they were deleted: asked before a check is read, and given to `has` when it comes back. */
  count(): number;
  /** Whether a check was deleted; `since`: the count before it was read. Never the fictional example's, which is no one's. */
  has(check: Began, since?: number): boolean;
  /** Whether a church's saved copies were deleted since that count: only then does the copy of a check that ended after go too. */
  copiesWent(church: string, since: number): boolean;
}
/** A church as its saved copies are kept and deleted: by the system they were read from, and its id there. */
export const checksKey = (system: string, church: string): string => JSON.stringify([system, church]);
/** The church a check is of, as `checksKey` says it. Null for one that says none. */
const churchOf = (c: Began): string | null => {
  if (c.organization === undefined) return c.system && c.church ? checksKey(c.system, c.church.id) : null;
  const at = c.organization.indexOf(":");
  return at < 0 ? checksKey("planning-center", c.organization) : checksKey(c.organization.slice(0, at), c.organization.slice(at + 1));
};
export function deletedChecks(clock: () => number = Date.now): DeletedChecks {
  let times = 0;
  /** Each church's last deletion, when and which one it was; EVERY: one of every church's. */
  const EVERY = "", last = new Map<string, { at: number; times: number }>();
  const gone = new Set<string>(), fresh = new Map<string, string | null>();
  const which = (c: Began) => JSON.stringify([churchOf(c), c.started_at, c.completed_at ?? null]);
  /** The deletions a check's church had (any church's, for one that says none). */
  const of = (church: string | null) => church === null ? [...last.values()] : [last.get(church), last.get(EVERY)].flatMap(x => x ?? []);
  return {
    mark(held = [], churches = [EVERY]) {
      const at = clock(), its = (church: string | null) => church === null || churches.includes(EVERY) || churches.includes(church);
      times++;
      for (const church of churches) last.set(church, { at, times });
      for (const [id, church] of fresh) if (its(church)) fresh.delete(id);
      for (const c of held) if (!isExample(c) && its(churchOf(c))) gone.add(which(c));
    },
    count: () => times,
    copiesWent: (church, since) => (last.get(church)?.times ?? 0) > since,
    has(check, since) {
      const church = churchOf(check), its = of(church);
      if (!its.length || isExample(check)) return false;
      const id = which(check);
      if (gone.has(id)) return true;
      // Deleted while it was being read: whatever the clock says, before or after a correction of it (Codex review 4, H1).
      if (since !== undefined && its.some(d => d.times > since)) { gone.add(id); return true; }
      if (since !== undefined) fresh.set(id, church);
      if (fresh.has(id)) return false;
      // This device's clock put back since: the moment moves with it, and a check from after now is one from before.
      const now = clock(), began = Date.parse(check.started_at);
      for (const d of its) d.at = Math.min(d.at, now);
      const deleted = !(began > Math.max(...its.map(d => d.at)) && began <= now);
      if (deleted) gone.add(id);
      return deleted;
    },
  };
}

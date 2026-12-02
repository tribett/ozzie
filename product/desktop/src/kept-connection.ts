// A Planning Center sign-in that ends without connecting (cancelled, expired, refused in the browser) while a church is in
// use puts that church back in use from its saved sign-in, not checked again yet, and keeps how the attempt ended
// (native connections.rs `abandoned`, `last_attempt`). Native reads run only on a checked connection (main.rs
// `session_auth`), so until something checked it every read was refused as not connected: Settings' list of services
// said "Connect Planning Center first" beside its Connected line until "Check the connection" was pressed (issue 72,
// the same in 0.13.0). App now checks it once, as that button does, and Settings keep saying how the attempt ended
// through that check, which native clears it on.
import { parseInUse, type ConnectionStatus } from "./connection.js";

/** The church native put back in use after an attempt that didn't connect, while its saved sign-in isn't checked yet. */
const backInUse = (status: ConnectionStatus | null): string | null =>
  status?.state === "stored-unchecked" && status.last_attempt && parseInUse(status.in_use)?.organization === status.organization ? status.organization : null;
/** The attempt ended on this Mac's Keychain, locked or refusing Ozzie: checking again by itself would meet the same, so
 *  that is left to "Check the connection" (review of issue 72, L2). */
const keychainEnded = (attempt: ConnectionStatus): boolean => {
  const problem: unknown = attempt.problem;
  if (problem === null || typeof problem !== "object" || !Object.hasOwn(problem, "store")) return false;
  const store = (problem as { store?: unknown }).store;
  return store === "locked" || store === "denied";
};
/**
 * The church Ozzie checks once (the same check as "Check the connection"): put back in use after an attempt that didn't
 * connect, its saved sign-in not checked yet, unless the attempt ended on the Keychain. Null otherwise.
 */
export function keptUnchecked(status: ConnectionStatus | null): string | null {
  const organization = backInUse(status);
  return organization && status?.last_attempt && !keychainEnded(status.last_attempt) ? organization : null;
}

/** How the last attempt ended, for the church put back in use after it; `checkedAt`: the check that first confirmed it since. */
export interface HeldAttempt { organization: string; attempt: ConnectionStatus; checkedAt?: number | null | undefined }
/**
 * Follows native's status: how an attempt ended while native says so, then kept through Ozzie's check of that church's
 * saved sign-in and while it stays connected from that check. Dropped when a new sign-in starts, the church is
 * disconnected or another is in use, the check didn't confirm it (it then says why itself), the next check after it
 * succeeds, or Settings is left (`onSettings` false; review of issue 72, L3).
 */
export function holdAttempt(held: HeldAttempt | null, status: ConnectionStatus | null, onSettings = true): HeldAttempt | null {
  if (!status) return held;
  if (status.last_attempt) {
    const organization = backInUse(status) ?? (status.state === "connected" ? status.organization : null);
    return organization ? { organization, attempt: status.last_attempt } : null;
  }
  if (!onSettings || !held) return null;
  // The check under way: a new sign-in is "waiting" in the browser first, which drops it.
  if (status.state === "checking") return held;
  if (status.organization !== held.organization) return null;
  if (status.state === "stored-unchecked") return held;
  if (status.state !== "connected") return null;
  const at = status.checked_at_ms ?? null;
  if (held.checkedAt === undefined) return { ...held, checkedAt: at };
  return held.checkedAt === at ? held : null;
}
/** The status Settings show: once that check confirmed the church, with how the attempt before it ended. */
export function withHeldAttempt(status: ConnectionStatus | null, held: HeldAttempt | null): ConnectionStatus | null {
  if (!status || !held || status.last_attempt || status.state !== "connected" || status.organization !== held.organization) return status;
  return { ...status, last_attempt: held.attempt };
}

// Why a check of Planning Center couldn't finish, in fixed local words (never native error text): Keeping watch's
// "couldn't finish" line and the service page's. Pure, so a check while Ozzie is closed (engine/closed-run.ts) words a
// failure exactly as the page does.
import { promise } from "./promises.js";
import { onPhone } from "./phone.js";
import { onThisPhone, thisDevice } from "./phone-words.js";

/** What comes after a sign-in that wasn't renewed, for each cause (`notRenewed`). */
export interface NotRenewedNext { again: string; reached: string; locked: string; denied: string; unavailable: string; later: string }
/**
 * A read found Ozzie's sign-in to Planning Center needed renewing (its access lasts about two hours: running out by
 * Ozzie's clock, or already refused by Planning Center) and couldn't renew it first, so nothing was read (native main.rs
 * `renewed_auth`, core `renewal_error`), with `what` happened instead and `next`, for each cause:
 *  - `invalid-credentials`: only a new sign-in mends it (refused, nothing to renew with, another church, a write the
 *    Keychain refused after Planning Center renewed).
 *  - `provider-failure`: Planning Center didn't renew it just now (no answer, a 429 or a 5xx); the next check tries again.
 *  - The Keychain, before Planning Center was asked: `locked` comes right by itself and the next check tries again;
 *    `denied` and `store-unavailable` leave the connection failed for the leader to act on (review N, 4).
 *  - Anything else (a sign-in or Disconnect under way, a cancel): not just now.
 */
export function notRenewed(known: string, what: string, next: NotRenewedNext): string {
  const lead = "Ozzie's sign-in to Planning Center needed renewing";
  if (known.includes("invalid-credentials") || known.includes("missing-credentials")) return `${lead} and couldn't be renewed, ${what}. ${next.again}`;
  if (known.includes('"provider-failure"')) return `${lead}, and Planning Center didn't renew it just now, ${what}. ${next.reached}`;
  // On a phone its own secure storage (mobile-basics.md section 2; issue 76). Its refusals' next steps say "in a moment",
  // not "unlock": the phone is unlocked while Ozzie is open (phone-words.ts PHONE_STORE_AGAIN).
  const store = onPhone() ? `${thisDevice()}'s secure storage` : "this Mac's credential storage";
  if (known.includes('"locked"')) return `${lead}, and ${store} was locked, ${what}. ${next.locked}`;
  if (known.includes('"denied"')) return `${lead}, and ${thisDevice()} didn't let Ozzie use it, ${what}. ${next.denied}`;
  if (known.includes('"store-unavailable"')) return `${lead}, and ${store} couldn't be read, ${what}. ${next.unavailable}`;
  return `${lead} and couldn't be renewed just now, ${what}. ${next.later}`;
}

/**
 * Planning Center refused a read (native "denied": its 401 or 403, which native code doesn't tell apart). Ozzie always
 * asks for Services at sign-in, so what is left is one of two causes it can't tell apart from here: the login signed in
 * with can't see that service type, or that sign-in is no longer accepted (audit item 5). Said as "one of these", with
 * who can give access and the next step.
 */
export const REFUSED = {
  summary: "Planning Center didn't let Ozzie read this service's plan.",
  either: "It's one of these, and Ozzie can't tell which from here:",
  login: "The Planning Center account you signed in with can't see this service's plans. A Planning Center administrator at your church can give that account access to it in Planning Center Services.",
  signIn: "That sign-in is no longer accepted. Connecting again fixes this.",
  next: "Then connect again, or choose a service this account can see.",
  signInButton: "Open Settings to connect again",
  chooseButton: "Open Settings to choose another service",
} as const;
/**
 * "Copy a message for your administrator", beside each refusal above that says an administrator can give access
 * (walk-through, 2026-11-18): what Ozzie is, what it may change (promises.ts `request`), the permission it needs and where it's changed, with no
 * name, church, service or number in it. The permission and the way to it are Planning Center's own (its help page
 * "Permissions in Services", read 2026-11-18): Viewer is the lowest level that sees plans the person isn't scheduled
 * on, and an administrator sets it in Services under People, the person, Actions, Manage permissions, then Update.
 */
/** A refused check in one line (the service page's other form, and Keeping watch), with its copy button. */
export const CHECK_REFUSED = `${REFUSED.summary} Either the account you signed in with can't see this service's plans, or that sign-in is no longer accepted. A Planning Center administrator at your church can give your account access; then connect again under Settings, or choose another service.`;
/** A connected church Planning Center couldn't confirm (organization diagnostics), said by what it is, never an id. */
export const ORGANIZATION_UNCONFIRMED = "Ozzie couldn't confirm which church this Planning Center sign-in is for, so nothing was read.";

/** Fixed local copy only. Native error text is never rendered. */
export function sundayProblem(error: unknown): string {
  const known = JSON.stringify(error) ?? "";
  if (known.includes("sign-in-not-renewed")) {
    return notRenewed(known, "so nothing was read", { again: "Connect again in Settings.", reached: "Ozzie tries again at the next check.",
      locked: "Ozzie tries again at the next check.", denied: onPhone() ? onThisPhone("Check again in a moment. If it keeps happening, restart your phone, then check again.") : "Allow access when macOS asks, then check again.",
      unavailable: "Check again in a moment; if it keeps happening, connect again in Settings.", later: "Try again in a moment, or connect again in Settings." });
  }
  // Checking the saved sign-in before the check found none Ozzie can use (refused, or nothing to renew with).
  if (known.includes('"invalid-token"')) return "Ozzie has no sign-in to Planning Center it can use, so nothing was read. Connect again in Settings.";
  if (known.includes("not-connected") || known.includes("missing-credentials") || known.includes("invalid-credentials")) return `Connect Planning Center first. ${promise("connectAnd")}`;
  if (known.includes("rate-limited")) return "Planning Center asked Ozzie to slow down. Wait a minute, then check again, or show the last saved check.";
  if (known.includes("denied")) return CHECK_REFUSED;
  if (known.includes("organization")) return ORGANIZATION_UNCONFIRMED;
  return "Planning Center couldn't be checked just now. You can show the last saved check instead.";
}

// Issue 72: a sign-in that ended without connecting (cancelled, expired, refused) while a church was in use. Native puts
// that church back in use from its saved sign-in, not checked again yet, and keeps how the attempt ended; App checks it
// once, and Settings keep saying how the attempt ended through that check. Fixed statuses only.
import { describe, expect, it } from "vitest";
import { holdAttempt, keptUnchecked, withHeldAttempt, type HeldAttempt } from "../src/kept-connection.js";
import type { ConnectionStatus } from "../src/connection.js";

const ORG = "1001";
const IN_USE = { organization: ORG, client_id: "", name: "Fictional Grace Church" };
const ATTEMPTS = {
  expired: { state: "expired", organization: "", checked_at_ms: null, source: "", problem: "expired" },
  cancelled: { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: null },
  denied: { state: "cancelled", organization: "", checked_at_ms: null, source: "", problem: "denied" },
  failed: { state: "failed", organization: "", checked_at_ms: null, source: "", problem: "provider-failure" },
} satisfies Record<string, ConnectionStatus>;
const status = (state: ConnectionStatus["state"], more: Partial<ConnectionStatus> = {}): ConnectionStatus =>
  ({ state, organization: ORG, checked_at_ms: state === "connected" ? 1_763_650_800_000 : null, source: "Planning Center /oauth/userinfo", problem: null, ...more });
/** Native after the attempt ended: the church back in use, its saved sign-in not checked again yet. */
const putBack = (attempt: ConnectionStatus) => status("stored-unchecked", { in_use: IN_USE, last_attempt: attempt, revision: 7 });
const checked = status("connected", { in_use: IN_USE, revision: 8 });

describe("keptUnchecked: the church Ozzie checks once after an attempt that didn't connect", () => {
  for (const [ended, attempt] of Object.entries(ATTEMPTS)) {
    it(`${ended}: the church put back in use`, () => expect(keptUnchecked(putBack(attempt))).toBe(ORG));
  }
  it("nothing to check once it is checked, before any attempt, or while a sign-in is under way", () => {
    expect(keptUnchecked(null)).toBeNull();
    expect(keptUnchecked(checked)).toBeNull();
    expect(keptUnchecked({ ...checked, last_attempt: ATTEMPTS.expired })).toBeNull();
    // A saved sign-in not checked yet with no attempt before it (a switch question's church, a launch): not this rule.
    expect(keptUnchecked(status("stored-unchecked", { in_use: IN_USE }))).toBeNull();
    expect(keptUnchecked(status("waiting", { in_use: IN_USE }))).toBeNull();
    expect(keptUnchecked(status("checking"))).toBeNull();
  });
  it("not after an attempt that ended on this Mac's Keychain, locked or refusing Ozzie: left to Check the connection (review L2)", () => {
    for (const store of ["locked", "denied"]) {
      expect(keptUnchecked(putBack({ state: "failed", organization: "", checked_at_ms: null, source: "", problem: { store } } as unknown as ConnectionStatus)), store).toBeNull();
    }
    // The Keychain being unavailable, or Planning Center's own refusal, still get the check.
    expect(keptUnchecked(putBack({ state: "failed", organization: "", checked_at_ms: null, source: "", problem: { store: "unavailable" } } as unknown as ConnectionStatus))).toBe(ORG);
    expect(keptUnchecked(putBack(ATTEMPTS.denied))).toBe(ORG);
  });
  it("only when native names that church in use", () => {
    expect(keptUnchecked(status("stored-unchecked", { last_attempt: ATTEMPTS.expired }))).toBeNull();
    expect(keptUnchecked({ ...putBack(ATTEMPTS.expired), in_use: { ...IN_USE, organization: "2002" } })).toBeNull();
  });
});

describe("holdAttempt and withHeldAttempt: how the attempt ended, through that check", () => {
  /** Statuses in the order the page reads them; what Settings are shown at the end. */
  const follow = (...statuses: (ConnectionStatus | null)[]) => {
    let held: HeldAttempt | null = null;
    for (const s of statuses) held = holdAttempt(held, s);
    return { held, shown: withHeldAttempt(statuses.at(-1) ?? null, held) };
  };
  for (const [ended, attempt] of Object.entries(ATTEMPTS)) {
    it(`${ended}: once checked, Settings show the church connected with how the attempt ended`, () => {
      const { shown } = follow(checked, status("waiting"), putBack(attempt), status("checking"), checked);
      expect(shown).toEqual({ ...checked, last_attempt: attempt });
      // A status read the page couldn't get keeps it.
      expect(follow(checked, status("waiting"), putBack(attempt), null, checked).shown).toEqual({ ...checked, last_attempt: attempt });
    });
  }
  it("native's own word is shown as it is while it has one", () => {
    const back = putBack(ATTEMPTS.expired);
    expect(follow(back).shown).toBe(back);
  });
  it("dropped when a new sign-in starts, the church is disconnected or another is in use, or the check didn't confirm it", () => {
    const attempt = ATTEMPTS.expired;
    expect(follow(putBack(attempt), checked, status("waiting"), checked).shown).toEqual(checked);
    expect(follow(putBack(attempt), status("disconnected"), checked).shown).toEqual(checked);
    expect(follow(putBack(attempt), status("connected", { organization: "2002" })).held).toBeNull();
    // The check failed: its own status says why, and nothing says the church is still in use.
    const failed = status("failed", { problem: "invalid-credentials" });
    expect(follow(putBack(attempt), status("checking"), failed)).toEqual({ held: null, shown: failed });
  });
  it("dropped after the next check that succeeds, and once Settings is left (review L3)", () => {
    const attempt = ATTEMPTS.expired;
    const later = { ...checked, checked_at_ms: checked.checked_at_ms! + 3_600_000, revision: 9 };
    expect(follow(putBack(attempt), checked, checked).held).toMatchObject({ organization: ORG, attempt });
    expect(follow(putBack(attempt), checked, later)).toEqual({ held: null, shown: later });
    let held: HeldAttempt | null = holdAttempt(holdAttempt(null, putBack(attempt)), checked);
    expect(held).not.toBeNull();
    held = holdAttempt(held, checked, false);
    expect(held).toBeNull();
    expect(holdAttempt(held, checked)).toBeNull();
    // Native's own word is followed wherever the page is.
    expect(holdAttempt(null, putBack(attempt), false)).toEqual({ organization: ORG, attempt });
  });
  it("nothing is added without an attempt, or to a status that isn't connected", () => {
    expect(withHeldAttempt(checked, null)).toBe(checked);
    expect(withHeldAttempt(null, { organization: ORG, attempt: ATTEMPTS.expired })).toBeNull();
    const checking = status("checking");
    expect(withHeldAttempt(checking, { organization: ORG, attempt: ATTEMPTS.expired })).toBe(checking);
  });
});

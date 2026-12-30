// What a B1 Church or Breeze check is compared by (core/src/church-systems/changes.ts): two reads of the same facts
// compare as the same, whenever each ran and whatever order the system listed things in; a real change is told by
// person id, never by name. Fictional captures only.
import { describe, expect, it } from "vitest";
import { buildSystemBrief } from "../../src/church-systems/brief.js";
import { recordSystemCheck, steadyBrief, systemServing } from "../../src/church-systems/changes.js";
import type { SystemCapture } from "../../src/church-systems/types.js";
import { changeStillHolds, compareSundayCheck, describeChange, type SundayCheckRecord } from "../../src/sunday-changes.js";
import { b1Capture, breezeCapture, NOW, readsOf, B1_READS } from "./fixtures.js";

const built = (c: SystemCapture, now = NOW) => {
  const b = buildSystemBrief(c, { confirmedZone: c.church.time_zone }, now);
  if (!b.ok) throw new Error(b.reason);
  return b.brief;
};
const record = (c: SystemCapture, now = NOW) => recordSystemCheck(c, built(c, now));
/** A record apart from when its check finished, as the schedule compares two (proactive.ts `sameFacts`). */
const facts = (r: SundayCheckRecord) => JSON.stringify({ ...r, completed_at: "" });
/** What a brief shows, apart from when anything was read (proactive.ts `shownPrint` leaves these out). */
const READ_TIMES = new Set(["id", "why", "source", "checked_at", "check_time", "valid_until", "evaluated_at", "stale", "role_facts"]);
const shown = (c: SystemCapture, now = NOW) => JSON.stringify(steadyBrief(built(c, now)).findings, (k, v: unknown) => READ_TIMES.has(k) ? undefined : v);
const reversed = <T>(list: readonly T[]) => [...list].reverse();

const later = (t: string) => new Date(Date.parse(t) + 3_600_000).toISOString().replace(/\.000Z$/u, "Z");
/** The same capture read an hour later: when it started and finished and when each read ran. */
const anHourLater = (c: SystemCapture): SystemCapture => ({
  ...c, started_at: later(c.started_at), completed_at: later(c.completed_at), reads: c.reads.map(r => ({ ...r, checked_at: later(r.checked_at) })),
});
/** The same facts read again an hour later, every list in the other order. */
function readAgain(c: SystemCapture): SystemCapture {
  return {
    ...anHourLater(c),
    reads: reversed(anHourLater(c).reads),
    positions: reversed(c.positions), assignments: reversed(c.assignments), team_members: reversed(c.team_members),
    ...(c.blockouts ? { blockouts: reversed(c.blockouts) } : {}), ...(c.busy ? { busy: reversed(c.busy) } : {}),
    names: Object.fromEntries(reversed(Object.entries(c.names))), labels: Object.fromEntries(reversed(Object.entries(c.labels))),
  };
}
const LATER = "2026-11-20T16:10:00Z";

describe("a B1 Church or Breeze check, as the schedule compares it", () => {
  it("is the same for the same facts read again: when each read ran and the order of every list don't count", () => {
    for (const first of [b1Capture(), breezeCapture()]) {
      const again = readAgain(first);
      expect(again.completed_at).not.toBe(first.completed_at);
      const [a, b] = [record(first), record(again, LATER)];
      expect(b.completed_at).toBe(again.completed_at);
      expect(facts(b)).toBe(facts(a));
      expect(shown(again, LATER)).toBe(shown(first));
      // Compared, nothing changed.
      const { changes } = compareSundayCheck({ latest: a, known: a }, b, { now: LATER, urgentWithinHours: 48 });
      expect(changes).toEqual([]);
    }
  });

  it("is the same when someone blocked out for two roles, or busy twice, is listed in another order", () => {
    // Rowan says yes to Vocals and to Guitar while blocked out all weekend; Bram, who could help, is on two other plans.
    const base = b1Capture({
      assignments: [...b1Capture().assignments, { id: "ASN-rowan2", position_id: "POS-guitar", person_id: "PER-rowan", status: "accepted", asked: true }],
      blockouts: [...b1Capture().blockouts!, { person_id: "PER-rowan", starts_at: "2026-11-21T00:00:00-06:00", ends_at: "2026-11-23T00:00:00-06:00" }],
      busy: [...b1Capture().busy!, { person_id: "PER-bram", starts_at: "2026-11-22T08:00:00-06:00", ends_at: "2026-11-22T10:00:00-06:00", answer: "unconfirmed" },
        { person_id: "PER-bram", starts_at: "2026-11-22T09:15:00-06:00", ends_at: "2026-11-22T09:45:00-06:00", answer: "accepted" }],
    });
    const again = readAgain(base);
    expect(facts(record(again, LATER))).toBe(facts(record(base)));
    expect(shown(again, LATER)).toBe(shown(base));
    // The blockout card names its roles in one order, the first as its role.
    const blockout = built(base).findings.find(f => f.kind === "blockout" && f.person_id === "PER-rowan")!;
    expect(blockout.serving!.map(s => s.name)).toEqual(["Guitar", "Vocals"]);
    expect(blockout.position!.name).toBe("Guitar");
  });

  it("is of the church and service it read: `<system>:<church id>` and the system's own service id", () => {
    expect(record(b1Capture())).toMatchObject({ organization: "b1:CHU0000cedar", plan_id: "PLA0000nov22", fully_read: true });
    expect(record(breezeCapture())).toMatchObject({ organization: "breeze:juniperstreet", plan_id: "88120031" });
  });

  it("tells a volunteer who said yes and now says no, by person id only, in the system's own words", () => {
    const first = b1Capture();
    const declined = { ...anHourLater(first), assignments: first.assignments.map(a => a.id === "ASN-rowan" ? { ...a, status: "declined" as const } : a) };
    const a = record(first), b = record(declined, LATER);
    const { changes } = compareSundayCheck({ latest: a, known: a }, b, { now: LATER, urgentWithinHours: 48 });
    const kinds = changes.map(c => c.kind);
    expect(kinds).toContain("confirmed-declined");
    expect(kinds).toContain("need-increased");
    const declinedChange = changes.find(c => c.kind === "confirmed-declined")!;
    expect(declinedChange).toMatchObject({ id: "confirmed-declined:ASN-rowan", person_id: "PER-rowan", position: "Vocals", team_id: "GRP-worship", effect: "worse" });
    // Inside the church's window before the service, with Vocals open: urgent.
    expect(declinedChange.urgency).toBe("urgent");
    // Nothing a change carries is a name; the name is resolved on this Mac only when it is shown.
    expect(JSON.stringify(changes)).not.toMatch(/Fictional/u);
    expect(describeChange(declinedChange, id => first.names[id], undefined, "B1 Church")).toBe("Rowan Fictional declined Vocals after confirming.");
    const filled = changes.find(c => c.kind === "need-increased")!;
    expect(describeChange(filled, () => undefined, undefined, "B1 Church")).toBe("Vocals now needs 2 more people, up from 1.");
  });

  it("says a role is filled, and a read that didn't complete, in the system's own name", () => {
    // Breeze's own answers (no response, declined, accepted) as Ozzie keeps them: Linden said yes to Usher, which needed one.
    const first = breezeCapture({ assignments: [
      { id: "71001", position_id: "9627", person_id: "157801", status: "accepted", asked: null },
      { id: "71002", position_id: "9628", person_id: "157802", status: "declined", asked: null }] });
    const filled = { ...anHourLater(first), assignments: first.assignments.map(a => a.id === "71002" ? { ...a, status: "accepted" as const } : a) };
    const a = record(first), b = record(filled, LATER);
    const { changes } = compareSundayCheck({ latest: a, known: a }, b, { now: LATER, urgentWithinHours: 48 });
    const done = changes.find(c => c.kind === "need-filled")!;
    expect(describeChange(done, () => undefined, undefined, "Breeze")).toBe("Usher no longer needs anyone, by Breeze's numbers.");
    expect(describeChange({ id: "coverage-unverified", kind: "coverage-unverified", effect: "worse", urgency: "attention", failed_reads: 2 }, () => undefined, undefined, "Breeze"))
      .toBe("Some coverage couldn't be verified: 2 Breeze reads didn't complete.");
    expect(describeChange({ id: "coverage-verified", kind: "coverage-verified", effect: "better", urgency: "none" }, () => undefined, undefined, "Breeze"))
      .toBe("Every Breeze read completed again.");
    // Planning Center's own words are unchanged.
    expect(describeChange(done, () => undefined)).toBe("Usher no longer has an open request in Planning Center.");
  });

  it("reads nobody as gone when who is scheduled, or the roles, couldn't be read whole", () => {
    const first = b1Capture();
    for (const word of ["b1.assignments", "b1.positions"]) {
      const broken = { ...anHourLater(first), reads: anHourLater({ ...first, reads: readsOf(B1_READS, { [word]: "timeout" }) }).reads, assignments: [] };
      expect(systemServing(broken)).toBeNull();
      const a = record(first), b = record(broken, LATER);
      const { changes } = compareSundayCheck({ latest: a, known: a }, b, { now: LATER, urgentWithinHours: 48 });
      expect(changes.map(c => c.kind)).not.toContain("confirmed-removed");
      expect(changes.map(c => c.kind)).not.toContain("confirmed-declined");
    }
  });

  it("keeps each answer in the comparison's closed words, by the system's own assignment ids", () => {
    expect(systemServing(b1Capture())).toEqual([
      { assignment_id: "ASN-lark", team_id: "GRP-hosp", position: "Greeter", person_id: "PER-lark", status: "U" },
      { assignment_id: "ASN-rowan", team_id: "GRP-worship", position: "Vocals", person_id: "PER-rowan", status: "C" },
      { assignment_id: "ASN-tamsin", team_id: "GRP-worship", position: "Vocals", person_id: "PER-tamsin", status: "D" },
    ]);
    // Breeze: no team tied to a role, and an answer it doesn't give is neither yes nor no.
    expect(systemServing(breezeCapture())?.map(s => [s.team_id, s.status])).toEqual([["?", "other"], ["?", "other"]]);
  });
});

describe("a volunteer's own opening, by its role's id and time (Codex review 16, #8)", () => {
  const NINE = { starts_at: "2026-11-22T09:00:00-06:00", ends_at: "2026-11-22T10:00:00-06:00" }, ELEVEN = { starts_at: "2026-11-22T11:00:00-06:00", ends_at: "2026-11-22T12:00:00-06:00" };
  const AT_830 = "2026-11-22T14:30:00Z", base = b1Capture();
  /** Two services on one plan: Greeter at 9:00 full; one volunteer said yes, then (`answer`) no, to `at`'s role. */
  const plan = (answer: "accepted" | "declined" | null, at: "11:00" | "9:00" = "11:00", second = "Usher"): SystemCapture => ({
    ...base, service: { ...base.service!, starts_at: NINE.starts_at, ends_at: ELEVEN.ends_at, times: 2 },
    positions: [{ id: "POS-greeter", team_id: "GRP-hosp", needed: 1, time: { ...NINE } }, { id: "POS-second", team_id: "GRP-hosp", needed: 1, time: { ...ELEVEN } }],
    labels: { ...base.labels, "position:POS-second": second },
    assignments: [{ id: "ASN-other", position_id: at === "11:00" ? "POS-greeter" : "POS-second", person_id: "PER-lark", status: "accepted", asked: true },
      ...(answer ? [{ id: "ASN-tamsin", position_id: at === "11:00" ? "POS-second" : "POS-greeter", person_id: "PER-tamsin", status: answer, asked: true }] : [])],
  } as SystemCapture);
  const told = (a: SundayCheckRecord, b: SundayCheckRecord, hours: number) => compareSundayCheck({ latest: a, known: a }, b, { now: AT_830, urgentWithinHours: hours }).changes
    .filter(c => c.effect === "worse").map(c => [c.kind, c.urgency, c.service_starts_at]);

  it("a volunteer at 11:00 who declines at 8:30 is never said to be missing from the 9:00 service, nor urgent an hour ahead of it", () => {
    for (const [answer, kind] of [["declined", "confirmed-declined"], [null, "confirmed-removed"]] as const) for (const second of ["Usher", "Greeter"]) {
      const a = record(plan("accepted", "11:00", second)), b = record(plan(answer, "11:00", second));
      expect(told(a, b, 1), `${kind} ${second}`).toEqual([[kind, "attention", ELEVEN.starts_at], ["need-opened", "attention", ELEVEN.starts_at]]);
      expect(told(a, b, 3), `${kind} ${second}`).toEqual([[kind, "urgent", ELEVEN.starts_at], ["need-opened", "urgent", ELEVEN.starts_at]]);
      // The 9:00 service's own volunteer is still urgent, an hour ahead (two roles of one name are compared as one, at the last's time, as in 0.18.1: Codex review 24).
      if (second === "Usher") expect(told(record(plan("accepted", "9:00", second)), record(plan(answer, "9:00", second)), 1), `${kind} ${second}`).toEqual([[kind, "urgent", NINE.starts_at], ["need-opened", "urgent", NINE.starts_at]]);
    }
  });
});

describe("two roles of one name on one team are compared as one, as in 0.18.1 (Codex review 24)", () => {
  const NINE = { starts_at: "2026-11-22T09:00:00-06:00", ends_at: "2026-11-22T10:00:00-06:00" }, ELEVEN = { starts_at: "2026-11-22T11:00:00-06:00", ends_at: "2026-11-22T12:00:00-06:00" };
  const base = b1Capture(), OPTIONS = { now: "2026-11-22T14:30:00Z", urgentWithinHours: 48 };
  /** Greeter twice on one team, each with how many it needs. */
  const twice = (first: number, second: number): SystemCapture => ({
    ...base, service: { ...base.service!, starts_at: NINE.starts_at, ends_at: ELEVEN.ends_at, times: 2 }, assignments: [],
    positions: [first, second].map((needed, i) => ({ id: `POS-${i}`, team_id: "GRP-hosp", needed, time: { ...[NINE, ELEVEN][i]! } })),
    labels: { ...base.labels, "position:POS-0": "Greeter", "position:POS-1": "Greeter" },
  } as SystemCapture);

  it("the last one's number is what is told: each one's own card is on Services and Today", () => {
    const told = (a: SystemCapture, b: SystemCapture) => { const was = record(a); return compareSundayCheck({ latest: was, known: was }, record(b), OPTIONS).changes.map(c => [c.kind, c.from, c.to, c.service_starts_at]); };
    expect(built(twice(1, 1)).findings.filter(f => f.kind === "needs-people")).toHaveLength(2);
    expect(told(twice(1, 1), twice(1, 2))).toEqual([["need-increased", 1, 2, ELEVEN.starts_at]]);
    expect(told(twice(1, 1), twice(2, 1))).toEqual([]);
  });
  it("someone taken off one is told though they are on the other still, and it waits as told (Codex review 20, #6)", () => {
    const ONE = "PER-rowan", breeze = { ...breezeCapture(), positions: [], assignments: [] } as SystemCapture;
    for (const base of [twice(0, 0), { ...twice(0, 0), system: "breeze", church: breeze.church, reads: breeze.reads } as SystemCapture]) for (const status of ["accepted", "unconfirmed"]) {
      const on = (...ids: string[]) => ({ ...base, assignments: ids.map(id => ({ id, position_id: id.includes("nine") ? "POS-0" : "POS-1", person_id: ONE, status, asked: true })) }) as SystemCapture;
      const was = record(on("ASN-nine", "ASN-eleven")), first = compareSundayCheck({ latest: was, known: was }, record(on("ASN-eleven")), OPTIONS), told = first.changes.filter(c => c.person_id);
      expect(told.map(c => [c.id, c.service_starts_at]), base.system).toEqual([[`${status === "accepted" ? "confirmed" : "pending"}-removed:ASN-nine`, status === "accepted" ? base.service!.starts_at : undefined]]);
      if (status === "accepted") expect(changeStillHolds(told[0]!, first.memory), base.system).toBe(true);
      // Nobody left: nothing is told.
      expect(compareSundayCheck({ latest: was, known: was }, record(on("ASN-nine", "ASN-eleven")), OPTIONS).changes, base.system).toEqual([]);
    }
  });
});

describe("what changed goes by 0.18.1's own rules, for B1 Church and Breeze too (Codex review 24)", () => {
  const NINE = { starts_at: "2026-11-22T09:00:00-06:00", ends_at: "2026-11-22T10:00:00-06:00" }, ELEVEN = { starts_at: "2026-11-22T11:00:00-06:00", ends_at: "2026-11-22T12:00:00-06:00" };
  const base = b1Capture();
  it("a team that starts serving at a second time keeps its loss urgent, by the plan's start where its role has no one time (Codex review 24, #2)", () => {
    // (Guitar is needed at 9 alone, then its team serves at 11 too, so its role is at no one time; Host stays at 11.)
    const plan = (guitar: boolean): SystemCapture => ({
      ...base, service: { ...base.service!, starts_at: NINE.starts_at, ends_at: ELEVEN.ends_at, times: 2 },
      positions: [{ id: "POS-guitar", team_id: "GRP-worship", needed: 1, time: guitar ? { ...NINE } : null }, { id: "POS-host", team_id: "GRP-hosp", needed: 1, time: { ...ELEVEN } }],
      labels: { ...base.labels, "position:POS-guitar": "Guitar", "position:POS-host": "Host" },
      assignments: [...(guitar ? [{ id: "ASN-guitar", position_id: "POS-guitar", person_id: "PER-rowan", status: "accepted", asked: true }] : []), { id: "ASN-host", position_id: "POS-host", person_id: "PER-lark", status: "accepted", asked: true }],
    } as SystemCapture);
    const was = record(plan(true)), changes = compareSundayCheck({ latest: was, known: was }, record(plan(false)), { now: "2026-11-22T14:30:00Z", urgentWithinHours: 1 }).changes;
    expect(changes.filter(c => c.effect === "worse" && c.position === "Guitar").map(c => [c.kind, c.urgency, c.service_starts_at])).toEqual([["confirmed-removed", "urgent", NINE.starts_at], ["need-opened", "urgent", NINE.starts_at]]);
  });
});

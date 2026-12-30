// "Skip it" on a phone (owner decision 2026-12-09, issue 76): a skip holds while the finding's facts are as they were, and
// a change of any of them brings it back for good; each church's and each plan's skips are their own; it is kept by ids, a
// date and a print, never a name; and nothing that sends anything can reach it. Fictional data only.
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { shownPrint } from "../src/check-digest.js";
import { checkedWhole, memoryOnly, skipChurch, skipMemory, skipOf, skippedKeys, skipPrint, type Skip } from "../src/phone-skips.js";
import { buildSundayBrief, type Finding, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { nov22Capture, nov22LaterCapture, PEOPLE, TEAMS, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import type { SundayCapture, SundayRead } from "../../../core/src/sunday-capture.js";
import { answerText, phoneLimit } from "../src/phone-today.js";
import { checkLimit } from "../src/sunday-page.js";
import { MANY_SERVICES, mergeParts } from "../src/services-merge.js";
import { buildSystemBrief } from "../../../core/src/church-systems/brief.js";
import { b1Capture, NOW } from "../../../core/test/church-systems/fixtures.js";
import { wednesdayCapture } from "../../../core/test/fixtures/service-days/wednesday.js";
import { ALL, imports, names as namesCommand, NATIVE_COMMANDS, OFF_THE_PAGE_APIS, reach, source } from "../../../core/test/stays-on-this-mac-imports.js";

const rules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const live = (capture: SundayCapture = nov22Capture()): SundayBrief => ({ ...buildSundayBrief(capture, rules, capture.completed_at), mode: "live" });
const AT = "2026-11-20T15:05:00.000Z";
const CHURCH = skipChurch("live", "1001");
const NAMES = Object.values(nov22Capture().names);
const role = (b: SundayBrief, name: string) => b.findings.find(f => f.kind === "needs-people" && f.position!.name === name)!;
const today = () => "2026-11-20";
/** A store that shows what is written to it. */
const store = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); }, m }; };
/** The same finding with one fact changed. */
const changed = (f: Finding, change: Partial<Finding>): Finding => ({ ...structuredClone(f), ...change });

describe("a finding's print: its facts, never when they were read", () => {
  const brief = live();
  const greeter = role(brief, "Greeter");

  it("is the same for the same facts read again later, in another order", () => {
    const later = live(nov22LaterCapture());
    // Greeter is untouched two hours later: same print, though every read's time and the check's are new.
    expect(skipPrint(role(later, "Greeter"), later.plan.id)).toBe(skipPrint(greeter, brief.plan.id));
    // Read again with its lists in another order, another row id and another read time: the same facts.
    const shuffled = changed(greeter, { id: "need:other-row", checked_at: "2026-11-20T18:00:00Z",
      people: { suggestions: [...greeter.people!.suggestions].reverse(), conflicts: [...greeter.people!.conflicts].reverse(),
        unverified: [...greeter.people!.unverified].reverse(), left_out: [...greeter.people!.left_out].reverse() },
      why: [...greeter.why].reverse() });
    expect(skipPrint(shuffled, brief.plan.id)).toBe(skipPrint(greeter, brief.plan.id));
    // Keys in another order are the same facts too.
    const reordered = Object.fromEntries(Object.entries(greeter).reverse()) as unknown as Finding;
    expect(skipPrint(reordered, brief.plan.id)).toBe(skipPrint(greeter, brief.plan.id));
    // What couldn't be counted, listed again by role, isn't a new fact: a card skipped before an update stays skipped, and a check still finds nothing new.
    const listed = { ...greeter, role_gaps: [{ line: "Ozzie couldn't count one role." }] };
    expect(skipPrint(listed, brief.plan.id)).toBe(skipPrint(greeter, brief.plan.id));
    expect(shownPrint({ ...brief, findings: brief.findings.map(f => ({ ...f, role_gaps: listed.role_gaps })) }, null)).toBe(shownPrint(brief, null));
  });

  it("changes when someone declines, the counts change, the plan or role changes, or the kind does", () => {
    const later = live(nov22LaterCapture());
    const nursery = role(brief, "Nursery");
    // Someone declined (Blake) and Planning Center now asks for two: Nursery's facts changed.
    expect(skipPrint(role(later, "Nursery"), later.plan.id)).not.toBe(skipPrint(nursery, brief.plan.id));
    const print = skipPrint(greeter, brief.plan.id);
    const riley = greeter.people!.suggestions[0]!;
    const each: [string, Finding, string?][] = [
      ["a new plan", greeter, "92909999"],
      ["the count still needed", changed(greeter, { remaining: (greeter.remaining ?? 1) + 1 })],
      ["someone's place: clear, then a possible conflict", changed(greeter, { people: { ...greeter.people!, suggestions: greeter.people!.suggestions.slice(1),
        conflicts: [...greeter.people!.conflicts, riley] } })],
      ["someone's reasons", changed(greeter, { people: { ...greeter.people!, suggestions: [{ ...riley, reasons: [...riley.reasons, "Recorded overlapping blockout."] }, ...greeter.people!.suggestions.slice(1)] } })],
      ["who is confirmed", changed(greeter, { confirmed: [...(greeter.confirmed ?? []), "515"] })],
      ["the role", changed(greeter, { position: { ...greeter.position!, name: "Usher" } })],
      ["the role's time", changed(greeter, { position: { ...greeter.position!, interval: { starts_at: "2026-11-22T16:00:00Z", ends_at: "2026-11-22T17:00:00Z" } } })],
      ["the team", changed(greeter, { position: { ...greeter.position!, team_id: "7599999" } })],
      ["a new kind of finding", changed(greeter, { kind: "too-few-confirmed" })],
      ["Needs a decision to Worth a look", changed(greeter, { tone: "look" })],
      ["why it was flagged", changed(greeter, { why: [...greeter.why, "Planning Center reports 2 remaining requests for Greeter."] })],
      ["a request now sent", changed(greeter, { notification: "sent" })],
      ["the team's leaders", changed(greeter, { leaders: ["521"] })],
    ];
    for (const [what, f, plan] of each) expect(skipPrint(f, plan ?? brief.plan.id), what).not.toBe(print);
  });

  it("a background check's: its state and tone, never the time People was read", () => {
    const capture = withFictionalBackgroundChecks(nov22Capture());
    const kids = { ...rules, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] };
    const b = { ...buildSundayBrief(capture, kids, capture.completed_at), mode: "live" as const };
    const check = b.findings.find(f => f.kind === "background-check")!;
    expect(check.checked_at, "a background check carries when People was read").toBeDefined();
    expect(skipPrint({ ...check, checked_at: "2026-11-21T09:00:00Z" }, b.plan.id)).toBe(skipPrint(check, b.plan.id));
    // Kids teams' count: who is confirmed at the time, and who was asked.
    const few = b.findings.find(f => f.kind === "too-few-confirmed")!;
    expect(skipPrint({ ...few, asked: [...(few.asked ?? []), "511"] }, b.plan.id)).not.toBe(skipPrint(few, b.plan.id));
    expect(skipPrint({ ...few, needed: (few.needed ?? 0) + 1 }, b.plan.id)).not.toBe(skipPrint(few, b.plan.id));
    expect(skipPrint({ ...check, check: "expires-before-sunday" }, b.plan.id)).not.toBe(skipPrint({ ...check, check: "none-current" }, b.plan.id));
  });

  it("is a short hash: no person id, no name, no role, nothing from the finding but the hash", () => {
    const print = skipPrint(greeter, brief.plan.id);
    expect(print).toMatch(/^[0-9a-z]{1,12}-[0-9a-z]{1,12}$/u);
    for (const id of [...greeter.people!.suggestions.map(p => p.person_id), ...(greeter.confirmed ?? [])]) expect(print).not.toContain(id);
  });
});

describe("a skip holds for its own church and plan, while the facts are as they were", () => {
  const brief = live();
  const greeter = role(brief, "Greeter");

  it("is kept by ids, a date and a print: never a name", () => {
    const skip = skipOf(CHURCH, brief, greeter, AT)!;
    expect(skip).toEqual({ church: CHURCH, plan_id: brief.plan.id, plan_date: "2026-11-22", key: greeter.key, print: skipPrint(greeter, brief.plan.id), at: AT });
    const s = store();
    skipMemory(s, today).add(skip);
    const kept = [...s.m.entries()].map(([k, v]) => `${k} ${v}`).join("\n");
    expect([...s.m.keys()]).toEqual(["ozzie.phone.skips.v1"]);
    for (const name of NAMES.flatMap(n => [n, ...n.split(" ")])) expect(kept, name).not.toContain(name);
  });

  it("holds while the facts print the same, and not once they change", () => {
    const skip = skipOf(CHURCH, brief, greeter, AT)!;
    expect([...skippedKeys([skip], CHURCH, brief)]).toEqual([greeter.key]);
    // Two hours later Greeter is untouched: still skipped.
    expect([...skippedKeys([skip], CHURCH, live(nov22LaterCapture()))]).toEqual([greeter.key]);
    const nursery = skipOf(CHURCH, brief, role(brief, "Nursery"), AT)!;
    // Nursery's volunteer declined: it comes back.
    expect([...skippedKeys([nursery], CHURCH, live(nov22LaterCapture()))]).toEqual([]);
    expect([...skippedKeys([skip, nursery], CHURCH, null)]).toEqual([]);
  });

  it("never applies to another church, another plan, or the example, nor the example's to a church", () => {
    const skip = skipOf(CHURCH, brief, greeter, AT)!;
    expect([...skippedKeys([skip], skipChurch("live", "2002"), brief)]).toEqual([]);
    expect([...skippedKeys([skip], skipChurch("live", "b1:1001"), brief)]).toEqual([]);
    expect([...skippedKeys([skip], skipChurch("fictional", "1001"), brief)]).toEqual([]);
    expect([...skippedKeys([skip], null, brief)]).toEqual([]);
    // The same role on the next plan: a new plan, so it isn't skipped.
    const next = nov22Capture();
    next.plan_id = "92909999";
    const nextBrief = live(next);
    expect(role(nextBrief, "Greeter").key).toBe(greeter.key);
    expect([...skippedKeys([skip], CHURCH, nextBrief)]).toEqual([]);
    // A recording of the same check is the same church's: the same facts, still skipped.
    const saved: SundayBrief = { ...brief, mode: "recording" };
    expect([...skippedKeys([skip], skipChurch(saved.mode, "1001"), saved)]).toEqual([greeter.key]);
    const example = skipOf(skipChurch("fictional", "1001"), brief, greeter, AT)!;
    expect([...skippedKeys([example], CHURCH, brief)]).toEqual([]);
  });
});

describe("the skips kept on this phone", () => {
  const brief = live();
  const greeter = role(brief, "Greeter"), nursery = role(brief, "Nursery");

  it("adds one per finding and plan, undoes it, and forgets one whose day has passed", () => {
    const s = store();
    const memory = skipMemory(s, today);
    const a = skipOf(CHURCH, brief, greeter, AT)!, b = skipOf(CHURCH, brief, nursery, AT)!;
    memory.add(a); memory.add(b);
    expect(memory.add({ ...a, at: "2026-11-20T16:00:00.000Z" }).map(x => x.key)).toEqual([nursery.key, greeter.key]);
    expect(memory.undo(a)).toEqual([b]);
    expect(skipMemory(s, () => "2026-11-22").all()).toEqual([b]);
    expect(skipMemory(s, () => "2026-11-23").all()).toEqual([]);
  });

  // Review of 0506a826, L3: a skip was dropped once the plan's first day had passed, and one whose day had passed was kept.
  it("is kept through the plan's last day on the church's clock: a weekend's Sunday, never its Saturday", () => {
    expect(brief.time_zone).toBe("America/New_York");
    // Saturday 6:00 PM and Sunday 10:30 AM in New York: the plan's date is Saturday's, its last day Sunday.
    const weekend: SundayBrief = { ...brief, plan: { ...brief.plan, date: "2026-11-21" }, times: ["2026-11-21T23:00:00Z", "2026-11-22T15:30:00Z"] };
    const skip = skipOf(CHURCH, weekend, greeter, AT)!;
    expect(skip.plan_date).toBe("2026-11-22");
    const s = store();
    skipMemory(s, today).add(skip);
    expect(skipMemory(s, () => "2026-11-22").all()).toEqual([skip]);
    expect(skipMemory(s, () => "2026-11-23").all()).toEqual([]);
    // Saturday 10:00 PM in New York is Saturday there, though it is Sunday in UTC.
    expect(skipOf(CHURCH, { ...weekend, times: ["2026-11-21T23:00:00Z", "2026-11-22T03:00:00Z"] }, greeter, AT)!.plan_date).toBe("2026-11-21");
    // No time read, or no zone to place one in: the plan's own date.
    expect(skipOf(CHURCH, { ...weekend, times: [] }, greeter, AT)!.plan_date).toBe("2026-11-21");
    expect(skipOf(CHURCH, { ...weekend, time_zone: null }, greeter, AT)!.plan_date).toBe("2026-11-21");
    expect(skipOf(CHURCH, { ...weekend, time_zone: "Not/AZone" }, greeter, AT)!.plan_date).toBe("2026-11-21");
  });

  it("takes no skip whose plan's last day has passed: Skip it isn't offered for it", () => {
    const skip = skipOf(CHURCH, brief, greeter, AT)!;
    const after = skipMemory(store(), () => "2026-11-23");
    expect(after.takes(skip)).toBe(false);
    expect(after.add(skip)).toEqual([]);
    expect(after.all()).toEqual([]);
    const on = skipMemory(store(), () => "2026-11-22");
    expect(on.takes(skip)).toBe(true);
    expect(on.add(skip)).toEqual([skip]);
    // Nor anything it would refuse anyway: another kind of church's, or not a skip.
    expect(on.takes({ ...skip, church: skipChurch("fictional", "1001") })).toBe(false);
    expect(on.takes({ ...skip, print: "Riley Thornbury" })).toBe(false);
  });

  it("after a live check, forgets for good a skip whose finding changed or is gone; other plans' and churches' stay", () => {
    const s = store();
    const memory = skipMemory(s, today);
    const a = skipOf(CHURCH, brief, greeter, AT)!, b = skipOf(CHURCH, brief, nursery, AT)!;
    const other = { ...a, church: skipChurch("live", "2002") };
    const elsewhere = { ...a, plan_id: "92909999" };
    for (const x of [a, b, other, elsewhere]) memory.add(x);
    const kept = memory.settle(CHURCH, live(nov22LaterCapture()));
    expect(kept).toEqual([a, other, elsewhere]);
    // Nursery's facts going back as they were doesn't bring its skip back: it came back for good.
    expect(memory.settle(CHURCH, brief)).toEqual([a, other, elsewhere]);
    // Greeter gone from a check (filled): forgotten.
    expect(memory.settle(CHURCH, { ...brief, findings: brief.findings.filter(f => f.key !== greeter.key) })).toEqual([other, elsewhere]);
  });

  it("Stop watching a service forgets its plans' skips for that church only", () => {
    const memory = skipMemory(store(), today);
    const a = skipOf(CHURCH, brief, greeter, AT)!;
    const other = { ...a, church: skipChurch("live", "2002") };
    const elsewhere = { ...a, plan_id: "92909999" };
    for (const x of [a, other, elsewhere]) memory.add(x);
    expect(memory.forget(CHURCH, [brief.plan.id])).toEqual([other, elsewhere]);
  });

  it("Stop watching forgets a service's skips once their day has passed too, and says when one may still be kept (issue 231)", () => {
    const s = store(), a = skipOf(CHURCH, brief, greeter, AT)!;
    skipMemory(s, today).add(a);
    const later = skipMemory(s, () => "2027-01-01");
    expect(later.all()).toEqual([]);
    expect(later.holds(CHURCH, [a.plan_id])).toBe(true);
    // Another church's plan of the same number is not this one's.
    expect(later.holds(skipChurch("live", "2002"), [a.plan_id])).toBe(false);
    const lost = skipMemory({ get: k => s.get(k), set: () => {} }, () => "2027-01-01");
    lost.forget(CHURCH, [a.plan_id]);
    expect(lost.holds(CHURCH, [a.plan_id])).toBe(true);
    later.forget(CHURCH, [a.plan_id]);
    expect(later.holds(CHURCH, [a.plan_id])).toBe(false);
    expect(s.get("ozzie.phone.skips.v1")).not.toContain(a.plan_id);
  });

  it("reads nothing it can't trust, and never holds the example's beside a church's", () => {
    const s = store();
    const a = skipOf(CHURCH, brief, greeter, AT)!;
    const junk: unknown[] = [{ ...a, name: "Riley Thornbury" }, { ...a, print: "Riley Thornbury" }, { ...a, plan_id: "../x" }, { ...a, at: "never" },
      { ...a, plan_date: "Nov 22" }, "skip", null, a];
    s.set("ozzie.phone.skips.v1", JSON.stringify({ version: 1, skips: junk }));
    expect(skipMemory(s, today).all()).toEqual([a]);
    s.set("ozzie.phone.skips.v1", "{not json");
    expect(skipMemory(s, today).all()).toEqual([]);
    s.set("ozzie.phone.skips.v1", JSON.stringify({ version: 2, skips: [a] }));
    expect(skipMemory(s, today).all()).toEqual([]);
    // A church's store refuses the example's; the example's (memory only) refuses a church's.
    const church = skipMemory(store(), today), example = skipMemory(memoryOnly(), today, true);
    const fictional = skipOf(skipChurch("fictional", "1001"), brief, greeter, AT)!;
    expect(church.add(fictional)).toEqual([]);
    expect(example.add(a)).toEqual([]);
    expect(example.add(fictional)).toEqual([fictional]);
    expect(church.all()).toEqual([]);
  });

  it("keeps at most 200", () => {
    const memory = skipMemory(store(), today);
    let last: Skip[] = [];
    for (let i = 0; i < 205; i++) last = memory.add({ ...skipOf(CHURCH, brief, greeter, AT)!, key: `["need","7593350","Role ${i}"]` });
    expect(last.length).toBe(200);
    expect(memory.all()[0]!.key).toBe('["need","7593350","Role 5"]');
  });
});

// A check forgets a skip only for what it read whole (review of 0506a826, M1): a finding not shown because its reads
// didn't finish, weren't made, or were held back isn't gone, so its skip stays until a check that read them says.
const kidsRules = { ...rules, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] };
const failed = (r: SundayRead, outcome: string): SundayRead => { const t: SundayRead = { ...r, outcome }; delete t.body; return t; };
/** The fictional Sunday with People's background checks read, each read as `outcome`, or none made at all. */
const withChecks = (outcome?: string | "none"): SundayCapture => {
  const c = withFictionalBackgroundChecks(nov22Capture());
  if (outcome === "none") c.reads = c.reads.filter(r => r.collection !== "people_background_checks");
  else if (outcome) c.reads = c.reads.map(r => r.collection === "people_background_checks" ? failed(r, outcome) : r);
  return c;
};

/** The person pending on Lyrics blocks out every week: their blockouts can't be checked for Sunday's time, so the check is read in part. */
const repeating = (c: SundayCapture): SundayCapture => ({ ...c, reads: c.reads.map(r => r.collection === "person_blockouts" && r.person_id === "503"
  ? { ...r, body: { data: [{ type: "Blockout", id: "899", attributes: { starts_at: "2026-10-04T13:00:00Z", ends_at: "2026-10-04T17:00:00Z", repeat_frequency: "every_1_week" } }], meta: { count: 1, total_count: 1 } } }
  : r) });

describe("a check forgets a skip only when it read everything that finding comes from", () => {
  // Round 2 of the review, L: one repeating blockout, or a standing role Worth a look, leaves every check of many churches
  // read in part, so no skip was forgotten: the item changed and showed, then changed back and hid again by itself.
  it("any check that shows the item changed forgets its skip, read in part or not; facts changing back show it", () => {
    const whole = live(), nursery = role(whole, "Nursery");
    const memory = skipMemory(store(), today);
    const s = skipOf(CHURCH, whole, nursery, AT)!;
    memory.add(s);
    // Read in part, with Nursery changed (its volunteer declined; 2 are needed): seen changed, so changed.
    const changedPart = live(repeating(nov22LaterCapture()));
    expect(changedPart.partial).toBe(true);
    expect(checkedWhole(changedPart)).toBe(false);
    expect(skipPrint(role(changedPart, "Nursery"), changedPart.plan.id)).not.toBe(s.print);
    expect(memory.settle(CHURCH, changedPart)).toEqual([]);
    // The facts back as they were when skipped, read in part again: Nursery shows, never hidden again by itself.
    const back = live(repeating(nov22Capture()));
    expect(skipPrint(role(back, "Nursery"), back.plan.id)).toBe(s.print);
    expect(memory.settle(CHURCH, back)).toEqual([]);
    expect(skippedKeys(memory.all(), CHURCH, back).has(nursery.key)).toBe(false);
    // Read in part and the same, or not shown at all: kept, for what it didn't read isn't gone.
    memory.add(s);
    expect(memory.settle(CHURCH, back)).toEqual([s]);
    expect(memory.settle(CHURCH, without(back, nursery.key))).toEqual([s]);
    expect(memory.settle(CHURCH, { ...without(whole, nursery.key), stale: true })).toEqual([s]);
    // A saved copy isn't a check made now: it forgets nothing, even changed.
    expect(memory.settle(CHURCH, { ...changedPart, mode: "recording" })).toEqual([s]);
    // Another church's or plan's check showing the same role changed forgets nothing of this one.
    expect(memory.settle(skipChurch("live", "2002"), changedPart)).toEqual([s]);
    expect(memory.settle(CHURCH, { ...changedPart, plan: { ...changedPart.plan, id: "94000001" } })).toEqual([s]);
  });

  // Round 3 of the review, L: a read that failed changes what a finding says with nothing changed in Planning Center: one
  // candidate's blockouts not read put Greeter's people under "couldn't be checked"; a team's leaders not read leave
  // Nursery's off. Such a check, or one out of date, forgets nothing for a changed print.
  it("a check with a read that failed, or out of date, keeps a skip whose item it shows changed: the read may be what changed", () => {
    const whole = live();
    const timedOut = (match: (r: SundayRead) => boolean): SundayCapture => {
      const c = nov22Capture();
      return { ...c, reads: c.reads.map(r => match(r) ? failed(r, "timeout") : r) };
    };
    for (const [name, capture] of [
      ["Greeter", timedOut(r => r.collection === "person_blockouts" && r.person_id === PEOPLE.riley)],
      ["Nursery", timedOut(r => r.collection === "team_leaders" && r.team_id === TEAMS.nursery)],
    ] as const) {
      const memory = skipMemory(store(), today);
      const s = skipOf(CHURCH, whole, role(whole, name), AT)!;
      memory.add(s);
      const check = live(capture);
      expect(check.sources.failed.length, name).toBeGreaterThan(0);
      expect(skipPrint(role(check, name), check.plan.id), name).not.toBe(s.print);
      expect(memory.settle(CHURCH, check), name).toEqual([s]);
      // Read whole again, the facts as they were: still skipped.
      expect(memory.settle(CHURCH, whole), name).toEqual([s]);
      expect(skippedKeys(memory.all(), CHURCH, whole).has(s.key), name).toBe(true);
    }
    // Out of date and shown changed: kept. Current, read in part with nothing failed, and shown changed: forgotten.
    const nursery = skipOf(CHURCH, whole, role(whole, "Nursery"), AT)!;
    const memory = skipMemory(store(), today);
    memory.add(nursery);
    const changed = live(repeating(nov22LaterCapture()));
    expect(memory.settle(CHURCH, { ...changed, stale: true })).toEqual([nursery]);
    expect(memory.settle(CHURCH, changed)).toEqual([]);
  });

  const kidsLive = (c: SundayCapture): SundayBrief => ({ ...buildSundayBrief(c, kidsRules, c.completed_at), mode: "live" });
  const without = (b: SundayBrief, key: string): SundayBrief => ({ ...b, findings: b.findings.filter(f => f.key !== key) });

  it("People's background-check reads timing out, denied, cut short, turned off or not made: a background check's skip stays", () => {
    const whole = kidsLive(withChecks());
    const check = whole.findings.find(f => f.kind === "background-check")!;
    const greeter = role(whole, "Greeter");
    for (const outcome of ["timeout", "denied", "truncated", "not-requested", "none"]) {
      const memory = skipMemory(store(), today);
      const a = skipOf(CHURCH, whole, check, AT)!, g = skipOf(CHURCH, whole, greeter, AT)!;
      memory.add(a); memory.add(g);
      const unread = kidsLive(withChecks(outcome));
      expect(unread.findings.some(f => f.key === check.key), outcome).toBe(false);
      expect(unread.sources.failed, outcome).toEqual([]);
      expect(unread.findings.some(f => f.kind === "worth-a-look"), outcome).toBe(false);
      // Nothing failed and nothing is Worth a look, but People wasn't read whole: the check forgets nothing.
      expect(checkedWhole(unread), outcome).toBe(false);
      expect(memory.settle(CHURCH, without(unread, greeter.key)), outcome).toEqual([a, g]);
    }
    expect(checkedWhole(whole)).toBe(true);
    // Read whole and gone: forgotten.
    const memory = skipMemory(store(), today);
    memory.add(skipOf(CHURCH, whole, check, AT)!);
    expect(memory.settle(CHURCH, without(whole, check.key))).toEqual([]);
  });

  // Round 4 of the review, L: People's reads aren't Services reads, so one timing out isn't in `sources.failed`. Whether
  // one person's background check is a decision or Worth a look turns on everyone's (kids-rules.ts `nothingVisible`):
  // Cameron's read not finishing leaves no check visible for anyone read, so Blake's reads as Worth a look.
  it("someone else's background-check read not finishing keeps a background check's skip it shows changed; a role's still goes", () => {
    const camOut = (c: SundayCapture): SundayCapture => ({ ...c, reads: c.reads.map(r => r.collection === "people_background_checks" && r.people_person_id === PEOPLE.lyricsPending ? failed(r, "timeout") : r) });
    const blakeOf = (b: SundayBrief) => b.findings.find(f => f.kind === "background-check" && f.person_id === PEOPLE.nurseryConfirmed)!;
    const whole = kidsLive(withChecks());
    expect(whole.background_checks_unfinished).toBeUndefined();
    expect(blakeOf(whole).tone).toBe("decision");
    const memory = skipMemory(store(), today);
    const blake = skipOf(CHURCH, whole, blakeOf(whole), AT)!, greeter = skipOf(CHURCH, whole, role(whole, "Greeter"), AT)!;
    memory.add(blake); memory.add(greeter);
    // Greeter changed in Planning Center too: it now needs one more.
    const later = withChecks();
    const needs = later.reads.find(r => r.collection === "needed_positions")!.body!.data as { attributes: { quantity: number; team_position_name: string } }[];
    needs.find(n => n.attributes.team_position_name === "Greeter")!.attributes.quantity += 1;
    const check = kidsLive(camOut(later));
    expect(check.sources.failed).toEqual([]);
    expect(check.stale).toBe(false);
    expect(check.background_checks_unfinished).toBe(true);
    expect(blakeOf(check).tone).toBe("look");
    expect(skipPrint(blakeOf(check), check.plan.id)).not.toBe(blake.print);
    expect(skipPrint(role(check, "Greeter"), check.plan.id)).not.toBe(greeter.print);
    expect(memory.settle(CHURCH, check)).toEqual([blake]);
    // Read whole again, the facts as they were: Blake's is still skipped.
    expect(memory.settle(CHURCH, whole)).toEqual([blake]);
    expect(skippedKeys(memory.all(), CHURCH, whole).has(blake.key)).toBe(true);
    // Every background check read, Blake's shown changed (a check on file now, expiring before the day): forgotten.
    const c = withChecks();
    c.reads = c.reads.map(r => r.collection === "people_background_checks" && r.people_person_id === PEOPLE.nurseryConfirmed
      ? { ...r, body: { data: [{ type: "BackgroundCheck", id: "952", attributes: { status: "complete_clear", current: true, expires_on: "2026-11-21" },
        relationships: { person: { data: { type: "Person", id: PEOPLE.nurseryConfirmed } } } }], meta: { count: 1, total_count: 1 } } }
      : r);
    const changed = kidsLive(c);
    expect(changed.background_checks_unfinished).toBeUndefined();
    expect(blakeOf(changed).check).toBe("expires-before-sunday");
    expect(memory.settle(CHURCH, changed)).toEqual([]);
  });

  it("a repeating blockout with every background check read: a background check's skip it shows changed goes", () => {
    const camOf = (b: SundayBrief) => b.findings.find(f => f.kind === "background-check" && f.person_id === PEOPLE.lyricsPending)!;
    const whole = kidsLive(withChecks());
    const memory = skipMemory(store(), today);
    const cam = skipOf(CHURCH, whole, camOf(whole), AT)!;
    memory.add(cam);
    // Cameron's check now expires on the day itself, and Cameron blocks out every week.
    const c = withChecks();
    (c.reads.find(r => r.collection === "people_background_checks" && r.people_person_id === PEOPLE.lyricsPending)!.body!.data as { attributes: { expires_on: string } }[])[0]!.attributes.expires_on = "2026-11-22";
    const check = kidsLive(repeating(c));
    expect(check.partial).toBe(true);
    expect(check.sources.failed).toEqual([]);
    expect(check.background_checks_unfinished).toBeUndefined();
    expect(camOf(check).check).toBe("expires-on-sunday");
    expect(memory.settle(CHURCH, check)).toEqual([]);
  });

  // Round 5 of the review, L: a gap in background checks that no read could finish (someone with no background-check read,
  // a check whose fields can't be read) isn't a read that didn't finish. With one, a background check shown changed still
  // goes, so it doesn't hide again by itself when the facts change back. Someone with no read is still never named on a
  // phone (review of ce3a5226, L2): in a live check, a kids team marked after it, which the next check reads.
  it("a gap in background checks that stands from check to check: one shown changed goes, and changed back it shows", () => {
    const camOf = (b: SundayBrief) => b.findings.find(f => f.kind === "background-check" && f.person_id === PEOPLE.lyricsPending)!;
    const blakes = (r: SundayRead) => r.collection === "people_background_checks" && r.people_person_id === PEOPLE.nurseryConfirmed;
    /** Cameron's check now expires on the day itself. */
    const onTheDay = (c: SundayCapture): SundayCapture => {
      (c.reads.find(r => r.collection === "people_background_checks" && r.people_person_id === PEOPLE.lyricsPending)!.body!.data as { attributes: { expires_on: string } }[])[0]!.attributes.expires_on = "2026-11-22";
      return c;
    };
    // With the background-check ids a phone names: none for Blake with no read.
    const gaps: [string, (c: SundayCapture) => SundayCapture, string[] | undefined][] = [
      ["Blake with no background-check read", c => ({ ...c, reads: c.reads.filter(r => !blakes(r)) }), undefined],
      ["Blake's check without the fields to place it", c => ({ ...c, reads: c.reads.map(r => blakes(r) ? { ...r, body: { data: [{ type: "BackgroundCheck", id: "952",
        attributes: { status: "complete_clear", expires_on: "2027-01-01" }, relationships: { person: { data: { type: "Person", id: PEOPLE.nurseryConfirmed } } } }], meta: { count: 1, total_count: 1 } } } : r) }),
        [PEOPLE.nurseryConfirmed]],
    ];
    for (const [name, gap, named] of gaps) {
      const a = kidsLive(gap(withChecks())), b = kidsLive(gap(onTheDay(withChecks())));
      for (const x of [a, b]) {
        expect(x.partial, name).toBe(true);
        expect(x.sources.failed, name).toEqual([]);
        expect(x.background_checks_unfinished, name).toBeUndefined();
        expect(x.standing_gaps?.background_checks, name).toEqual(named);
      }
      expect(skipPrint(camOf(b), b.plan.id), name).not.toBe(skipPrint(camOf(a), a.plan.id));
      const memory = skipMemory(store(), today);
      const cam = skipOf(CHURCH, a, camOf(a), AT)!;
      memory.add(cam);
      expect(memory.settle(CHURCH, a), name).toEqual([cam]);
      expect(memory.settle(CHURCH, b), name).toEqual([]);
      // The facts as they were: shown, never hidden again by itself.
      expect(memory.settle(CHURCH, a), name).toEqual([]);
      expect(skippedKeys(memory.all(), CHURCH, a).has(cam.key), name).toBe(false);
    }
  });

  // Issue 96 (owner decision 2026-12-09): a background-check read that fails the same way on every check (Planning Center
  // denies it, its page can't be read as one or is too big, it isn't found) is a gap that stands, not a read that didn't
  // finish. With Blake's read failing so, Cameron's background check shown changed goes (A → B), and changed back (B → A)
  // it shows, never hidden again by itself. A read that may finish next time still holds it. "not-found" is what the native
  // check records when People has no record for the person (issue 98).
  describe("issue 96: Blake's background-check read failing the same way on every check", () => {
    const camOf = (b: SundayBrief) => b.findings.find(f => f.kind === "background-check" && f.person_id === PEOPLE.lyricsPending)!;
    const blakes = (r: SundayRead) => r.collection === "people_background_checks" && r.people_person_id === PEOPLE.nurseryConfirmed;
    /** Cameron's check now expires on the day itself: Worth a look, where it was a decision. */
    const onTheDay = (c: SundayCapture): SundayCapture => {
      (c.reads.find(r => r.collection === "people_background_checks" && r.people_person_id === PEOPLE.lyricsPending)!.body!.data as { attributes: { expires_on: string } }[])[0]!.attributes.expires_on = "2026-11-22";
      return c;
    };
    const blakeAs = (outcome: string, keep = false) => (c: SundayCapture): SundayCapture =>
      ({ ...c, reads: c.reads.map(r => blakes(r) ? keep ? { ...r, outcome } : failed(r, outcome) : r) });
    for (const outcome of ["invalid-response", "oversized", "denied", "not-found"]) it(`${outcome}: a changed skip is forgotten, and changed back it shows (A → B → A)`, () => {
      const gap = blakeAs(outcome);
      const a = kidsLive(gap(withChecks())), b = kidsLive(gap(onTheDay(withChecks())));
      for (const x of [a, b]) {
        expect(x.partial).toBe(true);
        expect(x.sources.failed).toEqual([]);
        expect(x.background_checks_unfinished).toBeUndefined();
        expect(x.standing_gaps?.background_checks).toEqual([PEOPLE.nurseryConfirmed]);
      }
      expect(camOf(a).tone).toBe("decision");
      expect(camOf(b).tone).toBe("look");
      const memory = skipMemory(store(), today);
      const cam = skipOf(CHURCH, a, camOf(a), AT)!;
      memory.add(cam);
      expect(memory.settle(CHURCH, a)).toEqual([cam]);
      expect(memory.settle(CHURCH, b)).toEqual([]);
      expect(memory.settle(CHURCH, a)).toEqual([]);
      expect(skippedKeys(memory.all(), CHURCH, a).has(cam.key)).toBe(false);
    });
    for (const [outcome, keep] of [["timeout", false], ["truncated", true], ["provider-failure", false]] as const) it(`${outcome}: it may finish next time, so a changed skip is held`, () => {
      const gap = blakeAs(outcome, keep);
      const a = kidsLive(gap(withChecks())), b = kidsLive(gap(onTheDay(withChecks())));
      for (const x of [a, b]) {
        expect(x.background_checks_unfinished).toBe(true);
        expect(Object.hasOwn(x, "standing_gaps")).toBe(false);
      }
      expect(skipPrint(camOf(b), b.plan.id)).not.toBe(skipPrint(camOf(a), a.plan.id));
      const memory = skipMemory(store(), today);
      const cam = skipOf(CHURCH, a, camOf(a), AT)!;
      memory.add(cam);
      expect(memory.settle(CHURCH, b)).toEqual([cam]);
      expect(memory.settle(CHURCH, a)).toEqual([cam]);
      expect(skippedKeys(memory.all(), CHURCH, a).has(cam.key)).toBe(true);
    });
  });

  it("B1 Church's check held back while its time zone waits: nothing is forgotten, though no read failed", () => {
    const capture = b1Capture();
    const built = buildSystemBrief(capture, { confirmedZone: capture.church.time_zone }, NOW);
    const held = buildSystemBrief(capture, { confirmedZone: null }, NOW);
    if (!built.ok || !held.ok) throw new Error("the B1 fixture builds");
    const church = skipChurch("live", "b1:fixture");
    const f = built.brief.findings.find(x => x.kind === "needs-people")!;
    const memory = skipMemory(store(), today);
    const s = skipOf(church, built.brief, f, NOW)!;
    memory.add(s);
    expect(held.brief.sources.failed).toEqual([]);
    expect(held.brief.findings.some(x => x.key === f.key)).toBe(false);
    expect(memory.settle(church, held.brief)).toEqual([s]);
    // Once the zone is confirmed, a check without it forgets it.
    expect(memory.settle(church, without(built.brief, f.key))).toEqual([]);
  });

  it("a partial check of another watched service forgets nothing of its own plan, and leaves the first service's alone", () => {
    // Youth Night's own plan, as services-app.test.ts watches it.
    const wednesday = { ...wednesdayCapture(), plan_id: "94000001" };
    const wed = live(wednesday);
    const wedRole = wed.findings.find(x => x.kind === "needs-people")!;
    const sunday = live();
    const memory = skipMemory(store(), today);
    const w = skipOf(CHURCH, wed, wedRole, AT)!, g = skipOf(CHURCH, sunday, role(sunday, "Greeter"), AT)!;
    memory.add(w); memory.add(g);
    // Its open positions timed out: none of its roles is shown, and none of their skips is forgotten.
    const partial = live({ ...wednesday, reads: wednesday.reads.map(r => r.collection === "needed_positions" ? failed(r, "timeout") : r) });
    expect(partial.findings.some(x => x.key === wedRole.key)).toBe(false);
    expect(memory.settle(CHURCH, partial)).toEqual([w, g]);
    // Out of date: the same.
    expect(memory.settle(CHURCH, { ...without(wed, wedRole.key), stale: true })).toEqual([w, g]);
    // Read whole: forgotten for its plan only.
    expect(memory.settle(CHURCH, without(wed, wedRole.key))).toEqual([g]);
  });
});

describe("Today's answer while anything is skipped: how many, and never an all-clear", () => {
  const words = buildSundayBrief(nov22Capture(), rules, AT).day!;
  it("is as before with nothing skipped", () => {
    expect(answerText(2, words, false)).toBe("Not yet. Sunday has 2 things to decide.");
    expect(answerText(1, words, true)).toBe("Not yet. Your services have 1 thing to decide.");
    expect(answerText(0, words, false)).toBe("Nothing on Sunday needs a decision.");
    expect(answerText(0, words, true)).toBe("Nothing in your services needs a decision.");
    expect(answerText(0, words, false, { skipped: { decisions: 0, looks: 0 }, looks: 2 })).toBe("Nothing on Sunday needs a decision.");
  });
  // Review of 0506a826, L2: "1 thing to decide, and 3 you skipped" read as 4 to decide, and with only Worth a look skipped
  // the answer left out the ones not skipped. Now it says how many there are, then which of them were skipped, by kind.
  it("says how many there are, then how many of each kind you skipped; never that nothing needs a decision", () => {
    const say = (decisions: number, sd: number, sl: number, looks = 0, many = false) => answerText(decisions, words, many, { skipped: { decisions: sd, looks: sl }, looks });
    // Skipped Worth a look as things, with their number (round 2 of the review, L): "2 things worth a look", "1 thing worth a look".
    expect(say(2, 1, 0)).toBe("Not yet. Sunday has 3 things to decide. You skipped 1 of them.");
    expect(say(1, 1, 2)).toBe("Not yet. Sunday has 2 things to decide. You skipped 1 of them, and also 2 things worth a look.");
    expect(say(1, 0, 1, 2)).toBe("Not yet. Sunday has 1 thing to decide. You skipped 1 thing worth a look.");
    expect(say(2, 0, 2)).toBe("Not yet. Sunday has 2 things to decide. You skipped 2 things worth a look.");
    expect(say(0, 1, 0)).toBe("Not yet. Sunday has 1 thing to decide. You skipped it for now.");
    expect(say(0, 2, 1)).toBe("Not yet. Sunday has 2 things to decide. You skipped both for now, and also 1 thing worth a look.");
    expect(say(0, 3, 0, 0, true)).toBe("Not yet. Your services have 3 things to decide. You skipped all 3 for now.");
    // Only Worth a look skipped and nothing to decide: how many there are, those not skipped too, without "Not yet" or "Nothing".
    expect(say(0, 0, 1)).toBe("Sunday has 1 thing worth a look. You skipped it for now.");
    expect(say(0, 0, 1, 2)).toBe("Sunday has 3 things worth a look. You skipped 1 of them.");
    expect(say(0, 0, 2, 0, true)).toBe("Your services have 2 things worth a look. You skipped both for now.");
    expect(say(0, 0, 3)).toBe("Sunday has 3 things worth a look. You skipped all 3 for now.");
  });
  /**
   * What a reader takes from the answer: how many there are of the kind it names, and how many of each kind were skipped.
   * Null for a sentence that misleads: some called all, or a count whose "thing" or "things" doesn't agree with it.
   */
  const reads = (said: string) => {
    const m = /^(Not yet\. )?(?:Sunday has|Your services have) (\d+) (things?) (to decide|worth a look)\. You skipped (?:(it for now|both for now|all \d+ for now|\d+ of them)(?:, and also (\d+) (things?) worth a look)?|(\d+) (things?) worth a look)\.$/u.exec(said);
    if (!m) return null;
    const agrees = (n: string | undefined, word: string | undefined) => n === undefined || (Number(n) === 1) === (word === "thing");
    if (!agrees(m[2], m[3]) || !agrees(m[6], m[7]) || !agrees(m[8], m[9])) return null;
    const total = Number(m[2]);
    const of = m[5] === undefined ? 0 : m[5].startsWith("it") ? 1 : m[5].startsWith("both") ? 2 : Number(/\d+/u.exec(m[5])![0]);
    // "N of them" is some of them, never all; "for now" is every item of that kind; "all N for now" is never 1 or 2.
    if (m[5]?.endsWith("of them") && of >= total) return null;
    if (m[5]?.endsWith("for now") && of !== total) return null;
    if (m[5]?.startsWith("all") && (of !== total || of < 3)) return null;
    if ((m[5]?.startsWith("it") && total !== 1) || (m[5]?.startsWith("both") && total !== 2)) return null;
    return m[4] === "to decide"
      ? { notYet: !!m[1], decide: total, look: null, sd: of, sl: Number(m[6] ?? m[8] ?? 0) }
      : { notYet: !!m[1], decide: 0, look: total, sd: 0, sl: of };
  };
  it("is true in every mix: a reader finds every count, and never an all-clear", () => {
    for (const d of [0, 1, 3]) for (const w of [0, 2]) for (const sd of [0, 1, 2, 3]) for (const sl of [0, 1, 2]) for (const many of [false, true]) {
      if (!sd && !sl) continue;
      const said = answerText(d, words, many, { skipped: { decisions: sd, looks: sl }, looks: w });
      expect(said, said).not.toMatch(/\bnothing\b|\bcovered\b|\bclear\b|\ball set\b|\b0 things\b/iu);
      expect(reads(said), said).toEqual(d + sd > 0
        ? { notYet: true, decide: d + sd, look: null, sd, sl }
        : { notYet: false, decide: 0, look: w + sl, sd: 0, sl });
    }
  });
});

describe("Today's answer on a check out of date or not fully read: never none, never covered (MASTER-SPEC §2)", () => {
  const words = buildSundayBrief(nov22Capture(), rules, AT).day!;
  const STALE_AT = "2026-11-20T17:15:30.000Z";
  const failing = (collection: string): SundayCapture => {
    const c = nov22Capture();
    c.reads = c.reads.map(r => { if (r.collection !== collection) return r; const t: SundayRead = { ...r, outcome: "timeout" }; delete t.body; return t; });
    return c;
  };
  const OUT_OF_DATE = "This check is out of date, so it isn't a current picture.";
  const NOT_FULL = "Part of this Sunday couldn't be checked, so this isn't a full picture.";
  it("says what the check can't vouch for in the Services page's own words, and nothing for a full, current check", () => {
    expect(checkLimit(buildSundayBrief(nov22Capture(), rules, AT), words)).toBeNull();
    expect(checkLimit(buildSundayBrief(nov22Capture(), rules, STALE_AT), words)).toBe(OUT_OF_DATE);
    expect(checkLimit(buildSundayBrief(failing("needed_positions"), rules, AT), words)).toBe(NOT_FULL);
    expect(checkLimit(buildSundayBrief(failing("person_blockouts"), rules, AT), words)).toBe(NOT_FULL);
    // Out of date and not fully read: out of date is said, as the Services page says it.
    expect(checkLimit(buildSundayBrief(failing("needed_positions"), rules, STALE_AT), words)).toBe(OUT_OF_DATE);
  });
  // Round 2 of the review, M: People's background-check reads timing out leave no failed Services read and nothing Worth
  // a look, so the Services page's words said nothing, though read whole the same check has 2 background-check decisions.
  it("People's background checks timing out: part couldn't be checked, though no read failed and nothing is Worth a look", () => {
    const whole = buildSundayBrief(withChecks(), kidsRules, AT), unread = buildSundayBrief(withChecks("timeout"), kidsRules, AT);
    expect(whole.findings.filter(f => f.kind === "background-check" && f.tone === "decision")).toHaveLength(2);
    expect(unread.findings.some(f => f.kind === "background-check")).toBe(false);
    expect(unread.partial).toBe(true);
    expect(unread.sources.failed).toEqual([]);
    expect(unread.findings.some(f => f.kind === "worth-a-look")).toBe(false);
    // The Services page's words as they are, on a Mac too; a phone's answer says the part it couldn't check.
    expect(checkLimit(unread, words)).toBeNull();
    expect(phoneLimit(unread, words)).toBe(NOT_FULL);
    expect(phoneLimit(whole, words)).toBeNull();
    // Its other decisions decided: never "Nothing on Sunday needs a decision."
    expect(answerText(0, words, false, { limit: phoneLimit(unread, words) })).toBe(NOT_FULL);
    // Out of date as well: out of date is said, as the Services page says it.
    expect(phoneLimit(buildSundayBrief(withChecks("timeout"), kidsRules, STALE_AT), words)).toBe(OUT_OF_DATE);
  });
  it("one of several services read in part: the answer for them all says part of them couldn't be checked", () => {
    const sunday = buildSundayBrief(withChecks(), kidsRules, AT), other = buildSundayBrief(withChecks("timeout"), kidsRules, AT);
    const merged = (b: SundayBrief) => mergeParts({ brief: sunday, decisions: [] }, [{ plan_id: "94000001", brief: b, decisions: [] }]).brief;
    expect(phoneLimit(merged(sunday), MANY_SERVICES)).toBeNull();
    expect(phoneLimit(merged(other), MANY_SERVICES)).toBe("Part of your services couldn't be checked, so this isn't a full picture.");
    expect(merged(sunday).background_checks_unfinished).toBeUndefined();
    expect(merged(other).background_checks_unfinished).toBe(true);
    expect(answerText(0, MANY_SERVICES, true, { limit: phoneLimit(merged(other), MANY_SERVICES) })).toBe("Part of your services couldn't be checked, so this isn't a full picture.");
  });
  it("out of date or not fully read with nothing known to decide: says so, never that nothing needs a decision", () => {
    for (const limit of [OUT_OF_DATE, NOT_FULL]) for (const many of [false, true]) {
      expect(answerText(0, words, many, { limit })).toBe(limit);
      expect(answerText(0, words, many, { skipped: { decisions: 0, looks: 0 }, looks: 2, limit })).toBe(limit);
    }
  });
  it("with things to decide, or skipped: the count as before, then what the check can't vouch for", () => {
    expect(answerText(2, words, false, { limit: NOT_FULL })).toBe(`Not yet. Sunday has 2 things to decide. ${NOT_FULL}`);
    expect(answerText(1, words, true, { skipped: { decisions: 0, looks: 1 }, limit: NOT_FULL })).toBe(`Not yet. Your services have 1 thing to decide. You skipped 1 thing worth a look. ${NOT_FULL}`);
    expect(answerText(0, words, false, { skipped: { decisions: 0, looks: 1 }, limit: OUT_OF_DATE })).toBe(`Sunday has 1 thing worth a look. You skipped it for now. ${OUT_OF_DATE}`);
    expect(answerText(0, words, false, { skipped: { decisions: 1, looks: 0 }, limit: OUT_OF_DATE })).toBe(`Not yet. Sunday has 1 thing to decide. You skipped it for now. ${OUT_OF_DATE}`);
    for (const d of [0, 1, 3]) for (const sd of [0, 1]) for (const sl of [0, 2]) for (const many of [false, true]) for (const limit of [OUT_OF_DATE, NOT_FULL]) {
      const said = answerText(d, words, many, { skipped: { decisions: sd, looks: sl }, looks: 1, limit });
      expect(said, said).not.toMatch(/\bnothing\b|\bcovered\b|\bclear\b|\ball set\b|\b0 things\b/iu);
      expect(said.endsWith(limit), said).toBe(true);
    }
  });
});

describe("the skips stay on this phone: nothing that builds what is sent can reach them", () => {
  const SKIPS = "product/desktop/src/phone-skips.ts";
  const APP = "product/desktop/src/App.tsx";
  /** Commands that reach a model, send a notice, write the copy for other AI apps or Siri, or carry text off the page. */
  const OUTWARD = ["reword_draft", "agent_step", "responsibility_agent_step", "share_last_check", "notify_sunday_attention", "notify_ozzie", "managed_connect",
    "save_shortcuts_check", "speak_briefing", "open_draft", "open_draft_to", "open_in_planning_center", "phone_notice_test", "look_up_card_name", "share_note"];
  it("is imported by App.tsx alone, which hands Today only keys and Undo", () => {
    expect(ALL).toContain(SKIPS);
    for (const c of OUTWARD) expect(NATIVE_COMMANDS, c).toContain(c);
    expect(ALL.filter(p => imports(p).includes(SKIPS))).toEqual([APP]);
  });
  it("no module that names a sending command, and nothing in the harness, the checks while closed or core/mcp, reaches it", () => {
    const boundary = ALL.filter(p => p !== SKIPS && (OUTWARD.some(c => namesCommand(source(p), c)) || p.startsWith("core/src/harness/") || p.startsWith("core/mcp/")
      || p.startsWith("product/desktop/src/engine/")));
    expect(boundary).toContain("product/desktop/src/draft-actions.tsx");
    expect(boundary.filter(p => reach(p).has(SKIPS))).toEqual([]);
    for (const p of ["product/desktop/src/sunday-page.tsx", "product/desktop/src/today-page.tsx", "product/desktop/src/phone-today.tsx", "product/desktop/src/phone-sheet.tsx",
      "product/desktop/src/proactive.ts", "product/desktop/src/check-compare.ts"]) expect(reach(p).has(SKIPS), p).toBe(false);
  });
  it("names no native command, no way off the page, and no storage of its own: App gives it the store", () => {
    const own = source(SKIPS);
    expect(own).not.toMatch(OFF_THE_PAGE_APIS);
    expect(own).not.toContain("@tauri-apps");
    for (const c of NATIVE_COMMANDS) expect(namesCommand(own, c), c).toBe(false);
  });
});

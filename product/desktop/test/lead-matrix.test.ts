// A team's scheduled lead against every way it can stand (Codex review 14, #3, #4, #6, #8, #9, #10: one fault in six places).
// For each team with a lead rule and each service time it serves: covered, uncovered, or not known, and who is scheduled to
// lead there and hasn't accepted. `truth` (lead-states.ts) works that out from the state alone, never from the app; each
// surface then has to say the same. Fixed fictional data only.
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => { throw new Error("NATIVE_CALL_FORBIDDEN"); }) }));
import { b1Capture, breezeCapture } from "../../../core/test/church-systems/fixtures.js";
import { canEscalate, escalationDraft } from "../../../core/src/escalation-draft.js";
import { briefTarget, type FeedbackEntry } from "../../../core/src/finding-feedback.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import { plainKey, type Finding } from "../../../core/src/sunday-brief.js";
import { changeStillHolds, compareSundayCheck, recordSundayCheck } from "../../../core/src/sunday-changes.js";
import { SUNDAY_WORDS } from "../../../core/src/service-day.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { HarnessTools } from "../../../core/src/harness/tools.js";
import { sharedCheckText, sharedEnvelopes } from "../../../core/mcp/snapshot.js";
import { shortcutsAnswer, shortcutsEnvelopes } from "../../../core/mcp/shortcuts.js";
import { systemWords } from "../src/church-system.js";
import { findingWords } from "../src/sunday-page.js";
import { markedIn, placeIn } from "../src/asked.js";
import { sundayReadyLine } from "../src/sunday-ready.js";
import { type App, app, ask, b1Brief, copied, ELEVEN, EVENING, greeterTwice, LEAD, type Lead, LEAD_RULES, type Made, made, nameOf, NINE, NOW, type On, page, planFor, type Said, spoken, type State, STATES, TEAM, type Time, truth,
  under, WEEKEND, ZONE } from "./lead-states.js";

// ---- What each surface has to say --------------------------------------------------------------------

const count = (text: string, re: RegExp) => [...text.matchAll(re)].length;
const siri = async (a: App) => shortcutsAnswer("sunday", { on: true, text: sharedCheckText(shortcutsEnvelopes(await sharedEnvelopes(new HarnessTools(a.data, new HarnessSession(), { now: () => NOW }))), [], NOW, "B4K7Q2X9M3T8"), nowMs: Date.parse(NOW), timeZone: ZONE });
/** The teams Siri says are without a confirmed lead, and those whose lead it says couldn't be confirmed. */
const leadsHeard = (said: string) => [/(\d+) teams? (?:doesn't|don't) have a confirmed lead\./u, /Worth a look: (\d+) teams? (?:has|have) a lead scheduled whose answer or serving time couldn't be confirmed\./u].map(r => Number(r.exec(said)?.[1] ?? 0));
/** Every cell of one state the app gets wrong: the surface, and what it should have said. */
async function wrong(s: State): Promise<string[]> {
  const a = app([planFor(s.leads, s.across), ...(s.second ? [planFor({ "9:30 AM": s.second }, false, true)] : [])], s.rule ? LEAD_RULES : { ...LEAD_RULES, sundayLeads: [] }, s.aside);
  const said = truth(s), out: string[] = [], shown = said.filter(t => !t.asideNow), times = Object.keys(s.leads) as Time[];
  const is = (cell: string, got: unknown, want: unknown) => { if (JSON.stringify(got) !== JSON.stringify(want)) out.push(`${cell}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); };
  // (With no lead rule the same person is on an ordinary role: an answer that can't be read leaves that unknown too.)
  // A helper across both times has no one time in Planning Center, which the check says itself: what the role needs isn't known.
  const plainly = s.rule || s.leads["9:30 AM"] !== "unreadable";
  const unread = !plainly || said.some(t => t.is === "unknown");
  const nobody = shown.filter(t => t.is === "uncovered" && !t.waiting), unsure = shown.filter(t => t.is === "unknown" || t.is === "uncovered" && t.waiting), waiting = said.filter(t => t.waiting);
  const opens = [...Object.values(s.leads), s.second].filter(l => l === "open").length;
  // 1. A card for each time that isn't covered, at that time, with who is scheduled to lead then and hasn't accepted.
  const isLead = (f: Finding) => f.kind === "lead-missing" || f.kind === "lead-unverified";
  const card = (f: Finding) => `${f.kind} ${f.position?.interval?.starts_at.slice(11, 16) ?? "no time"} ${(f.pending_leads ?? []).map(p => a.people[p]).join()}`;
  const want = (list: readonly Said[]) => list.filter(t => t.is !== "covered").map(t => `${t.is === "unknown" ? "lead-unverified" : "lead-missing"} ${(t.time === "9:30 AM" ? NINE : ELEVEN).starts_at.slice(11, 16)} ${t.waiting ?? ""}`).sort();
  is("cards", a.merged.findings.filter(isLead).map(card).sort(), want(shown));
  is("cards set aside", (a.merged.hidden ?? []).map(h => card(h.finding)).sort(), want(said.filter(t => t.asideNow)));
  is("each card's own key", new Set(a.merged.findings.map(f => f.key)).size, a.merged.findings.length);
  // 2. The Services page, one part for each time.
  for (const t of said.filter(x => !x.second)) {
    const part = times.length > 1 ? under(page(a), t.time) : page(a), open = s.leads[t.time] === "open";
    // (With nothing open at a known time the page has no part for one, and says there are no open needs only where every time is covered.)
    if (part === undefined) { is(`page, ${t.time}: all clear`, /Nothing open for this service time|No open needs/u.test(page(a)), !opens && !unread && !s.across && said.every(x => x.second || x.is === "covered")); is(`page, ${t.time}: a part of its own`, !t.asideNow && t.is !== "covered", false); continue; }
    is(`page, ${t.time}: no one is scheduled to lead`, /No one is scheduled to lead/u.test(part), nobody.includes(t));
    is(`page, ${t.time}: couldn't confirm the lead`, /couldn't confirm the scheduled lead/u.test(part), unsure.includes(t));
    is(`page, ${t.time}: Planning Center has someone scheduled to lead`, /has someone scheduled to lead/u.test(part), !t.asideNow && t.is === "unknown");
    if (t.waiting && !t.asideNow) is(`page, ${t.time}: who hasn't accepted`, [part.includes(`Scheduled to lead but hasn't accepted: ${t.waiting}. Is that expected?`), part.includes(`${t.waiting} is pending for ${LEAD}.`)], [true, true]);
    // (One answer on the team that can't be read is of every role of it: the check says so of each, whatever its time.)
    if (times.length > 1) is(`page, ${t.time}: nothing open`, part.includes("Nothing open for this service time"), t.is === "covered" && !open && !unread);
  }
  if (s.second) is("page, the second service: no one is scheduled to lead", /No one is scheduled to lead/u.test(page(a, a.others[0]!.brief)), nobody.some(t => t.second));
  // 3. Ask, and the copy for Siri and other AI apps: roles that need people and leads.
  const sharedCopy = await copied(a), section = (h: string) => sharedCopy.split("\n\n## ").find(x => x.startsWith(h)) ?? "";
  for (const [name, text] of [["Ask", await ask(a, "Which roles still need people?", "sunday.open_needs")], ["copy", section("Roles that still need people")]] as const) {
    is(`${name}: has no scheduled lead`, count(text, /has no scheduled lead/gu), nobody.length);
    is(`${name}: has a scheduled lead who isn't confirmed`, count(text, /has a scheduled lead, but/gu), unsure.length);
    is(`${name}: none without a scheduled lead`, text.includes("none without a scheduled lead"), plainly && !s.across && !opens && !nobody.length && said.every(t => t.is === "covered" || t.waiting && !t.asideNow));
    // (A role two services have is said with its own.)
    if (s.second && name === "Ask") for (const [service, second] of [[WEEKEND, false], [EVENING, true]] as const) {
      is(`Ask: ${service}'s own`, count(text, new RegExp(`\\(${service}\\)[^\\n]*(?:has no scheduled lead|has a scheduled lead, but)`, "gu")), [...nobody, ...unsure].filter(t => t.second === second).length);
    }
  }
  // 4. Requests: how many leads haven't accepted, never "0" where that isn't known, never left out where it is.
  const asked = section("Requests without an answer yet");
  is("copy: leads who haven't accepted", /(\d+) scheduled leads? who ha(?:s|ve)n't accepted/u.exec(asked)?.[1] ?? "can't tell", waiting.length || !unread ? String(waiting.length) : "can't tell");
  // 5. The spoken briefing, Thursday's summary and Today's lines.
  const heard = spoken(a), ready = a.merged.findings.map(f => sundayReadyLine(f, a.people, undefined, a.teams ?? undefined, ZONE, a.findings ?? undefined));
  for (const [name, text] of [["briefing", heard], ["summary", ready.join("\n")]] as const) {
    // (The briefing says no hour, so one role's two times read the same and are said once; with one opening its card is beside that role. Codex review 24, #4.)
    const lines = (n: number) => name === "briefing" && s.across && opens !== 1 ? Math.min(n, 1) : n;
    // (Nor does it say no one leads a team that someone is down to lead at its other time: Codex review 25, #4.)
    const led = nobody.filter(t => name === "briefing" && said.some(x => x.second === t.second && (x.is !== "uncovered" || x.waiting)));
    is(`${name}: no one is scheduled to lead`, count(text, /No one is scheduled to lead/gu), lines(nobody.length - led.length));
    is(`${name}: couldn't confirm the lead`, count(text, /couldn't confirm the scheduled lead|scheduled lead for .+? couldn't be confirmed/gu), lines(unsure.length + led.length));
  }
  is("summary: each line its own", new Set(ready).size, ready.length);
  // 6. Siri counts teams, as 0.18.1 did: one with a lead whose answer can't be read is that, else one without a confirmed lead at any of its times (Codex review 26, #3).
  const teams = [false, true].map(second => shown.filter(t => t.second === second && t.is !== "covered")), unreadable = teams.filter(t => t.some(x => x.is === "unknown")).length;
  is("Siri: teams without a confirmed lead, and with one that couldn't be confirmed", leadsHeard(await siri(a)), [teams.filter(t => t.length).length - unreadable, unreadable]);
  return out;
}

describe("a team's scheduled lead, in every state, on every surface (Codex review 14, #3, #4, #6, #8, #9, #10)", () => {
  it(`${STATES.length} states: each surface says what is so of each service time`, async () => {
    const all: string[] = [];
    for (const s of STATES) {
      for (const w of await wrong(s)) all.push(`${nameOf(s)} | ${w}`);
      await new Promise(r => setImmediate(r)); // The runner hears from a long test only between its turns.
    }
    if (process.env.LEAD_CELLS) (await import("node:fs")).writeFileSync(process.env.LEAD_CELLS, all.join("\n"));
    expect(all).toEqual([]);
  }, 120_000);
});

describe("a team's scheduled lead, each finding as it was reported", () => {
  const check = (people: On[], more: Partial<Made> = {}) => made({ people, ...more });
  const on = (id: string, role: string, status: string, ...at: Time[]): On => ({ id, role, status, at });
  const hiding = (a: App, kind: Finding["kind"], type: "stop" | "correction"): FeedbackEntry[] => [a.brief].flatMap(b => b.findings.filter(f => f.kind === kind).map((f, i): FeedbackEntry => {
    const { key, occurrence, facts, scope, labels } = briefTarget(f, b.plan.id), base = { id: `e${i}`, kind, at: NOW, scope, labels: labels ?? {} };
    return type === "stop" ? { ...base, type } : { ...base, type, key, occurrence, facts, note: "" };
  }));
  const asked = async (a: App) => (await copied(a)).split("\n\n## ").find(x => x.startsWith("Requests without an answer yet"))!;

  it("each service time without a lead has its own card, never \"Nothing open\" (Codex review 14, #3)", () => {
    const a = app([check([on("601", "Greeter", "C", "9:30 AM"), on("602", "Usher", "C", "11:30 AM")])], LEAD_RULES), html = page(a);
    expect(under(html, "9:30 AM")).toContain("No one is scheduled to lead Greeter this Sunday.");
    expect(under(html, "11:30 AM")).toContain("No one is scheduled to lead Usher this Sunday.");
    expect(html).not.toContain("Nothing open for this service time");
    expect(html).toContain("2 are worth a look");
  });
  it("a team with one role at both times says which in the summary; the briefing, which says no hour for a lead, says it once (Codex reviews 14, #3, and 24, #4)", () => {
    const a = app([check([on("601", "Greeter", "C", "9:30 AM"), on("602", "Greeter", "C", "11:30 AM")])], LEAD_RULES);
    const ready = a.merged.findings.map(f => sundayReadyLine(f, a.people, undefined, undefined, ZONE));
    expect(new Set(ready).size).toBe(ready.length);
    const leads = a.merged.findings.filter(f => f.kind === "lead-missing");
    if (leads.length > 1) expect(ready.join(" ")).toMatch(/No one is scheduled to lead Greeter at 9:30 AM\.[^]*No one is scheduled to lead Greeter at 11:30 AM\./u);
    expect(count(spoken(a), /No one is scheduled to lead Greeter this Sunday\. Your Church rules ask for a scheduled lead\./gu)).toBe(1);
    expect(spoken(a)).toContain("3 things are worth a look."); // (Both cards count, with the part of the check.)
  });
  it("an unanswered request is said at that person's own time, never at an opening's (Codex review 14, #4)", async () => {
    const a = app([check([on("604", LEAD, "U", "11:30 AM")], { open: [{ role: LEAD, at: "9:30 AM" }] })], LEAD_RULES), html = page(a);
    expect(under(html, "9:30 AM")).toContain("Coordinator still needs one more person.");
    expect(under(html, "9:30 AM")).not.toContain("Riley Thornbury is pending");
    expect(under(html, "11:30 AM")).toContain("Riley Thornbury is pending for Coordinator.");
    expect(html).not.toContain("Nothing open for this service time");
    expect(await ask(a, "Who hasn't answered?", "sunday.pending_requests")).toMatch(/Riley Thornbury[^\n]*11:30 AM/u);
    // The same of a role no lead rule is about.
    const plainly = page(app([check([on("604", "Usher", "U", "11:30 AM")], { open: [{ role: "Usher", at: "9:30 AM" }] })], { ...LEAD_RULES, sundayLeads: [] }));
    expect(under(plainly, "9:30 AM")).not.toContain("Riley Thornbury is pending");
    expect(under(plainly, "11:30 AM")).toContain("Riley Thornbury is pending for Usher.");
  });
  it("a request that covers two service times is open at both, a lead's or anyone's, shown or set aside (Codex review 15, #3)", () => {
    const team = [on("601", "Greeter", "C", "9:30 AM"), on("602", "Usher", "C", "11:30 AM")], none = { ...LEAD_RULES, sundayLeads: [] }, NOTHING = "Nothing open for this service time";
    const lead = page(app([check([...team, on("603", LEAD, "C", "9:30 AM"), on("604", LEAD, "U", "9:30 AM", "11:30 AM")])], LEAD_RULES));
    expect(lead).toContain("Riley Thornbury is pending for Coordinator.");
    expect(under(lead, "11:30 AM")).toContain("Scheduled to lead but hasn't accepted: Riley Thornbury.");
    // Someone confirmed at both leaves the one who hasn't answered open at both still.
    const led = page(app([check([...team, on("603", LEAD, "C", "9:30 AM", "11:30 AM"), on("604", LEAD, "U", "9:30 AM", "11:30 AM")])], LEAD_RULES));
    const two = check([...team, on("604", "Greeter", "U", "9:30 AM", "11:30 AM")]), anyone = app([two], none);
    const aside = page(app([two], { ...none, feedback: hiding(anyone, "pending", "stop") } as SundayRules));
    for (const html of [lead, led, page(anyone), aside]) expect(html).not.toContain(NOTHING);
    // At one time alone, the other still says so.
    const one = page(app([check([...team, on("604", "Greeter", "U", "9:30 AM")])], none));
    expect([under(one, "9:30 AM")!.includes(NOTHING), under(one, "11:30 AM")!.includes(NOTHING)]).toEqual([false, true]);
  });
  it("so are a blockout over both times and a background check of someone who serves at both (Codex review 15, #3)", () => {
    const rules = { ...LEAD_RULES, sundayLeads: [] } as SundayRules, both = check([on("601", "Greeter", "C", "9:30 AM", "11:30 AM"), on("602", "Greeter", "U", "9:30 AM")]), NOTHING = "Nothing open for this service time";
    const away = { ...both, reads: both.reads.map(r => r.collection === "person_blockouts" && r.person_id === "601" ? { ...r, body: { data: [{ type: "Blockout", id: "1",
      attributes: { starts_at: "2026-11-22T05:00:00Z", ends_at: "2026-11-23T04:59:59Z", repeat_frequency: "no_repeat" } }], meta: { count: 1, total_count: 1 } } } : r) } as typeof both;
    const blocked = app([away], rules);
    expect(blocked.brief.findings.find(f => f.kind === "blockout")!.serving).toHaveLength(1);
    const twice = check([on("601", "Greeter", "C", "9:30 AM"), on("601", "Usher", "C", "11:30 AM"), on("602", "Greeter", "U", "9:30 AM")]);
    const checks = { ...twice, reads: [...twice.reads, ...["601", "602"].map(id => ({ collection: "people_background_checks", people_person_id: id, offset: 0, checked_at: twice.reads[0]!.checked_at, outcome: "ok",
      body: { data: id === "601" ? [] : [{ type: "BackgroundCheck", id: "951", attributes: { status: "complete_clear", current: true, expires_on: null }, relationships: { person: { data: { type: "Person", id } } } }], meta: { count: 1, total_count: 1 } } }))] } as unknown as typeof twice;
    const kids = app([checks], { ...rules, kidsTeams: [{ team_id: TEAM, min_confirmed: 1 }] } as SundayRules);
    expect(kids.brief.findings.filter(f => f.kind === "background-check").map(f => [f.person_id, f.covers?.length])).toEqual([["601", 2]]);
    for (const a of [blocked, kids]) expect(page(a)).not.toContain(NOTHING);
  });
  it("a lead is said with its own service, though another service has a role of that name (Codex review 14, #6)", async () => {
    const morning = check([on("601", "Host", "C", "9:30 AM"), on("603", LEAD, "U", "9:30 AM")], { times: ["9:30 AM"] });
    const evening = check([on("701", LEAD, "C", "9:30 AM")], { times: ["9:30 AM"], team: "8593350", plan: "94000001", service: "1700" });
    const a = app([morning, evening], { ...LEAD_RULES, sundayLeads: [{ team_id: TEAM, lead_position: LEAD }] });
    const said = await ask(a, "Who hasn't answered?", "sunday.pending_requests");
    expect(said).toContain(`Cameron Larkspur is scheduled to lead Coordinator (${WEEKEND}) but hasn't accepted.`);
    expect(said).not.toContain(`Coordinator (${EVENING})`);
  });
  it("a lead set aside leaves nothing unknown once someone is confirmed to lead that time (Codex review 14, #8)", async () => {
    const people = [on("601", "Greeter", "C", "9:30 AM"), on("603", LEAD, "U", "9:30 AM")], before = app([check(people, { times: ["9:30 AM"] })], LEAD_RULES);
    for (const type of ["stop", "correction"] as const) {
      const feedback = hiding(before, "lead-missing", type), rules = { ...LEAD_RULES, feedback } as SundayRules;
      const after = app([check([...people, on("604", LEAD, "C", "9:30 AM")], { times: ["9:30 AM"] })], rules);
      const text = await copied(after);
      expect(text).toContain("none without a scheduled lead");
      expect(text).not.toContain("Ozzie can't tell from what it read.");
      // Still set aside and not covered: that is not known of the check, so it is never said.
      expect(await copied(app([check(people, { times: ["9:30 AM"] })], rules))).not.toContain("none without a scheduled lead");
    }
  });
  it("someone scheduled to lead is never said as no one, nor someone where there is no one (Codex review 14, #9)", async () => {
    const a = app([check([on("601", "Helper", "C", "9:30 AM"), on("603", LEAD, "U", "9:30 AM")], { times: ["9:30 AM"] })], LEAD_RULES);
    for (const text of [page(a), await ask(a, "Which roles still need people?", "sunday.open_needs"), await copied(a), spoken(a)]) {
      expect(text).not.toMatch(/no one (?:is )?scheduled to lead|has no scheduled lead/iu);
    }
    expect(page(a)).toContain("Scheduled to lead but hasn't accepted: Cameron Larkspur. Is that expected?");
    // No leader's note that says there is no one.
    const led = (b: App["brief"]) => b.findings.filter(f => f.kind === "lead-missing").map(f => canEscalate({ ...f, leaders: ["605"] }));
    expect(led(a.brief)).toEqual([false]);
    const nobody = app([check([on("601", "Helper", "C", "9:30 AM", "11:30 AM")])], LEAD_RULES), html = page(nobody);
    expect(html).not.toContain("has someone scheduled to lead");
    expect(under(html, "9:30 AM")).toContain("No one is scheduled to lead Helper this Sunday.");
    expect(under(html, "11:30 AM")).toContain("No one is scheduled to lead Helper this Sunday.");
    expect(led(nobody.brief)).toEqual([true, true]);
  });
  it("each count has its own doubt: a request set aside takes no lead's count away, nor a lead's a request's (Codex review 14, #10)", async () => {
    const request = [on("602", "Greeter", "U", "9:30 AM"), on("603", LEAD, "C", "9:30 AM")];
    const first = app([check(request, { times: ["9:30 AM"] })], LEAD_RULES);
    const hidden = await asked(app([check(request, { times: ["9:30 AM"] })], { ...LEAD_RULES, feedback: hiding(first, "pending", "correction") } as SundayRules));
    expect(hidden).toContain("0 scheduled leads who haven't accepted");
    expect(hidden).not.toContain("0 pending requests");
    expect(await asked(first)).toContain("1 pending request and 0 scheduled leads who haven't accepted");
  });
  it("what changed since the last check is one line for a team's lead, by its first role without one, as 0.18.1 told it (Codex review 24, #1 to #3)", () => {
    const at = (nine: Lead, eleven: Lead) => recordSundayCheck(planFor({ "9:30 AM": nine, "11:30 AM": eleven }, false), LEAD_RULES, NOW);
    const said = (before: [Lead, Lead], after: [Lead, Lead]) => {
      const { changes, memory } = compareSundayCheck({ latest: at(...before), known: at(...before) }, at(...after), { now: NOW, urgentWithinHours: 48 });
      return changes.filter(c => c.kind.startsWith("lead-")).map(c => `${c.kind} ${c.position}${c.effect === "worse" && changeStillHolds(c, memory) ? ", still so" : ""}`);
    };
    expect(said(["accepted", "accepted"], ["accepted", "nobody"])).toEqual(["lead-missing Usher, still so"]);
    expect(said(["accepted", "accepted"], ["nobody", "accepted"])).toEqual(["lead-missing Greeter, still so"]);
    expect(said(["accepted", "accepted"], ["nobody", "nobody"])).toEqual(["lead-missing Greeter, still so"]);
    expect(said(["nobody", "nobody"], ["accepted", "accepted"])).toEqual(["lead-confirmed Greeter"]);
    // (The team is without a lead at one of its times before and after: each service's own card on the page says which.)
    expect(said(["nobody", "nobody"], ["accepted", "nobody"])).toEqual([]);
    expect(said(["accepted", "nobody"], ["nobody", "accepted"])).toEqual([]);
  });
  it("a request with no time of its own is never said at another role's setup time (Codex review 23, #2)", () => {
    for (const time_type of ["other", "service"]) {
      const c = check([on("605", "Setup", "C", "9:30 AM"), on("603", LEAD, "U")]);
      for (const r of c.reads) if (r.collection === "plan_times") r.body!.data = (r.body!.data as { id: string; attributes: Record<string, unknown> }[]).filter(t => time_type === "other" || t.id === "9001").map(t => t.id === "9001" ? { ...t, attributes: { ...t.attributes, time_type } } : t);
      const card = app([c], LEAD_RULES).brief.findings.find(f => f.kind === "pending")!;
      // (The plan's only service is theirs; setup beside it is Setup's alone.)
      expect([card.position!.name, card.position!.interval?.starts_at ?? null], time_type).toEqual([LEAD, time_type === "other" ? null : NINE.starts_at]);
    }
  });
  it("the briefing says no hour for a missing lead, so never another watched service's (Codex review 24, #4)", () => {
    // Early is at 9:30. Late is at 11:30, and its setup team serves at two Other times, one of them 9:30, with its lead at 11:30's setup alone.
    const early = made({ people: [on("601", "Greeter", "C", "9:30 AM"), on("603", LEAD, "C", "9:30 AM")], times: ["9:30 AM"] });
    for (const status of ["U", "?", null]) {
      const late = made({ team: "8593350", plan: "94000001", service: "1700", people: [on("703", "Setup", "C", "9:30 AM"), on("704", LEAD, "C", "11:30 AM"), ...(status ? [on("605", LEAD, status, "9:30 AM")] : [])] });
      for (const r of late.reads) if (r.collection === "plan_times") {
        const times = r.body!.data as { id: string; attributes: Record<string, unknown> }[];
        for (const t of times) t.attributes.time_type = "other";
        times.push({ ...times[0]!, id: "9003", attributes: { starts_at: "2026-11-22T18:30:00Z", ends_at: "2026-11-22T19:30:00Z", time_type: "service" } });
      }
      const a = app([early, late], { ...LEAD_RULES, sundayLeads: ["7593350", "8593350"].map(team_id => ({ team_id, lead_position: LEAD })) }), text = spoken(a);
      const line = a.merged.findings.find(f => f.kind.startsWith("lead-"))!;
      expect([line.position!.interval!.starts_at, line.several], String(status)).toEqual([NINE.starts_at, true]);
      expect(text, String(status)).toMatch(/(?:No one is scheduled to lead|couldn't confirm the scheduled lead for) Setup/u);
      expect(text, String(status)).not.toMatch(/at the 9:30 AM service/u);
    }
  });
  it("says no one leads only where that is so at every time: with a lead at another, as 0.18.1 said it, or by the hour (Codex review 25, #4)", async () => {
    const at = (status: string | null, twice = true) => app([made({ people: [on("601", "Greeter", "C", "9:30 AM"), on("602", twice ? "Greeter" : "Usher", "C", "11:30 AM"), ...(status ? [on("603", LEAD, status, "9:30 AM")] : [])] })], LEAD_RULES);
    for (const status of ["C", "U", "?", null]) for (const twice of [true, false]) {
      const a = at(status, twice), role = twice ? "Greeter" : "Usher", said = `${status ?? "nobody"}, ${role}`, none = status === null;
      expect(spoken(a).includes("No one is scheduled to lead"), said).toBe(none);
      expect(spoken(a).includes(`Ozzie couldn't confirm the scheduled lead for ${role}, so it isn't counting it as covered.`), said).toBe(!none);
      // The Services page's card is under its time: with a lead at another, its sentence says that time and not the day.
      const card = findingWords(a.merged.findings.find(f => f.kind === "lead-missing" && f.position?.interval?.starts_at === ELEVEN.starts_at)!, {}, SUNDAY_WORDS, systemWords(null), ZONE, NOW);
      expect([card.title, card.body!.includes("this Sunday")], said).toEqual([`No one is scheduled to lead ${role} ${none ? "this Sunday" : "at 11:30 AM"}.`, false]);
      // Siri counts teams, with no time: one with no lead at one of its times, as 0.18.1 said it, and "couldn't be confirmed" only of an answer it couldn't read (Codex review 26, #3).
      expect(leadsHeard(await siri(a)), said).toEqual(status === "?" ? [0, 1] : [1, 0]);
      // The note to the leader, and what Ask and the copies say, name the time.
      const missing = a.merged.findings.filter(f => f.kind === "lead-missing" && !f.pending_leads?.length).map(f => ({ ...f, leaders: ["704"] }));
      for (const f of missing) expect(escalationDraft({ finding: f, leader_id: "704", sunday: "2026-11-22", zone: ZONE }).text, said).toMatch(/on Sunday, November 22 at (?:9|11):30 AM in Planning Center/u);
    }
    // One whose leader Planning Center lists, too.
    const f = { ...at("C").merged.findings.find(x => x.kind === "lead-missing")!, leaders: ["704"] };
    expect(findingWords(f, {}, SUNDAY_WORDS, systemWords(null), ZONE, NOW).body).toBe("Your Church rules ask for a scheduled lead. Is that expected?");
  });
  it("Siri counts the teams without a confirmed lead as 0.18.1 did, at one time and at two (Codex review 26, #3)", async () => {
    // Recorded from 0.18.1's own code: a role at each time, one lead's row at each ("C-": a row with no time; "?": an answer Ozzie can't read).
    const at = (...leads: string[]) => siri(app([made({ people: leads.flatMap((l, i): On[] => [{ id: `60${i + 1}`, role: ["Greeter", "Usher"][i]!, status: "C", at: [(["9:30 AM", "11:30 AM"] as const)[i]!] },
      ...(/^[CUD?]/u.test(l) ? [{ id: `70${i + 1}`, role: LEAD, status: l[0]!, at: l.endsWith("-") ? [] : [(["9:30 AM", "11:30 AM"] as const)[i]!] }] : [])]), times: leads.length > 1 ? ["9:30 AM", "11:30 AM"] : ["9:30 AM"] })], LEAD_RULES)).then(leadsHeard);
    const none = [1, 0], unsure = [0, 1], well = [0, 0];
    for (const [leads, want] of [[["C"], well], [["U"], none], [["D"], none], [["nobody"], none], [["?"], unsure], [["C-"], unsure], [["U-"], unsure],
      [["C", "C"], well], [["C", "nobody"], none], [["nobody", "C"], none], [["C", "U"], none], [["U", "U"], none], [["U", "nobody"], none], [["C", "D"], none],
      [["C", "?"], unsure], [["nobody", "?"], unsure], [["U", "?"], unsure], [["nobody", "C-"], unsure], [["U", "C-"], unsure]] as const) expect(await at(...leads), leads.join(", ")).toEqual(want);
  });
  it("a request sent from the lead's old card is kept on the card at that time (Codex review 14, #3)", () => {
    const cards = app([planFor({ "9:30 AM": "nobody", "11:30 AM": "nobody" }, false)], LEAD_RULES).brief.findings.filter(f => f.kind === "lead-missing");
    expect(cards).toHaveLength(2);
    const mark = (key: string) => ({ key, person_id: "609", facts: placeIn(cards[0]!, "609") });
    for (const c of cards) expect(markedIn({ findings: cards }, mark(c.key))).toBe(c);
    // One kept by the key a card had before the time was part of it is of the only card that fits, and of neither of two (Codex review 15, #4).
    for (const c of cards) expect(markedIn({ findings: [c] }, mark(plainKey(c.key)))).toBe(c);
    expect([markedIn({ findings: cards }, mark(plainKey(cards[0]!.key))), markedIn({ findings: cards }, mark("another key"))]).toEqual([undefined, undefined]);
  });
  it("B1 Church and Breeze have no lead rule, so no surface speaks of one", () => {
    for (const brief of [b1Brief(b1Capture()), b1Brief(breezeCapture()), b1Brief(greeterTwice())]) {
      expect(brief.leads).toBeUndefined();
      expect(JSON.stringify(brief.findings)).not.toMatch(/lead-(?:missing|unverified)/u);
      expect(brief.positions.every(p => p.lead === "not-required")).toBe(true);
    }
  });
});

// Kids rules on screen: the Church rules section, and the two Sunday cards. Fictional data only.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { backgroundTitle, fewConfirmedBody, fewConfirmedTitle, SundayPage } from "../src/sunday-page.js";
import { RulesPage } from "../src/rules-page.js";
import { KidsTeamsRules } from "../src/kids-rules-section.js";
import { buildSundayBrief, type Finding, type SundayBrief } from "../../../core/src/sunday-brief.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import { nov22Capture, PEOPLE, TEAMS, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import { applyDecisions, openCount } from "../../../core/src/sunday-decisions.js";
import { anyoneAcross, kidsTeams, withKidsTeam } from "../../../core/src/kids-rules.js";
import { groupToday, todayItems } from "../src/today-groups.js";

const base: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const kids: SundayRules = { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }, { team_id: TEAMS.lyrics, min_confirmed: 1 }] };
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replaceAll("&quot;", "\"").replace(/\s+/g, " ");
const FORBIDDEN = /\b(approve|block|skills?|sessions?|agent|connector|harness|score|rank(ed|ing)?|at risk|drifting|adults?)\b/i;
const positions = [
  { position_id: "position:1", team_id: TEAMS.greeter, name: "Greeter", interval: null },
  { position_id: "position:2", team_id: TEAMS.nursery, name: "Nursery", interval: null },
];
function page(b: SundayBrief) {
  return renderToStaticMarkup(React.createElement(SundayPage, {
    brief: b, names: nov22Capture().names, busy: false, problem: "", sender: "Pat", connected: false, hasRecording: false, configured: false,
    canReword: false, decisions: [], onDecisions: () => undefined, operations: null, onCheck: () => undefined, onRecording: () => undefined, onExample: () => undefined,
  }));
}
const capture = withFictionalBackgroundChecks(nov22Capture());
const brief = buildSundayBrief(capture, kids, "2026-11-20T15:05:00Z");

describe("Church rules: Kids teams", () => {
  it("assumes no team, and says ages aren't checked", () => {
    const t = text(renderToStaticMarkup(React.createElement(RulesPage, { rules: base, onChange: () => undefined, positions })));
    expect(t).toContain("Kids teams");
    expect(t).toContain("Nursery team serves with kids");
    expect(t).toContain("it doesn't check ages");
    expect(t).not.toContain("Ask for a current background check");
    const html = renderToStaticMarkup(React.createElement(KidsTeamsRules, { rules: base, onChange: () => undefined, teams: [[TEAMS.nursery, ["Nursery"]]] }));
    expect(html).not.toMatch(/checked=""/);
  });

  it("shows a marked team's count and the background-check rule with what it reads", () => {
    const html = renderToStaticMarkup(React.createElement(KidsTeamsRules, { rules: kids, onChange: () => undefined, teams: [[TEAMS.nursery, ["Nursery"]], [TEAMS.greeter, ["Greeter"]]] }));
    const t = text(html);
    expect(html).toMatch(/id="kids-7593352"[^>]*checked=""/);
    expect(html).toMatch(/value="2"/);
    expect(t).toContain("Ask for a current background check before anyone serves on these teams");
    expect(t).toContain("never its details");
    expect(t).toContain("It needs People in your Planning Center connection");
    expect(t).not.toMatch(FORBIDDEN);
    expect(text(renderToStaticMarkup(React.createElement(KidsTeamsRules, { rules: base, onChange: () => undefined, teams: [] })))).toContain("Check your services first to see their teams.");
  });
});

describe("Church rules: kids teams beyond the last check, and at most ten (review M1)", () => {
  it("lists a team marked earlier that isn't on the Sunday checked last, by its kept name, with Unmark this team", () => {
    let latest: SundayRules | null = null;
    const rules = withKidsTeam(base, "7599999", 2, "Toddlers");
    const el = KidsTeamsRules({ rules, onChange: r => { latest = r; }, teams: [[TEAMS.nursery, ["Nursery"]]] });
    const t = text(renderToStaticMarkup(el));
    // Said without "the service": every service watched is in the last check (polish 3).
    expect(t).toContain("Toddlers team Not in the last check. 2 confirmed at each time. Unmark this team");
    expect(t).not.toContain("the service checked last");
    // Pressing it unmarks the team.
    const find = (node: React.ReactNode): React.ReactElement<{ onClick?: () => void; children?: React.ReactNode }> | null => {
      if (!React.isValidElement(node)) return Array.isArray(node) ? node.map(find).find(Boolean) ?? null : null;
      const props = node.props as { onClick?: () => void; children?: React.ReactNode };
      if (props.onClick && props.children === "Unmark this team") return node as React.ReactElement<{ onClick?: () => void }>;
      return find(props.children);
    };
    find(el)!.props.onClick!();
    expect(kidsTeams(latest!)).toEqual([]);
  });

  it("stops at ten: an unmarked team can't be ticked, and says why", () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ team_id: String(7600000 + i), min_confirmed: 2 }));
    const html = renderToStaticMarkup(React.createElement(KidsTeamsRules, { rules: { ...base, kidsTeams: ten }, onChange: () => undefined, teams: [[TEAMS.nursery, ["Nursery"]]] }));
    expect(html).toMatch(/id="kids-7593352"[^>]*disabled=""/);
    expect(text(html)).toContain("That's 10 kids teams, the most Ozzie checks.");
    expect(text(html)).toContain("never sent to an AI");
  });
});

describe("Sunday cards for kids rules", () => {
  it("says confirmed people, never adults, and never counts pending", () => {
    const [nursery, lyrics] = brief.findings.filter(f => f.kind === "too-few-confirmed");
    expect(fewConfirmedTitle(nursery!)).toMatch(/^Only 1 confirmed person in Nursery at \d{1,2}:30/);
    expect(fewConfirmedBody(nursery!)).toBe("No one else is asked yet. Your Church rules ask for at least 2. Ozzie counts confirmed people; it doesn't check ages.");
    expect(fewConfirmedTitle(lyrics!)).toMatch(/^No confirmed people in Lyrics at /);
    expect(fewConfirmedBody(lyrics!)).toContain("1 more is penciled in, but the request hasn't been sent.");
    const asked: Finding = { ...nursery!, asked: ["551", "552"], not_sent: [] };
    expect(fewConfirmedBody(asked)).toContain("2 more are asked but haven't answered.");
  });

  it("an answer Ozzie couldn't read is said under why, never as a confirmed person with no time (issue 59)", () => {
    const unread = nov22Capture();
    const rows = unread.reads.find(r => r.collection === "team_members")!.body!.data as { id: string; attributes: Record<string, unknown> }[];
    rows.find(r => r.id === "402")!.attributes.status = "X";
    const b = buildSundayBrief(unread, { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }] }, "2026-11-20T15:05:00Z");
    const f = b.findings.find(x => x.kind === "too-few-confirmed")!;
    expect(f.tone).toBe("look");
    expect(fewConfirmedTitle(f)).toMatch(/^No confirmed people in Nursery at /);
    // No one confirmed and no one said before it: "1 person", never "1 more".
    expect(fewConfirmedBody(f)).toBe("1 person gave an answer Ozzie couldn't read, so this count may be low. Your Church rules ask for at least 1. Ozzie counts confirmed people; it doesn't check ages.");
    // Said under "Why I flagged this" (closed until opened); the card itself never claims a confirmed person with no time.
    expect(f.why).toContain("Planning Center gave an answer Ozzie couldn't read for 1 person on this team, so Ozzie can't count them.");
    const t = text(page(b));
    expect(t).toContain("No confirmed people in Nursery at 9:30 AM. Worth a look. 1 person gave an answer Ozzie couldn't read, so this count may be low.");
    expect(t).not.toContain("No one else is asked yet.");
    expect(t).not.toMatch(/doesn't show which service time/u);
    // A count Worth a look because a confirmed person isn't placed at a time still says so on the card.
    const unplaced: Finding = { ...f, why: [...f.why, "Planning Center doesn't show which service time 1 confirmed person serves, so Ozzie can't count them for this time."] };
    expect(fewConfirmedBody(unplaced)).toContain("Planning Center doesn't show which service time some confirmed people serve, so this count may be low.");
  });

  it("says how many gave an answer Ozzie couldn't read, as B1 Church's card does (issue 59)", () => {
    const capture = nov22Capture();
    const rows = capture.reads.find(r => r.collection === "team_members")!.body!.data as unknown[];
    rows.push({ type: "PlanPerson", id: "451", attributes: { status: "X", team_position_name: "Nursery", notification_sent_at: null },
      relationships: { person: { data: { type: "Person", id: "551" } }, team: { data: { type: "Team", id: TEAMS.nursery } }, times: { data: [{ type: "PlanTime", id: "9001" }] } } });
    const count = (min: number) => buildSundayBrief(capture, { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: min }] }, "2026-11-20T15:05:00Z")
      .findings.find(x => x.kind === "too-few-confirmed")!;
    expect(count(2).tone).toBe("look");
    expect(fewConfirmedBody(count(2))).toBe("1 more gave an answer Ozzie couldn't read, so this count may be low. Your Church rules ask for at least 2. Ozzie counts confirmed people; it doesn't check ages.");
    expect(count(3).tone).toBe("decision");
    expect(fewConfirmedBody(count(3))).toBe("1 more gave an answer Ozzie couldn't read. Your Church rules ask for at least 3. Ozzie counts confirmed people; it doesn't check ages.");
    // Beside someone asked, and with a confirmed person with no time: each said, in that order.
    const both: Finding = { ...count(2), asked: ["552"], why: [...count(2).why, "Planning Center doesn't show which service time 1 confirmed person serves, so Ozzie can't count them for this time."] };
    // Uncertain for both reasons: "so this count may be low" once, on the last of them.
    expect(fewConfirmedBody(both)).toBe("1 more is asked but hasn't answered. 1 more gave an answer Ozzie couldn't read. Your Church rules ask for at least 2. " +
      "Ozzie counts confirmed people; it doesn't check ages. Planning Center doesn't show which service time some confirmed people serve, so this count may be low.");
    // No one confirmed, but someone said before it: "1 more".
    const none: Finding = { ...count(2), confirmed: [], asked: ["552"] };
    expect(fewConfirmedBody(none)).toBe("1 more is asked but hasn't answered. 1 more gave an answer Ozzie couldn't read, so this count may be low. Your Church rules ask for at least 2. " +
      "Ozzie counts confirmed people; it doesn't check ages.");
    // Two, no one confirmed and no one said before: "2 people".
    expect(fewConfirmedBody({ ...count(3), confirmed: [], unreadable: ["551", "553"] }))
      .toBe("2 people gave an answer Ozzie couldn't read. Your Church rules ask for at least 3. Ozzie counts confirmed people; it doesn't check ages.");
  });

  it("someone confirmed and pending at the same time is never \"1 more is asked\" (review L1)", () => {
    const capture = nov22Capture();
    (capture.reads.find(r => r.collection === "team_members")!.body!.data as unknown[]).push({ type: "PlanPerson", id: "451",
      attributes: { status: "U", team_position_name: "Nursery", notification_sent_at: "2026-11-01T12:00:00Z" },
      relationships: { person: { data: { type: "Person", id: PEOPLE.nurseryConfirmed } }, team: { data: { type: "Team", id: TEAMS.nursery } }, times: { data: [{ type: "PlanTime", id: "9001" }] } } });
    const f = buildSundayBrief(capture, { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 2 }] }, "2026-11-20T15:05:00Z").findings.find(x => x.kind === "too-few-confirmed")!;
    expect(fewConfirmedTitle(f)).toMatch(/^Only 1 confirmed person in Nursery at /u);
    expect(fewConfirmedBody(f)).toBe("No one else is asked yet. Your Church rules ask for at least 2. Ozzie counts confirmed people; it doesn't check ages.");
  });

  it("a confirmed person with no time who is asked at this time: said as asked in a decision, once by the no-time line when Worth a look (re-review M1)", () => {
    const capture = nov22Capture();
    const rows = capture.reads.find(r => r.collection === "team_members")!.body!.data as unknown[];
    const row = (id: string, status: string, times: string[]) => ({ type: "PlanPerson", id, attributes: { status, team_position_name: "Nursery", notification_sent_at: "2026-11-01T12:00:00Z" },
      relationships: { person: { data: { type: "Person", id: "551" } }, team: { data: { type: "Team", id: TEAMS.nursery } }, times: { data: times.map(t => ({ type: "PlanTime", id: t })) } } });
    rows.push(row("451", "C", []), row("452", "U", ["9001"]));
    const count = (min: number) => buildSundayBrief(capture, { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: min }] }, "2026-11-20T15:05:00Z")
      .findings.find(x => x.kind === "too-few-confirmed")!;
    expect(fewConfirmedTitle(count(3))).toMatch(/^Only 1 confirmed person in Nursery at /u);
    expect(fewConfirmedBody(count(3))).toBe("1 more is asked but hasn't answered. Your Church rules ask for at least 3. Ozzie counts confirmed people; it doesn't check ages.");
    expect(fewConfirmedBody(count(2))).toBe("Your Church rules ask for at least 2. Ozzie counts confirmed people; it doesn't check ages. " +
      "Planning Center doesn't show which service time some confirmed people serve, so this count may be low.");
  });

  it("a background check for someone whose answer couldn't be read says why they are included, in place of \"Scheduled for\" (re-review L1)", () => {
    const capture = nov22Capture();
    const rows = capture.reads.find(r => r.collection === "team_members")!.body!.data as unknown[];
    rows.push({ type: "PlanPerson", id: "451", attributes: { status: "X", team_position_name: "Nursery", notification_sent_at: null },
      relationships: { person: { data: { type: "Person", id: "551" } }, team: { data: { type: "Team", id: TEAMS.nursery } }, times: { data: [{ type: "PlanTime", id: "9001" }] } } });
    const read = (person: string, data: unknown[]) => ({ collection: "people_background_checks", people_person_id: person, offset: 0, checked_at: "2026-11-20T15:00:05Z",
      outcome: "ok", body: { data, meta: { count: data.length, total_count: data.length } } });
    const onFile = { type: "BackgroundCheck", id: "901", attributes: { status: "complete_clear", current: true, expires_on: "2027-06-01" },
      relationships: { person: { data: { type: "Person", id: PEOPLE.nurseryConfirmed } } } };
    capture.reads.push(read(PEOPLE.nurseryConfirmed, [onFile]), read("551", []));
    const t = text(page(buildSundayBrief(capture, { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }] }, "2026-11-20T15:05:00Z")));
    expect(t).toContain("Planning Center gave an answer Ozzie couldn't read for this person on Nursery at 9:30 AM, so they may be serving. " +
      "Your Church rules ask for a current background check before serving with kids.");
    expect(t).not.toContain("Scheduled for Nursery");
    // Someone confirmed or pending: as before.
    const before = text(page(brief));
    expect(before).toMatch(/Scheduled for Nursery at \d{1,2}:30 AM\. Your Church rules ask for a current background check before serving with kids\./u);
  });

  it("names a background check only as on file or not, or as expiring before Sunday", () => {
    expect(backgroundTitle("Blake Ashgrove", "none-current")).toBe("Blake Ashgrove has no current background check on file.");
    expect(backgroundTitle("Cameron Larkspur", "expires-before-sunday")).toBe("Cameron Larkspur's background check on file expires before Sunday.");
    const t = text(page(brief));
    expect(t).toContain("Blake Ashgrove has no current background check on file.");
    expect(t).toContain("Cameron Larkspur's background check on file expires before Sunday.");
    expect(t).toContain("Planning Center People");
    expect(t).not.toMatch(/complete_clear|2026-11-21|cleared|not clear/i);
    expect(t.replaceAll("not ranked", "")).not.toMatch(FORBIDDEN);
  });

  it("says \"for anyone on your kids teams\" on a card only where the finding still says it (Codex review 11, #M6)", () => {
    const plain = nov22Capture(), only = { ...base, kidsTeams: [{ team_id: TEAMS.nursery, min_confirmed: 1 }] };
    // A nursery volunteer's check read, showing nothing, or a current one.
    const checked = (data: unknown[]) => buildSundayBrief({ ...plain, reads: [...plain.reads,
      { ...plain.reads[0]!, collection: "people_background_checks", people_person_id: PEOPLE.nurseryConfirmed, outcome: "ok", body: { data, meta: { count: data.length, total_count: data.length } } }] } as typeof plain, only, plain.completed_at);
    const none = checked([]), has = checked([{ type: "BackgroundCheck", id: "951", attributes: { status: "complete_clear", current: true, expires_on: null }, relationships: { person: { data: { type: "Person", id: PEOPLE.nurseryConfirmed } } } }]);
    const claim = "showed no current background checks for anyone on your kids teams";
    expect(text(page(none))).toContain(claim);
    // Beside a service whose volunteer has a current one, the card stays, without what isn't true of every kids team.
    const beside = text(page(anyoneAcross([none, has])[0]!));
    expect(beside).toContain("has no current background check on file.");
    expect(beside).not.toContain(claim);
  });

  it("count toward Today's \"Sunday has N things to decide\" under Needs your attention", () => {
    const plain = buildSundayBrief(nov22Capture(), base, "2026-11-20T15:05:00Z");
    const before = openCount(applyDecisions(plain, [])).decisions, after = openCount(applyDecisions(brief, [])).decisions;
    expect(after - before).toBe(4);
    const items = todayItems({ now: "2026-11-20T15:05:00Z", attention: null, watch: null, firstSeen: {},
      sunday: { plan_id: brief.plan.id, checked_at: brief.completed_at, decisions: after, answers: [] } });
    const grouped = groupToday(items, {}, "2026-11-20T15:05:00Z");
    expect(grouped.attention.map(i => i.subject)).toContainEqual(expect.objectContaining({ type: "sunday", decisions: after }));
  });

  it("each card carries its own source and check time, and the kids findings need a decision", () => {
    const html = page(brief);
    expect(text(html)).toContain("Only 1 confirmed person in Nursery");
    expect(brief.findings.filter(f => f.kind === "background-check").map(f => [f.person_id, f.tone, f.source]))
      .toEqual([[PEOPLE.nurseryConfirmed, "decision", "Planning Center People"], [PEOPLE.lyricsPending, "decision", "Planning Center People"]]);
  });
});

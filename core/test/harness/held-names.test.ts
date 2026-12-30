// Every name Ozzie holds is kept from a model however it is typed (Codex review 2, H1 to H6 and M2): each kind of name, by
// each spelling, on each path that reaches a model. One rule finds them all (core/src/service-names.ts heldMatches), so a
// new spelling or a new kind of name is a row here. Fixed fictional data only.
import { describe, expect, it } from "vitest";
import { nov22Capture } from "../../src/fictional-sunday.js";
import { buildRewordRequest, templateDraft } from "../../src/draft-request.js";
import { bundledSkills } from "../../src/harness/bundled-skills.js";
import type { AgentStepRequest } from "../../src/harness/contract.js";
import { COMMON_WORDS } from "../../src/harness/fixed.js";
import { ASK_SKILL, Harness, localNames, withNames, type HarnessData } from "../../src/harness/index.js";
import { LocalNames } from "../../src/harness/tools.js";
import { TsLoop } from "../../src/harness/ts-loop.js";
import { serviceOnce } from "../../src/service-names.js";
import { buildSundayBrief } from "../../src/sunday-brief.js";
import type { SundayCapture } from "../../src/sunday-capture.js";
import { wednesdayCapture } from "../fixtures/service-days/wednesday.js";

const rules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const skills = await bundledSkills();
const counted = { ...wednesdayCapture(), plan_id: "94000001" } as SundayCapture;

/** A name as the church has it, and one way it is typed. */
const SPELLINGS: readonly (readonly [why: string, held: string, typed: string])[] = [
  ["as written", "Copper Loft", "Copper Loft"],
  ["in any case", "Copper Loft", "COPPER loft"],
  ["with accents", "Copper Loft", "C\u00f6pper L\u00f3ft"],
  ["without its accents", "C\u00f6pper L\u00f3ft", "Copper Loft"],
  ["its own long separator", "Copper // Loft", "Copper // Loft"],
  ["its separator left out", "Copper // Loft", "copper loft"],
  ["another separator, however long", "Copper Loft", "Copper ---> Loft"],
  ["run together", "Copper Loft", "CopperLoft"],
  ["square brackets", "Copper Loft [West]", "Copper Loft [West]"],
  ["its brackets left out", "Copper Loft [West]", "Copper Loft West"],
  ["spelled out", "FOH", "F O H"],
  ["spelled out with points", "FOH", "F.O.H."],
  ["points of its own left out", "F.O.H.", "foh"],
  ["a word broken in two", "Copper Loft", "Cop per Loft"],
  ["and for &", "Copper & Loft", "copper and Loft"],
  ["& for and", "Copper and Loft", "Copper & loft"],
  ["a plural", "Copper Loft", "Copper Lofts"],
  ["a possessive", "Copper Loft", "Copper Loft\u2019s"],
  ["look-alike letters", "Copper Loft", "C\u043epper Loft"],
  ["short", "C3", "C3"],
  ["short, small", "C3", "c3"],
  ["short, apart", "C3", "C 3"],
  ["short, hyphenated", "C3", "C-3"],
  ["in a script with no spaces", "\u9285\u306e\u5c4b\u6839\u88cf", "\u9285\u306e\u5c4b\u6839\u88cf"],
];
const compact = (s: string) => s.replace(/ and | & /gu, " ").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\u043e/gu, "o").replace(/[^\p{L}\p{N}]+/gu, "");

/** A check that holds the name as this kind, and the label a question naming it carries. */
type Kind = { label: RegExp; put: (c: SundayCapture, name: string) => SundayCapture; service?: true; role?: true };
const labelled = (key: string) => (c: SundayCapture, name: string): SundayCapture => ({ ...c, labels: { ...c.labels, [key]: name } }) as SundayCapture;
const body = (c: SundayCapture, collection: string) => c.reads.find(r => r.collection === collection && Array.isArray(r.body?.data) && r.body.data.length > 0)!.body!;
const KINDS: Readonly<Record<string, Kind>> = {
  "a role this plan needs": { label: /\[Role \d+\]/u, role: true, put: (c, name) => JSON.parse(JSON.stringify(c).replaceAll('"Greeter"', JSON.stringify(name))) as SundayCapture },
  "a role only a team's assignments name": { label: /\[Role \d+\]/u, role: true, put: (c, name) => {
    const out = structuredClone(c);
    (body(out, "team_position_assignments").included as unknown[]).push({ type: "TeamPosition", id: "880001", attributes: { name } });
    return out;
  } },
  "a room from Calendar": { label: /\[Room \d+\]/u, put: labelled("room:7001") },
  "a room from Check-Ins": { label: /\[Room \d+\]/u, put: labelled("checkins_location:7002") },
  "a follow-up workflow": { label: /\[Workflow \d+\]/u, put: labelled("workflow:7003") },
  "a follow-up step": { label: /\[Step \d+\]/u, put: labelled("step:7004") },
  "a form": { label: /\[Event \d+\]/u, put: labelled("form:7005") },
  "a signup": { label: /\[Event \d+\]/u, put: labelled("signup:7006") },
  "a Check-Ins event": { label: /\[Event \d+\]/u, put: labelled("checkins_event:7007") },
  "a group": { label: /\[Event \d+\]/u, put: labelled("group:7008") },
  "another system's event": { label: /\[Event \d+\]/u, put: labelled("event:7009") },
  "a service watched": { label: /\[Service \d+\]/u, service: true, put: c => c },
};
const HOLDERS = ["the check on screen", "another check held"] as const;

function dataWith(kind: Kind, name: string, holder: typeof HOLDERS[number]): HarnessData {
  const of = (c: SundayCapture) => ({ capture: c, brief: buildSundayBrief(c, rules, c.completed_at), operations: null, rules });
  const own = holder === "the check on screen" ? kind.put(counted, name) : counted, other = holder === "the check on screen" ? nov22Capture() : kind.put(nov22Capture(), name);
  const services = kind.service ? [name, "Harvest Gathering"] : [];
  return { ...of(own), decisions: [], attention: null, granted: ["services"], mode: "live", connected: true, masked: localNames([of(own), of(other)], services),
    ...(kind.service ? { services: services.map(s => ({ name: s, read: true })) } : {}) } as HarnessData;
}
const requests: AgentStepRequest[] = [];
const make = (data: HarnessData) => new Harness({ workspace_id: "w", data, skills, runtime: new TsLoop(), macZone: "America/New_York",
  model: async r => { requests.push(structuredClone(r)); return { content: '{"answer":"not-covered"}', tool_calls: [], finish: "stop" }; } });
/** Every string in what was sent, one at a time, so two of them never join into a name. */
const strings = (v: unknown): string[] => typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];
/** Nothing sent since `from` holds the name, spaces and punctuation aside (a short one as a word, so an id never counts). */
const kept = (from: number, name: string) => {
  const want = compact(name);
  for (const r of requests.slice(from)) for (const s of strings(r)) {
    if (want.length > 3) expect(compact(s)).not.toContain(want);
    else expect(s).not.toMatch(new RegExp(`(?<![\\p{L}\\p{N}])${[...want].join("[^\\p{L}\\p{N}]*")}(?![\\p{L}\\p{N}])`, "iu"));
  }
};
const task = (question: string) => ({ id: "00000000-0000-4000-8000-0000000000c1", kind: "ask" as const, skill_id: ASK_SKILL, question, workspace_id: "w", created_at: counted.completed_at });

describe.each(Object.entries(KINDS))("%s", (_, kind) => {
  describe.each(HOLDERS)("held by %s", holder => {
    it.each(SPELLINGS)("%s: %j typed %j goes to no model", async (_why, held, typed) => {
      const h = make(dataWith(kind, held, holder)), from = requests.length;
      // Ask, and the turn after it.
      for (const question of [`Is ${typed} covered?`, `And ${typed}, who is on it?`]) {
        const out = await h.ask(question);
        if (!out.ok) throw new Error(`${question}: ${out.refusal}`);
        expect(out.task.question).toMatch(kind.label);
        expect(out.outcome.code ?? null, question).not.toBe("egress");
        // Put back on this Mac only.
        expect(h.restore(out.task.question!)).toContain(held);
      }
      expect(requests.length).toBeGreaterThan(from);
      // The second check, for a question that never went through the first. (Ask turns square brackets to parentheses.)
      expect(h.check(task(`Is ${typed.replace("[", "(").replace("]", ")")} covered?`))).toBe("egress");
      kept(from, held);
    });

    it.each([...new Set(SPELLINGS.map(([, held]) => held))])("%j: who could help and a job's write-up are sent without it", async held => {
      const h = make(dataWith(kind, held, holder)), from = requests.length;
      for (const skill of ["who-could-help", "sunday-ready"]) await h.runSkill(skill);
      expect(requests.length).toBeGreaterThan(from);
      kept(from, held);
    });

    // A role's own name goes in a note as it is, by design; what else Ozzie holds never does.
    it.runIf(!kind.role).each(SPELLINGS)("%s: a note for the role that says %j as %j is reworded as [Role]", (_why, held, typed) => {
      const { masked, capture, brief } = dataWith(kind, held, holder), finding = brief!.findings.find(f => f.position)!;
      const ctx = { finding: { ...finding, position: { ...finding.position!, name: `${typed} Host` } }, person_id: Object.keys(capture!.names)[0]!, sunday: null };
      // Begun with the name known, or before it was.
      for (const known of [masked!, null]) {
        const request = buildRewordRequest(templateDraft(ctx, capture!.names, known), "warmer", capture!.names, masked!);
        expect(request.user).toContain("[Role]");
        expect(request.user).not.toContain("Host");
      }
    });
  });
});

describe("a name held changes nothing else", () => {
  const held = (roles: string[], services: string[] = [], over: Partial<HarnessData> = {}) => {
    const c = roles.reduce((x, name) => KINDS["a role only a team's assignments name"]!.put(x, name), nov22Capture() as SundayCapture);
    const d = dataWith(KINDS["a room from Calendar"]!, "Copper Loft", "the check on screen");
    return make({ ...d, masked: localNames([{ capture: c, brief: null, operations: null, rules }], services), ...(services.length ? { services: services.map(name => ({ name, read: true })) } : {}), ...over });
  };
  const sent = (h: Harness, typed: string) => { const p = h.prepare(typed); return p.ok ? p.question : p.refusal; };

  it("a role only kept in, named as a watched service is, leaves the question about that service (M2)", () => {
    const names = ["Lantern Night", "Harvest Gathering"], h = held(["Lantern Night"], names);
    const p = h.prepare("Is Lantern Night covered?");
    if (!p.ok) throw new Error(p.refusal);
    expect(p.question).toBe("Is [Service 1] covered?");
    expect([...p.asked.services.values()]).toEqual(["Lantern Night"]);
    // One longer than the service's name is that role, still asked about at that service.
    const longer = held(["Lantern Night Host"], names).prepare("Is Lantern Night Host covered?");
    if (!longer.ok) throw new Error(longer.refusal);
    expect(longer.question).toMatch(/^Is \[Role \d+\] \(\[Service 1\]\) covered\?$/u);
    expect([...longer.asked.services.values()]).toEqual(["Lantern Night"]);
  });

  it("one longer than words two services share is asked about at each of them, and at no other (Codex review 3, M1)", () => {
    const p = held(["Riverside Campus Host"], ["Riverside Campus Early", "Riverside Campus Late", "Harvest Gathering"]).prepare("What needs a decision for Riverside Campus Host?");
    if (!p.ok) throw new Error(p.refusal);
    expect(p.question).toMatch(/^What needs a decision for \[Role \d+\] \(\[Service \d\], \[Service \d\]\)\?$/u);
    expect([...p.asked.services.values()].filter(name => p.question.includes([...p.asked.services].find(([, n]) => n === name)![0])).sort()).toEqual(["Riverside Campus Early", "Riverside Campus Late"]);
  });

  it("a role only kept in, named as this plan's own room is, leaves the question about the room", () => {
    expect(sent(held(["Copper Loft"]), "Is Copper Loft free?")).toBe("Is [Room 1] free?");
  });

  it("a church with ordinary role names still asks its questions", () => {
    for (const name of ["Host", "Drums", "Sound", "Greeter Lead"]) {
      const own = make(dataWith(KINDS["a role this plan needs"]!, name, "the check on screen"));
      expect(sent(own, `Is ${name} covered?`), name).toMatch(/^Is \[Role \d+\] covered\?$/u);
      expect(sent(own, "What still needs a decision this Sunday?"), name).toBe("What still needs a decision this Sunday?");
    }
    // Words every question is built of name a role only as the church writes it, and a day or a time never does.
    const h = held(["IT", "Next Week", "Sunday", "9:30 AM", "Host", "Drums"]);
    expect(sent(h, "Is it covered next week, and is Sunday at 9:30 AM?")).toBe("Is it covered next week, and is Sunday at 9:30 AM?");
    expect(h.check(task("Is it covered next week, and is Sunday at 9:30 AM?"))).toBeNull();
    expect(sent(h, "Is IT covered?")).toMatch(/^Is \[Role \d+\] covered\?$/u);
    expect(sent(h, "Who is on Drums?")).toMatch(/^Who is on \[Role \d+\]\?$/u);
  });

  it("words that only look like a short name are not it", () => {
    const h = held(["C3", "FOH", "AV"]);
    for (const typed of ["Is anyone in group C, 30 people, covered?", "Have we enough people?", "Is 3 enough for the door?"]) expect(sent(h, typed)).toBe(typed);
  });

  /** A check that holds these forms, signups, Check-Ins events and groups, on screen. */
  const listed = (labels: Record<string, string>, services: string[] = [], asTyped: string[] = []) => {
    const c = { ...counted, labels: { ...counted.labels, ...labels } } as SundayCapture;
    const d = { ...dataWith(KINDS["a room from Calendar"]!, "Copper Loft", "the check on screen"), capture: c };
    return make({ ...d, masked: localNames([{ capture: c, brief: null, operations: null, rules }], services, asTyped),
      ...(services.length ? { services: services.map(name => ({ name, read: true })) } : {}) } as HarnessData);
  };

  it("a signup named after someone is kept in whole, its everyday words and all", () => {
    const h = listed({ "signup:1": "Fallowmere family baptism", "form:2": "Follow-up for Corin Ashvale" });
    expect(sent(h, "How many are coming to the Fallowmere family baptism?")).toBe("How many are coming to the [Event 1]?");
    expect(sent(h, "Who has the follow-up for corin ashvale?")).toBe("Who has the [Event 2]?");
    expect(h.restore("[Event 1]")).toBe("Fallowmere family baptism");
  });

  it("one with a word in a script written without spaces is kept in, however ordinary its other words (Codex review 4, H5)", () => {
    const h = listed({ "signup:1": "晨光 Youth", "form:2": "晨光 Night", "group:3": "새벽 Group" });
    for (const [typed, name] of [["晨光 Youth", "晨光 Youth"], ["晨光 night", "晨光 Night"], ["새벽group", "새벽 Group"]] as const) {
      expect(sent(h, `How many are coming to ${typed}?`), typed).toMatch(/^How many are coming to (?:the )?\[Event \d\]\?$/u);
      expect(h.restore(sent(h, `How many are coming to ${typed}?`))).toContain(name);
    }
    // A role too, whose other words are ones a question is built of.
    expect(sent(held(["晨光 Night"]), "Is 晨光 night covered?")).toMatch(/^Is \[Role \d+\] covered\?$/u);
  });

  it("words every church uses name no one, so they are asked with as before", () => {
    const h = listed({ "checkins_event:1": "Sunday Service", "checkins_event:2": "Kids Check-In", "group:3": "Youth", "form:4": "Volunteers", "signup:5": "Sunday Night Worship" });
    for (const typed of ["Is Sunday Service covered?", "Who is on Kids Check-In?", "Is Youth covered?", "Volunteers needed this week?", "Is the Sunday Night Worship covered?"]) {
      expect(sent(h, typed)).toBe(typed);
      expect(h.check(task(typed)), typed).toBeNull();
    }
  });

  it("a service watched before is kept in as a service watched is, and what is the only one's own name goes as typed (Codex review 20, #1)", () => {
    const once = (names: string[], beside: string[]) => {
      const c = counted, things = names.map(n => serviceOnce(n, COMMON_WORDS)!);
      return make({ ...dataWith(KINDS["a room from Calendar"]!, "Copper Loft", "the check on screen"), capture: c,
        masked: withNames(localNames([{ capture: c, brief: null, operations: null, rules }], [], beside), [new LocalNames([], [], {}, [], things)]) } as HarnessData);
    };
    const h = once(["Student Worship", "Youth Night", "Kids Team", "Service 2", "Wednesday Youth", "Riverside Campus Sunday", "Youth Night Prayer", "Sunday", "9:00 AM"], ["Youth Night Worship", "Student Worship Night"]);
    for (const [typed, name] of [["Student Worship", "Student Worship"], ["StudentWorship", "Student Worship"], ["Kids Team", "Kids Team"], ["service 2", "Service 2"], ["Wednesday Youth", "Wednesday Youth"], ["Riverside Campus", "Riverside Campus Sunday"], ["Youth Night Prayer", "Youth Night Prayer"]] as const) {
      const q = sent(h, `Is ${typed} covered?`);
      expect(q, typed).toMatch(/^Is \[Event \d\] covered\?$/u);
      expect(h.restore(/\[Event \d\]/u.exec(q)![0])).toBe(name);
      expect(h.check(task(`Is ${typed} covered?`)), typed).toBe("egress");
      expect(h.check(task(q)), typed).toBeNull();
    }
    for (const typed of ["Is Youth Night Worship covered?", "Is Student Worship Night covered?", "Is the student worship covered?", "Is Sunday covered?", "Is 9:00 AM covered?"]) {
      expect(sent(h, typed)).toBe(typed);
      expect(h.check(task(typed)), typed).toBeNull();
    }
    // One alone, with no other service known by name.
    expect(sent(once(["Student Worship"], []), "Is Student Worship covered?")).toBe("Is [Event 1] covered?");
  });

  it("a name of only everyday words counts where it is typed with its capitals", () => {
    const h = listed({ "form:1": "Hope", "signup:2": "Prayer Night" });
    expect(sent(h, "I hope the prayer night is covered, is it?")).toBe("I hope the prayer night is covered, is it?");
    expect(h.check(task("I hope the prayer night is covered, is it?"))).toBeNull();
    expect(sent(h, "Is Hope covered?")).toBe("Is [Event 1] covered?");
    expect(sent(h, "Is Prayer Night covered?")).toBe("Is [Event 2] covered?");
    expect(h.check(task("Is Prayer Night covered?"))).toBe("egress");
  });

  it("one named as a role, a room or a watched service is leaves the question about that", () => {
    expect(sent(listed({ "signup:1": "Greeter" }), "Is Greeter covered?")).toMatch(/^Is \[Role \d+\] covered\?$/u);
    expect(sent(listed({ "room:7001": "Copper Loft", "group:1": "Copper Loft" }), "Is Copper Loft free?")).toBe("Is [Room 1] free?");
    expect(sent(listed({ "checkins_event:1": "Lantern Gathering" }, ["Lantern Gathering", "Harvest Gathering"]), "Is Lantern Gathering covered?")).toBe("Is [Service 1] covered?");
  });

  it("one named as the only service watched, or as a team, is sent as that is", () => {
    const h = listed({ "checkins_event:1": "Lantern Gathering", "group:2": "Quillwork", "team:2": "Quillwork" }, [], ["Lantern Gathering"]);
    for (const typed of ["Is Lantern Gathering covered?", "Is Quillwork covered?"]) {
      expect(sent(h, typed)).toBe(typed);
      expect(h.check(task(typed)), typed).toBeNull();
    }
  });

  it("masks forms and signups named 'Sunday +' or '#42' in Ask, Harness.check and notes while keeping plain words ordinary (Codex review 13, #H1)", () => {
    for (const key of ["form:1", "signup:2", "checkins_event:3", "group:4", "event:5"] as const) {
      for (const [name, ask, plain, role] of [
        ["Sunday +", "Is Sunday + open?", "Is Sunday open?", "Sunday + Host"],
        ["#42", "Is #42 open?", "Do we need 42 chairs?", "#42 Host"],
      ] as const) {
        const h = listed({ [key]: name });
        expect(sent(h, ask), `${key}=${name} ask`).toBe(ask.replace(name, "[Event 1]"));
        expect(h.check(task(ask)), `${key}=${name} check`).toBe("egress");
        expect(sent(h, plain), `${key}=${name} plain`).toBe(plain);
        expect(h.check(task(plain)), `${key}=${name} plain check`).toBeNull();
        const finding = h.data.brief!.findings.find(f => f.position)!;
        const ctx = { finding: { ...finding, position: { ...finding.position!, name: role } }, person_id: Object.keys(h.data.capture!.names)[0]!, sunday: null };
        const req = buildRewordRequest(templateDraft(ctx, h.data.capture!.names, h.data.masked!), "warmer", h.data.capture!.names, h.data.masked!);
        expect(req.user, `${key}=${name} note`).toContain("We still need someone for [Role]");
        expect(req.user, `${key}=${name} note no leak`).not.toContain(name);
      }
    }
  });

  it("masks a numeric kept role '101' (and sibling three-digit forms/rooms) in Ask and Harness.check (Codex review 13, #H2)", () => {
    // Exact H2 repro: team_position_assignments has another position called "101" not on the current plan.
    const onTeam = make(dataWith(KINDS["a role only a team's assignments name"]!, "101", "the check on screen"));
    expect(sent(onTeam, "Who can cover 101?")).toMatch(/^Who can cover \[Role \d+\]\?$/u);
    expect(onTeam.check(task("Who can cover 101?"))).toBe("egress");
    // Sibling: role "101" kept from another check, form/signup/group/event "101", room/workflow/step "101".
    const otherCheck = make(dataWith(KINDS["a role only a team's assignments name"]!, "101", "another check held"));
    expect(sent(otherCheck, "Who can cover 101?")).toMatch(/^Who can cover \[Role \d+\]\?$/u);
    expect(otherCheck.check(task("Who can cover 101?"))).toBe("egress");
    for (const kindName of ["a form", "a signup", "a Check-Ins event", "a group", "another system's event", "a room from Calendar", "a room from Check-Ins", "a follow-up workflow", "a follow-up step"] as const) {
      const k = KINDS[kindName]!;
      const h = make(dataWith(k, "101", "the check on screen"));
      expect(sent(h, "Who can cover 101?"), kindName).toMatch(k.label);
      expect(h.check(task("Who can cover 101?")), `${kindName} check`).toBe("egress");
    }
    // One- or two-digit plan role stays ordinary in Ask and Harness.check too (one decision across all kinds).
    const planSmall = make(dataWith(KINDS["a role this plan needs"]!, "7", "the check on screen"));
    expect(sent(planSmall, "Do we need 7 chairs?")).toBe("Do we need 7 chairs?");
    expect(planSmall.check(task("Do we need 7 chairs?"))).toBeNull();
  });

  /** A name with a day or a number in it, and ways a person types it, all hidden by 0.18.1 (its roles, rooms, workflows and steps) or named in the owner's rule. */
  const IN_ANY_CASE: readonly (readonly [name: string, ...typed: string[]])[] = [
    ["Sunday & Wednesday", "sunday & wednesday", "sunday and wednesday", "sunday  &  wednesday", "SUNDAY & WEDNESDAY", "sunday-wednesday", "sunday & wednesday's"],
    ["Monday-Friday", "monday\u2013friday", "monday-friday", "monday \u2014 friday", "monday/friday", "mondayfriday", "\u201cmonday-friday\u201d"],
    ["Sunday Morning", "sunday morning", "sunday mornings", "sunday-morning", "sundaymorning", "Sunday morning", "sunday, morning"],
    ["Sunday AM", "sunday am", "sunday a.m."],
    ["May Day", "may day"],
    ["Week 2", "week 2", "week-2", "week2", "week  2", "week 2's", "week (2)"],
    ["Room 7", "room 7", "room #7", "room7", "ROOM 7", "room\u20137"],
    ["Kids 5-6", "kids 5-6", "kids 5\u20136", "kids 5 to 6", "kids5-6"],
    ["Day2", "day2", "day 2"],
    ["9:30 AM Worship", "9:30 am worship", "9:30am worship"],
  ];
  it("every kind of name with a day or a number in it is kept in however it is typed (Codex review 16, #1, #2, #3)", async () => {
    const wrong: string[] = [];
    // (Each kind on screen or from another check, turn about: the two are asked the same way, held-names-matrix.test.ts.)
    for (const [k, [kindName, kind]] of Object.entries(KINDS).entries()) for (const [n, [name, ...typed]] of IN_ANY_CASE.entries()) {
      await new Promise(r => setImmediate(r)); // The runner hears from a long test only between its turns.
      const holder = HOLDERS[(k + n) % 2]!;
      // (Everyday words with a day and no number are a form's, a group's or a watched service's only with their capitals.)
      const everyday = !/\d/u.test(name) && (kind.service || kind.label.source.includes("Event")), h = make(dataWith(kind, name, holder));
      for (const t of [name, ...(everyday ? [] : typed)]) for (const q of [`who is on the ${t} list?`]) {
        const asked = h.prepare(q), sentAs = asked.ok ? asked.question : asked.refusal;
        if (!kind.label.test(sentAs) || h.check(task(q)) !== "egress" || (asked.ok && h.check(task(asked.question)) !== null)) wrong.push(`${kindName}, ${holder} | ${name} | ${q} -> ${sentAs}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("a room or a follow-up whose name has a role's inside it is that room, and none of its words are left (Codex review 16, #1)", () => {
    for (const [name, typed] of [["Greeters' Table", "greeters' table"], ["Greeter 1", "greeter 1"], ["Host Greeter Desk", "host greeter desk"]] as const) for (const [kind, label] of [["a room from Calendar", "[Room 1]"], ["a follow-up step", "[Step 1]"]] as const)
      expect(sent(make(dataWith(KINDS[kind]!, name, "the check on screen")), `Is ${typed} free, and is Greeter covered?`), name).toMatch(new RegExp(`^Is \\${label.slice(0, -1)}\\] free, and is \\[Role \\d+\\] covered\\?$`, "u"));
  });

  it("the questions of the sixteenth review keep their names in (Codex review 16, #1, #2, #3)", () => {
    const of = (kind: string, name: string) => make(dataWith(KINDS[kind]!, name, "the check on screen"));
    expect(sent(of("a role this plan needs", "Sunday & Wednesday"), "Is the sunday & wednesday role covered?")).toMatch(/^Is the \[Role \d+\] role covered\?$/u);
    expect(sent(of("a room from Calendar", "Monday-Friday"), "Is the monday\u2013friday room free?")).toBe("Is the [Room 1] room free?");
    expect(sent(of("a form", "Room 7"), "How many responses did the room 7 form get?")).toBe("How many responses did the [Event 1] form get?");
    expect(sent(of("a service watched", "Room 7"), "Is the room 7 service covered?")).toBe("Is the [Service 1] service covered?");
  });

  /** A name, ways it is typed that are it, and ways that are ordinary words. */
  const TYPED_APART: readonly (readonly [name: string, typed: readonly string[], plain: readonly string[]])[] = [
    ["101", ["1-0-1", "1 0 1", "1\u20130\u20131", "1.0.1", "1 - 0 - 1"], ["10 1", "1 01", "10-1"]],
    ["2026", ["2 0 2 6", "2-0-2-6", "2, 0, 2, 6"], ["20 26", "2 026", "20-26"]],
    ["35-49", ["3 5 4 9", "3-5-4-9"], ["35 4 9", "3 5 49"]],
    ["Room 101", ["room 1-0-1", "room 1 0 1", "r-o-o-m 1-0-1"], ["room 10 1"]],
    ["Setup", ["set-up", "Set-Up", "set\u2011up", "set\u2013up", "se-t-up", "set-ups", "set_up", "set/up"], ["set up", "set - up"]],
    ["Dropoff", ["drop-off", "drop off"], []],
    ["Set-up", ["setup", "set up", "set-up", "se-tup"], []],
    ["Host", ["ho-st"], ["ho st"]],
    ["FOH", ["f-o-h"], ["fo-h"]],
  ];
  it("a number with its digits typed apart, and one word typed with a hyphen inside it, are that name (Codex review 17, #1, #2)", async () => {
    const wrong: string[] = [];
    for (const [k, [kindName, kind]] of Object.entries(KINDS).entries()) for (const [n, [name, typed, plain]] of TYPED_APART.entries()) {
      await new Promise(r => setImmediate(r));
      const holder = HOLDERS[(k + n) % 2]!, h = make(dataWith(kind, name, holder));
      // (An everyday word is a form's, a group's or a watched service's only with its capitals: "Host".)
      const everyday = !/\d/u.test(name) && (kind.service || kind.label.source.includes("Event"));
      for (const [as, isIt] of [...typed.map(t => [everyday ? t.replace(/^\p{L}|(?<=[-\u2010-\u2015/_ ])\p{L}/gu, l => l.toUpperCase()) : t, true] as const), ...plain.map(t => [t, false] as const)]) {
        const q = `Who can cover ${as}?`, asked = h.prepare(q), sentAs = asked.ok ? asked.question : asked.refusal;
        if (kind.label.test(sentAs) !== isIt || (h.check(task(q)) === "egress") !== isIt || (isIt && !new RegExp(`^Who can cover (?:the )?${kind.label.source}\\?$`, "u").test(sentAs))) wrong.push(`${kindName}, ${holder} | ${name} | ${as} -> ${sentAs}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  // A capital inside a word marks where it may be parted, at any length; so does a last letter left by itself ("Pre K" for "Prek").
  const AT_A_CAPITAL: readonly (readonly [name: string, typed: readonly string[], plain: readonly string[]])[] = [
    ["PreK", ["PreK", "prek", "Pre K", "pre k", "Pre-K", "pre - k", "PRE K", "Pre Ks", "Pre K's"], ["pr ek"]],
    ["Pre K", ["PreK", "prek", "Pre-K"], []], ["Pre-K", ["PreK", "prek", "Pre K"], []],
    ["Prek", ["Pre K", "pre k", "Pre-K"], ["pr ek"]], ["PREK", ["Pre K", "pre k", "PRE K"], ["pr ek"]],
    ["AVTeam", ["AV Team", "av team", "A V Team", "AV-Team"], []], ["AVRm", ["AV Rm", "av rm", "AV-Rm"], []],
    ["OJs", ["O Js", "O-Js"], []], ["YMen", ["Y Men", "y men", "Y-Men"], []], ["TechX", ["Tech X", "tech x"], []],
    ["K2Go", ["K2 Go", "K 2 Go"], []], ["SETUP", ["SET UP", "Set Up"], ["set up"]], ["Setup", ["set-up"], ["set up"]],
  ];
  it("a word is that name parted at a capital inside it, at any length (Codex review 18, #2)", async () => {
    const wrong: string[] = [];
    for (const [k, [kindName, kind]] of Object.entries(KINDS).entries()) for (const [n, [name, typed, plain]] of AT_A_CAPITAL.entries()) {
      await new Promise(r => setImmediate(r));
      const holder = HOLDERS[(k + n) % 2]!, h = make(dataWith(kind, name, holder));
      for (const [as, isIt] of [...typed.map(t => [t, true] as const), ...plain.map(t => [t, false] as const)]) {
        // (An everyday word is a form's, a group's or a watched service's only with its capitals: "SETUP".)
        if (isIt && /^setup$/iu.test(name) && (kind.service || kind.label.source.includes("Event")) && as !== as.toUpperCase()) continue;
        const q = `Is ${as} free?`, asked = h.prepare(q), sentAs = asked.ok ? asked.question : asked.refusal;
        if (kind.label.test(sentAs) !== isIt || (h.check(task(q)) === "egress") !== isIt || (isIt && !new RegExp(`^Is (?:the )?${kind.label.source}(?:'s)? free\\?$`, "u").test(sentAs))) wrong.push(`${kindName}, ${holder} | ${name} | ${as} -> ${sentAs}`);
        // A note for a role that has it in its name, written before the name was known and after.
        if (kind.role) continue;
        const { masked, capture, brief } = dataWith(kind, name, holder), finding = brief!.findings.find(f => f.position)!;
        const ctx = { finding: { ...finding, position: { ...finding.position!, name: `${as} Helper` } }, person_id: Object.keys(capture!.names)[0]!, sunday: null };
        for (const known of [masked!, null]) if (/ Helper/u.test(buildRewordRequest(templateDraft(ctx, capture!.names, known), "warmer", capture!.names, masked!).user) === isIt) wrong.push(`${kindName}, note | ${name} | ${as}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("ordinary questions are asked as typed at a church with names of days, numbers and little words (Codex review 16, #1)", () => {
    const h = held(["Sunday", "7", "9:30 AM", "November 22", "IT", "The One", "Next Week", "Sunday & Wednesday", "Week 2", "Room 7", "Monday-Friday"]);
    for (const q of ["Who is serving on sunday?", "is it covered next week?", "Is that the one on wednesday?", "Do we need 7 more people at 9:30 am?", "What changed since november 22?", "Which room has 7 chairs?",
      "Is anyone free on monday or friday?", "Are we set for the week?"]) {
      expect(sent(h, q), q).toBe(q);
      expect(h.check(task(q)), q).toBeNull();
    }
  });
});

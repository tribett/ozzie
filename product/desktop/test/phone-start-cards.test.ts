// Getting started on a phone, part 2 (phone-start-cards.tsx; owner decisions 2026-12-09, issue 76, "Getting started on a
// phone" 2, 3, 4 and 9), piece by piece: which card applies, in which order, one at a time; what this device keeps of the
// answers (and how it reads junk); the services offered, the kids teams suggested and how they are marked, each the same
// as the existing way (Watch another service, "Does {team} serve with kids?"); the notice line, pinned to native's; the
// two shared texts, with nothing of a church or a person in them; and each card as a person meets it: its words, its
// ticks, its buttons, where the keyboard goes and what is said. The whole app is walked in phone-start-cards-app.test.ts.
// Fictional data only.
import React from "react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
import {
  cardAnswersStore, cardsApply, cardToShow, MAC_LINK_TEXT, markKidsTeams, parseCardAnswers, PHONE_CARDS, PhoneShareRows, PhoneStartCards,
  servicesToOffer, START_CARDS, START_CARDS_KEY, TEAMMATE_TEXT, usePhoneStartProgress, type CardAnswers, type StartCard, type StartCards,
} from "../src/phone-start-cards.js";
import { kidsFacts, kidsTeamsToSuggest, kidsTeamToAsk, momentsStore, NO_MOMENTS, parseMoments, type Moments } from "../src/moments.js";
import { addService, addServices, MAX_WATCHED, type AlsoWatched, type ServiceChoice } from "../src/watched-services.js";
import { markKidsTeam } from "../src/kids-question.js";
import { kidsTeams, KIDS_DEFAULT_MIN, KIDS_MAX_TEAMS } from "../../../core/src/kids-rules.js";
import { noticeLine } from "../src/day-phrases.js";
import { ASK_FOR_NOTICES, NOTICES_OFF, noticesOff, OPEN_NOTICE_SETTINGS } from "../src/closed-checks.js";
import { defaultRules } from "../src/sunday-source.js";
import { markPhone } from "../src/phone.js";
import { onThisPhone } from "../src/phone-words.js";
import { parsePick, type ServicePick, type NoticeDay } from "../src/onboarding-bridge.js";
import { NOTHING_PLANNED, pickReply as reply, planNext, SATURDAY_NIGHT, SUNDAY_MORNING, YOUTH_NIGHT } from "./onboarding-fakes.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";

const dom = installFakeDom({ focus: true });
const tick = () => new Promise(r => setTimeout(r, 0));
type El = { tagName?: string; textContent: string; childNodes: El[] } & Record<string, unknown>;
const all = (n: El): El[] => [n, ...n.childNodes.flatMap(all)];
const attr = (n: El | undefined | null, a: string) => (n as unknown as { getAttribute?: (a: string) => string | null } | undefined)?.getAttribute?.(a) ?? null;
const props = (n: unknown) => (n as Record<string, Record<string, (e?: unknown) => void>>)[Object.keys(n as object).find(k => k.startsWith("__reactProps$"))!]!;
const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
const pickReply = (...services: unknown[]): ServicePick => parsePick(reply(...services))!;
/** The Friday before the fictional church's weekend, as the app walks are. */
const NOW = "2026-11-20T15:05:00Z";
afterEach(() => { markPhone({ classList: { add: () => {} } }, MAC); });

/** A Map-backed storage, as moments.test.ts uses; `broken` throws on every call, as a phone's full storage can.
 *  `refuseRemove` (a number) throws on that many next removals only. */
function memoryStorage(broken = false, refuseRemove = 0) {
  const kept = new Map<string, string>();
  const fail = () => { if (broken) throw new Error("storage refused"); };
  return { kept, storage: () => ({
    getItem: (k: string) => { fail(); return kept.get(k) ?? null; },
    setItem: (k: string, v: string) => { fail(); kept.set(k, v); },
    removeItem: (k: string) => { fail(); if (refuseRemove > 0) { refuseRemove--; throw new Error("storage refused"); } kept.delete(k); },
  }) };
}

describe("what this device keeps of the cards (answers only)", () => {
  it("reads only the four cards' answers, each 'yes' or 'not-now'; anything else is as if never answered", () => {
    expect(parseCardAnswers({ services: "yes", kids: "not-now", notices: "yes", share: "not-now" }))
      .toEqual({ services: "yes", kids: "not-now", notices: "yes", share: "not-now" });
    for (const junk of [null, undefined, "yes", 3, [], ["services"], { services: true }, { services: "Yes" }, { services: "no" }, { church: "Grace", services: 1 }]) {
      expect(parseCardAnswers(junk), JSON.stringify(junk)).toEqual({});
    }
    // An unknown card, or a name tucked in, is dropped; the good answers stay.
    expect(parseCardAnswers({ services: "yes", church: "Fictional Grace Church", team: "Nursery", ai: "yes" })).toEqual({ services: "yes" });
  });

  it("remembers that earlier offers could not apply, but rejects that value for the always-applicable share card", () => {
    const store = cardAnswersStore(memoryStorage().storage);
    store.save({ services: "not-applicable", kids: "not-applicable", notices: "not-applicable", share: "not-applicable" } as unknown as CardAnswers);
    expect(store.get()).toEqual({ services: "not-applicable", kids: "not-applicable", notices: "not-applicable" });
    expect(parseCardAnswers({ services: "not-applicable", kids: "not-applicable", notices: "not-applicable", share: "not-applicable" }))
      .toEqual({ services: "not-applicable", kids: "not-applicable", notices: "not-applicable" });
  });

  it("writes only those answers, under one versioned key; forgets them all at once; a storage that refuses never throws", () => {
    const { kept, storage } = memoryStorage();
    const store = cardAnswersStore(storage);
    expect(store.get()).toEqual({});
    store.save({ services: "yes" });
    store.save({ services: "yes", kids: "not-now" });
    expect(START_CARDS_KEY).toBe("ozzie.phone.start-cards.v1");
    expect([...kept.keys()]).toEqual([START_CARDS_KEY]);
    expect(JSON.parse(kept.get(START_CARDS_KEY)!)).toEqual({ services: "yes", kids: "not-now" });
    expect(store.get()).toEqual({ services: "yes", kids: "not-now" });
    // Junk kept by an older or broken build reads as nothing answered.
    kept.set(START_CARDS_KEY, "{not json");
    expect(store.get()).toEqual({});
    store.save({ share: "yes" });
    expect(store.get()).toEqual({ share: "yes" });
    store.forget();
    expect(kept.has(START_CARDS_KEY)).toBe(false);
    expect(store.get()).toEqual({});
    const refusing = cardAnswersStore(memoryStorage(true).storage);
    expect(() => { refusing.save({ notices: "yes" }); refusing.forget(); }).not.toThrow();
    expect(refusing.get()).toEqual({});
    const none = cardAnswersStore(() => null);
    expect(() => none.save({ share: "yes" })).not.toThrow();
    expect(none.get()).toEqual({});
  });

  it("a church's answers left by a refused delete never join the next church's (issue 104)", () => {
    // The delete is refused once and the fallback write is refused too: the old church's answers stay on the device.
    const { kept, storage } = memoryStorage();
    const store = cardAnswersStore(storage);
    store.save({ services: "not-now", kids: "not-applicable", notices: "yes" });
    const refusedEverything = cardAnswersStore(() => ({ ...storage(), removeItem: () => { throw Error("refused"); }, setItem: () => { throw Error("refused"); } }));
    refusedEverything.forget();
    expect(JSON.parse(kept.get(START_CARDS_KEY)!)).toEqual({ services: "not-now", kids: "not-applicable", notices: "yes" });
    // The next church's first answer is written whole: none of the old ones come back after a restart.
    store.save({ services: "yes" });
    expect(JSON.parse(kept.get(START_CARDS_KEY)!)).toEqual({ services: "yes" });
    expect(cardAnswersStore(storage).get()).toEqual({ services: "yes" });
  });

  it("a refused delete writes no answers over the old ones, so a restart before any new answer reads none (issue 104)", () => {
    const { kept, storage } = memoryStorage(false, 1);
    const store = cardAnswersStore(storage);
    store.save({ services: "not-now", kids: "not-now" });
    store.forget();
    expect(kept.get(START_CARDS_KEY)).toBe("{}");
    expect(cardAnswersStore(storage).get()).toEqual({});
    // An ordinary delete still removes the key.
    store.forget();
    expect(kept.has(START_CARDS_KEY)).toBe(false);
  });
});

describe("which card shows: in order, one at a time, each only when it applies", () => {
  const every = (v: boolean | "pending"): Record<StartCard, boolean | "pending"> => ({ services: v, kids: v, notices: v, share: v });
  it("goes services, kids teams, notices, then the Mac link and a teammate", () => {
    expect(START_CARDS).toEqual(["services", "kids", "notices", "share"]);
    const answers: Partial<Record<StartCard, "yes" | "not-now">> = {};
    const seen: (StartCard | null)[] = [];
    for (let i = 0; i < 5; i++) {
      const card = cardToShow(answers, every(true), null);
      seen.push(card);
      if (card) answers[card] = i % 2 ? "not-now" : "yes";
    }
    expect(seen).toEqual(["services", "kids", "notices", "share", null]);
  });
  it("skips a card that doesn't apply, and never shows one answered or put off", () => {
    expect(cardToShow({}, { services: false, kids: false, notices: true, share: true }, null)).toBe("notices");
    expect(cardToShow({ services: "not-now" }, every(true), null)).toBe("kids");
    expect(cardToShow({ services: "yes", kids: "yes", notices: "not-now", share: "not-now" }, every(true), null)).toBeNull();
    expect(cardToShow({}, every(false), null)).toBeNull();
  });
  it("waits while an earlier card isn't known yet, so a later one never jumps ahead", () => {
    expect(cardToShow({}, { services: "pending", kids: true, notices: true, share: true }, null)).toBeNull();
    expect(cardToShow({}, { services: false, kids: false, notices: "pending", share: true }, null)).toBeNull();
    // An answered card's own state no longer matters.
    expect(cardToShow({ services: "yes" }, { services: "pending", kids: true, notices: true, share: true }, null)).toBe("kids");
  });
  it("keeps the card on screen until it is answered, even when an earlier one comes to apply meanwhile", () => {
    // Notices is up; a service just read turns out to have a kids team: later steps never reopen earlier cards.
    expect(cardToShow({ services: "yes" }, { services: false, kids: true, notices: true, share: true }, "notices")).toBe("notices");
    expect(cardToShow({ services: "yes", notices: "yes" }, { services: false, kids: true, notices: false, share: true }, "notices")).toBe("share");
    expect(cardToShow({ share: "yes" }, every(true), null)).toBeNull();
    // A card on screen that stops applying (notices allowed in Keeping watch) gives way at once.
    expect(cardToShow({}, { services: false, kids: false, notices: false, share: true }, "notices")).toBe("share");
  });
  it("works out what applies from the facts: services offered, kids teams suggested, the phone able to ask, and always the last card", () => {
    const base: StartCards = { answers: {}, services: { choices: [], beyond: 0, zone: null }, kids: [], notices: "prompt", answer: () => {}, forget: () => {} };
    const choice: ServiceChoice = { serviceTypeId: "1600", name: "Saturday Night", plan: { id: "93000001", sort_date: "2026-11-21T17:00:00Z", times: [] } };
    expect(cardsApply(base)).toEqual({ services: false, kids: false, notices: true, share: true });
    expect(cardsApply({ ...base, services: { choices: [choice], beyond: 0, zone: null }, kids: [{ id: "1", name: "Nursery", label: "Nursery" }] }))
      .toEqual({ services: true, kids: true, notices: true, share: true });
    expect(cardsApply({ ...base, services: "pending", notices: "pending" })).toEqual({ services: "pending", kids: false, notices: "pending", share: true });
    expect(cardsApply({ ...base, services: null })).toMatchObject({ services: false });
    // Only settled permission decisions skip the card; an unknown read can recover or be skipped by the person.
    for (const n of ["granted", "denied"] as const) expect(cardsApply({ ...base, notices: n }).notices, n).toBe(false);
    expect(cardsApply({ ...base, notices: "unknown" }).notices).toBe(true);
  });
});

describe("more services (getting started 4): Planning Center's other services with a plan to come, already ticked", () => {
  const MAIN = SATURDAY_NIGHT.id;
  it("offers each other service with an upcoming plan, soonest first, never the one watched, one already watched, or one with nothing planned", () => {
    const offer = servicesToOffer(pickReply(YOUTH_NIGHT, SATURDAY_NIGHT, NOTHING_PLANNED, SUNDAY_MORNING), MAIN, [], NOW);
    expect(offer.choices.map(c => c.name)).toEqual(["Sunday Morning", "Youth Night"]);
    expect(offer.choices[0]).toEqual({ serviceTypeId: SUNDAY_MORNING.id, name: "Sunday Morning", plan: { id: SUNDAY_MORNING.next.id, sort_date: SUNDAY_MORNING.next.sort_date, times: SUNDAY_MORNING.next.times } });
    expect(offer.beyond).toBe(0);
    expect(offer.zone).toBe("America/Chicago");
    const watched: AlsoWatched[] = [{ serviceTypeId: YOUTH_NIGHT.id, planId: YOUTH_NIGHT.next.id, name: "Youth Night", sort_date: null, times: [], zone: null, past: [] }];
    expect(servicesToOffer(pickReply(YOUTH_NIGHT, SATURDAY_NIGHT, SUNDAY_MORNING), MAIN, watched, NOW).choices.map(c => c.name)).toEqual(["Sunday Morning"]);
    expect(servicesToOffer(pickReply(SATURDAY_NIGHT, NOTHING_PLANNED), MAIN, [], NOW).choices).toEqual([]);
  });
  it("offers only what was read: a service Planning Center didn't let Ozzie read is left out, and past the first 20 the 20 read are still offered", () => {
    const unread = { ...YOUTH_NIGHT, next: null, problem: "not-read" };
    expect(servicesToOffer(pickReply(SATURDAY_NIGHT, unread, SUNDAY_MORNING), MAIN, [], NOW).choices.map(c => c.name)).toEqual(["Sunday Morning"]);
    expect(servicesToOffer({ ...pickReply(SATURDAY_NIGHT, SUNDAY_MORNING), more: true }, MAIN, [], NOW).choices.map(c => c.name)).toEqual(["Sunday Morning"]);
  });
  it("leaves out a plan whose day has passed in the church's zone", () => {
    // Sunday afternoon in Chicago: Saturday Night's plan of the 21st has passed.
    const offer = servicesToOffer(pickReply(SUNDAY_MORNING, SATURDAY_NIGHT, YOUTH_NIGHT), SUNDAY_MORNING.id, [], "2026-11-22T20:00:00Z");
    expect(offer.choices.map(c => c.name)).toEqual(["Youth Night"]);
  });
  it(`offers at most as many as fit in ${MAX_WATCHED} watched, the soonest, and says how many more there were`, () => {
    const extra = (n: number) => ({ id: `19${n}0`, name: `Extra ${n}`, problem: null, next: planNext(`9500000${n}`, `2026-11-2${n}T19:00:00Z`) });
    const offer = servicesToOffer(pickReply(SATURDAY_NIGHT, extra(7), extra(3), extra(5), extra(4)), MAIN, [], NOW);
    expect(offer.choices.map(c => c.name)).toEqual(["Extra 3", "Extra 4", "Extra 5"]);
    expect(offer.beyond).toBe(1);
    const two: AlsoWatched[] = ["1910", "1920"].map(id => ({ serviceTypeId: id, planId: `${id}1`, name: null, sort_date: null, times: [], zone: null, past: [] }));
    expect(servicesToOffer(pickReply(SATURDAY_NIGHT, extra(3), extra(4)), MAIN, two, NOW)).toMatchObject({ beyond: 1, choices: [{ name: "Extra 3" }] });
    const three = [...two, { ...two[0]!, serviceTypeId: "1930" }];
    expect(servicesToOffer(pickReply(SATURDAY_NIGHT, extra(4)), MAIN, three, NOW)).toEqual({ choices: [], beyond: 1, zone: "America/Chicago" });
  });
  it("puts an unplaceable date after a valid upcoming date when only one watch slot remains", () => {
    const invalid = { ...YOUTH_NIGHT, next: { ...YOUTH_NIGHT.next, sort_date: "2026-99-22T19:00:00Z", times: [] } };
    const two: AlsoWatched[] = ["1910", "1920"].map(id => ({ serviceTypeId: id, planId: `${id}1`, name: null, sort_date: null, times: [], zone: null, past: [] }));
    expect(servicesToOffer(pickReply(SATURDAY_NIGHT, invalid, SUNDAY_MORNING), MAIN, two, NOW))
      .toMatchObject({ beyond: 1, choices: [{ name: "Sunday Morning" }] });
  });
  it("adds the ticked ones exactly as Watch another service adds one, one after another, never past the limit", () => {
    const choices = servicesToOffer(pickReply(SATURDAY_NIGHT, SUNDAY_MORNING, YOUTH_NIGHT), MAIN, [], NOW).choices;
    const zone = "America/Chicago";
    const one = addService([], choices[0]!, MAIN, zone)!;
    expect(addServices([], [choices[0]!], MAIN, zone)).toEqual(one);
    expect(addServices([], choices, MAIN, zone)).toEqual(addService(one, choices[1]!, MAIN, zone));
    // The watched one, one already watched, or past MAX_WATCHED: left out, as addService refuses them.
    const main: ServiceChoice = { ...choices[0]!, serviceTypeId: MAIN };
    expect(addServices(one, [main, choices[0]!], MAIN, zone)).toBe(one);
    const full = addServices([], [1, 2, 3, 4, 5].map(n => ({ serviceTypeId: `18${n}0`, name: null, plan: { id: `9600000${n}`, sort_date: "2026-11-29T10:00:00Z", times: [] } })), MAIN, zone);
    expect(full).toHaveLength(MAX_WATCHED - 1);
  });
});

describe("kids teams (getting started 3): every team that looks like a kids team, already ticked", () => {
  const teams = [
    { id: "11", name: "Greeter" }, { id: "12", name: "Nursery" }, { id: "13", name: "Preschool and Toddlers" }, { id: "14", name: "Kids Check-In" },
    { id: "bad", name: "Nursery" }, { id: "15", name: null },
  ];
  it("suggests each, in the check's order, never a team answered No, none while a team is marked, and the one-team question asks about the first", () => {
    expect(kidsTeamsToSuggest(teams, [], NO_MOMENTS).map(t => t.id)).toEqual(["12", "13", "14"]);
    const no: Moments = { ...NO_MOMENTS, kids: { "12": "no" } };
    expect(kidsTeamsToSuggest(teams, [], no).map(t => t.id)).toEqual(["13", "14"]);
    expect(kidsTeamsToSuggest(teams, ["14"], NO_MOMENTS)).toEqual([]);
    for (const memory of [NO_MOMENTS, no, { ...NO_MOMENTS, kids: { "12": "no", "13": "no", "14": "no" } } as Moments]) {
      for (const marked of [[], ["14"]]) {
        expect(kidsTeamToAsk(teams, marked, memory)).toEqual(kidsTeamsToSuggest(teams, marked, memory)[0] ?? null);
      }
    }
  });
  it(`suggests at most ${KIDS_MAX_TEAMS}, as many as Church rules keeps`, () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ id: String(100 + i), name: `Kids room ${i}` }));
    expect(kidsTeamsToSuggest(many, [], NO_MOMENTS)).toHaveLength(KIDS_MAX_TEAMS);
  });
  it("marks each ticked team exactly as the question's Yes does, and records the unticked ones as its No; Finish's kids item then reads answered", () => {
    const rules = markKidsTeams(defaultRules, [{ id: "12", name: "Nursery" }, { id: "14", name: "Kids Check-In" }]);
    expect(rules).toEqual(markKidsTeam(markKidsTeam(defaultRules, "12", "Nursery"), "14", "Kids Check-In"));
    expect(kidsTeams(rules)).toEqual([{ team_id: "12", min_confirmed: KIDS_DEFAULT_MIN, name: "Nursery" }, { team_id: "14", min_confirmed: KIDS_DEFAULT_MIN, name: "Kids Check-In" }]);
    const { storage } = memoryStorage();
    const memory = momentsStore(storage);
    memory.answerKids("13");
    const marked = kidsTeams(rules).map(t => t.team_id);
    expect(kidsFacts(teams, marked, memory.get())).toEqual({ looking: true, answered: true });
    // Taken out of Church rules later: the unticked team, answered No, isn't asked about again; the others are, as after
    // the question's own Yes.
    expect(kidsTeamToAsk(teams, [], memory.get())?.id).toBe("12");
    expect(kidsTeamsToSuggest(teams, [], memory.get()).map(t => t.id)).toEqual(["12", "14"]);
    expect(parseMoments(JSON.parse(storage().getItem("ozzie.moments.v1")!))).toEqual({ ...NO_MOMENTS, kids: { "13": "no" } });
  });
});

describe("the notice line and the shared texts", () => {
  it("the card's notice line is native's own fixed line for each day, word for word (core native-auth phone_notice.rs)", () => {
    const rust = readFileSync(new URL("../../../core/native-auth/src/phone_notice.rs", import.meta.url), "utf8");
    const days = Object.fromEntries([...rust.split("pub fn attention(day: &str)")[1]!.split("pub fn text(self)")[0]!.matchAll(/"(\w+)" => Line::(\w+)/gu)].map(m => [m[1]!, m[2]!]));
    const texts = Object.fromEntries([...rust.split("pub fn text(self)")[1]!.split("pub fn for_notice")[0]!.matchAll(/Line::(\w+) => \{?\s*"([^"]+)"/gu)].map(m => [m[1]!, m[2]!]));
    const all: NoticeDay[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "weekend", "service"];
    expect(Object.keys(days).sort()).toEqual([...all].sort());
    for (const day of all) expect(noticeLine(day), day).toBe(texts[days[day]!]);
  });
  it("the Mac link and the note to a teammate are fixed: a link to ozzie.church, no church, no person, nothing read, no price", () => {
    expect(MAC_LINK_TEXT).toBe("Ozzie for Mac: https://ozzie.church/download");
    expect(TEAMMATE_TEXT).toBe("Take a look at Ozzie. It connects to your church management system, like Planning Center, and shows what needs a decision before each service: https://ozzie.church");
    const capture = nov22Capture();
    for (const text of [MAC_LINK_TEXT, TEAMMATE_TEXT]) {
      // Only the site's own address, and nothing about plans or prices (getting started 6), nor a claim the export checks.
      expect(text.match(/https?:\/\/\S+/gu)?.every(u => u === "https://ozzie.church" || u === "https://ozzie.church/download")).toBe(true);
      expect(text).not.toMatch(/\bfree\b|\$|\bprice|\bplans?\b|\bpaid\b|\btrial\b/iu);
      expect(text).not.toMatch(/\bSunday\b/u);
      for (const name of [...Object.values(capture.names), "Fictional Grace Church"]) expect(text).not.toContain(name);
    }
  });
});

// ---- The cards, as a person meets them -----------------------------------------------------------------------------

const CHOICES: ServiceChoice[] = servicesToOffer(pickReply(SATURDAY_NIGHT, SUNDAY_MORNING, YOUTH_NIGHT), SATURDAY_NIGHT.id, [], NOW).choices;
const LINE = "Sunday coverage needs attention. Open Ozzie to see details.";
/** Mounts the cards over a kept store, with every outside effect recorded. */
async function mount(over: Partial<StartCards> = {}, { shareOk = true, copyOk = true, asked = "granted" as "granted" | "denied" | "prompt" | "unknown", sharePending = undefined as Promise<boolean> | undefined } = {}) {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { kept, storage } = memoryStorage();
  const store = cardAnswersStore(storage);
  const kidsMemory = momentsStore(memoryStorage().storage);
  const seen = { watched: [] as ServiceChoice[][], kids: [] as { id: string; name: string | null }[][], shared: [] as string[], copied: [] as string[], asked: 0, settings: 0 };
  let cards!: StartCards;
  let rerender = () => {};
  let surface: "today" | "more" | "hidden" = "today";
  let onScreen = true;
  const share = async (text: string) => { seen.shared.push(text); return sharePending ?? shareOk; };
  const home = { current: null as HTMLHeadingElement | null };
  function Host() {
    const [answers, setAnswers] = React.useState<CardAnswers>(store.get());
    const { progress } = usePhoneStartProgress();
    const [, bump] = React.useState(0);
    rerender = () => bump(n => n + 1);
    cards = { services: { choices: CHOICES, beyond: 0, zone: "America/Chicago" }, kids: [{ id: "12", name: "Nursery", label: "Nursery" }, { id: "13", name: "Preschool", label: "Preschool" }],
      notices: "prompt", forget: () => {}, ...over, answers, answer: (card, a) => { store.save({ ...store.get(), [card]: a }); setAnswers(store.get()); } };
    return React.createElement("div", null,
      React.createElement("h1", { ref: home, tabIndex: -1 }, "Today"),
      surface === "more" ? React.createElement(PhoneShareRows, { share, progress }) : surface === "today" ? React.createElement(PhoneStartCards, {
        cards, noticeLine: LINE, home, kidsMemory, progress, onScreen,
        onWatch: c => { seen.watched.push(c); }, onKids: t => { seen.kids.push([...t]); },
        notices: { ask: async () => { seen.asked++; over.notices = asked; return asked; }, openSettings: () => { seen.settings++; } },
        share, copy: async (text: string) => { seen.copied.push(text); return copyOk; },
      }) : null);
  }
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(React.createElement(Host)); await tick(); });
  const page = () => dom.root as unknown as El;
  const button = (label: string) => all(page()).find(n => n.tagName === "BUTTON" && n.textContent === label);
  const press = async (label: string) => {
    const b = button(label);
    expect(b, `a button "${label}"`).toBeDefined();
    await act(async () => { dom.press(b as never); await tick(); await tick(); });
  };
  const boxes = () => all(page()).filter(n => n.tagName === "INPUT" && props(n).type as unknown === "checkbox");
  const untick = async (label: string) => {
    const box = boxes().find(b => all(page()).some(l => l.tagName === "LABEL" && attr(l, "for") === attr(b, "id") && l.textContent.includes(label)));
    expect(box, `a tick for "${label}"`).toBeDefined();
    await act(async () => { props(box).onChange!({ target: box }); await tick(); });
  };
  const cardsShown = () => all(page()).filter(n => n.tagName === "SECTION" && String(attr(n, "class")).includes("phone-card"));
  const focused = () => (dom.focused() as unknown as El | null)?.textContent;
  return { kept, store, kidsMemory, seen, press, button, boxes, untick, cardsShown, focused, page, rerender: async () => { await act(async () => { rerender(); await tick(); }); },
    changeSurface: async (next: typeof surface) => { surface = next; await act(async () => { rerender(); await tick(); }); },
    /** Ozzie goes off screen or comes back. */
    screen: async (shown: boolean) => { onScreen = shown; await act(async () => { rerender(); await tick(); }); },
    home,
    unmount: async () => { await act(async () => { root.unmount(); }); } };
}

describe("the cards on Today", () => {
  it("shows one card at a time, a labelled region with its own heading; the services one with each service ticked, named with its next plan's day", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount();
    expect(m.cardsShown()).toHaveLength(1);
    const card = m.cardsShown()[0]!;
    const title = all(card).find(n => n.tagName === "H2")!;
    expect(attr(card, "aria-labelledby")).toBe(attr(title, "id"));
    expect(title.textContent).toBe(PHONE_CARDS.servicesTitle);
    expect(card.textContent).toContain(PHONE_CARDS.servicesBody);
    expect(card.textContent).toContain(PHONE_CARDS.servicesWhere);
    // Each row is a tick with its words as its label: the service, then its next plan's day.
    const labels = all(card).filter(n => n.tagName === "LABEL").map(l => l.textContent);
    expect(labels).toEqual(["Sunday Morning · Sunday, November 22", "Youth Night · Wednesday, November 25"]);
    expect(m.boxes().map(b => props(b).checked as unknown)).toEqual([true, true]);
    // Never on screen before a person acts: the keyboard stays where it was.
    expect(m.focused()).not.toBe(PHONE_CARDS.servicesTitle);
    expect(m.button(PHONE_CARDS.servicesWatch)).toBeDefined();
    expect(m.button(PHONE_CARDS.notNow)).toBeDefined();
    await m.unmount();
  });

  it("Watch these too adds only the ticked ones, says so, records the answer, and the keyboard goes to the next card's heading", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount();
    await m.untick("Youth Night");
    expect(m.boxes().map(b => props(b).checked as unknown)).toEqual([true, false]);
    await m.press(PHONE_CARDS.servicesWatch);
    expect(m.seen.watched).toEqual([[CHOICES[0]]]);
    expect(m.store.get()).toEqual({ services: "yes" });
    expect(m.page().textContent).toContain(PHONE_CARDS.servicesAdded(1));
    expect(m.cardsShown()).toHaveLength(1);
    expect(m.focused()).toBe(PHONE_CARDS.kidsTitle);
    await m.unmount();
  });

  it("with nothing ticked, its button waits; Not now adds nothing and moves on", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount();
    await m.untick("Sunday Morning");
    await m.untick("Youth Night");
    expect(props(m.button(PHONE_CARDS.servicesWatch)).disabled as unknown).toBe(true);
    await m.press(PHONE_CARDS.notNow);
    expect(m.seen.watched).toEqual([]);
    expect(m.store.get()).toEqual({ services: "not-now" });
    expect(m.focused()).toBe(PHONE_CARDS.kidsTitle);
    await m.unmount();
  });

  it("kids teams: team names only, ticked; Yes marks the ticked ones, records the unticked as No, and says it can be changed in Church rules; never background checks", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount({ answers: {}, services: null });
    const card = m.cardsShown()[0]!;
    expect(all(card).find(n => n.tagName === "H2")!.textContent).toBe(PHONE_CARDS.kidsTitle);
    expect(card.textContent).toContain(PHONE_CARDS.kidsBody);
    expect(PHONE_CARDS.kidsBody).toBe(`These teams look like they serve with kids. Should Ozzie check that each one has at least ${KIDS_DEFAULT_MIN} confirmed people at every service time?`);
    expect(PHONE_CARDS.kidsBody).toContain(`at least ${KIDS_DEFAULT_MIN} confirmed people`);
    expect(card.textContent).toContain(PHONE_CARDS.kidsWhere);
    expect(card.textContent).not.toMatch(/background/iu);
    expect(all(card).filter(n => n.tagName === "LABEL").map(l => l.textContent)).toEqual(["Nursery", "Preschool"]);
    await m.untick("Preschool");
    await m.press(PHONE_CARDS.kidsYes);
    expect(m.seen.kids).toEqual([[{ id: "12", name: "Nursery" }]]);
    expect(m.kidsMemory.get().kids).toEqual({ "13": "no" });
    expect(m.store.get()).toEqual({ kids: "yes" });
    expect(m.page().textContent).toContain(PHONE_CARDS.kidsMarked(1));
    expect(m.focused()).toBe(PHONE_CARDS.noticesTitle);
    await m.unmount();
  });

  it("kids teams: service-qualified labels distinguish choices without changing the saved team names", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount({ services: null, kids: [
      { id: "12", name: "Nursery", label: "Nursery (Sunday Morning)" },
      { id: "13", name: "Nursery", label: "Nursery (Youth Night)" },
    ] });
    expect(all(m.cardsShown()[0]!).filter(n => n.tagName === "LABEL").map(l => l.textContent))
      .toEqual(["Nursery (Sunday Morning)", "Nursery (Youth Night)"]);
    await m.untick("Youth Night");
    await m.press(PHONE_CARDS.kidsYes);
    expect(m.seen.kids).toEqual([[{ id: "12", name: "Nursery" }]]);
    expect(m.kidsMemory.get().kids).toEqual({ "13": "no" });
    await m.unmount();
  });

  it("kids teams: Not now marks nothing and records no team's answer", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount({ services: null });
    await m.press(PHONE_CARDS.notNow);
    expect(m.seen.kids).toEqual([]);
    expect(m.kidsMemory.get().kids).toEqual({});
    expect(m.store.get()).toEqual({ kids: "not-now" });
    await m.unmount();
  });

  it("notices: the real line, Keeping watch's button and Not now; allowed says Notices are on, then the next card", async () => {
    markPhone({ classList: { add: () => {} } }, IPHONE);
    const facts: Partial<StartCards> = { services: null, kids: [] };
    const m = await mount(facts);
    const card = m.cardsShown()[0]!;
    // Named for this device: an iPhone is never called a phone.
    expect(all(card).find(n => n.tagName === "H2")!.textContent).toBe("Notices on this iPhone");
    expect(card.textContent).toContain(`When something gets worse, Ozzie can show a notice on this iPhone, such as: “${LINE}” It never includes names or other details.`);
    expect(m.button(ASK_FOR_NOTICES)).toBeDefined();
    await m.press(ASK_FOR_NOTICES);
    expect(m.seen.asked).toBe(1);
    expect(m.store.get()).toEqual({ notices: "yes" });
    expect(m.page().textContent).toContain(PHONE_CARDS.noticesOn);
    expect(m.focused()).toBe(PHONE_CARDS.shareTitle);
    facts.notices = "denied";
    await m.rerender();
    expect(m.page().textContent).not.toContain(PHONE_CARDS.noticesOn);
    expect(m.button(OPEN_NOTICE_SETTINGS)).toBeDefined();
    await m.unmount();
  });

  it("notices: refused says they are off, with the button to the phone's settings, then the next card", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount({ services: null, kids: [] }, { asked: "denied" });
    await m.press(ASK_FOR_NOTICES);
    expect(m.page().textContent).toContain(NOTICES_OFF);
    await m.press(OPEN_NOTICE_SETTINGS);
    expect(m.seen.settings).toBe(1);
    expect(m.cardsShown().map(c => all(c).find(n => n.tagName === "H2")!.textContent)).toEqual([PHONE_CARDS.shareTitle]);
    await m.unmount();
  });

  it("notices: a permission question that couldn't finish stays on the card for retry or Not now, but an outside answer supersedes it", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const facts: Partial<StartCards> = { services: null, kids: [], notices: "prompt" };
    const m = await mount(facts, { asked: "unknown" });
    await m.press(ASK_FOR_NOTICES);
    facts.notices = "unknown";
    await m.rerender();
    expect(m.page().textContent).toContain(PHONE_CARDS.noticesUnanswered);
    expect(m.button(ASK_FOR_NOTICES)).toBeDefined();
    expect(m.store.get()).toEqual({});
    facts.notices = "granted";
    await m.rerender();
    expect(m.button(ASK_FOR_NOTICES)).toBeUndefined();
    expect(m.button(PHONE_CARDS.macLink)).toBeDefined();
    await m.unmount();
  });

  it("notices: not shown where the phone won't ask (already allowed or refused)", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    for (const notices of ["granted", "denied"] as const) {
      const m = await mount({ services: null, kids: [], notices });
      expect(m.cardsShown().map(c => all(c).find(n => n.tagName === "H2")!.textContent)).toEqual([PHONE_CARDS.shareTitle]);
      expect(m.button(ASK_FOR_NOTICES)).toBeUndefined();
      await m.unmount();
    }
  });

  it("while an earlier card isn't known yet, nothing shows", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount({ services: "pending" });
    expect(m.cardsShown()).toEqual([]);
    await m.unmount();
  });

  it("the last card: the phone's share sheet with the fixed texts; Ozzie never sends; then no card is left and the keyboard goes to Today's heading", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount({ services: null, kids: [], notices: "granted" });
    const card = m.cardsShown()[0]!;
    expect(card.textContent).toContain(PHONE_CARDS.shareBody);
    await m.press(PHONE_CARDS.macLink);
    expect(m.seen.shared).toEqual([MAC_LINK_TEXT]);
    expect(m.store.get()).toEqual({ share: "yes" });
    expect(m.cardsShown()).toEqual([]);
    expect(m.focused()).toBe("Today");
    await m.unmount();
    const t = await mount({ services: null, kids: [], notices: "granted" });
    await t.press(PHONE_CARDS.teammate);
    expect(t.seen.shared).toEqual([TEAMMATE_TEXT]);
    await t.unmount();
  });

  it("a pending share sheet locks both Today and More until it returns", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    let resolve!: (ok: boolean) => void;
    const sharePending = new Promise<boolean>(r => { resolve = r; });
    const m = await mount({ services: null, kids: [], notices: "granted" }, { sharePending });
    await m.press(PHONE_CARDS.macLink);
    await m.changeSurface("more");
    expect(props(m.button(PHONE_CARDS.teammate)).disabled as unknown).toBe(true);
    await m.changeSurface("today");
    expect(props(m.button(PHONE_CARDS.macLink)).disabled as unknown).toBe(true);
    expect(m.seen.shared).toEqual([MAC_LINK_TEXT]);
    resolve(false);
    await m.rerender();
    expect(props(m.button(PHONE_CARDS.macLink)).disabled as unknown).toBe(false);
    expect(m.page().textContent).toContain(PHONE_CARDS.shareFailed("link"));
    await m.unmount();
  });

  it("when the share sheet doesn't open: says so, shows the words, and offers Copy; the card stays until answered", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount({ services: null, kids: [], notices: "granted" }, { shareOk: false });
    await m.press(PHONE_CARDS.teammate);
    expect(m.page().textContent).toContain(PHONE_CARDS.shareFailed("message"));
    expect(m.page().textContent).toContain(TEAMMATE_TEXT);
    expect(m.store.get()).toEqual({});
    await m.press(PHONE_CARDS.macLink);
    expect(m.page().textContent).toContain(PHONE_CARDS.shareFailed("link"));
    expect(m.page().textContent).not.toContain(PHONE_CARDS.shareFailed("message"));
    await m.press(PHONE_CARDS.copyLink);
    expect(m.seen.copied).toEqual([MAC_LINK_TEXT]);
    expect(m.page().textContent).toContain(PHONE_CARDS.copied);
    expect(m.store.get()).toEqual({ share: "yes" });
    expect(m.cardsShown()).toEqual([]);
    expect(m.focused()).toBe("Today");
    await m.unmount();
  });

  it("if copying also fails, says so and lets the person put the card off", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const m = await mount({ services: null, kids: [], notices: "granted" }, { shareOk: false, copyOk: false });
    await m.press(PHONE_CARDS.teammate);
    await m.press(PHONE_CARDS.copyMessage);
    expect(m.page().textContent).toContain(PHONE_CARDS.copyFailed);
    expect(m.store.get()).toEqual({});
    await m.press(PHONE_CARDS.notNow);
    expect(m.store.get()).toEqual({ share: "not-now" });
    expect(m.cardsShown()).toEqual([]);
    await m.unmount();
  });

  it("every word on the cards keeps the product language: no person, no rank, no tool words, buttons that name the effect", () => {
    // Include every fixed sentence automatically; adding a wording function requires supplying its variants.
    type DynamicWording = { [K in keyof typeof PHONE_CARDS]: typeof PHONE_CARDS[K] extends string ? never : K }[keyof typeof PHONE_CARDS];
    const days: NoticeDay[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "weekend", "service"];
    const variants = {
      servicesRoom: [PHONE_CARDS.servicesRoom(1), PHONE_CARDS.servicesRoom(2)],
      servicesAdded: [PHONE_CARDS.servicesAdded(1), PHONE_CARDS.servicesAdded(2)],
      kidsMarked: [PHONE_CARDS.kidsMarked(1), PHONE_CARDS.kidsMarked(2)],
      noticesBody: days.map(day => PHONE_CARDS.noticesBody(noticeLine(day))),
      shareFailed: [PHONE_CARDS.shareFailed("link"), PHONE_CARDS.shareFailed("message")],
    } satisfies Record<DynamicWording, string[]>;
    const words = [...Object.values(PHONE_CARDS).filter(word => typeof word === "string"), ...Object.values(variants).flat(),
      MAC_LINK_TEXT, TEAMMATE_TEXT, ASK_FOR_NOTICES, OPEN_NOTICE_SETTINGS];
    for (const device of [PIXEL, IPHONE, { ...MAC, maxTouchPoints: 5 }]) {
      markPhone({ classList: { add: () => {} } }, device);
      for (const text of [...words.map(word => onThisPhone(word)), noticesOff()]) {
        expect(text, text).not.toMatch(/\b(?:skills?|sessions?|agents?|logs?|connectors?|harness|approve|block|score|rank|at risk|drifting)\b/iu);
        expect(text, text).not.toMatch(/\bfree\b|\$\s?\d|\bprices?\b|\bpaid\b/iu);
      }
    }
  });
});

describe("More's two rows (getting started 9: also in More, later)", () => {
  it("two actions, each opening the share sheet with its text; no chevron, as they open no page", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const shared: string[] = [];
    const root = createRoot(dom.root as unknown as Element);
    function Host() {
      const { progress } = usePhoneStartProgress();
      return React.createElement(PhoneShareRows, { progress, share: async (t: string) => { shared.push(t); return true; }, copy: async () => true });
    }
    await act(async () => { root.render(React.createElement(Host)); await tick(); });
    const rows = all(dom.root as unknown as El).filter(n => n.tagName === "BUTTON");
    expect(rows.map(r => r.textContent)).toEqual([PHONE_CARDS.macLink, PHONE_CARDS.teammate]);
    for (const r of rows) expect(String(attr(r, "class"))).toContain("phone-list-row");
    // Each row has its own icon only: no chevron, the second icon a page's row in More has (phone-shell.tsx MoreList).
    for (const r of rows) expect(all(r).filter(n => n.tagName === "svg").length, r.textContent).toBe(1);
    await act(async () => { dom.press(rows[1] as never); await tick(); await tick(); });
    expect(shared).toEqual([TEAMMATE_TEXT]);
    await act(async () => { root.unmount(); });
  });
});

describe("the cards while Ozzie is off screen (issue 104)", () => {
  it("sends the keyboard to Today's heading once when a card goes and the next waits for facts, not again on each return", async () => {
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const over: Partial<StartCards> = {};
    const m = await mount(over);
    expect(m.cardsShown()).toHaveLength(1);
    // The services offer goes back to waiting for its list (it expired): no card, and the keyboard goes to the heading.
    over.services = "pending";
    await m.rerender();
    expect(m.cardsShown()).toHaveLength(0);
    expect(m.focused()).toBe("Today");
    const focus = vi.spyOn(m.home.current as unknown as { focus: () => void }, "focus");
    for (let i = 0; i < 2; i++) { await m.screen(false); await m.screen(true); }
    expect(focus).not.toHaveBeenCalled();
    // Nor on coming back to Today from another tab while the card still waits.
    await m.changeSurface("more");
    await m.changeSurface("today");
    expect(focus).not.toHaveBeenCalled();
    // The next card drawn on screen still gets the keyboard.
    over.services = { choices: CHOICES, beyond: 0, zone: "America/Chicago" };
    await m.rerender();
    expect(m.cardsShown()).toHaveLength(1);
    expect(m.focused()).toBe(PHONE_CARDS.servicesTitle);
    // When the last card goes, in the same visit, the keyboard goes to Today's heading again.
    for (let i = 0; i < 4; i++) await m.press(PHONE_CARDS.notNow);
    expect(m.cardsShown()).toHaveLength(0);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(m.focused()).toBe("Today");
    await m.unmount();
  });
});

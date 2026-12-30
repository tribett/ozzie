import { shouldRefreshStale } from "./stale-refresh.js";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type SetStateAction } from "react";
import {
  churchShort, churchUsed, connection, followInUse, foundOrganization, fresher, granted as scopesGranted, needsSignIn, operationsAsked, operationsGranted, parseInUse, parseSwitchQuestion, pendingSettings, seenInUse, yourName,
  type ConnectionStatus,
} from "./connection.js";
import { keptSince, keptTimes, WATCHED_DAY, watchedDayOf, type WatchedDay } from "./watched-day.js";
import { briefAt } from "./brief-at.js";
import { adoptRules, loadRulesByChurch, moveRules, ofChurchInUse, onScreenCapture, rulesInUse, saveRulesByChurch } from "./church-in-use.js";
import { SwitchWaiting } from "./planning-center-forms.js";
import { holdAttempt, keptUnchecked, withHeldAttempt, type HeldAttempt } from "./kept-connection.js";
import { CheckInsSunday, ChurchReadsRules, ChurchReadsToday } from "./church-reads-view.js";
import "./hearth.css";
import "./styles.css";
import { buildSundayBrief, roleWithService, sundayShownCount, teamLeaders, teamUnlisted, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { captureToCoverage, LIVE_CHECK_VALID_MS, type PositionLabel, type SundayCapture, type SundayRules } from "../../../core/src/sunday-capture.js";
import type { SystemCapture } from "../../../core/src/church-systems/types.js";
import { asExample, exampleCapture, exampleLaterCapture, exampleSystem, isExample } from "../../../core/src/example.js";
import { exampleFirstCheck, exampleNow, exampleStore, leaveExampleVisit, openExample } from "./example-now.js";
import { captureRooms, sundayOperations } from "../../../core/src/operations-capture.js";
import { applyDecisions, decisionsStorageKey, loadDecisions, settleDecisions, type SundayDecision } from "../../../core/src/sunday-decisions.js";
import { pruneOldDecisions } from "./decisions-kept.js";
import { CHECKING_LINE, checkLimit, otherLimit, PageControls, SERVICE_UNNAMED, STUCK_LINE, SundayPage, useDecisionsMap, useSundayDecisions, type WhoCouldHelp } from "./sunday-page.js";
import { addServices, alsoWatched, MAX_PLANS, MAX_WATCHED, movedOn, newestPlans, putBackWatched, readDay, readWatched, removeService, removeWatched, stopsOwed, type AlsoWatched, type ServiceChoice } from "./watched-services.js";
import { allWaiting, CONNECT_TO_CHECK, isCounted, isOver, isUnread, isWaiting, noneCounted, uncountedLine, watchedState, type WatchedOne, type WatchedState } from "./watched-state.js";
import { alsoOperations, askServices, findingServices, firstRoomsWith, fromPartKey, goneKey, goneWith, harnessOperations, heldWith, holdsDayRooms, partKey, mergeDecisions, mergedNames, mergeParts, servicesHeld, MANY_SERVICES, otherOperations, teamServices,
  followUpsCount, followUpsOnly, followUpsReadAt, withOthers, type OtherPart, type Uncounted } from "./services-merge.js";
import { COMMON_WORDS } from "../../../core/src/harness/fixed.js";
import { namedByTimeOnly, serviceKey, serviceOnce } from "../../../core/src/service-names.js";
import { inDateOrder, servicesLine, ServicesPage } from "./services-page.js";
import { AlsoOperationsContext, FindingServicesContext, serviceOfTeam as serviceOfTeamFor, TeamServicesContext } from "./team-labels.js";
import { WatchedServices } from "./watch-another.js";
import { RulesPage } from "./rules-page.js";
import { ActivityPage } from "./activity-page.js";
import { ConnectionPage, settingsSections } from "./connection-page.js";
import { briefReadWhole, sundayItemIds, sundayValues, TodayPage, unreadLines } from "./today-page.js";
import { sundayCount, sundayCountText } from "./today-groups.js";
import { Icon } from "./icons.js";
import { model } from "./model.js";
import { devChurchRules, devKidsRules, responsibilityAutopilot, runAutopilot } from "./autopilot.js";
import { loadRules, loadSettings, loadSettingsStrict, loadTyped, refusedRead, saveRules, saveSettings, sundayProblem, sundaySource, type RecordingSummary, type Settings } from "./sunday-source.js";
import {
  browserStore, desktopProactive, proactiveReadiness, reloadWhenStored, SystemReadFailure, verifySavedOnLaunch, viewFor, type ProactiveHooks, type ProactivePrefs, type Readiness, type SystemWatch,
} from "./proactive.js";
import { desktopSystemProactive, systemReady } from "./system-watch.js";
import { ProactivePage, useProactiveView } from "./proactive-page.js";
import { answersWithoutAi, AskIcon, AskPanel, HELP_CHIP, routeQuestion, settledRoles, type AskFn, type PlanHooks } from "./ask-panel.js";
import { rolePositions } from "../../../core/src/ask.js";
import type { Skill } from "../../../core/src/harness/contract.js";
import { holdsNames, withNames, type HarnessData } from "../../../core/src/harness/index.js";
import { LocalNames } from "../../../core/src/harness/tools.js";
import { forgetKeptNames, keptNames, notJoined } from "./kept-names.js";
import { HarnessSession } from "../../../core/src/harness/session.js";
import { composeAnswer } from "../../../core/src/harness/compose.js";
import { parseRequest } from "../../../core/src/harness/responsibilities.js";
import {
  askOzzie, buildHarnessData, createAppHarness, desktopRecorder, devLoop, enableDebugLines, followUpsTurn, grantedFor, localTriggers, maskedNames, procedures as loadProcedures, systemHarnessCapture,
  keptWriteup, lookAtWhoCouldHelp, namesOnlyService, namesUncounted, notCountedText, otherServiceData, PROCEDURE_ORDER, stepNotes, writeupAfterTooMany, writeupLooked, type LoopChoice,
} from "./harness-bridge.js";
import { modelSteps, procedureTitle, type TaskRow } from "./harness-words.js";
import { KeptCards } from "./cards-page.js";
import { cardNamesNoticeMemory } from "./card-names-notice.js";
import { FirstRun, startMemory } from "./setup-flow.js";
import { PhoneFirstReadCard, usePhoneFirstRead, type FirstReadBy } from "./phone-start.js";
import { cardsApply, markKidsTeams, parseCardAnswers, PhoneStartCards, PhoneShareRows, servicesToOffer, startCardAnswers, usePhoneStartProgress, type CardAnswers, type StartCards } from "./phone-start-cards.js";
import { NotMyChurchSheet } from "./first-run-screens.js";
import { aiStillOpen, firstRunScreen, isConnected, setupMemory, type FirstRunScreen } from "./first-run-state.js";
import { decideService, type KnownPlan, type PhoneKept, type ResultView } from "./your-service.js";
import { SERVICE_LIST, servicesIn } from "./ledger-triggers.js";
import { decisionLines, newestCheck, serviceChecks, todayMemory, type RegularCheck, type SundayToShow } from "./today-groups.js";
import { DayProvider, dayWords, UNKNOWN_WORDS, type DayWords } from "./day-words.js";
import { BUILD_FORM, promise } from "./promises.js";
import { AiChoice, AiFlow, type AiStep } from "./ai-choice.js";
import { MacEndedLine, OllamaEndedLine, thisMacShown } from "./ai-this-mac.js";
import { AiLine, ChooseAiContext } from "./ai-line.js";
import { FinishSettingUp } from "./finish-list.js";
import { kidsFacts, kidsTeamsToSuggest, kidsTeamToAsk, moments } from "./moments.js";
import { KidsQuestion, kidsTeamName, markKidsTeam } from "./kids-question.js";
import { ReadMore, readMoreMemory, readMoreNeed } from "./read-more.js";
import { useOperationsReads } from "./operations-reads.js";
import { PhoneMoment, phoneMomentNow } from "./phone-moment.js";
import { onAndroid, onPhone, phoneKind } from "./phone.js";
import { onScreenFirst, thisPageOnScreen } from "./on-screen-first.js";
import { backStep, closeTop, openCount, remember, useBackButton, useBackCloses, useOpenCount, wentBackTo } from "./back-button.js";
import { onDevice, onThisDevice, PHONE_STORE_AGAIN, staysOnPhone, ThisDevice, thisDevice } from "./phone-words.js";
import { CheckMySetup } from "./check-setup.js";
import { beforeDay, checkDay, checkPassed, hasPassed, moveOn, nextDay, planDays, throughDay, WAIT_AGAIN_MS, waitingText, type KeptDay, type WatchedPlan } from "./move-on.js";
import { useBiggerTextKey } from "./text-size.js";
import { Announcer } from "./announce.js";
import { genesisNoJobs, noticeDayOf, noticeLine } from "./day-phrases.js";
import { onboarding, type ModelProgress, type NoticeDay, type OllamaHistory, type OllamaProgress, type ServicePick } from "./onboarding-bridge.js";
import { anyoneAcross, kidsTeams, withKidsBackgroundChecks } from "../../../core/src/kids-rules.js";
import { pausedWhen, planEnded, type ModelStatus } from "./model.js";
import { askedMark, askedMemory, askedText, holding, markedIn, type AskedMark } from "./asked.js";
import { memoryOnly, skipChurch, skipMemory, skippedKeys, skipOf, skipPrint, type Skip } from "./phone-skips.js";
import type { PhoneSkips } from "./phone-today.js";
import type { AskedLine, AskedSlot, SundayChanges } from "./sunday-page.js";
import { churchTimeZone, localDate, planDate } from "../../../core/src/church-time.js";
import { longDate } from "../../../core/src/service-day.js";
import { openInPlanningCenter } from "./planning-center-pages.js";
import { invoke } from "@tauri-apps/api/core";
import { autostart, background, quitting, startProbe } from "./background.js";
import { checksOn, QuitQuestion, useQuitGuard, type QuitAsk } from "./quit-question.js";
import { allowanceSpent, createRunner, handChanges, nativeResponsibilities, responsibilityStep, type JobCheck, type RunnerHooks } from "./responsibility-runner.js";
import { createJobsGate, forSystem, isSystemCheck, systemJobCheck, systemJobHarness } from "./system-jobs.js";
import { JobsAtStakeContext } from "./jobs-at-stake.js";
import { ResponsibilityList, useRunnerView, type PlanActions, type PlanContext } from "./responsibility-views.js";
import { applyFeedback, briefTarget, feedbackOf, settleCorrections } from "../../../core/src/finding-feedback.js";
import type { FeedbackSource } from "./finding-feedback.js";
import { roleNumbersOf, useSharing, type ShareContext } from "./share-check.js";
import { useOpenedPage, useShortcuts } from "./siri-shortcuts.js";
import { closedChecks, closedWanted, readAgainOnFocus, useClosedChecks } from "./closed-checks.js";
import { updates, useUpdates } from "./updates.js";
import { UpdateLine, UpdatesSection } from "./updates-view.js";
import { calendarsConnected, createCalendars, useCalendarState } from "./calendars.js";
import { CalendarSettings } from "./calendar-settings.js";
import { createChurchSources, useChurchSources } from "./church-sources.js";
import { ChurchListsPage, LISTS_STAYS_PHONE } from "./church-lists-page.js";
import { ChurchOwnWords } from "./church-own-words.js";
import {
  churchSystem, churchSystems, deleteChecksOrLater, isOtherSystem, keychainAsking, letGoAgain, NOT_CHOSEN, SystemWordsContext, systemWords, useKeychainAsking, type ChurchSystemState,
  type MainSystem,
} from "./church-system.js";
import { ofConnection, readSystem, savedClock, useSystemChurch } from "./system-church.js";
import { buildSystemBrief } from "../../../core/src/church-systems/brief.js";
import { kidsChoices, kidsMarked } from "../../../core/src/church-systems/kids.js";
import { placeholderScope } from "../../../core/src/church-systems/placeholders.js";
import { GenesisFirstRun, GenesisPage, GenesisSettings, GenesisToday, GenesisWatch, genesisAnswer, genesisExample, genesisQuestions, useGenesisChurch } from "./genesis-church.js";
import { WATCHED_SERVICE_PLACE } from "./settings-places.js";
import { choiceLine, ChooseSystem, listedToday, nextOf, sameService, unclearAt, unclearLine, watchingPlan, waitingForNext, watchedClock, SystemFirstRun, systemFirstRunAt, type SystemResultView } from "./system-setup.js";
import { GenesisAlsoRead, OtherSystems, SystemFactsList, SystemSettings } from "./system-settings.js";
import { ListsSystemName, ListsTeamServices } from "./church-notes.js";
import { refusalLine, SystemNotices } from "./system-pages.js";
import { ChangeHistory, ChangeResults, ChangesSwitch, filledByAdds, sundayChanges, useChanges } from "./change-card.js";
import { ACTIVITY_LEDE_ON, changes as nativeChanges, quitUndo, SETTINGS_BANNER_ON, SETTINGS_BANNER_ON_PHONE, SIDEBAR_ON, SIDEBAR_ON_PHONE } from "./planning-center-changes.js";
import { FindBox, FindRow, useFindOpener, useFoundFocus, usePageLanding, type AskRow } from "./find-box.js";
import { listsForFind, rulesHeadings, type FindInput, type FindTarget } from "./find-items.js";
import { buildVariant, TEST_COPY_BANNER, TEST_COPY_NOTE } from "./build-variant.js";
import { onCheckRead } from "./checks-read.js";
import { deviceStorage, inLine, refreshDeviceStorage, resendOutOfLine, whenWritten } from "./device-storage.js";
import { SETTINGS } from "./stored-values.js";
import { keptChecks, PC_KEYS, readHistory, WAITING_KEY, waitingOf } from "./check-compare.js";
import { checksKey, deletedChecks } from "./deleted-checks.js";
import { keepFieldInSight } from "./card-in-sight.js";
import { MORE, MORE_PAGES, moreRowId, MoreList, PhoneTabs, PhoneTop, tabOf, type PhoneTab } from "./phone-shell.js";
import { FindingSheet, recipientsFor } from "./phone-sheet.js";
import { useFeedback } from "./finding-feedback.js";
import { ChurchZone, NamesHeld } from "./sunday-page.js";
import "./phone-shell.css";
import "./phone-pages.css";

type Page = "today" | "sunday" | "cards" | "rules" | "lists" | "automatic" | "activity" | "connection" | "more";
/**
 * The sidebar's pages. The services' own page is "Services", whatever day they are on (owner decision 2026-11-19).
 * Visitor cards is there on every device: the Mac, Android and the iPhone (docs/planning/mobile-cards.md, slices 4 and 5).
 */
const navFor = (day: DayWords): { id: Page; label: string; icon: string }[] => [
  { id: "today", label: "Today", icon: "clock" }, { id: "sunday", label: day.page, icon: "sun" }, { id: "cards", label: "Visitor cards", icon: "user" },
  { id: "rules", label: "Church rules", icon: "rules" }, { id: "lists", label: "Church lists", icon: "table" },
  { id: "automatic", label: "Keeping watch", icon: "repeat" },
  { id: "activity", label: "What happened", icon: "history" }, { id: "connection", label: "Settings", icon: "sliders" },
] as { id: Page; label: string; icon: string }[];
/** A page named mid-sentence ("Back to Today", "Back to Services"): every page by its sidebar name. */
export const backToName = (page: Page, day: DayWords): string => page === "more" ? MORE : navFor(day).find(n => n.id === page)?.label ?? "Today";
/** The sidebar's first entry while setup is unfinished (review M11). */
export const SETTING_UP = "Setting up";
/** The last "Moved on to …" sentence and when, shown on Today for a day. */
const MOVED_ON = "ozzie.moved-on.v1";
/** That sentence, when, the Planning Center service type it names ("" on another system; none from an earlier version), and the church it was said of (none from version 0.18.1). */
interface MovedLine { line: string; at: number; service?: string; church?: string }
/** The sentence as `text` keeps it, whatever its age (unreadable text: none). */
function movedLineOf(text: string | null | undefined): MovedLine | null {
  try {
    const v = JSON.parse(text ?? "null") as { line?: unknown; at?: unknown; service?: unknown; church?: unknown } | null;
    return v && typeof v.line === "string" && v.line.length <= 200 && typeof v.at === "number"
      ? { line: v.line, at: v.at, ...(typeof v.service === "string" ? { service: v.service } : {}), ...(typeof v.church === "string" ? { church: v.church } : {}) } : null;
  } catch { return null; }
}
/** Whether what is kept may name that service: its own line, one that doesn't say whose it is, or text that can't be read. */
const movedLineNames = (text: string | null, service: string): boolean => text !== null && (movedLineOf(text)?.service ?? service) === service;
/**
 * The watched plan's date and service times (no names), kept so the pages name its real day from launch, before this
 * session's first check has read it. Only for the plan Settings watch.
 */
const watchedDay = {
  get(planId: string): WatchedDay | null {
    try { return watchedDayOf(deviceStorage()?.getItem(WATCHED_DAY), planId); } catch { return null; }
  },
  /**
   * What is kept, whichever plan it is of: the service it says it is of (none from version 0.18.1 or older), the church's
   * time zone, and the own names of its services kept with it, by service type ("": of one that was never said). One that
   * says no church is this one's only by its plan, one of `plans`: never carried into another church.
   */
  kept(organization: string, plans: readonly string[] = []): { planId: string; serviceTypeId: string | null; service: string | null; zone: string | null; names: Record<string, string> } | null {
    try {
      const v = JSON.parse(deviceStorage()?.getItem(WATCHED_DAY) ?? "null") as { planId?: unknown; serviceTypeId?: unknown; organization?: unknown; names?: unknown } | null;
      if (!v || typeof v.planId !== "string" || (v.organization ?? (plans.includes(v.planId) ? organization : null)) !== organization) return null;
      const names = Object.entries(typeof v.names === "object" ? v.names ?? {} : {}).filter((e): e is [string, string] => typeof e[1] === "string").slice(0, 40);
      const day = watchedDay.get(v.planId);
      return { planId: v.planId, serviceTypeId: typeof v.serviceTypeId === "string" ? v.serviceTypeId : null, service: day?.service ?? null, zone: day?.zone ?? null, names: Object.fromEntries(names.map(([k, n]) => [k, n.slice(0, 120)])) };
    } catch { return null; }
  },
  /**
   * What version 0.18.1 kept says no church: it is given that of the settings it was kept beside, once, at the first start
   * after it. Not with no service chosen there yet: it may be of the church Ozzie used before.
   */
  place({ organization, serviceTypeId, planId }: Settings) {
    try {
      const v = JSON.parse(deviceStorage()?.getItem(WATCHED_DAY) ?? "null") as { organization?: unknown } | null;
      if (v && typeof v === "object" && v.organization === undefined && organization && serviceTypeId && planId) deviceStorage()?.setItem(WATCHED_DAY, JSON.stringify({ ...v, organization }));
    } catch { /* per-device convenience only */ }
  },
  /**
   * `service`: the service's own Planning Center name ("Youth Night"), always kept with its type; what others are called
   * stays kept too, and so does the church's time zone when none is given.
   */
  set(organization: string, planId: string, sort_date: string | null, times: string[], zone: string | null, service: string | null, serviceTypeId: string, since?: string) {
    const had = watchedDay.kept(organization, [planId]), own = service?.trim() || null;
    const names = { ...had?.names, ...(had?.service ? { [had.serviceTypeId ?? (had.planId === planId && (!own || own === had.service) ? serviceTypeId : "")]: had.service } : {}), ...(own ? { [serviceTypeId]: own } : {}) };
    watchedDay.write({ planId, sort_date, times: keptTimes(times), zone: zone ?? had?.zone ?? null, service: own, serviceTypeId, organization, names, ...keptSince(since) });
  },
  /**
   * A service's own name, learnt where a list of services was read anyway (Settings' plan picker, Watch another service),
   * so the confirmation of an add and the Services page's parts name the first service too (review of write-back-050, L1).
   * What is kept of that plan's day stays; for another plan its date as listed (`sort_date`) is all that is known yet. Kept of another service (its number
   * alone was changed in Settings), it keeps that one's name, and this one's is kept beside it.
   */
  named(organization: string, planId: string, service: string, serviceTypeId: string, sort_date: string | null = null) {
    const had = watchedDay.kept(organization, [planId]), day = watchedDay.get(planId);
    if (had && day && had.planId === planId && had.serviceTypeId !== null && had.serviceTypeId !== serviceTypeId)
      watchedDay.write({ planId, ...day, serviceTypeId: had.serviceTypeId, organization, names: { ...had.names, [serviceTypeId]: service.trim() } });
    else watchedDay.set(organization, planId, day?.sort_date ?? sort_date, day?.times ?? [], day?.zone ?? null, service, serviceTypeId, day?.since);
  },
  /** A service's own name alone, beside what is kept, whose plan, day and service stay. With nothing kept yet, its own plan is. */
  beside(organization: string, s: AlsoWatched & { name: string }) {
    const had = watchedDay.kept(organization), day = had && watchedDay.get(had.planId);
    if (!had || !day) { watchedDay.set(organization, s.planId, s.sort_date, s.times, s.zone, s.name, s.serviceTypeId); return; }
    watchedDay.write({ planId: had.planId, ...day, zone: day.zone ?? s.zone, ...(had.serviceTypeId ? { serviceTypeId: had.serviceTypeId } : {}), organization, names: { ...had.names, [s.serviceTypeId]: s.name } });
  },
  /** A stopped service's name goes ("": that of one that can't be told); of the plan kept, when it is one of its, its day and the church's zone stay. */
  forget(organization: string, serviceTypeId: string, plans: readonly string[] = []) {
    const had = watchedDay.kept(organization, plans), day = had && watchedDay.get(had.planId);
    if (!had || !day) return;
    const type = had.serviceTypeId ?? (plans.includes(had.planId) ? serviceTypeId : null), own = type === serviceTypeId && had.service !== null;
    if (!own && !Object.hasOwn(had.names, serviceTypeId)) return;
    const names = Object.fromEntries(Object.entries(had.names).filter(([t]) => t !== serviceTypeId));
    watchedDay.write({ planId: had.planId, ...day, ...(own ? { service: null } : {}), ...(type ? { serviceTypeId: type } : {}), organization, names });
  },
  /** Whether that service's own name is still kept. */
  names(organization: string, serviceTypeId: string): boolean {
    const had = watchedDay.kept(organization);
    return Boolean(had && (Object.hasOwn(had.names, serviceTypeId) || (had.serviceTypeId === serviceTypeId && had.service !== null)));
  },
  write(value: WatchedDay & { planId: string; serviceTypeId?: string; organization: string; names: Record<string, string> }) {
    try { deviceStorage()?.setItem(WATCHED_DAY, JSON.stringify(value)); } catch { /* per-device convenience only */ }
  },
};
/**
 * The service a phone's Ozzie picked itself, the soonest (getting started 4): an id only, on this device only. With
 * nothing planned after its passed plan, Ozzie picks the soonest again only for this one; a service the person chose,
 * or one kept from before this was recorded (an earlier build's, or Settings'), is kept, and Ozzie waits for its next
 * plan, as a Mac does (review round 3). Forgotten whenever the person chooses a service or plan.
 */
const PICKED_SERVICE = "ozzie.phone.picked-service.v1";
const pickedService: PhoneKept["picked"] = {
  is: id => { try { return /^\d+$/u.test(id) && deviceStorage()?.getItem(PICKED_SERVICE) === id; } catch { return false; } },
  set: id => { if (!/^\d+$/u.test(id)) return; try { deviceStorage()?.setItem(PICKED_SERVICE, id); } catch { /* per-device convenience only */ } },
  forget: () => { try { deviceStorage()?.removeItem(PICKED_SERVICE); } catch { /* per-device convenience only */ } },
};
/** What a phone keeps of the service it watches, for its first answer and its service step (your-service.tsx `PhoneKept`). */
const phoneKept: PhoneKept = { planOf: id => watchedDay.get(id), picked: pickedService };
/** The keys a Stop watching depends on, as the modules that write them name them (watched-services.ts, asked.ts,
 * phone-skips.ts). */
const ALSO_KEY = "ozzie.also-watched.v1", ASKED_KEY = "ozzie.asked.v1", SKIPS_KEY = "ozzie.phone.skips.v1";
const proactive = desktopProactive();
// A church on B1 Church or Breeze is kept watch over by its own schedule, beside Planning Center's (system-watch.ts).
const systemProactive = desktopSystemProactive();
// On a phone, when watch.json's value of a key either keeps in memory wins over this page's (at start, before the first
// render, or after a later native run wrote it), that one reads what it keeps again (device-storage.ts).
reloadWhenStored([proactive, systemProactive]);
/** The checks the person deleted (deleted-checks.ts): one rule for every place that holds, shows, hands on or shares one. */
const deletions = deletedChecks();
const PLANNING_CENTER = "planning-center";
/** A service whose plan has no date, among the days a copy says (core harness vocabulary). */
const DAY_NOT_KNOWN = "not known";
/** A check asked once more when its service's Stop watching finished, or the saved checks were deleted, while it was read. */
const askAgain = <C extends { started_at: string }>(ask: () => Promise<C>): Promise<C> =>
  ask().then(c => deletions.has(c) ? ask() : c, e => e === "stopped" ? ask() : Promise.reject(e));
/** Why a B1 Church or Breeze church's jobs wait although it is set up (its key, or a service with no roles): system-jobs.ts. */
const jobsGate = createJobsGate();
// Keeping watch (responsibility-runner.ts): one per webview, like the Sunday schedule.
// Debug builds only: a fast schedule and name-free lines for the developer's terminal.
const debugRunner = { fast: false, lines: false };
const runner = createRunner({
  native: nativeResponsibilities(), store: browserStore, now: () => new Date().toISOString(),
  // A notice sent on this Mac is remembered (that one was sent, nothing else), for the phone question on Today (spec §4.2).
  notify: (kind, options) => background.notify(kind, options).then(sent => { moments.noticeSent(); return sent; }),
  nextDue: background.nextDue, fast: () => debugRunner.fast,
  log: line => { if (debugRunner.lines) void invoke("dev_log", { line }).catch(() => undefined); },
});
const macZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** One plan of a watched service of one church, for what Ozzie knows of the plan after it. */
const nextKey = (org: string, serviceTypeId: string, planId: string) => JSON.stringify([org, serviceTypeId, planId]);
/** A watched service that isn't counted, as Ask and the briefing are told of it: with its line, or its name alone when nothing was read of it. */
const notCounted = (one: WatchedOne, ended?: string): Uncounted => { const waiting = uncountedLine(one, ended); return waiting === null ? one.name : { name: one.name, waiting, ...(one.state === "waiting" ? { nothingNewer: true as const } : {}) }; };
const serviceTypesOf = (checks: readonly SundayCapture[]): string[] => [...new Set(checks.map(c => c.service_type_id))].sort();
/** How many saved checks are read at start to find the newest of the first service's, when its own plan has none. */
const SAVED_TRIED = 12;
/** The jobs that read Planning Center's Calendar, People and Groups, which B1 Church's and Breeze's keys don't read. */
const ONLY_PC_JOBS = "Watching room bookings, follow-ups and group meetings";
/** A system check's roles as Church lists and the cards match them: the system's own ids, its role names, the service's time. */
const systemPositions = (c: SystemCapture): PositionLabel[] => c.positions.map(p => ({
  position_id: p.id, team_id: p.team_id ?? "?", name: Object.hasOwn(c.labels, `position:${p.id}`) ? c.labels[`position:${p.id}`]! : "A role without a name",
  interval: c.service?.ends_at ? { starts_at: c.service.starts_at, ends_at: c.service.ends_at } : null,
}));
/** The church on another system as its checks and saved Sundays are kept, `<system>:<church id>`; null otherwise. */
const onSystemKey = (state: ChurchSystemState): string | null =>
  isOtherSystem(state.main) && state.connection ? `${state.connection.system}:${state.connection.church_id}` : null;
/** This Mac's date, YYYY-MM-DD: a system's service day is the system's own calendar day, compared with it. */
const macToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** A Stop watching's delete refused after its first batch (its saved checks gone): still owed, never undone. */
class LaterBatch extends Error {}

/** Whether Ozzie is on screen: being "seen in Ozzie" needs a person who can see it (window-visible.ts), and on an iPhone
 *  or iPad iOS's word as well as the document's (on-screen-first.ts; review round 2, R7). */
function useWindowVisible(): boolean {
  const [shown, setShown] = useState(() => thisPageOnScreen().screen.visible());
  useEffect(() => thisPageOnScreen().screen.subscribe(setShown), []);
  return shown;
}

/** `value` as it was before `hold` began, for as long as it holds; `value` itself otherwise. */
function useHeldWhile<T>(value: T, hold: boolean): T {
  const before = useRef(value);
  useEffect(() => { if (!hold) before.current = value; });
  return hold ? before.current : value;
}
/**
 * What the person last chose to watch, by which choice it was: the same while Ozzie itself moves on to the next one
 * (`moved`), another once the person chooses again, the one before too.
 */
function useChosen(id: string, moved: { current: string | null }): string {
  const at = useRef({ id, times: 0 });
  if (at.current.id !== id) { at.current = { id, times: at.current.times + (moved.current === id ? 0 : 1) }; moved.current = null; }
  return id && String(at.current.times);
}

/**
 * The narrowest window, in CSS pixels, where Ask docks beside the page instead of lying over it (styles.css has the same
 * width): the sidebar's 304px, Ask's 380px and the 596px the page keeps in the smallest window (900px). The default
 * 1280-point window docks; zoomed text (View › Bigger Text) narrows the CSS width and Ask goes back over the page.
 */
export const ASK_DOCKS_AT = 1280;
/** Whether Ask docks beside the page now, live (the window resized or the text size changed). Without a window, it does. */
function useAskDocked(): boolean {
  const query = () => typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(`(min-width: ${ASK_DOCKS_AT}px)`) : null;
  const [docked, setDocked] = useState(() => query()?.matches ?? true);
  useEffect(() => {
    const q = query();
    if (!q) return;
    const changed = () => setDocked(q.matches);
    changed();
    q.addEventListener?.("change", changed);
    return () => q.removeEventListener?.("change", changed);
  }, []);
  return docked;
}

/** Dark appearance follows this Mac's setting, live. Hearth's dark tokens apply under `.oz.dark`. */
function useDarkAppearance(): boolean {
  const query = () => typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const [dark, setDark] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const q = query();
    if (!q) return;
    const changed = () => setDark(q.matches);
    changed();
    q.addEventListener("change", changed);
    return () => q.removeEventListener("change", changed);
  }, []);
  return dark;
}

/** The words on the fictional example's band (audit item 2): true on every page while the example is on. */
export const EXAMPLE_BAND = { title: "Example church, not real.", body: "The service, teams, people and email shown are made up. Your own Church rules, lists, settings and visitor cards are real.",
  setUp: "Set up my church", leave: "Leave the example" } as const;
/** Across the top of every page while the fictional example is on, with the way into setup and a way out. */
export function ExampleBand({ onLeave, onSetUp }: { onLeave: () => void; onSetUp?: () => void }) {
  return <div className="example-band" role="note">
    <Icon name="info" />
    <p><strong>{EXAMPLE_BAND.title}</strong> {EXAMPLE_BAND.body}</p>
    {onSetUp && <button type="button" className="btn btn-primary btn-sm" onClick={onSetUp}>{EXAMPLE_BAND.setUp}</button>}
    <button type="button" className="btn btn-secondary btn-sm" onClick={onLeave}>{EXAMPLE_BAND.leave}</button>
  </div>;
}

/** How long launch waits for a native answer it needs before going on without it (review L6). */
export const LAUNCH_WAIT_MS = 20_000;

export function App() {
  const [page, setPage] = useState<Page>("today");
  const [status, setShownStatus] = useState<ConnectionStatus | null>(null);
  // Native statuses carry a revision: one read before an answer but arriving after it is ignored (review S, L5).
  const newestStatus = useRef(0);
  // Phone onboarding answers live on this device, never beside a church's captured data.
  // What Settings' own boxes say, and `settings`: the same for the church Ozzie uses, whichever number is typed (Codex review 20, #2, #3).
  const [typed, setSettings] = useState(() => { watchedDay.place(loadSettings()); return loadTyped(); });
  const inUse = parseInUse(status?.in_use), inUseOrg = inUse?.organization, inUseClient = inUse?.client_id;
  const settings = useMemo(() => churchUsed(typed, parseInUse(status?.in_use)), [typed, inUseOrg, inUseClient]);
  const [cardAnswers, setCardAnswers] = useState<CardAnswers>(() => onPhone() ? startCardAnswers.get() : {});
  const answersNow = useRef(cardAnswers);
  const cardGeneration = useRef(0);
  const appAlive = useRef(true);
  useEffect(() => { appAlive.current = true; return () => { appAlive.current = false; }; }, []);
  const [cardPick, setCardPick] = useState<{ org: string; readAt: string; pick: ServicePick } | null>(null);
  // The last check at which the extra list was attempted. A failed list isn't an empty list;
  // retry only after a new check, not each render or return to Today.
  const attemptedCardPick = useRef<SundayCapture | null>(null);
  const [cardPickFailures, setCardPickFailures] = useState(0);
  const pickingCardServices = useRef(false);
  const [cardAdding, setCardAdding] = useState(false);
  const { progress: cardProgress, reset: resetCardProgress } = usePhoneStartProgress();
  const forgetStartCards = useCallback(() => {
    cardGeneration.current++;
    startCardAnswers.forget();
    answersNow.current = {};
    setCardAnswers(answersNow.current);
    setCardPick(null); setCardPickFailures(0); setCardAdding(false); resetCardProgress();
    attemptedCardPick.current = null; pickingCardServices.current = false;
  }, [resetCardProgress]);
  const cardChurch = useRef(settings.organization);
  const cardDisconnected = useRef(false);
  const setStatus = useCallback((next: ConnectionStatus | null) => {
    if (!fresher(next, newestStatus.current)) return;
    if (next?.revision !== undefined) newestStatus.current = next.revision;
    // Every status passes here (the poll, the scheduler, the launch check, Settings and setup): one that is disconnected
    // forgets every write-up, including one still being prepared (review H, M4; review G, N2).
    if (next?.state === "disconnected") runner.forgetAllWriteups();
    if (onPhone()) {
      // A disconnected status forgets the old church once, not on every subsequent poll: More's
      // share actions are also available without a church and must keep their pending native lock.
      // A sign-in may switch churches without a separate Disconnect.
      const nextOrg = next?.state === "connected" ? next.organization : null;
      if (next?.state === "disconnected") {
        if (!cardDisconnected.current) forgetStartCards();
        cardDisconnected.current = true;
      } else if (nextOrg) {
        if (cardDisconnected.current || nextOrg !== cardChurch.current) forgetStartCards();
        cardDisconnected.current = false;
        cardChurch.current = nextOrg;
      }
    }
    setShownStatus(next);
  }, [forgetStartCards]);
  // Church rules as set, and the church-specific ones kept for other churches (church-in-use.ts).
  const [savedRules, setRules] = useState(loadRules);
  // Rules saved before they were kept per church belong to the church in Settings, where they were set (review S2, M3).
  const [rulesByChurch, setRulesByChurch] = useState(() => adoptRules(loadRulesByChurch(), loadSettings().organization));
  const [heldCapture, setHeldCapture] = useState<SundayCapture | null>(null);
  /** Plans forgotten by a Stop watching this session ("church:plan"), and when: a check of one started before is never shown. */
  const forgottenHere = useRef(new Map<string, number>());
  // The check on screen, set from any path (a check coming back, a saved one loading, Check now): one of a plan forgotten
  // after that check started (its Stop watching finished while it was read) is never shown, with its names and decisions.
  const [stale] = useState(() => (c: SundayCapture | null) => {
    const at = c ? forgottenHere.current.get(`${c.organization}:${c.plan_id}`) : undefined;
    return at !== undefined && !(Date.parse(c!.started_at) >= at);
  });
  const [setCapture] = useState(() => (next: SetStateAction<SundayCapture | null>) => setHeldCapture(prev => {
    const value = typeof next === "function" ? next(prev) : next;
    // One the person deleted is never put on screen (a live one already there stays until the next, unshared).
    if (value && value !== prev && deletions.has(value)) return !prev || isExample(prev) || stale(prev) ? null : prev;
    return stale(value) ? (stale(prev) ? null : prev) : value;
  }));
  // The other services Ozzie watches (watched-services.ts, owner decision 2026-11-19), kept per church, and what the latest
  // round read of each (by plan), or why it couldn't, or that no next plan exists yet. Planning Center only.
  // Read through a store whose reads say when they fail (browserStore's answer nothing then): the owed notes, and the
  // list's removal and put-back (removeWatched, putBackWatched), never replace what they couldn't read. alsoStore.get
  // still answers nothing then (what is on screen is still watched).
  const [strictStore] = useState(() => ({ get: (key: string) => { const s = deviceStorage(); if (!s) throw new Error("no storage"); return s.getItem(key) ?? null; }, set: browserStore.set }));
  const [alsoStore] = useState(() => alsoWatched(strictStore));
  const [owedStore] = useState(() => stopsOwed(strictStore));
  /**
   * Keeps a service's owed Stop watching once watch.json holds `key` as the page does (on the Mac at once): until then it
   * stays owed, kept when the writes on their way are answered if `still()` holds then (another try keeps it otherwise).
   */
  const keepInLine = (org: string, serviceTypeId: string, key: string, still: () => boolean) => {
    if (inLine([key])) { owedStore.keep(org, serviceTypeId); return; }
    void whenWritten().then(() => { if (still() && inLine([key])) owedStore.keep(org, serviceTypeId); });
  };
  const [alsoKept, setAlsoList] = useState<AlsoWatched[]>(() => alsoStore.get(loadSettings().organization));
  // Never the service Settings watches first (Settings' picker can choose one that was also watched): it is read once.
  const also = useMemo(() => alsoKept.filter(s => s.serviceTypeId !== settings.serviceTypeId), [alsoKept, settings.serviceTypeId]);
  const [alsoCaptures, setAlsoCaptures] = useState<Readonly<Record<string, SundayCapture>>>({});
  const [alsoProblems, setAlsoProblems] = useState<Readonly<Record<string, string>>>({});
  // The plans of a service watched, by church (`nextKey`), whose day has passed and after which Planning Center has nothing
  // newer: what may be called clear needs that answer (issue 229). That Ozzie is waiting for a next plan is true before it.
  const [noNewer, setNoNewer] = useState<ReadonlySet<string>>(new Set());
  const noNewerNow = useRef(noNewer);
  noNewerNow.current = noNewer;
  /** What is kept of a watched plan's day, whichever service it is of: what a check that couldn't read its times goes by. */
  const dayKept = (planId: string): KeptDay | null => alsoNow.current.also.find(s => s.planId === planId) ?? watchedDay.get(planId);
  /** Whether the service a check read has passed at a time, for which one shows a day's rooms (services-merge.ts roomsHolders). */
  const passedAt = (at: string) => (c: SundayCapture) => checkPassed(briefAt(c, current.current.rules, at), dayZone(), at, dayKept(c.plan_id));
  /** Whether nothing can be asked of Planning Center now (`signedOut`, below), for a check or job that finishes later. */
  const signedOutNow = useRef(false);
  /** When Ozzie last asked for the plan after each of those. */
  const nextAsked = useRef(new Map<string, number>());
  // Why the last Stop watching couldn't remove a service's saved checks, until another try or an added service.
  const [stopRefused, setStopRefused] = useState<string | null>(null);
  // The same, for checks and jobs that read them between renders (the round's hook keeps the captures here first).
  const alsoNow = useRef({ also, captures: alsoCaptures as Readonly<Record<string, SundayCapture>> });
  alsoNow.current.also = also;
  /** The names in each other service's checks let go to save memory (heldWith), one joined list a service (services-merge.ts goneWith): kept in as long as a check held would be. */
  const goneNames = useRef<ReadonlyMap<string, LocalNames>>(new Map());
  /** What is held of the changes on Keeping watch and What happened, whose names are kept in with those kept on this device (kept-names.ts). */
  const keptRecord = useRef<unknown>(null);
  /** The first service's latest live check, kept as soon as a round reads it, for which service shows a day's rooms. */
  const mainNow = useRef<SundayCapture | null>(null);
  /** The first service's check as held, one of a plan it has moved on from included. */
  const heldNow = useRef<SundayCapture | null>(null);
  heldNow.current = heldCapture;
  /**
   * The church's time zone, which every service of it shares: as its newest check held says, else as kept with any service
   * watched, else as last known since Ozzie opened. Null while none ever said, never this Mac's in its place.
   */
  const zonesKnown = useRef(new Map<string, string>());
  const zoneKnown = ({ organization, planId } = current.current.settings): string | null => {
    const read = [...Object.values(alsoNow.current.captures), mainNow.current, heldNow.current].filter((c): c is SundayCapture => c !== null && !isExample(c) && c.organization === organization)
      .sort((a, b) => b.completed_at.localeCompare(a.completed_at)).map(churchTimeZone).find(Boolean);
    const zone = read ?? watchedDay.kept(organization, [planId])?.zone ?? (listedFor.current === organization ? alsoNow.current.also.find(s => s.zone)?.zone : null) ?? zonesKnown.current.get(organization) ?? null;
    if (zone) zonesKnown.current.set(organization, zone);
    return zone;
  };
  /**
   * The zone a watched service's day is in when its own check doesn't say (a read of it that timed out): the one answer to
   * whether its day has passed, on every page, in a job's count and in what is noticed.
   */
  const dayZone = (of = current.current.settings): string => zoneKnown(of) ?? macZone();
  const [fictional, showFictional] = useState(false);
  const [recordingsRead, setRecordings] = useState<RecordingSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // Planning Center refused the last check: the Sunday page says which access and what next (audit item 5).
  const [refused, setRefused] = useState(false);
  const [now, setNow] = useState(() => new Date().toISOString());
  const [modelReady, setModelReadyFlag] = useState(false);
  // Which AI Ozzie uses, as native says (never a key): the sidebar's AI line, Finish setting up and Check my setup.
  const [modelStatus, setModelStatus] = useState<ModelStatus | null>(null);
  // Ask reads the latest account (for when a pause ends) without being rebuilt on every status read.
  const modelStatusRef = useRef<ModelStatus | null>(null);
  modelStatusRef.current = modelStatus;
  const readModel = useCallback(() => { model.status().then(st => { setModelStatus(st); setModelReadyFlag(st.configured); }, () => undefined); }, []);
  const setModelReady = useCallback((configured: boolean) => { setModelReadyFlag(configured); readModel(); }, [readModel]);
  // "Change" on the AI line, Finish setting up and Check my setup open the AI screen (S6) over the page; Check my setup has its own view.
  const [aiChoosing, setAiChoosing] = useState(false);
  const [checking, setChecking] = useState(false);
  // Each opening starts afresh at "Ozzie can do more with AI", at the top, also while those screens are already open (a
  // key guide's "It works." included: live, 2026-11-18). Starting afresh lets go of a check still running, which native
  // may still finish by saving its route, so the AI in use is read again here and on leaving (review L5).
  const [aiOpened, setAiOpened] = useState(0);
  // Where the screens open: "Ozzie can do more with AI", or AI on this Mac from Today's line about a download (review M-1).
  const [aiStart, setAiStart] = useState<AiStep>({ at: "choose" });
  const openAiAt = (start: AiStep) => { setChecking(false); setAiStart(start); setAiChoosing(true); setAiOpened(n => n + 1); readModel(); };
  // Handed to buttons as their click handler: never takes the click as where to start.
  const openAi = () => openAiAt({ at: "choose" });
  // Leaving them goes back to the page under them, which their last button names: Settings opens at its AI help section.
  // Find in Ozzie opens it at any section too.
  const [settingsAt, setSettingsAt] = useState<string | null>(null);
  // First run (onboarding spec §0.3): decided from facts once launch settles ("auto"), then open at a screen or closed
  // (null). Today, the example band and Settings reopen it at the screen that fits.
  const [setup, setSetup] = useState<FirstRunScreen | null | "auto">("auto");
  // Setup opened at launch is where Ozzie starts, with no page shown under it: Android's Back leaves from it, as from
  // Today. Opened over a page (the sidebar, Today, Find, Settings), Back closes it and that page is there again (re-review L5).
  const [setupAtLaunch, setSetupAtLaunch] = useState(false);
  const [setupMemo] = useState(() => setupMemory());
  // "Download and set up" carries on natively after its screen is left or the window closed (ai_setup.rs), and on
  // "answers" native switches to it unless another choice of AI was made since the press. Its ending is heard here, for
  // as long as Ozzie runs: the AI in use is read again, and when no AI on this Mac screen showed the ending, Today says
  // how it ended in one line (review M-1).
  const [macEnded, setMacEnded] = useState<ModelProgress | null>(null);
  useEffect(() => onboarding.onModelProgress(p => {
    if (p.end === null) return;
    readModel();
    if (p.end === "done" && p.check?.verdict === "answers") setupMemo.set({ aiOffered: true, aiAnswer: "chosen" });
    setMacEnded(thisMacShown() ? null : p);
  }), [readModel, setupMemo]);
  // Getting Ollama carries on natively too (ollama_setup.rs): its ending, when no AI on this Mac screen showed it, is one
  // line on Today in the install's own words, as for a model's download.
  const [ollamaEnded, setOllamaEnded] = useState<OllamaProgress | null>(null);
  useEffect(() => onboarding.onOllamaProgress(p => {
    if (p.end === null) return;
    setOllamaEnded(thisMacShown() ? null : p);
  }), []);
  // Each opening starts fresh at its screen.
  const [setupKey, setSetupKey] = useState(0);
  const [statusRead, setStatusRead] = useState(false);
  // The launch's check of the saved sign-in has answered (or failed): native holds no connection status before it, so
  // first run decides only after it (0.3.0 relaunch bug: an unknown status opened the first screen, which then jumped
  // to the service step once the check said connected).
  const [launchChecked, setLaunchChecked] = useState(false);
  // That check, or another launch command, had no answer after LAUNCH_WAIT_MS: launch went on without it (review L6).
  const [launchStuck, setLaunchStuck] = useState(false);
  // "Check the connection" after that: the saved sign-in is being checked again.
  const [rechecking, setRechecking] = useState(false);
  const [recordingsFor, setRecordingsFor] = useState<string | null>(null);
  // "Not now" on "Which service should Ozzie watch?": Today's "Finish setting up" holds it.
  const [, setServiceDeferred] = useState(false);
  // Bumped when first run picks a plan, so the pages name its day before its first read ends.
  const [watchVersion, setWatchVersion] = useState(0);
  // Checks start once launch has settled; the first read waits for that, so it is the same check as every other.
  const [started] = useState(() => { let resolve = () => {}; const ready = new Promise<void>(r => { resolve = r; }); return { ready, resolve }; });
  // Visitor cards (audit item 20): the page stays mounted once opened, so its cards are kept while Ozzie is open, hidden
  // on other pages; App hears only how many are open, for the question on quitting.
  const [cardsOpened, setCardsOpened] = useState(false);
  // A successful disconnect or switch ends even a pending review, before any cards count.
  const [cardsDiscarded, setCardsDiscarded] = useState(0);
  const discardCards = () => setCardsDiscarded(n => n + 1);
  const [openCards, setOpenCards] = useState(0);
  // "Start Ozzie when you turn on this Mac?" (audit item 23): asked in setup, or once on Today of an install set up
  // before setup asked it, while Ozzie doesn't start with the Mac. Never changed without the leader's click.
  const [startAsked, setStartAsked] = useState(() => startMemory.asked());
  const [startOn, setStartOn] = useState<boolean | null>(null);
  const [startFailed, setStartFailed] = useState(false);
  const answerStart = (on: boolean) => {
    setStartFailed(false);
    void autostart.set(on).then(now => { startMemory.answer(); setStartAsked(true); setStartOn(now); }, () => setStartFailed(true));
  };
  // Native code asks before quitting from Ozzie's menu or with Command-Q (audit items 20 and 23, review P M1): what quitting
  // would stop or lose, counts only.
  const [quitAsk, setQuitAsk] = useState<QuitAsk | null>(null);
  // A Sunday card Today asked to open at (audit item 17).
  const [sundayFocus, setSundayFocus] = useState<string | null>(null);
  const [launched, setLaunched] = useState(false);
  // The debug-only hidden-window probe and stand-in update test never read the Keychain (where the AI key lives).
  useEffect(() => {
    void Promise.all([background.info(), updates.status().catch(() => null)]).then(([info, update]) => {
      if (!info.probe && !update?.probe) model.status().then(st => { setModelStatus(st); setModelReadyFlag(st.configured); }).catch(() => setModelReadyFlag(false));
    });
  }, []);
  // New versions of Ozzie (updater.rs): Settings' Updates section and, when one is ready, a line above Today.
  const updateState = useUpdates();
  // The leader's own calendars on Today (calendars.ts): read on this Mac, kept in memory, never sent anywhere. Like
  // the AI key, private links live in the Keychain, so the probes above never read them.
  const [calendars] = useState(() => createCalendars());
  const calendarState = useCalendarState(calendars);
  // macOS's calendar question may be answered while Ozzie isn't in front; coming forward picks the answer up.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const forward = () => { void calendars.refreshAccess(); };
    window.addEventListener("focus", forward);
    return () => window.removeEventListener("focus", forward);
  }, [calendars]);
  useEffect(() => {
    void Promise.all([background.info(), updates.status().catch(() => null)]).then(([info, update]) => {
      if (!info.probe && !update?.probe) void calendars.load();
    }).catch(() => undefined);
  }, [calendars]);
  // One set of placeholder labels for the whole app, so a person or role keeps its label across questions.
  const [harnessSession] = useState(() => new HarnessSession());
  // Ask Ozzie opens when the leader chooses, on any width (audit item 8), and stays as they left it while Ozzie runs.
  const [askOpen, setAskOpen] = useState(false);
  // Ozzie's procedures (core/skills), checked and hashed once; shown on Church rules and followed by Ask.
  const [procedures, setProcedures] = useState<ReadonlyMap<string, Skill> | null>(null);
  useEffect(() => { loadProcedures().then(setProcedures).catch(() => setProcedures(null)); }, []);
  const orderedProcedures = useMemo(() => procedures ? PROCEDURE_ORDER.flatMap(id => procedures.get(id) ?? []) : null, [procedures]);
  const [focusProcedure, setFocusProcedure] = useState<string | null>(null);
  // A page opens at its top: the work column keeps one scroll position, so without this a new page
  // would open wherever the last one was left. Opening a procedure scrolls to it instead (rules-page).
  const mainRef = useRef<HTMLElement>(null);
  // Debug builds only (dev_defaults reports something only there): developer lines and the loop choice.
  const [debug, setDebug] = useState(false);
  const [loop, setLoop] = useState<LoopChoice>("pi");
  const recorder = desktopRecorder();
  const [triggers] = useState(() => localTriggers());
  // What happened: the task ledger, newest first. undefined while loading; null when it isn't available.
  const [tasks, setTasks] = useState<TaskRow[] | null | undefined>(undefined);
  // What happened also lists each time Ozzie got Ollama (native `ollama_install_history`: times and closed words only).
  const [ollamaDone, setOllamaDone] = useState<OllamaHistory["done"] | null>(null);
  const [ledgerVersion, setLedgerVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    // A status native couldn't give counts as read too (as unknown), so a launch never waits on it for good.
    const update = () => connection.status().then(v => { if (alive) { setStatus(v); setStatusRead(true); } }).catch(() => { if (alive) setStatusRead(true); });
    void update();
    const timer = setInterval(() => { void update(); setNow(new Date().toISOString()); }, 1000);
    return () => { alive = false; clearInterval(timer); };
  }, [setStatus]);
  // One-click sign-in: remember the organization Planning Center named (once per sign-in).
  const appliedFound = useRef<string | null>(null);
  /** The plan Ozzie itself moved on to last, once the one before had passed (useChosen): Planning Center's, and another system's. */
  const movedPlan = useRef<string | null>(null), movedSystem = useRef<string | null>(null);
  useEffect(() => {
    const found = foundOrganization(typed, status, appliedFound.current);
    if (!found) return;
    appliedFound.current = found.key;
    setSettings(found.settings);
  }, [status, typed]);
  // "Switch Ozzie to this church?" is open: Settings keeps the church Ozzie still uses until the person answers.
  const switchQuestion = parseSwitchQuestion(status?.switch);
  useEffect(() => {
    const kept = pendingSettings(typed, parseSwitchQuestion(status?.switch));
    if (kept) setSettings(kept);
  }, [status, typed]);
  // The church Ozzie uses natively. When it changes (an answer, a launch, a window reopened mid-answer), Settings follow
  // it, keeping the chosen Sunday when it is the church last seen in use on this Mac (review S3, L1).
  const lastInUse = useRef<string | null>(null);
  const seenChurch = useRef<string | null>(seenInUse.get());
  const churchNames = useRef(new Map<string, string>());
  if (inUse?.name) churchNames.current.set(inUse.organization, inUse.name);
  useEffect(() => {
    const next = followInUse(typed, parseInUse(status?.in_use), lastInUse.current, seenChurch.current), left = seenChurch.current?.split("|")[0];
    lastInUse.current = next.last;
    if (next.last && next.last !== seenChurch.current) { seenChurch.current = next.last; seenInUse.set(next.last); }
    if (next.settings) setSettings(next.settings);
    // (Its number was typed before its sign-in, over the last church's service: that service is none of this one's.)
    else if (left && inUseOrg && left !== inUseOrg && typed.planId && watchedDay.kept(left)?.planId === typed.planId) setSettings({ ...typed, serviceTypeId: "", planId: "" });
  }, [status, typed]);
  // Church rules for one church's teams, rooms and findings stay with that church (church-in-use.ts).
  useEffect(() => {
    if (!inUseOrg) return;
    const moved = moveRules(savedRules, rulesByChurch, inUseOrg, churchNames.current.get(rulesByChurch.church), settings.organization);
    if (!moved) return;
    setRules(moved.rules);
    setRulesByChurch(moved.store);
  }, [inUseOrg]);
  useEffect(() => saveRulesByChurch(rulesByChurch), [rulesByChurch]);
  const rules = rulesInUse(savedRules, rulesByChurch, inUseOrg, settings.organization);
  // A church on B1 Church or Breeze (decision 21): its connection, last check and brief (system-church.ts). Planning
  // Center's own state below is untouched; where a page needs the service check, it reads `onSystem` first.
  const feedbackEntries = useMemo(() => feedbackOf(rules), [rules]);
  // Every check of it goes through its schedule, once launch has settled (one at a time, recorded in What happened).
  const systemCheckNow = useCallback(() => started.ready.then(() => askAgain(() => systemProactive.checkNow())), [started]);
  // With the kids teams or roles the church marked on it (core church-systems/kids.ts; only its own are read).
  const sys = useSystemChurch(now, { feedback: feedbackEntries, systemKids: rules.systemKids }, systemCheckNow, churchSystem, churchSystems, deletions.has);
  const sysNow = useRef(sys);
  sysNow.current = sys;
  /** The last check of Genesis held here, whichever system is the main one (`namesHeld`). */
  const genesisNow = useRef<SystemCapture | null>(null);
  const genesisBeside = useRef<SystemCapture | null>(null);
  // The church on another system, as its checks and saved Sundays are kept: `<system>:<church id>`.
  const systemChurchKey = onSystemKey(sys.state);
  // Once that church is let go (a disconnect, a switch, another church connected), nothing about it is told afterwards:
  // a notice held for quiet hours is dropped (its checks already stop, since each reads the connection kept now).
  const watchedChurch = useRef(systemChurchKey);
  useEffect(() => {
    if (watchedChurch.current && watchedChurch.current !== systemChurchKey) { const left = watchedChurch.current; systemProactive.letGo(e => e.church === left); runner.letGo(); }
    watchedChurch.current = systemChurchKey;
  }, [systemChurchKey]);
  // Leaving Planning Center for another system: a notice it held about the church signed out of is dropped (review L9); what changed there is kept for when it is back.
  const mainBefore = useRef(sys.state.main);
  useEffect(() => {
    if (mainBefore.current === "planning-center" && sys.state.main !== null && sys.state.main !== "planning-center") { proactive.letGo(() => false); runner.letGo(); }
    mainBefore.current = sys.state.main;
  }, [sys.state.main]);
  // Nor one held about a church disconnected in Settings (Codex review 19, #2): its next check, once it is back, tells what is still so.
  const disconnected = status?.state === "disconnected" && [null, PLANNING_CENTER].includes(sys.state.main);
  useEffect(() => { if (disconnected) { proactive.letGo(() => false); runner.letGo(); } }, [disconnected]);
  // A key Ozzie let go of that this Mac's Keychain didn't let it remove then (church-system.ts letGoLater): tried again
  // when Ozzie starts and whenever the church connected changes, never the one in use.
  useEffect(() => { void letGoAgain(churchSystem.get()); }, [systemChurchKey]);
  const onSystem = sys.on;
  // A job's write-ups belong to the church they were read from: another church's are forgotten (audit item 6). A church on
  // B1 Church or Breeze is its placeholder scope (`<system>:<church id>`), which its checks carry as their church.
  const jobsChurch = onSystem ? systemChurchKey : inUseOrg;
  useEffect(() => { if (jobsChurch) runner.keepWriteupsFor(jobsChurch); }, [jobsChurch]);
  // A church whose main system is Genesis (round 5): no service to check; what Genesis shares, read on its own schedule.
  const onGenesis = sys.state.main === "genesis";
  // Planning Center's state is kept off any other main system: B1 Church, Breeze or Genesis (review of e9cbd97d, H2).
  const offPc = Boolean(onSystem) || onGenesis;
  const words = systemWords(sys.state.main);
  // A church on another system: what the service's page, Today and Check my setup work from.
  const systemConnected = Boolean(sys.connection), systemConfigured = Boolean(sys.connection?.service_id);
  // The church Ozzie last used, kept while the church in use drops out for a moment (a Keychain write): Ask's answers
  // belong to it, and start afresh with another church (review S2, L2).
  const askChurch = useRef<string | undefined>(undefined);
  if (inUseOrg) askChurch.current = inUseOrg;
  const org = /^[1-9]\d{0,31}$/.test(settings.organization) ? settings.organization : "";
  // The church whose kept changes are shown, counted and told: none while its sign-in is still to be done (Settings keep its number
  // for when it is back; Codex review 19, #2). One Ozzie still uses natively, whatever its sign-in is doing, is it all the same.
  const churchHere = status === null || ((status.state === "connected" || status.state === "stored-unchecked") && status.organization === org) || inUseOrg === org ? org : "";
  // "Not checked yet", set aside on Today, was said of the church in use then: it is back for another one. (Every other item set aside is known by its own service, job or church.)
  const churchShown = offPc ? systemChurchKey : org, asideFor = useRef(churchShown);
  useEffect(() => {
    if (!churchShown || asideFor.current === churchShown) return;
    if (asideFor.current) todayMemory(browserStore).bringBack("sunday-unchecked");
    asideFor.current = churchShown;
  }, [churchShown]);
  // Only this church's saved checks: another's are listed until its own list is read.
  const recordings = useMemo(() => recordingsFor === org ? recordingsRead : [], [recordingsFor, org, recordingsRead]);
  // The list follows the church in Settings: another church's is never read, and what was read of the last one goes.
  const alsoOrg = useRef(org);
  alsoOrg.current = org;
  // A Stop watching under way (the service type), or an owed one being finished: nothing is added or stopped until it
  // answers, so the list it puts back on a refusal is the list it took it from.
  const [stopping, setStopping] = useState<string | null>(null);
  const stoppingNow = useRef<string | null>(null);
  /** The church of the one being stopped, and whether its saved checks have gone (its delete answered). */
  const stoppingOrg = useRef<string | null>(null);
  const stopDeleted = useRef(false);
  const listedFor = useRef(loadSettings().organization);
  useEffect(() => {
    if (listedFor.current === org) return;
    const left = listedFor.current;
    listedFor.current = org;
    alsoNow.current.captures = {}; goneNames.current = new Map();
    // Read by this commit's other effects (what is watched, told to native) before the list's next render (never
    // Settings' own service, as the list on screen never holds it).
    alsoNow.current.also = alsoStore.get(org).filter(s => s.serviceTypeId !== current.current.settings.serviceTypeId);
    setAlsoList(alsoStore.get(org)); setAlsoCaptures({}); setAlsoProblems({}); setStopRefused(null);
    // Nor what the last church's check or look for a service said.
    if (left) { setProblem(""); setRefused(false); setServiceLook(null); serviceLookAt.current = 0; setReadingNext(null); }
  }, [org, alsoStore]);
  const setAlso = useCallback((change: (list: AlsoWatched[]) => AlsoWatched[]) => setAlsoList(list => {
    const next = change(list);
    if (next !== list) alsoStore.set(alsoOrg.current, next);
    return next;
  }), [alsoStore]);
  // One watched again whose Stop watching is still owed (Watch another service, or a refusal put it back): once the list
  // kept on this device holds it, nothing of it is deleted, and its plans are kept for its next Stop watching (whatever
  // list this church has later). Only what the list really holds: an add that didn't happen or didn't stick keeps none.
  useEffect(() => {
    if (!org) return;
    // On a phone, only once watch.json holds that list too (a quit before then would bring back the list without it,
    // and a kept note would never let its saved checks go): until then it stays owed, kept once that write is answered.
    // (Never the service Settings names: it leaves the list (below), and is kept only by a read of it while Settings
    // watches it whole; one half-typed there stays owed.)
    for (const s of alsoStore.get(org)) if (s.serviceTypeId !== settings.serviceTypeId && alsoKept.some(k => k.serviceTypeId === s.serviceTypeId)) {
      keepInLine(org, s.serviceTypeId, ALSO_KEY, () => alsoOrg.current === org && alsoStore.get(org).some(x => x.serviceTypeId === s.serviceTypeId)
        && onScreen(org).some(x => x.serviceTypeId === s.serviceTypeId));
    }
  }, [alsoKept, org, alsoStore, owedStore, settings.serviceTypeId]);
  // The first service changed to one also watched: it is the first one now, and its saved checks and decisions stay. What
  // the list knew of it is kept before it leaves: its name (else only this session would know it), and its plan's day
  // while Settings name that plan.
  useEffect(() => {
    if (!alsoKept.some(s => s.serviceTypeId === settings.serviceTypeId)) return;
    // (As this church's own list holds it: the one on screen follows the church in Settings a moment later.)
    const gone = alsoStore.get(org).find(s => s.serviceTypeId === settings.serviceTypeId);
    if (gone?.planId === settings.planId) keepDay(gone.planId, gone.sort_date, gone.times, gone.zone, gone.name, gone.serviceTypeId);
    else if (gone?.name) { settleKept(); watchedDay.beside(org, { ...gone, name: gone.name }); }
    setAlso(list => list.filter(s => s.serviceTypeId !== settings.serviceTypeId));
  }, [alsoKept, settings.serviceTypeId, setAlso]);
  // "Choose again" from another system's setup, on a Mac that once used Planning Center (its settings still name the
  // church): nothing is chosen now, so the pages speak neutrally too (release review L3).
  const [choseAgain, setChoseAgain] = useState(false);
  // A fresh Mac that hasn't said what its church uses, nor connected Planning Center (round 5): every page speaks neutrally
  // and leads to "What does your church use?".
  // "Use a different system" is kept across a quit (church-system.ts `choosing`): the next launch still chooses.
  const nothingChosen = sys.state.main === null && !isConnected(status) && (!org || choseAgain || sys.state.choosing === true);
  // Nothing read from another church is shown or used: the check on screen must be this church's (church-in-use.ts),
  // and a check of a church Ozzie no longer uses is let go.
  // A church on B1 Church or Breeze has no Planning Center check on screen: a saved one from before a switch is never
  // shown beside its own (rooms, check-ins, names on visitor cards, what is shared with other apps).
  // A check of another plan than the one Settings watch is never shown as that one's, whichever read put it there (issue
  // 227): not once Ozzie knows the plan (it moved on to it, or it was picked from the list), nor once the day of the check
  // itself has passed. Until the plan's own check is in, the pages say it is being checked, or isn't yet. Only a check
  // still ahead stays while a plan's number is typed in Settings, so nothing comes and goes with each digit.
  const otherPlan = !offPc && !fictional && heldCapture !== null && heldCapture.plan_id !== settings.planId;
  const otherBrief = useMemo(() => otherPlan && heldCapture ? buildSundayBrief(heldCapture, rules, heldCapture.completed_at) : null, [otherPlan, heldCapture, rules]);
  // Nor is a check of the plan watched from before it was given a later day: the day that passed is no part of this one
  // (move-on.ts beforeDay; Codex review 5, M1).
  const olderDay = !offPc && !fictional && heldCapture !== null && !otherPlan && beforeDay(heldCapture, dayKept(heldCapture.plan_id));
  const leftBehind = olderDay || (otherBrief !== null && (watchedDay.get(settings.planId) !== null || checkPassed(otherBrief, dayZone(settings), now, dayKept(otherBrief.plan.id))));
  const capture = offPc || leftBehind ? null : onScreenCapture(heldCapture, fictional, org, inUseOrg);
  // The live check on screen, when it is the newest of the first service's plan this Mac has (never the example).
  if (capture && !fictional && capture.kind === "live" && capture.plan_id === settings.planId
    && (mainNow.current?.plan_id !== capture.plan_id || capture.completed_at >= mainNow.current.completed_at)) mainNow.current = capture;
  useEffect(() => {
    if (heldCapture && !fictional && inUseOrg !== undefined && heldCapture.organization !== inUseOrg) setCapture(null);
  }, [heldCapture, fictional, inUseOrg]);
  const refreshRecordings = () => {
    const forOrg = org;
    const done = (list: RecordingSummary[]) => { if (alsoOrg.current !== forOrg) return; setRecordings(list); setRecordingsFor(forOrg); };
    if (forOrg) sundaySource.recordings(forOrg).then(done).catch(() => done([])); else done([]);
  };
  useEffect(refreshRecordings, [org]);
  useEffect(() => saveSettings(settings, typed), [settings, typed]);
  // Scheduled checks read the latest app state through refs; they never change what the person typed.
  const current = useRef({ settings, rules, status, fictional, refreshRecordings, inUseOrg, also: [] as { serviceTypeId: string; planId: string }[],
    dayZone: (): string => macZone(), dayKept: ((): KeptDay | null => null) as (planId: string) => KeptDay | null, holdsRooms: ((): boolean => true) as (c: SundayCapture, now: string) => boolean });
  // Whether the church uses another system, from what this Mac keeps (not render state), so Planning Center's scheduled
  // checks and jobs see no connection from their very first tick at launch (final review H1).
  const onSystemNow = useRef(isOtherSystem(churchSystem.get().main) || churchSystem.get().main === "genesis");
  onSystemNow.current = offPc;
  const noticeDayRef = useRef<NoticeDay | undefined>(undefined);
  // A church on another system: Planning Center's scheduled checks and jobs see no connection, so none runs (review M1).
  // The other services watched are read in the same round (Planning Center only), behind the example too.
  current.current = { settings, rules, status: offPc ? null : status, fictional, refreshRecordings, inUseOrg,
    also: offPc ? [] : also.map(s => ({ serviceTypeId: s.serviceTypeId, planId: s.planId })),
    dayZone: () => onSystemNow.current ? macZone() : dayZone(), dayKept,
    // Which service's check compares and tells a day's rooms: the page's own choice (services-merge.ts roomsHolders) over
    // every watched service's latest check, the one just read in its place. Always with one service.
    holdsRooms: (c, at) => holdsDayRooms(c, at, { organization: current.current.settings.organization, planId: current.current.settings.planId,
      main: mainNow.current, also: alsoNow.current.also, captures: alsoNow.current.captures, rules: current.current.rules, passed: passedAt(at) }) };
  // A live check is acted on only if it is of the church Ozzie uses now: one that finishes, or is shared, after a switch
  // is dropped by every consumer (review S2, L1).
  // So is one the person deleted, held or read since before that (deleted-checks.ts).
  const belongs = (c: SundayCapture) => ofChurchNow(c) && !deletions.has(c);
  /** Whether a Planning Center check is of the church in use now, on Planning Center still (what this Mac keeps, never render state): one read before a switch lands nowhere after it. */
  const ofChurchNow = (c: SundayCapture) => onPcNow() && ofChurchInUse(c, current.current.settings.organization, current.current.inUseOrg);
  const onPcNow = () => [null, PLANNING_CENTER].includes(churchSystem.get().main);
  /** Planning Center's checks held when the church switched to another system: shown and shared no more, their names kept in all the same. */
  const leftChecks = useRef<readonly SundayCapture[]>([]);
  /**
   * Every Planning Center check held here, whichever church it is of (one read before another church's number was typed in
   * Settings stays held until the next check), one of a service that has passed, of a plan moved on from or that landed
   * behind the example included, those the jobs keep (responsibility-runner.ts `held`), and `fresh`, just read. The page, Ask's check again and the jobs all take the names to
   * mask from these (`namesHeld`): what counts, or is on screen, decides what is answered, never what is kept in.
   */
  const checksInMemory = (fresh: SundayCapture | null = null): SundayCapture[] =>
    [...new Set([...Object.values(alsoNow.current.captures), mainNow.current, heldNow.current, ...leftChecks.current, ...runner.held().filter((c): c is SundayCapture => !isSystemCheck(c)), fresh])]
      .filter((c): c is SundayCapture => c !== null && !isExample(c));
  /** The same for another system's, those the jobs keep included. */
  const systemsInMemory = () => [...new Set([...sysNow.current.held, ...runner.held().filter(isSystemCheck).map(c => c.system), ...[genesisNow.current, genesisBeside.current].flatMap(c => c ?? [])])];
  /** Those of the church in use: what may be answered about. */
  const checksHeld = (fresh: SundayCapture | null = null): SundayCapture[] => checksInMemory(fresh).filter(c => c.organization === current.current.settings.organization);
  /**
   * Every name each service of a church has gone by since Ozzie opened, by church and service type, the latest last. A check
   * outlives what Settings name and the list of services watched, so its service's name is never taken from either alone.
   */
  const learnt = useRef(new Map<string, string[]>());
  const learntKey = (type: string, organization = current.current.settings.organization) => JSON.stringify([organization, type]);
  const learn = (type: string, name: string | null | undefined) => {
    const own = name?.trim(), had = learnt.current.get(learntKey(type)) ?? [];
    if (own && had.at(-1) !== own) learnt.current.set(learntKey(type), [...had.filter(n => n !== own), own]);
  };
  /** The service what is kept is of: as it says, else as a check held or the list says of that plan. Null when none does. */
  const keptOf = (kept: { planId: string; serviceTypeId: string | null }): string | null => kept.serviceTypeId ?? checksHeld().find(c => c.plan_id === kept.planId)?.service_type_id
    ?? (listedFor.current === current.current.settings.organization ? alsoNow.current.also.find(s => s.planId === kept.planId)?.serviceTypeId : null) ?? null;
  /** What is kept of the plan watched, as this church's: one version 0.18.1 kept that says none, by a plan known here to be its. */
  const keptHere = () => watchedDay.kept(current.current.settings.organization, [current.current.settings.planId, ...checksHeld().map(c => c.plan_id)]);
  const namesOf = (serviceTypeId: string): readonly string[] => {
    const { organization, serviceTypeId: first, planId } = current.current.settings, kept = keptHere(), of = kept && keptOf(kept);
    for (const [type, name] of Object.entries(kept?.names ?? {})) if (type) learn(type, name);
    if (of) learn(of, kept.service);
    // (The list follows the church in Settings a moment later: never another church's.)
    if (listedFor.current === organization) for (const s of alsoNow.current.also) learn(s.serviceTypeId, s.name);
    const known = learnt.current.get(learntKey(serviceTypeId)) ?? [];
    // Kept by version 0.18.1 with no service said: Settings' own while they name its plan, never learnt as that for good.
    return kept?.service && !of && serviceTypeId === first && kept.planId === planId && !known.includes(kept.service) ? [...known, kept.service] : known;
  };
  /** The services watched and those of the checks held (on another system, only these: Planning Center watches none then). */
  const typesHeld = (checks: readonly SundayCapture[]) => [...new Set([...(onSystemNow.current ? [] : [current.current.settings.serviceTypeId, ...alsoNow.current.also.map(s => s.serviceTypeId)]), ...checks.map(c => c.service_type_id)])];
  /**
   * Names kept of services that can't be told, none of those known: kept in too while one of the services watched, or of a
   * check held, has no name known, since it may be its. Once each has its own, it is none of theirs.
   */
  const unplaced = (): string[] => {
    if (!typesHeld(checksHeld()).some(type => type && !namesOf(type).length)) return [];
    const { organization, planId } = current.current.settings, kept = keptHere();
    const known = new Set([...learnt.current.entries()].flatMap(([key, names]) => (JSON.parse(key) as string[])[0] === organization ? names : []));
    return [kept?.names[""], kept && !keptOf(kept) && kept.planId !== planId ? kept.service : null].filter((n): n is string => Boolean(n) && !known.has(n!));
  };
  /**
   * Keeps the plan watched and its service's name, always with the service they are of, and learns the name at once: it is
   * kept in from then on, whatever Settings say next. What was kept is read first, for its own service's name to stay.
   */
  const keepDay = (planId: string, sort_date: string | null, times: string[], zone: string | null, service: string | null, serviceTypeId: string, since?: string) => {
    settleKept(); learn(serviceTypeId, service);
    watchedDay.set(current.current.settings.organization, planId, sort_date, times, zone, service, serviceTypeId, since);
    if (!unplaced().length) watchedDay.forget(current.current.settings.organization, "");
    setWatchVersion(v => v + 1);
  };
  /**
   * The same for a name alone, from a list of services read; with the date of the plan picked there, when it was, so its
   * day passes even if no check ever reads it.
   */
  const keepName = (planId: string, service: string | null, serviceTypeId: string, sort_date: string | null = null) => {
    if (!service?.trim()) { if (sort_date && !watchedDay.get(planId)?.sort_date) keepDay(planId, sort_date, [], null, null, serviceTypeId); return; }
    settleKept(); learn(serviceTypeId, service);
    watchedDay.named(current.current.settings.organization, planId, service, serviceTypeId, sort_date);
    if (!unplaced().length) watchedDay.forget(current.current.settings.organization, "");
    setWatchVersion(v => v + 1);
  };
  /** What version 0.18.1 kept is given the service it is of, once that is known, before anything takes its place. */
  const settleKept = () => {
    const { organization } = current.current.settings, kept = keptHere(), day = kept && watchedDay.get(kept.planId), of = kept && keptOf(kept);
    if (day && of && !kept.serviceTypeId) watchedDay.set(organization, kept.planId, day.sort_date, day.times, day.zone, day.service, of, day.since);
  };
  /** A service's own name as last learnt, whether or not it is watched now. */
  const nameOf = (serviceTypeId: string): string | null => namesOf(serviceTypeId).at(-1) ?? null;
  /**
   * The names of every check in memory, of the services they are of and of the services watched, for a question to be masked
   * of and native to be told: the one place either comes from. Whichever church or system is open: Planning Center's checks
   * stay held after a switch to another, and another's while one of it is; another church's service goes by what it was
   * called while that church was in use.
   */
  const namesHeld = (checks: readonly SundayCapture[], own: SundayRules) => {
    const here = checks.filter(c => c.organization === current.current.settings.organization);
    const elsewhere = new Set(checks.filter(c => !here.includes(c)).map(c => learntKey(c.service_type_id, c.organization)));
    const others = systemServices(), services = [...typesHeld(here).map(namesOf), ...[...elsewhere].map(key => learnt.current.get(key) ?? []), ...unplaced().map(n => [n])];
    // (One of another system's named only by a day, date or time, "Nov 29, 2026", is sent as typed in a question and kept out of notes alone: LocalNames `asTyped`; Codex review 14, #2.)
    const kept = servicesHeld([...services, ...others.map(n => n && namedByTimeOnly(n) ? null : n)], current.current.fictional);
    // (A service kept that is one of these is that one, never a name of its own.)
    const asTyped = kept.length ? others.flatMap(n => n && namedByTimeOnly(n) ? [n] : []) : [...services, ...others].flatMap(n => n ?? []), known = new Set([...kept, ...asTyped].map(serviceKey)), said = keptNames(keptRecord.current);
    const held = maskedNames(checks, own, kept, systemsInMemory(), asTyped, [...goneNames.current.values()]);
    return withNames(held, [new LocalNames(notJoined(said.roles, held.roles), said.places, {}, [], said.things.filter(t => !known.has(serviceKey(t.name))))]);
  };
  /**
   * The services another system's checks are of and the one watched there, each by its name (one with none of its own counts
   * all the same), a day B1 Church gives as its plan's name ("Nov 29, 2026") too: `namesHeld` says where that one counts.
   */
  const systemServices = (): (string | null)[] => {
    const { connection } = sysNow.current, held = systemsInMemory();
    return [...new Set([...(connection ? [connection.service_name ?? null] : []), ...held.filter(c => c.service && c.service.id !== connection?.service_id).map(c => c.labels["service"] ?? null)].map(n => n?.trim() || null))];
  };
  /**
   * A check Ozzie made by itself has come back: shown if it is of the church in use, but never in place of the example, over
   * which it could land at any time (its pages would then say a real church's check is fictional). It is kept instead
   * (`mainNow`), and shown once the example is left.
   */
  const showCheck = (c: SundayCapture) => { if (belongs(c)) { if (!current.current.fictional) setCapture(c); setNow(new Date().toISOString()); } };
  /** Opens or leaves the example, for a check that comes back before the page is drawn again too. */
  const setFictional = (on: boolean) => { current.current.fictional = on; showFictional(on); };
  /**
   * A job's check is acted on only if it is of the church its jobs read now: a B1 Church or Breeze check of the church and
   * service connected now, or, while the church isn't on another system, a Planning Center check of the church in use and of
   * the plan Settings watch now (never of one just replaced there).
   */
  const ofPlanNow = (c: SundayCapture) => c.plan_id === current.current.settings.planId && c.service_type_id === current.current.settings.serviceTypeId;
  const jobBelongs = (c: JobCheck): boolean => {
    if (!isSystemCheck(c)) return !onSystemNow.current && belongs(c) && ofPlanNow(c);
    const held = churchSystem.get();
    return isOtherSystem(held.main) && ofConnection(c.system, held.connection) && !deletions.has(c.system);
  };
  // Only what is of the church in use: another one's is kept for when it is back (proactive.ts viewFor).
  const pcKept = useProactiveView(proactive), systemKept = useProactiveView(systemProactive);
  const pcAutomatic = useMemo(() => viewFor(pcKept, churchHere), [pcKept, churchHere]), systemAutomatic = useMemo(() => viewFor(systemKept, systemChurchKey), [systemKept, systemChurchKey]);
  // Keeping watch shows the schedule of the church's own system.
  // On Genesis it is the church systems' schedule too, which never runs there: Planning Center's history isn't counted.
  const automatic = offPc ? systemAutomatic : pcAutomatic;
  // What anything kept here still names is kept in like a check's, whether or not one held still has it (kept-names.ts; Codex review 18, C1; review 19, #1).
  const [writtenRoles, setWrittenRoles] = useState<readonly string[]>([]);
  keptRecord.current = useMemo(() => [pcKept.history, systemKept.history, writtenRoles.map(role => ({ role }))], [pcKept.history, systemKept.history, writtenRoles]);
  const namesSaid = keptNames(keptRecord.current);
  // Genesis: read on opening and on the person's interval while Ozzie is open (never while everything is paused), each read
  // recorded for What happened; the first that works marks its result seen (review of e9cbd97d, M6).
  const genesis = useGenesisChurch({ state: sys.state, on: onGenesis, intervalMinutes: automatic.prefs.intervalMinutes, paused: automatic.schedule.paused,
    now: () => new Date().toISOString(), record: (work, trigger) => recorder.checkSystem(work, "genesis", trigger),
    onSeen: church => { const kept = churchSystem.get(); if (kept.main === "genesis" && kept.genesis?.church_id === church && !kept.genesis.result_seen) sys.setState({ ...kept, genesis: { ...kept.genesis, result_seen: true } }); } });
  genesisNow.current = genesis.capture;
  // What Settings' "Also read Genesis" read, on its page: its groups, events and forms are kept in from then on, until its
  // key is let go or another read takes its place (Codex review 5, H2).
  // Built for the week the example is shown in, each time it is opened (review of d4bb7c4c, M1): never the week the app started in.
  const exampleWeek = fictional ? exampleNow() : null;
  const genesisExampleShown = useMemo(() => onGenesis && exampleWeek ? genesisExample() : null, [onGenesis, exampleWeek]);
  // What the Genesis pages show: the fictional example church while it is on, else the last read.
  const genesisShown = fictional && genesisExampleShown ? genesisExampleShown : { capture: genesis.capture, view: genesis.view };
  // A check that ended after the person deleted the saved checks: the copy native saved as it ended goes as they did, once.
  const deletedAgain = useRef(new WeakSet<object>());
  // Only where its own church's saved checks were deleted: another church's stay, though none held here is shared again.
  const deletedSince = (c: SundayCapture | SystemCapture, since: number, church: string, deleteAgain: () => Promise<unknown>): boolean => {
    if (!deletions.has(c, since)) return false;
    if (deletions.copiesWent(church, since) && !deletedAgain.current.has(c)) { deletedAgain.current.add(c); void deleteAgain().catch(() => undefined); }
    return true;
  };
  const hooks: ProactiveHooks = useMemo(() => ({
    // The notice names the watched service's real day (a closed code, never text: spec §5.2, contract N8).
    context: () => ({ ...current.current, ...(onSystemNow.current ? { status: null } : {}), ...(noticeDayRef.current ? { noticeDay: noticeDayRef.current } : {}) }),
    onStatus: setStatus,
    onCapture: (c, trigger) => {
      // Responsibilities due soon share this check rather than reading Planning Center again.
      // (Never one of a plan forgotten while it was read: setCapture.)
      if (belongs(c) && !stale(c)) runner.captured(c);
      if (belongs(c) && c.kind === "live" && !stale(c)) {
        mainNow.current = c;
        // Settings' service read, and still Settings' own: watched, so any Stop watching of it still owed is kept, not
        // finished.
        // (On a phone, once watch.json holds those Settings: until then it stays owed, and is left alone while watched.)
        if (keptService(c.organization) === c.service_type_id) keepInLine(c.organization, c.service_type_id, SETTINGS, () => keptService(c.organization) === c.service_type_id);
        // A successful phone check supersedes the last manual error, including a scheduled retry.
        if (onPhone()) { setProblem(""); setRefused(false); }
      }
      current.current.refreshRecordings();
      void desktopRecorder().idle().then(() => setLedgerVersion(v => v + 1));
      // A scheduled check shows its result unless the person is looking at the fictional example.
      if (trigger !== "manual") showCheck(c);
    },
    // Something got worse: Keep Sunday covered may check sooner, and then sends the one notice about it.
    onChanges: handChanges(runner),
    // One of the other services watched, read in the same round: kept by its plan while that service is still watched and
    // it is of the church in use (behind the example, for when it is left), with what it read of its day for the page and moving on.
    onAlsoCapture: c => {
      if (!belongs(c) || !alsoNow.current.also.some(s => s.planId === c.plan_id && s.serviceTypeId === c.service_type_id)) return;
      const before = alsoNow.current.captures, next = heldWith(before, c, alsoNow.current.also.map(s => s.planId));
      goneNames.current = goneWith(goneNames.current, Object.values(before).filter(x => !Object.hasOwn(next, x.plan_id)), x => maskedNames([x], current.current.rules));
      alsoNow.current.captures = next;
      setAlsoCaptures(alsoNow.current.captures);
      setAlsoProblems(p => Object.hasOwn(p, c.plan_id) ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== c.plan_id)) : p);
      const read = buildSundayBrief(c, current.current.rules, new Date().toISOString()), placed = checkDay(read, dayKept(c.plan_id));
      if (!beforeDay(read, dayKept(c.plan_id))) setAlso(list => readDay(list, c.plan_id, placed.sort_date, placed.times, read.time_zone));
      setNow(new Date().toISOString());
    },
    // A check of one of them that brought nothing: its own part of the page says why, in fixed words.
    onAlsoFailure: (planId, error) => {
      // A deleted one stayed on screen only until this: with nothing newer read, every page, Ask and the jobs leave it out
      // alike (Codex review 4, M3).
      const was = alsoNow.current.captures[planId];
      if (was && deletions.has(was)) {
        alsoNow.current.captures = Object.fromEntries(Object.entries(alsoNow.current.captures).filter(([k]) => k !== planId));
        setAlsoCaptures(alsoNow.current.captures);
      }
      setAlsoProblems(p => ({ ...p, [planId]: sundayProblem(error) }));
    },
    // One that ended after the leader stopped watching it: the copy native saved as it ended is deleted too, so nothing of
    // it stays, as the question said. Never the first service's plan.
    onAlsoDropped: c => {
      // Only a service whose Stop watching is still owed (native saves no copy of one once its stop is done): one let go
      // another way (made Settings' own, even if changed back since), or watched again since, keeps its saved checks.
      const owed = owedStore.get(c.organization).find(o => o.serviceTypeId === c.service_type_id);
      if (!owed || owed.kept) return;
      // Still watched another way (made Settings' own, the example open, another system in front), or being made Settings'
      // own (its number typed there, its plan not yet): nothing of it goes.
      const s = current.current.settings;
      if (watchingNow(c.organization).has(c.service_type_id) || (s.organization === c.organization && s.serviceTypeId === c.service_type_id)) return;
      // Its copy is noted with its stop and goes as any owed Stop watching does: by its service (never another service's
      // check of that plan), while its church is on screen, with native told what is watched (owedStore, finishOwed; one
      // under way now leaves it for the stop's own end or the next try).
      if (owedStore.add(c.organization, { serviceTypeId: c.service_type_id, plans: [c.plan_id] })) void finishOwed();
    },
    deletions: deletions.count,
    // (Nor is one of a church left while it was read compared, told or handed on: its saved copy stays.)
    deleted: (c, since) => deletedSince(c, since, checksKey(PLANNING_CENTER, c.organization), () => sundaySource.deleteRecordings(c.organization).finally(() => current.current.refreshRecordings())) || !ofChurchNow(c),
  }), []);
  // A church on B1 Church or Breeze: the connection this Mac keeps when each check starts (never render state), and the
  // read of its watched service, moving on first once its day has passed (systemRead below).
  const systemRead = useRef<() => Promise<SystemCapture>>(() => Promise.reject(new SystemReadFailure("b1", "unavailable")));
  const watchNow = (): SystemWatch | null => {
    const held = churchSystem.get();
    return isOtherSystem(held.main) && held.connection ? { connection: held.connection, read: () => systemRead.current() } : null;
  };
  const systemHooks: ProactiveHooks<SystemCapture> = useMemo(() => ({
    // Planning Center's connection is never part of it; the notice names the watched service's real day (a closed code).
    context: () => ({ ...current.current, status: null, system: watchNow(), also: [], ...(noticeDayRef.current ? { noticeDay: noticeDayRef.current } : {}) }),
    onStatus: () => undefined,
    onCapture: c => {
      // Kept only when it is of the church and service watched now (system-church.ts `take`).
      sysNow.current.take(c);
      // Jobs due soon share this check rather than reading the system again (only one of the service watched now).
      const job = systemJobCheck(c, churchSystem.get().connection?.zone ?? null);
      if (job && jobBelongs(job)) { runner.captured(job); jobsGate.checked(c, churchSystem.get().connection?.zone ?? null); }
      void desktopRecorder().idle().then(() => setLedgerVersion(v => v + 1));
      setNow(new Date().toISOString());
    },
    deletions: deletions.count,
    deleted: (c, since) => deletedSince(c, since, checksKey(c.system, c.church.id), () => c.system === "genesis" ? Promise.resolve() : deleteChecksOrLater({ system: c.system, church_id: c.church.id }).finally(() => sysNow.current.refreshSaved())),
    // Something got worse: Keep services covered may check sooner, and then sends the one notice about it, as on Planning Center.
    onChanges: handChanges(runner),
    // A check on its own that brought nothing says why on the service's page, as Check now does (a key no longer accepted).
    onFailure: (error, trigger) => {
      if (trigger !== "manual") sysNow.current.fail(error);
      // A key the system no longer accepts holds the church's jobs back until a check reads it again (system-jobs.ts).
      const held = churchSystem.get().connection;
      const of = error instanceof SystemReadFailure && error.church ? `${error.system}:${error.church}` : held ? `${held.system}:${held.church_id}` : null;
      jobsGate.failed(of, error);
      void desktopRecorder().idle().then(() => setLedgerVersion(v => v + 1));
    },
  }), []);
  useEffect(() => () => { proactive.stop(); systemProactive.stop(); }, []);
  // Seen in Ozzie only while the window is on screen: with it closed, Ozzie keeps running in the menu bar.
  const visible = useWindowVisible();
  // (Never Planning Center's while they aren't shown: they are new still, once its church is back.)
  useEffect(() => { if (page === "automatic" && visible && (offPc || churchHere)) (offPc ? systemProactive : proactive).markSeen(); }, [page, automatic.unseen, visible, offPc, churchHere]);
  useEffect(() => { if (page === "cards") setCardsOpened(true); }, [page]);
  // Run a due check as soon as a saved connection and a chosen Sunday are known, not at the next timer tick.
  const readiness = proactiveReadiness(settings, offPc ? null : status);
  useEffect(() => { if (readiness === "ready") { void proactive.tick(); void runner.tick(); } }, [readiness]);
  // A phone: whether it wakes Ozzie for checks while it is closed (closed-checks.ts; mobile-checks-while-closed.md 2.5;
  // Android since slice 4, an iPhone or iPad since slice 5), asked at each opening, each return to Ozzie and whenever what
  // it watches changes (Android's native tests the engine first when this phone's web view hasn't been). On while Planning Center's check is set up, connected and not paused; off
  // when paused, on another system, not set up or signed out; left as it is while that isn't known. Whether Ozzie may
  // show notices is read again at the same moments: the person may have changed it in the phone's settings. So is, on
  // Android, whether the phone blocks Ozzie's background data (slice 6: Keeping watch then says checks while closed wait
  // for Wi-Fi); an iPhone's and a Mac's native would only answer "unknown", so they aren't asked.
  const wanted = closedWanted({ phone: onPhone(), paused: pcAutomatic.schedule.paused, otherSystem: offPc, readiness, status });
  const closedView = useClosedChecks();
  useEffect(() => { if (wanted !== null && visible) void closedChecks.sync(wanted, pcAutomatic.prefs.intervalMinutes); },
    [wanted, pcAutomatic.prefs.intervalMinutes, visible]);
  useEffect(() => { if (onPhone() && visible) void closedChecks.refreshNotices(); }, [visible]);
  useEffect(() => { if (onAndroid() && visible) void closedChecks.refreshData(); }, [visible]);
  // Both are read again each time Ozzie's window has focus back, as after Data Saver is turned on from Quick Settings with
  // Ozzie still on screen (slice 6 review round 1, L3); nothing on the Mac.
  useEffect(() => readAgainOnFocus(window), []);
  // The same for a church on another system, as soon as its service and first result are known.
  const systemWatchReady = systemReady(onSystem && sys.connection ? { connection: sys.connection, read: () => systemRead.current() } : null);
  useEffect(() => { if (systemWatchReady) { void systemProactive.tick(); void runner.tick(); } }, [systemWatchReady]);
  // Keeping watch and Today show the jobs the church's system can run: shown again when the church's system changes.
  const jobsSystem = useRef(onSystem);
  useEffect(() => { if (jobsSystem.current !== onSystem) { jobsSystem.current = onSystem; void runner.refresh(); } }, [onSystem]);
  // Keeping watch reads the latest app state through refs, like the Sunday schedule.
  const watch = useRunnerView(runner);
  useEffect(() => { if ((page === "automatic" || page === "today") && visible) runner.markSeen(); }, [page, watch.unseen, visible]);
  // Today in front: read the calendars again once the last read is over 15 minutes old (checked as the clock ticks).
  useEffect(() => { if (page === "today" && visible) void calendars.readIfOld(); }, [page, visible, calendars, now]);
  // The church's own lists (church-sources.ts): read on this Mac, kept in memory, shown only on Church lists and beside
  // a matched Sunday card. Read when one of those pages is opened or the window comes forward, again then once the last
  // read is over an hour old; never as the clock ticks, since a private link's read is a request to the internet.
  const [churchSources] = useState(() => createChurchSources());
  const sourcesState = useChurchSources(churchSources);
  useEffect(() => { if ((page === "sunday" || page === "lists") && visible) void churchSources.readIfOld(); }, [page, visible, churchSources]);
  /**
   * The other services' latest checks as a count across services needs them between renders (a job's run, Ask checking
   * again): each one's brief, its own rooms and group meetings (beside `main`, the first service's check, for which
   * service holds a day's rooms: services-merge.ts otherOperations) and the leader's decisions kept on this Mac, of the
   * church in use only (a job runs on it with the example open too), never on another system. A service whose day has passed counts
   * nowhere (issue 229): `counted` leaves it out. `states`: what each one watched is, read or not, as the page's `alsoStates`.
   */
  const othersNow = (at: string, main: SundayCapture | null): { parts: OtherPart[]; counted: OtherPart[]; captures: SundayCapture[]; states: { service: AlsoWatched; state: WatchedState; held: boolean }[] } => {
    if (onSystemNow.current) return { parts: [], counted: [], captures: [], states: [] };
    const { also: list, captures } = alsoNow.current;
    const orgNow = current.current.settings.organization, rulesNow = current.current.rules;
    // (Never one the person deleted, though a live one stays on screen until its next check: Codex review 3, H3.)
    const caps = list.flatMap(s => { const c = captures[s.planId]; return c && c.organization === orgNow && c.service_type_id === s.serviceTypeId && !deletions.has(c) && !beforeDay(c, s) ? [c] : []; });
    const ops = otherOperations(main, caps, rulesNow, { now: at, passed: passedAt(at) });
    const parts = caps.map((c, i) => {
      const b = briefAt(c, rulesNow, at);
      let d: SundayDecision[] = [];
      try { d = loadDecisions(deviceStorage(), decisionsStorageKey(b.mode, c.organization, c.plan_id)); } catch { /* none kept */ }
      return { plan_id: c.plan_id, brief: b, decisions: d, operations: ops[i]?.operations ?? null, roomsWith: ops[i]?.roomsWith ?? null };
    });
    const zone = dayZone();
    const states = list.map(service => {
      const part = parts.find(p => p.plan_id === service.planId);
      return { service, held: Boolean(part), state: watchedState({ example: false, signedOut: signedOutNow.current, check: part ? checkPassed(part.brief, zone, at, service) ? "passed" : "ahead" : null,
        over: hasPassed(service, zone, at), nothingNewer: noNewerNow.current.has(nextKey(orgNow, service.serviceTypeId, service.planId)), reading: false }) };
    });
    return { parts, counted: parts.filter(p => states.some(x => x.service.planId === p.plan_id && isCounted(x.state))), captures: caps, states };
  };
  /** The first service, by a check of it just read, as the page's own `first` would be. */
  const firstNow = (c: SundayCapture, b: SundayBrief, at: string): WatchedState => watchedState({ example: false, signedOut: signedOutNow.current,
    check: beforeDay(b, dayKept(c.plan_id)) ? null : checkPassed(b, dayZone(), at, dayKept(c.plan_id)) ? "passed" : "ahead", over: false, nothingNewer: noNewerNow.current.has(nextKey(c.organization, c.service_type_id, c.plan_id)), reading: false });
  /**
   * What Ask's check again and a job's AI write-up read: a fresh check of the first service with every other service watched,
   * as the page shows them (merged brief, names on this Mac, each role's service), never only the first one.
   */
  const mergedHarness = (c: SundayCapture, at: string, own: { rules: SundayRules; decisions: readonly SundayDecision[]; status: ConnectionStatus | null; configured: boolean },
    refresh?: HarnessData["refresh"], passedToo = false): HarnessData => {
    const { parts: all, counted, captures: read, states } = othersNow(at, c);
    const parts = passedToo ? all : counted;
    const first = briefAt(c, own.rules, at);
    // One that has passed counts nowhere (issue 229), as on the page; `passedToo` for a job whose own count still says it.
    const state = firstNow(c, first, at), counts = passedToo || isCounted(state);
    const mainRooms = firstRoomsWith(c, read, own.rules, at, passedAt(at)) === null;
    const operations = counts ? sundayOperations(c, own.rules, { now: at, ...(mainRooms ? {} : { rooms: false }) }) : followUpsOnly(c, own.rules, { now: at });
    const m = mergeParts(counts ? { brief: first, decisions: own.decisions } : null, parts, counts ? null : followUpsReadAt(c, first, operations));
    const mainName = nameOf(c.service_type_id), held = checksHeld(c), masked = namesHeld(checksInMemory(c), own.rules);
    const main = counts ? { brief: first, name: mainName } : null;
    const named = parts.map(p => ({ plan_id: p.plan_id, brief: p.brief, name: alsoNow.current.also.find(x => x.planId === p.plan_id)?.name ?? null }));
    const teams = teamServices(main, named);
    // A question may name any service watched; its name becomes a label, never sent (core ask.ts PrepareOptions `services`).
    const left = states.filter(x => !parts.some(p => p.plan_id === x.service.planId));
    const asked = askServices(main, named, [...(counts ? [] : [notCounted({ name: mainName, state, held: true })]), ...left.map(x => notCounted({ name: x.service.name, state: x.state, held: x.held }))], masked.services.length > 1);
    // As the page's own `alsoUnread`: only a service that counts, or one known to have nothing newer planned, is vouched for.
    const unread = (!counts && isUnread(state)) || left.some(x => isUnread(x.state));
    const base = counts ? c : read.find(x => x.plan_id === parts[0]?.plan_id) ?? c;
    return buildHarnessData({ capture: mergedNames(base, held.filter(x => x !== base)),
      ...(parts.length || asked ? { captures: [...(counts ? [{ service: mainName, capture: c }] : []), ...named.flatMap(p => { const x = read.find(x => x.plan_id === p.plan_id); return x ? [{ service: p.name, capture: x }] : []; })] } : {}), masked, fictional: false, rules: own.rules, decisions: m?.decisions ?? [], status: own.status, configured: own.configured,
      now: at, brief: m?.brief ?? null, operations, serviceOfTeam: teams, ...asked,
      followUpsOnly: !counts, unread, serviceTypes: serviceTypesOf(held),
      // Each other service's own rooms and group meetings, by its name, for a question about it (core harness tools.ts).
      alsoOperations: harnessOperations(named.map((p, i) => ({ ...p, operations: parts[i]?.operations ?? null, roomsWith: parts[i]?.roomsWith ?? null }))) }, refresh);
  };
  const runnerState = useRef({ readiness, status, rules, decisions: [] as readonly SundayDecision[], modelReady,
    prefs: automatic.prefs, zone: macZone(), procedures, loop, workspace: "this-mac", capture, fictional, configured: false, sunday: null as string | null });
  /** The leader's decisions about a job's check's service, as its page applies them (a live check and a saved copy share them). */
  const decisionsOf = (c: JobCheck): SundayDecision[] => { try { return loadDecisions(deviceStorage(), decisionsStorageKey("live", c.organization, c.plan_id)); } catch { return []; } };
  const runnerHooks: RunnerHooks = useMemo(() => ({
    context: () => {
      const s = runnerState.current;
      // A church on B1 Church or Breeze (as this Mac keeps it, never render state): its jobs read its checks, ready when its
      // own schedule is (a service watched, a first result seen and, for B1 Church, the zone confirmed).
      const held = churchSystem.get();
      const system = isOtherSystem(held.main) ? held.main : null;
      if (system) return {
        ready: systemReady(watchNow()) && !jobsGate.blocked(held.connection ? `${held.connection.system}:${held.connection.church_id}` : null), granted: ["services"], rules: s.rules, system,
        // The church in use as this Mac keeps it now, ahead of what the runner was last told: another church's job never starts.
        church: held.connection ? `${held.connection.system}:${held.connection.church_id}` : null,
        zone: s.zone, macZone: macZone(), quiet: { start: s.prefs.quietStart, end: s.prefs.quietEnd }, urgentDuringQuiet: s.prefs.urgentDuringQuiet,
        urgentWithinHours: s.prefs.urgentWithinHours, modelReady: s.modelReady,
        // The leader's decisions about that service, kept under the church's placeholder scope as its page keeps them.
        decisionsFor: decisionsOf,
      };
      return {
        ready: s.readiness === "ready", granted: grantedFor(s.fictional ? null : s.capture, false, s.status), rules: s.rules,
        church: current.current.inUseOrg ?? null,
        zone: s.zone, macZone: macZone(), dayZone: () => dayZone(), dayKept, quiet: { start: s.prefs.quietStart, end: s.prefs.quietEnd }, urgentDuringQuiet: s.prefs.urgentDuringQuiet,
        urgentWithinHours: s.prefs.urgentWithinHours,
        modelReady: s.modelReady,
        // The leader's decisions about that check's Sunday, as the Sunday page applies them, so Keep Sunday covered counts
        // what the page shows (review item 2). A live check and a saved copy of the same Sunday share them.
        decisionsFor: c => { try { return loadDecisions(deviceStorage(), decisionsStorageKey("live", c.organization, c.plan_id)); } catch { return []; } },
        // The other services watched, as the Services page shows them (read in the same round as the run's check), each with
        // its own rooms and group meetings beside the run's check of the first service, which may leave its day's rooms to one.
        alsoServices: main => {
          const at = new Date().toISOString(), { parts, captures, states } = othersNow(at, main);
          const unread = [firstNow(main, briefAt(main, current.current.rules, at), at), ...states.map(x => x.state)].some(isUnread);
          return parts.length || unread ? { firstRooms: firstRoomsWith(main, captures, current.current.rules, at, passedAt(at)) === null, unread,
            others: parts.map(p => ({ plan_id: p.plan_id, brief: p.brief, decisions: p.decisions, operations: p.operations ?? null })) } : null;
        },
      };
    },
    // The same check as "Check Planning Center now" (one at a time, recorded in the task ledger as automatic). A church on
    // B1 Church or Breeze: the same check as its "Check … now" (its own schedule's read of the watched service).
    check: async () => {
      const held = churchSystem.get();
      if (isOtherSystem(held.main)) {
        const read = await askAgain(() => systemProactive.checkNow("automatic"));
        const job = systemJobCheck(read, churchSystem.get().connection?.zone ?? null);
        if (!job) throw new SystemReadFailure(held.main, "invalid-response", held.connection?.church_id ?? null);
        return job;
      }
      // (One of a service whose Stop watching finished while it was read: asked once more, for what is watched now.)
      const c = await askAgain(() => proactive.checkNow("automatic"));
      showCheck(c);
      void desktopRecorder().idle().then(() => setLedgerVersion(v => v + 1));
      return c;
    },
    belongs: jobBelongs,
    // With an AI model: the template's procedure through the harness, each step paid from this run's grant. Its
    // write-up is kept with the run, people as id tokens (harness-bridge keptWriteup); it decides nothing.
    prepare: async (r, grant, c, signal, trigger) => {
      const s = runnerState.current;
      if (!s.procedures || !jobBelongs(c)) return null;
      // Every service watched, as the job's count says them (owner decision 2026-11-19). A church on B1 Church or Breeze:
      // its own check, as Ask reads it.
      const at = new Date().toISOString();
      const data = isSystemCheck(c) ? systemJobHarness(c, s.rules, decisionsOf(c), at) : mergedHarness(c, at, { ...s, decisions: decisionsOf(c) }, undefined, r.template !== "keep-sunday-covered" && r.template !== "morning-briefing");
      // Every service has passed: nothing to write up, and no AI step spent on it.
      if (!data?.brief) return data ? "nothing" : null;
      // Every service it is made from (mergedHarness's own), so Stop watching one of them forgets the write-up.
      const services = isSystemCheck(c) ? undefined : [...new Set([c.service_type_id, ...othersNow(at, c).captures.map(o => o.service_type_id)])];
      const h = createAppHarness({ workspace_id: s.workspace, data, skills: s.procedures, session: harnessSession, loop: s.loop, recorder: desktopRecorder(), step: responsibilityStep(grant.run_id) });
      const observer = desktopRecorder().task("skill", r.skill_id, trigger ? `job:${r.template}:${trigger}` : undefined);
      // A pause aborts the run's signal, which stops the AI work at once (the loop cancels its step and tools).
      const outcome = await h.runSkill(r.skill_id, { onEvent: observer.onEvent, ...(signal ? { signal } : {}) });
      const ai_steps = modelSteps(outcome.events);
      // A "limit" from a spent allowance, not this run's own limit, as native named it (review G).
      const native = stepNotes.take(outcome.events[0]?.task_id ?? "");
      if (outcome.status !== "verified" || !outcome.answer) {
        // The AI's answer listed more facts than Ozzie checks in one answer: Ozzie writes the write-up itself from what the
        // task read, marked as its own and recorded as written on this Mac (owner decision 2026-12-02, issue 75). Only then.
        // A pause right after the refusal: no write-up of Ozzie's own and no record of one, as with Ask's fallback (review L1).
        const own = signal?.aborted ? null : writeupAfterTooMany(h, outcome, native, r.skill_id, desktopRecorder());
        void desktopRecorder().idle().then(() => setLedgerVersion(v => v + 1));
        return { status: outcome.status, code: outcome.code, writeup: own, ai_steps, allowance: allowanceSpent(native), noCredit: native === "no-credit", ...(services ? { services } : {}) };
      }
      void desktopRecorder().idle().then(() => setLedgerVersion(v => v + 1));
      const left = await writeupLooked(h, outcome, signal);
      const writeup = keptWriteup(h, outcome, left);
      const task = outcome.events[0]?.task_id, end = composeAnswer(outcome.answer, outcome.evidence).kind;
      // Not recorded as "nothing needed a decision" when the write-up doesn't say it (Codex review 7, #10).
      if (task) desktopRecorder().ended(task, left && (left.unread || left.adds) ? "facts" : end);
      return { status: "verified", code: null, writeup, ai_steps, ...(services ? { services } : {}) };
    },
  }), [harnessSession]);
  // The native timer wakes the page (even with the window closed), reports Mac sleep, Pause everything
  // from the menu bar, and the window coming back (a briefing that was announced opens Today).
  useEffect(() => {
    const openToday = () => { if (runner.view().open_today && thisPageOnScreen().screen.visible()) { setPage("today"); runner.clearOpenToday(); } };
    const stop = background.on({
      tick: () => { void runner.tick(); void proactive.tick(); void systemProactive.tick(); },
      wake: (slept, at) => runner.wake(slept, at),
      // Pause everything takes effect at once; lifting it puts the Sunday check back as it was.
      paused: paused => { proactive.pauseWithEverything(paused); systemProactive.pauseWithEverything(paused); void runner.pausedElsewhere(paused); },
      shown: openToday,
      quitAsked: setQuitAsk,
    });
    document.addEventListener("visibilitychange", openToday);
    return () => { stop(); document.removeEventListener("visibilitychange", openToday); };
  }, []);
  // Fill only empty fields; never overwrite what the person entered.
  // Automatic checks start after this settles, so they never race the developer autopilot.
  useEffect(() => {
    let waited: ReturnType<typeof setTimeout> | undefined;
    // On an iPhone or iPad, iOS can start Ozzie in the background for a check while it is closed: none of this (the
    // saved sign-in's check, which renews it, and the automatic checks) starts until Ozzie is on screen
    // (on-screen-first.ts; review round 1, N1). A Mac and Android start at once, as before.
    const stopWaiting = onScreenFirst(() => {
      let begun = false;
      const begin = () => { if (begun) return; begun = true; proactive.start(hooks); systemProactive.start(systemHooks); runner.start(runnerHooks); started.resolve(); };
      let checkedOnce = false;
      const launchCheckDone = (stuck: boolean) => { if (checkedOnce) return; checkedOnce = true; if (stuck) setLaunchStuck(true); setLaunchChecked(true); };
      // A native launch command that never answers never leaves the page stuck (review L6): after LAUNCH_WAIT_MS launch
      // decides anyway (a brand-new Mac gets the first screen; a set-up church keeps its saved check) and checks start.
      waited = setTimeout(() => { setLaunched(true); setStatusRead(true); launchCheckDone(true); begin(); }, LAUNCH_WAIT_MS);
      void background.info().then(info => {
        debugRunner.fast = info.fastSchedule;
        if (info.probe) background.on(startProbe(line => { void invoke("dev_log", { line }).catch(() => undefined); }));
      });
      sundaySource.devDefaults().then(d => {
        const merged = (s: Settings) => ({
          clientId: s.clientId || d.clientId, organization: s.organization || d.organization,
          serviceTypeId: s.serviceTypeId || d.serviceTypeId, planId: s.planId || d.planId,
        });
        setSettings(merged);
        // Release builds report nothing here, so anything reported means a debug build.
        const isDebug = Boolean(d.clientId || d.organization || d.serviceTypeId || d.planId || d.autopilot || d.autopilotOperations);
        const chosenLoop = devLoop.get(isDebug);
        if (isDebug) { setDebug(true); setLoop(chosenLoop); enableDebugLines(); debugRunner.lines = true; }
        if (d.autopilot) {
          // The developer autopilot starts the checks itself, when it is done.
          clearTimeout(waited);
          setSetup(null); launchCheckDone(false);
          setPage("sunday");
          void runAutopilot(merged(loadSettings()), devChurchRules(devKidsRules(loadRules(), d.kidsTeams), d.forms), Boolean(d.autopilotOperations), c => { setCapture(c); setFictional(false); refreshRecordings(); },
            { recorder, loop: chosenLoop }, Boolean(d.autopilotOneClick), { checkIns: Boolean(d.autopilotCheckIns), registrations: Boolean(d.autopilotRegistrations) })
            .then(() => model.status().then(s => setModelReady(s.configured)).catch(() => undefined))
            .finally(() => {
              begin();
              // Then a responsibility from a typed request, confirmed, run once, and a limit probe.
              void responsibilityAutopilot(runner, () => runnerState.current.zone, () => runnerState.current.sunday, debugRunner.fast);
            });
        } else {
          // The saved sign-in is checked once on launch, so automatic checks (and "check when Ozzie opens") can run.
          // Native code checks the church Ozzie last used whatever Settings name (a switch carried out just before a quit
          // included), and Settings then follow it (review S3, M1 and L1).
          void connection.status().then(async held => ({ held,
            // A church on another system: its saved Planning Center sign-in (if one survived a switch) isn't renewed or used.
            verified: onSystemNow.current ? null : await verifySavedOnLaunch(merged(loadTyped()), held) }))
            .then(({ held, verified }) => {
              // What the check found, or what native already held when there was nothing to check: applied before the
              // launch check counts as done, so nothing says "not connected" in between (0.3.0 live click-through).
              const known = verified ?? held;
              if (known) {
                setStatus(known);
                // The scheduler reads this ref on its first tick, before React re-renders (its context hides it on another system).
                current.current = { ...current.current, status: onSystemNow.current ? null : known };
              }
              launchCheckDone(false);
            }).catch(() => undefined).finally(() => { launchCheckDone(false); clearTimeout(waited); begin(); });
        }
      }).catch(() => { launchCheckDone(false); clearTimeout(waited); begin(); }).finally(() => setLaunched(true));
    }, thisPageOnScreen());
    return () => { stopWaiting(); clearTimeout(waited); };
  }, []);
  useEffect(() => saveRules(savedRules), [savedRules]);

  const pcBrief = useMemo(() => capture ? fictional ? buildSundayBrief(capture, rules, capture.completed_at, true) : briefAt(capture, rules, now) : null, [capture, rules, now, fictional]);
  // A church on another system: the brief from its own check, or its own fictional example church (fictional.ts).
  const systemShown = Boolean(onSystem) && !fictional;
  const systemExample = useMemo(() => {
    if (!onSystem || !fictional) return null;
    const example = exampleSystem(onSystem, exampleNow());
    const built = buildSystemBrief(example, { confirmedZone: example.church.time_zone }, now, { fictional: true });
    return built.ok ? { capture: example, brief: built.brief } : null;
  }, [onSystem, fictional, fictional ? exampleNow() : null]);
  const mainRead = onSystem ? (fictional ? systemExample?.brief ?? null : sys.built?.brief ?? null) : pcBrief;
  // Each other service watched, from its latest check while it is still watched and of the church in use, with the leader's
  // own decisions for it; never beside the example or for a church on another system.
  // Its checks, of the church in Settings and in use (a switch under way shows none of the church before it).
  const alsoShownCaptures = useMemo(() => offPc || fictional ? [] : also.flatMap(s => {
    const c = alsoCaptures[s.planId];
    return c && c.organization === org && (inUseOrg === undefined || c.organization === inUseOrg) && c.service_type_id === s.serviceTypeId && !beforeDay(c, s) ? [{ service: s, capture: c }] : [];
  }), [also, alsoCaptures, offPc, fictional, org, inUseOrg]);
  const alsoRead = useMemo(() => alsoShownCaptures.map(p => ({ ...p, brief: briefAt(p.capture, rules, now) })), [alsoShownCaptures, rules, now]);
  // With several services watched, "for anyone on your kids teams" stays only where every one of them bears it out: taken
  // out here, so every page, mark and answer reads the same finding (core kids-rules.ts anyoneAcross; Codex review 11, #M6).
  const [brief, alsoParts] = useMemo(() => {
    const read = anyoneAcross([...(mainRead ? [mainRead] : []), ...alsoRead.map(p => p.brief)]);
    const main = mainRead ? read.shift()! : null;
    return [main, alsoRead.map((p, i) => read[i] === p.brief ? p : { ...p, brief: read[i]! })] as const;
  }, [mainRead, alsoRead]);
  // The names the pages resolve, from the check on screen (Planning Center's, or the other system's).
  const shownNames = onSystem ? (fictional ? systemExample?.capture.names : sys.capture?.names) : capture?.names;
  // "Looks good — I'll send it" marks (asked.ts, audit item 18): kept on this Mac by ids; dropped once the plan changes for
  // that person or the Sunday passes. Never part of the fictional example, and handed to the pages only as words and Undo.
  const [askedStore] = useState(() => askedMemory(browserStore, () => localDate(new Date().toISOString(), brief?.time_zone ?? macZone())));
  const [askedMarks, setAskedMarks] = useState<AskedMark[]>(() => askedStore.all());
  const liveBrief = brief && !fictional && brief.mode === "live" ? brief : null;
  /** The church the check on screen is of, as what is kept of it here says it: null for the example. */
  const askedChurch = fictional ? null : onSystem ? systemChurchKey : capture?.organization ?? null;
  useEffect(() => { if (liveBrief && askedChurch) setAskedMarks(askedStore.settle(liveBrief, askedChurch)); }, [liveBrief?.plan.id, liveBrief?.completed_at, askedChurch, askedStore]);
  /**
   * One service's marks as a page shows them: those still holding for that service's own check (each is kept by its own
   * plan, so another service's never shows, even on a role of the same name), with Undo; the role said with `service` when
   * one is given (Today, with several services watched).
   */
  const askedLinesFor = (b: SundayBrief | null, names: Readonly<Record<string, string>>, church: string | null, service: string | null = null): AskedLine[] => (church ? holding(askedMarks, b, church) : []).map(m => {
    const of = markedIn(b!, m), role = of?.position?.name ?? null;
    return { key: of?.key ?? m.key, person_id: m.person_id, text: askedText(m, names, role === null ? null : roleWithService(role, service)), undo: () => setAskedMarks(askedStore.undo(m, of?.key)) };
  });
  /** The leader's own click on a note in one service's part, marked on that service's plan (never beside the example). */
  const askedSlotFor = (b: SundayBrief | null, lines: readonly AskedLine[], church: string | null): AskedSlot => ({
    lines,
    onMark: (finding, person) => {
      const mark = b && !fictional && church ? askedMark(b, finding, person, new Date().toISOString(), church) : null;
      if (mark) setAskedMarks(askedStore.add(mark));
    },
  });
  const askedLines: AskedLine[] = askedLinesFor(fictional ? null : brief, shownNames ?? {}, askedChurch);
  const askedSlot: AskedSlot = askedSlotFor(brief, askedLines, askedChurch);
  // Someone looking at Ozzie sees a current picture: with the window on screen, a live check that has
  // gone out of date is read again (stale-refresh.ts). Paused checks stay paused.
  const lastRefresh = useRef(0);
  const refreshInput = { visible, fictional, ready: readiness === "ready", staleLive: Boolean(brief?.stale && capture?.kind === "live"),
    paused: automatic.schedule.paused, running: automatic.running, phone: onPhone() };
  const mayRefresh = shouldRefreshStale({ ...refreshInput, nowMs: Date.parse(now), lastAttemptMs: lastRefresh.current });
  useEffect(() => {
    if (!mayRefresh) return;
    lastRefresh.current = Date.now();
    void proactive.checkNow("automatic").then(showCheck).catch(() => undefined);
  }, [mayRefresh]);
  // The same for a church on another system: its live check gone out of date, read again (never a saved copy shown on request).
  const lastSystemRefresh = useRef(0);
  const maySystemRefresh = shouldRefreshStale({ visible, fictional, ready: systemWatchReady, staleLive: Boolean(onSystem && sys.built?.brief.stale && !sys.saved),
    paused: systemAutomatic.schedule.paused, running: systemAutomatic.running, phone: onPhone(), nowMs: Date.parse(now), lastAttemptMs: lastSystemRefresh.current });
  useEffect(() => {
    if (!maySystemRefresh) return;
    lastSystemRefresh.current = Date.now();
    void systemProactive.checkNow("automatic").catch(() => undefined);
  }, [maySystemRefresh]);
  const [decisions, setDecisions] = useSundayDecisions(onSystem ? (fictional ? systemExample && { organization: `example:${onSystem}`, plan_id: systemExample.brief.plan.id } : sys.decisionsKey) : capture, brief);
  // Each one's own rooms and group meetings, from its own check (services-merge.ts otherOperations): never the church's
  // follow-ups (shown with the first service), and a day's rooms with the first service watched on that day.
  const placedIn = dayZone();
  const alsoOps = useMemo(() => otherOperations(capture, alsoParts.map(p => p.capture), rules, fictional ? {} : { now, passed: passedAt(now) }), [capture, alsoParts, rules, now, placedIn, fictional]);
  // Another service on the first service's day shows that day's rooms when only its check read them in full
  // (services-merge.ts roomsHolders); null with one service, and whenever the first service's check shows them.
  const mainRoomsWith = useMemo(() => firstRoomsWith(capture, alsoParts.map(p => p.capture), rules, fictional ? undefined : now, fictional ? undefined : passedAt(now)), [capture, alsoParts, rules, now, placedIn, fictional]);
  // Rooms, follow-ups and group meetings from the capture's own reads, on the church's own time zone
  // (the example's fictional church is on Eastern time). A fictional example is evaluated as of its own check.
  const operations = useMemo(() => capture ? sundayOperations(capture, rules, { ...(fictional ? {} : { now }), ...(mainRoomsWith !== null ? { rooms: false } : {}) }) : null,
    [capture, rules, now, fictional, mainRoomsWith]);
  // Each other service's "Looks good — I'll send it" marks settle after its own live check, as the first service's do above
  // (asked.ts settle drops only that plan's marks that no longer hold).
  const liveAlso = alsoParts.filter(p => p.brief.mode === "live");
  const liveAlsoChecks = liveAlso.map(p => `${p.brief.plan.id}@${p.brief.completed_at}`).join(" ");
  useEffect(() => { for (const p of liveAlso) setAskedMarks(askedStore.settle(p.brief, p.capture.organization)); }, [liveAlsoChecks, askedStore]);
  // What an earlier version kept of "This isn't right" goes under its card's own key (core settleCorrections).
  useEffect(() => {
    for (const b of [...(liveBrief ? [liveBrief] : []), ...liveAlso.map(p => p.brief)]) setRules(r => { const kept = feedbackOf(r), next = settleCorrections(b, kept); return next === kept ? r : { ...r, feedback: next }; });
  }, [liveBrief?.plan.id, liveBrief?.completed_at, liveAlsoChecks]);
  // "Skip it" on a phone (owner decision 2026-12-09, issue 76; phone-skips.ts): a finding skipped there leaves Today's Needs
  // you and Worth a look for its Skipped line until anything about it changes. Kept on this phone by ids, a date and a print
  // of its facts, per church and plan; the example church's for the visit only, never written. A Mac keeps none and reads
  // none. Today is handed only keys and Undo (phone-today.tsx), the sheet only whether its finding is skipped.
  const phoneNow = onPhone();
  const skipZone = useRef<string | null>(null);
  skipZone.current = brief?.time_zone ?? null;
  const skipDay = () => localDate(new Date().toISOString(), skipZone.current ?? macZone());
  const [skipsKept] = useState(() => skipMemory(browserStore, skipDay));
  const [skipsVisit, setSkipsVisit] = useState(() => skipMemory(memoryOnly(), skipDay, true));
  // Leaving the example forgets what was skipped in it: the next visit starts with nothing skipped.
  useEffect(() => { if (!fictional) setSkipsVisit(skipMemory(memoryOnly(), skipDay, true)); }, [fictional]);
  const skipStore = fictional ? skipsVisit : skipsKept;
  const [skips, setSkips] = useState<readonly Skip[]>(() => phoneNow ? skipsKept.all() : []);
  useEffect(() => { if (phoneNow) setSkips(skipStore.all()); }, [skipStore]);
  // The church a skip is kept for: the one whose check is on screen (a saved copy of its check is the same church), its
  // example church apart; on another system, the church as its own decisions are kept (system-church.ts decisionsKey).
  const skipOrg = onSystem ? (fictional ? `example:${onSystem}` : sys.decisionsKey?.organization ?? null) : capture?.organization ?? null;
  const mainSkipChurch = brief && skipOrg ? skipChurch(brief.mode, skipOrg) : null;
  const partSkipChurch = (p: { brief: SundayBrief; capture: SundayCapture }) => skipChurch(p.brief.mode, p.capture.organization);
  // After each live check, a plan's skips that no longer hold are forgotten for good, so one never hides again when the
  // facts change back; each other service's after its own. One the check shows changed goes after a current check with no
  // read failed; one it doesn't show only after a check that read everything and is current (phone-skips.ts `settle`).
  useEffect(() => { if (phoneNow && liveBrief && mainSkipChurch) setSkips(skipStore.settle(mainSkipChurch, liveBrief)); },
    [liveBrief?.plan.id, liveBrief?.completed_at, mainSkipChurch, skipStore]);
  useEffect(() => { if (phoneNow) for (const p of liveAlso) setSkips(skipStore.settle(partSkipChurch(p), p.brief)); }, [liveAlsoChecks, skipStore]);
  /** The keys of Today's findings skipped now: the first service's, and each other service's by its part key. */
  const skippedNow = useMemo(() => {
    const keys = new Set<string>();
    if (!phoneNow) return keys;
    if (brief && mainSkipChurch) for (const k of skippedKeys(skips, mainSkipChurch, brief)) keys.add(k);
    for (const p of alsoParts) for (const k of skippedKeys(skips, partSkipChurch(p), p.brief)) keys.add(partKey(p.capture.plan_id, k));
    return keys;
  }, [phoneNow, skips, brief, mainSkipChurch, alsoParts]);
  // The roles and teams of the check on screen, by their ids, for Church rules, Church lists and the kids question: for a
  // church on another system, its own check's roles (their names local only, as Planning Center's are). With several
  // services watched, every service's teams too (each service type has teams of its own), so a kids team of any watched
  // service can be marked, and adding someone to it gets the kids-team advice (security review of write-back-050, M1).
  const positions = useMemo(() => {
    if (onSystem) return sys.capture ? systemPositions(sys.capture) : [];
    const all = [capture, ...alsoShownCaptures.map(p => p.capture)].filter((c): c is SundayCapture => Boolean(c))
      .flatMap(c => captureToCoverage(c, rules, now).positions);
    return [...new Map(all.map(p => [`${p.team_id}:${p.position_id}`, p])).values()];
  }, [capture, alsoShownCaptures, rules, now, onSystem, sys.capture]);
  const alsoKeys = alsoParts.map(p => decisionsStorageKey(p.brief.mode, p.capture.organization, p.capture.plan_id));
  const [alsoDecisions, setAlsoDecisions] = useDecisionsMap(alsoKeys);
  // (Kept under their cards' own keys, as useSundayDecisions keeps the first service's.)
  useEffect(() => {
    for (const p of liveAlso) { const key = decisionsStorageKey("live", p.capture.organization, p.capture.plan_id), kept = alsoDecisions[key] ?? [], next = settleDecisions(p.brief, kept); if (next !== kept) setAlsoDecisions(key, next); }
  }, [liveAlsoChecks]);
  const connected = (status?.state === "connected" || status?.state === "stored-unchecked") && Boolean(settings.organization) && status?.organization === settings.organization;
  const configured = /^\d+$/.test(settings.serviceTypeId) && /^\d+$/.test(settings.planId);
  /** The plan the first service just moved on to, until the read started for it answers: the pages say it is being checked. */
  const [readingNext, setReadingNext] = useState<string | null>(null);
  // The first service's next plan is being read, with nothing of it to show yet (issue 227).
  const checkingNext = !offPc && !fictional && !capture && configured && (readingNext === settings.planId || (leftBehind && (pcAutomatic.running || busy)));
  // What each service watched is now, as one named value (watched-state.ts) that everything below asks: what counts, what
  // waits for its next plan and what can't be vouched for. A service whose day has passed counts nowhere (issue 229): not in
  // the sidebar, Today, the Services headline, Ask, the jobs or the copies for other apps. Its own part of the Services page
  // stays. By its own check's day and zone, or what is kept of its plan (a relaunch, before any check), whether or not its
  // next plan is known yet: while Ozzie is still asking, its old gaps don't count either.
  /** The first service's own Planning Center name, as first run and the last check kept it, or learnt since (`keepName`). */
  const firstName = nameOf(settings.serviceTypeId);
  /** That of the service the check on screen is of, while another's number is typed in Settings; the first service's otherwise. */
  const mainName = capture && !fictional ? nameOf(capture.service_type_id) : firstName;
  const operationsReads = useOperationsReads(status);
  // A sign-in that only adds Calendar, People and Groups is in the browser (native says "waiting"): the church stays
  // connected meanwhile, so nothing offers to connect it, setup doesn't come back, and Today keeps its list.
  const addingAccess = operationsReads.asking && (status?.state === "waiting" || status?.state === "checking") && Boolean(org);
  // Any sign-in for a church already connected (Settings' "Connect again" included): the church in use stays in use until a
  // new sign-in replaces it, so the pages keep saying so, and its name, while it is in the browser or being checked (review
  // items 4 and 7). Words and what is shown only: checks still wait, and native decides everything as before. A first
  // connection has nothing to hold.
  const signingIn = status?.state === "waiting" || status?.state === "checking";
  const reconnecting = useHeldWhile(connected, signingIn) && signingIn && Boolean(org);
  const stillConnected = connected || addingAccess || reconnecting;
  // The launch's own check of the saved sign-in, or the leader's again, hasn't answered yet.
  const beingChecked = (!launchChecked || rechecking) && Boolean(org);
  // Signed out is having nothing to ask with, whatever ended it (`connected` is what the asks for a next plan wait for, below):
  // refused, expired, cancelled or never answered, as much as disconnected. While a sign-in is still being checked nothing
  // is known to have ended, so what was said stays until it answers.
  const signedOut = nothingChosen || !(stillConnected || beingChecked);
  signedOutNow.current = signedOut;
  const checkOf = (b: SundayBrief): "ahead" | "passed" => checkPassed(b, placedIn, now, dayKept(b.plan.id)) ? "passed" : "ahead";
  const keptOver = useMemo(() => {
    const kept = configured ? watchedDay.get(settings.planId) : null;
    return Boolean(kept && hasPassed(kept, placedIn, now));
  }, [configured, settings.planId, watchVersion, placedIn, now.slice(0, 16)]);
  /** The first service; null on another system, which watches one service of its own. */
  const first: WatchedState | null = offPc ? null : watchedState({ example: fictional, signedOut, check: brief ? checkOf(brief) : null, over: keptOver,
    nothingNewer: noNewer.has(nextKey(org, settings.serviceTypeId, settings.planId)), reading: checkingNext });
  /** Each other service watched (none beside the example). */
  const alsoStates: { service: AlsoWatched; state: WatchedState; held: boolean }[] = offPc || fictional ? [] : also.map(service => {
    const part = alsoParts.find(p => p.service.serviceTypeId === service.serviceTypeId);
    return { service, held: Boolean(part), state: watchedState({ example: false, signedOut, check: part ? checkOf(part.brief) : null, over: hasPassed(service, placedIn, now),
      nothingNewer: noNewer.has(nextKey(org, service.serviceTypeId, service.planId)), reading: false }) };
  });
  const states = first === null ? [] : [first, ...alsoStates.map(a => a.state)];
  /** The same as text, for what is worked out again only when one of them changes. */
  const statesNow = states.join(" ");
  const mainCounts = Boolean(brief) && (first === null || isCounted(first));
  const mainPassed = Boolean(brief) && first !== null && isOver(first);
  const alsoPlans = alsoStates.filter(a => isCounted(a.state)).map(a => a.service.planId).join(" ");
  const alsoCounted = useMemo(() => {
    const plans = new Set(alsoPlans.split(" "));
    return alsoParts.filter(p => plans.has(p.capture.plan_id));
  }, [alsoParts, alsoPlans]);
  const others: OtherPart[] = useMemo(() => alsoCounted.map(p => ({ plan_id: p.capture.plan_id, brief: p.brief,
    decisions: alsoDecisions[decisionsStorageKey(p.brief.mode, p.capture.organization, p.capture.plan_id)] ?? [], operations: alsoOps.find(x => x.plan_id === p.capture.plan_id)?.operations ?? null })),
  [alsoCounted, alsoDecisions, alsoOps]);
  // Every service watched, as one check for what counts across them (services-merge.ts): the first service's own brief and
  // decisions when it is the only one; the others' alone when it doesn't count, and nothing when none does.
  // The church's follow-ups are no service's: they still count, with the rooms and group meetings of a passed one left out.
  // Never from a saved copy of a passed one, which is on no page that says so ("Saved copy") beside a count.
  const countedOperations = useMemo(() => !mainPassed || !capture ? operations : capture.kind === "live" ? followUpsOnly(capture, rules, { now }) : null, [mainPassed, capture, rules, now, operations]);
  /** When those were read, as old as what is said beside the services that count; null when none were. */
  const followUpsAt = mainPassed && countedOperations && capture && brief ? followUpsReadAt(capture, brief, countedOperations) : null;
  const merged = useMemo(() => offPc ? null : mergeParts(mainCounts && brief ? { brief, decisions } : null, others, followUpsAt), [brief, decisions, offPc, others, mainCounts, followUpsAt]);
  /** How many services are read and counted: none of what is said across them is about any other. */
  const counted = (mainCounts ? 1 : 0) + others.length;
  // Ask's suggestions with several services speak of them all ("What still needs a decision for your services?"), as its
  // answers do; one service keeps its own day.
  const askBrief = useMemo(() => offPc ? brief : mainCounts && brief && others.length ? { ...brief, day: MANY_SERVICES } : merged?.brief ?? null,
    [brief, offPc, others.length, merged, mainCounts]);
  // The decisions across services, kept the same object while none changes (the copies for other apps compare it).
  const mergedDecisions = useMemo(() => mergeDecisions(mainCounts ? decisions : [], alsoShownCaptures.filter(p => alsoPlans.split(" ").includes(p.capture.plan_id)).map(p => ({ plan_id: p.capture.plan_id,
    decisions: alsoDecisions[decisionsStorageKey("live", p.capture.organization, p.capture.plan_id)] ?? [] }))), [mainCounts, decisions, alsoShownCaptures, alsoPlans, alsoDecisions]);
  // One count everywhere: what the Services page shows (Services findings after decisions, plus rooms, follow-ups and group
  // meetings), across every service watched, each service's own rooms and group meetings once, for the sidebar badge,
  // Today, Ask and the page's own headline.
  const mainOpen = brief ? sundayShownCount(applyDecisions(brief, decisions), operations) : null;
  const churchOnly = mainPassed ? followUpsCount(countedOperations) : null;
  // (No service counted: the follow-ups alone, and no number at all when there is none, never "nothing needs a decision".)
  const open = merged ? withOthers(sundayShownCount(applyDecisions(merged.brief, merged.decisions), countedOperations), others)
    : churchOnly ? (churchOnly.decisions || churchOnly.looks ? churchOnly : null) : mainOpen;
  const latest = recordings.filter(r => r.plan_id === settings.planId).sort((a, b) => b.completed_at.localeCompare(a.completed_at))[0];
  // The real day of the watched service, for every page (spec §5): from the check on screen when it is of the watched plan,
  // else from what was kept of that plan, else "your service". The example church meets on Sunday.
  const ofWatched = capture && brief && !fictional && capture.plan_id === settings.planId ? brief : null;
  useEffect(() => {
    // (A check of the day the plan had before it was given another says nothing of this one.)
    const read = ofWatched && !beforeDay(ofWatched, dayKept(ofWatched.plan.id)) && checkDay(ofWatched, dayKept(ofWatched.plan.id));
    if (read && capture) keepDay(capture.plan_id, read.sort_date, read.times, ofWatched.time_zone ?? zoneKnown(), nameOf(capture.service_type_id), capture.service_type_id);
  }, [ofWatched?.plan.id, ofWatched?.completed_at]);
  const day: DayWords = useMemo(() => {
    if (fictional && brief?.day) return brief.day;
    // Genesis: no service, so no day of one; never Planning Center's watched plan from before a switch.
    if (onGenesis) return UNKNOWN_WORDS;
    // A church on another system: the day its own check names, else the day its list gave the watched service.
    if (onSystem) {
      if (sys.built?.brief.day) return sys.built.brief.day;
      const kept = sys.connection?.service_day;
      // B1 Church can save a plan's day a day early far ahead of UTC: its day is named only once the zone is confirmed.
      const trusted = kept && !(onSystem === "b1" && !sys.connection?.zone) && !sys.built?.coverage.waiting_for_zone;
      return trusted ? dayWords({ sort_date: `${kept}T00:00:00`, times: [] }, null) : UNKNOWN_WORDS;
    }
    if (ofWatched?.day) return ofWatched.day;
    const kept = configured ? watchedDay.get(settings.planId) : null;
    return kept ? dayWords(kept, kept.zone) : UNKNOWN_WORDS;
  }, [fictional, brief?.day, ofWatched?.day, configured, settings.planId, watchVersion, onSystem, onGenesis, sys.built?.brief.day, sys.connection?.service_day]);
  // With nothing counted and the first service's day passed, the words are for the one still to come: it is what isn't checked.
  const toCome = !merged && first !== null && isOver(first) ? alsoStates.find(a => !isOver(a.state))?.service : undefined;
  const toComeDay = useMemo(() => toCome ? dayWords({ sort_date: toCome.sort_date, times: toCome.times }, toCome.zone) : null, [toCome]);
  /** The words for what is counted: every service's with several, the one's own with one, whichever service it is. */
  const countedDay: DayWords = offPc || (mainCounts && counted === 1) ? day : counted > 1 ? MANY_SERVICES : merged?.brief.day ?? toComeDay ?? day;
  // What the pages, Ask and the spoken briefing say of a service whose day has passed, whether or not Planning Center has
  // been asked for its next plan yet (issue 229): never that it hasn't been checked. Not once the church is signed out.
  const waitingFirst = first !== null && isWaiting(first) ? waitingText(mainName) : null;
  /** The same, for a page or an answer that speaks of them all: only when every service watched waits, never over one not read yet. */
  const waitingAll = allWaiting(states) ? waitingFirst : null;
  // Signed out with their checks still held, none is waited for and none is unread: connecting is what is needed (or, with
  // no answer from the launch's check of the sign-in, that Ozzie couldn't check).
  const ended = launchStuck && status === null ? STUCK_LINE : CONNECT_TO_CHECK;
  const watchedOnes: WatchedOne[] = first === null ? [] : [{ name: mainName, state: first, held: Boolean(brief) }, ...alsoStates.map(a => ({ name: a.service.name, state: a.state, held: a.held }))];
  const heldAs = watchedOnes.map(one => one.held).join(" ");
  /** What Today and the briefings say in the place of the first service's own when every one's day has passed. */
  const passedAll = first !== null && states.every(isOver) ? uncountedLine(watchedOnes[0]!, ended) : null;
  noticeDayRef.current = fictional ? undefined : noticeDayOf(day);
  // Moving on by itself (spec §5.3): once the watched plan's day has passed in the church's zone, Ozzie asks for that
  // service's next plan and watches it; with none planned yet, Today says so and it asks again each hour. A failed ask
  // keeps the plan it has and tries again a minute later.
  // "Moved on to …" stays on Today for a day, across a relaunch (only the sentence and when; no names). What happened
  // can't hold it yet: its ledger takes only asks, jobs and checks (native ledger_admit), so this is said here (review L12).
  // A church on another system whose service has passed with no next one of it listed yet (Today says so).
  const [systemWaiting, setSystemWaiting] = useState<string | null>(null);
  /** What Today says of the day Ozzie can't tell which B1 plan is this service's (system-setup.ts `unclearAt`, `unclearLine`); null while it simply waits. */
  const [systemUnclear, setSystemUnclear] = useState<string | null>(null);
  const forgetMovedLine = () => { setMovedLine(null); try { deviceStorage()?.removeItem(MOVED_ON); } catch { /* per-device convenience only */ } };
  const [movedLine, setMovedLine] = useState<MovedLine | null>(() => {
    try {
      const v = movedLineOf(deviceStorage()?.getItem(MOVED_ON));
      if (!v || Date.now() - v.at >= 86_400_000) return null;
      if (v.church) return v;
      // One version 0.18.1 kept says no church: this one's only where its service is one this church watches (another system's: that version let the line go with the church).
      const mine = v.service === "" ? systemChurchKey : v.service && !onGenesis && (v.service === loadSettings().serviceTypeId || alsoStore.get(loadSettings().organization).some(s => s.serviceTypeId === v.service)) ? loadSettings().organization : null;
      return mine ? { ...v, church: mine } : null;
    } catch { return null; }
  });
  /** Whether to ask for the plan after one that has passed now: each hour once none was there, else a minute after a failed ask. */
  const mayAskNext = (key: string): boolean => {
    if (Date.now() - (nextAsked.current.get(key) ?? 0) < (noNewer.has(key) ? WAIT_AGAIN_MS : 60_000)) return false;
    nextAsked.current.set(key, Date.now());
    return true;
  };
  /** A plan whose day hasn't passed (it was given a later one): what was known after it is let go. */
  const forgetNext = (key: string) => { nextAsked.current.delete(key); if (noNewer.has(key)) setNoNewer(k => new Set([...k].filter(x => x !== key))); };
  /** An ask that failed: what is planned after it isn't known any more, so nothing is vouched for by an older answer, and it asks again in a minute. */
  const unknownNext = (key: string) => { if (noNewerNow.current.has(key)) setNoNewer(k => new Set([...k].filter(x => x !== key))); };
  useEffect(() => {
    // Planning Center's own service only: never on B1 Church, Breeze or Genesis (review of the Genesis merge, L1).
    if (!connected || !configured || fictional || offPc) return;
    const kept = watchedDay.get(settings.planId);
    const zone = dayZone(), known = zoneKnown();
    const watched: WatchedPlan = { serviceTypeId: settings.serviceTypeId, planId: settings.planId, ...(ofWatched ? checkDay(ofWatched, kept) : { sort_date: kept?.sort_date ?? null, times: kept?.times ?? [] }), serviceName: firstName };
    const key = nextKey(org, watched.serviceTypeId, watched.planId);
    if (!hasPassed(watched, zone, now)) { forgetNext(key); return; }
    if (!mayAskNext(key)) return;
    void moveOn(watched, zone, now, onboarding.nextPlan).then(r => {
      // (Another church, service or plan chosen while it was asked: the answer is about none of them.)
      const s = current.current.settings;
      if (onSystemNow.current || nextKey(s.organization, s.serviceTypeId, s.planId) !== key) return;
      if (r.kind === "moved") {
        keepDay(r.plan.id, r.plan.sort_date, r.plan.times, known, watched.serviceName, watched.serviceTypeId);
        movedPlan.current = r.plan.id;
        setSettings(s => s.planId === watched.planId && s.serviceTypeId === watched.serviceTypeId ? { ...s, planId: r.plan.id } : s);
        const moved: MovedLine = { line: r.line, at: Date.now(), service: watched.serviceTypeId, church: org };
        try { deviceStorage()?.setItem(MOVED_ON, JSON.stringify(moved)); } catch { /* per-device convenience only */ }
        setMovedLine(moved); setReadingNext(r.plan.id);
        // Read the new plan as soon as Settings hold it (the checks read Settings as App renders).
        setTimeout(() => { void proactive.checkNow("automatic").then(showCheck).catch(() => undefined)
          .finally(() => setReadingNext(p => p === r.plan.id ? null : p)); }, 1000);
      } else if (r.kind === "rescheduled") {
        // The same plan on a later day: kept with that day, and read again, since the check held is of the day that passed.
        // Every check of it until then is of the day that passed (move-on.ts beforeDay), one that couldn't read its times included.
        keepDay(r.plan.id, r.plan.sort_date, r.plan.times, known, watched.serviceName, watched.serviceTypeId, ofWatched?.completed_at ?? new Date().toISOString()); unknownNext(key); setReadingNext(r.plan.id);
        setTimeout(() => { void proactive.checkNow("automatic").then(showCheck).catch(() => undefined)
          .finally(() => setReadingNext(p => p === r.plan.id ? null : p)); }, 1000);
      } else if (r.kind === "waiting") setNoNewer(k => new Set([...k, key]));
    }, () => unknownNext(key));
  }, [connected, configured, fictional, offPc, settings.planId, ofWatched?.plan.id, now.slice(0, 16)]);
  // Each other service watched moves on by itself too (spec §5.3): once its plan's day has passed in the church's zone, Ozzie
  // asks for that service's next plan and watches it, saying so on Today; with none planned yet, its part of the Services
  // page says so and it asks again each hour. A failed ask keeps the plan it has and tries again a minute later.
  useEffect(() => {
    if (!connected || fictional || offPc) return;
    const zone = dayZone(), known = zoneKnown();
    for (const s of also) {
      const watched: WatchedPlan = { serviceTypeId: s.serviceTypeId, planId: s.planId, sort_date: s.sort_date, times: s.times, serviceName: s.name };
      const key = nextKey(org, s.serviceTypeId, s.planId);
      if (!hasPassed(watched, zone, now)) { forgetNext(key); continue; }
      if (!mayAskNext(key)) continue;
      void moveOn(watched, zone, now, onboarding.nextPlan).then(r => {
        // (Stopped, or another church or plan chosen, while it was asked: nothing says it moved.)
        if (onSystemNow.current || current.current.settings.organization !== org || !alsoNow.current.also.some(x => x.serviceTypeId === s.serviceTypeId && x.planId === s.planId)) return;
        if (r.kind === "moved") {
          setAlso(list => movedOn(list, s.serviceTypeId, s.planId, { id: r.plan.id, sort_date: r.plan.sort_date, times: r.plan.times }, known));
          const moved: MovedLine = { line: r.line, at: Date.now(), service: s.serviceTypeId, church: org };
          try { deviceStorage()?.setItem(MOVED_ON, JSON.stringify(moved)); } catch { /* per-device convenience only */ }
          setMovedLine(moved);
          // Read the new plan with the others as soon as the list holds it.
          setTimeout(() => { void proactive.checkNow("automatic").then(showCheck).catch(() => undefined); }, 1000);
        } else if (r.kind === "rescheduled") {
          // The same plan on a later day, as above.
          setAlso(list => movedOn(list, s.serviceTypeId, s.planId, { id: r.plan.id, sort_date: r.plan.sort_date, times: r.plan.times }, known,
            alsoNow.current.captures[s.planId]?.completed_at ?? new Date().toISOString())); unknownNext(key);
          setTimeout(() => { void proactive.checkNow("automatic").then(showCheck).catch(() => undefined); }, 1000);
        } else if (r.kind === "waiting") setNoNewer(k => new Set([...k, key]));
      }, () => unknownNext(key));
    }
  }, [connected, fictional, offPc, also, now.slice(0, 16)]);
  // No service chosen while connected (S5d, or first run left before choosing): Ozzie looks every hour, and picks by itself
  // when exactly one service has an upcoming plan; with several, Today's card asks; with none, it waits (review H2).
  const [serviceLook, setServiceLook] = useState<"several" | "waiting" | null>(null);
  const serviceLookAt = useRef(0);
  // Getting started on a phone (owner decisions 2026-12-09, issue 76; phone-start.tsx): once connected, Today reads the
  // service whose next plan is soonest, without asking first, its answer filling in there. Never on a Mac, nor in the test
  // copy, which has no Planning Center sign-in. While it finds or reads, the look below waits; on a phone the look starts
  // it again, an hour after the last, so the soonest is read then too (review of bfa50888, M2). With nothing planned it
  // waits; only when native couldn't read every service does Today ask.
  const phoneStart = onPhone() && !buildVariant.testCopy;
  // Reuse the first list from either the phone's own soonest-service read or its manual service picker.
  // This wrapper does not make another call; it retains the answer to the existing picker for this church only.
  const cardOnboarding = useMemo(() => ({
    ...onboarding,
    async pickService() {
      const generation = cardGeneration.current;
      const forOrg = current.current.settings.organization;
      const readAt = new Date().toISOString();
      const pick = await onboarding.pickService();
      if (appAlive.current && generation === cardGeneration.current && forOrg === current.current.settings.organization
        && !answersNow.current.services) {
        attemptedCardPick.current = null;
        setCardPickFailures(0);
        setCardPick({ org: forOrg, readAt, pick });
      }
      return pick;
    },
  }), []);
  const phoneRead = usePhoneFirstRead({ settings, onSettings: next => setSettings(s => ({ ...s, serviceTypeId: next.serviceTypeId, planId: next.planId })), bridge: phoneStart ? cardOnboarding : onboarding,
    latestCapture: phoneStart && connected && !fictional ? capture : null,
    onWatching: (plan, zone, service, serviceTypeId) => { keepDay(plan.id, plan.sort_date, plan.times, zone, service, serviceTypeId); setServiceLook(null); },
    onUndecided: kind => { serviceLookAt.current = Date.now(); setServiceLook(kind); }, kept: phoneKept });
  /**
   * Today's first answer on a phone: found and read (or `known`, the plan just chosen); the look then waits its hour.
   * `by`: who started it, as What happened says it (phone-start.tsx `FirstReadBy`): a person unless said; Ozzie's own
   * check, as the Mac's look's is, when opened again during its first read ("ozzie") or for the look itself ("look"),
   * which says nothing when Planning Center can't be asked or read, as on a Mac (review round 2, M1 and L2).
   */
  const readFirst = (known?: KnownPlan, by: FirstReadBy = "person") => { serviceLookAt.current = Date.now(); phoneRead.start(firstRead, known, by); };
  // Today's first answer and "Not your church?" by the church's name last while Today is on screen.
  useEffect(() => { if (page !== "today") phoneRead.end(); }, [page]);
  // "Not your church?" (plan T): the "Disconnect {church}?" sheet first run shows on a Mac, from Today.
  const [notYours, setNotYours] = useState(false);
  const [notYoursWorking, setNotYoursWorking] = useState(false);
  useEffect(() => {
    if (!connected || configured || fictional || !launched || (setup !== "auto" && setup !== null) || phoneRead.holds) return;
    if (Date.now() - serviceLookAt.current < WAIT_AGAIN_MS) return;
    serviceLookAt.current = Date.now();
    // A phone reads the soonest service, never asking first (getting started 4): as its first answer does, on Today.
    if (phoneStart) { readFirst(undefined, "look"); return; }
    void onboarding.pickService().then(pick => {
      // (Another church, or another system, chosen while it was asked: the answer is about none of its services.)
      if (alsoOrg.current !== org || !onPcNow()) return;
      const d = decideService(pick);
      if (d.kind === "one") {
        keepDay(d.plan.id, d.plan.sort_date, d.plan.times, d.zone, d.service.name, d.service.id);
        setSettings(s => /^\d+$/u.test(s.planId) ? s : { ...s, serviceTypeId: d.service.id, planId: d.plan.id });
        setServiceLook(null);
        setTimeout(() => { void proactive.checkNow("automatic").then(showCheck).catch(() => undefined); }, 1000);
      } else setServiceLook(d.kind === "several" ? "several" : "waiting");
    }, () => undefined);
  }, [connected, configured, fictional, launched, setup, now.slice(0, 16), phoneRead.holds]);
  // First run's result: the check on screen when it is of the plan just read, in the counts Today and the service's page use.
  // With other services watched (signing in again), it says what they hold too, in the one count (open).
  // (One whose day has passed counts nowhere, so nothing is said of it here; nor any total once the first one has.)
  const firstOthers = !offPc && !fictional && !mainPassed ? alsoStates.filter(a => !isOver(a.state)).map(({ service: s }) => {
    const o = others.find(x => x.plan_id === s.planId);
    return { name: s.name, when: (o?.brief.day ?? dayWords({ sort_date: s.sort_date, times: s.times }, s.zone)).date,
      decisions: o ? sundayShownCount(applyDecisions(o.brief, o.decisions), o.operations ?? null).decisions : null, limit: o ? otherLimit(o, MANY_SERVICES) : null };
  // (Nothing found in one read only in part is never said as nothing needing a decision there.)
  }).filter(o => o.decisions !== 0 || !o.limit).map(({ name, when, decisions }) => ({ name, when, decisions })) : [];
  const firstResult: ResultView | null = ofWatched && capture && mainOpen && mainPassed && !fictional ? {
    brief: ofWatched, capture, counts: { decisions: 0, looks: 0 }, lines: [], waiting: waitingText(mainName),
  } : ofWatched && capture && mainOpen ? {
    brief: ofWatched, capture, counts: { decisions: mainOpen.decisions, looks: mainOpen.looks },
    lines: decisionLines(applyDecisions(ofWatched, decisions).items, { rooms: 0, followUps: 0 }, ofWatched.time_zone ?? macZone(), undefined, undefined, undefined, undefined,
      f => teamUnlisted(ofWatched, f)).named,
    ...(unreadLines(operations, undefined).length ? { unread: true } : {}),
    ...(firstOthers.length ? { others: firstOthers, total: open?.decisions ?? mainOpen.decisions } : {}),
  } : null;
  // The same for a church on another system: its check's counts and lines, with the facts beside them.
  const systemResult: SystemResultView | null = sys.built && sys.capture && mainOpen ? {
    brief: sys.built.brief, capture: sys.capture, counts: { decisions: mainOpen.decisions, looks: mainOpen.looks },
    lines: decisionLines(applyDecisions(sys.built.brief, decisions).items, { rooms: 0, followUps: 0 }, sys.built.brief.time_zone ?? macZone(), day, undefined, undefined, undefined,
      f => teamUnlisted(sys.built!.brief, f)).named,
    notices: sys.built.notices, waitingForZone: sys.built.coverage.waiting_for_zone,
  } : null;
  // Whether the church has Church rules for the first read to compare with (beyond the defaults every church starts with).
  const hasRules = rules.sundayLeads.length > 0 || Boolean(rules.kidsTeams?.length) || Boolean(rules.rooms?.length);
  // The teams of the check on screen (by id, named by their roles, as Church rules shows them), for the kids question.
  const teamsSeen = useMemo(() => [...new Map(positions.map(p => [p.team_id, positions.filter(x => x.team_id === p.team_id).map(x => x.name)])).entries()]
    .map(([id, roles]) => ({ id, name: [...new Set(roles)].join(" and ") || null })), [positions]);
  const markedKids = kidsTeams(rules).map(t => t.team_id);
  const momentsNow = moments.get();
  const suggestedKids = kidsTeamsToSuggest(teamsSeen, markedKids, momentsNow);
  const kidsToAsk = !phoneStart && !fictional && ofWatched ? kidsTeamToAsk(teamsSeen, markedKids, momentsNow) : null;
  // What else Ozzie can check with more of Planning Center (decision 24): after a check of the church's own service, while
  // the connection reads Services only (or holds the access with its reads off), until hidden. Native's switch is read
  // here for the church in use, and goes on here once a sign-in that asked for the access is granted (operations-reads.ts).
  // The church's last confirmed connection, for Settings while such a sign-in is under way, or after one ended (cancelled,
  // expired, refused) with that church back in use: "Connect again", its Connected line and its plans, with no need to press
  // "Check the connection" first (review item 7).
  const confirmed = useRef<ConnectionStatus | null>(null);
  if (status?.state === "connected") confirmed.current = status;
  // Gone once the saved sign-in itself is no longer confirmed (disconnected, or a check of it that failed or expired): a
  // sign-in started after that has no confirmed church to keep.
  else if (!status || status.state === "disconnected" || (["failed", "expired", "cancelled"].includes(status.state) && !status.last_attempt)) confirmed.current = null;
  const backInUse = status?.state === "stored-unchecked" && Boolean(status.last_attempt) && inUse?.organization === confirmed.current?.organization;
  // That church is back in use from its saved sign-in, not checked again yet, which native reads refuse: Ozzie checks it
  // once, as "Check the connection" does, so the list of services and every other read work again, and Settings keep
  // saying how the attempt ended through that check (kept-connection.ts, issue 72). Not after an attempt that ended on
  // the Keychain (left to "Check the connection"); a check that couldn't run is tried once more (review of issue 72, L1, L2).
  const keptCheck = !offPc && !fictional && org && keptUnchecked(status) === org ? status?.revision ?? 0 : null;
  const keptChecked = useRef<number | null>(null);
  const keptRetried = useRef<number | null>(null);
  const [keptRetry, setKeptRetry] = useState(0);
  // While that check runs, Settings keep showing the status it started from: it is Ozzie's own check, not a sign-in to
  // cancel or a church being found (review of issue 72, M1).
  const [keptFrom, setKeptFrom] = useState<ConnectionStatus | null>(null);
  useEffect(() => {
    if (keptCheck === null || keptChecked.current === keptCheck) return;
    keptChecked.current = keptCheck;
    setKeptFrom(status);
    void connection.refresh(settings.clientId, settings.organization, true).then(found => { setStatus(found); setKeptFrom(null); }, () => {
      setKeptFrom(null);
      if (keptRetried.current === keptCheck) return;
      keptRetried.current = keptCheck; keptChecked.current = null;
      setTimeout(() => setKeptRetry(n => n + 1), 1000);
    });
  }, [keptCheck, keptRetry]);
  const keptChecking = keptFrom !== null && status !== null && keptFrom.organization === status.organization
    && (status.state === "checking" || (status.state === "stored-unchecked" && !status.last_attempt));
  const keptConnection = confirmed.current && confirmed.current.organization === org && (reconnecting || backInUse || keptChecking) ? confirmed.current : null;
  const attemptHeld = useRef<HeldAttempt | null>(null);
  attemptHeld.current = holdAttempt(attemptHeld.current, status, page === "connection");
  const moreNeed = readMoreNeed({ status, readsOn: operationsReads.on, checked: Boolean(ofWatched), hidden: readMoreMemory.hidden() });
  const moreOffered = useRef(false);
  if (moreNeed) moreOffered.current = true;
  const moreDone = moreNeed === null && operationsGranted(status) && operationsReads.on === true;
  const moreProps = { need: moreNeed, status, settings, onStatus: setStatus, church: inUse?.name ?? status?.organization_name ?? null };
  // "Finish setting up" (spec §4.1), from facts only. A church on another system gets only starting with this Mac and AI
  // (below): its service, kids teams and Planning Center's extras are Planning Center's items.
  const pcFinishFacts = {
    start: { asked: startAsked, on: startOn },
    // Nothing planned in any service yet: Ozzie waits and looks every hour; it doesn't ask to choose (review H2).
    // `asks`: Ozzie couldn't read every service, so even a phone asks which (its item's words say so: finish-list.tsx).
    service: { deferred: connected && !configured && serviceLook !== "waiting" && !phoneRead.holds, watching: configured, asks: serviceLook === "several" },
    // On a phone the cards under the answer own this offer, even when the person puts that card off.
    kids: ofWatched && !(phoneStart && (cardAnswers.kids || suggestedKids.length)) ? kidsFacts(teamsSeen, markedKids, momentsNow) : { looking: false, answered: false },
    // "No AI for now" is an answer; only "Decide later" (or leaving the screen) keeps the item (review M1).
    ai: { left: aiStillOpen(setupMemo.get(), modelStatus, recordings.length > 0), chosen: modelStatus !== null && modelStatus.route !== "none" },
    // Only once Planning Center has said there is none: never for the moment Ozzie takes to move on, when it could put
    // another item out of a full list.
    plan: { waiting: first === "waiting" || (connected && !configured && serviceLook === "waiting"), found: false,
      service: mainName },
    // Kept while its sign-in is in the browser; once allowed, a check mark for the rest of this session, as the list keeps
    // done items.
    more: { offered: moreNeed !== null || (moreOffered.current && (addingAccess || moreDone)), done: moreDone },
  };
  // A church on another system: no service to choose here (first run chose it) and none of Planning Center's extras; it
  // waits for its system's next service as Planning Center's waits for the next plan.
  // On Genesis alone nothing uses AI, so "Choose how Ozzie uses AI" is never asked (owner, 2026-12-01).
  const finishFacts = offPc ? { ...pcFinishFacts, service: { deferred: false, watching: true }, kids: { looking: false, answered: false },
    ...(onGenesis ? { ai: { left: false, chosen: false } } : {}),
    plan: { waiting: Boolean(onSystem && systemWaiting), found: false, service: onSystem && sys.connection?.system !== "b1" ? sys.connection?.service_name ?? null : null,
      unclear: Boolean(onSystem && systemWaiting && systemUnclear) }, more: { offered: false, done: false } } : pcFinishFacts;

  // What Check my setup knows from the page (native's setup_check adds its own when it is built). The report never holds
  // the church, plan titles or people: their words are passed as `never`.
  const lastRun = automatic.schedule.last_run;
  const setupKnown = {
    // A church on another system moves on to its next service by itself too, and waits as Planning Center's does.
    connection: status, watched: (onSystem ? systemConfigured : configured) ? { service: onSystem ? sys.connection?.service_name ?? null : null, follows: true, date: day.date } : null,
    ...(onSystem ? { waiting: Boolean(systemWaiting) } : {}), ai: modelStatus,
    system: onSystem ? { name: words.name, church: sys.connection?.church_name ?? null, connected: systemConnected, id: onSystem }
      // Genesis: its own row, and no service to choose (review of e9cbd97d, M5).
      : onGenesis ? { name: words.name, church: sys.state.genesis?.church_name ?? null, connected: Boolean(sys.state.genesis), id: "genesis" as const } : null,
    aiCompany: modelStatus?.provider ?? null,
    lastCheck: lastRun ? { outcome: lastRun.outcome, at_ms: Date.parse(lastRun.finished_at) } : null,
    never: [...Object.values(capture?.names ?? {}), ...Object.values(sys.capture?.names ?? {}), ...(sys.connection?.church_name ? [sys.connection.church_name] : []),
      ...(sys.state.genesis?.church_name ? [sys.state.genesis.church_name] : []),
      ...(status?.organization_name ? [status.organization_name] : []), ...(brief?.plan.title ? [brief.plan.title] : []),
      ...teamsSeen.flatMap(t => t.name ? [t.name] : [])],
  };

  // The harness reads the check on screen. Checking Planning Center again from inside an answer is the
  // same check as "Check Planning Center now" (recorded, never two at once), and the app then shows it.
  const latestState = useRef({ rules, decisions, status, configured: false });
  latestState.current = { rules, decisions, status, configured: Boolean(org && configured) };
  /** Checks Planning Center now; never once the church has switched to another system (a check asked for once more after one). */
  const checkPc = () => onPcNow() ? proactive.checkNow() : Promise.reject("not-connected");
  const refreshForHarness = useCallback(async function refresh(): Promise<HarnessData> {
    const c = await askAgain(checkPc);
    if (!ofChurchNow(c)) throw "not-connected";
    const at = new Date().toISOString();
    setCapture(c); setFictional(false); setNow(at);
    // Every service watched, as the page shows them: the round that just finished read the others too.
    return mergedHarness(c, at, { ...latestState.current, decisions: decisionsOf(c) }, refresh);
  }, []);
  // Once the leader's own calendar is on Today, Ask no longer uses the fictional email import Today stopped showing.
  const fictionalImport = !calendarsConnected(calendarState);
  // Ask, and the copies for Siri and other AI apps, read every service watched (services-merge.ts): the same count as the
  // page, with the names of everyone the other services' checks named, so a name in a question is replaced before sending.
  // The same object until a check changes it (not every second), so a copy for other apps is written once per check.
  // While the first service doesn't count, for whatever reason, the first other one that does stands for the check, with
  // every name still known.
  const standsIn = mainCounts ? null : alsoCounted[0]?.capture.plan_id ?? null;
  // (The same list while it holds the same checks.)
  const held = useRef<readonly SundayCapture[]>([]);
  const heldList = checksInMemory();
  if (heldList.length !== held.current.length || heldList.some((c, i) => c !== held.current[i])) {
    // Whichever check a newer one, or the next plan, took the place of: its names stay in, as an answer on screen may say them (Codex review 19, #1).
    const goes = held.current.filter(c => !heldList.includes(c) && c.organization === settings.organization && !deletions.has(c) && !stale(c));
    goneNames.current = goneWith(goneNames.current, goes, x => maskedNames([x], rules));
    held.current = heldList;
  }
  const inMemory = held.current;
  const heldSystems = useRef<ReturnType<typeof systemsInMemory>>([]);
  const systemList = systemsInMemory();
  if (systemList.length !== heldSystems.current.length || systemList.some((c, i) => c !== heldSystems.current[i])) {
    // (Only where another check of that church is held in its place: one let go with its key, or deleted, takes its names along.)
    for (const c of heldSystems.current) if (!systemList.includes(c) && !deletions.has(c) && systemList.some(n => n.system === c.system && n.church.id === c.church.id)) {
      const key = goneKey(`${c.system}:${c.church.id}`, ""), had = goneNames.current.get(key), of = serviceOnce(c.labels["service"] ?? "", COMMON_WORDS), names = maskedNames([], rules, [], [c], [], of ? [new LocalNames([], [], {}, [], [of])] : []);
      goneNames.current = new Map([...goneNames.current, [key, had ? withNames(names, [had]) : names]]);
    }
    heldSystems.current = systemList;
  }
  const systemsHeld = heldSystems.current;
  const heldChecks = useMemo(() => inMemory.filter(c => c.organization === settings.organization), [inMemory, settings.organization]);
  const harnessCapture = useMemo(() => {
    const base = alsoShownCaptures.find(p => p.capture.plan_id === standsIn)?.capture ?? capture;
    // (The example stays the check it is, with its own names; the church's are in `masked`.)
    return base && !fictional ? mergedNames(base, heldChecks.filter(c => c !== base)) : base;
  }, [capture, alsoShownCaptures, standsIn, heldChecks, fictional]);
  const systemService = sys.connection?.service_name && !namedByTimeOnly(sys.connection.service_name) ? sys.connection.service_name.trim() : null;
  // A check's names count from the moment it is read, for a note being reworded as for a question, whatever is still to be done
  // with it before it is shown (Codex review 49): kept beside what is held here until that holds them too.
  const [justRead, setJustRead] = useState<LocalNames | null>(null);
  const heldNames = useMemo(() => namesHeld(inMemory, rules),
    [offPc, systemsHeld, sys.connection, inMemory, rules, settings.organization, settings.serviceTypeId, settings.planId, firstName, watchVersion, also, fictional, namesSaid]);
  const masked = useMemo(() => justRead && !holdsNames(heldNames, justRead) ? withNames(heldNames, [justRead]) : heldNames, [heldNames, justRead]);
  useEffect(() => { if (justRead && holdsNames(heldNames, justRead)) setJustRead(null); }, [heldNames, justRead]);
  // (Nor longer than the church they are of is in use.)
  useEffect(() => () => setJustRead(null), [settings.organization, offPc, sys.connection?.church_id]);
  const heldTypes = useMemo(() => serviceTypesOf(fictional && capture ? [capture] : heldChecks), [heldChecks, fictional, capture]);
  const harnessBrief = offPc ? brief : merged?.brief ?? null, harnessDecisions = offPc ? decisions : mergedDecisions;
  // Each other service's own check and times, for Today's Sunday card (FLO-3488 F2, F3, F9): the merged brief keeps the first's.
  // The first service's last error, for Today's Check now: not once a later check of it has finished (the Mac keeps it on
  // Services until the next manual check).
  const problemSince = useRef({ text: "", at: 0 });
  if (problemSince.current.text !== problem) problemSince.current = { text: problem, at: Date.now() };
  const mainProblem = problem && !(brief && Date.parse(brief.completed_at) > problemSince.current.at) ? problem : "";
  const alsoChecks = useMemo(() => alsoCounted.map(p => ({ plan_id: p.capture.plan_id, completed_at: p.capture.completed_at, times: p.brief.times, time_zone: p.brief.time_zone, plan: p.brief.plan, failed: !briefReadWhole(p.brief) })), [alsoCounted]);
  // Having Services open is seeing what a newer check changed there: Today's "Changed"/"New" marks go, and a check read
  // while it is open is never marked on Today later (FLO-3488 F3).
  // The first service as what follows names it while it counts, and the services watched that hold nothing Ozzie counts:
  // not read yet, or passed. A question about one of those gets its line (not read yet, or waiting for its next plan) and
  // nothing is sent; native still keeps its name in.
  const mainNamed = useMemo(() => brief && mainCounts ? { brief, name: mainName } : null, [brief, mainCounts, mainName]);
  const uncounted: Uncounted[] = useMemo(() => first === null || fictional ? [] : watchedOnes.filter(one => !isCounted(one.state)).map(one => notCounted(one, ended)),
  [fictional, also, mainName, statesNow, heldAs, ended]);
  // The same as the spoken briefing says it: a service's own line, by its name (the only one's, by its day, as always).
  const unreadLine = (name: string | null) => `${name ?? day.Day} hasn't been checked yet.`;
  const uncountedLines = [...new Set(uncounted.map(u => u !== null && typeof u === "object" ? u.waiting : unreadLine(u)))];
  const notCountedLines = !also.length && !passedAll ? undefined : uncountedLines;
  /** With none of them counted: what Ask and its panel say of them all, null when nothing was read of any. */
  const noneSaid = noneCounted(watchedOnes, unreadLine, ended);
  // Answers written on this Mac name each role's service when more than one is watched ("Greeter (Youth Night)").
  const serviceOfTeam = useMemo(() => offPc ? undefined : teamServices(brief ? { brief, name: mainName } : null,
    alsoParts.map(p => ({ brief: p.brief, name: p.service.name }))), [brief, offPc, alsoParts, mainName]);
  // The same for Church lists' matching, which keeps to its own modules (church-notes.tsx).
  const listsTeamServices = useMemo(() => serviceOfTeam ? new Map(Object.entries(serviceOfTeam)) : undefined, [serviceOfTeam]);
  // Ask: a question may name any service watched, never beside the example; its name becomes a label and is never sent,
  // and the answer is about that service only (core ask.ts PrepareOptions `services`, harness tools.ts `scope`).
  const alsoNamed = useMemo(() => alsoCounted.map(p => ({ plan_id: p.capture.plan_id, brief: p.brief, name: p.service.name })), [alsoCounted]);
  const askedServices = useMemo(() => offPc ? undefined : askServices(mainNamed, alsoNamed, uncounted, !fictional && masked.services.length > 1), [offPc, mainNamed, alsoNamed, uncounted, fictional, masked]);
  // Today's Thursday brief and spoken briefing say which service a part of the check that couldn't be checked is at, as Ask
  // does, by a name a person would recognise (services-merge.ts findingServices); undefined with one service. Never sent.
  const findingServiceNames = useMemo(() => offPc ? undefined : findingServices(mainNamed, alsoNamed, uncounted), [offPc, mainNamed, alsoNamed, uncounted]);
  // Today, Thursday's brief and the spoken briefing say each service's rooms and group meetings with its own service, by a
  // name a person would recognise (services-merge.ts alsoOperations); undefined with one service. Never sent.
  const alsoOpsWords = useMemo(() => offPc ? undefined : alsoOperations(mainNamed, alsoNamed, alsoOps, uncounted), [offPc, mainNamed, alsoNamed, alsoOps, uncounted]);
  // What Services shows, by line, as Today counts it: the next check is compared with it.
  // Nothing on Today can be vouched for about a service watched that isn't counted (not read since Ozzie opened, failed, or of
  // a plan it moved on from; Antigravity round 10), unless its day has passed and Ozzie knows nothing newer is planned for it
  // (issues 227 and 229). One rule for every service, the first one included.
  const alsoUnread = states.some(isUnread);
  /** The Services page's own line of them all (every service watched has its part there): what wasn't read is never vouched for, as on Today. */
  const acrossLine = servicesLine(open, counted, 1 + also.length, Boolean(churchOnly && (churchOnly.decisions || churchOnly.looks)),
    alsoUnread || Boolean(merged && (merged.brief.partial || checkLimit(merged.brief, MANY_SERVICES))) || unreadLines(countedOperations, alsoOpsWords).length > 0);
  // A saved copy is a past check: never one that shows an item left Today (Antigravity round 11).
  const seenWhole = !harnessBrief || (briefReadWhole(harnessBrief) && !alsoChecks.some(c => c.failed) && !alsoUnread);
  const seenNow = Boolean(harnessBrief) && seenWhole && harnessBrief!.mode !== "recording";
  const seenValues = useMemo(() => page === "sunday" && harnessBrief ? JSON.stringify({ plan_id: harnessBrief.plan.id,
    checked_at: newestCheck(harnessBrief.completed_at, alsoChecks.map(c => c.completed_at)), checks: serviceChecks(harnessBrief.completed_at, alsoChecks),
    values: sundayValues(applyDecisions(harnessBrief, harnessDecisions).items, countedOperations, alsoOpsWords), unknown: unreadLines(countedOperations, alsoOpsWords) }) : null, [page, harnessBrief, harnessDecisions, countedOperations, alsoOpsWords, alsoChecks]);
  // Native's own check refuses any request that still holds one of those names (name_guard.rs `service_named`): told
  // when the page starts (so a page loaded again never leaves native an older list) and whenever they change, held in
  // memory only; with one service it holds none. Kept as told only once native took it, and tried again up to three
  // times for each list when it didn't (review A, L6).
  const watchedNames = JSON.stringify(masked.services);
  const toldNative = useRef<string | null>(null);
  const nativeTries = useRef({ names: "", count: 0 });
  const [nativeRetry, setNativeRetry] = useState(0);
  useEffect(() => {
    if (watchedNames === toldNative.current) return;
    if (nativeTries.current.names !== watchedNames) nativeTries.current = { names: watchedNames, count: 0 };
    try {
      void invoke("remember_watched_services", { names: JSON.parse(watchedNames) as string[] })
        .then(() => { toldNative.current = watchedNames; }, () => {
          if (nativeTries.current.names === watchedNames && ++nativeTries.current.count <= 3) setTimeout(() => setNativeRetry(n => n + 1), 5_000);
        });
    } catch { /* not in the app */ }
  }, [watchedNames, nativeRetry]);
  // Ask's suggested questions say which service's role they mean when two services hold one of that name.
  const chipServices = useMemo(() => serviceOfTeam && merged ? { teams: serviceOfTeam, positions: rolePositions(merged.brief) } : undefined, [serviceOfTeam, merged]);
  // Each other service's own rooms and group meetings, by its name, for a question about it and for the copies.
  const harnessAlsoOps = useMemo(() => offPc ? undefined : harnessOperations(alsoCounted.map(p => ({ plan_id: p.capture.plan_id, name: p.service.name, operations: alsoOps.find(x => x.plan_id === p.capture.plan_id)?.operations ?? null,
    roomsWith: alsoOps.find(x => x.plan_id === p.capture.plan_id)?.roomsWith ?? null }))), [offPc, alsoCounted, alsoOps]);
  /** With more than one service watched, the own check of each counted: what is said of everyone scheduled is of them all, and of one named by its own alone. */
  const countedCaptures = useMemo(() => alsoCounted.length || askedServices ? [...(mainCounts && capture ? [{ service: mainName, capture }] : []), ...alsoCounted.map(p => ({ service: p.service.name, capture: p.capture }))] : undefined,
    [alsoCounted, mainCounts, capture, mainName, askedServices]);
  const pcHarnessData = useMemo(() => buildHarnessData({
    capture: harnessCapture, captures: countedCaptures, fictional, rules, decisions: harnessDecisions, status, configured: Boolean(org && configured), now, brief: offPc ? null : harnessBrief, operations: countedOperations, fictionalImport,
    serviceOfTeam, ...askedServices, alsoOperations: harnessAlsoOps, masked, followUpsOnly: mainPassed, unread: alsoUnread, serviceTypes: heldTypes,
  }, refreshForHarness), [harnessCapture, countedCaptures, fictional, rules, harnessDecisions, status, org, configured, now, harnessBrief, countedOperations, fictionalImport, refreshForHarness, offPc, serviceOfTeam, askedServices,
    harnessAlsoOps, masked, mainPassed, alsoUnread, heldTypes]);
  // A church on B1 Church or Breeze: Ask reads its own check (or its fictional example) through the same tools, with the
  // system named as the source; its names stay on this Mac as Planning Center's do (harness-bridge systemHarnessCapture).
  // It offers no Planning Center check again, and nothing of Calendar, People or Groups.
  const systemShownCapture = onSystem ? (fictional ? systemExample?.capture ?? null : sys.capture) : null;
  // The same object while the check on screen is the same (the copies for other AI apps and for Siri are kept by it).
  const systemHarness = useMemo(() => {
    if (!systemShownCapture) return null;
    const check = systemHarnessCapture(systemShownCapture, !fictional && sys.saved);
    return isExample(systemShownCapture) ? asExample(check) : check;
  }, [systemShownCapture, fictional, sys.saved]);
  // Its own service is named in a question once another service's name is kept in too (Planning Center's checks still held).
  const systemServiceAsked = useMemo(() => onSystem && brief && !fictional ? askServices({ brief, name: systemService }, [], [], masked.services.length > 1) : undefined, [onSystem, brief, fictional, systemService, masked]);
  const harnessData = useMemo(() => onSystem ? buildHarnessData({
    capture: systemHarness, fictional, rules, decisions, status: null, configured: false, now,
    brief, operations: null, fictionalImport: false, source: words.name, masked, ...systemServiceAsked,
    // Its own kids teams or roles, for a kids question answered on this Mac (never the example's: it marks none).
    kids: systemShownCapture && !fictional ? kidsMarked(systemShownCapture, rules) : [],
  }) : pcHarnessData, [onSystem, systemHarness, systemShownCapture, fictional, rules, decisions, now, brief, words.name, masked, systemServiceAsked, pcHarnessData]);
  const dataNow = useRef(harnessData);
  dataNow.current = harnessData;
  const workspace = org || "this-mac";
  // A new harness for each system the church uses: its tools are bound to that system's checks (their service type).
  const harness = useMemo(() => procedures
    ? createAppHarness({ workspace_id: workspace, data: dataNow.current, skills: procedures, session: harnessSession, loop, recorder }) : null,
  [procedures, workspace, loop, harnessSession, recorder, onSystem]);
  useEffect(() => { harness?.update(harnessData); }, [harness, harnessData]);
  // A check's names are kept in from the moment it is read, whatever is still to be done with it before it is shown.
  // (Not another church's, read before a switch: no page of this one ever holds those.)
  useEffect(() => onCheckRead(read => {
    const { rules: own } = current.current, main = churchSystem.get();
    const here = "capture" in read ? ofChurchNow(read.capture) : [main.connection, main.genesis].some(c => c?.system === read.system.system && c.church_id === read.system.church.id);
    if (!here) return;
    const names = "capture" in read ? maskedNames([read.capture], own) : maskedNames([], own, [], [read.system]);
    harness?.learn(names);
    setJustRead(before => before ? withNames(names, [before]) : names);
  }), [harness]);
  // "Use Ozzie's last check in other AI apps" (Settings): off unless the leader turns it on; only this church's check.
  // A church on B1 Church or Breeze shares its own check the same way (0.10.0), named as that system, once it is
  // connected and, on B1 Church, its time zone is confirmed (share-check.ts SystemShare); Planning Center's as before.
  const shareSystem = useMemo(() => onSystem ? {
    id: onSystem, role_numbers: roleNumbersOf(systemShownCapture?.positions ?? []),
    ready: Boolean(sys.connection) && !(onSystem === "b1" && !sys.connection?.zone) && !sys.built?.coverage.waiting_for_zone,
  } : null, [onSystem, systemShownCapture, sys.connection, sys.built?.coverage.waiting_for_zone]);
  /** The service whose day a copy says: the first one, or the first of the others once that one doesn't count (mergeParts). */
  const copyBrief = fictional ? null : mainCounts ? brief : others[0]?.brief ?? null;
  const copyZone = copyBrief?.time_zone ?? zoneKnown();
  /** Every day the counts are of: each counted service's, and each of a plan of several days (Codex reviews 5, M7 and 6, M4). */
  const copyDates = offPc || fictional ? [] : [...new Set([...(mainCounts && brief ? [brief] : []), ...others.map(o => o.brief)].flatMap(b => {
    const days = planDays(b, dayZone(), dayKept(b.plan.id));
    return days.length ? days : [DAY_NOT_KNOWN];
  }))].sort();
  const copyDays = useMemo(() => copyDates.length > 1 ? copyDates : null, [copyDates.join(" ")]);
  /** The one day they are all on, when the check's own plan doesn't say it. */
  const copyDay = !copyDays && copyDates[0] && copyDates[0] !== DAY_NOT_KNOWN && copyDates[0] !== copyBrief?.plan.date ? copyDates[0] : null;
  /** The day Siri's copy is of, to its end at the church (this Mac may be on another date): of several, the first still to come, before the others. */
  const copyNext = copyDays ? nextDay(copyDays.filter(d => d !== DAY_NOT_KNOWN), copyZone ?? dayZone(), now) : null;
  const copyDate = copyDay ?? copyBrief?.plan.date ?? null;
  const copyThrough = useMemo(() => copyDays && copyNext ? [throughDay(copyNext, copyZone), ...copyDays.filter(d => d !== copyNext)] : copyDays, [copyDays, copyNext, copyZone]);
  const shareContext: ShareContext = { ...(shareSystem ? { organization: systemChurchKey ?? "", status: null, system: shareSystem }
    // Genesis shares no volunteer schedules: no check is shared, and Siri and Shortcuts say why.
    : onGenesis ? { organization: "", status: null, genesis: true }
    // The checks a copy says something of: each service that counts, and the first one's while the church's follow-ups are read from it.
    : { organization: org, status, checks: [...(capture && (mainCounts || countedOperations) ? [capture] : []), ...alsoCounted.map(p => p.capture)],
      day: copyDays ?? copyDay }), ...(copyThrough ? { through: copyThrough } : copyDate ? { through: throughDay(copyDate, copyZone) } : {}), deleted: deletions.has };
  const sharing = useSharing(onSystem ? harnessData : pcHarnessData, harnessSession, ledgerVersion, shareContext);
  // "Let Siri and Shortcuts ask Ozzie" (Settings): off unless the leader turns it on; the same rule for which check.
  const shortcuts = useShortcuts(onSystem ? harnessData : pcHarnessData, harnessSession, shareContext);
  // Deleted checks, or a church left: what other AI apps and Siri hold goes. `deleted`: the church whose saved checks are
  // deleted with it, so nothing of any check of it held here goes out again, whichever service's stands for them later.
  // (One held behind the example, hidden behind another or still being read too: deleted-checks.ts.) A switch that keeps
  // the saved checks deletes none (Codex review 18, C5).
  const forgetShared = (deleted: string | null) => { if (deleted) deletions.mark([...checksInMemory(), ...systemsInMemory()], [deleted]); sharing.forget(); shortcuts.forget(); };
  // Ask's own list of questions and answers is of the church and of what is on screen: it starts empty when the example
  // opens or is left, and once saved checks are deleted (Codex review 18, C4).
  const [askEmptied, setAskEmptied] = useState(0);
  // Nothing to ask about because no service watched counts: Ask says each one's own line, never that nothing was checked
  // when something was (watched-state.ts `noneCounted`).
  const askWaiting = useRef<string | null>(null);
  askWaiting.current = noneSaid;
  // What a question in progress may still use (ask-panel.tsx `uses`): a check of a service no longer watched, or left for
  // another one, or of a church disconnected, never reaches the AI or the page through one asked before (Codex reviews 45 and 46).
  const planChosen = useChosen(settings.planId, movedPlan), systemChosen = useChosen(onSystem ? sys.connection?.service_id ?? "" : "", movedSystem), chosenZone = onSystem ? sys.connection?.zone : null;
  const askUses = useMemo(() => [...(status?.state === "disconnected" ? [] : ["planning-center"]), ...[settings.serviceTypeId, ...also.map(s => s.serviceTypeId)].filter(Boolean),
    ...(planChosen ? [`plan:${planChosen}`] : []), ...(systemChosen ? [`system:${systemChosen}`] : []), ...(chosenZone ? [`zone:${chosenZone}`] : [])],
    [status?.state, settings.serviceTypeId, also, planChosen, systemChosen, chosenZone]);
  const askSkipped = useRef(skippedNow);
  askSkipped.current = skippedNow;
  const ask: AskFn | null = useMemo(() => harness && procedures
    ? (typed, signal) => askOzzie(harness, typed, { signal, recorder, skills: procedures, sender: yourName.get(), pausedWhen: pausedWhen(modelStatusRef.current?.account), ended: planEnded(modelStatusRef.current?.account),
      account: () => onboarding.accountNow().finally(readModel), waiting: askWaiting.current, skipped: askSkipped.current,
      local: modelStatusRef.current?.route === "local" })
      .finally(() => { void recorder.idle().then(() => setLedgerVersion(v => v + 1)); })
    : null, [harness, procedures, recorder]);
  // What happened reads the ledger when it opens, after each task, and every few seconds while it's open.
  useEffect(() => {
    if (page !== "activity") return;
    let alive = true;
    const load = () => {
      void recorder.list(50).then(rows => { if (alive) setTasks(rows); });
      void onboarding.ollamaHistory().then(h => { if (alive) setOllamaDone(h?.done ?? null); });
    };
    load();
    const timer = setInterval(load, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, [page, ledgerVersion, recorder]);
  // "Ask Ozzie to look at who could help" on a Sunday card (audit item 9): the who-could-help procedure through the harness for
  // that one role, recorded in the task ledger like any task. Only while AI help is set up; the fixed list stays either way.
  const whoCouldHelp: WhoCouldHelp | undefined = useMemo(() => procedures && modelReady
    ? (finding, signal) => lookAtWhoCouldHelp(d => createAppHarness({ workspace_id: workspace, data: d, skills: procedures, session: harnessSession, loop, recorder }),
      dataNow.current, finding, { signal, recorder, skills: procedures, sender: yourName.get() })
      .finally(() => { void recorder.idle().then(() => setLedgerVersion(v => v + 1)); })
    : undefined, [procedures, modelReady, workspace, loop, recorder, harnessSession]);
  // The same look on a second or later service's card (owner decision 2026-11-19): over that service's own check, brief and
  // decisions alone (harness-bridge otherServiceData), so it is about that service's role, never another service's of the
  // same name, and no service's name is in anything sent. The first service's look above is unchanged.
  const whoCouldHelpIn = (part: { capture: SundayCapture; brief: SundayBrief }, decided: readonly SundayDecision[]): WhoCouldHelp | undefined => procedures && modelReady
    ? (finding, signal) => lookAtWhoCouldHelp(d => createAppHarness({ workspace_id: workspace, data: d, skills: procedures, session: harnessSession, loop, recorder }),
      otherServiceData({ capture: part.capture, brief: part.brief, decisions: decided }, { rules, status, configured: Boolean(org && configured), now, masked }), finding,
      { signal, recorder, skills: procedures, sender: yourName.get() })
      .finally(() => { void recorder.idle().then(() => setLedgerVersion(v => v + 1)); })
    : undefined;

  // Says whether the check came (a change's role waits for it).
  const act = async (work: () => Promise<SundayCapture>, isFictional = false): Promise<boolean> => {
    setBusy(true); setProblem(""); setRefused(false);
    // A real check ends any visit to the example, even one opened and never shown (review of 3faec11b).
    // A check of a service whose Stop watching finished while it was read: asked once more (it reads what is watched now).
    try { const read = await work().catch(e => e === "stopped" ? work() : Promise.reject(e));
      // (Of a church, or a system, left while it was read: it lands nowhere.)
      if (!isFictional && !ofChurchNow(read)) return false;
      if (!isFictional) leaveExampleVisit(); setCapture(read); setFictional(isFictional); setNow(new Date().toISOString()); return true; }
    catch (error) {
      // A check of a service whose Stop watching finished while it was read: nothing to say, nothing of it shown.
      if (error === "stopped" || (!isFictional && !onPcNow())) return false;
      setProblem(sundayProblem(error)); setRefused(refusedRead(error)); return false;
    }
    finally { setBusy(false); }
  };
  // Same check as always (re-verify a saved connection, then read), through the one path that
  // never runs two checks at once and remembers what changed.
  const check = () => act(checkPc);
  // ---- Changes in Planning Center the leader confirms one at a time (change-card.tsx; owner decisions 2026-11-17 and
  // 2026-11-21) ----
  // Planning Center only: a church on B1 Church, Breeze or Genesis gets no switch, no button and no change line, and
  // native code refuses there too (changes.rs). Off unless turned on for the church in use.
  // Each Disconnect tried from Settings or first run, however it ended: the switch is read again after it.
  const [disconnectTries, setDisconnectTries] = useState(0);
  const kidsTeamIds = useMemo(() => kidsTeams(rules).map(t => t.team_id), [rules]);
  // The live check on screen of each service watched, by its plan: a role waiting after a change shows its people again
  // once its own plan's new check is in (another service's check doesn't end the wait).
  const checkedPlans = useMemo<Readonly<Record<string, string>>>(() => offPc || fictional ? {} : Object.fromEntries([
    ...(capture && capture.kind === "live" && capture.organization === org ? [[capture.plan_id, capture.completed_at] as const] : []),
    ...alsoShownCaptures.filter(p => p.capture.kind === "live").map(p => [p.capture.plan_id, p.capture.completed_at] as const),
  ]), [offPc, fictional, capture, org, alsoShownCaptures]);
  // After anything is sent, native code drops the check of that plan, so a fresh round is taken: it says whether that plan's
  // own new check came (the first service's, or another's, which reaches App during the round: onAlsoCapture).
  const afterWrite = async (plan: string): Promise<boolean> => {
    if (!alsoNow.current.also.some(x => x.planId === plan)) return check();
    const before = alsoNow.current.captures[plan]?.completed_at;
    const ok = await check();
    const after = alsoNow.current.captures[plan]?.completed_at;
    return ok && Boolean(after) && after !== before;
  };
  // A brand-new Mac (no church saved) shows the first screen at once: no page is drawn while that is being decided. So
  // does a Mac still choosing after "Use a different system" (polish 2026-11-21).
  const deciding = setup === "auto" && (!org || sys.state.choosing === true) && !fictional;
  const showSetup = setup !== "auto" && setup !== null;
  const showingPage = !showSetup && !aiChoosing && !checking && !deciding;
  useEffect(() => {
    // Only while Services is on screen: a setup screen or a check over it hides what it shows.
    // And only while the window is on screen, as every other "seen in Ozzie" is (useWindowVisible). A check with a read
    // that failed is no change: the marks go, what was shown stays.
    if (page === "sunday" && showingPage && visible) todayMemory(fictional ? exampleStore() : browserStore).servicesSeen(seenWhole && seenValues ? JSON.parse(seenValues) as SundayToShow : null);
  }, [page, seenValues, fictional, showingPage, visible, seenWhole]);
  // The Sunday card leaves Today when a check finds nothing to decide; Today, not on screen then, can't see it go. Noted here,
  // so a card back days later says how long it has been back, not since it was first there (FLO-3488 F19). Only a check read
  // whole says so: an out-of-date or failed one shows no decisions because it says nothing (Fable round 8).
  // Back on it meanwhile (an Undo on Services), it never left if within the hour (Antigravity round 9). The same for the
  // check's roster and answers items (Fable round 9).
  // Rooms or follow-ups unread now go too, unless they were unread when it was last on Today (noteAway).
  const sundayItemsOff = page !== "today" && harnessBrief && open && seenNow
    ? JSON.stringify({ ...sundayItemIds(harnessBrief, applyDecisions(harnessBrief, harnessDecisions), open.decisions), unread: unreadLines(countedOperations, alsoOpsWords) }) : null;
  useEffect(() => {
    if (!sundayItemsOff) return;
    const { all, on, unread } = JSON.parse(sundayItemsOff) as { all: string[]; on: string[]; unread: string[] };
    const memory = todayMemory(fictional ? exampleStore() : browserStore), at = new Date().toISOString();
    memory.noteAway(all.filter(id => !on.includes(id)), at, unread);
    memory.noteBack(on, at, unread);
  }, [sundayItemsOff, fictional]);
  // The church's own changes never stand among the example's made-up people; they are kept, and back when it is left.
  const showChanges = !offPc && !fictional;
  const changes = useChanges({ organization: offPc ? "" : org, connected: connected && !offPc, disconnected: status?.state === "disconnected", kidsTeamIds,
    selected: showingPage && page === "sunday" && showChanges ? [settings, ...also].map(s => `${s.serviceTypeId}:${s.planId}`).join(",") : "",
    afterWrite, checked: checkedPlans, showingHistory: page === "activity", disconnectTries, phone: onPhone(), onScreen: visible });
  const changesOn = showChanges && changes.on;
  // (Behind the example too: What happened shows them again once it is left.)
  const rolesWritten = JSON.stringify([...new Set((changes.history ?? []).map(r => r.role))]);
  const keepWritten = (roles: readonly string[]) => setWrittenRoles(had => roles.every(r => had.includes(r)) ? had : [...new Set([...had, ...roles])]);
  useEffect(() => keepWritten(JSON.parse(rolesWritten) as string[]), [rolesWritten]);
  // Those changes' roles are kept in from the start, not only once What happened is opened (Codex review 19, #1).
  // (Every role in the record, whichever church it was made for, never a page of it; Codex review 20, #5.)
  useEffect(() => { void (async () => keepWritten(await nativeChanges.roles()))().catch(() => undefined); }, [org, offPc, connected]);
  // Every "reads only / changes only when you confirm" line follows one rule: the on form only while Planning Center is
  // connected and the switch is on; otherwise the off form, whose words hold with the switch on but not connected.
  const changesShownOn = connected && changesOn;
  // Without People access native code refuses every change (it can't see whether someone is listed as a child): none is offered.
  const peopleOk = operationsGranted(status);
  // First run opens by itself only at launch, at the first unmet fact (spec §0.3): not connected, nothing watched, or no
  // result seen yet (no saved check of this church). Once launch, the status and the saved checks are known, it is
  // decided once; then it stays as the person leaves it, and opens again only from a button.
  const recordingsKnown = !org || recordingsFor === org;
  // The launch's check of this Mac's saved sign-in is under way for a church set up here: nothing says "not connected"
  // or offers Connect until it answers; the last saved check is shown meanwhile (0.3.0 live click-through).
  // Not while still choosing after "Use a different system" (review of the polish, L2): no system is in use yet.
  const checkingSaved = !offPc && !sys.state.choosing && beingChecked && !fictional;
  // The launch check had no answer and nothing is known since: said, with "Check the connection" (review L6).
  const checkStuck = !offPc && launchStuck && !checkingSaved && Boolean(org) && !fictional && status === null;
  const checkConnection = () => {
    setRechecking(true);
    const gaveUp = new Promise<null>(done => setTimeout(() => done(null), LAUNCH_WAIT_MS));
    void Promise.race([connection.refresh(settings.clientId, settings.organization, true).catch(() => null), gaveUp])
      .then(found => { if (found) setStatus(found); }).finally(() => setRechecking(false));
  };
  const savedShown = useRef(false);
  // The watched plan's own saved check, else the newest of the first service's: the list holds every service's and doesn't
  // say whose each is, so one of another service is read and never shown as this one's.
  const savedToShow = latest ? [latest] : recordings.filter(r => !also.some(s => s.planId === r.plan_id)).sort((a, b) => b.completed_at.localeCompare(a.completed_at)).slice(0, SAVED_TRIED);
  useEffect(() => {
    if (!checkingSaved || heldCapture || savedShown.current || !recordingsKnown) return;
    if (!savedToShow.length) return;
    savedShown.current = true;
    void (async () => {
      for (const saved of savedToShow) {
        const c = await sundaySource.loadRecording(org, saved.path_id).catch(() => null);
        if (!c || (/^\d+$/.test(settings.serviceTypeId) && c.service_type_id !== settings.serviceTypeId)) continue;
        if (!current.current.fictional) setCapture(held => held ?? c);
        return;
      }
    })();
  }, [checkingSaved, recordingsKnown, recordings, heldCapture]);
  // A Sunday's decisions are kept for the last 12 Sundays (owner decision 2026-12-05, issue 84; decisions-kept.ts): older
  // plans' are deleted once this church's saved checks are known at start, and whenever a decision is saved. Never those
  // of a plan still watched, or of a check on screen or shown at start (a saved check of an older Sunday), whatever its date.
  const decisionsKept = (): Set<string> => {
    const o = settings.organization;
    const plans = [settings.planId, ...alsoKept.map(s => s.planId), ...Object.keys(alsoCaptures), ...savedToShow.map(r => r.plan_id), recordings[0]?.plan_id,
      heldCapture?.organization === o ? heldCapture.plan_id : undefined];
    return new Set(plans.flatMap(p => p ? [decisionsStorageKey("live", o, p)] : []));
  };
  // By the church's own date when its zone is known (the check on screen); until then, never early (decisions-kept.ts).
  const pruneDecisions = () => { pruneOldDecisions(new Date().toISOString(), decisionsKept(), churchZone); };
  const decisionsPruned = useRef(false);
  useEffect(() => {
    if (decisionsPruned.current || !recordingsKnown) return;
    decisionsPruned.current = true;
    pruneDecisions();
  }, [recordingsKnown]);
  // A result counts as seen once a check of the watched plan is on screen, even before its saved copy is listed.
  const facts = { status, watching: Boolean(org && configured), resultSeen: recordings.length > 0 || Boolean(ofWatched), memory: setupMemo.get() };
  // A church on another system opens at its own first unmet fact: connect, then the service and a first result.
  const systemAt = onSystem ? systemFirstRunAt(sys.state, Boolean(sys.connection?.result_seen) || Boolean(sys.built)) : null;
  const systemSetup: FirstRunScreen | null = systemAt === "connect" ? "first" : systemAt === "service" ? "service" : null;
  // Genesis: first run until its key, the church's zone and a first result are all in.
  const genesisSetup: FirstRunScreen | null = sys.state.genesis?.zone && sys.state.genesis.result_seen ? null : "first";
  // A Mac that pressed "Use a different system" and quit before choosing opens at the choice again (polish 2026-11-21).
  const setupFor = (): FirstRunScreen | null => onSystem ? systemSetup : onGenesis ? genesisSetup
    : sys.state.main === null && sys.state.choosing && !isConnected(status) ? "first" : firstRunScreen(facts);
  useEffect(() => {
    if (setup === "auto" && launched && launchChecked && statusRead && recordingsKnown) {
      const at = setupFor();
      // A phone connected before its first answer (closed while it read): Today reads it, its answer filling in there.
      if (phoneStart && at === "service") { setSetup(null); setSetupAtLaunch(false); readFirst(undefined, "ozzie"); return; }
      setSetup(at); setSetupAtLaunch(at !== null);
    }
  }, [setup, launched, launchChecked, statusRead, recordingsKnown]);
  // A Mac already set up with Planning Center keeps it as its system: "What does your church use?" is only for a new Mac.
  // Once, at launch: a choice made later ("Use a different system") is never undone by it (review L4).
  const migrated = useRef(false);
  useEffect(() => {
    if (migrated.current) return;
    if (sys.state.main !== null) { migrated.current = true; return; }
    // Chose "Use a different system" and quit before choosing: still choosing, unless Planning Center is connected now.
    if (sys.state.choosing && !isConnected(status)) return;
    if (Boolean(org) || isConnected(status)) { migrated.current = true; sys.setState({ ...sys.state, main: "planning-center" }); }
  }, [sys.state.main, sys.state.choosing, org, status?.state]);
  // Every read of a church on another system (on its own, Check now, first run, a zone or service just chosen) reads the
  // service the connection kept on this Mac names when it starts. Once that service's day has passed, Ozzie moves on to
  // the system's next one of the same service first, as it does for Planning Center (spec §5.3), and says so on Today;
  // with none listed yet it reads the one it has and says it is waiting.
  systemRead.current = async (): Promise<SystemCapture> => {
    const held = churchSystem.get();
    const c = isOtherSystem(held.main) ? held.connection : null;
    if (!c?.service_id) throw new SystemReadFailure(c?.system ?? "b1", "bad-id", c?.church_id ?? null);
    const today = macToday();
    if (c.service_day && c.service_day < today) {
      const r = await churchSystems.choices(c.system, c.church_id, undefined, c.service_id);
      // The next one of the same service (B1 Church: by the plan type B1 gives the watched plan; otherwise by the name
      // the system gives it, as Planning Center keeps the service type), never another kind of plan or event (final
      // review M2). With none listed yet, Ozzie waits and says so.
      // B1 Church lists a plan a day early far ahead of UTC: the list is compared as listedToday says (system-setup.ts).
      const watched = { name: c.service_name, day: c.service_day, kind: r.watched_kind ?? null, ministry: r.watched_ministry ?? null,
        besideTyped: c.untyped_series === true }, today = listedToday(c.system);
      const same = sameService(r.choices, watched, c.system, today);
      // Two of the watched name on one day are told apart by its start time, where it is known (issue 55): the list's own,
      // else the check on screen, else its newest saved check, read now so the choice never depends on whether that was
      // shown yet (review L1). B1 Church lists no plan's time, so nothing is read for it.
      let at = watchedClock(r.choices, c.service_id, sys.capture, c.zone);
      if (!at && c.system === "breeze" && r.outcome === "ok") at = await savedClock(c, r.choices);
      const first = r.outcome === "ok" ? nextOf(same, c.service_name, today, at) : null;
      if (r.outcome === "ok" && !first) {
        // Waiting that would never end by itself (several plans that day, none known to be this service) says so and
        // asks the person to choose, never "yet" (review of 47ec6528).
        // Said only of the church still watched: a read in flight across a disconnect or a switch never puts the old
        // church's line back (review of 2f40ed45).
        const now = churchSystem.get().connection;
        if (now && now.church_id === c.church_id && now.system === c.system && now.service_id === c.service_id) {
          const unclear = unclearAt(r.choices, watched, today);
          setSystemWaiting(waitingForNext(c.system, c.service_name, systemWords(c.system).name, unclear?.day ?? null, unclear?.plans));
          setSystemUnclear(unclear ? unclearLine(unclear.day, unclear.plans) : null);
        }
      } else { setSystemWaiting(null); setSystemUnclear(null); }
      // Moved on only while the same church and service are still watched (a switch may have come meanwhile).
      const still = churchSystem.get().connection;
      // Built from what is kept now, so a zone or name confirmed while the list was read stays (review L1).
      if (first && first.id !== c.service_id && still && still.church_id === c.church_id && still.system === c.system && still.service_id === c.service_id) {
        // The person's choice of an untyped series beside typed plans goes on with it, to an untyped plan only.
        movedSystem.current = first.id;
        sysNow.current.setState({ ...churchSystem.get(), connection: watchingPlan(still, first, still.untyped_series === true && !first.kind) });
        // (No Planning Center service's: a Stop watching there leaves it.)
        const moved: MovedLine = { line: `Moved on to ${choiceLine(first)} because ${longDate(c.service_day)} has passed.`, at: Date.now(), service: "", church: onSystemKey(churchSystem.get()) ?? "" };
        try { deviceStorage()?.setItem(MOVED_ON, JSON.stringify(moved)); } catch { /* per-device convenience only */ }
        setMovedLine(moved);
      }
    } else { setSystemWaiting(null); setSystemUnclear(null); }
    // The service the connection names now: moved on, or chosen by the person while the list was read.
    const kept = churchSystem.get();
    const next = isOtherSystem(kept.main) ? kept.connection : null;
    if (!next?.service_id || next.system !== c.system || next.church_id !== c.church_id) throw new SystemReadFailure(c.system, "busy", c.church_id);
    const r = await readSystem(next);
    if (!r.capture) throw new SystemReadFailure(next.system, r.outcome, next.church_id);
    return r.capture;
  };
  // Setup is unfinished while a required fact is unmet (once launch has decided): the sidebar's first entry leads back.
  const setupAt = setup === "auto" || fictional || addingAccess || reconnecting ? null : setupFor();
  // The sidebar's entry and the screen agree: it shows while setup is on screen (step 3's result included), and while a
  // required fact is unmet (0.3.0 live click-through).
  // Not on a phone while its first answer is being found or read on Today: that is the step (review of bfa50888, M1).
  const setupEntry = (showSetup || setupAt !== null) && !(phoneStart && phoneRead.holds && !showSetup);
  // A first result has been seen (a saved check of this church, or one on screen): AI and Ask come into view.
  const resultSeen = onSystem ? Boolean(sys.connection?.result_seen) || Boolean(sys.built)
    : onGenesis ? Boolean(sys.state.genesis?.result_seen) || Boolean(genesis.capture) : recordings.length > 0 || Boolean(ofWatched);
  // AI and Ask wait only while setup is on screen without a result: once a person leaves setup (Not now, the sidebar, the
  // example), they can reach both even if no result ever comes (re-check Low).
  const askShown = resultSeen || setup === null;
  // Kept on this Mac once a real church's first result has been seen, on any system (never the example): a Mac set up
  // before never sees first run's three first screens again, even after a Disconnect (issue 64).
  useEffect(() => { if (resultSeen && !fictional && !setupMemo.get().resultSeen) setupMemo.set({ resultSeen: true }); }, [resultSeen, fictional, setupMemo]);
  // One answer, for every system's first run, to "was this Mac set up before?" (issue 64, third review M3): a first result
  // kept as seen, a saved check of any system, a Planning Center church kept in Settings, Genesis's first result, or a
  // church connected now. Such a Mac never sees the three first screens, whatever system it is on now.
  const setUpBefore = setupMemo.get().resultSeen || recordings.length > 0 || Boolean(org) || sys.savedChecks.length > 0
    || Boolean(sys.state.genesis?.result_seen) || Boolean(sys.state.connection);
  /** Opens first run where it fits now: the browser step from Today, the first unmet fact elsewhere (the service once connected). */
  const openSetup = (at?: FirstRunScreen) => {
    const to = at ?? setupFor() ?? (onGenesis ? "first" : "service");
    // A phone's service step is Today's first answer (getting started 8; review of bfa50888, M1): found and read there,
    // with no result screen. The step itself opens only to choose, when Ozzie couldn't read every service and so asks.
    if (phoneStart && to === "service" && !offPc && !(serviceLook === "several" && !configured)) { setSetup(null); setSetupAtLaunch(false); setPage("today"); readFirst(); return; }
    setSetupKey(k => k + 1); setSetupAtLaunch(false); setSetup(to);
  };
  /** Choosing a service on purpose (Check my setup): the step itself; on a phone, its chooser, the read on Today. */
  const chooseService = () => { if (!phoneStart) { openSetup("service"); return; } setSetupKey(k => k + 1); setSetupAtLaunch(false); setSetup("service"); };
  // Once setup has closed, it was where Ozzie started no longer: however it opens again (openSetup, a switch of system,
  // leaving the example), it opens over a page, and Back closes it (re-review of c7784386).
  useEffect(() => { if (setup === null) setSetupAtLaunch(false); }, [setup]);
  // The saved checks of the church on another system, deleted from this Mac (Settings' Delete saved checks, a disconnect).
  const forgetSystemChecks = (): Promise<boolean> => {
    const c = churchSystem.get().connection;
    return c ? deleteChecksOrLater(c) : Promise.resolve(true);
  };
  // Switching the church's main system (Settings, one at a time): what it forgets is said there before this runs.
  const switchSystem = async (to: MainSystem): Promise<string | null> => {
    const from = sys.state;
    const c = from.connection;
    // The old system is let go first; if that fails, nothing switches and Settings says so (review M1).
    if (c) {
      const word = await churchSystems.forget(c.system, c.church_id);
      if (word !== "forgotten") return onDevice(`This Mac didn't let Ozzie remove the ${systemWords(c.system).name} key just now, so nothing was switched. Unlock this Mac (type your Mac password if it asks), then try again.`,
        `${ThisDevice()} didn't let Ozzie remove the ${systemWords(c.system).name} key just now, so nothing was switched. ${PHONE_STORE_AGAIN}`);
      // Its saved checks hold volunteers' names: they go with it, or are kept to delete again (church-system.ts).
      void deleteChecksOrLater(c);
      // "Switching forgets <church>": its name goes from what jobs keep on this Mac too (runner.forgetChurch).
      runner.forgetChurch(`${c.system}:${c.church_id}`);
    } else if (from.main === "planning-center" && (Boolean(org) || (status !== null && status.state !== "disconnected"))) {
      // Leaving Planning Center for another system: native code turns adding people off for the church left, however
      // the Disconnect ends, so the switch is read again.
      const after = await connection.disconnect().catch(() => null).finally(() => setDisconnectTries(n => n + 1));
      if (after) setStatus(after);
      if (after?.state !== "disconnected") return "Ozzie couldn't sign out of Planning Center just now (a check may be under way), so nothing was switched. Wait a moment, then try again.";
    }
    // Nothing of the church's last check is shared on after a switch: other AI apps, Siri and Shortcuts, and jobs' write-ups.
    forgetShared(c ? checksKey(c.system, c.church_id) : null); runner.forgetAllWriteups();
    // Nor is any of Planning Center's held any more: its saved checks stay, and can be opened once it is back.
    leftChecks.current = checksInMemory();
    alsoNow.current.captures = {}; mainNow.current = null; setAlsoCaptures({}); setAlsoProblems({}); setCapture(null); setProblem(""); setRefused(false);
    // Open visitor cards end, as the question said (final review L1), and so does the last "Moved on to …" line.
    discardCards();
    forgetMovedLine();
    // Nothing is waited for on a system this Mac has let go: the line would point at a Settings section that is gone.
    setSystemWaiting(null); setSystemUnclear(null);
    sys.forgetCheck();
    sys.setState({ main: to, connection: null, genesis: from.genesis });
    setSetupKey(k => k + 1); setSetup("first");
    return null;
  };

  // The first read is the same check as every other (recorded, one at a time), and its result is shown as the check on screen.
  // A phone's that Ozzie started itself is recorded as Ozzie's (`source`, App's `readFirst`); a Mac's step never says one.
  // (One of a service whose Stop watching finished while it was read: asked once more, for what is watched now.)
  const firstRead = useCallback((source?: "automatic") => started.ready.then(() => proactive.checkNow(source)
    .catch(e => e === "stopped" && onPcNow() ? proactive.checkNow(source) : Promise.reject(e))).then(c => {
    if (source === "automatic") showCheck(c);
    else if (belongs(c)) { setCapture(c); setFictional(false); setNow(new Date().toISOString()); }
    return c;
  }), []);
  // A page an ozzie:// link opened (native accepts only Today and Sunday, while Siri and Shortcuts is on); ignored while
  // guided setup is showing, which a link never closes.
  const showingSetup = useRef(showSetup);
  showingSetup.current = showSetup;
  useOpenedPage(opened => { setFocusProcedure(null); setPage(opened); }, () => !showingSetup.current);
  useLayoutEffect(() => {
    // Opening a procedure, or a Sunday card from Today, moves to it instead.
    if (focusProcedure || sundayFocus) return;
    // So does Settings' AI help, after the AI screens were open over Settings.
    if (settingsAt) return;
    if (mainRef.current) mainRef.current.scrollTop = 0;
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") window.scrollTo(0, 0);
  }, [page, showSetup, focusProcedure, aiChoosing, aiOpened, checking, onPhone() && fictional]);
  const leaveSetup = (then: Page) => { setSetup(null); setPage(then); setStartAsked(startMemory.asked()); };
  // Whether Ozzie starts with this Mac, read when setup is closed (the debug probe never asks).
  useEffect(() => {
    if (setup !== null) return;
    let alive = true;
    void background.info().then(info => { if (!info.probe) autostart.get().then(on => { if (alive) setStartOn(on); }, () => undefined); });
    return () => { alive = false; };
  }, [setup]);
  // The fictional example (audit item 2): opened from setup, Today or Sunday; a band on every page says so while it is on.
  const showExample = () => {
    // A church on B1 Church or Breeze sees its own system's example church (memo above), never Planning Center's.
    // Its Sunday is the coming one, worked out each time it is opened (example-now.ts).
    openExample();
    if (onSystem || onGenesis) { setCapture(null); setFictional(true); setProblem(""); setRefused(false); setNow(new Date().toISOString()); return; }
    void act(() => Promise.resolve(exampleCapture(exampleNow())), true);
  };
  // Nothing chosen yet (a fresh Mac): leaving the example goes back to "What does your church use?" (round 5).
  // However the example is left (its own button, a real check, a saved one): the visit is over.
  useEffect(() => { if (!fictional) leaveExampleVisit(); }, [fictional]);
  const leaveExample = () => { leaveExampleVisit(); setCapture(!offPc && mainNow.current && belongs(mainNow.current) ? mainNow.current : null); setFictional(false); setProblem(""); setRefused(false); if (nothingChosen) { setSetupKey(k => k + 1); setSetup("first"); } };
  // The regular Sunday check as Today shows it (audit item 24): its schedule, last and next look, and what it missed today.
  // What quitting would stop or lose, told to native code as it changes: open cards (a count) and whether the regular
  // Sunday check or any job is on.
  // Someone added this session who can still be taken off is lost on quit too, so it is asked then as well; the question's
  // own line about checks follows whether checks are really on.
  const checksNow = checksOn({ readiness, schedule: automatic.schedule, watch });
  useQuitGuard(openCards, { readiness, schedule: automatic.schedule, watch }, changes.undoable.length > 0);
  // Ask's suggested questions move on from a role the person settled since the check: their own mark on the Services page,
  // or an add made through Ozzie that fills it (ask-panel.tsx settledRoles, change-card.tsx filledByAdds). Display only.
  const chipSettled = useMemo(() => {
    const read = offPc ? brief : merged?.brief;
    return read ? settledRoles(read, merged?.decisions ?? decisions,
    // Adds on any watched service's plan, each other service's under its own keys (mergeParts): review of 0.5.10.
    showChanges ? [...(brief ? filledByAdds(brief, changes.results) : []), ...(merged ? others.flatMap(o => filledByAdds(o.brief, changes.results).map(k => partKey(o.plan_id, k))) : [])] : []) : undefined;
  },
  [brief, offPc, merged, others, decisions, changes.results, showChanges]);
  // With more than one service watched, the questions are chosen from every watched service's findings, the first service's
  // first: once its roles are settled or covered they move on to the next service's (0.5.9 looked at the first service only).
  const chipFindings = merged && others.length ? merged.brief.findings : undefined;
  // While a Planning Center sign-in is in the browser, checks wait so as not to cancel it, and the church in use is still
  // connected: Today says what was true before it started, never "Nothing runs yet" (review 2026-11-18).
  const shownReadiness = useHeldWhile(readiness, status?.state === "waiting" || status?.state === "checking");
  // A church on another system: its own schedule's state (automatic is already its view).
  const regular: RegularCheck = {
    ready: onSystem ? systemWatchReady : shownReadiness === "ready", paused: automatic.schedule.paused, running: automatic.running || (onSystem ? sys.busy : busy),
    // A phone has no check on every opening (issue 76: only once the interval has run out), so Today doesn't say one.
    intervalMinutes: automatic.prefs.intervalMinutes, runOnLaunch: automatic.prefs.runOnLaunch && !onPhone(),
    last: automatic.schedule.last_run ? { at: automatic.schedule.last_run.finished_at, ok: automatic.schedule.last_run.outcome === "ok" } : null,
    next: automatic.schedule.next_run_at,
    missed: automatic.history.filter(e => e.kind === "missed" && e.scheduled_for && Date.parse(now) - Date.parse(e.at) < 86_400_000).map(e => e.scheduled_for!),
    phone: phoneKind(), retrying: automatic.schedule.failures > 0,
    // A phone with checks while Ozzie is closed on (closed-checks.ts): Today says so.
    closed: onPhone() && !offPc && closedView.closed === "on",
  };
  // Genesis's own reads, said on Today as the regular check is (review of e9cbd97d, H1): on opening and on the interval.
  const genesisRegular: RegularCheck = {
    ready: Boolean(sys.state.genesis?.zone && sys.state.genesis.result_seen), paused: automatic.schedule.paused, running: genesis.busy,
    intervalMinutes: automatic.prefs.intervalMinutes, runOnLaunch: true,
    last: genesis.last, next: null, missed: [], phone: onPhone(),
  };
  // Names for "What changed" come only from the current real check of the same organization.
  // With other services watched, their people too (Keeping watch lists their changes).
  const changeNames = capture && !fictional && capture.organization === org ? harnessCapture?.names ?? capture.names : {};
  // What happened's changes name people from every service's live check on screen (a change on another service's plan
  // names someone that service's check read).
  const historyNames = useMemo(() => Object.assign({}, ...alsoShownCaptures.map(p => p.capture.names), changeNames) as Readonly<Record<string, string>>,
    [alsoShownCaptures, changeNames]);
  // The church's time zone as Planning Center Services gave it, from a real check of the same organization only.
  // (Moved on, its next plan not read yet: the zone kept with that plan, which its check before gave.)
  const churchZone = !fictional && (leftBehind ? heldCapture : capture)?.organization === org ? (leftBehind ? null : brief?.time_zone) ?? zoneKnown() : null;
  // A church on B1 Church or Breeze: the zone its check is placed in (the one confirmed in Ozzie, for B1 Church), and the
  // watched service's day as its check read it, else as this Mac keeps it.
  const systemZone = onSystem ? sys.connection?.zone ?? sys.built?.brief.time_zone ?? null : null;
  // Responsibilities follow the church's clock when a check has read it, otherwise this Mac's.
  const scheduleZone = (onSystem ? systemZone : churchZone) ?? macZone();
  // The Sunday chosen in Settings, as a real check of it read it: "Keep an eye on Sunday" means that one.
  const chosenSunday = onSystem ? sys.built?.brief.plan.date ?? sys.connection?.service_day ?? null
    : capture && !fictional && capture.organization === org && capture.plan_id === settings.planId ? brief?.plan.date ?? null : null;
  runnerState.current = {
    readiness, status, rules, decisions, modelReady, prefs: automatic.prefs, zone: scheduleZone, procedures, loop, workspace, capture, fictional,
    configured: Boolean(org && configured), sunday: chosenSunday,
  };
  const granted = grantedFor(fictional ? null : capture, false, status);
  // Why its checks don't run yet, in its own words (review L7): the zone to confirm, or first run to finish.
  const systemNotReady = !onSystem || systemWatchReady || !sys.connection?.service_id ? null
    : onSystem === "b1" && !sys.connection.zone ? "Confirm your church's time zone under Settings, then checks start on their own."
      : `Finish setting up ${words.name}, then checks start on their own.`;
  // A church on B1 Church or Breeze whose jobs wait although it is set up (system-jobs.ts JobsBlock), in its own words.
  const jobsBlock = onSystem ? jobsGate.blocked(systemChurchKey) : null;
  const jobsNotReady = jobsBlock === "key" ? `${words.name} no longer accepts the key Ozzie has. Connect ${words.name} again in Settings with a new key; jobs check again after that.`
    : jobsBlock === "no-roles" && onSystem ? refusalLine(onSystem, "no-roles") : systemNotReady;
  const planContext: PlanContext = onSystem ? {
    // A church on B1 Church or Breeze: its own connection, church and service, one service, and the jobs it can run
    // (system-jobs.ts; the plan's words follow the system's, SystemWordsContext).
    organization: systemChurchKey ?? "", granted: ["services"], modelReady, connected: systemWatchReady && !jobsBlock, zone: scheduleZone, now: () => new Date().toISOString(),
    sunday: chosenSunday, existing: watch.items, pausedAll: watch.paused_all, church: sys.connection?.church_name ?? null, several: false, notReady: jobsNotReady,
  } : {
    // Words only (a plan card's "isn't connected yet"): held through a sign-in, as Today's regular check (review item 4); a
    // job started meanwhile says its first check waits for the sign-in, since none runs until then.
    organization: org, granted, modelReady, connected: shownReadiness === "ready", signingIn, zone: scheduleZone, now: () => new Date().toISOString(), sunday: chosenSunday,
    existing: watch.items, pausedAll: watch.paused_all, church: inUse?.name ?? null, several: !offPc && !fictional && also.length > 0,
  };
  const planActions: PlanActions = {
    start: plan => runner.create(plan), edit: (id, plan) => runner.edit(id, plan),
    onSettings: () => { setSetup(null); setPage("connection"); }, onAutomatic: () => setPage("automatic"),
  };
  // What the person tells Ozzie on finding cards: kept with the Church rules, applied to the check on screen and every later one.
  const feedback: FeedbackSource = { entries: feedbackOf(rules), onEntries: next => setRules(r => ({ ...r, feedback: next })) };
  // "Keep an eye on Sunday" in Ask becomes a plan to confirm: read here, with no model.
  const plans: PlanHooks = { parse: typed => parseRequest(typed, new Date().toISOString(), scheduleZone, { sunday: chosenSunday }), context: planContext, actions: planActions };
  // A church on B1 Church or Breeze: Ask plans the jobs it can run there, and says plainly that the rest (rooms,
  // follow-ups, group meetings) work with Planning Center only, sending nothing (system-jobs.ts forSystem).
  const systemAsk = onSystem ? {
    plans: { ...plans, parse: (typed: string) => forSystem(plans.parse(typed)).plan },
    jobsNotHere: { parse: (typed: string) => { const p = plans.parse(typed); return forSystem(p).notHere ? p : { kind: "none" as const }; },
      text: words.notHere(ONLY_PC_JOBS) },
  } : null;
  const dark = useDarkAppearance();
  // ⌘+ makes everything bigger, as View › Bigger Text (⌘=) does (text-size.ts; accessibility audit B1).
  useBiggerTextKey();
  // Closing Ask puts keyboard focus back on the button that opens it, rather than nowhere: once the sidebar is no longer
  // inert under it (below), so after the close has drawn, and only when nothing on the page took it meanwhile (Ask's
  // "Choose how Ozzie uses AI" opens the AI screens, whose title takes it).
  const askEntry = useRef<HTMLButtonElement>(null);
  const askClosing = useRef(false);
  const closeAsk = () => { askClosing.current = true; setAskOpen(false); };
  useEffect(() => {
    if (askOpen || !askClosing.current) return;
    askClosing.current = false;
    const at = document.activeElement;
    if (!(at && at.tagName !== "BODY" && (side.current?.contains(at) || mainRef.current?.contains(at)))) askEntry.current?.focus();
  }, [askOpen]);
  // Narrower than ASK_DOCKS_AT, Ask lies over the page (over the whole window under 760px): while it's open the sidebar and
  // the page under it are inert, so Tab, Full Keyboard Access and VoiceOver can't reach controls it hides (accessibility
  // audit S1, WCAG 2.4.11). Escape or its close button closes it. Docked, the page beside it stays in use.
  const askDocked = useAskDocked();
  const askCovers = askOpen && (onPhone() || !askDocked);
  // Escape closes it wherever the keyboard is (a click on the dimmed page leaves it on nothing).
  useEffect(() => {
    if (!askCovers) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) closeAsk(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [askCovers]);
  // A narrow window (or large text) shows the pages under Menu in a bar across the top, named as in the sidebar.
  const [menu, setMenu] = useState(false);
  // The AI screens over the page, from the sidebar's AI line and from every place that needs AI when none works (Ask,
  // rewording a note, the who-could-help look: walk-through, 2026-11-18). Their way back names the page under them.
  const chooseAi = () => { setMenu(false); setSetup(null); openAi(); };
  const menuButton = useRef<HTMLButtonElement>(null);
  const side = useRef<HTMLElement>(null);
  // While it's open, Escape (wherever the focus is: a click doesn't move it on a Mac) or a click outside closes it.
  useEffect(() => {
    if (!menu) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setMenu(false); menuButton.current?.focus(); } };
    const outside = (e: PointerEvent) => { if (!(e.target instanceof Node && side.current?.contains(e.target))) setMenu(false); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", outside); };
  }, [menu]);
  // Things to decide, the same number as Today's Sunday card and the Sunday page (Worth a look is listed there, not counted here).
  // Disconnected, the service's entry shows no count: nothing of the church is being kept an eye on (0.3.0 live).
  // A church on another system: its own connection decides, never Planning Center's status.
  // Genesis: no service, so nothing to decide is counted there.
  const sundayBadge = onGenesis || (!fictional && (onSystem ? !systemConnected : status?.state === "disconnected")) ? 0 : sundayCount(open);
  // Jobs read Planning Center, B1 Church and Breeze checks: on Genesis none runs, so none counts here.
  const automaticCount = page !== "automatic" ? automatic.unseen + (offPc && !onSystem ? 0 : watch.unseen) : 0;
  // The sidebar keeps its words at every width (audit item 22c); a narrow window puts them under Menu, which Escape closes.
  // Its two lines (what Ozzie reads or changes; the church in use) go under Menu too, and the church stays in the bar (review F, L-6).
  // The church's name stays in the sidebar while a sign-in for it is in the browser (native names no church in use then).
  const heldInUse = useHeldWhile(inUse, signingIn);
  const shownChurch = inUse ?? (reconnecting || addingAccess ? heldInUse : null);
  // The church jobs are confirmed for and read (owner decision 2026-11-22: a switch pauses each and asks once). On Planning
  // Center, the church in use, held while a sign-in for it is in the browser as the sidebar holds it (so its jobs don't
  // vanish for a moment); none while disconnected. None on Genesis or before a church is chosen: no job reads it there.
  const jobsOn = onSystem ?? (onGenesis || nothingChosen ? null : "planning-center");
  const jobsKey = onSystem ? systemChurchKey : shownChurch?.organization ?? null;
  const jobsName = onSystem ? sys.connection?.church_name ?? null : shownChurch?.name ?? null;
  useEffect(() => { runner.churchInUse(jobsOn ? { church: jobsKey, name: jobsName, system: jobsOn } : null); }, [jobsKey, jobsName, jobsOn]);
  const churchLine = onSystem ? (!sys.connection ? words.notConnected : sys.connection.church_name ? words.connectedTo(sys.connection.church_name) : words.connected)
    : onGenesis ? (!sys.state.genesis ? words.notConnected : sys.state.genesis.church_name ? words.connectedTo(sys.state.genesis.church_name) : words.connected)
    : nothingChosen && !checkingSaved ? NOT_CHOSEN.notConnected
    : checkingSaved && !connected ? CHECKING_LINE : checkStuck ? STUCK_LINE : !stillConnected ? "Planning Center not connected" : shownChurch?.name ? `Planning Center: ${shownChurch.name}` : "Planning Center connected";
  // Check now moves on first too, when the watched service has passed.
  const systemCheck = () => { void sys.check(); };
  // A system check reads the key Ozzie keeps first: while macOS asks the person about it, the service's page says so.
  const systemAsking = useKeychainAsking(Boolean(onSystem) && (sys.busy || systemAutomatic.running));
  // The person's own schedule and quiet hours hold for whichever system the church uses.
  const setPrefs = (p: ProactivePrefs) => { proactive.setPrefs(p); systemProactive.setPrefs(p); };
  const systemReadiness: Readiness = systemWatchReady ? "ready" : sys.connection ? "not-configured" : "not-connected";
  // "What does your church use?" comes first on a Mac with no church yet (decision 21).
  // Not on a phone, where Planning Center is the only system it can use (getting started 1): its welcome instead, and the
  // sentence about the others in Settings.
  const choosing = sys.state.main === null && !isConnected(status) && setup === "first" && !phoneStart;

  // A real answer of the church and plan in use, not an example, a read in progress, or a failed check.
  const cardChurchReady = phoneStart && page === "today" && !showSetup && !offPc && !fictional && status?.state === "connected"
    && status.organization === org && connected && !checkingSaved;
  // Reuse the brief's standing_gaps classification (the one phoneGap uses). Facts about roles,
  // such as an untimed role, aren't failed reads. A whole-scope Worth a look is different: even
  // reads marked ok can be unusable (e.g. future read times), so the check isn't a real answer.
  // A saved copy retains its original check time, so enforce the live check's freshness window.
  const currentEnough = (b: SundayBrief) => b.checked_at !== null
    && Date.parse(b.checked_at) <= Date.parse(now) && Date.parse(now) <= Date.parse(b.checked_at) + LIVE_CHECK_VALID_MS
    && !b.stale && !b.sources.failed.length && (!b.partial || Boolean(b.standing_gaps))
    && b.findings.every(f => f.kind !== "worth-a-look" || Boolean(f.role_facts));
  const cardsReady = cardChurchReady && !phoneRead.holds && !busy && !cardAdding && !stopping && !pcAutomatic.running && !pcAutomatic.schedule.failures
    && !problem && Boolean(ofWatched && capture?.organization === org && capture.service_type_id === settings.serviceTypeId && currentEnough(ofWatched))
    // Secondary service failures don't count against the scheduler. Every watched service must have its own
    // current, usable check and no outstanding failure before the cards can offer its teams.
    && also.every(s => !Object.hasOwn(alsoProblems, s.planId)
      && alsoParts.some(p => p.service.serviceTypeId === s.serviceTypeId && currentEnough(p.brief)));
  // Native's actions can answer after Today leaves the screen. Remember an answer only for the same
  // connection and living App; a successful disconnect or switch invalidates outstanding callbacks.
  const answerGeneration = cardGeneration.current;
  const sameCardChurch = () => appAlive.current && answerGeneration === cardGeneration.current;
  // Automatic dispositions and a person's choices must advance both the live sequence and
  // the saved answers, even if device storage is unavailable.
  const answerStartCard: StartCards["answer"] = (card, answer) => {
    if (!sameCardChurch() || answersNow.current[card]) return;
    answersNow.current = parseCardAnswers({ ...answersNow.current, [card]: answer });
    startCardAnswers.save(answersNow.current);
    setCardAnswers(answersNow.current);
  };
  const cachedPick = cardPick?.org === org ? cardPick : null;
  // The current check can establish the church clock even when the picker could not.
  const offerZone = churchZone ?? cachedPick?.pick.time_zone ?? null;
  const cachedOffer = cachedPick && servicesToOffer({ ...cachedPick.pick, time_zone: offerZone }, settings.serviceTypeId, also, now);
  const watchedTypes = new Set([settings.serviceTypeId, ...also.map(s => s.serviceTypeId)]);
  // Check the saved choices, not their read results: the confirmation may show while a
  // new service is still reading. Invalidate it even while Today is not on screen.
  useEffect(() => {
    if (phoneStart) cardProgress.revalidateChoices(watchedTypes, new Set(kidsTeamIds));
  }, [phoneStart, cardProgress, cardAnswers, settings.serviceTypeId, also, kidsTeamIds]);
  // An unanswered offer can stay on this phone across many checks. Once any eligible plan's day
  // passes, refresh the list (even if others still apply), rather than treating its old next plan
  // as the absence of a new one. Likewise don't settle absence from a list older than the check window.
  const expiredPick = Boolean(cachedPick && ((!cachedOffer?.choices.length && Date.parse(now) > Date.parse(cachedPick.readAt) + LIVE_CHECK_VALID_MS)
    || cachedPick.pick.services.some(s => s.next && !s.problem && !watchedTypes.has(s.id)
      && !hasPassed(s.next, offerZone, cachedPick.readAt) && hasPassed(s.next, offerZone, now))));
  const pickedForCards = expiredPick ? null : cachedPick?.pick ?? null;
  const offer = expiredPick ? null : cachedOffer;
  // Native's bounded picker labels service types beyond its read limit "not-read" and/or sets
  // more. Repeating that same list cannot settle their plans. Unlike a failed read, the limit
  // itself is a settled fact: give the person a skippable explanation instead of waiting forever.
  const limitedList = Boolean(pickedForCards && (pickedForCards.more
    || pickedForCards.services.some(s => s.problem === "not-read" && !watchedTypes.has(s.id))));
  const hasFailedExtra = (pick: ServicePick | null) => Boolean(pick?.services.some(s => s.problem && s.problem !== "not-read" && !watchedTypes.has(s.id)));
  const failedList = hasFailedExtra(pickedForCards);
  const servicesCannotApply = also.length >= MAX_WATCHED - 1 || Boolean(offer && !offer.choices.length && !limitedList && !failedList);
  // Give a failed list one retry after a new check. If it still cannot establish the other
  // plans, offer the same skippable explanation as for the read limit.
  const incompleteList = (limitedList && !failedList) || (!expiredPick && cardPickFailures >= 2);
  const cardServices = cardAnswers.services || servicesCannotApply ? null : offer?.choices.length ? offer
    : incompleteList ? { choices: [], beyond: 0, zone: null, incomplete: true } : "pending";
  // What the cards do by themselves (reading the service list, settling a card that can't apply) waits until Ozzie is
  // on screen: a first check that finishes in the background doesn't move the cards on before the person is back (issue 104).
  const cardsActNow = cardsReady && visible;
  // Not gated itself: a check counts the first read's list as its attempt even while Ozzie is in the background (no read is
  // made for that), so a second check there still reads the list once the person is back (review of issue 104, Low 2).
  const needsCardPick = cardsReady && cardServices === "pending";
  useEffect(() => {
    if (!cardsActNow || cardAnswers.services || !servicesCannotApply || !sameCardChurch() || answersNow.current.services) return;
    // Confirmed absence (or no room under the watch limit) needs no more automatic list reads,
    // including on the next launch. This records a disposition, not any service or church details.
    answerStartCard("services", "not-applicable");
  }, [cardsActNow, cardAnswers.services, servicesCannotApply]);
  useEffect(() => {
    if (!needsCardPick || !capture || !sameCardChurch() || answersNow.current.services
      || pickingCardServices.current || (!expiredPick && attemptedCardPick.current === capture)) return;
    // A partial list from the first read is already this check's attempt. Give it until the next
    // check to recover if no additional service could be offered from it.
    const alreadyPicked = pickedForCards !== null && attemptedCardPick.current === null;
    // A read of the list waits until Ozzie is on screen; this check stays unattempted until then.
    if (!alreadyPicked && !visible) return;
    attemptedCardPick.current = capture;
    // Drop an expired list before refreshing so a failed request remains pending and is retried
    // only after another check; it cannot fall back to settling absence from the expired list.
    // The new offer gets its own retry allowance, regardless of earlier incomplete reads.
    if (expiredPick) { setCardPick(null); setCardPickFailures(0); }
    if (alreadyPicked) {
      if (failedList) setCardPickFailures(1);
      return;
    }
    // A saved result (or a plan chosen by the person) may have no list from the first read.
    // Use that same list endpoint, only while an unanswered services choice could apply.
    pickingCardServices.current = true;
    const readAt = new Date().toISOString();
    void onboarding.pickService().then(pick => {
      if (sameCardChurch() && !answersNow.current.services) {
        setCardPick({ org, readAt, pick });
        setCardPickFailures(n => hasFailedExtra(pick) ? n + 1 : 0);
      }
    }, () => {
      if (sameCardChurch() && !answersNow.current.services) setCardPickFailures(n => n + 1);
    }).finally(() => {
      if (sameCardChurch()) pickingCardServices.current = false;
    });
  }, [needsCardPick, org, capture, pickedForCards, expiredPick, visible]);
  const startCards: StartCards = {
    answers: cardAnswers, services: cardServices,
    kids: suggestedKids.map(t => ({ ...t, ...(t.name ? { label: kidsTeamName(t.name, serviceOfTeamFor(t.id, serviceOfTeam)) } : {}) })),
    notices: closedView.noticesPhase === "settled" ? closedView.notices : "pending",
    answer: answerStartCard,
    forget: forgetStartCards,
  };
  const cardApplies = cardsApply(startCards);
  useEffect(() => {
    if (!cardsActNow || !sameCardChurch() || !answersNow.current.services) return;
    // Only settle a step when every predecessor is settled. In particular, adding a service
    // may reveal additional kids teams, and a permission question must finish before we skip it.
    if (!answersNow.current.kids) {
      if (cardApplies.kids !== false) return;
      answerStartCard("kids", "not-applicable");
    }
    if (!answersNow.current.notices && cardApplies.notices === false
      && cardProgress.view().working !== "notices") {
      answerStartCard("notices", "not-applicable");
    }
  }, [cardsActNow, cardAnswers, cardApplies.kids, cardApplies.notices, cardProgress]);

  // ---- More than one service (owner decision 2026-11-19) ----
  // Planning Center only (never B1 Church, Breeze or Genesis), a church's own services, more than one: the Services page holds each as a part, in date order.
  const servicesShown = !offPc && !fictional && also.length > 0;
  // Read the list with the others at once, as Check now does (one round, one at a time).
  // A round already under way read the list as it was when it started: one more round follows it (proactive.ts `checkNow`).
  const checkAll = (finished?: () => void, stillWatching = () => true) => {
    setTimeout(() => {
      if (!stillWatching()) return;
      void proactive.checkNow("automatic").then(showCheck).catch(() => undefined).finally(finished);
    }, 1000);
  };
  // "Watch another service" (watch-another.tsx): kept for this church, then read with the others.
  const addWatched = (choices: readonly ServiceChoice[], finished?: () => void, stillWatching?: () => boolean) => {
    // Never while a Stop watching is under way (its refusal puts the service back into the list it took it from).
    if (stoppingNow.current) { finished?.(); return; }
    setStopRefused(null);
    setAlso(list => addServices(list, choices, settings.serviceTypeId, brief?.time_zone ?? null));
    checkAll(finished, stillWatching);
  };
  const addAlso = (choice: ServiceChoice) => addWatched([choice]);
  const addFromCards = (choices: readonly ServiceChoice[]) => {
    if (!choices.length) return;
    setCardAdding(true);
    addWatched(choices, () => { if (sameCardChurch()) setCardAdding(false); }, sameCardChurch);
  };
  // What a stopped service leaves on this device once its saved checks are gone: its decisions, its "Looks good — I'll
  // send it" marks (asked.ts forget), on a phone its skips for that church (phone-skips.ts forget), and what is shown of
  // it. By plan: the plans remembered and the plans whose saved checks went.
  // Settings' service for that church, once both its numbers are whole ids (a half-typed one isn't watched yet), else null.
  const serviceOf = (s: Settings, church: string): string | null => {
    const id = /^[1-9]\d{0,31}$/u;
    return s.organization === church && id.test(s.serviceTypeId) && id.test(s.planId) ? s.serviceTypeId : null;
  };
  const settingsService = (church: string) => serviceOf(current.current.settings, church);
  // Settings' own as kept on this device too (a write that didn't stick is lost at the next start): only that keeps a
  // note; on screen only, it is watched now but keeps none.
  const keptService = (church: string) => { const s = settingsService(church); return s && serviceOf(loadSettings(), church) === s ? s : null; };
  // The services watched now for that church: Settings' own once it has a plan, the others the list kept here holds,
  // and those on screen (what a check reads).
  const watchingNow = (church: string, saved: Settings = loadSettings()) => new Set([...listedNow(church), ...[settingsService(church) ?? [], serviceOf(saved, church) ?? []].flat(),
    ...onScreen(church).map(x => x.serviceTypeId)]);
  // Settings' (as kept on this device too) and the stored list's, part of what is watched (watchingNow). Settings' or the
  // list on screen alone (a write this device didn't keep), or Settings as kept alone (a change away that didn't stick:
  // the next start watches it again), counts as watched too. A note is kept only for the stored list, or by a read.
  const listedNow = (church: string) => new Set([...[keptService(church) ?? []].flat(), ...alsoStore.get(church).map(x => x.serviceTypeId)]);
  const onScreen = (church: string) => alsoOrg.current === church ? alsoNow.current.also : [];
  // Native is told each time what is watched changes, and once more just before each Stop watching's delete: a delete
  // that waited for a check leaves alone a service chosen meanwhile, by any way Settings or the list can change.
  const watchSeq = useRef(0);
  // The words this page sent, by church (the last 64): a later one of these held by native is this page's own, newer.
  const sentFor = useRef(new Map<string, number[]>());
  const tellWatching = async (church: string) => {
    for (let again = false; ; again = true) {
      // Microseconds since 1970 (a web view without timeOrigin: the clock's milliseconds).
      const clock = typeof performance.timeOrigin === "number" ? performance.timeOrigin + performance.now() : Date.now();
      const seq = watchSeq.current = Math.max(watchSeq.current + 1, Math.floor(clock * 1000));
      // Settings as kept and the list kept here, read strictly. Either unreadable just now: the word still goes (what is
      // known to be watched), naming too the service being stopped (a delete of it waiting for its turn is refused),
      // and this tell fails (so is the delete after it).
      const saved = loadSettingsStrict();
      const listed = readWatched(strictStore, church);
      const sure = saved !== null && listed !== null;
      // Each read once (at most 9: Settings in memory and as kept, 3 kept here, 3 on screen, and the one being stopped of
      // this church: unsure, until its delete has answered; or its note kept meanwhile, a read of it having come back
      // while Settings watched it, so a delete of it waiting for its turn is refused).
      // Its note unreadable (or gone) counts as kept until its delete has answered (as keptNow).
      const beingStopped = stoppingOrg.current === church ? stoppingNow.current : null;
      const note = beingStopped === null ? undefined : owedStore.get(church).find(o => o.serviceTypeId === beingStopped);
      // Its note unreadable just now counts as unsure too: the word goes, and this tell fails (so does the delete after it).
      const noteUnsure = beingStopped !== null && !note && !stopDeleted.current;
      const named = beingStopped !== null && (note?.kept === true || noteUnsure || (!stopDeleted.current && !sure));
      const ids = new Set([...[settingsService(church) ?? [], (saved && serviceOf(saved, church)) ?? []].flat(),
        ...(listed?.list ?? []).map(s => s.serviceTypeId), ...onScreen(church).map(s => s.serviceTypeId),
        ...(named && beingStopped ? [beingStopped] : [])]);
      sentFor.current.set(church, [...(sentFor.current.get(church) ?? []), seq].slice(-64));
      const held = await sundaySource.watching(church, seq, [...ids]);
      // Taken, or a later word this page sent for that church is held: done (failing when unsure, after it went).
      if (typeof held !== "number" || held <= seq || sentFor.current.get(church)?.includes(held)) {
        if (!sure || noteUnsure) throw new Error("not readable");
        return;
      }
      // A later word from before this page (the clock stepped back since): sent again past it, once, and only while that
      // church is on screen (what another church's Settings watch isn't known here).
      watchSeq.current = Math.max(watchSeq.current, held);
      if (again || alsoOrg.current !== church) throw new Error("not taken");
    }
  };
  // The plans what is watched now for that church reads (Settings' and the others'): never forgotten with a stopped one.
  // Settings as kept or the list kept here unreadable just now: it fails (nothing is forgotten, the stop stays owed).
  const plansInUse = (church: string) => {
    const saved = loadSettingsStrict();
    const listed = readWatched(strictStore, church);
    if (!saved || !listed) throw new Error("not readable");
    return new Set([...[current.current.settings, saved].flatMap(s => s.organization === church ? [s.planId] : []),
      ...[...listed.list, ...onScreen(church)].flatMap(s => [s.planId, ...s.past])]);
  };
  /** Whether a stopped service's own name may stay kept: it is watched again, or Settings name it as the first one. */
  const nameStays = (church: string, service: string) => watchingNow(church).has(service) || (current.current.settings.organization === church && current.current.settings.serviceTypeId === service);
  // Fails, once all of it is done, when a plan's decisions couldn't be removed (the stop stays owed, tried again later).
  // On a phone, nothing is forgotten until watch.json holds Settings and the list as the page does (a check while Ozzie
  // is closed reads them there, and may read an older plan until then): it fails then too.
  // `service`: the one stopped, whose job write-ups go too (owner decision 2026-12-23), even with no plan to forget, and
  // whatever watch.json holds: they aren't in it, and both callers have made sure the service is no longer watched.
  const forgetStopped = (church: string, service: string, plans: readonly string[]) => {
    let kept = Boolean(church) && runner.forgetService?.(church, service) === false;
    // Nor which of What happened's checks read it (ids only), with no plan to forget too.
    if (church && !triggers.forgetService(service)) kept = true;
    // Nor the "Moved on to …" line that names it (one from an earlier version, which doesn't say whose it is, goes too).
    if (church) {
      setMovedLine(m => m && (m.service ?? service) === service ? null : m);
      try {
        const store = deviceStorage();
        if (!store) kept = true;
        else if (movedLineNames(store.getItem(MOVED_ON), service)) store.removeItem(MOVED_ON);
        // Nor its own name, kept from when it was the first one watched.
        if (!nameStays(church, service)) {
          watchedDay.forget(church, service, plans);
          if (watchedDay.names(church, service)) kept = true;
        }
      } catch { kept = true; }
    }
    if (!plans.length) { if (kept) throw new Error("write-ups, ids or the moved line kept"); return; }
    if (!inLine([SETTINGS, ALSO_KEY])) throw new Error("not in line");
    if (church) {
      const store = deviceStorage();
      // Storage blocked just now: nothing removed, so it fails too.
      if (!store) kept = true;
      else for (const plan of plans) try { store.removeItem(decisionsStorageKey("live", church, plan)); } catch { kept = true; }
      setAskedMarks(askedStore.forget(plans, church));
      if (askedStore.holds(plans, church)) kept = true;
      // What Today last showed of it (its roles' numbers, and when it was checked).
      if (!todayMemory(browserStore).forgetPlans(plans)) kept = true;
      // The example's skips stay on screen while it is open.
      if (phoneNow) {
        const left = skipsKept.forget(skipChurch("live", church), plans);
        if (!current.current.fictional) setSkips(left);
        if (skipsKept.holds(skipChurch("live", church), plans)) kept = true;
      }
    }
    proactive.forgetPlans([...plans]);
    if (runner.forgetPlans?.(plans) === false) kept = true;
    alsoNow.current.captures = Object.fromEntries(Object.entries(alsoNow.current.captures).filter(([k]) => !plans.includes(k)));
    goneNames.current = new Map([...goneNames.current].filter(([k]) => k !== goneKey(church, service)));
    forgetKeptNames();
    leftChecks.current = leftChecks.current.filter(c => c.organization !== church || (c.service_type_id !== service && !plans.includes(c.plan_id)));
    setAlsoCaptures(alsoNow.current.captures);
    // A check of one of them on screen (such as the last one saved, shown at start) goes too, with the names and decisions
    // it holds, and one of them started before now is never shown (setCapture), whichever way it comes.
    const now = Date.now();
    for (const plan of plans) forgottenHere.current.set(`${church}:${plan}`, now);
    if (mainNow.current && mainNow.current.organization === church && plans.includes(mainNow.current.plan_id)) mainNow.current = null;
    setCapture(held => held && held.organization === church && plans.includes(held.plan_id) ? null : held);
    setAlsoProblems(p => Object.fromEntries(Object.entries(p).filter(([k]) => !plans.includes(k))));
    if (kept) throw new Error("decisions, write-ups or what Today showed kept");
  };
  // Every key a forget of those plans touches (decisions, marks, skips, what Keeping watch remembers of them); those not
  // kept in watch.json (marks, skips) are always in line.
  // (Only which checks read the service, the line that names it and its own name, when no plan is forgotten.)
  const forgetKeys = (church: string, plans: readonly string[]) => !plans.length ? [SERVICE_LIST, MOVED_ON, WATCHED_DAY]
    : [SERVICE_LIST, MOVED_ON, WATCHED_DAY, ...plans.map(p => decisionsStorageKey("live", church, p)), ASKED_KEY, SKIPS_KEY, PC_KEYS.history, PC_KEYS.memory, WAITING_KEY];
  // Any of those plans' decisions here again (taken back from watch.json, which kept them), or unreadable just now.
  // Nor which checks read the service (a check while Ozzie was closed writes that list too), the line that names it, or its
  // own name kept with the plan watched.
  const decisionsBack = (church: string, service: string, plans: readonly string[]) => {
    const store = deviceStorage();
    if (!store) return true;
    try {
      if (church && servicesIn(store.getItem(SERVICE_LIST)).some(([, s]) => s === service)) return true;
      if (church && movedLineNames(store.getItem(MOVED_ON), service)) return true;
      if (church && !nameStays(church, service) && watchedDay.names(church, service)) return true;
      if (!plans.length) return false;
      if (plans.some(p => store.getItem(decisionsStorageKey("live", church, p)) !== null)) return true;
      // Nor in What changed or what the checks remember, as kept (a write of them lost, on a Mac too: still there).
      const history = store.getItem(PC_KEYS.history), memory = store.getItem(PC_KEYS.memory);
      if (history !== null && readHistory({ get: () => history, set: () => {} }, PC_KEYS.history).some(e => e.plan_id && plans.includes(e.plan_id))) return true;
      if (memory !== null && Object.entries(keptChecks({ get: () => memory, set: () => {} }, PC_KEYS.memory).sundays)
        .some(([k, m]) => plans.includes(m?.latest.plan_id ?? k.slice(k.indexOf(":") + 1)))) return true;
      // Nor what a check while Ozzie was closed left of them for Keep services covered (unreadable: back).
      const raw = store.getItem(WAITING_KEY);
      return raw !== null && waitingOf({ get: () => raw, set: () => {} }).some(w => plans.includes(w.plan_id));
    } catch { return true; }
  };
  // One service's delete, naming every plan given (native takes 128 at a time): the plans whose files went. Before each
  // later batch `inUse` is asked again: null (the church changed, or the stop isn't to go on now), or one of its plans in
  // use now, fails it (still owed).
  const deleteService = async (church: string, serviceTypeId: string, plans: readonly string[], inUse: () => Set<string> | null) => {
    const went: string[] = [];
    let i = 0;
    try {
      for (; i === 0 || i < plans.length; i += MAX_PLANS) {
        const batch = plans.slice(i, i + MAX_PLANS);
        // A plan of it in use now: not now either (the next try leaves that one out of its delete and its forget alike).
        if (i > 0) {
          const used = inUse();
          if (!used || batch.some(p => used.has(p))) throw new Error("not now");
        }
        went.push(...await sundaySource.deleteServiceRecordings(church, serviceTypeId, batch));
      }
    } catch (error) {
      // A later batch's failure is told apart: the first batch went by service, so its saved checks are gone by then and
      // the stop isn't undone.
      throw i > 0 ? new LaterBatch() : error;
    } finally {
      // What went is noted with the stop still owed, before anything else (forgotten at its next try if this one ends
      // early: a copy saved after its plans were listed included), never a plan in use now. What is in use unreadable:
      // every plan that went is noted (its file is gone, so no later try could find it again), and each try's forget
      // leaves out what is in use then.
      let used: Set<string> | null = null;
      try { used = plansInUse(church); } catch { /* as said */ }
      const noted = used ? went.filter(p => !used.has(p)) : went;
      if (noted.length) owedStore.addNoted(church, { serviceTypeId, plans: noted }, true);
    }
    return went;
  };
  // "Stop watching": its saved checks on this Mac and the leader's decisions for it are forgotten first, as the question
  // said; if this Mac doesn't let Ozzie remove the saved checks, it stays watched and says so.
  const removeAlso = async (serviceTypeId: string): Promise<string | null> => {
    const gone = also.find(s => s.serviceTypeId === serviceTypeId);
    if (!gone || stoppingNow.current) return null;
    setStopRefused(null);
    const refused = onThisDevice("Ozzie couldn't remove that service's saved checks from this Mac just now, so it is still watched. Try again in a moment.");
    // Never the first service's own plan, whatever the list holds.
    const plans = removeService(also, serviceTypeId).plans.filter(p => p !== settings.planId);
    // All of its saved checks, however old: the plans remembered here and any older one of that service type (never
    // the first service's own type, whose checks stay).
    const otherType = gone.serviceTypeId !== settings.serviceTypeId;
    // Noted first, with any plans noted at an earlier Stop watching of it: Ozzie quit while this waits, the next start
    // finishes it. Not noted (no room, or this device keeps nothing): nothing has changed yet, and it says so.
    // Every plan it is noted with, as read back (never read again later: a read that fails then would forget too little).
    const notedFirst = org && otherType ? owedStore.addNoted(org, { serviceTypeId, plans }) : [];
    if (!notedFirst) {
      // A note that may have been written though it couldn't be read back: the service is still watched, so kept (once
      // watch.json holds the list with it), never a stop left owed that a later change of Settings would finish.
      // (Only when the stored list holds it now, read strictly: one shown but never stored stays owed.)
      if (org) {
        const stillThere = () => alsoOrg.current === org && (readWatched(strictStore, org)?.list ?? []).some(x => x.serviceTypeId === serviceTypeId)
          && onScreen(org).some(x => x.serviceTypeId === serviceTypeId);
        const keepIfThere = () => { try { if (stillThere()) keepInLine(org, serviceTypeId, ALSO_KEY, stillThere); } catch { /* as it was */ } };
        keepIfThere();
        // Once more a moment later, for a list that couldn't be read just now (nothing else of this church is touched).
        setTimeout(keepIfThere, 2_000);
      }
      setStopRefused(refused); return refused;
    }
    stoppingNow.current = serviceTypeId; stoppingOrg.current = org; stopDeleted.current = false; setStopping(serviceTypeId);
    try {
      // It stops being read first, at once (a round under way reads only what is watched; one already reading it hands
      // back the copy native saves, which is deleted again: onAlsoDropped), then its saved checks go.
      const without = (list: AlsoWatched[]) => removeService(list, serviceTypeId).list;
      alsoNow.current.also = without(alsoNow.current.also);
      current.current = { ...current.current, also: current.current.also.filter(p => p.serviceTypeId !== serviceTypeId) };
      setAlso(without);
      let forgotten: string[] = newestPlans([...plans, ...notedFirst]);
      let fresh = true;
      if (org && (plans.length || otherType)) {
        // On a phone, the list without it reaches watch.json first: a check while Ozzie is closed that gets the turn
        // after the delete reads that list again and leaves the service alone (closed_run.rs), and native deletes
        // nothing while watch.json still lists it. On the Mac this waits for nothing.
        // Chosen meanwhile as Settings' own service (its picker stays open while this waits): its saved checks and
        // decisions are that service's now, so nothing more of it is deleted.
        // Half-typed (its plan not given yet) it isn't watched, by native either: it is stopped as asked.
        const chosenFirst = () => settingsService(org) === gone.serviceTypeId;
        // Its note isn't kept here (a number typed by hand passes through the old plan, and looks chosen): a read of it that comes back
        // while Settings still watches it keeps it; Settings moving on first lets this stop finish at its next try.
        // Or its note kept meanwhile (a read of it came back while Settings watched it): it stays kept, nothing more goes.
        // (A note it can't read counts as kept: nothing more goes.)
        const keptNow = () => { const n = owedStore.get(org).find(o => o.serviceTypeId === serviceTypeId); return otherType && (!n || n.kept === true); };
        const asFirst = () => chosenFirst() || keptNow();
        // Another church came in meanwhile: what this church's Settings read is no longer known here, so nothing more is
        // done now; it stays owed, finished the next time this church is on screen.
        const left = () => alsoOrg.current !== org;
        try {
          // A list that didn't take the change (this device kept nothing), or couldn't be read just now (nothing written over
          // it): it would be watched again at the next start.
          if (!removeWatched(strictStore, org, serviceTypeId)) throw new Error("not written");
          // And every plan its saved checks are of, noted before any goes, so a delete cut short still forgets all their
          // decisions. Not known (a file it couldn't read) or not noted: refused, as the delete would be.
          if (otherType) {
            // Never a plan what is watched reads (a saved check whose ids were typed to disagree could name one).
            const listed = await sundaySource.serviceRecordingPlans(org, gone.serviceTypeId, plans);
            if (left()) return null;
            const inUse = plansInUse(org);
            const found = listed.filter(p => !inUse.has(p));
            if (asFirst()) return null;
            // Only to its stop still owed (kept meanwhile: refused, and it stays kept).
            const noted = owedStore.addNoted(org, { serviceTypeId, plans: found }, true);
            if (!noted) throw new Error("not noted");
            forgotten = newestPlans([...forgotten, ...found, ...noted]);
          }
          await whenWritten();
          if (left()) return null;
          if (asFirst()) return null;
          // Native told what is watched now, last thing before the delete (it leaves alone one chosen while it waits).
          await tellWatching(org);
          if (left()) return null;
          if (asFirst()) return null;
          // The plans remembered here first, then the others noted (native finds those by their service type anyway,
          // and never takes a file whose start says it is another service's).
          // (Never Settings' own service type, whose checks stay: nothing goes. Not reached: the list never holds it.)
          if (!otherType) return null;
          const used = plansInUse(org);
          const named = [...plans, ...forgotten.filter(p => !plans.includes(p))].filter(p => !used.has(p));
          const went = await deleteService(org, gone.serviceTypeId, named, () => left() || asFirst() ? null : plansInUse(org));
          stopDeleted.current = true;
          // Told again at once (a word built just before the delete answered may still name it).
          if (!left()) void tellWatching(org).catch(() => undefined);
          // Settings' own by the time its delete ran: what it has now is kept, its decisions included.
          if (asFirst()) { current.current.refreshRecordings(); return null; }
          if (left()) return null;
          forgotten = newestPlans([...forgotten, ...went]).filter(p => !used.has(p));
        } catch (error) {
          // Some of its files may have gone before native stopped (watched again meanwhile): shown as they are now.
          current.current.refreshRecordings();
          // Refused after its saved checks went (more plans named than one call takes): stopped, and owed for the rest.
          if (error instanceof LaterBatch) return null;
          // Another church came in while it waited: what is on screen is that church's, and stays as it is. The stop
          // stays owed, and is finished the next time that church is on screen.
          if (alsoOrg.current !== org) return null;
          // Chosen as Settings' own meanwhile (native left it alone): nothing of it goes now (a read of it keeps its note).
          if (asFirst()) return null;
          // Named in Settings but half-typed: not put back (the list lets go of Settings' own service), and not kept: it
          // stays owed, finished at its next try unless Settings by then watches it.
          if (current.current.settings.organization === org && current.current.settings.serviceTypeId === serviceTypeId) return null;
          // Watched again, its note kept with every plan found (the next Stop watching forgets them all, even those whose
          // files went already). Not written back (no room, or this device keeps nothing): it stays stopped and owed.
          const back = putBackWatched(strictStore, org, gone);
          // Not read back: taken off the list kept here again, as the page shows it (best effort: one the list still
          // holds is watched, and stays owed; a later list written from the page's lets go of it).
          if (otherType && !back) { removeWatched(strictStore, org, serviceTypeId); return null; }
          // Kept once watch.json holds the list with it (on a phone, once that write is answered).
          if (back) keepInLine(org, serviceTypeId, ALSO_KEY, () => alsoStore.get(org).some(x => x.serviceTypeId === serviceTypeId)
            && onScreen(org).some(x => x.serviceTypeId === serviceTypeId));
          setAlso(list => list.some(s => s.serviceTypeId === serviceTypeId) ? list : [...list, gone]);
          setStopRefused(refused);
          return refused;
        }
        // On a phone, what watch.json holds now is taken first (a check while Ozzie is closed may have written what
        // Keeping watch remembers of it meanwhile), so the forget below forgets that too; not read, or not all taken:
        // it stays owed.
        fresh = await refreshDeviceStorage();
        if (asFirst()) { current.current.refreshRecordings(); return null; }
        if (left()) return null;
      }
      // Forgotten before its note goes (Ozzie stopped in between: the next start forgets them again), never what is
      // watched now (Settings may have moved on to another plan meanwhile).
      // A failure here (or what is in use unreadable) leaves it owed: the next try forgets them again (its files as they are now).
      let dropped: string[];
      try {
        const inUse = plansInUse(org);
        dropped = forgotten.filter(p => !inUse.has(p));
        forgetStopped(org, serviceTypeId, dropped);
        // A write of those the file didn't take before (a forget with nothing left to change sends no write of it) goes
        // again, as the forget left it (one the forget wrote just now is on its way already).
        resendOutOfLine(forgetKeys(org, dropped));
      } catch { current.current.refreshRecordings(); return null; }
      // On a phone its note goes only once watch.json holds every key the forget touches as the page does (a quit before
      // then would bring them back), with Settings and the list in step, and none of those decisions came back meanwhile.
      await whenWritten();
      if (!fresh || !inLine([SETTINGS, ALSO_KEY, ...forgetKeys(org, dropped)]) || decisionsBack(org, serviceTypeId, dropped)) { current.current.refreshRecordings(); return null; }
      if (org) owedStore.drop(org, serviceTypeId);
      // The church on screen now (another may have come in while it waited).
      current.current.refreshRecordings();
      return null;
    } finally {
      stoppingNow.current = null; stoppingOrg.current = null; stopDeleted.current = false; setStopping(null);
      // Native told again now it is over (a word sent while something couldn't be read named it as watched), while its
      // church is on screen (another's Settings and list aren't known here: its own tell comes when it is back).
      if (org && alsoOrg.current === org) void tellWatching(org).catch(() => undefined);
      // An owed one that stood aside while this ran (another church came in meanwhile, or this one) goes now.
      void finishOwed();
    }
  };
  // A Stop watching not finished (Ozzie quit while it waited, or another church came in): once its church is on screen,
  // its saved checks are deleted then, unless it is watched again (its note is then kept for its next Stop watching). A
  // refusal leaves it owed for the next time. One at a time, as a Stop watching (nothing added or stopped meanwhile);
  // the church on screen changed meanwhile, that church's owed ones next.
  const owedRunning = useRef(false);
  const finishOwed = async () => {
    if (owedRunning.current) return;
    owedRunning.current = true;
    try {
      for (let church = alsoOrg.current; church && !current.current.fictional; ) {
        // The example opened, or another church came in: the rest wait for the next time.
        const away = () => alsoOrg.current !== church || current.current.fictional;
        // Read afresh at each step (a check that comes back meanwhile may keep it).
        const note = (id: string) => owedStore.get(church).find(n => n.serviceTypeId === id);
        // Left as it is: no longer owed, or kept, or watched. On the list kept here and on screen, its note is kept for its
        // next Stop watching; otherwise watched (Settings', or on screen or stored only), nothing of it goes now but it
        // stays owed (a read of it that comes back keeps it).
        const leave = (id: string) => {
          const n = note(id);
          if (!n || n.kept) return true;
          // Kept only for the list kept here that the page shows too (a stop whose list write is still on its way, or
          // couldn't be put back, isn't shown): Settings' service is kept by a read of it that comes back (a number typed
          // by hand passes through the old plan, and looks chosen), and is left alone meanwhile.
          // (On a phone, once watch.json holds that list: until then left alone, still owed.)
          if (alsoStore.get(church).some(s => s.serviceTypeId === id) && onScreen(church).some(s => s.serviceTypeId === id)) { if (inLine([ALSO_KEY])) owedStore.keep(church, id); return true; }
          return watchingNow(church).has(id);
        };
        for (const { serviceTypeId: id } of owedStore.get(church)) {
          if (away() || stoppingNow.current) break;
          if (leave(id)) continue;
          // On a phone whose watch.json isn't in step yet, its forget would fail: not tried until it is (once what is on its
          // way has been answered: a start or a church coming in writes Settings just before this).
          if (!inLine([SETTINGS, ALSO_KEY])) {
            await whenWritten();
            if (away() || stoppingNow.current || !inLine([SETTINGS, ALSO_KEY])) break;
          }
          stoppingNow.current = id; stoppingOrg.current = church; stopDeleted.current = false; setStopping(id);
          try {
            await whenWritten();
            if (away()) break;
            if (leave(id)) continue;
            // Every plan its saved checks are of, noted before any goes, as a Stop watching does.
            const found = await sundaySource.serviceRecordingPlans(church, id, (note(id)?.plans ?? []).slice(0, MAX_PLANS));
            // Asked again after each wait, up to the delete; native is told what is watched now, and leaves alone one
            // chosen while its delete waits for a check.
            if (away()) break;
            if (leave(id)) continue;
            const inUse = plansInUse(church);
            // Every plan it is noted with, as read back with the note (a read that fails then: tried again later).
            const noted = owedStore.addNoted(church, { serviceTypeId: id, plans: found.filter(p => !inUse.has(p)) }, true);
            if (!noted) continue;
            const plans = noted.filter(p => !inUse.has(p));
            await tellWatching(church);
            if (away()) break;
            if (leave(id)) continue;
            // What is watched now, as removeAlso asks it after its own tell.
            const used = plansInUse(church);
            const went = await deleteService(church, id, plans.filter(p => !used.has(p)), () => away() || leave(id) ? null : plansInUse(church));
            stopDeleted.current = true;
            if (!away()) void tellWatching(church).catch(() => undefined);
            // On a phone, what watch.json holds now first, as removeAlso (not read, or not all taken: it stays owed).
            const fresh = await refreshDeviceStorage();
            // Another church came in meanwhile: still owed, forgotten the next time (its Settings aren't known now).
            if (away()) break;
            if (leave(id)) { current.current.refreshRecordings(); continue; }
            // Forgotten before its note goes, never what is watched now or was just before the delete.
            const keep = plansInUse(church);
            const dropped = newestPlans([...plans, ...went]).filter(p => !keep.has(p) && !inUse.has(p) && !used.has(p));
            forgetStopped(church, id, dropped);
            resendOutOfLine(forgetKeys(church, dropped));
            // On a phone, once watch.json holds every key the forget touches, as removeAlso.
            await whenWritten();
            if (!fresh || !inLine([SETTINGS, ALSO_KEY, ...forgetKeys(church, dropped)]) || decisionsBack(church, id, dropped)) { current.current.refreshRecordings(); continue; }
            owedStore.drop(church, id);
            current.current.refreshRecordings();
          } catch {
            // Still owed: tried again later (the next time this church is on screen, or within half an hour). Some of its
            // files may have gone before native stopped: shown as they are now.
            current.current.refreshRecordings();
          }
          finally { stoppingNow.current = null; stoppingOrg.current = null; stopDeleted.current = false; setStopping(null); if (alsoOrg.current === church) void tellWatching(church).catch(() => undefined); }
        }
        if (alsoOrg.current === church) break;
        church = alsoOrg.current;
      }
    } finally { owedRunning.current = false; }
  };
  // Once per church on screen (and when the example is put away), not on every render; and every half hour while Ozzie
  // is open, so one refused (a check under way, a file busy) isn't left for weeks on a Mac that stays open.
  useEffect(() => { void finishOwed(); }, [org, fictional]);
  useEffect(() => { if (org) tellWatching(org).catch(() => undefined); }, [org, settings.organization, settings.serviceTypeId, settings.planId, alsoKept]);
  useEffect(() => { const t = setInterval(() => { void finishOwed(); }, 30 * 60_000); return () => clearInterval(t); }, []);
  // Which services Ozzie watches, with Watch another service: on Settings and at the end of the Services page, once a
  // first service is watched (first run chooses that one, as before).
  // Its list of services is read once the connection is checked (issue 72).
  const pcWatch = !offPc && !fictional && org && configured ? <WatchedServices mainName={firstName} mainTypeId={settings.serviceTypeId} also={also}
    connected={connected && status?.state === "connected"} zone={zoneKnown()} pick={() => onboarding.pickService()} onAdd={addAlso} onRemove={removeAlso} refused={stopRefused} clearRefused={() => setStopRefused(null)} stopping={stopping !== null}
    // Kept for the plan Settings watch when the list comes back (it may have moved on meanwhile), only while that is still
    // the same service and its name isn't known (review of polish 3, L3).
    onMainName={(name, typeId) => {
      const s = current.current.settings;
      if (s.serviceTypeId !== typeId || nameOf(typeId)) return;
      keepName(s.planId, name, typeId);
    }} /> : null;
  const focusFor = (planId: string) => { const f = sundayFocus ? fromPartKey(sundayFocus) : null; return f && f.plan_id === planId ? f.key : null; };
  // Each other service's part: its latest check (or that none is read yet), its own decisions, its own problem or wait,
  // and its own rooms and group meetings (the church's follow-ups are the first service's). Its notes' "Looks good — I'll
  // send it" marks are its own plan's (asked.ts), and its AI look reads its own check alone (whoCouldHelpIn).
  // Each watched service's Planning Center name by its service type, for What happened's lines (review of write-back-050, L6).
  const serviceNamesById: Readonly<Record<string, string>> = Object.fromEntries([[settings.serviceTypeId, firstName], ...also.map(x => [x.serviceTypeId, x.name] as const)]
    .filter((e): e is [string, string] => Boolean(e[1])));
  // A change's slot for one service's part of the Services page (owner decision 2026-11-21: any Planning Center service
  // watched): only for a live check of the church in use, on that service's own plan, with its name and zone for the
  // confirmation. What came back from a change shows on its own plan's part.
  const mainLive = Boolean(liveBrief && capture?.kind === "live" && capture.organization === org && !offPc);
  // The check on screen can still be another service's just after the person picks one in Settings: no change is offered
  // until it is of the service Settings names, whose name and number the confirmation says (safety review round 5, H1).
  const mainMatches = capture?.plan_id === settings.planId && capture.service_type_id === settings.serviceTypeId;
  const alsoLive = (p: (typeof alsoParts)[number] | undefined) => Boolean(p && p.capture.kind === "live" && p.brief.mode === "live");
  const mainDate = brief?.plan.date ?? planDate(watchedDay.get(settings.planId)?.sort_date ?? null);
  const otherServices = servicesShown ? also.map(s => {
    const p = alsoParts.find(x => x.service.serviceTypeId === s.serviceTypeId);
    return { s, p, date: p?.brief.plan.date ?? planDate(s.sort_date) };
  }) : [];
  const watched = inDateOrder([{ id: settings.serviceTypeId, name: mainName, date: mainDate },
    ...otherServices.map(({ s, date }) => ({ id: s.serviceTypeId, name: s.name, date }))]);
  const changeSlot = (check: SundayBrief, plan: string, serviceTypeId: string, name: string | null): SundayChanges | null => changesOn
    ? sundayChanges({ control: changes, zone: check.time_zone, openPc: openInPlanningCenter, people: peopleOk, plan, serviceTypeId,
      service: name, watched, resultsHere: planOf => planOf === plan,
      roles: check.findings.flatMap(f => f.kind === "needs-people" && f.position ? [{ team: f.position.team_id, name: f.position.name }] : []) }) : null;
  const changesOnSunday = mainLive && mainMatches && liveBrief ? changeSlot(liveBrief, liveBrief.plan.id, settings.serviceTypeId, mainName) : null;
  // Plans whose part shows a live check now. A result on any other plan (the service moved on, stopped being watched, or its
  // part shows a saved check) is shown above the parts, so its "Take … off again" stays reachable while Ozzie is open
  // (review of write-back-050, L5).
  const liveSlotPlans = [...(mainLive && mainMatches && liveBrief ? [liveBrief.plan.id] : []), ...(servicesShown ? alsoParts.filter(alsoLive).map(p => p.capture.plan_id) : [])];
  const resultsElsewhere = changesOn && changes.results.some(r => !liveSlotPlans.includes(r.plan))
    ? <div className="col change-elsewhere"><ChangeResults slot={{ control: changes, zone: brief?.time_zone ?? null, openPc: openInPlanningCenter, people: peopleOk,
      plan: "", serviceTypeId: "", service: null, resultsHere: planOf => !liveSlotPlans.includes(planOf) }} /></div> : null;
  // The service whose part shows a day's rooms (services-merge.ts otherOperations `roomsWith`), by its name.
  const roomsHolder = (at: number | null | undefined): string | null => at === null || at === undefined ? null
    : at === 0 ? mainName ?? "your first service" : alsoParts[at - 1]?.service.name ?? SERVICE_UNNAMED;
  const otherParts = otherServices.map(({ s, p, date }) => {
    const ops = p ? alsoOps.find(x => x.plan_id === p.capture.plan_id) : undefined;
    const words = p?.brief.day ?? dayWords({ sort_date: s.sort_date, times: s.times }, s.zone);
    const key = p ? decisionsStorageKey(p.brief.mode, p.capture.organization, p.capture.plan_id) : null;
    const decided = key ? alsoDecisions[key] ?? [] : [];
    return { key: `service:${s.serviceTypeId}`, label: s.name, date, dayText: words.date, node: <DayProvider value={words}>
      <SundayPage brief={p?.brief ?? null} names={p?.capture.names ?? {}} busy={busy} problem={alsoProblems[s.planId] ?? ""} sender="" connected={connected} configured
        hasRecording={false} canReword={modelReady} decisions={decided} onDecisions={next => { if (key) { setAlsoDecisions(key, next); pruneDecisions(); } }} operations={ops?.operations ?? null}
        onCheck={() => { void check(); }} onRecording={() => undefined} onExample={showExample} feedback={feedback} onSettings={() => setPage("connection")}
        people={{ granted: operationsGranted(status), onAdd: () => setPage("connection") }} asked={p ? askedSlotFor(p.brief, askedLinesFor(p.brief, p.capture.names, p.capture.organization), p.capture.organization) : null}
        passed={Boolean(p && !alsoCounted.includes(p))} whoCouldHelp={p ? whoCouldHelpIn(p, decided) : undefined} focus={focusFor(s.planId)} onFocused={() => setSundayFocus(null)}
        openInPlanningCenter={openInPlanningCenter} pane={mainRef} part={{ name: s.name, waiting: alsoStates.some(a => a.service.serviceTypeId === s.serviceTypeId && isWaiting(a.state)) ? waitingText(s.name) : null, opsWith: mainName ?? "your first service",
          roomsWith: roomsHolder(ops?.roomsWith) }}
        changes={p && alsoLive(p) ? changeSlot(p.brief, p.capture.plan_id, s.serviceTypeId, s.name) : null} />
    </DayProvider> };
  });
  // Today says every service's "Looks good — I'll send it" marks; with several services read, each role with its own service
  // ("Greeter (Youth Night)") and each other service's under keys of its own (services-merge.ts partKey), so two services'
  // marks for a role of the same name read apart. With one service, exactly as before.
  const todayAsked: readonly AskedLine[] = others.length && !offPc ? [
    ...askedLinesFor(fictional || !mainCounts ? null : brief, shownNames ?? {}, askedChurch, mainName),
    ...alsoCounted.flatMap(p => askedLinesFor(p.brief, p.capture.names, p.capture.organization, p.service.name).map(l => ({ ...l, key: partKey(p.capture.plan_id, l.key) }))),
  ] : mainPassed ? [] : askedLines;
  /** The Services page: the one service's page as always, or, with more than one watched, every service in date order. */
  // Settings' own changes on a phone: a service or plan chosen there is the person's, so the phone no longer keeps it as
  // one Ozzie picked itself (review round 3). A Mac's Settings are given setSettings, as before.
  const settingsChosen = (next: Settings) => {
    if (next.serviceTypeId !== settings.serviceTypeId || next.planId !== settings.planId) pickedService.forget();
    setSettings(next);
  };
  // A phone reads the soonest service itself, on Today (openSetup), unless Ozzie couldn't read every service and so asks:
  // the Services page then promises no choice, as the Finish item doesn't (review round 2, M2).
  const readsSoonest = phoneStart && !offPc && serviceLook !== "several";
  const servicesPage = (main: ReactNode): ReactNode => !servicesShown ? main
    : <ServicesPage line={acrossLine} controls={<PageControls brief={harnessBrief ?? brief} busy={busy} connected={connected} configured={configured} hasRecording={Boolean(latest)}
        onCheck={() => { void check(); }} onRecording={() => { if (latest) void act(() => sundaySource.loadRecording(org, latest.path_id)); }} onExample={showExample}
        checking={(checkingSaved && !connected) || checkingNext} stuck={checkStuck ? checkConnection : null} adding={addingAccess || reconnecting} onSetUp={() => openSetup()} readsSoonest={readsSoonest}
        onSettings={() => setPage("connection")} problem={problem} refused={refused} summary={acrossLine ?? undefined} />}
      parts={[{ key: "main", label: mainName, date: mainDate, dayText: day.date, node: main }, ...otherParts]} watch={pcWatch} />;
  // Every job this Mac keeps that hasn't ended (the runner's whole list, those waiting unshown included) with its church,
  // and the Planning Center church in Settings, for the switch questions' own words: each counts only the ones it asks about.
  const jobsAtStake = { jobs: runner.jobs(), returning: org || null };
  // The church's own system's words, as every page reads them.
  const pageWords = onSystem || onGenesis ? words : nothingChosen && !fictional ? NOT_CHOSEN : systemWords(null);

  // ---- A phone's frame (owner decision 2026-12-09, phone-native design; phone-shell.tsx, phone-sheet.tsx) ----
  // Four tabs in place of the sidebar, More for the other pages, and a finding from Today's rows as a sheet. The Mac's
  // sidebar and pages are unchanged and never draw any of it.
  const phone = onPhone();
  useEffect(() => (phone ? keepFieldInSight(window) : undefined), [phone]);
  /**
   * A row's finding, by its key on Today: the first service's, or another service's by its part key (services-merge.ts),
   * with that service's names, decisions and "Looks good — I'll send it" marks. A hidden finding can explain
   * why a row disappeared, but only an open finding can start or resume a sheet.
   */
  const sheetFor = (key: string) => {
    const part = fromPartKey(key);
    const p = part && alsoParts.find(x => x.capture.plan_id === part.plan_id);
    const currentBrief = part ? p?.brief : brief;
    if (!currentBrief) return null;
    const localKey = part ? part.key : key;
    const decided = p ? alsoDecisions[decisionsStorageKey(p.brief.mode, p.capture.organization, p.capture.plan_id)] ?? [] : decisions;
    const openItem = (check: SundayBrief) => applyDecisions(check, decided).items.find(i => i.finding.key === localKey && i.state !== "resolved");
    const item = openItem(currentBrief);
    // An expired check can't tell us why Today no longer lists the finding.
    const hidden = currentBrief.stale ? undefined : currentBrief.hidden?.find(h => h.finding.key === localKey);
    const names = p ? p.capture.names : shownNames ?? {};
    const open = item && { item, brief: currentBrief, names, people: !!p || !onSystem,
      asked: fictional ? null : p ? askedSlotFor(p.brief, askedLinesFor(p.brief, names, p.capture.organization), p.capture.organization) : askedSlot };
    // A stop takes precedence over a correction. Check what Undo would reveal using this check's facts.
    const soleStop = ({ entriesAfterUndo }: ReturnType<typeof useFeedback>) => {
      if (hidden?.entry.type !== "stop") return null;
      const remaining = entriesAfterUndo(hidden.entry);
      if (!remaining) return null;
      const { shown } = applyFeedback([...currentBrief.findings, ...currentBrief.hidden!.map(h => h.finding)], f => briefTarget(f, currentBrief.plan.id, currentBrief.plan.dates), remaining);
      return shown.includes(hidden.finding) && openItem({ ...currentBrief, findings: shown }) ? hidden.entry : null;
    };
    return { open, soleStop };
  };
  // A saved check and a live one belong to the same church. Losing access closes the current
  // sheet, but the person can still open a fresh sheet on the saved check while signed out.
  const accessLost = !fictional && !offPc && (status?.state === "disconnected" || needsSignIn(status));
  type SheetRow = NonNullable<ReturnType<typeof sheetFor>>;
  type Draft = { sheet: NonNullable<SheetRow["open"]>; facts: string };
  type Selection = { key: string; church: string | null; offline: boolean; draft?: Draft | null };
  const [selection, setSelection] = useState<Selection | null>(null);
  const sheetKey = selection?.key ?? null;
  // The church a sheet was opened for: the same while the first service's check comes or goes (it has moved on), so a sheet
  // of another service's row, and words being written in any, stay.
  const sheetChurch = mainSkipChurch ?? (!offPc && !fictional && org ? skipChurch("live", org) : null);
  const active = phone && page === "today" && !showSetup && selection?.church === sheetChurch && (!accessLost || selection.offline);
  const row = active && sheetKey ? sheetFor(sheetKey) : null;
  const openSheet = row?.open;
  const draft = active ? selection?.draft : null;
  // A role can have the same key with a different number needed. Compare the same facts as Skip it, plus the
  // day and the names on the note's To list. Only matching facts can resume a draft.
  const sheetFacts = openSheet && JSON.stringify([
    openSheet.brief.plan.date, openSheet.brief.plan.dates, openSheet.brief.time_zone,
    skipPrint(openSheet.item.finding, openSheet.brief.plan.id),
    recipientsFor(openSheet.item, openSheet.names).map(r => JSON.stringify([r.key, r.name])).sort(),
  ]);
  const keepDraft = draft && (!openSheet || draft.facts !== sheetFacts);
  const sheet = keepDraft ? draft.sheet : openSheet;
  // Each close of a finding's sheet that Today's row-or-heading lookup should see (closeSheet below).
  const [skipBack, setSkipBack] = useState<{ key: string; n: number } | null>(null);
  // A sheet that closes by itself on Today (its finding settled with nothing being written) is counted for Today's lookup
  // too: its row is gone with it. Not one closed by another church's check, lost access or another page, which aren't
  // about its row. Today does nothing while what had the keyboard is still on the page.
  if (selection && !sheet) {
    if (active) setSkipBack(b => ({ key: selection.key, n: (b?.n ?? 0) + 1 }));
    setSelection(null);
  }
  else if (selection?.offline && !accessLost) setSelection({ ...selection, offline: false });

  // "This isn't right" from a sheet: its "Got it…" with Undo, in the sheet while it is open, then on Today.
  const sheetFeedback = useFeedback(feedback, sheet?.names ?? shownNames ?? {}, sheetChurch);
  const sheetGone = !keepDraft ? false : openSheet ? "changed" : row?.soleStop(sheetFeedback) ?? "gone";
  /** A row on a phone's Today: its finding as a sheet, else the Services page at its card, as the Mac's Today opens it. */
  const openFinding = (key: string) => { if (sheetFor(key)?.open) setSelection({ key, church: sheetChurch, offline: accessLost }); else { setSundayFocus(key); setPage("sunday"); } };
  /** A row's finding as a skip is kept: its church, its own service's check, and its key there (Today's part key undone). */
  const skipFor = (key: string) => {
    const part = fromPartKey(key);
    if (part) {
      const p = alsoParts.find(x => x.capture.plan_id === part.plan_id);
      return p ? { church: partSkipChurch(p), brief: p.brief, key: part.key } : null;
    }
    return brief && mainSkipChurch ? { church: mainSkipChurch, brief, key } : null;
  };
  const undoSkip = (key: string) => {
    const s = skipFor(key);
    if (s) setSkips(skipStore.undo({ church: s.church, plan_id: s.brief.plan.id, key: s.key }, s.brief.findings.find(f => f.key === s.key)));
  };
  // Each "Skip it" counted, so Today's keyboard goes to its Skipped line once the sheet has closed.
  const [skipLanded, setSkipLanded] = useState(0);
  // A close by ×, Back, the dimmed page or a save that hides it is counted for Today's row-or-heading lookup, used when
  // the sheet can't give the keyboard back: the row it was opened from was hidden and drawn again while the sheet was
  // open (a save, Undo, or the finding back with changed facts), so the opener is gone.
  const closeSheet = () => {
    if (sheetKey) setSkipBack(b => ({ key: sheetKey, n: (b?.n ?? 0) + 1 }));
    setSelection(null);
  };
  const todaySkips: PhoneSkips | null = phone ? { keys: skippedNow, undo: undoSkip, landed: skipLanded, back: skipBack } : null;
  /** The sheet's "Skip it" and Undo; none where no skip can be kept for the finding (no church known for it, or its plan's days are past). */
  const sheetSkip = (key: string) => {
    const s = skipFor(key);
    const finding = s?.brief.findings.find(f => f.key === s.key);
    const can = s && finding ? skipOf(s.church, s.brief, finding, new Date().toISOString()) : null;
    if (!s || !finding || !can || !skipStore.takes(can)) return null;
    return {
      skipped: skippedNow.has(key),
      onSkip: () => {
        const made = skipOf(s.church, s.brief, finding, new Date().toISOString());
        if (made) { setSkips(skipStore.add(made, finding)); setSkipLanded(n => n + 1); }
        setSelection(null);
      },
      onUndo: () => undoSkip(key),
    };
  };
  // Today's tab counts only what isn't skipped: the things to decide, less the open ones skipped on this phone.
  const skippedDecisions = useMemo(() => skippedNow.size && harnessBrief ? applyDecisions(harnessBrief, harnessDecisions).items
    .filter(i => i.state !== "resolved" && i.finding.tone === "decision" && skippedNow.has(i.finding.key)).length : 0, [skippedNow, harnessBrief, harnessDecisions]);
  const todayBadge = Math.max(0, sundayBadge - (sundayBadge ? skippedDecisions : 0));

  // ---- Find in Ozzie (owner decision 2026-11-24): ⌘K, Find… in the menu bar's Edit menu, and Find in the sidebar ----
  // It finds what these pages hold now, for the church in use (or only the example's, while it is on), and goes there. The
  // only words that leave it are those the person sends with its Ask row, through Ask's own steps (find-box.tsx).
  const find = useFindOpener(!quitAsk);
  useEffect(() => { if (find.open) setMenu(false); }, [find.open]);
  // "Quit Ozzie?" takes the keyboard: Find gives way to it at once (below) and stays closed.
  useEffect(() => { if (quitAsk) find.close(); }, [quitAsk]);
  // While Find is open the sidebar and the page are inert, set here with Ask's own reason, so each has one owner: Ask
  // coming over the page or going back beside it while Find is open, or Find closing, never frees what the other holds.
  const findShown = find.open && !quitAsk;
  // Called after every effect above, so where Find went has the keyboard last.
  const foundFocus = useFoundFocus(mainRef);
  const handedCount = useRef(0);
  const [handed, setHanded] = useState<{ id: number; text: string } | null>(null);
  const handToAsk = (text: string) => { setMenu(false); setAskOpen(true); handedCount.current += 1; setHanded({ id: handedCount.current, text }); };
  const findInput = (): FindInput => ({
    words, pages: navFor(day), settingUp: setupEntry ? SETTING_UP : null,
    settings: settingsSections().filter(s => s.id !== "updates-title" || updateState.view)
      .map(s => ({ id: s.id, label: s.id === "pco-title" && (onSystem || onGenesis || nothingChosen) ? `${pageWords.name} and which service Ozzie watches` : s.label })),
    rules: rulesHeadings({ other: offPc, systemName: words.name, leads: day.kind === "weekday" ? `${day.day} leads` : "Scheduled leads", told: feedbackEntries.length > 0,
      procedures: !offPc && Boolean(orderedProcedures?.length) }),
    procedures: offPc ? [] : (orderedProcedures ?? []).map(p => ({ id: p.id, title: procedureTitle(p.title, countedDay) ?? p.title })),
    example: fictional,
    // The church's own lists by their names and the people's names in them (owner decision 2026-11-24, item 3); Find hands
    // them nowhere else.
    lists: listsForFind(sourcesState),
    // Each watched service as its part of the Services page shows it: the church on another system's own check (or its
    // example), else Planning Center's check on screen and the other services read with it. Nothing on Genesis.
    services: onGenesis || (!brief && !servicesShown) || (onSystem && !brief) ? [] : onSystem && brief
      ? [{ name: null, brief, decisions, operations: null, names: shownNames ?? {}, capture: systemShownCapture, key: (k: string) => k }]
      // (The first service's own check absent, being read or not read, the others' are found all the same.)
      : [...(brief ? [{ name: servicesShown ? mainName : null, brief, decisions, operations, names: capture?.names ?? {}, capture, key: (k: string) => k }] : []),
        ...(servicesShown ? alsoParts.map((p, i) => ({ name: p.service.name, brief: p.brief, operations: alsoOps[i]?.operations ?? null, names: p.capture.names, capture: p.capture,
          decisions: alsoDecisions[decisionsStorageKey(p.brief.mode, p.capture.organization, p.capture.plan_id)] ?? [], key: (k: string) => partKey(p.capture.plan_id, k) })) : [])],
    genesis: onGenesis && genesisShown.capture && genesisShown.view ? { capture: genesisShown.capture, view: genesisShown.view } : null,
    openCards,
    can: { check: !fictional && (onGenesis ? Boolean(sys.state.genesis?.zone) : onSystem ? systemConnected && systemConfigured : connected && configured), ask: askShown, checkSetup: true },
  });
  // The Ask row: Ask with AI, on Genesis answered on this Mac, or the way to set up AI first; none while Ask isn't shown.
  const askRow: AskRow = !askShown ? null : onGenesis ? "here" : modelReady ? "ai" : "needs-ai";
  /** Goes to a page as the sidebar does, out from over the page anything that would hide it. */
  const goTo = (to: Page) => { setMenu(false); if (showSetup) setSetup(null); setAiChoosing(false); setChecking(false); setFocusProcedure(null); if (askCovers) closeAsk(); setSelection(null); setPage(to); };
  // Android's Back (issue 76; back-button.ts): first what is open, the one opened last first (these, and the sheets,
  // questions and Find that hold their own); then the page shown before; then Today; and on Today with nothing open,
  // Android's own Back. Only Android has the button: on a Mac or an iPhone nothing listens for it.
  useBackCloses(menu, () => setMenu(false));
  useBackCloses(askOpen, closeAsk);
  useBackCloses(!showSetup && aiChoosing, () => setAiChoosing(false));
  useBackCloses(!showSetup && !aiChoosing && checking, () => setChecking(false));
  // The sidebar's pages leave setup at any step, and so does Back, unless setup is where Ozzie started (setupAtLaunch).
  useBackCloses(showSetup && !setupAtLaunch, () => { if (page === "more") landing.backTo(moreRowId("setup")); setSetup(null); }); // Opened from More: back to its row.
  // The pages Back goes through, and the page Back counts from. Both are refs as well as drawn, so two quick presses
  // before the next draw go back two pages and lose none (re-review L4): a press moves `shownPage` at once, and a page
  // change that Back made is then not remembered as a page to go back to.
  const [pageHistory, setPageHistory] = useState<readonly Page[]>([]);
  const historyNow = useRef<readonly Page[]>([]);
  const shownPage = useRef<Page>(page);
  const setHistory = (h: readonly Page[]) => { historyNow.current = h; setPageHistory(h); };
  useEffect(() => {
    if (page === shownPage.current) return;
    setHistory(remember(historyNow.current, shownPage.current));
    shownPage.current = page;
  }, [page]);
  const backOpen = useOpenCount();
  // A phone's way back to More from a page under it (More's tab, the page's ‹ More, Back): as Back goes, so Back then
  // doesn't return to the page just left.
  const popTo = (to: Page) => { shownPage.current = to; setHistory(wentBackTo(historyNow.current, to)); goTo(to); };
  // ‹ More and Back from a page under it: the screen reader goes back to the row that page was opened from.
  const backToMore = () => { landing.backTo(moreRowId(shownPage.current)); popTo("more"); };
  const back = () => {
    const step = backStep<Page>({ open: openCount(), history: historyNow.current, page: shownPage.current, home: "today" });
    if (step.kind === "close") { closeTop(); return; }
    if (step.kind !== "page") return;
    // On a phone a page under More goes back to More first, as its ‹ More does, however it was reached.
    if (phone && shownPage.current !== "more" && tabOf(shownPage.current) === "more") { backToMore(); return; }
    shownPage.current = step.to;
    setHistory(wentBackTo(historyNow.current, step.to));
    goTo(step.to);
  };
  useBackButton(onAndroid(), backOpen > 0 || backStep<Page>({ open: 0, history: pageHistory, page, home: "today" }).kind !== "leave", back);
  // A phone's tabs: each goes to its page, More's from a page under it back to More's list.
  const onTab = (tab: PhoneTab) => { if (tab !== page || over) landing.stay(); if (tab === "more" && page !== "more" && tabOf(page) === "more" && !showSetup) popTo("more"); else goTo(tab); };
  const moreEntries = [...(setupEntry ? [{ id: "setup", label: SETTING_UP, icon: "check" }] : []),
    ...MORE_PAGES.map(id => navFor(day).find(n => n.id === id)!)];
  const openMore = (id: string) => { if (id === "setup") { setAiChoosing(false); setChecking(false); if (!showSetup) openSetup(setupAt ?? undefined); } else goTo(id as Page); };
  const isPage = (id: string): id is Page => navFor(day).some(n => n.id === id);
  const chooseFound = (t: FindTarget) => {
    find.close();
    switch (t.to) {
      case "page": if (isPage(t.page)) { goTo(t.page); foundFocus({ title: true }); } return;
      case "setup": setMenu(false); setAiChoosing(false); setChecking(false); if (!showSetup) openSetup(setupAt ?? undefined); return;
      case "settings": goTo("connection"); setSettingsAt(t.section); return;
      case "heading": if (isPage(t.page)) { goTo(t.page); foundFocus({ id: t.id }); } return;
      case "procedure": goTo("rules"); setFocusProcedure(t.id); foundFocus({ id: `procedure-${t.id}` }); return;
      // A list on Church lists, by its id alone.
      case "list": goTo("lists"); foundFocus({ source: t.id }); return;
      // The Services page moves to the card itself (sunday-page.tsx `focus`), another service's by its own key.
      case "card": goTo("sunday"); setSundayFocus(t.key); return;
      case "do":
        switch (t.action) {
          case "check": goTo("sunday"); foundFocus({ title: true }); if (onGenesis) void genesis.read("manual"); else if (onSystem) systemCheck(); else void check(); return;
          case "ask": setMenu(false); setAskOpen(true); return;
          case "ai": chooseAi(); return;
          case "bigger": case "smaller": void invoke("text_size_step", { step: t.action }).catch(() => undefined); return;
          // What Ozzie can do, answered by Ask on this Mac in fixed words (nothing is sent).
          case "how": handToAsk(HELP_CHIP); return;
          case "check-setup": setMenu(false); setFocusProcedure(null); if (showSetup) setSetup(null); setAiChoosing(false); setChecking(true); return;
        }
    }
  };
  // What Ozzie reads or changes, and that the names it reads stay here: the sidebar's foot on a Mac, More's on a phone.
  const promiseLine = staysOnPhone(changesShownOn ? onDevice(SIDEBAR_ON, SIDEBAR_ON_PHONE)
    : `${promise("readsShort", offPc ? "A" : BUILD_FORM)} The names Ozzie reads stay on ${thisDevice()}.`, "them");
  // A phone's Today names the church in use beside the date, once known (never the example's).
  // The church just connected, as first run names it (setup-flow.tsx): in the first answer's progress and "Not your church?".
  const firstChurch = status?.organization_name ? churchShort(status.organization, status.organization_name) : "your church";
  // "Not your church?" by its name on Today: while the first answer is there, and while connected with no first result
  // yet, whatever stopped it (nothing planned, a problem left with Not now; review of bfa50888, L2).
  // The hourly look asking Planning Center is off screen, as on a Mac: only a plan it found is read on Today.
  const quietLook = phoneRead.state.at === "finding" && phoneRead.state.by === "look";
  const notYoursShown = phoneStart && !fictional && connected && ((phoneRead.state.at !== "idle" && !quietLook) || !resultSeen);
  // A phone never set up sees only its welcome, the sheet and the wait for Planning Center: no tabs under them (review S3).
  const welcomeUp = phoneStart && showSetup && (setup === "first" || setup === "browser" || setup === "waiting") && !setUpBefore;
  // What is over the page is a page of its own here: closing it comes back to the page's title.
  const over = showSetup ? "setup" : aiChoosing ? "ai" : checking ? "checking" : "";
  const landing = usePageLanding(mainRef, `${page} ${over}${fictional ? " example" : ""}`, phone && !showSetup, askCovers || findShown);
  const phoneChurch = fictional ? null : onSystem ? sys.connection?.church_name ?? null : onGenesis ? sys.state.genesis?.church_name ?? null : shownChurch?.name ?? null;
  return <JobsAtStakeContext.Provider value={jobsAtStake}><DayProvider value={day}><SystemWordsContext.Provider value={pageWords}><ListsSystemName.Provider value={words.name}>
    {/* Teams named with their service while more than one is watched (team-labels.ts): Church rules and Church lists. */}
    <TeamServicesContext.Provider value={serviceOfTeam}><FindingServicesContext.Provider value={findingServiceNames}><AlsoOperationsContext.Provider value={alsoOpsWords}><ListsTeamServices.Provider value={listsTeamServices}>
    {/* No "Choose how Ozzie uses AI" anywhere on a phone (issue 76): AI can't be set up there yet. */}
    <ChooseAiContext.Provider value={onPhone() ? null : chooseAi}><NamesHeld.Provider value={masked}><div className={`oz app${dark ? " dark" : ""}${phone ? ` phone-shell ${onAndroid() ? "phone-android" : "phone-ios"}${welcomeUp ? " phone-bare" : ""}` : ""}`}>
    {/* One polite status line for the whole app, outside the shell (accessibility audit S4): announce.tsx. */}
    <Announcer>
    <div className={`shell ${askOpen ? "shell-ask" : "shell-2"}`}>
      {/* A phone has its tabs and More in place of the sidebar (phone-shell.tsx); the Mac's sidebar is as it was. */}
      {!phone && <aside ref={side} className={`side${menu ? " is-menu" : ""}`} inert={askCovers || findShown}>
        <div className="brand"><img className="logo" src="/ozzie.svg" alt="Ozzie by FlockConnect" />
          {/* The test copy of Ozzie only (build-variant.ts): on every page, so a screenshot can't pass for the real app. */}
          {buildVariant.testCopy && <p className="test-copy-banner" role="note" title={TEST_COPY_NOTE} aria-label={TEST_COPY_NOTE}>{TEST_COPY_BANNER}</p>}</div>
        <button type="button" ref={menuButton} className="btn btn-secondary side-menu" aria-expanded={menu} aria-controls="side-nav"
          onClick={() => setMenu(!menu)}><Icon name="menu" />Menu</button>
        <p className="small side-bar-org">{churchLine}</p>
        <FindRow onOpen={find.show} />
        <div id="side-nav" className="side-pages">
        <nav className="nav" aria-label="Pages">
          {/* While setup is unfinished, its own entry comes first: the way back to the screen it would open (review M11). */}
          {setupEntry && <a href="#setup" className="nav-i nav-setup" aria-current={showSetup ? "page" : undefined}
            onClick={e => { e.preventDefault(); setMenu(false); setAiChoosing(false); setChecking(false); if (!showSetup) openSetup(setupAt ?? undefined); }}>
            <Icon name="check" /><span className="nav-label">{SETTING_UP}</span></a>}
          {navFor(day).map(n => <a key={n.id} href={`#${n.id}`} className="nav-i" aria-current={!showSetup && page === n.id ? "page" : undefined}
          onClick={e => { e.preventDefault(); setMenu(false); if (showSetup) setSetup(null); setAiChoosing(false); setChecking(false); setFocusProcedure(null); setPage(n.id); }}><Icon name={n.icon} /><span className="nav-label">{n.label}</span>
          {n.id === "sunday" && sundayBadge > 0 && <span className="count"><span aria-hidden="true">{sundayBadge}</span>
            <span className="sr-only">, {sundayCountText(sundayBadge)}</span></span>}
          {n.id === "automatic" && automaticCount > 0 && <span className="count"><span aria-hidden="true">{automaticCount}</span>
            <span className="sr-only">, {automaticCount} new</span></span>}</a>)}</nav>
        <div className="side-foot">
          <p className="quiet-note"><Icon name="lock" small /><span className="nav-label">{promiseLine}</span></p>
          <p className="small side-org">{churchLine}</p>
          {/* AI and Ask wait for the first result: before it, nothing should pull a person off the one step that matters. On
              Genesis alone nothing uses AI, so no AI line at all (owner, 2026-12-01; ai-words.ts CHOICE.genesis). */}
          {/* Nor on a phone, where AI can't be set up yet (issue 76): its Change would offer a choice a phone can't make. */}
          {askShown && !onGenesis && !onPhone() && <div className="small side-ai"><AiLine status={modelStatus} small onChange={chooseAi} /></div>}
        </div>
        </div>
        {askShown && <button type="button" ref={askEntry} className="btn btn-secondary ask-entry" aria-expanded={askOpen} aria-controls="ask-panel"
          onClick={() => { setMenu(false); setAskOpen(!askOpen); }}><AskIcon /><span className="nav-label">Ask Ozzie</span></button>}
      </aside>}
      <main className="main" ref={mainRef} inert={askCovers || findShown}>
        {/* The test copy says so on every page of a phone too (build-variant.ts), where the sidebar that says it on a Mac isn't. */}
        {phone && buildVariant.testCopy && <p className="test-copy-banner" role="note" title={TEST_COPY_NOTE} aria-label={TEST_COPY_NOTE}>{TEST_COPY_BANNER}</p>}
        {phone && !showSetup && !aiChoosing && !checking && <PhoneTop back={tabOf(page) === "more" && page !== "more" ? { label: MORE, onPress: backToMore } : null}
          find={page === "today" ? find.show : null} ask={page === "today" && askShown ? () => setAskOpen(!askOpen) : null} askRef={askEntry} askOpen={askOpen} />}
        {phone && page === "today" && !sheet && sheetFeedback.notice}
        {showSetup && choosing && <ChooseSystem onChoose={to => { sys.setState({ ...sys.state, main: to }); setSetupKey(k => k + 1); setSetup("first"); }}
          onExample={() => { setupMemo.set({ exampleSeen: true }); leaveSetup("sunday"); showExample(); }} />}
        {showSetup && !choosing && onSystem && <SystemFirstRun key={setupKey} cards={openCards} onDiscardCards={discardCards} state={sys.state} onState={sys.setState} start={setup === "service" ? "service" : "connect"}
          read={c => sys.check(c)} result={systemResult} day={day} aiOffered={setupMemo.get().aiOffered} setUpBefore={setUpBefore} nowMs={Date.parse(now)} bridge={churchSystems}
          renderAi={done => <AiChoice mode="first-run" onModel={setModelReady} onDone={how => { setupMemo.set({ aiOffered: true, ...(how ? { aiAnswer: how } : {}) }); done(how); }}
            onCheckSetup={() => { done(); setChecking(true); }} />}
          onLeave={to => leaveSetup(to)} onChooseAgain={() => { setChoseAgain(true); sys.setState({ ...sys.state, main: null, connection: null, choosing: true }); setSetupKey(k => k + 1); setSetup("first"); }}
          onExample={() => { setupMemo.set({ exampleSeen: true }); leaveSetup("sunday"); showExample(); }} refusal={refusalLine(onSystem, sys.refusal)} />}
        {showSetup && !choosing && onGenesis && <GenesisFirstRun key={setupKey} state={sys.state} onState={sys.setState} nowMs={Date.parse(now)}
          read={at => genesis.read("manual", at)} intervalMinutes={automatic.prefs.intervalMinutes}
          shown={{ capture: genesis.capture, view: genesis.view, busy: genesis.busy, problem: genesis.problem }}
          onLeave={to => leaveSetup(to)}
          onChooseAgain={() => { setChoseAgain(true); sys.setState({ ...sys.state, main: null, choosing: true }); setSetupKey(k => k + 1); setSetup("first"); }}
          onExample={() => { setupMemo.set({ exampleSeen: true }); leaveSetup("sunday"); showExample(); }} />}
        {showSetup && !choosing && !onSystem && !onGenesis && <FirstRun key={setupKey} start={setup} status={status} settings={typed} onSettings={setSettings} onStatus={setStatus}
          bridge={phoneStart ? cardOnboarding : onboarding}
          onWatching={(plan, zone, service, serviceTypeId) => keepDay(plan.id, plan.sort_date, plan.times, zone, service, serviceTypeId)}
          read={firstRead} result={firstResult} again={recordings.length > 0} setUpBefore={setUpBefore} rules={hasRules} intervalMinutes={automatic.prefs.intervalMinutes} nowMs={Date.parse(now)} memory={setupMemo}
          cards={openCards} onDiscardCards={discardCards} onLeave={to => leaveSetup(to)} onDeferred={() => setServiceDeferred(true)}
          // A phone's AI screen is left out (getting started 7): AI can't be set up there, and Settings says so.
          renderAi={phoneStart ? undefined : done => <AiChoice mode="first-run" onModel={setModelReady} onDone={how => done(how)} onCheckSetup={() => { done(); setChecking(true); }} />}
          phone={phoneStart ? { rules, onToday: known => { leaveSetup("today"); readFirst(known); }, kept: phoneKept } : undefined}
          // On a phone the example opens on Today, the card its welcome showed (getting started 1).
          onExample={() => { leaveSetup(phoneStart ? "today" : "sunday"); showExample(); }} onDisconnectTried={() => setDisconnectTries(n => n + 1)}
          onChooseAgain={() => { setChoseAgain(true); sys.setState({ ...sys.state, main: null, choosing: true }); setSetupKey(k => k + 1); setSetup("first"); }} />}
        {!showSetup && fictional && <ExampleBand onLeave={leaveExample} onSetUp={() => { leaveExample(); openSetup(); }} />}
        {!showSetup && aiChoosing && <div className="col"><AiFlow key={aiOpened} mode="settings" onModel={setModelReady} start={aiStart} noChoice={onGenesis}
          backTo={backToName(page, day)}
          onDone={how => { if (how !== "later") setupMemo.set({ aiOffered: true, aiAnswer: how }); setAiChoosing(false); readModel(); if (page === "connection") setSettingsAt("ai-title"); }}
          onCheckSetup={() => { setAiChoosing(false); setChecking(true); }} /></div>}
        {!showSetup && !aiChoosing && checking && <div className="col">
          <CheckMySetup known={setupKnown} serviceTypeId={offPc ? undefined : settings.serviceTypeId || undefined} planId={offPc ? undefined : settings.planId || undefined}
            planDate={offPc ? undefined : (ofWatched?.plan.date ?? watchedDay.get(settings.planId)?.sort_date?.slice(0, 10)) || undefined}
            onConnect={() => { setChecking(false); openSetup(offPc || nothingChosen ? "first" : "browser"); }} onChooseService={() => { setChecking(false); chooseService(); }}
            onChangeAi={openAi} onOpenNotices={() => { void onboarding.openNoticeSettings().catch(() => { setChecking(false); setPage("connection"); }); }}
            // See my plan opens the account page; if the browser won't open, Settings opens at its AI help, which has it too.
            onSeePlan={() => { void onboarding.openHelpPage("ozzie-account").catch(() => { setChecking(false); setPage("connection"); setSettingsAt("ai-title"); }); }}
            onReconnectAi={() => openAiAt({ at: "ozzie", reconnect: true })}
            // The AI row's own fixes (issue 71): S8's key sheet for that company (the companies when it isn't known); Ollama
            // opened as S9's own button opens it, and AI on this Mac (S9) for LM Studio or when Ollama couldn't be opened.
            onCheckKey={company => openAiAt(company ? { at: "key", provider: company } : { at: "companies" })}
            onOpenLocal={() => { if (modelStatus?.local_app === "lm-studio") openAiAt({ at: "mac" }); else void onboarding.openLocal("ollama").catch(() => openAiAt({ at: "mac" })); }}
            onTurnOnStart={() => answerStart(true)} onPhone={() => { setChecking(false); setPage("connection"); }} onCheckAgain={readModel} zone={macZone()} />
        </div>}
        {showingPage && <>
        {switchQuestion && page !== "connection" && <SwitchWaiting question={switchQuestion} onOpen={() => setPage("connection")} />}
        {page === "today" && <UpdateLine state={updateState} nowMs={Date.parse(now)} cards={openCards} />}
        {/* On Genesis alone nothing opens the AI screens: only a line still true without its button (owner, 2026-12-01). */}
        {page === "today" && macEnded && <MacEndedLine progress={macEnded} onClose={() => setMacEnded(null)}
          onOpen={onGenesis ? null : () => { setMacEnded(null); openAiAt({ at: "mac" }); }} />}
        {page === "today" && ollamaEnded && <OllamaEndedLine progress={ollamaEnded} onClose={() => setOllamaEnded(null)}
          onOpen={onGenesis ? null : () => { setOllamaEnded(null); openAiAt({ at: "mac" }); }} />}
        {/* The fictional example is the whole of Today while it's on: its invented Sunday and email, and none of this Mac's
            own jobs, events or the regular check, so nothing of the church's sits under the example's band (audit item 2). */}
        {/* Today counts and names every service watched, as the Services page does (services-merge.ts). */}
        {page === "more" && phone && <MoreList entries={moreEntries} onOpen={openMore}
          counts={{ automatic: { n: automaticCount, said: `${automaticCount} new` } }}
          actions={<PhoneShareRows progress={cardProgress} />}
          foot={<p className="small side-org">{churchLine}</p>} />}
        {page === "today" && <DayProvider value={countedDay}><TodayPage brief={harnessBrief} organization={capture?.organization ?? null}
          churchName={phone ? phoneChurch ?? (notYoursShown && status?.organization_name ? firstChurch : null) : null} onFinding={phone ? openFinding : undefined} skips={todaySkips} names={offPc ? shownNames : harnessCapture?.names} sundayDecisions={harnessDecisions} operations={countedOperations} countedPlan={offPc || fictional ? undefined : standsIn ?? (first !== null && isOver(first) ? null : settings.planId)} onSunday={() => setPage("sunday")}
          services={Math.max(1, counted)} notCounted={notCountedLines} followUpsAt={followUpsAt && capture ? capture.completed_at : null}
          // Jobs read Planning Center, B1 Church and Breeze checks: on Genesis none runs (each waits; Keeping watch says so).
          watch={fictional || (offPc && !onSystem) ? null : { view: watch, now, onAutomatic: () => setPage("automatic"), onOpen: setPage, runner }} feedback={feedback} example={fictional} now={now}
          // Genesis: its own connection decides, never Planning Center's (review of e9cbd97d, H1).
          choosePlan={onSystem && systemConnected && systemWaiting && systemUnclear && !fictional
            ? { line: systemUnclear, onSettings: () => { goTo("connection"); setSettingsAt(WATCHED_SERVICE_PLACE); } } : null}
          notConnected={onGenesis ? (!sys.state.genesis && !fictional ? { onConnect: () => openSetup("first"), onExample: showExample } : null)
            : onSystem ? (!systemConnected && !fictional ? { onConnect: () => openSetup("first"), onExample: showExample } : null)
            : !stillConnected && !fictional && !checkingSaved && !checkStuck ? { onConnect: () => openSetup(nothingChosen ? "first" : "browser"), onExample: showExample, read: watchedOnes.some(one => one.held) } : null}
          passedAll={passedAll} checking={(checkingSaved && !connected) || checkingNext} stuck={checkStuck ? checkConnection : null}
          regular={fictional ? null : onGenesis ? genesisRegular : regular} asked={todayAsked} onSundayCard={key => { setSundayFocus(key); setPage("sunday"); }}
          // "Check now" on a Sunday card whose check is older than the regular check's interval (FLO-3488 F2).
          onCheckNow={fictional || onGenesis ? null : onSystem ? (systemConnected ? systemCheck : null) : connected ? () => { void check(); } : null}
          checkBusy={onSystem ? sys.busy : busy} checkProblem={fictional ? null : onSystem ? sys.problem || null : mainProblem || also.map(s => alsoProblems[s.planId]).find(Boolean) || null} alsoChecks={alsoChecks} alsoUnread={alsoUnread}
          startQuestion={null}
          finish={!fictional && (onSystem ? systemConnected : onGenesis ? Boolean(sys.state.genesis) : stillConnected) ? <FinishSettingUp facts={finishFacts} startFailed={startFailed} onStartWithMac={answerStart}
            onChooseService={() => openSetup("service")} onKidsRules={() => setPage("rules")} onChooseAi={openAi}
            moreBody={<ReadMore {...moreProps} place="today" />} /> : undefined}
          waiting={fictional || onGenesis ? null : onSystem ? systemWaiting ?? (systemShown ? refusalLine(onSystem, sys.refusal) : null)
            : waitingAll ?? (connected && !configured && serviceLook === "waiting" ? waitingText(null) : null)}
          moment={fictional ? undefined : movedLine && movedLine.church === (offPc ? systemChurchKey : churchHere || null) && Date.now() - movedLine.at < 86_400_000 ? <p className="banner" role="status"><Icon name="check" small /><span>{movedLine.line}</span></p>
            : !onPhone() && phoneMomentNow(momentsNow.noticeSent, false) ? <PhoneMoment onSetUp={() => setPage("connection")} /> : undefined}
          church={onGenesis ? undefined : <ChurchReadsToday capture={capture} rules={rules} names={capture?.names} feedback={feedback} now={now} />}
          serviceLess={onGenesis ? <GenesisToday capture={genesisShown.capture} view={genesisShown.view} onOpen={() => setPage("sunday")} problem={fictional ? "" : genesis.problem} /> : null}
          firstRead={phoneStart && !fictional && phoneRead.holds && !quietLook ? <PhoneFirstReadCard read={phoneRead} church={firstChurch} rules={hasRules} nowMs={Date.parse(now)} /> : null}
          startCards={cardChurchReady ? home => <PhoneStartCards cards={startCards} home={home} progress={cardProgress} ready={cardsReady} onScreen={visible} noticeLine={noticeLine(noticeDayOf(day))}
            kidsMemory={moments} onWatch={addFromCards} onKids={teams => setRules(r => {
              const marked = markKidsTeams(r, teams);
              // Coverage counts only: the old default turns background checks on with the first team.
              // Onboarding must not turn those reads on without their own choice in Church rules.
              return r.kidsBackgroundChecks === undefined ? withKidsBackgroundChecks(marked, false) : marked;
            })}
            notices={{ ask: () => closedChecks.askForNotices(), openSettings: () => closedChecks.openSettings() }} /> : undefined}
          notYours={notYoursShown ? () => setNotYours(true) : null}
          calendar={!fictional && calendarsConnected(calendarState) ? { reads: calendarState.reads, reading: calendarState.reading, onSettings: () => setPage("connection") } : null} /></DayProvider>}
        {/* Disconnecting signs Ozzie out of that church, as first run's does; then the sign-in again, for their own church. */}
        {phoneStart && notYours && <NotMyChurchSheet cards={openCards} church={firstChurch} working={notYoursWorking} onKeep={() => setNotYours(false)} onDisconnect={() => {
          setNotYoursWorking(true);
          void connection.disconnect().then(after => {
            setStatus(after);
            if (after.state === "disconnected") discardCards();
            setNotYours(false); phoneRead.stop(); openSetup("browser");
          }, () => setNotYours(false)).finally(() => { setNotYoursWorking(false); setDisconnectTries(n => n + 1); });
        }} />}
        {/* A church on B1 Church or Breeze: its own check, connection and facts, and none of Planning Center's extras. */}
        {page === "sunday" && onGenesis && <GenesisPage capture={genesisShown.capture} view={genesisShown.view} busy={genesis.busy} problem={fictional ? "" : genesis.problem}
          onCheck={() => { void genesis.read("manual"); }} fictional={fictional} connected={Boolean(sys.state.genesis?.zone)} onSetUp={() => openSetup("first")} />}
        {page === "sunday" && !onGenesis && resultsElsewhere}
        {page === "sunday" && !onGenesis && servicesPage(<SundayPage brief={brief} names={shownNames ?? {}} busy={systemShown ? sys.busy : busy}
          part={servicesShown ? { name: mainName, waiting: waitingFirst, roomsWith: roomsHolder(mainRoomsWith) } : undefined} passed={mainPassed} waiting={waitingFirst}
          problem={systemShown ? (systemAsking ? keychainAsking(words.name) : sys.problem) : servicesShown ? "" : problem} sender=""
          connected={onSystem ? systemConnected : connected} adding={!onSystem && (addingAccess || reconnecting)} configured={onSystem ? systemConfigured : configured}
          hasRecording={onSystem ? Boolean(sys.latestSaved) && !sys.saved : Boolean(latest)} canReword={modelReady} checking={!onSystem && ((checkingSaved && !connected) || checkingNext)}
          stuck={!onSystem && checkStuck ? checkConnection : null}
          decisions={decisions} onDecisions={next => { setDecisions(next); pruneDecisions(); }} operations={operations}
          onCheck={onSystem ? systemCheck : () => { void check(); }}
          onRecording={onSystem ? () => { void sys.showSaved(); } : () => { if (latest) void act(() => sundaySource.loadRecording(org, latest.path_id)); }}
          onExample={showExample}
          onLaterExample={fictional && capture?.completed_at === exampleFirstCheck()
            ? () => { void act(() => Promise.resolve(exampleLaterCapture(exampleNow())), true); } : undefined}
          // (Once its day has passed another service may stand for it above: its own card reads its own check, as the others' do.)
          whoCouldHelp={onSystem === "breeze" ? undefined : mainPassed && capture && brief ? whoCouldHelpIn({ capture, brief }, decisions) : whoCouldHelp} feedback={feedback} onSettings={() => setPage("connection")} refused={!onSystem && refused} onSetUp={() => openSetup()} readsSoonest={!onSystem && readsSoonest}
          people={onSystem ? null : { granted: operationsGranted(status), onAdd: () => setPage("connection") }} asked={fictional ? null : askedSlot} focus={sundayFocus && !fromPartKey(sundayFocus) ? sundayFocus : null} onFocused={() => setSundayFocus(null)}
          openInPlanningCenter={fictional || onSystem ? null : openInPlanningCenter} pane={mainRef} changes={changesOnSunday}
          uncheckedLine={systemShown && onSystem ? refusalLine(onSystem, sys.refusal) : null}
          worthALook={systemShown && sys.connection ? <SystemNotices connection={sys.connection} capture={sys.capture} notices={sys.built?.notices ?? []}
            waitingForZone={sys.built?.coverage.waiting_for_zone ?? false} refusal={sys.refusal}
            onZone={zone => { const next = { ...sys.connection!, zone }; sys.setState({ ...sys.state, connection: next }); void sys.check(next); }} />
            : kidsToAsk ? <KidsQuestion teamId={kidsToAsk.id} teamName={kidsTeamName(kidsToAsk.name ?? "This team", serviceOfTeamFor(kidsToAsk.id, serviceOfTeam))}
            onYes={id => setRules(r => markKidsTeam(r, id, kidsToAsk.name ?? ""))} /> : undefined}
          // A church system's groups, events and forms: folded closed at the very bottom, one line until opened (round 4).
          last={onSystem && systemShown && sys.capture ? <section className="stack" aria-labelledby="system-also-title">
            {/* A heading for heading navigation, the fold's own line showing what it holds (review of round 4, L8). */}
            <h2 id="system-also-title" className="sr-only">Also read from {words.name}</h2>
            <SystemFactsList capture={sys.capture} zone={sys.connection?.zone ?? null} /></section>
            : !servicesShown && pcWatch ? <section className="stack" aria-labelledby="services-watch-title"><h2 id="services-watch-title" className="h3">Which services Ozzie watches</h2>{pcWatch}</section> : undefined}
          church={onSystem ? undefined : <CheckInsSunday capture={capture} rules={rules} names={capture?.names ?? {}} feedback={feedback} now={now} />}
          more={!onSystem && ofWatched && capture ? <ReadMore {...moreProps} place="service" reads={capture.reads} onCheck={() => { void check(); }} /> : undefined}
          beside={card => <ChurchOwnWords state={sourcesState} card={card} onOpen={target => { churchSources.focus(target); setPage("lists"); }} />} />)}
        {page === "rules" && <RulesPage rules={rules} onChange={setRules} positions={positions} fictional={fictional} peopleGranted={peopleOk}
          checked={onSystem ? !!(sys.capture && systemChurchKey && placeholderScope(sys.capture) === systemChurchKey) : capture !== null || alsoShownCaptures.some(p => p.capture)} keptElsewhere={Object.entries(rulesByChurch.kept).map(([organization, k]) => ({ organization, ...(k.name ? { name: k.name } : {}) }))}
          leaders={capture ? teamLeaders(capture) : {}} names={capture?.names ?? {}} rooms={capture ? captureRooms(capture) : []}
          procedures={orderedProcedures} focus={focusProcedure} church={onSystem || onGenesis ? null : <ChurchReadsRules rules={rules} onChange={setRules} capture={capture} status={status} />}
          procedureDay={offPc ? undefined : countedDay}
          // A church on B1 Church or Breeze marks its own kids teams or roles, from its own last check (never the example's).
          systemKids={onSystem && systemChurchKey ? { system: onSystem, church: systemChurchKey,
            choices: sys.capture && placeholderScope(sys.capture) === systemChurchKey ? kidsChoices(sys.capture) : [],
            untied: sys.capture && onSystem === "b1" ? sys.capture.positions.filter(p => p.team_id === null).length : 0 } : null} />}
        {page === "lists" && <ChurchListsPage sources={churchSources} positions={positions} phone={phoneKind()} phoneStays={staysOnPhone(LISTS_STAYS_PHONE, "them")} />}
        {page === "automatic" && onSystem && <ProactivePage view={automatic} names={sys.capture?.names ?? {}} organization={systemChurchKey ?? ""} planId={sys.connection?.service_id ?? ""}
          church={sys.connection?.church_name ?? null} readiness={systemReadiness} busy={sys.busy} now={now}
          churchTimeZone={sys.capture?.church.time_zone ?? sys.connection?.zone ?? null}
          onCheckNow={systemCheck} onPause={() => systemProactive.pause()} onResume={() => systemProactive.resume()} onPrefs={setPrefs} notReady={systemNotReady}
          responsibilities={regular => <ResponsibilityList view={watch} context={planContext} runner={runner} actions={planActions} sunday={regular} names={sys.capture?.names ?? {}} />} />}
        {page === "automatic" && onGenesis && <GenesisWatch intervalMinutes={automatic.prefs.intervalMinutes} capture={genesis.capture} problem={genesis.problem} paused={automatic.schedule.paused}
          onPause={() => systemProactive.pause()} onResume={() => systemProactive.resume()} />}
        {page === "automatic" && !onSystem && !onGenesis && <ProactivePage view={automatic} names={changeNames} organization={org} planId={settings.planId} church={inUse?.name ?? null}
          readiness={readiness} shownReadiness={shownReadiness} busy={busy} now={now} churchTimeZone={churchZone}
          onCheckNow={() => { void check(); }} onPause={() => proactive.pause()} onResume={() => proactive.resume()} onPrefs={setPrefs} several={servicesShown}
          responsibilities={regular => <ResponsibilityList view={watch} context={planContext} runner={runner} actions={planActions} sunday={regular} names={changeNames} />} />}
        {page === "activity" && <ActivityPage capture={capture} fictional={fictional} notGranted={!offPc && (operationsAsked.get() || operationsReads.on === true) && Boolean(status?.scopes) && !operationsGranted(status)}
          tasks={tasks} procedures={procedures} trigger={triggers.get} end={triggers.end} found={triggers.found} source={triggers.source} parts={triggers.parts} ollama={ollamaDone}
          service={triggers.service} serviceNames={servicesShown ? Object.fromEntries([[settings.serviceTypeId, firstName], ...also.map(x => [x.serviceTypeId, x.name] as const)]
            .filter((e): e is [string, string] => Boolean(e[1]))) : {}}
          system={onSystem ? { name: words.name, check: fictional ? systemExample?.capture ?? null : sys.capture } : onGenesis ? { name: words.name, check: genesis.capture } : null}
          changes={showChanges && (changesOn || (changes.history?.length ?? 0) > 0)
            ? { lede: changesShownOn ? ACTIVITY_LEDE_ON : null, section: <ChangeHistory records={changes.history} names={historyNames} services={serviceNamesById} phone={onPhone()} /> } : undefined} />}
        {page === "connection" && <ConnectionPage
          system={onSystem && sys.connection ? <SystemSettings cards={openCards} connection={sys.connection} onConnection={next => { sys.setState({ ...sys.state, connection: next });
            if (next.service_id !== sys.connection?.service_id || next.zone !== sys.connection?.zone) void sys.check(next); }}
            onForget={() => { forgetShared(sys.connection ? checksKey(sys.connection.system, sys.connection.church_id) : null); setAskEmptied(n => n + 1); void forgetSystemChecks(); sys.forgetCheck(); forgetMovedLine(); setSystemWaiting(null); setSystemUnclear(null); runner.forgetAllWriteups();
              // Disconnect forgets the church: its name goes from what jobs keep on this Mac too (runner.forgetChurch).
              if (sys.connection) runner.forgetChurch(`${sys.connection.system}:${sys.connection.church_id}`);
              sys.setState({ ...sys.state, connection: null }); }} onConnect={() => openSetup("first")}
            startsAt={sys.capture?.service?.starts_at ?? null} systemZone={sys.capture?.church.time_zone ?? null} />
            : onSystem ? <section className="settings-sec" aria-labelledby="pco-title"><h2 id="pco-title" className="h3" tabIndex={-1}>{words.name} and which service Ozzie watches</h2>
              <div className="find"><p className="find-body">{words.notConnected}.</p><div className="find-next"><button type="button" className="btn btn-secondary btn-sm" onClick={() => openSetup("first")}>{words.connect}</button></div></div></section>
            // Genesis as the main system (round 5): its church, zone, reading now and letting the key go.
            : onGenesis ? <GenesisSettings cards={openCards} connection={sys.state.genesis} busy={genesis.busy} onRead={() => { void genesis.read("manual"); }} onConnect={() => openSetup("first")}
              onConnection={next => sys.setState({ ...sys.state, genesis: next ? { ...next, result_seen: true } : null })} />
            // Nothing chosen yet (round 5): the way to choose, in place of Planning Center's sign-in.
            : nothingChosen ? <section className="settings-sec" aria-labelledby="pco-title"><h2 id="pco-title" className="h3" tabIndex={-1}>What your church uses</h2>
              <div className="find"><p className="find-body">{NOT_CHOSEN.notConnected}. {promise("systemsRead")}</p>
                <div className="find-next"><button type="button" className="btn btn-secondary btn-sm" onClick={() => openSetup("first")}>{NOT_CHOSEN.connect}</button></div></div></section>
            : undefined}
          watched={pcWatch}
          changes={connected && !offPc ? { section: <ChangesSwitch control={changes} church={inUse?.name ?? null} people={peopleOk} />, banner: changesShownOn ? onDevice(SETTINGS_BANNER_ON, SETTINGS_BANNER_ON_PHONE) : null } : undefined}
          onDisconnectTried={() => setDisconnectTries(n => n + 1)}
          // No switching systems or "Also read Genesis" on a phone (issue 76): both end at taking in a church's key, which
          // is the Mac's own key window or clipboard (key_sheet.rs, macOS only).
          others={onPhone() ? undefined : <OtherSystems state={sys.state} onSwitch={switchSystem} cards={openCards}
            genesis={onGenesis ? null : <GenesisAlsoRead cards={openCards} also={sys.state.genesis} onRead={c => { genesisBeside.current = c; setNow(new Date().toISOString()); }} onAlso={genesis => {
              if (!genesis) discardCards();
              sys.setState({ ...sys.state, genesis });
            }} />} />}
          openAt={settingsAt} onOpenAt={() => setSettingsAt(null)} status={keptChecking ? keptFrom : withHeldAttempt(status, attemptHeld.current)} kept={keptConnection} checkingKept={keptChecking} settings={typed} onSettings={phoneStart ? settingsChosen : setSettings} onStatus={setStatus}
          onPlanService={keepName} cards={openCards} onDiscardCards={discardCards}
          // Only the church's on screen: Planning Center's kept from before a switch are counted and deleted there (Codex review 18, C3).
          recordingCount={onSystem ? sys.savedChecks.length : recordings.length} onModel={setModelReady} onAiAnswer={how => setupMemo.set({ aiOffered: true, aiAnswer: how })} prefs={automatic.prefs}
          developer={debug ? { loop, onLoop: next => { devLoop.set(next); setLoop(next); } } : undefined}
          // Not on a phone (issue 76): sharing and Siri and Shortcuts need the Mac's helpers (share_helper.rs, shortcuts.rs),
          // and a phone's store brings new versions (updater_phone.rs).
          sharing={onPhone() ? undefined : sharing.settings} siri={onPhone() ? undefined : shortcuts.settings}
          updates={onPhone() ? undefined : <UpdatesSection state={updateState} nowMs={Date.parse(now)} cards={openCards} />} calendars={<CalendarSettings calendars={calendars} phone={phoneKind()} />}
          // Not on a phone that starts on Today (review round 2, L1): its setup is the sheet and Today's first answer, with no
          // steps to walk again; Check my setup stays, and its service row is where a service is chosen (chooseService).
          onAutomatic={() => setPage("automatic")} onSetup={phoneStart ? undefined : () => openSetup()} onCheckSetup={() => setChecking(true)} onLists={() => setPage("lists")} autostart={buildVariant.testCopy || onPhone() ? undefined : autostart}
          onDeleteRecordings={() => { forgetShared(onSystem ? sys.connection && checksKey(sys.connection.system, sys.connection.church_id) : org ? checksKey(PLANNING_CENTER, org) : null); setAskEmptied(n => n + 1); runner.forgetAllWriteups();
            const savedGoes = () => setCapture(held => held?.kind === "recording" ? null : held);
            // A church on another system: its own saved checks alone.
            if (onSystem) { sys.forgetSaved(); void forgetSystemChecks().finally(() => sys.refreshSaved()); }
            else if (org) void sundaySource.deleteRecordings(org).finally(() => { refreshRecordings(); savedGoes(); }); }} />}
        </>}
        {/* Outside the pages above, so guided setup or another page never unmounts it: the cards end only as KeptCards
            says (cards-page.tsx), and names beside them come only from a check of the church in use. */}
        {(page === "cards" || cardsOpened) && <div hidden={Boolean(over) || page !== "cards"} className="cards-kept">
          <KeptCards check={onSystem ? sys.capture && { organization: placeholderScope(sys.capture), names: sys.capture.names } : capture && { organization: capture.organization, names: capture.names }}
            example={fictional} inUse={onSystem ? systemChurchKey : onGenesis ? (sys.state.genesis ? `genesis:${sys.state.genesis.church_id}` : null) : inUseOrg ?? null}
            discarded={cardsDiscarded} onScreen={visible} onOpenCards={setOpenCards}
            disconnected={onSystem ? !systemConnected : onGenesis ? !sys.state.genesis : status?.state === "disconnected"} signInAgain={!offPc && needsSignIn(status)}
            noNames={onGenesis ? "Genesis gives Ozzie no one's name, so no possible matches are shown." : null}
            // Each card's name is looked up in Planning Center People only with People allowed, on this page, for the church
            // in use (cards-page.tsx `KeptCards`, card-lookup.ts; owner decision 2026-11-23).
            access={offPc ? "other-system" : scopesGranted(status) === null ? "unknown" : operationsGranted(status) ? "allowed" : "not-allowed"}
            shown={!over && page === "cards"} openPerson={offPc || fictional ? null : id => { void openInPlanningCenter("person", id); }}
            notice={cardNamesNoticeMemory} /></div>}
        {/* What Ozzie reads or changes, and that the names it reads stay here, at the foot of every page of a phone, as the
            Mac's sidebar says it beside every page: a safety promise stays in sight. */}
        {phone && <p className="quiet-note phone-promise"><Icon name="lock" small /><span>{promiseLine}</span></p>}
      </main>
      {phone && !welcomeUp && <PhoneTabs current={tabOf(page)} onTab={onTab} inert={askCovers || findShown}
        tabs={[{ ...navFor(day)[0]!, icon: "today" }, { ...navFor(day)[1]!, icon: "clock" }, { ...navFor(day)[2]!, icon: "cards" }, { id: "more", label: MORE, icon: "more" }]}
        // Things to decide on Today's tab, where its rows are (the design's frame); Keeping watch's new ones on More's.
        counts={{ today: { n: todayBadge, said: sundayCountText(todayBadge) }, more: { n: automaticCount, said: `${automaticCount} new` } }} />}
      {quitAsk && <QuitQuestion ask={{ ...quitAsk, checks: checksNow }} undo={changes.undoable.length ? quitUndo(changes.undoable) : null} onKeep={() => { setQuitAsk(null); quitting.keep(); }} onQuit={() => { void quitting.quit().catch(() => setQuitAsk(null)); }} />}
      {/* Over the page, Ask dims what it makes unusable; a click there or Escape closes it (review of 0.6.1: the page
          looked usable and didn't answer the mouse). */}
      {askCovers && <div className="ask-shade" aria-hidden="true" onClick={closeAsk} />}
      <AskPanel key={JSON.stringify([onSystem ? systemChurchKey ?? onSystem : onGenesis ? `genesis:${sys.state.genesis?.church_id ?? "none"}` : askChurch.current ?? "none", fictional, askEmptied])} open={askOpen} onClose={closeAsk} ask={ask} brief={askBrief} uses={askUses} services={chipServices} settled={chipSettled} chipFindings={chipFindings} modelReady={modelReady} onOpen={setPage} waiting={askWaiting.current} unanswered={harness && !offPc ? (typed: string) => notCountedText(harness, typed, noneSaid) : undefined}
        handed={handed} onHanded={() => setHanded(null)}
        connection={onSystem ? (systemConnected ? "connected" : "not-connected") : onGenesis ? (sys.state.genesis ? "connected" : "not-connected") : checkingNext ? "checking" : stillConnected ? "connected" : checkingSaved ? "checking" : checkStuck ? "unchecked" : "not-connected"}
        page={showSetup ? "setup" : page} {...(onGenesis ? { answerHere: (typed: string) => genesisAnswer(typed, genesisShown.capture, genesisShown.view, fictional),
          // What was read decides what Ask offers on Genesis, never Planning Center's check (review of e9cbd97d, M1).
          here: { checked: Boolean(genesisShown.capture), chips: genesisQuestions(genesisShown.view) } } : {})}
        // With one service watched no list of names is given to Ask, so its own name in a question is found here: about it, as with two.
        {...(harness && !offPc ? { followUps: (typed: string) => followUpsTurn(harness, typed, notCountedText(harness, typed, null) ?? noneSaid ?? uncountedLines.join(" "), recorder, namesUncounted(harness, typed) || (watchedOnes.length === 1 && namesOnlyService(harness.data, typed, mainName, harness.nameMode))) } : {})}
        {...(onGenesis ? { jobsNotHere: { parse: plans.parse, text: genesisNoJobs() } } : systemAsk ?? { plans })} />
      {/* Find in Ozzie over the whole window (find-box.tsx); the app's status line stays outside, so its count is heard. */}
      {findShown && <FindBox input={findInput} ask={askRow} asked={find.asked} onChoose={chooseFound} onAsk={text => { find.close(); handToAsk(text); }} onClose={find.close}
        withoutAi={onPhone() ? (typed: string) => answersWithoutAi(routeQuestion(typed, { brief: askBrief, modelReady, canAsk: Boolean(ask), parse: (systemAsk?.plans ?? plans).parse }), modelReady) : undefined} />}
      {/* A finding from a phone's Today, as a sheet over the page (phone-sheet.tsx), on its own service's day and clock. */}
      {sheet && <DayProvider value={sheet.brief.day ?? day}><ChurchZone.Provider value={sheet.brief.time_zone}>
        <FindingSheet key={sheetKey} item={sheet.item} names={sheet.names} checkedAt={sheet.brief.checked_at} zone={sheet.brief.time_zone}
          occurrence={{ id: sheet.brief.plan.id, label: sheet.brief.plan.dates ?? null }} sunday={sheet.brief.plan.date} unlisted={teamUnlisted(sheet.brief, sheet.item.finding)} sender={yourName.get()} canReword={modelReady}
          people={sheet.people ? { granted: operationsGranted(status), onAdd: () => goTo("connection") } : null} asked={sheetGone ? null : sheet.asked}
          feedback={sheetFeedback.controls}
          notice={sheetFeedback.notice} skip={sheetKey && !sheetGone ? sheetSkip(sheetKey) : null} gone={sheetGone}
          onWriting={writing => {
            if (selection && openSheet && sheetFacts && !sheetGone && writing !== Boolean(draft)) setSelection({ ...selection, draft: writing ? { sheet: openSheet, facts: sheetFacts } : null });
          }} onClose={closeSheet} />
      </ChurchZone.Provider></DayProvider>}
    </div>
    </Announcer>
  </div></NamesHeld.Provider></ChooseAiContext.Provider></ListsTeamServices.Provider></AlsoOperationsContext.Provider></FindingServicesContext.Provider></TeamServicesContext.Provider></ListsSystemName.Provider></SystemWordsContext.Provider></DayProvider></JobsAtStakeContext.Provider>;
}

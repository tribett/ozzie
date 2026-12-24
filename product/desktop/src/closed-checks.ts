// Checks while Ozzie is closed on a phone (docs/planning/mobile-checks-while-closed.md 2.5 to 2.8; Android in slice 4, the
// iPhone and iPad in slice 5), the page's half: whether the phone wakes Ozzie for them, whether Ozzie may show notices
// on this phone, (Android, slice 6) whether the phone blocks Ozzie's background data, and (iPhone and iPad, slice 6)
// whether Background App Refresh is off for Ozzie. Native keeps the truth
// (src-tauri closed_android.rs and the Android project's ClosedChecks; closed_ios.rs and the cards plugin's
// ClosedChecks.swift): the page asks it to turn them on or off whenever Ozzie opens, comes back, or what it watches
// changes, and says what came back. The Mac never calls these commands; its words are unchanged (closedChecksOn is false
// there).
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import type { ConnectionStatus } from "./connection.js";
import { onAndroid, onPhone } from "./phone.js";
import { appleDevice, onThisPhone } from "./phone-words.js";
import type { Readiness } from "./proactive.js";

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
const nativeInvoke: Invoke = (command, args) => tauriInvoke(command, args);
type Listen = (event: string, heard: () => void) => Promise<() => void>;
const nativeListen: Listen = (event, heard) => tauriListen(event, () => { heard(); });

/**
 * "on": the phone wakes Ozzie for checks while it is closed. "off": not watching (paused, signed out, not set up).
 * "webview" and "chrome": the engine's test failed on this phone's web view (Chrome is the web view on some Android 8 and
 * 9 phones). "android": Android 7, where the engine can't run. "refresh": an iPhone or iPad where Background App Refresh
 * is off for Ozzie (or not allowed it), so iOS never wakes it (owner decision 2026-12-09, item 7). "unknown": not known
 * yet, the test couldn't run just now, or an iPhone refused to wake Ozzie for another reason (Low Power Mode).
 */
export type ClosedState = "on" | "off" | "webview" | "chrome" | "android" | "refresh" | "unknown";
/** Whether Ozzie may show notices: "granted"; "prompt" (the phone will ask); "denied" (only its settings can turn them on). */
export type NoticesState = "granted" | "prompt" | "denied" | "unknown";
/**
 * Whether Android blocks Ozzie's background data (slice 6): "blocked" (Ozzie's own "Background data" off, or Data Saver
 * on without Ozzie let through: checks while closed then wait for a network Ozzie may use, usually Wi-Fi); "allowed";
 * "unknown" (not read yet, couldn't tell, or not Android).
 */
export type DataState = "blocked" | "allowed" | "unknown";
/**
 * Background App Refresh for Ozzie on an iPhone or iPad (owner decision 2026-12-09, item 7): "off" (off for Ozzie, or
 * for every app, or not allowed it); "low-power" (Low Power Mode turns it off for every app for now: How often says that
 * Ozzie waits then); "on"; "unknown" (couldn't tell, or not an iPhone or iPad).
 */
export type RefreshState = "on" | "off" | "low-power" | "unknown";

const CLOSED: readonly ClosedState[] = ["on", "off", "webview", "chrome", "android", "refresh", "unknown"];
const NOTICES: readonly NoticesState[] = ["granted", "prompt", "denied", "unknown"];
const DATA: readonly DataState[] = ["blocked", "allowed", "unknown"];
const REFRESH: readonly RefreshState[] = ["on", "off", "low-power", "unknown"];
const oneOf = <T extends string>(value: unknown, of: readonly T[]): T => (of as readonly unknown[]).includes(value) ? value as T : "unknown" as T;

export interface ClosedView {
  closed: ClosedState;
  notices: NoticesState;
  /** The last known word is not authoritative while a more recent read or the phone's question is under way. */
  noticesPhase: "reading" | "asking" | "settled";
  data: DataState;
}

/** The page's copy of what native said last. One per page; tests make their own. */
export class ClosedChecks {
  #view: ClosedView = { closed: "unknown", notices: "unknown", noticesPhase: "reading", data: "unknown" };
  #listeners = new Set<() => void>();
  /** The last request, so the answer to an older one is never shown once a newer one was asked. */
  #asked = 0;
  /**
   * The request native has now: the next waits for it, so native gets them one at a time and in order (review 1, C1).
   * Turning on can take a moment (native tests the engine first); turning off asked meanwhile is applied after it, never
   * before. Native also applies only the newest it was given (ClosedChecks.kt), for a page that reloaded meanwhile.
   */
  #syncing: Promise<unknown> = Promise.resolve();
  /** Refreshes may overlap; only the latest read can settle state. */
  #noticesAsked = 0;
  #latestNotices: Promise<NoticesState> | null = null;
  /** Wake a question waiting on a refresh as soon as a newer refresh starts. */
  #supersedeNoticesWait: (() => void) | null = null;
  /** One native question for the whole app, including its overlapping foreground reads. */
  #noticeQuestion: Promise<NoticesState> | null = null;
  /** The same for background data: two returns in quick succession overlap. */
  #dataAsked = 0;
  /** The same for Background App Refresh. */
  #refreshAsked = 0;
  /** The last sync's request, for a read of Background App Refresh to repeat once it is on again (review round 2, L1). */
  #last: { on: boolean; intervalMinutes: number } | null = null;
  /** Syncs asked for and not yet answered: while one is, a read repeats none, as that one says what iOS took. */
  #syncsOut = 0;
  #invoke: Invoke;
  constructor(invoke: Invoke = nativeInvoke) { this.#invoke = invoke; }

  view = (): ClosedView => this.#view;
  subscribe = (listener: () => void): (() => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };
  #set(patch: Partial<ClosedView>) {
    const next = { ...this.#view, ...patch };
    if (next.closed === this.#view.closed && next.notices === this.#view.notices
      && next.noticesPhase === this.#view.noticesPhase && next.data === this.#view.data) return;
    this.#view = next;
    for (const listener of this.#listeners) listener();
  }

  /** Turns checks while Ozzie is closed on (every hour, or `intervalMinutes` if longer) or off. Never throws. */
  async sync(on: boolean, intervalMinutes: number): Promise<ClosedState> {
    const asked = ++this.#asked;
    const args = { on, intervalMinutes: Math.max(1, Math.round(intervalMinutes)) };
    this.#last = args;
    this.#syncsOut++;
    const request = this.#syncing.then(() => this.#invoke<unknown>("closed_checks_sync", args));
    this.#syncing = request.catch(() => undefined);
    let closed: ClosedState;
    try { closed = oneOf(await request, CLOSED); }
    catch { closed = "unknown"; }
    finally { this.#syncsOut--; }
    if (asked === this.#asked) this.#set({ closed });
    return closed;
  }

  async #readNotices(command: "notices_state" | "ask_for_notices"): Promise<NoticesState> {
    try { return oneOf(await this.#invoke<unknown>(command), NOTICES); } catch { return "unknown"; }
  }

  /** Whether notices are allowed now (the person may have changed it in the phone's settings). Never throws. */
  refreshNotices(): Promise<NoticesState> {
    const asked = ++this.#noticesAsked;
    const pending = this.#readNotices("notices_state").then(notices => {
      if (asked === this.#noticesAsked && !this.#noticeQuestion) this.#set({ notices, noticesPhase: "settled" });
      return notices;
    });
    this.#latestNotices = pending;
    this.#supersedeNoticesWait?.();
    if (!this.#noticeQuestion) this.#set({ noticesPhase: "reading" });
    return pending;
  }

  /**
   * "Tell me when something needs a decision": the phone's own question, then the authoritative permission.
   * A refresh that began during the question may have seen "prompt" before the person answered. Keep the question's
   * definite decision over those reads. Conversely, Android has returned "prompt" after a no on the emulator: when
   * the question couldn't say, wait for the latest overlapping read (including any that supersedes it) instead.
   */
  askForNotices(): Promise<NoticesState> {
    if (this.#noticeQuestion) return this.#noticeQuestion;
    // Reads that began before the question cannot tell what the person answered.
    ++this.#noticesAsked;
    this.#latestNotices = null;
    const question = this.#readNotices("ask_for_notices").then(async notices => {
      if (notices !== "granted" && notices !== "denied") {
        while (this.#latestNotices) {
          const pending = this.#latestNotices;
          const superseded = new Promise<undefined>(resolve => {
            this.#supersedeNoticesWait = () => resolve(undefined);
          });
          const latest = await Promise.race([pending, superseded]);
          this.#supersedeNoticesWait = null;
          if (pending === this.#latestNotices && latest !== undefined) {
            notices = latest;
            break;
          }
        }
      }
      // Nothing begun during this question may overwrite its settled answer.
      ++this.#noticesAsked;
      this.#latestNotices = null;
      this.#noticeQuestion = null;
      this.#set({ notices, noticesPhase: "settled" });
      return notices;
    });
    this.#noticeQuestion = question;
    this.#set({ noticesPhase: "asking" });
    return question;
  }

  /** The phone's notification settings for Ozzie. */
  async openSettings(): Promise<void> {
    try { await this.#invoke<void>("open_notice_settings"); } catch { /* nothing opened; the line stays */ }
  }

  /**
   * Whether Android blocks Ozzie's background data now (slice 6): read at each opening and each return, so a change made
   * in the phone's settings is seen on coming back. Only the newest answer is kept. Never throws.
   */
  async refreshData(): Promise<DataState> {
    const asked = ++this.#dataAsked;
    let data: DataState;
    try { data = oneOf(await this.#invoke<unknown>("background_data_state"), DATA); } catch { data = "unknown"; }
    if (asked === this.#dataAsked) this.#set({ data });
    return data;
  }

  /** Android's data settings for Ozzie (its background data and Data Saver), or Ozzie's app details. */
  async openDataSettings(): Promise<void> {
    try { await this.#invoke<void>("open_background_data_settings"); } catch { /* nothing opened; the line stays */ }
  }

  /**
   * Whether Background App Refresh is off for Ozzie now, on an iPhone or iPad (owner decision 2026-12-09, item 7): read
   * as Keeping watch opens and each time Ozzie's window has focus back. Off while checks while Ozzie is closed are on:
   * Keeping watch says so at once ("refresh"). On again while Keeping watch says "refresh": the last sync once more, which
   * asks iOS for the wakes again and says what it came to (review round 2, L1: an iPad in Split View or Slide Over comes
   * back from Settings with focus but no return, which would otherwise sync). Not while a sync is still under way (a
   * return's own): its answer says what iOS took (review round 3). A read that began before a newer sync never undoes
   * that sync's answer, nor repeats it. Otherwise asks iOS for nothing but the status. Never throws.
   */
  async readBackgroundRefresh(): Promise<RefreshState> {
    const asked = ++this.#refreshAsked;
    const synced = this.#asked;
    let refresh: RefreshState;
    try { refresh = oneOf(await this.#invoke<unknown>("background_refresh_state"), REFRESH); } catch { refresh = "unknown"; }
    if (asked !== this.#refreshAsked || synced !== this.#asked) return refresh;
    if (refresh === "off" && this.#view.closed === "on") this.#set({ closed: "refresh" });
    else if (refresh === "on" && this.#view.closed === "refresh" && this.#last && this.#syncsOut === 0) await this.sync(this.#last.on, this.#last.intervalMinutes);
    return refresh;
  }

  /** Ozzie's page in the iPhone's or iPad's Settings, where its Background App Refresh is. */
  async openRefreshSettings(): Promise<void> {
    try { await this.#invoke<void>("open_background_refresh_settings"); } catch { /* nothing opened; the line stays */ }
  }
}

/** The page's one copy. */
export const closedChecks = new ClosedChecks();

/** Re-renders with each change native reports. */
export const useClosedChecks = (store: ClosedChecks = closedChecks): ClosedView => useSyncExternalStore(store.subscribe, store.view, store.view);

/**
 * Whether the page asks native to turn checks while Ozzie is closed on (true) or off (false), or leaves them as they are
 * (null): on while Planning Center's check is set up, signed in and not paused; off when paused, on another church
 * system, not set up or signed out; left while that isn't known yet (no status, or a sign-in that expired, failed or is
 * under way, which may come back). Asked on a phone only (App, at each opening, each return and each change).
 */
export function closedWanted(at: { phone: boolean; paused: boolean; otherSystem: boolean; readiness: Readiness; status: ConnectionStatus | null }): boolean | null {
  if (!at.phone) return null;
  if (at.paused || at.otherSystem || at.readiness === "not-configured" || at.status?.state === "disconnected") return false;
  return at.readiness === "ready" ? true : null;
}

/** The phone wakes Ozzie for checks while it is closed: Keeping watch, Settings and Today say so (2.8). Never on a Mac. */
export const closedChecksOn = (store: ClosedChecks = closedChecks): boolean => onPhone() && store.view().closed === "on";


/**
 * What Keeping watch says when this phone's web view can't run checks while closed (section 4 item 6; owner decision
 * 2026-12-05), in the owner's words (read through 2026-12-09, item 4).
 */
export const CLOSED_OFF_WEBVIEW = "Checks while Ozzie is closed are off on this phone: the version of Android System WebView on it can't run them. Ozzie still checks whenever it's open, and tries again after Android System WebView updates.";
/** The same where Chrome is the web view (some Android 8 and 9 phones; review 1, C5), in the owner's words (2026-12-09). */
export const CLOSED_OFF_CHROME = "Checks while Ozzie is closed are off on this phone: the version of Chrome on it can't run them. Ozzie still checks whenever it's open, and tries again after Chrome updates.";
/** The same on Android 7, where the engine's sandbox isn't there at all (review 1, C5). Proposed. */
export const CLOSED_OFF_ANDROID = "Checks while Ozzie is closed are off on this phone: this version of Android can't run them. Ozzie still checks whenever it's open.";

/** Keeping watch's sentence for native's word when this phone can't run checks while Ozzie is closed; none otherwise. */
export const closedOff = (closed: ClosedState): string | null => {
  const said = closed === "webview" ? CLOSED_OFF_WEBVIEW : closed === "chrome" ? CLOSED_OFF_CHROME : closed === "android" ? CLOSED_OFF_ANDROID : null;
  return said && onThisPhone(said);
};

/**
 * What Keeping watch says on Android when checks while Ozzie is closed are on and the phone blocks Ozzie's background
 * data (slice 6; owner decisions 2026-12-08 and 2026-12-09): Android then holds them until a network Ozzie may use is
 * there, usually Wi-Fi. Wording proposed by the session, for the owner's read (slice 6).
 */
export const CLOSED_WIFI_ONLY = "Checks while Ozzie is closed wait for Wi-Fi on this phone, because this phone's settings block Ozzie's background data.";
/** Its button: Android's data settings for Ozzie. Wording proposed by the session, for the owner's read (slice 6). */
export const OPEN_DATA_SETTINGS = "Open data settings";
/** Keeping watch says CLOSED_WIFI_ONLY: only on Android, only with checks while closed on and background data blocked. */
export const closedWaitsForWifi = (store: ClosedChecks = closedChecks): boolean =>
  onAndroid() && store.view().closed === "on" && store.view().data === "blocked";

/**
 * What Keeping watch says on an iPhone or iPad when Background App Refresh is off for Ozzie ("refresh"), in the owner's
 * words (owner decision 2026-12-09, item 7), naming the device; nothing otherwise, and never on Android or a Mac.
 */
export const closedRefreshOff = (store: ClosedChecks = closedChecks): string | null => {
  const apple = appleDevice();
  return apple && store.view().closed === "refresh"
    ? `Checks while Ozzie is closed are off on this ${apple}: Background App Refresh is off for Ozzie. Ozzie still checks whenever it's open.`
    : null;
};
/** Its button: Ozzie's page in iOS Settings (owner decision 2026-12-09, item 7). */
export const OPEN_SETTINGS = "Open Settings";

/**
 * Read again what the person can change in the phone's settings without leaving Ozzie (slice 6 review round 1, L3):
 * whether Ozzie may show notices, on a phone; on Android whether the phone blocks Ozzie's background data; on an iPhone
 * or iPad whether Background App Refresh is off for Ozzie (owner decision 2026-12-09, item 7). As Keeping watch opens,
 * and each time Ozzie's window has focus back (`readAgainOnFocus`): Data Saver turned on from Quick Settings, or notices
 * from the shade, change them with Ozzie still on screen. The newest answer wins, as on a return. Background App Refresh
 * on again while Keeping watch says it is off syncs once more (`readBackgroundRefresh`; review round 2, L1). On the Mac,
 * nothing.
 */
export const readAgain = (store: ClosedChecks = closedChecks): void => {
  if (onPhone()) void store.refreshNotices();
  if (onAndroid()) void store.refreshData();
  if (appleDevice()) void store.readBackgroundRefresh();
};
/**
 * Native's word that Ozzie's window has focus back, on Android (Tauri's window focus, from the activity's
 * onWindowFocusChanged; always_on.rs `on_window_event`): there the web view's own `focus` never comes as the shade or
 * Quick Settings closes (emulator, Android 16).
 */
export const FOCUS_BACK = "ozzie:focus-back";
/**
 * App's listener, for as long as Ozzie runs: `readAgain` on each `focus` of its window, and on native's FOCUS_BACK (only
 * Android's native sends it). On Android each reads notices and background data again, so one coming with the other
 * costs a read. Returns the way to stop both.
 */
export function readAgainOnFocus(target: Pick<EventTarget, "addEventListener" | "removeEventListener">, store: ClosedChecks = closedChecks,
  listen: Listen = nativeListen): () => void {
  const focused = () => { readAgain(store); };
  target.addEventListener("focus", focused);
  const native = listen(FOCUS_BACK, focused).catch(() => () => {});
  return () => { target.removeEventListener("focus", focused); void native.then(stop => { stop(); }); };
}

/**
 * Keeping watch, How often, with checks while closed on (2.8). Wording proposed by the session, for the owner's read.
 * Settings and guided setup say the same (proactive-page scheduleLine).
 */
export const CLOSED_HOW_OFTEN = "When you open Ozzie, while it is on your screen, and now and then while it is closed. Your phone decides when, so a check may come late or not until you open Ozzie.";
/** Its first sentence, when Ozzie checks: the same on every phone. */
const CLOSED_WHEN = CLOSED_HOW_OFTEN.slice(0, CLOSED_HOW_OFTEN.indexOf(". ") + 1);
/**
 * On an iPhone or iPad only, after How often: 2.8's own words (proposed in the design, for the owner's read), as Apple
 * never wakes an app swiped away or in Low Power Mode.
 */
export const CLOSED_IPHONE_SWIPE = "If you swipe Ozzie away in the app switcher, it can't check until you open it again. While Low Power Mode is on, it waits.";
/**
 * On an iPhone or iPad only, in place of Android's second sentence: iOS decides when and gives Ozzie about 30 seconds
 * at a time while it is closed, so a check then may wait until Ozzie is opened (owner decision 2026-12-08), in one
 * sentence that names the device throughout (review round 1, P5). "Wait", not "pause": "Pause" stays the person's own
 * switch (owner decision 2026-12-09, item 1).
 */
export const closedDecides = (device: "iPhone" | "iPad"): string =>
  `Your ${device} decides when and gives Ozzie little time, so checks may come late or wait until you open Ozzie.`;
/**
 * Keeping watch's How often with checks while closed on, and Settings': on an iPhone or iPad, with what holds them back
 * there; an iPad is never called a phone (review of 2026-12-04, M2). Android's is CLOSED_HOW_OFTEN, as it was.
 */
export const closedHowOften = (): string => {
  const apple = appleDevice();
  if (!apple) return onThisPhone(CLOSED_HOW_OFTEN);
  return `${CLOSED_WHEN} ${closedDecides(apple)} ${CLOSED_IPHONE_SWIPE}`;
};
/**
 * Guided setup's last line once checks while Ozzie is closed are on (owner decision 2026-12-09, item 6; its words asked
 * after the build, the same day): when Ozzie checks, then the plan `service` names, in two sentences of the owner's, then
 * How often's other sentences as Keeping watch says them on this device.
 */
export const closedSetupLine = (service: string): string =>
  `Ozzie checks your services when you open it, while it's on your screen, and now and then while it's closed. After this ${
    service || "service"} plan, it moves on to the next one by itself. ${closedHowOften().slice(CLOSED_WHEN.length + 1)}`;
/** Next check's ending with checks while closed on (2.8: "Fri, Nov 20, 2:00 PM, or later: your phone decides."). Proposed. */
export const CLOSED_NEXT = ", or later: your phone decides";
/** The same on this device: an iPhone's says "your iPhone" and an iPad's "your iPad", as their How often does (review round
 *  2, W2); Android's "your phone", or "your tablet" on a tablet. */
export const closedNext = (): string => {
  const apple = appleDevice();
  return apple ? `, or later: your ${apple} decides` : onThisPhone(CLOSED_NEXT);
};
/**
 * A failed check made while Ozzie was closed, as Keeping watch's couldn't-finish line and What changed say it (owner
 * decision 2026-12-09, item 8): only the first sentence of the page's failure words (sunday-problem.ts, which a check
 * while Ozzie is closed words as the page does), so nothing about a button; the page then says when Ozzie tries again.
 * Chosen when drawn, from the check's own record (its trigger "closed"), so what was kept is never changed. A check made
 * with Ozzie open keeps all its words. On an Android tablet the check, which can't tell its size, wrote "this phone".
 */
export const closedRunProblem = (problem: string): string => onThisPhone(/^.*?[.!?](?=\s|$)/su.exec(problem)?.[0] ?? problem);
/** The check's card on Keeping watch, with checks while closed on (2.8, the How often words' first part). Proposed. */
export const CLOSED_EYE_ABOUT = "Runs when you open Ozzie, while it is on your screen, and now and then while it is closed.";

/** Keeping watch's button for notices (2.7, the design's own words): the phone's question, never asked at launch. */
export const ASK_FOR_NOTICES = "Tell me when something needs a decision";
/** After the person said no (2.7: "Keeping watch says so and offers the phone's settings for Ozzie"). Proposed. */
export const NOTICES_OFF = "Notices from Ozzie are turned off in this phone's settings.";
/** The same on this device: an iPhone's says "this iPhone's settings" (owner decision 2026-12-09, item 2), an iPad's "this iPad's". */
export const noticesOff = (): string => {
  const apple = appleDevice();
  return apple ? `Notices from Ozzie are turned off in this ${apple}'s settings.` : onThisPhone(NOTICES_OFF);
};
/** Its button: the Mac's own words for its fix (check-setup.tsx "open-notices"). */
export const OPEN_NOTICE_SETTINGS = "Open Notifications settings";

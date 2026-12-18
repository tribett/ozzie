// Android's Back button in Ozzie (issue 76; docs/planning/mobile-basics.md, "Back on Android"). Read from Tauri 2.12.4's
// own Android code (mobile/android/src/main/java/app/tauri/AppPlugin.kt): while the page listens for the app plugin's
// "back-button" event, every press goes to the page and Tauri does nothing else with it; with no listener, Tauri goes
// back in the web view's own history if it has any (Ozzie's page keeps none), and otherwise turns its own handler off and
// calls the activity's onBackPressed, which is Android's own Back: Ozzie leaves the screen as any app does. So the page
// listens only while Back has something to do in Ozzie: something open to close, or a page other than Today, which goes
// back. On Today with nothing open it stops listening, and the next press is Android's own: Today is where Ozzie starts,
// so it is the last thing before leaving, as an Android app's start screen is (re-review M1).
//
// Tauri's Plugin.kt keeps a listener until it is removed, even when the page reloads, and a page that has reloaded can't
// answer it: Back would do nothing at all. So the listener's channel id is kept while it listens (`BACK_LISTENER_KEY`)
// and the next page lets go of it before listening (re-review L1). It is kept in localStorage, as other per-device
// conveniences are (the page never uses sessionStorage: ai-screens.test.ts, review M8); an id left by an Ozzie that was
// closed while listening names no listener in the next one, and removing it there does nothing (Plugin.kt removeListener).
import { useEffect, useRef } from "react";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { deviceStorage } from "./device-storage.js";

export { closeTop, holdBack, openCount, useBackCloses, useOpenCount } from "./back-stack.js";

/** What one press of Back does: close the thing on top, else go back a page, else leave Ozzie (Android's own Back). */
export type BackStep<P extends string> = { kind: "close" } | { kind: "page"; to: P; fromHistory: boolean } | { kind: "leave" };
/**
 * In order: the thing opened last, while anything is open; on `home` (Today) with nothing open, leave, wherever Ozzie
 * was before; then the page Ozzie showed before this one (`history`, newest last; any entry that is this page is passed
 * over); then `home` from any other page.
 */
export function backStep<P extends string>(s: { open: number; history: readonly P[]; page: P; home: P }): BackStep<P> {
  if (s.open > 0) return { kind: "close" };
  if (s.page === s.home) return { kind: "leave" };
  const before = [...s.history].reverse().find(p => p !== s.page);
  if (before) return { kind: "page", to: before, fromHistory: true };
  return { kind: "page", to: s.home, fromHistory: false };
}
/** The pages Ozzie showed before this one that Back goes through, newest last: at most this many. */
export const HISTORY_MAX = 30;
/** `history` after Ozzie moved from `from` to another page; not after a press of Back, which takes from it instead. */
export const remember = <P extends string>(history: readonly P[], from: P): P[] => [...history, from].slice(-HISTORY_MAX);
/** `history` after Back went to `to`: everything from the last time it was shown on is dropped. */
export const wentBackTo = <P extends string>(history: readonly P[], to: P): P[] => {
  const at = history.lastIndexOf(to);
  return at < 0 ? [...history] : history.slice(0, at);
};

/** The app plugin's listener, as `onBackButtonPress` gives it: with the id of the channel Tauri sends each press on. */
export type Listen = (handler: () => void) => Promise<{ unregister: () => Promise<void>; channelId?: number }>;
/** Where the page keeps the listening channel's id while it listens: a number, nothing secret (see the top of this file). */
export const BACK_LISTENER_KEY = "ozzie.backListener";
/** Removes a listener by its channel id: what `unregister` does, for a listener a reloaded page no longer holds. */
export type Forget = (channelId: number) => Promise<unknown>;
const forgetListener: Forget = channelId => invoke("plugin:app|remove_listener", { event: "back-button", channelId });
type Kept = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const tabStore = (): Kept | null => deviceStorage();
/**
 * Lets go of the listener a page before a reload left (its channel id kept under `BACK_LISTENER_KEY`), then forgets the
 * id. Nothing kept, or a store that can't be read: nothing to do.
 */
export function forgetLeftListener(forget: Forget = forgetListener, store: Kept | null = tabStore()): void {
  let kept: string | null = null;
  try { kept = store?.getItem(BACK_LISTENER_KEY) ?? null; store?.removeItem(BACK_LISTENER_KEY); } catch { return; }
  if (kept === null || !/^\d{1,15}$/u.test(kept)) return;
  try { void forget(Number(kept)).catch(() => undefined); } catch { /* nothing more to do: the id is forgotten */ }
}
const keep = (store: Kept | null, channelId: number | undefined) => {
  if (channelId === undefined) return;
  try { store?.setItem(BACK_LISTENER_KEY, String(channelId)); } catch { /* a reload then can't let go of it; nothing else changes */ }
};
const unkeep = (store: Kept | null) => { try { store?.removeItem(BACK_LISTENER_KEY); } catch { /* as keep */ } };
/**
 * Listens for Back only while `on` (a phone) and `wanted` (Back has something to do in Ozzie), calling the latest
 * `onBack` for each press; otherwise not at all, so Android's own Back happens (see the top of this file). A listener
 * that arrives after it is no longer wanted is let go at once. On a phone it first lets go of the listener a page left
 * before a reload (`forgetLeftListener`), and keeps its own channel's id while it listens.
 */
export function useBackButton(on: boolean, wanted: boolean, onBack: () => void, listen: Listen = onBackButtonPress,
  forget: Forget = forgetListener, store: Kept | null = tabStore()): void {
  const handler = useRef(onBack);
  handler.current = onBack;
  const left = useRef(false);
  useEffect(() => {
    if (!on) return;
    // Once per page: the listener this tab's page left before a reload (see the top of this file).
    if (!left.current) { left.current = true; forgetLeftListener(forget, store); }
    if (!wanted) return;
    let gone = false;
    let listener: Awaited<ReturnType<Listen>> | null = null;
    listen(() => handler.current()).then(l => {
      if (gone) void l.unregister().catch(() => undefined);
      else { listener = l; keep(store, l.channelId); }
    }, () => undefined);
    return () => {
      gone = true;
      if (listener) { unkeep(store); void listener.unregister().catch(() => undefined); }
    };
  }, [on, wanted]);
}

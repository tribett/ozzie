// On an iPhone or iPad, iOS can start Ozzie in the background for a check while it is closed (src-tauri closed_ios.rs),
// and this page loads then too, with no one there. Launch's check of the saved sign-in renews it, and Ozzie's own checks
// read Planning Center: started then, iOS could suspend Ozzie part way through a renewal (review round 1, N1). So on an
// iPhone or iPad they wait until Ozzie is on screen: the document visible and iOS saying Ozzie is active
// (`phone_on_screen`), asked again whenever the document's visibility changes or native code says Ozzie came on screen
// (`ozzie:on-screen`, as it opens or comes back). Never forever on a silent iOS (review round 2, R6): an answer that
// doesn't come within ASK_MS, or fails, leaves the document's word, unless iOS has said no: a no is kept however long the
// document says visible, until native code says Ozzie came on screen (review round 3, P1), since that is what a launch
// in the background looks like and Ozzie opening or coming back always says so. An answer that comes late is still
// taken while no newer question was asked; one to a question before a hide never is. What needs a person who can see Ozzie (a notice marked seen, Today's calendars,
// Sunday's lists) takes iOS's word too, never the document's alone (R7). A Mac and Android: the window's word, exactly
// as before.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { onAndroid, onPhone } from "./phone.js";
import { createWindowVisible, type WindowVisible } from "./window-visible.js";

/** The longest iOS's answer is waited for before the document's word is taken instead. */
export const ASK_MS = 3_000;

export interface NativeOnScreen {
  /** iOS's word: whether Ozzie is on screen now. One that fails or doesn't come leaves the document's word. */
  onScreen(): Promise<boolean>;
  /** Told whenever native code says Ozzie came on screen; resolves to how to stop being told. */
  listen(heard: () => void): Promise<() => void>;
}

/** On an iPhone or iPad, whether Ozzie is on screen: `page`'s word (the document's) and iOS's, asked again whenever
 *  the page's changes or native says Ozzie came on screen. Off at once when the page hides; on only once iOS agrees. */
export function withIos(page: WindowVisible, native: NativeOnScreen): WindowVisible {
  /** iOS's latest word since the page last showed (null: not yet). */
  let said: boolean | null = null;
  /** iOS said Ozzie isn't on screen, and native hasn't said since that it came on screen (`ozzie:on-screen`, iOS's own
   *  word): an answer that doesn't come, or fails, keeps that no (review round 3, P1). */
  let saidNo = false;
  /** The latest question's number. A hide counts as one: an answer to an earlier question is never taken. */
  let latest = 0;
  /** The latest question's number when native last said Ozzie came on screen: a no to a question asked before then
   *  is taken for now, but never kept past a silent or failed answer (review round 4, E). */
  let heardAt = 0;
  let asking = false;
  let again = false;
  let stopped = false;
  let unlisten: (() => void) | null = null;
  const listeners = new Set<(visible: boolean) => void>();
  const visible = () => page.visible() && said === true;
  const tell = () => { const now = visible(); for (const l of [...listeners]) l(now); };
  function look() {
    if (stopped) return;
    if (!page.visible()) {
      latest += 1;
      asking = false;
      again = false;
      said = null;
      tell();
      return;
    }
    if (asking) { again = true; return; }
    asking = true;
    const asked = ++latest;
    // Done with this question (answered, or given up on): the next may be asked.
    const done = () => {
      asking = false;
      if (again) { again = false; look(); }
    };
    // iOS's answer, or none (failed): none leaves the document's word, unless iOS has said no. Taken whenever it comes,
    // the few seconds over or not, while no newer question was asked.
    const take = (on: boolean | null) => {
      if (stopped || asked !== latest) return;
      if (on === false && asked > heardAt) saidNo = true;
      said = on ?? !saidNo;
      tell();
    };
    const late = setTimeout(() => {
      if (stopped || asked !== latest) return;
      take(null);
      done();
    }, ASK_MS);
    void native.onScreen().then(on => on, () => null).then(on => {
      if (stopped || asked !== latest) return;
      clearTimeout(late);
      // Still this question's turn unless its few seconds ran out first.
      const waited = asking;
      take(on);
      if (waited) done();
    });
  }
  // Native code's word that Ozzie came on screen (iOS's own): any no before it is over, and iOS is asked again.
  const heard = () => { saidNo = false; heardAt = latest; look(); };
  // Asked at once, without waiting for native's word to be heard; asked again once it can be, so Ozzie coming on screen
  // in between is never missed.
  const unsubscribe = page.subscribe(() => look());
  void native.listen(heard).then(
    u => { if (stopped) u(); else { unlisten = u; look(); } },
    () => undefined,
  );
  return {
    visible,
    subscribe(listener) { listeners.add(listener); listener(visible()); return () => { listeners.delete(listener); }; },
    stop() {
      stopped = true;
      unsubscribe();
      unlisten?.();
      unlisten = null;
      listeners.clear();
    },
  };
}

export interface OnScreenDeps {
  /** Whether this page is an iPhone's or iPad's. */
  ios: boolean;
  /** Whether Ozzie is on screen (`withIos` on an iPhone or iPad). */
  screen: WindowVisible;
}

/** Runs `start` once Ozzie is on screen: at once on a Mac or Android; on an iPhone or iPad once `screen` says so.
 *  Returns how to give up waiting. */
export function onScreenFirst(start: () => void, deps: OnScreenDeps): () => void {
  if (!deps.ios) {
    start();
    return () => undefined;
  }
  let done = false;
  /** How to stop being told, once known (one told at once can start launch before it is). */
  let off: (() => void) | null = null;
  const stop = () => {
    done = true;
    off?.();
    off = null;
  };
  off = deps.screen.subscribe(on => {
    if (!on || done) return;
    stop();
    start();
  });
  if (done) stop();
  return stop;
}

let made: OnScreenDeps | null = null;
/** This page's own, made once: the window's word (window-visible.ts), and on an iPhone or iPad iOS's with it. */
export function thisPageOnScreen(): OnScreenDeps {
  if (made) return made;
  const page = createWindowVisible(typeof document === "undefined" ? undefined : document, typeof window === "undefined" ? undefined : window);
  const ios = onPhone() && !onAndroid();
  const screen = ios
    ? withIos(page, { onScreen: () => invoke<boolean>("phone_on_screen"), listen: heard => listen("ozzie:on-screen", heard) })
    : page;
  made = { ios, screen };
  return made;
}

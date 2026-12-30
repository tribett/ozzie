// What one service Ozzie watches is to every page, Ask, the jobs and the copies for other apps, as one named value worked
// out in one place (issues 227 and 229). Each of them asks only the questions at the end of this file, so none can count a
// service another leaves out, or say one waits for its next plan while another says it isn't read yet. Whether its check is
// held is a fact of its own, beside its state: "read, but not counted" is never said as "not read". Pure.
import { waitingText } from "./move-on.js";

export type WatchedState =
  /** The fictional example is open in its place. */
  | "example"
  /** Its check is held and its day hasn't passed: it counts, and nothing else does. */
  | "counts"
  /** Its day has passed and Planning Center has nothing newer planned. */
  | "waiting"
  /** Its day has passed; Planning Center hasn't said yet what comes next. */
  | "passed"
  /** Its day has passed and the church is signed out, so nothing is being asked for. */
  | "signed-out"
  /** The plan it moved on to, or that was just chosen, is being read. */
  | "checking"
  /** Nothing is held of its plan: never read, its read failed, or another plan's check is all there is. */
  | "unread";

export interface WatchedFacts {
  example: boolean;
  signedOut: boolean;
  /** Its own check, of the plan watched now: whether that plan's day is still ahead. Null: none is held. */
  check: "ahead" | "passed" | null;
  /** Whether the day kept of its plan has passed (a relaunch, before any check). */
  over: boolean;
  /** Planning Center has said nothing is planned after its plan. */
  nothingNewer: boolean;
  /** Its plan is being read now. */
  reading: boolean;
}
export function watchedState(f: WatchedFacts): WatchedState {
  if (f.example) return "example";
  if (f.check === "ahead") return "counts";
  if (f.check === "passed" || f.over) return f.signedOut ? "signed-out" : f.nothingNewer ? "waiting" : "passed";
  return f.reading ? "checking" : "unread";
}

/** Whether what its check found counts. */
export const isCounted = (s: WatchedState): boolean => s === "example" || s === "counts";
/** Whether its day has passed. */
export const isOver = (s: WatchedState): boolean => s === "waiting" || s === "passed" || s === "signed-out";
/** Whether "Ozzie is waiting for the next … plan" is said of it (move-on.ts `waitingText`): never once nothing is asked for. */
export const isWaiting = (s: WatchedState): boolean => s === "waiting" || s === "passed";
/** Whether nothing can be vouched for about it: neither counted, nor known to have nothing newer planned. */
export const isUnread = (s: WatchedState): boolean => !isCounted(s) && s !== "waiting";
/** Whether every service watched waits for its next plan: only then may a page, or Ask, say that and nothing more. */
export const allWaiting = (all: readonly WatchedState[]): boolean => all.length > 0 && all.every(isWaiting);

/** What is needed once the church is signed out: the Services page's own words beside its Connect button. */
export const CONNECT_TO_CHECK = "Connect Planning Center to check your own service.";
/** One service watched, for what is said of it. `held`: its own check is (WatchedFacts `check`). */
export interface WatchedOne { name: string | null; state: WatchedState; held: boolean }
/**
 * Why a service isn't counted, in the one line Ask, its panel and the briefings say of it; null when it counts, and when
 * nothing was read of it: each of them then says that in its own words. `ended`: what is said when nothing can be asked for.
 */
export function uncountedLine({ name, state, held }: WatchedOne, ended = CONNECT_TO_CHECK): string | null {
  if (isWaiting(state)) return waitingText(name?.trim() || null);
  return state === "signed-out" && held ? ended : null;
}
/**
 * The same for them all, with none counted: every one's line, `unread` for one not read. Null when nothing was read of any,
 * so "Nothing has been checked yet" is true, and only then. When every one waits, the first one's line says it.
 */
export function noneCounted(all: readonly WatchedOne[], unread: (name: string | null) => string, ended = CONNECT_TO_CHECK): string | null {
  const lines = all.map(one => uncountedLine(one, ended));
  if (all.some(one => isCounted(one.state)) || lines.every(line => line === null)) return null;
  if (allWaiting(all.map(one => one.state))) return lines[0]!;
  return [...new Set(lines.map((line, i) => line ?? unread(all[i]!.name)))].join(" ") + (all.some(one => one.state === "checking") ? " Ozzie is checking Planning Center now." : "");
}

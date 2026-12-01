// The page's side of moving Ozzie to the Applications folder (issue 63; src-tauri/src/install_place.rs). Native code
// finds where this copy runs and does the move; the page asks first, before anything else, only where native code says
// to (a disk image or macOS's temporary place, and never when the login item opened Ozzie), in the fixed words below,
// and sends only the person's click. Every path stays in native code.
import { invoke } from "@tauri-apps/api/core";

/** Where this copy runs (install_place.rs `Opened`). */
export type Opened = "in-place" | "not-an-app" | "disk-image" | "translocated";
/** `asks`: native code's answer to whether the page asks before anything else. */
export interface PlaceView { opened: Opened; asks: boolean }
/** How the click ended (install_place.rs `Moved`). */
export type Moved = "reopening" | "opening-installed" | "in-use" | "taken" | "failed" | "not-needed";

export interface InstallPlaceApi {
  status(): Promise<PlaceView>;
  /** The person's click on Move Ozzie to Applications. On "reopening" or "opening-installed", Ozzie quits shortly. */
  move(): Promise<Moved>;
}
export const installPlace: InstallPlaceApi = {
  status: () => invoke<PlaceView>("install_place"),
  move: () => invoke<Moved>("install_place_move"),
};

/** Ozzie asks before anything else only where native code says it can't keep itself up to date or start with the Mac. */
export function asksToMove(view: PlaceView | null | undefined): boolean {
  return view?.asks === true && (view.opened === "disk-image" || view.opened === "translocated");
}
/** How long the page waits to learn where Ozzie runs before it shows the app as usual. */
export const STATUS_WAIT_MS = 5000;
/** After these, Ozzie quits and opens from Applications: nothing more to press. */
export const leaving = (moved: Moved | null): boolean => moved === "reopening" || moved === "opening-installed";
/** The button stays for another try only where one could help. */
export const canTryAgain = (moved: Moved | null): boolean => moved === null || moved === "in-use" || moved === "failed";

// ---- Words ---------------------------------------------------------------------------------------

/** Owner-approved, word for word (issue 63, 2026-12-01). */
export const INSTALL_GATE = {
  title: "Move Ozzie to your Applications folder",
  body: "Ozzie is open from the download, so it can't keep itself up to date or start with your Mac.",
  move: "Move Ozzie to Applications",
  notNow: "Not now",
} as const;
/** Owner-approved, word for word (2026-12-01): what each ending says, and the line while the move runs. */
export const MOVING = "Moving Ozzie to Applications…";
export const MOVED_TEXT: Readonly<Record<Exclude<Moved, "not-needed">, string>> = Object.freeze({
  reopening: "Ozzie is in your Applications folder now and is reopening from there.",
  "opening-installed": "Ozzie is already in your Applications folder, so that copy is opening now.",
  "in-use": "An older Ozzie is open from your Applications folder. Quit it, then choose Move Ozzie to Applications again.",
  taken: "Something else named Ozzie is already in your Applications folder, so it was left as it is. Choose Not now to keep using Ozzie from here.",
  failed: "Ozzie couldn't be moved to Applications. Try again, or choose Not now.",
});
/** The line under the buttons for an ending; nothing when there is nothing to say. */
export function movedLine(moved: Moved | null): string | null {
  return moved === null || moved === "not-needed" ? null : MOVED_TEXT[moved];
}
/** Endings said as a problem (in the alert region, with the focus moved to them); the others are said as a status. */
export const isProblem = (moved: Moved | null): boolean => moved === "in-use" || moved === "taken" || moved === "failed";

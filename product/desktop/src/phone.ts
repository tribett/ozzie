// Ozzie on iPhone and Android (issue 76; docs/planning/mobile-basics.md). The phone apps load this same page; it tells
// a phone from the Mac once, when the page starts, and marks the page with the `on-phone` class on <html>. Every phone-only
// style (styles.css "Phones") hangs off that class, so the Mac, which never gets it, lays out exactly as before.

/** The class on <html> in the phone apps. */
export const PHONE_CLASS = "on-phone";

/** Whether a web view with this user agent and touch point count is a phone (or tablet) app. Android's and the
 *  iPhone's web views name themselves; an iPad's asks for desktop pages and calls itself a Macintosh, but a Mac's web
 *  view has no touch points. */
export function isPhone(userAgent: string, maxTouchPoints: number): boolean {
  return /\b(Android|iPhone|iPad|iPod)\b/.test(userAgent) || (/\bMacintosh\b/.test(userAgent) && maxTouchPoints > 1);
}

let phonePage = false;
let androidPage = false;
let iPadPage = false;
let tabletPage = false;
/**
 * The least width, in dp (a page's CSS pixels), whichever way it is held, from which an Android device is a tablet:
 * Android's own line (its sw600dp resources, which the app's Android words use too). Owner decision 2026-12-23.
 */
export const TABLET_DP = 600;

/**
 * Marks `root` as a phone page when it is one; nothing on the Mac. `size`: the device's screen (none: never a tablet).
 * `saidIPad`: Ozzie's own word that this is an iPad (phone.rs `make_window`), for a web view that calls it an iPhone.
 * Read once, as Ozzie starts: a folding phone opened later keeps its word until the next start, so everything said in
 * one run, sentences already kept or announced included, names the device alike (review round 49).
 */
export function markPhone(root: { classList: { add(name: string): void } }, nav: { userAgent: string; maxTouchPoints?: number },
  size?: { width: number; height: number }, saidIPad = false): boolean {
  const phone = isPhone(nav.userAgent, nav.maxTouchPoints ?? 0);
  if (phone) root.classList.add(PHONE_CLASS);
  phonePage = phone;
  androidPage = /\bAndroid\b/.test(nav.userAgent);
  iPadPage = phone && !androidPage && (saidIPad || /\b(iPad|Macintosh)\b/.test(nav.userAgent));
  tabletPage = androidPage && size !== undefined && Math.min(size.width, size.height) >= TABLET_DP;
  return phone;
}

/** Whether `markPhone` found this page to be a phone's. Always false on the Mac. */
export function onPhone(): boolean {
  return phonePage;
}

/** Whether `markPhone` found this page to be Android's: the only one with a Back button (back-button.ts). */
export function onAndroid(): boolean {
  return androidPage;
}

/** Whether `markPhone` found this page to be an iPad's (Ozzie says so, or its web view calls itself an iPad or a Macintosh, with touch points). */
export function onIPad(): boolean {
  return iPadPage;
}

/** Whether `markPhone` found this page to be an Android tablet's (a phone app's page all the same: only its words differ). */
export function onTablet(): boolean {
  return tabletPage;
}

/**
 * What a page that takes a plain `phone` (and imports nothing that keeps state: the calendar and church-lists code) is
 * told: false on a Mac, true on an Android phone, "tablet" on an Android tablet, "iPhone" on an iPhone and "iPad" on an
 * iPad, so its phone sentences name the device as the rest of the app does: "this iPad" (review of 2026-12-04, M2),
 * "this iPhone" (owner decision 2026-12-09, item 2), "this tablet" (owner decision 2026-12-23). Nothing of a calendar or a list.
 */
export function phoneKind(): boolean | "iPhone" | "iPad" | "tablet" {
  return iPadPage ? "iPad" : tabletPage ? "tablet" : phonePage && !androidPage ? "iPhone" : phonePage;
}


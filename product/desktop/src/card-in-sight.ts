// Where a field sits on a phone while it is typed in (issues 81 and 163). It reads places and sizes, never words.

/** How long after the keyboard or the field changes the place is put right: the web view scrolls once by itself first. */
export const SETTLE_MS = 150;
const GAP = 12;
/** How far below the top of what is seen of the page the photo is pinned (--card-pin, phone-pages.css). */
const PINNED_AT = 8;
/** A card's other controls, come to with a keyboard or a switch: never one a finger pressed, which must not move under it. */
const CHOSEN = ".cards-item :is(input, textarea, select, button, summary, .cr-img):focus-visible";
const PANES = ".phone-sheet, .ask-panel, .main";
type Span = { top: number; bottom: number };
/**
 * What of the page is free to type in: over the tabs, under the card's photo, and never outside what can be seen (a newer
 * Android web view and an iPhone leave the page its full height under the keyboard, and may move what is seen of it).
 * The photo is pinned over the page only where the whole field fits under it.
 */
export function roomToType(height: number, at: { page: Span; seen: Span; tabs: number | null; photo: number }): Span & { pinned: boolean } {
  const shown = Math.max(at.page.top, at.seen.top), top = shown + GAP, bottom = Math.min(at.page.bottom, at.seen.bottom, at.tabs ?? Infinity) - GAP;
  const under = shown + PINNED_AT + at.photo + GAP;
  const pinned = bottom - under >= height;
  return { top: pinned ? under : top, bottom, pinned };
}
/**
 * How far the page has to go for a field to be whole in its room: down is above 0. A field that doesn't fit takes some of
 * the gaps too; with too little room even so, its top is what shows.
 */
export function wayIntoSight(field: Span, room: Span): number {
  const gap = Math.max(0, Math.min(GAP, (field.bottom - field.top - (room.bottom - room.top)) / 2));
  const top = field.top - (room.top - gap), bottom = field.bottom - (room.bottom + gap);
  return bottom > 0 ? Math.min(bottom, top) : Math.min(0, top);
}
/**
 * A phone: the field being typed in stays in sight, and a card's photo beside it where both fit (`data-typing`
 * pins it, phone-pages.css). With no field being typed in nothing is pinned, so the photo can't cover what a screen
 * reader, a switch or another finger goes to next; what a keyboard goes to next is brought out from under the tabs.
 *
 * The web view brings a field into sight when it is chosen, but not again when the keyboard grows under it (from a phone
 * number's keys to letters) or the page above it changes; it counts what the photo covers as seen, and asked for the
 * "nearest" place it leaves the styles' margins out (web view 133, 2026-12-16). So the way is worked out here. Once a
 * finger has scrolled by itself the page is left where the person put it, until a field is chosen or the room shrinks.
 */
export function keepFieldInSight(page: Window): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined, typing: HTMLElement | null = null, away = false;
  const seen = page.visualViewport, doc = page.document;
  const high = () => Math.min(page.innerHeight, seen?.height ?? Infinity);
  let last = high(), pane: HTMLElement | null = null;
  let compact: HTMLElement | null = null;
  const restorePadding = () => {
    if (compact) compact.style.paddingBlock = "";
    compact = null;
  };
  const clearRoom = () => {
    pane?.style.removeProperty("--keyboard");
    pane?.style.removeProperty("--viewport-top");
    pane?.style.removeProperty("--typing-room");
  };
  let swipe: { pane: Element; top: number } | null = null;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const checkSwipe = () => {
    if (swipe && swipe.pane.scrollTop !== swipe.top) away = true;
  };
  let edges: Span | null = null;
  const settle = (canRestore: boolean) => {
    restorePadding();
    checkSwipe(); // The scroll position can change before its event reaches us.
    const field = doc.activeElement;
    const editable = field?.matches("input:read-write, textarea:read-write") &&
      /^(textarea|text|search|tel|url|email|password|number)$/u.test((field as HTMLInputElement | HTMLTextAreaElement).type);
    const typed = editable && field?.matches(".cards-field .input");
    const main = typed || editable || field?.matches(CHOSEN) ? field!.closest(PANES) as HTMLElement | null : null;
    if (pane !== main) clearRoom();
    pane = main;
    const item = main && typed ? field!.closest(".cards-item") as HTMLElement | null : null;
    if (typing && typing !== item) { delete typing.dataset.typing; typing.style.removeProperty("--card-pin"); }
    if (typing !== item) {
      changes?.disconnect();
      // The page above the field can change while it is typed in: a name looked up, a line of help that is done with.
      if (main && item) for (const part of main.children) changes?.observe(part);
    }
    typing = item;
    if (!field || !main) { edges = null; return; }
    // An iPhone's web view keeps the page's full height under the keyboard but scrolls the whole document up to the field,
    // taking the page's top and a sheet's top under the clock (issue 188); its window then reads as short as what is seen.
    // Ozzie's frame never scrolls as a document, so it is put back, and the keyboard measured against the frame's height:
    // the pane makes room under the field itself, as it does for any keyboard over the page. Zoomed in, the person's own
    // panning of the document is kept; the pane still makes room.
    if (canRestore && editable && page.scrollY > 0 && (seen?.scale ?? 1) <= 1) {
      page.scrollTo(0, 0);
      // The measurements can lag behind scrollTo without a viewport event. Measure once more without scrolling the document.
      schedule(false);
    }
    const full = Math.max(page.innerHeight, doc.documentElement.clientHeight);
    // An overlay keyboard leaves even the last field needing somewhere to scroll. Measure after adding that space:
    // a short sheet grows upwards and Ask's composer sits below the scrolling answers.
    const visible = { top: seen?.offsetTop ?? 0, bottom: seen ? seen.offsetTop + seen.height : page.innerHeight };
    const overlay = editable && high() < full;
    if (!overlay) clearRoom();
    else {
      main.style.setProperty("--keyboard", `${Math.max(0, full - visible.bottom)}px`);
      if (main.matches(".ask-panel")) main.style.setProperty("--viewport-top", `${visible.top}px`);
    }
    const box = main.getBoundingClientRect(), onPage = main.matches(".main");
    const tabs = onPage ? doc.querySelector(".phone-tabs")?.getBoundingClientRect() : null;
    const header = onPage ? main.querySelector(".phone-top")?.getBoundingClientRect() : null;
    const at = { page: box, tabs: tabs && tabs.height > 0 ? tabs.top : null, photo: item?.querySelector(".cr-img")?.getBoundingClientRect().height ?? 0,
      seen: { top: Math.max(visible.top, header?.bottom ?? 0), bottom: visible.bottom } };
    const all = roomToType(Infinity, at);
    let room: Span = all;
    // A tall textarea scrolls internally so the web view can keep the current line visible.
    // Android can resize the window itself. Without an overlay, leave a field that fits at its natural height.
    let available = Math.max(48, Math.floor(all.bottom - all.top));
    if (editable && (overlay || field.getBoundingClientRect().height > available)) {
      const style = page.getComputedStyle(field);
      const line = Math.ceil(parseFloat(style.lineHeight) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth));
      const padded = line + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      // Borrow the outer gaps first. If even that won't fit a line, drop the vertical padding.
      if (padded > all.bottom - all.top + 2 * GAP) {
        compact = field as HTMLElement;
        compact.style.paddingBlock = "0px";
        available = Math.max(available, line);
      } else available = Math.max(available, padded);
      main.style.setProperty("--typing-room", `${available}px`);
    }
    edges = editable ? { top: all.top - GAP, bottom: all.bottom + GAP } : null;
    if (item) {
      item.style.setProperty("--card-pin", `${Math.max(0, at.seen.top - box.top) + PINNED_AT}px`);
      const place = field.getBoundingClientRect(), beside = roomToType(place.bottom - place.top, at);
      // Left where a finger put it, the field may be where the photo would go: then it isn't pinned over it.
      const under = away && place.top < beside.top && place.bottom > box.top;
      item.dataset.typing = beside.pinned && !under ? "beside" : "alone";
      if (beside.pinned) room = beside;
    }
    if (away) return;
    const boxToShow = field.getBoundingClientRect();
    // A compact input still has a minimum touch height. If even the gaps aren't enough,
    // let its edges tuck under the header and keyboard equally so the centered line stays whole.
    const inset = compact && edges && field.matches("input")
      ? Math.max(0, Math.min(GAP, (boxToShow.height - (edges.bottom - edges.top)) / 2)) : 0;
    const way = wayIntoSight({ top: boxToShow.top + inset, bottom: boxToShow.bottom - inset }, room);
    // Moves under a pixel are skipped, except for a compact box already tucked into the gaps: there half a pixel is
    // what keeps its typed line whole (a resize from 101px to 100px). Android's web view keeps the fraction, snapped to
    // device pixels. An iPhone's keeps whole pixels and drops the fraction, so there this changes nothing upward and a
    // whole pixel downward (not seen on a phone either way).
    if (Math.abs(way) >= 1 || (inset > 0 && Math.abs(way) >= 0.25)) {
      main.scrollBy({ top: way });
      // Its scroll event comes later. Count only movement beyond where we put it.
      if (swipe?.pane === main) swipe.top = main.scrollTop;
    }
  };
  const schedule = (canRestore: boolean) => {
    clearTimeout(timer);
    timer = setTimeout(() => settle(canRestore), SETTLE_MS);
  };
  const soon = () => schedule(true);
  const changes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(soon);
  const chosen = () => { swipe = null; away = false; soon(); };
  const tapped = (e: Event) => {
    checkSwipe();
    const field = doc.activeElement;
    if (!away || !edges || !field || e.target !== field) return;
    // A caret tap anywhere inside the visible edges needs no extra gap or pinned photo.
    const rect = field.getBoundingClientRect();
    if (rect.top < edges.top || rect.bottom > edges.bottom) chosen();
  };
  const resized = () => { const now = high(); if (now < last) chosen(); else soon(); last = now; };
  // A swipe inside the photo or request can pass through at either end. Only yield if the page itself moves.
  const moved = (e: Event) => {
    const target = (e.target as Element | null)?.closest?.(PANES);
    if (!target || away) return;
    swipe ??= { pane: target, top: target.scrollTop };
    clearTimeout(expiry); expiry = setTimeout(() => { swipe = null; }, SETTLE_MS);
  };
  const scrolled = (e: Event) => {
    if (e.target === swipe?.pane) checkSwipe();
    if (away && (e.target as Element | null)?.matches?.(".main")) soon();
  };
  const passive = { passive: true } as const, within = { passive: true, capture: true } as const;
  page.addEventListener("resize", resized); page.addEventListener("focusin", chosen); page.addEventListener("focusout", soon);
  seen?.addEventListener("resize", resized); seen?.addEventListener("scroll", soon);
  page.addEventListener("touchmove", moved, passive); page.addEventListener("wheel", moved, passive);
  page.addEventListener("click", tapped, within);
  page.addEventListener("scroll", scrolled, within);
  return () => {
    clearTimeout(timer); clearTimeout(expiry); changes?.disconnect(); restorePadding(); clearRoom();
    page.removeEventListener("resize", resized); page.removeEventListener("focusin", chosen); page.removeEventListener("focusout", soon);
    seen?.removeEventListener("resize", resized); seen?.removeEventListener("scroll", soon);
    page.removeEventListener("touchmove", moved); page.removeEventListener("wheel", moved);
    page.removeEventListener("click", tapped, within);
    page.removeEventListener("scroll", scrolled, within);
  };
}

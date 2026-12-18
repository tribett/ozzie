// One polite announcer for the whole app (accessibility audit S4, WCAG 4.1.3): a single visually hidden status line that
// stays on the page, so VoiceOver says one short sentence when something the leader did finishes somewhere it can't see
// (Check now ending, a decision or its Undo moving a card, a "Looks good — I'll send it" mark made or taken back, a card
// set aside on Today). Today's own announcer moved up here. A page says a sentence with `useAnnounce()`; nothing here is
// sent anywhere, and the words are the page's own.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

type Announce = (text: string) => void;
const AnnounceContext = createContext<Announce | null>(null);
const UnsayContext = createContext<Announce | null>(null);
const quiet: Announce = () => undefined;

/** Says `text` once, politely. Outside the app (a page drawn on its own in a test), nothing is said. */
export function useAnnounce(): Announce {
  return useContext(AnnounceContext) ?? quiet;
}

/** Takes `text` back off the status line if it is still there: what it said is no longer so. */
export function useUnsay(): Announce {
  return useContext(UnsayContext) ?? quiet;
}

/** How long a sentence stays on the page once said: long enough to be read out, then gone. */
export const SAID_FOR_MS = 10_000;

/**
 * The status line, and the way to it for everything under it. The same sentence twice in a row is still said twice: the
 * line's words change by a no-break space, which VoiceOver doesn't read.
 * Once said it goes: left there, someone reading by touch met "Back in Needs you." at the end of every page after it
 * (TalkBack pass, issue 132).
 */
export function Announcer({ children }: { children: ReactNode }) {
  const [said, setSaid] = useState("");
  const announce = useCallback<Announce>(text => setSaid(before => before === text ? `${text} ` : text), []);
  const unsay = useCallback<Announce>(text => setSaid(now => now.trim() === text ? "" : now), []);
  useEffect(() => {
    if (!said) return;
    const gone = setTimeout(() => setSaid(""), SAID_FOR_MS);
    return () => clearTimeout(gone);
  }, [said]);
  return <AnnounceContext.Provider value={announce}><UnsayContext.Provider value={unsay}>
    {children}
    <p className="sr-only" role="status" aria-live="polite">{said}</p>
  </UnsayContext.Provider></AnnounceContext.Provider>;
}

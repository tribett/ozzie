// Ozzie's frame on a phone (owner decision 2026-12-09, phone-native design 1 and 5): four tabs at the bottom (Today,
// Services, Visitor cards, More) in place of the Mac's sidebar, a bar at the top (Find and Ask on Today; the way back to
// More on the pages under it), and More's list of the other pages, each opening its page as it is. An iPhone's tabs float
// over the page and its titles are large; Android's are Material's navigation bar and top app bar (phone-shell.css). The
// Mac never draws any of this: App keeps its sidebar there, unchanged.
import type { ReactNode, Ref } from "react";
import { Icon } from "./icons.js";
import { AskIcon } from "./ask-panel.js";

/** The four tabs, by the App's page names. */
export type PhoneTab = "today" | "sunday" | "cards" | "more";
/** More's pages, in the order its list shows them (owner decision 2026-12-09, design 5). */
export const MORE_PAGES = ["rules", "lists", "activity", "automatic", "connection"] as const;
export type MorePage = (typeof MORE_PAGES)[number];
/** The tab a page is under: Today, Services and Visitor cards are their own; every other page is under More. */
export const tabOf = (page: string): PhoneTab => page === "today" || page === "sunday" || page === "cards" ? page : "more";
/** More's own name, as its tab and its title say it. */
export const MORE = "More";

interface Entry { id: string; label: string; icon: string }
/** A count beside an entry: the number shown, and what a screen reader says after the entry's name. */
export interface Count { n: number; said: string }

/** The tab bar: a link per tab, the current one marked, each a 48-point target at least (phone-shell.css). */
export function PhoneTabs({ tabs, current, counts, onTab, inert }: {
  tabs: readonly Entry[]; current: PhoneTab; counts: Partial<Record<string, Count>>; onTab: (tab: PhoneTab) => void; inert?: boolean;
}) {
  return <nav className="phone-tabs" aria-label="Pages" inert={inert}>
    {tabs.map(t => {
      const count = counts[t.id];
      return <a key={t.id} href={`#${t.id}`} className="phone-tab" aria-current={current === t.id ? "page" : undefined}
        onClick={e => { e.preventDefault(); onTab(t.id as PhoneTab); }}>
        <span className="phone-tab-pill"><Icon name={t.icon} />{count && count.n > 0 && <span className="phone-tab-badge" aria-hidden="true">{count.n}</span>}</span>
        <span className="phone-tab-label">{t.label}</span>
        {count && count.n > 0 && <span className="sr-only">, {count.said}</span>}
      </a>;
    })}
  </nav>;
}

/** The bar over a page: on a page under More, the way back to it; on Today, Find and Ask. */
export function PhoneTop({ back, find, ask, askRef, askOpen }: {
  back?: { label: string; onPress: () => void } | null;
  find?: (() => void) | null; ask?: (() => void) | null;
  askRef?: Ref<HTMLButtonElement>; askOpen?: boolean;
}) {
  if (!back && !find && !ask) return null;
  return <div className="phone-top">
    {back && <button type="button" className="phone-back" onClick={back.onPress}><Icon name="chev" /><span>{back.label}</span></button>}
    <span className="spacer" />
    {(find || ask) && <div className="phone-top-acts">
      {find && <button type="button" className="phone-top-btn" aria-haspopup="dialog" onClick={find}><Icon name="search" /><span className="sr-only">Find</span></button>}
      {ask && <button type="button" ref={askRef} className="phone-top-btn" aria-expanded={askOpen} aria-controls="ask-panel" onClick={ask}>
        <AskIcon /><span className="sr-only">Ask Ozzie</span></button>}
    </div>}
  </div>;
}

/** A row of More's list, by its page: where a screen reader goes back to when the page it opened is left. */
export const moreRowId = (page: string) => `more-row-${page}`;

/** More: its pages as a list, each opening its page; then what the Mac's sidebar says at its foot. */
export function MoreList({ entries, counts, onOpen, foot, actions }: {
  entries: readonly Entry[]; counts: Partial<Record<string, Count>>; onOpen: (id: string) => void; foot: ReactNode; actions?: ReactNode;
}) {
  return <div className="col phone-more">
    <h1 className="h1" tabIndex={-1}>{MORE}</h1>
    <ul className="phone-list">{entries.map(e => {
      const count = counts[e.id];
      return <li key={e.id}><a id={moreRowId(e.id)} href={`#${e.id}`} className="phone-list-row" onClick={ev => { ev.preventDefault(); onOpen(e.id); }}>
        <span className="phone-list-icon"><Icon name={e.icon} /></span><span className="phone-list-label">{e.label}</span>
        {count && count.n > 0 && <span className="count"><span aria-hidden="true">{count.n}</span><span className="sr-only">, {count.said}</span></span>}
        <Icon name="chev" /></a></li>;
    })}</ul>
    {actions}
    <div className="phone-more-foot">{foot}</div>
  </div>;
}

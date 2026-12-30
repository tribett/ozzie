// The Services page when Ozzie watches more than one service (owner decision 2026-11-19: "some churches have multiple
// services and we need to account for that"): the page's question once, how many things need a decision across all of
// them (the same count as the sidebar and Today), one Check now for every service, then each service in date order, each
// headed by its own name with its date, times and findings (sunday-page.tsx `part`). Names are Planning Center's own
// service names and people's names resolve on this Mac only, as on the one-service page.
import { useId, type ReactNode } from "react";
import { SERVICES_QUESTION } from "../../../core/src/service-day.js";
import { onPhone } from "./phone.js";
import { SERVICE_UNNAMED } from "./sunday-page.js";

const andList = (items: readonly string[]) => items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}`;
const things = (n: number) => n === 1 ? "1 thing needs" : `${n} things need`;
/**
 * "3 things need a decision across 2 services, and 1 is worth a look." Counts of items, never of people. Not all of it read
 * (`incomplete`) and nothing found: the one-service page's words for that, never "Nothing needs a decision".
 */
function acrossText(c: { decisions: number; looks: number }, services: number, incomplete: boolean): string {
  if (incomplete && !c.decisions) return `Nothing in what was read needs a decision${c.looks ? ` and ${c.looks} ${c.looks === 1 ? "is" : "are"} worth a look` : ""}.`;
  const lead = c.decisions ? `${things(c.decisions)} a decision across ${services} services` : `Nothing needs a decision across ${services} services`;
  return `${lead}${c.looks ? `, and ${c.looks} ${c.looks === 1 ? "is" : "are"} worth a look` : ""}.`;
}

/**
 * The page's own line: the count across the services counted, or with one of them left and the church's follow-ups counted
 * beside it, that same count in the one-service page's words ("3 things need a decision and 1 is worth a look."), so it is
 * the sidebar's and Today's. With one service left to count, or none, and nothing beside it, its own part says it: never
 * "Nothing needs a decision" for them all.
 */
export function servicesLine(c: { decisions: number; looks: number } | null, counted: number, watched: number, followUpsToo: boolean, incomplete = false): string | null {
  if (!c) return null;
  if (counted > 1 || counted === watched) return acrossText(c, counted, incomplete);
  if (counted !== 1 || !followUpsToo) return null;
  return c.decisions ? `${things(c.decisions)} a decision${c.looks ? ` and ${c.looks} ${c.looks === 1 ? "is" : "are"} worth a look` : ""}.`
    : `${c.looks} ${c.looks === 1 ? "thing is" : "things are"} worth a look.`;
}

/** One watched service's part of the page: its date to order by ("YYYY-MM-DD", null when not known), its day as said, and the part itself. */
export interface ServicePart { key: string; label?: string | null; date: string | null; dayText: string | null; node: ReactNode }

/** Earliest first; a service whose date isn't known yet after the rest, in the order they were added. */
export const inDateOrder = <T extends Pick<ServicePart, "date">>(parts: readonly T[]): T[] =>
  parts.map((p, i) => ({ p, i })).sort((a, b) => a.p.date && b.p.date ? a.p.date.localeCompare(b.p.date) || a.i - b.i : a.p.date ? -1 : b.p.date ? 1 : a.i - b.i).map(x => x.p);

export function ServicesPage({ parts, line, controls, watch }: {
  parts: readonly ServicePart[];
  /** What the page says of them all (`servicesLine`): the same count as the sidebar and Today. Null before any check. */
  line: string | null;
  /**
   * What the check is and what can be done with it, once for every service (sunday-page.tsx PageControls): the live read
   * and when it was checked, Check now, the last saved check, connecting or checking, and why a check failed.
   */
  controls: ReactNode;
  /** Which services Ozzie watches, and Watch another service (watch-another.tsx). */
  watch?: ReactNode;
}) {
  const pillBase = useId();
  const phone = onPhone();
  const ordered = inDateOrder(parts);
  const days = [...new Set(ordered.flatMap(p => p.dayText ? [p.dayText] : []))];
  const pills = phone && ordered.length >= 2;
  return <div className="col services">
    {days.length > 0 && <p className="eyebrow">{andList(days)}</p>}
    <h1 className="h1">{SERVICES_QUESTION}</h1>
    {line && <p className="lede">{line}</p>}
    {controls}
    {pills && <nav className="phone-service-pills" aria-label="Services">
      {ordered.map((p, i) => <a key={p.key} href={`#${pillBase}-${i}`} className="phone-service-pill">{p.label ?? SERVICE_UNNAMED}</a>)}
    </nav>}
    {ordered.map((p, i) => <div key={p.key} id={pills ? `${pillBase}-${i}` : undefined} className="service-part-wrap">{p.node}</div>)}
    {watch && <section className="stack" aria-labelledby="services-watch-title">
      <h2 id="services-watch-title" className="h3">Which services Ozzie watches</h2>
      {watch}
    </section>}
  </div>;
}

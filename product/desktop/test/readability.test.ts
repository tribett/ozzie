// Readable for old eyes and hands (audit items 22, 27 and 29): a card's main actions with the rest under More choices,
// the calm rewording notice, Settings' index, and the CSS rules that keep text, targets and the sidebar readable.
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
import { MoreChoices, SundayPage } from "../src/sunday-page.js";
import { buildSundayBrief, type SundayBrief } from "../../../core/src/sunday-brief.js";
import { nov22Capture, PEOPLE, TEAMS } from "../../../core/src/fictional-sunday.js";
import type { FeedbackEntry } from "../../../core/src/finding-feedback.js";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import { fictionalOperations } from "../../../core/src/fictional-operations.js";
import type { SundayOperations } from "../../../core/src/operations-capture.js";
import type { FeedbackSource } from "../src/finding-feedback.js";
import { ConnectionPage, SavedRecordings, SETTINGS_SECTIONS } from "../src/connection-page.js";
import { SiriShortcutsSection } from "../src/siri-shortcuts-section.js";
import { DEFAULT_PREFS } from "../src/proactive.js";

const names = nov22Capture().names;
const rules: SundayRules = { sundayLeads: [], checkInAfterSundaysInARow: 3 };
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replaceAll("&quot;", "\"").replace(/\s+/g, " ");
const feedback: FeedbackSource = { entries: [], onEntries: () => undefined };
function page(b: SundayBrief, operations: SundayOperations | null = null, entries: FeedbackEntry[] = []) {
  return renderToStaticMarkup(React.createElement(SundayPage, {
    brief: b, names, busy: false, problem: "", sender: "Pat", connected: false, hasRecording: false, configured: false,
    canReword: false, decisions: [], onDecisions: () => undefined, operations, onCheck: () => undefined, onRecording: () => undefined, onExample: () => undefined,
    feedback: entries.length ? { entries, onEntries: () => undefined } : feedback,
  }));
}
/** A card's text as seen with every More choices closed: each hidden fold's box taken out, to its own closing tag. */
function shown(card: string): string {
  let out = card;
  for (let at = out.search(/<div id="[^"]+" class="more-body" hidden="">/u); at >= 0; at = out.search(/<div id="[^"]+" class="more-body" hidden="">/u)) {
    let depth = 0, i = at;
    for (const m of out.slice(at).matchAll(/<div\b|<\/div>/gu)) { depth += m[0] === "</div>" ? -1 : 1; if (depth === 0) { i = at + m.index! + m[0].length; break; } }
    out = out.slice(0, at) + out.slice(i);
  }
  return text(out);
}
/** Each finding card's markup, in page order. */
const cards = (html: string) => html.split("<article").slice(1).map(a => a.slice(0, a.indexOf("</article>")));

describe("More choices (audit item 29)", () => {
  it("is a button that says it's closed and names what it opens; the choices are in the page, hidden until it opens", () => {
    const html = renderToStaticMarkup(React.createElement(MoreChoices, { children: React.createElement("button", { type: "button" }, "Covered outside Planning Center") }));
    const m = /<button type="button" class="btn btn-quiet btn-sm more-toggle" aria-expanded="false" aria-controls="([^"]+)">.*More choices<\/button><div id="([^"]+)" class="more-body" hidden="">/u.exec(html);
    expect(m).not.toBeNull();
    expect(m![1]).toBe(m![2]);
    expect(html).toContain(">Covered outside Planning Center</button>");
    // Opened, it says so and nothing is hidden.
    const open = renderToStaticMarkup(React.createElement(MoreChoices, { startOpen: true, children: "x" }));
    expect(open).toContain('aria-expanded="true"');
    expect(open).not.toMatch(/\shidden=/u);
  });

  const b = { ...buildSundayBrief(nov22Capture(), { ...rules, sundayLeads: [{ team_id: TEAMS.nursery, lead_position: "Nursery Lead" }] }, nov22Capture().completed_at, true) };
  const html = page(b, fictionalOperations());
  const all = cards(html);

  it("each card shows at most two main actions before More choices, and Why I flagged this stays in view", () => {
    expect(all.length).toBeGreaterThanOrEqual(4);
    for (const card of all) {
      const row = card.indexOf('class="find-next card-actions"');
      if (row < 0) continue;
      const fold = card.indexOf('class="more-choices"', row);
      const main = card.slice(row, fold < 0 ? undefined : fold);
      expect((main.match(/<button/gu) ?? []).length, text(card).slice(0, 80)).toBeLessThanOrEqual(2);
      // Why I flagged this is outside the fold: after the hidden box closes, not inside it.
      if (card.includes("Why I flagged this") && fold >= 0) {
        const body = card.indexOf('class="more-body" hidden=""');
        expect(body).toBeGreaterThan(fold);
        expect(card.lastIndexOf("Why I flagged this")).toBeGreaterThan(body);
      }
    }
  });

  it("an open role shows who could help and its leader note; for this Sunday only and telling Ozzie wait under More choices; nothing is removed", () => {
    const greeter = all.find(c => text(c).includes("Greeter still needs"))!;
    const t = text(greeter);
    expect(t).toMatch(/Hide people More choices For this Sunday only: Covered outside Planning Center Not needed this Sunday This isn't right Always tell me right away Put this in the briefing/u);
    const body = greeter.indexOf('class="more-body" hidden=""');
    for (const words of ["Covered outside Planning Center", "Not needed this Sunday", "This isn&#x27;t right", "Always tell me right away", "Put this in the briefing"]) {
      expect(greeter.indexOf(words), words).toBeGreaterThan(body);
    }
    // A role with no one to list still offers its leader note as a main action.
    const nursery = text(all.find(c => text(c).includes("Nursery still needs"))!);
    expect(nursery).toMatch(/Prepare a note to the team's leader More choices/u);
  });

  it("a lead question keeps “Yes, that's expected” as the one filled button; rooms, follow-ups and groups put telling Ozzie under More choices", () => {
    const lead = all.find(c => text(c).includes("No one is scheduled to lead"))!;
    expect(lead).toMatch(/class="btn btn-sm btn-primary">Yes, that&#x27;s expected<\/button>/u);
    const others = ["has overlapping bookings", "has no owner", "has a group meeting"].map(kind => [kind, all.find(x => text(x).includes(kind))] as const).filter(([, c]) => c);
    expect(others.length).toBeGreaterThanOrEqual(2);
    for (const [kind, c] of others) expect(text(c!), kind).toMatch(/More choices (This isn't right|Stop flagging this|Put this in the briefing)/u);
  });

  it("what a Church rule already does for a card is state, shown with More choices closed, beside the note it opened (review F, L-5)", () => {
    // Lyrics' request was sent and has no answer: a rule prepares the reminder, and open roles are told right away.
    const capture: SundayCapture = nov22Capture();
    const members = capture.reads.find(r => r.collection === "team_members")!.body!.data as { id: string; attributes: Record<string, unknown> }[];
    members.find(m => m.id === "403")!.attributes.notification_sent_at = "2026-11-18T12:00:00Z";
    const AT = "2026-11-20T15:10:00Z";
    const entries: FeedbackEntry[] = [
      { type: "always", id: "a", kind: "pending", at: AT, action: "prepare-reminder", scope: { team_id: TEAMS.lyrics, position: "Lyrics" }, labels: {} },
      { type: "urgency", id: "u", kind: "needs-people", at: AT, level: "right-away" },
    ];
    const html = page(buildSundayBrief(capture, { ...rules, feedback: entries }, capture.completed_at, true), null, entries);
    const lyrics = cards(html).find(c => text(c).includes(`${names[PEOPLE.lyricsPending]} is pending for Lyrics`))!;
    const reason = "Prepared because of your Church rule: “Always prepare a reminder note when a request for Lyrics has no answer yet.”";
    // Out of the closed fold, once, right before the reminder it explains.
    expect(text(lyrics).split(reason)).toHaveLength(2);
    expect(shown(lyrics)).toContain(reason);
    expect(shown(lyrics).indexOf(reason)).toBeLessThan(shown(lyrics).indexOf("Draft only. Nothing has been sent."));
    // How soon Ozzie tells: also in view with the fold closed, on each open role's card, and said once.
    const greeter = cards(html).find(c => text(c).includes("Greeter still needs"))!;
    expect(shown(greeter)).toMatch(/Ozzie tells you right away about /u);
    expect(text(greeter).match(/Ozzie tells you right away about /gu)).toHaveLength(1);
  });

  it("the rewording notice is calm: an info box that says what happened, not a red alert", () => {
    const src = readFileSync(new URL("../src/sunday-page.tsx", import.meta.url), "utf8");
    const draft = src.slice(src.indexOf("export function Draft("), src.indexOf("export function DraftBox("));
    expect(draft).toContain('{problem && <div role="status" className="panel-info reword-note"><Icon name="info" small /><p>{problem}</p></div>}');
    expect(draft).not.toContain('className="problem"');
  });
});

describe("Settings is findable (audit item 27)", () => {
  const settings = { clientId: "fictional-client", organization: "1001", serviceTypeId: "1500", planId: "92902197" };
  const render = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(ConnectionPage, {
    status: null, settings, onSettings: () => {}, onStatus: () => {}, prefs: DEFAULT_PREFS, onAutomatic: () => {}, onSetup: () => {}, onLists: () => {},
    phone: React.createElement("section", { className: "find", "aria-labelledby": "phone-title" }, React.createElement("h3", { id: "phone-title" }, "A notice on your phone")),
    calendars: React.createElement("section", { className: "settings-sec", "aria-labelledby": "calendars-title" }, React.createElement("h2", { id: "calendars-title" }, "Calendars")),
    sharing: { on: false, onChange: () => {} }, ...extra,
  }));
  const html = render();

  it("starts with a short index: a labelled list of links, one to each section's heading, in the page's own order", () => {
    const nav = /<nav class="settings-index" aria-labelledby="settings-index-title"><h2 id="settings-index-title" class="eyebrow">On this page<\/h2><ul>(.*?)<\/ul><\/nav>/u.exec(html);
    expect(nav).not.toBeNull();
    const links = [...nav![1]!.matchAll(/<a href="#([^"]+)">.*?<\/svg>([^<]+)<\/a>/gu)].map(m => [m[1]!, m[2]!.replaceAll("&amp;", "&")] as const);
    expect(links.map(([, label]) => label)).toEqual(["Planning Center and which services Ozzie watches", "Your name on notes", "AI help", "What Ozzie runs and notices",
      "Calendars", "Church lists", "Other AI apps, Spotlight and Shortcuts", "Saved checks", "Check my setup"]);
    // Each link's target is a heading on the page, after the index, in the same order as the links.
    const at = links.map(([id]) => html.search(new RegExp(`<h[23] id="${id}"`, "u")));
    expect(at.every(i => i > (nav!.index ?? 0))).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const [id, label] of links) expect(html).toMatch(new RegExp(`<h2 id="${id}"[^>]*>${label.replace("&", "&amp;")}</h2>`, "u"));
  });

  it("names Updates only when there is an Updates section, and Other AI apps only when it can be set", () => {
    const bare = renderToStaticMarkup(React.createElement(ConnectionPage, { status: null, settings, onSettings: () => {}, onStatus: () => {}, phone: null }));
    expect(bare).not.toContain('href="#other-ai-title"');
    expect(bare).not.toContain('href="#updates-title"');
    expect(bare).not.toContain('href="#setup-again"');
    expect(render({ updates: React.createElement("section", { "aria-labelledby": "updates-title" }, React.createElement("h2", { id: "updates-title" }, "Updates")) }))
      .toContain('href="#updates-title"');
  });

  it("moves within the page pane by each section's own element, never with scrollIntoView or a look-up in the page, and gives it the keyboard focus", () => {
    const src = readFileSync(new URL("../src/connection-page.tsx", import.meta.url), "utf8");
    // `align` puts a section in place (also again while Settings opened at one settles, review L6); `go` then focuses it.
    const go = src.slice(src.indexOf("  const align = (id: string) => {"), src.indexOf("  const candidates ="));
    expect(go).toContain("pane.scrollTop += place.getBoundingClientRect().top - pane.getBoundingClientRect().top - 16;");
    expect(go).toContain("const go = (id: string) => align(id)?.focus({ preventScroll: true });");
    // Lists and notes stay on this Mac: Settings reads nothing off the page (core/test/sources/stays-on-this-mac.test.ts).
    expect(src).not.toMatch(/\.scrollIntoView\(|querySelector|getElementById|\.closest\(/u);
    // Every heading the index moves to can take the focus.
    // Calendars, Updates and Other church systems are slots App fills (system-settings.tsx holds the last one's heading);
    // the privacy policy row is a phone's only (public release, owner decision 2026-12-19), and this is a Mac's page.
    for (const { id } of SETTINGS_SECTIONS.filter(s => !["calendars-title", "updates-title", "systems-title", "privacy-title"].includes(s.id))) expect(html).toMatch(new RegExp(`<h2 id="${id}" class="h3" tabindex="-1">`, "u"));
    expect(html).toMatch(/<div class="settings-slot" tabindex="-1" role="group" aria-labelledby="calendars-title">/u);
    expect(html).not.toContain("privacy-title");
  });

  it("groups the phone notice under what Ozzie runs and notices, and Siri and Shortcuts beside other AI apps", () => {
    const t = text(html);
    expect(t).toMatch(/What Ozzie runs and notices Keeping watch .* A notice on your phone Calendars/u);
    expect(t).toMatch(/Other AI apps, Spotlight and Shortcuts Other AI apps /u);
    expect(text(renderToStaticMarkup(React.createElement(SiriShortcutsSection, { on: false, onChange: () => {}, problem: null, path: null, actions: false }))))
      .toMatch(/^ Siri and Shortcuts /u);
  });

  it("forgetting things on this Mac reads apart from other buttons, without a red fill", () => {
    const saved = renderToStaticMarkup(React.createElement(SavedRecordings, { count: 2, onDelete: () => {}, sharing: false, confirming: true }));
    expect(saved).toMatch(/class="btn btn-forget btn-sm"[^>]*>Delete saved checks<\/button>/u);
    expect(saved).toMatch(/class="btn btn-forget btn-sm"[^>]*>Yes, delete them<\/button>/u);
  });
});

describe("readable text, targets and zoom in the CSS (audit item 22)", () => {
  const raw = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
  const hearth = raw("hearth.css"), styles = raw("styles.css");
  const css = [hearth, styles, raw("calendars.css"), raw("church-lists.css")].join("\n");

  it("sizes text from Hearth's tokens: body 16px, secondary 15px, nothing under 14px", () => {
    expect(hearth).toMatch(/--t-xs:14px;--t-sm:15px;--t-md:16px;--t-lg:18px;/u);
    expect(hearth).toMatch(/font-family:var\(--f-ui\);font-size:var\(--t-md\);line-height:1\.5;/u);
    for (const [rule, token] of [[".small{", "--t-sm"], [".input-help{", "--t-sm"], [".find-body{", "--t-md"], [".lede{", "--t-lg"], [".eyebrow{", "--t-xs"]] as const) {
      const at = hearth.indexOf(rule);
      expect(at, rule).toBeGreaterThan(-1);
      expect(hearth.slice(at, hearth.indexOf("}", at)), rule).toContain(`var(${token})`);
    }
    // No literal size under 14px anywhere except Ask's own section (the Ask lane's).
    const ask = /^\.oz \.ask-[^{]*\{[^}]*\}$/gmu;
    const small = [...css.replace(ask, "").matchAll(/font(?:-size)?:[^;}]*?\b(\d+(?:\.\d+)?)px/gu)].map(m => Number(m[1])).filter(n => n < 14);
    expect(small).toEqual([]);
  });

  it("keeps running text to about 70 characters a line", () => {
    expect(styles).toMatch(/\.oz \.lede, \.oz \.find-body, \.oz \.col p\.small, \.oz \.input-help \{ max-width: 34em; \}/u);
  });

  it("draws selects 44px tall instead of WebKit's native 22px one", () => {
    const select = /\.oz select \{([^}]*)\}/u.exec(styles)?.[1] ?? "";
    expect(select).toMatch(/-webkit-appearance: none; appearance: none;/u);
    expect(select).toMatch(/min-height: 44px/u);
  });

  it("keeps the sidebar's words at every width: no icon-only rail, a Menu bar when narrow, nothing in the sidebar shrinks", () => {
    expect(styles).not.toMatch(/\.nav-label[^{]*\{[^}]*clip: rect/u);
    expect(styles).not.toContain("content: attr(data-label)");
    expect(styles).toMatch(/\.oz \.side > \* \{ flex-shrink: 0; \}/u);
    const narrow = styles.slice(styles.search(/@media \(max-width: 760px\) \{\s*\.oz \.shell, /u));
    expect(narrow).toMatch(/\.oz \.side-menu \{ display: inline-flex; \}/u);
    expect(narrow).toMatch(/\.oz \.side\.is-menu \.nav \{ display: grid;/u);
    // Ask docks beside the page whenever the page keeps the 596px it has in the smallest window (900px), the default
    // 1280-point window included, so nothing is hidden under it (accessibility audit S1); narrower, it lies over the page.
    expect(styles).toMatch(/@media \(min-width: 1280px\) \{\s*\.oz \.shell\.shell-ask \{ grid-template-columns: var\(--w-side\) minmax\(0,1fr\) 380px; \}/u);
  });

  it("a narrow window keeps the sidebar's two lines: under Menu with the pages, and the church in use in the bar (review F, L-6)", () => {
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    // Menu controls one box: the pages, then that Ozzie only reads and the church in use.
    const box = app.slice(app.indexOf('<div id="side-nav" className="side-pages">'), app.indexOf('className="btn btn-secondary ask-entry"'));
    expect(app).toContain('aria-expanded={menu} aria-controls="side-nav"');
    expect(box).toContain('<nav className="nav" aria-label="Pages">');
    // The promise line comes from promises.ts (onboarding spec §0.2), its on form only while connected with adding people
    // on (planning-center-changes.ts SIDEBAR_ON); the AI line follows the church (§4.4). Both forms are drawn word for word,
    // on a Mac and on a phone, in phone-sweep-app.test.ts.
    // The line itself is App's `promiseLine` (also at the foot of a phone's More), pinned word for word in
    // planning-center-changes.test.ts.
    expect(app).toMatch(/const promiseLine = staysOnPhone\(changesShownOn \? onDevice\(SIDEBAR_ON, SIDEBAR_ON_PHONE\)\s*: `\$\{promise\("readsShort", offPc \? "A" : BUILD_FORM\)\} The names Ozzie reads stay on \$\{thisDevice\(\)\}\.`, "them"\);/u);
    expect(box).toMatch(/<div className="side-foot">\s*<p className="quiet-note">.*\{promiseLine\}<\/span><\/p>\s*<p className="small side-org">\{churchLine\}<\/p>\s*(?:\{\/\*[^*]*\*\/\}\s*)+\{askShown && !onGenesis && !onPhone\(\) && <div className="small side-ai"><AiLine /u);
    expect(app).toContain('<p className="small side-bar-org">{churchLine}</p>');
    const narrow = styles.slice(styles.search(/@media \(max-width: 760px\) \{\s*\.oz \.shell, /u));
    const block = narrow.slice(0, narrow.indexOf("\n}\n"));
    expect(block).toMatch(/\.oz \.side\.is-menu \.side-pages \{ display: flex;/u);
    expect(block).toMatch(/\.oz \.side-bar-org \{ display: block;[^}]*text-overflow: ellipsis;/u);
    expect(block).not.toMatch(/side-foot[^{]*\{[^}]*display: none/u);
    // Wide: the box steps aside and the two lines sit at the sidebar's foot, under Ask Ozzie.
    expect(styles).toMatch(/\.oz \.side-pages \{ display: contents; \}\s*\.oz \.side-foot \{ order: 2; \}/u);
  });

  it("honours Increase contrast in light and dark, and Reduce motion for every element", () => {
    const more = styles.slice(styles.indexOf("@media (prefers-contrast: more) {"));
    expect(more.length).toBeLessThan(styles.length);
    expect(more).toMatch(/\.oz \{ --ink-2:#3A3226; --ink-3:#3A3226;/u);
    expect(more).toMatch(/\.oz\.dark, \.oz \.dark \{ --ink-2:/u);
    expect(more).toMatch(/text-decoration: underline/u);
    expect(more).toMatch(/outline-width: 4px/u);
    expect(styles).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.oz \*, \.oz \*::before, \.oz \*::after \{ transition-duration: 0s !important; animation-duration: 0s !important;/u);
    expect(styles).toMatch(/@media \(prefers-reduced-transparency: reduce\)/u);
  });

  it("keeps Settings' index links and every other quiet underline target underlined under Increase contrast on Mac", () => {
    type El = { tagName: string; attrs: Map<string, string>; childNodes: El[]; parentNode: El | null; getAttribute: (name: string) => string | null };
    const attr = (n: El | undefined, a: string) => n?.getAttribute(a) ?? null;
    const classed = (n: El, c: string) => (attr(n, "class") ?? "").split(/\s+/u).includes(c);
    const all = (n: El): El[] => {
      const out: El[] = [];
      const stack: El[] = [n];
      while (stack.length) {
        const cur = stack.pop()!;
        out.push(cur);
        for (let i = cur.childNodes.length - 1; i >= 0; i--) stack.push(cur.childNodes[i]!);
      }
      return out;
    };
    const someDescendant = (root: El, pred: (el: El) => boolean): boolean => {
      const stack: El[] = [];
      for (let i = root.childNodes.length - 1; i >= 0; i--) stack.push(root.childNodes[i]!);
      while (stack.length) {
        const cur = stack.pop()!;
        if (pred(cur)) return true;
        for (let i = cur.childNodes.length - 1; i >= 0; i--) stack.push(cur.childNodes[i]!);
      }
      return false;
    };
    const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
    const parseHtml = (markup: string): El => {
      const mk = (tagName: string, attrs = new Map<string, string>()): El => ({
        tagName: tagName.toUpperCase(), attrs, childNodes: [], parentNode: null, getAttribute: name => attrs.get(name) ?? null,
      });
      const root = mk("html");
      const body = mk("body");
      body.parentNode = root;
      root.childNodes.push(body);
      const stack: El[] = [root, body];
      const cleaned = markup.replace(/<!--[\s\S]*?-->/gu, "");
      for (const m of cleaned.matchAll(/<(\/?)([A-Za-z0-9-]+)([^>]*)>/gu)) {
        const isClose = m[1] === "/";
        const tag = m[2]!.toLowerCase();
        if (isClose) {
          while (stack.length > 2 && stack.at(-1)!.tagName.toLowerCase() !== tag) stack.pop();
          if (stack.length > 2) stack.pop();
          continue;
        }
        const rawAttrs = m[3] ?? "";
        const selfClose = rawAttrs.trimEnd().endsWith("/");
        const attrs = new Map<string, string>();
        const attrSrc = selfClose ? rawAttrs.replace(/\/\s*$/u, "") : rawAttrs;
        for (const a of attrSrc.matchAll(/([A-Za-z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu)) {
          attrs.set(a[1]!, a[2] ?? a[3] ?? a[4] ?? "");
        }
        const el = mk(tag, attrs);
        const parent = stack.at(-1)!;
        el.parentNode = parent;
        parent.childNodes.push(el);
        if (!selfClose && !VOID_TAGS.has(tag)) stack.push(el);
      }
      return root;
    };

    const stripCssComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//gu, "");
    const findBalancedEnd = (s: string, openIdx: number, openCh = "{", closeCh = "}"): number => {
      let depth = 0, quote: string | null = null;
      for (let i = openIdx; i < s.length; i++) {
        const ch = s[i]!;
        if (quote) { if (ch === quote && s[i - 1] !== "\\") quote = null; continue; }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === openCh) depth++;
        else if (ch === closeCh && --depth === 0) return i;
      }
      return -1;
    };
    const splitTopLevel = (s: string, sep = ","): string[] => {
      const out: string[] = [];
      let p = 0, b = 0, q: string | null = null, start = 0;
      for (let i = 0; i < s.length; i++) {
        const ch = s[i]!;
        if (q) { if (ch === q && s[i - 1] !== "\\") q = null; continue; }
        if (ch === '"' || ch === "'") { q = ch; continue; }
        if (ch === "(") p++;
        else if (ch === ")" && p > 0) p--;
        else if (ch === "[") b++;
        else if (ch === "]" && b > 0) b--;
        else if (ch === sep && p === 0 && b === 0) { out.push(s.slice(start, i).trim()); start = i + 1; }
      }
      const tail = s.slice(start).trim();
      if (tail) out.push(tail);
      return out;
    };
    interface CssRule { selector: string; body: string; media: string }
    const parseCss = (src: string, media = ""): CssRule[] => {
      const clean = stripCssComments(src);
      const out: CssRule[] = [];
      let i = 0;
      while (i < clean.length) {
        while (i < clean.length && /\s/u.test(clean[i]!)) i++;
        if (i >= clean.length) break;
        const brace = clean.indexOf("{", i);
        if (brace < 0) break;
        const header = clean.slice(i, brace).trim();
        const end = findBalancedEnd(clean, brace);
        if (end < 0) break;
        const inner = clean.slice(brace + 1, end);
        if (header.startsWith("@media")) {
          const cond = header.replace(/^@media\s*/u, "").trim();
          out.push(...parseCss(inner, media ? `${media} and ${cond}` : cond));
        } else if (!header.startsWith("@")) {
          for (const sel of splitTopLevel(header, ",")) out.push({ selector: sel, body: inner, media });
        }
        i = end + 1;
      }
      return out;
    };
    const decl = (body: string, prop: string) => {
      const matches = [...body.matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, "giu"))];
      return matches.at(-1)?.[1]?.trim() ?? null;
    };
    type Spec = readonly [number, number, number];
    const maxSpec = (a: Spec, b: Spec): Spec => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) >= 0 ? a : b;
    const addSpec = (a: Spec, b: Spec): Spec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    const cmpSpec = (a: Spec, b: Spec) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    const specificity = (sel: string): Spec => {
      let out: Spec = [0, 0, 0];
      let i = 0, stripped = "";
      while (i < sel.length) {
        if (sel.startsWith(":not(", i) || sel.startsWith(":is(", i) || sel.startsWith(":has(", i) || sel.startsWith(":where(", i)) {
          const open = sel.indexOf("(", i);
          const close = findBalancedEnd(sel, open, "(", ")");
          if (close > open) {
            const fn = sel.slice(i, open);
            const args = splitTopLevel(sel.slice(open + 1, close), ",");
            if (fn !== ":where") {
              let best: Spec = [0, 0, 0];
              for (const a of args) best = maxSpec(best, specificity(a.replace(/^[>+~]\s*/u, "")));
              out = addSpec(out, best);
            }
            i = close + 1;
            continue;
          }
        }
        stripped += sel[i++];
      }
      const pseudoEls = (stripped.match(/::[\w-]+/gu) ?? []).length;
      const withoutPseudoEls = stripped.replace(/::[\w-]+/gu, "");
      const ids = (withoutPseudoEls.match(/#[\w-]+/gu) ?? []).length;
      const classes = (withoutPseudoEls.match(/\.[\w-]+|\[[^\]]+\]|:[\w-]+(?:\([^)]*\))?/gu) ?? []).length;
      const types = (withoutPseudoEls.replace(/#[\w-]+|\.[\w-]+|\[[^\]]+\]|:[\w-]+(?:\([^)]*\))?/gu, "").match(/\b[a-z][\w-]*/giu) ?? []).length;
      return addSpec(out, [ids, classes, types + pseudoEls]);
    };
    const tokenizeSelector = (sel: string): string[] => {
      const tokens: string[] = [];
      let cur = "", p = 0, b = 0, q: string | null = null;
      const flush = () => { if (cur.trim()) tokens.push(cur.trim()); cur = ""; };
      for (let i = 0; i < sel.length; i++) {
        const ch = sel[i]!;
        if (q) { cur += ch; if (ch === q && sel[i - 1] !== "\\") q = null; continue; }
        if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
        if (ch === "(") { p++; cur += ch; continue; }
        if (ch === ")" && p > 0) { p--; cur += ch; continue; }
        if (ch === "[") { b++; cur += ch; continue; }
        if (ch === "]" && b > 0) { b--; cur += ch; continue; }
        if (p === 0 && b === 0) {
          if (ch === ">" || ch === "+" || ch === "~") { flush(); if (tokens.at(-1) === " ") tokens.pop(); tokens.push(ch); continue; }
          if (/\s/u.test(ch)) { flush(); if (tokens.at(-1) !== ">" && tokens.at(-1) !== "+" && tokens.at(-1) !== "~" && tokens.at(-1) !== " ") tokens.push(" "); continue; }
        }
        cur += ch;
      }
      flush();
      while (tokens[0] === " ") tokens.shift();
      while (tokens.at(-1) === " ") tokens.pop();
      return tokens;
    };
    const splitCompound = (compound: string): string[] => {
      const parts: string[] = [];
      let i = 0;
      while (i < compound.length) {
        const ch = compound[i]!;
        if (ch === "*") { parts.push("*"); i++; continue; }
        if (ch === "[") { const end = findBalancedEnd(compound, i, "[", "]"); if (end < 0) break; parts.push(compound.slice(i, end + 1)); i = end + 1; continue; }
        if (ch === ":") {
          const start = i++;
          if (compound[i] === ":") i++;
          while (i < compound.length && /[\w-]/u.test(compound[i]!)) i++;
          if (compound[i] === "(") { const end = findBalancedEnd(compound, i, "(", ")"); if (end < 0) break; i = end + 1; }
          parts.push(compound.slice(start, i));
          continue;
        }
        if (ch === "." || ch === "#") {
          const start = i++;
          while (i < compound.length && /[\w-]/u.test(compound[i]!)) i++;
          parts.push(compound.slice(start, i));
          continue;
        }
        const start = i;
        while (i < compound.length && /[\w-]/u.test(compound[i]!)) i++;
        if (i > start) parts.push(compound.slice(start, i)); else i++;
      }
      return parts;
    };
    interface MatchOpts { pseudo?: string; hover?: boolean }
    const hasAncestorMatch = (el: El, relSel: string, scopeRoot: El): boolean => {
      const toks = tokenizeSelector(relSel);
      if (toks.length <= 1) return true;
      const matchFrom = (node: El, idx: number): boolean => {
        if (!matchesCompound(node, toks[idx]!)) return false;
        if (idx === 0) return true;
        const comb = toks[idx - 1]!;
        if (comb === ">") return Boolean(node.parentNode && node.parentNode !== scopeRoot && matchFrom(node.parentNode, idx - 2))
          || Boolean(idx - 2 === 0 && node.parentNode === scopeRoot && matchesCompound(scopeRoot, toks[0]!));
        if (comb === " ") {
          for (let at = node.parentNode; at; at = at.parentNode) {
            if (at === scopeRoot) break;
            if (matchFrom(at, idx - 2)) return true;
          }
          return false;
        }
        return false;
      };
      return matchFrom(el, toks.length - 1);
    };
    const matchesCompound = (el: El, compound: string, opts: MatchOpts = {}): boolean => {
      for (const part of splitCompound(compound)) {
        if (part === "*") continue;
        if (part.startsWith("::")) { if (opts.pseudo !== part) return false; continue; }
        if (part.startsWith("#")) { if (attr(el, "id") !== part.slice(1)) return false; continue; }
        if (part.startsWith(".")) { if (!classed(el, part.slice(1))) return false; continue; }
        if (part.startsWith("[")) {
          const inner = part.slice(1, -1);
          const m = inner.match(/^([\w-]+)\s*(\^=|\$=|\*=|=)?\s*(?:"([^"]*)"|'([^']*)'|([^\s]*))?$/u);
          if (!m) return false;
          const val = attr(el, m[1]!);
          if (val === null) return false;
          const op = m[2], want = m[3] ?? m[4] ?? m[5] ?? "";
          if (op === "=" && val !== want) return false;
          if (op === "^=" && !val.startsWith(want)) return false;
          if (op === "$=" && !val.endsWith(want)) return false;
          if (op === "*=" && !val.includes(want)) return false;
          continue;
        }
        if (part === ":disabled") { if (attr(el, "disabled") === null) return false; continue; }
        if (part === ":hover") { if (!opts.hover) return false; continue; }
        if (part.startsWith(":focus") || part === ":active" || part === ":checked") return false;
        if (part.startsWith(":not(")) {
          const args = splitTopLevel(part.slice(5, -1), ",");
          if (args.some(a => matchesSelector(el, a, opts))) return false;
          continue;
        }
        if (part.startsWith(":is(") || part.startsWith(":where(")) {
          const open = part.indexOf("(");
          const args = splitTopLevel(part.slice(open + 1, -1), ",");
          if (!args.some(a => matchesSelector(el, a, opts))) return false;
          continue;
        }
        if (part.startsWith(":has(")) {
          const args = splitTopLevel(part.slice(5, -1), ",");
          const matched = args.some(raw => {
            const rel = raw.trim();
            if (rel.startsWith(">")) {
              const rest = rel.slice(1).trim();
              return el.childNodes.some(c => matchesSelector(c, rest) && hasAncestorMatch(c, rest, el));
            }
            return someDescendant(el, d => matchesSelector(d, rel) && hasAncestorMatch(d, rel, el));
          });
          if (!matched) return false;
          continue;
        }
        if (el.tagName.toLowerCase() !== part.toLowerCase()) return false;
      }
      return true;
    };
    const matchesSelector = (el: El, sel: string, opts: MatchOpts = {}): boolean => {
      const toks = tokenizeSelector(sel);
      if (!toks.length) return false;
      const requiresPseudo = splitCompound(toks.at(-1)!).some(p => p.startsWith("::"));
      if (opts.pseudo && !requiresPseudo) return false;
      if (!opts.pseudo && requiresPseudo) return false;
      const matchAt = (node: El, idx: number, isSubject: boolean): boolean => {
        if (!matchesCompound(node, toks[idx]!, isSubject ? opts : {})) return false;
        if (idx === 0) return true;
        const comb = toks[idx - 1]!;
        if (comb === ">") return Boolean(node.parentNode && matchAt(node.parentNode, idx - 2, false));
        if (comb === " ") {
          for (let at = node.parentNode; at; at = at.parentNode) if (matchAt(at, idx - 2, false)) return true;
          return false;
        }
        if (comb === "+") {
          const sibs = node.parentNode?.childNodes ?? [];
          const pos = sibs.indexOf(node);
          return pos > 0 && matchAt(sibs[pos - 1]!, idx - 2, false);
        }
        return false;
      };
      return matchAt(el, toks.length - 1, true);
    };

    const parsed = parseCss(`${hearth}\n${styles}`).flatMap((r, order) => {
      const raw = decl(r.body, "text-decoration");
      if (raw === null) return [];
      const important = /\s*!important\s*$/iu.test(raw);
      const value = raw.replace(/\s*!important\s*$/iu, "").trim();
      return [{ media: r.media, selector: r.selector, spec: specificity(r.selector), order, important, value }];
    });

    const textDecoration = (el: El, contrastMore: boolean): string | null => {
      const winner = parsed
        .filter(r => !r.media || (contrastMore && /prefers-contrast:\s*more/u.test(r.media)))
        .filter(r => matchesSelector(el, r.selector))
        .sort((a, b) => Number(a.important) - Number(b.important) || cmpSpec(a.spec, b.spec) || a.order - b.order)
        .at(-1);
      return winner?.value ?? null;
    };

    const settings = { clientId: "fictional-client", organization: "1001", serviceTypeId: "1500", planId: "92902197" };
    const status = {
      state: "connected" as const, organization: "1001", checked_at_ms: 0, source: "test", problem: null,
      in_use: { organization: "1001", client_id: "", name: "Test Church" }, organization_name: "Test Church",
      scopes: "services-and-operations" as const, revision: 1,
    };
    const renderSettingsTree = (dark: boolean) => parseHtml(renderToStaticMarkup(
      React.createElement("div", { className: dark ? "oz app dark" : "oz app" },
        React.createElement("div", { className: "shell shell-2" },
          React.createElement("main", { className: "main" },
            React.createElement(ConnectionPage, {
              status, settings, onSettings: () => {}, onStatus: () => {}, prefs: DEFAULT_PREFS,
              onAutomatic: () => {}, onSetup: () => {}, onLists: () => {}, operationsReads: true, oneClick: true,
              phone: null, calendars: null, sharing: { on: false, onChange: () => {} },
            }),
            React.createElement("a", { className: "back", href: "#back" }, "Back")))),
    ));

    for (const [mode, tree] of [["light", renderSettingsTree(false)], ["dark", renderSettingsTree(true)]] as const) {
      const nodes = all(tree);
      const indexLinks = nodes.filter(n => matchesSelector(n, ".settings-index a"));
      const quietButtons = nodes.filter(n => matchesSelector(n, ".btn-quiet"));
      const backLinks = nodes.filter(n => matchesSelector(n, ".back"));
      const listenMoreSummaries = nodes.filter(n => matchesSelector(n, ".listen-more > summary"));
      const pickerHandSummaries = nodes.filter(n => matchesSelector(n, ".picker-hand > summary"));

      expect(indexLinks.length, `${mode} .settings-index a`).toBeGreaterThan(0);
      expect(quietButtons.length, `${mode} .btn-quiet`).toBeGreaterThan(0);
      expect(quietButtons.every(b => matchesSelector(b, ".btn")), `${mode} quiet buttons include .btn`).toBe(true);
      expect(backLinks.length, `${mode} .back`).toBeGreaterThan(0);
      expect(listenMoreSummaries.length, `${mode} .listen-more > summary`).toBeGreaterThan(0);
      expect(pickerHandSummaries.length, `${mode} .picker-hand > summary`).toBeGreaterThan(0);

      for (const el of indexLinks) expect(textDecoration(el, false), `${mode} normal .settings-index a`).toBe("none");
      for (const el of quietButtons) expect(textDecoration(el, false), `${mode} normal .btn.btn-quiet`).toBe("none");
      for (const el of backLinks) expect(textDecoration(el, false), `${mode} normal .back`).toBe("none");

      for (const [name, matched] of [
        [".settings-index a", indexLinks],
        [".btn.btn-quiet", quietButtons],
        [".back", backLinks],
        [".listen-more > summary", listenMoreSummaries],
        [".picker-hand > summary", pickerHandSummaries],
      ] as const) {
        for (const el of matched) expect(textDecoration(el, true), `${mode} contrast ${name}`).toBe("underline");
      }
    }
  });
});

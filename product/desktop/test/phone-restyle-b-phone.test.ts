// Restyle of Settings, Keeping watch, and Church rules on phones (issue 76, Direction A, PR B).
// Covers CSS rules/cascade (both Pixel/Android and iPhone), preserved words & hidden Mac-only parts,
// static one-filled-button rule, switches keeping checkbox semantics, anchors, and field-name leak checks.
import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { fieldsSaying } from "./field-words.js";
import { fakeJobStore, memoryStore } from "./job-fakes.js";
import { HIDDEN_WORDS, RULES } from "./harness-fakes.js";
import { defaultPlan } from "../../../core/src/harness/responsibilities.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { withFictionalOperations } from "../../../core/src/fictional-operations.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import { wednesdayCapture, WEDNESDAY_PLAN, WEDNESDAY_ZONE } from "../../../core/test/fixtures/service-days/wednesday.js";
import { CHECK_SETUP_BODY_PHONE, CONNECTION_WORDING, SETTINGS_LEDE_PHONE, settingsSections, YOUR_NAME_STAYS_PHONE } from "../src/connection-page.js";
import { CALENDARS_BODY_PHONE } from "../src/calendar-settings.js";
import { CLOSED_EYE_ABOUT } from "../src/closed-checks.js";
import { PhoneNoticeSection } from "../src/phone-notice-section.js";
import { PROCEDURES_PHONE } from "../src/rules-page.js";
import { CHOOSE_PHONE } from "../src/system-setup.js";
import { TodayPage } from "../src/today-page.js";
import { AskPanel, TurnBody } from "../src/ask-panel.js";
import { PlanCard, SwitchQuestionCard, type PlanActions, type PlanContext } from "../src/responsibility-views.js";
import type { Runner, RunnerView } from "../src/responsibility-runner.js";

const { act } = React;
const dom = installFakeDom({ focus: true });
(window as unknown as Record<string, unknown>).location ??= { protocol: "https:", href: "http://localhost/", search: "", pathname: "/", hash: "" };
(globalThis as Record<string, unknown>).Image = class {
  complete = true; naturalWidth = 100; naturalHeight = 100; onload: (() => void) | null = null;
  set src(_v: string) { this.onload?.(); }
};
(globalThis as Record<string, unknown>).ResizeObserver = class {
  observe() {} unobserve() {} disconnect() {}
};

type El = {
  tagName?: string; nodeType?: number; textContent: string; childNodes: El[]; parentNode: El | null;
  getAttribute?: (k: string) => string | null; setAttribute?: (k: string, v: string) => void;
  appendChild?: (c: El) => void; disabled?: boolean; checked?: boolean; type?: string;
} & Record<string, unknown>;
const isEl = (n: El) => typeof n.tagName === "string";
const allEls = (n: El): El[] => [n, ...n.childNodes.flatMap(allEls)];
const descendants = (n: El): El[] => n.childNodes.flatMap(allEls).filter(isEl);
const attr = (n: El, name: string): string | null =>
  typeof n.getAttribute === "function" ? (n.getAttribute(name) ?? null) : null;
const classesOf = (n: El) => new Set((attr(n, "class") ?? "").split(/\s+/u).filter(Boolean));
const tagOf = (n: El) => (n.tagName ?? "").toLowerCase();

function isHidden(n: El): boolean {
  for (let p: El | null = n; p; p = p.parentNode) {
    if (isEl(p) && (attr(p, "hidden") !== null || attr(p, "aria-hidden") === "true" || attr(p, "inert") !== null)) return true;
  }
  return false;
}

const cssText = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
const PAGES_CSS = cssText("phone-pages.css");
const ALL_CSS = [cssText("hearth.css"), cssText("calendars.css"), cssText("styles.css"), cssText("phone-shell.css"), PAGES_CSS].join("\n");

// ---- Lightweight CSS parser + cascade evaluator (matches phone viewports ~393-412px) ----
type CssRule = { selector: string; props: Map<string, string>; order: number; media: string };

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//gu, "");
}

function splitTopLevel(input: string, sep: string): string[] {
  const out: string[] = [];
  let depthParen = 0, depthBracket = 0, start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (ch === "(") depthParen++;
    else if (ch === ")" && depthParen > 0) depthParen--;
    else if (ch === "[") depthBracket++;
    else if (ch === "]" && depthBracket > 0) depthBracket--;
    else if (ch === sep && depthParen === 0 && depthBracket === 0) {
      out.push(input.slice(start, i));
      start = i + 1;
    }
  }
  out.push(input.slice(start));
  return out;
}

function parseCss(css: string): CssRule[] {
  const clean = stripComments(css);
  const rules: CssRule[] = [];
  let order = 0;

  function walk(block: string, media: string) {
    let i = 0;
    while (i < block.length) {
      while (i < block.length && /\s/u.test(block[i]!)) i++;
      if (i >= block.length) break;
      const brace = block.indexOf("{", i);
      if (brace < 0) break;
      const header = block.slice(i, brace).trim();
      let depth = 1, end = brace + 1;
      while (end < block.length && depth > 0) {
        if (block[end] === "{") depth++;
        else if (block[end] === "}") depth--;
        end++;
      }
      const body = block.slice(brace + 1, end - 1);
      if (header.startsWith("@media")) {
        walk(body, header);
      } else if (!header.startsWith("@")) {
        const props = new Map<string, string>();
        for (const decl of splitTopLevel(body, ";")) {
          const colon = decl.indexOf(":");
          if (colon > 0) props.set(decl.slice(0, colon).trim().toLowerCase(), decl.slice(colon + 1).trim());
        }
        rules.push({ selector: header, props, order: ++order, media });
      }
      i = end;
    }
  }

  walk(clean, "");
  return rules;
}

function mediaActive(media: string, opts: { reducedMotion?: boolean } = {}): boolean {
  if (!media) return true;
  if (/prefers-reduced-motion:\s*reduce/iu.test(media)) return Boolean(opts.reducedMotion);
  if (/prefers-contrast:|prefers-reduced-transparency:|prefers-color-scheme:/iu.test(media)) return false;
  const maxW = /max-width:\s*(\d+)px/iu.exec(media);
  const minW = /min-width:\s*(\d+)px/iu.exec(media);
  const maxH = /max-height:\s*(\d+)px/iu.exec(media);
  if (minW && Number(minW[1]) > 412) return false;
  if (maxW && Number(maxW[1]) < 393) return false;
  if (maxH && Number(maxH[1]) < 852 && minW && Number(minW[1]) > 412) return false;
  return true;
}

type Spec = [number, number, number];
const addSpec = (a: Spec, b: Spec): Spec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cmpSpec = (a: Spec, b: Spec) => a[0] !== b[0] ? a[0] - b[0] : a[1] !== b[1] ? a[1] - b[1] : a[2] - b[2];

function splitCompoundSteps(sel: string): { comb: string; compound: string }[] {
  const trimmed = sel.trim();
  const steps: { comb: string; compound: string }[] = [];
  let depthParen = 0, depthBracket = 0, comb = "", start = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (ch === "(") depthParen++;
    else if (ch === ")" && depthParen > 0) depthParen--;
    else if (ch === "[") depthBracket++;
    else if (ch === "]" && depthBracket > 0) depthBracket--;
    else if (depthParen === 0 && depthBracket === 0 && (ch === ">" || ch === "+" || ch === "~" || /\s/u.test(ch))) {
      const part = trimmed.slice(start, i).trim();
      if (part) { steps.push({ comb, compound: part }); comb = ""; }
      while (i < trimmed.length && /\s/u.test(trimmed[i]!)) i++;
      if (i < trimmed.length && (trimmed[i] === ">" || trimmed[i] === "+" || trimmed[i] === "~")) {
        comb = trimmed[i]!;
        i++;
        while (i < trimmed.length && /\s/u.test(trimmed[i]!)) i++;
      } else if (!comb) {
        comb = " ";
      }
      start = i;
      i--;
    }
  }
  const tail = trimmed.slice(start).trim();
  if (tail) steps.push({ comb, compound: tail });
  return steps;
}

function matchCompound(el: El, compound: string): { ok: boolean; spec: Spec } {
  let i = 0, spec: Spec = [0, 0, 0];
  if (compound === "*") return { ok: true, spec };
  while (i < compound.length) {
    const ch = compound[i]!;
    if (ch === "#") {
      const m = /^#([\w-]+)/u.exec(compound.slice(i));
      if (!m || attr(el, "id") !== m[1]) return { ok: false, spec };
      spec = addSpec(spec, [1, 0, 0]);
      i += m[0].length;
    } else if (ch === ".") {
      const m = /^\.([\w-]+)/u.exec(compound.slice(i));
      if (!m || !classesOf(el).has(m[1]!)) return { ok: false, spec };
      spec = addSpec(spec, [0, 1, 0]);
      i += m[0].length;
    } else if (ch === "[") {
      const close = compound.indexOf("]", i);
      if (close < 0) return { ok: false, spec };
      const inside = compound.slice(i + 1, close).trim();
      const eq = inside.indexOf("=");
      if (eq < 0) {
        const present = inside === "disabled"
          ? Boolean((el as { disabled?: boolean }).disabled) || attr(el, "disabled") !== null
          : inside === "checked" ? Boolean((el as { checked?: boolean }).checked) || attr(el, "checked") !== null
          : attr(el, inside) !== null;
        if (!present) return { ok: false, spec };
      } else {
        const k = inside.slice(0, eq).trim();
        const v = inside.slice(eq + 1).trim().replace(/^["']|["']$/gu, "");
        const actual = k === "type" ? (attr(el, "type") ?? String((el as { type?: string }).type ?? "text")).toLowerCase() : attr(el, k);
        if (actual !== v) return { ok: false, spec };
      }
      spec = addSpec(spec, [0, 1, 0]);
      i = close + 1;
    } else if (ch === ":") {
      if (compound.startsWith("::", i)) return { ok: false, spec };
      const m = /^:([\w-]+)/u.exec(compound.slice(i));
      if (!m) return { ok: false, spec };
      const pseudo = m[1]!;
      let arg = "";
      let advance = m[0].length;
      if (compound[i + advance] === "(") {
        let depth = 1, p = i + advance + 1;
        while (p < compound.length && depth > 0) {
          if (compound[p] === "(") depth++;
          else if (compound[p] === ")") depth--;
          p++;
        }
        arg = compound.slice(i + advance + 1, p - 1);
        advance = p - i;
      }
      if (pseudo === "disabled") {
        if (!((el as { disabled?: boolean }).disabled || attr(el, "disabled") !== null)) return { ok: false, spec };
        spec = addSpec(spec, [0, 1, 0]);
      } else if (pseudo === "checked") {
        if (!((el as { checked?: boolean }).checked || attr(el, "checked") !== null)) return { ok: false, spec };
        spec = addSpec(spec, [0, 1, 0]);
      } else if (pseudo === "first-child") {
        const sibs = el.parentNode?.childNodes.filter(isEl) ?? [];
        if (sibs[0] !== el) return { ok: false, spec };
        spec = addSpec(spec, [0, 1, 0]);
      } else if (pseudo === "last-child") {
        const sibs = el.parentNode?.childNodes.filter(isEl) ?? [];
        if (sibs.at(-1) !== el) return { ok: false, spec };
        spec = addSpec(spec, [0, 1, 0]);
      } else if (pseudo === "not") {
        const subs = splitTopLevel(arg, ",").map(s => s.trim()).filter(Boolean);
        let maxSub: Spec = [0, 0, 0];
        for (const sub of subs) {
          const steps = splitCompoundSteps(sub);
          const mSub = matchSteps(el, steps);
          if (mSub.ok) return { ok: false, spec };
          const sSpec = steps.reduce((acc, st) => addSpec(acc, matchCompound(el, st.compound).spec), [0, 0, 0] as Spec);
          if (cmpSpec(sSpec, maxSub) > 0) maxSub = sSpec;
        }
        spec = addSpec(spec, maxSub);
      } else if (pseudo === "is") {
        const subs = splitTopLevel(arg, ",").map(s => s.trim()).filter(Boolean);
        let best: Spec | null = null;
        for (const sub of subs) {
          const steps = splitCompoundSteps(sub);
          const mSub = matchSteps(el, steps);
          if (mSub.ok && (!best || cmpSpec(mSub.spec, best) > 0)) best = mSub.spec;
        }
        if (!best) return { ok: false, spec };
        spec = addSpec(spec, best);
      } else if (pseudo === "has") {
        const subs = splitTopLevel(arg, ",").map(s => s.trim()).filter(Boolean);
        const pool = descendants(el);
        let best: Spec | null = null;
        for (const sub of subs) {
          const direct = sub.startsWith(">");
          const steps = splitCompoundSteps(direct ? sub.slice(1).trim() : sub);
          const targets = direct ? el.childNodes.filter(isEl) : pool;
          for (const candidate of targets) {
            const mSub = direct
              ? (steps.length === 1 ? matchCompound(candidate, steps[0]!.compound) : { ok: false, spec: [0, 0, 0] as Spec })
              : matchSteps(candidate, steps, el);
            if (mSub.ok && (!best || cmpSpec(mSub.spec, best) > 0)) best = mSub.spec;
          }
        }
        if (!best) return { ok: false, spec };
        spec = addSpec(spec, best);
      } else {
        // :hover, :focus-visible, etc. do not apply at rest
        return { ok: false, spec };
      }
      i += advance;
    } else {
      const m = /^([\w-]+)/u.exec(compound.slice(i));
      if (!m || tagOf(el) !== m[1]!.toLowerCase()) return { ok: false, spec };
      spec = addSpec(spec, [0, 0, 1]);
      i += m[0].length;
    }
  }
  return { ok: true, spec };
}

function matchSteps(el: El, steps: { comb: string; compound: string }[], scopeRoot?: El): { ok: boolean; spec: Spec } {
  if (!steps.length) return { ok: false, spec: [0, 0, 0] };
  function rec(node: El, idx: number): { ok: boolean; spec: Spec } {
    const step = steps[idx]!;
    const head = matchCompound(node, step.compound);
    if (!head.ok) return { ok: false, spec: [0, 0, 0] };
    if (idx === 0) return { ok: true, spec: head.spec };
    if (step.comb === ">") {
      const p = node.parentNode;
      if (!p || !isEl(p) || (scopeRoot && p === scopeRoot)) return { ok: false, spec: [0, 0, 0] };
      const r = rec(p, idx - 1);
      return r.ok ? { ok: true, spec: addSpec(head.spec, r.spec) } : r;
    }
    if (step.comb === "+") {
      const sibs = node.parentNode?.childNodes.filter(isEl) ?? [];
      const at = sibs.indexOf(node);
      if (at <= 0) return { ok: false, spec: [0, 0, 0] };
      const r = rec(sibs[at - 1]!, idx - 1);
      return r.ok ? { ok: true, spec: addSpec(head.spec, r.spec) } : r;
    }
    if (step.comb === "~") {
      const sibs = node.parentNode?.childNodes.filter(isEl) ?? [];
      const at = sibs.indexOf(node);
      for (let i = at - 1; i >= 0; i--) {
        const r = rec(sibs[i]!, idx - 1);
        if (r.ok) return { ok: true, spec: addSpec(head.spec, r.spec) };
      }
      return { ok: false, spec: [0, 0, 0] };
    }
    for (let p = node.parentNode; p && isEl(p); p = p.parentNode) {
      if (scopeRoot && p === scopeRoot) break;
      const r = rec(p, idx - 1);
      if (r.ok) return { ok: true, spec: addSpec(head.spec, r.spec) };
    }
    return { ok: false, spec: [0, 0, 0] };
  }
  return rec(el, steps.length - 1);
}

const PARSED_ALL = parseCss(ALL_CSS);
const PARSED_PAGES = parseCss(PAGES_CSS);

function computedStyle(el: El, opts: { reducedMotion?: boolean } = {}): Record<string, string> {
  const winners = new Map<string, { spec: Spec; order: number; val: string }>();
  for (const rule of PARSED_ALL) {
    if (!mediaActive(rule.media, opts)) continue;
    let best: Spec | null = null;
    for (const sel of splitTopLevel(rule.selector, ",")) {
      const s = sel.trim();
      if (!s) continue;
      const m = matchSteps(el, splitCompoundSteps(s));
      if (m.ok && (!best || cmpSpec(m.spec, best) > 0)) best = m.spec;
    }
    if (!best) continue;
    for (const [prop, val] of rule.props) {
      const cur = winners.get(prop);
      if (!cur || cmpSpec(best, cur.spec) > 0 || (cmpSpec(best, cur.spec) === 0 && rule.order >= cur.order)) {
        winners.set(prop, { spec: best, order: rule.order, val });
      }
      if (prop === "background" && winners.has("background-color")) {
        const bgc = winners.get("background-color")!;
        if (cmpSpec(best, bgc.spec) > 0 || (cmpSpec(best, bgc.spec) === 0 && rule.order >= bgc.order)) {
          winners.set("background-color", { spec: best, order: rule.order, val });
        }
      }
    }
  }
  const out: Record<string, string> = {};
  for (const [k, v] of winners) out[k] = v.val;
  return out;
}

const bgOf = (s: Record<string, string>) => s["background-color"] ?? s.background ?? "";
const isFilledGreen = (b: El) => /var\(--accent\)/u.test(bgOf(computedStyle(b)));
const looksDisabled = (b: El) => {
  const s = computedStyle(b);
  return /var\(--sunken\)|var\(--stone-tint\)/u.test(bgOf(s)) && /not-allowed/u.test(s.cursor ?? "");
};
const isSecondaryOrPlain = (b: El) => {
  const s = computedStyle(b);
  const bg = bgOf(s);
  return !/var\(--accent\)/u.test(bg) && /var\(--stone-tint\)|transparent|var\(--surface\)/u.test(bg);
};

// ---- Test environments & App harness ----
const PIXEL = { name: "Pixel (Android)", platformClass: "phone-android", nav: { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 } } as const;
const IPHONE = { name: "iPhone", platformClass: "phone-ios", nav: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 } } as const;

function installMemoryStorage() {
  const m = new Map<string, string>();
  const storage = {
    get length() { return m.size; },
    clear() { m.clear(); },
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
    key: (i: number) => [...m.keys()][i] ?? null,
  };
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  Object.defineProperty(window, "localStorage", { value: storage, configurable: true });
  return storage;
}

const flush = async (ticks = 8) => { for (let i = 0; i < ticks; i++) await act(async () => { await Promise.resolve(); }); };

function setNavigator(nav: { userAgent: string; maxTouchPoints: number }) {
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
  Object.defineProperty(window, "navigator", { value: nav, configurable: true });
}

async function markFakeHtmlPhone(nav: { userAgent: string; maxTouchPoints: number }) {
  const { markPhone } = await import("../src/phone.js");
  const htmlEl = document.documentElement;
  const cur = new Set((htmlEl.getAttribute("class") ?? "").split(/\s+/u).filter(Boolean));
  return markPhone({
    classList: {
      add(name: string) {
        cur.add(name);
        htmlEl.setAttribute("class", [...cur].join(" "));
      },
    },
  }, nav);
}

function resetRootHtml() {
  document.documentElement.removeAttribute("class");
}

function withShell<T>(platform: "phone-ios" | "phone-android", fn: (make: (tag: string, attrs?: Record<string, string>, children?: El[]) => El) => T): T {
  const htmlEl = document.documentElement;
  htmlEl.setAttribute("class", "on-phone");
  const el = (tag: string, attrs: Record<string, string> = {}, children: El[] = []): El => {
    const node = document.createElement(tag) as unknown as El;
    for (const [k, v] of Object.entries(attrs)) node.setAttribute?.(k, v);
    if (tag === "input" && attrs.type) node.type = attrs.type;
    if ("disabled" in attrs) node.disabled = true;
    if ("checked" in attrs) node.checked = true;
    for (const c of children) node.appendChild?.(c);
    return node;
  };
  const main = el("main", { class: "main" });
  const shell = el("div", { class: `oz app phone-shell ${platform}` }, [main]);
  document.body.appendChild(shell as unknown as Node);
  try {
    return fn((tag, attrs = {}, children = []) => {
      const node = el(tag, attrs, children);
      main.appendChild?.(node);
      return node;
    });
  } finally {
    shell.parentNode?.childNodes.splice(shell.parentNode.childNodes.indexOf(shell), 1);
    resetRootHtml();
  }
}

type AppOpts = {
  connected?: boolean;
  twoServices?: boolean;
  rules?: SundayRules;
  seed?: Record<string, unknown>;
  responsibilities?: ReturnType<typeof fakeJobStore>;
  now?: string;
  changesOn?: boolean;
  calendarLinks?: { id: string; label: string; shown: string; missing: boolean }[];
};

const cleanupHandles: (() => void)[] = [];

afterEach(() => {
  while (cleanupHandles.length) cleanupHandles.pop()!();
  vi.doUnmock("@tauri-apps/api/core");
  vi.doUnmock("@tauri-apps/api/event");
  vi.resetModules();
  resetRootHtml();
  dom.root.textContent = "";
});

async function mountApp(device: typeof PIXEL | typeof IPHONE, opts: AppOpts = {}) {
  const storage = installMemoryStorage();
  if (opts.seed) {
    for (const [k, v] of Object.entries(opts.seed)) storage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  if (opts.rules) storage.setItem("ozzie.rules.v1", JSON.stringify(opts.rules));
  const capture = withFictionalOperations(nov22Capture());
  const wedCapture = wednesdayCapture();
  const org = opts.connected ? "1001" : "";
  if (opts.connected) {
    storage.setItem("ozzie.setup.v2", JSON.stringify({
      aiOffered: true, exampleSeen: true, lastAttempt: null, aiAnswer: "none", resultSeen: true,
    }));
    storage.setItem("ozzie.settings.v1", JSON.stringify({
      clientId: "fictional-client", organization: "1001", serviceTypeId: "1500", planId: "92902197", autopilot: false,
    }));
    if (opts.twoServices) {
      storage.setItem("ozzie.also-watched.v1", JSON.stringify({
        organization: "1001",
        services: [{
          serviceTypeId: "1600", planId: WEDNESDAY_PLAN, name: "Wednesday Night",
          sort_date: "2026-11-25T19:00:00Z", times: ["2026-11-26T01:00:00Z"], zone: WEDNESDAY_ZONE, past: [],
        }],
      }));
    }
  }
  let changesOn = opts.changesOn ?? false;
  const jobs = opts.responsibilities ?? fakeJobStore(() => opts.now ?? "2026-11-20T15:05:00Z");
  const links = opts.calendarLinks ?? [];

  const statusObj = opts.connected
    ? { state: "connected", organization: "1001", organization_name: "Fictional Grace Church", checked_at_ms: Date.parse(opts.now ?? "2026-11-20T15:05:00Z"), source: "", problem: null, scopes: "services" }
    : null;

  const commands = {
    connection_status: () => statusObj,
    check_saved_connection: () => statusObj ?? { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null },
    refresh_connection: () => statusObj,
    dev_defaults: () => opts.connected
      ? { clientId: "fictional-client", organization: "1001", serviceTypeId: "1500", planId: "92902197", autopilot: false }
      : { clientId: "", organization: "", serviceTypeId: "", planId: "", autopilot: false },
    model_status: () => ({ configured: false, route: "none", label: "" }),
    managed_offer: () => null,
    own_key_saved: () => [],
    own_key_count: () => 0,
    own_key_providers: () => [],
    list_sunday_recordings: () => opts.connected ? [{ path_id: "rec-1", plan_id: "92902197", completed_at: "2026-11-20T15:00:10Z" }] : [],
    load_sunday_recording: (a: Record<string, unknown>) => a.planId === WEDNESDAY_PLAN ? wedCapture : capture,
    check_sunday: (a: Record<string, unknown>) => (a.planId ?? a.plan_id) === WEDNESDAY_PLAN ? wedCapture : capture,
    pick_service: () => ({
      time_zone: "America/Chicago", more: false,
      services: [
        { id: "1500", name: "Sunday Morning", next: { id: "92902197", sort_date: "2026-11-22T08:30:00", times: ["2026-11-22T14:30:00Z"] }, problem: null },
        { id: "1600", name: "Wednesday Night", next: { id: WEDNESDAY_PLAN, sort_date: "2026-11-25T19:00:00", times: ["2026-11-26T01:00:00Z"] }, problem: null },
      ],
    }),
    list_service_types: () => ({ items: [{ id: "1500", name: "Sunday Morning" }, { id: "1600", name: "Wednesday Night" }], more: false }),
    list_upcoming_plans: () => ({ items: [{ id: "92902197", sort_date: "2026-11-22T08:30:00", times: ["2026-11-22T14:30:00Z"] }] }),
    next_plan: () => null,
    operations_reads: () => false,
    changes_status: () => ({ organization: org || "1001", on: changesOn }),
    changes_set: (a: Record<string, unknown>) => { changesOn = Boolean(a.on); return { organization: org || "1001", on: changesOn }; },
    change_history: () => [],
    change_roles: () => [],
    calendar_apple_status: () => "not-available",
    calendar_apple_chosen: () => [],
    calendar_links: () => links,
    church_sources: () => [],
    church_system_saved: () => [],
    church_system_saved_checks: () => [],
    sharing_check_status: () => false,
    shortcuts_status: () => false,
    planning_center_app: () => true,
    planning_center_return_address: () => "ozzie://auth/planning-center",
    voice_status_check: () => ({ status: "not-available" }),
    update_status: () => ({ current: "0.14.0", automatic: false, lastCheckedMs: null, phase: "idle", available: null, problem: null, place: "not-an-app", autopilot: false, probe: false }),
    install_place: () => ({ opened: "not-an-app", asks: false }),
    autostart_get: () => false,
    background_info: () => ({ fastSchedule: false, probe: false, tickMs: 30000 }),
    background_next_due: () => null,
    notices_state: () => "granted",
    notification_permission: () => "allowed",
    closed_checks_sync: () => "on",
    background_data_state: () => "allowed",
    background_refresh_state: () => "on",
    phone_on_screen: () => true,
    phone_notice_status: () => ({ on: false, channel: null, last: null }),
    watch_read: () => ({ copied: false, entries: {} }),
    watch_copy_once: (a: Record<string, unknown>) => ({
      copied: true,
      entries: Object.fromEntries(Object.entries((a.entries ?? {}) as Record<string, string>).map(([k, value]) => [k, { value, rev: 1 }])),
    }),
    watch_write: () => ({ outcome: "saved", rev: 2 }),
    ledger_list: () => [],
    setup_check: () => null,
    responsibility_list: () => jobs.native.list(),
    responsibility_create: (a: Record<string, unknown>) => jobs.native.create(a.plan as Parameters<typeof jobs.native.create>[0]),
    responsibility_edit: (a: Record<string, unknown>) => jobs.native.edit(String(a.id), a.plan as Parameters<typeof jobs.native.edit>[1]),
    responsibility_pause: (a: Record<string, unknown>) => jobs.native.pause(String(a.id)),
    responsibility_resume: (a: Record<string, unknown>) => jobs.native.resume(String(a.id)),
    responsibility_stop: (a: Record<string, unknown>) => jobs.native.stop(String(a.id)),
    responsibility_pause_all: (a: Record<string, unknown>) => jobs.native.pauseAll(Boolean(a.paused)),
    responsibility_run_begin: (a: Record<string, unknown>) => jobs.native.begin(String(a.id), String(a.trigger ?? "scheduled") as Parameters<typeof jobs.native.begin>[1]),
    responsibility_run_end: (a: Record<string, unknown>) => jobs.native.end(String(a.id), String(a.runId), String(a.outcome) as Parameters<typeof jobs.native.end>[2], (a.code ?? null) as Parameters<typeof jobs.native.end>[3], Number(a.noticed ?? 0), Number(a.drafts ?? 0)),
    responsibility_agent_step: () => ({ content: JSON.stringify({ answer: "facts", facts: [] }), tool_calls: [], finish: "stop" }),
  } as const;

  vi.doMock("@tauri-apps/api/core", () => ({
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      if (Object.hasOwn(commands, cmd)) return (commands as Record<string, (a: Record<string, unknown>) => unknown>)[cmd]!(args);
      return null;
    },
  }));
  vi.doMock("@tauri-apps/api/event", () => ({
    listen: async () => () => {},
  }));

  vi.resetModules();
  setNavigator(device.nav);
  resetRootHtml();
  const { App } = await import("../src/App.js");
  await markFakeHtmlPhone(device.nav);
  const { createRoot } = await import("react-dom/client");

  let root: ReturnType<typeof createRoot> | null = null;
  await act(async () => {
    root = createRoot(dom.root as unknown as HTMLElement);
    root.render(React.createElement(App));
  });
  await flush(14);
  cleanupHandles.push(() => { if (root) act(() => { root!.unmount(); }); });

  if (!opts.connected) {
    const enterExample = descendants(dom.root as unknown as El).find(e => tagOf(e) === "button" && e.textContent.trim() === "Look around an example church");
    if (enterExample) {
      await act(async () => { dom.press(enterExample as never); });
      await flush(8);
    }
  }

  const openMorePage = async (href: "#connection" | "#automatic" | "#rules") => {
    const moreTab = descendants(dom.root as unknown as El).find(e => tagOf(e) === "a" && attr(e, "href") === "#more");
    expect(moreTab, "More tab in bottom bar").toBeTruthy();
    await act(async () => { dom.press(moreTab as never); });
    await flush(6);
    const link = descendants(dom.root as unknown as El).find(e => tagOf(e) === "a" && attr(e, "href") === href);
    expect(link, `More link ${href}`).toBeTruthy();
    await act(async () => { dom.press(link as never); });
    await flush(8);
  };

  const mainEl = () => descendants(dom.root as unknown as El).find(e => tagOf(e) === "main" && classesOf(e).has("main"))!;
  const visibleButtons = (rootEl: El = mainEl()) =>
    descendants(rootEl).filter(e => tagOf(e) === "button" && !isHidden(e) && attr(e, "disabled") === null && !(e as { disabled?: boolean }).disabled);
  const topLevelEnabledFilledButtons = () =>
    visibleButtons().filter(b => isFilledGreen(b));
  const filledLabels = () => topLevelEnabledFilledButtons().map(b => b.textContent.trim());
  const badgesOf = (rootEl: El = mainEl()) =>
    descendants(rootEl).filter(n => classesOf(n).has("badge") && !isHidden(n)).map(n => n.textContent.trim());
  const checkBoxControls = (rootEl: El = mainEl()) =>
    descendants(rootEl).filter(e => tagOf(e) === "input" && (attr(e, "type") === "checkbox" || (e as { type?: string }).type === "checkbox") && !isHidden(e));

  return { storage, openMorePage, mainEl, visibleButtons, topLevelEnabledFilledButtons, filledLabels, badgesOf, checkBoxControls, capture };
}

// ============================================================================
// 1. CSS rules & cascade contracts for Settings, Keeping watch & Church rules
// ============================================================================
describe("PR B CSS rules and cascades in phone-pages.css", () => {
  it("keeps every rule scoped under html.on-phone, uses tokens only, adds no serif font, and guards select background-color", () => {
    for (const rule of PARSED_PAGES) {
      for (const s of splitTopLevel(rule.selector, ",")) {
        expect(s.trim().startsWith("html.on-phone ")).toBe(true);
      }
      for (const [prop, val] of rule.props) {
        expect(val).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
        expect(val).not.toMatch(/\brgba?\s*\(/iu);
        expect(val).not.toMatch(/--f-display|Newsreader/iu);
        if (prop === "background") {
          const targetsSelect = splitTopLevel(rule.selector, ",").some(s =>
            /(?:^|[\s>])select(?:\.[\w-]+)?(?::[\w-]+(?:\([^)]*\))?)*$/u.test(s.trim()),
          );
          expect(targetsSelect, `select must not get shorthand background in ${rule.selector}`).toBe(false);
        }
      }
    }
  });

  it("overrides .sunday-watch-h desktop serif (--f-display) back to --f-ui on phones and flattens nested .sunday-watch box", () => {
    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, add => {
        const col = add("div", { class: "col phone-watch-page" });
        const prefs = add("section", { class: "find form runs-prefs" });
        const sw = add("section", { class: "sunday-watch" });
        const heading = add("h3", { class: "sunday-watch-h" });
        sw.childNodes.push(heading); heading.parentNode = sw;
        col.childNodes.push(sw, prefs); sw.parentNode = col; prefs.parentNode = col;
        const style = computedStyle(heading);
        expect(style.font).toContain("--f-ui");
        expect(style.font).not.toContain("--f-display");
        const boxStyle = computedStyle(sw);
        expect(boxStyle.padding).toBe("0");
        expect(boxStyle.border).toBe("0");
        expect(bgOf(boxStyle)).toBe("transparent");
      });
    }
  });

  it("renders Settings sections as rounded white inset cards on iOS vs flat full-width divided sections on Android, with grouped On-this-page rows and scroll-margin-top anchors", () => {
    withShell("phone-ios", add => {
      const col = add("div", { class: "col settings" });
      const idx = add("nav", { class: "settings-index" });
      col.childNodes.push(idx); idx.parentNode = col;
      const ul = add("ul");
      const li1 = add("li"); const li2 = add("li");
      const a1 = add("a", { href: "#pco-title" }); const svg = add("svg", { class: "ic" });
      a1.childNodes.push(svg); svg.parentNode = a1;
      const a2 = add("a", { href: "#ai-title" });
      li1.childNodes.push(a1); a1.parentNode = li1;
      li2.childNodes.push(a2); a2.parentNode = li2;
      ul.childNodes.push(li1, li2); li1.parentNode = ul; li2.parentNode = ul;
      idx.childNodes.push(ul); ul.parentNode = idx;

      const sec1 = add("section", { class: "settings-sec" });
      const sec2 = add("section", { class: "settings-sec" });
      const h2 = add("h2", { class: "h3", id: "ai-title" });
      const card = add("div", { class: "find" });
      const btn = add("button", { class: "btn btn-secondary" });
      card.childNodes.push(btn); btn.parentNode = card;
      sec1.childNodes.push(card); card.parentNode = sec1;
      sec2.childNodes.push(h2); h2.parentNode = sec2;
      col.childNodes.push(sec1, sec2); sec1.parentNode = col; sec2.parentNode = col;

      expect(computedStyle(ul)["border-radius"]).toBe("16px");
      expect(bgOf(computedStyle(ul))).toBe("var(--surface)");
      expect(computedStyle(a1)["min-height"]).toBe("48px");
      expect(computedStyle(svg).order).toBe("2");
      expect(computedStyle(h2)["text-transform"]).toBe("uppercase");
      expect(computedStyle(h2)["scroll-margin-top"]).toContain("env(safe-area-inset-top)");
      expect(bgOf(computedStyle(card))).toBe("var(--surface)");
      expect(computedStyle(card)["border-radius"]).toBe("16px");
      expect(computedStyle(sec2)["border-top"] ?? "0").not.toContain("var(--line)");
      expect(computedStyle(btn).width).toBe("100%");
    });

    withShell("phone-android", add => {
      const col = add("div", { class: "col settings" });
      const idx = add("nav", { class: "settings-index" });
      const ul = add("ul");
      const li = add("li"); const a = add("a", { href: "#pco-title" });
      li.childNodes.push(a); a.parentNode = li;
      ul.childNodes.push(li); li.parentNode = ul;
      idx.childNodes.push(ul); ul.parentNode = idx;

      const sec1 = add("section", { class: "settings-sec" });
      const sec2 = add("section", { class: "settings-sec" });
      const h2 = add("h2", { class: "h3", id: "your-name-title" });
      const flat = add("div", { class: "find" });
      sec1.childNodes.push(flat); flat.parentNode = sec1;
      sec2.childNodes.push(h2); h2.parentNode = sec2;
      col.childNodes.push(idx, sec1, sec2); idx.parentNode = col; sec1.parentNode = col; sec2.parentNode = col;

      expect(computedStyle(h2)["text-transform"]).toBe("none");
      expect(computedStyle(h2).color).toBe("var(--accent-ink)");
      expect(bgOf(computedStyle(flat))).toBe("transparent");
      expect(computedStyle(flat)["border-radius"]).toBe("0");
      expect(computedStyle(sec2)["border-top"]).toContain("var(--line)");
      expect(computedStyle(ul)["border-top"]).toContain("var(--line)");
    });
  });

  it("places switches on the right (label left, switch right) while deliberate .change-despite checkbox stays on the left, and sizes numeric/time/select controls >= 48px and >= 16px", () => {
    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, add => {
        const swWrap = add("label", { class: "confirmation" });
        const sw = add("input", { type: "checkbox" });
        const txt = add("span");
        swWrap.childNodes.push(sw, txt); sw.parentNode = swWrap; txt.parentNode = swWrap;

        const consentWrap = add("div", { class: "change-despite" });
        const consentLabel = add("label", { class: "confirmation" });
        const consentBox = add("input", { type: "checkbox" });
        consentLabel.childNodes.push(consentBox); consentBox.parentNode = consentLabel;
        consentWrap.childNodes.push(consentLabel); consentLabel.parentNode = consentWrap;

        const col = add("div", { class: "col phone-watch-page" });
        const prefs = add("section", { class: "find form runs-prefs" });
        const ruleRow = add("div", { class: "row rule-row" });
        const num = add("input", { type: "number", id: "streak" });
        const time = add("input", { type: "time", id: "quiet-start" });
        const sel = add("select", { class: "input", id: "interval" });
        ruleRow.childNodes.push(num, time, sel); num.parentNode = ruleRow; time.parentNode = ruleRow; sel.parentNode = ruleRow;
        prefs.childNodes.push(ruleRow); ruleRow.parentNode = prefs;
        col.childNodes.push(prefs); prefs.parentNode = col;

        expect(computedStyle(swWrap)["min-height"]).toBe("48px");
        expect(computedStyle(sw).order).toBe("2");
        expect(computedStyle(consentBox).order).toBe("0");
        expect(computedStyle(num)["min-height"]).toBe("48px");
        expect(computedStyle(num)["font-size"]).toBe("16px");
        expect(computedStyle(time)["min-height"]).toBe("48px");
        expect(computedStyle(time)["font-size"]).toBe("16px");
        expect(computedStyle(sel)["min-height"]).toBe("48px");
        expect(computedStyle(sel)["font-size"]).toBe("16px");
      });
    }
  });

  it("enforces static one-filled-button hierarchy on Keeping watch and keeps ExampleBand :has() accurate", () => {
    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, add => {
        const ex = add("div", { class: "example-band" });
        const setUpBtn = add("button", { class: "btn btn-primary btn-sm" });
        ex.childNodes.push(setUpBtn); setUpBtn.parentNode = ex;

        const col = add("div", { class: "col phone-watch-page" });
        const prefs = add("section", { class: "find form runs-prefs" });
        const sw = add("section", { class: "sunday-watch" });
        const card = add("section", { class: "find", "aria-labelledby": "job-title" });
        const fn1 = add("div", { class: "find-next" });
        const steadyCheck = add("button", { class: "btn btn-primary" });
        fn1.childNodes.push(steadyCheck); steadyCheck.parentNode = fn1;
        card.childNodes.push(fn1); fn1.parentNode = card;
        sw.childNodes.push(card); card.parentNode = sw;

        const resp = add("section", { class: "find responsibility" });
        const fn2 = add("div", { class: "find-next" });
        const respCheck = add("button", { class: "btn btn-primary btn-sm" });
        fn2.childNodes.push(respCheck); respCheck.parentNode = fn2;
        resp.childNodes.push(fn2); fn2.parentNode = resp;

        // Enabled Check now buttons on steady look + active jobs step down cleanly so Set up my church stays filled.
        col.childNodes.push(sw, resp, prefs); sw.parentNode = col; resp.parentNode = col; prefs.parentNode = col;
        expect(isSecondaryOrPlain(steadyCheck)).toBe(true);
        expect(isSecondaryOrPlain(respCheck)).toBe(true);
        expect(isFilledGreen(setUpBtn)).toBe(true);

        // When PlanCard ("Looks good — start it") opens, it stays filled green and ExampleBand steps down.
        const plan = add("div", { class: "find plan-card" });
        const fn3 = add("div", { class: "find-next" });
        const startPlan = add("button", { class: "btn btn-primary btn-sm" });
        fn3.childNodes.push(startPlan); startPlan.parentNode = fn3;
        plan.childNodes.push(fn3); fn3.parentNode = plan;
        col.childNodes.push(plan); plan.parentNode = col;
        expect(isFilledGreen(startPlan)).toBe(true);
        expect(isSecondaryOrPlain(setUpBtn)).toBe(true);
      });
    }
  });

  it("honors prefers-reduced-motion for PR B interactive rules (including .settings-index a)", () => {
    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, add => {
        const nav = add("nav", { class: "settings-index" });
        const ul = add("ul"); const li = add("li"); const a = add("a", { href: "#ai-title" });
        li.childNodes.push(a); a.parentNode = li; ul.childNodes.push(li); li.parentNode = ul;
        nav.childNodes.push(ul); ul.parentNode = nav;
        const rm = computedStyle(a, { reducedMotion: true });
        if (rm.transition) expect(rm.transition).toBe("none");
      });
    }
  });

  it("styles Church rules rows (.rule-row, .rule-kids, .from-cards .rule-entry) and Keeping watch .sp/.runs-list for narrow phone screens", () => {
    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, add => {
        const watchCol = add("div", { class: "col phone-watch-page" });
        const watchPrefs = add("section", { class: "find form runs-prefs" });
        const sp = add("div", { class: "find" });
        const spInner = add("div", { class: "sp" });
        const spRow = add("div", { class: "sp-row sp-2" });
        const spH = add("span", { class: "sp-h" });
        spRow.childNodes.push(spH); spH.parentNode = spRow;
        spInner.childNodes.push(spRow); spRow.parentNode = spInner;
        sp.childNodes.push(spInner); spInner.parentNode = sp;
        watchCol.childNodes.push(sp, watchPrefs); sp.parentNode = watchCol; watchPrefs.parentNode = watchCol;

        expect(computedStyle(spRow)["flex-direction"]).toBe("column");

        const rulesCol = add("div", { class: "col" });
        const kids = add("section", { class: "find rule-kids" });
        const kidsCount = add("div", { class: "row rule-row kids-count" });
        const kidsNote = add("p", { class: "small rule-note" });
        kids.childNodes.push(kidsCount, kidsNote); kidsCount.parentNode = kids; kidsNote.parentNode = kids;

        const fromCards = add("section", { class: "find from-cards" });
        const list = add("ul", { class: "list" });
        const entry1 = add("li", { class: "rule-entry" });
        const entry2 = add("li", { class: "rule-entry" });
        const undo = add("button", { class: "btn btn-quiet btn-sm" });
        entry2.childNodes.push(undo); undo.parentNode = entry2;
        list.childNodes.push(entry1, entry2); entry1.parentNode = list; entry2.parentNode = list;
        fromCards.childNodes.push(list); list.parentNode = fromCards;
        rulesCol.childNodes.push(kids, fromCards); kids.parentNode = rulesCol; fromCards.parentNode = rulesCol;

        expect(computedStyle(kidsCount)["margin-left"] ?? computedStyle(kidsCount).margin).not.toContain("34px");
        expect(computedStyle(kidsNote)["margin-left"] ?? computedStyle(kidsNote).margin).not.toContain("34px");
        expect(computedStyle(entry2)["border-top"]).toContain("var(--line)");
        expect(computedStyle(undo)["min-height"]).toBe("48px");
      });
    }
  });
});

// ============================================================================
// 2. Settings (phone render, Pixel & iPhone, example + connected + 2 services)
// ============================================================================
describe("Settings on a phone (Pixel and iPhone)", () => {
  for (const device of [PIXEL, IPHONE]) {
    it(`${device.name}, example church: keeps exact words, hides Mac-only sections, and leaves Connect Planning Center filled when Planning Center is chosen`, async () => {
      const app = await mountApp(device, { connected: false, seed: { "ozzie.church-system.v1": { main: "planning-center" } } });
      await app.openMorePage("#connection");
      const text = dom.seen(app.mainEl() as never);

      const onThis = (s: string) => device === IPHONE ? s.replaceAll("this phone", "this iPhone") : s;
      expect(text).toContain(SETTINGS_LEDE_PHONE);
      expect(text).toContain(CONNECTION_WORDING);
      expect(text).toContain(onThis(CHOOSE_PHONE.onlyPlanningCenter));
      expect(text).toContain(onThis(CALENDARS_BODY_PHONE));
      expect(text).toContain(onThis(CHECK_SETUP_BODY_PHONE));
      expect(text).toContain(device === IPHONE
        ? "It stays on this iPhone (Ozzie asks your iPhone to leave it out of backups), and Ozzie never sends it to an AI."
        : YOUR_NAME_STAYS_PHONE);

      // Hidden on phones today — must stay hidden
      for (const macOnly of [
        "Other church systems",
        "Other AI apps, Spotlight and Shortcuts",
        "Apple Calendar on this Mac",
        "A notice on your phone",
        "Walk through setup again",
        "Text size:",
      ]) {
        expect(text).not.toContain(macOnly);
      }

      // Anchors for phone sections all exist
      for (const sec of settingsSections(true)) {
        const el = descendants(app.mainEl()).find(n => attr(n, "id") === sec.id);
        expect(el, `anchor #${sec.id} present`).toBeTruthy();
      }

      // One filled button rule: Connect Planning Center filled, Set up my church stepped down via :has()
      const filled = app.topLevelEnabledFilledButtons();
      expect(filled.map(b => b.textContent.trim())).toEqual(["Connect Planning Center"]);
      const setUpBtn = app.visibleButtons().find(b => b.textContent.trim() === "Set up my church");
      expect(setUpBtn).toBeTruthy();
      expect(isSecondaryOrPlain(setUpBtn!)).toBe(true);

      expect(text).not.toMatch(HIDDEN_WORDS);
    });

    it(`${device.name}, example church (unchosen): keeps exact words and keeps Set up my church as only filled button`, async () => {
      const app = await mountApp(device, { connected: false });
      await app.openMorePage("#connection");
      const text = dom.seen(app.mainEl() as never);

      expect(text).toContain("What your church uses");
      expect(text).toContain("Choose what your church uses");
      expect(app.topLevelEnabledFilledButtons().map(b => b.textContent.trim())).toEqual(["Set up my church"]);
      expect(text).not.toMatch(HIDDEN_WORDS);
    });

    it(`${device.name}, connected church (2 services + private calendar + Adding people switch): 0 filled buttons, checkbox semantics, and inline switch confirmation`, async () => {
      const app = await mountApp(device, {
        connected: true,
        twoServices: true,
        calendarLinks: [{ id: "cal-1", label: "Church calendar", shown: "calendar.example.org", missing: false }],
      });
      await app.openMorePage("#connection");
      const text = dom.seen(app.mainEl() as never);

      expect(text).toContain("Connected. Planning Center confirmed Fictional Grace Church");
      expect(text).toContain("Adding people in Planning Center");
      expect(text).toContain("Wednesday Night");
      expect(text).toContain("Church calendar");
      expect(app.filledLabels()).toEqual([]);

      // All visible buttons inside sections use secondary/quiet/forget styling
      for (const label of [
        "Connect again",
        "Check the connection",
        "Watch another service",
        "Also check rooms, follow-ups and group events",
        "Also read Check-Ins counts",
        "Also read signup counts",
        "Change these in Keeping watch",
        "Open Church lists",
        "Check my setup",
      ]) {
        const btn = app.visibleButtons().find(b => b.textContent.trim() === label);
        expect(btn, `Settings button "${label}"`).toBeTruthy();
        expect(isFilledGreen(btn!)).toBe(false);
      }

      // Anchors Keeping watch / other pages jump to exist (#changes-title, #sunday-title, #runs-title, #calendars-title)
      for (const id of ["pco-title", "signin-title", "sunday-title", "changes-title", "operations-title", "more-pco-title", "your-name-title", "ai-title", "runs-title", "calendars-title", "lists-title", "saved-title", "check-setup"]) {
        expect(descendants(app.mainEl()).find(n => attr(n, "id") === id), `#${id}`).toBeTruthy();
      }
      expect(text).not.toContain("When the window is closed");

      // Checkboxes preserve checkbox role + accessible label + right-aligned switch styling
      const checkboxes = app.checkBoxControls();
      expect(checkboxes.length).toBeGreaterThanOrEqual(1);
      const changesCheckbox = checkboxes.find(c => {
        const lbl = c.parentNode;
        return lbl && /Let Ozzie add someone to an open role/u.test(lbl.textContent);
      });
      expect(changesCheckbox).toBeTruthy();
      expect(attr(changesCheckbox!, "type") ?? (changesCheckbox as { type?: string }).type).toBe("checkbox");
      expect(computedStyle(changesCheckbox!).order).toBe("2");

      // Turning on Adding people switch keeps safety wording & inline confirmation intact
      const labelEl = changesCheckbox!.parentNode!;
      await act(async () => {
        const propsKey = Object.keys(changesCheckbox!).find(k => k.startsWith("__reactProps$"))!;
        const props = (changesCheckbox as Record<string, { onChange?: (e: { target: { checked: boolean } }) => void }>)[propsKey]!;
        (changesCheckbox as { checked?: boolean }).checked = true;
        props.onChange?.({ target: { checked: true } });
      });
      await flush(6);
      expect(labelEl.parentNode?.textContent).toContain("Each one needs your confirmation on screen first.");
      expect(app.topLevelEnabledFilledButtons().length).toBeLessThanOrEqual(1);
      expect(text).not.toMatch(HIDDEN_WORDS);
      expect(fieldsSaying(app.mainEl() as never, ["Avery", "Brightwater", "Blake", "Ashgrove"])).toEqual([]);
    });
  }
});

// ============================================================================
// 3. Keeping watch (phone render, Pixel & iPhone, example + connected w/ jobs & log)
// ============================================================================
describe("Keeping watch on a phone (Pixel and iPhone)", () => {
  for (const device of [PIXEL, IPHONE]) {
    it(`${device.name}, example church: keeps .badge markup styled as chips on Keeping watch, hides Mac-only launch checkbox, keeps Set up my church filled, and keeps checkbox switches`, async () => {
      const app = await mountApp(device, { connected: false });
      await app.openMorePage("#automatic");
      const main = app.mainEl();
      const text = dom.seen(main as never);

      expect(text).toContain("Ozzie keeps an eye on your services");
      expect(text).toContain("Check your services about every");
      expect(text).not.toContain("Also check when Ozzie opens");
      expect(text).toContain(CLOSED_EYE_ABOUT);

      // Status pill keeps .badge in markup and receives the chip skin scoped to Keeping watch
      const chipBadge = descendants(main).find(n => classesOf(n).has("badge") && n.textContent.includes("Waiting for setup"));
      expect(chipBadge, "status pill should keep .badge on phone").toBeTruthy();
      expect(computedStyle(chipBadge!)["border-radius"]).toBe("8px");
      expect(bgOf(computedStyle(chipBadge!))).toBe("var(--look-tint)");
      expect(descendants(main).filter(n => classesOf(n).has("phone-chip"))).toEqual([]);

      // Only Set up my church is green filled
      expect(app.topLevelEnabledFilledButtons().map(b => b.textContent.trim())).toEqual(["Set up my church"]);
      const checkBtn = descendants(main).find(n => tagOf(n) === "button" && n.textContent.trim() === "Check now")!;
      expect(looksDisabled(checkBtn)).toBe(true);

      // Quiet hours urgent toggle keeps checkbox role/label/right-switch
      const urgentBox = app.checkBoxControls().find(c => c.parentNode?.textContent.includes("Let urgent changes through during quiet hours"));
      expect(urgentBox).toBeTruthy();
      expect(computedStyle(urgentBox!).order).toBe("2");
      expect(text).not.toMatch(HIDDEN_WORDS);
    });

    it(`${device.name}, connected church with active jobs and history: 0 filled buttons at rest, 1 filled when opening a plan, chips everywhere, no person names in fields`, async () => {
      const nowIso = new Date().toISOString();
      const jobs = fakeJobStore(() => nowIso);
      const r1 = await jobs.native.create({
        template: "keep-sunday-covered",
        schedule: { time: "23:55", weekdays: [], on_change: false },
        lifetime: { kind: "until-stopped" },
        report: "decisions-only",
        limits: { checks_per_day: 6, ai_steps_per_day: 10 },
        zone: "America/Chicago",
      });
      const r2 = await jobs.native.create({
        template: "watch-room-bookings",
        schedule: { time: "23:55", weekdays: [4], on_change: false },
        lifetime: { kind: "until-stopped" },
        report: "every-check",
        limits: { checks_per_day: 3, ai_steps_per_day: 10 },
        zone: "America/Chicago",
      });
      jobs.items.forEach((j, idx) => {
        j.runs.push({ run_id: `r-${idx}`, trigger: "start", started_at: nowIso, ended_at: nowIso, outcome: "ok", code: null, noticed: 0, drafts: 0, ai_steps: 0 });
      });

      const app = await mountApp(device, {
        connected: true,
        responsibilities: jobs,
        seed: {
          "ozzie.responsibilities.church.v1": { church: "1001", system: "planning-center", name: "Fictional Grace Church" },
          "ozzie.responsibilities.churches.v1": {
            [r1.id]: { church: "1001", system: "planning-center", name: "Fictional Grace Church" },
            [r2.id]: { church: "1001", system: "planning-center", name: "Fictional Grace Church" },
          },
          "ozzie.responsibilities.state.v1": {
            [r1.id]: { last_slot: nowIso, last_run_at: nowIso, retry_at: null, failures: 0 },
            [r2.id]: { last_slot: nowIso, last_run_at: nowIso, retry_at: null, failures: 0 },
          },
          "ozzie.proactive.history.v1": {
            version: 1,
            entries: [{
              at: "2026-11-20T15:00:10Z",
              kind: "changes",
              church: "1001",
              notice: "sent",
              changes: [{
                id: "chg-1",
                kind: "dropped",
                team: "Greeter",
                position: "Greeter",
                person: "501",
                effect: "worse",
                urgency: "urgent",
                service_starts_at: "2026-11-22T14:30:00Z",
              }],
            }],
          },
        },
      });
      await app.openMorePage("#automatic");
      const main = app.mainEl();
      const text = dom.seen(main as never);

      expect(text).toContain("Ozzie keeps an eye on your services");
      expect(text).toContain("Room bookings");
      expect(text).toContain("On schedule");
      expect(text).toContain("Urgent");

      // Every state pill and change tag keeps desktop .badge markup styled as chips and hides .ic via CSS
      expect(descendants(main).filter(n => classesOf(n).has("phone-chip"))).toEqual([]);
      const onSchedBadge = descendants(main).find(n => classesOf(n).has("badge") && n.textContent.includes("On schedule"));
      const urgentBadge = descendants(main).find(n => classesOf(n).has("badge") && n.textContent.includes("Urgent"));
      expect(onSchedBadge).toBeTruthy();
      expect(urgentBadge).toBeTruthy();
      expect(computedStyle(onSchedBadge!)["border-radius"]).toBe("8px");
      expect(bgOf(computedStyle(onSchedBadge!))).toBe("var(--accent-tint)");
      const schedIcon = descendants(onSchedBadge!).find(n => classesOf(n).has("ic"));
      if (schedIcon) expect(computedStyle(schedIcon).display).toBe("none");
      expect(computedStyle(urgentBadge!)["border-radius"]).toBe("8px");
      expect(bgOf(computedStyle(urgentBadge!))).toBe("var(--attn-tint)");
      const urgentIcon = descendants(urgentBadge!).find(n => classesOf(n).has("ic"));
      if (urgentIcon) expect(computedStyle(urgentIcon).display).toBe("none");

      // Routine Check now buttons across steady look and job cards stay secondary -> 0 filled buttons at rest
      const checkBtns = app.visibleButtons().filter(b => b.textContent.trim() === "Check now");
      expect(checkBtns.length).toBeGreaterThanOrEqual(2);
      for (const b of checkBtns) expect(isSecondaryOrPlain(b)).toBe(true);
      expect(app.filledLabels()).toEqual([]);

      // Opening "Set up something new" -> picking a plan shows 1 filled button ("Looks good — start it")
      const newBtn = app.visibleButtons().find(b => b.textContent.trim() === "Set up something new");
      expect(newBtn).toBeTruthy();
      await act(async () => { dom.press(newBtn as never); });
      await flush(6);
      const pickBtn = app.visibleButtons().find(b => b.textContent.trim() === "Morning briefing");
      expect(pickBtn).toBeTruthy();
      await act(async () => { dom.press(pickBtn as never); });
      await flush(6);
      expect(app.topLevelEnabledFilledButtons().map(b => b.textContent.trim())).toEqual(["Looks good — start it"]);

      expect(text).not.toMatch(HIDDEN_WORDS);
      expect(fieldsSaying(main as never, ["Avery", "Brightwater", "Blake", "Ashgrove", "Jordan", "Ashdown"])).toEqual([]);
    });
  }
});

// ============================================================================
// 4. Church rules (phone render, Pixel & iPhone, example + connected with feedback/kids/rooms)
// ============================================================================
describe("Church rules on a phone (Pixel and iPhone)", () => {
  for (const device of [PIXEL, IPHONE]) {
    it(`${device.name}, example church: keeps exact words, hides RulesShare, puts Set up my church as only filled button, and leaks no names in fields`, async () => {
      const app = await mountApp(device, { connected: false });
      await app.openMorePage("#rules");
      const main = app.mainEl();
      const text = dom.seen(main as never);

      expect(text).toContain("How your church wants its services checked");
      expect(text).toContain("Serving many weeks in a row");
      expect(text).toContain("Kids teams");
      expect(text).toContain("People forms");
      expect(text).toContain("Check-Ins rooms");
      expect(text).toContain("Rooms");
      expect(text).toContain("What you've told Ozzie");
      expect(text).toContain("What the AI is asked to do");
      expect(text).toContain(PROCEDURES_PHONE.replace("this phone", device === IPHONE ? "this iPhone" : "this phone"));

      // Mac file sharing does not render on phone
      expect(text).not.toContain("Share these rules");
      expect(text).not.toContain("Add rules from a file");

      // Switches have checkbox semantics + right-side switch layout
      const checkboxes = app.checkBoxControls();
      expect(checkboxes.length).toBeGreaterThanOrEqual(4);
      for (const box of checkboxes) expect(computedStyle(box).order).toBe("2");

      // Only ExampleBand button is filled
      expect(app.topLevelEnabledFilledButtons().map(b => b.textContent.trim())).toEqual(["Set up my church"]);
      expect(text).not.toMatch(HIDDEN_WORDS);
      expect(fieldsSaying(main as never, ["Jordan", "Ashdown", "Avery", "Brightwater"])).toEqual([]);
    });

    it(`${device.name}, connected church with kids counts, rooms setup, suggested rules, and feedback Undo: 0 filled buttons, plain Undo, switches and numbers clean`, async () => {
      const capture = nov22Capture();
      const rules: SundayRules = {
        ...RULES,
        kidsTeams: [{ team_id: "7593352", name: "Nursery team", min_confirmed: 2 }],
        kidsBackgroundChecks: true,
        rooms: [{ room_id: "887596", exclusive: true, setup_minutes: 15 }],
        feedback: [{
          id: "fb-1",
          type: "stop",
          kind: "streak",
          at: "2026-11-20T15:00:00Z",
          scope: { team_id: "7593350" },
          labels: { team: "Greeter team" },
        }],
      };
      const app = await mountApp(device, { connected: true, rules });
      await app.openMorePage("#rules");
      const main = app.mainEl();
      const text = dom.seen(main as never);

      expect(text).toContain("Greeter team");
      expect(text).toContain("Start flagging this again");
      expect(text).not.toContain("Share these rules");
      expect(app.filledLabels()).toEqual([]);

      // Removing an entry uses plain (.btn-quiet) button and Suggested rules Add is secondary
      const undoBtn = app.visibleButtons().find(b => b.textContent.trim() === "Start flagging this again");
      expect(undoBtn).toBeTruthy();
      expect(classesOf(undoBtn!).has("btn-quiet")).toBe(true);
      expect(isSecondaryOrPlain(undoBtn!)).toBe(true);

      // Kids background checks switch + room setup minutes numeric input + forms switch
      const bgBox = app.checkBoxControls().find(c => c.parentNode?.textContent.includes("background check"));
      expect(bgBox).toBeTruthy();
      expect(computedStyle(bgBox!).order).toBe("2");

      const numInputs = descendants(main).filter(n => tagOf(n) === "input" && (attr(n, "type") === "number" || (n as { type?: string }).type === "number") && !isHidden(n));
      expect(numInputs.length).toBeGreaterThanOrEqual(2);
      for (const n of numInputs) {
        expect(computedStyle(n)["min-height"]).toBe("48px");
        expect(computedStyle(n)["font-size"]).toBe("16px");
      }

      // Clicking "Start flagging this again" shows the Undo banner without adding any filled button
      await act(async () => { dom.press(undoBtn as never); });
      await flush(6);
      expect(dom.seen(main as never)).toContain("Undo");
      expect(app.filledLabels()).toEqual([]);

      expect(text).not.toMatch(HIDDEN_WORDS);
      const allPeople = Object.values(capture.names).flatMap(n => n.split(/\s+/u)).filter(w => w.length > 2);
      expect(fieldsSaying(main as never, allPeople)).toEqual([]);
    });
  }
});

// Sanity reference for PhoneNoticeSection and AskPanel imports
void PhoneNoticeSection;
void AskPanel;

const PR_B_SELECTOR_MARKERS = [
  ".settings", ".cal-link", ".btn-forget", ".ai-settings",
  ".runs-prefs", ".runs-list", ".resp-head", ".resp-ended", ".sunday-watch", ".responsibility",
  ".switch-job", ".template-picker", ".template-list", ".plan-card", ".plan-edit", ".plan-choices",
  ".from-cards", ".rule-kids", ".rule-forms", ".rule-row", ".rule-team", ".rule-note",
  ".rule-room-controls", ".rule-setup", ".suggested-rule", ".rules-share", ".how-checks",
  ".kids-count", ".kids-background", ".sp", ".sp-row", ".sp-h", ".panel-info:has", ".panel-warn:has", ".badge",
];

const isPrBBranch = (sel: string, rule: CssRule) =>
  PR_B_SELECTOR_MARKERS.some(m => sel.includes(m)) || (sel.includes(".find-top") && rule.props.get("gap") === "6px 8px");

function matchingPrBSelectors(rules: CssRule[], el: El, opts: { reducedMotion?: boolean } = {}): string[] {
  const hits: string[] = [];
  for (const rule of rules) {
    if (!mediaActive(rule.media, opts)) continue;
    for (const sel of splitTopLevel(rule.selector, ",")) {
      const s = sel.trim();
      if (!s || !isPrBBranch(s, rule)) continue;
      if (matchSteps(el, splitCompoundSteps(s)).ok) hits.push(s);
    }
  }
  return hits;
}

describe("Review round 1 fixes", () => {
  it("M1: on a phone, Today with a pending church-switch question and Ask with a plan card match main markup and match zero PR B CSS rules", async () => {
    const cap = withFictionalOperations(nov22Capture());
    const brief = buildSundayBrief(cap, RULES, cap.completed_at, true);
    const fri = "2026-11-20T15:00:00.000Z";
    const zone = "America/New_York";
    const plan = defaultPlan("keep-sunday-covered", fri, zone, { sunday: "2026-11-22" });
    const question = {
      responsibility_id: "00000000-0000-4000-8000-000000000001",
      template: "keep-sunday-covered" as const,
      title: "Keep Sunday covered",
      from: { church: "1001", name: "Harbor Example Church", system: "planning-center" as const },
      to: { church: "1002", name: "Second Street Church", system: "planning-center" as const },
    };
    const watchView: RunnerView = {
      available: true, paused_all: false, items: [], noticed: [{
        id: "n1", responsibility_id: question.responsibility_id, template: "keep-sunday-covered",
        at: fri, kind: "found", decisions: 1, overnight: true,
      }], writeups: {}, next: {}, running: null, unseen: 0, open_today: false, questions: [question],
    };
    const context: PlanContext = { organization: "1001", granted: ["services"], modelReady: true, connected: true, zone, macZone: zone, now: () => fri, church: "Harbor Example Church" };
    const actions: PlanActions = { start: async () => ({}), onSettings: () => {}, onAutomatic: () => {} };

    // Mac markup first (no phone mode)
    await markFakeHtmlPhone({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 });
    resetRootHtml();
    const todayMac = renderToStaticMarkup(React.createElement(TodayPage, {
      brief, names: cap.names, onSunday: () => {}, now: fri, zone, store: memoryStore(),
      watch: { view: watchView, now: fri, onAutomatic: () => {}, onOpen: () => {} },
    }));
    const askPlanMac = renderToStaticMarkup(React.createElement(TurnBody, {
      turn: { id: 1, question: "Keep an eye on Sunday", state: "plan", parsed: { kind: "plan", plan, assumed: [] } },
      onOpen: () => {},
      plans: { parse: () => ({ kind: "none" as const }), context, actions },
    }));
    const planCardMac = renderToStaticMarkup(React.createElement(PlanCard, { plan, context, actions }));
    const switchCardMac = renderToStaticMarkup(React.createElement(SwitchQuestionCard, { question, runner: {} }));

    // Phone markup must be byte-for-byte equal to Mac/main for Today, Ask plan turn, PlanCard, and SwitchQuestionCard
    setNavigator(IPHONE.nav);
    await markFakeHtmlPhone(IPHONE.nav);
    const todayPhone = renderToStaticMarkup(React.createElement(TodayPage, {
      brief, names: cap.names, onSunday: () => {}, now: fri, zone, store: memoryStore(),
      watch: { view: watchView, now: fri, onAutomatic: () => {}, onOpen: () => {} },
    }));
    const askPlanPhone = renderToStaticMarkup(React.createElement(TurnBody, {
      turn: { id: 1, question: "Keep an eye on Sunday", state: "plan", parsed: { kind: "plan", plan, assumed: [] } },
      onOpen: () => {},
      plans: { parse: () => ({ kind: "none" as const }), context, actions },
    }));
    const planCardPhone = renderToStaticMarkup(React.createElement(PlanCard, { plan, context, actions }));
    const switchCardPhone = renderToStaticMarkup(React.createElement(SwitchQuestionCard, { question, runner: {} }));

    const extractTag = (html: string, marker: string, closeTag: string) => {
      const start = html.indexOf(marker);
      if (start < 0) return "";
      const end = html.indexOf(closeTag, start);
      return end < 0 ? "" : html.slice(start, end + closeTag.length);
    };
    expect(extractTag(todayPhone, '<section class="find switch-job"', "</section>")).toBe(
      extractTag(todayMac, '<section class="find switch-job"', "</section>"));
    expect(extractTag(todayPhone, '<article class="find noticed"', "</article>")).toBe(
      extractTag(todayMac, '<article class="find noticed"', "</article>"));
    expect(askPlanPhone).toBe(askPlanMac);
    expect(planCardPhone).toBe(planCardMac);
    expect(switchCardPhone).toBe(switchCardMac);
    await markFakeHtmlPhone({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 });
    resetRootHtml();

    // CSS cascade isolation across PR A pages (Today, Services, Ask) and PR C pages (What happened, Church lists, Setting up)
    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, add => {
        const main = add("div", { class: "col today" });
        const swq = add("section", { class: "find switch-job" });
        const ft1 = add("div", { class: "find-top" });
        const b1 = add("span", { class: "badge b-muted" });
        const ic1 = add("svg", { class: "ic" });
        b1.childNodes.push(ic1); ic1.parentNode = b1;
        ft1.childNodes.push(b1); b1.parentNode = ft1;
        const fn1 = add("div", { class: "find-next" });
        const qKeep = add("button", { class: "btn btn-primary btn-sm" });
        const qStop = add("button", { class: "btn btn-secondary btn-sm" });
        fn1.childNodes.push(qKeep, qStop); qKeep.parentNode = fn1; qStop.parentNode = fn1;
        swq.childNodes.push(ft1, fn1); ft1.parentNode = swq; fn1.parentNode = swq;

        const noticed = add("article", { class: "find noticed" });
        const ft2 = add("div", { class: "find-top" });
        const b2 = add("span", { class: "badge b-look" });
        const ic2 = add("svg", { class: "ic" });
        b2.childNodes.push(ic2); ic2.parentNode = b2;
        ft2.childNodes.push(b2); b2.parentNode = ft2;
        const pInfo1 = add("p", { class: "panel-info" });
        const pBtn1 = add("button", { class: "btn btn-secondary btn-sm" });
        pInfo1.childNodes.push(pBtn1); pBtn1.parentNode = pInfo1;
        noticed.childNodes.push(ft2, pInfo1); ft2.parentNode = noticed; pInfo1.parentNode = noticed;

        const svcForget = add("button", { class: "btn btn-forget btn-sm" });
        const setupInfo = add("div", { class: "setup" });
        const pInfo2 = add("p", { class: "panel-info" });
        const pBtn2 = add("button", { class: "btn btn-quiet btn-sm" });
        pInfo2.childNodes.push(pBtn2); pBtn2.parentNode = pInfo2;
        setupInfo.childNodes.push(pInfo2); pInfo2.parentNode = setupInfo;

        main.childNodes.push(swq, noticed, svcForget, setupInfo);
        swq.parentNode = main; noticed.parentNode = main; svcForget.parentNode = main; setupInfo.parentNode = main;

        const askPanel = add("aside", { class: "ask-panel phone-sheet" });
        const planCard = add("div", { class: "find plan-card" });
        const ft3 = add("div", { class: "find-top" });
        const b3 = add("span", { class: "badge b-muted" });
        ft3.childNodes.push(b3); b3.parentNode = ft3;
        const sp = add("div", { class: "sp" });
        const spRow = add("div", { class: "sp-row sp-2" });
        const spH = add("span", { class: "sp-h" });
        const spV = add("span");
        spRow.childNodes.push(spH, spV); spH.parentNode = spRow; spV.parentNode = spRow;
        sp.childNodes.push(spRow); spRow.parentNode = sp;
        const planEdit = add("div", { class: "form plan-edit" });
        const rRow = add("div", { class: "row rule-row" });
        const lbl = add("label");
        const sel = add("select", { class: "input" });
        rRow.childNodes.push(lbl, sel); lbl.parentNode = rRow; sel.parentNode = rRow;
        planEdit.childNodes.push(rRow); rRow.parentNode = planEdit;
        const choices = add("div", { class: "plan-choices" });
        const chBtn = add("button", { class: "btn btn-secondary btn-sm" });
        choices.childNodes.push(chBtn); chBtn.parentNode = choices;
        const fn3 = add("div", { class: "find-next" });
        const startBtn = add("button", { class: "btn btn-primary btn-sm" });
        fn3.childNodes.push(startBtn); startBtn.parentNode = fn3;
        planCard.childNodes.push(ft3, sp, planEdit, choices, fn3);
        ft3.parentNode = planCard; sp.parentNode = planCard; planEdit.parentNode = planCard; choices.parentNode = planCard; fn3.parentNode = planCard;
        askPanel.childNodes.push(planCard); planCard.parentNode = askPanel;

        for (const el of allEls(main).concat(allEls(askPanel))) {
          const hits = matchingPrBSelectors(PARSED_PAGES, el);
          expect(hits, `PR B selector leaked onto <${tagOf(el)} class="${attr(el, "class") ?? ""}">`).toEqual([]);
        }
        expect(computedStyle(ft1).gap).toBe("6px 10px");
        expect(computedStyle(ft3).gap).toBe("6px 10px");
        expect(computedStyle(b1)["border-radius"]).toBe("999px");
        expect(computedStyle(ic1).display).not.toBe("none");
        expect(isFilledGreen(qKeep)).toBe(true);
      });
    }
  });

  it("M2: nested KeepSundayOffer PlanCard inside .sunday-watch keeps 'Looks good — start it' filled in light and dark while Check now buttons step down and ExampleBand :has() excludes only routine Check now", async () => {
    const fri = "2026-11-20T15:00:00.000Z";
    const jobs = fakeJobStore(() => fri);
    await jobs.native.create(defaultPlan("morning-briefing", fri, "America/New_York"));
    for (const device of [PIXEL, IPHONE]) {
      const app = await mountApp(device, { connected: true, responsibilities: jobs });
      await app.openMorePage("#automatic");
      const main = app.mainEl();
      const sw = descendants(main).find(n => classesOf(n).has("sunday-watch"));
      expect(sw, "KeepSundayOffer should mount inside .sunday-watch alongside active morning-briefing").toBeTruthy();

      const setupBtn = descendants(sw!).find(n => tagOf(n) === "button" && n.textContent.includes("Set up "));
      expect(setupBtn).toBeTruthy();
      await act(async () => { dom.press(setupBtn as never); });
      await flush(4);

      const startBtn = descendants(sw!).find(n => tagOf(n) === "button" && n.textContent.trim() === "Looks good — start it")!;
      expect(startBtn, "KeepSundayOffer should open real PlanCard inside .sunday-watch").toBeTruthy();
      expect(isFilledGreen(startBtn), "Looks good — start it inside .sunday-watch must be filled green (light)").toBe(true);

      const checkBtns = app.visibleButtons(main).filter(b => b.textContent.trim() === "Check now");
      expect(checkBtns.length).toBeGreaterThanOrEqual(2);
      for (const b of checkBtns) expect(isSecondaryOrPlain(b)).toBe(true);
      expect(app.filledLabels()).toEqual(["Looks good — start it"]);

      // Dark mode on the same mounted DOM keeps the same contrast tokens and filled-button hierarchy
      const shell = descendants(dom.root as unknown as El).find(n => classesOf(n).has("oz") && classesOf(n).has("phone-shell"))!;
      shell.setAttribute?.("class", `${attr(shell, "class")} dark`);
      expect(isFilledGreen(startBtn), "Looks good — start it inside .sunday-watch must stay filled green (dark)").toBe(true);
      for (const b of checkBtns) expect(isSecondaryOrPlain(b)).toBe(true);
      while (cleanupHandles.length) cleanupHandles.pop()!();
    }

    // ExampleBand exclusion: closed KeepSundayOffer leaves Set up my church filled; opened KeepSundayOffer steps Set up my church down
    for (const platform of ["phone-ios", "phone-android"] as const) {
      for (const themeClass of ["", " dark"] as const) {
        withShell(platform, add => {
          const shell = descendants(document.documentElement as unknown as El).find(n => classesOf(n).has("phone-shell"))!;
          if (themeClass) shell.setAttribute?.("class", `${attr(shell, "class")}${themeClass}`);
          const ex = add("div", { class: "example-band" });
          const setUpBtn = add("button", { class: "btn btn-primary btn-sm" });
          ex.childNodes.push(setUpBtn); setUpBtn.parentNode = ex;

          const col = add("div", { class: "col phone-watch-page" });
          const prefs = add("section", { class: "find form runs-prefs" });
          const sw = add("section", { class: "sunday-watch" });
          const steadyCard = add("section", { class: "find", "aria-labelledby": "job-title" });
          const fn1 = add("div", { class: "find-next" });
          const steadyCheck = add("button", { class: "btn btn-primary" });
          fn1.childNodes.push(steadyCheck); steadyCheck.parentNode = fn1;
          steadyCard.childNodes.push(fn1); fn1.parentNode = steadyCard;
          sw.childNodes.push(steadyCard); steadyCard.parentNode = sw;

          const resp = add("section", { class: "find responsibility" });
          const fn2 = add("div", { class: "find-next" });
          const respCheck = add("button", { class: "btn btn-primary btn-sm" });
          fn2.childNodes.push(respCheck); respCheck.parentNode = fn2;
          resp.childNodes.push(fn2); fn2.parentNode = resp;

          col.childNodes.push(sw, resp, prefs); sw.parentNode = col; resp.parentNode = col; prefs.parentNode = col;
          expect(isSecondaryOrPlain(steadyCheck)).toBe(true);
          expect(isSecondaryOrPlain(respCheck)).toBe(true);
          expect(isFilledGreen(setUpBtn)).toBe(true);

          const nestedPlan = add("div", { class: "find plan-card" });
          const fn3 = add("div", { class: "find-next" });
          const startBtn = add("button", { class: "btn btn-primary btn-sm" });
          fn3.childNodes.push(startBtn); startBtn.parentNode = fn3;
          nestedPlan.childNodes.push(fn3); fn3.parentNode = nestedPlan;
          sw.childNodes.push(nestedPlan); nestedPlan.parentNode = sw;

          expect(isFilledGreen(startBtn)).toBe(true);
          expect(isSecondaryOrPlain(setUpBtn)).toBe(true);
        });
      }
    }
  });

  it("M3: two pending switch questions keep at most one filled button both when all are enabled and when the first is disabled", async () => {
    const fri = "2026-11-20T15:00:00.000Z";
    const fromChurch = { church: "1002", name: "Second Street Church", system: "planning-center" as const };
    // Real ResponsibilityList + SwitchQuestionCard interaction (plus disabled first action case)
    const { ResponsibilityList } = await import("../src/responsibility-views.js");
    const { createRoot } = await import("react-dom/client");

    for (const device of [PIXEL, IPHONE]) {
      setNavigator(device.nav);
      await markFakeHtmlPhone(device.nav);
      const twoQsView: RunnerView = {
        available: true, paused_all: false, items: [], noticed: [], writeups: {}, next: {}, running: null, unseen: 0, open_today: false,
        questions: [
          { responsibility_id: "00000000-0000-4000-8000-000000000001", template: "keep-sunday-covered", title: "Keep services covered", from: fromChurch, to: { church: "1001", name: "Harbor Example Church", system: "planning-center" } },
          { responsibility_id: "00000000-0000-4000-8000-000000000002", template: "morning-briefing", title: "Morning briefing", from: fromChurch, to: { church: "1001", name: "Harbor Example Church", system: "planning-center" } },
        ],
      };
      const el = document.createElement("div");
      dom.root.appendChild(el as never);
      const root = createRoot(el);
      cleanupHandles.push(() => { dom.root.textContent = ""; resetRootHtml(); });
      const stubRunner: Runner = {
        start() {}, refresh: async () => {}, tick: async () => {}, wake() {}, takes: () => false, changes: async () => false,
        captured() {}, pausedElsewhere: async () => {}, create: async () => { throw new Error("unused"); },
        edit: async () => { throw new Error("unused"); }, pause: async () => {}, resume: async () => {},
        stop: async () => {}, pauseAll: async () => {}, runNow: async () => ({ status: "skipped" }),
        markSeen() {}, clearOpenToday() {}, keepWriteupsFor() {}, forgetAllWriteups() {},
        view: () => twoQsView, subscribe: () => () => {}, answerSwitch: () => new Promise<void>(() => {}),
      };

      await act(async () => {
        root.render(React.createElement("div", { className: `oz app phone-shell ${device.platformClass}` },
          React.createElement("main", { className: "main" },
            React.createElement("div", { className: "col phone-watch-page" },
              React.createElement(ResponsibilityList, {
                view: twoQsView,
                context: { organization: "1001", granted: ["services"], modelReady: true, connected: true, zone: "America/New_York", macZone: "America/New_York", now: () => fri, church: "Harbor Example Church" },
                runner: stubRunner,
                actions: { start: async () => ({}), onSettings: () => {}, onAutomatic: () => {} },
              }),
              React.createElement("section", { className: "find form runs-prefs" }),
            ),
          ),
        ));
      });
      await flush(4);
      const cards = descendants(el as unknown as El).filter(n => classesOf(n).has("switch-job"));
      const b1 = descendants(cards[0]!).find(n => tagOf(n) === "button" && classesOf(n).has("btn-primary"))!;
      const b2 = descendants(cards[1]!).find(n => tagOf(n) === "button" && classesOf(n).has("btn-primary"))!;
      expect(isFilledGreen(b1)).toBe(true);
      expect(isSecondaryOrPlain(b2)).toBe(true);

      // Clicking the first question disables its button while working; never two filled buttons (second enabled may stay filled)
      await act(async () => { dom.press(b1 as never); });
      await flush(4);
      expect(attr(b1, "disabled") !== null || Boolean((b1 as { disabled?: boolean }).disabled)).toBe(true);
      expect(looksDisabled(b1)).toBe(true);
      const enabledFilled = [b1, b2].filter(b => attr(b, "disabled") === null && !(b as { disabled?: boolean }).disabled && isFilledGreen(b));
      expect(enabledFilled.length).toBeLessThanOrEqual(1);
      expect(isFilledGreen(b2)).toBe(true);
      while (cleanupHandles.length) cleanupHandles.pop()!();
    }

    // Static CSS cascade with 3 switch questions when Q1 is disabled via disabled / aria-disabled / .is-disabled
    for (const platform of ["phone-ios", "phone-android"] as const) {
      for (const dis of [{ disabled: "" }, { "aria-disabled": "true" }, { class: "btn btn-primary btn-sm is-disabled" }] as Record<string, string>[]) {
        withShell(platform, add => {
          const col = add("div", { class: "col phone-watch-page" });
          const prefs = add("section", { class: "find form runs-prefs" });
          const resp = add("section", { class: "stack responsibilities" });
          const mkQ = (btnAttrs: Record<string, string> = {}) => {
            const q = add("section", { class: "find switch-job" });
            const fn = add("div", { class: "find-next" });
            const btn = add("button", { class: "btn btn-primary btn-sm", ...btnAttrs });
            fn.childNodes.push(btn); btn.parentNode = fn;
            q.childNodes.push(fn); fn.parentNode = q;
            resp.childNodes.push(q); q.parentNode = resp;
            return btn;
          };
          const b1 = mkQ(dis);
          const b2 = mkQ();
          const b3 = mkQ();
          col.childNodes.push(resp, prefs); resp.parentNode = col; prefs.parentNode = col;
          expect(looksDisabled(b1)).toBe(true);
          expect(isFilledGreen(b2)).toBe(true);
          expect(isSecondaryOrPlain(b3)).toBe(true);
        });
      }
    }
  });

  it("L1: ConnectionPage align() makes a single scrollTop assignment including the 56px phone bar offset when navigating to the last section", async () => {
    const { ConnectionPage } = await import("../src/connection-page.js");
    const { createRoot } = await import("react-dom/client");
    setNavigator(IPHONE.nav);
    await markFakeHtmlPhone(IPHONE.nav);

    const el = document.createElement("div");
    dom.root.appendChild(el as never);
    const root = createRoot(el);
    cleanupHandles.push(() => { dom.root.textContent = ""; resetRootHtml(); });

    await act(async () => {
      root.render(React.createElement("div", { className: `oz app phone-shell ${IPHONE.platformClass}` },
        React.createElement("main", { className: "main" },
          React.createElement(ConnectionPage, {
            status: null,
            settings: { clientId: "", organization: "", serviceTypeId: "", planId: "" },
            onSettings: () => {},
            onStatus: () => {},
            onModel: () => {},
            onSetup: () => {},
            onCheckSetup: () => {},
          }),
        ),
      ));
    });
    await flush(4);

    const pane = descendants(el as unknown as El).find(n => tagOf(n) === "main" && classesOf(n).has("main"))! as unknown as HTMLElement;
    const settingsCol = descendants(el as unknown as El).find(n => classesOf(n).has("settings"))! as unknown as HTMLElement;
    // The last section on a phone is the privacy policy row (public release, owner decision 2026-12-19).
    const target = descendants(el as unknown as El).find(n => attr(n, "id") === "privacy-title")! as unknown as HTMLElement;
    const links = descendants(el as unknown as El).filter(n => tagOf(n) === "a");
    const lastLink = links[links.length - 1]!;
    expect(attr(lastLink as El, "href")).toBe("#privacy-title");
    expect(target).toBeTruthy();

    // Simulate a scroll pane with maxScrollTop = 850 where single-step scrollTop = 822 clears the 56px bar + 16px margin,
    // whereas two-step (+= delta - 16 -> clamps to 850, then -= 56 -> 794) fails.
    const writes: number[] = [];
    let scroll = 0;
    const maxScroll = 850;
    const baseTop = 950;
    Object.defineProperty(settingsCol, "parentElement", { get: () => pane, configurable: true });
    Object.defineProperty(pane, "scrollTop", {
      get: () => scroll,
      set: (v: number) => {
        scroll = Math.max(0, Math.min(maxScroll, v));
        writes.push(scroll);
      },
      configurable: true,
    });
    pane.getBoundingClientRect = () => ({ top: 56, left: 0, bottom: 800, right: 390, width: 390, height: 744, x: 0, y: 56, toJSON: () => ({}) });
    target.getBoundingClientRect = () => ({ top: baseTop - scroll, left: 0, bottom: baseTop - scroll + 80, right: 390, width: 390, height: 80, x: 0, y: baseTop - scroll, toJSON: () => ({}) });
    (target as { focus?: () => void }).focus = () => {};

    await act(async () => { dom.press(lastLink as never); });
    expect(writes).toEqual([822]);
    expect(target.getBoundingClientRect().top - pane.getBoundingClientRect().top).toBe(72);
    while (cleanupHandles.length) cleanupHandles.pop()!();
  });

  it("L2: .cal-link column layout resets .cal-link-t flex to 0 0 auto on phone Settings", async () => {
    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, add => {
        const col = add("div", { class: "col settings" });
        const ul = add("ul", { class: "cal-links" });
        const li = add("li", { class: "cal-link" });
        const txt = add("span", { class: "cal-link-t" });
        li.childNodes.push(txt); txt.parentNode = li;
        ul.childNodes.push(li); li.parentNode = ul;
        col.childNodes.push(ul); ul.parentNode = col;
        expect(computedStyle(txt).flex).toBe("0 0 auto");
      });
    }
    const app = await mountApp(IPHONE, {
      connected: true,
      calendarLinks: [{ id: "c1", label: "Church office", shown: "https://example.invalid/cal.ics", missing: false }],
    });
    await app.openMorePage("#connection");
    const calText = descendants(app.mainEl()).find(n => classesOf(n).has("cal-link-t"))!;
    expect(calText).toBeTruthy();
    expect(computedStyle(calText).flex).toBe("0 0 auto");
  });

  it("L3: 'Ended recently' disclosure summary (and all visible summaries) meet >= 48px target height on phones", async () => {
    const fri = "2026-11-20T15:00:00.000Z";
    const jobs = fakeJobStore(() => fri);
    const endedJob = await jobs.native.create(defaultPlan("keep-sunday-covered", fri, "America/New_York"));
    await jobs.native.stop(endedJob.id);

    for (const device of [PIXEL, IPHONE]) {
      const app = await mountApp(device, { connected: true, responsibilities: jobs });
      for (const page of ["#automatic", "#connection", "#rules"] as const) {
        await app.openMorePage(page);
        const main = app.mainEl();
        if (page === "#automatic") {
          const endedSummary = descendants(main).find(n => tagOf(n) === "summary" && n.textContent.includes("Ended recently"))!;
          expect(endedSummary, "Ended recently disclosure summary should render").toBeTruthy();
          expect(parseFloat(computedStyle(endedSummary)["min-height"] ?? "0")).toBeGreaterThanOrEqual(48);
        }
        const summaries = descendants(main).filter(n => tagOf(n) === "summary" && !isHidden(n));
        for (const s of summaries) {
          expect(parseFloat(computedStyle(s)["min-height"] ?? "0"), `${page} summary "${s.textContent}" should be >= 48px`).toBeGreaterThanOrEqual(48);
        }
      }
      while (cleanupHandles.length) cleanupHandles.pop()!();
    }
  });

  it("L4: kids-team switch rows center labels vertically with even row padding and reserve child control space only when on", async () => {
    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, add => {
        const col = add("div", { class: "col" });
        const fromCards = add("section", { class: "find from-cards" });
        const kids = add("section", { class: "find rule-kids" });
        const t1 = add("div", { class: "rule-team" });
        const l1 = add("label", { class: "confirmation" });
        const t2 = add("div", { class: "rule-team" });
        const l2 = add("label", { class: "confirmation" });
        t1.childNodes.push(l1); l1.parentNode = t1;
        t2.childNodes.push(l2); l2.parentNode = t2;
        kids.childNodes.push(t1, t2); t1.parentNode = kids; t2.parentNode = kids;
        col.childNodes.push(kids, fromCards); kids.parentNode = col; fromCards.parentNode = col;

        // No extra flex gap + margin-top asymmetry above divider
        expect(computedStyle(kids).gap).toBe("0");
        expect(computedStyle(t1)["margin-top"] ?? "0").toMatch(/^0(px)?$/u);
        expect(computedStyle(t2)["margin-top"]).toMatch(/^0(px)?$/u);
        expect(computedStyle(t1).padding).toBe(computedStyle(t2).padding);
        expect(computedStyle(t1)["padding-top"] ?? computedStyle(t1).padding).toBe(computedStyle(t1)["padding-bottom"] ?? computedStyle(t1).padding);
        expect(computedStyle(l1).padding).toMatch(/^0(px)?$/u);
        expect(computedStyle(l1)["align-items"]).toBe("center");
      });
    }

    // OFF rows in example church reserve zero extra space below label
    const appOff = await mountApp(IPHONE, { connected: false });
    await appOff.openMorePage("#rules");
    const kidsOff = descendants(descendants(appOff.mainEl()).find(n => classesOf(n).has("rule-kids"))!).filter(n =>
      classesOf(n).has("rule-team") && !classesOf(n).has("kids-background") && descendants(n).some(c => classesOf(c).has("confirmation")));
    expect(kidsOff.length).toBeGreaterThanOrEqual(2);
    for (const row of kidsOff) {
      const box = descendants(row).find(n => tagOf(n) === "input" && (attr(n, "type") === "checkbox" || (n as { type?: string }).type === "checkbox")) as { checked?: boolean } | undefined;
      expect(box?.checked).toBe(false);
      expect(descendants(row).some(n => classesOf(n).has("kids-count") || classesOf(n).has("rule-note"))).toBe(false);
    }
    while (cleanupHandles.length) cleanupHandles.pop()!();

    // ON rows keep their child control space only when checked on
    const appOn = await mountApp(IPHONE, {
      connected: true,
      rules: { ...RULES, kidsTeams: [{ team_id: "7593352", name: "Nursery team", min_confirmed: 2 }] },
    });
    await appOn.openMorePage("#rules");
    const kidsOn = descendants(descendants(appOn.mainEl()).find(n => classesOf(n).has("rule-kids"))!).filter(n =>
      classesOf(n).has("rule-team") && !classesOf(n).has("kids-background") && descendants(n).some(c => classesOf(c).has("confirmation")));
    let sawOff = false, sawOn = false;
    for (const row of kidsOn) {
      const box = descendants(row).find(n => tagOf(n) === "input" && (attr(n, "type") === "checkbox" || (n as { type?: string }).type === "checkbox")) as { checked?: boolean } | undefined;
      const hasChildCtrl = descendants(row).some(n => classesOf(n).has("kids-count") || classesOf(n).has("rule-note"));
      if (box?.checked) { sawOn = true; expect(hasChildCtrl).toBe(true); }
      else { sawOff = true; expect(hasChildCtrl).toBe(false); }
    }
    expect(sawOff).toBe(true);
    expect(sawOn).toBe(true);
  });
});

describe("Review round 2 fixes", () => {
  /** Every `:has(` that sits inside another `:has(`: browsers drop such a rule whole (Selectors 4 forbids nesting). */
  const nestedHas = (css: string): string[] => {
    const found: string[] = [];
    for (const rule of css.replace(/\/\*[\s\S]*?\*\//gu, "").split("}")) {
      const selector = rule.split("{")[0] ?? "";
      const open: boolean[] = [];
      for (let i = 0; i < selector.length; i++) {
        if (selector[i] === "(") {
          const isHas = selector.slice(Math.max(0, i - 4), i) === ":has";
          if (isHas && open.includes(true)) { found.push(selector.trim().slice(0, 160)); break; }
          open.push(isHas);
        } else if (selector[i] === ")") open.pop();
      }
    }
    return found;
  };

  it("finds a :has() nested in another :has(), so the check below can fail", () => {
    expect(nestedHas("html.on-phone .a:has(.b:not(.c:has(> .d))) .e { color: red; }")).toHaveLength(1);
    expect(nestedHas("html.on-phone .a:has(.b):has(.c) .e, html.on-phone .f:has(.g) ~ .f { color: red; }")).toHaveLength(0);
  });

  it("no phone rule nests :has() inside :has() (the example strip's step-down would be dropped and leave two filled buttons)", () => {
    expect(nestedHas(PAGES_CSS)).toEqual([]);
    expect(nestedHas(cssText("phone-shell.css"))).toEqual([]);
  });

  it("Keeping watch's own rules are scoped by its phone-only page class, not by a :has() scope", () => {
    expect(PAGES_CSS).not.toContain(":has(> .runs-prefs)");
    expect(PAGES_CSS).toContain(".col.phone-watch-page");
  });

  it("an iPhone's Settings jump links draw their focus ring inside the rounded list (it clips overflow)", () => {
    expect(PAGES_CSS).toMatch(/html\.on-phone \.oz\.phone-ios \.settings-index a:focus-visible \{ outline-offset: -3px; \}/u);
  });
});

describe("Review round 4 fixes", () => {
  it("a suggested rule's words break inside a long name, so they never run under its Add button at 360 points", () => {
    expect(PAGES_CSS).toMatch(/html\.on-phone \.oz\.phone-shell \.col:has\(> \.from-cards\) \.suggested-rule > span \{[^}]*overflow-wrap: anywhere;/u);
  });
});

describe("Review round 5 fixes", () => {
  it("Keeping watch's recent changes break inside a long role name instead of being clipped by the rounded list", () => {
    expect(PAGES_CSS).toMatch(/html\.on-phone \.oz\.phone-shell \.col\.phone-watch-page \.runs-list \.log > li \{[^}]*overflow-wrap: anywhere;/u);
  });
  it("with Increase Contrast, Settings' jump links keep their underline on a phone", () => {
    expect(PAGES_CSS).toMatch(/@media \(prefers-contrast: more\) \{ html\.on-phone \.oz\.phone-shell \.settings-index a \{ text-decoration: underline; text-underline-offset: 3px; \} \}/u);
  });
});

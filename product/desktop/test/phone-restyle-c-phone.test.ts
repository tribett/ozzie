// Restyle PR C (issue 76, Direction A "Native shell, Ozzie paper") on phones: Pixel (Android) and iPhone agents
// test What happened, Church lists, and the remaining Setting up screens against tokens, >= 48px targets, >= 16px
// fields, at-most-one filled button hierarchy, zero wording changes, hidden Mac-only pieces, privacy (no field leaks
// or forbidden words), and zero leaks onto Today, Services, Ask, Keeping watch, Settings, Church rules, or phone-start.
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { fieldsSaying } from "./field-words.js";
import { HIDDEN_WORDS, RULES } from "./harness-fakes.js";
import { fakeNative, NOTHING_PLANNED, pickReply, planNext } from "./onboarding-fakes.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { withFictionalOperations } from "../../../core/src/fictional-operations.js";
import { buildSundayBrief } from "../../../core/src/sunday-brief.js";
import { defaultPlan } from "../../../core/src/harness/responsibilities.js";
import { type TaskRow } from "../src/harness-words.js";
import { type Invoke as SourcesInvoke } from "../src/church-sources.js";
import { defaultRules } from "../src/stored-values.js";
import { cleanPrefs } from "../src/check-compare.js";
import { newSchedule } from "../../../core/src/schedule.js";
import { createChurchSources } from "../src/church-sources.js";
import { DayProvider, UNKNOWN_WORDS } from "../src/day-words.js";
import { markPhone } from "../src/phone.js";
import { ExampleBand } from "../src/App.js";
import { ActivityPage, TaskAccount } from "../src/activity-page.js";
import { ChangeHistory } from "../src/change-card.js";
import { ACTIVITY_LEDE_ON, HISTORY_TITLE, HISTORY_WHO_PHONE } from "../src/planning-center-changes.js";
import { onThisPhone } from "../src/phone-words.js";
import { SERVICE } from "../src/your-service.js";
import {
  ChurchListsPage,
  FORGET_ALL,
  LISTS_PRIVATE_PHONE,
  LISTS_STAYS_PHONE,
  LISTS_WHEN_PHONE,
} from "../src/church-lists-page.js";
import { LINK_WHO_READS_PHONE, onThisListPhone } from "../src/church-link-form.js";
import { CheckMySetup, CHECK_TITLE } from "../src/check-setup.js";
import { FIRST_RUN, WaitingStep } from "../src/first-run-screens.js";
import { YourService } from "../src/your-service.js";
import { PhoneConnectPage, PhoneWelcome } from "../src/phone-start.js";
import { SwitchQuestionPanel } from "../src/planning-center-forms.js";
import { JobsAtStakeContext } from "../src/jobs-at-stake.js";
import { TodayPage } from "../src/today-page.js";
import { ProactivePage } from "../src/proactive-page.js";
import { RulesPage } from "../src/rules-page.js";
import { ConnectionPage } from "../src/connection-page.js";
import { AskPanel } from "../src/ask-panel.js";
import { PlanCard, WriteUpBlock } from "../src/responsibility-views.js";
import type { PositionLabel, SundayRules } from "../../../core/src/sunday-capture.js";
import type { Settings } from "../src/sunday-source.js";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "list_service_types" || cmd === "list_upcoming_plans") return { items: [], more: false };
    if (cmd === "model_status") return { configured: false, route: "none", label: "" };
    if (cmd === "own_key_saved" || cmd === "own_key_providers" || cmd === "calendar_links" || cmd === "church_sources") return [];
    if (cmd === "own_key_count") return 0;
    return null;
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

const { act } = React;
const dom = installFakeDom({ focus: true });
const { createRoot } = await import("react-dom/client");

// ---- Fake DOM helpers & CSS matcher -----------------------------------------------------------------

type El = {
  nodeType: number;
  tagName?: string;
  nodeValue?: string | null;
  parentNode: El | null;
  childNodes: El[];
  attributes?: Map<string, string>;
  getAttribute?: (n: string) => string | null;
  hasAttribute?: (n: string) => boolean;
  setAttribute?: (n: string, v: string) => void;
  appendChild?: (c: El) => El;
  removeChild?: (c: El) => El;
  contains?: (n: El | null) => boolean;
  value?: unknown;
  checked?: boolean;
  disabled?: boolean;
};

const isEl = (n: El): boolean => typeof n.tagName === "string";
const allEls = (n: El): El[] => [n, ...n.childNodes.flatMap(allEls)];
const descendants = (n: El): El[] => n.childNodes.flatMap(allEls).filter(isEl);
const attr = (n: El, name: string): string | null => {
  const raw = n.getAttribute?.(name) ?? null;
  if (raw !== null) return raw;
  if (name === "type") {
    const t = (n as unknown as { type?: unknown }).type;
    if (typeof t === "string") return t;
  }
  return null;
};
const seenOf = (el: El): string => dom.seen(el as unknown as Parameters<typeof dom.seen>[0]);
const fakeNode = (el: El): Parameters<typeof dom.root.appendChild>[0] => el as unknown as Parameters<typeof dom.root.appendChild>[0];
const makeEl = (tag: string, cls?: string): El => {
  const el = document.createElement(tag) as unknown as El;
  if (cls) el.setAttribute?.("class", cls);
  return el;
};
const classesOf = (n: El): Set<string> => new Set((attr(n, "class") ?? "").split(/\s+/u).filter(Boolean));
const tagOf = (n: El): string => (n.tagName ?? "").toLowerCase();

function isHidden(n: El): boolean {
  for (let at: El | null = n; at; at = at.parentNode) {
    if (isEl(at) && (at.hasAttribute?.("hidden") || attr(at, "aria-hidden") === "true")) return true;
  }
  return false;
}

const cssText = (name: string): string => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
const PAGES_CSS = cssText("phone-pages.css");
const SHELL_CSS = cssText("phone-shell.css");
const START_CSS = cssText("phone-start.css");
const ALL_CSS = [
  cssText("hearth.css"),
  cssText("calendars.css"),
  cssText("church-lists.css"),
  cssText("check-setup.css"),
  cssText("first-run.css"),
  cssText("styles.css"),
  SHELL_CSS,
  START_CSS,
  PAGES_CSS,
].join("\n");

interface CssRule { selectors: string[]; decls: Record<string, string>; media: string | null; order: number }
type Spec = [number, number, number];

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//gu, "");
}

function splitTopLevel(input: string, sep: string): string[] {
  const out: string[] = [];
  let depthParen = 0;
  let depthBracket = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < input.length) { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "\"" || ch === "'") { quote = ch; continue; }
    if (ch === "(") depthParen++;
    else if (ch === ")") depthParen = Math.max(0, depthParen - 1);
    else if (ch === "[") depthBracket++;
    else if (ch === "]") depthBracket = Math.max(0, depthBracket - 1);
    else if (depthParen === 0 && depthBracket === 0 && ch === sep) {
      out.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(input.slice(start).trim());
  return out.filter(Boolean);
}

function parseDecls(body: string): Record<string, string> {
  const decls: Record<string, string> = {};
  for (const part of splitTopLevel(body, ";")) {
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    const val = part.slice(colon + 1).trim();
    if (prop && val) decls[prop] = val;
  }
  return decls;
}

function parseCss(css: string): CssRule[] {
  const clean = stripComments(css);
  const out: CssRule[] = [];
  let order = 0;
  const walk = (src: string, media: string | null) => {
    let i = 0;
    while (i < src.length) {
      while (i < src.length && /\s/u.test(src[i]!)) i++;
      if (i >= src.length) break;
      const open = src.indexOf("{", i);
      if (open < 0) break;
      const header = src.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      let quote: string | null = null;
      while (j < src.length && depth > 0) {
        const ch = src[j]!;
        if (quote) {
          if (ch === "\\" && j + 1 < src.length) { j += 2; continue; }
          if (ch === quote) quote = null;
        } else if (ch === "\"" || ch === "'") quote = ch;
        else if (ch === "{") depth++;
        else if (ch === "}") depth--;
        j++;
      }
      const body = src.slice(open + 1, j - 1);
      if (header.startsWith("@media")) walk(body, header.slice(6).trim());
      else if (header.startsWith("@")) { /* @font-face / @keyframes */ }
      else out.push({ selectors: splitTopLevel(header, ","), decls: parseDecls(body), media, order: order++ });
      i = j;
    }
  };
  walk(clean, null);
  return out;
}

function mediaActive(media: string | null, opts: { reducedMotion?: boolean; highContrast?: boolean } = {}): boolean {
  if (!media) return true;
  if (media.includes("prefers-reduced-motion: reduce")) return !!opts.reducedMotion;
  if (media.includes("prefers-contrast: more")) return !!opts.highContrast;
  if (media.includes("max-width: 760px") || media.includes("max-width: 560px") || media.includes("max-width: 820px")) return true;
  if (media.includes("min-width:")) return false;
  return false;
}

const addSpec = (a: Spec, b: Spec): Spec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cmpSpec = (a: Spec, b: Spec): number => (a[0] !== b[0] ? a[0] - b[0] : a[1] !== b[1] ? a[1] - b[1] : a[2] - b[2]);

function readBalanced(str: string, openIdx: number, openCh: string, closeCh: string): { inner: string; end: number } {
  let depth = 1;
  let i = openIdx + 1;
  let quote: string | null = null;
  while (i < str.length && depth > 0) {
    const ch = str[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < str.length) { i += 2; continue; }
      if (ch === quote) quote = null;
    } else if (ch === "\"" || ch === "'") quote = ch;
    else if (ch === openCh) depth++;
    else if (ch === closeCh) depth--;
    i++;
  }
  return { inner: str.slice(openIdx + 1, i - 1), end: i };
}

function splitCompoundSteps(sel: string): { comb: string; compound: string }[] {
  const steps: { comb: string; compound: string }[] = [];
  let i = 0;
  let pendingComb = "";
  const skipWs = () => {
    while (i < sel.length && /\s/u.test(sel[i]!)) { if (!pendingComb) pendingComb = " "; i++; }
  };
  skipWs();
  pendingComb = "";
  while (i < sel.length) {
    if (sel[i] === ">" || sel[i] === "+" || sel[i] === "~") {
      pendingComb = sel[i]!;
      i++;
      while (i < sel.length && /\s/u.test(sel[i]!)) i++;
      continue;
    }
    const start = i;
    let depthParen = 0;
    let depthBracket = 0;
    let quote: string | null = null;
    while (i < sel.length) {
      const ch = sel[i]!;
      if (quote) {
        if (ch === "\\" && i + 1 < sel.length) { i += 2; continue; }
        if (ch === quote) quote = null;
      } else if (ch === "\"" || ch === "'") quote = ch;
      else if (ch === "(") depthParen++;
      else if (ch === ")") depthParen = Math.max(0, depthParen - 1);
      else if (ch === "[") depthBracket++;
      else if (ch === "]") depthBracket = Math.max(0, depthBracket - 1);
      else if (depthParen === 0 && depthBracket === 0 && (/\s/u.test(ch) || ch === ">" || ch === "+" || ch === "~")) break;
      i++;
    }
    const compound = sel.slice(start, i);
    if (compound) steps.push({ comb: pendingComb, compound });
    pendingComb = "";
    skipWs();
  }
  return steps;
}

function matchCompound(el: El, compound: string): { ok: boolean; spec: Spec } {
  let i = 0;
  let spec: Spec = [0, 0, 0];
  const cls = classesOf(el);
  const tag = tagOf(el);
  while (i < compound.length) {
    const ch = compound[i]!;
    if (ch === "*") { i++; continue; }
    if (ch === "#") {
      const m = /^#([A-Za-z0-9_-]+)/u.exec(compound.slice(i));
      if (!m) return { ok: false, spec };
      if (attr(el, "id") !== m[1]) return { ok: false, spec };
      spec = addSpec(spec, [1, 0, 0]);
      i += m[0].length;
    } else if (ch === ".") {
      const m = /^\.([A-Za-z0-9_-]+)/u.exec(compound.slice(i));
      if (!m) return { ok: false, spec };
      if (!cls.has(m[1]!)) return { ok: false, spec };
      spec = addSpec(spec, [0, 1, 0]);
      i += m[0].length;
    } else if (ch === "[") {
      const { inner, end } = readBalanced(compound, i, "[", "]");
      const eq = /^([A-Za-z0-9_-]+)\s*=\s*"?([^"]*)"?$/u.exec(inner.trim());
      if (eq) {
        const val = attr(el, eq[1]!);
        if (val !== eq[2]) return { ok: false, spec };
      } else {
        const name = inner.trim();
        const has = el.hasAttribute?.(name) || (name === "disabled" && !!el.disabled);
        if (!has) return { ok: false, spec };
      }
      spec = addSpec(spec, [0, 1, 0]);
      i = end;
    } else if (ch === ":") {
      if (compound.startsWith("::", i)) {
        const m = /^::[A-Za-z0-9_-]+/u.exec(compound.slice(i));
        i += m ? m[0].length : 2;
        spec = addSpec(spec, [0, 0, 1]);
        continue;
      }
      const m = /^:([A-Za-z0-9_-]+)/u.exec(compound.slice(i));
      if (!m) return { ok: false, spec };
      const pseudo = m[1]!;
      i += m[0].length;
      if (compound[i] === "(") {
        const { inner, end } = readBalanced(compound, i, "(", ")");
        i = end;
        if (pseudo === "not") {
          const alts = splitTopLevel(inner, ",");
          let maxInner: Spec = [0, 0, 0];
          for (const alt of alts) {
            const sub = matchSteps(el, splitCompoundSteps(alt));
            if (sub.ok) return { ok: false, spec };
            if (cmpSpec(sub.spec, maxInner) > 0) maxInner = sub.spec;
          }
          spec = addSpec(spec, maxInner);
        } else if (pseudo === "has") {
          const alts = splitTopLevel(inner, ",");
          const kids = descendants(el);
          let matched = false;
          for (const alt of alts) {
            const trimmed = alt.trim();
            const rel = trimmed.startsWith(">") ? trimmed.slice(1).trim() : trimmed;
            const steps = splitCompoundSteps(rel);
            const candidates = trimmed.startsWith(">") ? el.childNodes.filter(isEl) : kids;
            for (const c of candidates) {
              const r = matchSteps(c, steps, trimmed.startsWith(">") ? el : undefined);
              if (r.ok) { matched = true; break; }
            }
            if (matched) break;
          }
          if (!matched) return { ok: false, spec };
          spec = addSpec(spec, [0, 1, 0]);
        }
      } else if (pseudo === "disabled") {
        if (!(el.hasAttribute?.("disabled") || el.disabled)) return { ok: false, spec };
        spec = addSpec(spec, [0, 1, 0]);
      } else if (pseudo === "checked") {
        if (!el.checked && !el.hasAttribute?.("checked")) return { ok: false, spec };
        spec = addSpec(spec, [0, 1, 0]);
      } else if (pseudo === "first-child") {
        const sibs = (el.parentNode?.childNodes ?? []).filter(isEl);
        if (sibs[0] !== el) return { ok: false, spec };
        spec = addSpec(spec, [0, 1, 0]);
      } else if (pseudo === "last-child") {
        const sibs = (el.parentNode?.childNodes ?? []).filter(isEl);
        if (sibs[sibs.length - 1] !== el) return { ok: false, spec };
        spec = addSpec(spec, [0, 1, 0]);
      } else if (pseudo === "hover" || pseudo === "focus" || pseudo === "focus-visible" || pseudo === "active") {
        return { ok: false, spec };
      }
    } else {
      const m = /^([A-Za-z0-9_-]+)/u.exec(compound.slice(i));
      if (!m) return { ok: false, spec };
      if (tag !== m[1]!.toLowerCase()) return { ok: false, spec };
      spec = addSpec(spec, [0, 0, 1]);
      i += m[0].length;
    }
  }
  return { ok: true, spec };
}

function matchSteps(el: El, steps: { comb: string; compound: string }[], scopeRoot?: El): { ok: boolean; spec: Spec } {
  if (!steps.length) return { ok: false, spec: [0, 0, 0] };
  const last = steps[steps.length - 1]!;
  const head = matchCompound(el, last.compound);
  if (!head.ok) return { ok: false, spec: [0, 0, 0] };
  if (steps.length === 1) return { ok: true, spec: head.spec };
  const cur: El | null = el;
  let total = head.spec;
  const matchFrom = (node: El, idx: number, comb: string): Spec | null => {
    const step = steps[idx]!;
    if (comb === ">") {
      const p = node.parentNode;
      if (!p || !isEl(p) || (scopeRoot && !scopeRoot.contains?.(p))) return null;
      const r = matchCompound(p, step.compound);
      if (!r.ok) return null;
      if (idx === 0) return r.spec;
      const up = matchFrom(p, idx - 1, step.comb);
      return up ? addSpec(r.spec, up) : null;
    }
    if (comb === "+") {
      const sibs = (node.parentNode?.childNodes ?? []).filter(isEl);
      const prev = sibs[sibs.indexOf(node) - 1];
      if (!prev) return null;
      const r = matchCompound(prev, step.compound);
      if (!r.ok) return null;
      if (idx === 0) return r.spec;
      const up = matchFrom(prev, idx - 1, step.comb);
      return up ? addSpec(r.spec, up) : null;
    }
    for (let anc = node.parentNode; anc && isEl(anc); anc = anc.parentNode) {
      const r = matchCompound(anc, step.compound);
      if (r.ok) {
        if (idx === 0) return r.spec;
        const up = matchFrom(anc, idx - 1, step.comb);
        if (up) return addSpec(r.spec, up);
      }
    }
    return null;
  };
  const rest = matchFrom(cur, steps.length - 2, last.comb);
  if (!rest) return { ok: false, spec: [0, 0, 0] };
  total = addSpec(total, rest);
  return { ok: true, spec: total };
}

const PARSED_ALL = parseCss(ALL_CSS);
const PARSED_PAGES = parseCss(PAGES_CSS);

function computedStyle(el: El, opts: { reducedMotion?: boolean; highContrast?: boolean; rules?: CssRule[] } = {}): Record<string, string> {
  const rules = opts.rules ?? PARSED_ALL;
  const matched: { prop: string; val: string; spec: Spec; order: number }[] = [];
  for (const rule of rules) {
    if (!mediaActive(rule.media, opts)) continue;
    let best: Spec | null = null;
    for (const sel of rule.selectors) {
      if (sel.includes("::")) continue;
      const r = matchSteps(el, splitCompoundSteps(sel));
      if (r.ok && (!best || cmpSpec(r.spec, best) > 0)) best = r.spec;
    }
    if (!best) continue;
    for (const [prop, val] of Object.entries(rule.decls)) matched.push({ prop, val, spec: best, order: rule.order });
  }
  matched.sort((a, b) => cmpSpec(a.spec, b.spec) || a.order - b.order);
  const style: Record<string, string> = {};
  for (const m of matched) style[m.prop] = m.val;
  return style;
}

const bgOf = (s: Record<string, string>): string => s["background-color"] ?? s.background ?? "";
const isFilledGreen = (b: El): boolean => /var\(--accent\)/u.test(bgOf(computedStyle(b)));
const looksDisabled = (b: El): boolean =>
  !!b.disabled || b.hasAttribute?.("disabled") || attr(b, "aria-disabled") === "true" || classesOf(b).has("is-disabled");
const px = (v: string | undefined): number => {
  const m = /^(-?\d+(?:\.\d+)?)px$/u.exec((v ?? "").trim());
  return m ? Number(m[1]) : 0;
};
const fontPx = (s: Record<string, string>): number => {
  if (s["font-size"]) return px(s["font-size"]);
  const f = s.font ?? "";
  const m = /(\d+(?:\.\d+)?)px\//u.exec(f);
  return m ? Number(m[1]) : 0;
};

function hasNestedHas(sel: string): boolean {
  for (let i = 0; i < sel.length; i++) {
    if (sel.startsWith(":has(", i)) {
      const { inner } = readBalanced(sel, i + 4, "(", ")");
      if (inner.includes(":has(")) return true;
    }
  }
  return false;
}

// ---- Devices & Shell setup --------------------------------------------------------------------------

const PIXEL = {
  name: "Pixel (Android)",
  platformClass: "phone-android" as const,
  phone: true as boolean | "iPhone" | "iPad",
  nav: { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 },
};
const IPHONE = {
  name: "iPhone",
  platformClass: "phone-ios" as const,
  phone: "iPhone" as boolean | "iPhone" | "iPad",
  nav: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 },
};
const DEVICES = [PIXEL, IPHONE] as const;

const cleanupHandles: (() => Promise<void>)[] = [];
const flush = async (ticks = 6) => {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });
  }
};

function setNavigator(nav: { userAgent: string; maxTouchPoints: number }) {
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
}
const MAC_NAV = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 };

function withPhoneShell<T>(device: (typeof DEVICES)[number], fn: (main: El) => T): T {
  const htmlEl = (globalThis.document as unknown as { documentElement: { setAttribute: (k: string, v: string) => void; removeAttribute: (k: string) => void } }).documentElement;
  setNavigator(device.nav);
  htmlEl.setAttribute("class", "on-phone");
  markPhone({ classList: { add: () => {} } }, device.nav);
  const oz = makeEl("div", `oz phone-shell ${device.platformClass}`);
  const main = makeEl("main", "main");
  oz.appendChild?.(main);
  dom.root.appendChild(fakeNode(oz));
  try {
    return fn(main);
  } finally {
    if (oz.parentNode) oz.parentNode.removeChild?.(oz);
    htmlEl.removeAttribute("class");
    setNavigator(MAC_NAV);
    markPhone({ classList: { add: () => {} } }, MAC_NAV);
  }
}

async function mountInShell(
  device: (typeof DEVICES)[number],
  el: React.ReactElement,
): Promise<{ main: El; unmount: () => Promise<void> }> {
  const htmlEl = (globalThis.document as unknown as { documentElement: { setAttribute: (k: string, v: string) => void; removeAttribute: (k: string) => void } }).documentElement;
  setNavigator(device.nav);
  htmlEl.setAttribute("class", "on-phone");
  markPhone({ classList: { add: () => {} } }, device.nav);
  const oz = makeEl("div", `oz phone-shell ${device.platformClass}`);
  const main = makeEl("main", "main");
  oz.appendChild?.(main);
  dom.root.appendChild(fakeNode(oz));
  const root = createRoot(main as unknown as Element);
  await act(async () => { root.render(el); });
  await flush();
  let unmounted = false;
  const unmount = async () => {
    if (unmounted) return;
    unmounted = true;
    await act(async () => { root.unmount(); });
    if (oz.parentNode) oz.parentNode.removeChild?.(oz);
    htmlEl.removeAttribute("class");
    setNavigator(MAC_NAV);
    markPhone({ classList: { add: () => {} } }, MAC_NAV);
  };
  cleanupHandles.push(unmount);
  return { main, unmount };
}

async function changeControl(el: El, value: string | boolean): Promise<void> {
  if (typeof value === "boolean") el.checked = value;
  else el.value = value;
  const key = Object.keys(el).find(k => k.startsWith("__reactProps$"));
  const props = key ? (el as unknown as Record<string, { onChange?: (e: unknown) => void }>)[key] : undefined;
  await act(async () => { props?.onChange?.({ target: el, currentTarget: el }); });
  await flush();
}

afterEach(async () => {
  while (cleanupHandles.length) await cleanupHandles.pop()?.();
  markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 });
});

// ---- Fixtures ---------------------------------------------------------------------------------------

const PEOPLE_NAMES = ["Avery Brightwater", "Blake Ashgrove", "Cameron Larkspur", "Drew Halvorsen", "Maya Lin"];

function activityFixtures() {
  const quiet = (i: number, hour: number): TaskRow => ({
    task_id: `quiet-${i}`, kind: "check", skill_id: "sunday.check", skill_hash: "h1", state: "verified",
    created_at: `2026-11-20T${String(hour).padStart(2, "0")}:00:00.000Z`,
    updated_at: `2026-11-20T${String(hour).padStart(2, "0")}:01:00.000Z`,
    failure: null,
    events: [{ task_id: `quiet-${i}`, sequence: 1, at: `2026-11-20T${String(hour).padStart(2, "0")}:00:05.000Z`, type: "tool", detail: "plan:complete" }],
  });
  const older: TaskRow[] = Array.from({ length: 8 }, (_, i) => ({
    task_id: `older-${i}`, kind: "check" as const, skill_id: "sunday.check", skill_hash: "h1", state: "verified" as const,
    created_at: `2026-11-18T${String(17 - i).padStart(2, "0")}:00:00.000Z`,
    updated_at: `2026-11-18T${String(17 - i).padStart(2, "0")}:01:00.000Z`,
    failure: null,
    events: [{ task_id: `older-${i}`, sequence: 1, at: `2026-11-18T${String(17 - i).padStart(2, "0")}:00:05.000Z`, type: "tool" as const, detail: "plan:complete" }],
  }));
  const writeup: TaskRow = {
    task_id: "ask-1", kind: "ask", skill_id: "sunday.writeup", skill_hash: "h2", state: "verified",
    created_at: "2026-11-20T16:10:00.000Z", updated_at: "2026-11-20T16:11:00.000Z", failure: null,
    events: [{ task_id: "ask-1", sequence: 1, at: "2026-11-20T16:10:15.000Z", type: "tool", detail: "needed_positions:complete" }],
  };
  const failed: TaskRow = {
    task_id: "check-4", kind: "check", skill_id: "sunday.check", skill_hash: "h1", state: "failed",
    created_at: "2026-11-19T12:00:00.000Z", updated_at: "2026-11-19T12:00:30.000Z", failure: "denied",
    events: [{ task_id: "check-4", sequence: 1, at: "2026-11-19T12:00:10.000Z", type: "tool", detail: "person_schedules:denied" }],
  };
  const capture = withFictionalOperations(nov22Capture());
  const pagedCapture = {
    ...capture,
    reads: capture.reads.map((r, i) => i === 2 ? { ...r, outcome: "error" as const } : r),
  };
  const changeSection = React.createElement(ChangeHistory, {
    phone: true,
    names: { p1: "Avery Brightwater", p2: "Blake Ashgrove" },
    records: [
      {
        action: "added-unconfirmed", confirmation: "on-screen", organization: "1001", service_type: "1500", plan: "92902197",
        team: "t1", role: "Door Host", person: "p1", sunday: "2026-11-22",
        confirmed_at: "2026-11-20T15:30:00.000Z", sent_at: "2026-11-20T15:30:05.000Z", came_back: "made",
      },
      {
        action: "took-off", confirmation: "on-screen", organization: "1001", service_type: "1500", plan: "92902197",
        team: "t2", role: "Aisle Host", person: "p2", sunday: "2026-11-22",
        confirmed_at: "2026-11-20T15:35:00.000Z", sent_at: "2026-11-20T15:35:05.000Z", came_back: "refused",
      },
    ],
  });
  const tasks: TaskRow[] = [writeup, quiet(1, 15), quiet(2, 14), quiet(3, 13), failed, ...older];
  return {
    tasks,
    trigger: (id: string) => id.startsWith("quiet-") ? ("automatic" as const) : undefined,
    end: () => undefined,
    found: (id: string) => id.startsWith("quiet-") ? ("nothing-new" as const) : undefined,
    capture: pagedCapture,
    changes: { lede: ACTIVITY_LEDE_ON, section: changeSection },
    now: new Date("2026-11-20T17:00:00.000Z"),
  };
}

const HOST = "sheets.fictional-church.example";
const LINK_URL = `https://${HOST}/d/e/2PACX-TESTLINK/pub?gid=0&single=true&output=csv`;
const LIST_CSV = [
  "Volunteer,TeamWithAReallyLongUnbrokenTeamNameFor360pxWrappingTests,Room",
  "Avery Brightwater,Greeters-Overflow-North-Entrance-Volunteer-Group-LongName,East Door",
  "Blake Ashgrove,Ushers,West Door",
].join("\r\n");
const POSITIONS: PositionLabel[] = [
  { position_id: "pos:1", team_id: "7593350", name: "Greeter", interval: null },
  { position_id: "pos:2", team_id: "7593352", name: "Usher", interval: null },
];

function createFakeSources(initial: unknown[] = []) {
  const bytes = (s: string) => [...new TextEncoder().encode(s)];
  let list = [...initial];
  const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    if (command === "church_sources") return list;
    if (command === "church_source_read" || command === "church_link_read") return bytes(LIST_CSV);
    if (command === "church_source_set") {
      const matches = Object.fromEntries(((args?.["matches"] ?? []) as { value: string }[]).map(({ value, ...m }) => [value, m]));
      list = list.map(s => {
        const row = s as Record<string, unknown>;
        return row["id"] === args?.["id"] ? { ...row, label: args?.["label"], column: args?.["column"], ticked: args?.["ticked"], matches } : row;
      });
      return list.find(s => (s as Record<string, unknown>)["id"] === args?.["id"]);
    }
    if (command === "church_link_add") {
      const added = {
        id: "1123456789abcdef", kind: "link", label: String(args?.["label"] ?? "Roster"), shown: `${HOST}/•••`,
        column: null, ticked: [], matches: {}, read_at: "2026-11-20T15:00:00.000Z",
      };
      list = [...list, added];
      return { source: added, sheet: bytes(LIST_CSV) };
    }
    if (command === "church_link_remove" || command === "church_source_remove") {
      list = list.filter(s => (s as Record<string, unknown>)["id"] !== args?.["id"]);
      return null;
    }
    if (command === "church_links_forget_all" || command === "church_sources_forget_all") {
      list = [];
      return null;
    }
    return null;
  });
  return createChurchSources({ invoke: invoke as unknown as SourcesInvoke, now: () => "2026-11-20T15:00:00.000Z" });
}

const SAMPLE_LINK_SOURCE = {
  id: "0123456789abcdef", kind: "link", label: "SundayWelcomeTeamSuperLongListTitleForPhoneWrapping", shown: `${HOST}/•••`,
  column: "TeamWithAReallyLongUnbrokenTeamNameFor360pxWrappingTests",
  ticked: ["Volunteer", "Room"],
  matches: { "Greeters-Overflow-North-Entrance-Volunteer-Group-LongName": { team_id: "7593350" } },
  read_at: null,
};

const PR_C_SELECTOR_MARKERS = [
  ".phone-activity-page",
  ".church-lists",
  ".check-setup",
  ".fr:not(.phone-start):not(.phone-connect)",
  ".fr-sheet-back",
  ".fr-sheet",
  ".fr-sheet-title",
  ".fr-plans",
  ".fr-sheet-acts",
];

// Every rule PR C added, found by where it sits in phone-pages.css (its own section to the end of the file), not by what
// its selector says, so a rule broadened to drop its page marker still counts (review C1 M5).
const PR_C_SECTION = "/* ---- What happened (.col.phone-activity-page; PR C) ---- */";
const PR_C_END = "/* ---- End of PR C's rules";
const PR_C_RULES = parseCss(PAGES_CSS.slice(PAGES_CSS.indexOf(PR_C_SECTION), PAGES_CSS.indexOf(PR_C_END)));

function matchingPrCSelectors(el: El): string[] {
  const hits: string[] = [];
  for (const rule of PR_C_RULES) {
    for (const sel of rule.selectors) {
      if (matchSteps(el, splitCompoundSteps(sel)).ok) hits.push(sel);
    }
  }
  return hits;
}

// ---- CSS Static & Cascade Tests ---------------------------------------------------------------------

describe("PR C CSS rules and cascades in phone-pages.css", () => {
  it("keeps every rule under html.on-phone, uses tokens only, adds no serif font, avoids background: on select, and never nests :has()", () => {
    for (const rule of PARSED_PAGES) {
      for (const sel of rule.selectors) expect(sel.startsWith("html.on-phone ")).toBe(true);
      expect(hasNestedHas(rule.selectors.join(","))).toBe(false);
      for (const [prop, val] of Object.entries(rule.decls)) {
        expect(val).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/iu);
        expect(val).not.toMatch(/Newsreader|--f-display/u);
        if (prop === "background") {
          for (const sel of rule.selectors) expect(sel).not.toMatch(/\bselect\b/u);
        }
      }
    }
    for (const rule of parseCss(SHELL_CSS)) {
      expect(hasNestedHas(rule.selectors.join(","))).toBe(false);
    }
  });

  it("styles What happened (.col.phone-activity-page) with Direction A grouped logs, 48px disclosure rows, focus inset, state chips, and reduced-motion/contrast support", () => {
    for (const device of DEVICES) {
      withPhoneShell(device, main => {
        const col = makeEl("div", "col phone-activity-page");
        main.appendChild?.(col);
        const dayH = makeEl("h3", "recent-day-h");
        const olRecent = makeEl("ol", "log recent");
        const li1 = makeEl("li");
        const det = makeEl("details", "recent-task");
        const sum = makeEl("summary");
        det.appendChild?.(sum);
        li1.appendChild?.(det);
        olRecent.appendChild?.(li1);
        const olReads = makeEl("ol", "log");
        const readOk = makeEl("li");
        const okChip = makeEl("span", "small");
        readOk.appendChild?.(okChip);
        const readProb = makeEl("li", "is-problem");
        const probChip = makeEl("span", "small");
        readProb.appendChild?.(probChip);
        olReads.appendChild?.(readOk);
        olReads.appendChild?.(readProb);
        const flushBtn = makeEl("button", "btn btn-quiet btn-sm btn-flush");
        col.appendChild?.(dayH);
        col.appendChild?.(olRecent);
        col.appendChild?.(olReads);
        col.appendChild?.(flushBtn);

        const dayStyle = computedStyle(dayH);
        expect(dayStyle.font ?? dayStyle["font-family"]).not.toContain("--f-display");
        if (device === IPHONE) {
          expect(dayStyle["text-transform"]).toBe("uppercase");
          expect(computedStyle(olRecent)["border-radius"]).toBe("16px");
          expect(computedStyle(olRecent)["overflow"]).toBe("hidden");
        } else {
          expect(dayStyle.color).toBe("var(--accent-ink)");
          expect(computedStyle(olRecent)["border-radius"]).toBe("0");
          expect(computedStyle(olRecent).margin).toBe("0 -16px");
        }
        const sumStyle = computedStyle(sum);
        expect(px(sumStyle["min-height"])).toBeGreaterThanOrEqual(48);
        expect(sumStyle["overflow-wrap"]).toBe("anywhere");
        const flushStyle = computedStyle(flushBtn);
        expect(px(flushStyle["min-height"])).toBeGreaterThanOrEqual(48);
        expect(flushStyle.width).toBe("100%");
        expect(computedStyle(okChip)["background-color"] ?? computedStyle(okChip).background).toContain("var(--stone-tint)");
        expect(computedStyle(probChip)["background-color"] ?? computedStyle(probChip).background).toContain("var(--attn-tint)");
        expect(computedStyle(probChip).color).toBe("var(--attn)");

        const highContrastSum = computedStyle(sum, { highContrast: true });
        expect(highContrastSum["text-decoration"]).toContain("underline");
      });
    }
  });

  it("styles Church lists (.col.church-lists) for 360px readability, >= 48px targets, >= 16px controls, right switches, and prefers-reduced-motion", () => {
    for (const device of DEVICES) {
      withPhoneShell(device, main => {
        const col = makeEl("div", "col church-lists");
        main.appendChild?.(col);

        const list = makeEl("section", "find church-list");
        const nameInput = makeEl("input", "input own-name");
        const selCol = makeEl("select", "input own-column");
        const findInput = makeEl("input", "input own-find");
        const matchTbl = makeEl("table", "own-table match-table");
        const tbody = makeEl("tbody");
        const tr = makeEl("tr");
        const matchTh = makeEl("th", "match-value");
        const matchSel = makeEl("select", "input match-select");
        // The real row (church-lists-page.tsx MatchTable): the value's header, then a cell holding a suggestion with its
        // button and the choice (review C2 L2).
        const matchTd = makeEl("td");
        const matchCell = makeEl("div", "match-cell");
        const suggest = makeEl("span", "match-suggest");
        const useBtn = makeEl("button", "btn btn-secondary btn-sm");
        suggest.appendChild?.(useBtn);
        matchCell.appendChild?.(suggest);
        matchCell.appendChild?.(matchSel);
        matchTd.appendChild?.(matchCell);
        tr.appendChild?.(matchTh);
        tr.appendChild?.(matchTd);
        tbody.appendChild?.(tr);
        matchTbl.appendChild?.(tbody);
        const ticks = makeEl("fieldset", "own-ticks");
        const tick = makeEl("label", "confirmation");
        const cb = makeEl("input");
        cb.setAttribute?.("type", "checkbox");
        const lbl = makeEl("span");
        tick.appendChild?.(cb);
        tick.appendChild?.(lbl);
        ticks.appendChild?.(tick);
        list.appendChild?.(nameInput);
        list.appendChild?.(selCol);
        list.appendChild?.(findInput);
        list.appendChild?.(matchTbl);
        list.appendChild?.(ticks);
        col.appendChild?.(list);

        expect(computedStyle(list)["border-radius"]).toBe(device === IPHONE ? "16px" : "12px");
        for (const ctrl of [nameInput, selCol, findInput, matchSel]) {
          const st = computedStyle(ctrl);
          expect(px(st["min-height"])).toBeGreaterThanOrEqual(48);
          expect(fontPx(st)).toBeGreaterThanOrEqual(16);
          expect(st.width).toBe("100%");
          expect(st["max-width"]).toBe("none");
        }
        expect(computedStyle(matchSel)["min-width"]).toBe("0");
        expect(computedStyle(matchSel)["background-color"]).toBe("var(--paper)");
        expect(computedStyle(matchSel)["background-image"]).toBeTruthy();
        expect(computedStyle(matchTh)["overflow-wrap"]).toBe("anywhere");
        expect(computedStyle(matchTh)["white-space"]).toBe("normal");
        // The row stays a table row (review C1 M3): no display change, the value wraps beside its choice.
        expect(computedStyle(tr, { rules: PR_C_RULES }).display).toBeUndefined();
        expect(computedStyle(matchTd, { rules: PR_C_RULES }).display).toBeUndefined();
        expect(computedStyle(matchTd)["overflow-wrap"]).toBe("anywhere");
        expect(computedStyle(matchCell)["flex-direction"]).toBe("column");
        expect(computedStyle(matchCell)["min-width"]).toBe("0");
        expect(computedStyle(ticks)["flex-direction"]).toBe("column");
        expect(px(computedStyle(tick)["min-height"])).toBeGreaterThanOrEqual(48);
        expect(computedStyle(lbl)["overflow-wrap"]).toBe("anywhere");
        expect(computedStyle(cb).appearance).toBe("none");
        expect(computedStyle(cb).order).toBe("2");
        expect(computedStyle(cb, { reducedMotion: true }).transition).toBe("none");
      });
    }
  });

  it("styles Mac-looking setup screens (.fr:not(.phone-start):not(.phone-connect), .fr-sheet, .check-setup) to Direction A while leaving .phone-start/.phone-connect untouched", () => {
    for (const device of DEVICES) {
      withPhoneShell(device, main => {
        const fr = makeEl("section", "fr");
        const title = makeEl("h1", "fr-title");
        const link = makeEl("button", "fr-link");
        const serviceBtn = makeEl("button", "fr-service");
        const fold = makeEl("details", "fr-fold");
        const sum = makeEl("summary");
        fold.appendChild?.(sum);
        fr.appendChild?.(title);
        fr.appendChild?.(link);
        fr.appendChild?.(serviceBtn);
        fr.appendChild?.(fold);

        const sheetBack = makeEl("div", "fr-sheet-back");
        const sheet = makeEl("div", "fr-sheet");
        const sheetTitle = makeEl("h2", "fr-sheet-title");
        const planInput = makeEl("input", "input");
        sheet.appendChild?.(sheetTitle);
        sheet.appendChild?.(planInput);
        sheetBack.appendChild?.(sheet);

        const check = makeEl("section", "check-setup");
        const rows = makeEl("ul", "check-rows");
        const row = makeEl("li", "check-row");
        const fix = makeEl("button", "btn btn-secondary btn-sm check-fix");
        row.appendChild?.(fix);
        rows.appendChild?.(row);
        check.appendChild?.(rows);

        main.appendChild?.(fr);
        main.appendChild?.(sheetBack);
        main.appendChild?.(check);

        expect(computedStyle(title).font).toContain("--f-ui");
        expect(computedStyle(title).font).not.toContain("--f-display");
        expect(computedStyle(sheetTitle).font).toContain("--f-ui");
        expect(px(computedStyle(link)["min-height"])).toBeGreaterThanOrEqual(48);
        expect(px(computedStyle(serviceBtn)["min-height"])).toBeGreaterThanOrEqual(56);
        expect(px(computedStyle(sum)["min-height"])).toBeGreaterThanOrEqual(48);
        expect(px(computedStyle(planInput)["min-height"])).toBeGreaterThanOrEqual(48);
        expect(fontPx(computedStyle(planInput))).toBeGreaterThanOrEqual(16);
        expect(computedStyle(sheetBack)["z-index"]).toBe("60");
        expect(computedStyle(sheet)["border-radius"]).toBe("20px 20px 0 0");
        expect(computedStyle(row)["flex-direction"]).toBe("column");
        expect(px(computedStyle(fix)["min-height"])).toBeGreaterThanOrEqual(48);
        expect(computedStyle(fix).width).toBe("100%");
        expect(computedStyle(link, { highContrast: true })["text-decoration"]).toContain("underline");
      });
    }
  });
});

// ---- Page Behavioural & Layout Tests ----------------------------------------------------------------

describe("What happened on a phone (Pixel and iPhone)", () => {
  for (const device of DEVICES) {
    it(`${device.name}: connected What happened keeps wording, scopes with phone-activity-page, expands details, has 0 filled buttons, and leaks no names or forbidden words`, async () => {
      const fx = activityFixtures();
      const { main, unmount } = await mountInShell(
        device,
        React.createElement(
          DayProvider,
          { value: UNKNOWN_WORDS },
          React.createElement(ActivityPage, {
            capture: fx.capture,
            tasks: fx.tasks,
            now: fx.now,
            trigger: fx.trigger,
            end: fx.end,
            found: fx.found,
            changes: fx.changes,
          }),
        ),
      );

      const pageCol = main.childNodes.find(n => isEl(n) && classesOf(n).has("col"))!;
      expect(classesOf(pageCol).has("phone-activity-page")).toBe(true);

      const seen = seenOf(main);
      expect(seen).toContain("What Ozzie did");
      expect(seen).toContain("Recent work");
      expect(seen).toContain(HISTORY_TITLE);
      expect(seen).toContain(onThisPhone(HISTORY_WHO_PHONE));
      expect(seen).toContain("Every read in the latest check");
      expect(seen).not.toMatch(HIDDEN_WORDS);

      const buttons = descendants(main).filter(n => tagOf(n) === "button" && !isHidden(n));
      const filled = buttons.filter(b => !looksDisabled(b) && isFilledGreen(b));
      expect(filled.length).toBe(0);
      for (const b of buttons) expect(px(computedStyle(b)["min-height"])).toBeGreaterThanOrEqual(48);

      const summaries = descendants(main).filter(n => tagOf(n) === "summary" && !isHidden(n));
      expect(summaries.length).toBeGreaterThan(0);
      for (const s of summaries) {
        const st = computedStyle(s);
        expect(px(st["min-height"])).toBeGreaterThanOrEqual(48);
        expect(st["overflow-wrap"]).toBe("anywhere");
      }

      const showMore = dom.button("Show earlier work (3 more)");
      expect(showMore).not.toBeNull();
      expect(px(computedStyle(showMore as unknown as El)["min-height"])).toBeGreaterThanOrEqual(48);
      await act(async () => { dom.press(showMore!); });
      expect(dom.button("Show only the newest 10")).not.toBeNull();

      expect(fieldsSaying(main as unknown as Parameters<typeof fieldsSaying>[0], PEOPLE_NAMES)).toEqual([]);
      await unmount();
    });

    it(`${device.name}: Example church What happened keeps ExampleBand's 'Set up my church' as sole filled button`, async () => {
      const fx = activityFixtures();
      const { main, unmount } = await mountInShell(
        device,
        React.createElement(
          DayProvider,
          { value: UNKNOWN_WORDS },
          React.createElement(
            React.Fragment,
            null,
            React.createElement(ExampleBand, { onLeave: () => {}, onSetUp: () => {} }),
            React.createElement(ActivityPage, { capture: fx.capture, tasks: fx.tasks, now: fx.now, fictional: true }),
          ),
        ),
      );
      const buttons = descendants(main).filter(n => tagOf(n) === "button" && !isHidden(n));
      const filled = buttons.filter(b => !looksDisabled(b) && isFilledGreen(b));
      expect(filled.map(b => b.childNodes.map(c => c.nodeValue ?? c.childNodes.map(x => x.nodeValue ?? "").join("")).join(""))).toEqual(["Set up my church"]);
      await unmount();
    });
  }
});

describe("Church lists on a phone (Pixel and iPhone)", () => {
  for (const device of DEVICES) {
    it(`${device.name}: hides Mac-only controls, renders 48px targets & 16px inputs, switches stay checkboxes, and LinkForm/Confirm obey one-filled-button`, async () => {
      const sources = createFakeSources([SAMPLE_LINK_SOURCE]);
      await sources.load();
      const { main, unmount } = await mountInShell(
        device,
        React.createElement(
          React.Fragment,
          null,
          React.createElement(ExampleBand, { onLeave: () => {}, onSetUp: () => {} }),
          React.createElement(ChurchListsPage, { sources, positions: POSITIONS, phone: device.phone, phoneStays: LISTS_STAYS_PHONE }),
        ),
      );

      const text = seenOf(main);
      expect(text).toContain(LISTS_STAYS_PHONE);
      expect(text).toContain(LISTS_WHEN_PHONE);
      expect(text).not.toContain("Add a list from this Mac");
      expect(text).not.toContain("How to save a list");
      expect(text).not.toMatch(HIDDEN_WORDS);

      // At rest in Example mode, only "Set up my church" is filled green.
      const restFilled = descendants(main).filter(n => tagOf(n) === "button" && !isHidden(n) && !looksDisabled(n) && isFilledGreen(n));
      expect(restFilled).toHaveLength(1);
      expect((restFilled[0] as unknown as { textContent: string }).textContent).toBe("Set up my church");

      // Checkboxes keep checkbox semantics & wrap cleanly inside >= 48px rows.
      const checkboxes = descendants(main).filter(n => tagOf(n) === "input" && attr(n, "type") === "checkbox");
      expect(checkboxes.length).toBeGreaterThan(0);
      for (const cb of checkboxes) {
        expect(attr(cb, "role")).toBeNull();
        expect(px(computedStyle(cb.parentNode!)["min-height"])).toBeGreaterThanOrEqual(48);
        expect(computedStyle(cb).appearance).toBe("none");
        expect(computedStyle(cb).order).toBe("2");
      }

      // Open private link form and fill it -> "Add this list" becomes sole filled button, ExampleBand steps down.
      await act(async () => { dom.press(dom.button("Add a list from a private link")!); });
      const formSeen = seenOf(main);
      expect(formSeen).toContain(onThisListPhone(LINK_WHO_READS_PHONE, device.phone));

      const linkForm = descendants(main).find(n => classesOf(n).has("church-link-form"))!;
      const inputs = descendants(main).filter(n => (tagOf(n) === "input" || tagOf(n) === "select") && attr(n, "type") !== "checkbox" && !isHidden(n));
      for (const inp of inputs) {
        const st = computedStyle(inp);
        expect(px(st["min-height"])).toBeGreaterThanOrEqual(48);
        expect(fontPx(st)).toBeGreaterThanOrEqual(16);
      }

      const nameField = descendants(linkForm).find(n => classesOf(n).has("own-name"))!;
      const linkField = descendants(linkForm).find(n => classesOf(n).has("own-link"))!;
      await changeControl(nameField, "Welcome Hosts");
      await changeControl(linkField, LINK_URL);

      const formFilled = descendants(main).filter(n => tagOf(n) === "button" && !isHidden(n) && !looksDisabled(n) && isFilledGreen(n));
      expect(formFilled.map(b => (b as unknown as { textContent: string }).textContent)).toEqual(["Add this list"]);

      // Close LinkForm cleanly and check Confirm ("Remove this list").
      await act(async () => { dom.press(dom.button("Not now")!); });
      await act(async () => { dom.press(dom.button("Remove this list")!); });
      const confirmFilled = descendants(main).filter(n => tagOf(n) === "button" && !isHidden(n) && !looksDisabled(n) && isFilledGreen(n));
      expect(confirmFilled.map(b => (b as unknown as { textContent: string }).textContent)).toEqual(["Yes, remove it"]);
      await act(async () => { dom.press(dom.button("Keep it")!); });

      expect(fieldsSaying(main as unknown as Parameters<typeof fieldsSaying>[0], PEOPLE_NAMES)).toEqual([]);
      await unmount();
    });

    it(`${device.name}: removing a list names the device and keeps the list's own name as the church wrote it (review round 49)`, async () => {
      const sources = createFakeSources([{ ...SAMPLE_LINK_SOURCE, label: "Who answers the phone" }]);
      await sources.load();
      const { main, unmount } = await mountInShell(device, React.createElement(ChurchListsPage, { sources, positions: POSITIONS, phone: device.phone, phoneStays: LISTS_STAYS_PHONE }));
      await act(async () => { dom.press(dom.button("Remove this list")!); });
      expect(seenOf(main)).toContain(`Remove “Who answers the phone” from Ozzie? Ozzie forgets this list, its matches and its link, and deletes the link from ${onThisListPhone("this phone's secure storage", device.phone)}.`);
      await act(async () => { dom.press(dom.button("Keep it")!); });
      await unmount();
    });

    it(`${device.name}: empty connected Church lists shows LISTS_PRIVATE_PHONE and 0 filled buttons`, async () => {
      const sources = createFakeSources([]);
      await sources.load();
      const { main, unmount } = await mountInShell(
        device,
        React.createElement(ChurchListsPage, { sources, positions: POSITIONS, phone: device.phone, phoneStays: LISTS_STAYS_PHONE }),
      );
      expect(seenOf(main)).toContain(LISTS_PRIVATE_PHONE);
      const filled = descendants(main).filter(n => tagOf(n) === "button" && !isHidden(n) && !looksDisabled(n) && isFilledGreen(n));
      expect(filled).toHaveLength(0);
      for (const b of descendants(main).filter(n => tagOf(n) === "button")) {
        expect(px(computedStyle(b)["min-height"])).toBeGreaterThanOrEqual(48);
      }
      expect(FORGET_ALL.length).toBeGreaterThan(0);
      await unmount();
    });
  }
});

describe("Setting up on a phone (Pixel and iPhone)", () => {
  for (const device of DEVICES) {
    it(`${device.name}: leaves phone-start onboarding screens untouched by PR C rules`, async () => {
      const { main: m1, unmount: u1 } = await mountInShell(
        device,
        React.createElement(PhoneWelcome, { rules: defaultRules, resume: null, onConnect: () => {}, onExample: () => {}, onPromises: () => {} }),
      );
      for (const el of allEls(m1).filter(isEl)) expect(matchingPrCSelectors(el)).toEqual([]);
      await u1();

      const { main: m2, unmount: u2 } = await mountInShell(
        device,
        React.createElement(PhoneConnectPage, {
          again: false, failure: null, resume: null, offline: false, working: false,
          onOpen: () => {}, onNotNow: () => {},
        }),
      );
      for (const el of allEls(m2).filter(isEl)) expect(matchingPrCSelectors(el)).toEqual([]);
      await u2();
    });

    it(`${device.name}: WaitingStep has no step eyebrow, sans title, 48px targets, and 0 filled buttons`, async () => {
      const { main, unmount } = await mountInShell(
        device,
        React.createElement(WaitingStep, { checking: false, slow: false, working: false, onAgain: () => {}, onCancel: () => {}, step: null }),
      );
      const text = seenOf(main);
      expect(text).toContain(FIRST_RUN.openAgain);
      expect(text).not.toContain(FIRST_RUN.waitingEyebrow);
      const h1 = descendants(main).find(n => tagOf(n) === "h1")!;
      expect(computedStyle(h1).font).toContain("--f-ui");
      expect(computedStyle(h1).font).not.toContain("--f-display");
      const btns = descendants(main).filter(n => tagOf(n) === "button");
      expect(btns.filter(b => !looksDisabled(b) && isFilledGreen(b))).toHaveLength(0);
      for (const b of btns) expect(px(computedStyle(b)["min-height"])).toBeGreaterThanOrEqual(48);
      await unmount();
    });

    it(`${device.name}: YourService (picker + ChooseDifferent + waiting result) has sans headings, >= 48px & >= 16px controls, and <= 1 filled button`, async () => {
      // The picker reads the real clock as well as nowMs: pin it, or these January 2027 plans pass and the picker shows
      // its nothing-planned screen instead (review C1 M4).
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-11-20T15:00:00.000Z"));
      onTestFinished(() => { vi.useRealTimers(); });
      const sat = { id: "1600", name: "Saturday Night", problem: null, next: planNext("93000001", "2027-01-02T17:00:00Z", ["2027-01-02T23:00:00Z"]) };
      const sun = { id: "1500", name: "Sunday Morning", problem: null, next: planNext("92902197", "2027-01-03T09:00:00Z", ["2027-01-03T15:00:00Z"]) };
      const native = fakeNative({ pick_service: pickReply(sat, sun, NOTHING_PLANNED), upcoming_plans: [] });
      const { main: mPick, unmount: uPick } = await mountInShell(
        device,
        React.createElement(YourService, {
          bridge: native.bridge,
          settings: { clientId: "", organization: "1001", serviceTypeId: "", planId: "" },
          onSettings: () => {},
          church: "Fictional Grace Church",
          read: async () => nov22Capture(),
          result: null,
          rules: false,
          intervalMinutes: 60,
          aiOffered: false,
          nowMs: Date.parse("2026-11-20T15:00:00.000Z"),
          onNext: () => {},
          onDeferred: () => {},
          onRead: () => {},
        }),
      );
      const pickerButtons = descendants(mPick).filter(n => tagOf(n) === "button" && !isHidden(n));
      const pickerText = pickerButtons.map(b => seenOf(b)).join(" | ");
      expect(pickerText).toContain("Saturday Night");
      expect(pickerText).toContain("Sunday Morning");
      expect(pickerButtons.filter(b => !looksDisabled(b) && isFilledGreen(b))).toHaveLength(0);
      for (const b of pickerButtons) expect(px(computedStyle(b)["min-height"])).toBeGreaterThanOrEqual(48);
      await uPick();

      const { main, unmount } = await mountInShell(
        device,
        React.createElement(YourService, {
          bridge: native.bridge,
          settings: { clientId: "", organization: "1001", serviceTypeId: "1500", planId: "92902197" },
          onSettings: () => {},
          church: "Fictional Grace Church",
          read: async () => nov22Capture(),
          result: null,
          rules: false,
          intervalMinutes: 60,
          aiOffered: false,
          nowMs: Date.parse("2026-11-20T15:00:00.000Z"),
          onNext: () => {},
          onDeferred: () => {},
          onRead: () => {},
        }),
      );
      const watchingBtns = descendants(main).filter(n => tagOf(n) === "button" && !isHidden(n));
      expect(watchingBtns.filter(b => !looksDisabled(b) && isFilledGreen(b)).map(b => (b as unknown as { textContent: string }).textContent)).toEqual([SERVICE.goToday]);
      for (const b of watchingBtns) expect(px(computedStyle(b)["min-height"])).toBeGreaterThanOrEqual(48);

      await act(async () => { dom.press(dom.button(SERVICE.different)!); });
      await flush();
      const planAddr = descendants(main).find(n => attr(n, "id") === "fr-plan-address")!;
      expect(px(computedStyle(planAddr)["min-height"])).toBeGreaterThanOrEqual(48);
      expect(fontPx(computedStyle(planAddr))).toBeGreaterThanOrEqual(16);
      const sheetTitle = descendants(main).find(n => classesOf(n).has("fr-sheet-title"))!;
      expect(computedStyle(sheetTitle).font).toContain("--f-ui");
      await unmount();
    });

    it(`${device.name}: SwitchStep restyles SwitchQuestionPanel cleanly`, async () => {
      const { main, unmount } = await mountInShell(
        device,
        React.createElement(
          JobsAtStakeContext.Provider,
          { value: { jobs: [], returning: null } },
          React.createElement(
            "section",
            { className: "fr" },
            React.createElement(SwitchQuestionPanel, {
              question: { id: 1, from: "1001", from_name: "Fictional First", to: "1002", to_name: "Fictional Second", from_client: "ozzie", others: [], fresh: true },
              stake: { from: true, to: false },
              working: false,
              onAnswer: () => {},
            }),
          ),
        ),
      );
      const btns = descendants(main).filter(n => tagOf(n) === "button");
      expect(btns.filter(b => !looksDisabled(b) && isFilledGreen(b)).length).toBeLessThanOrEqual(1);
      for (const b of btns) expect(px(computedStyle(b)["min-height"])).toBeGreaterThanOrEqual(48);
      await unmount();
    });

    it(`${device.name}: CheckMySetup hides Mac-only rows, makes 'Check again' the sole filled button, and keeps every control >= 48px`, async () => {
      const native = fakeNative({
        setup_check: {
          planning_center: "not-connected", church: null, checked_at_ms: Date.now(), service: "none",
          ai: "none", ai_route: "none", ai_provider: null, notices: "denied", start_with_mac: "off", report: "planning_center: not-connected",
        },
      });
      const { main, unmount } = await mountInShell(
        device,
        React.createElement(
          DayProvider,
          { value: UNKNOWN_WORDS },
          React.createElement(
            "div",
            { className: "col" },
            React.createElement(CheckMySetup, {
              known: {
                connection: { state: "disconnected", organization: "", checked_at_ms: 0, source: "", problem: null },
                watched: null,
                ai: { configured: false, route: "none", label: "", setup: "no-route" },
              },
              onConnect: () => {},
              onChooseService: () => {},
              onChangeAi: () => {},
              onOpenNotices: () => {},
              onTurnOnStart: () => {},
              onPhone: () => {},
              bridge: native.bridge,
            }),
          ),
        ),
      );
      const seen = seenOf(main);
      expect(seen).toContain(CHECK_TITLE);
      expect(seen).not.toContain("Open Notifications settings");
      expect(seen).not.toContain("Start Ozzie when this Mac starts");
      const btns = descendants(main).filter(n => tagOf(n) === "button");
      const filled = btns.filter(b => !looksDisabled(b) && isFilledGreen(b));
      expect(filled.map(b => (b as unknown as { textContent: string }).textContent)).toEqual(["Check again"]);
      for (const b of btns) expect(px(computedStyle(b)["min-height"])).toBeGreaterThanOrEqual(48);
      await unmount();
    });
  }
});

describe("No leak onto Today, Ask, Keeping watch, Settings, Church rules, or shared WriteUpBlock/TaskAccount (every other page: the static scope check below)", () => {
  it("shared TaskAccount markup is unchanged and matches zero PR C rules on Today and Keeping watch", async () => {
    const capture = nov22Capture();
    const accountHtmlMac = renderToStaticMarkup(
      React.createElement(DayProvider, { value: UNKNOWN_WORDS }, React.createElement(TaskAccount, {
        account: { started: "Asked by you · 11:00 AM", looked: ["Greeters"], ai: "No AI used.", ended: "Finished." },
      })),
    );
    const { item, brief } = (() => {
      const b = buildSundayBrief(capture, RULES, capture.completed_at);
      const it0 = defaultPlan("keep-sunday-covered", "2026-11-20T15:00:00.000Z", "America/Chicago");
      return { item: it0, brief: b };
    })();

    for (const device of DEVICES) {
      const todayHtmlMac = (() => {
        markPhone({ classList: { add: () => {} } }, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 });
        return renderToStaticMarkup(React.createElement(DayProvider, { value: UNKNOWN_WORDS }, React.createElement(TodayPage, {
          brief, onSunday: () => {}, names: {},
        })));
      })();

      const { main: todayMain, unmount: uToday } = await mountInShell(
        device,
        React.createElement(DayProvider, { value: UNKNOWN_WORDS }, React.createElement(TodayPage, {
          brief, onSunday: () => {}, names: {},
        })),
      );
      expect(todayHtmlMac).toContain("today");
      for (const el of allEls(todayMain).filter(isEl)) expect(matchingPrCSelectors(el)).toEqual([]);
      await uToday();

      const { main: watchMain, unmount: uWatch } = await mountInShell(
        device,
        React.createElement(
          DayProvider,
          { value: UNKNOWN_WORDS },
          React.createElement(ProactivePage, {
            view: {
              prefs: cleanPrefs({}),
              schedule: newSchedule(),
              history: [],
              latest: {},
              running: false,
              unseen: 0,
            },
            names: {}, organization: "1001", planId: "92902197", readiness: "ready",
            busy: false, now: "2026-11-20T15:00:00.000Z", onCheckNow: async () => {}, onPause: async () => {}, onResume: async () => {}, onPrefs: async () => {},
          }),
        ),
      );
      for (const el of allEls(watchMain).filter(isEl)) expect(matchingPrCSelectors(el)).toEqual([]);
      await uWatch();

      const { main: rulesMain, unmount: uRules } = await mountInShell(
        device,
        React.createElement(RulesPage, {
          rules: RULES as SundayRules, onChange: () => {}, positions: POSITIONS, procedureDay: UNKNOWN_WORDS,
          panels: { save: async () => true, open: async () => null },
        }),
      );
      for (const el of allEls(rulesMain).filter(isEl)) expect(matchingPrCSelectors(el)).toEqual([]);
      await uRules();

      const settingsObj: Settings = { clientId: "", organization: "1001", serviceTypeId: "1500", planId: "92902197" };
      const { main: settingsMain, unmount: uSettings } = await mountInShell(
        device,
        React.createElement(DayProvider, { value: UNKNOWN_WORDS }, React.createElement(ConnectionPage, {
          status: { state: "connected", organization: "1001", checked_at_ms: Date.now(), source: "", problem: null, scopes: "services" },
          settings: settingsObj,
          onSettings: () => {},
          onStatus: () => {},
          phone: true,
        })),
      );
      for (const el of allEls(settingsMain).filter(isEl)) expect(matchingPrCSelectors(el)).toEqual([]);
      await uSettings();

      const { main: askMain, unmount: uAsk } = await mountInShell(
        device,
        React.createElement(
          DayProvider,
          { value: UNKNOWN_WORDS },
          React.createElement(AskPanel, {
            open: true, onClose: () => {},
            ask: async () => ({ state: "answered" as const, answer: { body: "All clear.", draft: null, notCovered: false, basedOn: "check", gaps: [], procedure: null, steps: [], aiSteps: 0, page: "sunday" as const } }),
            brief, modelReady: true, onOpen: () => {},
          }),
        ),
      );
      for (const el of allEls(askMain).filter(isEl)) expect(matchingPrCSelectors(el)).toEqual([]);
      await uAsk();

      const { main: sharedMain, unmount: uShared } = await mountInShell(
        device,
        React.createElement(
          DayProvider,
          { value: UNKNOWN_WORDS },
          React.createElement(
            "div",
            { className: "col" },
            React.createElement(TaskAccount, { account: { started: "Asked by you · 11:00 AM", looked: ["Greeters"], ai: "No AI used.", ended: "Finished." } }),
            React.createElement(PlanCard, {
              plan: item,
              context: {
                organization: "1001", granted: ["services"], modelReady: true, connected: true,
                zone: "America/Chicago", macZone: "America/Chicago", now: () => "2026-11-20T15:00:00.000Z", existing: [],
              },
              actions: { start: async () => {}, onSettings: () => {}, onAutomatic: () => {} },
            }),
            React.createElement(WriteUpBlock, {
              item: { template: "keep-sunday-covered", at: "2026-11-20T15:00:00.000Z", trigger: "manual" },
              writeup: {
                item: "1", responsibility_id: "r1", run_id: "run-1", organization: "1001", at: "2026-11-20T15:00:00.000Z",
                kind: "written", lines: ["Checked everything."], based_on: "check", gaps: [], steps: [],
              },
              names: {}, now: "2026-11-20T15:05:00.000Z",
            }),
          ),
        ),
      );
      for (const el of allEls(sharedMain).filter(isEl)) expect(matchingPrCSelectors(el)).toEqual([]);
      await uShared();
    }
    expect(accountHtmlMac).toContain('class="task-account stack-tight"');
  });
});

describe("Review round 1 (PR C) fixes", () => {
  const rulesFor = (pred: (sel: string) => boolean) => PR_C_RULES.filter(r => r.selectors.some(pred));
  const allSelectors = PR_C_RULES.flatMap(r => r.selectors);

  it("the PR C section exists and every selector in it is held to a PR C page or setup screen (M5)", () => {
    expect(PAGES_CSS.indexOf(PR_C_SECTION)).toBeGreaterThan(0);
    expect(PAGES_CSS.indexOf(PR_C_END)).toBeGreaterThan(PAGES_CSS.indexOf(PR_C_SECTION));
    expect(allSelectors.length).toBeGreaterThan(50);
    for (const sel of allSelectors) {
      expect(sel.startsWith("html.on-phone ")).toBe(true);
      expect(PR_C_SELECTOR_MARKERS.some(m => sel.includes(m)), sel).toBe(true);
    }
  });

  it("a service row keeps the Mac's --control edge, its chosen state's accent edge and tint, and Increase Contrast (M1)", () => {
    const service = rulesFor(sel => /\.fr-service$/u.test(sel));
    expect(service.length).toBeGreaterThan(0);
    for (const r of service) {
      for (const prop of Object.keys(r.decls)) expect(prop).not.toMatch(/^(border(?!-radius)|background|padding)/u);
    }
  });

  it("the setup sheet keeps clear of the notch and rounded corners in landscape (M2)", () => {
    const back = rulesFor(sel => /\.fr-sheet-back$/u.test(sel));
    expect(back.map(r => r.decls["padding"] ?? r.decls["padding-top"] ?? "").join(" ")).toContain("safe-area-inset-top");
    const sheet = rulesFor(sel => /\.oz\.phone-shell \.fr-sheet$/u.test(sel)).filter(r => r.decls["padding"]);
    expect(sheet).toHaveLength(1);
    for (const side of ["left", "right", "bottom"]) expect(sheet[0]!.decls["padding"]).toContain(`safe-area-inset-${side}`);
    // vh in the rule; dvh where the phone knows it (phone-shell.test.ts checks the @supports rule).
    expect(sheet[0]!.decls["max-height"]).toContain("100vh");
    expect(sheet[0]!.decls["max-height"]).toContain("safe-area-inset-top");
  });

  it("the match table stays a real table, so VoiceOver says each row's value with its choice (M3)", () => {
    const tableBits = rulesFor(sel => /\.match-table( (thead|tbody|tr|th|td)\b.*)?$/u.test(sel));
    expect(tableBits.length).toBeGreaterThan(0);
    for (const r of tableBits) expect(r.decls["display"], r.selectors.join(", ")).toBeUndefined();
    expect(rulesFor(sel => /\.match-table$/u.test(sel)).some(r => r.decls["table-layout"] === "fixed")).toBe(true);
  });

  it("a list's name field on a phone is one line high, not a 14rem column (L1)", () => {
    expect(rulesFor(sel => /\.church-lists \.own-name$/u.test(sel)).some(r => r.decls["flex"] === "none")).toBe(true);
  });

  it("a disabled setup link still looks unavailable (L3)", () => {
    expect(rulesFor(sel => /\.fr-link:disabled$/u.test(sel)).some(r => r.decls["color"] === "var(--ink-3)")).toBe(true);
  });

  it("long service, plan and church names wrap on the setup screens and in the sheet (C2 L1, C3 L1, C4 L1, C5 L1)", () => {
    for (const end of [".fr-title", ".fr-watching > span", ".fr-sheet-title", ".fr-plans li > span",
      ".fr-fold > p", ".decide.switch-church", ".decide.switch-church .btn", ".fr-failure > p", ".fr-sheet > p", ".fr-sheet .fr-link",
      ".fr:not(.phone-start):not(.phone-connect) > .problem"]) {
      const hits = rulesFor(sel => sel.endsWith(end) && r_wraps(sel));
      expect(hits.length, end).toBeGreaterThan(0);
    }
    function r_wraps(sel: string) { return PR_C_RULES.some(r => r.selectors.includes(sel) && r.decls["overflow-wrap"] === "anywhere"); }
    expect(rulesFor(sel => sel.endsWith(".fr-plans li > span")).some(r => r.decls["min-width"] === "0")).toBe(true);
  });

  it("full-width setup fields never stretch a checkbox or radio", () => {
    const bare = allSelectors.filter(s => /\binput(?=\s|$)/u.test(s));
    expect(bare).toEqual([]);
    expect(allSelectors.some(s => s.includes('input:not([type="checkbox"]):not([type="radio"])'))).toBe(true);
  });
});

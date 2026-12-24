// Phone restyle, part A (issue 76; owner decisions 2026-12-09 Direction A and 2026-12-11 plan):
// shared pieces, Services, Visitor cards, Find and Ask on Pixel (Android) and iPhone.
// Tests stay on the phone user agents and check DOM structure, CSS cascade, accessibility, and plain-English wording.
import React from "react";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
import { fieldsSaying } from "./field-words.js";
import { nov22Capture, withFictionalBackgroundChecks } from "../../../core/src/fictional-sunday.js";
import { withFictionalOperationsOff } from "../../../core/src/fictional-operations.js";
import { wednesdayCapture, WEDNESDAY_PLAN, WEDNESDAY_ZONE } from "../../../core/test/fixtures/service-days/wednesday.js";
import { readLines } from "../../../core/src/card-fields.js";
import { CardReviewController } from "../../src/card-review/controller.js";
import type { AskTurn } from "../src/harness-bridge.js";
import type { Proposed } from "../src/planning-center-changes.js";

const ORG = "1001";
const YOUTH_PLAN = "94000001";
const EMPTY_YOUTH_PLAN = "94000002";
const CHAPEL_PLAN = "95000001";
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const native = vi.hoisted(() => ({
  status: null as Record<string, unknown> | null, keychain: null as Record<string, unknown> | null,
  recordings: [] as { organization: string; plan_id: string; completed_at: string; path_id: string }[], saved: new Map<string, unknown>(),
  phone: false,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    switch (command) {
      case "connection_status": return native.status;
      case "check_saved_connection": { native.status = native.keychain ? { ...native.keychain } : null; return native.status; }
      case "list_service_types": return { items: [{ id: "1500", name: "Weekend Service" }], more: false };
      case "list_upcoming_plans": return { items: [{ id: "92902197", title: null, series_title: null, dates: "November 22, 2026", sort_date: "2026-11-22T14:30:00Z" }], more: false };
      case "dev_defaults": return { clientId: "", organization: "", serviceTypeId: "", planId: "", autopilot: false };
      case "list_sunday_recordings": return native.recordings.filter(r => r.organization === args.organization);
      case "load_sunday_recording": { const c = native.saved.get(String(args.pathId)); if (!c) throw { recording: "not-found" }; return c; }
      case "check_sunday": {
        const plan = String(args.planId);
        if (plan === CHAPEL_PLAN) throw "unavailable";
        const base = plan === EMPTY_YOUTH_PLAN ? clearWednesdayCapture() : plan === YOUTH_PLAN ? { ...wednesdayCapture(), service_type_id: String(args.serviceTypeId) } : nov22Capture();
        return { ...withFictionalOperationsOff(base), plan_id: plan, completed_at: new Date().toISOString() };
      }
      case "background_info": return { fastSchedule: false, probe: false, tickMs: 30_000 };
      case "update_status": return native.phone ? { current: "0.17.2", automatic: false, lastCheckedMs: null, phase: "idle", available: null, problem: null, place: "not-an-app", autopilot: false, probe: false } : null;
      case "phone_on_screen": return true;
      case "notification_permission": return "unknown";
      case "responsibility_list": return [];
      case "model_status": return { configured: false, route: "none", label: "No AI model set up", setup: "no-route" };
      case "managed_offer": return { open: false, reason: "closed" };
      case "planning_center_app": return true;
      case "operations_reads": return false;
      case "voice_status_check": return { status: "ready" };
      case "prepare_card_reader": return "ready";
      case "changes_status": return new Promise(() => {});
      case "setup_check": throw "unavailable";
      case "autostart_get": if (native.phone) throw "unavailable"; return false;
      default: return new Promise(() => {});
    }
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/app", () => ({ onBackButtonPress: vi.fn(async () => ({ unregister: async () => {} })) }));

const dom = installFakeDom();
Object.assign(globalThis.document as object, { hasFocus: () => true, visibilityState: "visible" });
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 1;
  naturalHeight = 1;
  set src(_url: string) { queueMicrotask(() => this.onload?.()); }
  removeAttribute() {}
}
Object.assign(globalThis, { Image: FakeImage });
const kept = new Map<string, string>();
const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, String(v)); },
  removeItem: (k: string) => { kept.delete(k); }, clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
Object.assign(globalThis, { localStorage: storage });
Object.assign(globalThis.window as object, { localStorage: storage });

type El = { tagName?: string; textContent: string; childNodes: El[]; parentNode: El | null } & Record<string, unknown>;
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
    if (cur.tagName && pred(cur)) return true;
    for (let i = cur.childNodes.length - 1; i >= 0; i--) stack.push(cur.childNodes[i]!);
  }
  return false;
};
const page = () => dom.root as unknown as El;
const tick = () => new Promise(r => setTimeout(r, 0));
const attr = (n: El | undefined, a: string) => (n as unknown as { getAttribute?: (a: string) => string | null } | undefined)?.getAttribute?.(a) ?? null;
const classed = (n: El, c: string) => (attr(n, "class") ?? "").split(/\s+/u).includes(c);
const byClass = (c: string, under: El = page()) => all(under).filter(n => classed(n, c));
const isHidden = (n: El): boolean => {
  for (let at: El | null = n; at; at = at.parentNode) if (attr(at, "hidden") !== null) return true;
  return false;
};

// ---- CSS parser and cascade evaluator (shared by CSS contract tests and rendered DOM button checks) ----
interface CssRule { selector: string; body: string; media: string }
const stripCssComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//gu, "");
const findBalancedEnd = (s: string, openIdx: number, openCh = "{", closeCh = "}"): number => {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    if (s[i] === openCh) depth++;
    else if (s[i] === closeCh && --depth === 0) return i;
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
const parseCss = (text: string, media = ""): CssRule[] => {
  const clean = stripCssComments(text);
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
const pxVal = (raw: string | null) => {
  const m = raw?.match(/^(\d+(?:\.\d+)?)px$/u);
  return m ? Number(m[1]) : null;
};
type Spec = [number, number, number];
const maxSpec = (a: Spec, b: Spec): Spec => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) >= 0 ? a : b;
const addSpec = (a: Spec, b: Spec): Spec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cmpSpec = (a: Spec, b: Spec) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const specificity = (sel: string): Spec => {
  let out: Spec = [0, 0, 0];
  let i = 0;
  let stripped = "";
  while (i < sel.length) {
    if ((sel.startsWith(":not(", i) || sel.startsWith(":is(", i) || sel.startsWith(":has(", i) || sel.startsWith(":where(", i))) {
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
      if (args.some(a => matchesSelector(el, a))) return false;
      continue;
    }
    if (part.startsWith(":is(") || part.startsWith(":where(")) {
      const open = part.indexOf("(");
      const args = splitTopLevel(part.slice(open + 1, -1), ",");
      if (!args.some(a => matchesSelector(el, a))) return false;
      continue;
    }
    if (part.startsWith(":has(")) {
      const args = splitTopLevel(part.slice(5, -1), ",");
      const matched = args.some(raw => {
        const rel = raw.trim();
        if (rel.startsWith(">")) {
          const rest = rel.slice(1).trim();
          return el.childNodes.some(c => c.tagName && matchesSelector(c, rest) && hasAncestorMatch(c, rest, el));
        }
        return someDescendant(el, d => matchesSelector(d, rel) && hasAncestorMatch(d, rel, el));
      });
      if (!matched) return false;
      continue;
    }
    if ((el.tagName ?? "").toLowerCase() !== part.toLowerCase()) return false;
  }
  return true;
};
const hasAncestorMatch = (el: El, relSel: string, scopeRoot: El): boolean => {
  const toks = tokenizeSelector(relSel);
  if (toks.length <= 1) return true;
  const matchFrom = (node: El, idx: number, first: boolean): boolean => {
    const tok = toks[idx]!;
    if (!matchesCompound(node, tok, first ? {} : {})) return false;
    if (idx === 0) return true;
    const comb = toks[idx - 1]!;
    if (comb === ">") return Boolean(node.parentNode && node.parentNode !== scopeRoot && matchFrom(node.parentNode, idx - 2, false))
      || Boolean(idx - 2 === 0 && node.parentNode === scopeRoot && matchesCompound(scopeRoot, toks[0]!));
    if (comb === " ") {
      for (let at = node.parentNode; at; at = at.parentNode) {
        if (at === scopeRoot) break;
        if (matchFrom(at, idx - 2, false)) return true;
      }
      return false;
    }
    return false;
  };
  return matchFrom(el, toks.length - 1, true);
};
const matchesSelector = (el: El, sel: string, opts: MatchOpts = {}): boolean => {
  const toks = tokenizeSelector(sel);
  if (!toks.length) return false;
  const requiresPseudo = splitCompound(toks.at(-1)!).some(p => p.startsWith("::"));
  if (opts.pseudo && !requiresPseudo) return false;
  if (!opts.pseudo && requiresPseudo) return false;
  const matchAt = (node: El, idx: number, isSubject: boolean): boolean => {
    if (!node.tagName || !matchesCompound(node, toks[idx]!, isSubject ? opts : {})) return false;
    if (idx === 0) return true;
    const comb = toks[idx - 1]!;
    if (comb === ">") return Boolean(node.parentNode && matchAt(node.parentNode, idx - 2, false));
    if (comb === " ") {
      for (let at = node.parentNode; at; at = at.parentNode) if (matchAt(at, idx - 2, false)) return true;
      return false;
    }
    if (comb === "+") {
      const sibs = (node.parentNode?.childNodes ?? []).filter(c => Boolean(c.tagName));
      const pos = sibs.indexOf(node);
      return pos > 0 && matchAt(sibs[pos - 1]!, idx - 2, false);
    }
    return false;
  };
  return matchAt(el, toks.length - 1, true);
};
const TRACKED_PROPS = ["background", "color", "border", "border-color", "border-style", "opacity", "cursor", "animation", "transition", "display"] as const;
type TrackedProp = (typeof TRACKED_PROPS)[number];
const PARSED_RULES = (["../src/hearth.css", "../src/styles.css", "../src/phone-shell.css", "../src/phone-pages.css"] as const)
  .flatMap(f => parseCss(readFileSync(new URL(f, import.meta.url), "utf8")))
  .map((r, order) => {
    const toks = tokenizeSelector(r.selector);
    const decls: Partial<Record<TrackedProp, string>> = {};
    for (const p of TRACKED_PROPS) {
      const v = decl(r.body, p);
      if (v !== null) decls[p] = v;
    }
    return { ...r, order, toks, lastTok: toks.at(-1) ?? "", spec: specificity(r.selector), decls, hasDecls: Object.keys(decls).length > 0 };
  })
  .filter(r => r.toks.length > 0 && r.hasDecls);

const computedStyle = (el: El, { media = "", pseudo, hover = false }: { media?: string; pseudo?: string; hover?: boolean } = {}) => {
  const best = new Map<string, { spec: Spec; order: number; value: string }>();
  const setProp = (prop: string, spec: Spec, order: number, value: string) => {
    const prev = best.get(prop);
    if (!prev || cmpSpec(spec, prev.spec) >= 0) best.set(prop, { spec, order, value });
  };
  const normMedia = (m: string) => m.trim().replace(/^\((.*)\)$/u, "$1");
  for (const r of PARSED_RULES) {
    if (r.media && normMedia(r.media) !== "max-width: 760px" && normMedia(r.media) !== normMedia(media)) continue;
    const requiresPseudo = r.lastTok.includes("::");
    if (pseudo ? !requiresPseudo : requiresPseudo) continue;
    if (!matchesCompound(el, r.lastTok, { ...(pseudo ? { pseudo } : {}), hover })) continue;
    if (!matchesSelector(el, r.selector, { ...(pseudo ? { pseudo } : {}), hover })) continue;
    for (const [p, v] of Object.entries(r.decls)) {
      if (v === undefined) continue;
      setProp(p, r.spec, r.order, v);
      if (p === "border") {
        if (v === "0" || v === "none") { setProp("border-style", r.spec, r.order, "none"); setProp("border-color", r.spec, r.order, "transparent"); }
        else {
          if (/\b(?:solid|dashed|dotted|none)\b/u.test(v)) setProp("border-style", r.spec, r.order, v.match(/\b(?:solid|dashed|dotted|none)\b/u)![0]!);
          const colorMatch = v.match(/(?:var\([^)]+\)|transparent|currentColor)\s*$/u);
          if (colorMatch) setProp("border-color", r.spec, r.order, colorMatch[0]!.trim());
        }
      }
    }
  }
  return Object.fromEntries([...best.entries()].map(([k, v]) => [k, v.value])) as Partial<Record<TrackedProp, string>>;
};
const isVisiblyFilled = (btn: El): boolean => {
  if (isHidden(btn) || attr(btn, "disabled") !== null || attr(btn, "aria-disabled") === "true") return false;
  const st = computedStyle(btn);
  return st.background === "var(--accent)" && st.cursor !== "not-allowed";
};
const looksVisiblyDisabled = (btn: El): boolean => {
  const st = computedStyle(btn);
  return st.cursor === "not-allowed" && st.background !== "var(--accent)" && st.color !== "var(--ink)";
};
const looksConfirmationDisabled = (btn: El): boolean => {
  const st = computedStyle(btn);
  return st.cursor === "not-allowed" && st.background === "var(--sunken)" && st.color === "var(--ink-2)"
    && st.opacity === "1" && (st["border-style"] === "dashed" || (st.border ?? "").includes("dashed"));
};
/** Visible enabled filled (accent-background) buttons at top level of the page (excluding sheets/modals; .change-card is inline). */
const topLevelEnabledPrimaryButtons = (under: El = page()) => all(under).filter(n => {
  if (n.tagName !== "BUTTON" || !isVisiblyFilled(n)) return false;
  for (let at: El | null = n; at; at = at.parentNode) {
    if (classed(at, "phone-sheet-layer") || classed(at, "ask-panel") || classed(at, "find-dialog")) return false;
  }
  return true;
});

const CHECKED = { state: "connected", organization: ORG, checked_at_ms: Date.parse("2026-11-20T15:00:00Z"), source: "Planning Center /oauth/userinfo", problem: null,
  in_use: { organization: ORG, client_id: "", name: "Fictional Grace Church" }, organization_name: "Fictional Grace Church", scopes: "services", revision: 1 };
const PIXEL = { name: "Pixel (Android)", platformClass: "phone-android", nav: { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 } };
const IPHONE = { name: "iPhone", platformClass: "phone-ios", nav: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 } };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };
const NAMES = Object.values(nov22Capture().names);
const markHtmlPhone = async (nav: { userAgent: string; maxTouchPoints?: number }) => {
  const { markPhone } = await import("../src/phone.js");
  const htmlEl = dom.root.ownerDocument!.documentElement;
  htmlEl.removeAttribute("class");
  return markPhone({
    classList: {
      add: (c: string) => {
        const cur = new Set((htmlEl.getAttribute("class") ?? "").split(/\s+/u).filter(Boolean));
        cur.add(c);
        htmlEl.setAttribute("class", [...cur].join(" "));
      },
    },
  }, nav);
};

const shown = (n: El = page()): string => {
  const e = n as unknown as { nodeType: number; nodeValue: string | null; childNodes: El[] };
  if (e.nodeType === 3) return e.nodeValue ?? "";
  if (attr(n, "hidden") != null) return "";
  const block = e.nodeType === 1 && /^(P|LI|H\d|BUTTON|SUMMARY|DIV|SPAN|LABEL|A|OPTION|DT|DD)$/iu.test(String(n.tagName));
  return e.childNodes.map(shown).join("") + (block ? " " : "");
};
const FORBIDDEN = /\b(?:skills?|sessions?|agents?|logs?|connectors?|harness|Approve|Block|at risk|drifting|score[ds]?|rank(?:ed|ing)?)\b/u;
const forbidden = (text: string) => text.replace(/\bnot ranked\b/gu, "").match(FORBIDDEN)?.[0] ?? null;

let unmount: (() => Promise<void>) | null = null;
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-11-20T15:05:00Z"));
  kept.clear(); native.saved.clear(); native.status = null; native.keychain = null; native.recordings = [];
  dom.root.ownerDocument?.documentElement.removeAttribute("class");
});
afterEach(async () => {
  await unmount?.(); unmount = null; vi.useRealTimers();
  await markHtmlPhone(MAC);
});

function connected() {
  kept.set("ozzie.settings.v1", JSON.stringify({ clientId: "", organization: ORG, serviceTypeId: "1500", planId: "92902197" }));
  const path = `sunday-${ORG}-92902197-1763218810000.json`;
  native.recordings = [{ organization: ORG, plan_id: "92902197", completed_at: "2026-11-15T15:00:10Z", path_id: path }];
  native.saved.set(path, { ...withFictionalOperationsOff(nov22Capture()), kind: "recording" });
  native.keychain = { ...CHECKED };
}
function clearWednesdayCapture() {
  const base = wednesdayCapture();
  return {
    ...base,
    service_type_id: "2200",
    reads: base.reads.map(r => {
      if (r.collection === "needed_positions") return { ...r, body: { data: [], meta: { count: 0, total_count: 0 } } };
      if (r.collection === "team_members") {
        const body = r.body as { data?: { id: string }[] } | undefined;
        return { ...r, body: { data: (body?.data ?? []).filter(m => m.id === "402"), meta: { count: 1, total_count: 1 } } };
      }
      return r;
    }),
  };
}
function threeServices() {
  connected();
  kept.set("ozzie.also-watched.v1", JSON.stringify({ organization: ORG, services: [
    { serviceTypeId: "2200", planId: EMPTY_YOUTH_PLAN, name: "Youth Night", sort_date: WEDNESDAY_PLAN.sort_date, times: [...WEDNESDAY_PLAN.times], zone: WEDNESDAY_ZONE, past: [] },
    { serviceTypeId: "2300", planId: CHAPEL_PLAN, name: "Kids Chapel", sort_date: "2026-11-27T09:30:00Z", times: ["2026-11-27T14:30:00Z"], zone: WEDNESDAY_ZONE, past: [] },
  ] }));
  const path = `sunday-${ORG}-${EMPTY_YOUTH_PLAN}-1763218811000.json`;
  native.recordings.push({ organization: ORG, plan_id: EMPTY_YOUTH_PLAN, completed_at: "2026-11-15T15:00:11Z", path_id: path });
  native.saved.set(path, { ...withFictionalOperationsOff(clearWednesdayCapture()), plan_id: EMPTY_YOUTH_PLAN, kind: "recording" });
}

const props = (n: unknown) => (n as Record<string, Record<string, (e: unknown) => void>>)[Object.keys(n as object).find(k => k.startsWith("__reactProps$"))!]!;
/** A tap on a box: the fake document moves the focus without its focus event, so React's own handler is called too. */
const tapBox = (n: unknown) => { (n as { focus(): void }).focus(); props(n).onFocus!({}); };

async function start(nav: { userAgent: string; maxTouchPoints: number }) {
  native.phone = await markHtmlPhone(nav);
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { App } = await import("../src/App.js");
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(React.createElement(App)); });
  unmount = async () => { await act(async () => { root.unmount(); }); };
  const settle = async (rounds = 6) => {
    for (let i = 0; i < rounds; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      for (let j = 0; j < 5; j++) await act(async () => { await tick(); });
    }
  };
  await settle(20);
  const click = async (n: El) => { await act(async () => { props(n).onClick!({ preventDefault() {}, stopPropagation() {}, currentTarget: n, target: n }); await tick(); }); await settle(); };
  const type = async (n: El, value: string) => { await act(async () => { props(n).onChange!({ target: { value } }); await tick(); }); await settle(2); };
  const toggleCheck = async (n: El, checked: boolean) => { await act(async () => { props(n).onChange!({ target: { checked } }); await tick(); }); await settle(2); };
  const button = (label: string, under: El = page()) => all(under).find(n => n.tagName === "BUTTON" && !isHidden(n) && (n.textContent.trim().startsWith(label) || (attr(n, "aria-label") ?? "").startsWith(label)));
  const press = async (label: string, under: El = page()) => { const b = button(label, under); expect(b, `a button "${label}"`).toBeDefined(); await click(b!); };
  const go = async (label: string) => {
    const tab = byClass("phone-tab").find(t => byClass("phone-tab-label", t)[0]?.textContent === label);
    if (tab) { await click(tab); return; }
    await click(byClass("phone-tab").find(t => byClass("phone-tab-label", t)[0]?.textContent === "More")!);
    await click(byClass("phone-list-row").find(r => byClass("phone-list-label", r)[0]?.textContent === label)!);
  };
  return { act, settle, props, click, type, toggleCheck, button, press, go };
}

type FakeDoc = NonNullable<typeof dom.root.ownerDocument>;
type FakeEl = ReturnType<FakeDoc["createElement"]>;
/** Runs `fn` with a synthetic shell mounted inside `html.on-phone .oz.phone-shell.<platformClass>` so cascade ancestors resolve. */
function withShell<T>(platformClass: "phone-ios" | "phone-android", fn: (doc: FakeDoc, shell: FakeEl) => T): T {
  const doc = dom.root.ownerDocument!;
  doc.documentElement.setAttribute("class", "on-phone");
  const shell = doc.createElement("div");
  shell.setAttribute("class", `oz app phone-shell ${platformClass}`);
  doc.body.appendChild(shell);
  try {
    return fn(doc, shell);
  } finally {
    doc.body.removeChild(shell);
  }
}

describe("PR A CSS contracts in phone-pages.css", () => {
  const pagesUrl = new URL("../src/phone-pages.css", import.meta.url);

  it("exists, is imported after phone-shell.css in App.tsx, and scopes every selector under html.on-phone", () => {
    expect(existsSync(pagesUrl)).toBe(true);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const shellAt = app.indexOf('import "./phone-shell.css";');
    const pagesAt = app.indexOf('import "./phone-pages.css";');
    expect(pagesAt).toBeGreaterThan(shellAt);

    for (const r of parseCss(readFileSync(pagesUrl, "utf8"))) {
      expect(r.selector.startsWith("html.on-phone "), r.selector).toBe(true);
    }
  });

  it("sets >= 48px touch targets per control selector, >= 16px input font per selector, safe areas, .cards-line layout, inline .change-card, and token-only colours", () => {
    const css = stripCssComments(readFileSync(pagesUrl, "utf8"));
    const allRules = parseCss(css);
    for (const marker of [".example-band", ".phone-service-pills", ".phone-service-pill", ".confirmation", ".phone-ios", ".phone-android", ".find-dialog", ".ask-panel", ".cards-item", ".change-card"]) {
      expect(css, marker).toContain(marker);
    }

    // L1 touch targets: every control selector explicitly enforces >= 48px height / min-height (and >= 48px width for icon buttons).
    const controlSelectors = [
      ".example-band .btn",
      ".listen-more > summary",
      ".phone-list-row",
      ".btn",
      ".btn-sm",
      ".ibtn",
      ".find-head .ibtn",
      ".ask-panel .convo-head .ibtn",
      ".confirmation",
      ".find-field",
      ".find-field input.find-input",
      ".find-opt",
      ".chip",
      ".ask-panel .ask-quick .chip",
      ".ask-panel .ask-links .src",
      ".ask-panel .composer textarea.ask-input",
      ".ask-panel .composer-row .btn",
      ".phone-service-pill",
      ".cards-photo .btn",
      ".cards-first a",
      ".cards-line select.input",
      'input[type="text"]',
      'input[type="number"]',
      'input[type="search"]',
      'input[type="email"]',
      'input[type="tel"]',
      'input[type="url"]',
      'input[type="password"]',
      'input:not([type="checkbox"]):not([type="radio"])',
      "select",
      "textarea",
      ".input",
    ];
    for (const suffix of controlSelectors) {
      const matching = allRules.filter(r => r.selector === `html.on-phone .oz.phone-shell ${suffix}` || r.selector.endsWith(` ${suffix}`));
      expect(matching.length, `rule for ${suffix}`).toBeGreaterThan(0);
      const heights = matching.flatMap(r => [pxVal(decl(r.body, "min-height")), pxVal(decl(r.body, "height"))]).filter((v): v is number => v !== null);
      expect(heights.some(h => h >= 48), `${suffix} min-height/height >= 48px (got ${JSON.stringify(heights)})`).toBe(true);
    }
    for (const iconBtn of [".ibtn", ".find-head .ibtn", ".ask-panel .convo-head .ibtn"]) {
      const matching = allRules.filter(r => r.selector.endsWith(` ${iconBtn}`));
      const widths = matching.flatMap(r => [pxVal(decl(r.body, "width")), pxVal(decl(r.body, "min-width"))]).filter((v): v is number => v !== null);
      expect(widths.some(w => w >= 48), `${iconBtn} width >= 48px`).toBe(true);
    }

    // Input font size >= 16px per selector (no iOS zoom).
    const inputSelectors = [
      'input[type="text"]',
      'input[type="number"]',
      'input[type="search"]',
      'input[type="email"]',
      'input[type="tel"]',
      'input[type="url"]',
      'input[type="password"]',
      'input:not([type="checkbox"]):not([type="radio"])',
      "select",
      "textarea",
      ".input",
      ".find-field input.find-input",
      ".ask-panel .composer textarea.ask-input",
    ];
    for (const suffix of inputSelectors) {
      const matching = allRules.filter(r => r.selector.endsWith(` ${suffix}`));
      const sizes = matching.flatMap(r => {
        const fs = pxVal(decl(r.body, "font-size"));
        const f = decl(r.body, "font")?.match(/(\d+(?:\.\d+)?)px/u);
        return [fs, f ? Number(f[1]) : null];
      }).filter((v): v is number => v !== null);
      expect(sizes.some(s => s >= 16), `${suffix} font-size >= 16px (got ${JSON.stringify(sizes)})`).toBe(true);
    }

    // Inline .change-card: no phone rule gives .change-card fixed or absolute positioning.
    for (const file of ["../src/phone-pages.css", "../src/phone-shell.css", "../src/styles.css"] as const) {
      const sheet = parseCss(readFileSync(new URL(file, import.meta.url), "utf8"));
      for (const r of sheet) {
        if (!r.selector.includes("html.on-phone") || !r.selector.includes(".change-card")) continue;
        const pos = decl(r.body, "position");
        expect(["fixed", "absolute"].includes(pos ?? ""), `${file}: ${r.selector} must not be fixed/absolute`).toBe(false);
        expect(decl(r.body, "inset"), `${file}: ${r.selector} inset`).toBeNull();
        expect(decl(r.body, "z-index"), `${file}: ${r.selector} z-index`).toBeNull();
      }
    }

    // M4: .cards-line column stretches children, resets text flex-basis to auto, sizes select wrapper and select.
    const lineRule = allRules.find(r => r.selector === "html.on-phone .oz.phone-shell .cards-line");
    expect(lineRule, ".cards-line rule").toBeDefined();
    expect(decl(lineRule!.body, "flex-direction")).toBe("column");
    expect(decl(lineRule!.body, "align-items")).toBe("stretch");
    const lineTextRule = allRules.find(r => r.selector === "html.on-phone .oz.phone-shell .cards-line-t");
    expect(lineTextRule, ".cards-line-t rule").toBeDefined();
    expect(decl(lineTextRule!.body, "flex") === "0 0 auto" || decl(lineTextRule!.body, "flex") === "0 1 auto" || decl(lineTextRule!.body, "flex-basis") === "auto").toBe(true);
    const lineUseRule = allRules.find(r => r.selector === "html.on-phone .oz.phone-shell .cards-line-use");
    expect(lineUseRule, ".cards-line-use rule").toBeDefined();
    expect(decl(lineUseRule!.body, "width")).toBe("100%");
    const lineSelectRules = allRules.filter(r => r.selector === "html.on-phone .oz.phone-shell .cards-line select" || r.selector === "html.on-phone .oz.phone-shell .cards-line select.input");
    expect(lineSelectRules.length).toBeGreaterThan(0);
    expect(lineSelectRules.some(r => decl(r.body, "width") === "100%")).toBe(true);
    expect(lineSelectRules.some(r => (pxVal(decl(r.body, "min-height")) ?? 0) >= 48)).toBe(true);
    const cardActionsRule = allRules.find(r => r.selector === "html.on-phone .oz.phone-shell .find-next.card-actions");
    expect(cardActionsRule, ".find-next.card-actions rule").toBeDefined();
    expect(decl(cardActionsRule!.body, "flex-direction")).toBe("column");
    expect(decl(cardActionsRule!.body, "flex-wrap")).toBe("nowrap");
    const moreBodyRule = allRules.find(r => r.selector === "html.on-phone .oz.phone-shell .more-body");
    expect(moreBodyRule, ".more-body rule").toBeDefined();
    expect(decl(moreBodyRule!.body, "flex")).toBe("0 0 auto");
    expect(decl(moreBodyRule!.body, "width")).toBe("100%");

    const typing = allRules.filter(r => r.body.includes("--typing-room"));
    expect(typing.map(r => r.selector)).toEqual(["html.on-phone .oz.phone-shell textarea:read-write:focus"]);
    expect(decl(typing[0]!.body, "min-height")).toBe("min(88px, var(--typing-room, 88px))");
    expect(decl(typing[0]!.body, "max-height")).toBe("var(--typing-room, none)");

    // Safe areas: Find and Ask full-screen surfaces pad left/right with max(16px, env(safe-area-inset-left/right)) and keep top/bottom insets.
    const findDialog = allRules.find(r => r.selector === "html.on-phone .oz.phone-shell .find-dialog");
    expect(findDialog, ".find-dialog rule").toBeDefined();
    expect(findDialog!.body).toContain("max(16px, env(safe-area-inset-left))");
    expect(findDialog!.body).toContain("max(16px, env(safe-area-inset-right))");
    expect(findDialog!.body).toContain("safe-area-inset-top");
    expect(findDialog!.body).toContain("safe-area-inset-bottom");
    const askRules = allRules.filter(r => /^html\.on-phone \.oz\.phone-shell \.ask-panel(?::not\(\[hidden\]\))?$/u.test(r.selector));
    expect(askRules.length, ".ask-panel rule").toBeGreaterThan(0);
    const askJoined = askRules.map(r => r.body).join(";");
    expect(askJoined).toContain("max(16px, env(safe-area-inset-left))");
    expect(askJoined).toContain("max(16px, env(safe-area-inset-right))");
    expect(askJoined).toContain("top: max(calc(env(safe-area-inset-top) + 12px), var(--viewport-top, 0px))");
    expect(askJoined).toContain("overflow-y: auto");
    expect(askJoined).toContain("safe-area-inset-bottom");
    // Its composer keeps 16 points clear of the gesture bar even where a web view reports no bottom inset (review round 3,
    // M1; seen on the Android emulator: the focused composer's border under the gesture bar).
    expect(decl(askRules.find(r => r.selector.endsWith(":not([hidden])"))!.body, "padding"))
      .toBe("0 max(16px, env(safe-area-inset-right)) calc(16px + env(safe-area-inset-bottom) + var(--keyboard, 0px)) max(16px, env(safe-area-inset-left))");

    // A draft's head fits a 360-point phone (review round 3, M2): no spacer, the badge wraps and shrinks, the 48-point
    // close button keeps its place at the end. And an inline draft is a flat card, without the Mac's shadow (L1).
    const rule = (selector: string) => allRules.find(r => r.selector === `html.on-phone .oz.phone-shell ${selector}`)?.body ?? "";
    expect(decl(rule(".draft-head > .spacer"), "display")).toBe("none");
    expect(decl(rule(".draft-head > .b-draft"), "white-space")).toBe("normal");
    expect(decl(rule(".draft-head > .b-draft"), "min-width")).toBe("0");
    expect(decl(rule(".draft-head > .b-draft"), "flex")).toBe("0 1 auto");
    expect(decl(rule(".draft-head > .ibtn"), "flex")).toBe("none");
    expect(decl(rule(".draft-head > .ibtn"), "margin-left")).toBe("auto");
    expect(decl(rule(".find .draft"), "box-shadow")).toBe("none");

    // A drop-down menu keeps the arrow styles.css draws for it as background images (review round 4, M1): no phone rule
    // that reaches a select uses the background shorthand, which resets them, or turns the arrow images off.
    const reachesSelect = allRules.filter(r => r.selector.split(",").some(s => /(?:^|[\s>])select(?:\.[\w-]+)?(?::[\w-]+(?:\([^)]*\))?)*$/u.test(s.trim())));
    expect(reachesSelect.length, "phone rules for select").toBeGreaterThan(0);
    for (const r of reachesSelect) {
      expect(decl(r.body, "background"), r.selector).toBeNull();
      expect(decl(r.body, "background-image") ?? "", r.selector).not.toBe("none");
    }

    // Token-only colours: no raw hex or colour functions in phone-pages.css.
    expect(css).toMatch(/border-radius:\s*16px/u);
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/u);
    expect(css).not.toMatch(/Newsreader|--f-answer/u);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(css).not.toMatch(/\b(?:rgba?|hsla?|hwb|oklab|oklch|lab|lch|color)\s*\(/iu);
  });

  it("M1 cascade: never applies display to [hidden] elements (.people, .ask-panel, or any hidden-toggled class in src/)", () => {
    const srcDir = new URL("../src/", import.meta.url);
    const hiddenClasses = new Set<string>();
    for (const file of readdirSync(srcDir).filter(f => f.endsWith(".tsx"))) {
      const src = readFileSync(new URL(file, srcDir), "utf8");
      for (const m of src.matchAll(/<[^>]*\bhidden=\{[^}]+\}[^>]*>/gu)) {
        const cls = m[0].match(/className="([^"]+)"/u)?.[1];
        if (cls) for (const c of cls.split(/\s+/u)) hiddenClasses.add(c);
      }
    }
    expect(hiddenClasses.has("people")).toBe(true);
    expect(hiddenClasses.has("ask-panel")).toBe(true);

    const pageRules = parseCss(readFileSync(pagesUrl, "utf8"));
    for (const cls of hiddenClasses) {
      for (const r of pageRules) {
        const d = decl(r.body, "display");
        if (!d || d === "none") continue;
        const last = r.selector.split(/\s+/u).at(-1) ?? "";
        if (new RegExp(`\\.${cls}(?![\\w-])`, "u").test(last)) {
          expect(last.includes(":not([hidden])"), `${r.selector} sets display:${d} without :not([hidden])`).toBe(true);
        }
      }
    }

    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, (doc, shell) => {
        const d = doc.createElement("div"); d.setAttribute("class", "stack people"); d.setAttribute("hidden", ""); shell.appendChild(d);
        const a = doc.createElement("aside"); a.setAttribute("id", "ask-panel"); a.setAttribute("class", "convo ask-panel"); a.setAttribute("hidden", ""); shell.appendChild(a);
        expect(computedStyle(d as unknown as El).display, platform).toBe("none");
        expect(computedStyle(a as unknown as El).display, platform).toBe("none");
      });
    }
  });

  it("L1 cascade: reduced motion stops Ask panel animation (matching .ask-panel:not([hidden])), shade animation, and switch transitions", () => {
    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, (doc, shell) => {
        const shade = doc.createElement("div"); shade.setAttribute("class", "ask-shade"); shell.appendChild(shade);
        const ask = doc.createElement("aside"); ask.setAttribute("id", "ask-panel"); ask.setAttribute("class", "convo ask-panel"); shell.appendChild(ask);
        const label = doc.createElement("label"); label.setAttribute("class", "confirmation");
        const cb = doc.createElement("input"); cb.setAttribute("type", "checkbox"); label.appendChild(cb); shell.appendChild(label);
        expect(computedStyle(ask as unknown as El).animation, `${platform} normal motion`).toContain("phone-rise");
        expect(computedStyle(ask as unknown as El, { media: "prefers-reduced-motion: reduce" }).animation, `${platform} reduced motion ask-panel`).toBe("none");
        expect(computedStyle(shade as unknown as El, { media: "prefers-reduced-motion: reduce" }).animation, `${platform} reduced motion ask-shade`).toBe("none");
        expect(computedStyle(cb as unknown as El, { media: "prefers-reduced-motion: reduce" }).transition, `${platform} reduced motion switch`).toBe("none");
        expect(computedStyle(cb as unknown as El, { media: "prefers-reduced-motion: reduce", pseudo: "::after" }).transition, `${platform} reduced motion switch thumb`).toBe("none");
      });
    }
  });

  it("M5 cascade + static phone button rules: disabled and aria-disabled look disabled under every phone button skin, confirmation disabled stays dashed/readable, and Check now is secondary", () => {
    for (const platform of ["phone-ios", "phone-android"] as const) {
      withShell(platform, (doc, shell) => {
        const main = doc.createElement("main"); main.setAttribute("class", "main"); shell.appendChild(main);
        const mkBtn = (parent: FakeEl, cls: string, extra: Record<string, string> = {}) => {
          const b = doc.createElement("button");
          b.setAttribute("type", "button");
          b.setAttribute("class", cls);
          for (const [k, v] of Object.entries(extra)) b.setAttribute(k, v);
          parent.appendChild(b);
          return b as unknown as El;
        };
        const enabledSec = mkBtn(main, "btn btn-secondary");
        const disabledSec = mkBtn(main, "btn btn-secondary", { disabled: "" });
        const ariaDisabledSec = mkBtn(main, "btn btn-secondary", { "aria-disabled": "true" });
        const disabledQuiet = mkBtn(main, "btn btn-quiet", { disabled: "" });
        const ariaDisabledQuiet = mkBtn(main, "btn btn-quiet", { "aria-disabled": "true" });

        const col = doc.createElement("div"); col.setAttribute("class", "col"); main.appendChild(col);
        const rowGroup = doc.createElement("div"); rowGroup.setAttribute("class", "row"); rowGroup.setAttribute("role", "group"); col.appendChild(rowGroup);
        const enabledCheckNow = mkBtn(rowGroup, "btn btn-primary");
        const disabledCheckNow = mkBtn(rowGroup, "btn btn-primary", { disabled: "" });
        const ariaDisabledCheckNow = mkBtn(rowGroup, "btn btn-primary", { "aria-disabled": "true" });

        const ex = doc.createElement("div"); ex.setAttribute("class", "example-band"); main.appendChild(ex);
        const disabledExampleSetup = mkBtn(ex, "btn btn-primary btn-sm", { disabled: "" });
        const disabledExampleLeave = mkBtn(ex, "btn btn-secondary btn-sm", { disabled: "" });

        const sheet = doc.createElement("div"); sheet.setAttribute("class", "phone-sheet"); shell.appendChild(sheet);
        const disabledSheetSec = mkBtn(sheet, "btn btn-secondary", { disabled: "" });

        const card = doc.createElement("section"); card.setAttribute("class", "change-card"); main.appendChild(card);
        const confirmDisabled = mkBtn(card, "btn btn-secondary", { disabled: "" });

        // Enabled secondary matches platform look; enabled Check now uses secondary skin on both resting and hover.
        const secStyle = computedStyle(enabledSec);
        expect(secStyle.color, `${platform} enabled secondary`).toBe("var(--ink)");
        expect(secStyle.cursor).not.toBe("not-allowed");
        expect(isVisiblyFilled(enabledCheckNow), `${platform} Check now not filled`).toBe(false);
        expect(computedStyle(enabledCheckNow).color, `${platform} Check now ink`).toBe("var(--ink)");
        expect(computedStyle(enabledCheckNow, { hover: true }).background, `${platform} Check now hover`).not.toBe("var(--accent-hover)");

        // Every disabled / aria-disabled control under phone skins looks disabled.
        for (const [label, el] of [
          ["disabled .btn-secondary", disabledSec],
          ["aria-disabled .btn-secondary", ariaDisabledSec],
          ["disabled .btn-quiet", disabledQuiet],
          ["aria-disabled .btn-quiet", ariaDisabledQuiet],
          ["disabled Check now", disabledCheckNow],
          ["aria-disabled Check now", ariaDisabledCheckNow],
          ["disabled example setup", disabledExampleSetup],
          ["disabled example leave", disabledExampleLeave],
          ["disabled sheet secondary", disabledSheetSec],
        ] as const) {
          expect(looksVisiblyDisabled(el), `${platform} ${label}: ${JSON.stringify(computedStyle(el))}`).toBe(true);
        }

        // Confirmation's own disabled look stays readable with sunken fill + dashed border + opacity: 1.
        expect(looksConfirmationDisabled(confirmDisabled), `${platform} confirmation disabled: ${JSON.stringify(computedStyle(confirmDisabled))}`).toBe(true);
      });
    }
  });

  it("CSS :has() steps ExampleBand Set up my church down only when another visible enabled filled button is in .main", () => {
    for (const platform of ["phone-ios", "phone-android"] as const) {
      const checkBand = (buildBody: (doc: FakeDoc, main: FakeEl) => void) => withShell(platform, (doc, shell) => {
        const main = doc.createElement("main"); main.setAttribute("class", "main"); shell.appendChild(main);
        const band = doc.createElement("div"); band.setAttribute("class", "example-band"); main.appendChild(band);
        const b = doc.createElement("button"); b.setAttribute("type", "button"); b.setAttribute("class", "btn btn-primary btn-sm"); band.appendChild(b);
        buildBody(doc, main);
        const setupBtn = b as unknown as El;
        return { filled: isVisiblyFilled(setupBtn), style: computedStyle(setupBtn) };
      });

      // Alone, or beside disabled / Check now / hidden buttons -> Set up my church stays filled.
      expect(checkBand(() => {}).filled, `${platform} alone`).toBe(true);
      expect(checkBand((doc, main) => {
        const col = doc.createElement("div"); col.setAttribute("class", "col"); main.appendChild(col);
        const grp = doc.createElement("div"); grp.setAttribute("class", "row"); grp.setAttribute("role", "group"); col.appendChild(grp);
        const checkNow = doc.createElement("button"); checkNow.setAttribute("class", "btn btn-primary"); grp.appendChild(checkNow);
        const dis = doc.createElement("button"); dis.setAttribute("class", "btn btn-primary"); dis.setAttribute("disabled", ""); col.appendChild(dis);
        const hidWrap = doc.createElement("div"); hidWrap.setAttribute("class", "cards-kept"); hidWrap.setAttribute("hidden", ""); main.appendChild(hidWrap);
        const hidBtn = doc.createElement("button"); hidBtn.setAttribute("class", "btn btn-primary"); hidWrap.appendChild(hidBtn);
      }).filled, `${platform} beside Check now / disabled / hidden`).toBe(true);

      // Beside an enabled visible .btn-primary outside .example-band -> steps down to secondary skin.
      const yielded = checkBand((doc, main) => {
        const col = doc.createElement("div"); col.setAttribute("class", "col"); main.appendChild(col);
        const actBtn = doc.createElement("button"); actBtn.setAttribute("class", "btn btn-primary"); col.appendChild(actBtn);
      });
      expect(yielded.filled, `${platform} yields to visible enabled primary`).toBe(false);
      expect(yielded.style.color).toBe("var(--ink)");
      expect(yielded.style.background).toBe("var(--surface)");
    }
  });
});

describe.each([PIXEL, IPHONE])("PR A pages on $name", ({ nav, platformClass }) => {
  it("renders the example strip cleanly with its two buttons on Today, Services, and Visitor cards (with/without another primary)", async () => {
    const app = await start(nav);
    await app.press("Look around an example church");
    const { EXAMPLE_BAND } = await import("../src/App.js");

    const band = byClass("example-band")[0];
    expect(band).toBeDefined();
    expect(band!.textContent).toContain(EXAMPLE_BAND.title);
    expect(band!.textContent).toContain(EXAMPLE_BAND.body);
    expect(app.button(EXAMPLE_BAND.setUp, band)).toBeDefined();
    expect(app.button(EXAMPLE_BAND.leave, band)).toBeDefined();
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([EXAMPLE_BAND.setUp]);
    expect(forbidden(shown())).toBeNull();

    // Example Services default: Set up my church is filled; Check now is disabled & secondary-skinned.
    await app.go("Services");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([EXAMPLE_BAND.setUp]);

    // Example Services with note open: "Looks good — I'll send it" is filled, Set up my church steps down via :has().
    await app.press("Prepare a note");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual(["Looks good — I'll send it"]);
    expect(isVisiblyFilled(app.button(EXAMPLE_BAND.setUp, byClass("example-band")[0])!)).toBe(false);
    // Hiding the people list hides the note inside .people[hidden], restoring Set up my church to filled.
    await app.press("Hide people");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([EXAMPLE_BAND.setUp]);
    await app.press("See who could help");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual(["Looks good — I'll send it"]);
    await app.press("Close the draft");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([EXAMPLE_BAND.setUp]);

    // Example Services with decision form open + reason typed: Save is filled, Set up my church steps down; collapsing More choices restores it.
    await app.press("More choices");
    await app.press("Not needed this Sunday");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([EXAMPLE_BAND.setUp]);
    const reasonInput = all(page()).find(n => n.tagName === "INPUT" && classed(n, "input"))!;
    await app.type(reasonInput, "One service this week");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual(["Mark it not needed this Sunday"]);
    await app.press("More choices");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([EXAMPLE_BAND.setUp]);
    await app.press("More choices");
    await app.press("Never mind");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([EXAMPLE_BAND.setUp]);
    expect(forbidden(shown())).toBeNull();

    // Example Visitor cards: camera button is filled and Set up my church steps down via :has().
    await app.go("Visitor cards");
    const { CHOOSE_PHOTOS_PHONE } = await import("../src/cards-page.js");
    const cam = app.button(CHOOSE_PHOTOS_PHONE);
    expect(cam).toBeDefined();
    expect(isVisiblyFilled(cam!)).toBe(true);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([CHOOSE_PHOTOS_PHONE]);
    expect(isVisiblyFilled(app.button(EXAMPLE_BAND.setUp, byClass("example-band")[0])!)).toBe(false);

    // Leaving Visitor cards leaves .cards-kept mounted with [hidden]; Today and Services must still keep Set up my church filled.
    await app.go("Services");
    expect(byClass("cards-kept")[0] && attr(byClass("cards-kept")[0], "hidden")).not.toBeNull();
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([EXAMPLE_BAND.setUp]);
    await app.go("Today");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([EXAMPLE_BAND.setUp]);
    expect(forbidden(shown())).toBeNull();
  }, 120_000);

  it("renders Today and Services (1 service) with static one-filled-button rules, .phone-facts, .phone-chip findings, and compact people", async () => {
    connected();
    const app = await start(nav);
    expect(topLevelEnabledPrimaryButtons().length).toBeLessThanOrEqual(1);

    await app.go("Services");
    expect(byClass("phone-service-pills")).toHaveLength(0);
    const facts = byClass("phone-facts");
    expect(facts.length).toBeGreaterThanOrEqual(1);
    expect(facts[0]!.textContent).toContain("Live read from Planning Center Services");

    const chips = byClass("phone-chip");
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.some(c => classed(c, "is-attn") || classed(c, "is-look"))).toBe(true);

    // Default connected Services: Check Planning Center now has secondary skin, so 0 enabled filled buttons.
    const checkNow = app.button("Check Planning Center now")!;
    expect(checkNow).toBeDefined();
    expect(isVisiblyFilled(checkNow)).toBe(false);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([]);

    // Lead-missing "Yes, that's expected" stays secondary on phones.
    const leadExpected = app.button("Yes, that's expected");
    if (leadExpected) expect(isVisiblyFilled(leadExpected)).toBe(false);

    // Open Greeter role starts expanded: preserves PEOPLE_ORDER ("not ranked") and keeps fields free of people's names.
    const { PEOPLE_ORDER } = await import("../src/sunday-page.js");
    expect(shown()).toContain(PEOPLE_ORDER);
    expect(byClass("person").length).toBeGreaterThan(0);
    await app.press("Hide people");
    expect(app.button("See who could help")).toBeDefined();
    expect(byClass("people")[0] && attr(byClass("people")[0], "hidden")).not.toBeNull();
    await app.press("See who could help");
    expect(fieldsSaying(dom.root, NAMES)).toEqual([]);
    expect(forbidden(shown())).toBeNull();

    // Note open on Services: exactly its "Looks good — I'll send it" is filled and Check now is not filled.
    await app.press("Prepare a note");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual(["Looks good — I'll send it"]);
    expect(isVisiblyFilled(app.button("Check Planning Center now")!)).toBe(false);
    await app.press("Close the draft");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([]);

    // Decision form open: disabled Save looks disabled until reason is typed, then Save is the one filled button.
    await app.press("More choices");
    await app.press("Not needed this Sunday");
    const saveDecision = app.button("Mark it not needed this Sunday")!;
    expect(attr(saveDecision, "disabled")).not.toBeNull();
    expect(looksVisiblyDisabled(saveDecision)).toBe(true);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([]);
    const reasonInput = all(page()).find(n => n.tagName === "INPUT" && classed(n, "input"))!;
    await app.type(reasonInput, "One service this week");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual(["Mark it not needed this Sunday"]);
    await app.press("Never mind");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([]);

    // "This isn't right" and "Stop flagging this" feedback forms keep their primary submit buttons (disabled until chosen on "This isn't right").
    const stopCard = byClass("find").find(f => all(f).some(b => b.tagName === "BUTTON" && b.textContent.trim().startsWith("Stop flagging this")))!;
    expect(stopCard, "card with Stop flagging this").toBeDefined();
    if (!app.button("This isn't right", stopCard)) await app.press("More choices", stopCard);
    await app.press("This isn't right", stopCard);
    const decideForm = () => byClass("decide", stopCard)[0]!;
    const wrongSubmit = () => all(decideForm()).find(b => b.tagName === "BUTTON" && classed(b, "btn-primary") && !isHidden(b))!;
    expect(attr(wrongSubmit(), "disabled")).not.toBeNull();
    expect(looksVisiblyDisabled(wrongSubmit())).toBe(true);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([]);
    const radio = all(stopCard).find(x => x.tagName === "INPUT" && (attr(x, "type") ?? x["type"]) === "radio" && !isHidden(x))!;
    await app.toggleCheck(radio, true);
    expect(isVisiblyFilled(wrongSubmit())).toBe(true);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([wrongSubmit().textContent.trim()]);
    await app.press("Never mind", stopCard);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([]);
    await app.press("Stop flagging this", stopCard);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual(["Stop flagging it"]);
    await app.press("Never mind", stopCard);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([]);
  }, 120_000);

  it("renders Services (2+ services, including empty and unchecked) with distinct 1-to-1 pills matching section headings", async () => {
    threeServices();
    const app = await start(nav);
    await app.go("Services");

    const navEl = byClass("phone-service-pills")[0];
    expect(navEl).toBeDefined();
    const pills = byClass("phone-service-pill", navEl);
    expect(pills).toHaveLength(3);
    expect(pills.map(p => p.textContent.trim())).toEqual(["Your service", "Youth Night", "Kids Chapel"]);

    const ids = pills.map(p => attr(p, "href") ?? "").map(h => {
      expect(h.startsWith("#")).toBe(true);
      return h.slice(1);
    });
    expect(new Set(ids).size).toBe(3);
    for (let i = 0; i < pills.length; i++) {
      const target = all(page()).find(n => attr(n, "id") === ids[i]);
      expect(target, `section for pill ${i}`).toBeDefined();
      const heading = all(target!).find(n => n.tagName === "H2" && classed(n, "h2"));
      expect(heading?.textContent.trim()).toBe(pills[i]!.textContent.trim());
    }
    const youthSection = all(page()).find(n => attr(n, "id") === ids[1])!;
    expect(shown(youthSection)).toContain("No open needs, pending requests or Church-rule check-ins in what was read.");
    const chapelSection = all(page()).find(n => attr(n, "id") === ids[2])!;
    expect(shown(chapelSection)).toContain("Kids Chapel hasn't been checked yet.");
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([]);
    expect(forbidden(shown())).toBeNull();
  }, 120_000);

  it("renders Visitor cards camera-first, handles checking/checked/discard states (and ExampleBand alongside checking), and leaks no seeded names", async () => {
    connected();
    const app = await start(nav);
    await app.go("Visitor cards");
    const { CHOOSE_PHOTOS_PHONE, CardsReview, emptyUi, NO_LOOKUP_VIEW } = await import("../src/cards-page.js");

    const cam = app.button(CHOOSE_PHOTOS_PHONE);
    expect(cam).toBeDefined();
    expect(isVisiblyFilled(cam!)).toBe(true);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([CHOOSE_PHOTOS_PHONE]);
    const nodes = all(page());
    const limits = nodes.find(n => attr(n, "id") === "cards-limits")!;
    expect(limits).toBeDefined();
    expect(nodes.indexOf(cam!)).toBeLessThan(nodes.indexOf(limits));

    // Review state via CardsReview inside phone shell + ExampleBand to cover checking with and without another primary.
    await unmount?.(); unmount = null;
    await markHtmlPhone(nav);
    let n = 0;
    const controller = new CardReviewController("fictional-test", { foreground: () => true, createURL: () => `blob:fictional-${++n}`, revokeURL() {}, decode: async () => true });
    const ticket = controller.choose(() => {})!;
    await controller.select(ticket, [new File([PNG], "card-1.png", { type: "image/png" }), new File([PNG], "card-2.png", { type: "image/png" })]);
    const card1Text = "Name: Riley Thornbury\nPhone: (555) 014-2290\nEmail: riley.t@example.com\nPrayer request: Pray for new job";
    const card2Text = "Name: Jordan Quillfeather\nPhone: 555 017 3301";
    controller.edit(ticket, { card: 1, field: "name", text: "Riley Thornbury", state: "typed" });
    controller.edit(ticket, { card: 1, field: "phone", text: "(555) 014-2290", state: "typed" });
    controller.edit(ticket, { card: 1, field: "email", text: "riley.t@example.com", state: "typed" });
    controller.edit(ticket, { card: 1, field: "request", text: "Pray for new job", state: "typed" });
    controller.edit(ticket, { card: 2, field: "name", text: "Jordan Quillfeather", state: "typed" });
    controller.edit(ticket, { card: 2, field: "phone", text: "555 017 3301", state: "unclear" });

    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { ExampleBand, EXAMPLE_BAND } = await import("../src/App.js");
    const LiveCardsReview = (props: Parameters<typeof CardsReview>[0]) => {
      const [, redraw] = React.useState(0);
      React.useLayoutEffect(() => props.controller.subscribe(() => redraw(x => x + 1)), [props.controller]);
      return React.createElement("div", { className: `oz app phone-shell ${platformClass}` },
        React.createElement("main", { className: "main" },
          React.createElement(ExampleBand, { onLeave() {}, onSetUp() {} }),
          React.createElement("div", { className: "cards-kept" }, React.createElement(CardsReview, props))));
    };
    const root = createRoot(dom.root as unknown as Element);
    await act(async () => {
      root.render(React.createElement(LiveCardsReview, {
        controller, ticket,
        ui: { ...emptyUi, recognizer: "available", reading: { 1: "read", 2: "read" }, source: { 1: { name: "read", phone: "read", email: "read", request: "read" }, 2: { name: "read", phone: "read" } } },
        people: { "511": "Riley Thornbury" },
        lines: { 1: readLines(card1Text, []), 2: readLines(card2Text, [1]) },
        lookup: { ...NO_LOOKUP_VIEW, availability: "on", found: name => name === "Jordan Quillfeather" ? { state: "found", people: [{ id: "901", name: "Jordan Quillfeather" }], at: Date.parse("2026-11-20T15:00:00Z") } : null },
        onChoose() {}, onCopy() {}, onDiscard() {}, onSource() {}, onRemoved() {},
      }));
    });
    unmount = async () => { await act(async () => { root.unmount(); }); };

    expect(byClass("cards-item")).toHaveLength(2);
    expect(byClass("cards-line").length).toBeGreaterThanOrEqual(4);
    expect(shown()).toContain("Riley Thornbury");
    expect(shown()).toContain("Jordan Quillfeather");
    expect(shown()).toContain("Possible match:");
    expect(shown()).toContain("Same name in Planning Center: Jordan Quillfeather");
    expect(shown()).toContain("Look at these first");
    const checks = all(page()).filter(x => x.tagName === "INPUT" && (attr(x, "type") ?? x["type"]) === "checkbox");
    expect(checks.length).toBeGreaterThanOrEqual(2);
    for (const c of checks) expect(classed(c.parentNode!, "confirmation")).toBe(true);
    expect(fieldsSaying(dom.root, ["Riley Thornbury", "Jordan Quillfeather", "riley.t@example.com", "555 017 3301"])).toEqual([]);

    // While checking (neither card checked yet): 0 enabled filled buttons inside .cards-kept (Copy is disabled & looks disabled; Looks right is secondary), so ExampleBand's Set up my church is filled.
    const cardsRoot = byClass("cards-kept")[0]!;
    expect(topLevelEnabledPrimaryButtons(cardsRoot).map(b => b.textContent.trim())).toEqual([]);
    expect(looksVisiblyDisabled(app.button("Copy the reviewed list", cardsRoot)!)).toBe(true);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([EXAMPLE_BAND.setUp]);

    // Check first card: "Checked" button carries aria-disabled="true" and looks disabled (M5).
    const looksButtons = () => all(cardsRoot).filter(x => x.tagName === "BUTTON" && x.textContent.startsWith("Looks right"));
    const twoLooks = looksButtons();
    expect(twoLooks).toHaveLength(2);
    await app.click(twoLooks[0]!);
    const checkedBtn = all(cardsRoot).find(x => x.tagName === "BUTTON" && x.textContent.trim() === "Checked")!;
    expect(attr(checkedBtn, "aria-disabled")).toBe("true");
    expect(looksVisiblyDisabled(checkedBtn)).toBe(true);

    // Check second card: "Copy the reviewed list" becomes enabled primary, and ExampleBand steps down via :has().
    await app.click(looksButtons()[0]!);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual(["Copy the reviewed list"]);

    await app.press("Discard these cards", cardsRoot);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual(["Yes, discard them"]);
    expect(isVisiblyFilled(app.button("Copy the reviewed list", cardsRoot)!)).toBe(false);

    await app.press("Keep them", cardsRoot);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual(["Copy the reviewed list"]);
    expect(forbidden(shown())).toBeNull();
  }, 120_000);

  function askView(askPanel: El, end: number) {
    // Where the question's line and its card are, in an answers list that ends at `end`.
    const panel = askPanel, input = byClass("ask-input", askPanel)[0]!, answers = byClass("ask-scroll", askPanel)[0]!;
    const list = answers as unknown as { scrollTop: number };
    list.scrollTop = 0;
    panel.getBoundingClientRect = () => ({ top: 12, bottom: end + 8 });
    answers.getBoundingClientRect = () => ({ top: 12, bottom: end });
    const proto = Object.getPrototypeOf(dom.root) as FakeEl, rect = proto.getBoundingClientRect;
    const geometry = vi.spyOn(proto, "getBoundingClientRect").mockImplementation(function (this: FakeEl) {
      const box = rect.call(this), of = (top: number, bottom: number) => ({ ...box, top: top - list.scrollTop, bottom: bottom - list.scrollTop, height: bottom - top });
      const its = this.getAttribute("class") ?? "";
      return its === "ask-current" ? of(24, 400) : /ask-(?:q|asked)/u.test(its) ? of(60, 103) : box;
    });
    const doc = dom.root.ownerDocument!;
    doc.keepsFocus = true;
    // Compared here: a failed toBe would print the whole page.
    const at = (el: unknown) => dom.focused() === el;
    onTestFinished(() => {
      geometry.mockRestore();
      doc.keepsFocus = false;
      doc.activeElement = doc.body;
    });
    return { panel, input, list, at, doc, resize: (bottom: number) => { end = bottom; } };
  }

  it("opens Find as a full-screen search dialog and Ask as a sheet-styled panel with shade and grabber", async () => {
    connected();
    const app = await start(nav);
    await app.press("Find");
    const dialog = all(page()).find(n => attr(n, "class") === "find-dialog");
    expect(dialog).toBeDefined();
    const findInput = all(dialog!).find(n => attr(n, "id") === "find-input");
    expect(findInput).toBeDefined();
    await app.type(findInput!, "Greeter");
    expect(byClass("find-opt", dialog).length).toBeGreaterThan(0);
    await app.press("Close Find", dialog);

    await app.press("Ask Ozzie");
    const askPanel = all(page()).find(n => attr(n, "id") === "ask-panel");
    expect(askPanel).toBeDefined();
    expect(attr(askPanel, "hidden")).toBeNull();
    expect(byClass("ask-shade")).toHaveLength(1);
    expect(byClass("phone-grabber", askPanel)).toHaveLength(1);
    expect(forbidden(shown(askPanel))).toBeNull();

    const { panel, input, list, at, doc, resize } = askView(askPanel!, 380);
    const send = async () => {
      list.scrollTop = 0;
      await app.type(input, "What can you do?");
      doc.activeElement = input as unknown as FakeEl;
      await app.act(async () => { app.props(input).onKeyDown!({ key: "Enter", preventDefault() {} }); });
    };
    // Room to read beside the keyboard: the box keeps it, for the next question.
    await send();
    expect(at(input)).toBe(true);
    expect(list.scrollTop).toBe(0); // The whole card from its top.
    // Sideways none is left: the question's own line takes the focus, so the keyboard goes and the answer has its place.
    resize(100);
    await send();
    expect(at(byClass("ask-q", askPanel)[0])).toBe(true);
    expect(list.scrollTop).toBeGreaterThanOrEqual(36); // The question at the top, not the label over it.
    // With a keyboard of its own plugged in, typing on goes to the box; keys that only move or command don't.
    const key = async (init: object) => app.act(async () => { app.props(panel).onKeyDown!({ key: "a", stopPropagation() {}, preventDefault() {}, ...init }); });
    for (const init of [{ key: "Tab" }, { key: "ArrowDown" }, { key: " " }, { metaKey: true }, { ctrlKey: true }]) await key(init);
    expect(at(byClass("ask-q", askPanel)[0])).toBe(true);
    for (const init of [{}, { key: "v", metaKey: true }, { key: "v", ctrlKey: true }]) {
      await key(init);
      expect(at(input), JSON.stringify(init)).toBe(true);
      await send();
      expect(at(byClass("ask-q", askPanel)[0])).toBe(true);
    }
    // A tap on the box brings it back, and it stays.
    await app.act(async () => { tapBox(input); });
    expect(at(input)).toBe(true);
  }, 120_000);

  async function waitingForAnswer(end: number) {
    await markHtmlPhone(nav);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { buildSundayBrief } = await import("../../../core/src/sunday-brief.js");
    const { AskPanel } = await import("../src/ask-panel.js");
    const capture = nov22Capture();
    const brief = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true);
    let resolve!: (turn: AskTurn) => void;
    const root = createRoot(dom.root as unknown as Element);
    unmount = async () => { await act(async () => { root.unmount(); }); };
    await act(async () => { root.render(React.createElement(AskPanel, {
      open: true, onClose() {}, onOpen() {}, brief, modelReady: true, ask: () => new Promise<AskTurn>(r => { resolve = r; }),
      initialTurns: [{ id: 1, question: "What can you do?", state: "help", checked: true }],
    })); });
    const view = askView(byClass("ask-panel")[0]!, end);
    await act(async () => { dom.press(dom.button("Who could cover Greeter?")!); });
    expect(attr(view.input, "aria-disabled")).toBe("true");
    const finish = async () => {
      const body = "Greeter still needs one person.";
      await act(async () => { resolve({ state: "answered", answer: { body, draft: null, notCovered: false,
        basedOn: "Planning Center Services", gaps: [], procedure: null, steps: [], aiSteps: 1, page: "sunday" } }); });
      expect(attr(view.input, "aria-disabled")).toBeNull();
    };
    const tap = async () => act(async () => { tapBox(view.input); });
    const reopen = async () => act(async () => { dom.press(byClass("ask-reopen")[0] as unknown as FakeEl); });
    return { ...view, act, finish, tapBox: tap, reopen };
  }

  it("a late answer leaves focus in the box after a typing key brings it back sideways", async () => {
    const { at, panel, input, act, finish } = await waitingForAnswer(100);
    expect(at(byClass("ask-q")[0])).toBe(true);
    // The box is read-only while waiting. A hardware key can still return focus to it.
    await act(async () => { props(panel).onKeyDown!({ key: "a" }); });
    expect(at(input)).toBe(true);
    // The fake document doesn't dispatch the focus event.
    await act(async () => { props(input).onFocus!({}); });
    await finish();
    expect(at(input)).toBe(true);
    expect(byClass("ask-current")[0]!.textContent).toContain("Greeter still needs one person.");
  });

  it("reopening an earlier question sideways keeps its own line at the top", async () => {
    const { at, list, finish, reopen } = await waitingForAnswer(100);
    await finish();
    list.scrollTop = 320;
    await reopen();
    expect(byClass("ask-q")[0]!.textContent).toBe("What can you do?");
    expect(at(byClass("ask-q")[0])).toBe(true);
    expect(list.scrollTop).toBe(36);
  });

  it.todo("after tapping the box, reopening an earlier question sideways shows its line first (issue 163 item 2)", async () => {
    const { list, finish, tapBox, reopen } = await waitingForAnswer(100);
    await finish();
    await tapBox();
    list.scrollTop = 320;
    await reopen();
    expect(list.scrollTop).toBe(36);
  });

  /** A finger on the list moves it to `top`, then lifts. */
  const swipe = async (act: (fn: () => Promise<void>) => Promise<void>, list: { scrollTop: number }, top: number) => {
    const win = windowHears();
    await act(async () => {
      const on = props(byClass("ask-scroll")[0]!);
      on.onTouchStart!({ target: touched(), touches: [{ clientY: 300 }] }); list.scrollTop = top; on.onScroll!({}); win.fire("touchend", { touches: [] });
    });
  };

  it("a late answer respects a scroll by hand to earlier questions (issue 163 item 3)", async () => {
    const { list, act, finish } = await waitingForAnswer(380);
    await swipe(act, list, 320);
    await finish();
    expect(list.scrollTop).toBe(320);
  });

  it("a late answer still comes to the top when the list moved by itself (the keyboard going, a turn)", async () => {
    const { list, act, finish } = await waitingForAnswer(380);
    const left = list.scrollTop;
    // A tap that doesn't move the list (blank space, to put the keyboard away), then the list moves on its own.
    const win = windowHears();
    await act(async () => { props(byClass("ask-scroll")[0]!).onTouchStart!({ target: touched(), touches: [{ clientY: 300 }] }); win.fire("touchend", { touches: [] }); });
    list.scrollTop = left + 30;
    await act(async () => { props(byClass("ask-scroll")[0]!).onScroll!({}); });
    await finish();
    expect(list.scrollTop).toBe(left);
  });

  it("a flick that glides on after the finger lifts is still the person's", async () => {
    const { list, act, finish } = await waitingForAnswer(380);
    const win = windowHears(), on = () => props(byClass("ask-scroll")[0]!);
    await act(async () => { on().onTouchStart!({ target: touched(), touches: [{ clientY: 300 }] }); list.scrollTop = 200; on().onScroll!({}); win.fire("touchend", { touches: [] }); });
    for (const top of [260, 300, 320]) { vi.advanceTimersByTime(100); await act(async () => { list.scrollTop = top; on().onScroll!({}); }); }
    await finish();
    expect(list.scrollTop).toBe(320);
    expect(win.listening()).toBe(0);
  });

  it("a finger's hold isn't ended by the phone cancelling its pointer as the scroll starts, or by the box losing focus", async () => {
    const { list, act, finish } = await waitingForAnswer(380);
    const win = windowHears(), on = () => props(byClass("ask-scroll")[0]!);
    await act(async () => {
      on().onTouchStart!({ target: touched(), touches: [{ clientY: 300 }] }); win.fire("pointercancel"); win.fire("blur", { target: {} });
      list.scrollTop = 320; on().onScroll!({}); win.fire("touchend", { touches: [] });
    });
    expect(win.listening()).toBe(0);
    await finish();
    expect(list.scrollTop).toBe(320);
  });

  it("a touch that ends on a line which has left the page still lets go", async () => {
    const { list, act, finish } = await waitingForAnswer(380);
    const left = list.scrollTop, win = windowHears(), line = touched(), on = () => props(byClass("ask-scroll")[0]!);
    await act(async () => { on().onTouchStart!({ target: line, touches: [{ clientY: 300 }] }); line.fire("touchend", { touches: [] }); });
    expect(win.listening() + line.listening()).toBe(0);
    vi.advanceTimersByTime(400);
    await act(async () => { list.scrollTop = left + 30; on().onScroll!({}); });
    await finish();
    expect(list.scrollTop).toBe(left);
  });

  it("a quick flick that lifts before the list's first scroll still counts its glide, a tap (even a wobbly one) doesn't", async () => {
    for (const [moved, flicked] of [[60, true], [4, false], [0, false]] as const) {
      await unmount?.(); unmount = null;
      const { list, act, finish } = await waitingForAnswer(380);
      const left = list.scrollTop, win = windowHears(), on = () => props(byClass("ask-scroll")[0]!);
      await act(async () => {
        on().onTouchStart!({ target: touched(), touches: [{ clientY: 300 }] });
        if (moved) on().onTouchMove!({ touches: [{ clientY: 300 + moved }] });
        win.fire("touchend", { touches: [] });
        list.scrollTop = 320; on().onScroll!({});
      });
      await finish();
      expect(list.scrollTop, `moved ${moved}px`).toBe(flicked ? 320 : left);
    }
  });

  it("a second finger lifting doesn't end the first one's hold", async () => {
    const { list, act, finish } = await waitingForAnswer(380);
    const win = windowHears(), on = () => props(byClass("ask-scroll")[0]!);
    await act(async () => { on().onTouchStart!({ target: touched(), touches: [{ clientY: 300 }] }); win.fire("touchend", { touches: [{}] }); });
    // The first finger still holds the list, so its scroll is the person's.
    await act(async () => { list.scrollTop = 320; on().onScroll!({}); win.fire("touchcancel", { touches: [] }); });
    expect(win.listening()).toBe(0);
    await finish();
    expect(list.scrollTop).toBe(320);
  });

  it("sideways with no room, a late answer keeps a scroll by hand and the question's line keeps the keyboard", async () => {
    const { list, at, act, finish } = await waitingForAnswer(100);
    expect(at(byClass("ask-q")[0])).toBe(true);
    await swipe(act, list, 320);
    await finish();
    expect(list.scrollTop).toBe(320);
    expect(at(byClass("ask-q")[0])).toBe(true);
  });

  it("keeps ChangeCard confirmation inline on phones: unadvised has Add primary; advised-against keeps Don't add primary and Add disabled/secondary", async () => {
    await markHtmlPhone(nav);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { buildSundayBrief } = await import("../../../core/src/sunday-brief.js");
    const { SundayPage } = await import("../src/sunday-page.js");
    const { sundayChanges } = await import("../src/change-card.js");
    const capture = withFictionalOperationsOff(withFictionalBackgroundChecks(nov22Capture()));
    const brief = { ...buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3, kidsTeams: [{ team_id: "7593352", min_confirmed: 2 }] }, capture.completed_at, true), mode: "live" as const };
    const greeter = brief.findings.find(f => f.kind === "needs-people" && f.position?.name === "Greeter")!;
    const person = greeter.people!.suggestions[0]!.person_id;
    const renderConfirmation = async (advised: boolean, targetFinding = greeter, targetPerson = person) => {
      await unmount?.(); unmount = null;
      const proposed: Proposed = {
        change: advised ? "c2" : "c1", plan: brief.plan.id, team: targetFinding.position!.team_id, person: targetPerson,
        position: targetFinding.position!.name, sunday: "2026-11-22",
        times: [{ starts_at: "2026-11-22T14:30:00Z", ends_at: "2026-11-22T15:30:00Z" }],
        still_needed: 1, kids_team: advised, advised_against: advised,
        ...(advised ? { background_check: "none-on-file" as const } : {}),
        checked_at: "2026-11-20T15:00:00Z", expires_at: "2026-11-20T15:10:00Z",
      };
      const control = {
        on: true, connected: true, status: { on: true, organization: ORG }, working: false, problem: null, phone: true,
        open: {
          stage: "proposed" as const,
          ask: { key: targetFinding.key, plan: brief.plan.id, serviceTypeId: capture.service_type_id, service: "Sunday Morning", team: targetFinding.position!.team_id, role: targetFinding.position!.name, person: targetPerson, full: capture.names[targetPerson]!, at: "9:30 AM" },
          proposed, sentence: null,
        },
        results: [], rechecks: {}, undoable: [], history: [], writes: 0,
        set: () => {}, ask: () => {}, close: () => {}, confirm: () => {}, undo: () => {}, hide: () => {}, loadHistory: () => {},
      };
      const changes = sundayChanges({ control, zone: "America/Chicago", openPc: null, people: true, plan: brief.plan.id, serviceTypeId: capture.service_type_id, service: "Sunday Morning" });
      const root = createRoot(dom.root as unknown as Element);
      await act(async () => {
        root.render(React.createElement("div", { className: `oz app phone-shell ${platformClass}` },
          React.createElement("main", { className: "main" },
            React.createElement(SundayPage, {
              brief, names: capture.names, busy: false, problem: "", sender: "", connected: true, hasRecording: false, configured: true, canReword: false,
              decisions: [], onDecisions: () => {}, operations: null, onCheck: () => {}, onRecording: () => {}, onExample: () => {}, changes,
            }))));
      });
      unmount = async () => { await act(async () => { root.unmount(); }); };
      return targetPerson;
    };

    // Unadvised confirmation: Add is filled, Don't add is secondary, Check now is not filled, card is inline.
    await renderConfirmation(false);
    const card1 = byClass("change-card")[0];
    expect(card1).toBeDefined();
    expect(classed(card1!.parentNode!, "person-change")).toBe(true);
    expect(byClass("phone-sheet")).toHaveLength(0);
    expect(shown()).toContain(`Add ${capture.names[person]}`);
    expect(shown()).toContain("See how this works");
    const first1 = capture.names[person]!.split(" ")[0]!;
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([`Add ${first1} — I'll send the request in Planning Center`]);

    // Advised-against confirmation (kids team without current background check): Don't add stays primary even after acknowledging advice; Add stays secondary and looks confirmation-disabled before checkbox.
    await renderConfirmation(true);
    const card2 = byClass("change-card")[0]!;
    expect(card2).toBeDefined();
    expect(classed(card2.parentNode!, "person-change")).toBe(true);
    expect(byClass("phone-sheet")).toHaveLength(0);
    const addAnyway = all(card2).find(b => b.tagName === "BUTTON" && b.textContent.includes("anyway"))!;
    expect(attr(addAnyway, "disabled")).not.toBeNull();
    expect(looksConfirmationDisabled(addAnyway)).toBe(true);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([`Don't add ${first1}`]);
    const cb = all(card2).find(x => x.tagName === "INPUT" && (attr(x, "type") ?? x["type"]) === "checkbox")!;
    const props = (n: unknown) => (n as Record<string, Record<string, (e: unknown) => void>>)[Object.keys(n as object).find(k => k.startsWith("__reactProps$"))!]!;
    await act(async () => { props(cb).onChange!({ target: { checked: true } }); await tick(); });
    expect(attr(addAnyway, "disabled")).toBeNull();
    expect(isVisiblyFilled(addAnyway)).toBe(false);
    expect(topLevelEnabledPrimaryButtons().map(b => b.textContent.trim())).toEqual([`Don't add ${first1}`]);
  });
});

/** The answers list's own handlers, as React was given them. */
type On = Record<string, ((e: object) => void) | undefined>;
/** Something a finger touched in the list: it hears its own touch end. */
function touched() {
  const heard = new Map<string, Set<(e: object) => void>>();
  return {
    addEventListener(name: string, fn: (e: object) => void, opts?: { signal?: AbortSignal }) {
      const all = heard.get(name) ?? new Set();
      heard.set(name, all.add(fn));
      opts?.signal?.addEventListener("abort", () => all.delete(fn));
    },
    fire: (name: string, e: object = {}) => { for (const fn of [...heard.get(name) ?? []]) fn({ type: name, ...e }); },
    listening: () => [...heard.values()].reduce((n, all) => n + all.size, 0),
  };
}
/** What the made-up window is told to listen for (it hears nothing by itself), so a test can let go of the list. */
function windowHears() {
  const heard = new Map<string, Set<(e: object) => void>>();
  const spy = vi.spyOn(window, "addEventListener").mockImplementation(((name: string, fn: (e: object) => void, opts?: { signal?: AbortSignal }) => {
    const all = heard.get(name) ?? new Set();
    heard.set(name, all.add(fn));
    opts?.signal?.addEventListener("abort", () => all.delete(fn));
  }) as typeof window.addEventListener);
  onTestFinished(() => spy.mockRestore());
  return {
    fire: (name: string, e: object = {}) => { for (const fn of [...heard.get(name) ?? []]) fn({ type: name, ...e }); },
    listening: () => [...heard.values()].reduce((n, all) => n + all.size, 0),
  };
}
describe("Ask on a Mac, an answer that comes later", () => {
  // The Mac brings the card on show into view with scrollIntoView (issue 163 item 3, the same as a phone).
  async function waiting(before?: (on: On, list: { scrollTop: number }) => void) {
    await markHtmlPhone(MAC);
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { buildSundayBrief } = await import("../../../core/src/sunday-brief.js");
    const { AskPanel } = await import("../src/ask-panel.js");
    const capture = nov22Capture();
    const brief = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, capture.completed_at, true);
    let resolve!: (turn: AskTurn) => void;
    const root = createRoot(dom.root as unknown as Element);
    unmount = async () => { await act(async () => { root.unmount(); }); };
    await act(async () => { root.render(React.createElement(AskPanel, {
      open: true, onClose() {}, onOpen() {}, brief, modelReady: true, ask: () => new Promise<AskTurn>(r => { resolve = r; }),
      initialTurns: [{ id: 1, question: "What can you do?", state: "help", checked: true }],
    })); });
    const el = byClass("ask-scroll")[0]!, list = el as unknown as { scrollTop: number };
    const on = () => props(el) as On;
    list.scrollTop = 0; // A page's own starting place (the made-up page has none).
    if (before) await act(async () => { before(on(), list); });
    await act(async () => { dom.press(dom.button("Who could cover Greeter?")!); });
    const finish = async () => act(async () => { resolve({ state: "answered", answer: { body: "Greeter still needs one person.",
      draft: null, notCovered: false, basedOn: "Planning Center Services", gaps: [], procedure: null, steps: [], aiSteps: 1, page: "sunday" } }); });
    /** Something the person does, then the list scrolls to `top`. */
    const byHandThen = async (does: (on: On) => void, top = 320) => act(async () => {
      does(on()); list.scrollTop = top; on().onScroll!({});
    });
    return { el, list, finish, byHandThen };
  }
  const brought = () => {
    const spy = vi.spyOn(Object.getPrototypeOf(dom.root) as FakeEl, "scrollIntoView");
    onTestFinished(() => spy.mockRestore());
    return spy;
  };

  it("brings the card into view when nobody has scrolled", async () => {
    const spy = brought();
    const { finish } = await waiting();
    const before = spy.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    await finish();
    expect(byClass("ask-current")[0]!.textContent).toContain("Greeter still needs one person.");
    expect(spy.mock.calls.length).toBe(before + 1);
  });

  it("leaves someone where they scrolled by hand: a wheel, a key, the mouse on the scroll bar", async () => {
    const spy = brought();
    for (const [name, does] of [
      ["wheel", (on: On) => on.onWheel!({})],
      ["Page Up", (on: On) => on.onKeyDown!({ key: "PageUp" })],
      ["scroll bar", (on: On) => on.onPointerDown!({ pointerType: "mouse", button: 0, target: byClass("ask-scroll")[0], currentTarget: byClass("ask-scroll")[0] })],
    ] as const) {
      await unmount?.(); unmount = null;
      const { list, finish, byHandThen } = await waiting();
      const before = spy.mock.calls.length;
      await byHandThen(does);
      await finish();
      expect(byClass("ask-current")[0]!.textContent).toContain("Greeter still needs one person.");
      expect(spy.mock.calls.length, name).toBe(before);
      expect(list.scrollTop, name).toBe(320);
    }
  });

  it("still brings the answer when the scroll wasn't the person's", async () => {
    const spy = brought();
    for (const [name, does] of [
      ["no gesture", () => {}],
      ["another key", (on: On) => on.onKeyDown!({ key: "a" })],
      ["a press on something in the list", (on: On) => on.onPointerDown!({ pointerType: "mouse", button: 0, target: {}, currentTarget: byClass("ask-scroll")[0] })],
      ["a finger's press on the list", (on: On) => on.onPointerDown!({ pointerType: "touch", button: 0, target: byClass("ask-scroll")[0], currentTarget: byClass("ask-scroll")[0] })],
      ["a Control-click on the list", (on: On) => on.onPointerDown!({ pointerType: "mouse", button: 0, ctrlKey: true, target: byClass("ask-scroll")[0], currentTarget: byClass("ask-scroll")[0] })],
      ["a right-click on the list", (on: On) => on.onPointerDown!({ pointerType: "mouse", button: 2, target: byClass("ask-scroll")[0], currentTarget: byClass("ask-scroll")[0] })],
      ["a wheel turn too long ago", (on: On) => { on.onWheel!({}); vi.advanceTimersByTime(400); }],
    ] as const) {
      await unmount?.(); unmount = null;
      const { finish, byHandThen } = await waiting();
      const before = spy.mock.calls.length;
      await byHandThen(does);
      await finish();
      expect(spy.mock.calls.length, name).toBe(before + 1);
    }
  });

  it("a press on the scroll bar ends when let go, cancelled or the window is left", async () => {
    const spy = brought();
    for (const end of ["pointerup", "pointercancel", "blur"]) {
      await unmount?.(); unmount = null;
      const win = windowHears();
      const { finish, byHandThen } = await waiting();
      const el = byClass("ask-scroll")[0]!, before = spy.mock.calls.length;
      await byHandThen(on => { on.onPointerDown!({ pointerType: "mouse", button: 0, target: el, currentTarget: el }); win.fire(end, end === "blur" ? { target: window } : {}); vi.advanceTimersByTime(400); }, 280);
      expect(win.listening(), end).toBe(0);
      await finish();
      expect(spy.mock.calls.length, end).toBe(before + 1);
    }
  });

  it("a press on the scroll bar isn't ended by the question box losing focus", async () => {
    const spy = brought(), win = windowHears();
    const { list, finish, byHandThen } = await waiting();
    const el = byClass("ask-scroll")[0]!, before = spy.mock.calls.length;
    await byHandThen(on => { on.onPointerDown!({ pointerType: "mouse", button: 0, target: el, currentTarget: el }); win.fire("blur", { target: {} }); });
    expect(win.listening()).toBeGreaterThan(0);
    await finish();
    expect(spy.mock.calls.length).toBe(before);
    expect(list.scrollTop).toBe(320);
  });

  it("a press whose end never came is let go at the next question", async () => {
    const spy = brought();
    windowHears();
    // Pressed on the scroll bar, released outside the window: no end is heard.
    const { finish, byHandThen } = await waiting((on, list) => {
      const el = byClass("ask-scroll")[0]!;
      on.onPointerDown!({ pointerType: "mouse", button: 0, target: el, currentTarget: el }); list.scrollTop = 100; on.onScroll!({});
    });
    const before = spy.mock.calls.length;
    await byHandThen(() => {}, 260); // The list moves by itself while the answer is on its way.
    await finish();
    expect(spy.mock.calls.length).toBe(before + 1);
  });

  it("forgets a scroll by hand once a question is asked", async () => {
    const spy = brought();
    // Scrolled by hand before asking; then, while waiting, the list moves by itself.
    const { finish, byHandThen } = await waiting((on, list) => { on.onWheel!({}); list.scrollTop = 200; on.onScroll!({}); });
    const before = spy.mock.calls.length;
    await byHandThen(() => {}, 260);
    await finish();
    expect(spy.mock.calls.length).toBe(before + 1);
  });
});

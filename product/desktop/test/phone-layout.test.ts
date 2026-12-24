// Ozzie on iPhone and Android (issue 76; docs/planning/mobile-basics.md): the page tells a phone from the Mac once
// (phone.ts) and every phone-only style hangs off html.on-phone, so the Mac lays out exactly as before. Screenshots of both
// phones before and after are in docs/planning/mobile-spike/.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPhone, markPhone, PHONE_CLASS } from "../src/phone.js";

const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const ANDROID = "Mozilla/5.0 (Linux; Android 16; sdk_gphone64_arm64 Build/BP41.250916.012; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.7339.207 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";

describe("telling a phone from the Mac", () => {
  it("is a phone in Android's and the iPhone's web views, and on an iPad that asks for desktop pages", () => {
    expect(isPhone(ANDROID, 5)).toBe(true);
    expect(isPhone(IPHONE, 5)).toBe(true);
    expect(isPhone(MAC, 5)).toBe(true);
  });

  it("is never a phone in the Mac's web view, which has no touch points", () => {
    expect(isPhone(MAC, 0)).toBe(false);
    expect(isPhone(MAC, 1)).toBe(false);
    expect(isPhone("", 0)).toBe(false);
  });

  it("marks <html> only on a phone", () => {
    const added: string[] = [];
    const root = { classList: { add: (name: string) => { added.push(name); } } };
    expect(markPhone(root, { userAgent: MAC, maxTouchPoints: 0 })).toBe(false);
    expect(markPhone(root, { userAgent: MAC })).toBe(false);
    expect(added).toEqual([]);
    expect(markPhone(root, { userAgent: ANDROID, maxTouchPoints: 5 })).toBe(true);
    expect(added).toEqual([PHONE_CLASS]);
  });

  it("is marked before the first render", () => {
    const main = src("src/main.tsx");
    expect(main.indexOf("markPhone(document.documentElement, navigator, screen, \"ozzieOnIPad\" in window)")).toBeGreaterThan(-1);
    expect(main.indexOf("markPhone(document.documentElement, navigator, screen, \"ozzieOnIPad\" in window)")).toBeLessThan(main.indexOf("createRoot("));
  });
});

describe("the phone-only styles", () => {
  const css = src("src/styles.css");
  /** Every rule's selector list with its declarations, media blocks opened (one level, as styles.css uses them). */
  const rules = (text: string): { selector: string; body: string }[] => {
    const out: { selector: string; body: string }[] = [];
    const flat = text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/@font-face\s*\{[^}]*\}/g, "")
      // A registered length (phone-shell.css) styles nothing; only html.on-phone rules set it or read it.
      .replace(/@property --phone-[a-z-]+ \{[^}]*\}/g, "")
      .replace(/@keyframes\s+[^{]+\{(?:[^{}]*\{[^{}]*\})*[^}]*\}/g, "");
    const re = /([^{}]+)\{([^{}]*)\}/g;
    for (let m = re.exec(flat); m; m = re.exec(flat)) out.push({ selector: (m[1] ?? "").replace(/@media[^{]*\{/g, "").trim(), body: m[2] ?? "" });
    return out;
  };

  it("fill the screen with viewport-fit=cover, which the Mac's web view ignores", () => {
    expect(src("index.html")).toContain('content="width=device-width, initial-scale=1.0, viewport-fit=cover"');
  });

  it("use the safe-area insets only under html.on-phone", () => {
    const insets = rules(css).filter(r => r.body.includes("safe-area-inset"));
    expect(insets.length).toBeGreaterThan(5);
    for (const rule of insets) {
      for (const one of rule.selector.split(",")) expect(one.trim().startsWith(`html.${PHONE_CLASS} `)).toBe(true);
    }
  });

  it("keep every html.on-phone rule to html.on-phone selectors, so none reaches the Mac", () => {
    // Commas inside :is() separate alternatives within one selector.
    const each = (selector: string) => selector.replace(/:is\((?:[^()]|\([^()]*\))*\)/gu, ":is()").split(",");
    const phone = rules(css).filter(r => r.selector.includes("html.on-phone"));
    expect(phone.length).toBeGreaterThan(10);
    for (const rule of phone) {
      for (const one of each(rule.selector)) expect(one.trim().startsWith("html.on-phone ")).toBe(true);
    }
    for (const file of ["src/phone-shell.css", "src/phone-pages.css"] as const) {
      const sheet = rules(src(file));
      expect(sheet.length, file).toBeGreaterThan(5);
      for (const rule of sheet) {
        for (const one of each(rule.selector)) expect(one.trim().startsWith("html.on-phone "), `${file}: ${one}`).toBe(true);
      }
    }
  });

  it("drop ⌘K, a Mac key, and keep Find's word on screen as every sidebar item keeps its own", () => {
    expect(css).toMatch(/html\.on-phone \.oz \.side-find-key \{ display: none; \}/);
    expect(rules(css).filter(r => r.selector.includes("html.on-phone") && r.selector.includes("nav-label"))).toEqual([]);
  });

  it("use a class no stylesheet already styles (hearth.css's .phone is a 390-point mock phone frame)", () => {
    for (const file of readdirSync(new URL("../src/", import.meta.url)).filter(f => f.endsWith(".css"))) {
      const text = src(`src/${file}`).replace(/\/\*[\s\S]*?\*\//g, "").replace(/html\.on-phone /g, "");
      expect(text, file).not.toMatch(new RegExp(`\\.${PHONE_CLASS}(?![\\w-])`));
    }
  });
});

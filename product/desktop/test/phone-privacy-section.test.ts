// Settings → Privacy policy on a phone (public release, owner decision 2026-12-19, item 5): its words, drawn for the
// device, and the bridge's call for the fixed "ozzie-privacy" page. Pressing the button, the page word it sends and the
// sentence when the browser didn't open are proven in the app (phone-sweep-app.test.ts, "Settings' privacy policy row").
import { afterEach, describe, expect, it, vi } from "vitest";
const invoke = vi.fn<(command: string, args?: unknown) => Promise<void>>(() => Promise.resolve());
vi.mock("@tauri-apps/api/core", () => ({ invoke: (command: string, args?: unknown) => invoke(command, args), Channel: class {} }));
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { markPhone } from "../src/phone.js";
import { onboarding } from "../src/onboarding-bridge.js";
import { OZZIE } from "../src/ai-words.js";
import { PhonePrivacySection, PRIVACY_ADDRESS, PRIVACY_BODY, PRIVACY_BUTTON, PRIVACY_TITLE } from "../src/phone-privacy-section.js";

const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", maxTouchPoints: 5 };
const PIXEL = { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", maxTouchPoints: 0 };

describe("Settings → Privacy policy on a phone", () => {
  afterEach(() => { markPhone({ classList: { add: () => {} } }, MAC); invoke.mockClear(); });

  it("says what it is in the words the owner approved, as this phone says them", () => {
    expect(PRIVACY_TITLE).toBe("Privacy policy");
    expect(PRIVACY_BODY).toBe("What Ozzie keeps on this phone, what it sends, and where. It opens in your browser.");
    expect(PRIVACY_BUTTON).toBe("Read the privacy policy");
    expect(OZZIE.browserFailed(PRIVACY_ADDRESS)).toBe("Your browser didn't open. Go to ozzie.church/privacy in your browser.");
    markPhone({ classList: { add: () => {} } }, IPHONE);
    const iphone = renderToStaticMarkup(React.createElement(PhonePrivacySection, { open: () => Promise.resolve() }));
    expect(iphone).toContain("What Ozzie keeps on this iPhone, what it sends, and where. It opens in your browser.");
    expect(iphone).toContain(`>${PRIVACY_BUTTON}</button>`);
    expect(iphone).not.toContain("role=\"alert\"");
    markPhone({ classList: { add: () => {} } }, PIXEL);
    const android = renderToStaticMarkup(React.createElement(PhonePrivacySection, { open: () => Promise.resolve() }));
    expect(android).toContain(PRIVACY_BODY);
  });

  it("the bridge asks native for its fixed privacy page by its word", async () => {
    await onboarding.openHelpPage("ozzie-privacy");
    expect(invoke).toHaveBeenCalledWith("open_help_page", { page: "ozzie-privacy" });
  });
});

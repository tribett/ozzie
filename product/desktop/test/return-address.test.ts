// The return address under Advanced (planning-center-forms.tsx; issue 76, review 2026-12-02): the form shows the one
// native code sends to Planning Center (`oauth::REDIRECT_URI`), so a phone asks for the ozzie.church link and the Mac,
// as before, for its loopback. Fictional IDs only; the native side is a stand-in.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const native = vi.hoisted(() => ({ answer: ((): Promise<unknown> => Promise.reject("unavailable")) as (command: string) => Promise<unknown> }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn((command: string) => native.answer(command)) }));
import { installFakeDom } from "./fake-dom.js";
import { connection, MAC_RETURN_ADDRESS, type ConnectionStatus } from "../src/connection.js";
import { ConnectForm, useConnectionControl } from "../src/planning-center-forms.js";
import { markPhone } from "../src/phone.js";

const dom = installFakeDom();
const PHONE = "https://ozzie.church/auth/callback/planning-center";
const ANDROID = "Mozilla/5.0 (Linux; Android 16; wv) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const settings = { clientId: "fictional-client", organization: "1001", serviceTypeId: "", planId: "" };
const status = { state: "disconnected", organization: "", checked_at_ms: null, source: "", problem: null } as unknown as ConnectionStatus;

function Form() {
  const control = useConnectionControl(settings, () => undefined, status, false);
  return React.createElement(ConnectForm, { status, settings, onSettings: () => undefined, control });
}

async function shown(): Promise<string> {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(React.createElement(Form)); });
  await act(flush);
  const seen = dom.seen();
  await act(async () => { root.unmount(); });
  return seen;
}

describe("the return address a typed registration needs", () => {
  beforeEach(() => { native.answer = () => Promise.reject("unavailable"); });

  it("is the Mac's loopback, word for word as before, until native says otherwise", () => {
    expect(MAC_RETURN_ADDRESS).toBe("http://127.0.0.1:42819/oauth/callback");
    const page = renderToStaticMarkup(React.createElement(Form));
    expect(page).toContain(`Return address registered in Planning Center: <code>${MAC_RETURN_ADDRESS}</code>`);
  });

  it("is what native code sends: the ozzie.church link on a phone, the loopback on the Mac", async () => {
    native.answer = command => command === "planning_center_return_address" ? Promise.resolve(PHONE) : Promise.reject("unavailable");
    expect(await connection.returnAddress()).toBe(PHONE);
    const phone = await shown();
    expect(phone).toContain(`Return address registered in Planning Center: ${PHONE}`);
    expect(phone).not.toContain(MAC_RETURN_ADDRESS);
    native.answer = command => command === "planning_center_return_address" ? Promise.resolve(MAC_RETURN_ADDRESS) : Promise.reject("unavailable");
    expect(await shown()).toContain(`Return address registered in Planning Center: ${MAC_RETURN_ADDRESS}`);
  });

  it("stays the Mac's when native has no answer or an answer that isn't an address", async () => {
    for (const answer of [Promise.reject("unavailable"), Promise.resolve(undefined), Promise.resolve("javascript:alert(1)"), Promise.resolve(42)]) {
      native.answer = () => answer;
      expect(await connection.returnAddress()).toBe(MAC_RETURN_ADDRESS);
      expect(await connection.nativeReturnAddress()).toBeNull();
    }
  });
});

describe("the return address on a phone", () => {
  const root = { classList: { add: () => undefined } };
  beforeEach(() => { markPhone(root, { userAgent: ANDROID, maxTouchPoints: 5 }); });
  afterEach(() => { markPhone(root, { userAgent: MAC, maxTouchPoints: 0 }); });

  it("is never the Mac's loopback, not even while native is still answering", async () => {
    native.answer = () => new Promise(() => undefined);
    const waiting = await shown();
    expect(waiting).toContain("Finding the return address this phone uses…");
    expect(waiting).not.toContain(MAC_RETURN_ADDRESS);
    expect(renderToStaticMarkup(React.createElement(Form))).not.toContain(MAC_RETURN_ADDRESS);
  });

  it("is shown once native answers, and can't be confirmed before", async () => {
    let answer: (address: unknown) => void = () => undefined;
    native.answer = () => new Promise(resolve => { answer = resolve; });
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const page = createRoot(dom.root as unknown as Element);
    await act(async () => { page.render(React.createElement(Form)); });
    expect(renderToStaticMarkup(React.createElement(Form))).toMatch(/<input type="checkbox" disabled=""/);
    await act(async () => { answer(PHONE); await flush(); });
    expect(dom.seen()).toContain(`Return address registered in Planning Center: ${PHONE}`);
    await act(async () => { page.unmount(); });
  });

  it("says so when native has no address, never shows the Mac's, and asks again on Try again", async () => {
    native.answer = () => Promise.reject("unavailable");
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const page = createRoot(dom.root as unknown as Element);
    await act(async () => { page.render(React.createElement(Form)); });
    await act(flush);
    expect(dom.seen()).toContain("Ozzie couldn't find the return address this phone uses.");
    expect(dom.seen()).not.toContain(MAC_RETURN_ADDRESS);
    native.answer = command => command === "planning_center_return_address" ? Promise.resolve(PHONE) : Promise.reject("unavailable");
    const again = dom.button("Try again");
    expect(again).not.toBeNull();
    await act(async () => { dom.press(again!); await flush(); });
    expect(dom.seen()).toContain(`Return address registered in Planning Center: ${PHONE}`);
    expect(dom.seen()).not.toContain("couldn't find");
    await act(async () => { page.unmount(); });
  });
});

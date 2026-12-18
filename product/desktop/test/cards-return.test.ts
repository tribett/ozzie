// Android returning to the page while the camera is open. Invented card only.
import React, { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeDom } from "./fake-dom.js";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
import { CardReviewController } from "../../src/card-review/controller.js";
import { cardPhotos, cardReader, CardsPage, CHOOSE_PHOTOS_PHONE, SHOW_CARDS, waitForCardFocus } from "../src/cards-page.js";
import { markPhone } from "../src/phone.js";

const dom = installFakeDom();
markPhone({ classList: { add() {} } }, { userAgent: "Android" });
const photo = [1, 0, 0, 0, 12, 137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0];
const name = "Riley Thornbury";
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function camera(focused = true) {
  const { createRoot } = await import("react-dom/client");
  Object.assign(document, { hasFocus: () => focused });
  let returnPhotos!: (frame: ArrayBuffer) => void;
  vi.spyOn(cardPhotos, "choose").mockImplementation(() => new Promise<ArrayBuffer>(resolve => { returnPhotos = resolve; }));
  vi.spyOn(cardReader, "prepare").mockResolvedValue("ready");
  vi.spyOn(cardReader, "read").mockResolvedValue({ status: "read", text: `Name: ${name}`, unclearLines: [] });
  const lookUp = vi.fn(async () => ({ result: "no-one" }));
  const controller = new CardReviewController("fictional", {
    foreground: () => true, createURL: () => "blob:fictional", revokeURL() {}, decode: async () => true,
  });
  const root = createRoot(dom.root as unknown as Element);
  // Record every commit. A frame showing the card before an effect hides it is a leak too.
  const pictures: string[] = [];
  const show = (onScreen: boolean) => act(async () => {
    root.render(React.createElement(React.Profiler, { id: "cards", onRender: () => { pictures.push(...dom.pictures()); } },
      React.createElement(CardsPage, {
        people: {}, workspace: "fictional", onScreen, review: { controller, ticket: 0 },
        lookup: { availability: "on", church: "1001", names: { lookUp, cancel: async () => {} } },
      })));
  });
  await show(true);
  await act(async () => { dom.press(dom.button(CHOOSE_PHOTOS_PHONE)!); });
  expect(controller.status).toBe("choosing");
  await show(false);
  await show(true);
  return { controller, pictures, lookUp,
    reply: (implicit: boolean) => act(async () => { returnPhotos(new Uint8Array(implicit ? [0xff, ...photo] : photo).buffer); }),
    unmount: () => act(async () => { root.unmount(); }) };
}

describe("returning from the Android camera", () => {
  it("hides the first active frame and holds name lookups until Show the cards when Android closed the camera", async () => {
    const m = await camera();
    try {
      await m.reply(true);
      expect(m.controller.status).toBe("active");
      expect(m.pictures).toEqual([]);
      expect(dom.seen()).not.toContain(name);
      expect(m.lookUp).not.toHaveBeenCalled();
      await act(async () => { dom.press(dom.button(SHOW_CARDS)!); });
      expect(dom.pictures()).toEqual(["blob:fictional"]);
      expect(dom.seen()).toContain(name);
      expect(m.lookUp).toHaveBeenCalledWith("1001", name);
    } finally { await m.unmount(); }
  });

  it("empties the waiting batch synchronously even if the page stays suspended", () => {
    Object.assign(document, { hasFocus: () => false });
    const files = [new File([new Uint8Array(photo)], "invented.png")];
    waitForCardFocus(files).cancel();
    expect(files).toHaveLength(0);
  });

  it.each(["discard", "unmount"])("cancels the pending focus listener and timer on %s", async end => {
    vi.useFakeTimers();
    const m = await camera(false);
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    try {
      const before = vi.getTimerCount();
      await m.reply(false);
      expect(m.controller.status).toBe("choosing");
      const listener = added.mock.calls.find(([type]) => type === "focus")?.[1];
      expect(listener).toBeDefined();
      expect(vi.getTimerCount()).toBe(before + 1);
      if (end === "discard") await act(async () => { m.controller.discard(); });
      else await m.unmount();
      expect(removed).toHaveBeenCalledWith("focus", listener);
      expect(vi.getTimerCount()).toBe(before);
      expect(cardReader.read).not.toHaveBeenCalled();
    } finally { if (end === "discard") await m.unmount(); }
  });

  it("shows the photo normally after Done", async () => {
    const m = await camera();
    try {
      await m.reply(false);
      expect(dom.pictures()).toEqual(["blob:fictional"]);
      expect(m.lookUp).toHaveBeenCalledWith("1001", name);
    } finally { await m.unmount(); }
  });
});

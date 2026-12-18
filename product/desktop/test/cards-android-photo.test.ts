// Visitor cards on Android (issue 76; docs/planning/mobile-cards.md, review M3): the page sends a photo to
// read_card_text as base64 text there, because Android's web view can't send a raw body and the bytes would otherwise
// cross as a JSON array of numbers (440 MB more memory for one 7.5 MB photo on the emulator). The Mac and an iPhone
// still send the bytes themselves.
import { describe, expect, it, vi } from "vitest";

const invoked: [string, unknown][] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((command: string, args?: unknown) => {
    invoked.push([command, args]);
    return Promise.resolve({ status: "not-available" });
  }),
}));

const { cardReader, photoText } = await import("../src/cards-page.js");
const { markPhone } = await import("../src/phone.js");

const root = { classList: { add: () => undefined } };
const PHOTO = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 255, 128]);

describe("a card photo on its way to the reader", () => {
  it("is base64 text, the same bytes, at any length (sent in pieces of 32 KB)", () => {
    expect(photoText(PHOTO)).toBe(Buffer.from(PHOTO).toString("base64"));
    expect(photoText(new Uint8Array(0))).toBe("");
    const big = Uint8Array.from({ length: 200_001 }, (_, i) => (i * 7919) % 256);
    expect(photoText(big)).toBe(Buffer.from(big).toString("base64"));
  });

  it("goes as its bytes on the Mac and an iPhone, and as { image } text on Android", async () => {
    await cardReader.read(PHOTO, 1);
    markPhone(root, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", maxTouchPoints: 5 });
    await cardReader.read(PHOTO, 1);
    markPhone(root, { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36", maxTouchPoints: 5 });
    await cardReader.read(PHOTO, 1);
    expect(invoked).toEqual([
      ["read_card_text", PHOTO],
      ["read_card_text", PHOTO],
      ["read_card_text", { image: Buffer.from(PHOTO).toString("base64") }],
    ]);
  });
});

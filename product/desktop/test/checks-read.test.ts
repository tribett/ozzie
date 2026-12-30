// Every check native answers with is told of the moment it is read, whichever church system it is of and whether it was made
// now or kept (Codex review 48). Fictional checks; no native calls.
import { afterEach, describe, expect, it, vi } from "vitest";
const native = vi.hoisted(() => ({ answers: {} as Record<string, unknown> }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (command: string) => { if (!(command in native.answers)) throw "unavailable"; return native.answers[command]; }) }));
import { nov22Capture } from "../../../core/src/fictional-sunday.js";
import { checkRead, onCheckRead, type CheckRead } from "../src/checks-read.js";
import { churchSystems } from "../src/church-system.js";
import { sundaySource } from "../src/sunday-source.js";
import { fictionalB1 as systemExampleCapture } from "../../../core/src/church-systems/fictional.js";

const heard: CheckRead[] = [];
let stop = onCheckRead(read => { heard.push(read); });
afterEach(() => { heard.length = 0; native.answers = {}; });

describe("a check just read", () => {
  it("is told of once, before whoever asked for it has it", async () => {
    const capture = nov22Capture(), system = systemExampleCapture(), answer = { outcome: "ok", capture: JSON.stringify(system) };
    native.answers = { check_sunday: capture, load_sunday_recording: capture, church_system_check: answer, church_system_load_check: answer };
    expect(await sundaySource.check("1500", "92902197").then(c => [c, heard.length])).toEqual([capture, 1]);
    await sundaySource.loadRecording("1001", "p");
    expect(heard).toEqual([{ capture }, { capture }]);
    expect(await churchSystems.check(system.system, system.church.id, null, null).then(r => [r, heard.length])).toEqual([answer, 3]);
    await churchSystems.loadCheck("b1", system.church.id, "p");
    expect(heard.slice(2)).toEqual([{ system }, { system }]);
  });
  it("is no one's when it failed or the page would refuse it, and nothing a listener does stops the check", async () => {
    await expect(sundaySource.check("1500", "92902197")).rejects.toBe("unavailable");
    expect(await churchSystems.check("b1", "c", null, null)).toEqual({ outcome: "unavailable", capture: null });
    native.answers = { church_system_check: { outcome: "ok", capture: "{" }, check_sunday: nov22Capture() };
    expect((await churchSystems.check("b1", "c", null, null)).outcome).toBe("ok");
    expect(heard).toEqual([]);
    const off = onCheckRead(() => { throw new Error("busy"); });
    await expect(sundaySource.check("1500", "92902197")).resolves.toEqual(nov22Capture());
    off(); stop();
    checkRead({ capture: nov22Capture() });
    expect(heard).toHaveLength(1);
    stop = onCheckRead(read => { heard.push(read); });
  });
});

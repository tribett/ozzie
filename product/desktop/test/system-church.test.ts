// A church on B1 Church or Breeze as App holds it (system-church.ts useSystemChurch): Check now and a newly chosen service
// always read what they name, even when a check of the service watched before was already under way; a failed check of
// another church is never said on this one's page. Fictional captures; the schedule and native side are stand-ins.
import React from "react";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
import { installFakeDom } from "./fake-dom.js";
import { churchSystemStore, type SystemConnection } from "../src/church-system.js";
import { useSystemChurch, type SystemChurch } from "../src/system-church.js";
import { SystemReadFailure } from "../src/proactive.js";
import type { SystemCapture } from "../../../core/src/church-systems/types.js";
import { b1Capture, NOW } from "../../../core/test/church-systems/fixtures.js";

import { maskedNames } from "../src/harness-bridge.js";
import { nov22Capture } from "../../../core/src/fictional-sunday.js";

const dom = installFakeDom();
const B1: SystemConnection = { system: "b1", church_id: "CHU0000cedar", church_name: "Cedar Hollow Fellowship", address: "cedarhollow", service_id: "PLA0000nov29",
  service_day: "2026-11-29", service_name: "Sunday Gathering", zone: "America/Chicago", result_seen: true };
const of = (service: string): SystemCapture => b1Capture({ service: { ...b1Capture().service!, id: service } });

async function mount(checkNow: () => Promise<SystemCapture>) {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const kept = new Map<string, string>();
  const store = churchSystemStore({ getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } });
  store.set({ main: "b1", connection: B1, genesis: null });
  const bridge = { check: async () => ({ outcome: "ok", capture: null }), savedChecks: async () => [], loadCheck: async () => ({ outcome: "not-found", capture: null }) };
  const held: { sys: SystemChurch | null } = { sys: null };
  function Probe() { held.sys = useSystemChurch(NOW, [], checkNow, store, bridge); return null; }
  const root = createRoot(dom.root as unknown as Element);
  await act(async () => { root.render(React.createElement(Probe)); });
  return { held, act, unmount: () => act(async () => { root.unmount(); }) };
}

describe("checking a church on another system", () => {
  it("reads the service now watched when the check under way was of the one before", async () => {
    // The schedule hands back the check already under way (of the service before), then the one asked for.
    const answers = [of("PLA0000nov22"), of("PLA0000nov29")];
    const checkNow = vi.fn(async () => answers.shift()!);
    const m = await mount(checkNow);
    let outcome = "";
    await m.act(async () => { outcome = await m.held.sys!.check(); });
    expect(outcome).toBe("ok");
    expect(checkNow).toHaveBeenCalledTimes(2);
    await m.unmount();
  });

  it("says so when it still couldn't read the service named", async () => {
    const checkNow = vi.fn(async () => of("PLA0000nov22"));
    const m = await mount(checkNow);
    let outcome = "";
    await m.act(async () => { outcome = await m.held.sys!.check(); });
    expect(outcome).toBe("busy");
    expect(m.held.sys!.problem).toBe("Ozzie is already reading B1 Church. Wait a moment, then check again.");
    await m.unmount();
  });

  it("a check stays held, its names still kept in, once another service or another system is chosen, until it is forgotten", async () => {
    const m = await mount(async () => of("PLA0000nov29"));
    await m.act(async () => { m.held.sys!.take(of("PLA0000nov29")); });
    expect(m.held.sys!.capture?.service?.id).toBe("PLA0000nov29");
    const names = () => maskedNames([], { sundayLeads: [], checkInAfterSundaysInARow: 3 }, [], m.held.sys!.held);
    const all = { roles: ["Vocals", "Guitar", "Greeter"], people: Object.values(b1Capture().names) };
    expect({ roles: names().roles, people: Object.values(names().people) }).toEqual(all);
    for (const next of [{ main: "b1" as const, connection: { ...B1, service_id: "PLA0000dec06" }, genesis: null }, { main: "planning-center" as const, connection: null, genesis: null }]) {
      await m.act(async () => { m.held.sys!.setState(next); });
      expect(m.held.sys!.capture).toBeNull();
      expect({ roles: names().roles, people: Object.values(names().people) }).toEqual(all);
    }
    await m.act(async () => { m.held.sys!.forgetCheck(); });
    expect(m.held.sys!.held).toEqual([]);
    await m.unmount();
  });

  it("a check let go leaves its names behind: roles, places, people, forms and groups are still kept in, once each", () => {
    const rules = { sundayLeads: [], checkInAfterSundaysInARow: 3 }, c = nov22Capture();
    const old = { ...c, names: { ...c.names, "99000001": "Juniper Fallowmere" }, labels: { ...c.labels, "room:9001": "Loft Chapel", "signup:7": "Harvest Supper Walk" } };
    const held = maskedNames([old, c], rules), gone = maskedNames([c], rules, [], [], [], [maskedNames([old], rules), maskedNames([old], rules)]);
    const all = (n: typeof held) => ({ roles: [...n.roles].sort(), places: n.places.map(p => p.name).sort(), people: Object.values(n.people).sort(), things: n.things.map(t => t.name).sort() });
    expect(all(gone)).toEqual(all(held));
    expect(all(gone).people).toContain("Juniper Fallowmere");
    expect(all(gone)).toMatchObject({ places: expect.arrayContaining(["Loft Chapel"]) as unknown, things: ["Harvest Supper Walk"] });
    // The only service's name, sent as typed, isn't brought back as a name to keep in.
    expect(maskedNames([c], rules, [], [], ["Harvest Supper Walk"], [maskedNames([old], rules)]).things).toEqual([]);
  });

  it("another system's groups, forms and events are kept in too, but never the only service's name or a team's", () => {
    const own = b1Capture(), c = { ...own, labels: { ...own.labels, "group:G1": "Fallowmere Home Group", "form:F1": "Quillwork", "team:T1": "Quillwork", "event:E1": "Lantern Gathering", "group:G2": "Youth" } };
    const names = (asTyped: string[]) => maskedNames([], { sundayLeads: [], checkInAfterSundaysInARow: 3 }, [], [c], asTyped);
    const added = names([]).things.map(t => t.name).filter(n => /Fallowmere|Quillwork|Lantern|Youth$/u.test(n));
    expect(added.sort()).toEqual(["Fallowmere Home Group", "Lantern Gathering"]);
    expect(names(["Lantern Gathering"]).asTyped).toEqual(["Lantern Gathering"]);
    // It holds names, so no copy of it carries them.
    expect(JSON.stringify({ masked: names([]) })).toBe("{}");
  });

  it("never says on this church's page why a check of another church failed", async () => {
    const m = await mount(async () => of("PLA0000nov29"));
    await m.act(async () => { m.held.sys!.fail(new SystemReadFailure("b1", "key-refused", "CHU0000other")); });
    expect(m.held.sys!.problem).toBe("");
    await m.act(async () => { m.held.sys!.fail(new SystemReadFailure("b1", "key-refused", "CHU0000cedar")); });
    expect(m.held.sys!.problem).toMatch(/B1 Church no longer accepts the key Ozzie has/u);
    await m.unmount();
  });
});

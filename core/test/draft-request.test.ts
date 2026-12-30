import { describe, expect, it } from "vitest";
import { acceptModelReply, buildRewordRequest, fold, restoreDraft, templateDraft, type PlaceholderDraft } from "../src/draft-request.js";
import { buildSundayBrief } from "../src/sunday-brief.js";
import { nov22Capture, PEOPLE } from "../src/fictional-sunday.js";
import { heldMatches, thingMatches, thingNamed } from "../src/service-names.js";

const capture = nov22Capture();
const brief = buildSundayBrief(capture, { sundayLeads: [], checkInAfterSundaysInARow: 3 }, "2026-11-20T15:05:00Z");
const greeter = brief.findings[0]!;
const ctx = { finding: greeter, person_id: PEOPLE.riley };
const withRole = (name: string) => ({ ...ctx, finding: { ...greeter, position: { ...greeter.position!, name } } });
const wireOf = (r: { system: string; user: string }) => fold(r.system + "\n" + r.user);

// Rosters from the independent review's verified leak cases.
const hard: Record<string, string>[] = [
  { "1": "Mary-Kate Fictional" }, { "1": "Shannon O’Brien" }, { "1": "José Ñandú" }, { "1": "İlker Yılmaz" },
  { "1": "김민수" }, { "1": "王伟" }, { "1": "田中" }, { "1": "Sam Young", "2": "Jo Hall" }, { "1": "Maria de la Cruz" },
];

describe("placeholder boundary", () => {
  it("asks for someone without stating a count whether Greeter needs three people or one", () => {
    const interval = { ...greeter.position!.interval!, starts_at: "2026-11-22T09:00:00Z" };
    for (const remaining of [3, 1]) {
      const finding = { ...greeter, remaining, position: { ...greeter.position!, interval } };
      const draft = templateDraft({ ...ctx, finding, zone: "UTC" }, capture.names);
      expect(draft.text.split("\n\n")[1]).toBe("We still need someone for Greeter on Sunday, November 22 at 9:00 AM. Would you be able to help?");
    }
  });

  it("a request carries only placeholders, the role and the time — no roster name", () => {
    const req = buildRewordRequest(templateDraft(ctx, capture.names), "warmer", capture.names);
    for (const n of Object.values(capture.names).flatMap(n => n.split(" "))) expect(wireOf(req)).not.toContain(fold(n));
    expect(req.user).toContain("[Volunteer A]");
    expect(req.user).toContain("Greeter");
  });

  it("leader-typed text can never be sent, however it is shaped", () => {
    const forged = { text: "Hi Bob, can you help? [Volunteer A]", role: { sent: "Greeter", original: "Greeter" } } as PlaceholderDraft;
    expect(() => buildRewordRequest(forged, "shorter", capture.names)).toThrow(/Only Ozzie's own/);
    expect(() => buildRewordRequest(templateDraft(ctx, capture.names), "make it say hi to Bob" as never, capture.names)).toThrow(/offered rewording/);
  });

  it("a role that contains any roster name part is sent as [Role] and restored exactly", () => {
    for (const names of hard) {
      for (const part of Object.values(names).flatMap(n => n.split(/[\s-]+/))) {
        const role = `Setup ${part} Team`;
        const draft = templateDraft(withRole(role), names);
        expect(draft.role.sent).toBe("[Role]");
        const req = buildRewordRequest(draft, "casual", names);
        const word = new RegExp(`(?<!\\p{L})${fold(part)}(?!\\p{L})`, "u");
        expect(part.length >= 3 ? fold(req.user).includes(fold(part)) : word.test(fold(req.user))).toBe(false);
        expect(restoreDraft(draft, withRole(role), names, "Pat")).toContain(role);
      }
    }
    expect(templateDraft(withRole("Young Adults Hall Setup"), hard[7]!).role.sent).toBe("[Role]");
  });

  it("ordinary roles are not over-redacted", () => {
    expect(templateDraft(ctx, capture.names).role.sent).toBe("Greeter");
    for (const role of ["Room 12", "Parking Lot B", "Kids 4-5", "Grades 1, 2 & 3"]) expect(templateDraft(withRole(role), capture.names).role.sent, role).toBe(role);
  });

  it("a role that could read as contact details, or is too long for a note, is sent as [Role] and restored exactly", () => {
    // Ozzie managed refuses a reword with contact details (hosted review 2026-11-14, S5): "Rooms 101, 102 & 103" is nine
    // digits in short groups. A run of three digits, seven in all, or an @ (raw or NFKC) keeps the role on this Mac.
    for (const role of ["Rooms 101, 102 & 103", "Section 1100-1200", "Kids Grades 1, 2, 3, 4, 5, 6, 7", "Room １０１", "Help desk @ lobby", "Hall ﹫ east", "x".repeat(301)]) {
      const draft = templateDraft(withRole(role), capture.names);
      expect(draft.role.sent, role).toBe("[Role]");
      expect(buildRewordRequest(draft, "warmer", capture.names).user).not.toContain(role);
      expect(restoreDraft(draft, withRole(role), capture.names, "Pat")).toContain(role);
    }
  });

  it("a role that holds the name of a service Ozzie watches, or of someone only another check names, is sent as [Role] and restored exactly", () => {
    const held = { services: ["Sunday Morning", "Lantern Night"], people: { "99000001": "Juniper Fallowmere" } };
    for (const role of ["Lantern Night Host", "lantern night host", "Sunday Morning Usher", "Fallowmere Table Setup"]) {
      const draft = templateDraft(withRole(role), capture.names, held);
      const req = buildRewordRequest(draft, "warmer", capture.names, held);
      expect(req.user, role).not.toMatch(/Lantern|Sunday Morning|Fallowmere/iu);
      expect(req.user, role).toContain("We still need someone for [Role] on ");
      const reply = acceptModelReply("Hi [Volunteer A],\n\nCould you help as [Role]? No is a fine answer.\n\nThank you,\n[Your name]", draft, capture.names);
      expect(restoreDraft(reply, withRole(role), capture.names, "Pat")).toContain(`help as ${role}?`);
    }
    // The only service watched too, however Ozzie holds it (Codex review 3, H4), and one with a digit typed apart (H5).
    for (const [one, role] of [[{ services: ["Lantern Night"], people: {} }, "Lantern Night Host"], [{ services: [], asTyped: ["Lantern Night"], people: {} }, "Lantern Night Host"],
      [{ services: [], asTyped: ["C3 Worship"], people: {} }, "C-3 Worship Host"], [{ services: [], asTyped: ["C-3 Worship"], people: {} }, "C3 Worship Host"],
      // Beside one of only an emoji (Codex review 4, H3), or of only punctuation, which can't be found.
      [{ services: ["Lantern Night", "🎸"], people: {} }, "Lantern Night Host"], [{ services: ["Lantern Night", "—"], people: {} }, "Lantern Night Host"],
      // The emoji itself is a name too (Codex review 5, H4).
      [{ services: ["Lantern Night", "🎸"], people: {} }, "🎸 Host"], [{ services: ["🎸"], people: {} }, "Host 🎸"], [{ services: [], things: [{ id: "signup:1", name: "晨光 Worship", written: false }], people: {} }, "晨光 worship Host"],
      // Beside words every church uses (Codex review 6, H2): the service's name, and a group's.
      [{ services: ["🎸 Sunday"], people: {} }, "🎸 Sunday Host"], [{ services: [], things: [thingNamed("group:1", "🎸 Youth", new Set())!], people: {} }, "🎸 Youth Host"]] as const) {
      const draft = templateDraft(withRole(role), capture.names, one);
      expect(buildRewordRequest(draft, "warmer", capture.names, one).user).not.toMatch(/Lantern|Worship|🎸/u);
      expect(restoreDraft(draft, withRole(role), capture.names, "Pat")).toContain(role);
    }
    // None of its name in the role: the role goes as it is, as always.
    expect(templateDraft(ctx, capture.names, held).role.sent).toBe("Greeter");
  });

  it("a role holding the name of a room, or of another place or thing, that is only a number goes as [Role]; a question keeps its numbers (Codex review 7, #5)", () => {
    const group = thingNamed("group:1", "7", new Set());
    expect(group).not.toBeNull();
    for (const [one, role] of [[{ services: [], places: [{ name: "42" }], people: {} }, "Room 42 Host"], [{ services: [], places: [{ name: "#42" }], people: {} }, "Host, room 42"],
      [{ services: [], things: [group!], people: {} }, "Table 7 Lead"]] as const) {
      const draft = templateDraft(withRole(role), capture.names, one);
      expect(draft.role.sent, role).toBe("[Role]");
      expect(buildRewordRequest(draft, "warmer", capture.names, one).user, role).toContain("We still need someone for [Role] on ");
      expect(restoreDraft(draft, withRole(role), capture.names, "Pat")).toContain(role);
    }
    // Another number in the role, or the same digits inside a longer one, is no room's name.
    for (const role of ["Room 41 Host", "Room 4 Host", "Room 4-2 Host"]) expect(templateDraft(withRole(role), capture.names, { services: [], places: [{ name: "42" }], people: {} }).role.sent, role).toBe(role);
    // A note begun before Ozzie held the room is sent with [Role] too, but its date is no room's name.
    const early = templateDraft({ ...withRole("Room 22 Host"), sunday: "2026-11-22" }, capture.names);
    expect(buildRewordRequest(early, "warmer", capture.names, { services: [], places: [{ name: "22" }], people: {} }).user).toContain("We still need someone for [Role] on ");
    expect(buildRewordRequest(templateDraft(withRole("Greeter"), capture.names), "warmer", capture.names, { services: [], places: [{ name: "22" }], people: {} }).user).toContain("for Greeter on ");
    // A question is not changed for it: "2 people" stays as typed.
    expect(heldMatches("Do we need 2 more people?", ["2"])).toEqual([]);
    expect(thingMatches("Is Table 7 full?", [group!])).toEqual([]);
  });

  it("a note begun, or reworded, before Ozzie knew the service in its role's name is sent with [Role] from then on, and never with the name in other words", () => {
    const role = "Lantern Night Host", held = { services: ["Sunday Morning", "Lantern Night"], people: {} };
    const early = templateDraft(withRole(role), capture.names);
    expect(early.role.sent).toBe(role);
    const reply = acceptModelReply(`Hi [Volunteer A],\n\nCould you be our ${role}? A ${role} says hello.\n\nThank you,\n[Your name]`, early, capture.names);
    for (const draft of [early, reply]) {
      const req = buildRewordRequest(draft, "shorter", capture.names, held);
      expect(req.user).not.toMatch(/Lantern/iu);
      expect(req.user).toContain("[Role]");
      // The note on screen is what it was: only what is sent changes.
      expect(restoreDraft(draft, withRole(role), capture.names, "Pat")).toContain(role);
    }
    const other = acceptModelReply("Hi [Volunteer A],\n\nCould you help host on lantern night?\n\nThank you,\n[Your name]", early, capture.names);
    expect(() => buildRewordRequest(other, "shorter", capture.names, held)).toThrow("A name was present in the draft request, so nothing was sent.");
    // A service named by its time is no reason to refuse the note's own time.
    const timed = { services: ["9:30 AM", "11:00 AM"], people: {} };
    const usher = templateDraft({ ...withRole("9:30 AM Usher"), zone: "America/New_York" }, capture.names, timed);
    expect(buildRewordRequest(usher, "warmer", capture.names, timed).user).toContain("for [Role] on Sunday, November 22 at 9:30 AM.");
  });

  it("a role with a service name beside a digit is sent as [Role] (Codex review 8, #1)", () => {
    const one = { services: ["Lantern Night"], people: {} };
    for (const role of ["Lantern Night2 Host", "2Lantern Night Host", "Lantern Nightさん Host"]) {
      const draft = templateDraft(withRole(role), capture.names, one);
      expect(draft.role.sent, role).toBe("[Role]");
      expect(buildRewordRequest(draft, "warmer", capture.names, one).user, role).not.toMatch(/Lantern/iu);
      expect(restoreDraft(draft, withRole(role), capture.names, "Pat")).toContain(role);
    }
    // A service ending in a digit must not redact a role holding a longer number.
    expect(templateDraft(withRole("Service 21 Host"), capture.names, { services: ["Service 2"], people: {} }).role.sent).toBe("Service 21 Host");
  });

  it("replaces a newly held role in a previously reworded note regardless of case or spacing, and never resends a held number outside the note's own date (Codex review 8, #3)", () => {
    const role = "Room 42 Host", room42 = { services: [], places: [{ name: "42" }], people: {} };
    const early = templateDraft({ ...withRole(role), zone: "America/New_York" }, capture.names);
    expect(early.role.sent).toBe(role);
    // Reworded with changed capitalization or spacing before room 42 was learned.
    for (const wording of [
      "Hi [Volunteer A],\n\nCould you help as Room 42 host on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]",
      "Hi [Volunteer A],\n\nCould you help as room  42\nhost on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]",
    ]) {
      const reply = acceptModelReply(wording, early, capture.names);
      const req = buildRewordRequest(reply, "shorter", capture.names, room42);
      expect(req.user, wording).toContain("[Role]");
      expect(req.user, wording).not.toContain("42");
    }
    // If the earlier reply dropped part of the role or made it plural so [Role] cannot replace it safely, refuse.
    for (const bad of [
      "Hi [Volunteer A],\n\nCould you help in Room 42 on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]",
      "Hi [Volunteer A],\n\nCould you be one of our Room 42 hosts on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]",
    ]) {
      const reply = acceptModelReply(bad, early, capture.names);
      expect(() => buildRewordRequest(reply, "shorter", capture.names, room42), bad).toThrow("A name was present in the draft request, so nothing was sent.");
    }
    // When the held room number matches the note's own day of month (22): safe when only in the date, refused outside it.
    const room22 = { services: [], places: [{ name: "22" }], people: {} };
    const early22 = templateDraft({ ...withRole("Room 22 Host"), zone: "America/New_York" }, capture.names);
    const reworded22 = acceptModelReply("Hi [Volunteer A],\n\nCould you help as Room 22 host on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]", early22, capture.names);
    const req22 = buildRewordRequest(reworded22, "shorter", capture.names, room22);
    expect(req22.user).toContain("as [Role] on Sunday, November 22 at 9:30 AM");
    const leaked22 = acceptModelReply("Hi [Volunteer A],\n\nCould you cover Room 22 on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]", early22, capture.names);
    expect(() => buildRewordRequest(leaked22, "shorter", capture.names, room22)).toThrow("A name was present in the draft request, so nothing was sent.");
    // Sibling: a numeric thing (group "7") and a late-learned person in held.people.
    const group7 = { services: [], things: [thingNamed("group:1", "7", new Set())!], people: {} };
    const early7 = templateDraft({ ...withRole("Table 7 Lead"), zone: "America/New_York" }, capture.names);
    const reply7 = acceptModelReply("Hi [Volunteer A],\n\nCould you help at Table 7 on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]", early7, capture.names);
    expect(() => buildRewordRequest(reply7, "shorter", capture.names, group7)).toThrow("A name was present in the draft request, so nothing was sent.");
    const earlyPerson = templateDraft(withRole("Fallowmere Host"), capture.names);
    const replyPerson = acceptModelReply("Hi [Volunteer A],\n\nCould you help with Fallowmere on Sunday, November 22?\n\nThank you,\n[Your name]", earlyPerson, capture.names);
    expect(() => buildRewordRequest(replyPerson, "shorter", capture.names, { services: [], people: { "99000001": "Juniper Fallowmere" } })).toThrow("A name was present in the draft request, so nothing was sent.");
  });

  it("refuses a reworded note when a newly learned room, service, thing or person spans a line break, or when a held name holds the note's date or time (Codex review 9, H2)", () => {
    // Exact H2 reproduction: Copper Loft Host shortened to Copper\nLoft before room Copper Loft is learned.
    const copper = { services: [], places: [{ name: "Copper Loft" }], people: {} };
    const earlyRoom = templateDraft({ ...withRole("Copper Loft Host"), zone: "America/New_York" }, capture.names);
    const wrappedRoom = acceptModelReply("Hi [Volunteer A],\n\nCould you cover Copper\nLoft on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]", earlyRoom, capture.names);
    expect(() => buildRewordRequest(wrappedRoom, "warmer", capture.names, copper)).toThrow("A name was present in the draft request, so nothing was sent.");
    // Siblings across line breaks: watched service, signed service, thing, and short multi-word person.
    const svcHeld = { services: ["Lantern Night", "Weekend Service"], people: {} };
    const earlySvc = templateDraft({ ...withRole("Lantern Night Host"), zone: "America/New_York" }, capture.names);
    const wrappedSvc = acceptModelReply("Hi [Volunteer A],\n\nCould you help at Lantern\nNight on Sunday, November 22?\n\nThank you,\n[Your name]", earlySvc, capture.names);
    expect(() => buildRewordRequest(wrappedSvc, "warmer", capture.names, svcHeld)).toThrow("A name was present in the draft request, so nothing was sent.");
    const signedHeld = { services: ["🎸 Sunday", "Weekend Service"], people: {} };
    const earlySigned = templateDraft({ ...withRole("🎸 Sunday Host"), zone: "America/New_York" }, capture.names);
    const wrappedSigned = acceptModelReply("Hi [Volunteer A],\n\nCould you help at 🎸\nSunday on Sunday, November 22?\n\nThank you,\n[Your name]", earlySigned, capture.names);
    expect(() => buildRewordRequest(wrappedSigned, "warmer", capture.names, signedHeld)).toThrow("A name was present in the draft request, so nothing was sent.");
    const thingHeld = { services: [], things: [thingNamed("group:1", "Copper Loft", new Set())!], people: {} };
    expect(() => buildRewordRequest(wrappedRoom, "warmer", capture.names, thingHeld)).toThrow("A name was present in the draft request, so nothing was sent.");
    const shortPerson = { "99000002": "A B" };
    const earlyShort = templateDraft({ ...withRole("Greeter"), zone: "America/New_York" }, capture.names);
    const wrappedPerson = acceptModelReply("Hi [Volunteer A],\n\nCould you cover A\nB on Sunday, November 22?\n\nThank you,\n[Your name]", earlyShort, capture.names);
    expect(() => buildRewordRequest(wrappedPerson, "warmer", capture.names, { services: [], people: shortPerson })).toThrow("A name was present in the draft request, so nothing was sent.");
    expect(() => acceptModelReply("Hi [Volunteer A],\n\nCould you cover A\nB on Sunday?\n\nThank you,\n[Your name]", earlyShort, shortPerson)).toThrow(/mentioned a name/);
    // Held name that includes the note's own time or date ("9:30 Gathering", "November 22 Chapel") must be searched in the whole wording.
    const timedSvc = { services: ["9:30 Gathering", "Weekend Service"], people: {} };
    const earlyTimed = templateDraft({ ...withRole("9:30 Gathering Host"), zone: "America/New_York" }, capture.names);
    const shortTimed = acceptModelReply("Hi [Volunteer A],\n\nCould you help at 9:30 Gathering on Sunday, November 22?\n\nThank you,\n[Your name]", earlyTimed, capture.names);
    expect(() => buildRewordRequest(shortTimed, "warmer", capture.names, timedSvc)).toThrow("A name was present in the draft request, so nothing was sent.");
    const datedRoom = { services: [], places: [{ name: "November 22 Chapel" }], people: {} };
    const earlyDated = templateDraft({ ...withRole("November 22 Chapel Host"), zone: "America/New_York" }, capture.names);
    const shortDated = acceptModelReply("Hi [Volunteer A],\n\nCould you help in November 22 Chapel at 9:30 AM?\n\nThank you,\n[Your name]", earlyDated, capture.names);
    expect(() => buildRewordRequest(shortDated, "warmer", capture.names, datedRoom)).toThrow("A name was present in the draft request, so nothing was sent.");
    const timedThing = { services: [], things: [thingNamed("group:1", "9:30 Lantern", new Set())!], people: {} };
    const earlyThing = templateDraft({ ...withRole("9:30 Lantern Host"), zone: "America/New_York" }, capture.names);
    const shortThing = acceptModelReply("Hi [Volunteer A],\n\nCould you help at 9:30 Lantern on Sunday, November 22?\n\nThank you,\n[Your name]", earlyThing, capture.names);
    expect(() => buildRewordRequest(shortThing, "warmer", capture.names, timedThing)).toThrow("A name was present in the draft request, so nothing was sent.");
    // Only a name that is nothing but a number is excused inside the note's own date/time (including a number-only service).
    const numSvc = { services: ["22", "Weekend Service"], people: {} };
    const early22Svc = templateDraft({ ...withRole("Room 22 Host"), zone: "America/New_York" }, capture.names);
    const ok22Svc = acceptModelReply("Hi [Volunteer A],\n\nCould you help as Room 22 host on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]", early22Svc, capture.names);
    expect(buildRewordRequest(ok22Svc, "shorter", capture.names, numSvc).user).toContain("as [Role] on Sunday, November 22 at 9:30 AM");
    const bad22Svc = acceptModelReply("Hi [Volunteer A],\n\nCould you cover Room 22 on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]", early22Svc, capture.names);
    expect(() => buildRewordRequest(bad22Svc, "shorter", capture.names, numSvc)).toThrow("A name was present in the draft request, so nothing was sent.");
  });

  it("redacts a role holding a service name with a superscript, trademark or other NFKC character, fresh or late-learned (Codex review 10, #H1, #H2)", () => {
    for (const [service, role] of [
      ["Kids²", "Kids² Host"],
      ["Kids²", "Kids2 Host"],
      ["Kids²", "Kids 2 Host"],
      ["YTH™", "YTH™ Host"],
      ["YTH™", "YTH TM Host"],
      ["YTH™", "YTHTM Host"],
      ["YTH℠", "YTH℠ Host"],
      ["Kids₂", "Kids₂ Host"],
      ["½ Hour", "½ Hour Host"],
      ["① Youth", "① Youth Host"],
      ["Ⅳ Worship", "Ⅳ Worship Host"],
      ["ﬁre Night", "ﬁre Night Host"],
      ["5㎏", "5㎏ Host"],
      ["20℃", "20℃ Host"],
      ["Lantern…", "Lantern… Host"],
      ["Ｋｉｄｓ２", "Ｋｉｄｓ２ Host"],
    ] as const) {
      const held = { services: [service], people: {} };
      const fresh = templateDraft(withRole(role), capture.names, held);
      expect(fresh.role.sent, `fresh ${service} / ${role}`).toBe("[Role]");
      expect(buildRewordRequest(fresh, "warmer", capture.names, held).user, `fresh req ${service} / ${role}`).toContain("for [Role] on ");
      // Sibling: draft opened before the service was learned, then reworded once learned (replaceRole).
      const early = templateDraft(withRole(role), capture.names);
      expect(early.role.sent, `early ${role}`).toBe(role);
      const req = buildRewordRequest(early, "warmer", capture.names, held);
      expect(req.user, `late req ${service} / ${role}`).toContain("for [Role] on ");
      expect(req.user, `late no leak ${service} / ${role}`).not.toContain(role);
    }
  });

  it("always searches the whole wording of a note for held names while excusing only the template's own date and time (Codex review 10, #H3, #M3)", () => {
    // H3 exact repro: 9:30 Gathering watched, open role Gathering Host (does not match held), first rewording says 9:30 Gathering.
    const gathering = { services: ["9:30 Gathering", "Weekend Service"], people: {} };
    const freshGather = templateDraft({ ...withRole("Gathering Host"), zone: "America/New_York" }, capture.names, gathering);
    expect(freshGather.role.sent).toBe("Gathering Host");
    expect(buildRewordRequest(freshGather, "warmer", capture.names, gathering).user).toContain("for Gathering Host on Sunday, November 22 at 9:30 AM.");
    for (const wording of [
      "Hi [Volunteer A],\n\nCould you host the 9:30 Gathering on Sunday?\n\nThank you,\n[Your name]",
      "Hi [Volunteer A],\n\nCould you host the 9:30\nGathering on Sunday?\n\nThank you,\n[Your name]",
    ]) {
      const reworded = acceptModelReply(wording, freshGather, capture.names);
      expect(() => buildRewordRequest(reworded, "shorter", capture.names, gathering), wording).toThrow("A name was present in the draft request, so nothing was sent.");
    }
    // H3 sibling: service name with more words right beside the template's own date/time ("on Sunday, November 22 at 9:30 AM Gathering").
    const amGather = { services: ["9:30 AM Gathering", "Weekend Service"], people: {} };
    const freshAmGather = templateDraft({ ...withRole("Gathering Host"), zone: "America/New_York" }, capture.names, amGather);
    const beside = acceptModelReply("Hi [Volunteer A],\n\nCould you help on Sunday, November 22 at 9:30 AM Gathering?\n\nThank you,\n[Your name]", freshAmGather, capture.names);
    expect(() => buildRewordRequest(beside, "shorter", capture.names, amGather)).toThrow("A name was present in the draft request, so nothing was sent.");
    // H3 sibling: room or thing introduced in a rewording when the role was already [Role] or unrelated.
    const copper = { services: [], places: [{ name: "Copper Loft" }], people: {} };
    const greeterDraft = templateDraft({ ...withRole("Greeter"), zone: "America/New_York" }, capture.names, copper);
    const withRoom = acceptModelReply("Hi [Volunteer A],\n\nCould you greet in Copper Loft on Sunday, November 22 at 9:30 AM?\n\nThank you,\n[Your name]", greeterDraft, capture.names);
    expect(() => buildRewordRequest(withRoom, "shorter", capture.names, copper)).toThrow("A name was present in the draft request, so nothing was sent.");
    // M3 exact repro: service named "9:30 AM" scheduled for 9:30 AM; Copper Loft Host opened before Copper Loft room is read, then reworded after learning Copper Loft.
    const beforeRoom = { services: ["9:30 AM"], places: [], people: {} };
    const afterRoom = { services: ["9:30 AM"], places: [{ name: "Copper Loft" }], people: {} };
    const olderDraft = templateDraft({ ...withRole("Copper Loft Host"), zone: "America/New_York" }, capture.names, beforeRoom);
    const freshDraft = templateDraft({ ...withRole("Copper Loft Host"), zone: "America/New_York" }, capture.names, afterRoom);
    expect(olderDraft.role.sent).toBe("Copper Loft Host");
    expect(freshDraft.role.sent).toBe("[Role]");
    const olderReq = buildRewordRequest(olderDraft, "warmer", capture.names, afterRoom);
    const freshReq = buildRewordRequest(freshDraft, "warmer", capture.names, afterRoom);
    expect(olderReq.user).toBe(freshReq.user);
    expect(olderReq.user).toContain("for [Role] on Sunday, November 22 at 9:30 AM.");
    // A service named only by its day or time may be sent (owner decision 2026-12-26): however the AI words the note's time, it can be reworded again.
    const timed = { services: ["9:30 AM", "11:00 AM", "Sunday", "Sunday 9:30 AM"], places: [{ name: "Copper Loft" }, { name: "22" }], people: {} };
    for (const own of ["at 9:30 AM on Sunday, November 22", "at the 9:30 AM on Nov 22", "this Sunday the 22nd at 9:30am", "on 22 November, 9:30 a.m.", "Sunday at 9:30 AM"]) {
      const reworded = acceptModelReply(`Hi [Volunteer A],\n\nCould you serve ${own}?\n\nThank you,\n[Your name]`, freshDraft, capture.names);
      expect(buildRewordRequest(reworded, "shorter", capture.names, timed).user, own).toContain(own);
    }
    // The room "22" anywhere else, or more of a service's name beside the time, still stops it.
    for (const [elsewhere, held] of [["in 22 on Sunday, November 22 at 9:30 AM", timed], ["at the 9:30 AM Gathering", amGather], ["at 9:30 am\ngathering on Nov 22", amGather]] as const) {
      const reworded = acceptModelReply(`Hi [Volunteer A],\n\nCould you serve ${elsewhere}?\n\nThank you,\n[Your name]`, freshDraft, capture.names);
      expect(() => buildRewordRequest(reworded, "shorter", capture.names, held), elsewhere).toThrow("A name was present in the draft request, so nothing was sent.");
    }
  });

  it("catches a month- or weekday-named room, follow-up, form, signup, event or group in roles and reworded notes (Codex review 11, #H3)", () => {
    // Exact H3 repro: Calendar room "October", November service with open role "October Host", Warmer never sends "October Host".
    const octRoom = { services: [], places: [{ name: "October" }], people: {} };
    const octDraft = templateDraft({ ...withRole("October Host"), zone: "America/New_York" }, capture.names, octRoom);
    expect(octDraft.role.sent).toBe("[Role]");
    const octReq = buildRewordRequest(octDraft, "warmer", capture.names, octRoom);
    expect(octReq.user).toContain("for [Role] on ");
    expect(octReq.user).not.toMatch(/October/iu);
    // Lowercase role and late-learned room in a previously opened or reworded note.
    expect(templateDraft({ ...withRole("october host"), zone: "America/New_York" }, capture.names, octRoom).role.sent).toBe("[Role]");
    const earlyOct = templateDraft({ ...withRole("October Host"), zone: "America/New_York" }, capture.names);
    expect(buildRewordRequest(earlyOct, "warmer", capture.names, octRoom).user).not.toMatch(/October/iu);
    const leakedOct = acceptModelReply("Hi [Volunteer A],\n\nCould you help in October on Sunday, November 22?\n\nThank you,\n[Your name]", earlyOct, capture.names);
    expect(() => buildRewordRequest(leakedOct, "shorter", capture.names, octRoom)).toThrow("A name was present in the draft request, so nothing was sent.");
    const leakedLower = acceptModelReply("Hi [Volunteer A],\n\nCould you help in october on Sunday, November 22?\n\nThank you,\n[Your name]", earlyOct, capture.names);
    expect(() => buildRewordRequest(leakedLower, "shorter", capture.names, octRoom)).toThrow("A name was present in the draft request, so nothing was sent.");
    // Siblings: follow-up (places), form, signup, event and group (things) named by a month or weekday.
    for (const [label, held, role, leaked] of [
      ["workflow Wednesday", { services: [], places: [{ name: "Wednesday" }], people: {} }, "Wednesday Host", "Could you cover Wednesday on 11/22?"],
      ["form October", { services: [], things: [thingNamed("form:1", "October", new Set())!], people: {} }, "October Host", "Could you cover October on 11/22?"],
      ["signup April", { services: [], things: [thingNamed("signup:1", "April", new Set())!], people: {} }, "April Host", "Could you cover April on 11/22?"],
      ["event November", { services: [], things: [thingNamed("checkins_event:1", "November", new Set())!], people: {} }, "November Host", "Could you cover November on 11/22?"],
      ["group Sunday", { services: [], things: [thingNamed("group:1", "Sunday", new Set())!], people: {} }, "Sunday Host", "Could you cover Sunday on November 25?"],
    ] as const) {
      const base = label === "group Sunday"
        ? { ...withRole(role), finding: { ...greeter, position: { ...greeter.position!, name: role, interval: null } }, sunday: "2026-11-25" }
        : { ...withRole(role), zone: "America/New_York" };
      const fresh = templateDraft(base, capture.names, held);
      expect(fresh.role.sent, label).toBe("[Role]");
      const early = templateDraft({ ...base, finding: { ...base.finding, position: { ...base.finding.position!, name: "Greeter" } } }, capture.names, held);
      const reply = acceptModelReply(`Hi [Volunteer A],\n\n${leaked}\n\nThank you,\n[Your name]`, early, capture.names);
      expect(() => buildRewordRequest(reply, "shorter", capture.names, held), label).toThrow("A name was present in the draft request, so nothing was sent.");
    }
  });

  it("refuses a reworded note carrying a time-plus-unspaced-script or signed service name (Codex review 11, #H4)", () => {
    // Exact H4 repro: watch "9:30 AM 晨光" and another service, open role "晨光 Host", accepted wording says "9:30 AM 晨光", Shorter refuses.
    for (const [svc, role, replyLine] of [
      ["9:30 AM 晨光", "晨光 Host", "Could you host the 9:30 AM 晨光?"],
      ["9:30 AM あさ", "あさ Host", "Could you host the 9:30 AM あさ?"],
      ["9:30 AM 아침", "아침 Host", "Could you host the 9:30 AM 아침?"],
      ["9:30 AM เช้า", "เช้า Host", "Could you host the 9:30 AM เช้า?"],
      ["9:30 \u0410\u041c", "Greeter", "Could you serve at 9:30 \u0410\u041c?"],
      ["9:30 AM ❶", "Greeter", "Could you serve at 9:30 AM ❶?"],
      ["9:30 AM X", "Greeter", "Could you serve at 9:30 AM X?"],
      ["9:30 AM 🎸", "Greeter", "Could you serve at 9:30 AM 🎸?"],
      ["Sunday +", "Greeter", "Could you serve at Sunday +?"],
      ["❶", "Greeter", "Could you serve at ❶?"],
      ["❶ Sunday", "Greeter", "Could you serve at ❶ Sunday?"],
    ] as const) {
      const held = { services: [svc, "Weekend Worship"], people: {} };
      const draft = templateDraft({ ...withRole(role), zone: "America/New_York" }, capture.names, held);
      const reply = acceptModelReply(`Hi [Volunteer A],\n\n${replyLine}\n\nThank you,\n[Your name]`, draft, capture.names);
      expect(() => buildRewordRequest(reply, "shorter", capture.names, held), svc).toThrow("A name was present in the draft request, so nothing was sent.");
    }
  });

  it("excuses every ordinary spelling of the note's own date and time only where it stands alone (Codex review 11, #M4)", () => {
    // Rooms "22", "11", "9", "November", "November 22 Chapel", "Sunday", "11/22 Chapel" tested against every spelling.
    const rooms = {
      services: [],
      places: [{ name: "22" }, { name: "11" }, { name: "9" }, { name: "November" }, { name: "November 22 Chapel" }, { name: "Sunday" }, { name: "11/22 Chapel" }],
      people: {},
    };
    const draft930 = templateDraft({ ...withRole("Greeter"), zone: "America/New_York" }, capture.names, rooms);
    expect(buildRewordRequest(draft930, "shorter", capture.names, rooms).user).toContain("Sunday, November 22 at 9:30 AM");
    for (const spelling of [
      "11/22", "11/22/26", "11/22/2026", "11-22", "2026-11-22",
      "22 Nov", "Nov. 22nd, 2026", "the 22nd", "Sunday",
      "9:30", "9:30am", "9:30 a.m.", "09:30", "9.30",
    ]) {
      const reply = acceptModelReply(`Hi [Volunteer A],\n\nCould you greet on ${spelling}?\n\nThank you,\n[Your name]`, draft930, capture.names);
      expect(buildRewordRequest(reply, "warmer", capture.names, rooms).user, spelling).toContain(spelling);
    }
    // "9 AM" on the hour (9:00 AM service) is excused; for a 9:30 AM service it is NOT excused.
    const onHourFinding = { ...greeter, position: { ...greeter.position!, interval: { ...greeter.position!.interval!, starts_at: "2026-11-22T14:00:00Z" } } };
    const draft900 = templateDraft({ ...ctx, finding: onHourFinding, zone: "America/New_York" }, capture.names, rooms);
    for (const hourSpelling of ["9 AM", "9am", "9 a.m.", "09:00", "9:00", "9.00"]) {
      const reply = acceptModelReply(`Hi [Volunteer A],\n\nCould you greet at ${hourSpelling}?\n\nThank you,\n[Your name]`, draft900, capture.names);
      expect(buildRewordRequest(reply, "warmer", capture.names, rooms).user, hourSpelling).toContain(hourSpelling);
    }
    const notOnHour = acceptModelReply("Hi [Volunteer A],\n\nCould you greet at 9 AM?\n\nThank you,\n[Your name]", draft930, capture.names);
    expect(() => buildRewordRequest(notOnHour, "warmer", capture.names, rooms)).toThrow("A name was present in the draft request, so nothing was sent.");
    // Untimed draft (only sunday: "2026-11-22") excuses date spellings with the plan's own year, never a clock time.
    const untimedFinding = { ...greeter, position: { ...greeter.position!, interval: null } };
    const draftUntimed = templateDraft({ ...ctx, finding: untimedFinding, sunday: "2026-11-22" }, capture.names, rooms);
    for (const ok of ["11/22", "11/22/26", "11/22/2026", "2026-11-22", "Nov. 22nd, 2026", "Sunday"]) {
      const reply = acceptModelReply(`Hi [Volunteer A],\n\nCould you greet on ${ok}?\n\nThank you,\n[Your name]`, draftUntimed, capture.names);
      expect(buildRewordRequest(reply, "warmer", capture.names, rooms).user, `untimed ${ok}`).toContain(ok);
    }
    const inventedTime = acceptModelReply("Hi [Volunteer A],\n\nCould you greet at 9:30?\n\nThank you,\n[Your name]", draftUntimed, capture.names);
    expect(() => buildRewordRequest(inventedTime, "warmer", capture.names, rooms)).toThrow("A name was present in the draft request, so nothing was sent.");
    // Refused when part of a room name, standing outside a date/time, wrong year, wrong meridiem, or month alone.
    for (const bad of [
      "Could you greet in 11/22 Chapel?",
      "Could you greet in November 22 Chapel?",
      "Could you greet in Room 22 on 11/22?",
      "Could you greet in Room 11 on 11/22?",
      "Could you greet in Room 9 at 9:30?",
      "Could you greet in November on 11/22?",
      "Could you greet on 11/22/25?",
      "Could you greet on 11/22/2025?",
      "Could you greet on 2025-11-22?",
      "Could you greet on Nov. 22nd, 2025?",
      "Could you greet at 9:30 PM?",
    ]) {
      const reply = acceptModelReply(`Hi [Volunteer A],\n\n${bad}\n\nThank you,\n[Your name]`, draft930, capture.names);
      expect(() => buildRewordRequest(reply, "warmer", capture.names, rooms), bad).toThrow("A name was present in the draft request, so nothing was sent.");
    }
  });

  it("excuses the note's own date as a run of its own parts in any order, while refusing leaks outside it (Codex review 12, #L1)", () => {
    // Exact L1 repro: Calendar room "November" and opening on Sunday, November 22; "Sunday, November the 22nd" -> Shorter succeeds.
    const rooms = {
      services: [],
      places: [{ name: "November" }, { name: "22" }, { name: "Sunday" }, { name: "2026" }, { name: "November 22 Chapel" }, { name: "May" }, { name: "September" }],
      people: {},
    };
    const draft = templateDraft({ ...withRole("Greeter"), zone: "America/New_York" }, capture.names, rooms);
    for (const spelling of [
      "November the 22nd",
      "the 22nd of November",
      "Sunday the 22nd of November",
      "Sunday, November the 22nd, 2026",
      "Nov the 22nd",
      "Nov. the 22nd",
      "on Sunday, the 22nd of November, 2026",
      "Sun, Nov the 22nd",
      "2026, November the 22nd",
      "November 22nd, Sunday, 2026",
      "22nd of November",
      "on November the 22nd of 2026",
    ]) {
      const reply = acceptModelReply(`Hi [Volunteer A],\n\nCould you greet on ${spelling}?\n\nThank you,\n[Your name]`, draft, capture.names);
      expect(buildRewordRequest(reply, "shorter", capture.names, rooms).user, spelling).toContain(spelling);
    }
    // Untimed draft excuses the same runs for its own date, and another month (May / Sept.) works too.
    const untimed = templateDraft({ ...ctx, finding: { ...greeter, position: { ...greeter.position!, interval: null } }, sunday: "2026-11-22" }, capture.names, rooms);
    for (const spelling of ["November the 22nd", "the 22nd of November", "Sunday, November the 22nd, 2026"]) {
      const reply = acceptModelReply(`Hi [Volunteer A],\n\nCould you greet on ${spelling}?\n\nThank you,\n[Your name]`, untimed, capture.names);
      expect(buildRewordRequest(reply, "shorter", capture.names, rooms).user, `untimed ${spelling}`).toContain(spelling);
    }
    const septDraft = templateDraft({ ...ctx, finding: { ...greeter, position: { ...greeter.position!, interval: null } }, sunday: "2026-09-09" }, capture.names, rooms);
    for (const spelling of ["September the 9th", "the 9th of Sept.", "Wednesday, Sept. the 9th, 2026"]) {
      const reply = acceptModelReply(`Hi [Volunteer A],\n\nCould you greet on ${spelling}?\n\nThank you,\n[Your name]`, septDraft, capture.names);
      expect(buildRewordRequest(reply, "shorter", capture.names, rooms).user, `sept ${spelling}`).toContain(spelling);
    }
    // Refused: anything else ends the run; month alone, bare day outside month, repeated parts, wrong year, or a room holding the date.
    for (const bad of [
      "Could you greet in November on 11/22?",
      "Could you greet on Sunday, November?",
      "Could you greet in Room 22 on November 22?",
      "Could you greet in Room 22, Sunday?",
      "Could you greet in November, November 22?",
      "Could you greet in Room 22, the 22nd?",
      "Could you greet on Sunday, November the 22nd, 2025?",
      "Could you greet on 2025, November the 22nd?",
      "Could you greet in November of 2026?",
      "Could you greet in Room 2026 on November 22?",
      "Could you greet in November 22 Chapel?",
    ]) {
      const reply = acceptModelReply(`Hi [Volunteer A],\n\n${bad}\n\nThank you,\n[Your name]`, draft, capture.names);
      expect(() => buildRewordRequest(reply, "shorter", capture.names, rooms), bad).toThrow("A name was present in the draft request, so nothing was sent.");
    }
  });

  it("redacts roles and refuses notes holding a form or signup whose signs make it a name (Codex review 13, #H1)", () => {
    for (const [name, role, line] of [
      ["Sunday +", "Sunday + Host", "Could you help with Sunday + next week?"],
      ["#42", "#42 Host", "Could you help with #42 next week?"],
      ["#42", "Room 42 Host", "Could you help in Room 42 next week?"],
      ["Worship +", "Worship + Host", "Could you help with Worship + next week?"],
      ["Sunday # 22", "Sunday # 22 Host", "Could you help with Sunday # 22 next week?"],
    ] as const) {
      const th = thingNamed("form:1", name, new Set());
      expect(th, name).not.toBeNull();
      const held = { services: [], things: [th!], people: {} };
      const draft = templateDraft({ ...withRole(role), zone: "America/New_York" }, capture.names, held);
      expect(draft.role.sent, `role ${name}`).toBe("[Role]");
      expect(buildRewordRequest(draft, "warmer", capture.names, held).user, `req ${name}`).toContain("We still need someone for [Role] on ");
      const plain = templateDraft({ ...withRole("Greeter"), zone: "America/New_York" }, capture.names, held);
      const reply = acceptModelReply(`Hi [Volunteer A],\n\n${line}\n\nThank you,\n[Your name]`, plain, capture.names);
      expect(() => buildRewordRequest(reply, "shorter", capture.names, held), `note ${name}`).toThrow("A name was present in the draft request, so nothing was sent.");
    }
  });

  it("never excuses an adjacent room number beside the service date, duplicate date parts, or ambiguous room-date phrasing (Codex review 13, #H3)", () => {
    const rooms = {
      services: [],
      places: [{ name: "22" }, { name: "November" }, { name: "Sunday" }, { name: "2026" }, { name: "11/22" }, { name: "9:30" }],
      people: {},
    };
    // Exact H3 repro: Room Twenty-Two Host -> Warmer returns "Room 22, Sunday, November the 22nd?" -> Shorter refuses.
    const hostDraft = templateDraft({ ...withRole("Room Twenty-Two Host"), zone: "America/New_York" }, capture.names, rooms);
    expect(hostDraft.role.sent).toBe("Room Twenty-Two Host");
    const h3Reply = acceptModelReply("Hi [Volunteer A],\n\nCould you host in Room 22, Sunday, November the 22nd?\n\nThank you,\n[Your name]", hostDraft, capture.names);
    expect(() => buildRewordRequest(h3Reply, "shorter", capture.names, rooms)).toThrow("A name was present in the draft request, so nothing was sent.");
    // Siblings: comma-split day/month, duplicate parts, bare leading day/year after room/in/noun, room before numeric date/time.
    for (const bad of [
      "Could you host in Room 22, November the 22nd?",
      "Could you host in Room 22, November 22?",
      "Could you host in Room 22 November?",
      "Could you host in Room 22, November?",
      "Could you host in Room 22 November the 22nd?",
      "Could you host in Room 22, 22 November?",
      "Could you host in Room 22, the 22nd of November?",
      "Could you host in Room 22, November, Sunday the 22nd?",
      "Could you host in 22, Sunday, November the 22nd?",
      "Could you host in 22 November 22?",
      "Could you host in 22, 22 November?",
      "Could you host on November 22, 22?",
      "Could you host on Sunday, November 22, the 22nd?",
      "Could you host in Room 2026, November the 22nd?",
      "Could you host in Room 22, 2026, November the 22nd?",
      "Could you host in Room 22, Sun, Nov 22?",
      "Could you host in Room 22, Sunday the 22nd?",
      "Could you host in Cabin 22 November?",
      "Could you host in #22 November?",
      "Could you host in 22 November?",
      "Could you host at 22 November?",
      "Could you host in November 22, November?",
      "Could you host in Sunday, Sunday, November 22?",
      "Could you host in Room Sunday, November 22?",
      "Could you host in Room November 22?",
      "Could you host in Room 11/22?",
      "Could you host in Room 9:30?",
      "Could you host on 22, November?",
      "Could you host on Sunday, November, 22?",
    ]) {
      const reply = acceptModelReply(`Hi [Volunteer A],\n\n${bad}\n\nThank you,\n[Your name]`, hostDraft, capture.names);
      expect(() => buildRewordRequest(reply, "shorter", capture.names, rooms), bad).toThrow("A name was present in the draft request, so nothing was sent.");
    }
    // Genuine written dates still pass cleanly.
    for (const good of [
      "Could you host on 22 November?",
      "Could you host on the 22nd of November?",
      "Could you host on November 22?",
      "Could you host on November the 22nd?",
      "Could you host on Sunday, November the 22nd, 2026?",
      "Could you host on November, Sunday the 22nd?",
      "Could you host on November, Sunday the 22nd, 2026?",
      "Could you host on Sunday, 22 November?",
      "Could you host on Sunday, 22nd of November?",
    ]) {
      const reply = acceptModelReply(`Hi [Volunteer A],\n\n${good}\n\nThank you,\n[Your name]`, hostDraft, capture.names);
      expect(buildRewordRequest(reply, "shorter", capture.names, rooms).user, good).toContain(good);
    }
  });

  it("never says this week or this Sunday: it names the service's own date, whenever it is", () => {
    const text = templateDraft(ctx, capture.names).text;
    expect(text).toContain(`for Greeter on ${new Date(greeter.position!.interval!.starts_at).toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}.`);
    expect(text).toContain("Would you be able to help?");
    // No service time read: the service's own date when it's known, on whatever day it is, otherwise the next service.
    const untimed = { ...ctx, finding: { ...greeter, position: { ...greeter.position!, interval: null } } };
    expect(templateDraft({ ...untimed, sunday: "2026-11-29" }, capture.names).text).toContain("for Greeter on Sunday, November 29.");
    expect(templateDraft({ ...untimed, sunday: "2026-11-25" }, capture.names).text).toContain("for Greeter on Wednesday, November 25.");
    expect(templateDraft(untimed, capture.names).text).toContain("for Greeter at the next service.");
    for (const draft of [text, templateDraft(untimed, capture.names).text, templateDraft({ ...untimed, sunday: "2026-11-29" }, capture.names).text]) {
      expect(draft).not.toMatch(/this week|this Sunday/u);
    }
    // Decision 18: a Wednesday service, or one whose date isn't known, is never called Sunday.
    const unplaced = { ...greeter };
    delete unplaced.position;
    for (const draft of [templateDraft(untimed, capture.names).text, templateDraft({ ...untimed, sunday: "2026-11-25" }, capture.names).text,
      templateDraft({ ...untimed, finding: unplaced }, capture.names).text]) expect(draft).not.toMatch(/Sunday/u);
    // The date is no name and no placeholder: it goes for rewording like the time does.
    expect(buildRewordRequest(templateDraft({ ...untimed, sunday: "2026-11-29" }, capture.names), "warmer", capture.names).user).toContain("Sunday, November 29");
  });

  it("restores only its own three labels, using the trimmed first name", () => {
    const names = { [PEOPLE.riley]: "  Riley Fictional " };
    const out = restoreDraft(templateDraft(ctx, names), ctx, names, "Pat");
    expect(out.startsWith("Hi Riley,")).toBe(true);
    expect(out.endsWith("Thank you,\nPat")).toBe(true);
  });
});

describe("checking a model reply before it is shown", () => {
  const prev = () => templateDraft(ctx, capture.names);
  const ok = "Hi [Volunteer A]! We're one short for Greeter this Sunday. Could you help? No worries if not.\n\n[Your name]";
  it("accepts a reply that adds [Role] and restores it to the role name", () => {
    const reply = "Hi [Volunteer A], could you help as [Role] this Sunday? No pressure.\n\n[Your name]";
    expect(restoreDraft(acceptModelReply(reply, prev(), capture.names), ctx, capture.names, "Pat")).toContain("help as Greeter this Sunday");
  });
  it("accepts service times like 9:30 that look like chapter:verse", () => {
    const reply = "Hi [Volunteer A], we need one more Greeter on Sunday, November 22 at 9:30 AM. Could you help? No pressure.\n\n[Your name]";
    expect(() => acceptModelReply(reply, prev(), capture.names)).not.toThrow();
  });
  it("accepts a plain reworded note", () => {
    expect(restoreDraft(acceptModelReply(ok, prev(), capture.names), ctx, capture.names, "Pat")).toContain("Hi Riley!");
  });
  it.each([
    ["religious content", ok + " Praying for you!"],
    ["a verse reference", ok + " (John 3:16)"],
    ["a numbered-book reference", ok + " See 1 Cor 13:4."],
    ["a blessing", ok + " Blessings!"],
    ["a new placeholder", ok.replace("Could you help?", "[Person B] can't come. Could you help?")],
    ["a lost recipient", ok.replace("[Volunteer A]", "friend")],
    ["a label joined to letters", ok.replace("No worries if not.", "[Your name]-s note: no worries.")],
    ["a roster name", ok.replace("No worries", "Avery says no worries")],
    ["a name spelled with separators", ok.replace("No worries", "R.i.l.e.y and A v e r y say no worries")],
  ])("rejects %s", (_label, reply) => {
    expect(() => acceptModelReply(reply, prev(), capture.names)).toThrow(/current draft is unchanged/);
  });

});

describe("a service named only by a day, date or time, in a role's name and in a note (Codex review 14, #2)", () => {
  it("keeps a service named only by a day, date or time out of roles and reworded notes, the note's own date and time apart (Codex review 14, #2)", () => {
    const untimed = (name: string) => ({ finding: { ...greeter, position: { ...greeter.position!, name, interval: null } }, person_id: ctx.person_id, sunday: "2026-11-25" });
    const REFUSED = "A name was present in the draft request, so nothing was sent.";
    const note = (line: string) => `Hi [Volunteer A],\n\n${line}\n\nThank you,\n[Your name]`;
    // Exact repro: "Sunday" and a Wednesday service watched; on the Wednesday plan, "Sunday Host", Warmer. The only service watched (`asTyped`) is no different.
    for (const held of [{ services: ["Sunday", "Wednesday Night"], people: {} }, { services: [], asTyped: ["Sunday"], people: {} }]) {
      for (const role of ["Sunday Host", "sunday host", "Host (Sunday)", "SUNDAY HOST", "Sundays Host", "Host - Sunday's", "S u n d a y Host"]) {
        const draft = templateDraft(untimed(role), capture.names, held);
        expect(draft.role.sent, role).toBe("[Role]");
        expect(buildRewordRequest(draft, "warmer", capture.names, held).user, role).not.toMatch(/s\s?u\s?n\s?d\s?a\s?y/iu);
        // A note begun before Ozzie knew the service.
        const early = templateDraft(untimed(role), capture.names);
        expect(buildRewordRequest(early, "warmer", capture.names, held).user, `early ${role}`).not.toMatch(/s\s?u\s?n\s?d\s?a\s?y/iu);
      }
      const reply = acceptModelReply(note("Could you help at Sunday this week?"), templateDraft(untimed("Greeter"), capture.names, held), capture.names);
      expect(() => buildRewordRequest(reply, "shorter", capture.names, held)).toThrow(REFUSED);
    }
    // Every other day, date, time or number a service is called by, in a role and in a note's own words.
    for (const name of ["Sundays", "October", "9:30 AM", "11:00 AM", "9 AM", "Nov 29, 2026", "November 29", "11/29", "Saturday & Sunday", "7", "22", "101", "1st and 3rd Sundays", "35-49", "5-6"]) {
      const held = { services: [], asTyped: [name], people: {} };
      for (const role of [`${name} Host`, `${name.toLowerCase()} host`]) expect(templateDraft(untimed(role), capture.names, held).role.sent, role).toBe("[Role]");
      for (const typed of [name, name.toLowerCase()]) {
        const reply = acceptModelReply(note(`Could you help with ${typed} soon?`), templateDraft(untimed("Greeter"), capture.names, held), capture.names);
        expect(() => buildRewordRequest(reply, "shorter", capture.names, held), typed).toThrow(REFUSED);
      }
    }
  });

  it("still rewords a note twice at a church whose services are called by the note's own day, date and time (Codex review 14, #2)", () => {
    const held = { services: ["Sunday", "9:30 AM", "11:00 AM", "Sunday 9:30 AM", "Sunday at 9:30 AM", "Nov 22, 2026", "November"], people: {} };
    const first = templateDraft({ ...withRole("Greeter"), zone: "America/New_York" }, capture.names, held);
    expect(first.role.sent).toBe("Greeter");
    expect(buildRewordRequest(first, "warmer", capture.names, held).user).toContain("for Greeter on Sunday, November 22 at 9:30 AM.");
    for (const own of ["on Sunday, November 22 at 9:30 AM", "this Sunday at 9:30 AM", "Sunday, 9:30 AM", "at 9:30 AM, Sunday, Nov 22, 2026", "on Nov. 22, 2026 (9:30 AM)"]) {
      const warmer = acceptModelReply(`Hi [Volunteer A],\n\nCould you greet ${own}?\n\nThank you,\n[Your name]`, first, capture.names);
      expect(buildRewordRequest(warmer, "shorter", capture.names, held).user, own).toContain(own);
    }
    for (const other of ["at 11:00 AM on Sunday", "on Sunday, November 22 at 9:30 AM, or Sunday 11:00 AM", "in November"]) {
      const warmer = acceptModelReply(`Hi [Volunteer A],\n\nCould you greet ${other}?\n\nThank you,\n[Your name]`, first, capture.names);
      expect(() => buildRewordRequest(warmer, "shorter", capture.names, held), other).toThrow("A name was present in the draft request, so nothing was sent.");
    }
  });
});

describe("a role named only by days, dates, times or numbers (owner decision 2026-12-27)", () => {
  it("goes as [Role] in its own note, and any other role's name goes as before (Codex review 15, #1)", () => {
    const sent = (name: string) => templateDraft(withRole(name), {}).role.sent;
    for (const name of ["7", "22", "Sunday", "November 22", "9:30 AM", "Mon-Fri", "Sunday & Wednesday", "6pm-8pm", "9:30 and 11", "1st and 3rd Sundays", "35-49"]) expect(sent(name), name).toBe("[Role]");
    for (const name of ["Greeter", "Room 7 Host", "Sunday Host", "C3"]) expect(sent(name), name).toBe(name);
  });
  it("goes as [Role] however its days and times are written and joined, and the note is still reworded (Codex review 16, #4)", () => {
    const sent = (name: string) => buildRewordRequest(templateDraft(withRole(name), {}), "warmer", {}).user;
    for (const name of ["Monday through Friday", "Monday thru Friday", "6 p.m.-8 p.m.", "6 P.M. \u2013 8 P.M.", "6 p.m. to 8 p.m.", "noon to 2", "Noon - 2 PM", "9 until noon", "from 9 to 11", "9 o'clock", "9 o\u2019clock and 11 o\u2019clock", "Sunday at 9:30 a.m.",
      "Sunday or Wednesday", "Sundays, Wednesdays, and Fridays", "Every Sunday", "Sunday Morning", "Sunday mornings", "Sunday AM/PM", "Weekdays", "Weekends 9-5", "First Sunday", "1st & 3rd Sundays of the month", "nine to eleven", "Monday thro\u2019 Friday", "Mon/Wed/Fri", "M-F", "MWF",
      "T/Th", "5p-7p", "9:30a", "9h30", "Midnight", "Nov 22nd through the 24th", "between 9 and 11", "half past nine", "Quarter to 9", "nine thirty", "after 9", "Sundays only", "Weeknights", "30 min", "Week 2", "7 days", "7 | 8", "#7", "9\u00bd", "\u0662"]) {
      expect(sent(name), name).toContain("We still need someone for [Role] ");
      expect(restoreDraft(templateDraft(withRole(name), {}), withRole(name), {}, ""), name).toContain(`We still need someone for ${name} `);
    }
    // Any other word in it names what the role is, and little words alone are no day or time.
    for (const name of ["Greeter", "Sunday Host", "Monday through Friday Desk", "6-8 PM Usher", "Room 7", "IT", "The One", "On Call", "Mark", "May I Help", "Vocal 1", "First Aid", "Second Service"]) expect(sent(name), name).toContain(`We still need someone for ${name} `);
  });
  it("goes as [Role] in any words people say a time or a range of times in, and no real role does (Codex review 17, #3)", () => {
    const sent = (name: string) => buildRewordRequest(templateDraft(withRole(name), {}), "warmer", {}).user;
    for (const name of [
      "9 AM ET", "9 AM EST", "9:30 a.m. EDT", "9 AM Eastern", "9 AM Eastern Time", "9 AM Eastern Standard Time", "10 CT", "10 AM CST", "10 AM Central", "8 MT", "8 AM MDT", "8 AM Mountain", "7 PT", "7 AM PST", "7 AM Pacific Daylight Time",
      "6 AM AKST", "5 AM Hawaii", "5 AM HST", "9 AM Atlantic", "14:00 GMT", "14:00 GMT+1", "14:00 UTC", "9 AM BST", "3 PM CET", "9 AM AEST", "9 AM local time", "9 AM ET / 8 AM CT",
      "nine forty-five", "Nine Forty Five", "nine-twenty", "nine fifteen", "nine oh five", "nine-o-five", "ten fifty", "eleven thirty-five AM", "twelve ten", "eleven o'clock", "9 o clock", "nine o\u2019clock sharp", "9 AM sharp", "10:45 sharp", "a quarter to nine",
      "quarter of ten", "ten to nine", "twenty past nine", "five after ten", "ten minutes to nine", "30 minutes", "forty-five min", "sixteen hundred hours", "zero nine hundred", "0900 hrs", "around 9", "about nine-thirty", "9ish", "9 AM time", "Sunday time", "morning times", "9 AM start", "starts at 9:30",
      "ends at noon", "from nine forty-five to eleven", "9:45 to 11:15 ET", "nine-forty-five \u2013 eleven", "Sunday 9 AM ET", "Sundays at nine forty-five", "November twenty-second", "the twenty-ninth", "sixth Sunday", "ninety minutes", "thirteen", "mid-morning", "9 on the dot", "7 PM onward", "approx. 6:30 PM",
    ]) expect(sent(name), name).toContain("We still need someone for [Role] ");
    for (const name of [
      "First Aid", "Second Reader", "Night Owl Host", "Sunday Host", "Greeter", "Usher", "Head Usher", "Time Keeper", "Timekeeper", "Starter", "Central Desk", "Eastern Door", "Pacific Room Host", "Mountain Room", "Local Outreach", "Sharp Shooter", "Clock Watcher", "Morning Prayer", "Evening Host",
      "Early Setup", "Late Lockup", "Third Base", "Fifth Grade Teacher", "Ninth Grade Leader", "Zero Waste", "Ten Commandments Reader", "Twelve Steps", "Weekend Lead", "Midweek Cook", "Midnight Watch", "Noon Prayer", "Day Camp", "Daily Bread", "Month End Counter", "Year Book", "Hour of Power", "Half Time Show", "Quarter Master",
      "Drums", "Bass", "Vocal 1", "Camera 2", "Sound", "Slides", "Kids Check-In", "Nursery", "Parking", "Coffee", "Door 3", "Room 7", "Table 4", "Host", "IT", "ET Phone Desk", "The Local", "Time Out", "Start Up", "Hawaii Team", "Hundred Club", "Standard Bearer", "Ending Song", "May I Help", "Central", "Eastern", "The Sharp",
    ]) expect(sent(name), name).toContain(`We still need someone for ${name} `);
  });
});

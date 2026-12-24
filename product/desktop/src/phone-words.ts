// Words that differ between the Mac and a phone (issue 76; docs/planning/mobile-basics.md, section 4 "Phone pass"). The
// Mac's sentences stay word for word; a phone gets its own where a Mac's would name a Mac or something a phone can't do.
// Chosen when a sentence is drawn, never when a module loads: main.tsx marks the page as a phone's only after App.tsx
// and everything it imports have loaded (phone.ts).
import { onAndroid, onIPad, onPhone, onTablet } from "./phone.js";

/** "iPhone" or "iPad" on one of Apple's, nothing on Android or a Mac. */
export const appleDevice = (isPhone = onPhone(), android = onAndroid(), iPad = onIPad()): "iPhone" | "iPad" | null =>
  isPhone && !android ? iPad ? "iPad" : "iPhone" : null;
/** What a phone sentence calls this device in place of "phone": deviceWord's answer. */
export type DeviceWord = "iPhone" | "iPad" | "tablet";
/** "iPhone" or "iPad" on one of Apple's, "tablet" on an Android tablet (owner decision 2026-12-23), nothing on an Android phone or a Mac. */
export const deviceWord = (): DeviceWord | null => appleDevice() ?? (onTablet() ? "tablet" : null);
/** What a person calls the device they are on, in a message of their own ("an app on my iPhone"). */
export const myDevice = (): string => onPhone() ? deviceWord() ?? "phone" : "Mac";
/**
 * A phone sentence as this phone says it: on an iPad "this phone", "your phone" and "the phone" become "this iPad",
 * "your iPad" and "the iPad" (review of 2026-12-04, M2), and on an iPhone "this iPhone", "your iPhone" and "the iPhone"
 * (owner decision 2026-12-09, item 2); on an Android tablet "this tablet", "your tablet" and "the tablet" (owner
 * decision 2026-12-23); on an Android phone it is unchanged. Every phone constant is written for a phone and drawn
 * through this (or a helper below that uses it), when it is drawn, so an iPad or a tablet is never called a phone and an
 * iPhone is called what it is. The Mac's words never come here. `device`: what it names, nothing on an Android phone.
 */
export const onThisPhone = (text: string, device: DeviceWord | null = deviceWord()): string =>
  device ? text.replace(/\b([Tt]his|[Yy]our|[Tt]he) phone\b/gu, `$1 ${device}`) : text;
/**
 * Each of a phone's sentences as this phone says them (onThisPhone): a sentence, a list of them, or an object of them
 * (Settings' banner). The same value, untouched, on an Android phone.
 */
const onThisPhoneAll = <P>(phone: P, device = deviceWord()): P => !device ? phone
  : typeof phone === "string" ? onThisPhone(phone, device) as P
  : Array.isArray(phone) ? phone.every(x => typeof x === "string") ? phone.map(x => onThisPhone(x as string, device)) as P : phone
  : phone !== null && typeof phone === "object" && Object.getPrototypeOf(phone) === Object.prototype && Object.values(phone).every(x => typeof x === "string")
    ? Object.fromEntries(Object.entries(phone).map(([k, v]) => [k, onThisPhone(v as string, device)])) as P
  : phone;
/** `mac` on a Mac, `phone` on a phone (its sentences as this phone says them, onThisPhone). */
export const onDevice = <M, P>(mac: M, phone: P, isPhone = onPhone()): M | P => isPhone ? onThisPhoneAll(phone) : mac;
/** "this Mac", or "this phone" ("this iPhone" or "this iPad" on one of Apple's, "this tablet" on an Android one), mid-sentence. */
export const thisDevice = (isPhone = onPhone()): string => isPhone ? onThisPhone("this phone") : "this Mac";
/** "This Mac", or "This phone" ("This iPhone" or "This iPad" on one of Apple's, "This tablet" on an Android one), at the start of a sentence. */
export const ThisDevice = (isPhone = onPhone()): string => isPhone ? onThisPhone("This phone") : "This Mac";
/**
 * Where a phone keeps a secret, said plainly (mobile-basics.md section 2, "Keys on a phone"): the iPhone's Keychain for
 * this device only and never in iCloud; on Android a file only Ozzie can read, encrypted with a key the Android Keystore
 * keeps, in a folder that is never backed up. Both: locked to this phone, never copied to another device.
 */
export const PHONE_STORE = "in this phone's own secure storage, locked to this phone and never copied to another device";
/**
 * A field where a person's name is typed, on a phone (privacy review of the phone apps, M2): the keyboard is asked not
 * to correct it and to capitalize words; spell checking is off where it is used. On Android the web view also asks
 * every keyboard not to learn from any of Ozzie's fields (IME_FLAG_NO_PERSONALIZED_LEARNING, in the web view class,
 * product/desktop/.cargo/config.toml). iOS has no such flag for a keyboard: what a keyboard remembers there is its own.
 * The Mac's fields are unchanged.
 */
export const NAME_KEYBOARD = { autoCorrect: "off", autoCapitalize: "words" } as const;
/** The name Planning Center shows for Ozzie's own sign-in: "Ozzie for Mac", or "Ozzie for phones" (mobile-basics.md 3). */
export const ozzieListedAs = (isPhone = onPhone()): string => isPhone ? "Ozzie for phones" : "Ozzie for Mac";
/**
 * A Mac sentence whose only Mac words are "this Mac" (where something stays or is kept), said on a phone with "this
 * phone". Only for sentences that are otherwise true on a phone as they stand; anything about the Mac's Keychain, its
 * window or its own apps has its own phone sentence instead.
 */
export const onThisDevice = (mac: string, isPhone = onPhone()): string =>
  isPhone ? onThisPhone(mac.replace(/\bthis Mac\b/gu, "this phone").replace(/\bThis Mac\b/gu, "This phone")) : mac;
/** A Mac sentence's "this Mac's Keychain", said on a phone: "this phone's secure storage" (see PHONE_STORE). */
export const onDeviceStore = (mac: string, isPhone = onPhone()): string =>
  isPhone ? onThisDevice(mac.replace(/\bthis Mac's Keychain\b/gu, "this phone's secure storage"), true) : mac;
/**
 * A phone's next step when its secure storage refuses (re-review L3, 2026-12-03). "Unlock your phone" can't help: the
 * phone is unlocked while Ozzie is open, an iPhone answers a missing entitlement (-34018) or a failed check (-25293) as
 * refused (native-auth credentials.rs `classify_status`, device_store_ios.rs), and Android's store answers every
 * failure as unavailable (device_store_android.rs). Trying again and restarting are the steps a person can take on the
 * phone; they don't mend every case: on Android a saved value that no longer decrypts (device_store_android.rs `get`)
 * keeps failing until a new one is saved, by connecting again.
 */
export const PHONE_STORE_AGAIN = "Try again in a moment. If it keeps happening, restart your phone, then try again.";
/**
 * A phone sentence's claim that something Ozzie keeps stays on this phone ("stays on", "kept on", "stay only on"), or on
 * this iPhone, iPad or tablet, where a helper such as onThisDevice already named it.
 */
export const STAYS_ON_PHONE = /\b(stays?|[Kk]ept)( in Ozzie)?( only)? on this (?:phone|iPhone|iPad|tablet)\b/u;
/**
 * A phone sentence saying something Ozzie keeps stays on this phone, as this device says it (owner decision 2026-12-04,
 * issue 76; docs/planning/mobile-basics.md, "Backups"). On an iPhone or iPad: Ozzie marks its folders to be left out of
 * backups (phone_backups.rs), and Apple calls that mark guidance, "not a mechanism to guarantee those items never appear
 * in a backup", so the sentence says what Ozzie asks, true either way: "… stay on this iPhone (Ozzie asks your iPhone to
 * leave them out of backups), and …". `it`: what stays, as the clause names it. An "only" before "on this phone" goes.
 * Android's sentences say nothing of it (its backup rules are documented as binding), and nor do the Mac's. Only for what
 * Ozzie saves: what it holds in memory alone (open cards, what a calendar says, a note's own edits) stays on the phone
 * without it. What it reads just before a change is saved too: the change's record in changes-log.jsonl (change.rs,
 * rule 10, `ChangeLog`) keeps the person's id, team, role, Sunday and any background-check advice gone ahead despite.
 * The whole sentence names the device (onThisPhone): "this iPhone", "your iPad".
 */
export const staysOnPhone = (sentence: string, it: "it" | "them", apple = appleDevice()): string => {
  if (!apple) return onThisPhone(sentence);
  if (!STAYS_ON_PHONE.test(sentence)) return onThisPhone(sentence, apple);
  const said = sentence.replace(STAYS_ON_PHONE, (_all, verb: string, inOzzie: string | undefined) =>
    `${verb}${inOzzie ?? ""} on this phone (Ozzie asks your ${apple} to leave ${it} out of backups)`);
  return onThisPhone(said, apple);
};
/** "Unlock this Mac (type your Mac password if it asks), then try again." on a phone (see PHONE_STORE_AGAIN). */
export const REMOVE_KEY_PHONE = `This phone didn't let Ozzie remove the key just now. ${PHONE_STORE_AGAIN}`;
export const REMOVE_GENESIS_KEY_PHONE = `This phone didn't let Ozzie remove the Genesis key just now. ${PHONE_STORE_AGAIN}`;

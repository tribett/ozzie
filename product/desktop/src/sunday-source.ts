import { invoke } from "@tauri-apps/api/core";
import type { SundayCapture, SundayRules } from "../../../core/src/sunday-capture.js";
import { backgroundCheckTeamIds } from "../../../core/src/kids-rules.js";
import { checkInsEvent, formIdsForCheck } from "../../../core/src/church-reads/rules.js";
import { promise } from "./promises.js";
import { onPhone } from "./phone.js";
import { onThisPhone } from "./phone-words.js";
import { deviceStorage } from "./device-storage.js";
import { RULES, rulesOf, SETTINGS, settingsOf, type Settings } from "./stored-values.js";
import { notRenewed, ORGANIZATION_UNCONFIRMED } from "./sunday-problem.js";
export { defaultRules, type Settings } from "./stored-values.js";
export { CHECK_REFUSED, ORGANIZATION_UNCONFIRMED, REFUSED, sundayProblem } from "./sunday-problem.js";

export interface RecordingSummary { path_id: string; plan_id: string; completed_at: string }
/** Setup's Sunday picker (native sunday_picker.rs). Names and titles are display text for this Mac only. */
export interface ServiceTypeChoice { id: string; name: string | null }
/** `sort_date` is Planning Center's local wall-clock time with a misleading `Z`. */
export interface PlanChoice { id: string; sort_date: string; dates: string | null; title: string | null; series_title: string | null }
export interface Choices<T> { items: T[]; more: boolean }

/** Native Sunday reads. Every read is a GET inside the native allowlist; nothing here can change Planning Center. */
export const sundaySource = {
  /**
   * Every check (Check now, the schedule, always-on) passes this Mac's Church rules: the kids teams whose
   * scheduled people's background checks are read, only while that rule is on. None set, none read. The People forms
   * to watch go too, once forms are turned on (none: the list only); while forms are off, no form is read. So does the
   * Check-Ins event chosen on Church rules, which is then the only one read.
   */
  check: (serviceTypeId: string, planId: string, rules: SundayRules = loadRules()) => {
    const kidsTeamIds = backgroundCheckTeamIds(rules);
    const formIds = formIdsForCheck(rules), checkinsEventId = checkInsEvent(rules);
    return invoke<SundayCapture>("check_sunday", { serviceTypeId, planId, ...(kidsTeamIds.length ? { kidsTeamIds } : {}), ...(formIds ? { formIds } : {}),
      ...(checkinsEventId ? { checkinsEventId } : {}) });
  },
  /** Choosing the Sunday in setup: the church's service types, then one type's upcoming plans. Nothing is saved natively. */
  serviceTypes: () => invoke<Choices<ServiceTypeChoice>>("list_service_types"),
  upcomingPlans: (serviceTypeId: string) => invoke<Choices<PlanChoice>>("list_upcoming_plans", { serviceTypeId }),
  /** Saved recordings are bound to one organization; another org's recordings are never listed or loaded. */
  recordings: (organization: string) => invoke<RecordingSummary[]>("list_sunday_recordings", { organization }),
  loadRecording: (organization: string, pathId: string) => invoke<SundayCapture>("load_sunday_recording", { organization, pathId }),
  deleteRecordings: (organization: string) => invoke<void>("delete_sunday_recordings", { organization }),
  /** One service's saved checks only (a service no longer watched): the plans of it Ozzie watched, at most 32. */
  deletePlanRecordings: (organization: string, planIds: readonly string[]) => invoke<void>("delete_sunday_plan_recordings", { organization, planIds: planIds.slice(0, 32) }),
  /** Debug builds only: non-secret IDs from the developer's local settings; release builds return empty strings. */
  devDefaults: () => invoke<{ clientId: string; organization: string; serviceTypeId: string; planId: string; autopilot: boolean; autopilotOperations?: boolean; autopilotOneClick?: boolean; kidsTeams?: string;
    autopilotCheckIns?: boolean; autopilotRegistrations?: boolean; forms?: string }>("dev_defaults"),
};

function save(key: string, value: unknown) { try { deviceStorage()?.setItem(key, JSON.stringify(value)); } catch { /* per-device convenience only */ } }
const stored = (key: string) => { try { return deviceStorage()?.getItem(key); } catch { return null; } };
export const loadSettings = () => settingsOf(stored(SETTINGS));
export const saveSettings = (s: Settings) => save(SETTINGS, s);
export const loadRules = () => rulesOf(stored(RULES));
export const saveRules = (r: SundayRules) => save(RULES, r);

/** Why the Sunday picker couldn't list anything. Fixed local copy only; native error text is never rendered. */
export function choicesProblem(error: unknown): string {
  const known = JSON.stringify(error) ?? "";
  if (known.includes("sign-in-not-renewed")) {
    const later = "Try again in a moment, or enter the plan by hand.";
    return notRenewed(known, "so your services weren't listed", { again: "Connect again in Settings, or enter the plan by hand.",
      reached: later, locked: later, denied: onPhone() ? onThisPhone("Try again in a moment, or enter the plan by hand. If it keeps happening, restart your phone first.") : "Allow access when macOS asks, then try again, or enter the plan by hand.", unavailable: later, later });
  }
  if (known.includes("not-connected") || known.includes("missing-credentials") || known.includes("invalid-credentials")) return "Connect Planning Center first. Then your upcoming services are listed here.";
  if (known.includes("rate-limited")) return "Planning Center asked Ozzie to slow down. Try again in a minute, or enter the plan by hand.";
  if (known.includes("busy")) return "Ozzie is reading Planning Center for something else right now. Try again in a moment.";
  if (known.includes("denied")) return PICKER_REFUSED;
  if (known.includes("organization")) return ORGANIZATION_UNCONFIRMED;
  return "Planning Center couldn't be read just now. Try again, or enter the plan by hand.";
}

export const ADMIN_COPY = "Copy a message for your administrator";
export const ADMIN_COPIED = "Copied. Paste it into an email or a message to your Planning Center administrator.";
export const adminMessage = () => `Hi! I'd like to use Ozzie, an app on my ${onPhone() ? "phone" : "Mac"} that reads our church's Planning Center Services to show me who's scheduled `
  + `and what still needs people. ${promise("request")} Planning Center doesn't let my account see our service plans yet. Could you give my account the `
  + "Viewer permission in Services? In Services, open People, choose my name, then Actions, then Manage permissions. Set People and Plans to Viewer, "
  + "then choose Update. Thank you!";
export const PICKER_REFUSED = "Planning Center didn't let Ozzie list your church's plans. Either the account you signed in with can't see Planning Center Services, or that sign-in is no longer accepted. A Planning Center administrator at your church can give your account access to Services; then connect again. You can also enter a plan by hand.";
/** Whether a failed check was a refused read (REFUSED), so the Sunday page can offer its next steps. */
export const refusedRead = (error: unknown): boolean => {
  const known = JSON.stringify(error) ?? "";
  return known.includes("denied") && !known.includes("not-connected") && !known.includes("missing-credentials") && !known.includes("invalid-credentials")
    && !known.includes("sign-in-not-renewed");
};


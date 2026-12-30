/**
 * Native code doesn't send a question or a note when a check has just ended (`names-changed`, just_read.rs): the page may
 * not have looked for the roles, rooms, groups and the like it named yet. Nothing was sent or, but for a check ending in
 * the very last moment, spent. So the page waits a little and hands it over again; `send` looks for every name it holds by
 * then, by its own rules, each time (Codex reviews 49 to 51).
 */
const NAMES_CHANGED = "names-changed";
/** The same before native's second try with a model on this Mac: the first had gone out. */
export const NAMES_CHANGED_SINCE = "names-changed-since";
const WAIT_MS = 700, TRIES = 40;
const codeOf = (error: unknown): unknown => typeof error === "object" && error !== null ? (error as { code?: unknown }).code : error;
const namesChanged = (error: unknown): boolean => codeOf(error) === NAMES_CHANGED || codeOf(error) === NAMES_CHANGED_SINCE;
/** Whether a request refused so had gone out once already. */
export const wentOut = (error: unknown): boolean => codeOf(error) === NAMES_CHANGED_SINCE;
export async function whenNamesSettle<T>(send: () => Promise<T>, stopped: () => boolean): Promise<T> {
  for (let tries = 1; ; tries++) {
    try { return await send(); } catch (error) {
      if (!namesChanged(error) || tries === TRIES) throw error;
      await new Promise(done => setTimeout(done, WAIT_MS));
      if (stopped()) throw error;
    }
  }
}

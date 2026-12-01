// Places in Settings that "Open Settings" elsewhere can land at, inside a section another file draws (connection-page.tsx
// `openAt`): the part registers its own element here, as the page's sections register theirs. Only a place's own
// element is used, never anything looked up in the page. These places are not in Settings' "On this page" index.
import { createContext, useContext } from "react";

/** "Which service Ozzie watches", for a church on B1 Church or Breeze (system-settings.tsx). */
export const WATCHED_SERVICE_PLACE = "system-service-title";

/** Settings' way to keep a place's element (connection-page.tsx `at`); nothing outside Settings. */
export const SettingsPlaces = createContext<(id: string) => (el: HTMLElement | null) => void>(() => () => {});

/** The ref for a place in Settings, by the id of the heading that names it. */
export const useSettingsPlace = (id: string) => useContext(SettingsPlaces)(id);

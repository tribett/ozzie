// Settings → Privacy policy, on a phone only (public release, owner decision 2026-12-19, item 5): Apple's and Google's
// rules ask for the privacy policy inside the app as well as on the listing. One button opens ozzie.church/privacy in
// the phone's browser through native's closed list of Ozzie's own pages (destinations.rs `OZZIE_PAGES`, word
// "ozzie-privacy"): nothing from the page becomes an address, and Ozzie reads nothing from the page it opens.
import { useEffect, useRef, useState } from "react";
import { onboarding } from "./onboarding-bridge.js";
import { onThisPhone } from "./phone-words.js";
import { OZZIE } from "./ai-words.js";

export const PRIVACY_TITLE = "Privacy policy";
/** Written for a phone and drawn through onThisPhone ("this iPhone" on an iPhone). */
export const PRIVACY_BODY = "What Ozzie keeps on this phone, what it sends, and where. It opens in your browser.";
export const PRIVACY_BUTTON = "Read the privacy policy";
export const PRIVACY_ADDRESS = "ozzie.church/privacy";

/** The section; `open` is native's page opener (tests pass their own). */
export function PhonePrivacySection({ open = () => onboarding.openHelpPage("ozzie-privacy") }: { open?: () => Promise<void> }) {
  const [failed, setFailed] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const read = () => { setFailed(false); open().catch(() => { if (live.current) setFailed(true); }); };
  return <>
    <p className="find-body">{onThisPhone(PRIVACY_BODY)}</p>
    <div className="find-next">
      <button type="button" className="btn btn-secondary btn-sm" onClick={read}>{PRIVACY_BUTTON}</button>
    </div>
    {failed && <p role="alert" className="problem">{OZZIE.browserFailed(PRIVACY_ADDRESS)}</p>}
  </>;
}

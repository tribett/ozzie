// "Ozzie can do more with AI" (onboarding spec S6, issue 65) and the way through it: Your church's own AI (S7), a key from an AI
// company (S8), AI on this Mac (S9) and Ozzie's AI (S10), with Back on every screen. First run and Settings show the very
// same screens; elsewhere they only drop the eyebrow and, opened over a page, name the page they go back to ("Back to
// Settings", "Back to Today"), on the first screen and after a working route. Nothing is chosen for the person, and Ozzie's
// AI is offered only when the server's offer is open.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { SERVICES_PAGE } from "../../../core/src/service-day.js";
import { AI, aiExamples, CHOICE } from "./ai-words.js";
import { useSystemWords } from "./church-system.js";
import { AiPlaceContext, InUseTag, Problem, Quiet, Screen, SentSheet, useAiPlace, type AiPlace, type InUse } from "./ai-parts.js";
import { CompaniesScreen, KeyScreen, OwnScreen } from "./ai-own-key.js";
import { ThisMacScreen } from "./ai-this-mac.js";
import { holdsOzzie, OzzieScreen } from "./ai-ozzie.js";
import { onboarding, type KeyProvider, type Offer, type OnboardingBridge } from "./onboarding-bridge.js";
import { model, type ModelStatus } from "./model.js";
import { onPhone } from "./phone.js";

/** Where the way through the AI screens is. Settings may start further in (a missing key, a check, connecting again). */
export type AiStep = { at: "choose" } | { at: "own" } | { at: "companies" } | { at: "key"; provider: KeyProvider } | { at: "mac" } | { at: "ozzie"; reconnect?: boolean };

export interface AiChoiceProps {
  mode: "first-run" | "settings";
  /** A route was saved: whether AI works through it now. */
  onModel: (configured: boolean) => void;
  /** "chosen": a working route, after its success line. "none": No AI for now. "later": not now. */
  onDone: (how: "chosen" | "none" | "later") => void;
  /** Every AI error's quiet "Check my setup" link. */
  onCheckSetup?: (() => void) | undefined;
  bridge?: OnboardingBridge;
  /**
   * Settings mode over a page: the page `onDone` goes back to, by its name in the sidebar, for the button after a working
   * route and for the first screen's way back ("Back to Today"). Without it (Settings' own AI section): "Back to Settings"
   * after a working route, and a bare "Back".
   */
  backTo?: string;
}

/**
 * The AI screens from any step. `focusOnMount` false: shown with the page (Settings), so focus stays where it was until a
 * step changes. `noChoice` (a church on Genesis alone, opened at a step such as connecting Ozzie's AI again): nothing
 * leads to the AI choice (review of fd8e735e, L2).
 */
export function AiFlow({ mode, onModel, onDone, onCheckSetup, bridge = onboarding, start = { at: "choose" }, focusOnMount = true, backTo, noChoice = false }: AiChoiceProps & {
  start?: AiStep; focusOnMount?: boolean; noChoice?: boolean;
}) {
  const [step, setStep] = useState<AiStep>(start);
  const [moved, setMoved] = useState(false);
  const [offer, setOffer] = useState<Offer | null>(null);
  // Ozzie's AI offer comes from ozzie.church. A phone has no AI yet, so it never asks for the offer; native refuses
  // there too (ai_setup.rs managed_offer). Review of the website draft, 2026-12-19, finding 8.
  useEffect(() => {
    if (onPhone()) return;
    let live = true;
    void bridge.offer().then(o => { if (live) setOffer(o); });
    return () => { live = false; };
  }, [bridge]);
  const place = useMemo<AiPlace>(() => ({ bridge, mode, onCheckSetup, focus: focusOnMount || moved }), [bridge, mode, onCheckSetup, focusOnMount, moved]);
  // Which way works now, read again as each screen opens (a way chosen on a later screen shows when the person comes back),
  // and whether this Mac still holds its connection to Ozzie's AI (`holdsOzzie`) or holds one ozzie.church refused.
  // Undefined until the first reading: then `held` is null, and neither the price nor Pay shows (review M3). A reading that
  // fails keeps the last one, so a screen never turns to the price while it is shown.
  const [now, setNow] = useState<ModelStatus | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    model.status().then(s => { if (live) setNow(s ?? null); }, () => { if (live) setNow(last => last === undefined ? null : last); });
    return () => { live = false; };
  }, [step.at]);
  const inUse: InUse = now?.configured === true && (now.route === "managed" || now.route === "own" || now.route === "local") ? now.route : null;
  const held = now === undefined ? null : holdsOzzie(now);
  const refused = now?.managed === "reconnect";
  const go = (s: AiStep) => { setStep(s); setMoved(true); };
  // The services' page by its name: "Next: open Services".
  const done = mode === "settings" ? AI.backTo(backTo ?? "Settings") : AI.next(SERVICES_PAGE);
  const chosen = () => onDone("chosen");
  const later = () => onDone("later");
  const back = start.at === step.at && start.at !== "choose" && mode === "settings" ? later : null;
  // "No AI for now" is an answer: native then has no route at all (contract N5 `set_no_ai`), and only then is it reported.
  const [noneFailed, setNoneFailed] = useState(false);
  const none = () => {
    setNoneFailed(false);
    bridge.setNoAi().then(s => { onModel(s?.configured === true); onDone("none"); }, () => setNoneFailed(true));
  };
  let screen;
  // A phone can't turn AI on yet (issue 76): one screen that says so, and one button on that changes nothing.
  if (onPhone()) screen = <PhoneNoAiScreen go={mode === "settings" ? (backTo ? AI.backTo(backTo) : AI.back) : CHOICE.phoneGo} onGo={later} />;
  else switch (step.at) {
    // A connection ozzie.church refused: connecting again, never the price, to a Mac it knew (live, 2026-11-19).
    case "choose": screen = <ChooseScreen offer={offer} inUse={inUse} held={held} refused={refused} onOzzie={() => go({ at: "ozzie", reconnect: refused })} onOwn={() => go({ at: "own" })} onNone={none} noneFailed={noneFailed} onLater={later}
      backLabel={backTo ? AI.backTo(backTo) : AI.back} />; break;
    case "own": screen = <OwnScreen inUse={inUse} onKey={() => go({ at: "companies" })} onMac={() => go({ at: "mac" })} onBack={back ?? (() => go({ at: "choose" }))} />; break;
    case "companies": screen = <CompaniesScreen onPick={p => go({ at: "key", provider: p })} onMac={() => go({ at: "mac" })} onBack={back ?? (() => go({ at: "own" }))} />; break;
    case "key": screen = <KeyScreen key={step.provider} provider={step.provider} onBack={back ?? (() => go({ at: "companies" }))} onLater={later} onModel={onModel} onDone={chosen} done={done}
      onCompanies={() => go({ at: "companies" })} onMac={() => go({ at: "mac" })} />; break;
    case "mac": screen = <ThisMacScreen onBack={back ?? (() => go({ at: "own" }))} onModel={onModel} onDone={chosen} done={done}
      // No AI for now from here is the choice screen's own (where its rare failure is said).
      onKey={() => go({ at: "companies" })} onNone={() => { go({ at: "choose" }); none(); }} />; break;
    case "ozzie": screen = <OzzieScreen offer={offer} reconnect={step.reconnect === true} held={held} heldAccount={now?.account ?? null} inUse={inUse === "managed"} onBack={back ?? (() => go({ at: "choose" }))} onLater={later}
      onAnother={noChoice ? null : () => go({ at: "choose" })} onModel={onModel} onDone={chosen} done={done} />; break;
  }
  return <AiPlaceContext.Provider value={place}>{screen}</AiPlaceContext.Provider>;
}

/** The AI step on a phone (CHOICE.phoneTitle): no cards, nothing to choose (so no "Optional" above it), and the way on. */
function PhoneNoAiScreen({ go, onGo }: { go: string; onGo: () => void }) {
  return <Screen title={CHOICE.phoneTitle}>
    <p className="ai-body">{CHOICE.phoneBody}</p>
    <div className="ai-actions"><button type="button" className="btn btn-primary ai-primary" onClick={onGo}>{go}</button></div>
  </Screen>;
}

/** S6 and everything after it. In Settings it renders without the eyebrow. */
export function AiChoice(props: AiChoiceProps) {
  return <AiFlow {...props} />;
}

/**
 * S6 (owner decision 2026-12-01, issue 65): why AI, as examples true for the church's system, then three cards, each one
 * button with its title, its line and its action on the right (an action's "›" is drawn, not read); none is chosen to
 * begin with, and focus starts on the title, never on a card. Ozzie's AI, when it can't be bought, stays in the Tab order
 * with `aria-disabled` so its reason is heard (review L11), and says neither "Easiest" nor an action. `held`: this Mac
 * still holds its connection to Ozzie's AI, so its card says so instead of the price and can be chosen whatever the offer
 * says (nothing is bought on the way); null until the AI status is read, when the card waits as it does for the offer.
 * `refused`: ozzie.church refused this Mac's connection, so the card leads to connecting again, whatever the offer says
 * (the website lets an account with a plan connect while sign-up is closed).
 */
function ChooseScreen({ offer, inUse, held, refused, onOzzie, onOwn, onNone, noneFailed, onLater, backLabel }: {
  offer: Offer | null; inUse: InUse; held: boolean | null; refused: boolean; onOzzie: () => void; onOwn: () => void; onNone: () => void; noneFailed: boolean;
  onLater: () => void;
  /** Settings mode's quiet way back: "Back to Today" over a page, "Back" in Settings' own AI section. */
  backLabel: string;
}) {
  const [sent, setSent] = useState(false);
  const settings = useAiPlace().mode === "settings";
  const open = offer?.open && offer.price_text && offer.answers_text ? CHOICE.ozzieCost(offer.price_text, offer.answers_text) : null;
  const shut = offer === null ? CHOICE.ozzieLooking : offer.reason === "unreachable" ? CHOICE.ozzieUnreachable : CHOICE.ozzieClosed;
  const ozzie = held === true || refused || (held === false && open !== null);
  // Bought here only when its line is the price: then "Get Ozzie's AI", and "Easiest" unless it is the way in use (a plan
  // that lapsed: review L4). Held: "Use it", only while another way is in use ("In use now" says the rest: review L2);
  // refused: "Connect again"; shut or not read yet: no action.
  const buy = held === false && !refused && open !== null;
  const easiest = buy && inUse !== "managed";
  const ozzieGo = held === null ? null : held ? (inUse === "managed" ? null : CHOICE.ozzieUse) : refused ? CHOICE.ozzieAgain : buy ? CHOICE.ozzieGo : null;
  const ownInUse = inUse === "own" || inUse === "local";
  const ozzieLine = held === null ? CHOICE.ozzieLooking : held ? CHOICE.ozzieHeld : refused ? CHOICE.ozzieReconnect : open ?? shut;
  return <Screen eyebrow={settings ? undefined : CHOICE.eyebrow} title={CHOICE.title}>
    <WhyAi lead={settings ? CHOICE.leadSettings : CHOICE.lead} />
    <div className="ai-head">
      <p className="ai-body">{CHOICE.names}</p>
      <Quiet onClick={() => setSent(true)}>{AI.seeSent}</Quiet>
    </div>
    <ul className="ai-cards">
      <li><button type="button" className="ai-card ai-card-row" aria-disabled={ozzie ? undefined : true} onClick={() => { if (ozzie) onOzzie(); }}>
        <Card title={<>{easiest ? CHOICE.ozzieEasiest : CHOICE.ozzie}{inUse === "managed" && <InUseTag />}</>} line={ozzieLine} go={ozzieGo} />
      </button></li>
      <li><button type="button" className="ai-card ai-card-row" onClick={onOwn}>
        <Card title={<>{CHOICE.own}{ownInUse && <InUseTag />}</>} line={CHOICE.ownCost} go={ownInUse ? CHOICE.ownChange : CHOICE.ownGo} />
      </button></li>
      <li><button type="button" className="ai-card ai-card-row" onClick={onNone}>
        <Card title={CHOICE.none} line={settings ? CHOICE.noneCostSettings : CHOICE.noneCost} go={CHOICE.noneGo} />
      </button></li>
    </ul>
    {noneFailed && <Problem text={CHOICE.noneFailed} />}
    <div className="ai-actions ai-foot">
      {!settings && <p className="ai-small">{CHOICE.small}</p>}
      <Quiet onClick={onLater}>{settings ? backLabel : CHOICE.later}</Quiet>
    </div>
    {sent && <SentSheet onClose={() => setSent(false)} />}
  </Screen>;
}

/**
 * Why AI (issue 65): the lead ("Everything you just saw works without AI.", or Settings' "Everything else in Ozzie…"),
 * then "With AI you can also:" and the examples true for the church's system; the lead alone where none is (Genesis).
 * S6 and Settings' AI section with no AI chosen say it the same way.
 */
export function WhyAi({ lead }: { lead: string }) {
  const examples = aiExamples(useSystemWords());
  return <div className="ai-head">
    <p className="ai-body">{lead}{examples.length > 0 && ` ${CHOICE.withAi}`}</p>
    {examples.length > 0 && <ul className="ai-facts">{examples.map(e => <li key={e}>{CHOICE.examples[e]}</li>)}</ul>}
  </div>;
}

/** One S6 card's inside: title and line on the left, the action on the right (its name ends the button's name). */
function Card({ title, line, go }: { title: ReactNode; line: string; go: string | null }) {
  return <>
    <span className="ai-card-main"><span className="ai-card-t">{title}</span><span className="ai-card-d">{line}</span></span>
    {go && <span className="ai-card-action">{go}<span aria-hidden="true">›</span></span>}
  </>;
}

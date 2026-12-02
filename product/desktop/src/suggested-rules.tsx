// "Suggested rules" on Church rules (issue 68, owner decisions 2026-12-01): ready-made rules from the library that ships
// in the app (core/src/rules-library.ts), shown for this church's own teams or roles whose names fit one, each added
// only when the person presses Add. What Add makes is an ordinary kids-team count, the same as ticking the team in the
// kids section, so the person can change or remove it there. Nothing is read or sent; the suggestions come from the
// latest check already on this Mac. Planning Center and B1 Church suggest for a team, Breeze for a role; Genesis has no
// volunteer schedules, so it has no suggestions.
import { useId } from "react";
import { kidsTeams, withKidsTeam } from "../../../core/src/kids-rules.js";
import { systemKidsMarks, withSystemKids } from "../../../core/src/church-systems/kids.js";
import { kidsSuggestions, type KidsCandidate } from "../../../core/src/rules-library.js";
import type { RulesFileSystem } from "../../../core/src/rules-file.js";
import type { SundayRules } from "../../../core/src/sunday-capture.js";

/** The approved words (owner decision 2026-12-01, issue 68), said once here and tested. */
export const SUGGESTED_WORDS = {
  title: "Suggested rules",
  body: "Ready-made rules many churches use. Each is added only when you press Add, and you can change or remove it later.",
  add: "Add",
} as const;

export function SuggestedRules({ rules, onChange, system, church = null, candidates }: {
  rules: SundayRules; onChange: (r: SundayRules) => void;
  system: RulesFileSystem;
  /** `<system>:<church id>` on B1 Church or Breeze, where their kids marks are kept; null on Planning Center. */
  church?: string | null;
  /**
   * This church's teams (Planning Center, B1 Church) or roles (Breeze) from its latest check. `mark`: the name the kids
   * section keeps with a mark, when it differs from how the suggestion names the team (a Planning Center team's service).
   */
  candidates: readonly (KidsCandidate & { mark?: string })[];
}) {
  const ids = useId();
  if (system !== "planning-center" && !church) return null;
  const marked = new Set(system === "planning-center" ? kidsTeams(rules).map(t => t.team_id) : systemKidsMarks(rules, church!).map(t => t.id));
  const suggestions = kidsSuggestions(system, candidates, marked);
  if (!suggestions.length) return null;
  const add = (id: string, min: number, name: string) => onChange(system === "planning-center"
    ? withKidsTeam(rules, id, min, name) : withSystemKids(rules, church!, id, min, name));
  return <section className="find suggested-rules" aria-labelledby={`${ids}-title`}>
    <h2 id={`${ids}-title`} className="h3">{SUGGESTED_WORDS.title}</h2>
    <p className="find-body">{SUGGESTED_WORDS.body}</p>
    {suggestions.map(s => <div className="row rule-row suggested-rule" key={s.id}>
      <span>{s.text}</span>
      <button type="button" className="btn btn-secondary btn-sm" aria-label={`${SUGGESTED_WORDS.add}: ${s.text}`}
        onClick={() => add(s.id, s.min_confirmed, candidates.find(c => c.id === s.id)?.mark ?? s.name)}>{SUGGESTED_WORDS.add}</button>
    </div>)}
  </section>;
}

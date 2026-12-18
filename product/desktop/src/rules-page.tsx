import { useEffect, useState, type ReactNode } from "react";
import type { SundayRules } from "../../../core/src/sunday-capture.js";
import type { PositionLabel } from "../../../core/src/sunday-capture.js";
import { roomRules } from "../../../core/src/operations-capture.js";
import type { Skill } from "../../../core/src/harness/contract.js";
import { Icon } from "./icons.js";
import { churchList } from "./connection.js";
import { KidsTeamsRules } from "./kids-rules-section.js";
import { SystemKidsRules } from "./system-kids-rules.js";
import type { KidsChoice } from "../../../core/src/church-systems/kids.js";
import type { OtherSystem } from "./church-system.js";
import { teamLabel, useTeamServices } from "./team-labels.js";
import { feedbackOf } from "../../../core/src/finding-feedback.js";
import { FromYourCards, useFeedback } from "./finding-feedback.js";
import { DayProvider, useDay, type DayWords } from "./day-words.js";
import { useSystemWords, type SystemWords } from "./church-system.js";
import { dayName, pageRef, procedurePurpose, SERVICES } from "./day-phrases.js";
import { procedureTitle } from "./harness-words.js";
import { ProcedureBody } from "./procedure-text.js";
import { RulesShare, type RulesFilePanels } from "./rules-share.js";
import { onPhone } from "./phone.js";
import { onThisPhone } from "./phone-words.js";
import { SuggestedRules } from "./suggested-rules.js";
import type { RulesHere } from "../../../core/src/rules-file.js";

/**
 * A room's rule, stored with the other rules. "Not shared" is the only room rule, with its setup
 * time; "No rule set" (null) stores nothing, never a "can be shared" rule.
 */
export function withRoomRule(rules: SundayRules, room_id: string, next: { setup_minutes: number } | null): SundayRules {
  return { ...rules, rooms: [...roomRules(rules).filter(r => r.room_id !== room_id), ...(next ? [{ room_id, exclusive: true, setup_minutes: next.setup_minutes }] : [])] };
}

export const PROCEDURES_TITLE = "What the AI is asked to do";
/** Under that heading on a phone (issue 76): the steps are shown, but a phone can't set up AI yet, so nothing uses them. */
export const PROCEDURES_PHONE = "AI can't be set up on this phone yet, so Ozzie doesn't use these steps here.";
/**
 * What the AI is asked to do: each procedure the AI follows when Ozzie asks it for help, by title and purpose, with its
 * exact text under "See how this works" (the heading says what the text below it says: review H, L6). The title and
 * purpose name the service's real day; the text stays word for word (procedure-text.tsx). Read-only; a procedure can't
 * widen what Ozzie may read, and none changes Planning Center.
 */
export function HowOzzieChecks({ procedures, focus = null, day }: { procedures: readonly Skill[]; focus?: string | null;
  /** The day words the procedures run over: every service's at once while more than one is watched (App passes MANY_SERVICES). */
  day?: DayWords | undefined }) {
  useEffect(() => {
    if (focus && typeof document !== "undefined") document.getElementById(`procedure-${focus}`)?.scrollIntoView?.({ block: "start" });
  }, [focus]);
  const page = useDay();
  const d = day ?? page;
  return <section className="find how-checks" aria-labelledby="how-checks-title">
    <h2 id="how-checks-title" className="h3">{PROCEDURES_TITLE}</h2>
    <p className="find-body">These are the steps the AI follows when Ozzie asks it for help: answering a question in Ask, writing up a job Ozzie keeps an eye on, and looking at who could help with a role. Ozzie's own checks of {SERVICES} don't use them. They can't be changed here, and none of them changes anything in Planning Center.</p>
    {onPhone() && <p className="find-body">{onThisPhone(PROCEDURES_PHONE)}</p>}
    {procedures.map(p => <div key={p.id} id={`procedure-${p.id}`} className="procedure">
      <p className="bold">{procedureTitle(p.title, d) ?? p.title}</p>
      <p className="small">{procedurePurpose(p.purpose, d)}</p>
      <details className="listen-more" open={focus === p.id}>
        <summary><Icon name="chev" small />See how this works</summary>
        <DayProvider value={d}><ProcedureBody body={p.body} /></DayProvider>
      </details>
    </div>)}
  </section>;
}

/** What Church rules mean for a church on another system, in one plain paragraph. */
export const SYSTEM_RULES = (w: SystemWords) => w.system === "genesis"
  ? "With Genesis, Ozzie checks no service: Genesis doesn't share volunteer schedules. It shows the events coming up, how many attended the ones that have ended, your groups, and how many times each form was filled in. Kids rules work with Planning Center, B1 Church and Breeze, which share volunteer schedules. Rules for scheduled leads, background checks, rooms, and serving many weeks in a row work with Planning Center only for now. Ozzie can't read background checks from Genesis."
  : `With ${w.name}, Ozzie checks what ${w.name} shares about the service: ${w.system === "breeze" ? "its roles, who answered, and how many people each needs where Breeze gives a number" : "its roles, how many people each needs and who answered"}${w.system === "b1" ? ", who on each role's team could help, and their blockouts" : ""}, and the kids ${w.system === "breeze" ? "roles" : "teams"} you mark below. Rules for scheduled leads, background checks, rooms, and serving many weeks in a row work with Planning Center only for now. Ozzie can't read background checks from ${w.name}.`;

/** Under Scheduled leads: what an empty team box means. */
export const LEAD_EMPTY_HELP = "Leave a team's box empty if that team doesn't need a scheduled lead.";

/** Church rules are the church's own settings. Changing one re-checks what was already read; it never reads or writes Planning Center. */
export function RulesPage({ rules, onChange, positions, leaders = {}, names = {}, rooms = [], procedures = null, focus = null, keptElsewhere = [], church = null, procedureDay, systemKids = null, panels, fictional = false, peopleGranted = false, checked = true }: {
  rules: SundayRules; onChange: (r: SundayRules) => void; positions: PositionLabel[];
  /** Team leaders Planning Center lists, by team (null when that read didn't complete). Names resolve on this Mac. */
  leaders?: Record<string, string[] | null>; names?: Record<string, string>;
  /** Rooms Planning Center Calendar listed in the last check. Names are local only. */
  rooms?: { room_id: string; name: string | null }[];
  /** Ozzie's procedures, in the order shown; null until loaded. */
  procedures?: readonly Skill[] | null;
  /** A procedure to open and bring into view (from a Sunday card's "See how this works"). */
  focus?: string | null;
  /** Churches whose rules for their own teams and rooms are kept aside while Ozzie uses another church. */
  keptElsewhere?: { organization: string; name?: string }[];
  /** People forms to watch and Check-Ins rooms matched to kids teams (church-reads-view.tsx). */
  church?: ReactNode;
  /** The day words the AI's procedures run over, when not the page's: every service's while more than one is watched. */
  procedureDay?: DayWords | undefined;
  /**
   * A church on B1 Church or Breeze (0.10.0): its kids teams or roles (system-kids-rules.tsx), by its own church key, with
   * what its last check offers to mark. Null for Planning Center, which keeps its own Kids teams section.
   */
  systemKids?: { system: OtherSystem; church: string; choices: readonly KidsChoice[]; untied: number } | null;
  /** The save and open panels for sharing these rules (tests pass their own; the app's are native). */
  panels?: RulesFilePanels | undefined;
  /**
   * The example church is showing: its teams are invented, so nothing is suggested for them, and no rules file is saved or
   * added while it shows (review M2).
   */
  fictional?: boolean;
  /** Whether the Planning Center connection includes People, which the background-check read needs (review M1). */
  peopleGranted?: boolean;
  /** Whether this church has a check yet; before its first, the rules file's left-out line says so (issue 73). */
  checked?: boolean;
}) {
  const d = useDay();
  const w = useSystemWords();
  // A church on another system: only what that system shares is checked; these rules need Planning Center's reads.
  const other = w.system !== "planning-center";
  // What the person told Ozzie on finding cards, kept with these rules; deleting one says so, with Undo.
  const { controls, notice } = useFeedback({ entries: feedbackOf(rules), onEntries: next => onChange({ ...rules, feedback: next }) }, names);
  const roomRule = (id: string) => roomRules(rules).find(r => r.room_id === id);
  const setRoom = (id: string, next: { setup_minutes: number } | null) => onChange(withRoomRule(rules, id, next));
  const teams = [...new Map(positions.map(p => [p.team_id, positions.filter(x => x.team_id === p.team_id).map(x => x.name)])).entries()];
  // With more than one service watched, each team says its service ("Greeter team · Youth Night"): two services' teams
  // with the same roles are told apart (polish 2026-11-21). `services` is read above, beside the rules file's view.
  // What the person typed, untrimmed, so a space between words survives; the rule itself is stored trimmed.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const leadFor = (team: string) => rules.sundayLeads.find(l => l.team_id === team)?.lead_position ?? "";
  const setLead = (team: string, value: string) => {
    setTyped(t => ({ ...t, [team]: value }));
    onChange({ ...rules, sundayLeads: [...rules.sundayLeads.filter(l => l.team_id !== team), ...(value.trim() ? [{ team_id: team, lead_position: value.trim() }] : [])] });
  };
  // Sharing these rules by file (issue 67), for this church as its latest check has it. Genesis has no service rules.
  const services = useTeamServices();
  const here: RulesHere | null = w.system === "genesis" || fictional ? null : {
    system: w.system, church: other && systemKids?.system === w.system ? systemKids.church : null,
    positions, rooms: other ? [] : rooms, kidsChoices: other && systemKids?.system === w.system ? systemKids.choices : [],
    ...(!other && services ? { services } : {}), ...(!other ? { peopleGranted } : {}),
    ...(checked ? {} : { checked: false }),
  };
  const leaderText = (team: string) => {
    const ids = Object.hasOwn(leaders, team) ? leaders[team] : undefined;
    if (ids === undefined) return null;
    if (ids === null) return "This team's leaders couldn't be read from Planning Center.";
    if (!ids.length) return "Planning Center doesn't list a leader for this team.";
    const who = ids.map(id => (Object.hasOwn(names, id) && names[id]) || "someone").join(", ");
    return `Planning Center lists ${who} as ${ids.length === 1 ? "this team's leader" : "this team's leaders"}. That's oversight, not someone scheduled to lead on ${dayName(d)}.`;
  };
  return <div className="col">
    <p className="eyebrow">Church rules</p>
    <h1 className="h1">How your church wants its services checked</h1>
    <p className="lede">These are your church's choices. Changing one updates {pageRef()} right away using what was already read. Nothing in {w.name} changes.</p>
    {other && <section className="find" id="system-rules">
      <h2 className="h3">What Ozzie checks with {w.name}</h2>
      <p className="find-body">{SYSTEM_RULES(w)}</p>
    </section>}
    {other && systemKids && w.system === systemKids.system && <><SystemKidsRules rules={rules} onChange={onChange} system={systemKids.system} church={systemKids.church}
      choices={systemKids.choices} untied={systemKids.untied} />
      {/* Suggested rules (issue 68): B1 Church's teams, by their name and roles; Breeze's roles, by name. */}
      {!fictional && <SuggestedRules rules={rules} onChange={onChange} system={systemKids.system} church={systemKids.church}
        candidates={systemKids.choices.map(c => ({ id: c.id, name: c.name, words: [c.name, ...c.roles] }))} />}</>}
    {keptElsewhere.length > 0 && <p className="banner"><Icon name="info" small /><span>Rules you set for the teams and rooms of {churchList(keptElsewhere)} are kept for {keptElsewhere.length === 1 ? "that church" : "those churches"} and don't apply here. They come back if Ozzie uses {keptElsewhere.length === 1 ? "that church" : "one of them"} again.</span></p>}
    {!other && <><section className="find" id="streak-rules">
      <h2 className="h3">Serving many weeks in a row</h2>
      <p className="find-body">Flag anyone confirmed this many weeks in a row, so a person can check in. It's about care, not performance.</p>
      <div className="row rule-row">
        <label htmlFor="streak">Weeks in a row</label>
        <input id="streak" type="number" min={0} max={12} value={rules.checkInAfterSundaysInARow}
          onChange={e => onChange({ ...rules, checkInAfterSundaysInARow: Math.max(0, Math.min(12, Number(e.target.value) || 0)) })} />
        <span className="small">{rules.checkInAfterSundaysInARow === 0 ? "Off" : `Flag at ${rules.checkInAfterSundaysInARow}`}</span>
      </div>
    </section>
    <section className="find" id="leads-rules">
      <h2 className="h3">{d.kind === "weekday" ? `${d.day} leads` : "Scheduled leads"}</h2>
      {/* Neutral before a church has said what it uses (polish 2026-11-21); Planning Center's own words once it has. */}
      <p className="find-body">{w.say(`If a team should always have a scheduled lead on ${dayName(d)}, choose the lead's position from the team's positions, or type its name as it appears in Planning Center. A team leader in Planning Center isn't the same as someone scheduled to lead.`)}</p>
      {teams.length === 0 && <p className="small">Check {SERVICES} first to see their teams.</p>}
      {/* What an empty box means, said once and tied to every team's box (it was only the boxes' faint hint; audit S5). */}
      {teams.length > 0 && <p className="small" id="lead-empty-help">{LEAD_EMPTY_HELP}</p>}
      {teams.map(([team, positionNames]) => <div className="rule-team" key={team}>
        <div className="row rule-row">
          <label htmlFor={`lead-${team}`}>{teamLabel(positionNames.join(", "), team, services)}</label>
          {/* The team's position names from the last check, offered as choices; typing another name still works. */}
          <input id={`lead-${team}`} list={`lead-options-${team}`} autoComplete="off" value={typed[team] ?? leadFor(team)} aria-describedby="lead-empty-help"
            onChange={e => setLead(team, e.target.value)} />
          <datalist id={`lead-options-${team}`}>{[...new Set(positionNames)].sort((a, b) => a.localeCompare(b)).map(n => <option key={n} value={n} />)}</datalist>
        </div>
        {leaderText(team) && <p className="small rule-note">{leaderText(team)}</p>}
      </div>)}
    </section>
    <KidsTeamsRules rules={rules} onChange={onChange} teams={teams} words={d} services={services} />
    {/* Suggested rules (issue 68): a team fits by its positions' names, and is named as the kids section names it. */}
    {!fictional && <SuggestedRules rules={rules} onChange={onChange} system="planning-center" candidates={teams.map(([team, names]) => {
      const service = services && Object.hasOwn(services, team) ? services[team] : undefined;
      return { id: team, name: `${names.join(", ")}${service ? ` · ${service}` : ""}`, mark: names.join(", "), words: names };
    })} />}
    {church}
    <section className="find rule-rooms" id="rooms-rules">
      <h2 className="h3">Rooms</h2>
      <p className="find-body">Say which rooms can't hold two things at once, and how much setup time to allow before each booking. Rooms come from Planning Center Calendar; nothing there changes.</p>
      {rooms.length === 0 && <p className="small">Your rooms show here after a check that includes rooms. Turn that on in Settings.</p>}
      {rooms.map(room => {
        const rule = roomRule(room.room_id), name = room.name ?? "Unnamed room";
        return <div className="row rule-row" key={room.room_id}>
          <label htmlFor={`room-${room.room_id}`}>{name}</label>
          {/* The rule and its setup time are one group beside the room's name: in a narrow window the setup time wraps
              under the rule, and the number and its words always stay together. */}
          <div className="rule-room-controls">
            <select id={`room-${room.room_id}`} className="input" value={rule ? "exclusive" : "none"}
              onChange={e => setRoom(room.room_id, e.target.value === "exclusive" ? { setup_minutes: rule?.setup_minutes ?? 0 } : null)}>
              <option value="none">No rule set</option><option value="exclusive">Not shared</option>
            </select>
            <span className="rule-setup">
              <input type="number" min={0} max={240} aria-label={`Setup minutes for ${name}`} value={rule?.setup_minutes ?? 0} disabled={!rule}
                onChange={e => setRoom(room.room_id, { setup_minutes: Math.max(0, Math.min(240, Math.round(Number(e.target.value)) || 0)) })} />
              <span aria-hidden="true">minutes of setup</span>
            </span>
          </div>
        </div>;
      })}
      {rooms.length > 0 && <p className="small">For a room set as not shared, Ozzie counts its setup time before each booking and reads Calendar's own conflict records. An overlap Calendar lists as not yet resolved shows as Room use needs review. Overlaps in a room with no rule set, or that Ozzie can't confirm, show as Worth a look.</p>}
    </section></>}
    {notice}
    <FromYourCards feedback={controls} />
    {/* Sharing rules saves and opens a file through the Mac's own windows (rules_file.rs, macOS only): not on a phone yet. */}
    {here && !onPhone() && <RulesShare rules={rules} onChange={onChange} here={here} {...(panels ? { panels } : {})} />}
    {/* The AI's procedures read Planning Center's checks only (Ask, jobs, who could help): not shown for another system. */}
    {!other && procedures && procedures.length > 0 && <HowOzzieChecks procedures={procedures} focus={focus} day={procedureDay} />}
  </div>;
}

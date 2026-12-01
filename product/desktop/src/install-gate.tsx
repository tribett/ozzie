// "Move Ozzie to your Applications folder" (issue 63): shown before anything else only where Ozzie can't keep itself up
// to date or start with the Mac: run from a disk image or macOS's temporary place (owner, 2026-12-01), and never when
// the login item opened it. Its own component around the whole app (main.tsx), apart from the first-run screens, which
// stay as they are: "Not now" shows the app as usual for this launch. Words in install-place.ts; native code does the
// move (install_place.rs).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { asksToMove, canTryAgain, INSTALL_GATE, installPlace, isProblem, leaving, movedLine, MOVING, STATUS_WAIT_MS, type InstallPlaceApi, type Moved, type PlaceView } from "./install-place.js";
import "./hearth.css";
import "./styles.css";
import "./install-gate.css";

/** Dark appearance follows this Mac's setting, live, as in the app (Hearth's dark tokens under `.oz.dark`). */
function useDark(): boolean {
  const query = () => typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const [dark, setDark] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const q = query();
    if (!q) return;
    const changed = () => setDark(q.matches);
    q.addEventListener?.("change", changed);
    return () => q.removeEventListener?.("change", changed);
  }, []);
  return dark;
}

/**
 * The question itself: the approved title and line, Move Ozzie to Applications and Not now. Two live regions are always
 * there, a status and an alert, so a screen reader hears what is put in them; after an ending that needs the person
 * (in use, taken, failed), the focus moves to it.
 */
export function MoveScreen({ onMove, onNotNow, busy, moved }: { onMove: () => void; onNotNow: () => void; busy: boolean; moved: Moved | null }) {
  const title = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: false }); }, []);
  const problem = !busy && isProblem(moved);
  useEffect(() => { if (problem) alert.current?.focus({ preventScroll: false }); }, [problem, moved]);
  const line = busy ? MOVING : movedLine(moved);
  return <section className="ig-screen" aria-labelledby="ig-title">
    <div className="ig-picture" aria-hidden="true">
      <span className="ig-tile"><img src="/ozzie.svg" alt="" /></span>
      <span className="ig-arrow" />
      <span className="ig-tile ig-tile-text">Applications</span>
    </div>
    <h1 id="ig-title" className="ig-title" tabIndex={-1} ref={title}>{INSTALL_GATE.title}</h1>
    <p className="ig-body">{INSTALL_GATE.body}</p>
    <p id="ig-status" className="ig-note" role="status">{!problem && line ? line : ""}</p>
    <p id="ig-alert" className={problem ? "ig-note ig-problem" : "ig-note"} role="alert" tabIndex={-1} ref={alert}>{problem && line ? line : ""}</p>
    {!leaving(moved) && <div className="ig-actions">
      {canTryAgain(moved) && <button type="button" className="btn btn-primary ig-primary" disabled={busy} onClick={onMove}>{INSTALL_GATE.move}</button>}
      <button type="button" className="ig-link" disabled={busy} onClick={onNotNow}>{INSTALL_GATE.notNow}</button>
    </div>}
  </section>;
}

/**
 * Around the whole app: asks native code whether to ask, then shows either the question or `children`. Nothing of the app
 * is mounted while the question shows. When the answer can't be had within STATUS_WAIT_MS (a browser preview, tests, a
 * native side that doesn't answer), the app shows as usual.
 */
export function InstallGate({ children, api = installPlace }: { children: ReactNode; api?: InstallPlaceApi }) {
  const [state, setState] = useState<"looking" | "asking" | "through">("looking");
  const [busy, setBusy] = useState(false);
  const [moved, setMoved] = useState<Moved | null>(null);
  const dark = useDark();
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<PlaceView>((_, reject) => { timer = setTimeout(() => reject(new Error("no answer")), STATUS_WAIT_MS); });
    Promise.race([api.status(), late]).then(view => { if (live) setState(asksToMove(view) ? "asking" : "through"); }, () => { if (live) setState("through"); })
      .finally(() => clearTimeout(timer));
    return () => { live = false; clearTimeout(timer); };
  }, [api]);
  if (state === "through") return <>{children}</>;
  if (state === "looking") return null;
  const move = () => {
    if (busy) return;
    setBusy(true);
    setMoved(null);
    api.move().then(result => {
      setBusy(false);
      if (result === "not-needed") setState("through"); else setMoved(result);
    }, () => { setBusy(false); setMoved("failed"); });
  };
  return <div className={`oz app${dark ? " dark" : ""}`}>
    <main className="ig">
      <MoveScreen busy={busy} moved={moved} onMove={move} onNotNow={() => setState("through")} />
    </main>
  </div>;
}

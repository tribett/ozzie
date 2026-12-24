import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { InstallGate } from "./install-gate.js";
import { markPhone, onPhone } from "./phone.js";
import { startDeviceStorage } from "./device-storage.js";
// The phone apps' safe areas and header (phone.ts); before the first render, so nothing draws under the status bar.
markPhone(document.documentElement, navigator, screen, "ozzieOnIPad" in window);
// On a phone, the page's stored values and watch.json are brought in line before the first render, so the page starts
// from what a check while Ozzie is closed left (device-storage.ts). It never throws and waits a few seconds at most; the
// Mac skips it and renders as before.
if (onPhone()) await startDeviceStorage();
// "Move Ozzie to your Applications folder" comes before anything else when Ozzie wasn't opened from Applications (issue 63).
createRoot(document.getElementById("root")!).render(<React.StrictMode><InstallGate><App /></InstallGate></React.StrictMode>);

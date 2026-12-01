import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { InstallGate } from "./install-gate.js";
// "Move Ozzie to your Applications folder" comes before anything else when Ozzie wasn't opened from Applications (issue 63).
createRoot(document.getElementById("root")!).render(<React.StrictMode><InstallGate><App /></InstallGate></React.StrictMode>);

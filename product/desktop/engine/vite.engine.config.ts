// Bundles the findings engine (findings.ts) into one classic script with no imports, for a check while Ozzie is closed:
// product/desktop/engine/dist-engine/ozzie-engine.js (git-ignored). The global `OzzieEngine` holds findings.ts's
// exports. Built for the same browsers as the page (Vite's default target), so a phone that runs the page runs this.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    lib: { entry: fileURLToPath(new URL("./findings.ts", import.meta.url)), formats: ["iife"], name: "OzzieEngine", fileName: () => "ozzie-engine.js" },
    // Build output, named by path so it isn't read as a source reference.
    outDir: join(dirname(fileURLToPath(import.meta.url)), "dist-engine"),
    emptyOutDir: true,
    minify: false,
    copyPublicDir: false,
  },
});

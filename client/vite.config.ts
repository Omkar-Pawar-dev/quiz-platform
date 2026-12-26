import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { execFileSync } from "node:child_process";

if (!process.env.VITE_COMMIT_SHA) {
  process.env.VITE_COMMIT_SHA = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
}

export default defineConfig({
  base: process.env.VITE_BASE || "/",
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    allowedHosts: [".adcproxy.io"],
  },
});

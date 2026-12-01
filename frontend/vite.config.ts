import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// TLS comes from DEVTRACE_TLS_CERT/DEVTRACE_TLS_KEY, or else the mkcert files the README creates in
// .local/tls. The served origin must appear in the API's CORS_ORIGINS, so it is printed at startup.
const localTls = (name: string) => fileURLToPath(new URL("../.local/tls/" + name, import.meta.url));
function tls() {
  const cert = process.env.DEVTRACE_TLS_CERT, key = process.env.DEVTRACE_TLS_KEY;
  if (!!cert !== !!key) throw new Error("Set both DEVTRACE_TLS_CERT and DEVTRACE_TLS_KEY, or neither.");
  if (cert && key) return { cert: readFileSync(cert), key: readFileSync(key) };
  const defaults = [localTls("localhost.pem"), localTls("localhost-key.pem")];
  if (defaults.every(path => existsSync(path))) return { cert: readFileSync(defaults[0]), key: readFileSync(defaults[1]) };
  return undefined;
}

export default defineConfig(({ command, mode }) => {
  const https = command === "serve" && mode !== "test" ? tls() : undefined;
  if (command === "serve" && mode !== "test") {
    const origin = (https ? "https" : "http") + "://localhost:5173";
    console.info(`DevTrace frontend origin: ${origin} (the API's CORS_ORIGINS must list exactly this origin)`);
  }
  return {
    plugins: [react()],
    // Keep font files external: the production CSP intentionally permits only same-origin fonts.
    build: { assetsInlineLimit: 0 },
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    server: {
      host: "localhost",
      port: 5173,
      strictPort: true,
      https,
      // DEVTRACE_API_PROXY lets a second stack (e.g. real-backend acceptance) run beside a dev API on :8000.
      proxy: { "/api": { target: process.env.DEVTRACE_API_PROXY ?? "http://127.0.0.1:8000" } }
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      // Playwright specs (e2e/) run in a real browser, not in Vitest.
      include: ["src/**/*.test.{ts,tsx}"],
      globals: true,
      css: true,
      // Explorer tests render React Flow in jsdom; allow headroom on loaded Windows machines.
      testTimeout: 15000
    }
  };
});

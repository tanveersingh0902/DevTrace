import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
    https: process.env.DEVTRACE_TLS_CERT && process.env.DEVTRACE_TLS_KEY ? {
      cert: readFileSync(process.env.DEVTRACE_TLS_CERT),
      key: readFileSync(process.env.DEVTRACE_TLS_KEY)
    } : undefined,
    proxy: { "/api": { target: "http://127.0.0.1:8000" } }
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    globals: true,
    css: true
  }
});

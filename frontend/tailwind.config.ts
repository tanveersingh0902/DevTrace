import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";
// Generated from design-system/tokens/tokens.json by design-system/scripts/build-tokens.mjs. Do not edit.
import preset from "./tailwind.preset.js";

export default {
  presets: [preset as Config],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // Legacy alias kept for the pre-AURA stylesheet; resolves to the level-2 elevation token.
      boxShadow: { panel: "var(--dt-shadow-md)" }
    }
  },
  plugins: [animate]
} satisfies Config;

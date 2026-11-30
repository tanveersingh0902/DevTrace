import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // tailwind.preset.js is generated from design-system/tokens/tokens.json.
  { ignores: ["dist", "coverage", "node_modules", "tailwind.preset.js"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      // The two established hook rules. The v7 React Compiler rules are not enabled: this codebase does not use the compiler.
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }]
    }
  },
  {
    files: ["**/*.test.{ts,tsx}", "src/test/**"],
    languageOptions: { globals: { ...globals.browser, ...globals.node, ...globals.vitest } }
  },
  { files: ["*.config.{js,ts}", "scripts/**/*.{js,mjs}", "e2e/**/*.ts"], languageOptions: { globals: { ...globals.node } } },
  // Playwright fixtures call a function named use(); it is not a React hook.
  { files: ["e2e/**/*.ts"], rules: { "react-hooks/rules-of-hooks": "off" } }
);

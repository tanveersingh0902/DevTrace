/**
 * Syntax highlighting with Shiki (AURA 6, design-system/integrations.md#shiki).
 *
 * Security review: repository-controlled text is (1) passed through `safeText` by the caller, (2) tokenised by Shiki's
 * JavaScript regex engine (no WASM, no eval), and (3) rendered by React as text nodes with a CSS-variable colour.
 * Shiki's HTML output is never used, so no markup from the source can reach the DOM.
 *
 * Fine-grained bundle: core + JS engine + TS/TSX/JS/JSON/Python grammars + one CSS-variables theme, loaded on first use in its
 * own chunk. Colours come from --dt- tokens via the --shiki-* variables in styles.css, so both themes work.
 */
import type { HighlighterCore, ThemedToken } from "shiki/core";

export type Language = "typescript" | "tsx" | "javascript" | "json" | "python";
export type Token = { content: string; color?: string };

let highlighter: Promise<HighlighterCore> | undefined;

function load(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore, createCssVariablesTheme }, { createJavaScriptRegexEngine }] = await Promise.all([
      import("shiki/core"), import("shiki/engine/javascript")]);
    return createHighlighterCore({
      themes: [createCssVariablesTheme({ name: "devtrace", variablePrefix: "--shiki-", fontStyle: true })],
      langs: [import("shiki/langs/typescript.mjs"), import("shiki/langs/tsx.mjs"), import("shiki/langs/javascript.mjs"),
        import("shiki/langs/json.mjs"), import("shiki/langs/python.mjs")],
      engine: createJavaScriptRegexEngine()
    });
  })();
  return highlighter;
}

/** Infers the grammar from a path. Unknown extensions use TypeScript, which tokenises JS-family snippets well. */
export function languageFor(path: string | null | undefined): Language {
  const ext = (path ?? "").split(".").pop()?.toLowerCase();
  if (ext === "tsx" || ext === "jsx") return "tsx";
  if (ext === "js" || ext === "mjs" || ext === "cjs") return "javascript";
  if (ext === "json") return "json";
  if (ext === "py" || ext === "pyi") return "python";
  return "typescript";
}

/** Tokenises code into lines of coloured tokens. Bounded: snippets above 20 000 characters are not highlighted. */
export async function highlight(code: string, language: Language): Promise<Token[][] | undefined> {
  if (code.length > 20_000) return undefined;
  const core = await load();
  const lines: ThemedToken[][] = core.codeToTokensBase(code, { lang: language, theme: "devtrace" });
  return lines.map(line => line.map(token => ({ content: token.content, color: token.color })));
}

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { highlight, languageFor, type Token } from "@/lib/highlight";
import { CopyButton } from "./patterns/Primitives";

/**
 * Read-only code excerpt. Renders the plain text immediately, then upgrades to Shiki tokens when the highlighter chunk
 * has loaded. `code` must already be passed through `safeText`. Optional `startLine` shows one-based line numbers.
 */
export function CodeBlock({ code, path, startLine, className, label = "Code excerpt", copy = true }: {
  code: string; path?: string | null; startLine?: number | null; className?: string; label?: string; copy?: boolean;
}) {
  const [tokens, setTokens] = useState<{ code: string; lines: Token[][] }>();
  useEffect(() => {
    let active = true;
    highlight(code, languageFor(path)).then(lines => { if (active && lines) setTokens({ code, lines }); }, () => undefined);
    return () => { active = false; };
  }, [code, path]);
  const lines = tokens?.code === code ? tokens.lines : undefined;
  const plain = code.split("\n");
  return <figure className={cn("group relative min-w-0", className)}>
    <figcaption className="sr-only">{label}</figcaption>
    {copy && <CopyButton value={code} label="Copy code" className="absolute right-1.5 top-1.5 bg-surface-2/90 opacity-0 transition-opacity duration-fast
      focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"/>}
    <pre data-highlighted={!!lines} tabIndex={0} role="region" aria-label={label} className="evidence code-block max-h-64 overflow-auto rounded-md border border-border bg-canvas p-3 font-mono text-code-sm leading-5 text-[var(--shiki-foreground)]"><code>
      {(lines ?? plain.map(text => [{ content: text }] as Token[])).map((line, index) => <span key={index} className="block min-h-5 whitespace-pre-wrap break-all">
        {startLine != null && <span aria-hidden className="mr-3 inline-block w-8 select-none text-right text-fg-disabled">{startLine + index}</span>}
        {line.map((token, i) => <span key={i} style={token.color ? { color: token.color } : undefined}>{token.content}</span>)}
      </span>)}
    </code></pre>
  </figure>;
}

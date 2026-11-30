import { Fragment } from "react";
import { CodeBlock } from "@/components/CodeBlock";
import { safeText } from "@/features/explorer/labels";

/** Deliberately inert Markdown subset: no HTML, images, remote resources or model URLs. */
function inline(text: string) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) => part.startsWith("`") ?
    <code key={i} className="rounded bg-surface-3 px-1 font-mono text-code-sm">{part.slice(1, -1)}</code> :
    part.startsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>);
}
export function Markdown({ text }: { text: string }) {
  const chunks = safeText(text, 20000).split(/(```[^\n]*\n[\s\S]*?(?:```|$))/g);
  return <div className="min-w-0 space-y-2 break-words text-body leading-6 text-fg">{chunks.map((chunk, i) => {
    if (chunk.startsWith("```")) {
      const end = chunk.indexOf("\n"), lang = chunk.slice(3, end).trim();
      return <CodeBlock key={i} code={chunk.slice(end + 1).replace(/```$/, "")} path={`snippet.${lang === "json" ? "json" : lang === "javascript" ? "js" : "ts"}`}/>;
    }
    return <div key={i} className="space-y-2">{chunk.split("\n").map((line, j) =>
      /^#{1,4} /.test(line) ? <h3 key={j} className="text-body-strong">{inline(line.replace(/^#+ /, ""))}</h3> :
      /^[-*] /.test(line) ? <p key={j} className="pl-3">• {inline(line.slice(2))}</p> :
      <p key={j}>{inline(line)}</p>)}</div>;
  })}</div>;
}

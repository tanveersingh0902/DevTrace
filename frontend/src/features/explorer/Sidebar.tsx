import { memo, useEffect, useMemo, useState } from "react";
import { ChevronRight, FileCode2, Folder, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FileSummary, GraphEdgeKind, GraphNode, GraphNodeKind } from "../../lib/contracts";
import { EDGE_KINDS, GRAPH_LIMITS, NODE_KINDS, graph, type ProjectionQuery } from "./api";
import { edgeKindLabel, nodeKindLabel, safeText } from "./labels";
import { useRequest } from "./useRequest";

type Scope = { projectId: string; runId: string };
export const SEARCH_DEBOUNCE_MS = 300;
export const SEARCH_INPUT_ID = "explorer-search";

/** Debounced server-side node search. Each new term aborts the previous request. */
export const SearchPanel = memo(function SearchPanel({ scope, onPick }: { scope: Scope; onPick: (node: GraphNode) => void }) {
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const handle = setTimeout(() => setTerm(text.trim().slice(0, 200)), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [text]);
  const results = useRequest(term.length >= 2 ? "search:" + scope.runId + ":" + term : undefined,
    signal => graph.search(scope.projectId, scope.runId, term, signal));
  return <section className="side-section" aria-label="Search">
    <label className="relative">Search nodes
      <Search size={15} className="pointer-events-none absolute bottom-2.5 left-3 text-fg-subtle" aria-hidden/>
      <Input id={SEARCH_INPUT_ID} type="search" value={text} onChange={e => setText(e.target.value)} placeholder="File, symbol or package" aria-keyshortcuts="Control+F Meta+F"
        className="pl-9" maxLength={200} aria-describedby="search-help"/></label>
    <p id="search-help" className="muted text-xs">Matches labels, paths and qualified names across the whole graph.</p>
    {term.length >= 2 && (results.error ? <p role="alert">{results.error}</p> : !results.data ?
      <p className="muted text-sm" aria-live="polite">Searching…</p> : <div aria-live="polite">
        <p className="muted text-xs">{results.data.total} match{results.data.total === 1 ? "" : "es"}
          {results.data.truncated && " · first " + results.data.nodes.length + " shown"}</p>
        <ul className="result-list" aria-label="Search results">{results.data.nodes.map(node => <li key={node.id}>
          <button type="button" onClick={() => onPick(node)} className="result-row">
            <span className="pill">{nodeKindLabel[node.kind]}</span>
            <span className="min-w-0"><span className="block truncate">{safeText(node.label, 80)}</span>
              <span className="block truncate font-mono text-xs text-fg-subtle">{safeText(node.path, 200)}</span></span>
          </button></li>)}</ul></div>)}
  </section>;
});

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value];
}

export const FilterPanel = memo(function FilterPanel({ query, caps, onChange }: {
  query: ProjectionQuery; caps: { nodes: number; edges: number }; onChange: (query: ProjectionQuery) => void
}) {
  const [nodes, setNodes] = useState(String(query.maxNodes));
  const [edges, setEdges] = useState(String(query.maxEdges));
  useEffect(() => { setNodes(String(query.maxNodes)); setEdges(String(query.maxEdges)); }, [query.maxNodes, query.maxEdges]);
  const apply = () => onChange({ ...query,
    maxNodes: Math.max(1, Math.min(Number(nodes) || 1, caps.nodes)),
    maxEdges: Math.max(1, Math.min(Number(edges) || 1, caps.edges)) });
  return <section className="side-section" aria-label="Filters">
    <fieldset className="choice-group"><legend>Node kinds</legend>
      {NODE_KINDS.map(kind => <label key={kind} className="choice"><input type="checkbox" checked={query.kinds.includes(kind)}
        disabled={query.kinds.length === 1 && query.kinds.includes(kind)}
        onChange={() => onChange({ ...query, kinds: toggle<GraphNodeKind>(query.kinds, kind) })}/>{nodeKindLabel[kind]}</label>)}
    </fieldset>
    <fieldset className="choice-group"><legend>Relationship kinds</legend>
      {EDGE_KINDS.map(kind => <label key={kind} className="choice"><input type="checkbox" checked={query.edgeKinds.includes(kind)}
        disabled={query.edgeKinds.length === 1 && query.edgeKinds.includes(kind)}
        onChange={() => onChange({ ...query, edgeKinds: toggle<GraphEdgeKind>(query.edgeKinds, kind) })}/>{edgeKindLabel[kind]}</label>)}
    </fieldset>
    <label className="choice"><input type="checkbox" checked={query.excludeTypeOnly}
      onChange={e => onChange({ ...query, excludeTypeOnly: e.target.checked })}/>Hide type-only relationships</label>
    <form className="grid grid-cols-2 gap-2" noValidate onSubmit={e => { e.preventDefault(); apply(); }}>
      <label>Max nodes<Input type="number" min={1} max={caps.nodes} value={nodes} onChange={e => setNodes(e.target.value)}/></label>
      <label>Max edges<Input type="number" min={1} max={caps.edges} value={edges} onChange={e => setEdges(e.target.value)}/></label>
      <Button type="submit" variant="secondary" className="col-span-2">Apply limits</Button>
    </form>
    <p className="muted text-xs">Server caps: {caps.nodes} nodes, {caps.edges} edges, depth {GRAPH_LIMITS.maxDepth}.</p>
  </section>;
});

type Tree = { dirs: Map<string, Tree>; files: FileSummary[] };
function buildTree(files: FileSummary[]): Tree {
  const root: Tree = { dirs: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split("/");
    let node = root;
    for (const part of parts.slice(0, -1)) {
      let next = node.dirs.get(part);
      if (!next) node.dirs.set(part, next = { dirs: new Map(), files: [] });
      node = next;
    }
    node.files.push(file);
  }
  return root;
}

function TreeLevel({ tree, visible, selected, onPick, depth }: {
  tree: Tree; visible: Set<string>; selected?: string; onPick: (path: string) => void; depth: number
}) {
  const dirs = [...tree.dirs.entries()].sort(([a], [b]) => a.localeCompare(b));
  return <ul className={depth ? "tree-level" : undefined} aria-label={depth ? undefined : "Files"}>
    {dirs.map(([name, child]) => <li key={name}>
      <details open={depth < 1}><summary className="tree-row"><ChevronRight size={13} className="tree-chevron" aria-hidden/>
        <Folder size={14} aria-hidden className="text-fg-subtle"/>{safeText(name, 80)}</summary>
        <TreeLevel tree={child} visible={visible} selected={selected} onPick={onPick} depth={depth + 1}/></details>
    </li>)}
    {tree.files.map(file => <li key={file.path}>
      <button type="button" className={"tree-row tree-file" + (file.path === selected ? " tree-file-selected" : "")}
        onClick={() => onPick(file.path)} title={safeText(file.path, 1000)} aria-current={file.path === selected || undefined}>
        <FileCode2 size={14} aria-hidden className={visible.has(file.path) ? "text-highlight-fg" : "text-fg-subtle"}/>
        <span className="truncate">{safeText(file.path.split("/").at(-1), 80)}</span>
        {file.status !== "parsed" && <span className="pill">{safeText(file.status, 16)}</span>}
      </button></li>)}
  </ul>;
}

/** Paginated analyzed-file inventory (100 per page) grouped into a directory tree. */
export const FileTree = memo(function FileTree({ scope, visible, selected, onPick }: {
  scope: Scope; visible: Set<string>; selected?: string; onPick: (path: string) => void
}) {
  const [pages, setPages] = useState<FileSummary[][]>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const page = useRequest("files:" + scope.runId + ":" + (cursor ?? ""), signal => graph.files(scope.projectId, scope.runId, cursor, signal));
  useEffect(() => {
    if (page.data) setPages(previous => previous.length && !cursor ? [page.data!.items] : [...previous, page.data!.items]);
  }, [page.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const files = useMemo(() => pages.flat(), [pages]);
  const tree = useMemo(() => buildTree(files), [files]);
  const total = page.data?.total ?? page.previous?.total;
  return <section className="side-section" aria-label="File tree">
    <h3 className="side-title">Files {total !== undefined && total !== null && <span className="muted">({files.length} of {total})</span>}</h3>
    <p className="muted text-xs">Highlighted files are in the current view.</p>
    {page.error && <p role="alert">{page.error}</p>}
    {files.length ? <div className="tree"><TreeLevel tree={tree} visible={visible} selected={selected} onPick={onPick} depth={0}/></div>
      : !page.error && <p className="muted text-sm">Loading files…</p>}
    {page.data?.next_cursor && <Button variant="ghost" onClick={() => setCursor(page.data!.next_cursor!)}>Load more files</Button>}
  </section>;
});

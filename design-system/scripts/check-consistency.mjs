// Checks the design system for internal consistency and against the real frontend code.
// Writes validation/consistency-report.md; exits 1 on any failure. Usage: node design-system/scripts/check-consistency.mjs
import { readFileSync, readdirSync, existsSync, statSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname, relative, resolve as resolvePath, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { DS, ROOT, loadTokens, flatten } from "./lib.mjs";

const results = [];
const check = (name, problems, detail = "") => results.push({ name, problems, detail });
const walk = dir => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const rel = p => relative(ROOT, p).split(sep).join("/");
const read = p => readFileSync(p, "utf8");
// The generated consistency report quotes past problems, so it is never scanned itself.
const docs = [...walk(DS).filter(f => f.endsWith(".md") && !f.endsWith("consistency-report.md")),
  ...walk(join(ROOT, "docs", "ui-ux")).filter(f => f.endsWith(".md"))];
const dsDocs = docs.filter(f => f.startsWith(DS));

// 1. Required structure
const required = ["MASTER.md", "tokens/tokens.json", "tokens/tokens.css", "tokens/tailwind.preset.js", "foundations/color.md",
  "foundations/typography.md", "foundations/layout.md", "standards/components.md", "standards/interaction.md", "standards/motion.md",
  "standards/accessibility.md", "patterns/navigation.md", "patterns/command-palette.md", "patterns/workspaces.md", "patterns/graphs.md",
  "patterns/analytics.md", "integrations.md", "figma/README.md", "pages/auth.md", "pages/dashboard.md", "pages/project.md",
  "pages/repositories.md", "pages/explorer-dependencies.md", "pages/explorer-flow.md", "validation/contrast-report.md",
  "validation/dependency-compatibility.md"];
check("Required files present", required.filter(f => !existsSync(join(DS, f))).map(f => "missing " + f), required.length + " files");

// 2. Generated outputs current
const build = spawnSync(process.execPath, [join(DS, "scripts", "build-tokens.mjs"), "--check"], { encoding: "utf8" });
check("Generated tokens.css, tailwind.preset.js and color tables match tokens.json", build.status === 0 ? [] : [build.stderr.trim()]);

// 3. Theme parity + reference resolution
const tree = loadTokens();
const parity = [];
let flat = {};
try {
  for (const theme of ["dark", "light"]) flat[theme] = new Map(flatten(tree, tree.theme[theme]).map(t => [t.path.join("."), t.type]));
  flatten(tree, tree.core);
  for (const [a, b] of [["dark", "light"], ["light", "dark"]])
    for (const [path, type] of flat[a]) {
      if (!flat[b].has(path)) parity.push(`theme.${a}.${path} has no theme.${b} counterpart`);
      else if (flat[b].get(path) !== type) parity.push(`type mismatch at ${path}`);
    }
} catch (error) { parity.push(error.message); }
check("Dark/light token parity and reference resolution", parity, (flat.dark?.size ?? 0) + " semantic tokens per theme");

// 4. Every --dt-* name mentioned in docs exists
const css = read(join(DS, "tokens", "tokens.css"));
const defined = new Set([...css.matchAll(/(--dt-[a-z0-9-]+):/g)].map(m => m[1]));
const unknownVars = [];
for (const file of docs) for (const m of read(file).matchAll(/--dt-[a-z0-9-]*[a-z0-9]/g)) {
  const next = read(file).slice(m.index + m[0].length, m.index + m[0].length + 2);
  if (/^[{*(]|^\.\.|^-\*|^-\{/.test(next) || m[0].endsWith("-")) continue; // pattern notation such as --dt-z-{…} or --dt-chart-1..6
  if (!defined.has(m[0])) unknownVars.push(`${rel(file)}: ${m[0]}`);
}
check("Every --dt-* variable named in docs exists", [...new Set(unknownVars)], defined.size + " variables defined");

// 5. Relative links and anchors resolve
const slug = text => text.trim().toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s/g, "-");
const anchors = file => new Set(read(file).split("\n").filter(l => /^#{1,6}\s/.test(l)).map(l => slug(l.replace(/^#+\s/, ""))));
const badLinks = [];
let linkCount = 0;
for (const file of docs) {
  const text = read(file).replace(/```[\s\S]*?```/g, "");
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1];
    if (/^(https?:|mailto:)/.test(target)) continue;
    linkCount++;
    const [path, hash] = target.split("#");
    const dest = path ? resolvePath(dirname(file), path) : file;
    if (!existsSync(dest)) { badLinks.push(`${rel(file)} → ${target} (missing file)`); continue; }
    if (hash && dest.endsWith(".md") && !anchors(dest).has(hash)) badLinks.push(`${rel(file)} → ${target} (missing anchor)`);
  }
}
check("Relative links and heading anchors resolve", badLinks, linkCount + " links checked");

// 6. No raw hex colours outside foundations/MASTER/validation
const hexAllowed = ["MASTER.md", "foundations/color.md", "validation/"];
const hexHits = [];
for (const file of dsDocs) {
  const r = relative(DS, file).split(sep).join("/");
  if (hexAllowed.some(a => r.startsWith(a))) continue;
  for (const m of read(file).matchAll(/#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?\b/g)) hexHits.push(`${r}: ${m[0]}`);
}
check("No raw hex colours in standards, patterns, pages, integrations or figma docs", hexHits);

// 7. Preserved-contract labels exist in frontend source
const src = walk(join(ROOT, "frontend", "src")).filter(f => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f)).map(read).join("\n");
const missing = [];
let labels = 0;
for (const file of dsDocs.filter(f => f.includes(sep + "pages" + sep))) {
  for (const block of read(file).matchAll(/```contract\n([\s\S]*?)```/g))
    for (const line of block[1].split("\n").map(l => l.trim()).filter(Boolean)) {
      labels++;
      if (!src.includes(line)) missing.push(`${rel(file)}: "${line}"`);
    }
}
check("Preserved-contract labels exist verbatim in frontend/src", missing, labels + " labels across 6 page specs");

// 8. Status vocabulary covers every domain status in contracts.ts
const contracts = read(join(ROOT, "frontend", "src", "lib", "contracts.ts"));
const union = name => (contracts.match(new RegExp(`type ${name} = ([^;]+);`))?.[1] ?? "").match(/"([^"]+)"/g)?.map(s => s.slice(1, -1)) ?? [];
const statuses = [...union("RepositoryStatus"), ...union("JobStatus"), ...union("AnalysisStatus")];
const colorDoc = read(join(DS, "foundations", "color.md"));
const vocab = colorDoc.split("### Status vocabulary")[1]?.split("\n## ")[0] ?? "";
check("Status vocabulary maps every RepositoryStatus, JobStatus and AnalysisStatus",
  statuses.length ? statuses.filter(s => !new RegExp(`\\b${s}\\b`).test(vocab)).map(s => "unmapped " + s) : ["could not parse contracts.ts"],
  statuses.length + " values");

// 9. Lucide icons named in the graph pattern exist in the installed lucide-react
const lucideTypes = join(ROOT, "frontend", "node_modules", "lucide-react", "dist", "lucide-react.d.ts");
const graphs = read(join(DS, "patterns", "graphs.md"));
const icons = [...graphs.matchAll(/\| `([A-Z][A-Za-z0-9]+)` \|/g)].map(m => m[1]);
if (existsSync(lucideTypes)) {
  const types = read(lucideTypes);
  check("Lucide icons named in patterns/graphs.md exist in the installed lucide-react",
    icons.filter(i => !new RegExp(`declare const ${i}:`).test(types)).map(i => "missing icon " + i), icons.join(", "));
} else check("Lucide icons named in patterns/graphs.md exist", [], "skipped: frontend/node_modules not installed");

// 10. Preset compiles with the installed Tailwind 3.4
const tw = join(ROOT, "frontend", "node_modules", "tailwindcss", "lib", "cli.js");
if (existsSync(tw)) {
  const dir = mkdtempSync(join(tmpdir(), "dt-preset-"));
  const sample = "bg-canvas bg-surface-1/80 text-fg-muted border-input bg-brand-solid text-brand-fg bg-primary bg-accent ring-ring text-h1 text-metric rounded-lg shadow-glow duration-fast ease-standard z-modal bg-aurora h-header stroke-graph-file fill-chart-1";
  writeFileSync(join(dir, "sample.html"), `<div class="${sample}"></div>`);
  writeFileSync(join(dir, "in.css"), "@tailwind utilities;\n");
  writeFileSync(join(dir, "tailwind.config.mjs"), `import preset from ${JSON.stringify(pathToFileURL(join(DS, "tokens", "tailwind.preset.js")).href)};\n` +
    `export default { presets: [preset], content: [${JSON.stringify(join(dir, "sample.html").split(sep).join("/"))}] };\n`);
  const run = spawnSync(process.execPath, [tw, "-c", join(dir, "tailwind.config.mjs"), "-i", join(dir, "in.css"), "-o", join(dir, "out.css")],
    { encoding: "utf8", cwd: join(ROOT, "frontend") });
  const out = existsSync(join(dir, "out.css")) ? read(join(dir, "out.css")) : "";
  const absent = sample.split(" ").filter(c => !out.includes("." + c.replace("/", "\\/")));
  check("Tailwind preset compiles with the installed Tailwind 3.4 and emits every sampled class",
    run.status !== 0 ? [run.stderr.trim().split("\n").at(-1)] : absent.map(c => "not emitted: " + c), sample.split(" ").length + " classes");
  rmSync(dir, { recursive: true, force: true });
} else check("Tailwind preset compiles", [], "skipped: frontend/node_modules not installed");

// Report
const failed = results.filter(r => r.problems.length);
const lines = ["# Consistency report", "", "Generated by `design-system/scripts/check-consistency.mjs`. Checks the design system against itself and against `frontend/`.", "",
  "| Check | Result | Detail |", "| --- | --- | --- |",
  ...results.map(r => `| ${r.name} | ${r.problems.length ? "**FAIL** (" + r.problems.length + ")" : "Pass"} | ${r.detail} |`), ""];
for (const r of failed) lines.push(`## ${r.name}`, "", ...r.problems.map(p => "- " + p), "");
lines.push(failed.length ? `**${failed.length} of ${results.length} checks failed.**` : `**All ${results.length} checks pass.**`, "");
writeFileSync(join(DS, "validation", "consistency-report.md"), lines.join("\n"));
for (const r of results) console.log((r.problems.length ? "FAIL " : "pass ") + r.name + (r.problems.length ? "\n  - " + r.problems.slice(0, 10).join("\n  - ") : ""));
process.exit(failed.length ? 1 : 0);

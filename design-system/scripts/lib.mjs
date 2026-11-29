// Shared helpers for the DevTrace design-system scripts. Zero dependencies (Node >= 20).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const DS = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ROOT = join(DS, "..");
export const THEMES = ["dark", "light"];

export function loadTokens() {
  return JSON.parse(readFileSync(join(DS, "tokens", "tokens.json"), "utf8"));
}

const get = (tree, path) => path.split(".").reduce((node, key) => node?.[key], tree);

/** Resolves "{a.b.c}" references recursively; throws on a missing or circular reference. */
export function resolve(tree, value, seen = new Set()) {
  if (typeof value === "string") {
    const whole = value.match(/^\{([^}]+)\}$/);
    if (whole) {
      if (seen.has(whole[1])) throw new Error("Circular reference " + whole[1]);
      const target = get(tree, whole[1]);
      if (!target || !("$value" in target)) throw new Error("Unresolved reference {" + whole[1] + "}");
      return resolve(tree, target.$value, new Set([...seen, whole[1]]));
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(item => resolve(tree, item, seen));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(tree, v, seen)]));
  return value;
}

/** Flattens a token group into [{ path: ["bg","canvas"], type, value, description }]. */
export function flatten(tree, group, prefix = []) {
  const out = [];
  for (const [key, node] of Object.entries(group)) {
    if (key.startsWith("$")) continue;
    if (node && typeof node === "object" && "$value" in node)
      out.push({ path: [...prefix, key], type: node.$type, value: resolve(tree, node.$value), description: node.$description });
    else if (node && typeof node === "object") out.push(...flatten(tree, node, [...prefix, key]));
  }
  return out;
}

/** CSS custom property name for a semantic path; a trailing "default" is dropped (fg.default → --dt-fg). */
export const varName = path => "--dt-" + path.filter((part, i) => !(part === "default" && i === path.length - 1)).join("-");

// ---------- colour maths (WCAG 2.x) ----------
export function parseHex(hex) {
  const h = hex.replace("#", "");
  const n = [0, 2, 4, 6].map(i => (h.length > i ? parseInt(h.slice(i, i + 2), 16) : 255));
  return { r: n[0], g: n[1], b: n[2], a: h.length === 8 ? n[3] / 255 : 1 };
}
export const isOpaque = hex => parseHex(hex).a === 1;
export const channels = hex => { const { r, g, b } = parseHex(hex); return `${r} ${g} ${b}`; };
export function cssColor(hex) {
  const { r, g, b, a } = parseHex(hex);
  return a === 1 ? `${r} ${g} ${b}` : `rgb(${r} ${g} ${b} / ${+a.toFixed(3)})`;
}
/** Source-over composite of a (possibly translucent) colour onto an opaque base. */
export function composite(top, base) {
  const t = parseHex(top), b = parseHex(base);
  const mix = (x, y) => Math.round(x * t.a + y * (1 - t.a));
  return "#" + [mix(t.r, b.r), mix(t.g, b.g), mix(t.b, b.b)].map(v => v.toString(16).padStart(2, "0")).join("").toUpperCase();
}
function luminance(hex) {
  const { r, g, b } = parseHex(hex);
  const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export function contrast(fg, bg) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Semantic colour lookup for one theme: semantic("dark", "fg.muted") → "#A1A1AA". */
export function semantic(tree, theme, path) {
  const node = get(tree.theme[theme], path);
  if (!node || !("$value" in node)) throw new Error(`Unknown token theme.${theme}.${path}`);
  return resolve(tree, node.$value);
}

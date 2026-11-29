# Accessibility standards

Target: **WCAG 2.2 AA** on every route, in both themes, at 320 px to 2560 px widths and 200 % zoom.

## Requirements

| Area | Requirement | WCAG | Owner pattern |
| --- | --- | --- | --- |
| Contrast | Text ≥ 4.5:1, large text and non-text UI ≥ 3:1, measured by `validate-contrast.mjs` (168 checks, both themes) | 1.4.3, 1.4.11 | Tokens |
| Colour independence | Status, graph kinds and chart series always have a second cue (label, icon, pattern) | 1.4.1 | StatusBadge, graphs, charts |
| Focus visible | 2 px `--dt-focus-ring` outline with offset on every focusable element; not obscured by sticky header or sheets | 2.4.7, 2.4.11, 2.4.13 | Global focus style |
| Keyboard | Everything operable by keyboard; no traps except modal focus traps with Esc | 2.1.1, 2.1.2 | Radix primitives |
| Character shortcuts | Single-key shortcuts only while the canvas has focus | 2.1.4 | [interaction.md](interaction.md#keyboard-shortcuts) |
| Target size | ≥ 24 × 24 px (≥ 40 px on touch layouts) | 2.5.8 | Button sizes, tree rows, graph toolbar |
| Dragging | Every drag (resize, pan, node move) has a non-drag alternative | 2.5.7 | Resizable handles (arrow keys), zoom buttons, inspector |
| Headings and landmarks | One `h1` per route; `header`, `nav` (labelled "Primary" / "Project"), `main`, `aside` (labelled) | 1.3.1, 2.4.6 | PageHeader, shell |
| Route changes | `document.title` = "{Page} · {Project} · DevTrace"; focus moves to `h1` (tabindex −1) after navigation; a polite live region announces the page | 2.4.2, 4.1.3 | Shell |
| Skip link | "Skip to content" first in tab order; also "Skip to graph" on explorer routes | 2.4.1 | Shell |
| Forms | Visible labels, `aria-describedby` for helper and error text, `aria-invalid`, errors in text | 1.3.1, 3.3.1, 3.3.2 | Field |
| Live regions | One polite region per region of change; errors use `role=alert` once; no duplicate announcements | 4.1.3 | PageState, toasts |
| Tabs | Radix Tabs: `aria-controls`, `aria-labelledby`, arrow-key navigation, roving tabindex | 4.1.2 | Tabs (fixes AURA 0 A-01) |
| Graph | Canvas `role="application"` with a label and instructions; nodes and edges have `aria-label`s (existing). Search, file tree, inspector lists and the relationship list are the **non-visual equivalent**. | 1.1.1, 1.3.1 | graphs.md |
| Charts | Every chart has a visible title, a text summary and a data table toggle | 1.1.1 | analytics.md |
| Motion | `prefers-reduced-motion` honoured; no flashing > 3 / s | 2.3.1, 2.3.3 | motion.md |
| Reflow | No horizontal scroll at 320 px except the graph canvas and wide tables (which scroll in their own region) | 1.4.10 | Layout |
| Text spacing | Layout survives 1.5 line-height, 0.12em letter-spacing, 2× paragraph spacing | 1.4.12 | Avoid fixed heights on text containers |
| Language and names | `lang="en"`; icon-only buttons have `aria-label` + tooltip | 3.1.1, 4.1.2 | IconButton |

## Repository-controlled text

Paths, labels, evidence and names come from analysed repositories. Beyond `safeText` (control and bidi characters
replaced), components must not use such text as an `aria-label` without a static prefix ("File src/a.ts", not "src/a.ts"),
so crafted names cannot impersonate UI controls in assistive technology output.

## Test procedure (every AURA phase gate)

1. `validate-contrast.mjs` passes.
2. axe-core (via the browser harness) on every baseline route in both themes: zero serious or critical issues.
3. Keyboard pass: tab through each route; complete each core workflow (AURA 0 §3.4) without a pointer.
4. Screen reader smoke test (NVDA + Chrome on Windows): sign in, create a project, open a repository, inspect a graph node.
5. 200 % zoom and 320 px width pass on dashboard, repository detail and explorer.
6. Reduced motion on: no transitions longer than 0 ms, and graph viewport moves are instant.

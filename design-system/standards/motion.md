# Motion standards

Motion explains a change of state or place. It is never ambient on working screens.

## Tokens

| Token | Value | Use |
| --- | --- | --- |
| `--dt-duration-instant` | 0 ms | Reduced motion, programmatic jumps |
| `--dt-duration-fast` | 120 ms | Hover, press, focus ring, colour changes, tooltip |
| `--dt-duration-base` | 180 ms | Popover, dropdown, tab indicator, toast enter, accordion |
| `--dt-duration-slow` | 280 ms | Dialog, sheet, panel collapse, graph `fitView` / `setCenter` |
| `--dt-duration-slower` | 400 ms | Route-level content fade, auth brand panel entrance |
| `--dt-ease-standard` | cubic-bezier(0.2, 0.8, 0.2, 1) | Default for enter and move |
| `--dt-ease-emphasized` | cubic-bezier(0.16, 1, 0.3, 1) | Overlays entering, the trace-line sweep |
| `--dt-ease-exit` | cubic-bezier(0.4, 0, 1, 1) | Anything leaving; exits run at about 70 % of the enter duration |

Motion library spring (Motion `transition`): `{ type: "spring", stiffness: 420, damping: 36, mass: 1 }` for panels and
layout shifts. No bounce on working screens.

## Choreography

| Element | Enter | Exit |
| --- | --- | --- |
| Dropdown / popover / tooltip | opacity 0→1 + translateY 4→0 px, `base` | opacity, `fast` |
| Dialog / alert dialog | scrim fade `base`; panel opacity + scale 0.98→1, `slow`, emphasized | reverse, exit easing |
| Sheet / drawer | translate from its edge, `slow`, emphasized | reverse |
| Toast | slide 8 px + fade from the bottom-right, `base` | fade, `fast` |
| Tab / nav indicator (trace line) | slides between items, `base` | n/a |
| List items (new row after create) | fade + 4 px rise, `base`, stagger 20 ms, max 8 items | fade, `fast` |
| Status change (running → succeeded) | badge colour cross-fade `base`; stepper check draws over 180 ms | n/a |
| Graph selection | node ring and halo fade in, `fast`; neighbours dim to 35 % over `base` | reverse |
| Graph viewport | `fitView` / `setCenter` with `slow` duration | n/a |
| Route change | content opacity 0→1 over `base`, no translate | none (instant) |

## Rules

- Animate `transform` and `opacity` only. No animated `width`, `height`, `top` or `box-shadow` on large lists.
- **Never animate individual graph node positions** on layout changes (up to 500 nodes). Recompute, then fade the canvas.
- Loading spinners rotate at most 1 turn / 800 ms. Pulsing "active" dots pulse at most once per 2 s.
- Nothing loops forever on working screens except the active-status dot and the spinner while work is happening.
- Magic UI / Aceternity effects are limited to auth and empty-state art, and stop after one cycle or are static.

## Reduced motion

- `tokens.css` sets every `--dt-duration-*` to 0 ms under `prefers-reduced-motion: reduce`.
- The app root wraps Motion in `<MotionConfig reducedMotion="user">`.
- React Flow `fitView` / `setCenter` / `zoomTo` receive `duration: 0` when reduced motion is on (read `matchMedia` once and subscribe).
- Pulsing dots become static; skeleton shimmer becomes a flat tint; Recharts `isAnimationActive={false}`.
- Never convey meaning through motion alone (for example the active status also has a label and colour).

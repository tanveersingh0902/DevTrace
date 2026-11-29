import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// tailwind-merge must know DevTrace's custom scales (design-system/tokens), otherwise it treats e.g. `text-h1`
// (a font size) and `text-fg` (a colour) as conflicting and silently drops one of them.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["display", "h1", "h2", "h3", "h4", "body-lg", "body", "body-strong", "small", "caption",
        "overline", "code", "code-sm", "metric"] }],
      shadow: [{ shadow: ["xs", "sm", "md", "lg", "glow", "panel"] }],
      z: [{ z: ["base", "raised", "sticky", "rail", "header", "overlay", "modal", "popover", "toast", "tooltip"] }]
    }
  }
});

/** Joins class names and resolves Tailwind conflicts (later wins). Accepts strings, falsy values, arrays and objects. */
export function cn(...classes: ClassValue[]): string {
  return twMerge(clsx(classes));
}

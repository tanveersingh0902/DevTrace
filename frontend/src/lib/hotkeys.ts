import { useEffect, useRef } from "react";

/** True on Apple platforms, where the primary modifier is ⌘ rather than Ctrl. */
export const isApple = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
export const MOD_LABEL = isApple ? "⌘" : "Ctrl";

export type Hotkey = {
  /** `KeyboardEvent.key`, compared case-insensitively (for example "k", "b", "[", "?"). */
  key: string;
  /** Requires Ctrl (or ⌘ on Apple platforms). */
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** Allow the shortcut while an input, textarea, select or contenteditable has focus. Default: only for `mod` shortcuts. */
  inInputs?: boolean;
  /** Claim the key only when this returns true; otherwise the event continues to outer handlers. */
  when?: () => boolean;
  handler: (event: KeyboardEvent) => void;
};

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export function matches(event: KeyboardEvent, hotkey: Hotkey): boolean {
  const mod = isApple ? event.metaKey : event.ctrlKey;
  if (!!hotkey.mod !== mod) return false;
  if (hotkey.alt !== undefined && hotkey.alt !== event.altKey) return false;
  if (!hotkey.mod && !hotkey.alt && event.altKey) return false;
  // Shift is significant only for letters; symbols such as "?" already imply it.
  if (/^[a-z]$/i.test(hotkey.key) && !!hotkey.shift !== event.shiftKey) return false;
  return event.key.toLowerCase() === hotkey.key.toLowerCase();
}

/**
 * Global keyboard shortcuts on `window` (or on `scope` when given). Single-key shortcuts never fire while the user is
 * typing, and shortcuts without a modifier should be scoped to a focused region (WCAG 2.1.4, standards/interaction.md).
 */
export function useHotkeys(hotkeys: Hotkey[], scope?: React.RefObject<HTMLElement | null>, enabled = true, rebind?: unknown) {
  const current = useRef(hotkeys);
  current.current = hotkeys;
  useEffect(() => {
    if (!enabled) return;
    const target: HTMLElement | Window = scope?.current ?? window;
    const listener = (event: Event) => {
      const keyboard = event as KeyboardEvent;
      if (keyboard.defaultPrevented || keyboard.isComposing) return;
      for (const hotkey of current.current) {
        if (!matches(keyboard, hotkey)) continue;
        if (isTypingTarget(keyboard.target) && !(hotkey.inInputs ?? hotkey.mod)) continue;
        if (hotkey.when && !hotkey.when()) continue;
        keyboard.preventDefault();
        hotkey.handler(keyboard);
        return;
      }
    };
    target.addEventListener("keydown", listener);
    return () => target.removeEventListener("keydown", listener);
  }, [scope, enabled, rebind]);
}

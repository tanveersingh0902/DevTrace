import { useSyncExternalStore } from "react";

/** Subscribes to a CSS media query. Returns `fallback` where matchMedia is unavailable. */
export function useMediaQuery(query: string, fallback = false): boolean {
  const subscribe = (listener: () => void) => {
    if (typeof window.matchMedia !== "function") return () => {};
    const media = window.matchMedia(query);
    media.addEventListener?.("change", listener);
    return () => media.removeEventListener?.("change", listener);
  };
  const snapshot = () => typeof window.matchMedia === "function" ? window.matchMedia(query).matches : fallback;
  return useSyncExternalStore(subscribe, snapshot, () => fallback);
}

export const DESKTOP = "(min-width: 1024px)";
export const WIDE = "(min-width: 1280px)";
export const TABLET = "(min-width: 768px)";

import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/cn";
import { useTheme, type ThemePreference } from "@/lib/theme";

const order: ThemePreference[] = ["dark", "light", "system"];
const meta: Record<ThemePreference, { label: string; icon: typeof Moon }> = {
  dark: { label: "Dark", icon: Moon }, light: { label: "Light", icon: Sun }, system: { label: "System", icon: Monitor }
};

/**
 * Lightweight theme control for public pages (landing, auth, showcase): a native button that cycles Dark → Light →
 * System. Same preference store as the signed-in ThemeMenu, without Radix menus in the first-paint bundle.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { preference, setTheme } = useTheme();
  const next = order[(order.indexOf(preference) + 1) % order.length];
  const Icon = meta[preference].icon;
  return <button type="button" onClick={() => setTheme(next)} aria-label={"Theme: " + meta[preference].label}
    title={"Theme: " + meta[preference].label + " (switch to " + meta[next].label + ")"}
    className={cn("grid size-9 place-items-center rounded-md text-fg-muted transition-colors duration-fast hover:bg-surface-3 hover:text-fg", className)}>
    <Icon className="size-4" aria-hidden/>
  </button>;
}

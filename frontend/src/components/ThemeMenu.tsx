import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemePreference } from "@/lib/theme";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger
} from "./ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

const options: { value: ThemePreference; label: string; icon: typeof Moon }[] = [
  { value: "dark", label: "Dark", icon: Moon },
  { value: "light", label: "Light", icon: Sun },
  { value: "system", label: "System", icon: Monitor }
];

/** Theme preference menu: Dark (default), Light or System. Persisted in localStorage and applied before paint by index.html. */
export function ThemeMenu({ className }: { className?: string }) {
  const { preference, resolved, setTheme } = useTheme();
  const Current = resolved === "light" ? Sun : Moon;
  return <DropdownMenu>
    <Tooltip>
      <TooltipTrigger asChild>
        <DropdownMenuTrigger aria-label={"Theme: " + options.find(o => o.value === preference)!.label} className={className ??
          "grid size-9 place-items-center rounded-md text-fg-muted transition-colors duration-fast hover:bg-surface-3 hover:text-fg " +
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"}>
          <Current className="size-4" aria-hidden/>
        </DropdownMenuTrigger>
      </TooltipTrigger>
      <TooltipContent>Theme</TooltipContent>
    </Tooltip>
    <DropdownMenuContent align="end">
      <DropdownMenuLabel>Theme</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={preference} onValueChange={value => setTheme(value as ThemePreference)}>
        {options.map(({ value, label, icon: Icon }) => <DropdownMenuRadioItem key={value} value={value}>
          <Icon aria-hidden/>{label}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

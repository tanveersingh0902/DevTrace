import type { PropsWithChildren } from "react";
import { Braces, Github, LogOut } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { auth } from "../lib/api-client";
import { useAuth } from "../features/auth/useAuth";

export function AppLayout({ children }: PropsWithChildren) {
  const { user } = useAuth();
  // The explorer workspace uses the full viewport width; other pages keep the reading width.
  const wide = /\/runs\/[^/]+$/.test(useLocation().pathname);
  return <div className="min-h-screen">
    <header className="topbar"><div className="shell flex min-h-16 items-center justify-between gap-3">
      <Link className="brand" to="/dashboard"><span className="brand-mark"><Braces size={20}/></span>DevTrace</Link>
      <nav aria-label="Primary navigation" className="actions">
        {user && <><details className="relative"><summary className="nav-action cursor-pointer">{user.display_name}</summary>
          <div className="absolute right-0 z-10 w-56 rounded-lg border border-slate-700 bg-slate-900 p-3 text-sm">
            Account ID<p className="uuid">{user.id}</p></div></details>
          <button className="nav-action" onClick={() => void auth.logout()}><LogOut size={16}/>Sign out</button></>}
        <a aria-label="DevTrace source repository" className="nav-action" href="https://github.com/tanveersingh0902/DevTrace"><Github size={18}/></a>
      </nav>
    </div></header>
    <main className={wide ? "shell-wide py-6" : "shell py-10"}>{children}</main>
  </div>;
}

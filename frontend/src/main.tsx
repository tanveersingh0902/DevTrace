import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

// Self-hosted variable fonts (no third-party font origin): Geist for UI, JetBrains Mono for code and identifiers.
import "@fontsource-variable/geist";
import "@fontsource-variable/jetbrains-mono";
import "./styles/tokens.css";
import "./styles.css";
import { AppRoutes } from "./app/AppRoutes";
// Notifications are never needed for first paint, so Sonner loads in its own chunk.
const Toaster = lazy(() => import("./components/ui/toaster").then(module => ({ default: module.Toaster })));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
    <Suspense fallback={null}><Toaster /></Suspense>
  </StrictMode>
);

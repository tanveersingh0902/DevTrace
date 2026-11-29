/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" includes the internal /design-system showcase in a production build. */
  readonly VITE_ENABLE_SHOWCASE?: string;
  readonly VITE_API_BASE_URL?: string;
}

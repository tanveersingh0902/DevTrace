import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";

// The first explorer test also loads the lazy React Flow chunk, which can exceed the 1 s default
// on a cold Windows run, and Vitest 5 runs more jsdom files in parallel than Vitest 2 did. Queries
// still resolve as soon as the element appears; only a genuinely missing element waits this long.
configure({ asyncUtilTimeout: 8000 });

// The signed-in app is a lazy chunk (AURA 9 bundle budget). Transforming it cold can exceed the query timeout in the
// first test of a file, so it is warmed once per file; React.lazy then resolves from the module cache.
beforeAll(async () => { await import("../app/SignedInApp"); }, 60_000);

// jsdom lacks the layout APIs React Flow measures with. These shims report fixed sizes so nodes render.
class ResizeObserverShim {
  constructor(private callback: ResizeObserverCallback) {}
  observe(target: Element) {
    const size = [{ inlineSize: 1000, blockSize: 700 }];
    this.callback([{ target, contentRect: { width: 1000, height: 700 },
      borderBoxSize: size, contentBoxSize: size, devicePixelContentBoxSize: size } as unknown as ResizeObserverEntry], this);
  }
  unobserve() {}
  disconnect() {}
}
class DOMMatrixReadOnlyShim {
  m22: number;
  constructor(transform?: string) {
    const scale = transform?.match(/scale\(([0-9.]+)\)/)?.[1];
    this.m22 = scale !== undefined ? Number(scale) : 1;
  }
}
globalThis.ResizeObserver ??= ResizeObserverShim as unknown as typeof ResizeObserver;
(globalThis as Record<string, unknown>).DOMMatrixReadOnly ??= DOMMatrixReadOnlyShim;
Object.defineProperties(HTMLElement.prototype, {
  offsetHeight: { configurable: true, get() { return Number.parseFloat(this.style.height) || 64; } },
  offsetWidth: { configurable: true, get() { return Number.parseFloat(this.style.width) || 230; } }
});
(SVGElement.prototype as unknown as { getBBox: () => DOMRect }).getBBox = () => ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect;

// AURA 2: jsdom lacks matchMedia (theme store, reduced motion) and the pointer-capture/scroll APIs Radix overlays call.
if (typeof window.matchMedia !== "function") {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false
    })
  });
}
const elementProto = Element.prototype as unknown as Record<string, unknown>;
elementProto.hasPointerCapture ??= () => false;
elementProto.releasePointerCapture ??= () => {};
elementProto.setPointerCapture ??= () => {};
elementProto.scrollIntoView ??= () => {};

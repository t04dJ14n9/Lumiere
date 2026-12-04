import { JSDOM } from "jsdom";

/** Mount real sheet widgets in jsdom, with DOM events from the same realm. */
export function withSheetWindow(run: (window: JSDOM["window"]) => void): void {
  const { window } = new JSDOM("", { pretendToBeVisual: true });
  const globals = {
    window,
    document: window.document,
    MutationObserver: window.MutationObserver,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
    AbortController: window.AbortController,
    getComputedStyle: window.getComputedStyle,
    requestAnimationFrame: window.requestAnimationFrame,
    cancelAnimationFrame: window.cancelAnimationFrame,
    // Neither sheet mounting nor dragging needs a resize notification here.
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  const previous = Object.entries(globals).map(
    ([name]) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  try {
    for (const [name, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        value,
      });
    }
    run(window);
  } finally {
    window.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) {
        Object.defineProperty(globalThis, name, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    }
  }
}

import { JSDOM } from "jsdom";

/** The window `withDom` gives: jsdom's, whose types differ from the DOM lib's `Window`. */
export type DomWindow = JSDOM["window"];

/**
 * The names the browser provides that the code under test reads from the
 * global scope. jsdom's `addEventListener` takes only its own AbortSignal,
 * so its AbortController replaces Node's for the run.
 */
const GLOBALS = [
  "document",
  "window",
  "Element",
  "HTMLElement",
  "HTMLImageElement",
  "AbortController",
] as const;

/** Run `run` with a jsdom document as the global one, then put the globals back. */
export function withDom<T>(html: string, run: (window: DomWindow) => T): T {
  const dom = new JSDOM(`<!doctype html><body>${html}</body>`);
  const globals = globalThis as Record<string, unknown>;
  const previous = GLOBALS.map((name) => globals[name]);
  for (const name of GLOBALS) {
    globals[name] =
      name === "window" ? dom.window : (dom.window as never)[name];
  }
  try {
    return run(dom.window);
  } finally {
    GLOBALS.forEach((name, index) => {
      globals[name] = previous[index];
    });
    dom.window.close();
  }
}

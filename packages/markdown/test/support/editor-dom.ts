import { JSDOM } from "jsdom";

/** The names CodeMirror and the menu code read from the global scope. */
const GLOBALS = [
  "window",
  "Window",
  "document",
  "Element",
  "MutationObserver",
] as const;

/** Run `run` with a jsdom window an `EditorView` can live in. */
export async function withEditorDom<T>(
  run: (window: JSDOM["window"]) => Promise<T>,
): Promise<T> {
  const { window } = new JSDOM("", { pretendToBeVisual: true });
  const globals = globalThis as Record<string, unknown>;
  const previous = GLOBALS.map((name) => globals[name]);
  for (const name of GLOBALS) {
    globals[name] = name === "window" ? window : window[name as never];
  }
  try {
    return await run(window);
  } finally {
    window.close();
    GLOBALS.forEach((name, index) => {
      globals[name] = previous[index];
    });
  }
}

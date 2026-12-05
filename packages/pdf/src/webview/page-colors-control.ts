import { useSyncExternalStore } from "react";
import {
  DEFAULT_PAGE_COLORS_STATE,
  parsePageColorsState,
  type PageColorsState,
} from "../shared/page-colors";

/**
 * The page colors setting and the paper it makes, as the extension last said
 * them (`pageColors` message), for the side panel's page colors control. Not
 * `page-colors.ts`, which holds the paper the viewer draws with after the
 * engine's own check: the control says what the status bar says. Kept outside
 * React, so a viewer made anew starts from it.
 */
let state: PageColorsState = DEFAULT_PAGE_COLORS_STATE;
const listeners = new Set<() => void>();

/** A `pageColors` message arrived. */
export function rememberPageColorsState(message: unknown): void {
  const next = parsePageColorsState(message);
  if (next.setting === state.setting && next.effective === state.effective) {
    return;
  }
  state = next;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePageColorsState(): PageColorsState {
  return useSyncExternalStore(subscribe, () => state);
}

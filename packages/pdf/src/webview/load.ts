/**
 * How the viewer takes each `load` from the host: checked in full, then
 * opened step by step.
 */
import { t } from "@workshop/l10n";
import { parseLoadMessage, type LoadMessage } from "../shared/load-message";

/** What the viewer does for a load, each step in the order `receiveHostLoad` runs them. */
export interface LoadSteps {
  /** The new load begins: the previous viewer's messages are retired. */
  begin(): void;
  /** The load's number, for the patches the viewer sends back. */
  numbered(load: number): void;
  /** What the page shows for the load: its annotations, reading place, settings and side panel. */
  remember(load: LoadMessage): void;
  /** The bytes of the load are opened. */
  open(load: LoadMessage): void;
  /** The load was refused; the message says why. */
  refuse(message: string): void;
}

/**
 * Accept or refuse a `load` from the host. The message is checked in full
 * before any step runs, so a refused load runs only `refuse`: the document,
 * the inbox generation and the settings stay as they were. An accepted load
 * runs `begin`, `numbered`, `remember` and `open`, in that order.
 */
export function receiveHostLoad(message: unknown, steps: LoadSteps): boolean {
  const load = parseLoadMessage(message);
  if (!load) {
    steps.refuse(t("The PDF data from the extension is not readable."));
    return false;
  }
  steps.begin();
  steps.numbered(load.load);
  steps.remember(load);
  steps.open(load);
  return true;
}

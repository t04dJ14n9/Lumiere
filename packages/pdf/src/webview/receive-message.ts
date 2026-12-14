/**
 * Where the viewer takes a message from the extension: checked in full
 * (`shared/host-message.ts`) before any step runs, so an invalid message
 * changes no state, and is reported. The load is `receiveHostLoad`'s.
 */
import { t } from "@workshop/l10n";
import { isHostMessageType, parseHostMessage } from "../shared/host-message";
import type { HostMessage } from "../shared/messages";
import { receiveHostLoad, type LoadSteps } from "./load";

type NavigationMessage = Exclude<HostMessage, { type: "load" }>;

/** What the viewer does for each message, in the order `createHostReceiver` runs them. */
export interface HostMessageSteps extends LoadSteps {
  /**
   * A valid message other than a load: its effects run here, after the checks.
   * `source` is the window that posted it.
   */
  deliver(message: NavigationMessage, source: unknown): void;
}

/**
 * The listener for the page's messages. It returns whether the message was
 * accepted. A message that is not one of the extension's (no such type, or
 * not even an object: other scripts post to a page too) is ignored. A
 * message of the extension's that is not well-formed is refused and reported
 * once for its type, so a fault that repeats does not become a notification
 * each time. A load that is refused is reported each time.
 */
export function createHostReceiver(
  steps: HostMessageSteps,
): (raw: unknown, source?: unknown) => boolean {
  const reported = new Set<string>();
  return (raw, source) => {
    const type = (raw as { type?: unknown } | null | undefined)?.type;
    if (!isHostMessageType(type)) {
      return false;
    }
    if (type === "load") {
      return receiveHostLoad(raw, steps);
    }
    const message = parseHostMessage(raw);
    if (message) {
      steps.deliver(message as NavigationMessage, source);
      return true;
    }
    if (!reported.has(type)) {
      reported.add(type);
      steps.refuse(
        t(
          "The extension sent the viewer a {0} message that is not readable.",
          type,
        ),
      );
    }
    return false;
  };
}

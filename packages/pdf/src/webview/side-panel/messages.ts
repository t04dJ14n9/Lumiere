import type { HostMessage } from "../../shared/messages";
import { rememberSidePanel } from "./state";

/**
 * What the extension tells the side panel: its state (a command opened or
 * closed it). True when the message was one of these.
 */
export function handleSidePanelMessage(
  message: Exclude<HostMessage, { type: "load" }>,
): boolean {
  switch (message.type) {
    case "sidePanel":
      rememberSidePanel(message.state);
      return true;
    default:
      return false;
  }
}

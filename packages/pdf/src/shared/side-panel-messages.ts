/**
 * What the side panel says to the extension and hears back
 * (see `messages.ts` for the rest of the conversation).
 *
 *   viewer → host   sidePanel { state }       the reader opened, closed, resized
 *                                             or switched the panel
 *                   panelControl { control }  a button of the strip at the panel's
 *                                             foot: the extension runs the
 *                                             control's command on this editor,
 *                                             as the status bar entry does
 *   host → viewer   sidePanel { state }       a command opened or closed it
 *
 * The state also arrives with `load`, so a viewer opens as it was left.
 */
import { isPanelControlId, type PanelControlId } from "./panel-controls";
import { parseSidePanelState, type SidePanelState } from "./side-panel";

export type SidePanelViewerMessage =
  | { type: "sidePanel"; state: SidePanelState }
  | { type: "panelControl"; control: PanelControlId };

export type SidePanelHostMessage = {
  type: "sidePanel";
  state: SidePanelState;
};

type Fields = Record<string, unknown>;

/** The viewer's side panel messages, each checked field by field. */
export const SIDE_PANEL_VIEWER_PARSERS: {
  readonly [K in SidePanelViewerMessage["type"]]: (
    message: Fields,
  ) => SidePanelViewerMessage | undefined;
} = {
  sidePanel: (message) => {
    const state = parseSidePanelState(message.state);
    return state ? { type: "sidePanel", state } : undefined;
  },
  // Only a control's own id: never a command id, which the extension maps itself.
  panelControl: ({ control }) =>
    isPanelControlId(control) ? { type: "panelControl", control } : undefined,
};

/** What the extension tells the side panel, as the viewer receives it. */
export const SIDE_PANEL_HOST_PARSERS: {
  readonly [K in SidePanelHostMessage["type"]]: (
    message: Fields,
  ) => SidePanelHostMessage | undefined;
} = {
  sidePanel: (message) => {
    const state = parseSidePanelState(message.state);
    return state ? { type: "sidePanel", state } : undefined;
  },
};

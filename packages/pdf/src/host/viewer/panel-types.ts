import type { ViewerMessage } from "../../shared/messages";
import type { PdfFiles } from "../../shared/host";
import type { ReadingPosition } from "../../shared/reading-position";
import type { ToolbarSettings } from "../../shared/toolbar-settings";
import type { SidePanelState } from "../../shared/side-panel";
import type { ViewSettings } from "../../shared/view-settings";

/** Messages the panel leaves to plugins (see `PdfViewerPanels.handle`). */
export type PluginMessage = Extract<
  ViewerMessage,
  {
    type:
      | "copyLinkForAgent"
      | "toggleOutline"
      | "floatingDock"
      | "lookUp"
      | "zen"
      | "historyJump"
      | "historyTraverse"
      | "bookmarkAction"
      | "openBacklinkNote"
      | "panelControl";
  }
>;

/** What a panel needs from its host beyond its page. */
export interface ViewerPanelHost {
  readonly files: PdfFiles;
  /** Tell the reader something went wrong (VS Code: an error notification). */
  error(message: string): void;
  /** A web or mail link the reader clicked in the PDF. */
  openExternal(url: string): Promise<void>;
  /**
   * A view action came from outside the viewer (a status bar entry, a title
   * button, a picker), which left the keyboard focus there, where the arrow
   * keys do nothing: give it back to the viewer. Settles once the host has
   * done its part; the page then checks that the keyboard reached it.
   */
  refocus(): void | Promise<void>;
}

export interface ViewerPanelOptions {
  /** The toolbar layout for the first paint. */
  toolbar: ToolbarSettings;
  settings: ViewSettings;
  position: ReadingPosition | undefined;
  savePosition(position: ReadingPosition): void;
  /**
   * The side panel as the last editor left it, which this one starts from.
   * Both are optional: a host that keeps no memory starts every editor closed.
   */
  sidePanel?: SidePanelState | undefined;
  /** The reader chose a state of the side panel: keep it as the next editor's start. */
  saveSidePanel?(state: SidePanelState): void;
  /** Hand a message the panel does not handle itself to the plugin that does. */
  route(message: PluginMessage): Promise<void>;
  /** The host's log, told of a viewer message that was refused. */
  log?(message: string): void;
}

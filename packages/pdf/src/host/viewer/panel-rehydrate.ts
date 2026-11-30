import type { HostMessage, PdfDelivery } from "../../shared/messages";
import type { EffectivePageColors } from "../../shared/page-colors";
import type { ReadingPosition } from "../../shared/reading-position";
import type { SidePanelState } from "../../shared/side-panel";
import type { ToolbarSettings } from "../../shared/toolbar-settings";
import type { ViewSettings } from "../../shared/view-settings";
import type { BookmarkOutlet } from "./bookmark-outlet";
import type { PdfBacklinkOutlet } from "./pdf-backlinks";

/** Re-send toolbar / colors / history / overlays after a viewer load. */
export function rehydrateViewerChrome(args: {
  post: (message: HostMessage) => void;
  toolbar: ToolbarSettings;
  pageColorsMode: EffectivePageColors;
  historyState: { back: boolean; forward: boolean };
  lookUp: boolean;
  backlinks: PdfBacklinkOutlet;
  bookmarks: BookmarkOutlet;
  zen: boolean;
}): void {
  const { post } = args;
  post({ type: "toolbar", toolbar: args.toolbar });
  post({ type: "pageColors", effective: args.pageColorsMode });
  post({ type: "historyState", ...args.historyState });
  if (args.lookUp) {
    post({ type: "lookUp", enabled: true });
  }
  args.backlinks.rehydrate();
  args.bookmarks.rehydrate();
  if (args.zen) {
    post({ type: "zen", on: true });
  }
}

/** Send a load and restore chrome a rebuilt page would otherwise lose. */
export function postLoadThenRehydrate(args: {
  post: (message: HostMessage) => void;
  id: number;
  delivery: PdfDelivery;
  settings: ViewSettings;
  sha256: string;
  position?: ReadingPosition | undefined;
  annotations?: string | undefined;
  sidePanel: SidePanelState;
  toolbar: ToolbarSettings;
  pageColorsMode: EffectivePageColors;
  historyState: { back: boolean; forward: boolean };
  lookUp: boolean;
  backlinks: PdfBacklinkOutlet;
  bookmarks: BookmarkOutlet;
  zen: boolean;
}): void {
  const { post } = args;
  post({
    type: "load",
    load: args.id,
    ...args.delivery,
    settings: args.settings,
    sha256: args.sha256,
    ...(args.position ? { position: args.position } : {}),
    ...(args.annotations === undefined
      ? {}
      : { annotations: args.annotations }),
    sidePanel: args.sidePanel,
  });
  rehydrateViewerChrome(args);
}

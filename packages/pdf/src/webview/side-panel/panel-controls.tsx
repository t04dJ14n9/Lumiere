import { useStageState } from "@embedpdf/react/stage";
import type React from "react";
import {
  PANEL_CONTROL_GROUPS,
  panelControlViews,
  type PanelControlView,
} from "../../shared/panel-controls";
import type { ToolbarMode } from "../../shared/toolbar-settings";
import { t } from "@workshop/l10n";
import { postToHost } from "../host";
import type { Navigation } from "../navigation";
import { usePageColorsState } from "../page-colors-control";
import { fitMode } from "../view-sync";

const MAC = /Mac|iPhone|iPad/u.test(navigator.userAgent);

export interface PanelControlsProps {
  /** `none` turns the strip off, as it does the status bar entries. */
  mode: ToolbarMode;
  navigation: Pick<
    Navigation,
    "currentPage" | "pageCount" | "canGoBack" | "canGoForward"
  >;
  /** Whether Back and Forward have a place to go to. */
  history: { back: boolean; forward: boolean };
}

/**
 * The status bar's controls at the foot of the side panel (the same eleven,
 * from `panelControlViews`), for a PDF in a window of its own, which has no
 * status bar. The page, the zoom and the history are read here; the page
 * colors are what the extension last said. A press only says which control it
 * was: the extension runs its command for this editor.
 *
 * It is drawn with the panel, so it never comes before the first page, and
 * wraps: a label stays with its buttons (`PANEL_CONTROL_GROUPS`), and text too
 * long for the room is cut short, with its tooltip whole.
 */
export function PanelControls({
  navigation,
  history,
}: PanelControlsProps): React.JSX.Element {
  const { zoomLevel, zoomMode } = useStageState();
  const pageColors = usePageColorsState();
  const views = new Map(
    panelControlViews(
      {
        view: {
          page: navigation.currentPage,
          pageCount: navigation.pageCount,
          zoomPercent: Math.round(zoomLevel * 100),
          fit: fitMode(zoomMode),
          canGoBack: navigation.canGoBack,
          canGoForward: navigation.canGoForward,
        },
        history,
        pageColors,
      },
      { mac: MAC },
    ).map((view) => [view.id, view]),
  );
  return (
    <div className="sp-controls" role="group" aria-label={t("PDF toolbar")}>
      {PANEL_CONTROL_GROUPS.map((ids) => (
        <div className="sp-control-group" key={ids[0]}>
          {ids.map((id) => (
            <ControlButton key={id} view={views.get(id)!} />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * One control. It stays in the tab order when it cannot act (`aria-disabled`,
 * not `disabled`): a button that disables itself under the keyboard, such as
 * Next on the last page, would drop the focus.
 */
function ControlButton({
  view,
}: {
  view: PanelControlView;
}): React.JSX.Element {
  const hasText = view.text !== "";
  return (
    <button
      type="button"
      className={`sp-control${hasText ? " has-text" : ""}`}
      title={view.tooltip}
      // An icon alone is named by its tooltip; with text, the text names it.
      aria-label={hasText ? undefined : view.tooltip}
      aria-disabled={view.enabled ? undefined : true}
      onClick={() => {
        if (view.enabled) {
          postToHost({ type: "panelControl", control: view.id });
        }
      }}
    >
      {view.icon && (
        <i className={`codicon codicon-${view.icon}`} aria-hidden="true" />
      )}
      {hasText && <span className="sp-control-text">{view.text}</span>}
    </button>
  );
}

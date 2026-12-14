import type { PdfPanel } from "./plugins/pdf/panel";
import type { PdfPanels } from "./plugins/pdf/panels";

/**
 * The argument that tells a command which editor it is for. A control in an
 * editor's own side panel passes one, so the command acts on that editor
 * whichever PDF VS Code calls active: with the editor in a window of its own,
 * the click and VS Code's idea of the active editor can differ, and the
 * status bar, which has no such question, is not there.
 */
export class PanelTarget {
  constructor(readonly panel: PdfPanel) {}
}

/** The editor a command acts on. */
export interface CommandTarget {
  readonly panel: PdfPanel;
  /** Told by a `PanelTarget`, rather than the active editor. */
  readonly named: boolean;
  /**
   * Whether it is still the editor to act on once the reader has answered a
   * picker: the named one while it is open, the active one while it is
   * active.
   */
  isCurrent(): boolean;
}

/**
 * The editor named by a command's `argument`, else the active one; undefined
 * with no PDF open. Any other argument (a menu's resource, a key's `args`) is
 * not a name.
 */
export function commandTarget(
  panels: Pick<PdfPanels, "active" | "all">,
  argument: unknown,
): CommandTarget | undefined {
  if (argument instanceof PanelTarget) {
    const { panel } = argument;
    return { panel, named: true, isCurrent: () => panels.all.includes(panel) };
  }
  const panel = panels.active;
  return (
    panel && { panel, named: false, isCurrent: () => panels.active === panel }
  );
}

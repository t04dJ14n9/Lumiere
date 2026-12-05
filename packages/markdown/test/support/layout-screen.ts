import type { ViewMeter, ViewSize } from "../../src/plugins/inspectLayout/api";

export type ScreenPart = "sideBar" | "auxiliaryBar" | "panel";

/** The commands VS Code has for each part, as the workbench defines them. */
const COMMANDS: Record<
  string,
  { part: ScreenPart; effect: "close" | "toggle" | "open" }
> = {
  "workbench.action.closeSidebar": { part: "sideBar", effect: "close" },
  "workbench.action.toggleSidebarVisibility": {
    part: "sideBar",
    effect: "toggle",
  },
  "workbench.action.focusSideBar": { part: "sideBar", effect: "open" },
  "workbench.action.closeAuxiliaryBar": {
    part: "auxiliaryBar",
    effect: "close",
  },
  "workbench.action.toggleAuxiliaryBar": {
    part: "auxiliaryBar",
    effect: "toggle",
  },
  "workbench.action.focusAuxiliaryBar": {
    part: "auxiliaryBar",
    effect: "open",
  },
  "workbench.action.closePanel": { part: "panel", effect: "close" },
  "workbench.action.togglePanel": { part: "panel", effect: "toggle" },
  "workbench.action.focusPanel": { part: "panel", effect: "open" },
};

/**
 * A model of the workbench for the layout tests: which parts are open, how big
 * a view in the editor area is, and what each command does to them. Any
 * command it does not know throws, so a test also proves nothing else runs.
 */
export class LayoutScreen {
  readonly commands: string[] = [];
  /** Waits before each command takes effect; lets a test hold a restore mid-way. */
  gate: (() => Promise<void>) | undefined;
  /** When set, a view's size never changes, as in a window of its own. */
  detached = false;
  constructor(
    public open: Record<ScreenPart, boolean>,
    private readonly panelAt: "bottom" | "right" = "bottom",
  ) {}

  size(): ViewSize {
    if (this.detached) {
      return { width: 1000, height: 700 };
    }
    const sideways = this.panelAt === "right" && this.open.panel;
    return {
      width:
        1200 -
        (this.open.sideBar ? 200 : 0) -
        (this.open.auxiliaryBar ? 300 : 0) -
        (sideways ? 400 : 0),
      height: 900 - (this.open.panel && this.panelAt === "bottom" ? 250 : 0),
    };
  }

  async run(command: string): Promise<void> {
    this.commands.push(command);
    await this.gate?.();
    if (command === "workbench.action.focusActiveEditorGroup") {
      return;
    }
    const known = COMMANDS[command];
    if (!known) {
      throw new Error(`unexpected command ${command}`);
    }
    const { part, effect } = known;
    this.open[part] =
      effect === "toggle" ? !this.open[part] : effect === "open";
  }

  /** A view whose webview answers at once with the screen's size. */
  meter(): ViewMeter {
    return {
      size: async () => this.size(),
      change: async () => this.size(),
    };
  }
}

/** A view whose webview never answers. */
export const silentMeter: ViewMeter = {
  size: async () => undefined,
  change: async () => undefined,
};

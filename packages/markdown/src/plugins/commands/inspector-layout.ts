import { CancelToken, type Cancellation } from "../../shared/rpc/lifecycle";
import type { WorkspaceStorage } from "../../shared/host";

const parts = ["sideBar", "auxiliaryBar", "panel"] as const;
type Part = (typeof parts)[number];
const commands = {
  sideBar: ["workbench.action.closeSidebar", "workbench.action.focusSideBar"],
  auxiliaryBar: [
    "workbench.action.closeAuxiliaryBar",
    "workbench.action.focusAuxiliaryBar",
  ],
  panel: ["workbench.action.closePanel", "workbench.action.focusPanel"],
} as const;
const restoreKey = "commands.inspector.restoreParts";

interface Inspector {
  id: string;
  allowed(): boolean;
  viewport(token: Cancellation): Promise<{ width: number; height: number }>;
}

function canMeasure(panel: Inspector, token: Cancellation): boolean {
  return !token.cancelled && panel.allowed();
}

interface LayoutWorkbench {
  execute(command: string): Promise<unknown>;
  storage: WorkspaceStorage;
  warn(message: string, error: unknown): void;
}

/** One workbench layout, even when two panels inspect the same note. */
export class InspectorLayout {
  private owner?: { panel: Inspector; token: CancelToken };
  private pending: Part[];
  private queue = Promise.resolve();

  constructor(private readonly host: LayoutWorkbench) {
    const saved = host.storage.get<unknown>(restoreKey, []);
    this.pending = parts.filter(
      (part) => Array.isArray(saved) && saved.includes(part),
    );
    if (this.pending.length) {
      void this.enqueue(() => this.restore());
    }
  }

  open(panel: Inspector): Promise<void> {
    if (!panel.allowed() || panel.id === this.owner?.panel.id) {
      return this.queue;
    }
    void this.close();
    const token = new CancelToken();
    this.owner = { panel, token };
    return this.enqueue(async () => {
      // Do not start a second layout while an earlier restore is incomplete.
      if (this.pending.length || token.cancelled) {
        return;
      }
      try {
        await this.hide(panel, token);
        // A per-panel active flag can change before editor/activeChanged is delivered.
        if (!token.cancelled && !panel.allowed()) {
          await this.restore();
        }
      } catch (error) {
        if (!token.cancelled) {
          this.host.warn("Expanding the inspector failed", error);
          await this.restore();
        }
      }
    });
  }

  recheck(): void {
    if (this.owner && !this.owner.panel.allowed()) {
      void this.close();
    }
  }

  close(id?: string): Promise<void> {
    if (id !== undefined && id !== this.owner?.panel.id) {
      return this.queue;
    }
    this.owner?.token.cancel();
    delete this.owner;
    return this.enqueue(() => this.restore());
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.queue = this.queue
      .then(task)
      .catch((error) =>
        this.host.warn("Updating the inspector layout failed", error),
      );
    return this.queue;
  }

  private async hide(panel: Inspector, token: Cancellation): Promise<void> {
    for (const part of parts) {
      if (!canMeasure(panel, token)) {
        return;
      }
      const before = await panel.viewport(token);
      if (!canMeasure(panel, token)) {
        return;
      }
      if (!before.width || !before.height) {
        throw new Error("Cannot measure the inspector viewport");
      }
      // Write ahead: Ctrl+W or a reload can remove the measuring webview during the command.
      await this.remember([...this.pending, part]);
      if (!canMeasure(panel, token)) {
        await this.forget(part);
        return;
      }
      await this.host.execute(commands[part][0]);
      const after = await panel.viewport(token);
      if (!canMeasure(panel, token)) {
        return;
      }
      // Hiding a part cannot shrink the viewport. A hidden or resizing tab
      // is not evidence that the part was closed before Inspect.
      if (after.width < before.width || after.height < before.height) {
        throw new Error("Inspector viewport shrank during layout measurement");
      }
      if (after.width === before.width && after.height === before.height) {
        await this.forget(part);
      }
    }
  }

  private async restore(): Promise<void> {
    let showedPart = false;
    for (const part of [...this.pending].reverse()) {
      try {
        await this.host.execute(commands[part][1]);
        showedPart = true;
        await this.forget(part);
      } catch (error) {
        this.host.warn(`Restoring inspector layout part ${part} failed`, error);
      }
    }
    if (showedPart) {
      await this.host.execute("workbench.action.focusActiveEditorGroup");
    }
  }

  private forget(part: Part): Promise<void> {
    return this.remember(this.pending.filter((pending) => pending !== part));
  }

  private async remember(pending: Part[]): Promise<void> {
    await this.host.storage.update(
      restoreKey,
      pending.length ? pending : undefined,
    );
    this.pending = pending;
  }
}

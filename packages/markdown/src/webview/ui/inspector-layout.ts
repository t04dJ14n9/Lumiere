/**
 * While an image or diagram inspector is open, the note's editor takes the
 * whole window: the side bar, the secondary side bar and the panel close and
 * the editor group is maximized. A webview cannot draw outside its own frame,
 * so this is the only way the inspector can grow past it.
 *
 * VS Code offers no command that undoes its own "Maximize Editor Group and
 * Hide Side Bars", and an extension cannot read which parts are visible. So
 * each part is closed on its own, and whether the note grew tells whether it
 * was open: only those are opened again when the inspector closes.
 */

/** What reopens a part an inspector closed. */
export type LayoutRestore =
  | "toggleSideBar"
  | "toggleSecondarySideBar"
  | "togglePanel"
  | "toggleMaximizeEditorGroup";

/** Layout actions the host runs; each maps to one VS Code command there. */
export type LayoutAction =
  "closeSideBar" | "closeSecondarySideBar" | "closePanel" | LayoutRestore;

interface Step {
  hide: LayoutAction;
  restore: LayoutRestore;
  /**
   * Undone whatever the note did. Maximizing moves the webview, which reads
   * a passing 300x150 meanwhile, so its size says nothing; the command is a
   * toggle that VS Code ignores with a single group, so running it again on
   * close always restores the layout.
   */
  isToggle?: boolean;
}

const STEPS: readonly Step[] = [
  { hide: "closeSideBar", restore: "toggleSideBar" },
  { hide: "closeSecondarySideBar", restore: "toggleSecondarySideBar" },
  { hide: "closePanel", restore: "togglePanel" },
  {
    hide: "toggleMaximizeEditorGroup",
    restore: "toggleMaximizeEditorGroup",
    isToggle: true,
  },
];

export interface Size {
  width: number;
  height: number;
}

export interface LayoutHost {
  run(action: LayoutAction): Promise<unknown>;
  /** The note's size now. */
  size(): Size;
  /** Resolves once a layout change the last action caused has reached the note, or soon if there was none. */
  settled(): Promise<void>;
  /** What the host must reopen, in order, if the note closes first. */
  pending(restore: readonly LayoutRestore[]): void;
}

const INSPECTOR_EVENT = "lumiere-inspector";

/** An inspector opened or closed: the layout follows. */
export function announceInspector(
  doc: Document | undefined,
  isOpen: boolean,
): void {
  // Unit tests drive the inspectors with a partial DOM.
  if (typeof CustomEvent !== "function") {
    return;
  }
  doc?.dispatchEvent?.(new CustomEvent(INSPECTOR_EVENT, { detail: isOpen }));
}

/** Follow `announceInspector` in `doc`; returns the disposer. */
export function watchInspectors(doc: Document, host: LayoutHost): () => void {
  const layout = new InspectorLayout(host);
  const listener = (event: Event) => {
    const isOpen = (event as CustomEvent<unknown>).detail === true;
    void (isOpen ? layout.enter() : layout.leave());
  };
  doc.addEventListener(INSPECTOR_EVENT, listener);
  return () => {
    doc.removeEventListener(INSPECTOR_EVENT, listener);
    void layout.leave();
  };
}

export class InspectorLayout {
  /** Steps that changed the layout, to undo in reverse. */
  private undo: LayoutRestore[] = [];
  private isEntered = false;
  /** Enter and leave run one after another, never interleaved. */
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly host: LayoutHost) {}

  enter(): Promise<void> {
    if (this.isEntered) {
      return this.queue;
    }
    this.isEntered = true;
    return this.enqueue(() => this.hideAll());
  }

  leave(): Promise<void> {
    if (!this.isEntered) {
      return this.queue;
    }
    this.isEntered = false;
    return this.enqueue(() => this.restoreAll());
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(task).catch(() => undefined);
    return this.queue;
  }

  private async hideAll(): Promise<void> {
    for (const step of STEPS) {
      // Closed again before this step: leave the rest of the layout alone.
      if (!this.isEntered) {
        return;
      }
      await this.hide(step);
    }
  }

  private async hide(step: Step): Promise<void> {
    const before = this.host.size();
    await this.host.run(step.hide);
    if (!step.isToggle) {
      await this.host.settled();
      if (!grew(before, this.host.size())) {
        return;
      }
    }
    this.undo.push(step.restore);
    this.host.pending([...this.undo].reverse());
  }

  private async restoreAll(): Promise<void> {
    const undo = this.undo.reverse();
    this.undo = [];
    for (const [index, action] of undo.entries()) {
      // Sent ahead of the action, so the host never runs it twice.
      this.host.pending(undo.slice(index + 1));
      await this.host.run(action);
    }
  }
}

function grew(before: Size, after: Size): boolean {
  return (
    Math.round(after.width - before.width) > 0 ||
    Math.round(after.height - before.height) > 0
  );
}

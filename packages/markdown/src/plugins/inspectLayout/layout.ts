import type { Endpoint } from "../../shared/rpc/endpoint";
import type { InspectLayout, ViewMeter } from "./api";
import { grew, measuredPart } from "./decision";
import { rpcMeter } from "./meter";
import { FOCUS_EDITOR, LAYOUT_PARTS } from "./parts";
import type { LayoutPart } from "./parts";

/** What the layout needs from its host. */
export interface LayoutHost {
  /** Runs a VS Code command; rejects when it fails. */
  run(command: string): Promise<unknown>;
  warn(message: string, error: unknown): void;
}

interface View {
  readonly meter: ViewMeter;
}

/**
 * The window's one record of what Inspect views closed. The first view to
 * open closes the parts and measures which were open; the last to finish
 * opens those again. Closing and opening run one after another on one queue,
 * so a view opening as another finishes sees the record whole.
 */
class LayoutLedger implements InspectLayout {
  private readonly views = new Set<View>();
  /**
   * The parts measured as open, which come back. A part that could not be
   * measured is not here: the reader may have closed it before the view opened.
   */
  private readonly closed = new Set<LayoutPart["id"]>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly host: LayoutHost) {}

  open(meter: ViewMeter): () => void {
    const view: View = { meter };
    const first = this.views.size === 0;
    this.views.add(view);
    if (first) {
      this.enqueue(() => this.hide());
    }
    return () => this.finish(view);
  }

  meterOver(endpoint: Endpoint): ViewMeter {
    return rpcMeter(endpoint);
  }

  dispose(): void {
    this.views.clear();
    this.closed.clear();
  }

  private finish(view: View): void {
    if (!this.views.delete(view) || this.views.size > 0) {
      return;
    }
    this.enqueue(() => this.restore(view.meter));
  }

  private enqueue(work: () => Promise<void>): void {
    this.queue = this.queue.then(work).catch((error) => {
      this.host.warn("Inspect layout failed", error);
    });
  }

  /** Whether the command ran; one that fails is logged and its part is left alone. */
  private async run(command: string): Promise<boolean> {
    try {
      await this.host.run(command);
      return true;
    } catch (error) {
      this.host.warn(`Inspect layout command ${command} failed`, error);
      return false;
    }
  }

  private currentMeter(): ViewMeter | undefined {
    return this.views.values().next().value?.meter;
  }

  /**
   * Closes each part not already closed by an earlier view, one at a time,
   * and records those that were open. Stops when the views are gone. Once a
   * question goes unanswered the rest are closed without measuring: the view
   * still gets the room, and what it cannot tell stays closed.
   */
  private async hide(): Promise<void> {
    let measuring = true;
    for (const part of LAYOUT_PARTS) {
      if (this.views.size === 0) {
        return;
      }
      if (this.closed.has(part.id)) {
        continue;
      }
      const meter = measuring ? this.currentMeter() : undefined;
      const before = await meter?.size();
      if (this.views.size === 0) {
        return;
      }
      if (!(await this.run(part.close))) {
        continue;
      }
      const after = before ? await meter?.change(before) : undefined;
      const measured = measuredPart(before, after);
      if (measured === "open") {
        this.closed.add(part.id);
      }
      measuring &&= measured !== "unknown";
    }
  }

  /**
   * Opens the parts measured as open. A view that opens meanwhile keeps the
   * rest of the record: its own closing skips those parts, and it opens them.
   */
  private async restore(meter: ViewMeter): Promise<void> {
    let reopened = false;
    for (const part of LAYOUT_PARTS) {
      if (this.views.size > 0) {
        return;
      }
      if (!this.closed.has(part.id)) {
        continue;
      }
      await this.reopen(part, meter);
      this.closed.delete(part.id);
      reopened = true;
    }
    if (reopened) {
      await this.run(FOCUS_EDITOR);
    }
  }

  /**
   * Toggles the part open, then checks the view got smaller: if it grew, the
   * toggle closed a part the reader had opened again meanwhile, and toggling
   * once more puts it back. With no webview left to ask (a disposed graph, a
   * closed note) a toggle cannot be checked, so the part is opened by a
   * command that does nothing to a part that is already open.
   */
  private async reopen(part: LayoutPart, meter: ViewMeter): Promise<void> {
    const before = await meter.size();
    if (!before) {
      await this.run(part.open);
      return;
    }
    if (!(await this.run(part.reopen))) {
      return;
    }
    const after = await meter.change(before);
    if (after && grew(before, after)) {
      await this.run(part.reopen);
    }
  }
}

export function createInspectLayout(
  host: LayoutHost,
): InspectLayout & { dispose(): void } {
  return new LayoutLedger(host);
}

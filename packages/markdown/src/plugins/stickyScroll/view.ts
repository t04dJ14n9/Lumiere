import { Facet } from "@codemirror/state";
import { Direction, EditorView, ViewPlugin } from "@codemirror/view";
import type { ViewUpdate } from "@codemirror/view";
import type { Heading } from "../../markdown/metadata/heading-extract";
import { chromeInsetTop } from "../../webview/ui/chrome-inset";
import { pinnedChromeHeight } from "../editor/api";
import { headingIndex, stickyHeadings } from "./model";
import { t } from "@workshop/l10n";

export const stickyMaxLines = Facet.define<number, number>({
  combine: (values) => values.at(-1) ?? 5,
});

/** More than the bar's 1px border, with room for a fraction of a pixel. */
const SLIVER_PX = 2;

/** Rows the bar may show: the setting, and at most a third of the pane. */
function rowLimit(view: EditorView, rowHeight: number): number {
  return Math.min(
    view.state.facet(stickyMaxLines),
    Math.floor(view.scrollDOM.clientHeight / (3 * rowHeight)),
  );
}

interface StickyLayout {
  headings: readonly Heading[];
  top: number;
  left: number;
  width: number;
  inset: number;
  rowHeight: number;
}

type LineAt = (height: number) => { from: number; bottom: number } | undefined;

/**
 * The line at `height`, or the next one when no more than a sliver of it is
 * left below: a jump leaves a pixel of a parent that sits one empty line above
 * its target, under no bar, which must count as scrolled away.
 */
function firstLineShowing(lineAt: LineAt, height: number) {
  const block = lineAt(height);
  return block && block.bottom < height + SLIVER_PX
    ? lineAt(block.bottom + SLIVER_PX)
    : block;
}

/** An overlay leaves the document's height and scroll anchor unchanged. */
export class StickyScrollView {
  readonly dom: HTMLElement;
  height = 0;
  private isDestroyed = false;
  private headings: readonly Heading[] = [];
  private rowHeight = 0;

  constructor(
    private readonly view: EditorView,
    private readonly navigate: (position: number) => void,
  ) {
    this.dom = view.dom.ownerDocument.createElement("nav");
    this.dom.className = "mw-sticky-scroll";
    this.dom.setAttribute("aria-label", t("Sticky headings"));
    this.dom.hidden = true;
    this.dom.addEventListener("wheel", (event) => this.scroll(event), {
      passive: false,
    });
    // Resolve the row from the event target (and Y as a fallback) so a click or
    // tooltip always matches the visible pin, not a parent row under the pointer.
    this.dom.addEventListener("click", (event) => this.activate(event));
    this.dom.addEventListener("pointermove", (event) =>
      this.syncHoverTitle(event),
    );
    this.dom.addEventListener("pointerleave", () => {
      this.dom.removeAttribute("title");
    });
    view.dom.append(this.dom);
    this.schedule();
  }

  update(update: ViewUpdate): void {
    if (update.docChanged) {
      // Old buttons must not navigate with offsets from the previous document.
      this.dom.hidden = true;
      this.height = 0;
    }
    this.schedule();
  }

  schedule(): void {
    this.view.requestMeasure({
      key: this,
      read: () =>
        this.isDestroyed
          ? undefined
          : {
              layout: this.measure(),
              scrollTop: this.view.scrollDOM.scrollTop,
            },
      write: (measured) => {
        if (measured?.layout && !this.isDestroyed) {
          this.draw(measured.layout);
          this.redrawIfScrolled(measured.scrollTop);
        }
      },
    });
  }

  /**
   * CodeMirror's scroll anchoring (content growing above the top, such as an
   * image getting its size) scrolls after this measured, in the same
   * measuring and without another update, so the bar was painted for a
   * frame with the headings of where the view had been pushed: after a jump,
   * those of the section above the target. A microtask runs after that
   * measuring and before paint: draw the bar again there if it moved.
   */
  private redrawIfScrolled(measuredScrollTop: number): void {
    // A second microtask: plugins after this one (a held jump) settle the
    // scroll in microtasks queued after this write. One that puts the
    // anchoring back must have done so first, or the bar would be drawn for
    // where the view only passed through.
    queueMicrotask(() =>
      queueMicrotask(() => this.redrawFor(measuredScrollTop)),
    );
  }

  private redrawFor(measuredScrollTop: number): void {
    if (
      this.isDestroyed ||
      this.view.scrollDOM.scrollTop === measuredScrollTop
    ) {
      return;
    }
    // Only what CodeMirror has measured: lineBlockAtHeight would run its
    // pending measuring now, which can record an anchoring scroll before a
    // held jump has settled it, and the jump would let go. Outside those
    // lines, the next measuring draws the bar.
    const layout = this.measure((height) =>
      this.view.viewportLineBlocks.find(
        (block) => block.top <= height && height <= block.bottom,
      ),
    );
    if (layout) {
      this.draw(layout);
    }
  }

  /**
   * How tall the bar will be, as the page measures it, once the line at
   * `position` is the first below it: it then pins that line's ancestors, and
   * a jump puts the line right under them. The row height is the one CodeMirror
   * has now, which it re-measures from whichever short lines are drawn, so a
   * jump can still find the bar a few pixels off; its row count is exact. The
   * bar's own border counts, as it is part of the box that covers the note.
   */
  heightAt(position: number): number {
    const view = this.view;
    const rowHeight = view.defaultLineHeight;
    const rows = stickyHeadings(
      view.state.field(headingIndex),
      view.state.doc.lineAt(position).from,
      rowLimit(view, rowHeight),
    ).length;
    return rows === 0 ? 0 : rows * rowHeight + this.borderHeight();
  }

  private borderHeight(): number {
    const style = this.dom.ownerDocument.defaultView?.getComputedStyle(
      this.dom,
    );
    return Number.parseFloat(style?.borderBottomWidth ?? "") || 0;
  }

  /** `lineAt` finds the line at a height; undefined when it cannot say. */
  private measure(
    lineAt: LineAt = (height) => this.view.lineBlockAtHeight(height),
  ): StickyLayout | undefined {
    const view = this.view;
    const editor = view.dom.getBoundingClientRect();
    const scroll = view.scrollDOM.getBoundingClientRect();
    const content = view.contentDOM.getBoundingClientRect();
    const rowHeight = view.defaultLineHeight;
    // Below the embedder's controls, where they float over the page.
    const top =
      scroll.top +
      view.scrollDOM.clientTop +
      chromeInsetTop(view.dom.ownerDocument);
    const limit = rowLimit(view, rowHeight);
    const index = view.state.field(headingIndex);
    // Probe the first line still visible *below* the sticky chrome. The
    // viewport top sits under the overlay (scroll margins keep the caret
    // below it), so measuring there would pin the section hidden behind the
    // chrome. Iterate until row count (and height) stabilize.
    let height = 0;
    let headings: readonly Heading[] = [];
    for (let step = 0; step < 6; step++) {
      const block = firstLineShowing(
        lineAt,
        Math.max(0, top + height - view.documentTop),
      );
      if (!block) {
        return undefined;
      }
      headings = stickyHeadings(index, block.from, limit);
      const nextHeight = headings.length * rowHeight;
      if (nextHeight === height) {
        break;
      }
      height = nextHeight;
    }
    return {
      headings,
      top: top - editor.top,
      left: scroll.left - editor.left,
      width: view.scrollDOM.clientWidth,
      inset: Math.max(
        0,
        view.textDirection === Direction.RTL
          ? scroll.right - content.right
          : content.left - scroll.left,
      ),
      rowHeight,
    };
  }

  private draw(layout: StickyLayout): void {
    const { dom } = this;
    dom.style.top = `${layout.top}px`;
    dom.style.left = `${layout.left}px`;
    dom.style.width = `${layout.width}px`;
    dom.style.setProperty("--sticky-inset", `${layout.inset}px`);
    dom.style.setProperty("--sticky-row-height", `${layout.rowHeight}px`);
    this.rowHeight = layout.rowHeight;
    if (!sameHeadings(this.headings, layout.headings)) {
      dom.replaceChildren(
        ...layout.headings.map((heading) => this.button(heading)),
      );
      this.headings = layout.headings;
    }
    dom.hidden = layout.headings.length === 0;
    this.height = layout.headings.length * layout.rowHeight;
  }

  private button(heading: Heading): HTMLButtonElement {
    const button = this.dom.ownerDocument.createElement("button");
    button.type = "button";
    button.className = "mw-sticky-heading";
    const label = heading.label || t("(Untitled heading)");
    const lineNumber = this.view.state.doc.lineAt(heading.from).number;
    const line = this.dom.ownerDocument.createElement("span");
    line.className = "mw-sticky-line";
    line.textContent = String(lineNumber);
    const text = this.dom.ownerDocument.createElement("span");
    text.className = "mw-sticky-label";
    text.textContent = label;
    button.append(line, text);
    button.title = t("Go to heading: {0}", label);
    button.dataset.from = String(heading.from);
    button.dataset.label = label;
    button.dataset.line = String(lineNumber);
    button.style.setProperty("--sticky-depth", String(heading.level - 1));
    return button;
  }

  private headingAt(event: MouseEvent): Heading | undefined {
    const raw = event.target;
    const target =
      raw &&
      typeof raw === "object" &&
      "closest" in raw &&
      typeof (raw as Element).closest === "function"
        ? (raw as Element).closest<HTMLElement>("button.mw-sticky-heading")
        : null;
    if (target && this.dom.contains(target)) {
      const from = Number(target.dataset.from);
      return this.headings.find((heading) => heading.from === from);
    }
    if (this.rowHeight <= 0 || this.headings.length === 0) {
      return undefined;
    }
    const index = Math.floor(
      (event.clientY - this.dom.getBoundingClientRect().top) / this.rowHeight,
    );
    return this.headings[
      Math.max(0, Math.min(this.headings.length - 1, index))
    ];
  }

  private activate(event: MouseEvent): void {
    const heading = this.headingAt(event);
    if (!heading) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.navigate(heading.from);
  }

  private syncHoverTitle(event: MouseEvent): void {
    const heading = this.headingAt(event);
    if (!heading) {
      this.dom.removeAttribute("title");
      return;
    }
    const label = heading.label || t("(Untitled heading)");
    const title = t("Go to heading: {0}", label);
    this.dom.title = title;
    // Keep the row's own title in sync for assistive tech and native fallbacks.
    const raw = event.target;
    const target =
      raw &&
      typeof raw === "object" &&
      "closest" in raw &&
      typeof (raw as Element).closest === "function"
        ? (raw as Element).closest<HTMLElement>("button.mw-sticky-heading")
        : null;
    if (target && this.dom.contains(target) && target.title !== title) {
      target.title = title;
    }
  }

  private scroll(event: WheelEvent): void {
    // A pinch zooms, and a locked gesture was already scrolled along its axis
    // by the axis lock, which listens to the whole editor before this does.
    if (event.ctrlKey || event.defaultPrevented) {
      return;
    }
    let scale = 1;
    if (event.deltaMode === 1) {
      scale = this.view.defaultLineHeight;
    } else if (event.deltaMode === 2) {
      scale = this.view.scrollDOM.clientHeight;
    }
    // The overlay is outside the scroller so it cannot shift document layout.
    // Wheel input over its rows must still reach the note underneath.
    this.view.scrollDOM.scrollBy(event.deltaX * scale, event.deltaY * scale);
    event.preventDefault();
  }

  destroy(): void {
    this.isDestroyed = true;
    this.height = 0;
    this.dom.remove();
  }
}

function sameHeadings(
  left: readonly Heading[],
  right: readonly Heading[],
): boolean {
  return (
    left.length === right.length &&
    left.every((heading, index) => heading === right[index])
  );
}

export function stickyScrollExtension(navigate: (position: number) => void) {
  const chrome = ViewPlugin.define(
    (view) => new StickyScrollView(view, navigate),
    {
      eventObservers: {
        scroll() {
          this.schedule();
        },
      },
    },
  );
  return [
    headingIndex,
    chrome,
    pinnedChromeHeight.of(
      (view, position) => view.plugin(chrome)?.heightAt(position) ?? 0,
    ),
    EditorView.scrollMargins.of((view) => ({
      // Host chrome only. Sticky pin height is applied as scrollIntoView
      // yMargin on pin click (see webview.ts) so resizing pins does not
      // retarget scrollTop mid-read.
      top: chromeInsetTop(view.dom.ownerDocument),
    })),
  ];
}

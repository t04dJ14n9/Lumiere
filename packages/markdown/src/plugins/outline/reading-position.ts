import type { Extension } from "@codemirror/state";
import { ViewPlugin, type EditorView } from "@codemirror/view";
import type { Disposer } from "@workshop/core";
import { chromeInsetTop } from "../../webview/ui/chrome-inset";

/** A scroll is reported once it has paused this long. */
export const READING_REPORT_MS = 100;

/**
 * Input that means the reader is scrolling, wherever it lands in the
 * scroller: the text, a gutter, a margin or the scrollbar. Any other scroll
 * is the editor's: keeping the caret in view, or holding a jump's heading in
 * place while what loads above it changes height.
 */
const READER_INPUT = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Where the reader is for scroll follow: the start of the first line they
 * can see at the top of the editor viewport, below the embedder's controls
 * and the sticky headings that overlay the note. Caret follow stays on
 * `followCaret` / `editor/selectionChanged`; this offset is only for scroll
 * reporting. A 1px inset avoids picking the previous line when the boundary
 * sits exactly on a line edge.
 */
export function readingOffset(view: EditorView): number {
  return view.lineBlockAtHeight(visibleTop(view) - view.documentTop + 1).from;
}

/**
 * Viewport Y of the first line the reader can see. Sticky scroll probes below
 * its own overlay for the same reason: the viewport's top edge is under the
 * pins and the controls, so a heading a jump put right below them would read
 * as the section before it.
 */
function visibleTop(view: EditorView): number {
  const scroller = view.scrollDOM;
  const controls =
    scroller.getBoundingClientRect().top +
    scroller.clientTop +
    chromeInsetTop(view.dom.ownerDocument);
  return Math.max(controls, stickyBottom(view));
}

/**
 * Where the sticky headings end. Found by the overlay's class, as the links
 * plugin does for its jumps, so this plugin imports nothing of sticky scroll's.
 */
function stickyBottom(view: EditorView): number {
  const sticky = view.dom.querySelector<HTMLElement>(".mw-sticky-scroll");
  if (!sticky || sticky.hidden) {
    return Number.NEGATIVE_INFINITY;
  }
  return sticky.getBoundingClientRect().bottom;
}

interface ReadingReporterOptions {
  /** Where the reader is now. */
  read(): number;
  report(offset: number): void;
}

/**
 * Decides when a scroll tells the outline where the reader is. The outline
 * also follows the caret, and the caret wins: a scroll without reader input
 * since the caret moved (see `READER_INPUT`) is not the reader moving on, and
 * reporting it would select the section at the top of the viewport right
 * after the caret follow selected the caret's own. A burst of scrolls is
 * reported once it pauses, and only if the reader scrolled during it.
 */
export class ReadingReporter {
  /** The last position seen, reported or not; undefined when it is stale. */
  private last: number | undefined;
  /** Whether the reader has used the editor since the caret last moved. */
  private isReaderActive = false;
  private hasReaderScrolled = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: ReadingReporterOptions) {}

  /**
   * The selection was set, or a deliberate jump placed it. The outline
   * followed the caret, so the next scroll reports again even to the position
   * last reported, and a scroll of the reader's that is still waiting to be
   * reported is older than the caret now.
   */
  caretMoved(): void {
    this.last = undefined;
    this.hasReaderScrolled = false;
    this.isReaderActive = false;
  }

  /** The reader used the wheel, a pointer, touch or a key in the editor. */
  readerInput(): void {
    this.isReaderActive = true;
  }

  /** Offsets from before an edit no longer mean the same place. */
  documentChanged(): void {
    this.last = undefined;
  }

  scrolled(): void {
    if (this.isReaderActive) {
      this.hasReaderScrolled = true;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.settle(), READING_REPORT_MS);
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private settle(): void {
    this.timer = undefined;
    const hasReaderScrolled = this.hasReaderScrolled;
    this.hasReaderScrolled = false;
    const offset = this.options.read();
    if (offset === this.last) {
      return;
    }
    // A scroll the caret caused is remembered too: layout that shifts later
    // (an image loading) must not report the same top line as news.
    this.last = offset;
    if (hasReaderScrolled) {
      this.options.report(offset);
    }
  }
}

/**
 * Reports the reading position after each scroll, once it changes.
 * `observeJumps` says when a deliberate jump (Go to Heading, a heading link,
 * a sticky pin, an outline click) was made, whatever it dispatched: the
 * scroll of a jump is the caret's, not the reader's.
 */
export function readingPositionReporter(
  report: (view: EditorView, offset: number) => void,
  observeJumps: (jumped: () => void) => Disposer,
): Extension {
  return ViewPlugin.define((view) => {
    const reporter = new ReadingReporter({
      read: () => readingOffset(view),
      report: (offset) => report(view, offset),
    });
    const onScroll = () => reporter.scrolled();
    const onInput = () => reporter.readerInput();
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    // Capture: a key or pointer CodeMirror handles still counts.
    for (const type of READER_INPUT) {
      view.scrollDOM.addEventListener(type, onInput, {
        capture: true,
        passive: true,
      });
    }
    const stopJumps = observeJumps(() => reporter.caretMoved());
    return {
      update(update) {
        if (update.docChanged) {
          reporter.documentChanged();
        }
        if (update.selectionSet) {
          reporter.caretMoved();
        }
      },
      destroy() {
        void stopJumps();
        reporter.dispose();
        view.scrollDOM.removeEventListener("scroll", onScroll);
        for (const type of READER_INPUT) {
          view.scrollDOM.removeEventListener(type, onInput, { capture: true });
        }
      },
    };
  });
}

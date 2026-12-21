import { EditorView } from "@codemirror/view";
import { pinnedChromeHeight } from "./api";

/**
 * Keep three rows of context in a full-size pane. Leave most of a short
 * split available for the caret itself, even with a stack of pinned headings.
 */
export function caretClearance(height: number, line: number, pinned: number) {
  const available = Math.max(0, height - line);
  const top = Math.min(pinned, available / 2);
  const context = Math.min(3 * line, (available - top) / 4);
  return { top: top + context, bottom: context };
}

/**
 * CodeMirror calls scroll handlers before reading scroll margins. Supply
 * extra clearance only for that caret reveal. Heading jumps and restored
 * reading positions already specify their own alignment and sticky inset.
 */
export function caretScroll() {
  const pending = new WeakSet<EditorView>();
  return [
    EditorView.scrollHandler.of((view, range, options) => {
      if (
        options.y === "nearest" &&
        range.empty &&
        range.head === view.state.selection.main.head
      ) {
        pending.add(view);
      } else {
        pending.delete(view);
      }
      return false;
    }),
    EditorView.scrollMargins.of((view) => {
      if (!pending.delete(view)) {
        return null;
      }
      const pinned = view.state.facet(pinnedChromeHeight);
      return caretClearance(
        view.scrollDOM.clientHeight,
        view.defaultLineHeight,
        pinned(view, view.state.selection.main.head),
      );
    }),
  ];
}

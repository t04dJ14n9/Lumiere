import { ViewPlugin } from "@codemirror/view";
import type { EditorView, PluginValue } from "@codemirror/view";

/**
 * The selected text and where it is, as one value to compare; undefined with
 * none. The browser's selection comes first: CodeMirror has not read it yet
 * when a menu opens, and never reads one inside a rendered block.
 */
function selectionMark(view: EditorView): string | undefined {
  const dom = view.dom.ownerDocument.getSelection();
  if (
    dom &&
    !dom.isCollapsed &&
    view.contentDOM.contains(dom.anchorNode) &&
    view.contentDOM.contains(dom.focusNode)
  ) {
    const ends = [
      view.posAtDOM(dom.anchorNode!, dom.anchorOffset),
      view.posAtDOM(dom.focusNode!, dom.focusOffset),
    ].sort((a, b) => a - b);
    return `${ends.join()}:${dom.toString()}`;
  }
  const { from, to, empty } = view.state.selection.main;
  return empty ? undefined : `${from},${to}:${view.state.sliceDoc(from, to)}`;
}

/**
 * Whether the reader had text selected when the note's menu was last asked
 * for. macOS selects the word under a secondary click before the menu opens
 * and leaves it selected after it closes: neither is the reader's. So what a
 * press selected is remembered until the reader presses another button.
 *
 * Include it before the plugin whose `contextmenu` listener reads it: the
 * listeners run in the order the plugins were made.
 */
export const menuSelection = ViewPlugin.fromClass(
  class implements PluginValue {
    hasReaderSelection = false;
    private madeByPress: string | undefined;
    private pressed: { mark: string | undefined } | undefined;

    constructor(private readonly view: EditorView) {
      view.dom.addEventListener("mousedown", this.press, true);
      view.dom.addEventListener("contextmenu", this.open, true);
    }

    destroy(): void {
      this.view.dom.removeEventListener("mousedown", this.press, true);
      this.view.dom.removeEventListener("contextmenu", this.open, true);
    }

    private readonly press = (event: MouseEvent): void => {
      if (event.button === 2 || event.ctrlKey) {
        this.pressed = { mark: selectionMark(this.view) };
      } else {
        this.madeByPress = undefined;
      }
    };

    private readonly open = (): void => {
      const now = selectionMark(this.view);
      // A menu asked for by key has no press before it.
      const before = this.pressed ? this.pressed.mark : now;
      this.hasReaderSelection =
        before !== undefined && before !== this.madeByPress;
      if (now !== before) {
        this.madeByPress = now;
      }
      this.pressed = undefined;
    };
  },
);

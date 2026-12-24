import type { EditorState, Range } from "@codemirror/state";
import { Decoration, type WidgetType } from "@codemirror/view";
import type { BlockRenderer, RenderBlock } from "./api";
import { revealed, revealedAtCaret } from "./registry";

/** Whether a `reveal` block shows its source. */
export function isSourceRevealed(
  state: EditorState,
  block: RenderBlock & { renderer: BlockRenderer },
): boolean {
  const { editing, revealsOnlyAtCaret } = block.renderer;
  const isRevealed = revealsOnlyAtCaret ? revealedAtCaret : revealed;
  return editing === "reveal" && isRevealed(state, block.from, block.to);
}

/**
 * A revealed block's source lines, marked, with the rendered result just
 * after them: below, as a block, unless the renderer places it inline.
 */
export function editingDecorations(
  state: EditorState,
  block: RenderBlock & { renderer: BlockRenderer },
  widget: () => WidgetType,
): Range<Decoration>[] {
  const preview = block.renderer.editingPreview;
  if (!preview) {
    return [];
  }
  const lines: Range<Decoration>[] = [];
  const last = state.doc.lineAt(block.to).number;
  for (let n = state.doc.lineAt(block.from).number; n <= last; n++) {
    lines.push(
      Decoration.line({ class: preview.sourceClass }).range(
        state.doc.line(n).from,
      ),
    );
  }
  if (preview.isBlock?.(state, block) ?? true) {
    lines.push(
      Decoration.widget({ block: true, side: 1, widget: widget() }).range(
        block.to,
      ),
    );
  }
  return lines;
}

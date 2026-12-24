import { StateField, type EditorState } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import {
  isRevealFrozen,
  revealMovedWithoutSelection,
} from "../../webview/ui/pointer-selection";
import { blockDecoration, blockIndex, redecorate } from "./blocks";
import { resizeBlockDecoration } from "./block-estimate";
import { changesMetadata } from "./invalidation";
import { editorFocusToggled } from "./editor-focus";

/**
 * Decorations for Live Preview blocks.
 *
 * Every indexed block gets its `GuardedWidget` replacement, as in Obsidian's
 * `m8` StateField: CodeMirror 6's own viewport virtualizer calls `toDOM(view)`
 * only for blocks inside `view.viewport` and reads `estimatedHeight` outside
 * it, so scrolling dispatches no transactions.
 */
export function blockDecorations(report: (error: unknown) => void) {
  const build = (state: EditorState): DecorationSet =>
    Decoration.set(
      state
        .field(blockIndex)
        .flatMap((block) => blockDecoration(state, block, report)),
      true,
    );
  return StateField.define<DecorationSet>({
    create: build,
    update(value, tr) {
      value = resizeBlockDecoration(value, tr);
      if (changesMetadata(tr) || !tr.startState.field(blockIndex, false)) {
        return build(tr.state);
      }
      const moved = revealMovedWithoutSelection(tr.startState, tr.state);
      if (
        !tr.docChanged &&
        !moved &&
        !editorFocusToggled(tr) &&
        (isRevealFrozen(tr.state) || !tr.selection)
      ) {
        return value;
      }
      return redecorate(value, tr, report) ?? build(tr.state);
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}

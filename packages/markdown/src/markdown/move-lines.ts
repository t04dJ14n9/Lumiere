import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { KeyBinding } from "@codemirror/view";

/**
 * Whether moving the selected lines one up or down would break the properties
 * at the top of the note: by moving one of their two `---` lines, or by moving
 * other lines past one.
 */
export function movesAcrossProperties(
  state: EditorState,
  step: 1 | -1,
): boolean {
  const properties = syntaxTree(state).topNode.getChild("Frontmatter");
  if (!properties) {
    return false;
  }
  const closing = state.doc.lineAt(properties.to).number;
  return state.selection.ranges.some(({ from, to, empty }) => {
    const first = state.doc.lineAt(from).number;
    // `to - 1`: a selection ending at the start of a line does not take it.
    const last = state.doc.lineAt(empty ? to : to - 1).number;
    // Every line whose place changes: the moved ones and the one they pass.
    const top = step < 0 ? first - 1 : first;
    const bottom = step < 0 ? last : last + 1;
    // The opening `---` is line 1, so reaching it from below is enough.
    return top <= 1 || (top <= closing && closing <= bottom);
  });
}

/** Goes before CodeMirror's Alt+Up and Down, which move lines too. */
export const propertiesKeymap: readonly KeyBinding[] = (
  [
    ["Alt-ArrowUp", -1],
    ["Alt-ArrowDown", 1],
  ] as const
).map(([key, step]) => ({
  key,
  run: (view) => movesAcrossProperties(view.state, step),
}));

import type { EditorView } from "@codemirror/view";

/**
 * Whether the vertical motion from the main caret lands on another row of the
 * same wrapped line. A block beside that line is not next to the caret yet, so
 * the motion is the editor's own.
 */
export function movesWithinLine(view: EditorView, direction: -1 | 1): boolean {
  const { doc, selection } = view.state;
  const { main } = selection;
  const moved = view.moveVertically(main, direction > 0);
  if (doc.lineAt(moved.head).number !== doc.lineAt(main.head).number) {
    return false;
  }
  // On the outermost row the motion goes to the line's end, on that same row.
  const from = view.coordsAtPos(main.head, main.assoc || 1);
  const to = view.coordsAtPos(moved.head, moved.assoc || 1);
  return Boolean(
    from && to && Math.abs(to.top - from.top) > (from.bottom - from.top) / 2,
  );
}

import { Annotation, type Transaction } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  type EditorView,
} from "@codemirror/view";
import { GuardedWidget } from "./blocks";

// An effect invalidates render metadata for the whole note. This annotation
// asks only the owning decoration to publish its widget's new estimate.
const resizedBlock = Annotation.define<{
  from: number;
  to: number;
  kind: string;
}>();

export function updateBlockEstimate(
  view: EditorView,
  at: number,
  kind: string,
): void {
  const line = view.lineBlockAt(at);
  const parts = line.type;
  for (const part of typeof parts === "number" ? [line] : parts) {
    const widget = part.widget;
    if (
      part.from === at &&
      part.length > 0 &&
      widget instanceof GuardedWidget &&
      widget.block.kind === kind &&
      part.height !== widget.estimatedHeight
    ) {
      view.dispatch({
        annotations: resizedBlock.of({ from: at, to: part.to, kind }),
      });
      return;
    }
  }
}

export function resizeBlockDecoration(
  value: DecorationSet,
  tr: Transaction,
): DecorationSet {
  const resized = tr.annotation(resizedBlock);
  if (!resized) {
    return value;
  }
  const { from, to, kind } = resized;
  for (
    const cursor = value.iter(from);
    cursor.value && cursor.from <= from;
    cursor.next()
  ) {
    const decoration = cursor.value;
    const widget = decoration.spec.widget;
    if (
      cursor.from === from &&
      cursor.to === to &&
      widget instanceof GuardedWidget &&
      widget.block.kind === kind
    ) {
      const next = Decoration.replace({
        ...decoration.spec,
        widget: widget.withNewEstimate(),
      });
      return value.update({
        filterFrom: from,
        filterTo: to,
        filter: (_from, _to, old) => old !== decoration,
        add: [next.range(from, to)],
      });
    }
  }
  return value;
}

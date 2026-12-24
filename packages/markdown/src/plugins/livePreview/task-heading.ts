import type { SyntaxNodeRef } from "@lezer/common";
import { taskHeading } from "../../markdown/tasks";
import type { InlineContext } from "./api";
import { revealed } from "./registry";

/** A task whose text opens with `#` is drawn like a heading on a list item. */
export function decorateTaskHeading(
  node: SyntaxNodeRef,
  cx: InlineContext,
): void {
  if (node.name !== "Task") {
    return;
  }
  const line = cx.state.doc.lineAt(node.from);
  const heading = taskHeading(cx.state.sliceDoc(node.from, line.to));
  if (!heading) {
    return;
  }
  const from = node.from + heading.mark;
  // The text alone, as in any list item: the box and the indent stay small.
  cx.mark(from, line.to, `md-list-heading md-h${heading.level}`);
  const to = from + heading.level;
  const isEmpty = !cx.state.sliceDoc(to, line.to).trim();
  if (!isEmpty && !revealed(cx.state, line.from, line.to)) {
    cx.hide(from, to + 1);
    return;
  }
  cx.mark(from, to, "md-syntax-mark");
  if (cx.state.sliceDoc(to, to + 1) === " ") {
    cx.mark(to, to + 1, "md-header-space");
  }
}

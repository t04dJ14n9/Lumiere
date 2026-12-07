import type { Text } from "@codemirror/state";
import type { Position } from "./types";

/** Line, column and offset of a span of `doc`, the way a note's metadata records them. */
export function positionIn(doc: Text): (from: number, to: number) => Position {
  const point = (offset: number) => {
    const line = doc.lineAt(Math.min(offset, doc.length));
    return { line: line.number - 1, col: offset - line.from, offset };
  };
  return (from, to) => ({ start: point(from), end: point(to) });
}

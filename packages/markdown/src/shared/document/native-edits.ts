import { ChangeSet, type Text } from "@codemirror/state";
import type { SourceEdit } from "../host/documents";
import { hunks } from "./wire";

/**
 * VS Code's own change ranges as one change set over the editor text `pre`
 * (the text before the change, with every line break as `\n`). The ranges are
 * in source offsets of the pre-change document, where a CRLF break is two
 * characters. Each range is diffed on its own, so unchanged lines inside a big
 * replacement keep their positions. `undefined` when the ranges overlap; the
 * caller still checks that the result is the host's text.
 */
export function editorChanges(
  pre: Text,
  edits: readonly SourceEdit[],
  eol: "\n" | "\r\n",
): ChangeSet | undefined {
  const ranges = edits
    .map((edit) => ({
      from: editorOffset(pre, edit.from, eol),
      to: editorOffset(pre, edit.to, eol),
      insert: edit.insert.replace(/\r\n?/g, "\n"),
    }))
    .sort((left, right) => left.from - right.from || left.to - right.to);
  const changes: { from: number; to: number; insert: string }[] = [];
  let previousEnd = 0;
  for (const range of ranges) {
    if (range.from < previousEnd || range.to < range.from) {
      return undefined;
    }
    previousEnd = range.to;
    const old = pre.sliceString(range.from, range.to);
    for (const hunk of hunks(old, range.insert)) {
      changes.push({
        from: range.from + hunk.from,
        to: range.from + hunk.to,
        insert: hunk.insert,
      });
    }
  }
  return ChangeSet.of(changes, pre.length);
}

/**
 * The editor offset of a source offset in `pre`. For CRLF, the source has one
 * more character per line break before the offset than the editor has.
 */
function editorOffset(pre: Text, source: number, eol: "\n" | "\r\n"): number {
  if (eol === "\n") {
    return Math.max(0, Math.min(source, pre.length));
  }
  let low = 0;
  let high = pre.lines - 1;
  while (low < high) {
    const mid = (low + high + 1) >>> 1;
    if (pre.line(mid + 1).from + mid <= source) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  const line = pre.line(low + 1);
  const sourceStart = line.from + low;
  return line.from + Math.max(0, Math.min(source - sourceStart, line.length));
}

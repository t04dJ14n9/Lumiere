import type { HostDocument } from "../host/documents";
import type { Text } from "@codemirror/state";
import { textDocument } from "./wire";

/** Maps LF-normalized editor positions to untouched source text and back. */
export class SourceCoordinates {
  /**
   * Whether the source has no `\r`, so the editor's text is the source and an
   * offset needs no mapping. For such a note (most notes) a position costs a
   * clamp, and the editor's text, a line index of the whole note (about a
   * millisecond for 1 MB), is built only when something asks for it.
   */
  private readonly isUnchanged: boolean;
  private text?: Text;
  private lineStarts?: number[];

  constructor(readonly source: string) {
    this.isUnchanged = !source.includes("\r");
  }

  /** The source with every line break as one `\n`: what the editor holds. */
  get editor(): Text {
    return (this.text ??= textDocument(this.source));
  }

  toSource(offset: number): number {
    if (this.isUnchanged) {
      return Math.max(0, Math.min(offset, this.source.length));
    }
    const bounded = Math.max(0, Math.min(offset, this.editor.length));
    const line = this.editor.lineAt(bounded);
    return this.starts()[line.number - 1]! + bounded - line.from;
  }

  toEditor(offset: number): number {
    const bounded = Math.max(0, Math.min(offset, this.source.length));
    if (this.isUnchanged) {
      return bounded;
    }
    const starts = this.starts();
    let low = 0;
    let high = starts.length;
    while (low + 1 < high) {
      const mid = (low + high) >>> 1;
      if (starts[mid]! <= bounded) {
        low = mid;
      } else {
        high = mid;
      }
    }
    const line = this.editor.line(low + 1);
    return line.from + Math.min(bounded - starts[low]!, line.length);
  }

  /** Where each line starts in the source, with line breaks counted as written. */
  private starts(): number[] {
    if (!this.lineStarts) {
      this.lineStarts = [0];
      for (const match of this.source.matchAll(/\r\n?|\n/g)) {
        this.lineStarts.push(match.index + match[0].length);
      }
    }
    return this.lineStarts;
  }
}

/** VS Code presents a buffer in its selected EOL. For LF, positionAt already
 * accepts editor offsets and clamps them, without copying the buffer. */
export function nativeEditOffsets(
  document: Pick<HostDocument, "eol" | "getText">,
) {
  if (document.eol === "\n") {
    return (offset: number) => offset;
  }
  const coordinates = new SourceCoordinates(document.getText());
  return (offset: number) => coordinates.toSource(offset);
}

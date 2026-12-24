/**
 * The text Copy Link for Notes puts on the clipboard: the selection quoted
 * with `> `, a blank line, then a Markdown link that opens the note at those
 * lines, and a newline (Obsidian's "Copy as quote" orders it the same way):
 *
 *     > First selected line
 *     >
 *     > Third selected line
 *
 *     [Note, lines 12-18](/notes/Note.md#L12-L18)
 *
 * The path is the note's path in its workspace folder behind a leading `/`,
 * which a link resolves from the vault root (`link-location.ts`). The `#L`
 * fragment is what `noteLineFragment` reads back, so a click in VSCodian
 * selects the same lines.
 */
import { blockquote } from "@workshop/agents/handoff";
import { encodeLinkPath } from "@workshop/agents/link-destination";

export interface NoteLinkInput {
  /** The note's path in its workspace folder, with `/` separators and no leading `/`. */
  readonly path: string;
  /** 1-based, inclusive: the lines the agent link names too. */
  readonly startLine: number;
  readonly endLine: number;
  readonly text: string;
}

/** `[Note, lines 12-18](/notes/Note.md#L12-L18)`, or `[Note, line 12](…#L12)`. */
export function noteLink({ path, startLine, endLine }: NoteLinkInput): string {
  const oneLine = startLine === endLine;
  const lines = oneLine ? `line ${startLine}` : `lines ${startLine}-${endLine}`;
  const fragment = oneLine ? `L${startLine}` : `L${startLine}-L${endLine}`;
  return `[${linkLabel(path)}, ${lines}](/${encodeLinkPath(path)}#${fragment})`;
}

/** The quoted selection, a blank line, the link, then a newline. */
export function noteLinkText(input: NoteLinkInput): string {
  return `${blockquote(input.text)}\n\n${noteLink(input)}\n`;
}

/** The note's file name without `.md`, with the characters a link label ends on escaped. */
function linkLabel(path: string): string {
  const name = path.split("/").pop() ?? path;
  return name.replace(/\.(?:md|markdown)$/iu, "").replace(/[[\]\\]/gu, "\\$&");
}

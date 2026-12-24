/** A note's properties block at its very top. */
const PROPERTIES = /^---[ \t]*\n(?:[\s\S]*?\n)??---[ \t]*(?=\n|$)/;
/** A line that opens or closes fenced code or display math, quoted or not. */
const FENCE = /^[ \t>]*(`{3,}|~{3,}|\$\$)(.*)$/;
/** The row under a table's header. */
const TABLE_RULE = /^[ \t>]*(?=.*\|)(?=.*-)[|: \t-]+$/;

/** The lines of a block that a paragraph written inside would break. */
interface Block {
  from: number;
  to: number;
  /** A fence with no end: all that follows its first line is in it. */
  isOpen?: boolean;
}

/**
 * The fence or `$$` a line opens a block with. A line that closes its `$$`
 * itself, or has another backtick after a backtick fence, is inline math or
 * code and opens none.
 */
function openerOf(line: string): string | undefined {
  const [, marker, rest] = FENCE.exec(line) ?? [];
  const isInline =
    (marker === "$$" && rest!.includes("$$")) ||
    (marker?.startsWith("`") === true && rest!.includes("`"));
  return isInline ? undefined : marker;
}

/** Whether `line` ends the block `opener` began. */
function closes(line: string, opener: string): boolean {
  const [, marker, rest] = FENCE.exec(line) ?? [];
  if (opener === "$$") {
    return line.trimEnd().endsWith("$$");
  }
  return marker?.startsWith(opener) === true && !rest!.trim();
}

/** The fenced code, display math and tables of a note, as line numbers. */
function blocksOf(lines: readonly string[]): Block[] {
  const blocks: Block[] = [];
  for (let at = 0; at < lines.length; at++) {
    const opener = openerOf(lines[at]!);
    let to = at;
    if (opener) {
      to = lines.findIndex((line, i) => i > at && closes(line, opener));
      if (to < 0) {
        return [...blocks, { from: at, to: lines.length - 1, isOpen: true }];
      }
    } else if (
      lines[at]!.includes("|") &&
      TABLE_RULE.test(lines[at + 1] ?? "")
    ) {
      while (/[^ \t>]/.test(lines[to + 1] ?? "")) {
        to++;
      }
    } else {
      continue;
    }
    blocks.push({ from: at, to });
    at = to;
  }
  return blocks;
}

/**
 * Where the insertion is planned from: the cursor, or, in a block it would
 * break, the block's end. Before a fence with no end there is nowhere after:
 * the line above it, or -1 at the top of the note.
 */
function outsideBlocks(note: string, head: number): number {
  const lines = note.split("\n");
  const line = note.slice(0, head).split("\n").length - 1;
  const block = blocksOf(lines).find(
    ({ from, to }) => from <= line && line <= to,
  );
  if (!block) {
    return head;
  }
  const { from, to, isOpen } = block;
  if (isOpen && from === 0) {
    return -1;
  }
  return lines.slice(0, isOpen ? from : to + 1).join("\n").length;
}

/**
 * Where `text` goes in a note whose cursor is at `head`, as a paragraph of
 * its own: after the cursor's line when that has text, in its place when it
 * is empty, never inside the properties, and after the table, fence or
 * display math the cursor is in. The cursor lands under the
 * text, or at its end when it ends mid-line (a callout's comment line).
 * `note` has `\n` line ends.
 */
export function planInsertion(
  note: string,
  head: number,
  text: string,
): { from: number; to: number; insert: string; caret: number } {
  const properties = PROPERTIES.exec(note)?.[0].length ?? 0;
  const at = outsideBlocks(note, Math.max(head, properties));
  if (at < 0) {
    return { from: 0, to: 0, insert: `${text}\n\n`, caret: text.length };
  }
  const start = at === 0 ? 0 : note.lastIndexOf("\n", at - 1) + 1;
  const newline = note.indexOf("\n", at);
  const end = newline < 0 ? note.length : newline;
  const hasText = note.slice(start, end).trim() !== "";
  const from = hasText ? end : start;
  const previousLine = note
    .slice(0, Math.max(start - 1, 0))
    .split("\n")
    .at(-1)!;
  const gap = previousLine.trim() ? "\n" : "";
  const before = hasText ? "\n\n" : gap;
  const nextLine = newline < 0 ? "" : note.slice(end + 1).split("\n", 1)[0]!;
  const after = nextLine.trim() ? "\n" : "";
  return {
    from,
    to: end,
    insert: `${before}${text}${after}`,
    caret: from + before.length + text.length,
  };
}

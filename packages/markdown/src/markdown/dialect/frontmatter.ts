import type { Input, PartialParse } from "@lezer/common";
import type { BlockContext, Line, MarkdownConfig } from "@lezer/markdown";
import {
  CLOSING_FENCE,
  FRONTMATTER_PROBE_MAX,
  readsClosingLine,
} from "../properties/header-parts";

/**
 * The fence may follow a byte order mark, as headerParts reads it. A note
 * read from a CRLF file keeps its `\r`s (the editor's text has none), and its
 * frontmatter is still frontmatter.
 */
const OPENING_FENCE = /^\uFEFF?---\r?$/;

export function isOpeningFence(line: string): boolean {
  return OPENING_FENCE.test(line);
}

/** How much text a search for the closing fence reads at a time. */
const WINDOW = 4096;

/**
 * The text of each parse. A block parser sees only its current line and
 * cannot step back, so it cannot try a fence and give it up; it reads ahead
 * in the input instead, and this is where it finds it.
 */
const inputs = new WeakMap<PartialParse, Input>();

const FENCE_PREFIX = /^(?:-{0,3}|\.{0,3}|(?:---|\.\.\.)[ \t]*\r?)$/;

/**
 * What a line that is still being read holds, as far as a closing fence is
 * concerned: a line that can still become one is kept as the shortest text
 * that stands for it (the blanks after its fence are dropped), and any other
 * line is `undefined`. This keeps a search for the closing fence to a window
 * of text however long a line is.
 */
export function unfinishedFence(line: string): string | undefined {
  if (!FENCE_PREFIX.test(line)) {
    return undefined;
  }
  if (line.length <= 3) {
    return line;
  }
  return line.slice(0, 3) + (line.endsWith("\r") ? "\r" : "");
}

/**
 * True when the note has a closing fence line after `from`, which starts a
 * line, read within the probe (`readsClosingLine`): a header is looked for in
 * the first `FRONTMATTER_PROBE_MAX` characters, never further.
 */
function hasClosingFence(input: Input, from: number): boolean {
  const end = Math.min(input.length, FRONTMATTER_PROBE_MAX);
  let line: string | undefined = "";
  for (let at = from; at < end; at += WINDOW) {
    const pieces = input.read(at, Math.min(at + WINDOW, end)).split("\n");
    for (const [index, piece] of pieces.entries()) {
      if (index > 0) {
        if (line !== undefined && CLOSING_FENCE.test(line)) {
          return true;
        }
        line = "";
      }
      line = line === undefined ? undefined : unfinishedFence(line + piece);
    }
  }
  return (
    line !== undefined &&
    CLOSING_FENCE.test(line) &&
    readsClosingLine(end, input.length)
  );
}

/**
 * An opener with no closer is no frontmatter, and with a byte order mark
 * before it, Lezer's rule parser does not see the `---`: this draws the rule
 * it draws without the mark, over the mark too.
 */
function unclosedOpener(cx: BlockContext, line: Line): boolean {
  if (!line.text.startsWith("\uFEFF")) {
    return false;
  }
  const from = cx.lineStart;
  const to = from + line.text.length;
  cx.nextLine();
  cx.addElement(cx.elt("HorizontalRule", from, to));
  return true;
}

export const frontmatter: MarkdownConfig = {
  defineNodes: ["Frontmatter"],
  wrap(parse, input) {
    inputs.set(parse, input);
    return parse;
  },
  parseBlock: [
    {
      name: "Frontmatter",
      before: "HorizontalRule",
      parse(cx, line) {
        if (cx.lineStart !== 0 || !isOpeningFence(line.text)) {
          return false;
        }
        // An opener with no closer is no frontmatter: the whole note would
        // read as YAML and Properties would hide all of it. Decide before
        // consuming lines, so the `---` and what follows parse as Markdown.
        const input = inputs.get(cx);
        if (!input || !hasClosingFence(input, line.text.length + 1)) {
          return unclosedOpener(cx, line);
        }
        const from = cx.lineStart;
        while (cx.nextLine()) {
          if (CLOSING_FENCE.test(line.text)) {
            const to = cx.lineStart + line.text.length;
            cx.nextLine();
            cx.addElement(cx.elt("Frontmatter", from, to));
            return true;
          }
        }
        cx.addElement(cx.elt("Frontmatter", from, cx.prevLineEnd()));
        return true;
      },
    },
  ],
};

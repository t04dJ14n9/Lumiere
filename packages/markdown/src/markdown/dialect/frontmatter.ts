import type { Input, PartialParse } from "@lezer/common";
import type { BlockContext, Line, MarkdownConfig } from "@lezer/markdown";
import { CLOSING_FENCE, closingFenceOnLine } from "../properties/header-parts";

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

const FENCE_PREFIX = /^(?:-{0,3}|\.{0,3}|(?:---|\.\.\.)\s*)$/;

/**
 * What a line that is still being read holds, as far as a closing fence is
 * concerned: a line that can still become one is kept as the shortest text
 * that stands for it (the blanks after its fence are dropped), and any other
 * line is `undefined`. This keeps a search for the closing fence to a window
 * of text however long a line is.
 */
export function unfinishedFence(line: string): string | undefined {
  return FENCE_PREFIX.test(line) ? line.slice(0, 3) : undefined;
}

const DASH = 45;
const DOT = 46;

/** What the last line of a window, which may go on in the next, carries. */
function lastLine(line: string): string | undefined {
  const char = line.charCodeAt(0);
  return line === "" || char === DASH || char === DOT
    ? unfinishedFence(line)
    : undefined;
}

/**
 * True when a closing fence line starts at or after `from`, which starts a
 * line. A trailing partial line only needs its possible fence prefix carried
 * forward. A match ending at a window boundary still needs a line ending or
 * EOF before we can accept it.
 */
function hasClosingFence(input: Input, from: number): boolean {
  let carry: string | undefined = "";
  for (let at = from; at < input.length; at += WINDOW) {
    const end = Math.min(at + WINDOW, input.length);
    const chunk = input.read(at, end);
    let text: string;
    if (carry === undefined) {
      const newline = chunk.search(/[\r\n\u2028\u2029]/);
      if (newline < 0) {
        continue;
      }
      text = chunk.slice(newline + 1);
    } else {
      text = carry + chunk;
    }
    const fence = CLOSING_FENCE.exec(text);
    if (
      fence &&
      (end === input.length || /[\r\n\u2028\u2029]$/.test(fence[0]))
    ) {
      return true;
    }
    const tail = text.slice(text.lastIndexOf("\n") + 1);
    const lastBreak = Math.max(
      tail.lastIndexOf("\r"),
      tail.lastIndexOf("\u2028"),
      tail.lastIndexOf("\u2029"),
    );
    carry = lastLine(tail.slice(lastBreak + 1));
  }
  return false;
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
          const fence = closingFenceOnLine(line.text);
          if (fence) {
            const length = fence.index + fence[0].length;
            if (length < line.text.length) {
              // Lezer split at LF. Resume block parsing after the separator
              // on this same physical line so its body stays visible.
              cx.addElement(
                cx.elt("Frontmatter", from, cx.lineStart + length - 1),
              );
              line.moveBase(length);
              return null;
            }
            const to = cx.lineStart + length;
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

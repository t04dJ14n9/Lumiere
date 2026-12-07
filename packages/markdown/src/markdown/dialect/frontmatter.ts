import type { Input, PartialParse } from "@lezer/common";
import type { MarkdownConfig } from "@lezer/markdown";

/**
 * The fence may follow a byte order mark, as headerParts reads it. A note
 * read from a CRLF file keeps its `\r`s (the editor's text has none), and its
 * frontmatter is still frontmatter.
 */
const OPENING_FENCE = /^\uFEFF?---\r?$/;
const CLOSING_FENCE = /^(---|\.\.\.)\s*$/;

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

/** True when a closing fence line starts at or after `from`. */
function hasClosingFence(input: Input, from: number): boolean {
  let carry = "";
  for (let at = from; at < input.length; at += WINDOW) {
    const lines = (
      carry + input.read(at, Math.min(at + WINDOW, input.length))
    ).split("\n");
    carry = lines.pop()!;
    if (lines.some((line) => CLOSING_FENCE.test(line))) {
      return true;
    }
  }
  return CLOSING_FENCE.test(carry);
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
          return false;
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

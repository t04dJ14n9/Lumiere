import type { InlineContext, MarkdownConfig } from "@lezer/markdown";

/** The HTML standard's void elements: complete without a closing tag. */
export const VOID_NAMES: ReadonlySet<string> = new Set(
  "area base br col embed hr img input link meta source track wbr".split(" "),
);

/** `<br/>`, `<a href="x"/>`; in `<a href=x/>` the slash is the value's. */
export function isSelfClosed(tag: string): boolean {
  return tag.endsWith("/>") && !/=\s*[^\s"'=<>`]*\/>$/u.test(tag);
}

/**
 * The next tag, or what may hold the text of one without being it: an escape, a
 * comment, or a tag alone in backticks, which is a mention of it. The tags are
 * CommonMark's, as the parser's `HTMLTag` reads them.
 */
const TOKEN =
  /\\.|(?<!`)`<\/?[a-z][^<>`]*>`(?!`)|<!--(?:-?>|[\s\S]*?-->)|<\/([a-z][\w-]*)\s*>|<([a-z][\w-]*)(?:\s+[a-z_:][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>/giu;

/** A closing tag, as offsets into the inline section. */
interface Closer {
  from: number;
  to: number;
}

/**
 * The closing tag of each opening tag of `text` that has one, keyed by where
 * the opening tag starts. A closing tag closes the nearest open tag of its
 * name; what was opened after that one is never closed.
 */
function closersIn(text: string): Map<number, Closer> {
  const closers = new Map<number, Closer>();
  const open: { at: number; name: string }[] = [];
  // Where in `open` each name stands, so that many unclosed tags cost no more
  // than closed ones.
  const openByName = new Map<string, number[]>();
  for (const match of text.matchAll(TOKEN)) {
    const [token, closing, opening] = match;
    if (opening) {
      const name = opening.toLowerCase();
      if (VOID_NAMES.has(name) || isSelfClosed(token)) {
        continue;
      }
      const standing = openByName.get(name) ?? [];
      standing.push(open.length);
      openByName.set(name, standing);
      open.push({ at: match.index, name });
      continue;
    }
    const index = closing && openByName.get(closing.toLowerCase())?.at(-1);
    if (typeof index !== "number") {
      continue;
    }
    closers.set(open[index]!.at, {
      from: match.index,
      to: match.index + token.length,
    });
    for (const unclosed of open.splice(index)) {
      openByName.get(unclosed.name)!.pop();
    }
  }
  return closers;
}

const sections = new WeakMap<InlineContext, Map<number, Closer>>();

function closersOf(cx: InlineContext): Map<number, Closer> {
  let closers = sections.get(cx);
  if (!closers) {
    closers = closersIn(cx.text);
    sections.set(cx, closers);
  }
  return closers;
}

const LESS_THAN = 60;

/**
 * Whether `at` lies inside an element that opens after `from`: a delimiter at
 * `from` must not pair with one there.
 */
export function entersElement(
  cx: InlineContext,
  from: number,
  at: number,
): boolean {
  // Only the tags between the two are looked at: a paragraph holds many.
  for (let open = from + 1; open < at; open++) {
    if (cx.char(open) !== LESS_THAN) {
      continue;
    }
    const close = closersOf(cx).get(open - cx.offset);
    if (close && at < cx.offset + close.from) {
      return true;
    }
  }
  return false;
}

/**
 * How deep elements are read apart. Each level reads its inside again, so a
 * hostile nest of thousands of tags would freeze the editor.
 */
const DEPTH_LIMIT = 32;
let depth = 0;

/**
 * Nothing inside an element pairs with anything outside it, as in Obsidian:
 * emphasis, code, math and the rest are read within the element alone, as an
 * inline section of its own. The nodes stay siblings of their neighbours.
 */
export const htmlPairs: MarkdownConfig = {
  parseInline: [
    {
      name: "HtmlPair",
      before: "HTMLTag",
      parse(cx, next, pos) {
        if (next !== LESS_THAN || depth >= DEPTH_LIMIT) {
          return -1;
        }
        const close = closersOf(cx).get(pos - cx.offset);
        if (!close) {
          return -1;
        }
        // The opening tag and the closing tag's `<` go along, so that what
        // flanks a delimiter, or stands before a `#tag`, reads as it does.
        const inside = cx.slice(pos, cx.offset + close.from + 1);
        depth++;
        try {
          for (const element of cx.parser.parseInline(inside, pos)) {
            cx.addElement(element);
          }
        } finally {
          depth--;
        }
        return cx.addElement(
          cx.elt("HTMLTag", cx.offset + close.from, cx.offset + close.to),
        );
      },
    },
  ],
};

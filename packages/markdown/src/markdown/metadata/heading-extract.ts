import type { Tree } from "@lezer/common";

export interface Heading {
  from: number;
  to: number;
  end: number;
  level: number;
  label: string;
  key: string;
  scope: string;
}

/**
 * Plain text of a heading line the way markdown-it's inline parse used to:
 * keep text / inline-code / image alt content, drop other markup, then expand
 * wikilink aliases. Avoids loading markdown-it on the extension host.
 */
export function headingLabel(text: string): string {
  return stripInlineMarkup(text).replace(
    /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
    (_all, target: string, alias?: string) => alias ?? target,
  );
}

function stripInlineMarkup(text: string): string {
  let label = "";
  let index = 0;
  while (index < text.length) {
    const next = takeInline(text, index);
    label += next.text;
    index = next.index;
  }
  return label;
}

function takeInline(
  text: string,
  index: number,
): { text: string; index: number } {
  const image = takeDelimited({
    text,
    index,
    open: "![",
    mid: "]",
    beforeUrl: "(",
  });
  if (image) {
    return image;
  }
  const code = takeWrapped(text, index, "`");
  if (code) {
    return code;
  }
  // Math and bare addresses are text: their `_` and `*` mark nothing.
  const literal = takeLiteral(text, index);
  if (literal) {
    return literal;
  }
  const emphasis = takeEmphasis(text, index);
  if (emphasis) {
    return emphasis;
  }
  const link = takeDelimited({
    text,
    index,
    open: "[",
    mid: "]",
    beforeUrl: "(",
  });
  if (link) {
    return { text: stripInlineMarkup(link.text), index: link.index };
  }
  const angled = takeAngled(text, index);
  if (angled) {
    return angled;
  }
  if (text[index] === "\\" && index + 1 < text.length) {
    return { text: text[index + 1]!, index: index + 2 };
  }
  return { text: text[index]!, index: index + 1 };
}

function takeWrapped(
  text: string,
  index: number,
  marker: string,
): { text: string; index: number } | undefined {
  if (text[index] !== marker) {
    return undefined;
  }
  const close = text.indexOf(marker, index + 1);
  if (close < 0) {
    return undefined;
  }
  return { text: text.slice(index + 1, close), index: close + 1 };
}

const COMMENT = /<!--[\s\S]*?-->/y;
const AUTOLINK = /<([A-Za-z][A-Za-z0-9+.-]+:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/y;
const TAG = /<(\/?)([A-Za-z][A-Za-z0-9-]*)(?:\s[^<>]*?)?(\/?)>/y;
const HTML_TAGS = new Set(
  "a abbr audio b bdi bdo big br button cite code data del details dfn div em embed font h1 h2 h3 h4 h5 h6 hr i iframe img input ins kbd label mark meter nav p picture pre progress q rp rt ruby s samp script small source span strike strong style sub summary sup table td th tr svg time track tt u ul ol li var video wbr center".split(
    " ",
  ),
);
const VOID_TAGS = new Set("br embed hr img input source track wbr".split(" "));

/**
 * A comment or HTML tag, which the label drops, or an autolink, which it
 * reads as its address. Any other `<` is text, as in `Vector<T>`.
 */
function takeAngled(
  text: string,
  index: number,
): { text: string; index: number } | undefined {
  if (text[index] !== "<") {
    return undefined;
  }
  COMMENT.lastIndex = index;
  if (COMMENT.test(text)) {
    return { text: "", index: COMMENT.lastIndex };
  }
  AUTOLINK.lastIndex = index;
  const autolink = AUTOLINK.exec(text);
  if (autolink) {
    return { text: autolink[1]!, index: AUTOLINK.lastIndex };
  }
  TAG.lastIndex = index;
  const tag = TAG.exec(text);
  if (!tag) {
    return undefined;
  }
  const [, slash, written = "", selfClosing] = tag;
  const name = written.toLowerCase();
  // An opening tag nothing closes is a placeholder or a generic: `Vec<s>`.
  const isTag =
    HTML_TAGS.has(name) &&
    (Boolean(slash || selfClosing) ||
      VOID_TAGS.has(name) ||
      text.toLowerCase().includes(`</${name}>`, TAG.lastIndex));
  return isTag ? { text: "", index: TAG.lastIndex } : undefined;
}

const LITERAL = /\$(?!\s)(?:\\.|[^$\\])+(?<!\s)\$(?!\d)|https?:\/\/[^\s<>]+/y;

function takeLiteral(
  text: string,
  index: number,
): { text: string; index: number } | undefined {
  LITERAL.lastIndex = index;
  const match = LITERAL.exec(text);
  return match ? { text: match[0], index: LITERAL.lastIndex } : undefined;
}

/**
 * An emphasis pair without its markers, or a run of markers that opens none,
 * by CommonMark's flanking rules: `MAX_BUFFER_SIZE` and `2 * 3 * 4` are text.
 */
function takeEmphasis(
  text: string,
  index: number,
): { text: string; index: number } | undefined {
  const marker = text[index];
  if (marker !== "*" && marker !== "_" && marker !== "~") {
    return undefined;
  }
  const length = runLength(text, index);
  const close = flanks(text, index, length).opens
    ? closingRun(text, index + length, { marker, length })
    : undefined;
  if (close === undefined) {
    return {
      text: text.slice(index, index + length),
      index: index + length,
    };
  }
  return {
    text: stripInlineMarkup(text.slice(index + length, close)),
    index: close + length,
  };
}

function runLength(text: string, index: number): number {
  let length = 1;
  while (text[index + length] === text[index]) {
    length++;
  }
  return length;
}

/**
 * The first run that can close: one of the same length, else a longer one.
 * A shorter one is not taken (known limit): `**a*` stays as written, where
 * CommonMark reads `*a`.
 */
function closingRun(
  text: string,
  from: number,
  opener: { marker: string; length: number },
): number | undefined {
  let longer: number | undefined;
  for (let at = text.indexOf(opener.marker, from); at >= 0;) {
    const length = runLength(text, at);
    if (length >= opener.length && flanks(text, at, length).closes) {
      if (length === opener.length) {
        return at;
      }
      longer ??= at;
    }
    at = text.indexOf(opener.marker, at + length);
  }
  return longer;
}

/** Whether the run of markers at `index` can open or close emphasis. */
function flanks(
  text: string,
  index: number,
  length: number,
): { opens: boolean; closes: boolean } {
  const before = text[index - 1] ?? " ";
  const after = text[index + length] ?? " ";
  const isLeft =
    !/\s/u.test(after) &&
    (!PUNCTUATION.test(after) ||
      /\s/u.test(before) ||
      PUNCTUATION.test(before));
  const isRight =
    !/\s/u.test(before) &&
    (!PUNCTUATION.test(before) || /\s/u.test(after) || PUNCTUATION.test(after));
  if (text[index] !== "_") {
    return { opens: isLeft, closes: isRight };
  }
  // An underscore inside a word emphasises nothing.
  return {
    opens: isLeft && (!isRight || PUNCTUATION.test(before)),
    closes: isRight && (!isLeft || PUNCTUATION.test(after)),
  };
}

const PUNCTUATION = /[\p{P}\p{S}]/u;

/** `![alt](url)` or `[label](url)` — returns the inner label/alt span. */
function takeDelimited(options: {
  text: string;
  index: number;
  open: string;
  mid: string;
  beforeUrl: string;
}): { text: string; index: number } | undefined {
  const { text, index, open, mid, beforeUrl } = options;
  if (!text.startsWith(open, index)) {
    return undefined;
  }
  const close = text.indexOf(mid, index + open.length);
  if (close < 0 || text[close + 1] !== beforeUrl) {
    return undefined;
  }
  const end = text.indexOf(")", close + 2);
  if (end < 0) {
    return undefined;
  }
  return {
    text: text.slice(index + open.length, close),
    index: end + 1,
  };
}

/** A heading's text as written, without its `#` markers. */
export function headingText(block: string): string {
  return block
    .split("\n")[0]!
    .replace(/\r$/, "")
    .replace(/^#{1,6}\s+/, "")
    .replace(/\s+#+\s*$/, "");
}

export function extractHeadings(source: string, tree: Tree): Heading[] {
  return headingsIn(tree, (from, to) => source.slice(from, to));
}

/**
 * The note's own headings, reading their text through `slice`, so an editor
 * can pass its document without joining it into one string. As in Obsidian,
 * only a note's own headings count: not one inside a list item, quote or
 * callout, so only the top-level blocks are visited. With `range`, only the
 * top-level blocks that touch it, numbered and closed among themselves:
 * an index that keeps the headings around it puts them together again with
 * `numberHeadings`.
 */
export function headingsIn(
  tree: Tree,
  slice: (from: number, to: number) => string,
  range?: { from: number; to: number },
): Heading[] {
  const result: Heading[] = [];
  const first =
    range && range.from > 0
      ? tree.topNode.childAfter(range.from - 1)
      : tree.topNode.firstChild;
  if (!first) {
    return result;
  }
  const cursor = first.cursor();
  for (let more = true; more; more = cursor.nextSibling()) {
    if (range && cursor.from > range.to) {
      break;
    }
    const level = headingLevels.get(cursor.name);
    if (level === undefined) {
      continue;
    }
    const label = headingLabel(headingText(slice(cursor.from, cursor.to)));
    result.push({
      from: cursor.from,
      to: cursor.to,
      end: 0,
      level,
      label,
      key: "",
      scope: "",
    });
  }
  return numberHeadings(result, tree.topNode);
}

/**
 * The note's headings, in order, with their keys (level, label and how many
 * before had both) and sections (to the next heading of the same or a higher
 * level, else to the end of `note`) worked out again. New objects: the ones
 * passed in may belong to an older editor state.
 */
export function numberHeadings(
  headings: readonly Heading[],
  note: { from: number; to: number },
): Heading[] {
  const counts = new Map<string, number>();
  const scope = `${note.from}:${note.to}`;
  const numbered = headings.map((heading) => {
    const base = `${heading.level}:${heading.label}`;
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    return { ...heading, key: `${base}:${count}`, end: note.to, scope };
  });
  closeSections(numbered);
  return numbered;
}

const headingLevels = new Map(
  [1, 2, 3, 4, 5, 6].flatMap((level) => [
    [`ATXHeading${level}`, level],
    [`SetextHeading${level}`, level],
  ]),
);

/**
 * A heading's section ends before the next heading of the same or a higher
 * level. One pass with a stack of open sections, rather than a search ahead
 * from every heading (quadratic in a note of many headings).
 */
function closeSections(headings: Heading[]): void {
  const open: Heading[] = [];
  for (const heading of headings) {
    while (open.length && open[open.length - 1]!.level >= heading.level) {
      const closed = open.pop()!;
      closed.end = Math.max(closed.to, heading.from - 1);
    }
    open.push(heading);
  }
}

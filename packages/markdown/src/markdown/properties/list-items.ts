import { loadYaml } from "./load-yaml";

/** An item the header already holds, as written there. */
interface WrittenItem {
  value: unknown;
  /** Its own text, when it can be written again where an item goes. */
  text: string | undefined;
  /** The comment lines above it, and the comment on its line. */
  above: string[];
  after: string;
}

type Write = (value: unknown) => string;

function lineEndAfter(body: string, at: number): number {
  const end = body.indexOf("\n", body.slice(0, at).trimEnd().length);
  return end < 0 ? body.length : end;
}

/** The items of a list, or the single value a list is made from. */
function writtenItems(body: string, node: unknown): WrittenItem[] {
  const { isScalar, isSeq } = loadYaml();
  const block = isSeq(node) && !node.flow;
  const nodes: unknown[] = isSeq(node) ? node.items : [node];
  let previousEnd: number | undefined;
  return nodes.map((item) => {
    if (!isScalar(item) || !item.range) {
      previousEnd = undefined;
      return { value: undefined, text: undefined, above: [], after: "" };
    }
    const [start, end] = item.range;
    const source = body.slice(start, end);
    const reusable =
      !item.anchor && !item.tag && source !== "" && !source.includes("\n");
    const written: WrittenItem = {
      value: item.value,
      text: reusable ? source : undefined,
      above: [],
      after: "",
    };
    if (block) {
      const lineStart = body.lastIndexOf("\n", start - 1) + 1;
      if (previousEnd !== undefined) {
        written.above = body
          .slice(previousEnd, lineStart)
          .split(/\r?\n/)
          .filter((line) => /^\s*#/.test(line));
      }
      previousEnd = lineEndAfter(body, end);
      const rest = body.slice(end, previousEnd).trimEnd();
      // An empty item ends at its comment, which needs a space after the null.
      if (rest.trimStart().startsWith("#")) {
        written.after = rest.startsWith("#") ? ` ${rest}` : rest;
      }
    }
    return written;
  });
}

/**
 * Each value's item in the header, each item used once. A list is edited as
 * values, which cannot spell 1.10, 007 or a 19-digit integer as written.
 */
function matchWritten(items: WrittenItem[], values: readonly unknown[]) {
  // Indexed once: searching the items for every value is quadratic.
  const unused = new Map<unknown, number[]>();
  for (let index = items.length - 1; index >= 0; index--) {
    const { value } = items[index]!;
    const positions = unused.get(value);
    if (positions) {
      positions.push(index);
    } else {
      unused.set(value, [index]);
    }
  }
  return values.map((value) => unused.get(value)?.pop());
}

/**
 * A list as `- ` lines two spaces in, each after its line break. Kept items
 * keep their text and comments.
 */
export function blockListText(options: {
  body: string;
  node: unknown;
  values: readonly unknown[];
  eol: string;
  write: Write;
}): string {
  const { body, node, values, eol, write } = options;
  const items = writtenItems(body, node);
  const lines: string[] = [];
  let commented = 0;
  const commentsThrough = (end: number): void => {
    while (commented < end) {
      lines.push(...items[commented++]!.above);
    }
  };
  const matches = matchWritten(items, values);
  const kept = new Set(matches);
  let previous = -1;
  matches.forEach((at, index) => {
    // A new value takes the place of the next item when that one is not kept
    // elsewhere, and goes under its comments; otherwise it is an insertion.
    previous = at ?? previous + 1;
    if (at !== undefined || !kept.has(previous)) {
      commentsThrough(Math.min(previous + 1, items.length));
    }
    const item = at === undefined ? undefined : items[at];
    lines.push(`  - ${item?.text ?? write(values[index])}${item?.after ?? ""}`);
  });
  commentsThrough(items.length);
  return lines.map((line) => eol + line).join("");
}

/** A list on the key's line, `[a, b]`, with kept items' own text. */
export function flowListText(options: {
  body: string;
  node: unknown;
  values: readonly unknown[];
  write: Write;
}): string {
  const { body, node, values, write } = options;
  const items = writtenItems(body, node);
  const texts = matchWritten(items, values).map((at, index) => {
    const text = at === undefined ? undefined : items[at]!.text;
    // A block item's plain text may hold what would split a flow list.
    return text && !/[,[\]{}]/.test(text) ? text : write(values[index]);
  });
  return `[${texts.join(", ")}]`;
}

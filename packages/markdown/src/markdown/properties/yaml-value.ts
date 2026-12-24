import type { Node } from "yaml";
import { loadYaml } from "./load-yaml";
import { blockListText, flowListText } from "./list-items";
import { isFlowHeader, isJsonHeader, type headerParts } from "./header-parts";
import { plainPropertyDates, type PropertyScalar } from "./values";

export interface PropertyChange {
  from: number;
  to: number;
  insert: string;
}

type Header = NonNullable<ReturnType<typeof headerParts>>;

/**
 * A string that opens like a document marker. yaml writes one at the root as a
 * block scalar, which a key or a list item cannot be, so it is quoted.
 */
const markerLike = (value: unknown): value is string =>
  typeof value === "string" && /^(?:---|\.\.\.)/.test(value);

export const yamlValue = (value: unknown): string =>
  markerLike(value)
    ? JSON.stringify(value)
    : loadYaml()
        .stringify(plainPropertyDates(value), {
          collectionStyle: "flow",
          flowCollectionPadding: false,
          lineWidth: 0,
          aliasDuplicateObjects: false,
          defaultKeyType: "PLAIN",
        })
        .trimEnd();

/**
 * A block list item: quoted only where YAML needs it (a comma does not). A
 * line break is quoted too: yaml writes it as a block scalar whose lines start
 * at column 0, which an indented `- ` item cannot hold.
 */
export const blockItem = (value: unknown): string =>
  markerLike(value) || (typeof value === "string" && /[\r\n]/.test(value))
    ? JSON.stringify(value)
    : loadYaml().stringify(value, { lineWidth: 0 }).trimEnd();

/** Whether a value is a list of scalars, which Obsidian writes as a block list. */
const isScalarList = (value: unknown): value is readonly unknown[] =>
  Array.isArray(value) && value.every((item) => scalarValue(item));

/**
 * A property's value as the text after its `key:`, as Obsidian writes it: a
 * list of scalars as a block list two spaces in (an empty one as nothing at
 * all), anything else on the key's line.
 */
export function valueAfterKey(value: unknown, eol: string): string {
  if (isScalarList(value)) {
    return value.map((item) => `${eol}  - ${blockItem(item)}`).join("");
  }
  return ` ${yamlValue(value)}`;
}

/** Where the value of `node` may start: just after its key's colon. */
function afterColon(body: string, start: number): number | undefined {
  let at = start - 1;
  while (at >= 0 && /[ \t\r\n]/u.test(body[at]!)) {
    at--;
  }
  return body[at] === ":" ? at + 1 : undefined;
}

/** Property names stay plain unless YAML requires quoting. */
export const yamlKey = (key: string): string =>
  markerLike(key)
    ? JSON.stringify(key)
    : loadYaml()
        .stringify(key, {
          lineWidth: 0,
          defaultStringType: "PLAIN",
          defaultKeyType: "PLAIN",
        })
        .trimEnd();

/**
 * Whether a value reads back as the one written. An empty list is written as
 * a bare `key:`, as Obsidian writes it, which reads back as no value.
 */
export function sameWritten(after: unknown, written: unknown): boolean {
  const empty = Array.isArray(written) && written.length === 0;
  return (
    JSON.stringify(after) === JSON.stringify(written) ||
    (empty && (after === null || after === undefined))
  );
}

export const scalarValue = (value: unknown): value is PropertyScalar =>
  value === null ||
  typeof value === "string" ||
  typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value));

/** Where a YAML `#` comment (outside quotes) begins before `pos` on the line, or -1. */
function commentStart(body: string, lineStart: number, pos: number): number {
  let inSingle = false;
  let inDouble = false;
  for (let i = lineStart; i < pos; i++) {
    const ch = body[i]!;
    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "#" && (i === lineStart || /[ \t]/.test(body[i - 1]!))) {
      return i;
    }
  }
  return -1;
}

const commentStartsBefore = (
  body: string,
  lineStart: number,
  pos: number,
): boolean => commentStart(body, lineStart, pos) >= 0;

/** Include a leading `&anchor` so replacement does not leave aliases retargeted. */
export function valueStart(
  body: string,
  start: number,
  anchor: string | null | undefined,
): number {
  if (!anchor) {
    return start;
  }
  const token = `&${anchor}`;
  // Prefer the last real anchor token at or before start; skip comment text.
  let at = -1;
  for (let from = 0; from <= start;) {
    const found = body.indexOf(token, from);
    if (found < 0 || found > start) {
      break;
    }
    const after = body[found + token.length];
    const whole = !after || !/[A-Za-z0-9_-]/.test(after);
    const lineStart = body.lastIndexOf("\n", found - 1) + 1;
    if (whole && !commentStartsBefore(body, lineStart, found)) {
      at = found;
    }
    from = found + 1;
  }
  return at >= 0 ? at : start;
}

/**
 * Where the comment on a line begins before `pos`, when it follows a colon or
 * starts the line, or -1. Quotes are not tracked: a plain key may hold one
 * (`owner's list: # keep`), which `commentStart` would read as a quoted scalar.
 */
function commentAfterColon(
  body: string,
  lineStart: number,
  pos: number,
): number {
  for (let i = lineStart; i < pos; i++) {
    if (body[i] === "#" && (i === lineStart || /[ \t]/.test(body[i - 1]!))) {
      const before = body.slice(lineStart, i).trimEnd();
      if (before === "" || before.endsWith(":")) {
        return i;
      }
    }
  }
  return -1;
}

/** `afterColon`, stepping back over comments between the colon and `start`. */
function afterColonPastComments(
  body: string,
  start: number,
): number | undefined {
  let at = start;
  while (at > 0) {
    const colon = afterColon(body, at);
    if (colon !== undefined) {
      return colon;
    }
    const end = body.slice(0, at).trimEnd().length;
    if (end === 0) {
      return undefined;
    }
    const hash = commentAfterColon(
      body,
      body.lastIndexOf("\n", end - 1) + 1,
      end,
    );
    if (hash < 0) {
      return undefined;
    }
    at = hash;
  }
  return undefined;
}

/**
 * A list under a key with a comment between the key and its items
 * (`tags: # note`, items flush left): the comment lines stay and the item
 * lines are rewritten in place, as a block list two spaces in.
 */
function commentedListChange(
  source: string,
  header: Header,
  list: { node: ListNode; end: number },
  value: readonly unknown[],
): PropertyChange | undefined {
  const { body, offset, eol } = header;
  const { node, end } = list;
  const { range } = node;
  const lineStart = body.lastIndexOf("\n", range[0]! - 1) + 1;
  if (
    afterColonPastComments(body, range[0]!) === undefined ||
    body.slice(lineStart, range[0]).trim() !== ""
  ) {
    return undefined;
  }
  // From the end of the line above, so an emptied list leaves no blank line.
  const from = offset + lineStart - eol.length;
  const lineEnd = body.indexOf("\n", end);
  const to =
    offset +
    end +
    body.slice(end, lineEnd < 0 ? undefined : lineEnd).trimEnd().length;
  const items = blockListText({
    body,
    node,
    values: value,
    eol,
    write: blockItem,
  });
  return { from, to, insert: items };
}

type ListNode = {
  range: readonly number[];
  anchor?: string | null | undefined;
  tag?: string | null | undefined;
};

const isBlockList = (node: unknown): node is { items: ListNode[] } => {
  const yaml = loadYaml();
  return yaml.isSeq(node) && !node.flow && node.items.length > 0;
};

/**
 * Where a value's own text ends. A block list's range runs on over the line
 * break, and over indented comment lines, after its last item.
 */
function valueEnd(body: string, node: ListNode): number {
  const last = isBlockList(node) ? node.items.at(-1)!.range : node.range;
  return body.slice(0, last[1]!).trimEnd().length;
}

const isEmptyBeforeComment = (node: ListNode, rest: string): boolean =>
  !node.anchor &&
  !node.tag &&
  node.range[0] === node.range[1] &&
  rest.trimStart().startsWith("#");

/** A list of scalars written as Obsidian writes it, from just after `key:`. */
function blockListChange(
  source: string,
  header: Header,
  node: ListNode,
  value: unknown,
): PropertyChange | undefined {
  if (isFlowHeader(header.body)) {
    return undefined;
  }
  const colon = node.anchor
    ? undefined
    : afterColon(header.body, node.range[0]!);
  // A comment after the list stays where it is: the list keeps its style.
  const end = valueEnd(header.body, node);
  const lineEnd = header.body.indexOf("\n", end);
  const rest = header.body.slice(end, lineEnd < 0 ? undefined : lineEnd);
  if (isScalarList(value) && isEmptyBeforeComment(node, rest)) {
    // The items go under the key's line, so the comment stays with the key.
    const at = header.offset + end + rest.trimEnd().length;
    const items = blockListText({
      body: header.body,
      node,
      values: value,
      eol: header.eol,
      write: blockItem,
    });
    return { from: at, to: at, insert: items };
  }
  // A block item's own comment is written again with the item.
  if (!isScalarList(value) || (!isBlockList(node) && rest.includes("#"))) {
    return undefined;
  }
  if (colon === undefined) {
    return node.anchor
      ? undefined
      : commentedListChange(source, header, { node, end }, value);
  }
  const from = header.offset + colon;
  const to = header.offset + end + rest.trimEnd().length;
  const items = blockListText({
    body: header.body,
    node,
    values: value,
    eol: header.eol,
    write: blockItem,
  });
  return { from, to, insert: items };
}

/** Include a leading `!!tag` so edits drop the tag with the scalar value. */
function taggedScalarStart(
  body: string,
  start: number,
  range0: number,
  tag: string | null | undefined,
): number {
  if (!tag?.startsWith("tag:yaml.org,2002:")) {
    return start;
  }
  const token = `!!${tag.slice("tag:yaml.org,2002:".length)}`;
  // Prefer the last real tag token at or before the scalar; skip comment text.
  let at = -1;
  const searchFrom = Math.max(0, range0 - token.length - 16);
  for (let from = searchFrom; from < range0;) {
    const found = body.indexOf(token, from);
    if (found < 0 || found >= range0) {
      break;
    }
    const after = body[found + token.length];
    const whole = !after || !/[A-Za-z0-9_-]/.test(after);
    const lineStart = body.lastIndexOf("\n", found - 1) + 1;
    if (whole && !commentStartsBefore(body, lineStart, found)) {
      at = found;
    }
    from = found + 1;
  }
  return at >= 0 ? Math.min(start, at) : start;
}

/** A value written where `node` stands, in the node's own quoting. */
function replacementText(header: Header, node: Node, value: unknown): string {
  const write = isJsonHeader(header.body) ? JSON.stringify : yamlValue;
  // Complex sequences (list-of-maps) are replaced wholesale as YAML text.
  let insert = isScalarList(value)
    ? flowListText({ body: header.body, node, values: value, write })
    : write(value);
  if (typeof value === "string" && /[\r\n]/.test(value)) {
    // Mid-line replacements cannot use a plain multiline scalar.
    insert = JSON.stringify(value);
  } else if (
    loadYaml().isScalar(node) &&
    typeof value === typeof node.value &&
    typeof value === "string"
  ) {
    if (node.type === "QUOTE_SINGLE") {
      insert = "'" + value.replaceAll("'", "''") + "'";
    } else if (node.type === "QUOTE_DOUBLE") {
      insert = JSON.stringify(value);
    }
  }
  return insert;
}

/**
 * A cleared `key: value` line keeps the key alone, as Obsidian writes it.
 * Undefined inside a flow mapping or after a tag or anchor, where `null` is
 * written out.
 */
function emptiedLine(
  source: string,
  from: number,
  to: number,
): PropertyChange | undefined {
  let start = from;
  while (source[start - 1] === " " || source[start - 1] === "\t") {
    start--;
  }
  const endsLine = /^[ \t]*(?:#[^\n]*)?(?:\r?\n|$)/.test(source.slice(to));
  return source[start - 1] === ":" && endsLine
    ? { from: start, to, insert: "" }
    : undefined;
}

export function setPropertyChange(
  source: string,
  header: Header,
  node: unknown,
  value: unknown,
): PropertyChange | undefined {
  if (!loadYaml().isNode(node) || !node.range) {
    return undefined;
  }
  const list = blockListChange(source, header, node as ListNode, value);
  if (list) {
    return list;
  }
  let insert = replacementText(header, node, value);
  const contentStart = loadYaml().isScalar(node)
    ? taggedScalarStart(
        header.body,
        valueStart(header.body, node.range[0], node.anchor),
        node.range[0],
        node.tag,
      )
    : valueStart(header.body, node.range[0], node.anchor);
  const from = header.offset + contentStart;
  const to = header.offset + node.range[1];
  const empty = value === null ? emptiedLine(source, from, to) : undefined;
  if (empty) {
    return empty;
  }
  if (source[from - 1] === ":") {
    insert = " " + insert;
  }
  if (source.slice(from, to).endsWith("\n")) {
    insert += header.eol;
  }
  // An empty value sits right before its comment, which needs a space. A block
  // value also ends before a "#", the one opening the next line.
  if (node.range[0] === node.range[1] && source[to] === "#") {
    insert += " ";
  }
  return { from, to, insert };
}

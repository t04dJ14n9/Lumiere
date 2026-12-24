/**
 * A tag rename in the `tags` property. Only the items that change are
 * written, each in its own quoting; comments, order, list style and line
 * endings stay (Obsidian 1.16 writes the whole block again).
 */
import type { Document, Scalar, YAMLSeq } from "yaml";
import { frontmatter } from "../properties/frontmatter";
import { headerParts } from "../properties/header-parts";
import { loadYaml } from "../properties/load-yaml";
import {
  sameWritten,
  setPropertyChange,
  type PropertyChange,
} from "../properties/yaml-value";
import { isTagCharacter, tagMatches, tagsPropertyKey } from "./grammar";
import { renamedTag } from "./rename";

type Header = NonNullable<ReturnType<typeof headerParts>>;

export interface PropertyTagChange {
  edits: PropertyChange[];
  /** The tags that were renamed, as they were. */
  tags: string[];
}

/**
 * The name a rename reads in a property item: trimmed, without one `#`, and
 * without spaces. It need not be a whole tag: `a/v1.2` is below `a`, though
 * no tag in a note's text can be it.
 */
function itemName(value: unknown): string | undefined {
  const name =
    typeof value === "string" ? value.trim().replace(/^#/, "") : undefined;
  return name && !/\s/.test(name) ? name : undefined;
}

interface Item {
  /** The value after the rename: the same one when nothing changes. */
  next: unknown;
  /** The name as it was, when this item is renamed. */
  renamedFrom: string | undefined;
  /** The name after the rename, lower-cased; undefined for no name. */
  key: string | undefined;
}

function renamedItem(value: unknown, from: string, to: string): Item {
  const name = itemName(value);
  const renamed = name === undefined ? undefined : renamedTag(name, from, to);
  if (renamed === undefined || renamed === name) {
    return {
      next: value,
      renamedFrom: undefined,
      key: name?.toLowerCase(),
    };
  }
  return {
    next: (value as string).replace(name!, () => renamed),
    renamedFrom: name,
    key: renamed.toLowerCase(),
  };
}

/**
 * Whether a renamed item goes: another of its new name is not renamed, or
 * comes first. An item that is not renamed always stays.
 */
function isRepeat(items: readonly Item[], index: number): boolean {
  const { renamedFrom, key } = items[index]!;
  return (
    renamedFrom !== undefined &&
    items.some(
      (other, at) =>
        at !== index &&
        other.key === key &&
        (other.renamedFrom === undefined || at < index),
    )
  );
}

/**
 * Whether the tags property has `tag` or one below it, the items a note's
 * tags leave out (`a/v1.2`) included.
 */
export function propertyHasTag(
  values: Record<string, unknown>,
  tag: string,
): boolean {
  const key = tagsPropertyKey(Object.keys(values));
  const value = key === undefined ? undefined : values[key];
  return (Array.isArray(value) ? value : [value]).some((item) => {
    const name = itemName(item);
    return name !== undefined && tagMatches(name, tag);
  });
}

/** A value that can be rewritten without changing anything else. */
function isPlainString(node: unknown): node is Scalar<string> {
  return (
    loadYaml().isScalar(node) &&
    typeof node.value === "string" &&
    !node.anchor &&
    !node.tag &&
    !/BLOCK/.test(node.type ?? "")
  );
}

/** Takes a `- ` item's line out; a comment on it keeps a line of its own. */
function blockRemoval(
  header: Header,
  item: Scalar<string>,
): PropertyChange | undefined {
  const { body, offset, eol } = header;
  const [start, end] = item.range!;
  const lineStart = body.lastIndexOf("\n", start - 1) + 1;
  const marker = /^([ \t]*)-[ \t]+$/.exec(body.slice(lineStart, start));
  if (!marker) {
    return undefined;
  }
  const lineEnd = body.indexOf("\n", end);
  const to = lineEnd < 0 ? body.length : lineEnd + 1;
  const rest = body.slice(end, to).trim();
  return {
    from: offset + lineStart,
    to: offset + to,
    insert: rest.startsWith("#") ? `${marker[1]}${rest}${eol}` : "",
  };
}

/**
 * Takes items out of `[a, b]`, with the comma before them, or after them for
 * the items ahead of the first one kept.
 */
function flowRemovals(
  header: Header,
  nodes: readonly Scalar<string>[],
  items: Target["items"],
): PropertyChange[] | undefined {
  const { body, offset } = header;
  const kept = items.findIndex((item) => !item.isDropped);
  const spans = items.flatMap((item, index): [number, number][] => {
    if (!item.isDropped || (index > 0 && index < kept)) {
      return [];
    }
    return index < kept
      ? [[nodes[0]!.range![0], nodes[kept]!.range![0]]]
      : [[nodes[index - 1]!.range![1], nodes[index]!.range![1]]];
  });
  // A comment between two items would go with them.
  const isPlain = nodes.every(
    (node, index) =>
      index === 0 ||
      /^\s*,\s*$/.test(body.slice(nodes[index - 1]!.range![1], node.range![0])),
  );
  return isPlain
    ? spans.map(([from, to]) => ({
        from: offset + from,
        to: offset + to,
        insert: "",
      }))
    : undefined;
}

interface Target {
  source: string;
  header: Header;
  node: unknown;
  items: (Item & { isDropped: boolean })[];
}

/** The edits for `items`, or undefined when one cannot be made safely. */
function itemEdits({
  source,
  header,
  node,
  items,
}: Target): PropertyChange[] | undefined {
  const yaml = loadYaml();
  const list = yaml.isSeq(node) ? (node as YAMLSeq) : undefined;
  if (list && (list.anchor || list.tag)) {
    return undefined;
  }
  const nodes = (list ? list.items : [node]) as Scalar<string>[];
  const changed = items.flatMap((item, i) =>
    item.renamedFrom === undefined ? [] : [i],
  );
  if (!changed.every((index) => isPlainString(nodes[index]))) {
    return undefined;
  }
  const rewrites = changed
    .filter((index) => !items[index]!.isDropped)
    .map((index) =>
      setPropertyChange(source, header, nodes[index], items[index]!.next),
    );
  const dropped = changed.filter((index) => items[index]!.isDropped);
  let removals: (PropertyChange | undefined)[] | undefined = [];
  if (dropped.length) {
    removals = list!.flow
      ? flowRemovals(header, nodes, items)
      : dropped.map((index) => blockRemoval(header, nodes[index]!));
  }
  const edits = removals && [...rewrites, ...removals];
  return edits?.every((edit) => edit !== undefined)
    ? (edits as PropertyChange[])
    : undefined;
}

/** The pair holding the note's tags: `tags` itself, else another spelling. */
function tagsPair(document: Document) {
  const { isMap, isScalar } = loadYaml();
  if (!isMap(document.contents)) {
    return undefined;
  }
  const pairs = document.contents.items.flatMap((pair) =>
    isScalar(pair.key) && typeof pair.key.value === "string"
      ? [{ key: pair.key.value, node: pair.value }]
      : [],
  );
  const keys = pairs.map((pair) => pair.key);
  const key = keys.includes("tags") ? "tags" : tagsPropertyKey(keys);
  return pairs.find((pair) => pair.key === key);
}

/** Whether the header reads as before, but for the tags now being `tags`. */
function readsAs(
  source: string,
  edits: readonly PropertyChange[],
  key: string,
  tags: unknown,
): boolean {
  const before = frontmatter(source)?.values;
  const next = [...edits]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, edit) =>
        text.slice(0, edit.from) + edit.insert + text.slice(edit.to),
      source,
    );
  return sameWritten(frontmatter(next)?.values, { ...before, [key]: tags });
}

/** The runs of tag characters in `text`. */
const words = (text: string): string[] =>
  Array.from(text, (unit) => (isTagCharacter(unit) ? unit : " "))
    .join("")
    .split(" ");

/**
 * Whether the tags property of a header that is not valid YAML seems to hold
 * `tag` or one below it, going by its key's line and the lines under it.
 */
function seemsToHold(body: string, tag: string): boolean {
  const key = /^tags[ \t]*:/i;
  let isUnderTags = false;
  return body.split("\n").some((line) => {
    // Only a line that is not blank, indented, listed or a comment has a key.
    if (!/^(?:$|[\s#]|-(?:\s|$))/.test(line)) {
      isUnderTags = key.test(line);
    }
    return (
      isUnderTags &&
      words(line.replace(key, "")).some((word) => tagMatches(word, tag))
    );
  });
}

/**
 * The edits that rename `from` to `to` in a note's tags property; `blocked`
 * when it holds the tag (or may, being invalid YAML) but cannot be changed
 * without touching something else.
 */
export function renameTagProperty(
  source: string,
  from: string,
  to: string,
): PropertyTagChange | "blocked" | undefined {
  const header = headerParts(source);
  if (!header) {
    return undefined;
  }
  const document = loadYaml().parseDocument(header.body, { uniqueKeys: true });
  if (document.errors.length) {
    return seemsToHold(header.body, from) ? "blocked" : undefined;
  }
  const pair = tagsPair(document);
  if (!pair) {
    return undefined;
  }
  const value: unknown = loadYaml().isNode(pair.node)
    ? pair.node.toJS(document)
    : pair.node;
  const renamed = (Array.isArray(value) ? value : [value]).map((item) =>
    renamedItem(item, from, to),
  );
  const items = renamed.map((item, index) => ({
    ...item,
    isDropped: isRepeat(renamed, index),
  }));
  const tags = items.flatMap((item) => item.renamedFrom ?? []);
  if (tags.length === 0) {
    return undefined;
  }
  const edits = itemEdits({ source, header, node: pair.node, items });
  const kept = items.filter((item) => !item.isDropped).map((item) => item.next);
  const expected = Array.isArray(value) ? kept : kept[0];
  return edits && readsAs(source, edits, pair.key, expected)
    ? { edits, tags }
    : "blocked";
}

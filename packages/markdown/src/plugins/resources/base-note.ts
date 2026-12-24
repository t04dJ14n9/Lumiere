/**
 * What a base reads of a note: its properties, and its `file.tags`,
 * `file.links` and `file.embeds` as Obsidian 1.16.2 lists them.
 */
import type { LinkMetadata, NoteMetadata } from "../../markdown/metadata";
import { linkSyntax } from "../../markdown/metadata/linkpaths";
import type { BaseNoteEntry } from "../../markdown/bases";
import { tagsPropertyKey } from "../../markdown/tags/grammar";
import {
  isExternalLink,
  linkLabel,
  splitMarkdownDestination,
} from "../../shared/vault-path";

/** How deep a property's lists and objects may nest, and how many values. */
const MAX_DEPTH = 8;
const MAX_VALUES = 10_000;

/** A note's properties as plain JSON, cut where they nest or grow too far. */
export function sanitizeFrontmatter(
  raw?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!raw) {
    return undefined;
  }
  // A YAML alias can make a value hold itself, or hold millions of others.
  let left = MAX_VALUES;
  const copy = (value: unknown, depth: number): unknown => {
    if (value === null || left-- <= 0 || depth > MAX_DEPTH) {
      return null;
    }
    if (value instanceof Date) {
      return value.toISOString().slice(0, 10);
    }
    if (Array.isArray(value)) {
      return value.map((item) => copy(item, depth + 1));
    }
    if (typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          copy(item, depth + 1),
        ]),
      );
    }
    return ["string", "number", "boolean"].includes(typeof value)
      ? value
      : String(value);
  };
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [key, copy(value, 1)]),
  );
}

/** A link to a vault file: its target as written, and what it shows. */
export interface Link {
  target: string;
  label: string;
}

/**
 * A note's links, in Obsidian's order: links in properties, then in the body,
 * then embeds. External addresses are not links to files.
 */
export function noteLinks(
  meta: NoteMetadata,
): Pick<BaseNoteEntry, "links" | "linkLabels" | "embeds"> {
  return {
    ...linkFields(linkList(meta)),
    embeds: meta.embeds.flatMap(fileLink).map((link) => link.target),
  };
}

export function linkList(meta: NoteMetadata): Link[] {
  return [...meta.frontmatterLinks, ...meta.links, ...meta.embeds].flatMap(
    fileLink,
  );
}

/** Links as an entry holds them: what one shows only where its target differs. */
export function linkFields(
  all: readonly Link[],
): Pick<BaseNoteEntry, "links" | "linkLabels"> {
  const labels = all.flatMap(({ target, label }, at) =>
    label === linkLabel(target) ? [] : [[String(at), label] as const],
  );
  return {
    links: all.map((link) => link.target),
    ...(labels.length > 0 && { linkLabels: Object.fromEntries(labels) }),
  };
}

function fileLink(link: LinkMetadata): Link[] {
  const syntax = linkSyntax(link);
  let target = link.link;
  if (syntax === "markdown") {
    if (isExternalLink(target)) {
      return [];
    }
    const { path, subpath } = splitMarkdownDestination(target);
    target = path + subpath;
  }
  // A property link brings its shown text, its source being YAML-escaped;
  // a wikilink there without one shows its target.
  const text =
    link.displayText ??
    (syntax === "wikilink"
      ? link.link
      : /^!?\[(.*)\]\(/s.exec(link.original)?.[1]);
  return [{ target, label: text || linkLabel(target) }];
}

/**
 * The body's tags, then those of the `tags` property, each once. A text there
 * is one tag, and one that holds a space is none.
 */
export function noteTags(
  meta: NoteMetadata,
  properties: Record<string, unknown> | undefined,
): string[] {
  // The parser adds the property's tags too, at the header's own position.
  const inBody = meta.tags.filter(
    ({ position }) => !meta.frontmatter || position.start.offset > 0,
  );
  const key = tagsPropertyKey(Object.keys(properties ?? {}));
  const property = key === undefined ? undefined : properties![key];
  const inProperty = (Array.isArray(property) ? property : [property]).filter(
    (item): item is string => typeof item === "string" && !/\s/.test(item),
  );
  const names = [...inBody.map(({ tag }) => tag), ...inProperty].map((tag) =>
    tag.replace(/^#/, ""),
  );
  return [...new Set(names.filter(Boolean))].map((name) => `#${name}`);
}

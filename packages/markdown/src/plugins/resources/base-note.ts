/**
 * What a base reads of a note: its properties, and its `file.tags`,
 * `file.links` and `file.embeds` as Obsidian 1.16.2 lists them.
 */
import { linkDestination, wikiTarget } from "../../markdown/html/helpers";
import type { LinkMetadata, NoteMetadata } from "../../markdown/metadata";
import { linkSyntax } from "../../markdown/metadata/linkpaths";
import type { BaseNoteEntry } from "../../markdown/bases";
import { tagsPropertyKey } from "../../markdown/tags/grammar";
import {
  isExternalLink,
  linkLabel,
  splitMarkdownDestination,
  type LinkSyntax,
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

interface WrittenLink extends Link {
  syntax: LinkSyntax;
}

/**
 * A note's links, in Obsidian's order: links in properties, then in the body,
 * then embeds. External addresses are not links to files.
 */
export function noteLinks(
  meta: NoteMetadata,
  properties: Record<string, unknown> | undefined,
): Pick<BaseNoteEntry, "links" | "linkLabels" | "embeds"> {
  return {
    ...linkFields(linkList(meta, properties)),
    embeds: meta.embeds.flatMap(bodyLink).map((link) => link.target),
  };
}

export function linkList(
  meta: NoteMetadata,
  properties = sanitizeFrontmatter(meta.frontmatter),
): Link[] {
  return [
    ...propertyLinks(properties),
    ...meta.links.flatMap(bodyLink),
    ...meta.embeds.flatMap(bodyLink),
  ];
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

/**
 * The files the properties' Markdown links name, which the vault index does
 * not count as links: it reads only `[[...]]` in properties.
 */
export function propertyMarkdownPaths(
  properties: Record<string, unknown> | undefined,
): string[] {
  return propertyLinks(properties).flatMap(({ target, syntax }) => {
    const [path] = target.split("#");
    return syntax === "markdown" && path ? [path] : [];
  });
}

function bodyLink(link: LinkMetadata): WrittenLink[] {
  const syntax = linkSyntax(link);
  const text =
    syntax === "wikilink"
      ? link.displayText
      : /^!?\[(.*)\]\(/s.exec(link.original)?.[1];
  return vaultLink(link.link, text, syntax);
}

/**
 * The links of the properties whose whole text is one link, inside lists and
 * objects too: `[[Note]]` or `[label](note.md)`, `<...>` around a path with
 * spaces.
 */
function propertyLinks(value: unknown): WrittenLink[] {
  if (typeof value === "object" && value !== null) {
    return Object.values(value).flatMap(propertyLinks);
  }
  if (typeof value !== "string") {
    return [];
  }
  const text = value.trim();
  const wiki = /^\[\[([^[\]]+)\]\]$/.exec(text);
  if (wiki) {
    const { target, label } = wikiTarget(wiki[1]!);
    return vaultLink(target, label, "wikilink");
  }
  const inline = /^\[([^\]]*)\]\((<[^<>\n]*>|[^)\s]+)\)$/.exec(text);
  return inline
    ? vaultLink(linkDestination(inline[2]!), inline[1], "markdown")
    : [];
}

function vaultLink(
  written: string,
  text: string | undefined,
  syntax: LinkSyntax,
): WrittenLink[] {
  let target = written;
  if (syntax === "markdown") {
    if (isExternalLink(written)) {
      return [];
    }
    const { path, subpath } = splitMarkdownDestination(written);
    target = path + subpath;
  }
  return [{ target, label: text || linkLabel(target), syntax }];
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

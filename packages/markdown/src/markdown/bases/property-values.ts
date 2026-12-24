import { tagsPropertyKey } from "../tags/grammar";
import { parseDateText } from "./dates";
import type { BaseNoteEntry } from "./types";
import { NULL_VAL, bool, list, num, str, type RuntimeVal } from "./values";

/**
 * A property's value as formulas see it. Its type comes from the value
 * alone, whatever type the vault gives the property.
 */
export function fromRawValue(raw: unknown): RuntimeVal {
  if (raw === null || raw === undefined) {
    return NULL_VAL;
  }
  if (typeof raw === "boolean") {
    return bool(raw);
  }
  if (typeof raw === "number") {
    return num(raw);
  }
  if (typeof raw === "string") {
    return fromText(raw);
  }
  if (Array.isArray(raw)) {
    return list(raw.map(fromRawValue));
  }
  if (typeof raw !== "object") {
    return NULL_VAL;
  }
  return {
    kind: "object",
    fields: new Map(
      Object.entries(raw).map(([key, value]) => [key, fromRawValue(value)]),
    ),
  };
}

function fromText(raw: string): RuntimeVal {
  if (raw.startsWith("[[") && raw.endsWith("]]")) {
    return wikiLink(raw.slice(2, -2));
  }
  if (isAddress(raw)) {
    return { kind: "url", url: raw };
  }
  return parseDateText(raw) ?? str(raw);
}

/** `target|display`, the text between a link's brackets. */
export function wikiLink(inner: string): RuntimeVal {
  const bar = inner.lastIndexOf("|");
  return bar < 0
    ? { kind: "link", target: inner }
    : {
        kind: "link",
        target: inner.slice(0, bar),
        display: str(inner.slice(bar + 1)),
      };
}

/** `scheme:rest` with no space, but not a script or data URL. */
export function isAddress(text: string): boolean {
  return (
    /^[a-z][a-z\d+.-]*:\S+$/i.test(text) &&
    !/^(?:javascript|vbscript|data):/i.test(text) &&
    !/^(?:https?|ftp|wss?):\/*$/i.test(text)
  );
}

/** A property's name among a note's, whatever its case. */
export function propertyKey(
  fields: Iterable<string>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  let found: string | undefined;
  for (const key of fields) {
    if (key === name) {
      return key;
    }
    if (found === undefined && key.toLowerCase() === lower) {
      found = key;
    }
  }
  return found;
}

/** A `tags` property's text or list of texts, each a tag. */
function tagList(raw: unknown): RuntimeVal | undefined {
  const items = typeof raw === "string" ? [raw] : raw;
  if (!Array.isArray(items)) {
    return undefined;
  }
  return {
    kind: "list",
    tags: true,
    items: items
      .filter((item): item is string => typeof item === "string" && item !== "")
      .map((item) => ({
        kind: "tag",
        value: item.startsWith("#") ? item : `#${item}`,
      })),
  };
}

/** The value of `key`, one of the note's `properties`. */
function propertyValue(
  key: string,
  properties: Record<string, unknown>,
): RuntimeVal {
  const raw = properties[key];
  const isTags =
    key.toLowerCase() === "tags" &&
    key === tagsPropertyKey(Object.keys(properties));
  return (isTags ? tagList(raw) : undefined) ?? fromRawValue(raw);
}

export function readNoteProperty(
  entry: BaseNoteEntry,
  name: string,
): RuntimeVal {
  const properties = entry.frontmatter;
  if (!properties) {
    return NULL_VAL;
  }
  const key = Object.hasOwn(properties, name)
    ? name
    : propertyKey(Object.keys(properties), name);
  return key === undefined ? NULL_VAL : propertyValue(key, properties);
}

/** All of a note's properties, as `note` and `file.properties`. */
export function propertiesObject(entry: BaseNoteEntry): RuntimeVal {
  const properties = entry.frontmatter ?? {};
  return {
    kind: "object",
    fields: new Map(
      Object.keys(properties).map((key) => [
        key,
        propertyValue(key, properties),
      ]),
    ),
  };
}

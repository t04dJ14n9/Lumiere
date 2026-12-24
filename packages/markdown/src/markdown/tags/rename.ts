/**
 * The names a tag rename or move gives, as Obsidian 1.16 does (read in
 * 1.16.2). Tags are compared ignoring case and by whole `/` segments.
 */
import { tagMatches, validTag } from "./grammar";

/** `a` for `a/b`; empty for a top-level tag. */
export function parentTag(tag: string): string {
  return tag.slice(0, Math.max(0, tag.lastIndexOf("/")));
}

/**
 * What `tag` becomes when `from` is renamed to `to`, or undefined when it is
 * neither `from` nor below it. The segments below keep their own spelling.
 */
export function renamedTag(
  tag: string,
  from: string,
  to: string,
): string | undefined {
  if (!tagMatches(tag, from)) {
    return undefined;
  }
  // As many segments as `from` has give way to `to`. Counted, not measured:
  // lower-casing can change a name's length (`İ`).
  const deeper = from.split("/").length - 1;
  const renamed = new RegExp(`^[^/]*(?:/[^/]*){${deeper}}`);
  return tag.replace(renamed, () => to);
}

/**
 * The full name typed for `tag`: one leading `#` is dropped, and in the
 * nested view the text replaces the last segment only. Undefined for no text.
 */
export function typedTagName(
  tag: string,
  typed: string,
  nested: boolean,
): string | undefined {
  const text = typed.trim();
  if (!text) {
    return undefined;
  }
  const name = text.replace(/^#/, "");
  const parent = nested ? parentTag(tag) : "";
  return parent ? `${parent}/${name}` : name;
}

/** Why `from` cannot be renamed to `to`. */
export function tagNameProblem(
  from: string,
  to: string,
): "inside" | "invalid" | undefined {
  if (!validTag(to) || to.split("/").includes("")) {
    return "invalid";
  }
  return to.toLowerCase().startsWith(`${from.toLowerCase()}/`)
    ? "inside"
    : undefined;
}

/**
 * `tag` moved under `parent` (empty for the top level), with its last segment
 * only; undefined when it is already there or would move into itself.
 */
export function movedTag(tag: string, parent: string): string | undefined {
  const isThere = parent.toLowerCase() === parentTag(tag).toLowerCase();
  if (isThere || (parent && tagMatches(parent, tag))) {
    return undefined;
  }
  const last = tag.slice(tag.lastIndexOf("/") + 1);
  return parent ? `${parent}/${last}` : last;
}

export interface TagCollisions {
  /** The existing spelling of the new name, when it is taken. */
  self: string | undefined;
  /** Tags below the renamed one whose new names exist: old and existing. */
  nested: [string, string][];
}

/**
 * The tags a rename would merge with: those outside the renamed ones whose
 * name it would take. `tags` lists every tag path, parents included.
 */
export function tagCollisions(
  tags: readonly string[],
  from: string,
  to: string,
): TagCollisions | undefined {
  /** The tag that would take each new name, by that name lower-cased. */
  const arriving = new Map<string, string>();
  for (const tag of tags) {
    const name = renamedTag(tag, from, to);
    if (name !== undefined) {
      arriving.set(name.toLowerCase(), tag);
    }
  }
  let self: string | undefined;
  const nested: [string, string][] = [];
  for (const existing of tags) {
    const old = arriving.get(existing.toLowerCase());
    if (old === undefined || tagMatches(existing, from)) {
      continue;
    }
    if (old.toLowerCase() === from.toLowerCase()) {
      self = existing;
    } else {
      nested.push([old, existing]);
    }
  }
  nested.sort(([a], [b]) => a.localeCompare(b));
  return self === undefined && nested.length === 0
    ? undefined
    : { self, nested };
}

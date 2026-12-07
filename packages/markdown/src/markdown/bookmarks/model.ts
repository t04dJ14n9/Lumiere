/**
 * Obsidian's bookmarks, as its Bookmarks core plugin keeps them in
 * `<config folder>/bookmarks.json`: `{ "items": [...] }`, where each item has
 * a `type` and the fields of that type (docs/PARITY.md, "Bookmarks"):
 *
 * - `group`: `title` and `items`, which may hold groups again;
 * - `file`: a vault `path`, and a `subpath` for a heading (`#Heading`) or a
 *   block (`#^id`);
 * - `folder`: a vault `path`;
 * - `search`: a `query`;
 * - `graph`: a saved graph view's options;
 * - `url`: a `url`.
 *
 * Any item may have a `title` shown in place of its target, and a `ctime`.
 */
export interface Bookmark {
  /** Obsidian's `type`; empty when the item has none. */
  readonly type: string;
  readonly title?: string;
  readonly path?: string;
  readonly subpath?: string;
  readonly query?: string;
  readonly url?: string;
  /** A group's items; undefined for any other type. */
  readonly items?: readonly Bookmark[];
  /** The item as it was read, with every field, known or not. */
  readonly raw: Readonly<Record<string, unknown>>;
}

/** What a bookmark opens, which decides its row and its click. */
export type BookmarkKind =
  | "group"
  | "file"
  | "heading"
  | "block"
  | "folder"
  | "search"
  | "graph"
  | "url"
  /** A type Lumiere does not know, or a known one without its target. */
  | "unknown";

/**
 * Which bookmark an item is, without its place in a list: its type, target
 * (path, URL or query), subpath and title, and the titles of the groups
 * holding it, outermost first. Edits find their item by this, never by
 * index, so an item Obsidian inserted meanwhile cannot shift them onto
 * another one.
 */
export interface BookmarkIdentity {
  readonly type: string;
  readonly target?: string;
  readonly subpath?: string;
  readonly title?: string;
  readonly groupPath: readonly string[];
}

/** The file is JSON but not a bookmarks list: no `items` array. */
export class BookmarksFormatError extends Error {
  constructor() {
    super("bookmarks.json has no items list.");
    this.name = "BookmarksFormatError";
  }
}

/**
 * The items of a `bookmarks.json`. Throws when the text is not JSON or has
 * no `items` list; items that are not objects are left out, and items of
 * types Lumiere does not know are kept.
 */
export function parseBookmarks(text: string): Bookmark[] {
  const data: unknown = JSON.parse(text);
  if (!isRecord(data) || !Array.isArray(data.items)) {
    throw new BookmarksFormatError();
  }
  return readItems(data.items);
}

export function bookmarkKind(item: Bookmark): BookmarkKind {
  switch (item.type) {
    case "group":
      return "group";
    case "file":
      return item.path === undefined ? "unknown" : fileKind(item.subpath);
    case "folder":
      return item.path === undefined ? "unknown" : "folder";
    case "search":
      return item.query === undefined ? "unknown" : "search";
    case "graph":
      return "graph";
    case "url":
      return item.url === undefined ? "unknown" : "url";
    default:
      return "unknown";
  }
}

export function identityOf(
  item: Bookmark,
  groupPath: readonly string[],
): BookmarkIdentity {
  const target = item.path ?? item.url ?? item.query;
  return {
    type: item.type,
    ...(target === undefined ? {} : { target }),
    ...(item.subpath === undefined ? {} : { subpath: item.subpath }),
    ...(item.title === undefined ? {} : { title: item.title }),
    groupPath,
  };
}

/** One string per identity: equal identities give equal keys. */
export function identityKey(identity: BookmarkIdentity): string {
  return JSON.stringify([
    identity.groupPath,
    identity.type,
    identity.target ?? null,
    identity.subpath ?? null,
    identity.title ?? null,
  ]);
}

/** The heading or block a subpath names, as a link fragment: `Heading` or `^id`. */
export function subpathFragment(subpath: string | undefined): string {
  return (subpath ?? "").replace(/^#/, "");
}

function fileKind(subpath: string | undefined): BookmarkKind {
  const fragment = subpathFragment(subpath);
  if (!fragment) {
    return "file";
  }
  return fragment.startsWith("^") ? "block" : "heading";
}

function readItems(values: readonly unknown[]): Bookmark[] {
  return values.filter(isRecord).map(readItem);
}

function readItem(raw: Record<string, unknown>): Bookmark {
  const type = typeof raw.type === "string" ? raw.type : "";
  const strings: Record<string, string> = {};
  for (const field of ["title", "path", "subpath", "query", "url"]) {
    const value = raw[field];
    if (typeof value === "string") {
      strings[field] = value;
    }
  }
  const items =
    type === "group"
      ? { items: readItems(Array.isArray(raw.items) ? raw.items : []) }
      : {};
  return { type, ...strings, ...items, raw };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

import {
  bookmarkKind,
  identityKey,
  identityOf,
  subpathFragment,
  type Bookmark,
  type BookmarkIdentity,
  type BookmarkKind,
} from "../../markdown/bookmarks/model";
import type { TreeNode, TreeSource } from "../../shared/host";
import { contributionId } from "../../shared/setting-schema";
import { joinContained } from "../../shared/workspace-path";
import type { BookmarksState } from "./file";
import { t } from "@workshop/l10n";

export const VIEW_ID = contributionId("bookmarks");
/** A row's click; not in the palette, since it needs the row's target. */
export const OPEN_COMMAND = contributionId("bookmarks.open");

/** What a row opens: the argument of its click command. */
export interface BookmarkTarget {
  /** The row, to mark it missing. */
  readonly id: string;
  /** The vault the bookmark belongs to; paths are inside it. */
  readonly root: string;
  readonly kind: BookmarkKind;
  readonly type: string;
  readonly path?: string;
  readonly subpath?: string;
  readonly query?: string;
  readonly url?: string;
}

const ICONS: Partial<Record<BookmarkKind, string>> = {
  heading: "symbol-string",
  block: "symbol-snippet",
  folder: "folder",
  search: "search",
  graph: "type-hierarchy",
  url: "globe",
  unknown: "question",
};

/**
 * The Bookmarks view's rows, in the file's order, groups holding theirs.
 * Each row's id is its bookmark's identity (an ordinal tells identical
 * bookmarks apart), so an open group stays open when the file changes.
 */
export class BookmarksTree implements TreeSource {
  private readonly missing = new Set<string>();
  private readonly childrenOf = new Map<string, TreeNode[]>();
  private readonly identities = new Map<string, BookmarkIdentity>();

  constructor(private readonly load: () => Promise<BookmarksState>) {}

  async roots(): Promise<TreeNode[]> {
    const state = await this.load();
    this.childrenOf.clear();
    this.identities.clear();
    if (state.root === undefined) {
      return [];
    }
    return this.build(state.root, state.items, [], new Map());
  }

  children(node: TreeNode): TreeNode[] {
    return this.childrenOf.get(node.id) ?? [];
  }

  /** Which bookmark a row shows, for commands given the row. */
  identity(node: TreeNode): BookmarkIdentity | undefined {
    return this.identities.get(node.id);
  }

  /** The row's target was not found: it says so until the file changes. */
  markMissing(id: string): void {
    this.missing.add(id);
  }

  clearMissing(): void {
    this.missing.clear();
  }

  private build(
    root: string,
    items: readonly Bookmark[],
    groupPath: readonly string[],
    seen: Map<string, number>,
  ): TreeNode[] {
    return items.map((item) => {
      const identity = identityOf(item, groupPath);
      const key = identityKey(identity);
      const ordinal = seen.get(key) ?? 0;
      seen.set(key, ordinal + 1);
      const id = `${key}#${ordinal}`;
      this.identities.set(id, identity);
      if (bookmarkKind(item) === "group") {
        const path = [...groupPath, item.title ?? ""];
        this.childrenOf.set(id, this.build(root, item.items ?? [], path, seen));
        return { id, label: item.title ?? "", expanded: false };
      }
      return this.row(root, item, id);
    });
  }

  private row(root: string, item: Bookmark, id: string): TreeNode {
    const kind = bookmarkKind(item);
    const target: BookmarkTarget = { id, root, kind, ...targetFields(item) };
    const resourceUri = hasPath(kind)
      ? joinContained(root, item.path ?? "")
      : undefined;
    const icon = ICONS[kind];
    const description = this.missing.has(id)
      ? t("Missing")
      : describe(item, kind);
    const tooltip = explain(item, kind);
    return {
      id,
      label: item.title ?? defaultLabel(item, kind),
      ...(description ? { description } : {}),
      ...(tooltip ? { tooltip } : {}),
      ...(icon ? { icon } : {}),
      ...(resourceUri ? { resourceUri } : {}),
      command: { id: OPEN_COMMAND, args: [target] },
    };
  }
}

function targetFields(
  item: Bookmark,
): Omit<BookmarkTarget, "id" | "root" | "kind"> {
  const { type, path, subpath, query, url } = item;
  return {
    type,
    ...(path === undefined ? {} : { path }),
    ...(subpath === undefined ? {} : { subpath }),
    ...(query === undefined ? {} : { query }),
    ...(url === undefined ? {} : { url }),
  };
}

function hasPath(kind: BookmarkKind): boolean {
  return ["file", "heading", "block", "folder"].includes(kind);
}

/** A file by its name, a note without `.md`, as Obsidian names files in lists. */
function fileName(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.replace(/\.md$/i, "") || path;
}

function defaultLabel(item: Bookmark, kind: BookmarkKind): string {
  switch (kind) {
    case "file":
    case "heading":
    case "block":
    case "folder":
      return fileName(item.path ?? "");
    case "search":
      return item.query ?? "";
    case "graph":
      return t("Graph view");
    case "url":
      return item.url ?? "";
    default:
      return item.type || t("Bookmark");
  }
}

function describe(item: Bookmark, kind: BookmarkKind): string | undefined {
  switch (kind) {
    case "heading":
    case "block":
      return subpathFragment(item.subpath);
    case "search":
      return t("Search");
    case "unknown":
      return t("Not supported");
    default:
      return undefined;
  }
}

function explain(item: Bookmark, kind: BookmarkKind): string | undefined {
  switch (kind) {
    case "search":
      return t("Lumiere cannot open saved searches yet.");
    case "graph":
      return t("Lumiere cannot open saved graph views yet.");
    case "unknown":
      return t("Lumiere cannot open this kind of bookmark.");
    case "url":
      return item.url;
    default:
      return item.path === undefined
        ? undefined
        : `${item.path}${item.subpath ?? ""}`;
  }
}

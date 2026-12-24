import { renamedTag } from "../../markdown/tags/rename";
import { tagTree, type TagNode } from "../../markdown/tags/tree";
import type { TreeNode, TreeSource } from "../../shared/host";
import { isMarkdownPath } from "../../shared/vault-path";
import { contributionId } from "../../shared/setting-schema";
import type { VaultIndex } from "../vault/api";
import { versionStamp } from "../../shared/version-stamp";

export const VIEW_ID = contributionId("tags");
export const SEARCH_COMMAND = contributionId("tags.search");
export const FIND_COMMAND = contributionId("tags.find");
export const RENAME_COMMAND = contributionId("tags.rename");
export const MOVE_COMMAND = contributionId("tags.moveTo");
export const SORT_SETTING = "tags.viewSort";
export const NESTED_SETTING = "tags.viewNested";
export const NESTED_CONTEXT = `${VIEW_ID}.nested`;
export const ENABLE_NESTED = `${VIEW_ID}.enableNested`;
export const DISABLE_NESTED = `${VIEW_ID}.disableNested`;

/** Obsidian's four orders of the Tags pane: both ways by use count and by name. */
export const SORT_ORDERS = [
  "frequency",
  "frequencyReverse",
  "name",
  "nameReverse",
] as const;
export type TagSortOrder = (typeof SORT_ORDERS)[number];

/** The context key that is true while the view is in the order. */
export const SORT_CONTEXTS: Record<TagSortOrder, string> = {
  frequency: `${VIEW_ID}.sortFrequency`,
  frequencyReverse: `${VIEW_ID}.sortFrequencyReverse`,
  name: `${VIEW_ID}.sortName`,
  nameReverse: `${VIEW_ID}.sortNameReverse`,
};

/** The title-bar command that shows the order as checked. */
export const SORT_COMMANDS: Record<TagSortOrder, string> = {
  frequency: `${VIEW_ID}.sortByFrequency`,
  frequencyReverse: `${VIEW_ID}.sortByFrequencyReverse`,
  name: `${VIEW_ID}.sortByName`,
  nameReverse: `${VIEW_ID}.sortByNameReverse`,
};

/** The checked order's command cycles forward to the next order. */
export const NEXT_SORT: Record<TagSortOrder, TagSortOrder> = {
  frequency: "frequencyReverse",
  frequencyReverse: "name",
  name: "nameReverse",
  nameReverse: "frequency",
};

export function parseSortOrder(value: unknown): TagSortOrder {
  return SORT_ORDERS.includes(value as TagSortOrder)
    ? (value as TagSortOrder)
    : "frequency";
}

export interface TagsViewOptions {
  sort: TagSortOrder;
  nested: boolean;
}

/**
 * The vault's notes and their tags, as the tag tree takes them. Excluded
 * files are left out, as tag search leaves them out.
 */
function taggedNotesOf(index: VaultIndex): { id: string; tags: string[] }[] {
  return index
    .files()
    .filter((file) => !file.excluded && isMarkdownPath(file.path))
    .map((file) => ({
      id: file.path,
      tags: (index.metadata(file.path)?.tags ?? []).map((item) => item.tag),
    }))
    .filter((note) => note.tags.length > 0);
}

/** Every tag in the vault, most used first, as a flat list. */
export function vaultTags(index: VaultIndex): TagNode[] {
  return tagTree(taggedNotesOf(index), false, true);
}

/**
 * The Tags view: every tag in the vault, nested by `/` unless turned off.
 * Counts are uses, as in Obsidian's Tags pane: a parent counts each use of
 * its descendants. A click searches for the tag.
 */
export class TagsTree implements TreeSource {
  private root?: string;
  private tree: TagNode[] = [];
  private readonly byId = new Map<string, TagNode>();
  private nested = true;
  /** The keys of the rows the reader closed. */
  private readonly collapsed = new Set<string>();
  /** What the tree was built from: the same again builds the same tree. */
  private built:
    { index: VaultIndex; stamp: string; options: TagsViewOptions } | undefined;

  /**
   * Rebuild from the index, or show nothing when no vault applies. Returns
   * whether the tree was rebuilt: the index resolves after every typing
   * pause, and most pauses change no tag and no file.
   */
  update(index: VaultIndex | undefined, options: TagsViewOptions): boolean {
    const stamp = index && versionStamp(index, "paths", "tags");
    const built = this.built;
    if (
      index &&
      stamp !== undefined &&
      built?.index === index &&
      built.stamp === stamp &&
      built.options.sort === options.sort &&
      built.options.nested === options.nested
    ) {
      return false;
    }
    this.built =
      index && stamp !== undefined
        ? { index, stamp, options: { ...options } }
        : undefined;
    if (index) {
      this.root = index.root;
    } else {
      delete this.root;
    }
    this.nested = options.nested;
    this.tree = index
      ? tagTree(
          taggedNotesOf(index),
          options.nested,
          options.sort.startsWith("frequency"),
          options.sort.endsWith("Reverse"),
        )
      : [];
    this.byId.clear();
    return true;
  }

  get isEmpty(): boolean {
    return this.tree.length === 0;
  }

  setExpanded(node: TreeNode, isExpanded: boolean): void {
    const key = this.byId.get(node.id)?.key;
    if (key === undefined) {
      return;
    }
    if (isExpanded) {
      this.collapsed.delete(key);
    } else {
      this.collapsed.add(key);
    }
  }

  /**
   * Before `from` becomes `to`: rows closed under the old names are closed
   * under the new ones too. A tag that is there already keeps its own state.
   */
  keepCollapsed(from: string, to: string): void {
    for (const key of [...this.collapsed]) {
      const next = renamedTag(key, from, to)?.toLowerCase();
      if (next !== undefined && !this.find(next)) {
        this.collapsed.add(next);
      }
    }
  }

  /** The row of a tag, in the vault with `root`. */
  find(tag: string, root = this.root): TreeNode | undefined {
    const key = tag.toLowerCase();
    const search = (nodes: readonly TagNode[]): TagNode | undefined => {
      for (const node of nodes) {
        const found = node.key === key ? node : search(node.children);
        if (found) {
          return found;
        }
      }
      return undefined;
    };
    const found = root === this.root ? search(this.tree) : undefined;
    return found && this.node(found);
  }

  /** VS Code asks for it to reveal a row below the top. */
  parent(node: TreeNode): TreeNode | undefined {
    const key = this.byId.get(node.id)?.key;
    return this.nested && key?.includes("/")
      ? this.find(key.slice(0, key.lastIndexOf("/")))
      : undefined;
  }

  /** A tag row was dragged under another tag, or to the top level (""). */
  onDrop?: (root: string, from: string, parent: string) => Promise<void>;

  async drop(dragged: TreeNode, target: TreeNode | undefined): Promise<void> {
    const row = this.row(dragged);
    const onto = target && this.row(target);
    // A row that has gone since the drag began names nothing.
    if (row && (!target || onto)) {
      await this.onDrop?.(row.root, row.tag, onto?.tag ?? "");
    }
  }

  /** The tag on a row, its vault, and whether rows are nested. */
  row(
    node: TreeNode,
  ): { root: string; tag: string; nested: boolean } | undefined {
    const tag = this.byId.get(node.id)?.tag;
    return tag === undefined || this.root === undefined
      ? undefined
      : { root: this.root, tag, nested: this.nested };
  }

  roots(): TreeNode[] {
    return this.tree.map((tag) => this.node(tag));
  }

  children(node: TreeNode): TreeNode[] {
    return (this.byId.get(node.id)?.children ?? []).map((tag) =>
      this.node(tag),
    );
  }

  private node(tag: TagNode): TreeNode {
    const id = `tag:${tag.key}`;
    this.byId.set(id, tag);
    return {
      id,
      label: tag.label,
      description: String(tag.count),
      tooltip: `#${tag.tag}`,
      icon: "tag",
      ...(tag.children.length > 0 && {
        expanded: !this.collapsed.has(tag.key),
      }),
      command: { id: SEARCH_COMMAND, args: [this.root, tag.tag] },
    };
  }
}

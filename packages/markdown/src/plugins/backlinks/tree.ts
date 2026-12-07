import {
  folderOf,
  isMarkdownPath,
  stemOf,
  type LinkSyntax,
} from "../../shared/vault-path";
import type { TreeNode, TreeSource } from "../../shared/host";
import type { Vault, VaultFile, Vaults } from "../vault/api";
import { UnlinkedCache } from "./unlinked-cache";
import { linkedLines, unlinkedLines } from "../../markdown/mentions";
import { contributionId } from "../../shared/setting-schema";
import type { MentionLine, MentionOptions } from "../../markdown/mentions";
import { t } from "@workshop/l10n";

export const VIEW_ID = contributionId("backlinks");
export const OPEN_COMMAND = contributionId("backlinks.open");
export const EXTRA_CONTEXT_SETTING = "backlinks.extraContext";
export const EXTRA_CONTEXT_CONTEXT = `${VIEW_ID}.extraContext`;
export const ENABLE_EXTRA_CONTEXT = `${VIEW_ID}.enableExtraContext`;
export const DISABLE_EXTRA_CONTEXT = `${VIEW_ID}.disableExtraContext`;

/** Obsidian BacklinkView.sortOrder values we can honour (vault index has mtime, not ctime). */
export const SORT_ORDERS = [
  "alphabetical",
  "alphabeticalReverse",
  "byModifiedTime",
  "byModifiedTimeReverse",
] as const;
export type BacklinkSortOrder = (typeof SORT_ORDERS)[number];

export const SORT_SETTING = "backlinks.sortOrder";
export const SORT_ALPHABETICAL_CONTEXT = `${VIEW_ID}.sortAlphabetical`;
export const SORT_ALPHABETICAL_REVERSE_CONTEXT = `${VIEW_ID}.sortAlphabeticalReverse`;
export const SORT_MODIFIED_CONTEXT = `${VIEW_ID}.sortByModifiedTime`;
export const SORT_MODIFIED_REVERSE_CONTEXT = `${VIEW_ID}.sortByModifiedTimeReverse`;

export const SORT_BY_ALPHABETICAL = `${VIEW_ID}.sortByAlphabetical`;
export const SORT_BY_ALPHABETICAL_REVERSE = `${VIEW_ID}.sortByAlphabeticalReverse`;
export const SORT_BY_MODIFIED = `${VIEW_ID}.sortByModifiedTime`;
export const SORT_BY_MODIFIED_REVERSE = `${VIEW_ID}.sortByModifiedTimeReverse`;

/** Checked label cycles forward through Obsidian's sort orders. */
export const NEXT_SORT: Record<BacklinkSortOrder, BacklinkSortOrder> = {
  alphabetical: "alphabeticalReverse",
  alphabeticalReverse: "byModifiedTime",
  byModifiedTime: "byModifiedTimeReverse",
  byModifiedTimeReverse: "alphabetical",
};

interface Note {
  uri: string;
  path: string;
  vault: Vault;
}

type Group = "linked" | "unlinked";

/**
 * The Backlinks view for the active note: notes that link to it, each with
 * the lines that do, and on request the notes that mention it without a link.
 */
export class BacklinksTree implements TreeSource {
  private note?: Note;
  /** Files and lines under each group, computed when first expanded. */
  private readonly files = new Map<Group, Promise<string[]>>();
  private readonly lines = new Map<string, MentionLine[]>();
  /** What each note's text said last time, for the refresh after every typing pause. */
  private readonly mentions = new UnlinkedCache();
  /** Counts `setNote` calls, so a lookup that answers late knows it was superseded. */
  private lastCall = 0;
  /**
   * Counts the notes the view has followed. A scan that finds the count
   * changed was started for a note the view has left, and drops its result:
   * refreshes overlap, and the vault scan behind Unlinked mentions can outlast
   * several of them.
   */
  private epoch = 0;

  constructor(
    private readonly vaults: Vaults,
    private readonly sortOrder: () => BacklinkSortOrder = () => "alphabetical",
    private readonly extraContext: () => boolean = () => false,
  ) {}

  /**
   * Follow a new active note; `undefined` when no note is active. Calls can
   * overlap, and the latest one wins however the lookups finish.
   */
  async setNote(uri: string | undefined): Promise<void> {
    const call = ++this.lastCall;
    const located = uri ? await this.vaults.locate(uri) : undefined;
    if (call !== this.lastCall) {
      return;
    }
    this.epoch++;
    this.files.clear();
    this.lines.clear();
    if (located && uri) {
      this.note = { uri, ...located };
    } else {
      delete this.note;
    }
  }

  get hasNote(): boolean {
    return this.note !== undefined;
  }

  /** Notes linking to the active note, for the status bar. */
  linkedCount(): number {
    return this.note
      ? this.note.vault.index.backlinks(this.note.path).length
      : 0;
  }

  roots(): TreeNode[] {
    if (!this.note) {
      return [];
    }
    return [
      {
        id: "linked",
        label: t("Linked mentions"),
        description: String(this.linkedCount()),
        expanded: true,
      },
      { id: "unlinked", label: t("Unlinked mentions"), expanded: false },
    ];
  }

  async children(node: TreeNode): Promise<TreeNode[]> {
    if (!this.note) {
      return [];
    }
    if (node.id === "linked" || node.id === "unlinked") {
      return this.fileNodes(node.id);
    }
    const lines = this.lines.get(node.id) ?? [];
    const uri = this.uriOf(node.id.slice(node.id.indexOf(":") + 1));
    return lines.flatMap((line) => mentionNodes(node.id, uri, line));
  }

  private async fileNodes(group: Group): Promise<TreeNode[]> {
    let files = this.files.get(group);
    if (!files) {
      files = group === "linked" ? this.linkedFiles() : this.unlinkedFiles();
      this.files.set(group, files);
    }
    const paths = await files;
    if (this.files.get(group) !== files) {
      return [];
    }
    return paths.map((path) => {
      const id = `${group}:${path}`;
      return {
        id,
        label: stemOf(path),
        description:
          `${folderOf(path)}  ${this.lines.get(id)?.length ?? 0}`.trim(),
        resourceUri: this.uriOf(path),
        expanded: false,
      };
    });
  }

  private async linkedFiles(): Promise<string[]> {
    const note = this.note!;
    const { epoch } = this;
    const { index } = note.vault;
    const isTarget =
      (source: string) => (linkpath: string, syntax: LinkSyntax) =>
        index.resolveLink(linkpath, source, syntax)?.path === note.path;
    const paths = index.backlinks(note.path).map((link) => link.path);
    const options = { extraContext: this.extraContext() };
    for (const path of paths) {
      const text = await this.vaults.text(this.uriOf(path));
      if (epoch !== this.epoch) {
        return [];
      }
      this.lines.set(
        `linked:${path}`,
        linkedLines(text, isTarget(path), options),
      );
    }
    return this.sorted(paths);
  }

  private async unlinkedFiles(): Promise<string[]> {
    const note = this.note!;
    const { epoch } = this;
    const { index } = note.vault;
    const names = [
      stemOf(note.path),
      ...(index.metadata(note.path)?.aliases ?? []),
    ];
    const linked = new Set(index.backlinks(note.path).map((link) => link.path));
    const paths: string[] = [];
    const options = { extraContext: this.extraContext() };
    const key = JSON.stringify([names, options.extraContext]);
    const visited = new Set<string>();
    for (const file of index.files()) {
      const isCandidate =
        isMarkdownPath(file.path) &&
        !file.excluded &&
        file.path !== note.path &&
        !linked.has(file.path);
      if (!isCandidate) {
        continue;
      }
      visited.add(file.path);
      const lines = await this.mentionsIn(index.revision(file.path), file, {
        names,
        options,
        key,
      });
      if (epoch !== this.epoch) {
        return [];
      }
      if (lines === undefined) {
        continue;
      }
      if (lines.length > 0) {
        this.lines.set(`unlinked:${file.path}`, lines);
        paths.push(file.path);
      }
    }
    this.mentions.retain(visited);
    return this.sorted(paths);
  }

  /**
   * The lines of a note that mention `names`, read only when its text may have
   * changed. `revision` is the note's, taken before its text is read.
   */
  private async mentionsIn(
    revision: number,
    file: VaultFile,
    scan: { names: readonly string[]; options: MentionOptions; key: string },
  ): Promise<MentionLine[] | undefined> {
    const kept = this.mentions.find(file.path, revision, scan.key);
    if (kept) {
      return kept;
    }
    const text = await this.vaults.text(file.uri).catch(() => undefined);
    if (text === undefined) {
      return undefined;
    }
    const lines = unlinkedLines(text, scan.names, scan.options);
    this.mentions.keep(file.path, revision, scan.key, lines);
    return lines;
  }

  private sorted(paths: readonly string[]): string[] {
    const note = this.note!;
    return sortBacklinkPaths(
      paths,
      this.sortOrder(),
      (path) => note.vault.index.file(path)?.mtime ?? 0,
    );
  }

  private uriOf(path: string): string {
    return this.note!.vault.index.file(path)?.uri ?? path;
  }
}

export function parseSortOrder(value: unknown): BacklinkSortOrder {
  return SORT_ORDERS.includes(value as BacklinkSortOrder)
    ? (value as BacklinkSortOrder)
    : "alphabetical";
}

/** Obsidian compares names numerically: "Note 2" before "Note 10". */
const NAME_ORDER = new Intl.Collator(undefined, {
  usage: "sort",
  sensitivity: "base",
  numeric: true,
});

/** Obsidian backlinks sortOrder (file name / modified time). */
export function sortBacklinkPaths(
  paths: readonly string[],
  order: BacklinkSortOrder = "alphabetical",
  mtimeOf: (path: string) => number = () => 0,
): string[] {
  const byName = (a: string, b: string) =>
    NAME_ORDER.compare(stemOf(a), stemOf(b)) || a.localeCompare(b);
  switch (order) {
    case "alphabetical":
      return [...paths].sort(byName);
    case "alphabeticalReverse":
      return [...paths].sort((a, b) => byName(b, a));
    case "byModifiedTime":
      // Obsidian labelSortNewToOld: newer mtime first, then name.
      return [...paths].sort((a, b) => mtimeOf(b) - mtimeOf(a) || byName(a, b));
    case "byModifiedTimeReverse":
      return [...paths].sort((a, b) => mtimeOf(a) - mtimeOf(b) || byName(a, b));
  }
}

/** Match row plus optional adjacent context rows (Obsidian extraContext). */
export function mentionNodes(
  parentId: string,
  uri: string,
  line: MentionLine,
): TreeNode[] {
  const nodes: TreeNode[] = [];
  if (line.before !== undefined) {
    nodes.push({
      id: `${parentId}:${line.offset}:before`,
      label: line.before,
      tooltip: line.before,
    });
  }
  nodes.push({
    id: `${parentId}:${line.offset}`,
    label: line.text,
    tooltip: line.text,
    command: { id: OPEN_COMMAND, args: [uri, line.offset] },
  });
  if (line.after !== undefined) {
    nodes.push({
      id: `${parentId}:${line.offset}:after`,
      label: line.after,
      tooltip: line.after,
    });
  }
  return nodes;
}

import {
  folderOf,
  isMarkdownPath,
  stemOf,
  type LinkSyntax,
} from "../../shared/vault-path";
import type { TreeNode, TreeSource } from "../../shared/host";
import type { Backlink, Vault, VaultFile, Vaults } from "../vault/api";
import { UnlinkedCache } from "./unlinked-cache";
import { linkedLines, unlinkedLines } from "../../markdown/mentions";
import { contributionId } from "../../shared/setting-schema";
import type { MentionLine, MentionOptions } from "../../markdown/mentions";
import type { PdfLinkFragments } from "../../shared/pdf-link-fragments";
import { linksToPdf, pdfBacklinks, pdfLinkDescription } from "./pdf-links";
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

/** What the view follows: the note or the PDF in front. */
export type BacklinkTarget = "note" | "pdf";

interface Target {
  uri: string;
  kind: BacklinkTarget;
  path: string;
  vault: Vault;
  /** For a PDF: the notes that link to it by a link that opens it, counted once per target. */
  pdfLinks: readonly Backlink[];
}

type Group = "linked" | "unlinked";

/**
 * The Backlinks view for the active note or PDF: notes that link to it, each
 * with the lines that do, and for a note on request the notes that mention it
 * without a link. A PDF's notes are listed without reading any of them; a
 * note's lines are read when its row opens.
 */
export class BacklinksTree implements TreeSource {
  private target?: Target;
  /** Files and lines under each group, computed when first expanded. */
  private readonly files = new Map<Group, Promise<string[]>>();
  private readonly lines = new Map<string, MentionLine[]>();
  /** What each note's text said last time, for the refresh after every typing pause. */
  private readonly mentions = new UnlinkedCache();
  /** Counts `setTarget` calls, so a lookup that answers late knows it was superseded. */
  private lastCall = 0;
  /**
   * Counts the targets the view has followed. A scan that finds the count
   * changed was started for a target the view has left, and drops its result:
   * refreshes overlap, and the vault scan behind Unlinked mentions can outlast
   * several of them.
   */
  private epoch = 0;

  constructor(
    private readonly vaults: Vaults,
    private readonly sortOrder: () => BacklinkSortOrder = () => "alphabetical",
    private readonly extraContext: () => boolean = () => false,
    private readonly fragments?: PdfLinkFragments,
  ) {}

  /**
   * Follow a new active note or PDF; `undefined` when neither is active.
   * Calls can overlap, and the latest one wins however the lookups finish.
   */
  async setTarget(
    uri: string | undefined,
    kind: BacklinkTarget = "note",
  ): Promise<void> {
    const call = ++this.lastCall;
    const located = uri ? await this.vaults.locate(uri) : undefined;
    if (call !== this.lastCall) {
      return;
    }
    this.epoch++;
    this.files.clear();
    this.lines.clear();
    if (located && uri) {
      const pdfLinks =
        kind === "pdf" ? pdfBacklinks(located.vault.index, located.path) : [];
      this.target = { uri, kind, ...located, pdfLinks };
    } else {
      delete this.target;
    }
  }

  get hasTarget(): boolean {
    return this.target !== undefined;
  }

  get targetKind(): BacklinkTarget | undefined {
    return this.target?.kind;
  }

  /** Notes linking to the active note or PDF, for the status bar. */
  linkedCount(): number {
    const target = this.target;
    if (!target) {
      return 0;
    }
    return target.kind === "pdf"
      ? target.pdfLinks.length
      : target.vault.index.backlinks(target.path).length;
  }

  roots(): TreeNode[] {
    if (!this.target) {
      return [];
    }
    const linked = {
      id: "linked",
      label: t("Linked mentions"),
      description: String(this.linkedCount()),
      expanded: true,
    };
    return this.target.kind === "pdf"
      ? [linked]
      : [
          linked,
          { id: "unlinked", label: t("Unlinked mentions"), expanded: false },
        ];
  }

  async children(node: TreeNode): Promise<TreeNode[]> {
    const target = this.target;
    if (!target) {
      return [];
    }
    if (node.id === "linked" || node.id === "unlinked") {
      return this.fileNodes(target, node.id);
    }
    const uri = this.uriOf(target, node.id.slice(node.id.indexOf(":") + 1));
    const lines = await this.linesOf(target, node.id);
    return lines.flatMap((line) =>
      mentionNodes(node.id, uri, line, this.describe(target, line)),
    );
  }

  /** What a PDF link's row adds to its line: the page and passage the link names. */
  private describe(target: Target, line: MentionLine): string | undefined {
    return target.kind === "pdf"
      ? pdfLinkDescription(this.fragments, line.fragment)
      : undefined;
  }

  /**
   * The lines of a note's row. A note's are read with its group; a PDF's, when
   * its row is first opened, unless the view has moved on by then.
   */
  private async linesOf(target: Target, id: string): Promise<MentionLine[]> {
    const known = this.lines.get(id);
    if (known || target.kind !== "pdf") {
      return known ?? [];
    }
    const { epoch } = this;
    const path = id.slice(id.indexOf(":") + 1);
    const text = await this.vaults
      .text(this.uriOf(target, path))
      .catch(() => "");
    if (epoch !== this.epoch) {
      return [];
    }
    const lines = linkedLines(text, this.isTarget(target, path), {
      extraContext: this.extraContext(),
    });
    this.lines.set(id, lines);
    return lines;
  }

  /** Whether a link written in the note at `source` is to the target. */
  private isTarget(target: Target, source: string) {
    const { index } = target.vault;
    if (target.kind === "pdf") {
      return linksToPdf(index, target.path)(source);
    }
    return (linkpath: string, syntax: LinkSyntax) =>
      index.resolveLink(linkpath, source, syntax)?.path === target.path;
  }

  private async fileNodes(target: Target, group: Group): Promise<TreeNode[]> {
    let files = this.files.get(group);
    if (!files) {
      files =
        group === "linked"
          ? this.linkedFiles(target)
          : this.unlinkedFiles(target);
      this.files.set(group, files);
    }
    const paths = await files;
    if (this.files.get(group) !== files) {
      return [];
    }
    const counts = new Map(
      target.pdfLinks.map((link) => [link.path, link.count]),
    );
    return paths.map((path) => {
      const id = `${group}:${path}`;
      const count = this.lines.get(id)?.length ?? counts.get(path) ?? 0;
      return {
        id,
        label: stemOf(path),
        description: `${folderOf(path)}  ${count}`.trim(),
        resourceUri: this.uriOf(target, path),
        expanded: false,
      };
    });
  }

  private async linkedFiles(target: Target): Promise<string[]> {
    const { epoch } = this;
    const { index } = target.vault;
    if (target.kind === "pdf") {
      return this.sorted(
        target,
        target.pdfLinks.map((link) => link.path),
      );
    }
    const paths = index.backlinks(target.path).map((link) => link.path);
    const options = { extraContext: this.extraContext() };
    for (const path of paths) {
      const text = await this.vaults.text(this.uriOf(target, path));
      if (epoch !== this.epoch) {
        return [];
      }
      this.lines.set(
        `linked:${path}`,
        linkedLines(text, this.isTarget(target, path), options),
      );
    }
    return this.sorted(target, paths);
  }

  private async unlinkedFiles(target: Target): Promise<string[]> {
    const { epoch } = this;
    const { index } = target.vault;
    const names = [
      stemOf(target.path),
      ...(index.metadata(target.path)?.aliases ?? []),
    ];
    const linked = new Set(
      index.backlinks(target.path).map((link) => link.path),
    );
    const paths: string[] = [];
    const options = { extraContext: this.extraContext() };
    const key = JSON.stringify([names, options.extraContext]);
    const visited = new Set<string>();
    for (const file of index.files()) {
      const isCandidate =
        isMarkdownPath(file.path) &&
        !file.excluded &&
        file.path !== target.path &&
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
    return this.sorted(target, paths);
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

  private sorted(target: Target, paths: readonly string[]): string[] {
    return sortBacklinkPaths(
      paths,
      this.sortOrder(),
      (path) => target.vault.index.file(path)?.mtime ?? 0,
    );
  }

  private uriOf(target: Target, path: string): string {
    return target.vault.index.file(path)?.uri ?? path;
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

/**
 * Match row plus optional adjacent context rows (Obsidian extraContext). A PDF
 * link's row leads with what the link names (`summary`: its page and passage)
 * and keeps the line after it, because a narrow side bar cuts a long line
 * before its end.
 */
export function mentionNodes(
  parentId: string,
  uri: string,
  line: MentionLine,
  summary?: string,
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
    label: summary ?? line.text,
    ...(summary === undefined ? {} : { description: line.text }),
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

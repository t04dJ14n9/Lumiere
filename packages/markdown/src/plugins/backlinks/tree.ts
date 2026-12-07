import { folderOf, stemOf, type LinkSyntax } from "../../shared/vault-path";
import type { TreeNode, TreeSource } from "../../shared/host";
import type { Backlink, Vault, VaultFile, Vaults } from "../vault/api";
import { UnlinkedCache } from "./unlinked-cache";
import { linksToPdf, pdfBacklinks, pdfLinkDescription } from "./pdf-links";
import { linkedLines, unlinkedLines } from "../../markdown/mentions";
import { contributionId } from "../../shared/setting-schema";
import { CancelToken } from "../../shared/rpc/lifecycle";
import type { MentionLine, MentionOptions } from "../../markdown/mentions";
import { keptMentions, type MentionFilter } from "./filter";
import { t } from "@workshop/l10n";

export const VIEW_ID = contributionId("backlinks");
export const OPEN_COMMAND = contributionId("backlinks.open");
export const EXTRA_CONTEXT_SETTING = "backlinks.extraContext";
export const EXTRA_CONTEXT_CONTEXT = `${VIEW_ID}.extraContext`;
export const ENABLE_EXTRA_CONTEXT = `${VIEW_ID}.enableExtraContext`;
export const DISABLE_EXTRA_CONTEXT = `${VIEW_ID}.disableExtraContext`;
export const SHOW_FILTER = `${VIEW_ID}.showFilter`;
export const CLEAR_FILTER = `${VIEW_ID}.clearFilter`;
export const FILTERED_CONTEXT = `${VIEW_ID}.filtered`;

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

export type BacklinkTarget = "note" | "pdf";

/** What the view shows backlinks of, and what has been worked out for it so far. */
interface Target {
  uri: string;
  path: string;
  vault: Vault;
  kind: BacklinkTarget;
  /** The notes that link to a PDF, with how many links each has; empty for a note. */
  pdfLinks: readonly Backlink[];
  /** Files and lines under each group, computed when first expanded. */
  files: Map<Group, Promise<string[]>>;
  lines: Map<string, MentionLine[]>;
  /** What the filter keeps of each group, for the filter it was worked out for. */
  kept: Map<
    Group,
    { filter: MentionFilter; notes: Promise<Map<string, MentionLine[]>> }
  >;
  /** Cancelled when the view follows another note or PDF: stops the Unlinked scan. */
  scan: CancelToken;
}

type Group = "linked" | "unlinked";

/**
 * The Backlinks view for the active note or PDF: notes that link to it, each
 * with the lines that do, and for a note on request the notes that mention it
 * without a link.
 */
export class BacklinksTree implements TreeSource {
  private target?: Target;
  /** Counts calls to `setTarget`: only the latest may set the target. */
  private latest = 0;
  /** What each note's text said last time, for the refresh after every typing pause. */
  private readonly mentions = new UnlinkedCache();
  private filter: MentionFilter | undefined;

  constructor(
    private readonly vaults: Vaults,
    private readonly sortOrder: () => BacklinkSortOrder = () => "alphabetical",
    private readonly extraContext: () => boolean = () => false,
  ) {}

  /** Follow a new active note or PDF; `undefined` when none is active. */
  async setTarget(
    uri: string | undefined,
    kind: BacklinkTarget = "note",
  ): Promise<void> {
    const call = ++this.latest;
    const located = uri ? await this.vaults.locate(uri) : undefined;
    if (call !== this.latest) {
      return;
    }
    this.target?.scan.cancel();
    if (!located || !uri) {
      delete this.target;
      return;
    }
    const { vault, path } = located;
    this.target = {
      uri,
      kind,
      ...located,
      pdfLinks: kind === "pdf" ? pdfBacklinks(vault.index, path) : [],
      files: new Map(),
      lines: new Map(),
      kept: new Map(),
      scan: new CancelToken(),
    };
  }

  /**
   * Show only the mentions `filter` keeps, or all with `undefined`. The lines
   * already read are filtered again: nothing is read for a new query.
   */
  setFilter(filter: MentionFilter | undefined): void {
    this.filter = filter;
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
    const nodes = await this.childrenOf(target, node);
    return target === this.target ? nodes : [];
  }

  private async childrenOf(
    target: Target,
    node: TreeNode,
  ): Promise<TreeNode[]> {
    if (node.id === "linked" || node.id === "unlinked") {
      return this.fileNodes(target, node.id);
    }
    const lines = await this.shownLinesOf(target, node.id);
    const uri = this.uriOf(target, node.id.slice(node.id.indexOf(":") + 1));
    return lines.flatMap((line) =>
      mentionNodes(node.id, uri, line, linkDescription(target, line)),
    );
  }

  private async fileNodes(target: Target, group: Group): Promise<TreeNode[]> {
    let files = target.files.get(group);
    if (!files) {
      files =
        group === "linked"
          ? this.linkedFiles(target)
          : this.unlinkedFiles(target);
      target.files.set(group, files);
    }
    const counts = new Map(
      target.pdfLinks.map((link) => [link.path, link.count]),
    );
    const kept = await this.keptOf(target, group);
    const paths = (await files).filter((path) => !kept || kept.has(path));
    return paths.map((path) => {
      const id = `${group}:${path}`;
      const count =
        kept?.get(path)?.length ??
        target.lines.get(id)?.length ??
        counts.get(path) ??
        0;
      return {
        id,
        label: stemOf(path),
        description: `${folderOf(path)}  ${count}`.trim(),
        resourceUri: this.uriOf(target, path),
        expanded: false,
      };
    });
  }

  /** The lines a note's row shows: those the filter keeps, when one is set. */
  private async shownLinesOf(
    target: Target,
    id: string,
  ): Promise<MentionLine[]> {
    const kept = await this.keptOf(
      target,
      id.slice(0, id.indexOf(":")) as Group,
    );
    return kept
      ? (kept.get(id.slice(id.indexOf(":") + 1)) ?? [])
      : this.linesOf(target, id);
  }

  /** The notes of a group the filter keeps, with their lines; undefined with no filter. */
  private keptOf(
    target: Target,
    group: Group,
  ): Promise<Map<string, MentionLine[]>> | undefined {
    const filter = this.filter;
    if (!filter) {
      return undefined;
    }
    let kept = target.kept.get(group);
    if (kept?.filter !== filter) {
      const notes = (async () =>
        keptMentions(filter, (await target.files.get(group)) ?? [], {
          linesOf: (path) => this.linesOf(target, `${group}:${path}`),
          isCurrent: () => target === this.target && filter === this.filter,
        }))();
      kept = { filter, notes };
      target.kept.set(group, kept);
    }
    return kept.notes;
  }

  /** The lines of a note's row, read when the row is first expanded for a PDF. */
  private async linesOf(target: Target, id: string): Promise<MentionLine[]> {
    const known = target.lines.get(id);
    if (known || target.kind !== "pdf") {
      return known ?? [];
    }
    const path = id.slice(id.indexOf(":") + 1);
    const text = await this.vaults.text(this.uriOf(target, path));
    const lines = linkedLines(text, this.isTarget(target, path), {
      extraContext: this.extraContext(),
    });
    target.lines.set(id, lines);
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

  private async linkedFiles(target: Target): Promise<string[]> {
    if (target.kind === "pdf") {
      return this.sorted(
        target,
        target.pdfLinks.map((link) => link.path),
      );
    }
    const paths = target.vault.index
      .backlinks(target.path)
      .map((link) => link.path);
    const options = { extraContext: this.extraContext() };
    for (const path of paths) {
      const text = await this.vaults.text(this.uriOf(target, path));
      target.lines.set(
        `linked:${path}`,
        linkedLines(text, this.isTarget(target, path), options),
      );
    }
    return this.sorted(target, paths);
  }

  private async unlinkedFiles(target: Target): Promise<string[]> {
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
      if (target.scan.cancelled) {
        return [];
      }
      const isCandidate =
        file.extension === "md" &&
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
      if (lines.length > 0) {
        target.lines.set(`unlinked:${file.path}`, lines);
        paths.push(file.path);
      }
    }
    // A cancelled scan did not visit every note: it must not forget theirs.
    if (target.scan.cancelled) {
      return [];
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
  ): Promise<MentionLine[]> {
    const kept = this.mentions.find(file.path, revision, scan.key);
    if (kept) {
      return kept;
    }
    const lines = unlinkedLines(
      await this.vaults.text(file.uri),
      scan.names,
      scan.options,
    );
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

/** What a PDF link's row adds to its line: the page and passage the link names. */
function linkDescription(
  target: Target,
  line: MentionLine,
): string | undefined {
  return target.kind === "pdf" ? pdfLinkDescription(line.fragment) : undefined;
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
  description?: string,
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
    ...(description === undefined ? {} : { description }),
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

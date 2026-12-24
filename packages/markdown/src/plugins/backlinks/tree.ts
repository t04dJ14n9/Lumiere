import {
  folderOf,
  isMarkdownPath,
  stemOf,
  type LinkSyntax,
} from "../../shared/vault-path";
import type { TreeNode, TreeSource } from "../../shared/host";
import type {
  Backlink,
  Vault,
  VaultFile,
  VaultIndex,
  Vaults,
} from "../vault/api";
import { UnlinkedCache } from "./unlinked-cache";
import { linkedLines, unlinkedLines } from "../../markdown/mentions";
import { versionStamp } from "../../shared/version-stamp";
import { contributionId } from "../../shared/setting-schema";
import type { MentionLine, MentionOptions } from "../../markdown/mentions";
import {
  pdfLinkDescription,
  pdfLocationOf,
  type PdfLinkFragments,
} from "../../shared/pdf-link-fragments";
import {
  parseSortOrder,
  sortBacklinkPaths,
  type BacklinkSortOrder,
} from "./sort";
import { linksToPdf, pdfBacklinks } from "./pdf-links";
import { t } from "@workshop/l10n";
import { mentionNodes, openNote, OPEN_COMMAND, type PdfRow } from "./rows";

export {
  mentionNodes,
  OPEN_COMMAND,
  parseSortOrder,
  sortBacklinkPaths,
  type BacklinkSortOrder,
};
export { SORT_ORDERS } from "./sort";

export const VIEW_ID = contributionId("backlinks");
export const EXTRA_CONTEXT_SETTING = "backlinks.extraContext";
export const EXTRA_CONTEXT_CONTEXT = `${VIEW_ID}.extraContext`;
export const ENABLE_EXTRA_CONTEXT = `${VIEW_ID}.enableExtraContext`;
export const DISABLE_EXTRA_CONTEXT = `${VIEW_ID}.disableExtraContext`;

export const ONLY_PAGE_SETTING = "backlinks.onlyThisPage";
export const ONLY_PAGE_CONTEXT = `${VIEW_ID}.onlyThisPage`;
export const ENABLE_ONLY_PAGE = `${VIEW_ID}.enableOnlyThisPage`;
export const DISABLE_ONLY_PAGE = `${VIEW_ID}.disableOnlyThisPage`;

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

/** What each note's text said last time, for the refresh after every typing pause. */
interface Kept {
  mentions: UnlinkedCache;
  /** The same for the lines of each linking note. */
  linked: UnlinkedCache;
}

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
  /**
   * One per index, never shared: two copies of a folder have equal paths, and
   * every index counts its revisions from the start.
   */
  private readonly kept = new WeakMap<VaultIndex, Kept>();
  /** Counts `setTarget` calls, so a lookup that answers late knows it was superseded. */
  private lastCall = 0;
  /**
   * Counts the targets the view has followed. A scan that finds the count
   * changed was started for a target the view has left, and drops its result:
   * refreshes overlap, and the vault scan behind Unlinked mentions can outlast
   * several of them.
   */
  private epoch = 0;
  /** Mentions under Unlinked mentions, once the vault has been searched. */
  private unlinkedCount?: number;
  /** Told when `unlinkedCount` is known: the section's row is drawn by then. */
  onUnlinkedCounted?: () => void;
  /** The one page whose links a PDF lists (Only This Page); undefined lists all. */
  onlyPage?: (pdfUri: string) => number | undefined;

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
    delete this.unlinkedCount;
    if (located && uri) {
      const pdfLinks =
        kind === "pdf" ? pdfBacklinks(located.vault.index, located.path) : [];
      const { vault, path } = located;
      this.target = { uri, kind, vault, path, pdfLinks };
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

  /** The page the PDF's list is narrowed to, when it is. */
  get shownPage(): number | undefined {
    const target = this.target;
    return target?.kind === "pdf" ? this.onlyPage?.(target.uri) : undefined;
  }

  private pageOf(fragment: string | undefined): number | undefined {
    return this.fragments?.read(fragment ?? "").page;
  }

  /** The PDF's linking notes, of one page's links when narrowed. */
  private listed(target: Target): readonly Backlink[] {
    const page = this.shownPage;
    return page === undefined
      ? target.pdfLinks
      : pdfBacklinks(
          target.vault.index,
          target.path,
          (fragment) => this.pageOf(fragment) === page,
        );
  }

  /** A PDF's lines by page, those that name none first; one page's if narrowed. */
  private byPage(lines: MentionLine[]): MentionLine[] {
    const page = this.shownPage;
    const at = (line: MentionLine) => this.pageOf(line.fragment) ?? 0;
    return lines
      .filter((line) => page === undefined || at(line) === page)
      .sort((a, b) => at(a) - at(b));
  }

  /** Links to the active note, or the notes linking to the active PDF. */
  linkedCount(): number {
    const target = this.target;
    if (!target) {
      return 0;
    }
    return target.kind === "pdf"
      ? this.listed(target).length
      : target.vault.index
          .backlinks(target.path)
          .reduce((total, link) => total + link.count, 0);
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
    if (this.target.kind === "pdf") {
      return [linked];
    }
    const count = this.unlinkedCount;
    const unlinked = {
      id: "unlinked",
      label: t("Unlinked mentions"),
      ...(count !== undefined && { description: String(count) }),
      expanded: false,
    };
    return [linked, unlinked];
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
    const shown = target.kind === "pdf" ? this.byPage(lines) : lines;
    return shown.flatMap((line) =>
      mentionNodes(node.id, uri, line, this.pdfRow(target, line)),
    );
  }

  /** What a PDF link's row adds to its line, and the place selecting it shows. */
  private pdfRow(target: Target, line: MentionLine): PdfRow | undefined {
    if (target.kind !== "pdf") {
      return undefined;
    }
    return {
      summary: pdfLinkDescription(this.fragments, line.fragment),
      place: `${target.uri}#${pdfLocationOf(line.fragment ?? "")}`,
    };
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
    let paths = await files;
    if (this.files.get(group) !== files) {
      return [];
    }
    const counts = new Map(
      this.listed(target).map((link) => [link.path, link.count]),
    );
    if (target.kind === "pdf") {
      paths = paths.filter((path) => counts.has(path));
    }
    return paths.map((path) => {
      const id = `${group}:${path}`;
      const lines = this.lines.get(id);
      const count = counts.get(path) ?? lines?.length ?? 0;
      const uri = this.uriOf(target, path);
      const row = {
        id,
        label: stemOf(path),
        description: `${folderOf(path)}  ${count}`.trim(),
        resourceUri: uri,
      };
      // A PDF's rows stay closed: opening one reads its note.
      return target.kind === "pdf"
        ? { ...row, expanded: false }
        : { ...row, expanded: true, command: openNote(uri, lines?.[0]) };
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
    // A note's lines also depend on what its links resolve to.
    const resolution = versionStamp(index, "paths", "links");
    const key =
      resolution &&
      JSON.stringify([target.path, options.extraContext, resolution]);
    const cache = this.keptFor(index).linked;
    for (const path of paths) {
      const lines = await this.linkedIn(target, path, { options, key, cache });
      if (epoch !== this.epoch) {
        return [];
      }
      this.lines.set(`linked:${path}`, lines);
    }
    cache.retain(new Set(paths));
    return this.sorted(target, paths);
  }

  /** A linking note's lines, read only when they may have changed. */
  private async linkedIn(
    target: Target,
    path: string,
    scan: {
      options: MentionOptions;
      key: string | undefined;
      cache: UnlinkedCache;
    },
  ): Promise<MentionLine[]> {
    const revision = target.vault.index.revision(path);
    const kept = scan.key && scan.cache.find(path, revision, scan.key);
    if (kept) {
      return kept;
    }
    const text = await this.vaults.text(this.uriOf(target, path));
    const lines = linkedLines(text, this.isTarget(target, path), scan.options);
    if (scan.key) {
      scan.cache.keep(path, revision, scan.key, lines);
    }
    return lines;
  }

  private async unlinkedFiles(target: Target): Promise<string[]> {
    const { epoch } = this;
    const { index } = target.vault;
    const names = [
      stemOf(target.path),
      ...(index.metadata(target.path)?.aliases ?? []),
    ];
    const paths: string[] = [];
    const options = { extraContext: this.extraContext() };
    const key = JSON.stringify([names, options.extraContext]);
    const cache = this.keptFor(index).mentions;
    const visited = new Set<string>();
    for (const file of index.files()) {
      const isCandidate =
        isMarkdownPath(file.path) &&
        !file.excluded &&
        file.path !== target.path;
      if (!isCandidate) {
        continue;
      }
      visited.add(file.path);
      const lines = await this.mentionsIn(index.revision(file.path), file, {
        names,
        options,
        key,
        cache,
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
    cache.retain(visited);
    this.unlinkedCount = paths.reduce(
      (total, path) => total + this.lines.get(`unlinked:${path}`)!.length,
      0,
    );
    this.onUnlinkedCounted?.();
    return this.sorted(target, paths);
  }

  /**
   * The lines of a note that mention `names`, read only when its text may have
   * changed. `revision` is the note's, taken before its text is read.
   */
  private async mentionsIn(
    revision: number,
    file: VaultFile,
    scan: {
      names: readonly string[];
      options: MentionOptions;
      key: string;
      cache: UnlinkedCache;
    },
  ): Promise<MentionLine[] | undefined> {
    const kept = scan.cache.find(file.path, revision, scan.key);
    if (kept) {
      return kept;
    }
    const text = await this.vaults.text(file.uri).catch(() => undefined);
    if (text === undefined) {
      return undefined;
    }
    const lines = unlinkedLines(text, scan.names, scan.options);
    scan.cache.keep(file.path, revision, scan.key, lines);
    return lines;
  }

  private keptFor(index: VaultIndex): Kept {
    let kept = this.kept.get(index);
    if (!kept) {
      kept = { mentions: new UnlinkedCache(), linked: new UnlinkedCache() };
      this.kept.set(index, kept);
    }
    return kept;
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

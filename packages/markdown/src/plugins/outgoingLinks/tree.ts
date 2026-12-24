import type { TreeNode, TreeSource } from "../../shared/host";
import {
  pdfLinkDescription,
  type PdfLinkFragments,
} from "../../shared/pdf-link-fragments";
import {
  extensionOf,
  folderOf,
  isMarkdownPath,
  stemOf,
  withoutNoteExtension,
} from "../../shared/vault-path";
import { contributionId } from "../../shared/setting-schema";
import { NAME_ORDER } from "../../shared/name-order";
import type { Vault, VaultFile, VaultIndex, Vaults } from "../vault/api";
import { fragmentTarget } from "../../markdown/metadata/fragments";
import { outgoingDestinations, type OutgoingLink } from "./links";
import { unlinkedSearch } from "../../markdown/mentions";
import type { MentionLine } from "../../markdown/mentions";
import { t } from "@workshop/l10n";

export const VIEW_ID = contributionId("outgoingLinks");
export const OPEN_COMMAND = contributionId("outgoingLinks.open");
export const EXTRA_CONTEXT_SETTING = "outgoingLinks.extraContext";
export const EXTRA_CONTEXT_CONTEXT = `${VIEW_ID}.extraContext`;
export const ENABLE_EXTRA_CONTEXT = `${VIEW_ID}.enableExtraContext`;
export const DISABLE_EXTRA_CONTEXT = `${VIEW_ID}.disableExtraContext`;
/** Create and open a note for an unresolved outbound linkpath. */
export const CREATE_COMMAND = contributionId("outgoingLinks.create");

/**
 * `document` is the order in the note, Obsidian's only one. The others sort by
 * file name or modified time (the index has no creation time).
 */
export const SORT_ORDERS = [
  "document",
  "alphabetical",
  "alphabeticalReverse",
  "byModifiedTime",
  "byModifiedTimeReverse",
] as const;
export type OutgoingSortOrder = (typeof SORT_ORDERS)[number];
/** The orders that sort by the file, whatever the note says first. */
type FileSortOrder = Exclude<OutgoingSortOrder, "document">;

export const SORT_SETTING = "outgoingLinks.sortOrder";
export const SORT_DOCUMENT_CONTEXT = `${VIEW_ID}.sortByDocument`;
export const SORT_ALPHABETICAL_CONTEXT = `${VIEW_ID}.sortAlphabetical`;
export const SORT_ALPHABETICAL_REVERSE_CONTEXT = `${VIEW_ID}.sortAlphabeticalReverse`;
export const SORT_MODIFIED_CONTEXT = `${VIEW_ID}.sortByModifiedTime`;
export const SORT_MODIFIED_REVERSE_CONTEXT = `${VIEW_ID}.sortByModifiedTimeReverse`;

export const SORT_BY_DOCUMENT = `${VIEW_ID}.sortByDocument`;
export const SORT_BY_ALPHABETICAL = `${VIEW_ID}.sortByAlphabetical`;
export const SORT_BY_ALPHABETICAL_REVERSE = `${VIEW_ID}.sortByAlphabeticalReverse`;
export const SORT_BY_MODIFIED = `${VIEW_ID}.sortByModifiedTime`;
export const SORT_BY_MODIFIED_REVERSE = `${VIEW_ID}.sortByModifiedTimeReverse`;

/** Checked label cycles forward through the sort orders. */
export const NEXT_SORT: Record<OutgoingSortOrder, OutgoingSortOrder> = {
  document: "alphabetical",
  alphabetical: "alphabeticalReverse",
  alphabeticalReverse: "byModifiedTime",
  byModifiedTime: "byModifiedTimeReverse",
  byModifiedTimeReverse: "document",
};

/**
 * The Outgoing links view for the active note: what it links to, notes not
 * created yet among them, and (on expand) other notes mentioned by name
 * without a link — Obsidian's Unlinked mentions section.
 */
export class OutgoingLinksTree implements TreeSource {
  private note?: { path: string; uri: string; vault: Vault };
  /** Context lines under each unlinked target path, filled on first expand. */
  private readonly lines = new Map<string, MentionLine[]>();
  private unlinkedPaths?: Promise<string[]>;
  private unlinkedCount?: number;
  private links?: OutgoingLink[];
  /** Told when `unlinkedCount` is known: the section's row is drawn by then. */
  onUnlinkedCounted?: () => void;

  constructor(
    private readonly vaults: Vaults,
    private readonly sortOrder: () => OutgoingSortOrder = () => "document",
    private readonly extraContext: () => boolean = () => false,
    private readonly fragments?: PdfLinkFragments,
  ) {}

  async setNote(uri: string | undefined): Promise<void> {
    const located = uri ? await this.vaults.locate(uri) : undefined;
    // After the wait: the tree may ask for the old note's rows meanwhile.
    this.lines.clear();
    delete this.unlinkedPaths;
    delete this.unlinkedCount;
    delete this.links;
    if (located && uri) {
      this.note = { uri, ...located };
    } else {
      delete this.note;
    }
  }

  get hasNote(): boolean {
    return this.note !== undefined;
  }

  roots(): TreeNode[] {
    if (!this.note) {
      return [];
    }
    const count = this.unlinkedCount;
    return [
      {
        id: "links",
        label: t("Links"),
        description: String(this.sortedLinks().length),
        expanded: true,
      },
      {
        id: "unlinked",
        label: t("Unlinked mentions"),
        ...(count !== undefined && { description: String(count) }),
        expanded: false,
      },
    ];
  }

  async children(node: TreeNode): Promise<TreeNode[]> {
    if (!this.note) {
      return [];
    }
    if (node.id === "links") {
      const { uri, vault } = this.note;
      return this.sortedLinks().map((link) =>
        linkRow(vault.index, uri, link, this.fragments),
      );
    }
    if (node.id === "unlinked") {
      return this.unlinkedFileNodes();
    }
    if (node.id.startsWith("unlinked:")) {
      const lines = this.lines.get(node.id) ?? [];
      return lines.flatMap((line) =>
        mentionNodes(node.id, this.note!.uri, line),
      );
    }
    return [];
  }

  /** Read once for the header's count and the rows under it. */
  private sortedLinks(): OutgoingLink[] {
    if (this.links) {
      return this.links;
    }
    const { path, vault } = this.note!;
    const links = outgoingDestinations(vault.index, path);
    const order = this.sortOrder();
    if (order !== "document") {
      const pathOf = (link: OutgoingLink) =>
        link.file?.path ?? withoutNoteExtension(link.written);
      // A stable sort: the rows of one file keep their order in the note.
      links.sort((a, b) =>
        compareOutgoingPaths(pathOf(a), pathOf(b), order, mtimeIn(vault.index)),
      );
    }
    this.links = links;
    return links;
  }

  /** Searched once for a note, and counted for the header when found. */
  private searchUnlinked(): Promise<string[]> {
    if (this.unlinkedPaths) {
      return this.unlinkedPaths;
    }
    const search: Promise<string[]> = this.computeUnlinked().then((paths) => {
      // Unless the view has moved on meanwhile.
      if (this.unlinkedPaths === search) {
        this.unlinkedCount = paths.reduce(
          (total, path) => total + this.lines.get(`unlinked:${path}`)!.length,
          0,
        );
        this.onUnlinkedCounted?.();
      }
      return paths;
    });
    this.unlinkedPaths = search;
    return search;
  }

  private async unlinkedFileNodes(): Promise<TreeNode[]> {
    return (await this.searchUnlinked()).map((path) => {
      const id = `unlinked:${path}`;
      const uri = this.note!.vault.index.file(path)?.uri ?? path;
      return {
        id,
        label: stemOf(path),
        description:
          `${folderOf(path)}  ${this.lines.get(id)?.length ?? 0}`.trim(),
        resourceUri: uri,
        command: { id: OPEN_COMMAND, args: [uri] },
        expanded: true,
      };
    });
  }

  /**
   * Other vault notes whose basename/aliases appear as whole words in this
   * note outside any link (Obsidian Outgoing → Unlinked mentions). Parses the
   * active note once.
   */
  private async computeUnlinked(): Promise<string[]> {
    const note = this.note!;
    const { index } = note.vault;
    const text = await this.vaults.text(note.uri);
    const paths: string[] = [];
    const mentionsOf = unlinkedSearch(text, {
      extraContext: this.extraContext(),
    });
    for (const file of index.files()) {
      const isCandidate =
        isMarkdownPath(file.path) && !file.excluded && file.path !== note.path;
      if (!isCandidate) {
        continue;
      }
      const names = [
        stemOf(file.path),
        ...(index.metadata(file.path)?.aliases ?? []),
      ];
      const found = mentionsOf(names);
      if (found.length > 0) {
        this.lines.set(`unlinked:${file.path}`, found);
        paths.push(file.path);
      }
    }
    const order = this.sortOrder();
    if (order !== "document") {
      return sortOutgoingPaths(paths, order, mtimeIn(index));
    }
    const firstMention = (path: string) =>
      this.lines.get(`unlinked:${path}`)![0]!.offset;
    return paths.sort(
      (a, b) => firstMention(a) - firstMention(b) || compareOutgoingPaths(a, b),
    );
  }
}

function mtimeIn(index: VaultIndex): (path: string) => number {
  return (path) => index.file(path)?.mtime ?? 0;
}

/** A row of "Links", saying what the first link to a destination names. */
function linkRow(
  index: VaultIndex,
  sourceUri: string,
  link: OutgoingLink,
  fragments: PdfLinkFragments | undefined,
): TreeNode {
  const { file, written, subpath, fragment } = link;
  const id = `links:${link.key}`;
  if (!file) {
    const name = withoutNoteExtension(written);
    return {
      id,
      label: name,
      icon: "new-file",
      // The tooltip is also what a screen reader says of the row.
      tooltip: `${name}\n${t("Not created yet")}`,
      command: { id: CREATE_COMMAND, args: [sourceUri, name] },
    };
  }
  const opens = { resourceUri: file.uri, tooltip: `${file.path}${subpath}` };
  const args = subpath ? [file.uri, fragment] : [file.uri];
  const command = { id: OPEN_COMMAND, args };
  // VSCodian PDF opens a PDF at the page a link names, so unlike in Obsidian
  // such a link is found.
  const place = pdfPlace(file, fragments, fragment);
  if (!subpath || place) {
    const description = place ?? folderOf(file.path);
    return {
      id,
      label: written,
      icon: "link",
      ...(description && { description }),
      ...opens,
      command,
    };
  }
  const part = namedPart(index, file, subpath);
  if (!part && isMarkdownPath(file.path)) {
    opens.tooltip += `\n${t("Not found in this note")}`;
  }
  return {
    id,
    ...(part ?? { label: subpath, icon: "question" }),
    ...(written && { description: written }),
    ...opens,
    command,
  };
}

/**
 * The page of a PDF, and the passage on it, that a link's fragment names, as a
 * row says it. Nothing for a passage without a page: a click then opens the PDF
 * where it was left.
 */
function pdfPlace(
  file: VaultFile,
  fragments: PdfLinkFragments | undefined,
  fragment: string,
): string | undefined {
  const isPdf = extensionOf(file.path).toLowerCase() === "pdf";
  return isPdf && fragments?.read(fragment).page !== undefined
    ? pdfLinkDescription(fragments, fragment)
    : undefined;
}

/** The heading or block a `#…` part names in a note, as its row shows it. */
function namedPart(
  index: VaultIndex,
  file: VaultFile,
  subpath: string,
): { label: string; icon: string } | undefined {
  const note = index.metadata(file.path);
  const target = note && fragmentTarget(note, subpath.slice(1));
  if (!target) {
    return undefined;
  }
  return "block" in target
    ? { label: target.block.id, icon: "list-unordered" }
    : {
        label: target.heading.written ?? target.heading.heading,
        icon: "text-size",
      };
}

export function parseSortOrder(value: unknown): OutgoingSortOrder {
  return SORT_ORDERS.includes(value as OutgoingSortOrder)
    ? (value as OutgoingSortOrder)
    : "document";
}

/** By basename, then path; or by modified time, then by those. */
export function compareOutgoingPaths(
  a: string,
  b: string,
  order: FileSortOrder = "alphabetical",
  mtimeOf: (path: string) => number = () => 0,
): number {
  const byName = NAME_ORDER.compare(stemOf(a), stemOf(b)) || a.localeCompare(b);
  switch (order) {
    case "alphabetical":
      return byName;
    case "alphabeticalReverse":
      return -byName;
    case "byModifiedTime":
      return mtimeOf(b) - mtimeOf(a) || byName;
    case "byModifiedTimeReverse":
      return mtimeOf(a) - mtimeOf(b) || byName;
  }
}

export function sortOutgoingPaths(
  paths: readonly string[],
  order: FileSortOrder = "alphabetical",
  mtimeOf: (path: string) => number = () => 0,
): string[] {
  return [...paths].sort((a, b) => compareOutgoingPaths(a, b, order, mtimeOf));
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

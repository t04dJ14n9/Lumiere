import type { TreeNode, TreeSource } from "../../shared/host";
import { OPEN_COMMAND } from "./commands";
import { lineAt, lineStarts, rowLabel, type FootnoteRow } from "./rows";
import { t } from "@workshop/l10n";

/** The note the rows were read from, and which list of the view they are. */
export interface ListedNote {
  uri: string;
  /** A row's offsets hold only while this list is the view's latest. */
  listing: number;
  rows: readonly FootnoteRow[];
}

/** What a row's click carries: where to go, in which list. */
export interface FootnoteJump {
  uri: string;
  listing: number;
  offset: number;
}

/** The rows of the listed note, as native tree nodes. */
export class FootnoteTree implements TreeSource {
  private listed: ListedNote | undefined;
  private lines: { listing: number; starts: Promise<number[]> } | undefined;

  constructor(
    /** The note's current text, to number the lines of its references. */
    private readonly text: (uri: string) => Promise<string>,
  ) {}

  get uri(): string | undefined {
    return this.listed?.uri;
  }

  show(listed: ListedNote | undefined): void {
    this.listed = listed;
  }

  roots(): TreeNode[] {
    const listed = this.listed;
    if (!listed) {
      return [];
    }
    return listed.rows.map((row) => ({
      // The note's URI keeps two notes' rows apart, so VS Code does not
      // carry one note's expansion over to another that looks the same.
      id: `${listed.uri}#${row.key}`,
      label: rowLabel(row),
      description: rowDescription(row),
      tooltip: row.text,
      ...(row.references.length >= 2 ? { expanded: false } : {}),
      command: openAt(listed, row.target),
    }));
  }

  async children(node: TreeNode): Promise<TreeNode[]> {
    const listed = this.listed;
    const row = listed?.rows.find(
      (item) => node.id === `${listed.uri}#${item.key}`,
    );
    if (!listed || !row) {
      return [];
    }
    const starts = await this.lineStartsOf(listed);
    if (listed !== this.listed) {
      return [];
    }
    return row.references.map((offset, index) => ({
      id: `${node.id}/r${index}`,
      label: t("Line {0}", lineAt(starts, offset)),
      command: openAt(listed, offset),
    }));
  }

  /** The note's line starts, read once per list for every expanded row. */
  private lineStartsOf(listed: ListedNote): Promise<number[]> {
    if (this.lines?.listing !== listed.listing) {
      this.lines = {
        listing: listed.listing,
        starts: this.text(listed.uri).then(lineStarts),
      };
    }
    return this.lines.starts;
  }
}

function rowDescription(row: FootnoteRow): string {
  const name = row.label === "" ? t("inline") : `[^${row.label}]`;
  return row.number === undefined ? t("{0} · not referenced", name) : name;
}

function openAt(
  listed: ListedNote,
  offset: number,
): { id: string; args: unknown[] } {
  const jump: FootnoteJump = {
    uri: listed.uri,
    listing: listed.listing,
    offset,
  };
  return { id: OPEN_COMMAND, args: [jump] };
}

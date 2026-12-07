import type { TreeNode, TreeSource } from "../../shared/host";
import { OPEN_COMMAND } from "./commands";
import { linesAt, markerOf, rowLabel, type FootnoteRow } from "./rows";
import { t } from "@workshop/l10n";

/**
 * The note the rows were read from, at the index revision they were read at:
 * a row's offsets hold only while that revision stands.
 */
export interface ListedNote {
  uri: string;
  revision: number;
  rows: readonly FootnoteRow[];
}

/** What a row's click carries: where to go, and what must still be written there. */
export interface FootnoteJump {
  uri: string;
  revision: number;
  offset: number;
  marker: string;
}

/** The rows of the listed note, as native tree nodes. */
export class FootnoteTree implements TreeSource {
  private listed: ListedNote | undefined;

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
      command: openAt(listed, row.target, markerOf(row)),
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
    const lines = linesAt(await this.text(listed.uri), row.references);
    const marker = markerOf(row);
    return row.references.map((offset, index) => ({
      id: `${node.id}/r${index}`,
      label: t("Line {0}", lines[index]!),
      command: openAt(listed, offset, marker),
    }));
  }
}

function rowDescription(row: FootnoteRow): string {
  const name = row.label === "" ? t("inline") : `[^${row.label}]`;
  return row.number === undefined ? t("{0} · not referenced", name) : name;
}

function openAt(
  listed: ListedNote,
  offset: number,
  marker: string,
): { id: string; args: unknown[] } {
  const jump: FootnoteJump = {
    uri: listed.uri,
    revision: listed.revision,
    offset,
    marker,
  };
  return { id: OPEN_COMMAND, args: [jump] };
}

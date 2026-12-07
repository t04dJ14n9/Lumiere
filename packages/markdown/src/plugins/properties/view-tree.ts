import type { PropertyRow } from "../../markdown/properties/census";
import {
  propertyKindLabel,
  type PropertyKind,
} from "../../markdown/properties/types";
import type { TreeNode, TreeSource } from "../../shared/host";
import { t } from "@workshop/l10n";
import { LIST_NOTES_COMMAND, ROW_CONTEXT, propertyRowId } from "./view-ids";

/** A codicon for each type, as Obsidian shows an icon for each. */
const KIND_ICONS: Record<PropertyKind | "mixed", string> = {
  text: "symbol-text",
  list: "list-unordered",
  number: "symbol-number",
  checkbox: "pass",
  date: "calendar",
  datetime: "clock",
  tags: "tag",
  aliases: "arrow-right",
  mixed: "question",
};

/**
 * All Properties: one row per property of the vault, with the number of
 * notes that have it and an icon for its type. A click lists those notes.
 */
export class AllPropertiesTree implements TreeSource {
  private root: string | undefined;
  private rows: readonly PropertyRow[] = [];

  /** Show these rows; false when they are the rows already shown. */
  show(root: string | undefined, rows: readonly PropertyRow[]): boolean {
    if (root === this.root && sameRows(rows, this.rows)) {
      return false;
    }
    this.root = root;
    this.rows = rows;
    return true;
  }

  get isEmpty(): boolean {
    return this.rows.length === 0;
  }

  /** The row shown for a folded name, if any. */
  row(key: string): PropertyRow | undefined {
    return this.rows.find((row) => row.key === key);
  }

  roots(): TreeNode[] {
    const root = this.root;
    if (root === undefined) {
      return [];
    }
    return this.rows.map((row) => propertyNode(root, row));
  }

  children(): TreeNode[] {
    return [];
  }
}

function propertyNode(root: string, row: PropertyRow): TreeNode {
  return {
    id: propertyRowId({ root, key: row.key }),
    label: row.name,
    description: String(row.count),
    tooltip: typeTooltip(row),
    icon: KIND_ICONS[row.kind],
    contextValue: ROW_CONTEXT,
    command: { id: LIST_NOTES_COMMAND, args: [root, row.key] },
  };
}

function typeTooltip(row: PropertyRow): string {
  if (row.kind === "mixed") {
    return t("Type: mixed (its values suggest different types)");
  }
  const label = propertyKindLabel(row.kind);
  return row.isInferred
    ? t("Type: {0} (inferred)", label)
    : t("Type: {0}", label);
}

function sameRows(
  left: readonly PropertyRow[],
  right: readonly PropertyRow[],
): boolean {
  return (
    left.length === right.length &&
    left.every((row, position) => {
      const other = right[position]!;
      return (
        row.key === other.key &&
        row.name === other.name &&
        row.count === other.count &&
        row.kind === other.kind &&
        row.isInferred === other.isInferred
      );
    })
  );
}

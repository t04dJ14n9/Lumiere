import { t } from "@workshop/l10n";
import { calloutKind } from "../../markdown/callout-types";
import { fuzzyScore } from "../../shared/fuzzy";
import type { PickItem } from "../../shared/host";

/** What a picked row does: write a type, or remove the callout. */
export interface TypeChoice {
  type?: string;
  remove?: boolean;
}

/** Obsidian's eleven menu types: what is written, its codicon and its name. */
function listedTypes(): readonly (readonly [string, string, string])[] {
  return [
    ["note", "edit", t("Note")],
    ["summary", "checklist", t("Summary")],
    ["info", "info", t("Info")],
    ["tip", "flame", t("Tip")],
    ["success", "check", t("Success")],
    ["question", "question", t("Question")],
    ["warning", "warning", t("Warning")],
    ["failure", "close", t("Failure")],
    ["danger", "zap", t("Danger")],
    ["example", "list-unordered", t("Example")],
    ["quote", "quote", t("Quote")],
  ];
}

/** The other types Obsidian's search lists, after the eleven. */
const OTHER_TYPES = [
  "abstract",
  "tldr",
  "hint",
  "important",
  "check",
  "done",
  "help",
  "faq",
  "caution",
  "attention",
  "fail",
  "missing",
  "error",
  "cite",
  "todo",
  "bug",
];

interface Row {
  item: PickItem<TypeChoice>;
  /** What typing matches. */
  names: readonly string[];
}

function allRows(current: string | undefined): Row[] {
  const kind = current === undefined ? undefined : calloutKind(current);
  const listed = listedTypes().map(([type, icon, name]): Row => {
    const isCurrent = calloutKind(type) === kind;
    return {
      item: {
        label: `$(${icon}) ${name}`,
        value: { type },
        ...(isCurrent ? { description: "$(check)", active: true } : {}),
      },
      names: [type, name],
    };
  });
  const none = t("None");
  return [
    ...listed,
    {
      item: { label: `$(circle-slash) ${none}`, value: { remove: true } },
      names: [none],
    },
    ...OTHER_TYPES.map((type): Row => ({
      item: { label: type, value: { type }, group: t("Other types") },
      names: [type],
    })),
  ];
}

/**
 * The rows of Change Callout Type, the callout's own type (`current`) ticked
 * and selected. Typed text that matches no row is offered as a type of its
 * own, written as typed.
 */
export function calloutRows(
  query: string,
  current?: string,
): PickItem<TypeChoice>[] {
  const rows = allRows(current);
  const typed = query.trim();
  if (!typed) {
    return rows.map((row) => row.item);
  }
  const matches = rows.flatMap((row) => {
    const scores = row.names.flatMap((name) => fuzzyScore(typed, name) ?? []);
    return scores.length ? [{ row, score: Math.max(...scores) }] : [];
  });
  if (matches.length === 0) {
    return [{ label: typed, value: { type: typed } }];
  }
  return (
    matches
      .sort((a, b) => b.score - a.score)
      // A separator would break the ranking apart.
      .map(({ row: { item } }) => ({
        label: item.label,
        value: item.value,
        ...(item.description ? { description: item.description } : {}),
      }))
  );
}

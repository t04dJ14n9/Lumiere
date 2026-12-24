import { t } from "@workshop/l10n";
import { Budget } from "./budget";
import { toCellValue } from "./cells";
import type { EvalContext } from "./context";
import { entryResolver } from "./link-resolver";
import { normalizePropertyId, resolveDisplayName } from "./parse";
import { groupRows, isColumn, rowValue, sortRows, type Row } from "./rows";
import { createEvalContext, evalFilter } from "./runtime";
import { summarize } from "./summaries";
import { syntaxProblems } from "./syntax-problems";
import type {
  BaseColumn,
  BaseDefinition,
  BaseEvaluatedRow,
  BaseEvaluatedView,
  BaseFilter,
  BaseNoteEntry,
  BaseViewConfig,
} from "./types";

export interface EvaluateBaseOptions {
  thisEntry?: BaseNoteEntry;
  nowMs?: number;
}

export function selectBaseView(
  definition: BaseDefinition,
  viewName?: string,
): BaseViewConfig | undefined {
  const trimmed = viewName?.trim() ?? "";
  if (!trimmed) {
    return definition.views[0];
  }
  const exact = definition.views.find((v) => v.name === trimmed);
  if (exact) {
    return exact;
  }
  const lower = trimmed.toLowerCase();
  return definition.views.find((v) => v.name.toLowerCase() === lower);
}

/** The filter without its empty groups. */
function withoutEmptyGroups(filter: BaseFilter): BaseFilter | undefined {
  if (filter.kind === "expr") {
    return filter;
  }
  const items = filter.items.flatMap((item) => withoutEmptyGroups(item) ?? []);
  return items.length > 0 ? { ...filter, items } : undefined;
}

/**
 * The global and the view's filters, which must both hold. An empty `or` on
 * its own matches nothing; where there are both, empty groups do not count.
 */
export function combineFilters(
  first?: BaseFilter,
  second?: BaseFilter,
): BaseFilter | undefined {
  if (!first || !second) {
    return first ?? second;
  }
  return {
    kind: "and",
    items: [first, second].flatMap((f) => withoutEmptyGroups(f) ?? []),
  };
}

/** The files the filter keeps; one a filter fails on is left out. */
function matchingRows(
  filter: BaseFilter | undefined,
  entries: BaseNoteEntry[],
  run: {
    context(entry: BaseNoteEntry): EvalContext;
    problems: Set<string>;
  },
): Row[] {
  const rows: Row[] = [];
  for (const entry of entries) {
    // An excluded file is found by links and can be `this`, but is no row.
    if (entry.excluded) {
      continue;
    }
    const ctx = run.context(entry);
    try {
      if (filter && !evalFilter(filter, ctx)) {
        continue;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      run.problems.add(t("Failed to evaluate a filter: {0}", message));
      continue;
    }
    rows.push({ entry, ctx, values: new Map() });
  }
  return rows;
}

export function evaluateBaseView(
  definition: BaseDefinition,
  view: BaseViewConfig,
  entries: BaseNoteEntry[],
  options: EvaluateBaseOptions = {},
): BaseEvaluatedView {
  const nowMs = options.nowMs ?? Date.now();
  const budget = new Budget(entries.length);
  const resolve = entryResolver(entries);
  const context = (entry: BaseNoteEntry): EvalContext =>
    createEvalContext({
      entry,
      ...(options.thisEntry && { thisEntry: options.thisEntry }),
      formulas: definition.formulas,
      nowMs,
      budget,
      resolveLink: (linktext, from) => resolve(linktext, from ?? entry.path),
    });
  const problems = new Set(syntaxProblems(definition, view));
  const matched = matchingRows(
    combineFilters(definition.filters, view.filters),
    entries,
    { context, problems },
  );
  sortRows(matched, view.sort, definition);
  const shown =
    view.limit === undefined ? matched : matched.slice(0, view.limit);
  const columns: BaseColumn[] = view.order
    .map(normalizePropertyId)
    .filter((id) => isColumn(id, definition))
    .map((id) => ({
      id,
      displayName: resolveDisplayName(id, definition.properties),
    }));
  const summaryOf = (rows: Row[]) => summaries(definition, view, rows);
  // What each row is read for: its columns, and a card's cover.
  const read = new Set(columns.map(({ id }) => id));
  if (view.image !== undefined) {
    read.add(view.image);
  }
  const rowsShown = new Map(shown.map((row) => [row, drawRow(row, read)]));
  const groups = view.groupBy
    ? groupRows(shown, view.groupBy).map((group) => ({
        key: toCellValue(group.key, group.rows[0]!.ctx),
        rows: group.rows.map((row) => rowsShown.get(row)!),
        summaries: summaryOf(group.rows),
      }))
    : [{ rows: [...rowsShown.values()] }];
  return {
    view,
    columns,
    rows: [...rowsShown.values()],
    groups,
    summaries: summaryOf(shown),
    totalMatches: matched.length,
    problems: [...problems],
  };
}

function drawRow(row: Row, read: ReadonlySet<string>): BaseEvaluatedRow {
  const cells = Array.from(read, (id) => [
    id,
    toCellValue(rowValue(row, id), row.ctx),
  ]);
  return { entry: row.entry, cells: Object.fromEntries(cells) };
}

/** Each summarized column's result over `rows`, as text. */
function summaries(
  definition: BaseDefinition,
  view: BaseViewConfig,
  rows: Row[],
): Record<string, string> {
  const [first] = rows;
  if (!first) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(view.summaries).map(([property, name]) => {
      const id = normalizePropertyId(property);
      const values = rows.map((row) => rowValue(row, id));
      const request = { name, values, formulas: definition.summaries };
      return [id, summarize(request, first.ctx)];
    }),
  );
}

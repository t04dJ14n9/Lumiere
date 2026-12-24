import { drawCell, drawGroupKey } from "./base-embed-views";
import type { DrawnGroup, DrawnView } from "./base-embed-pages";
import { wireInteractiveClick } from "./base-links";
import type { RenderEnv } from "./base-values";
import type {
  BaseColumn,
  BaseEvaluatedRow,
  BaseEvaluatedView,
  BaseSortRule,
} from "../../markdown/bases";

export function buildTableView(
  env: RenderEnv,
  evaluated: DrawnView,
  onSortColumn: (propId: string) => void,
): HTMLElement {
  const container = env.doc.createElement("div");
  container.className = "bases-table-container";
  const table = env.doc.createElement("table");
  table.className = "bases-table";
  table.append(
    buildTableHead(
      env.doc,
      evaluated.columns,
      evaluated.view.sort,
      onSortColumn,
    ),
    buildTableBody(env, evaluated),
  );
  if (Object.keys(evaluated.summaries).length > 0) {
    const foot = env.doc.createElement("tfoot");
    foot.className = "bases-tfoot";
    foot.append(buildSummaryRow(env.doc, evaluated, evaluated.summaries));
    table.append(foot);
  }
  container.append(table);
  return container;
}

function buildTableHead(
  doc: Document,
  columns: BaseColumn[],
  sortRules: BaseSortRule[],
  onSortColumn: (propId: string) => void,
): HTMLElement {
  const thead = doc.createElement("thead");
  thead.className = "bases-thead";
  const tr = doc.createElement("tr");
  tr.className = "bases-tr bases-thead-row";
  for (const col of columns) {
    const th = doc.createElement("th");
    th.className = "bases-th bases-table-header";
    th.dataset.property = col.id;
    const rule = sortRules.find((r) => r.property === col.id);
    if (rule) {
      th.dataset.sort = rule.direction;
    }
    const label = doc.createElement("span");
    label.className = "bases-table-header-label";
    label.textContent = col.displayName;
    th.append(label);
    if (rule) {
      const dir = doc.createElement("span");
      dir.className = "bases-table-sort-indicator";
      dir.textContent = rule.direction === "DESC" ? " ↓" : " ↑";
      th.append(dir);
    }
    wireInteractiveClick(th, () => onSortColumn(col.id));
    tr.append(th);
  }
  thead.append(tr);
  return thead;
}

function buildTableBody(env: RenderEnv, evaluated: DrawnView): HTMLElement {
  const { columns, groups } = evaluated;
  const tbody = env.doc.createElement("tbody");
  tbody.className = "bases-tbody";
  for (const group of groups) {
    if (group.key !== undefined) {
      tbody.append(buildGroupRow(env, group, columns.length));
    }
    for (const row of group.rows) {
      tbody.append(buildTableRow(env, row, columns));
    }
    const { summaries } = group;
    if (summaries && Object.keys(summaries).length > 0) {
      tbody.append(buildSummaryRow(env.doc, evaluated, summaries));
    }
  }
  return tbody;
}

function buildGroupRow(
  env: RenderEnv,
  group: DrawnGroup,
  colSpan: number,
): HTMLElement {
  const tr = env.doc.createElement("tr");
  tr.className = "bases-tr bases-group-row";
  const td = env.doc.createElement("td");
  td.className = "bases-td bases-group-cell";
  td.colSpan = Math.max(1, colSpan);
  const heading = env.doc.createElement("div");
  heading.className = "bases-group-heading";
  heading.append(...drawGroupKey(env, group));
  const count = env.doc.createElement("span");
  count.className = "bases-group-count";
  count.textContent = `${group.count}`;
  heading.append(count);
  td.append(heading);
  tr.append(td);
  return tr;
}

function buildTableRow(
  env: RenderEnv,
  row: BaseEvaluatedRow,
  columns: BaseColumn[],
): HTMLElement {
  const tr = env.doc.createElement("tr");
  tr.className = "bases-tr";
  tr.dataset.path = row.entry.path;
  for (const col of columns) {
    const td = env.doc.createElement("td");
    td.className =
      row.cells[col.id]?.kind === "number"
        ? "bases-td bases-td-number"
        : "bases-td";
    td.dataset.property = col.id;
    td.append(drawCell(env, row, { id: col.id }));
    tr.append(td);
  }
  return tr;
}

function buildSummaryRow(
  doc: Document,
  evaluated: BaseEvaluatedView,
  summaries: Record<string, string>,
): HTMLElement {
  const tr = doc.createElement("tr");
  tr.className = "bases-tr bases-summary-row";
  for (const col of evaluated.columns) {
    const td = doc.createElement("td");
    td.className = "bases-td bases-summary-cell";
    td.dataset.property = col.id;
    const value = summaries[col.id];
    const kind = evaluated.view.summaries[col.id];
    if (value !== undefined && kind !== undefined) {
      const labelEl = doc.createElement("span");
      labelEl.className = "bases-summary-label";
      labelEl.textContent = `${kind}: `;
      const valEl = doc.createElement("span");
      valEl.className = "bases-summary-value";
      valEl.textContent = value;
      td.append(labelEl, valEl);
    }
    tr.append(td);
  }
  return tr;
}

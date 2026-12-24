/**
 * The cards and list views of a base, and what each of their rows shows.
 */
import type {
  BaseColumn,
  BaseEvaluatedRow,
  BaseEvaluatedView,
} from "../../markdown/bases";
import { cardCover } from "./base-embed-covers";
import { createFileLink } from "./base-links";
import { renderCellValue, renderGroupKey, type RenderEnv } from "./base-values";

/** The columns that are a link to the row's file; the other names are text. */
export const FILE_LINK_COLUMNS: ReadonlySet<string> = new Set([
  "file.name",
  "file.file",
]);

/** A row's cell, or the link to its file. */
export function drawCell(
  env: RenderEnv,
  row: BaseEvaluatedRow,
  { id, card }: { id: string; card?: boolean },
): HTMLElement {
  if (FILE_LINK_COLUMNS.has(id)) {
    return createFileLink(env, row.entry);
  }
  const cell = row.cells[id] ?? { kind: "null" };
  return renderCellValue({ ...env, note: row.entry.path }, cell, {
    pills: id.startsWith("note."),
    ...(card && { card }),
  });
}

/** A group's heading, its pictures named in the file of its first row. */
export function drawGroupKey(
  env: RenderEnv,
  group: BaseEvaluatedView["groups"][number],
): HTMLElement[] {
  const note = group.rows[0]?.entry.path ?? "";
  return group.key ? [renderGroupKey({ ...env, note }, group.key)] : [];
}

export function buildCardsView(
  env: RenderEnv,
  evaluated: BaseEvaluatedView,
): HTMLElement {
  const container = env.doc.createElement("div");
  container.className = "bases-cards-container";
  for (const group of evaluated.groups) {
    const groupEl = env.doc.createElement("div");
    groupEl.className = "bases-cards-group";
    if (group.key !== undefined) {
      const heading = env.doc.createElement("div");
      heading.className = "bases-group-heading";
      heading.append(...drawGroupKey(env, group));
      groupEl.append(heading);
    }
    for (const row of group.rows) {
      groupEl.append(buildCardItem(env, row, evaluated));
    }
    container.append(groupEl);
  }
  return container;
}

function buildCardItem(
  env: RenderEnv,
  row: BaseEvaluatedRow,
  { view, columns }: BaseEvaluatedView,
): HTMLElement {
  const card = env.doc.createElement("div");
  card.className = "bases-cards-item";
  card.dataset.path = row.entry.path;
  const titleWrap = env.doc.createElement("div");
  titleWrap.className = "bases-cards-title";
  const link = createFileLink(env, row.entry);
  titleWrap.append(link);
  openOnClick(card, link);
  card.append(...cardCover(env, row, view), titleWrap);
  for (const col of columns) {
    if (FILE_LINK_COLUMNS.has(col.id)) {
      continue;
    }
    const cell = row.cells[col.id];
    if (!cell || cell.kind === "null") {
      continue;
    }
    const line = env.doc.createElement("div");
    line.className = "bases-cards-line";
    line.dataset.property = col.id;
    const label = env.doc.createElement("span");
    label.className = "bases-cards-label";
    label.textContent = `${col.displayName}: `;
    line.append(label, drawCell(env, row, { id: col.id, card: true }));
    card.append(line);
  }
  return card;
}

/**
 * A click anywhere on a card opens its file as one on its title link does,
 * keys and all, unless a link or control took it or it ends a selection.
 */
function openOnClick(card: HTMLElement, link: HTMLElement): void {
  const doc = card.ownerDocument;
  card.addEventListener("mousedown", (event) => event.stopPropagation());
  card.addEventListener("click", (event) => {
    const selection = doc.getSelection();
    const isSelecting =
      !!selection &&
      !selection.isCollapsed &&
      card.contains(selection.anchorNode);
    if (isSelecting || (event.target as Element).closest("a, button, input")) {
      return;
    }
    event.stopPropagation();
    link.dispatchEvent(new doc.defaultView!.MouseEvent("click", event));
  });
}

export function buildListView(
  env: RenderEnv,
  evaluated: BaseEvaluatedView,
): HTMLElement {
  const container = env.doc.createElement("div");
  container.className = "bases-list-container";
  for (const group of evaluated.groups) {
    const groupEl = env.doc.createElement("div");
    groupEl.className = "bases-list-group";
    if (group.key !== undefined) {
      const heading = env.doc.createElement("div");
      heading.className = "bases-group-heading";
      heading.append(...drawGroupKey(env, group));
      groupEl.append(heading);
    }
    const ul = env.doc.createElement("ul");
    ul.className = "bases-list-group-list";
    for (const row of group.rows) {
      ul.append(buildListItem(env, row, evaluated.columns));
    }
    groupEl.append(ul);
    container.append(groupEl);
  }
  return container;
}

function buildListItem(
  env: RenderEnv,
  row: BaseEvaluatedRow,
  columns: BaseColumn[],
): HTMLElement {
  const li = env.doc.createElement("li");
  li.className = "bases-list-item";
  li.dataset.path = row.entry.path;
  let appended = 0;
  for (const col of columns) {
    const cell = row.cells[col.id] ?? { kind: "null" };
    if (cell.kind === "null" && !FILE_LINK_COLUMNS.has(col.id)) {
      continue;
    }
    if (appended > 0) {
      const sep = env.doc.createElement("span");
      sep.className = "bases-list-separator";
      sep.textContent = " — ";
      li.append(sep);
    }
    li.append(drawCell(env, row, { id: col.id }));
    appended += 1;
  }
  return li;
}

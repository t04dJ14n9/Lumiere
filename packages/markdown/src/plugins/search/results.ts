import { nameOf, folderOf } from "../../shared/vault-path";
import type { Mark, MatchRow, OpenTarget, SearchResult } from "./protocol";
import { t } from "@workshop/l10n";

export type OpenSearchResult = (target: OpenTarget) => void;

/**
 * Which results have their rows folded away. Ctrl or Cmd on an arrow says it
 * for every result, those that arrive later too; a plain click on one is its
 * file's exception.
 */
export class Folds {
  private every = false;
  private readonly exceptions = new Set<string>();

  has(path: string): boolean {
    return this.every !== this.exceptions.has(path);
  }

  set(path: string, isFolded: boolean): void {
    if (isFolded === this.every) {
      this.exceptions.delete(path);
    } else {
      this.exceptions.add(path);
    }
  }

  setAll(isFolded: boolean): void {
    this.every = isFolded;
    this.exceptions.clear();
  }
}

/** What a block's result list does with a click. */
export interface ResultActions {
  open?: OpenSearchResult | undefined;
  folded: Folds;
  /** Folding changed the block's height. */
  resized(): void;
}

/** Add `results` to the list, one item per file. */
export function paintResults(
  list: HTMLElement,
  results: readonly SearchResult[],
  actions: ResultActions,
): void {
  for (const result of results) {
    list.append(resultItem(list, result, actions));
  }
  showFoldersOfRepeatedNames(list);
}

function element(
  list: HTMLElement,
  tag: string,
  className: string,
): HTMLElement {
  const node = list.ownerDocument.createElement(tag);
  node.className = className;
  return node;
}

/** `text` in `node`, its marked stretches highlighted. */
function paintMarked(
  node: HTMLElement,
  text: string,
  marks: readonly Mark[] = [],
): void {
  let at = 0;
  for (const { from, to } of marks) {
    const match = node.ownerDocument.createElement("span");
    match.className = "search-result-file-matched-text";
    match.textContent = text.slice(from, to);
    node.append(text.slice(at, from), match);
    at = to;
  }
  node.append(text.slice(at));
}

/**
 * The header's text is a stretch of the path: all of it when `path:` matched,
 * else the file's name, without a note's `.md` unless a match reaches past it.
 */
function title({ path, pathMarks = [], wholePath }: SearchResult): {
  text: string;
  marks: Mark[];
} {
  const from = wholePath ? 0 : path.length - nameOf(path).length;
  const beforeExtension = path.length - ".md".length;
  const isShortened =
    !wholePath &&
    /\.md$/i.test(path) &&
    pathMarks.every((mark) => mark.to <= beforeExtension);
  const to = isShortened ? beforeExtension : path.length;
  const marks = pathMarks
    .map((mark) => ({
      from: Math.max(mark.from, from) - from,
      to: Math.min(mark.to, to) - from,
    }))
    .filter((mark) => mark.to > mark.from);
  return { text: path.slice(from, to), marks };
}

function resultItem(
  list: HTMLElement,
  result: SearchResult,
  actions: ResultActions,
): HTMLElement {
  const item = element(list, "li", "search-result-file-title");
  item.dataset.path = result.path;
  const header = element(list, "div", "search-result-file-header");
  const rows = result.rows ?? [];
  if (rows.length > 0) {
    header.append(foldArrow(list, result.path, actions));
  }
  const name = fileName(list, result);
  header.append(name);
  if (result.count) {
    const count = element(list, "span", "search-result-count");
    count.textContent = String(result.count);
    header.append(count);
  }
  // A click anywhere on the header opens the file at its first property
  // match, else at its first match in the text.
  wireOpen(header, target(result.path, rows[0]), actions.open, name);
  item.append(header);
  if (rows.length > 0) {
    const nest = element(list, "div", "search-result-file-matches");
    // Says which file the rows are of; the header's name can repeat.
    nest.setAttribute("role", "group");
    nest.setAttribute("aria-label", result.path);
    nest.append(
      ...rows.map((row) => matchRow(list, result.path, row, actions.open)),
    );
    item.append(nest);
    fold(item, actions.folded.has(result.path));
  }
  if (result.hiddenRows) {
    const cut = element(list, "p", "search-result-cut");
    cut.textContent = t("{0} more rows not shown", result.hiddenRows);
    item.append(cut);
  }
  return item;
}

/** The file's name, and its folder for when the name alone is not enough. */
function fileName(list: HTMLElement, result: SearchResult): HTMLElement {
  const node = element(list, "div", "search-result-file-name");
  node.title = result.path;
  const text = element(list, "span", "search-result-file-name-text");
  text.dir = "auto";
  const shown = title(result);
  paintMarked(text, shown.text, shown.marks);
  const folder = element(list, "span", "search-result-file-folder");
  folder.textContent = result.wholePath ? "" : folderOf(result.path);
  folder.hidden = true;
  node.append(text, folder);
  return node;
}

/** Folders are shown only where two results have the same name. */
function showFoldersOfRepeatedNames(list: HTMLElement): void {
  const names = [
    ...list.querySelectorAll<HTMLElement>(".search-result-file-name"),
  ].map((node) => ({
    name: node.querySelector(".search-result-file-name-text")!.textContent,
    folder: node.querySelector<HTMLElement>(".search-result-file-folder")!,
  }));
  const seen = new Map<string, number>();
  for (const { name } of names) {
    seen.set(name!, (seen.get(name!) ?? 0) + 1);
  }
  for (const { name, folder } of names) {
    folder.hidden = seen.get(name!)! < 2 || !folder.textContent;
  }
}

function fold(item: Element, isFolded: boolean): void {
  const arrow = item.querySelector(".search-result-collapse");
  const rows = item.querySelector<HTMLElement>(".search-result-file-matches");
  if (arrow && rows) {
    rows.hidden = isFolded;
    arrow.setAttribute("aria-expanded", String(!isFolded));
  }
}

/** Folds one file's rows; with Ctrl or Cmd, every file's in the block. */
function foldArrow(
  list: HTMLElement,
  path: string,
  { folded, resized }: ResultActions,
): HTMLElement {
  const arrow = element(list, "button", "search-result-collapse");
  arrow.setAttribute("type", "button");
  arrow.setAttribute("aria-label", t("Show or hide the matches in {0}", path));
  // A middle click on the arrow is not one on the header.
  arrow.onauxclick = (event) => event.stopPropagation();
  arrow.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const isFolded = !folded.has(path);
    let items = [arrow.closest<HTMLElement>(".search-result-file-title")!];
    if (event.ctrlKey || event.metaKey) {
      folded.setAll(isFolded);
      items = [
        ...list.querySelectorAll<HTMLElement>(".search-result-file-title"),
      ];
    } else {
      folded.set(path, isFolded);
    }
    for (const item of items) {
      fold(item, isFolded);
    }
    resized();
  };
  return arrow;
}

function target(path: string, row: MatchRow | undefined): OpenTarget {
  if (row?.property !== undefined) {
    return { path, property: row.property };
  }
  return row?.offset === undefined ? { path } : { path, offset: row.offset };
}

function matchRow(
  list: HTMLElement,
  path: string,
  row: MatchRow,
  open?: OpenSearchResult,
): HTMLElement {
  const node = element(list, "div", "search-result-file-match");
  node.dir = "auto";
  if (row.property !== undefined) {
    node.append(`${row.property}: `);
  }
  paintMarked(node, row.text, row.marks);
  wireOpen(node, target(path, row), open);
  return node;
}

/**
 * Ctrl or Cmd and a middle click open a new tab, with Alt the group beside,
 * as in Obsidian.
 */
function placeOf(event: MouseEvent | KeyboardEvent): {
  tab?: boolean;
  side?: boolean;
} {
  const isMiddle = "button" in event && event.button === 1;
  const isMod = event.ctrlKey || event.metaKey;
  if (isMod && event.altKey) {
    return { side: true };
  }
  return isMod || isMiddle ? { tab: true } : {};
}

/**
 * A click on `node` opens `at`. The keyboard reaches `control`, which is
 * `node` or a part of it: a header holds the arrow, so is no button itself.
 */
function wireOpen(
  node: HTMLElement,
  at: OpenTarget,
  open?: OpenSearchResult,
  control = node,
): void {
  control.setAttribute("role", "button");
  control.tabIndex = 0;
  const go = (event: MouseEvent | KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    open?.({ ...at, ...placeOf(event) });
  };
  node.onclick = go;
  node.onauxclick = (event) => {
    if (event.button === 1) {
      go(event);
    }
  };
  // Linux pastes, and Windows scrolls, on a middle button's press.
  node.onmousedown = (event) => {
    if (event.button === 1) {
      event.preventDefault();
    }
  };
  control.onkeydown = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      go(event);
    }
  };
}

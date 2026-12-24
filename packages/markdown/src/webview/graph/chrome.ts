import { clampDepth, MAX_DEPTH, MIN_DEPTH } from "../../plugins/graph/depth";
import type { GraphSnapshot } from "../../plugins/graph/snapshot";
import type { GraphViewState } from "./persist";
import { t } from "@workshop/l10n";

export interface GraphChrome {
  show(snapshot: GraphSnapshot, needsRelayout: boolean): void;
  view(): GraphViewState;
  onChange(listener: () => void): void;
  onRelayout(listener: () => void): void;
}

/** Toolbar for scope, filters and layout. It never fetches a note or a resource. */
export function mountChrome(
  root: HTMLElement,
  initial: GraphViewState,
): GraphChrome {
  const scope = document.createElement("p");
  scope.className = "graph-scope";
  const banners = document.createElement("div");
  banners.className = "graph-banners";
  const controls = document.createElement("div");
  controls.className = "graph-controls";
  const legend = document.createElement("div");
  legend.className = "graph-legend";
  const facets = document.createElement("div");
  facets.className = "graph-facets";
  root.append(scope, banners, controls, facets, legend);
  const fields = buildControls(controls, initial);
  let current = initial;
  let listener = () => {};
  let relayout = () => {};
  fields.relayout.addEventListener("click", () => relayout());
  fields.clear.addEventListener("click", () => {
    fields.search.value = "";
    fields.existingOnly.checked = false;
    fields.orphans.checked = true;
    clearChecks(facets);
    listener();
  });
  for (const input of [
    fields.mode,
    fields.depth,
    fields.color,
    fields.existingOnly,
    fields.orphans,
  ]) {
    input.addEventListener("change", () => listener());
  }
  fields.search.addEventListener("input", () => listener());
  facets.addEventListener("change", () => listener());
  return {
    show(snapshot, needsRelayout) {
      scope.textContent = scopeLabel(snapshot);
      fields.mode.value = snapshot.mode;
      fields.depth.value = String(snapshot.depth);
      fields.color.value = snapshot.colorBy;
      banners.replaceChildren(...bannerNodes(snapshot, needsRelayout));
      legend.replaceChildren(...legendNodes(snapshot));
      syncFacets(facets, snapshot, selectionFrom(current.filters));
    },
    view: () => {
      current = viewFrom(fields, facets);
      return current;
    },
    onChange(next) {
      listener = next;
    },
    onRelayout(next) {
      relayout = next;
    },
  };
}

interface Fields {
  mode: HTMLSelectElement;
  depth: HTMLInputElement;
  color: HTMLSelectElement;
  search: HTMLInputElement;
  existingOnly: HTMLInputElement;
  orphans: HTMLInputElement;
  clear: HTMLButtonElement;
  relayout: HTMLButtonElement;
}

function buildControls(root: HTMLElement, initial: GraphViewState): Fields {
  const mode = select(
    [
      ["global", t("Global")],
      ["local", t("Local")],
    ],
    initial.mode,
  );
  const depth = document.createElement("input");
  depth.type = "number";
  depth.min = String(MIN_DEPTH);
  depth.max = String(MAX_DEPTH);
  depth.value = String(initial.depth);
  const color = select(
    [
      ["type", t("Type")],
      ["folder", t("Folder")],
      ["tag", t("Tag")],
    ],
    initial.colorBy,
  );
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = t("Search title, path or description");
  search.value = initial.filters.text;
  const existingOnly = checkbox(
    t("Existing files only"),
    initial.filters.existingOnly,
  );
  existingOnly.label.title = existingOnlyHint();
  const orphans = checkbox(t("Orphans"), initial.filters.showOrphans);
  const clear = button(t("Clear filters"));
  const relayout = button(t("Re-layout"));
  root.append(
    label(t("Mode"), mode),
    label(t("Depth"), depth),
    label(t("Color"), color),
    search,
    existingOnly.label,
    orphans.label,
    clear,
    relayout,
  );
  return {
    mode,
    depth,
    color,
    search,
    existingOnly: existingOnly.input,
    orphans: orphans.input,
    clear,
    relayout,
  };
}

/** What the filter does, in the panel and the pane. */
export function existingOnlyHint(): string {
  return t("Hide links to notes that do not exist yet");
}

function viewFrom(fields: Fields, facets: HTMLElement): GraphViewState {
  const mode = fields.mode.value === "local" ? "local" : "global";
  const colorBy = colorValue(fields.color.value);
  return {
    mode,
    depth: numberValue(fields.depth.value),
    colorBy,
    filters: {
      types: groupValues(facets, "type"),
      tags: groupValues(facets, "tag"),
      folders: groupValues(facets, "folder"),
      text: fields.search.value,
      existingOnly: fields.existingOnly.checked,
      showOrphans: fields.orphans.checked,
    },
  };
}

function scopeLabel(snapshot: GraphSnapshot): string {
  if (!snapshot.scopeName) {
    return t("No vault");
  }
  if (!snapshot.scopePath) {
    return snapshot.scopeName;
  }
  return `${snapshot.scopeName} — ${snapshot.scopePath}`;
}

function bannerNodes(
  snapshot: GraphSnapshot,
  needsRelayout: boolean,
): HTMLElement[] {
  return bannerText(snapshot, needsRelayout).map((text) => {
    const line = document.createElement("p");
    line.textContent = text;
    return line;
  });
}

function bannerText(snapshot: GraphSnapshot, needsRelayout: boolean): string[] {
  const lines: string[] = [];
  if (snapshot.reason) {
    lines.push(snapshot.reason);
  }
  if (snapshot.focusExcluded) {
    lines.push(t("Focus excluded by filters"));
  }
  if (snapshot.completeness === "indexing") {
    lines.push(t("Indexing notes…"));
  }
  if (snapshot.completeness === "partial") {
    lines.push(t("The vault index is partial, so some notes may be missing."));
  }
  if (needsRelayout) {
    lines.push(
      t(
        "The graph changed enough to keep this layout. Re-layout draws it again.",
      ),
    );
  }
  return lines;
}

function legendNodes(snapshot: GraphSnapshot): HTMLElement[] {
  return snapshot.legend.map((entry) => {
    const item = document.createElement("span");
    item.className = "graph-legend-item";
    const swatch = document.createElement("i");
    swatch.style.background = entry.color;
    item.append(
      swatch,
      document.createTextNode(`${legendKey(entry.key)} (${entry.count})`),
    );
    return item;
  });
}

/** The legend names the host writes for notes with no folder or no value. */
function legendKey(key: string): string {
  if (key === "(root)") {
    return t("(root)");
  }
  return key === "(none)" ? t("(none)") : key;
}

function syncFacets(
  root: HTMLElement,
  snapshot: GraphSnapshot,
  selected: Map<string, Set<string>>,
): void {
  const facets = [
    ["type", t("Types"), snapshot.facets.types],
    ["tag", t("Tags"), snapshot.facets.tags],
    ["folder", t("Folders"), snapshot.facets.folders],
  ] as const;
  for (const [name, title, values] of facets) {
    const drawn = root.querySelector<HTMLElement>(`[data-facet="${name}"]`);
    const chosen = selected.get(name);
    // A new element would lose the list's scroll position and keyboard focus.
    if (drawn && listsValues(drawn, values)) {
      for (const box of drawn.querySelectorAll("input")) {
        box.checked = chosen?.has(box.value) ?? false;
      }
      continue;
    }
    const group = facetGroup(name, title, values, chosen);
    if (drawn) {
      drawn.replaceWith(group);
    } else {
      root.append(group);
    }
  }
}

function listsValues(group: HTMLElement, values: readonly string[]): boolean {
  const boxes = [...group.querySelectorAll("input")];
  return (
    boxes.length === values.length &&
    boxes.every((box, index) => box.value === values[index])
  );
}

function facetGroup(
  name: string,
  title: string,
  values: readonly string[],
  selected: Set<string> | undefined,
): HTMLElement {
  const group = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = title;
  group.append(legend);
  group.dataset.facet = name;
  for (const value of values) {
    const box = checkbox(value, selected?.has(value) ?? false);
    box.input.value = value;
    group.append(box.label);
  }
  return group;
}

function selectionFrom(
  filters: GraphViewState["filters"],
): Map<string, Set<string>> {
  return new Map([
    ["type", new Set(filters.types)],
    ["tag", new Set(filters.tags)],
    ["folder", new Set(filters.folders)],
  ]);
}

function groupValues(root: HTMLElement, name: string): string[] {
  const group = root.querySelector(`[data-facet="${name}"]`);
  if (!group) {
    return [];
  }
  const values: string[] = [];
  for (const box of group.querySelectorAll("input")) {
    if (box.checked && box.value) {
      values.push(box.value);
    }
  }
  return values;
}

function clearChecks(root: HTMLElement): void {
  for (const box of root.querySelectorAll("input")) {
    box.checked = false;
  }
}

function select(
  options: readonly (readonly [string, string])[],
  value: string,
) {
  const element = document.createElement("select");
  for (const [option, text] of options) {
    const item = document.createElement("option");
    item.value = option;
    item.textContent = text;
    item.selected = option === value;
    element.append(item);
  }
  return element;
}

function checkbox(text: string, checked: boolean) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  label.append(input, document.createTextNode(text));
  return { label, input };
}

function button(text: string): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  return element;
}

function label(text: string, control: HTMLElement): HTMLLabelElement {
  const element = document.createElement("label");
  element.append(document.createTextNode(text), control);
  return element;
}

function colorValue(value: string): GraphViewState["colorBy"] {
  if (value === "folder" || value === "tag") {
    return value;
  }
  return "type";
}

function numberValue(value: string): number {
  return clampDepth(Number(value));
}

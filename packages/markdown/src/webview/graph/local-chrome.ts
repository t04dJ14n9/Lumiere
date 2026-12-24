import { t } from "@workshop/l10n";
import { MAX_DEPTH, MIN_DEPTH } from "../../plugins/graph/depth";
import type { LocalGraphOptions } from "../../plugins/graph/local-options";
import type { LocalSnapshot } from "../../plugins/graph/local-snapshot";
import { existingOnlyHint } from "./chrome";

export interface LocalChrome {
  options(): LocalGraphOptions;
  /** Show the options the host draws with. */
  set(options: LocalGraphOptions): void;
  show(snapshot: LocalSnapshot): void;
  isOpen(): boolean;
  onChange(listener: () => void): void;
  /** Hears every edit, beside the one `onChange` listener. */
  onEdit(listener: () => void): void;
  onToggle(listener: () => void): void;
}

type Flag = Exclude<keyof LocalGraphOptions, "depth" | "search">;

interface Fields {
  search: HTMLInputElement;
  depth: HTMLInputElement;
  depthValue: HTMLOutputElement;
  flags: Record<Flag, HTMLInputElement>;
}

/**
 * The pane's banners and its Filters disclosure, in Obsidian's order. The
 * controls hold the pane's choices: a drawing never writes into them, so an
 * empty pane or another note keeps them as they are.
 */
export function mountLocalChrome(
  root: HTMLElement,
  initial: LocalGraphOptions,
  open: boolean,
): LocalChrome {
  const banners = document.createElement("div");
  banners.className = "graph-banners";
  const filters = document.createElement("details");
  filters.className = "graph-filters";
  filters.open = open;
  const summary = document.createElement("summary");
  summary.textContent = t("Filters");
  filters.append(summary);
  const fields = buildFields(filters);
  root.append(banners, filters);
  let listener = () => {};
  filters.addEventListener("input", () => {
    fields.depthValue.value = fields.depth.value;
    listener();
  });
  const onEdit = (next: () => void) =>
    filters.addEventListener("input", () => next());
  let toggled = () => {};
  filters.addEventListener("toggle", () => toggled());
  setFields(fields, initial);
  return {
    options: () => optionsFrom(fields),
    set: (options) => setFields(fields, options),
    show(snapshot) {
      banners.replaceChildren(...bannerNodes(snapshot));
    },
    isOpen: () => filters.open,
    onChange(next) {
      listener = next;
    },
    onEdit,
    onToggle(next) {
      toggled = next;
    },
  };
}

/** Appended in Obsidian's order: search, the node filters, then depth and link directions. */
function buildFields(root: HTMLElement): Fields {
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = t("Search files…");
  search.maxLength = 200;
  root.append(search);
  const tags = checkbox(root, t("Tags"));
  const attachments = checkbox(root, t("Attachments"));
  const existingOnly = checkbox(root, t("Existing files only"));
  existingOnly.parentElement!.title = existingOnlyHint();
  const orphans = checkbox(root, t("Orphans"));
  const depth = document.createElement("input");
  depth.type = "range";
  depth.min = String(MIN_DEPTH);
  depth.max = String(MAX_DEPTH);
  depth.step = "1";
  const depthValue = document.createElement("output");
  const depthLabel = document.createElement("label");
  depthLabel.append(document.createTextNode(t("Depth")), depth, depthValue);
  root.append(depthLabel);
  const flags = {
    tags,
    attachments,
    existingOnly,
    orphans,
    incoming: checkbox(root, t("Incoming links")),
    outgoing: checkbox(root, t("Outgoing links")),
    neighbors: checkbox(root, t("Neighbor links")),
  };
  return { search, depth, depthValue, flags };
}

function checkbox(root: HTMLElement, text: string): HTMLInputElement {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  label.append(input, document.createTextNode(text));
  root.append(label);
  return input;
}

function setFields(fields: Fields, options: LocalGraphOptions): void {
  fields.search.value = options.search;
  fields.depth.value = String(options.depth);
  fields.depthValue.value = String(options.depth);
  for (const [flag, input] of Object.entries(fields.flags)) {
    input.checked = options[flag as Flag];
  }
}

function optionsFrom(fields: Fields): LocalGraphOptions {
  const flag = (name: Flag) => fields.flags[name].checked;
  return {
    depth: Number(fields.depth.value),
    incoming: flag("incoming"),
    outgoing: flag("outgoing"),
    neighbors: flag("neighbors"),
    search: fields.search.value,
    tags: flag("tags"),
    attachments: flag("attachments"),
    existingOnly: flag("existingOnly"),
    orphans: flag("orphans"),
  };
}

function bannerNodes(snapshot: LocalSnapshot): HTMLElement[] {
  const lines: string[] = [];
  if (snapshot.reason) {
    lines.push(snapshot.reason);
  }
  if (snapshot.completeness === "indexing") {
    lines.push(t("Indexing notes…"));
  }
  return lines.map((text) => {
    const line = document.createElement("p");
    line.textContent = text;
    return line;
  });
}

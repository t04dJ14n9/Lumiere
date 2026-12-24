/**
 * The links and controls a base draws, and what a click on one does.
 */
import { fileDestination, shownName } from "../../markdown/bases";
import type { BaseNoteEntry } from "../../markdown/bases";
import type { RenderEnv } from "./base-values";

export type OpenBaseTarget = (target: string, wiki: boolean) => void;

/** A link to a row's file, as `file.name` shows it. */
export function createFileLink(
  env: RenderEnv,
  entry: BaseNoteEntry,
): HTMLElement {
  const { target, wiki } = fileDestination(entry.path);
  return createNoteLink(env, target, shownName(entry), wiki);
}

export function createNoteLink(
  env: RenderEnv,
  target: string,
  label: string,
  wiki = true,
): HTMLElement {
  const a = env.doc.createElement("a");
  a.className = "internal-link";
  a.dataset.wiki = String(wiki);
  a.dataset.href = target;
  a.href = target;
  a.textContent = label;
  wireInteractiveClick(a, () => env.open(target, wiki), isModClick);
  return a;
}

export function createExternalLink(
  env: RenderEnv,
  target: string,
  label: string,
): HTMLElement {
  const a = env.doc.createElement("a");
  a.className = "external-link";
  a.dataset.href = target;
  a.href = target;
  a.textContent = label;
  wireInteractiveClick(a, () => env.open(target, false), isModClick);
  return a;
}

/**
 * A Mod-click on a link is the editor's to follow, as on every link: in a new
 * tab, or beside with Alt.
 */
function isModClick(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey;
}

export function wireInteractiveClick(
  el: HTMLElement,
  action: () => void,
  isLeftToEditor: (event: MouseEvent) => boolean = () => false,
): void {
  el.addEventListener("mousedown", (event) => {
    event.stopPropagation();
  });
  el.addEventListener("click", (event) => {
    event.preventDefault();
    if (isLeftToEditor(event)) {
      return;
    }
    event.stopPropagation();
    action();
  });
  el.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      action();
    }
  });
}

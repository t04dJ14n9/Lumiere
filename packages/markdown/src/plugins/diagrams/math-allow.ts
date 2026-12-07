import { t } from "@workshop/l10n";
import { errorMessage } from "../../shared/errors";

/** The Allow button of the error guard, wired to `onAllow`. */
function createAllowActions(doc: Document, onAllow: () => void): HTMLElement {
  const actions = doc.createElement("div");
  actions.className = "mermaid-guard-actions";
  const allow = doc.createElement("button");
  allow.type = "button";
  allow.textContent = t("Allow");
  allow.setAttribute(
    "aria-label",
    t("Allow Mermaid HTML labels for this vault"),
  );
  allow.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onAllow();
  });
  actions.append(allow);
  return actions;
}

/**
 * After a diagram drawn without HTML labels, one line on why its math reads as
 * typed, with the guard's own Allow. The diagram stays as it is drawn. Where
 * the workspace is untrusted `onAllow` is left out: the line says to trust the
 * workspace, and has no button.
 */
export function showMathAllow(
  element: HTMLElement,
  onAllow: (() => void) | undefined,
): HTMLElement {
  const doc = element.ownerDocument;
  const note = doc.createElement("div");
  note.className = "mermaid-wrapper is-guarded mermaid-math-note";
  note.setAttribute("role", "status");
  const header = doc.createElement("div");
  header.className = "mermaid-guard-header";
  const text = doc.createElement("div");
  text.className = "mermaid-guard-text";
  const description = doc.createElement("div");
  description.className = "mermaid-guard-description";
  description.textContent = onAllow
    ? t("Math needs HTML labels. Allow them for this vault to draw it.")
    : t("Math needs HTML labels. Trust this workspace to allow them.");
  text.append(description);
  header.append(text);
  if (onAllow) {
    header.append(createAllowActions(doc, onAllow));
  }
  note.append(header);
  element.append(note);
  return note;
}

export interface MermaidGuardOptions {
  /** Obsidian shows Allow until the vault is trusted. */
  showAllow?: boolean;
  onAllow?: () => void;
}

/**
 * Obsidian `mermaid-wrapper.is-guarded` chrome when a diagram cannot render
 * (REA app.css ~11494). Allow mirrors `mermaid-vault-trust` + post-processor refresh.
 */
export function showMermaidGuard(
  element: HTMLElement,
  error: unknown,
  source: string,
  options: MermaidGuardOptions = {},
): HTMLElement {
  const doc = element.ownerDocument;
  const wrap = doc.createElement("div");
  wrap.className = "mermaid-wrapper is-guarded";
  wrap.setAttribute("role", "status");

  const header = doc.createElement("div");
  header.className = "mermaid-guard-header";
  const text = doc.createElement("div");
  text.className = "mermaid-guard-text";
  const title = doc.createElement("div");
  title.className = "mermaid-guard-title";
  title.textContent = t("Mermaid could not draw this diagram");
  const description = doc.createElement("div");
  description.className = "mermaid-guard-description";
  description.textContent = errorMessage(error);
  text.append(title, description);
  header.append(text);

  if (options.showAllow && options.onAllow) {
    header.append(createAllowActions(doc, options.onAllow));
  }

  const sourceBox = doc.createElement("div");
  sourceBox.className = "mermaid-guard-source";
  const pre = doc.createElement("pre");
  const code = doc.createElement("code");
  code.className = "language-mermaid";
  code.textContent = source;
  pre.append(code);
  sourceBox.append(pre);

  wrap.append(header, sourceBox);
  element.replaceChildren(wrap);
  element.removeAttribute("aria-label");
  return wrap;
}

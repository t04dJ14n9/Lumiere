import { t } from "@workshop/l10n";

/**
 * A `$$...$$` span on a line that is not a `%%` comment. The span stops at a
 * double quote, so two labels that each hold a lone `$$` are not one span.
 */
const MATH_SPAN = /^(?![ \t]*%%).*?\$\$[^"\n]+?\$\$/m;

/**
 * Whether a diagram's source has `$$...$$` math. Mermaid draws it as KaTeX
 * with HTML labels on, and as typed text with them off.
 */
export function sourceHasMath(source: string): boolean {
  return source.includes("$$") && MATH_SPAN.test(source);
}

/** The Allow button of the error guard, wired to `onAllow`. */
export function createAllowActions(
  doc: Document,
  onAllow: () => void,
): HTMLElement {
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
 * typed, with the guard's own Allow. The diagram stays as it is drawn.
 */
export function showMathAllow(
  element: HTMLElement,
  onAllow: () => void,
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
  description.textContent = t(
    "Math needs HTML labels. Allow them for this vault to draw it.",
  );
  text.append(description);
  header.append(text, createAllowActions(doc, onAllow));
  note.append(header);
  element.append(note);
  return note;
}

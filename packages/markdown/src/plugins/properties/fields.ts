import { frontmatter } from "../../markdown/properties";
import { propertyNode } from "../../markdown/properties/edits";
import {
  canEditAsJson,
  propertyYamlSource,
} from "../../markdown/properties/yaml-draft";
import type { PropertyContext } from "./context";
import { focusInput } from "./value-input";
import type { PropertyEditor } from "./control-edits";
import { PropertyField } from "./field-draft";
import { bindDateField } from "./date-field";
import { datePreferences } from "../../webview/ui/date-preferences";
import { isScrollbarPress } from "./row-click";
import { highlightData, paintCode } from "./code-box";

const bound = new WeakSet<HTMLElement>();

export function bindPropertyFields(
  container: HTMLElement,
  source: string,
  context: PropertyContext,
): void {
  bindShowSource(container, context);
  bindCheckboxes(container, source, context);
  const editor =
    context.propertyEditor?.source === context.source
      ? context.propertyEditor
      : undefined;
  // Parse once for every field on this sheet; each field would otherwise
  // re-parse the same frontmatter during construction.
  const baseline = frontmatter(source);
  container
    .querySelector(":scope > .properties")
    ?.querySelectorAll<HTMLElement>(
      "[data-property-input], [data-property-json]",
    )
    .forEach((input) => {
      if (bound.has(input)) {
        return;
      }
      bound.add(input);
      if (input.dataset.propertyJson !== undefined) {
        // Coloured here: the markup stays plain text, which estimates read.
        input.innerHTML = highlightData(input.textContent ?? "", "json");
        if (editor) {
          bindJsonDisplay(input, container, source, editor);
        }
        return;
      }
      if (input.dataset.dateField !== undefined) {
        bindDateField(input, {
          preferences: () => context.datePreferences?.() ?? datePreferences(),
          isReadOnly: () => editor?.isReadOnly?.() ?? !editor,
        });
      }
      new PropertyField({
        container,
        input,
        source,
        editor,
        ...(baseline ? { baseline } : {}),
      });
    });
}

/** Invalid YAML has no controls: the text editor is where it gets fixed. */
function bindShowSource(
  container: HTMLElement,
  context: PropertyContext,
): void {
  container
    .querySelector<HTMLButtonElement>(":scope > [data-property-show-source]")
    ?.addEventListener("click", () =>
      context.propertyEditor?.action?.("toggleTextEditor"),
    );
}

function bindJsonDisplay(
  display: HTMLElement,
  container: HTMLElement,
  source: string,
  editor: PropertyEditor,
): void {
  let input: HTMLTextAreaElement | undefined;
  let isPressed = false;
  let selected: TextSpan = [0, 0];
  function open() {
    if (display.hidden || isPressed) {
      return;
    }
    const key = display.dataset.propertyJson!;
    const baseline = frontmatter(editor?.currentSource?.() ?? source);
    if (!baseline?.yaml) {
      return;
    }
    const { body, document } = baseline.yaml;
    const node = propertyNode(document, key);
    const asJson = canEditAsJson(node);
    const text = asJson
      ? display.textContent
      : propertyYamlSource(body, node, document);
    if (text === undefined) {
      return;
    }
    if (!input) {
      input = createCodeField(display, key);
      bound.add(input);
      new PropertyField({ container, input, source, editor, baseline });
    }
    input.dataset.propertyKind = asJson ? "json" : "yaml";
    input.value = text;
    input.rows = Math.min(12, Math.max(3, text.split("\n").length));
    paintCode(input);
    showCodeField(display, input, asJson ? selected : [0, 0]);
    selected = [0, 0];
  }
  display.addEventListener("mousedown", (event) => {
    if (isScrollbarPress(event, display)) {
      event.preventDefault();
      return;
    }
    if (event.button !== 0) {
      return;
    }
    const caret = pressedOffset(display, event.clientX, event.clientY);
    // The editor takes the display's place, which would end a drag that
    // selects text: it opens when the button is let go, anywhere.
    isPressed = true;
    const release = () => {
      isPressed = false;
      selected = selectedSpan(display) ?? [caret, caret];
      open();
    };
    display.ownerDocument.addEventListener("mouseup", release, { once: true });
  });
  display.addEventListener("focus", open);
  display.addEventListener("click", open);
}

function createCodeField(
  display: HTMLElement,
  key: string,
): HTMLTextAreaElement {
  const box = display.ownerDocument.createElement("span");
  box.className = "property-code";
  const paint = display.ownerDocument.createElement("span");
  paint.className = "property-code-paint";
  paint.setAttribute("aria-hidden", "true");
  const input = display.ownerDocument.createElement("textarea");
  input.className = "metadata-input-longtext metadata-input-yaml";
  input.tabIndex = -1;
  input.spellcheck = false;
  input.dataset.propertyInput = key;
  input.setAttribute("aria-label", key);
  box.append(paint, input);
  display.after(box);
  return input;
}

/** Where a piece of a text starts and ends. */
type TextSpan = readonly [start: number, end: number];

/**
 * The field takes the display's place, scrolled alike, with the text selected
 * that was, or the caret where it was pressed.
 */
function showCodeField(
  display: HTMLElement,
  input: HTMLTextAreaElement,
  selected: TextSpan,
): void {
  const box = input.parentElement!;
  const { scrollTop } = display;
  display.hidden = true;
  input.hidden = false;
  box.scrollTop = scrollTop;
  focusInput(input, "start");
  input.setSelectionRange(...selected);
}

/** How many characters of the element's text come before the point. */
function pressedOffset(element: HTMLElement, x: number, y: number): number {
  const at = element.ownerDocument.caretRangeFromPoint?.(x, y);
  return at && element.contains(at.startContainer)
    ? textOffset(element, at.startContainer, at.startOffset)
    : 0;
}

/** What is selected of the element's text; a drag can end outside it. */
function selectedSpan(element: HTMLElement): TextSpan | undefined {
  const selection = element.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed) {
    return undefined;
  }
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(element)) {
    return undefined;
  }
  const { startContainer, startOffset, endContainer, endOffset } = range;
  return [
    element.contains(startContainer)
      ? textOffset(element, startContainer, startOffset)
      : 0,
    element.contains(endContainer)
      ? textOffset(element, endContainer, endOffset)
      : (element.textContent ?? "").length,
  ];
}

function textOffset(element: HTMLElement, node: Node, offset: number): number {
  const before = element.ownerDocument.createRange();
  before.selectNodeContents(element);
  before.setEnd(node, offset);
  return before.toString().length;
}

function bindCheckboxes(
  container: HTMLElement,
  source: string,
  context: PropertyContext,
): void {
  container
    .querySelector(":scope > .properties")
    ?.querySelectorAll<HTMLInputElement>("input[data-property]")
    .forEach((checkbox) => {
      if (bound.has(checkbox)) {
        return;
      }
      bound.add(checkbox);
      checkbox.disabled = context.propertyEditor?.source !== context.source;
      checkbox.addEventListener("click", (event) => {
        event.stopPropagation();
        if (
          !checkbox.disabled &&
          !context.propertyEditor?.set(
            frontmatter(context.propertyEditor.currentSource?.() ?? source)
              ?.raw ?? "",
            checkbox.dataset.property!,
            checkbox.checked,
          )
        ) {
          checkbox.checked = !checkbox.checked;
        }
      });
      checkbox.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== "Escape") {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        checkbox.closest<HTMLElement>("[data-property-row]")?.focus();
      });
    });
}

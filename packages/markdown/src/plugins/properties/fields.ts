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
  let pressed = 0;
  function open() {
    if (display.hidden) {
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
    showCodeField(display, input, asJson ? pressed : 0);
    pressed = 0;
  }
  // Focus opens the editor in the display's place, which would end the drag.
  display.addEventListener("mousedown", (event) => {
    if (isScrollbarPress(event, display)) {
      event.preventDefault();
    } else {
      // Read before the focus this press brings hides the display.
      pressed = textOffset(display, event.clientX, event.clientY);
    }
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

/** The field takes the display's place, scrolled alike, caret where pressed. */
function showCodeField(
  display: HTMLElement,
  input: HTMLTextAreaElement,
  caret: number,
): void {
  const box = input.parentElement!;
  const { scrollTop } = display;
  display.hidden = true;
  input.hidden = false;
  box.scrollTop = scrollTop;
  focusInput(input, "start");
  input.setSelectionRange(caret, caret);
}

/** How many characters of the element's text come before the point. */
function textOffset(element: HTMLElement, x: number, y: number): number {
  const at = element.ownerDocument.caretRangeFromPoint?.(x, y);
  if (!at || !element.contains(at.startContainer)) {
    return 0;
  }
  const before = element.ownerDocument.createRange();
  before.selectNodeContents(element);
  before.setEnd(at.startContainer, at.startOffset);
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

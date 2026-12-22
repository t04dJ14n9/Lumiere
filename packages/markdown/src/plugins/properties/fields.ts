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
import { isScrollbarPress } from "./row-click";

const bound = new WeakSet<HTMLElement>();

export function bindPropertyFields(
  container: HTMLElement,
  source: string,
  context: PropertyContext,
): void {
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
        if (editor) {
          bindJsonDisplay(input, container, source, editor);
        }
        return;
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

function bindJsonDisplay(
  display: HTMLElement,
  container: HTMLElement,
  source: string,
  editor: PropertyEditor,
): void {
  let input: HTMLTextAreaElement | undefined;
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
      input = display.ownerDocument.createElement("textarea");
      input.className = "metadata-input-longtext metadata-input-yaml";
      input.tabIndex = -1;
      input.dataset.propertyInput = key;
      input.setAttribute("aria-label", key);
      display.after(input);
      bound.add(input);
      new PropertyField({ container, input, source, editor, baseline });
    }
    input.dataset.propertyKind = asJson ? "json" : "yaml";
    input.value = text;
    input.rows = Math.min(12, Math.max(3, text.split("\n").length));
    display.hidden = true;
    input.hidden = false;
    focusInput(input, "start");
  }
  // Focus opens the editor in the display's place, which would end the drag.
  display.addEventListener("mousedown", (event) => {
    if (isScrollbarPress(event, display)) {
      event.preventDefault();
    }
  });
  display.addEventListener("focus", open);
  display.addEventListener("click", open);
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
    });
}

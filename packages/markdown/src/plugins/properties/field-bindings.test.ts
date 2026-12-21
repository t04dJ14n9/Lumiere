import test from "node:test";
import assert from "node:assert/strict";
import { withSheetWindow } from "../../../test/support/sheet-window";
import { propertyChanges } from "../../markdown/properties";
import { renderProperties } from "./sheet-html";
import { sanitize } from "./sanitize";
import {
  PropertyElement,
  PropertyNativeInput,
  PropertyTextarea,
  installPropertyDOM,
} from "../../../test/support/property-dom";
import { bindPropertyFields } from "./fields";
import { bindPropertyLists } from "./lists";

for (const source of ["current", "embedded-note"]) {
  test(`property fields only enable editing for the owning ${source} source`, (t) => {
    const document = installPropertyDOM(t);
    const container = new PropertyElement(document);
    const panel = new PropertyElement(document);
    const checkbox = new PropertyNativeInput(document);
    checkbox.dataset.property = "done";
    const text = new PropertyElement(document);
    text.dataset = { propertyInput: "title", propertyKind: "text" };
    const number = new PropertyNativeInput(document);
    number.dataset = { propertyInput: "count", propertyKind: "number" };
    const date = new PropertyNativeInput(document);
    date.dataset = { propertyInput: "due", propertyKind: "date" };
    const yaml = new PropertyTextarea(document);
    yaml.dataset = { propertyInput: "decision_conf", propertyKind: "yaml" };
    const fields = [text, number, date, yaml];
    container.find = () => panel;
    panel.findAll = (selector) =>
      selector === "input[data-property]" ? [checkbox] : fields;
    bindPropertyFields(
      container as unknown as HTMLElement,
      "---\ntitle: Hello\n---\n",
      {
        source,
        copy: () => {},
        openMenu: () => () => {},
        propertyEditor: { source: "current", set: () => true },
      },
    );
    assert.equal(text.contentEditable, String(source === "current"));
    for (const field of [checkbox, number, date, yaml]) {
      assert.equal(field.disabled, source !== "current");
    }
  });

  test(`list bindings only expose the trailing editor for the owning ${source} source`, (t) => {
    const document = installPropertyDOM(t);
    const container = new PropertyElement(document);
    const list = new PropertyElement(document);
    list.dataset.propertyList = "tags";
    const add = new PropertyElement(document);
    list.find = () => add;
    container.findAll = () => [list];
    const close = bindPropertyLists(
      container as unknown as HTMLElement,
      "---\ntags: []\n---\n",
      {
        source,
        copy: () => {},
        openMenu: () => () => {},
        propertyEditor: { source: "current", set: () => true },
      },
    );
    assert.equal(add.hidden, source !== "current");
    close();
  });
}

test("JSON opens on demand, cancels with Escape and commits on blur", () => {
  withSheetWindow((window) => {
    const source = "---\nsources: [{id: a}, {id: b}]\n---\n";
    const container = document.body;
    container.innerHTML = sanitize(renderProperties(source));
    let result = source;
    bindPropertyFields(container, source, {
      source: "current",
      copy() {},
      openMenu: () => () => {},
      propertyEditor: {
        source: "current",
        set: (_, key, value, yaml) => {
          const changes = propertyChanges(source, {
            type: "set",
            key,
            value,
            yaml,
          });
          assert.ok(changes);
          const change = changes[0]!;
          result =
            source.slice(0, change.from) +
            change.insert +
            source.slice(change.to);
          return true;
        },
      },
    });
    const display = container.querySelector<HTMLElement>(".mod-unknown")!;
    assert.equal(container.querySelector("textarea"), null);
    display.focus();
    const field = container.querySelector("textarea")!;
    assert.equal(document.activeElement, field);
    assert.equal(field.rows, 8);
    assert.equal(
      field.value,
      JSON.stringify([{ id: "a" }, { id: "b" }], null, 2),
    );
    field.value = "{";
    field.dispatchEvent(new window.Event("input"));
    field.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    assert.equal(result, source);
    assert.equal(display.hidden, false);
    field.blur();
    display.click();
    assert.equal(field.value, display.textContent);
    field.value = '[{"id":"a"},{"id":"c"}]';
    field.dispatchEvent(new window.Event("input"));
    field.blur();
    assert.equal(result, "---\nsources:\n  - id: a\n  - id: c\n---\n");
  });
});

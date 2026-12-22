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

function bindJsonProperty(source: string) {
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
  assert.ok(container.querySelector('[data-property-type="json"]'));
  assert.ok(container.querySelector('[data-property-type][title="JSON"]'));
  return { display, result: () => result };
}

test("JSON opens on demand, cancels with Escape and commits on blur", () => {
  withSheetWindow((window) => {
    const source = "---\nsources: [{id: a}, {id: b}]\n---\n";
    const { display, result } = bindJsonProperty(source);
    display.focus();
    const field = document.querySelector("textarea")!;
    assert.equal(document.activeElement, field);
    assert.equal(field.dataset.propertyKind, "json");
    assert.equal(field.rows, 8);
    assert.equal(
      field.value,
      JSON.stringify([{ id: "a" }, { id: "b" }], null, 2),
    );
    field.value = "{";
    field.dispatchEvent(new window.Event("input"));
    field.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    assert.equal(result(), source);
    assert.equal(display.hidden, false);
    field.blur();
    display.click();
    assert.equal(field.value, display.textContent);
    field.value = '[{"id":"a"},{"id":"c"}]';
    field.dispatchEvent(new window.Event("input"));
    field.blur();
    assert.equal(result(), "---\nsources:\n  - id: a\n  - id: c\n---\n");
  });
});

test("pressing the scrollbar of a long JSON value does not open its editor", () => {
  withSheetWindow((window) => {
    const { display } = bindJsonProperty("---\nsources: [{id: a}]\n---\n");
    Object.defineProperties(display, {
      clientWidth: { value: 200 },
      clientHeight: { value: 140 },
      scrollHeight: { value: 900 },
    });
    const press = (offsetX: number) => {
      const event = new window.MouseEvent("mousedown", { cancelable: true });
      Object.defineProperty(event, "offsetX", { value: offsetX });
      return display.dispatchEvent(event);
    };
    assert.equal(press(205), false, "the scrollbar takes no focus");
    assert.equal(press(50), true, "the text does");
  });
});

test("editing a sibling in YAML keeps the exact integer from the source", () => {
  withSheetWindow((window) => {
    const source = "---\nmeta:\n  serial: 9007199254740993\n  by: old\n---\n";
    const { display, result } = bindJsonProperty(source);
    assert.equal(
      display.textContent,
      JSON.stringify({ serial: 9007199254740992, by: "old" }, null, 2),
    );
    display.click();
    const field = document.querySelector("textarea")!;
    assert.equal(field.dataset.propertyKind, "yaml");
    assert.equal(field.value, "serial: 9007199254740993\nby: old\n");
    field.value = field.value.replace("old", "new");
    field.dispatchEvent(new window.Event("input"));
    field.blur();
    assert.equal(result(), source.replace("old", "new"));
  });
});

test("deleting a source in YAML keeps the remaining comment with its entry", () => {
  withSheetWindow((window) => {
    const source =
      "---\nsources:\n  - id: a # first\n  - id: b # second\n---\n";
    const { display, result } = bindJsonProperty(source);
    assert.equal(
      display.textContent,
      JSON.stringify([{ id: "a" }, { id: "b" }], null, 2),
    );
    display.click();
    const field = document.querySelector("textarea")!;
    assert.equal(field.dataset.propertyKind, "yaml");
    assert.equal(field.value, "- id: a # first\n- id: b # second\n");
    field.value = field.value.replace("- id: a # first\n", "");
    field.dispatchEvent(new window.Event("input"));
    field.blur();
    assert.equal(result(), source.replace("  - id: a # first\n", ""));
  });
});

for (const value of [
  "{at: !!timestamp 2026-11-04T10:11:12+08:00}",
  "{2: second, 1: first}",
  "{n: 9007199254740992}",
  "{n: 1e3}",
  "{n: 0o10}",
  "{n: 0xff}",
  "&a {by: old}",
  "[&a {id: first}, *a]",
  "&a # generated\n  # leading\n  by: old\n",
]) {
  test(`JSON opens the original YAML for ${value.trimEnd()}`, () => {
    withSheetWindow(() => {
      const { display } = bindJsonProperty(
        `---\nmeta: ${value.trimEnd()}\n---\n`,
      );
      display.click();
      const field = document.querySelector("textarea")!;
      assert.equal(field.dataset.propertyKind, "yaml");
      assert.equal(field.value, value);
    });
  });
}

for (const body of [
  "meta: # header\n  by: old",
  "meta:\n  by: old\n  # keep\n  id: a",
]) {
  test(`a comment in ${body} selects YAML editing`, () => {
    withSheetWindow(() => {
      const { display } = bindJsonProperty(`---\n${body}\n---\n`);
      display.click();
      assert.equal(
        document.querySelector("textarea")!.dataset.propertyKind,
        "yaml",
      );
    });
  });
}

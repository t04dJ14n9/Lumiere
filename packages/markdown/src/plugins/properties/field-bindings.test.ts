import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withSheetWindow } from "../../../test/support/sheet-window";
import { frontmatter, propertyChanges } from "../../markdown/properties";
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
import { bindRowName } from "./row-name";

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
      currentSource: () => result,
      set: (expectedRaw, key, value, yaml) => {
        if (expectedRaw !== frontmatter(result)?.raw) {
          return false;
        }
        const changes = propertyChanges(result, {
          type: "set",
          key,
          value,
          yaml,
        });
        assert.ok(changes);
        const change = changes[0]!;
        result =
          result.slice(0, change.from) +
          change.insert +
          result.slice(change.to);
        return true;
      },
    },
  });
  const display = container.querySelector<HTMLElement>(".mod-unknown")!;
  assert.equal(container.querySelector("textarea"), null);
  assert.ok(container.querySelector('[data-property-type="json"]'));
  assert.ok(container.querySelector('[data-property-type][title="JSON"]'));
  return {
    display,
    result: () => result,
    rewrite: (from: string, to: string) => {
      result = result.replace(from, to);
    },
  };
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

test("a refused JSON draft says where it is wrong, and follows the typing from then on", () => {
  withSheetWindow((window) => {
    const { display } = bindJsonProperty("---\nsources: [{id: a}]\n---\n");
    display.focus();
    const field = document.querySelector("textarea")!;
    const problem = () =>
      document.querySelector(".property-code-problem")?.textContent ?? "";
    const type = (text: string) => {
      field.value = text;
      field.dispatchEvent(new window.Event("input"));
    };
    type("[\n  bad\n]");
    assert.equal(problem(), "", "nothing while the draft is being typed");
    field.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Enter", ctrlKey: true }),
    );
    assert.match(problem(), /^Line 2, column 3: /);
    assert.equal(field.getAttribute("aria-invalid"), "true");
    const note = document.getElementById(
      field.getAttribute("aria-describedby")!,
    )!;
    assert.equal(note.getAttribute("role"), "alert", "the refusal is said");
    assert.equal(field.selectionStart, field.value.indexOf("bad"));
    type("[\n  1,\n  worse\n]");
    assert.match(problem(), /^Line 3, column 3: /);
    assert.equal(note.hasAttribute("role"), false, "each key is not");
    type("[1]");
    assert.equal(problem(), "");
    assert.equal(field.hasAttribute("aria-invalid"), false);
    assert.equal(field.hasAttribute("aria-describedby"), false);
    assert.equal(
      document.querySelector("[data-property-invalid]"),
      null,
      "the box loses its mark with the reason",
    );
  });
});

for (const { changed, from, to, isSaved } of [
  { changed: "another property", from: "Old", to: "New", isSaved: true },
  {
    changed: "the property itself",
    from: "id: a",
    to: "id: z",
    isSaved: false,
  },
]) {
  test(`a refused JSON draft, mended after ${changed} changed, is ${isSaved ? "saved" : "refused again"}`, () => {
    withSheetWindow((window) => {
      const { display, result, rewrite } = bindJsonProperty(
        "---\nsources: [{id: a}]\ntitle: Old\n---\n",
      );
      display.focus();
      const field = document.querySelector("textarea")!;
      const commit = (text: string) => {
        field.focus();
        field.value = text;
        field.dispatchEvent(new window.Event("input"));
        field.blur();
      };
      commit("[1,]");
      rewrite(from, to);
      const changedNote = result();
      commit("[1]");
      assert.equal(
        result(),
        isSaved ? "---\nsources:\n  - 1\ntitle: New\n---\n" : changedNote,
      );
      assert.equal(
        document.querySelector(".property-code-problem")?.textContent,
        isSaved ? undefined : "The property changed. Reopen it and try again.",
      );
    });
  });
}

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

test("dragging over a JSON value opens its editor with the same text selected", () => {
  withSheetWindow((window) => {
    const { display } = bindJsonProperty('---\nsources: [{id: "one"}]\n---\n');
    const text = display.textContent ?? "";
    const mouse = (type: string) =>
      display.dispatchEvent(
        new window.MouseEvent(type, { bubbles: true, cancelable: true }),
      );
    /** The text node that holds the character at `at`, and where in it. */
    const nodeAt = (at: number): [Node, number] => {
      const nodes = document.createTreeWalker(display, 4);
      while (nodes.nextNode()) {
        const { length } = nodes.currentNode as Text;
        if (at <= length) {
          return [nodes.currentNode, at];
        }
        at -= length;
      }
      throw new Error("past the text");
    };
    const drag = (from: number, to: number) => {
      mouse("mousedown");
      display.focus();
      // The editor in its place would end the drag.
      assert.equal(display.hidden, false);
      document.getSelection()!.setBaseAndExtent(...nodeAt(from), ...nodeAt(to));
      mouse("mouseup");
      mouse("click");
      const field = document.querySelector("textarea")!;
      assert.equal(document.activeElement, field);
      const { selectionStart, selectionEnd } = field;
      field.blur();
      return field.value.slice(selectionStart, selectionEnd);
    };
    const at = text.indexOf("one");
    assert.equal(drag(at, at + 3), "one");
    // From right to left too, and a plain press selects nothing.
    assert.equal(drag(at + 3, at), "one");
    assert.equal(drag(at, at), "");
  });
});

test("selected JSON is read above the selection's colour, whatever the theme's", () => {
  const css = readFileSync(
    new URL("./properties.css", import.meta.url),
    "utf8",
  );
  const rule = /\n\.property-code-paint \{([^}]*)\}/.exec(css)?.[1] ?? "";
  // The coloured text lies over the textarea, whose selection may be opaque.
  assert.match(rule, /z-index: 1;/);
  assert.match(rule, /pointer-events: none;/);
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

for (const key of ["Enter", "Escape"]) {
  test(`${key} on a property checkbox returns focus to its row without toggling`, () => {
    withSheetWindow((window) => {
      const source = "---\ndone: false\n---\n";
      const container = document.body;
      container.innerHTML = sanitize(renderProperties(source));
      let writes = 0;
      bindPropertyFields(container, source, {
        source: "current",
        copy() {},
        openMenu: () => () => {},
        propertyEditor: {
          source: "current",
          set: () => {
            writes++;
            return true;
          },
        },
      });
      const box = container.querySelector<HTMLInputElement>(
        'input[type="checkbox"]',
      )!;
      box.focus();
      const press = new window.KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      });
      box.dispatchEvent(press);
      assert.equal(press.defaultPrevented, true);
      assert.equal(
        document.activeElement,
        container.querySelector('[data-property-row="done"]'),
      );
      assert.equal(writes, 0);
    });
  });
}

test("invalid properties offer Show source, which opens the text editor", () => {
  withSheetWindow(() => {
    const source = "---\ntitle: [unclosed\n---\nbody";
    const container = document.body;
    container.innerHTML = sanitize(renderProperties(source));
    const actions: string[] = [];
    bindPropertyFields(container, source, {
      source: "current",
      copy() {},
      openMenu: () => () => {},
      propertyEditor: {
        source: "current",
        set: () => false,
        action: (action) => actions.push(action),
      },
    });
    const button = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Show source",
    )!;
    button.click();
    assert.deepEqual(actions, ["toggleTextEditor"]);
  });
});

for (const { field, selector } of [
  { field: "a text value", selector: '[data-property-input="title"]' },
  { field: "a number", selector: '[data-property-input="count"]' },
  { field: "a list's new item", selector: "[data-property-list-input]" },
  { field: "a property name", selector: '[data-property-name="title"]' },
]) {
  test(`Escape in ${field} returns focus to the property row, not the body`, () => {
    withSheetWindow((window) => {
      const source = "---\ntitle: a\ncount: 1\nitems: [x]\n---\n";
      const container = document.body;
      container.innerHTML = sanitize(renderProperties(source));
      let leftForBody = 0;
      const propertyEditor = {
        source: "current",
        set: () => true,
        focusBody: () => leftForBody++,
      };
      const context = {
        source: "current",
        copy() {},
        openMenu: () => () => {},
        propertyEditor,
      };
      bindPropertyFields(container, source, context);
      bindPropertyLists(container, source, context);
      const row = container.querySelector<HTMLElement>(
        '[data-property-row="title"]',
      )!;
      bindRowName(row, "title", propertyEditor, {
        apply: () => true,
        current: () => frontmatter(source),
      });
      const input = container.querySelector<HTMLElement>(selector)!;
      input.focus();
      input.dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      assert.equal(
        document.activeElement,
        input.closest("[data-property-row]"),
      );
      assert.equal(leftForBody, 0);
    });
  });
}

/** Type `text` as a new item of `key`, or over its second item, and press Enter. */
function enterItem(key: string, text: string, over?: "second") {
  let written: unknown;
  withSheetWindow((window) => {
    Object.assign(globalThis, { CSS: { escape: (name: string) => name } });
    const source = `---\n${key}: [a, b]\n---\n`;
    const container = document.body;
    container.innerHTML = sanitize(renderProperties(source));
    bindPropertyLists(container, source, {
      source: "current",
      copy() {},
      openMenu: () => () => {},
      propertyEditor: {
        source: "current",
        set: (_header, _key, value) => {
          written = value;
          return true;
        },
      },
    });
    const press = (target: HTMLElement) =>
      target.dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    let input: HTMLElement;
    if (over) {
      press(container.querySelector<HTMLElement>('[data-property-chip="1"]')!);
      input = container.querySelector("[data-property-chip-edit]")!;
      (input as HTMLInputElement).value = text;
    } else {
      input = container.querySelector("[data-property-list-input]")!;
      input.textContent = text;
    }
    press(input);
  });
  Reflect.deleteProperty(globalThis, "CSS");
  return written;
}

test("a plain list takes an item it already holds, added or edited", () => {
  assert.deepEqual(enterItem("items", "a"), ["a", "b", "a"]);
  assert.deepEqual(enterItem("cssclasses", "a"), ["a", "b", "a"]);
  assert.deepEqual(enterItem("items", "a", "second"), ["a", "a"]);
});

test("tags and aliases still refuse an item they already hold", () => {
  for (const key of ["tags", "aliases", "Tags"]) {
    assert.equal(enterItem(key, "a"), undefined, key);
    assert.equal(enterItem(key, "a", "second"), undefined, key);
  }
});

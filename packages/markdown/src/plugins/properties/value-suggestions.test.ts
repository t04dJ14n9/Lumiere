import test from "node:test";
import assert from "node:assert/strict";
import {
  PropertyElement,
  installPropertyDOM,
  propertyKey,
} from "../../../test/support/property-dom";
import { PropertyField } from "./field-draft";
import { bindPropertyLists } from "./lists";
import { vaultPropertyValues } from "./property-names";
import { matchingValues, propertyValueLookup } from "./value-choices";
import type { ValueChoice } from "./value-suggestions";
import { frontmatter, propertyChanges } from "../../markdown/properties";
import type { PropertyValue } from "../../markdown/properties";

const settle = () => new Promise((resolve) => setImmediate(resolve));
const sources = {
  values: async () => ["doing", "done", "done later"],
  tags: async () => ["area", "area/home", "work"],
  links: async (): Promise<ValueChoice[]> => [],
};

function editorOver(source: string, from = sources) {
  const state = { source, writes: 0 };
  return {
    state,
    editor: {
      source: "current",
      currentSource: () => state.source,
      valueLookup: (key: string, present: readonly string[]) =>
        propertyValueLookup(from, key, present),
      set: (_header: string, key: string, value: PropertyValue) => {
        state.writes++;
        state.source = propertyChanges(state.source, {
          type: "set",
          key,
          value,
        })!.reduceRight(
          (text, change) =>
            text.slice(0, change.from) + change.insert + text.slice(change.to),
          state.source,
        );
        return true;
      },
    },
  };
}

function textField(
  t: test.TestContext,
  value: string,
  links: (typeof sources)["links"] = sources.links,
) {
  const document = installPropertyDOM(t);
  const row = new PropertyElement(document);
  const container = new PropertyElement(document);
  container.find = () => row;
  const field = new PropertyElement(document);
  row.append(field);
  field.nearest = (selector) =>
    selector === "[data-property-row]" ? row : null;
  field.dataset = { propertyInput: "status", propertyKind: "text" };
  field.textContent = value;
  const { state, editor } = editorOver(`---\nstatus: ${value}\n---\n`, {
    ...sources,
    links,
  });
  new PropertyField({
    container: container as unknown as HTMLElement,
    input: field as unknown as HTMLElement,
    source: state.source,
    editor,
  });
  const type = async (text: string) => {
    field.textContent = text;
    field.dispatchEvent(new Event("input"));
    await settle();
  };
  const popup = () => row.children.find((child) => child !== field);
  return { document, row, field, state, type, popup };
}

function options(popup: PropertyElement | undefined): string[] {
  return popup?.children.map((option) => option.textContent) ?? [];
}

test("a Text field offers the property's values on focus and Enter takes the highlighted one", async (t) => {
  const { document, row, field, state, type, popup } = textField(t, "new");
  assert.equal(popup(), undefined, "nothing is made before the first focus");
  field.focus();
  field.dispatchEvent(new Event("focus"));
  await type("don");
  assert.equal(popup()?.hidden, false);
  assert.deepEqual(options(popup()), ["done", "done later"]);
  field.dispatchEvent(propertyKey("ArrowDown"));
  field.dispatchEvent(propertyKey("Enter"));
  assert.equal(frontmatter(state.source)?.values?.status, "done later");
  assert.equal(document.activeElement, row);
  assert.equal(popup()?.hidden, true);
});

test("Escape closes a Text field's list first and leaves the field on the second press", async (t) => {
  const { document, row, field, state, type, popup } = textField(t, "new");
  field.focus();
  field.dispatchEvent(new Event("focus"));
  await type("do");
  field.dispatchEvent(propertyKey("Escape"));
  assert.equal(popup()?.hidden, true);
  assert.equal(field.textContent, "do");
  assert.equal(document.activeElement, field);
  field.dispatchEvent(propertyKey("Escape"));
  assert.equal(field.textContent, "new");
  assert.equal(document.activeElement, row);
  assert.equal(state.writes, 0);
});

test("Enter or Tab on the field's own value writes nothing", async (t) => {
  for (const key of ["Enter", "Tab"]) {
    const { field, state } = textField(t, "done");
    field.focus();
    field.dispatchEvent(new Event("focus"));
    await settle();
    field.dispatchEvent(propertyKey(key));
    assert.equal(state.writes, 0, key);
  }
});

test("Shift+Enter, and Enter on a focused field nobody typed in, keep the field's own text", async (t) => {
  const { field, state, type } = textField(t, "do");
  field.focus();
  field.dispatchEvent(new Event("focus"));
  await settle();
  field.dispatchEvent(propertyKey("Enter"));
  assert.equal(state.writes, 0);
  field.focus();
  field.dispatchEvent(new Event("focus"));
  await type("don");
  field.dispatchEvent(propertyKey("Enter", { shiftKey: true }));
  assert.equal(frontmatter(state.source)?.values?.status, "don");
});

function listField(t: test.TestContext, key: string, items: string[]) {
  const document = installPropertyDOM(t);
  const container = new PropertyElement(document);
  const list = new PropertyElement(document);
  const add = new PropertyElement(document);
  list.append(add);
  list.dataset = { propertyList: key };
  list.find = (selector) =>
    selector === "[data-property-list-input]" ? add : null;
  container.findAll = () => [list];
  add.nearest = () => null;
  add.textContent = "";
  const { state, editor } = editorOver(
    `---\n${key}: [${items.join(", ")}]\n---\n`,
  );
  bindPropertyLists(container as unknown as HTMLElement, state.source, {
    source: "current",
    copy: () => {},
    openMenu: () => () => {},
    propertyEditor: editor,
  });
  const popup = () => add.children[0] ?? list.children.find((c) => c !== add);
  const open = async (text: string) => {
    add.focus();
    add.dispatchEvent(new Event("focus"));
    add.textContent = text;
    add.dispatchEvent(new Event("input"));
    await settle();
  };
  return { add, state, open, popup };
}

test("a List field offers the values it does not hold, and Enter adds one", async (t) => {
  const { add, state, open, popup } = listField(t, "status", ["done"]);
  await open("do");
  assert.deepEqual(options(popup()), ["doing", "done later"]);
  add.dispatchEvent(propertyKey("Enter"));
  assert.deepEqual(frontmatter(state.source)?.values?.status, [
    "done",
    "doing",
  ]);
});

test("in Tags, Tab completes the tag and Enter then adds it", async (t) => {
  const { add, state, open, popup } = listField(t, "tags", ["work"]);
  await open("#are");
  assert.deepEqual(options(popup()), ["area", "area/home"]);
  add.dispatchEvent(propertyKey("ArrowDown"));
  add.dispatchEvent(propertyKey("Tab"));
  assert.equal(add.textContent, "area/home");
  assert.equal(state.writes, 0);
  add.dispatchEvent(propertyKey("Enter"));
  assert.deepEqual(frontmatter(state.source)?.values?.tags, [
    "work",
    "area/home",
  ]);
});

test("Tab on a link keeps the list open, so that Enter closes the brackets", async (t) => {
  const { field, state, type } = textField(t, "new", async () => [
    {
      label: "Other note",
      text: "[[Other note]]",
      completion: { text: "[[Other note", caret: 12 },
    },
  ]);
  field.focus();
  field.dispatchEvent(new Event("focus"));
  await type("[[Oth");
  for (const press of [1, 2]) {
    field.dispatchEvent(propertyKey("Tab"));
    await settle();
    assert.equal(field.textContent, "[[Other note", `Tab ${press}`);
  }
  assert.equal(state.writes, 0);
  field.dispatchEvent(propertyKey("Enter"));
  assert.equal(frontmatter(state.source)?.values?.status, "[[Other note]]");
});

test("values are the texts other notes have under exactly that key", () => {
  assert.deepEqual(
    vaultPropertyValues(
      [
        { status: "v10" },
        { status: ["v9", "进行中", "", 3, { a: 1 }] },
        { Status: "other case", done: "x" },
        undefined,
      ],
      "status",
    ),
    ["v9", "v10", "进行中"],
  );
});

test("the exact value comes first, then those starting with what is typed", () => {
  assert.deepEqual(
    matchingValues(["abandoned", "Done later", "done", "undone"], "done"),
    ["done", "Done later", "abandoned", "undone"],
  );
});

test("[[ asks for links, and nothing is highlighted until a name is typed", async () => {
  const asked: [string, number][] = [];
  const lookup = propertyValueLookup(
    {
      ...sources,
      links: async (text, caret) => {
        asked.push([text, caret]);
        return [{ label: "Note", text: "[[Note]]" }];
      },
    },
    "up",
    [],
  );
  assert.equal((await lookup("[[", 2)).selected, -1);
  assert.equal((await lookup("[[No", 4)).selected, 0);
  assert.deepEqual(asked, [
    ["[[", 2],
    ["[[No", 4],
  ]);
});

test("typing highlights the first row only once the text names a target", async () => {
  const lookup = propertyValueLookup(sources, "status", []);
  const highlighted = async (text: string) =>
    (await lookup(text, text.length)).selected;
  for (const text of ["", "#", "#draft", "[[", "[[^", "[[^block"]) {
    assert.equal(await highlighted(text), -1, JSON.stringify(text));
  }
  for (const text of ["al", "C#", "[", "[[Al", "[[#", "[[Al^"]) {
    assert.equal(await highlighted(text), 0, JSON.stringify(text));
  }
});

test("with nothing highlighted Enter keeps the typed text, and arrows still reach a row", async (t) => {
  const links = async (): Promise<ValueChoice[]> => [
    { label: "Note", text: "[[Note]]" },
  ];
  for (const [keys, saved] of [
    [["Enter"], "[[^abc"],
    [["ArrowDown", "Enter"], "[[Note]]"],
  ] as const) {
    const { field, state, type } = textField(t, "new", links);
    field.focus();
    field.dispatchEvent(new Event("focus"));
    await type("[[^abc");
    for (const key of keys) {
      field.dispatchEvent(propertyKey(key));
    }
    assert.equal(frontmatter(state.source)?.values?.status, saved);
  }
});

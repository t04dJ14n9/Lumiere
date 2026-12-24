import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { documentTree } from "./document-tree";
import { inlineDecorations } from "./inline";

function decorate(doc: string, anchor: number) {
  const state = EditorState.create({
    doc,
    selection: { anchor },
    extensions: [documentTree],
  });
  const marks: string[] = [];
  const hidden: string[] = [];
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, to, value) => {
      const cls = String(value.spec.class ?? "");
      if (cls.startsWith("md-html")) {
        marks.push(`${cls}:${doc.slice(from, to)}`);
      }
      if (!value.spec.class && !value.spec.widget && value.point) {
        hidden.push(doc.slice(from, to));
      }
    },
  );
  return { marks, hidden };
}

const doc =
  "Press <kbd>Ctrl</kbd> and <u>under</u>, not <div>block</div>.\n\nend";

test("kbd and u pairs draw their content styled and hide the tags off the caret", () => {
  const { marks, hidden } = decorate(doc, doc.length);
  assert.deepEqual(marks, [
    "md-html md-html-kbd:Ctrl",
    "md-html md-html-u:under",
  ]);
  assert.deepEqual(hidden, ["<kbd>", "</kbd>", "<u>", "</u>"]);
});

test("the caret inside a pair reveals its tags", () => {
  const { hidden } = decorate(doc, doc.indexOf("Ctrl") + 1);
  assert.deepEqual(hidden, ["<u>", "</u>"]);
});

test("openers with inert attributes still style content and hide both tags", () => {
  const attributed =
    'Press <kbd data-key="c">Ctrl</kbd> and <span style="color:red">hot</span>.';
  const { marks, hidden } = decorate(attributed, attributed.length);
  assert.deepEqual(marks, [
    "md-html md-html-kbd:Ctrl",
    "md-html md-html-span:hot",
  ]);
  assert.deepEqual(hidden, [
    '<kbd data-key="c">',
    "</kbd>",
    '<span style="color:red">',
    "</span>",
  ]);
});

test("self-closing and block tags take no in-place styling", () => {
  const doc = 'Break <br/> here and <div class="x">no</div>.';
  const { marks, hidden } = decorate(doc, doc.length);
  assert.deepEqual(marks, []);
  assert.deepEqual(hidden, []);
});

test("a data-attribute mark pair hides its tags off the caret", () => {
  const doc = "Hi <mark data-x>there</mark>.";
  const { marks, hidden } = decorate(doc, doc.length);
  assert.deepEqual(marks, ["md-html md-html-mark:there"]);
  assert.deepEqual(hidden, ["<mark data-x>", "</mark>"]);
});

function styles(doc: string): string[] {
  const state = EditorState.create({ doc, extensions: [documentTree] });
  const found: string[] = [];
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, to, value) => {
      if (String(value.spec.class ?? "").startsWith("md-html")) {
        const style = value.spec.attributes?.style ?? "";
        found.push(`${doc.slice(from, to)}|${style}`);
      }
    },
  );
  return found;
}

test("a pair's content takes the text styling its opening tag asks for", () => {
  assert.deepEqual(
    styles(
      "<span style=\"color:red\">红</span> <mark style='Background-Color: #ff0;'>b</mark>\n" +
        '> - <b style="font-weight: 300; font-style: italic; text-decoration: underline wavy rgb(0, 0, 255)">c</b>\n' +
        '<span data-style="color:red" data-x=1>d</span>',
    ),
    [
      "红|color: red",
      "b|background-color: #ff0",
      "c|font-weight: 300; font-style: italic; text-decoration: underline wavy rgb(0, 0, 255)",
      "d|",
    ],
  );
});

test("<font color> colours its content, and a style wins over it", () => {
  assert.deepEqual(
    styles(
      '<font color="red">a</font> <font color=00ff00>b</font> <font color="red" style="color: blue">c</font>',
    ),
    ["a|color: red", "b|color: #00ff00", "c|color: red; color: blue"],
  );
});

// Such a tag is drawn as a sanitized object instead (html-object.test.ts).
test("no other styling passes from an opening tag to the editor's own text", () => {
  for (const style of [
    "position:fixed; inset:0; z-index:9",
    "background:url(x)",
    "background-color: url(x.png)",
    "color: u\\72l(x)",
    "display:none; color: green",
  ]) {
    assert.deepEqual(styles(`<span style="${style}">a</span>`), [], style);
  }
});

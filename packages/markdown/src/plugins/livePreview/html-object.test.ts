import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { DecorationSet } from "@codemirror/view";
import type { RenderService } from "../render/api";
import { markdownParser } from "../../markdown/dialect/parser";
import { refreshRender, renderRevision } from "./blocks";
import { documentTree } from "./document-tree";
import { inlineDecorations } from "./inline";
import { htmlRenderer } from "./inline-html";
import { multilineHtml } from "./html-multiline";
import { HtmlObject } from "./html-widget";
import { verticalBlock } from "./motion";

const render = { into: () => new Promise(() => {}) } as RenderService;

function stateOf(doc: string, anchor = doc.length) {
  return EditorState.create({
    doc,
    selection: { anchor },
    extensions: [documentTree, htmlRenderer.of(render), multilineHtml],
  });
}

/** The source each drawn object stands for, in order. */
function objectsIn(state: EditorState, set: DecorationSet): string[] {
  const found: string[] = [];
  set.between(0, state.doc.length, (from, to, value) => {
    if (value.spec.widget instanceof HtmlObject) {
      found.push(state.sliceDoc(from, to));
    }
  });
  return found;
}

function inline(state: EditorState): DecorationSet {
  return inlineDecorations(state, [{ from: 0, to: state.doc.length }]);
}

/** The objects a note draws with the caret on an empty line after it. */
function objects(doc: string): string[] {
  const state = stateOf(`${doc}\n\nend`);
  return objectsIn(state, inline(state));
}

/** The source left visible: every replaced range taken out. */
function visible(doc: string, anchor = doc.length + 2): string {
  const state = stateOf(`${doc}\n\nend`, anchor);
  const chars = state.doc.toString().split("");
  inline(state).between(0, doc.length, (from, to, value) => {
    if (value.point) {
      chars.fill("", from, to);
    }
    if (value.spec.widget) {
      chars[from] = "□";
    }
  });
  return chars.join("").slice(0, -5);
}

test("a complete element in a line is drawn as one object", () => {
  for (const element of [
    "<br>",
    "<br/>",
    "<BR />",
    '<img src="a b.png" width="20">',
    '<a href="Note.md">here</a>',
    '<abbr title="Hyper Text">HT</abbr>',
    "<ruby>漢<rt>kan</rt></ruby>",
    "<foo>hi 🧠</foo>",
    '<svg viewBox="0 0 1 1"><rect /></svg>',
    "<div>y</div>",
    "<details><summary>S</summary>d</details>",
    '<video src="a.mp4" />',
    "<q>q</q>",
    "<code>*a*</code>",
    "<hr>",
    "<wbr>",
  ]) {
    assert.deepEqual(objects(`x ${element} z`), [element], element);
  }
});

test("elements of one name nest into one object, and void elements stand alone", () => {
  assert.deepEqual(objects("x <q>a <q>b</q> c</q> z"), ["<q>a <q>b</q> c</q>"]);
  assert.deepEqual(objects("x <br></br> z"), ["<br>"]);
});

test("what CommonMark does not make an element stays as typed", () => {
  for (const source of [
    "List<String> and x<y here",
    "x <q>never closed",
    "x <q>a</cite> z",
    "x </q> z",
    "`<br>` and $<br>$ and \\<br> and <!-- <br> -->",
  ]) {
    assert.deepEqual(objects(source), [], source);
  }
  // An opening tag that is never closed changes nothing after it.
  assert.deepEqual(objects("x <String> then <q>a</q> and <br>"), [
    "<q>a</q>",
    "<br>",
  ]);
  assert.deepEqual(objects("x <q>a <String> b</q> z"), ["<q>a <String> b</q>"]);
});

test("seven names are never drawn, in any case, nor is anything inside them", () => {
  for (const name of ["script", "STYLE", "object", "WebView"]) {
    const source = `x <${name}><br> **a**</${name}> z`;
    assert.equal(visible(source), source);
  }
  // Void ones have no inside: only the tag itself stays.
  assert.deepEqual(objects("x <Link> <meta> <EMBED> z"), []);
});

test("a text tag with more than text styling is drawn as one object", () => {
  for (const element of [
    '<span title="tip">a</span>',
    '<kbd class="chord">a</kbd>',
    '<b id="x">a</b>',
    '<span style="font-size: 2em">a</span>',
    '<span style="color: red; padding: 1px">a</span>',
    '<span style="background-color: url(x.png)">a</span>',
    "<font size=5>a</font>",
    "<span/>",
  ]) {
    assert.deepEqual(objects(`x ${element} z`), [element], element);
  }
  for (const element of [
    '<span style="color: red;">a</span>',
    "<mark data-x>a</mark>",
    "<font color=00ff00>a</font>",
    '<b onclick="x()">a</b>',
  ]) {
    assert.deepEqual(objects(`x ${element} z`), [], element);
  }
});

test("an object's source is not read as Markdown, drawn or shown", () => {
  const source = 'x <q class="c">**a** [b](c) `d`</q> z';
  assert.equal(visible(source), "x □ z");
  assert.equal(visible(source, 3), source);
});

test("inside an in-place tag, elements are objects and Markdown is formatted", () => {
  assert.equal(visible("x <kbd>**a**<br></kbd> z"), "x a□ z");
});

test("a selection touching the object, or one abutting it, shows its source", () => {
  const doc = "ab <q>c</q> de";
  for (const [anchor, shown] of [
    [2, false],
    [3, true],
    [7, true],
    [11, true],
    [12, false],
  ] as const) {
    assert.equal(visible(doc, anchor) === doc, shown, `caret at ${anchor}`);
  }
  assert.equal(
    visible("<br>**a** z", 7),
    "<br>**a** z",
    "an abutting chain reveals together",
  );
});

test("an object alone on its line takes the whole line, indentation included", () => {
  assert.deepEqual(objects("p\n\n  <abbr>a</abbr>  \n\nq"), [
    "  <abbr>a</abbr>  ",
  ]);
  const state = stateOf("p\n  <q>a</q>  \nq", 0);
  assert.deepEqual(objectsIn(state, inline(state)), ["  <q>a</q>  "]);
  const touched = stateOf("p\n  <q>a</q>  \nq", 2);
  assert.deepEqual(objectsIn(touched, inline(touched)), []);
});

test("objects are drawn in headings, lists, quotes, cells, emphasis and link text", () => {
  for (const line of [
    "# t <br>",
    "- t <br>",
    "> t <br>",
    "- [ ] t <br>",
    "**t <br>** u",
    "[t <br>](u)",
  ]) {
    assert.deepEqual(objects(line), ["<br>"], line);
  }
  assert.deepEqual(objects("| a |\n| - |\n| <br> |"), ["<br>"]);
});

function multiline(state: EditorState): string[] {
  return state
    .facet(EditorView.decorations)
    .flatMap((set) => (typeof set === "function" ? [] : objectsIn(state, set)));
}

test("an element over two lines of one paragraph is one object", () => {
  let state = stateOf("a <q>one\ntwo</q> b\n\nend");
  assert.deepEqual(multiline(state), ["<q>one\ntwo</q>"]);
  assert.deepEqual(objectsIn(state, inline(state)), []);
  state = state.update({ selection: { anchor: 4 } }).state;
  assert.deepEqual(multiline(state), [], "shown at the caret");
  state = state.update({
    changes: { from: 0, insert: "new\n\n" },
    selection: { anchor: 0 },
  }).state;
  assert.deepEqual(multiline(state), ["<q>one\ntwo</q>"], "kept after an edit");
  state = state.update({
    changes: {
      from: state.doc.toString().indexOf("</q>"),
      to: state.doc.length,
    },
  }).state;
  assert.deepEqual(multiline(state), [], "gone with its closing tag");
});

test("an element lies within one quote line, and within one paragraph", () => {
  for (const doc of ["> a <q>one\n> two</q>", "a <q>one\n\ntwo</q>"]) {
    const state = stateOf(`${doc}\n\nend`);
    assert.deepEqual(multiline(state), [], doc);
    assert.deepEqual(objectsIn(state, inline(state)), [], doc);
  }
});

test("CRLF text draws as LF text does", () => {
  const state = stateOf("a <q>one\r\ntwo</q><br>\r\n\r\nend", 0);
  assert.deepEqual(multiline(state), ["<q>one\ntwo</q>"]);
});

test("equal source makes an equal widget", () => {
  const widgets: HtmlObject[] = [];
  const state = stateOf("x <br> y <br>\n\nend");
  inline(state).between(0, state.doc.length, (_from, _to, value) => {
    if (value.spec.widget instanceof HtmlObject) {
      widgets.push(value.spec.widget);
    }
  });
  assert.equal(widgets.length, 2);
  assert.ok(widgets[0]!.eq(widgets[1]!));
  assert.equal(widgets[0]!.lineBreaks, 1);
});

// An object drawn before Embeds started is drawn again, as blocks are.
test("rendering that changes draws every object again", () => {
  const widgets = (state: EditorState) => {
    const found: HtmlObject[] = [];
    inline(state).between(0, state.doc.length, (_from, _to, value) => {
      if (value.spec.widget instanceof HtmlObject) {
        found.push(value.spec.widget);
      }
    });
    return found;
  };
  const before = EditorState.create({
    doc: '<img src="a.png"> x',
    selection: { anchor: 19 },
    extensions: [documentTree, renderRevision, htmlRenderer.of(render)],
  });
  const after = before.update({ effects: refreshRender.of(null) }).state;
  assert.equal(widgets(before)[0]!.eq(widgets(after)[0]!), false);
});

test("a never-drawn element over two lines keeps what is inside it", () => {
  const state = stateOf("x <object><q>a\nb</q>\n</object> y\n\nend");
  assert.deepEqual(multiline(state), []);
  assert.deepEqual(objectsIn(state, inline(state)), []);
});

test("a slash that ends an unquoted value does not close the tag", () => {
  const link = "<a href=https://example.com/a/>l</a>";
  assert.deepEqual(objects(`x ${link} z`), [link]);
});

test("Copy and Cut of text selected in an element are the browser's", () => {
  const widget = new HtmlObject(stateOf(""), {
    source: "<q>a</q>",
    element: { name: "q" },
    render,
  });
  // The event's target is where the browser's selection is: inside the object.
  for (const type of ["copy", "cut"]) {
    assert.equal(widget.ignoreEvent({ type, target: null } as Event), true);
  }
});

test("a delimiter inside an element never pairs with one outside", () => {
  for (const [source, seen] of [
    ["Ann<sup>*</sup>, Bob<sup>*</sup>", "Ann*, Bob*"],
    ["<kbd>*</kbd> or <kbd>*</kbd>", "* or *"],
    ["<sup>`</sup> a <sup>`</sup>", "` a `"],
    ["<sup>_</sup> a <sup>_</sup>", "_ a _"],
    ["<sup>~~</sup> a <sup>~~</sup>", "~~ a ~~"],
    ["<sup>==</sup> a <sup>==</sup>", "== a =="],
    ["<sup>%%</sup> a <sup>%%</sup>", "%% a %%"],
    ['<span title="t">*a</span> b* c', "□ b* c"],
    ["<span title=a>$</span>5 and <span title=b>$</span>", "□5 and □"],
    ["$5 and <kbd>$</kbd>", "$5 and $"],
    ["a* <b>b* c</b>", "a* b* c"],
  ] as const) {
    assert.equal(visible(source), seen, source);
  }
});

test("delimiters on the same side of an element still format", () => {
  for (const [source, seen] of [
    ["<kbd>*a*</kbd>", "a"],
    ["<b><i>x **y** `z`</i></b>", "x y z"],
    ["**a <u>b</u> c**", "a b c"],
    ["*<b>x</b>*", "x"],
    // A tag quoted as code is a mention, not the element's end.
    ["<i>write `</i>` to end</i>", "write </i> to end"],
  ] as const) {
    assert.equal(visible(source), seen, source);
  }
});

test("a tag inside an element is still a tag", () => {
  const names = (source: string) => {
    const found: string[] = [];
    markdownParser.parse(source).iterate({
      enter: (node) => {
        if (node.name === "Tag") {
          found.push(source.slice(node.from, node.to));
        }
      },
    });
    return found;
  };
  assert.deepEqual(names("<b>#a</b> <span>x #b</span>"), ["#a", "#b"]);
});

test("Up and Down enter a block element at the caret's column", () => {
  const doc =
    "above line one\n<my-tag>hello there</my-tag>\nbelow line three\n\n<div>y</div>";
  const at = (anchor: number, direction: -1 | 1) =>
    verticalBlock(stateOf(doc, anchor), direction);
  const element = doc.indexOf("<my-tag>");
  const below = doc.indexOf("below");
  assert.equal(at(8, 1), element + 8);
  assert.equal(at(below + 8, -1), element + 8);
  // Inline-type and unfinished-line elements keep the editor's own motion.
  for (const other of ["<abbr>a</abbr>", "x <div>y</div>"]) {
    const state = stateOf(`above\n${other}\nbelow`, 3);
    assert.equal(verticalBlock(state, 1), undefined, other);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { markdownParser } from "../../markdown/dialect";
import { metadata } from "../../markdown/metadata";
import {
  CLOSING_FENCE,
  headerParts,
} from "../../markdown/properties/header-parts";
import {
  caretPlaced,
  caretReveals,
  editorFocus,
  restoredSelection,
  setEditorFocus,
} from "../../webview/ui/editor-focus";
import {
  frontmatterBodyStart,
  keepCaretBelowHeader,
  propertyCaretGuard,
  startBodyLine,
  textBelowHeader,
} from "./caret-guard";

const start = (source: string) =>
  frontmatterBodyStart(Text.of(source.split("\n")));

test("the body starts after the closing fence line", () => {
  assert.equal(start("---\ntitle: T\n---\nBody"), 17);
  assert.equal(start("---\na: 1\n...\nBody"), 13);
  assert.equal(start("---\n---\n\nBody"), 8);
});

test("a block with nothing after it ends at the end of the note", () => {
  assert.equal(start("---\na: 1\n---"), 12);
  assert.equal(start("---\na: 1\n---\n"), 13);
});

test("an unclosed or misplaced block is not properties", () => {
  assert.equal(start("---\na: 1\nBody"), undefined);
  assert.equal(start("\n---\na: 1\n---\n"), undefined);
  assert.equal(start("Body"), undefined);
  assert.equal(start("---"), undefined);
});

test("a line is a closing fence only as the Markdown dialect reads it", () => {
  assert.equal(start("---\na: 1\n--- \t\nBody"), 15);
  assert.equal(start("---\na: 1\n... \nBody"), 14);
  // Any blank closes it, a no-break space too, as the dialect always read it.
  assert.equal(start("---\na: 1\n---\u00A0\nBody"), 14);
  assert.equal(start("---\na: 1\n...\u2028\nBody"), 14);
  for (const closing of ["--- x", "----", " ---", "-- -", "---\u00A0x"]) {
    assert.equal(start(`---\n# Visible\n${closing}\nBody`), undefined, closing);
  }
});

test("the guard, the parser and headerParts read the same closing line", () => {
  const closings = [
    "---",
    "--- ",
    "---\t",
    "...",
    "... \t",
    "---\u00A0",
    "...\u00A0",
    "---\u2028",
    "---\r# Body",
    "--- x",
    "----",
    "-- -",
    " ---",
    "\u00A0---",
  ];
  for (const closing of closings) {
    const source = ["---", "# Visible body", closing, "after"].join("\n");
    const isParsed =
      markdownParser.parse(source).topNode.firstChild?.name === "Frontmatter";
    const isGuarded = start(source) !== undefined;
    assert.deepEqual(
      [isParsed, headerParts(source) !== undefined],
      [isGuarded, isGuarded],
      JSON.stringify(closing),
    );
  }
});

test("a closing line with a no-break space ends the header at the first fence", () => {
  // A later rule does not extend it: the header is what the first fence closes.
  const source = "---\ntitle: a\n---\u00A0\n# Heading\n\nText\n\n---\nmore\n";
  const end = source.indexOf("# Heading");
  assert.equal(start(source), end);
  assert.equal(headerParts(source)?.end, end);
  assert.equal(
    markdownParser.parse(source).topNode.firstChild?.to,
    end - 1,
    "the Frontmatter node ends at the first fence",
  );
});

test("Markdown below an opener the dialect leaves as a rule can hold the caret and take typing", () => {
  const doc = "---\n# Visible\n--- x\nbody";
  assert.equal(
    markdownParser.parse(doc).topNode.getChild("Frontmatter"),
    null,
    "the dialect makes no frontmatter here",
  );
  let state = EditorState.create({
    doc,
    extensions: [propertyCaretGuard(() => true)],
  });
  state = state.update({ selection: { anchor: 6 }, userEvent: "select" }).state;
  assert.equal(state.selection.main.head, 6);
  state = state.update({
    changes: { from: 6, insert: "x" },
    userEvent: "input.type",
  }).state;
  assert.equal(state.doc.toString(), "---\n# xVisible\n--- x\nbody");
});

test("a lone CR after the fence starts the editable Markdown body", () => {
  const source = "---\naliases: [Project]\ntags: [work]\n---\r# Body\n";
  const body = source.indexOf("# Body");
  assert.equal(headerParts(source)?.end, body);
  assert.equal(start(source), body);
  const tree = markdownParser.parse(source);
  assert.equal(tree.topNode.getChild("Frontmatter")?.to, body - 1);
  assert.equal(tree.topNode.getChild("ATXHeading1")?.from, body);
  const note = metadata(source);
  assert.deepEqual(note.aliases, ["Project"]);
  assert.deepEqual(
    note.tags.map(({ tag }) => tag),
    ["work"],
  );
});

test("typing below Properties skips fence matching on a large property value", (t) => {
  const property = "---description: " + "x".repeat(8 * 1024 * 1024);
  const ordinary = "description: " + "y".repeat(4 * 1024 * 1024);
  const doc = ["---", ordinary, property, "---", "# Body"].join("\n");
  const match = t.mock.method(CLOSING_FENCE, "exec");
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [propertyCaretGuard(() => true)],
  });
  const edit = state.update({
    changes: { from: doc.length, insert: "!" },
    userEvent: "input.type",
  });
  assert.equal(edit.newDoc.length, doc.length + 1);
  assert.deepEqual(
    match.mock.calls.map((call) => call.arguments[0]?.length),
    [3],
  );
  const calls = match.mock.callCount();
  const next = edit.state.update({
    changes: { from: edit.newDoc.length, insert: "?" },
    userEvent: "input.type",
  });
  assert.equal(next.newDoc.length, doc.length + 2);
  assert.equal(match.mock.callCount(), calls);
});

test("vault metadata, the parser and the guard agree across embedded line breaks", () => {
  for (const before of ["\r", "\u2028", "\u2029", "\n"]) {
    for (const after of ["\r", "\u2028", "\u2029", "\n"]) {
      const source = `---\naliases: [Project]\ntags: [work]\n# comment${before}---${after}# Body\n\n---\n`;
      const body = source.indexOf("# Body");
      assert.equal(headerParts(source)?.end, body);
      assert.equal(start(source), body);
      const tree = markdownParser.parse(source).topNode;
      assert.equal(tree.getChild("Frontmatter")?.to, body - 1);
      assert.equal(tree.getChild("ATXHeading1")?.from, body);
      const note = metadata(source);
      assert.deepEqual(note.aliases, ["Project"]);
      assert.deepEqual(
        note.tags.map(({ tag }) => tag),
        ["work"],
      );
    }
  }
});

test("editing the end of a cached fence at EOF checks the new boundary", () => {
  const doc = "---\na: 1\n---";
  const state = EditorState.create({
    doc,
    extensions: [propertyCaretGuard(() => true)],
  });
  assert.equal(frontmatterBodyStart(state.doc), doc.length);
  const changed = state.update({
    changes: { from: doc.length, insert: "x" },
    userEvent: "input.type",
  }).state;
  assert.equal(frontmatterBodyStart(changed.doc), undefined);
});

test("a header written above the caret leaves it at the start of the body", () => {
  for (const body of [
    "body",
    "a body longer than the header written above it",
  ]) {
    const state = EditorState.create({
      doc: body,
      extensions: propertyCaretGuard(() => true),
    });
    const insert = "---\nstatus: open\n---\n";
    const { newSelection } = state.update({ changes: { from: 0, insert } });
    assert.equal(newSelection.main.head, insert.length, body);
  }
});

test("text inserted right after the header that ends a note starts a line of its own", () => {
  const header = "---\ntitle: T\n---";
  const insert = (doc: string, text: string, event?: string) => {
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: textBelowHeader(() => true),
    });
    const next = state.update({
      ...state.replaceSelection(text),
      ...(event && { userEvent: event }),
    }).state;
    return [next.doc.toString(), next.selection.main.head];
  };
  assert.deepEqual(insert(header, "Hello", "input.paste"), [
    `${header}\nHello`,
    header.length + 6,
  ]);
  assert.deepEqual(insert(header, "[]()", "input"), [
    `${header}\n[]()`,
    header.length + 5,
  ]);
  assert.equal(insert(header, "\n", "input")[0], `${header}\n`);
  assert.equal(insert(`${header}\n`, "a", "input")[0], `${header}\na`);
  assert.equal(insert("no header", "a", "input")[0], "no headera");
  // An edit from outside arrives as it is.
  assert.equal(insert(header, "x")[0], `${header}x`);
});

test("a key typed in a note that is only a header adds the line to type on", () => {
  const press = (
    doc: string,
    key: string,
    { readOnly, ...held }: Record<string, unknown> = {},
  ) => {
    let state = EditorState.create({
      doc,
      extensions: EditorState.readOnly.of(readOnly === true),
    });
    const contentDOM = {};
    const view = {
      contentDOM,
      get state() {
        return state;
      },
      dispatch: (spec: TransactionSpec) => {
        state = state.update(spec).state;
      },
    } as unknown as EditorView;
    const event = { key, target: contentDOM, ...held };
    startBodyLine(event as unknown as KeyboardEvent, view);
    return state.doc.toString();
  };
  const header = "---\ntitle: T\n---";
  assert.equal(press(header, "a"), `${header}\n`);
  assert.equal(press(header, "Process", { keyCode: 229 }), `${header}\n`);
  assert.equal(press(header, "ArrowDown"), header);
  assert.equal(press(header, "b", { ctrlKey: true }), header);
  assert.equal(press(header, "a", { target: "a property's field" }), header);
  assert.equal(press(header, "a", { readOnly: true }), header);
  assert.equal(press(`${header}\n`, "a"), `${header}\n`);
});

test("moving the opening caret below the header places no caret", () => {
  const doc = "---\ntags: a\n---\naa **bold** bb";
  let state = EditorState.create({
    doc,
    extensions: [editorFocus, caretPlaced, propertyCaretGuard(() => true)],
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;
  keepCaretBelowHeader(view);
  assert.equal(state.selection.main.head, frontmatterBodyStart(state.doc));
  // Then the reading position is restored into the bold text.
  view.dispatch({
    selection: { anchor: doc.indexOf("bold") + 2 },
    annotations: restoredSelection.of(true),
  });
  keepCaretBelowHeader(view);
  view.dispatch({ effects: setEditorFocus.of(true) });
  assert.equal(caretReveals(state), false);
});

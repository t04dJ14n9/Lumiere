import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import { CodeSource } from "./code-source";

interface Parse {
  length: number;
  /** Whether it was given the previous parse to start from. */
  again: boolean;
}

/** Colours every `let` and `<…>`; `ts` can be parsed again, `bash` cannot. */
function fakeHighlighter(parses: Parse[], asked: [number, number][]) {
  const all = (text: string) =>
    [...text.matchAll(/let|<[^>]*>/g)].map((match) => ({
      from: match.index,
      to: match.index + match[0].length,
      classes: "token keyword",
    }));
  const highlightSource = (
    text: string,
    language: string,
    previous?: unknown,
  ) => {
    parses.push({ length: text.length, again: !!previous });
    return {
      incremental: language === "ts",
      tokens(from: number, to: number) {
        asked.push([from, to]);
        return all(text).filter((token) => token.to > from && token.from < to);
      },
    };
  };
  return {
    highlightSource,
    tokenRanges: (text: string, language: string) =>
      highlightSource(text, language).tokens(0, text.length),
  };
}

function editor(t: TestContext, doc: string) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const state = EditorState.create({ doc, extensions: [markdown()] });
  ensureSyntaxTree(state, state.doc.length, 10_000);
  const parses: Parse[] = [];
  const asked: [number, number][] = [];
  const view = {
    state: state.update({}).state,
    visibleRanges: [{ from: 0, to: state.doc.length }],
    composing: false,
    dom: { isConnected: true },
    dispatch: (spec: TransactionSpec) => apply(spec),
  };
  const editorView = view as unknown as EditorView;
  const source = new CodeSource(editorView, () => {});
  Object.assign(source, {
    highlighter: fakeHighlighter(parses, asked),
    languageLoads: new Map([
      ["ts", "ready"],
      ["bash", "ready"],
    ]),
  });
  function apply(spec: TransactionSpec) {
    const transaction = view.state.update(spec);
    view.state = transaction.state;
    ensureSyntaxTree(view.state, view.state.doc.length, 10_000);
    source.update({
      view: editorView,
      state: transaction.state,
      startState: transaction.startState,
      transactions: [transaction],
      changes: transaction.changes,
      docChanged: transaction.docChanged,
      selectionSet: false,
      viewportChanged: true,
      viewportMoved: false,
      heightChanged: false,
      geometryChanged: transaction.docChanged,
      focusChanged: false,
    } as ViewUpdate);
  }
  /** The text under each coloured mark. */
  const marked = () => {
    const found: string[] = [];
    source.decorations.between(0, view.state.doc.length, (from, to, value) => {
      if (value.spec.class === "token keyword") {
        found.push(view.state.sliceDoc(from, to));
      }
    });
    return found;
  };
  apply({});
  return { view, apply, marked, parses, asked };
}

const LINES = 400;
const fence = (language: string, lines = LINES) =>
  `intro\n\n\`\`\`${language}\n${"let value = 1;\n".repeat(lines)}\`\`\`\n\nafter`;
const inCode = (doc: string) => doc.indexOf("value");

test("an edit outside a block does not read its code again", (t) => {
  const doc = fence("ts");
  const f = editor(t, doc);
  const slice = t.mock.method(EditorState.prototype, "sliceDoc");
  f.apply({ changes: { from: 0, insert: "x" } });
  const long = slice.mock.calls.filter(
    ({ arguments: [from = 0, to = Infinity] }) => to - from > 100,
  );
  assert.deepEqual(long, []);
});

test("only the part of a block on screen is coloured", (t) => {
  const doc = fence("ts");
  const f = editor(t, doc);
  const code = doc.indexOf("let");
  f.view.visibleRanges = [{ from: code + 150, to: code + 300 }];
  f.asked.length = 0;
  f.apply({});
  assert.deepEqual(f.asked, [[150, 300]]);
  assert.equal(f.marked().length, 10);
});

test("typing in a long block parses again from the last parse, then from scratch once typing pauses", (t) => {
  const doc = fence("ts");
  const f = editor(t, doc);
  f.apply({ changes: { from: inCode(doc), insert: "a" } });
  assert.deepEqual(f.parses.slice(1), [{ length: LINES * 15, again: true }]);
  t.mock.timers.tick(400);
  // Typing on starts the pause over.
  f.apply({ changes: { from: inCode(doc), insert: "b" } });
  t.mock.timers.tick(400);
  assert.equal(f.parses.length, 3);
  t.mock.timers.tick(100);
  assert.deepEqual(f.parses.slice(3), [
    { length: LINES * 15 + 1, again: false },
  ]);
  t.mock.timers.tick(5_000);
  assert.equal(f.parses.length, 4);
});

test("a short block is parsed from scratch on every edit", (t) => {
  const doc = fence("ts", 3);
  const f = editor(t, doc);
  f.apply({ changes: { from: inCode(doc), insert: "a" } });
  t.mock.timers.tick(5_000);
  assert.deepEqual(
    f.parses.map((parse) => parse.again),
    [false, false],
  );
});

test("typing in a long block without a parser keeps its colours, reads the typed line, and all of it once typing pauses", (t) => {
  const doc = fence("bash");
  const f = editor(t, doc);
  f.apply({ changes: { from: inCode(doc), insert: "let " } });
  assert.deepEqual(f.parses.slice(1), [{ length: 18, again: false }]);
  assert.equal(f.marked().length, LINES + 1);
  assert.ok(f.marked().every((text) => text === "let"));
  // Scrolled on before the pause: the rest is still coloured.
  f.view.visibleRanges = [
    { from: f.view.state.doc.length - 40, to: f.view.state.doc.length },
  ];
  f.apply({});
  assert.deepEqual(f.marked(), ["let", "let"]);
  f.view.visibleRanges = [{ from: 0, to: f.view.state.doc.length }];
  t.mock.timers.tick(500);
  assert.equal(f.parses.length, 3);
  assert.equal(f.marked().length, LINES + 1);
});

for (const [where, prefix] of [
  ["a fence", ""],
  ["a quoted fence", "> "],
] as const) {
  test(`a line put into ${where} too long to read on every key press is coloured at once`, (t) => {
    const doc = fence("bash").replace(/^(?=```|let )/gm, prefix);
    const f = editor(t, doc);
    const second = doc.indexOf("let", inCode(doc)) - prefix.length;
    f.apply({
      changes: { from: second, insert: `${prefix}x let y let\n` },
    });
    assert.equal(f.marked().length, LINES + 2);
    assert.deepEqual(f.parses.slice(1), [{ length: 11, again: false }]);
  });
}

for (const [where, prefix] of [
  ["a fence", ""],
  ["a quoted fence", "> "],
] as const) {
  test(`typing on the last line of a token that runs over lines in ${where} keeps its colour`, (t) => {
    const doc = fence("bash")
      .replace("value = 1;\nlet", "value = <1;\nlet>")
      .replace(/^(?=```|let)/gm, prefix);
    const f = editor(t, doc);
    const before = f.marked();
    f.apply({ changes: { from: doc.indexOf("let>") + 4, insert: " let" } });
    assert.deepEqual(f.marked(), before);
    assert.equal(f.parses.length, 1);
  });
}

test("a fence closed near its end leaves no mark after it", (t) => {
  const doc = fence("bash").replace("```\n\nafter", "\nlet a\nlet b\n```");
  const f = editor(t, doc);
  const blank = doc.indexOf("\nlet a");
  f.apply({ changes: { from: blank, insert: "```" } });
  assert.equal(f.marked().length, LINES);
  t.mock.timers.tick(400);
  f.apply({ changes: { from: blank + 3, insert: "\nx" } });
  assert.equal(f.marked().length, LINES);
});

test("a character written over another in a long block is coloured again", (t) => {
  const doc = fence("ts");
  const f = editor(t, doc);
  const from = doc.indexOf("let") + 2;
  f.apply({ changes: { from, to: from + 1, insert: "x" } });
  assert.equal(f.marked().length, LINES - 1);
});

test("a long block is not read again while text is being composed", (t) => {
  const doc = fence("ts");
  const f = editor(t, doc);
  f.apply({ changes: { from: inCode(doc), insert: "a" } });
  f.view.composing = true;
  t.mock.timers.tick(5_000);
  assert.equal(f.parses.length, 2);
  f.view.composing = false;
  t.mock.timers.tick(500);
  assert.equal(f.parses.length, 3);
});

test("an edit that replaces much of a long block colours it at once", (t) => {
  const doc = fence("bash");
  const f = editor(t, doc);
  const from = inCode(doc);
  f.apply({
    changes: { from, to: from + 300, insert: "let other;\n".repeat(30) },
  });
  assert.deepEqual(
    f.parses.map((parse) => parse.again),
    [false, false],
  );
});

test("a fence left open by an edit is coloured at once, to the end of the note", (t) => {
  const doc = `${fence("bash")}\n\n${"let tail\n".repeat(30)}`;
  const f = editor(t, doc);
  const close = doc.lastIndexOf("```");
  f.apply({ changes: { from: close, to: close + 3 } });
  assert.equal(f.parses.length, 2);
  assert.equal(f.marked().length, LINES + 30);
});

test("an edit taken back before the pause needs no second reading", (t) => {
  const doc = fence("bash");
  const f = editor(t, doc);
  const from = inCode(doc) - 4;
  f.apply({ changes: { from, to: from + 3 } });
  assert.equal(f.marked().length, LINES - 1);
  f.apply({ changes: { from, insert: "let" } });
  assert.equal(f.marked().length, LINES);
  t.mock.timers.tick(5_000);
  // The first reading, and the one line the deletion left.
  assert.equal(f.parses.length, 2);
});

test("text put back as it was keeps its colours", (t) => {
  const doc = fence("bash");
  const f = editor(t, doc);
  const from = inCode(doc) - 4;
  f.apply({ changes: { from, to: from + 3, insert: "let" } });
  assert.equal(f.marked().length, LINES);
});

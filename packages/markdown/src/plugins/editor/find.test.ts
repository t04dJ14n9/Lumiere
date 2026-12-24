import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  EditorState,
  StateEffect,
  type TransactionSpec,
} from "@codemirror/state";
import { codeFolding, foldedRanges, foldEffect } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import {
  countLabel,
  countLimit,
  findMatches,
  matchCount,
  stillFound,
} from "./find-count";
import {
  findAll,
  previewFind,
  replaceAll,
  replaceNext,
  stepFind,
} from "./find-commands";
import { findExtension } from "./find";
import { FindPanel } from "./find-panel";
import {
  clearFindMarks,
  currentFindMatch,
  findPlace,
  highlightedMatches,
  noteFindState,
  setFindOpen,
  setFindQuery,
  type FindQuery,
} from "../../shared/note-find";

function state(doc: string): EditorState {
  return EditorState.create({ doc });
}

const query = (search: string, caseSensitive = false): FindQuery => ({
  search,
  replace: "",
  caseSensitive,
});

/** The count the find bar shows with the current match at `current`. */
function countFor(
  editorState: EditorState,
  searched: FindQuery,
  current: { from: number; to: number } | null = null,
) {
  return matchCount(findMatches(editorState, searched), current);
}

/** An editor whose find bar is open on `search`, without a DOM. */
function editor(doc: string, search: string, replace = "", from = 0) {
  const view = {
    state: EditorState.create({
      doc,
      selection: { anchor: from },
      extensions: findExtension(),
    }),
    dom: { querySelector: () => ({ offsetHeight: 0 }) },
    margins: [] as number[],
    dispatch(spec: TransactionSpec) {
      const transaction = this.state.update(spec);
      this.state = transaction.state;
      for (const effect of transaction.effects) {
        const target = effect.value as { yMargin?: number } | null;
        if (typeof target?.yMargin === "number") {
          this.margins.push(target.yMargin);
        }
      }
    },
  };
  view.dispatch({
    effects: [
      setFindOpen.of(true),
      setFindQuery.of({ search, replace, caseSensitive: false }),
    ],
  });
  return view;
}

const commands = (view: ReturnType<typeof editor>) =>
  view as unknown as EditorView;

function reconfigure(view: ReturnType<typeof editor>, extension: unknown) {
  view.state = view.state.update({
    effects: StateEffect.appendConfig.of(extension as never),
  }).state;
}

const selected = ({ state }: ReturnType<typeof editor>) => [
  state.selection.main.from,
  state.selection.main.to,
];

/** The find panel's own logic on the fake editor, without a DOM. */
function panelOn(view: ReturnType<typeof editor>) {
  let pressed = "false";
  const { query: typed } = noteFindState(view.state);
  const fields = {
    view: Object.assign(view, { root: {}, focus: () => {} }),
    find: { value: typed.search, select: () => {} },
    replace: { value: typed.replace },
    caseToggle: {
      getAttribute: () => pressed,
      setAttribute: (_: string, value: string) => (pressed = value),
    },
    navigation: {
      running: false,
      preview: (run: () => void) => run(),
      accept: (run: () => boolean) => run(),
      cancel: () => {},
    },
    isSelectionOffered: false,
  };
  const panel = Object.assign(Object.create(FindPanel.prototype), fields);
  const call = (name: string, ...args: unknown[]) =>
    Reflect.get(FindPanel.prototype, name).apply(panel, args);
  const press = (key: {
    altKey?: boolean;
    shiftKey?: boolean;
    target?: unknown;
  }) => call("enter", { target: fields.find, ...key });
  return { ...fields, call, press };
}

test("find counts matches and where the current one stands, case-insensitively by default", () => {
  const one = query("one");
  const doc = "One one two one";
  assert.deepEqual(countFor(state(doc), one), { current: 0, total: 3 });
  const second = countFor(state(doc), one, { from: 4, to: 7 });
  assert.equal(countLabel(one, second), "2 / 3");
  assert.equal(countLabel(one, countFor(state(doc), one)), "0 / 3");
  assert.equal(countFor(state(doc), query("One", true)).total, 1);
});

test("the current count includes the counted match that starts before an uncounted one", () => {
  // The second and third letters of "aaaa": between the two counted matches.
  const count = countFor(state("aaaa"), query("aa"), { from: 1, to: 3 });
  assert.deepEqual(count, { current: 1, total: 2 });
});

test("find reports zero of zero, and nothing for an empty query", () => {
  const missing = query("zebra");
  assert.equal(countLabel(missing, countFor(state("text"), missing)), "0 / 0");
  const empty = query("");
  assert.equal(countLabel(empty, countFor(state("text"), empty)), "");
});

test("a step finds the current match among those found, without searching again", () => {
  const before = state("One one two one");
  const found = findMatches(before, query("one"));
  const moved = before.update({ selection: { anchor: 12, head: 15 } }).state;
  assert.equal(stillFound(found, moved, query("one")), true);
  assert.deepEqual(matchCount(found, { from: 12, to: 15 }), {
    current: 3,
    total: 3,
  });
  const edited = moved.update({ changes: { from: 0, insert: "one " } }).state;
  assert.equal(stillFound(found, edited, query("one")), false);
  assert.equal(stillFound(found, moved, query("two")), false);
});

test("find stops counting at the limit", () => {
  const a = query("a");
  const count = countFor(state("a".repeat(countLimit + 5)), a);
  assert.equal(count.total, 9999);
  assert.equal(countLabel(a, count), "0 / 9999");
});

test("steps go from the match, both ways, wrapping, and leave the selection", () => {
  const view = editor("é e È", "e");
  const visited = [false, false, false, false, true].map((reverse) => {
    stepFind(commands(view), reverse);
    return currentFindMatch(view.state)?.from;
  });
  assert.deepEqual(visited, [0, 2, 4, 0, 4]);
  assert.deepEqual(selected(view), [0, 0]);
});

test("once the reader moves, the next step still goes on from the match", () => {
  const view = editor("one one one one", "one");
  stepFind(commands(view), false);
  view.dispatch({ selection: { anchor: 9 } });
  assert.deepEqual(currentFindMatch(view.state), { from: 0, to: 3 });
  assert.equal(findPlace(view.state), undefined);
  const { query: typed } = noteFindState(view.state);
  assert.equal(countFor(view.state, typed, { from: 0, to: 3 }).current, 1);
  stepFind(commands(view), false);
  assert.deepEqual(currentFindMatch(view.state), { from: 4, to: 7 });
  assert.deepEqual(findPlace(view.state)?.toJSON(), { anchor: 4, head: 7 });
});

test("with the bar closed, a step goes from the reader's selection", () => {
  const view = editor("one one one one", "one");
  stepFind(commands(view), false);
  view.dispatch({ effects: setFindOpen.of(false) });
  view.dispatch({ selection: { anchor: 9 } });
  stepFind(commands(view), false);
  assert.deepEqual(selected(view), [12, 15]);
});

test("the previous match is one of those counted, not an overlapping one", () => {
  for (const [doc, search] of [
    ["--- x", "--"],
    ["aaa x", "aa"],
  ] as const) {
    const view = editor(doc, search, "", doc.length);
    stepFind(commands(view), true);
    assert.deepEqual(currentFindMatch(view.state), { from: 0, to: 2 }, doc);
  }
});

test("opening the bar empties the field, and F3 repeats the last search until then", () => {
  const view = editor("one one", "one", "two");
  view.dispatch({ effects: setFindOpen.of(false) });
  assert.equal(noteFindState(view.state).query.search, "one");
  view.dispatch({ effects: setFindOpen.of(true) });
  const { query: opened } = noteFindState(view.state);
  assert.deepEqual([opened.search, opened.replace], ["", "two"]);
});

test("typing in the field searches from the caret, wrapping, without moving it", () => {
  const view = editor("cat cat cat", "cat", "", 5);
  previewFind(commands(view));
  assert.deepEqual(currentFindMatch(view.state), { from: 8, to: 11 });
  previewFind(commands(view));
  assert.deepEqual(currentFindMatch(view.state), { from: 8, to: 11 });
  view.dispatch({ selection: { anchor: 11 } });
  previewFind(commands(view));
  assert.deepEqual(currentFindMatch(view.state), { from: 0, to: 3 });
  assert.deepEqual(selected(view), [11, 11]);
});

test("Escape in the bar selects the current match", () => {
  const view = editor("one two", "two");
  const panel = panelOn(view);
  panel.call("next");
  assert.deepEqual(selected(view), [0, 0]);
  panel.call("close");
  assert.deepEqual(selected(view), [4, 7]);
  assert.equal(currentFindMatch(view.state), null);
});

test("Alt+Enter highlights every match until the next step", () => {
  const view = editor("aa x aa x aa", "aa");
  const panel = panelOn(view);
  panel.press({ altKey: true });
  const all = () => noteFindState(view.state).all.map(({ from }) => from);
  assert.deepEqual(all(), [0, 5, 10]);
  // They move with the text, and one that is edited goes.
  view.dispatch({ changes: { from: 6, insert: "-" } });
  assert.deepEqual(all(), [0, 11]);
  stepFind(commands(view), false);
  assert.deepEqual(all(), []);
  findAll(commands(view));
  view.dispatch({ effects: setFindQuery.of(query("x")) });
  assert.deepEqual(all(), []);
});

test("a click in the note takes the highlights off until the next step", () => {
  const view = editor("aa x aa x aa", "aa");
  const panel = panelOn(view);
  const marked = () => highlightedMatches(view.state).map(({ from }) => from);
  panel.call("next");
  panel.press({ altKey: true });
  assert.deepEqual(marked(), [0, 0, 5, 10]);
  view.dispatch({ effects: clearFindMarks.of(null) });
  assert.deepEqual(marked(), []);
  // The step goes on from the match all the same.
  panel.call("next");
  assert.deepEqual(marked(), [5]);
});

test("an edit inside the current match takes every highlight off", () => {
  const view = editor("aa x aa x aa", "aa");
  const panel = panelOn(view);
  panel.call("next");
  panel.press({ altKey: true });
  view.dispatch({ changes: { from: 1, insert: "-" } });
  assert.deepEqual(highlightedMatches(view.state), []);
});

test("Find all leaves the current match where it was", () => {
  const view = editor("one one one", "one", "1");
  const panel = panelOn(view);
  panel.call("next");
  panel.call("next");
  panel.press({ altKey: true });
  assert.equal(noteFindState(view.state).all.length, 3);
  assert.deepEqual(currentFindMatch(view.state), { from: 4, to: 7 });
  replaceNext(commands(view));
  assert.equal(view.state.doc.toString(), "one 1 one");
});

test("a step leaves the field's text as it is, so typing goes on after it", () => {
  const view = editor("result", "res");
  const panel = panelOn(view);
  let selections = 0;
  panel.find.select = () => selections++;
  Object.assign(view, { root: { activeElement: panel.find } });
  panel.press({});
  assert.equal(selections, 0);
});

test("Shift and Alt with Enter do in the replace field what they do in the find field", () => {
  const view = editor("one one one", "one", "two");
  const panel = panelOn(view);
  const target = panel.replace;
  panel.press({ target, shiftKey: true });
  assert.deepEqual(currentFindMatch(view.state), { from: 8, to: 11 });
  panel.press({ target, shiftKey: true });
  assert.deepEqual(currentFindMatch(view.state), { from: 4, to: 7 });
  panel.press({ target, altKey: true });
  assert.equal(noteFindState(view.state).all.length, 3);
  assert.deepEqual(currentFindMatch(view.state), { from: 4, to: 7 });
  assert.equal(view.state.doc.toString(), "one one one");
});

test("Replace all then steps on from where the current match was", () => {
  const view = editor("resume resume resume", "resume", "résumé");
  stepFind(commands(view), false);
  stepFind(commands(view), false);
  replaceAll(commands(view));
  assert.equal(view.state.doc.toString(), "résumé résumé résumé");
  assert.deepEqual(currentFindMatch(view.state), { from: 14, to: 20 });
});

test("a step opens the fold that hides its match", () => {
  const view = editor("# a\nfind me\n", "find");
  reconfigure(view, codeFolding());
  view.dispatch({ effects: foldEffect.of({ from: 3, to: 11 }) });
  stepFind(commands(view), false);
  assert.equal(foldedRanges(view.state).size, 0);
});

test("Enter in an empty replace field only moves to the next match", () => {
  const view = editor("one one", "one");
  const panel = panelOn(view);
  panel.press({ target: panel.replace });
  panel.press({ target: panel.replace });
  assert.equal(view.state.doc.toString(), "one one");
  assert.deepEqual(currentFindMatch(view.state), { from: 4, to: 7 });
});

test("Match case searches again at once", () => {
  const view = editor("abc ABC", "ABC");
  previewFind(commands(view));
  assert.equal(currentFindMatch(view.state)?.from, 0);
  panelOn(view).call("toggleCase");
  assert.equal(currentFindMatch(view.state)?.from, 4);
});

test("replace puts the text as typed over the whole match and moves on", () => {
  const view = editor("die Straße, die STRASSE", "strasse", "Weg");
  replaceNext(commands(view));
  assert.equal(view.state.doc.toString(), "die Straße, die STRASSE");
  replaceNext(commands(view));
  assert.equal(view.state.doc.toString(), "die Weg, die STRASSE");
  assert.deepEqual(currentFindMatch(view.state), { from: 13, to: 20 });
});

test("replace all leaves no stray mark, replaces each match once, and keeps the count", () => {
  const view = editor("re\u0301sume\u0301, resume", "resume", "résumé");
  replaceAll(commands(view));
  assert.equal(view.state.doc.toString(), "résumé, résumé");
  const { query: kept } = noteFindState(view.state);
  assert.equal(countFor(view.state, kept).total, 2);
});

test("a read-only note is not replaced", () => {
  const view = editor("one one", "one", "two");
  view.state = view.state.update({
    effects: StateEffect.appendConfig.of(EditorState.readOnly.of(true)),
  }).state;
  stepFind(commands(view), false);
  replaceNext(commands(view));
  replaceAll(commands(view));
  assert.equal(view.state.doc.toString(), "one one");
});

/** Offers each of the editor's selections in turn to the find field. */
function offered(view: ReturnType<typeof editor>) {
  const panel = panelOn(view);
  return (from: number, to: number) => {
    view.dispatch({ selection: { anchor: from, head: to } });
    panel.call("update", {
      selectionSet: true,
      docChanged: false,
      transactions: [],
    });
    panel.call("takeSelection");
    return panel.find.value;
  };
}

test("a new selection goes in the field, several lines without their breaks", () => {
  const view = editor("one two\nthree", "");
  const offer = offered(view);
  assert.equal(offer(0, 3), "one");
  // A triple-clicked line comes with its line break; it is still one line.
  assert.equal(offer(8, 13), "three");
  assert.equal(offer(0, 13), "one twothree");
  assert.equal(offer(4, 7), "two");
});

test("Find again keeps the field until the selection is set again", () => {
  const view = editor("cat dog cat dog", "");
  const panel = panelOn(view);
  const select = () => {
    view.dispatch({ selection: { anchor: 0, head: 3 } });
    panel.call("update", {
      selectionSet: true,
      docChanged: false,
      transactions: [],
    });
  };
  const invoke = () => {
    panel.call("takeSelection");
    return panel.find.value;
  };
  select();
  assert.equal(invoke(), "cat");
  panel.find.value = "dog";
  assert.equal(invoke(), "dog");
  // The same words selected anew.
  select();
  assert.equal(invoke(), "cat");
});

test("find and replace take backslashes literally, as LaTeX commands need", () => {
  const view = editor("\\theta plain", "plain", "\\tau");
  replaceAll(commands(view));
  assert.equal(view.state.doc.toString(), "\\theta \\tau");
  assert.equal(findMatches(view.state, query("\\theta")).ranges.length, 1);
});

test("Enter and Escape that belong to an input method leave the bar alone", () => {
  const keydown = Reflect.get(FindPanel.prototype, "keydown") as (
    this: unknown,
    event: unknown,
  ) => void;
  const ran: string[] = [];
  const panel = {
    close: () => ran.push("close"),
  };
  for (const composing of [
    { isComposing: true, keyCode: 229 },
    { isComposing: false, keyCode: 229 },
  ]) {
    keydown.call(panel, {
      ...composing,
      key: "Escape",
      preventDefault: () => ran.push("preventDefault"),
      stopPropagation: () => {},
    });
  }
  assert.deepEqual(ran, []);
});

test("a match is revealed clear of the floating find bar", () => {
  const view = editor("one one", "one");
  stepFind(commands(view), true);
  // The bar with its replace row reaches 72px down the pane.
  assert.equal(view.margins.length, 1);
  assert.ok(view.margins[0]! >= 72, String(view.margins[0]));
});

test("a match is revealed clear of a find bar whose rows have wrapped", () => {
  const view = editor("one one", "one");
  view.dom = { querySelector: () => ({ offsetHeight: 120 }) };
  stepFind(commands(view), true);
  assert.ok(view.margins[0]! > 120, String(view.margins[0]));
});

test("the find bar's rows wrap before a field gets too narrow to type in", () => {
  const css = readFileSync(new URL("./find.css", import.meta.url), "utf8");
  assert.match(css, /\.mw-find-row \{[^}]*flex-wrap: wrap/);
  assert.match(css, /\.mw-find input \{[^}]*flex: 1 1 60px/);
});

test("the find bar narrows with its pane, taking the width from the fields", () => {
  const css = readFileSync(new URL("./find.css", import.meta.url), "utf8");
  assert.match(css, /\.mw-find \{[^}]*max-width: calc\(100% - 32px\)/);
  assert.match(css, /\.mw-find input \{[^}]*min-width: 0/);
  assert.match(css, /\.mw-find button \{[^}]*flex-shrink: 0/);
});

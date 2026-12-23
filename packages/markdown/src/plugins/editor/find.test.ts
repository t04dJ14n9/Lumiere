import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import {
  SearchQuery,
  findPrevious,
  getSearchQuery,
  replaceAll,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import {
  countLabel,
  countLimit,
  findMatches,
  selectedMatch,
  stillFound,
} from "./find-count";
import { findExtension } from "./find";
import { FindPanel, findQuery } from "./find-panel";

function state(doc: string, from = 0, to = from): EditorState {
  return EditorState.create({ doc, selection: { anchor: from, head: to } });
}

/** The count the find bar shows: the match list found once, then the selection looked up in it. */
function countFor(editorState: EditorState, query: SearchQuery) {
  return selectedMatch(
    findMatches(editorState, query),
    editorState.selection.main,
  );
}

test("find counts matches and the selected one, case-insensitively by default", () => {
  const query = new SearchQuery({ search: "one" });
  const doc = "One one two one";
  assert.deepEqual(countFor(state(doc), query), {
    current: 0,
    total: 3,
    capped: false,
  });
  const selected = countFor(state(doc, 4, 7), query);
  assert.equal(selected.current, 2);
  assert.equal(countLabel(query, selected), "2 / 3");
  assert.equal(countLabel(query, countFor(state(doc), query)), "3 results");
  const exact = new SearchQuery({ search: "One", caseSensitive: true });
  assert.equal(countFor(state(doc), exact).total, 1);
});

test("find reports no results and an empty query", () => {
  const missing = new SearchQuery({ search: "zebra" });
  assert.equal(
    countLabel(missing, countFor(state("text"), missing)),
    "No results",
  );
  const empty = new SearchQuery({ search: "" });
  assert.equal(countLabel(empty, countFor(state("text"), empty)), "");
});

test("a caret move finds the selected match among those found, without searching again", () => {
  const query = new SearchQuery({ search: "one" });
  const before = state("One one two one");
  const found = findMatches(before, query);
  const moved = before.update({ selection: { anchor: 12, head: 15 } }).state;
  assert.equal(
    stillFound(found, moved, new SearchQuery({ search: "one" })),
    true,
  );
  assert.deepEqual(selectedMatch(found, moved.selection.main), {
    current: 3,
    total: 3,
    capped: false,
  });
  assert.equal(selectedMatch(found, { from: 4, to: 6 }).current, 0);
  const edited = moved.update({ changes: { from: 0, insert: "one " } }).state;
  assert.equal(stillFound(found, edited, query), false);
  assert.equal(
    stillFound(found, moved, new SearchQuery({ search: "two" })),
    false,
  );
});

test("find stops counting at the limit", () => {
  const query = new SearchQuery({ search: "a" });
  const count = countFor(state("a".repeat(countLimit + 5)), query);
  assert.equal(count.total, countLimit);
  assert.equal(count.capped, true);
  assert.equal(countLabel(query, count), `${countLimit}+ results`);
});

test("a selection of several lines does not become a query the field cannot show", () => {
  const state = EditorState.create({
    doc: "one\ntwo",
    selection: { anchor: 0, head: 7 },
    extensions: findExtension(),
  });
  const find = { value: "onetwo", focus() {}, select() {} };
  const committed: string[] = [];
  Reflect.get(FindPanel.prototype, "show").call(
    {
      view: { state },
      find,
      replace: find,
      replaceRow: {},
      commit: () => committed.push(find.value),
    },
    false,
  );
  assert.deepEqual(committed, [""]);
});

test("a triple-clicked line prefills the field without its line break", () => {
  const state = EditorState.create({
    doc: "one\ntwo",
    selection: { anchor: 0, head: 4 },
    extensions: findExtension(),
  });
  const find = { value: "", focus() {}, select() {} };
  const committed: string[] = [];
  Reflect.get(FindPanel.prototype, "show").call(
    {
      view: { state },
      find,
      replace: find,
      replaceRow: {},
      commit: () => committed.push(find.value),
    },
    false,
  );
  assert.deepEqual(committed, ["one"]);
});

test("find and replace take backslashes literally, as LaTeX commands need", () => {
  const view = {
    state: state(""),
    dispatch(spec: TransactionSpec) {
      this.state = this.state.update(spec).state;
    },
  };
  view.state = EditorState.create({
    doc: "\\theta plain",
    extensions: findExtension(),
  });
  view.dispatch({
    effects: setSearchQuery.of(findQuery("plain", "\\tau", false)),
  });
  replaceAll(view as unknown as EditorView);
  assert.equal(view.state.doc.toString(), "\\theta \\tau");
  assert.equal(
    findMatches(view.state, findQuery("\\theta", "", false)).ranges.length,
    1,
  );
});

test("a query prefilled from the selection is literal too", () => {
  const selected = EditorState.create({
    doc: "$\\theta$",
    selection: { anchor: 1, head: 7 },
    extensions: findExtension(),
  });
  assert.equal(
    findMatches(selected, getSearchQuery(selected)).ranges.length,
    1,
  );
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
  const view = {
    state: EditorState.create({ doc: "one one", extensions: findExtension() }),
    margins: [] as number[],
    plugin: () => null,
    dispatch(spec: TransactionSpec) {
      const transaction = this.state.update(spec);
      this.state = transaction.state;
      for (const effect of transaction.effects) {
        const target = effect.value as { yMargin?: number };
        if (typeof target?.yMargin === "number") {
          this.margins.push(target.yMargin);
        }
      }
    },
  };
  view.dispatch({
    effects: setSearchQuery.of(findQuery("one", "", false)),
  });
  findPrevious(view as unknown as EditorView);
  // The bar with its replace row reaches 72px down the pane.
  assert.equal(view.margins.length, 1);
  assert.ok(view.margins[0]! >= 72, String(view.margins[0]));
});

test("a match is revealed clear of a find bar whose rows have wrapped", (t) => {
  t.mock.method(FindPanel, "of", () => ({ dom: { offsetHeight: 120 } }));
  const view = {
    state: EditorState.create({ doc: "one one", extensions: findExtension() }),
    margins: [] as number[],
    plugin: () => null,
    dispatch(spec: TransactionSpec) {
      const transaction = this.state.update(spec);
      this.state = transaction.state;
      for (const effect of transaction.effects) {
        const target = effect.value as { yMargin?: number };
        if (typeof target?.yMargin === "number") {
          this.margins.push(target.yMargin);
        }
      }
    },
  };
  view.dispatch({
    effects: setSearchQuery.of(findQuery("one", "", false)),
  });
  findPrevious(view as unknown as EditorView);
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

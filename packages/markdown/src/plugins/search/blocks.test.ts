import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { EditorView } from "@codemirror/view";
import { bindSearchBlock } from "./blocks";
import { resolveSearchOpen, propertyOffset } from "./open";
import { protocol, type OpenTarget, type SearchResult } from "./protocol";
import type { SearchUpdate } from "./client";
import { withDom, type DomWindow } from "../../../test/support/jsdom-globals";

/** A bound block, the updates that drive it, and what its clicks opened. */
function bind(window: DomWindow, onMeasure = () => {}) {
  const element = window.document.createElement("div");
  const opened: OpenTarget[] = [];
  let measured = 0;
  let push = (_update: SearchUpdate) => {};
  const dispose = bindSearchBlock({
    fence: { element, language: "query", source: "meeting\n" },
    pass: {
      measure() {
        measured++;
        onMeasure();
      },
    } as never,
    client: {
      watch(_query, _source, onUpdate) {
        push = onUpdate;
        return () => {};
      },
    },
    source: "file:///vault/Search.md",
    open: (target) => opened.push(target),
  });
  const all = (selector: string) => [
    ...element.querySelectorAll<HTMLElement>(selector),
  ];
  return {
    element,
    opened,
    dispose,
    all,
    measured: () => measured,
    status: () => element.querySelector("[role=status]")!.textContent!,
    push: (update: SearchUpdate) => push(update),
    done: (results: SearchResult[]) =>
      push({ loading: false, results, unreadable: 0 }),
    texts: (selector: string) => all(selector).map((node) => node.textContent),
    click(node: HTMLElement, init: Record<string, unknown> = {}) {
      const type = init.button === 1 ? "auxclick" : "click";
      node.dispatchEvent(
        new window.MouseEvent(type, { bubbles: true, ...init }),
      );
    },
  };
}

const NAME = ".search-result-file-name";
const ROW = ".search-result-file-match";
const COUNT = ".search-result-count";
const ARROW = ".search-result-collapse";

test("a header names the file without its folder or .md, marks it and counts", () => {
  withDom("", (window) => {
    const block = bind(window);
    block.done([
      { path: "a/Plan.md", count: 2, pathMarks: [{ from: 2, to: 6 }] },
      { path: "b/Plan.md" },
      { path: "a/Ab.md", pathMarks: [{ from: 5, to: 7 }] },
      {
        path: "c/Board.canvas",
        count: 1,
        pathMarks: [{ from: 0, to: 1 }],
        wholePath: true,
      },
    ]);
    assert.deepEqual(block.texts(`${NAME} > span:first-child`), [
      "Plan",
      "Plan",
      "Ab.md",
      "c/Board.canvas",
    ]);
    const folders = block
      .all(".search-result-file-folder")
      .map((node) => (node.hidden ? "" : node.textContent));
    assert.deepEqual(folders, ["a", "b", "", ""], "only where names repeat");
    assert.deepEqual(
      block.all(NAME).map((node) => node.title),
      ["a/Plan.md", "b/Plan.md", "a/Ab.md", "c/Board.canvas"],
    );
    assert.deepEqual(block.texts(COUNT), ["2", "1"]);
    assert.deepEqual(block.texts(".search-result-file-matched-text"), [
      "Plan",
      "md",
      "c",
    ]);
    assert.equal(block.all(ARROW).length, 0, "no rows, no arrow");
  });
});

const PLAN: SearchResult = {
  path: "notes/Plan.md",
  count: 3,
  rows: [
    { property: "status", text: "Draft", marks: [{ from: 0, to: 5 }] },
    { text: "a draft", offset: 24, marks: [{ from: 2, to: 7 }] },
  ],
};
const OTHER: SearchResult = {
  path: "notes/Other.md",
  rows: [{ text: "draft", offset: 3 }],
  hiddenRows: 7,
};

test("rows show a property as name and value, and say when some were left out", () => {
  withDom("", (window) => {
    const block = bind(window);
    block.done([PLAN, OTHER]);
    assert.deepEqual(block.texts(ROW), ["status: Draft", "a draft", "draft"]);
    assert.deepEqual(block.texts(".search-result-file-matched-text"), [
      "Draft",
      "draft",
    ]);
    assert.deepEqual(block.texts(".search-result-cut"), [
      "7 more rows not shown",
    ]);
    assert.equal(block.measured(), 1);
  });
});

test("the arrow folds a result, Ctrl+click all of them, and a refresh keeps it", () => {
  withDom("", (window) => {
    const block = bind(window);
    block.done([PLAN, OTHER]);
    const isFolded = () =>
      block
        .all(".search-result-file-matches")
        .map((rows) => rows.hidden === true);
    block.click(block.all(ARROW)[0]!);
    assert.deepEqual(isFolded(), [true, false]);
    assert.equal(block.all(ARROW)[0]!.getAttribute("aria-expanded"), "false");
    assert.equal(block.measured(), 2, "the editor learns the new height");
    assert.deepEqual(block.texts(COUNT), ["3"], "the count stays");
    block.done([PLAN, OTHER]);
    assert.deepEqual(isFolded(), [true, false]);
    block.click(block.all(ARROW)[1]!, { ctrlKey: true });
    assert.deepEqual(isFolded(), [true, true]);
    block.click(block.all(ARROW)[0]!, { metaKey: true });
    assert.deepEqual(isFolded(), [false, false]);
    assert.deepEqual(block.opened, [], "the arrow opens nothing");
  });
});

test("results that arrive after Ctrl+click on an arrow are folded too", () => {
  withDom("", (window) => {
    const block = bind(window);
    const isFolded = () =>
      block
        .all(".search-result-file-matches")
        .map((rows) => rows.hidden === true);
    block.done([PLAN]);
    block.click(block.all(ARROW)[0]!, { ctrlKey: true });
    block.push({ loading: true, added: [OTHER], unreadable: 0 });
    assert.deepEqual(isFolded(), [true, true], "while searching");
    block.done([PLAN, OTHER, { ...OTHER, path: "New.md" }]);
    assert.deepEqual(isFolded(), [true, true, true], "after a change");
    block.click(block.all(ARROW)[1]!);
    block.done([PLAN, OTHER, { ...OTHER, path: "Newer.md" }]);
    assert.deepEqual(isFolded(), [true, false, true], "one opened by itself");
    block.click(block.all(ARROW)[0]!, { metaKey: true });
    block.done([PLAN, OTHER]);
    assert.deepEqual(isFolded(), [false, false]);
  });
});

test("folding tells the editor to read the line heights again before it measures", () => {
  withDom("", (window) => {
    const viewState = { mustMeasureContent: false };
    mock.method(EditorView, "findFromDOM", () => ({ viewState }));
    const seen: boolean[] = [];
    const block = bind(window, () => seen.push(viewState.mustMeasureContent));
    const editor = window.document.createElement("div");
    editor.className = "cm-editor";
    editor.append(block.element);
    block.done([PLAN]);
    viewState.mustMeasureContent = false;
    block.click(block.all(ARROW)[0]!);
    assert.deepEqual(seen, [true, true]);
    mock.restoreAll();
  });
});

test("the box keeps its scroll place when a refresh replaces its results", () => {
  withDom("", (window) => {
    const block = bind(window);
    const [box] = block.all(".search-result-container");
    let top = 0;
    Object.defineProperty(box, "scrollTop", {
      get: () => top,
      set: (value: number) => (top = value),
    });
    // As a browser does, an emptied box goes back to its top.
    const replace = box!.replaceChildren.bind(box);
    box!.replaceChildren = (...nodes) => {
      top = 0;
      replace(...nodes);
    };
    block.done([PLAN, OTHER]);
    top = 120;
    block.done([PLAN, OTHER]);
    assert.equal(top, 120);
  });
});

test("the whole header but its arrow opens the file, once", () => {
  withDom("", (window) => {
    const block = bind(window);
    block.done([PLAN]);
    const [header] = block.all(".search-result-file-header");
    block.click(header!);
    block.click(block.all(COUNT)[0]!, { ctrlKey: true });
    block.click(block.all(NAME)[0]!);
    block.click(block.all(ARROW)[0]!, { button: 1 });
    const at = { path: "notes/Plan.md", property: "status" };
    assert.deepEqual(block.opened, [at, { ...at, tab: true }, at]);
  });
});

test("the arrow and the rows of a result say which file they belong to", () => {
  withDom("", (window) => {
    const block = bind(window);
    block.done([
      { path: "a/Note.md", rows: [{ text: "report" }] },
      { path: "b/Note.md", rows: [{ text: "report" }] },
    ]);
    const labels = (selector: string) =>
      block.all(selector).map((node) => node.getAttribute("aria-label"));
    assert.deepEqual(labels(ARROW), [
      "Show or hide the matches in a/Note.md",
      "Show or hide the matches in b/Note.md",
    ]);
    assert.deepEqual(labels(".search-result-file-matches[role=group]"), [
      "a/Note.md",
      "b/Note.md",
    ]);
  });
});

test("a row opens at its match or property, a name at the first of them", () => {
  withDom("", (window) => {
    const block = bind(window);
    block.done([PLAN, OTHER, { path: "Bare.md" }]);
    const [property, text] = block.all(ROW);
    block.click(property!);
    block.click(text!);
    for (const name of block.all(NAME)) {
      block.click(name);
    }
    assert.deepEqual(block.opened, [
      { path: "notes/Plan.md", property: "status" },
      { path: "notes/Plan.md", offset: 24 },
      { path: "notes/Plan.md", property: "status" },
      { path: "notes/Other.md", offset: 3 },
      { path: "Bare.md" },
    ]);
  });
});

test("Ctrl or a middle click opens a new tab, with Alt beside; Enter opens", () => {
  withDom("", (window) => {
    const block = bind(window);
    block.done([OTHER]);
    const row = block.all(ROW)[0]!;
    block.click(row, { ctrlKey: true });
    block.click(row, { button: 1 });
    block.click(row, { metaKey: true, altKey: true });
    row.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    const at = { path: "notes/Other.md", offset: 3 };
    assert.deepEqual(block.opened, [
      { ...at, tab: true },
      { ...at, tab: true },
      { ...at, side: true },
      at,
    ]);
    for (const node of [row, block.all(NAME)[0]!]) {
      assert.equal(node.getAttribute("role"), "button");
      assert.equal(node.tabIndex, 0);
    }
  });
});

test("streamed matches are appended; rows already painted are kept", () => {
  withDom("", (window) => {
    const block = bind(window);
    const items = () => block.all(".search-result-file-title");
    block.push({ loading: true });
    assert.equal(block.status(), "Searching…");
    block.push({
      loading: true,
      added: [{ path: "x/A.md" }],
      unreadable: 0,
    });
    const first = items()[0];
    block.push({
      loading: true,
      added: [{ path: "y/A.md" }],
      unreadable: 1,
    });
    assert.equal(items().length, 2);
    assert.equal(items()[0], first, "the first row is not redrawn");
    assert.deepEqual(
      block.all(".search-result-file-folder").map((node) => node.hidden),
      [false, false],
    );
    assert.match(block.status(), /^Searching… 2 so far · 1 files/);
    block.push({
      loading: false,
      results: [{ path: "B.md" }, { path: "A.md" }],
      unreadable: 1,
    });
    assert.deepEqual(block.texts(NAME), ["B", "A"]);
    assert.match(block.status(), /^2 results/);
    const rows = items();
    block.push({ loading: true, refreshing: true });
    assert.deepEqual(items(), rows, "a refresh keeps the rows");
    block.dispose();
  });
});

test("a failed search still lists what it found before the failure", () => {
  withDom("", (window) => {
    const block = bind(window);
    block.push({
      loading: false,
      error: "Search evaluation timed out for B.md",
      results: [{ path: "A.md" }],
      unreadable: 0,
    });
    assert.match(block.status(), /^Search failed: .*B\.md/);
    assert.match(block.status(), /1 found before it/);
    assert.equal(block.all(".search-result-file-title").length, 1);
  });
});

test("resolveSearchOpen maps path to uri and open options", () => {
  const vault = {
    file(path: string) {
      return path === "notes/A.md"
        ? { uri: "file:///vault/notes/A.md" }
        : undefined;
    },
  };
  assert.deepEqual(resolveSearchOpen(vault, { path: "missing.md" }), undefined);
  assert.deepEqual(
    resolveSearchOpen(vault, { path: "notes/A.md", offset: 12, tab: true }),
    {
      uri: "file:///vault/notes/A.md",
      options: { offset: 12, tab: true },
    },
  );
  assert.deepEqual(
    resolveSearchOpen(vault, { path: "notes/A.md", side: true }),
    {
      uri: "file:///vault/notes/A.md",
      options: { side: true },
    },
  );
});

test("a property row opens at its property's line", () => {
  const note = '---\r\na: 1\r\n"b c": x\r\ntags: [work]\r\n---\r\nbody';
  assert.equal(propertyOffset(note, "b c"), note.indexOf('"b c"'));
  assert.equal(propertyOffset(note, "tags"), note.indexOf("tags"));
  assert.equal(propertyOffset(note, "gone"), undefined);
  assert.equal(propertyOffset("no frontmatter", "a"), undefined);
});

test("search/open protocol accepts a path with a place", () => {
  const target = {
    path: "A.md",
    offset: 4,
    property: "a",
    tab: true,
    side: true,
  };
  assert.deepEqual(protocol.requests.open.params.parse(target), target);
  assert.throws(() =>
    protocol.requests.open.params.parse({ path: "A.md", offset: -1 }),
  );
});

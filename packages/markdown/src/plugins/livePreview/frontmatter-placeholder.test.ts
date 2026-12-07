import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import { WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { parseMarkdown, markdownLanguageSupport } from "../../markdown/dialect";
import { blockIndex } from "./blocks";
import { documentTree, FIRST_PAINT_PARSE_CHARS } from "./document-tree";
import { blockRenderers } from "./registry";
import {
  completeFrontmatter,
  frontmatterPlaceholderHeight,
  frontmatterPlaceholderRenderer,
} from "./frontmatter-placeholder";

/** Tall fence past the 10 KB first-paint band (synthetic; no vault fixtures). */
const longFence = `---\n${"x: y\n".repeat(4000)}---\n\n# Heading\n\nbody\n`;

function frontmatterNode(
  tree: ReturnType<typeof parseMarkdown>,
): SyntaxNodeRef {
  let found: SyntaxNodeRef | undefined;
  tree.iterate({
    enter(node) {
      if (node.name === "Frontmatter") {
        // iterate's SyntaxNodeRef is only valid during the callback.
        found = node.node;
        return false;
      }
    },
  });
  assert.ok(found, "expected a Frontmatter node");
  return found!;
}

test("the first-paint tree keeps Frontmatter whose closing fence lies past the first-paint band", () => {
  assert.ok(longFence.indexOf("\n---\n", 4) > FIRST_PAINT_PARSE_CHARS);
  const state = EditorState.create({
    doc: longFence,
    extensions: [markdownLanguageSupport(), documentTree],
  });
  const node = frontmatterNode(state.field(documentTree));
  assert.ok(node.to > FIRST_PAINT_PARSE_CHARS);
  assert.equal(completeFrontmatter(state, node), true);
});

test("completeFrontmatter rejects a Frontmatter node cut before the closing fence", () => {
  const state = EditorState.create({ doc: longFence });
  const cut = { name: "Frontmatter", from: 0, to: 10_000 } as SyntaxNodeRef;
  assert.equal(completeFrontmatter(state, cut), false);
});

test("completeFrontmatter accepts a full-document Frontmatter fence", () => {
  const state = EditorState.create({ doc: longFence });
  const node = frontmatterNode(parseMarkdown(state.doc));
  assert.equal(completeFrontmatter(state, node), true);
});

test("placeholder indexes Frontmatter until a properties renderer registers", () => {
  const doc = "---\ntitle: hi\n---\n\n# Heading\n";
  const placeholder = frontmatterPlaceholderRenderer();
  const state = EditorState.create({
    doc,
    extensions: [documentTree, blockIndex, blockRenderers.of(placeholder)],
  });
  assert.deepEqual(
    state.field(blockIndex).map((block) => block.kind),
    ["frontmatter-placeholder"],
  );

  class FakeProperties extends WidgetType {
    override toDOM(): HTMLElement {
      return document.createElement("div");
    }
  }
  const withProperties = EditorState.create({
    doc,
    extensions: [
      documentTree,
      blockIndex,
      blockRenderers.of(placeholder),
      blockRenderers.of({
        kind: "properties",
        nodes: ["Frontmatter"],
        editing: "widget",
        match: (node) => node.name === "Frontmatter",
        widget: () => new FakeProperties(),
      }),
    ],
  });
  assert.deepEqual(
    withProperties.field(blockIndex).map((block) => block.kind),
    ["properties"],
  );
});

test("an opening fence with no closing fence leaves no block for Properties to replace", () => {
  const state = EditorState.create({
    doc: "---\n# Visible body",
    extensions: [
      documentTree,
      blockIndex,
      blockRenderers.of({
        kind: "properties",
        nodes: ["Frontmatter"],
        editing: "widget",
        match: (node) => node.name === "Frontmatter",
        widget: () => {
          throw new Error("no sheet is drawn");
        },
      }),
    ],
  });
  assert.deepEqual(state.field(blockIndex), []);
});

class UnmountedWidget extends WidgetType {
  override toDOM(): HTMLElement {
    throw new Error("not mounted");
  }
}

test("the block index follows a closing fence added or removed far below an unclosed opener", () => {
  const extensions = [
    markdownLanguageSupport(),
    documentTree,
    blockIndex,
    ...[
      ["properties", "Frontmatter"],
      ["heading", "ATXHeading1"],
    ].map(([kind, name]) =>
      blockRenderers.of({
        kind: kind!,
        nodes: [name!],
        editing: "widget",
        match: (node) => node.name === name,
        widget: () => new UnmountedWidget(),
      }),
    ),
  ];
  const indexed = (state: EditorState) =>
    state.field(blockIndex).map(({ from, to, kind }) => ({ from, to, kind }));
  // More than the 128 characters Lezer will not reuse across, with blank lines.
  const body = `${"word ".repeat(40)}\n\n${"more ".repeat(40)}\n\n# Heading\n\ntext\n`;
  let state = EditorState.create({ doc: `---\n${body}`, extensions });
  assert.deepEqual(
    indexed(state).map((block) => block.kind),
    ["heading"],
  );
  const end = state.doc.length;
  for (const changes of [
    { from: end, insert: "---\n" },
    { from: end, to: end + 4 },
    { from: end, insert: "...\n" },
  ]) {
    state = state.update({ changes }).state;
    const fresh = EditorState.create({ doc: state.doc, extensions });
    assert.deepEqual(indexed(state), indexed(fresh), JSON.stringify(changes));
  }
  assert.deepEqual(
    indexed(state).map((block) => block.kind),
    ["properties"],
  );
});

test("placeholder reserves near expanded Properties height so body does not jump when the sheet mounts", () => {
  // Two top-level keys: matches properties estimated-height floors (166).
  const doc = "---\ntitle: hi\nstatus: open\n---\n\n# Heading\n";
  assert.equal(frontmatterPlaceholderHeight(doc), 166);
  const placeholder = frontmatterPlaceholderRenderer();
  const end = doc.indexOf("\n#") + 1;
  const widget = placeholder.widget({
    from: 0,
    to: end,
    kind: "frontmatter-placeholder",
    source: doc.slice(0, end),
  });
  assert.equal(widget.estimatedHeight, 166);
});

test("placeholder ignores indented YAML continuations when counting rows", () => {
  const doc = "---\naliases:\n  - a\n  - b\n---\n";
  // One top-level key only (continuations ignored) → 134.5
  assert.equal(frontmatterPlaceholderHeight(doc), 134.5);
});

test("placeholder collapsed floor applies when the fence has no property rows", () => {
  assert.equal(frontmatterPlaceholderHeight("---\n---\n\n# Heading\n"), 69);
});

test("placeholder does not count # comment lines as properties", () => {
  const doc =
    "---\n# a note about the keys\ntitle: hi\n# another\nstatus: open\n---\n";
  // Same two rows as the comment-free fence (166).
  assert.equal(frontmatterPlaceholderHeight(doc), 166);
  assert.equal(
    frontmatterPlaceholderHeight("---\n# only a comment\n---\n"),
    69,
  );
});

test("placeholder does not count flush `- item` lines as properties", () => {
  // YAML allows a sequence at its key's indentation: `tags:` is one row.
  const doc = "---\ntags:\n- a\n- b\n-\n- c\ntitle: hi\n---\n";
  assert.equal(frontmatterPlaceholderHeight(doc), 166);
});

test("placeholder counts plain keys that only contain # or - characters", () => {
  // `-dash` and `a-b` are keys; `#` only comments out a whole line.
  const doc = "---\n-dash: 1\na-b: 2\n---\n";
  assert.equal(frontmatterPlaceholderHeight(doc), 166);
});

test("placeholder counts CRLF fences by top-level key only", () => {
  const doc = "---\r\n# c\r\ntitle: hi\r\ntags:\r\n- a\r\n  \r\n---\r\n";
  // Two rows: title and tags.
  assert.equal(frontmatterPlaceholderHeight(doc), 166);
});

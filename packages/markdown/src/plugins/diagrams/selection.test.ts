import test from "node:test";
import assert from "node:assert/strict";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { EditorState, Text } from "@codemirror/state";
import { markdownLanguageSupport } from "../../markdown/dialect";
import { fenceCode, labelRange, nextDiagramSourceMemory } from "./selection";

const SOURCE = `flowchart LR
  intake[Intake request] --> review[Review the draft]`;

const docOf = (text: string) => Text.of(text.split("\n"));

const slice = (range: { from: number; to: number } | undefined) =>
  range && SOURCE.slice(range.from, range.to);

test("a label selected in the diagram maps to its source", () => {
  assert.equal(slice(labelRange(SOURCE, "Intake request")), "Intake request");
});

test("a wrapped label, drawn as lines with no space between, still maps", () => {
  assert.equal(
    slice(labelRange(SOURCE, "Review thedraft")),
    "Review the draft",
  );
});

test("text written more than once, or not at all, maps to nothing", () => {
  assert.equal(labelRange(SOURCE, "e"), undefined);
  assert.equal(labelRange(SOURCE, "Publish"), undefined);
  assert.equal(labelRange(SOURCE, "  \n"), undefined);
});

test("a collapsed DOM selection still yields the last mermaid label", () => {
  const live = { from: 22, to: 36, text: "Intake request" };
  const remembered = nextDiagramSourceMemory({
    live,
    foreignSelection: false,
    doc: docOf(SOURCE),
    previous: undefined,
  });
  assert.deepEqual(remembered, live);
  assert.deepEqual(
    nextDiagramSourceMemory({
      live: undefined,
      foreignSelection: false,
      doc: docOf(SOURCE),
      previous: remembered,
    }),
    live,
  );
});

test("a later typographic label replaces a stale remembered passage", () => {
  const first = { from: 22, to: 36, text: "Intake request" };
  const second = { from: 49, to: 65, text: "Review the draft" };
  const remembered = nextDiagramSourceMemory({
    live: second,
    foreignSelection: false,
    doc: docOf(SOURCE),
    previous: first,
  });
  assert.deepEqual(remembered, second);
});

test("a typographic selection outside the diagram drops the memory", () => {
  assert.equal(
    nextDiagramSourceMemory({
      live: undefined,
      foreignSelection: true,
      doc: docOf(SOURCE),
      previous: { from: 22, to: 36, text: "Intake request" },
    }),
    undefined,
  );
});

test("a document change that moves the label drops the memory", () => {
  assert.equal(
    nextDiagramSourceMemory({
      live: undefined,
      foreignSelection: false,
      doc: docOf("flowchart LR\n  x[Other]"),
      previous: { from: 22, to: 36, text: "Intake request" },
    }),
    undefined,
  );
});

const QUOTED = `> \`\`\`mermaid
> flowchart LR
>   intake[Intake request] --> review[Review the draft]
> \`\`\`
`;

const LIST_ITEM = `- \`\`\`mermaid
  flowchart LR
    intake[Intake request] --> review[Review the draft]
  \`\`\`
`;

function stateWith(doc: string) {
  return EditorState.create({
    doc,
    extensions: [markdownLanguageSupport()],
  });
}

function firstCodeText(
  state: EditorState,
  position: number,
): { from: number; to: number; count: number } | undefined {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (
      let node: SyntaxNode | null = tree.resolveInner(position, side);
      node;
      node = node.parent
    ) {
      if (node.name === "FencedCode") {
        const codes = node.getChildren("CodeText");
        const first = codes[0];
        return first
          ? { from: first.from, to: first.to, count: codes.length }
          : undefined;
      }
    }
  }
  return undefined;
}

function laterLabelInFence(doc: string, title: string) {
  const state = stateWith(doc);
  const position = doc.indexOf("flowchart");
  assert.ok(position >= 0, title);
  const first = firstCodeText(state, position);
  assert.ok(first, title);
  // The first CodeText only is the opening line, so a later label is missed.
  assert.equal(first.count, 2, `${title} CodeText count`);
  const firstBody = state.sliceDoc(first.from, first.to);
  assert.equal(firstBody.trim(), "flowchart LR", `${title} first CodeText`);
  assert.equal(
    labelRange(firstBody, "Review the draft"),
    undefined,
    `${title} first CodeText has no later label`,
  );
  const range = fenceCode(state, position);
  assert.ok(range, title);
  const body = state.sliceDoc(range.from, range.to);
  const label = labelRange(body, "Review the draft");
  assert.ok(label, `${title} later label`);
  assert.equal(body.slice(label.from, label.to), "Review the draft");
}

test("a later-line label in a blockquoted fence maps to its source", () => {
  laterLabelInFence(QUOTED, "blockquote");
});

test("a later-line label in a list-item fence maps to its source", () => {
  laterLabelInFence(LIST_ITEM, "list item");
});

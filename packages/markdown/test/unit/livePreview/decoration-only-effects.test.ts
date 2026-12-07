import assert from "node:assert/strict";
import test from "node:test";
import {
  EditorState,
  StateEffect,
  type Extension,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { WidgetType } from "@codemirror/view";
import { SearchQuery, search, setSearchQuery } from "@codemirror/search";
import {
  blockIndex,
  renderRevision,
} from "../../../src/plugins/livePreview/blocks";
import { documentTree } from "../../../src/plugins/livePreview/document-tree";
import { renderInvalidations } from "../../../src/plugins/livePreview/invalidation";
import { blockRenderers } from "../../../src/plugins/livePreview/registry";
import { blockDecorations } from "../../../src/plugins/livePreview/viewport-decorations";
import { hunkField, setHunks } from "../../../src/plugins/gitGutter/hunks";
import { peekState, setPeek } from "../../../src/plugins/gitGutter/peek";
import { blameField, setBlame } from "../../../src/plugins/gitBlame/state";
import {
  blameIdentityField,
  setBlameIdentity,
} from "../../../src/plugins/gitBlame/blameWidget";
import {
  flashingHighlights,
  setFlashing,
} from "../../../src/plugins/links/target-highlight";
import {
  markerState,
  setMarkers,
} from "../../../src/plugins/markers/view-state";

// Block visits, not widgets built: a full decoration pass calls every
// block's `showSource`, but reuses each block's cached widget, so a count of
// constructed widgets (decoration-cost.test.ts) stays at zero for it.
let visits = 0;
class QuoteWidget extends WidgetType {
  toDOM(): HTMLElement {
    throw new Error("Not mounted in a unit test");
  }
}
const decorations = blockDecorations((error) => {
  throw error;
});
const BLOCKS = 300;
const doc = Array.from({ length: BLOCKS }, (_, i) => `> quote ${i}`).join(
  "\n\n",
);

function noteWith(...fields: Extension[]): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      documentTree,
      renderRevision,
      blockIndex,
      decorations,
      blockRenderers.of({
        kind: "Blockquote",
        editing: "reveal",
        match: (node) => node.name === "Blockquote",
        showSource: () => (visits++, false),
        widget: () => new QuoteWidget(),
      }),
      fields,
    ],
  });
}

const note = noteWith(
  hunkField,
  peekState,
  blameField,
  blameIdentityField,
  markerState,
  flashingHighlights(),
);

/** The block visits one transaction costs once its state is computed. */
function visitsFor(
  state: EditorState,
  spec: TransactionSpec,
): { visited: number; tr: Transaction } {
  const tr = state.update(spec);
  visits = 0;
  void tr.state;
  return { visited: visits, tr };
}

const unknownEffect = StateEffect.define<null>();

test("an effect that only feeds a plugin's own decorations visits no block and invalidates nothing", () => {
  const effects = {
    setHunks: setHunks.of([]),
    setPeek: setPeek.of(null),
    setBlame: setBlame.of(null),
    setBlameIdentity: setBlameIdentity.of(undefined),
    setFlashing: setFlashing.of({ from: 0, to: 3 }),
    setMarkers: setMarkers.of([]),
  };
  for (const [name, effect] of Object.entries(effects)) {
    const { visited, tr } = visitsFor(note, { effects: effect });
    assert.equal(visited, 0, `${name} visited ${visited} blocks`);
    assert.deepEqual(renderInvalidations(tr), [], name);
    assert.equal(tr.state.field(decorations), note.field(decorations), name);
  }
});

test("an effect nobody registered still redraws every block, alone or beside a registered one", () => {
  for (const effects of [
    [unknownEffect.of(null)],
    [setHunks.of([]), unknownEffect.of(null)],
  ]) {
    const { visited, tr } = visitsFor(note, { effects });
    assert.ok(
      visited >= BLOCKS,
      `${visited} visits for ${effects.length} effects`,
    );
    assert.deepEqual(renderInvalidations(tr), [
      { fromLine: 1, toLine: doc.split("\n").length, reason: "metadata" },
    ]);
  }
});

test("an effect is exempt only where the field that consumes it is installed", () => {
  const { visited } = visitsFor(noteWith(), { effects: setHunks.of([]) });
  assert.ok(visited >= BLOCKS, `${visited} visits without the hunk field`);
});

test("Find's query effect redraws every block: it can change display math's source without moving the selection", () => {
  const { visited, tr } = visitsFor(noteWith(search()), {
    effects: setSearchQuery.of(new SearchQuery({ search: "quote" })),
  });
  assert.ok(visited >= BLOCKS, `${visited} visits for a query change`);
  assert.equal(renderInvalidations(tr)[0]?.reason, "metadata");
});

test("a registered effect beside a caret move redraws only the blocks the caret enters or leaves", () => {
  const { visited, tr } = visitsFor(note, {
    effects: setHunks.of([]),
    selection: { anchor: doc.indexOf("quote 150") },
  });
  assert.ok(visited <= 4, `${visited} visits for a caret move`);
  assert.deepEqual(
    renderInvalidations(tr).map(({ reason }) => reason),
    ["selection", "selection"],
  );
});

test("a registered effect beside an edit invalidates the edit's lines, not every line", () => {
  const { visited, tr } = visitsFor(note, {
    effects: setHunks.of([]),
    changes: { from: doc.length, insert: "!" },
  });
  assert.ok(visited <= 4, `${visited} visits for an edit at the end`);
  assert.ok(
    renderInvalidations(tr).every(({ reason }) => reason !== "metadata"),
  );
});

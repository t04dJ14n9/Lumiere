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
import { ensureSyntaxTree } from "@codemirror/language";
import { noteFind, setFindQuery } from "../../../src/shared/note-find";
import {
  blockIndex,
  renderRevision,
} from "../../../src/plugins/livePreview/blocks";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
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

function stateOf(text: string, ...fields: Extension[]): EditorState {
  return EditorState.create({
    doc: text,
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

const noteWith = (...fields: Extension[]) => stateOf(doc, ...fields);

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

/** The block decoration that starts at `from`: where it ends, and the source its widget draws. */
function drawnAt(state: EditorState, from: number) {
  let drawn: { to: number; source: string } | undefined;
  state.field(decorations).between(from, from, (start, to, value) => {
    const widget = value.spec.widget as { block: { source: string } };
    if (start === from) {
      drawn = { to, source: widget.block.source };
    }
  });
  return drawn;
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
  const { visited, tr } = visitsFor(noteWith(noteFind), {
    effects: setFindQuery.of({
      search: "quote",
      replace: "",
      caseSensitive: false,
    }),
  });
  assert.ok(visited >= BLOCKS, `${visited} visits for a query change`);
  assert.equal(renderInvalidations(tr)[0]?.reason, "metadata");
});

test("a registered effect beside a caret move reveals the block the caret enters and draws the one it leaves", () => {
  const entered = doc.indexOf("> quote 150");
  const { visited, tr } = visitsFor(note, {
    effects: setHunks.of([]),
    selection: { anchor: entered + 2 },
  });
  assert.ok(visited <= 4, `${visited} visits for a caret move`);
  assert.deepEqual(
    renderInvalidations(tr).map(({ reason }) => reason),
    ["selection", "selection"],
  );
  // The caret starts in the first block, which shows its source.
  assert.equal(drawnAt(note, 0), undefined);
  assert.ok(drawnAt(note, entered));
  assert.ok(drawnAt(tr.state, 0), "the block it left is drawn again");
  assert.equal(drawnAt(tr.state, entered), undefined, "the one it entered");
  assert.ok(drawnAt(tr.state, doc.indexOf("> quote 75")));
});

test("a registered effect beside an edit draws the edited block's new extent and the blocks after it", () => {
  const start = doc.indexOf("> quote 150");
  const end = start + "> quote 150".length;
  const { visited, tr } = visitsFor(note, {
    effects: setHunks.of([]),
    changes: { from: end, insert: "!" },
  });
  assert.ok(visited <= BLOCKS, `${visited} visits for an edit`);
  assert.ok(
    renderInvalidations(tr).every(({ reason }) => reason !== "metadata"),
  );
  assert.deepEqual(drawnAt(note, start), { to: end, source: "> quote 150" });
  assert.deepEqual(drawnAt(tr.state, start), {
    to: end + 1,
    source: "> quote 150!",
  });
  const last = doc.lastIndexOf("> quote 299");
  assert.deepEqual(drawnAt(tr.state, last + 1), {
    to: doc.length + 1,
    source: "> quote 299",
  });
});

test("a parse that advanced since the last transaction is drawn when a registered effect is the first to see it", () => {
  const long = Array.from({ length: 7000 }, (_, i) => `> quote ${i}`).join(
    "\n\n",
  );
  const state = stateOf(long, markdownLanguageSupport(), hunkField);
  const indexed = state.field(blockIndex).length;
  assert.ok(indexed < 7000, `${indexed} blocks parsed when the note opens`);
  // As CodeMirror's background parse would: progress not yet published.
  ensureSyntaxTree(state, long.length, 1e9);
  const tr = state.update({ effects: setHunks.of([]) });
  const blocks = tr.state.field(blockIndex);
  assert.ok(blocks.length > indexed, `${blocks.length} blocks indexed`);
  assert.equal(renderInvalidations(tr)[0]?.reason, "metadata");
  // Every block but the first, which shows its source, is drawn.
  assert.equal(tr.state.field(decorations).size, blocks.length - 1);
  assert.ok(drawnAt(tr.state, blocks.at(-1)!.from));
});

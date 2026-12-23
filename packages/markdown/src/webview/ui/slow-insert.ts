import {
  ChangeSet,
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type SelectionRange,
  type Text,
} from "@codemirror/state";
import { BlockType, ViewPlugin, type EditorView } from "@codemirror/view";
import { insertEmbed } from "../../attachments";
import { difference } from "../../shared/document/wire";

/**
 * Insert what `make` resolves to (converted HTML, the embed of a file being
 * saved) over the selection, or at `at`. Typing meanwhile does not lose it:
 * it goes where it was made, mapped through the edits since, and never over
 * text the reader wrote. Nothing is written for undefined, or into a view
 * that has closed. A drop on a rendered block (a table, a callout) gets a
 * paragraph after it: inside its source it would break the block.
 */
export async function insertWhenReady(options: {
  view: EditorView;
  make(): Promise<string | undefined>;
  isLive(): boolean;
  userEvent: "input.paste" | "input.drop";
  /** Where a drop landed; without it, the selection is replaced. */
  at?: number;
}): Promise<boolean> {
  const { view, make, isLive, userEvent } = options;
  const blockEnd =
    options.at === undefined ? undefined : widgetEnd(view, options.at);
  const before = view.state;
  const edits = editsSince(view);
  let text: string | undefined;
  try {
    text = await make();
  } finally {
    edits.stop();
  }
  if (text === undefined || !isLive()) {
    return false;
  }
  // A view without the tracker (a table cell's editor) is compared instead;
  // its text is one cell.
  const changesSince = () =>
    edits.changes() ??
    difference(before.doc.toString(), view.state.doc.toString());
  const insertion = { before, changesSince, text, userEvent };
  if (blockEnd === undefined) {
    insertInline(view, { ...insertion, at: options.at });
  } else {
    insertParagraph(view, { ...insertion, at: blockEnd });
  }
  return true;
}

interface Insertion {
  /** The state the insertion was made in. */
  before: EditorState;
  /** The edits made since. */
  changesSince(): ChangeSet;
  text: string;
  userEvent: string;
}

/** Over the selection of `before`, or at `at`. */
function insertInline(
  view: EditorView,
  options: Insertion & { at: number | undefined },
): void {
  const { before, changesSince, text, userEvent, at } = options;
  const unchanged = view.state.doc === before.doc;
  if (
    at === undefined &&
    unchanged &&
    view.state.selection.eq(before.selection)
  ) {
    view.dispatch({
      ...view.state.replaceSelection(text),
      userEvent,
      scrollIntoView: true,
    });
    return;
  }
  if (at !== undefined && unchanged) {
    view.dispatch({
      changes: { from: at, insert: text },
      selection: { anchor: at + text.length },
      userEvent,
      scrollIntoView: true,
    });
    return;
  }
  view.dispatch({
    changes: mappedInsert({
      before,
      ranges:
        at === undefined
          ? before.selection.ranges
          : [EditorSelection.cursor(at)],
      now: view.state.doc,
      edits: changesSince(),
      text,
    }),
    userEvent,
  });
}

/** The end of the block at `pos`, when it is drawn as a widget. */
function widgetEnd(view: EditorView, pos: number): number | undefined {
  const block = view.lineBlockAt(pos);
  const parts = Array.isArray(block.type) ? block.type : [block];
  return parts.some((part) => part.type === BlockType.WidgetRange)
    ? block.to
    : undefined;
}

function insertParagraph(
  view: EditorView,
  { before, changesSince, text, userEvent, at }: Insertion & { at: number },
): void {
  const unchanged = view.state.doc === before.doc;
  const pos = unchanged ? at : changesSince().mapPos(at, -1);
  const edit = insertEmbed(view.state.doc.toString(), pos, text);
  view.dispatch({
    changes: edit,
    selection: { anchor: edit.from + edit.insert.length },
    userEvent,
    scrollIntoView: true,
  });
}

/**
 * The insertion's changes in `now` for the ranges of `before` it was made
 * over. A range keeps being replaced only while it still holds the same
 * text; one the reader edited takes the text before their edit instead.
 */
function mappedInsert(options: {
  before: EditorState;
  ranges: readonly SelectionRange[];
  now: Text;
  edits: ChangeSet;
  text: string;
}): ChangeSpec[] {
  const { before, ranges, now, edits, text } = options;
  return ranges.map((range) => {
    // assoc -1: text typed at the caret comes after what was inserted there.
    const from = edits.mapPos(range.from, -1);
    const to = edits.mapPos(range.to, -1);
    const selected = before.doc.sliceString(range.from, range.to);
    const isIntact =
      to - from === selected.length && now.sliceString(from, to) === selected;
    return { from, to: isIntact ? to : from, insert: text };
  });
}

/** Views whose edits reach pending insertions, with their listeners. */
const trackedViews = new WeakMap<EditorView, Set<(edits: ChangeSet) => void>>();

/**
 * Reports a view's edits to its pending insertions, so one maps its place
 * through exactly what was typed (a text comparison can merge two nearby
 * edits and misplace it).
 */
export const pasteEditTracker = ViewPlugin.define((view) => {
  trackPasteEdits(view);
  return {
    update(update) {
      if (update.docChanged) {
        reportPasteEdits(update.view, update.changes);
      }
    },
    destroy() {
      trackedViews.delete(view);
    },
  };
});

export function trackPasteEdits(view: EditorView): void {
  trackedViews.set(view, new Set());
}

export function reportPasteEdits(view: EditorView, edits: ChangeSet): void {
  for (const listener of trackedViews.get(view) ?? []) {
    listener(edits);
  }
}

/** The edits made to `view` from now until `stop`, if they are tracked. */
function editsSince(view: EditorView): {
  changes(): ChangeSet | undefined;
  stop(): void;
} {
  const listeners = trackedViews.get(view);
  if (!listeners) {
    return { changes: () => undefined, stop() {} };
  }
  let combined = ChangeSet.empty(view.state.doc.length);
  const listener = (edits: ChangeSet) => {
    combined = combined.compose(edits);
  };
  listeners.add(listener);
  return { changes: () => combined, stop: () => listeners.delete(listener) };
}

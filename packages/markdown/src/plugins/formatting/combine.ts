import {
  EditorSelection,
  type ChangeSet,
  type EditorState,
  type SelectionRange,
} from "@codemirror/state";

/** What toggling one range alone would do. */
export interface RangeToggle {
  set: ChangeSet;
  range: SelectionRange;
}

/**
 * One toggle for every range, decided as Obsidian 1.16 does: the format is
 * applied unless every range already has it, ranges that make the same edit
 * (carets in one word or one span) make it once, and a range in text that the
 * one before it already changes makes none.
 */
export function combineToggles(
  state: EditorState,
  toggle: (range: SelectionRange) => RangeToggle,
): { changes: ChangeSet; selection: EditorSelection } {
  const alone = state.selection.ranges.map(toggle);
  const applies = alone.some(({ set }) => adds(set));
  const all = new Map<string, Edit>();
  let end = 0;
  const toggles = state.selection.ranges.map((range, index) => {
    const own = [...edits(alone[index]!.set)];
    const overlaps = own.some(([key, { from }]) => from < end && !all.has(key));
    if (overlaps || (applies && !adds(alone[index]!.set))) {
      return { set: state.changes([]), range };
    }
    for (const [key, edit] of own) {
      all.set(key, edit);
      end = Math.max(end, edit.to);
    }
    return alone[index]!;
  });
  const ranges = toggles.map(({ set, range }) => {
    const own = edits(set);
    const others = state.changes(
      [...all].filter(([key]) => !own.has(key)).map(([, edit]) => edit),
    );
    return range.map(others.map(set));
  });
  return {
    changes: state.changes([...all.values()]),
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
  };
}

/** A removal only ever shortens the stretch it replaces. */
function adds(set: ChangeSet): boolean {
  let added = false;
  set.iterChanges((from, to, ...[, , inserted]) => {
    added ||= inserted.length > 0 && inserted.length >= to - from;
  });
  return added;
}

interface Edit {
  from: number;
  to: number;
  insert: string;
}

function edits(set: ChangeSet): Map<string, Edit> {
  const found = new Map<string, Edit>();
  set.iterChanges((from, to, ...[, , inserted]) => {
    const insert = inserted.toString();
    found.set(JSON.stringify([from, to, insert]), { from, to, insert });
  });
  return found;
}

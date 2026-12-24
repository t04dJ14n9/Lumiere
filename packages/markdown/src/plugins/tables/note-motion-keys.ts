import {
  cursorDocEnd,
  cursorDocStart,
  cursorPageDown,
  cursorPageUp,
  selectDocEnd,
  selectDocStart,
  selectPageDown,
  selectPageUp,
} from "@codemirror/commands";
import type { Command, KeyBinding } from "@codemirror/view";

/** Run `command` in the note, from the table's near edge in `direction`. */
export type NoteMotion = (direction: -1 | 1, command: Command) => boolean;

/**
 * The keys that move through the whole note, or a page of it: as in Obsidian,
 * they leave a cell rather than move within its one line.
 */
export function noteMotionKeys(move: NoteMotion): KeyBinding[] {
  const motions = [
    [{ key: "Mod-Home" }, -1, cursorDocStart, selectDocStart],
    [{ mac: "Cmd-ArrowUp" }, -1, cursorDocStart, selectDocStart],
    [{ key: "Mod-End" }, 1, cursorDocEnd, selectDocEnd],
    [{ mac: "Cmd-ArrowDown" }, 1, cursorDocEnd, selectDocEnd],
    [{ key: "PageUp" }, -1, cursorPageUp, selectPageUp],
    [{ mac: "Ctrl-ArrowUp" }, -1, cursorPageUp, selectPageUp],
    [{ key: "PageDown" }, 1, cursorPageDown, selectPageDown],
    [{ mac: "Ctrl-ArrowDown" }, 1, cursorPageDown, selectPageDown],
  ] as const;
  return motions.map(([keys, direction, cursor, select]) => ({
    ...keys,
    run: () => move(direction, cursor),
    shift: () => move(direction, select),
    preventDefault: true,
    stopPropagation: true,
  }));
}

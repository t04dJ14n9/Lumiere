import { runNavigation } from "./navigation";
import type { EditorState, Extension } from "@codemirror/state";
import { Decoration, EditorView, keymap, showPanel } from "@codemirror/view";
import type {
  Command,
  DecorationSet,
  KeyBinding,
  Panel,
} from "@codemirror/view";
import {
  clearFindMarks,
  findAllMatches,
  highlightedMatches,
  markedFindMatch,
  noteFind,
  noteFindState,
  setFindOpen,
} from "../../shared/note-find";
import { closeFind, stepFind } from "./find-commands";
import { FindPanel } from "./find-panel";

/** Open the in-note Find (or Replace) bar; used by Mod-f/h keymaps and BH-023/025 capture. */
export function openFind(view: EditorView, replace = false): boolean {
  if (!noteFindState(view.state).isOpen) {
    view.dispatch({ effects: setFindOpen.of(true) });
  }
  FindPanel.of(view)?.show(replace);
  return true;
}

function open(replace: boolean): Command {
  return (view) => openFind(view, replace);
}

/** With the bar closed, the last search again; with none yet, the bar. */
function repeatFind(view: EditorView, reverse: boolean): boolean {
  return noteFindState(view.state).query.search
    ? runNavigation(view, () => stepFind(view, reverse))
    : openFind(view);
}

function step(reverse = false): Command {
  return (view) =>
    FindPanel.of(view)?.next(reverse) ?? repeatFind(view, reverse);
}

/** Find and replace bindings; Escape is handled by the bar itself. */
export const findKeymap: readonly KeyBinding[] = [
  { key: "Mod-f", run: open(false), preventDefault: true },
  { key: "Mod-h", run: open(true), preventDefault: true },
  // macOS only: Obsidian's and VS Code's Replace there (Cmd+H hides the app).
  { mac: "Mod-Alt-f", run: open(true), preventDefault: true },
  {
    key: "Mod-g",
    run: step(),
    shift: step(true),
    preventDefault: true,
  },
  {
    key: "F3",
    run: step(),
    shift: step(true),
    preventDefault: true,
  },
];

const matchMark = Decoration.mark({ class: "cm-searchMatch" });
const currentMark = Decoration.mark({
  class: "cm-searchMatch cm-searchMatch-selected",
});

/** The current match, and after Find all every other one. */
function highlights(state: EditorState): DecorationSet {
  const current = markedFindMatch(state);
  const others = findAllMatches(state).filter(
    (match) => match.from !== current?.from,
  );
  return Decoration.set(
    [
      ...others.map(({ from, to }) => matchMark.range(from, to)),
      ...(current ? [currentMark.range(current.from, current.to)] : []),
    ],
    true,
  );
}

const createFindPanel = (view: EditorView): Panel => new FindPanel(view);

export function findExtension(): Extension {
  return [
    noteFind,
    showPanel.from(noteFind, ({ isOpen }) => (isOpen ? createFindPanel : null)),
    EditorView.decorations.compute([noteFind], highlights),
    keymap.of(findKeymap),
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (event.key === "Escape" && noteFindState(view.state).isOpen) {
          closeFind(view, false);
          return true;
        }
        return false;
      },
      // At the click and not at the press: the source a match shows must not
      // move away under the pointer before the caret is placed.
      click(event, view) {
        const isMarked = highlightedMatches(view.state).length > 0;
        if (isMarked && !event.defaultPrevented) {
          view.dispatch({ effects: clearFindMarks.of(null) });
        }
        return false;
      },
    }),
  ];
}

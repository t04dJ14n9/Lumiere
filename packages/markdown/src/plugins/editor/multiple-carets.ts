import { EditorState } from "@codemirror/state";
import { EditorView, rectangularSelection } from "@codemirror/view";

/**
 * More than one caret, as in Obsidian and VS Code: Alt-click adds one, and a
 * Shift+Alt drag or a middle-button drag selects a column. A middle click on a
 * link never reaches here: the link takes it and opens. On Linux the middle
 * button is left to the browser, which pastes the selection clipboard with it;
 * taking the press for a column would end that paste.
 */
export const multipleCarets = [
  EditorState.allowMultipleSelections.of(true),
  // Not with Shift: a column drag replaces the selection, it does not add to it.
  EditorView.clickAddsSelectionRange.of(
    (event) =>
      event.altKey && !event.shiftKey && !event.metaKey && !event.ctrlKey,
  ),
  rectangularSelection({
    eventFilter: (event) =>
      (event.button === 1 &&
        !/Linux/u.test(event.view?.navigator.platform ?? "")) ||
      (event.button === 0 && event.altKey && event.shiftKey),
  }),
];

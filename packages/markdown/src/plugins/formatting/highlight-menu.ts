import { ViewPlugin, type EditorView } from "@codemirror/view";
import {
  HIGHLIGHT_COLOURS,
  highlightColourAt,
  type HighlightColour,
} from "../../markdown/dialect/highlight";
import type { Menu, MenuItem } from "../editor/api";
import { colourOptions } from "./highlight-suggest";
import { t } from "@workshop/l10n";

/** The dot Live Preview draws for a highlight's emoji; the colour list has its own. */
const SWATCH = ".cm-content .md-highlight-swatch";

/** Recolour the highlight whose emoji is at `at`, or (Default) remove its colour. */
export function highlightColourItems(view: EditorView, at: number): MenuItem[] {
  const current = () => highlightColourAt(view.state.sliceDoc(at, at + 2));
  const opened = current();
  return colourOptions().map(({ label, swatch }) => ({
    label,
    checked: swatch === opened,
    run: () => {
      // The checked colour changes nothing, and the note can change on disk
      // while the menu is open.
      if (swatch === opened || current() !== opened) {
        return;
      }
      const emoji = HIGHLIGHT_COLOURS[swatch as HighlightColour] ?? "";
      view.dispatch({
        changes: { from: at, to: at + 2, insert: emoji },
        userEvent: "input",
      });
    },
  }));
}

/**
 * A plain click on a highlight's colour dot opens its colours, as in Obsidian.
 * The listeners are native: CodeMirror's skip events inside widgets.
 */
export function highlightSwatchMenu(menu: Menu) {
  return ViewPlugin.define((view) => {
    const events = new AbortController();
    const listen = (
      type: "mousedown" | "click",
      run: (swatch: HTMLElement, event: MouseEvent) => void,
    ) =>
      view.dom.addEventListener(
        type,
        (event) => {
          const swatch = (event.target as Element).closest<HTMLElement>(SWATCH);
          const isModified =
            event.shiftKey || event.ctrlKey || event.metaKey || event.altKey;
          if (swatch && event.button === 0 && !isModified) {
            event.preventDefault();
            run(swatch, event);
          }
        },
        { signal: events.signal },
      );
    // Keeping the press keeps the caret, and so the dot under the pointer.
    listen("mousedown", () => {});
    listen("click", (swatch, event) => {
      if (!view.state.readOnly && view.state.selection.main.empty) {
        menu.open(
          view.dom,
          highlightColourItems(view, view.posAtDOM(swatch)),
          { x: event.clientX, y: event.clientY },
          t("Highlight color"),
        );
      }
    });
    return { destroy: () => events.abort() };
  });
}

import { runNavigation } from "./navigation";
import type { Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import type { Command, KeyBinding } from "@codemirror/view";
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  openSearchPanel,
  search,
  searchPanelOpen,
} from "@codemirror/search";
import { FindPanel } from "./find-panel";

/** Open the in-note Find (or Replace) bar; used by Mod-f/h keymaps and BH-023/025 capture. */
export function openFind(view: EditorView, replace = false): boolean {
  if (!searchPanelOpen(view.state)) {
    openSearchPanel(view);
  }
  FindPanel.of(view)?.show(replace);
  return true;
}

function open(replace: boolean): Command {
  return (view) => openFind(view, replace);
}

function step(reverse = false): Command {
  return (view) =>
    FindPanel.of(view)?.next(reverse) ??
    runNavigation(view, () => (reverse ? findPrevious : findNext)(view));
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

/**
 * The bar floats over the top of the note: up to 72px with Replace, and more
 * once its rows wrap in a narrow pane.
 */
function revealMargin(view: EditorView): number {
  const barHeight = FindPanel.of(view)?.dom.offsetHeight ?? 0;
  return Math.max(80, barHeight + 16);
}

export function findExtension(): Extension {
  return [
    search({
      top: true,
      // SearchQuery.eq ignores `literal`, so the queries CodeMirror makes from
      // a selection must be literal too or they outlive the bar's own.
      literal: true,
      createPanel: (view) => new FindPanel(view),
      scrollToMatch: (range, view) =>
        EditorView.scrollIntoView(range, { yMargin: revealMargin(view) }),
    }),
    keymap.of(findKeymap),
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (event.key === "Escape" && searchPanelOpen(view.state)) {
          closeSearchPanel(view);
          return true;
        }
        return false;
      },
    }),
  ];
}

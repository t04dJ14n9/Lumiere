import { keymap } from "@codemirror/view";
import { deleteLine } from "@codemirror/commands";
import { selectNextOccurrence } from "@codemirror/search";
import { EditorSelection } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import type { EditorState, TransactionSpec } from "@codemirror/state";
import type { Context, Plugin } from "@workshop/core";
import type {} from "../editor/api";
import type {} from "../commands/api";
import type {} from "./api";
import { toggleComment } from "./comment";
import { clearInlineFormatting, toggleInline, wrapSelection } from "./inline";
import { toggleHighlightColour } from "./highlight-colour";
import { highlightColourSuggestion } from "./highlight-suggest";
import { highlightSwatchMenu } from "./highlight-menu";
import type {} from "../suggest/api";
import { HIGHLIGHT_COLOURS } from "../../markdown/dialect/highlight";
import type { HighlightColour } from "../../markdown/dialect/highlight";
import { fenceLines, lineEdit, linkEdit, ruleEdit, tagEdit } from "./lines";
import { addCursor } from "./cursors";
import { swapLine } from "./swap-lines";
import { linkPasteHandler } from "./paste-link";
import { pendingPairs } from "./pending-pair";
import { keepFormatKeys } from "./format-keys";
import { selectAllOccurrences } from "./select-occurrences";
import { selectionCoversTable } from "../../markdown/table-cell";

/** The commands that format selected table cells, and the marker each toggles. */
const CELL_FORMATS = new Map<string, string | null>([
  ["editor:toggle-bold", "**"],
  ["editor:toggle-italics", "*"],
  ["editor:toggle-strikethrough", "~~"],
  ["editor:toggle-highlight", "=="],
  ["editor:toggle-code", "`"],
  ["editor:clear-formatting", null],
]);

/** Commands whose Obsidian registrations check `inTableCell`. */
const REFUSE_IN_TABLE_CELL = new Set([
  "editor:toggle-bullet-list",
  "editor:toggle-numbered-list",
  "editor:toggle-blockquote",
  "editor:insert-codeblock",
]);

/**
 * A block command must not edit a table row, whichever way the selection runs,
 * nor rewrite the lines of a selection that runs across a table.
 */
function refuseInTableCell(run: Command): Command {
  return (view) => {
    if (selectionCoversTable(view.state)) {
      return false;
    }
    return run(view);
  };
}

export const formattingWebview: Plugin = {
  name: "formatting",
  inject: { required: ["editor", "commands", "menu"] },
  provides: ["formatting"],
  apply(ctx) {
    ctx.provide("formatting", {
      wrap: (marker, view, options) => wrapSelection(marker, options)(view),
      clear: clearInlineFormatting,
      toggle: toggleInline,
    });
    const commands = actOnCellSelection(ctx, formattingCommands());
    registerFormattingCommands(ctx, commands);
    const keyed = new Map([
      ...commands,
      ...actOnCellSelection(ctx, hotkeyCommands()),
    ]);
    registerFormattingKeys(ctx, keyed);
    registerFormatKeyOwnership(ctx, keyed);
    ctx.effect(() => ctx.editor.extend(linkPasteHandler));
    ctx.effect(() => ctx.editor.extend(highlightSwatchMenu(ctx.menu)));
    ctx.effect(() => ctx.editor.extend(pendingPairs));
    ctx.on("suggest/trigger", highlightColourSuggestion);
  },
};

/**
 * While cells are selected the note's caret sits wherever it was before, so no
 * command may edit at it: the inline formats go to the cells, the rest refuse.
 */
function actOnCellSelection(
  ctx: Context,
  commands: Map<string, Command>,
): Map<string, Command> {
  for (const [id, run] of commands) {
    commands.set(id, (view) => {
      const cells = ctx.bail("formatting/cellSelection");
      if (!cells) {
        return run(view);
      }
      const marker = CELL_FORMATS.get(id);
      if (marker === undefined) {
        return false;
      }
      cells.format(marker);
      return true;
    });
  }
  return commands;
}

/** The commands as their keys run them, where that differs from the menu. */
function hotkeyCommands(): Map<string, Command> {
  return new Map([
    ["editor:toggle-bold", wrapSelection("**", { fromKey: true })],
    ["editor:toggle-italics", wrapSelection("*", { fromKey: true })],
  ]);
}

export function formattingCommands(): Map<string, Command> {
  const commands = new Map<string, Command>();
  for (const [id, marker] of [
    ["bold", "**"],
    ["italics", "*"],
    ["strikethrough", "~~"],
    ["highlight", "=="],
    ["code", "`"],
  ]) {
    commands.set(`editor:toggle-${id}`, wrapSelection(marker!));
  }
  for (const colour of Object.keys(HIGHLIGHT_COLOURS) as HighlightColour[]) {
    commands.set(
      `editor:toggle-highlight-${colour}`,
      toggleHighlightColour(colour),
    );
  }
  commands.set("editor:toggle-comments", (view) => {
    if (view.state.readOnly) {
      return false;
    }
    view.dispatch(toggleComment(view.state));
    return true;
  });
  addLineCommands(commands);
  commands.set("editor:insert-link", (view) => {
    if (view.state.readOnly) {
      return false;
    }
    view.dispatch(linkEdit(view.state));
    return true;
  });
  commands.set("editor:insert-horizontal-rule", (view) => {
    if (view.state.readOnly) {
      return false;
    }
    view.dispatch(ruleEdit(view.state));
    return true;
  });
  commands.set("editor:swap-line-up", swapLine(-1));
  commands.set("editor:swap-line-down", swapLine(1));
  addEditingCommands(commands);
  for (const id of REFUSE_IN_TABLE_CELL) {
    const run = commands.get(id);
    if (run) {
      commands.set(id, refuseInTableCell(run));
    }
  }
  return commands;
}

/** Obsidian's other editing commands, measured against Obsidian. */
function addEditingCommands(commands: Map<string, Command>): void {
  const edit =
    (make: (state: EditorState) => TransactionSpec): Command =>
    (view) => {
      if (view.state.readOnly) {
        return false;
      }
      view.dispatch(make(view.state));
      return true;
    };
  commands.set(
    "editor:insert-codeblock",
    edit((s) => fenceLines(s, "```", "```")),
  );
  commands.set("editor:insert-tag", edit(tagEdit));
  // Obsidian's Delete paragraph is CodeMirror's delete-line command.
  commands.set("editor:delete-paragraph", deleteLine);
  commands.set("editor:add-cursor-above", addCursor(false));
  commands.set("editor:add-cursor-below", addCursor(true));
  // Clear formatting acts on a selection; a caret alone changes nothing.
  commands.set("editor:clear-formatting", (view) => {
    if (
      view.state.readOnly ||
      view.state.selection.ranges.every((r) => r.empty)
    ) {
      return false;
    }
    view.dispatch({
      ...view.state.changeByRange((range) => {
        if (range.empty) {
          return { range };
        }
        const { from, to } = withMarkersAround(view.state, range);
        const cleared = clearInlineFormatting(view.state.sliceDoc(from, to));
        return {
          changes: { from, to, insert: cleared },
          range: EditorSelection.range(from, from + cleared.length),
        };
      }),
      userEvent: "input",
    });
    return true;
  });
}

/** Capture Mod/Ctrl+B/I/D/Shift+L so Vim/host cannot steal format shortcuts (BH-024/028/037/038). */
function registerFormatKeyOwnership(
  ctx: Context,
  commands: Map<string, Command>,
): void {
  const bold = commands.get("editor:toggle-bold")!;
  const italics = commands.get("editor:toggle-italics")!;
  ctx.effect(() => {
    const view = ctx.editor.view;
    // Unit fixtures use a bare EventTarget as view.dom (no ownerDocument).
    const doc = view.dom.ownerDocument;
    if (!doc) {
      return () => {};
    }
    return keepFormatKeys(doc, (action) => {
      const active = ctx.bail("editor/activeView") ?? ctx.editor.view;
      if (action === "selectNext") {
        selectNextOccurrence(active);
        return;
      }
      if (action === "selectAllMatches") {
        selectAllOccurrences(active);
        return;
      }
      (action === "bold" ? bold : italics)(active);
    });
  });
}

function registerFormattingCommands(
  ctx: Context,
  commands: Map<string, Command>,
): void {
  for (const [id, run] of commands) {
    ctx.effect(() =>
      ctx.commands.register(id, () => {
        // A projected table cell edits through an inner view whose text has no
        // `|` markers. These block commands return false in a cell anyway, so
        // give them the document view: its caret and selection stay in the
        // table source and the guard can see them. Other commands keep the
        // active cell view.
        if (REFUSE_IN_TABLE_CELL.has(id)) {
          return run(ctx.editor.view);
        }
        return run(ctx.bail("editor/activeView") ?? ctx.editor.view);
      }),
    );
  }
}

/** Obsidian Set Heading 0–6 (BH-030). Host also binds ctrl/cmd+alt+N. */
function headingKeyBindings(commands: Map<string, Command>) {
  return Array.from({ length: 7 }, (_, level) => ({
    key: `Mod-Alt-${level}`,
    run: commands.get(`editor:set-heading-${level}`)!,
    stopPropagation: true,
  }));
}

function registerFormattingKeys(
  ctx: Context,
  commands: Map<string, Command>,
): void {
  ctx.effect(() =>
    ctx.editor.extend(
      keymap.of([
        // VS Code forwards webview keystrokes that reach the window to its
        // keybinding service, which would run the contributed Ctrl+B/I/K
        // binding a second time (or Cursor's Ctrl+I agent). Stopping
        // propagation keeps each shortcut in this one place.
        {
          key: "Mod-b",
          run: commands.get("editor:toggle-bold")!,
          stopPropagation: true,
        },
        {
          key: "Mod-i",
          run: commands.get("editor:toggle-italics")!,
          stopPropagation: true,
        },
        {
          key: "Mod-k",
          run: commands.get("editor:insert-link")!,
          stopPropagation: true,
        },
        {
          key: "Mod-/",
          run: commands.get("editor:toggle-comments")!,
          stopPropagation: true,
        },
        ...headingKeyBindings(commands),
        // VS Code's keys for more carets: Obsidian binds none.
        {
          key: "Mod-Alt-ArrowUp",
          run: commands.get("editor:add-cursor-above")!,
          stopPropagation: true,
        },
        {
          key: "Mod-Alt-ArrowDown",
          run: commands.get("editor:add-cursor-below")!,
          stopPropagation: true,
        },
        { key: "Mod-d", run: selectNextOccurrence, stopPropagation: true },
        {
          key: "Mod-Shift-l",
          run: selectAllOccurrences,
          stopPropagation: true,
        },
      ]),
    ),
  );
}

function addLineCommands(commands: Map<string, Command>): void {
  for (const [id, prefix] of [
    ["toggle-bullet-list", "- "],
    ["toggle-numbered-list", "1. "],
    ["toggle-blockquote", "> "],
    ...Array.from({ length: 7 }, (_, level) => [
      `set-heading-${level}`,
      level ? "#".repeat(level) + " " : "",
    ]),
  ]) {
    commands.set(`editor:${id}`, (view) => {
      if (view.state.readOnly) {
        return false;
      }
      view.dispatch(lineEdit(view.state, prefix!));
      return true;
    });
  }
}

const MARKERS = ["**", "__", "~~", "==", "*", "_", "`", "$"];

/**
 * The selection with any formatting markers right around it, as Obsidian's
 * Clear Formatting takes them: `a **‹b›** c` clears to `a ‹b› c`.
 */
function withMarkersAround(
  state: EditorState,
  range: { from: number; to: number },
): { from: number; to: number } {
  let { from, to } = range;
  for (let widened = true; widened;) {
    widened = false;
    for (const marker of MARKERS) {
      const size = marker.length;
      if (
        from >= size &&
        to + size <= state.doc.length &&
        state.sliceDoc(from - size, from) === marker &&
        state.sliceDoc(to, to + size) === marker
      ) {
        from -= size;
        to += size;
        widened = true;
        break;
      }
    }
  }
  return { from, to };
}

import type { Context, Plugin } from "@workshop/core";
import type {} from "../editor/api";
import type {} from "../document/api";
import type {} from "../dialect/api";
import { findMatchTouches } from "../livePreview/api";
import type {} from "../render/api";
import type {} from "../commands/api";
import type {} from "../formatting/api";
import type { VimService } from "../vim/api";
import type {} from "../links/api";
import type { PasteData } from "../pasteHtml/api";
import { protocol as editorProtocol } from "../editor/protocol";
import { ViewPlugin, keymap, type KeyBinding } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import {
  TableWidget,
  enableTableRetention,
  enterTable,
  enterTableAtSourcePosition,
  evictDisconnectedTables,
  stepIntoTable,
} from "./widget";
import {
  activeTables,
  tableActions,
  tableSelection,
  tableSelectionChanges,
} from "./state";
import type { TableEnvironment } from "./environment";
import { TableContent } from "./content";
import { tableCommands } from "./manifest";
import { insertTable, tableOperation } from "./commands";
import { openCellAfterFind } from "./find-exit";
import { vimTableEntry } from "./vim-entry";
import { keepBlankLineAboveTables } from "./blank-line-above";
import { listenForTableWheel } from "./scroll-input";
import { cellPointerOffset } from "./cell-pointer";
import { matchesEditableTable } from "./renderer-match";
import { reportingFailures } from "./menu";
import { cellsFollowNoteReadOnly } from "./cell-read-only";
import { tableNoteEdges } from "./note-edges";
import { pasteCellLine } from "./cell-copy";
import { focusAfterRemovedTable } from "./focus-lifetime";
import { t } from "@workshop/l10n";
export const tablesWebview: Plugin = {
  name: "tables",
  inject: {
    required: [
      "editor",
      "document",
      "markdown",
      "livePreview",
      "render",
      "commands",
      "menu",
      "rpc",
    ],
    optional: ["vim", "formatting", "links"],
  },
  apply(ctx) {
    const environment = createEnvironment(ctx);
    registerTableExtensions(ctx);
    registerTableWheelInput(ctx);
    registerVimTableEntry(ctx);
    registerTableRenderer(ctx, environment);
    registerTableSelection(ctx);
    registerTableCommands(ctx);
  },
};

function registerVimTableEntry(ctx: Context): void {
  ctx.effect(() => ctx.editor.extend(vimTableEntry(ctx.vim)));
  ctx.effect(() => ctx.editor.extend(openCellAfterFind));
}

function createEnvironment(ctx: Context): TableEnvironment {
  const content = new TableContent(ctx.editor.view, ctx.render, ctx.logger);
  ctx.effect(() => () => content.dispose());
  // Read once: the table widgets call these closures from the editor, which
  // can run while this plugin is stopping, when its context refuses reads.
  // An optional service coming or going restarts the plugin.
  const { document, vim, livePreview, formatting, menu, editor } = ctx;
  return {
    language: ctx.markdown.language(),
    selection: editor.selection,
    vim,
    links: ctx.links,
    inputGroups: () => {
      const groups = document.inputGroups?.((target) => vim?.mode(target));
      if (!groups) {
        throw new Error("Document input grouping is unavailable");
      }
      return groups;
    },
    disposeContent: (element) => content.disposeContent(element),
    renderContent: (element, source, offset) =>
      content.renderContent(element, source, offset),
    renderedSource: (element) => content.renderedSource(element),
    finishedSource: (element) => content.finishedSource(element),
    renderedText: (source, offset, host) =>
      content.renderedText(source, offset, host),
    moveContent: (element, offset) => content.moveContent(element, offset),
    position: (source, element, point) =>
      cellPointerOffset(source, element, point, livePreview.position),
    wrap: (marker, target, options) =>
      formatting?.wrap(marker, target, options) ?? false,
    canFormat: formatting !== undefined,
    toggleFormatting: (source, marker) =>
      formatting?.toggle(source, marker) ?? source,
    clearFormatting: (source) => formatting?.clear(source) ?? source,
    openMenu: (owner, items, point, report) => {
      let live = true;
      let stop: (() => void | Promise<void>) | undefined;
      const tableItems = reportingFailures(items, report);
      void ctx.pipeline("editor/selectionMenu", tableItems).then((items) => {
        if (live) {
          stop = menu.open(owner, items, point, t("Table actions"));
        }
      });
      return () => {
        live = false;
        void stop?.();
      };
    },
    ...clipboardAccess(ctx),
    cellHtml: cellRenderer(ctx),
    convertPaste: (data) => convertPaste(ctx, data),
  };
}

/** The browser's own clipboard commands, and the host's clipboard behind them. */
function clipboardAccess(
  ctx: Context,
): Pick<TableEnvironment, "browserCopy" | "copy" | "paste"> {
  const { clipboard, view } = ctx.editor;
  return {
    browserCopy: (command) => view.dom.ownerDocument.execCommand(command),
    copy: (text) =>
      clipboard.write(text).then(
        () => true,
        (error: unknown) => {
          ctx.logger.error("Copy failed", error);
          return false;
        },
      ),
    paste: () => clipboard.read(),
  };
}

/**
 * A cell's Markdown as HTML, for a copy's HTML flavour. Copy cannot wait, so
 * the sanitizer is fetched ahead; until it is here, raw HTML is copied as text.
 */
function cellRenderer(ctx: Context): TableEnvironment["cellHtml"] {
  let sanitize: ((html: string) => string) | undefined;
  void import("dompurify").then(({ default: purifier }) => {
    sanitize = (html) => purifier.sanitize(html);
  });
  const { renderer } = ctx.markdown;
  return (markdown) =>
    renderer
      .renderInline(markdown, sanitize ? { sanitize } : {})
      // A rendered note loads images by path; another program reads `src`.
      .replace(/(<img\b[^>]*?) data-resource=/g, "$1 src=");
}

/** The note's HTML paste conversion; without it the data is as it came. */
async function convertPaste(ctx: Context, data: PasteData): Promise<PasteData> {
  try {
    return await ctx.pipeline("paste/transform", data);
  } catch (error) {
    ctx.logger.warn("Paste failed", error);
    return data;
  }
}

function registerTableWheelInput(ctx: Context): void {
  const view = ctx.editor.view;
  ctx.effect(() =>
    listenForTableWheel(view.dom, () => ctx.emit("editor/scrollInput", view)),
  );
}

function registerTableExtensions(ctx: Context): void {
  ctx.effect(() =>
    ctx.editor.extend(
      [
        keymap.of([
          { key: "ArrowUp", run: (view) => enterTable(view, -1) },
          { key: "ArrowDown", run: (view) => enterTable(view, 1) },
          ...tableEdgeKeys(ctx.vim),
        ]),
        cellsFollowNoteReadOnly,
        tableClipboard,
        tableNoteEdges,
        // After the note edges, which may first move the caret off a table.
        pasteCellLine,
        blankLineAboveTables(ctx),
        tableActions.of((action) => {
          void ctx.commands.run(action);
        }),
        tableSelectionChanges.of((hasSelection) =>
          ctx.rpc.notify(
            editorProtocol,
            "selectionChanged",
            { hasSelection },
            { coalesce: true },
          ),
        ),
        focusAfterRemovedTable,
      ],
      { slot: "override" },
    ),
  );
}

/**
 * With cells selected the grid has the focus but not the DOM selection, so the
 * browser may send copy, cut and paste (from a menu) to the note's text.
 */
const tableClipboard = ViewPlugin.define((view) => {
  const events = new AbortController();
  const options = { capture: true, signal: events.signal };
  const route = (event: ClipboardEvent) =>
    activeTables.get(view)?.clipboard.route(event);
  for (const type of ["copy", "cut", "paste"] as const) {
    view.dom.ownerDocument.addEventListener(type, route, options);
  }
  return { destroy: () => events.abort() };
});

/**
 * Only where a table is drawn, and not for an input method's composition or a
 * Vim operator.
 */
function blankLineAboveTables(ctx: Context): Extension {
  const { livePreview, vim, editor } = ctx;
  return keepBlankLineAboveTables(() => {
    const mode = vim?.mode(editor.view);
    return (
      livePreview.mode === "livePreview" &&
      !editor.view.composing &&
      (!mode || mode.insertMode === true)
    );
  });
}

/** Every key that moves or deletes sideways across a line break. */
function tableEdgeKeys(vim: VimService | undefined): KeyBinding[] {
  const bind = (
    keys: KeyBinding,
    direction: -1 | 1,
    deletes: boolean,
  ): KeyBinding => ({
    ...keys,
    run: (view) => {
      // Outside insert mode Vim moves the caret itself (vim-entry.ts).
      const mode = vim?.mode(view);
      if (mode && !mode.insertMode) {
        return false;
      }
      return stepIntoTable(view, direction, deletes);
    },
  });
  return [
    bind({ key: "ArrowLeft" }, -1, false),
    bind({ key: "ArrowRight" }, 1, false),
    bind({ key: "Mod-ArrowLeft", mac: "Alt-ArrowLeft" }, -1, false),
    bind({ key: "Mod-ArrowRight", mac: "Alt-ArrowRight" }, 1, false),
    bind({ key: "Backspace" }, -1, true),
    bind({ key: "Shift-Backspace" }, -1, true),
    bind({ key: "Mod-Backspace", mac: "Alt-Backspace" }, -1, true),
    bind({ mac: "Cmd-Backspace" }, -1, true),
    bind({ key: "Delete" }, 1, true),
    bind({ key: "Mod-Delete", mac: "Alt-Delete" }, 1, true),
    // CodeMirror's Emacs-style keys on macOS move and delete the same way.
    bind({ mac: "Ctrl-b" }, -1, false),
    bind({ mac: "Ctrl-f" }, 1, false),
    bind({ mac: "Ctrl-h" }, -1, true),
    bind({ mac: "Ctrl-d" }, 1, true),
    bind({ mac: "Ctrl-k" }, 1, true),
  ];
}

function registerTableRenderer(
  ctx: Context,
  environment: TableEnvironment,
): void {
  // A new revision makes a mounted table re-render its cells when the
  // widgets are rebuilt, though its source did not change.
  let revision = 0;
  ctx.effect(() => enableTableRetention(environment));
  // Prepended: Live Preview rebuilds the widgets from its own listener for
  // this event, and they must be built with the new revision.
  ctx.on(
    "render/changed",
    () => {
      revision++;
      evictDisconnectedTables(environment);
    },
    { prepend: true },
  );
  ctx.effect(() =>
    ctx.livePreview.block({
      kind: "Table",
      nodes: ["Table"],
      editing: "widget",
      // As in Obsidian: neither the caret nor the focus does that.
      showSource: (state, { from, to }) => findMatchTouches(state, from, to),
      match: matchesEditableTable,
      widget: (block) => new TableWidget(block, revision, environment),
    }),
  );
}

function registerTableSelection(ctx: Context): void {
  const view = ctx.editor.view;
  ctx.on("editor/clearProjection", () => {
    const controller = activeTables.get(view);
    if (controller) {
      controller.close();
      controller.range = undefined;
      controller.highlight();
      activeTables.delete(view);
    }
  });
  ctx.on("editor/projectSelection", () => tableSelection(view));
  ctx.on(
    "paste/claim",
    (event) =>
      activeTables
        .get(view)
        ?.clipboard.pasting.claims(event as ClipboardEvent) || undefined,
  );
  ctx.on("editor/activeView", () => activeTables.get(view)?.editor);
  ctx.on("formatting/cellSelection", () => {
    const controller = activeTables.get(view);
    const range = controller?.range;
    return (
      range && {
        format: (marker) => controller.clipboard.formatCells(range, marker),
      }
    );
  });
}

function registerTableCommands(ctx: Context): void {
  const view = ctx.editor.view;
  ctx.effect(() =>
    ctx.commands.register("editor:insert-table", () => {
      if (view.state.readOnly) {
        return false;
      }
      const typing = view.hasFocus;
      view.dispatch(insertTable(view.state));
      // As in Obsidian, typing goes on in the first header cell. Source mode
      // draws no table, and the caret stays before it.
      if (typing) {
        enterTableAtSourcePosition(view, view.state.selection.main.head);
      }
      return true;
    }),
  );
  for (const [id] of tableCommands) {
    ctx.effect(() =>
      ctx.commands.register("editor:table-" + id, async () => {
        // The table writes its new source into this note's editor; refuse
        // before the controller starts (a sort first renders its keys).
        if (view.state.readOnly) {
          return false;
        }
        const controller = activeTables.get(view);
        const position = controller?.range?.head ?? controller?.active;
        if (!controller || !position) {
          return false;
        }
        const operation = tableOperation(id, controller.range ?? position);
        if (!operation) {
          return false;
        }
        await controller.execute(operation, position);
        return true;
      }),
    );
  }
}

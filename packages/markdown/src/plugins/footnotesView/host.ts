import type { Context, Plugin } from "@workshop/core";
import type {} from "../vault/api";
import { openNoteAt, type NoteJumps } from "../../shared/note-jump";
import { OPEN_COMMAND, SHOW_COMMAND, VIEW_ID } from "./commands";
import { FootnoteTree, type FootnoteJump } from "./tree";
import { FootnotesView } from "./view";
import { t } from "@workshop/l10n";

/**
 * The Footnotes view. It starts with the extension, not after the first
 * editor, so the view and Show Footnotes work for a reader who keeps notes
 * in VS Code's text editor; starting only registers them, and nothing is
 * read until the view is shown.
 */
export const footnotesViewHost: Plugin = {
  name: "footnotesView",
  inject: {
    required: [
      "hostCommands",
      "settings",
      "vaults",
      "editors",
      "views",
      "dialogs",
      "activeEditor",
    ],
  },
  apply(ctx) {
    const rows = new FootnoteTree((uri) => ctx.vaults.text(uri));
    const tree = ctx.views.tree(VIEW_ID, rows, { showCollapseAll: true });
    ctx.effect(() => () => tree.dispose());
    const view = new FootnotesView({
      rows,
      tree,
      vaults: ctx.vaults,
      activeEditor: ctx.activeEditor,
    });
    ctx.effect(() => () => view.dispose());
    registerUpdates(ctx, view);
    registerShow(ctx);
    registerRows(ctx, view);
    // A view VS Code restores open is visible before any event says so.
    if (tree.visible) {
      void view.refresh();
    }
    ctx.effect(() =>
      tree.onVisibilityChanged((visible) => {
        if (visible) {
          void view.refresh();
        }
      }),
    );
  },
};

function registerUpdates(ctx: Context, view: FootnotesView): void {
  ctx.effect(() => ctx.activeEditor.onNoteChanged(() => view.activeChanged()));
  ctx.on("vault/changed", (root, change) => view.vaultChanged(root, change));
  ctx.on("vault/resolved", (root) => view.vaultResolved(root));
}

/** Show Footnotes (Obsidian's `footnotes:open`): VS Code's own focus command for the view. */
function registerShow(ctx: Context): void {
  ctx.effect(() =>
    ctx.hostCommands.register(SHOW_COMMAND, () =>
      ctx.hostCommands.execute(`${VIEW_ID}.focus`),
    ),
  );
}

/**
 * A click on a row. A jump the list has not caught up with refreshes the
 * list instead. A note in VS Code's text editor is revealed in that editor;
 * any other opens in Lumiere.
 */
function registerRows(ctx: Context, view: FootnotesView): void {
  const jumps: NoteJumps = {
    vaults: ctx.vaults,
    settings: ctx.settings,
    dialogs: ctx.dialogs,
    logger: ctx.logger,
  };
  ctx.effect(() =>
    ctx.hostCommands.register(OPEN_COMMAND, async (argument) => {
      const jump = argument as FootnoteJump;
      if (!(await view.isCurrent(jump))) {
        await view.refresh();
        return;
      }
      if (await ctx.activeEditor.revealInTextEditor?.(jump.uri, jump.offset)) {
        return;
      }
      await openNoteAt(
        jumps,
        {
          uri: jump.uri,
          document: ctx.editors
            .all()
            .find((panel) => panel.document.uri === jump.uri)?.document,
        },
        jump.offset,
        {
          linksOff: t(
            "The Footnotes view jumps to footnotes through the Links plugin, which is off for this note.",
          ),
          failed: "The Footnotes view could not jump to the footnote",
        },
      );
    }),
  );
}

import {
  CodeMirror,
  Vim,
  getCM,
  vim,
  type CodeMirrorV,
} from "@replit/codemirror-vim";
import { EditorView } from "@codemirror/view";
import type { Context, Infer, Plugin } from "@workshop/core";
import type {} from "../editor/api";
import { dropCommentOperator } from "./comment-operator";
import type {} from "./api";
import type {} from "../commands/api";
import type { ViewDocument } from "../document/api";
import { vimCaretMode } from "./caret";
import { config } from "./manifest";
import { revealBlockMotion } from "./motion";
import { freezeRevealDuringVisual } from "./visual-reveal";
import { normalCaretAfterHostEdits } from "./normal-caret";
import { installVimKeyRouting } from "./key-routing";
import { installExAddressLeadingSpaceFix } from "./ex-address-space";
import { shareOuterStatusForCellDialogs } from "./cell-ex-status";
import { vimLineKeyboard } from "./keyboard";
import { insertIntoClickedSource } from "./click-insert";
import { protocol } from "./protocol";
import { vimStatusReporter, vimStatusText } from "./status";
import { setHostShowsMode, vimStatusPanel } from "./status-panel";
import {
  getVimListContinueHandler,
  setVimInsertCtrlWHandler,
} from "../../shared/vim-hooks";
import type {} from "../livePreview/api";

/** Live caret profile for the panel; reconfigure updates without remounting Vim. */
const caretProfiles = new WeakMap<
  Context,
  { profile: Infer<typeof config>["caretStyle"] }
>();

/** Whether the host's status bar shows the mode, per webview. */
const hostStatus = new WeakMap<Context, { shown: boolean }>();

/** Each webview has one editor; restore the library hooks when its fiber stops. */
export const vimWebview: Plugin<Infer<typeof config>> = {
  name: "vim",
  inject: {
    required: ["editor", "commands"],
    optional: ["livePreview", "document", "rpc"],
  },
  provides: ["vim"],
  config,
  reconfigure(ctx, options) {
    const slot = caretProfiles.get(ctx);
    if (!slot) {
      return false;
    }
    slot.profile = options.caretStyle;
    // The caret and the selection compare the profile on every update, so an
    // empty transaction redraws both.
    ctx.editor.view.dispatch({});
    return true;
  },
  apply(ctx, options) {
    caretProfiles.set(ctx, { profile: options.caretStyle });
    ctx.effect(() => () => {
      caretProfiles.delete(ctx);
    });
    registerVimService(ctx);
    registerVimUndoGroups(ctx);
    registerShortcutConsumer(ctx);
    registerNativeActions(ctx);
    registerExCommands(ctx);
    // Real Vim accepts `: 123`; vim-core does not — eat spaces after `:`.
    ctx.effect(() => installExAddressLeadingSpaceFix());
    registerVimExtension(ctx);
    registerHostStatus(ctx);
    // BH-021: default <C-p>→k steals Quick Open and races suggest Ctrl+P.
    releaseQuickOpenFromVim(ctx);
    // BH-029: default <C-a> increment steals Select All.
    releaseSelectAllFromVim(ctx);
    // Obsidian's Vim has no gc (toggle comment); vim-core's would differ.
    ctx.effect(() => dropCommentOperator());
    // BH-046: vim-core has foldCode but no za/zc/zo maps; wire Obsidian folds.
    installVimFoldKeys(ctx);
    // BH-047: INSERT Ctrl+[ must outdent (Obsidian), not Esc.
    installVimBracketIndentKeys(ctx);
    installVimCloseCtrlW(ctx);
    installVimSmartListContinue(ctx);
  },
};

function registerVimService(ctx: Context): void {
  const routing = installVimKeyRouting();
  ctx.effect(() => () => routing.destroy());
  ctx.provide("vim", {
    handoff(from, to) {
      const source = getCM(from);
      const target = getCM(to);
      return source && target ? routing.handoff(source, target) : () => {};
    },
    mode: (view) => getCM(view)?.state.vim ?? undefined,
    cm: (view) => getCM(view) ?? undefined,
    watchMode(view, changed) {
      const cm = getCM(view);
      cm?.on("vim-mode-change", changed);
      return () => cm?.off("vim-mode-change", changed);
    },
    extension: () => vimExtensions(ctx, false),
    sync(from, to) {
      const source = getCM(from)?.state.vim;
      const target = getCM(to);
      if (
        !source ||
        !target?.state.vim ||
        source.insertMode === target.state.vim.insertMode
      ) {
        return;
      }
      const selection = to.state.selection;
      if (source.insertMode) {
        Vim.handleKey(target, "i", "api");
      } else {
        Vim.exitInsertMode(target as CodeMirrorV, true);
      }
      if (!selection.eq(to.state.selection)) {
        to.dispatch({ selection });
      }
    },
  });
}

function registerVimUndoGroups(ctx: Context): void {
  // Table cells already pass vimMode into document.inputGroups(); the note
  // editor's primary InputGroups needs the same late binding so one insert
  // session is one host undo step (DESIGN.md §8.2).
  // document is optional here — absent until the note editor publishes it.
  const document = ctx.document as ViewDocument | undefined;
  const useVimMode = document?.useVimMode?.bind(document);
  if (!useVimMode) {
    return;
  }
  ctx.effect(() => {
    useVimMode((view) => getCM(view)?.state.vim ?? undefined);
    return () => useVimMode(() => undefined);
  });
}

function registerShortcutConsumer(ctx: Context): void {
  ctx.effect(() =>
    ctx.commands.register("vim:consume-host-shortcut", () => true),
  );
  // BH-034: host keybinding blocks files.newUntitledFile; replay <C-n> so
  // vim-core's keyToKey → j (and insert-mode completion) still run.
  ctx.effect(() =>
    ctx.commands.register("vim:handle-ctrl-n", () => {
      const cm = getCM(ctx.editor.view);
      if (cm) {
        Vim.handleKey(cm, "<C-n>", "api");
      }
      return true;
    }),
  );
}

function registerNativeActions(ctx: Context): void {
  const action = (name: string) => {
    void ctx.commands.run(name);
  };
  for (const name of ["undo", "redo", "save"] as const) {
    ctx.effect(() => {
      const previous = CodeMirror.commands[name];
      CodeMirror.commands[name] = () => action(name);
      return () => {
        CodeMirror.commands[name] = previous;
      };
    });
  }
}

function registerExCommands(ctx: Context): void {
  const action = (name: string) => {
    void ctx.commands.run(name);
  };
  // codemirror-vim has no public removeEx API. The closures are deactivated
  // on stop so disabled fibers cannot act through a lingering library entry.
  let live = true;
  ctx.effect(() => () => {
    live = false;
  });
  for (const [name, short, command] of [
    ["write", "w", "save"],
    ["quit", "q", "close"],
    ["wq", "wq", "saveClose"],
    ["x", "x", "saveClose"],
    ["undo", "u", "undo"],
    ["redo", "red", "redo"],
  ] as const) {
    ctx.effect(() => {
      Vim.defineEx(name, short, () => {
        if (live) {
          action(command);
        }
      });
      return () => {};
    });
  }
}

function registerVimExtension(ctx: Context): void {
  ctx.effect(() =>
    ctx.editor.extend(
      [
        vimExtensions(ctx, true),
        EditorView.domEventHandlers({
          beforeinput(event, view) {
            const mode = getCM(view)?.state.vim;
            if (
              mode &&
              !mode.insertMode &&
              ["insertText", "insertCompositionText"].includes(
                event.inputType,
              ) &&
              event.target === view.contentDOM
            ) {
              event.preventDefault();
              return true;
            }
            return false;
          },
        }),
      ],
      { slot: "override" },
    ),
  );
}

/**
 * Ask whether the host shows Vim's mode in its status bar. If it does, close
 * the note's Vim panel between prompts (status-panel.ts) and report the mode.
 */
function registerHostStatus(ctx: Context): void {
  const { rpc } = ctx;
  if (!rpc) {
    return;
  }
  const state = { shown: false };
  hostStatus.set(ctx, state);
  ctx.effect(() => {
    let live = true;
    const view = ctx.editor.view;
    void rpc.call(protocol, "statusBar", {}).then(
      (shown) => {
        if (!live || !shown) {
          return;
        }
        state.shown = true;
        view.dispatch({ effects: setHostShowsMode.of(true) });
        const cm = getCM(view);
        rpc.notify(
          protocol,
          "status",
          { text: vimStatusText(cm?.state.vim ?? undefined) },
          { coalesce: true },
        );
      },
      // An older or status-less host keeps Vim's own panel.
      () => {},
    );
    return () => {
      live = false;
      hostStatus.delete(ctx);
      state.shown = false;
    };
  });
}

/** `isNote`: the note editor, which owns the Vim panel; else a table cell. */
function vimExtensions(ctx: Context, isNote: boolean) {
  return [
    // Neither uses codemirror-vim's always-mounted status panel.
    vim({ status: false }),
    vimStatusReporter((_view, text) => {
      if (hostStatus.get(ctx)?.shown) {
        ctx.rpc?.notify(protocol, "status", { text }, { coalesce: true });
      }
    }),
    // Cells share the note's panel so : / ? dialogs mount there instead of
    // in a tiny in-cell panel (H1).
    isNote ? vimStatusPanel() : shareOuterStatusForCellDialogs(ctx.editor.view),
    vimLineKeyboard,
    insertIntoClickedSource,
    revealBlockMotion(ctx.livePreview),
    freezeRevealDuringVisual(),
    normalCaretAfterHostEdits,
    ctx.editor.caret({
      mode: (view) => {
        const cm = getCM(view);
        return vimCaretMode(cm?.state, Boolean(cm?.state.dialog));
      },
      profile: () => caretProfiles.get(ctx)?.profile ?? "obsidian",
      watch(view, refresh) {
        const cm = getCM(view);
        if (!cm) {
          return () => {};
        }
        // A pending operator emits a keypress without a selection or mode
        // transaction; the search and ex prompts signal `dialog`.
        const events = [
          "vim-mode-change",
          "vim-keypress",
          "vim-command-done",
          "dialog",
        ];
        for (const event of events) {
          cm.on(event, refresh);
        }
        return () => {
          for (const event of events) {
            cm.off(event, refresh);
          }
        };
      },
    }),
  ];
}

/** BH-046: map za/zc/zo/zM/zR onto VSCodian fold commands (gutter/Toggle Fold already work). */
function installVimFoldKeys(ctx: Context): void {
  ctx.effect(() => {
    const run = (id: string) => {
      void ctx.commands.run(id);
    };
    Vim.defineAction("vscodianToggleFold", () => {
      run("editor:toggle-fold");
    });
    Vim.defineAction("vscodianFoldMore", () => {
      run("editor:fold-more");
    });
    Vim.defineAction("vscodianFoldLess", () => {
      run("editor:fold-less");
    });
    Vim.defineAction("vscodianFoldAll", () => {
      run("editor:fold-all");
    });
    Vim.defineAction("vscodianUnfoldAll", () => {
      run("editor:unfold-all");
    });
    const maps: readonly (readonly [string, string])[] = [
      ["za", "vscodianToggleFold"],
      ["zc", "vscodianFoldMore"],
      ["zo", "vscodianFoldLess"],
      ["zM", "vscodianFoldAll"],
      ["zR", "vscodianUnfoldAll"],
    ];
    for (const [keys, name] of maps) {
      Vim.mapCommand(keys, "action", name, {}, {});
    }
    return () => {
      const anyMode = undefined as unknown as string;
      for (const [keys] of maps) {
        Vim.unmap(keys, anyMode);
      }
    };
  });
}

function installVimCloseCtrlW(ctx: Context): void {
  ctx.effect(() =>
    setVimInsertCtrlWHandler((view) => {
      const cm = getCM(view);
      if (cm) {
        Vim.handleKey(cm, "<C-w>", "api");
      }
    }),
  );
}

/**
 * Vim's `o` and `O` continue a list, quote or task as Enter does. The hook is
 * the one smart lists sets (`setVimListContinueHandler`); the test runs both.
 */
export function installVimSmartListContinue(ctx: Context): void {
  ctx.effect(() => {
    const previous = CodeMirror.commands.newlineAndIndentContinueComment;
    CodeMirror.commands.newlineAndIndentContinueComment = (cm: CodeMirror) => {
      if (getVimListContinueHandler()?.(cm.cm6)) {
        return;
      }
      CodeMirror.commands.newlineAndIndent(cm);
    };
    return () => {
      CodeMirror.commands.newlineAndIndentContinueComment = previous;
    };
  });
}

/** BH-047: drop vim-core <C-[>→<Esc>; editor capture outdents (indentationDom). */
function installVimBracketIndentKeys(ctx: Context): void {
  ctx.effect(() => {
    const anyMode = undefined as unknown as string;
    Vim.unmap("<C-[>", "insert");
    Vim.unmap("<C-[>", anyMode);
    return () => {
      Vim.map("<C-[>", "<Esc>", anyMode);
      Vim.map("<C-[>", "<Esc>", "insert");
    };
  });
}

/** Drop vim-core's <C-p>→k so host Quick Open / suggest Ctrl+P can run (BH-021). */
function releaseQuickOpenFromVim(ctx: Context): void {
  ctx.effect(() => {
    // Default <C-p>→k has no mode context; typings require a string.
    const anyMode = undefined as unknown as string;
    Vim.unmap("<C-p>", anyMode);
    return () => {
      // Restore the library default when this vim fiber stops.
      Vim.map("<C-p>", "k", anyMode);
    };
  });
}

/** Drop vim-core's <C-a> increment so Select All can run (BH-029). */
function releaseSelectAllFromVim(ctx: Context): void {
  ctx.effect(() => {
    const anyMode = undefined as unknown as string;
    Vim.unmap("<C-a>", anyMode);
    return () => {
      // Library default is an action map, not keyToKey; re-map via Ex.
      Vim.mapCommand(
        "<C-a>",
        "action",
        "incrementNumberToken",
        { increase: true, backtrack: false },
        { isEdit: true },
      );
    };
  });
}

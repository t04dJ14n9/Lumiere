import { moveActiveCompletionSelection } from "../../shared/completion-hooks";
import { keymap } from "@codemirror/view";
import type { Context, Plugin } from "@workshop/core";
import { protocol } from "./protocol";
import type { Commands } from "./api";
import { createCommands } from "./registry";
import { keepHistoryKeysInEditor, leavesNativeHistory } from "./history-keys";
import { keepToggleTextEditorKey } from "./toggle-text-editor-keys";
import { keepQuickOpenKey } from "./quick-open-keys";
import { keepCloseKey } from "./close-keys";
import { isVimInsertMode, runVimInsertCtrlW } from "../../shared/vim-hooks";
import {
  watchInspectors,
  type LayoutAction,
} from "../../webview/ui/inspector-layout";
import type {} from "../document/api";
import type {} from "../editor/api";
export const commandsWebview: Plugin = {
  name: "commands",
  inject: { required: ["rpc", "editor", "document"] },
  provides: ["commands"],
  apply(ctx) {
    const commands = createCommands();
    ctx.provide("commands", commands);
    const host = (action: Action) => hostAction(ctx, action);
    registerHostActions(ctx, commands, host);
    ctx.effect(() =>
      ctx.rpc.handle(protocol, "run", ({ command }) => commands.run(command)),
    );
    registerHostKeys(ctx, host);
    registerHistoryKeys(ctx, host);
    registerToggleTextEditorKey(ctx, host);
    registerQuickOpenKey(ctx, host);
    registerCloseKey(ctx, host);
    registerInspectorLayout(ctx, host);
  },
};

type Action =
  | "save"
  | "undo"
  | "redo"
  | "close"
  | "saveClose"
  | "openAsText"
  | "toggleTextEditor"
  | "quickOpen"
  | LayoutAction;

async function hostAction(ctx: Context, action: Action): Promise<boolean> {
  await ctx.document.flush();
  return ctx.rpc.call(protocol, "action", { action });
}

function registerHostActions(
  ctx: Context,
  commands: Commands,
  host: (action: Action) => Promise<boolean>,
): void {
  for (const action of [
    "save",
    "undo",
    "redo",
    "close",
    "saveClose",
    "openAsText",
    "toggleTextEditor",
    "quickOpen",
  ] as const) {
    ctx.effect(() => commands.register(action, () => host(action)));
  }
}

function trigger(
  ctx: Context,
  host: (action: Action) => Promise<boolean>,
  action: Action,
): boolean {
  void host(action).catch((error) => ctx.logger.error("Command failed", error));
  return true;
}

function registerHostKeys(
  ctx: Context,
  host: (action: Action) => Promise<boolean>,
): void {
  // Save stays on the CodeMirror keymap (with stopPropagation so VS Code's
  // webview forwarder does not run a second Save). Undo/redo are owned in
  // capture phase by registerHistoryKeys: the shell always preventDefaults and
  // forwards those keys, which raced with a bubble-only guard.
  ctx.effect(() =>
    ctx.editor.extend(
      keymap.of([
        {
          key: "Mod-s",
          run: () => trigger(ctx, host, "save"),
          preventDefault: true,
          stopPropagation: true,
        },
      ]),
      { slot: "override" },
    ),
  );
}

function registerHistoryKeys(
  ctx: Context,
  host: (action: Action) => Promise<boolean>,
): void {
  ctx.effect(() =>
    keepHistoryKeysInEditor(ctx.editor.view.dom.ownerDocument, (action) => {
      trigger(ctx, host, action);
    }),
  );
}

function registerToggleTextEditorKey(
  ctx: Context,
  host: (action: Action) => Promise<boolean>,
): void {
  // Capture-phase Mod/Ctrl+E so Vim cannot scroll-window (BH-003) and the
  // webview shell cannot race the host keybinding. Leaves native fields alone.
  ctx.effect(() =>
    keepToggleTextEditorKey(
      ctx.editor.view.dom.ownerDocument,
      () => {
        trigger(ctx, host, "toggleTextEditor");
      },
      leavesNativeHistory,
    ),
  );
}

function registerQuickOpenKey(
  ctx: Context,
  host: (action: Action) => Promise<boolean>,
): void {
  // Capture Mod/Ctrl+P (BH-021). Prefer an open suggest list via
  // moveCompletionSelection; otherwise host Quick Open. Vim also unmaps
  // <C-p>→k so normal-mode line-up cannot win first.
  ctx.effect(() => {
    const view = ctx.editor.view;
    return keepQuickOpenKey(
      view.dom.ownerDocument,
      () => {
        trigger(ctx, host, "quickOpen");
      },
      leavesNativeHistory,
      () => moveActiveCompletionSelection(false, view),
    );
  });
}

function registerCloseKey(
  ctx: Context,
  host: (action: Action) => Promise<boolean>,
): void {
  // Capture-phase Mod/Ctrl+W so Vim cannot start <C-w> window commands (BH-031)
  // and the webview shell cannot race the host keybinding. Leaves native fields alone.
  // BH-044: in Vim INSERT, <C-w> deletes the previous word (vim-core); do not Close.
  ctx.effect(() =>
    keepCloseKey(
      ctx.editor.view.dom.ownerDocument,
      () => {
        trigger(ctx, host, "close");
      },
      leavesNativeHistory,
      {
        isInsertMode: () => isVimInsertMode(ctx.editor.view),
        onInsertCtrlW: () => {
          runVimInsertCtrlW(ctx.editor.view);
        },
      },
    ),
  );
}

/**
 * A layout step has settled once the note has not resized for this long. Short:
 * the steps are only remembered once settled, so a note closed meanwhile (Ctrl+W
 * passes through the inspector) leaves that step's part closed.
 */
const LAYOUT_QUIET_MS = 60;
/** How long a step that moved nothing takes. */
const LAYOUT_IDLE_MS = 200;
/** The longest any step may take. */
const LAYOUT_MAX_MS = 1000;

function registerInspectorLayout(
  ctx: Context,
  host: (action: Action) => Promise<boolean>,
): void {
  const win = ctx.editor.view.dom.ownerDocument.defaultView;
  if (!win) {
    return;
  }
  ctx.effect(() =>
    watchInspectors(win.document, {
      run: host,
      size: () => ({ width: win.innerWidth, height: win.innerHeight }),
      settled: () => layoutSettled(win),
      pending: (restore) =>
        ctx.rpc.notify(protocol, "layoutPending", { restore: [...restore] }),
    }),
  );
}

function layoutSettled(win: Window): Promise<void> {
  return new Promise((resolve) => {
    let quiet = win.setTimeout(done, LAYOUT_IDLE_MS);
    const limit = win.setTimeout(done, LAYOUT_MAX_MS);
    function resized(): void {
      win.clearTimeout(quiet);
      quiet = win.setTimeout(done, LAYOUT_QUIET_MS);
    }
    function done(): void {
      win.clearTimeout(quiet);
      win.clearTimeout(limit);
      win.removeEventListener("resize", resized);
      resolve();
    }
    win.addEventListener("resize", resized);
  });
}

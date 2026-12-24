import type { Schema } from "@workshop/core";
import type { EditorSubmenu } from "./editor-menus";

/**
 * What a plugin does, in terms a reader can reason about without
 * reading its code: which extension points it uses and which side effects
 * it may have. VSCodian PDF's manifests use the same idea (and the same
 * names where they overlap: `commands`, `statusBar`, `agentHandoff`).
 * Invariants checked by test/unit/plugins/capabilities.test.ts: a plugin
 * declares `commands`, `keybindings` or `views` exactly when it contributes
 * them; only opt-in plugins may declare `network`.
 */
export type Capability =
  /** Registers the custom editor for Markdown files. */
  | "editorProvider"
  /** Owns a document's text, versions and saves. */
  | "documentModel"
  /** Extends the Markdown parser with syntax. */
  | "syntax"
  /** Draws widgets or decorations over the source in Live Preview. */
  | "rendering"
  /** Changes how typing, pasting or completion edit the text. */
  | "editing"
  /** Gutter, guides and other editor chrome. */
  | "editorChrome"
  /** Contributes commands. */
  | "commands"
  /** Contributes keybindings. */
  | "keybindings"
  /** Contributes native views. */
  | "views"
  /** Shows status bar entries. */
  | "statusBar"
  /** Closes and reopens the window's side bars and panel. */
  | "layout"
  /** Reads the vault index of notes, links and tags. */
  | "vaultIndex"
  /** Opens notes or moves the caret to a location. */
  | "navigation"
  /** Loads workspace files (images, media, embedded notes) for display. */
  | "resourceLoading"
  /** Writes files other than the note being edited. */
  | "fileWrites"
  /** Reads or writes the clipboard. */
  | "clipboard"
  /** Loads remote content. */
  | "network"
  /** Hands selections to agents. */
  | "agentHandoff"
  /** Serves the public extension API. */
  | "publicApi";

/** The sidebar container a native view is contributed to. */
export type ViewContainer = "explorer" | "vscodian";

export interface Manifest {
  readonly config?: Schema<unknown>;
  /** Public setting paths for fields shared with the files namespace. */
  readonly configKeys?: Readonly<Record<string, string>>;
  /**
   * Fields read from a native VS Code setting (for Markdown files) instead of
   * a contributed vscodian.markdown setting, e.g. `editor.lineNumbers`.
   */
  readonly nativeConfigKeys?: Readonly<Record<string, string>>;
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly kind: "core" | "feature";
  readonly defaultEnabled: boolean;
  /** Which halves the plugin runs in; the public API reports these. */
  readonly surfaces: readonly ("host" | "webview")[];
  readonly capabilities: readonly Capability[];
  readonly contributes?: {
    menus?: readonly {
      command: string;
      location:
        "editor/title" | "webview/context" | "view/title" | "view/item/context";
      /** In this submenu of the note's menu (`webview/context` only), not at its top. */
      submenu?: EditorSubmenu;
      when?: string;
      group?: string;
    }[];
    keybindings?: readonly {
      id: string;
      key: string;
      mac?: string;
      scope?: "editor" | "workbench";
      /** Extra when-clause fragment, merged with plugin enablement. */
      when?: string;
      /** The command's argument when this key runs it. */
      args?: Readonly<Record<string, unknown>>;
    }[];
    commands?: readonly {
      id: string;
      title: string;
      /** A codicon such as `$(go-to-file)`; title-bar buttons show it instead of the title. */
      icon?: string;
      /**
       * VS Code's `shortTitle`: the label inside a submenu, where the
       * submenu's name says the rest (Bold under Format). VS Code's
       * context menus keep the title.
       */
      shortTitle?: string;
      editorCommand?: string;
      palette?: boolean;
      key?: string;
      mac?: string;
      /**
       * Where the command applies. `editor` (the default) is the Markdown
       * VSCodian editor; `workbench` is anywhere, for commands such as the
       * quick switcher.
       */
      scope?: "editor" | "workbench";
      /** Extra when-clause fragment, merged with plugin enablement. */
      when?: string;
    }[];
    /** Native views, in the Explorer unless `container` says otherwise. */
    views?: readonly {
      id: string;
      name: string;
      /** `webview` for a webview view (`views.webviewView`); a tree otherwise. */
      type?: "webview";
      scope?: "editor" | "workbench";
      /** A further when-clause, for example to show only beside this editor. */
      when?: string;
      /** Where the view lives: the Explorer (the default) or the VSCodian activity-bar container. */
      container?: ViewContainer;
      /**
       * Initial section state (`visible` | `collapsed` | `hidden`).
       * Applies when the view is first shown in its container.
       */
      visibility?: "visible" | "collapsed" | "hidden";
      /** The container's flex weight for the view's first layout (VS Code's default is 20). VSCodian's container only. */
      initialSize?: number;
      /**
       * Shown whatever the plugin's switch and preset say: the one Outline view
       * serves VSCodian PDF too, so it stays with the PDF when Markdown is off.
       */
      alwaysShown?: boolean;
      /**
       * Text VS Code shows in the view until its plugin has registered the
       * view's provider (`viewReadyContext`), so a view opened before then
       * says what it waits for instead of staying blank.
       */
      welcome?: string;
    }[];
  };
}
export function defineManifest<T extends Manifest>(manifest: T): T {
  return Object.freeze(manifest);
}

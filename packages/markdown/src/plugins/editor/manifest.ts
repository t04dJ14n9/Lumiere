import { Schema } from "@workshop/core";
import { fontFields, fontNativeKeys, fontSize, lineHeight } from "./font";
import { caretFields, caretNativeKeys } from "./caret-settings";
import { autosaveNativeKeys, filesAutoSave } from "./autosave-settings";
export const config = Schema.object({
  defaultMode: Schema.union(["livePreview", "source"])
    .default("livePreview")
    .description(
      "Mode a note opens in: Live Preview (rendered) or Source (raw Markdown). Toggle Source changes only the note in view. When this is not set in VS Code and Obsidian Compatibility is enabled, the vault's app.json livePreview key sets it.",
    ),
  readableLineLength: Schema.boolean()
    .default(false)
    .description(
      "Center the note in a readable column 700 px wide, as Obsidian's Readable line length does.",
    ),
  /** Reopen notes Cursor's Preview | Markdown switch sends to the text editor. */
  reclaimTextEditor: Schema.union(["auto", "on", "off"])
    .default("auto")
    .description(
      "Reopen a note in VSCodian when Cursor's Preview | Markdown switch sends it to the text editor. auto does this in Cursor, and in VS Code only in a workspace that still routes Markdown through the text editor first; on always, off never.",
    ),
  /**
   * Reclaim when a tool replaces a VSCodian tab in place with the text editor
   * (Claude chat open_file / showTextDocument). Off by default so mainline
   * in-place workbench→text stays native unless the reader opts in.
   */
  reclaimInPlaceTextEditor: Schema.boolean()
    .default(false)
    .description(
      "Reclaim when a tool replaces a VSCodian tab in place with the text editor (Claude chat open_file). Off by default.",
    ),
  /** Open TextDocuments early so Cursor can resolve our custom editor for agent-edited notes. */
  warmTextDocument: Schema.union(["auto", "on", "off"])
    .default("auto")
    .description(
      "Open Markdown notes in VS Code's text model ahead of VSCodian, so Cursor can open VSCodian for notes an agent edits. auto does this in Cursor only, on also outside Cursor, off never.",
    ),
  firstPaintSnapshot: Schema.boolean()
    .default(true)
    .description(
      "Draw the note's first screen in the editor's first HTML, so its text shows before the editor has loaded and is replaced by the live editor without moving. Skipped for Source mode, a centred page, an inline title and notes with unusual gutters. Applies to notes opened after the change.",
    ),
  strictLineBreaks: Schema.boolean()
    .default(false)
    .description(
      "Follow CommonMark: a single newline inside a paragraph does not start a new line in rendered blocks. Off, as in Obsidian, a single newline starts a new line.",
    ),
  rightToLeft: Schema.boolean()
    .default(false)
    .description(
      "Lay out the note right to left, for right-to-left scripts such as Arabic and Hebrew.",
    ),
  dragScrollSpeed: Schema.number()
    .min(1)
    .max(10)
    .default(4)
    .description(
      "Speed multiplier for text-selection auto-scroll near the editor edges (1–10). Default: 4; 1 restores CodeMirror's original speed. Applies immediately in Live Preview and Source mode.",
    ),
  autosave: Schema.boolean()
    .default(true)
    .description(
      "Save a note 2 seconds after its last edit while it is open in VSCodian, as Obsidian does. Turn it off to save only with Save. When VS Code's files.autoSave is on it saves the note instead, and a note that has no file yet (untitled) is never saved this way.",
    ),
  useTabs: Schema.boolean()
    .default(true)
    .description(
      "Indent with tab characters. Off: indent with spaces, Tab size wide.",
    ),
  tabSize: new Schema<number>(
    (value) => {
      if (
        typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < 1 ||
        value > 16
      ) {
        throw new Error("Tab size must be an integer from 1 to 16");
      }
      return value;
    },
    { type: "integer", minimum: 1, maximum: 16 },
  )
    .default(4)
    .description(
      "Width of a tab in columns, from 1 to 16. With spaces, it is also the width of one indent.",
    ),
  fontSize,
  lineHeight,
  // VS Code's font and caret settings for Markdown files (native, not ours).
  ...fontFields,
  ...caretFields,
  // VS Code's own autosave: when it is on, the document plugin leaves saving to it.
  filesAutoSave,
});
import { defineManifest } from "../../shared/manifest";
export default defineManifest({
  id: "editor",
  title: "Editor",
  description: "Editor core service.",
  kind: "core",
  config,
  nativeConfigKeys: {
    ...fontNativeKeys,
    ...caretNativeKeys,
    ...autosaveNativeKeys,
  },
  defaultEnabled: true,
  surfaces: ["host", "webview"],
  capabilities: [
    "editorProvider",
    "commands",
    "keybindings",
    "navigation",
    "statusBar",
    "clipboard",
  ],
  // They decide how the note shares its file with VS Code's text editor.
  settingNeeds: {
    reclaimTextEditor: ["workbench"],
    reclaimInPlaceTextEditor: ["workbench"],
    warmTextDocument: ["workbench"],
    // A host without VS Code's window saves notes itself, a moment after typing pauses.
    autosave: ["workbench"],
  },
  contributes: {
    commands: [
      { id: "jumpBack", title: "Go Back in Note", icon: "$(arrow-left)" },
      {
        id: "jumpForward",
        title: "Go Forward in Note",
        icon: "$(arrow-right)",
      },
      { id: "titleActions", title: "Note Actions", icon: "$(zap)" },
      { id: "selectionActions", title: "Selection Actions" },
      // Not an agent feature: it lives here, not in `agentBridge`, so it
      // works and shows with the agent bridge off (and in the minimal preset).
      { id: "copyLinkForNotes", title: "Copy Link for Notes" },
      {
        id: "useForMarkdownInWorkspace",
        title: "Use VSCodian for Markdown in This Workspace",
        scope: "workbench",
      },
      {
        id: "toggleTextEditor",
        title: "Toggle Text Editor",
        scope: "workbench",
        when: "activeCustomEditorId == 'vscodian.markdown.editor' || (editorLangId == 'markdown' && !activeCustomEditorId)",
      },
      {
        id: "goToLine",
        title: "Go to Line…",
        // BH-033: VS Code's gotoLine needs a text editor; custom editors get
        // "Open a text editor first…". Own Ctrl+G like the PDF viewer.
      },
    ],
    keybindings: [
      // BH-033: Ctrl+G Go to Line (mac also Ctrl+G; Cmd+G stays Find Next).
      {
        id: "goToLine",
        key: "ctrl+g",
        mac: "ctrl+g",
        scope: "editor",
      },
      // VSCodian focused: Ctrl/Cmd+E → default text editor.
      {
        id: "toggleTextEditor",
        key: "ctrl+e",
        mac: "cmd+e",
        scope: "editor",
      },
      // Built-in Markdown text editor focused: Ctrl/Cmd+E → VSCodian.
      // workbench scope so the binding is not gated on activeCustomEditorId /
      // editorFocus (those keys are false while the text editor has focus).
      // Only where the toggle acts, a note's own text editor (`.md` or
      // `.markdown`, the custom editor's selector): in a diff
      // editor, an untitled buffer or a notebook cell it would do nothing and
      // still take VS Code's Quick Open (Cmd+E: Use Selection for Find).
      {
        id: "toggleTextEditor",
        key: "ctrl+e",
        mac: "cmd+e",
        scope: "workbench",
        when: "editorLangId == 'markdown' && editorTextFocus && !activeCustomEditorId && !isInDiffEditor && resourceFilename =~ /\\.(md|markdown)$/i",
      },
    ],
    menus: [
      {
        command: "jumpBack",
        location: "editor/title",
        when: "vscodian.markdown.canJumpBack",
        group: "navigation@1",
      },
      {
        command: "jumpForward",
        location: "editor/title",
        when: "vscodian.markdown.canJumpForward",
        group: "navigation@2",
      },
      {
        command: "titleActions",
        location: "editor/title",
        when: "vscodian.markdown.hasTitleActions",
        group: "navigation",
      },
      {
        // Right after Copy Link for Agents (0_agent@1), on the same condition:
        // the note's selection, or the diagram lightbox (its menu context).
        command: "copyLinkForNotes",
        location: "webview/context",
        when: "(webviewSection == 'markdownContent' || webviewSection == 'diagramInspector') && vscodian.markdown.hasSelection",
        group: "0_agent@2",
      },
      {
        command: "selectionActions",
        location: "webview/context",
        when: "webviewSection == 'markdownContent' && vscodian.markdown.hasSelection && vscodian.markdown.hasSelectionActions",
        group: "0_agent@3",
      },
    ],
  },
} as const);

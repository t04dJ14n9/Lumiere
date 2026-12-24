import { Schema } from "@workshop/core";
import { defineManifest } from "../../shared/manifest";
export const config = Schema.object({
  newLinkFormat: Schema.union(["shortest", "relative", "absolute"])
    .default("shortest")
    .description(
      "Form of the path in a new link, wikilink or Markdown: shortest (the file's name when it is unique, else the path from the vault root), relative (from the note's folder) or absolute (from the vault root; a Markdown link starts with /), as Obsidian's New link format. When this is not set in VS Code and Obsidian Compatibility is enabled, the vault's app.json newLinkFormat key sets it.",
    ),
  useWikilinks: Schema.boolean()
    .default(true)
    .description(
      "Write new links as wikilinks, [[Note]], rather than Markdown links, as Obsidian's Use [[Wikilinks]] does. When this is not set in VS Code and Obsidian Compatibility is enabled, the vault's app.json useMarkdownLinks key sets it, inverted.",
    ),
  folderNote: Schema.string()
    .default("index.md")
    .description(
      "Note inside a folder that a link to the folder opens when the folder has one. Default index.md. Without that note, or with this empty, the link reveals the folder in the Explorer.",
    ),
  focusNewTab: Schema.boolean()
    .default(true)
    .description(
      "Obsidian's Always focus new tabs: when a link opens in a new tab or beside, the new tab takes the keyboard focus. Off keeps the focus where it was (VS Code's preserveFocus); PDFs always take it.",
    ),
  newNoteFolder: Schema.string()
    .default("")
    .description(
      "New notes: empty for vault root, . for current folder, or a vault-relative path.",
    ),
  newNoteTemplate: Schema.string()
    .default("")
    .description(
      "The text a new note starts with: the path of a template from the vault root, such as folder/note, its {{date}} and {{time}} filled in (empty: new notes are blank). When this is not set in VS Code and Obsidian Compatibility is enabled, the vault's app.json newFileTemplate key sets it.",
    ),
  attachmentFolder: Schema.string()
    .default("")
    .description(
      "Attachment destination policy: empty for vault root, . for current folder, or ./sub. Dropped, pasted, and HTML-paste images are saved here under timestamp names.",
    ),
});
export default defineManifest({
  id: "links",
  title: "Links",
  description:
    "Click Markdown links and wikilinks to open the note, file or web page they point to.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host", "webview"],
  capabilities: ["rendering", "vaultIndex", "navigation", "commands"],
  config,
  configKeys: {
    newNoteFolder: "files.newNoteFolder",
    newNoteTemplate: "files.newNoteTemplate",
    attachmentFolder: "files.attachmentFolder",
  },
  contributes: {
    commands: [
      {
        id: "insertWikilink",
        title: "Insert Wikilink",
        shortTitle: "Internal Link",
        editorCommand: "editor:insert-wikilink",
      },
      // Obsidian 1.15.0's default keys (owner decision, 2026-11-21). The
      // editor's own keymap binds them too (follow-caret.ts).
      {
        id: "followLink",
        title: "Follow Link",
        editorCommand: "editor:follow-link",
        key: "alt+enter",
      },
      {
        id: "openLinkInNewTab",
        title: "Open Link in New Tab",
        editorCommand: "editor:open-link-in-new-leaf",
        key: "ctrl+enter",
        mac: "cmd+enter",
      },
      {
        id: "openLinkToSide",
        title: "Open Link to Side",
        editorCommand: "editor:open-link-in-new-split",
        key: "ctrl+alt+enter",
        mac: "cmd+alt+enter",
      },
      // The note menu's own: they open the link right-clicked (menu-link.ts).
      {
        id: "followMenuLink",
        title: "Follow Link",
        editorCommand: "editor:follow-menu-link",
        palette: false,
      },
      {
        id: "openMenuLinkInNewTab",
        title: "Open Link in New Tab",
        editorCommand: "editor:open-menu-link-in-new-leaf",
        palette: false,
      },
      {
        id: "openMenuLinkToSide",
        title: "Open Link to Side",
        editorCommand: "editor:open-menu-link-in-new-split",
        palette: false,
      },
      // Follow Link's name in the menu of a link to a missing note.
      {
        id: "createMenuLink",
        title: "Create This Note",
        editorCommand: "editor:create-menu-link",
        palette: false,
      },
      // The text of a link in a callout, where VS Code's Copy is left out.
      {
        id: "copyMenuLinkText",
        title: "Copy",
        editorCommand: "editor:copy-menu-link-text",
        palette: false,
      },
      {
        id: "editLink",
        title: "Edit Link",
        editorCommand: "editor:edit-link",
      },
      // Copy URL too, when the link at the caret leaves the vault.
      {
        id: "copyLink",
        title: "Copy Link",
        editorCommand: "editor:copy-link",
      },
      {
        id: "editMenuLink",
        title: "Edit Link",
        editorCommand: "editor:edit-menu-link",
        palette: false,
      },
      {
        id: "copyMenuLink",
        title: "Copy Link",
        editorCommand: "editor:copy-menu-link",
        palette: false,
      },
      {
        id: "copyMenuUrl",
        title: "Copy URL",
        editorCommand: "editor:copy-menu-url",
        palette: false,
      },
    ],
    menus: [
      {
        command: "insertWikilink",
        location: "webview/context" as const,
        submenu: "insert" as const,
        when: "webviewSection == 'markdownContent'",
        group: "insert@0",
      },
      // Obsidian's order: the open items, then Edit link and Copy link;
      // Copy URL comes after Cut, Copy and Paste.
      ...(
        [
          // Between Edit Callout and Change Callout Type (callouts).
          [
            "copyMenuLinkText",
            "0_callout@2",
            "vscodian.markdown.onCalloutLink",
          ],
          [
            "followMenuLink",
            "0_link@1",
            "vscodian.markdown.onLink && vscodian.markdown.linkKind != 'missing' && vscodian.markdown.linkKind != 'missingFile'",
          ],
          [
            "createMenuLink",
            "0_link@1",
            "vscodian.markdown.linkKind == 'missing'",
          ],
          [
            "openMenuLinkInNewTab",
            "0_link@2",
            "vscodian.markdown.linkKind == 'internal'",
          ],
          [
            "openMenuLinkToSide",
            "0_link@3",
            "vscodian.markdown.linkKind == 'internal'",
          ],
          ["editMenuLink", "0_linkedit@1", "vscodian.markdown.canEditLink"],
          [
            "copyMenuLink",
            "0_linkedit@2",
            "vscodian.markdown.onLink && vscodian.markdown.linkKind != 'external'",
          ],
          [
            "copyMenuUrl",
            "6_copyurl@1",
            "vscodian.markdown.linkKind == 'external'",
          ],
        ] as const
      ).map(([command, group, condition]) => ({
        command,
        location: "webview/context" as const,
        when: `webviewSection == 'markdownContent' && ${condition}`,
        group,
      })),
    ],
  },
});

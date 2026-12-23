import { defineManifest } from "../../shared/manifest";
export default defineManifest({
  id: "formatting",
  title: "Formatting",
  description:
    "Format text with commands, keys and the right-click menu: bold, highlight, headings, lists, links and moving lines.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["editing", "commands", "keybindings"],
  contributes: {
    menus: [
      // Grouped as Obsidian's editor menu groups them: Format, Highlight
      // (Obsidian 1.14's colours) and Insert, each a submenu.
      ...[
        "toggleBold",
        "toggleItalics",
        "toggleStrikethrough",
        "toggleHighlight",
        "toggleCode",
      ].map((command, index) => ({
        command,
        location: "webview/context" as const,
        submenu: "format" as const,
        when: "webviewSection == 'markdownContent'",
        group: `formatting@${index + 1}`,
      })),
      // Math is formatting@6 (the math plugin's).
      ...(
        [
          ["toggleComment", "formatting@7"],
          ["clearFormatting", "formattingClear@1"],
        ] as const
      ).map(([command, group]) => ({
        command,
        location: "webview/context" as const,
        submenu: "format" as const,
        when: "webviewSection == 'markdownContent'",
        group,
      })),
      ...(["Red", "Orange", "Yellow", "Green", "Blue", "Purple"] as const).map(
        (colour, index) => ({
          command: `toggleHighlight${colour}`,
          location: "webview/context" as const,
          submenu: "highlight" as const,
          when: "webviewSection == 'markdownContent'",
          group: `formattingColour@${index + 1}`,
        }),
      ),
      // Obsidian 1.15's Insert submenu: Footnote, Table, Callout and
      // Horizontal Rule, then Code Block and Math Block, after the two link
      // items. Each plugin adds its own item; the groups set the order.
      ...(
        [
          ["insertLink", "insert@1"],
          ["insertHorizontalRule", "insert@5"],
          ["insertCodeBlock", "insertBlock@1"],
        ] as const
      ).map(([command, group]) => ({
        command,
        location: "webview/context" as const,
        submenu: "insert" as const,
        when: "webviewSection == 'markdownContent'",
        group,
      })),
    ],
    keybindings: [
      {
        id: "insertLink",
        key: "ctrl+k",
        mac: "cmd+k",
        // Cursor owns the key; Insert Link remains available in the palette.
        when: "!vscodian.markdown.isCursorHost",
      },
    ],
    commands: [
      {
        id: "toggleBold",
        title: "Toggle Bold",
        shortTitle: "Bold",
        editorCommand: "editor:toggle-bold",
        key: "ctrl+b",
        mac: "cmd+b",
      },
      {
        id: "toggleItalics",
        title: "Toggle Italics",
        shortTitle: "Italics",
        editorCommand: "editor:toggle-italics",
        key: "ctrl+i",
        mac: "cmd+i",
      },
      {
        id: "toggleStrikethrough",
        title: "Toggle Strikethrough",
        shortTitle: "Strikethrough",
        editorCommand: "editor:toggle-strikethrough",
      },
      {
        id: "toggleHighlight",
        title: "Toggle Highlight",
        shortTitle: "Highlight",
        editorCommand: "editor:toggle-highlight",
      },
      // Obsidian 1.14's coloured highlights (`==🔵text==`).
      ...(["Red", "Orange", "Yellow", "Green", "Blue", "Purple"] as const).map(
        (colour) => ({
          id: `toggleHighlight${colour}`,
          title: `Toggle ${colour} Highlight`,
          shortTitle: colour,
          editorCommand: `editor:toggle-highlight-${colour.toLowerCase()}`,
        }),
      ),
      {
        id: "toggleCode",
        title: "Toggle Inline Code",
        shortTitle: "Inline Code",
        editorCommand: "editor:toggle-code",
      },
      {
        id: "toggleComment",
        title: "Toggle Comment",
        shortTitle: "Comment",
        editorCommand: "editor:toggle-comments",
        // Obsidian 1.15.0's default; VS Code's Ctrl+/ comments only in its
        // own text editor.
        key: "ctrl+/",
        mac: "cmd+/",
      },
      {
        id: "insertLink",
        title: "Insert Link",
        shortTitle: "External Link",
        editorCommand: "editor:insert-link",
      },
      {
        id: "insertHorizontalRule",
        title: "Insert Horizontal Rule",
        shortTitle: "Horizontal Rule",
        editorCommand: "editor:insert-horizontal-rule",
      },
      {
        id: "insertCodeBlock",
        title: "Insert Code Block",
        shortTitle: "Code Block",
        editorCommand: "editor:insert-codeblock",
      },
      {
        id: "insertTag",
        title: "Insert Tag",
        editorCommand: "editor:insert-tag",
      },
      {
        id: "clearFormatting",
        title: "Clear Formatting",
        shortTitle: "Clear Formatting",
        editorCommand: "editor:clear-formatting",
      },
      {
        id: "deleteParagraph",
        title: "Delete Paragraph",
        editorCommand: "editor:delete-paragraph",
      },
      {
        id: "addCursorAbove",
        title: "Add Cursor Above",
        editorCommand: "editor:add-cursor-above",
      },
      {
        id: "addCursorBelow",
        title: "Add Cursor Below",
        editorCommand: "editor:add-cursor-below",
      },
      {
        id: "toggleBulletList",
        title: "Toggle Bullet List",
        editorCommand: "editor:toggle-bullet-list",
      },
      {
        id: "toggleNumberedList",
        title: "Toggle Numbered List",
        editorCommand: "editor:toggle-numbered-list",
      },
      {
        id: "toggleBlockquote",
        title: "Toggle Blockquote",
        editorCommand: "editor:toggle-blockquote",
      },
      {
        id: "swapLineUp",
        title: "Swap Line Up",
        editorCommand: "editor:swap-line-up",
      },
      {
        id: "swapLineDown",
        title: "Swap Line Down",
        editorCommand: "editor:swap-line-down",
      },
      {
        id: "setHeading0",
        title: "Set Heading 0",
        editorCommand: "editor:set-heading-0",
        // Obsidian: Ctrl/Cmd+Alt+0 (BH-030). Vim must not consume these.
        key: "ctrl+alt+0",
        mac: "cmd+alt+0",
      },
      {
        id: "setHeading1",
        title: "Set Heading 1",
        editorCommand: "editor:set-heading-1",
        // Obsidian: Ctrl/Cmd+Alt+1 (BH-030). Vim must not consume these.
        key: "ctrl+alt+1",
        mac: "cmd+alt+1",
      },
      {
        id: "setHeading2",
        title: "Set Heading 2",
        editorCommand: "editor:set-heading-2",
        // Obsidian: Ctrl/Cmd+Alt+2 (BH-030). Vim must not consume these.
        key: "ctrl+alt+2",
        mac: "cmd+alt+2",
      },
      {
        id: "setHeading3",
        title: "Set Heading 3",
        editorCommand: "editor:set-heading-3",
        // Obsidian: Ctrl/Cmd+Alt+3 (BH-030). Vim must not consume these.
        key: "ctrl+alt+3",
        mac: "cmd+alt+3",
      },
      {
        id: "setHeading4",
        title: "Set Heading 4",
        editorCommand: "editor:set-heading-4",
        // Obsidian: Ctrl/Cmd+Alt+4 (BH-030). Vim must not consume these.
        key: "ctrl+alt+4",
        mac: "cmd+alt+4",
      },
      {
        id: "setHeading5",
        title: "Set Heading 5",
        editorCommand: "editor:set-heading-5",
        // Obsidian: Ctrl/Cmd+Alt+5 (BH-030). Vim must not consume these.
        key: "ctrl+alt+5",
        mac: "cmd+alt+5",
      },
      {
        id: "setHeading6",
        title: "Set Heading 6",
        editorCommand: "editor:set-heading-6",
        // Obsidian: Ctrl/Cmd+Alt+6 (BH-030). Vim must not consume these.
        key: "ctrl+alt+6",
        mac: "cmd+alt+6",
      },
    ],
  },
} as const);

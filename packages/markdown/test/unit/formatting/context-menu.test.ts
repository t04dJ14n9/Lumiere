import test from "node:test";
import assert from "node:assert/strict";
import { contributions } from "../../../scripts/contributions";

const COLOURS = ["Red", "Orange", "Yellow", "Green", "Blue", "Purple"];

test("the note's menu groups formatting into Format, Highlight and Insert submenus", async () => {
  const generated = await contributions();
  assert.deepEqual(generated.submenus, [
    { id: "vscodian.markdown.menu.format", label: "Format" },
    { id: "vscodian.markdown.menu.highlight", label: "Highlight" },
    { id: "vscodian.markdown.menu.insert", label: "Insert" },
  ]);
  const note = generated.menus["webview/context"];
  assert.deepEqual(
    note.filter((entry) => entry.submenu),
    generated.submenus.map((submenu, index) => ({
      submenu: submenu.id,
      when: "webviewId == 'vscodian.markdown.editor'",
      group: `formatting@${index + 1}`,
    })),
  );
  // Nothing formatting is left at the top, where the list was too long to tap through.
  assert.deepEqual(
    note
      .flatMap((entry) => entry.command ?? [])
      .filter((command) => command.startsWith("vscodian.markdown.")),
    [
      "vscodian.markdown.copyLinkForAgent",
      "vscodian.markdown.copyLinkForNotes",
      "vscodian.markdown.selectionActions",
      "vscodian.markdown.renameHeading",
      "vscodian.markdown.followMenuLink",
      "vscodian.markdown.openMenuLinkInNewTab",
      "vscodian.markdown.openMenuLinkToSide",
      "vscodian.markdown.lookUp",
      "vscodian.markdown.pasteAsPlainText",
      "vscodian.markdown.tags.editTag",
    ],
  );
  const shortTitles = (menu: { command: string }[]) =>
    menu.map(
      ({ command }) =>
        generated.commands.find((entry) => entry.command === command)
          ?.shortTitle,
    );
  assert.deepEqual(
    shortTitles(generated.menus["vscodian.markdown.menu.highlight"] ?? []),
    COLOURS,
  );
  // VS Code orders a menu by group.
  const sorted = (submenu: "format" | "insert") =>
    [...(generated.menus[`vscodian.markdown.menu.${submenu}`] ?? [])].sort(
      (left, right) =>
        (left.group ?? "").localeCompare(right.group ?? "", "en", {
          numeric: true,
        }),
    );
  assert.deepEqual(shortTitles(sorted("format")), [
    "Bold",
    "Italics",
    "Strikethrough",
    "Highlight",
    "Inline Code",
    "Math",
    "Comment",
    "Clear Formatting",
  ]);
  // Obsidian's two link items, then its Insert items.
  const insert = sorted("insert");
  assert.deepEqual(shortTitles(insert), [
    "Internal Link",
    "External Link",
    "Footnote",
    "Table",
    "Callout",
    "Horizontal Rule",
    "Code Block",
    "Math Block",
  ]);
});

test("a submenu's items keep their own clauses, so a submenu hides with its plugin", async () => {
  const generated = await contributions();
  for (const { id } of generated.submenus) {
    for (const item of generated.menus[id] ?? []) {
      // Each item carries its own plugin's clause (Insert spans plugins).
      assert.match(item.when, /vscodian\.markdown\.plugin\.[a-zA-Z]+/, id);
      assert.ok(item.when.includes("webviewSection == 'markdownContent'"));
    }
  }
  const colours = generated.menus["vscodian.markdown.menu.highlight"] ?? [];
  assert.deepEqual(
    colours.map((item) => [item.command, item.group]),
    COLOURS.map((colour, index) => [
      `vscodian.markdown.toggleHighlight${colour}`,
      `formattingColour@${index + 1}`,
    ]),
  );
});

test("webview/context gates on webviewId (not activeCustomEditorId)", async () => {
  const generated = await contributions();
  const actions = generated.menus["webview/context"] ?? [];
  const copyLink = actions.find(
    (action) => action.command === "vscodian.markdown.copyLinkForAgent",
  );
  assert.ok(copyLink, "Copy Link for Agents on webview/context");
  assert.match(copyLink.when, /webviewId == 'vscodian\.markdown\.editor'/);
  assert.ok(!copyLink.when.includes("activeCustomEditorId"));
  assert.ok(copyLink.when.includes("vscodian.markdown.hasSelection"));
  assert.equal(copyLink.group, "0_agent@1");
  const bold = generated.menus["vscodian.markdown.menu.format"]?.find(
    (action) => action.command === "vscodian.markdown.toggleBold",
  );
  assert.ok(bold);
  assert.match(bold.when, /webviewId == 'vscodian\.markdown\.editor'/);
  assert.ok(!bold.when.includes("activeCustomEditorId"));
});

test("Copy Link for Agents is the note menu label (matches PDF)", async () => {
  const generated = await contributions();
  const command = generated.commands.find(
    (entry) => entry.command === "vscodian.markdown.copyLinkForAgent",
  );
  assert.ok(command);
  assert.equal(command.title, "Copy Link for Agents");
});

test("Rename Heading… is in the note's menu on a heading line while its plugin is on", async () => {
  const generated = await contributions();
  const rename = generated.menus["webview/context"]?.find(
    (action) => action.command === "vscodian.markdown.renameHeading",
  );
  assert.ok(rename);
  // Link updates is a window plugin: no per-note `plugin.linkUpdates` key
  // is ever set, so its switch gates the item.
  assert.equal(
    rename.when,
    "webviewId == 'vscodian.markdown.editor' && config.vscodian.markdown.preset != 'minimal' && config.vscodian.markdown.plugins.linkUpdates.enabled && webviewSection == 'markdownContent' && vscodian.markdown.selectionOnHeading",
  );
});

test("a right-clicked link offers to follow it, and Paste as plain text sits with Paste", async () => {
  const generated = await contributions();
  const note = generated.menus["webview/context"] ?? [];
  const links = note.filter((entry) => entry.group?.startsWith("0_link@"));
  assert.deepEqual(
    links.map((entry) => entry.command),
    [
      "vscodian.markdown.followMenuLink",
      "vscodian.markdown.openMenuLinkInNewTab",
      "vscodian.markdown.openMenuLinkToSide",
    ],
  );
  for (const entry of links) {
    assert.match(entry.when, /vscodian\.markdown\.onLink$/);
  }
  const paste = note.find(
    (entry) => entry.command === "vscodian.markdown.pasteAsPlainText",
  );
  assert.equal(paste?.group, "5_cutcopypaste@4");
  assert.match(paste.when, /webviewSection == 'markdownContent'/);
});

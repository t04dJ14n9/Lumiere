import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  contributions,
  VSCODIAN_CONTAINER,
  VSCODIAN_CONTAINER_ICON,
} from "../../scripts/contributions";
import { sectionProperties } from "../../scripts/setting-sections";
import { features } from "../../src/plugins/catalog";
import { inspectorMenuContext } from "../../src/shared/menu-context";
import { evaluateWhen } from "../support/when-clause";
import { viewReadyContext } from "../../src/shared/view-context";
import {
  FOLLOW_CURSOR_CONTEXT,
  GO_TO_HEADING_COMMAND,
  VIEW_ID,
} from "../../src/plugins/outline/commands";
test("Outline title actions expose one checked or unchecked Follow Cursor item, for a note", async () => {
  const generated = await contributions();
  assert.equal(
    generated.views.vscodian.find(
      (view) => view.id === "vscodian.markdown.outline",
    )?.name,
    "Outline",
  );
  const properties: Record<string, unknown> = sectionProperties(
    generated.configuration,
  );
  const actions = generated.menus["view/title"];
  const expand = actions.find(
    (action) => action.command === `${VIEW_ID}.expandAll`,
  )!;
  assert.equal(expand.group, "navigation@1");
  assert.ok(expand.when.includes(`view == ${VIEW_ID}`));
  assert.ok(!expand.when.includes("activeCustomEditorId"));
  const checked = actions.find(
    (action) => action.command === `${VIEW_ID}.disableFollowCursor`,
  )!;
  const unchecked = actions.find(
    (action) => action.command === `${VIEW_ID}.enableFollowCursor`,
  )!;
  assert.equal(checked.group, "outline@1");
  assert.equal(unchecked.group, "outline@1");
  assert.ok(checked.when.endsWith(`&& ${FOLLOW_CURSOR_CONTEXT}`));
  assert.ok(unchecked.when.endsWith(`&& !${FOLLOW_CURSOR_CONTEXT}`));
  assert.equal(
    generated.commands.find((command) => command.command === checked.command)
      ?.title,
    "✓ Follow Cursor",
  );
  assert.deepEqual(properties["vscodian.markdown.outline.followCursor"], {
    order: 5,
    type: "boolean",
    default: true,
    scope: "resource",
    description:
      "Select and reveal the current heading in the Outline as the cursor moves or the note scrolls, without taking focus.",
  });
  assert.deepEqual(properties["vscodian.markdown.outline.expandMode"], {
    order: 6,
    enum: ["accordion", "all"],
    default: "accordion",
    scope: "resource",
    description:
      "How the Outline expands a note's headings while Follow Cursor is on: accordion keeps only the active path open; all expands every parent (previous behavior).",
  });
});
test("the source ledger preserves the complete pinned inventory", () => {
  const ledger = readFileSync("docs/TEST_LEDGER.md", "utf8");
  for (const [tier, count] of [
    ["unit", 106],
    ["browser", 293],
    ["native", 47],
  ] as const) {
    assert.equal(
      ledger.split("\n").filter((line) => line.startsWith(`| \`${tier}/`))
        .length,
      count,
    );
  }
});
test("manifest surfaces match the host and webview registries", async () => {
  const { readdirSync, existsSync } = await import("node:fs");
  const { pathToFileURL } = await import("node:url");
  const { resolve } = await import("node:path");
  const host = readFileSync("src/plugins/host.ts", "utf8");
  // The editor bundle starts the core halves and loads each feature's.
  const webview = ["src/webview/bootstrap.ts", "src/webview/features.ts"]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  for (const directory of readdirSync("src/plugins", {
    withFileTypes: true,
  }).filter((entry) => entry.isDirectory())) {
    const file = resolve("src/plugins", directory.name, "manifest.ts");
    if (!existsSync(file)) {
      continue;
    }
    const manifest = (await import(pathToFileURL(file).href)).default as {
      id: string;
      surfaces: string[];
    };
    for (const [surface, registry] of [
      ["host", host],
      ["webview", webview],
    ]) {
      assert.equal(
        registry!.includes(
          surface === "host"
            ? `./${manifest.id}/host`
            : `../plugins/${manifest.id}/webview"`,
        ),
        manifest.surfaces.includes(surface!),
        `${manifest.id}/${surface}`,
      );
    }
  }
});

test("macOS Vim consumes Control keys while preserving Command editor shortcuts", async () => {
  const { keybindings } = await contributions();
  const vim = keybindings.filter(
    (binding) => binding.command === "vscodian.markdown.consumeVimHostShortcut",
  );
  assert.ok(vim.some((binding) => binding.mac === "ctrl+o"));
  assert.ok(vim.some((binding) => binding.mac === "ctrl+i"));
  for (const binding of vim) {
    assert.equal(binding.mac, binding.key);
    assert.match(binding.when ?? "", /vscodian\.markdown\.plugin\.vim/);
    assert.match(
      binding.when ?? "",
      /activeCustomEditorId == 'vscodian\.markdown\.editor'/,
    );
    assert.ok(!binding.mac?.includes("cmd"));
  }
  // BH-024: formatting owns Ctrl+B/I; consume must yield when formatting is on.
  for (const chord of ["ctrl+b", "ctrl+i"]) {
    const binding = vim.find((item) => item.key === chord);
    assert.ok(binding, chord);
    assert.match(
      binding!.when ?? "",
      /!vscodian\.markdown\.plugin\.formatting/,
    );
  }
  // BH-034: Ctrl+N owned by handleVimCtrlN (blocks Untitled; replays <C-n>).
  assert.ok(
    keybindings.some(
      (binding) =>
        binding.command === "vscodian.markdown.handleVimCtrlN" &&
        binding.key === "ctrl+n" &&
        binding.mac === "ctrl+n",
    ),
    "handleVimCtrlN must bind ctrl+n",
  );
  assert.ok(
    !vim.some((binding) => binding.key === "ctrl+n"),
    "consumeVimHostShortcut must not bind ctrl+n (handleVimCtrlN owns it)",
  );
  // BH-026: Ctrl+Shift+H must reach workbench Replace in Files (not consumed).
  assert.ok(
    !vim.some((binding) => binding.key === "ctrl+shift+h"),
    "consumeVimHostShortcut must not bind ctrl+shift+h",
  );
  // BH-027: Ctrl+Shift+X → Extensions; Ctrl+Shift+T → Reopen Closed Editor.
  assert.ok(
    !vim.some((binding) => binding.key === "ctrl+shift+x"),
    "consumeVimHostShortcut must not bind ctrl+shift+x",
  );
  assert.ok(
    !vim.some((binding) => binding.key === "ctrl+shift+t"),
    "consumeVimHostShortcut must not bind ctrl+shift+t",
  );
  // BH-030: Ctrl+Alt+0..6 → Set Heading; vim-core has no <C-A-N>.
  for (let level = 0; level <= 6; level++) {
    const chord = `ctrl+alt+${level}`;
    assert.ok(
      !vim.some((binding) => binding.key === chord),
      `consumeVimHostShortcut must not bind ${chord}`,
    );
    assert.ok(
      keybindings.some(
        (binding) =>
          binding.command === `vscodian.markdown.setHeading${level}` &&
          binding.key === chord &&
          binding.mac === `cmd+alt+${level}`,
      ),
      `setHeading${level} must bind ${chord} / cmd+alt+${level}`,
    );
  }
  assert.ok(
    keybindings.some(
      (binding) =>
        binding.command === "vscodian.markdown.toggleItalics" &&
        binding.mac === "cmd+i",
    ),
  );
});

/** The vault views the VSCodian container holds, in the order it lists them. */
const CONTAINER_VIEWS = [
  "vscodian.markdown.backlinks",
  "vscodian.markdown.localGraph",
  "vscodian.markdown.outgoingLinks",
  "vscodian.markdown.outline",
  "vscodian.markdown.projects",
  "vscodian.markdown.tags",
];

test("the VSCodian container holds the vault views and the Explorer keeps the rest", async () => {
  const { views, viewsContainers } = await contributions();
  assert.deepEqual(
    views.vscodian.map((view) => view.id),
    CONTAINER_VIEWS,
  );
  assert.deepEqual(
    views.explorer.map((view) => view.id),
    ["vscodian.markdown.cursorBridge.editPromptProbe"],
  );
  assert.deepEqual(viewsContainers, {
    activitybar: [
      {
        id: VSCODIAN_CONTAINER,
        title: "VSCodian",
        icon: VSCODIAN_CONTAINER_ICON,
      },
    ],
  });
  assert.doesNotMatch(
    VSCODIAN_CONTAINER,
    /\./u,
    "VS Code rejects dots in a container id",
  );
});

test("container views depend only on settings and the presence of a project vault", async () => {
  const { views } = await contributions();
  for (const view of views.vscodian) {
    // The one Outline view is shown whatever the plugin's switch says: it serves VSCodian PDF too.
    if (view.id === "vscodian.markdown.outline") {
      assert.equal(view.when, undefined, "the Outline view is always shown");
      continue;
    }
    if (view.id === "vscodian.markdown.projects") {
      const visible = (ready: boolean, enabled: boolean, preset: string) =>
        evaluateWhen(
          view.when ?? "",
          (key) =>
            ({
              [viewReadyContext(view.id)]: ready,
              "config.vscodian.markdown.preset": preset,
              "config.vscodian.markdown.plugins.projects.enabled": enabled,
            })[key],
        );
      assert.equal(view.visibility, "visible");
      assert.equal(visible(false, true, "obsidian"), false);
      assert.equal(visible(true, true, "obsidian"), true);
      assert.equal(visible(true, false, "obsidian"), false);
      assert.equal(visible(true, true, "minimal"), false);
      continue;
    }
    const keys =
      (view.when ?? "").replace(/'[^']*'/gu, "").match(/[A-Za-z][\w.]*/gu) ??
      [];
    assert.ok(keys.length > 0, `${view.id} must be gated on its plugin switch`);
    for (const key of keys) {
      assert.match(
        key,
        /^config\./u,
        `${view.id}: "${key}" is not a setting, so the container could hide with the active editor`,
      );
    }
    const visible = (preset: string, enabled: boolean) =>
      evaluateWhen(view.when ?? "", (key) =>
        key === "config.vscodian.markdown.preset"
          ? preset
          : key.startsWith("config.vscodian.markdown.plugins.")
            ? enabled
            : undefined,
      );
    assert.equal(
      visible("obsidian", true),
      true,
      `${view.id} shows with its plugin on`,
    );
    assert.equal(
      visible("obsidian", false),
      false,
      `${view.id} hides with its plugin off`,
    );
    assert.equal(
      visible("minimal", true),
      false,
      `${view.id} hides in the minimal preset`,
    );
  }
});

// VS Code shows welcome text only in tree views; a webview view's plugin
// starts with the window instead (bootstrap).
test("a container tree view says what it waits for until its plugin has registered it", async () => {
  const { views, viewsWelcome } = await contributions();
  assert.ok(viewsWelcome);
  for (const view of views.vscodian.filter((item) => item.type !== "webview")) {
    const own: { contents: string; when: string }[] = viewsWelcome.filter(
      (entry) => entry.view === view.id,
    );
    if (view.id === "vscodian.markdown.projects") {
      assert.equal(own.length, 0, "Projects stays hidden until populated");
      continue;
    }
    assert.equal(own.length, 1, `${view.id} has one welcome text`);
    const [welcome] = own;
    assert.match(welcome!.contents, /^Open a note/u);
    const shown = (isReady: boolean) =>
      evaluateWhen(welcome!.when, (key) =>
        key === viewReadyContext(view.id) ? isReady : undefined,
      );
    assert.equal(
      shown(false),
      true,
      `${view.id} welcomes before its plugin runs`,
    );
    assert.equal(shown(true), false, `${view.id} gives way to its own message`);
  }
});

test("a container view's title actions appear only once its plugin has registered their commands", async () => {
  const { views, menus } = await contributions();
  for (const view of views.vscodian) {
    const actions = menus["view/title"].filter((action) =>
      action.when.includes(`view == ${view.id}`),
    );
    if (view.id === "vscodian.markdown.projects") {
      assert.equal(
        actions.length,
        0,
        "Projects uses only the native Collapse All action",
      );
      continue;
    }
    assert.ok(actions.length > 0, `${view.id} has title actions`);
    const context = (action: { when: string }, isReady: boolean) => {
      const negated = new Set(
        [...action.when.matchAll(/!([\w.]+)/gu)].map((match) => match[1]),
      );
      return (key: string) => {
        if (key === "view") {
          return view.id;
        }
        if (key.startsWith("config.")) {
          return key === "config.vscodian.markdown.preset" ? "obsidian" : true;
        }
        // The Outline's title actions wait for their commands (the plugin's key), not the view's.
        const handlerKey = [
          viewReadyContext(view.id),
          "vscodian.markdown.plugin.outline",
        ];
        return handlerKey.includes(key) ? isReady : !negated.has(key);
      };
    };
    for (const action of actions) {
      // The test's evaluator reads a view id only as a quoted string.
      const when = action.when.replace(
        `view == ${view.id}`,
        `view == '${view.id}'`,
      );
      assert.equal(
        evaluateWhen(when, context(action, false)),
        false,
        `${action.command} would run before its handler exists`,
      );
      assert.equal(
        evaluateWhen(when, context(action, true)),
        true,
        `${action.command} can show once the plugin runs`,
      );
    }
  }
});

test("Tags nest nothing and sort most used first until the reader chooses, as Obsidian's pane does", async () => {
  const { configuration } = await contributions();
  const properties = sectionProperties(configuration) as Record<
    string,
    { default?: unknown; enum?: unknown[] }
  >;
  assert.equal(properties["vscodian.markdown.tags.viewNested"]?.default, false);
  const sort = properties["vscodian.markdown.tags.viewSort"];
  assert.equal(sort?.default, "frequency");
  assert.deepEqual(sort?.enum, [
    "frequency",
    "frequencyReverse",
    "name",
    "nameReverse",
  ]);
});

test("Backlinks and Forward Links are on by default, as Obsidian's core plugins are", async () => {
  const { configuration } = await contributions();
  const properties = sectionProperties(configuration) as Record<
    string,
    { default?: unknown }
  >;
  for (const plugin of ["backlinks", "outgoingLinks"]) {
    assert.equal(
      properties[`vscodian.markdown.plugins.${plugin}.enabled`]?.default,
      true,
    );
  }
});

test("the container's Backlinks, Forward Links and Outline start expanded, Tags collapsed, and Backlinks gets the most room", async () => {
  const { views } = await contributions();
  const byId = Object.fromEntries(
    views.vscodian.map((view) => [view.id, view] as const),
  );
  for (const id of [
    "vscodian.markdown.backlinks",
    "vscodian.markdown.outgoingLinks",
    "vscodian.markdown.outline",
  ]) {
    assert.equal(byId[id]?.visibility, "visible", `${id} starts expanded`);
  }
  assert.equal(byId["vscodian.markdown.tags"]?.visibility, "collapsed");
  const weights = views.vscodian.map((view) => view.initialSize ?? 20);
  assert.equal(
    Math.max(...weights),
    byId["vscodian.markdown.backlinks"]?.initialSize,
    "VS Code weighs a view without initialSize as 20",
  );
  assert.equal(weights.filter((weight) => weight > 20).length, 1);
});

test("the cursor edit-prompt probe stays collapsed in the Explorer", async () => {
  const { views } = await contributions();
  assert.equal(views.explorer[0]?.visibility, "collapsed");
});

test("the container's icon is a 24x24 single-colour SVG the extension package ships", () => {
  const icon = readFileSync(
    new URL(`../../../../${VSCODIAN_CONTAINER_ICON}`, import.meta.url),
    "utf8",
  );
  assert.match(icon, /viewBox="0 0 24 24"/u);
  assert.match(icon, /width="24"/u);
  assert.match(icon, /height="24"/u);
  assert.match(icon, /currentColor/u);
  assert.doesNotMatch(
    icon,
    /#[0-9a-f]{3,6}|rgb|url\(|<image|<text/iu,
    "one colour, no embedded art",
  );
  const ignore = readFileSync(
    new URL("../../../../.vscodeignore", import.meta.url),
    "utf8",
  );
  assert.ok(
    ignore.split("\n").includes(`!${VSCODIAN_CONTAINER_ICON}`),
    "an allowlist entry in .vscodeignore, or the packaged extension has no icon",
  );
});

test("Toggle Outline is workbench-scoped in the palette and editor-scoped on Ctrl+Alt+O", async () => {
  const { keybindings, commands, menus } = await contributions();
  const command = commands.find(
    (entry) => entry.command === "vscodian.markdown.outline.toggle",
  );
  assert.equal(command?.title, "Toggle Outline");
  assert.equal(command?.category, "VSCodian");
  const paletteWhen =
    "config.vscodian.markdown.preset != 'minimal' && config.vscodian.markdown.plugins.outline.enabled";
  assert.equal(
    menus.commandPalette.find(
      (item) => item.command === "vscodian.markdown.outline.toggle",
    )?.when,
    paletteWhen,
  );
  const toggle = keybindings.find(
    (binding) => binding.command === "vscodian.markdown.outline.toggle",
  );
  assert.ok(toggle);
  assert.equal(toggle.key, "ctrl+alt+o");
  assert.equal(toggle.mac, "ctrl+cmd+o");
  assert.equal(
    toggle.when,
    "activeCustomEditorId == 'vscodian.markdown.editor' && vscodian.markdown.plugin.outline && vscodian.markdown.editorFocus",
  );
});

test("Go to Heading overrides the symbol shortcut only for enabled VSCodian panels", async () => {
  const { commands, keybindings, menus } = await contributions();
  assert.equal(
    commands.find((command) => command.command === GO_TO_HEADING_COMMAND)
      ?.title,
    "Go to Heading…",
  );
  const binding = keybindings.find(
    (binding) => binding.command === GO_TO_HEADING_COMMAND,
  )!;
  assert.equal(binding.key, "ctrl+shift+o");
  assert.equal(binding.mac, "cmd+shift+o");
  assert.equal(
    binding.when,
    "activeCustomEditorId == 'vscodian.markdown.editor' && vscodian.markdown.plugin.outline && vscodian.markdown.editorFocus",
  );
  // Palette stays without editorFocus — Go to Heading is offered whenever the
  // panel is active and the outline plugin is on.
  assert.equal(
    menus.commandPalette.find((item) => item.command === GO_TO_HEADING_COMMAND)
      ?.when,
    "activeCustomEditorId == 'vscodian.markdown.editor' && vscodian.markdown.plugin.outline",
  );
});

test("Go to Line owns Ctrl+G for VSCodian panels (BH-033)", async () => {
  const { commands, keybindings, menus } = await contributions();
  const commandId = "vscodian.markdown.goToLine";
  assert.equal(
    commands.find((command) => command.command === commandId)?.title,
    "Go to Line…",
  );
  const binding = keybindings.find((binding) => binding.command === commandId)!;
  assert.equal(binding.key, "ctrl+g");
  assert.equal(binding.mac, "ctrl+g");
  assert.equal(
    binding.when,
    "activeCustomEditorId == 'vscodian.markdown.editor' && vscodian.markdown.plugin.editor && vscodian.markdown.editorFocus",
  );
  assert.equal(
    menus.commandPalette.find((item) => item.command === commandId)?.when,
    "activeCustomEditorId == 'vscodian.markdown.editor' && vscodian.markdown.plugin.editor",
  );
});

test("Copy Link for Notes follows Copy Link for Agents in the note's menu, on the editor plugin so it outlives the agent bridge", async () => {
  const { commands, keybindings, menus, configuration } = await contributions();
  const notes = "vscodian.markdown.copyLinkForNotes";
  const agent = "vscodian.markdown.copyLinkForAgent";
  const title = (id: string) =>
    commands.find((command) => command.command === id)?.title;
  assert.equal(title(notes), "Copy Link for Notes");
  assert.equal(title(agent), "Copy Link for Agents");
  const menu = menus["webview/context"];
  const at = (id: string) => menu.findIndex((item) => item.command === id);
  const agentItem = menu[at(agent)]!;
  const notesItem = menu[at(notes)]!;
  // Right after the agent item, in its group at the next order.
  assert.equal(at(notes), at(agent) + 1);
  assert.equal(agentItem.group, "0_agent@1");
  assert.equal(notesItem.group, "0_agent@2");
  // The same selection and section conditions; only the plugin clause differs,
  // and it is the editor's, which stays on when the agent bridge is off.
  const clauses = (when: string) => when.split(" && ");
  const base = (when: string) =>
    clauses(when).filter((clause) => !clause.includes(".plugin."));
  assert.deepEqual(base(notesItem.when), base(agentItem.when));
  assert.ok(base(notesItem.when).includes("vscodian.markdown.hasSelection"));
  assert.ok(
    clauses(agentItem.when).includes("vscodian.markdown.plugin.agentBridge"),
  );
  assert.ok(
    clauses(notesItem.when).includes("vscodian.markdown.plugin.editor"),
  );
  assert.ok(!notesItem.when.includes("agentBridge"));
  // The palette mirrors the agent item, with the same plugin swap.
  const palette = (id: string) =>
    menus.commandPalette.find((item) => item.command === id)?.when;
  assert.equal(
    palette(notes),
    palette(agent)?.replace("plugin.agentBridge", "plugin.editor"),
  );
  // No key, no setting of its own, and nothing sends it to an agent.
  assert.equal(
    keybindings.some((binding) => binding.command === notes),
    false,
  );
  assert.equal(
    Object.keys(sectionProperties(configuration)).some((key) =>
      key.includes("copyLinkForNotes"),
    ),
    false,
  );
  // Look Up and Selection Actions keep their order after it.
  const group = (id: string) => menu[at(id)]?.group;
  assert.deepEqual(
    ["vscodian.markdown.selectionActions", "vscodian.markdown.lookUp"].map(
      group,
    ),
    ["0_agent@3", "0_agent@4"],
  );
});

/**
 * The commands the note's menu can offer in a context: the entries of
 * `webview/context`, with a submenu's items counted when the submenu's own
 * clause holds. Keys the extension sets (plugin switches, settings, the
 * selection flags) are all on, so only the menu's own context can keep an
 * item out: a restriction removed from an item shows up as an item offered.
 */
async function offeredCommands(
  context: { webviewSection: string; hasSelection: boolean },
  isMac: boolean,
): Promise<string[]> {
  const { menus, submenus } = await contributions();
  const stamped = JSON.parse(inspectorMenuContext());
  const values: Record<string, string | boolean> = {
    webviewId: "vscodian.markdown.editor",
    "config.vscodian.markdown.preset": "obsidian",
    isMac,
    ...stamped,
    webviewSection: context.webviewSection,
    "vscodian.markdown.hasSelection": context.hasSelection,
  };
  const read = (key: string) =>
    values[key] ??
    (key.startsWith("vscodian.") || key.startsWith("config.vscodian.")
      ? true
      : undefined);
  const holds = (when: string) => evaluateWhen(when, read);
  const submenuItems = Object.fromEntries(
    submenus.map(({ id }) => [
      id,
      (menus as Record<string, readonly { command: string; when: string }[]>)[
        id
      ] ?? [],
    ]),
  );
  return menus["webview/context"].flatMap((entry) => {
    if (!holds(entry.when)) {
      return [];
    }
    if ("command" in entry && entry.command) {
      return [entry.command];
    }
    const inside = submenuItems[(entry as { submenu: string }).submenu] ?? [];
    return inside
      .filter((item) => holds(item.when))
      .map((item) => item.command);
  });
}

test("the diagram lightbox's menu offers exactly Copy Link for Agents and for Notes", async () => {
  const copyLinks = [
    "vscodian.markdown.copyLinkForAgent",
    "vscodian.markdown.copyLinkForNotes",
  ];
  for (const isMac of [true, false]) {
    const inspector = { webviewSection: "diagramInspector" };
    // Its context always has a selection: with none selected they refer to
    // the whole diagram.
    assert.deepEqual(
      await offeredCommands({ ...inspector, hasSelection: true }, isMac),
      copyLinks,
    );
    assert.deepEqual(
      await offeredCommands({ ...inspector, hasSelection: false }, isMac),
      [],
    );
  }
  assert.equal(
    JSON.parse(inspectorMenuContext())["vscodian.markdown.hasSelection"],
    true,
  );
  // The evaluator is not vacuous: the note's own menu offers its editing
  // items too, and the two links among them.
  const inNote = await offeredCommands(
    { webviewSection: "markdownContent", hasSelection: true },
    true,
  );
  assert.ok(copyLinks.every((command) => inNote.includes(command)));
  assert.ok(inNote.includes("vscodian.markdown.toggleBold"));
  assert.ok(inNote.includes("vscodian.markdown.lookUp"));
});

test("a note's keybindings need the note to have focus, not only to be active", async () => {
  // activeCustomEditorId stays set while focus is in the Explorer or a
  // chat, where Cmd+B must toggle the sidebar rather than bold the note.
  const { keybindings } = await contributions();
  assert.ok(keybindings.length > 0);
  for (const binding of keybindings) {
    // Require editorFocus only when the binding targets our custom editor.
    // A workbench binding that merely negates `activeCustomEditorId` (e.g.
    // Toggle Text Editor while the built-in Markdown editor has focus) must
    // not demand webview focus.
    if (!/activeCustomEditorId\s*==/.test(binding.when ?? "")) {
      continue;
    }
    assert.match(
      binding.when ?? "",
      /&& vscodian\.markdown\.editorFocus$/,
      binding.command,
    );
  }
});

test("Ctrl/Cmd+E toggles VSCodian and the host text editor, not Source mode", async () => {
  const { keybindings, commands } = await contributions();
  assert.ok(
    commands.some(
      (command) => command.command === "vscodian.markdown.toggleTextEditor",
    ),
  );
  assert.ok(
    !keybindings.some(
      (binding) =>
        binding.command === "vscodian.markdown.toggleSourceMode" &&
        (/\bctrl\+e\b/i.test(binding.key ?? "") ||
          (binding.mac !== undefined && /\bcmd\+e\b/i.test(binding.mac))),
    ),
    "toggleSourceMode must stay unbound from Ctrl/Cmd+E",
  );
  const bindings = keybindings.filter(
    (binding) => binding.command === "vscodian.markdown.toggleTextEditor",
  );
  assert.equal(bindings.length, 2);
  for (const binding of bindings) {
    assert.equal(binding.key, "ctrl+e");
    assert.equal(binding.mac, "cmd+e");
  }
  const inVSCodian = bindings.find((binding) =>
    /activeCustomEditorId == 'vscodian\.markdown\.editor'/.test(
      binding.when ?? "",
    ),
  );
  const inText = bindings.find((binding) =>
    /editorLangId == 'markdown'/.test(binding.when ?? ""),
  );
  assert.ok(inVSCodian, "one binding for VSCodian focus");
  assert.match(inVSCodian!.when ?? "", /&& vscodian\.markdown\.editorFocus$/);
  assert.ok(inText, "one binding for the built-in Markdown text editor");
  assert.match(inText!.when ?? "", /editorTextFocus && !activeCustomEditorId/);
  // Only a note's own text editor (.md or .markdown): elsewhere the toggle does nothing and
  // would still take VS Code's Quick Open (Cmd+E: Use Selection for Find).
  assert.match(inText!.when ?? "", /&& !isInDiffEditor/);
  assert.match(
    inText!.when ?? "",
    /&& resourceFilename =~ \/\\\.\(md\|markdown\)\$\/i$/,
  );
  assert.doesNotMatch(
    inText!.when ?? "",
    /activeCustomEditorId == 'vscodian\.markdown\.editor'/,
  );
});

// The editor host sets `vscodian.markdown.plugin.<id>` for the editor features
// and the three core ones; outline and ideContext set their own. A window
// feature (templates, scratch, ...) has no such key, so a command that
// waits for it is never in the palette: use scope "workbench" for those.
test("no contribution waits for a plugin context key that nothing sets", async () => {
  const settable = new Set([
    ...features.map((manifest) => manifest.id),
    "editor",
    "commands",
    "livePreview",
    "outline",
    "ideContext",
  ]);
  const used = new Set(
    [
      ...JSON.stringify(await contributions()).matchAll(
        /vscodian\.markdown\.plugin\.(\w+)/g,
      ),
    ].map((match) => match[1]!),
  );
  assert.deepEqual(
    [...used].filter((id) => !settable.has(id)),
    [],
  );
});

test("every setting VSCodian contributes has a description, which Settings shows under its name", async () => {
  const generated = await contributions();
  const properties = sectionProperties(generated.configuration) as Record<
    string,
    Record<string, unknown>
  >;
  const described = (schema: Record<string, unknown>) =>
    [schema.description, schema.markdownDescription].some(
      (text) => typeof text === "string" && text.trim() !== "",
    );
  assert.deepEqual(
    Object.keys(properties).filter((id) => !described(properties[id]!)),
    [],
  );
});

test("Settings shows VSCodian's settings in titled sections, the everyday ones first and the plugin switches last", async () => {
  const { configuration } = await contributions();
  const sections = configuration as unknown as {
    title: string;
    order?: number;
    properties: Record<string, { order?: number }>;
  }[];
  assert.deepEqual(
    sections.map((section) => section.title),
    [
      "Editor",
      "Links and files",
      "Properties",
      "Lists and formatting",
      "Views and side bar",
      "Embeds, diagrams and math",
      "Git",
      "Agents",
      "Plugin switches",
    ],
  );
  assert.deepEqual(
    sections.map((section) => section.order),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  const inOrder = (section: (typeof sections)[number]) =>
    Object.entries(section.properties)
      .sort(([, a], [, b]) => a.order! - b.order!)
      .map(([id]) => id);
  assert.deepEqual(inOrder(sections[0]!).slice(0, 2), [
    "vscodian.markdown.preset",
    "vscodian.markdown.editor.defaultMode",
  ]);
  const switches = /^vscodian\.markdown\.plugins\./u;
  for (const section of sections.slice(0, -1)) {
    assert.deepEqual(
      inOrder(section).filter((id) => switches.test(id)),
      [],
      section.title,
    );
  }
});

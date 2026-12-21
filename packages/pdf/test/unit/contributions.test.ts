import assert from "node:assert/strict";
import { test } from "node:test";
import { extensionManifest, pdfContributes } from "./support/manifest";

interface Contributes {
  commands: { command: string; title: string; enablement?: string }[];
  configuration: { properties: Record<string, unknown> };
  menus: Record<string, { command: string; when?: string }[]>;
  keybindings?: {
    command: string;
    key?: string;
    mac?: string;
    when?: string;
  }[];
}

const contributes = pdfContributes<Contributes>();

test("the selection envelope command is contributed and hidden from the palette", () => {
  assert.ok(
    contributes.commands.some(
      (entry) => entry.command === "vscodeEmbedPdf.bridge.envelope",
    ),
  );
  const palette = (
    contributes.menus.commandPalette as { command: string; when?: string }[]
  ).find((entry) => entry.command === "vscodeEmbedPdf.bridge.envelope");
  assert.equal(palette?.when, "false");
  assert.equal(
    (contributes.keybindings ?? []).some(
      (entry) => entry.command === "vscodeEmbedPdf.bridge.envelope",
    ),
    false,
  );
});

test("Copy Link for Agents is the only agent command; Copy for Agent and Ask Agent are gone", () => {
  const commands = contributes.commands.map((entry) => entry.command);
  assert.ok(commands.includes("vscodian.pdf.copyLinkForAgent"));
  assert.ok(!commands.includes("vscodian.pdf.copyForAgent"));
  for (const [menu, entries] of Object.entries(contributes.menus)) {
    assert.ok(
      !entries.some((entry) => entry.command === "vscodian.pdf.copyForAgent"),
      menu,
    );
  }
  assert.ok(
    contributes.menus["webview/context"]?.some(
      (entry) => entry.command === "vscodian.pdf.copyLinkForAgent",
    ),
    "webview/context",
  );
  assert.ok(
    !(contributes.menus["editor/title"] ?? []).some(
      (entry) => entry.command === "vscodian.pdf.copyLinkForAgent",
    ),
    "editor/title must not list Copy Link for Agents",
  );
  const palette = (contributes.menus["commandPalette"] ?? []).find(
    (entry) => entry.command === "vscodian.pdf.copyLinkForAgent",
  );
  assert.ok(palette, "commandPalette still registers the command entry");
  assert.equal(
    palette?.when,
    "false",
    "commandPalette hides Copy Link for Agents",
  );
  assert.ok(
    !(contributes.keybindings ?? []).some(
      (entry) => entry.command === "vscodian.pdf.copyForAgent",
    ),
  );
  // Ask Agent was renamed Copy Link for Agent, then Copy link to this, then
  // Copy Link for Agents; no leftover id, title or setting.
  assert.deepEqual(
    contributes.commands
      .filter((entry) => /agent/iu.test(entry.command))
      .map((entry) => entry.title),
    ["Copy Link for Agents"],
  );
  assert.doesNotMatch(
    JSON.stringify(contributes),
    /Copy Link for Agent(?!s)|Copy link to this/u,
  );
  assert.ok(!JSON.stringify(contributes).includes("askAgent"));
  assert.ok(
    "vscodian.pdf.copyLinkForAgent.target" in
      contributes.configuration.properties,
  );
});

test("Copy Link for Notes sits right after Copy Link for Agents, on the same condition, and is not an agent command", () => {
  const menu = contributes.menus["webview/context"] ?? [];
  const entry = (command: string) =>
    menu.find((item) => item.command === command) as
      { when?: string; group?: string } | undefined;
  const agents = entry("vscodian.pdf.copyLinkForAgent");
  const notes = entry("vscodian.pdf.copyLinkForNotes");
  assert.ok(agents && notes, "both items are on webview/context");
  assert.equal(notes.when, agents.when);
  assert.equal(agents.group, "0_agent@1");
  assert.equal(notes.group, "0_agent@2");
  // Nothing else in the group takes the slot between them or ahead of the next.
  const groupOrders = menu
    .map((item) => (item as { group?: string }).group)
    .filter((group) => group?.startsWith("0_agent@"));
  assert.equal(new Set(groupOrders).size, groupOrders.length, "one per slot");
  const command = contributes.commands.find(
    (item) => item.command === "vscodian.pdf.copyLinkForNotes",
  );
  assert.equal(command?.title, "Copy Link for Notes");
  assert.equal(
    command?.enablement,
    contributes.commands.find(
      (item) => item.command === "vscodian.pdf.copyLinkForAgent",
    )?.enablement,
  );
  // Like the agent item: out of the palette and the title bar, and no keys.
  const palette = (contributes.menus["commandPalette"] ?? []).find(
    (item) => item.command === "vscodian.pdf.copyLinkForNotes",
  );
  assert.equal(palette?.when, "false");
  assert.ok(
    !(contributes.menus["editor/title"] ?? []).some(
      (item) => item.command === "vscodian.pdf.copyLinkForNotes",
    ),
  );
  assert.ok(
    !(contributes.keybindings ?? []).some(
      (item) => item.command === "vscodian.pdf.copyLinkForNotes",
    ),
  );
  // It never reaches an agent chat, so it has no target setting of its own.
  assert.ok(
    !Object.keys(contributes.configuration.properties).some((key) =>
      key.includes("copyLinkForNotes"),
    ),
  );
});

test("every default shortcut is scoped to the PDF viewer, to non-input focus and to the opt-out setting", () => {
  const bindings = (contributes.keybindings ?? []) as {
    key: string;
    mac?: string;
    command: string;
    when?: string;
  }[];
  assert.ok(bindings.length > 0);
  const seen = new Set<string>();
  for (const { key, mac, command, when } of bindings) {
    // Outline Ctrl+Alt+O must win over Go to Symbol even when the webview or
    // side bar has focus; it uses focusedView instead of the shared guards.
    if (
      command === "vscodian.markdown.outline.focus" ||
      command === "workbench.action.closeSidebar" ||
      command === "workbench.action.closeAuxiliaryBar" ||
      command === "workbench.action.closePanel"
    ) {
      assert.match(when ?? "", /config\.vscodian\.pdf\.keyboardShortcuts/u);
      assert.ok(key === "ctrl+alt+o" || mac === "ctrl+cmd+o", command);
      for (const chord of new Set([key, mac ?? key])) {
        assert.ok(!seen.has(`${chord}|${when}`), `duplicate ${chord}`);
        seen.add(`${chord}|${when}`);
      }
      continue;
    }
    assert.ok(command.startsWith("vscodian.pdf."), command);
    for (const clause of [
      "activeCustomEditorId == 'vscodian.pdf.viewer'",
      "!inputFocus",
      "!sideBarFocus",
      "!panelFocus",
      "!auxiliaryBarFocus",
      "config.vscodian.pdf.keyboardShortcuts",
    ]) {
      assert.ok(when?.includes(clause), `${command} (${key}) lacks ${clause}`);
    }
    // No two of our own bindings share a key under the same condition.
    for (const chord of new Set([key, mac ?? key])) {
      assert.ok(!seen.has(`${chord}|${when}`), `duplicate ${chord}`);
      seen.add(`${chord}|${when}`);
    }
  }
  const setting = contributes.configuration.properties[
    "vscodian.pdf.keyboardShortcuts"
  ] as { default: boolean };
  assert.equal(setting.default, true);
});

test("Ctrl+Alt+O focuses the Outline for a PDF, and closes the chrome that hosts it when the PDF side is focused", () => {
  const bindings = (contributes.keybindings ?? []) as {
    key: string;
    mac?: string;
    command: string;
    when?: string;
  }[];
  const outlineKeys = bindings.filter((entry) => entry.key === "ctrl+alt+o");
  assert.deepEqual(
    outlineKeys.map((entry) => [entry.command, entry.mac, entry.when]).sort(),
    [
      [
        "vscodian.markdown.outline.focus",
        "ctrl+cmd+o",
        "activeCustomEditorId == 'vscodian.pdf.viewer' && focusedView != 'vscodian.markdown.outline' && config.vscodian.pdf.keyboardShortcuts",
      ],
      [
        "workbench.action.closeAuxiliaryBar",
        "ctrl+cmd+o",
        "vscodian.outline.side == pdf && focusedView == 'vscodian.markdown.outline' && auxiliaryBarFocus && config.vscodian.pdf.keyboardShortcuts",
      ],
      [
        "workbench.action.closePanel",
        "ctrl+cmd+o",
        "vscodian.outline.side == pdf && focusedView == 'vscodian.markdown.outline' && panelFocus && config.vscodian.pdf.keyboardShortcuts",
      ],
      [
        "workbench.action.closeSidebar",
        "ctrl+cmd+o",
        "vscodian.outline.side == pdf && focusedView == 'vscodian.markdown.outline' && sideBarFocus && config.vscodian.pdf.keyboardShortcuts",
      ],
    ].sort(),
  );
  // Title actions from expand/follow still hang off the outline view, for a PDF in front.
  const menus = contributes.menus["view/title"] as {
    command: string;
    when: string;
  }[];
  assert.ok(
    menus.some(
      (item) =>
        item.command === "vscodian.pdf.expandOutline" &&
        item.when ===
          "view == vscodian.markdown.outline && vscodian.outline.side == pdf",
    ),
  );
  assert.ok(
    menus.some(
      (item) => item.command === "vscodian.pdf.enableOutlineFollowCursor",
    ),
  );
  assert.ok(
    menus.some(
      (item) => item.command === "vscodian.pdf.disableOutlineFollowCursor",
    ),
  );
});

test("Ctrl/Cmd+Shift+O opens Go to Outline Item… on the PDF viewer without colliding with Markdown or outline focus", () => {
  const goTo = contributes.commands.find(
    (entry) => entry.command === "vscodian.pdf.goToOutlineItem",
  );
  assert.equal(goTo?.title, "Go to Outline Item…");
  const bindings = (contributes.keybindings ?? []) as {
    key: string;
    mac?: string;
    command: string;
    when?: string;
  }[];
  const shiftO = bindings.filter(
    (entry) => entry.key === "ctrl+shift+o" || entry.mac === "cmd+shift+o",
  );
  assert.deepEqual(
    shiftO.map((entry) => [entry.command, entry.key, entry.mac, entry.when]),
    [
      [
        "vscodian.pdf.goToOutlineItem",
        "ctrl+shift+o",
        "cmd+shift+o",
        "activeCustomEditorId == 'vscodian.pdf.viewer' && !inputFocus && !sideBarFocus && !panelFocus && !auxiliaryBarFocus && config.vscodian.pdf.keyboardShortcuts",
      ],
    ],
  );
  // Outline focus stays on Ctrl+Alt+O / Ctrl+Cmd+O, not Shift+O.
  assert.equal(
    bindings.some(
      (entry) =>
        entry.command === "vscodian.markdown.outline.focus" &&
        (entry.key === "ctrl+shift+o" || entry.mac === "cmd+shift+o"),
    ),
    false,
  );
  const palette = (
    contributes.menus.commandPalette as { command: string; when?: string }[]
  ).find((entry) => entry.command === "vscodian.pdf.goToOutlineItem");
  assert.equal(palette?.when, "activeCustomEditorId == 'vscodian.pdf.viewer'");
});

test("Look Up is a setting, hidden from the palette and offered on macOS when enabled, with the clicked word resolved by its command", () => {
  const setting = contributes.configuration.properties[
    "vscodian.pdf.lookUp.enabled"
  ] as { default: boolean };
  assert.equal(setting.default, true);
  const palette = (
    contributes.menus.commandPalette as { command: string; when?: string }[]
  ).find((entry) => entry.command === "vscodian.pdf.lookUp");
  assert.equal(palette?.when, "false");
  const menu = (
    contributes.menus["webview/context"] as { command: string; when?: string }[]
  ).find((entry) => entry.command === "vscodian.pdf.lookUp");
  assert.match(menu?.when ?? "", /isMac/u);
  assert.match(menu?.when ?? "", /config\.vscodian\.pdf\.lookUp\.enabled/u);
});

test("turning the page keeping the place: Option+Arrow on macOS, Ctrl+Alt+Arrow elsewhere, never plain Alt+Arrow (VS Code Go Back/Forward)", () => {
  const bindings = (contributes.keybindings ?? []) as {
    key: string;
    mac?: string;
    command: string;
  }[];
  const keep = bindings.filter((entry) => /KeepingPlace$/u.test(entry.command));
  assert.deepEqual(
    keep
      .map((entry) => [
        entry.command.replace("vscodian.pdf.", ""),
        entry.key,
        entry.mac,
      ])
      .sort(),
    [
      ["nextPageKeepingPlace", "ctrl+alt+down", "alt+down"],
      ["nextPageKeepingPlace", "ctrl+alt+right", "alt+right"],
      ["previousPageKeepingPlace", "ctrl+alt+left", "alt+left"],
      ["previousPageKeepingPlace", "ctrl+alt+up", "alt+up"],
    ],
  );
  for (const entry of bindings) {
    assert.ok(
      !/^alt\+(left|right)$/u.test(entry.key),
      `${entry.command}: ${entry.key} would take VS Code's Go Back/Forward`,
    );
  }
});

test("zen mode: Enter and Exit are chosen by inZenMode, bound to Ctrl+Alt+Z (Ctrl+Cmd+Z on macOS) and Esc Esc, only in the PDF editor and under the shortcuts setting", () => {
  const commands = contributes.commands.map((entry) => entry.command);
  assert.ok(
    commands.includes("vscodian.pdf.enterZen") &&
      commands.includes("vscodian.pdf.exitZen"),
  );
  const zen = (contributes.keybindings ?? []).filter((entry) =>
    /Zen$/u.test(entry.command),
  );
  assert.deepEqual(
    zen.map((entry) => [
      entry.command.replace("vscodian.pdf.", ""),
      entry.key,
      entry.mac,
    ]),
    [
      ["enterZen", "ctrl+alt+z", "ctrl+cmd+z"],
      ["exitZen", "ctrl+alt+z", "ctrl+cmd+z"],
      ["exitZen", "escape escape", undefined],
    ],
  );
  for (const entry of zen) {
    assert.match(
      entry.when ?? "",
      /activeCustomEditorId == 'vscodian\.pdf\.viewer'/u,
    );
    assert.match(entry.when ?? "", /config\.vscodian\.pdf\.keyboardShortcuts/u);
    assert.match(
      entry.when ?? "",
      entry.command.endsWith("enterZen") ? /!inZenMode/u : /(?<!!)inZenMode/u,
    );
  }
});

test("settings commands: Open Settings and the common toggles are in the palette, with a Settings… entry in the viewer menu", () => {
  const commands = contributes.commands.map((entry) => entry.command);
  for (const id of [
    "openSettings",
    "toggleSmoothScrolling",
    "toggleKeyboardShortcuts",
    "setDefaultZoom",
    "setDefaultPageLayout",
    "setDefaultScrollMode",
  ]) {
    assert.ok(commands.includes(`vscodian.pdf.${id}`), id);
    const hidden = (
      contributes.menus.commandPalette as { command: string; when?: string }[]
    ).find((entry) => entry.command === `vscodian.pdf.${id}`);
    assert.equal(
      hidden,
      undefined,
      `${id} must be available whatever the active editor is`,
    );
  }
  assert.ok(
    (contributes.menus["webview/context"] as { command: string }[]).some(
      (entry) => entry.command === "vscodian.pdf.openSettings",
    ),
  );
});

test("the viewer declares limited Restricted Mode support, so PDFs render instead of opening as raw bytes", () => {
  const manifest = extensionManifest<{
    capabilities?: {
      untrustedWorkspaces?: {
        supported?: unknown;
        restrictedConfigurations?: string[];
      };
    };
  }>();
  const untrusted = manifest.capabilities?.untrustedWorkspaces;
  assert.equal(untrusted?.supported, "limited");
  // The local MCP server must never be switched on by a workspace setting of an untrusted folder.
  assert.ok(
    untrusted?.restrictedConfigurations?.includes(
      "vscodian.pdf.agentBridge.enabled",
    ),
  );
  assert.ok(
    untrusted?.restrictedConfigurations?.includes(
      "vscodian.pdf.copyLinkForAgent.target",
    ),
  );
  // The list is the extension's, shared with VSCodian's Markdown settings.
  for (const key of untrusted?.restrictedConfigurations ?? []) {
    if (key.startsWith("vscodian.pdf.")) {
      assert.ok(key in contributes.configuration.properties, key);
    }
  }
});

test("PDF location history has distinct commands and does not claim native or Vim shortcuts", () => {
  for (const name of ["historyBack", "historyForward"]) {
    const command = `vscodian.pdf.${name}`;
    assert.ok(contributes.commands.some((entry) => entry.command === command));
    assert.ok(
      contributes.menus["editor/title"]?.some(
        (entry) => entry.command === command,
      ),
    );
    assert.ok(
      !(contributes.keybindings ?? []).some(
        (entry) => entry.command === command,
      ),
    );
  }
});

test("Copy Link for Agents is enabled when the PDF is active even without selection", () => {
  const command = contributes.commands.find(
    (entry) => entry.command === "vscodian.pdf.copyLinkForAgent",
  );
  assert.ok(command, "Copy link command");
  assert.match(
    command!.enablement ?? "",
    /vscodian\.pdf\.pdfActive/,
    "enablement requires an active PDF, not a selection",
  );
  assert.doesNotMatch(
    command!.enablement ?? "",
    /hasSelection/,
    "enablement must not require hasSelection",
  );
  const context = contributes.menus["webview/context"]?.find(
    (entry) => entry.command === "vscodian.pdf.copyLinkForAgent",
  );
  assert.ok(context?.when, "webview/context when");
  assert.match(context!.when!, /webviewId == 'vscodian\.pdf\.viewer'/);
  assert.doesNotMatch(
    context!.when!,
    /hasSelection/,
    "context menu must work without a selection",
  );
  assert.ok(
    !contributes.commands.some((entry) => /add notes/iu.test(entry.title)),
    "no Add notes command",
  );
  assert.ok(
    !JSON.stringify(contributes).includes("Add notes"),
    "no Add notes contribution",
  );
});

test("pdfRegions setting defaults off and gates Select Region menus and shortcut", () => {
  const setting = contributes.configuration.properties[
    "vscodian.pdf.regions.enabled"
  ] as { type?: string; default?: boolean } | undefined;
  assert.ok(setting, "vscodian.pdf.regions.enabled must be contributed");
  assert.equal(setting?.type, "boolean");
  assert.equal(setting?.default, false);

  const gatedMenus = [
    "editor/title",
    "commandPalette",
    "webview/context",
  ] as const;
  for (const menu of gatedMenus) {
    const entry = contributes.menus[menu]?.find(
      (item) => item.command === "vscodian.pdf.selectRegionTool",
    );
    assert.ok(entry, `${menu} Select Region entry`);
    assert.match(
      entry!.when ?? "",
      /config\.vscodian\.pdf\.regions\.enabled/,
      `${menu} must require regions.enabled`,
    );
  }

  const binding = (contributes.keybindings ?? []).find(
    (entry) => entry.command === "vscodian.pdf.selectRegionTool",
  );
  assert.ok(binding, "Select Region keybinding");
  assert.match(
    binding!.when ?? "",
    /config\.vscodian\.pdf\.regions\.enabled/,
    "keybinding must require regions.enabled",
  );
});

test("PDF shares the Markdown Outline without a separate view or welcome text", () => {
  const pdf = pdfContributes();
  assert.equal(pdf.views, undefined);
  assert.equal(pdf.viewsWelcome, undefined);
});

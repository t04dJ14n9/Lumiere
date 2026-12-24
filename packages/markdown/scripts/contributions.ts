import { readdirSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import type { Manifest, ViewContainer } from "../src/shared/manifest";
import { settingSections } from "./setting-sections";
import {
  EDITOR_SUBMENUS,
  type EditorSubmenu,
} from "../src/shared/editor-menus";
import {
  MARKDOWN_EDITOR,
  whenActive,
  whenWebview,
} from "../src/shared/editor-provider";
import { contributionId, SETTING_PREFIX } from "../src/shared/setting-schema";
import { viewReadyContext } from "../src/shared/view-context";
const pluginsDirectory = fileURLToPath(
  new URL("../src/plugins", import.meta.url),
);

/** The activity-bar container for VSCodian's vault views; VS Code rejects dots in a container id. */
export const VSCODIAN_CONTAINER = "vscodian";
/** Monochrome, 24x24; the activity bar paints it as a mask. */
export const VSCODIAN_CONTAINER_ICON = "media/vscodian-activity-bar.svg";

/**
 * VSCodian's `contributes`, generated from its plugin manifests and `extra`
 * (a test's own manifests).
 */
export async function contributions(extra: readonly Manifest[] = []) {
  const manifests: Manifest[] = [];
  // Sorted here: Windows lists folders in another order, and package.json must
  // come out the same.
  for (const directory of readdirSync(pluginsDirectory).sort()) {
    const file = path.resolve(pluginsDirectory, directory, "manifest.ts");
    if (!existsSync(file)) {
      continue;
    }
    const module = (await import(pathToFileURL(file).href)) as {
      default: Manifest;
    };
    manifests.push(module.default);
  }
  manifests.push(...extra);
  const commands = manifests.flatMap((manifest) =>
    (manifest.contributes?.commands ?? []).map((command) => ({
      command: contributionId(command.id),
      title: command.title,
      category: "VSCodian",
      ...(command.icon ? { icon: command.icon } : {}),
      ...(command.shortTitle ? { shortTitle: command.shortTitle } : {}),
    })),
  );
  const submenus = editorSubmenus(manifests);
  const noteMenu: NoteMenuEntry[] = [
    ...manifestMenus(manifests, "webview/context"),
    ...submenus.entries,
  ];
  const menus = manifests.flatMap((manifest) =>
    (manifest.contributes?.commands ?? []).map((command) =>
      withWhen(
        { command: contributionId(command.id) },
        command.palette === false
          ? "false"
          : contributionWhen(manifest, command),
      ),
    ),
  );
  const views = viewsByContainer(manifests);
  const viewsWelcome = manifests.flatMap((manifest) =>
    (manifest.contributes?.views ?? []).flatMap((view) =>
      view.welcome
        ? [
            {
              view: contributionId(view.id),
              contents: view.welcome,
              when: `!${viewReadyContext(contributionId(view.id))}`,
            },
          ]
        : [],
    ),
  );
  return {
    customEditors: [
      {
        viewType: MARKDOWN_EDITOR.viewType,
        displayName: MARKDOWN_EDITOR.displayName,
        selector: MARKDOWN_EDITOR.filenamePatterns.map((filenamePattern) => ({
          filenamePattern,
        })),
        priority: MARKDOWN_EDITOR.priority,
      },
    ],
    commands,
    submenus: submenus.submenus,
    keybindings: manifests.flatMap((manifest) =>
      [
        ...(manifest.contributes?.commands ?? []).filter(
          (command) => command.key,
        ),
        ...(manifest.contributes?.keybindings ?? []),
      ].map((command) =>
        withWhen(
          {
            command: contributionId(command.id),
            key: command.key,
            ...(command.mac ? { mac: command.mac } : {}),
            ...("args" in command ? { args: command.args } : {}),
          },
          contributionKeyWhen(manifest, command),
        ),
      ),
    ),
    views,
    ...(viewsWelcome.length > 0 ? { viewsWelcome } : {}),
    ...(views.vscodian.length > 0
      ? {
          viewsContainers: {
            activitybar: [
              {
                id: VSCODIAN_CONTAINER,
                title: "VSCodian",
                icon: VSCODIAN_CONTAINER_ICON,
              },
            ],
          },
        }
      : {}),
    menus: {
      commandPalette: menus,
      "webview/context": noteMenu,
      ...submenus.menus,
      "view/title": manifestMenus(manifests, "view/title"),
      "view/item/context": manifestMenus(manifests, "view/item/context"),
      "editor/title": [
        ...manifestMenus(manifests, "editor/title"),
        {
          command: contributionId("openAsText"),
          when: `${whenActive(MARKDOWN_EDITOR)} && ${contributionId("plugin.commands")}`,
          group: "navigation",
        },
      ],
    },
    configuration: settingSections(SETTING_PREFIX, {
      ...Object.fromEntries(
        manifests
          .filter((manifest) => manifest.kind === "feature")
          .map((manifest) => [
            contributionId(`plugins.${manifest.id}.enabled`),
            {
              type: "boolean",
              default: manifest.defaultEnabled,
              scope: "resource",
              description: manifest.description,
            },
          ]),
      ),
      ...Object.fromEntries(
        manifests.flatMap((manifest) =>
          Object.entries(
            (manifest.config?.toJSONSchema().properties as Record<
              string,
              Record<string, unknown>
            >) ?? {},
          )
            // Fields backed by a native VS Code setting contribute nothing.
            .filter(([key]) => !manifest.nativeConfigKeys?.[key])
            .map(([key, value]) => [
              contributionId(
                manifest.configKeys?.[key] ?? `${manifest.id}.${key}`,
              ),
              { ...value, scope: "resource" },
            ]),
        ),
      ),
      [contributionId("copyLinkForAgent.target")]: {
        type: "string",
        enum: ["auto", "cursor", "chat", "claudeCode", "codex", "clipboard"],
        enumDescriptions: [
          "The editor's own chat (Cursor, or VS Code with a chat extension such as Copilot Chat) when it is the only agent installed; with Claude Code or Codex installed too, only copy, to paste into the agent you use.",
          "Cursor's agent chat, with the copied text on the clipboard to paste.",
          "VS Code's chat, with the copied text typed in.",
          "Claude Code: a new conversation with the copied text typed in.",
          "Codex: the copied text attached to the thread as a file.",
          "Only copy.",
        ],
        default: "auto",
        scope: "window",
        markdownDescription:
          "Which chat **Copy Link for Agents** opens after copying the link and passage (the link alone for a passage over 1,000 characters). Extensions cannot see which agent you are working in, so `auto` only opens a chat when the editor's own chat is the only agent; pick one here to send the copied text to it.",
      },
      [contributionId("debug.logging")]: {
        type: "boolean",
        default: false,
        scope: "window",
        description:
          "Log plugin load/stop timings and debug messages in the VSCodian output channel.",
      },
      [contributionId("plugins.external")]: {
        type: "object",
        default: {},
        additionalProperties: { type: "boolean" },
        scope: "resource",
        description:
          "Turn plugins added by other extensions on or off, by the ID each one registers with VSCodian.",
      },
      [contributionId("preset")]: {
        type: "string",
        enum: ["obsidian", "minimal"],
        default: "obsidian",
        scope: "resource",
        markdownDescription:
          "Which plugins run. `obsidian` (the default) runs the ones switched on under Plugin switches, for Obsidian's editing experience; `minimal` runs none of them and opens notes as Markdown source, to check whether a plugin causes a problem.",
      },
    }),
  };
}
type MenuLocation = NonNullable<
  NonNullable<Manifest["contributes"]>["menus"]
>[number]["location"];

interface ContributedView {
  readonly id: string;
  readonly name: string;
  readonly type?: "webview";
  /** Absent for a view that is always shown. */
  readonly when?: string;
  readonly visibility?: "visible" | "collapsed" | "hidden";
  readonly initialSize?: number;
}

/** A view's when-clause, or nothing when it has none (VS Code reads an empty one as false). */
function whenOf(clauses: readonly (string | undefined)[]): { when?: string } {
  const when = clauses.filter(Boolean).join(" && ");
  return when ? { when } : {};
}

/** The views each container shows, in plugin order. */
function viewsByContainer(manifests: readonly Manifest[]) {
  const views: Record<ViewContainer, ContributedView[]> = {
    explorer: [],
    vscodian: [],
  };
  for (const manifest of manifests) {
    for (const view of manifest.contributes?.views ?? []) {
      views[view.container ?? "explorer"].push({
        id: contributionId(view.id),
        name: view.name,
        ...(view.type ? { type: view.type } : {}),
        ...whenOf([
          view.alwaysShown ? "" : whenEnabled(manifest, view.scope),
          view.when,
        ]),
        ...(view.visibility ? { visibility: view.visibility } : {}),
        ...(view.initialSize ? { initialSize: view.initialSize } : {}),
      });
    }
  }
  return views;
}

/**
 * The when-clause for a plugin's command or view. In the editor, the editor
 * host keeps `vscodian.markdown.plugin.<id>` current for the active panel.
 * Elsewhere, the plugin's setting decides.
 */
/** Adds a `when` clause unless the contribution applies everywhere. */
function withWhen<T extends object>(
  item: T,
  when: string,
): T & { when?: string } {
  return when ? { ...item, when } : item;
}

/** Plugin enablement plus an optional per-command `when` fragment (B3). */
function contributionWhen(
  manifest: Manifest,
  contribution: { scope?: "editor" | "workbench"; when?: string },
): string {
  return [whenEnabled(manifest, contribution.scope), contribution.when]
    .filter(Boolean)
    .join(" && ");
}

function whenEnabled(
  manifest: Manifest,
  scope: "editor" | "workbench" = "editor",
): string {
  if (scope === "editor") {
    return `${whenActive(MARKDOWN_EDITOR)} && ${contributionId(`plugin.${manifest.id}`)}`;
  }
  if (manifest.kind === "core") {
    // Core workbench commands (plugin management, the editor association)
    // must work in the minimal preset too: it is the safe mode for
    // diagnosing plugins.
    return "";
  }
  return `config.${contributionId("preset")} != 'minimal' && config.${contributionId(`plugins.${manifest.id}.enabled`)}`;
}

/**
 * Keybinding when-clause: plugin enablement, optional per-command `when`
 * (B3), then editorFocus for editor-scoped keys. A note's keys also need the
 * note to have focus: VS Code keeps `activeCustomEditorId` while focus is in
 * the Explorer or a chat, and an extension binding outranks the built-in one
 * for the same key, so Cmd+B there would bold the note instead of toggling
 * the sidebar. editorFocus is last so the contributions test can assert every
 * note key ends with it.
 */
function contributionKeyWhen(
  manifest: Manifest,
  contribution: { scope?: "editor" | "workbench"; when?: string },
): string {
  const parts = [
    whenEnabled(manifest, contribution.scope),
    contribution.when,
  ].filter(Boolean);
  if ((contribution.scope ?? "editor") === "editor") {
    parts.push(contributionId("editorFocus"));
  }
  return parts.join(" && ");
}

/**
 * webview/context must use `webviewId` (VS Code docs), not
 * `activeCustomEditorId`. The latter is a workbench key that is not always
 * true while the webview context menu is built (seen on Windows/Cursor
 * remote as Cut/Copy/Paste only — no Copy Link for Agents / formatting).
 * PDF already gates on webviewId; match that.
 */
function menuEnablement(
  manifest: Manifest,
  location: MenuLocation,
  command: string,
): string {
  if (location === "view/title" || location === "view/item/context") {
    return whenEnabled(manifest, "workbench");
  }
  if (location === "webview/context") {
    // A window plugin's command (Rename Heading…) has no per-note
    // `plugin.<id>` key: the editor sets those for note plugins only.
    const enabled =
      commandScope(manifest, command) === "workbench"
        ? whenEnabled(manifest, "workbench")
        : contributionId(`plugin.${manifest.id}`);
    return [whenWebview(MARKDOWN_EDITOR), enabled].filter(Boolean).join(" && ");
  }
  return whenEnabled(manifest, "editor");
}

function commandScope(
  manifest: Manifest,
  command: string,
): "editor" | "workbench" {
  const contributed = manifest.contributes?.commands?.find(
    (entry) => entry.id === command,
  );
  return contributed?.scope ?? "editor";
}

function manifestMenus(
  manifests: readonly Manifest[],
  location: MenuLocation,
  submenu?: EditorSubmenu,
) {
  return manifests.flatMap((manifest) =>
    (manifest.contributes?.menus ?? [])
      .filter((menu) => menu.location === location && menu.submenu === submenu)
      .map((menu) => ({
        command: contributionId(menu.command),
        when: [menuEnablement(manifest, location, menu.command), menu.when]
          .filter(Boolean)
          .join(" && "),
        ...(menu.group ? { group: menu.group } : {}),
      })),
  );
}

/** An entry of the note's menu: a command, or a submenu of commands. */
interface NoteMenuEntry {
  readonly command?: string;
  readonly submenu?: string;
  readonly when: string;
  readonly group?: string;
}

/**
 * The note menu's submenus that some plugin fills: VS Code's `submenus`,
 * an entry for each in `webview/context`, and each one's items as a menu
 * of its own.
 */
function editorSubmenus(manifests: readonly Manifest[]) {
  const filled = (Object.keys(EDITOR_SUBMENUS) as EditorSubmenu[]).filter(
    (id) =>
      manifests.some((manifest) =>
        (manifest.contributes?.menus ?? []).some((menu) => menu.submenu === id),
      ),
  );
  return {
    submenus: filled.map((id) => ({
      id: submenuId(id),
      label: EDITOR_SUBMENUS[id].label,
    })),
    // VS Code shows a submenu only while one of its items shows, so the
    // items' clauses decide; this one keeps it to the note's menu.
    entries: filled.map((id) => ({
      submenu: submenuId(id),
      when: [
        whenWebview(MARKDOWN_EDITOR),
        ...EDITOR_SUBMENUS[id].hiddenBy.map((key) => `!${contributionId(key)}`),
      ].join(" && "),
      group: EDITOR_SUBMENUS[id].group,
    })),
    menus: Object.fromEntries(
      filled.map((id) => [
        submenuId(id),
        manifestMenus(manifests, "webview/context", id),
      ]),
    ) as Partial<Record<SubmenuId, ReturnType<typeof manifestMenus>>>,
  };
}

type SubmenuId = `${typeof SETTING_PREFIX}menu.${EditorSubmenu}`;

function submenuId(id: EditorSubmenu): SubmenuId {
  return `${SETTING_PREFIX}menu.${id}`;
}

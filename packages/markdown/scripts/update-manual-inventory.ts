/** Refreshes the generated manual inventory; existing owner parity observations are preserved. */
import { readFileSync, writeFileSync } from "node:fs";
import { contributions } from "./contributions";
import { sectionProperties } from "./setting-sections";
const escape = (value: string) =>
  value.replaceAll("|", "\\|").replaceAll("\n", " ");
async function main() {
  const generated = await contributions();
  const rows = generated.commands.map((command) => {
    const keys =
      generated.keybindings
        .filter((binding) => binding.command === command.command)
        .map((binding) =>
          binding.mac ? `${binding.key} (Mac ${binding.mac})` : binding.key,
        )
        .join("; ") || "unbound";
    const action = command.command.endsWith("consumeVimHostShortcut")
      ? "Enable Vim and press the listed keys; host commands must not steal them. This helper stays hidden from the palette."
      : command.command.endsWith("handleVimCtrlN")
        ? "Enable Vim in Live Preview and press Ctrl+N; must not open Untitled and must move like j (<C-n>). Disable Vim: Ctrl+N opens Untitled. Hidden from the palette."
        : `On a disposable fixture, run ${command.title}; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes.`;
    return `| \`${command.command}\` — ${escape(command.title)} | ${escape(keys)} | ${escape(action)} |`;
  });
  const submenus = generated.submenus.map((submenu) => {
    const items = (generated.menus[submenu.id] ?? [])
      .map(
        ({ command }) =>
          generated.commands.find((entry) => entry.command === command)
            ?.title ?? command,
      )
      .join(", ");
    const action = `Right-click the note's text and open ${submenu.label}: it lists its items beside its row, by click or Right, and each runs as from the palette, with the commands' titles.`;
    return `| \`${submenu.id}\` — ${escape(submenu.label)} | ${escape(items)} | ${escape(action)} |`;
  });
  const settingProcedure = (key: string, values: string) => {
    if (key === "vscodian.markdown.plugins.attachments.enabled") {
      return "boolean; drop/paste an image into a note, confirm a timestamp file under `files.attachmentFolder` and its embed; turn off and confirm drop/paste leave the vault unchanged; then reset.";
    }
    return `${values}; change at workspace-folder scope, verify the owning plugin scenario, then reset the override.`;
  };
  const settings = Object.entries(
    sectionProperties(generated.configuration),
  ).map(([key, value]) => {
    const entry = value as {
      default?: unknown;
      enum?: unknown[];
      type?: string;
    };
    const values = entry.enum
      ? entry.enum.map(String).join(" / ")
      : (entry.type ?? "value");
    return `| \`${key}\` | \`${escape(JSON.stringify(entry.default))}\` | ${escape(settingProcedure(key, values))} |`;
  });
  const section = [
    "<!-- command-setting-inventory:start -->",
    "## Complete command and setting acceptance inventory",
    "",
    "Use the disposable fixture vault from Setup. These rows enumerate every generated command, submenu and setting. No Obsidian observation is implied. All verify shortcuts remain unbound.",
    "",
    "| Command | Default keys | Procedure and expected outcome |",
    "| --- | --- | --- |",
    ...rows,
    "",
    "| Submenu of the note's menu | Items | Procedure and expected outcome |",
    "| --- | --- | --- |",
    ...submenus,
    "",
    "| Setting | Default | Procedure |",
    "| --- | --- | --- |",
    ...settings,
    "",
    "Attachment folder (`files.attachmentFolder`) is where dropped, pasted, and HTML-paste images are saved under timestamp names. `links.useWikilinks` changes suggestion acceptance; explicit Insert Wikilink retains wiki syntax. Strict line breaks affects rendered Markdown; source text and its line boundaries remain intact. Default mode affects newly opened panes, not restored pane state.",
    "<!-- command-setting-inventory:end -->",
  ].join("\n");
  const path = "docs/MANUAL_TEST_PLAN.md";
  const manual = readFileSync(path, "utf8");
  const pattern =
    /<!-- command-setting-inventory:start -->[\s\S]*?<!-- command-setting-inventory:end -->/;
  writeFileSync(
    path,
    pattern.test(manual)
      ? manual.replace(pattern, section)
      : `${manual}\n${section}\n`,
  );
  const parityPath = "docs/PARITY.md";
  const parity = readFileSync(parityPath, "utf8");
  const additions = [
    ...generated.commands.map((item) => `Command: ${item.command}`),
    ...generated.submenus.map((item) => `Submenu: ${item.id}`),
    ...Object.keys(sectionProperties(generated.configuration)).map(
      (key) => `Setting: ${key}`,
    ),
  ]
    .filter((item) => !parity.includes(item))
    .map(
      (item) =>
        `| ${item} | not observed | not manually observed | Manual scenario pending | not observed |`,
    );
  if (additions.length) {
    writeFileSync(
      parityPath,
      parity.trimEnd() + "\n" + additions.join("\n") + "\n",
    );
  }
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

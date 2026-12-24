import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Configuration } from "../../../src/shared/configuration";
import { fakeConfiguration } from "../../support/vscode-fake";
import { diskNavigation } from "../../support/disk-navigation";

const SETTING = "files.newNoteTemplate";
const COMMAND = "vscodian.markdown.files.newNoteTemplate";

/** A vault on disk holding `files`, and a link followed from its root note. */
async function vaultOf(t: TestContext, files: Record<string, string>) {
  const directory = await mkdtemp(join(tmpdir(), "mw-template-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const vault = join(directory, "vault");
  for (const [path, text] of Object.entries({ "Home.md": "", ...files })) {
    await mkdir(dirname(join(vault, path)), { recursive: true });
    await writeFile(join(vault, path), text);
  }
  const root = pathToFileURL(vault).href;
  const warnings: string[][] = [];
  const commands: unknown[][] = [];
  async function follow(
    link: string,
    template: string,
    options: Parameters<typeof diskNavigation>[0] & {
      /** The value is the vault's app.json, with none set in VS Code. */
      fromVault?: boolean;
    } = {},
  ) {
    const configuration: Configuration = {
      ...fakeConfiguration(),
      get: <T>(key: string, fallback: T) =>
        key === SETTING ? (template as T) : fallback,
      inspect: () => (options.fromVault ? {} : { workspaceValue: template }),
    };
    const navigation = diskNavigation({
      configuration,
      folders: true,
      onWarning: (...warning) => {
        warnings.push(warning);
        return undefined;
      },
      onCommand: (...command) => commands.push(command),
      ...options,
    });
    const uri = await navigation.resolve({
      root,
      source: pathToFileURL(join(vault, "Home.md")).href,
      path: link,
      create: true,
      folderNote: "",
    });
    assert.ok(uri);
    return readFile(new URL(uri), "utf8");
  }
  return { directory, vault, follow, warnings, commands };
}

const missing = (path: string) => [
  `The new note is empty: no template file was found at “${path}”.`,
  "Open Settings",
];

test("a new note starts with the template, character for character", async (t) => {
  // A BOM, CRLF, a properties block that is not valid YAML, Chinese, emoji,
  // a relative link, and every variable that is not a date or a time.
  const template =
    "---\r\ntags: [inbox\r\n---\r\n# {{title}} {{ date }} {{datetime}}\r\n" +
    "笔记 🌱 ![](./a.png) [[b]]\r\n";
  const { follow, warnings } = await vaultOf(t, {
    "Templates/Note.md": "﻿" + template,
  });
  assert.equal(await follow("Plan", "Templates/Note.md"), template);
  assert.deepEqual(warnings, []);
});

test("the template's date and time are filled in", async (t) => {
  const { follow } = await vaultOf(t, {
    "T.md": "{{date:YYYY}}/{{DATE:MM}} {{time:[at] YYYY}}",
  });
  const year = new Date().getFullYear();
  const month = String(new Date().getMonth() + 1).padStart(2, "0");
  assert.equal(await follow("Plan", "T.md"), `${year}/${month} at ${year}`);
});

test("month and weekday names follow the display language", async (t) => {
  const { follow } = await vaultOf(t, { "T.md": "{{date:dddd MMMM}}" });
  const now = new Date();
  const zh = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("zh-cn", options).format(now);
  assert.equal(
    await follow("Plan", "T.md", { language: "zh-cn" }),
    `${zh({ weekday: "long" })} ${zh({ month: "long" })}`,
  );
});

test("the setting's value is read from the vault root, tidied as Obsidian tidies it", async (t) => {
  const { follow, warnings } = await vaultOf(t, {
    // A plain space and a composed é.
    "My Templates/Caf\u00e9.md": "made",
    // A narrow no-break space in the file's own name.
    "Templates/My\u202fNote.md": "made",
    "Templates/Note.md": "made",
    Raw: "raw",
    "Raw.md": "not this one",
  });
  const spellings = [
    "Templates/Note",
    "/Templates//Note.md/",
    "\\Templates\\Note.md",
    // A non-breaking space and a decomposed é, written as escapes so that no
    // editor can turn them into the file's own characters.
    "My\u00a0Templates/Cafe\u0301.md",
    "Templates/My Note",
  ];
  for (const [index, value] of spellings.entries()) {
    assert.equal(await follow(`N${index}`, value), "made", value);
  }
  // A file at exactly that path is used before the one with `.md` added.
  assert.equal(await follow("Exact", "Raw"), "raw");
  assert.deepEqual(warnings, []);
});

test("an empty template makes an empty note, with no warning", async (t) => {
  const { follow, warnings } = await vaultOf(t, { "T.md": "" });
  assert.equal(await follow("Plan", "T.md"), "");
  assert.equal(await follow("Other", ""), "");
  assert.deepEqual(warnings, []);
});

test("a template that is not found leaves the note empty and says so", async (t) => {
  const { follow, warnings } = await vaultOf(t, {
    "Templates/Note.md": "made",
    ".templates/Note.md": "hidden",
    "Templates/.Note.md": "hidden",
    "Folder/x.md": "x",
  });
  const values = [
    "Nowhere",
    // The match is case-sensitive.
    "templates/Note.md",
    "Templates/note.md",
    // Hidden folders and hidden names.
    ".templates/Note.md",
    "Templates/.Note.md",
    // A folder is no template.
    "Folder",
    // Outside the vault.
    "../vault/Templates/Note.md",
  ];
  for (const [index, value] of values.entries()) {
    assert.equal(await follow(`N${index}`, value), "", value);
  }
  assert.deepEqual(warnings, values.map(missing));
});

test("the warning's button opens the setting", async (t) => {
  const { follow, commands } = await vaultOf(t, {});
  await follow("Plan", "/Templates\\\\Note", {
    onWarning: (message, button) => {
      assert.equal(message, missing("Templates/Note")[0]);
      return button;
    },
    onCommand: (...command) => commands.push(command),
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(commands, [
    [
      "runCommands",
      {
        commands: [{ command: "workbench.action.openSettings", args: COMMAND }],
      },
    ],
  ]);
});

test("a template behind a symbolic link out of the vault is not read", async (t) => {
  const { directory, vault, follow, warnings } = await vaultOf(t, {});
  await mkdir(join(directory, "outside"));
  await writeFile(join(directory, "outside", "Secret.md"), "secret");
  await symlink(join(directory, "outside"), join(vault, "Linked"), "junction");
  assert.equal(await follow("Plan", "Linked/Secret.md"), "");
  assert.deepEqual(warnings, [missing("Linked/Secret.md")]);
});

test("a template that is open gives its unsaved text", async (t) => {
  const { vault, follow } = await vaultOf(t, { "T.md": "saved" });
  const open = { [pathToFileURL(join(vault, "T.md")).href]: "typed" };
  assert.equal(await follow("Plan", "T.md", { open }), "typed");
});

test("a note is never its own template, and an existing note is not changed", async (t) => {
  const { follow, warnings } = await vaultOf(t, { "Old.md": "mine" });
  assert.equal(await follow("Template", "Template"), "");
  assert.deepEqual(warnings, [missing("Template")]);
  assert.equal(await follow("Old", "Template.md"), "mine");
  assert.equal(warnings.length, 1);
});

test("two quick clicks on one link make one note from the template", async (t) => {
  const { follow } = await vaultOf(t, { "T.md": "made" });
  assert.deepEqual(
    await Promise.all([follow("Plan", "T.md"), follow("Plan", "T.md")]),
    ["made", "made"],
  );
});

test("an existing note the link did not find is opened as it is, with no warning", async (t) => {
  // `[[Old]]` names no file called `Old`, so only the index, which may not
  // have caught up with a file another program wrote, keeps it from here.
  const { follow, warnings } = await vaultOf(t, { "Old.md": "mine" });
  assert.equal(await follow("Old", "Nowhere"), "mine");
  assert.deepEqual(warnings, []);
});

test("a link to a base or a canvas makes that file, without the template", async (t) => {
  const { vault, follow, warnings } = await vaultOf(t, { "T.md": "made" });
  assert.equal(await follow("X.base", "T.md"), "");
  assert.equal(await follow("Y.Canvas", "T.md"), "");
  assert.equal(await follow("Z.base", "Nowhere"), "");
  assert.deepEqual((await readdir(vault)).sort(), [
    "Home.md",
    "T.md",
    "X.base",
    "Y.Canvas",
    "Z.base",
  ]);
  assert.deepEqual(warnings, []);
});

test("a missing template the vault's app.json names is said to come from there", async (t) => {
  const { follow, warnings } = await vaultOf(t, {});
  await follow("Plan", "Templates/Gone", { fromVault: true });
  assert.deepEqual(warnings, [
    [
      "The new note is empty: no template file was found at “Templates/Gone” (named by newFileTemplate in the vault's Obsidian app.json).",
      "Open Settings",
    ],
  ]);
});

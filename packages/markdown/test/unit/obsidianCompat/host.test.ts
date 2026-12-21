import assert from "node:assert/strict";
import test, { mock } from "node:test";
import {
  compatFixture,
  deferred,
  NOTE_A,
  NOTE_B,
  ROOT_A,
  ROOT_B,
} from "./fixture";
import {
  obsidianCompatHost,
  WARM_UP_DELAY_MS,
} from "../../../src/plugins/obsidianCompat/host";
import type { PanelPort } from "../../../src/shared/host";
import { fakeDocument } from "../../support/vscode-fake";

test("B4: scoped snapshots, rejected edits and override caches keep two vaults independent", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  await f.change(
    `${ROOT_A}/.obsidian/types.json`,
    '{"types":{"status":"text","aliases":"aliases"}}',
  );
  await f.change(
    `${ROOT_B}/.obsidian/types.json`,
    '{"types":{"status":"number"}}',
  );
  await f.change(`${ROOT_A}/.obsidian/app.json`, '{"useMarkdownLinks":true}');
  await f.change(`${ROOT_B}/.obsidian/app.json`, '{"useMarkdownLinks":false}');
  assert.deepEqual(await f.service.getPropertyTypes({ documentUri: NOTE_A }), {
    status: "text",
    aliases: "aliases",
  });
  assert.deepEqual(await f.service.getPropertyTypes({ vaultRoot: ROOT_B }), {
    status: "number",
  });
  f.focus.uri = NOTE_B;
  await assert.rejects(
    f.service.setPropertyType({ documentUri: NOTE_A }, "status", "date"),
    /read-only.*atomic conditional writes/,
  );
  assert.equal(
    (await f.service.getPropertyTypes({ vaultRoot: ROOT_A })).status,
    "text",
  );
  assert.equal(
    (await f.service.getPropertyTypes({ documentUri: NOTE_B })).status,
    "number",
  );
  assert.equal(f.writes.length, 0);
  assert.deepEqual(
    await f.service.getObsidianOverrides({ vaultRoot: ROOT_A }),
    { "links.useWikilinks": false },
  );
  assert.deepEqual(
    await f.service.getObsidianOverrides({ vaultRoot: ROOT_B }),
    { "links.useWikilinks": true },
  );
  // types.json, app.json and templates.json in each vault.
  assert.equal(f.watchers.size, 6);
  await assert.rejects(
    f.service.getPropertyTypes({ vaultRoot: `${ROOT_A}/notes` }),
    /resolved vault root/,
  );
});

test("Obsidian app.json's alwaysUpdateLinks: false asks through effective settings", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  await f.change(`${ROOT_A}/.obsidian/app.json`, '{"alwaysUpdateLinks":false}');
  await f.configuration.prepare(NOTE_A);
  assert.equal(
    f.workbench.settings.get("linkUpdates.mode", "never", NOTE_A),
    "prompt",
  );
});

test("Always Update's saved mode wins over app.json's alwaysUpdateLinks: false", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  await f.change(`${ROOT_A}/.obsidian/app.json`, '{"alwaysUpdateLinks":false}');
  await f.configuration.prepare(NOTE_A);
  const mode = () =>
    f.workbench.settings.get("linkUpdates.mode", "prompt", NOTE_A);
  assert.equal(mode(), "prompt");
  // Always Update saves `always` for the file's folder; app.json is never written.
  f.inspections.set(`${NOTE_A}|linkUpdates.mode`, {
    workspaceFolderValue: "always",
  });
  assert.equal(mode(), "always");
  assert.equal(f.writes.length, 0);
});

test("B4: an async edit attempt retains its originating vault while focus changes", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  const sourceA = '{"types":{"due":"date"}}';
  const sourceB = '{"types":{"done":"checkbox"}}';
  await f.change(`${ROOT_A}/.obsidian/types.json`, sourceA);
  await f.change(`${ROOT_B}/.obsidian/types.json`, sourceB);
  await f.service.getPropertyTypes({ documentUri: NOTE_A });
  await f.service.getPropertyTypes({ documentUri: NOTE_B });
  const entered = deferred();
  const release = deferred();
  f.hooks.beforeRead = async (uri) => {
    if (uri === `${ROOT_A}/.obsidian/types.json`) {
      entered.resolve();
      await release.promise;
    }
  };
  f.focus.uri = NOTE_A;
  const rejectedA = assert.rejects(
    f.service.setPropertyType({ documentUri: NOTE_A }, "due", "text"),
    /read-only/,
  );
  await entered.promise;
  f.focus.uri = NOTE_B;
  try {
    await assert.rejects(
      f.service.setPropertyType({ documentUri: NOTE_B }, "done", "text"),
      /read-only/,
    );
    assert.deepEqual(
      await f.service.getPropertyTypes({ documentUri: NOTE_B }),
      {
        done: "checkbox",
      },
    );
  } finally {
    release.resolve();
  }
  await rejectedA;
  assert.equal(f.data.get(`${ROOT_A}/.obsidian/types.json`), sourceA);
  assert.equal(f.data.get(`${ROOT_B}/.obsidian/types.json`), sourceB);
  assert.equal(f.writes.length, 0);
});

test("B1: base A checked, then external B arrives before mutation; A-derived edit cannot overwrite B", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  const uri = `${ROOT_A}/.obsidian/types.json`;
  const base = '{"types":{"status":"text"}}';
  const external =
    '{"types":{"status":"checkbox","Obsidian":"future"},"metadata":true}';
  await f.change(uri, base);
  await f.service.getPropertyTypes({ documentUri: NOTE_A });
  const entered = deferred();
  const release = deferred();
  f.hooks.beforeWrite = async () => {
    // An unconditional writer has already passed its last base comparison here.
    entered.resolve();
    await release.promise;
  };
  const outcome = f.service
    .setPropertyType({ documentUri: NOTE_A }, "status", "number")
    .then(
      () => undefined,
      (error: unknown) => error,
    );
  // A safe host rejects before reaching writeText; the old host pauses inside
  // writeText after comparing A. Either path lets the external writer finish.
  await Promise.race([entered.promise, outcome]);
  f.data.set(uri, external);
  release.resolve();
  const error = await outcome;
  assert.ok(error instanceof Error, "the A-derived edit must reject");
  assert.match(error.message, /read-only.*atomic conditional writes/);
  assert.equal(f.data.get(uri), external);
  assert.equal(f.writes.length, 0);
  await f.change(uri, external);
  assert.deepEqual(await f.service.getPropertyTypes({ documentUri: NOTE_A }), {
    status: "checkbox",
    Obsidian: "future",
  });
});

test("B1: read-only edits cannot create missing configuration or delete an existing preference", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  let directoryCreates = 0;
  f.hooks.beforeMkdir = async () => {
    directoryCreates += 1;
  };
  const uri = `${ROOT_A}/.obsidian/types.json`;
  await assert.rejects(
    f.service.setPropertyType({ documentUri: NOTE_A }, "status", "text"),
    /read-only/,
  );
  assert.equal(f.data.has(uri), false);
  const source = '{"types":{"status":"text","unknown":"future"}}';
  await f.change(uri, source);
  const snapshot = await f.service.getPropertyTypes({ documentUri: NOTE_A });
  const changes: string[] = [];
  f.service.onDidChangeVaultConfig((change) => changes.push(change.vaultRoot));
  await assert.rejects(
    f.service.setPropertyType({ vaultRoot: ROOT_A }, "status", null),
    /read-only/,
  );
  assert.equal(f.data.get(uri), source);
  assert.equal(
    await f.service.getPropertyTypes({ documentUri: NOTE_A }),
    snapshot,
  );
  assert.deepEqual(changes, []);
  assert.equal(directoryCreates, 0);
  assert.equal(f.writes.length, 0);
});

test("B1/B3: host reads propagate failures and re-check file containment", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  const uri = `${ROOT_A}/.obsidian/types.json`;
  f.failures.set(
    uri,
    Object.assign(new Error("No permissions"), { code: "NoPermissions" }),
  );
  await f.change(uri, '{"types":{"keep":"text"}}');
  await assert.rejects(
    f.service.setPropertyType({ documentUri: NOTE_A }, "x", "text"),
    /unreadable/,
  );
  assert.equal(f.writes.length, 0);
  assert.equal(f.data.get(uri), '{"types":{"keep":"text"}}');
  assert.ok(
    f.authorizations.some((item) => item.root === ROOT_A && item.uri === uri),
  );
  f.failures.delete(uri);
  f.symlinks.add(`${ROOT_A}/.obsidian`);
  await assert.rejects(
    f.service.setPropertyType({ vaultRoot: ROOT_A }, "x", "text"),
    /unreadable/,
  );
  assert.equal(f.writes.length, 0);
});

test("B2: effective editor settings inspect the originating document and obey explicit layers", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  await f.change(
    `${ROOT_A}/.obsidian/app.json`,
    '{"useMarkdownLinks":true,"newLinkFormat":"relative","attachmentFolderPath":"/","newFileLocation":"current","propertiesInDocument":"hidden","livePreview":false}',
  );
  await f.configuration.prepare(NOTE_A);
  const read = () =>
    f.workbench.settings.forNote(fakeDocument({ uri: NOTE_A }));
  assert.equal(read().features?.links?.config.useWikilinks, false);
  assert.equal(read().features?.links?.config.newLinkFormat, "relative");
  assert.equal(read().features?.links?.config.newNoteFolder, ".");
  assert.equal(read().features?.links?.config.attachmentFolder, "");
  assert.equal(read().features?.properties?.config.display, "hidden");
  assert.equal(read().mode, "source");
  for (const layer of [
    "globalValue",
    "globalLocalValue",
    "globalRemoteValue",
    "workspaceValue",
    "workspaceFolderValue",
    "globalLanguageValue",
    "workspaceLanguageValue",
    "workspaceFolderLanguageValue",
  ]) {
    f.inspections.set(`${NOTE_A}|links.useWikilinks`, { [layer]: true });
    assert.equal(read().features?.links?.config.useWikilinks, true, layer);
  }
  assert.ok(
    f.inspected.some(
      (item) => item.resource === NOTE_A && item.key === "links.useWikilinks",
    ),
  );
  assert.equal(f.writes.length, 0, "settings contributions never write files");
});

test("app.json editor booleans apply to their own vault; explicit VS Code values win; invalid types contribute nothing", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  await f.change(
    `${ROOT_A}/.obsidian/app.json`,
    '{"useTab":false,"tabSize":2,"strictLineBreaks":true,"rightToLeft":"yes","foldHeading":false,"autoPairBrackets":false,"spellcheck":true}',
  );
  await f.change(`${ROOT_B}/.obsidian/app.json`, '{"useTab":true}');
  await f.configuration.prepare(NOTE_A);
  await f.configuration.prepare(NOTE_B);
  const read = <T>(key: string, fallback: T, uri: string) =>
    f.configuration.get(key, fallback, uri);
  assert.equal(read("editor.useTabs", true, NOTE_A), false);
  assert.equal(read("editor.strictLineBreaks", false, NOTE_A), true);
  assert.equal(
    read("editor.rightToLeft", false, NOTE_A),
    false,
    "a non-boolean contributes nothing",
  );
  assert.equal(read("folding.heading", true, NOTE_A), false);
  assert.equal(read("autoPair.brackets", true, NOTE_A), false);
  assert.equal(
    read("autoPair.markdown", true, NOTE_A),
    true,
    "an absent key keeps the default",
  );
  assert.equal(read("editor.useTabs", true, NOTE_B), true);
  assert.equal(
    read("editor.strictLineBreaks", false, NOTE_B),
    false,
    "another vault's key does not reach this vault",
  );
  f.inspections.set(`${NOTE_A}|editor.strictLineBreaks`, {
    workspaceValue: false,
  });
  await f.configuration.prepare(NOTE_A);
  assert.equal(
    read("editor.strictLineBreaks", true, NOTE_A),
    false,
    "an explicit VS Code value wins over app.json",
  );
  assert.equal(f.writes.length, 0, "VSCodian writes nothing to .obsidian");
});

test("watchers notify with vault identity; app deletion clears settings, failed reads retain last good", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  const changes: string[] = [];
  const events: string[] = [];
  f.root.on("obsidianCompat/changed", (change) => {
    events.push(change.vaultRoot);
  });
  const stop = f.service.onDidChangeVaultConfig((change) => {
    changes.push(change.vaultRoot);
  });
  const uri = `${ROOT_A}/.obsidian/app.json`;
  await f.change(uri, '{"propertiesInDocument":"hidden"}');
  assert.deepEqual(
    await f.service.getObsidianOverrides({ vaultRoot: ROOT_A }),
    { "properties.display": "hidden" },
  );
  await f.change(uri, "{");
  await f.change(uri, "{");
  assert.deepEqual(
    await f.service.getObsidianOverrides({ vaultRoot: ROOT_A }),
    { "properties.display": "hidden" },
  );
  assert.equal(
    f.warnings.filter((message) => message.includes("app.json")).length,
    1,
  );
  await f.change(uri, undefined);
  assert.deepEqual(
    await f.service.getObsidianOverrides({ vaultRoot: ROOT_A }),
    {},
  );
  assert.deepEqual(changes, events);
  assert.ok(changes.every((root) => root === ROOT_A));
  stop();
  const count = changes.length;
  await f.change(uri, '{"propertiesInDocument":"source"}');
  assert.equal(changes.length, count);
});

test("B3: alternate profiles replace their vault's watchers and cannot reuse stale overrides", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  await f.change(`${ROOT_A}/.obsidian/app.json`, '{"livePreview":false}');
  await f.configuration.prepare(NOTE_A);
  f.values.set("obsidianCompat.configFolder", ".obsidian-awesome");
  f.data.set(`${ROOT_A}/.obsidian-awesome/app.json`, '{"livePreview":true}');
  await f.changeSettings();
  await f.configuration.prepare(NOTE_A);
  assert.equal(
    f.configuration.get("editor.defaultMode", "livePreview", NOTE_A),
    "livePreview",
  );
  assert.ok(!f.watchers.has(`${ROOT_A}/.obsidian/app.json`));
  assert.ok(f.watchers.has(`${ROOT_A}/.obsidian-awesome/app.json`));
  await f.change(
    `${ROOT_A}/.obsidian-awesome/types.json`,
    '{"types":{"newType":"number"}}',
  );
  assert.deepEqual(await f.service.getPropertyTypes({ documentUri: NOTE_A }), {
    newType: "number",
  });
  await assert.rejects(
    f.service.setPropertyType({ documentUri: NOTE_A }, "newType", "text"),
    /read-only/,
  );
  assert.equal(f.writes.length, 0);
});

test("disabling the feature removes overrides, joins work and disposes all watchers", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  await f.change(
    `${ROOT_A}/.obsidian/app.json`,
    '{"livePreview":false,"alwaysUpdateLinks":true}',
  );
  await f.configuration.prepare(NOTE_A);
  assert.equal(
    f.configuration.get("editor.defaultMode", "livePreview", NOTE_A),
    "source",
  );
  assert.equal(
    f.workbench.settings.get("linkUpdates.mode", "prompt", NOTE_A),
    "always",
  );
  f.values.set("plugins.obsidianCompat.enabled", false);
  assert.equal(
    f.configuration.get("editor.defaultMode", "livePreview", NOTE_A),
    "livePreview",
  );
  f.values.delete("plugins.obsidianCompat.enabled");
  f.values.set("preset", "minimal");
  assert.equal(
    f.configuration.get("editor.defaultMode", "livePreview", NOTE_A),
    "livePreview",
  );
  await f.fiber.dispose();
  await f.root.settled();
  assert.equal(f.watchers.size, 0);
  assert.equal(f.nativeListeners.size, 0);
  assert.equal(
    f.configuration.get("linkUpdates.mode", "prompt", NOTE_A),
    "prompt",
  );
  await assert.rejects(
    f.service.setPropertyType({ documentUri: NOTE_A }, "x", "text"),
    /stopped/,
  );
});

test("B3: a rejected profile leaves the Markdown settings path usable without writing", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  await f.change(`${ROOT_A}/.obsidian/app.json`, '{"livePreview":false}');
  await f.configuration.prepare(NOTE_A);
  f.values.set("obsidianCompat.configFolder", "../outside");
  await f.changeSettings();
  await f.configuration.prepare(NOTE_A);
  await f.configuration.prepare(NOTE_A);
  assert.equal(
    f.configuration.get("editor.defaultMode", "livePreview", NOTE_A),
    "livePreview",
  );
  await assert.rejects(
    f.service.setPropertyType({ documentUri: NOTE_A }, "x", "text"),
    /inside the vault/,
  );
  assert.equal(f.writes.length, 0);
  assert.equal(
    f.warnings.filter((message) => message.includes("Could not prepare"))
      .length,
    1,
  );
});

test("B1: read-only rejections leave the same-vault queue and watchers usable", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  const results = await Promise.allSettled([
    f.service.setPropertyType({ documentUri: NOTE_A }, "first", "text"),
    f.service.setPropertyType({ vaultRoot: ROOT_A }, "second", "number"),
  ]);
  for (const result of results) {
    assert.equal(result.status, "rejected");
    if (result.status === "rejected") {
      assert.match(result.reason.message, /read-only/);
    }
  }
  await f.change(
    `${ROOT_A}/.obsidian/types.json`,
    '{"types":{"external":"future"}}',
  );
  assert.deepEqual(await f.service.getPropertyTypes({ documentUri: NOTE_A }), {
    external: "future",
  });
  assert.equal(f.writes.length, 0);
});

test("templates.json seeds its settings; explicit layers win", async (t) => {
  const f = await compatFixture();
  t.after(() => f.root.dispose());
  await f.change(
    `${ROOT_A}/.obsidian/templates.json`,
    '{"folder":"Templates","dateFormat":"DD.MM.YYYY"}',
  );
  await f.change(`${ROOT_A}/.obsidian/app.json`, '{"livePreview":false}');
  await f.configuration.prepare(NOTE_A);
  const get = (key: string) => f.configuration.get(key, "", NOTE_A);
  assert.equal(get("templates.folder"), "Templates");
  assert.equal(get("templates.dateFormat"), "DD.MM.YYYY");
  assert.equal(get("templates.timeFormat"), "");
  assert.equal(get("editor.defaultMode"), "source");
  assert.equal(f.configuration.get("templates.folder", "", NOTE_B), "");
  f.inspections.set(`${NOTE_A}|templates.folder`, { workspaceValue: "Mine" });
  assert.equal(get("templates.folder"), "Mine");
  f.inspections.delete(`${NOTE_A}|templates.folder`);
  await f.change(`${ROOT_A}/.obsidian/templates.json`, "{");
  assert.equal(get("templates.folder"), "Templates");
  assert.equal(
    f.warnings.filter((message) => message.includes("templates.json")).length,
    1,
  );
  await f.change(`${ROOT_A}/.obsidian/templates.json`, undefined);
  assert.equal(get("templates.folder"), "");
  assert.equal(get("editor.defaultMode"), "source");
  assert.equal(f.writes.length, 0, "VSCodian never writes Obsidian files");
});

/** The fixture with timers under test control, so the warm-up delay can be stepped. */
async function warmFixture(
  t: { after(hook: () => Promise<void>): void },
  options: Parameters<typeof compatFixture>[0],
) {
  mock.timers.enable({ apis: ["setTimeout"] });
  const f = await compatFixture(options);
  t.after(async () => {
    await f.root.dispose();
    mock.timers.reset();
  });
  return f;
}

test("an active Markdown text tab with no root marker is never prepared, however often it is reported", async (t) => {
  // A README in a folder without .obsidian is no vault of its own: warming it
  // would index the whole workspace folder while the window is starting, with
  // no VSCodian editor open.
  const readme = "file:///workspace/README.md";
  const f = await warmFixture(t, { activeNote: readme, openRoots: [] });
  await f.flush();
  // Tab changes before the delay are not followed either.
  f.changeActiveNote(`${readme}.other.md`);
  f.changeActiveNote(readme);
  mock.timers.tick(WARM_UP_DELAY_MS - 1);
  await f.flush();
  assert.deepEqual(f.lookups, []);
  assert.deepEqual(f.reads, []);
  assert.equal(f.watchers.size, 0);
  assert.deepEqual(f.warnings, []);
  mock.timers.tick(1);
  await f.flush();
  for (let event = 0; event < 10; event++) {
    f.changeActiveNote(readme);
  }
  await f.flush();
  assert.deepEqual(
    f.lookups,
    [],
    "no vault is opened for a note without a marker",
  );
  assert.deepEqual(f.markerQueries, [readme], "its marker is checked once");
});

test("a VSCodian panel still prepares a note whose folder has no root marker", async (t) => {
  // Only the warm-up is limited to marked vaults: a panel open in a folder
  // without .obsidian still needs its vault, as before.
  const readme = "file:///workspace/README.md";
  const f = await warmFixture(t, {
    activeNote: readme,
    panels: [readme],
    openRoots: ["file:///workspace"],
  });
  await f.flush();
  assert.ok(
    f.lookups.includes(readme),
    "the open panel's note is prepared at once",
  );
  assert.deepEqual(f.markerQueries, [], "an open panel needs no marker check");
});

test("after the delay the active tab is followed until the plugin stops", async (t) => {
  const f = await warmFixture(t, { activeNote: NOTE_A });
  await f.flush();
  f.lookups.length = 0;
  mock.timers.tick(WARM_UP_DELAY_MS);
  await f.flush();
  assert.deepEqual(f.lookups, [NOTE_A]);
  // Each tab is given time to settle: a note that stops being active before
  // its marker check lands is dropped, not prepared.
  f.changeActiveNote(NOTE_B);
  await f.flush();
  f.changeActiveNote(undefined);
  await f.flush();
  assert.deepEqual(f.lookups, [NOTE_A, NOTE_B], "no tab, no lookup");
  await f.fiber.dispose();
  await f.root.settled();
  f.changeActiveNote(NOTE_A);
  await f.flush();
  assert.deepEqual(f.lookups, [NOTE_A, NOTE_B]);
});

test("the vault of the tab restored at start is prepared even when another vault's panel took the focus", async (t) => {
  // Choose Vault for Graph lists only opened vaults, so a restored note in
  // vault A must open A although a panel in vault B became active meanwhile.
  const f = await warmFixture(t, { activeNote: NOTE_A });
  await f.flush();
  f.lookups.length = 0;
  f.changeActiveNote(NOTE_B);
  mock.timers.tick(WARM_UP_DELAY_MS);
  await f.flush();
  assert.deepEqual(f.lookups, [NOTE_A, NOTE_B]);
});

test("the warm-up does not prepare again a note the plugin prepared at start", async (t) => {
  // A loose note's lookup lists up to 1,000 files beside it every time.
  const f = await warmFixture(t, { panels: [NOTE_A], activeNote: NOTE_A });
  await f.flush();
  mock.timers.tick(WARM_UP_DELAY_MS);
  await f.flush();
  assert.equal(f.lookups.filter((uri) => uri === NOTE_A).length, 1);
});

test("stopping the plugin before the delay cancels the warm-up", async (t) => {
  const readme = "file:///workspace/README.md";
  const f = await warmFixture(t, { activeNote: readme, openRoots: [] });
  await f.fiber.dispose();
  await f.root.settled();
  mock.timers.tick(WARM_UP_DELAY_MS * 2);
  f.changeActiveNote(`${readme}.other.md`);
  await f.flush();
  assert.deepEqual(f.lookups, []);
  assert.deepEqual(f.warnings, []);
});

test("the followed tab prepares a note once, however many tab events name it", async (t) => {
  // VS Code reports every tab opened, closed or moved, so the active note comes
  // back many times; each lookup of a loose note lists its folder again.
  const f = await warmFixture(t, { activeNote: NOTE_A });
  await f.flush();
  mock.timers.tick(WARM_UP_DELAY_MS);
  await f.flush();
  f.lookups.length = 0;
  for (let event = 0; event < 10; event++) {
    f.changeActiveNote(NOTE_A);
    await f.flush();
  }
  assert.deepEqual(f.lookups, []);
  f.changeActiveNote(NOTE_B);
  await f.flush();
  f.changeActiveNote(NOTE_A);
  await f.flush();
  assert.deepEqual(f.lookups, [NOTE_B], "a note not yet prepared is");
});

test("vault configuration is prepared at once for vaults already open, opened editors and resolved vaults", async (t) => {
  const f = await warmFixture(t, { activeNote: NOTE_A });
  await f.flush();
  assert.deepEqual(f.lookups, [`${ROOT_A}/`, `${ROOT_B}/`]);
  assert.equal(f.watchers.size, 6, "both open vaults are watched at start");
  f.lookups.length = 0;
  const panel = {
    document: fakeDocument({ uri: NOTE_B }),
  } as unknown as PanelPort;
  f.root.emit("editor/opened", panel);
  f.root.emit("vault/resolved", ROOT_A);
  await f.flush();
  assert.deepEqual(f.lookups, [NOTE_B, `${ROOT_A}/`]);
});

test("enabling the feature prepares the notes of VSCodian panels already open", async (t) => {
  const f = await warmFixture(t, { panels: [NOTE_A], activeNote: NOTE_B });
  // Switch it off, change the vault, then switch it on again while the panel
  // stays open: its editor/opened is past, so only the start can prepare it.
  await f.fiber.dispose();
  await f.root.settled();
  f.data.set(`${ROOT_A}/.obsidian/app.json`, '{"livePreview":false}');
  f.lookups.length = 0;
  f.root.plugin(obsidianCompatHost);
  await f.flush();
  assert.equal(
    f.configuration.get("editor.defaultMode", "livePreview", NOTE_A),
    "source",
    "the open panel's note reads the vault's app.json without a prepare of its own",
  );
  assert.ok(f.lookups.includes(NOTE_A));
  assert.ok(!f.lookups.includes(NOTE_B), "the active tab waits for the delay");
});

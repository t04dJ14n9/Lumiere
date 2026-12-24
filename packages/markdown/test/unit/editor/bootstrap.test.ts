import { MARKDOWN_EDITOR } from "../../../src/shared/editor-provider";
import { contributionId } from "../../../src/shared/setting-schema";
import test from "node:test";
import assert from "node:assert/strict";
import type { RuntimePluginState } from "../../../src/shared/plugin-state";
import { bootstrap } from "../../../src/host/bootstrap";
import type { PanelShell } from "../../../src/shared/host";
import { fakeDocument, fakeHost, quietShell } from "../../support/vscode-fake";
import { fakeViews } from "../views/fakes";
import { MemoryFileSystem, memorySystem, wait } from "../vault/memory-fs";

/** Plugins that never started, with what each is still waiting for. */
function stalled(states: readonly RuntimePluginState[]): string[] {
  return states
    .filter((plugin) => plugin.state !== "active")
    .map(
      (plugin) =>
        `${plugin.id} is ${plugin.state}` +
        (plugin.waitingFor.length
          ? `, waiting for ${plugin.waitingFor.join(", ")}`
          : "") +
        (plugin.error ? `: ${plugin.error}` : ""),
    );
}

function shell(uri: string): PanelShell {
  return {
    id: "panel",
    column: undefined,
    document: fakeDocument({ uri }),
    ...quietShell,
    cspSource: "test",
    trusted: false,
    transport: { send() {}, listen: () => () => {} },
    active: () => true,
    reveal() {},
    dispose() {},
    setHTML() {},
    asset: (path) => path,
    resource: (uri) => uri,
    onDispose: () => () => {},
    onState: () => () => {},
  };
}

// Panel kernels are isolated from the window kernel, so a service the window
// provides reaches a panel only when it is handed over explicitly. A missing
// handover leaves the panel's plugins waiting forever without any error.
test("the real host wiring starts every window and panel plugin", async () => {
  {
    let open: (panel: PanelShell) => void = () => {};
    const host = fakeHost({
      settings: { forNote: () => ({ preset: "obsidian", mode: "source" }) },
      customEditors: {
        register: (_provider, callback) => {
          open = callback;
          return () => {};
        },
      },
    });
    host.views = fakeViews().views;
    host.storage = {
      get: (_key, fallback) => fallback,
      update: async () => {},
    };
    const fs = new MemoryFileSystem({ "A.md": "[[B]]", "B.md": "" });
    const root = await bootstrap(host, memorySystem(fs).value);
    await wait();
    assert.deepEqual(stalled(root.service("pluginStates")?.list() ?? []), []);

    open(shell("memory:///vault/A.md"));
    const panel = root.service("editors")?.all()[0];
    assert.ok(panel, "opening an editor creates a panel");
    await root.settled();
    await wait();
    assert.deepEqual(stalled(panel.pluginStates?.() ?? []), []);
    await root.dispose();
  }
});

// VS Code resolves an editor as soon as the provider is registered, while
// activation is still running. If the editor host then restarted (for example
// because a service it injects arrived late), it would unregister the provider
// and close that editor: "The editor could not be opened".
test("the editor provider registers once, so an editor opened during activation stays open", async () => {
  let registrations = 0;
  let unregistrations = 0;
  let disposed = false;
  const host = fakeHost({
    settings: { forNote: () => ({ preset: "obsidian", mode: "source" }) },
    customEditors: {
      register: (provider, open) => {
        registrations++;
        // The adapter learns everything about the editor from its provider.
        assert.equal(provider, MARKDOWN_EDITOR);
        const opened = shell("memory:///vault/A.md");
        opened.dispose = () => {
          disposed = true;
        };
        open(opened);
        return () => {
          unregistrations++;
        };
      },
    },
  });
  host.views = fakeViews().views;
  const fs = new MemoryFileSystem({ "A.md": "" });
  const root = await bootstrap(host, memorySystem(fs).value);
  await wait();
  assert.equal(registrations, 1);
  assert.equal(unregistrations, 0);
  assert.equal(disposed, false);
  await root.dispose();
});

// VS Code runs a contributed command by activating the extension, so a
// command whose handler waits for the first VSCodian panel (editor/ready) is
// "not found" in a window where no note has been opened yet.
test("the settings commands work before any VSCodian editor opens", async () => {
  const commands = new Set<string>();
  const host = fakeHost({
    hostCommands: {
      register: (id) => {
        commands.add(id);
        return () => {};
      },
    },
  });
  host.views = fakeViews().views;
  const fs = new MemoryFileSystem({ "A.md": "" });
  const root = await bootstrap(host, memorySystem(fs).value);
  await wait();
  assert.equal(root.service("editors")?.all().length, 0);
  for (const id of ["openSettings", "changeSetting"]) {
    assert.ok(commands.has(contributionId(id)), `${id} is registered`);
  }
  await root.dispose();
});

test("only the Cursor probe registers a tree during activation, even with all VSCodian views enabled", async (t) => {
  const fake = fakeViews({
    "plugins.backlinks.enabled": true,
    "plugins.outgoingLinks.enabled": true,
    "plugins.outline.enabled": true,
    "plugins.tags.enabled": true,
  });
  const fs = new MemoryFileSystem({ "A.md": "# Heading" });
  const root = await bootstrap(fake.host, memorySystem(fs).value);
  t.after(() => root.dispose());
  assert.deepEqual(
    [...fake.trees.keys()],
    [contributionId("cursorBridge.editPromptProbe")],
  );
  assert.equal(fs.listings, 0);
});

// A PDF is not a Markdown editor, so `editor/ready` never comes in a window
// that only reads PDFs; the Backlinks view listing a PDF's notes starts then.
// The rest of the deferred plugins wait for a note as before.
test("a PDF in front starts the Backlinks view alone, with the vault read only then", async (t) => {
  const fake = fakeViews({
    "plugins.outgoingLinks.enabled": true,
    "plugins.outline.enabled": true,
    "plugins.tags.enabled": true,
  });
  const fs = new MemoryFileSystem({
    "A.md": "[[a.pdf#page=2]]",
    "papers/a.pdf": "",
  });
  const root = await bootstrap(fake.host, memorySystem(fs).value);
  t.after(() => root.dispose());
  await wait();
  assert.equal(
    fs.listings,
    0,
    "nothing is read while no PDF or note is in front",
  );
  assert.equal(fake.trees.has(contributionId("backlinks")), false);

  fake.setActivePdf("memory:///vault/papers/a.pdf");
  await wait(400);
  const view = fake.trees.get(contributionId("backlinks"));
  assert.ok(view, "the Backlinks view is registered");
  assert.equal(view.message, undefined);
  assert.equal(
    fake.statuses.get("vscodian.markdown.backlinks")?.text,
    "1 backlink",
  );
  assert.deepEqual(
    [...fake.trees.keys()].sort(),
    [
      contributionId("backlinks"),
      contributionId("cursorBridge.editPromptProbe"),
    ].sort(),
    "no other deferred view starts",
  );
});

// Activation is timed, and a PDF restored in front must not lengthen it: the
// view and the vault behind it start after `bootstrap` has returned.
test("a PDF already in front when the window activates starts the Backlinks view after activation", async (t) => {
  const fake = fakeViews();
  fake.setActivePdf("memory:///vault/papers/a.pdf");
  const fs = new MemoryFileSystem({ "papers/a.pdf": "" });
  const root = await bootstrap(fake.host, memorySystem(fs).value);
  t.after(() => root.dispose());
  assert.equal(fake.trees.has(contributionId("backlinks")), false);
  assert.equal(fs.listings, 0, "nothing is read inside activation");
  // A tab change before the first look is left for it.
  fake.setActivePdf("memory:///vault/papers/a.pdf");
  assert.equal(fake.trees.has(contributionId("backlinks")), false);
  await wait(400);
  assert.ok(fake.trees.has(contributionId("backlinks")));
});

test("Explorer renames update links before the first editor opens, without indexing at startup", async () => {
  const fake = fakeViews();
  const fs = new MemoryFileSystem({
    "Target.md": "# Target",
    "Linker.md": "See [[Target]].",
  });
  const root = await bootstrap(fake.host, memorySystem(fs).value);
  try {
    assert.equal(root.service("editors")?.all().length, 0);
    assert.equal(fs.listings, 0);
    fake.answerWith("Update Links");
    const edits = await fake.rename([
      {
        oldUri: "memory:///vault/Target.md",
        newUri: "memory:///vault/Goal.md",
      },
    ]);
    assert.deepEqual(
      edits.map((file) => [file.uri, file.edits.map((edit) => edit.text)]),
      [["memory:///vault/Linker.md", ["[[Goal]]"]]],
    );
  } finally {
    await root.dispose();
  }
});

// A Local Graph pane restored expanded, or opened from the palette, in a
// window where no note opens in VSCodian still needs its provider.
test("the Local Graph pane is provided before any VSCodian editor opens", async () => {
  const commands = new Set<string>();
  const host = fakeHost({
    hostCommands: {
      register: (id) => {
        commands.add(id);
        return () => {};
      },
    },
  });
  const views = fakeViews();
  host.views = views.views;
  const fs = new MemoryFileSystem({ "A.md": "" });
  const root = await bootstrap(host, memorySystem(fs).value);
  await wait();
  assert.equal(root.service("editors")?.all().length, 0);
  assert.equal(
    views.webviewViews.get(contributionId("localGraph"))?.registered,
    true,
  );
  assert.ok(commands.has(contributionId("graph.openLocal")));
  await root.dispose();
});

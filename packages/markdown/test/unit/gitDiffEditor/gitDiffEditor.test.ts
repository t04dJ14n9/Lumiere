import { provideHostServices } from "../../../src/shared/host";
import { fakeHost } from "../../support/vscode-fake";
import type { HostDocument } from "../../../src/shared/host";
import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import MarkdownIt from "markdown-it";
import {
  gitDiffEditorHost,
  sideLabel,
  sideLabels,
} from "../../../src/plugins/gitDiffEditor/host";
import {
  describedComparison,
  titledComparison,
  urisForSides,
} from "../../../src/plugins/gitDiffEditor/comparison";
import { alignBlocks, rowMarkdown } from "../../../src/shared/diff";
import { createRenderer } from "../../../src/markdown/html";
import type { RenderOptions } from "../../../src/markdown/html";
import { definitions, diffRows } from "../../../src/webview/diff/rows";
import { stepChange } from "../../../src/webview/diff/step";
import { contributionId } from "../../../src/shared/setting-schema";
import type {
  DiffPanel,
  DiffSide,
  DiffViews,
  OpenedDiff,
} from "../../../src/shared/git";

const gitUri = (ref: string) =>
  `git:/n.md?${encodeURIComponent(JSON.stringify({ path: "/n.md", ref }))}`;

test("sideLabel names each side of a git diff", () => {
  assert.equal(sideLabel("file:///n.md"), "Working tree");
  assert.equal(sideLabel(gitUri("HEAD")), "HEAD");
  assert.equal(sideLabel(gitUri("")), "Index");
  assert.equal(sideLabel(gitUri("~")), "Index");
  assert.equal(sideLabel(gitUri("a".repeat(40))), "aaaaaaa");
  assert.equal(sideLabel("git:/n.md?not-json"), "Git");
});

test("sideLabels distinguish plain-file pairs (BH-064)", () => {
  assert.deepEqual(sideLabels(gitUri("HEAD"), "file:///n.md"), {
    left: "HEAD",
    right: "Working tree",
  });
  // code --diff /tmp/old.md ./n.md must not claim both are the live tree.
  assert.deepEqual(sideLabels("file:///tmp/old.md", "file:///vault/n.md"), {
    left: "old.md",
    right: "n.md",
  });
  assert.deepEqual(sideLabels("file:///a/n.md", "file:///b/n.md"), {
    left: "Original",
    right: "Modified",
  });
  assert.deepEqual(sideLabels("file:///n.md", "file:///n.md"), {
    left: "Original",
    right: "Modified",
  });
});

test("host: plain-file rendered takeover keeps distinct sides and labels (BH-064)", async () => {
  const h = harness("rendered");
  h.texts["file:///tmp/base-n.md"] = "# T\n\nold\n";
  h.texts["file:///vault/n.md"] = "# T\n\nnew\n";
  const root = createRoot();
  provideHostServices(root, h.host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  let closed = false;
  h.opened.forEach((listener) =>
    listener({
      original: "file:///tmp/base-n.md",
      modified: "file:///vault/n.md",
      column: 1,
      preview: true,
      close: async () => {
        closed = true;
        return true;
      },
    }),
  );
  await tick();
  await tick();
  assert.equal(closed, true);
  assert.equal(h.shown.length, 1);
  assert.equal(h.shown[0]!.left.label, "base-n.md");
  assert.equal(h.shown[0]!.right.label, "n.md");
  assert.equal(h.shown[0]!.left.text, "# T\n\nold\n");
  assert.equal(h.shown[0]!.right.text, "# T\n\nnew\n");
  assert.notEqual(h.shown[0]!.left.text, h.shown[0]!.right.text);
  await root.dispose();
});

test("host: identical original/modified URI is refused (BH-064)", async () => {
  const commands = new Map<string, (...args: unknown[]) => unknown>();
  const opened = new Set<(diff: OpenedDiff) => void>();
  const shown: Shown[] = [];
  const diffViews: DiffViews = {
    onDidOpenDiff(listener) {
      opened.add(listener);
      return () => void opened.delete(listener);
    },
    async openNative() {},
    show(options) {
      shown.push({ ...options, disposed: false, updates: 0, reveals: 0 });
      return {
        reveal() {},
        update() {},
        onDispose() {
          return () => {};
        },
        dispose() {},
      };
    },
  };
  const host = fakeHost({
    diffViews,
    git: { toGitUri: (_uri: string, ref: string) => gitUri(ref) },
    hostCommands: {
      register(id, run) {
        commands.set(id, run);
        return () => void commands.delete(id);
      },
    },
    settings: { get: <T>() => "rendered" as T },
    activeEditor: { note: () => "file:///n.md" },
    hostDocuments: {
      text: () => "# same\n",
      onChange() {
        return () => {};
      },
    },
    dialogs: { error() {} },
  });
  const root = createRoot();
  provideHostServices(root, host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  let closed = false;
  opened.forEach((listener) =>
    listener({
      original: "file:///n.md",
      modified: "file:///n.md",
      column: 1,
      preview: true,
      close: async () => {
        closed = true;
        return true;
      },
    }),
  );
  await tick();
  await tick();
  assert.equal(closed, false);
  assert.equal(shown.length, 0);
  await root.dispose();
});

test("SCM uris become structured sides and Open Full Diff keeps them", () => {
  const described = describedComparison(gitUri("HEAD"), "file:///n.md");
  assert.equal(described.base.kind, "HEAD");
  assert.equal(described.target.kind, "WORKTREE");
  assert.equal(described.sourceState.worktreeBytes, undefined);
  assert.equal(
    titledComparison("n.md", "HEAD", "Working tree"),
    "n.md (HEAD → Working tree)",
  );
  const uris = urisForSides(
    "file:///n.md",
    { kind: "INDEX", fingerprint: "i" },
    { kind: "WORKTREE" },
    (uri, ref) => `git:${ref}:${uri}`,
  );
  assert.equal(uris?.original, "git:~:file:///n.md");
  assert.equal(uris?.modified, "file:///n.md");
});

test("rowMarkdown keeps an unchanged frontmatter visible as lines", () => {
  const text = "---\ntype: Metric\n---\n\n# T\n";
  const [row] = alignBlocks(text, text);
  const md = rowMarkdown(row!);
  assert.match(md.before!, /^<pre class="mw-gd-lines mw-gd-frontmatter">/);
  assert.match(md.after!, /type: Metric/);
  assert.doesNotMatch(md.after!, /mw-gd-line-(ins|del)/);
});

interface Shown {
  left: DiffSide;
  right: DiffSide;
  disposed: boolean;
  updates: number;
  reveals: number;
}

function harness(mode: "native" | "rendered") {
  const commands = new Map<string, (...args: unknown[]) => unknown>();
  const opened = new Set<(diff: OpenedDiff) => void>();
  const shown: Shown[] = [];
  const panels: DiffPanel[] = [];
  const changes = new Set<(document: { uri: string }) => void>();
  const texts: Record<string, string> = {
    "file:///n.md": "# T\n\nnew\n",
    [gitUri("HEAD")]: "# T\n\nold\n",
    [gitUri("")]: "# T\n\nstaged\n",
  };
  const diffViews: DiffViews = {
    onDidOpenDiff(listener) {
      opened.add(listener);
      return () => void opened.delete(listener);
    },
    async openNative() {},
    show(options) {
      const record: Shown = {
        ...options,
        disposed: false,
        updates: 0,
        reveals: 0,
      };
      shown.push(record);
      const listeners = new Set<() => void>();
      const panel: DiffPanel = {
        reveal() {
          record.reveals++;
        },
        update(left, right) {
          record.right = right;
          record.left = left;
          record.updates++;
        },
        onDispose(listener) {
          listeners.add(listener);
          return () => void listeners.delete(listener);
        },
        dispose() {
          record.disposed = true;
          listeners.forEach((listener) => listener());
        },
      };
      panels.push(panel);
      return panel;
    },
  };
  const host = fakeHost({
    diffViews,
    git: { toGitUri: (_uri: string, ref: string) => gitUri(ref) },
    hostCommands: {
      register(id, run) {
        commands.set(id, run);
        return () => void commands.delete(id);
      },
    },
    settings: { get: <T>() => mode as T },
    activeEditor: { note: () => "file:///n.md" },
    hostDocuments: {
      text: (uri) => texts[uri],
      onChange(listener) {
        // Tests announce a change with only the document's URI.
        const forward = (document: { uri: string }) =>
          listener(document as HostDocument);
        changes.add(forward);
        return () => void changes.delete(forward);
      },
    },
    dialogs: {
      error(message) {
        throw new Error(message);
      },
    },
  });
  const disposeShown = (index: number) => panels[index]!.dispose();
  return { host, commands, opened, shown, changes, texts, disposeShown };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("host: continuous typing refreshes the rendered diff and includes the final edit", async (t) => {
  const h = harness("rendered");
  const root = createRoot();
  t.after(() => root.dispose());
  provideHostServices(root, h.host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  h.commands.get(contributionId("gitDiffEditor.open"))!();
  await tick();
  const panel = h.shown[0]!;
  const uri = "file:///n.md";
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let lastRender = 0;
  for (let edit = 1; edit <= 31; edit++) {
    const previous = panel.updates;
    h.texts[uri] = String(edit);
    h.changes.forEach((notify) => notify({ uri }));
    t.mock.timers.tick(100);
    await new Promise<void>((resolve) => setImmediate(resolve));
    if (panel.updates > previous) {
      assert.ok(edit * 100 - lastRender >= 250);
      lastRender = edit * 100;
      assert.equal(panel.right.text, String(edit));
    }
    assert.ok(edit * 100 - lastRender < 300, "diff stalled during typing");
  }
  t.mock.timers.tick(250);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(panel.right.text, "31");
});

test("host: the command opens HEAD against the note and follows edits; off disposes panels", async (t) => {
  const h = harness("native");
  const root = createRoot();
  provideHostServices(root, h.host);
  const fiber = root.plugin(gitDiffEditorHost);
  await root.settled();
  h.commands.get(contributionId("gitDiffEditor.open"))!();
  await tick();
  await tick();
  assert.equal(h.shown.length, 1);
  assert.equal(h.shown[0]!.left.label, "HEAD");
  assert.equal(h.shown[0]!.right.text, "# T\n\nnew\n");
  h.texts["file:///n.md"] = "# T\n\nnewer\n";
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let reads = 0;
  h.host.hostDocuments.text = (uri) => {
    reads++;
    return h.texts[uri];
  };
  for (let i = 0; i < 4; i++) {
    h.changes.forEach((listener) => listener({ uri: "file:///n.md" }));
  }
  assert.equal(reads, 0);
  t.mock.timers.tick(250);
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.reset();
  assert.equal(reads, 2);
  assert.equal(h.shown[0]!.right.text, "# T\n\nnewer\n");
  // In native mode, VS Code's own diffs are left alone.
  assert.equal(h.opened.size, 1);
  let closed = false;
  h.opened.forEach((listener) =>
    listener({
      original: gitUri("HEAD"),
      modified: "file:///n.md",
      column: 1,
      preview: true,
      close: async () => {
        closed = true;
        return true;
      },
    }),
  );
  await tick();
  assert.equal(closed, false);
  assert.equal(h.shown.length, 1);
  await fiber.dispose();
  assert.equal(h.shown[0]!.disposed, true);
  assert.equal(h.commands.size, 0);
  assert.equal(h.opened.size, 0);
  assert.equal(h.changes.size, 0);
  await root.dispose();
});

test("host: in rendered mode a Markdown text diff is replaced by the rendered panel", async () => {
  const h = harness("rendered");
  const root = createRoot();
  provideHostServices(root, h.host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  let closed = false;
  h.opened.forEach((listener) =>
    listener({
      original: gitUri(""),
      modified: "file:///n.md",
      column: 2,
      preview: true,
      close: async () => {
        closed = true;
        return true;
      },
    }),
  );
  await tick();
  await tick();
  assert.equal(closed, true);
  assert.equal(h.shown.length, 1);
  assert.equal(h.shown[0]!.left.label, "Index");
  await root.dispose();
});

test("host: a comparison already open is revealed, not opened again", async () => {
  const h = harness("rendered");
  const root = createRoot();
  provideHostServices(root, h.host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  let closed = 0;
  const open = async (original: string) => {
    h.opened.forEach((listener) =>
      listener({
        original,
        modified: "file:///n.md",
        column: 1,
        preview: true,
        close: async () => {
          closed++;
          return true;
        },
      }),
    );
    await tick();
    await tick();
  };
  await open(gitUri("HEAD"));
  await open(gitUri(""));
  await open(gitUri("HEAD"));
  assert.equal(h.shown.length, 2);
  assert.equal(h.shown[0]!.reveals, 1);
  assert.equal(closed, 3, "the native tab is still replaced");
  assert.equal(h.changes.size, 2, "the repeat follows nothing of its own");
  h.disposeShown(0);
  await open(gitUri("HEAD"));
  assert.equal(h.shown.length, 3);
  await root.dispose();
});

test("host: diffEditor is read for the folder of the compared working file", async () => {
  const h = harness("rendered");
  const resources: (string | undefined)[] = [];
  h.host.settings.get = <T>(_key: string, _fallback: T, resource?: string) => {
    resources.push(resource);
    return "native" as T;
  };
  h.host.git.sourceOf = () => ({ source: "file:///n.md" });
  const root = createRoot();
  provideHostServices(root, h.host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  h.opened.forEach((listener) =>
    listener({
      original: gitUri("HEAD"),
      modified: gitUri(""),
      column: 1,
      preview: true,
      close: async () => true,
    }),
  );
  assert.deepEqual(resources, ["file:///n.md"]);
  await root.dispose();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A harness whose HEAD side is read through a held openDocument. */
function slowHarness(mode: "native" | "rendered") {
  const h = harness(mode);
  const head = deferred<{ getText(): string }>();
  const errors: string[] = [];
  delete h.texts[gitUri("HEAD")];
  delete h.texts[gitUri("")];
  h.host.hostDocuments.open = () => head.promise as never;
  h.host.dialogs.error = (message) => void errors.push(message);
  return { ...h, head, errors };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) {
    await tick();
  }
};

test("B1: an open still reading when the plugin is turned off creates nothing", async () => {
  const h = slowHarness("native");
  const root = createRoot();
  provideHostServices(root, h.host);
  const fiber = root.plugin(gitDiffEditorHost);
  await root.settled();
  void h.commands.get(contributionId("gitDiffEditor.open"))!();
  await tick();
  await fiber.dispose();
  h.head.resolve({ getText: () => "# T\n\nold\n" });
  await flush();
  assert.equal(h.shown.length, 0);
  assert.equal(h.changes.size, 0);
  await root.dispose();
});

test("B1: an update queued before its panel closes is dropped", async () => {
  const h = harness("native");
  const root = createRoot();
  provideHostServices(root, h.host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  h.commands.get(contributionId("gitDiffEditor.open"))!();
  await flush();
  assert.equal(h.shown.length, 1);
  h.texts["file:///n.md"] = "# T\n\nnewer\n";
  h.changes.forEach((listener) => listener({ uri: "file:///n.md" }));
  // Close the panel before the queued read completes.
  const record = h.shown[0]!;
  h.disposeShown(0);
  await flush();
  assert.equal(record.updates, 0);
  assert.equal(h.changes.size, 0);
  await root.dispose();
});

test("B3: an edit while the baseline loads is in the first comparison", async () => {
  const h = slowHarness("native");
  const root = createRoot();
  provideHostServices(root, h.host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  void h.commands.get(contributionId("gitDiffEditor.open"))!();
  await tick();
  h.texts["file:///n.md"] = "# T\n\nedited\n";
  h.changes.forEach((listener) => listener({ uri: "file:///n.md" }));
  h.head.resolve({ getText: () => "# T\n\nold\n" });
  await flush();
  assert.equal(h.shown.length, 1);
  assert.equal(h.shown[0]!.right.text, "# T\n\nedited\n");
  await root.dispose();
});

function opened(
  close: () => Promise<boolean>,
  original = gitUri("HEAD"),
): OpenedDiff {
  return {
    original,
    modified: "file:///n.md",
    column: 1,
    preview: false,
    close,
  };
}

test("B2: takeover keeps the native diff when it cannot be closed or replaced", async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (error: unknown) => void unhandled.push(error);
  process.on("unhandledRejection", onUnhandled);
  try {
    // Dirty tab / refused close, and a close that rejects: no panel.
    for (const close of [
      async () => false,
      async () => {
        throw new Error("close failed");
      },
    ]) {
      const h = slowHarness("rendered");
      h.head.resolve({ getText: () => "# T\n\nold\n" });
      const root = createRoot();
      provideHostServices(root, h.host);
      root.plugin(gitDiffEditorHost);
      await root.settled();
      h.opened.forEach((listener) => listener(opened(close)));
      await flush();
      assert.equal(h.shown.length, 0);
      await root.dispose();
    }
    // A side that cannot be read: the native tab is never closed.
    {
      const h = slowHarness("rendered");
      h.head.reject(new Error("no such revision"));
      const root = createRoot();
      provideHostServices(root, h.host);
      root.plugin(gitDiffEditorHost);
      await root.settled();
      let closed = false;
      h.opened.forEach((listener) =>
        listener(
          opened(async () => {
            closed = true;
            return true;
          }),
        ),
      );
      await flush();
      assert.equal(closed, false);
      assert.equal(h.shown.length, 0);
      assert.equal(h.errors.length, 1);
      await root.dispose();
    }
    // The replacement fails after the native tab closed: it is reopened.
    {
      const h = harness("rendered");
      const natives: unknown[][] = [];
      const errors: string[] = [];
      h.host.dialogs.error = (message) => void errors.push(message);
      Object.assign(h.host.diffViews, {
        show() {
          throw new Error("webview failed");
        },
        async openNative(...args: unknown[]) {
          natives.push(args);
        },
      });
      const root = createRoot();
      provideHostServices(root, h.host);
      root.plugin(gitDiffEditorHost);
      await root.settled();
      h.opened.forEach((listener) => listener(opened(async () => true)));
      await flush();
      assert.equal(natives.length, 1);
      assert.deepEqual(natives[0]!.slice(0, 2), [
        gitUri("HEAD"),
        "file:///n.md",
      ]);
      assert.equal(errors.length, 1);
      await root.dispose();
    }
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("S5: Previous from no selection picks the last change, Next the first", () => {
  assert.equal(stepChange(-1, -1, 3), 2);
  assert.equal(stepChange(-1, 1, 3), 0);
  assert.equal(stepChange(0, -1, 3), 2);
  assert.equal(stepChange(2, 1, 3), 0);
  assert.equal(stepChange(-1, -1, 1), 0);
  assert.equal(stepChange(-1, 1, 0), -1);
});

const renderer = createRenderer();
const renderSide: Parameters<typeof diffRows>[2] = (markdown, options) =>
  renderer.renderMarkdown(markdown, options);

test("B4: a reference link renders with its definition from another block", () => {
  const rows = diffRows(
    "Read [guide][g].\n\n[g]: https://example.test/old\n",
    "Read [guide][g].\n\n[g]: https://example.test/new\n",
    renderSide,
  );
  const paragraph = rows[0]!;
  assert.match(paragraph.before!, /href="https:\/\/example.test\/old"/);
  assert.match(paragraph.after!, /href="https:\/\/example.test\/new"/);
  // The definition row shows its source, the destination change marked.
  const definition = rows[1]!;
  assert.equal(definition.kind, "modified");
  assert.match(
    definition.before!,
    /mw-gd-line-del">\[g\]: https:\/\/example.test\/old/,
  );
  assert.match(
    definition.after!,
    /mw-gd-line-ins">\[g\]: https:\/\/example.test\/new/,
  );
});

test("B4: a footnote defined in another block is shown with its reference", () => {
  const rows = diffRows(
    "Note[^1] here.\n\n[^1]: The foot.\n",
    "Notes[^1] here.\n\n[^1]: The foot.\n",
    renderSide,
  );
  assert.equal(rows[0]!.kind, "modified");
  assert.match(rows[0]!.after!, /The foot\./);
  assert.match(rows[0]!.after!, /footnote-ref/);
});

test("B4: a list item's later paragraphs stay inside the list", () => {
  const before = "- a\n\n    more of a\n- b\n";
  const after = "- a\n\n    more of a\n- c\n";
  const rows = diffRows(before, after, renderSide);
  for (const row of rows) {
    for (const html of [row.before, row.after]) {
      assert.doesNotMatch(html ?? "", /<pre><code>/);
    }
  }
  assert.ok(rows.some((row) => /<li>[\s\S]*more of a/.test(row.after ?? "")));
});

test("R3 B4: a reference definition with its destination on the next line", () => {
  const rows = diffRows(
    "Read [guide][g].\n\n[g]:\n  https://example.test/old\n",
    "Read [guide][g].\n\n[g]:\n  https://example.test/new\n",
    renderSide,
  );
  assert.match(rows[0]!.before!, /href="https:\/\/example.test\/old"/);
  assert.match(rows[0]!.after!, /href="https:\/\/example.test\/new"/);
  const definition = rows[1]!;
  assert.match(
    definition.before!,
    /mw-gd-line-del"> {2}https:\/\/example.test\/old/,
  );
  assert.match(
    definition.after!,
    /mw-gd-line-ins"> {2}https:\/\/example.test\/new/,
  );
});

test("R3 B4: the second of two adjacent footnote definitions is found", () => {
  const rows = diffRows(
    "Read[^b].\n\n[^a]: First note.\n[^b]: Second note.\n",
    "Reads[^b].\n\n[^a]: First note.\n[^b]: Second note.\n",
    renderSide,
  );
  assert.match(rows[0]!.after!, /Second note\./);
  assert.doesNotMatch(rows[0]!.after!, /First note\./);
  assert.match(rows[1]!.after!, /mw-gd-line/);
});

/** Paragraphs that each cite their own definition, then 200 definitions. */
const citingDocument = (word: (i: number) => string) => {
  const body = Array.from(
    { length: 60 },
    (_, i) => `${word(i)} ${i} with [link ${i}][r${i}].`,
  );
  const defs = Array.from(
    { length: 200 },
    (_, i) => `[r${i}]: https://example.test/${i}`,
  );
  return `${body.join("\n\n")}\n\n${defs.join("\n")}\n`;
};
const editedFirst = (i: number) => (i < 10 ? "Edited" : "Item");

/** The same options, with a shared definition set passed as the legacy string. */
const asStringDefinitions = (options: RenderOptions = {}): RenderOptions => {
  const { definitionSet, ...rest } = options;
  return definitionSet
    ? { ...rest, referenceDefinitions: definitionSet.text }
    : rest;
};

test("B4 #871: a rendered diff parses the reference definitions once per side", (t) => {
  const parse = t.mock.method(MarkdownIt.prototype, "parse");
  diffRows(
    citingDocument(() => "Item"),
    citingDocument(editedFirst),
    renderSide,
  );
  // Only the definitions parse contains the last definition's label.
  const parses = parse.mock.calls.filter((call) =>
    String(call.arguments[0]).includes("[r199]:"),
  );
  assert.equal(parses.length, 2);
});

test("B4 #871: a shared definition set renders the same rows as the string path", () => {
  const legacy: Parameters<typeof diffRows>[2] = (markdown, options) =>
    renderer.renderMarkdown(markdown, asStringDefinitions(options));
  const before = citingDocument(() => "Item");
  const after = citingDocument(editedFirst);
  assert.deepEqual(
    diffRows(before, after, renderSide),
    diffRows(before, after, legacy),
  );
});

test("B4 #871: a shared definition set does not carry one block's definitions into the next", () => {
  const set = { text: "[z]: https://shared.example/z" };
  const first =
    "Local [x] and [z].\n\n[x]: https://block.example/x\n[z]: https://local.example/z\n";
  const second = "Again [x] and [z].\n";
  const shared = (source: string) =>
    renderer.renderMarkdown(source, { fragment: true, definitionSet: set });
  const legacy = (source: string) =>
    renderer.renderMarkdown(source, {
      fragment: true,
      referenceDefinitions: set.text,
    });
  assert.equal(shared(first), legacy(first));
  assert.equal(shared(second), legacy(second));
  assert.doesNotMatch(shared(second), /block\.example/);
  assert.match(shared(second), /href="https:\/\/shared\.example\/z"/);
  // Text that the Markdown parser reads as no definition leaves no table.
  const notDefinition = "not a definition";
  assert.equal(
    renderer.renderMarkdown("A [x] line.\n", {
      fragment: true,
      definitionSet: { text: notDefinition },
    }),
    renderer.renderMarkdown("A [x] line.\n", {
      fragment: true,
      referenceDefinitions: notDefinition,
    }),
  );
});

test("B4 #871: a set that holds footnote state renders as the string path does, every time", () => {
  const set = { text: "[^n]: A note." };
  const source = "A note[^n] here.\n";
  const legacy = renderer.renderMarkdown(source, {
    fragment: true,
    referenceDefinitions: set.text,
  });
  assert.equal(
    renderer.renderMarkdown(source, { fragment: true, definitionSet: set }),
    legacy,
  );
  assert.equal(
    renderer.renderMarkdown(source, { fragment: true, definitionSet: set }),
    legacy,
  );
});

test("R3 B1: disabling while a read is pending drops its change listener at once", async () => {
  const h = slowHarness("native");
  const root = createRoot();
  provideHostServices(root, h.host);
  const fiber = root.plugin(gitDiffEditorHost);
  await root.settled();
  void h.commands.get(contributionId("gitDiffEditor.open"))!();
  await tick();
  assert.equal(h.changes.size, 1);
  await fiber.dispose();
  // Still pending: the listener must already be gone.
  assert.equal(h.changes.size, 0);
  h.head.resolve({ getText: () => "# T\n\nold\n" });
  await flush();
  assert.equal(h.changes.size, 0);
  assert.equal(h.shown.length, 0);
  await root.dispose();
});

test("R3 B2: disabling while the native tab closes restores the native diff", async () => {
  const h = harness("rendered");
  const natives: unknown[][] = [];
  Object.assign(h.host.diffViews, {
    async openNative(...args: unknown[]) {
      natives.push(args);
    },
  });
  const root = createRoot();
  provideHostServices(root, h.host);
  const fiber = root.plugin(gitDiffEditorHost);
  await root.settled();
  const closing = deferred<boolean>();
  let asked = false;
  h.opened.forEach((listener) =>
    listener(
      opened(() => {
        asked = true;
        return closing.promise;
      }),
    ),
  );
  await flush();
  assert.equal(asked, true);
  await fiber.dispose();
  closing.resolve(true);
  await flush();
  assert.equal(h.shown.filter((s) => !s.disposed).length, 0);
  assert.equal(natives.length, 1);
  assert.deepEqual(natives[0]!.slice(0, 2), [gitUri("HEAD"), "file:///n.md"]);
  assert.equal(h.changes.size, 0);
  await root.dispose();
});

test("R3: a failed command presentation releases its change listener", async () => {
  const h = harness("native");
  const errors: string[] = [];
  h.host.dialogs.error = (message) => void errors.push(message);
  Object.assign(h.host.diffViews, {
    show() {
      throw new Error("webview failed");
    },
  });
  const root = createRoot();
  provideHostServices(root, h.host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  await Promise.resolve(
    h.commands.get(contributionId("gitDiffEditor.open"))!(),
  ).catch(() => {});
  await flush();
  assert.equal(errors.length, 1);
  assert.equal(h.changes.size, 0);
  await root.dispose();
});

test("R4-1: a quoted paragraph after a definition is not its title", () => {
  const source =
    'Read [guide][g].\n\n[g]: https://example.test/guide\n"Quoted paragraph" with **emphasis**.\n\nTail.\n';
  const changed = source.replace("Quoted paragraph", "Quoted words");
  for (const after of [source, changed]) {
    const rows = diffRows(source, after, renderSide);
    const all = rows.map((row) => row.after ?? "");
    assert.equal(rows.length, 3);
    assert.match(all[0]!, /href="https:\/\/example.test\/guide"/);
    assert.doesNotMatch(all[0]!, /Quoted/);
    assert.doesNotMatch(all[2]!, /Quoted/);
    assert.match(all[1]!, /<strong>emphasis<\/strong>/);
    assert.doesNotMatch(all[1]!, /mw-gd-lines/);
  }
});

test("R4-2: a definition inside a list item resolves references elsewhere", () => {
  const side = (url: string) => `- Item\n\n  [g]: ${url}\n\nRead [guide][g].\n`;
  const rows = diffRows(
    side("https://example.test/old"),
    side("https://example.test/new"),
    renderSide,
  );
  const last = rows.at(-1)!;
  assert.match(last.before!, /href="https:\/\/example.test\/old"/);
  assert.match(last.after!, /href="https:\/\/example.test\/new"/);
  // The definition stays in the list's row, not copied as visible text.
  assert.doesNotMatch(last.after!, /\[g\]:/);
  const quoted = diffRows(
    "> [q]: https://example.test/q\n\nSee [q].\n",
    "> [q]: https://example.test/q\n\nSee [q].\n",
    renderSide,
  );
  assert.match(quoted.at(-1)!.after!, /href="https:\/\/example.test\/q"/);
});

test("R4: link reference definitions follow CommonMark", () => {
  const defs = (text: string) =>
    definitions({ kind: "text", text, from: 0, to: 1 })?.map((d) => d.text);
  // Title on the same line, or on the next line, or spanning lines.
  assert.deepEqual(defs('[a]: /u "t"'), ['[a]: /u "t"']);
  assert.deepEqual(defs("[a]: /u\n'next line'"), ["[a]: /u\n'next line'"]);
  assert.deepEqual(defs('[a]: /u "one\ntwo"'), ['[a]: /u "one\ntwo"']);
  assert.deepEqual(defs("[a]: <with space> (paren title)"), [
    "[a]: <with space> (paren title)",
  ]);
  assert.deepEqual(defs("[a]:\n/u\n[b]: /v"), ["[a]:\n/u", "[b]: /v"]);
  // Junk after a title on the destination's line: not a definition.
  assert.equal(defs('[a]: /u "t" junk'), undefined);
  // An unclosed title on the next line: the definition ends before it, and
  // the block is not definitions only.
  assert.equal(defs('[a]: /u\n"never closed'), undefined);
  // No destination, or a label with an unescaped bracket.
  assert.equal(defs("[a]:"), undefined);
  assert.equal(defs("[a[b]: /u"), undefined);
  // Balanced parentheses in a destination.
  assert.deepEqual(defs("[a]: /u(x)y"), ["[a]: /u(x)y"]);
  // Footnotes: each its own record, continuation lines included.
  assert.deepEqual(defs("[^a]: one\n  more\n[^b]: two"), [
    "[^a]: one\n  more",
    "[^b]: two",
  ]);
});

test("angle reference destinations preserve escaped closers and reject malformed spans", () => {
  for (const text of [
    "[a]: <>",
    "[a]: <with space>",
    "[a]: <escaped\\>closer>",
  ]) {
    assert.equal(
      definitions({ kind: "text", text, from: 0, to: 1 })?.[0]?.text,
      text,
    );
  }
  for (const text of [
    "[a]: <nested<angle>",
    "[a]: <line\nbreak>",
    "[a]: <unclosed",
    "[a]: <escaped\\>",
  ]) {
    assert.equal(
      definitions({ kind: "text", text, from: 0, to: 1 }),
      undefined,
    );
  }
});

test("review: mid-document rules and setext headings survive equal and modified fragments", () => {
  const source = "# Intro\n\n---\nstatus: retained\n---\n\nTail.";
  for (const after of [source, source.replace("retained", "changed")]) {
    const rows = diffRows(source, after, renderSide);
    const left = rows.map((row) => row.before ?? "").join("");
    const right = rows.map((row) => row.after ?? "").join("");
    assert.match(left, /<hr>/);
    assert.match(left, /retained/);
    assert.match(right, /<hr>/);
    assert.match(right, after === source ? /retained/ : /changed/);
  }
  assert.equal(renderer.renderMarkdown("---\nstatus: retained\n---"), "");
});

for (const [kind, before, after] of [
  ["heading", "# Heading[^n]", "# Changed heading[^n]"],
  [
    "table",
    "| Value[^n] |\n| --- |\n| Cell[^n] |",
    "| Changed value[^n] |\n| --- |\n| Changed cell[^n] |",
  ],
] as const) {
  test(`review: equal and modified ${kind} fragments retain footnote context`, () => {
    const source = `${before}\n\n[^n]: Before explanation.`;
    for (const modified of [false, true]) {
      const target = modified ? `${after}\n\n[^n]: After explanation.` : source;
      const rows = diffRows(source, target, renderSide);
      const row = rows[0]!;
      assert.equal(row.kind, modified ? "modified" : "equal");
      for (const html of [row.before!, row.after!]) {
        assert.match(html, kind === "heading" ? /<h1/ : /<table/);
        assert.equal(
          (html.match(/class="footnote-ref"/g) ?? []).length,
          kind === "heading" ? 1 : 2,
        );
        assert.doesNotMatch(html, /\[\^n\]/);
      }
      assert.match(row.before!, /Before explanation/);
      assert.match(
        row.after!,
        modified ? /After explanation/ : /Before explanation/,
      );
    }
  });
}

test("review: an equal unclosed fence never gains reference definitions", () => {
  const source =
    "[g]: /target\n\n[^n]: Explanation.\n\n```text\nkeep exactly this[^n]";
  const rows = diffRows(source, source, renderSide);
  const fence = rows.find((row) => row.before?.includes("keep exactly this"))!;
  assert.equal(fence.kind, "equal");
  for (const html of [fence.before!, fence.after!]) {
    assert.doesNotMatch(html, /\[g\]:/);
    assert.doesNotMatch(html, /Explanation/);
    assert.match(html, /keep exactly this/);
  }
  const next = diffRows("[g]", "[g]", renderSide)[0]!;
  assert.doesNotMatch(
    next.before!,
    /href=/,
    "parser context cannot leak between renders",
  );
});

test("review: Git and file events refresh after both native documents close; disposal unsubscribes", async (t) => {
  const h = harness("rendered");
  const gitChanges = new Set<() => void>();
  const fileChanges = new Set<() => void>();
  const closedDocuments: { closed: boolean; uri: string; getText(): string }[] =
    [];
  Object.assign(h.host.git, {
    onDidChange(listener: () => void) {
      gitChanges.add(listener);
      return () => gitChanges.delete(listener);
    },
  });
  h.host.workspace.watch = (uri, listener) => {
    assert.equal(uri, "file:///n.md");
    fileChanges.add(listener);
    return () => void fileChanges.delete(listener);
  };
  Object.assign(h.host.hostDocuments, {
    async open(uri: string) {
      const text = h.texts[uri]!;
      const document = {
        uri,
        closed: false,
        getText() {
          assert.equal(
            this.closed,
            false,
            "disposed documents must never be read",
          );
          return text;
        },
      };
      closedDocuments.push(document);
      return document;
    },
  });
  h.host.hostDocuments.text = () => undefined;
  const root = createRoot();
  provideHostServices(root, h.host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  for (const open of h.opened) {
    open({
      original: gitUri(""),
      modified: "file:///n.md",
      column: 1,
      preview: false,
      async close() {
        closedDocuments.forEach((document) => {
          document.closed = true;
        });
        return true;
      },
    });
  }
  await tick();
  assert.equal(closedDocuments.length, 2);
  assert.ok(closedDocuments.every((document) => document.closed));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  h.texts[gitUri("")] = "externally staged";
  gitChanges.forEach((notify) => notify());
  t.mock.timers.tick(250);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(h.shown[0]!.left.text, "externally staged");
  closedDocuments.forEach((document) => {
    document.closed = true;
  });
  h.texts["file:///n.md"] = "external disk write";
  fileChanges.forEach((notify) => notify());
  t.mock.timers.tick(250);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(h.shown[0]!.right.text, "external disk write");
  h.disposeShown(0);
  assert.equal(gitChanges.size, 0);
  assert.equal(fileChanges.size, 0);
  assert.equal(h.changes.size, 0);
  await root.dispose();
});

test("an undo during a Git read refreshes immediately without painting the undone edit", async (t) => {
  const h = harness("rendered");
  const root = createRoot();
  t.after(() => root.dispose());
  provideHostServices(root, h.host);
  root.plugin(gitDiffEditorHost);
  await root.settled();
  h.commands.get(contributionId("gitDiffEditor.open"))!();
  await tick();
  const panel = h.shown[0]!;
  const uri = panel.right.uri;
  const originalText = panel.right.text;
  const first = deferred<HostDocument>();
  const second = deferred<HostDocument>();
  let reads = 0;
  delete h.texts[panel.left.uri];
  h.host.hostDocuments.open = () => (++reads === 1 ? first : second).promise;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  h.texts[uri] = "undone edit";
  h.changes.forEach((notify) => notify({ uri }));
  t.mock.timers.tick(250);
  assert.equal(reads, 1);
  h.texts[uri] = originalText;
  h.changes.forEach((notify) => notify({ uri }));
  const baseline = { getText: () => panel.left.text } as HostDocument;
  first.resolve(baseline);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(panel.updates, 0);
  assert.equal(reads, 2);
  second.resolve(baseline);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(panel.updates, 1);
  assert.equal(panel.right.text, originalText);
});

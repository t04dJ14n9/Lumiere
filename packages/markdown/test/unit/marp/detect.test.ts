import assert from "node:assert/strict";
import test from "node:test";
import { metadata } from "../../../src/markdown/metadata";
import { isMarpDocument, setMarpEnabled } from "../../../src/markdown/marp";
import {
  exportDeck,
  keepDeck,
  redirectToTextEditor,
} from "../../../src/plugins/marp/actions";
import type { MarpActions } from "../../../src/plugins/marp/actions";
import { shouldOpenMarpAsText } from "../../../src/plugins/marp/redirect";
import { isKept } from "../../../src/plugins/marp/keep";
import { MARKDOWN_EDITOR } from "../../../src/shared/editor-provider";

test("Marp detection matches marp-vscode's frontmatter rule", () => {
  assert.equal(isMarpDocument("---\nmarp: true\n---\n"), true);
  assert.equal(isMarpDocument("---\r\nmarp: true\r\n---\r\n"), true);
  assert.equal(isMarpDocument("\uFEFF---\nmarp: true\n---\n"), true);
  assert.equal(isMarpDocument("---\nmarp: false\n---\n"), false);
  assert.equal(isMarpDocument('---\nmarp: "true"\n---\n'), false);
  assert.equal(isMarpDocument("intro\n---\nmarp: true\n---\n"), false);
  assert.equal(isMarpDocument("---\nmarp: true\n...\n"), false);
  assert.equal(isMarpDocument("# No frontmatter\n"), false);
});

test("toggling Marp keeps the other frontmatter", () => {
  const source = "---\ntitle: Deck\ntheme: default\n---\n\n# Slide\n";
  const enabled = setMarpEnabled(source, true);
  assert.match(enabled, /title: Deck/);
  assert.match(enabled, /theme: default/);
  assert.match(enabled, /marp: true/);
  assert.equal(isMarpDocument(enabled), true);
  assert.equal(isMarpDocument(setMarpEnabled(enabled, false)), false);
  assert.match(setMarpEnabled(enabled, false), /title: Deck/);
});

// The expected texts below are what the code before the closing-fence grammar
// changed wrote (`origin/main`): a closing line followed by a no-break space
// (`\u00A0`) is a fence to the editor's parser, and the toggle must still keep
// it on its own line.
test("toggling Marp flips the flag before a closing fence that has a no-break space after it", () => {
  const source = "---\nmarp: false\n---\u00A0\n# Slide\n\n---\n\n# Two\n";
  const enabled = setMarpEnabled(source, true);
  assert.equal(
    enabled,
    "---\nmarp: true\n---\u00A0\n# Slide\n\n---\n\n# Two\n",
  );
  assert.equal(isMarpDocument(enabled), true);
  assert.equal(setMarpEnabled(enabled, false), source);
  const middle = "---\ntitle: a\nmarp: false\n---\u00A0\n# Slide\n\n---\n";
  assert.equal(
    setMarpEnabled(middle, true),
    "---\ntitle: a\nmarp: true\n---\u00A0\n# Slide\n\n---\n",
  );
});

test("toggling Marp on a header closed with ... and a no-break space adds a --- header", () => {
  const source = "---\ntitle: a\n...\u00A0\n# Slide\n";
  assert.equal(isMarpDocument(source), false);
  const enabled = setMarpEnabled(source, true);
  assert.equal(enabled, `---\nmarp: true\n---\n\n${source}`);
  assert.equal(isMarpDocument(enabled), true);
  assert.equal(
    setMarpEnabled(enabled, false),
    `---\nmarp: false\n---\n\n${source}`,
  );
});

test("a slide separator after a dot fence with a no-break space redirects and toggles the deck", () => {
  const text = "---\nmarp: true\n...\u00a0\n# Slide\n\n---\n\n# Two\n";
  assert.equal(
    redirectToTextEditor({ mode: "textEditor", text, uri: "file:///deck.md" }),
    true,
  );
  assert.equal(
    setMarpEnabled(text, !isMarpDocument(text)),
    text.replace("true", "false"),
  );
});

test("toggling a dot-closed header keeps its aliases and tags indexed", () => {
  const yaml = "aliases: [Project]\ntags: [work]\n";
  for (const closer of ["...", "... \t"]) {
    const source = `---\n${yaml}${closer}\n# Slide\n`;
    const enabled = setMarpEnabled(source, true);
    assert.equal(enabled, `---\nmarp: true\n${yaml}${closer}\n# Slide\n`);
    const note = metadata(enabled);
    assert.deepEqual(note.aliases, ["Project"]);
    assert.deepEqual(
      note.tags.map(({ tag }) => tag),
      ["work"],
    );
  }
});

test("enabling Marp in an empty header leaves the fence on its own line", () => {
  for (const eol of ["\n", "\r\n"]) {
    const source = ["---", "---\u00A0", "# Slide", ""].join(eol);
    const enabled = setMarpEnabled(source, true);
    assert.equal(
      enabled,
      ["---", "marp: true", "---\u00A0", "# Slide", ""].join(eol),
    );
    assert.equal(isMarpDocument(enabled), true);
  }
});

test("toggling Marp never takes the line break before the fence", () => {
  // The flag as the last property: the code before wrote `marp: true---`.
  assert.equal(
    setMarpEnabled("---\nmarp: false\n---\n\n# Slide\n", true),
    "---\nmarp: true\n---\n\n# Slide\n",
  );
  assert.equal(
    setMarpEnabled("---\r\nmarp: false\r\n---\r\n# Slide\r\n", true),
    "---\r\nmarp: true\r\n---\r\n# Slide\r\n",
  );
  assert.equal(
    setMarpEnabled("---\nmarp: true\n--- \n# Slide\n", false),
    "---\nmarp: false\n--- \n# Slide\n",
  );
  // Nor the blank lines and the line ending after it.
  assert.equal(
    setMarpEnabled("---\nmarp:   false\n\ntitle: a\n---\n", true),
    "---\nmarp: true\n\ntitle: a\n---\n",
  );
  assert.equal(
    setMarpEnabled("---\r\nmarp: false\r\ntitle: a\r\n---\r\n", true),
    "---\r\nmarp: true\r\ntitle: a\r\n---\r\n",
  );
});

test("textEditor mode redirects a deck unless it was kept", () => {
  assert.equal(
    shouldOpenMarpAsText({ mode: "textEditor", isMarp: true, allowed: false }),
    true,
  );
  assert.equal(
    shouldOpenMarpAsText({ mode: "textEditor", isMarp: true, allowed: true }),
    false,
  );
  assert.equal(
    shouldOpenMarpAsText({ mode: "workbench", isMarp: true, allowed: false }),
    false,
  );
});

function recorder(): { actions: MarpActions; calls: string[] } {
  const calls: string[] = [];
  const actions: MarpActions = {
    async execute(id) {
      calls.push(id);
    },
    async closeSiblingTabs(uri, keep) {
      calls.push(`close:${uri}:${keep}`);
    },
    async reveal(uri) {
      calls.push(`reveal:${uri}`);
    },
    async apply() {
      return true;
    },
    async ask(_message, buttons) {
      calls.push(`ask:${buttons.join("|")}`);
      return undefined;
    },
    async clipboardWrite() {},
    inform() {},
    error(message) {
      calls.push(`error:${message}`);
    },
    trusted: () => true,
    marpInstalled: () => true,
  };
  return { actions, calls };
}

test("export reveals the text editor before Marp's export command", async () => {
  const { actions, calls } = recorder();
  await exportDeck(actions, "file:///proj/deck.md");
  assert.deepEqual(calls, [
    "reveal:file:///proj/deck.md",
    "markdown.marp.export",
  ]);
});

test("export refuses an untrusted workspace and a missing Marp extension", async () => {
  const untrusted = recorder();
  untrusted.actions.trusted = () => false;
  await exportDeck(untrusted.actions, "file:///proj/deck.md");
  assert.match(untrusted.calls[0] ?? "", /trusted/);
  const missing = recorder();
  missing.actions.marpInstalled = () => false;
  await exportDeck(missing.actions, "file:///proj/deck.md");
  assert.equal(missing.calls.includes("markdown.marp.export"), false);
  assert.deepEqual(missing.calls, ["ask:Install Marp for VS Code"]);
});

test("keepDeck records the uri and reopens it in VSCodian", async () => {
  const { actions, calls } = recorder();
  const kept: string[] = [];
  const storage = {
    get: <T>(_key: string, fallback: T): T =>
      kept.length ? (kept as unknown as T) : fallback,
    update: async (_key: string, value: unknown) => {
      if (Array.isArray(value)) {
        kept.splice(
          0,
          kept.length,
          ...value.filter((item): item is string => typeof item === "string"),
        );
      }
    },
  };
  const recorded: MarpActions = {
    ...actions,
    storage,
    execute: async (id, ...args) => {
      calls.push([id, ...args].join(" "));
    },
    inform: (message) => {
      calls.push(`inform:${message}`);
    },
  };
  const uri = "file:///proj/deck.md";
  await keepDeck(recorded, uri);
  assert.equal(isKept(recorded.storage, uri), true);
  assert.deepEqual(calls, [
    `vscode.openWith ${uri} ${MARKDOWN_EDITOR.viewType}`,
    `close:${uri}:vscodian`,
    "inform:This deck stays in VSCodian.",
  ]);
});

test("Keep waits for openWith before closing siblings and reporting success", async () => {
  const { actions, calls } = recorder();
  let opened: (() => void) | undefined;
  actions.execute = async () => {
    await new Promise<void>((resolve) => {
      opened = resolve;
    });
  };
  actions.inform = () => {
    calls.push("informed");
  };
  const pending = keepDeck(actions, "file:///proj/deck.md");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, []);
  assert.ok(opened);
  opened();
  await pending;
  assert.deepEqual(calls, ["close:file:///proj/deck.md:vscodian", "informed"]);
});

test("Keep leaves siblings alone when openWith fails", async () => {
  const { actions, calls } = recorder();
  actions.execute = async () => {
    throw new Error("open failed");
  };
  actions.inform = () => {
    calls.push("informed");
  };
  await assert.rejects(
    keepDeck(actions, "file:///proj/deck.md"),
    /open failed/,
  );
  assert.deepEqual(calls, []);
});

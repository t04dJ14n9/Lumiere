import assert from "node:assert/strict";
import test from "node:test";
import { isMarpDocument, setMarpEnabled } from "../../../src/markdown/marp";
import { exportDeck, keepDeck } from "../../../src/plugins/marp/actions";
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

test("keepDeck records the uri and reopens it in Lumiere", async () => {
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
    `close:${uri}:lumiere`,
    "inform:This deck stays in Lumiere.",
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
  assert.deepEqual(calls, ["close:file:///proj/deck.md:lumiere", "informed"]);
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

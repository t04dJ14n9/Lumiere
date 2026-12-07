import { createRoot } from "@workshop/core";
import { metadata } from "../../../src/markdown/metadata";
import type { EditorPanel, Editors } from "../../../src/plugins/editor/api";
import {
  OPEN_COMMAND,
  VIEW_ID,
} from "../../../src/plugins/footnotesView/commands";
import { footnotesViewHost } from "../../../src/plugins/footnotesView/host";
import type { Vaults } from "../../../src/plugins/vault/api";
import { provideHostServices, type TreeNode } from "../../../src/shared/host";
import { withHost } from "../../support/vscode-fake";
import { fakeViews, hostWith, memoryVaults, ROOT, uriOf } from "../views/fakes";

export { ROOT, uriOf };

export const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The Footnotes view started in a window with no editor open. */
export async function footnotesFixture(
  notes: Record<string, string>,
  { visible = true }: { visible?: boolean } = {},
) {
  const fake = fakeViews({}, { viewsVisible: visible });
  const memory = memoryVaults(notes);
  const located: string[] = [];
  /** Lookups held until the test releases them, by note URI. */
  const holds = new Map<string, Promise<void>>();
  const vaults: Vaults = {
    ...memory.vaults,
    text: (uri) => memory.vaults.text(uri),
    locate: async (uri) => {
      located.push(uri);
      await holds.get(uri);
      return memory.vaults.locate(uri);
    },
  };
  const executed: unknown[][] = [];
  const informs: string[] = [];
  const revealedAsText: { uri: string; offset: number }[] = [];
  const links = { enabled: true };
  const panels: EditorPanel[] = [];
  let textTab: string | undefined;
  let refreshes = 0;
  const createTree = fake.views.tree;
  fake.views.tree = (id, source, options) => {
    const handle = createTree(id, source, options);
    return {
      ...handle,
      get visible() {
        return handle.visible;
      },
      refresh() {
        refreshes++;
      },
    };
  };
  fake.dialogs.inform = (message) => {
    informs.push(message);
  };
  const host = withHost(hostWith(fake), {
    hostCommands: {
      execute: async (...args) => {
        executed.push(args);
      },
    },
    settings: {
      forNote: () => ({
        preset: "obsidian",
        mode: "livePreview",
        features: { links: { enabled: links.enabled, config: {} } },
      }),
    },
    activeEditor: {
      revealInTextEditor: async (uri, offset) => {
        if (uri !== textTab) {
          return false;
        }
        revealedAsText.push({ uri, offset });
        return true;
      },
    },
  });
  const editors: Editors = {
    all: () => panels,
    active: () => undefined,
    async capture() {
      throw new Error("unused");
    },
    async restore() {},
  };
  const root = createRoot();
  provideHostServices(root, host);
  root.provide("vaults", vaults);
  root.provide("editors", editors);
  root.plugin(footnotesViewHost);
  await root.settled();
  const tree = () => fake.trees.get(VIEW_ID)!;
  return {
    root,
    fake,
    memory,
    located,
    holds,
    executed,
    informs,
    links,
    revealedAsText,
    tree,
    get refreshes() {
      return refreshes;
    },
    async roots(): Promise<TreeNode[]> {
      return tree().source.roots();
    },
    async children(node: TreeNode): Promise<TreeNode[]> {
      return tree().source.children(node);
    },
    /** Make a note the active one and let the view catch up. */
    async activate(path: string | undefined) {
      fake.setActive(path === undefined ? undefined : uriOf(path));
      await tick();
      await tick();
    },
    /** Click a row, as VS Code runs its command. */
    async click(node: TreeNode) {
      await fake.commands.get(OPEN_COMMAND)!(...(node.command?.args ?? []));
    },
    /** Type into an open note: its text changes now, the index's revision with it. */
    edit(path: string, text: string) {
      memory.texts.set(path, text);
      memory.index.touch(path);
    },
    /** The index publishes a parse of `text` for the note. */
    async publish(path: string, text: string) {
      memory.index.setMetadata(path, metadata(text), text, text);
      root.emit("vault/changed", ROOT, { type: "modify", path });
      await wait(350);
      await tick();
    },
    /** Open the note in a Lumiere editor. */
    openPanel(path: string) {
      panels.push({ document: { uri: uriOf(path) } } as unknown as EditorPanel);
    },
    showAsText(path: string | undefined) {
      textTab = path === undefined ? undefined : uriOf(path);
    },
  };
}

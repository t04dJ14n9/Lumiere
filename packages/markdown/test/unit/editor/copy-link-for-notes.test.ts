import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "@workshop/core";
import { provideHostServices } from "../../../src/shared/host";
import {
  copyLinkForNotes,
  registerCopyLinkForNotes,
  type CopyOptions,
} from "../../../src/plugins/editor/note-link";
import type { RpcError } from "../../../src/shared/rpc/lifecycle";
import { fixture } from "../agent-bridge/fixture";

/** The agent-bridge fixture's note, `file:///vault/Note.md` (CRLF), with Copy Link for Notes' options. */
function setup() {
  const f = fixture();
  const informed: string[] = [];
  const warned: unknown[][] = [];
  f.host.dialogs.inform = (message) => {
    informed.push(message);
  };
  let beforeSave = () => {};
  const options: CopyOptions = {
    editors: f.editors,
    selections: f.selections,
    host: f.host,
    logger: { warn: (...args: unknown[]) => void warned.push(args) },
    beforeSave: async () => {
      beforeSave();
    },
  };
  const at = (uri: string) => {
    (f.panel.document as { uri: string }).uri = uri;
  };
  return {
    ...f,
    options,
    informed,
    warned,
    at,
    beforeSave: (run: () => void) => {
      beforeSave = run;
    },
  };
}

test("a selection is its quote, a blank line and a link to its lines, and agrees with Copy Link for Agents", async () => {
  const f = setup();
  const selection = await f.selections.capture("panel");
  assert.ok(selection);
  // The agent reference and the notes link come from the same capture.
  assert.equal(f.agent.reference(selection).text, "@Note.md#1-2");
  assert.equal(await copyLinkForNotes(f.options), true);
  assert.deepEqual(f.copied, [
    "> one\n> two\n\n[Note, lines 1-2](/Note.md#L1-L2)\n",
  ]);
  assert.deepEqual(f.informed, [
    "Link and passage copied: paste them into your note.",
  ]);
  await f.pair.dispose();
});

test("one line is `line N`; a selection that ends in the middle of a line names that line", async () => {
  const f = setup();
  f.state.from = 4;
  f.state.to = 7;
  await copyLinkForNotes(f.options);
  f.state.from = 1;
  f.state.to = 6;
  await copyLinkForNotes(f.options);
  assert.deepEqual(f.copied, [
    "> two\n\n[Note, line 2](/Note.md#L2)\n",
    "> ne\n> tw\n\n[Note, lines 1-2](/Note.md#L1-L2)\n",
  ]);
  await f.pair.dispose();
});

test("the path is relative to the nearest workspace folder and encoded", async () => {
  const f = setup();
  f.at("file:///vault/sub/My%20Notes/Plan%20(v2).md");
  f.state.from = 4;
  f.state.to = 7;
  f.host.workspace.folders = () => ["file:///other", "file:///vault"];
  await copyLinkForNotes(f.options);
  f.host.workspace.folders = () => ["file:///vault", "file:///vault/sub"];
  await copyLinkForNotes(f.options);
  assert.deepEqual(f.copied, [
    "> two\n\n[Plan (v2), line 2](/sub/My%20Notes/Plan%20%28v2%29.md#L2)\n",
    "> two\n\n[Plan (v2), line 2](/My%20Notes/Plan%20%28v2%29.md#L2)\n",
  ]);
  await f.pair.dispose();
});

test("in a nested vault, the path is relative to the vault's folder, not the workspace folder's", async () => {
  const f = setup();
  f.at("file:///vault/sub/My%20Notes/Plan%20(v2).md");
  f.state.from = 4;
  f.state.to = 7;
  f.host.workspace.folders = () => ["file:///vault"];
  // The vault is `sub`, named by its own `.obsidian` folder.
  const options: CopyOptions = {
    ...f.options,
    vaults: {
      locate: async () => ({
        vault: undefined as never,
        path: "My Notes/Plan (v2).md",
      }),
    },
  };
  await copyLinkForNotes(options);
  assert.deepEqual(f.copied, [
    "> two\n\n[Plan (v2), line 2](/My%20Notes/Plan%20%28v2%29.md#L2)\n",
  ]);
  await f.pair.dispose();
});

test("a note outside every workspace folder says so and copies nothing, without asking to save", async () => {
  const f = setup();
  f.state.dirty = true;
  f.host.workspace.folders = () => ["file:///other"];
  assert.equal(await copyLinkForNotes(f.options), false);
  assert.deepEqual(f.copied, []);
  assert.deepEqual(f.asked, []);
  assert.equal(f.informed.length, 1);
  assert.match(f.informed[0]!, /Copy Link for Notes needs this note/u);
  await f.pair.dispose();
});

test("an unsaved note asks as Copy Link for Agents does: cancel, copy text only, or save and recapture", async () => {
  const f = setup();
  f.state.dirty = true;
  f.state.choice = undefined;
  let saved = false;
  f.beforeSave(() => {
    saved = true;
  });
  assert.equal(await copyLinkForNotes(f.options), false);
  assert.equal(saved, false);
  assert.deepEqual(f.copied, []);
  assert.deepEqual(f.informed, []);
  assert.deepEqual(f.asked, [["Save and Copy", "Copy Text Only"]]);
  f.state.choice = "Copy Text Only";
  assert.equal(await copyLinkForNotes(f.options), true);
  assert.equal(f.copied.pop(), "one\ntwo\n");
  f.state.choice = "Save and Copy";
  f.beforeSave(() => {
    f.state.from = 4;
    f.state.to = 7;
  });
  assert.equal(await copyLinkForNotes(f.options), true);
  assert.equal(f.copied.pop(), "> two\n\n[Note, line 2](/Note.md#L2)\n");
  assert.equal(f.state.dirty, false);
  // The choices and the copy are the agent command's, step for step.
  f.state.dirty = true;
  f.state.choice = "Copy Text Only";
  f.state.from = 0;
  f.state.to = 8;
  assert.equal(await f.agent.copy("panel"), true);
  assert.equal(f.copied.pop(), "one\ntwo\n");
  await f.pair.dispose();
});

test("an untitled note asks too: a link only once saving has made it a file, as Copy Link for Agents refuses until then", async () => {
  const f = setup();
  const document = f.panel.document as { uri: string; isUntitled: boolean };
  document.uri = "untitled:Untitled-1";
  document.isUntitled = true;
  f.state.choice = undefined;
  assert.equal(await copyLinkForNotes(f.options), false);
  assert.deepEqual(f.asked, [["Save and Copy", "Copy Text Only"]]);
  f.state.choice = "Copy Text Only";
  assert.equal(await copyLinkForNotes(f.options), true);
  assert.equal(f.copied.pop(), "one\ntwo\n");
  // Saved, but still untitled: nothing is copied and nothing is said, and the
  // agent command stops at the same point with the same error.
  f.state.choice = "Save and Copy";
  assert.equal(await copyLinkForNotes(f.options), false);
  await assert.rejects(f.agent.copy("panel"), { code: "DocumentDirty" });
  assert.deepEqual(f.copied, []);
  assert.deepEqual(f.informed, []);
  assert.equal((f.warned[0]![1] as RpcError).code, "DocumentDirty");
  // Saved as a file: the link names it.
  f.beforeSave(() => {
    document.isUntitled = false;
    document.uri = "file:///vault/Note.md";
  });
  assert.equal(await copyLinkForNotes(f.options), true);
  assert.equal(
    f.copied.pop(),
    "> one\n> two\n\n[Note, lines 1-2](/Note.md#L1-L2)\n",
  );
  await f.pair.dispose();
});

test("nothing selected copies nothing and says nothing", async () => {
  const f = setup();
  f.state.to = f.state.from;
  assert.equal(await copyLinkForNotes(f.options), false);
  assert.deepEqual(f.copied, []);
  assert.deepEqual(f.informed, []);
  await f.pair.dispose();
});

test("a selection gone stale during the copy leaves the clipboard alone and is logged", async () => {
  const f = setup();
  f.beforeCapture(() => {
    f.state.version++;
  });
  assert.equal(await copyLinkForNotes(f.options), false);
  assert.deepEqual(f.copied, []);
  assert.equal(f.warned.length, 1);
  assert.ok((f.warned[0]![1] as RpcError).code === "StaleSelection");
  await f.pair.dispose();
});

test("it works with the agent bridge off, which stops Copy Link for Agents", async () => {
  const f = setup();
  f.state.enabled = false;
  await assert.rejects(f.agent.copy("panel"), { code: "PluginDisabled" });
  assert.equal(await copyLinkForNotes(f.options), true);
  assert.equal(
    f.copied.at(-1),
    "> one\n> two\n\n[Note, lines 1-2](/Note.md#L1-L2)\n",
  );
  await f.pair.dispose();
});

test("the editor registers the command on the host and it copies the active note's link", async () => {
  const f = setup();
  const commands = new Map<string, () => unknown>();
  f.host.hostCommands.register = (id, run) => {
    commands.set(id, run as () => unknown);
    return () => {
      commands.delete(id);
    };
  };
  const root = createRoot();
  provideHostServices(root, f.host);
  const handle = root.plugin({
    name: "copyLinkForNotesTest",
    inject: { required: ["hostCommands", "dialogs", "clipboard", "workspace"] },
    apply(ctx) {
      registerCopyLinkForNotes(ctx, f.editors, f.selections);
    },
  });
  await root.settled();
  assert.deepEqual(
    [...commands.keys()],
    ["vscodian.markdown.copyLinkForNotes"],
  );
  assert.equal(
    await commands.get("vscodian.markdown.copyLinkForNotes")!(),
    true,
  );
  assert.equal(
    f.copied.at(-1),
    "> one\n> two\n\n[Note, lines 1-2](/Note.md#L1-L2)\n",
  );
  await handle.dispose();
  assert.equal(commands.size, 0);
  await f.pair.dispose();
});

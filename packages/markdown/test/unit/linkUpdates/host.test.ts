import { provideHostServices } from "../../../src/shared/host";
import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import {
  linkUpdatesHost,
  settledWithin,
} from "../../../src/plugins/linkUpdates/host";
import { metadata } from "../../../src/markdown/metadata";
import { fakeViews, memoryVaults, uriOf, hostWith } from "../views/fakes";

const notes = {
  "Topic/Old.md": "",
  "A.md": "See [[Old|the old note]] and [[Old#Part]].",
  "B.md": "Embed ![[Old]]",
  "C.md": "Unrelated [[A]]",
};

async function start(
  settings: Record<string, unknown> = {},
  extraNotes: Record<string, string> = {},
) {
  const { vaults, index, texts } = memoryVaults({ ...notes, ...extraNotes });
  const fake = fakeViews(settings);
  const root = createRoot();
  root.provide("vaults", vaults);
  const host = hostWith(fake);
  provideHostServices(root, host);
  root.plugin(linkUpdatesHost);
  await root.settled();
  return { root, fake, host, vaults, index, texts };
}

const rename = [
  { oldUri: uriOf("Topic/Old.md"), newUri: uriOf("Topic/New.md") },
];

test("a rename asks once and returns one edit list for every linking note", async () => {
  const { root, fake } = await start();
  fake.answerWith("Update Links");
  const edits = await fake.rename(rename);
  assert.deepEqual(fake.prompts, ["Update links in 2 files?"]);
  assert.deepEqual(
    edits.map((file) => [file.uri, file.edits.map((edit) => edit.text)]),
    [
      [uriOf("A.md"), ["[[New|the old note]]", "[[New#Part]]"]],
      [uriOf("B.md"), ["![[New]]"]],
    ],
  );
  await root.dispose();
});

test("declining, or the never mode, changes nothing; always does not ask", async () => {
  const declined = await start();
  declined.fake.answerWith("Don't Update");
  assert.deepEqual(await declined.fake.rename(rename), []);
  await declined.root.dispose();

  const never = await start({ "linkUpdates.mode": "never" });
  assert.deepEqual(await never.fake.rename(rename), []);
  assert.deepEqual(never.fake.prompts, []);
  await never.root.dispose();

  const always = await start({ "linkUpdates.mode": "always" });
  assert.equal((await always.fake.rename(rename)).length, 2);
  assert.deepEqual(always.fake.prompts, []);
  await always.root.dispose();
});

test("renaming a folder updates links to every file in it", async () => {
  const { root, fake } = await start({
    "linkUpdates.mode": "always",
    "links.newLinkFormat": "absolute",
  });
  const edits = await fake.rename([
    { oldUri: uriOf("Topic"), newUri: uriOf("Subject") },
  ]);
  assert.deepEqual(
    edits.flatMap((file) => file.edits.map((edit) => edit.text)),
    [
      "[[Subject/Old|the old note]]",
      "[[Subject/Old#Part]]",
      "![[Subject/Old]]",
    ],
  );
  await root.dispose();
});

test("edits are computed from the open document, not a stale vault copy", async () => {
  const { root, fake, host } = await start({ "linkUpdates.mode": "always" });
  const open = '---\nrelated: "[[Old]]"\n---\nNew line [[Old|the old note]].';
  host.hostDocuments.text = (uri) => (uri === uriOf("A.md") ? open : undefined);
  const edits = await fake.rename(rename);
  const a = edits.find((file) => file.uri === uriOf("A.md"));
  assert.deepEqual(
    a?.edits
      .map((edit) => [edit.start.line, edit.start.col, edit.text])
      .sort((x, y) => Number(x[0]) - Number(y[0])),
    [
      [1, 10, "[[New]]"],
      [3, 9, "[[New|the old note]]"],
    ],
  );
  await root.dispose();
});

test("a rename waits for queued parses before reading backlinks", async () => {
  const { root, fake, vaults, index, texts } = await start({
    "linkUpdates.mode": "always",
  });
  const located = await vaults.locate(uriOf("C.md"));
  assert.ok(located);
  // C.md's new link to Old is still queued when the rename starts.
  texts.set("C.md", "Now [[Old]]");
  located.vault.settled = async () => {
    index.setMetadata("C.md", metadata("Now [[Old]]"));
  };
  const edits = await fake.rename(rename);
  assert.deepEqual(
    edits.map((file) => file.uri),
    [uriOf("A.md"), uriOf("B.md"), uriOf("C.md")],
  );
  await root.dispose();
});

test("settledWithin stops waiting at the limit", async () => {
  const started = Date.now();
  await settledWithin({ settled: () => new Promise<void>(() => {}) }, 20);
  assert.ok(Date.now() - started < 1_000);
  let settled = false;
  await settledWithin(
    {
      settled: async () => {
        settled = true;
      },
    },
    60_000,
  );
  assert.equal(settled, true);
});

test("Always Update rewrites the links and stops asking for that note", async () => {
  const { root, fake, host } = await start();
  const writes: unknown[][] = [];
  host.settings.access.update = async (key, value, resource, scope) => {
    writes.push([key, value, resource, scope]);
    return "workspaceFolder";
  };
  fake.answerWith("Always Update");
  assert.equal((await fake.rename(rename)).length, 2);
  assert.deepEqual(writes, [
    ["linkUpdates.mode", "always", uriOf("Topic/Old.md"), "workspaceFolder"],
  ]);
  await root.dispose();
});

test("the edits are built from the text as it is when the dialog is answered", async () => {
  const { root, fake, host } = await start();
  const typed = "Typed during the dialog: [[Old]]";
  host.dialogs.ask = async () => {
    host.hostDocuments.text = (uri) =>
      uri === uriOf("A.md") ? typed : undefined;
    return "Update Links";
  };
  const edits = await fake.rename(rename);
  const a = edits.find((file) => file.uri === uriOf("A.md"));
  assert.deepEqual(
    a?.edits.map((edit) => [edit.start.line, edit.start.col, edit.text]),
    [[0, 25, "[[New]]"]],
  );
  await root.dispose();
});

test("a case-only rename rewrites the links to the new spelling", async () => {
  const { root, fake } = await start({ "linkUpdates.mode": "always" });
  const edits = await fake.rename([
    { oldUri: uriOf("Topic/Old.md"), newUri: uriOf("Topic/old.md") },
  ]);
  assert.deepEqual(
    edits.map((file) => [file.uri, file.edits.map((edit) => edit.text)]),
    [
      [uriOf("A.md"), ["[[old|the old note]]", "[[old#Part]]"]],
      [uriOf("B.md"), ["![[old]]"]],
    ],
  );
  await root.dispose();
});

test("the prompt counts from the index and the answer is followed by the only rewrite pass", async () => {
  const { root, fake, host } = await start();
  const reads: string[] = [];
  host.hostDocuments.text = (uri) => {
    reads.push(uri);
    return undefined;
  };
  const prompted: string[][] = [];
  host.dialogs.ask = async (message) => {
    prompted.push([message, ...reads]);
    return "Update Links";
  };
  const edits = await fake.rename(rename);
  // Nothing was read to build the question: that is left to the answer.
  assert.deepEqual(prompted, [["Update links in 2 files?"]]);
  // Each candidate note was read once, so the rewrite ran once.
  assert.deepEqual(
    [...reads].sort(),
    [uriOf("A.md"), uriOf("B.md"), uriOf("Topic/Old.md")].sort(),
  );
  assert.equal(edits.length, 2);
  await root.dispose();
});

test("the prompt counts the notes the rename would change, as a folder rename does", async () => {
  // Written by name, the links would keep their text: a path changes it.
  const { root, fake } = await start({ "links.newLinkFormat": "absolute" });
  fake.answerWith("Update Links");
  const edits = await fake.rename([
    { oldUri: uriOf("Topic"), newUri: uriOf("Subject") },
  ]);
  assert.deepEqual(fake.prompts, ["Update links in 2 files?"]);
  assert.equal(edits.length, 2);
  await root.dispose();
});

test("a rename that changes no link does not ask", async () => {
  const { root, fake } = await start();
  fake.answerWith("Update Links");
  // Nothing links to C.md, and its own link is not path-style.
  const edits = await fake.rename([
    { oldUri: uriOf("C.md"), newUri: uriOf("Topic/C.md") },
  ]);
  assert.deepEqual(fake.prompts, []);
  assert.deepEqual(edits, []);
  await root.dispose();
});

test("moving a note whose links keep their text neither asks nor edits", async () => {
  const { root, fake } = await start();
  fake.answerWith("Update Links");
  // A.md and B.md link to Old by its name, which the move does not change.
  const edits = await fake.rename([
    { oldUri: uriOf("Topic/Old.md"), newUri: uriOf("Elsewhere/Old.md") },
  ]);
  assert.deepEqual(fake.prompts, []);
  assert.deepEqual(edits, []);
  await root.dispose();
});

test("moving a note counts and edits only the links whose text changes", async () => {
  const { root, fake, index } = await start(
    {},
    { "D.md": "[[Old]] and [[Topic/Old]]", "E.md": "[[Old]]" },
  );
  // A note the index has not parsed is counted from its text the same way.
  index.setMetadata("E.md", undefined);
  fake.answerWith("Update Links");
  const edits = await fake.rename([
    { oldUri: uriOf("Topic/Old.md"), newUri: uriOf("Elsewhere/Old.md") },
  ]);
  assert.deepEqual(fake.prompts, ["Update links in 1 file?"]);
  assert.deepEqual(
    edits.map((file) => [file.uri, file.edits.map((edit) => edit.text)]),
    [[uriOf("D.md"), ["[[Old]]"]]],
  );
  await root.dispose();
});

test("links are updated in .markdown and upper-case .MD notes too", async () => {
  const { root, fake, index } = await start(
    {},
    { "E.markdown": "[[Old]]", "F.MD": "[[Old]]", "G.Markdown": "[[Old]]" },
  );
  // A note the index has not parsed is read for its links the same way.
  index.setMetadata("G.Markdown", undefined);
  fake.answerWith("Update Links");
  const edits = await fake.rename(rename);
  assert.deepEqual(fake.prompts, ["Update links in 5 files?"]);
  assert.deepEqual(
    edits.map((file) => file.uri).sort(),
    ["A.md", "B.md", "E.markdown", "F.MD", "G.Markdown"].map(uriOf).sort(),
  );
  await root.dispose();
});

test("moving a note asks about its own ./ links (Obsidian 1.15.1)", async () => {
  const { root, fake } = await start({}, { "D.md": "From [[./Topic/Old]]." });
  fake.answerWith("Update Links");
  const edits = await fake.rename([
    { oldUri: uriOf("D.md"), newUri: uriOf("Sub/D.md") },
  ]);
  assert.deepEqual(fake.prompts, ["Update links in 1 file?"]);
  assert.deepEqual(
    edits.map((file) => file.uri),
    [uriOf("D.md")],
  );
  await root.dispose();
});

test("a moved note the index has not parsed still asks about its own links", async () => {
  const { root, fake, index } = await start(
    {},
    { "D.md": "From [[./Topic/Old]]." },
  );
  // The settle timed out before D.md was parsed: the index knows no links
  // for it, but its text does.
  index.setMetadata("D.md", undefined);
  fake.answerWith("Update Links");
  const edits = await fake.rename([
    { oldUri: uriOf("D.md"), newUri: uriOf("Sub/D.md") },
  ]);
  assert.deepEqual(fake.prompts, ["Update links in 1 file?"]);
  assert.deepEqual(
    edits.map((file) => [file.uri, file.edits.map((edit) => edit.text)]),
    [[uriOf("D.md"), ["[[Old]]"]]],
  );
  await root.dispose();
});

test("moving a note does not ask about its vault-path links (Obsidian 1.15.1)", async () => {
  const { root, fake } = await start({}, { "D.md": "From [[Topic/Old]]." });
  fake.answerWith("Update Links");
  const edits = await fake.rename([
    { oldUri: uriOf("D.md"), newUri: uriOf("Sub/D.md") },
  ]);
  assert.deepEqual(fake.prompts, []);
  assert.deepEqual(edits, []);
  await root.dispose();
});

test("a moved note the index has not parsed and that links nothing does not ask", async () => {
  const { root, fake, index } = await start({}, { "D.md": "Nothing here." });
  index.setMetadata("D.md", undefined);
  fake.answerWith("Update Links");
  const edits = await fake.rename([
    { oldUri: uriOf("D.md"), newUri: uriOf("Sub/D.md") },
  ]);
  assert.deepEqual(fake.prompts, []);
  assert.deepEqual(edits, []);
  await root.dispose();
});

test("a rename updates the file nodes and Markdown text of a canvas", async () => {
  const canvas = JSON.stringify(
    {
      nodes: [
        { id: "1", type: "file", file: "Topic/Old.md", x: 0, y: 0 },
        { id: "2", type: "text", text: "See [[Old]] and [x](Topic/Old.md)" },
        { id: "3", type: "file", file: "C.md" },
      ],
      edges: [],
    },
    null,
    "\t",
  );
  const { root, fake } = await start(
    { "linkUpdates.mode": "always" },
    { "Board.canvas": canvas },
  );
  const edits = await fake.rename(rename);
  const board = edits.find((file) => file.uri === uriOf("Board.canvas"));
  assert.ok(board, "the canvas is edited");
  assert.equal(board.edits.length, 1);
  const data = JSON.parse(board.edits[0]!.text) as {
    nodes: { file?: string; text?: string }[];
  };
  assert.equal(data.nodes[0]!.file, "Topic/New.md");
  assert.equal(data.nodes[1]!.text, "See [[New]] and [x](New.md)");
  assert.equal(data.nodes[2]!.file, "C.md");
  assert.match(board.edits[0]!.text, /^\{\n\t"nodes"/);
  await root.dispose();
});

test("the prompt counts a canvas that links to the renamed note", async () => {
  const canvas = JSON.stringify({
    nodes: [{ id: "1", type: "file", file: "Topic/Old.md" }],
  });
  const { root, fake } = await start({}, { "Board.canvas": canvas });
  fake.answerWith("Update Links");
  await fake.rename(rename);
  assert.deepEqual(fake.prompts, ["Update links in 3 files?"]);
  await root.dispose();
});

test("a note the index has not parsed is read, not skipped, when it links to the renamed note", async () => {
  const { root, fake, index } = await start(
    { "linkUpdates.mode": "always" },
    { "D.md": "Unindexed [[Old]]" },
  );
  // The settle gave up before D.md was parsed: no backlink names it.
  index.setMetadata("D.md", undefined);
  const edits = await fake.rename(rename);
  assert.deepEqual(
    edits.map((file) => [file.uri, file.edits.map((edit) => edit.text)]),
    [
      [uriOf("A.md"), ["[[New|the old note]]", "[[New#Part]]"]],
      [uriOf("B.md"), ["![[New]]"]],
      [uriOf("D.md"), ["[[New]]"]],
    ],
  );
  await root.dispose();
});

test("notes left unread when the scan runs out of time are named to the user", async (t) => {
  const { root, fake, host, index } = await start(
    { "linkUpdates.mode": "always" },
    { "D.md": "Unindexed [[Old]]", "E.md": "Unindexed too" },
  );
  index.setMetadata("D.md", undefined);
  index.setMetadata("E.md", undefined);
  const errors: string[] = [];
  host.dialogs.error = (message) => {
    errors.push(message);
  };
  // Every clock read is a minute later: the deadline passes at once.
  let now = 0;
  t.mock.method(Date, "now", () => (now += 60_000));
  const edits = await fake.rename(rename);
  assert.deepEqual(
    edits.map((file) => file.uri),
    [uriOf("A.md"), uriOf("B.md")],
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /not checked in 2 files .*D\.md, E\.md/);
  await root.dispose();
});

test("a note that cannot be read is reported and the other notes still update", async () => {
  const { root, fake, host, index, vaults } = await start(
    { "linkUpdates.mode": "always" },
    { "D.md": "Unreadable" },
  );
  // Its parse failed for good, so the index has no metadata for it.
  index.setMetadata("D.md", undefined);
  const read = vaults.text;
  vaults.text = async (uri) => {
    if (uri === uriOf("D.md")) {
      throw new Error("EACCES");
    }
    return read(uri);
  };
  const errors: string[] = [];
  host.dialogs.error = (message) => {
    errors.push(message);
  };
  const edits = await fake.rename(rename);
  assert.deepEqual(
    edits.map((file) => file.uri),
    [uriOf("A.md"), uriOf("B.md")],
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /not checked in 1 file .*D\.md/);
  await root.dispose();
});

test("the prompt skipped for want of changes still names the notes it could not read", async (t) => {
  const { root, fake, host, index } = await start(
    {},
    { "D.md": "Unindexed [[Old]]" },
  );
  index.setMetadata("D.md", undefined);
  const errors: string[] = [];
  host.dialogs.error = (message) => {
    errors.push(message);
  };
  let now = 0;
  t.mock.method(Date, "now", () => (now += 60_000));
  fake.answerWith("Update Links");
  // Nothing indexed links to C.md, and D.md was not read in time.
  const edits = await fake.rename([
    { oldUri: uriOf("C.md"), newUri: uriOf("Topic/C.md") },
  ]);
  assert.deepEqual(fake.prompts, []);
  assert.deepEqual(edits, []);
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /D\.md/);
  await root.dispose();
});

test("the count and the rewrite share one settle and one read of each unparsed note", async (t) => {
  const { root, fake, host, index, vaults } = await start(
    {},
    { "D.md": "Unindexed [[Old]]" },
  );
  index.setMetadata("D.md", undefined);
  const located = await vaults.locate(uriOf("D.md"));
  let settles = 0;
  located!.vault.settled = async () => {
    settles += 1;
  };
  const reads: string[] = [];
  const read = vaults.text;
  vaults.text = async (uri) => {
    reads.push(uri);
    return read(uri);
  };
  let now = 0;
  t.mock.method(Date, "now", () => now);
  host.dialogs.ask = async () => {
    // The user answers after the scan's whole budget has passed.
    now += 60_000;
    return "Update Links";
  };
  const edits = await fake.rename(rename);
  assert.equal(settles, 1);
  assert.equal(reads.filter((uri) => uri === uriOf("D.md")).length, 1);
  assert.deepEqual(
    edits.map((file) => file.uri),
    [uriOf("A.md"), uriOf("B.md"), uriOf("D.md")],
  );
  await root.dispose();
});

test("canvases are read within the scan's time like unparsed notes", async (t) => {
  const canvas = JSON.stringify({
    nodes: [{ id: "1", type: "file", file: "Topic/Old.md" }],
  });
  const { root, fake, host } = await start(
    { "linkUpdates.mode": "always" },
    { "Board.canvas": canvas },
  );
  const errors: string[] = [];
  host.dialogs.error = (message) => {
    errors.push(message);
  };
  let now = 0;
  t.mock.method(Date, "now", () => (now += 60_000));
  const edits = await fake.rename(rename);
  assert.deepEqual(
    edits.map((file) => file.uri),
    [uriOf("A.md"), uriOf("B.md")],
  );
  assert.match(errors[0] ?? "", /Board\.canvas/);
  await root.dispose();
});

test("each file's edits carry the text they were computed from", async () => {
  const { root, fake } = await start({ "linkUpdates.mode": "always" });
  const edits = await fake.rename(rename);
  assert.equal(
    edits.find((file) => file.uri === uriOf("B.md"))?.source,
    "Embed ![[Old]]",
  );
  await root.dispose();
});

test("a moved note's property links are rewritten only when they would name another file, whether or not the index parsed it", async () => {
  const note = [
    "---",
    'up: "[[./Topic/Old#Part|alias]]"',
    'see: "[[Topic/Old]]"',
    "---",
    "Body [[Old]].",
  ].join("\n");
  for (const isParsed of [true, false]) {
    const { root, fake, index } = await start({}, { "D.md": note });
    if (!isParsed) {
      index.setMetadata("D.md", undefined);
    }
    fake.answerWith("Update Links");
    const edits = await fake.rename([
      { oldUri: uriOf("D.md"), newUri: uriOf("Sub/D.md") },
    ]);
    assert.deepEqual(fake.prompts, ["Update links in 1 file?"], `${isParsed}`);
    assert.deepEqual(
      edits.map((file) => [
        file.uri,
        file.edits.map((edit) => [edit.start.line, edit.text]),
      ]),
      [[uriOf("D.md"), [[1, "[[Old#Part|alias]]"]]]],
      `${isParsed}`,
    );
    await root.dispose();
  }
});

for (const changed of [false, true]) {
  test(`rename shares one resolver across parsed and unparsed notes, file list changed: ${changed}`, async (t) => {
    const { root, host, index, fake } = await start(
      {},
      { "old/D.md": "[x](./X.md)", "old/E.md": "[x](./X.md)", "old/X.md": "" },
    );
    t.after(() => root.dispose());
    index.setMetadata("old/E.md", undefined);
    const resolver = t.mock.method(index, "resolverFor");
    host.dialogs.ask = async () => {
      if (changed) {
        index.upsertFile({
          path: "new/X.md",
          uri: uriOf("new/X.md"),
          mtime: 1,
          size: 1,
        });
      }
      return "Update Links";
    };
    const edits = await fake.rename(
      ["D.md", "E.md"].map((name) => ({
        oldUri: uriOf("old/" + name),
        newUri: uriOf("new/" + name),
      })),
    );
    assert.equal(resolver.mock.callCount(), changed ? 2 : 1);
    assert.deepEqual(
      edits.map((file) => file.edits[0]?.text),
      Array(2).fill(changed ? "[x](old/X.md)" : "[x](X.md)"),
    );
  });
}

test("a link to another note that the renamed file would now catch is lengthened to keep its note", async () => {
  const canvas = JSON.stringify({
    nodes: [{ id: "1", type: "text", text: "[[Plan]]" }],
  });
  const { root, fake } = await start(
    {},
    {
      "Plans/Plan.md": "",
      "Draft.md": "",
      "Notes/Ref.md": "[[Plan]] and [[Draft]]",
      // Neither links to the renamed note, so no backlink names them.
      "Notes/Other.md":
        '---\nup: "[[Plan]]"\n---\r\n> - [[Plan#Part|计划]] ![[plan]] [p](../Plans/Plan.md) [[Plans/Plan]]',
      "Board.canvas": canvas,
    },
  );
  fake.answerWith("Update Links");
  const edits = await fake.rename([
    { oldUri: uriOf("Draft.md"), newUri: uriOf("Plan.md") },
  ]);
  assert.deepEqual(fake.prompts, ["Update links in 3 files?"]);
  assert.deepEqual(
    edits
      .filter((file) => file.uri !== uriOf("Board.canvas"))
      .map((file) => [file.uri, file.edits.map((edit) => edit.text)]),
    [
      [uriOf("Notes/Ref.md"), ["[[Plans/Plan]]", "[[Plan]]"]],
      [
        uriOf("Notes/Other.md"),
        ["[[Plans/Plan#Part|计划]]", "![[Plans/Plan]]", "[[Plans/Plan]]"],
      ],
    ],
  );
  const board = edits.find((file) => file.uri === uriOf("Board.canvas"));
  assert.match(board!.edits[0]!.text, /"\[\[Plans\/Plan\]\]"/);
  await root.dispose();
});

test("a link to a folder note that the renamed file would now catch is lengthened", async () => {
  const { root, fake, index } = await start(
    { "linkUpdates.mode": "always" },
    { "Projects/_index.md": "", "N.md": "[[Projects]]", "Draft.md": "" },
  );
  index.configure({ folderNote: "_index.md", linkFormat: "shortest" });
  const edits = await fake.rename([
    { oldUri: uriOf("Draft.md"), newUri: uriOf("x/Projects.md") },
  ]);
  assert.deepEqual(
    edits.map((file) => [file.uri, file.edits.map((edit) => edit.text)]),
    [[uriOf("N.md"), ["[[_index]]"]]],
  );
  await root.dispose();
});

test("a closed note whose links keep their text is not read", async (t) => {
  const { root, fake, vaults } = await start(
    { "linkUpdates.mode": "always" },
    {
      "README.md": "",
      "Draft/Note.md": "",
      // Re-checked for the new name, but the root README still wins.
      "Mention.md": "[[README]]",
      "Link.md": "[[Note]]",
    },
  );
  t.after(() => root.dispose());
  const reads: string[] = [];
  const read = vaults.text;
  vaults.text = async (uri) => {
    reads.push(uri);
    return read(uri);
  };
  const edits = await fake.rename([
    { oldUri: uriOf("Draft/Note.md"), newUri: uriOf("Sub/README.md") },
  ]);
  assert.deepEqual(
    edits.map((file) => file.uri),
    [uriOf("Link.md")],
  );
  assert.deepEqual(reads, [uriOf("Link.md")]);
});

// YAML writes a quote inside a quoted value with an escape, so the index's
// text of such a property link is not the text the rewrite works on.
for (const up of [
  String.raw`"[t](Old.md \"Title\")"`,
  String.raw`"[t](Old.md \"it's\")"`,
  `'[t](Old.md ''Title'')'`,
  `'[t](Old.md "it''s")'`,
]) {
  test(`a closed note's property link with an escaped title is rewritten: ${up}`, async () => {
    for (const mode of ["always", "prompt"]) {
      const { root, fake } = await start(
        { "linkUpdates.mode": mode },
        { "D.md": `---\nup: ${up}\n---\n` },
      );
      fake.answerWith("Update Links");
      const edits = await fake.rename(rename);
      assert.deepEqual(
        edits
          .filter((file) => file.uri === uriOf("D.md"))
          .flatMap((file) => file.edits.map((edit) => edit.text)),
        [up.slice(1, -1).replace("Old.md", "New.md")],
        mode,
      );
      assert.deepEqual(
        fake.prompts,
        mode === "prompt" ? ["Update links in 3 files?"] : [],
      );
      await root.dispose();
    }
  });
}

test("a property link with an escaped name that keeps its text is not counted", async () => {
  const { root, fake } = await start(
    {},
    { "Draft/Bob's.md": "", "D.md": "---\nup: '[[Bob''s]]'\n---\n" },
  );
  const edits = await fake.rename([
    { oldUri: uriOf("Draft/Bob's.md"), newUri: uriOf("Sub/Bob's.md") },
  ]);
  assert.deepEqual(edits, []);
  assert.deepEqual(fake.prompts, []);
  await root.dispose();
});

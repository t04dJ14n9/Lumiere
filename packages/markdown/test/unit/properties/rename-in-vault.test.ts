import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { renamePropertyInVault } from "../../../src/plugins/properties/rename-in-vault";
import { VaultPropertyTypes } from "../../../src/plugins/properties/vault-types";
import { PropertyTypeStore } from "../../../src/plugins/properties/type-store";
import type { HostDocument, TextEdit } from "../../../src/shared/host";
import { memoryVaults, ROOT, uriOf } from "../views/fakes";

interface FakeDocument extends HostDocument {
  text: string;
  dirty: boolean;
  saved: number;
}

/** Documents over note texts, applying edits in LF coordinates as VS Code's adapter does. */
function documents(
  texts: Record<string, string>,
  options: {
    failApply?: string[];
    failSave?: string[];
    dirty?: string[];
    /** Text typed at the end of these notes while the edit is applied. */
    typeDuringApply?: string[];
  } = {},
) {
  const open = new Map<string, FakeDocument>();
  const documentFor = (uri: string): FakeDocument => {
    let document = open.get(uri);
    if (!document) {
      const path = decodeURI(uri.slice(ROOT.length + 1));
      const text = texts[path] ?? "";
      document = {
        id: uri,
        uri,
        version: 1,
        isUntitled: false,
        eol: text.includes("\r\n") ? "\r\n" : "\n",
        text,
        dirty: options.dirty?.includes(path) ?? false,
        saved: 0,
        get isDirty() {
          return this.dirty;
        },
        getText() {
          return this.text;
        },
        async save() {
          if (options.failSave?.includes(path)) {
            return false;
          }
          this.saved++;
          this.dirty = false;
          return true;
        },
      };
      open.set(uri, document);
    }
    return document;
  };
  return {
    open,
    hostDocuments: {
      open: async (uri: string) => documentFor(uri),
      apply: async (document: HostDocument, edits: readonly TextEdit[]) => {
        const fake = document as FakeDocument;
        if (options.failApply?.some((path) => fake.uri === uriOf(path))) {
          return false;
        }
        const eol = fake.eol;
        let text = fake.text.replaceAll("\r\n", "\n");
        for (const edit of [...edits].sort((a, b) => b.from - a.from)) {
          text = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
        }
        fake.text = eol === "\r\n" ? text.replaceAll("\n", "\r\n") : text;
        fake.dirty = true;
        if (options.typeDuringApply?.some((path) => fake.uri === uriOf(path))) {
          fake.text += "typed";
        }
        return true;
      },
    },
  };
}

function dialogs(newName: string | undefined, confirm = true) {
  const shown = {
    validate: undefined as ((value: string) => string | undefined) | undefined,
    asked: [] as string[],
    informed: [] as string[],
    errors: [] as string[],
  };
  return {
    shown,
    dialogs: {
      input: async (options: {
        validate(value: string): string | undefined;
      }) => {
        shown.validate = options.validate;
        return newName;
      },
      ask: async (message: string) => {
        shown.asked.push(message);
        return confirm ? "Rename" : undefined;
      },
      inform: (message: string) => void shown.informed.push(message),
      error: (message: string) => void shown.errors.push(message),
    },
  };
}

function memoryTypes() {
  const values = new Map<string, unknown>();
  const store = new PropertyTypeStore({
    get: <T>(key: string, fallback: T): T =>
      values.has(key) ? (values.get(key) as T) : fallback,
    update: async (key, value) => {
      values.set(key, value);
    },
  });
  return { store, types: new VaultPropertyTypes(ROOT, store, undefined) };
}

async function rename(
  notes: Record<string, string>,
  options: {
    name?: string;
    key?: string;
    newName?: string;
    documents?: Parameters<typeof documents>[1];
    types?: ReturnType<typeof memoryTypes>;
    excluded?: string[];
    settled?: () => Promise<void>;
    /** The notes' texts when the rename reads them, where they differ from the index's. */
    live?: Record<string, string>;
  } = {},
) {
  const { vaults, index } = memoryVaults(notes);
  for (const path of options.excluded ?? []) {
    index.upsertFile({ ...index.file(path)!, excluded: true });
  }
  const vault = vaults.all()[0]!;
  const settled = options.settled;
  const target = settled ? { ...vault, settled } : vault;
  const docs = documents({ ...notes, ...options.live }, options.documents);
  const prompts = dialogs(options.newName ?? "state");
  const types = options.types ?? memoryTypes();
  await renamePropertyInVault(
    {
      dialogs: prompts.dialogs,
      hostDocuments: docs.hostDocuments,
      moveType: (_root, from, to) => types.types.move(from, to),
    },
    target,
    { key: options.key ?? "status", name: options.name ?? "status" },
  );
  const text = (path: string) =>
    docs.open.get(uriOf(path))?.text ?? notes[path];
  return { ...prompts.shown, text, docs, types, index };
}

test("every note is renamed as it spells the property, keeping values and other YAML, and clean notes are saved", async () => {
  const { text, docs, asked, informed, errors } = await rename({
    "A.md": "---\nstatus: done # why\nother:  [a, b]\n---\nbody status:",
    "B.md": "---\nStatus:\n  - x\n---\n",
    "C.md": "---\nunrelated: 1\n---\n",
  });
  assert.deepEqual(asked, ["Rename the property status to state in 2 notes?"]);
  assert.equal(
    text("A.md"),
    "---\nstate: done # why\nother:  [a, b]\n---\nbody status:",
  );
  assert.equal(text("B.md"), "---\nstate:\n  - x\n---\n");
  assert.equal(docs.open.has(uriOf("C.md")), false);
  assert.equal(docs.open.get(uriOf("A.md"))!.saved, 1);
  assert.deepEqual(informed, [
    "Renamed the property status to state in 2 notes.",
  ]);
  assert.deepEqual(errors, []);
});

test("nothing is written when the reader dismisses the name or the confirmation", async () => {
  const { vaults } = memoryVaults({ "A.md": "---\nstatus: 1\n---\n" });
  for (const [newName, confirm] of [
    [undefined, true],
    ["state", false],
  ] as const) {
    const docs = documents({ "A.md": "---\nstatus: 1\n---\n" });
    const prompts = dialogs(newName, confirm);
    await renamePropertyInVault(
      {
        dialogs: prompts.dialogs,
        hostDocuments: docs.hostDocuments,
        moveType: async () => {},
      },
      vaults.all()[0]!,
      { key: "status", name: "status" },
    );
    assert.equal(docs.open.size, 0);
  }
});

test("the rename waits for indexing, then works on the notes it previewed", async () => {
  const notes = { "A.md": "---\nstatus: 1\n---\n" };
  let isSettled = false;
  const { asked, text } = await rename(notes, {
    settled: async () => {
      isSettled = true;
    },
  });
  assert.equal(isSettled, true);
  assert.deepEqual(asked, ["Rename the property status to state in 1 note?"]);
  assert.equal(text("A.md"), "---\nstate: 1\n---\n");
});

test("notes that cannot be renamed safely are left alone and listed by reason", async () => {
  const notes = {
    "Clash.md": "---\nstatus: 1\nState: 2\n---\n",
    "Twice.md": "---\nstatus: 1\nStatus: 2\n---\n",
    "Fine.md": "---\nstatus: 1\n---\n",
  };
  const { text, errors } = await rename(notes);
  assert.equal(text("Clash.md"), notes["Clash.md"]);
  assert.equal(text("Twice.md"), notes["Twice.md"]);
  assert.equal(text("Fine.md"), "---\nstate: 1\n---\n");
  assert.deepEqual(errors, [
    "Skipped Clash.md: they already have a property state.",
    "Skipped Twice.md: they have status more than once, in different letter case.",
  ]);
});

test("a note whose properties the index could not read is checked too, and listed when still invalid", async () => {
  const { text, errors, asked } = await rename({
    "A.md": "---\nstatus: 1\n---\n",
    "Broken.md": "---\nstatus: [1\n---\n",
  });
  assert.deepEqual(asked, ["Rename the property status to state in 1 note?"]);
  assert.equal(text("Broken.md"), "---\nstatus: [1\n---\n");
  assert.deepEqual(errors, [
    "Skipped Broken.md: their properties are not valid YAML.",
  ]);
});

test("a failed edit and a failed save are reported apart, and a note with unsaved changes is not saved", async () => {
  const { errors, informed, docs } = await rename(
    {
      "Fails.md": "---\nstatus: 1\n---\n",
      "NoSave.md": "---\nstatus: 1\n---\n",
      "Dirty.md": "---\nstatus: 1\n---\n",
    },
    {
      documents: {
        failApply: ["Fails.md"],
        failSave: ["NoSave.md"],
        dirty: ["Dirty.md"],
      },
    },
  );
  assert.deepEqual(informed, [
    "Renamed the property status to state in 2 notes.",
  ]);
  assert.deepEqual(errors, [
    "Could not rename the property in Fails.md; they are unchanged.",
    "Renamed the property in NoSave.md, but could not save them.",
  ]);
  const dirty = docs.open.get(uriOf("Dirty.md"))!;
  assert.equal(dirty.saved, 0);
  assert.equal(dirty.text, "---\nstate: 1\n---\n");
});

test("a CRLF note is edited at offsets of its LF text and keeps its line ends", async () => {
  const { text } = await rename({
    "Windows.md": "---\r\nfirst: 1\r\nStatus: done\r\n---\r\nbody\r\n",
  });
  assert.equal(
    text("Windows.md"),
    "---\r\nfirst: 1\r\nstate: done\r\n---\r\nbody\r\n",
  );
});

test("the old name's type moves to the new name once no note keeps the old name", async () => {
  const types = memoryTypes();
  await types.types.set("status", "list");
  await rename({ "A.md": "---\nstatus: [a]\n---\n" }, { types });
  assert.deepEqual(await types.types.read(), { state: "list" });
});

test("the type stays while any note keeps the old name: skipped, failed, excluded or unread", async () => {
  const cases: [Record<string, string>, Parameters<typeof rename>[1]][] = [
    [
      {
        "A.md": "---\nstatus: 1\n---\n",
        "B.md": "---\nstatus: 1\nstate: 2\n---\n",
      },
      {},
    ],
    [
      { "A.md": "---\nstatus: 1\n---\n", "B.md": "---\nstatus: 1\n---\n" },
      { documents: { failApply: ["B.md"] } },
    ],
    [
      { "A.md": "---\nstatus: 1\n---\n", "Hidden.md": "---\nstatus: 1\n---\n" },
      { excluded: ["Hidden.md"] },
    ],
    [
      {
        "A.md": "---\nstatus: 1\n---\n",
        "Broken.md": "---\nstatus: [1\n---\n",
      },
      {},
    ],
  ];
  for (const [notes, options] of cases) {
    const types = memoryTypes();
    await types.types.set("status", "number");
    await rename(notes, { ...options, types });
    assert.deepEqual(
      await types.types.read(),
      { status: "number" },
      Object.keys(notes).join(),
    );
  }
});

test("a type already chosen for the new name is kept, and a case-only rename keeps its type", async () => {
  const types = memoryTypes();
  await types.types.set("status", "number");
  await types.types.set("state", "date");
  await rename({ "A.md": "---\nstatus: 1\n---\n" }, { types });
  assert.deepEqual(await types.types.read(), { state: "date" });

  const caseOnly = memoryTypes();
  await caseOnly.types.set("status", "number");
  const { text } = await rename(
    { "A.md": "---\nStatus: 1\n---\n" },
    { types: caseOnly, name: "Status", newName: "status" },
  );
  assert.equal(text("A.md"), "---\nstatus: 1\n---\n");
  assert.deepEqual(await caseOnly.types.read(), { status: "number" });
});

test("a note that changed after the preview is read again and reported when it lost the property", async () => {
  const notes = { "A.md": "---\nstatus: 1\n---\n" };
  const { vaults, index } = memoryVaults(notes);
  const docs = documents({ "A.md": "---\nother: 1\n---\n" });
  const prompts = dialogs("state");
  index.setMetadata("A.md", metadata(notes["A.md"]));
  await renamePropertyInVault(
    {
      dialogs: prompts.dialogs,
      hostDocuments: docs.hostDocuments,
      moveType: async () => {},
    },
    vaults.all()[0]!,
    { key: "status", name: "status" },
  );
  assert.equal(docs.open.get(uriOf("A.md"))!.text, "---\nother: 1\n---\n");
  assert.deepEqual(prompts.shown.errors, [
    "Skipped A.md: they no longer have the property status.",
  ]);
});

test("a note whose properties were unreadable when confirmed is not renamed, even if it has the name now", async () => {
  const { text, errors, asked } = await rename(
    { "A.md": "---\nstatus: 1\n---\n", "Broken.md": "---\nstatus: [1\n---\n" },
    { live: { "Broken.md": "---\nstatus: [1]\n---\n" } },
  );
  assert.deepEqual(asked, ["Rename the property status to state in 1 note?"]);
  assert.equal(text("Broken.md"), "---\nstatus: [1]\n---\n");
  assert.deepEqual(errors, [
    "Skipped Broken.md: they have status, but their properties could not be read when you confirmed.",
  ]);
});

test("a clean note someone typed in while the edit applied is left unsaved with their typing", async () => {
  const { docs, errors } = await rename(
    { "A.md": "---\nstatus: 1\n---\n" },
    { documents: { typeDuringApply: ["A.md"] } },
  );
  const document = docs.open.get(uriOf("A.md"))!;
  assert.equal(document.text, "---\nstate: 1\n---\ntyped");
  assert.equal(document.saved, 0);
  assert.deepEqual(errors, []);
});

test("a failed save keeps the old name's type, since the file still has the old name", async () => {
  const types = memoryTypes();
  await types.types.set("status", "number");
  await rename(
    { "A.md": "---\nstatus: 1\n---\n" },
    { types, documents: { failSave: ["A.md"] } },
  );
  assert.deepEqual(await types.types.read(), { status: "number" });
});

test("the shown name is accepted as the new one when notes spell the property differently", async () => {
  const mixed = await rename(
    {
      "A.md": "---\nStatus: 1\n---\n",
      "B.md": "---\nStatus: 1\n---\n",
      "C.md": "---\nstatus: 1\n---\n",
    },
    { name: "Status", newName: "Status" },
  );
  assert.equal(mixed.validate!("Status"), undefined);
  assert.equal(mixed.text("C.md"), "---\nStatus: 1\n---\n");
  assert.equal(mixed.text("A.md"), "---\nStatus: 1\n---\n");
  assert.deepEqual(mixed.informed, [
    "Renamed the property Status to Status in 1 note.",
  ]);

  const single = await rename({ "A.md": "---\nstatus: 1\n---\n" });
  assert.equal(single.validate!("status"), "Enter a different name.");
});

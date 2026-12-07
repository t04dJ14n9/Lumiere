import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import type {
  HostDocument,
  LumiereWebviewView,
  SourceEdit,
} from "../../../src/shared/host";
import { Endpoint, type Transport } from "../../../src/shared/rpc/endpoint";
import { provideHostServices } from "../../../src/shared/host";
import { SourceCoordinates } from "../../../src/shared/document/coordinates";
import { FilePropertiesPage } from "../../../src/plugins/properties/file-page";
import {
  headerReach,
  spareHeader,
} from "../../../src/plugins/properties/file-edits";
import {
  FILE_PROPERTIES_VIEW,
  filePropertiesViewHost,
} from "../../../src/plugins/properties/file-view";
import {
  protocol,
  wireOperation,
} from "../../../src/plugins/properties/file-protocol";
import { fakeHost, fakeDocument } from "../../support/vscode-fake";
import { fakeViews, memoryVaults, uriOf, wait } from "../views/fakes";

const clock = {
  after(ms: number, callback: () => void) {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
};

/** Notes VS Code holds open, editable as `hostDocuments` edits them. */
function fakeDocuments(texts: Record<string, string>) {
  const changes = new Set<
    (document: HostDocument, edits?: readonly SourceEdit[]) => void
  >();
  const willSave = new Set<(document: HostDocument) => Promise<void>>();
  const saved: string[] = [];
  const documentOf = (uri: string): HostDocument => {
    const document: HostDocument = fakeDocument({
      id: uri,
      uri,
      getText: () => texts[uri]!,
      save: async () => {
        await Promise.all([...willSave].map((listener) => listener(document)));
        saved.push(uri);
        return true;
      },
    });
    return document;
  };
  const type = (uri: string, edit: SourceEdit) => {
    const text = texts[uri]!;
    texts[uri] = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
    changes.forEach((listener) => listener(documentOf(uri), [edit]));
  };
  return {
    saved,
    type,
    /** Save from anywhere: a text tab's Ctrl+S, say. */
    save: (uri: string) => documentOf(uri).save(),
    hostDocuments: {
      text: (uri: string) => texts[uri],
      open: async (uri: string) => documentOf(uri),
      apply: async (target: HostDocument, edits: readonly SourceEdit[]) => {
        // As VS Code's adapter: offsets count LF line ends.
        const coordinates = new SourceCoordinates(texts[target.uri]!);
        for (const edit of edits) {
          type(target.uri, {
            from: coordinates.toSource(edit.from),
            to: coordinates.toSource(edit.to),
            insert: edit.insert,
          });
        }
        return true;
      },
      onChange: (listener: Parameters<typeof changes.add>[0]) => {
        changes.add(listener);
        return () => {
          changes.delete(listener);
        };
      },
      onWillSave: (listener: (document: HostDocument) => Promise<void>) => {
        willSave.add(listener);
        return () => {
          willSave.delete(listener);
        };
      },
    },
  };
}

/** A shown view whose page is an Endpoint the test speaks for. */
function shownView() {
  const toHost = new Set<(message: unknown) => void>();
  const toPage = new Set<(message: unknown) => void>();
  const posted: unknown[] = [];
  const view: LumiereWebviewView = {
    visible: true,
    onDidChangeVisibility: () => () => {},
    onPageReady: () => () => {},
    onDispose: () => () => {},
    webview: {
      cspSource: "test:",
      asset: (relative) => relative,
      setHTML() {},
      post: (message) => {
        posted.push(message);
        toPage.forEach((listener) => listener(message));
      },
      onMessage: (listener) => {
        toHost.add(listener);
        return () => {
          toHost.delete(listener);
        };
      },
    },
  };
  const transport: Transport = {
    send: (message) => toHost.forEach((listener) => listener(message)),
    listen: (receive) => {
      toPage.add(receive);
      return () => {
        toPage.delete(receive);
      };
    },
  };
  const page = new Endpoint(transport, clock, undefined, { session: "page" });
  return { view, page, posted };
}

const A = uriOf("A.md");
const B = uriOf("B.md");

function setup(texts: Record<string, string>) {
  const documents = fakeDocuments(texts);
  const views = fakeViews();
  const { vaults } = memoryVaults({ "A.md": texts[A] ?? "", "B.md": "" });
  const host = fakeHost({
    activeEditor: views.activeEditor,
    hostDocuments: documents.hostDocuments,
  });
  const { view, page, posted } = shownView();
  const filePage = new FilePropertiesPage(
    {
      activeEditor: host.activeEditor,
      hostDocuments: host.hostDocuments,
      hostCommands: host.hostCommands,
      clipboard: host.clipboard,
      navigation: host.navigation,
      storage: host.storage,
      vaults,
      logger: createRoot().logger,
    },
    view,
  );
  return { documents, views, page, posted, filePage, texts, vaults };
}

const edit = (token: number, expected: string, key: string, value: string) => ({
  token,
  expected,
  operation: wireOperation({ type: "set", key, value }),
  displayed: [],
});

test("ready shows the note in front, by its frontmatter alone", async () => {
  const { views, page } = setup({ [A]: "---\ntitle: a\n---\nbody\n" });
  views.setActive(A);
  const ready = await page.call(protocol, "ready", {});
  assert.equal(ready.target?.header, "---\ntitle: a\n---\n");
  assert.equal(ready.target?.name, "A.md");
});

test("an edit applies when the frontmatter still reads what the page showed; a stale one is refused and changes nothing", async () => {
  const { views, page, texts } = setup({ [A]: "---\ntitle: a\n---\nbody\n" });
  views.setActive(A);
  const { target } = await page.call(protocol, "ready", {});
  const applied = await page.call(
    protocol,
    "edit",
    edit(target!.token, target!.header, "title", "b"),
  );
  assert.deepEqual(applied, {
    applied: true,
    header: "---\ntitle: b\n---\n",
  });
  const refused = await page.call(
    protocol,
    "edit",
    edit(target!.token, target!.header, "title", "c"),
  );
  assert.equal(refused.applied, false);
  assert.equal(refused.header, "---\ntitle: b\n---\n");
  assert.equal(texts[A], "---\ntitle: b\n---\nbody\n");
});

test("CRLF notes take LF edits and keep their line ends", async () => {
  const { views, page, texts } = setup({
    [A]: "---\r\ntitle: a\r\n---\r\nbody\r\n",
  });
  views.setActive(A);
  const { target } = await page.call(protocol, "ready", {});
  assert.equal(target!.header, "---\ntitle: a\n---\n");
  const result = await page.call(
    protocol,
    "edit",
    edit(target!.token, target!.header, "title", "b"),
  );
  assert.equal(result.applied, true);
  assert.equal(texts[A], "---\r\ntitle: b\r\n---\r\nbody\r\n");
});

test("typing in the body sends nothing; a frontmatter change from elsewhere is sent once", async () => {
  const { views, page, posted, documents, texts } = setup({
    [A]: "---\ntitle: a\n---\nbody\n",
  });
  views.setActive(A);
  await page.call(protocol, "ready", {});
  const before = posted.length;
  documents.type(A, {
    from: texts[A]!.length,
    to: texts[A]!.length,
    insert: "more",
  });
  await wait();
  assert.equal(posted.length, before);
  const headers: string[] = [];
  page.on(protocol, "header", ({ header }) => {
    headers.push(header);
  });
  documents.type(A, { from: 11, to: 12, insert: "z" });
  await wait();
  assert.deepEqual(headers, ["---\ntitle: z\n---\n"]);
});

test("the view's own edit is not sent back as a change", async () => {
  const { views, page } = setup({ [A]: "---\ntitle: a\n---\n" });
  views.setActive(A);
  const { target } = await page.call(protocol, "ready", {});
  const headers: string[] = [];
  page.on(protocol, "header", ({ header }) => {
    headers.push(header);
  });
  await page.call(
    protocol,
    "edit",
    edit(target!.token, target!.header, "title", "b"),
  );
  await wait();
  assert.deepEqual(headers, []);
});

test("after a tab switch, an edit made for the note that left still lands on it, never on the new one", async () => {
  const { views, page, texts } = setup({
    [A]: "---\ntitle: a\n---\n",
    [B]: "---\ntitle: other\n---\n",
  });
  views.setActive(A);
  const { target } = await page.call(protocol, "ready", {});
  const targets: unknown[] = [];
  page.on(protocol, "target", (message) => {
    targets.push(message.target?.name);
  });
  views.setActive(B);
  await wait();
  assert.deepEqual(targets, ["B.md"]);
  const result = await page.call(
    protocol,
    "edit",
    edit(target!.token, target!.header, "title", "draft"),
  );
  assert.equal(result.applied, true);
  assert.equal(texts[A], "---\ntitle: draft\n---\n");
  assert.equal(texts[B], "---\ntitle: other\n---\n");
});

test("a token the host never issued writes nothing", async () => {
  const { page, texts } = setup({ [A]: "---\ntitle: a\n---\n" });
  await page.call(protocol, "ready", {});
  const result = await page.call(
    protocol,
    "edit",
    edit(99, "---\ntitle: a\n---\n", "title", "b"),
  );
  assert.equal(result.applied, false);
  assert.equal(texts[A], "---\ntitle: a\n---\n");
});

test("a save from anywhere first has the page commit its drafts, and their edits land before it", async () => {
  const { views, page, documents, texts } = setup({
    [A]: "---\ntitle: a\n---\n",
  });
  views.setActive(A);
  const { target } = await page.call(protocol, "ready", {});
  page.handle(protocol, "flush", async () => {
    // The page's focused draft commits as one edit, acknowledged before it answers.
    await page.call(
      protocol,
      "edit",
      edit(target!.token, target!.header, "title", "typed"),
    );
    return true;
  });
  await documents.save(A);
  assert.deepEqual(documents.saved, [A]);
  assert.equal(texts[A], "---\ntitle: typed\n---\n");
});

test("the page's own save does not ask it to flush again", async () => {
  const { views, page, documents } = setup({ [A]: "---\ntitle: a\n---\n" });
  views.setActive(A);
  const { target } = await page.call(protocol, "ready", {});
  let flushes = 0;
  page.handle(protocol, "flush", () => {
    flushes++;
    return true;
  });
  assert.equal(
    await page.call(protocol, "action", {
      token: target!.token,
      action: "save",
    }),
    true,
  );
  assert.equal(flushes, 0);
  assert.deepEqual(documents.saved, [A]);
});

test("registering the view reads nothing and opens no page until VS Code shows it", async () => {
  const views = fakeViews();
  const reads: string[] = [];
  const root = createRoot();
  provideHostServices(
    root,
    fakeHost({
      views: views.views,
      activeEditor: views.activeEditor,
      hostDocuments: {
        text: (uri) => {
          reads.push(uri);
          return undefined;
        },
        open: async (uri) => {
          reads.push(uri);
          return fakeDocument({ uri });
        },
      },
    }),
  );
  root.provide("vaults", memoryVaults({}).vaults);
  root.plugin(filePropertiesViewHost);
  await root.settled();
  views.setActive(A);
  assert.ok(views.webviewViews.get(FILE_PROPERTIES_VIEW)?.registered);
  assert.deepEqual(reads, []);
  await root.dispose();
});

test("a slow read of a note that has left the front never takes the view from the note in front", async () => {
  const { views, page, vaults } = setup({
    [A]: "---\ntitle: a\n---\n",
    [B]: "---\ntitle: b\n---\n",
  });
  views.setActive(A);
  await page.call(protocol, "ready", {});
  const targets: unknown[] = [];
  page.on(protocol, "target", (message) => {
    targets.push(message.target?.name);
  });
  const forDocument = vaults.forDocument.bind(vaults);
  let release = () => {};
  vaults.forDocument = (uri) =>
    uri === B
      ? new Promise((resolve) => {
          release = () => resolve(forDocument(uri));
        })
      : forDocument(uri);
  views.setActive(B);
  await wait();
  views.setActive(A);
  await wait();
  release();
  await wait();
  assert.deepEqual(targets, []);
});

test("text typed right after a closing fence at the very end is a frontmatter change", () => {
  const source = "---\ntitle: a\n---";
  const reach = headerReach(source);
  assert.equal(
    spareHeader(
      [{ from: source.length, to: source.length, insert: "x" }],
      reach,
    ),
    false,
  );
  const ended = `${source}\n`;
  assert.equal(
    spareHeader(
      [{ from: ended.length, to: ended.length, insert: "x" }],
      headerReach(ended),
    ),
    true,
  );
});

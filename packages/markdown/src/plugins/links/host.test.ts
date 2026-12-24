import { provideHostServices } from "../../shared/host";
import { fakeHost } from "../../../test/support/vscode-fake";
import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { Endpoint } from "../../shared/rpc/endpoint";
import type { Navigation, PanelShell } from "../../shared/host";
import type { VaultFile, VaultIndex } from "../vault/api";
import { linksHost } from "./host";
import { protocol } from "./protocol";

/** The one intent these navigations begin, as `open` then receives it. */
const intent = {
  requestId: 0,
  token: { cancelled: false, onCancel: () => () => {}, cancel() {} },
};

test("links host owns handlers, fixes source identity, confirms schemes and routes side and tab opens", async () => {
  let a: (value: unknown) => void = () => {};
  let b: (value: unknown) => void = () => {};
  const host = new Endpoint(
    {
      send: (value) => b(value),
      listen(fn) {
        a = fn;
        return () => {};
      },
    },
    {
      after() {
        return () => {};
      },
    },
  );
  const client = new Endpoint(
    {
      send: (value) => a(value),
      listen(fn) {
        b = fn;
        return () => {};
      },
    },
    {
      after() {
        return () => {};
      },
    },
  );
  const root = createRoot();
  const opens: unknown[] = [];
  const confirms: string[] = [];
  const navigation: Navigation = {
    scheme: "vscode",
    begin: () => intent,
    registerReveal: () => () => {},
    registerNativeLinks: () => () => {},
    external: async (href) => {
      opens.push(href);
      return true;
    },
    confirm: async (message) => {
      confirms.push(message);
      return false;
    },
    resolve: async (request) => {
      opens.push(request);
      return "file:///vault/New.md";
    },
    open: async (...args) => {
      opens.push(args);
    },
  };
  root.provide("resources", {
    async load() {
      throw new Error("unused");
    },
  });
  root.provide("rpc", host);
  provideHostServices(root, fakeHost({ navigation }));
  root.provide("vault", {
    root: "file:///vault",
    resolveLink: () => undefined,
    unresolvedLinks: () => new Map(),
    onDidResolve: () => () => {},
  } as unknown as VaultIndex);
  const panel = {
    document: { uri: "file:///vault/Note.md" },
    active: () => true,
  } as PanelShell;
  const enable = () => root.plugin(linksHost, { panel });
  let fiber = enable();
  await root.settled();
  assert.equal(fiber.state, "active");
  await client.call(protocol, "open", {
    href: "https://example.com",
    wiki: false,
    side: false,
  });
  assert.equal(opens[0], "https://example.com");
  assert.equal(
    await client.call(protocol, "open", {
      href: "zotero://select",
      wiki: false,
      side: false,
    }),
    false,
  );
  assert.equal(confirms.length, 1);
  await assert.rejects(
    client.call(protocol, "open", {
      href: "command:evil",
      wiki: false,
      side: false,
    }),
  );
  await client.call(protocol, "open", {
    href: "New#Heading",
    wiki: true,
    side: true,
  });
  assert.deepEqual(opens.at(-1), [
    "file:///vault",
    "file:///vault/New.md",
    "Heading",
    "side",
    undefined,
    intent,
    { preserveFocus: false, fromLink: true },
  ]);
  assert.equal((opens.at(-2) as { source: string }).source, panel.document.uri);
  // open({ tab }) is a kept tab (Mod-click, Mod+Enter); otherwise here.
  for (const [tab, place] of [
    [true, "tab"],
    [false, "here"],
  ] as const) {
    await client.call(protocol, "open", {
      href: "New",
      wiki: true,
      side: false,
      tab,
    });
    assert.equal((opens.at(-1) as unknown[])[3], place);
  }
  // `text` opens a file in a text editor where a viewer would show it (an HTML
  // embed's Open as Text); without it the option is not passed at all.
  await client.call(protocol, "open", {
    href: "New",
    wiki: true,
    side: false,
    text: true,
  });
  assert.deepEqual((opens.at(-1) as unknown[])[6], {
    preserveFocus: false,
    fromLink: true,
    asText: true,
  });
  await client.call(protocol, "open", { href: "New", wiki: true, side: false });
  assert.deepEqual((opens.at(-1) as unknown[])[6], {
    preserveFocus: false,
    fromLink: true,
  });
  // Host GUI: basename MD (with/without .md) create+open; relative stay open-only.
  for (const href of ["MissingNote", "MissingNote.md"] as const) {
    opens.length = 0;
    await client.call(protocol, "open", {
      href,
      wiki: false,
      side: false,
    });
    const created = opens[0] as unknown as { create: boolean; path: string };
    assert.equal(created.create, true, href);
    assert.equal(created.path, href, href);
  }
  for (const href of ["folder/Missing", "./no-such-relative"] as const) {
    opens.length = 0;
    await client.call(protocol, "open", {
      href,
      wiki: false,
      side: false,
    });
    assert.equal(
      (opens[0] as unknown as { create: boolean }).create,
      false,
      href,
    );
  }
  await fiber.dispose();
  await assert.rejects(
    client.call(protocol, "open", { href: "x", wiki: true, side: false }),
  );
  fiber = enable();
  await root.settled();
  assert.equal(fiber.state, "active");
  await client.call(protocol, "open", {
    href: "https://example.com",
    wiki: false,
    side: false,
  });
  await root.dispose();
  host.dispose();
  client.dispose();
});

test("a wikilink with a colon or a bare percent opens or creates that note", async () => {
  let a: (value: unknown) => void = () => {};
  let b: (value: unknown) => void = () => {};
  const host = new Endpoint(
    {
      send: (value) => b(value),
      listen(fn) {
        a = fn;
        return () => {};
      },
    },
    {
      after() {
        return () => {};
      },
    },
  );
  const client = new Endpoint(
    {
      send: (value) => a(value),
      listen(fn) {
        b = fn;
        return () => {};
      },
    },
    {
      after() {
        return () => {};
      },
    },
  );
  const root = createRoot();
  const opens: unknown[] = [];
  const confirms: string[] = [];
  const navigation: Navigation = {
    scheme: "vscode",
    begin: () => intent,
    registerReveal: () => () => {},
    registerNativeLinks: () => () => {},
    external: async (href) => {
      opens.push({ external: href });
      return true;
    },
    confirm: async (message) => {
      confirms.push(message);
      return false;
    },
    resolve: async (request) => {
      opens.push(request);
      return `file:///vault/${request.path}.md`;
    },
    open: async (...args) => {
      opens.push(args);
    },
  };
  let resolveLink: VaultIndex["resolveLink"] = () => undefined;
  root.provide("resources", {
    async load() {
      throw new Error("unused");
    },
  });
  root.provide("rpc", host);
  provideHostServices(root, fakeHost({ navigation }));
  root.provide("vault", {
    root: "file:///vault",
    resolveLink: (...args: Parameters<VaultIndex["resolveLink"]>) =>
      resolveLink(...args),
    unresolvedLinks: () => new Map(),
    onDidResolve: () => () => {},
  } as unknown as VaultIndex);
  const panel = {
    document: { uri: "file:///vault/Note.md" },
    active: () => true,
  } as PanelShell;
  const fiber = root.plugin(linksHost, { panel });
  await root.settled();
  assert.equal(fiber.state, "active");

  const existing = {
    "Meeting: notes": {
      uri: "file:///vault/Meeting: notes.md",
    },
    "100% done": { uri: "file:///vault/100% done.md" },
  } as const;
  resolveLink = (path, _source, syntax) =>
    syntax === "wikilink"
      ? (existing[path as keyof typeof existing] as VaultFile | undefined)
      : undefined;

  opens.length = 0;
  confirms.length = 0;
  await client.call(protocol, "open", {
    href: "Meeting: notes",
    wiki: true,
    side: false,
  });
  assert.deepEqual(confirms, []);
  assert.deepEqual(opens, [
    [
      "file:///vault",
      "file:///vault/Meeting: notes.md",
      "",
      "here",
      undefined,
      intent,
      { preserveFocus: false, fromLink: true },
    ],
  ]);

  opens.length = 0;
  await client.call(protocol, "open", {
    href: "100% done",
    wiki: true,
    side: true,
  });
  assert.deepEqual(confirms, []);
  assert.deepEqual(opens, [
    [
      "file:///vault",
      "file:///vault/100% done.md",
      "",
      "side",
      undefined,
      intent,
      { preserveFocus: false, fromLink: true },
    ],
  ]);

  resolveLink = () => undefined;
  opens.length = 0;
  await client.call(protocol, "open", {
    href: "Meeting: notes",
    wiki: true,
    side: false,
    tab: true,
  });
  assert.deepEqual(confirms, []);
  const createdColon = opens[0] as unknown as { create: boolean; path: string };
  assert.equal(createdColon.create, true);
  assert.equal(createdColon.path, "Meeting: notes");
  assert.equal((opens.at(-1) as unknown[])[3], "tab");

  opens.length = 0;
  await client.call(protocol, "open", {
    href: "100% done",
    wiki: true,
    side: false,
  });
  const createdPercent = opens[0] as unknown as {
    create: boolean;
    path: string;
  };
  assert.equal(createdPercent.create, true);
  assert.equal(createdPercent.path, "100% done");

  // Markdown and autolink destinations keep scheme and decode behaviour.
  opens.length = 0;
  confirms.length = 0;
  assert.equal(
    await client.call(protocol, "open", {
      href: "Meeting: notes",
      wiki: false,
      side: false,
    }),
    false,
  );
  assert.equal(confirms.length, 1);
  assert.deepEqual(opens, []);

  opens.length = 0;
  await client.call(protocol, "open", {
    href: "https://example.com",
    wiki: false,
    side: false,
  });
  assert.deepEqual(opens, [{ external: "https://example.com" }]);

  opens.length = 0;
  await client.call(protocol, "open", {
    href: "Note%20one.md",
    wiki: false,
    side: false,
  });
  const markdown = opens[0] as unknown as { create: boolean; path: string };
  assert.equal(markdown.create, true);
  assert.equal(markdown.path, "Note one.md");

  await assert.rejects(
    client.call(protocol, "open", {
      href: "100% done",
      wiki: false,
      side: false,
    }),
  );

  await fiber.dispose();
  await root.dispose();
  host.dispose();
  client.dispose();
});

async function linksOn(
  trusted: boolean,
  folders = ["file:///vault", "file:///other", "file:///c%3A/Work/Repo"],
  scheme = "vscode",
) {
  let a: (value: unknown) => void = () => {};
  let b: (value: unknown) => void = () => {};
  const stub = {
    after() {
      return () => {};
    },
  };
  const host = new Endpoint(
    {
      send: (value) => b(value),
      listen(fn) {
        a = fn;
        return () => {};
      },
    },
    stub,
  );
  const client = new Endpoint(
    {
      send: (value) => a(value),
      listen(fn) {
        b = fn;
        return () => {};
      },
    },
    stub,
  );
  const root = createRoot();
  const external: string[] = [];
  const confirms: string[] = [];
  const navigation: Navigation = {
    scheme,
    begin: () => intent,
    registerReveal: () => () => {},
    registerNativeLinks: () => () => {},
    external: async (href) => {
      external.push(href);
      return true;
    },
    confirm: async (message) => {
      confirms.push(message);
      return true;
    },
    resolve: async () => undefined,
    open: async () => {},
  };
  root.provide("resources", {
    async load() {
      throw new Error("unused");
    },
  });
  root.provide("rpc", host);
  provideHostServices(
    root,
    fakeHost({
      navigation,
      workspace: {
        isTrusted: () => trusted,
        folders: () => folders,
        realContains: async (_root, uri) => !uri.endsWith("escape.ts"),
      },
    }),
  );
  root.provide("vault", {
    root: "file:///vault",
    resolveLink: () => undefined,
    unresolvedLinks: () => new Map(),
    onDidResolve: () => () => {},
  } as unknown as VaultIndex);
  const panel = {
    document: { uri: "file:///vault/Note.md" },
    active: () => true,
  } as PanelShell;
  root.plugin(linksHost, { panel });
  await root.settled();
  const open = (href: string) =>
    client.call(protocol, "open", { href, wiki: false, side: false });
  const close = async () => {
    await root.dispose();
    host.dispose();
    client.dispose();
  };
  return { open, external, confirms, close };
}

test("an editor application link opens without asking only in a trusted workspace", async () => {
  const trusted = await linksOn(true);
  await trusted.open("vscode://vscode.git/clone?url=https%3A%2F%2Fa.test%2Fr");
  assert.deepEqual(trusted.confirms, []);
  assert.equal(trusted.external.length, 1);
  await trusted.close();

  const restricted = await linksOn(false);
  await restricted.open(
    "vscode://vscode.git/clone?url=https%3A%2F%2Fa.test%2Fr",
  );
  assert.equal(restricted.confirms.length, 1);
  assert.equal(restricted.external.length, 1);
  await restricted.open("https://example.com");
  await restricted.open("mailto:a@example.com");
  assert.equal(restricted.confirms.length, 1);
  assert.equal(restricted.external.length, 3);
  await restricted.close();
});

test("Restricted Mode refuses editor links outside the workspace and remote targets", async (t) => {
  const links = await linksOn(false);
  t.after(links.close);
  for (const href of [
    "vscode://file/etc/passwd",
    "vscode://file/C:/Windows/System32:1:1",
    "VSCODE://FILE/etc/passwd",
    "vscode://%66ile/etc/passwd",
    "vscode://file:80/etc/passwd",
    "vscode:/file/etc/passwd",
    "vscode:file/etc/passwd",
    "vscode:///file/etc/passwd",
    "vscode://vscode-remote/ssh-remote+host/home",
    "vscode-insiders://file/etc/passwd",
    "vscode-remote://ssh-remote+host/home",
    "cursor://file/etc/passwd",
  ]) {
    await assert.rejects(links.open(href), /Unsafe link scheme/, href);
  }
  assert.deepEqual(links.external, []);
  assert.deepEqual(links.confirms, []);
});

test("another app's link with a file segment still asks as before", async () => {
  const links = await linksOn(true);
  await links.open("figma://file/abc123");
  assert.equal(links.confirms.length, 1);
  assert.deepEqual(links.external, ["figma://file/abc123"]);
  await links.close();
});

test("trusted editor links preserve Windows casing and line numbers", async (t) => {
  const links = await linksOn(true);
  t.after(links.close);
  const href = "vscode://file/C:/work/repo/file.ts:10";
  await links.open(href);
  assert.deepEqual(links.external, [href]);
  assert.deepEqual(links.confirms, []);
});

test("trusted projects and standalone notes forward editor links unchanged", async (t) => {
  for (const scheme of ["vscode", "cursor"]) {
    for (const folders of [[], ["file:///vault"]]) {
      const links = await linksOn(true, folders, scheme);
      t.after(links.close);
      const hrefs = [
        scheme + "://file/sibling/file.ts:3:2",
        scheme + "://vscode-remote/ssh-remote+host/home",
        scheme + "://file/vault/docs/../src/file.ts",
      ];
      for (const href of hrefs) {
        await links.open(href);
      }
      assert.deepEqual(links.external, hrefs);
      assert.deepEqual(links.confirms, []);
    }
  }
});

test("Restricted Mode confirms contained editor file links and refuses escapes", async (t) => {
  const links = await linksOn(false);
  t.after(links.close);
  const href = "vscode://file/other/my%20file.ts:42:3";
  await links.open(href);
  assert.deepEqual(links.external, [href]);
  assert.equal(links.confirms.length, 1);
  for (const path of [
    "/other-copy/a.ts",
    "/other/../outside/a.ts",
    "/other/escape.ts",
  ]) {
    await assert.rejects(links.open("vscode://file" + path), /Unsafe/);
  }
});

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
    undefined,
    { preserveFocus: false },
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
    asText: true,
  });
  await client.call(protocol, "open", { href: "New", wiki: true, side: false });
  assert.deepEqual((opens.at(-1) as unknown[])[6], { preserveFocus: false });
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
      undefined,
      { preserveFocus: false },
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
      undefined,
      { preserveFocus: false },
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

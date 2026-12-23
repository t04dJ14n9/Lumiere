import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import type { Navigation, PanelShell } from "../../../src/shared/host";
import { provideHostServices } from "../../../src/shared/host";
import { Endpoint } from "../../../src/shared/rpc/endpoint";
import { linksHost } from "../../../src/plugins/links/host";
import { protocol } from "../../../src/plugins/links/protocol";
import type { VaultIndex, Vaults } from "../../../src/plugins/vault/api";
import { fakeHost } from "../../support/vscode-fake";

const timers = { after: () => () => {} };

/**
 * The links host on a vault whose index lists `Roadmap` only once `listed`
 * resolves. Its notes are never all parsed, as on a large first open.
 */
async function opening(listed: Promise<void>) {
  let toHost: (value: unknown) => void = () => {};
  let toClient: (value: unknown) => void = () => {};
  const transport = (
    send: (value: unknown) => void,
    listen: (fn: (value: unknown) => void) => void,
  ) => ({
    send,
    listen(fn: (value: unknown) => void) {
      listen(fn);
      return () => {};
    },
  });
  const host = new Endpoint(
    transport(
      (value) => toClient(value),
      (fn) => (toHost = fn),
    ),
    timers,
  );
  const client = new Endpoint(
    transport(
      (value) => toHost(value),
      (fn) => (toClient = fn),
    ),
    timers,
  );
  let isListed = false;
  const created: boolean[] = [];
  const opened: string[] = [];
  const messages: string[] = [];
  const navigation = {
    resolve: async ({ create }: { create: boolean }) => {
      created.push(create);
      return create ? "file:///vault/Roadmap.md" : undefined;
    },
    open: async (_root: string, uri: string) => {
      opened.push(uri);
    },
  } as unknown as Navigation;
  const root = createRoot();
  const base = fakeHost({ navigation });
  provideHostServices(root, {
    ...base,
    dialogs: { ...base.dialogs, inform: (text) => messages.push(text) },
  });
  root.provide("rpc", host);
  root.provide("resources", { load: async () => new Uint8Array() } as never);
  root.provide("vault", {
    root: "file:///vault",
    resolveLink: () =>
      isListed ? { uri: "file:///vault/projects/Roadmap.md" } : undefined,
    unresolvedLinks: () => new Map(),
    onDidResolve: () => () => {},
  } as unknown as VaultIndex);
  root.provide("vaults", {
    forDocument: async () => ({
      listed: () => listed.then(() => void (isListed = true)),
      settled: () => new Promise<void>(() => {}),
    }),
  } as unknown as Vaults);
  const panel = {
    document: { uri: "file:///vault/projects/a.md" },
    active: () => true,
  } as PanelShell;
  root.plugin(linksHost, { panel });
  await root.settled();
  const done = client.call(protocol, "open", {
    href: "Roadmap",
    wiki: true,
    side: false,
  });
  return { done, created, opened, messages };
}

test("a click before the vault is listed waits for it, rather than creating a namesake", async () => {
  let release!: () => void;
  const click = await opening(new Promise((resolve) => (release = resolve)));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(click.opened, []);
  release();
  await click.done;
  assert.deepEqual(click.created, []);
  assert.deepEqual(click.opened, ["file:///vault/projects/Roadmap.md"]);
});

test("a vault still listing after the wait gets no new note, and says why", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const click = await opening(new Promise(() => {}));
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(10_000);
  assert.equal(await click.done, false);
  assert.deepEqual(click.created, [false]);
  assert.equal(click.messages.length, 1);
});

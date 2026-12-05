import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { provideHostServices } from "../../shared/host";
import type { PanelShell } from "../../shared/host";
import { fakeHost } from "../../../test/support/vscode-fake";
import { rpcPair } from "../../../test/support/rpc-pair";
import { lookUpHost, openInDictionary } from "./host";
import { protocol } from "./protocol";

function dictionary(platform: string) {
  const opened: string[] = [];
  return {
    opened,
    host: {
      platform,
      navigation: {
        external: async (href: string) => {
          opened.push(href);
          return true;
        },
      },
    },
  };
}

test("on a macOS host the host opens the word in the Dictionary app", async () => {
  const { opened, host } = dictionary("darwin");
  assert.equal(
    await openInDictionary({ word: "serendipity", mac: false }, host),
    true,
  );
  assert.equal(await openInDictionary({ word: "café", mac: true }, host), true);
  assert.deepEqual(opened, ["dict://serendipity", "dict://caf%C3%A9"]);
});

test("in a remote window the host is not macOS, the note is: the word still opens", async () => {
  for (const platform of ["linux", "win32", ""]) {
    const { opened, host } = dictionary(platform);
    assert.equal(
      await openInDictionary({ word: "word", mac: true }, host),
      true,
      platform,
    );
    assert.deepEqual(opened, ["dict://word"], platform);
  }
});

test("when neither the host nor the note is on macOS the host opens nothing", async () => {
  for (const platform of ["linux", "win32", ""]) {
    const { opened, host } = dictionary(platform);
    assert.equal(
      await openInDictionary({ word: "word", mac: false }, host),
      false,
      platform,
    );
    assert.deepEqual(opened, [], platform);
  }
});

test("the host refuses what is not one word, whatever the webview sends", async () => {
  const { opened, host } = dictionary("darwin");
  for (const word of ["", "two\nlines", "a".repeat(101), "nul\u0000"]) {
    assert.equal(
      await openInDictionary({ word, mac: true }, host),
      false,
      word,
    );
  }
  assert.deepEqual(opened, []);
});

async function panelHost() {
  const root = createRoot();
  const pair = rpcPair();
  const opened: string[] = [];
  root.provide("rpc", pair.host);
  provideHostServices(
    root,
    fakeHost({
      navigation: {
        external: async (href) => {
          opened.push(href);
          return true;
        },
      },
    }),
  );
  root.plugin(lookUpHost, { panel: {} as PanelShell });
  await root.settled();
  return { root, client: pair.client, opened };
}

test("a note's Look Up request reaches the Dictionary app when the note says it is on macOS", async () => {
  const { root, client, opened } = await panelHost();
  assert.equal(
    await client.call(protocol, "lookUp", { word: "word", mac: true }),
    true,
  );
  assert.deepEqual(opened, ["dict://word"]);
  await root.dispose();
});

test("a note that is not on macOS reaches it only when the host is", async () => {
  const { root, client, opened } = await panelHost();
  const isMacHost = process.platform === "darwin";
  assert.equal(
    await client.call(protocol, "lookUp", { word: "word", mac: false }),
    isMacHost,
  );
  assert.deepEqual(opened, isMacHost ? ["dict://word"] : []);
  await root.dispose();
});

test("the request schema refuses an empty or over-long word, or a missing or non-boolean mac, before the host sees it", async () => {
  const { root, client, opened } = await panelHost();
  for (const params of [
    { word: "", mac: true },
    { word: "a".repeat(101), mac: true },
    { word: "word" },
    { word: "word", mac: "yes" },
  ]) {
    await assert.rejects(client.call(protocol, "lookUp", params as never));
  }
  assert.deepEqual(opened, []);
  await root.dispose();
});

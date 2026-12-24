import { provideHostServices } from "../../../src/shared/host";
import type { PanelShell } from "../../../src/shared/host";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { CancelToken } from "../../../src/shared/rpc/lifecycle";
import { SearchWorker } from "../../../src/plugins/search/runner";
import { searchVault } from "../../../src/plugins/search/query";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import { nodeWorkerLauncher } from "../../../src/host/node-workers";
import type { WorkerLauncher } from "../../../src/shared/workers";

let directory: string;
let workers: WorkerLauncher;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), "workbench-search-unit-"));
  workers = nodeWorkerLauncher(directory);
  await build({
    entryPoints: ["src/workers/search.ts"],
    outfile: join(directory, "search.cjs"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
  });
});

test("search worker evaluates multiple documents and survives a document parse error", async () => {
  const worker = new SearchWorker(workers, "content:meeting");
  try {
    assert.deepEqual(
      await worker.matches({ path: "One.md", text: "Meeting notes" }),
      {
        matched: true,
        details: {
          count: 1,
          rows: [
            { text: "Meeting notes", offset: 0, marks: [{ from: 0, to: 7 }] },
          ],
        },
      },
    );
    assert.equal(
      (await worker.matches({ path: "Two.md", text: "Other notes" })).matched,
      false,
    );
    await assert.rejects(
      worker.matches({ path: "Broken.canvas", text: "{broken" }),
    );
    assert.equal(worker.stopped, false);
    assert.equal(
      (await worker.matches({ path: "Three.md", text: "Another meeting" }))
        .matched,
      true,
    );
  } finally {
    await worker.dispose();
  }
});
test("invalid search queries reject worker readiness", async () => {
  const worker = new SearchWorker(workers, "meeting OR");
  try {
    // The message crosses the worker boundary once, without "Error: " prefixes.
    await assert.rejects(worker.ready, (error: Error) => {
      assert.match(error.message, /^Expected a search term/);
      return true;
    });
  } finally {
    await worker.dispose();
  }
});
test("search cancellation rejects pending work and prevents later submissions", async () => {
  const controller = new CancelToken();
  const worker = new SearchWorker(workers, "/(a+)+$/", { token: controller });
  await worker.ready;
  const pending = worker.matches({
    path: "Slow.md",
    text: "a".repeat(40) + "!",
  });
  const rejected = assert.rejects(pending, { code: "Cancelled" });
  await new Promise<void>((resolve) => setImmediate(resolve));
  controller.cancel();
  await rejected;
  assert.equal(worker.stopped, true);
  await assert.rejects(worker.matches({ path: "Next.md", text: "x" }), {
    code: "Cancelled",
  });
  await worker.dispose();
});
test("a pathological regex times out in its worker and a fresh worker remains usable", async () => {
  const worker = new SearchWorker(workers, "/(a+)+$/", { timeoutMs: 100 });
  try {
    await assert.rejects(
      worker.matches({ path: "Slow.md", text: "a".repeat(40) + "!" }),
      /evaluation timed out/,
    );
  } finally {
    await worker.dispose();
  }
  const next = new SearchWorker(workers, "working");
  try {
    assert.equal(
      (await next.matches({ path: "Next.md", text: "working" })).matched,
      true,
    );
  } finally {
    await next.dispose();
  }
});
test("a regex that is slow only line by line times out in the worker, not on the host", async () => {
  // The whole note matches at once ("a" on its first line); the match lines
  // then try the second line, where `(x+x+)+y` backtracks exponentially.
  const worker = new SearchWorker(workers, "/a|(x+x+)+y/", { timeoutMs: 300 });
  try {
    await assert.rejects(
      worker.matches({ path: "Slow.md", text: "a\n" + "x".repeat(34) }),
      /evaluation timed out/,
    );
  } finally {
    await worker.dispose();
  }
});

test("a note whose evaluation times out is skipped and named, and the others are still searched", async () => {
  const texts: Record<string, string> = {
    "A.md": "aaa",
    "Slow.md": "a".repeat(40) + "!",
    "Z.md": "aa",
  };
  const vault = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  vault.replaceFiles(
    Object.keys(texts).map((path) => ({
      uri: `file:///vault/${path}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  const worker = new SearchWorker(workers, "/(a+)+$/", { timeoutMs: 100 });
  try {
    const response = await searchVault({
      vault,
      source: "file:///vault/A.md",
      worker,
      token: new CancelToken(),
      read: async (uri) => texts[uri.replace("file:///vault/", "")]!,
    });
    assert.deepEqual(
      response.results.map((hit) => hit.path),
      ["A.md", "Z.md"],
    );
    assert.deepEqual(response.skipped, ["Slow.md"]);
  } finally {
    await worker.dispose();
  }
});

test("a query of exclusions alone lists images and other files too, through the worker", async () => {
  const vault = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  vault.replaceFiles(
    ["Note.md", "image.png", "doc.pdf"].map((path) => ({
      uri: `file:///vault/${path}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  const listed = async (query: string) => {
    const worker = new SearchWorker(workers, query);
    try {
      const response = await searchVault({
        vault,
        source: "file:///vault/Note.md",
        worker,
        token: new CancelToken(),
        read: async () => "text",
      });
      return response.results.map((hit) => hit.path);
    } finally {
      await worker.dispose();
    }
  };
  for (const query of ["-zzz", "text OR -zzz", "-zzz -yyy"]) {
    assert.deepEqual(
      await listed(query),
      ["doc.pdf", "image.png", "Note.md"],
      query,
    );
  }
  assert.deepEqual(await listed("text -zzz"), ["Note.md"]);
});

after(async () => {
  await rm(directory, { recursive: true, force: true });
});

test("search host cancels work on disable and registers again on enable", async () => {
  const { createRoot } = await import("@workshop/core");
  const { searchHost } = await import("../../../src/plugins/search/host");
  const { protocol } = await import("../../../src/plugins/search/protocol");
  const { MemoryVaultIndex } =
    await import("../../../src/plugins/vault/memory-index");
  const { fakeHost } = await import("../../support/vscode-fake");
  const { rpcPair } = await import("../../support/rpc-pair");
  const pair = rpcPair();
  const root = createRoot();
  const vault = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  vault.upsertFile({
    uri: "file:///vault/Note.md",
    path: "Note.md",
    mtime: 0,
    size: 1,
  });
  root.provide("rpc", pair.host);
  root.provide("vault", vault);
  root.provide("vaults", {
    text: async () => "working",
    forDocument: async () => ({
      index: vault,
      settled: async () => {},
      listed: async () => {},
      pathOf: () => "Note.md",
    }),
    forWorkspace: async () => undefined,
    locate: async () => undefined,
    hasRootMarker: async () => false,
    rootOf: async () => undefined,
    open: async () => {},
    all: () => [],
  });
  provideHostServices(root, fakeHost({ extensions: { workers } }));
  const start = () =>
    root.plugin(searchHost, {
      panel: {} as PanelShell,
    });
  let fiber = start();
  await root.settled();
  assert.equal(
    (
      await pair.client.call(protocol, "query", {
        query: "working",
        source: "file:///vault/Note.md",
      })
    ).results.length,
    1,
  );
  await assert.rejects(
    pair.client.call(protocol, "query", {
      query: "working",
      source: "file:///outside.md",
    }),
    /Unknown search source/,
  );
  const pending = pair.client.call(protocol, "query", {
    query: "working",
    source: "file:///vault/Note.md",
  });
  const rejected = assert.rejects(pending, { code: "PluginDisabled" });
  await fiber.dispose();
  await rejected;
  fiber = start();
  await root.settled();
  assert.equal(fiber.state, "active");
  assert.equal(
    (
      await pair.client.call(protocol, "query", {
        query: "working",
        source: "file:///vault/Note.md",
      })
    ).results.length,
    1,
  );
  await root.dispose();
  await pair.dispose();
});

test("search worker advertises indexed requirements and evaluates transported metadata", async () => {
  const worker = new SearchWorker(workers, "tag:project [priority:>2]");
  try {
    await worker.ready;
    assert.equal(worker.requiresText, false);
    assert.equal(worker.requiresMetadata, true);
    assert.deepEqual(
      await worker.matches({
        path: "Note.md",
        text: "",
        metadata: { tags: ["project/notes"], properties: { priority: 3 } },
      }),
      // The tag's rows need the note's text.
      { matched: true, needsText: true },
    );
    assert.deepEqual(
      await worker.matches({
        path: "Note.md",
        text: "",
        metadata: { tags: ["project"], properties: { priority: 1 } },
      }),
      { matched: false },
    );
  } finally {
    await worker.dispose();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { searchVault } from "../../../src/plugins/search/query";
import {
  SearchTimeoutError,
  type SearchEvaluator,
} from "../../../src/plugins/search/runner";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import { CancelToken, RpcError } from "../../../src/shared/rpc/lifecycle";
import type { SearchDocument } from "../../../src/markdown/search/evaluate";
import { compileSearch } from "../../support/compile-search";
import { parseSearch as parseQuery } from "../../../src/markdown/search/query";
import { searchVerdict } from "../../../src/workers/search-worker";
/** What the search worker answers for a document, without the worker. */
function inWorker(query: string) {
  return async (doc: SearchDocument) => searchVerdict(parseQuery(query), doc);
}
function vault() {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  for (const path of [
    "folder/Note.md",
    "other/A #.md",
    "Hidden.md",
    "Broken.canvas",
    "image.png",
  ]) {
    index.upsertFile({
      path,
      uri: `file:///vault/${path}`,
      mtime: 0,
      size: 10,
      excluded: path === "Hidden.md",
    });
  }
  return index;
}
test("vault search uses live text, excludes hidden files and counts per-document errors", async () => {
  const reads: string[] = [];
  const worker: SearchEvaluator = {
    ready: Promise.resolve(),
    includesFiles: false,
    requiresText: true,
    requiresMetadata: false,
    stopped: false,
    matches: inWorker("content:meeting"),
    dispose: async () => {},
  };
  const input = {
    vault: vault(),
    source: "file:///vault/folder/Note.md",
    worker,
    token: new CancelToken(),
    read: async (uri: string) => {
      reads.push(uri);
      return uri.endsWith("canvas") ? "{broken" : "Meeting";
    },
  };
  const result = await searchVault(input);
  assert.equal(result.unreadable, 1);
  assert.deepEqual(
    result.results.map((item) => item.path),
    ["other/A #.md", "folder/Note.md"],
  );
  assert.ok(
    result.results.every(
      (item) =>
        item.rows?.length === 1 &&
        item.rows[0]?.text === "Meeting" &&
        item.rows[0]?.marks?.[0]?.from === 0,
    ),
  );
  assert.equal(reads.length, 3);
  await assert.rejects(
    searchVault({ ...input, source: "file:///outside/Note.md" }),
    /Unknown search source/,
  );
  const token = new CancelToken();
  token.cancel();
  await assert.rejects(searchVault({ ...input, token }), { code: "Cancelled" });
});

test("indexed predicates avoid note reads while content scopes conservatively request text", async () => {
  const { metadata } = await import("../../../src/markdown/metadata");
  const { queryRequirements } =
    await import("../../../src/markdown/search/plan");
  const { parseSearch } = await import("../../../src/markdown/search/query");
  const index = vault();
  index.setMetadata(
    "folder/Note.md",
    metadata("---\npriority: 3\n---\n#Project/notes"),
  );
  index.setMetadata("other/A #.md", metadata("#unrelated"));
  const query = "tag:project [priority:>2]";
  const needs = queryRequirements(parseSearch(query));
  assert.deepEqual(needs, { text: false, metadata: true });
  const worker: SearchEvaluator = {
    ready: Promise.resolve(),
    includesFiles: false,
    requiresText: needs.text,
    requiresMetadata: needs.metadata,
    stopped: false,
    matches: inWorker(query),
    dispose: async () => {},
  };
  // Only the note that matches is read, for the rows of its tag.
  const reads: string[] = [];
  const result = await searchVault({
    vault: index,
    source: "file:///vault/folder/Note.md",
    worker,
    token: new CancelToken(),
    read: async (uri) => {
      reads.push(uri);
      return "---\npriority: 3\n---\n#Project/notes";
    },
  });
  assert.equal(result.unreadable, 0);
  assert.deepEqual(reads, ["file:///vault/folder/Note.md"]);
  assert.deepEqual(
    result.results.map((item) => item.path),
    ["folder/Note.md"],
  );
  assert.deepEqual(
    result.results[0]?.rows?.map((row) => row.text),
    ["3", "#Project/notes"],
  );
  assert.equal(
    queryRequirements(parseSearch("path:folder OR file:Note")).text,
    false,
  );
  assert.equal(queryRequirements(parseSearch("tag:(content:body)")).text, true);
  assert.equal(queryRequirements(parseSearch("block:(file:Note)")).text, true);
  assert.equal(
    queryRequirements(parseSearch("path:(line:folder)")).text,
    false,
  );
});

test("searchVault emits partial snapshots as matches accumulate", async () => {
  const worker: SearchEvaluator = {
    ready: Promise.resolve(),
    includesFiles: false,
    requiresText: true,
    requiresMetadata: false,
    stopped: false,
    matches: inWorker("content:meeting"),
    dispose: async () => {},
  };
  const partials: { results: string[]; unreadable: number }[] = [];
  const result = await searchVault({
    vault: vault(),
    source: "file:///vault/folder/Note.md",
    worker,
    token: new CancelToken(),
    read: async (uri: string) => {
      // Yield so the throttle window can elapse between documents.
      await new Promise((resolve) => setTimeout(resolve, 40));
      return uri.endsWith("canvas") ? "{broken" : "Meeting";
    },
    onPartial: (snapshot) =>
      partials.push({
        results: snapshot.results.map((item) => item.path),
        unreadable: snapshot.unreadable,
      }),
  });
  assert.equal(result.unreadable, 1);
  assert.ok(partials.length >= 2, "partials stream while the search runs");
  // Each partial carries only what is new: every match is sent once.
  assert.deepEqual(
    partials.flatMap((partial) => partial.results),
    ["folder/Note.md", "other/A #.md"],
  );
  assert.equal(partials.at(-1)?.unreadable, 1);
  assert.deepEqual(
    result.results.map((item) => item.path),
    ["other/A #.md", "folder/Note.md"],
  );
});

test("searchVault reads notes ahead while evaluating them one at a time, in order", async () => {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  const paths = Array.from({ length: 20 }, (_, n) => `N${n + 10}.md`);
  for (const path of paths) {
    index.upsertFile({ path, uri: `file:///vault/${path}`, mtime: 0, size: 1 });
  }
  let reading = 0;
  let mostReading = 0;
  let evaluating = 0;
  const evaluated: string[] = [];
  const worker: SearchEvaluator = {
    ready: Promise.resolve(),
    includesFiles: false,
    requiresText: true,
    requiresMetadata: false,
    stopped: false,
    matches: async (doc) => {
      assert.equal(evaluating++, 0, "one document at a time");
      evaluated.push(doc.path);
      await new Promise((resolve) => setImmediate(resolve));
      evaluating--;
      return { matched: compileSearch("content:meeting")(doc) };
    },
    dispose: async () => {},
  };
  const result = await searchVault({
    vault: index,
    source: "file:///vault/N10.md",
    worker,
    token: new CancelToken(),
    read: async () => {
      mostReading = Math.max(mostReading, ++reading);
      await new Promise((resolve) => setTimeout(resolve, 5));
      reading--;
      return "Meeting";
    },
  });
  assert.equal(result.results.length, 20);
  assert.deepEqual(evaluated, paths);
  assert.ok(mostReading > 1, `reads overlapped (${mostReading})`);
  assert.ok(mostReading <= 8, `reads are bounded (${mostReading})`);
});

/** A vault of `count` notes that all match, and a worker that counts its evaluations. */
function allMatchingVault(count: number) {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  for (let n = 0; n < count; n++) {
    const path = `N${String(n).padStart(4, "0")}.md`;
    index.upsertFile({ path, uri: `file:///vault/${path}`, mtime: 0, size: 1 });
  }
  let evaluations = 0;
  const worker: SearchEvaluator = {
    ready: Promise.resolve(),
    includesFiles: false,
    requiresText: true,
    requiresMetadata: false,
    stopped: false,
    matches: async () => {
      evaluations++;
      return { matched: true };
    },
    dispose: async () => {},
  };
  return { index, worker, evaluations: () => evaluations };
}

test("a search stops at 1000 matching notes, says so, and evaluates no more", async () => {
  const { index, worker, evaluations } = allMatchingVault(1001);
  const result = await searchVault({
    vault: index,
    source: "file:///vault/N0000.md",
    worker,
    token: new CancelToken(),
    read: async () => "x",
  });
  assert.equal(result.results.length, 1000);
  assert.equal(result.truncated, true);
  assert.equal(evaluations(), 1000);
});

/** A vault of `count` notes whose evaluation always runs past the deadline. */
function allSlowVault(count: number) {
  const { index, worker } = allMatchingVault(count);
  let evaluations = 0;
  worker.matches = async (document) => {
    evaluations++;
    throw new SearchTimeoutError(document.path);
  };
  return { index, worker, evaluations: () => evaluations };
}

test("a search stops after 10 notes too slow to evaluate, says so, and evaluates no more", async () => {
  const { index, worker, evaluations } = allSlowVault(12);
  const result = await searchVault({
    vault: index,
    source: "file:///vault/N0000.md",
    worker,
    token: new CancelToken(),
    read: async () => "x",
  });
  assert.equal(result.skipped?.length, 10);
  assert.equal(result.tooSlow, true);
  assert.equal(evaluations(), 10);
});

test("a search whose last note is its 10th too slow to evaluate is not cut short", async () => {
  const { index, worker } = allSlowVault(10);
  const result = await searchVault({
    vault: index,
    source: "file:///vault/N0000.md",
    worker,
    token: new CancelToken(),
    read: async () => "x",
  });
  assert.equal(result.skipped?.length, 10);
  assert.equal(result.tooSlow, undefined);
});

test("a search of exactly 1000 matching notes is not cut short", async () => {
  const { index, worker } = allMatchingVault(1000);
  const result = await searchVault({
    vault: index,
    source: "file:///vault/N0000.md",
    worker,
    token: new CancelToken(),
    read: async () => "x",
  });
  assert.equal(result.results.length, 1000);
  assert.equal(result.truncated, undefined);
});

test("searchVault supports EMBEDS.md query syntax (tag:#project status:done) and blanks origin query fences", async () => {
  const { metadata } = await import("../../../src/markdown/metadata");
  const { queryRequirements } =
    await import("../../../src/markdown/search/plan");
  const { parseSearch } = await import("../../../src/markdown/search/query");
  const index = vault();
  const docs: Record<string, string> = {
    "folder/Note.md": [
      "---",
      "status: done",
      "---",
      "# Search Host",
      "",
      "```query",
      "tag:#project status:done launch",
      "```",
    ].join("\n"),
    "other/A #.md": [
      "---",
      "tags: project/alpha",
      "status: done",
      "---",
      "Ready to launch the release.",
    ].join("\n"),
  };
  for (const [path, text] of Object.entries(docs)) {
    index.setMetadata(path, metadata(text));
  }
  const query = "tag:#project status:done launch";
  const needs = queryRequirements(parseSearch(query));
  const worker: SearchEvaluator = {
    ready: Promise.resolve(),
    includesFiles: false,
    requiresText: needs.text,
    requiresMetadata: needs.metadata,
    stopped: false,
    matches: inWorker(query),
    dispose: async () => {},
  };
  const result = await searchVault({
    vault: index,
    source: "file:///vault/folder/Note.md",
    worker,
    token: new CancelToken(),
    read: async (uri: string) => {
      const path = uri.replace("file:///vault/", "");
      return docs[path] ?? "";
    },
  });
  assert.deepEqual(
    result.results.map((item) => item.path),
    ["other/A #.md"],
  );
  assert.equal(
    result.results[0]?.rows?.at(-1)?.text,
    "Ready to launch the release.",
  );
});

test("cancelling the search ends it, even when the evaluation then times out", async () => {
  const token = new CancelToken();
  await assert.rejects(
    searchVault({
      vault: vault(),
      source: "file:///vault/folder/Note.md",
      worker: {
        ready: Promise.resolve(),
        includesFiles: false,
        requiresText: true,
        requiresMetadata: false,
        stopped: false,
        matches: async () => {
          token.cancel();
          throw new RpcError("Cancelled", "Search cancelled");
        },
        dispose: async () => {},
      },
      token,
      read: async () => "Meeting",
    }),
    { code: "Cancelled" },
  );
});

test("results list numbered notes by number", async () => {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  for (const path of ["Note 10.md", "Note 2.md", "source.md"]) {
    index.upsertFile({
      path,
      uri: `file:///vault/${encodeURI(path)}`,
      mtime: 0,
      size: 10,
    });
  }
  const result = await searchVault({
    vault: index,
    source: "file:///vault/source.md",
    worker: {
      ready: Promise.resolve(),
      includesFiles: false,
      requiresText: true,
      requiresMetadata: false,
      stopped: false,
      matches: inWorker("word"),
      dispose: async () => {},
    },
    token: new CancelToken(),
    read: async (uri) => (uri.endsWith("source.md") ? "" : "word"),
  });
  assert.deepEqual(
    result.results.map((item) => item.path),
    ["Note 2.md", "Note 10.md"],
  );
});

test("a note's own query blocks are not searched in a callout, a list or over several lines", async () => {
  const fences = [
    "```query\nzebra\nOR giraffe\n```",
    "```Query\nzebra\n```",
    "> [!todo]\n> ```query\n> zebra\n> ```",
    "- item\n\n  ~~~query\n  zebra\n  ~~~",
    "- ```query\r\n  zebra\r\n  ```",
  ];
  for (const fence of fences) {
    const index = new MemoryVaultIndex({
      root: "file:///vault",
      folderNote: "",
      linkFormat: "shortest",
    });
    for (const path of ["other.md", "source.md"]) {
      index.upsertFile({
        path,
        uri: `file:///vault/${path}`,
        mtime: 0,
        size: 10,
      });
    }
    const result = await searchVault({
      vault: index,
      source: "file:///vault/source.md",
      worker: {
        ready: Promise.resolve(),
        includesFiles: false,
        requiresText: true,
        requiresMetadata: false,
        stopped: false,
        matches: inWorker("zebra OR giraffe"),
        dispose: async () => {},
      },
      token: new CancelToken(),
      read: async (uri) => (uri.endsWith("source.md") ? fence : "zebra"),
    });
    assert.deepEqual(
      result.results.map((item) => item.path),
      ["other.md"],
      fence,
    );
  }
});

test("one search's rows stop at a safety limit, and each result says what it left out", async () => {
  const { index, worker } = allMatchingVault(12);
  worker.matches = async () => ({
    matched: true,
    details: {
      rows: Array.from({ length: 1000 }, () => ({ text: "x", offset: 0 })),
    },
  });
  const result = await searchVault({
    vault: index,
    source: "file:///vault/N0000.md",
    worker,
    token: new CancelToken(),
    read: async () => "x",
  });
  assert.equal(result.results.length, 12);
  assert.deepEqual(
    result.results.slice(9).map((item) => [item.rows?.length, item.hiddenRows]),
    [
      [1000, undefined],
      [0, 1000],
      [0, 1000],
    ],
  );
});

test("results are ordered by name without the extension, then by path", async () => {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  for (const path of [
    "Plan 2.md",
    "z/Plan.md",
    "Plan (1).md",
    "Plan.md",
    "Untitled 1.md",
    "Untitled.md",
  ]) {
    index.upsertFile({ path, uri: `file:///vault/${path}`, mtime: 0, size: 1 });
  }
  const result = await searchVault({
    vault: index,
    source: "file:///vault/Plan.md",
    worker: {
      ready: Promise.resolve(),
      includesFiles: false,
      requiresText: true,
      requiresMetadata: false,
      stopped: false,
      matches: inWorker("content:meeting"),
      dispose: async () => {},
    },
    token: new CancelToken(),
    read: async () => "meeting",
  });
  assert.deepEqual(
    result.results.map((item) => item.path),
    [
      "Plan.md",
      "z/Plan.md",
      "Plan (1).md",
      "Plan 2.md",
      "Untitled.md",
      "Untitled 1.md",
    ],
  );
});

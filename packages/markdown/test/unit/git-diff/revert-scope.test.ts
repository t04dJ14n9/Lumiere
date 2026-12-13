import test from "node:test";
import assert from "node:assert/strict";
import { revertControlEnabled } from "../../../src/plugins/gitGutter/mutations";
import type {
  DiffHunk,
  DiffSnapshot,
  SourceState,
} from "../../../src/shared/git-diff";

const fileKey = "file:///repo/a.md";

function state(): SourceState {
  return {
    baseOidOrFingerprint: "idx",
    targetOidOrFingerprint: "doc:1",
    worktreeBytes: {
      origin: "document",
      uri: fileKey,
      version: 1,
      isDirty: true,
    },
  };
}

function snap(): DiffSnapshot {
  const hunk: DiffHunk = {
    hunkId: "h1",
    generationId: "g1",
    originalRange: { startLine: 0, endLine: 0 },
    modifiedRange: { startLine: 0, endLine: 1 },
    lines: [{ kind: "add", modifiedLine: 1, text: "NEW LINE" }],
    capabilities: { canStage: false, canUnstage: false, canRevert: true },
  };
  return {
    generationId: "g1",
    repository: "file:///repo",
    fileUri: fileKey,
    base: { kind: "INDEX", fingerprint: "idx" },
    target: { kind: "WORKTREE" },
    sourceState: state(),
    hunks: [hunk],
    computedAt: 1,
  };
}

test("missing worktreeBytes keeps Revert disabled; a dirty buffer is revertible", () => {
  const missing: DiffSnapshot = {
    ...snap(),
    sourceState: {
      baseOidOrFingerprint: "idx",
      targetOidOrFingerprint: "wt",
    },
  };
  assert.equal(revertControlEnabled(missing), false);
  assert.equal(revertControlEnabled(snap()), true);
});

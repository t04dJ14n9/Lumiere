import type {
  ActionIntent,
  DiffHunk,
  DiffSnapshot,
  MutationGate,
  MutationResult,
  SourceState,
} from "../../shared/git-diff";
import { worktreeBacked } from "../../shared/git-diff";

export async function runGutterRevert(
  gate: MutationGate,
  fileKey: string,
  intent: ActionIntent,
  deps: {
    readSnapshot: () => Promise<DiffSnapshot>;
    readAuthoritativeSourceState: () => Promise<SourceState>;
    applyRevert: (hunk: DiffHunk, snapshot: DiffSnapshot) => Promise<boolean>;
  },
): Promise<MutationResult> {
  return gate.run(fileKey, intent, {
    readSnapshot: deps.readSnapshot,
    readAuthoritativeSourceState: deps.readAuthoritativeSourceState,
    backendWouldUseDiskBytes: false,
    canApplyExactBufferHunk: true,
    execute: async (hunk, snapshot) => ({
      ok: await deps.applyRevert(hunk, snapshot),
    }),
  });
}

/** Revert edits the buffer. A WORKTREE snapshot without worktreeBytes cannot. */
export function revertControlEnabled(
  snapshot: DiffSnapshot | undefined,
): boolean {
  if (!snapshot) {
    return false;
  }
  if (worktreeBacked(snapshot) && !snapshot.sourceState.worktreeBytes) {
    return false;
  }
  return snapshot.hunks.some((hunk) => hunk.capabilities.canRevert);
}

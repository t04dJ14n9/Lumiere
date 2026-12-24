import type { ChangeSpec, EditorState } from "@codemirror/state";
import { resolveExactHunk, sourceStateEquals } from "../../shared/git-diff";
import type {
  DiffHunk,
  DiffSnapshot,
  SourceState,
} from "../../shared/git-diff";
import type { DocHunk } from "./api";
import { computeHunks, revertChange } from "./hunks";
import { sameBaseline } from "./identity";
import { revertControlEnabled, runGutterRevert } from "./mutations";
import type { DiffSession } from "./session";

/**
 * The one edit that puts validated snapshot hunks back, each as the document
 * hunk it still is, never a neighbor: all of them, or undefined.
 */
export function revertChanges(
  baseline: string,
  state: EditorState,
  hunks: readonly DiffHunk[],
): ChangeSpec[] | undefined {
  const fresh = computeHunks(baseline, state.doc);
  const changes: ChangeSpec[] = [];
  for (const hunk of hunks) {
    const matches = fresh.filter((item) => sameBaseline(hunk, item));
    if (matches.length !== 1) {
      return undefined;
    }
    changes.push(revertChange(state, matches[0]!));
  }
  return changes;
}

/** Gate readers. Both ends are the session's live identity, not the click closure. */
export function liveRevertReaders(session: DiffSession): {
  readSnapshot: () => Promise<DiffSnapshot>;
  readAuthoritativeSourceState: () => Promise<SourceState>;
} {
  return {
    readSnapshot: async () => {
      const snap = session.snapshot;
      if (!snap) {
        throw new Error("git snapshot missing");
      }
      return snap;
    },
    readAuthoritativeSourceState: async () => {
      const auth = session.authoritativeSourceState();
      if (!auth) {
        throw new Error("git source state missing");
      }
      return auth;
    },
  };
}

interface RevertRun {
  readonly session: DiffSession;
  readonly hunks: readonly DocHunk[];
  readonly fileUri: string;
  readonly baseline: string | undefined;
  docText(): string;
  hold(locking: boolean): Promise<boolean>;
  apply(
    hunks: readonly DiffHunk[],
    snapshot: DiffSnapshot,
  ): Promise<boolean> | boolean;
}

/**
 * Revert displayed hunks in one edit. The click publishes the buffer it sees,
 * then the gate reads the session again. An edit that lands after that click
 * and before execute changes the document version and aborts with no edit.
 * Resolves to whether the hunks were applied.
 */
export async function revertDisplayedHunks(input: RevertRun): Promise<boolean> {
  const baseline = input.baseline;
  if (baseline === undefined) {
    return false;
  }
  const docText = input.docText();
  input.session.noteDocument(docText);
  const previous = input.session.snapshot;
  publishIfDrifted(input, baseline, docText);
  const snap = input.session.snapshot;
  if (!snap || !revertControlEnabled(snap)) {
    return false;
  }
  const targets: DiffHunk[] = [];
  for (const hunk of input.hunks) {
    const ref = input.session.refAfterDrift(previous, hunk);
    const target = ref && resolveExactHunk(snap, ref);
    if (!target) {
      return false;
    }
    targets.push(target);
  }
  if (!(await input.hold(true))) {
    return false;
  }
  try {
    // The gate checks the snapshot these hunks all come from by one of them.
    const result = await runGutterRevert(
      input.session.gate,
      snap.fileUri,
      {
        generationId: snap.generationId,
        hunkId: targets[0]!.hunkId,
        sourceState: snap.sourceState,
        action: "revert",
      },
      {
        ...liveRevertReaders(input.session),
        applyRevert: async (_first, validatedSnap) =>
          Boolean(await input.apply(targets, validatedSnap)),
      },
    );
    return result.status === "ok";
  } finally {
    await input.hold(false);
  }
}

function publishIfDrifted(
  input: RevertRun,
  baseline: string,
  docText: string,
): void {
  const auth = input.session.authoritativeSourceState();
  const snap = input.session.snapshot;
  if (snap && auth && sourceStateEquals(snap.sourceState, auth)) {
    return;
  }
  input.session.publish(input.fileUri, baseline, docText);
}

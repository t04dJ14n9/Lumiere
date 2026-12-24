/**
 * Renaming and moving tags from the Tags view: what is asked, the merge
 * question, one edit over the vault, and the result.
 */
import { t } from "@workshop/l10n";
import type { Plugin } from "@workshop/core";
import { tagMatches } from "../../markdown/tags/grammar";
import { propertyHasTag } from "../../markdown/tags/property";
import { movedTag, tagCollisions } from "../../markdown/tags/rename";
import type { TreeNode } from "../../shared/host";
import { isMarkdownPath } from "../../shared/vault-path";
import type { Vault, VaultFile, VaultIndex } from "../vault/api";
import { applyTagRename, type RenameOutcome } from "./rename-apply";
import {
  askName,
  askParent,
  confirmMerge,
  problemText,
  reportRename,
} from "./rename-prompts";
import { MOVE_COMMAND, RENAME_COMMAND, vaultTags, type TagsTree } from "./tree";

type TagsViewCtx = Parameters<NonNullable<Plugin["apply"]>>[0];

/** From this many notes on, a notification counts them. */
const PROGRESS_NOTES = 20;

/** The notes that carry `tag` or one below it, and those not parsed. */
function notesWith(index: VaultIndex, tag: string) {
  const tagged: VaultFile[] = [];
  const unparsed: VaultFile[] = [];
  for (const file of index.files()) {
    if (file.excluded || !isMarkdownPath(file.path)) {
      continue;
    }
    const note = index.metadata(file.path);
    if (!note) {
      unparsed.push(file);
    } else if (
      note.tags.some((item) => tagMatches(item.tag, tag)) ||
      propertyHasTag(note.frontmatter ?? {}, tag)
    ) {
      tagged.push(file);
    }
  }
  return { tagged, unparsed };
}

interface Rename {
  root: string;
  from: string;
  to: string;
}

/** What a rename asks of the Tags view. */
export interface RenameView {
  source: TagsTree;
  /** The row the reader has selected. */
  selected(): TreeNode | undefined;
  /** Read the tags again, then show the tag's row. */
  reveal(root: string, tag: string): Promise<void>;
}

async function write(
  ctx: TagsViewCtx,
  files: readonly VaultFile[],
  { from, to }: Rename,
): Promise<RenameOutcome | undefined> {
  const host = {
    hostDocuments: ctx.hostDocuments,
    workspace: ctx.workspace,
  };
  const run = (report: (message: string) => void, isCancelled: () => boolean) =>
    applyTagRename(host, {
      from,
      to,
      files,
      isCancelled,
      report: (phase, done, total) =>
        report(
          phase === "read"
            ? t("Reading notes: {0}/{1}", done, total)
            : t("Saving notes: {0}/{1}", done, total),
        ),
    });
  return files.length < PROGRESS_NOTES
    ? run(
        () => {},
        () => false,
      )
    : ctx.dialogs.progress(t("Renaming tags…"), run);
}

/** One rename in the vault, from the merge question to the result. */
async function renameInVault(
  ctx: TagsViewCtx,
  view: RenameView,
  { vault, rename }: { vault: Vault; rename: Rename },
): Promise<void> {
  const { root, from, to } = rename;
  // Waits for indexing, and reads what was typed a moment ago.
  await vault.settled(true);
  const { tagged, unparsed } = notesWith(vault.index, from);
  const tags = vaultTags(vault.index).map((tag) => tag.tag);
  const collisions = tagCollisions(tags, from, to);
  if (
    collisions &&
    !(await confirmMerge(ctx.dialogs, {
      from,
      collisions,
      notes: tagged.length,
    }))
  ) {
    return;
  }
  view.source.keepCollapsed(from, to);
  const outcome = await write(ctx, [...tagged, ...unparsed], rename);
  if (!outcome) {
    return;
  }
  const isMerge = collisions !== undefined;
  reportRename(ctx.dialogs, { from, to, isMerge, outcome });
  if (outcome.changed > 0) {
    await vault.settled(true);
    await view.reveal(root, to);
  }
}

/** Runs one rename at a time. */
function renameRunner(ctx: TagsViewCtx, view: RenameView) {
  let isRunning = false;
  return async (rename: Rename): Promise<void> => {
    const vault = ctx.vaults
      .all()
      .find((item) => item.index.root === rename.root);
    if (!vault) {
      return;
    }
    if (isRunning) {
      ctx.dialogs.inform(t("A tag is already being renamed."));
      return;
    }
    isRunning = true;
    try {
      await renameInVault(ctx, view, { vault, rename });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      ctx.dialogs.error(t("Failed to rename tag: {0}", reason));
    } finally {
      isRunning = false;
    }
  };
}

/** Rename…, Move to… and dragging on the rows of the Tags view. */
export function registerTagRename(ctx: TagsViewCtx, view: RenameView): void {
  const { source, selected } = view;
  const run = renameRunner(ctx, view);
  const move = async (root: string, from: string, parent: string) => {
    const to = movedTag(from, parent);
    if (to === undefined) {
      return;
    }
    const problem = problemText(from, to);
    if (problem) {
      ctx.dialogs.inform(problem);
      return;
    }
    await run({ root, from, to });
  };
  source.onDrop = move;
  // A menu passes its row, and F2 the focused one (manifest.ts). With no row
  // focused, as after a rename, the selected row is the one highlighted.
  const onRow = (id: string, act: (node: TreeNode) => Promise<void>) =>
    ctx.effect(() =>
      ctx.hostCommands.register(id, async (node) => {
        const target = (node as TreeNode | undefined) ?? selected();
        if (target) {
          await act(target);
        }
      }),
    );
  onRow(RENAME_COMMAND, async (node) => {
    const row = source.row(node);
    const to = row && (await askName(ctx.dialogs, row.tag, row.nested));
    if (row && to !== undefined) {
      await run({ root: row.root, from: row.tag, to });
    }
  });
  onRow(MOVE_COMMAND, async (node) => {
    const row = source.row(node);
    const vault = ctx.vaults
      .all()
      .find((item) => item.index.root === row?.root);
    if (!row || !vault) {
      return;
    }
    const tags = vaultTags(vault.index).map((tag) => tag.tag);
    const parent = await askParent(ctx.dialogs, { from: row.tag, tags });
    if (parent !== undefined) {
      await move(row.root, row.tag, parent);
    }
  });
}

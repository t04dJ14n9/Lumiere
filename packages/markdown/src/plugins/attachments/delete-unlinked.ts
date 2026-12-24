import type { Context } from "@workshop/core";
import type { AfterDelete } from "../../shared/host";
import type { Vault, VaultFile, Vaults } from "../vault/api";
import { onlyLinkedFrom, unlinkedAttachments } from "./unlinked";
import { t } from "@workshop/l10n";

const SETTING = "attachments.deleteUnlinkedAttachments";

/**
 * How long a deletion waits for the index to finish parsing. VS Code holds
 * the deletion until its participants answer, so a slow scan gives up well
 * before its own limit; an index still parsing is not trusted to say which
 * attachments no other note uses.
 */
const SETTLE_LIMIT_MS = 5_000;

/** The deleted notes one vault owns, with the URI the setting is read for. */
interface Group {
  vault: Vault;
  /** The first deleted URI of the group: the setting is resource-scoped. */
  resource: string;
  /** The vault paths of the deleted notes. */
  notes: readonly string[];
}

/** What to delete once the notes are gone, and how the setting said to go about it. */
interface Plan {
  mode: string;
  resource: string;
  vault: Vault;
  /** Each deleted note as the index listed it while it existed. */
  notes: ReadonlyMap<string, VaultFile | undefined>;
  files: readonly VaultFile[];
}

/**
 * Obsidian's Delete attachments when deleting files: when notes are deleted in
 * VS Code, offer to delete the attachments only they linked. The plan is made
 * while the notes still exist (their links leave the index with them); the
 * offer comes after, as in Obsidian, so declining never keeps a note.
 */
export function registerDeleteUnlinked(ctx: Context): void {
  ctx.effect(() =>
    ctx.hostDocuments.onWillDelete((uris) => planDeletion(ctx, uris)),
  );
}

async function planDeletion(
  ctx: Context,
  uris: readonly string[],
): Promise<AfterDelete | undefined> {
  const groups = await groupByVault(ctx.vaults, uris);
  const steps = (
    await Promise.all(groups.map((group) => planGroup(ctx, group)))
  ).filter((step) => step !== undefined);
  if (steps.length === 0) {
    return undefined;
  }
  return async () => {
    for (const step of steps) {
      await step();
    }
  };
}

/**
 * Each deleted URI goes to the vault that owns it, the nearest one when vaults
 * nest: the outer vault lists the inner notes too, but only the inner one
 * knows what they link to.
 */
async function groupByVault(
  vaults: Vaults,
  uris: readonly string[],
): Promise<Group[]> {
  const groups = new Map<Vault, Group>();
  for (const uri of uris) {
    const owner = await vaults.locate(uri);
    if (!owner) {
      continue;
    }
    const group = groups.get(owner.vault);
    if (group) {
      group.notes = [...group.notes, owner.path];
    } else {
      groups.set(owner.vault, {
        vault: owner.vault,
        resource: uri,
        notes: [owner.path],
      });
    }
  }
  return [...groups.values()];
}

/** The offer for one vault's notes, or nothing when the setting or the index says no. */
async function planGroup(
  ctx: Context,
  group: Group,
): Promise<AfterDelete | undefined> {
  const { resource, vault, notes } = group;
  await ctx.settings.effective.prepare(resource);
  const mode = ctx.settings.get<string>(SETTING, "ask", resource);
  if (mode === "never") {
    return undefined;
  }
  const files = await freedAttachments(vault, notes);
  if (files.length === 0) {
    return undefined;
  }
  const plan: Plan = {
    mode,
    resource,
    vault,
    notes: new Map(notes.map((note) => [note, vault.index.file(note)])),
    files,
  };
  return () =>
    offerDeletion(ctx, plan).catch((error: unknown) => {
      ctx.dialogs.error(
        t("Could not delete the attachments: {0}", messageOf(error)),
      );
    });
}

/**
 * The attachments only the deleted notes of an indexed vault used. Nothing
 * when the index cannot say all it should: a listing past its limit, a note
 * that failed to parse, or an unsaved edit not yet indexed.
 */
async function freedAttachments(
  vault: Vault,
  notes: readonly string[],
): Promise<readonly VaultFile[]> {
  if (!(await isSettled(vault)) || !vault.index.isComplete) {
    return [];
  }
  return unlinkedAttachments(vault.index, notes);
}

async function isSettled(vault: Pick<Vault, "settled">): Promise<boolean> {
  return settledWithin(vault, SETTLE_LIMIT_MS);
}

async function settledWithin(
  vault: Pick<Vault, "settled">,
  limitMs: number,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), limitMs);
  });
  try {
    return await Promise.race([vault.settled(true).then(() => true), limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Asks unless the setting says `always`; Always and Never Delete also stop the asking. */
async function offerDeletion(ctx: Context, plan: Plan): Promise<void> {
  if (plan.mode !== "always") {
    // The buttons are translated, so the answer is compared with the same text.
    const deleteNow = t("Delete");
    const always = t("Always Delete");
    const never = t("Never Delete");
    const answer = await ctx.dialogs.ask(question(plan.files), [
      deleteNow,
      always,
      never,
    ]);
    if (answer === never || answer === always) {
      const mode = answer === never ? "never" : "always";
      await ctx.settings.access.update(SETTING, mode, plan.resource);
    }
    if (answer !== deleteNow && answer !== always) {
      return;
    }
  }
  for (const file of await stillFreed(plan)) {
    await trash(ctx, file);
  }
}

/**
 * The planned files that are still freed. While the question was open a note
 * may have begun to link one, or a deleted note been restored. The deleted
 * notes' own links are gone from the index by now, so the plan is checked, not
 * made again.
 */
async function stillFreed(plan: Plan): Promise<readonly VaultFile[]> {
  const { index } = plan.vault;
  if (!(await isSettled(plan.vault)) || !index.isComplete) {
    return [];
  }
  // A restored note is listed anew, so its links count again.
  const gone = [...plan.notes].filter(([path, deleted]) => {
    const listed = index.file(path);
    return listed === undefined || listed === deleted;
  });
  const present = plan.files.filter(
    (file) => index.file(file.path)?.uri === file.uri,
  );
  return onlyLinkedFrom(index, present, new Set(gone.map(([path]) => path)));
}

/** One file to the trash; a failure is reported and the others still go. */
async function trash(ctx: Context, file: VaultFile): Promise<void> {
  try {
    await ctx.workspace.files.remove(file.uri, { trash: true });
  } catch (error) {
    ctx.dialogs.error(
      t("Could not delete {0}: {1}", file.path, messageOf(error)),
    );
  }
}

function question(files: readonly VaultFile[]): string {
  const shown = files.slice(0, 5).map((file) => file.path);
  const more = files.length - shown.length;
  const names = shown.join(", ");
  if (files.length === 1) {
    return t("Delete 1 attachment that no other note uses? {0}", names);
  }
  return more > 0
    ? t(
        "Delete {0} attachments that no other note uses? {1} and {2} more",
        files.length,
        names,
        more,
      )
    : t(
        "Delete {0} attachments that no other note uses? {1}",
        files.length,
        names,
      );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

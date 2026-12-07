import {
  foldPropertyName,
  planPropertyRename,
  type PropertyRenameSkip,
} from "../../markdown/properties/vault-rename";
import { validPropertyName } from "../../markdown/properties/types";
import { SourceCoordinates } from "../../shared/document/coordinates";
import type { Dialogs, HostDocuments } from "../../shared/host";
import type { Vault, VaultFile } from "../vault/api";
import { t } from "@workshop/l10n";
import { countedNotes, hasProperty } from "./view-notes";
import { reportRename, type RenameOutcome } from "./rename-report";

export interface RenameServices {
  dialogs: Pick<Dialogs, "input" | "ask" | "inform" | "error">;
  hostDocuments: Pick<HostDocuments, "open" | "apply">;
  /** Move the type chosen for the old name to the new one. */
  moveType(root: string, from: string, to: string): Promise<void>;
}

/** The notes a rename was previewed with, fixed before the reader confirms. */
interface Candidates {
  /** Counted notes whose indexed properties have the name. */
  readonly named: readonly VaultFile[];
  /** Counted notes whose properties the index could not read: checked too. */
  readonly unreadable: readonly VaultFile[];
}

/**
 * Rename a property in every note of the vault that has it, as Obsidian's
 * All Properties does. The notes are those the index lists once it has
 * caught up, fixed when the reader confirms; each is read again as it is
 * edited, and left alone, and listed, when it cannot be renamed safely.
 */
export async function renamePropertyInVault(
  services: RenameServices,
  vault: Vault,
  property: { key: string; name: string },
): Promise<void> {
  await vault.settled();
  const candidates = candidatesFor(vault, property.key);
  if (candidates.named.length === 0) {
    services.dialogs.inform(
      t("No note in this vault has the property {0}.", property.name),
    );
    return;
  }
  const name = await askNewName(services.dialogs, property.name);
  if (
    name === undefined ||
    !(await confirmRename(services.dialogs, {
      from: property.name,
      to: name,
      count: candidates.named.length,
    }))
  ) {
    return;
  }
  const outcome = await renameIn(
    services,
    [...candidates.named, ...candidates.unreadable],
    property.key,
    name,
  );
  reportRename(services.dialogs, { from: property.name, to: name, outcome });
  await moveTypeWhenUnused(services, vault, {
    from: property.name,
    to: name,
    outcome,
    candidates,
  });
}

/** Ask before writing, with the number of notes the rename was previewed on. */
async function confirmRename(
  dialogs: RenameServices["dialogs"],
  { from, to, count }: { from: string; to: string; count: number },
): Promise<boolean> {
  const message =
    count === 1
      ? t("Rename the property {0} to {1} in {2} note?", from, to, count)
      : t("Rename the property {0} to {1} in {2} notes?", from, to, count);
  return (await dialogs.ask(message, [t("Rename")])) !== undefined;
}

function candidatesFor(vault: Vault, key: string): Candidates {
  const named: VaultFile[] = [];
  const unreadable: VaultFile[] = [];
  for (const file of countedNotes(vault.index)) {
    const metadata = vault.index.metadata(file.path);
    if (hasProperty(metadata?.frontmatter, key)) {
      named.push(file);
    } else if (hasUnreadableProperties(metadata)) {
      unreadable.push(file);
    }
  }
  return { named, unreadable };
}

/**
 * A note whose header the index found but could not parse has
 * `frontmatter: undefined`: its keys are unknown, so it may have the name.
 */
function hasUnreadableProperties(
  metadata: { frontmatter?: Record<string, unknown> } | undefined,
): boolean {
  return (
    metadata !== undefined &&
    Object.hasOwn(metadata, "frontmatter") &&
    metadata.frontmatter === undefined
  );
}

function askNewName(
  dialogs: RenameServices["dialogs"],
  name: string,
): Promise<string | undefined> {
  return dialogs.input({
    prompt: t("Rename the property {0} in every note of this vault", name),
    value: name,
    validate: (value) => {
      if (!validPropertyName(value)) {
        return t("A property name cannot be empty or span lines.");
      }
      return value === name ? t("Enter a different name.") : undefined;
    },
  });
}

async function renameIn(
  services: RenameServices,
  files: readonly VaultFile[],
  key: string,
  name: string,
): Promise<RenameOutcome> {
  const outcome: RenameOutcome = {
    renamed: [],
    skipped: [],
    failed: [],
    unsaved: [],
  };
  for (const file of files) {
    const result = await renameInNote(services, file, key, name);
    if (typeof result === "object") {
      outcome.skipped.push({ path: file.path, reason: result.skip });
    } else if (result !== "unchanged") {
      outcome[result].push(file.path);
    }
  }
  return outcome;
}

type NoteResult =
  "renamed" | "unchanged" | "failed" | "unsaved" | { skip: PropertyRenameSkip };

/**
 * Rename in one note. A note that had no unsaved changes is saved afterwards,
 * as a heading rename's link updates are; one with unsaved changes is left
 * for its writer to save.
 */
async function renameInNote(
  services: RenameServices,
  file: VaultFile,
  key: string,
  name: string,
): Promise<NoteResult> {
  try {
    const document = await services.hostDocuments.open(file.uri);
    // `apply` takes offsets in the text with LF line ends, and the plan is
    // made from the document's text now, with no await before it applies.
    const text = new SourceCoordinates(document.getText()).editor.toString();
    const plan = planPropertyRename(text, key, name);
    if (plan.type !== "edit") {
      return plan.type === "skip" ? { skip: plan.reason } : "unchanged";
    }
    const isClean = !document.isDirty;
    if (!(await services.hostDocuments.apply(document, plan.changes))) {
      return "failed";
    }
    const isSaved = !isClean || (await document.save().catch(() => false));
    return isSaved ? "renamed" : "unsaved";
  } catch {
    return "failed";
  }
}

/**
 * Move the old name's type to the new name once no note of the vault keeps
 * the old name: not one skipped or failed, not one the rename did not cover
 * (an excluded note), nor one whose properties could not be read. A
 * case-only rename keeps its type, which is stored by folded name.
 */
async function moveTypeWhenUnused(
  services: RenameServices,
  vault: Vault,
  rename: {
    from: string;
    to: string;
    outcome: RenameOutcome;
    candidates: Candidates;
  },
): Promise<void> {
  const { from, to, outcome } = rename;
  const key = foldPropertyName(from);
  if (outcome.renamed.length + outcome.unsaved.length === 0) {
    return;
  }
  if (key === foldPropertyName(to) || isStillUsed(vault, key, rename)) {
    return;
  }
  await services.moveType(vault.index.root, from, to);
}

function isStillUsed(
  vault: Vault,
  key: string,
  { outcome, candidates }: { outcome: RenameOutcome; candidates: Candidates },
): boolean {
  if (
    outcome.failed.length > 0 ||
    outcome.skipped.some((skip) => skip.reason !== "missing")
  ) {
    return true;
  }
  const covered = new Set(
    [...candidates.named, ...candidates.unreadable].map((file) => file.path),
  );
  return vault.index
    .files()
    .some(
      (file) =>
        !covered.has(file.path) &&
        hasProperty(vault.index.metadata(file.path)?.frontmatter, key),
    );
}

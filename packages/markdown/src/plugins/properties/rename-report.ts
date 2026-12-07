import type { PropertyRenameSkip } from "../../markdown/properties/vault-rename";
import type { Dialogs } from "../../shared/host";
import { t } from "@workshop/l10n";

/** What a rename across the vault did to each note, by vault path. */
export interface RenameOutcome {
  /** Renamed, and saved when the note had no unsaved changes before. */
  renamed: string[];
  skipped: { path: string; reason: PropertyRenameSkip }[];
  /** The edit could not be applied: the note is unchanged. */
  failed: string[];
  /** Renamed in the open document, but saving it failed. */
  unsaved: string[];
}

/**
 * Tell the reader what the rename did: one message for the notes renamed,
 * and one for each kind of note left alone or not saved, naming the notes.
 */
export function reportRename(
  dialogs: Pick<Dialogs, "inform" | "error">,
  report: { from: string; to: string; outcome: RenameOutcome },
): void {
  const { from, to, outcome } = report;
  const count = outcome.renamed.length + outcome.unsaved.length;
  if (count > 0) {
    dialogs.inform(
      count === 1
        ? t("Renamed the property {0} to {1} in {2} note.", from, to, count)
        : t("Renamed the property {0} to {1} in {2} notes.", from, to, count),
    );
  }
  for (const reason of SKIP_ORDER) {
    const paths = outcome.skipped
      .filter((skip) => skip.reason === reason)
      .map((skip) => skip.path);
    if (paths.length > 0) {
      dialogs.error(skipMessage(reason, { from, to, paths: paths.join(", ") }));
    }
  }
  if (outcome.failed.length > 0) {
    dialogs.error(
      t(
        "Could not rename the property in {0}; they are unchanged.",
        outcome.failed.join(", "),
      ),
    );
  }
  if (outcome.unsaved.length > 0) {
    dialogs.error(
      t(
        "Renamed the property in {0}, but could not save them.",
        outcome.unsaved.join(", "),
      ),
    );
  }
}

const SKIP_ORDER: readonly PropertyRenameSkip[] = [
  "collision",
  "ambiguous",
  "invalid",
  "unwritable",
  "unpreviewed",
  "missing",
];

function skipMessage(
  reason: PropertyRenameSkip,
  { from, to, paths }: { from: string; to: string; paths: string },
): string {
  switch (reason) {
    case "collision":
      return t("Skipped {0}: they already have a property {1}.", paths, to);
    case "ambiguous":
      return t(
        "Skipped {0}: they have {1} more than once, in different letter case.",
        paths,
        from,
      );
    case "invalid":
      return t("Skipped {0}: their properties are not valid YAML.", paths);
    case "unwritable":
      return t(
        "Skipped {0}: {1} cannot be written in their properties as they are laid out.",
        paths,
        to,
      );
    case "unpreviewed":
      return t(
        "Skipped {0}: they have {1}, but their properties could not be read when you confirmed.",
        paths,
        from,
      );
    case "missing":
      return t(
        "Skipped {0}: they no longer have the property {1}.",
        paths,
        from,
      );
  }
}

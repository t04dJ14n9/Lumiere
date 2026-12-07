import { foldPropertyName } from "../../markdown/properties/vault-rename";
import { fuzzyMatch } from "../../shared/fuzzy";
import type { Dialogs, PickItem } from "../../shared/host";
import { isMarkdownPath } from "../../shared/vault-path";
import type { VaultFile, VaultIndex } from "../vault/api";
import { t } from "@workshop/l10n";

/**
 * The notes All Properties counts: Markdown notes not excluded, as the Tags
 * view and search leave excluded files out.
 */
export function countedNotes(index: VaultIndex): VaultFile[] {
  return index
    .files()
    .filter((file) => !file.excluded && isMarkdownPath(file.path));
}

/** Whether a note's indexed properties include the folded name `key`. */
export function hasProperty(
  values: Record<string, unknown> | undefined,
  key: string,
): boolean {
  return Object.keys(values ?? {}).some(
    (name) => foldPropertyName(name) === key,
  );
}

/** The counted notes with the property, from the index: no file is read. */
export function notesWithProperty(index: VaultIndex, key: string): VaultFile[] {
  return countedNotes(index).filter((file) =>
    hasProperty(index.metadata(file.path)?.frontmatter, key),
  );
}

/** Ask which note with the property to open; `undefined` when dismissed. */
export async function pickPropertyNote(
  dialogs: Pick<Dialogs, "pick">,
  index: VaultIndex,
  row: { key: string; name: string },
): Promise<VaultFile | undefined> {
  const items: PickItem<VaultFile>[] = notesWithProperty(index, row.key)
    .map((file) => ({ label: file.path, value: file }))
    .sort((left, right) => left.label.localeCompare(right.label));
  const selected = await dialogs.pick({
    placeholder:
      items.length === 1
        ? t("{0} — {1} note", row.name, items.length)
        : t("{0} — {1} notes", row.name, items.length),
    items: (query) =>
      items
        .flatMap((item) => {
          const match = fuzzyMatch(query, item.label);
          return match ? [{ item, score: match.score }] : [];
        })
        .sort((left, right) => right.score - left.score)
        .map(({ item }) => item),
  });
  return selected?.item?.value;
}

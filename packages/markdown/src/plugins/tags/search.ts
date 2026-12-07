import { tagMatches } from "../../markdown/tags/grammar";
import { fuzzyMatch } from "../../shared/fuzzy";
import type { Dialogs, PickItem } from "../../shared/host";
import type { VaultFile, VaultIndex } from "../vault/api";
import { t } from "@workshop/l10n";
import { vaultTags } from "./tree";

/** Metadata already includes YAML and footnote tags; no file reads are needed. */
export function taggedNotes(
  vault: VaultIndex,
  tag: string,
): PickItem<VaultFile>[] {
  return vault
    .files()
    .filter((file) => !file.excluded && /\.(md|markdown)$/i.test(file.path))
    .flatMap((file) => {
      const tags = [
        ...new Set(
          vault
            .metadata(file.path)
            ?.tags.map((item) => item.tag)
            .filter((value) => tagMatches(value, tag)) ?? [],
        ),
      ];
      return tags.length
        ? [
            {
              label: file.path,
              description: tags.map((value) => "#" + value).join(", "),
              value: file,
            },
          ]
        : [];
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}
export function filterTagNotes(
  items: readonly PickItem<VaultFile>[],
  query: string,
): PickItem<VaultFile>[] {
  return items
    .flatMap((item) => {
      const match = fuzzyMatch(
        query,
        `${item.label} ${item.description ?? ""}`,
      );
      return match ? [{ item, score: match.score }] : [];
    })
    .sort(
      (a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label),
    )
    .map((value) => value.item);
}

/**
 * Ask for one of the vault's tags, narrowed as the reader types; `undefined`
 * when dismissed. With nothing typed the tags are in the view's default
 * order, most used first. The list is the index's tags when it opens: tags
 * indexed after that show the next time.
 */
export async function pickTag(
  dialogs: Pick<Dialogs, "pick" | "inform">,
  vault: VaultIndex,
): Promise<string | undefined> {
  const items = vaultTags(vault).map((tag) => ({
    label: `#${tag.tag}`,
    description: String(tag.count),
    value: tag.tag,
  }));
  if (items.length === 0) {
    dialogs.inform(t("No tags in this vault yet."));
    return undefined;
  }
  const selected = await dialogs.pick({
    placeholder: t("Find a tag in this vault"),
    items: (query) => filterTags(items, query.replace(/^#/, "")),
  });
  return selected?.item?.value;
}

/** The tags a query matches, best match first; ties keep the given order. */
export function filterTags(
  items: readonly PickItem<string>[],
  query: string,
): PickItem<string>[] {
  return items
    .flatMap((item, order) => {
      const match = fuzzyMatch(query, item.value);
      return match ? [{ item, order, score: match.score }] : [];
    })
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((value) => value.item);
}

/** Ask which note with the tag to open; `undefined` when dismissed. */
export async function pickTaggedNote(
  dialogs: Pick<Dialogs, "pick">,
  vault: VaultIndex,
  tag: string,
): Promise<VaultFile | undefined> {
  const items = taggedNotes(vault, tag);
  const selected = await dialogs.pick({
    placeholder:
      items.length === 1
        ? t("#{0} — {1} note", tag, items.length)
        : t("#{0} — {1} notes", tag, items.length),
    items: (query) => filterTagNotes(items, query),
  });
  return selected?.item?.value;
}

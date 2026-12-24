import { withoutNoteExtension } from "../../shared/vault-path";
import { shownName } from "./link-resolver";
import { propertiesObject } from "./property-values";
import { linkLabel } from "./text";
import type { BaseNoteEntry } from "./types";
import { list, num, str, type RuntimeVal } from "./values";

const fullName = (entry: BaseNoteEntry) =>
  entry.extension ? `${entry.basename}.${entry.extension}` : entry.basename;

export function folderOfPath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  return slash >= 0 ? normalized.slice(0, slash) : "/";
}

/**
 * Links of `entry`, which start at place `at` of its `links`, each shown as
 * its alias or `Note > Heading`.
 */
function writtenLinks(
  entry: BaseNoteEntry,
  targets: readonly string[],
  at: number,
): RuntimeVal {
  return list(
    targets.map((target, index) => ({
      kind: "link",
      target,
      display: str(entry.linkLabels?.[at + index] ?? linkLabel(target)),
    })),
  );
}

function backlink(path: string): RuntimeVal {
  const name = withoutNoteExtension(path.slice(path.lastIndexOf("/") + 1));
  return { kind: "link", target: path, display: str(name) };
}

const FIELDS: Record<string, (entry: BaseNoteEntry) => RuntimeVal> = {
  file: (entry) => ({ kind: "file", entry }),
  name: (entry) => str(shownName(entry)),
  basename: (entry) => str(entry.basename),
  fullname: (entry) => str(fullName(entry)),
  path: (entry) => str(entry.path),
  folder: (entry) => str(folderOfPath(entry.path)),
  ext: (entry) => str(entry.extension.toLowerCase()),
  size: (entry) => num(entry.size),
  mtime: (entry) => ({ kind: "date", ms: entry.mtime, dateOnly: false }),
  ctime: (entry) => ({ kind: "date", ms: entry.ctime, dateOnly: false }),
  tags: (entry) => ({
    kind: "list",
    tags: true,
    items: entry.tags.map((value) => ({ kind: "tag", value })),
  }),
  links: (entry) => writtenLinks(entry, entry.links, 0),
  embeds: (entry) =>
    writtenLinks(entry, entry.embeds, entry.links.length - entry.embeds.length),
  backlinks: (entry) => list(entry.backlinks.map(backlink)),
  properties: propertiesObject,
};

export function hasFileField(field: string): boolean {
  return Object.hasOwn(FIELDS, field.toLowerCase());
}

export function readFileField(
  entry: BaseNoteEntry,
  field: string,
): RuntimeVal | undefined {
  return hasFileField(field) ? FIELDS[field.toLowerCase()]!(entry) : undefined;
}

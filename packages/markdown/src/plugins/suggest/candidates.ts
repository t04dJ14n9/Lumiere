import type { VaultIndex, VaultFile } from "../vault/api";
import type { NoteBlock } from "../../markdown/metadata/note-blocks";
import type { PdfSection } from "../../shared/pdf-outlines";
import { tagTree } from "../../markdown/tags/tree";
import { nameOf, withoutNoteExtension } from "../../shared/vault-path";
import { SourceCoordinates } from "../../shared/document/coordinates";
import { t } from "@workshop/l10n";
export type Value =
  | { kind: "literal"; text: string }
  | { kind: "file"; target: VaultFile; alias?: string }
  | {
      kind: "block";
      target: VaultFile;
      id: string;
      /**
       * Where a block without an id gets this one, with what goes before, in
       * the editor's text: both the editor and `hostDocuments.apply` take its
       * offsets, where a CRLF line break counts once.
       */
      newId?: { at: number; before: string; insert: string };
    }
  | {
      kind: "heading";
      target: VaultFile;
      text: string;
      /** The heading line's own text, where `text` leaves marks out. */
      written?: string;
      level: number;
      /** The headings above it as typed in a nested subpath (`H1#Sub`). */
      parents?: readonly string[];
    }
  /** A bookmark of a PDF: `[[paper.pdf#page=5|Methods]]`. */
  | { kind: "pdfSection"; target: VaultFile; page: number; title: string };
export interface Candidate {
  label: string;
  detail: string;
  value: Value;
  /** What the query matches: the label, or a tag lower-cased. */
  text: string;
  /** A note's path without `.md`, matched a point lower than its name. */
  path?: string;
  /**
   * A note's path with `.md`, matched last, and only for a query that holds
   * a `.`: `progress.md` (as a Markdown link names it) still finds `progress`.
   */
  withExtension?: string;
  /** How much lower it ranks: an excluded note ranks 10 lower. */
  penalty: number;
  /** A block matches when its text has every word of the query. */
  words?: boolean;
  /** Where a block is in its note, in editor offsets, when its text was read. */
  range?: { from: number; to: number };
  order: string;
}
/**
 * A suggestion, matching a query on its own text as in Obsidian: a note on
 * its name, else on its path; an alias, heading or tag on its text, never
 * on its detail.
 */
export function candidate(
  label: string,
  detail: string,
  value: Value,
  options: Partial<
    Pick<
      Candidate,
      "text" | "path" | "withExtension" | "penalty" | "words" | "range"
    >
  > = {},
): Candidate {
  return {
    label,
    detail,
    value,
    text: options.text ?? label,
    penalty: options.penalty ?? 0,
    ...(options.path !== undefined && { path: options.path }),
    ...(options.withExtension !== undefined && {
      withExtension: options.withExtension,
    }),
    ...(options.words && { words: true }),
    ...(options.range && { range: options.range }),
    order: candidateOrder(value),
  };
}
function candidateOrder(value: Value): string {
  if (value.kind === "literal" || value.kind === "heading") {
    return value.text;
  }
  return value.target.path;
}
export function fileCandidates(
  vault: VaultIndex,
  file: VaultFile,
  kind: "link" | "heading" | "block",
): Candidate[] {
  const metadata = vault.metadata(file.path);
  if (kind === "heading") {
    return (metadata?.headings ?? []).map(({ heading, written, level }) =>
      candidate(heading, `H${level} · ${file.path}`, {
        kind: "heading",
        target: file,
        text: heading,
        ...(written !== undefined && { written }),
        level,
      }),
    );
  }
  if (kind === "block") {
    return Object.values(metadata?.blocks ?? {}).map(({ id, text }) =>
      candidate(
        id,
        `${text.slice(0, 512)} · ${file.path}`,
        { kind: "block", target: file, id },
        { text: text.slice(0, 512), words: true },
      ),
    );
  }
  const penalty = file.excluded ? 10 : 0;
  const hideExtension = file.extension.toLowerCase() === "md";
  return [
    candidate(
      hideExtension ? file.basename : nameOf(file.path),
      file.path,
      { kind: "file", target: file },
      {
        path: hideExtension ? withoutNoteExtension(file.path) : file.path,
        ...(hideExtension && { withExtension: file.path }),
        penalty,
      },
    ),
    ...(metadata?.aliases ?? []).map((alias) =>
      candidate(
        alias,
        file.path,
        { kind: "file", target: file, alias },
        { penalty },
      ),
    ),
  ];
}
/** A note's aliases, offered as the display text of a link to it. */
export function aliasCandidates(vault: VaultIndex, path: string): Candidate[] {
  return (vault.metadata(path)?.aliases ?? []).map((alias) =>
    candidate(alias, path, { kind: "literal", text: alias }),
  );
}
const byName = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
}).compare;

/**
 * The bookmarks of a PDF, offered after `[[paper.pdf#`. A PDF has no headings
 * in the vault, so these stand in for them, matched on their title.
 */
export function pdfSectionCandidates(
  file: VaultFile,
  sections: readonly PdfSection[],
): Candidate[] {
  return sections.map(({ title, page }) =>
    candidate(title, t("p.{0} · {1}", page, file.path), {
      kind: "pdfSection",
      target: file,
      page,
      title,
    }),
  );
}

/**
 * Every tag in the vault, as Obsidian suggests them: parents too (`#a` for
 * `#a/b`), case variants under the most used spelling, by name; the query
 * matches a tag lower-cased.
 */
export function tagCandidates(vault: VaultIndex): Candidate[] {
  const notes = vault
    .files()
    .filter((file) => !file.excluded)
    .map((file) => ({
      id: file.path,
      tags: (vault.metadata(file.path)?.tags ?? []).map(({ tag }) =>
        tag.replace(/^#/, ""),
      ),
    }));
  return tagTree(notes, false, false)
    .sort((a, b) => byName(a.tag, b.tag))
    .map(({ tag, count }) =>
      candidate(
        tag,
        t("{0} occurrences", count),
        { kind: "literal", text: tag },
        { text: tag.toLowerCase() },
      ),
    );
}

/** A fresh id for a block, as Obsidian makes them: six hex digits. */
function newBlockId(taken: ReadonlySet<string>): string {
  for (;;) {
    const id = Math.floor(Math.random() * 0x1000000)
      .toString(16)
      .padStart(6, "0");
    if (!taken.has(id)) {
      return id;
    }
  }
}

/**
 * Every block of a note, as Obsidian offers them after `[[Note#^`: one with
 * an id links to it; one without gets a fresh id when picked.
 */
export function noteBlockCandidates(
  file: VaultFile,
  source: string,
  blocks: readonly NoteBlock[],
): Candidate[] {
  const taken = new Set(blocks.flatMap((block) => block.id ?? []));
  const coordinates = new SourceCoordinates(source);
  // Metadata can lag the text it is read with; a block past the text's end
  // would get its id at the end, clamped there, in whatever block is last.
  const present = blocks.filter((block) => block.idAt <= source.length);
  return present.map((block) => {
    const label = block.text.replace(/\s*\n\s*/gu, " ").slice(0, 512);
    const id = block.id ?? newBlockId(taken);
    taken.add(id);
    const value: Value = block.id
      ? { kind: "block", target: file, id }
      : {
          kind: "block",
          target: file,
          id,
          newId: {
            ...idPlace(coordinates, block),
            insert: `${block.idBefore}^${id}`,
          },
        };
    return candidate(
      block.id ? `${label} ^${block.id}` : label,
      file.path,
      value,
      {
        text: block.text.slice(0, 512),
        words: true,
        range: {
          from: coordinates.toEditor(block.from),
          to: coordinates.toEditor(block.to),
        },
      },
    );
  });
}

/** Where `block`'s new id goes, and the text before it, in editor offsets. */
function idPlace(
  coordinates: SourceCoordinates,
  block: NoteBlock,
): { at: number; before: string } {
  const at = coordinates.toEditor(block.idAt);
  const from = Math.max(coordinates.toEditor(block.from), at - 32);
  return { at, before: coordinates.editor.sliceString(from, at) };
}

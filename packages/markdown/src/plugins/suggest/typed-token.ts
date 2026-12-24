import type { NoteMetadata, Position } from "../../markdown/metadata";
import { linkpathOf, vaultLinks } from "../../markdown/metadata/linkpaths";
import { withoutNoteExtension } from "../../shared/vault-path";
import type { VaultIndex } from "../vault/api";
import type { Candidate } from "./candidates";
import type { Query } from "./protocol";
import { t } from "@workshop/l10n";

/** Where the list was asked for; `line` is the caret's, counted from 0. */
interface Typing {
  source: string;
  line: number | undefined;
}

/**
 * `entries` without the one equal to the query when the only place it is
 * written is where it is being typed: the live overlay indexes that token,
 * and its exact match would rank above what the user is typing towards
 * (BH-041, BH-042). A tag with nothing longer to finish stays, so Enter adds
 * its space.
 */
export function withoutTypedToken(
  vault: VaultIndex,
  entries: readonly Candidate[],
  source: string,
  request: Query,
): readonly Candidate[] {
  const query = request.query.toLowerCase();
  if (!query || (request.kind !== "link" && request.kind !== "tag")) {
    return entries;
  }
  const typing = { source, line: request.line };
  const isTag = request.kind === "tag";
  const hasLonger =
    isTag &&
    entries.some(
      ({ value }) =>
        value.kind === "literal" &&
        value.text.length > query.length &&
        value.text.toLowerCase().startsWith(query),
    );
  return entries.filter(({ value, detail }) => {
    if (value.kind !== "literal" || value.text.toLowerCase() !== query) {
      return true;
    }
    if (isTag) {
      return (
        !hasLonger ||
        !isOnlyWhereTyped(vault, typing, (note) => tagUses(note, query))
      );
    }
    return (
      detail !== t("Unresolved link") ||
      !isOnlyWhereTyped(vault, typing, (note) => linkUses(note, value.text))
    );
  });
}

/** The uses of a tag and of the tags under it, as the tag list counts them. */
function tagUses(note: NoteMetadata, tag: string): Position[] {
  return note.tags
    .filter((use) => {
      const written = use.tag.replace(/^#/, "").toLowerCase();
      return written === tag || written.startsWith(`${tag}/`);
    })
    .map((use) => use.position);
}

function linkUses(note: NoteMetadata, text: string): Position[] {
  return vaultLinks(note)
    .filter((link) => withoutNoteExtension(linkpathOf(link)!) === text)
    .map((link) => link.position);
}

/** Whether the vault's one use is in the note being typed in, at the caret. */
function isOnlyWhereTyped(
  vault: VaultIndex,
  { source, line }: Typing,
  usesIn: (note: NoteMetadata) => Position[],
): boolean {
  let only: Position | undefined;
  for (const file of vault.files()) {
    const note = vault.metadata(file.path);
    for (const use of note && !file.excluded ? usesIn(note) : []) {
      if (only || file.path !== source) {
        return false;
      }
      only = use;
    }
  }
  return (
    only !== undefined &&
    (line === undefined || (only.start.line <= line && line <= only.end.line))
  );
}

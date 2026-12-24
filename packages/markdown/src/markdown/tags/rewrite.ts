/** A tag rename in one note: its body tags and its tags property. */
import { metadata } from "../metadata";
import { tagMatches } from "./grammar";
import { renameTagProperty } from "./property";
import { renamedTag } from "./rename";

export interface NoteTagChange {
  /** By offsets in the note as given. */
  edits: { from: number; to: number; insert: string }[];
  /** Tag names below the renamed one that changed, every level, lower-cased. */
  nested: string[];
}

/** The tags written in the note's text, at the offset of their `#`. */
function bodyTags(source: string): { tag: string; at: number }[] {
  return metadata(source).tags.flatMap(({ tag, position }) => {
    const { start, end } = position;
    // A property's tag is placed on the whole header, not on a `#`.
    return source.slice(start.offset, end.offset) === `#${tag}`
      ? [{ tag, at: start.offset }]
      : [];
  });
}

/** `source` with the edits, joined once: a note can hold thousands. */
function withEdits(source: string, edits: NoteTagChange["edits"]): string {
  const parts: string[] = [];
  let end = 0;
  // Footnote definitions are read after the rest, so not in order.
  for (const edit of [...edits].sort((a, b) => a.from - b.from)) {
    parts.push(source.slice(end, edit.from), edit.insert);
    end = edit.to;
  }
  return parts.join("") + source.slice(end);
}

function levelsBelow(tags: readonly string[], from: string): string[] {
  const depth = from.split("/").length;
  const names = tags.flatMap((tag) => {
    // An empty segment is no name: `a/` has none below `a`.
    const below = tag.toLowerCase().split("/").slice(depth).filter(Boolean);
    return below.map((_, index) => below.slice(0, index + 1).join("/"));
  });
  return [...new Set(names)];
}

/**
 * The edits that rename `from`, and the tags below it, to `to`; undefined
 * when the note needs none. `blocked` when the note cannot be changed without
 * damaging it, so that none of it is.
 */
export function renameTagsInNote(
  source: string,
  from: string,
  to: string,
): NoteTagChange | "blocked" | undefined {
  const property = renameTagProperty(source, from, to);
  if (property === "blocked") {
    return "blocked";
  }
  const body = bodyTags(source);
  const names = body.map(({ tag }) => renamedTag(tag, from, to) ?? tag);
  const edits = body.flatMap(({ tag, at }, index) =>
    names[index] === tag
      ? []
      : [{ from: at + 1, to: at + 1 + tag.length, insert: names[index]! }],
  );
  // A new name can change how the text around it reads (`_#a_` to `a_`).
  const reads = edits.length
    ? bodyTags(withEdits(source, edits)).map(({ tag }) => tag)
    : names;
  if (reads.join(" ") !== names.join(" ")) {
    return "blocked";
  }
  const all = [...edits, ...(property?.edits ?? [])];
  if (all.length === 0) {
    return undefined;
  }
  const renamed = [...body.map(({ tag }) => tag), ...(property?.tags ?? [])];
  return {
    edits: all,
    nested: levelsBelow(
      renamed.filter((tag) => tagMatches(tag, from)),
      from,
    ),
  };
}

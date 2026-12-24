import { Text } from "@codemirror/state";
import { markdownParser } from "../../markdown/dialect";
import { definitionsByLabel } from "../../markdown/metadata/footnote-extract";
import { footnotes, type Footnote } from "../../markdown/metadata/footnotes";
import { definitionMarker } from "../../markdown/metadata/footnote-definitions";

export interface FootnoteReplacement {
  from: number;
  to: number;
  id: string;
  note: Footnote;
  /** It starts where the previous reference ends (`[^30][^31]`). */
  follows: boolean;
}

/** Resolve against the owning note, then substitute opaque placeholders before HTML rendering. */
export function prepareFootnotes(
  source: string,
  document: Text,
  // The rendered block's line, or a table cell's own offset in the note.
  at: number | { offset: number },
  nonce: string,
) {
  if (!source.includes("[^") && !source.includes("^[")) {
    return { replacements: [], displaySource: source };
  }
  const registry = footnotes(document);
  const labelled = definitionsByLabel(registry.definitions);
  let local: ReturnType<typeof footnotes> | undefined;
  const base =
    typeof at === "number"
      ? document.line(Math.min(document.lines, at + 1)).from
      : at.offset;
  const replacements: FootnoteReplacement[] = [];
  markdownParser.parse(source).iterate({
    enter(node) {
      if (node.name !== "FootnoteRef" && node.name !== "InlineFootnote") {
        return;
      }
      // A table cell's text starts mid-line: nothing in it opens a definition.
      if (typeof at === "number" && opensDefinition(source, node.from)) {
        return false;
      }
      const label = source.slice(node.from + 2, node.to - 1);
      const note =
        node.name === "FootnoteRef"
          ? labelled.get(label)
          : (registry.references.get(
              noteOffset(document, base, source, node.from),
            ) ??
            (local ??= footnotes(Text.of(source.split("\n")))).references.get(
              node.from,
            ));
      if (!note) {
        return false;
      }
      const id = `fn-${nonce}-${replacements.length}`;
      const previous = replacements[replacements.length - 1];
      replacements.push({
        from: node.from,
        to: node.to,
        id,
        note,
        follows: previous?.to === node.from,
      });
      return false;
    },
  });
  let displaySource = source;
  for (const replacement of [...replacements].reverse()) {
    displaySource =
      displaySource.slice(0, replacement.from) +
      `<sup data-mw-footnote="${replacement.id}"></sup>` +
      displaySource.slice(replacement.to);
  }
  return { replacements, displaySource };
}

/** A quoted block renders its definitions' lines too: their markers. */
function opensDefinition(source: string, at: number): boolean {
  const start = source.lastIndexOf("\n", at) + 1;
  const end = source.indexOf("\n", at);
  const line = source.slice(start, end < 0 ? undefined : end);
  return definitionMarker(line) === at - start;
}

/** A table cell renders `\|` as `|`: where `position` of its text is in the note. */
function noteOffset(
  document: Text,
  base: number,
  source: string,
  position: number,
): number {
  const written = document.sliceString(base, base + position * 2);
  let offset = 0;
  for (let index = 0; index < position; index++) {
    if (source[index] === "|" && written[offset] === "\\") {
      offset++;
    }
    offset++;
  }
  return base + offset;
}

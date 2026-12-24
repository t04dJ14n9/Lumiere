import type { Text } from "@codemirror/state";
import { footnoteRegistry } from "./footnote-extract";
import type { Footnotes } from "./footnote-extract";
export type { Footnotes, Footnote } from "./footnote-extract";
/**
 * A note's footnotes, cached per document. Live Preview asks for them while
 * drawing a reference, so they must not cost the rest of the note's
 * metadata (links, tags, headings, blocks), which took ten times as long.
 */
export function footnotes(doc: Text): Footnotes {
  return footnoteRegistry(doc);
}

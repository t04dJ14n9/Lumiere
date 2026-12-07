import type { PropertyEdit } from "../../markdown/properties";
import {
  propertyEditedText,
  textReplacement,
} from "../../markdown/properties/edited-text";
import { headerParts } from "../../markdown/properties/header-parts";
import { SourceCoordinates } from "../../shared/document/coordinates";
import type {
  HostDocument,
  HostDocuments,
  SourceEdit,
} from "../../shared/host";

/**
 * A note's text with LF line ends: the text the view's sheet and
 * `hostDocuments.apply` count offsets in.
 */
export function editorText(source: string): string {
  return new SourceCoordinates(source).editor.toString();
}

/** The frontmatter block of LF text, or "" when it has none. */
export function headerOf(text: string): string {
  return headerParts(text)?.raw ?? "";
}

/**
 * Where a change can no longer alter the frontmatter, in the source's own
 * offsets: the end of the block, or, for a note without one, past where an
 * opening fence would be.
 */
export function headerReach(source: string): number {
  const header = headerParts(source);
  if (header) {
    // A closer at the very end stops being one when text is typed after it.
    return header.end === source.length && !source.endsWith("\n")
      ? header.end + 1
      : header.end;
  }
  // A fence with no closer becomes a block once one is typed below it.
  return /^\uFEFF?---\r?\n/.test(source) ? Infinity : 8;
}

/** Whether every change lies past `reach`, so the frontmatter is as it was. */
export function spareHeader(
  changes: readonly SourceEdit[] | undefined,
  reach: number,
): boolean {
  return !!changes && changes.every((change) => change.from >= reach);
}

/**
 * Apply one of the view's edits to the note, if its frontmatter still reads
 * `expected`. The text is read and the edit computed with no wait before it
 * is applied, so it lands on the text it was made for. `beforeApply` hears
 * the frontmatter the edit will leave, before the document changes.
 */
export async function applyFileEdit(options: {
  documents: HostDocuments;
  document: HostDocument;
  expected: string;
  operation: PropertyEdit;
  displayed: readonly string[];
  beforeApply(header: string): void;
}): Promise<{ applied: boolean; header: string }> {
  const { documents, document } = options;
  const text = editorText(document.getText());
  const next = propertyEditedText({
    source: text,
    expected: options.expected,
    operation: options.operation,
    displayed: options.displayed,
  });
  if (next === undefined) {
    return { applied: false, header: headerOf(text) };
  }
  const replacement = textReplacement(text, next);
  if (!replacement) {
    return { applied: true, header: headerOf(text) };
  }
  options.beforeApply(headerOf(next));
  const applied = await documents.apply(document, [replacement]);
  return {
    applied,
    header: headerOf(editorText(document.getText())),
  };
}

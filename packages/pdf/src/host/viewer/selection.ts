import {
  namesPassages,
  type PagePassage,
  type PdfSelection,
} from "../../shared/selection";

/** A selection with the version of the file it was made in. */
export interface SelectionSnapshot {
  selection: PdfSelection;
  /** SHA-256 of the bytes the selection was made in. Not a hash of the selection. */
  sha256: string;
  /** For a region: its PNG snapshot as a data URL, when the viewer rendered one. */
  image?: string;
  /** For text, selected or marked: how a note's link names its part on each page, when the viewer could say. */
  passages?: PagePassage[];
}

/** What a viewer's report carries beside the selection (see `SelectionReport`). */
interface SelectionExtras {
  image?: string;
  passages?: PagePassage[];
}

/**
 * What the reader has selected in one editor.
 *
 * Invariant: a selection always belongs to the bytes currently loaded. A
 * reload clears it before the new bytes reach the viewer, so an agent can
 * never receive a selection paired with the hash of a different file.
 */
export class PdfSelectionState {
  private current: SelectionSnapshot | undefined;

  get selection(): PdfSelection | undefined {
    return this.current?.selection;
  }

  /** The selection with its file version, or `undefined` with nothing selected. */
  snapshot(): SelectionSnapshot | undefined {
    return this.current;
  }

  /** The viewer reported a selection (or none) in the bytes hashed `sha256`. */
  set(
    selection: PdfSelection | undefined,
    sha256: string | undefined,
    { image, passages }: SelectionExtras = {},
  ): void {
    if (!selection || !sha256) {
      this.current = undefined;
      return;
    }
    this.current = {
      selection,
      sha256,
      ...(selection.kind === "region" && image ? { image } : {}),
      ...(namesPassages(selection) && passages ? { passages } : {}),
    };
  }

  clear(): void {
    this.current = undefined;
  }
}

/**
 * An open diagram lightbox: `dialog` holds `clone`, the drawing its reader sees
 * and selects text in, and `original` is the drawing in the note it was cloned
 * from. The
 * lightbox is a modal dialog appended to the page body, outside the editor,
 * so nothing in the editor's DOM leads from the clone to the fence it draws.
 */
export interface InspectedDiagram {
  readonly dialog: HTMLDialogElement;
  readonly clone: SVGSVGElement;
  readonly original: Element;
}

const open = new Set<InspectedDiagram>();

/** Records an open lightbox; returns what forgets it again. */
export function openInspectedDiagram(entry: InspectedDiagram): () => void {
  open.add(entry);
  return () => {
    open.delete(entry);
  };
}

/** The open lightbox over a diagram drawn inside `root` (the editor's content), if any. */
export function inspectedDiagramIn(
  root: Element,
): InspectedDiagram | undefined {
  for (const entry of open) {
    if (root.contains(entry.original)) {
      return entry;
    }
  }
  return undefined;
}

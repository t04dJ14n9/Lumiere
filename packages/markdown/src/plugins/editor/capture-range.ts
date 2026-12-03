type Range = { from: number; to: number };

/**
 * `captureSelection` / `captureCursor` take `project: false` from commands
 * that write into the note or read the real caret, so text selected inside a
 * rendered diagram never retargets them (see `projectedRange`). Copy link to
 * this and agent captures leave it out and read the diagram's source.
 */
export type CaptureProjection = { project?: boolean };

/**
 * The range a capture reports instead of CodeMirror's own selection, if any.
 *
 * A table's grid selection always counts: it is how the editor sees that
 * selection, for every caller. A diagram's selection counts only for callers
 * that did not opt out, and is looked up lazily so a writer pays nothing for
 * it.
 */
export function projectedRange(
  params: CaptureProjection,
  table: () => Range | undefined,
  diagram: () => Range | undefined,
): Range | undefined {
  return table() ?? (params.project === false ? undefined : diagram());
}

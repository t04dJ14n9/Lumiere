/**
 * Whether `captureSelection` / `captureCursor` should use a projected
 * typographic range (`editor/projectSelection`), such as a Mermaid label
 * mapped to its source.
 *
 * Copy link to this and agent captures pass `project: true` (the default).
 * Commands that write into the note, and other readers of the real caret,
 * pass `project: false` so a remembered diagram mapping cannot retarget them.
 */
export type CaptureProjection = { project?: boolean };

export function shouldProjectCapture(params: CaptureProjection): boolean {
  return params.project !== false;
}

/** The range `captureSelection` should return. */
export function resolveCapturedRange(
  main: { from: number; to: number },
  projected: { from: number; to: number } | undefined,
  project: boolean,
): { from: number; to: number } {
  return project && projected ? projected : main;
}

/** The head `captureCursor` should return. */
export function resolveCapturedHead(
  head: number,
  projected: { from: number; to: number } | undefined,
  project: boolean,
): number {
  return project && projected ? projected.to : head;
}

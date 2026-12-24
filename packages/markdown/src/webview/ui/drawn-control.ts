/**
 * The controls of content drawn in a line of the note (a link, a field, a
 * `<summary>`, media). Once one has the focus its keys are its own: acting on
 * them would change the note at a caret the reader is not looking at.
 */

/** Form fields, buttons and players with controls: the mouse is theirs too. */
const FIELDS =
  "button, input, select, textarea, summary, audio[controls], video[controls]";
/** Everything that takes the keyboard focus. */
const FOCUSABLE = `${FIELDS}, a[href], area[href], [tabindex]`;

/** Whether `target` is, or is inside, a control of content drawn in a line. */
export function isDrawnControl(
  target: EventTarget | null,
  controls = FOCUSABLE,
): boolean {
  const control = (target as Partial<Element> | null)?.closest?.(controls);
  return Boolean(control?.closest(".md-inline-render"));
}

/**
 * Whether an event belongs to such a control rather than to the editor: keys,
 * the clipboard, typing and drops on anything focusable; the mouse only on a
 * field, so a Shift-click over a link still extends the note's selection.
 */
export function isDrawnControlEvent(event: Event): boolean {
  return isDrawnControl(event.target, "button" in event ? FIELDS : FOCUSABLE);
}

/** Whether a key press types text, an input method's first key included. */
export function typesText(event: KeyboardEvent): boolean {
  const isHeld = event.ctrlKey || event.metaKey || event.altKey;
  return event.keyCode === 229 || (event.key.length === 1 && !isHeld);
}

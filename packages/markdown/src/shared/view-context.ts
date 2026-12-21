/**
 * The context key that is true while a native view's plugin has registered
 * the view's provider and its commands. Window plugins start after the first
 * editor is ready, but a view in the VSCodian container can be opened before:
 * until then VS Code shows the view's welcome text, and its title actions
 * would call commands nobody has registered.
 */
export function viewReadyContext(viewId: string): string {
  return `${viewId}.ready`;
}

/** The `when` of a title action of `viewId`: its view, with the plugin running, and any further clauses. */
export function viewTitleWhen(
  viewId: string,
  ...clauses: readonly string[]
): string {
  return [`view == ${viewId}`, viewReadyContext(viewId), ...clauses].join(
    " && ",
  );
}

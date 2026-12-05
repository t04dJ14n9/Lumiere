import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { isUnresolved, knownNotes, unresolvedLinks } from "../links/api";

/** A mounted sheet can outlive the vault lookup that supplied its link colours. */
export const propertyLinkStatus = EditorView.updateListener.of((update) => {
  if (
    update.startState.field(knownNotes, false) !==
      update.state.field(knownNotes, false) ||
    update.startState.field(unresolvedLinks, false) !==
      update.state.field(unresolvedLinks, false)
  ) {
    updatePropertyLinkStatus(update.view.contentDOM, update.state);
  }
});

export function updatePropertyLinkStatus(
  root: ParentNode,
  state: EditorState,
): void {
  for (const link of root.querySelectorAll(
    ".properties .metadata-link a[href]",
  )) {
    if (link.classList.contains("md-link-external")) {
      continue;
    }
    link.classList.toggle(
      "is-unresolved",
      isUnresolved(
        state,
        link.getAttribute("href")!,
        link.hasAttribute("data-wiki"),
      ),
    );
  }
}

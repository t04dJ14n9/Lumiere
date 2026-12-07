import { isInternalDiffLink } from "../../shared/diff-panel-protocol";

/** Resolve note links against the working file for the clicked side. */
export function bindDiffLinks(
  app: HTMLElement,
  open: (side: "left" | "right", href: string, wiki: boolean) => void,
): void {
  const follow = (event: MouseEvent) => {
    const link =
      event.target instanceof Element ? event.target.closest("a, area") : null;
    const href = link?.getAttribute("href") ?? link?.getAttribute("xlink:href");
    const wiki = link?.getAttribute("data-wiki") === "true";
    if (!href || !link || !isInternalDiffLink(href, wiki)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.button <= 1 && href.length <= 8192) {
      open(
        link.closest(".mw-diff-cell.is-before") ? "left" : "right",
        href,
        wiki,
      );
    }
  };
  app.addEventListener("click", follow);
  app.addEventListener("auxclick", follow);
}

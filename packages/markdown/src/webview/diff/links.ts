/** Keep fragment jumps in the page. The host decides every other destination. */
export function bindDiffLinks(
  app: HTMLElement,
  open: (side: "left" | "right", href: string, wiki: boolean) => void,
): void {
  const follow = (event: MouseEvent) => {
    const link =
      event.target instanceof Element ? event.target.closest("a, area") : null;
    const href = link?.getAttribute("href") ?? link?.getAttribute("xlink:href");
    if (!link || !href || href.startsWith("#")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.button <= 1 && href.length <= 8192) {
      open(
        link.closest(".mw-diff-cell.is-before") ? "left" : "right",
        href,
        link.getAttribute("data-wiki") === "true",
      );
    }
  };
  app.addEventListener("click", follow);
  app.addEventListener("auxclick", follow);
}

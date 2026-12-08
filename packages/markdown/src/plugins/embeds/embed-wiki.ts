/** True when the resource element came from a wikilink embed (`![[...]]`). */
export function embedIsWiki(node: { dataset: { wiki?: string } }): boolean {
  return node.dataset.wiki === "true";
}

/**
 * A Markdown link's classes. A link pointing outside the vault (any `scheme:`
 * address) carries Obsidian's external-link mark, revealed or not. Internal
 * misses get `is-unresolved` while rendered, as wikilinks do.
 */
export function linkClass(
  isRendered: boolean,
  href: string,
  unresolved = false,
): string {
  const isExternal = /^[a-z][a-z\d+.-]*:/i.test(href);
  if (!isRendered) {
    return isExternal ? "md-link md-link-external" : "md-link";
  }
  if (isExternal) {
    return "md-link md-link-rendered md-link-external";
  }
  return unresolved
    ? "md-link md-link-rendered is-unresolved"
    : "md-link md-link-rendered";
}

/** The address a bare URL opens: GFM links `www.` to https and plain addresses to mail. */
export function bareUrlTarget(text: string): string {
  if (/^[a-z][a-z\d+.-]*:/i.test(text)) {
    return text;
  }
  return text.includes("@") && !text.includes("/")
    ? `mailto:${text}`
    : `https://${text}`;
}

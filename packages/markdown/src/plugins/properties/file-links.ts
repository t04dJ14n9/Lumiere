import type { Navigation } from "../../shared/host";
import {
  decodeLinkPath,
  isExternalLink,
  splitLinktext,
} from "../../shared/vault-path";
import type { Vaults } from "../vault/api";

/**
 * Follow a link clicked in the File Properties view, from the note `source`.
 * A vault link opens the note it resolves to; a web or mail link opens
 * outside. Nothing else opens, and no note is created for a link that
 * resolves to none.
 */
export async function openPropertyLink(
  services: { vaults: Vaults; navigation: Navigation },
  source: string,
  link: { href: string; wiki: boolean; side: boolean; tab: boolean },
): Promise<boolean> {
  if (!link.wiki && isExternalLink(link.href)) {
    return /^(?:https?|mailto):/i.test(link.href)
      ? services.navigation.external(link.href)
      : false;
  }
  const located = await services.vaults.locate(source);
  if (!located) {
    return false;
  }
  const { path } = splitLinktext(
    link.wiki ? link.href : decodeLinkPath(link.href),
  );
  const target = located.vault.index.resolveLink(
    path,
    located.path,
    link.wiki ? "wikilink" : "markdown",
  );
  if (!target) {
    return false;
  }
  await services.vaults.open(target.uri, { side: link.side, tab: link.tab });
  return true;
}

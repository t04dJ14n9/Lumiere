import type { Navigation, NavigationIntent } from "./host";
import { t } from "@workshop/l10n";

/** The URI scheme a link starts with, lower-cased, or undefined for a path. */
export function externalScheme(href: string): string | undefined {
  return /^([a-z][a-z\d+.-]*):/i.exec(href)?.[1]?.toLowerCase();
}

/** Schemes that run code or reach local files: never opened from a link. */
export function isUnsafeScheme(scheme: string): boolean {
  return ["javascript", "data", "command", "file"].includes(scheme);
}

/**
 * Open a link outside the vault: web and mail links and the editor's own
 * scheme open directly, another application's scheme only after the reader
 * agrees, and schemes that run code or reach local files never.
 */
export async function openExternal(
  navigation: Navigation,
  scheme: string,
  href: string,
  intent?: NavigationIntent,
): Promise<boolean> {
  if (isUnsafeScheme(scheme)) {
    throw new Error("Unsafe link scheme");
  }
  if (
    !["http", "https", "mailto", navigation.scheme].includes(scheme) &&
    !(await navigation.confirm(t("Open {0} application link?", scheme)))
  ) {
    return false;
  }
  if (intent?.token.cancelled) {
    return false;
  }
  return navigation.external(href);
}

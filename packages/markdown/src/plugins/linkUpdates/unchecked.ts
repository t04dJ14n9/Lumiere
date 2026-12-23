import type { HostServices } from "../../shared/host";
import { t } from "@workshop/l10n";

/** Tells the user which files a rename could not check, if any. */
export function reportUnchecked(
  host: Pick<HostServices, "dialogs">,
  unchecked: readonly string[],
): void {
  if (unchecked.length > 0) {
    host.dialogs.error(uncheckedMessage(unchecked));
  }
}

/** Names what a rename could not check, so the user can fix those links. */
function uncheckedMessage(unchecked: readonly string[]): string {
  const shown = unchecked.slice(0, 5).join(", ");
  if (unchecked.length === 1) {
    return t(
      "Links were not checked in 1 file still being indexed or unreadable: {0}. Check them for links to the renamed file.",
      shown,
    );
  }
  if (unchecked.length <= 5) {
    return t(
      "Links were not checked in {0} files still being indexed or unreadable: {1}. Check them for links to the renamed file.",
      unchecked.length,
      shown,
    );
  }
  return t(
    "Links were not checked in {0} files still being indexed or unreadable: {1} and {2} more. Check them for links to the renamed file.",
    unchecked.length,
    shown,
    unchecked.length - 5,
  );
}

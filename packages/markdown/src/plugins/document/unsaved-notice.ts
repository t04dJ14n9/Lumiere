import { t } from "@workshop/l10n";
import type { Dialogs } from "../../shared/host";

/**
 * Says in VS Code that a note's latest edit is not saved yet: a save went on at
 * its deadline without an edit a panel still had to send. The message stays
 * until every panel that reported the edit has seen it land, or has closed.
 * It is a status message, not a notification: the extension cannot dismiss a
 * notification, and a status message clears when the edit lands.
 */
export class UnsavedNotice {
  private readonly panels = new Set<string>();
  private clear?: () => void;
  constructor(
    private readonly uri: string,
    private readonly dialogs: Dialogs,
  ) {}
  setUnsaved(panel: string, unsaved: boolean): void {
    if (unsaved) {
      this.panels.add(panel);
      this.clear ??= this.dialogs.statusMessage(
        t(
          "{0} is not saved yet: its latest edit has not reached the note.",
          this.name(),
        ),
      );
      return;
    }
    this.panels.delete(panel);
    if (this.panels.size === 0) {
      this.clear?.();
      delete this.clear;
    }
  }
  private name(): string {
    return decodeURIComponent(this.uri.slice(this.uri.lastIndexOf("/") + 1));
  }
}

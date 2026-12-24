import type * as vscode from "vscode";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { t } from "@workshop/l10n";
import { parseLocationFragment } from "../../../shared/pdf-location";
import { registerSourceLinks, type LinkRun } from "./source-links";
import { deliverNativeLocation } from "./native-delivery";
import { openFromLink } from "./commands";
import type { PdfPanels } from "./panels";
import { OPEN_NATIVE_LINK_COMMAND_ID } from "../../../shared/command-ids";

export function registerNativeLinks(panels: PdfPanels): vscode.Disposable {
  const cancellations = new WeakMap<LinkRun, () => void>();
  return registerSourceLinks({
    command: OPEN_NATIVE_LINK_COMMAND_ID,
    accepts: (file, fragment) =>
      /\.pdf$/i.test(file) && !!parseLocationFragment(fragment),
    authorize: contained,
    begin() {
      let cancelled = false;
      const run = {
        current: () => !cancelled,
        cancel: () => {
          if (cancelled) {
            return;
          }
          cancelled = true;
          cancellations.get(run)?.();
        },
      };
      return run;
    },
    async open(target, _root, column, run) {
      const file = target.with({ fragment: "" });
      const panel = await openFromLink(panels, file, {
        column,
        current: run.current,
      });
      if (!panel || !run.current()) {
        return;
      }
      const location = parseLocationFragment(target.fragment);
      if (location) {
        await deliverNativeLocation(panel, location, run, cancellations);
      }
    },
  });
}

async function contained(root: vscode.Uri, target: vscode.Uri): Promise<void> {
  if (
    root.scheme !== "file" ||
    target.scheme !== "file" ||
    root.authority !== target.authority
  ) {
    throw new Error(t("Local workspace links only"));
  }
  const relative = path.relative(
    await realpath(root.fsPath),
    await realpath(target.fsPath),
  );
  if (
    relative === ".." ||
    relative.startsWith(".." + path.sep) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(t("Link escapes workspace folder"));
  }
}

import type { Context } from "@workshop/core";
import { t } from "@workshop/l10n";
import { openCursorChat } from "./cursor";

export async function runChat(
  ctx: Context,
  text: string,
  commands: ReadonlySet<string> | undefined,
): Promise<void> {
  const { hostCommands, dialogs, clipboard } = ctx;
  const target = await openCursorChat(
    hostCommands.execute,
    (value) => clipboard.write(value),
    text,
    commands,
  );
  if (target === "clipboard") {
    dialogs.inform(t("Selection copied. Paste it into Cursor Chat."));
    return;
  }
  if (target === "unavailable") {
    dialogs.error(t("Cursor Chat is not available in this window."));
  } else if (target === "chatFallback" && text) {
    dialogs.inform(
      t("Opened Cursor Chat. Paste the selection if it was not attached."),
    );
  }
}

/**
 * Edit failed or is unavailable: open Chat instead of leaving a dead mirror.
 * Documents the product choice when `aipopup.action.modal.generate` is missing
 * or silently no-ops after handoff.
 */
export async function runEditFallbackChat(
  ctx: Context,
  text: string,
  commands: ReadonlySet<string> | undefined,
): Promise<void> {
  if (!ctx.isLive) {
    return;
  }
  const { hostCommands, dialogs, clipboard } = ctx;
  const target = await openCursorChat(
    hostCommands.execute,
    (value) => clipboard.write(value),
    text,
    commands,
  );
  if (target === "unavailable") {
    dialogs.error(t("Cursor Edit is not available in this window."));
    return;
  }
  if (target === "clipboard") {
    dialogs.inform(
      t(
        "Cursor Edit is unavailable. Selection copied — paste it into Cursor Chat.",
      ),
    );
    return;
  }
  dialogs.inform(
    text
      ? t(
          "Cursor Edit is unavailable. Opened Chat — paste the selection if it was not attached.",
        )
      : t("Cursor Edit is unavailable. Opened Chat instead."),
  );
}

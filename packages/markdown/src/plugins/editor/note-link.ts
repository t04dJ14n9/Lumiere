import type { Context } from "@workshop/core";
import { t } from "@workshop/l10n";
import type {} from "../document/api";
import type { HostServices } from "../../shared/host";
import type { Vaults } from "../vault/api";
import { noteLinkText } from "../../shared/note-link";
import { RpcError } from "../../shared/rpc/lifecycle";
import { contributionId } from "../../shared/setting-schema";
import { relativeFilePath } from "../../shared/workspace-path";
import type { EditorPanel, Editors, Selections, SourceSelection } from "./api";

/**
 * Copy Link for Notes: the selection quoted, then a link that opens the note
 * at those lines (`shared/note-link.ts`). A sibling of Copy Link for Agents
 * that belongs to the editor, not the agent bridge: it is not an agent
 * feature, so it works with the agent bridge plugin off, and in any preset.
 * Clipboard only, never an agent chat.
 */
export function registerCopyLinkForNotes(
  ctx: Context,
  editors: Editors,
  selections: Selections,
  vaults?: Pick<Vaults, "locate">,
): void {
  const options: CopyOptions = {
    editors,
    selections,
    host: ctx,
    logger: ctx.logger,
    vaults,
    beforeSave: (panel) => ctx.serial("document/willSave", panel.session),
  };
  ctx.effect(() =>
    ctx.hostCommands.register(contributionId("copyLinkForNotes"), () =>
      copyLinkForNotes(options),
    ),
  );
}

export interface CopyOptions {
  readonly editors: Editors;
  readonly selections: Selections;
  readonly host: Pick<HostServices, "dialogs" | "clipboard" | "workspace">;
  readonly logger: Pick<Context["logger"], "warn">;
  /** The note's vault, when the host has one: a link is relative to its root. */
  readonly vaults?: Pick<Vaults, "locate"> | undefined;
  beforeSave(panel: EditorPanel): Promise<void>;
}

/**
 * Copy the active note's selection with its link; whether something was
 * copied. A note's own change under the copy (the selection went stale, an
 * unsaved note would not save) leaves the clipboard alone and the reader to
 * ask again, as Copy Link for Agents does.
 */
export async function copyLinkForNotes(options: CopyOptions): Promise<boolean> {
  const panel = options.editors.active();
  if (!panel) {
    return false;
  }
  try {
    return await copyFromPanel(panel, options);
  } catch (error) {
    if (!(error instanceof RpcError)) {
      throw error;
    }
    options.logger.warn("Copy Link for Notes failed", error);
    return false;
  }
}

async function copyFromPanel(
  panel: EditorPanel,
  options: CopyOptions,
): Promise<boolean> {
  const { selections, host } = options;
  // A note with no file yet has no path to find out: it is asked to save below.
  if (!panel.document.isUntitled && !(await linkPath(panel, options))) {
    host.dialogs.inform(outsideFolder());
    return false;
  }
  const captured = await captureSaved(panel, options);
  if (!captured) {
    return false;
  }
  const { selection, textOnly } = captured;
  selections.validate(selection);
  if (textOnly) {
    await host.clipboard.write(selection.text);
    return true;
  }
  if (panel.document.isDirty || panel.document.isUntitled) {
    // Saving did not make this a file with lines to name (an untitled note
    // stays untitled until its Save As finishes); Copy Link for Agents
    // refuses the same way.
    throw new RpcError(
      "DocumentDirty",
      "Save the note before creating a link to it",
    );
  }
  const path = await linkPath(panel, options);
  if (!path) {
    host.dialogs.inform(outsideFolder());
    return false;
  }
  await host.clipboard.write(
    noteLinkText({
      path,
      startLine: selection.startLine,
      endLine: selection.endLine,
      text: selection.text,
    }),
  );
  host.dialogs.inform(t("Link and passage copied: paste them into your note."));
  return true;
}

/**
 * The panel's selection, for a link to the file it is saved in. The same
 * questions as Copy Link for Agents (agentBridge/agent.ts) when the note has
 * unsaved changes or no file yet: save so the lines match the file, copy the
 * text only, or cancel. Undefined when there is nothing to copy or the reader
 * cancelled; `textOnly` when the reader chose to copy the text alone.
 */
async function captureSaved(
  panel: EditorPanel,
  options: CopyOptions,
): Promise<{ selection: SourceSelection; textOnly: boolean } | undefined> {
  const { selections, host } = options;
  const isOpen = () => options.editors.all().includes(panel);
  const selection = await selections.capture(panel.id);
  if (!selection || !isOpen()) {
    return undefined;
  }
  if (!panel.document.isDirty && !panel.document.isUntitled) {
    return { selection, textOnly: false };
  }
  // The buttons are translated, so the choice is compared with the same text.
  const saveAndCopy = t("Save and Copy");
  const copyTextOnly = t("Copy Text Only");
  const choice = await host.dialogs.ask(
    t(
      "This note has unsaved changes. Save it so the reference matches the file?",
    ),
    [saveAndCopy, copyTextOnly],
  );
  if (!isOpen() || (choice !== copyTextOnly && choice !== saveAndCopy)) {
    return undefined;
  }
  if (choice === copyTextOnly) {
    return { selection, textOnly: true };
  }
  await save(panel, options);
  const saved = await selections.capture(panel.id);
  return saved && isOpen() ? { selection: saved, textOnly: false } : undefined;
}

/**
 * The note's path in its vault, which is the link's root (`/` resolves from
 * there). Without a vault service, the workspace folder that holds the note:
 * the nearest one, when folders nest.
 */
async function linkPath(
  panel: EditorPanel,
  options: CopyOptions,
): Promise<string | undefined> {
  if (options.vaults) {
    const located = await options.vaults.locate(panel.document.uri);
    return located?.path;
  }
  const paths = options.host.workspace
    .folders()
    .map((folder) => relativeFilePath(panel.document.uri, folder))
    .filter((path): path is string => path !== undefined);
  return paths.sort((left, right) => left.length - right.length)[0];
}

function outsideFolder(): string {
  return t(
    "A note can only open another note in its workspace folder, so Copy Link for Notes needs this note to be in one.",
  );
}

async function save(panel: EditorPanel, options: CopyOptions): Promise<void> {
  await panel.session.withAction(async () => {
    await options.beforeSave(panel);
    await panel.session.flush(panel.id);
    if (!(await panel.session.save())) {
      throw new RpcError("SourceChanged", "The note was not saved");
    }
  });
}

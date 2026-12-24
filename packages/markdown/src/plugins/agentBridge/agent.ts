import type {
  Editors,
  Selections,
  SourceSelection,
  EditorPanel,
} from "../editor/api";
import type { HostServices } from "../../shared/host";
import { RpcError, type Cancellation } from "../../shared/rpc/lifecycle";
import { agentPayload, agentReferenceText } from "./reference";
import { openAgentChat, type ChatTarget } from "./chat";
import { isShortEnoughToQuote } from "@workshop/agents/handoff";
import { t } from "@workshop/l10n";
/** A saved note's line reference: `@notes/a.md#12-18` (LLM Wiki wording). */
export interface AgentReference {
  readonly text: string;
  readonly uri: string;
  readonly startLine: number;
  readonly endLine: number;
}
/** Copy Link for Agent: the reference and a short passage quoted, to the agent chat. */
export class AgentHandoff {
  private live = true;
  /** Cancels the Codex attachment repeats still pending when the plugin stops. */
  private readonly stopped = new AbortController();
  dispose(): void {
    this.live = false;
    this.stopped.abort();
  }
  constructor(
    private readonly options: {
      editors: Editors;
      selections: Selections;
      host: HostServices;
      beforeSave(panel: EditorPanel): Promise<void>;
    },
  ) {}
  reference(selection: SourceSelection): AgentReference {
    const panel = this.options.selections.validate(selection);
    this.assertEnabled(panel);
    if (panel.document.isDirty || panel.document.isUntitled) {
      throw new RpcError(
        "DocumentDirty",
        "Save the note before creating an agent reference",
      );
    }
    const uri = panel.document.uri;
    return Object.freeze({
      text: agentReferenceText(
        uri,
        this.options.host.workspace.folders() ?? [],
        selection.startLine,
        selection.endLine,
      ),
      uri,
      startLine: selection.startLine,
      endLine: selection.endLine,
    });
  }
  /**
   * Copy the editor's selection with its link, opening a chat only when the
   * editor's own chat is the only agent or a target is forced. An unsaved
   * note asks first: save so the link matches the file, copy the text only,
   * or cancel.
   */
  async copy(id: string, token?: Cancellation): Promise<boolean> {
    const panel = this.options.editors.all().find((item) => item.id === id);
    if (!panel) {
      throw new RpcError("EditorNotFound", "Editor not found");
    }
    this.assertEnabled(panel);
    let selection = await this.options.selections.capture(id, token);
    if (!selection) {
      return false;
    }
    this.assertActive(panel, token);
    if (panel.document.isDirty || panel.document.isUntitled) {
      // The buttons are translated, so the choice is compared with the same text.
      const saveAndCopy = t("Save and Copy");
      const copyTextOnly = t("Copy Text Only");
      const choice = await this.options.host.dialogs.ask(
        t(
          "This note has unsaved changes. Save it so the reference matches the file?",
        ),
        [saveAndCopy, copyTextOnly],
      );
      this.assertActive(panel, token);
      if (choice === copyTextOnly) {
        return this.copyText(selection);
      }
      if (choice !== saveAndCopy) {
        return false;
      }
      await this.save(panel);
      selection = await this.options.selections.capture(id, token);
      if (!selection) {
        return false;
      }
    }
    this.assertActive(panel, token);
    const reference = this.reference(selection);
    await this.send(reference, selection.text);
    return true;
  }
  private async send(reference: AgentReference, text: string): Promise<void> {
    const { host } = this.options;
    const payload = agentPayload(reference.text, text);
    const environment = await host.agentHost.environment();
    const target = await openAgentChat(
      (command, ...args) => host.hostCommands.execute(command, ...args),
      (text) => host.clipboard.write(text),
      payload,
      {
        signal: this.stopped.signal,
        ...(environment && { environment }),
        ...(host.agentHost.writeScratchFile && {
          writeScratchFile: (content: string) =>
            host.agentHost.writeScratchFile(
              scratchName(reference.text),
              scratchText(content, reference),
            ),
        }),
      },
    );
    const notice = copiedNotice(target, isShortEnoughToQuote(text));
    if (notice) {
      host.dialogs.inform(notice);
    }
  }
  private async copyText(selection: SourceSelection): Promise<boolean> {
    this.options.selections.validate(selection);
    await this.options.host.clipboard.write(selection.text);
    return true;
  }
  private async save(panel: EditorPanel): Promise<void> {
    await panel.session.withAction(async () => {
      await this.options.beforeSave(panel);
      await panel.session.flush(panel.id);
      if (!(await panel.session.save())) {
        throw new RpcError("SourceChanged", "The note was not saved");
      }
    });
  }
  private assertEnabled(panel: EditorPanel): void {
    const config = this.options.host.settings.forNote(panel.document);
    if (
      !this.live ||
      config.preset !== "obsidian" ||
      config.features?.agentBridge?.enabled === false
    ) {
      throw new RpcError("PluginDisabled", "Copy Link for Agents is disabled");
    }
  }
  private assertActive(panel: EditorPanel, token?: Cancellation): void {
    this.assertEnabled(panel);
    if (token?.cancelled || !this.options.editors.all().includes(panel)) {
      throw new RpcError("Cancelled", "Copy Link for Agents cancelled");
    }
  }
}

/** Says what was copied and where it goes; a chat that shows it needs no notice. */
function copiedNotice(
  target: ChatTarget,
  isQuoted: boolean,
): string | undefined {
  if (target === "chatWithClipboard") {
    return isQuoted
      ? t("Link and passage copied: paste them into the chat.")
      : t("Link copied: paste it into the chat.");
  }
  if (target === "codex") {
    return isQuoted
      ? t("Link and passage copied and attached in Codex: type your question.")
      : t("Link copied and attached in Codex: type your question.");
  }
  if (target === "clipboard") {
    return isQuoted
      ? t("Link and passage copied: paste them into your agent's chat.")
      : t("Link copied: paste it into your agent's chat.");
  }
  return undefined;
}

/** `@notes/a.md#5-6` -> `a.md-5-6.md`: a readable name for Codex's attachment chip. */
export function scratchName(reference: string): string {
  const last = reference.replace(/^@/, "").split(/[\\/]/).pop() ?? "note";
  const name = last.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${name || "note"}.md`;
}

/**
 * The attached file lives outside the workspace, so it names the note too:
 * otherwise Codex has to search the disk for the relative `@path`.
 */
export function scratchText(
  payload: string,
  reference: AgentReference,
): string {
  return `${payload}\n\nNote file: ${reference.uri} (lines ${reference.startLine}-${reference.endLine})\n`;
}

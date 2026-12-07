import type { ActiveEditor, TreeHandle } from "../../shared/host";
import type { Vault, VaultChange, Vaults } from "../vault/api";
import { footnoteRows } from "./rows";
import type { FootnoteJump, FootnoteTree } from "./tree";
import { t } from "@workshop/l10n";

/** Index changes for the note wait for a burst of them to end. */
const REFRESH_DELAY_MS = 300;

export interface FootnotesViewOptions {
  rows: FootnoteTree;
  tree: TreeHandle;
  vaults: Pick<Vaults, "locate" | "text">;
  activeEditor: Pick<ActiveEditor, "note">;
}

/** The active note in its vault, as last located. */
interface LocatedNote {
  uri: string;
  vault: Vault;
  path: string;
}

/**
 * Keeps the Footnotes view on the active note's indexed footnotes, and does
 * nothing while the view is hidden: showing it refreshes. The note's
 * metadata comes from the vault index, which parses unsaved text off the
 * extension host after each typing pause, so the view never parses a note.
 */
export class FootnotesView {
  private located: LocatedNote | undefined;
  /** Rises with each refresh, so a slower earlier one cannot overwrite it. */
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: FootnotesViewOptions) {}

  /** The active tab changed: a different note is listed at once. */
  activeChanged(): void {
    if (
      this.options.tree.visible &&
      this.options.activeEditor.note() !== this.located?.uri
    ) {
      void this.refresh();
    }
  }

  /** The index changed; only a change to the listed note matters. */
  vaultChanged(root: string, change: VaultChange): void {
    const located = this.located;
    if (
      !this.options.tree.visible ||
      root !== located?.vault.index.root ||
      (change.path !== located.path &&
        !(change.type === "rename" && change.oldPath === located.path))
    ) {
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh(), REFRESH_DELAY_MS);
  }

  /**
   * The vault's parse queue drained. A note located while the vault was
   * still listing may have been parsed before the view knew its path, so a
   * view still waiting for it reads it again.
   */
  vaultResolved(root: string): void {
    const located = this.located;
    if (
      this.options.tree.visible &&
      root === located?.vault.index.root &&
      this.options.rows.uri !== located.uri
    ) {
      void this.refresh();
    }
  }

  async refresh(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.options.tree.visible) {
      return;
    }
    const generation = ++this.generation;
    const uri = this.options.activeEditor.note();
    if (uri === undefined) {
      this.located = undefined;
      this.list(undefined, t("Open a note to see its footnotes."));
      return;
    }
    const located = await this.locate(uri);
    if (generation !== this.generation) {
      return;
    }
    this.located = located;
    if (!located) {
      this.list(
        undefined,
        t("Footnotes are listed for notes in a workspace folder."),
      );
      return;
    }
    this.listIndexed(located);
  }

  /**
   * Whether a row's jump still lands where it was listed: its note is still
   * the active one, the index has not seen the note change since, and the
   * footnote is still written at the offset. The index's revision rises with
   * each unsaved edit, before the parse that follows, so an edit the list has
   * not caught up with fails here instead of jumping to a moved offset.
   */
  async isCurrent(jump: FootnoteJump): Promise<boolean> {
    const isListed = () =>
      this.options.activeEditor.note() === jump.uri &&
      this.located?.uri === jump.uri &&
      this.located.vault.index.revision(this.located.path) === jump.revision;
    if (!isListed()) {
      return false;
    }
    const text = await this.options.vaults.text(jump.uri);
    return isListed() && text.startsWith(jump.marker, jump.offset);
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.generation++;
  }

  private async locate(uri: string): Promise<LocatedNote | undefined> {
    if (this.located?.uri === uri) {
      return this.located;
    }
    const found = await this.options.vaults.locate(uri);
    return found && { uri, vault: found.vault, path: found.path };
  }

  /** Reads the note's metadata and its revision together, with no await between. */
  private listIndexed({ uri, vault, path }: LocatedNote): void {
    if (!vault.index.file(path)) {
      this.list(
        undefined,
        t("This note is not indexed, so its footnotes are not listed."),
      );
      return;
    }
    const metadata = vault.index.metadata(path);
    if (!metadata) {
      // Rows already listed for this note stay until its parse is published.
      if (this.options.rows.uri !== uri) {
        this.list(undefined, t("Reading the note's footnotes…"));
      }
      return;
    }
    const rows = footnoteRows(metadata.footnotes);
    this.list(
      { uri, revision: vault.index.revision(path), rows },
      rows.length === 0 ? t("This note has no footnotes.") : undefined,
    );
  }

  private list(
    listed: Parameters<FootnoteTree["show"]>[0],
    message: string | undefined,
  ): void {
    this.options.rows.show(listed);
    this.options.tree.setMessage(message);
    this.options.tree.refresh();
  }
}

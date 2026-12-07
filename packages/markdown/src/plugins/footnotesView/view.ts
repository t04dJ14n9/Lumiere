import type { ActiveEditor, TreeHandle } from "../../shared/host";
import type { NoteMetadata } from "../../markdown/metadata";
import type { Vault, VaultChange, Vaults } from "../vault/api";
import { footnoteRows } from "./rows";
import type { FootnoteJump, FootnoteTree, ListedNote } from "./tree";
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
  /** The note the latest refresh is for, located or not. */
  private requested: string | undefined;
  private located: LocatedNote | undefined;
  /** Rises with each refresh, so a slower earlier one cannot overwrite it. */
  private generation = 0;
  /** Rises with each list of rows; a row's jump names the list it is from. */
  private listing = 0;
  private listedMetadata: NoteMetadata | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: FootnotesViewOptions) {}

  /** The active tab changed: a different note is listed at once. */
  activeChanged(): void {
    if (
      this.options.tree.visible &&
      this.options.activeEditor.note() !== this.requested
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
    this.requested = uri;
    if (uri === undefined) {
      this.located = undefined;
      this.list(undefined, t("Open a note to see its footnotes."));
      return;
    }
    const located = await this.locate(uri);
    if (
      generation !== this.generation ||
      !this.options.tree.visible ||
      this.options.activeEditor.note() !== uri
    ) {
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
   * the active one, its row is from the latest list, that list's metadata is
   * still the index's, and the index parsed it from the note's current text.
   * An edit the index has not parsed yet, or a parse of older text published
   * after a newer edit, fails here instead of jumping to a moved offset.
   */
  async isCurrent(jump: FootnoteJump): Promise<boolean> {
    const listedPath = () =>
      this.options.activeEditor.note() === jump.uri &&
      this.located?.uri === jump.uri &&
      jump.listing === this.listing &&
      this.located.vault.index.metadata(this.located.path) ===
        this.listedMetadata
        ? this.located
        : undefined;
    if (!listedPath()) {
      return false;
    }
    const text = await this.options.vaults.text(jump.uri);
    const located = listedPath();
    return (
      located !== undefined &&
      located.vault.index.isParsedFrom(located.path, text)
    );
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
    this.listedMetadata = metadata;
    this.list(
      { uri, rows },
      rows.length === 0 ? t("This note has no footnotes.") : undefined,
    );
  }

  private list(
    note: Omit<ListedNote, "listing"> | undefined,
    message: string | undefined,
  ): void {
    this.listing++;
    if (!note) {
      this.listedMetadata = undefined;
    }
    this.options.rows.show(note && { ...note, listing: this.listing });
    this.options.tree.setMessage(message);
    this.options.tree.refresh();
  }
}

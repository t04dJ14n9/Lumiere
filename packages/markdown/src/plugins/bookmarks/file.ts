import type { Disposer } from "@workshop/core";
import { parseBookmarks, type Bookmark } from "../../markdown/bookmarks/model";
import type { ObsidianConfigFiles } from "../obsidianCompat/api";

const FILE = "bookmarks.json";

/** What the view shows: one vault's bookmarks, and why they may be stale. */
export interface BookmarksState {
  /** The vault whose bookmarks these are; undefined with no folder open. */
  readonly root: string | undefined;
  readonly items: readonly Bookmark[];
  /**
   * The last read failed (not JSON, unreadable): `items` are the last ones
   * read well, which Obsidian also keeps until the file is fixed.
   */
  readonly problem?: unknown;
}

/**
 * One vault's `bookmarks.json`, read when first asked for and watched from
 * then on. A vault the view switches away from is no longer watched, and a
 * read that finishes after a newer one started is dropped.
 */
export class BookmarksFile {
  private current: BookmarksState = { root: undefined, items: [] };
  private stopWatching: Disposer | undefined;
  private isLoaded = false;
  /** Rises with each read and each switch of vault; only the latest read counts. */
  private latest = 0;

  constructor(
    private readonly files: Pick<ObsidianConfigFiles, "read" | "watch">,
    private readonly changed: () => void,
  ) {}

  get state(): BookmarksState {
    return this.current;
  }

  /** Show `root`'s bookmarks; nothing to do when they are shown already. */
  async show(root: string | undefined): Promise<void> {
    if (this.isLoaded && root === this.current.root) {
      return;
    }
    this.close();
    this.isLoaded = true;
    this.current = { root, items: [] };
    if (root === undefined) {
      this.latest++;
      return;
    }
    // Watch before reading, so a change made during the read is read again.
    try {
      this.stopWatching = this.files.watch(root, FILE, () => {
        void this.read(root).then(this.changed);
      });
    } catch (problem) {
      // A config folder outside the vault: shown, and retried when it changes.
      this.current = { root, items: [], problem };
      return;
    }
    await this.read(root);
  }

  /** Read the shown vault's file again, as after a change of config folder. */
  async reload(): Promise<void> {
    const root = this.current.root;
    if (!this.isLoaded) {
      return;
    }
    this.close();
    this.isLoaded = false;
    await this.show(root);
  }

  dispose(): void {
    this.close();
    this.latest++;
  }

  private close(): void {
    void this.stopWatching?.();
    this.stopWatching = undefined;
  }

  private async read(root: string): Promise<void> {
    const read = ++this.latest;
    let items: readonly Bookmark[];
    try {
      const text = await this.files.read(root, FILE);
      items = text === undefined ? [] : parseBookmarks(text);
    } catch (problem) {
      if (read === this.latest) {
        this.current = { ...this.current, problem };
      }
      return;
    }
    if (read === this.latest) {
      this.current = { root, items };
    }
  }
}

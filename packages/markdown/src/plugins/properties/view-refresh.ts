import type { PropertyTypes } from "../../markdown/properties/types";
import type { ActiveEditor, TreeHandle } from "../../shared/host";
import type { Vault, Vaults } from "../vault/api";
import { t } from "@workshop/l10n";
import { IndexCensus } from "./view-census";
import type { AllPropertiesTree } from "./view-tree";
import type { PropertySortOrder } from "../../markdown/properties/census";

/** Refreshes wait for a burst of index updates to end. */
export const REFRESH_DELAY_MS = 300;

export interface AllPropertiesSources {
  activeEditor: Pick<ActiveEditor, "note">;
  vaults: Pick<Vaults, "locate" | "forWorkspace">;
  /** The vault's registered property types. */
  types(root: string): Promise<PropertyTypes>;
  sort(): PropertySortOrder;
}

interface Binding {
  readonly census: IndexCensus;
  types: PropertyTypes;
}

/**
 * Keeps All Properties showing the active note's vault while the view is
 * visible, and does nothing while it is hidden: it then holds no census and
 * listens to no index, and the next reveal builds the census once.
 *
 * Every refresh carries a generation: one that finishes after the view was
 * hidden, or after a later refresh started, is dropped, so a slow lookup of a
 * vault the reader has left never replaces the rows of the one in front.
 */
export class AllPropertiesView {
  private bound: Binding | undefined;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** What the pending timer will do: rebind to the active vault, or only catch up. */
  private pending: "rebind" | "catchUp" | undefined;
  private holds = 0;

  constructor(
    private readonly sources: AllPropertiesSources,
    private readonly tree: AllPropertiesTree,
    private readonly handle: Pick<
      TreeHandle,
      "visible" | "refresh" | "setMessage"
    >,
  ) {}

  /** The vault the rows are of, if any. */
  get root(): string | undefined {
    return this.bound?.census.index.root;
  }

  /** Bind to the active note's vault (or the workspace's) and show it. */
  async refresh(): Promise<void> {
    if (!this.handle.visible) {
      return;
    }
    const generation = ++this.generation;
    const vault = await currentVault(this.sources);
    if (generation !== this.generation) {
      return;
    }
    if (!vault) {
      this.unbind();
    } else if (this.bound?.census.index !== vault.index) {
      const types = await this.sources.types(vault.index.root);
      if (generation !== this.generation) {
        return;
      }
      this.unbind();
      this.bound = { census: new IndexCensus(vault.index), types };
    } else if (!this.bound.census.catchUp()) {
      // The same vault with nothing changed: the active tab's dirty flag
      // flips as typing starts, and that must not sort the rows again.
      return;
    }
    this.render();
  }

  /** The active note changed: it may be in another vault. */
  activeChanged(): void {
    this.schedule("rebind");
  }

  /** A vault's index settled after changes; only the shown vault's matter. */
  resolved(root: string): void {
    if (!this.bound) {
      this.schedule("rebind");
    } else if (root === this.root) {
      this.schedule("catchUp");
    }
  }

  /** A vault's property types changed. */
  async typesChanged(root: string): Promise<void> {
    const bound = this.bound;
    if (!bound || root !== this.root || !this.handle.visible) {
      return;
    }
    const types = await this.sources.types(root);
    if (this.bound === bound) {
      bound.types = types;
      this.render();
    }
  }

  /** Lay the rows out again, in the current order; the census is unchanged. */
  render(): void {
    if (!this.handle.visible) {
      return;
    }
    const rows = this.bound?.census.census.rows(
      this.bound.types,
      this.sources.sort(),
    );
    const isChanged = this.tree.show(this.root, rows ?? []);
    this.handle.setMessage(this.message());
    if (isChanged) {
      this.handle.refresh();
    }
  }

  hide(): void {
    clearTimeout(this.timer);
    this.pending = undefined;
    this.generation++;
    this.unbind();
  }

  /**
   * Hold refreshes while `work` runs (a rename writing many notes), then
   * catch up once.
   */
  async hold<T>(work: () => Promise<T>): Promise<T> {
    this.holds++;
    try {
      return await work();
    } finally {
      this.holds--;
      this.schedule("rebind");
    }
  }

  dispose(): void {
    this.hide();
  }

  private schedule(work: "rebind" | "catchUp"): void {
    if (!this.handle.visible) {
      return;
    }
    this.pending = this.pending === "rebind" ? "rebind" : work;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.runPending(), REFRESH_DELAY_MS);
  }

  private runPending(): void {
    if (this.holds > 0) {
      return;
    }
    const work = this.pending;
    this.pending = undefined;
    if (work === "rebind") {
      void this.refresh();
    } else if (this.bound?.census.catchUp()) {
      this.render();
    }
  }

  private unbind(): void {
    this.bound?.census.dispose();
    this.bound = undefined;
  }

  private message(): string | undefined {
    if (!this.bound) {
      return t("Open a note or a folder to see its properties.");
    }
    return this.tree.isEmpty
      ? t("No properties in this vault yet.")
      : undefined;
  }
}

async function currentVault(
  sources: Pick<AllPropertiesSources, "activeEditor" | "vaults">,
): Promise<Vault | undefined> {
  const active = sources.activeEditor.note();
  const located = active ? await sources.vaults.locate(active) : undefined;
  return located?.vault ?? (await sources.vaults.forWorkspace());
}

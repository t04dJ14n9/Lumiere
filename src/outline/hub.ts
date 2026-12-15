/**
 * The Outline view both products share. One native tree shows the source of
 * the product whose tab is in front. Each product attaches its source and
 * receives a handle that acts only while that product is in front, so a
 * product's refreshes, messages and reveals never reach the other's rows.
 * Pure: the VS Code tree, the tabs and the context key are injected.
 */
import type { Disposer } from "@workshop/core";
import type {
  OutlineHub,
  OutlineSide,
  TreeHandle,
  TreeNode,
  TreeSource,
} from "@workshop/markdown/host";

const SIDES: readonly OutlineSide[] = ["markdown", "pdf"];

export interface OutlineHubOptions {
  /** The contributed id of the one view, for its own commands. */
  viewId: string;
  /** Creates the single native tree over the merged source. */
  createTree(source: TreeSource): TreeHandle;
  /** The product whose tab is in front; undefined for a code file or none. */
  activeSide(): OutlineSide | undefined;
  /** Calls `listener` when the tab in front may have changed. */
  onDidChangeActiveSide(listener: () => void): Disposer;
  setSideContext(side: OutlineSide | undefined): void;
  waitingMessage(): string;
  execute(command: string): Thenable<unknown>;
}

interface SideState {
  source: TreeSource | undefined;
  message: string | undefined;
  /** What the side's listeners were last told. */
  visible: boolean;
  listeners: Set<(visible: boolean) => void>;
  /**
   * Set when the side loses the front: the rows it had open left the tree with
   * the other side's rows, so its accordion must lay them out again until its
   * next refresh.
   */
  expansionLost: boolean;
}

export class OutlineHubImpl implements OutlineHub {
  private current: OutlineSide | undefined;
  private readonly sides: Record<OutlineSide, SideState> = {
    markdown: newSide(),
    pdf: newSide(),
  };
  private readonly tree: TreeHandle;
  private readonly subscriptions: Disposer[];

  constructor(private readonly options: OutlineHubOptions) {
    this.tree = options.createTree(this.mergedSource());
    this.subscriptions = [
      options.onDidChangeActiveSide(() => this.reconcile()),
      this.tree.onVisibilityChanged(() => this.emitVisibility()),
    ];
    this.reconcile();
  }

  get shown(): boolean {
    return this.tree.visible;
  }

  async toggle(): Promise<void> {
    const command = this.tree.visible ? "removeView" : "focus";
    await this.options.execute(`${this.options.viewId}.${command}`);
  }

  attach(side: OutlineSide, source: TreeSource): TreeHandle {
    this.sides[side].source = source;
    if (this.current === side) {
      this.tree.refresh();
      this.showMessage();
    }
    return this.handleFor(side, source);
  }

  dispose(): void {
    for (const subscription of this.subscriptions) {
      void subscription();
    }
    this.tree.dispose();
  }

  /** The tab in front changed: its side's rows replace the other's. */
  private reconcile(): void {
    const side = this.options.activeSide();
    if (side !== this.current) {
      if (this.current) {
        this.sides[this.current].expansionLost = true;
      }
      this.current = side;
      this.options.setSideContext(side);
      this.tree.refresh();
    }
    this.showMessage();
    this.emitVisibility();
  }

  private showMessage(): void {
    const state = this.current ? this.sides[this.current] : undefined;
    if (state?.source) {
      this.tree.setMessage(state.message);
      return;
    }
    this.tree.setMessage(this.options.waitingMessage());
  }

  private visibleFor(side: OutlineSide): boolean {
    return this.current === side && this.tree.visible;
  }

  private emitVisibility(): void {
    for (const side of SIDES) {
      const state = this.sides[side];
      const visible = this.visibleFor(side);
      if (visible === state.visible) {
        continue;
      }
      state.visible = visible;
      for (const listener of state.listeners) {
        listener(visible);
      }
    }
  }

  private handleFor(side: OutlineSide, source: TreeSource): TreeHandle {
    const state = this.sides[side];
    const tree = this.tree;
    const isCurrent = () => this.current === side;
    return {
      get keepsExpansion() {
        return !state.expansionLost;
      },
      get visible() {
        return isCurrent() && tree.visible;
      },
      refresh: () => {
        if (isCurrent()) {
          // The accordion reads keepsExpansion before it refreshes, and then rebuilds its rows.
          state.expansionLost = false;
          this.tree.refresh();
        }
      },
      setMessage: (message) => {
        state.message = message;
        if (isCurrent()) {
          this.showMessage();
        }
      },
      ...this.rowActions(side),
      onVisibilityChanged: (listener) => {
        state.listeners.add(listener);
        return () => {
          state.listeners.delete(listener);
        };
      },
      dispose: () => this.detach(side, source),
    };
  }

  /** The row commands of a side: they act only while its tab is in front. */
  private rowActions(
    side: OutlineSide,
  ): Pick<TreeHandle, "reveal" | "expand" | "collapse" | "collapseAll"> {
    const isCurrent = () => this.current === side;
    return {
      reveal: async (node, options) => {
        if (isCurrent()) {
          await this.tree.reveal(withSide(side, node), options);
        }
      },
      expand: async (node) => {
        if (isCurrent()) {
          await this.tree.expand(withSide(side, node));
        }
      },
      collapse: async (node) => {
        if (isCurrent()) {
          await this.tree.collapse(withSide(side, node));
        }
      },
      collapseAll: async () => {
        if (isCurrent()) {
          await this.tree.collapseAll?.();
        }
      },
    };
  }

  /** A side's handle is disposed: its rows and message go, if it is the one in front. */
  private detach(side: OutlineSide, source: TreeSource): void {
    const state = this.sides[side];
    if (state.source !== source) {
      return;
    }
    state.source = undefined;
    state.message = undefined;
    if (this.current === side) {
      this.tree.refresh();
      this.showMessage();
    }
  }

  /** The rows of the side in front, with ids that name their side. */
  private mergedSource(): TreeSource {
    return {
      roots: async () => {
        const side = this.current;
        const source = side && this.sides[side].source;
        if (!side || !source) {
          return [];
        }
        return (await source.roots()).map((node) => withSide(side, node));
      },
      children: async (node) => {
        const owner = splitSide(node.id);
        const source = owner && this.sides[owner.side].source;
        if (!owner || !source || owner.side !== this.current) {
          return [];
        }
        const children = await source.children(unwrap(node, owner.id));
        return children.map((child) => withSide(owner.side, child));
      },
      parent: (node) => {
        const owner = splitSide(node.id);
        if (!owner) {
          return undefined;
        }
        const parent = this.sides[owner.side].source?.parent?.(
          unwrap(node, owner.id),
        );
        return parent && withSide(owner.side, parent);
      },
      drop: async (dragged, target) => {
        const owner = splitSide(dragged.id);
        const source = owner && this.sides[owner.side].source;
        if (!owner || !source?.drop || owner.side !== this.current) {
          return;
        }
        const targetOwner = target && splitSide(target.id);
        if (target && targetOwner?.side !== owner.side) {
          return;
        }
        await source.drop(
          unwrap(dragged, owner.id),
          target && targetOwner && unwrap(target, targetOwner.id),
        );
      },
    };
  }
}

function newSide(): SideState {
  return {
    source: undefined,
    message: undefined,
    visible: false,
    listeners: new Set(),
    expansionLost: false,
  };
}

function withSide(side: OutlineSide, node: TreeNode): TreeNode {
  return { ...node, id: `${side}:${node.id}` };
}

function splitSide(id: string): { side: OutlineSide; id: string } | undefined {
  for (const side of SIDES) {
    if (id.startsWith(`${side}:`)) {
      return { side, id: id.slice(side.length + 1) };
    }
  }
  return undefined;
}

function unwrap(node: TreeNode, id: string): TreeNode {
  return { ...node, id };
}

/** One slot per placeholder across a render tree, including in-flight loads. */
export const MAX_EMBEDS = 256;
const trees = new WeakMap<readonly string[], EmbedBudget>();

export class EmbedBudget {
  private readonly slots = new Set<HTMLElement>();

  static forAncestry(ancestry: readonly string[]): EmbedBudget {
    let budget = trees.get(ancestry);
    if (!budget) {
      budget = new EmbedBudget();
      trees.set(ancestry, budget);
    }
    return budget;
  }

  admit(node: HTMLElement): boolean {
    if (this.slots.size >= MAX_EMBEDS && !this.slots.has(node)) {
      return false;
    }
    this.slots.add(node);
    return true;
  }

  release(nodes: Iterable<HTMLElement>): void {
    for (const node of nodes) {
      this.slots.delete(node);
    }
  }
}

/** The nested render has a new ancestry array, but shares its parent's slots. */
export function nestedAncestry(
  parent: readonly string[],
  key: string,
): readonly string[] {
  const child = [...parent, key];
  trees.set(child, EmbedBudget.forAncestry(parent));
  return child;
}

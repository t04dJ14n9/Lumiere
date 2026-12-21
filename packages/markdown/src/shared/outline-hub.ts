import type { TreeHandle, TreeSource } from "./host";

/** The product whose tab is in front: a VSCodian note or a VSCodian PDF. */
export type OutlineSide = "markdown" | "pdf";

/**
 * The one Outline view of the VSCodian container. The composition root creates
 * it when the extension starts, so it exists whichever product starts first.
 * Each product attaches its source and gets a handle that acts only while the
 * product's own tab is in front: the other product's rows, messages and
 * reveals never reach the view.
 */
export interface OutlineHub {
  attach(side: OutlineSide, source: TreeSource): TreeHandle;
  /** Whether the one Outline view is shown, whichever product is in front. */
  readonly shown: boolean;
  /** Hides the Outline view when it is shown, and shows and focuses it otherwise. */
  toggle(): Promise<void>;
}

declare module "@workshop/core" {
  interface Services {
    /** The composition root: the Outline view both products share. */
    outlineHub: OutlineHub;
  }
}

/** The one Outline view's contributed id; the Markdown outline keeps it, so a view the reader moved keeps its place. */
export const OUTLINE_VIEW_ID = "vscodian.markdown.outline";

/** The context key naming the product in front, for the view's title actions and welcome text. */
export const OUTLINE_SIDE_CONTEXT = "vscodian.outline.side";

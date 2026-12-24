import { t } from "@workshop/l10n";

/**
 * Hard caps. A confirmation cannot raise them, and nothing is sampled to fit.
 * The most that stays usable: README, limits.
 */
export const HARD_MAX_NODES = 20_000;
export const HARD_MAX_EDGES = 100_000;
/** Long paths can make a drawing within the counts too large to send. */
export const HARD_MAX_PAYLOAD_BYTES = 8_000_000;
/**
 * The Local Graph pane stops sooner: it builds its whole drawing in one go on
 * each note switch and each save that changes a link.
 */
export const LOCAL_MAX_NODES = 2000;
export const LOCAL_MAX_EDGES = 20_000;

export interface Admission {
  accepted: boolean;
  nodeCount: number;
  edgeCount: number;
  reason?: string;
}

export function admit(
  nodes: readonly { id: string; missing?: boolean }[],
  edges: readonly unknown[],
  limits: { maxNodes: number; maxEdges: number },
): Admission {
  const nodeCount = nodes.length;
  const edgeCount = edges.length;
  const maxNodes = clamp(limits.maxNodes, HARD_MAX_NODES);
  const maxEdges = clamp(limits.maxEdges, HARD_MAX_EDGES);
  const missingCount = nodes.filter((node) => node.missing).length;
  const reason = refusal({
    nodeCount,
    missingCount,
    edgeCount,
    maxNodes,
    maxEdges,
  });
  return {
    accepted: reason === undefined,
    nodeCount,
    edgeCount,
    ...(reason ? { reason } : {}),
  };
}

export function isCurrentGeneration(
  applied: number,
  incoming: number,
): boolean {
  return incoming > applied;
}

function refusal(input: {
  nodeCount: number;
  missingCount: number;
  edgeCount: number;
  maxNodes: number;
  maxEdges: number;
}): string | undefined {
  const { nodeCount, missingCount, edgeCount, maxNodes, maxEdges } = input;
  if (nodeCount > maxNodes) {
    return tooManyDots(nodeCount - missingCount, missingCount, maxNodes);
  }
  if (edgeCount > maxEdges) {
    return t(
      "This graph has {0} links, more than the {1} it draws. Narrow it with the search box, which also takes a folder name, or the Types, Tags and Folders boxes.",
      edgeCount,
      maxEdges,
    );
  }
  return undefined;
}

/** A dot is a note or a missing note, so each is counted by its name. */
function tooManyDots(notes: number, missing: number, max: number): string {
  if (missing === 0) {
    return t(
      "This graph has {0} notes, more than the {1} dots it draws. Narrow it with the search box, which also takes a folder name, or the Types, Tags and Folders boxes, or turn on Existing files only.",
      notes,
      max,
    );
  }
  return t(
    "This graph has {0} notes and {1} missing notes, more than the {2} dots it draws. Narrow it with the search box, which also takes a folder name, or the Types, Tags and Folders boxes, or turn on Existing files only.",
    notes,
    missing,
    max,
  );
}

function clamp(value: number, hard: number): number {
  if (!Number.isFinite(value) || value < 1) {
    return hard;
  }
  return Math.min(hard, Math.floor(value));
}

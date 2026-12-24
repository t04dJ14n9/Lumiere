import type { TreeNode } from "../../shared/host";
import type { MentionLine } from "../../markdown/mentions";
import { contributionId } from "../../shared/setting-schema";

export const OPEN_COMMAND = contributionId("backlinks.open");

/** Opens a listed note, at its first mention when it has one. */
export function openNote(uri: string, first: MentionLine | undefined) {
  return { id: OPEN_COMMAND, args: first ? [uri, first.offset] : [uri] };
}

/** A PDF link's row: its page and passage, and the PDF place to show. */
export interface PdfRow {
  summary: string | undefined;
  place: string;
}

/**
 * Match row plus optional adjacent context rows (Obsidian extraContext). A PDF
 * link's row leads with what the link names (`summary`: its page and passage)
 * and keeps the line after it, because a narrow side bar cuts a long line
 * before its end.
 */
export function mentionNodes(
  parentId: string,
  uri: string,
  line: MentionLine,
  pdf?: PdfRow,
): TreeNode[] {
  const summary = pdf?.summary;
  const nodes: TreeNode[] = [];
  if (line.before !== undefined) {
    nodes.push({
      id: `${parentId}:${line.offset}:before`,
      label: line.before,
      tooltip: line.before,
    });
  }
  nodes.push({
    id: `${parentId}:${line.offset}`,
    label: summary ?? line.text,
    ...(summary === undefined ? {} : { description: line.text }),
    tooltip: line.text,
    command: {
      id: OPEN_COMMAND,
      args: pdf ? [uri, line.offset, pdf.place] : [uri, line.offset],
    },
  });
  if (line.after !== undefined) {
    nodes.push({
      id: `${parentId}:${line.offset}:after`,
      label: line.after,
      tooltip: line.after,
    });
  }
  return nodes;
}

import {
  gatherIdeContext,
  type IdeContextHostApis,
  type IdeContextPacket,
  type IdeContextCaps,
  DEFAULT_CAPS,
} from "@workshop/agents/ide-context";
import type { SourceSelection } from "../editor/api";

export interface MwIdeContextInput {
  uri: string;
  editorKind: "livePreview" | "text" | "unknown";
  panelId?: string;
  selection?: SourceSelection;
  host: IdeContextHostApis;
  caps?: IdeContextCaps;
}

/** Build a markdownWorkshop IdeContextPacket (no pdf key). */
export function buildMwIdeContextPacket(
  input: MwIdeContextInput,
): IdeContextPacket {
  return gatherIdeContext(
    input.host,
    {
      product: "markdownWorkshop",
      uri: input.uri,
      markdown: {
        editorKind: input.editorKind,
        ...(input.panelId ? { panelId: input.panelId } : {}),
      },
      ...(input.selection
        ? {
            selection: {
              from: input.selection.from,
              to: input.selection.to,
              startLine: input.selection.startLine,
              endLine: input.selection.endLine,
              text: input.selection.text,
              truncated: false,
            },
          }
        : {}),
    },
    input.caps ?? DEFAULT_CAPS,
  );
}

import { useDocuments } from "@embedpdf/react/runtime";
import { useCallback } from "react";
import type { NoteTextRequest } from "../shared/note-text-messages";
import { postToHost } from "./host";
import {
  composeNoteText,
  readNoteSelection,
  type NoteSources,
} from "./note-text";
import { currentViewSettings } from "./reading-position";
import { useTextAccess } from "./text-access";
import { selectionNumbers } from "./text-items";

/** Answer the extension's `noteText` for the open document. */
export function useNoteText(
  sources: () => Pick<NoteSources, "selection" | "selected" | "region">,
): (request: NoteTextRequest) => Promise<void> {
  const text = useTextAccess();
  const documents = useDocuments();
  return useCallback(
    async (request) => {
      const selected = await readNoteSelection({
        ...sources(),
        text,
        pageRef: (page) => documents.getPage(page - 1)?.ref,
      });
      const composed = await composeNoteText(request, selected, {
        numbers: selectionNumbers,
        cropOf: (page) => documents.getPage(page - 1)?.pdfCropBox,
        regionsEnabled: currentViewSettings().regionsEnabled,
      });
      postToHost({
        type: "noteText",
        requestId: request.requestId,
        ...(composed === undefined ? {} : { text: composed }),
      });
    },
    [sources, text, documents],
  );
}

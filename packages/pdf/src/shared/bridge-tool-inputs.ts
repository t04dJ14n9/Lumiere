import { z } from "zod";

export const bridgeServerInfo = { name: "agent-pdf-viewer", version: "0.1.0" };
export const bridgeInstructions = `The user reads and edits notes and PDFs in Lumiere. Your editor integration cannot see Lumiere selections. When the user refers to "this", "the selection", "here", "the page I'm on", or the open note or PDF, call get_ide_context, get_current_note_selection, or get_current_pdf_selection.`;

const pathArgument = z
  .string()
  .min(1)
  .max(4096)
  .optional()
  .describe(
    "A PDF inside the workspace (relative to a workspace folder, or absolute). Default: the last PDF viewed.",
  );

export const DEFAULT_MATCHES = 20;
export const MAX_MATCHES = 50;

export const toolInputs = {
  get_ide_context: {},
  list_pdf_annotations: { path: pathArgument },
  find_in_pdf: {
    path: pathArgument,
    query: z
      .string()
      .min(1)
      .max(500)
      .describe("The text to find, as it reads on the page."),
    maxResults: z
      .number()
      .int()
      .min(1)
      .max(MAX_MATCHES)
      .optional()
      .describe(`Matches to return (default ${DEFAULT_MATCHES}).`),
  },
  get_pdf_info: { path: pathArgument },
  find_notes_citing_pdf: { path: pathArgument },
  open_pdf_location: {
    link: z
      .string()
      .min(1)
      .max(4096)
      .describe("PDF path with optional #page=…&viewrect=… fragment."),
  },
  get_pdf_page_text: {
    path: pathArgument,
    firstPage: z.number().int().min(1).describe("The first page, 1-based."),
    lastPage: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("The last page (default: firstPage)."),
  },
  locate_pdf_quote: {
    path: pathArgument,
    quote: z
      .string()
      .min(1)
      .max(2000)
      .describe("The passage, as quoted: it may span lines."),
    prefix: z
      .string()
      .max(500)
      .optional()
      .describe("Text that must come right before the passage."),
    suffix: z
      .string()
      .max(500)
      .optional()
      .describe("Text that must come right after the passage."),
    page: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("Look on this page only (1-based)."),
  },
  get_current_note_selection: {},
  get_current_pdf_selection: {
    includeImage: z
      .boolean()
      .optional()
      .describe("Include a region's PNG snapshot as an image (default true)."),
  },
};

import type { Disposer } from "@workshop/core";
import type * as vscode from "vscode";
import type { AgentHandoff } from "./agentBridge/handoff";
import type { PdfPanels } from "./pdf/panels";
import type { RegionSnapshots } from "./pdfRegions/region-snapshots";
import type { PdfSettings } from "../settings";
import type { VscodePdfFiles } from "../pdf-files";
import type { NoteSelections } from "./agentBridge/note-selections";
import type { PdfBacklinkIndex } from "../../shared/pdf-backlink-index";

/** A missing index needs discovery. A ready one may have zero citations. */
export interface PdfVaults {
  sources(
    folder: string,
    path: string,
  ): Promise<
    | readonly {
        noteUri: string;
        /** Absent for dirty notes. Only the saved file may supply PDF citations. */
        links?: readonly { target: string; linkOffset: number }[];
      }[]
    | undefined
  >;
  onChange(listener: () => void): Disposer;
}

/** Opens a note in VSCodian at an offset of its file text. */
export interface PdfNoteOpener {
  /**
   * In editor group `column`, else beside the active group. False when
   * VSCodian cannot open notes.
   */
  open(uri: string, offset: number, column?: number): Promise<boolean>;
}

/**
 * The services PDF plugins share. The extension's composition root provides
 * `extensionContext` and `outputChannel` (shared with VSCodian);
 * each other service is provided by the plugin named beside it.
 */
declare module "@workshop/core" {
  interface Services {
    extensionContext: vscode.ExtensionContext;
    outputChannel: vscode.LogOutputChannel;
    /** Plugin `pdf`: every open PDF editor. */
    pdfPanels: PdfPanels;
    /** Plugin `pdf`: PDF files and the files kept beside them, through VS Code's file system. */
    pdfFiles: VscodePdfFiles;
    /** Plugin `pdf`: the extension's contributed settings, and writes to them. */
    pdfSettings: PdfSettings;
    /** Plugin `pdfRegions`: PNG snapshots of selected regions. */
    regionSnapshots: RegionSnapshots;
    /** Plugin `agentBridge`: the text and chat routing of Copy Link for Agent. */
    pdfHandoff: AgentHandoff;
    /** The composition root: the selection in the Markdown editor, for agents. */
    noteSelections: NoteSelections;
    /** Plugin `pdfBacklinks`: derived vault Markdown → PDF deep-link index. */
    pdfBacklinkIndex: Pick<PdfBacklinkIndex, "hitsFor">;
    /** The composition root's read-only view of open Markdown vaults. */
    pdfVaults: PdfVaults;
    /** The composition root: VSCodian's own way to open a note. */
    pdfNoteOpener: PdfNoteOpener;
  }
}

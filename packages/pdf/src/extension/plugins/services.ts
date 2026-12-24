import type { Disposer } from "@workshop/core";
import type * as vscode from "vscode";
import type { AgentHandoff } from "./agentBridge/handoff";
import type { PdfPanels } from "./pdf/panels";
import type { RegionSnapshots } from "./pdfRegions/region-snapshots";
import type { PdfSettings } from "../settings";
import type { VscodePdfFiles } from "../pdf-files";
import type { NoteSelections } from "./agentBridge/note-selections";
import type { LinkingNote } from "../../shared/pdf-backlink-index";
import type { BacklinkLookup } from "./pdfBacklinks/lookup";

/** What the vault index knows of the links to one PDF. */
export interface PdfLinks {
  /**
   * The vault that contains the PDF, and its path there; absent for a PDF
   * outside every workspace folder.
   */
  vault?: { root: string; path: string };
  /** The notes that may link to it. */
  notes: readonly LinkingNote[];
  /** Whether that vault lists a file at this vault path. */
  hasFile(path: string): boolean;
}

/** The composition root's read-only view of the Markdown vaults. */
export interface PdfVaults {
  /** Starts the PDF's vault if nothing has; resolves once it is built. */
  linksTo(pdfUri: string): Promise<PdfLinks>;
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
    /** Plugin `pdfBacklinks`: the Markdown links that open a PDF. */
    pdfBacklinks: BacklinkLookup;
    /** The composition root's read-only view of the Markdown vaults. */
    pdfVaults: PdfVaults;
    /** The composition root: VSCodian's own way to open a note. */
    pdfNoteOpener: PdfNoteOpener;
  }
}

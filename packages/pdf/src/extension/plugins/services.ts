import type { Disposer } from "@workshop/core";
import type * as vscode from "vscode";
import type { AgentHandoff } from "./agentBridge/handoff";
import type { PdfPanels } from "./pdf/panels";
import type { RegionSnapshots } from "./pdfRegions/region-snapshots";
import type { PdfSettings } from "../settings";
import type { PdfFiles } from "../../shared/host";
import type { NoteSelections } from "./agentBridge/note-selections";
import type { LinkingNote } from "../../shared/pdf-backlink-index";
import type { BacklinkLookup } from "./pdfBacklinks/lookup";

/** What the vault index knows of the links to one PDF. */
export interface PdfLinks {
  /** The PDF's path in its vault; absent outside every workspace folder. */
  path?: string;
  /**
   * The links that open it, note by note. For a PDF no vault holds these are
   * every link of the open vaults to any PDF.
   */
  notes: readonly LinkingNote[];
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

/** Writes into the Markdown note the reader used last. */
export interface NoteInserter {
  /**
   * Insert `text` at its cursor, as a paragraph of its own, and go to it.
   * False when there is no such note open.
   */
  insert(text: string): Promise<boolean>;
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
    pdfFiles: PdfFiles;
    /** Plugin `pdf`: the extension's contributed settings, and writes to them. */
    pdfSettings: PdfSettings;
    /** Plugin `pdfRegions`: PNG snapshots of selected regions. */
    regionSnapshots: RegionSnapshots;
    /** Plugin `agentBridge`: the text and chat routing of Copy Link for Agent. */
    pdfHandoff: AgentHandoff;
    /** The composition root: the selection in the Markdown editor, for agents. */
    noteSelections: NoteSelections;
    /** The composition root: Add Quote to Note. */
    noteInserter: NoteInserter;
    /** Plugin `pdfBacklinks`: the Markdown links that open a PDF. */
    pdfBacklinks: BacklinkLookup;
    /** The composition root's read-only view of the Markdown vaults. */
    pdfVaults: PdfVaults;
    /** The composition root: VSCodian's own way to open a note. */
    pdfNoteOpener: PdfNoteOpener;
  }
}

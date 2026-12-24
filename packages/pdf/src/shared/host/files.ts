/** The PDF files the viewer shows: reading, watching, naming and replacing them. */
export interface PdfFiles {
  /** The file's bytes; rejects when it cannot be read. */
  read(uri: string): Promise<Uint8Array>;
  /**
   * Calls `onChange` when the file is written or replaced, and when it is
   * deleted if the host can tell (the reload then fails and says so). A
   * URI the host cannot watch (not a file) never calls it.
   */
  watch(uri: string, onChange: () => void): () => void;
  /** The path agents and messages show: workspace-relative when inside one, with `/`. */
  displayPath(uri: string): string;
  /**
   * The file's size in bytes, so a PDF over `MAX_PDF_BYTES` is refused before
   * it is read.
   */
  size(uri: string): Promise<number>;
  /** SHA-256 hex of the file on disk. */
  hash(uri: string): Promise<string>;
  /**
   * Atomically replace the file with `bytes`, whose SHA-256 the caller passes as
   * `sha256` (computed once for the save, so the host does not hash them again).
   * Rejects for a URI that is not a local file.
   */
  writeAtomic(
    uri: string,
    bytes: Uint8Array,
    sha256: string,
  ): Promise<{ sha256: string }>;
  /**
   * The annotation file kept for the PDF at `uri` whose bytes hash to
   * `sha256` (see `annotation-store`).
   */
  annotations: PdfAnnotationFiles;
}

export interface PdfAnnotationFiles {
  /** The file's text; undefined when there is none. */
  read(uri: string, sha256: string): Promise<string | undefined>;
  /**
   * Replace the file with `change.written`, or remove it when that is
   * undefined, comparing with `change.disk` immediately before publishing.
   * False, writing nothing, when the file no longer holds that.
   */
  replace(
    uri: string,
    sha256: string,
    change: { disk: string | undefined; written: string | undefined },
  ): Promise<boolean>;
  /**
   * Which file that is: two PDFs with the same bytes in two folders may
   * keep theirs apart.
   */
  key(uri: string, sha256: string): string;
  /**
   * Calls `onChange` when the file may have changed on disk, whoever wrote
   * it (another window's extension host too); this host's own writes may
   * call it as well.
   */
  watch(uri: string, sha256: string, onChange: () => void): () => void;
}

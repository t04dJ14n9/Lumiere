import { createHash } from "node:crypto";
import type { PdfAnnotationFiles, PdfFiles } from "../../../src/shared/host";

/** A test's annotation file: how it is read and written, and where it is. */
export interface FakeAnnotationFile {
  read: PdfAnnotationFiles["read"];
  write(uri: string, sha256: string, text: string | undefined): Promise<void>;
  key?: PdfAnnotationFiles["key"];
  watch?: PdfAnnotationFiles["watch"];
}

/**
 * Annotation files over `read` and `write`, which replace only a file that
 * still holds what the caller read, as the real ones do.
 */
export function fakeAnnotationFiles(
  file: Partial<FakeAnnotationFile> = {},
): PdfAnnotationFiles {
  const {
    read = async () => undefined,
    write = async () => undefined,
    key = (_uri, sha256) => sha256,
    watch = () => () => undefined,
  } = file;
  return {
    read,
    key,
    watch,
    replace: async (uri, sha256, change) => {
      if ((await read(uri, sha256)) !== change.disk) {
        return false;
      }
      await write(uri, sha256, change.written);
      return true;
    },
  };
}

/** A whole set of PDF files for a test to override: one small PDF, unchanged. */
export function fakePdfFiles(overrides: Partial<PdfFiles> = {}): PdfFiles {
  const files: PdfFiles = {
    read: async () => new Uint8Array([37, 80, 68, 70]),
    watch: () => () => undefined,
    displayPath: () => "papers/paper.pdf",
    size: async () => 0,
    hash: async (uri) =>
      createHash("sha256")
        .update(await files.read(uri))
        .digest("hex"),
    writeAtomic: async (_uri, _bytes, sha256) => ({ sha256 }),
    annotations: fakeAnnotationFiles(),
    ...overrides,
  };
  return files;
}

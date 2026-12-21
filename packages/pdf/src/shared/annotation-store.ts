/**
 * VSCodian's annotations on a PDF, kept outside it so its bytes never change:
 * one EmbedPDF annotation bundle per PDF SHA-256, so every copy of a PDF,
 * moved or renamed, shows the same annotations.
 */
import { AnnotationTransfer } from "@embedpdf/engine-core/public";
import type {
  Annotation,
  AnnotationBundle,
  AnnotationRef,
} from "@embedpdf/engine-core/public";

/** The default folder of the annotation files, relative to the PDF's workspace folder. */
export const ANNOTATION_STORE_FOLDER = ".vscodian/pdf-annotations";

/**
 * Where `vscodian.pdf.annotations.folder` puts the annotation files: under
 * the PDF's workspace folder (a relative path), under the home folder
 * (`~/…`), or at an absolute path. Empty or not a string: the default.
 */
export type AnnotationFolder =
  | { from: "workspace" | "home"; segments: string[] }
  | { from: "absolute"; path: string };

export function annotationFolder(setting: unknown): AnnotationFolder {
  const text = typeof setting === "string" ? setting.trim() : "";
  if (text === "") {
    return { from: "workspace", segments: segments(ANNOTATION_STORE_FOLDER) };
  }
  if (text === "~" || /^~[\\/]/u.test(text)) {
    return { from: "home", segments: segments(text.slice(1)) };
  }
  if (/^(?:[\\/]|[A-Za-z]:[\\/])/u.test(text)) {
    return { from: "absolute", path: text };
  }
  return { from: "workspace", segments: segments(text) };
}

const SHA256 = /^[0-9a-f]{64}$/u;

/** The annotation file's name for a PDF with this content hash. */
export function annotationStoreName(sha256: string): string {
  if (!SHA256.test(sha256)) {
    throw new Error(`Not a SHA-256: ${sha256}`);
  }
  return `${sha256}.json`;
}

/** The file's text, or undefined when there is nothing to keep (no file). */
export function serializeAnnotations(
  bundle: AnnotationBundle,
): string | undefined {
  if (bundle.items.length === 0) {
    return undefined;
  }
  const file: unknown = JSON.parse(AnnotationTransfer.stringify(bundle));
  return `${JSON.stringify(file, null, 2)}\n`;
}

export interface StoredAnnotations {
  bundle: AnnotationBundle;
}

/**
 * The annotations in a file's text; undefined when it is not one. Rejects
 * with the engine's error for a bundle that is damaged (a drawing that does
 * not match its hash) or too large, which `undefined` would hide.
 */
export async function parseAnnotations(
  text: string,
): Promise<StoredAnnotations | undefined> {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(file) || file.format !== "embedpdf/annotations") {
    return undefined;
  }
  return { bundle: await AnnotationTransfer.parse(text) };
}

/** Popups and replies inherit ownership from their parent. */
export function isOwnedAnnotation(
  data: Annotation | AnnotationBundle["items"][number]["data"],
  isOwn: (ref: AnnotationRef) => boolean,
): boolean {
  const owner =
    data.subtype === "popup" ? data.parent : (data.reply?.to ?? null);
  return isOwn(data.ref) || (owner !== null && isOwn(owner));
}

/**
 * The bundle with only the annotations VSCodian owns: what the file keeps.
 * A reply or popup goes with the annotation it belongs to, and the drawings
 * no kept annotation names are left out (a bundle that names none is refused).
 */
export function keepOwned(
  bundle: AnnotationBundle,
  isOwn: (ref: AnnotationRef) => boolean,
): AnnotationBundle {
  const items = bundle.items.filter(({ data }) =>
    isOwnedAnnotation(data, isOwn),
  );
  const named = new Set<string>(
    items.flatMap((item) => Object.values(item.resources)),
  );
  const resources = Object.fromEntries(
    Object.entries(bundle.resources).filter(([id]) => named.has(id)),
  );
  return { ...bundle, items, resources } as AnnotationBundle;
}

/**
 * Whether a workspace-relative path is inside one of `folders` (also
 * workspace-relative), where a vault keeps sources that must not change.
 */
export function inProtectedFolder(
  path: string,
  folders: readonly string[],
): boolean {
  const parts = segments(path);
  return folders.some((folder) => {
    const prefix = segments(folder);
    return (
      prefix.length > 0 &&
      prefix.length < parts.length &&
      prefix.every((part, index) => part === parts[index])
    );
  });
}

function segments(path: string): string[] {
  return path
    .replaceAll("\\", "/")
    .split("/")
    .filter((part) => part !== "" && part !== ".");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The links of the vault's canvases, which the index does not read: a base's
 * `file.links` of a canvas, and the backlinks of what a canvas links or holds.
 */
import { metadata } from "../../markdown/metadata";
import { record } from "../../shared/guards";
import { linkLabel } from "../../shared/vault-path";
import type { VaultFile, VaultIndex } from "../vault/api";
import type { BaseNoteEntry } from "./api";
import { linkFields, linkList, type Link } from "./base-note";

type CanvasFields = Pick<BaseNoteEntry, "links" | "linkLabels" | "embeds">;

/**
 * A canvas's links as Obsidian 1.16.2 lists them in a base: the links and
 * embeds of its text cards, then the files of its file cards and group
 * backgrounds. It has no `file.embeds`.
 */
export function canvasLinks(text: string): CanvasFields {
  const nodes = canvasNodes(text);
  const written = nodes.flatMap((node) =>
    node.type === "text" && typeof node.text === "string"
      ? linkList(metadata(node.text))
      : [],
  );
  return {
    ...linkFields([...written, ...nodes.flatMap(heldFile)]),
    embeds: [],
  };
}

/** The nodes of a JSON Canvas; none for a file that is not one. */
function canvasNodes(text: string): Record<string, unknown>[] {
  try {
    const data: unknown = JSON.parse(text);
    return record(data) && Array.isArray(data.nodes)
      ? data.nodes.filter(record)
      : [];
  } catch {
    return [];
  }
}

/** The file a file card shows, or a group has behind it. */
function heldFile(node: Record<string, unknown>): Link[] {
  const { type, file, subpath, background } = node;
  let target: unknown;
  if (type === "file" && typeof file === "string") {
    target = typeof subpath === "string" ? file + subpath : file;
  } else if (type === "group") {
    target = background;
  }
  return typeof target === "string" && target
    ? [{ target, label: linkLabel(target) }]
    : [];
}

/** Every canvas's links, each file read again only after it changed. */
export class VaultCanvases {
  private read = new Map<string, { stamp: string; fields: CanvasFields }>();
  private reading = Promise.resolve();

  constructor(
    private readonly vault: VaultIndex,
    private readonly load: (uri: string) => Promise<Uint8Array>,
  ) {}

  get(path: string): CanvasFields | undefined {
    return this.read.get(path)?.fields;
  }

  /** Reads what changed since the last time, one pass after another. */
  refresh(): Promise<void> {
    this.reading = this.reading.then(() => this.readChanged());
    return this.reading;
  }

  private async readChanged(): Promise<void> {
    const files =
      typeof this.vault.files === "function" ? this.vault.files() : [];
    const canvases = files.filter(
      (file) => file.extension.toLowerCase() === "canvas",
    );
    const read = await Promise.all(canvases.map((file) => this.readOne(file)));
    this.read = new Map(read.flat());
  }

  /** The canvas's entry in `read`; none while it cannot be read. */
  private async readOne(file: VaultFile) {
    const stamp = `${file.mtime}:${file.size}`;
    const known = this.read.get(file.path);
    if (known?.stamp === stamp) {
      return [[file.path, known] as const];
    }
    try {
      const text = new TextDecoder().decode(await this.load(file.uri));
      return [[file.path, { stamp, fields: canvasLinks(text) }] as const];
    } catch {
      return [];
    }
  }
}

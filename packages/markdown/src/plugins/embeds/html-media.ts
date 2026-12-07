import type { RenderPass } from "../render/api";
import type { Resources } from "../resources/api";
import type { PassEmbeds } from "./post-process";
import { missingEmbedText, noteName } from "./missing";
import { vaultEmbedResource } from "./resource-cache";

/**
 * Raw HTML media whose path Render set aside (`data-resource-src`,
 * `data-resource-poster`: render/html-images.ts). Only these elements: the
 * attribute on anything else (an iframe whose address Render already
 * checked) is never followed.
 */
export const HTML_MEDIA_PATH = [
  "video[data-resource-src]",
  "audio[data-resource-src]",
  "video > source[data-resource-src]",
  "audio > source[data-resource-src]",
  "video[data-resource-poster]",
].join(", ");

interface DeferredPath {
  element: Element;
  attribute: "src" | "poster";
  target: string;
}

/**
 * Gives a raw `<video>`, `<audio>` or `<source>` the file its path names,
 * resolved from the note's folder as a Markdown embed is, on the author's
 * own element: its controls, size and other sources stay as written. A path
 * that does not resolve leaves the element empty, saying why in its title,
 * and is tried again when the host finds new files; a file that changes is
 * loaded again.
 */
export class HtmlMediaPaths {
  private readonly paths: DeferredPath[] = [];
  private readonly missing = new Set<DeferredPath>();
  /** The file each resolved path shows (a resource's `source`). */
  private readonly shown = new Map<DeferredPath, string>();
  /** The title an element had before a missing file's reason replaced it. */
  private readonly ownTitles = new Map<Element, string | null>();
  private isActive = true;

  constructor(
    private readonly options: {
      container: ParentNode;
      resources: Resources;
      documentUri: string | undefined;
    },
  ) {}

  start(): void {
    for (const element of this.options.container.querySelectorAll(
      HTML_MEDIA_PATH,
    )) {
      for (const attribute of ["src", "poster"] as const) {
        const target = element.getAttribute(`data-resource-${attribute}`);
        if (target !== null && (attribute === "src" || isVideo(element))) {
          this.paths.push({ element, attribute, target });
        }
      }
    }
    this.paths.forEach((path) => this.resolve(path));
  }

  retryMissing(): void {
    const missing = [...this.missing];
    this.missing.clear();
    missing.forEach((path) => this.resolve(path));
  }

  reload(sources: ReadonlySet<string>): void {
    for (const [path, source] of this.shown) {
      if (sources.has(source)) {
        this.resolve(path);
      }
    }
  }

  dispose(): void {
    this.isActive = false;
  }

  private resolve(path: DeferredPath): void {
    const { resources, documentUri } = this.options;
    const { file, fragment } = splitTarget(path.target);
    void Promise.resolve(
      vaultEmbedResource(resources, {
        target: file,
        documentUri,
        isWiki: false,
      }),
    ).then(
      (resource) => {
        if (!this.isActive) {
          return;
        }
        this.shown.set(path, resource.source);
        this.restoreTitle(path.element);
        path.element.setAttribute(path.attribute, resource.url + fragment);
        reloadParentMedia(path.element);
      },
      () => {
        if (!this.isActive) {
          return;
        }
        this.missing.add(path);
        if (!this.ownTitles.has(path.element)) {
          this.ownTitles.set(path.element, path.element.getAttribute("title"));
        }
        path.element.setAttribute(
          "title",
          missingEmbedText(path.target, { note: noteName(documentUri) }),
        );
      },
    );
  }

  private restoreTitle(element: Element): void {
    if (!this.ownTitles.has(element)) {
      return;
    }
    const title = this.ownTitles.get(element);
    this.ownTitles.delete(element);
    if (title === null || title === undefined) {
      element.removeAttribute("title");
    } else {
      element.setAttribute("title", title);
    }
  }
}

/**
 * A pass's embeds together with its raw HTML media (`HtmlMediaPaths`), so the
 * media's missing files are retried, and changed files reloaded, with them.
 */
export function withHtmlMedia(
  embeds: PassEmbeds,
  options: { pass: RenderPass; resources: Resources },
): PassEmbeds {
  const media = new HtmlMediaPaths({
    container: options.pass.container,
    resources: options.resources,
    documentUri: options.pass.documentUri,
  });
  media.start();
  return {
    prepareImage: (host, zooms, restore) =>
      embeds.prepareImage(host, zooms, restore),
    retryMissing() {
      embeds.retryMissing();
      media.retryMissing();
    },
    reload(sources) {
      embeds.reload(sources);
      media.reload(sources);
    },
    dispose() {
      media.dispose();
      embeds.dispose();
    },
  };
}

/**
 * The file a path names, and the fragment the media reads (`#t=30` starts a
 * video at 30 s). A query names no file in the vault: it is dropped.
 */
function splitTarget(target: string): { file: string; fragment: string } {
  const hash = target.indexOf("#");
  const path = hash < 0 ? target : target.slice(0, hash);
  const query = path.indexOf("?");
  return {
    file: query < 0 ? path : path.slice(0, query),
    fragment: hash < 0 ? "" : target.slice(hash),
  };
}

function isVideo(element: Element): boolean {
  return element.localName === "video";
}

/**
 * A `<source>` given its `src` after insertion is read only when its media
 * element loads again; a `<video>` or `<audio>` loads its own `src` when set.
 */
function reloadParentMedia(element: Element): void {
  if (element.localName !== "source") {
    return;
  }
  element.parentElement?.closest<HTMLMediaElement>("video, audio")?.load();
}

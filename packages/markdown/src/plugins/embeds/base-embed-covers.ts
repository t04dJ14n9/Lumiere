/**
 * The covers of a cards view: what its `image` property names on each row, a
 * picture of the vault (an `image()`, a link or a path), a web address or a
 * colour.
 */
import type {
  BaseCellValue,
  BaseEvaluatedRow,
  BaseViewConfig,
} from "../../markdown/bases";
import { pictureUrl, type PictureSource, type RenderEnv } from "./base-values";

/** The cover's box, filled once its picture is found; none without `image`. */
export function cardCover(
  env: RenderEnv,
  row: BaseEvaluatedRow,
  view: BaseViewConfig,
): HTMLElement[] {
  if (view.image === undefined) {
    return [];
  }
  const cover = env.doc.createElement("div");
  cover.className = "bases-cards-cover";
  cover.style.aspectRatio = `1 / ${view.imageAspectRatio ?? 1}`;
  const cell = firstItem(row.cells[view.image]);
  const written = writtenPicture(cell);
  const show = (url: string) => {
    const image = env.doc.createElement("img");
    image.src = url;
    image.alt = "";
    image.loading = "lazy";
    image.style.objectFit = view.imageFit ?? "cover";
    cover.append(image);
  };
  if (cell?.kind === "string" && /^#[0-9a-f]{6}$/i.test(written.src)) {
    cover.style.backgroundColor = written.src;
  } else {
    // A card without its picture keeps the box, so the cards stay in line.
    void pictureUrl({ ...env, note: row.entry.path }, written).then(
      (url) => url && show(url),
      () => undefined,
    );
  }
  return [cover];
}

/** A list's cover is its first item's. */
function firstItem(cell: BaseCellValue | undefined): BaseCellValue | undefined {
  return cell?.kind === "list" ? firstItem(cell.items[0]) : cell;
}

/** The file or address a cover's value names; empty for any other value. */
function writtenPicture(cell: BaseCellValue | undefined): PictureSource {
  switch (cell?.kind) {
    case "image":
      return cell;
    case "link": {
      // A file whose name holds `#` or `|` is linked by its encoded path.
      const src =
        cell.wiki === false
          ? decodeURIComponent(cell.target).slice(1)
          : cell.target;
      return { src, inVault: true };
    }
    case "url":
      return { src: cell.target };
    case "string":
      return { src: cell.value.trim() };
    default:
      return { src: "" };
  }
}

/**
 * What an image's zoom is kept under: the file it shows and the size written
 * with it (`![[a.png|200]]`, `![alt|200](a.png)`), as a diagram's zoom is
 * kept under its source. Two images of one file with the same written size
 * show the same zoom; a different written size is another key, so a resized
 * image starts again from 100 %. The file is the one the link resolved to,
 * so the same relative link in notes in two folders names two files.
 *
 * Nothing about where the image is drawn goes into the key: CodeMirror
 * reuses a widget's DOM for an equal link, a table keeps a cell's DOM when
 * its row moves, and a callout's image is drawn by another widget once its
 * source shows. With the key on the file, each of those still shows its zoom.
 */
export function zoomKeyOf(
  file: string,
  width: string | null,
  height: string | null,
): string {
  return JSON.stringify([file, width, height]);
}

/** The zoom key of a drawn image: its file, and its written width and height. */
export function imageZoomKey(image: HTMLImageElement): string {
  return zoomKeyOf(
    imageFile(image),
    image.getAttribute("width"),
    image.getAttribute("height"),
  );
}

/**
 * The file an image shows: the one its link resolved to, set when it is
 * drawn (`data-file`), else the link as written, else its address.
 */
export function imageFile(image: HTMLImageElement): string {
  return (
    image.dataset.file ??
    image.closest<HTMLElement>("[data-resource]")?.dataset.resource ??
    image.getAttribute("src") ??
    ""
  );
}

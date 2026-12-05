/**
 * What an image's zoom is kept under: its link, the file it names and the
 * size written with it (`![[a.png|200]]`, `![alt|200](a.png)`), as a
 * diagram's zoom is kept under its source. Two images with the same link
 * show the same zoom; a different written size is another key, so a resized
 * image starts again from 100 %.
 *
 * Nothing about where the image is drawn goes into the key: CodeMirror
 * reuses a widget's DOM for an equal link, a table keeps a cell's DOM when
 * its row moves, and a callout's image is drawn by another widget once its
 * source shows. With the key on the link, each of those still shows the
 * link's zoom.
 */
export function imageZoomKey(image: HTMLImageElement): string {
  const link =
    image.closest<HTMLElement>("[data-resource]")?.dataset.resource ??
    image.getAttribute("src") ??
    "";
  return JSON.stringify([
    link,
    image.getAttribute("width"),
    image.getAttribute("height"),
  ]);
}

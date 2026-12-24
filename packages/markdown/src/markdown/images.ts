/** What an embed or Markdown image shows: its target, without size or heading. */
function embedTarget(source: string): string {
  const wiki = /^!\[\[([^\]|#^]*)/u.exec(source)?.[1];
  const markdown = /^!\[[^\]]*\]\(\s*(?:<([^>\n]*)>|([^)\s]*))/u.exec(source);
  const written = markdown?.[1] ?? markdown?.[2];
  return (wiki ?? written?.split("#")[0] ?? "").trim();
}

const IMAGE = /\.(?:bmp|png|jpe?g|gif|svg|webp|avif)$/iu;

const INVERT = "#invert";

/**
 * Whether an image's target asks for inverted colours in dark themes, as
 * Obsidian 1.16 reads it: an image file of the vault whose target ends in
 * `#invert`, lower case.
 */
export function invertsInDarkThemes(target: string): boolean {
  return (
    target.endsWith(INVERT) &&
    IMAGE.test(target.slice(0, -INVERT.length)) &&
    !/^(?:https?:|data:|\/\/)/iu.test(target)
  );
}

/**
 * Whether an embed (`![[a.png]]`) or Markdown image (`![](a.png)`) shows an
 * image file, which stays drawn while its source shows (and can be
 * selected and resized).
 */
export function embedsImage(source: string): boolean {
  const target = embedTarget(source);
  // Pasted / inspector data URLs have no file extension but are images
  // like image files.
  return IMAGE.test(target) || /^data:image\//i.test(target);
}

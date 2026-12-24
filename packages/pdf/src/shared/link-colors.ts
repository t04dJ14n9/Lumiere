/**
 * The colours a note's link to a PDF can give its highlight
 * (`paper.pdf#page=3&selection=…&color=red`), in the words of Obsidian's
 * PDF++ plugin, whose links VSCodian reads and writes: a name from the
 * reader's palette (`vscodian.pdf.linkColors`, PDF++'s own four at first), or
 * `r,g,b`.
 */
export type LinkColors = Readonly<Record<string, string>>;

/** PDF++'s palette, by the lower-case names it writes in links. */
export const DEFAULT_LINK_COLORS: LinkColors = {
  yellow: "#ffd000",
  red: "#ea5252",
  note: "#086ddd",
  important: "#bb61e5",
};

/** The setting's names (in lower case, as links are matched) that have a `#rrggbb` colour. */
export function parseLinkColors(value: unknown): LinkColors {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return DEFAULT_LINK_COLORS;
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([name, color]) =>
      typeof color === "string" && /^#[\da-f]{6}$/i.test(color) && name.trim()
        ? [[name.trim().toLowerCase(), color]]
        : [],
    ),
  );
}

/**
 * The CSS colour a link's `color` names; undefined for none, or a name the
 * palette has not, which are drawn in the default colour, as PDF++ does.
 */
export function linkColor(
  color: string | undefined,
  palette: LinkColors,
): string | undefined {
  if (color === undefined) {
    return undefined;
  }
  const channels = /^(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})$/.exec(color.trim());
  if (channels) {
    const [red, green, blue] = channels.slice(1).map(Number);
    return `rgb(${red}, ${green}, ${blue})`;
  }
  const name = color.trim().toLowerCase();
  return Object.hasOwn(palette, name) ? palette[name] : undefined;
}

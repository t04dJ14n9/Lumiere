/**
 * How a base draws each kind of value, and the pictures of the vault it shows.
 */
import { t } from "@workshop/l10n";
import type { BaseCellValue } from "../../markdown/bases";
import { mediaKind } from "../../shared/media-kinds";
import { extensionOf } from "../../shared/vault-path";
import { propertyFlairIcon } from "../../webview/ui/icons";
import { lucideIcon } from "../../webview/ui/lucide-icon";
import type { RenderService } from "../render/api";
import {
  createExternalLink,
  createNoteLink,
  wireInteractiveClick,
  type OpenBaseTarget,
} from "./base-links";

/**
 * The page's address of the vault picture `target` names in the file at the
 * vault path `note`, else undefined.
 */
export type BasePicture = (
  target: string,
  note: string,
) => Promise<string | undefined>;

/** What drawing a base's values needs of the page it is shown in. */
export interface BaseHost {
  render: Pick<RenderService, "trusted" | "insertHtml">;
  /** Called when a value that loads later changes the base's height. */
  measure(): void;
}

export interface RenderEnv {
  doc: Document;
  open: OpenBaseTarget;
  /** A date value's stored text as the reader's settings show it. */
  formatDate(stored: string): string;
  /** Without it, no picture of the vault is shown. */
  picture?: BasePicture;
  /** Without it, no web picture and no HTML is shown. */
  host?: BaseHost;
  /** The vault path of the file the value being drawn is in. */
  note: string;
}

export interface ValueStyle {
  /** A note property's list is drawn as pills, like the property's widget. */
  pills?: boolean;
  /** A card shows an empty list as a dash. */
  card?: boolean;
}

/**
 * A value that could not be worked out: a warning mark and the message, cut
 * to the cell's width until a click.
 */
function errorMark(env: RenderEnv, message: string): HTMLElement {
  const button = env.doc.createElement("button");
  button.type = "button";
  button.className = "bases-value-error";
  button.title = message;
  button.setAttribute("aria-expanded", "false");
  button.innerHTML = propertyFlairIcon("warning");
  const text = env.doc.createElement("span");
  text.className = "bases-value-error-message";
  text.textContent = message;
  button.append(text);
  wireInteractiveClick(button, () => {
    const isExpanded = button.classList.toggle("is-expanded");
    button.setAttribute("aria-expanded", String(isExpanded));
    env.host?.measure();
  });
  return button;
}

/** A tag is a pill that searches for it, as in the note. */
function tagPill(env: RenderEnv, tag: string): HTMLElement {
  const name = tag.replace(/^#/, "");
  const pill = env.doc.createElement("button");
  pill.type = "button";
  pill.className = "multi-select-pill tag";
  pill.dataset.tag = name;
  pill.setAttribute("aria-label", t("Search tag #{0}", name));
  pill.textContent = name;
  pill.addEventListener("mousedown", (event) => event.stopPropagation());
  return pill;
}

/** What names a picture: an address, or a path or link of the vault. */
export type PictureSource = Pick<
  Extract<BaseCellValue, { kind: "image" }>,
  "src" | "inVault"
>;

/**
 * The address a picture is shown from, or nothing to show. A text with a colon
 * is an address, though a vault file's name may hold one; any other names a
 * picture of the vault, from the row's file.
 */
export async function pictureUrl(
  env: RenderEnv,
  { src, inVault }: PictureSource,
): Promise<string | undefined> {
  if (!inVault && src.includes(":")) {
    const isRemote = /^https?:/i.test(src);
    return isRemote && !env.host?.render.trusted ? undefined : src;
  }
  // An empty name would resolve to the row's own file.
  return src ? env.picture?.(src, env.note) : undefined;
}

async function showPicture(
  env: RenderEnv,
  image: HTMLImageElement,
  source: PictureSource,
): Promise<void> {
  const { src, inVault } = source;
  // Of the vault, only a picture's name (`a.png#x`, `C#.png`) is looked for:
  // a column of notes or of words costs no request.
  const isAddress = !inVault && src.includes(":");
  const names = [src, extensionOf(src)];
  if (!isAddress && !names.some((name) => mediaKind(name) === "image")) {
    return;
  }
  // A picture that is not there leaves its name.
  const url = await pictureUrl(env, source).catch(() => undefined);
  if (url) {
    image.addEventListener("load", () => env.host?.measure(), { once: true });
    image.src = url;
  }
}

function picture(env: RenderEnv, source: PictureSource): HTMLElement {
  const image = env.doc.createElement("img");
  image.className = "bases-image";
  image.alt = source.src;
  void showPicture(env, image, source);
  return image;
}

function icon(env: RenderEnv, name: string): HTMLElement {
  const holder = env.doc.createElement("span");
  holder.setAttribute("aria-label", name);
  holder.setAttribute("role", "img");
  void lucideIcon(name).then((svg) => {
    holder.innerHTML = svg;
    env.host?.measure();
  });
  return holder;
}

/** HTML through the note renderer's sanitizer, its pictures from the vault. */
function html(env: RenderEnv, source: string): HTMLElement {
  const holder = env.doc.createElement("span");
  holder.className = "bases-html markdown-rendered";
  const { host } = env;
  void host?.render.insertHtml?.(holder, source).then(async () => {
    // The renderer leaves an `<img>` naming a vault file for us to resolve.
    for (const image of holder.querySelectorAll<HTMLImageElement>(
      "img[data-resource]",
    )) {
      const src = image.dataset.resource ?? "";
      await showPicture(env, image, { src, inVault: true });
    }
    host.measure();
  });
  return holder;
}

function linkValue(
  env: RenderEnv,
  cell: Extract<BaseCellValue, { kind: "link" }>,
): HTMLElement {
  const link = createNoteLink(env, cell.target, cell.label, cell.wiki);
  if (cell.unresolved) {
    link.className = "internal-link is-unresolved";
  }
  return showDisplay(env, link, cell.display);
}

/** A link's display that is no text takes its label's place. */
function showDisplay(
  env: RenderEnv,
  link: HTMLElement,
  display: BaseCellValue | undefined,
): HTMLElement {
  if (display) {
    link.replaceChildren(renderCellValue(env, display));
  }
  return link;
}

/** The text of a cell that is nothing but text. */
function plainText(env: RenderEnv, cell: BaseCellValue): string {
  switch (cell.kind) {
    case "number":
      return Number.isFinite(cell.value) || Number.isNaN(cell.value)
        ? String(cell.value)
        : "∞";
    case "date":
      return env.formatDate(cell.value);
    case "string":
    case "duration":
    case "object":
      return cell.value;
    default:
      return "";
  }
}

/** The element a value is drawn as, or its text. */
function content(env: RenderEnv, cell: BaseCellValue): HTMLElement | string {
  switch (cell.kind) {
    case "boolean": {
      const input = env.doc.createElement("input");
      input.type = "checkbox";
      input.className = "task-list-item-checkbox";
      input.checked = cell.value;
      input.disabled = true;
      return input;
    }
    case "link":
      return linkValue(env, cell);
    case "url":
      return showDisplay(
        env,
        createExternalLink(env, cell.target, cell.label),
        cell.display,
      );
    case "tag":
      return tagPill(env, cell.value);
    case "image":
      return picture(env, cell);
    case "icon":
      return icon(env, cell.name);
    case "html":
      return html(env, cell.html);
    case "error":
      return errorMark(env, cell.message);
    default:
      return plainText(env, cell);
  }
}

export function renderCellValue(
  env: RenderEnv,
  cell: BaseCellValue,
  style: ValueStyle = {},
): HTMLElement {
  const wrapper = env.doc.createElement("span");
  wrapper.className = "bases-rendered-value";
  if (cell.kind === "list") {
    return renderList(env, wrapper, { items: cell.items, style });
  }
  if (cell.kind === "null") {
    wrapper.className += " is-empty";
    return wrapper;
  }
  const drawn = content(env, cell);
  if (typeof drawn === "string") {
    wrapper.textContent = drawn;
  } else {
    wrapper.append(drawn);
  }
  return wrapper;
}

/** A list's items one after another; an empty item draws nothing. */
function renderList(
  env: RenderEnv,
  wrapper: HTMLElement,
  { items, style }: { items: BaseCellValue[]; style: ValueStyle },
): HTMLElement {
  wrapper.className += " bases-rendered-list";
  if (items.length === 0 && style.card) {
    wrapper.textContent = "—";
    return wrapper;
  }
  for (const item of items) {
    if (item.kind === "null") {
      continue;
    }
    const drawn = renderCellValue(env, item, style);
    const isPill = style.pills && item.kind !== "link" && item.kind !== "tag";
    if (isPill) {
      drawn.className += " multi-select-pill";
    }
    wrapper.append(drawn);
  }
  return wrapper;
}

/** A group's heading; the rows without a value are headed as such. */
export function renderGroupKey(
  env: RenderEnv,
  key: BaseCellValue,
): HTMLElement {
  return renderCellValue(
    env,
    key.kind === "null" ? { kind: "string", value: t("None") } : key,
  );
}

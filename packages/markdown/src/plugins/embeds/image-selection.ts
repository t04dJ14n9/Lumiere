import {
  Facet,
  Prec,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import { EditorView, ViewPlugin, keymap } from "@codemirror/view";
import { IMAGE_EMBED } from "./embed-actions";
import {
  aliasRange,
  steppedWidth,
  targetRange,
  withWidth,
  writtenHeight,
  writtenWidth,
} from "./image-size";
import { setImageSelectedChrome } from "./image-resize-corner";
import { embedOfImage, type Range } from "./image-anchor";
import { imageKeyFromEvent } from "./image-selection-keys";
import { ClickedImagePin } from "./image-click-pin";
import { ZOOMED_IMAGE } from "./image-zoom";
import { imageFile, zoomKeyOf } from "./image-zoom-key";

export { imageKeyFromEvent } from "./image-selection-keys";

export const selectImage = StateEffect.define<Range | null>();
export const editImage = StateEffect.define<Range | null>();

/**
 * The image being edited (Enter or Tab on a selected image), until the
 * caret leaves it, so that Escape selects it again. Its source shows
 * anyway while the caret touches it (`image-reveal.ts`).
 */
export const editingImage = StateField.define<Range | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(editImage)) {
        return effect.value;
      }
    }
    if (!value) {
      return null;
    }
    const from = transaction.changes.mapPos(value.from, -1);
    const to = transaction.changes.mapPos(value.to, 1);
    const head = transaction.state.selection.main.head;
    return head >= from && head <= to ? { from, to } : null;
  },
});

/**
 * The image embed a click selected, as Obsidian 1.13 selects images: its
 * source, which shows while it is selected (the caret is at its start).
 * Any other edit or move of the caret lets it go.
 */
export const selectedImage = StateField.define<Range | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(selectImage)) {
        return effect.value;
      }
    }
    return value && !transaction.docChanged && !transaction.selection
      ? value
      : null;
  },
});

/** The rendered images of the selected embed. */
export function imagesOf(view: EditorView, range: Range): HTMLImageElement[] {
  return [...view.contentDOM.querySelectorAll("img")].filter((image) => {
    const embed = embedOfImage(view, image);
    return embed?.from === range.from && embed.to === range.to;
  });
}

/**
 * A click on an image selects it, the caret at its start, as in Obsidian.
 * Returns what it selected.
 */
function selectOnClick(
  view: EditorView,
  event: MouseEvent,
): { image: HTMLImageElement; range: Range } | undefined {
  const image =
    event.target instanceof HTMLImageElement ? event.target : undefined;
  if (
    !image ||
    event.button !== 0 ||
    event.shiftKey ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    image.closest("a, button")
  ) {
    return undefined;
  }
  const range = embedOfImage(view, image);
  if (!range) {
    return undefined;
  }
  event.preventDefault();
  event.stopPropagation();
  view.focus();
  view.dispatch({
    selection: { anchor: range.from },
    effects: selectImage.of(range),
  });
  return { image, range };
}

/** The widest an image can be: the width of the note's text. */
function maxWidth(view: EditorView): number {
  const style = getComputedStyle(view.contentDOM);
  return (
    view.contentDOM.clientWidth -
    parseFloat(style.paddingLeft) -
    parseFloat(style.paddingRight)
  );
}

/**
 * The width a size key steps from: the written one, else the one the image
 * shows. A zoomed image shows another width than its source says, so it
 * steps from the one the reader sees.
 */
function currentWidth(
  view: EditorView,
  range: Range,
  source: string,
): { current: number; isZoomed: boolean } {
  // The image as shown (a hidden placeholder may share its source).
  const images = imagesOf(view, range);
  const shown =
    Math.max(0, ...images.map((image) => image.getBoundingClientRect().width)) /
    view.scaleX;
  const isZoomed = images.some((image) => image.hasAttribute(ZOOMED_IMAGE));
  const written = isZoomed ? undefined : writtenWidth(source);
  return { current: written ?? shown, isZoomed };
}

function resize(view: EditorView, change: 1 | -1 | 0): boolean {
  if (view.state.readOnly) {
    return false;
  }
  const range = view.state.field(selectedImage);
  if (!range) {
    return false;
  }
  const source = view.state.sliceDoc(range.from, range.to);
  let width: number | undefined;
  if (change !== 0) {
    const { current, isZoomed } = currentWidth(view, range, source);
    width = steppedWidth(current, change, maxWidth(view));
    if (isZoomed && change === 1 && width < current) {
      // Zoomed past the column, + has nowhere to grow: it never shrinks it.
      return true;
    }
  }
  const insert = withWidth(source, width);
  resetZoomOfWritten(view, range, insert);
  view.dispatch({
    changes: { from: range.from, to: range.to, insert },
    effects: selectImage.of({
      from: range.from,
      to: range.from + insert.length,
    }),
  });
  return true;
}

/**
 * What the embeds plugin forgets an image zoom with (by its key,
 * image-zoom-key.ts). A size key ends the image at the size it writes, so
 * the zoom of the key it writes to is reset: written back to the same size
 * (a zoomed `|200` stepped down to 200), it would otherwise stay zoomed.
 * Another drawing of that file at that size goes back to 100 % with it.
 */
export const imageZoomReset = Facet.define<(key: string) => void>();

function resetZoomOfWritten(view: EditorView, range: Range, written: string) {
  const resets = view.state.facet(imageZoomReset);
  const image = resets.length > 0 ? imagesOf(view, range)[0] : undefined;
  if (!image) {
    return;
  }
  const height = writtenHeight(written);
  const key = zoomKeyOf(
    imageFile(image),
    writtenWidth(written)?.toString() ?? null,
    height === undefined ? null : String(height),
  );
  for (const reset of resets) {
    reset(key);
  }
}

/** Enter selects the file name; Tab selects the alias / size segment. */
function editSource(view: EditorView, part: "target" | "alias"): boolean {
  const range = view.state.field(selectedImage);
  if (!range) {
    return false;
  }
  const source = view.state.sliceDoc(range.from, range.to);
  const segment = part === "target" ? targetRange(source) : aliasRange(source);
  if (!segment) {
    return false;
  }
  view.dispatch({
    selection: {
      anchor: range.from + segment.from,
      head: range.from + segment.to,
    },
    effects: editImage.of(range),
  });
  return true;
}

function remove(view: EditorView): boolean {
  if (view.state.readOnly) {
    return false;
  }
  const range = view.state.field(selectedImage);
  if (!range) {
    return false;
  }
  view.dispatch({
    changes: { from: range.from, to: range.to },
    selection: { anchor: range.from },
  });
  return true;
}

/**
 * Copy and Cut with an image selected take its source. The selection itself
 * is an empty caret, for which CodeMirror would take the whole line.
 */
export function clipboardSelectedImage(
  view: EditorView,
  event: ClipboardEvent,
  cut: boolean,
): boolean {
  const range = view.state.field(selectedImage);
  if (!range || !event.clipboardData) {
    return false;
  }
  event.clipboardData.setData(
    "text/plain",
    view.state.sliceDoc(range.from, range.to),
  );
  if (cut) {
    remove(view);
  }
  return true;
}

/**
 * The inspect control Obsidian opens with Space on a selected image (REA
 * showSelectedImage → lightbox). VSCodian's frosted-bar ⤢ / inspector is the
 * host equivalent.
 */
export function inspectButtonBesideImage(
  image: HTMLImageElement,
): HTMLButtonElement | null {
  const host = image.closest(`.${IMAGE_EMBED}`) ?? image.parentElement ?? image;
  // querySelector already requires button.inspect-image; cast for stubs/jsdom.
  return host.querySelector("button.inspect-image") as HTMLButtonElement | null;
}

/** Space on a selected image opens its inspector, as Obsidian's Space does. */
function inspectSelected(view: EditorView): boolean {
  const range = view.state.field(selectedImage);
  if (!range) {
    return false;
  }
  const image = imagesOf(view, range)[0];
  if (!image) {
    return false;
  }
  const button = inspectButtonBesideImage(image);
  if (!button) {
    return false;
  }
  button.click();
  return true;
}

/**
 * Escape: leave source edit and re-select (Obsidian exitImageEdit), or clear
 * a selected outline. Enter/Tab clear selectedImage when they move the caret
 * into the source, so Escape must check editingImage first.
 */
export function escapeImage(view: EditorView): boolean {
  const editing = view.state.field(editingImage);
  if (editing) {
    view.dispatch({
      selection: { anchor: editing.from },
      effects: [editImage.of(null), selectImage.of(editing)],
    });
    return true;
  }
  if (!view.state.field(selectedImage)) {
    return false;
  }
  view.dispatch({ effects: selectImage.of(null) });
  return true;
}

/**
 * Run the selected-image action for a keymap id. Used by the CM keymap and by
 * a capture-phase keydown so @replit/codemirror-vim (domEventHandlers) cannot
 * swallow Space / `=` / … while an image is selected (BH-006).
 */
export function runSelectedImageKey(view: EditorView, key: string): boolean {
  switch (key) {
    case "+":
    case "=":
      return resize(view, 1);
    case "-":
      return resize(view, -1);
    case "0":
      return resize(view, 0);
    case "Space":
      return inspectSelected(view);
    case "Enter":
      return editSource(view, "target");
    case "Tab":
      return editSource(view, "alias");
    case "Backspace":
    case "Delete":
      return remove(view);
    case "Escape":
      return escapeImage(view);
    default:
      return false;
  }
}

/** Apply / clear Obsidian selected-image chrome for the current range. */
function syncSelectedChrome(
  view: EditorView,
  marked: HTMLImageElement[],
): HTMLImageElement[] {
  const range = view.state.field(selectedImage);
  const images = range ? imagesOf(view, range) : [];
  for (const image of marked) {
    if (!images.includes(image)) {
      setImageSelectedChrome(image, false);
    }
  }
  for (const image of images) {
    setImageSelectedChrome(image, true);
  }
  // Outline only — a caret at the embed paints a tall bar below (height).
  if (images.length) {
    view.dom.dataset.mwImageSelected = "";
  } else {
    delete view.dom.dataset.mwImageSelected;
  }
  return images;
}

/**
 * Capture-phase keydown so Vim's domEventHandler cannot swallow Space/= while
 * an image is selected (BH-006). CM Prec.highest keymap alone is too late.
 */
function captureSelectedImageKeydown(
  view: EditorView,
  event: KeyboardEvent,
): void {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.target !== view.contentDOM
  ) {
    return;
  }
  const selected = view.state.field(selectedImage);
  const editing = view.state.field(editingImage);
  if (!selected && !editing) {
    return;
  }
  const key = imageKeyFromEvent(event);
  if (!key) {
    return;
  }
  // Source edit: only Escape is ours; Space must insert a space.
  if (editing && !selected && key !== "Escape") {
    return;
  }
  if (!runSelectedImageKey(view, key)) {
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
}

/** Shows which image is selected. */
const selectedClass = ViewPlugin.define((view) => {
  let marked: HTMLImageElement[] = [];
  const mark = () => {
    marked = syncSelectedChrome(view, marked);
  };
  // Resized images redraw once the file loads — remake chrome then.
  const pin = new ClickedImagePin(view, (range) => imagesOf(view, range));
  const redrawn = new MutationObserver(() => {
    if (view.state.field(selectedImage) || marked.length) {
      mark();
    }
    pin.redrawn();
  });
  redrawn.observe(view.contentDOM, { childList: true, subtree: true });
  const onClick = (event: MouseEvent) => {
    const selected = selectOnClick(view, event);
    if (selected) {
      pin.press(selected.image, selected.range);
    }
  };
  const onKeydown = (event: KeyboardEvent) =>
    captureSelectedImageKeydown(view, event);
  view.contentDOM.addEventListener("mousedown", onClick, { capture: true });
  view.contentDOM.addEventListener("keydown", onKeydown, true);
  return {
    update(update) {
      pin.update(update);
      const before = update.startState.field(selectedImage);
      const after = update.state.field(selectedImage);
      if (before !== after || (after && update.docChanged)) {
        view.requestMeasure({ read: () => null, write: mark });
      }
    },
    destroy() {
      redrawn.disconnect();
      view.contentDOM.removeEventListener("mousedown", onClick, {
        capture: true,
      });
      view.contentDOM.removeEventListener("keydown", onKeydown, true);
      for (const image of marked) {
        setImageSelectedChrome(image, false);
      }
      delete view.dom.dataset.mwImageSelected;
    },
  };
});

/**
 * Selecting and editing images in Live Preview, as Obsidian 1.13 does
 * (measured): a click selects an image, its source shown above or before
 * it (Obsidian 1.12's reveal, owner request 2026-11-21; arrow keys move
 * through that source as through a link's, so they select nothing); then
 * `+`/`=` and `-` resize it in steps of 25 pixels, `0` resets its size, Space opens the inspector (Obsidian lightbox), Enter selects
 * its file name, Tab selects its alias / size segment (Obsidian
 * `editSelectedImageAlias`), Backspace or Delete removes it, and Escape
 * leaves source edit (re-selecting) or clears the outline. Selection also
 * paints Obsidian's `.image-resize-corner` chevron chrome (CSS);
 * drag-to-resize is still `+`/`-` only. Keys also bind in a capture-phase
 * keydown so Vim cannot swallow them while the image is selected (BH-006).
 */
export function imageSelection(
  options: { resetZoom?: (key: string) => void } = {},
): Extension {
  return [
    options.resetZoom ? imageZoomReset.of(options.resetZoom) : [],
    selectedImage,
    editingImage,
    selectedClass,
    Prec.highest(
      EditorView.domEventHandlers({
        copy: (event, view) => clipboardSelectedImage(view, event, false),
        cut: (event, view) => clipboardSelectedImage(view, event, true),
      }),
    ),
    Prec.highest(
      keymap.of(
        "+ = - 0 Space Enter Tab Backspace Delete Escape"
          .split(" ")
          .map((key) => ({
            key,
            run: (view: EditorView) => runSelectedImageKey(view, key),
          })),
      ),
    ),
  ];
}

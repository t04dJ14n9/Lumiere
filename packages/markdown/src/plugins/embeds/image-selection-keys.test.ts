import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { IMAGE_EMBED } from "./embed-actions";
import {
  clipboardSelectedImage,
  editImage,
  editingImage,
  escapeImage,
  imageKeyFromEvent,
  imagesOf,
  inspectButtonBesideImage,
  runSelectedImageKey,
  selectedImage,
  selectImage,
} from "./image-selection";

type Stub = {
  classList: { contains(n: string): boolean };
  names: Set<string>;
  parentElement: Stub | null;
  closest: (sel: string) => Stub | null;
  querySelector: (sel: string) => Stub | null;
  click?: () => void;
};

function el(initial: string[] = [], opts: Partial<Stub> = {}): Stub {
  const names = new Set(initial);
  const stub: Stub = {
    names,
    classList: {
      contains: (n) => names.has(n),
    },
    parentElement: null,
    closest() {
      return null;
    },
    querySelector() {
      return null;
    },
    ...opts,
  };
  return stub;
}

test("inspect button is found on the image-embed host beside the image", () => {
  let clicked = 0;
  const inspect = el(["inspect-image", "embed-action"], {
    click() {
      clicked += 1;
    },
  });
  const host = el([IMAGE_EMBED], {
    querySelector(sel: string) {
      return sel === "button.inspect-image" ? inspect : null;
    },
  });
  const image = el([], {
    closest(sel: string) {
      return sel === `.${IMAGE_EMBED}` ? host : null;
    },
    parentElement: host,
  });

  const found = inspectButtonBesideImage(image as unknown as HTMLImageElement);
  assert.equal(found, inspect);
  found?.click();
  assert.equal(clicked, 1);
});

test("an image without an inspect control returns null", () => {
  const host = el([IMAGE_EMBED], {
    querySelector() {
      return null;
    },
  });
  const image = el([], {
    closest(sel: string) {
      return sel === `.${IMAGE_EMBED}` ? host : null;
    },
    parentElement: host,
  });
  assert.equal(
    inspectButtonBesideImage(image as unknown as HTMLImageElement),
    null,
  );
});

test("Escape while editing image source clears edit and re-selects the embed", () => {
  const doc = "before ![[pic.png]] after";
  const range = { from: 7, to: 19 };
  let state = EditorState.create({
    doc,
    selection: { anchor: range.from + 3 },
    extensions: [selectedImage, editingImage],
  });
  state = state.update({
    effects: [editImage.of(range), selectImage.of(null)],
  }).state;
  assert.deepEqual(state.field(editingImage), range);
  assert.equal(state.field(selectedImage), null);

  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;

  assert.equal(escapeImage(view), true);
  assert.equal(state.field(editingImage), null);
  assert.deepEqual(state.field(selectedImage), range);
  assert.equal(state.selection.main.head, range.from);
});

test("Escape on a selected image clears the outline", () => {
  const doc = "![[pic.png]]";
  const range = { from: 0, to: 12 };
  let state = EditorState.create({
    doc,
    selection: { anchor: 0 },
    extensions: [selectedImage, editingImage],
  });
  state = state.update({ effects: selectImage.of(range) }).state;

  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;

  assert.equal(escapeImage(view), true);
  assert.equal(state.field(selectedImage), null);
});

test("imageKeyFromEvent maps Space and grow keys without Mod", () => {
  assert.equal(
    imageKeyFromEvent({
      key: " ",
      code: "Space",
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    }),
    "Space",
  );
  assert.equal(
    imageKeyFromEvent({
      key: "=",
      code: "Equal",
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    }),
    "=",
  );
  assert.equal(
    imageKeyFromEvent({
      key: "+",
      code: "Equal",
      shiftKey: true,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    }),
    "+",
  );
  assert.equal(
    imageKeyFromEvent({
      key: " ",
      code: "Space",
      shiftKey: false,
      ctrlKey: true,
      altKey: false,
      metaKey: false,
    }),
    undefined,
  );
});

test("runSelectedImageKey no-ops without a selected image", () => {
  let state = EditorState.create({
    doc: "![[pic.png]]",
    extensions: [selectedImage, editingImage],
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;
  assert.equal(runSelectedImageKey(view, "Space"), false);
  assert.equal(runSelectedImageKey(view, "="), false);
  assert.equal(runSelectedImageKey(view, "Escape"), false);
});

test("runSelectedImageKey Escape clears a selected outline (BH-006 path)", () => {
  const range = { from: 0, to: 12 };
  let state = EditorState.create({
    doc: "![[pic.png]]",
    selection: { anchor: 0 },
    extensions: [selectedImage, editingImage],
  });
  state = state.update({ effects: selectImage.of(range) }).state;
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;
  assert.equal(runSelectedImageKey(view, "Escape"), true);
  assert.equal(state.field(selectedImage), null);
});

/** Presses a key on a selected image, read-only or writable. */
function pressImageKey(key: string, readOnly: boolean) {
  const doc = "![[pic.png|100]]";
  let state = EditorState.create({
    doc,
    selection: { anchor: 0 },
    extensions: [
      selectedImage,
      editingImage,
      ...(readOnly ? [EditorState.readOnly.of(true)] : []),
    ],
  });
  state = state.update({
    effects: selectImage.of({ from: 0, to: doc.length }),
  }).state;
  let dispatched = false;
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      dispatched = true;
      state = state.update(spec).state;
    },
  } as unknown as EditorView;
  const handled = runSelectedImageKey(view, key);
  return { handled, dispatched, doc: state.doc.toString() };
}

test("the size and delete keys change no image in a read-only editor", () => {
  for (const key of ["+", "-", "0", "Backspace", "Delete"]) {
    const result = pressImageKey(key, true);
    assert.equal(result.handled, false, `${key} is not handled`);
    assert.equal(result.dispatched, false, `${key} dispatches no edit`);
    assert.equal(result.doc, "![[pic.png|100]]");
  }
});

test("the reset size key and Backspace still change an image in a writable editor", () => {
  const reset = pressImageKey("0", false);
  assert.equal(reset.handled, true);
  assert.equal(reset.dispatched, true);
  const deleted = pressImageKey("Backspace", false);
  assert.equal(deleted.handled, true);
  assert.equal(deleted.doc, "");
});

test("imagesOf excludes CodeMirror cm-widgetBuffer and direct .cm-line images", () => {
  const cmLine = el(["cm-line"]);
  const embedHost = el([IMAGE_EMBED]);
  const widgetBuffer = el(["cm-widgetBuffer"], { parentElement: cmLine });
  const realImg = el(["note-image"], {
    parentElement: embedHost,
    // Drawn in an embed's own block.
    closest: (selector: string) =>
      selector === ".hybrid-block"
        ? el(["hybrid-block", "hybrid-embed"])
        : null,
  });
  const view = {
    // A block image: the line's only image, drawn at its start.
    state: EditorState.create({ doc: "xx\n\n![[a.png]]" }),
    contentDOM: {
      querySelectorAll(sel: string) {
        assert.equal(sel, "img");
        return [widgetBuffer, realImg];
      },
    },
    posAtDOM() {
      return 4;
    },
  } as unknown as EditorView;
  const result = imagesOf(view, { from: 4, to: 14 });
  assert.deepEqual(result, [realImg]);
});

test("Copy and Cut take the selected image's source, not its line", () => {
  const doc = "before ![[pic.png]] after";
  const image = { from: 7, to: 19 };
  for (const [cut, readOnly, left] of [
    [false, false, doc],
    [true, false, "before  after"],
    [true, true, doc],
  ] as const) {
    let state = EditorState.create({
      doc,
      extensions: [selectedImage, EditorState.readOnly.of(readOnly)],
    });
    state = state.update({ effects: selectImage.of(image) }).state;
    const view = {
      get state() {
        return state;
      },
      dispatch(spec: TransactionSpec) {
        state = state.update(spec).state;
      },
    } as unknown as EditorView;
    const written: Record<string, string> = {};
    const event = {
      clipboardData: {
        setData: (type: string, value: string) => (written[type] = value),
      },
    } as unknown as ClipboardEvent;
    assert.equal(clipboardSelectedImage(view, event, cut), true);
    assert.deepEqual(written, { "text/plain": "![[pic.png]]" });
    assert.equal(state.doc.toString(), left);
  }
});

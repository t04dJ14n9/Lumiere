import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeJsx, findElement } from "./support/fake-jsx";
import { fakeReact } from "./support/fake-react";
import { loadHook } from "./support/load-hook";

/** Escape and Enter that an input method takes are the composition's, not ours. */

/** A keydown as React hands it on, and whether it was kept from the document. */
function keyDown(key: string, native: Record<string, unknown>) {
  const event = {
    key,
    nativeEvent: native,
    metaKey: true,
    ctrlKey: false,
    shiftKey: false,
    stopped: false,
    stopPropagation() {
      event.stopped = true;
    },
    preventDefault: () => undefined,
  };
  return event;
}

// Chromium reports isComposing, or only the key code 229, while composing.
const COMPOSING = [{ isComposing: true }, { keyCode: 229 }];

test("an input method's Escape and Enter leave the note being written", () => {
  const hooks = fakeReact();
  const done: unknown[] = [];
  const { NoteEditor } = loadHook(
    "note-editor.tsx",
    {
      "react/jsx-runtime": fakeJsx,
      react: hooks.react,
      "../shared/note-hover": {
        changedText: (_: string, text: string) => text,
      },
      "../shared/selection": { MAX_NOTE: 1000 },
    },
    { navigator: { userAgent: "Linux" }, document: {} },
  ) as { NoteEditor: (props: unknown) => unknown };
  const tree = hooks.render(() =>
    NoteEditor({
      draft: { key: "m", started: "", text: "笔记" },
      onDone: (text: unknown) => done.push(text),
    }),
  );
  const onKeyDown = findElement(tree, "textarea")!.props.onKeyDown as (
    event: unknown,
  ) => void;
  for (const native of COMPOSING) {
    for (const key of ["Escape", "Enter"]) {
      const event = keyDown(key, native);
      onKeyDown(event);
      assert.equal(event.stopped, true, "the viewer never sees the key");
    }
  }
  assert.deepEqual(done, []);
});

test("an input method's Escape and Enter leave Find open and where it was", () => {
  const hooks = fakeReact();
  const pressed: unknown[] = [];
  const { SearchBar } = loadHook("search-bar.tsx", {
    "react/jsx-runtime": fakeJsx,
    react: hooks.react,
    "@embedpdf/plugin-search/contract": { SearchToken: {} },
    "@embedpdf/react/search": { useSearchState: () => ({}) },
    "@embedpdf/react/runtime": { useOptionalCapability: () => null },
  }) as { SearchBar: (props: unknown) => unknown };
  const tree = hooks.render(() =>
    SearchBar({
      navigation: {},
      focusRequest: 1,
      onClose: () => pressed.push("close"),
      onPreviewEnd: () => undefined,
    }),
  );
  const [field] = findElement(tree, "div")!.props.children as {
    type: (props: unknown) => unknown;
    props: Record<string, unknown>;
  }[];
  const input = findElement(
    hooks.render(() =>
      field!.type({ ...field!.props, onStep: () => pressed.push("step") }),
    ),
    "input",
  )!;
  const onKeyDown = input.props.onKeyDown as (event: unknown) => void;
  for (const native of COMPOSING) {
    for (const key of ["Escape", "Enter"]) {
      const event = keyDown(key, native);
      onKeyDown(event);
      // The viewer's own Escape closes Find from the document.
      assert.equal(event.stopped, true);
    }
  }
  assert.deepEqual(pressed, []);
});

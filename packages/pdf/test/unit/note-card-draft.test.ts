import assert from "node:assert/strict";
import { test } from "node:test";
import * as noteHover from "../../src/shared/note-hover";
import { fakeJsx, findElement } from "./support/fake-jsx";
import { fakeReact } from "./support/fake-react";
import { loadHook } from "./support/load-hook";

/**
 * A mark's page leaving the screen removes the field (EmbedPDF's `Anchored`
 * draws nothing there) while the card stays. These run the card and the field
 * as written, mounting the field afresh as a return to the page does.
 */

const MODULES = {
  "react/jsx-runtime": fakeJsx,
  "@embedpdf/react/runtime": { useOptionalCapability: () => annotation },
};

const saved: unknown[] = [];
/** What the card handed the host of the note being typed. */
const drafts: (string | null)[] = [];
const mark = { ref: { id: "m1" }, contents: "old note" };
let marks = [mark];
const annotation = {
  isPending: () => false,
  update: (_ref: unknown, patch: unknown) => {
    saved.push(patch);
    return Promise.resolve({ annotation: mark });
  },
};

const editorModule = (react: unknown, document: unknown) =>
  loadHook(
    "note-editor.tsx",
    {
      ...MODULES,
      react,
      "../shared/note-hover": noteHover,
      "../shared/selection": { MAX_NOTE: 1000 },
    },
    { navigator: { userAgent: "Linux" }, document },
  );

function setUp() {
  saved.length = 0;
  drafts.length = 0;
  marks = [mark];
  const hooks = fakeReact();
  // The card keeps one hover controller for its life, so `useMemo` memoizes.
  const react = {
    ...hooks.react,
    useMemo: <T>(create: () => T, deps: unknown[]): T => {
      const memo = hooks.react.useRef<{ deps: unknown[]; value: T } | null>(
        null,
      );
      if (
        !memo.current ||
        deps.some((dep, index) => !Object.is(dep, memo.current!.deps[index]))
      ) {
        memo.current = { deps, value: create() };
      }
      return memo.current.value;
    },
  };
  let request: (edit: { ref: unknown }) => void = () => undefined;
  const NoteEditor = Symbol("NoteEditor");
  const { NoteCard } = loadHook(
    "note-card.tsx",
    {
      ...MODULES,
      react,
      "@embedpdf/engine-core/public": {
        annotationKey: (ref: { id: string }) => ref.id,
      },
      "@embedpdf/react/annotation": {
        AnnotationToken: {},
        useAnnotationAnchor: (ref: unknown) => (ref ? {} : null),
        useAnnotationList: () => marks,
      },
      "@embedpdf/react/anchored": { Anchored: "anchored" },
      "../shared/mark-note": { isNoteLink: () => false, renderNote: String },
      "../shared/note-hover": noteHover,
      "./host": { postToHost: () => undefined },
      "./note-card-target": {
        NOTE_CARD_CLASS: "note-card",
        scrollsNoteCard: () => false,
      },
      "./note-card-pointer": {
        noteOf: (item: typeof mark) => item.contents,
        usePointerOverMarks: (
          _annotation: unknown,
          _hover: unknown,
          ref: { current: (() => void) | null },
        ) => {
          commit = ref;
        },
      },
      "./note-edit-request": {
        onNoteEditRequest: (listener: typeof request) => {
          request = listener;
          return () => undefined;
        },
      },
      "./note-editor": { NoteEditor },
    },
    { window: { setTimeout: () => 0, clearTimeout: () => undefined } },
  ) as { NoteCard: (props: unknown) => unknown };
  let commit: { current: (() => void) | null } = { current: null };
  const onDraft = (_ref: unknown, text: string | null) => drafts.push(text);
  const render = () =>
    hooks.render(() => NoteCard({ isOwn: () => true, onDraft }));
  render();
  request({ ref: mark.ref });
  return {
    render,
    commit: () => commit.current?.(),
    removeMark: () => {
      marks = [];
    },
    /**
     * Mount the card's field anew, with the focus on `holder` (by default on
     * nothing); returns its textarea's props and whether it took the focus.
     */
    mountField(holder: object | null = null) {
      const element = findElement(render(), NoteEditor)!;
      const editor = fakeReact();
      const input = {
        value: "",
        isFocused: false,
        focus() {
          this.isFocused = true;
        },
        setSelectionRange: () => undefined,
      };
      const body = {};
      const { NoteEditor: Field } = editorModule(
        // The field's one ref is its textarea.
        { ...editor.react, useRef: () => ({ current: input }) },
        { body, activeElement: holder ?? body },
      ) as {
        NoteEditor: (props: unknown) => unknown;
      };
      const tree = editor.render(() => Field(element.props));
      const { props } = findElement(tree, "textarea")!;
      return { ...props, isFocused: input.isFocused } as {
        isFocused: boolean;
        defaultValue: string;
        onChange?: (event: unknown) => void;
        onKeyDown: (event: unknown) => void;
      };
    },
  };
}

const type = (field: { onChange?: (event: unknown) => void }, value: string) =>
  field.onChange?.({ currentTarget: { value } });

test("a note being written is still there when its field is mounted again", () => {
  const card = setUp();
  type(card.mountField(), "old note and a long thought");
  assert.equal(card.mountField().defaultValue, "old note and a long thought");
});

test("a field mounted again does not take the focus from where the reader is", () => {
  const card = setUp();
  const elsewhere = {};
  // Edit Note… starts from wherever the focus was.
  assert.equal(card.mountField(elsewhere).isFocused, true);
  assert.equal(card.mountField(elsewhere).isFocused, false);
  // Scrolling away leaves the focus on nothing: the field takes it back.
  assert.equal(card.mountField().isFocused, true);
});

test("a press or another edit keeps the note while the field is off screen", () => {
  const card = setUp();
  type(card.mountField(), "written, then scrolled away");
  card.render();
  card.commit();
  // Through JSON: the card's objects come from another realm.
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), [
    { contents: "written, then scrolled away" },
  ]);
});

test("Escape drops the draft: the next edit starts from the note", () => {
  const card = setUp();
  const field = card.mountField();
  type(field, "not this");
  field.onKeyDown({
    key: "Escape",
    nativeEvent: {},
    stopPropagation: () => undefined,
    preventDefault: () => undefined,
  });
  card.render();
  card.commit();
  assert.deepEqual(saved, []);
});

test("each change of the note is handed over, a blank one as no note and the old one as nothing", () => {
  const card = setUp();
  const field = card.mountField();
  type(field, "new");
  type(field, "  ");
  type(field, "old note");
  assert.deepEqual(drafts, ["new", "", null]);
});

test("Escape takes the handed-over note back; a commit leaves it for the save", () => {
  const cancelled = setUp();
  const field = cancelled.mountField();
  type(field, "not this");
  field.onKeyDown({
    key: "Escape",
    nativeEvent: {},
    stopPropagation: () => undefined,
    preventDefault: () => undefined,
  });
  assert.deepEqual(drafts, ["not this", null]);

  const kept = setUp();
  type(kept.mountField(), "this");
  kept.render();
  kept.commit();
  assert.deepEqual(drafts, ["this"]);
});

test("a mark that goes while its note is written takes the handed-over note with it", () => {
  const card = setUp();
  type(card.mountField(), "typed");
  // The mark is deleted: the card closes, then draws as not writing.
  card.removeMark();
  card.render();
  card.render();
  assert.deepEqual(drafts, ["typed", null]);
});

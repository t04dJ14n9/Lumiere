import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, StateEffect, type Extension } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import {
  linkMenuContext,
  linkMenuKind,
  registerMenuLink,
} from "../../../src/plugins/links/menu-link";
import { setUnresolved, unresolvedLinks } from "../../../src/plugins/links/api";
import { withEditorDom } from "../../support/editor-dom";

test("a link is external, missing a note or internal", () => {
  const state = EditorState.create({ extensions: unresolvedLinks }).update({
    effects: setUnresolved.of(new Set(["gone", "gone.png", "a/gone"])),
  }).state;
  const kind = (href: string, wiki: boolean) =>
    linkMenuKind(state, { href, wiki });
  assert.equal(kind("https://a.b/c", false), "external");
  // A colon in a wikilink is part of a name, not a scheme.
  assert.equal(kind("a:b", true), "internal");
  assert.equal(kind("Plan", true), "internal");
  assert.equal(kind("Gone#H", true), "missing");
  // A click on a wikilink creates a note whatever it names: `gone.png.md`.
  assert.equal(kind("gone.png", true), "missing");
  assert.equal(kind("a/gone", true), "missing");
  // From a Markdown link Create This Note makes a note, with folders or not,
  // and nothing for another file.
  assert.equal(kind("a/gone.md", false), "missing");
  assert.equal(kind("gone.png", false), "missingFile");
});

test("an internal link with nothing selected drops the editing items", () => {
  const link = { kind: "internal" as const, canEdit: true };
  const plain = { hasSelection: false, isSourceMode: false };
  assert.deepEqual(linkMenuContext(link, plain), {
    "vscodian.markdown.onLink": true,
    "vscodian.markdown.linkKind": "internal",
    "vscodian.markdown.canEditLink": true,
    "vscodian.markdown.hidesCaretItems": true,
    // VS Code's own Cut, Copy and Paste.
    preventDefaultContextMenuItems: true,
  });
  for (const [where, at] of [
    [link, { ...plain, hasSelection: true }],
    [link, { ...plain, isSourceMode: true }],
    [{ ...link, kind: "external" as const }, plain],
  ] as const) {
    const context = linkMenuContext(where, at);
    assert.equal("vscodian.markdown.hidesCaretItems" in context, false);
    assert.equal("preventDefaultContextMenuItems" in context, false);
  }
  assert.deepEqual(linkMenuContext(undefined, plain), {
    "vscodian.markdown.onLink": false,
  });
});

const ON_LINK = "vscodian.markdown.";

/** The note menu's link commands over `doc`, whose link is drawn as one. */
function withMenu(
  doc: string,
  link: { text: string; href: string; extensions?: Extension },
  run: (menu: {
    view: EditorView;
    /** Press and open the menu on the link; `onPress` runs between the two. */
    open(onPress?: () => void): Record<string, unknown>;
    command(id: string): Promise<boolean>;
    opened: string[];
    copied: string[];
  }) => Promise<void>,
): Promise<void> {
  return withEditorDom(async (window) => {
    const from = doc.indexOf(link.text);
    const view = new EditorView({
      doc,
      parent: window.document.body,
      extensions: [
        unresolvedLinks,
        link.extensions ?? [],
        EditorView.decorations.of(
          Decoration.set(
            Decoration.mark({
              tagName: "a",
              attributes: { href: link.href },
            }).range(from, from + link.text.length),
          ),
        ),
      ],
    });
    const commands = new Map<string, () => boolean | Promise<boolean>>();
    const opened: string[] = [];
    const copied: string[] = [];
    registerMenuLink(
      {
        editor: {
          view,
          mode: "livePreview",
          extend(extension: Extension) {
            view.dispatch({ effects: StateEffect.appendConfig.of(extension) });
            return () => {};
          },
        },
        effect: (start: () => unknown) => start(),
        commands: {
          register(id: string, command: () => boolean | Promise<boolean>) {
            commands.set(id, command);
            return () => {};
          },
        },
        rpc: {
          call: async (
            _: unknown,
            __: string,
            { href, text }: { href?: string; text?: string },
          ) => Boolean(copied.push(href ?? text!)),
        },
      } as never,
      async (href, _, options) =>
        Boolean(opened.push(options?.create ? `create ${href}` : href)),
    );
    const fire = (type: string) =>
      view.contentDOM
        .querySelector("a")!
        .dispatchEvent(
          new window.MouseEvent(type, { bubbles: true, button: 2 }),
        );
    try {
      await run({
        view,
        open(onPress) {
          fire("mousedown");
          onPress?.();
          fire("contextmenu");
          return JSON.parse(view.scrollDOM.dataset["vscodeContext"]!);
        },
        command: async (id) => commands.get(id)!(),
        opened,
        copied,
      });
    } finally {
      view.destroy();
    }
  });
}

test("a selection made by the press itself does not count as one", async () => {
  const link = { text: "[[Plan]]", href: "Plan" };
  await withMenu("see [[Plan]] now", link, async ({ view, open }) => {
    const selectWord = () =>
      view.dispatch({ selection: { anchor: 0, head: 3 } });
    // macOS selects the word under a secondary click before the menu opens.
    assert.equal(open(selectWord)[ON_LINK + "hidesCaretItems"], true);
    // It stays selected after the menu closes, and still is not the reader's.
    assert.equal(open()[ON_LINK + "hidesCaretItems"], true);
    // A selection the reader made before the press does.
    view.dispatch({ selection: { anchor: 4, head: 12 } });
    assert.equal(open()[ON_LINK + "hidesCaretItems"], undefined);
    // Also when the press replaces it, and what it selected is then not.
    const other = () => view.dispatch({ selection: { anchor: 13, head: 16 } });
    assert.equal(open(other)[ON_LINK + "hidesCaretItems"], undefined);
    assert.equal(open()[ON_LINK + "hidesCaretItems"], true);
  });
});

test("a link in a drawn callout offers to copy the text it shows", async () => {
  const link = {
    text: "[[Plan|the plan]]",
    href: "Plan",
    extensions: EditorView.decorations.of(
      Decoration.set(Decoration.line({ class: "hybrid-callout" }).range(0)),
    ),
  };
  await withMenu("[[Plan|the plan]]", link, async (menu) => {
    assert.equal(menu.open()[ON_LINK + "onCalloutLink"], true);
    await menu.command("editor:copy-menu-link-text");
    // The drawn element's text: here the source itself, which nothing hides.
    assert.deepEqual(menu.copied, ["[[Plan|the plan]]"]);
    // With text selected, VS Code's own Copy is there.
    menu.view.dispatch({ selection: { anchor: 0, head: 3 } });
    assert.equal(menu.open()[ON_LINK + "onCalloutLink"], false);
  });
});

test("Create This Note follows a dimmed link", async () => {
  const link = { text: "[[Gone]]", href: "Gone" };
  await withMenu("[[Gone]]", link, async ({ view, open, command, opened }) => {
    view.dispatch({ effects: setUnresolved.of(new Set(["gone"])) });
    assert.equal(open()[ON_LINK + "linkKind"], "missing");
    await command("editor:create-menu-link");
    await command("editor:follow-menu-link");
    assert.deepEqual(opened, ["create Gone", "Gone"]);
  });
});

test("Copy URL takes the note's address, not the drawn link's", async () => {
  const note = "[a](https://a.com/a\\_b/中)";
  const link = { text: note, href: "https://a.com/a_b/%E4%B8%AD" };
  await withMenu(note, link, async ({ open, command, copied }) => {
    assert.equal(open()[ON_LINK + "linkKind"], "external");
    await command("editor:copy-menu-url");
    assert.deepEqual(copied, ["https://a.com/a_b/中"]);
  });
});

test("Edit Link is offered and works only on a note that can be edited", async () => {
  const link = { text: "[[Plan]]", href: "Plan" };
  await withMenu("[[Plan]]", link, async ({ view, open, command }) => {
    assert.equal(open()[ON_LINK + "canEditLink"], true);
    assert.equal(await command("editor:edit-menu-link"), true);
    assert.deepEqual(
      [view.state.selection.main.from, view.state.selection.main.to],
      [2, 6],
    );
  });
  const readOnly = { ...link, extensions: EditorState.readOnly.of(true) };
  await withMenu("[[Plan]]", readOnly, async ({ view, open, command }) => {
    assert.equal(open()[ON_LINK + "canEditLink"], false);
    assert.equal(await command("editor:edit-menu-link"), false);
    assert.equal(view.state.selection.main.empty, true);
  });
});

import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, StateEffect, type Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { registerCalloutMenu } from "../../../src/plugins/callouts/menu";
import type { TypeChoice } from "../../../src/plugins/callouts/rows";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { withEditorDom } from "../../support/editor-dom";

class Drawn extends WidgetType {
  toDOM(view: EditorView): HTMLElement {
    const box = view.dom.ownerDocument.createElement("div");
    box.className = "hybrid-callout";
    return box;
  }
}

interface Menu {
  view: EditorView;
  /** Right-click the drawn callout; the menu keys it is left with. */
  open(): unknown;
  /** The same right-click's whole context. */
  context(): Record<string, unknown>;
  command(id: string): boolean | Promise<boolean>;
  /** Answer the open list and let the answer be applied. */
  pick(choice: TypeChoice): Promise<void>;
  doc(): string;
}

/** The callout menu over `doc`, whose `drawn` text is shown as a callout. */
function withMenu(
  doc: string,
  drawn: string,
  run: (menu: Menu) => Promise<void>,
  extensions: Extension = [],
): Promise<void> {
  return withEditorDom(async (window) => {
    const from = doc.indexOf(drawn);
    const view = new EditorView({
      doc,
      parent: window.document.body,
      extensions: [
        markdownLanguageSupport(),
        extensions,
        EditorView.decorations.of(
          Decoration.set(
            Decoration.replace({ widget: new Drawn(), block: true }).range(
              from,
              from + drawn.length,
            ),
          ),
        ),
      ],
    });
    const commands = new Map<string, () => boolean | Promise<boolean>>();
    let answer: (choice: TypeChoice) => void = () => {};
    registerCalloutMenu({
      editor: {
        view,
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
        call: () =>
          new Promise<TypeChoice>((resolve) => {
            answer = resolve;
          }),
      },
      logger: { error: assert.fail },
    } as never);
    try {
      await run({
        view,
        open() {
          const box = view.contentDOM.querySelector(".hybrid-callout")!;
          box.dispatchEvent(
            new window.MouseEvent("contextmenu", { bubbles: true }),
          );
          return this.context()["vscodian.markdown.onCallout"];
        },
        context() {
          const box = view.contentDOM.querySelector(".hybrid-callout")!;
          return JSON.parse(box.getAttribute("data-vscode-context")!);
        },
        command: (id) => commands.get(id)!(),
        async pick(choice) {
          answer(choice);
          await new Promise((resolve) => setImmediate(resolve));
        },
        doc: () => view.state.doc.toString(),
      });
    } finally {
      view.destroy();
    }
  });
}

const NESTED = "> [!note] a\n> > [!tip] b\n> > deep";

test("the menu changes the drawn callout, the command the innermost at the caret", async () => {
  await withMenu(`x\n\n${NESTED}`, NESTED, async (menu) => {
    assert.equal(menu.open(), true);
    assert.equal(menu.command("editor:change-menu-callout-type"), true);
    await menu.pick({ type: "info" });
    assert.equal(menu.doc(), "x\n\n> [!info] a\n> > [!tip] b\n> > deep");
  });
  await withMenu(`${NESTED}\n\nx`, "x", async (menu) => {
    menu.view.dispatch({ selection: { anchor: NESTED.indexOf("deep") } });
    assert.equal(menu.command("editor:change-callout-type"), true);
    await menu.pick({ type: "info" });
    assert.equal(menu.doc(), "> [!note] a\n> > [!info] b\n> > deep\n\nx");
  });
});

test("a read-only note offers no callout items and changes nothing", async () => {
  await withMenu(
    "> [!note] a",
    "> [!note] a",
    async (menu) => {
      assert.equal(menu.open(), false);
      assert.equal(menu.command("editor:change-menu-callout-type"), false);
      assert.equal(menu.doc(), "> [!note] a");
    },
    EditorState.readOnly.of(true),
  );
});

test("a drawn callout with no text selected leaves out what acts at the caret", async () => {
  await withMenu(`x\n\n${NESTED}`, NESTED, async (menu) => {
    menu.open();
    assert.deepEqual(menu.context(), {
      "vscodian.markdown.onCallout": true,
      "vscodian.markdown.hidesCaretItems": true,
      "vscodian.markdown.selectionOnHeading": false,
      // VS Code's own Cut, Copy and Paste.
      preventDefaultContextMenuItems: true,
    });
    menu.view.dispatch({ selection: { anchor: 0, head: 1 } });
    menu.open();
    assert.deepEqual(menu.context(), { "vscodian.markdown.onCallout": true });
  });
});

const CHOSEN = "> [!note] T\n> body";
const SECOND = "> [!tip] Second\n> two";
const NOTE = `intro\n\n${CHOSEN}\n\n${SECOND}`;

/** The note after `rewrite` while the list is open, and `choice` then made. */
async function pickAfter(
  rewrite: string,
  choice: TypeChoice,
  note = NOTE,
): Promise<string> {
  let result = "";
  await withMenu(note, CHOSEN, async (menu) => {
    menu.open();
    menu.command("editor:change-menu-callout-type");
    // A reload writes the least it can: here nothing before `> [!` moves.
    let same = 0;
    while (same < note.length && note[same] === rewrite[same]) {
      same++;
    }
    menu.view.dispatch({
      changes: { from: same, to: note.length, insert: rewrite.slice(same) },
    });
    await menu.pick(choice);
    result = menu.doc();
  });
  return result;
}

test("the choice reaches the callout it was made for, wherever the note's rewrite put it", async () => {
  for (const rewrite of [
    `intro\n\n> [!bug] Other\n\n${CHOSEN}\n\n${SECOND}`,
    `intro\n\nmore\n${CHOSEN}\n\n${SECOND}`,
    `intro\n\n${CHOSEN} and more\n\n${SECOND}`,
  ]) {
    assert.equal(
      await pickAfter(rewrite, { type: "danger" }),
      rewrite.replace("[!note]", "[!danger]"),
    );
  }
});

test("a choice for a callout that is gone changes no other", async () => {
  const bare = "> [!note] T\n> other";
  for (const [rewrite, note] of [
    [`intro\n\n${SECOND}`, NOTE],
    // Another that starts the same way takes its place.
    [`intro\n\n${bare}`, `intro\n\n${CHOSEN}\n\n${bare}`],
  ] as const) {
    for (const choice of [{ type: "danger" }, { remove: true }]) {
      assert.equal(await pickAfter(rewrite, choice, note), rewrite);
    }
  }
});

test("of two callouts that start alike, the one chosen changes", async () => {
  const twin = "> [!note] T\n> twin";
  const note = `${twin}\n\n${CHOSEN}`;
  assert.equal(
    await pickAfter(`new\n\n${note}`, { type: "info" }, note),
    `new\n\n${twin}\n\n> [!info] T\n> body`,
  );
});

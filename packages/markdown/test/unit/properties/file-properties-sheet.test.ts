import assert from "node:assert/strict";
import test from "node:test";
import { withSheetWindow as withWindow } from "../../support/sheet-window";
import {
  EditLedger,
  type SentEdit,
} from "../../../src/webview/fileProperties/ledger";
import {
  FilePropertiesSheet,
  type SheetHost,
} from "../../../src/webview/fileProperties/sheet-view";

/**
 * The sheet window, with the page globals the view also uses: its events
 * and `CSS.escape`, which jsdom leaves out.
 */
function withSheetWindow(run: () => void): void {
  withWindow((window) => {
    const saved = { Event: globalThis.Event, CSS: globalThis.CSS };
    Object.assign(globalThis, {
      Event: window.Event,
      CSS: { escape: (text: string) => text.replace(/["\\]/g, "\\$&") },
    });
    try {
      run();
    } finally {
      Object.assign(globalThis, saved);
    }
  });
}

const NOTE = "---\ntitle: first\nstatus: open\n---\n";

function mountSheet() {
  const sent: SentEdit[] = [];
  const actions: string[] = [];
  // The ledger's events reach the sheet, which is made after it.
  const shown: { sheet?: FilePropertiesSheet } = {};
  const ledger = new EditLedger({
    send: (edit) => {
      sent.push(edit);
      return new Promise(() => {});
    },
    changed: () => shown.sheet?.render(),
    refused: (_token, drafts) => shown.sheet?.restore(drafts),
  });
  const host: SheetHost = {
    names: async () => [],
    setType() {},
    action: (action) => actions.push(action),
    focusNote() {},
    copy() {},
    readClipboard: async () => "",
    openLink() {},
  };
  const root = document.createElement("main");
  document.body.append(root);
  const sheet = new FilePropertiesSheet(root, ledger, host);
  shown.sheet = sheet;
  ledger.show(1, NOTE);
  const field = (key: string) =>
    root.querySelector<HTMLElement>(`[data-property-input="${key}"]`)!;
  return { root, sheet, ledger, sent, actions, field };
}

function type(input: HTMLElement, text: string): void {
  input.dispatchEvent(new Event("focus"));
  if (
    input instanceof HTMLInputElement ||
    input instanceof HTMLTextAreaElement
  ) {
    input.value = text;
  } else {
    input.textContent = text;
  }
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

test("the sheet mounts from the frontmatter alone, with no editor around it", () => {
  withSheetWindow(() => {
    const { root } = mountSheet();
    const rows = [...root.querySelectorAll<HTMLElement>("[data-property-row]")];
    assert.deepEqual(
      rows.map((row) => row.dataset.propertyRow),
      ["title", "status"],
    );
  });
});

test("a save with a focused draft commits it as an edit to the note first", () => {
  withSheetWindow(() => {
    const { sheet, sent, field, ledger } = mountSheet();
    type(field("title"), "second");
    assert.equal(sent.length, 0);
    assert.equal(sheet.commitDrafts(), true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.token, 1);
    assert.equal(sent[0]!.expected, NOTE);
    assert.deepEqual(sent[0]!.operation, {
      type: "set",
      key: "title",
      value: "second",
    });
    assert.match(ledger.source(), /title: second/);
  });
});

test("a refused draft is typed back into its input, with the reason", () => {
  withSheetWindow(() => {
    const { root, sheet, field } = mountSheet();
    sheet.restore([
      { key: "title", role: "data-property-input", text: "mine" },
    ]);
    const input = field("title");
    const text =
      input instanceof HTMLInputElement ? input.value : input.textContent;
    assert.equal(text, "mine");
    assert.equal(input.dataset.propertyDirty, "true");
    assert.match(
      root.querySelector(".property-message")!.textContent ?? "",
      /changed before this edit was saved/,
    );
  });
});

test("with no note in front, the view says so and shows no sheet", () => {
  withSheetWindow(() => {
    const { root, ledger } = mountSheet();
    ledger.show(undefined, "");
    assert.equal(root.querySelector("[data-property-row]"), null);
    assert.match(root.textContent ?? "", /Open a note/);
  });
});

test("a refused draft whose input is gone is quoted in the notice, so its text is not lost", () => {
  withSheetWindow(() => {
    const { root, sheet } = mountSheet();
    sheet.restore([
      { key: "gone", role: "data-property-input", text: "kept text" },
    ]);
    assert.match(root.textContent ?? "", /“kept text”/);
  });
});

test("a draft that cannot be committed stays listed as pending", () => {
  withSheetWindow(() => {
    const { sheet, field } = mountSheet();
    type(field("title"), "typed");
    assert.deepEqual(sheet.pendingDrafts(), [
      { key: "title", role: "data-property-input", text: "typed" },
    ]);
  });
});

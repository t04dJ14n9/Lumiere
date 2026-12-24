import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { HostWorkspace } from "../../../src/shared/host";
import {
  frontmatterCssClasses,
  noteCssClasses,
} from "../../../src/markdown/properties";
import { noteCssClassesExtension } from "../../../src/plugins/properties/css-classes";
import { loadVaultCssSnippets } from "../../../src/plugins/properties/snippets";
import { applyCustomCalloutStyles } from "../../../src/plugins/callouts/webview";
import { calloutIcon, resolveCalloutIcon } from "../../../src/webview/ui/icons";

test("frontmatterCssClasses and noteCssClasses extract sanitized tokens from cssclasses alone", () => {
  assert.deepEqual(
    frontmatterCssClasses({
      cssclasses: ["wide-page", "cards, compact", "cm-editor", "bad!class"],
      // Obsidian reads only the plural name.
      cssclass: "single-name",
    }),
    ["wide-page", "cards", "compact"],
  );

  const md =
    "---\ncssclasses:\n  - custom-theme\n  - dashboard\n---\n# Heading\n";
  assert.deepEqual(noteCssClasses(md), ["custom-theme", "dashboard"]);
  assert.deepEqual(noteCssClasses("# No frontmatter\n"), []);
});

test("noteCssClassesExtension provides editorAttributes and contentAttributes and updates reactively", () => {
  let state = EditorState.create({
    doc: "---\ncssclasses:\n  - wide-page\n  - kanban\n---\nBody\n",
    extensions: [noteCssClassesExtension()],
  });
  assert.deepEqual(state.facet(EditorView.editorAttributes).at(-1), {
    class: "wide-page kanban",
    "data-cssclasses": "wide-page kanban",
  });
  assert.deepEqual(state.facet(EditorView.contentAttributes).at(-1), {
    class: "wide-page kanban",
  });

  state = state.update({
    changes: {
      from: 0,
      to: state.doc.length,
      insert: "---\ncssclasses: minimal-note\n---\nBody\n",
    },
  }).state;
  assert.deepEqual(state.facet(EditorView.editorAttributes).at(-1), {
    class: "minimal-note",
    "data-cssclasses": "minimal-note",
  });
  assert.deepEqual(state.facet(EditorView.contentAttributes).at(-1), {
    class: "minimal-note",
  });

  state = state.update({
    changes: {
      from: 0,
      to: state.doc.length,
      insert: "# Plain note\n",
    },
  }).state;
  assert.deepEqual(state.facet(EditorView.editorAttributes).at(-1), {});
  assert.deepEqual(state.facet(EditorView.contentAttributes).at(-1), {});
});

/**
 * How many times the header text was read while `run` ran: the one place the
 * classes field reads it is `doc.sliceString(0, end)`, before the YAML parse.
 */
function headerReads(run: () => void): number {
  const leaf = Object.getPrototypeOf(Text.of(["a"])) as Text;
  const original = leaf.sliceString;
  let reads = 0;
  leaf.sliceString = function (this: Text, from, to, lineSep) {
    if (to !== undefined) {
      reads++;
    }
    return original.call(this, from, to, lineSep);
  };
  try {
    run();
  } finally {
    leaf.sliceString = original;
  }
  return reads;
}

const classesOf = (state: EditorState) =>
  (
    state.facet(EditorView.editorAttributes).at(-1) as {
      "data-cssclasses"?: string;
    }
  )["data-cssclasses"];

test("an edit below the header parses no YAML and keeps the classes", () => {
  let state = EditorState.create({
    doc: "---\ncssclasses: wide-page\n---\nBody\n",
    extensions: [noteCssClassesExtension()],
  });
  const reads = headerReads(() => {
    for (const [at, insert] of [
      [state.doc.length, "more"],
      [state.doc.length + 4, "\nlines"],
      [state.doc.length + 10, "\n"],
    ] as const) {
      state = state.update({ changes: { from: at, insert } }).state;
    }
  });
  assert.equal(reads, 0);
  assert.equal(classesOf(state), "wide-page");
});

test("an edit in or at the end of the header reads the classes again", () => {
  let state = EditorState.create({
    doc: "---\ncssclasses: wide-page\n---\nBody\n",
    extensions: [noteCssClassesExtension()],
  });
  const header = "---\ncssclasses: wide-page\n---\n".length;
  // Inside the header.
  state = state.update({
    changes: { from: "---\ncssclasses: ".length, insert: "cards " },
  }).state;
  assert.equal(classesOf(state), "cards wide-page");
  // At the header's exact end: the text there may join the header's last line.
  assert.ok(
    headerReads(() => {
      state = state.update({
        changes: { from: header + "cards ".length, insert: "x" },
      }).state;
    }) > 0,
  );
  assert.equal(classesOf(state), "cards wide-page");
  // Closing a header that was open: any edit may close one.
  let open = EditorState.create({
    doc: "---\ncssclasses: wide-page\nBody\n",
    extensions: [noteCssClassesExtension()],
  });
  assert.equal(classesOf(open), undefined);
  open = open.update({
    changes: { from: "---\ncssclasses: wide-page\n".length, insert: "---\n" },
  }).state;
  assert.equal(classesOf(open), "wide-page");
  // Removing the closing line takes the classes away.
  open = open.update({
    changes: {
      from: "---\ncssclasses: wide-page\n".length,
      to: "---\ncssclasses: wide-page\n---\n".length,
    },
  }).state;
  assert.equal(classesOf(open), undefined);
});

test("loadVaultCssSnippets loads only the snippets appearance.json enables", async () => {
  const files = new Map<string, string>([
    [
      "file:///vault/.obsidian/appearance.json",
      JSON.stringify({ enabledCssSnippets: ["callouts", "../secret"] }),
    ],
    [
      "file:///vault/.obsidian/snippets/callouts.css",
      '.callout[data-callout="custom-question-type"] { --callout-color: 0, 184, 212; --callout-icon: lucide-alert-circle; }',
    ],
    [
      "file:///vault/.obsidian/snippets/extra.css",
      ".wide-page { max-width: 100%; }",
    ],
  ]);

  const workspace: HostWorkspace = {
    folders: () => ["file:///vault"],
    onDidChangeFolders: () => () => {},
    realContains: async () => true,
    isTrusted: () => true,
    onDidGrantTrust: () => () => {},
    read: async () => new Uint8Array(),
    stat: async () => ({ mtime: 1, symbolicLink: false }),
    isWritable: async () => true,
    watch: () => () => {},
    revealTextEditor: async () => {},
    files: {
      authorize: async () => {},
      readText: async (uri) => files.get(uri),
      writeText: async () => {},
      createText: async () => true,
      writeBytes: async () => {},
      createBytes: async () => true,
      list: async () => ["callouts.css", "extra.css"],
      mkdir: async () => {},
      copy: async () => {},
      move: async () => {},
      remove: async () => {},
      isSymbolicLink: async () => false,
      pickFile: async () => undefined,
    },
  };

  const enabledOnly = await loadVaultCssSnippets(workspace, "file:///vault");
  assert.equal(enabledOnly.length, 1);
  assert.match(enabledOnly[0]!, /custom-question-type/);

  // As in Obsidian, a snippet in the folder is off until it is enabled.
  files.set("file:///vault/.obsidian/appearance.json", "{}");
  assert.deepEqual(await loadVaultCssSnippets(workspace, "file:///vault"), []);
  files.delete("file:///vault/.obsidian/appearance.json");
  assert.deepEqual(await loadVaultCssSnippets(workspace, "file:///vault"), []);
});

test("a callout or icon name that matches an Object.prototype member gets the default icon or none", () => {
  for (const name of ["constructor", "__proto__"]) {
    assert.equal(calloutIcon(name), calloutIcon("unknown-type"));
    assert.equal(resolveCalloutIcon(name), undefined);
  }
});

test("resolveCalloutIcon and applyCustomCalloutStyles resolve custom --callout-icon and normalize --callout-color", (t) => {
  assert.match(
    resolveCalloutIcon("lucide-alert-circle") ?? "",
    /data-lucide="alert-circle"/,
  );
  assert.match(
    resolveCalloutIcon("'sparkles'") ?? "",
    /data-lucide="sparkles"/,
  );
  assert.equal(resolveCalloutIcon("nonexistent-icon"), undefined);

  let replacedWith: unknown;
  const fakeIcon = {
    replaceWith(node: unknown) {
      replacedWith = node;
    },
  };
  const styleProps = new Map<string, string>();
  const fakeCallout = {
    style: {
      setProperty(name: string, val: string) {
        styleProps.set(name, val);
      },
    },
    querySelector(selector: string) {
      return selector === ":scope > .callout-title > .callout-icon"
        ? fakeIcon
        : null;
    },
  };
  const prevGetComputedStyle = Object.getOwnPropertyDescriptor(
    globalThis,
    "getComputedStyle",
  );
  const prevDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "getComputedStyle", {
    configurable: true,
    value: () => ({
      getPropertyValue(prop: string) {
        if (prop === "--callout-color") {
          return "#00b8d4";
        }
        if (prop === "--callout-icon") {
          return "lucide-alert-circle";
        }
        return "";
      },
    }),
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      createElement() {
        let html = "";
        return {
          set innerHTML(val: string) {
            html = val;
          },
          get content() {
            return { firstElementChild: html };
          },
        };
      },
    },
  });
  t.after(() => {
    if (prevGetComputedStyle) {
      Object.defineProperty(
        globalThis,
        "getComputedStyle",
        prevGetComputedStyle,
      );
    } else {
      Reflect.deleteProperty(globalThis, "getComputedStyle");
    }
    if (prevDocument) {
      Object.defineProperty(globalThis, "document", prevDocument);
    } else {
      Reflect.deleteProperty(globalThis, "document");
    }
  });

  applyCustomCalloutStyles({
    querySelectorAll: () => [fakeCallout],
  } as unknown as ParentNode);

  assert.equal(styleProps.get("--callout-color"), "0, 184, 212");
  assert.match(String(replacedWith), /data-lucide="alert-circle"/);
});

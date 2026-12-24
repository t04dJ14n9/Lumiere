import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text, type ChangeSpec } from "@codemirror/state";
import { createRoot } from "@workshop/core";
import {
  calloutAt,
  removalOfCallout,
  typeChange,
} from "../../../src/plugins/callouts/type";
import { calloutRows } from "../../../src/plugins/callouts/rows";
import { calloutsHost } from "../../../src/plugins/callouts/host";
import { protocol } from "../../../src/plugins/callouts/protocol";
import {
  provideHostServices,
  type PanelShell,
  type PickItem,
} from "../../../src/shared/host";
import { rpcPair } from "../../support/rpc-pair";
import { fakeHost } from "../../support/vscode-fake";
import { contributions } from "../../../scripts/contributions";

/** `source` after `change` on the callout at `on`, outer or innermost. */
function apply(
  source: string,
  on: string,
  change: (state: EditorState, at: number) => ChangeSpec | undefined,
): string {
  const state = EditorState.create({
    doc: Text.of(source.split("\n")),
    extensions: EditorState.lineSeparator.of("\n"),
  });
  const changes = change(state, source.indexOf(on));
  return changes ? state.update({ changes }).state.sliceDoc() : source;
}

const retype =
  (type: string, which: "outer" | "inner" = "inner") =>
  (state: EditorState, at: number) => {
    const callout = calloutAt(state, at, which);
    return callout && typeChange(callout, type);
  };

const remove = (state: EditorState, at: number) => {
  const callout = calloutAt(state, at, "inner");
  return callout && removalOfCallout(state, callout);
};

test("choosing a type replaces the type alone, keeping metadata, fold and title", () => {
  assert.equal(
    apply("> [!tldr|wide]- My title\n> body", "body", retype("summary")),
    "> [!summary|wide]- My title\n> body",
  );
  assert.equal(apply("> [!Note]", "Note", retype("tip")), "> [!tip]");
  assert.equal(
    apply("- item\n\n  > [!note] 标题 😀\n  > x", "x", retype("bug")),
    "- item\n\n  > [!bug] 标题 😀\n  > x",
  );
  const nested = "> [!note]\n> > [!tip] in\n> > deep\n> out";
  assert.equal(
    apply(nested, "deep", retype("info")),
    "> [!note]\n> > [!info] in\n> > deep\n> out",
  );
  // The drawn block is the outer callout.
  assert.equal(
    apply(nested, "> [!note]", retype("info", "outer")),
    "> [!info]\n> > [!tip] in\n> > deep\n> out",
  );
  assert.equal(apply("> quote", "quote", retype("tip")), "> quote");
  assert.equal(apply("```\n> [!note]\n```", "note", retype("tip")).length, 17);
});

test("None takes the first line and one level of quote away", () => {
  assert.equal(
    apply("> [!tip] Title\n> one\n> > two\nlazy", "one", remove),
    "one\n> two\nlazy",
  );
  assert.equal(apply("> [!tip] Title", "Title", remove), "");
  assert.equal(
    apply("a\n\n> [!tip]\n>     code\n>nospace\n\nb", "code", remove),
    "a\n\n    code\nnospace\n\nb",
  );
  assert.equal(
    apply("> [!note]\n> > [!tip] in\n> > deep\n> out", "deep", remove),
    "> [!note]\n> deep\n> out",
  );
  // One space or tab goes with the `>`, however many follow.
  assert.equal(
    apply("> [!tip]\n>    four\n>\ttab\n>\n> end", "four", remove),
    "   four\ntab\n\nend",
  );
  // A `>` in the callout's code is text, and a lazy line keeps its own.
  assert.equal(
    apply("> > [!tip]\n> > ```\n> > > x\n> > ```\n> y", "x", remove),
    "> ```\n> > x\n> ```\n> y",
  );
  // A list marker before the callout stays, and takes the first body line.
  assert.equal(
    apply("- > [!note] T\n  > body\n  > more", "body", remove),
    "- body\n  more",
  );
});

test("the list ticks the current type through aliases, and takes custom text", () => {
  const rows = (query: string, current?: string) => calloutRows(query, current);
  const all = rows("", "TLDR|wide");
  assert.deepEqual(
    all.slice(0, 12).map((row) => row.value.type ?? "none"),
    [
      "note",
      "summary",
      "info",
      "tip",
      "success",
      "question",
      "warning",
      "failure",
      "danger",
      "example",
      "quote",
      "none",
    ],
  );
  assert.equal(all[0]!.label, "$(edit) Note");
  assert.deepEqual(
    all.filter((row) => row.active).map((row) => row.value.type),
    ["summary"],
  );
  assert.equal(all.find((row) => row.active)?.description, "$(check)");
  assert.equal(all.length, 12 + 16);
  assert.deepEqual(
    rows("", "todo").filter((row) => row.active),
    [],
  );
  // Fuzzy matches come from the list; nothing else can then be typed.
  assert.deepEqual(
    rows("tl").map((row) => row.value.type),
    ["tldr"],
  );
  assert.deepEqual(rows("My Type"), [
    { label: "My Type", value: { type: "My Type" } },
  ]);
});

test("the callouts host answers with the row picked, and nothing when dismissed", async () => {
  const root = createRoot();
  const pair = rpcPair();
  root.provide("rpc", pair.host);
  const answers = [
    (items: readonly PickItem<unknown>[]) => ({ item: items[3], query: "" }),
    () => undefined,
  ];
  provideHostServices(
    root,
    fakeHost({
      dialogs: {
        pick: (async (options: {
          items(query: string): readonly PickItem<unknown>[];
        }) => answers.shift()!(options.items(""))) as never,
      },
    }),
  );
  root.plugin(calloutsHost, { panel: {} as PanelShell });
  await root.settled();
  assert.deepEqual(await pair.client.call(protocol, "pickType", {}), {
    type: "tip",
  });
  assert.deepEqual(await pair.client.call(protocol, "pickType", {}), {});
  await root.dispose();
  await pair.dispose();
});

test("a right-clicked callout offers Edit Callout and Change Callout Type, before the link items", async () => {
  const { menus, commands } = await contributions();
  const items = menus["webview/context"].filter((entry) =>
    entry.group?.startsWith("0_callout@"),
  );
  // VS Code orders a menu by group: a link's Copy sits between the two.
  assert.deepEqual(
    items
      .sort((a, b) => a.group!.localeCompare(b.group!))
      .map((entry) => [entry.command, entry.when.split(" && ").at(-1)]),
    [
      ["vscodian.markdown.editMenuCallout", "vscodian.markdown.onCallout"],
      ["vscodian.markdown.copyMenuLinkText", "vscodian.markdown.onCalloutLink"],
      [
        "vscodian.markdown.changeMenuCalloutType",
        "vscodian.markdown.onCallout",
      ],
    ],
  );
  const palette = commands.find(
    (entry) => entry.command === "vscodian.markdown.changeCalloutType",
  );
  assert.equal(palette?.title, "Change Callout Type…");
});

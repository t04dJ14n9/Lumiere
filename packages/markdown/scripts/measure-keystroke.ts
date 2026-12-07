/**
 * Per-keystroke cost of the indexes and decorations Live Preview keeps for a
 * large note (about 1 MB: thousands of headings, footnotes and embeds), by
 * edit kind: a plain word, an Enter and a list mark, each typed in the
 * middle of the note. For each, the editor state's transaction (the indexes
 * that update with it) and the work the plugins do after it, as lower quartiles.
 * Run: pnpm exec tsx scripts/measure-keystroke.ts [sections] [name ...]
 * where a name is footnotes, folds, sticky, embeds, properties, host or history.
 */
import assert from "node:assert/strict";
import {
  EditorState,
  ChangeSet,
  type Text,
  type Extension,
  type Transaction,
} from "@codemirror/state";
import { ensureSyntaxTree, foldable, foldService } from "@codemirror/language";
import { WidgetType } from "@codemirror/view";
import { documentTree } from "../src/plugins/livePreview/document-tree";
import { replaceDocumentTree } from "../src/plugins/livePreview/api";
import {
  markdownLanguageSupport,
  parseMarkdown,
} from "../src/markdown/dialect";
import { footnoteCarry } from "../src/plugins/footnotes/carry";
import {
  definitionKey,
  footnoteRegistry,
} from "../src/markdown/metadata/footnote-extract";
import { sectionCarry } from "../src/plugins/folding/section-cache";
import { foldRange } from "../src/plugins/folding/webview";
import {
  headingIndex,
  stickyHeadings,
} from "../src/plugins/stickyScroll/model";
import {
  inlineRenderers,
  persistentNodesCarry,
} from "../src/plugins/livePreview/registry";
import { inlineDecorations } from "../src/plugins/livePreview/inline";
import {
  offscreenReuse,
  type OffscreenDrawing,
  type OffscreenReuse,
} from "../src/plugins/livePreview/offscreen-reuse";
import { frontmatterBodyStart } from "../src/plugins/properties/caret-guard";
import { Authority } from "../src/shared/document/authority";
import { UndoGroups } from "../src/plugins/document/undo-groups";
import { Session } from "../src/plugins/document/session";
import { protocol } from "../src/plugins/document/protocol";
import { fakeDocument, fakeHost } from "../test/support/vscode-fake";
import { rpcPair } from "../test/support/rpc-pair";

/** About 1 MB at 1,800 sections: headings, footnotes, embeds, lists, code, tables. */
export function largeNote(sections: number): string {
  const out = ["# Large note", ""];
  for (let i = 0; i < sections; i++) {
    out.push(
      `## Section ${i}`,
      "",
      `Paragraph ${i} with **bold**, *italic*, a [link](https://example.com/${i}), [[Note ${i}]] and a footnote[^${i}] to read, and more words. `.repeat(
        2,
      ),
      "",
      `- item one\n- item two\n  - nested ${i}`,
      "",
      `![[image-${i}.png]]`,
      "",
      `### Detail ${i}`,
      "",
      `Some detail text for section ${i}, which goes on for a while so that the note is long.`,
      "",
    );
    if (i % 5 === 0) {
      out.push(
        "```ts\nconst value = 1;\nfunction twice(x) {\n  return x * 2;\n}\n```",
        "",
      );
    }
    if (i % 7 === 0) {
      out.push("| A | B |\n| --- | --- |\n| 1 | 2 |", "");
    }
    out.push(
      `[^${i}]: Definition ${i} with some words and a [[Link ${i}]].`,
      "",
    );
  }
  return out.join("\n");
}

/**
 * The lower quartile: other work on a shared machine only ever adds time, so
 * it says more of what the code costs than the median does.
 */
export function lowerQuartile(values: number[]): number {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 4)]!;
}

const round = (ms: number) => Math.round(ms * 100) / 100;

/** The state as the editor holds it once the note has finished parsing. */
export function open(doc: string, extensions: Extension[]): EditorState {
  const state = EditorState.create({
    doc,
    extensions: [markdownLanguageSupport(), documentTree, ...extensions],
  });
  // CodeMirror parses only a prefix on opening; the rest is done by the
  // time anyone types.
  ensureSyntaxTree(state, state.doc.length, 1e9);
  return state.update({
    effects: replaceDocumentTree.of(parseMarkdown(state.doc)),
  }).state;
}

interface Edit {
  name: string;
  at: (doc: string, from: number) => number;
  insert: string;
}

/** Each edit is made in a place where it is what the name says. */
const edits: Edit[] = [
  {
    name: "plain word",
    at: (doc, from) => doc.indexOf("for a while", from) + 4,
    insert: "x",
  },
  {
    name: "Enter in prose",
    at: (doc, from) => doc.indexOf("which goes on", from),
    insert: "\n",
  },
  {
    name: "Enter beside a footnote reference",
    at: (doc, from) => doc.indexOf("to read,", from) + 8,
    insert: "\n",
  },
  {
    name: "list mark",
    at: (doc, from) => doc.indexOf("\nSome detail", from) + 1,
    insert: "- ",
  },
];

type Row = Record<string, number>;

/**
 * The same edit at 40 places in the middle of the note: the lower quartile of the
 * transaction that makes the next state, and of each `work` after it.
 */
function measureEdit(
  base: EditorState,
  edit: Edit,
  work: Record<
    string,
    (next: EditorState, transaction: Transaction) => void
  > = {},
): Row {
  const doc = base.doc.toString();
  const runs = 40;
  const transactionTimes: number[] = [];
  const after = Object.fromEntries(Object.keys(work).map((key) => [key, []]));
  for (let run = -5; run < runs; run++) {
    const from = Math.floor(
      doc.length * (0.3 + (Math.max(run, 0) / runs) * 0.4),
    );
    const started = performance.now();
    const transaction = base.update({
      changes: { from: edit.at(doc, from), insert: edit.insert },
    });
    const next = transaction.state;
    if (run >= 0) {
      transactionTimes.push(performance.now() - started);
    }
    for (const [key, step] of Object.entries(work)) {
      const begun = performance.now();
      step(next, transaction);
      if (run >= 0) {
        (after[key] as number[]).push(performance.now() - begun);
      }
    }
  }
  return {
    "transaction ms": round(lowerQuartile(transactionTimes)),
    ...Object.fromEntries(
      Object.entries(after).map(([key, times]) => [
        key,
        round(lowerQuartile(times as number[])),
      ]),
    ),
  };
}

function report(title: string, rows: Record<string, Row>): void {
  console.log(title);
  console.table(rows);
}

function footnotes(doc: string): void {
  const base = open(doc, [footnoteCarry]);
  // What the footnotes plugin's update listener does after each edit.
  const listener = (state: EditorState) => {
    definitionKey(
      footnoteRegistry(state.doc, state.field(documentTree, false)),
    );
  };
  listener(base);
  report(
    "footnotes",
    Object.fromEntries(
      edits.map((edit) => [
        edit.name,
        measureEdit(base, edit, { "registry and key ms": listener }),
      ]),
    ),
  );
}

function folds(doc: string): void {
  const options = { heading: true, indent: false };
  const base = open(doc, [
    sectionCarry,
    foldService.of((state, from, to) => foldRange(state, from, to, options)),
  ]);
  // The fold gutter asks about every line of the viewport on each update.
  const gutter = (state: EditorState, first: number) => {
    for (let number = first; number < first + 80; number++) {
      const line = state.doc.line(number);
      foldable(state, line.from, line.to);
    }
  };
  gutter(base, 1);
  report(
    "fold gutter (80 lines)",
    Object.fromEntries(
      edits.map((edit) => [
        edit.name,
        measureEdit(base, edit, {
          "note top (title section spans the note) ms": (next) =>
            gutter(next, 1),
          "note middle ms": (next) =>
            gutter(next, Math.floor(next.doc.lines / 2)),
        }),
      ]),
    ),
  );
}

function sticky(doc: string): void {
  const bare = open(doc, []);
  const base = open(doc, [headingIndex]);
  const headings = base.field(headingIndex);
  report(
    `sticky scroll (${headings.length} headings), transaction with and without the heading index`,
    Object.fromEntries(
      edits.map((edit) => [
        edit.name,
        {
          "tree only ms": measureEdit(bare, edit)["transaction ms"]!,
          "tree + heading index ms": measureEdit(base, edit, {
            "index ms": (next) => void next.field(headingIndex),
          })["transaction ms"]!,
        },
      ]),
    ),
  );
  const middle = Math.floor(base.doc.length / 2);
  const frames: number[] = [];
  for (let run = 0; run < 200; run++) {
    const started = performance.now();
    for (let probe = 0; probe < 6; probe++) {
      stickyHeadings(headings, middle + run, 5);
    }
    frames.push(performance.now() - started);
  }
  console.log(
    `sticky scroll: one scroll frame (6 probes) ${round(lowerQuartile(frames))} ms`,
  );
}

class Embed extends WidgetType {
  constructor(readonly source: string) {
    super();
  }
  override eq(other: Embed): boolean {
    return other.source === this.source;
  }
  toDOM(): HTMLElement {
    throw new Error("not mounted");
  }
}

/** What the embeds plugin's renderer does for an image: look, then replace. */
const embedRenderer = inlineRenderers.of({
  nodes: ["WikiEmbed", "Image"],
  persistent: true,
  reuseAfterEdit: true,
  decorate(node, cx) {
    const source = cx.state.sliceDoc(node.from, node.to);
    const line = cx.state.doc.lineAt(node.from);
    if (!cx.revealed(node.from, node.to) && !cx.revealed(line.from, line.to)) {
      cx.replace(node.from, node.to, new Embed(source));
    }
  },
});

function embeds(doc: string): void {
  const base = open(doc, [persistentNodesCarry, embedRenderer]);
  // The screen is 4,000 characters in the middle; the rest is off screen.
  const screen = (state: EditorState) => {
    const from = state.doc.line(Math.floor(state.doc.lines / 2)).from;
    return [{ from, to: from + 4000 }];
  };
  const drawn: { reuse?: OffscreenReuse; drawing?: OffscreenDrawing } = {};
  inlineDecorations(base, screen(base), drawn);
  // What the inline decorations plugin does after an edit: draw again, with
  // what the last drawing can lend (nothing, where it cannot be carried).
  const draw = (state: EditorState, transaction: Transaction) => {
    const reuse = offscreenReuse(drawn.drawing, state, transaction);
    inlineDecorations(state, screen(state), reuse ? { reuse } : {});
  };
  report(
    "off-screen embeds",
    Object.fromEntries(
      edits.map((edit) => [
        edit.name,
        measureEdit(base, edit, { "inline decorations ms": draw }),
      ]),
    ),
  );
}

/** The host's work for each edit a panel pushes, VS Code's own excluded. */
async function host(doc: string): Promise<void> {
  let text = doc;
  let applying = 0;
  const session = new Session(
    fakeDocument({ getText: () => text }),
    fakeHost({
      hostDocuments: {
        async apply(_document, edits) {
          const started = performance.now();
          for (const edit of [...edits].sort((a, b) => b.from - a.from)) {
            text = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
          }
          // Flatten the string now, as the workbench's own edit would.
          text.charCodeAt(text.length - 1);
          applying += performance.now() - started;
          session.changed();
          return true;
        },
      },
    }),
  );
  const pair = rpcPair();
  session.attach("panel", pair.host);
  const total: number[] = [];
  const workbench: number[] = [];
  for (let step = -10; step < 60; step++) {
    const at = Math.floor(text.length / 2) + Math.max(step, 0) * 3;
    const before = applying;
    const started = performance.now();
    await pair.client.call(protocol, "push", {
      version: session.version,
      changes: [
        ChangeSet.of(
          { from: at, insert: "x" },
          session.authority.doc.length,
        ).toJSON() as unknown[],
      ],
    });
    if (step >= 0) {
      total.push(performance.now() - started);
      workbench.push(applying - before);
    }
  }
  console.log(
    `host: one pushed edit, the session's own work: ${round(lowerQuartile(total) - lowerQuartile(workbench))} ms`,
  );
  await pair.dispose();
}

/** Cost of checking whether the pending sheet now has a real header. */
function properties(source: string): void {
  const state = EditorState.create({ doc: source });
  const times: number[] = [];
  for (let i = -10; i < 100; i++) {
    const doc = state.update({
      changes: { from: Math.min(1000 + i, source.length), insert: "x" },
    }).newDoc;
    const start = performance.now();
    const header = frontmatterBodyStart(doc);
    const elapsed = performance.now() - start;
    assert.equal(header, undefined);
    if (i >= 0) {
      times.push(elapsed);
    }
  }
  console.log("pending sheet header ms", lowerQuartile(times));
}

/** A long-lived panel with delayed catch-up and a native step for each edit. */
async function history(source: string): Promise<void> {
  const authority = new Authority(source);
  const groups = new UndoGroups<Text>((a, b) => a.eq(b));
  const states = [authority.doc];
  for (let i = 0; i < 1000; i++) {
    const before = authority.doc;
    const change = ChangeSet.of(
      { from: Math.min(1200 + i, before.length), insert: "a" },
      before.length,
    );
    const prepared = authority.prepare(
      authority.version,
      [change.toJSON()],
      "panel",
    )!;
    authority.record(prepared.text, prepared);
    groups.record(before, authority.doc, String(Math.floor(i / 10)));
    states.push(authority.doc);
  }
  let step = 1000;
  for (const action of ["undo", "redo"] as const) {
    for (let i = 1; i <= 100; i++) {
      await groups.run(
        action,
        () => states[step]!,
        async () => {
          step += action === "undo" ? -1 : 1;
        },
      );
      assert.equal(step, action === "undo" ? 1000 - i * 10 : i * 10);
    }
    console.log(action, "reached native step", step);
  }
  console.log(
    "revisions available from version zero",
    authority.since(0).length,
  );
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const sections = Number(args.find((arg) => /^\d+$/.test(arg)) ?? 1800);
  const names = args.filter((arg) => !/^\d+$/.test(arg));
  const doc = largeNote(sections);
  console.log(
    `${sections} sections, ${(doc.length / 1e6).toFixed(2)} MB, ${doc.split("\n").length} lines`,
  );
  const all = { footnotes, folds, sticky, embeds, host, properties, history };
  for (const [name, run] of Object.entries(all)) {
    if (!names.length || names.includes(name)) {
      await run(doc);
    }
  }
}

if (process.argv[1]?.endsWith("measure-keystroke.ts")) {
  void main();
}

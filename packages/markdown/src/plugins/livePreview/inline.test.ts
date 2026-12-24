import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { WidgetType } from "@codemirror/view";
import { documentTree } from "./document-tree";
import { inlineRenderers } from "./registry";
import { bareUrlTarget, inlineDecorations, linkClass } from "./inline";
import { HIGHLIGHT_COLOURS } from "../../markdown/dialect/highlight";
import { createRenderer } from "../../markdown/html";

test("nested bold and every highlight colour keep caret-inside markers faint and HTML in agreement", () => {
  const render = createRenderer();
  for (const [colour, emoji] of Object.entries(HIGHLIGHT_COLOURS)) {
    const doc = `sent**==${emoji}ence==**note.[^1]`;
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.indexOf("ence") },
      extensions: [documentTree],
    });
    const faint: string[] = [];
    const swatches: string[] = [];
    inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
      0,
      doc.length,
      (from, to, value) => {
        if (value.spec.class === "md-syntax-mark") {
          faint.push(doc.slice(from, to));
        }
        if (value.spec.widget) {
          swatches.push(doc.slice(from, to));
        }
      },
    );
    assert.deepEqual(faint.sort(), ["**", "**", "==", "=="], colour);
    assert.deepEqual(swatches, [emoji], colour);
    assert.ok(
      render
        .renderInline(doc)
        .includes(
          `sent<strong><mark data-highlight="${colour}">ence</mark></strong>note.`,
        ),
      colour,
    );
  }
});

test("a square colour emoji colours a highlight in Live Preview, as in Obsidian 1.15", () => {
  const doc = "a ==🟩green== b";
  const classes: string[] = [];
  const hidden: string[] = [];
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [documentTree],
  });
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, to, value) => {
      if (typeof value.spec.class === "string") {
        classes.push(value.spec.class);
      }
      if (doc.slice(from, to) === "🟩") {
        hidden.push(doc.slice(from, to));
      }
    },
  );
  assert.ok(
    classes.includes("md-highlight md-highlight-green"),
    classes.join(),
  );
  assert.deepEqual(hidden, ["🟩"]);
});

test("inline decorations retain basic marks, rendered links and deduplicated heading lines", () => {
  const doc = "# Title\n\n**bold** [label](target)\n\nafter";
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [documentTree],
  });
  const decorations = inlineDecorations(state, [
    { from: 0, to: 7 },
    { from: 0, to: doc.length },
  ]);
  const classes: string[] = [];
  const links: string[] = [];
  decorations.between(0, doc.length, (_from, _to, value) => {
    if (value.spec.class) {
      classes.push(value.spec.class);
    }
    if (value.spec.attributes?.["data-href"]) {
      links.push(value.spec.attributes["data-href"]);
    }
  });
  assert.equal(
    classes.filter((value) => value === "md-heading md-h1 is-first-line")
      .length,
    1,
  );
  assert.ok(classes.includes("md-strong"));
  assert.ok(classes.includes("md-link md-link-rendered"));
  assert.deepEqual(links, ["target"]);
});

test("custom inline renderers can retain detached context functions and replace core behavior", () => {
  const doc = "**bold**";
  const state = EditorState.create({
    doc,
    extensions: [
      documentTree,
      inlineRenderers.of({
        nodes: ["StrongEmphasis"],
        decorate(node, { mark }) {
          mark(node.from, node.to, "custom");
        },
      }),
    ],
  });
  const decorations = inlineDecorations(state, [{ from: 0, to: doc.length }]);
  const classes: string[] = [];
  decorations.between(0, doc.length, (_from, _to, value) => {
    classes.push(value.spec.class);
  });
  assert.deepEqual(classes, ["custom"]);
});

test("what spans lines is replaced line by line: a plugin may not replace a line break", () => {
  const widget = new (class extends WidgetType {
    toDOM(): HTMLElement {
      throw new Error("No DOM");
    }
  })();
  const drawn = (doc: string) => {
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [
        documentTree,
        inlineRenderers.of({
          nodes: ["Emphasis"],
          decorate: (node, cx) => cx.replace(node.from, node.to, widget),
        }),
      ],
    });
    const replaced: string[] = [];
    inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
      0,
      doc.length,
      (from, to, value) => {
        if (value.point && from < to) {
          const text = state.sliceDoc(from, to);
          replaced.push(value.spec.widget ? `<${text}>` : text);
        }
      },
    );
    return replaced;
  };
  assert.deepEqual(drawn("a *x\ny\nz* b\n\nend"), ["<*x>", "y", "z*"]);
  assert.deepEqual(drawn('a [x](u\n"t") b\n\nend'), ["[", "](u", '"t")']);
  assert.deepEqual(drawn("a [x](\nu) b\n\nend"), ["[", "](", "u)"]);
  assert.deepEqual(drawn("a *x* b\n\nend"), ["<*x*>"]);
});

test("persistent inline renderers stay decorated outside the visible range", () => {
  const doc =
    "Before ![[missing.png|120x640]] after.\n\n" + "filler\n\n".repeat(40);
  const embedFrom = doc.indexOf("![[");
  const embedTo = doc.indexOf("]]") + 2;
  const state = EditorState.create({
    doc,
    extensions: [
      documentTree,
      inlineRenderers.of({
        nodes: ["WikiEmbed"],
        persistent: true,
        decorate(node, { mark }) {
          mark(node.from, node.to, "persist-embed");
        },
      }),
    ],
  });
  // Visible range is only the filler at the end — embed is off-viewport.
  const decorations = inlineDecorations(state, [
    { from: doc.length - 20, to: doc.length },
  ]);
  const marked: { from: number; to: number; cls?: string }[] = [];
  decorations.between(0, doc.length, (from, to, value) => {
    marked.push({ from, to, cls: value.spec.class });
  });
  assert.ok(
    marked.some(
      (d) =>
        d.from === embedFrom && d.to === embedTo && d.cls === "persist-embed",
    ),
    JSON.stringify(marked),
  );
});

test("non-persistent custom renderers stay viewport-scoped", () => {
  const doc =
    "Before ![[missing.png|120x640]] after.\n\n" + "filler\n\n".repeat(40);
  const embedFrom = doc.indexOf("![[");
  const state = EditorState.create({
    doc,
    extensions: [
      documentTree,
      inlineRenderers.of({
        nodes: ["WikiEmbed"],
        decorate(node, { mark }) {
          mark(node.from, node.to, "ephemeral-embed");
        },
      }),
    ],
  });
  const decorations = inlineDecorations(state, [
    { from: doc.length - 20, to: doc.length },
  ]);
  let found = false;
  decorations.between(0, doc.length, (from, _to, value) => {
    if (from === embedFrom && value.spec.class === "ephemeral-embed") {
      found = true;
    }
  });
  assert.equal(found, false);
});

test("bare URLs, www addresses and angle-bracket links are rendered links", () => {
  const doc =
    "See https://example.com, www.example.org and <https://x.test>.\n\nend";
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [documentTree],
  });
  const links: string[] = [];
  const hidden: string[] = [];
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, to, value) => {
      const href = value.spec.attributes?.["data-href"];
      if (href) {
        links.push(href);
      } else if (!value.spec.class && !value.spec.widget) {
        hidden.push(doc.slice(from, to));
      }
    },
  );
  assert.deepEqual(links, [
    "https://example.com",
    "https://www.example.org",
    "https://x.test",
  ]);
  assert.deepEqual(hidden, ["<", ">"]);
});

test("a bare URL's target keeps its scheme and maps addresses to https or mail", () => {
  assert.equal(bareUrlTarget("http://a.test/x"), "http://a.test/x");
  assert.equal(bareUrlTarget("www.a.test"), "https://www.a.test");
  assert.equal(bareUrlTarget("me@a.test"), "mailto:me@a.test");
});

test("a setext heading keeps its underline visible and faint off the caret", () => {
  const doc = "Setext heading\n--------------\n\nafter";
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [documentTree],
  });
  const underline = doc.indexOf("-");
  const decorations = inlineDecorations(state, [{ from: 0, to: doc.length }]);
  const found: { from: number; to: number; cls?: string }[] = [];
  decorations.between(0, doc.length, (from, to, value) => {
    found.push({ from, to, cls: value.spec.class });
  });
  assert.ok(
    found.some(
      (d) =>
        d.from === underline &&
        d.to === underline + 14 &&
        d.cls === "md-setext-mark",
    ),
  );
  assert.ok(!found.some((d) => d.from === underline && d.cls === undefined));
  assert.ok(
    found.some(
      (d) => d.cls === "md-heading md-h2 is-first-line" && d.from === 0,
    ),
  );
});

test("only a heading on line 1 is marked as the first line, so it gets no space above", () => {
  const doc = "# Title\n\n## Section\n\n> # Quoted";
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [documentTree],
  });
  const headings: { line: number; cls: string }[] = [];
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, _to, value) => {
      const cls: unknown = value.spec.class;
      if (typeof cls === "string" && cls.startsWith("md-heading")) {
        headings.push({ line: state.doc.lineAt(from).number, cls });
      }
    },
  );
  assert.deepEqual(headings, [
    { line: 1, cls: "md-heading md-h1 is-first-line" },
    { line: 3, cls: "md-heading md-h2" },
    { line: 5, cls: "md-heading md-h1" },
  ]);
});

test("each quote line records its nesting depth, so nested quotes draw a bar per level", () => {
  const doc = "> outer\n>\n> > nested\n> > > deepest\n\nafter";
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [documentTree],
  });
  const decorations = inlineDecorations(state, [{ from: 0, to: doc.length }]);
  const depths: string[] = [];
  decorations.between(0, doc.length, (_from, _to, value) => {
    if (value.spec.class === "md-quote") {
      depths.push(value.spec.attributes?.style);
    }
  });
  assert.deepEqual(depths, [
    "--quote-depth: 1",
    "--quote-depth: 1",
    "--quote-depth: 2",
    "--quote-depth: 3",
  ]);
});

test("syntax revealed at the caret is marked faint rather than shown as text", () => {
  const doc = "## Head **bold**\n\n> quote\n\nafter";
  const marked = (anchor: number) => {
    const state = EditorState.create({
      doc,
      selection: { anchor },
      extensions: [documentTree],
    });
    const found: string[] = [];
    inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
      0,
      doc.length,
      (from, to, value) => {
        if (value.spec.class === "md-syntax-mark") {
          found.push(doc.slice(from, to));
        }
      },
    );
    return found;
  };
  assert.deepEqual(marked(4), ["##"]);
  assert.deepEqual(marked(doc.indexOf("bold")), ["##", "**", "**"]);
  assert.deepEqual(marked(doc.indexOf("quote")), [">"]);
  assert.deepEqual(marked(doc.length), []);
});

test("labelled links leaving the vault are marked external once rendered", () => {
  assert.equal(
    linkClass(true, "https://example.com"),
    "md-link md-link-rendered md-link-external",
  );
  assert.equal(
    linkClass(true, "mailto:a@b.test"),
    "md-link md-link-rendered md-link-external",
  );
  assert.equal(linkClass(true, "Target.md"), "md-link md-link-rendered");
  assert.equal(
    linkClass(true, "Missing.md", true),
    "md-link md-link-rendered is-unresolved",
  );
  // Revealed, an address keeps its mark, as in Obsidian.
  assert.equal(
    linkClass(false, "https://example.com"),
    "md-link md-link-external",
  );
  assert.equal(linkClass(false, "Target.md"), "md-link");
});

test("lazy quote continuation lines keep the quote bar (Obsidian LP / CommonMark)", () => {
  // Obsidian 1.14.4 Live Preview paints CommonMark lazy continuations
  // (non-blank line after `>` with no leading `>`) with md-quote chrome
  // through both lines; a blank line ends the quote.
  const doc = "> quoted\nlazy para\n\nafter";
  const state = EditorState.create({
    doc,
    extensions: [documentTree],
  });
  const quoteLines: number[] = [];
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, _to, value) => {
      if (String(value.spec.class).split(" ").includes("md-quote")) {
        quoteLines.push(state.doc.lineAt(from).number);
      }
    },
  );
  assert.deepEqual(quoteLines, [1, 2]);
});

test("decoratePersistentOffViewport caches persistent nodes per Tree and skips full-tree walks on plain Markdown", () => {
  const doc = Array.from(
    { length: 200 },
    (_, i) => `## Heading ${i}\n\nPlain **paragraph** ${i}.`,
  ).join("\n\n");
  const state = EditorState.create({
    doc,
    extensions: [
      documentTree,
      inlineRenderers.of({
        nodes: ["WikiEmbed", "Image"],
        persistent: true,
        decorate(node, { mark }) {
          mark(node.from, node.to, "persist-embed");
        },
      }),
    ],
  });
  const tree = state.field(documentTree);
  const origIterate = tree.iterate.bind(tree);
  let fullWalks = 0;
  tree.iterate = ((spec: Parameters<typeof tree.iterate>[0]) => {
    if (spec.from === undefined && spec.to === undefined) {
      fullWalks++;
    }
    return origIterate(spec);
  }) as typeof tree.iterate;
  try {
    inlineDecorations(state, [{ from: 0, to: 120 }]);
    assert.equal(fullWalks, 1, "first query indexes persistent nodes once");
    for (let step = 1; step <= 10; step++) {
      inlineDecorations(state, [{ from: step * 100, to: step * 100 + 120 }]);
    }
    assert.equal(
      fullWalks,
      1,
      "subsequent viewport steps perform 0 full-tree walks",
    );
  } finally {
    tree.iterate = origIterate;
  }

  const withEmbed =
    "![[diagram.png|600x400]]\n\n" + "Paragraph line.\n".repeat(40);
  const embedState = EditorState.create({
    doc: withEmbed,
    extensions: [
      documentTree,
      inlineRenderers.of({
        nodes: ["WikiEmbed"],
        persistent: true,
        decorate(node, { mark }) {
          mark(node.from, node.to, "persist-embed");
        },
      }),
    ],
  });
  const offViewportClasses: string[] = [];
  inlineDecorations(embedState, [{ from: 200, to: withEmbed.length }]).between(
    0,
    withEmbed.length,
    (_from, _to, value) => {
      if (value.spec.class) {
        offViewportClasses.push(String(value.spec.class));
      }
    },
  );
  assert.ok(offViewportClasses.includes("persist-embed"));
});

test("ATX heading matches Obsidian formatting-header: single delimiter space and visible empty heading when unrevealed", () => {
  const doc = "#  Heading title\n\n# \n\nafter";
  const revealed = EditorState.create({
    doc,
    selection: { anchor: 3 },
    extensions: [documentTree],
  });
  const marks: Array<{ cls: string; text: string }> = [];
  inlineDecorations(revealed, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, to, value) => {
      if (from < to && typeof value.spec.class === "string") {
        marks.push({ cls: value.spec.class, text: doc.slice(from, to) });
      }
    },
  );
  assert.deepEqual(marks, [
    { cls: "md-syntax-mark", text: "#" },
    { cls: "md-header-space", text: " " },
    { cls: "md-syntax-mark", text: "#" },
    { cls: "md-header-space", text: " " },
  ]);
});

test("a list item that is a heading sizes its text, not its line", () => {
  const doc =
    "- ## 标题\r\n  - ### nested\n\n> - # quoted\n\n1. # one\n\n# plain\n\nend";
  const state = EditorState.create({
    doc,
    extensions: [documentTree],
  });
  const lines: string[] = [];
  const marked: [string, string][] = [];
  inlineDecorations(state, [{ from: 0, to: state.doc.length }]).between(
    0,
    state.doc.length,
    (from, to, value) => {
      const cls: unknown = value.spec.class;
      if (typeof cls !== "string") {
        return;
      }
      if (cls.startsWith("md-heading")) {
        lines.push(state.doc.lineAt(from).text);
      } else if (cls.startsWith("md-list-heading")) {
        marked.push([cls, state.sliceDoc(from, to)]);
      }
    },
  );
  assert.deepEqual(lines, ["# plain"]);
  assert.deepEqual(marked, [
    ["md-list-heading md-h2", "## 标题"],
    ["md-list-heading md-h3", "### nested"],
    ["md-list-heading md-h1", "# quoted"],
    ["md-list-heading md-h1", "# one"],
  ]);
});

test("HTML comments are marked like %% comments, inline and as blocks", () => {
  const doc = [
    "a <!-- inline --> b",
    "",
    "<!-- block",
    "of two lines -->",
    "",
    "<!-- one --> shown <!-- two -->",
    "",
    "`<!-- code -->` and %%note%%",
    "",
    "<!-- unterminated",
  ].join("\n");
  const state = EditorState.create({
    doc,
    selection: { anchor: 0 },
    extensions: [documentTree],
  });
  const comments: string[] = [];
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, to, value) => {
      if (value.spec.class === "md-comment") {
        comments.push(doc.slice(from, to));
      }
    },
  );
  assert.deepEqual(comments, [
    "<!-- inline -->",
    "<!-- block\nof two lines -->",
    "<!-- one -->",
    "<!-- two -->",
    "%%note%%",
    "<!-- unterminated",
  ]);
});

test("a rendered link's mark takes in what is drawn at either end of its text", () => {
  const doc = "[<kbd title=t>K</kbd>](url)\n\nend";
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [documentTree],
  });
  const inclusive: unknown[] = [];
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (_from, _to, value) => {
      if (value.spec.attributes?.["data-href"]) {
        inclusive.push(value.spec.inclusive);
      }
    },
  );
  assert.deepEqual(inclusive, [true]);
});

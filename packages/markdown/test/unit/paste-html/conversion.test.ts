import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { markdownFromHtml } from "../../../src/plugins/pasteHtml/conversion";
import {
  acceptsHtml,
  pasteTransformed,
} from "../../../src/plugins/pasteHtml/paste";
import {
  reportPasteEdits,
  trackPasteEdits,
} from "../../../src/webview/ui/slow-insert";

test("rich HTML converts headings, literal text, formatting, lists and tables", () => {
  assert.equal(
    markdownFromHtml(
      "<h2>Heading</h2><p>A <strong>bold</strong> <em>word</em> <mark>mark</mark> <del>gone</del>.</p>",
    ),
    "## Heading\n\nA **bold** _word_ ==mark== ~~gone~~.",
  );
  assert.equal(
    markdownFromHtml("<p>*literal* [brackets]</p>"),
    "\\*literal\\* \\[brackets\\]",
  );
  assert.match(
    markdownFromHtml(
      '<ul><li><input type="checkbox" checked>Done</li><li>Next<ul><li>Nested</li></ul></li></ul>',
    )!,
    /\[x\] Done/,
  );
  assert.equal(
    markdownFromHtml(
      "<table><tr><th>A</th><th>B</th></tr><tr><td><strong>x</strong></td><td>a|b</td></tr></table>",
    ),
    "|A|B|\n|---|---|\n|**x**|a\\|b|",
  );
});

// Expected Markdown is Obsidian's, measured by pasting the same HTML into a
// throwaway vault (2026-10-17).
test("rich HTML is written as Obsidian writes it", () => {
  const cases: [string, string][] = [
    ["<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul>", "- a\n- b\n    - c"],
    [
      "<ol><li>one<ol><li>sub</li></ol></li><li>two</li></ol>",
      "1. one\n    1. sub\n2. two",
    ],
    ['<ol start="3"><li>c</li><li>d</li></ol>', "3. c\n4. d"],
    ["<p>a</p><hr><p>b</p>", "a\n\n---\n\nb"],
    ['<a href="https://x.io" title="T">t</a>', '[t](https://x.io "T")'],
    [
      '<img src="https://x.io/a b.png" alt="A" title="T">',
      '![A](https://x.io/a%20b.png "T")',
    ],
    ['<a href="https://x.io/a b">sp</a>', "[sp](https://x.io/a%20b)"],
    ['<a href="https://w.org/A_(b)">wp</a>', "[wp](https://w.org/A_\\(b\\))"],
    [
      '<table><tr><th align="left">a</th><th align="right">b</th><th align="center">c</th><th style="text-align:right">d</th></tr><tr><td>1</td></tr></table>',
      "|a|b|c|d|\n|:--|--:|:-:|---|\n|1|",
    ],
  ];
  for (const [html, markdown] of cases) {
    assert.equal(markdownFromHtml(html), markdown, html);
  }
});
test("HTML conversion preserves wiki aliases, embeds, math and folded callouts", () => {
  assert.equal(
    markdownFromHtml('<a class="internal-link" data-href="Note">Alias</a>'),
    "[[Note|Alias]]",
  );
  assert.equal(
    markdownFromHtml(
      '<span class="internal-embed" data-href="pic.png"><img alt="200"></span>',
    ),
    "![[pic.png|200]]",
  );
  assert.equal(
    markdownFromHtml('<span class="math" data-tex="x+y"></span>'),
    "$x+y$",
  );
  assert.equal(
    markdownFromHtml('<div class="math-display" data-tex="x+y"></div>'),
    "$$\nx+y\n$$",
  );
  assert.equal(
    markdownFromHtml(
      '<div data-callout="note" data-callout-fold="-"><div class="callout-title-inner">Note</div><div class="callout-content"><p>Body</p></div></div>',
    ),
    "> [!note]-\n> Body",
  );
});
test("conversion drops active containers and script destinations", () => {
  assert.equal(
    markdownFromHtml(
      '<script>alert(1)</script><style>body{}</style><iframe>hidden</iframe><p>Safe <a href="javascript:alert(1)">label</a></p>',
    ),
    "Safe label",
  );
  assert.equal(
    markdownFromHtml('<img src="data:text/html,bad" alt="safe">'),
    "safe",
  );
});
/** An editor whose edits reach pending pastes, as pasteEditTracker reports them. */
function view(doc = "before", options = { tracked: true }) {
  let state = EditorState.create({ doc, selection: { anchor: doc.length } });
  const target = {
    get state() {
      return state;
    },
    dispatch(spec: Parameters<EditorState["update"]>[0]) {
      const transaction = state.update(spec);
      state = transaction.state;
      if (transaction.docChanged) {
        reportPasteEdits(target, transaction.changes);
      }
    },
  } as EditorView;
  if (options.tracked) {
    trackPasteEdits(target);
  }
  return target;
}
/** A paste whose transform finishes only when the test says so. */
function slowPaste(target: EditorView, isLive = () => true) {
  let finish!: (data: { html: string; text: string }) => void;
  const pending = pasteTransformed({
    view: target,
    data: { html: "", text: "paste" },
    transform: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    isLive,
  });
  return () => {
    finish({ html: "", text: "PASTE" });
    return pending;
  };
}

test("async paste applies once, and not into a closed view", async () => {
  const target = view();
  assert.equal(
    await pasteTransformed({
      view: target,
      data: { html: "", text: "**after**" },
      transform: async (data) => data,
      isLive: () => true,
    }),
    true,
  );
  assert.equal(target.state.doc.toString(), "before**after**");
  assert.equal(target.state.selection.main.head, 15);
  const closed = view();
  const finish = slowPaste(closed, () => false);
  assert.equal(await finish(), false);
  assert.equal(closed.state.doc.toString(), "before");
});

test("a slow paste lands where it was made, after the reader typed meanwhile", async () => {
  // Typing at the caret while the images import: the paste comes first.
  const typedAtCaret = view("abcd");
  typedAtCaret.dispatch({ selection: { anchor: 2 } });
  let finish = slowPaste(typedAtCaret);
  typedAtCaret.dispatch({
    changes: { from: 2, insert: "typed" },
    selection: { anchor: 7 },
  });
  typedAtCaret.dispatch({ changes: { from: 0, insert: "> " } });
  assert.equal(await finish(), true);
  assert.equal(typedAtCaret.state.doc.toString(), "> abPASTEtypedcd");
  // The reader's caret stays where they were typing.
  assert.equal(typedAtCaret.state.selection.main.head, 14);

  // A caret move only: the paste still goes where it was made.
  const moved = view();
  finish = slowPaste(moved);
  moved.dispatch({ selection: { anchor: 0 } });
  assert.equal(await finish(), true);
  assert.equal(moved.state.doc.toString(), "beforePASTE");
  assert.equal(moved.state.selection.main.head, 0);
});

test("a slow paste over a selection the reader typed over replaces none of their text", async () => {
  const target = view("say hello there");
  target.dispatch({ selection: { anchor: 4, head: 9 } });
  const finish = slowPaste(target);
  // Typing replaces the selection, sharing its first letters.
  target.dispatch({ changes: { from: 4, to: 9, insert: "help" } });
  assert.equal(await finish(), true);
  assert.equal(target.state.doc.toString(), "say PASTEhelp there");

  // An untouched selection is still replaced by the paste, also in a view
  // whose edits are not tracked (a table cell's editor).
  const kept = view("say hello there", { tracked: false });
  kept.dispatch({ selection: { anchor: 4, head: 9 } });
  const finishKept = slowPaste(kept);
  kept.dispatch({ changes: { from: 0, insert: "I " } });
  assert.equal(await finishKept(), true);
  assert.equal(kept.state.doc.toString(), "I say PASTE there");
});
test("HTML conversion is suppressed inside literal code", () => {
  for (const doc of ["`literal`", "```\nliteral\n```", "    literal"]) {
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.indexOf("literal") + 2 },
      extensions: markdownLanguageSupport(),
    });
    assert.equal(acceptsHtml(state), false);
  }
});

test("HTML img data:image stays as markdown so attachments can save it", () => {
  assert.equal(
    markdownFromHtml('<img src="data:image/png;base64,aaa" alt="green">'),
    "![green](data:image/png;base64,aaa)",
  );
  assert.equal(
    markdownFromHtml('<img src="data:image/jpeg;base64,/9j/" alt="x">'),
    "![x](data:image/jpeg;base64,/9j/)",
  );
  // Non-image data URIs remain stripped (XSS).
  assert.equal(
    markdownFromHtml('<img src="data:text/html,bad" alt="safe">'),
    "safe",
  );
});

test("a pasted table cell keeps its line breaks as <br>, as Obsidian writes them", () => {
  assert.equal(
    markdownFromHtml(
      "<table><tr><th>A</th><th>B</th></tr><tr><td>one<br>two</td><td><p>p1</p><p>p2</p></td></tr></table>",
    ),
    "|A|B|\n|---|---|\n|one<br>two|p1<br><br>p2|",
  );
});

test("Google Docs text keeps its bold and italic, with no stray markers around it", () => {
  // Google Docs wraps the copy in a not-bold <b> and styles its spans.
  assert.equal(
    markdownFromHtml(
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234"><p dir="ltr"><span style="font-weight:700;font-style:normal;">Bold</span><span style="font-weight:400;"> and plain and </span><span style="font-weight:400;font-style:italic;">italic</span><span style="font-weight:700;font-style:italic;"> both </span></p><p dir="ltr"><span style="font-weight:400">Second</span></p></b><br class="Apple-interchange-newline">',
    ),
    "**Bold** and plain and _italic_ **_both_**\n\nSecond",
  );
  // Inside real bold, a bold span adds no second pair of markers.
  assert.equal(
    markdownFromHtml(
      '<p><strong><span style="font-weight:bold">x</span></strong></p>',
    ),
    "**x**",
  );
});

test("Word list paragraphs become a Markdown list, without their literal bullets", () => {
  // Word writes each item as a paragraph with an mso-list style and its
  // bullet or number as text in an `mso-list:Ignore` span.
  const item = (list: string, level: number, marker: string, text: string) =>
    `<p class=MsoListParagraphCxSpMiddle style='text-indent:-.25in;mso-list:${list} level${level} lfo1'><span style='font-family:Symbol'><span style='mso-list:Ignore'>${marker}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span>${text}<o:p></o:p></p>`;
  assert.equal(
    markdownFromHtml(
      "<p class=MsoNormal>Before</p>" +
        item("l0", 1, "·", "First <b>item</b>") +
        item("l0", 2, "o", "Nested") +
        item("l0", 1, "·", "Last") +
        item("l1", 1, "1.", "One") +
        item("l1", 1, "2.", "Two") +
        "<p class=MsoNormal>After</p>",
    ),
    "Before\n\n- First **item**\n    - Nested\n- Last\n\n1. One\n2. Two\n\nAfter",
  );
  // A copy whose marker is plain text before the item's own.
  assert.equal(
    markdownFromHtml(
      "<p style='mso-list:l2 level1 lfo3'>3.&nbsp;&nbsp; Third</p><p style='mso-list:l3 level1 lfo4'>·&nbsp;&nbsp; Dot</p>",
    ),
    "3. Third\n\n- Dot",
  );
});

test("preformatted text without a code element is a fenced block, as copied", () => {
  // GitHub and many documentation sites highlight with spans in a bare <pre>.
  assert.equal(
    markdownFromHtml(
      '<p>Run:</p><div class="highlight highlight-source-js"><pre><span class="pl-k">const</span> a_b = <span class="pl-s">"x*y"</span>;<br>if (a &lt; b) { [1] }\n</pre></div>',
    ),
    'Run:\n\n```js\nconst a_b = "x*y";\nif (a < b) { [1] }\n```',
  );
  assert.equal(
    markdownFromHtml("<pre>has ``` inside</pre>"),
    "````\nhas ``` inside\n````",
  );
});

test("a table nested in a cell stays in that cell, its rows written once", () => {
  const markdown = markdownFromHtml(
    "<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>outer</td><td><table><tr><td>in1</td><td>in2</td></tr></table></td></tr><tr><td>o2</td><td>o3</td></tr></tbody></table>",
  )!;
  const lines = markdown.split("\n");
  assert.equal(lines.length, 4, markdown);
  assert.deepEqual(
    [lines[0], lines[1], lines[3]],
    ["|A|B|", "|---|---|", "|o2|o3|"],
  );
  assert.match(lines[2]!, /^\|outer\|.*in1.*in2.*\|$/);
});

test("a pasted cell spanning columns is followed by empty cells, so later cells keep their columns", () => {
  assert.equal(
    markdownFromHtml(
      '<table><tr><th colspan="2">Wide</th><th align="right">C</th></tr><tr><td>a</td><td>b</td><td>c</td></tr><tr><td colspan="3">all</td></tr></table>',
    ),
    "|Wide||C|\n|---|---|--:|\n|a|b|c|\n|all|||",
  );
});

test("a Google Docs nested list, a list beside its item, stays nested", () => {
  const item = (level: number, text: string) =>
    `<li dir="ltr" aria-level="${level}"><p dir="ltr" role="presentation"><span>${text}</span></p></li>`;
  const list = (tag: string) =>
    `<b style="font-weight:normal" id="docs-internal-guid-1"><${tag}>${item(1, "parent")}<${tag}>${item(2, "child")}<${tag}>${item(3, "deep")}</${tag}></${tag}>${item(1, "next")}</${tag}></b>`;
  assert.equal(
    markdownFromHtml(list("ul")),
    "- parent\n    - child\n        - deep\n- next",
  );
  assert.equal(
    markdownFromHtml(list("ol")),
    "1. parent\n    1. child\n        1. deep\n2. next",
  );
});

test("code in <pre><code> keeps every line, whatever elements hold them", () => {
  assert.equal(
    markdownFromHtml(
      "<pre><code>echo one</code>\n<code>echo two</code>\n</pre>",
    ),
    "```\necho one\necho two\n```",
  );
  // Docusaurus and Prism end each line's span with a <br>.
  assert.equal(
    markdownFromHtml(
      '<pre><code class="language-sh"><span>echo *one*</span><br><span>echo two</span><br></code></pre>',
    ),
    "```sh\necho *one*\necho two\n```",
  );
  // A copy button beside the code is not part of it.
  assert.equal(
    markdownFromHtml("<pre><code>a\nb</code><button>Copy</button></pre>"),
    "```\na\nb\n```",
  );
});

test("text struck through in CSS, as Google Docs writes it, is struck", () => {
  assert.equal(
    markdownFromHtml(
      '<p><span style="text-decoration:line-through;">cancelled </span><span style="font-weight:700;text-decoration:underline line-through">both</span> <span style="text-decoration:underline">kept</span></p>',
    ),
    "~~cancelled~~ ~~**both**~~ kept",
  );
  assert.equal(
    markdownFromHtml(
      '<p><del><span style="text-decoration-line: line-through">once</span></del></p>',
    ),
    "~~once~~",
  );
  assert.equal(
    markdownFromHtml(
      '<p><span style="text-decoration:line-through">all <s>x</s></span></p>',
    ),
    "~~all x~~",
  );
});

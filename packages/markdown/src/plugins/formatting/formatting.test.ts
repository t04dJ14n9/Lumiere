import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { markdownLanguageSupport } from "../../markdown/dialect";
import { clearInlineFormatting, toggleInline, wrapSelection } from "./inline";
import { lineEdit, linkEdit } from "./lines";
import { toggleComment } from "./comment";
import { linkPaste } from "./paste-link";
import { formattingCommands } from "./webview";

test("formatting toggles exact markers while retaining selection and obeying read-only", () => {
  let state = EditorState.create({
    doc: "hello",
    selection: { anchor: 0, head: 5 },
    extensions: [markdownLanguageSupport()],
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: Parameters<EditorState["update"]>[0]) {
      state = state.update(spec).state;
    },
  } as EditorView;
  assert.equal(wrapSelection("**")(view), true);
  assert.equal(state.doc.toString(), "**hello**");
  assert.equal(
    state.sliceDoc(state.selection.main.from, state.selection.main.to),
    "hello",
  );
  wrapSelection("**")(view);
  assert.equal(state.doc.toString(), "hello");
  state = EditorState.create({
    doc: "hello",
    extensions: [EditorState.readOnly.of(true)],
  });
  assert.equal(wrapSelection("**")(view), false);
  assert.equal(state.doc.toString(), "hello");
});

test("line commands include a final column-zero line, as Obsidian 1.15 does, and numbered lists toggle as a group", () => {
  let state = EditorState.create({
    doc: "alpha\nbeta\ngamma",
    selection: { anchor: 0, head: 11 },
  });
  state = state.update(lineEdit(state, "1. ")).state;
  // Obsidian writes "1. " on every line; the renderer numbers them (1., 2.).
  assert.equal(state.doc.toString(), "1. alpha\n1. beta\n1. gamma");
  state = state.update(lineEdit(state, "1. ")).state;
  assert.equal(state.doc.toString(), "alpha\nbeta\ngamma");
  state = state.update(lineEdit(state, "## ")).state;
  assert.equal(state.doc.toString(), "## alpha\n## beta\n## gamma");
  state = state.update(lineEdit(state, "")).state;
  assert.equal(state.doc.toString(), "alpha\nbeta\ngamma");
});

test("insert link puts the caret in the URL after a label, else in the label", () => {
  const link = (doc: string, anchor: number, head: number) => {
    const state = EditorState.create({ doc, selection: { anchor, head } });
    const next = state.update(linkEdit(state)).state;
    const at = next.selection.main.head;
    return next.sliceDoc(0, at) + "|" + next.sliceDoc(at);
  };
  assert.equal(link("hello world", 6, 11), "hello [world](|)");
  assert.equal(link("hello ", 6, 6), "hello [|]()");
  assert.equal(link("hello world", 8, 8), "hello wo[|]()rld");
});

test("toggle comment wraps the selection or the word in %% … %%, as in Obsidian", () => {
  const comment = (doc: string) => {
    const anchor = doc.includes("‹") ? doc.indexOf("‹") : doc.indexOf("|");
    const head = doc.includes("›") ? doc.indexOf("›") - 1 : anchor;
    const state = EditorState.create({
      doc: doc.replace(/[|‹›]/gu, ""),
      selection: { anchor, head },
      extensions: [markdownLanguageSupport()],
    });
    const next = state.update(toggleComment(state)).state;
    const { from, to } = next.selection.main;
    const out = next.doc.toString();
    return from === to
      ? out.slice(0, from) + "|" + out.slice(from)
      : out.slice(0, from) + "‹" + out.slice(from, to) + "›" + out.slice(to);
  };
  // As Obsidian 1.14 wraps (1.12 put spaces inside the markers).
  assert.equal(comment("hello wo|rld"), "hello %%‹world›%%");
  assert.equal(comment("hello |world"), "hello %%‹world›%%");
  assert.equal(comment("hello ‹world›"), "hello %%‹world›%%");
  assert.equal(comment("hello |"), "hello %%|%%");
  assert.equal(comment("|"), "%%|%%");
  assert.equal(comment("‹a\nb›"), "%%‹a\nb›%%");
  // Inside a comment, the markers go (with the spaces inside them).
  // Spaces inside the markers stay, as in Obsidian.
  assert.equal(comment("hello %% wo|rld %%"), "hello  wo|rld ");
  assert.equal(comment("a %%wo|rd%% b"), "a wo|rd b");
});

test("clearing inline formatting retains comment contents and escaped literals", () => {
  assert.equal(
    clearInlineFormatting(
      "**Bold** *soft* ~~old~~ ==marked== %%kept%% `code` $x$ [Link](target) \\*literal\\*",
    ),
    "Bold soft old marked kept code x Linktarget \\*literal\\*",
  );
});

test("clearing inline formatting strips link markers, keeping label and URL text", () => {
  assert.equal(clearInlineFormatting("[label](url)"), "labelurl");
  assert.equal(clearInlineFormatting("[l](u)"), "lu");
  assert.equal(
    clearInlineFormatting("see [label](url) for details"),
    "see labelurl for details",
  );
  assert.equal(clearInlineFormatting("![alt](url)"), "alturl");
  // Emphasis inside the label is still cleared, as before.
  assert.equal(clearInlineFormatting("[**bold**](url)"), "boldurl");
  assert.equal(
    clearInlineFormatting('[label](url "title")'),
    'labelurl "title"',
  );
});

test("clearing inline formatting strips reference and autolink syntax", () => {
  assert.equal(clearInlineFormatting("[label][ref]"), "labelref");
  assert.equal(clearInlineFormatting("[label][]"), "label");
  assert.equal(clearInlineFormatting("[label]"), "label");
  assert.equal(
    clearInlineFormatting("[ref]: https://x.io"),
    "ref https://x.io",
  );
  assert.equal(clearInlineFormatting("<https://x.io>"), "https://x.io");
  // Bare URLs are not formatting tokens to remove.
  assert.equal(clearInlineFormatting("https://x.io"), "https://x.io");
});

// Obsidian 1.15.0 clears only tokens whose class set holds `formatting`; its
// wikilink and embed brackets are `formatting-link` (+ `-start`/`-end`,
// `formatting-embed`), never bare `formatting` (issue #694, static read).
test("clearing inline formatting keeps wikilink and embed brackets", () => {
  assert.equal(clearInlineFormatting("[[Page]]"), "[[Page]]");
  assert.equal(clearInlineFormatting("[[Page|Alias]]"), "[[Page|Alias]]");
  assert.equal(clearInlineFormatting("[[Page#Heading]]"), "[[Page#Heading]]");
  assert.equal(clearInlineFormatting("![[Page]]"), "![[Page]]");
  assert.equal(
    clearInlineFormatting("see [[Page]] and **bold**"),
    "see [[Page]] and bold",
  );
});

test("clearing inline formatting keeps escaped literals and code text", () => {
  assert.equal(clearInlineFormatting("\\[label\\](url)"), "\\[label\\](url)");
  assert.equal(clearInlineFormatting("`[label](url)`"), "[label](url)");
});

test("clear-formatting command edits selected link syntax, not syntax outside the selection", () => {
  const command = formattingCommands().get("editor:clear-formatting");
  assert.ok(command);
  const clear = (doc: string, from: number, to: number) => {
    let state = EditorState.create({
      doc,
      selection: { anchor: from, head: to },
      extensions: [markdownLanguageSupport()],
    });
    const view = {
      get state() {
        return state;
      },
      dispatch(spec: Parameters<EditorState["update"]>[0]) {
        state = state.update(spec).state;
      },
    } as EditorView;
    assert.equal(command(view), true);
    return [
      state.doc.toString(),
      state.selection.main.from,
      state.selection.main.to,
    ];
  };
  assert.deepEqual(clear("[label](url)", 0, 12), ["labelurl", 0, 8]);
  assert.deepEqual(clear("[label](url)", 1, 6), ["[label](url)", 1, 6]);
  assert.deepEqual(clear("**[label](url)**", 2, 14), ["labelurl", 0, 8]);
});

test("caret formatting unwraps enclosing syntax and wraps a plain word", () => {
  for (const [doc, position, expected, caret] of [
    ["**hello**", 4, "hello", 2],
    ["hello", 2, "**hello**", 4],
    [" ", 0, "**** ", 2],
  ] as const) {
    let state = EditorState.create({
      doc,
      selection: { anchor: position },
      extensions: [markdownLanguageSupport()],
    });
    const view = {
      get state() {
        return state;
      },
      dispatch(spec: Parameters<EditorState["update"]>[0]) {
        state = state.update(spec).state;
      },
    } as EditorView;
    wrapSelection("**")(view);
    assert.equal(state.doc.toString(), expected);
    assert.equal(state.selection.main.head, caret);
  }
});

test("formatting handles selected delimiters and independent multiple ranges", () => {
  let state = EditorState.create({
    doc: "**one** two",
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      markdownLanguageSupport(),
    ],
    selection: EditorSelection.create([
      EditorSelection.range(0, 7),
      EditorSelection.range(8, 11),
    ]),
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: Parameters<EditorState["update"]>[0]) {
      state = state.update(spec).state;
    },
  } as EditorView;
  wrapSelection("**")(view);
  assert.equal(state.doc.toString(), "**one** **two**");
  assert.deepEqual(
    state.selection.ranges.map((range) => state.sliceDoc(range.from, range.to)),
    ["**one**", "two"],
  );
});

test("pasting a URL over selected text links it, as in Obsidian", () => {
  const paste = (doc: string, from: number, to: number, text: string) => {
    const state = EditorState.create({
      doc,
      selection: { anchor: from, head: to },
    });
    const spec = linkPaste(state, text);
    if (!spec) {
      return "plain paste";
    }
    const next = state.update(spec).state;
    const { from: a, to: b } = next.selection.main;
    const out = next.doc.toString();
    return out.slice(0, a) + "‹" + out.slice(a, b) + "›" + out.slice(b);
  };
  assert.equal(
    paste("see word here", 4, 8, "https://x.io"),
    "see ‹[word](https://x.io)› here",
  );
  assert.equal(paste("word", 0, 4, "mailto:a@b.co"), "‹[word](mailto:a@b.co)›");
  assert.equal(
    paste("word", 0, 4, "file:///tmp/x.pdf"),
    "‹[word](file:///tmp/x.pdf)›",
  );
  assert.equal(
    paste("word", 0, 4, "https://x.io/a_(b)"),
    "‹[word](https://x.io/a_(b))›",
  );
  assert.equal(paste("word", 0, 4, "www.x.io"), "plain paste");
  assert.equal(paste("word", 0, 4, " https://x.io "), "plain paste");
  assert.equal(paste("word", 0, 4, "https://x.io\n"), "plain paste");
  assert.equal(paste("a\nb", 0, 3, "https://x.io"), "plain paste");
  assert.equal(paste("word", 2, 2, "https://x.io"), "plain paste");
  assert.equal(paste("word", 0, 4, "javascript:alert(1)"), "plain paste");
});

test("a toggle strips only markers that are its own, never part of a longer pair or of two spans", () => {
  const cases: [string, string, string][] = [
    ["*", "**bold**", "***bold***"],
    ["*", "**x** and **y**", "***x** and **y***"],
    ["*", "*x* and *y*", "*x and y*"],
    ["**", "**x** and **y**", "**x and y**"],
    ["*", "***both***", "**both**"],
    ["**", "***both***", "*both*"],
  ];
  for (const [marker, source, expected] of cases) {
    const state = EditorState.create({
      doc: source,
      selection: { anchor: 0, head: source.length },
      extensions: markdownLanguageSupport(),
    });
    let next = state;
    wrapSelection(marker)({
      state,
      dispatch(spec: Parameters<EditorState["update"]>[0]) {
        next = state.update(spec).state;
      },
    } as unknown as EditorView);
    assert.equal(next.doc.toString(), expected, `${marker} ${source}`);
  }
});

test("italics on the text of a bold word keeps the bold", () => {
  const state = EditorState.create({
    doc: "a **bold** b",
    selection: { anchor: 4, head: 8 },
    extensions: markdownLanguageSupport(),
  });
  let next = state;
  wrapSelection("*")({
    state,
    dispatch(spec: Parameters<EditorState["update"]>[0]) {
      next = state.update(spec).state;
    },
  } as unknown as EditorView);
  assert.equal(next.doc.toString(), "a ***bold*** b");
});

test("a table cell's text toggles as a selection of it would", () => {
  assert.equal(toggleInline("bold", "**"), "**bold**");
  assert.equal(toggleInline("**bold**", "**"), "bold");
  assert.equal(toggleInline("**bold**", "*"), "***bold***");
  assert.equal(toggleInline("==mark==", "=="), "mark");
  assert.equal(toggleInline("**half", "**"), "****half**");
  assert.equal(toggleInline("", "**"), "");
});

/**
 * `doc` with `|` carets and `‹…›` selections, after `marker`'s toggle, shown
 * the same way.
 */
function toggled(
  doc: string,
  marker: string,
  options?: Parameters<typeof wrapSelection>[1],
): string {
  const ranges = [];
  let text = "";
  let anchor = 0;
  for (const char of doc) {
    if (char === "|") {
      ranges.push(EditorSelection.cursor(text.length));
    } else if (char === "‹") {
      anchor = text.length;
    } else if (char === "›") {
      ranges.push(EditorSelection.range(anchor, text.length));
    } else {
      text += char;
    }
  }
  let state = EditorState.create({
    doc: text,
    selection: EditorSelection.create(ranges),
    extensions: [
      markdownLanguageSupport(),
      EditorState.allowMultipleSelections.of(true),
    ],
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: Parameters<EditorState["update"]>[0]) {
      state = state.update(spec).state;
    },
  } as EditorView;
  wrapSelection(marker, options)(view);
  let shown = state.doc.toString();
  for (const { from, to, empty } of [...state.selection.ranges].reverse()) {
    shown = empty
      ? `${shown.slice(0, from)}|${shown.slice(from)}`
      : `${shown.slice(0, from)}‹${shown.slice(from, to)}›${shown.slice(to)}`;
  }
  return shown;
}

test("a format decides once for every range, as Obsidian 1.16 does", () => {
  for (const [doc, expected] of [
    // Several cursors in one word or one formatted span count as one.
    ["h|ell|o", "**h|ell|o**"],
    ["**h|ell|o**", "h|ell|o"],
    ["中|文|字", "**中|文|字**"],
    ["> - on|e| two", "> - **on|e|** two"],
    // Applied unless every range already has it.
    ["‹**one**› ‹two›", "‹**one**› **‹two›**"],
    ["**o|ne** tw|o", "**o|ne** **tw|o**"],
    ["**‹one›** **‹two›**", "‹one› ‹two›"],
    ["**a‹b›c‹d›e**", "a‹b›c‹d›e"],
    ["on|e\ntw|o", "**on|e**\n**tw|o**"],
    // A range in a word that another one formats leaves the word whole.
    ["|foo‹bar› b", "**|foobar**| b"],
    ["f‹oo›bar| b", "f**‹oo›**bar| b"],
  ] as const) {
    assert.equal(toggled(doc, "**"), expected, doc);
  }
});

test("a hotkey before the closing marks steps past them, as in Obsidian 1.16", () => {
  const hotkey = (doc: string, marker: string) =>
    toggled(doc, marker, { fromKey: true });
  assert.equal(hotkey("a **foo|** b", "**"), "a **foo**| b");
  assert.equal(hotkey("a *foo|* b", "*"), "a *foo*| b");
  assert.equal(hotkey("a __foo|__ b", "**"), "a __foo__| b");
  assert.equal(hotkey("a _foo|_ b", "*"), "a _foo_| b");
  assert.equal(hotkey("> - **中文|**\nnext", "**"), "> - **中文**|\nnext");
  assert.equal(hotkey("***x|***", "**"), "***x**|*");
  assert.equal(hotkey("**a|** **b|**", "**"), "**a**| **b**|");
  // Anywhere else inside the span the key removes the format.
  assert.equal(hotkey("**fo|o**", "**"), "fo|o");
  assert.equal(hotkey("**|foo**", "**"), "|foo");
  assert.equal(hotkey("**‹foo›**", "**"), "‹foo›");
  // Not every range has it: it goes on, and the caret at the end stays.
  assert.equal(hotkey("**a|** b|c", "**"), "**a|** **b|c**");
  // Menu items and the Command Palette remove it at the end too.
  assert.equal(toggled("a **foo|** b", "**"), "a foo| b");
});

test("Set Heading goes after the list marker and task box, as in Obsidian 1.16", () => {
  const set = (doc: string, level: number) => {
    const state = EditorState.create({ doc });
    const prefix = level ? `${"#".repeat(level)} ` : "";
    return state.update(lineEdit(state, prefix)).state.doc.toString();
  };
  assert.equal(set("- foo", 1), "- # foo");
  assert.equal(set("- [ ] foo", 2), "- [ ] ## foo");
  assert.equal(set("> \t12) [x] 中文", 3), "> \t12) [x] ### 中文");
  assert.equal(set("- # foo", 2), "- ## foo");
  assert.equal(set("- [ ] ## foo", 0), "- [ ] foo");
  // A heading written before the marker still comes off.
  assert.equal(set("# - foo", 0), "- foo");
  assert.equal(set("-foo", 1), "# -foo");
});

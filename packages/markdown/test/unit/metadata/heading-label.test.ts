import test from "node:test";
import assert from "node:assert/strict";
import { headingLabel } from "../../../src/markdown/metadata/heading-extract";
import { noteFragment } from "../../../src/markdown/metadata/fragments";

test("headingLabel keeps text, code and image alt like markdown-it inline", () => {
  assert.equal(headingLabel("Hello **world**"), "Hello world");
  assert.equal(headingLabel("use `code` here"), "use code here");
  assert.equal(headingLabel("see ![alt](http://x)"), "see alt");
  assert.equal(headingLabel("a [link](http://x) b"), "a link b");
  assert.equal(headingLabel("[[Note|Alias]]"), "Alias");
  assert.equal(headingLabel("[[Note]]"), "Note");
});

test("headingLabel keeps underscores, stars and tildes that emphasise nothing", () => {
  for (const text of [
    "MAX_BUFFER_SIZE",
    "get_user_by_id",
    "my_file_name",
    "2 * 3 * 4",
    "~5 to ~10",
    "变量_名_称",
    "$a*b*c$ and $x_i + y_i$",
    "see http://x.io/_a_/b",
    "a __ b",
  ]) {
    assert.equal(headingLabel(text), text);
  }
  assert.equal(headingLabel("_a_ *b* ~~c~~ ***d*** __e__"), "a b c d e");
  assert.equal(headingLabel("*a **b** c*"), "a b c");
  assert.equal(headingLabel("(_note_): in*tra*word"), "(note): intraword");
});

test("a link may name a heading by its text as written, underscores included", () => {
  const source = "## __init__\n\nbody\n";
  assert.equal(noteFragment(source, "__init__")?.from, 0);
  assert.equal(noteFragment(source, "init")?.from, 0);
});

test("headingLabel drops real HTML only, keeping other angle brackets", () => {
  for (const text of [
    "Vector<T>",
    "Array<String> vs List<int>",
    "git checkout <branch>",
    "if a < b and c > d",
    "Vec<s>",
  ]) {
    assert.equal(headingLabel(text), text);
  }
  assert.equal(
    headingLabel("<span class='x'>Big</span> one<br>two"),
    "Big onetwo",
  );
  assert.equal(headingLabel("a <!-- note --> b <img src=x />"), "a  b ");
  assert.equal(headingLabel("See <https://a.com>"), "See https://a.com");
  const source = "## Vector<T>\n\n## Vector\n";
  assert.equal(noteFragment(source, "Vector<T>")?.from, 0);
  assert.equal(
    noteFragment(source, "Vector")?.from,
    source.indexOf("## Vector\n"),
  );
});

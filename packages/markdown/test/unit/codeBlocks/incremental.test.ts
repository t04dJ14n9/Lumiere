import assert from "node:assert/strict";
import test from "node:test";
import { prismFixture } from "../../support/prism";
import type { CodeTokenRange } from "../../../src/plugins/codeBlocks/code-highlight";

const SAMPLES: Record<string, string> = {
  ts: 'const value: number = compute(1, "s"); // c\n/* block\n   comment */\nconst t = `a ${value}\nb`;\n',
  go: "func f() {\n\tv := make([]int, MAX_SIZE)\n\tfmt.Println(v, true, nil, `raw\nline`)\n}\n",
  python:
    'def f(x: int) -> None:\n    """Doc\n    more"""\n    print(len(x), "s")\n\n',
  yaml: "key:\n  - 1\n  - plain\n    over lines\n  - [true, null, 's'] # c\n",
  json: '{"a": [1, -2.5e3, true, false, null], "s": "x"}\n',
  html: '<div class="a">\n<script>\nconst x = 1;\n</script>\n<style>a { color: red }</style>\n</div>\n',
  md: "# t\n\n> - *a* `b`\n>   ```js\n>   let x = 1;\n>   ```\n\n```bash\necho $x\n```\n\n",
};

/** The classes on each character, so that how a run is split does not count. */
function painted(tokens: CodeTokenRange[], from: number, to: number) {
  const characters = Array.from({ length: to - from }, () => "");
  for (const token of tokens) {
    for (
      let at = Math.max(from, token.from);
      at < Math.min(to, token.to);
      at++
    ) {
      characters[at - from] += `<${token.classes}>`;
    }
  }
  return characters.join("|");
}

test("a part of a block, and an edited block parsed again, are coloured as a fresh parse of the whole", async () => {
  const create = await prismFixture(true);
  const { highlighter } = create();
  assert.ok(highlighter);
  for (const [language, sample] of Object.entries(SAMPLES)) {
    await highlighter.loadLanguage(language, sample);
    let source = sample.repeat(20);
    let previous = highlighter.highlightSource(source, language);
    // Type a copy of the sample into the middle, one character at a time,
    // then take a stretch out.
    let at = sample.length * 10;
    const edits = [...sample].map((character) => () => {
      source = source.slice(0, at) + character + source.slice(at);
      at++;
    });
    edits.push(() => {
      source =
        source.slice(0, sample.length * 3) + source.slice(sample.length * 5);
    });
    for (const [step, edit] of edits.entries()) {
      edit();
      previous = highlighter.highlightSource(source, language, previous);
      const whole = highlighter.tokenRanges(source, language);
      const length = source.length;
      const where = `${language} at step ${step}`;
      assert.equal(
        painted(previous.tokens(0, length), 0, length),
        painted(whole, 0, length),
        where,
      );
      const from = (step * 97) % length;
      const to = Math.min(length, from + 150);
      assert.equal(
        painted(previous.tokens(from, to), from, to),
        painted(whole, from, to),
        `part of ${where}`,
      );
    }
  }
});

test("an edited block is parsed again from the last parse's fragments", async (t) => {
  const { highlighter, loadedLezer } = (await prismFixture(true))();
  assert.ok(highlighter && loadedLezer);
  await highlighter.loadLanguage("ts");
  const parse = t.mock.method(loadedLezer.get("typescript")!.parser, "parse");
  const source = SAMPLES.ts!.repeat(20);
  const read = highlighter.highlightSource(source, "ts");
  highlighter.highlightSource(`${source}x`, "ts", read);
  const [first, again] = parse.mock.calls.map((call) => call.arguments[1]);
  assert.equal(first, undefined);
  assert.ok(again?.length);
});

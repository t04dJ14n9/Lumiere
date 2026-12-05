import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { escapeLabelAngles } from "./label-angles";

/** The escape for a flowchart, the type whose labels lost text first. */
function escapeFlowchart(source: string): string {
  return escapeLabelAngles(source, "flowchart-v2");
}

// The labels of a real note, in the flowchart that lost their text.
const ENGRAM = `flowchart TD
    accTitle: Classical N-gram probability prediction vs Engram
    subgraph CL ["Classical N-Gram Architecture (Standalone Predictor)"]
        C1["Trailing (N-1) tokens"] --> C2["Exact prefix table + Kneser-Ney backoff"]
    end
    subgraph EN ["Engram Architecture"]
        H(["Hidden state h_t from prior Transformer block (k >= 1)"]) --> E4["RMSNorm Sigmoid Gate alpha_t = sigma(<h_t, k_t>/sqrt(d))"]
        E4 --> E5["Add alpha_t * v_t to residual -> Attention (CSA2) + DeepSeekMoE"]
    end`;

test("angle brackets in the Engram labels become entity codes and the arrows stay", () => {
  const drawn = escapeFlowchart(ENGRAM);
  assert.ok(
    drawn.includes(
      '"RMSNorm Sigmoid Gate alpha_t = sigma(#lt;h_t, k_t#gt;/sqrt(d))"',
    ),
  );
  assert.ok(drawn.includes('(k #gt;= 1)"'));
  assert.ok(
    drawn.includes(
      '"Add alpha_t * v_t to residual -#gt; Attention (CSA2) + DeepSeekMoE"',
    ),
  );
  assert.ok(drawn.includes('"] --> C2["'));
  assert.ok(drawn.includes('"]) --> E4["'));
  assert.ok(drawn.includes("E4 --> E5["));
});

test("a lone < or > in a quoted label becomes an entity code", () => {
  assert.equal(escapeFlowchart('A["a<b"]'), 'A["a#lt;b"]');
  assert.equal(escapeFlowchart('A["a>b"]'), 'A["a#gt;b"]');
  assert.equal(escapeFlowchart('A["x -> y"]'), 'A["x -#gt; y"]');
  assert.equal(
    escapeFlowchart('A["<<interface>>"]'),
    'A["#lt;#lt;interface#gt;#gt;"]',
  );
  assert.equal(escapeFlowchart('A -->|"k >= 1"| B'), 'A -->|"k #gt;= 1"| B');
});

test("HTML tags in a label are kept", () => {
  for (const label of [
    "a<br/>b",
    "a<br />b",
    "a<br>b",
    "a<BR>b",
    "<b>bold</b> and <i>it</i>",
    "<u>u</u><s>s</s><em>e</em><strong>s</strong><small>m</small>",
    "x<sub>2</sub> y<sup>3</sup> <code>c</code> <mark>m</mark>",
    "<del>d</del><ins>i</ins><kbd>k</kbd>",
    "<span style='color:red'>red</span>",
    "<span class='x' style='color: red'>red</span>",
    "<span hidden>h</span>",
    "<img src='data:image/png;base64,iVBORw0KGgo=' width='10'/>x",
    "<a href='https://example.com/a?b'>link</a>",
    "<font color='red'>f</font><center>c</center><big>b</big><tt>t</tt>",
    "<p>p</p><div>d</div><pre>p</pre><blockquote>q</blockquote><hr>",
    "<h3>h</h3><ul><li>x</li></ul><ol><li>y</li></ol>",
    "<table><tr><td>x</td><th>y</th></tr></table>",
    "<abbr title='t'>a</abbr><cite>c</cite><q>q</q><var>v</var><dfn>d</dfn>",
    "<details><summary>s</summary>d</details>a<wbr>b",
  ]) {
    const source = `A["${label}"]`;
    assert.equal(escapeFlowchart(source), source, label);
  }
});

test("a bracket next to a kept tag is still escaped", () => {
  assert.equal(
    escapeFlowchart('A["<b>k</b> < 3<br/>and 4 > 3"]'),
    'A["<b>k</b> #lt; 3<br/>and 4 #gt; 3"]',
  );
});

test("text that only looks like a tag is escaped", () => {
  assert.equal(escapeFlowchart('A["<bx>"]'), 'A["#lt;bx#gt;"]');
  assert.equal(escapeFlowchart('A["<i, j>"]'), 'A["#lt;i, j#gt;"]');
  assert.equal(escapeFlowchart('A["<b unclosed"]'), 'A["#lt;b unclosed"]');
  assert.equal(escapeFlowchart('A["<h_t>"]'), 'A["#lt;h_t#gt;"]');
  assert.equal(
    escapeFlowchart('A["<name> <key>x</key>"]'),
    'A["#lt;name#gt; #lt;key#gt;x#lt;/key#gt;"]',
  );
});

test("tags that are no text for a label are written out, not drawn", () => {
  assert.equal(
    escapeFlowchart('A["<script>x</script>"]'),
    'A["#lt;script#gt;x#lt;/script#gt;"]',
  );
  assert.equal(
    escapeFlowchart("A[\"<input value='x'><iframe src='y'></iframe>\"]"),
    "A[\"#lt;input value='x'#gt;#lt;iframe src='y'#gt;#lt;/iframe#gt;\"]",
  );
});

/** The escape for a flowchart whose vault is allowed: HTML labels, so KaTeX. */
function escapeAllowed(source: string): string {
  return escapeLabelAngles(source, "flowchart-v2", true);
}

test("with HTML labels on, a < or > in a math span is written as KaTeX's \\lt and \\gt", () => {
  // Mermaid hands the span to KaTeX with `<` as `&lt;`, a parse error.
  assert.equal(
    escapeAllowed('A["$$a < b$$ and c > d $$x -> y$$"]'),
    'A["$$a \\lt b$$ and c #gt; d $$x -\\gt y$$"]',
  );
  // KaTeX needs a space after a control word that meets a letter.
  assert.equal(escapeAllowed('A["$$a<b>c$$"]'), 'A["$$a\\lt b\\gt c$$"]');
  assert.equal(
    escapeAllowed('A["$$\\left<x\\right>$$"]'),
    'A["$$\\left\\lt x\\right\\gt $$"]',
  );
  // Two relations in a row, as in `a <= b`, are set tight as they are in TeX.
  assert.equal(escapeAllowed('A["$$a <= b$$"]'), 'A["$$a \\lt = b$$"]');
});

test("with HTML labels on, a math span without a bracket, and its \\lt, are left alone", () => {
  for (const span of [
    "$$\\langle h, k \\rangle$$",
    "$$a \\lt b \\gt c$$",
    "$$\\frac{a}{b}$$",
  ]) {
    const source = `A["${span}"]`;
    assert.equal(escapeAllowed(source), source);
  }
});

test("with HTML labels on, only the span is LaTeX: the text around it is entity codes", () => {
  assert.equal(
    escapeAllowed('A["k >= 1 $$a < b$$ <h_t, k_t> <br/> $$c > d$$ x<y"]'),
    'A["k #gt;= 1 $$a \\lt b$$ #lt;h_t, k_t#gt; <br/> $$c \\gt d$$ x#lt;y"]',
  );
});

test("with HTML labels on, a span in a string with no bracket, or one outside quotes, is untouched", () => {
  const source =
    'flowchart LR\n  A["$$x^2$$"] --> B[$$a < b$$]\n  %% $$c < d$$\n  C["no"]';
  assert.equal(escapeLabelAngles(source, "flowchart-v2", true), source);
});

test("sequence and ER pass `<` to KaTeX as typed, so their math spans are left alone", () => {
  for (const type of ["sequence", "er"]) {
    const source = 'x["$$a < b$$ and c > d $$e -> f$$"]';
    assert.equal(
      escapeLabelAngles(source, type, true),
      'x["$$a < b$$ and c #gt; d $$e -> f$$"]',
      type,
    );
  }
});

test("a type that draws no math keeps the authored span, with HTML labels on", () => {
  // `\lt` would be drawn as typed: pie, gantt and the like have no KaTeX.
  for (const type of ["pie", "gantt", "gitGraph"]) {
    assert.equal(
      escapeLabelAngles('x["$$a < b$$ and c > d"]', type, true),
      'x["$$a < b$$ and c #gt; d"]',
      type,
    );
  }
});

test("with HTML labels off, a math span is the text it is typed as", () => {
  // Preserve the source passed by the shipped quoted-label escape.
  assert.equal(
    escapeFlowchart('A["$$a < b$$ and c > d $$x -> y$$"]'),
    'A["$$a < b$$ and c #gt; d $$x -> y$$"]',
  );
  const onlyMath = 'A["$$\\langle h, k \\rangle$$"]';
  assert.equal(escapeFlowchart(onlyMath), onlyMath);
});

test("escaping a math span twice changes nothing more", () => {
  const once = escapeAllowed('A["$$a < b$$ and c > d"]');
  assert.equal(escapeAllowed(once), once);
});

test("a source with no bracket inside quotes is returned as is", () => {
  for (const [type, source] of [
    ["flowchart-v2", ""],
    ["flowchart-v2", 'flowchart LR\n  A["plain"] --> B["also plain"]'],
    [
      "flowchart-v2",
      "flowchart LR\n  A[x] --> B(y) --- C{z} -.-> D ==> E\n  A <--> B",
    ],
    ["er", "erDiagram\n  A ||--o{ B : has\n  B }|..|{ C : uses"],
    [
      "sequence",
      'sequenceDiagram\n  participant A as "Alice"\n  A->>B: hi\n  B-->>A: yo\n  A-)B: ok\n  A<<->>B: both',
    ],
    [
      "classDiagram",
      'classDiagram\n  class A["Animal"]\n  A <|-- B\n  A *-- C\n  A o-- D\n  class E {\n    <<interface>>\n    +run() List~int~\n  }',
    ],
    [
      "stateDiagram",
      'stateDiagram-v2\n  [*] --> S1\n  S1 --> S2 : "go"\n  state "Long" as S3\n  <<choice>>',
    ],
  ] as const) {
    assert.strictEqual(escapeLabelAngles(source, type), source);
  }
});

test("a flowchart with no bracket inside quotes does no rewriting work", () => {
  // Its arrows hold `>` and its quotes pair up, so only a pass that pairs the
  // quotes as it goes can tell that nothing needs escaping: none may replace,
  // split or join a string.
  const source =
    'flowchart LR\n  A["x"] --> B["y"]\n  B -->|"go"| C["z"]\n  C --> A';
  const replace = mock.method(String.prototype, "replace");
  const split = mock.method(String.prototype, "split");
  let drawn: string;
  try {
    drawn = escapeFlowchart(source);
  } finally {
    replace.mock.restore();
    split.mock.restore();
  }
  assert.strictEqual(drawn, source);
  assert.equal(replace.mock.callCount(), 0);
  assert.equal(split.mock.callCount(), 0);
});

test("syntax outside quotes is untouched while a quoted label beside it is fixed", () => {
  assert.equal(
    escapeLabelAngles(
      'classDiagram\n  A <|-- B : "n > 1"\n  A --> C',
      "classDiagram",
    ),
    'classDiagram\n  A <|-- B : "n #gt; 1"\n  A --> C',
  );
  assert.equal(
    escapeLabelAngles(
      'sequenceDiagram\n  A->>B: "x < y"\n  B-->>A: ok',
      "sequence",
    ),
    'sequenceDiagram\n  A->>B: "x #lt; y"\n  B-->>A: ok',
  );
  assert.equal(
    escapeLabelAngles(
      'stateDiagram-v2\n  S1 --> S2 : "a < b"\n  state "<m, n>" as S3',
      "stateDiagram",
    ),
    'stateDiagram-v2\n  S1 --> S2 : "a #lt; b"\n  state "#lt;m, n#gt;" as S3',
  );
});

test("the diagram types measured to draw the entity codes are fixed", () => {
  for (const [type, source, drawn] of [
    ["flowchart", 'graph TD\n  A["a<b"]', 'graph TD\n  A["a#lt;b"]'],
    [
      "flowchart-elk",
      'flowchart-elk TD\n  A["a>b"]',
      'flowchart-elk TD\n  A["a#gt;b"]',
    ],
    [
      "er",
      'erDiagram\n  A ||--o{ B : "k >= 1"',
      'erDiagram\n  A ||--o{ B : "k #gt;= 1"',
    ],
    [
      "mindmap",
      'mindmap\n  root["a<m, n>"]',
      'mindmap\n  root["a#lt;m, n#gt;"]',
    ],
    ["kanban", 'kanban\n  col["a<m, n>"]', 'kanban\n  col["a#lt;m, n#gt;"]'],
    ["block", 'block-beta\n  a["a<m, n>"]', 'block-beta\n  a["a#lt;m, n#gt;"]'],
    [
      "requirement",
      'requirementDiagram\n  requirement r {\n    text: "a<m, n>"\n  }',
      'requirementDiagram\n  requirement r {\n    text: "a#lt;m, n#gt;"\n  }',
    ],
    [
      "c4",
      'C4Context\n  Person(p, "a<m, n>")',
      'C4Context\n  Person(p, "a#lt;m, n#gt;")',
    ],
    [
      "pie",
      'pie title "a < b"\n  "c > d" : 40',
      'pie title "a #lt; b"\n  "c #gt; d" : 40',
    ],
    [
      "quadrantChart",
      'quadrantChart\n  x-axis "a < b" --> "c"',
      'quadrantChart\n  x-axis "a #lt; b" --> "c"',
    ],
    [
      "xychart",
      'xychart-beta\n  x-axis ["a<b", "c"]',
      'xychart-beta\n  x-axis ["a#lt;b", "c"]',
    ],
    ["journey", 'journey\n  title "a < b"', 'journey\n  title "a #lt; b"'],
    ["gantt", 'gantt\n  title "a < b"', 'gantt\n  title "a #lt; b"'],
  ] as const) {
    assert.strictEqual(escapeLabelAngles(source, type), drawn, type);
  }
});

test("a diagram type not measured, or that cannot parse the entity code, is left as written", () => {
  // Sankey reads a quoted CSV field as plain characters and fails on the code.
  for (const [type, source] of [
    ["sankey", 'sankey-beta\n"a<b",c,1'],
    ["radar", 'radar-beta\n  axis a["x<y"]'],
    ["not-a-type", 'flowchart LR\n  A["a<b"]'],
  ] as const) {
    assert.strictEqual(escapeLabelAngles(source, type), source, type);
  }
});

test("comment lines and directives are skipped", () => {
  const source = [
    '%%{init: {"theme": "dark", "note": "a<b"}}%%',
    "flowchart LR",
    '  %% "a<b" is a comment',
    '  A["ok"] --> B["c"] %% trailing "d>e"',
  ].join("\n");
  assert.strictEqual(escapeFlowchart(source), source);
});

test("front matter is skipped", () => {
  const source =
    '---\ntitle: "a<b > c"\nconfig:\n  theme: "dark"\n---\nflowchart LR\n  A["x"]';
  assert.strictEqual(escapeFlowchart(source), source);
  assert.equal(
    escapeFlowchart('---\ntitle: "a<b"\n---\nflowchart LR\n  A["c<d"]'),
    '---\ntitle: "a<b"\n---\nflowchart LR\n  A["c#lt;d"]',
  );
});

test("accessibility titles and descriptions are free text, not labels", () => {
  // A lone quote there must not pair with a later one, and a balanced pair
  // must not get entity codes in the description a screen reader speaks.
  const source = [
    "flowchart TD",
    '  accTitle: A 5" screen -> wide',
    '  accDescr: Sends "a -> b" and <c>',
    '  A["x<y"] --> B["z"]',
  ].join("\n");
  assert.equal(
    escapeFlowchart(source),
    source.replace('A["x<y"]', 'A["x#lt;y"]'),
  );
  const block = [
    "flowchart TD",
    "  accDescr {",
    '    The 5" screen -> wide',
    '    and "b > c"',
    "  }",
    '  A["x>y"] --> B["z"]',
  ].join("\n");
  assert.equal(
    escapeFlowchart(block),
    block.replace('A["x>y"]', 'A["x#gt;y"]'),
  );
});

test("a label broken over lines is one string, and the arrow after it is not", () => {
  // Mermaid reads a string to its closing quote, over lines. Pairing the
  // closing quote with the next label's opening one would escape the arrow.
  assert.equal(
    escapeFlowchart('flowchart LR\n  A["first\nk >= 1 <m, n>"] --> B["x"]'),
    'flowchart LR\n  A["first\nk #gt;= 1 #lt;m, n#gt;"] --> B["x"]',
  );
  assert.equal(
    escapeFlowchart('flowchart LR\n  A["`a\nb < c`"] --> B["x"]'),
    'flowchart LR\n  A["`a\nb #lt; c`"] --> B["x"]',
  );
});

test("escaping twice changes nothing more", () => {
  const once = escapeFlowchart(ENGRAM);
  assert.strictEqual(escapeFlowchart(once), once);
});

test("entities the author already wrote stay as they are", () => {
  const source = 'A["a &lt; b &amp; c &gt; d #lt; e"]';
  assert.strictEqual(escapeFlowchart(source), source);
});

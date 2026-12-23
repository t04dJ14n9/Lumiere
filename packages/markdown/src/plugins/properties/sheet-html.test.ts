import test from "node:test";
import assert from "node:assert/strict";
import { renderProperties } from "./sheet-html";

test("property sheet distinguishes editable scalars, list chips and JSON maps", () => {
  const html = renderProperties(
    '---\ncount: 3\nflag: true\ntags: ["#one/two", "bad tag"]\nlist: [false, null, "<script>"]\nobject: {child: "<b>"}\n---\n',
  );
  assert.match(html, /type="number" data-property-input="count"/);
  assert.match(html, /type="checkbox" data-property="flag"[^>]* checked/);
  assert.match(html, /data-tag="one\/two"/);
  assert.match(html, /<span>bad tag<\/span>/);
  assert.match(html, /data-property-list="list"/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /mod-unknown/);
  assert.match(html, /data-property-type="json"/);
  assert.match(html, /data-lucide="braces"/);
  assert.ok(html.includes("{\n  &quot;child&quot;: &quot;&lt;b&gt;&quot;\n}"));
  assert.doesNotMatch(html, /data-property-kind="yaml"/);
  assert.doesNotMatch(html, /<script>|<b>/);
});

test("generated and a sources list of maps are JSON", () => {
  const html = renderProperties(
    '---\ngenerated:\n  by: agent\n  at: "2026-10-15T00:00:00Z"\nsources:\n  - resource: ../raw/a.pdf\n    id: a1\nnote: hello\n---\n',
  );
  assert.match(html, /data-property-key="generated"[\s\S]*mod-unknown/);
  assert.doesNotMatch(html, /data-property-type="generated"/);
  const sources = html.slice(
    html.indexOf('data-property-row="sources"'),
    html.indexOf('data-property-row="note"'),
  );
  assert.match(sources, /data-property-type="json"/);
  assert.match(sources, /mod-unknown/);
  assert.match(sources, /title="JSON"/);
  assert.match(sources, /aria-label="Type of sources: JSON"/);
  assert.ok(
    sources.includes("\n    &quot;resource&quot;: &quot;../raw/a.pdf&quot;,"),
  );
  assert.doesNotMatch(
    html,
    /data-property-input="sources"|mod-scroll|data-property-kind="yaml"/,
  );
});

test("a list preview limit leaves both sources visible as pretty-printed JSON", () => {
  const html = renderProperties(
    "---\nsources:\n  - id: first\n  - id: last\n---\n",
    {},
    { listPreviewCount: 1 },
  );
  assert.ok(
    html.includes(`[
  {
    &quot;id&quot;: &quot;first&quot;
  },
  {
    &quot;id&quot;: &quot;last&quot;
  }
]`),
  );
});

test("a sources list of wikilinks is a List of internal-link pills showing the alias", () => {
  const html = renderProperties(
    '---\nsources:\n  - "[[wiki/resources/notes/Attention Is All You Need|Attention Is All You Need]]"\n  - "[[wiki/resources/notes/The-Illustrated-Transformer|The Illustrated Transformer]]"\n---\n',
  );
  assert.match(html, /data-property-row="sources"/);
  assert.match(html, /aria-label="Type of sources: List"/);
  assert.match(html, /data-property-type="multitext"/);
  assert.match(html, /data-property-list="sources"/);
  assert.doesNotMatch(html, /data-property-input="sources"|mod-unknown/);
  const links = [
    ...html.matchAll(
      /<a class="internal-link"[^>]* data-href="([^"]*)"[^>]*>([^<]*)<\/a>/g,
    ),
  ].map((match) => [match[1], match[2]]);
  assert.deepEqual(links, [
    [
      "wiki/resources/notes/Attention Is All You Need",
      "Attention Is All You Need",
    ],
    [
      "wiki/resources/notes/The-Illustrated-Transformer",
      "The Illustrated Transformer",
    ],
  ]);
  // The pill shows only the alias; the raw wikilink text stays in the remove label.
  assert.doesNotMatch(html, /multi-select-pill-content">[^<]*\[\[/);
});

test("colliding mapping keys keep both entries in a raw YAML draft", () => {
  const html = renderProperties(
    '---\ngenerated:\n  1: first\n  "1": second\n  by: old\n---\n',
  );
  assert.match(
    html,
    /data-property-kind="yaml">1: first\n&quot;1&quot;: second/,
  );
});

test("long property names retain their full identity, accessible label and tooltip", () => {
  const key = "decision_confidence_and_supporting_evidence";
  const html = renderProperties(`---\n${key}: high\n---\n`);
  for (const attribute of [
    "data-property-key",
    "data-property-name",
    "value",
    "title",
  ]) {
    assert.ok(html.includes(`${attribute}="${key}"`), attribute);
  }
  assert.ok(html.includes(`aria-label="Property name: ${key}"`));
});

test("a mismatched value stays visible in its own control under the type's icon and warning", () => {
  const source =
    "---\ndue: next week\ncount: many\nflag: yes please\nsize: 5\nempty:\n---\n";
  const types = {
    due: "date",
    count: "number",
    flag: "checkbox",
    size: "text",
    empty: "list",
  } as const;
  const normal = renderProperties(source, types);
  for (const [key, text] of [
    ["due", "next week"],
    ["count", "many"],
    ["flag", "yes please"],
  ]) {
    assert.match(
      normal,
      new RegExp(
        `data-property-input="${key}" data-property-kind="text">${text}<`,
      ),
    );
  }
  assert.match(normal, /type="number" data-property-input="size"/);
  assert.match(normal, /data-lucide="calendar"/);
  assert.match(normal, /Type mismatch, expected Date/);
  assert.match(normal, /Type mismatch, expected Text/);
  assert.match(normal, /data-property-list="empty"/);
  assert.doesNotMatch(normal, /data-property-convert/);

  const switched = renderProperties(source, types, {
    showsAssigned: (key) => key === "due" || key === "flag",
  });
  assert.match(switched, /type="date" data-property-input="due"[^>]* value=""/);
  assert.match(switched, /type="checkbox" data-property="flag"/);
  assert.doesNotMatch(switched, /data-property="flag"[^>]* checked/);
  assert.match(switched, /Type mismatch, expected Date/);
  assert.match(switched, /data-property-kind="text">many</);
});

test("a tags or aliases value of another kind keeps that kind's control", () => {
  const html = renderProperties("---\ntags: 5\naliases: true\n---\n");
  assert.match(html, /type="number" data-property-input="tags"/);
  assert.match(html, /type="checkbox" data-property="aliases"[^>]* checked/);
  assert.match(html, /Type mismatch, expected Tags/);
});

test("property rendering bounds recursive aliases and leaves absent frontmatter alone", () => {
  assert.equal(renderProperties("# note"), "");
  const recursive = renderProperties(
    "---\nloop: &loop { child: *loop }\n---\n",
  );
  assert.match(
    recursive,
    /data-property-kind="yaml">&amp;loop { child: \*loop }/,
  );
  assert.doesNotMatch(
    recursive,
    /class="property-chip"|class="property-object"/,
  );
  const empty = renderProperties("---\nvalue: null\n---\n");
  assert.match(empty, /data-placeholder="Empty"/);
});

test("a custom renderer still replaces a non-sources property and keeps a YAML draft", () => {
  const html = renderProperties(
    "---\ncitations: []\n---\n",
    {},
    {
      renderValue: (key) =>
        key === "citations"
          ? '<div class="source-rows" data-sources></div>'
          : undefined,
    },
  );
  assert.match(html, /data-sources/);
  assert.match(html, /data-property-type="multitext"/);
  assert.match(html, /data-property-edit/);
  assert.match(html, /<textarea hidden[^>]*data-property-kind="yaml"/);
  assert.doesNotMatch(html, /data-property-list="citations"/);
});

test("custom rows keep their UI and offer the original alias as YAML", () => {
  const html = renderProperties(
    "---\nreference: &r {resource: ../raw/a.pdf, id: a1}\ncitations: [*r]\n---\n",
    {},
    {
      renderValue: (key) =>
        key === "citations"
          ? '<div class="source-rows"><button data-source-open>Open source</button></div>'
          : undefined,
    },
  );
  assert.match(
    html,
    /class="property-complex" data-property-display><div class="source-rows">[\s\S]*data-source-open/,
  );
  assert.match(html, /data-property-kind="yaml">\[\*r\]<\/textarea>/);
  assert.doesNotMatch(html, /data-property-list="citations"/);
});

test("tagged YAML sets retain their tag in the editor", () => {
  const html = renderProperties("---\nvalue: !!set {a: null, b: null}\n---\n");
  assert.match(
    html,
    /data-property-input="value"[^>]*data-property-kind="yaml">!!set/,
  );
});

test("top-level !!timestamp date scalars render editable Date controls", () => {
  const html = renderProperties(
    "---\ncreated: !!timestamp 2026-10-15\nupdated: !!timestamp 2026-10-15T14:30:00\n---\n",
  );
  assert.match(
    html,
    /type="date"[^>]*data-property-input="created"[^>]*value="2026-10-15"|data-property-input="created"[^>]*type="date"[^>]*value="2026-10-15"/,
  );
  assert.match(
    html,
    /type="datetime-local"[^>]*data-property-input="updated"[^>]*value="2026-10-15T14:30"|data-property-input="updated"[^>]*type="datetime-local"[^>]*value="2026-10-15T14:30"/,
  );
  assert.doesNotMatch(html, /data-property-key="created"[\s\S]*Source mode/);
  assert.doesNotMatch(html, /data-property-key="updated"[\s\S]*Source mode/);
});

test("!!timestamp with +08:00 or Z keeps wall-clock in datetime-local value", () => {
  const html = renderProperties(
    "---\nlocal: !!timestamp 2026-10-15T14:30:00+08:00\nutc: !!timestamp 2026-10-15T14:30:00Z\n---\n",
  );
  assert.match(
    html,
    /data-property-input="local"[^>]*value="2026-10-15T14:30"|value="2026-10-15T14:30"[^>]*data-property-input="local"/,
  );
  assert.match(
    html,
    /data-property-input="utc"[^>]*value="2026-10-15T14:30"|value="2026-10-15T14:30"[^>]*data-property-input="utc"/,
  );
  assert.doesNotMatch(html, /value="2026-10-15T06:30"/);
});

test("maps with nested !!timestamp do not fall back to Source mode when Date is settable", () => {
  const html = renderProperties(
    "---\ngenerated: {at: !!timestamp 2026-10-15, by: old}\n---\n",
  );
  // Nested timestamps may become draftable once Date scalars are settable;
  // they must not fall back to the Source-mode dead-end for the whole map.
  assert.doesNotMatch(html, /data-property-key="generated"[\s\S]*Source mode/);
});

for (const value of ["!!pairs [a: 1]", "!!map {a: 1}", ".inf", "[.inf]"]) {
  test(`unsupported ${value} shows raw YAML without misleading chips`, () => {
    const html = renderProperties(`---\nvalue: ${value}\n---\n`);
    assert.ok(html.includes(`data-property-kind="yaml">${value}</textarea>`));
    assert.doesNotMatch(html, /class="property-chip"|class="property-object"/);
  });
}

test("type grip is a button distinct from value data-property-type", () => {
  const html = renderProperties("---\na: 1\nb: 2\n---\n");
  assert.match(html, /<button type="button"[^>]*data-property-type/);
  assert.match(
    html,
    /class="metadata-property-value"[^>]*data-property-type="number"/,
  );
  // Order/selection drag and multi-select must target button[data-property-type]
  // only — the value wrapper also carries data-property-type for Obsidian CSS.
});

test("nested maps do not show Type mismatch expected Text (Obsidian unknown, not text)", () => {
  const html = renderProperties(
    `---
generated:
  by: agent
  at: "2026-10-15T00:00:00Z"
decision_confirmation:
  by: human
  scope: cluster
---
`,
  );
  const generated =
    /data-property-key="generated"[\s\S]*?(?=<div class="property-row|$)/.exec(
      html,
    )?.[0];
  assert.ok(generated);
  // Warning node stays in the DOM for type flips; nested maps keep it hidden
  // (Obsidian uses unknown — not a visible Text mismatch flair).
  assert.match(generated!, /metadata-property-warning-icon" hidden/);
  assert.doesNotMatch(generated!, /metadata-property-warning-icon"(?! hidden)/);
  const decision =
    /data-property-key="decision_confirmation"[\s\S]*?(?=<div class="property-row|$)/.exec(
      html,
    )?.[0];
  assert.ok(decision);
  assert.match(decision!, /metadata-property-warning-icon" hidden/);
});

test("a list shows every item by default, as in Obsidian", () => {
  const html = renderProperties("---\ntags: [a, b, c, d, e]\n---\n");
  assert.equal(html.match(/data-property-chip="/g)?.length, 5);
  assert.doesNotMatch(
    html,
    /Showing|data-property-chip-extra|\bhidden data-property-chip/,
  );
});

test("listPreviewCount, when set, shows the top items with a disclosure", () => {
  const html = renderProperties(
    "---\ntags: [a, b, c, d, e]\n---\n",
    {},
    { listPreviewCount: 3 },
  );
  assert.match(html, /Showing 3 of 5/);
  assert.match(html, /data-property-chip-extra/);
  const all = renderProperties(
    "---\ntags: [a, b, c, d, e]\n---\n",
    {},
    { listPreviewCount: 3, expandedLists: new Set(["tags"]) },
  );
  assert.doesNotMatch(all, /Showing 3 of 5|data-property-chip-extra/);
});

test("decision_confirmation stays JSON", () => {
  const html = renderProperties(
    "---\ndecision_confirmation: {by: human:x, at: '2026-01-01T00:00:00Z', scope: cluster}\n---\n",
  );
  assert.match(
    html,
    /data-property-key="decision_confirmation"[\s\S]*mod-unknown/,
  );
  assert.doesNotMatch(html, /data-property-kind="yaml"/);
});

test("verified map and list are JSON", () => {
  for (const yaml of [
    "verified: {by: human:a, at: '2026-01-01T00:00:00Z'}",
    "verified:\n  - {by: human:a}\n  - {by: human:b}",
  ]) {
    const html = renderProperties(`---\n${yaml}\n---\n`);
    assert.match(html, /data-property-key="verified"[\s\S]*mod-unknown/);
    assert.doesNotMatch(html, /data-property-kind="yaml"/);
  }
});

test("sheet heading and add control use Obsidian class aliases and lucide-plus", () => {
  const html = renderProperties("---\nfield: value\n---\n");
  assert.match(html, /class="metadata-properties-title"/);
  assert.match(
    html,
    /class="metadata-collapse-indicator collapse-indicator collapse-icon"/,
  );
  assert.match(
    html,
    /class="metadata-add-button text-icon-button"[^>]*data-property-add/,
  );
  assert.match(html, /data-lucide="plus"/);
  assert.doesNotMatch(html, /＋/);
});

test("only a standalone safe link gets link controls in a text field or list", () => {
  for (const raw of [
    "[draft] (local.md)",
    "before [doc](a.md)",
    "[doc](a.md) after",
    "[one](a.md) [two](b.md)",
    "[doc](unclosed",
    "[doc](bad path)",
    "![preview](remote.png)",
    '<a href="https://example.org">raw HTML</a>',
    "[doc](javascript:alert(1))",
    "[doc](command:some.command)",
    "[doc](data:image/png;base64,aaa)",
  ]) {
    const value = JSON.stringify(raw);
    const html = renderProperties(
      `---\ntext: ${value}\nitems: [${value}]\n---`,
    );
    assert.doesNotMatch(
      html,
      /class="metadata-link"|data-property-edit|<a\b|<img\b/,
      raw,
    );
  }
});

test("the sheet asks about a switched row while its value fits, so the switch can end", () => {
  const asked: string[] = [];
  renderProperties(
    "---\ndue: 2026-01-02\n---\n",
    { due: "date" },
    {
      showsAssigned: (key) => {
        asked.push(key);
        return false;
      },
    },
  );
  assert.deepEqual(asked, ["due"]);
});

test("a list with a Text type mismatch keeps its warning and list control", () => {
  const html = renderProperties('---\nlink: ["[PDF](./paper.pdf)"]\n---', {
    link: "text",
  });
  assert.match(html, /metadata-property-warning-icon" role=/);
  assert.match(html, /data-property-list="link"/);
});

test("HTML in Markdown link labels is escaped even before sheet sanitization", () => {
  const html = renderProperties(
    `---\nlink: '[<img src=x onerror=alert(1)>](docs/a.md)'\n---`,
  );
  assert.match(html, /class="metadata-link"/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;<\/a>/);
  assert.doesNotMatch(html, /<img\b/);
});

test("tags and aliases retain their own pill text for Markdown link syntax", () => {
  const html = renderProperties(
    `---\ntags: ['#[label](url)']\naliases: ['[label](url)']\n---`,
  );
  assert.doesNotMatch(html, /class="metadata-link"/);
});

test("a bare web address or email is a link in text and list values, as in Obsidian", () => {
  for (const [value, href] of [
    ["https://example.com/a?b=1&c=2", "https://example.com/a?b=1&amp;c=2"],
    ["HTTP://例子.cn/路径", "HTTP://%E4%BE%8B%E5%AD%90.cn/%E8%B7%AF%E5%BE%84"],
    ["mailto:a@b.co", "mailto:a@b.co"],
    ["first.last+tag@mail.example.co", "mailto:first.last+tag@mail.example.co"],
  ] as const) {
    for (const yaml of [`v: ${value}`, `v:\r\n  - ${value}`]) {
      const html = renderProperties(`---\r\n${yaml}\r\n---\r\n`);
      assert.ok(html.includes(`<a href="${href}"`), value);
      assert.ok(html.includes("md-link md-link-external"), value);
      assert.ok(html.includes(`>${value.replace("&", "&amp;")}</a>`), value);
    }
  }
  for (const yaml of [
    "v: see https://example.com",
    "v: https://",
    "v: example.com",
    "v: a@b",
    "v: javascript:alert(1)",
    "v: 'TODO:later'",
    "tags: [a@b.co]",
    "aliases: ['https://example.com']",
  ]) {
    assert.doesNotMatch(renderProperties(`---\n${yaml}\n---\n`), /<a /, yaml);
  }
});

test("a checkbox with no value is marked indeterminate, unlike false", () => {
  const box = (yaml: string) =>
    /<input type="checkbox"[^>]*>/.exec(
      renderProperties(`---\n${yaml}\n---\n`, { done: "checkbox" }),
    )![0];
  for (const yaml of ["done:", "done: null", "done: ~"]) {
    assert.match(box(yaml), /data-indeterminate="true"/, yaml);
  }
  for (const yaml of ["done: false", "done: true"]) {
    assert.doesNotMatch(box(yaml), /data-indeterminate/, yaml);
  }
});

test("only a whole email address is a mail link", () => {
  for (const [address, href] of [
    ["ann@example.com", "mailto:ann@example.com"],
    [
      "Ann.Lee+notes@mail.example.co.uk",
      "mailto:Ann.Lee+notes@mail.example.co.uk",
    ],
    ["josé@example.org", "mailto:jos%C3%A9@example.org"],
    ["a?b#c%41/d@example.com", "mailto:a%3Fb%23c%2541%2Fd@example.com"],
  ] as const) {
    const html = renderProperties(`---\nv: "${address}"\n---\n`);
    assert.ok(html.includes(`<a href="${href}"`), address);
    assert.ok(html.includes(`>${address}</a>`), address);
  }
  for (const value of [
    "ann@localhost",
    "ann@example.c",
    "ann@example.c0m",
    "ann@@example.com",
    "@example.com",
    "ann..lee@example.com",
    "ann@example..com",
    "ann @example.com",
    " ann@example.com",
    "write to ann@example.com",
    "ann@example.com, bob@example.com",
    "<ann@example.com>",
  ]) {
    const html = renderProperties(`---\nv: "${value}"\n---\n`);
    assert.doesNotMatch(html, /<a /, value);
  }
});

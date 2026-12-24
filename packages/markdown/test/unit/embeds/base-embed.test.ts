import test from "node:test";
import assert from "node:assert/strict";
import { renderBaseEmbed } from "../../../src/plugins/embeds/base-embed";
import {
  resourceKind,
  NoteResources,
} from "../../../src/plugins/resources/note-resources";
import { embedEstimatedHeight } from "../../../src/plugins/embeds/estimated-height";
import { linkParts } from "../../../src/shared/link-policy";
import type { Resource } from "../../../src/plugins/resources/api";
import type { BaseNoteEntry } from "../../../src/markdown/bases";

class FakeElement {
  textContent = "";
  className = "";
  href = "";
  type = "";
  checked = false;
  disabled = false;
  colSpan = 1;
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  src = "";
  alt = "";
  children: FakeElement[] = [];
  private readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, Array<(ev: unknown) => void>>();

  readonly classList = {
    add: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) {
        set.add(name);
      }
      this.className = [...set].join(" ");
    },
    contains: (name: string) =>
      this.className.split(/\s+/).filter(Boolean).includes(name),
  };

  constructor(
    readonly tagName: string,
    readonly ownerDocument: FakeDoc,
  ) {}

  replaceChildren(...nodes: FakeElement[]): void {
    this.children = [...nodes];
  }

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  /** Events sent to the element, as `click` then runs them. */
  readonly sent: { ctrlKey?: boolean }[] = [];

  dispatchEvent(event: { ctrlKey?: boolean }): void {
    this.sent.push(event);
    this.click({ ctrlKey: event.ctrlKey ?? false });
  }

  /** Itself, when it is a link or a control: enough for the card's click. */
  closest(_selector: string): FakeElement | null {
    return ["a", "button", "input"].includes(this.tagName) ? this : null;
  }

  contains(node: unknown): boolean {
    return this.findAll((el) => el === node).length > 0;
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  addEventListener(type: string, handler: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(handler);
    this.listeners.set(type, list);
  }

  /** Clicks, and says whether the click went on to the editor around it. */
  click(
    keys: { ctrlKey?: boolean; metaKey?: boolean; target?: FakeElement } = {},
  ): boolean {
    let reachesEditor = true;
    for (const handler of this.listeners.get("click") ?? []) {
      handler({
        target: this,
        ...keys,
        preventDefault() {},
        stopPropagation() {
          reachesEditor = false;
        },
      });
    }
    return reachesEditor;
  }

  findAll(predicate: (el: FakeElement) => boolean): FakeElement[] {
    const out: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      if (predicate(node)) {
        out.push(node);
      }
      for (const child of node.children) {
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  findFirst(predicate: (el: FakeElement) => boolean): FakeElement | undefined {
    return this.findAll(predicate)[0];
  }
}

class FakeDoc {
  /** Where a text selection is, if there is one. */
  selected?: FakeElement;

  readonly defaultView = {
    MouseEvent: class {
      readonly ctrlKey: boolean | undefined;
      constructor(_type: string, init: { ctrlKey?: boolean }) {
        this.ctrlKey = init.ctrlKey;
      }
    },
  };

  getSelection() {
    return {
      isCollapsed: this.selected === undefined,
      anchorNode: this.selected,
    };
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag.toLowerCase(), this);
  }
}

const ENTRIES: BaseNoteEntry[] = [
  {
    path: "Tasks/Task A.md",
    basename: "Task A",
    extension: "md",
    mtime: 1700000000000,
    ctime: 1700000000000,
    size: 200,
    frontmatter: { status: "done", estimate: 3, done: true },
    tags: ["#project"],
    links: [],
    embeds: [],
    backlinks: [],
  },
  {
    path: "Tasks/Task B.md",
    basename: "Task B",
    extension: "md",
    mtime: 1700000005000,
    ctime: 1700000005000,
    size: 250,
    frontmatter: { status: "active", estimate: 8, done: false },
    tags: ["#project"],
    links: [],
    embeds: [],
    backlinks: [],
  },
];

const BASE_YAML = `
filters: file.hasTag("project")
properties:
  status:
    displayName: Status
  estimate:
    displayName: Estimate
views:
  - type: table
    name: All Tasks
    order:
      - file.name
      - status
      - estimate
      - done
    sort:
      - property: file.name
        direction: ASC
    summaries:
      estimate: Sum
  - type: cards
    name: Active Cards
    filters: 'status == "active"'
    order:
      - file.name
      - status
  - type: list
    name: Done List
    filters: 'status == "done"'
    order:
      - file.name
      - status
`;

function makeBaseResource(text = BASE_YAML): Resource {
  return {
    kind: "base",
    source: "vscode-remote://host/vault/MyBase.base",
    url: "https://webview/MyBase.base",
    text,
    entries: ENTRIES,
  };
}

test("classifies .base files as base resources and reserves estimated height", () => {
  assert.equal(resourceKind("MyBase.base"), "base");
  assert.equal(resourceKind("folder/Projects.BASE"), "base");
  // A vault path's `#` is part of its name, so it keeps its kind.
  assert.equal(resourceKind("img/Shot #2.png"), "image");
  assert.ok(embedEstimatedHeight("![[MyBase.base]]") > 200);
  assert.ok(embedEstimatedHeight("![[MyBase.base#Active Cards]]") > 200);
});

test("renders default first view for ![[MyBase.base]] with clickable note links and sorting", () => {
  const doc = new FakeDoc();
  const host = doc.createElement("span");
  const opened: Array<{ target: string; wiki: boolean }> = [];
  renderBaseEmbed(host as unknown as HTMLElement, {
    target: "MyBase.base",
    wiki: true,
    resource: makeBaseResource(),
    open: (target, wiki) => opened.push({ target, wiki }),
  });

  assert.equal(host.classList.contains("bases-embed"), true);
  const viewEl = host.findFirst((el) => el.classList.contains("bases-view"));
  assert.equal(viewEl?.dataset.viewType, "table");
  assert.equal(viewEl?.dataset.viewName, "All Tasks");

  const rows = host.findAll(
    (el) => el.classList.contains("bases-tr") && Boolean(el.dataset.path),
  );
  assert.deepEqual(
    rows.map((r) => r.dataset.path),
    ["Tasks/Task A.md", "Tasks/Task B.md"],
  );

  const firstLink = rows[0]!.findFirst((el) =>
    el.classList.contains("internal-link"),
  );
  assert.equal(firstLink?.textContent, "Task A");
  firstLink?.click();
  assert.deepEqual(opened, [{ target: "Tasks/Task A.md", wiki: true }]);

  const summaryVal = host.findFirst((el) =>
    el.classList.contains("bases-summary-value"),
  );
  assert.equal(summaryVal?.textContent, "11");

  const nameHeader = host.findFirst(
    (el) =>
      el.classList.contains("bases-table-header") &&
      el.dataset.property === "file.name",
  );
  nameHeader?.click();
  const sortedRows = host.findAll(
    (el) => el.classList.contains("bases-tr") && Boolean(el.dataset.path),
  );
  assert.deepEqual(
    sortedRows.map((r) => r.dataset.path),
    ["Tasks/Task B.md", "Tasks/Task A.md"],
  );
});

test("renders named view when ![[MyBase.base#View Name]] is given and allows switching views", () => {
  const doc = new FakeDoc();
  const host = doc.createElement("span");
  renderBaseEmbed(host as unknown as HTMLElement, {
    target: "MyBase.base#Active Cards",
    wiki: true,
    resource: makeBaseResource(),
    open: () => {},
  });

  const viewEl = host.findFirst((el) => el.classList.contains("bases-view"));
  assert.equal(viewEl?.dataset.viewType, "cards");
  assert.equal(viewEl?.dataset.viewName, "Active Cards");

  const cards = host.findAll((el) => el.classList.contains("bases-cards-item"));
  assert.equal(cards.length, 1);
  assert.equal(cards[0]!.dataset.path, "Tasks/Task B.md");

  const listTab = host.findFirst(
    (el) =>
      el.classList.contains("bases-view-tab") &&
      el.dataset.viewName === "Done List",
  );
  listTab?.click();

  const switchedView = host.findFirst((el) =>
    el.classList.contains("bases-view"),
  );
  assert.equal(switchedView?.dataset.viewType, "list");
  const items = host.findAll((el) => el.classList.contains("bases-list-item"));
  assert.equal(items.length, 1);
  assert.equal(items[0]!.dataset.path, "Tasks/Task A.md");
});

test("shows an error when a requested #View Name does not exist", () => {
  const doc = new FakeDoc();
  const host = doc.createElement("span");
  renderBaseEmbed(host as unknown as HTMLElement, {
    target: "MyBase.base#Missing View",
    wiki: true,
    resource: makeBaseResource(),
    open: () => {},
  });
  const errEl = host.findFirst((el) => el.classList.contains("bases-error"));
  assert.ok(errEl?.textContent.includes('View "Missing View" not found'));
});

test("loads .base text and vault note entries via NoteResources", async () => {
  const resources = new NoteResources({
    source: "vscode-remote://host/vault/Home.md",
    vault: {
      root: "vscode-remote://host/vault",
      resolveLink: () => ({
        path: "MyBase.base",
        basename: "MyBase",
        extension: "base",
        mtime: 100,
        ctime: 100,
        size: 50,
        uri: "vscode-remote://host/vault/MyBase.base",
      }),
      files: () => [
        {
          path: "Home.md",
          basename: "Home",
          extension: "md",
          mtime: 100,
          ctime: 100,
          size: 40,
          uri: "vscode-remote://host/vault/Home.md",
        },
      ],
      metadata: () => ({
        frontmatter: { status: "done", tags: ["project"] },
        tags: [],
        links: [],
        embeds: [],
        frontmatterLinks: [],
        headings: [],
        blocks: [],
        footnotes: [],
        footnoteRefs: [],
      }),
      backlinks: () => [],
    } as never,
    host: {
      workspace: {
        stat: async () => ({ mtime: 100, size: 50, symbolicLink: false }),
      } as never,
      hostDocuments: {
        open: async () => ({ getText: () => BASE_YAML }),
      } as never,
    },
    resourceUrl: (uri) => uri,
  });

  const loaded = await resources.load("MyBase.base", undefined, "wikilink");
  assert.equal(loaded.kind, "base");
  assert.equal(loaded.text, BASE_YAML);
  assert.equal(loaded.entries?.length, 1);
  assert.deepEqual(loaded.entries?.[0]?.tags, ["#project"]);
  assert.equal(loaded.thisEntry?.path, "Home.md");
});

test("a long view draws its rows in pages, saying how many there are", () => {
  const host = new FakeDoc().createElement("span");
  const entries = Array.from({ length: 1200 }, (_, index) => ({
    ...ENTRIES[0]!,
    path: `Tasks/Task ${index}.md`,
    basename: `Task ${index}`,
  }));
  renderBaseEmbed(host as unknown as HTMLElement, {
    target: "MyBase.base",
    wiki: true,
    resource: { ...makeBaseResource(), entries },
    open: () => {},
  });
  const drawn = () =>
    host.findAll(
      (el) => el.classList.contains("bases-tr") && Boolean(el.dataset.path),
    ).length;
  const text = (name: string) =>
    host.findFirst((el) => el.classList.contains(name))?.textContent;

  assert.equal(drawn(), 500);
  assert.equal(text("bases-toolbar-results-menu"), "1200 results");
  assert.equal(text("bases-more-count"), "500 of 1200 rows shown");
  // Summaries cover every row, drawn or not.
  assert.equal(text("bases-summary-value"), "3600");

  const more = () =>
    host.findFirst((el) => el.classList.contains("bases-more-button"));
  more()!.click();
  assert.equal(drawn(), 1000);
  more()!.click();
  assert.equal(drawn(), 1200);
  assert.equal(more(), undefined);
});

test("a Mod-click on a row's link is left to the editor, which opens it in a new tab", () => {
  const host = new FakeDoc().createElement("span");
  const opened: string[] = [];
  renderBaseEmbed(host as unknown as HTMLElement, {
    target: "MyBase.base",
    wiki: true,
    resource: makeBaseResource(),
    open: (target) => opened.push(target),
  });
  const link = host.findFirst((el) => el.classList.contains("internal-link"))!;
  assert.equal(link.click({ ctrlKey: true }), true);
  assert.equal(link.click({ metaKey: true }), true);
  assert.deepEqual(opened, []);
  assert.equal(link.click(), false);
  assert.deepEqual(opened, ["Tasks/Task A.md"]);
});

/** The covers of a cards view over notes with these `cover` properties. */
async function coversOf(values: unknown[]) {
  const host = new FakeDoc().createElement("span");
  const asked: string[] = [];
  renderBaseEmbed(host as unknown as HTMLElement, {
    wiki: true,
    resource: {
      ...makeBaseResource(
        "views:\n  - type: cards\n    name: C\n    image: note.cover\n    imageFit: contain\n    imageAspectRatio: 1.5\n",
      ),
      entries: values.map((cover, at) => ({
        ...ENTRIES[0]!,
        path: `Books/${at}.md`,
        basename: String(at),
        frontmatter: { cover },
      })),
    },
    open: () => {},
    // Trusted, so a web picture may be fetched.
    host: { render: { trusted: true }, measure() {} },
    picture: async (target, note) => {
      asked.push(`${target} from ${note}`);
      return target === "notes" ? undefined : `webview:${target}`;
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const covers = host.findAll((el) =>
    el.classList.contains("bases-cards-cover"),
  );
  return { covers, asked };
}

test("cards show the cover their image property names, found from the row's note", async () => {
  const { covers, asked } = await coversOf([
    "[[cover.jpg]]",
    "https://example.com/b.png",
    "img/c.png",
    "[[notes]]",
    undefined,
  ]);
  assert.deepEqual(
    covers.map((cover) => cover.children[0]?.src),
    [
      "webview:cover.jpg",
      "https://example.com/b.png",
      "webview:img/c.png",
      undefined,
      undefined,
    ],
  );
  assert.deepEqual(asked, [
    "cover.jpg from Books/0.md",
    "img/c.png from Books/2.md",
    "notes from Books/3.md",
  ]);
  assert.equal(covers[0]!.style.aspectRatio, "1 / 1.5");
  assert.equal(covers[0]!.children[0]!.style.objectFit, "contain");
});

test("a list's first item is its cover, and a colour fills the cover's box", async () => {
  const { covers, asked } = await coversOf([
    ["[[a.png]]", "[[b.png]]"],
    [["c.png"]],
    [],
    "#1a2B3c",
    ["#000000"],
  ]);
  assert.deepEqual(
    covers.map((cover) => cover.children[0]?.src),
    ["webview:a.png", "webview:c.png", undefined, undefined, undefined],
  );
  assert.deepEqual(
    covers.map((cover) => cover.style.backgroundColor),
    [undefined, undefined, undefined, "#1a2B3c", "#000000"],
  );
  assert.equal(asked.length, 2);
});

test("a click anywhere on a card opens its file, as its title link does", () => {
  const host = new FakeDoc().createElement("span");
  const opened: string[] = [];
  renderBaseEmbed(host as unknown as HTMLElement, {
    wiki: true,
    resource: makeBaseResource(
      "views:\n  - type: cards\n    name: C\n    image: note.cover\n",
    ),
    open: (target) => opened.push(target),
  });
  const card = host.findFirst((el) => el.className === "bases-cards-item")!;
  const link = card.findFirst((el) => el.classList.contains("internal-link"))!;
  const cover = card.findFirst((el) => el.className === "bases-cards-cover")!;
  card.click({ target: cover });
  assert.deepEqual(opened, ["Tasks/Task A.md"]);
  // A Mod-click reaches the title link with its keys, for the editor to follow.
  card.click({ target: cover, ctrlKey: true });
  assert.deepEqual(
    link.sent.map((event) => event.ctrlKey),
    [undefined, true],
  );
  assert.deepEqual(opened, ["Tasks/Task A.md"]);
  // A click on a link or a control is that one's, and one that ends a
  // selection only selects.
  card.click({ target: link });
  card.ownerDocument.selected = cover;
  card.click({ target: cover });
  assert.deepEqual(opened, ["Tasks/Task A.md"]);
});

test("a row whose file name holds # opens that file, not a heading", () => {
  const host = new FakeDoc().createElement("span");
  const opened: [string, boolean][] = [];
  const path = "附件 📎/C# (1).md";
  renderBaseEmbed(host as unknown as HTMLElement, {
    wiki: true,
    resource: {
      ...makeBaseResource("views:\n  - type: table\n    name: T\n"),
      entries: [{ ...ENTRIES[0]!, path, basename: "C# (1)" }],
    },
    open: (target, wiki) => opened.push([target, wiki]),
  });
  const link = host.findFirst((el) => el.classList.contains("internal-link"))!;
  link.click();
  const [target, wiki] = opened[0]!;
  assert.equal(wiki, false);
  assert.equal(link.dataset.wiki, "false");
  assert.deepEqual(linkParts(target, wiki), { path: `/${path}`, fragment: "" });
});

test("a file whose name holds # or | is linked and shown as that file", async () => {
  for (const path of ["img/Shot #2.png", "img/A|B.png"]) {
    const host = new FakeDoc().createElement("span");
    const opened: [string, boolean][] = [];
    const asked: string[] = [];
    renderBaseEmbed(host as unknown as HTMLElement, {
      wiki: true,
      resource: {
        ...makeBaseResource(
          "views:\n  - type: cards\n    name: C\n    image: file.path\n",
        ),
        entries: [{ ...ENTRIES[0]!, path, basename: "x", extension: "png" }],
      },
      open: (target, wiki) => opened.push([target, wiki]),
      picture: async (target) => {
        asked.push(target);
        return undefined;
      },
    });
    host.findFirst((el) => el.classList.contains("internal-link"))!.click();
    // The cover is the file's vault path, resolved by the host as it is.
    assert.deepEqual(asked, [path]);
    for (const [target, wiki] of opened) {
      assert.equal(wiki, false, target);
      assert.deepEqual(linkParts(target, wiki), {
        path: `/${path}`,
        fragment: "",
      });
    }
    assert.equal(opened.length, 1, path);
  }
});

test("a vault file with a colon in its name is a picture, not an address", async () => {
  const path = "img/shot 10:00.png";
  const host = new FakeDoc().createElement("span");
  const asked: string[] = [];
  renderBaseEmbed(host as unknown as HTMLElement, {
    wiki: true,
    resource: {
      ...makeBaseResource(
        [
          "formulas:",
          "  image: image(file)",
          "  linked: image(link(file.path))",
          "views:",
          ...["file.file", "formula.image", "formula.linked", "note.cover"].map(
            (by) => `  - type: cards\n    name: ${by}\n    image: ${by}`,
          ),
        ].join("\n"),
      ),
      entries: [
        {
          ...ENTRIES[0]!,
          path,
          basename: "shot 10:00",
          extension: "png",
          frontmatter: { cover: `[[${path}]]` },
        },
      ],
    },
    open() {},
    picture: async (target) => {
      asked.push(target);
      return `webview:${target}`;
    },
  });
  for (const view of ["file.file", "formula.image", "formula.linked"]) {
    const tab = host.findFirst((el) => el.textContent === view);
    tab?.click();
  }
  await new Promise((done) => setTimeout(done, 0));
  assert.deepEqual(asked, [path, path, path, path]);
});

test("only a picture's name is asked for", async () => {
  const host = new FakeDoc().createElement("span");
  const asked: string[] = [];
  renderBaseEmbed(host as unknown as HTMLElement, {
    wiki: true,
    resource: makeBaseResource(
      [
        "formulas:",
        "  note: image(file)",
        '  words: image("Some words")',
        '  part: image("img/a.PNG#x")',
        "views:",
        "  - type: table",
        "    name: T",
        "    order: [formula.note, formula.words, formula.part]",
      ].join("\n"),
    ),
    open() {},
    picture: async (target) => {
      asked.push(target);
      return undefined;
    },
  });
  await new Promise((done) => setTimeout(done, 0));
  assert.deepEqual(asked, ["img/a.PNG#x", "img/a.PNG#x"]);
});

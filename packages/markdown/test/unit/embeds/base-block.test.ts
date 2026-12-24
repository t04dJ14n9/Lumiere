import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import type { FileScope } from "../../../src/markdown/bases/file-scope";
import { isBaseFence } from "../../../src/plugins/embeds/base-block";
import {
  leadingTabsAsSpaces,
  mountBaseBlock,
  mountBaseEmbed,
} from "../../../src/plugins/embeds/base-mount";
import { RENDER_PENDING_ATTRIBUTE } from "../../../src/plugins/render/api";
import type { Resources } from "../../../src/plugins/resources/api";
import { decodeFiles } from "../../../src/plugins/resources/base-file-columns";
import { NoteResources } from "../../../src/plugins/resources/note-resources";
import { PageBaseSnapshot } from "../../../src/plugins/resources/page-base-snapshot";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import { staticInputs } from "../../support/static-inputs";
import { type DomWindow, withDomAsync } from "../../support/jsdom-globals";

const root = "file:///vault";

/** Obsidian's backlinks pane as a base, the example its Bases syntax page gives. */
const BACKLINKS = `filters:
  and:
    - file.hasLink(this.file)
views:
  - type: table
    name: Backlinks
    order:
      - file.name
`;

function noteResources(notes: Record<string, string>): NoteResources {
  const vault = new MemoryVaultIndex({
    root,
    folderNote: "",
    linkFormat: "shortest",
  });
  vault.replaceFiles(
    Object.keys(notes).map((path) => ({
      uri: `${root}/${path}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  for (const [path, text] of Object.entries(notes)) {
    vault.setMetadata(path, metadata(text));
  }
  return new NoteResources({
    source: `${root}/Home.md`,
    vault,
    host: {} as never,
    resourceUrl: (uri) => uri,
  });
}

/** The page's `resources.bases` and `baseFiles`, as the RPC would answer. */
function pageResources(host: NoteResources): Resources & { calls: number } {
  const page = new PageBaseSnapshot();
  const files = new PageBaseSnapshot();
  const resources = {
    calls: 0,
    baseFiles: async (scope: FileScope) =>
      files.entriesAfter(decodeFiles(host.baseFileList(scope, files.have))),
    load: () => Promise.reject(new Error("unused")),
    bases: async (source?: string) => {
      resources.calls++;
      const { thisEntry, ...reply } = host.baseSnapshot(source, page.have);
      return {
        entries: page.entriesAfter(reply),
        ...(thisEntry && { thisEntry }),
      };
    },
  };
  return resources;
}

function mount(
  window: DomWindow,
  options: { text: string; resources: Resources; source?: string },
) {
  const fence = window.document.querySelector<HTMLElement>("pre")!;
  const drawn = new AbortController();
  let measured = 0;
  const done = mountBaseBlock({
    fence,
    text: options.text,
    source: options.source,
    resources: options.resources,
    signal: drawn.signal,
    measure: () => measured++,
    open() {},
  });
  const block = window.document.querySelector<HTMLElement>("main > div")!;
  return { block, done, drawn, measured: () => measured };
}

const FENCE = "<main><pre>code</pre></main>";

test("a ```base fence is a Bases block; other languages stay code", () => {
  assert.equal(isBaseFence("base"), true);
  assert.equal(isBaseFence(" Base  title"), true);
  assert.equal(isBaseFence("bases"), false);
  assert.equal(isBaseFence("yaml"), false);
  assert.equal(isBaseFence(""), false);
});

test("in a base block, `this` is the note that holds it", async () => {
  const host = noteResources({
    "Home.md": "",
    "Links home.md": "[[Home]]",
    "Links away.md": "[[Other]]",
    "Other.md": "[[Home]]",
  });
  await withDomAsync(FENCE, async (window) => {
    const { block, done, measured } = mount(window, {
      text: BACKLINKS,
      resources: pageResources(host),
    });
    assert.equal(block.hasAttribute(RENDER_PENDING_ATTRIBUTE), true);
    await done;
    const rows = [...block.querySelectorAll<HTMLElement>("tr[data-path]")];
    assert.deepEqual(
      rows.map((row) => row.dataset.path),
      ["Links home.md", "Other.md"],
    );
    assert.equal(block.hasAttribute(RENDER_PENDING_ATTRIBUTE), false);
    assert.equal(measured(), 1);
    // The block is the base: no file to open, unlike an embedded `.base`.
    assert.equal(block.querySelector(".open-embed"), null);
  });
});

test("a block in a nested note embed names that note as `this`", async () => {
  const host = noteResources({
    "Home.md": "",
    "Other.md": "",
    "Links home.md": "[[Home]]",
    "Links other.md": "[[Other]]",
  });
  // The embedded note becomes a known source once the page loads it.
  host["known"].add(`${root}/Other.md`);
  await withDomAsync(FENCE, async (window) => {
    const { block, done } = mount(window, {
      text: BACKLINKS,
      resources: pageResources(host),
      source: `${root}/Other.md`,
    });
    await done;
    assert.deepEqual(
      [...block.querySelectorAll<HTMLElement>("tr[data-path]")].map(
        (row) => row.dataset.path,
      ),
      ["Links other.md"],
    );
  });
});

test("a block indented with tabs reads as Obsidian reads it, a tab as four spaces", async () => {
  assert.equal(
    leadingTabsAsSpaces("views:\n\t- type: table\n\t\tname: A\tB\n"),
    "views:\n    - type: table\n        name: A\tB\n",
  );
  const host = noteResources({ "Home.md": "", "Links home.md": "[[Home]]" });
  await withDomAsync(FENCE, async (window) => {
    const { block, done } = mount(window, {
      text: "filters:\n\tand:\n\t\t- file.hasLink(this.file)\nviews:\n\t- type: table\n\t  name: Backlinks\n",
      resources: pageResources(host),
    });
    await done;
    assert.equal(block.querySelectorAll("tr[data-path]").length, 1);
  });
});

test("the host answers only for notes the page showed", () => {
  const host = noteResources({ "Home.md": "", "Secret.md": "" });
  assert.equal(host.baseSnapshot(undefined).thisEntry?.path, "Home.md");
  assert.throws(() => host.baseSnapshot(`${root}/Secret.md`), /Unknown/);
});

test("a base block's invalid YAML says why, in place of the view", async () => {
  const host = noteResources({ "Home.md": "" });
  await withDomAsync(FENCE, async (window) => {
    const { block, done } = mount(window, {
      text: "views: [",
      resources: pageResources(host),
    });
    await done;
    assert.match(
      block.querySelector(".bases-error")?.textContent ?? "",
      /Unable to parse your base file/,
    );
  });
});

test("a base block whose render pass ended meanwhile draws nothing", async () => {
  const host = noteResources({ "Home.md": "" });
  await withDomAsync(FENCE, async (window) => {
    const { block, done, drawn, measured } = mount(window, {
      text: BACKLINKS,
      resources: pageResources(host),
    });
    drawn.abort();
    await done;
    assert.equal(block.childElementCount, 0);
    assert.equal(measured(), 0);
  });
});

test("a note's base blocks download no Bases runtime until one is shown", async () => {
  const inputs = await staticInputs("src/plugins/embeds/base-block.ts");
  assert.ok(inputs.some((file) => file.endsWith("embeds/base-block.ts")));
  assert.deepEqual(
    inputs.filter((file) => file.includes("markdown/bases/")),
    [],
  );
});

/** The notes a table lists for `filter`, in a base block of `Projects/Alpha.md`. */
async function listedBy(
  filter: string,
  notes: Record<string, string>,
): Promise<(string | undefined)[]> {
  const host = noteResources({ ...notes, "Home.md": "" });
  host["known"].add(`${root}/Projects/Alpha.md`);
  let listed: (string | undefined)[] = [];
  await withDomAsync(FENCE, async (window) => {
    const { block, done } = mount(window, {
      text: `filters: '${filter}'\nviews:\n  - type: table\n    name: T\n`,
      resources: pageResources(host),
      source: `${root}/Projects/Alpha.md`,
    });
    await done;
    listed = [...block.querySelectorAll<HTMLElement>("tr[data-path]")].map(
      (row) => row.dataset.path,
    );
  });
  return listed;
}

test("file.hasLink follows links to the file they resolve to", async () => {
  const notes = {
    "Projects/Alpha.md": "",
    "Archive/Alpha.md": "",
    "Projects/Road Map.md": "",
    "Projects/a.md": '---\nproject: "[[Alpha]]"\n---\n',
    "Projects/b.md": "[[Alpha#Goals]]",
    "Projects/c.md": "[[Projects/Alpha|the project]]",
    "Projects/d.md": "![[Alpha]]",
    "Projects/e.md": "[[Archive/Alpha]]",
    "Projects/f.md": "[r](Road%20Map.md#Now)",
    "Projects/g.md": "[[Gone/Alpha]]",
  };
  const linksHere = [
    "Projects/a.md",
    "Projects/b.md",
    "Projects/c.md",
    "Projects/d.md",
  ];
  assert.deepEqual(await listedBy("file.hasLink(this.file)", notes), linksHere);
  assert.deepEqual(
    await listedBy('file.hasLink("Projects/Alpha")', notes),
    linksHere,
  );
  assert.deepEqual(
    await listedBy('file.hasLink(link("Projects/Road Map"))', notes),
    ["Projects/f.md"],
  );
  // A link to a note that does not exist is matched by what it says.
  assert.deepEqual(await listedBy('file.hasLink("Gone/Alpha")', notes), [
    "Projects/g.md",
  ]);
});

test("file.links lists property links first, decoded and with their subpaths", async () => {
  const host = noteResources({
    "Home.md": '---\nup: "[[Index]]"\n---\n[r](Road%20Map.md#Now) [[B#h]]',
  });
  const entry = host.baseSnapshot(undefined).thisEntry!;
  assert.deepEqual(entry.links, ["Index", "Road Map.md#Now", "B#h"]);
  // What a link shows is kept only where its target does not say it.
  assert.deepEqual(entry.linkLabels, { "1": "r" });
});

const IMAGES = `filters: file.ext == "png"
views:
  - type: table
    name: Images
`;

/** The paths of the rows drawn in `element`. */
function drawnRows(element: HTMLElement): (string | undefined)[] {
  return [...element.querySelectorAll<HTMLElement>("tr[data-path]")].map(
    (row) => row.dataset.path,
  );
}

test("a base over files that are not notes asks for them, in a block and embedded", async () => {
  const host = noteResources({ "Home.md": "", "a.png": "", "b.pdf": "" });
  await withDomAsync(FENCE, async (window) => {
    const resources = pageResources(host);
    const { block, done } = mount(window, { text: IMAGES, resources });
    await done;
    assert.deepEqual(drawnRows(block), ["a.png"]);

    const node = window.document.createElement("div");
    await mountBaseEmbed({
      node,
      target: "Images.base",
      resource: {
        kind: "base",
        source: "",
        url: "",
        text: IMAGES,
        entries: [],
      },
      from: { resources },
      wiki: true,
      signal: new AbortController().signal,
      open() {},
    });
    assert.deepEqual(drawnRows(node), ["a.png"]);
  });
});

test("Show more leaves the keyboard on the first of the new rows", async () => {
  const files = Array.from({ length: 1100 }, (_, index) => [
    `${String(index).padStart(4, "0")}.png`,
    "",
  ]);
  const host = noteResources(Object.fromEntries(files));
  for (const view of ["table", "list", "cards"]) {
    // The list without a link column has nothing in a row to focus but it.
    for (const order of ["file.name", "file.ext"]) {
      await withDomAsync(FENCE, async (window) => {
        const { block, done } = mount(window, {
          text: `views:\n  - type: ${view}\n    name: V\n    order: [${order}]\n`,
          resources: pageResources(host),
        });
        await done;
        window.document.body.append(block);
        const more = () =>
          block.querySelector<HTMLButtonElement>(".bases-more-button")!;
        const focusedRow = () =>
          window.document.activeElement?.closest<HTMLElement>("[data-path]")
            ?.dataset.path;
        more().focus();
        more().click();
        assert.equal(focusedRow(), "0500.png", `${view} ${order}`);
        more().focus();
        more().click();
        assert.equal(focusedRow(), "1000.png", `${view} ${order}`);
      });
    }
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { renderBaseEmbed } from "../../../src/plugins/embeds/base-embed";
import type { BaseEmbedContext } from "../../../src/plugins/embeds/base-embed";
import { formatDateValue } from "../../../src/markdown/properties/dates/value";
import { datePreferences } from "../../../src/webview/ui/date-preferences";
import { type DomWindow, withDomAsync } from "../../support/jsdom-globals";
import { DUNE_ENTRY, ENTRIES } from "./vault";

const shownDate = (stored: string) =>
  formatDateValue(stored, datePreferences());

const FORMULAS: Record<string, string> = {
  text: '"**not** markdown"',
  inf: "-1/0",
  nan: "0/0",
  third: "1/3",
  box: "true",
  day: 'date("2025-03-04")',
  time: 'date("2025-03-04 14:05:09")',
  bad: 'date("2025-13-01")',
  words: 'duration("90m")',
  items: '[1, foo, "b"]',
  heading: 'link("Alien#Ch 1")',
  missing: 'link("Nowhere")',
  sized: 'link("img/cover.png", "300x200")',
  url: 'link("https://obsidian.md", "Obsidian")',
  tag: "file.tags[0]",
  obj: "obj",
  picture: 'image("img/cover.png")',
  remote: 'image("https://a.b/c.png")',
  icon: 'icon("lucide-arrow-right")',
  unknownIcon: 'icon("nope")',
  markup: 'html("<b>x</b>")',
  regex: "/abc/",
  error: "nope()",
  empty: "[]",
};

function draw(
  window: DomWindow,
  type: string,
  page?: Pick<BaseEmbedContext, "host" | "picture">,
): HTMLElement {
  const embed = window.document.querySelector<HTMLElement>("main")!;
  const order = [
    "file.name",
    "file.basename",
    ...Object.keys(FORMULAS).map((name) => `formula.${name}`),
  ];
  renderBaseEmbed(embed, {
    wiki: true,
    resource: {
      kind: "base",
      source: "",
      url: "",
      text: JSON.stringify({
        filters: 'file.name == "Dune"',
        formulas: FORMULAS,
        views: [{ type, name: "T", order }],
      }),
      entries: ENTRIES,
    },
    open() {},
    ...page,
  });
  return embed;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

test("each kind of value is drawn its own way", async () => {
  await withDomAsync("<main></main>", async (window) => {
    const asked: string[] = [];
    const embed = draw(window, "table", {
      host: {
        measure() {},
        render: {
          trusted: false,
          async insertHtml(container, html) {
            container.innerHTML = html;
          },
        },
      },
      async picture(target, note) {
        asked.push(`${target} from ${note}`);
        return `https://page/${target}`;
      },
    });
    await settle();
    const cell = (name: string) =>
      embed.querySelector<HTMLElement>(`td[data-property="formula.${name}"]`)!;
    const text = (name: string) => cell(name).textContent;
    assert.equal(text("text"), "**not** markdown");
    assert.equal(text("inf"), "∞");
    assert.equal(text("nan"), "NaN");
    assert.equal(text("third"), "0.3333333333333333");
    assert.ok(cell("third").classList.contains("bases-td-number"));
    assert.ok(cell("box").querySelector("input[type=checkbox]:disabled"));
    assert.equal(text("day"), shownDate("2025-03-04"));
    assert.equal(text("time"), shownDate("2025-03-04T14:05:09"));
    assert.equal(cell("bad").querySelector("button")!.title, "Invalid date");
    assert.equal(text("words"), "2 hours");
    // The empty item draws nothing.
    assert.equal(
      cell("items").querySelectorAll(".bases-rendered-value").length,
      3,
    );
    assert.equal(text("heading"), "Alien > Ch 1");
    assert.ok(cell("missing").querySelector("a.internal-link.is-unresolved"));
    assert.ok(!cell("heading").querySelector(".is-unresolved"));
    assert.equal(text("sized"), "img/cover.png");
    const external = cell("url").querySelector("a.external-link")!;
    assert.equal(external.textContent, "Obsidian");
    const pill = cell("tag").querySelector<HTMLElement>("button[data-tag]")!;
    assert.equal(pill.dataset.tag, "inline/sub");
    assert.equal(pill.textContent, "inline/sub");
    assert.equal(pill.getAttribute("aria-label"), "Search tag #inline/sub");
    assert.equal(text("obj"), '{"a":"1","b":"x"}');
    assert.equal(
      cell("picture").querySelector("img")!.src,
      "https://page/img/cover.png",
    );
    assert.deepEqual(asked, ["img/cover.png from Books/Dune.md"]);
    // A remote picture is not fetched in an untrusted workspace.
    assert.equal(
      cell("remote").querySelector("img")!.getAttribute("src"),
      null,
    );
    assert.ok(cell("icon").querySelector("svg.bases-icon"));
    assert.ok(cell("unknownIcon").querySelector("svg.bases-icon"));
    assert.equal(cell("markup").querySelector("b")!.textContent, "x");
    assert.equal(text("regex"), "/abc/");
    const mark = cell("error").querySelector("button")!;
    const message = cell("error").querySelector<HTMLElement>(
      ".bases-value-error-message",
    )!;
    assert.equal(mark.title, 'Cannot find function "nope"');
    // The message is in the cell; a click shows the whole of a long one.
    assert.equal(message.textContent, 'Cannot find function "nope"');
    assert.equal(message.hidden, false);
    assert.equal(mark.getAttribute("aria-expanded"), "false");
    mark.click();
    assert.equal(mark.getAttribute("aria-expanded"), "true");
    // The file name is a link to the file; the other name fields are text.
    const column = (id: string) =>
      embed.querySelector(`td[data-property="${id}"]`)!;
    assert.ok(column("file.name").querySelector("a.internal-link"));
    assert.equal(column("file.basename").querySelector("a"), null);
  });
});

test("a card shows an empty list as a dash", async () => {
  await withDomAsync("<main></main>", async (window) => {
    const embed = draw(window, "cards");
    const line = embed.querySelector('[data-property="formula.empty"]')!;
    assert.equal(line.querySelector(".bases-rendered-list")!.textContent, "—");
  });
});

test("a view of a type there is none of says so", async () => {
  await withDomAsync("<main></main>", async (window) => {
    const embed = draw(window, "kanban");
    assert.equal(
      embed.querySelector(".bases-error")!.textContent,
      "Unknown view type: kanban",
    );
  });
});

test("a link and a web link draw a display that is no text", async () => {
  await withDomAsync("<main></main>", async (window) => {
    const embed = window.document.querySelector<HTMLElement>("main")!;
    renderBaseEmbed(embed, {
      wiki: true,
      resource: {
        kind: "base",
        source: "",
        url: "",
        text: JSON.stringify({
          filters: 'file.name == "Dune"',
          formulas: {
            web: 'link("https://obsidian.md", icon("external-link"))',
            due: "file.asLink(due)",
          },
          views: [
            { type: "table", name: "T", order: ["formula.web", "formula.due"] },
          ],
        }),
        entries: ENTRIES,
      },
      open() {},
    });
    await settle();
    const web = embed.querySelector("a.external-link")!;
    assert.ok(web.querySelector("svg.bases-icon"));
    assert.equal(web.textContent, "");
    assert.equal(
      embed.querySelector("a.internal-link")!.textContent,
      shownDate("2025-01-31"),
    );
  });
});

test("the group without a value says so in every view", async () => {
  for (const type of ["table", "cards", "list"]) {
    await withDomAsync("<main></main>", async (window) => {
      const embed = window.document.querySelector<HTMLElement>("main")!;
      renderBaseEmbed(embed, {
        wiki: true,
        resource: {
          kind: "base",
          source: "",
          url: "",
          text: JSON.stringify({
            views: [{ type, name: "T", groupBy: { property: "price" } }],
          }),
          // One more note, without the property.
          entries: [
            ...ENTRIES,
            { ...DUNE_ENTRY, path: "x.md", basename: "x", frontmatter: {} },
          ],
        },
        open() {},
      });
      const headings = [...embed.querySelectorAll(".bases-group-heading")].map(
        (heading) =>
          heading.querySelector(".bases-rendered-value")!.textContent,
      );
      assert.deepEqual(headings, ["4", "10", "None"], type);
    });
  }
});

test("a picture with no name is not asked for, in any row", async () => {
  await withDomAsync("<main></main>", async (window) => {
    const asked: string[] = [];
    const embed = window.document.querySelector<HTMLElement>("main")!;
    renderBaseEmbed(embed, {
      wiki: true,
      resource: {
        kind: "base",
        source: "",
        url: "",
        text: JSON.stringify({
          formulas: { none: 'image("")' },
          views: [{ type: "table", name: "T", order: ["formula.none"] }],
        }),
        entries: ENTRIES,
      },
      open() {},
      async picture(target) {
        asked.push(target);
        return undefined;
      },
    });
    await settle();
    assert.deepEqual(asked, []);
  });
});

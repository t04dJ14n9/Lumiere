/**
 * Unspaced flowchart labels such as `mirrors.tencent.com` must render in
 * full on one line. Mermaid's default wrappingWidth (120px) mid-word wraps
 * them to `mirrors.tencent.c` / `om`; trusted HTML labels then clip the
 * second line. Fixtures are generic hostnames, not a private architecture
 * diagram. The same source lives at
 * test/fixtures/vault/mermaid-flowchart-domain-labels.md for Host GUI.
 */
import { expect, test, type Page } from "@playwright/test";
import { open } from "./harness";

const SOURCE = `# Flowchart domain labels

Generic labels only. Domain-like node text must render in full, without
clipping the last characters and without mid-word wraps of a hostname.

\`\`\`mermaid
flowchart LR
  SRC["source"] --> MIR["mirrors.tencent.com"] --> DST["registry"]
\`\`\`

Nearby cases: a shorter hostname, a longer one, a spaced phrase that may
wrap at spaces, and a short label that must not become oversized.

\`\`\`mermaid
flowchart LR
  EX["example.com"] --> LONG["download.registry.example.org"]
  LONG --> WORDS["long label without dots here"] --> SHORT["ok"]
\`\`\`
`;

const DOMAINS = [
  "mirrors.tencent.com",
  "example.com",
  "download.registry.example.org",
] as const;

interface NodeLayout {
  text: string;
  hasForeignObject: boolean;
  hasAnchor: boolean;
  lines: string[];
  shapeWidth: number;
  foHeight: number;
  contentHeight: number;
  clipped: boolean;
}

/** The fences of SOURCE: each draws its own diagram, one after another. */
const DIAGRAMS = SOURCE.match(/^```mermaid$/gm)!.length;

async function waitForDiagrams(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(
          () =>
            [...document.querySelectorAll('pre[data-fence="mermaid"]')].filter(
              (fence) => fence.querySelector("svg .node"),
            ).length,
        ),
      { timeout: 20000 },
    )
    .toBe(DIAGRAMS);
}

async function nodeLayouts(page: Page): Promise<NodeLayout[]> {
  return page.evaluate(() => {
    const nodes = [
      ...document.querySelectorAll('pre[data-fence="mermaid"] svg .node'),
    ];
    return nodes.map((node) => {
      const fo = node.querySelector("foreignObject");
      const text = (
        fo?.textContent ||
        node.querySelector("text")?.textContent ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim();
      const lines = fo
        ? []
        : [...node.querySelectorAll("tspan.text-outer-tspan")].map(
            (tspan) => tspan.textContent || "",
          );
      const shape = node.querySelector("rect, polygon, circle");
      const shapeWidth = shape?.getBoundingClientRect().width ?? 0;
      if (fo) {
        const inner = (fo.firstElementChild as HTMLElement | null) ?? fo;
        const foBox = fo.getBoundingClientRect();
        const contentBox = inner.getBoundingClientRect();
        const overflowY = Math.max(0, inner.scrollHeight - foBox.height);
        const overflowX = Math.max(0, inner.scrollWidth - foBox.width);
        return {
          text,
          hasForeignObject: true,
          hasAnchor: node.querySelectorAll("a").length > 0,
          lines,
          shapeWidth,
          foHeight: foBox.height,
          contentHeight: contentBox.height,
          clipped: overflowX > 0.5 || overflowY > 1,
        };
      }
      return {
        text,
        hasForeignObject: false,
        hasAnchor: node.querySelectorAll("a").length > 0,
        lines,
        shapeWidth,
        foHeight: 0,
        contentHeight: 0,
        clipped: false,
      };
    });
  });
}

function expectDomainsComplete(nodes: NodeLayout[], htmlLabels: boolean): void {
  for (const domain of DOMAINS) {
    const node = nodes.find((item) => item.text === domain);
    expect(node, `missing node ${domain}`).toBeTruthy();
    expect(node!.hasForeignObject).toBe(htmlLabels);
    expect(node!.hasAnchor).toBe(false);
    expect(node!.clipped).toBe(false);
    if (htmlLabels) {
      expect(node!.contentHeight).toBeLessThanOrEqual(node!.foHeight + 1);
    } else {
      expect(node!.lines).toEqual([domain]);
    }
  }
}

function expectShortLabelsNotOversized(nodes: NodeLayout[]): void {
  for (const label of ["source", "ok", "registry"]) {
    const node = nodes.find((item) => item.text === label);
    expect(node, `missing node ${label}`).toBeTruthy();
    // minNodeWidth 120 plus padding stays near 180px; do not grow to the wrap cap.
    expect(node!.shapeWidth).toBeLessThan(220);
  }
}

function expectSpacedLabelWrapsAtSpaces(nodes: NodeLayout[]): void {
  const node = nodes.find((item) =>
    item.text.includes("long label without dots here"),
  );
  expect(node).toBeTruthy();
  expect(node!.clipped).toBe(false);
  expect(node!.text).toBe("long label without dots here");
  if (!node!.hasForeignObject) {
    const joined = node!.lines.join("");
    expect(joined.replace(/\s+/g, " ").trim()).toBe(
      "long label without dots here",
    );
    for (const line of node!.lines) {
      expect(line).not.toMatch(/lab$/);
      expect(line).not.toMatch(/^el /);
    }
  }
}

test("untrusted SVG flowchart labels keep unspaced hostnames on one line", async ({
  page,
}) => {
  await open(page, SOURCE, "obsidian");
  await waitForDiagrams(page);
  const nodes = await nodeLayouts(page);
  expectDomainsComplete(nodes, false);
  expectShortLabelsNotOversized(nodes);
  expectSpacedLabelWrapsAtSpaces(nodes);
});

test("trusted HTML flowchart labels show the full hostname without clipping", async ({
  page,
}) => {
  // Allow is kept per workspace folder ("" here: the fake host names none) and
  // counts only in a trusted workspace.
  await page.addInitScript(() => {
    localStorage.setItem("lumiere.mermaid-vault-trust:", "1");
  });
  await open(page, SOURCE, "obsidian", { trusted: true });
  await waitForDiagrams(page);
  const nodes = await nodeLayouts(page);
  expect(nodes.some((node) => node.hasForeignObject)).toBe(true);
  expectDomainsComplete(nodes, true);
  expectShortLabelsNotOversized(nodes);
  expectSpacedLabelWrapsAtSpaces(nodes);
});

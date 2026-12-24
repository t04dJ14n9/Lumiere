import assert from "node:assert/strict";
import test from "node:test";
import {
  renderCellValue,
  type RenderEnv,
} from "../../../src/plugins/embeds/base-embed-views";

interface Drawn {
  textContent: string;
  className: string;
  classList: { add(): void };
  children: Drawn[];
  append(...nodes: Drawn[]): void;
}

function element(): Drawn {
  const node: Drawn = {
    textContent: "",
    className: "",
    classList: { add: () => {} },
    children: [],
    append: (...nodes) => node.children.push(...nodes),
  };
  return node;
}

const env = {
  doc: { createElement: element },
  open: () => {},
  formatDate: (stored: string) => `shown ${stored}`,
} as unknown as RenderEnv;

const date = {
  kind: "date",
  value: "2024-05-02 09:07",
  ms: 0,
  dateOnly: false,
} as const;

test("a base shows its dates as the reader's settings do, in lists too", () => {
  const cell = renderCellValue(env, date) as unknown as Drawn;
  assert.equal(cell.textContent, "shown 2024-05-02 09:07");
  const list = renderCellValue(env, {
    kind: "list",
    items: [date],
  }) as unknown as Drawn;
  assert.equal(list.children[0]!.textContent, "shown 2024-05-02 09:07");
});

import test from "node:test";
import assert from "node:assert/strict";
import type { MenuItem } from "../editor/api";
import { reportingFailures, tableMenu, type TableMenuActions } from "./menu";
import { parseTable } from "../../markdown/tables/model";

test("a menu Cut that is refused reports its message to the table, and the failure is rethrown", async () => {
  const reported: string[] = [];
  const [cut] = reportingFailures(
    [
      {
        label: "Cut",
        run: () =>
          Promise.reject(
            new Error("The selection changed before Cut completed. Cut again."),
          ),
      },
    ] as MenuItem[],
    (message) => reported.push(message),
  );
  await assert.rejects(
    Promise.resolve().then(() => cut!.run!()),
    /Cut again/,
  );
  assert.deepEqual(reported, [
    "The selection changed before Cut completed. Cut again.",
  ]);
});

test("a block's menu deletes its cells; one cell's has no such item", async () => {
  const table = parseTable("| a | b |\n| - | - |\n| 1 | 2 |")!;
  let removals = 0;
  const actions = { remove: () => void removals++ } as TableMenuActions;
  const cell = { row: 1, column: 0 };
  const removal = (head: typeof cell) =>
    tableMenu(table, { anchor: cell, head }, actions).find(
      (item) => item.label === "Delete selected cells",
    );
  assert.equal(removal(cell), undefined);
  await removal({ row: 1, column: 1 })!.run!();
  assert.equal(removals, 1);
});

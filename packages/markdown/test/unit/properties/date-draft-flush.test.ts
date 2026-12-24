import assert from "node:assert/strict";
import test from "node:test";
import { registerDraftFlush } from "../../../src/plugins/properties/draft-flush";

test("a save asks a date field for its value, though it is no input", () => {
  const asked: string[] = [];
  const field = {
    isConnected: true,
    dispatchEvent: (event: Event) => asked.push(event.type) > 0,
  };
  let flush = () => {};
  registerDraftFlush({
    effect: (register: () => unknown) => register(),
    document: {
      beforeFlush: (commit: () => void) => {
        flush = commit;
        return () => {};
      },
    },
    editor: {
      view: {
        dom: {
          querySelectorAll: (selector: string) =>
            selector.includes("[data-date-field]") ? [field] : [],
        },
      },
    },
  } as never);
  flush();
  assert.deepEqual(asked, ["property-commit"]);
});

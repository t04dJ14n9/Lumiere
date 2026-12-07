import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { ViewConnection } from "./view-connection";
import type { Endpoint } from "../../shared/rpc/endpoint";

/** A connection on a fake view whose pushes never complete. */
function connected() {
  const reports: string[] = [];
  const attributes: string[] = [];
  const connection = new ViewConnection(
    { version: 0, clientID: "test" },
    { call: () => new Promise(() => {}) } as unknown as Endpoint,
    (message) => reports.push(message),
  );
  let state = EditorState.create({ doc: "", extensions: connection.extension });
  const view = {
    get state() {
      return state;
    },
    composing: false,
    hasFocus: true,
    dom: {
      addEventListener() {},
      setAttribute: (_name: string, value: string) => attributes.push(value),
    },
  } as unknown as EditorView;
  connection.attach(view);
  return {
    connection,
    reports,
    attributes,
    type(text: string) {
      state = state.update({
        changes: { from: state.doc.length, insert: text },
      }).state;
    },
  };
}

test("view updates that have nothing to send do not report the status again", () => {
  const { connection, reports, attributes } = connected();
  for (let update = 0; update < 50; update++) {
    connection.pump();
  }
  assert.deepEqual(reports, [""]);
  assert.deepEqual(attributes, [""]);
  connection.dispose();
});

test("a change of status is still reported, once", () => {
  const { connection, reports, attributes, type } = connected();
  connection.pump();
  type("a");
  for (let update = 0; update < 5; update++) {
    connection.pump();
  }
  assert.equal(reports.length, 2);
  assert.match(reports[1]!, /Syncing/);
  assert.deepEqual(attributes, reports);
  connection.dispose();
});

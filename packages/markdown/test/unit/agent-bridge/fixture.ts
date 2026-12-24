import { fakeDocument, fakeHost } from "../../support/vscode-fake";
import { rpcPair } from "../../support/rpc-pair";
import { Session } from "../../../src/plugins/document/session";
import { SelectionSnapshots } from "../../../src/plugins/editor/selection";
import type { EditorPanel, Editors } from "../../../src/plugins/editor/api";
import { protocol } from "../../../src/plugins/editor/protocol";
import { AgentHandoff } from "../../../src/plugins/agentBridge/agent";
export function fixture(text = "one\r\ntwo\r\nthree") {
  const state = {
    text,
    dirty: false,
    version: 1,
    from: 0,
    to: 8,
    closed: false,
    enabled: true,
    choice: undefined as string | undefined,
    forged: false,
  };
  const pair = rpcPair();
  const copied: string[] = [];
  const asked: string[][] = [];
  let changed = () => {};
  let beforeCapture = () => {};
  let beforeSave = () => {};
  const document = {
    ...fakeDocument(),
    uri: "file:///vault/Note.md",
    eol: "\r\n" as const,
    getText: () => state.text,
    get version() {
      return state.version;
    },
    get isDirty() {
      return state.dirty;
    },
    save: async () => {
      state.dirty = false;
      return true;
    },
  };
  const host = fakeHost({
    dialogs: {
      ask: async (_message: string, actions: readonly string[]) => {
        asked.push([...actions]);
        return state.choice;
      },
    },
    workspace: { folders: () => ["file:///vault"] },
    clipboard: {
      read: async () => "",
      write: async (text) => {
        copied.push(text);
      },
    },
    settings: {
      forNote: () => ({
        preset: "obsidian",
        mode: "livePreview",
        features: { agentBridge: { enabled: state.enabled, config: {} } },
      }),
      onChange: (listener) => {
        changed = listener;
        return () => {};
      },
    },
  });
  const session = new Session(document, host);
  const panel: EditorPanel = {
    id: "panel",
    column: undefined,
    document,
    session,
    rpc: pair.host,
    active: () => true,
    reveal() {},
    async dispose() {},
  };
  const editors: Editors = {
    all: () => (state.closed ? [] : [panel]),
    active: () => panel,
    capture: async () => {
      throw new Error("unused");
    },
    restore: async () => {},
  };
  pair.client.handle(protocol, "captureSelection", () => {
    beforeCapture();
    return {
      from: state.from,
      to: state.to,
      version: session.version,
      text: state.forged ? "forged" : session.text.slice(state.from, state.to),
    };
  });
  const selections = new SelectionSnapshots(
    (id) => editors.all().find((item) => item.id === id),
    host,
  );
  const agent = new AgentHandoff({
    editors,
    selections,
    host,
    beforeSave: async () => {
      beforeSave();
    },
  });
  return {
    state,
    copied,
    asked,
    pair,
    panel,
    editors,
    selections,
    agent,
    host,
    changeConfig: () => changed(),
    beforeCapture: (run: () => void) => {
      beforeCapture = run;
    },
    beforeSave: (run: () => void) => {
      beforeSave = run;
    },
  };
}

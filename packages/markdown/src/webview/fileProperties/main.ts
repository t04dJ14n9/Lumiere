import "../l10n-init";
import { t } from "@workshop/l10n";
import { Endpoint } from "../../shared/rpc/endpoint";
import {
  protocol,
  wireOperation,
} from "../../plugins/properties/file-protocol";
import { webviewTransport } from "../transport";
import { EditLedger } from "./ledger";
import { FilePropertiesSheet, type SheetHost } from "./sheet-view";
import "./file-properties.css";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const app = document.getElementById("app");
if (!app) {
  throw new Error("File Properties container is missing");
}
const rpc = new Endpoint(
  webviewTransport(acquireVsCodeApi()),
  {
    after(ms, callback) {
      const timer = setTimeout(callback, ms);
      return () => clearTimeout(timer);
    },
  },
  undefined,
  { session: crypto.getRandomValues(new Uint32Array(4)).join("-") },
);
/** The file name of each note the view showed, for failures reported later. */
const names = new Map<number, string>();

const ledger = new EditLedger({
  send: (edit) =>
    rpc.call(
      protocol,
      "edit",
      {
        token: edit.token,
        expected: edit.expected,
        operation: wireOperation(edit.operation),
        displayed: [...edit.displayed],
      },
      // Applying waits for VS Code; a refusal still answers.
      { timeout: Infinity },
    ),
  changed: () => sheet.render(),
  refused: (token, drafts) => {
    if (token === ledger.target) {
      sheet.restore(drafts);
      return;
    }
    sheet.report(
      t(
        "A property edit to {0} was not saved: the note changed first.",
        names.get(token) ?? "",
      ),
    );
  },
});

const host: SheetHost = {
  names: () => {
    const token = ledger.target;
    return token === undefined
      ? Promise.resolve([])
      : rpc.call(protocol, "names", { token });
  },
  setType: (key, kind) => {
    const token = ledger.target;
    if (token === undefined) {
      return;
    }
    void rpc
      .call(protocol, "setType", {
        token,
        key,
        ...(kind === null ? {} : { kind }),
      })
      .then((types) => sheet.setTypes(types), report);
  },
  action: (action) => {
    const token = ledger.target;
    if (token === undefined) {
      return;
    }
    // After the edits accepted before it, which the host applies in order.
    void ledger
      .idle()
      .then(() =>
        rpc.call(protocol, "action", { token, action }, { timeout: Infinity }),
      )
      .catch(report);
  },
  focusNote: () => {
    const token = ledger.target;
    if (token !== undefined) {
      void rpc.call(protocol, "focusNote", { token }).catch(report);
    }
  },
  copy: (text) => {
    void rpc.call(protocol, "copy", { text }).catch(report);
  },
  readClipboard: () => rpc.call(protocol, "readClipboard", {}),
  openLink: (link) => {
    const token = ledger.target;
    if (token !== undefined) {
      void rpc.call(protocol, "openLink", { token, ...link }).catch(report);
    }
  },
};
const sheet = new FilePropertiesSheet(app, ledger, host);

function show(
  target: { token: number; name: string; header: string } | undefined,
) {
  if (target && target.token === ledger.target) {
    ledger.external(target.token, target.header);
    return;
  }
  // A draft typed for the note leaving the front is that note's edit.
  sheet.commitDrafts();
  if (target) {
    names.set(target.token, target.name);
  }
  ledger.show(target?.token, target?.header ?? "");
}

rpc.on(protocol, "target", ({ target }) => show(target));
rpc.on(protocol, "header", ({ token, header }) =>
  ledger.external(token, header),
);
rpc.on(protocol, "types", (types) => sheet.setTypes(types));
rpc.handle(protocol, "flush", async () => {
  const isValid = sheet.commitDrafts();
  await ledger.idle();
  return isValid;
});

void rpc
  .call(protocol, "ready", {})
  .then(({ target, types }) => {
    sheet.setTypes(types);
    show(target);
  })
  .catch(report);

function report(error: unknown): void {
  console.error(error);
}

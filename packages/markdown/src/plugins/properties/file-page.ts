import type { Disposer, Infer, Logger } from "@workshop/core";
import type {
  ActiveEditor,
  Clipboard,
  HostCommands,
  HostDocuments,
  LumiereWebviewView,
  Navigation,
  WorkspaceStorage,
} from "../../shared/host";
import type { PropertyTypes } from "../../markdown/properties/types";
import { Endpoint, type Clock } from "../../shared/rpc/endpoint";
import { nameOf } from "../../shared/vault-path";
import type { ObsidianCompat } from "../obsidianCompat/api";
import type { Editors } from "../editor/api";
import type { Vaults } from "../vault/api";
import { protocol, type target } from "./file-protocol";
import { filePropertiesHtml } from "./file-html";
import { editorText, headerOf, headerReach, spareHeader } from "./file-edits";
import { registerFileRequests } from "./file-requests";
import { sharedStores } from "./host";
import { VaultPropertyTypes } from "./vault-types";

/** The window services the File Properties view uses. */
export interface FileViewServices {
  activeEditor: ActiveEditor;
  hostDocuments: HostDocuments;
  hostCommands: HostCommands;
  clipboard: Clipboard;
  navigation: Navigation;
  storage: WorkspaceStorage;
  vaults: Vaults;
  logger: Logger;
  obsidianCompat?: ObsidianCompat | undefined;
  editors?: Editors | undefined;
}

/** The note the page shows, as the host last told it. */
export interface Shown {
  token: number;
  uri: string;
  /** The frontmatter last sent, LF line ends. */
  header: string;
  /** Changes from here on leave the frontmatter as it was (`headerReach`). */
  reach: number;
}

type Target = Infer<typeof target>;

const clock: Clock = {
  after(ms, callback) {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
};

/** How long a save waits for the page to commit its drafts. */
const FLUSH_TIMEOUT_MS = 1500;

/**
 * One shown File Properties view: its page, the note in front, and the
 * edits the page sends. Every listener lives from `resolve` to the view's
 * disposal, and the ones that follow the note act only while it is shown.
 */
export class FilePropertiesPage {
  readonly endpoint: Endpoint;
  shown: Shown | undefined;
  /** Each note shown since the page opened, by the token the page names it by. */
  readonly notes = new Map<number, string>();
  private readonly tokens = new Map<string, number>();
  private nextToken = 1;
  private isPageReady = false;
  /** The page's edits and actions, one at a time, in the order sent. */
  private work: Promise<unknown> = Promise.resolve();
  /** A save the page asked for: its drafts are already committed. */
  savingFromPage = false;
  private readonly stops: Disposer[] = [];
  private typesFor: { root: string; types: VaultPropertyTypes } | undefined;
  /** Counts the reads of the note in front, so a slower, older one is dropped. */
  private generation = 0;

  constructor(
    readonly services: FileViewServices,
    private readonly view: LumiereWebviewView,
  ) {
    this.endpoint = new Endpoint(
      {
        send: (message) => view.webview.post(message),
        listen: (receive) => view.webview.onMessage(receive),
      },
      clock,
      services.logger,
      {
        session: crypto.getRandomValues(new Uint32Array(4)).join("-"),
        restartOn: "fileProperties/ready",
      },
    );
    this.stops.push(
      ...registerFileRequests(this),
      view.onDidChangeVisibility((visible) => this.visibilityChanged(visible)),
      services.activeEditor.onNoteChanged(() => this.follow()),
      services.hostDocuments.onChange((document, changes) =>
        this.documentChanged(document.uri, changes),
      ),
      services.hostDocuments.onWillSave((document) =>
        this.flushBeforeSave(document.uri),
      ),
      ...this.watchTypes(),
    );
    view.onDispose(() => this.dispose());
    view.webview.setHTML(
      filePropertiesHtml({
        cspSource: view.webview.cspSource,
        script: view.webview.asset("webview/fileProperties.js"),
        style: view.webview.asset("webview/fileProperties.css"),
      }),
    );
  }

  /** The page's `ready`: what it shows from now on. */
  async ready(): Promise<{ target?: Target; types: PropertyTypes }> {
    this.isPageReady = true;
    for (;;) {
      const generation = ++this.generation;
      const shown = await this.read(this.services.activeEditor.note());
      const types = await this.types(shown?.uri);
      if (generation === this.generation) {
        this.shown = shown;
        return { ...(shown ? { target: this.targetOf(shown) } : {}), types };
      }
    }
  }

  /** Run `job` after the page's earlier edits and actions. */
  serially<T>(job: () => Promise<T>): Promise<T> {
    const run = this.work.then(job, job);
    this.work = run.catch(() => undefined);
    return run;
  }

  /** The vault types of the shown note's vault, or of `uri`'s. */
  async vaultTypes(
    uri = this.shown?.uri,
  ): Promise<VaultPropertyTypes | undefined> {
    if (!uri) {
      return undefined;
    }
    const root = (await this.services.vaults.forDocument(uri)).index.root;
    if (this.typesFor?.root !== root) {
      this.typesFor = {
        root,
        types: new VaultPropertyTypes(
          root,
          sharedStores(this.services.storage).types,
          this.services.obsidianCompat,
        ),
      };
    }
    return this.typesFor.types;
  }

  /** The page's frontmatter is now `header`: a change to it is not news. */
  expectHeader(token: number, header: string): void {
    if (this.shown?.token === token) {
      this.shown.header = header;
      this.shown.reach = Infinity;
    }
  }

  private async types(uri: string | undefined): Promise<PropertyTypes> {
    return (await (await this.vaultTypes(uri))?.read()) ?? {};
  }

  private targetOf(shown: Shown): Target {
    return {
      token: shown.token,
      name: nameOf(decodeURIComponent(new URL(shown.uri).pathname)),
      header: shown.header,
    };
  }

  private async read(uri: string | undefined): Promise<Shown | undefined> {
    if (!uri) {
      return undefined;
    }
    const { hostDocuments } = this.services;
    const source =
      hostDocuments.text(uri) ?? (await hostDocuments.open(uri)).getText();
    let token = this.tokens.get(uri);
    if (token === undefined) {
      token = this.nextToken++;
      this.tokens.set(uri, token);
      this.notes.set(token, uri);
    }
    return {
      token,
      uri,
      header: headerOf(editorText(source)),
      reach: headerReach(source),
    };
  }

  /** Another tab is in front: show its note, if the page is there to see it. */
  private follow(): void {
    if (!this.isLive()) {
      return;
    }
    const uri = this.services.activeEditor.note();
    // Any read still on its way is for a note no longer in front.
    const generation = ++this.generation;
    if (uri === this.shown?.uri) {
      return;
    }
    void this.read(uri)
      .then(async (shown) => {
        const types = await this.types(shown?.uri);
        if (generation !== this.generation || !this.isLive()) {
          return;
        }
        this.shown = shown;
        this.endpoint.notify(protocol, "types", types);
        this.endpoint.notify(protocol, "target", {
          ...(shown ? { target: this.targetOf(shown) } : {}),
        });
      })
      .catch((error) =>
        this.services.logger.warn("File Properties could not read", error),
      );
  }

  /** Typing in the body sends nothing; a changed frontmatter is sent once. */
  private documentChanged(
    uri: string,
    changes: Parameters<typeof spareHeader>[0],
  ): void {
    const shown = this.shown;
    if (!shown || uri !== shown.uri || !this.isLive()) {
      return;
    }
    if (spareHeader(changes, shown.reach)) {
      return;
    }
    const source = this.services.hostDocuments.text(uri);
    if (source === undefined) {
      return;
    }
    shown.reach = headerReach(source);
    const header = headerOf(editorText(source));
    if (header === shown.header) {
      return;
    }
    shown.header = header;
    this.endpoint.notify(protocol, "header", { token: shown.token, header });
  }

  /**
   * A save of the shown note, from anywhere (a text tab's Ctrl+S included),
   * first has the page commit its drafts, and waits for their edits.
   */
  private async flushBeforeSave(uri: string): Promise<void> {
    if (uri !== this.shown?.uri || this.savingFromPage || !this.isLive()) {
      return;
    }
    try {
      await this.endpoint.call(
        protocol,
        "flush",
        {},
        { timeout: FLUSH_TIMEOUT_MS },
      );
    } catch (error) {
      this.services.logger.warn("File Properties drafts not committed", error);
    }
  }

  private watchTypes(): Disposer[] {
    const changed = (root: string) => {
      const typesFor = this.typesFor;
      if (typesFor?.root !== root || !this.isLive()) {
        return;
      }
      void typesFor.types.read().then((types) => {
        if (this.isLive()) {
          this.endpoint.notify(protocol, "types", types);
        }
      });
    };
    const stops = [
      sharedStores(this.services.storage).types.subscribe((root) =>
        changed(root),
      ),
    ];
    const compat = this.services.obsidianCompat;
    if (compat) {
      stops.push(
        compat.onDidChangeVaultConfig((change) => changed(change.vaultRoot)),
      );
    }
    return stops;
  }

  private visibilityChanged(visible: boolean): void {
    // VS Code drops a hidden view's page; the next one says `ready`.
    if (!visible) {
      this.isPageReady = false;
    }
  }

  private isLive(): boolean {
    return this.isPageReady && this.view.visible;
  }

  /** Stop following the note and answering the page. */
  dispose(): void {
    this.isPageReady = false;
    for (const stop of this.stops.splice(0)) {
      void stop();
    }
    void this.endpoint.dispose();
  }
}

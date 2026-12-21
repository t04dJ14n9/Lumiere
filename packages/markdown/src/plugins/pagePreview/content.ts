import { noteFragment } from "../../markdown/metadata/fragments";
import { attr, escape } from "../../markdown/html/helpers";
import type { RenderPass, RenderService } from "../render/api";
import type { Resource } from "../resources/api";
import { t } from "@workshop/l10n";

export function notePreview(text: string, href: string, source: string) {
  const fragment = href.split("#").slice(1).join("#");
  const selection = noteFragment(text, fragment);
  if (!selection) {
    throw new Error(t("Section not found."));
  }
  return {
    text: selection.text,
    context: {
      documentUri: source,
      documentText: text,
      sourceLine: text.slice(0, selection.from).split("\n").length - 1,
      readOnly: true,
      taskLineCount: 0,
      ancestry: [source + "#" + fragment],
    },
  };
}

// Keep a passing hover cheap. Once the reader approaches the end, render
// the full selection in one pass so references, lists and fences stay intact.
export const PREVIEW_LIMIT = 12_000;

export function firstScreen(text: string): string {
  if (text.length <= PREVIEW_LIMIT) {
    return text;
  }
  const end = text.slice(0, PREVIEW_LIMIT).lastIndexOf("\n\n");
  if (end < 1) {
    return text;
  }
  const prefix = text.slice(0, end);
  const stop = openBlockStart(prefix) ?? end;
  return stop > 0 ? text.slice(0, stop) : text;
}

async function renderNote(
  body: HTMLElement,
  preview: ReturnType<typeof notePreview>,
  render: RenderService,
) {
  const { text, context } = preview;
  const start = firstScreen(text);
  if (start === text || typeof IntersectionObserver === "undefined") {
    return render.into(body, text, context);
  }
  const initial = document.createElement("div");
  body.replaceChildren(initial);
  const pass = await render.into(initial, start, context);
  attachExpansion(body, pass, (full) => render.into(full, text, context));
  return pass;
}

function attachExpansion(
  body: HTMLElement,
  pass: RenderPass,
  render: (full: HTMLElement) => Promise<RenderPass>,
): void {
  const more = document.createElement("button");
  more.type = "button";
  more.className = "link-preview-more";
  more.textContent = t("Show full preview");
  body.append(more);
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        expand();
      }
    },
    { root: body.parentElement, rootMargin: "200px 0px" },
  );
  let active = true;
  function expand(): void {
    if (!active || more.disabled) {
      return;
    }
    observer.disconnect();
    more.disabled = true;
    more.textContent = t("Loading…");
    const full = document.createElement("div");
    body.append(full);
    full.hidden = true;
    void render(full).then(
      (next) => {
        pass.onDispose(() => next.dispose());
        if (!active) {
          return;
        }
        const popup = body.parentElement;
        const scroll = popup?.scrollTop ?? 0;
        full.hidden = false;
        body.replaceChildren(full);
        if (popup) {
          popup.scrollTop = scroll;
        }
      },
      () => {
        full.remove();
        more.disabled = false;
        more.textContent = t("Show full preview");
      },
    );
  }
  more.onclick = expand;
  observer.observe(more);
  pass.onDispose(() => {
    active = false;
    observer.disconnect();
    more.onclick = null;
  });
}

/** Where a fenced code block or `$$` formula still open at the end of `text` starts. */
function openBlockStart(text: string): number | undefined {
  let open: { fence: string; from: number } | undefined;
  let from = 0;
  for (const line of text.split("\n")) {
    const fence = /^ {0,3}(`{3,}|~{3,}|\$\$)/.exec(line)?.[1];
    if (fence && !open) {
      const closesOnItsLine =
        fence === "$$" && line.trim().indexOf("$$", 2) >= 0;
      open = closesOnItsLine ? undefined : { fence, from };
    } else if (fence && open && fence.startsWith(open.fence.slice(0, 2))) {
      open = fence.length >= open.fence.length ? undefined : open;
    }
    from += line.length + 1;
  }
  return open?.from;
}

/** Previews share the render pipeline but never authorize task edits. */
export async function renderPreview(options: {
  body: HTMLElement;
  resource: Resource;
  href: string;
  source?: string;
  wiki?: boolean;
  render: RenderService;
}): Promise<RenderPass | undefined> {
  const { body, resource, href, source, wiki, render } = options;
  if (resource.kind === "note" && resource.text !== undefined) {
    const preview = notePreview(resource.text, href, resource.source);
    return renderNote(body, preview, render);
  }
  if (["image", "pdf", "audio", "video", "base"].includes(resource.kind)) {
    return render.into(
      body,
      `<span${wiki ? ' data-wiki="true"' : ""}${attr("data-resource", href)}>${escape(href)}</span>`,
      {
        ...(source === undefined ? {} : { documentUri: source }),
        readOnly: true,
        taskLineCount: 0,
      },
    );
  }
  body.classList.add("mod-empty");
  body.textContent = t(
    "{0} attachment — use Open to view it.",
    resource.kind.toUpperCase(),
  );
  return undefined;
}

# Rendered Content

Renders Markdown blocks and embedded content for Live Preview, corresponding to
Obsidian's Markdown renderer and post-processors.

## How it works

Each render creates a pass, runs preprocessing, renders and sanitizes Markdown,
constrains remote content according to workspace trust, offers fences to plugins,
then runs post-processing and requests measurement. A caller may hand over HTML
(`html`) instead of Markdown, as Live Preview does for an element written in a
line: it takes the same sanitizing and constraints, with no Markdown read in it.
A raw HTML `<img>` whose
`src` is a path (`figures/a.png`, `/wiki/a.png`) becomes the placeholder a
Markdown image renders as, so Embeds resolves it from the note's folder; a
raw `<video>`, `<audio>` or `<source>` path, and a `<video>` `poster`, move to `data-resource-src` and `data-resource-poster` on the same
element for Embeds to fill in. An address (`https:`, `data:`, `//host/`)
keeps its attribute. A `srcset` that names a file is dropped, and so is a
`<picture>` source that does, so the resolved `src` shows; a `<picture>` whose
`<img>` names a file shows that image (Embeds wraps it, and the picture's
sources would no longer apply). The note's own `data-resource-src` and
`data-resource-poster` are dropped first: only Render sets them. Abort checks before DOM writes
and after fence dispatch preserve cancellation. Passes own reverse-order cleanup;
plugin disposal disposes all remaining passes.

## Files

- `manifest.ts`: core plugin metadata.
- `api.ts`: render service, pass, fence and event contracts.
- `webview.ts`: service assembly and ordered render pipeline.
- `pass.ts`: pass identity, source context and disposal lifecycle.
- `security.ts`: trusted iframe and untrusted remote-source restrictions,
  applied in an inert template before the rendered HTML enters the page (an
  iframe's `sandbox` only binds loads that start after it is set); there an
  author's `aria-label` also becomes the hover text when there is no `title`
  (not on buttons and fields, which name VSCodian's own controls).
- `remote-style.ts`: removes inline declarations that load remote URLs in Restricted Mode.
- `security.test.ts`: iframes are sandboxed, and untrusted ones removed,
  before insertion.
- `html-images.ts`: raw HTML images and media that name a file are left for
  Embeds in the inert template, so the page never asks for them at its own
  address.
- `html-images.test.ts`: which `src`, `srcset` and `poster` values are left
  for Embeds.
- `sanitizer-options.ts`: DOMPurify options; links keep application schemes for the host's link policy.
- `sanitizer-options.test.ts`: sanitizer option units.
- `pass.test.ts`: cleanup ordering, late registration and reentrant disposal units.

## Services, events and settings

Injects `markdown` and `editor`; provides `render` (`into` for Markdown,
`insertHtml` for HTML that is not, both sanitized alike). Dispatches `render/preProcess` and
`render/postProcess` serially, and `render/fence` with bail semantics. No commands
or independent user settings. It declares `render/claimedHeight` (bail): Embeds
asks which plugin draws a remote image link as a frame of its own and how tall
that starts, Online Videos answers for a tweet. Render calls read `editor.strictLineBreaks`;
host-provided workspace trust controls remote content.

## Limits and differences from Obsidian

Rendering uses VS Code colors and host trust rules. All HTML is sanitized; scripts,
forms, objects, embeds and srcdoc are forbidden. External rendering integrations
use the public extension points; exact visual parity awaits owner comparison.
A raw image's `srcset` that names a file is dropped rather than resolved: the
image shows its `src` at every pixel density. A raw `<track>` path is not
resolved: a caption file is fetched same-origin, and the vault's files are
served from another origin.

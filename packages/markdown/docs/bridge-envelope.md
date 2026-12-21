# Bridge envelope

The Markdown editor and PDF reader can both hand a selection to an agent
using the same JSON format. This file is the
contract. The clipboard text in
[agent-handoff-format.md](agent-handoff-format.md) is unchanged and is not
this object.

The envelope is a **workbench protocol**. It is not note metadata and not
a shared Back/Forward history. Neither editor starts
an agent because an envelope was built.

## Commands

| Command | Who publishes it | When it is absent |
| --- | --- | --- |
| `vscodian.markdown.bridge.envelope` | Markdown bridge, hidden from the palette | The Markdown bridge is disabled |
| `vscodeEmbedPdf.bridge.envelope` | PDF agent bridge | The Markdown bridge returns `undefined` if it needs the PDF fallback |

`vscodian.markdown.bridge.envelope` returns one envelope for the active
Markdown selection, or asks the PDF command when this editor has no
selection. It takes no argument. The command does not open a chat.

VSCodian calls `vscodeEmbedPdf.bridge.envelope` unless the available command list
excludes it. If neither editor provides a selection or the PDF command
is unavailable, the result is `undefined`.

## Version 1

```json
{
  "version": 1,
  "producer": "markdown",
  "capturedAt": "2026-10-11T12:00:00.000Z",
  "source": {
    "identity": "notes/a.md",
    "kind": "file",
    "media": "markdown",
    "publishedAt": "2020-01-02T03:04:05Z",
    "title": "Attention"
  },
  "locator": {
    "durable": "@notes/a.md#3-5",
    "markdown": { "startLine": 3, "endLine": 5 }
  },
  "view": { "id": "panel-1" },
  "selection": { "text": "Selected", "sha256": "<64 hex>" },
  "revision": {
    "documentVersion": 4,
    "sourceSha256": "<64 hex>",
    "isDirty": false
  }
}
```

`producer` is `markdown` or `pdf`. `source.kind` is `file`, `untitled` or
`remote`. `source.media` is `markdown`, `pdf` or `other`.

Unknown `version` values fail closed (`unsupported-version`). Unknown
top-level fields are kept on `extra` so either extension can round-trip
them. Unknown nested fields are dropped. Earlier versions of VSCodian could
add a top-level `wiki` object; it is now an unknown field like any other.

## What is not the same thing

| Field | Means | Does not mean |
| --- | --- | --- |
| `locator.durable` | Reopens the spot after the view is gone. Markdown uses the LLM Wiki `@path#lines` form. PDF uses `path#page=N&viewrect=x,y,width,height`. | A panel id |
| `view.id` | The live editor panel. Required for an untitled note, which has no durable locator. | A path. It must not equal `locator.durable` |
| `capturedAt` | When this selection was taken, ISO-8601 | When the source was published |
| `source.publishedAt` | Frontmatter `published`, `date`, `captured` or `last_modified` | `generated.at`, and not `capturedAt` |
| `selection.sha256` | Hash of the selected text. 16 to 64 hex digits, stored lowercase | A hash of the file |
| `revision.sourceSha256` | Hash of the whole saved source | Present while `revision.isDirty` is true, or for an untitled note |

A saved file envelope includes `revision.sourceSha256`. A dirty file keeps
`locator.durable` and sets `revision.isDirty`, and omits the whole-source
hash, because the hash would not match disk. Clipboard `@path` text is
produced only for a saved file, so the line numbers match disk.

Hashes are SHA-256 of the UTF-8 text when this extension produces them
(`hostDocuments.fingerprint`). The shared handoff fixture's PDF prefix
`9f86d081884c7d65` is accepted.

## PDF locator

A PDF durable locator is the Source link target already copied by Agent
PDF Viewer:

```text
papers/attention.pdf#page=3&viewrect=72,83,134,21
```

`viewrect` is `x,y,width,height` in PDF points. Page navigation inside
Agent PDF Viewer is not this envelope and is not a shared history stack.

## Other consumers

- The PDF command returns its own selection and never calls the Markdown command back.
- **Browser Bridge** stays a Chrome-owned extension. It is not implemented
  here and does not share this process's navigation history.
- Cross-extension Back/Forward is not part of this envelope.

<p align="center">
  <img src="media/icon.png" alt="Faceted white quartz crystal" width="100">
</p>

<h1 align="center">VSCodian</h1>

<p align="center">
  <strong>Obsidian-style Markdown editing and a PDF reader for VS Code and Cursor.</strong><br>
  Write a note, follow an idea, and get back to the exact passage that inspired it.
</p>

<p align="center">
  <a href="#install">Install</a> &nbsp; · &nbsp;
  <a href="#projects">Projects</a> &nbsp; · &nbsp;
  <a href="#link-previews">Link previews</a> &nbsp; · &nbsp;
  <a href="#pdf-annotations">PDF annotations</a> &nbsp; · &nbsp;
  <a href="#agents">Agents</a> &nbsp; · &nbsp;
  <a href="#learn-more">User guide</a>
</p>

![VSCodian with linked Markdown notes and a PDF open side by side in VS Code](docs/media/notes-and-pdf.png)

Open a folder of Markdown files. As you type, formatting appears in place. Move the caret back to a link, heading or formula to edit its syntax. Your notes stay on disk as ordinary Markdown, with VS Code handling saves, undo and Git.

## Install

Install [VSCodian from the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=t04dj14n9.vscodian-editor) or search for `@id:t04dj14n9.vscodian-editor` in VS Code’s Extensions view. To install a downloaded package in VS Code or Cursor, run **Extensions: Install from VSIX…**.

**Moving from Lumière?** Disable Lumière before enabling VSCodian. Follow the [migration guide](docs/migration.md) to keep your editor settings and existing PDF annotations.

1. Open a folder or an existing Obsidian vault in the desktop editor.
2. Open a `.md` file. Use **Reopen Editor With…** to switch editors if you already have a file association.
3. Open a paper beside it with **Open With… → VSCodian PDF**.

[Build from source](#develop). Remote SSH and Dev Containers work with a Node extension host.

## Projects

![The Study plan map in VSCodian, with Projects and Outline open beside it](docs/media/projects.png)

Open **View: Show VSCodian** and expand **Projects**. Pick a project to check its overview, jump to its map, or open its tasks, todo list, log, decisions and facts. **Resources** opens the shared map. Individual notes stay inside the maps, so the sidebar stays short as the vault grows.

The view recognizes the [llm-wiki-para](https://github.com/t04dJ14n9/llm-wiki-para) folder layout. [See the expected paths](docs/guide.md#projects).

## Link previews

![Preview of a linked section about hexagonal ice, with the note outline on the left](docs/media/preview-section.png)

Hold **Ctrl** or **⌘** over a link. The card shows the destination and lets you scroll through the note, including long code blocks. A link to a heading or block shows just that section. Move into the card to keep it open, or press **Esc** to dismiss it.

| To do this | Use |
| --- | --- |
| Preview without holding a key | `vscodian.markdown.pagePreview.hoverWithoutModifier` |
| Preview from the keyboard | **Preview Link at Caret** |
| Follow a link | **Alt+Enter** or **Ctrl/⌘-click** |
| See which notes cite the current file | **Backlinks** in the VSCodian sidebar |

Run **View: Show VSCodian** to browse nested headings. The **Outline** shows `### Networking` as **Networking**. [Show this outline in Explorer](docs/guide.md#outline).

Explore further with tags, properties, embeds, the local graph and the quick switcher. [See all Markdown features](packages/markdown/CAPABILITIES.md).

## PDF annotations

Highlight a passage, attach a Markdown note, then choose **Copy Link for Notes**. Paste the quote and its link into your notes. Follow it back to the passage, or open the PDF’s backlinks to see every note that cites it.

By default, annotations live in `.vscodian/pdf-annotations`. Your PDF stays untouched until you explicitly save annotations into it. [PDF reader guide](packages/pdf/README.md).

## Agents

**Copy Link for Agents** pairs a quotation with a location an agent can reopen. Use it when a conversation depends on the exact wording.

| Selection | Example reference |
| --- | --- |
| Lines in a saved note | `@notes/review.md#12-18` |
| A passage in a paper | `@papers/recall.pdf#page=7` |

For a Git-backed vault with linked source notes, generated indexes and append-only project logs, see [llm-wiki-para](https://github.com/t04dJ14n9/llm-wiki-para).

## Compatibility

VSCodian implements Live Preview and Source mode. Obsidian community plugins, Canvas and Sync require Obsidian. The [user guide](docs/guide.md) covers [settings](docs/guide.md#settings), [Cursor](docs/guide.md#in-cursor) and [differences from Obsidian](docs/guide.md#differences-from-obsidian).

## Learn more

[Watch the four workflow demos](docs/guide.md#features) for writing, following links, reading a paper and sharing a passage.

| For | Read |
| --- | --- |
| What each Markdown plugin does and where it differs from Obsidian | [packages/markdown/CAPABILITIES.md](packages/markdown/CAPABILITIES.md) |
| The PDF reader in depth: controls, annotations, agent bridge | [packages/pdf/README.md](packages/pdf/README.md) |
| How the system is built | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| The Markdown editor's design | [packages/markdown/DESIGN.md](packages/markdown/DESIGN.md) |
| Writing a plugin for VSCodian as a separate extension | [packages/markdown/AGENT.md](packages/markdown/AGENT.md), [packages/markdown/API.md](packages/markdown/API.md) |
| Changes between releases | [CHANGELOG.md](CHANGELOG.md) |
| Working on this repository (contributors and coding agents) | [AGENTS.md](AGENTS.md) |

## Develop

```sh
pnpm install
pnpm build          # dist/: extension.js, markdown/, pdf/
pnpm check          # format, lint, types, unit tests, contributions
pnpm test:browser   # each product's Chromium suite
pnpm test:quality   # scroll smoothness and opening speed budgets
pnpm test:vscode    # real VS Code; VSCODE_EXECUTABLE=… to test Cursor
pnpm package        # the .vsix
```

This repository's `main` is the VS Code and Cursor extension only. The
desktop app, the web app, the iPad app and the DeepSeek Harness integration
are preserved, frozen, on the `hosts-snapshot-2026-11-21` branch
([docs/HOSTS_PLAN.md](docs/HOSTS_PLAN.md)).

## License

MIT. Bundled libraries and their licenses are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

VSCodian is not affiliated with or endorsed by Obsidian.

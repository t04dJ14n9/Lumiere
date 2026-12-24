# @workshop/agents

What VSCodian and VSCodian PDF hand to coding agents (Claude Code,
Codex, Cursor, VS Code chat), defined once for both:

- `src/handoff.ts`: the note reference and quoted payload Copy Link for Agents
  writes (`@notes/a.md#12-18`; a long selection is not quoted), and the `> `
  quote Copy Link for Notes shares, per
  [docs/agent-handoff-format.md](docs/agent-handoff-format.md).
- `src/link-context.ts`: masks the code, comments and HTML of a note so both
  products find the same Markdown links in it.
- `src/link-destination.ts`: how both products percent-encode a path or
  heading in a Markdown link's destination, encoding only what must be.
- `src/ide-context/`: the IDE context packet (active note or PDF, selection,
  open tabs, diagnostics): gathered, scrubbed, truncated and rendered, per
  [docs/ide-context-packet.md](docs/ide-context-packet.md).

Pure TypeScript: no DOM, VS Code or Node APIs (the products pass their host
APIs in). `test/fixtures` holds the contract fixtures both products test
against; `@workshop/agents/testing` exports an in-memory file system for
tests of the temp-file publishing.

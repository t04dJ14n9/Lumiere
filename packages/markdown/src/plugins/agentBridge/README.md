# Agent bridge (plugin id `agentBridge`; command Copy Link for Agents)

**Copy Link for Agents** copies the selected saved Markdown for an agent: an
LLM Wiki-compatible `@path#start-end` link, a blank line and the passage
quoted with `> `, so the agent both reads the exact words and can open the
note at that range. A passage over 1,000 characters is not quoted: the link
alone, which the agent opens to read it
([format](../../../../agents/docs/agent-handoff-format.md)). It opens a chat
only when the editor's own chat is the only agent installed, or when
`vscodian.markdown.copyLinkForAgent.target` forces one. Obsidian has no
built-in equivalent.

The separate Copy for Agent command (Mod+Alt+C, a title button and menu
items) was removed by owner decision: plain Ctrl/Cmd+C copies text. Nothing
was published, so the plugin was renamed from `copyForAgent` (and the
command from Ask Agent about Selection) with no migration, and the public API offers no agent methods or service.

## How it works

The host captures a flushed, version-checked selection from the requested panel.
Core selection snapshots retain host identity and convert normalized wire offsets
to original source offsets. Dirty notes offer Save and Copy, Copy Text Only or
Cancel; saving recaptures the selection. References use a workspace-relative
path for one local workspace and a full URI otherwise. `chat.ts` opens Cursor's
agent chat with the payload on the clipboard (Cursor offers no prefill), else
VS Code's chat with the payload prefilled and the question left to type (on
the clipboard instead if the open chat refuses it), else only copies; a case
that does not show the text ends in a notice saying what was copied (the link
and passage, or the link alone) and where it goes. Codex gets the same text as
an attached file, repeated a few times while its view loads; the repeats stop
when the plugin stops.

## Files

- `manifest.ts`: the Copy Link for Agents command and its editor context menu item.
- `protocol.ts`: validated interactive copy request.
- `reference.ts`: path policy and LLM Wiki reference formatting.
- `chat.ts`: picks the agent chat for Copy Link for Agents.
- `agent.ts`: `AgentHandoff`: snapshot validation, dirty prompt and chat hand-off
  (with its clipboard fallback).
- `host.ts`: resource-enabled panel handler lifetimes.
- `webview.ts`: command and contextual-widget menu contribution.

## Services, events and settings

Host provides no service, injecting `editors`, `selections` and the host services `hostCommands`, `clipboard`, `dialogs`, `settings`, `workspace` and `agentHost`;
webview injects `editor`, `commands`, `document`, `rpc` and `menu`. Host listens
to editor open/close and configuration changes; saving awaits
`document/willSave`. Webview contributes to `editor/selectionMenu`.
`plugins.agentBridge.enabled` defaults to true. Command: Copy Link for Agents
(no shortcut; selection menu, editor context menu and the diagram inspector's menu).
`vscodian.markdown.copyLinkForAgent.target` forces the agent.

Copy Link for Notes (a quote and a link that reopens the lines, for pasting
into a note) is not an agent feature, so it lives in the `editor` plugin and
shows with this plugin off; its menu item follows this one (`0_agent@2`).

## Limits and differences from Obsidian

An untitled document cannot supply a disk reference until saved and reopened as
a file; Copy Text Only works without a disk path. Only VSCodian panel
selections are supported. Saved line references do not export attachments,
snapshots or chat messages.

Static editor selection actions use VS Code's native webview context menu; table
actions continue through `editor/selectionMenu`. Copy Link for Agents is always
prepended so it ranks first in that menu, and the native item uses menu group
`0_agent@1` (ahead of Selection Actions).

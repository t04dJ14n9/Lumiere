/**
 * The agent targets the `vscodian.pdf.copyLinkForAgent.target` setting can
 * name. Send IDE Context reads it (see packages/agents/src/ide-context); Copy
 * Link for Agents only copies, so it never opens one of these.
 */
export type AgentTarget =
  "cursor" | "chat" | "claudeCode" | "codex" | "clipboard";

/** The `vscodian.pdf.copyLinkForAgent.target` setting: `auto` or one target. */
export type AgentTargetSetting = "auto" | AgentTarget;

export const AGENT_COMMANDS = {
  claudeCodeOpen: "claude-vscode.editor.open",
  codexOpen: "chatgpt.openSidebar",
  codexAddFile: "chatgpt.addFileToThread",
} as const;

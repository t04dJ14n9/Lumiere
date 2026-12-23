import type { MarkdownIt, StateCore, Token } from "markdown-it";
import { attr } from "./helpers";
import { t } from "@workshop/l10n";
/**
 * Only the first line of a task's heading text is a heading, as in the note:
 * the later lines get a plain label of their own.
 */
function endHeadingAtBreak(
  state: StateCore,
  children: Token[],
  heading: string,
): void {
  if (!heading) {
    return;
  }
  const at = children.findIndex(
    (child) =>
      child.level === 0 &&
      (child.type === "softbreak" || child.type === "hardbreak"),
  );
  if (at === -1) {
    return;
  }
  const end = new state.Token("html_inline", "", 0);
  end.content = "</span>";
  const rest = new state.Token("html_inline", "", 0);
  rest.content = '<span class="task-label">';
  children.splice(at, 1, end, children[at]!, rest);
}

export function tasks(md: MarkdownIt): void {
  md.core.ruler.after("inline", "tasks", (state) => {
    for (let index = 0; index < state.tokens.length; index++) {
      const token = state.tokens[index]!;
      if (
        token.type === "inline" &&
        state.tokens[index - 2]?.type === "list_item_open"
      ) {
        const first = token.children?.[0];
        const task =
          first?.type === "text" ? /^\[([^\]])\] /.exec(first.content) : null;
        if (task && first) {
          const checkbox = new state.Token("html_inline", "", 0);
          checkbox.content = `<input type="checkbox"${attr("data-task", task[1])}${attr("data-line", token.map?.[0])}${attr("aria-label", t("Task"))}${task[1] === " " ? "" : " checked"}> `;
          const label = new state.Token("html_inline", "", 0);
          const endLabel = new state.Token("html_inline", "", 0);
          endLabel.content = "</span>";
          // `# Title` after the box looks like a heading (`markdown/tasks.ts`).
          const text = first.content.slice(task[0].length);
          const hashes = /^(#{1,6}) +/.exec(text);
          const heading = hashes ? ` md-h${hashes[1]!.length}` : "";
          label.content = `<span class="task-label${heading}">`;
          first.content = text.slice(hashes?.[0].length ?? 0);
          token.children!.unshift(checkbox, label);
          token.children!.push(endLabel);
          endHeadingAtBreak(state, token.children!, heading);
          state.tokens[index - 2]!.attrJoin("class", "task-list-item");
          state.tokens[index - 2]!.attrSet("data-task", task[1]!);
        }
      }
    }
  });
}

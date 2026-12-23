import type { Context } from "@workshop/core";
import type {} from "../suggest/api";
import { protocol as suggestions } from "../suggest/protocol";
import { protocol } from "./protocol";
import type { ValueSources } from "./value-choices";

export function rpcValueSources(ctx: Context): ValueSources {
  return {
    values: (key) => ctx.rpc.call(protocol, "values", { key }),
    tags: async (query) => {
      const tags = await ctx.rpc.call(suggestions, "query", {
        kind: "tag",
        query,
      });
      return tags.map((tag) => tag.label);
    },
    links: async (text, caret) => {
      const links = (await ctx.suggest?.complete(text, caret)) ?? [];
      return links.map(({ label, detail, enter, tab }) => ({
        label,
        detail,
        ...enter,
        completion: tab,
      }));
    },
  };
}

import type { Plugin } from "@workshop/core";
import { t } from "@workshop/l10n";
import type { PanelShell } from "../../shared/host";
import { protocol } from "./protocol";
import { calloutRows } from "./rows";

/** Change Callout Type's list is VS Code's quick pick. */
export const calloutsHost: Plugin<{ panel: PanelShell }> = {
  name: "callouts",
  inject: { required: ["rpc", "dialogs"] },
  apply(ctx) {
    ctx.effect(() =>
      ctx.rpc.handle(protocol, "pickType", async ({ current }) => {
        const picked = await ctx.dialogs.pick({
          placeholder: t("Callout type..."),
          items: (query) => calloutRows(query, current),
        });
        return picked?.item?.value ?? {};
      }),
    );
  },
};

import type { Context } from "@workshop/core";
import { missingNoteFile } from "../../shared/link-location";
import type { Vault } from "../vault/api";
import { unresolvedName } from "./neighbourhood";

export interface DotClick {
  vault: Vault;
  nodeId: string;
  /** Ctrl, Cmd or middle click: a tab of its own. */
  newTab?: boolean | undefined;
}

/**
 * Open the file a dot stands for. A missing note is made first, as a click on
 * a missing link in a note makes it, with no note to be relative to: a link
 * with folders from the vault root, a bare name where new notes go.
 */
export async function openDot(ctx: Context, click: DotClick): Promise<boolean> {
  const { vault } = click;
  const name = unresolvedName(click.nodeId);
  try {
    const uri =
      name === undefined
        ? vault.index.file(click.nodeId)?.uri
        : await missingNote(ctx, vault, name);
    if (!uri) {
      return false;
    }
    await ctx.vaults.open(uri, click.newTab ? { tab: true } : undefined);
    return true;
  } catch (error) {
    // A name the disk refuses, say: the page has nowhere to show why.
    ctx.logger.error("Vault graph could not open a note", error);
    ctx.dialogs.error(error instanceof Error ? error.message : String(error));
    return false;
  }
}

async function missingNote(
  ctx: Context,
  vault: Vault,
  name: string,
): Promise<string | undefined> {
  // A note the listing has yet to reach must not get an empty namesake.
  await vault.listed();
  const root = vault.index.root;
  return (
    vault.index.resolveLink(name, "")?.uri ??
    ctx.navigation.resolve({
      root,
      source: `${root}/`,
      path: missingNoteFile(name),
      create: true,
      folderNote: "",
    })
  );
}

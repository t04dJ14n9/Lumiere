import { contributionId } from "../../shared/setting-schema";

export const VIEW_ID = contributionId("footnotesView");
export const SHOW_COMMAND = `${VIEW_ID}.show`;
/** A row's click; not contributed, so it is not in the Command Palette. */
export const OPEN_COMMAND = `${VIEW_ID}.open`;

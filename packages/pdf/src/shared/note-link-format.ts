/** What `vscodian.pdf.noteLinkFormat` can be (`note-link-text.ts` writes each). */
export const NOTE_LINK_FORMATS = ["quote", "callout", "link"] as const;
export type NoteLinkFormat = (typeof NOTE_LINK_FORMATS)[number];

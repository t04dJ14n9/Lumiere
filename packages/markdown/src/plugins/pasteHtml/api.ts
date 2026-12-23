export interface PasteData {
  text: string;
  html: string;
}
declare module "@workshop/core" {
  interface Events {
    /** @mode bail */ "paste/claim": (event: Event) => boolean | undefined;
    /** @mode pipeline */ "paste/transform": (
      data: PasteData,
    ) => PasteData | Promise<PasteData>;
  }
}

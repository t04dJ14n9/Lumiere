/**
 * A `bookmarks.json` with every item type, in the shape Obsidian 1.15 is
 * believed to write (unverified: not saved from a running Obsidian; see
 * docs/PARITY.md, "Bookmarks"). `JSON.stringify(_, null, 2)`, as Obsidian
 * saves its config files.
 */
export const SAMPLE = {
  items: [
    { type: "file", ctime: 1700000000001, path: "Notes/Plan.md" },
    {
      type: "file",
      ctime: 1700000000002,
      path: "Notes/Plan.md",
      subpath: "#Goals",
    },
    {
      type: "file",
      ctime: 1700000000003,
      path: "Notes/Plan.md",
      subpath: "#^a1b2c3",
      title: "The key paragraph",
    },
    { type: "folder", ctime: 1700000000004, path: "Projects" },
    { type: "search", ctime: 1700000000005, query: "tag:#todo" },
    {
      type: "graph",
      ctime: 1700000000006,
      title: "Project graph",
      options: { search: "path:Projects", showTags: false },
    },
    {
      type: "url",
      ctime: 1700000000007,
      url: "https://obsidian.md",
      title: "Obsidian",
    },
    {
      type: "group",
      ctime: 1700000000008,
      title: "Reading",
      items: [
        { type: "file", ctime: 1700000000009, path: "Books/Dune.pdf" },
        {
          type: "group",
          ctime: 1700000000010,
          title: "Later",
          items: [{ type: "file", ctime: 1700000000011, path: "Later.md" }],
        },
      ],
    },
    { type: "canvas-card", ctime: 1700000000012, future: true },
  ],
};

export const SAMPLE_TEXT = JSON.stringify(SAMPLE, null, 2);

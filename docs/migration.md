# Moving from Lumière to VSCodian

Use one extension at a time. Existing Markdown files and PDFs need no conversion. To carry over settings, change the prefix `lumiere.` to `vscodian.` and update the corresponding IDs inside `workbench.editorAssociations`.

```json
{
  "workbench.editorAssociations": {
    "*.md": "vscodian.markdown.editor",
    "*.markdown": "vscodian.markdown.editor",
    "*.pdf": "vscodian.pdf.viewer"
  },
  "vscodian.pdf.annotations.folder": ".lumiere/pdf-annotations"
}
```

The last line keeps existing sidecar files in place. **If you already chose another folder, keep that path.** For example, a vault using `.wiki/pdf-annotations` should continue using it.

<details>
<summary>Generate a settings copy from a local checkout</summary>

After `pnpm install`, run the following with the path to your user or workspace `settings.json`. Review the new file before applying it.

```sh
pnpm exec tsx scripts/migrate-settings.ts /path/to/settings.json settings.vscodian.json --keep-annotations
```

The helper preserves comments and custom annotation locations, rejects conflicting names and refuses to overwrite a file. Omit `--keep-annotations` to use the new default for a fresh vault. Review custom shortcuts and extension dependencies separately.

</details>

// Check the original split outputs, before the build folds them together.
// Count only code present in a fetched file; type-only and tree-shaken imports
// cost nothing, and dynamic imports have their own outputs.
export function checkFirstViewInputs(metafile, entryGraph, viewGraph) {
  for (const file of new Set([...entryGraph, ...viewGraph])) {
    const forbidden = entryGraph.has(file)
      ? ["yaml", "markdown-it", "@codemirror/autocomplete"]
      : ["yaml", "markdown-it"];
    for (const [input, { bytesInOutput }] of Object.entries(
      metafile.outputs[file].inputs,
    )) {
      const normalized = "/" + input.replaceAll("\\", "/");
      if (
        bytesInOutput &&
        forbidden.some((name) => normalized.includes(`/node_modules/${name}/`))
      ) {
        throw new Error(`Plain-note first view includes ${input} in ${file}`);
      }
    }
  }
}

- Markdown: opening a note no longer draws every block again. The host's
  answers about property types and whether the Properties block is
  collapsed redrew all blocks, twice, on every open, even when they matched
  what the editor already held and even in a note without properties. An
  answer that matches is now ignored, and one that differs (a vault with
  property types, a block stored collapsed) changes only the Properties
  block; a block stored collapsed is drawn collapsed from the start.
  Collapsing or expanding the Properties block, or a change of the vault's
  property types, no longer draws every block again either.

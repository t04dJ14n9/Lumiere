- Fixed: a label selected in a rendered Mermaid diagram stayed selected when
  the caret moved. Arrow, Home, End and Page keys were dropped while the
  browser's selection sat in the diagram, and a Vim motion moved the caret
  but the remembered label was put back, so two selections showed at once.
  A caret key now lets the label go first, and any move of the editor's own
  selection forgets it.
- Fixed: right-clicking blank space in a Mermaid diagram still offered Copy
  link to this after the label selection was cleared.

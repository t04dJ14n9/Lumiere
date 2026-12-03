- Fixed: **Copy link to this** on text selected in a rendered Mermaid
  diagram copied nothing. CodeMirror ignores a selection inside a widget,
  so `captureSelection` returned its caret (often empty). Opening the
  command palette, or a CodeMirror update, can also clear that typographic
  selection before the command runs. The diagrams plugin now answers
  `editor/projectDiagramSelection`: the selected label's source when it is
  written once in the fence (whitespace ignored, as Mermaid draws a wrapped
  label's lines with no space between), else the diagram's whole source
  (also when the selection touches more than one node, as a mindmap's
  neighbouring lines would otherwise match narrowly), and remembers that
  mapping if the live DOM selection is later cleared, until the reader
  clicks elsewhere. Copy link and agent captures use that projection;
  **Insert Template**, Insert current date/time, **Go to Line** and every
  other command use the editor's real selection and caret. A fence inside a
  blockquote or list item spans every `CodeText` child, so a later-line
  label still maps to its source.

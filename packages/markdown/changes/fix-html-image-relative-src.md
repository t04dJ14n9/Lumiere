- Fixed: a raw HTML image whose `src` is a path, such as a README's
  `<p align="center"><img src="figures/a.png"></p>`, shows from the note's
  folder as a Markdown image does, instead of as a broken image. A `srcset`
  that names a file no longer hides it.
- Fixed: a raw HTML `<video>`, `<audio>`, `<source>` or `<track>` whose path
  names a file, and a `<video>`'s `poster`, load from the note's folder, with
  the element's own controls and attributes kept.
- Changed: an image's `−`, zoom, `+`, **Fit** and **Inspect** buttons look as
  they do on a Mermaid diagram: separate bordered buttons, Inspect by name
  (`⤢` on an image under 72 px).

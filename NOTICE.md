# Attribution & License Notice

TeXMesh is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** (see `LICENSE`).

This project incorporates and adapts LaTeX/BibTeX language parsing, log parsing, and SyncTeX parsing components derived from **Overleaf Community Edition** (https://github.com/overleaf/overleaf), which is copyright Overleaf / ShareLaTeX contributors and licensed under the GNU Affero General Public License v3.0:

- `packages/latex-core/src/lezer-latex/` (`latex.grammar`, `tokens.mjs`)
- `packages/latex-core/src/lezer-bibtex/` (`bibtex.grammar`, `highlight.mjs`, `tokens.mjs`)
- `packages/latex-core/src/log-parser/` (`latex-log-parser.ts`, `bib-log-parser.ts`)
- `packages/latex-core/src/synctex/synctex-parser.ts` (adapted from `services/clsi/app/js/SynctexOutputParser.js`)
- `packages/latex-core/src/language/` (adapted from Overleaf CodeMirror 6 LaTeX/BibTeX language definitions)

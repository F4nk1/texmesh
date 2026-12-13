# Componente: `@texmesh/latex-core`

**Ubicación:** `packages/latex-core/`  
**Licencia:** GNU AGPLv3 (incluye módulos extraídos y adaptados de Overleaf Community Edition; ver `NOTICE.md`).

Concentra toda la inteligencia específica de **LaTeX**, **BibTeX**, **logs de compilación** y **SyncTeX** en un paquete limpio y desacoplado de la infraestructura legacy de Overleaf.

---

## Módulos

### 1. Gramáticas Lezer (`src/lezer-latex/` y `src/lezer-bibtex/`)
- Extraídas de Overleaf CE (`latex.grammar`, `bibtex.grammar` y sus tokenizadores personalizados `tokens.mjs`).
- El script `scripts/generate-grammars.mjs` usa `@lezer/generator` para generar los parsers incrementales ES (`latex.mjs`, `bibtex.mjs`) y sus definiciones de tipos (`.d.mts`) en tiempo de build.
- Permiten resaltado sintáctico y plegado (*code folding*) en tiempo real incluso en archivos `.tex` extensos.

### 2. Soporte de Lenguaje CodeMirror 6 (`src/language/`)
- **`latex.ts`:**
  - `LaTeXLanguage`: configuración completa de `LRLanguage`, `styleTags`, `foldNodeProp` (secciones, entornos, grupos y comentarios `% { ... % }`) y cierre de delimitadores (`close-bracket-config.ts`).
  - `latexSupport({ getLabels, getBibKeys })`: autocompletado inteligente de comandos/entornos comunes (`\section`, `\begin{figure}`, `\begin{equation}`, etc.), etiquetas `\ref{...}` y claves bibliográficas `\cite{...}`.
  - `extractLatexOutline(source)`: recorre el árbol sintáctico de Lezer (ignorando comentarios y bloques verbatim) para construir el esquema navegable de `\part`, `\chapter`, `\section`, `\subsection`, `\subsubsection` y `\paragraph` con línea exacta.
  - `extractLatexLabels(source)`: extrae todas las claves `\label{...}` del documento.
- **`bibtex.ts`:**
  - `BibTeXLanguage` y `bibtexSupport()`: resaltado + snippets para `@article`, `@inproceedings`, `@book` y `@misc`.
  - `extractBibKeys(source)`: extrae las claves de cita de cualquier archivo `.bib`.

### 3. Parsers de Logs (`src/log-parser/`)
- `latex-log-parser.ts` (`LatexLogParser`): parsea logs de `pdflatex`/`xelatex`/`lualatex` separando `errors`, `warnings` y `typesetting` con archivo y línea exacta.
- `bib-log-parser.ts` (`BibLogParser`): parsea salidas de **BibTeX** y **Biber**.

### 4. Parser SyncTeX (`src/synctex/synctex-parser.ts`)
- Portado a TypeScript puro (sin `node:path`) para funcionar tanto en backend como en navegador:
  - `parseSynctexViewOutput(output)` → `SynctexForwardBox[]` (`page`, `h`, `v`, `width`, `height`).
  - `parseSynctexEditOutput(output, baseDir)` → `SynctexInverseLocation[]` (`file`, `line`, `column`).

---

## Comandos
```bash
npm run generate:grammars -w @texmesh/latex-core
npm run test -w @texmesh/latex-core
```

Siguiente componente: [`@texmesh/edge`](./edge.md)

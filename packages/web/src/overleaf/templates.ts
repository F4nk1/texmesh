import type { LatexCompiler, UiLocale } from '@texmesh/protocol';

export interface LatexStarterTemplate {
  id: 'blank' | 'article' | 'beamer' | 'ieee' | 'thesis';
  icon: string;
  compiler: LatexCompiler;
  mainFile: string;
  title: Record<UiLocale, string>;
  description: Record<UiLocale, string>;
  buildFiles: (projectTitle: string, authorName: string) => Record<string, string>;
}

function escapeTexText(s: string): string {
  return s.replace(/[\\{}$&#^_%~]/g, ' ').trim() || 'Untitled Document';
}

export const LATEX_TEMPLATES: LatexStarterTemplate[] = [
  {
    id: 'blank',
    icon: 'description',
    compiler: 'pdflatex',
    mainFile: 'main.tex',
    title: {
      es: 'Proyecto en blanco',
      en: 'Blank Project',
    },
    description: {
      es: 'Documento LaTeX minimalista con bibliografía BibTeX listo para escribir.',
      en: 'Clean minimal LaTeX article with BibTeX references ready to write.',
    },
    buildFiles: (rawTitle, rawAuthor) => {
      const title = escapeTexText(rawTitle);
      const author = escapeTexText(rawAuthor);
      return {
        'main.tex': `\\documentclass[11pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{hyperref}

\\title{${title}}
\\author{${author}}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Introduction}
Welcome to \\textbf{TeXMesh}! Write your \\LaTeX{} content here and cite references such as~\\cite{lamport1994}.

\\[
  \\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
\\]

\\bibliographystyle{plain}
\\bibliography{references}
\\end{document}
`,
        'references.bib': `@book{lamport1994,
  author    = {Leslie Lamport},
  title     = {LaTeX: A Document Preparation System},
  publisher = {Addison-Wesley},
  year      = {1994}
}
`,
      };
    },
  },
  {
    id: 'article',
    icon: 'article',
    compiler: 'pdflatex',
    mainFile: 'main.tex',
    title: {
      es: 'Artículo académico',
      en: 'Academic Article',
    },
    description: {
      es: 'Estructura modular con resumen, teoremas, ecuaciones numeradas, tablas y secciones separadas.',
      en: 'Modular research paper with abstract, theorems, numbered equations, tables, and subfiles.',
    },
    buildFiles: (rawTitle, rawAuthor) => {
      const title = escapeTexText(rawTitle);
      const author = escapeTexText(rawAuthor);
      return {
        'main.tex': `\\documentclass[11pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[margin=2.5cm]{geometry}
\\usepackage{amsmath,amssymb,amsthm}
\\usepackage{booktabs}
\\usepackage{graphicx}
\\usepackage{hyperref}

\\newtheorem{theorem}{Theorem}[section]

\\title{\\textbf{${title}}}
\\author{${author}}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
This paper presents a structured academic template in \\textbf{TeXMesh} featuring modular sections, mathematical environments, cross-references, and bibliographic citations~\\cite{knuth1984,lamport1994}.
\\end{abstract}

\\input{sections/introduction}
\\input{sections/methodology}

\\bibliographystyle{plain}
\\bibliography{references}
\\end{document}
`,
        'sections/introduction.tex': `\\section{Introduction}
\\label{sec:intro}

Collaborative scientific writing benefits from deterministic typesetting and Local-First synchronization~\\cite{knuth1984}. As shown in Section~\\ref{sec:method}, we evaluate performance metrics in Table~\\ref{tab:metrics}.

\\begin{theorem}[Gaussian Integral]
\\label{thm:gauss}
For every $\\alpha > 0$, the improper integral converges to:
\\begin{equation}
  \\label{eq:gauss}
  \\int_{-\\infty}^{\\infty} e^{-\\alpha x^2}\\,dx = \\sqrt{\\frac{\\pi}{\\alpha}}.
\\end{equation}
\\end{theorem}
`,
        'sections/methodology.tex': `\\section{Methodology and Results}
\\label{sec:method}

Using Equation~\\eqref{eq:gauss} from Theorem~\\ref{thm:gauss}, we summarize benchmark measurements below:

\\begin{table}[htbp]
  \\centering
  \\caption{Comparison of synchronization latency across cluster topologies.}
  \\label{tab:metrics}
  \\begin{tabular}{lccc}
    \\toprule
    Topology & Latency (ms) & Offline Capable & Failover \\\\
    \\midrule
    Centralized Cloud & 84.2 & No & Manual \\\\
    TeXMesh Local-First & 4.8 & Yes & Automatic \\\\
    \\bottomrule
  \\end{tabular}
\\end{table}
`,
        'references.bib': `@book{knuth1984,
  author    = {Donald E. Knuth},
  title     = {The TeXbook},
  publisher = {Addison-Wesley},
  year      = {1984}
}

@book{lamport1994,
  author    = {Leslie Lamport},
  title     = {LaTeX: A Document Preparation System},
  publisher = {Addison-Wesley},
  year      = {1994}
}
`,
      };
    },
  },
  {
    id: 'beamer',
    icon: 'slideshow',
    compiler: 'pdflatex',
    mainFile: 'main.tex',
    title: {
      es: 'Presentación Beamer',
      en: 'Beamer Presentation',
    },
    description: {
      es: 'Diapositivas panorámicas 16:9 con tema Madrid, columnas, bloques y ecuaciones.',
      en: 'Widescreen 16:9 slide deck with Madrid theme, two-column layouts, alert blocks, and math.',
    },
    buildFiles: (rawTitle, rawAuthor) => {
      const title = escapeTexText(rawTitle);
      const author = escapeTexText(rawAuthor);
      return {
        'main.tex': `\\documentclass[aspectratio=169,11pt]{beamer}
\\usetheme{Madrid}
\\usecolortheme{default}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage{amsmath,amssymb}
\\usepackage{booktabs}

\\title{${title}}
\\subtitle{Collaborative Presentation Deck}
\\author{${author}}
\\institute{TeXMesh Research Group}
\\date{\\today}

\\begin{document}

\\begin{frame}
  \\titlepage
\\end{frame}

\\begin{frame}{Outline}
  \\tableofcontents
\\end{frame}

\\section{Motivation}
\\begin{frame}{Key Highlights}
  \\begin{columns}[T]
    \\begin{column}{0.48\\textwidth}
      \\begin{block}{Local-First Architecture}
        \\begin{itemize}
          \\item Real-time Yjs CRDT collaboration
          \\item Offline IndexedDB persistence
          \\item Automatic leader failover
        \\end{itemize}
      \\end{block}
    \\end{column}
    \\begin{column}{0.48\\textwidth}
      \\begin{exampleblock}{Mathematical Rigor}
        \\[
          \\nabla \\times \\mathbf{E} = -\\frac{\\partial \\mathbf{B}}{\\partial t}
        \\]
      \\end{exampleblock}
    \\end{column}
  \\end{columns}
\\end{frame}

\\section{Summary}
\\begin{frame}{Summary \\& References}
  \\begin{alertblock}{Takeaway}
    Double-click any slide text in the PDF viewer to jump directly to its \\LaTeX{} line via SyncTeX~\\cite{lamport1994}.
  \\end{alertblock}
  \\vfill
  \\bibliographystyle{plain}
  \\bibliography{references}
\\end{frame}

\\end{document}
`,
        'references.bib': `@book{lamport1994,
  author    = {Leslie Lamport},
  title     = {LaTeX: A Document Preparation System},
  publisher = {Addison-Wesley},
  year      = {1994}
}
`,
      };
    },
  },
  {
    id: 'ieee',
    icon: 'view_column_2',
    compiler: 'pdflatex',
    mainFile: 'main.tex',
    title: {
      es: 'Paper de conferencia (2 columnas)',
      en: 'Two-Column Conference Paper',
    },
    description: {
      es: 'Formato compacto a dos columnas estilo IEEE/ACM con palabras clave, ecuaciones y tablas.',
      en: 'Compact IEEE/ACM-style two-column conference layout with abstract, keywords, math, and tables.',
    },
    buildFiles: (rawTitle, rawAuthor) => {
      const title = escapeTexText(rawTitle);
      const author = escapeTexText(rawAuthor);
      return {
        'main.tex': `\\documentclass[10pt,twocolumn,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[top=1.9cm,bottom=2.2cm,left=1.6cm,right=1.6cm,columnsep=0.65cm]{geometry}
\\usepackage{amsmath,amssymb}
\\usepackage{booktabs}
\\usepackage{graphicx}
\\usepackage{hyperref}

\\title{\\Large\\bfseries ${title}}
\\author{\\normalsize ${author}\\\\
\\small Department of Computer Science}
\\date{}

\\begin{document}
\\maketitle

\\begin{abstract}
\\noindent\\textbf{Abstract---}We present a resilient distributed system for real-time document editing and compilation. Experimental evaluation confirms sub-10\\,ms local responsiveness and seamless failover~\\cite{shapiro2011}.
\\end{abstract}

\\vspace{4pt}
\\noindent\\small\\textbf{\\textit{Keywords---}}CRDT, Distributed Systems, \\LaTeX{}, SyncTeX.
\\normalsize

\\section{Introduction}
Modern scientific teams require both low-latency collaboration and full ownership of their manuscripts~\\cite{shapiro2011}. In a two-column conference layout, equations such as
\\begin{equation}
  \\mathcal{L}(\\theta) = \\frac{1}{N}\\sum_{i=1}^{N} \\|f_\\theta(x_i) - y_i\\|_2^2
  \\label{eq:loss}
\\end{equation}
fit cleanly within column bounds.

\\section{Evaluation}
Equation~\\eqref{eq:loss} converges rapidly across all tested benchmarks:

\\begin{table}[htbp]
  \\centering
  \\caption{Throughput Summary}
  \\label{tab:bench}
  \\begin{tabular}{lcc}
    \\toprule
    Engine & Ops/sec & Memory \\\\
    \\midrule
    Yjs CRDT & 142,000 & 18 MB \\\\
    OT Baseline & 31,500 & 64 MB \\\\
    \\bottomrule
  \\end{tabular}
\\end{table}

\\section{Conclusion}
Two-column manuscripts compile cleanly with full bidirectional SyncTeX support.

\\bibliographystyle{unsrt}
\\bibliography{references}
\\end{document}
`,
        'references.bib': `@inproceedings{shapiro2011,
  author    = {Marc Shapiro and Nuno Pregui{\\c{c}}a and Carlos Baquero and Marek Zawirski},
  title     = {Conflict-Free Replicated Data Types},
  booktitle = {Symposium on Self-Stabilizing Systems (SSS)},
  year      = {2011}
}
`,
      };
    },
  },
  {
    id: 'thesis',
    icon: 'menu_book',
    compiler: 'pdflatex',
    mainFile: 'main.tex',
    title: {
      es: 'Tesis / Libro por capítulos',
      en: 'Thesis / Multi-Chapter Book',
    },
    description: {
      es: 'Clase report con portada, índice general, capítulos independientes y bibliografía.',
      en: 'Multi-chapter report with title page, table of contents, chapter files, and bibliography.',
    },
    buildFiles: (rawTitle, rawAuthor) => {
      const title = escapeTexText(rawTitle);
      const author = escapeTexText(rawAuthor);
      return {
        'main.tex': `\\documentclass[12pt,a4paper]{report}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[margin=2.8cm]{geometry}
\\usepackage{amsmath,amssymb}
\\usepackage{booktabs}
\\usepackage{graphicx}
\\usepackage{hyperref}

\\title{\\Huge\\bfseries ${title}\\\\[0.6em]
\\large Doctoral / Master's Thesis}
\\author{${author}}
\\date{\\today}

\\begin{document}
\\maketitle
\\tableofcontents

\\input{chapters/chapter1}
\\input{chapters/chapter2}

\\bibliographystyle{plain}
\\bibliography{references}
\\end{document}
`,
        'chapters/chapter1.tex': `\\chapter{Introduction}
\\label{chap:intro}

This thesis investigates reliable collaborative authoring systems~\\cite{lamport1994}. Chapter~\\ref{chap:background} develops the theoretical framework.

\\section{Problem Statement}
Traditional cloud editors become unavailable during network partitions.

\\section{Contributions}
\\begin{enumerate}
  \\item Offline-capable Yjs document synchronization.
  \\item Dynamic N-host leader election and delegated TeX compilation.
\\end{enumerate}
`,
        'chapters/chapter2.tex': `\\chapter{Theoretical Background}
\\label{chap:background}

Building on Chapter~\\ref{chap:intro}, let $(S, \\sqcup)$ denote a join-semilattice where state merges satisfy associativity, commutativity, and idempotence:
\\[
  s_1 \\sqcup s_2 = s_2 \\sqcup s_1, \\qquad s \\sqcup s = s.
\\]
`,
        'references.bib': `@book{lamport1994,
  author    = {Leslie Lamport},
  title     = {LaTeX: A Document Preparation System},
  publisher = {Addison-Wesley},
  year      = {1994}
}
`,
      };
    },
  },
];

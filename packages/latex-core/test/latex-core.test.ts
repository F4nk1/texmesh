import { describe, expect, it } from 'vitest';
import {
  LatexLogParser,
  BibLogParser,
  explainLatexLogEntry,
  parseSynctexViewOutput,
  parseSynctexEditOutput,
  latexParser,
  bibtexParser,
  extractLatexOutline,
  extractProjectOutline,
  buildOutlineTree,
  extractLatexLabels,
  extractBibKeys,
  extractBibEntries,
  lintLatexSource,
  lintBibtexSource,
  countLatexWords,
  renderLatexMathToMathML,
  findMathExpressionAtOffset,
} from '../src/index.js';

describe('@texmesh/latex-core', () => {
  it('parses LaTeX documents, handles nested braces in outline, builds multi-file hierarchy, and ignores commented labels', () => {
    const tex = `\\documentclass{article}
\\begin{document}
% \\section{Comentario ignorado}
% \\label{sec:commented}
\\section{Introducción a \\textbf{TeXMesh} y CRDTs}
\\label{sec:intro}
Texto con ecuación $E = mc^2$.
\\input{chapters/arch}
\\end{document}
`;
    const subTex = `\\subsection{Arquitectura Distribuida}
\\label{sec:arch}
`;
    const tree = latexParser.parse(tex);
    expect(tree.length).toBe(tex.length);

    const outline = extractProjectOutline({ 'main.tex': tex, 'chapters/arch.tex': subTex }, 'main.tex');
    expect(outline).toHaveLength(2);
    expect(outline[0]).toMatchObject({
      command: 'section',
      title: 'Introducción a TeXMesh y CRDTs',
      filePath: 'main.tex',
    });
    expect(outline[1]).toMatchObject({
      command: 'subsection',
      title: 'Arquitectura Distribuida',
      filePath: 'chapters/arch.tex',
    });

    const treeNodes = buildOutlineTree(outline);
    expect(treeNodes).toHaveLength(1);
    expect(treeNodes[0]?.children).toHaveLength(1);

    const labels = extractLatexLabels(tex);
    expect(labels).toEqual(['sec:intro']);
  });

  it('parses BibTeX files, extracts rich metadata, and ignores commented entries', () => {
    const bib = `% @article{old_deleted, author={Ghost}, year={1900}}
@article{knuth1984,
  author = {Donald E. Knuth},
  title = {Literate Programming},
  journal = {The Computer Journal},
  year = {1984}
}
@inproceedings{lamport1978,
  author = {Leslie Lamport},
  title = {Time, Clocks, and the Ordering of Events},
  year = {1978}
}
`;
    const tree = bibtexParser.parse(bib);
    expect(tree.length).toBe(bib.length);
    expect(extractBibKeys(bib)).toEqual(['knuth1984', 'lamport1978']);
    const entries = extractBibEntries(bib, 'refs.bib');
    expect(entries[0]).toMatchObject({
      key: 'knuth1984',
      author: 'Donald E. Knuth',
      title: 'Literate Programming',
      year: '1984',
      file: 'refs.bib',
    });
  });

  it('parses LaTeX/BibTeX compilation logs and generates bilingual human-readable explanations with package suggestions', () => {
    const sampleLog = `This is pdfTeX, Version 3.141592653
(./main.tex
LaTeX2e <2025-06-01>
! Undefined control sequence.
l.12 \\toprule

LaTeX Warning: Reference \`sec:missing' on page 1 undefined on input line 15.
)

=== BibTeX / Biber Log (.blg) ===
[0] Config.pm:307> INFO - This is Biber 2.19
[12] Utils.pm:395> WARN - Duplicate entry key: 'knuth1984' in file 'my-refs.bib'
[18] Utils.pm:410> ERROR - BibTeX subsystem: /tmp/my-refs.bib_123.utf8, line 8, syntax error`;

    const parsed = new LatexLogParser(sampleLog).parse();
    expect(parsed.errors.length).toBeGreaterThanOrEqual(1);
    const hintEs = explainLatexLogEntry(parsed.errors[0]!.message, parsed.errors[0]!.raw, 'es');
    expect(hintEs?.suggestedPackage).toBe('booktabs');
    expect(hintEs?.suggestedCommand).toBe('\\usepackage{booktabs}');
    const hintEn = explainLatexLogEntry(parsed.errors[0]!.message, parsed.errors[0]!.raw, 'en');
    expect(hintEn?.improvedTitle).toContain('Missing \\usepackage{booktabs}');

    const parsedBib = new BibLogParser(sampleLog).parse();
    expect(parsedBib.warnings.length).toBeGreaterThanOrEqual(1);
    expect(parsedBib.errors[0]?.file).toBe('my-refs.bib');

    // Pure pdfLaTeX log without BibTeX/Biber output must NOT throw
    const plainLatexOnly = new BibLogParser('This is pdfTeX, Version 3.141592653\n! Undefined control sequence.\n').parse();
    expect(plainLatexOnly.errors).toEqual([]);
    expect(plainLatexOnly.warnings).toEqual([]);
  });

  it('lints LaTeX and BibTeX sources in real time and counts words excluding preamble', () => {
    const brokenTex = `\\documentclass{article}
\\usepackage{amsmath}
\\begin{document}
\\section{One Two}
Three four five $\\alpha + \\beta$.
\\begin{itemize}
  \\item Unclosed {brace
\\end{enumerate}
\\end{document}`;

    const diags = lintLatexSource(brokenTex, 'en');
    expect(diags.length).toBeGreaterThanOrEqual(2);

    const cleanDocs = {
      'main.tex': `\\documentclass[12pt]{article}\n\\usepackage{amsmath,graphicx}\n\\begin{document}\n\\section{Intro Title}\nAlpha beta gamma delta.\n\\input{sub}\n\\end{document}`,
      'sub.tex': `Epsilon zeta $\\sum_{i=1}^n x_i$.`,
    };
    const wc = countLatexWords(cleanDocs, 'main.tex');
    expect(wc.headerWords).toBe(2);
    expect(wc.textWords).toBe(6);
    expect(wc.mathInline).toBe(1);
    expect(wc.files).toHaveLength(2);

    const bibDiags = lintBibtexSource(`@article{dup,\n title={A}\n}\n@book{dup,\n title={B}\n}`, 'es');
    expect(bibDiags.some((d) => d.severity === 'warning')).toBe(true);
  });

  it('renders LaTeX math to MathML and normalizes /work SyncTeX paths', () => {
    const src = 'Text before $\\frac{\\alpha_1^2}{\\sqrt{x + 1}}$ and after.';
    const hit = findMathExpressionAtOffset(src, 18);
    expect(hit?.display).toBe(false);
    const mml = renderLatexMathToMathML(hit!.latex);
    expect(mml).toContain('<mfrac>');
    expect(mml).toContain('<msqrt>');

    const viewOut = `SyncTeX result begin\nOutput:main.pdf\nPage:2\nh:72.27\nv:144.54\nW:320.5\nH:12.0\nSyncTeX result end`;
    expect(parseSynctexViewOutput(viewOut)).toEqual([
      { page: 2, h: 72.27, v: 144.54, width: 320.5, height: 12 },
    ]);

    const editOut = `SyncTeX result begin\nOutput:main.pdf\nInput:/work/./chapters/intro.tex\nLine:42\nColumn:7\nSyncTeX result end`;
    expect(parseSynctexEditOutput(editOut, '/host/data/work/proj1')).toEqual([
      { file: 'chapters/intro.tex', line: 42, column: 7 },
    ]);
  });
});

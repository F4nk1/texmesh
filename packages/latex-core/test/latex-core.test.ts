import { describe, expect, it } from 'vitest';
import {
  LatexLogParser,
  BibLogParser,
  parseSynctexViewOutput,
  parseSynctexEditOutput,
  latexParser,
  bibtexParser,
  extractLatexOutline,
  extractLatexLabels,
  extractBibKeys,
} from '../src/index.js';

describe('@texmesh/latex-core', () => {
  it('parses LaTeX documents with Lezer grammar and extracts outline and labels', () => {
    const tex = `\\documentclass{article}
\\begin{document}
% \\section{Comentario ignorado}
\\section{Introducción}
\\label{sec:intro}
Texto con ecuación $E = mc^2$.
\\subsection{Arquitectura Distribuida}
\\label{sec:arch}
\\end{document}
`;
    const tree = latexParser.parse(tex);
    expect(tree.length).toBe(tex.length);

    const outline = extractLatexOutline(tex);
    expect(outline).toHaveLength(2);
    expect(outline[0]).toMatchObject({ command: 'section', title: 'Introducción', line: 4 });
    expect(outline[1]).toMatchObject({ command: 'subsection', title: 'Arquitectura Distribuida', line: 7 });

    const labels = extractLatexLabels(tex);
    expect(labels).toEqual(['sec:intro', 'sec:arch']);
  });

  it('parses BibTeX files and extracts keys', () => {
    const bib = `@article{knuth1984,
  author = {Donald E. Knuth},
  title = {Literate Programming},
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
  });

  it('parses LaTeX compilation logs for errors and warnings', () => {
    const sampleLog = `This is pdfTeX, Version 3.141592653
(./main.tex
LaTeX2e <2025-06-01>
! Undefined control sequence.
l.12 \\badcommand
                {hola}

The control sequence at the end of the top line
was never \\def'ed.

LaTeX Warning: Reference \`sec:missing' on page 1 undefined on input line 15.
)`;
    const parsed = new LatexLogParser(sampleLog).parse();
    expect(parsed.errors.length).toBeGreaterThanOrEqual(1);
    expect(parsed.errors[0]?.message).toContain('Undefined control sequence');
    expect(parsed.warnings.length).toBeGreaterThanOrEqual(1);
  });

  it('parses BibTeX/Biber logs', () => {
    const sampleBibLog = `[0] Config.pm:307> INFO - This is Biber 2.19
[12] Utils.pm:395> WARN - Duplicate entry key: 'knuth1984' in file 'refs.bib'
[18] Utils.pm:410> ERROR - BibTeX subsystem: syntax error`;
    const parsed = new BibLogParser(sampleBibLog).parse();
    expect(parsed.warnings.length).toBeGreaterThanOrEqual(1);
    expect(parsed.errors.length).toBeGreaterThanOrEqual(1);
  });

  it('parses SyncTeX view and edit outputs', () => {
    const viewOut = `SyncTeX result begin
Output:main.pdf
Page:2
h:72.27
v:144.54
W:320.5
H:12.0
SyncTeX result end`;
    const boxes = parseSynctexViewOutput(viewOut);
    expect(boxes).toEqual([{ page: 2, h: 72.27, v: 144.54, width: 320.5, height: 12 }]);

    const editOut = `SyncTeX result begin
Output:main.pdf
Input:/work/proj1/./chapters/intro.tex
Line:42
Column:7
SyncTeX result end`;
    const locs = parseSynctexEditOutput(editOut, '/work/proj1');
    expect(locs).toEqual([{ file: 'chapters/intro.tex', line: 42, column: 7 }]);
  });
});

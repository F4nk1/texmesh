/**
 * Conteo preciso de palabras basado en el árbol sintáctico Lezer-LaTeX (estilo TeXcount / Overleaf CE):
 * - Excluye el preámbulo (`\documentclass...\begin{document}`), paquetes, etiquetas y argumentos técnicos.
 * - Soporta directivas `%TC:ignore` / `%TC:endignore`.
 * - Recorre recursivamente archivos incluidos con `\input`, `\include` y `\subfile`.
 */

import { latexParser } from '../language/latex.js';

export interface LatexWordCountReport {
  totalWords: number;
  textWords: number;
  headerWords: number;
  captionWords: number;
  footnoteWords: number;
  headers: number;
  mathInline: number;
  mathDisplay: number;
  floats: number;
  characters: number;
  files: Array<{ path: string; words: number; headers: number }>;
}

type WordBucket = 'text' | 'header' | 'caption' | 'footnote';

function countWordsInPlainText(text: string): { words: number; chars: number } {
  const normalized = text.replace(/(\p{L}|\p{N})[-_](\p{L}|\p{N})/gu, '$1$2').trim();
  if (!normalized) return { words: 0, chars: 0 };
  const matches = normalized.match(/[\p{L}\p{N}]+/gu);
  const compactChars = normalized.replace(/\s+/g, '');
  return {
    words: matches ? matches.length : 0,
    chars: compactChars.length,
  };
}

function resolveIncludeTarget(
  rawTarget: string,
  currentDir: string,
  docsMap: Record<string, string>
): string | null {
  const cleaned = rawTarget.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleaned) return null;
  const candidates = [
    cleaned,
    `${cleaned}.tex`,
    currentDir ? `${currentDir}/${cleaned}` : cleaned,
    currentDir ? `${currentDir}/${cleaned}.tex` : `${cleaned}.tex`,
  ];
  for (const c of candidates) {
    if (Object.prototype.hasOwnProperty.call(docsMap, c)) return c;
  }
  return null;
}

export function countLatexWords(
  docsMap: Record<string, string>,
  entryFile: string
): LatexWordCountReport {
  const report: LatexWordCountReport = {
    totalWords: 0,
    textWords: 0,
    headerWords: 0,
    captionWords: 0,
    footnoteWords: 0,
    headers: 0,
    mathInline: 0,
    mathDisplay: 0,
    floats: 0,
    characters: 0,
    files: [],
  };

  const visited = new Set<string>();

  const analyzeFile = (filePath: string) => {
    if (visited.has(filePath)) return;
    const source = docsMap[filePath];
    if (source === undefined) return;
    visited.add(filePath);

    const tree = latexParser.parse(source);
    let bodyStart = 0;

    // Si el archivo contiene \begin{document}, excluir todo el preámbulo excepto \title
    const beginDocIdx = source.indexOf('\\begin{document}');
    if (beginDocIdx !== -1) {
      bodyStart = beginDocIdx + '\\begin{document}'.length;
    }

    const buckets: Record<WordBucket, string[]> = {
      text: [],
      header: [],
      caption: [],
      footnote: [],
    };
    let fileHeaders = 0;
    let tcIgnoring = false;

    // Extraer palabras del \title{...} en el preámbulo si existe
    if (beginDocIdx > 0) {
      const pre = source.slice(0, beginDocIdx);
      const titleMatch = pre.match(/\\title(?:\[[^\]]*\])?\{([^}]*)\}/);
      if (titleMatch && titleMatch[1]) {
        fileHeaders++;
        report.headers++;
        buckets.header.push(titleMatch[1].replace(/\\[a-zA-Z]+/g, ' '));
      }
    }

    const includedToVisit: string[] = [];
    const currentDir = filePath.includes('/')
      ? filePath.slice(0, filePath.lastIndexOf('/'))
      : '';

    const skipSubtrees = new Set([
      'UsePackage',
      'DocumentClass',
      'Label',
      'Ref',
      'Cite',
      'Bibliography',
      'BibliographyStyle',
      'IncludeGraphics',
      'IncludeSvg',
      'SetLength',
      'NewCommand',
      'RenewCommand',
      'BeginEnv',
      'EndEnv',
      'OptionalArgument',
      'UrlArgument',
      'FilePathArgument',
      'BibKeyArgument',
      'LabelArgument',
      'RefArgument',
    ]);

    tree.iterate({
      from: bodyStart,
      enter(node) {
        if (node.name === 'Comment') {
          const cmt = source.slice(node.from, node.to);
          const tc = /^%+TC:\s*(\w+)/i.exec(cmt);
          if (tc) {
            const directive = tc[1]!.toLowerCase();
            if (directive === 'ignore') tcIgnoring = true;
            else if (directive === 'endignore') tcIgnoring = false;
          }
          return false;
        }
        if (tcIgnoring) return false;

        if (node.name === 'FigureEnvironment' || node.name === 'TableEnvironment') {
          report.floats++;
        }

        if (
          node.name === 'Input' ||
          node.name === 'Include' ||
          node.name === 'Subfile' ||
          node.name === 'InputCommand' ||
          node.name === 'IncludeCommand'
        ) {
          const frag = source.slice(node.from, node.to);
          const m = frag.match(/\\(?:input|include|subfile)\s*(?:\{([^}]+)\}|(\S+))/);
          const target = m?.[1] ?? m?.[2];
          if (target) {
            const resolved = resolveIncludeTarget(target, currentDir, docsMap);
            if (resolved) includedToVisit.push(resolved);
          }
          return false;
        }

        if (
          node.name === 'InlineMath' ||
          node.name === 'ParenMath'
        ) {
          report.mathInline++;
          return false;
        }

        if (
          node.name === 'DisplayMath' ||
          node.name === 'BracketMath' ||
          node.name === 'EquationEnvironment' ||
          node.name === 'EquationArrayEnvironment'
        ) {
          report.mathDisplay++;
          return false;
        }

        if (node.name === 'SectioningArgument') {
          fileHeaders++;
          report.headers++;
          const rawSec = source
            .slice(node.from, node.to)
            .replace(/^\{|\}$/g, '')
            .replace(/\\[a-zA-Z]+\*?/g, ' ');
          buckets.header.push(rawSec);
          return false;
        }

        if (node.name === 'Caption') {
          const rawCap = source
            .slice(node.from, node.to)
            .replace(/^\\caption\*?(?:\[[^\]]*\])?/, '')
            .replace(/\\label\{[^}]*\}/g, ' ')
            .replace(/\\[a-zA-Z]+\*?/g, ' ');
          buckets.caption.push(rawCap);
          return false;
        }

        if (node.name === 'FootnoteCommand' || node.name === 'EndnoteCommand') {
          const rawFn = source
            .slice(node.from, node.to)
            .replace(/^\\(?:foot|end)note(?:\[[^\]]*\])?/, '')
            .replace(/\\[a-zA-Z]+\*?/g, ' ');
          buckets.footnote.push(rawFn);
          return false;
        }

        if (skipSubtrees.has(node.name)) {
          return false;
        }

        if (node.name === 'Normal') {
          buckets.text.push(source.slice(node.from, node.to));
        }

        return undefined;
      },
    });

    const tStats = countWordsInPlainText(buckets.text.join(' '));
    const hStats = countWordsInPlainText(buckets.header.join(' '));
    const cStats = countWordsInPlainText(buckets.caption.join(' '));
    const fStats = countWordsInPlainText(buckets.footnote.join(' '));

    report.textWords += tStats.words;
    report.headerWords += hStats.words;
    report.captionWords += cStats.words;
    report.footnoteWords += fStats.words;
    const fileTotal = tStats.words + hStats.words + cStats.words + fStats.words;
    report.totalWords += fileTotal;
    report.characters += tStats.chars + hStats.chars + cStats.chars + fStats.chars;
    report.files.push({ path: filePath, words: fileTotal, headers: fileHeaders });

    for (const nextPath of includedToVisit) {
      analyzeFile(nextPath);
    }
  };

  analyzeFile(entryFile);
  return report;
}

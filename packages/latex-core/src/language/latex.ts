import {
  LRLanguage,
  LanguageSupport,
  foldInside,
  foldNodeProp,
  ensureSyntaxTree,
} from '@codemirror/language';
import {
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import type { EditorState } from '@codemirror/state';
import { NodeProp, type SyntaxNode } from '@lezer/common';
import { styleTags, tags as t, type Tag } from '@lezer/highlight';
import { parser as latexParser } from '../lezer-latex/latex.mjs';
import * as termsModule from '../lezer-latex/latex.terms.mjs';
import { closeBracketConfig } from './close-bracket-config.js';

const tokenNames: string[] = Object.keys(termsModule);
const ctrlSeqTokens = tokenNames.filter((name) => /^(Begin|End|.*CtrlSeq)$/.test(name));
const ctrlSymTokens = tokenNames.filter((name) => /^.*CtrlSym$/.test(name));
const envNameTokens = tokenNames.filter((name) => /^.*EnvName$/.test(name));

const styleOverrides: Record<string, Tag> = {
  DocumentClassCtrlSeq: t.keyword,
  UsePackageCtrlSeq: t.keyword,
  CiteCtrlSeq: t.keyword,
  CiteStarrableCtrlSeq: t.keyword,
  RefCtrlSeq: t.keyword,
  RefStarrableCtrlSeq: t.keyword,
  LabelCtrlSeq: t.keyword,
};

const styleEntry = (token: string, defaultStyle: Tag): [string, Tag] => [
  token,
  styleOverrides[token] ?? defaultStyle,
];

const commentIsOpenFold = (node: SyntaxNode, state: EditorState): boolean =>
  /%\s*\{\s*/.test(state.doc.sliceString(node.from, node.to));

const commentIsCloseFold = (node: SyntaxNode, state: EditorState): boolean =>
  /%\s*\}\s*/.test(state.doc.sliceString(node.from, node.to));

function findClosingFoldComment(node: SyntaxNode, state: EditorState): SyntaxNode | undefined {
  const start = node.to + 1;
  const upto = Math.min(start + 6000, state.doc.length);
  const tree = ensureSyntaxTree(state, upto, 100);
  if (!tree) return undefined;
  let closing: SyntaxNode | undefined;
  let depth = 0;
  tree.iterate({
    from: start,
    to: upto,
    enter: (n) => {
      if (closing) return false;
      if (n.node.type.is('Comment')) {
        if (commentIsOpenFold(n.node, state)) {
          depth++;
        } else if (commentIsCloseFold(n.node, state)) {
          if (depth > 0) depth--;
          else {
            closing = n.node;
            return false;
          }
        }
      }
      return undefined;
    },
  });
  return closing;
}

export const LaTeXLanguage = LRLanguage.define({
  name: 'latex',
  parser: latexParser.configure({
    props: [
      foldNodeProp.add({
        Comment: (node, state) => {
          if (!commentIsOpenFold(node, state)) return null;
          const end = findClosingFoldComment(node, state);
          if (!end) return null;
          const startText = state.doc.sliceString(node.from, node.to);
          const endText = state.doc.sliceString(end.from, end.to);
          const ob = startText.indexOf('{');
          const cb = endText.indexOf('}');
          if (ob < 0 || cb < 0) return null;
          return { from: node.from + ob + 1, to: end.from + cb };
        },
        Group: foldInside,
        NonEmptyGroup: foldInside,
        TextArgument: foldInside,
        $Environment: (node) => node.getChild('Content'),
        $Section: (node) => {
          const content = node.getChild('Content');
          if (!content) return null;
          const lastChild = node.resolveInner(node.to, -1);
          if (lastChild.type.is(termsModule.NewLine)) {
            return { from: content.from, to: lastChild.from };
          }
          if (lastChild.type.is(termsModule.BlankLine)) {
            return { from: content.from, to: lastChild.to - 1 };
          }
          return content;
        },
      }),
      NodeProp.group.add((type) => {
        const types: string[] = [];
        if (ctrlSeqTokens.includes(type.name) || ctrlSymTokens.includes(type.name)) {
          types.push('$CtrlSeq');
        } else if (envNameTokens.includes(type.name)) {
          types.push('$EnvName');
        } else if (type.name.endsWith('Command')) {
          types.push('$Command');
        } else if (type.name.endsWith('Argument')) {
          types.push('$Argument');
        }
        return types.length > 0 ? types : undefined;
      }),
      styleTags({
        ...Object.fromEntries(ctrlSeqTokens.map((tok) => styleEntry(tok, t.tagName))),
        ...Object.fromEntries(ctrlSymTokens.map((tok) => styleEntry(tok, t.literal))),
        ...Object.fromEntries(envNameTokens.map((tok) => styleEntry(tok, t.attributeValue))),
        'HrefCommand/ShortTextArgument/ShortArg/...': t.link,
        'HrefCommand/UrlArgument/...': t.monospace,
        'CtrlSeq Csname': t.tagName,
        'DocumentClass/OptionalArgument/ShortOptionalArg/...': t.attributeValue,
        'DocumentClass/ShortTextArgument/ShortArg/Normal': t.typeName,
        Number: t.number,
        OpenBrace: t.brace,
        CloseBrace: t.brace,
        OpenBracket: t.squareBracket,
        CloseBracket: t.squareBracket,
        Dollar: t.string,
        Math: t.string,
        'Math/MathChar': t.string,
        'Math/MathSpecialChar': t.string,
        'Math/Number': t.string,
        DoubleDollar: t.keyword,
        Tilde: t.keyword,
        Ampersand: t.keyword,
        LineBreakCtrlSym: t.keyword,
        Comment: t.comment,
        'UsePackage/OptionalArgument/ShortOptionalArg/Normal': t.attributeValue,
        'UsePackage/ShortTextArgument/ShortArg/Normal': t.tagName,
        'LiteralArgContent VerbContent VerbatimContent LstInlineContent': t.string,
        'LabelArgument/ShortTextArgument/ShortArg/...': t.attributeValue,
        'RefArgument/ShortTextArgument/ShortArg/...': t.attributeValue,
        'BibKeyArgument/ShortTextArgument/ShortArg/...': t.attributeValue,
        'UrlArgument/LiteralArgContent': [t.attributeValue, t.url],
        'FilePathArgument/LiteralArgContent': t.attributeValue,
        TrailingContent: t.comment,
      }),
    ],
  }),
  languageData: {
    commentTokens: { line: '%' },
    closeBrackets: closeBracketConfig,
  },
});

const COMMON_LATEX_COMPLETIONS: Completion[] = [
  snippetCompletion('\\section{${title}}\n', { label: '\\section', type: 'keyword', detail: 'Sección' }),
  snippetCompletion('\\subsection{${title}}\n', { label: '\\subsection', type: 'keyword', detail: 'Subsección' }),
  snippetCompletion('\\subsubsection{${title}}\n', { label: '\\subsubsection', type: 'keyword', detail: 'Subsubsección' }),
  snippetCompletion('\\chapter{${title}}\n', { label: '\\chapter', type: 'keyword', detail: 'Capítulo' }),
  snippetCompletion('\\textbf{${text}}', { label: '\\textbf', type: 'function', detail: 'Negrita' }),
  snippetCompletion('\\textit{${text}}', { label: '\\textit', type: 'function', detail: 'Cursiva' }),
  snippetCompletion('\\emph{${text}}', { label: '\\emph', type: 'function', detail: 'Énfasis' }),
  snippetCompletion('\\texttt{${code}}', { label: '\\texttt', type: 'function', detail: 'Monoespaciado' }),
  snippetCompletion('\\label{${key}}', { label: '\\label', type: 'keyword', detail: 'Etiqueta' }),
  snippetCompletion('\\ref{${key}}', { label: '\\ref', type: 'keyword', detail: 'Referencia' }),
  snippetCompletion('\\eqref{${key}}', { label: '\\eqref', type: 'keyword', detail: 'Ref. ecuación' }),
  snippetCompletion('\\cite{${key}}', { label: '\\cite', type: 'keyword', detail: 'Cita bibliográfica' }),
  snippetCompletion('\\usepackage{${package}}', { label: '\\usepackage', type: 'keyword', detail: 'Paquete' }),
  snippetCompletion('\\includegraphics[width=${0.8}\\textwidth]{${file}}', {
    label: '\\includegraphics',
    type: 'function',
    detail: 'Insertar imagen',
  }),
  snippetCompletion('\\frac{${num}}{${den}}', { label: '\\frac', type: 'function', detail: 'Fracción' }),
  snippetCompletion('\\sum_{${i=1}}^{${n}}', { label: '\\sum', type: 'function', detail: 'Sumatoria' }),
  snippetCompletion('\\int_{${a}}^{${b}}', { label: '\\int', type: 'function', detail: 'Integral' }),
  snippetCompletion('\\begin{equation}\n  ${}\n\\end{equation}', {
    label: '\\begin{equation}',
    type: 'type',
    detail: 'Entorno ecuación',
  }),
  snippetCompletion('\\begin{align}\n  ${}\n\\end{align}', {
    label: '\\begin{align}',
    type: 'type',
    detail: 'Entorno align',
  }),
  snippetCompletion('\\begin{itemize}\n  \\item ${}\n\\end{itemize}', {
    label: '\\begin{itemize}',
    type: 'type',
    detail: 'Lista con viñetas',
  }),
  snippetCompletion('\\begin{enumerate}\n  \\item ${}\n\\end{enumerate}', {
    label: '\\begin{enumerate}',
    type: 'type',
    detail: 'Lista numerada',
  }),
  snippetCompletion(
    '\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.8\\textwidth]{${file}}\n  \\caption{${caption}}\n  \\label{fig:${label}}\n\\end{figure}',
    { label: '\\begin{figure}', type: 'type', detail: 'Entorno figura' }
  ),
  snippetCompletion(
    '\\begin{table}[htbp]\n  \\centering\n  \\caption{${caption}}\n  \\begin{tabular}{${lcc}}\n    \\hline\n    ${A} & ${B} & ${C} \\\\\n    \\hline\n  \\end{tabular}\n  \\label{tab:${label}}\n\\end{table}',
    { label: '\\begin{table}', type: 'type', detail: 'Entorno tabla' }
  ),
];

export interface LatexSupportOptions {
  getLabels?: () => string[];
  getBibKeys?: () => string[];
}

export function createLatexCompletionSource(options: LatexSupportOptions = {}) {
  return (context: CompletionContext): CompletionResult | null => {
    const refMatch = context.matchBefore(/\\(?:eq|page|auto|c)?ref\*?\{[^}]*$/);
    if (refMatch) {
      const braceIdx = refMatch.text.lastIndexOf('{');
      const from = refMatch.from + braceIdx + 1;
      const labels = new Set<string>([
        ...extractLatexLabels(context.state.doc.toString()),
        ...(options.getLabels?.() ?? []),
      ]);
      return {
        from,
        options: Array.from(labels).map((label) => ({
          label,
          type: 'variable',
          detail: 'label',
        })),
      };
    }

    const citeMatch = context.matchBefore(/\\(?:text|paren|auto|foot|full)?cite[tp]?\*?(?:\[[^\]]*\])*\{[^}]*$/);
    if (citeMatch) {
      const lastSep = Math.max(citeMatch.text.lastIndexOf('{'), citeMatch.text.lastIndexOf(','));
      const from = citeMatch.from + lastSep + 1;
      const keys = options.getBibKeys?.() ?? [];
      return {
        from,
        options: keys.map((key) => ({
          label: key,
          type: 'constant',
          detail: 'bib',
        })),
      };
    }

    const cmdMatch = context.matchBefore(/\\[a-zA-Z]*$/);
    if (!cmdMatch || (cmdMatch.from === cmdMatch.to && !context.explicit)) return null;
    return {
      from: cmdMatch.from,
      options: COMMON_LATEX_COMPLETIONS,
    };
  };
}

export function latexSupport(options: LatexSupportOptions = {}): LanguageSupport {
  return new LanguageSupport(LaTeXLanguage, [
    LaTeXLanguage.data.of({
      autocomplete: createLatexCompletionSource(options),
    }),
  ]);
}

export interface LatexOutlineItem {
  level: number;
  command: string;
  title: string;
  line: number;
  offset: number;
}

const SECTION_LEVELS: Record<string, number> = {
  part: 1,
  chapter: 2,
  section: 3,
  subsection: 4,
  subsubsection: 5,
  paragraph: 6,
  subparagraph: 7,
};

export function extractLatexOutline(source: string): LatexOutlineItem[] {
  const items: LatexOutlineItem[] = [];
  const lineStarts: number[] = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) lineStarts.push(i + 1);
  }

  const offsetToLine = (offset: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lineStarts[mid]! <= offset) lo = mid + 1;
      else hi = mid - 1;
    }
    return hi + 1;
  };

  // Usar el árbol de Lezer-LaTeX para ignorar comandos comentados o dentro de verbatim
  const tree = latexParser.parse(source);
  const sectionNodeNames = new Set([
    'Part',
    'Chapter',
    'Section',
    'SubSection',
    'SubSubSection',
    'Paragraph',
    'SubParagraph',
  ]);

  tree.iterate({
    enter: (node) => {
      if (!sectionNodeNames.has(node.name)) return undefined;
      const snippet = source.slice(node.from, Math.min(node.to, node.from + 400));
      const match = snippet.match(/^\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?(?:\[[^\]]*\])?\{([^}]+)\}/);
      if (match) {
        const cmd = match[1]!;
        const title = match[2]!.replace(/\s+/g, ' ').trim();
        items.push({
          level: SECTION_LEVELS[cmd] ?? 3,
          command: cmd,
          title,
          line: offsetToLine(node.from),
          offset: node.from,
        });
      }
      return undefined;
    },
  });

  return items;
}

export function extractLatexLabels(source: string): string[] {
  const labels = new Set<string>();
  const regex = /\\label\{([^}\s]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(source)) !== null) {
    if (m[1]) labels.add(m[1]);
  }
  return Array.from(labels);
}

export { latexParser };

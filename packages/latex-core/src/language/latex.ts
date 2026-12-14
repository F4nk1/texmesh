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
import type { BibEntryMeta } from './bibtex.js';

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

const COMMON_PACKAGES: ReadonlyArray<[string, string]> = [
  ['amsmath', 'AMS math environments & equations'],
  ['amssymb', 'AMS mathematical symbols'],
  ['amsthm', 'Theorem, lemma & proof environments'],
  ['mathtools', 'Extended math tools atop amsmath'],
  ['bm', 'Bold math symbols'],
  ['graphicx', 'Include images (\\includegraphics)'],
  ['booktabs', 'Publication-quality tables (\\toprule)'],
  ['multirow', 'Multi-row cells in tables'],
  ['tabularx', 'Auto-width columns in tables'],
  ['longtable', 'Multi-page tables'],
  ['array', 'Extended tabular column specifiers'],
  ['hyperref', 'Clickable PDF hyperlinks & bookmarks'],
  ['cleveref', 'Smart cross-references (\\cref)'],
  ['url', 'Typeset URLs and file paths'],
  ['xcolor', 'Colors in text, math & tables'],
  ['geometry', 'Page margins & paper dimensions'],
  ['babel', 'Multilingual hyphenation & localization'],
  ['fontenc', 'Font encoding (T1)'],
  ['inputenc', 'Input character encoding (utf8)'],
  ['microtype', 'Subliminal typographic refinement'],
  ['siunitx', 'SI units and numbers (\\SI)'],
  ['tikz', 'Vector graphics & diagrams'],
  ['pgfplots', 'Scientific plots & charts'],
  ['listings', 'Source code listings'],
  ['minted', 'Syntax-highlighted code blocks'],
  ['algorithm2e', 'Structured pseudocode algorithms'],
  ['subcaption', 'Subfigures & subtables'],
  ['caption', 'Custom figure/table captions'],
  ['float', 'Strict [H] float placement'],
  ['placeins', '\\FloatBarrier control'],
  ['enumitem', 'Customizable itemize/enumerate lists'],
  ['fancyhdr', 'Custom headers and footers'],
  ['natbib', 'Author-year & numerical citations (\\citep)'],
  ['biblatex', 'Modern bibliography engine'],
  ['csquotes', 'Context-sensitive quotations'],
  ['ulem', 'Underline & strikethrough (\\sout)'],
  ['setspace', 'Line spacing (\\onehalfspacing)'],
  ['parskip', 'Paragraph spacing without indent'],
  ['lipsum', 'Placeholder lorem ipsum text'],
  ['appendix', 'Appendix management'],
  ['acronym', 'Acronyms and abbreviations'],
  ['glossaries', 'Glossaries and symbol lists'],
  ['todonotes', 'Inline margin TODO notes'],
  ['tcolorbox', 'Colored framed boxes'],
];

const DOCUMENT_CLASSES: ReadonlyArray<[string, string]> = [
  ['article', 'Standard scientific article'],
  ['report', 'Longer report with chapters'],
  ['book', 'Book with parts and chapters'],
  ['beamer', 'Presentation slides'],
  ['IEEEtran', 'IEEE transactions & conference paper'],
  ['acmart', 'ACM proceedings & journals'],
  ['revtex4-2', 'APS / AIP physics paper'],
  ['standalone', 'Standalone TikZ figure or snippet'],
  ['memoir', 'Flexible book & thesis class'],
  ['scrartcl', 'KOMA-Script article'],
  ['letter', 'Formal letter'],
];

const COMMON_ENVIRONMENTS: ReadonlyArray<{ name: string; body?: string; detail: string }> = [
  { name: 'document', detail: 'Main document body' },
  { name: 'equation', body: '  ${}\n', detail: 'Numbered equation' },
  { name: 'equation*', body: '  ${}\n', detail: 'Unnumbered equation' },
  { name: 'align', body: '  ${} &= ${} \\\\\n', detail: 'Aligned equations' },
  { name: 'align*', body: '  ${} &= ${} \\\\\n', detail: 'Unnumbered aligned equations' },
  { name: 'gather', body: '  ${}\n', detail: 'Centered multi-line equations' },
  { name: 'multline', body: '  ${}\n', detail: 'Split single long equation' },
  { name: 'cases', body: '  ${}, & \\text{if } ${} \\\\\n', detail: 'Piecewise cases' },
  { name: 'pmatrix', body: '  ${a} & ${b} \\\\\n  ${c} & ${d}\n', detail: 'Parenthesized matrix' },
  { name: 'bmatrix', body: '  ${a} & ${b} \\\\\n  ${c} & ${d}\n', detail: 'Bracketed matrix' },
  { name: 'vmatrix', body: '  ${a} & ${b} \\\\\n  ${c} & ${d}\n', detail: 'Determinant matrix' },
  { name: 'itemize', body: '  \\item ${}\n', detail: 'Bulleted list' },
  { name: 'enumerate', body: '  \\item ${}\n', detail: 'Numbered list' },
  { name: 'description', body: '  \\item[${Term}] ${}\n', detail: 'Definition list' },
  {
    name: 'figure',
    body: '[htbp]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{${file}}\n  \\caption{${Caption}}\n  \\label{fig:${label}}\n',
    detail: 'Floating figure',
  },
  {
    name: 'table',
    body: '[htbp]\n  \\centering\n  \\caption{${Caption}}\n  \\label{tab:${label}}\n  \\begin{tabular}{${lcc}}\n    \\hline\n    ${A} & ${B} & ${C} \\\\\n    \\hline\n  \\end{tabular}\n',
    detail: 'Floating table',
  },
  {
    name: 'tabular',
    body: '{${l|cc}}\n  \\hline\n  ${A} & ${B} & ${C} \\\\\n  \\hline\n',
    detail: 'Tabular grid',
  },
  { name: 'abstract', body: '  ${}\n', detail: 'Document abstract' },
  { name: 'center', body: '  ${}\n', detail: 'Centered block' },
  { name: 'quote', body: '  ${}\n', detail: 'Indented quotation' },
  { name: 'theorem', body: '  ${}\n', detail: 'Theorem block' },
  { name: 'lemma', body: '  ${}\n', detail: 'Lemma block' },
  { name: 'proposition', body: '  ${}\n', detail: 'Proposition block' },
  { name: 'corollary', body: '  ${}\n', detail: 'Corollary block' },
  { name: 'definition', body: '  ${}\n', detail: 'Definition block' },
  { name: 'remark', body: '  ${}\n', detail: 'Remark block' },
  { name: 'proof', body: '  ${}\n', detail: 'Mathematical proof' },
  { name: 'frame', body: '{${Frame Title}}\n  ${}\n', detail: 'Beamer slide frame' },
  { name: 'block', body: '{${Block Title}}\n  ${}\n', detail: 'Beamer content block' },
  { name: 'columns', body: '  \\begin{column}{0.5\\textwidth}\n    ${}\n  \\end{column}\n', detail: 'Beamer multi-column' },
  { name: 'minipage', body: '{${0.48}\\textwidth}\n  ${}\n', detail: 'Side-by-side minipage' },
  { name: 'tikzpicture', body: '  \\draw (${0,0}) -- (${1,1});\n', detail: 'TikZ vector drawing' },
  { name: 'verbatim', body: '${}\n', detail: 'Literal verbatim text' },
  { name: 'lstlisting', body: '${}\n', detail: 'Source code listing' },
];

const BUILTIN_COMMAND_SNIPPETS: Completion[] = [
  snippetCompletion('\\part{${title}}\n', { label: '\\part', type: 'keyword', detail: 'Part' }),
  snippetCompletion('\\chapter{${title}}\n', { label: '\\chapter', type: 'keyword', detail: 'Chapter' }),
  snippetCompletion('\\section{${title}}\n', { label: '\\section', type: 'keyword', detail: 'Section' }),
  snippetCompletion('\\section*{${title}}\n', { label: '\\section*', type: 'keyword', detail: 'Unnumbered section' }),
  snippetCompletion('\\subsection{${title}}\n', { label: '\\subsection', type: 'keyword', detail: 'Subsection' }),
  snippetCompletion('\\subsubsection{${title}}\n', { label: '\\subsubsection', type: 'keyword', detail: 'Subsubsection' }),
  snippetCompletion('\\paragraph{${title}} ', { label: '\\paragraph', type: 'keyword', detail: 'Paragraph heading' }),
  snippetCompletion('\\textbf{${text}}', { label: '\\textbf', type: 'function', detail: 'Bold text' }),
  snippetCompletion('\\textit{${text}}', { label: '\\textit', type: 'function', detail: 'Italic text' }),
  snippetCompletion('\\emph{${text}}', { label: '\\emph', type: 'function', detail: 'Emphasized text' }),
  snippetCompletion('\\texttt{${code}}', { label: '\\texttt', type: 'function', detail: 'Monospace text' }),
  snippetCompletion('\\textsc{${text}}', { label: '\\textsc', type: 'function', detail: 'Small caps' }),
  snippetCompletion('\\underline{${text}}', { label: '\\underline', type: 'function', detail: 'Underline' }),
  snippetCompletion('\\textcolor{${red}}{${text}}', { label: '\\textcolor', type: 'function', detail: 'Colored text' }),
  snippetCompletion('\\footnote{${text}}', { label: '\\footnote', type: 'function', detail: 'Footnote' }),
  snippetCompletion('\\href{${https://}}{${text}}', { label: '\\href', type: 'function', detail: 'Hyperlink' }),
  snippetCompletion('\\url{${https://}}', { label: '\\url', type: 'function', detail: 'URL' }),
  snippetCompletion('\\label{${key}}', { label: '\\label', type: 'keyword', detail: 'Anchor label' }),
  snippetCompletion('\\ref{${key}}', { label: '\\ref', type: 'keyword', detail: 'Cross-reference' }),
  snippetCompletion('\\eqref{${key}}', { label: '\\eqref', type: 'keyword', detail: 'Equation reference' }),
  snippetCompletion('\\autoref{${key}}', { label: '\\autoref', type: 'keyword', detail: 'Auto-named reference' }),
  snippetCompletion('\\cref{${key}}', { label: '\\cref', type: 'keyword', detail: 'Clever reference' }),
  snippetCompletion('\\cite{${key}}', { label: '\\cite', type: 'keyword', detail: 'Citation' }),
  snippetCompletion('\\citep{${key}}', { label: '\\citep', type: 'keyword', detail: 'Parenthetical citation' }),
  snippetCompletion('\\citet{${key}}', { label: '\\citet', type: 'keyword', detail: 'Textual citation' }),
  snippetCompletion('\\usepackage{${package}}', { label: '\\usepackage', type: 'keyword', detail: 'Load package' }),
  snippetCompletion('\\documentclass[${12pt}]{${article}}', { label: '\\documentclass', type: 'keyword', detail: 'Document class' }),
  snippetCompletion('\\input{${file}}', { label: '\\input', type: 'keyword', detail: 'Include TeX file' }),
  snippetCompletion('\\include{${file}}', { label: '\\include', type: 'keyword', detail: 'Include TeX chapter' }),
  snippetCompletion('\\bibliography{${references}}', { label: '\\bibliography', type: 'keyword', detail: 'BibTeX file' }),
  snippetCompletion('\\bibliographystyle{${plain}}', { label: '\\bibliographystyle', type: 'keyword', detail: 'BibTeX style' }),
  snippetCompletion('\\includegraphics[width=${0.8}\\linewidth]{${file}}', {
    label: '\\includegraphics',
    type: 'function',
    detail: 'Insert image',
  }),
  snippetCompletion('\\caption{${text}}', { label: '\\caption', type: 'function', detail: 'Figure/table caption' }),
  snippetCompletion('\\newcommand{\\${name}}[${1}]{${body}}', { label: '\\newcommand', type: 'keyword', detail: 'Define macro' }),
  snippetCompletion('\\frac{${num}}{${den}}', { label: '\\frac', type: 'function', detail: 'Fraction' }),
  snippetCompletion('\\dfrac{${num}}{${den}}', { label: '\\dfrac', type: 'function', detail: 'Display fraction' }),
  snippetCompletion('\\binom{${n}}{${k}}', { label: '\\binom', type: 'function', detail: 'Binomial coefficient' }),
  snippetCompletion('\\sqrt{${x}}', { label: '\\sqrt', type: 'function', detail: 'Square root' }),
  snippetCompletion('\\sqrt[${n}]{${x}}', { label: '\\sqrt[n]', type: 'function', detail: 'n-th root' }),
  snippetCompletion('\\sum_{${i=1}}^{${n}}', { label: '\\sum', type: 'function', detail: 'Summation ∑' }),
  snippetCompletion('\\prod_{${i=1}}^{${n}}', { label: '\\prod', type: 'function', detail: 'Product ∏' }),
  snippetCompletion('\\int_{${a}}^{${b}}', { label: '\\int', type: 'function', detail: 'Integral ∫' }),
  snippetCompletion('\\lim_{${x \\to \\infty}}', { label: '\\lim', type: 'function', detail: 'Limit' }),
  snippetCompletion('\\left( ${} \\right)', { label: '\\left(', type: 'function', detail: 'Auto-sized ( )' }),
  snippetCompletion('\\left[ ${} \\right]', { label: '\\left[', type: 'function', detail: 'Auto-sized [ ]' }),
  snippetCompletion('\\left\\{ ${} \\right\\}', { label: '\\left\\{', type: 'function', detail: 'Auto-sized { }' }),
  snippetCompletion('\\mathbb{${R}}', { label: '\\mathbb', type: 'function', detail: 'Blackboard bold ℝ' }),
  snippetCompletion('\\mathcal{${L}}', { label: '\\mathcal', type: 'function', detail: 'Calligraphic 𝓛' }),
  snippetCompletion('\\mathbf{${x}}', { label: '\\mathbf', type: 'function', detail: 'Bold math' }),
  snippetCompletion('\\mathrm{${d}}', { label: '\\mathrm', type: 'function', detail: 'Roman math' }),
  snippetCompletion('\\text{${text}}', { label: '\\text', type: 'function', detail: 'Text inside math' }),
  snippetCompletion('\\hat{${x}}', { label: '\\hat', type: 'function', detail: 'Hat accent x̂' }),
  snippetCompletion('\\vec{${v}}', { label: '\\vec', type: 'function', detail: 'Vector arrow v⃗' }),
  snippetCompletion('\\bar{${x}}', { label: '\\bar', type: 'function', detail: 'Overbar x̄' }),
  snippetCompletion('\\tilde{${x}}', { label: '\\tilde', type: 'function', detail: 'Tilde x̃' }),
  ...[
    ['\\alpha', 'α'],
    ['\\beta', 'β'],
    ['\\gamma', 'γ'],
    ['\\delta', 'δ'],
    ['\\epsilon', 'ϵ'],
    ['\\varepsilon', 'ε'],
    ['\\zeta', 'ζ'],
    ['\\eta', 'η'],
    ['\\theta', 'θ'],
    ['\\lambda', 'λ'],
    ['\\mu', 'μ'],
    ['\\nu', 'ν'],
    ['\\xi', 'ξ'],
    ['\\pi', 'π'],
    ['\\rho', 'ρ'],
    ['\\sigma', 'σ'],
    ['\\tau', 'τ'],
    ['\\phi', 'ϕ'],
    ['\\varphi', 'φ'],
    ['\\chi', 'χ'],
    ['\\psi', 'ψ'],
    ['\\omega', 'ω'],
    ['\\Gamma', 'Γ'],
    ['\\Delta', 'Δ'],
    ['\\Theta', 'Θ'],
    ['\\Lambda', 'Λ'],
    ['\\Pi', 'Π'],
    ['\\Sigma', 'Σ'],
    ['\\Phi', 'Φ'],
    ['\\Psi', 'Ψ'],
    ['\\Omega', 'Ω'],
    ['\\infty', '∞'],
    ['\\partial', '∂'],
    ['\\nabla', '∇'],
    ['\\pm', '±'],
    ['\\times', '×'],
    ['\\cdot', '·'],
    ['\\leq', '≤'],
    ['\\geq', '≥'],
    ['\\neq', '≠'],
    ['\\approx', '≈'],
    ['\\equiv', '≡'],
    ['\\in', '∈'],
    ['\\notin', '∉'],
    ['\\subset', '⊂'],
    ['\\subseteq', '⊆'],
    ['\\cup', '∪'],
    ['\\cap', '∩'],
    ['\\forall', '∀'],
    ['\\exists', '∃'],
    ['\\rightarrow', '→'],
    ['\\Rightarrow', '⇒'],
    ['\\leftrightarrow', '↔'],
    ['\\Leftrightarrow', '⇔'],
    ['\\mapsto', '↦'],
    ['\\ldots', '…'],
    ['\\cdots', '⋯'],
    ['\\toprule', 'booktabs top rule'],
    ['\\midrule', 'booktabs mid rule'],
    ['\\bottomrule', 'booktabs bottom rule'],
    ['\\hline', 'table horizontal line'],
    ['\\centering', 'center environment contents'],
    ['\\maketitle', 'render document title'],
    ['\\tableofcontents', 'insert table of contents'],
    ['\\newpage', 'page break'],
    ['\\clearpage', 'flush floats & break page'],
    ['\\item', 'list item'],
  ].map(([cmd, sym]): Completion => ({ label: cmd!, type: 'constant', detail: sym })),
  ...COMMON_ENVIRONMENTS.map((env) =>
    snippetCompletion(
      env.body?.startsWith('[') || env.body?.startsWith('{')
        ? `\\begin{${env.name}}${env.body}\\end{${env.name}}`
        : `\\begin{${env.name}}\n${env.body ?? '  ${}\n'}\\end{${env.name}}`,
      {
        label: `\\begin{${env.name}}`,
        type: 'type',
        detail: env.detail,
      }
    )
  ),
];

export interface LatexSupportOptions {
  getLabels?: () => string[];
  getBibKeys?: () => string[];
  getBibEntries?: () => BibEntryMeta[];
  getFilePaths?: () => string[];
  getCustomCommands?: () => string[];
}

function findInnermostUnclosedEnv(textBefore: string): string | null {
  const clean = textBefore.replace(/%.*$/gm, '');
  const stack: string[] = [];
  const re = /\\(begin|end)\s*\{\s*([a-zA-Z0-9*]+)\s*\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    if (m[1] === 'begin') stack.push(m[2]!);
    else if (stack.length > 0 && stack[stack.length - 1] === m[2]) stack.pop();
  }
  return stack.length > 0 ? stack[stack.length - 1]! : null;
}

export function extractCustomLatexCommands(source: string): string[] {
  const clean = source.replace(/%.*$/gm, '');
  const cmds = new Set<string>();
  const re = /\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator)\*?\s*\{\s*(\\[a-zA-Z@]+)\s*\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    if (m[1]) cmds.add(m[1]);
  }
  const defRe = /\\def\s*(\\[a-zA-Z@]+)/g;
  while ((m = defRe.exec(clean)) !== null) {
    if (m[1]) cmds.add(m[1]);
  }
  return Array.from(cmds);
}

export function createLatexCompletionSource(options: LatexSupportOptions = {}) {
  return (context: CompletionContext): CompletionResult | null => {
    // 1. \ref, \eqref, \autoref, \cref, \pageref, \nameref
    const refMatch = context.matchBefore(
      /\\(?:eq|page|auto|name|c|C|v|V|full|sub)?ref\*?\{[^}\n]*$/
    );
    if (refMatch) {
      const lastSep = Math.max(refMatch.text.lastIndexOf('{'), refMatch.text.lastIndexOf(','));
      let from = refMatch.from + lastSep + 1;
      while (from < context.pos && context.state.doc.sliceString(from, from + 1) === ' ') from++;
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

    // 2. \cite, \citep, \citet, \parencite, \textcite, \autocite, \nocite (con metadatos BibTeX enriquecidos)
    const citeMatch = context.matchBefore(
      /\\(?:text|paren|auto|foot|full|super|smart|no)?[cC]ite[tpas]?\*?(?:\[[^\]]*\])*\{[^}\n]*$/
    );
    if (citeMatch) {
      const lastSep = Math.max(citeMatch.text.lastIndexOf('{'), citeMatch.text.lastIndexOf(','));
      let from = citeMatch.from + lastSep + 1;
      while (from < context.pos && context.state.doc.sliceString(from, from + 1) === ' ') from++;

      const richEntries = options.getBibEntries?.() ?? [];
      if (richEntries.length > 0) {
        return {
          from,
          options: richEntries.map((entry) => ({
            label: entry.key,
            type: 'constant',
            detail: [entry.author?.split(' and ')[0], entry.year ? `(${entry.year})` : '']
              .filter(Boolean)
              .join(' ') || entry.entryType,
            info: entry.title ? `${entry.title}${entry.venue ? ` — ${entry.venue}` : ''}` : undefined,
          })),
        };
      }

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

    // 3. \usepackage{...}
    const pkgMatch = context.matchBefore(/\\usepackage(?:\[[^\]]*\])?\{[^}\n]*$/);
    if (pkgMatch) {
      const lastSep = Math.max(pkgMatch.text.lastIndexOf('{'), pkgMatch.text.lastIndexOf(','));
      let from = pkgMatch.from + lastSep + 1;
      while (from < context.pos && context.state.doc.sliceString(from, from + 1) === ' ') from++;
      return {
        from,
        options: COMMON_PACKAGES.map(([name, desc]) => ({
          label: name,
          type: 'namespace',
          detail: desc,
        })),
      };
    }

    // 4. \documentclass{...}
    const clsMatch = context.matchBefore(/\\documentclass(?:\[[^\]]*\])?\{[^}\n]*$/);
    if (clsMatch) {
      const from = clsMatch.from + clsMatch.text.lastIndexOf('{') + 1;
      return {
        from,
        options: DOCUMENT_CLASSES.map(([name, desc]) => ({
          label: name,
          type: 'class',
          detail: desc,
        })),
      };
    }

    // 5. \includegraphics[...]{...} -> rutas de imágenes/PDF del proyecto
    const imgMatch = context.matchBefore(/\\includegraphics\*?(?:\[[^\]]*\])?\{[^}\n]*$/);
    if (imgMatch) {
      const from = imgMatch.from + imgMatch.text.lastIndexOf('{') + 1;
      const allPaths = options.getFilePaths?.() ?? [];
      const imgPaths = allPaths.filter((p) => /\.(png|jpe?g|pdf|eps|svg|gif|webp)$/i.test(p));
      return {
        from,
        options: imgPaths.map((p) => ({
          label: p,
          type: 'text',
          detail: 'project figure',
        })),
      };
    }

    // 6. \input{...} / \include{...} / \subfile{...} -> archivos .tex del proyecto
    const inputMatch = context.matchBefore(/\\(?:input|include|subfile)\{[^}\n]*$/);
    if (inputMatch) {
      const from = inputMatch.from + inputMatch.text.lastIndexOf('{') + 1;
      const allPaths = options.getFilePaths?.() ?? [];
      const texPaths = allPaths.filter((p) => /\.tex$/i.test(p));
      return {
        from,
        options: texPaths.map((p) => ({
          label: p.replace(/\.tex$/i, ''),
          apply: p,
          type: 'text',
          detail: p,
        })),
      };
    }

    // 7. \bibliography{...} / \addbibresource{...} -> archivos .bib del proyecto
    const bibFileMatch = context.matchBefore(/\\(bibliography|addbibresource)\{[^}\n]*$/);
    if (bibFileMatch) {
      const isBiblatex = bibFileMatch.text.startsWith('\\addbibresource');
      const from = bibFileMatch.from + bibFileMatch.text.lastIndexOf('{') + 1;
      const allPaths = options.getFilePaths?.() ?? [];
      const bibPaths = allPaths.filter((p) => /\.bib$/i.test(p));
      return {
        from,
        options: bibPaths.map((p) => ({
          label: isBiblatex ? p : p.replace(/\.bib$/i, ''),
          type: 'text',
          detail: p,
        })),
      };
    }

    // 8. \begin{...}
    const beginMatch = context.matchBefore(/\\begin\{[a-zA-Z0-9*]*$/);
    if (beginMatch) {
      const from = beginMatch.from + beginMatch.text.indexOf('{') + 1;
      const after = context.state.doc.sliceString(context.pos, context.pos + 1);
      const closeBrace = after === '}' ? '' : '}';
      return {
        from,
        options: COMMON_ENVIRONMENTS.map((env) =>
          snippetCompletion(`${env.name}${closeBrace}\n  \${}\n\\end{${env.name}}`, {
            label: env.name,
            type: 'type',
            detail: env.detail,
          })
        ),
      };
    }

    // 9. \end{...} -> sugerir prioritariamente el entorno abierto más interno
    const endMatch = context.matchBefore(/\\end\{[a-zA-Z0-9*]*$/);
    if (endMatch) {
      const from = endMatch.from + endMatch.text.indexOf('{') + 1;
      const after = context.state.doc.sliceString(context.pos, context.pos + 1);
      const closeBrace = after === '}' ? '' : '}';
      const openEnv = findInnermostUnclosedEnv(context.state.doc.sliceString(0, endMatch.from));
      const opts: Completion[] = COMMON_ENVIRONMENTS.map((env) => ({
        label: env.name,
        apply: `${env.name}${closeBrace}`,
        type: 'type',
        boost: env.name === openEnv ? 99 : 0,
        detail: env.name === openEnv ? 'Matching open environment' : env.detail,
      }));
      if (openEnv && !COMMON_ENVIRONMENTS.some((e) => e.name === openEnv)) {
        opts.unshift({
          label: openEnv,
          apply: `${openEnv}${closeBrace}`,
          type: 'type',
          boost: 99,
          detail: 'Matching open environment',
        });
      }
      return { from, options: opts };
    }

    // 10. Comandos generales \foo + macros personalizados del proyecto
    const cmdMatch = context.matchBefore(/\\[a-zA-Z@]*$/);
    if (!cmdMatch || (cmdMatch.from === cmdMatch.to && !context.explicit)) return null;

    const customSet = new Set<string>([
      ...extractCustomLatexCommands(context.state.doc.toString()),
      ...(options.getCustomCommands?.() ?? []),
    ]);
    const customCompletions: Completion[] = Array.from(customSet).map((cmd) => ({
      label: cmd,
      type: 'function',
      detail: 'project macro',
      boost: 10,
    }));

    return {
      from: cmdMatch.from,
      options: [...customCompletions, ...BUILTIN_COMMAND_SNIPPETS],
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
  filePath?: string;
}

export interface LatexOutlineTreeNode extends LatexOutlineItem {
  id: string;
  endLine?: number;
  children: LatexOutlineTreeNode[];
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

function readBalancedBraces(source: string, openBraceIdx: number): { content: string; endIdx: number } | null {
  if (source[openBraceIdx] !== '{') return null;
  let depth = 1;
  let i = openBraceIdx + 1;
  while (i < source.length && depth > 0) {
    const ch = source[i]!;
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    i++;
  }
  if (depth !== 0) return null;
  return {
    content: source.slice(openBraceIdx + 1, i - 1),
    endIdx: i,
  };
}

function cleanSectionTitle(raw: string): string {
  // Conservar texto interior de comandos de formato (\textbf{TeXMesh} -> TeXMesh) sin truncar en llaves anidadas
  let text = raw.replace(/%.*$/gm, ' ');
  for (let pass = 0; pass < 4; pass++) {
    const next = text.replace(/\\[a-zA-Z@]+\*?\s*\{([^{}]*)\}/g, '$1');
    if (next === text) break;
    text = next;
  }
  return text
    .replace(/\\[a-zA-Z@]+\*?/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractLatexOutline(source: string, filePath?: string): LatexOutlineItem[] {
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
      const head = source.slice(node.from, Math.min(source.length, node.from + 120));
      const cmdMatch = head.match(
        /^\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*(?:\[[^\]]*\]\s*)?/
      );
      if (!cmdMatch) return undefined;
      const cmd = cmdMatch[1]!;
      const openIdx = node.from + cmdMatch[0].length;
      const arg = readBalancedBraces(source, openIdx);
      if (!arg) return undefined;

      const title = cleanSectionTitle(arg.content) || arg.content.trim();
      if (!title) return undefined;
      items.push({
        level: SECTION_LEVELS[cmd] ?? 3,
        command: cmd,
        title,
        line: offsetToLine(node.from),
        offset: node.from,
        filePath,
      });
      return undefined;
    },
  });

  return items;
}

/**
 * Construye el esquema multi-archivo recorriendo `\input`, `\include` y `\subfile` desde `entryFile`.
 */
export function extractProjectOutline(
  docsMap: Record<string, string>,
  entryFile: string
): LatexOutlineItem[] {
  const visited = new Set<string>();
  const all: LatexOutlineItem[] = [];

  const resolveInc = (raw: string, curDir: string): string | null => {
    const cleaned = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!cleaned) return null;
    for (const cand of [
      cleaned,
      `${cleaned}.tex`,
      curDir ? `${curDir}/${cleaned}` : cleaned,
      curDir ? `${curDir}/${cleaned}.tex` : `${cleaned}.tex`,
    ]) {
      if (Object.prototype.hasOwnProperty.call(docsMap, cand)) return cand;
    }
    return null;
  };

  const visit = (filePath: string) => {
    if (visited.has(filePath)) return;
    const src = docsMap[filePath];
    if (src === undefined) return;
    visited.add(filePath);

    const fileSections = extractLatexOutline(src, filePath);
    const curDir = filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/')) : '';

    // Localizar \input/\include no comentados para intercalar sus secciones en orden de aparición
    const incEvents: Array<{ offset: number; target: string }> = [];
    const lines = src.split('\n');
    let runningOffset = 0;
    for (const ln of lines) {
      const uncommented = ln.replace(/(?<!\\)%.*$/, '');
      const incRe = /\\(?:input|include|subfile)\s*\{([^}]+)\}/g;
      let m: RegExpExecArray | null;
      while ((m = incRe.exec(uncommented)) !== null) {
        const resolved = resolveInc(m[1]!, curDir);
        if (resolved) {
          incEvents.push({ offset: runningOffset + m.index, target: resolved });
        }
      }
      runningOffset += ln.length + 1;
    }

    let secIdx = 0;
    for (const inc of incEvents) {
      while (secIdx < fileSections.length && fileSections[secIdx]!.offset < inc.offset) {
        all.push(fileSections[secIdx]!);
        secIdx++;
      }
      visit(inc.target);
    }
    while (secIdx < fileSections.length) {
      all.push(fileSections[secIdx]!);
      secIdx++;
    }
  };

  visit(entryFile);
  return all;
}

/**
 * Convierte una lista de secciones en un árbol jerárquico plegable normalizado
 * (sin sangría fantasma cuando el documento empieza en `\section` sin `\part`/`\chapter`, VIS-06).
 */
export function buildOutlineTree(items: LatexOutlineItem[]): LatexOutlineTreeNode[] {
  const roots: LatexOutlineTreeNode[] = [];
  const stack: LatexOutlineTreeNode[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const node: LatexOutlineTreeNode = {
      ...item,
      id: `${item.filePath ?? 'doc'}:${item.line}:${i}`,
      children: [],
    };

    while (stack.length > 0 && stack[stack.length - 1]!.level >= node.level) {
      stack.pop();
    }

    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1]!.children.push(node);
    }
    stack.push(node);
  }

  return roots;
}

export function extractLatexLabels(source: string): string[] {
  const uncommented = source
    .split('\n')
    .map((line) => line.replace(/(?<!\\)%.*$/, ''))
    .join('\n');
  const labels = new Set<string>();
  const regex = /\\(?:th|z)?label\{([^}\s]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(uncommented)) !== null) {
    if (m[1]) labels.add(m[1]);
  }
  return Array.from(labels);
}

export { latexParser };

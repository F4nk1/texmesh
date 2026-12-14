export {
  default as LatexLogParser,
  type LatexLogEntry,
  type LatexParserOptions,
  type ParseResult as LatexLogParseResult,
} from './log-parser/latex-log-parser.js';

export {
  default as BibLogParser,
  type BibLogEntry,
} from './log-parser/bib-log-parser.js';

export {
  explainLatexLogEntry,
  type HumanReadableLogHint,
} from './log-parser/human-readable-logs.js';

export {
  parseSynctexViewOutput,
  parseSynctexEditOutput,
} from './synctex/synctex-parser.js';

export {
  LaTeXLanguage,
  latexSupport,
  latexParser,
  createLatexCompletionSource,
  extractLatexOutline,
  extractProjectOutline,
  buildOutlineTree,
  extractLatexLabels,
  extractCustomLatexCommands,
  type LatexOutlineItem,
  type LatexOutlineTreeNode,
  type LatexSupportOptions,
} from './language/latex.js';

export {
  BibTeXLanguage,
  bibtexSupport,
  bibtexParser,
  extractBibKeys,
  extractBibEntries,
  type BibEntryMeta,
} from './language/bibtex.js';

export {
  lintLatexSource,
  lintBibtexSource,
  type LatexLintDiagnostic,
} from './linter/latex-linter.js';

export {
  countLatexWords,
  type LatexWordCountReport,
} from './word-count/word-count.js';

export {
  renderLatexMathToMathML,
  findMathExpressionAtOffset,
  stripMathDelimiters,
} from './math/latex-math-to-mathml.js';

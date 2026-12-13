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
  parseSynctexViewOutput,
  parseSynctexEditOutput,
} from './synctex/synctex-parser.js';

export {
  LaTeXLanguage,
  latexSupport,
  latexParser,
  createLatexCompletionSource,
  extractLatexOutline,
  extractLatexLabels,
  type LatexOutlineItem,
  type LatexSupportOptions,
} from './language/latex.js';

export {
  BibTeXLanguage,
  bibtexSupport,
  bibtexParser,
  extractBibKeys,
} from './language/bibtex.js';

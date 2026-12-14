import { indentNodeProp, LRLanguage, LanguageSupport } from '@codemirror/language';
import {
  snippetCompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { parser as bibtexParser } from '../lezer-bibtex/bibtex.mjs';

export interface BibEntryMeta {
  key: string;
  entryType: string;
  title?: string;
  author?: string;
  year?: string;
  venue?: string;
  file?: string;
}

const BIBTEX_SNIPPETS = [
  snippetCompletion(
    '@article{${key},\n  author  = {${Author}},\n  title   = {${Title}},\n  journal = {${Journal}},\n  year    = {${2026}},\n}\n',
    { label: '@article', type: 'keyword', detail: 'Journal article' }
  ),
  snippetCompletion(
    '@inproceedings{${key},\n  author    = {${Author}},\n  title     = {${Title}},\n  booktitle = {${Conference}},\n  year      = {${2026}},\n}\n',
    { label: '@inproceedings', type: 'keyword', detail: 'Conference paper' }
  ),
  snippetCompletion(
    '@book{${key},\n  author    = {${Author}},\n  title     = {${Title}},\n  publisher = {${Publisher}},\n  year      = {${2026}},\n}\n',
    { label: '@book', type: 'keyword', detail: 'Book' }
  ),
  snippetCompletion(
    '@phdthesis{${key},\n  author = {${Author}},\n  title  = {${Title}},\n  school = {${University}},\n  year   = {${2026}},\n}\n',
    { label: '@phdthesis', type: 'keyword', detail: 'PhD Thesis' }
  ),
  snippetCompletion(
    '@techreport{${key},\n  author      = {${Author}},\n  title       = {${Title}},\n  institution = {${Institution}},\n  year        = {${2026}},\n}\n',
    { label: '@techreport', type: 'keyword', detail: 'Technical report' }
  ),
  snippetCompletion(
    '@misc{${key},\n  author = {${Author}},\n  title  = {${Title}},\n  year   = {${2026}},\n  url    = {${https://...}},\n}\n',
    { label: '@misc', type: 'keyword', detail: 'Web / pre-print / misc' }
  ),
];

function bibtexCompletionSource(context: CompletionContext): CompletionResult | null {
  const match = context.matchBefore(/@[a-zA-Z]*$/);
  if (!match || (match.from === match.to && !context.explicit)) return null;
  return {
    from: match.from,
    options: BIBTEX_SNIPPETS,
  };
}

export const BibTeXLanguage = LRLanguage.define({
  name: 'bibtex',
  parser: bibtexParser.configure({
    props: [
      indentNodeProp.add({
        EntryBody: () => null,
        StringBody: () => null,
        PreambleBody: () => null,
        CommentBody: () => null,
        StringLiteral: () => null,
      }),
    ],
  }),
  languageData: {
    commentTokens: { line: '%' },
    autocomplete: bibtexCompletionSource,
  },
});

export function bibtexSupport(): LanguageSupport {
  return new LanguageSupport(BibTeXLanguage);
}

function stripBibLineComments(source: string): string {
  return source.replace(/^\s*%.*$/gm, '');
}

function extractBibField(block: string, fieldName: string): string | undefined {
  const re = new RegExp(`\\b${fieldName}\\s*=\\s*(?:\\{([^{}]*(?:\\{[^{}]*\\}[^{}]*)*)\\}|"([^"]*)"|(\\d{4}))`, 'i');
  const m = re.exec(block);
  const val = (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
  return val || undefined;
}

export function extractBibEntries(source: string, file?: string): BibEntryMeta[] {
  const clean = stripBibLineComments(source);
  const out: BibEntryMeta[] = [];
  const seen = new Set<string>();
  const headerRe = /@(?!comment\b|preamble\b|string\b)([a-zA-Z]+)\s*\{\s*([^,\s{}]+)\s*,/gi;

  let m: RegExpExecArray | null;
  while ((m = headerRe.exec(clean)) !== null) {
    const entryType = m[1]!.toLowerCase();
    const key = m[2]!.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);

    // Leer cuerpo balanceado de la entrada para extraer metadatos (author, title, year)
    let depth = 1;
    let pos = m.index + m[0].length;
    while (pos < clean.length && depth > 0) {
      if (clean[pos] === '{') depth++;
      else if (clean[pos] === '}') depth--;
      pos++;
    }
    const body = clean.slice(m.index + m[0].length, Math.max(m.index + m[0].length, pos - 1));

    out.push({
      key,
      entryType,
      title: extractBibField(body, 'title'),
      author: extractBibField(body, 'author'),
      year: extractBibField(body, 'year'),
      venue: extractBibField(body, 'journal') ?? extractBibField(body, 'booktitle'),
      file,
    });
  }
  return out;
}

export function extractBibKeys(source: string): string[] {
  return extractBibEntries(source).map((e) => e.key);
}

export { bibtexParser };

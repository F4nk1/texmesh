import { indentNodeProp, LRLanguage, LanguageSupport } from '@codemirror/language';
import { snippetCompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { parser as bibtexParser } from '../lezer-bibtex/bibtex.mjs';

const BIBTEX_SNIPPETS = [
  snippetCompletion(
    '@article{${key},\n  author  = {${Author}},\n  title   = {${Title}},\n  journal = {${Journal}},\n  year    = {${2026}},\n}\n',
    { label: '@article', type: 'keyword', detail: 'Artículo de revista' }
  ),
  snippetCompletion(
    '@inproceedings{${key},\n  author    = {${Author}},\n  title     = {${Title}},\n  booktitle = {${Conference}},\n  year      = {${2026}},\n}\n',
    { label: '@inproceedings', type: 'keyword', detail: 'Artículo de congreso' }
  ),
  snippetCompletion(
    '@book{${key},\n  author    = {${Author}},\n  title     = {${Title}},\n  publisher = {${Publisher}},\n  year      = {${2026}},\n}\n',
    { label: '@book', type: 'keyword', detail: 'Libro' }
  ),
  snippetCompletion(
    '@misc{${key},\n  author = {${Author}},\n  title  = {${Title}},\n  year   = {${2026}},\n  url    = {${https://...}},\n}\n',
    { label: '@misc', type: 'keyword', detail: 'Recurso web / misc' }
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
    autocomplete: bibtexCompletionSource,
  },
});

export function bibtexSupport(): LanguageSupport {
  return new LanguageSupport(BibTeXLanguage);
}

export function extractBibKeys(source: string): string[] {
  const keys = new Set<string>();
  const regex = /@(?!comment|preamble|string)[a-zA-Z]+\s*\{\s*([^,\s]+)\s*,/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(source)) !== null) {
    if (m[1]) keys.add(m[1]);
  }
  return Array.from(keys);
}

export { bibtexParser };

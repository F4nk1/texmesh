import { buildParserFile } from '@lezer/generator';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '../src');
const force = process.argv.includes('--force');

const grammars = [
  {
    name: 'latex',
    grammarPath: path.join(srcRoot, 'lezer-latex/latex.grammar'),
    tokensPath: path.join(srcRoot, 'lezer-latex/tokens.mjs'),
    parserOutputPath: path.join(srcRoot, 'lezer-latex/latex.mjs'),
    termsOutputPath: path.join(srcRoot, 'lezer-latex/latex.terms.mjs'),
    parserDtsPath: path.join(srcRoot, 'lezer-latex/latex.d.mts'),
    termsDtsPath: path.join(srcRoot, 'lezer-latex/latex.terms.d.mts'),
  },
  {
    name: 'bibtex',
    grammarPath: path.join(srcRoot, 'lezer-bibtex/bibtex.grammar'),
    tokensPath: path.join(srcRoot, 'lezer-bibtex/tokens.mjs'),
    parserOutputPath: path.join(srcRoot, 'lezer-bibtex/bibtex.mjs'),
    termsOutputPath: path.join(srcRoot, 'lezer-bibtex/bibtex.terms.mjs'),
    parserDtsPath: path.join(srcRoot, 'lezer-bibtex/bibtex.d.mts'),
    termsDtsPath: path.join(srcRoot, 'lezer-bibtex/bibtex.terms.d.mts'),
  },
];

let generatedCount = 0;
for (const g of grammars) {
  const outputsExist =
    existsSync(g.parserOutputPath) &&
    existsSync(g.termsOutputPath) &&
    existsSync(g.parserDtsPath) &&
    existsSync(g.termsDtsPath);

  if (!force && outputsExist) {
    const srcMtime = Math.max(statSync(g.grammarPath).mtimeMs, statSync(g.tokensPath).mtimeMs);
    const outMtime = Math.min(
      statSync(g.parserOutputPath).mtimeMs,
      statSync(g.termsOutputPath).mtimeMs,
      statSync(g.parserDtsPath).mtimeMs,
      statSync(g.termsDtsPath).mtimeMs
    );
    if (outMtime >= srcMtime) {
      continue;
    }
  }

  const grammarText = readFileSync(g.grammarPath, 'utf8');
  const { parser, terms } = buildParserFile(grammarText, {
    fileName: g.grammarPath,
    moduleStyle: 'es',
  });
  writeFileSync(g.parserOutputPath, parser, 'utf8');
  writeFileSync(g.termsOutputPath, terms, 'utf8');
  writeFileSync(
    g.parserDtsPath,
    "import type { LRParser } from '@lezer/lr';\nexport declare const parser: LRParser;\n",
    'utf8'
  );
  const termExports = Array.from(terms.matchAll(/\b([A-Za-z_]\w*)\s*=\s*\d+/g))
    .map((m) => `export declare const ${m[1]}: number;`)
    .join('\n');
  writeFileSync(g.termsDtsPath, (termExports || 'export {};') + '\n', 'utf8');
  generatedCount++;
}

if (generatedCount > 0) {
  console.log(`[latex-core] Generated ${generatedCount} Lezer parser(s).`);
}

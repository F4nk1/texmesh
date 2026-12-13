import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');

for (const dir of ['lezer-latex', 'lezer-bibtex']) {
  const srcDir = path.join(pkgRoot, 'src', dir);
  const dstDir = path.join(pkgRoot, 'dist', dir);
  mkdirSync(dstDir, { recursive: true });
  cpSync(srcDir, dstDir, {
    recursive: true,
    filter: (p) => p === srcDir || p.endsWith('.mjs') || p.endsWith('.d.mts'),
  });
}

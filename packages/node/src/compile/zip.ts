import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import type { CasBlobStore } from '../blobs/cas.js';

const TEXT_EXTENSIONS = new Set([
  '.tex',
  '.bib',
  '.sty',
  '.cls',
  '.clo',
  '.bst',
  '.txt',
  '.md',
  '.csv',
  '.tsv',
  '.json',
  '.tikz',
  '.pgf',
  '.ltx',
  '.def',
  '.fd',
]);

export function isTextProjectPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return false;
  return TEXT_EXTENSIONS.has(lower.slice(dot));
}

export function sanitizeZipRelPath(rawPath: string): string | null {
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.endsWith('/') || cleaned.includes('\0')) return null;
  const parts = cleaned.split('/').filter((p) => p.length > 0 && p !== '.');
  if (parts.length === 0 || parts.some((p) => p === '..' || p === '__MACOSX')) return null;
  if (parts[0]?.startsWith('.git')) return null;
  return parts.join('/');
}

export function exportProjectToZip(
  docs: Record<string, string>,
  blobs: Record<string, string>,
  cas: CasBlobStore
): Uint8Array {
  const archive: Record<string, Uint8Array> = {};
  for (const [p, text] of Object.entries(docs)) {
    const safe = sanitizeZipRelPath(p);
    if (safe) archive[safe] = strToU8(text);
  }
  for (const [p, hash] of Object.entries(blobs)) {
    const safe = sanitizeZipRelPath(p);
    const bytes = cas.get(hash);
    if (safe && bytes) archive[safe] = bytes;
  }
  return zipSync(archive, { level: 6 });
}

export async function importProjectFromZip(
  zipBytes: Uint8Array,
  cas: CasBlobStore
): Promise<{ docs: Record<string, string>; blobs: Record<string, { hash: string; size: number }> }> {
  const extracted = unzipSync(zipBytes);
  const docs: Record<string, string> = {};
  const blobs: Record<string, { hash: string; size: number }> = {};

  // Detectar si todo el ZIP viene dentro de una única carpeta raíz (estilo GitHub/Overleaf)
  const rawNames = Object.keys(extracted)
    .map(sanitizeZipRelPath)
    .filter((p): p is string => p !== null);
  const topFolders = new Set(rawNames.map((p) => (p.includes('/') ? p.split('/')[0]! : '')));
  const stripRoot = topFolders.size === 1 && !topFolders.has('') ? Array.from(topFolders)[0]! + '/' : '';

  for (const [rawName, data] of Object.entries(extracted)) {
    const safe = sanitizeZipRelPath(rawName);
    if (!safe) continue;
    const finalPath = stripRoot && safe.startsWith(stripRoot) ? safe.slice(stripRoot.length) : safe;
    if (!finalPath) continue;

    if (isTextProjectPath(finalPath)) {
      docs[finalPath] = strFromU8(data);
    } else {
      const hash = await cas.put(data);
      blobs[finalPath] = { hash, size: data.byteLength };
    }
  }

  return { docs, blobs };
}

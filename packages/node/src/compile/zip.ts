import { unzipSync, zipSync, strToU8 } from 'fflate';
import type { CasBlobStore } from '../blobs/cas.js';

const TEXT_EXTENSIONS = new Set([
  '.tex',
  '.bib',
  '.sty',
  '.cls',
  '.clo',
  '.bst',
  '.bbx',
  '.cbx',
  '.cfg',
  '.def',
  '.fd',
  '.txt',
  '.md',
  '.csv',
  '.tsv',
  '.json',
  '.tikz',
  '.pgf',
  '.ltx',
  '.dtx',
  '.ins',
  '.lua',
  '.py',
  '.gnuplot',
  '.rnw',
  '.yaml',
  '.yml',
  '.xml',
]);

const IGNORED_EXTENSIONS = new Set([
  '.aux',
  '.log',
  '.out',
  '.toc',
  '.lof',
  '.lot',
  '.fls',
  '.fdb_latexmk',
  '.bbl',
  '.blg',
  '.nav',
  '.snm',
  '.vrb',
  '.bcf',
  '.run.xml',
  '.idx',
  '.ilg',
  '.ind',
]);

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.eps': 'application/postscript',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export function inferMimeType(filePath: string): string {
  const lower = filePath.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return 'application/octet-stream';
  return MIME_BY_EXT[lower.slice(dot)] ?? 'application/octet-stream';
}

export function isTextProjectPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return false;
  return TEXT_EXTENSIONS.has(lower.slice(dot));
}

function isIgnoredBuildArtifact(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (base === '.ds_store' || base === 'thumbs.db' || base.startsWith('._')) return true;
  if (lower.endsWith('.synctex.gz') || lower.endsWith('.run.xml')) return true;
  const dot = base.lastIndexOf('.');
  if (dot !== -1 && IGNORED_EXTENSIONS.has(base.slice(dot))) return true;
  return false;
}

function decodeTextSafe(bytes: Uint8Array): string {
  // Strip UTF-8 BOM if present
  const clean =
    bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
      ? bytes.subarray(3)
      : bytes;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(clean);
  } catch {
    return new TextDecoder('iso-8859-1').decode(clean);
  }
}

export function detectMainTexFile(docs: Record<string, string>): string | null {
  const texPaths = Object.keys(docs).filter((p) => p.toLowerCase().endsWith('.tex'));
  if (texPaths.length === 0) return null;

  const hasDocClass = (p: string) => /\\documentclass\b/.test(docs[p] ?? '');
  const rootTex = texPaths.filter((p) => !p.includes('/'));

  // 1. Root main.tex with \documentclass
  const rootMain = rootTex.find((p) => p.toLowerCase() === 'main.tex');
  if (rootMain && hasDocClass(rootMain)) return rootMain;

  // 2. Any root .tex with \documentclass
  const rootWithClass = rootTex.find(hasDocClass);
  if (rootWithClass) return rootWithClass;

  // 3. Any nested .tex with \documentclass
  const anyWithClass = texPaths.find(hasDocClass);
  if (anyWithClass) return anyWithClass;

  // 4. Root main.tex or first .tex
  return rootMain ?? rootTex[0] ?? texPaths[0] ?? null;
}

export function sanitizeZipRelPath(rawPath: string): string | null {
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.endsWith('/') || cleaned.includes('\0')) return null;
  const parts = cleaned.split('/').filter((p) => p.length > 0 && p !== '.');
  if (parts.length === 0 || parts.some((p) => p === '..' || p === '__MACOSX')) return null;
  if (parts[0]?.startsWith('.git')) return null;
  const joined = parts.join('/');
  if (isIgnoredBuildArtifact(joined)) return null;
  return joined;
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

export const MAX_ZIP_COMPRESSED_BYTES = 60 * 1024 * 1024; // 60 MiB
export const MAX_ZIP_EXTRACTED_BYTES = 120 * 1024 * 1024; // 120 MiB
export const MAX_ZIP_ENTRIES = 1200;

export async function importProjectFromZip(
  zipBytes: Uint8Array,
  cas: CasBlobStore
): Promise<{
  docs: Record<string, string>;
  blobs: Record<string, { hash: string; size: number; mimeType: string }>;
  detectedMainFile: string | null;
}> {
  if (zipBytes.byteLength > MAX_ZIP_COMPRESSED_BYTES) {
    throw new Error(
      `El archivo ZIP excede el límite máximo comprimido (${MAX_ZIP_COMPRESSED_BYTES} bytes)`
    );
  }
  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(zipBytes, {
      filter(file) {
        if (file.originalSize > MAX_ZIP_EXTRACTED_BYTES) {
          throw new Error('Entrada en ZIP excede el tamaño descomprimido permitido');
        }
        return true;
      },
    });
  } catch (err) {
    throw new Error(
      `El archivo ZIP está dañado o excede los límites de seguridad: ${
        err instanceof Error ? err.message : 'formato inválido'
      }`
    );
  }

  const entries = Object.entries(extracted);
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new Error(`El archivo ZIP contiene demasiadas entradas (${entries.length} > ${MAX_ZIP_ENTRIES})`);
  }
  let totalExtracted = 0;
  for (const [, data] of entries) {
    totalExtracted += data.byteLength;
    if (totalExtracted > MAX_ZIP_EXTRACTED_BYTES) {
      throw new Error(
        `El contenido descomprimido del ZIP excede el límite de seguridad (${MAX_ZIP_EXTRACTED_BYTES} bytes)`
      );
    }
  }

  const docs: Record<string, string> = {};
  const blobs: Record<string, { hash: string; size: number; mimeType: string }> = {};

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
      docs[finalPath] = decodeTextSafe(data);
    } else {
      const hash = await cas.put(data);
      blobs[finalPath] = { hash, size: data.byteLength, mimeType: inferMimeType(finalPath) };
    }
  }

  return { docs, blobs, detectedMainFile: detectMainTexFile(docs) };
}

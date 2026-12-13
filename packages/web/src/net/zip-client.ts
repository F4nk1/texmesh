/**
 * Client-side ZIP parser, offline-first Yjs/IndexedDB project seeder, and ZIP exporter.
 * Powered by `fflate` so ZIP import & export work reliably both online and offline.
 */
import { unzipSync, zipSync, strToU8 } from 'fflate';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import type { ProjectManifestEntry } from '@texmesh/protocol';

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

function isIgnoredArtifact(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (base === '.ds_store' || base === 'thumbs.db' || base.startsWith('._')) return true;
  if (lower.endsWith('.synctex.gz') || lower.endsWith('.run.xml')) return true;
  const dot = base.lastIndexOf('.');
  if (dot !== -1 && IGNORED_EXTENSIONS.has(base.slice(dot))) return true;
  return false;
}

function sanitizeZipPath(rawPath: string): string | null {
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.endsWith('/') || cleaned.includes('\0')) return null;
  const parts = cleaned.split('/').filter((p) => p.length > 0 && p !== '.');
  if (parts.length === 0 || parts.some((p) => p === '..' || p === '__MACOSX')) return null;
  if (parts[0]?.startsWith('.git')) return null;
  const joined = parts.join('/');
  if (isIgnoredArtifact(joined)) return null;
  return joined;
}

function decodeTextSafe(bytes: Uint8Array): string {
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

  const rootMain = rootTex.find((p) => p.toLowerCase() === 'main.tex');
  if (rootMain && hasDocClass(rootMain)) return rootMain;

  const rootWithClass = rootTex.find(hasDocClass);
  if (rootWithClass) return rootWithClass;

  const anyWithClass = texPaths.find(hasDocClass);
  if (anyWithClass) return anyWithClass;

  return rootMain ?? rootTex[0] ?? texPaths[0] ?? null;
}

export interface ParsedClientZip {
  docs: Record<string, string>;
  blobs: Array<{ path: string; bytes: Uint8Array; mimeType: string }>;
  detectedMainFile: string | null;
  totalFiles: number;
}

export function parseZipClient(zipBytes: Uint8Array): ParsedClientZip {
  if (zipBytes.byteLength === 0) {
    throw new Error('The ZIP file is empty.');
  }

  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(zipBytes);
  } catch (err) {
    throw new Error(
      `Invalid or unsupported ZIP archive (${err instanceof Error ? err.message : 'corrupt file'}).`
    );
  }

  const rawNames = Object.keys(extracted)
    .map(sanitizeZipPath)
    .filter((p): p is string => p !== null);

  if (rawNames.length === 0) {
    throw new Error('The ZIP archive does not contain any valid LaTeX or asset files.');
  }

  // Strip a single wrapping root directory (standard Overleaf / GitHub ZIP export behavior)
  const topFolders = new Set(rawNames.map((p) => (p.includes('/') ? p.split('/')[0]! : '')));
  const stripRoot =
    topFolders.size === 1 && !topFolders.has('') ? Array.from(topFolders)[0]! + '/' : '';

  const docs: Record<string, string> = {};
  const blobs: Array<{ path: string; bytes: Uint8Array; mimeType: string }> = [];

  for (const [rawName, data] of Object.entries(extracted)) {
    const safe = sanitizeZipPath(rawName);
    if (!safe) continue;
    const finalPath = stripRoot && safe.startsWith(stripRoot) ? safe.slice(stripRoot.length) : safe;
    if (!finalPath) continue;

    if (isTextProjectPath(finalPath)) {
      docs[finalPath] = decodeTextSafe(data);
    } else {
      blobs.push({
        path: finalPath,
        bytes: data,
        mimeType: inferMimeType(finalPath),
      });
    }
  }

  return {
    docs,
    blobs,
    detectedMainFile: detectMainTexFile(docs),
    totalFiles: Object.keys(docs).length + blobs.length,
  };
}

/**
 * Populates a project's Yjs manifest + document Y.Docs directly in IndexedDB so
 * projects created or imported offline open immediately with all files intact,
 * and automatically sync to the Leader node the moment a node connects.
 */
export async function seedOfflineProjectInIndexedDb(
  projectId: string,
  docs: Record<string, string>
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;

  const manifestDoc = new Y.Doc();
  const manifestIdb = new IndexeddbPersistence(`texmesh-manifest-${projectId}`, manifestDoc);
  await manifestIdb.whenSynced;

  const filesMap = manifestDoc.getMap<ProjectManifestEntry>('files');
  const existingByPath = new Map<string, ProjectManifestEntry>();
  filesMap.forEach((entry) => existingByPath.set(entry.path, entry));

  const now = Date.now();
  const docPersistPromises: Promise<void>[] = [];

  manifestDoc.transact(() => {
    for (const [filePath, content] of Object.entries(docs)) {
      const prev = existingByPath.get(filePath);
      const docId = prev?.kind === 'doc' && prev.docId ? prev.docId : `doc_${crypto.randomUUID().slice(0, 12)}`;
      if (prev && prev.fileId !== docId) {
        filesMap.delete(prev.fileId);
      }
      filesMap.set(docId, {
        fileId: docId,
        path: filePath,
        kind: 'doc',
        docId,
        updatedAt: now,
      });

      docPersistPromises.push(
        (async () => {
          const ydoc = new Y.Doc();
          const docIdb = new IndexeddbPersistence(`texmesh-doc-${projectId}-${docId}`, ydoc);
          await docIdb.whenSynced;
          ydoc.transact(() => {
            const ytext = ydoc.getText('source');
            if (ytext.length > 0) ytext.delete(0, ytext.length);
            ytext.insert(0, content);
          });
          // Small tick to flush IndexedDB transaction cleanly before destroying handle
          await new Promise((r) => setTimeout(r, 30));
          await docIdb.destroy();
          ydoc.destroy();
        })()
      );
    }
  });

  await Promise.all(docPersistPromises);
  await new Promise((r) => setTimeout(r, 40));
  await manifestIdb.destroy();
  manifestDoc.destroy();
}

export function createDefaultStarterTex(projectName: string): string {
  const safeTitle = projectName.replace(/[{}\\$%&_#]/g, '');
  return `\\documentclass{article}
\\usepackage[utf8]{inputenc}
\\usepackage{graphicx}

\\title{${safeTitle || 'Untitled Project'}}
\\author{}
\\date{\\today}

\\begin{document}

\\maketitle

\\section{Introduction}

\\end{document}
`;
}

export function buildClientZipBlob(docs: Record<string, string>): Blob {
  const archive: Record<string, Uint8Array> = {};
  for (const [path, text] of Object.entries(docs)) {
    const safe = sanitizeZipPath(path);
    if (safe) archive[safe] = strToU8(text);
  }
  const zipped = zipSync(archive, { level: 6 });
  return new Blob([zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer], {
    type: 'application/zip',
  });
}

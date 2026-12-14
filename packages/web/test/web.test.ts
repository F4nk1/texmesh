import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { ProjectSession, sanitizeProjectPath } from '../src/texmesh/sync/project-session.js';
import { parseZipClient } from '../src/texmesh/sync/zip-client.js';
import { TRANSLATIONS, translate } from '../src/texmesh/i18n/translations.js';
import { LATEX_TEMPLATES } from '../src/overleaf/templates.js';
import { computeLineDiff } from '../src/features/history/HistoryPanel.js';
import {
  findEnclosingCommand,
  findEnclosingTabular,
} from '../src/features/source-editor/commands/formatting.js';

describe('@texmesh/web ProjectSession local-first state', () => {
  it('manages manifest entries, folders, sanitization, projectMeta, and CRDT commentThreads offline', () => {
    const session = new ProjectSession({
      projectId: 'proj-offline-test',
      edgeUrl: 'http://127.0.0.1:1',
      projectToken: 'dummy',
      user: { id: 'u1', alias: 'Ana', color: '#38bdf8' },
    });

    expect(sanitizeProjectPath('../../etc//passwd')).toBe('etc/passwd');
    expect(sanitizeProjectPath('\\sections\\intro.tex')).toBe('sections/intro.tex');

    const entry = session.createDocFile('main.tex', '\\section{Hola}');
    expect(session.listFiles()).toHaveLength(1);
    expect(session.listFiles()[0]?.path).toBe('main.tex');

    // Duplicate path collision protection
    expect(() => session.createDocFile('main.tex', 'dup')).toThrow(/already exists/i);

    // Folders & recursive rename
    session.createFolder('chapters');
    const ch1 = session.createDocFile('chapters/ch1.tex', '\\chapter{One}');
    session.renameFolder('chapters', 'sections');
    expect(session.listFiles().some((f) => f.path === 'sections/ch1.tex')).toBe(true);
    expect(session.listFiles().some((f) => f.path === 'sections' && f.kind === 'folder')).toBe(true);

    // Project meta CRDT sync
    session.setProjectMeta({ mainFile: 'paper/main.tex', compiler: 'xelatex' });
    expect(session.getProjectMetaMap().get('mainFile')).toBe('paper/main.tex');
    expect(session.getProjectMetaMap().get('compiler')).toBe('xelatex');

    // CRDT-safe Y.Map comment threads
    const thr = session.createCommentThread({
      docId: ch1.docId!,
      filePath: 'sections/ch1.tex',
      anchorFromB64: 'AA==',
      anchorToB64: 'AQ==',
      quotedText: 'One',
      body: 'Expand intro',
    });
    session.addCommentReply(thr.id, 'Done!');
    session.toggleCommentResolved(thr.id);
    const listed = session.listCommentThreads();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.resolved).toBe(true);
    expect(listed[0]?.messages).toHaveLength(2);
    session.editCommentMessage(thr.id, listed[0]!.messages[1]!.id, 'Updated reply');
    expect(session.listCommentThreads()[0]?.messages[1]?.body).toBe('Updated reply');
    session.deleteCommentThread(thr.id);
    expect(session.listCommentThreads()).toHaveLength(0);

    session.renameFile(entry.fileId, 'paper/main.tex');
    expect(session.listFiles().some((f) => f.path === 'paper/main.tex')).toBe(true);

    const ydoc = session.openDoc(entry.docId!);
    expect(ydoc.getText('source').toString()).toBe('\\section{Hola}');

    session.addBlobFile('assets/fig1.png', 'a'.repeat(64), 1024, 'image/png');
    session.deleteFolder('sections');
    expect(session.listFiles().some((f) => f.path.startsWith('sections'))).toBe(false);

    session.destroy();
  });

  it('parses Overleaf-style ZIPs, strips root folder, ignores aux/log/MACOSX, decodes ISO-8859-1, and detects \\documentclass', () => {
    const latin1Section = new Uint8Array([
      ...strToU8('\\section{Introducci'),
      0xf3,
      ...strToU8('n}'),
    ]);

    const zipped = zipSync({
      'mi-tesis/tesis.tex': strToU8('\\documentclass{report}\n\\begin{document}\nHi\n\\end{document}\n'),
      'mi-tesis/caps/intro.tex': latin1Section,
      'mi-tesis/img/fig1.png': new Uint8Array([137, 80, 78, 71]),
      'mi-tesis/tesis.aux': strToU8('junk aux'),
      'mi-tesis/tesis.log': strToU8('junk log'),
      '__MACOSX/mi-tesis/._tesis.tex': strToU8('mac junk'),
    });

    const parsed = parseZipClient(zipped);
    expect(parsed.detectedMainFile).toBe('tesis.tex');
    expect(Object.keys(parsed.docs).sort()).toEqual(['caps/intro.tex', 'tesis.tex']);
    expect(parsed.docs['caps/intro.tex']).toBe('\\section{Introducción}');
    expect(parsed.blobs).toHaveLength(1);
    expect(parsed.blobs[0]?.path).toBe('img/fig1.png');
    expect(parsed.blobs[0]?.mimeType).toBe('image/png');

    expect(() => parseZipClient(new Uint8Array([1, 2, 3]))).toThrow(/Invalid or unsupported ZIP/);
  });

  it('has complete bilingual ES/EN translation parity and parameter interpolation', () => {
    const esKeys = Object.keys(TRANSLATIONS.es).sort();
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    expect(esKeys).toEqual(enKeys);
    expect(translate('es', 'dash.showingCount', { shown: 3, total: 5 })).toContain('3');
    expect(translate('en', 'dash.showingCount', { shown: 3, total: 5 })).toContain('5');
  });

  it('generates valid starter LaTeX templates for all 5 Overleaf templates', () => {
    expect(LATEX_TEMPLATES.length).toBeGreaterThanOrEqual(5);
    for (const tpl of LATEX_TEMPLATES) {
      const files = tpl.buildFiles('My Paper', 'Ada Lovelace');
      const main = files[tpl.mainFile];
      expect(main).toBeTruthy();
      expect(main).toContain('\\documentclass');
      expect(main).toContain('\\begin{document}');
      expect(main).toContain('\\end{document}');
    }
  });

  it('computes accurate History line-by-line diffs and editor AST formatting helpers', () => {
    const diff = computeLineDiff('a\nb\nc', 'a\nb2\nc\nd');
    expect(diff.some((l) => l.kind === 'del' && l.text === 'b')).toBe(true);
    expect(diff.some((l) => l.kind === 'add' && l.text === 'b2')).toBe(true);
    expect(diff.some((l) => l.kind === 'add' && l.text === 'd')).toBe(true);

    const src = 'Hello \\textbf{world} here';
    const enc = findEnclosingCommand(src, 15, 18, ['textbf']);
    expect(enc).not.toBeNull();
    expect(src.slice(enc!.innerFrom, enc!.innerTo)).toBe('world');

    const tabSrc = '\\begin{tabular}{|c|c|}\n  A & B \\\\\n\\end{tabular}';
    const tab = findEnclosingTabular(tabSrc, 28);
    expect(tab).not.toBeNull();
    expect(tab?.colSpec).toBe('|c|c|');
  });

  it('auto-opens and tracks all manifest doc entries (including .sty and unopened .tex files) for sync', async () => {
    const session = new ProjectSession({
      projectId: 'proj-eager-sync-test',
      edgeUrl: 'http://127.0.0.1:1',
      projectToken: 'dummy',
      user: { id: 'u1', alias: 'Ana', color: '#38bdf8' },
    });

    session.getFilesMap().set('doc_sty', {
      fileId: 'doc_sty',
      path: 'formato.sty',
      kind: 'doc',
      docId: 'doc_sty',
      updatedAt: Date.now(),
    });
    session.getFilesMap().set('doc_portada', {
      fileId: 'doc_portada',
      path: 'portada.tex',
      kind: 'doc',
      docId: 'doc_portada',
      updatedAt: Date.now(),
    });

    await session.flushPendingSync(200);
    const openMap = session.getOpenDocsTextMap();
    expect(Object.keys(openMap).sort()).toEqual(['formato.sty', 'portada.tex']);

    session.destroy();
  });
});

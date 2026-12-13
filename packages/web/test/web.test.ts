import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { ProjectSession } from '../src/net/project-session.js';
import { parseZipClient } from '../src/net/zip-client.js';

describe('@texmesh/web ProjectSession local-first state', () => {
  it('manages manifest entries by immutable fileId, renames safely, and opens lazy docs offline', () => {
    const session = new ProjectSession({
      projectId: 'proj-offline-test',
      edgeUrl: 'http://127.0.0.1:1',
      projectToken: 'dummy',
      user: { id: 'u1', alias: 'Ana', color: '#38bdf8' },
    });

    const entry = session.createDocFile('main.tex', '\\section{Hola}');
    expect(session.listFiles()).toHaveLength(1);
    expect(session.listFiles()[0]?.path).toBe('main.tex');

    session.renameFile(entry.fileId, 'paper/main.tex');
    expect(session.listFiles()[0]?.path).toBe('paper/main.tex');

    const ydoc = session.openDoc(entry.docId!);
    expect(ydoc.getText('source').toString()).toBe('\\section{Hola}');

    session.addBlobFile('assets/fig1.png', 'a'.repeat(64), 1024, 'image/png');
    expect(session.listFiles()).toHaveLength(2);

    session.deleteFile(entry.fileId);
    expect(session.listFiles()).toHaveLength(1);

    session.destroy();
  });

  it('parses Overleaf-style ZIPs, strips root folder, ignores aux/log/MACOSX, decodes ISO-8859-1, and detects \\documentclass', () => {
    // ISO-8859-1 bytes for "Introducción" (0xf3 = ó)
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
});

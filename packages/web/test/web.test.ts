import { describe, expect, it } from 'vitest';
import { ProjectSession } from '../src/net/project-session.js';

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
});

import type { Hono } from 'hono';
import {
  canEditRole,
  localizeApiError,
  randomHex,
  resolveAcceptLocale,
  type ProjectManifestEntry,
} from '@texmesh/protocol';
import type { CasBlobStore } from '../../blobs/cas.js';
import {
  MAX_ZIP_COMPRESSED_BYTES,
  exportProjectToZip,
  importProjectFromZip,
} from '../../compile/zip.js';
import type { NodeStore } from '../../db/store.js';
import type { NodeAuthHelpers } from '../../middleware/auth.js';
import type { YjsHub } from '../../sync/yjs-hub.js';

export function registerZipRoutes(
  app: Hono,
  deps: {
    store: NodeStore;
    cas: CasBlobStore;
    hub: YjsHub;
    auth: NodeAuthHelpers;
    announceProjectToReplicas: (projectId: string) => void;
  }
): void {
  app.get('/api/projects/:id/export.zip', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const tokenQuery = c.req.query('token');
    const authHeader =
      c.req.header('authorization') ?? (tokenQuery ? `Bearer ${tokenQuery}` : undefined);
    const auth = await deps.auth.authenticateRequest(authHeader);
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!role) return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);

    const { docs, blobs } = deps.hub.exportProjectFiles(projectId);
    const zipBytes = exportProjectToZip(docs, blobs, deps.cas);
    return new Response(Buffer.from(zipBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${projectId}.zip"`,
        'Access-Control-Allow-Origin': '*',
      },
    });
  });

  app.post('/api/projects/:id/import.zip', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!canEditRole(role ?? undefined)) {
      return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    }

    const contentLen = Number(c.req.header('content-length') ?? 0);
    if (contentLen > MAX_ZIP_COMPRESSED_BYTES) {
      return c.json({ error: localizeApiError('ZIP_TOO_LARGE', locale) }, 413);
    }
    const zipBytes = new Uint8Array(await c.req.arrayBuffer());
    if (zipBytes.byteLength === 0) {
      return c.json({ error: 'Empty ZIP archive' }, 400);
    }
    if (zipBytes.byteLength > MAX_ZIP_COMPRESSED_BYTES) {
      return c.json({ error: localizeApiError('ZIP_TOO_LARGE', locale) }, 413);
    }

    let imported;
    try {
      imported = await importProjectFromZip(zipBytes, deps.cas);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Invalid ZIP' }, 400);
    }

    const room = deps.hub.getOrLoadRoom(projectId);
    const filesMap = room.manifest.doc.getMap<ProjectManifestEntry>('files');
    const now = Date.now();

    const existingByPath = new Map<string, ProjectManifestEntry>();
    filesMap.forEach((entry) => {
      existingByPath.set(entry.path, entry);
    });

    room.manifest.doc.transact(() => {
      for (const [filePath, content] of Object.entries(imported.docs)) {
        const prev = existingByPath.get(filePath);
        const docId = prev?.kind === 'doc' && prev.docId ? prev.docId : `doc_${randomHex(6)}`;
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
        const doc = deps.hub.getOrLoadDoc(projectId, docId);
        doc.transact(() => {
          const ytext = doc.getText('source');
          if (ytext.length > 0) ytext.delete(0, ytext.length);
          ytext.insert(0, content);
        }, 'zip-import');
      }
      for (const [filePath, blobInfo] of Object.entries(imported.blobs)) {
        const prev = existingByPath.get(filePath);
        const fileId = prev?.kind === 'blob' ? prev.fileId : `blob_${randomHex(6)}`;
        if (prev && prev.fileId !== fileId) {
          filesMap.delete(prev.fileId);
        }
        filesMap.set(fileId, {
          fileId,
          path: filePath,
          kind: 'blob',
          blobHash: blobInfo.hash,
          mimeType: blobInfo.mimeType,
          size: blobInfo.size,
          updatedAt: now,
        });
      }
    }, 'zip-import');

    const curProj = deps.store.getLocalProject(projectId);
    deps.store.upsertLocalProject({
      id: projectId,
      name: curProj?.name ?? projectId,
      ownerId: curProj?.ownerId ?? (role === 'OWNER' ? auth.claims.sub : undefined),
      mainFile: imported.detectedMainFile ?? curProj?.mainFile ?? 'main.tex',
      compiler: curProj?.compiler ?? 'pdflatex',
      membersOnlyReplication: curProj?.membersOnlyReplication,
      updatedAt: now,
    });

    deps.hub.flushDirty();
    deps.announceProjectToReplicas(projectId);

    return c.json({
      importedDocs: Object.keys(imported.docs).length,
      importedBlobs: Object.keys(imported.blobs).length,
      detectedMainFile: imported.detectedMainFile,
      entries: deps.hub.listManifestEntries(projectId),
    });
  });
}

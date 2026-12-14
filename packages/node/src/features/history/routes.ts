import type { Hono } from 'hono';
import { canEditRole, localizeApiError, resolveAcceptLocale } from '@texmesh/protocol';
import type { CasBlobStore } from '../../blobs/cas.js';
import { exportProjectToZip } from '../../compile/zip.js';
import type { NodeStore, SnapshotRecord } from '../../db/store.js';
import { parseJsonBody, type NodeAuthHelpers } from '../../middleware/auth.js';
import type { YjsHub } from '../../sync/yjs-hub.js';

export function registerHistoryRoutes(
  app: Hono,
  deps: {
    store: NodeStore;
    cas: CasBlobStore;
    hub: YjsHub;
    auth: NodeAuthHelpers;
    broadcastSnapshotToReplicas: (projectId: string, snapshot: SnapshotRecord) => void;
  }
): void {
  app.get('/api/projects/:id/snapshots', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!role) return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    return c.json({ snapshots: deps.store.listSnapshots(projectId) });
  });

  app.get('/api/projects/:id/snapshots/:snapId', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!role) return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    const snap = deps.store.getSnapshot(projectId, c.req.param('snapId'));
    if (!snap) return c.json({ error: 'Snapshot not found' }, 404);
    return c.json({ snapshot: snap });
  });

  app.get('/api/projects/:id/snapshots/:snapId/export.zip', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const tokenQuery = c.req.query('token');
    const authHeader =
      c.req.header('authorization') ?? (tokenQuery ? `Bearer ${tokenQuery}` : undefined);
    const auth = await deps.auth.authenticateRequest(authHeader);
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!role) return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);

    const snap = deps.store.getSnapshot(projectId, c.req.param('snapId'));
    if (!snap) return c.json({ error: 'Snapshot not found' }, 404);
    const docs: Record<string, string> = {};
    const blobs: Record<string, string> = {};
    for (const f of snap.files) {
      if (f.kind === 'doc') docs[f.path] = f.content ?? '';
      else if (f.kind === 'blob' && f.blobHash) blobs[f.path] = f.blobHash;
    }
    const zipBytes = exportProjectToZip(docs, blobs, deps.cas);
    return new Response(Buffer.from(zipBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${projectId}-${snap.id}.zip"`,
        'Access-Control-Allow-Origin': '*',
      },
    });
  });

  app.post('/api/projects/:id/snapshots', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!canEditRole(role ?? undefined)) {
      return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    }
    const body = await parseJsonBody<{ label?: string; auto?: boolean }>(c, true);
    const snap = deps.hub.createSnapshot(
      projectId,
      body.label ?? '',
      auth.claims.email,
      Boolean(body.auto)
    );
    deps.broadcastSnapshotToReplicas(projectId, snap);
    return c.json({ snapshot: snap }, 201);
  });

  app.post('/api/projects/:id/snapshots/:snapId/restore', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!canEditRole(role ?? undefined)) {
      return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    }
    const snap = deps.hub.restoreSnapshot(projectId, c.req.param('snapId'));
    return c.json({ restored: true, snapshot: snap });
  });

  app.post('/api/projects/:id/snapshots/:snapId/restore-file', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!canEditRole(role ?? undefined)) {
      return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    }
    const body = await parseJsonBody<{ path?: string }>(c);
    if (!body.path) return c.json({ error: 'path required' }, 400);
    const restoredFile = deps.hub.restoreSnapshotFile(projectId, c.req.param('snapId'), body.path);
    return c.json({ restored: true, file: restoredFile });
  });
}

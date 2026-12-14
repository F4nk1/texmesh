import type { Hono } from 'hono';
import {
  canEditRole,
  localizeApiError,
  resolveAcceptLocale,
  type AuthJwtClaims,
} from '@texmesh/protocol';
import type { CasBlobStore } from '../../blobs/cas.js';
import type { NodeStore } from '../../db/store.js';
import { parseJsonBody, type NodeAuthHelpers } from '../../middleware/auth.js';

export const MAX_BLOB_BYTES = 50 * 1024 * 1024; // 50 MiB

const SAFE_INLINE_BLOB_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'text/plain',
  'text/plain; charset=utf-8',
]);

function resolveWritableProjectIds(
  claims: AuthJwtClaims,
  queryProjectId: string | undefined,
  auth: NodeAuthHelpers,
  store: NodeStore
): { allowed: boolean; projectIds: string[] } {
  if (queryProjectId) {
    const role = auth.resolveProjectRole(claims, queryProjectId);
    return { allowed: canEditRole(role ?? undefined), projectIds: role ? [queryProjectId] : [] };
  }

  if (claims.projects) {
    const editableIds = Object.entries(claims.projects)
      .filter(([, role]) => canEditRole(role))
      .map(([pid]) => pid);
    return { allowed: editableIds.length > 0, projectIds: editableIds };
  }

  if (claims.canBeHost || claims.isAdmin) {
    return { allowed: true, projectIds: [] };
  }

  if (claims.tokenType === 'user_session') {
    const ownedLocal = store
      .listLocalProjects()
      .filter((p) => p.ownerId === claims.sub)
      .map((p) => p.id);
    return { allowed: ownedLocal.length > 0, projectIds: ownedLocal };
  }

  return { allowed: false, projectIds: [] };
}

function canReadBlob(
  claims: AuthJwtClaims,
  hash: string,
  queryProjectId: string | undefined,
  auth: NodeAuthHelpers,
  store: NodeStore
): boolean {
  // Tokens de proyecto (`project_access`) SIEMPRE quedan estrictamente confinados a `claims.projects`
  if (claims.tokenType === 'node_host' || claims.isAdmin) {
    return true;
  }
  if (claims.tokenType === 'user_session' && claims.canBeHost && !queryProjectId) {
    return true;
  }

  if (queryProjectId) {
    const role = auth.resolveProjectRole(claims, queryProjectId);
    if (!role) return false;
    return (
      auth.isBlobReferencedByProject(queryProjectId, hash) ||
      store.isBlobUploadedForProject(queryProjectId, hash)
    );
  }

  const candidateProjects = new Set<string>();
  if (claims.projects) {
    for (const pid of Object.keys(claims.projects)) {
      candidateProjects.add(pid);
    }
  }
  if (claims.tokenType === 'user_session') {
    for (const lp of store.listLocalProjects()) {
      if (lp.ownerId === claims.sub) candidateProjects.add(lp.id);
    }
  }

  for (const pid of candidateProjects) {
    if (
      auth.isBlobReferencedByProject(pid, hash) ||
      store.isBlobUploadedForProject(pid, hash)
    ) {
      return true;
    }
  }

  return false;
}

export function registerBlobRoutes(
  app: Hono,
  deps: {
    cas: CasBlobStore;
    store: NodeStore;
    auth: NodeAuthHelpers;
  }
): void {
  app.post('/api/blobs/missing', async (c) => {
    const auth = await deps.auth.authenticateRequest(
      c.req.header('authorization'),
      c.req.header('x-texmesh-job-token')
    );
    if (!auth.claims && !auth.isJobToken) return c.json({ error: 'Unauthorized' }, 401);
    const body = await parseJsonBody<{ hashes?: string[] }>(c);
    const missing = deps.cas.findMissing(Array.isArray(body.hashes) ? body.hashes : []);
    return c.json({ missing });
  });

  app.post('/api/blobs', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(
      c.req.header('authorization'),
      c.req.header('x-texmesh-job-token')
    );
    if (!auth.claims && !auth.isJobToken) {
      return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    }

    let uploadProjectIds: string[] = [];
    if (!auth.isJobToken && auth.claims) {
      const check = resolveWritableProjectIds(
        auth.claims,
        c.req.query('projectId'),
        deps.auth,
        deps.store
      );
      if (!check.allowed) {
        return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
      }
      uploadProjectIds = check.projectIds;
    }

    const contentLen = Number(c.req.header('content-length') ?? 0);
    if (contentLen > MAX_BLOB_BYTES) {
      return c.json({ error: localizeApiError('BLOB_TOO_LARGE', locale) }, 413);
    }
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.byteLength > MAX_BLOB_BYTES) {
      return c.json({ error: localizeApiError('BLOB_TOO_LARGE', locale) }, 413);
    }
    const hash = await deps.cas.put(bytes);
    if (auth.claims) {
      for (const pid of uploadProjectIds) {
        deps.store.recordBlobUpload(hash, pid, auth.claims.sub);
      }
    }
    return c.json({ hash, size: bytes.byteLength }, 201);
  });

  app.put('/api/blobs/:hash', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(
      c.req.header('authorization'),
      c.req.header('x-texmesh-job-token')
    );
    if (!auth.claims && !auth.isJobToken) {
      return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    }

    let uploadProjectIds: string[] = [];
    if (!auth.isJobToken && auth.claims) {
      const check = resolveWritableProjectIds(
        auth.claims,
        c.req.query('projectId'),
        deps.auth,
        deps.store
      );
      if (!check.allowed) {
        return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
      }
      uploadProjectIds = check.projectIds;
    }

    const contentLen = Number(c.req.header('content-length') ?? 0);
    if (contentLen > MAX_BLOB_BYTES) {
      return c.json({ error: localizeApiError('BLOB_TOO_LARGE', locale) }, 413);
    }
    const hash = c.req.param('hash');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.byteLength > MAX_BLOB_BYTES) {
      return c.json({ error: localizeApiError('BLOB_TOO_LARGE', locale) }, 413);
    }
    await deps.cas.putVerified(hash, bytes);
    if (auth.claims) {
      for (const pid of uploadProjectIds) {
        deps.store.recordBlobUpload(hash, pid, auth.claims.sub);
      }
    }
    return c.json({ hash, size: bytes.byteLength });
  });

  app.get('/api/blobs/:hash', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const hash = c.req.param('hash');
    const tokenQuery = c.req.query('token');
    const authHeader =
      c.req.header('authorization') ?? (tokenQuery ? `Bearer ${tokenQuery}` : undefined);
    const auth = await deps.auth.authenticateRequest(authHeader, c.req.header('x-texmesh-job-token'));
    if (!auth.claims && !auth.isJobToken) return c.json({ error: 'Unauthorized' }, 401);

    if (!auth.isJobToken && auth.claims) {
      const allowed = canReadBlob(
        auth.claims,
        hash,
        c.req.query('projectId'),
        deps.auth,
        deps.store
      );
      if (!allowed) {
        return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
      }
    }

    const bytes = deps.cas.get(hash);
    if (!bytes) return c.json({ error: 'Blob not found' }, 404);

    // Mitigación estricta contra Stored XSS en /api/blobs/:hash?mime=text/html (SEC-06)
    const requestedMime = (c.req.query('mime') ?? '').trim().toLowerCase();
    const forceDownload = c.req.query('download');
    const isSafeInline = SAFE_INLINE_BLOB_MIMES.has(requestedMime);
    const safeContentType = isSafeInline ? requestedMime : 'application/octet-stream';

    const headers: Record<string, string> = {
      'Content-Type': safeContentType,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
      ETag: `"${hash}"`,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*',
    };

    if (forceDownload || !isSafeInline) {
      const safeFilename = (forceDownload ?? `${hash.slice(0, 12)}.bin`).replace(
        /[^a-zA-Z0-9._-]/g,
        '_'
      );
      headers['Content-Disposition'] = `attachment; filename="${safeFilename}"`;
    }

    return new Response(Buffer.from(bytes), {
      status: 200,
      headers,
    });
  });
}

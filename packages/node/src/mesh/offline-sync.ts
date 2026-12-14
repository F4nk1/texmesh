import type { Hono } from 'hono';
import {
  localizeApiError,
  randomHex,
  resolveAcceptLocale,
  type LatexCompiler,
  type ProjectSummary,
} from '@texmesh/protocol';
import type { NodeConfig } from '../config.js';
import type { NodeStore } from '../db/store.js';
import { formatErr, logger } from '../logger.js';
import { parseJsonBody, type NodeAuthHelpers } from '../middleware/auth.js';
import type { YjsHub } from '../sync/yjs-hub.js';

export function registerOfflineSyncRoutes(
  app: Hono,
  deps: {
    config: NodeConfig;
    store: NodeStore;
    hub: YjsHub;
    auth: NodeAuthHelpers;
    announceProjectToReplicas: (projectId: string) => void;
  }
): void {
  app.get('/api/local/projects', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) {
      return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    }
    const claims = auth.claims;
    const list = deps.store
      .listLocalProjects()
      .filter((lp) => !lp.ownerId || lp.ownerId === claims.sub)
      .map(
        (lp) =>
          ({
            id: lp.id,
            name: lp.name,
            ownerId: lp.ownerId ?? claims.sub,
            ownerAlias: claims.alias,
            mainFile: lp.mainFile,
            compiler: lp.compiler,
            membersOnlyReplication: Boolean(lp.membersOnlyReplication),
            role: 'OWNER',
            createdAt: lp.updatedAt,
            updatedAt: lp.updatedAt,
          }) satisfies ProjectSummary
      );
    return c.json({ projects: list });
  });

  app.post('/api/local/projects', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) {
      return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    }
    const body = await parseJsonBody<{
      id?: string;
      name?: string;
      mainFile?: string;
      compiler?: LatexCompiler;
      docs?: Record<string, string>;
    }>(c);
    const name = (body.name ?? '').trim();
    if (!name) {
      return c.json({ error: localizeApiError('PROJECT_NAME_REQUIRED', locale) }, 400);
    }
    const projectId =
      body.id && /^proj_[a-zA-Z0-9_-]{4,40}$/.test(body.id)
        ? body.id
        : `proj_local_${randomHex(6)}`;
    const mainFile = (body.mainFile ?? 'main.tex').trim() || 'main.tex';
    const compiler: LatexCompiler =
      body.compiler === 'xelatex' || body.compiler === 'lualatex' ? body.compiler : 'pdflatex';
    const now = Date.now();

    deps.store.upsertLocalProject({
      id: projectId,
      name,
      ownerId: auth.claims.sub,
      mainFile,
      compiler,
      updatedAt: now,
    });
    deps.hub.seedProjectIfEmpty(projectId, name, body.docs);
    deps.announceProjectToReplicas(projectId);

    const project: ProjectSummary = {
      id: projectId,
      name,
      ownerId: auth.claims.sub,
      ownerAlias: auth.claims.alias,
      mainFile,
      compiler,
      membersOnlyReplication: false,
      role: 'OWNER',
      createdAt: now,
      updatedAt: now,
    };
    return c.json({ project }, 201);
  });

  /**
   * Promueve un proyecto creado en modo offline (`proj_local_*`) al catálogo global en Edge D1
   * conservando exactamente el mismo ID para que documentos Yjs, blobs y snapshots no requieran migración (Bug #8).
   */
  app.post('/api/local/projects/:id/sync-to-edge', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims || !auth.rawToken) {
      return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    }
    const projectId = c.req.param('id');
    const localProj = deps.store.getLocalProject(projectId);
    if (!localProj) {
      return c.json({ error: localizeApiError('PROJECT_NOT_FOUND', locale) }, 404);
    }
    if (localProj.ownerId && localProj.ownerId !== auth.claims.sub && !auth.claims.isAdmin) {
      return c.json({ error: localizeApiError('OWNER_ONLY', locale) }, 403);
    }

    try {
      const res = await fetch(`${deps.config.edgeUrl}/api/projects`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.rawToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: localProj.id,
          name: localProj.name,
          mainFile: localProj.mainFile,
          compiler: localProj.compiler,
          membersOnlyReplication: Boolean(localProj.membersOnlyReplication),
        }),
        signal: AbortSignal.timeout(8000),
      });

      const raw = await res.text();
      if (!res.ok) {
        return c.json(
          { error: `Edge rejected sync (HTTP ${res.status}): ${raw.slice(0, 180)}` },
          502
        );
      }

      const data = JSON.parse(raw) as { project: ProjectSummary };
      deps.store.upsertLocalProject({
        id: data.project.id,
        name: data.project.name,
        ownerId: data.project.ownerId,
        mainFile: data.project.mainFile,
        compiler: data.project.compiler,
        membersOnlyReplication: data.project.membersOnlyReplication,
        updatedAt: Date.now(),
      });
      deps.announceProjectToReplicas(data.project.id);
      return c.json({ synced: true, project: data.project });
    } catch (err) {
      logger.warn('offline-sync', `Error sincronizando ${projectId} a Edge: ${formatErr(err)}`);
      return c.json(
        { error: `Edge unreachable during sync: ${formatErr(err)}` },
        503
      );
    }
  });
}

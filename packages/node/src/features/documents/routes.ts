import fs from 'node:fs';
import type { Hono } from 'hono';
import {
  canEditRole,
  localizeApiError,
  resolveAcceptLocale,
  type LatexCompiler,
} from '@texmesh/protocol';
import type { LatexCompileRunner } from '../../compile/runner.js';
import type { NodeStore } from '../../db/store.js';
import { formatErr, logger } from '../../logger.js';
import type { ClusterRoleManager } from '../../mesh/role-manager.js';
import { parseJsonBody, type NodeAuthHelpers } from '../../middleware/auth.js';
import type { YjsHub } from '../../sync/yjs-hub.js';

export function registerDocumentRoutes(
  app: Hono,
  deps: {
    store: NodeStore;
    hub: YjsHub;
    runner: LatexCompileRunner;
    roleManager: ClusterRoleManager;
    auth: NodeAuthHelpers;
    announceProjectToReplicas: (projectId: string) => void;
  }
): void {
  app.post('/api/projects/:id/seed', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!canEditRole(role ?? undefined)) {
      return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    }

    const body = await parseJsonBody<{
      name?: string;
      mainFile?: string;
      compiler?: LatexCompiler;
      membersOnlyReplication?: boolean;
      docs?: Record<string, string>;
    }>(c, true);

    deps.store.upsertLocalProject({
      id: projectId,
      name: body.name ?? projectId,
      ownerId: role === 'OWNER' ? auth.claims.sub : undefined,
      mainFile: body.mainFile ?? 'main.tex',
      compiler: body.compiler ?? 'pdflatex',
      membersOnlyReplication: body.membersOnlyReplication,
      updatedAt: Date.now(),
    });
    deps.hub.seedProjectIfEmpty(projectId, body.name, body.docs);
    deps.announceProjectToReplicas(projectId);
    return c.json({ entries: deps.hub.listManifestEntries(projectId) });
  });

  app.post('/api/projects/:id/duplicate', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const sourceProjectId = c.req.param('id');
    const sourceRole = deps.auth.resolveProjectRole(auth.claims, sourceProjectId);
    if (!sourceRole) {
      return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    }

    const body = await parseJsonBody<{
      targetProjectId?: string;
      targetProjectToken?: string;
      name?: string;
    }>(c);
    if (!body.targetProjectId) {
      return c.json({ error: 'targetProjectId required' }, 400);
    }

    // FIX Bug #1 (IDOR): SIEMPRE validar permisos de escritura sobre targetProjectId
    const targetClaims = body.targetProjectToken
      ? await deps.roleManager.verifyJwt(body.targetProjectToken)
      : auth.claims;
    const targetRole = deps.auth.resolveProjectRole(targetClaims, body.targetProjectId);
    if (!canEditRole(targetRole ?? undefined)) {
      return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    }

    const srcLocal = deps.store.getLocalProject(sourceProjectId);
    deps.store.upsertLocalProject({
      id: body.targetProjectId,
      name: body.name ?? `${srcLocal?.name ?? sourceProjectId} (Copy)`,
      ownerId: targetClaims?.sub ?? auth.claims.sub,
      mainFile: srcLocal?.mainFile ?? 'main.tex',
      compiler: srcLocal?.compiler ?? 'pdflatex',
      updatedAt: Date.now(),
    });
    deps.hub.copyProjectContents(sourceProjectId, body.targetProjectId);
    deps.announceProjectToReplicas(body.targetProjectId);
    return c.json({ entries: deps.hub.listManifestEntries(body.targetProjectId) }, 201);
  });

  app.delete('/api/projects/:id/purge', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (role !== 'OWNER' && !auth.claims.isAdmin) {
      return c.json({ error: localizeApiError('OWNER_ONLY', locale) }, 403);
    }
    deps.hub.purgeProjectRoom(projectId);
    deps.store.deleteLocalProject(projectId);
    try {
      fs.rmSync(deps.runner.getProjectWorkDir(projectId), { recursive: true, force: true });
    } catch (err) {
      logger.warn('documents', `No se pudo limpiar workdir de ${projectId}: ${formatErr(err)}`);
    }
    return c.json({ purged: true, projectId });
  });

  app.get('/api/projects/:id/files', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!role) return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    const exported = deps.hub.exportProjectFiles(projectId);
    return c.json(exported);
  });
}

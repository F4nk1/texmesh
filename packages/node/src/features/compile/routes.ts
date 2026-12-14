import type { Hono } from 'hono';
import {
  canEditRole,
  localizeApiError,
  resolveAcceptLocale,
  type CompileRequest,
  type CompileResult,
  type LatexCompiler,
} from '@texmesh/protocol';
import type { CompileBroker } from '../../compile/broker.js';
import type { LatexCompileRunner } from '../../compile/runner.js';
import type { NodeConfig } from '../../config.js';
import type { NodeStore, SnapshotRecord } from '../../db/store.js';
import { formatErr, logger } from '../../logger.js';
import type { ClusterRoleManager } from '../../mesh/role-manager.js';
import { parseJsonBody, type NodeAuthHelpers } from '../../middleware/auth.js';
import type { YjsHub } from '../../sync/yjs-hub.js';

export function registerCompileRoutes(
  app: Hono,
  deps: {
    config: NodeConfig;
    hasTexlive: boolean;
    store: NodeStore;
    hub: YjsHub;
    runner: LatexCompileRunner;
    broker: CompileBroker;
    roleManager: ClusterRoleManager;
    auth: NodeAuthHelpers;
    broadcastCompileResultToReplicas: (projectId: string, result: CompileResult) => void;
    broadcastSnapshotToReplicas: (projectId: string, snapshot: SnapshotRecord) => void;
  }
): void {
  app.post('/api/projects/:id/compile', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!canEditRole(role ?? undefined)) {
      return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    }

    const body = await parseJsonBody<Partial<CompileRequest>>(c, true);
    const localProj = deps.store.getLocalProject(projectId);
    const { docs, blobs, folders } = deps.hub.exportProjectFiles(projectId);

    const metaMap = deps.hub.getOrLoadRoom(projectId).manifest.doc.getMap<string>('projectMeta');
    const metaMain = metaMap.get('mainFile');
    const metaCompiler = metaMap.get('compiler') as LatexCompiler | undefined;

    const mainFile =
      body.mainFile?.trim() ||
      metaMain ||
      localProj?.mainFile ||
      (docs['main.tex'] !== undefined
        ? 'main.tex'
        : Object.keys(docs).find((p) => p.endsWith('.tex')) ?? 'main.tex');
    const compiler: LatexCompiler =
      body.compiler ?? metaCompiler ?? localProj?.compiler ?? 'pdflatex';

    deps.hub.broadcastRoomEvent(projectId, 'compile:started', {
      mainFile,
      compiler,
      requestedBy: auth.claims.alias,
    });

    // Proxy seguro de Réplica -> Líder (FIX Bug #7: timeout, Accept-Language y manejo de 502/504 HTML)
    const leader = deps.roleManager.getLeaderInfo();
    if (
      !deps.hasTexlive &&
      deps.broker.getConnectedWorkerIds().length === 0 &&
      deps.roleManager.getRole() === 'REPLICA' &&
      leader?.leaderUrl &&
      leader.leaderNodeId !== deps.config.nodeId
    ) {
      const fwdHeaders: Record<string, string> = {
        Authorization: c.req.header('authorization')!,
        'Content-Type': 'application/json',
      };
      const acceptLang = c.req.header('accept-language');
      if (acceptLang) fwdHeaders['Accept-Language'] = acceptLang;

      try {
        const fwd = await fetch(
          `${leader.leaderUrl}/api/projects/${encodeURIComponent(projectId)}/compile`,
          {
            method: 'POST',
            headers: fwdHeaders,
            body: JSON.stringify({
              mainFile,
              compiler,
              forceFull: body.forceFull ?? false,
              draft: body.draft ?? false,
              stopOnFirstError: body.stopOnFirstError ?? false,
              jobId: body.jobId,
            }),
            signal: AbortSignal.timeout(deps.config.compileTimeoutMs + 15_000),
          }
        );
        const rawText = await fwd.text();
        try {
          const parsed = JSON.parse(rawText) as Record<string, unknown>;
          return c.json(parsed, fwd.status as 200);
        } catch {
          logger.warn(
            'compile',
            `Respuesta no JSON del líder al reenviar compilación (HTTP ${fwd.status})`
          );
          return c.json(
            {
              error: `Leader returned non-JSON response (HTTP ${fwd.status})`,
              code: 'LEADER_PROXY_ERROR',
            },
            502
          );
        }
      } catch (err) {
        logger.warn('compile', `Fallo proxy de compilación hacia líder: ${formatErr(err)}`);
        return c.json(
          {
            error: `Unable to reach leader for compilation: ${formatErr(err)}`,
            code: 'LEADER_PROXY_TIMEOUT',
          },
          504
        );
      }
    }

    const result = await deps.broker.executeCompile({
      jobId: body.jobId,
      projectId,
      mainFile,
      compiler,
      forceFull: body.forceFull ?? false,
      draft: body.draft ?? false,
      stopOnFirstError: body.stopOnFirstError ?? false,
      docs,
      blobs,
      folders,
      preferLocalOwn: deps.hasTexlive,
      timeoutMs: deps.config.compileTimeoutMs,
    });

    deps.store.saveCompileResult(result, deps.config.compileRetentionCount ?? 5);
    deps.broadcastCompileResultToReplicas(projectId, result);
    deps.hub.broadcastRoomEvent(projectId, 'compile:finished', result);

    if (result.status === 'success') {
      const autoSnap = deps.hub.maybeCreateAutoSnapshot(projectId, auth.claims.email);
      if (autoSnap) {
        deps.broadcastSnapshotToReplicas(projectId, autoSnap);
      }
    }

    return c.json(result);
  });

  app.post('/api/projects/:id/compile/stop', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!canEditRole(role ?? undefined)) {
      return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    }
    const stoppedCount = deps.broker.stopProjectCompile(projectId);
    return c.json({ ok: true, stoppedCount });
  });

  app.delete('/api/projects/:id/cache', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!canEditRole(role ?? undefined)) {
      return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    }
    deps.runner.clearProjectCache(projectId);
    return c.json({ cleared: true, projectId });
  });

  app.get('/api/projects/:id/compile/latest', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!role) return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);
    const latest = deps.store.getLatestCompileResult(projectId);
    return c.json({ result: latest });
  });

  app.post('/api/projects/:id/synctex/forward', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!role) return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);

    const body = await parseJsonBody<{
      file: string;
      line: number;
      column?: number;
      mainFile?: string;
    }>(c);
    const latest = deps.store.getLatestCompileResult(projectId);
    const mainFile = body.mainFile ?? latest?.mainFile ?? 'main.tex';
    const boxes = await deps.runner.synctexForward(
      projectId,
      mainFile,
      body.file,
      body.line,
      body.column ?? 0,
      latest?.synctexBlobHash
    );
    return c.json({ boxes });
  });

  app.post('/api/projects/:id/synctex/inverse', async (c) => {
    const locale = resolveAcceptLocale(c.req.header('accept-language'));
    const auth = await deps.auth.authenticateRequest(c.req.header('authorization'));
    if (!auth.claims) return c.json({ error: localizeApiError('AUTH_REQUIRED', locale) }, 401);
    const projectId = c.req.param('id');
    const role = deps.auth.resolveProjectRole(auth.claims, projectId);
    if (!role) return c.json({ error: localizeApiError('FORBIDDEN_PROJECT', locale) }, 403);

    const body = await parseJsonBody<{ page: number; x: number; y: number; mainFile?: string }>(c);
    const latest = deps.store.getLatestCompileResult(projectId);
    const mainFile = body.mainFile ?? latest?.mainFile ?? 'main.tex';
    const locations = await deps.runner.synctexInverse(
      projectId,
      mainFile,
      body.page,
      body.x,
      body.y,
      latest?.synctexBlobHash
    );
    return c.json({ locations });
  });
}

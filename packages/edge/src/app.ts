import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { localizeApiError, resolveAcceptLocale, type UiLocale } from '@texmesh/protocol';
import type { EdgeSqlAdapter } from './db-adapter.js';
import {
  ApiHttpError,
  loadUserTagMap,
  type EdgeCloudflareConfig,
  type EdgeRuntimeContext,
} from './core/context.js';
import { createMigrationRunner } from './core/migrations.js';
import { createEdgeAuthService } from './core/auth.js';
import { AuthRateLimiter } from './core/rate-limit.js';
import { registerAuthenticationRoutes } from './features/authentication/routes.js';
import { registerProjectRoutes } from './features/projects/routes.js';
import { registerCollaboratorRoutes } from './features/collaborators/routes.js';
import { registerTagRoutes } from './features/tags/routes.js';
import { registerAdminRoutes } from './features/admin/routes.js';
import { readLeaderInfo } from './mesh/leader-election.js';
import { registerNodeTokenRoutes } from './mesh/node-tokens.js';
import { registerNodeMeshRoutes } from './mesh/nodes-routes.js';

export interface EdgeAppOptions {
  db: EdgeSqlAdapter;
  maxUsers?: number;
  defaultLeaseTtlMs?: number;
  activeNodeWindowMs?: number;
  issuer?: string;
  /** Optional comma-separated or array allowlist of CORS origins (localhost always permitted) */
  allowedOrigins?: string[];
  cloudflare?: EdgeCloudflareConfig;
}

export function createEdgeApp(options: EdgeAppOptions) {
  const db = options.db;
  const issuer = options.issuer ?? 'texmesh-edge';
  const ensureMigrations = createMigrationRunner(db);
  const authService = createEdgeAuthService({ db, issuer, ensureMigrations });
  const rateLimiter = new AuthRateLimiter(30, 60_000);

  const ctx: EdgeRuntimeContext = {
    db,
    maxUsers: options.maxUsers ?? 50,
    defaultLeaseTtlMs: options.defaultLeaseTtlMs ?? 60_000,
    activeNodeWindowMs: options.activeNodeWindowMs ?? 120_000,
    issuer,
    cloudflare: options.cloudflare,
    ensureMigrations,
    ensureSigningKeys: authService.ensureSigningKeys,
    getUserById: authService.getUserById,
    requireAuth: authService.requireAuth,
    issueTypedToken: authService.issueTypedToken,
    loadUserTagMap: (userId) => loadUserTagMap(db, userId),
  };

  const allowedSet =
    options.allowedOrigins && options.allowedOrigins.length > 0
      ? new Set(options.allowedOrigins.map((o) => o.trim().replace(/\/+$/, '')))
      : null;

  const app = new Hono();

  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (!allowedSet) return origin || '*';
        if (!origin) return '*';
        const clean = origin.replace(/\/+$/, '');
        if (
          allowedSet.has(clean) ||
          /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)
        ) {
          return origin;
        }
        return '';
      },
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type', 'Accept-Language'],
      maxAge: 86400,
    })
  );

  app.onError((err, c) => {
    const locale: UiLocale = resolveAcceptLocale(c.req.header('accept-language'));
    if (err instanceof ApiHttpError) {
      const msg = err.customMessage ?? localizeApiError(err.code, locale, err.suffix);
      return c.json({ error: msg, code: err.code }, err.status as 400);
    }
    return c.json(
      {
        error: err instanceof Error ? err.message : localizeApiError('INTERNAL_ERROR', locale),
        code: 'INTERNAL_ERROR',
      },
      500
    );
  });

  app.get('/health', async (c) => {
    const leader = await readLeaderInfo(ctx);
    return c.json({ ok: true, service: 'texmesh-edge', leader });
  });

  // Overleaf-equivalent feature routers
  registerAuthenticationRoutes(app, ctx, rateLimiter);
  registerProjectRoutes(app, ctx);
  registerCollaboratorRoutes(app, ctx);
  registerTagRoutes(app, ctx);
  registerAdminRoutes(app, ctx);

  // TeXMesh surgical network layer (dynamic N-host leader election & host tokens)
  registerNodeTokenRoutes(app, ctx);
  registerNodeMeshRoutes(app, ctx);

  return app;
}

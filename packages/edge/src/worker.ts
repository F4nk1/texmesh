import { D1SqlAdapter } from './db-adapter.js';
import { createEdgeApp } from './app.js';

export interface CloudflareEnv {
  DB: D1Database;
  MAX_USERS?: string;
  LEADER_LEASE_TTL_MS?: string;
  ALLOWED_ORIGINS?: string;
  CF_API_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  CF_ZONE_ID?: string;
  CF_DOMAIN?: string;
}

const appCache = new WeakMap<D1Database, ReturnType<typeof createEdgeApp>>();

function getOrCreateApp(env: CloudflareEnv): ReturnType<typeof createEdgeApp> {
  const existing = appCache.get(env.DB);
  if (existing) return existing;

  const allowedOrigins = env.ALLOWED_ORIGINS
    ? env.ALLOWED_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const created = createEdgeApp({
    db: new D1SqlAdapter(env.DB),
    maxUsers: env.MAX_USERS ? Number(env.MAX_USERS) : 50,
    defaultLeaseTtlMs: env.LEADER_LEASE_TTL_MS ? Number(env.LEADER_LEASE_TTL_MS) : 60_000,
    allowedOrigins,
    cloudflare: {
      apiToken: env.CF_API_TOKEN,
      accountId: env.CF_ACCOUNT_ID,
      zoneId: env.CF_ZONE_ID,
      domain: env.CF_DOMAIN,
    },
  });
  appCache.set(env.DB, created);
  return created;
}

export default {
  async fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext): Promise<Response> {
    const app = getOrCreateApp(env);
    return await app.fetch(request, env, ctx);
  },
};

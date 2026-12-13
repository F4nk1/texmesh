import { D1SqlAdapter } from './db-adapter.js';
import { createEdgeApp } from './app.js';

export interface CloudflareEnv {
  DB: D1Database;
  MAX_USERS?: string;
  LEADER_LEASE_TTL_MS?: string;
  CF_API_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  CF_ZONE_ID?: string;
  CF_DOMAIN?: string;
}

export default {
  async fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext): Promise<Response> {
    const app = createEdgeApp({
      db: new D1SqlAdapter(env.DB),
      maxUsers: env.MAX_USERS ? Number(env.MAX_USERS) : 50,
      defaultLeaseTtlMs: env.LEADER_LEASE_TTL_MS ? Number(env.LEADER_LEASE_TTL_MS) : 60_000,
      cloudflare: {
        apiToken: env.CF_API_TOKEN,
        accountId: env.CF_ACCOUNT_ID,
        zoneId: env.CF_ZONE_ID,
        domain: env.CF_DOMAIN,
      },
    });
    return await app.fetch(request, env, ctx);
  },
};

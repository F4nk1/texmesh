import type { Hono } from 'hono';
import { randomHex, type InviteRecord } from '@texmesh/protocol';
import {
  ApiHttpError,
  mapUserRow,
  parseJsonBody,
  type EdgeRuntimeContext,
} from '../../core/context.js';

export function registerAdminRoutes(app: Hono, ctx: EdgeRuntimeContext): void {
  const { db, cloudflare, requireAuth, getUserById } = ctx;

  app.post('/api/admin/invites', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    if (!user.isAdmin) throw new ApiHttpError(403, 'ADMIN_ONLY');

    const body = await parseJsonBody<{ maxUses?: number; ttlHours?: number }>(c, true);
    const code = `reg_${randomHex(10)}`;
    const maxUses = Math.max(1, Math.min(50, Number(body.maxUses ?? 10)));
    const ttlHours = Math.max(1, Math.min(720, Number(body.ttlHours ?? 168)));
    const expiresAt = Date.now() + ttlHours * 3600 * 1000;

    await db.run(
      `INSERT INTO invites (code, kind, project_id, role, created_by, expires_at, max_uses, uses_count)
       VALUES (?, 'REGISTER', NULL, NULL, ?, ?, ?, 0);`,
      [code, user.id, expiresAt, maxUses]
    );

    const invite: InviteRecord = {
      code,
      kind: 'REGISTER',
      createdBy: user.id,
      expiresAt,
      maxUses,
      usesCount: 0,
    };
    return c.json({ invite }, 201);
  });

  app.get('/api/admin/users', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    if (!user.isAdmin) throw new ApiHttpError(403, 'ADMIN_ONLY');
    const rows = await db.all<Record<string, unknown>>(
      `SELECT id, email, alias, is_admin, can_be_host, created_at FROM users ORDER BY created_at ASC;`
    );
    return c.json({ users: rows.map(mapUserRow) });
  });

  app.patch('/api/admin/users/:userId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    if (!user.isAdmin) throw new ApiHttpError(403, 'ADMIN_ONLY');
    const targetId = c.req.param('userId');
    const body = await parseJsonBody<{ canBeHost?: boolean; isAdmin?: boolean }>(c);
    const target = await getUserById(targetId);
    if (!target) throw new ApiHttpError(404, 'USER_NOT_FOUND');

    if (body.isAdmin === false && target.isAdmin) {
      const adminsRow = await db.get<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM users WHERE is_admin = 1;`
      );
      if (Number(adminsRow?.cnt ?? 0) <= 1) {
        throw new ApiHttpError(400, 'LAST_ADMIN_PROTECTED');
      }
    }

    await db.run(`UPDATE users SET can_be_host = ?, is_admin = ? WHERE id = ?;`, [
      body.canBeHost !== undefined ? (body.canBeHost ? 1 : 0) : target.canBeHost ? 1 : 0,
      body.isAdmin !== undefined ? (body.isAdmin ? 1 : 0) : target.isAdmin ? 1 : 0,
      targetId,
    ]);
    return c.json({ user: await getUserById(targetId) });
  });

  app.post('/api/admin/provision-tunnel', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    if (!user.isAdmin) throw new ApiHttpError(403, 'ADMIN_ONLY');

    if (!cloudflare?.apiToken || !cloudflare.accountId || !cloudflare.zoneId || !cloudflare.domain) {
      throw new ApiHttpError(
        501,
        'INTERNAL_ERROR',
        undefined,
        'Cloudflare API not configured (set CF_API_TOKEN, CF_ACCOUNT_ID, CF_ZONE_ID, CF_DOMAIN)'
      );
    }

    const body = await parseJsonBody<{ slug?: string }>(c);
    const slug = (body.slug ?? '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (!slug || slug.length < 2 || slug.length > 32) {
      throw new ApiHttpError(400, 'INVALID_PUBLIC_URL', 'slug 2..32 chars');
    }

    const tunnelName = `texmesh-node-${slug}`;
    const hostname = `node-${slug}.${cloudflare.domain}`;
    const cfHeaders = {
      Authorization: `Bearer ${cloudflare.apiToken}`,
      'Content-Type': 'application/json',
    };

    const createRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${cloudflare.accountId}/cfd_tunnel`,
      {
        method: 'POST',
        headers: cfHeaders,
        body: JSON.stringify({ name: tunnelName, config_src: 'cloudflare' }),
      }
    );
    const createData = (await createRes.json()) as {
      success: boolean;
      result?: { id: string; token: string };
      errors?: Array<{ message: string }>;
    };
    if (!createRes.ok || !createData.success || !createData.result) {
      throw new ApiHttpError(
        502,
        'INTERNAL_ERROR',
        undefined,
        `Cloudflare tunnel create failed: ${createData.errors?.[0]?.message ?? createRes.statusText}`
      );
    }

    const tunnelId = createData.result.id;
    const tunnelToken = createData.result.token;

    const ingressRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${cloudflare.accountId}/cfd_tunnel/${tunnelId}/configurations`,
      {
        method: 'PUT',
        headers: cfHeaders,
        body: JSON.stringify({
          config: {
            ingress: [
              { hostname, service: 'http://127.0.0.1:3000' },
              { service: 'http_status:404' },
            ],
          },
        }),
      }
    );
    const ingressData = (await ingressRes.json().catch(() => ({ success: false }))) as {
      success?: boolean;
      errors?: Array<{ message: string }>;
    };
    if (!ingressRes.ok || !ingressData.success) {
      throw new ApiHttpError(
        502,
        'INTERNAL_ERROR',
        undefined,
        `Cloudflare ingress configuration failed: ${ingressData.errors?.[0]?.message ?? ingressRes.statusText}`
      );
    }

    const dnsRes = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${cloudflare.zoneId}/dns_records`,
      {
        method: 'POST',
        headers: cfHeaders,
        body: JSON.stringify({
          type: 'CNAME',
          name: hostname,
          content: `${tunnelId}.cfargotunnel.com`,
          proxied: true,
        }),
      }
    );
    const dnsData = (await dnsRes.json().catch(() => ({ success: false }))) as {
      success?: boolean;
      errors?: Array<{ message: string }>;
    };
    if (!dnsRes.ok || !dnsData.success) {
      throw new ApiHttpError(
        502,
        'INTERNAL_ERROR',
        undefined,
        `Cloudflare DNS CNAME creation failed: ${dnsData.errors?.[0]?.message ?? dnsRes.statusText}`
      );
    }

    return c.json(
      {
        tunnelId,
        tunnelName,
        hostname,
        publicUrl: `https://${hostname}`,
        tunnelToken,
        cfTunnelToken: tunnelToken,
      },
      201
    );
  });
}

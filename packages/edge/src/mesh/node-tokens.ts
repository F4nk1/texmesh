import type { Hono } from 'hono';
import { randomHex, type NodeHostTokenRecord } from '@texmesh/protocol';
import {
  ApiHttpError,
  parseJsonBody,
  type EdgeRuntimeContext,
} from '../core/context.js';

export function registerNodeTokenRoutes(app: Hono, ctx: EdgeRuntimeContext): void {
  const { db, requireAuth, issueTypedToken } = ctx;

  app.get('/api/nodes/tokens', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const rows = await db.all<Record<string, unknown>>(
      `SELECT id, user_id, label, created_at, expires_at, last_used_at
       FROM node_tokens
       WHERE user_id = ? AND revoked_at IS NULL
       ORDER BY created_at DESC;`,
      [user.id]
    );
    const tokens: NodeHostTokenRecord[] = rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      label: String(r.label),
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
      lastUsedAt: r.last_used_at !== null ? Number(r.last_used_at) : null,
    }));
    return c.json({ tokens });
  });

  app.post('/api/nodes/tokens', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    if (!user.canBeHost) {
      throw new ApiHttpError(403, 'HOST_NOT_AUTHORIZED');
    }
    const body = await parseJsonBody<{ label?: string; ttlDays?: number }>(c, true);
    const label = (body.label ?? '').trim() || `${user.alias}-host`;
    const ttlDays = Math.max(1, Math.min(3650, Number(body.ttlDays ?? 365)));
    const ttlSeconds = ttlDays * 86_400;
    const now = Date.now();
    const expiresAt = now + ttlSeconds * 1000;
    const tokenId = `ntk_${randomHex(10)}`;

    await db.run(
      `INSERT INTO node_tokens (id, user_id, label, created_at, expires_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL, NULL);`,
      [tokenId, user.id, label, now, expiresAt]
    );

    const token = await issueTypedToken(user, {
      tokenType: 'node_host',
      jti: tokenId,
      ttlSeconds,
    });

    const record: NodeHostTokenRecord = {
      id: tokenId,
      userId: user.id,
      label,
      createdAt: now,
      expiresAt,
      lastUsedAt: null,
    };
    return c.json({ token, record }, 201);
  });

  app.delete('/api/nodes/tokens/:tokenId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const tokenId = c.req.param('tokenId');
    const existing = await db.get<{ user_id: string }>(
      `SELECT user_id FROM node_tokens WHERE id = ?;`,
      [tokenId]
    );
    if (!existing || (existing.user_id !== user.id && !user.isAdmin)) {
      throw new ApiHttpError(404, 'TOKEN_INVALID');
    }
    await db.run(`UPDATE node_tokens SET revoked_at = ? WHERE id = ?;`, [Date.now(), tokenId]);
    return c.json({ revoked: true, id: tokenId });
  });

  /**
   * Allows a Leader node to verify in real time that an incoming Replica/Worker token
   * has not been revoked and still holds `canBeHost`.
   */
  app.get('/api/nodes/verify-host', async (c) => {
    const { user, claims } = await requireAuth(c.req.header('authorization'), [
      'user_session',
      'node_host',
    ]);
    if (!user.canBeHost) {
      throw new ApiHttpError(403, 'HOST_NOT_AUTHORIZED');
    }
    return c.json({
      ok: true,
      userId: user.id,
      canBeHost: user.canBeHost,
      tokenType: claims.tokenType ?? 'user_session',
    });
  });
}

import type { Hono } from 'hono';
import { hashPassword, randomHex, verifyPassword } from '@texmesh/protocol';
import {
  ApiHttpError,
  mapUserRow,
  parseJsonBody,
  type EdgeRuntimeContext,
} from '../../core/context.js';
import type { AuthRateLimiter } from '../../core/rate-limit.js';

export function registerAuthenticationRoutes(
  app: Hono,
  ctx: EdgeRuntimeContext,
  rateLimiter: AuthRateLimiter
): void {
  const { db, maxUsers, ensureMigrations, ensureSigningKeys, getUserById, requireAuth, issueTypedToken } = ctx;

  app.get('/api/auth/jwks', async (c) => {
    const keys = await ensureSigningKeys();
    return c.json({
      keys: [{ ...keys.publicJwk, kid: 'texmesh-ed25519-v1', use: 'sig', alg: 'EdDSA' }],
    });
  });

  app.post('/api/auth/register', async (c) => {
    rateLimiter.check(c, 'register');
    await ensureMigrations();
    const body = await parseJsonBody<{
      email?: string;
      password?: string;
      alias?: string;
      inviteCode?: string;
    }>(c);

    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';
    const alias = (body.alias ?? email.split('@')[0] ?? 'Usuario').trim();

    if (!email.includes('@') || email.length < 5) {
      throw new ApiHttpError(400, 'INVALID_EMAIL');
    }
    if (password.length < 8) {
      throw new ApiHttpError(400, 'PASSWORD_TOO_SHORT');
    }

    const existing = await db.get<{ id: string }>(`SELECT id FROM users WHERE email = ?;`, [email]);
    if (existing) {
      throw new ApiHttpError(409, 'EMAIL_TAKEN');
    }

    // Hash password BEFORE checking user count to prevent first-admin async race window
    const passwordHash = await hashPassword(password);

    const countRow = await db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM users;`);
    const currentCount = Number(countRow?.cnt ?? 0);
    if (currentCount >= maxUsers) {
      throw new ApiHttpError(403, 'MAX_USERS_REACHED', String(maxUsers));
    }

    const isFirstUser = currentCount === 0;
    const now = Date.now();
    const code = (body.inviteCode ?? '').trim();

    if (!isFirstUser) {
      if (!code) throw new ApiHttpError(403, 'INVITE_REQUIRED');
      const invite = await db.get<Record<string, unknown>>(
        `SELECT code, kind, expires_at, max_uses, uses_count FROM invites WHERE code = ? AND kind = 'REGISTER';`,
        [code]
      );
      if (!invite) throw new ApiHttpError(403, 'INVITE_INVALID');
      if (Number(invite.expires_at) < now) throw new ApiHttpError(403, 'INVITE_EXPIRED');
      const consumed = await db.run(
        `UPDATE invites SET uses_count = uses_count + 1
         WHERE code = ? AND kind = 'REGISTER' AND expires_at >= ? AND uses_count < max_uses;`,
        [code, now]
      );
      if (consumed.changes === 0) throw new ApiHttpError(403, 'INVITE_EXHAUSTED');
    }

    const userId = `usr_${randomHex(8)}`;
    try {
      await db.run(
        `INSERT INTO users (id, email, alias, password_hash, is_admin, can_be_host, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?);`,
        [userId, email, alias, passwordHash, isFirstUser ? 1 : 0, now]
      );
    } catch {
      if (!isFirstUser && code) {
        await db.run(
          `UPDATE invites SET uses_count = MAX(0, uses_count - 1) WHERE code = ?;`,
          [code]
        );
      }
      throw new ApiHttpError(409, 'EMAIL_TAKEN');
    }

    const user = (await getUserById(userId))!;
    const token = await issueTypedToken(user, { tokenType: 'user_session' });
    return c.json({ user, token }, 201);
  });

  app.post('/api/auth/login', async (c) => {
    rateLimiter.check(c, 'login');
    await ensureMigrations();
    const body = await parseJsonBody<{ email?: string; password?: string }>(c);
    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';

    const row = await db.get<Record<string, unknown>>(
      `SELECT id, email, alias, password_hash, is_admin, can_be_host, created_at FROM users WHERE email = ?;`,
      [email]
    );
    if (!row || !(await verifyPassword(password, String(row.password_hash)))) {
      throw new ApiHttpError(401, 'INVALID_CREDENTIALS');
    }

    const user = mapUserRow(row);
    const token = await issueTypedToken(user, { tokenType: 'user_session' });
    return c.json({ user, token });
  });

  app.get('/api/auth/me', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    return c.json({ user });
  });

  app.post('/api/auth/refresh', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const token = await issueTypedToken(user, { tokenType: 'user_session' });
    return c.json({ user, token });
  });
}

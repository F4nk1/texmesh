import {
  exportPrivateJwk,
  exportPublicJwk,
  generateEd25519KeyPair,
  importPrivateJwk,
  importPublicJwk,
  signAuthJwt,
  verifyAuthJwt,
  type AuthJwtClaims,
  type AuthTokenType,
  type PeerRole,
  type UserProfile,
} from '@texmesh/protocol';
import type { EdgeSqlAdapter } from '../db-adapter.js';
import { ApiHttpError, mapUserRow } from './context.js';

const LAST_USED_THROTTLE_MS = 10 * 60 * 1000; // Update D1 last_used_at at most every 10 minutes

export function createEdgeAuthService(options: {
  db: EdgeSqlAdapter;
  issuer: string;
  ensureMigrations: () => Promise<void>;
}) {
  const { db, issuer, ensureMigrations } = options;

  let cachedKeys: { privateKey: CryptoKey; publicKey: CryptoKey; publicJwk: JsonWebKey } | null =
    null;
  let keysInitPromise: Promise<{
    privateKey: CryptoKey;
    publicKey: CryptoKey;
    publicJwk: JsonWebKey;
  }> | null = null;
  const lastUsedWriteCache = new Map<string, number>();

  async function ensureSigningKeys() {
    if (cachedKeys) return cachedKeys;
    if (keysInitPromise) return await keysInitPromise;

    keysInitPromise = (async () => {
      await ensureMigrations();
      let privRow = await db.get<{ value: string }>(
        `SELECT value FROM kv_config WHERE key = 'ed25519_private_jwk';`
      );
      let pubRow = await db.get<{ value: string }>(
        `SELECT value FROM kv_config WHERE key = 'ed25519_public_jwk';`
      );

      if (!privRow || !pubRow) {
        const kp = await generateEd25519KeyPair();
        const genPriv = await exportPrivateJwk(kp.privateKey);
        const genPub = await exportPublicJwk(kp.publicKey);
        await db.run(
          `INSERT OR IGNORE INTO kv_config (key, value) VALUES ('ed25519_private_jwk', ?);`,
          [JSON.stringify(genPriv)]
        );
        await db.run(
          `INSERT OR IGNORE INTO kv_config (key, value) VALUES ('ed25519_public_jwk', ?);`,
          [JSON.stringify(genPub)]
        );
        privRow = await db.get<{ value: string }>(
          `SELECT value FROM kv_config WHERE key = 'ed25519_private_jwk';`
        );
        pubRow = await db.get<{ value: string }>(
          `SELECT value FROM kv_config WHERE key = 'ed25519_public_jwk';`
        );
      }

      const privJwk = JSON.parse(privRow!.value) as JsonWebKey;
      const pubJwk = JSON.parse(pubRow!.value) as JsonWebKey;
      cachedKeys = {
        privateKey: await importPrivateJwk(privJwk),
        publicKey: await importPublicJwk(pubJwk),
        publicJwk: pubJwk,
      };
      return cachedKeys;
    })();

    try {
      return await keysInitPromise;
    } finally {
      keysInitPromise = null;
    }
  }

  async function getUserById(userId: string): Promise<UserProfile | null> {
    const row = await db.get<Record<string, unknown>>(
      `SELECT id, email, alias, is_admin, can_be_host, created_at FROM users WHERE id = ?;`,
      [userId]
    );
    if (!row) return null;
    return mapUserRow(row);
  }

  async function requireAuth(
    authHeader: string | undefined,
    allowedTokenTypes: readonly AuthTokenType[] = ['user_session']
  ): Promise<{ claims: AuthJwtClaims; user: UserProfile }> {
    await ensureMigrations();
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new ApiHttpError(401, 'AUTH_REQUIRED');
    }
    const token = authHeader.slice(7).trim();
    const keys = await ensureSigningKeys();
    let claims: AuthJwtClaims;
    try {
      claims = await verifyAuthJwt(token, keys.publicKey, { expectedIssuer: issuer });
    } catch {
      throw new ApiHttpError(401, 'TOKEN_INVALID');
    }

    const effectiveType: AuthTokenType = claims.tokenType ?? 'user_session';
    if (!allowedTokenTypes.includes(effectiveType)) {
      throw new ApiHttpError(403, 'TOKEN_TYPE_FORBIDDEN');
    }

    if (effectiveType === 'node_host' && claims.jti) {
      const now = Date.now();
      const tokRow = await db.get<Record<string, unknown>>(
        `SELECT id, revoked_at, expires_at, last_used_at FROM node_tokens WHERE id = ? AND user_id = ?;`,
        [claims.jti, claims.sub]
      );
      if (!tokRow || tokRow.revoked_at !== null || Number(tokRow.expires_at) <= now) {
        throw new ApiHttpError(401, 'TOKEN_REVOKED');
      }
      const prevWrite = Math.max(
        lastUsedWriteCache.get(claims.jti) ?? 0,
        tokRow.last_used_at ? Number(tokRow.last_used_at) : 0
      );
      if (now - prevWrite >= LAST_USED_THROTTLE_MS) {
        lastUsedWriteCache.set(claims.jti, now);
        await db.run(`UPDATE node_tokens SET last_used_at = ? WHERE id = ?;`, [now, claims.jti]);
      }
    }

    const user = await getUserById(claims.sub);
    if (!user) {
      throw new ApiHttpError(401, 'USER_NOT_FOUND');
    }
    return { claims, user };
  }

  async function issueTypedToken(
    user: UserProfile,
    optionsTyped: {
      tokenType: AuthTokenType;
      projects?: Record<string, PeerRole>;
      jti?: string;
      ttlSeconds?: number;
    }
  ): Promise<string> {
    const keys = await ensureSigningKeys();
    return await signAuthJwt(
      {
        sub: user.id,
        email: user.email,
        alias: user.alias,
        isAdmin: user.isAdmin,
        canBeHost: user.canBeHost,
        tokenType: optionsTyped.tokenType,
        jti: optionsTyped.jti,
        projects: optionsTyped.projects,
      },
      keys.privateKey,
      { issuer, ttlSeconds: optionsTyped.ttlSeconds ?? 60 * 60 * 24 }
    );
  }

  return {
    ensureSigningKeys,
    getUserById,
    requireAuth,
    issueTypedToken,
  };
}

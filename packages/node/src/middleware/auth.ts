import type { Context } from 'hono';
import type { AuthJwtClaims, AuthTokenType, PeerRole } from '@texmesh/protocol';
import type { CompileBroker } from '../compile/broker.js';
import type { NodeConfig } from '../config.js';
import type { NodeStore } from '../db/store.js';
import { formatErr, logger } from '../logger.js';
import type { ClusterRoleManager } from '../mesh/role-manager.js';
import type { YjsHub } from '../sync/yjs-hub.js';

export class NodeHttpError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, message: string, code: string = 'BAD_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function parseJsonBody<T>(c: Context, allowEmpty: boolean = false): Promise<T> {
  const raw = await c.req.text();
  if (!raw.trim()) {
    if (allowEmpty) return {} as T;
    throw new NodeHttpError(400, 'JSON request body required', 'INVALID_JSON');
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new NodeHttpError(400, 'Malformed JSON request body', 'INVALID_JSON');
  }
}

export interface NodeAuthResult {
  claims: AuthJwtClaims | null;
  isJobToken: boolean;
  rawToken?: string;
}

export interface NodeAuthHelpers {
  authenticateRequest: (
    authHeader: string | undefined,
    jobToken?: string,
    allowedTokenTypes?: readonly AuthTokenType[]
  ) => Promise<NodeAuthResult>;
  resolveProjectRole: (claims: AuthJwtClaims | null, projectId: string) => PeerRole | null;
  verifyHostTokenNotRevoked: (rawToken: string, claims: AuthJwtClaims) => Promise<boolean>;
  isBlobReferencedByProject: (projectId: string, hash: string) => boolean;
}

const HOST_VERIFY_CACHE_TTL_MS = 60_000;

export function createNodeAuthHelpers(deps: {
  config: NodeConfig;
  store: NodeStore;
  hub: YjsHub;
  broker: CompileBroker;
  roleManager: ClusterRoleManager;
}): NodeAuthHelpers {
  const hostVerifyCache = new Map<string, { ok: boolean; expiresAt: number }>();

  async function authenticateRequest(
    authHeader: string | undefined,
    jobToken?: string,
    allowedTokenTypes?: readonly AuthTokenType[]
  ): Promise<NodeAuthResult> {
    if (jobToken && deps.broker.validateJobToken(jobToken)) {
      return { claims: null, isJobToken: true };
    }
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const rawToken = authHeader.slice(7).trim();
      const claims = await deps.roleManager.verifyJwt(rawToken, { allowedTokenTypes });
      if (claims) return { claims, isJobToken: false, rawToken };
    }
    return { claims: null, isJobToken: false };
  }

  /**
   * RBAC estricto por proyecto (SEC-01):
   * 1. Si el JWT incluye `claims.projects[projectId]` firmado por Edge -> devuelve ese rol.
   * 2. Si es un token de sesión del propietario de un proyecto local offline -> 'OWNER'.
   * 3. En cualquier otro caso -> null (acceso denegado).
   */
  function resolveProjectRole(claims: AuthJwtClaims | null, projectId: string): PeerRole | null {
    if (!claims) return null;
    if (claims.projects && claims.projects[projectId]) {
      return claims.projects[projectId]!;
    }
    if (claims.tokenType === 'user_session') {
      const localProj = deps.store.getLocalProject(projectId);
      if (localProj?.ownerId && localProj.ownerId === claims.sub) {
        return 'OWNER';
      }
    }
    return null;
  }

  /**
   * Verifica contra Edge si un token `node_host` sigue activo y no fue revocado (Bug #5).
   * Cachea la respuesta 60s y hace fallback permisivo solo si Edge es inalcanzable (modo LAN/offline).
   */
  async function verifyHostTokenNotRevoked(
    rawToken: string,
    claims: AuthJwtClaims
  ): Promise<boolean> {
    if (!claims.canBeHost) return false;
    if (claims.tokenType !== 'node_host' || !claims.jti) {
      return true;
    }

    const tokenId = claims.jti;
    const now = Date.now();
    const cached = hostVerifyCache.get(tokenId);
    if (cached && cached.expiresAt > now) {
      return cached.ok;
    }

    try {
      const res = await fetch(`${deps.config.edgeUrl}/api/nodes/verify-host`, {
        headers: { Authorization: `Bearer ${rawToken}` },
        signal: AbortSignal.timeout(4000),
      });
      if (res.status === 401 || res.status === 403) {
        hostVerifyCache.set(tokenId, { ok: false, expiresAt: now + HOST_VERIFY_CACHE_TTL_MS });
        logger.warn('auth', `Token node_host revocado rechazado: ${tokenId}`);
        return false;
      }
      if (res.ok) {
        hostVerifyCache.set(tokenId, { ok: true, expiresAt: now + HOST_VERIFY_CACHE_TTL_MS });
        return true;
      }
    } catch (err) {
      logger.warn(
        'auth',
        `Edge inalcanzable verificando node_host ${tokenId}, usando verificación criptográfica local: ${formatErr(err)}`
      );
    }

    return true;
  }

  function isBlobReferencedByProject(projectId: string, hash: string): boolean {
    const entries = deps.hub.listManifestEntries(projectId);
    if (entries.some((e) => e.kind === 'blob' && e.blobHash === hash)) {
      return true;
    }
    const storeHashes = deps.store.listReferencedBlobHashesForProject(projectId);
    return storeHashes.has(hash);
  }

  return {
    authenticateRequest,
    resolveProjectRole,
    verifyHostTokenNotRevoked,
    isBlobReferencedByProject,
  };
}

import type { Context } from 'hono';
import type {
  ApiErrorCode,
  AuthJwtClaims,
  AuthTokenType,
  LatexCompiler,
  PeerRole,
  ProjectSummary,
  UserProfile,
} from '@texmesh/protocol';
import type { EdgeSqlAdapter } from '../db-adapter.js';

export const VALID_COMPILERS: ReadonlySet<LatexCompiler> = new Set([
  'pdflatex',
  'xelatex',
  'lualatex',
]);

export const DEFAULT_TAG_COLORS: ReadonlySet<string> = new Set([
  '#138a07',
  '#0d6efd',
  '#2563eb',
  '#6f42c1',
  '#7c3aed',
  '#d63384',
  '#db2777',
  '#dc3545',
  '#dc2626',
  '#fd7e14',
  '#d97706',
  '#ffc107',
  '#20c997',
  '#0891b2',
  '#0dcaf0',
  '#6c757d',
]);

export class ApiHttpError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly suffix?: string;
  public readonly customMessage?: string;

  constructor(status: number, code: ApiErrorCode, suffix?: string, customMessage?: string) {
    super(customMessage ?? code);
    this.status = status;
    this.code = code;
    this.suffix = suffix;
    this.customMessage = customMessage;
  }
}

export interface EdgeCloudflareConfig {
  apiToken?: string;
  accountId?: string;
  zoneId?: string;
  domain?: string;
}

export interface EdgeRuntimeContext {
  db: EdgeSqlAdapter;
  maxUsers: number;
  defaultLeaseTtlMs: number;
  activeNodeWindowMs: number;
  issuer: string;
  cloudflare?: EdgeCloudflareConfig;
  ensureMigrations: () => Promise<void>;
  ensureSigningKeys: () => Promise<{
    privateKey: CryptoKey;
    publicKey: CryptoKey;
    publicJwk: JsonWebKey;
  }>;
  getUserById: (userId: string) => Promise<UserProfile | null>;
  requireAuth: (
    authHeader: string | undefined,
    allowedTokenTypes?: readonly AuthTokenType[]
  ) => Promise<{ claims: AuthJwtClaims; user: UserProfile }>;
  issueTypedToken: (
    user: UserProfile,
    options: {
      tokenType: AuthTokenType;
      projects?: Record<string, PeerRole>;
      jti?: string;
      ttlSeconds?: number;
    }
  ) => Promise<string>;
  loadUserTagMap: (userId: string) => Promise<Map<string, string[]>>;
}

/**
 * Safely parses JSON request body, returning HTTP 400 instead of 500 on malformed JSON.
 */
export async function parseJsonBody<T extends Record<string, unknown>>(
  c: Context,
  allowEmpty: boolean = false
): Promise<T> {
  try {
    const text = await c.req.text();
    if (!text.trim()) {
      if (allowEmpty) return {} as T;
      throw new ApiHttpError(400, 'INTERNAL_ERROR', undefined, 'JSON request body is required');
    }
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiHttpError(400, 'INTERNAL_ERROR', undefined, 'JSON object body expected');
    }
    return parsed as T;
  } catch (err) {
    if (err instanceof ApiHttpError) throw err;
    throw new ApiHttpError(400, 'INTERNAL_ERROR', undefined, 'Malformed JSON payload');
  }
}

export function mapUserRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    email: String(row.email),
    alias: String(row.alias),
    isAdmin: Number(row.is_admin) === 1,
    canBeHost: Number(row.can_be_host) === 1,
    createdAt: Number(row.created_at),
  };
}

export function mapProjectRow(row: Record<string, unknown>, tagIds: string[]): ProjectSummary {
  const trashedAtRaw = row.trashed_at;
  const trashedAt =
    trashedAtRaw !== null && trashedAtRaw !== undefined ? Number(trashedAtRaw) : null;
  return {
    id: String(row.id),
    name: String(row.name),
    ownerId: String(row.owner_id),
    ownerAlias: row.owner_alias ? String(row.owner_alias) : undefined,
    lastUpdatedBy: row.last_updated_by ? String(row.last_updated_by) : undefined,
    mainFile: String(row.main_file),
    compiler: String(row.compiler) as LatexCompiler,
    membersOnlyReplication: Number(row.members_only_replication) === 1,
    archived: Number(row.archived ?? 0) === 1,
    trashed: trashedAt !== null,
    trashedAt,
    tagIds,
    role: String(row.role) as PeerRole,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export async function loadUserTagMap(
  db: EdgeSqlAdapter,
  userId: string
): Promise<Map<string, string[]>> {
  const rows = await db.all<{ tag_id: string; project_id: string }>(
    `SELECT pt.tag_id, pt.project_id
     FROM project_tags pt
     JOIN user_tags ut ON ut.id = pt.tag_id
     WHERE ut.user_id = ?;`,
    [userId]
  );
  const byProject = new Map<string, string[]>();
  for (const r of rows) {
    const pid = String(r.project_id);
    const list = byProject.get(pid) ?? [];
    list.push(String(r.tag_id));
    byProject.set(pid, list);
  }
  return byProject;
}
